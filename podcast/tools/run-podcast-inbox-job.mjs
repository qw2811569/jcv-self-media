#!/usr/bin/env node
// 免 VM 收件線：Cowork 不再直接寫 staged／review／guard，只把一個完整 JSON envelope 放進
// ep<N>/cowork/inbox/<request_id>.json；Code 在既有十分鐘 tick 內先跑這支：凍結 → 用同一段
// checker 判斷（checkStagedContent）→ 取 writer guard → 留 durable transaction marker →
// 原樣 bytes 採用 → 真 postcheck（checkCoworkStaged）→ 移 marker → research 採用後自動跑
// writing prepare → 釋鎖。每一包留 inbox-receipts/<request_id>/ 收據；Cowork 只讀
// ep<N>/cowork/inbox-status.json（含可直接填的 envelope_template）。
//
// 安全邊界（v1）：marker 只要 lexists，所有 consumer／checker 一律 BLOCK；caught error 能精確
// before/after rollback 才釋鎖，否則留 marker＋留 guard 交人；crash 後不自動接管、不 kill pid，
// 人工用 --resolve-transaction 明示處理。不新增排程、不無限重試、不抓原料、不改歷史集。
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

import { loadEpisodeContract } from './lib/episode-contract.mjs'
import { inspectCoworkHandoff } from './run-cowork-handoff.mjs'
import { acquireGuard, releaseGuard } from './cowork-session-guard.mjs'
import {
  checkCoworkStaged, checkStagedContent, INBOX_TRANSACTION_MARKER, inboxTransactionExists,
  inboxTransactionMarkerPath, readInboxTransactionMarker,
} from './check-cowork-staged.mjs'
import { inspectFridayEventDocuments } from './check-friday-events.mjs'
import { FRIDAY_EVENT_FILES } from './promote-friday-events.mjs'
import { COWORK_SELF_REVIEW_FENCE_TAG, COWORK_SELF_REVIEW_SCHEMA_VERSION } from './lib/cowork-editorial-review.mjs'
import { reportAutomaticReconcile } from './lib/cowork-handoff-receipt.mjs'

const DEFAULT_PODCAST_DIR = path.resolve(import.meta.dirname, '..')
export const INBOX_SCHEMA_VERSION = 'cowork-inbox/1'
export const INBOX_STATUS_SCHEMA_VERSION = 'cowork-inbox-status/1'
export const INBOX_TRANSACTION_SCHEMA_VERSION = 'cowork-inbox-transaction/1'
export const INBOX_STATUS_FILE = 'inbox-status.json'
export const INBOX_DIR = 'inbox'
export const INBOX_RECEIPTS_DIR = 'inbox-receipts'
export { INBOX_TRANSACTION_MARKER, inboxTransactionExists, inboxTransactionMarkerPath, readInboxTransactionMarker }

export const REQUEST_ID_RE = /^\d{8}T\d{6}Z-[a-z0-9]{6,32}$/u
export const ENVELOPE_MAX_BYTES = 2 * 1024 * 1024
export const MAX_CONSUME_PER_TICK = 3
export const PENDING_INCOMPLETE_TICKS = 2
export const WRITING_PREPARE_MAX_ATTEMPTS = 3
const FIRST_EPISODE = 55
const SHA_RE = /^[a-f0-9]{64}$/u
const PHASES = new Set(['research', 'writing'])
const RESEARCH_STATES = new Set(['RESEARCH_REQUIRED', 'RESEARCH_REPAIR_REQUIRED', 'WRITING_PREPARE_REQUIRED'])
const WRITING_STATES = new Set(['WRITING_REQUIRED', 'WRITING_REVIEW_REQUIRED', 'SELF_REVIEWED_DRAFT'])
const NOT_DUE_STATES = new Set(['SKIPPED', 'RECORDED_PROTECTED', 'RECORDING_STATE_BLOCKED'])
const RESEARCH_FILES = Object.freeze(['research-pack.md'])
const WRITING_FILES = Object.freeze(['broadcast-script.md', 'title-and-description.md'])
const SELF_REVIEW_ANSWER_KEYS = Object.freeze(['promise', 'sequence', 'listener', 'delivery'])

const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex')
const taipei = (now, options) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', ...options }).format(now)

class InboxError extends Error {
  constructor(message, verdict) { super(message); this.name = 'InboxError'; this.verdict = verdict }
}
const reject = (verdict, message) => { throw new InboxError(message, verdict) }

function isPlainObject(value) { return value !== null && typeof value === 'object' && !Array.isArray(value) }

// lstat 版 fingerprint：symlink／目錄／越界一律 throw，只有 ENOENT 才是 null。
// 所有 relative 都是本檔常數＋已驗 request_id 拼出來的，不接受 Cowork 給的路徑。
function fingerprint(root, relative) {
  const file = path.join(root, relative)
  let stats
  try { stats = fs.lstatSync(file) } catch (error) { if (error.code === 'ENOENT') return null; throw error }
  if (stats.isSymbolicLink() || !stats.isFile()) throw Error(`INBOX_UNSAFE_PATH ${relative} 不是 regular file`)
  return sha(fs.readFileSync(file))
}
function readBytes(root, relative) {
  const file = path.join(root, relative)
  const stats = fs.lstatSync(file)
  if (stats.isSymbolicLink() || !stats.isFile()) throw Error(`INBOX_UNSAFE_PATH ${relative} 不是 regular file`)
  return fs.readFileSync(file)
}
function requireRealDir(target, label) {
  let stats
  try { stats = fs.lstatSync(target) } catch (error) { if (error.code === 'ENOENT') return null; throw error }
  if (stats.isSymbolicLink() || !stats.isDirectory()) throw Error(`INBOX_UNSAFE_PATH ${label} 必須是真目錄且不得為 symlink：${target}`)
  return stats
}
// 同目錄 temp + rename；bytes 原樣寫，零正規化（反例 A：SHA 必須與 envelope 字串算的相等）。
function atomicWrite(file, bytes, mode = 0o644) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const temp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`
  fs.writeFileSync(temp, bytes, { mode })
  fs.renameSync(temp, file)
}
const atomicJson = (file, value) => atomicWrite(file, `${JSON.stringify(value, null, 2)}\n`, 0o600)
const utf8 = text => Buffer.from(text, 'utf8')

function fenceRegex() { return new RegExp('```' + COWORK_SELF_REVIEW_FENCE_TAG + '[ \\t]*\\r?\\n[\\s\\S]*?```', 'gu') }

// review.md 是合併不是覆寫：只換唯一那個 fenced block、append 一節散文；Code 的
// 「## Code delivery …」段一字不動。review_append 全部 backtick 變 entity，造不出第二個 fence。
export function mergeReviewMarkdown({ existing, episode, selfReview, reviewAppend, requestId, observedAt }) {
  const fence = '```' + COWORK_SELF_REVIEW_FENCE_TAG + '\n' + JSON.stringify(selfReview, null, 2) + '\n```'
  const matches = [...(existing ?? '').matchAll(fenceRegex())]
  if (matches.length > 1) reject('REJECTED_REVIEW_STATE', `review.md 出現 ${matches.length} 個 cowork-self-review fenced block，交 Code 人工整理後再交`)
  let base
  if (matches.length === 1) base = existing.replace(fenceRegex(), () => fence)
  else {
    const head = existing && existing.trim() ? existing.replace(/\s+$/u, '') : `# ${episode.toUpperCase()} 研究與寫稿協作紀錄`
    base = `${head}\n\n${fence}\n`
  }
  const sanitized = reviewAppend.replaceAll('`', '&#96;')
  return `${base.replace(/\s+$/u, '')}\n\n## Cowork inbox ${requestId} ${observedAt}\n\n${sanitized}\n`
}

function expectedFiles(phase, slotType) {
  if (phase === 'research') return slotType === 'fri' ? [...RESEARCH_FILES, ...FRIDAY_EVENT_FILES] : [...RESEARCH_FILES]
  return [...WRITING_FILES]
}

function validateShape(envelope, { episode, airDate, slotType }) {
  if (!isPlainObject(envelope)) reject('REJECTED_SHAPE', 'envelope 頂層必須是 object')
  if (envelope.schema_version !== INBOX_SCHEMA_VERSION) reject('REJECTED_SHAPE', `schema_version 需為 ${INBOX_SCHEMA_VERSION}`)
  if (!PHASES.has(envelope.phase)) reject('REJECTED_SHAPE', 'phase 需為 research 或 writing')
  if (typeof envelope.brief_sha256 !== 'string' || !SHA_RE.test(envelope.brief_sha256)) reject('REJECTED_SHAPE', 'brief_sha256 需為 64 位 hex（抄 inbox-status.brief_sha256[phase]）')
  if (!isPlainObject(envelope.prior_adopted)) reject('REJECTED_SHAPE', 'prior_adopted 需為 object（抄 inbox-status.adopted）')
  if (!isPlainObject(envelope.files)) reject('REJECTED_SHAPE', 'files 需為 object')
  if (envelope.episode !== episode || envelope.air_date !== airDate) {
    reject('REJECTED_NOT_DUE', `envelope episode/air_date=${JSON.stringify(envelope.episode)}/${JSON.stringify(envelope.air_date)}，本日 active 是 ${episode}/${airDate}`)
  }
  const expected = expectedFiles(envelope.phase, slotType)
  const actual = Object.keys(envelope.files).sort()
  if (JSON.stringify(actual) !== JSON.stringify([...expected].sort())) {
    reject('REJECTED_FILE_SET', `files 必須恰為 ${expected.join('、')}，實際 ${actual.join('、') || '（空）'}`)
  }
  for (const [name, value] of Object.entries(envelope.files)) {
    if (typeof value !== 'string' || !value.trim()) reject('REJECTED_CONTENT', `files.${name} 必須是非空 UTF-8 字串`)
    if (value.startsWith('﻿')) reject('REJECTED_CONTENT', `files.${name} 不得以 BOM 開頭`)
  }
  if (envelope.phase === 'writing') {
    if (!isPlainObject(envelope.self_review)) reject('REJECTED_SHAPE', 'writing envelope 需 self_review 物件（cowork-self-review/1，不是字串）')
    if (JSON.stringify(envelope.self_review).includes('`')) reject('REJECTED_CONTENT', 'self_review 內不得含 backtick')
    if (typeof envelope.review_append !== 'string' || !envelope.review_append.trim()) reject('REJECTED_SHAPE', 'writing envelope 需非空 review_append（稿錄回看 3–5 行、採用理由、缺件）')
    if (envelope.review_append.startsWith('﻿')) reject('REJECTED_CONTENT', 'review_append 不得以 BOM 開頭')
  }
}

function readJsonDoc(text, label) {
  let value
  try { value = JSON.parse(text) } catch (error) { reject('REJECTED_CONTENT', `${label} JSON 解析失敗：${error.message}`) }
  if (!isPlainObject(value)) reject('REJECTED_CONTENT', `${label} 根節點必須是 object`)
  return value
}

function defaultPrepare({ root, episode, logFile }) {
  const result = spawnSync(process.execPath, [
    path.join(root, 'tools/run-cowork-handoff.mjs'), '--episode', episode, '--phase', 'writing', '--mode', 'prepare', '--podcast-dir', root,
  ], { cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, timeout: 10 * 60_000 })
  fs.appendFileSync(logFile, `# ${new Date().toISOString()} exit=${result.status ?? 'error'} ${result.error?.message ?? ''}\n${result.stdout ?? ''}\n${result.stderr ?? ''}\n`)
  return { code: result.error ? 127 : result.status ?? 1, error: result.error?.message ?? null }
}

function envelopeTemplate({ episode, airDate, phase, briefSha, adopted, adoptedCopies, slotType }) {
  if (!phase) return null
  const files = expectedFiles(phase, slotType)
  const template = {
    schema_version: INBOX_SCHEMA_VERSION,
    request_id: '<YYYYMMDD>T<HHMMSS>Z-<6到32個 a-z0-9>（你自產，每包新 ID，永不改寫舊包）',
    episode, air_date: airDate, phase,
    brief_sha256: briefSha,
    prior_adopted: Object.fromEntries(files.map(name => [name, adopted[name] ?? null])),
    files: Object.fromEntries(files.map(name => [name, `<${name} UTF-8 全文；LF；無 BOM>`])),
  }
  if (phase === 'writing') {
    template.self_review = {
      schema_version: COWORK_SELF_REVIEW_SCHEMA_VERSION, episode,
      reviewed_at: '<ISO UTC，例 2026-09-18T08:00:00Z，不得晚於現在>',
      sources: {
        research: { sha256: adopted['research-pack.md'] ?? '<已採用 research-pack.md 的 sha256>' },
        script: { sha256: '<sha256(utf8(files["broadcast-script.md"]))>' },
        title: { sha256: '<sha256(utf8(files["title-and-description.md"]))>' },
      },
      answers: Object.fromEntries(SELF_REVIEW_ANSWER_KEYS.map(key => [key, { answer: '<短答>', anchor: '<稿中一段原文>' }])),
      lessons: { applied: [], next_check: '<未採用原因或下次驗法>' },
      blocking_findings: [],
      ...(adoptedCopies['broadcast-script.md'] ? { voice_revision: `<只改口吻才填：{"baseline_path":"${adoptedCopies['broadcast-script.md']}","baseline_sha256":"${adopted['broadcast-script.md']}"}；否則整個 key 拿掉>` } : {}),
    }
    template.review_append = '<給 review.md 的散文：稿錄回看 3–5 行、採用理由、缺件；不要放 fenced block>'
  }
  return template
}

function nextPhaseFor(state) {
  if (RESEARCH_STATES.has(state)) return 'research'
  if (WRITING_STATES.has(state)) return 'writing'
  return null
}

// adopted_copies：從收據反推，不另存隱藏狀態——某份 ACCEPTED 收據的 after sha 等於磁碟現值，
// 它的 after/ 副本就是「上一版採用稿」，Cowork 的 voice_revision.baseline_path 只能指這裡。
function adoptedCopies(root, episode, adopted) {
  const copies = {}
  const receiptsRoot = path.join(root, episode, 'cowork', INBOX_RECEIPTS_DIR)
  if (!requireRealDir(receiptsRoot, INBOX_RECEIPTS_DIR)) return copies
  for (const id of fs.readdirSync(receiptsRoot).sort()) {
    if (!REQUEST_ID_RE.test(id)) continue
    let result
    try { result = JSON.parse(fs.readFileSync(path.join(receiptsRoot, id, 'result.json'), 'utf8')) } catch { continue }
    if (result?.verdict !== 'ACCEPTED') continue
    for (const target of result.targets ?? []) {
      if (target.name in adopted && adopted[target.name] === target.after_sha256 && target.copy) copies[target.name] = target.copy
    }
  }
  return copies
}

export async function runInboxJob({
  podcastDir = DEFAULT_PODCAST_DIR, now = new Date(),
  inspect = inspectCoworkHandoff, stagedChecker = checkCoworkStaged, fridayInspector = inspectFridayEventDocuments,
  acquire = acquireGuard, release = releaseGuard, prepare = defaultPrepare, reconcile = reportAutomaticReconcile,
  maxConsume = MAX_CONSUME_PER_TICK, voiceRunner = spawnSync,
} = {}) {
  const root = fs.realpathSync(path.resolve(podcastDir))
  const contract = loadEpisodeContract({ podcastDir: root, episodeArg: 'auto' })
  const episode = contract.episodeArg
  const entry = contract.registry
  const today = taipei(now, { year: 'numeric', month: '2-digit', day: '2-digit' })
  const hour = Number(taipei(now, { hour: '2-digit', hourCycle: 'h23' }))
  const observedAt = now.toISOString()
  const base = { episode, air_date: entry.air_date, observed_at: observedAt, scope: 'cowork inbox adoption only; not mutual review, cards, Notion or publishing' }
  if (contract.episode < FIRST_EPISODE || entry.air_date !== today || !['planned', 'in_production'].includes(entry.status) || hour < 15 || hour >= 23) {
    return { ...base, status: 'SKIPPED', blocks_consumers: false, reason: '非本日 15–23 active 待製作集，不讀 inbox、不寫 status' }
  }
  const coworkDir = path.join(root, episode, 'cowork')
  if (!requireRealDir(coworkDir, 'cowork')) return { ...base, status: 'SKIPPED', blocks_consumers: false, reason: 'cowork 目錄不存在（上游未跑）' }
  const statusFile = path.join(coworkDir, INBOX_STATUS_FILE)
  // writing prepare 會在本 tick 內生出 brief.writing.json，所以每次用到都重算，不快取。
  const briefShaNow = () => ({ research: fingerprint(root, `${episode}/cowork/brief.research.json`), writing: fingerprint(root, `${episode}/cowork/brief.writing.json`) })
  const briefSha = briefShaNow()
  const adoptedNow = () => Object.fromEntries([...RESEARCH_FILES, ...FRIDAY_EVENT_FILES, ...WRITING_FILES].map(name => [name, fingerprint(root, `${episode}/cowork/staged/${name}`)]))
  let prior = null
  try { prior = JSON.parse(fs.readFileSync(statusFile, 'utf8')) } catch { prior = null }
  if (prior?.episode !== episode) prior = null
  const status = {
    schema_version: INBOX_STATUS_SCHEMA_VERSION, ...base, handoff_state: null, handoff_errors: [], handoff_next_action: null,
    blocks_consumers: false, transaction: null, brief_sha256: briefSha, adopted: adoptedNow(), adopted_copies: {},
    requests: [], unexpected_entries: [], writing_prepare: prior?.writing_prepare ?? null, next_phase: null, envelope_template: null, next_action: null,
  }
  const persist = () => { status.brief_sha256 = briefShaNow(); status.adopted = adoptedNow(); status.adopted_copies = adoptedCopies(root, episode, status.adopted); atomicJson(statusFile, status) }

  // 1. marker：lexists 即 BLOCK，不讀內容決定放行。
  if (inboxTransactionExists(root, episode)) {
    const marker = readInboxTransactionMarker(root, episode)
    status.blocks_consumers = true
    status.transaction = marker ?? { unreadable: true, path: inboxTransactionMarkerPath(root, episode) }
    status.next_action = `免 VM 採用未完成（marker ${INBOX_TRANSACTION_MARKER} 存在）。v1 不自動接管：Code 人工核對 ${marker?.receipts_dir ?? 'inbox-receipts/<id>/'} 內 before/ after/ 與 marker targets 的 SHA，確認沒有程序還在跑後執行 node tools/run-podcast-inbox-job.mjs --resolve-transaction --episode ${episode} --request ${marker?.request_id ?? '<id>'} --confirm；命令只在每個 target 現值 ∈ {before, after} 時才動作，否則保留現場。`
    persist()
    return { ...status, status: 'INBOX_TRANSACTION_BLOCKED' }
  }

  // 2. 真 inspect：exact active／date／slot／錄後保護都在裡面。
  let observed = inspect({ podcastDir: root, episodeArg: episode, now })
  const applyObserved = () => { status.handoff_state = observed.state; status.handoff_errors = observed.errors ?? []; status.handoff_next_action = observed.next_action ?? null; status.next_phase = nextPhaseFor(observed.state) }
  applyObserved()
  if (NOT_DUE_STATES.has(observed.state)) return { ...base, status: 'SKIPPED', blocks_consumers: false, handoff_state: observed.state, reason: observed.next_action }
  if (observed.state === 'INBOX_TRANSACTION_BLOCKED') { status.blocks_consumers = true; persist(); return { ...status, status: 'INBOX_TRANSACTION_BLOCKED' } }

  // 3. inbox 目錄：symlink／非目錄 → INBOX_UNSAFE（不擋 consumer，它們不依賴 inbox）。
  const inboxDir = path.join(coworkDir, INBOX_DIR)
  const receiptsRoot = path.join(coworkDir, INBOX_RECEIPTS_DIR)
  let candidates = []
  try {
    if (requireRealDir(inboxDir, INBOX_DIR)) {
      for (const name of fs.readdirSync(inboxDir).sort()) {
        const file = path.join(inboxDir, name)
        const stats = fs.lstatSync(file)
        const id = name.endsWith('.json') ? name.slice(0, -5) : null
        if (!id || !REQUEST_ID_RE.test(id) || stats.isSymbolicLink() || !stats.isFile()) { status.unexpected_entries.push(name); continue }
        candidates.push({ id, file, size: stats.size })
      }
    }
    requireRealDir(receiptsRoot, INBOX_RECEIPTS_DIR)
  } catch (error) {
    status.next_action = `inbox 路徑異常，未讀任何 envelope：${error.message}`
    persist()
    return { ...status, status: 'INBOX_UNSAFE' }
  }
  const priorRequests = new Map((prior?.requests ?? []).map(r => [r.request_id, r]))
  const record = entryValue => { status.requests.push(entryValue); persist(); return entryValue }
  const terminal = (id, value) => { atomicJson(path.join(receiptsRoot, id, 'result.json'), { ...value, observed_at: observedAt }); return value }
  const finalStatuses = []
  let consumed = 0
  let waitingGuard = false
  let preparedThisTick = false

  for (const candidate of candidates) {
    if (consumed >= maxConsume) { status.requests.push({ request_id: candidate.id, verdict: 'DEFERRED', errors: [`本 tick 已處理 ${maxConsume} 包，下一 tick 再收`] }); continue }
    const receiptDir = path.join(receiptsRoot, candidate.id)
    let existing = null
    try { existing = JSON.parse(fs.readFileSync(path.join(receiptDir, 'result.json'), 'utf8')) } catch { existing = null }
    if (candidate.size > ENVELOPE_MAX_BYTES) {
      if (existing) continue
      record(terminal(candidate.id, { request_id: candidate.id, raw_sha256: null, verdict: 'ENVELOPE_TOO_LARGE', errors: [`envelope ${candidate.size} bytes 超過 ${ENVELOPE_MAX_BYTES}，未讀取`] }))
      continue
    }
    const raw = readBytes(root, `${episode}/cowork/${INBOX_DIR}/${candidate.id}.json`)
    const rawSha = sha(raw)
    if (existing) {
      if (existing.raw_sha256 && existing.raw_sha256 !== rawSha) record({ request_id: candidate.id, verdict: 'REQUEST_ID_REUSED', errors: [`同 ID 檔案 bytes 已改（收據 ${existing.raw_sha256.slice(0, 12)}… 現在 ${rawSha.slice(0, 12)}…）；此 ID 不再讀，請用新 request_id 重交`] })
      continue
    }
    let envelope
    try { envelope = JSON.parse(raw.toString('utf8')) } catch (error) {
      const pendingTicks = (priorRequests.get(candidate.id)?.pending_ticks ?? 0) + 1
      if (pendingTicks > PENDING_INCOMPLETE_TICKS) record(terminal(candidate.id, { request_id: candidate.id, raw_sha256: rawSha, verdict: 'REJECTED_JSON', errors: [`JSON 連續 ${pendingTicks} tick 解析失敗：${error.message}`] }))
      else record({ request_id: candidate.id, raw_sha256: rawSha, verdict: 'PENDING_INCOMPLETE', pending_ticks: pendingTicks, errors: [`JSON 解析失敗（可能仍在上傳），再等 ${PENDING_INCOMPLETE_TICKS - pendingTicks + 1} tick：${error.message}`] })
      continue
    }
    // 凍結：之後只看這份副本。
    fs.mkdirSync(receiptDir, { recursive: true })
    atomicWrite(path.join(receiptDir, 'received.json'), raw, 0o600)
    const journal = []
    const stage = (name, extra = {}) => { journal.push({ stage: name, at: new Date().toISOString(), ...extra }); atomicJson(path.join(receiptDir, 'journal.json'), journal) }
    stage('RECEIVED', { raw_sha256: rawSha })
    const outcome = await processEnvelope({
      root, episode, entry, contract, envelope, requestId: candidate.id, rawSha, receiptDir, observedAt, now,
      observed, inspect, stagedChecker, fridayInspector, acquire, release, prepare, reconcile, voiceRunner, briefSha, status, stage,
    })
    consumed += 1
    if (outcome.verdict === 'WAITING_GUARD') { waitingGuard = true; record({ request_id: candidate.id, phase: envelope.phase, raw_sha256: rawSha, verdict: 'WAITING_GUARD', errors: outcome.errors }); break }
    record(terminal(candidate.id, { request_id: candidate.id, phase: envelope.phase, raw_sha256: rawSha, ...outcome }))
    finalStatuses.push(outcome.verdict)
    if (outcome.writing_prepare) { preparedThisTick = true; if (outcome.writing_prepare.pending) finalStatuses.push('WRITING_PREPARE_FAILED') }
    if (outcome.blocks_consumers) { status.blocks_consumers = true; status.transaction = readInboxTransactionMarker(root, episode); persist(); return { ...status, status: 'INBOX_TRANSACTION_BLOCKED' } }
    observed = inspect({ podcastDir: root, episodeArg: episode, now })
    applyObserved()
    if (observed.state === 'INBOX_TRANSACTION_BLOCKED') { status.blocks_consumers = true; persist(); return { ...status, status: 'INBOX_TRANSACTION_BLOCKED' } }
  }

  // 4. research 已採用但 writing prepare 失敗過：有界重試（同一版最多 N 次），不抓原料。
  // 同一 tick 剛失敗的不立刻再試（重試是跨 tick 的有界動作，不是迴圈）。
  if (status.writing_prepare?.pending) status.adopted = adoptedNow()
  const prepareStillRelevant = status.writing_prepare?.pending && status.writing_prepare.research_sha256 === status.adopted['research-pack.md'] && (observed.state === 'WRITING_PREPARE_REQUIRED' || preparedThisTick)
  if (status.writing_prepare?.pending && !prepareStillRelevant) {
    // research 換版或 brief.writing.json 已由別的路徑產出：這筆 pending 已無意義。
    status.writing_prepare = null
  } else if (prepareStillRelevant && !preparedThisTick) {
    if (status.writing_prepare.attempts < WRITING_PREPARE_MAX_ATTEMPTS) {
      const retry = await runWritingPrepare({ root, episode, receiptDir: path.join(receiptsRoot, status.writing_prepare.request_id), acquire, release, prepare, status, observedAt })
      if (retry.verdict === 'WAITING_GUARD') waitingGuard = true
      else { observed = inspect({ podcastDir: root, episodeArg: episode, now }); applyObserved(); if (!retry.ok) finalStatuses.push('WRITING_PREPARE_FAILED') }
    } else {
      status.next_action = `writing prepare 已失敗 ${status.writing_prepare.attempts} 次，停止自動重試；Code 讀 ${status.writing_prepare.log} 修復後人工跑 node tools/run-cowork-handoff.mjs --episode ${episode} --phase writing --mode prepare`
    }
  }

  status.envelope_template = envelopeTemplate({ episode, airDate: entry.air_date, phase: status.next_phase, briefSha: status.next_phase ? briefShaNow()[status.next_phase] : null, adopted: adoptedNow(), adoptedCopies: adoptedCopies(root, episode, adoptedNow()), slotType: entry.slot_type })
  if (!status.next_action) {
    status.next_action = status.next_phase
      ? `交 ${status.next_phase} envelope 到 ${episode}/cowork/${INBOX_DIR}/<request_id>.json；prior_adopted 與 brief_sha256 一律抄本檔 adopted／brief_sha256，不用記憶值；照 envelope_template 填。`
      : `目前 handoff_state=${observed.state}，不是 Cowork 交件狀態：${observed.next_action ?? ''}`
  }
  persist()
  let finalStatus = 'INBOX_IDLE'
  if (finalStatuses.includes('ACCEPTED')) finalStatus = 'ACCEPTED'
  else if (finalStatuses.length) finalStatus = 'REJECTED'
  if (finalStatuses.includes('WRITING_PREPARE_FAILED')) finalStatus = 'WRITING_PREPARE_FAILED'
  if (waitingGuard && finalStatus === 'INBOX_IDLE') finalStatus = 'WAITING_GUARD'
  return { ...status, status: finalStatus }
}

async function processEnvelope(ctx) {
  const { root, episode, entry, contract, envelope, requestId, receiptDir, observedAt, now, observed, stagedChecker, fridayInspector, voiceRunner, briefSha, stage } = ctx
  const receiptsRelative = `${episode}/cowork/${INBOX_RECEIPTS_DIR}/${requestId}`
  let preflight = null
  try {
    validateShape(envelope, { episode, airDate: entry.air_date, slotType: entry.slot_type })
    const phase = envelope.phase
    const expectedStates = phase === 'research' ? RESEARCH_STATES : WRITING_STATES
    if (!expectedStates.has(observed.state)) {
      reject('REJECTED_PHASE_STATE', `目前 handoff_state=${observed.state}，不接受 ${phase} envelope（${observed.next_action ?? ''}）${observed.errors?.length ? '：' + observed.errors.join('；') : ''}`)
    }
    if (envelope.brief_sha256 !== briefSha[phase]) reject('REJECTED_STALE_BRIEF', `brief_sha256 與磁碟 brief.${phase}.json 不符（現值 ${briefSha[phase]}）`)
    const files = expectedFiles(phase, entry.slot_type)
    const priorKeys = Object.keys(envelope.prior_adopted).sort()
    if (JSON.stringify(priorKeys) !== JSON.stringify([...files].sort())) reject('REJECTED_STALE_BASE', `prior_adopted 必須恰含 ${files.join('、')}`)
    for (const name of files) {
      const current = fingerprint(root, `${episode}/cowork/staged/${name}`)
      if (envelope.prior_adopted[name] !== current) reject('REJECTED_STALE_BASE', `prior_adopted.${name}=${JSON.stringify(envelope.prior_adopted[name])} 與磁碟現值 ${JSON.stringify(current)} 不符；抄 inbox-status.adopted 重交`)
    }
    const brief = JSON.parse(readBytes(root, `${episode}/cowork/brief.${phase}.json`).toString('utf8'))

    // targets：採用後磁碟會是什麼。after/ 副本先落地（voice_revision preflight 需要真路徑）。
    const targets = []
    const addTarget = (name, relative, bytes) => {
      const copyRelative = `${receiptsRelative}/after/${name}`
      atomicWrite(path.join(root, copyRelative), bytes)
      targets.push({ name, relative, before_sha256: fingerprint(root, relative), after_sha256: sha(bytes), copy: copyRelative, bytes })
    }
    for (const name of files) addTarget(name, `${episode}/cowork/staged/${name}`, utf8(envelope.files[name]))

    if (phase === 'research') {
      preflight = checkStagedContent({ root, brief, phase, research: envelope.files['research-pack.md'], now })
      if (entry.slot_type === 'fri') {
        const review = readJsonDoc(envelope.files[FRIDAY_EVENT_FILES[0]], FRIDAY_EVENT_FILES[0])
        const forward = readJsonDoc(envelope.files[FRIDAY_EVENT_FILES[1]], FRIDAY_EVENT_FILES[1])
        const issues = fridayInspector({ review, forward, contract, podcastDir: root, draft: null })
        if (issues.length) reject('REJECTED_FRIDAY_EVENTS', `Friday 兩事件檔不過驗（與 check-friday-events 同一套規則）：${issues.join('；')}`)
      }
    } else {
      const researchBytes = readBytes(root, `${episode}/cowork/staged/research-pack.md`)
      let existingReview = ''
      const reviewRelative = `${episode}/cowork/review.md`
      if (fingerprint(root, reviewRelative) !== null) existingReview = readBytes(root, reviewRelative).toString('utf8')
      const merged = mergeReviewMarkdown({ existing: existingReview, episode, selfReview: envelope.self_review, reviewAppend: envelope.review_append, requestId, observedAt })
      addTarget('review.md', reviewRelative, utf8(merged))
      preflight = checkStagedContent({
        root, brief, phase, research: researchBytes.toString('utf8'), script: envelope.files['broadcast-script.md'], title: envelope.files['title-and-description.md'],
        reviewText: merged, now, voiceRunner, currentScriptRelative: `${receiptsRelative}/after/broadcast-script.md`,
      })
    }
    if (preflight.errors.length) reject('REJECTED_PREFLIGHT', preflight.errors.join('\n'))
    stage('PREFLIGHT_PASS', { targets: targets.map(({ bytes, ...rest }) => rest) })
    return await adopt({ ...ctx, phase, targets, preflight })
  } catch (error) {
    if (!(error instanceof InboxError)) throw error
    stage(error.verdict, { message: error.message })
    return { verdict: error.verdict, errors: error.message.split('\n'), style_audit: preflight?.style_audit ?? [], receipts_dir: receiptsRelative, next_action: `依 errors 修稿後用新 request_id 重交；prior_adopted／brief_sha256 抄 inbox-status。` }
  }
}

async function adopt(ctx) {
  const { root, episode, phase, targets, preflight, requestId, receiptDir, observedAt, now, stagedChecker, acquire, release, prepare, reconcile, status, stage } = ctx
  const receiptsRelative = `${episode}/cowork/${INBOX_RECEIPTS_DIR}/${requestId}`
  let guard
  try { guard = acquire({ podcastDirArg: root, episodeArg: episode, actor: 'cowork' }) } catch (error) {
    if (error.message.includes('BUSY')) { stage('WAITING_GUARD'); return { verdict: 'WAITING_GUARD', errors: ['writer guard BUSY，preflight 已過，下一 tick 再採用'] } }
    throw error
  }
  stage('GUARD_ACQUIRED', { token: guard.token })
  const markerFile = inboxTransactionMarkerPath(root, episode)
  const marker = {
    schema_version: INBOX_TRANSACTION_SCHEMA_VERSION, request_id: requestId, phase, episode, guard_token: guard.token, pid: process.pid,
    started_at: new Date().toISOString(), stage: 'ADOPTING', receipts_dir: receiptsRelative,
    targets: targets.map(t => ({ path: t.relative, before_sha256: t.before_sha256, after_sha256: t.after_sha256, copy: t.copy })),
  }
  const publicTargets = marker.targets.map(t => ({ name: path.basename(t.path), ...t }))
  const blocked = (message) => {
    status.next_action = message
    return { verdict: 'INBOX_TRANSACTION_BLOCKED', blocks_consumers: true, errors: [message], targets: publicTargets, receipts_dir: receiptsRelative, guard_token: guard.token }
  }
  // before/ 副本：精確 rollback 的原 bytes 來源。
  for (const target of targets) {
    if (target.before_sha256 !== null) atomicWrite(path.join(receiptDir, 'before', target.name), readBytes(root, target.relative))
  }
  try {
    fs.writeFileSync(markerFile, `${JSON.stringify(marker, null, 2)}\n`, { flag: 'wx', mode: 0o600 })
  } catch (error) {
    release({ podcastDirArg: root, episodeArg: episode, token: guard.token })
    return blocked(`marker 無法建立（${error.message}），未寫任何 staged，guard 已釋放；人工檢查 ${markerFile}`)
  }
  stage('MARKER_WRITTEN')
  const rollback = (reason) => {
    // 只還原「現值 == 我寫的 after」的 target；不是我寫的一律不碰。
    try {
      for (const target of targets) {
        const current = fingerprint(root, target.relative)
        if (current === target.before_sha256) continue
        if (current !== target.after_sha256) throw Error(`${target.relative} 現值既非 before 也非 after`)
        if (target.before_sha256 === null) fs.unlinkSync(path.join(root, target.relative))
        else atomicWrite(path.join(root, target.relative), fs.readFileSync(path.join(receiptDir, 'before', target.name)))
      }
      for (const target of targets) if (fingerprint(root, target.relative) !== target.before_sha256) throw Error(`${target.relative} rollback 後仍不等於 before`)
    } catch (error) {
      marker.stage = 'ROLLBACK_FAILED'; marker.error = `${reason}；rollback 失敗：${error.message}`
      try { atomicWrite(markerFile, `${JSON.stringify(marker, null, 2)}\n`, 0o600) } catch { /* marker 已在，內容更新失敗不影響 BLOCK */ }
      stage('ROLLBACK_FAILED', { error: error.message })
      return false
    }
    fs.unlinkSync(markerFile)
    release({ podcastDirArg: root, episodeArg: episode, token: guard.token })
    stage('ROLLED_BACK', { reason })
    return true
  }
  try {
    for (const target of targets) {
      if (fingerprint(root, target.relative) !== target.before_sha256) throw Error(`ADOPTION_CONFLICT ${target.relative} 在 preflight 後被改動`)
    }
    for (const target of targets) atomicWrite(path.join(root, target.relative), target.bytes)
    stage('ADOPTED')
  } catch (error) {
    const restored = rollback(`採用寫入失敗：${error.message}`)
    if (!restored) return blocked(`採用寫入失敗且無法精確 rollback：${error.message}；marker 與 guard 保留，Code 人工用 --resolve-transaction 處理`)
    return { verdict: 'REJECTED_ADOPTION_ERROR', errors: [error.message], receipts_dir: receiptsRelative, next_action: '磁碟現場已還原；修正後用新 request_id 重交' }
  }
  const postcheck = stagedChecker({ podcastDir: root, episodeArg: episode, phase, inboxTransactionBypass: { request_id: requestId, guard_token: guard.token }, now })
  atomicJson(path.join(receiptDir, 'postcheck.json'), { ok: postcheck.ok, errors: postcheck.errors, preflight_errors: preflight.errors })
  if (!postcheck.ok) {
    const restored = rollback(`postcheck 失敗：${postcheck.errors.join('；')}`)
    if (!restored) return blocked(`postcheck 失敗且無法精確 rollback；marker 與 guard 保留，Code 人工處理：${postcheck.errors.join('；')}`)
    return { verdict: 'REJECTED_POSTCHECK', errors: postcheck.errors, preflight_postcheck_mismatch: true, receipts_dir: receiptsRelative, next_action: '這是 Code 側 preflight≠postcheck 的 bug 或磁碟在採用期間變動；現場已還原，交 Code 看 postcheck.json' }
  }
  stage('POSTCHECK_PASS')
  // marker 語意是「targets 可能半寫」；postcheck 過了就是完整一版，這裡移除。writing prepare 失敗不是半採用。
  fs.unlinkSync(markerFile)
  const result = { verdict: 'ACCEPTED', errors: [], style_audit: postcheck.style_audit ?? [], targets: publicTargets, receipts_dir: receiptsRelative, guard_token: guard.token }
  if (phase === 'research') {
    status.writing_prepare = { pending: true, request_id: requestId, research_sha256: targets.find(t => t.name === 'research-pack.md').after_sha256, attempts: 0, log: `${receiptsRelative}/writing-prepare.log` }
    const prepared = await runWritingPrepare({ root, episode, receiptDir, acquire, release, prepare, status, observedAt, heldGuard: guard })
    result.writing_prepare = { ...status.writing_prepare }
    if (!prepared.ok) result.next_action = status.next_action
    stage(prepared.ok ? 'WRITING_PREPARED' : 'WRITING_PREPARE_FAILED', { exit: status.writing_prepare.last_exit })
    return result
  }
  release({ podcastDirArg: root, episodeArg: episode, token: guard.token })
  stage('RELEASED')
  try { reconcile({ podcastDir: root, episode, trigger: 'guard-release' }) } catch { /* 對帳失敗不影響採用結果 */ }
  return result
}

// research 採用後由 Code 自動跑 writing prepare（不抓原料）；失敗留收據可重試，不假造成功。
async function runWritingPrepare({ root, episode, receiptDir, acquire, release, prepare, status, heldGuard = null }) {
  let guard = heldGuard
  if (!guard) {
    try { guard = acquire({ podcastDirArg: root, episodeArg: episode, actor: 'cowork' }) } catch (error) {
      if (error.message.includes('BUSY')) return { ok: false, verdict: 'WAITING_GUARD' }
      throw error
    }
  }
  const logFile = path.join(receiptDir, 'writing-prepare.log')
  let outcome
  try {
    status.writing_prepare.attempts += 1
    outcome = await prepare({ root, episode, logFile })
  } catch (error) { outcome = { code: 127, error: error.message } }
  finally { release({ podcastDirArg: root, episodeArg: episode, token: guard.token }) }
  status.writing_prepare.last_exit = outcome.code
  status.writing_prepare.last_error = outcome.error ?? null
  status.writing_prepare.last_at = new Date().toISOString()
  if (outcome.code === 0) { status.writing_prepare.pending = false; status.next_action = null; return { ok: true, verdict: 'PREPARED' } }
  status.next_action = `research 已採用，但 writing prepare 失敗（exit=${outcome.code}${outcome.error ? ' ' + outcome.error : ''}，第 ${status.writing_prepare.attempts}/${WRITING_PREPARE_MAX_ATTEMPTS} 次）；Cowork 不用跑 shell，等下一 tick 自動重試；連續失敗交 Code 讀 ${status.writing_prepare.log}`
  return { ok: false, verdict: 'WRITING_PREPARE_FAILED' }
}

// 人工命令：只在明示 --confirm 時執行；每個 target 現值必須 ∈ {before, after}，否則保留現場。
export function resolveInboxTransaction({ podcastDir = DEFAULT_PODCAST_DIR, episodeArg, requestId, confirm = false, stagedChecker = checkCoworkStaged, release = releaseGuard, now = new Date() }) {
  const root = fs.realpathSync(path.resolve(podcastDir))
  if (!/^ep\d+$/u.test(String(episodeArg ?? ''))) throw Error('--episode 必須是 ep<N>')
  if (!REQUEST_ID_RE.test(String(requestId ?? ''))) throw Error('--request 形狀不符')
  const marker = readInboxTransactionMarker(root, episodeArg)
  if (!inboxTransactionExists(root, episodeArg)) return { status: 'NO_TRANSACTION' }
  if (!marker || marker.request_id !== requestId) throw Error(`marker 缺或 request_id 不符（marker=${marker?.request_id ?? 'unreadable'}）`)
  const receiptDir = path.join(root, marker.receipts_dir)
  const states = marker.targets.map(t => ({ ...t, current: fingerprint(root, t.path) }))
  const allAfter = states.every(t => t.current === t.after_sha256)
  const conflict = states.filter(t => t.current !== t.after_sha256 && t.current !== t.before_sha256)
  const plan = conflict.length ? 'REFUSE' : allAfter ? 'COMPLETE' : 'ROLLBACK'
  if (!confirm || plan === 'REFUSE') return { status: plan === 'REFUSE' ? 'REFUSED_CONFLICT' : 'DRY_RUN', plan, targets: states, conflict }
  if (plan === 'COMPLETE') {
    const postcheck = stagedChecker({ podcastDir: root, episodeArg, phase: marker.phase, inboxTransactionBypass: { request_id: marker.request_id, guard_token: marker.guard_token }, now })
    if (!postcheck.ok) return { status: 'POSTCHECK_FAILED_KEEP_MARKER', errors: postcheck.errors, targets: states }
  } else {
    for (const t of states) {
      if (t.current === t.before_sha256) continue
      if (t.before_sha256 === null) fs.unlinkSync(path.join(root, t.path))
      else atomicWrite(path.join(root, t.path), fs.readFileSync(path.join(receiptDir, 'before', path.basename(t.path))))
    }
    for (const t of states) if (fingerprint(root, t.path) !== t.before_sha256) return { status: 'ROLLBACK_FAILED_KEEP_MARKER', targets: states }
  }
  fs.unlinkSync(inboxTransactionMarkerPath(root, episodeArg))
  release({ podcastDirArg: root, episodeArg, token: marker.guard_token })
  atomicJson(path.join(receiptDir, 'result.json'), { request_id: requestId, phase: marker.phase, verdict: plan === 'COMPLETE' ? 'ACCEPTED' : 'ROLLED_BACK_MANUAL', resolved_by: 'resolve-transaction', targets: marker.targets, observed_at: now.toISOString() })
  return { status: plan === 'COMPLETE' ? 'RESOLVED_ADOPTED' : 'RESOLVED_ROLLED_BACK', targets: states }
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  try {
    const argv = process.argv.slice(2)
    const value = flag => { const i = argv.indexOf(flag); return i >= 0 ? argv[i + 1] : undefined }
    if (argv.includes('--resolve-transaction')) {
      const result = resolveInboxTransaction({ episodeArg: value('--episode'), requestId: value('--request'), confirm: argv.includes('--confirm'), podcastDir: value('--podcast-dir') ?? DEFAULT_PODCAST_DIR })
      console.log(JSON.stringify(result, null, 2))
      if (/REFUSED|FAILED/u.test(result.status)) process.exitCode = 1
    } else if (argv.includes('--check')) {
      const root = path.resolve(value('--podcast-dir') ?? DEFAULT_PODCAST_DIR)
      const ep = loadEpisodeContract({ podcastDir: root, episodeArg: 'auto' }).episodeArg
      const file = path.join(root, ep, 'cowork', INBOX_STATUS_FILE)
      console.log(fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : JSON.stringify({ episode: ep, status: 'NO_STATUS_YET', read_only: true }, null, 2))
    } else {
      throw Error('只接受 --check 或 --resolve-transaction --episode ep<N> --request <id> [--confirm]；正式收件由 run-podcast-production-tick 執行')
    }
  } catch (error) { console.error(`INBOX_BLOCKED ${error.message}`); process.exitCode = 2 }
}
