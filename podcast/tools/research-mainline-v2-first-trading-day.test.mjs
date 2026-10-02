// research-mainline v2：選股週後第一個 TWSE 交易日開盤（2026-09-25 選項裁決，EP58 起向後生效）。
// 進場日必須由 issuance 自己釘住的官方休市表 bytes 推導；v1 週一契約與已凍結 cohort 不變。
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import {
  CANONICAL_RESEARCH_MAINLINE_INDEX,
  CANONICAL_RESEARCH_MAINLINE_POLICY,
  RESEARCH_MAINLINE_INDEX_CONTRACT,
  RESEARCH_MAINLINE_ISSUANCE_CONTRACT,
  RESEARCH_MAINLINE_ISSUANCE_CONTRACT_V2,
  RESEARCH_MAINLINE_REVIEW_CONTRACT,
  RESEARCH_MAINLINE_SETTLEMENT_CONTRACT,
  RESEARCH_MAINLINE_STRATEGY_ID,
  RESEARCH_MAINLINE_UNIVERSE_CONTRACT,
  isResearchMainlineTradingDay,
  parseResearchMainlineTradingCalendar,
  resolveResearchMainlineExecutionWindow,
  validateResearchMainlineAmendmentAuthority,
  validateResearchMainlineCandidateUniverse,
  validateResearchMainlineIssuance,
  validateResearchMainlinePolicy,
  validateResearchMainlineReview,
  validateResearchMainlineSettlement,
} from './lib/research-mainline-strategy.mjs'
import { researchMainlineSettlementProfileProblems } from './lib/research-mainline-settlement-profile.mjs'
import { main as checkMain } from './check-research-mainline-strategy.mjs'
import { loadResearchMainlinePolicyLineage } from './lib/research-mainline-lineage.mjs'
import { recordMissedIssuance } from './record-research-mainline-missed.mjs'
import { RAW_MANIFEST_PATH, deriveResearchMainlineRawManifest } from './lib/research-mainline-raw-manifest.mjs'

const TOOLS_DIR = dirname(fileURLToPath(import.meta.url))
const PODCAST_DIR = resolve(TOOLS_DIR, '..')
const V1_REL = CANONICAL_RESEARCH_MAINLINE_POLICY
const V2_REL = 'data/strategy-evaluation/research-mainline-shadow-policy-v2.json'
const AUTHORITY_REL = 'data/strategy-evaluation/research-mainline-shadow-v2-amendment-authority-2026-09-25.json'
const CALENDAR_FIXTURE = join(TOOLS_DIR, 'fixtures/research-mainline/twse-holiday-schedule-2026.json')
// 2026-09-25 20:05 CST 重抓 openapi.twse.com.tw/v1/holidaySchedule/holidaySchedule 的原始 bytes；
// 與 ep58/下週族群風向/twse-holiday-schedule.json 相同。TPEx 證櫃交字第11503027221號另證 9/25、9/28 休市。
const OFFICIAL_CALENDAR_SHA256 = '7644c1a8af784c09f54670fd7413f536b13eb76c54d658058e8873d1aee32117'
const V1_SHA256 = '43f188b3947675874fe4c286285675228f42fa2b7d345efe8eebd2e0530b5307'

const H = (raw) => createHash('sha256').update(raw).digest('hex')
const clone = (value) => JSON.parse(JSON.stringify(value))
const jsonBytes = (value) => `${JSON.stringify(value, null, 2)}\n`
const calendarRaw = () => readFileSync(CALENDAR_FIXTURE)
const calendar = () => parseResearchMainlineTradingCalendar(calendarRaw())
const v1Raw = () => readFileSync(join(PODCAST_DIR, V1_REL))
const v2Raw = () => readFileSync(join(PODCAST_DIR, V2_REL))
const authorityRaw = () => readFileSync(join(PODCAST_DIR, AUTHORITY_REL))
const v1Ref = () => ({ path: V1_REL, version: 'research-mainline-shadow-v1', sha256: H(v1Raw()) })
const v2Ref = (raw = v2Raw()) => ({ path: V2_REL, version: 'research-mainline-shadow-v2', sha256: H(raw) })

function writeRaw(root, rel, raw) {
  mkdirSync(dirname(join(root, rel)), { recursive: true })
  writeFileSync(join(root, rel), raw)
  return H(raw)
}

function writeJson(root, rel, value) {
  return writeRaw(root, rel, jsonBytes(value))
}

function universe({ episode, selectionDate, eventDate, evidenceAsOf = selectionDate }) {
  const monday = resolveResearchMainlineExecutionWindow({ selectionDate, entryTiming: 'MONDAY_OPEN' }).entry_date
  const friday = resolveResearchMainlineExecutionWindow({ selectionDate, entryTiming: 'MONDAY_OPEN' }).exit_date
  return {
    contract_version: RESEARCH_MAINLINE_UNIVERSE_CONTRACT,
    strategy_id: RESEARCH_MAINLINE_STRATEGY_ID,
    episode,
    selection_date: selectionDate,
    evidence_as_of: evidenceAsOf,
    discovery_window: { start_date: monday, end_date: friday },
    coverage: {
      channels: ['MOPS_WINDOW', 'SUPPLY_CHAIN_PEERS'],
      markets: ['TWSE', 'TPEx'],
      full_market_exhaustiveness_claimed: false,
      statement: '測試用：掃下週 MOPS 場次再沿供應鏈補同層 peer，不虛稱窮盡全市場。',
    },
    candidates: [
      {
        stock_id: '3189',
        name: '測試甲',
        market: 'TPEx',
        origins: ['MOPS_WINDOW'],
        event_dates: [eventDate],
        supply_chain_role: '測試介面',
        disposition: 'DEEP_DIVE',
        reason: '窗口落在觀察週內，進入完整研究。',
      },
      {
        stock_id: '3037',
        name: '測試乙',
        market: 'TWSE',
        origins: ['SUPPLY_CHAIN_PEER'],
        event_dates: [],
        supply_chain_role: '同層比較',
        disposition: 'PEER_COMPARISON',
        reason: '最直覺同層比較。',
      },
    ],
    deep_dive_stock_ids: ['3189'],
  }
}

function stockCall(catalyst) {
  return {
    kind: 'STOCK',
    stock_id: '3189',
    name: '測試甲',
    market: 'TPEx',
    editorial_label: 'AMBUSH',
    prior_week_return_pct: 1.2,
    price_lane: 'QUIET',
    supply_chain_role: '需求先轉強、財報尚未完整反映的一層',
    expectation_gap: '市場仍用舊週期定價',
    nomination_provenance: {
      source: 'RESEARCH_MAINLINE',
      basis: ['supply_chain_role', 'expectation_gap', 'fundamental_comparison', 'next_week_catalyst', 'peer_comparison'],
      chips_nomination_authority: false,
      legacy_strategy_nomination_authority: false,
    },
    fundamental_comparison: {
      period: '2026-H1',
      prior_period: '2025-H1',
      revenue_yoy_pct: 10,
      gross_margin_change_pp: 1,
      operating_income_yoy_pct: 12,
      operating_margin_change_pp: 0.5,
      evidence: '官方同期比較',
    },
    next_week_catalyst: catalyst,
    peer_comparison: [{ stock_id: '3037', name: '測試乙', why_candidate_is_better: '基期較低且催化更近' }],
    cash_comparison: '可驗催化讓一席比全數現金更有資訊量',
    chip_risk: { role: 'risk_only', nomination_authority: false, verdict: 'PASS', evidence: '只看風險' },
    checkpoint: '營收或量價至少一項確認',
    invalidation: '催化未出現就撤回',
  }
}

const CASH = { kind: 'CASH', reason: '沒有個股同時通過主線與催化', reentry_checkpoint: '等候下週公開證據' }

function reviewRefs(episode, selectionDate) {
  return [
    { role: 'MAINLINE', path: `${episode}/research-mainline-thesis-${selectionDate}.md` },
    { role: 'UNIVERSE', path: `${episode}/research-mainline-candidate-universe-${selectionDate}.json` },
    { role: 'CODEX_MEMO', path: `${episode}/research-mainline-codex-${selectionDate}.md` },
    { role: 'CLAUDE_MEMO', path: `${episode}/research-mainline-claude-${selectionDate}.md` },
    { role: 'MUTUAL_REVIEW', path: `${episode}/research-mainline-mutual-review-${selectionDate}.md` },
  ]
}

function v2Issuance({
  episode = 'ep58',
  sequence = 4,
  selectionDate = '2026-09-25',
  issuedAt = '2026-09-25T21:00:00+08:00',
  execution = { entry_date: '2026-09-29', exit_date: '2026-10-02', skipped_closed_dates: ['2026-09-28'] },
  calls = [CASH],
  policyRef = null,
  calendarSha = OFFICIAL_CALENDAR_SHA256,
} = {}) {
  const refs = reviewRefs(episode, selectionDate).map((ref) => ({ ...ref, sha256: H(ref.path) }))
  if (calls.some((call) => call.kind === 'STOCK')) {
    for (const role of ['CATALYST', 'PEER', 'MARKET']) refs.push({ role, path: `${episode}/evidence-${role.toLowerCase()}.json`, sha256: H(role) })
  }
  refs.push({ role: 'CALENDAR', path: `${episode}/research-mainline-trading-calendar-${selectionDate}.json`, sha256: calendarSha })
  return {
    contract_version: RESEARCH_MAINLINE_ISSUANCE_CONTRACT_V2,
    strategy_id: RESEARCH_MAINLINE_STRATEGY_ID,
    episode,
    cohort_kind: 'WEEKLY',
    sequence,
    status: 'FROZEN',
    selection_date: selectionDate,
    issued_at: issuedAt,
    evidence_as_of: '2026-09-24',
    policy_ref: policyRef ?? v2Ref(),
    execution: { entry_timing: 'FIRST_TRADING_DAY_OPEN', friday_close_entry_allowed: false, ...execution },
    calls,
    source_refs: refs,
  }
}

test('官方休市表：bytes 與 2026-09-25 重抓相同；9/28 教師節休市、9/29 交易；休市表的「市場無交易」列也算休市', () => {
  assert.equal(H(calendarRaw()), OFFICIAL_CALENDAR_SHA256)
  const cal = calendar()
  assert.equal(cal.year, 2026)
  assert.equal(isResearchMainlineTradingDay(cal, '2026-09-25'), false)
  assert.equal(isResearchMainlineTradingDay(cal, '2026-09-28'), false)
  assert.equal(isResearchMainlineTradingDay(cal, '2026-09-29'), true)
  assert.equal(isResearchMainlineTradingDay(cal, '2026-10-09'), false)
  // Name=「市場無交易，僅辦理結算交割作業」、Description 空白；只看 Description 的 regex 會把它當交易日。
  assert.equal(isResearchMainlineTradingDay(cal, '2026-02-12'), false)
  assert.equal(isResearchMainlineTradingDay(cal, '2026-01-02'), true)
  assert.equal(isResearchMainlineTradingDay(cal, '2026-09-26'), false)
  assert.throws(() => isResearchMainlineTradingDay(cal, '2027-01-04'), /不得外推/u)
})

test('休市表 fail closed：星期欄錯、無法判定的列、手捏日曆物件都拒絕', () => {
  const rows = JSON.parse(calendarRaw())
  const wrongWeekday = clone(rows)
  wrongWeekday.find((row) => row.Date === '1150928').Weekday = '二'
  assert.throws(() => parseResearchMainlineTradingCalendar(JSON.stringify(wrongWeekday)), /Weekday=二 與日期不符/u)
  const unknown = clone(rows)
  unknown.push({ Name: '特別作業日', Date: '1151111', Weekday: '三', Description: '另行公告' })
  assert.throws(() => parseResearchMainlineTradingCalendar(JSON.stringify(unknown)), /無法判定交易或休市/u)
  const forged = { market: 'TWSE', sha256: OFFICIAL_CALENDAR_SHA256, year: 2026, closed_dates: [], trading_exception_dates: [] }
  assert.throws(() => isResearchMainlineTradingDay(forged, '2026-09-28'), /由原始 bytes 產生/u)
  assert.throws(
    () => resolveResearchMainlineExecutionWindow({ selectionDate: '2026-09-25', entryTiming: 'FIRST_TRADING_DAY_OPEN', calendar: forged }),
    /由原始 bytes 產生/u,
  )
})

test('進場窗：9/28 休市 → 9/29 入場；普通週 → 週一；週五休市或週一到週四全休 → BLOCK', () => {
  const cal = calendar()
  assert.deepEqual(
    resolveResearchMainlineExecutionWindow({ selectionDate: '2026-09-25', entryTiming: 'FIRST_TRADING_DAY_OPEN', calendar: cal }),
    { entry_date: '2026-09-29', exit_date: '2026-10-02', skipped_closed_dates: ['2026-09-28'] },
  )
  // 普通週：10/19–10/23 沒有休市，首個交易日就是週一。
  assert.deepEqual(
    resolveResearchMainlineExecutionWindow({ selectionDate: '2026-10-16', entryTiming: 'FIRST_TRADING_DAY_OPEN', calendar: cal }),
    { entry_date: '2026-10-19', exit_date: '2026-10-23', skipped_closed_dates: [] },
  )
  // 另一個真實週一休市：10/26 光復節補假 → 10/27 入場。
  assert.deepEqual(
    resolveResearchMainlineExecutionWindow({ selectionDate: '2026-10-23', entryTiming: 'FIRST_TRADING_DAY_OPEN', calendar: cal }),
    { entry_date: '2026-10-27', exit_date: '2026-10-30', skipped_closed_dates: ['2026-10-26'] },
  )
  // 出場週五休市：v2 沒有規則，不自行改成週四（9/25 中秋、10/9 國慶補假兩個真實案例）。
  for (const [selectionDate, friday] of [['2026-09-18', '2026-09-25'], ['2026-10-02', '2026-10-09']]) {
    assert.throws(
      () => resolveResearchMainlineExecutionWindow({ selectionDate, entryTiming: 'FIRST_TRADING_DAY_OPEN', calendar: cal }),
      new RegExp(`${friday}\\(Fri\\) TWSE 休市.*BLOCK`, 'u'),
    )
  }
  assert.throws(
    () => resolveResearchMainlineExecutionWindow({ selectionDate: '2026-02-13', entryTiming: 'FIRST_TRADING_DAY_OPEN', calendar: cal }),
    /2026-02-16\(Mon\)–2026-02-19\(Thu\) 全部休市/u,
  )
  // v1 不讀日曆，仍是下一個週一。
  assert.deepEqual(
    resolveResearchMainlineExecutionWindow({ selectionDate: '2026-09-25', entryTiming: 'MONDAY_OPEN' }),
    { entry_date: '2026-09-28', exit_date: '2026-10-02', skipped_closed_dates: [] },
  )
})

test('policy：v2 實檔通過、parent 釘住原 v1 bytes；v1 實檔 bytes 不變仍通過；v2 不得沿用 MONDAY_OPEN', () => {
  assert.equal(H(v1Raw()), V1_SHA256)
  const v1 = validateResearchMainlinePolicy(JSON.parse(v1Raw()))
  assert.equal(v1.cadence.execution_timing, 'MONDAY_OPEN')
  const v2 = validateResearchMainlinePolicy(JSON.parse(v2Raw()))
  assert.equal(v2.cadence.execution_timing, 'FIRST_TRADING_DAY_OPEN')
  assert.deepEqual(v2.effective_from, { episode: 'ep58', selection_date: '2026-09-25' })
  assert.deepEqual(v2.revision.parent_policy_ref, v1Ref())
  assert.equal(v2.revision.authority_ref.sha256, H(authorityRaw()))

  const monday = clone(v2)
  monday.cadence.execution_timing = 'MONDAY_OPEN'
  assert.throws(() => validateResearchMainlinePolicy(monday), /必須是 FIRST_TRADING_DAY_OPEN/u)
  const oldMetric = clone(v2)
  oldMetric.verdict_contract.metric = 'monday_open_to_friday_close_return_pct'
  assert.throws(() => validateResearchMainlinePolicy(oldMetric), /verdict_contract 邊界必須固定/u)
  const noCalendar = clone(v2)
  delete noCalendar.calendar_contract
  assert.throws(() => validateResearchMainlinePolicy(noCalendar), /missing=calendar_contract/u)
  const v1WithTiming = clone(v1)
  v1WithTiming.cadence.execution_timing = 'FIRST_TRADING_DAY_OPEN'
  assert.throws(() => validateResearchMainlinePolicy(v1WithTiming), /必須是 MONDAY_OPEN/u)
})

test('amendment 授權：實際改動欄位必須 exact 等於授權欄位；選項裁決不得冒稱逐字原話', () => {
  const v1 = JSON.parse(v1Raw())
  const v2 = JSON.parse(v2Raw())
  const authority = JSON.parse(authorityRaw())
  assert.equal(validateResearchMainlineAmendmentAuthority(authority, { policy: v2, parent: v1 }), authority)
  assert.deepEqual(authority.amended_fields, ['cadence.execution_timing', 'calendar_contract', 'verdict_contract.metric'])

  const narrower = clone(authority)
  narrower.amended_fields = ['cadence.execution_timing', 'calendar_contract']
  assert.throws(() => validateResearchMainlineAmendmentAuthority(narrower, { policy: v2, parent: v1 }), /實際改動欄位/u)
  const verbatim = clone(authority)
  verbatim.ruling.owner_words_verbatim = true
  assert.throws(() => validateResearchMainlineAmendmentAuthority(verbatim), /不是本人逐字原話/u)
  const backdated = clone(authority)
  backdated.effective_from = { episode: 'ep56', selection_date: '2026-09-18' }
  assert.throws(() => validateResearchMainlineAmendmentAuthority(backdated), /只能向後生效/u)
})

test('v2 issuance：9/29 由日曆推導才通過；亂填 9/28、9/30、缺日曆、日曆 SHA 不符、跳過日不符都拒絕', () => {
  const cal = calendar()
  const policy = JSON.parse(v2Raw())
  const valid = v2Issuance()
  assert.equal(validateResearchMainlineIssuance(valid, { policy, calendar: cal }), valid)

  for (const [entry, pattern] of [['2026-09-28', /2026-09-29\(Tue\)/u], ['2026-09-30', /2026-09-29\(Tue\)/u]]) {
    const wrong = v2Issuance({ execution: { entry_date: entry, exit_date: '2026-10-02', skipped_closed_dates: ['2026-09-28'] } })
    assert.throws(() => validateResearchMainlineIssuance(wrong, { policy, calendar: cal }), pattern)
  }
  assert.throws(() => validateResearchMainlineIssuance(valid, { policy }), /必須附已驗 TWSE 交易日曆/u)
  const otherSha = v2Issuance({ calendarSha: 'a'.repeat(64) })
  assert.throws(() => validateResearchMainlineIssuance(otherSha, { policy, calendar: cal }), /CALENDAR sha256 與推導用日曆 bytes 不一致/u)
  const skipped = v2Issuance({ execution: { entry_date: '2026-09-29', exit_date: '2026-10-02', skipped_closed_dates: [] } })
  assert.throws(() => validateResearchMainlineIssuance(skipped, { policy, calendar: cal }), /skipped_closed_dates/u)
  const noCalendarRef = v2Issuance()
  noCalendarRef.source_refs = noCalendarRef.source_refs.filter((ref) => ref.role !== 'CALENDAR')
  assert.throws(() => validateResearchMainlineIssuance(noCalendarRef, { policy, calendar: cal }), /缺 CALENDAR/u)

  // 日曆如果沒有 9/28 那一列，推導出來就是週一；issuance 填 9/29 必須被拒——證據決定入場日，不是 issuance 自填。
  const rows = JSON.parse(calendarRaw()).filter((row) => row.Date !== '1150928')
  const tamperedRaw = JSON.stringify(rows)
  const tampered = parseResearchMainlineTradingCalendar(tamperedRaw)
  const bound = v2Issuance({ calendarSha: H(tamperedRaw) })
  assert.throws(() => validateResearchMainlineIssuance(bound, { policy, calendar: tampered }), /2026-09-28\(Mon\)/u)
})

test('v2 普通週 → 週一；普通週亂填週二拒絕；v1 週二與 v1 宣告 CALENDAR 也拒絕', () => {
  const cal = calendar()
  // 假設集號，只驗日期規則：2026-10-16 選股 → 10/19 週一。
  const normal = v2Issuance({
    episode: 'ep64',
    sequence: 7,
    selectionDate: '2026-10-16',
    issuedAt: '2026-10-16T21:00:00+08:00',
    execution: { entry_date: '2026-10-19', exit_date: '2026-10-23', skipped_closed_dates: [] },
  })
  assert.equal(validateResearchMainlineIssuance(normal, { calendar: cal }), normal)
  const tuesday = clone(normal)
  tuesday.execution.entry_date = '2026-10-20'
  assert.throws(() => validateResearchMainlineIssuance(tuesday, { calendar: cal }), /2026-10-19\(Mon\)/u)

  const v1 = clone(normal)
  v1.contract_version = RESEARCH_MAINLINE_ISSUANCE_CONTRACT
  v1.policy_ref = v1Ref()
  v1.execution = { entry_date: '2026-10-20', entry_timing: 'MONDAY_OPEN', friday_close_entry_allowed: false }
  v1.source_refs = v1.source_refs.filter((ref) => ref.role !== 'CALENDAR')
  assert.throws(() => validateResearchMainlineIssuance(v1), /必須是 Monday/u)
  v1.execution.entry_date = '2026-10-19'
  assert.equal(validateResearchMainlineIssuance(v1, { policy: JSON.parse(v1Raw()) }), v1)
  const v1Calendar = clone(v1)
  v1Calendar.source_refs.push({ role: 'CALENDAR', path: 'ep64/research-mainline-trading-calendar-2026-10-16.json', sha256: OFFICIAL_CALENDAR_SHA256 })
  assert.throws(() => validateResearchMainlineIssuance(v1Calendar), /v1 issuance 不得宣告 CALENDAR/u)
  // v1 契約 issuance 即使宣稱 v2 版本，也因進場時點與 v2 policy 不一致而拒絕。
  const v1ClaimsV2 = clone(v1)
  v1ClaimsV2.policy_ref = v2Ref()
  assert.throws(() => validateResearchMainlineIssuance(v1ClaimsV2, { policy: JSON.parse(v2Raw()) }), /與 policy research-mainline-shadow-v2 的 FIRST_TRADING_DAY_OPEN 不一致/u)
})

test('v2 STOCK：催化只能落在 9/29–10/02；候選池觀察週仍是 9/28–10/02 並與 issuance 對齊', () => {
  const cal = calendar()
  const stock = v2Issuance({ calls: [stockCall('2026-09-30(Wed) 法說會可驗證接單方向')] })
  assert.equal(validateResearchMainlineIssuance(stock, { calendar: cal }), stock)
  const holidayCatalyst = v2Issuance({ calls: [stockCall('2026-09-28(Mon) 休市日不該有催化')] })
  assert.throws(() => validateResearchMainlineIssuance(holidayCatalyst, { calendar: cal }), /2026-09-29\(Tue\) 到 2026-10-02\(Fri\)/u)
  const pool = universe({ episode: 'ep58', selectionDate: '2026-09-25', eventDate: '2026-09-30(Wed)', evidenceAsOf: '2026-09-24' })
  assert.deepEqual(pool.discovery_window, { start_date: '2026-09-28', end_date: '2026-10-02' })
  assert.equal(validateResearchMainlineCandidateUniverse(pool, { issuance: stock }), pool)
})

test('v2 settlement：9/29 open → 10/02 close 通過；出場 10/03 或入場改回 9/28 都拒絕', () => {
  const cal = calendar()
  const issuance = v2Issuance()
  const settlement = {
    contract_version: RESEARCH_MAINLINE_SETTLEMENT_CONTRACT,
    strategy_id: RESEARCH_MAINLINE_STRATEGY_ID,
    episode: 'ep58',
    cohort_kind: 'WEEKLY',
    sequence: 4,
    settled_at: '2026-10-02T18:00:00+08:00',
    issuance_ref: { path: 'ep58/research-mainline-shadow-issuance.json', sha256: H('ep58-issuance') },
    price_evidence_ref: null,
    status: 'CLOSED_CASH',
    window: { entry_date: '2026-09-29', exit_date: '2026-10-02', entry_price_basis: 'OPEN', exit_price_basis: 'CLOSE' },
    results: [],
    reason: '凍結為 CASH，依原 issuance 結算',
    source_refs: [],
  }
  assert.equal(validateResearchMainlineSettlement(settlement, { issuance, calendar: cal }), settlement)
  assert.throws(() => validateResearchMainlineSettlement(settlement, { issuance }), /必須附已驗 TWSE 交易日曆/u)
  const saturday = clone(settlement)
  saturday.window.exit_date = '2026-10-03'
  assert.throws(() => validateResearchMainlineSettlement(saturday, { issuance, calendar: cal }), /exit_date 必須是 Friday/u)
  const monday = clone(settlement)
  monday.window.entry_date = '2026-09-28'
  assert.throws(() => validateResearchMainlineSettlement(monday, { issuance, calendar: cal }), /entry_date 與 issuance/u)
})

test('四週 review：同一區塊可跨 v1→v2 AMENDMENT 回到同一 base；非 AMENDMENT 換版仍拒絕', () => {
  const cal = calendar()
  const settledCash = (episode, sequence, issuanceRef, window, settledAt) => ({
    contract_version: RESEARCH_MAINLINE_SETTLEMENT_CONTRACT,
    strategy_id: RESEARCH_MAINLINE_STRATEGY_ID,
    episode,
    cohort_kind: 'WEEKLY',
    sequence,
    settled_at: settledAt,
    issuance_ref: issuanceRef,
    price_evidence_ref: null,
    status: issuanceRef ? 'CLOSED_CASH' : 'MISSED_ISSUANCE',
    window,
    results: [],
    reason: issuanceRef ? 'CASH 結算' : '未發行',
    source_refs: [],
  })
  const v1Cash = (episode, sequence, selectionDate, monday) => ({
    contract_version: RESEARCH_MAINLINE_ISSUANCE_CONTRACT,
    strategy_id: RESEARCH_MAINLINE_STRATEGY_ID,
    episode,
    cohort_kind: 'WEEKLY',
    sequence,
    status: 'FROZEN',
    selection_date: selectionDate,
    issued_at: `${selectionDate}T21:00:00+08:00`,
    evidence_as_of: selectionDate,
    policy_ref: v1Ref(),
    execution: { entry_date: monday, entry_timing: 'MONDAY_OPEN', friday_close_entry_allowed: false },
    calls: [CASH],
    source_refs: reviewRefs(episode, selectionDate).map((ref) => ({ ...ref, sha256: H(ref.path) })),
  })
  const rows = [
    ['ep52', 1, '2026-09-04', v1Cash('ep52', 1, '2026-09-04', '2026-09-07'), { entry_date: '2026-09-07', exit_date: '2026-09-11' }],
    ['ep54', 2, '2026-09-11', v1Cash('ep54', 2, '2026-09-11', '2026-09-14'), { entry_date: '2026-09-14', exit_date: '2026-09-18' }],
    ['ep56', 3, '2026-09-18', null, null],
    ['ep58', 4, '2026-09-25', v2Issuance(), { entry_date: '2026-09-29', exit_date: '2026-10-02' }],
  ]
  const entries = []
  const issuancesByPath = new Map()
  const settlementsByPath = new Map()
  const calendarsByIssuancePath = new Map()
  for (const [episode, sequence, selectionDate, issuance, window] of rows) {
    const issuanceRef = issuance ? { path: `${episode}/research-mainline-shadow-issuance.json`, sha256: H(`${episode}-issuance`) } : null
    const settlementRef = { path: `${episode}/research-mainline-shadow-settlement.json`, sha256: H(`${episode}-settlement`) }
    entries.push({ episode, cohort_kind: 'WEEKLY', sequence, selection_date: selectionDate, issuance_ref: issuanceRef, settlement_ref: settlementRef })
    if (issuance) issuancesByPath.set(issuanceRef.path, issuance)
    if (issuance?.contract_version === RESEARCH_MAINLINE_ISSUANCE_CONTRACT_V2) calendarsByIssuancePath.set(issuanceRef.path, cal)
    settlementsByPath.set(settlementRef.path, settledCash(
      episode,
      sequence,
      issuanceRef,
      window ? { ...window, entry_price_basis: 'OPEN', exit_price_basis: 'CLOSE' } : null,
      `${window?.exit_date ?? '2026-09-19'}T18:00:00+08:00`,
    ))
  }
  const review = {
    contract_version: RESEARCH_MAINLINE_REVIEW_CONTRACT,
    strategy_id: RESEARCH_MAINLINE_STRATEGY_ID,
    reviewed_at: '2026-10-02T20:00:00+08:00',
    range: { start_sequence: 1, end_sequence: 4, settled_weekly_count: 4 },
    policy_ref: v1Ref(),
    settlement_refs: entries.map((entry) => entry.settlement_ref),
    review_evidence_refs: {
      codex_memo: { path: 'review/research-mainline-codex-0001-0004-2026-10-02.md', sha256: H('codex') },
      claude_memo: { path: 'review/research-mainline-claude-0001-0004-2026-10-02.md', sha256: H('claude') },
      mutual_review: { path: 'review/research-mainline-mutual-0001-0004-2026-10-02.md', sha256: H('mutual') },
      signoff: { path: 'review/research-mainline-signoff-0001-0004-2026-10-02.json', sha256: H('signoff') },
    },
    metrics: {
      cohorts_closed_positions: 0,
      cohorts_closed_cash: 3,
      cohorts_missed_issuance: 1,
      cohorts_void_calendar: 0,
      cohorts_void_source: 0,
      stock_calls: 0,
      large_hits: 0,
      hits: 0,
      ties: 0,
      misses: 0,
      win_rate_pct: null,
      win_rate_basis: 'all_stock_calls_in_denominator_including_ties',
      summary: '三個 CASH、一個漏發；沒有股票 call，不計勝率。',
    },
    decision: { action: 'KEEP', rationale: '樣本不足', next_policy_ref: null, effective_from: null, retroactive: false },
  }
  const context = {
    entries,
    settlementsByPath,
    issuancesByPath,
    calendarsByIssuancePath,
    policiesByPath: new Map([[V1_REL, JSON.parse(v1Raw())], [V2_REL, JSON.parse(v2Raw())]]),
  }
  assert.equal(validateResearchMainlineReview(review, context), review)
  const notAmendment = JSON.parse(v2Raw())
  notAmendment.revision.kind = 'REVISION'
  assert.throws(
    () => validateResearchMainlineReview(review, { ...context, policiesByPath: new Map([[V2_REL, notAmendment]]) }),
    /僅允許經 AMENDMENT 鏈回到同一 base/u,
  )
  assert.throws(
    () => validateResearchMainlineReview(review, { ...context, calendarsByIssuancePath: new Map() }),
    /必須附已驗 TWSE 交易日曆/u,
  )
})

test('v2 STOCK 開獎尺必須是首個交易日開盤，不得沿用 v1 週一 metric', () => {
  const profile = {
    direction: 'research_mainline_settlement',
    metric: 'first_trading_day_open_to_friday_close_return_pct',
    tie_policy: 'research_mainline_policy',
    large_hit_policy: 'none',
    threshold: {
      metric: 'monday_open_to_friday_close_return_pct',
      large_hit_min_inclusive: 20,
      hit_min_exclusive: 10,
      hit_max_exclusive: 20,
      tie_min_inclusive: 5,
      tie_max_inclusive: 10,
      miss_max_exclusive: 5,
    },
    policy_ref: v2Ref(),
    issuance_ref: { path: 'ep58/research-mainline-shadow-issuance.json', sha256: H('ep58') },
  }
  const problems = researchMainlineSettlementProfileProblems(profile)
  assert.ok(problems.some((problem) => /門檻必須 exact/u.test(problem)), problems.join('；'))
  profile.threshold.metric = 'first_trading_day_open_to_friday_close_return_pct'
  assert.deepEqual(researchMainlineSettlementProfileProblems(profile), [])
})

// ---- checker 端到端：active=v2，舊 lineage（v1 CASH／MISSED）照樣有效 ----

function lineageFixture(t, { mutate = () => {} } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'research-mainline-v2-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const podcastDir = join(root, 'podcast')
  const state = {
    v1: v1Raw(),
    authority: authorityRaw(),
    v2: v2Raw(),
    calendar: calendarRaw(),
    ep58Issuance: v2Issuance(),
    ep52PolicyRef: v1Ref(),
  }
  mutate(state)
  writeRaw(podcastDir, V1_REL, state.v1)
  writeRaw(podcastDir, AUTHORITY_REL, state.authority)
  const v2Sha = writeRaw(podcastDir, V2_REL, state.v2)
  writeJson(podcastDir, 'episode-registry.json', {
    schema_version: 1,
    active_episode: 'ep58',
    episodes: {
      ep52: { episode: 52, slot_type: 'fri', air_date: '2026-09-04' },
      ep54: { episode: 54, slot_type: 'fri', air_date: '2026-09-11' },
      ep56: { episode: 56, slot_type: 'fri', air_date: '2026-09-18' },
      ep58: { episode: 58, slot_type: 'fri', air_date: '2026-09-25' },
    },
  })
  const writeEvidence = (issuance) => {
    for (const ref of issuance.source_refs) {
      if (ref.role === 'UNIVERSE') {
        ref.sha256 = writeJson(podcastDir, ref.path, universe({
          episode: issuance.episode,
          selectionDate: issuance.selection_date,
          eventDate: issuance.episode === 'ep58' ? '2026-09-30(Wed)' : '2026-09-09(Wed)',
          evidenceAsOf: issuance.evidence_as_of,
        }))
      } else if (ref.role === 'CALENDAR') {
        const sha = writeRaw(podcastDir, ref.path, state.calendar)
        if (ref.sha256 === OFFICIAL_CALENDAR_SHA256) ref.sha256 = sha
      } else {
        ref.sha256 = writeRaw(podcastDir, ref.path, `${ref.role} ${issuance.episode} frozen\n`)
      }
    }
  }
  const ep52 = {
    contract_version: RESEARCH_MAINLINE_ISSUANCE_CONTRACT,
    strategy_id: RESEARCH_MAINLINE_STRATEGY_ID,
    episode: 'ep52',
    cohort_kind: 'WEEKLY',
    sequence: 1,
    status: 'FROZEN',
    selection_date: '2026-09-04',
    issued_at: '2026-09-04T21:00:00+08:00',
    evidence_as_of: '2026-09-04',
    policy_ref: state.ep52PolicyRef,
    execution: { entry_date: '2026-09-07', entry_timing: 'MONDAY_OPEN', friday_close_entry_allowed: false },
    calls: [CASH],
    source_refs: reviewRefs('ep52', '2026-09-04').map((ref) => ({ ...ref, sha256: '' })),
  }
  writeEvidence(ep52)
  const ep52Sha = writeJson(podcastDir, 'ep52/research-mainline-shadow-issuance.json', ep52)
  const ep52Settlement = {
    contract_version: RESEARCH_MAINLINE_SETTLEMENT_CONTRACT,
    strategy_id: RESEARCH_MAINLINE_STRATEGY_ID,
    episode: 'ep52',
    cohort_kind: 'WEEKLY',
    sequence: 1,
    settled_at: '2026-09-11T18:00:00+08:00',
    issuance_ref: { path: 'ep52/research-mainline-shadow-issuance.json', sha256: ep52Sha },
    price_evidence_ref: null,
    status: 'CLOSED_CASH',
    window: { entry_date: '2026-09-07', exit_date: '2026-09-11', entry_price_basis: 'OPEN', exit_price_basis: 'CLOSE' },
    results: [],
    reason: 'v1 CASH 依原契約結算',
    source_refs: [],
  }
  const entries = [{
    episode: 'ep52',
    cohort_kind: 'WEEKLY',
    sequence: 1,
    selection_date: '2026-09-04',
    issuance_ref: { path: 'ep52/research-mainline-shadow-issuance.json', sha256: ep52Sha },
    settlement_ref: { path: 'ep52/research-mainline-shadow-settlement.json', sha256: writeJson(podcastDir, 'ep52/research-mainline-shadow-settlement.json', ep52Settlement) },
  }]
  for (const [episode, sequence, selectionDate] of [['ep54', 2, '2026-09-11'], ['ep56', 3, '2026-09-18']]) {
    const missed = {
      contract_version: RESEARCH_MAINLINE_SETTLEMENT_CONTRACT,
      strategy_id: RESEARCH_MAINLINE_STRATEGY_ID,
      episode,
      cohort_kind: 'WEEKLY',
      sequence,
      settled_at: `${selectionDate}T16:00:01.000Z`,
      issuance_ref: null,
      price_evidence_ref: null,
      status: 'MISSED_ISSUANCE',
      window: null,
      results: [],
      reason: '未發行',
      source_refs: [],
    }
    entries.push({
      episode,
      cohort_kind: 'WEEKLY',
      sequence,
      selection_date: selectionDate,
      issuance_ref: null,
      settlement_ref: { path: `${episode}/research-mainline-shadow-settlement.json`, sha256: writeJson(podcastDir, `${episode}/research-mainline-shadow-settlement.json`, missed) },
    })
  }
  const ep58 = state.ep58Issuance
  if (ep58) {
    writeEvidence(ep58)
    entries.push({
      episode: 'ep58',
      cohort_kind: 'WEEKLY',
      sequence: 4,
      selection_date: '2026-09-25',
      issuance_ref: { path: 'ep58/research-mainline-shadow-issuance.json', sha256: writeJson(podcastDir, 'ep58/research-mainline-shadow-issuance.json', ep58) },
      settlement_ref: null,
    })
  } else {
    // MISSED_ISSUANCE under v2 still needs official calendar bytes to prove
    // the scheduled entry/exit window existed; no issuance ref points to them.
    writeRaw(podcastDir, 'ep58/research-mainline-trading-calendar-2026-09-25.json', state.calendar)
  }
  const index = {
    contract_version: RESEARCH_MAINLINE_INDEX_CONTRACT,
    strategy_id: RESEARCH_MAINLINE_STRATEGY_ID,
    active_policy_ref: { path: V2_REL, version: 'research-mainline-shadow-v2', sha256: v2Sha },
    entries,
    reviews: [],
  }
  writeJson(podcastDir, CANONICAL_RESEARCH_MAINLINE_INDEX, index)
  // `--all` 先驗 raw 原件閉包（7892bb6 起），fixture 要依自己的 settlement 封一份清單，
  // 否則每個案例都在清單 ENOENT 就停，看不到下面要驗的 policy／lineage 錯誤。
  writeJson(podcastDir, RAW_MANIFEST_PATH, deriveResearchMainlineRawManifest(podcastDir))
  return { podcastDir, index }
}

function runCheck(podcastDir, argv = ['--all']) {
  let out = ''
  let err = ''
  const code = checkMain(argv, {
    podcastDir,
    stdout: { write: (chunk) => { out += chunk } },
    stderr: { write: (chunk) => { err += chunk } },
  })
  return { code, out, err }
}

test('checker：active=v2 時 EP58 v2 CASH（9/29 入場）與舊 v1 CASH／MISSED lineage 全部通過', (t) => {
  const { podcastDir } = lineageFixture(t)
  const result = runCheck(podcastDir)
  assert.equal(result.code, 0, result.err)
  assert.match(result.out, /episodes=ep52,ep54,ep56,ep58 required_fridays=4 entries=4/u)
  const ep52 = runCheck(podcastDir, ['ep52'])
  assert.equal(ep52.code, 0, ep52.err)
})

test('checker 反例：v2 期間用 v1、舊 cohort 改綁 v2、v1 bytes 漂移、授權前發行、日曆被竄改都 fail closed', (t) => {
  const cases = [
    ['ep58 綁 v1', (s) => {
      s.ep58Issuance = v2Issuance({ policyRef: v1Ref() })
    }, /ep58 issuance\.policy_ref 必須是 ep58（2026-09-25）當時生效的 research-mainline-shadow-v2/u],
    ['ep52 改綁 v2', (s) => {
      s.ep52PolicyRef = v2Ref(s.v2)
    }, /ep52 issuance\.policy_ref 必須是 ep52（2026-09-04）當時生效的 research-mainline-shadow-v1/u],
    ['v1 bytes 漂移', (s) => {
      s.v1 = Buffer.concat([s.v1, Buffer.from('\n')])
    }, /research-mainline-shadow-policy-v1\.json\.sha256 與 current bytes 不一致/u],
    ['授權前發行', (s) => {
      s.ep58Issuance = v2Issuance({ issuedAt: '2026-09-25T19:00:00+08:00' })
    }, /早於 research-mainline-shadow-v2 授權登錄時間/u],
    ['日曆刪掉 9/28', (s) => {
      s.calendar = Buffer.from(JSON.stringify(JSON.parse(s.calendar).filter((row) => row.Date !== '1150928')))
    }, /選股週後第一個 TWSE 交易日：2026-09-28\(Mon\)/u],
    ['週一入場', (s) => {
      s.ep58Issuance = v2Issuance({ execution: { entry_date: '2026-09-28', exit_date: '2026-10-02', skipped_closed_dates: [] } })
    }, /2026-09-29\(Tue\)/u],
  ]
  for (const [label, mutate, pattern] of cases) {
    const { podcastDir } = lineageFixture(t, { mutate })
    const result = runCheck(podcastDir)
    assert.equal(result.code, 1, `${label} 應 FAIL：${result.out}`)
    assert.match(result.err, pattern, label)
  }
})

test('checker 反例：authority 宣告欄位與 v2 實際改動不符，換掉 authority bytes 也過不了', (t) => {
  const { podcastDir } = lineageFixture(t, {
    mutate: (s) => {
      const authority = JSON.parse(s.authority)
      authority.amended_fields = ['cadence.execution_timing', 'calendar_contract']
      s.authority = Buffer.from(jsonBytes(authority))
      const v2 = JSON.parse(s.v2)
      v2.revision.authority_ref.sha256 = H(s.authority)
      s.v2 = Buffer.from(jsonBytes(v2))
    },
  })
  const result = runCheck(podcastDir)
  assert.equal(result.code, 1, result.out)
  assert.match(result.err, /實際改動欄位 cadence\.execution_timing,calendar_contract,verdict_contract\.metric 不等於授權欄位/u)
})

test('漏發登記：active=v2 時 EP58 序號仍從 v1 根部起算為 4；截止前拒絕', (t) => {
  const { podcastDir } = lineageFixture(t, { mutate: (s) => { s.ep58Issuance = null } })
  const options = { podcastDir, episode: 'ep58', reason: 'fixture：截止未發行', now: new Date('2026-09-26T00:00:01+08:00') }
  const preview = recordMissedIssuance(options)
  assert.equal(preview.settlement.sequence, 4)
  assert.equal(preview.settlement.status, 'MISSED_ISSUANCE')
  assert.throws(() => recordMissedIssuance({ ...options, now: new Date('2026-09-25T23:59:59+08:00') }), /deadline not passed/u)
  appendFileSync(join(podcastDir, V2_REL), '\n')
  assert.throws(() => recordMissedIssuance(options), /active policy mismatch/u)
})

test('lineage 根部必須是 canonical v1 路徑的 BASE；另起一份同 bytes 的 BASE 冒充根部也拒絕', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'research-mainline-lineage-root-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const impostorRel = 'data/strategy-evaluation/research-mainline-shadow-policy-v9.json'
  const impostorSha = writeRaw(root, impostorRel, v1Raw())
  writeRaw(root, AUTHORITY_REL, authorityRaw())
  const v2 = JSON.parse(v2Raw())
  v2.revision.parent_policy_ref = { path: impostorRel, version: 'research-mainline-shadow-v1', sha256: impostorSha }
  const v2Sha = writeJson(root, V2_REL, v2)
  assert.throws(
    () => loadResearchMainlinePolicyLineage({ podcastDir: root, activeRef: { path: V2_REL, version: 'research-mainline-shadow-v2', sha256: v2Sha } }),
    /lineage root 必須是 data\/strategy-evaluation\/research-mainline-shadow-policy-v1\.json/u,
  )
})
