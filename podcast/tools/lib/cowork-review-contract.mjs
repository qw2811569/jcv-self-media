// Cowork 審稿頁的確定性契約（v2.3，見 .tmp/cowork-cloud-migration/discussion.md R9／R11／R13）。
// 只放純函式：解析審稿頁第一個 json code block、驗 header 與建議、判每則建議的初始狀態。
// Notion 讀寫、ledger 與 LLM 處置都在 runner，不在這裡。

export const REVIEW_SCHEMA = 'cowork-review/1'
export const REVIEW_STATUSES = Object.freeze(['ok_n', 'ok_0', 'no_episode'])
export const SOURCE_FRESHNESS = Object.freeze(['fresh', 'source_stale'])
export const CRITERIA_FRESHNESS = Object.freeze(['match', 'criteria_stale'])
export const SUGGESTION_TYPES = Object.freeze(['口吻', '品味', '用詞', '節奏'])
export const CONFIDENCES = Object.freeze(['高', '中', '低'])
export const MAX_SUGGESTIONS = 12
export const MIN_QUOTE_CHARS = 4
export const MAX_QUOTE_CHARS = 60
// 優先序：not_applicable_stale ＞ provisional ＞ new（R11 C4 規則 3）
export const INITIAL_STATES = Object.freeze(['not_applicable_stale', 'provisional', 'new'])

const HEX64 = /^[0-9a-f]{64}$/u
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u
const ISO_DATE_PARTS = /^(\d{4})-(\d{2})-(\d{2})$/u
const ISO_INSTANT = /^(\d{4})-(\d{2})-(\d{2})T([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.(\d{1,9}))?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/u
const TAIPEI_STAMP = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})(?::(\d{2}))?$/u
// no_episode 頁只帶這組最小欄位；其餘集數相關欄位必須缺席或 null（兩端同一份規格）。
const NO_EPISODE_NULL_FIELDS = Object.freeze(['episode', 'page_id', 'page_last_edited_time', 'projection_sha256',
  'criteria_sha256_expected', 'criteria_sha256_seen', 'readback_at'])
const WHITESPACE_RUN = /[ \t\n\r\u3000]+/gu

export class ReviewPageError extends Error {
  constructor(code, detail) {
    super(`${code}: ${detail}`)
    this.code = code
  }
}

const unparseable = detail => new ReviewPageError('REVIEW_PAGE_UNPARSEABLE', detail)

// R13 C4：NFC → 空白（含全形空白）壓成一個半形空白 → 去頭尾。不折大小寫、不折全半形標點。
export function normalizeForMatch(text) {
  return String(text ?? '').normalize('NFC').replace(WHITESPACE_RUN, ' ').trim()
}

// 「四個字元」以 Unicode code point 計，不以 UTF-16 code unit 計，免得 emoji／罕用字被算兩次。
export function codePointLength(text) {
  return [...String(text)].length
}

// 片段要是某一段（單一 paragraph）正規化後的完整連續子字串；不跨段、不串接。
export function quoteFoundInParagraphs(quote, paragraphs) {
  const needle = normalizeForMatch(quote)
  if (!needle) return false
  return (paragraphs ?? []).some(paragraph => typeof paragraph === 'string' && normalizeForMatch(paragraph).includes(needle))
}

// 審稿頁約定第一個區塊是 json code block；這裡收 block 陣列（Notion API 的 children），只看第一個。
export function extractReviewJson(blocks) {
  const first = Array.isArray(blocks) ? blocks[0] : null
  if (!first || first.type !== 'code') throw unparseable('第一個區塊不是 code block')
  const language = String(first.code?.language ?? '').toLowerCase()
  if (language !== 'json') throw unparseable(`第一個 code block 的語言是 ${language || '空白'}，不是 json`)
  const text = (first.code?.rich_text ?? []).map(part => part?.plain_text ?? part?.text?.content ?? '').join('')
  try {
    return JSON.parse(text)
  } catch (error) {
    throw unparseable(`json 解析失敗：${error.message}`)
  }
}

function requireString(value, label) {
  if (typeof value !== 'string' || !value.trim()) throw unparseable(`${label} 必須是非空字串`)
}

// 實際存在的日曆日：Date 會把 2026-02-30 默默滾成 3/2，所以要拆回年月日比對。
function isCalendarDate(year, month, day) {
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

function requireDate(value, label) {
  const match = typeof value === 'string' ? ISO_DATE_PARTS.exec(value) : null
  if (!match || !isCalendarDate(Number(match[1]), Number(match[2]), Number(match[3]))) {
    throw unparseable(`${label} 必須是實際存在的 YYYY-MM-DD`)
  }
}

// Notion 的編輯時間與 delivery 的讀回時間都是含時區的完整時間；只有日期不算。
// 回傳可保序的 { ms, subMs }：Date.parse 只到毫秒，毫秒以下的小數位另外保留，免得同一毫秒內的先後被判成相等。
function requireInstant(value, label) {
  const match = typeof value === 'string' ? ISO_INSTANT.exec(value) : null
  if (!match || !isCalendarDate(Number(match[1]), Number(match[2]), Number(match[3])) || Number.isNaN(Date.parse(value))) {
    throw unparseable(`${label} 必須是含時區的完整時間（ISO 8601）`)
  }
  const fraction = (match[5] ?? '').padEnd(9, '0')
  return { ms: Date.parse(value), subMs: Number(fraction.slice(3)) }
}

const isLater = (a, b) => a.ms > b.ms || (a.ms === b.ms && a.subMs > b.subMs)

function requireTaipeiStamp(value, label) {
  const match = typeof value === 'string' ? TAIPEI_STAMP.exec(value) : null
  if (!match || !isCalendarDate(Number(match[1]), Number(match[2]), Number(match[3]))
    || Number(match[4]) > 23 || Number(match[5]) > 59 || Number(match[6] ?? 0) > 59) {
    throw unparseable(`${label} 必須是 YYYY-MM-DD HH:MM（台北時間）`)
  }
}

// 兩種頁都要帶審稿當下讀到的待審清單版本，intake 才能判斷清單之後有沒有被重投影。
function requireIndexVersion(review) {
  if (!HEX64.test(String(review.index_projection_sha256 ?? ''))) throw unparseable('index_projection_sha256 必須是 64 位 hex（審稿當下待審清單的頁首值）')
  requireInstant(review.index_read_at, 'index_read_at')
}

function requireCommonTail(review) {
  requireIndexVersion(review)
  requireTaipeiStamp(review.run_at_taipei, 'run_at_taipei')
  if (!Array.isArray(review.observations)) throw unparseable('observations 必須是陣列')
  if (typeof review.notes !== 'string') throw unparseable('notes 必須是字串')
}

// R11 C4 規則 1：header 與建議的合法性。違反任一條整頁不收。
// targetAirDate：必須來自獨立的 oracle（本次排程日或清單 expect 行），不能從待驗頁的 key／air_date 回填，
// 否則只是自我比對。有給就要求 air_date 完全相等。
export function validateReview(review, { title, targetAirDate } = {}) {
  if (!review || typeof review !== 'object' || Array.isArray(review)) throw unparseable('JSON 不是物件')
  if (review.schema !== REVIEW_SCHEMA) throw unparseable(`schema 必須是 ${REVIEW_SCHEMA}`)
  requireString(review.key, 'key')
  if (title !== undefined && title !== review.key) throw unparseable('頁面標題與 key 不一致')
  if (!REVIEW_STATUSES.includes(review.review_status)) throw unparseable(`review_status 不合法：${review.review_status}`)
  if (!Array.isArray(review.suggestions)) throw unparseable('suggestions 必須是陣列')
  const count = review.suggestions.length
  if (review.review_status === 'no_episode') {
    if (review.source_freshness !== 'n/a' || review.criteria_freshness !== 'n/a') throw unparseable('no_episode 的兩個 freshness 必須是 n/a')
    if (count !== 0) throw unparseable('no_episode 必須零建議')
    requireDate(review.air_date, 'air_date')
    if (targetAirDate !== undefined && review.air_date !== targetAirDate) throw unparseable(`air_date 與目標日 ${targetAirDate} 不符`)
    if (review.key !== `no_episode｜${review.air_date}`) throw unparseable('no_episode 的 key 必須等於 no_episode｜<air_date>')
    for (const field of NO_EPISODE_NULL_FIELDS) {
      if (review[field] !== undefined && review[field] !== null) throw unparseable(`no_episode 的 ${field} 必須缺席或 null`)
    }
    requireCommonTail(review)
    if (!review.notes.trim()) throw unparseable('no_episode 的 notes 必須寫明選列在哪一步失敗')
    return review
  }
  if (!SOURCE_FRESHNESS.includes(review.source_freshness)) throw unparseable(`source_freshness 不合法：${review.source_freshness}`)
  if (!CRITERIA_FRESHNESS.includes(review.criteria_freshness)) throw unparseable(`criteria_freshness 不合法：${review.criteria_freshness}`)
  if (review.review_status === 'ok_0' && count !== 0) throw unparseable('ok_0 必須零建議')
  if (review.review_status === 'ok_n' && (count < 1 || count > MAX_SUGGESTIONS)) throw unparseable(`ok_n 必須有 1–${MAX_SUGGESTIONS} 則`)
  if (!/^ep\d+$/u.test(String(review.episode ?? ''))) throw unparseable('episode 必須是小寫 ep<N>')
  requireDate(review.air_date, 'air_date')
  if (targetAirDate !== undefined && review.air_date !== targetAirDate) throw unparseable(`air_date 與目標日 ${targetAirDate} 不符`)
  if (!UUID.test(String(review.page_id ?? ''))) throw unparseable('page_id 必須是帶連字號的小寫 UUID')
  if (!HEX64.test(String(review.projection_sha256 ?? ''))) throw unparseable('projection_sha256 必須是 64 位 hex')
  if (!HEX64.test(String(review.criteria_sha256_expected ?? ''))) throw unparseable('criteria_sha256_expected 必須是 64 位 hex')
  const seen = review.criteria_sha256_seen
  if (seen !== null && !HEX64.test(String(seen ?? ''))) throw unparseable('criteria_sha256_seen 必須是 64 位 hex 或 null（讀不到）')
  const expectedKey = `${review.episode.toUpperCase()}｜${review.page_id}｜${review.projection_sha256.slice(0, 12)}｜${review.criteria_sha256_expected.slice(0, 12)}`
  if (review.key !== expectedKey) throw unparseable('key 與 episode／page_id／projection_sha256／criteria_sha256_expected 不一致')
  // freshness 必須由兩個時間推得出來，不接受自行宣告：編輯晚於讀回＝source_stale。
  const edited = requireInstant(review.page_last_edited_time, 'page_last_edited_time')
  const readback = requireInstant(review.readback_at, 'readback_at')
  const derivedSource = isLater(edited, readback) ? 'source_stale' : 'fresh'
  if (review.source_freshness !== derivedSource) throw unparseable(`source_freshness 應為 ${derivedSource}（依 page_last_edited_time 與 readback_at）`)
  const derivedCriteria = seen === review.criteria_sha256_expected ? 'match' : 'criteria_stale'
  if (review.criteria_freshness !== derivedCriteria) throw unparseable(`criteria_freshness 應為 ${derivedCriteria}（依 expected／seen）`)
  requireCommonTail(review)
  if (derivedCriteria === 'criteria_stale' && !review.notes.trim()) throw unparseable('criteria_stale 時 notes 必須寫明原因')
  review.suggestions.forEach((item, index) => {
    const label = `suggestions[${index}]`
    if (!item || typeof item !== 'object') throw unparseable(`${label} 不是物件`)
    if (item.id !== `S${index + 1}`) throw unparseable(`${label}.id 必須是 S${index + 1}（從 1 連續編號）`)
    if (!SUGGESTION_TYPES.includes(item.type)) throw unparseable(`${label}.type 不合法：${item.type}`)
    if (!CONFIDENCES.includes(item.confidence)) throw unparseable(`${label}.confidence 不合法：${item.confidence}`)
    for (const field of ['quote', 'suggestion', 'reason']) requireString(item[field], `${label}.${field}`)
    const quoteLength = codePointLength(normalizeForMatch(item.quote))
    if (quoteLength < MIN_QUOTE_CHARS) throw unparseable(`${label}.quote 正規化後少於 ${MIN_QUOTE_CHARS} 字`)
    if (quoteLength > MAX_QUOTE_CHARS) throw unparseable(`${label}.quote 超過 ${MAX_QUOTE_CHARS} 字`)
  })
  return review
}

// R11 C4 規則 2：每則建議的初始狀態，第一個成立的就是結果。
// paragraphs 是最新交付版的段落（delivery state 的 notion.paragraphs）；只有 source_stale 才需要。
export function classifySuggestions(review, { paragraphs } = {}) {
  if (review.review_status === 'no_episode') return []
  const sourceStale = review.source_freshness === 'source_stale'
  const criteriaStale = review.criteria_freshness === 'criteria_stale'
  if (sourceStale && (!Array.isArray(paragraphs) || paragraphs.length === 0)) {
    throw new ReviewPageError('BASELINE_UNAVAILABLE', 'source_stale 需要非空的最新交付版 paragraphs')
  }
  return review.suggestions.map(item => {
    const flags = []
    if (sourceStale) {
      if (!quoteFoundInParagraphs(item.quote, paragraphs)) return { id: item.id, state: 'not_applicable_stale', flags: ['source_stale'] }
      flags.push('source_stale')
    }
    if (criteriaStale) return { id: item.id, state: 'provisional', flags: [...flags, 'criteria_stale'] }
    return { id: item.id, state: 'new', flags }
  })
}
