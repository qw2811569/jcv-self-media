#!/usr/bin/env node
// The existing ten-minute timer adopts inbox bundles before independent consumers.
import path from 'node:path'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import { runCardJob } from './run-podcast-card-job.mjs'
import { runDeliveryJob } from './run-podcast-delivery-job.mjs'
import { lockHolderAlive, withProductionLock } from './lib/production-lock.mjs'
import { classifyLaneResult, notifyLaneResult, episodeHintFromRegistry, notifyReported, tickExitCode } from './lib/production-notify.mjs'
import { reconcileResearchMainlineDeadline } from './lib/research-mainline-deadline.mjs'

const WAITING = new Set(['WAITING_COWORK', 'INPUT_BLOCKED', 'RESEARCH_REQUIRED', 'WRITING_PREPARE_REQUIRED', 'WRITING_REQUIRED', 'REVIEW_RETRY_REQUIRED', 'REVIEW_PROCESS_WAITING'])
// Rollover must not erase an unfinished card set from the ten-minute monitor.
// This is read-only and never blocks the next episode or buys a model round.
export async function inspectPriorCardDebts({ podcastDir, cards = runCardJob }) {
  const registry = JSON.parse(fs.readFileSync(path.join(podcastDir, 'episode-registry.json'), 'utf8'))
  const active = Number(String(registry.active_episode ?? '').slice(2))
  if (!Number.isSafeInteger(active)) throw new Error('active episode invalid for card debt audit')
  const debts = []
  for (const episode of Object.keys(registry.episodes ?? {}).filter(key => /^ep\d+$/u.test(key)
    && Number(key.slice(2)) >= 55 && Number(key.slice(2)) < active).sort((a, b) => Number(a.slice(2)) - Number(b.slice(2)))) {
    let result
    try { result = await cards({ podcastDir, episodeArg: episode, check: true }) }
    catch (error) { result = { episode, status: 'WORKER_ERROR', error: error.message } }
    const noticeKind = classifyLaneResult('cards', result)?.kind
    if (!['done', 'missed', 'void'].includes(noticeKind)) debts.push(result)
  }
  return debts
}
// 撞鎖時要分清「上一輪還在跑」與「持有者已死的殘鎖」。2026-09-30 20:11 持有者被不明原因終止、沒放鎖，
// 之後 22 小時每輪都印 TICK_ALREADY_RUNNING 且結束碼 0，shell 不警示，正式流程靜默停擺。
// 殘鎖回 3 讓 shell 每輪發「製作待修」；仍不自動清鎖，由 Code 確認後清（lib/production-lock.mjs）。
export function busyLockReport(locked, { alive = lockHolderAlive, stat = fs.statSync } = {}) {
  let lockMtimeMs = null
  try { lockMtimeMs = stat(locked.lock).mtimeMs } catch { /* 鎖剛被放掉：退回只比對程式名 */ }
  const live = alive(locked.holder, { lockMtimeMs })
  return { exitCode: live ? 0 : 3, line: { status: live ? 'TICK_ALREADY_RUNNING' : 'TICK_LOCK_HOLDER_DEAD',
    lock: locked.lock, holder_pid: locked.holder, lock_since: lockMtimeMs === null ? null : new Date(lockMtimeMs).toISOString(),
    ...(live ? {} : { next_action: 'Code 先確認沒有 production tick 或 delivery repair 在跑，再清除殘鎖（lib/production-lock.mjs）' }) } }
}
// Inbox transport is not enabled: 2026-09-17 owner moved Friday authorship to local CLI.
export async function productionTick({ inbox = async () => ({ status: 'DISABLED', blocks_consumers: false }),
  mainline = async () => ({ status: 'NOT_DUE' }), cards = runCardJob, delivery = runDeliveryJob,
  pause = delay, onResult = () => {} } = {}) {
  let cardsDone = false
  const safe = async (lane, fn) => {
    let result
    try { result = await fn() } catch (error) { result = { status: 'WORKER_ERROR', error: error.message } }
    // 通知在各 lane 結束當下送（稿件不等圖卡）；通知失敗不能改寫 lane 結果。
    try { await onResult(lane, result) } catch {}
    return result
  }
  let inboxResult = await safe('inbox', inbox)
  // Run this read-only preflight before expensive card/reviewer calls.  A card
  // result can arrive hours later; issuance ownership must be visible earlier.
  const mainlineResult = await safe('mainline', mainline)
  const inboxBlocked = () => inboxResult.blocks_consumers === true || inboxResult.status === 'WORKER_ERROR'
  const blockedResult = () => ({ status: 'INBOX_TRANSACTION_BLOCKED', next_action: 'Code 檢查免 VM 收件回執，禁止消費未完成的採用交易' })
  if (inboxBlocked()) return { inbox: inboxResult, mainline: mainlineResult,
    cards: blockedResult(), delivery: blockedResult() }
  const cardPromise = safe('cards', cards).finally(() => { cardsDone = true })
  const deliveryPromise = (async () => {
    let result = await safe('delivery', delivery)
    // A long card render must not keep a newly-arrived manuscript waiting for
    // the next launchd tick. Never run two delivery consumers concurrently.
    while (!cardsDone && WAITING.has(result.status)) {
      await pause(30_000)
      inboxResult = await safe('inbox', inbox)
      if (inboxBlocked()) return blockedResult()
      result = await safe('delivery', delivery)
    }
    return result
  })()
  const [cardResult, deliveryResult] = await Promise.all([cardPromise, deliveryPromise])
  return { inbox: inboxResult, mainline: mainlineResult, cards: cardResult, delivery: deliveryResult }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // launchd 可能在上一輪仍跑模型時再次觸發；沒有 process lock 就會兩個
  // delivery consumer 同時寫同一集，互相覆蓋 state、各自等待模型，形成數小時假性停滯。
  // 人工 delivery --repair 也拿同一把鎖（tools/lib/production-lock.mjs）。
  try {
    const locked = await withProductionLock(path.resolve(import.meta.dirname, '..'), async () => {
      const podcastDir = path.resolve(import.meta.dirname, '..')
      // lane 崩潰（WORKER_ERROR）或 inbox 擋下時結果沒有集號：改用已驗 registry 的 active 集號；讀不到就是 null，
      // 通知會明寫「集數未能判定」，不冒用集號。
      const episodeHint = episodeHintFromRegistry(podcastDir)
      const reported = {}
      for (const debt of await inspectPriorCardDebts({ podcastDir })) {
        console.log(JSON.stringify({ lane: 'cards-debt', ...debt }))
        const notified = await notifyLaneResult({ podcastDir, lane: 'cards', result: debt,
          episodeHint: debt.episode })
        if (notified.action !== 'ignored') console.log(JSON.stringify({ lane: 'cards-debt-notify', ...notified }))
      }
      const result = await productionTick({ mainline: () => reconcileResearchMainlineDeadline({ podcastDir }),
        onResult: async (lane, value) => {
        console.log(JSON.stringify({ lane, ...value }))
        const notified = await notifyLaneResult({ podcastDir, lane, result: value, episodeHint })
        reported[lane] = notifyReported(notified)
        if (notified.action !== 'ignored') console.log(JSON.stringify({ lane: `${lane}-notify`, ...notified }))
      } })
      // 4＝卡關 lane 都已逐則回報；任一條沒回報（ignored／send_failed／notify_error／失敗達上限）就用 3，
      // 讓 shell 發通用警示，不把 quiet ignore 當成已通知。
      const code = tickExitCode(result, reported)
      if (code) process.exitCode = code
    })
    if (locked.busy) {
      const report = busyLockReport(locked)
      console.log(JSON.stringify(report.line))
      if (report.exitCode) {
        process.exitCode = report.exitCode
        // 殘鎖也要送到人看得到的地方：桌面＋Telegram（同一次殘鎖只送一次；shell 另外每輪發桌面通用警示）。
        const notified = await notifyLaneResult({ podcastDir: path.resolve(import.meta.dirname, '..'), lane: 'ops', result: report.line })
        // 先展開再設 lane：通知結果自己也帶 lane 欄位，順序反過來會被蓋掉。
        console.log(JSON.stringify({ ...notified, lane: 'ops-notify' }))
      }
    }
  } catch (error) {
    console.error(`PRODUCTION_TICK_FAILED ${error.message}`)
    // 3＝tick 本身崩潰（lane 通知可能沒送出）；shell 只對這種情況發通用警示。
    process.exitCode = 3
  }
}
