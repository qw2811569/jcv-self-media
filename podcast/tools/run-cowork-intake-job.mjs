#!/usr/bin/env node
// Cowork 審稿線 intake（v2.3，.tmp/cowork-cloud-migration/discussion.md；main repo
// docs/decisions/2026-10-01-cowork-cloud-review-and-map-lanes.md）。
// 只做確定性收件：讀待審清單與審稿區子頁 → 驗契約 → 判每則建議初始狀態 → append-only 帳本。
// LLM 處置、處置紀錄投影與下一集 brief 的 consumer 接線是後續階段，不在這支。
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  classifySuggestions, extractReviewJson, ReviewPageError, validateReview,
} from './lib/cowork-review-contract.mjs'
import { INDEX_ARCHIVE_REL, REVIEW_PARENT_ID, checkIndexArchive } from './lib/review-projection.mjs'

const THIS_FILE = fileURLToPath(import.meta.url)
const DEFAULT_PODCAST_DIR = path.resolve(path.dirname(THIS_FILE), '..')
export const LEDGER_REL = 'review/cowork-suggestions.jsonl'
export const INDEX_TITLE = '待審清單'
const MANAGED_TITLES = new Set([INDEX_TITLE, '口吻品味準則（投影）', '處置紀錄'])
const KEY_TITLE = /^EP(\d+)｜[0-9a-f-]{36}｜[0-9a-f]{12}｜[0-9a-f]{12}$/u
const NO_EPISODE_TITLE = /^no_episode｜(\d{4}-\d{2}-\d{2})$/u
// 審稿排程是週四、週六 09:30（台北）；過了這個時刻再給兩小時寬限才算漏跑。
const REVIEW_DUE_OFFSET_HOURS = 24 + 9.5 + 2
// 帳本鎖：拿不到就每 50ms 再試，最多等 60 秒；鎖存在超過 10 分鐘視為殘留，fail closed 等人工確認，不自動拆。
const LOCK_WAIT_MS = 60_000
const LOCK_STALE_MS = 10 * 60_000
// index_read_at 必須早於建頁。Notion 的 created_time 只到分鐘（2026-10-01 實測審稿區子頁秒數一律 :00）：
// 若是捨去，實際建頁最多比紀錄晚 59.999 秒；若是四捨五入，最多晚 30 秒。所以「讀取 < 紀錄建頁 + 60 秒」兩種都涵蓋；
// 達到或超過 60 秒就是自述讀取時間與建頁時序矛盾。這只篩明顯矛盾，不能證明 hash 的來源（來源由存檔裁決）。
const INDEX_READ_TOLERANCE_MS = 60_000

const INDEX_HEADER = /^projection_sha256=([0-9a-f]{64})$/u
const AIR_DATE_LABEL = /^(\d{4}-\d{2}-\d{2})\((Sun|Mon|Tue|Wed|Thu|Fri|Sat)\)$/u
const EP_LABEL = /^EP[1-9]\d*$/u
const HEX64 = /^[0-9a-f]{64}$/u
const NOTION_ID = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/iu
const ROW_REQUIRED = ['air_date', 'EP', 'page_id', 'projection_sha256', 'criteria_sha256']
const ROW_OPTIONAL = ['readback_at', 'receipt_status']
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

const sha = value => crypto.createHash('sha256').update(value).digest('hex')
const textOf = rich => (rich ?? []).map(x => x.plain_text ?? x.text?.content ?? '').join('')
const sameId = (a, b) => String(a ?? '').replaceAll('-', '').toLowerCase() === String(b ?? '').replaceAll('-', '').toLowerCase()
const ledgerError = (code, detail) => new ReviewPageError(code, detail)

export function taipeiDate(instant) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short',
  }).formatToParts(instant).map(({ type, value }) => [type, value]))
  return { date: `${parts.year}-${parts.month}-${parts.day}`, weekday: parts.weekday }
}

function shiftDate(date, days) {
  const value = new Date(`${date}T00:00:00.000Z`)
  value.setUTCDate(value.getUTCDate() + days)
  return value.toISOString().slice(0, 10)
}

// 目標日的獨立 oracle：審稿頁由排程在週四／週六建立，目標是前一天（週三／週五）。
// 不從頁面自己的 key／air_date 推，否則等於讓待驗資料自證。
// 殘餘風險（已知、不在這支解）：created_time 只能證明「哪一天建頁」，不能證明是排程 run——
// 台北週四／週六當天的手動 Run now 與排程 run 分不出來；排程 run 延遲到隔天 00:00 後才建頁會被判 off_schedule（fail closed，
// 且 missing 照樣報漏跑）。要分辨需受信的 run receipt，目前沒有。
export function scheduledTargetDate(createdTime) {
  const instant = new Date(createdTime)
  if (Number.isNaN(instant.valueOf())) return null
  const { date, weekday } = taipeiDate(instant)
  if (weekday !== 'Thu' && weekday !== 'Sat') return null
  return shiftDate(date, -1)
}

async function children(client, blockId) {
  const all = []; let cursor
  do {
    const result = await client.call('API_get_block_children', { block_id: blockId, page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) })
    all.push(...result.results)
    cursor = result.has_more ? result.next_cursor : null
  } while (cursor)
  return all
}

function requireExactKeys(value, required, optional, code, line) {
  const keys = value && typeof value === 'object' && !Array.isArray(value) ? Object.keys(value) : null
  if (!keys || !required.every(key => keys.includes(key)) || !keys.every(key => required.includes(key) || optional.includes(key))) {
    throw new ReviewPageError(code, line.slice(0, 80))
  }
}
function requireAirDateLabel(value, code, line) {
  const match = AIR_DATE_LABEL.exec(String(value ?? ''))
  const day = match ? new Date(`${match[1]}T00:00:00.000Z`) : null
  if (!match || Number.isNaN(day.valueOf()) || day.toISOString().slice(0, 10) !== match[1] || WEEKDAYS[day.getUTCDay()] !== match[2]) {
    throw new ReviewPageError(code, line.slice(0, 80))
  }
}

// 待審清單由程式寫入，API 讀到的是原始 plain_text（沒有 Notion 表示層的反斜線）。
// 內文每一行都必須是 selection_rule、expect 或 row；其他行一律視為被改壞，不挑能解析的行來用。
export function parseIndexLines(lines) {
  const expects = []; const rows = []
  for (const line of lines) {
    if (line.startsWith('selection_rule | ')) continue
    const match = /^(expect|row) \| (\{.*\})$/u.exec(line)
    if (!match) throw new ReviewPageError('INDEX_UNPARSEABLE', line.slice(0, 80))
    let value
    try { value = JSON.parse(match[2]) } catch { throw new ReviewPageError('INDEX_UNPARSEABLE', line.slice(0, 80)) }
    if (match[1] === 'expect') {
      requireExactKeys(value, ['air_date', 'EP'], [], 'INDEX_EXPECT_INVALID', line)
      requireAirDateLabel(value.air_date, 'INDEX_EXPECT_INVALID', line)
      if (!EP_LABEL.test(String(value.EP))) throw new ReviewPageError('INDEX_EXPECT_INVALID', line.slice(0, 80))
      expects.push(value)
    } else {
      requireExactKeys(value, ROW_REQUIRED, ROW_OPTIONAL, 'INDEX_ROW_INVALID', line)
      requireAirDateLabel(value.air_date, 'INDEX_ROW_INVALID', line)
      if (!EP_LABEL.test(String(value.EP)) || !NOTION_ID.test(String(value.page_id))
        || !HEX64.test(String(value.projection_sha256)) || !HEX64.test(String(value.criteria_sha256))) {
        throw new ReviewPageError('INDEX_ROW_INVALID', line.slice(0, 80))
      }
      rows.push(value)
    }
  }
  return { expects, rows }
}

// 整份清單的驗證：只能有程式寫入的段落；頁首雜湊必須等於內文的 sha256(JSON.stringify(內文各行))。
// 投影程式最後才改頁首，所以頁首與內文不符＝正在重投影或被手改，這一輪整批不收（下次 intake 再讀）。
export function readIndexLines(lines) {
  const header = INDEX_HEADER.exec(lines[0] ?? '')
  if (!header || header[1] !== sha(JSON.stringify(lines.slice(1)))) {
    throw new ReviewPageError('INDEX_INCONSISTENT', '頁首 projection_sha256 與內文不符')
  }
  return { sha256: header[1], ...parseIndexLines(lines.slice(1)) }
}
export function readIndex(blocks) {
  if (!blocks.every(block => block.type === 'paragraph' && !block.has_children)) {
    throw new ReviewPageError('INDEX_FOREIGN_BLOCK', '待審清單只能有程式寫入的段落')
  }
  return readIndexLines(blocks.map(block => textOf(block.paragraph?.rich_text)))
}

// 審稿頁自報的清單版本不能自證：從發布程式的存檔（lib/review-projection.mjs archiveIndexProjection）找回那一版。
// 找不到回 null（來歷不明）；檔案讀不了、原始 bytes 與發布端的標準寫法不符（無效 UTF-8、壞 JSON、頁首或檔名雜湊不符、
// schema／sha256 被改、多了欄位、重新排版）都丟 INDEX_ARCHIVE_INVALID。標準寫法與發布端共用 checkIndexArchive，比的是 bytes。
export function loadArchivedIndex(podcastDir, sha256) {
  if (!HEX64.test(String(sha256 ?? ''))) return null
  const file = path.join(podcastDir, INDEX_ARCHIVE_REL, `${sha256}.json`)
  let bytes
  try { bytes = fs.readFileSync(file) } catch (error) {
    if (error.code === 'ENOENT') return null
    throw new ReviewPageError('INDEX_ARCHIVE_INVALID', `${file}：${error.code}`)
  }
  const checked = checkIndexArchive(bytes, sha256)
  if (!checked.ok) throw new ReviewPageError('INDEX_ARCHIVE_INVALID', `${file}：${checked.reason}`)
  let index
  try { index = readIndexLines(checked.lines) } catch (error) {
    if (!(error instanceof ReviewPageError)) throw error
    throw new ReviewPageError('INDEX_ARCHIVE_INVALID', `${file}：${error.code}`)
  }
  return index
}

// 清單上某日「選得出一集」＝該日 expect 恰好一行，且同日同 EP 的 row 恰好一行（與雲端 selection_rule 同一套）。
function selectableRow(index, airDate) {
  const expects = index.expects.filter(item => item.air_date.slice(0, 10) === airDate)
  if (expects.length !== 1) return null
  const rows = index.rows.filter(row => row.air_date.slice(0, 10) === airDate && row.EP === expects[0].EP)
  return rows.length === 1 ? rows[0] : null
}

// 帳本：每次 intake 寫一批，一批一次 write＋fsync。每行帶 batch_id／batch_seq／batch_size；
// review 行帶 suggestion_count，後面緊跟同頁的 suggestion 行。讀到不完整的批次或壞行一律 fail closed，
// 不自動修：確認沒有 intake 在跑後，人工刪掉檔尾那一批，下次 intake 會重收那些頁。
export function readLedger(file) {
  if (!fs.existsSync(file)) return []
  const text = fs.readFileSync(file, 'utf8')
  if (!text) return []
  const repair = '先停所有 intake、備份整份帳本，確認只有檔尾這一批不完整後再刪掉它，下次 intake 會重收那些頁'
  const corrupt = (detail) => ledgerError('LEDGER_CORRUPT', `${detail}；先停所有 intake、備份整份帳本，找出受損的批次與它之前最後一個完整批次；`
    + '損壞在中段時不要只刪檔尾，逐批比對後人工修復')
  if (!text.endsWith('\n')) throw ledgerError('LEDGER_TORN_TAIL', `最後一行沒有換行（上次寫入中斷）；${repair}`)
  const rows = text.slice(0, -1).split('\n').map((line, i) => {
    try { return JSON.parse(line) } catch { throw corrupt(`第 ${i + 1} 行不是 JSON`) }
  })
  const reviewed = new Set()
  for (let i = 0; i < rows.length;) {
    const head = rows[i]
    const size = head?.batch_size
    if (typeof head?.batch_id !== 'string' || !Number.isInteger(size) || size < 1 || head.batch_seq !== 0) {
      throw corrupt(`第 ${i + 1} 行不是批次開頭`)
    }
    if (i + size > rows.length) throw ledgerError('LEDGER_INCOMPLETE_BATCH', `批次 ${head.batch_id} 只有 ${rows.length - i}/${size} 行；${repair}`)
    for (let k = 0; k < size; k++) {
      const row = rows[i + k]
      if (row?.batch_id !== head.batch_id || row.batch_seq !== k || row.batch_size !== size) {
        throw corrupt(`第 ${i + k + 1} 行不屬於批次 ${head.batch_id} 的第 ${k} 行`)
      }
    }
    for (let k = i; k < i + size;) {
      const review = rows[k]
      const count = review.suggestion_count
      if (review.kind !== 'review' || !Number.isInteger(count) || count < 0 || k + count >= i + size) {
        throw corrupt(`第 ${k + 1} 行應是帶 suggestion_count 的 review`)
      }
      if (reviewed.has(review.review_page_id)) throw corrupt(`頁 ${review.review_page_id} 重複收件`)
      reviewed.add(review.review_page_id)
      for (let m = 1; m <= count; m++) {
        const item = rows[k + m]
        if (item?.kind !== 'suggestion' || item.review_page_id !== review.review_page_id) {
          throw corrupt(`第 ${k + m + 1} 行應是頁 ${review.review_page_id} 的 suggestion`)
        }
      }
      k += count + 1
    }
    i += size
  }
  return rows
}

function appendBatch(file, rows) {
  const batchId = crypto.randomUUID()
  const buffer = Buffer.from(rows.map((row, seq) => JSON.stringify({ ...row, batch_id: batchId, batch_seq: seq, batch_size: rows.length })).join('\n') + '\n')
  const fd = fs.openSync(file, 'a', 0o644)
  try {
    for (let offset = 0; offset < buffer.length;) offset += fs.writeSync(fd, buffer, offset, buffer.length - offset)
    fs.fsyncSync(fd)
  } finally { fs.closeSync(fd) }
  return batchId
}

// 跨 process 互斥：mkdir 是原子操作。Notion 讀取在鎖外，帳本的讀、判斷、寫全在鎖內，所以「收過沒有」永遠看最新帳本。
async function withLedgerLock(ledgerFile, fn) {
  const lockDir = `${ledgerFile}.lock`
  fs.mkdirSync(path.dirname(ledgerFile), { recursive: true })
  const started = Date.now()
  for (;;) {
    try { fs.mkdirSync(lockDir); break } catch (error) { if (error.code !== 'EEXIST') throw error }
    let age
    try { age = Date.now() - fs.statSync(lockDir).mtimeMs } catch { continue }
    if (age > LOCK_STALE_MS) throw ledgerError('LEDGER_LOCK_STALE', `${lockDir} 已存在 ${Math.round(age / 60_000)} 分鐘：確認沒有 intake 在跑，再手動刪除這個目錄`)
    if (Date.now() - started > LOCK_WAIT_MS) throw ledgerError('LEDGER_LOCK_TIMEOUT', `${lockDir} 等了 ${LOCK_WAIT_MS / 1000} 秒仍被占用`)
    await new Promise(resolve => setTimeout(resolve, 50))
  }
  try { return await fn() } finally { fs.rmSync(lockDir, { recursive: true, force: true }) }
}

function readDeliveryParagraphs(podcastDir, episode) {
  const file = path.join(podcastDir, 'data/delivery-jobs', episode, 'latest.json')
  if (!fs.existsSync(file)) return null
  const state = JSON.parse(fs.readFileSync(file, 'utf8'))
  return Array.isArray(state?.notion?.paragraphs) ? state.notion.paragraphs : null
}

// 候選頁＝標題是 key 格式、且在台北週四／週六建立（推得出目標日）的頁。不明標題與非排程日的頁不是候選：
// 不占 key、也不算「這天有跑」。
function candidateOf(id, title, createdTime) {
  if (!KEY_TITLE.test(title ?? '') && !NO_EPISODE_TITLE.test(title ?? '')) return null
  const targetAirDate = scheduledTargetDate(createdTime)
  return targetAirDate ? { id, title, targetAirDate } : null
}
// 處理順序與「誰是第一頁」用同一個比較：created_time 先，同時間比正規化後的 page id。
const idKey = id => String(id ?? '').replaceAll('-', '').toLowerCase()
const byCreatedThenId = (a, b) => ((Date.parse(a.created_time) || 0) - (Date.parse(b.created_time) || 0))
  || (idKey(a.id) < idKey(b.id) ? -1 : idKey(a.id) > idKey(b.id) ? 1 : 0)

// 回傳每一頁的判讀。同 key（標題）只認一頁「第一頁」：帳本裡已經以第一頁身分處理過的頁永久占位（失敗也一樣，
// Notion 上的頁被刪、或之後搬進來更早的頁都不換人）；帳本還沒有的 key，取 Notion 候選頁中排序最前的那頁。
// 殘餘：可重試結果不入帳，所以它在重試期間只靠「排序最前」占位。
// Notion 在鎖外讀（snapshot-at-read）：「最早」指這次讀到的快照裡最早，不是 Notion 全時段最早；
// 兩個 runner 讀到不同快照時，先入鎖者的選擇會被帳本固定下來。
// verifier 契約：回 { ok: true } 或 { ok: false, reason }（內容不符，入帳）；throw＝暫時無法驗（不入帳，下次重試）。
export async function runIntake({ podcastDir = DEFAULT_PODCAST_DIR, client, now = new Date(), write = false,
  verifyBaseline = null, parentId = REVIEW_PARENT_ID } = {}) {
  const ledgerFile = path.join(podcastDir, LEDGER_REL)
  const pages = (await children(client, parentId)).filter(block => block.type === 'child_page')
  const indexPages = pages.filter(page => page.child_page?.title === INDEX_TITLE)
  if (indexPages.length !== 1) throw new ReviewPageError('INDEX_PAGE_NOT_UNIQUE', `${indexPages.length} 頁`)
  const index = readIndex(await children(client, indexPages[0].id))
  const reviewPages = pages.filter(page => !MANAGED_TITLES.has(page.child_page?.title)).sort(byCreatedThenId)

  return withLedgerLock(ledgerFile, async () => {
    const ledger = readLedger(ledgerFile)
    const seen = new Set(ledger.filter(row => row.kind === 'review').map(row => row.review_page_id))
    // 帳本紀錄用「入帳當時」的 title／created_time 算候選與占位，不被 Notion 現況覆蓋：入帳後在 Notion 改標題、改時間或移走，
    // 原 key 仍由它占著。已收過的頁不再用 Notion 現況占新 key。
    const ledgerCandidates = ledger.filter(item => item.kind === 'review')
      .map(row => ({ outcome: row.outcome, candidate: candidateOf(row.review_page_id, row.title, row.created_time) }))
      .filter(entry => entry.candidate)
    const liveCandidates = reviewPages.map(page => candidateOf(page.id, page.child_page?.title, page.created_time)).filter(Boolean)
    const candidates = [...ledgerCandidates.map(entry => entry.candidate), ...liveCandidates]
    const winners = new Map()
    for (const { outcome, candidate } of ledgerCandidates) {
      if (outcome !== 'duplicate' && !winners.has(candidate.title)) winners.set(candidate.title, candidate)
    }
    for (const candidate of liveCandidates) {
      if (!seen.has(candidate.id) && !winners.has(candidate.title)) winners.set(candidate.title, candidate)
    }

    const results = []; const appended = []
    const result = (page, outcome, extra = {}) => ({ kind: 'review', review_page_id: page.id, title: page.child_page?.title ?? null,
      created_time: page.created_time ?? null, outcome, ingested_at: now.toISOString(), ...extra })
    // record：內容決定的結果，入帳後不再重判。report：環境暫時不允許判定，只回報、不入帳，下次 intake 重試。
    const record = (page, outcome, extra = {}, suggestions = []) => {
      const row = result(page, outcome, { ...extra, suggestion_count: suggestions.length })
      appended.push(row, ...suggestions); results.push(row)
    }
    const report = (page, outcome, extra = {}) => { results.push(result(page, outcome, { ...extra, retry: true })) }

    for (const page of reviewPages) {
      if (seen.has(page.id)) continue
      const title = page.child_page?.title ?? ''
      if (!KEY_TITLE.test(title) && !NO_EPISODE_TITLE.test(title)) { record(page, 'unknown_title'); continue }
      const targetAirDate = scheduledTargetDate(page.created_time)
      if (!targetAirDate) { record(page, 'off_schedule'); continue }
      const winner = winners.get(title)
      if (winner.id !== page.id) { record(page, 'duplicate', { winner_page_id: winner.id }); continue }
      let review; let contentSha
      try {
        const blocks = await children(client, page.id)
        review = extractReviewJson(blocks)
        contentSha = sha(JSON.stringify(review))
        validateReview(review, { title, targetAirDate })
      } catch (error) {
        if (!(error instanceof ReviewPageError)) throw error
        record(page, 'unparseable', { error: error.code, detail: error.message.slice(0, 200) })
        continue
      }
      if (!(Date.parse(review.index_read_at) < Date.parse(page.created_time) + INDEX_READ_TOLERANCE_MS)) {
        record(page, 'unparseable', { error: 'INDEX_READ_AFTER_PAGE_CREATED',
          detail: `index_read_at ${review.index_read_at} 不早於建頁 ${page.created_time} 加 ${INDEX_READ_TOLERANCE_MS / 1000} 秒` })
        continue
      }
      const indexChanged = review.index_projection_sha256 !== index.sha256
      const base = { key: review.key, review_status: review.review_status, source_freshness: review.source_freshness,
        criteria_freshness: review.criteria_freshness, episode: review.episode ?? null, air_date: review.air_date,
        content_sha256: contentSha, index_projection_sha256: review.index_projection_sha256, index_read_at: review.index_read_at,
        index_sha256_at_intake: index.sha256, index_changed_since_review: indexChanged }
      // 審稿當下讀到的那一版：與現行相同就用現行；不同就從存檔找回，找不到＝來歷不明，不收（自報 hash 不能自證）。
      let reviewed = index
      if (indexChanged) {
        try { reviewed = loadArchivedIndex(podcastDir, review.index_projection_sha256) } catch (error) {
          if (!(error instanceof ReviewPageError)) throw error
          report(page, 'index_archive_invalid', { ...base, error: error.code }); continue
        }
        // 存檔不在是環境問題（例如目錄被刪、還沒從備份還原），不是頁面內容的結論：只回報、不入帳，存檔補回後下次 intake 重判。
        if (!reviewed) { report(page, 'index_version_unknown', base); continue }
      }
      if (review.review_status === 'no_episode') {
        // 審稿當下那一版選得出這天的一集＝雲端選錯。
        if (selectableRow(reviewed, targetAirDate)) { record(page, 'index_contradiction', base); continue }
        record(page, 'ingested', base); continue
      }
      // 第二個獨立 oracle：審稿當下那一版清單的 expect 必須與 key 的集數一致。
      const expect = reviewed.expects.filter(item => item.air_date.slice(0, 10) === targetAirDate)
      if (expect.length !== 1 || expect[0].EP.toLowerCase() !== review.episode) {
        record(page, 'expect_mismatch', base); continue
      }
      // row 綁定：目標日＋EP 的 row 必須唯一，且 page_id／projection_sha256／criteria_sha256 與審稿頁宣告的完全相同。
      const rowsOf = source => source.rows.filter(row => row.air_date.slice(0, 10) === targetAirDate && row.EP.toLowerCase() === review.episode)
      const boundTo = rows => rows.length === 1 && sameId(rows[0].page_id, review.page_id)
        && rows[0].projection_sha256 === review.projection_sha256 && rows[0].criteria_sha256 === review.criteria_sha256_expected
      const thenRows = rowsOf(reviewed)
      if (!boundTo(thenRows)) {
        // 與它自己讀到的那一版對不上＝審稿頁自相矛盾。
        const outcome = thenRows.length === 0 ? 'row_missing' : thenRows.length > 1 ? 'row_ambiguous' : 'row_mismatch'
        record(page, outcome, { ...base, row_count: thenRows.length }); continue
      }
      // 清單已重投影：現行清單裡同一列也必須沒變，否則審的是已被換掉的交付版本。
      if (indexChanged && !boundTo(rowsOf(index))) { record(page, 'row_changed', { ...base, row_count: rowsOf(index).length }); continue }
      if (typeof verifyBaseline !== 'function') { report(page, 'baseline_verifier_unavailable', base); continue }
      let baseline
      try { baseline = await verifyBaseline({ podcastDir, episode: review.episode, pageId: review.page_id }) } catch (error) {
        report(page, 'baseline_verifier_error', { ...base, error: String(error?.message ?? error).slice(0, 200) }); continue
      }
      if (!baseline?.ok) { record(page, 'baseline_mismatch', { ...base, baseline_reason: baseline?.reason ?? 'unknown' }); continue }
      let states
      try {
        states = classifySuggestions(review, { paragraphs: readDeliveryParagraphs(podcastDir, review.episode) ?? undefined })
      } catch (error) {
        if (!(error instanceof ReviewPageError)) throw error
        report(page, 'baseline_unavailable', { ...base, error: error.code }); continue
      }
      record(page, 'ingested', base, review.suggestions.map(item => {
        const state = states.find(entry => entry.id === item.id)
        return { kind: 'suggestion', review_page_id: page.id, key: review.key, id: item.id, type: item.type,
          quote: item.quote, suggestion: item.suggestion, reason: item.reason, confidence: item.confidence,
          state: state.state, flags: state.flags, ingested_at: now.toISOString() }
      }))
    }

    // 漏跑：每個到期的 expect 必須有一頁候選頁對上目標日，且標題是同 EP 的 key 或該日的 no_episode。
    // 候選頁內容失敗也算「有跑、待處理」（另列在 results）；不明標題、非排程日的頁不算。
    const missing = index.expects.filter(item => {
      const airDate = item.air_date.slice(0, 10)
      const due = new Date(`${airDate}T00:00:00+08:00`).getTime() + REVIEW_DUE_OFFSET_HOURS * 3600_000
      if (now.getTime() < due) return false
      return !candidates.some(candidate => candidate.targetAirDate === airDate
        && (candidate.title === `no_episode｜${airDate}` || candidate.title.startsWith(`${item.EP}｜`)))
    }).map(item => ({ air_date: item.air_date, EP: item.EP }))

    if (write && appended.length) appendBatch(ledgerFile, appended)
    const problems = results.filter(row => row.outcome !== 'ingested')
    return { status: missing.length || problems.length ? 'ATTENTION' : 'OK', written: write ? appended.length : 0,
      planned: appended.length, index_sha256: index.sha256, results, missing }
  })
}

export async function main(argv = process.argv.slice(2)) {
  const write = argv.includes('--write')
  const { openNotionClient } = await import('./lib/notion-stdio-client.mjs')
  const client = await openNotionClient()
  try {
    // C1（verifyRecordingBaseline）在 EP60 交付後才實作；在那之前一般審稿頁回報 baseline_verifier_unavailable、不入帳。
    const result = await runIntake({ client, write, verifyBaseline: null })
    console.log(JSON.stringify(result, null, 2))
    return result.status === 'OK' ? 0 : 2
  } finally { client.close() }
}

if (process.argv[1] && path.resolve(process.argv[1]) === THIS_FILE) {
  main().then(code => { process.exitCode = code }, error => { console.error(error.message); process.exitCode = 1 })
}
