#!/usr/bin/env node
// 週三／週五本機 Claude Code 主筆 job（owner decision 2026-09-17；週三自 2026-09-23 生效）。
//
// 邊界：這支只負責「把當集研究與口播稿寫到 SELF_REVIEWED_DRAFT」。它不跑錄前驗收、不進
// Notion、不出圖卡、不改 registry、不碰 raw 原料，也不宣稱 SELF_REVIEWED_DRAFT 是最終交付。
// guard 由 parent 全程持有並在確認整個 process group 消失之後才釋放，留給下一個 consumer。
//
// 三件事刻意不靠 guard：
//   1) 圖卡 lane 不取 writer guard（run-podcast-card-job.mjs 整支沒有 acquireGuard），
//      所以主筆期間另外寫一個 durable marker，讓 consumer 端可以擋。marker 路徑可注入，
//      是因為 consumer 端那兩個 lstat 由 root 維護，檔名由他決定。
//   2) 「同 window 不重叫模型」的證據是 spawn 前就落地的 state 檔，不是鎖：parent 被 SIGKILL
//      時 finally 不會跑，鎖留著是安全的那一側；但 timeout／caught error 走 finally 釋鎖時，
//      detached group 裡的孫程序可能還活著，那時鎖已經不是證據。
//   3) 「Code 有新退稿」的訊號讀 data/delivery-jobs/<ep>/latest.json 的 awaiting_revision +
//      review_issues + input_sha256，不讀 review.md 的 bytes——delivery 的 note() 在錄前驗收
//      失敗、額度用完、泛用 catch 這些跟稿子無關的路徑也會 append 進 review.md。

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

import { loadEpisodeContract } from './lib/episode-contract.mjs'
import { inspectCoworkHandoff } from './run-cowork-handoff.mjs'
import { acquireGuard, releaseGuard } from './cowork-session-guard.mjs'
import { podcastAuthorRole, AUTHOR_TRANSACTION_RELATIVE } from './lib/podcast-author-policy.mjs'
import { reportAutomaticReconcile } from './lib/cowork-handoff-receipt.mjs'
import { FRIDAY_EVENT_FILES } from './promote-friday-events.mjs'
import { deliveryInputs } from './run-podcast-delivery-job.mjs'

const ROOT = path.resolve(import.meta.dirname, '..')
export const AUTHOR_SCHEMA_VERSION = 'podcast-author/v1'
export const DEFAULT_TRANSACTION_MARKER = AUTHOR_TRANSACTION_RELATIVE
const DEFAULT_MODEL = 'claude-opus-5'
const DEFAULT_TIMEOUT_MS = 45 * 60_000

// 兩個 window 是區間不是瞬間：tick 週期 600s，相位不保證落在整點半，所以 16:30 那一刻
// 不一定有 tick。16:29 不跑、16:30 起算，18:30 之後算第二個 window，23:00 收工。
export const AUTHOR_WINDOWS = Object.freeze([
  Object.freeze({ id: '16:30', slug: '1630', start: 16 * 60 + 30, end: 18 * 60 + 30 }),
  Object.freeze({ id: '18:30', slug: '1830', start: 18 * 60 + 30, end: 23 * 60 }),
])

export function researchStageFiles(slotType) {
  if (slotType === 'fri') return Object.freeze(['research-pack.md', ...FRIDAY_EVENT_FILES])
  if (slotType === 'wed') return Object.freeze(['research-pack.md'])
  throw new AuthorJobError(`AUTHOR_UNSUPPORTED_SLOT ${String(slotType)}`)
}

const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex')
const digest = value => sha(JSON.stringify(value))
const defaultSleep = ms => new Promise(resolve => setTimeout(resolve, ms))

export class AuthorJobError extends Error {
  constructor(message) {
    super(message)
    this.name = 'AuthorJobError'
  }
}

// 每一層都拒 symlink：祖先目錄被換成 symlink 等於整個 staged 可以逃出 root。
function safeFile(root, relative) {
  if (typeof relative !== 'string' || !relative || path.isAbsolute(relative) || relative.split(/[\\/]/u).includes('..')) {
    throw new AuthorJobError(`AUTHOR_UNSAFE_PATH ${String(relative)}`)
  }
  let target = root
  for (const part of relative.split('/')) {
    target = path.join(target, part)
    let stats
    try { stats = fs.lstatSync(target) } catch (error) { if (error.code === 'ENOENT') continue; throw error }
    if (stats.isSymbolicLink()) throw new AuthorJobError(`AUTHOR_SYMLINK ${relative}`)
  }
  return target
}

function fingerprint(root, relative) {
  const file = safeFile(root, relative)
  let stats
  try { stats = fs.lstatSync(file) } catch (error) { if (error.code === 'ENOENT') return null; throw error }
  if (!stats.isFile()) throw new AuthorJobError(`AUTHOR_EXPECTED_FILE ${relative}`)
  return sha(fs.readFileSync(file))
}

function atomic(file, value) {
  const temp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(temp, typeof value === 'string' ? value : `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 })
  fs.renameSync(temp, file)
}

export function taipeiClock(now) {
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) throw new AuthorJobError('AUTHOR_INVALID_NOW')
  const date = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei', dateStyle: 'short' }).format(now)
  const [hour, minute] = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Taipei', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(now).split(':').map(Number)
  const weekday = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Taipei', weekday: 'short' }).format(now).toLowerCase()
  return { date, weekday, minutes: hour * 60 + minute }
}

export function resolveAuthorWindow(now) {
  const { minutes } = taipeiClock(now)
  return AUTHOR_WINDOWS.find(w => minutes >= w.start && minutes < w.end) ?? null
}

// close 只證明「直接子程序」結束。detached group 的孫程序（launch-claude.sh 是 shell pipeline）
// 可能還握著 staged 在寫，所以 group 真的消失要另外從外面觀測。
async function waitGroupGone(pgid, { deadline, sleep }) {
  for (;;) {
    try { process.kill(-pgid, 0) } catch (error) { if (error.code === 'ESRCH') return true }
    if (Date.now() >= deadline) return false
    await sleep(500)
  }
}

export function runAuthorChild(file, args, {
  cwd, log, env = process.env, timeoutMs = DEFAULT_TIMEOUT_MS,
  onSpawn = () => {}, sleep = defaultSleep, groupGraceMs = 15_000,
} = {}) {
  return new Promise(resolve => {
    const fd = fs.openSync(log, 'a', 0o600)
    let child
    try { child = spawn(file, args, { cwd, env, detached: true, stdio: ['ignore', fd, fd] }) }
    finally { fs.closeSync(fd) }
    const pgid = child.pid ?? null
    if (pgid) onSpawn({ pid: child.pid, pgid })
    let expired = false
    const timer = setTimeout(() => {
      if (!pgid) return
      expired = true
      try { process.kill(-pgid, 'SIGTERM') } catch { /* 已經沒了就算了 */ }
      setTimeout(() => { try { process.kill(-pgid, 'SIGKILL') } catch { /* 同上 */ } }, 3000).unref()
    }, timeoutMs)
    timer.unref?.()
    child.on('error', error => {
      clearTimeout(timer)
      resolve({ code: 127, error: error.message, pid: pgid, pgid, group_gone: pgid === null })
    })
    child.on('close', code => {
      clearTimeout(timer)
      const settle = pgid === null
        ? Promise.resolve(true)
        : waitGroupGone(pgid, { deadline: Date.now() + groupGraceMs, sleep })
      settle.then(gone => resolve({ code: expired ? 124 : code ?? 1, pid: pgid, pgid, group_gone: gone }))
    })
  })
}

// Code 端的真步驟：writing prepare 會跑 promote-friday-events → build-cowork-brief。
// 這是本機主筆 parent 的機械準備步驟，不是 Cowork VM 工作；一律顯式帶 --podcast-dir 絕對路徑，
// cwd 永不設在 ep<N>/cowork（那底下有 .session-lock，
// release 對 lock 目錄內任何多餘檔案都會拒絕釋放）。
export function runHandoffStep({ podcastDir, episode, phase, log, runner, onSpawn }) {
  return runner(process.execPath, [
    path.join(podcastDir, 'tools/run-cowork-handoff.mjs'),
    '--episode', episode, '--phase', phase, '--mode', 'prepare', '--podcast-dir', podcastDir,
  ], { cwd: podcastDir, log, timeoutMs: 20 * 60_000, onSpawn })
}

// 「針對我這一版的新退稿」必須四項同時成立。任何一項不成立＝NOOP，不叫模型。
export function pendingCodeRejection({ root, episode, state }) {
  let record
  try { record = JSON.parse(fs.readFileSync(safeFile(root, `data/delivery-jobs/${episode}/latest.json`), 'utf8')) }
  catch { return null }
  if (record?.schema_version !== 'podcast-delivery/v1' || record.episode !== episode) return null
  if (record.accepted) return null
  if (record.awaiting_revision !== true) return null
  if (!Array.isArray(record.review_issues) || !record.review_issues.length) return null
  if (typeof record.input_sha256 !== 'string') return null
  if (state?.handled_rejection_sha256 === record.input_sha256) return null
  // 退稿必須是針對現在 staged 的那一版；舊版退稿不得觸發改寫。
  let current
  try { const inputs = deliveryInputs(root, episode); delete inputs[`${episode}/cowork/review.md`]; current = digest(inputs) }
  catch { return null }
  if (current !== record.input_sha256) return null
  return { input_sha256: record.input_sha256, issues: record.review_issues }
}

function researchBriefText({ root, episode, airDate, slotType, workspaceRoot, logRelative }) {
  const isFriday = slotType === 'fri'
  const outputFiles = researchStageFiles(slotType)
  return [
    `你是本集 ${episode}（${isFriday ? '週五' : '週三'}，播出日 ${airDate}）的主筆。工作根：${root}。`,
    `先完整讀 ${root}/cowork-workflow.md、${root}/editorial-method.md，依現行讀序先讀裁決再讀詞庫。`,
    `再讀 ${root}/${episode}/cowork/brief.research.json；以下相對路徑均以 ${root} 為根，不是 workspace 根。`,
    '先跑 node tools/check-cowork-brief.mjs --episode ' + episode + ' --phase research --check。逐筆驗 path／sha256／bytes，consumable:false 不得開啟；只消費已驗 brief 准用的原件。',
    '',
    `本輪只交研究階段 ${outputFiles.length} 份 staged 檔，全部寫在 ${episode}/cowork/staged/：`,
    ...outputFiles.map(name => `  - ${name}${name === 'research-pack.md' ? '（依 brief 的 output_contract）' : ''}`),
    ...(isFriday ? [
      '兩份事件檔會由 Code 用 check-friday-events.mjs 同一套規則驗內容（schema、上一個 Friday register 的',
      'path／SHA／roster、日期、雙證來源）。缺一份或內容不過驗，本輪一律不算成功。',
    ] : [
      '週三不生成 Friday 事件檔；產業地圖原生 Artifact 是獨立後置 lane，不能阻擋腳本、圖卡或錄音。',
    ]),
    '',
    '硬禁止：不得取得或釋放 cowork-session-guard（鎖由呼叫你的 parent 全程持有）；不得改 episode-registry.json、',
    'recording-binding.json、recording-completed.json、已凍結原料、tools/、排程；不得寫 Notion、圖卡或發布；',
    `不得改寫本人持倉；不得偽造 mtime。只寫上面列出的 ${outputFiles.length} 個 staged 路徑。`,
    '',
    '資料誠實：日期一律 YYYY-MM-DD 交給程式轉，禁手算 epoch；每一列輸出印完整西元年。',
    '凍結來源不足以支撐某個主張時，明寫缺口並降低該主張強度，不要用敘事補洞，也不要自行放寬 gate。',
    '依 source_policy 讀序完成研究；不得重抓行情、不得跑 research prepare；PDF 直接閱讀，不新增 OCR 流程。',
    `交檔後執行 node tools/run-cowork-handoff.mjs --episode ${episode} --phase research --mode check；僅有檔案不代表通過。`,
    '',
    `你的 stdout/stderr 會寫進 ${logRelative}，parent 會讀它。workspace 根：${workspaceRoot}。`,
  ].join('\n')
}

function writingBriefText({ root, episode, airDate, slotType, workspaceRoot, logRelative, rejection }) {
  const isWednesday = slotType === 'wed'
  const lines = [
    `你是本集 ${episode}（${isWednesday ? '週三' : '週五'}，播出日 ${airDate}）的主筆。工作根：${root}。`,
    `先完整讀 ${root}/cowork-workflow.md、${root}/editorial-method.md，按現行讀序讀全部已綁方法原件（裁決先於詞庫）。`,
    `再讀 ${root}/${episode}/cowork/brief.writing.json 與 ${root}/${episode}/cowork/staged/research-pack.md 全文。以下相對路徑均以 ${root} 為根。`,
    `先跑 node tools/check-cowork-brief.mjs --episode ${episode} --phase writing --check，逐筆驗 path／sha256／bytes；consumable:false 不得開啟，不重抓行情、不跑研究原料 prepare。`,
    `讀取 writing prepare 的稿錄回看輸出；必要時執行 python3 tools/script-vs-delivery.py --latest-before ${episode}。四項結果摘要三到五行入當集 review，開場觀察不決定本集開場。`,
    '',
    '本輪交寫稿階段三件事：',
    `  - ${episode}/cowork/staged/broadcast-script.md（完整口播稿）`,
    `  - ${episode}/cowork/staged/title-and-description.md`,
    `  - ${episode}/cowork/review.md 內唯一一個 cowork-self-review fenced block（通讀全稿後自簽當版自審）`,
    '自審只能你自己簽，Code 不代簽，也不得出現第二個 self-review fenced block。',
    '依 editorial-method 四問通讀全稿，answers／lessons／blocking_findings 填真實內容；三檔 SHA 必須綁最後交付版本。',
    `跑 node tools/check-cowork-style.mjs ${episode}/cowork/staged/broadcast-script.md ${episode}/cowork/staged/title-and-description.md，再跑 node tools/run-cowork-handoff.mjs --episode ${episode} --phase writing --mode check；修稿就重簽重驗，不沿用舊 PASS。`,
    ...(isWednesday ? [
      '週三稿必須直接可念三個固定單元：第一段大盤週報＋本週族群榜、第二段每週對帳單＋當週產業主題、第三段本人已確認的持倉動作。',
      '原生週三 Artifact 由獨立後置 lane 處理；不得為了 Artifact 缺件停稿、補寫假 Artifact 或把課表月份當成買賣日期。',
    ] : []),
    '',
    '硬禁止：不得取得或釋放 cowork-session-guard；不得改 registry、錄音綁定、已凍結原料、tools/、排程；',
    '不得寫 Notion、圖卡或發布；不得改寫本人持倉；不得偽造 mtime。',
    '',
  ]
  if (rejection) {
    lines.push('本輪是修訂輪。Code 交付 lane 對上一版提出下列具體 issue，逐條處理，不要重抓原料、不要重做研究：')
    for (const issue of rejection.issues) lines.push(`  - ${String(issue).replaceAll('`', "'")}`)
    lines.push('')
  }
  lines.push(`你的 stdout/stderr 會寫進 ${logRelative}，parent 會讀它。workspace 根：${workspaceRoot}。`)
  return lines.join('\n')
}

export async function runAuthorJob({
  podcastDir = ROOT,
  workspaceRoot = path.resolve(ROOT, '../../..'),
  now = new Date(),
  check = false,
  inspect = inspectCoworkHandoff,
  acquire = acquireGuard,
  release = releaseGuard,
  runner = runAuthorChild,
  handoff = runHandoffStep,
  authorRole = podcastAuthorRole,
  reconcile = reportAutomaticReconcile,
  transactionMarker = DEFAULT_TRANSACTION_MARKER,
  cardsProtected = true,
  model = DEFAULT_MODEL,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  rejectionSource = pendingCodeRejection,
} = {}) {
  const root = path.resolve(podcastDir)
  if (transactionMarker !== AUTHOR_TRANSACTION_RELATIVE) throw new AuthorJobError('AUTHOR_MARKER_CONTRACT_MISMATCH')
  const contract = loadEpisodeContract({ podcastDir: root, episodeArg: 'auto' })
  const ep = contract.episodeArg
  const entry = contract.registry
  const clock = taipeiClock(now)
  const window = resolveAuthorWindow(now)
  const role = authorRole(entry)
  const stateRelative = `data/author-jobs/${ep}/latest.json`
  const stateFile = safeFile(root, stateRelative)
  const markerFile = safeFile(root, `${ep}/${transactionMarker}`)
  const readState = () => {
    try {
      const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'))
      if (state?.schema_version !== AUTHOR_SCHEMA_VERSION || state.episode !== ep) throw Error('state schema／episode 不符')
      return state
    } catch (error) {
      if (error.code === 'ENOENT') return null
      throw new AuthorJobError(`AUTHOR_STATE_INVALID ${stateRelative}: ${error.message}`)
    }
  }
  const base = {
    schema_version: AUTHOR_SCHEMA_VERSION, episode: ep, air_date: entry.air_date,
    slot_type: entry.slot_type, author_role: role, window: window?.id ?? null,
    checked_at: now.toISOString(), cards_protected: cardsProtected === true,
    scope: `${entry.slot_type === 'wed' ? 'wednesday' : 'friday'} research and manuscript authoring only; not recording-ready, mutual review, cards, Notion or publishing`,
  }

  if (check) {
    const prior = readState()
    return {
      ...base, read_only: true, active_episode: ep, today: clock.date, weekday: clock.weekday,
      state_file: stateRelative, state_status: prior?.status ?? 'NOT_STARTED',
      state_window: prior?.window ?? null, state_attempt: prior?.attempt ?? 0,
      transaction_marker: `${ep}/${transactionMarker}`,
      transaction_marker_present: fingerprint(root, `${ep}/${transactionMarker}`) !== null,
      due: role === 'claude-code' && entry.air_date === clock.date && entry.slot_type === clock.weekday &&
        ['planned', 'in_production'].includes(entry.status) && window !== null,
    }
  }

  // 非本日／非週三週五／非本 job 的集／時窗外：一律不寫 state，不動任何檔。
  if (role !== 'claude-code' || !['wed', 'fri'].includes(entry.slot_type) || entry.air_date !== clock.date ||
    entry.slot_type !== clock.weekday || !['planned', 'in_production'].includes(entry.status) || window === null) {
    return { ...base, status: 'NOT_DUE' }
  }

  const observedBefore = inspect({ podcastDir: root, episodeArg: ep, now })
  // 錄完保護：零模型、零寫入，連 state 都不落（不改歷史）。
  if (['RECORDED_PROTECTED', 'RECORDING_STATE_BLOCKED', 'SKIPPED'].includes(observedBefore.state)) {
    return { ...base, status: observedBefore.state, errors: observedBefore.errors, next_action: observedBefore.next_action }
  }
  const prior = readState()
  const sameWindow = prior?.episode === ep && prior?.window === window.id
  // 先處理交易與既有主筆狀態，再處理缺料等待。否則缺料期間會把外部 marker
  // 或仍在／剛中斷的 AUTHORING 靜音成 WAITING_SOURCE，失去交 Code 的警報。
  let ownMarker = false
  if (fingerprint(root, `${ep}/${transactionMarker}`) !== null) {
    let parsed = null
    try { parsed = JSON.parse(fs.readFileSync(markerFile, 'utf8')) } catch { parsed = null }
    ownMarker = parsed?.schema_version === AUTHOR_SCHEMA_VERSION && parsed?.episode === ep
    if (!ownMarker) {
      return {
        ...base, status: 'AUTHOR_TRANSACTION_PRESENT', transaction_marker: `${ep}/${transactionMarker}`,
        next_action: '路徑上有非本 job 寫的交易 marker：consumer 應停止消費，由 Code 核對後移除，不由本 job 自動清除。',
      }
    }
  }
  if (['AUTHORING', 'AUTHOR_GROUP_ALIVE', 'PREPARING'].includes(prior?.status)) {
    const pgid = prior.child?.pgid
    let alive = false
    if (Number.isInteger(pgid) && pgid > 0) {
      try { process.kill(-pgid, 0); alive = true } catch (error) { alive = error.code !== 'ESRCH' }
    }
    if (sameWindow || alive) {
      return {
        ...base, status: alive ? 'AUTHOR_GROUP_ALIVE' : 'AUTHOR_INTERRUPTED',
        attempt: prior.attempt, model_calls: prior.model_calls ?? 0, child: prior.child ?? null,
        state_file: stateRelative, lock_dir: `${ep}/cowork/.session-lock`,
        transaction_marker: `${ep}/${transactionMarker}`,
        next_action: alive
          ? '主筆子程序群組仍在執行：不叫模型、不釋鎖、不改 registry；交 Code 人工核對上列 pid/pgid 與 log。'
          : '上一輪主筆中斷且 process group 已消失：本 window 額度已用掉，不自動接管。交 Code 核對上列現場路徑。',
      }
    }
  }
  if (sameWindow && (prior.model_calls ?? 0) > 0) {
    return { ...base, status: 'WINDOW_ATTEMPT_USED', attempt: prior.attempt, model_calls: prior.model_calls, previous_status: prior.status }
  }
  // 上游 brief／episode cowork 目錄尚未落地時，不能先取 writer guard。
  // 否則 guard 會因缺目錄直接 throw，讓 launchd 只留下 exit 2，下一個 tick
  // 既沒有 WAITING_SOURCE 收據，也沒有可讀的 next_action。先回報等待，讓
  // post-close producer 完成後，16:30／18:30 能在同一窗口重試。
  if (observedBefore.state === 'INBOX_TRANSACTION_BLOCKED') {
    return {
      ...base,
      status: observedBefore.state,
      transaction_marker: `${ep}/cowork/inbox-transaction.json`,
      errors: observedBefore.errors,
      next_action: observedBefore.next_action,
    }
  }
  if (observedBefore.state === 'INPUT_BLOCKED') {
    return {
      ...base,
      status: 'WAITING_SOURCE',
      observed_state: observedBefore.state,
      model_calls: 0,
      transaction_marker_present: ownMarker,
      errors: observedBefore.errors,
      next_action: observedBefore.next_action,
    }
  }

  // 先建立 durable state 目錄，再取得 writer guard。若磁碟滿或目錄建立失敗，
  // 必須在拿鎖前失敗，不能留下沒有 token 可回收的殘鎖。
  const jobDir = path.dirname(stateFile)
  fs.mkdirSync(jobDir, { recursive: true })

  let guard
  try { guard = acquire({ podcastDirArg: root, episodeArg: ep, actor: 'claude-code' }) }
  catch (error) {
    if (String(error.message).includes('BUSY')) {
      return {
        ...base,
        status: 'GUARD_BUSY',
        lock_dir: `${ep}/cowork/.session-lock`,
        next_action: 'writer guard BUSY：不搶鎖、不按年齡清除；交 Code 核對持鎖程序與 owner，下一個 tick 再試。',
      }
    }
    throw error
  }

  let state = sameWindow ? prior : {
    ...base, status: 'STARTING', window: window.id, attempt: (prior?.episode === ep ? prior.attempt ?? 0 : 0) + 1,
    model_calls: 0, steps: [], started_at: now.toISOString(),
    handled_rejection_sha256: prior?.episode === ep ? prior.handled_rejection_sha256 ?? null : null,
  }
  state.checked_at = now.toISOString()
  const persist = () => atomic(stateFile, state)
  // 接手自己上一輪留下的 marker：收尾成功才移除，失敗仍然留著擋 consumer。
  let markerHeld = ownMarker
  let guardStuck = null

  const record = (label, value) => { state.steps.push({ label, ...value, at: new Date().toISOString() }); persist() }
  const markerBody = () => ({
    schema_version: AUTHOR_SCHEMA_VERSION, episode: ep, window: window.id, attempt: state.attempt,
    opened_at: new Date().toISOString(), state_file: stateRelative,
    note: '本機 Claude Code 主筆交易進行中；所有 consumer 停止消費 staged，直到 Code 核對後移除。',
  })
  const openTransaction = () => { if (!markerHeld) { atomic(markerFile, markerBody()); markerHeld = true } }
  const closeTransaction = () => {
    if (!markerHeld) return
    try { fs.unlinkSync(markerFile) } catch (error) { if (error.code !== 'ENOENT') throw error }
    markerHeld = false
  }

  // 模型只在這裡被叫；attempt/AUTHORING 一定先落地再 spawn。
  const callModel = async (phase, briefText) => {
    const logRelative = `data/author-jobs/${ep}/attempt-${state.attempt}-${window.slug}-${phase}.log`
    const briefFile = path.join(jobDir, `brief-${state.attempt}-${window.slug}-${phase}.md`)
    atomic(briefFile, `${briefText}\n`)
    state.status = 'AUTHORING'
    state.phase = phase
    state.model_calls = (state.model_calls ?? 0) + 1
    state.child = null
    persist()
    openTransaction()
    const result = await runner('/bin/bash', [path.join(workspaceRoot, 'scripts/launch-claude.sh'), '--local', briefFile], {
      cwd: workspaceRoot, log: safeFile(root, logRelative), timeoutMs,
      env: { ...process.env, CLAUDE_MODEL: model },
      onSpawn: child => { state.child = { ...child, phase, started_at: new Date().toISOString() }; persist() },
    })
    state.child = { ...(state.child ?? {}), ...result, finished_at: new Date().toISOString() }
    record(`author-${phase}`, { code: result.code, group_gone: result.group_gone, log: logRelative })
    if (!result.group_gone) {
      state.status = 'AUTHOR_GROUP_ALIVE'
      state.next_action = '主筆子程序群組在 timeout 之後仍未消失：保留 guard 與交易 marker，不釋鎖，交 Code 人工處置。'
      persist()
      throw new AuthorJobError('AUTHOR_GROUP_ALIVE')
    }
    if (result.code !== 0) {
      state.status = 'AUTHOR_CHILD_FAILED'
      state.error = result.error ?? `exit ${result.code}`
      state.next_action = `主筆子程序未成功（${state.error}）；看 ${logRelative}。本 window 額度已用掉，不重叫模型。`
      persist()
      throw new AuthorJobError('AUTHOR_CHILD_FAILED')
    }
  }

  try {
    let observed = inspect({ podcastDir: root, episodeArg: ep, now })
    state.source_sha256 = { research_brief: fingerprint(root, `${ep}/cowork/brief.research.json`) }
    // 取鎖之後重驗一次：另一個 writer 可能剛放掉鎖並改變了錄完狀態或當集。
    if (['RECORDED_PROTECTED', 'RECORDING_STATE_BLOCKED', 'SKIPPED', 'INBOX_TRANSACTION_BLOCKED'].includes(observed.state)) {
      state.status = observed.state; state.errors = observed.errors; state.next_action = observed.next_action
      persist(); return state
    }
    if (['INPUT_BLOCKED', 'WRITING_BINDING_BLOCKED'].includes(observed.state)) {
      // raw 未到／brief 綁定有差異：不算 attempt，同 window 下一 tick 可再驗。
      state.status = 'WAITING_SOURCE'; state.observed_state = observed.state
      state.errors = observed.errors; state.next_action = observed.next_action
      persist(); return state
    }

    if (['RESEARCH_REQUIRED', 'RESEARCH_REPAIR_REQUIRED'].includes(observed.state)) {
      await callModel('research', researchBriefText({
        root, episode: ep, airDate: entry.air_date, slotType: entry.slot_type, workspaceRoot,
        logRelative: `data/author-jobs/${ep}/attempt-${state.attempt}-${window.slug}-research.log`,
      }))
      observed = inspect({ podcastDir: root, episodeArg: ep, now })
      if (['RESEARCH_REQUIRED', 'RESEARCH_REPAIR_REQUIRED'].includes(observed.state)) {
        state.status = 'RESEARCH_REPAIR_REQUIRED'; state.errors = observed.errors
        state.next_action = entry.slot_type === 'fri'
          ? '主筆交出的研究包（含 Friday 兩事件檔）未通過既有 staged checker；本 window 額度已用掉。'
          : '主筆交出的週三研究包未通過既有 staged checker；本 window 額度已用掉。'
        persist(); return state
      }
    }

    if (observed.state === 'WRITING_PREPARE_REQUIRED') {
      const logRelative = `data/author-jobs/${ep}/attempt-${state.attempt}-${window.slug}-prepare.log`
      state.status = 'PREPARING'; state.phase = 'writing-prepare'; state.child = null; persist()
      openTransaction()
      const result = await handoff({
        podcastDir: root, episode: ep, phase: 'writing', log: safeFile(root, logRelative), runner,
        onSpawn: child => { state.child = { ...child, phase: 'writing-prepare', started_at: new Date().toISOString() }; persist() },
      })
      state.child = { ...(state.child ?? {}), ...result, phase: 'writing-prepare', finished_at: new Date().toISOString() }
      record('writing-prepare', { code: result.code, log: logRelative })
      if (result.group_gone === false) {
        state.status = 'AUTHOR_GROUP_ALIVE'; persist()
        throw new AuthorJobError('AUTHOR_GROUP_ALIVE')
      }
      if (result.code !== 0) {
        state.status = 'PREPARE_FAILED'
        state.error = result.error ?? `exit ${result.code}`
        state.next_action = `writing prepare 未通過（promote-friday-events／build-cowork-brief）；看 ${logRelative}。不重抓原料，不自動恢復。`
        persist(); return state
      }
      observed = inspect({ podcastDir: root, episodeArg: ep, now })
      state.source_sha256.writing_brief = fingerprint(root, `${ep}/cowork/brief.writing.json`)
    }

    if (observed.state === 'SELF_REVIEWED_DRAFT') {
      const rejection = rejectionSource({ root, episode: ep, state })
      if (!rejection) {
        state.status = 'NOOP_SELF_REVIEWED_DRAFT'
        state.next_action = '當版自審稿已在；Code 交付 lane 沒有針對這一版的新退稿，本輪不叫模型。'
        // 真 checker 說整組 staged 已一致，交易就結束了；殘留 marker 會永久擋住 delivery 與圖卡。
        closeTransaction()
        persist(); return state
      }
      state.pending_rejection = rejection
      observed = { state: 'WRITING_REVIEW_REQUIRED' }
    }

    if (['WRITING_REQUIRED', 'WRITING_REVIEW_REQUIRED'].includes(observed.state)) {
      await callModel('writing', writingBriefText({
        root, episode: ep, airDate: entry.air_date, slotType: entry.slot_type, workspaceRoot,
        logRelative: `data/author-jobs/${ep}/attempt-${state.attempt}-${window.slug}-writing.log`,
        rejection: state.pending_rejection ?? null,
      }))
      observed = inspect({ podcastDir: root, episodeArg: ep, now })
    }

    state.observed_state = observed.state
    state.errors = observed.errors
    if (observed.state !== 'SELF_REVIEWED_DRAFT') {
      state.status = observed.state === 'WRITING_REVIEW_REQUIRED' ? 'SELF_REVIEW_INCOMPLETE' : observed.state
      state.next_action = observed.next_action ?? '主筆交出的稿件未通過既有 staged checker；本 window 額度已用掉，不重叫模型。'
      persist(); return state
    }

    // 只有真的走到 SELF_REVIEWED_DRAFT 才記 output 指紋與已處理的退稿版本。
    const outputFiles = [...researchStageFiles(entry.slot_type), 'broadcast-script.md', 'title-and-description.md']
    state.output = {
      staged: Object.fromEntries(outputFiles
        .map(name => [name, fingerprint(root, `${ep}/cowork/staged/${name}`)])),
      review_md: fingerprint(root, `${ep}/cowork/review.md`),
    }
    if (entry.slot_type === 'fri') {
      state.output.source_register = JSON.parse(fs.readFileSync(safeFile(root, `${ep}/cowork/staged/event-review-verdicts.json`), 'utf8')).source_register ?? null
    }
    try {
      const inputs = deliveryInputs(root, ep); delete inputs[`${ep}/cowork/review.md`]
      state.output.delivery_input_sha256 = digest(inputs)
    } catch (error) { state.output.delivery_input_sha256 = null; state.output.delivery_input_error = error.message }
    if (state.pending_rejection) {
      state.handled_rejection_sha256 = state.pending_rejection.input_sha256
      delete state.pending_rejection
    }
    state.status = 'SELF_REVIEWED_DRAFT'
    state.completed_at = new Date().toISOString()
    state.next_action = '主筆本輪完成自審稿。錄前互審、錄前驗收、Notion 與圖卡各自另驗；本收據不宣稱可錄。'
    // 交易正常收尾才移除 marker；異常一律留著讓 consumer 停下。
    closeTransaction()
    persist()
    return state
  } catch (error) {
    if (!state) throw error
    if (!/^AUTHOR_(GROUP_ALIVE|CHILD_FAILED)$/u.test(error.message)) {
      state.status = 'AUTHOR_REPAIR_REQUIRED'
      state.error = error.message
      state.next_action = '主筆流程中止，保留交易 marker 與現場，交 Code 核對；不自動接管、不重叫模型。'
      persist()
    }
    return state
  } finally {
    // group 還活著就不釋鎖：釋鎖等於把一個還在寫 staged 的孫程序放進無保護狀態。
    if (guard && state?.status !== 'AUTHOR_GROUP_ALIVE') {
      try {
        release({ podcastDirArg: root, episodeArg: ep, token: guard.token })
        reconcile({
          podcastDir: root, episode: ep, trigger: 'guard-release',
          // launchd 的 author.out.log 要保持一行一筆 JSON；對帳文字寫進 durable
          // state.steps，不把裸文字混進主程序 stdout。自訂 reconcile 仍可忽略此欄。
          log: { log: line => record('automatic-reconcile', { line }) },
        })
      } catch (error) {
        guardStuck = error.message
        state.status = 'AUTHOR_GUARD_STUCK'
        state.error = guardStuck
        state.lock_dir = `${ep}/cowork/.session-lock`
        state.next_action = `guard 無法釋放（${guardStuck}）：不自動清除，交 Code 人工核對 ${state.lock_dir}。`
        persist()
      }
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const rest = process.argv.slice(2).filter(a => a !== '--check')
    if (rest.length) throw new AuthorJobError('只接受 --check；正式執行由 launchd job 觸發')
    const result = await runAuthorJob({ check: process.argv.includes('--check') })
    // launchd 的 author.out.log 供後續機器對帳；維持一行一筆 JSON。
    console.log(JSON.stringify(result))
    if (!result.read_only && /FAILED|BLOCKED|STUCK|ALIVE|INTERRUPTED|REPAIR_REQUIRED|PRESENT|BUSY/u.test(result.status)) process.exitCode = 1
  } catch (error) {
    console.error(`AUTHOR_JOB_BLOCKED ${error.message}`)
    process.exitCode = 2
  }
}
