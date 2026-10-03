#!/usr/bin/env node
// 錄音日預檢：前一晚 20:00 與錄音日 09:30／12:30 跑，把「到 15:00 之後才會一關一關冒出來」
// 的卡點一次列完，需要本人回答的事直接推手機。
//
// 為什麼：EP60（2026-10-02）的卡點是序列發現的——16:08 先卡空 T86 cache，修好後
// 18:53 才看到缺 holdings-source.md（要本人回答「這週有沒有交易」），19:25 才看到
// 事件檢查互斥。三件事其實前一晚就查得到。這支只讀檔、不打官方站、不叫模型、不改任何狀態；
// 有缺件才通知（同狀態去重，沿用 production-notify 的 macOS＋Telegram）。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { isOfficialNoDataResponse } from './lib/market-fetch.mjs'
import { ambiguousPriorFridayMessage, resolvePriorFriday } from './lib/previous-friday.mjs'
import { notifyLaneResult } from './lib/production-notify.mjs'

const DEFAULT_PODCAST_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const MIN_FREE_BYTES = 5 * 1024 ** 3 // 圖卡 job 的 WAITING_DISK_SPACE 門檻（2026-09-30 EP59 卡過）

const taipeiDate = (now) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei' }).format(now)
const weekdayOf = (iso) => new Date(`${iso}T12:00:00+08:00`).getUTCDay()
const addDays = (iso, days) => {
  const d = new Date(`${iso}T12:00:00+08:00`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}
const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return null } }

// 今天是週三／週五就看今天，否則看明天；都不是就 NOT_DUE。
export function targetAirDate(now) {
  const today = taipeiDate(now)
  for (const candidate of [today, addDays(today, 1)]) {
    if ([3, 5].includes(weekdayOf(candidate))) return candidate
  }
  return null
}

export function resolveTarget(podcastDir, airDate) {
  const registry = readJson(path.join(podcastDir, 'episode-registry.json'))
  const episodes = Object.entries(registry?.episodes ?? {})
  const exact = episodes.find(([, entry]) => entry?.air_date === airDate)
  if (exact) return { episodeArg: exact[0], slotType: exact[1].slot_type, planned: false }
  const max = Math.max(0, ...episodes.map(([key]) => Number(key.slice(2))).filter(Number.isFinite))
  return { episodeArg: `ep${max + 1}`, slotType: weekdayOf(airDate) === 5 ? 'fri' : 'wed', planned: true }
}

function previousAirDate(podcastDir, airDate) {
  const registry = readJson(path.join(podcastDir, 'episode-registry.json'))
  return Object.values(registry?.episodes ?? {})
    .map((entry) => entry?.air_date)
    .filter((date) => typeof date === 'string' && date < airDate)
    .sort()
    .at(-1) ?? null
}

function previousFriday(podcastDir, airDate, target) {
  const registry = readJson(path.join(podcastDir, 'episode-registry.json'))
  if (!registry?.episodes) return { prior: null, ambiguous: null }
  return resolvePriorFriday(registry.episodes, { airDate, episode: Number(target.episodeArg.slice(2)) })
}

export function inspectRecordingPreflight({ podcastDir = DEFAULT_PODCAST_DIR, now = new Date(), freeBytes = null } = {}) {
  const airDate = targetAirDate(now)
  if (!airDate) return { status: 'NOT_DUE', checked_at: now.toISOString() }
  const target = resolveTarget(podcastDir, airDate)
  const ownerAsks = []
  const codeIssues = []
  const notes = []

  // 1. 本人要回答的：這段期間有沒有新交易（build-cowork-brief 的 holdings_source 必備輸入）。
  const holdings = path.join(podcastDir, target.episodeArg, 'holdings-source.md')
  // 檔案存在不等於確認過：空檔或只有標題，一樣要問本人。
  const holdingsText = fs.existsSync(holdings) ? fs.readFileSync(holdings, 'utf8').replace(/^#.*$/gmu, '').trim() : ''
  if (Array.from(holdingsText.replace(/\s/gu, '')).length < 20) {
    const since = previousAirDate(podcastDir, airDate)
    ownerAsks.push(`${target.episodeArg}（${airDate}）持倉確認：${since ? `${since} 上一集之後` : '上一集之後'}到現在有沒有新的買賣？有的話給代號、買或賣、日期；沒有就回「沒有新交易」。`)
  }

  // 2. 盤後原料 cache 裡殘留的「查無資料」檔：新版讀到會自動重抓，這裡只列出來讓人知道。
  const cacheDir = path.join(podcastDir, '.cache/official')
  const recent = new Set([0, 1, 2, 3, 4, 5, 6, 7].map((days) => addDays(airDate, -days).replace(/-/gu, '')))
  const poisoned = fs.existsSync(cacheDir)
    ? fs.readdirSync(cacheDir).filter((name) => name.endsWith('.json') && [...recent].some((day) => name.includes(day)))
      .filter((name) => isOfficialNoDataResponse(readJson(path.join(cacheDir, name))))
    : []
  if (poisoned.length) notes.push(`官方 cache 有 ${poisoned.length} 份查無資料檔（平日的讀到會重抓，週末的照用）：${poisoned.slice(0, 5).join('、')}`)

  // 3. 週五：上一個週五預告、事件日在本集之後的事件——只能登記延後／待公布。
  if (target.slotType === 'fri') {
    const resolution = previousFriday(podcastDir, airDate, target)
    if (resolution.ambiguous) codeIssues.push(ambiguousPriorFridayMessage(resolution.ambiguous))
    const prior = resolution.prior?.episodeArg ?? null
    const registerFile = prior ? path.join(podcastDir, prior, 'event-forward-register.json') : null
    const register = registerFile ? readJson(registerFile) : null
    if (registerFile && !Array.isArray(register?.events)) {
      codeIssues.push(`${prior}/event-forward-register.json 讀不到或格式不對：下午事件開獎會卡住`)
    }
    const future = (register?.events ?? []).filter((event) => typeof event?.date === 'string' && event.date > airDate)
    if (future.length) notes.push(`${prior} 預告的 ${future.map((event) => `${event.event_id}（${event.date}）`).join('、')} 在本集之後：稿裡講「還沒到開獎日」，review 登記延後／待公布`)
  }

  // 4. 磁碟：圖卡 job 低於 5 GiB 就不叫模型。
  let free = freeBytes
  if (free === null) {
    try { const stat = fs.statfsSync(podcastDir); free = stat.bavail * stat.bsize } catch { free = null }
  }
  if (free !== null && free < MIN_FREE_BYTES) {
    codeIssues.push(`磁碟剩 ${(free / 1024 ** 3).toFixed(1)} GiB，低於 5 GiB：圖卡 job 會停在 WAITING_DISK_SPACE`)
  }

  const status = ownerAsks.length ? 'OWNER_INPUT_REQUIRED' : codeIssues.length ? 'CODE_ACTION_REQUIRED' : 'READY'
  return {
    status,
    episode: target.episodeArg,
    air_date: airDate,
    planned_episode: target.planned,
    owner_asks: ownerAsks,
    code_issues: codeIssues,
    notes,
    checked_at: now.toISOString(),
  }
}

async function main() {
  const podcastDir = DEFAULT_PODCAST_DIR
  const result = inspectRecordingPreflight({ podcastDir })
  console.log(JSON.stringify(result, null, 2))
  if (result.status === 'NOT_DUE') return 0
  const dir = path.join(podcastDir, 'data/recording-preflight', result.episode)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'latest.json'), `${JSON.stringify(result, null, 2)}\n`)
  if (!process.argv.includes('--no-notify')) {
    const sent = await notifyLaneResult({ podcastDir, lane: 'preflight', result })
    console.log(`notify: ${sent.action}`)
  }
  return result.status === 'READY' ? 0 : 1
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main()
}
