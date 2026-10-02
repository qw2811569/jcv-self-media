import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'

export const RESEARCH_MAINLINE_STRATEGY_ID = 'research-mainline-shadow-v1'
export const RESEARCH_MAINLINE_POLICY_CONTRACT = 'research-mainline-shadow-policy-v1'
// v2 只改進場時點：選股週後第一個 TWSE 交易日開盤。進場日必須由 issuance 自己釘住的官方
// 休市表 bytes 推導，不能自填；v1 契約與已凍結 cohort 不變。
export const RESEARCH_MAINLINE_POLICY_CONTRACT_V2 = 'research-mainline-shadow-policy-v2'
export const RESEARCH_MAINLINE_POLICY_CONTRACT_V3 = 'research-mainline-shadow-policy-v3'
export const RESEARCH_MAINLINE_ISSUANCE_CONTRACT = 'research-mainline-shadow-issuance-v1'
export const RESEARCH_MAINLINE_ISSUANCE_CONTRACT_V2 = 'research-mainline-shadow-issuance-v2'
export const RESEARCH_MAINLINE_ISSUANCE_CONTRACT_V3 = 'research-mainline-shadow-issuance-v3'
export const RESEARCH_MAINLINE_AMENDMENT_AUTHORITY_CONTRACT = 'research-mainline-policy-amendment-authority-v1'
export const RESEARCH_MAINLINE_UNIVERSE_CONTRACT = 'research-mainline-candidate-universe-v1'
export const RESEARCH_MAINLINE_INDEX_CONTRACT = 'research-mainline-shadow-index-v1'
export const RESEARCH_MAINLINE_SETTLEMENT_CONTRACT = 'research-mainline-shadow-settlement-v1'
export const RESEARCH_MAINLINE_REVIEW_CONTRACT = 'research-mainline-shadow-review-v1'
export const RESEARCH_MAINLINE_SIGNOFF_CONTRACT = 'research-mainline-shadow-review-signoff-v1'
export const CANONICAL_RESEARCH_MAINLINE_POLICY = 'data/strategy-evaluation/research-mainline-shadow-policy-v1.json'
export const CANONICAL_RESEARCH_MAINLINE_INDEX = 'data/strategy-evaluation/research-mainline-shadow-index.json'
export const RESEARCH_MAINLINE_ISSUANCE_BASENAME = 'research-mainline-shadow-issuance.json'
export const RESEARCH_MAINLINE_POLICY_PATH_PATTERN = /^data\/strategy-evaluation\/research-mainline-shadow-policy-v[1-9]\d*\.json$/u
export const RESEARCH_MAINLINE_AMENDMENT_AUTHORITY_PATH_PATTERN = /^data\/strategy-evaluation\/research-mainline-shadow-v[1-9]\d*-amendment-authority-\d{4}-\d{2}-\d{2}\.json$/u
export const RESEARCH_MAINLINE_V2_CALENDAR_CONTRACT = Object.freeze({
  market: 'TWSE',
  evidence_role: 'CALENDAR',
  source: 'https://openapi.twse.com.tw/v1/holidaySchedule/holidaySchedule',
  entry_rule: 'FIRST_TWSE_TRADING_DAY_OF_WEEK_AFTER_SELECTION',
  exit_rule: 'SAME_WEEK_FRIDAY_CLOSE',
  closed_friday: 'BLOCK',
  no_entry_before_friday: 'BLOCK',
})
export const RESEARCH_MAINLINE_V3_CALENDAR_CONTRACT = Object.freeze({
  market: 'TWSE',
  evidence_role: 'CALENDAR',
  source: 'https://openapi.twse.com.tw/v1/holidaySchedule/holidaySchedule',
  entry_rule: 'FIRST_TWSE_TRADING_DAY_OF_WEEK_AFTER_SELECTION',
  exit_rule: 'LAST_TWSE_TRADING_DAY_OF_WEEK_CLOSE',
  closed_friday: 'USE_LAST_TRADING_DAY_CLOSE',
  no_entry_before_friday: 'ALLOW_FRIDAY_OPEN_TO_CLOSE',
})

export const CLOSED_SETTLEMENT_STATUSES = Object.freeze([
  'CLOSED_POSITIONS',
  'CLOSED_CASH',
])
export const SETTLEMENT_STATUSES = Object.freeze([
  ...CLOSED_SETTLEMENT_STATUSES,
  'MISSED_ISSUANCE',
  'VOID_CALENDAR',
  'VOID_SOURCE',
])

const POLICY_KEYS = Object.freeze([
  'contract_version',
  'strategy_id',
  'policy_version',
  'effective_from',
  'cadence',
  'selection_contract',
  'verdict_contract',
  'revision',
])
const POLICY_REF_KEYS = Object.freeze(['path', 'version', 'sha256'])
const ARTIFACT_REF_KEYS = Object.freeze(['path', 'sha256'])
const EFFECTIVE_FROM_KEYS = Object.freeze(['episode', 'selection_date'])
const SOURCE_REF_KEYS = Object.freeze(['role', 'path', 'sha256'])
const SOURCE_ROLES = new Set([
  'MAINLINE',
  'UNIVERSE',
  'CATALYST',
  'PEER',
  'MARKET',
  'CHIP',
  'CODEX_MEMO',
  'CLAUDE_MEMO',
  'MUTUAL_REVIEW',
  'CALENDAR',
])
const REVIEW_SOURCE_ROLES = new Set(['CODEX_MEMO', 'CLAUDE_MEMO', 'MUTUAL_REVIEW'])
const REVIEW_SOURCE_PATH_PATTERNS = Object.freeze({
  CODEX_MEMO: /(?:^|\/)research-mainline-codex(?:-r[1-9]\d*)?-\d{4}-\d{2}-\d{2}\.md$/u,
  CLAUDE_MEMO: /(?:^|\/)research-mainline-claude(?:-r[1-9]\d*)?-\d{4}-\d{2}-\d{2}\.md$/u,
  MUTUAL_REVIEW: /(?:^|\/)research-mainline-mutual-review(?:-r[1-9]\d*)?-\d{4}-\d{2}-\d{2}\.md$/u,
})
const FORBIDDEN_AUTHORITY_TOKEN = /(^|[^a-z0-9])(?:q1|q4|a2|a3)(?=$|[^a-z0-9])/iu
const STRUCTURED_AUTHORITY_KEYS = new Set([
  'strategy_id',
  'policy_version',
  'version',
  'path',
  'source',
  'role',
])
const NOMINATION_BASIS = Object.freeze([
  'supply_chain_role',
  'expectation_gap',
  'fundamental_comparison',
  'next_week_catalyst',
  'peer_comparison',
])
const UNIVERSE_ORIGINS = new Set([
  'MOPS_WINDOW',
  'SUPPLY_CHAIN_PEER',
  'SECTOR_EVENT',
  'COMPANY_IR',
])
const REVIEW_EVIDENCE_PATH_PATTERNS = Object.freeze({
  codex_memo: /(?:^|\/)research-mainline-codex-\d{4}-\d{4}-\d{4}-\d{2}-\d{2}\.md$/u,
  claude_memo: /(?:^|\/)research-mainline-claude-\d{4}-\d{4}-\d{4}-\d{2}-\d{2}\.md$/u,
  mutual_review: /(?:^|\/)research-mainline-mutual-\d{4}-\d{4}-\d{4}-\d{2}-\d{2}\.md$/u,
  signoff: /(?:^|\/)research-mainline-signoff-\d{4}-\d{4}-\d{4}-\d{2}-\d{2}\.json$/u,
})

export class ResearchMainlineStrategyError extends Error {
  constructor(message, code = null) {
    super(message)
    this.name = 'ResearchMainlineStrategyError'
    this.code = code
  }
}

function fail(message, code = null) {
  throw new ResearchMainlineStrategyError(message, code)
}

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function exactKeys(value, expected, label) {
  if (!isObject(value)) fail(`${label} 必須是 object`)
  const actual = Object.keys(value).sort()
  const wanted = [...expected].sort()
  if (new Set(wanted).size !== wanted.length) {
    fail(`${label} validator schema 本身含重複 expected key`)
  }
  if (!isDeepStrictEqual(actual, wanted)) {
    const extras = actual.filter((key) => !wanted.includes(key))
    const missing = wanted.filter((key) => !actual.includes(key))
    fail(`${label} 必須 closed schema：extras=${extras.join(',') || 'none'} missing=${missing.join(',') || 'none'}`)
  }
}

function nonEmptyString(value, label) {
  if (typeof value !== 'string' || !value.trim()) fail(`${label} 必須是非空字串`)
  return value
}

function finiteNumber(value, label) {
  if (typeof value !== 'number' || !Number.isFinite(value)) fail(`${label} 必須是有限數字`)
  return value
}

function nonNegativeInteger(value, label) {
  if (!Number.isInteger(value) || value < 0) fail(`${label} 必須是非負整數`)
  return value
}

function positiveInteger(value, label) {
  if (!Number.isInteger(value) || value < 1) fail(`${label} 必須是正整數`)
  return value
}

export function normalizeResearchMainlineEpisode(value, label = 'episode') {
  const episode = nonEmptyString(value, label).toLowerCase()
  if (!/^ep[1-9]\d*$/u.test(episode)) fail(`${label} 必須是 ep<N>：${value}`)
  return episode
}

function episodeNumber(value, label = 'episode') {
  return Number(normalizeResearchMainlineEpisode(value, label).slice(2))
}

export function validateResearchMainlineDate(value, label = 'date') {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/u.test(value)) {
    fail(`${label} 必須是 YYYY-MM-DD`)
  }
  const parsed = new Date(`${value}T00:00:00Z`)
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    fail(`${label} 不是有效日期：${value}`)
  }
  return value
}

function isoTimestamp(value, label) {
  if (
    typeof value !== 'string'
    || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?(?:Z|[+-]\d{2}:\d{2})$/u.test(value)
    || Number.isNaN(Date.parse(value))
  ) fail(`${label} 必須是含時區的 ISO-8601 timestamp`)
  return value
}

function dateInTaipei(value, label) {
  isoTimestamp(value, label)
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Taipei',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(value))
  const byType = Object.fromEntries(parts.map((part) => [part.type, part.value]))
  return `${byType.year}-${byType.month}-${byType.day}`
}

export function researchMainlineWeekday(value) {
  const date = validateResearchMainlineDate(value)
  return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][
    new Date(`${date}T00:00:00Z`).getUTCDay()
  ]
}

function nextMondayAfter(value) {
  const date = new Date(`${validateResearchMainlineDate(value)}T00:00:00Z`)
  do date.setUTCDate(date.getUTCDate() + 1)
  while (date.getUTCDay() !== 1)
  return date.toISOString().slice(0, 10)
}

function addCalendarDays(value, days) {
  const date = new Date(`${validateResearchMainlineDate(value)}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

export function researchMainlineWeekMonday(value) {
  const day = new Date(`${validateResearchMainlineDate(value)}T00:00:00Z`).getUTCDay()
  return addCalendarDays(value, -((day + 6) % 7))
}

export function researchMainlineWeekFriday(value) {
  return addCalendarDays(researchMainlineWeekMonday(value), 4)
}

// 只有本 parser 產生的日曆能當交易日證據；手捏 { isTradingDay: () => true } 不算。
const TRADING_CALENDARS = new WeakSet()
const ROC_WEEKDAY = '日一二三四五六'

export function parseResearchMainlineTradingCalendar(raw) {
  const bytes = typeof raw === 'string' ? Buffer.from(raw, 'utf8') : raw
  if (!(bytes instanceof Uint8Array)) fail('trading calendar 必須是原始 bytes')
  let rows
  try {
    rows = JSON.parse(Buffer.from(bytes).toString('utf8'))
  } catch (error) {
    fail(`trading calendar 不是合法 JSON：${error.message}`)
  }
  if (!Array.isArray(rows) || !rows.length) fail('trading calendar 必須是非空 TWSE holidaySchedule array')
  const closed = new Set()
  const trading = new Set()
  const years = new Set()
  for (const [index, row] of rows.entries()) {
    const label = `trading_calendar[${index}]`
    exactKeys(row, ['Name', 'Date', 'Weekday', 'Description'], label)
    const name = nonEmptyString(row.Name, `${label}.Name`)
    if (typeof row.Description !== 'string') fail(`${label}.Description 必須是字串`)
    const match = String(row.Date).match(/^(\d{3})(\d{2})(\d{2})$/u)
    if (!match) fail(`${label}.Date 必須是民國 YYYMMDD`)
    const iso = validateResearchMainlineDate(
      `${Number(match[1]) + 1911}-${match[2]}-${match[3]}`,
      `${label}.Date`,
    )
    if (ROC_WEEKDAY[new Date(`${iso}T00:00:00Z`).getUTCDay()] !== row.Weekday) {
      fail(`${label} ${iso} 的 Weekday=${row.Weekday} 與日期不符`)
    }
    let target
    if (/(?:開始|最後)交易/u.test(name)) target = trading
    else if (/放假|休市|無交易|補假/u.test(`${name} ${row.Description}`)) target = closed
    else fail(`${label} ${iso}「${name}」無法判定交易或休市；不得猜`)
    if ((target === trading ? closed : trading).has(iso)) fail(`trading calendar ${iso} 同時被標成交易與休市`)
    target.add(iso)
    years.add(Number(iso.slice(0, 4)))
  }
  if (years.size !== 1) fail('trading calendar 必須是單一年度的 TWSE 休市表')
  const calendar = Object.freeze({
    market: 'TWSE',
    sha256: researchMainlineSha256Bytes(bytes),
    year: [...years][0],
    closed_dates: Object.freeze([...closed].sort()),
    trading_exception_dates: Object.freeze([...trading].sort()),
  })
  TRADING_CALENDARS.add(calendar)
  return calendar
}

function assertTradingCalendar(calendar, label) {
  if (!calendar || !TRADING_CALENDARS.has(calendar)) {
    fail(`${label} 必須是 parseResearchMainlineTradingCalendar 由原始 bytes 產生的日曆`)
  }
  return calendar
}

export function isResearchMainlineTradingDay(calendar, value) {
  assertTradingCalendar(calendar, 'calendar')
  const date = validateResearchMainlineDate(value)
  if (Number(date.slice(0, 4)) !== calendar.year) {
    fail(`trading calendar 只涵蓋 ${calendar.year}，不得外推 ${date}`)
  }
  if (calendar.closed_dates.includes(date)) return false
  const day = new Date(`${date}T00:00:00Z`).getUTCDay()
  if (day === 0 || day === 6) return calendar.trading_exception_dates.includes(date)
  return true
}

// v1/v2 的 Friday 出場不回寫；v3 用同週最後一個 TWSE 交易日收盤。
export function resolveResearchMainlineExecutionWindow({ selectionDate, entryTiming, exitRule = 'SAME_WEEK_FRIDAY_CLOSE', calendar = null }) {
  const monday = nextMondayAfter(selectionDate)
  const friday = addCalendarDays(monday, 4)
  if (entryTiming === 'MONDAY_OPEN') {
    return { entry_date: monday, exit_date: friday, skipped_closed_dates: [] }
  }
  if (entryTiming !== 'FIRST_TRADING_DAY_OPEN') fail(`未知 entry_timing：${entryTiming}`)
  assertTradingCalendar(calendar, 'FIRST_TRADING_DAY_OPEN calendar')
  if (exitRule === 'LAST_TWSE_TRADING_DAY_OF_WEEK_CLOSE') {
    const tradingDates = []
    const skipped = []
    for (let offset = 0; offset < 5; offset += 1) {
      const date = addCalendarDays(monday, offset)
      if (isResearchMainlineTradingDay(calendar, date)) tradingDates.push(date)
      else skipped.push(date)
    }
    if (!tradingDates.length) fail(`${monday}(Mon)–${friday}(Fri) 全部休市：沒有可執行的開盤與收盤，不得選造價格`, 'CALENDAR_RULING_REQUIRED')
    return { entry_date: tradingDates[0], exit_date: tradingDates.at(-1), skipped_closed_dates: skipped }
  }
  if (exitRule !== 'SAME_WEEK_FRIDAY_CLOSE') fail(`未知 exit_rule：${exitRule}`)
  const skipped = []
  for (let offset = 0; offset < 4; offset += 1) {
    const date = addCalendarDays(monday, offset)
    if (!isResearchMainlineTradingDay(calendar, date)) {
      skipped.push(date)
      continue
    }
    if (!isResearchMainlineTradingDay(calendar, friday)) {
      fail(`${friday}(Fri) TWSE 休市：v2 沒有週五休市的結算規則，必須 BLOCK 交裁決（VOID_CALENDAR 或新 policy），不得自行改成週四收盤`, 'CALENDAR_RULING_REQUIRED')
    }
    return { entry_date: date, exit_date: friday, skipped_closed_dates: skipped }
  }
  fail(`${monday}(Mon)–${addCalendarDays(monday, 3)}(Thu) 全部休市：v2 沒有週五才開市的規則，必須 BLOCK 交裁決`, 'CALENDAR_RULING_REQUIRED')
}

function sha256(value, label) {
  if (typeof value !== 'string' || !/^[a-f0-9]{64}$/u.test(value)) {
    fail(`${label} 必須是小寫 64 位 sha256`)
  }
  return value
}

export function researchMainlineSha256Bytes(value) {
  return createHash('sha256').update(value).digest('hex')
}

function repoRelativePath(value, label) {
  const rel = nonEmptyString(value, label)
  if (rel.startsWith('/') || rel.includes('\\') || rel.split('/').includes('..')) {
    fail(`${label} 必須是無 traversal 的 podcast-relative POSIX path：${rel}`)
  }
  return rel
}

function validateArtifactRef(value, label) {
  exactKeys(value, ARTIFACT_REF_KEYS, label)
  repoRelativePath(value.path, `${label}.path`)
  sha256(value.sha256, `${label}.sha256`)
  return value
}

function validatePolicyRef(value, label) {
  exactKeys(value, POLICY_REF_KEYS, label)
  repoRelativePath(value.path, `${label}.path`)
  nonEmptyString(value.version, `${label}.version`)
  sha256(value.sha256, `${label}.sha256`)
  return value
}

function validateEffectiveFrom(value, label) {
  exactKeys(value, EFFECTIVE_FROM_KEYS, label)
  normalizeResearchMainlineEpisode(value.episode, `${label}.episode`)
  validateResearchMainlineDate(value.selection_date, `${label}.selection_date`)
  return value
}

function validateSourceRefs(value, label, { requiredRoles = [] } = {}) {
  if (!Array.isArray(value)) fail(`${label} 必須是 array`)
  const seen = new Set()
  const roles = new Set()
  const reviewPaths = new Map()
  const reviewHashes = new Map()
  for (const [index, ref] of value.entries()) {
    const itemLabel = `${label}[${index}]`
    exactKeys(ref, SOURCE_REF_KEYS, itemLabel)
    if (!SOURCE_ROLES.has(ref.role)) fail(`${itemLabel}.role 不合法：${ref.role ?? '(missing)'}`)
    repoRelativePath(ref.path, `${itemLabel}.path`)
    sha256(ref.sha256, `${itemLabel}.sha256`)
    const identity = `${ref.role}\u0000${ref.path}\u0000${ref.sha256}`
    if (seen.has(identity)) fail(`${label} 不得重複同一 source ref`)
    seen.add(identity)
    roles.add(ref.role)
    if (REVIEW_SOURCE_ROLES.has(ref.role)) {
      if (!REVIEW_SOURCE_PATH_PATTERNS[ref.role].test(ref.path)) {
        fail(`${itemLabel}.path 不符合 ${ref.role} canonical dated filename（可含 -rN）`)
      }
      if (reviewPaths.has(ref.path)) {
        fail(`${label} 的 ${ref.role} 不得與 ${reviewPaths.get(ref.path)} 共用同一檔案`)
      }
      if (reviewHashes.has(ref.sha256)) {
        fail(`${label} 的 ${ref.role} 不得與 ${reviewHashes.get(ref.sha256)} 共用同一 SHA`)
      }
      reviewPaths.set(ref.path, ref.role)
      reviewHashes.set(ref.sha256, ref.role)
    }
  }
  for (const role of requiredRoles) {
    if (!roles.has(role)) fail(`${label} 缺 ${role} 證據角色`)
  }
  return value
}

export function assertNoResearchMainlineAuthorityLeak(value, label = 'artifact') {
  const visit = (node, path) => {
    if (Array.isArray(node)) {
      node.forEach((item, index) => visit(item, `${path}[${index}]`))
      return
    }
    if (isObject(node)) {
      for (const [key, item] of Object.entries(node)) {
        if (FORBIDDEN_AUTHORITY_TOKEN.test(key)) fail(`${path}.${key} 禁止引用 q1/Q4/A3/A2 authority`)
        if (
          typeof item === 'string'
          && (STRUCTURED_AUTHORITY_KEYS.has(key) || /(?:authority|strategy|policy|provenance)/iu.test(key))
          && FORBIDDEN_AUTHORITY_TOKEN.test(item)
        ) fail(`${path}.${key} 禁止引用 q1/Q4/A3/A2 authority：${item}`)
        visit(item, `${path}.${key}`)
      }
    }
  }
  visit(value, label)
  return true
}

const V1_POLICY_TERMS = Object.freeze({
  execution_timing: 'MONDAY_OPEN',
  metric: 'monday_open_to_friday_close_return_pct',
})
const V2_POLICY_TERMS = Object.freeze({
  execution_timing: 'FIRST_TRADING_DAY_OPEN',
  metric: 'first_trading_day_open_to_friday_close_return_pct',
})
const V3_POLICY_TERMS = Object.freeze({
  execution_timing: 'FIRST_TRADING_DAY_OPEN',
  metric: 'first_trading_day_open_to_last_trading_day_close_return_pct',
})

function validatePolicyCore(policy, terms) {
  if (policy.strategy_id !== RESEARCH_MAINLINE_STRATEGY_ID) {
    fail(`policy.strategy_id 必須是 ${RESEARCH_MAINLINE_STRATEGY_ID}`)
  }
  nonEmptyString(policy.policy_version, 'policy.policy_version')
  validateEffectiveFrom(policy.effective_from, 'policy.effective_from')
  if (episodeNumber(policy.effective_from.episode) < 52) {
    fail('policy.effective_from.episode 不得早於 ep52；ep50 只能是 PILOT')
  }
  if (researchMainlineWeekday(policy.effective_from.selection_date) !== 'Fri') {
    fail('policy.effective_from.selection_date 必須是 Friday')
  }

  exactKeys(policy.cadence, [
    'slot_type',
    'max_stock_calls',
    'cash_allowed',
    'execution_timing',
    'friday_close_entry_allowed',
    'review_every_weekly_sequences',
  ], 'policy.cadence')
  if (policy.cadence.slot_type !== 'fri') fail('policy.cadence.slot_type 必須是 fri')
  if (policy.cadence.max_stock_calls !== 2) fail('policy.cadence.max_stock_calls 必須是 2')
  if (policy.cadence.cash_allowed !== true) fail('policy.cadence.cash_allowed 必須是 true')
  if (policy.cadence.execution_timing !== terms.execution_timing) {
    fail(`policy.cadence.execution_timing 必須是 ${terms.execution_timing}`)
  }
  if (policy.cadence.friday_close_entry_allowed !== false) {
    fail('policy.cadence.friday_close_entry_allowed 必須是 false')
  }
  if (policy.cadence.review_every_weekly_sequences !== 4) {
    fail('policy.cadence.review_every_weekly_sequences 必須是 4')
  }

  exactKeys(policy.selection_contract, [
    'lane',
    'nomination_basis',
    'chips_role',
    'chips_nomination_authority',
    'legacy_strategy_nomination_authority',
    'ambush_momentum_ceiling_pct',
    'momentum_may_be_labeled_ambush',
  ], 'policy.selection_contract')
  if (policy.selection_contract.lane !== 'research_first') {
    fail('policy.selection_contract.lane 必須是 research_first')
  }
  if (!isDeepStrictEqual(policy.selection_contract.nomination_basis, NOMINATION_BASIS)) {
    fail(`policy.selection_contract.nomination_basis 必須依序是 ${NOMINATION_BASIS.join('/')}`)
  }
  if (policy.selection_contract.chips_role !== 'risk_only') {
    fail('policy.selection_contract.chips_role 必須是 risk_only')
  }
  if (policy.selection_contract.chips_nomination_authority !== false) {
    fail('policy.selection_contract.chips_nomination_authority 必須是 false')
  }
  if (policy.selection_contract.legacy_strategy_nomination_authority !== false) {
    fail('policy.selection_contract.legacy_strategy_nomination_authority 必須是 false')
  }
  if (policy.selection_contract.ambush_momentum_ceiling_pct !== 3) {
    fail('policy.selection_contract.ambush_momentum_ceiling_pct 必須是 3')
  }
  if (policy.selection_contract.momentum_may_be_labeled_ambush !== false) {
    fail('policy.selection_contract.momentum_may_be_labeled_ambush 必須是 false')
  }

  exactKeys(policy.verdict_contract, [
    'metric',
    'large_hit_min_inclusive',
    'hit_min_exclusive',
    'hit_max_exclusive',
    'tie_min_inclusive',
    'tie_max_inclusive',
    'miss_max_exclusive',
  ], 'policy.verdict_contract')
  const expectedVerdict = {
    metric: terms.metric,
    large_hit_min_inclusive: 20,
    hit_min_exclusive: 10,
    hit_max_exclusive: 20,
    tie_min_inclusive: 5,
    tie_max_inclusive: 10,
    miss_max_exclusive: 5,
  }
  if (!isDeepStrictEqual(policy.verdict_contract, expectedVerdict)) {
    fail('policy.verdict_contract 邊界必須固定：<5失準、5..10平手、>10..<20中、>=20大中')
  }
}

function validateReviewedRange(range) {
  exactKeys(range, ['start_sequence', 'end_sequence'], 'policy.revision.reviewed_range')
  positiveInteger(range.start_sequence, 'policy.revision.reviewed_range.start_sequence')
  positiveInteger(range.end_sequence, 'policy.revision.reviewed_range.end_sequence')
  if (range.end_sequence - range.start_sequence !== 3) {
    fail('policy.revision.reviewed_range 必須剛好涵蓋 4 個 sequence')
  }
}

function validatePolicyV2(policy, version = 2) {
  exactKeys(policy, [...POLICY_KEYS, 'calendar_contract'], 'policy')
  validatePolicyCore(policy, version === 3 ? V3_POLICY_TERMS : V2_POLICY_TERMS)
  const calendarContract = version === 3 ? RESEARCH_MAINLINE_V3_CALENDAR_CONTRACT : RESEARCH_MAINLINE_V2_CALENDAR_CONTRACT
  if (!isDeepStrictEqual(policy.calendar_contract, calendarContract)) {
    fail(`policy.calendar_contract 必須 exact 等於 v${version} TWSE 交易日曆契約`)
  }
  exactKeys(policy.revision, [
    'kind',
    'parent_policy_ref',
    'reviewed_range',
    'authority_ref',
    'retroactive',
  ], 'policy.revision')
  if (policy.revision.retroactive !== false) fail('policy.revision.retroactive 必須是 false')
  validatePolicyRef(policy.revision.parent_policy_ref, 'policy.revision.parent_policy_ref')
  if (policy.revision.parent_policy_ref.version === policy.policy_version) {
    fail('v2 policy_version 不得與 parent 相同')
  }
  if (policy.revision.kind === 'AMENDMENT') {
    if (policy.revision.reviewed_range !== null) {
      fail('AMENDMENT 不是四週 review，policy.revision.reviewed_range 必須是 null')
    }
    validateArtifactRef(policy.revision.authority_ref, 'policy.revision.authority_ref')
    if (!RESEARCH_MAINLINE_AMENDMENT_AUTHORITY_PATH_PATTERN.test(policy.revision.authority_ref.path)) {
      fail('policy.revision.authority_ref.path 不是 canonical amendment authority 路徑')
    }
  } else if (policy.revision.kind === 'REVISION') {
    validateReviewedRange(policy.revision.reviewed_range)
    if (policy.revision.authority_ref !== null) fail('REVISION 的 authority 是四週 review；authority_ref 必須是 null')
  } else {
    fail('v2 policy.revision.kind 必須是 AMENDMENT 或 REVISION')
  }
  assertNoResearchMainlineAuthorityLeak(policy, 'policy')
  return policy
}

export function validateResearchMainlinePolicy(policy) {
  if (isObject(policy) && policy.contract_version === RESEARCH_MAINLINE_POLICY_CONTRACT_V3) {
    return validatePolicyV2(policy, 3)
  }
  if (isObject(policy) && policy.contract_version === RESEARCH_MAINLINE_POLICY_CONTRACT_V2) {
    return validatePolicyV2(policy)
  }
  exactKeys(policy, POLICY_KEYS, 'policy')
  if (policy.contract_version !== RESEARCH_MAINLINE_POLICY_CONTRACT) {
    fail(`policy.contract_version 必須是 ${RESEARCH_MAINLINE_POLICY_CONTRACT}`)
  }
  validatePolicyCore(policy, V1_POLICY_TERMS)

  exactKeys(policy.revision, [
    'kind',
    'parent_policy_ref',
    'reviewed_range',
    'retroactive',
  ], 'policy.revision')
  if (!['BASE', 'REVISION'].includes(policy.revision.kind)) {
    fail('policy.revision.kind 必須是 BASE 或 REVISION')
  }
  if (policy.revision.retroactive !== false) fail('policy.revision.retroactive 必須是 false')
  if (policy.revision.kind === 'BASE') {
    if (policy.revision.parent_policy_ref !== null || policy.revision.reviewed_range !== null) {
      fail('BASE policy 不得宣稱 parent_policy_ref 或 reviewed_range')
    }
  } else {
    validatePolicyRef(policy.revision.parent_policy_ref, 'policy.revision.parent_policy_ref')
    validateReviewedRange(policy.revision.reviewed_range)
    if (policy.revision.parent_policy_ref.version === policy.policy_version) {
      fail('REVISION policy_version 不得與 parent 相同')
    }
  }
  assertNoResearchMainlineAuthorityLeak(policy, 'policy')
  return policy
}

// AMENDMENT 只能改進場時點；把「兩份 policy 實際差在哪」算出來，必須 exact 等於授權宣告的欄位。
// 這樣臨時裁決不能順手改選股、檔數或開獎門檻。
const AMENDMENT_IDENTITY_FIELDS = new Set(['contract_version', 'policy_version', 'effective_from', 'revision'])

function policyFieldDiff(parent, child) {
  const diffs = []
  const keys = new Set([...Object.keys(parent), ...Object.keys(child)])
  for (const key of [...keys].sort()) {
    if (AMENDMENT_IDENTITY_FIELDS.has(key)) continue
    const left = parent[key]
    const right = child[key]
    if (isObject(left) && isObject(right)) {
      for (const inner of [...new Set([...Object.keys(left), ...Object.keys(right)])].sort()) {
        if (!isDeepStrictEqual(left[inner], right[inner])) diffs.push(`${key}.${inner}`)
      }
    } else if (!isDeepStrictEqual(left, right)) diffs.push(key)
  }
  return diffs
}

export function validateResearchMainlineAmendmentAuthority(authority, { policy = null, parent = null } = {}) {
  exactKeys(authority, [
    'contract_version',
    'strategy_id',
    'policy_version',
    'parent_policy_version',
    'effective_from',
    'amended_fields',
    'ruling',
    'retroactive',
    'recorded_by',
    'recorded_at',
  ], 'amendment_authority')
  if (authority.contract_version !== RESEARCH_MAINLINE_AMENDMENT_AUTHORITY_CONTRACT) {
    fail(`amendment_authority.contract_version 必須是 ${RESEARCH_MAINLINE_AMENDMENT_AUTHORITY_CONTRACT}`)
  }
  if (authority.strategy_id !== RESEARCH_MAINLINE_STRATEGY_ID) {
    fail(`amendment_authority.strategy_id 必須是 ${RESEARCH_MAINLINE_STRATEGY_ID}`)
  }
  nonEmptyString(authority.policy_version, 'amendment_authority.policy_version')
  nonEmptyString(authority.parent_policy_version, 'amendment_authority.parent_policy_version')
  validateEffectiveFrom(authority.effective_from, 'amendment_authority.effective_from')
  if (!Array.isArray(authority.amended_fields) || !authority.amended_fields.length) {
    fail('amendment_authority.amended_fields 不得為空')
  }
  authority.amended_fields.forEach((field, index) => nonEmptyString(field, `amendment_authority.amended_fields[${index}]`))
  if (!isDeepStrictEqual(authority.amended_fields, [...new Set(authority.amended_fields)].sort())) {
    fail('amendment_authority.amended_fields 必須排序且不重複')
  }
  exactKeys(authority.ruling, [
    'date',
    'source_type',
    'owner_words_verbatim',
    'summary',
    'relay_evidence',
  ], 'amendment_authority.ruling')
  validateResearchMainlineDate(authority.ruling.date, 'amendment_authority.ruling.date')
  if (![
    ['OWNER_OPTION_RULING_RELAYED', false],
    ['OWNER_DIRECT_VERBATIM', true],
  ].some(([sourceType, verbatim]) => authority.ruling.source_type === sourceType && authority.ruling.owner_words_verbatim === verbatim)) {
    if (authority.ruling.source_type === 'OWNER_OPTION_RULING_RELAYED' && authority.ruling.owner_words_verbatim === true) {
      fail('選項裁決不是本人逐字原話；owner_words_verbatim 必須是 false')
    }
    fail('amendment_authority.ruling.source_type 與 owner_words_verbatim 歸屬不一致')
  }
  nonEmptyString(authority.ruling.summary, 'amendment_authority.ruling.summary')
  nonEmptyString(authority.ruling.relay_evidence, 'amendment_authority.ruling.relay_evidence')
  if (authority.retroactive !== false) fail('amendment_authority.retroactive 必須是 false')
  nonEmptyString(authority.recorded_by, 'amendment_authority.recorded_by')
  if (dateInTaipei(authority.recorded_at, 'amendment_authority.recorded_at') < authority.ruling.date) {
    fail('amendment_authority.recorded_at 不得早於裁決日')
  }
  if (authority.effective_from.selection_date < authority.ruling.date) {
    fail('amendment 只能向後生效：effective_from 不得早於裁決日')
  }
  if (policy !== null) {
    if (
      policy.policy_version !== authority.policy_version
      || policy.revision?.parent_policy_ref?.version !== authority.parent_policy_version
      || !isDeepStrictEqual(policy.effective_from, authority.effective_from)
    ) fail('amendment_authority 與 policy version／parent／effective_from 不一致')
  }
  if (policy !== null && parent !== null) {
    const actual = policyFieldDiff(parent, policy)
    if (!isDeepStrictEqual(actual, authority.amended_fields)) {
      fail(`amendment 實際改動欄位 ${actual.join(',') || 'none'} 不等於授權欄位 ${authority.amended_fields.join(',')}`)
    }
  }
  assertNoResearchMainlineAuthorityLeak(authority, 'amendment_authority')
  return authority
}

function validatePeerComparison(value, label, stockId) {
  if (!Array.isArray(value) || value.length < 1) fail(`${label} 至少要有 1 家同層／上下游比較`)
  const seen = new Set()
  for (const [index, peer] of value.entries()) {
    const peerLabel = `${label}[${index}]`
    exactKeys(peer, ['stock_id', 'name', 'why_candidate_is_better'], peerLabel)
    if (!/^\d{4,6}[A-Z]?$/u.test(String(peer.stock_id ?? ''))) fail(`${peerLabel}.stock_id 不合法`)
    if (String(peer.stock_id) === stockId) fail(`${peerLabel}.stock_id 不得等於候選股本身`)
    if (seen.has(String(peer.stock_id))) fail(`${label} 不得重複比較同一股票`)
    seen.add(String(peer.stock_id))
    nonEmptyString(peer.name, `${peerLabel}.name`)
    nonEmptyString(peer.why_candidate_is_better, `${peerLabel}.why_candidate_is_better`)
  }
}

function validateNominationProvenance(value, label) {
  exactKeys(value, [
    'source',
    'basis',
    'chips_nomination_authority',
    'legacy_strategy_nomination_authority',
  ], label)
  if (value.source !== 'RESEARCH_MAINLINE') fail(`${label}.source 必須是 RESEARCH_MAINLINE`)
  if (!isDeepStrictEqual(value.basis, NOMINATION_BASIS)) {
    fail(`${label}.basis 必須依序是 ${NOMINATION_BASIS.join('/')}`)
  }
  if (value.chips_nomination_authority !== false) {
    fail(`${label}.chips_nomination_authority 必須是 false`)
  }
  if (value.legacy_strategy_nomination_authority !== false) {
    fail(`${label}.legacy_strategy_nomination_authority 必須是 false`)
  }
}

function validateNextWeekCatalyst(value, label, entryDate, exitDate) {
  const text = nonEmptyString(value, label)
  const matches = [...text.matchAll(/(\d{4}-\d{2}-\d{2})\((Sun|Mon|Tue|Wed|Thu|Fri|Sat)\)/gu)]
  if (!matches.length) fail(`${label} 必須至少包含一個 YYYY-MM-DD(Day) 完整日期`)
  for (const match of matches) {
    const [, date, statedWeekday] = match
    const actualWeekday = researchMainlineWeekday(date)
    if (statedWeekday !== actualWeekday) {
      fail(`${label} 的 ${date} 星期標記錯誤：${statedWeekday} 應為 ${actualWeekday}`)
    }
    if (date < entryDate || date > exitDate) {
      fail(`${label} 日期必須落在 ${entryDate}(${researchMainlineWeekday(entryDate)}) 到 ${exitDate}(${researchMainlineWeekday(exitDate)})：${date}(${statedWeekday})`)
    }
  }
}

export function validateResearchMainlineCandidateUniverse(universe, { issuance = null } = {}) {
  exactKeys(universe, [
    'contract_version',
    'strategy_id',
    'episode',
    'selection_date',
    'evidence_as_of',
    'discovery_window',
    'coverage',
    'candidates',
    'deep_dive_stock_ids',
  ], 'candidate_universe')
  if (universe.contract_version !== RESEARCH_MAINLINE_UNIVERSE_CONTRACT) {
    fail(`candidate_universe.contract_version 必須是 ${RESEARCH_MAINLINE_UNIVERSE_CONTRACT}`)
  }
  if (universe.strategy_id !== RESEARCH_MAINLINE_STRATEGY_ID) {
    fail(`candidate_universe.strategy_id 必須是 ${RESEARCH_MAINLINE_STRATEGY_ID}`)
  }
  const episode = normalizeResearchMainlineEpisode(universe.episode, 'candidate_universe.episode')
  validateResearchMainlineDate(universe.selection_date, 'candidate_universe.selection_date')
  validateResearchMainlineDate(universe.evidence_as_of, 'candidate_universe.evidence_as_of')
  if (universe.evidence_as_of > universe.selection_date) {
    fail('candidate_universe.evidence_as_of 不得晚於 selection_date')
  }

  exactKeys(universe.discovery_window, ['start_date', 'end_date'], 'candidate_universe.discovery_window')
  validateResearchMainlineDate(universe.discovery_window.start_date, 'candidate_universe.discovery_window.start_date')
  validateResearchMainlineDate(universe.discovery_window.end_date, 'candidate_universe.discovery_window.end_date')
  const expectedMonday = nextMondayAfter(universe.selection_date)
  const expectedFriday = addCalendarDays(expectedMonday, 4)
  if (
    universe.discovery_window.start_date !== expectedMonday
    || universe.discovery_window.end_date !== expectedFriday
  ) {
    fail(`candidate_universe.discovery_window 必須是 ${expectedMonday}(Mon) 到 ${expectedFriday}(Fri)`)
  }

  exactKeys(universe.coverage, [
    'channels',
    'markets',
    'full_market_exhaustiveness_claimed',
    'statement',
  ], 'candidate_universe.coverage')
  if (!Array.isArray(universe.coverage.channels) || universe.coverage.channels.length < 2) {
    fail('candidate_universe.coverage.channels 至少要有 MOPS_WINDOW 與 SUPPLY_CHAIN_PEERS')
  }
  const channels = new Set(universe.coverage.channels.map((value, index) => (
    nonEmptyString(value, `candidate_universe.coverage.channels[${index}]`)
  )))
  if (!channels.has('MOPS_WINDOW') || !channels.has('SUPPLY_CHAIN_PEERS')) {
    fail('candidate_universe.coverage.channels 必須包含 MOPS_WINDOW 與 SUPPLY_CHAIN_PEERS')
  }
  if (!isDeepStrictEqual(universe.coverage.markets, ['TWSE', 'TPEx'])) {
    fail('candidate_universe.coverage.markets 必須依序是 TWSE、TPEx')
  }
  if (universe.coverage.full_market_exhaustiveness_claimed !== false) {
    fail('candidate_universe 不得虛稱已窮盡全市場')
  }
  nonEmptyString(universe.coverage.statement, 'candidate_universe.coverage.statement')

  if (!Array.isArray(universe.candidates) || universe.candidates.length < 2) {
    fail('candidate_universe.candidates 至少要有 2 檔，避免單一股票倒推理由')
  }
  const candidatesById = new Map()
  for (const [index, candidate] of universe.candidates.entries()) {
    const label = `candidate_universe.candidates[${index}]`
    exactKeys(candidate, [
      'stock_id',
      'name',
      'market',
      'origins',
      'event_dates',
      'supply_chain_role',
      'disposition',
      'reason',
    ], label)
    const stockId = String(candidate.stock_id ?? '')
    if (!/^\d{4,6}[A-Z]?$/u.test(stockId)) fail(`${label}.stock_id 不合法`)
    if (candidatesById.has(stockId)) fail(`candidate_universe.candidates 重複 stock_id：${stockId}`)
    nonEmptyString(candidate.name, `${label}.name`)
    if (!['TWSE', 'TPEx'].includes(candidate.market)) fail(`${label}.market 必須是 TWSE 或 TPEx`)
    if (!Array.isArray(candidate.origins) || !candidate.origins.length) fail(`${label}.origins 不得為空`)
    for (const [originIndex, origin] of candidate.origins.entries()) {
      if (!UNIVERSE_ORIGINS.has(origin)) fail(`${label}.origins[${originIndex}] 不合法：${origin}`)
    }
    if (!Array.isArray(candidate.event_dates)) fail(`${label}.event_dates 必須是 array`)
    for (const [dateIndex, dated] of candidate.event_dates.entries()) {
      const match = String(dated).match(/^(\d{4}-\d{2}-\d{2})\((Sun|Mon|Tue|Wed|Thu|Fri|Sat)\)$/u)
      if (!match) fail(`${label}.event_dates[${dateIndex}] 必須是 YYYY-MM-DD(Day)`)
      const [, date, statedWeekday] = match
      if (researchMainlineWeekday(date) !== statedWeekday) fail(`${label}.event_dates[${dateIndex}] 星期標記錯誤`)
      if (date < expectedMonday || date > expectedFriday) {
        fail(`${label}.event_dates[${dateIndex}] 必須落在 discovery window`)
      }
    }
    nonEmptyString(candidate.supply_chain_role, `${label}.supply_chain_role`)
    if (!['DEEP_DIVE', 'PEER_COMPARISON', 'SCREENED_OUT'].includes(candidate.disposition)) {
      fail(`${label}.disposition 必須是 DEEP_DIVE／PEER_COMPARISON／SCREENED_OUT`)
    }
    nonEmptyString(candidate.reason, `${label}.reason`)
    candidatesById.set(stockId, candidate)
  }
  if (!Array.isArray(universe.deep_dive_stock_ids) || !universe.deep_dive_stock_ids.length) {
    fail('candidate_universe.deep_dive_stock_ids 至少要有 1 檔')
  }
  const deepDiveIds = new Set()
  for (const [index, stockIdValue] of universe.deep_dive_stock_ids.entries()) {
    const stockId = String(stockIdValue)
    if (deepDiveIds.has(stockId)) fail('candidate_universe.deep_dive_stock_ids 不得重複')
    const candidate = candidatesById.get(stockId)
    if (!candidate || candidate.disposition !== 'DEEP_DIVE') {
      fail(`candidate_universe.deep_dive_stock_ids[${index}] 必須對應 DEEP_DIVE candidate`)
    }
    deepDiveIds.add(stockId)
  }
  if (issuance !== null) {
    if (
      episode !== issuance.episode
      || universe.selection_date !== issuance.selection_date
      || universe.evidence_as_of > issuance.evidence_as_of
      || universe.discovery_window.start_date !== researchMainlineWeekMonday(issuance.execution.entry_date)
    ) fail('candidate_universe identity/window 必須與 issuance 一致')
    for (const call of issuance.calls.filter((item) => item?.kind === 'STOCK')) {
      if (!deepDiveIds.has(String(call.stock_id))) {
        fail(`issuance STOCK ${call.stock_id} 必須存在於 candidate_universe.deep_dive_stock_ids`)
      }
    }
  }
  assertNoResearchMainlineAuthorityLeak(universe, 'candidate_universe')
  return universe
}

function validateStockCall(call, label, { entryDate, exitDate }) {
  exactKeys(call, [
    'kind',
    'stock_id',
    'name',
    'market',
    'editorial_label',
    'prior_week_return_pct',
    'price_lane',
    'supply_chain_role',
    'expectation_gap',
    'nomination_provenance',
    'fundamental_comparison',
    'next_week_catalyst',
    'peer_comparison',
    'cash_comparison',
    'chip_risk',
    'checkpoint',
    'invalidation',
  ], label)
  if (call.kind !== 'STOCK') fail(`${label}.kind 必須是 STOCK`)
  if (!/^\d{4,6}[A-Z]?$/u.test(String(call.stock_id ?? ''))) fail(`${label}.stock_id 不合法`)
  nonEmptyString(call.name, `${label}.name`)
  if (!['TWSE', 'TPEx'].includes(call.market)) fail(`${label}.market 必須是 TWSE 或 TPEx`)
  if (call.editorial_label !== 'AMBUSH') {
    fail(`${label}.editorial_label 必須是 AMBUSH；動能股只能留在研究比較，不得進埋伏股 issuance`)
  }
  const priorWeekReturnPct = finiteNumber(call.prior_week_return_pct, `${label}.prior_week_return_pct`)
  if (!['QUIET', 'REVERSAL', 'MOMENTUM'].includes(call.price_lane)) {
    fail(`${label}.price_lane 必須是 QUIET／REVERSAL／MOMENTUM`)
  }
  const expectedPriceLane = priorWeekReturnPct < -3
    ? 'REVERSAL'
    : priorWeekReturnPct > 3
      ? 'MOMENTUM'
      : 'QUIET'
  if (call.price_lane !== expectedPriceLane) {
    fail(`${label}.price_lane 與前週報酬不符：${priorWeekReturnPct}% 必須是 ${expectedPriceLane}`)
  }
  if (expectedPriceLane === 'MOMENTUM') {
    fail(`${label} 前週漲幅 >3% 已是 MOMENTUM，不得進埋伏股 issuance`)
  }
  nonEmptyString(call.supply_chain_role, `${label}.supply_chain_role`)
  nonEmptyString(call.expectation_gap, `${label}.expectation_gap`)
  validateNominationProvenance(call.nomination_provenance, `${label}.nomination_provenance`)
  exactKeys(call.fundamental_comparison, [
    'period',
    'prior_period',
    'revenue_yoy_pct',
    'gross_margin_change_pp',
    'operating_income_yoy_pct',
    'operating_margin_change_pp',
    'evidence',
  ], `${label}.fundamental_comparison`)
  const parsedPeriods = {}
  for (const field of ['period', 'prior_period']) {
    const value = nonEmptyString(call.fundamental_comparison[field], `${label}.fundamental_comparison.${field}`)
    const match = value.match(/^(\d{4})-(Q[1-4]|H[12]|FY)$/u)
    if (!match) {
      fail(`${label}.fundamental_comparison.${field} 必須是 YYYY-Qn／YYYY-Hn／YYYY-FY`)
    }
    parsedPeriods[field] = { year: Number(match[1]), span: match[2] }
  }
  if (
    parsedPeriods.period.span !== parsedPeriods.prior_period.span
    || parsedPeriods.period.year !== parsedPeriods.prior_period.year + 1
  ) {
    fail(`${label}.fundamental_comparison 必須是同期間且相差一年`)
  }
  for (const field of [
    'revenue_yoy_pct',
    'gross_margin_change_pp',
    'operating_income_yoy_pct',
    'operating_margin_change_pp',
  ]) {
    finiteNumber(call.fundamental_comparison[field], `${label}.fundamental_comparison.${field}`)
  }
  nonEmptyString(call.fundamental_comparison.evidence, `${label}.fundamental_comparison.evidence`)
  validateNextWeekCatalyst(call.next_week_catalyst, `${label}.next_week_catalyst`, entryDate, exitDate)
  validatePeerComparison(call.peer_comparison, `${label}.peer_comparison`, String(call.stock_id))
  nonEmptyString(call.cash_comparison, `${label}.cash_comparison`)
  exactKeys(call.chip_risk, ['role', 'nomination_authority', 'verdict', 'evidence'], `${label}.chip_risk`)
  if (call.chip_risk.role !== 'risk_only') fail(`${label}.chip_risk.role 必須是 risk_only`)
  if (call.chip_risk.nomination_authority !== false) {
    fail(`${label}.chip_risk.nomination_authority 必須是 false`)
  }
  if (!['PASS', 'WATCH', 'VETO'].includes(call.chip_risk.verdict)) {
    fail(`${label}.chip_risk.verdict 必須是 PASS／WATCH／VETO`)
  }
  if (call.chip_risk.verdict === 'VETO') fail(`${label} 已被 chip risk VETO，不得凍結為選股`)
  nonEmptyString(call.chip_risk.evidence, `${label}.chip_risk.evidence`)
  nonEmptyString(call.checkpoint, `${label}.checkpoint`)
  nonEmptyString(call.invalidation, `${label}.invalidation`)
  return call
}

function validateCashCall(call, label) {
  exactKeys(call, ['kind', 'reason', 'reentry_checkpoint'], label)
  if (call.kind !== 'CASH') fail(`${label}.kind 必須是 CASH`)
  nonEmptyString(call.reason, `${label}.reason`)
  nonEmptyString(call.reentry_checkpoint, `${label}.reentry_checkpoint`)
  return call
}

export function validateResearchMainlineIssuance(issuance, { policy = null, calendar = null } = {}) {
  exactKeys(issuance, [
    'contract_version',
    'strategy_id',
    'episode',
    'cohort_kind',
    'sequence',
    'status',
    'selection_date',
    'issued_at',
    'evidence_as_of',
    'policy_ref',
    'execution',
    'calls',
    'source_refs',
  ], 'issuance')
  if (![RESEARCH_MAINLINE_ISSUANCE_CONTRACT, RESEARCH_MAINLINE_ISSUANCE_CONTRACT_V2, RESEARCH_MAINLINE_ISSUANCE_CONTRACT_V3].includes(issuance.contract_version)) {
    fail('issuance.contract_version 必須是已知的 v1/v2/v3')
  }
  const firstTradingDay = issuance.contract_version !== RESEARCH_MAINLINE_ISSUANCE_CONTRACT
  const lastTradingDayExit = issuance.contract_version === RESEARCH_MAINLINE_ISSUANCE_CONTRACT_V3
  if (issuance.strategy_id !== RESEARCH_MAINLINE_STRATEGY_ID) {
    fail(`issuance.strategy_id 必須是 ${RESEARCH_MAINLINE_STRATEGY_ID}`)
  }
  const episode = normalizeResearchMainlineEpisode(issuance.episode, 'issuance.episode')
  if (!['PILOT', 'WEEKLY'].includes(issuance.cohort_kind)) {
    fail('issuance.cohort_kind 必須是 PILOT 或 WEEKLY')
  }
  if (issuance.cohort_kind === 'PILOT') {
    if (episode !== 'ep50' || issuance.sequence !== 0) fail('PILOT 只能是 ep50 sequence=0')
  } else {
    positiveInteger(issuance.sequence, 'issuance.sequence')
  }
  if (issuance.status !== 'FROZEN') fail('issuance.status 必須是 FROZEN')
  validateResearchMainlineDate(issuance.selection_date, 'issuance.selection_date')
  if (issuance.cohort_kind === 'PILOT' && issuance.selection_date !== '2026-08-30') {
    fail('EP50 PILOT selection_date 必須是 2026-08-30(Sun)')
  }
  if (issuance.cohort_kind === 'WEEKLY' && researchMainlineWeekday(issuance.selection_date) !== 'Fri') {
    fail('WEEKLY issuance.selection_date 必須是 Friday')
  }
  isoTimestamp(issuance.issued_at, 'issuance.issued_at')
  if (dateInTaipei(issuance.issued_at, 'issuance.issued_at') !== issuance.selection_date) {
    fail('issuance.issued_at 換算 Asia/Taipei 後必須與 selection_date 同日；不得在週一開盤後補凍結')
  }
  validateResearchMainlineDate(issuance.evidence_as_of, 'issuance.evidence_as_of')
  if (issuance.evidence_as_of > issuance.selection_date) {
    fail('issuance.evidence_as_of 不得晚於 selection_date')
  }
  validatePolicyRef(issuance.policy_ref, 'issuance.policy_ref')

  if (firstTradingDay) {
    exactKeys(issuance.execution, [
      'entry_date',
      'entry_timing',
      'exit_date',
      'skipped_closed_dates',
      'friday_close_entry_allowed',
    ], 'issuance.execution')
    if (issuance.cohort_kind !== 'WEEKLY') fail('v2 issuance 只適用 WEEKLY；EP50 PILOT 維持 v1')
    if (issuance.execution.entry_timing !== 'FIRST_TRADING_DAY_OPEN') {
      fail('v2 issuance.execution.entry_timing 必須是 FIRST_TRADING_DAY_OPEN')
    }
    if (issuance.execution.friday_close_entry_allowed !== false) {
      fail('issuance.execution.friday_close_entry_allowed 必須是 false')
    }
    if (calendar === null) {
      fail('v2 issuance 必須附已驗 TWSE 交易日曆（CALENDAR source_ref 的原始 bytes）；不能只驗 schema')
    }
    assertTradingCalendar(calendar, 'v2 issuance calendar')
    const expected = resolveResearchMainlineExecutionWindow({
      selectionDate: issuance.selection_date,
      entryTiming: 'FIRST_TRADING_DAY_OPEN',
      exitRule: lastTradingDayExit ? 'LAST_TWSE_TRADING_DAY_OF_WEEK_CLOSE' : 'SAME_WEEK_FRIDAY_CLOSE',
      calendar,
    })
    if (issuance.execution.entry_date !== expected.entry_date) {
      fail(`issuance.execution.entry_date 必須是選股週後第一個 TWSE 交易日：${expected.entry_date}(${researchMainlineWeekday(expected.entry_date)})`)
    }
    if (issuance.execution.exit_date !== expected.exit_date) {
      fail(`issuance.execution.exit_date 必須是已驗日曆推導的出場日：${expected.exit_date}`)
    }
    if (!isDeepStrictEqual(issuance.execution.skipped_closed_dates, expected.skipped_closed_dates)) {
      fail(`issuance.execution.skipped_closed_dates 必須 exact 等於日曆推導的休市日：${expected.skipped_closed_dates.join(',') || 'none'}`)
    }
  } else {
    exactKeys(issuance.execution, [
      'entry_date',
      'entry_timing',
      'friday_close_entry_allowed',
    ], 'issuance.execution')
    validateResearchMainlineDate(issuance.execution.entry_date, 'issuance.execution.entry_date')
    if (researchMainlineWeekday(issuance.execution.entry_date) !== 'Mon') {
      fail('issuance.execution.entry_date 必須是 Monday')
    }
    const expectedMonday = nextMondayAfter(issuance.selection_date)
    if (issuance.execution.entry_date !== expectedMonday) {
      fail(`issuance.execution.entry_date 必須是 selection_date 後第一個 Monday：${expectedMonday}`)
    }
    if (issuance.cohort_kind === 'PILOT' && issuance.execution.entry_date !== '2026-08-31') {
      fail('EP50 PILOT entry_date 必須是 2026-08-31(Mon)')
    }
    if (issuance.execution.entry_timing !== 'MONDAY_OPEN') {
      fail('issuance.execution.entry_timing 必須是 MONDAY_OPEN')
    }
    if (issuance.execution.friday_close_entry_allowed !== false) {
      fail('issuance.execution.friday_close_entry_allowed 必須是 false')
    }
  }
  if (issuance.issued_at.slice(0, 10) > issuance.execution.entry_date) {
    fail(firstTradingDay ? 'issuance.issued_at 不得晚於 entry_date' : 'issuance.issued_at 不得晚於 Monday entry_date')
  }

  if (!Array.isArray(issuance.calls) || issuance.calls.length < 1) {
    fail('issuance.calls 至少要有一筆 STOCK 或一筆 CASH')
  }
  const stockCalls = issuance.calls.filter((call) => call?.kind === 'STOCK')
  const cashCalls = issuance.calls.filter((call) => call?.kind === 'CASH')
  if (stockCalls.length > 2) fail('每週最多只能凍結 2 檔 STOCK')
  if (cashCalls.length) {
    if (cashCalls.length !== 1 || stockCalls.length || issuance.calls.length !== 1) {
      fail('CASH 必須單獨一筆，不得與 STOCK 混用')
    }
    validateCashCall(cashCalls[0], 'issuance.calls[0]')
  } else {
    const seen = new Set()
    for (const [index, call] of issuance.calls.entries()) {
      validateStockCall(call, `issuance.calls[${index}]`, {
        entryDate: issuance.execution.entry_date,
        exitDate: firstTradingDay ? issuance.execution.exit_date : researchMainlineWeekFriday(issuance.execution.entry_date),
      })
      if (seen.has(String(call.stock_id))) fail(`issuance.calls 重複 stock_id：${call.stock_id}`)
      seen.add(String(call.stock_id))
    }
  }
  validateSourceRefs(issuance.source_refs, 'issuance.source_refs', {
    requiredRoles: [
      ...(stockCalls.length
        ? ['MAINLINE', 'UNIVERSE', 'CATALYST', 'PEER', 'MARKET', 'CODEX_MEMO', 'CLAUDE_MEMO', 'MUTUAL_REVIEW']
        : ['MAINLINE', 'UNIVERSE', 'CODEX_MEMO', 'CLAUDE_MEMO', 'MUTUAL_REVIEW']),
      ...(firstTradingDay ? ['CALENDAR'] : []),
    ],
  })
  const calendarRefs = issuance.source_refs.filter((ref) => ref.role === 'CALENDAR')
  if (!firstTradingDay && calendarRefs.length) fail('v1 issuance 不得宣告 CALENDAR；週一進場不靠日曆推導')
  if (firstTradingDay) {
    if (calendarRefs.length !== 1) fail('v2 issuance.source_refs 必須精確有 1 筆 CALENDAR')
    const expectedCalendarPath = `${episode}/research-mainline-trading-calendar-${issuance.selection_date}.json`
    if (calendarRefs[0].path !== expectedCalendarPath) fail(`v2 issuance CALENDAR path 必須是 ${expectedCalendarPath}`)
    if (calendarRefs[0].sha256 !== calendar.sha256) fail('v2 issuance CALENDAR sha256 與推導用日曆 bytes 不一致')
  }
  if (issuance.source_refs.filter((ref) => ref.role === 'UNIVERSE').length !== 1) {
    fail('issuance.source_refs 必須精確有 1 筆 UNIVERSE')
  }
  const universeRef = issuance.source_refs.find((ref) => ref.role === 'UNIVERSE')
  const expectedUniversePath = `${episode}/research-mainline-candidate-universe-${issuance.selection_date}.json`
  if (universeRef.path !== expectedUniversePath) {
    fail(`issuance UNIVERSE path 必須是 ${expectedUniversePath}`)
  }

  if (policy !== null) {
    validateResearchMainlinePolicy(policy)
    if (issuance.policy_ref.version !== policy.policy_version) {
      fail('issuance.policy_ref.version 與 policy.policy_version 不一致')
    }
    if (issuance.execution.entry_timing !== policy.cadence.execution_timing) {
      fail(`issuance.execution.entry_timing=${issuance.execution.entry_timing} 與 policy ${policy.policy_version} 的 ${policy.cadence.execution_timing} 不一致`)
    }
    const expectedContract = policy.contract_version === RESEARCH_MAINLINE_POLICY_CONTRACT_V3
      ? RESEARCH_MAINLINE_ISSUANCE_CONTRACT_V3
      : policy.contract_version === RESEARCH_MAINLINE_POLICY_CONTRACT_V2
        ? RESEARCH_MAINLINE_ISSUANCE_CONTRACT_V2
        : RESEARCH_MAINLINE_ISSUANCE_CONTRACT
    if (issuance.contract_version !== expectedContract) fail('issuance.contract_version 與當版 policy 不一致')
    if (issuance.cohort_kind === 'WEEKLY') {
      if (
        episodeNumber(issuance.episode) < episodeNumber(policy.effective_from.episode)
        || issuance.selection_date < policy.effective_from.selection_date
      ) fail('policy revision 不得套用到 effective_from 之前的 WEEKLY issuance')
    }
  }
  assertNoResearchMainlineAuthorityLeak(issuance, 'issuance')
  return issuance
}

export function deriveResearchMainlineVerdict(returnPct) {
  const value = finiteNumber(returnPct, 'return_pct')
  if (value >= 20) return '大中'
  if (value > 10) return '中'
  if (value >= 5) return '平手'
  return '失準'
}

function validateSettlementWindow(value, label, { policyVersionKnown = false, lastTradingDayExit = false } = {}) {
  exactKeys(value, ['entry_date', 'exit_date', 'entry_price_basis', 'exit_price_basis'], label)
  validateResearchMainlineDate(value.entry_date, `${label}.entry_date`)
  validateResearchMainlineDate(value.exit_date, `${label}.exit_date`)
  // 精確進出日由 issuance 及其官方日曆驗證；v3 允許只有 Friday 開市時同日開收盤。
  if (!['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].includes(researchMainlineWeekday(value.entry_date))) {
    fail(`${label}.entry_date 必須是週內交易日`)
  }
  if (!['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].includes(researchMainlineWeekday(value.exit_date))) {
    fail(lastTradingDayExit ? `${label}.exit_date 必須是週內交易日` : `${label}.exit_date 必須是 Friday 或已驗日曆的最後交易日`)
  }
  if (policyVersionKnown && !lastTradingDayExit && researchMainlineWeekday(value.exit_date) !== 'Fri') {
    fail(`${label}.exit_date 必須是 Friday`)
  }
  if (value.entry_date > value.exit_date) fail(`${label}.entry_date 不得晚於 exit_date`)
  if (policyVersionKnown && !lastTradingDayExit && value.entry_date === value.exit_date) {
    fail(`${label}.entry_date 必須早於 exit_date`)
  }
  const expectedFriday = researchMainlineWeekFriday(value.entry_date)
  if (value.exit_date > expectedFriday) {
    fail(`${label}.exit_date 不得晚於 entry 同週 Friday：${expectedFriday}`)
  }
  if (value.entry_price_basis !== 'OPEN') fail(`${label}.entry_price_basis 必須是 OPEN`)
  if (value.exit_price_basis !== 'CLOSE') fail(`${label}.exit_price_basis 必須是 CLOSE`)
}

export function validateResearchMainlineSettlement(settlement, {
  issuance = null,
  priceEvidence = null,
  calendar = null,
} = {}) {
  exactKeys(settlement, [
    'contract_version',
    'strategy_id',
    'episode',
    'cohort_kind',
    'sequence',
    'settled_at',
    'issuance_ref',
    'price_evidence_ref',
    'status',
    'window',
    'results',
    'reason',
    'source_refs',
  ], 'settlement')
  if (settlement.contract_version !== RESEARCH_MAINLINE_SETTLEMENT_CONTRACT) {
    fail(`settlement.contract_version 必須是 ${RESEARCH_MAINLINE_SETTLEMENT_CONTRACT}`)
  }
  if (settlement.strategy_id !== RESEARCH_MAINLINE_STRATEGY_ID) {
    fail(`settlement.strategy_id 必須是 ${RESEARCH_MAINLINE_STRATEGY_ID}`)
  }
  normalizeResearchMainlineEpisode(settlement.episode, 'settlement.episode')
  if (!['PILOT', 'WEEKLY'].includes(settlement.cohort_kind)) fail('settlement.cohort_kind 不合法')
  if (settlement.cohort_kind === 'PILOT') {
    if (settlement.episode !== 'ep50' || settlement.sequence !== 0) fail('PILOT settlement 只能是 ep50 sequence=0')
  } else positiveInteger(settlement.sequence, 'settlement.sequence')
  isoTimestamp(settlement.settled_at, 'settlement.settled_at')
  if (!SETTLEMENT_STATUSES.includes(settlement.status)) {
    fail(`settlement.status 不合法：${settlement.status ?? '(missing)'}`)
  }
  if (!Array.isArray(settlement.results)) fail('settlement.results 必須是 array')

  const noIssuanceProcessStatus = settlement.issuance_ref === null
    && ['MISSED_ISSUANCE', 'VOID_CALENDAR', 'VOID_SOURCE'].includes(settlement.status)
  if (settlement.status === 'MISSED_ISSUANCE' && settlement.issuance_ref !== null) {
    fail('MISSED_ISSUANCE.issuance_ref 必須是 null')
  }
  if (noIssuanceProcessStatus) {
    if (settlement.price_evidence_ref !== null) fail(`${settlement.status}.price_evidence_ref 必須是 null`)
    if (settlement.window !== null) fail(`${settlement.status}.window 必須是 null`)
    if (settlement.results.length) fail(`${settlement.status}.results 必須為空`)
    nonEmptyString(settlement.reason, 'settlement.reason')
    if (issuance !== null) fail(`${settlement.status} 無 issuance 版本不得綁定 issuance；它與 CASH 完全不同`)
  } else {
    if (settlement.issuance_ref === null) fail(`${settlement.status}.issuance_ref 不得是 null`)
    validateArtifactRef(settlement.issuance_ref, 'settlement.issuance_ref')
    validateSettlementWindow(settlement.window, 'settlement.window', {
      policyVersionKnown: issuance !== null,
      lastTradingDayExit: issuance?.contract_version === RESEARCH_MAINLINE_ISSUANCE_CONTRACT_V3,
    })
    if (issuance === null) {
      // Pure schema validation is allowed; CLI/bundle validation always supplies the issuance.
    } else {
      validateResearchMainlineIssuance(issuance, { calendar })
      if (
        settlement.episode !== issuance.episode
        || settlement.cohort_kind !== issuance.cohort_kind
        || settlement.sequence !== issuance.sequence
      ) fail('settlement episode/cohort_kind/sequence 與 issuance 不一致')
      if (settlement.window.entry_date !== issuance.execution.entry_date) {
        fail('settlement.window.entry_date 與 issuance.execution.entry_date 不一致')
      }
      const expectedExit = issuance.contract_version === RESEARCH_MAINLINE_ISSUANCE_CONTRACT
        ? researchMainlineWeekFriday(issuance.execution.entry_date)
        : issuance.execution.exit_date
      if (settlement.window.exit_date !== expectedExit) fail('settlement.window.exit_date 與 issuance 的政策出場日不一致')
    }
  }

  if (settlement.status === 'CLOSED_POSITIONS') {
    const entryLabel = researchMainlineWeekday(settlement.window.entry_date) === 'Mon' ? 'Monday' : 'first-trading-day'
    if (settlement.price_evidence_ref === null) fail('CLOSED_POSITIONS.price_evidence_ref 不得是 null')
    validateArtifactRef(settlement.price_evidence_ref, 'settlement.price_evidence_ref')
    if (settlement.reason !== null) fail('CLOSED_POSITIONS.reason 必須是 null')
    if (!settlement.results.length) fail('CLOSED_POSITIONS.results 不得為空')
    const seen = new Set()
    for (const [index, result] of settlement.results.entries()) {
      const label = `settlement.results[${index}]`
      exactKeys(result, [
        'stock_id',
        'entry_price',
        'entry_price_source',
        'exit_price',
        'exit_price_source',
        'adjustment',
        'return_pct',
        'verdict',
      ], label)
      if (!/^\d{4,6}[A-Z]?$/u.test(String(result.stock_id ?? ''))) fail(`${label}.stock_id 不合法`)
      if (seen.has(String(result.stock_id))) fail(`settlement.results 重複 stock_id：${result.stock_id}`)
      seen.add(String(result.stock_id))
      if (finiteNumber(result.entry_price, `${label}.entry_price`) <= 0) fail(`${label}.entry_price 必須 > 0`)
      if (finiteNumber(result.exit_price, `${label}.exit_price`) <= 0) fail(`${label}.exit_price 必須 > 0`)
      exactKeys(result.entry_price_source, ['date', 'field'], `${label}.entry_price_source`)
      exactKeys(result.exit_price_source, ['date', 'field'], `${label}.exit_price_source`)
      if (
        result.entry_price_source.date !== settlement.window.entry_date
        || result.entry_price_source.field !== 'open'
      ) fail(`${label}.entry_price_source 必須 exact 綁定 window ${entryLabel} open`)
      if (
        result.exit_price_source.date !== settlement.window.exit_date
        || result.exit_price_source.field !== 'close'
      ) fail(`${label}.exit_price_source 必須 exact 綁定 window Friday close`)
      if (priceEvidence !== null) {
        if (
          typeof priceEvidence.resolve !== 'function'
          || !isDeepStrictEqual(priceEvidence.artifact_ref, settlement.price_evidence_ref)
        ) fail('priceEvidence 必須是 settlement.price_evidence_ref 已驗 bytes 的 resolver')
        const officialEntry = finiteNumber(
          priceEvidence.resolve({
            stock_id: String(result.stock_id),
            date: result.entry_price_source.date,
            field: result.entry_price_source.field,
          }),
          `${label}.entry_price_source official value`,
        )
        const officialExit = finiteNumber(
          priceEvidence.resolve({
            stock_id: String(result.stock_id),
            date: result.exit_price_source.date,
            field: result.exit_price_source.field,
          }),
          `${label}.exit_price_source official value`,
        )
        if (Math.abs(officialEntry - result.entry_price) > 1e-6) {
          fail(`${label}.entry_price 與已驗官方 ${entryLabel} open 不一致`)
        }
        if (Math.abs(officialExit - result.exit_price) > 1e-6) {
          fail(`${label}.exit_price 與已驗官方 Friday close 不一致`)
        }
      }
      exactKeys(result.adjustment, [
        'cash_distribution_per_entry_share',
        'exit_share_factor',
        'evidence',
      ], `${label}.adjustment`)
      const cashDistribution = finiteNumber(
        result.adjustment.cash_distribution_per_entry_share,
        `${label}.adjustment.cash_distribution_per_entry_share`,
      )
      if (cashDistribution < 0) fail(`${label}.adjustment.cash_distribution_per_entry_share 必須 >= 0`)
      const exitShareFactor = finiteNumber(
        result.adjustment.exit_share_factor,
        `${label}.adjustment.exit_share_factor`,
      )
      if (exitShareFactor <= 0) fail(`${label}.adjustment.exit_share_factor 必須 > 0`)
      nonEmptyString(result.adjustment.evidence, `${label}.adjustment.evidence`)
      const rawComputedReturn = (
        ((result.exit_price * exitShareFactor + cashDistribution) / result.entry_price) - 1
      ) * 100
      const computedReturn = Number(rawComputedReturn.toFixed(10))
      const statedReturn = finiteNumber(result.return_pct, `${label}.return_pct`)
      if (Math.abs(statedReturn - computedReturn) > 1e-6) {
        fail(`${label}.return_pct 必須由價格與 adjustment 重算：expected=${computedReturn} actual=${statedReturn}`)
      }
      const expected = deriveResearchMainlineVerdict(computedReturn)
      if (result.verdict !== expected) fail(`${label}.verdict 邊界錯誤：${result.return_pct} 應為 ${expected}`)
    }
    if (issuance !== null) {
      const expectedIds = issuance.calls.filter((call) => call.kind === 'STOCK').map((call) => String(call.stock_id)).sort()
      const actualIds = settlement.results.map((result) => String(result.stock_id)).sort()
      if (!isDeepStrictEqual(actualIds, expectedIds)) fail('CLOSED_POSITIONS.results 必須精確覆蓋 issuance STOCK roster')
    }
  } else {
    if (settlement.price_evidence_ref !== null) fail(`${settlement.status}.price_evidence_ref 必須是 null`)
    if (settlement.results.length) fail(`${settlement.status}.results 必須為空`)
    nonEmptyString(settlement.reason, 'settlement.reason')
  }
  if (settlement.status === 'CLOSED_CASH' && issuance !== null) {
    if (issuance.calls.length !== 1 || issuance.calls[0].kind !== 'CASH') {
      fail('CLOSED_CASH 只能結算一筆 CASH issuance，不得當成 MISSED 或失準')
    }
  }
  if (settlement.status === 'CLOSED_POSITIONS' && issuance !== null) {
    if (issuance.calls.some((call) => call.kind !== 'STOCK')) fail('CLOSED_POSITIONS 只能結算 STOCK issuance')
  }
  if (['VOID_CALENDAR', 'VOID_SOURCE'].includes(settlement.status) && issuance === null) {
    // Reference existence is enforced by the CLI; schema validation remains context-free.
  }
  validateSourceRefs(settlement.source_refs, 'settlement.source_refs', {
    requiredRoles: settlement.status === 'CLOSED_POSITIONS' ? ['MARKET'] : [],
  })
  if (settlement.status === 'CLOSED_POSITIONS') {
    const marketRefs = settlement.source_refs.filter((ref) => ref.role === 'MARKET')
    if (marketRefs.length !== 1 || !isDeepStrictEqual(
      { path: marketRefs[0].path, sha256: marketRefs[0].sha256 },
      settlement.price_evidence_ref,
    )) fail('CLOSED_POSITIONS MARKET source_ref 必須 exact 等於 price_evidence_ref')
  }
  assertNoResearchMainlineAuthorityLeak(settlement, 'settlement')
  return settlement
}

function validateIndexEntry(entry, index) {
  const label = `index.entries[${index}]`
  exactKeys(entry, [
    'episode',
    'cohort_kind',
    'sequence',
    'selection_date',
    'issuance_ref',
    'settlement_ref',
  ], label)
  const episode = normalizeResearchMainlineEpisode(entry.episode, `${label}.episode`)
  if (!['PILOT', 'WEEKLY'].includes(entry.cohort_kind)) fail(`${label}.cohort_kind 不合法`)
  if (entry.cohort_kind === 'PILOT') {
    if (episode !== 'ep50' || entry.sequence !== 0) fail(`${label} PILOT 只能是 ep50 sequence=0`)
  } else {
    positiveInteger(entry.sequence, `${label}.sequence`)
    if (researchMainlineWeekday(entry.selection_date) !== 'Fri') fail(`${label}.selection_date 必須是 Friday`)
  }
  validateResearchMainlineDate(entry.selection_date, `${label}.selection_date`)
  if (entry.issuance_ref !== null) {
    validateArtifactRef(entry.issuance_ref, `${label}.issuance_ref`)
    if (!entry.issuance_ref.path.startsWith(`${episode}/`)) {
      fail(`${label}.issuance_ref.path 必須位於 ${episode}/`)
    }
  }
  if (entry.settlement_ref !== null) validateArtifactRef(entry.settlement_ref, `${label}.settlement_ref`)
  if (entry.issuance_ref === null && entry.settlement_ref === null) {
    fail(`${label} issuance_ref 與 settlement_ref 不得同時為 null`)
  }
  return entry
}

export function validateResearchMainlineIndex(index) {
  exactKeys(index, [
    'contract_version',
    'strategy_id',
    'active_policy_ref',
    'entries',
    'reviews',
  ], 'index')
  if (index.contract_version !== RESEARCH_MAINLINE_INDEX_CONTRACT) {
    fail(`index.contract_version 必須是 ${RESEARCH_MAINLINE_INDEX_CONTRACT}`)
  }
  if (index.strategy_id !== RESEARCH_MAINLINE_STRATEGY_ID) {
    fail(`index.strategy_id 必須是 ${RESEARCH_MAINLINE_STRATEGY_ID}`)
  }
  validatePolicyRef(index.active_policy_ref, 'index.active_policy_ref')
  if (!Array.isArray(index.entries)) fail('index.entries 必須是 array')
  if (!Array.isArray(index.reviews)) fail('index.reviews 必須是 array')
  const episodes = new Set()
  const weeklySequences = []
  let pilotCount = 0
  for (const [position, entry] of index.entries.entries()) {
    validateIndexEntry(entry, position)
    if (episodes.has(entry.episode)) fail(`index.entries 重複 episode：${entry.episode}`)
    episodes.add(entry.episode)
    if (entry.cohort_kind === 'PILOT') pilotCount += 1
    else weeklySequences.push(entry.sequence)
  }
  if (pilotCount > 1) fail('index.entries 最多只能有一筆 ep50 PILOT')
  const sortedSequences = [...weeklySequences].sort((a, b) => a - b)
  if (!isDeepStrictEqual(weeklySequences, sortedSequences)) fail('WEEKLY entries 必須依 sequence 遞增排列')
  for (let i = 0; i < sortedSequences.length; i += 1) {
    if (sortedSequences[i] !== i + 1) fail('WEEKLY sequence 必須從 1 開始且不得跳號')
  }
  const reviewRanges = new Set()
  for (const [position, review] of index.reviews.entries()) {
    const label = `index.reviews[${position}]`
    exactKeys(review, ['start_sequence', 'end_sequence', 'review_ref'], label)
    positiveInteger(review.start_sequence, `${label}.start_sequence`)
    positiveInteger(review.end_sequence, `${label}.end_sequence`)
    if (review.end_sequence - review.start_sequence !== 3) fail(`${label} 必須剛好涵蓋 4 個 sequence`)
    validateArtifactRef(review.review_ref, `${label}.review_ref`)
    const range = `${review.start_sequence}-${review.end_sequence}`
    if (reviewRanges.has(range)) fail(`index.reviews 重複 range：${range}`)
    reviewRanges.add(range)
  }
  assertNoResearchMainlineAuthorityLeak(index, 'index')
  return index
}

export function validateResearchMainlineSignoff(signoff, { review = null } = {}) {
  exactKeys(signoff, [
    'contract_version',
    'strategy_id',
    'range',
    'reviewers',
  ], 'signoff')
  if (signoff.contract_version !== RESEARCH_MAINLINE_SIGNOFF_CONTRACT) {
    fail(`signoff.contract_version 必須是 ${RESEARCH_MAINLINE_SIGNOFF_CONTRACT}`)
  }
  if (signoff.strategy_id !== RESEARCH_MAINLINE_STRATEGY_ID) {
    fail(`signoff.strategy_id 必須是 ${RESEARCH_MAINLINE_STRATEGY_ID}`)
  }
  exactKeys(signoff.range, ['start_sequence', 'end_sequence'], 'signoff.range')
  positiveInteger(signoff.range.start_sequence, 'signoff.range.start_sequence')
  positiveInteger(signoff.range.end_sequence, 'signoff.range.end_sequence')
  if (signoff.range.end_sequence - signoff.range.start_sequence !== 3) {
    fail('signoff.range 必須剛好涵蓋 4 個 sequence')
  }
  exactKeys(signoff.reviewers, ['codex', 'claude'], 'signoff.reviewers')
  for (const reviewerName of ['codex', 'claude']) {
    const reviewer = signoff.reviewers[reviewerName]
    const label = `signoff.reviewers.${reviewerName}`
    exactKeys(reviewer, [
      'correctness',
      'regression_safety',
      'coverage',
      'decision',
      'statement',
    ], label)
    for (const dimension of ['correctness', 'regression_safety', 'coverage']) {
      if (reviewer[dimension] !== 10) fail(`${label} 三維分數都必須精確為 10`)
    }
    if (reviewer.decision !== 'LGTM') fail(`${label}.decision 必須是 LGTM`)
    nonEmptyString(reviewer.statement, `${label}.statement`)
  }
  if (review !== null && !isDeepStrictEqual(signoff.range, {
    start_sequence: review.range.start_sequence,
    end_sequence: review.range.end_sequence,
  })) fail('signoff.range 必須與 review.range 一致')
  assertNoResearchMainlineAuthorityLeak(signoff, 'signoff')
  return signoff
}

export function validateResearchMainlineReview(review, {
  entries = [],
  settlementsByPath = new Map(),
  priceEvidenceBySettlementPath = null,
  issuancesByPath = new Map(),
  policiesByPath = new Map(),
  calendarsByIssuancePath = new Map(),
} = {}) {
  exactKeys(review, [
    'contract_version',
    'strategy_id',
    'reviewed_at',
    'range',
    'policy_ref',
    'settlement_refs',
    'review_evidence_refs',
    'metrics',
    'decision',
  ], 'review')
  if (review.contract_version !== RESEARCH_MAINLINE_REVIEW_CONTRACT) {
    fail(`review.contract_version 必須是 ${RESEARCH_MAINLINE_REVIEW_CONTRACT}`)
  }
  if (review.strategy_id !== RESEARCH_MAINLINE_STRATEGY_ID) {
    fail(`review.strategy_id 必須是 ${RESEARCH_MAINLINE_STRATEGY_ID}`)
  }
  isoTimestamp(review.reviewed_at, 'review.reviewed_at')
  exactKeys(review.range, ['start_sequence', 'end_sequence', 'settled_weekly_count'], 'review.range')
  positiveInteger(review.range.start_sequence, 'review.range.start_sequence')
  positiveInteger(review.range.end_sequence, 'review.range.end_sequence')
  if (
    review.range.end_sequence - review.range.start_sequence !== 3
    || review.range.settled_weekly_count !== 4
  ) fail('review.range 必須是 4 個連續且 terminal-settled 的 WEEKLY sequence')
  if (!Array.isArray(review.settlement_refs) || review.settlement_refs.length !== 4) {
    fail('review.settlement_refs 必須精確列出 4 筆 settlement')
  }
  review.settlement_refs.forEach((ref, index) => validateArtifactRef(ref, `review.settlement_refs[${index}]`))
  validatePolicyRef(review.policy_ref, 'review.policy_ref')
  exactKeys(review.review_evidence_refs, [
    'codex_memo',
    'claude_memo',
    'mutual_review',
    'signoff',
  ], 'review.review_evidence_refs')
  const evidencePaths = new Map()
  const evidenceHashes = new Map()
  for (const key of ['codex_memo', 'claude_memo', 'mutual_review', 'signoff']) {
    const ref = review.review_evidence_refs[key]
    validateArtifactRef(ref, `review.review_evidence_refs.${key}`)
    if (!REVIEW_EVIDENCE_PATH_PATTERNS[key].test(ref.path)) {
      fail(`review.review_evidence_refs.${key}.path 不是 role-specific canonical path`)
    }
    if (evidencePaths.has(ref.path)) {
      fail(`review.review_evidence_refs.${key} 不得與 ${evidencePaths.get(ref.path)} 共用同一路徑`)
    }
    if (evidenceHashes.has(ref.sha256)) {
      fail(`review.review_evidence_refs.${key} 不得與 ${evidenceHashes.get(ref.sha256)} 共用同一 SHA`)
    }
    evidencePaths.set(ref.path, key)
    evidenceHashes.set(ref.sha256, key)
  }

  exactKeys(review.metrics, [
    'cohorts_closed_positions',
    'cohorts_closed_cash',
    'cohorts_missed_issuance',
    'cohorts_void_calendar',
    'cohorts_void_source',
    'stock_calls',
    'large_hits',
    'hits',
    'ties',
    'misses',
    'win_rate_pct',
    'win_rate_basis',
    'summary',
  ], 'review.metrics')
  for (const field of [
    'cohorts_closed_positions',
    'cohorts_closed_cash',
    'cohorts_missed_issuance',
    'cohorts_void_calendar',
    'cohorts_void_source',
    'stock_calls',
    'large_hits',
    'hits',
    'ties',
    'misses',
  ]) nonNegativeInteger(review.metrics[field], `review.metrics.${field}`)
  if (
    review.metrics.cohorts_closed_positions
    + review.metrics.cohorts_closed_cash
    + review.metrics.cohorts_missed_issuance
    + review.metrics.cohorts_void_calendar
    + review.metrics.cohorts_void_source
    !== 4
  ) {
    fail('review.metrics 五種 terminal status 必須分開列，合計為 4 cohort')
  }
  if (
    review.metrics.large_hits
    + review.metrics.hits
    + review.metrics.ties
    + review.metrics.misses
    !== review.metrics.stock_calls
  ) fail('review.metrics 四種 verdict 合計必須等於 stock_calls')
  const expectedWinRate = review.metrics.stock_calls === 0
    ? null
    : Number((((review.metrics.large_hits + review.metrics.hits) / review.metrics.stock_calls) * 100).toFixed(1))
  if (review.metrics.win_rate_pct !== expectedWinRate) {
    fail(`review.metrics.win_rate_pct 必須是 (large_hits + hits) / all stock_calls：${expectedWinRate}`)
  }
  if (review.metrics.win_rate_basis !== 'all_stock_calls_in_denominator_including_ties') {
    fail('review.metrics.win_rate_basis 必須明載 ties 留在所有股票 call 分母')
  }
  nonEmptyString(review.metrics.summary, 'review.metrics.summary')

  exactKeys(review.decision, [
    'action',
    'rationale',
    'next_policy_ref',
    'effective_from',
    'retroactive',
  ], 'review.decision')
  if (!['KEEP', 'REVISE'].includes(review.decision.action)) fail('review.decision.action 必須是 KEEP 或 REVISE')
  nonEmptyString(review.decision.rationale, 'review.decision.rationale')
  if (review.decision.retroactive !== false) fail('review.decision.retroactive 必須是 false')
  if (review.decision.action === 'KEEP') {
    if (review.decision.next_policy_ref !== null || review.decision.effective_from !== null) {
      fail('KEEP decision 不得附 next_policy_ref/effective_from')
    }
  } else {
    validatePolicyRef(review.decision.next_policy_ref, 'review.decision.next_policy_ref')
    validateEffectiveFrom(review.decision.effective_from, 'review.decision.effective_from')
  }

  if (entries.length) {
    const reviewedEntries = entries.filter((entry) => (
      entry.cohort_kind === 'WEEKLY'
      && entry.sequence >= review.range.start_sequence
      && entry.sequence <= review.range.end_sequence
    ))
    if (reviewedEntries.length !== 4) fail('review.range 在 index 找不到精確 4 筆 WEEKLY entry')
    const expectedRefs = reviewedEntries.map((entry) => entry.settlement_ref)
    if (expectedRefs.some((ref) => ref === null)) fail('review.range 內每筆 WEEKLY entry 都必須已 settlement')
    if (!isDeepStrictEqual(review.settlement_refs, expectedRefs)) {
      fail('review.settlement_refs 必須依 sequence 精確對應 index settlement_ref')
    }
    const statuses = []
    const issuedPolicyRefs = []
    const verdictCounts = { '大中': 0, '中': 0, '平手': 0, '失準': 0 }
    let stockCalls = 0
    let latestSettlementAt = null
    for (const entry of reviewedEntries) {
      const settlement = settlementsByPath.get(entry.settlement_ref.path)
      if (!settlement) fail(`review 缺 settlement artifact：${entry.settlement_ref.path}`)
      const issuance = entry.issuance_ref ? issuancesByPath.get(entry.issuance_ref.path) ?? null : null
      const priceEvidence = priceEvidenceBySettlementPath === null
        ? null
        : priceEvidenceBySettlementPath.get(entry.settlement_ref.path) ?? null
      if (priceEvidenceBySettlementPath !== null
          && settlement.status === 'CLOSED_POSITIONS'
          && priceEvidence === null) {
        fail(`review 缺已驗官方價格 resolver：${entry.settlement_ref.path}`)
      }
      validateResearchMainlineSettlement(settlement, {
        issuance,
        priceEvidence,
        calendar: entry.issuance_ref ? calendarsByIssuancePath.get(entry.issuance_ref.path) ?? null : null,
      })
      if (issuance !== null) issuedPolicyRefs.push(issuance.policy_ref)
      statuses.push(settlement.status)
      if (latestSettlementAt === null || Date.parse(settlement.settled_at) > Date.parse(latestSettlementAt)) {
        latestSettlementAt = settlement.settled_at
      }
      for (const result of settlement.results) {
        stockCalls += 1
        verdictCounts[result.verdict] += 1
      }
    }
    const expectedMetrics = {
      cohorts_closed_positions: statuses.filter((status) => status === 'CLOSED_POSITIONS').length,
      cohorts_closed_cash: statuses.filter((status) => status === 'CLOSED_CASH').length,
      cohorts_missed_issuance: statuses.filter((status) => status === 'MISSED_ISSUANCE').length,
      cohorts_void_calendar: statuses.filter((status) => status === 'VOID_CALENDAR').length,
      cohorts_void_source: statuses.filter((status) => status === 'VOID_SOURCE').length,
      stock_calls: stockCalls,
      large_hits: verdictCounts['大中'],
      hits: verdictCounts['中'],
      ties: verdictCounts['平手'],
      misses: verdictCounts['失準'],
      win_rate_pct: stockCalls === 0
        ? null
        : Number((((verdictCounts['大中'] + verdictCounts['中']) / stockCalls) * 100).toFixed(1)),
      win_rate_basis: 'all_stock_calls_in_denominator_including_ties',
    }
    for (const [key, expected] of Object.entries(expectedMetrics)) {
      if (review.metrics[key] !== expected) fail(`review.metrics.${key} 應為 ${expected}`)
    }
    // 同一區塊可能跨過只改進場時點的 AMENDMENT；它必須沿 AMENDMENT 鏈回到被檢討的同一 base bytes。
    const reachesReviewedPolicy = (ref) => {
      const seen = new Set()
      let current = ref
      while (current) {
        if (isDeepStrictEqual(current, review.policy_ref)) return true
        if (seen.has(current.path)) return false
        seen.add(current.path)
        const policy = policiesByPath.get(current.path)
        if (policy?.revision?.kind !== 'AMENDMENT' || policy.policy_version !== current.version) return false
        current = policy.revision.parent_policy_ref
      }
      return false
    }
    if (issuedPolicyRefs.some((ref) => !reachesReviewedPolicy(ref))) {
      fail('review.policy_ref 必須精確綁住 reviewed cohort 使用的同一 policy bytes/version（僅允許經 AMENDMENT 鏈回到同一 base）')
    }
    if (latestSettlementAt !== null && Date.parse(review.reviewed_at) <= Date.parse(latestSettlementAt)) {
      fail('review.reviewed_at 必須晚於 reviewed range 最後一筆 settlement')
    }
    if (review.decision.action === 'REVISE') {
      const lastEntry = reviewedEntries.at(-1)
      const lastIssuedEntry = [...reviewedEntries].reverse().find((entry) => entry.issuance_ref !== null)
      const lastIssuance = lastIssuedEntry
        ? issuancesByPath.get(lastIssuedEntry.issuance_ref.path)
        : null
      if (!lastIssuance) fail('REVISE review 缺最後一筆 issuance，無法證明 prospective-only')
      if (
        episodeNumber(review.decision.effective_from.episode) <= episodeNumber(lastEntry.episode)
        || review.decision.effective_from.selection_date <= lastEntry.selection_date
      ) fail('policy revision 只能從 review 結束後的未來 episode/date 生效')
      const nextPolicy = policiesByPath.get(review.decision.next_policy_ref.path)
      if (nextPolicy) {
        validateResearchMainlinePolicy(nextPolicy)
        if (!isDeepStrictEqual(nextPolicy.effective_from, review.decision.effective_from)) {
          fail('next policy effective_from 與 review decision 不一致')
        }
        if (!isDeepStrictEqual(nextPolicy.revision.reviewed_range, {
          start_sequence: review.range.start_sequence,
          end_sequence: review.range.end_sequence,
        })) fail('next policy revision.reviewed_range 與 review.range 不一致')
        if (
          nextPolicy.revision.kind !== 'REVISION'
          || nextPolicy.revision.parent_policy_ref.version !== lastIssuance.policy_ref.version
        ) fail('next policy 必須以前一 policy 為 parent，禁止回寫舊 cohort')
      }
    }
  }
  assertNoResearchMainlineAuthorityLeak(review, 'review')
  return review
}

export function enforceResearchMainlineFourWeekReview({
  index,
  issuancesByPath = new Map(),
  settlementsByPath = new Map(),
  reviewsByPath = new Map(),
  policiesByPath = new Map(),
  calendarsByIssuancePath = new Map(),
}) {
  validateResearchMainlineIndex(index)
  const weekly = index.entries.filter((entry) => entry.cohort_kind === 'WEEKLY')
  const reviewRows = new Map(index.reviews.map((row) => [`${row.start_sequence}-${row.end_sequence}`, row]))
  const completedGroups = []
  for (let start = 1; start <= weekly.length; start += 4) {
    const end = start + 3
    const group = weekly.filter((entry) => entry.sequence >= start && entry.sequence <= end)
    if (group.length < 4) continue
    // A fifth MISSED/VOID is still a fifth cohort.  Skipping null issuance
    // here let an indefinitely broken production line evade every review.
    const nextEntry = weekly.find((entry) => entry.sequence > end)
    if (!nextEntry) continue
    const settlements = group.map((entry) => (
      entry.settlement_ref ? settlementsByPath.get(entry.settlement_ref.path) : null
    ))
    if (settlements.some((settlement) => settlement === null || settlement === undefined)) {
      fail(`WEEKLY sequence ${start}-${end} 尚未全數 terminal-settled；不得進行第 ${nextEntry.sequence} 次 freeze`)
    }
    for (const settlement of settlements) {
      if (!SETTLEMENT_STATUSES.includes(settlement.status)) {
        fail(`WEEKLY sequence ${start}-${end} 含非 terminal settlement status`)
      }
    }
    completedGroups.push([...group])
    const registryRow = reviewRows.get(`${start}-${end}`)
    if (!registryRow) {
      fail(`WEEKLY sequence ${start}-${end} 已連續 CLOSED；第 ${end + 1} 次 freeze 前缺四週 review`)
    }
    const review = reviewsByPath.get(registryRow.review_ref.path)
    if (!review) fail(`index review_ref 找不到 artifact：${registryRow.review_ref.path}`)
    validateResearchMainlineReview(review, {
      entries: index.entries,
      settlementsByPath,
      issuancesByPath,
      policiesByPath,
      calendarsByIssuancePath,
    })
    if (review.range.start_sequence !== start || review.range.end_sequence !== end) {
      fail(`review artifact range 與 index ${start}-${end} 不一致`)
    }
    if (nextEntry.issuance_ref !== null) {
      const nextIssuance = issuancesByPath.get(nextEntry.issuance_ref.path)
      if (!nextIssuance) fail(`第 ${nextEntry.sequence} 次 freeze 缺 issuance artifact`)
      if (Date.parse(review.reviewed_at) >= Date.parse(nextIssuance.issued_at)) {
        fail(`四週 review 必須在第 ${nextEntry.sequence} 次 freeze 之前完成`)
      }
    } else if (!settlementsByPath.has(nextEntry.settlement_ref.path)) {
      fail(`第 ${nextEntry.sequence} 次 process terminal 缺 settlement artifact`)
    }
  }
  return { completed_groups: completedGroups.map((group) => [group[0].sequence, group.at(-1).sequence]) }
}
