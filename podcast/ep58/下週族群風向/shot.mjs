#!/usr/bin/env node
// EP58 fixed core4（封面 → 上週開獎 → 籌碼矩陣 → 四象限），自 EP56 renderer derive。
// Q1 只認正式 issuance 或 index 已驗 process settlement；兩者皆無＝UNISSUED 草稿，release BLOCK，
// 不冒充 CASH、不寫「0 檔」、不回填 scanner Q1。
// 卡②沿 EP56 公開版六檔完整開獎：公開事實取 ep56/publication-confirmations 已驗原件，
// 並驗本機 EP56 四張 PNG／HTML 與 ep56/published-calls.json 釘住的 bytes 相同。
// 本 renderer 只寫本資料夾；絕不寫 ep58/frozen-calls.json、forecast-contracts.json、published-calls.json 或任何 canonical。
// 本週最後交易日 2026-09-24(Thu)（09-25 中秋休市）；下週 2026-09-28(Mon) 教師節休市，觀察窗 09-29(Tue)–10-02(Fri)。
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { chromium } from 'playwright'
import { GENERIC_QA_FN, evaluateGeneric } from '../../tools/lib/card-qa-base.mjs'
import { bothMarketsAdvancingSharePct, HYBRID_QUADRANT_SELECTION_CONTRACT, validateHybridQuadrantSelection } from '../../tools/lib/hybrid-quadrant-selection.mjs'
import { deriveQ4Disclosure } from '../../tools/lib/biaotai-disclosure.mjs'
import { RESEARCH_MAINLINE_SETTLEMENT_THRESHOLD, RESEARCH_MAINLINE_SETTLEMENT_THRESHOLD_V2 } from '../../tools/lib/research-mainline-settlement-profile.mjs'
import { checkResearchMainlineStrategyState } from '../../tools/check-research-mainline-strategy.mjs'
import { canonicalEvaluationPaths, checkCanonicalIssuanceRegistrationState, resolveCanonicalOperationalAsOf } from '../../tools/lib/strategy-evaluation-loop.mjs'

const DIR = path.dirname(fileURLToPath(import.meta.url))
const EP_DIR = path.dirname(DIR)
const PODCAST_DIR = path.dirname(EP_DIR)
const WORKSPACE = path.resolve(PODCAST_DIR, '../../..')
const EPISODE = 'EP58'
const SOURCE_EPISODE = 'EP56'
const AS_OF = '2026-09-24'
const SLOT_DATE = '2026-09-25'
const CHIP_START = '2026-09-21'
const PRICE_START = '2026-09-18'
const NEXT_MONDAY = '2026-09-28'
const REVIEW_DIR = path.join(WORKSPACE, '.tmp/podcast-ep58-repair/stock-review')
// EP58 尚未凍結：frozen-calls／forecast-contracts／published-calls 由雙方簽收後的 freeze 步驟產生，
// 本 renderer render 前後都斷言三檔不存在，證明沒有越權寫入。
const RELEASE_ONLY = ['frozen-calls.json', 'forecast-contracts.json', 'published-calls.json']

const ensure = (ok, message) => { if (!ok) throw new Error(`EP58 renderer: ${message}`) }
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'))
const readEp = (name) => read(path.join(EP_DIR, name))
const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
const bytesSha = (value) => crypto.createHash('sha256').update(value).digest('hex')
const jsonBytes = (value) => `${JSON.stringify(value, null, 2)}\n`
const escape = (value) => String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const dateStamp = (value) => `${value}(${new Date(`${value}T00:00:00Z`).toLocaleDateString('en', { weekday: 'short', timeZone: 'UTC' })})`
const signed = (value, digits = 1) => `${Number(value) >= 0 ? '+' : '−'}${Math.abs(Number(value)).toFixed(digits)}`
const zhWeekday = (value) => '日一二三四五六'[new Date(`${value}T00:00:00Z`).getUTCDay()]
const lots = (value) => `${Number(value) >= 0 ? '+' : '−'}${Math.round(Math.abs(Number(value))).toLocaleString('en-US')}`

// ── 1. 開獎（EP56 卡④ 六檔）──────────────────────────────────────────────
const lock = readEp('definition-lock.json')
const verdicts = readEp('verdicts.computed.json')
const scoring = readEp('scoring-population.json')
ensure(lock.episode === EPISODE && lock.scoring_population.source_episode === SOURCE_EPISODE, 'definition-lock episode mismatch')
ensure(verdicts.episode === 'ep58' && scoring.episode === EPISODE && scoring.call_episode === SOURCE_EPISODE, 'reveal source episode mismatch')
ensure(scoring.reveal_date === AS_OF && lock.evaluation_window.end === AS_OF && lock.price_window.end === AS_OF, 'reveal dates mismatch')
ensure(verdicts.parent_population === lock.scoring_population.source_published_snapshot.path, 'reveal population source mismatch')
ensure(verdicts.source_contracts === lock.scoring_population.source_contract_snapshot.path, 'reveal contract source mismatch')
for (const ref of [lock.scoring_population.source_published_snapshot, lock.scoring_population.source_contract_snapshot]) {
  ensure(sha(path.join(PODCAST_DIR, ref.path)) === ref.sha256, `${ref.path} frozen bytes mismatch`)
}
ensure(verdicts.data_pending === 0 && scoring.verification_status === 'computed', 'reveal has pending data')
ensure(verdicts.results.length === scoring.items.length && scoring.items.length === lock.scoring_population.codes.length, 'reveal population count mismatch')
const resultByCode = new Map(verdicts.results.map((row) => [row.code, row]))
ensure(resultByCode.size === verdicts.results.length, 'duplicate verdict code')
const revealItems = scoring.items.map((item, index) => {
  const stock = item.stock.match(/^(\d{4})\s+(.+)$/)
  ensure(stock, `invalid stock field ${item.stock}`)
  const [, code, name] = stock
  const result = resultByCode.get(code)
  ensure(code === lock.scoring_population.codes[index] && result?.name === name, `${code} population/order mismatch`)
  ensure(result.verdict === item.verdict && result.profile === item.effective_profile && result.issuance_profile === item.contract_profile, `${code} frozen verdict/profile mismatch`)
  ensure(result.post_result_ruling === null && item.post_result_ruling === null, `${code} unexpected post-result ruling`)
  ensure(isDeepStrictEqual(result.metric_values, item.metric_values), `${code} metric values mismatch`)
  ensure(Math.abs(result.individual_return_pct - item.published_return_pct) <= 0.000051, `${code} displayed return mismatch`)
  ensure(['monday_open_to_friday_close_total_return', 'previous_close_to_friday_close_total_return'].includes(result.return_basis), `${code} unsupported return clock`)
  return { code, name, slot: item.slot, verdict: item.verdict, return_pct: result.individual_return_pct, excess_pct_points: item.excess_pp, return_basis: result.return_basis, quadrant: item.quadrant }
})
const counts = Object.fromEntries(['大中', '中', '失準', '平手'].map((label) => [label, revealItems.filter((item) => item.verdict === label).length]))
ensure(isDeepStrictEqual(counts, scoring.expected_strip) && isDeepStrictEqual(counts, verdicts.strip), 'reveal strip mismatch')
const hitCount = counts.大中 + counts.中
const rate = Math.round(hitCount / (hitCount + counts.失準) * 1000) / 10
ensure(rate === scoring.hit_rate_pct && rate === verdicts.hit_rate_pct, 'reveal hit rate mismatch')
const mondayOpenItems = revealItems.filter((item) => item.return_basis === 'monday_open_to_friday_close_total_return')
const closeToCloseItems = revealItems.filter((item) => item.return_basis !== 'monday_open_to_friday_close_total_return')
const publicationConfirmationRel = 'ep56/publication-confirmations/ep56-owner-20260925.json'
const publicationConfirmation = read(path.join(PODCAST_DIR, publicationConfirmationRel))
ensure(publicationConfirmation.schema_version === 'publication-owner-confirmation-v1'
  && publicationConfirmation.episode === SOURCE_EPISODE && publicationConfirmation.published === true
  && publicationConfirmation.source_type === 'direct_owner_reply' && publicationConfirmation.published_version_verified === true
  && publicationConfirmation.verification?.instagram_item_shortcodes?.length === 4, '缺本人發布確認與四張公開版本比對')
// 公開版本比對的是本機 EP56 四張 PNG；它們必須就是 frozen published-calls 釘住的 bytes，母體才對得上公開卡。
const sourcePublished = read(path.join(PODCAST_DIR, lock.scoring_population.source_published_snapshot.path))
ensure(sourcePublished.card_source === 'ep56/下週族群風向/EP56-下週族群風向.html'
  && sha(path.join(PODCAST_DIR, sourcePublished.card_source)) === sourcePublished.card_html_sha256, 'EP56 公開卡 HTML 與 published-calls 釘住的 bytes 不同')
ensure(sourcePublished.assets.length === 4 && sourcePublished.assets.every((asset) => sha(path.join(PODCAST_DIR, 'ep56/下週族群風向', asset.file)) === asset.sha256), 'EP56 公開卡 PNG 與 published-calls 釘住的 bytes 不同')
const publicationProof = 'owner_confirmed'

// ── 2. 下週觀察窗（TWSE 官方休市表為唯一 calendar 證據）────────────────────
const market = readEp('market-pack.json')
const advanceShare = bothMarketsAdvancingSharePct(market, { episode: 58, asOf: AS_OF })
const holidayPath = path.join(DIR, 'twse-holiday-schedule.json')
const holidays = read(holidayPath)
const rocToIso = (value) => `${Number(value.slice(0, 3)) + 1911}-${value.slice(3, 5)}-${value.slice(5, 7)}`
const holidayDates = new Set(holidays.filter((row) => /放假|休市|不交易/.test(String(row.Description ?? ''))).map((row) => rocToIso(String(row.Date))))
const observationSessions = []
for (let offset = 0; offset < 5; offset += 1) {
  const day = new Date(`${NEXT_MONDAY}T00:00:00Z`)
  day.setUTCDate(day.getUTCDate() + offset)
  const iso = day.toISOString().slice(0, 10)
  if (!holidayDates.has(iso)) observationSessions.push(iso)
}
ensure(holidayDates.has(SLOT_DATE) && holidayDates.has(NEXT_MONDAY), 'TWSE 休市表沒有 2026-09-25 中秋節或 2026-09-28 教師節；請重抓 openapi.twse.com.tw/v1/holidaySchedule/holidaySchedule')
ensure(isDeepStrictEqual(observationSessions, ['2026-09-29', '2026-09-30', '2026-10-01', '2026-10-02']), `觀察窗交易日與預期不符：${observationSessions.join(',')}`)
const holidayName = (iso) => String(holidays.find((row) => rocToIso(String(row.Date)) === iso)?.Name ?? '').split('/').at(-1).trim()
const nextStart = observationSessions[0]
const nextEnd = observationSessions.at(-1)

// ── 3. Q2–Q4：formal scanner finalized roster（exact，不強迫每格兩檔）─────────
const scan = readEp('biaotai-scan.json')
const first = readEp('selection-first-pass.json')
const receipt = readEp('selection-preflight.json')
const finalization = readEp('selection-finalization.json')
ensure(Number(scan.metadata?.episode) === 58 && scan.metadata.market_as_of_date === AS_OF && scan.metadata.selection_slot_date === SLOT_DATE, 'scanner episode/as-of 漂移')
ensure(scan.metadata.week_start === `${dateStamp(CHIP_START)}` && scan.metadata.price_start === `${dateStamp(PRICE_START)}`, 'scanner 籌碼窗／週報酬基期與卡面不同')
ensure(scan.selection_policy?.policy_version === 'a3-sector-first-r1-2026-08-23' && scan.selection_policy_hash === '06d1f33bd761c854af6c5febac93d8a9b881f6bf9744ddbd05e2a39528f38e83', 'A3 policy 漂移')
for (const key of ['official_date_gate', 'dual_market_price', 'dual_market_institutional', 'issued_common_shares_gate', 'selected_prefix_preflight_gate']) ensure(scan.validation?.[key] === 'PASS', `${key} 非 PASS`)
const companyProfileMode = scan.validation.company_profile_source_mode
ensure(companyProfileMode === first.validation.company_profile_source_mode, 'first/final company profile mode 不一致')
if (companyProfileMode === 'replay_pinned_intake') {
  const researchBrief = readEp('cowork/brief.research.json')
  const pin = researchBrief.required_inputs?.find((item) => item.role === 'editorial_intake_postclose')
  ensure(pin?.sha256 === scan.company_profile_replay?.intake?.sha256
    && pin.sha256 === first.company_profile_replay?.intake?.sha256
    && scan.company_profile_replay?.claims_live_same_day_source === false
    && first.company_profile_replay?.claims_live_same_day_source === false
    && scan.company_profile_replay?.market_as_of_date === AS_OF
    && scan.company_profile_replay?.holiday_slot_replay === true,
  '休市回放必須對上事前 research brief 的 intake SHA，不能冒充同日 live')
} else {
  ensure(companyProfileMode === 'live_exact_as_of', 'company profile 來源不是正式 live／釘住的休市回放')
}
ensure(receipt.gate === 'PASS' && isDeepStrictEqual(scan.selection_preflight, receipt), 'final receipt 非 PASS 或內外不同')
ensure(finalization.episode === 'ep58' && finalization.scan_sha256 === sha(path.join(EP_DIR, 'biaotai-scan.json')) && finalization.receipt_sha256 === sha(path.join(EP_DIR, 'selection-preflight.json')) && finalization.first_pass_sha256 === sha(path.join(EP_DIR, 'selection-first-pass.json')), 'finalization 未 exact pin sources')
// EP58 has a registered A3 cohort from an earlier, torn source generation.
// A matching current marker alone is insufficient: the append-once correction
// must also reconcile discovery against the untouched index before any card is drawn.
const evaluationPaths = canonicalEvaluationPaths(PODCAST_DIR)
const evaluationReport = read(evaluationPaths.report)
const evaluationAsOf = [evaluationReport.as_of_date, resolveCanonicalOperationalAsOf(evaluationPaths)].sort().at(-1)
checkCanonicalIssuanceRegistrationState(PODCAST_DIR, evaluationAsOf)
const evidence = new Map(scan.evidence.map((row) => [String(row.stock_id), row]))
const laneArrays = { q1: 'main_ranking', q2: 'expressed_ranking', q3: 'flow_out_ranking', q4: 'divergence_ranking' }
for (const [lane, field] of Object.entries(laneArrays)) {
  const rows = scan[field]
  const resolved = receipt.quadrants?.[lane]
  ensure(Array.isArray(rows) && rows.length <= 2 && resolved?.gate === 'PASS', `${lane} 未 finalize`)
  ensure(isDeepStrictEqual(rows.map((row) => String(row.stock_id)), resolved.selected_stock_ids), `${lane} scan/receipt 不同序`)
}
const scannerQ2Q4 = Object.entries(laneArrays).filter(([lane]) => lane !== 'q1').flatMap(([lane, sourceArray]) => scan[sourceArray].map((row) => {
  const proof = evidence.get(String(row.stock_id))
  ensure(proof?.name === row.name, `${row.stock_id} 缺 evidence 或名稱不同`)
  for (const key of ['foreign_lots', 'trust_lots', 'adjusted_return_pct']) ensure(Math.abs(Number(row[key]) - Number(proof.metrics[key])) < 0.0001, `${row.stock_id} ${key} 漂移`)
  const quadrant = Number(lane.slice(1))
  if (quadrant === 2) ensure(proof.gates?.quadrant_1_2?.q2_entry_gate_pass === true && proof.gates.quadrant_1_2.authoritative_price_stage_gate_pass === true, `${row.stock_id} Q2 gate 非 PASS`)
  return { ...row, stock_id: String(row.stock_id), quadrant, sourceArray, evidence: proof }
}))

// ── 4. Q1：正式發行／漏發分開；process terminal 不代表研究選擇空手 ──
const issuancePath = path.join(EP_DIR, 'research-mainline-shadow-issuance.json')
const indexPath = path.join(PODCAST_DIR, 'data/strategy-evaluation/research-mainline-shadow-index.json')
const researchIndex = fs.existsSync(indexPath) ? read(indexPath) : null
const indexEntry = (researchIndex?.entries ?? []).find((entry) => entry?.episode === 'ep58') ?? null
const issuanceExists = fs.existsSync(issuancePath)
ensure(issuanceExists === Boolean(indexEntry?.issuance_ref), issuanceExists
  ? 'ep58/research-mainline-shadow-issuance.json 存在但 research-mainline index 沒有 ep58 active entry；不得渲染'
  : 'research-mainline index 有 ep58 issuance entry 但 issuance 檔不存在；不得渲染')
const issuance = issuanceExists ? readEp('research-mainline-shadow-issuance.json') : null
let researchStateError = null
try { checkResearchMainlineStrategyState(PODCAST_DIR, 'ep58') } catch (error) {
  // 只有「index 完全沒有 ep58」可以降成 UNISSUED 草稿；已登記卻驗不過一律停。
  if (indexEntry) throw error
  researchStateError = error.message
}
const processSettlement = !issuance && indexEntry?.settlement_ref
  ? read(path.join(PODCAST_DIR, indexEntry.settlement_ref.path)) : null
ensure(issuance || processSettlement?.status === 'MISSED_ISSUANCE' || (!indexEntry && researchStateError), '研究主線狀態不明；不得退回 scanner Q1')
if (issuance) {
  ensure(sha(issuancePath) === indexEntry.issuance_ref.sha256, 'index issuance_ref sha 與 current issuance bytes 不一致')
  ensure(issuance.episode === 'ep58' && issuance.status === 'FROZEN' && issuance.evidence_as_of === AS_OF, 'EP58 Q1 issuance episode/status/date mismatch')
  ensure(issuance.execution.entry_date === nextStart, 'issuance entry_date 與觀察窗不一致')
}
const q1Calls = (issuance?.calls ?? []).filter((call) => call.kind === 'STOCK').map((call) => {
  const proof = evidence.get(String(call.stock_id))
  ensure(proof?.name === call.name, 'Q1 missing official evidence')
  ensure(Math.abs(proof.metrics.adjusted_return_pct - call.prior_week_return_pct) < 0.00001, 'Q1 return differs from source')
  return { stock_id: String(call.stock_id), name: call.name, market: proof.market, industry: proof.industry, status: '埋伏', quadrant: 1, sourceArray: 'research-mainline-shadow-issuance.calls', foreign_lots: proof.metrics.foreign_lots, trust_lots: proof.metrics.trust_lots, adjusted_return_pct: proof.metrics.adjusted_return_pct, evidence: proof, researchCall: call }
})
const q1PolicyVersion = issuance?.policy_ref?.version ?? null
if (q1Calls.length) ensure(['research-mainline-shadow-v1', 'research-mainline-shadow-v2'].includes(q1PolicyVersion), 'Q1 STOCK policy 版本未知，不得套用週一開盤')
const q1State = issuance ? (q1Calls.length ? 'ISSUED' : 'CASH') : processSettlement ? 'MISSED_ISSUANCE' : 'UNISSUED'
// 漏發是流程狀態，不是研究選擇「空手」。公開文案只能說未發行，不能說埋伏 0 檔。
const q1NotIssued = q1State === 'UNISSUED' || q1State === 'MISSED_ISSUANCE'
const q1PolicyRef = issuance?.policy_ref ?? researchIndex?.active_policy_ref ?? null
const q1EntryClock = q1PolicyRef && read(path.join(PODCAST_DIR, q1PolicyRef.path)).cadence?.execution_timing === 'FIRST_TRADING_DAY_OPEN'
  ? 'first-trading-day-open'
  : 'Monday-open'
const q1Research = {
  lane: 'research_mainline',
  state: q1State,
  verified_empty: q1State === 'CASH',
  issuance_ref: indexEntry?.issuance_ref ?? null,
  process_settlement_ref: processSettlement ? indexEntry.settlement_ref : null,
  index_entry: indexEntry ? { episode: indexEntry.episode, cohort_kind: indexEntry.cohort_kind, sequence: indexEntry.sequence, selection_date: indexEntry.selection_date } : null,
  scanner_main_ranking_not_public: { codes: scan.main_ranking.map((row) => String(row.stock_id)), note: 'A3 scanner Q1 是已停用策略的研究軌跡，只留內部；不回填公開 Q1（card-format-system §4.1 榜單來源 v3）。' },
  release_blocker: q1State === 'UNISSUED'
    ? `ep58/research-mainline-shadow-issuance.json 不存在、research-mainline index 無 ep58 entry（${researchStateError}）。這是「未發行」，不是「已驗證空手」；漏發只能在 2026-09-25 23:59:59 後由 record-research-mainline-missed.mjs 登記，登記後重跑本 renderer 才是 release 版。`
    : null,
}
const selected = [...q1Calls, ...scannerQ2Q4]
ensure(new Set(selected.map((row) => row.stock_id)).size === selected.length, '正式四格重複股')
const quadrantCounts = [1, 2, 3, 4].map((quadrant) => selected.filter((row) => row.quadrant === quadrant).length)
const emptyQuadrants = quadrantCounts.flatMap((count, index) => count ? [] : [index + 1])
const releaseOnlyAbsent = () => RELEASE_ONLY.every((name) => !fs.existsSync(path.join(EP_DIR, name)))
ensure(releaseOnlyAbsent(), `ep58 已有 ${RELEASE_ONLY.filter((name) => fs.existsSync(path.join(EP_DIR, name))).join('、')}；已凍結的集數不得用本草稿 renderer 重畫`)
// 這是草稿，不是發行：drafted_at 只記真實出卡時間，不沿用、不改寫 canonical frozen 的 issued。
const draftedAt = new Date().toISOString()
ensure(Date.parse(draftedAt) < Date.parse(`${nextStart}T09:00:00+08:00`), '草稿必須在次週開盤前產出，禁止回填時間')

// ── 5. 契約與凍結（Q2–Q4 沿用 EP56 profile snapshot；Q1 只在 ISSUED 時建契約）──
const profileRef = lock.scoring_population.source_contract_snapshot
const populationRef = lock.scoring_population.source_published_snapshot
const priorContracts = read(path.join(PODCAST_DIR, profileRef.path))
const profiles = { 1: q1PolicyVersion === 'research-mainline-shadow-v2' ? 'research-mainline-shadow-v2.ambush@1' : 'research-mainline-shadow-v1.ambush@1', 2: 'quadrants-v2.q2-no-chase@2', 3: 'quadrants-v2.q3-flow-out@1', 4: 'quadrants-v2.q4-divergence-avoid@3' }
const snapshots = Object.fromEntries([2, 3, 4].map((quadrant) => {
  const id = profiles[quadrant]
  ensure(priorContracts.profile_snapshots[id], `缺原 profile ${id}`)
  return [id, structuredClone(priorContracts.profile_snapshots[id])]
}))
if (q1Calls.length) {
  const threshold = q1PolicyVersion === 'research-mainline-shadow-v2' ? RESEARCH_MAINLINE_SETTLEMENT_THRESHOLD_V2 : RESEARCH_MAINLINE_SETTLEMENT_THRESHOLD
  snapshots[profiles[1]] = { direction: 'research_mainline_settlement', metric: threshold.metric, threshold: structuredClone(threshold), tie_policy: 'research_mainline_policy', large_hit_policy: 'none', policy_ref: issuance.policy_ref, issuance_ref: indexEntry.issuance_ref }
}
const stance = { 1: '值得埋伏', 2: '已發動 · 追高別上', 3: '流出要避', 4: '看戲別當佈局' }
const sourceStatus = (row) => {
  if (row.quadrant === 1) return 'research_mainline_ambush'
  if (row.status.includes('衰退')) return 'continuation_decay'
  if (row.status.includes('流出要避')) return 'flow_out_avoid'
  if (row.status.includes('看戲別當佈局')) return 'divergence_watch_only'
  if (row.status.includes('新訊號')) return 'new_signal'
  if (row.status.includes('續訊號')) return 'continuation'
  throw new Error(`${row.stock_id} unknown source status: ${row.status}`)
}
const window = { start: nextStart, end: nextEnd }
const windowNote = `觀察窗 ${observationSessions.length} 個交易日；${dateStamp(NEXT_MONDAY)} ${holidayName(NEXT_MONDAY)}休市（TWSE holidaySchedule sha256=${sha(holidayPath)}）`
const hybridAuthority = q1State === 'UNISSUED' ? null : {
  contract_version: HYBRID_QUADRANT_SELECTION_CONTRACT,
  copy_bindings: {
    cover_kicker: { metric: 'both_markets_advancing_share_pct', value: advanceShare },
    cover_non_q1_count: { metric: 'hybrid_roster_non_q1_count', value: scannerQ2Q4.length },
    cover_q1_count: { metric: 'hybrid_roster_q1_count', value: q1Calls.length },
  },
  q1: { lane: 'research_mainline', capacity: 2, stock_ids: q1Calls.map((row) => row.stock_id), cash_slots: 2 - q1Calls.length, issuance_ref: indexEntry.issuance_ref, policy_ref: issuance?.policy_ref ?? researchIndex.active_policy_ref,
    ...(processSettlement ? { process_settlement_ref: indexEntry.settlement_ref } : {}) },
  q2_q4: { lane: 'formal_scanner', stock_ids_by_quadrant: Object.fromEntries([2, 3, 4].map((q) => [`q${q}`, scannerQ2Q4.filter((row) => row.quadrant === q).map((row) => row.stock_id)])), finalization_ref: { path: 'ep58/selection-finalization.json', sha256: sha(path.join(EP_DIR, 'selection-finalization.json')) } },
}
const contracts = {
  schema_version: 'forecast-contracts-v2', episode: EPISODE, drafted_at: draftedAt, parent_population: 'published-calls.json',
  note: `DRAFT：不是 ep58/forecast-contracts.json，只是本卡草稿投影。Q2–Q4 沿用原開獎尺；Q1 ${q1State === 'ISSUED' ? '採本輪研究 issuance' : `${q1State}（無 Q1 契約）`}；${windowNote}。製作時間為真實出卡時間。`,
  reveal_profile_source: profileRef, reveal_population_source: populationRef,
  window, benchmark: `profile_specific: research Q1 ${q1EntryClock} absolute return band; Q2-Q3 excess return; Q4 absolute total-return band`,
  evaluation_order: ['data_pending', 'invalidation', 'threshold', 'large_hit_upgrade'],
  large_hit_rule: 'hit 且 |excess| >= 10pp → 公開 verdict 由「中」升「大中」；profile none 不適用',
  profile_snapshots: snapshots,
  selection_policy: { lane: 'hybrid_research_q1_scanner_q234', q1_research_issuance: q1Research, hybrid_selection_authority: hybridAuthority, policy_snapshot: scan.selection_policy, selection_snapshot_sha256: scan.selection_snapshot_sha256, selected_prefix_preflight: { path: 'ep58/selection-preflight.json', sha256: sha(path.join(EP_DIR, 'selection-preflight.json')), gate: receipt.gate, as_of_date: receipt.as_of_date }, finalization: { path: 'ep58/selection-finalization.json', sha256: sha(path.join(EP_DIR, 'selection-finalization.json')) }, q2_entry_policy: scan.q2_entry_policy, q2_entry_baseline: scan.q2_entry_baseline, q2_entry_review_eligible: scan.metadata.q2_entry_review_eligible },
  post_result_adjudication: null,
  contracts: selected.map((row) => ({ call_id: `${EPISODE}-${row.stock_id}`, contract_profile: profiles[row.quadrant], stance: stance[row.quadrant], selection_snapshot: row.quadrant === 1 ? { nomination_source: 'research_mainline', price_lane: row.researchCall.price_lane, prior_week_return_pct: row.researchCall.prior_week_return_pct, chips_role: 'risk_only', chips_nomination_authority: false } : row.quadrant === 2 ? { entry_class: row.evidence.gates.quadrant_1_2.entry_class, rule_id: row.evidence.gates.quadrant_1_2.q2_entry_gate.rule_id, passed: true, raw_return_pct: row.evidence.metrics.raw_return_pct } : row.quadrant === 3 ? { ...scan.quadrant_semantics.q3, excess_pct_points_at_issue: row.evidence.metrics.excess_pct_points } : null })),
  reveal_episode: null,
  reveal_episode_note: '開獎集由 episode-registry rollover 決定，不在此預填。',
}
const draftRoster = {
  episode: EPISODE, drafted_at: draftedAt, status: 'DRAFT — 未凍結、未發行、未發布',
  canonical_frozen_calls: null,
  canonical_frozen_calls_note: 'ep58 尚未凍結；frozen-calls.json 由雙方簽收後的 freeze 步驟產生，本 renderer 不寫。',
  note: `四格依序 ${quadrantCounts.join('／')} 檔；Q1 ${q1State}；Q2–Q4 exact bind final scanner。卡③與卡④同名單，卡③不重複計分。${windowNote}。`,
  q1_research_issuance: q1Research,
  hybrid_selection_authority: hybridAuthority,
  roster_source: { path: 'ep58/biaotai-scan.json', sha256: sha(path.join(EP_DIR, 'biaotai-scan.json')), mapping: { main_ranking: 'legacy_q1_not_public', expressed_ranking: 'q2', flow_out_ranking: 'q3', divergence_ranking: 'q4' }, selection_policy: scan.selection_policy, quadrant_semantics: scan.quadrant_semantics },
  price_anchor_date: AS_OF, reveal_episode: null, groups: selected.map((row) => row.name),
  calls: selected.map((row) => ({ call_id: `${EPISODE}-${row.stock_id}`, code: row.stock_id, group: row.name, unit: 'stock', named_constituents: [`${row.stock_id} ${row.name}`], direction: stance[row.quadrant], quadrant: row.quadrant, window, contract_profile: profiles[row.quadrant], source_status: row.status, source_status_code: sourceStatus(row), issuance_qualifiers: sourceStatus(row) === 'continuation_decay' ? ['buy_flow_decay_below_50pct'] : [], threshold: { profile_ref: `forecast-contracts.json profile_snapshots[${profiles[row.quadrant]}]` }, benchmark: row.quadrant === 1 ? `${q1PolicyVersion === 'research-mainline-shadow-v2' ? '首個交易日' : '週一'}開盤至週五收盤個股還原總報酬` : row.quadrant === 4 ? '個股還原總報酬，不扣大盤' : 'TAIEX 發行量加權股價報酬指數（TWSE MI_INDEX type=IND）', signals: [{ family: '外資', stance: `${row.foreign_lots} 張（五日加總）`, source: 'biaotai-scan.json evidence.metrics' }, { family: '投信', stance: `${row.trust_lots} 張（五日加總）`, source: '同上' }, { family: '價格', stance: `${row.adjusted_return_pct}%（含除權息）`, source: 'biaotai-scan.json evidence.price' }], invalidation_policy: '只依事前 contract_profile 與固定窗口開獎，不依後見敘事改尺。', spoken_evidence: 'ep58/下週族群風向/EP58-下週族群風向.html#quadrant-ranking' })),
}
const disclosure = deriveQ4Disclosure(PODCAST_DIR, { asOf: AS_OF, beforeEpisode: EPISODE })
// Preview cannot combine unverified-publication trials with historical results.
// Keep historical_record untouched for audit; this is not a release disclosure.
disclosure.card_copy = `④ 歷史 ${disclosure.historical_record.published_count} 筆：${disclosure.historical_record.hit_count} 中、${disclosure.historical_record.tie_count} 平手、${disclosure.historical_record.miss_count} 失準。`
const generated = Object.fromEntries(['definition-lock.json', 'verdicts.computed.json', 'scoring-population.json', 'market-pack.json', 'biaotai-scan.json', 'selection-first-pass.json', 'selection-preflight.json', 'selection-finalization.json', 'selection-source-correction.json', 'superseded/selection-finalization-g1.json', 'superseded/selection-preflight-g1.json', 'superseded/selection-first-pass-g1.json.gz'].map((name) => [name, sha(path.join(EP_DIR, name))]))
generated[publicationConfirmationRel] = sha(path.join(PODCAST_DIR, publicationConfirmationRel))
generated[lock.scoring_population.source_published_snapshot.path] = sha(path.join(PODCAST_DIR, lock.scoring_population.source_published_snapshot.path))
generated['下週族群風向/twse-holiday-schedule.json'] = sha(holidayPath)
if (issuance) {
  generated['research-mainline-shadow-issuance.json'] = sha(issuancePath)
  generated[path.basename(issuance.policy_ref.path)] = issuance.policy_ref.sha256
}
if (processSettlement) {
  generated['research-mainline-shadow-settlement.json'] = indexEntry.settlement_ref.sha256
  generated[path.basename(researchIndex.active_policy_ref.path)] = researchIndex.active_policy_ref.sha256
}
const draftProjection = { schema_version: 'ep58-draft-roster-projection-v1', episode: EPISODE, status: 'DRAFT — 未凍結、未發行、未發布', drafted_at: draftedAt, note: '本檔只是本卡資料夾的草稿投影，供 reviewer 在 freeze 前核對；不是 frozen-calls、不是 forecast-contracts，任何 gate 不得把它當 canonical。', draft_roster: draftRoster, draft_contracts: contracts }
const position = { 1: '① 埋伏股', 2: '② 已發動', 3: '③ 雙賣風險', 4: '④ 法人分歧' }
const cardData = {
  schema_version: 1, episode: EPISODE, friday_carousel_variant: 'core4', generated_from: generated,
  q1_research_issuance: q1Research,
  ...(hybridAuthority ? { hybrid_selection_authority: hybridAuthority } : {}),
  draft: true, canonical_frozen_calls_sha256: null,
  dates: { drafted_at: draftedAt, price_start: PRICE_START, actual_start: CHIP_START, as_of: AS_OF, selection_slot_date: SLOT_DATE, prediction_start: nextStart, prediction_end: nextEnd, prediction_sessions: observationSessions, prediction_calendar_note: windowNote },
  score: { reveal_mode: 'owner-confirmed-publication', totals_public: true, source_episode: SOURCE_EPISODE, source_publication_proof: publicationProof, publication_confirmation_ref: { path: publicationConfirmationRel, sha256: generated[publicationConfirmationRel] }, source_publication_proof_note: publicationConfirmation.note, counts: verdicts.strip, baseline_counts: verdicts.baseline_strip, population_count: scoring.items.length, hit_count: hitCount, tie_count: counts.平手, scored_denominator: scoring.items.filter((item) => item.verdict !== '資料待補').length, hit_rate_pct: verdicts.hit_rate_pct, baseline_hit_rate_pct: verdicts.baseline_hit_rate_pct, items: scoring.items.map((item) => ({ ...item, return_basis: resultByCode.get(item.stock.split(' ')[0]).return_basis })) },
  ranking: selected.map((row) => ({ code: row.stock_id, name: row.name, quadrant: row.quadrant, source_array: row.sourceArray, status: row.status, market: row.market, industry: row.industry, foreign_lots: row.foreign_lots, trust_lots: row.trust_lots, adjusted_return_pct: row.adjusted_return_pct, q2_entry_class: row.quadrant === 2 ? row.evidence.gates.quadrant_1_2.entry_class : null })),
  matrix: selected.map((row) => ({ code: row.stock_id, name: row.name, quadrant: row.quadrant, source_array: row.sourceArray, status: position[row.quadrant], source_status: row.status, q1_shadow: false, scored: false, included_in_card4_ranking: true })),
  empty_quadrants: emptyQuadrants, q4_disclosure: disclosure,
  company_profile_provenance: { source_mode: scan.validation.company_profile_source_mode, source_identity_sha256: scan.validation.company_profile_source_identity_sha256, note: '當日官方公司基本資料；公開卡標明價格與籌碼截至日。' },
}
if (hybridAuthority) validateHybridQuadrantSelection({ podcastDir: PODCAST_DIR, episodeDir: EP_DIR, cardData, scan, finalization })

// ── 6. HTML（CSS 自 EP56 renderer derive，§4.5 DESIGN LOCK）──────────────────
const kicker = `週${zhWeekday(AS_OF)}兩市${advanceShare < 50 ? '僅' : ''} ${Math.round(advanceShare)}% 上漲之後`
const verdictClasses = { 大中: 'big', 中: 'hit', 失準: 'miss', 平手: 'tbd' }
const revealRows = revealItems.map((item) => {
  // Q1 的週一開盤報酬不能配前週五收盤的超額尺，兩種 clock 分開標。
  const detail = item.return_basis === 'monday_open_to_friday_close_total_return'
    ? '週一開盤至週五收盤'
    : `${item.excess_pct_points >= 0 ? '領先' : '落後'}大盤 ${Math.abs(item.excess_pct_points).toFixed(1)} 個百分點`
  return `<tr data-call-count="1" data-stock-code="${item.code}" data-verdict="${verdictClasses[item.verdict]}"><td>${escape(item.name)} ${item.code}<span class="mini">${escape(item.slot)}</span></td><td class="actual">${item.return_pct >= 0 ? '漲' : '跌'} ${Math.abs(item.return_pct).toFixed(1)}%<span class="mini">${detail}</span></td><td class="verdict"><span class="pill p-${verdictClasses[item.verdict]}">${item.verdict}</span></td></tr>`
}).join('\n')
const scoreStrip = Object.entries(counts).map(([label, count]) => `<div class="score-item"><span class="n ${verdictClasses[label]}">${count}</span><span class="t">${label}</span></div>`).join('')
const clockNote = mondayOpenItems.length
  ? `${mondayOpenItems.map((item) => escape(item.name)).join('、')}：${dateStamp(lock.evaluation_window.start)} 開盤 → ${dateStamp(AS_OF)} 收盤；其餘 ${closeToCloseItems.length} 檔：${dateStamp(lock.price_window.start_expected)} 收盤 → ${dateStamp(AS_OF)} 收盤`
  : `${revealItems.length} 檔：${dateStamp(lock.price_window.start_expected)} 收盤 → ${dateStamp(AS_OF)} 收盤`
const clockFooter = clockNote.split('；').map(part => `<span>${part}</span>`).join('')
const countBand = quadrantCounts.map((count, index) => `${['①', '②', '③', '④'][index]} ${index === 0 && q1NotIssued ? '未發行' : count}`).join(' · ')
const countNote = quadrantCounts.map((count, index) => `${['①', '②', '③', '④'][index]} ${index === 0 && q1NotIssued ? '未發行' : `${count} 檔`}`).join('・')
const matrixRows = selected.map((stock) => `<tr data-stock-code="${stock.stock_id}" data-scored="false"><td>${escape(stock.name)} ${stock.stock_id}<span class="sub">${escape(stock.industry)}・${escape(stock.market)}</span></td><td style="color:${stock.foreign_lots > 0 ? 'var(--orange)' : 'var(--gloss)'}">${lots(stock.foreign_lots)}</td><td style="color:${stock.trust_lots > 0 ? 'var(--orange)' : 'var(--gloss)'}">${lots(stock.trust_lots)}</td><td style="color:${stock.adjusted_return_pct > 0 ? 'var(--orange)' : 'var(--gloss)'}">${signed(stock.adjusted_return_pct)}%</td><td class="nature">${position[stock.quadrant]}</td></tr>`).join('')
const quadrantMeta = [
  ['① 埋伏股', '值得埋伏', ''],
  ['② 法人買＋價已噴', '已發動 · 追高別上', 'gold'],
  ['③ 外資投信雙賣＋股價貼近大盤', '雙賣，流出要避', 'grey'],
  ['④ 外資投信對做／背離', '看戲別當佈局', 'brown'],
]
const quadrants = quadrantMeta.map(([label, title, css], index) => {
  const stocks = selected.filter((stock) => stock.quadrant === index + 1)
  const stockRows = stocks.map((stock) => `<div class="q-stock" data-stock-code="${stock.stock_id}" data-source-status="${escape(stock.status)}"><div class="q-head"><span><span class="q-name">${escape(stock.name)}</span> <span class="q-code">${stock.stock_id}</span><span class="q-tag">${escape(stock.status)}</span></span><span class="q-price" style="color:${stock.adjusted_return_pct >= 0 ? 'var(--orange)' : '#B9AE9C'}">${signed(stock.adjusted_return_pct)}%</span></div></div>`).join('')
  const q4Disclosure = index === 3 && stocks.length && disclosure.card_copy ? `<div class="q-disclosure">${escape(disclosure.card_copy)}</div>` : ''
  return `<article class="quad ${css}" data-quadrant="${index + 1}"><div class="quad-label"><span class="dot"></span>${label}</div><h3>${title}</h3>${stockRows}${q4Disclosure}</article>`
}).join('')
const coverSub = q1NotIssued
  ? `下週 ${selected.length} 檔看發動與風險；<br><span class="o">埋伏格本週未發行</span>。`
  : `下週 ${selected.length} 檔，<span class="o">埋伏 ${q1Calls.length} 檔</span>；<br>其餘 ${scannerQ2Q4.length} 檔看發動與風險。`
const rankingTitle = q1NotIssued ? `埋伏格 <span class="o">本週未發行</span>` : `埋伏格 <span class="o">${q1Calls.length} 檔</span>`
const top = (page) => `<div class="top"><span class="brand">韭菜之聲 EP.58 · 下週族群表態</span><span class="pg">截至 ${dateStamp(AS_OF)} · ${page}/4</span></div>`
const html = `<!doctype html>
<html lang="zh-Hant" data-carousel-variant="core4" data-delivery-state="rendered-q1-${q1State.toLowerCase()}-awaiting-independent-review" data-drafted-at="${draftedAt.slice(0, 10)}" data-draft="true" data-release-ready="false">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>EP58 下週族群表態</title>
<style>
@import url('https://fonts.googleapis.com/css2?family=Noto+Serif+TC:wght@700;900&family=Noto+Sans+TC:wght@500;700;900&display=swap');
@font-face{font-family:'Gloock';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/Gloock-Regular.ttf')}
@font-face{font-family:'PlexMono';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/IBMPlexMono-Regular.ttf')}
@font-face{font-family:'PlexMonoB';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/IBMPlexMono-Bold.ttf')}
:root{--cream:#F4EEE1;--ink:#23201B;--orange:#F0501C;--micro:#A99A86;--gloss:#6F665B;--line:#D8CDBA;--grey:#8C8478}
*{margin:0;padding:0;box-sizing:border-box}html,body{min-width:1080px;background:var(--line)}body{font-family:'Noto Sans TC',sans-serif;padding:40px;display:flex;flex-wrap:wrap;gap:40px}
.card{width:1080px;height:1080px;overflow:hidden;position:relative;background:var(--cream);color:var(--ink)}.layer{height:100%;padding:64px 76px;position:relative;display:flex;flex-direction:column}
.top{height:30px;flex:none;display:flex;justify-content:space-between;align-items:baseline;gap:18px;position:relative;z-index:4;font-size:20px;font-weight:700;color:var(--gloss);letter-spacing:1.5px;white-space:nowrap}.top .brand{font-weight:900;color:var(--ink)}.top .pg{font-family:'PlexMonoB',monospace;font-size:20px;color:var(--orange);letter-spacing:.5px}
.wm{position:absolute;z-index:0;right:-4px;bottom:36px;font-family:'Noto Serif TC','Songti TC',serif;font-size:205px;font-weight:900;letter-spacing:16px;color:rgba(35,32,27,.045);pointer-events:none;white-space:nowrap}
.foot{height:50px;flex:none;margin-top:auto;padding-top:15px;border-top:1px solid rgba(169,154,134,.55);display:flex;justify-content:space-between;align-items:flex-start;gap:14px;position:relative;z-index:4;font-family:'PlexMono',monospace;font-size:18px;color:var(--micro);letter-spacing:.3px;white-space:nowrap}
.cover-body{position:relative;z-index:2;flex:1}.cover-kicker{margin-top:108px;font-size:34px;font-weight:900;letter-spacing:5px;color:var(--orange)}.cover-title{margin-top:22px;font-family:'Noto Serif TC','Songti TC',serif;font-size:140px;font-weight:900;line-height:1.1;letter-spacing:4px;color:var(--ink)}.cover-week{margin-top:27px;font-size:31px;font-weight:900;letter-spacing:2px;color:var(--gloss)}.cover-week .range{color:var(--orange)}.cover-sub{margin-top:37px;font-family:'Noto Serif TC','Songti TC',serif;font-size:43px;font-weight:700;line-height:1.52;letter-spacing:3px;color:#3A352D}.o{color:var(--orange)}
.inner-title{position:relative;z-index:2;margin-top:18px;font-family:'Noto Serif TC','Songti TC',serif;font-size:48px;font-weight:900;line-height:1.22;letter-spacing:8px}
.score{position:relative;z-index:2;display:flex;gap:24px;align-items:baseline;margin-top:20px}.score-item{display:flex;gap:7px;align-items:baseline;white-space:nowrap}.score-item .n{font-family:'Gloock',serif;font-size:48px;line-height:1}.score-item .n.big{color:var(--orange)}.score-item .n.miss{color:var(--grey)}.score-item .t{font-size:20px;font-weight:900;color:var(--gloss)}.strip-note{font-family:'Gloock',serif;font-size:27px;color:var(--orange)}
.open-table{position:relative;z-index:2;width:100%;border-collapse:collapse;margin-top:16px;table-layout:fixed}.open-table col:nth-child(1){width:44%}.open-table col:nth-child(2){width:56%}.open-table th{padding:0 5px 9px;border-bottom:2px solid var(--line);font-size:20px;font-weight:700;color:var(--gloss);text-align:left}.open-table th:last-child{text-align:right}.open-table td{padding:14px 5px;border-bottom:1px solid var(--line);vertical-align:middle;font-size:25px;font-weight:700;line-height:1.2}.open-table td.actual{font-weight:900}.open-table td.verdict{text-align:right}.mini{display:block;margin-top:4px;font-size:20px;font-weight:500;color:var(--gloss)}.pill{display:inline-block;min-width:76px;padding:5px 10px;border-radius:18px;text-align:center;font-size:22px;font-weight:900;letter-spacing:.5px}.p-big{background:var(--orange);color:var(--cream)}.p-hit{border:2px solid var(--orange);color:var(--orange)}.p-miss{background:var(--grey);color:var(--cream)}.p-tbd{border:2px solid var(--line);color:var(--gloss)}
.trial-note{position:relative;z-index:2;margin-top:18px;padding:14px 18px;border-left:6px solid var(--orange);background:rgba(240,80,28,.07);font-size:23px;line-height:1.5;font-weight:500;color:#3A352D}.trial-note b{font-weight:900;color:var(--orange)}
.clock-note{position:relative;z-index:2;margin-top:17px;font-family:'Noto Sans TC',sans-serif;font-size:17px;line-height:1.65;font-weight:500;color:var(--gloss)}
.open-table col:nth-child(1){width:34%}.open-table col:nth-child(2){width:47%}.open-table col:nth-child(3){width:19%}.reveal-foot{height:auto;display:block;white-space:normal;line-height:1.6;font-size:17px}.reveal-foot span{display:block}.open-table td{padding-top:22px;padding-bottom:22px}
.dark{background:var(--ink);color:var(--cream)}.dark .top .brand,.dark .inner-title{color:var(--cream)}.dark .wm{color:rgba(244,238,225,.05)}.inner-note{position:relative;z-index:2;margin-top:12px;font-size:20px;line-height:1.5;color:var(--gloss)}
.matrix{position:relative;z-index:2;width:100%;border-collapse:collapse;margin-top:26px;table-layout:fixed}.matrix col:nth-child(1){width:28%}.matrix col:nth-child(2),.matrix col:nth-child(3){width:17%}.matrix col:nth-child(4){width:16%}.matrix col:nth-child(5){width:22%}.matrix th{padding:0 4px 14px;border-bottom:2px solid var(--line);font-size:20px;color:var(--gloss);text-align:right}.matrix td{padding:19px 4px;border-bottom:1px solid var(--line);font-size:23px;font-weight:900;text-align:right}.matrix td:first-child,.matrix th:first-child{text-align:left}.matrix .sub{display:block;margin-top:6px;font-size:18px;font-weight:500;color:var(--gloss)}.matrix .nature{font-size:18px;line-height:1.3}
.dark .inner-title{font-size:46px;letter-spacing:7px}.register-note{position:relative;z-index:2;margin-top:12px;font-family:'PlexMono',monospace;font-size:20px;line-height:1.4;color:#B9AE9C}.quad-list{position:relative;z-index:2;margin-top:30px;display:grid;grid-template-columns:1fr 1fr;grid-template-rows:280px 280px;gap:26px 28px}.quad{height:280px;padding-left:18px;border-left:4px solid var(--orange)}.quad.gold{border-left-color:#C9A24B}.quad.grey{border-left-color:#B7AE9F}.quad.brown{border-left-color:#8C4A3B}.quad-label{display:flex;align-items:center;gap:8px;font-family:'PlexMonoB',monospace;font-size:15px;color:#B9AE9C;letter-spacing:.2px}.dot{width:10px;height:10px;flex:none;background:var(--orange)}.gold .dot{background:#C9A24B}.grey .dot{background:#B7AE9F}.brown .dot{background:#8C4A3B}.quad h3{margin-top:12px;font-family:'Noto Serif TC',serif;font-size:27px;line-height:1.3;letter-spacing:2px}.q-stock{padding:18px 0 13px;border-bottom:1px solid rgba(216,205,186,.2)}.q-stock:last-of-type{border-bottom:0}.q-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px}.q-name{font-family:'Noto Serif TC',serif;font-size:28px;font-weight:900;white-space:nowrap}.q-code{font-family:'PlexMono',monospace;font-size:13px;color:#B9AE9C}.q-price{font-family:'Gloock',serif;font-size:27px;white-space:nowrap;color:var(--cream)}.q-tag{display:inline-block;margin-left:6px;padding:2px 7px;border:1.5px solid #C9A24B;border-radius:12px;font-size:12px;font-weight:900;color:#C9A24B;white-space:nowrap}.q-disclosure{margin-top:14px;font-size:15px;font-weight:700;line-height:1.4;color:#B9AE9C}.dark .foot{border-top-color:rgba(216,205,186,.25)}
</style></head><body data-subject="macro">
<section class="card" data-role="cover"><div class="layer">${top(1)}<div class="cover-body"><div class="cover-kicker">${kicker}</div><h1 class="cover-title">下週<br>誰先表態？</h1><div class="cover-week">下週＝<span class="range">${dateStamp(nextStart)}–${dateStamp(nextEnd)}</span></div><p class="cover-sub">${coverSub}</p></div><div class="wm">表態</div><div class="foot"><span>觀念分享 · 非投資建議</span><span>四象限看位置，不是買進排序</span></div></div></section>
<section class="card" data-role="opening" data-reveal-mode="owner-confirmed-publication" data-source-publication-proof="${publicationProof}"><div class="layer">${top(2)}<h2 class="inner-title">上週 ${revealItems.length} 檔，<span class="o">這週對答案</span></h2><div class="score">${scoreStrip}</div><table class="open-table"><colgroup><col><col><col></colgroup><thead><tr><th>${SOURCE_EPISODE} 上週判斷</th><th>${lock.evaluation_window.start.slice(5).replace(/^0/, '').replace('-', '/')}–${AS_OF.slice(5).replace(/^0/, '').replace('-', '/')} 本週實際</th><th>判定</th></tr></thead><tbody>${revealRows}</tbody></table><div class="wm">開獎</div><div class="foot reveal-foot">${clockFooter}<span>依原卡判定 · 漲跌幅已納入除權息</span></div></div></section>
<section class="card" data-role="matrix" data-retrospective="true"><div class="layer">${top(3)}<h2 class="inner-title">下週 <span class="o">${selected.length} 檔</span>｜本週籌碼</h2><p class="inner-note">${countNote}｜以下為已發生資料<br>籌碼：${dateStamp(CHIP_START)}–${dateStamp(AS_OF)}<br>週報酬：${dateStamp(PRICE_START)}收盤–${dateStamp(AS_OF)}收盤</p><table class="matrix"><colgroup><col><col><col><col><col></colgroup><thead><tr><th>代表股</th><th>外資</th><th>投信</th><th>週報酬</th><th>位置</th></tr></thead><tbody>${matrixRows}</tbody></table><div class="wm">籌碼</div><div class="foot"><span>上市／上櫃普通股 · 單位：張</span><span>${countBand}</span></div></div></section>
<section class="card dark" data-role="quadrants"><div class="layer">${top(4)}<h2 class="inner-title">${rankingTitle}</h2><p class="register-note">觀察週 <span data-date="${nextStart}"></span>–<span data-date="${nextEnd}"></span>，共 ${observationSessions.length} 個交易日｜下集逐檔回看。<br>${dateStamp(NEXT_MONDAY)} ${holidayName(NEXT_MONDAY)}休市｜格內百分比為本週已發生報酬。</p><div class="quad-list" id="quadrant-ranking">${quadrants}</div><div class="wm">表態</div><div class="foot"><span>下週 ${selected.length} 檔 · 四象限觀察</span><span>觀念分享 · 非投資建議</span></div></div></section>
<script>document.querySelectorAll('[data-date]').forEach((node)=>{const day=node.dataset.date;const weekday=new Date(day+'T00:00:00Z').toLocaleDateString('en',{weekday:'short',timeZone:'UTC'});node.textContent=day+'('+weekday+')';});</script></body></html>`

// ── 7. Render（staging → QA → 原子 promote）────────────────────────────────
const OUT = fs.mkdtempSync(path.join(DIR, '.shot-stage-'))
const htmlPath = path.join(OUT, 'EP58-下週族群風向.html')
fs.writeFileSync(htmlPath, html)
const names = ['EP58-下週族群風向-01-封面.png', 'EP58-下週族群風向-02-上週開獎.png', 'EP58-下週族群風向-03-籌碼矩陣.png', 'EP58-下週族群風向-04-排行.png']
let browser
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true })
  const page = await browser.newPage({ viewport: { width: 1200, height: 1200 }, deviceScaleFactor: 1 })
  await page.goto(`file://${htmlPath}`, { waitUntil: 'networkidle' })
  await page.evaluate(async () => {
    for (const font of ['900 140px "Noto Serif TC"', '900 48px "Noto Serif TC"', '700 43px "Noto Serif TC"', '900 34px "Noto Sans TC"', '500 20px "Noto Sans TC"', '48px Gloock', '20px PlexMonoB', '18px PlexMono']) await document.fonts.load(font)
    await document.fonts.ready
  })
  const fontsLoaded = await page.evaluate(() => ['Noto Serif TC', 'Noto Sans TC', 'Gloock', 'PlexMono', 'PlexMonoB'].map((family) => [family, document.fonts.check(`20px "${family}"`)]))
  const generic = await page.evaluate(GENERIC_QA_FN)
  const errors = evaluateGeneric(generic, { expectSize: 1080, checkBalance: false, checkColorRhythm: true })
  for (const [family, ok] of fontsLoaded) if (!ok) errors.push(`字型未載入：${family}`)
  const actual = await page.evaluate(() => ({
    roles: [...document.querySelectorAll('.card')].map((card) => card.dataset.role),
    scoreStripCount: document.querySelectorAll('[data-score], .score, .strip-note').length,
    trialMode: document.querySelector('[data-role="opening"]').dataset.revealMode,
    trialNote: document.querySelector('[data-role="opening"] .trial-note')?.innerText ?? '',
    openingText: document.querySelector('[data-role="opening"]').innerText,
    openingPills: document.querySelectorAll('[data-role="opening"] .pill').length,
    rows: [...document.querySelectorAll('[data-call-count]')].map((el) => ({ code: el.dataset.stockCode, count: Number(el.dataset.callCount), verdict: el.dataset.verdict })),
    revealDetails: [...document.querySelectorAll('[data-call-count] .actual .mini')].map((el) => el.textContent),
    coverTitle: document.querySelector('h1').innerText.replace(/\s/g, ''),
    coverKicker: document.querySelector('.cover-kicker').innerText.trim(),
    coverHighlights: [...document.querySelectorAll('[data-role="cover"] .cover-sub .o')].map((el) => el.innerText.trim()),
    matrix: [...document.querySelectorAll('[data-role="matrix"] [data-stock-code]')].map((el) => el.dataset.stockCode),
    ranking: [...document.querySelectorAll('.q-stock')].map((el) => el.dataset.stockCode),
    quadrantCounts: [...document.querySelectorAll('[data-quadrant]')].map((el) => el.querySelectorAll('.q-stock').length),
    forbiddenStructures: document.querySelectorAll('[data-quadrant] .rule, .q-cash, .q-sig, .quad-take, .ruling-disclosure, .q-peer').length,
    releaseReady: document.documentElement.dataset.releaseReady,
    bodyText: document.body.innerText,
    quadrantText: document.querySelector('[data-role="quadrants"]').innerText,
  }))
  if (!isDeepStrictEqual(actual.roles, ['cover', 'opening', 'matrix', 'quadrants'])) errors.push('fixed core4 role order mismatch')
  if (actual.scoreStripCount !== 1 || actual.openingPills !== revealItems.length) errors.push('卡② 必須完整呈現五檔判定與一組合計')
  if (actual.trialMode !== 'owner-confirmed-publication' || actual.trialNote !== '') errors.push('卡② 必須使用本人確認的原卡母體，不放製作備註')
  if ((q1NotIssued ? /試算|待核對|未發布|沒有發布|從未公開|未公開/u : /未發行|試算|待核對|未發布|沒有發布|從未公開|未公開/u).test(actual.bodyText)) errors.push('public copy 不得塞入製作缺件或猜測發布狀態')
  if (!isDeepStrictEqual(actual.rows, revealItems.map((item) => ({ code: item.code, count: 1, verdict: verdictClasses[item.verdict] })))) errors.push('rendered reveal rows differ from frozen population')
  if (actual.revealDetails.filter((text) => text.includes('週一開盤')).length !== mondayOpenItems.length) errors.push('reveal clock label count mismatch')
  if (actual.coverTitle !== '下週誰先表態？') errors.push('fixed cover headline changed')
  const kickerGlyphs = [...actual.coverKicker.replace(/\s+/g, '')]
  if (!actual.coverKicker.endsWith('之後') || !/\d/.test(actual.coverKicker) || kickerGlyphs.length > 14) errors.push('kicker 半鎖公式不符')
  if (actual.coverHighlights.length !== 1) errors.push('封面副標橘色短語必須恰好一個')
  if (!isDeepStrictEqual(actual.matrix, selected.map((row) => row.stock_id)) || !isDeepStrictEqual(actual.ranking, actual.matrix)) errors.push('rendered roster differs from canonical')
  if (!isDeepStrictEqual(actual.quadrantCounts, quadrantCounts)) errors.push('quadrant counts differ from canonical')
  if (q1NotIssued && actual.quadrantCounts[0] !== 0) errors.push('Q1 未發行卻渲染了個股')
  if (actual.forbiddenStructures !== 0) errors.push('hybrid 公開卡不得含 .rule/.q-cash/.q-sig/.quad-take/.ruling-disclosure/.q-peer')
  if (actual.releaseReady !== 'false') errors.push('data-release-ready 必須為 false')
  if (/(?:已公開|上週發的|錄後改尺|原尺：|新尺：|候選池|shadow|NO SIGNAL|CASH|(?<!平)手|每個交易日至少一方買超|±3%)/u.test(actual.bodyText)) errors.push('public copy contains a forbidden process/publication/threshold claim')
  if (/(勝率|命中率|\d+ 中／\d+ 檔)/u.test(actual.bodyText)) errors.push('public copy 不得印勝率或中／檔合計')
  if (!actual.bodyText.includes(disclosure.card_copy)) errors.push('卡④缺 Q4 歷史揭露句')
  const receipt = {
    status: errors.length ? 'FAIL' : q1State === 'UNISSUED' ? 'DRAFT_RENDERED_Q1_UNISSUED_RELEASE_BLOCKED' : 'DRAFT_RENDERED_PENDING_MUTUAL_REVIEW',
    draft: true, release_ready: false, generated_at: new Date().toISOString(), source_hashes: generated,
    canonical_frozen_calls: null, release_only_files_absent: RELEASE_ONLY,
    card2_reveal_mode: 'owner-confirmed-publication',
    source_publication_proof: publicationProof, publication_confirmation: publicationConfirmationRel, market_as_of: AS_OF, market_advancing_share_pct: advanceShare,
    q1_research_issuance: q1Research, observation_window: { ...window, sessions: observationSessions, note: windowNote },
    trial_counts_internal_not_public: counts, trial_hit_rate_internal_not_public: rate, rows: revealItems, fonts_loaded: Object.fromEntries(fontsLoaded), generic, actual: { ...actual, bodyText: undefined, quadrantText: undefined }, errors,
    blockers: [
      ...(q1State === 'UNISSUED' ? [q1Research.release_blocker] : []),
      '尚未 freeze：frozen-calls／forecast-contracts／published-calls 須在雙方簽收當版後由 freeze 步驟產生。',
      '本 renderer 的 render-qa 只驗渲染，不取代 check-card-qa、公開版本存證與跨模型驗收。',
    ],
  }
  fs.writeFileSync(path.join(OUT, 'render-qa.json'), jsonBytes(receipt))
  ensure(errors.length === 0, `render QA failed: ${errors.join(' | ')}`)
  fs.mkdirSync(REVIEW_DIR, { recursive: true })
  for (const [index, name] of names.entries()) {
    await page.evaluate((activeIndex) => {
      document.body.style.padding = '0'; document.body.style.display = 'block'
      document.querySelectorAll('.card').forEach((card, i) => { card.style.display = i === activeIndex ? 'block' : 'none' })
      window.scrollTo(0, 0)
    }, index)
    await page.screenshot({ path: path.join(OUT, name), clip: { x: 0, y: 0, width: 1080, height: 1080 } })
    await page.evaluate(() => { document.body.style.zoom = String(240 / 1080) })
    await page.screenshot({ path: path.join(REVIEW_DIR, name.replace('.png', '-240.png')), clip: { x: 0, y: 0, width: 240, height: 240 } })
    await page.evaluate(() => { document.body.style.zoom = '1' })
  }
  for (const [name, expected] of Object.entries(generated)) {
    if (/^research-mainline-shadow-policy-v\d+\.json$/u.test(name)) continue
    const file = /^ep\d+\//u.test(name) ? path.join(PODCAST_DIR, name) : path.join(EP_DIR, name)
    ensure(sha(file) === expected, `source changed during render: ${name}`)
  }
  fs.writeFileSync(path.join(OUT, 'card-data.json'), jsonBytes(cardData))
  fs.writeFileSync(path.join(OUT, 'draft-roster-projection.json'), jsonBytes(draftProjection))
  const revealLine = revealItems.map((item) => `${item.name}${item.return_pct >= 0 ? '漲' : '跌'} ${Math.abs(item.return_pct).toFixed(1)}%`).join('、')
  const namesIn = (quadrant) => selected.filter((row) => row.quadrant === quadrant).map((row) => row.name).join('、')
  const quadrantLines = [
    q1Calls.length ? `第一格${namesIn(1)}：研究主線選出的埋伏股。` : q1NotIssued ? '埋伏格本週未發行。' : '埋伏格本週 0 檔。',
    namesIn(2) ? `第二格${namesIn(2)}：外資投信都在買，股價本週已經大漲，先看風險不追高。` : '',
    namesIn(3) ? `第三格${namesIn(3)}：外資投信同步賣超，股價還貼著大盤。` : '',
    namesIn(4) ? `第四格${namesIn(4)}：外資投信一買一賣，方向分歧，看戲別當佈局。` : '',
    `${selected.length} 檔是位置與風險觀察，不是買進排序。`,
  ].filter(Boolean).join('')
  const captionLines = [
    '# EP58｜下週誰先表態？', '',
    `${dateStamp(AS_OF)} 是本週最後一個交易日（${dateStamp(SLOT_DATE)} ${holidayName(SLOT_DATE)}休市），兩市 ${advanceShare.toFixed(1)}% 個股上漲。下週看 ${selected.length} 檔的法人方向與價格位置。`, '',
    quadrantLines, '',
    `上週 ${SOURCE_EPISODE} ${revealItems.length} 檔全部對答案：${revealLine}。${counts.大中} 大中、${counts.中} 中、${counts.失準} 失準、${counts.平手} 平手。`,
    `復盤價格窗：${dateStamp(lock.price_window.start_expected)} 收盤至 ${dateStamp(AS_OF)} 收盤，已計入除權息${mondayOpenItems.length ? `；${mondayOpenItems.map((item) => item.name).join('、')}依原約定用 ${dateStamp(lock.evaluation_window.start)} 開盤至 ${dateStamp(AS_OF)} 收盤` : ''}。`, '',
    `下週觀察窗：${dateStamp(nextStart)}–${dateStamp(nextEnd)}，${dateStamp(NEXT_MONDAY)} ${holidayName(NEXT_MONDAY)}休市，共 ${observationSessions.length} 個交易日；${selected.length} 檔依原方向與固定窗口逐檔回看。`, '',
    `本週籌碼為 ${dateStamp(CHIP_START)} 至 ${dateStamp(AS_OF)} 外資、投信加總；卡面週報酬為 ${dateStamp(PRICE_START)} 收盤至 ${dateStamp(AS_OF)} 收盤，均為已發生資料。`, '',
    '內容為觀念分享，非投資建議。', '',
    '#韭菜之聲 #EP58 #台股 #下週誰先表態 #每週復盤',
  ]
  fs.writeFileSync(path.join(OUT, 'caption.md'), `${captionLines.join('\n')}\n`)
  // 草稿 QA：Q2–Q4 必須 exact 等於 finalized receipt；Q1 不投影 scanner main_ranking（只記在 q1_research_issuance 內部欄）。
  // 不呼叫 validateFormalScannerProvenance：它把 receipt.q1（scanner）當 finalized roster，草稿本來就不該與它相等，強套只會逼人改 canonical。
  for (const lane of ['q2', 'q3', 'q4']) {
    ensure(isDeepStrictEqual(scan.selection_preflight.quadrants[lane].selected_stock_ids, cardData.ranking.filter((row) => row.quadrant === Number(lane.slice(1))).map((row) => row.code)), `草稿 ${lane} 與 finalized receipt 不 exact`)
  }
  ensure(cardData.ranking.every((row) => row.quadrant !== 1) === (q1Calls.length === 0), '草稿 Q1 投影與正式研究個股數不一致')
  ensure(!cardData.ranking.some((row) => scan.main_ranking.some((legacy) => String(legacy.stock_id) === row.code)), '草稿把 scanner main_ranking 投影進公開名單')
  const records = ['EP58-下週族群風向.html', 'card-data.json', 'draft-roster-projection.json', 'caption.md', 'render-qa.json', ...names].map((name) => ({ source: path.join(OUT, name), target: path.join(DIR, name) }))
  for (const { target } of records) ensure(path.dirname(target) === DIR, `renderer 只准寫本資料夾：${target}`)
  for (const { source, target } of records) fs.renameSync(source, target)
  ensure(releaseOnlyAbsent(), 'render 期間出現 frozen-calls／forecast-contracts／published-calls；renderer 不得寫')
  console.log(JSON.stringify({ status: receipt.status, draft: true, release_ready: false, canonical_frozen_calls_sha256: null, q1_state: q1State, observation_window: receipt.observation_window, rendered: names.map((name) => path.join(DIR, name)), thumbnails_240: REVIEW_DIR, source_hashes: generated, blockers: receipt.blockers }, null, 2))
} finally {
  await browser?.close()
  if (fs.existsSync(OUT)) fs.rmSync(OUT, { recursive: true, force: true })
}
