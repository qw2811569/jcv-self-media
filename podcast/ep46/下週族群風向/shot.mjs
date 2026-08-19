import crypto from 'node:crypto'
import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { GENERIC_QA_FN, evaluateGeneric } from '../../tools/lib/card-qa-base.mjs'

const DIR = dirname(fileURLToPath(import.meta.url))
const EP_DIR = dirname(DIR)
const PODCAST_DIR = dirname(EP_DIR)
const HTML = join(DIR, 'EP46-下週族群風向.html')
const CARD_DATA = join(DIR, 'card-data.json')
const SCAN_PATH = join(EP_DIR, 'biaotai-scan.json')
const VERDICTS_PATH = join(EP_DIR, 'verdicts.computed.json')
const SCORING_PATH = join(EP_DIR, 'scoring-population.json')
const FROZEN_PATH = join(EP_DIR, 'frozen-calls.json')
const CONTRACTS_PATH = join(EP_DIR, 'forecast-contracts.json')
const DEFINITION_LOCK_PATH = join(EP_DIR, 'definition-lock.json')
const SELECTION_PREFLIGHT_PATH = join(EP_DIR, 'selection-preflight.json')
const SELECTION_FINALIZATION_PATH = join(EP_DIR, 'selection-finalization.json')
const EP44_CONTRACTS_PATH = join(PODCAST_DIR, 'ep44', 'forecast-contracts.json')
const EP44_PUBLISHED_PATH = join(PODCAST_DIR, 'ep44', 'published-calls.json')

const names = [
  'EP46-下週族群風向-01-封面.png',
  'EP46-下週族群風向-02-上週開獎.png',
  'EP46-下週族群風向-03-籌碼矩陣.png',
  'EP46-下週族群風向-04-排行.png',
]

const ensure = (condition, message) => {
  if (!condition) throw new Error(message)
}
const readJson = (path) => JSON.parse(fs.readFileSync(path, 'utf8'))
const writeJson = (path, value) => fs.writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`)
const sha256 = (path) => crypto.createHash('sha256').update(fs.readFileSync(path)).digest('hex')
const sameJson = (left, right) => JSON.stringify(left) === JSON.stringify(right)
const escapeHtml = (value) => String(value)
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
const fmtInt = (value) => Math.round(Number(value)).toLocaleString('en-US')
const fmtNumber = (value, digits) => Number(value).toFixed(digits)
const fmtSigned = (value, digits = 1) => `${Number(value) >= 0 ? '+' : '−'}${Math.abs(Number(value)).toFixed(digits)}`
const fmtLots = (value) => `${Number(value) >= 0 ? '+' : '−'}${fmtInt(Math.abs(Number(value)))}`
const dateOnly = (value) => String(value).slice(0, 10)
const addDays = (date, days) => {
  const value = new Date(`${date}T00:00:00Z`)
  value.setUTCDate(value.getUTCDate() + days)
  return value.toISOString().slice(0, 10)
}
const nextMonday = (date) => {
  let cursor = addDays(date, 1)
  while (new Date(`${cursor}T00:00:00Z`).getUTCDay() !== 1) cursor = addDays(cursor, 1)
  return cursor
}
const parseStock = (value) => {
  const match = String(value).match(/^(\d{4})\s+(.+)$/)
  ensure(match, `無法解析個股：${value}`)
  return { code: match[1], name: match[2] }
}

const scan = readJson(SCAN_PATH)
const verdicts = readJson(VERDICTS_PATH)
const scoring = readJson(SCORING_PATH)
const existingForecastContracts = readJson(CONTRACTS_PATH)
const definitionLock = readJson(DEFINITION_LOCK_PATH)
const selectionPreflight = readJson(SELECTION_PREFLIGHT_PATH)
const selectionFinalization = readJson(SELECTION_FINALIZATION_PATH)
// Card② 是 EP44 開獎，不是四象限的「第二格」。本輪只換 Card④ Q2，
// 因此先把三份開獎 authority 鎖住，避免重生時把兩個「2」混在一起。
ensure(sha256(VERDICTS_PATH) === 'c7722e28d3da9a83ef42749f303d60e3592c4f969b4c2c1af78e82e5257d206b', 'Card② verdicts authority 漂移；禁止以 Q2 換席改寫上週開獎')
ensure(sha256(SCORING_PATH) === '131cdfe84b164d49aac2bad2f94b1dce2473d0bf364197d9a90ce336c7236882', 'Card② scoring authority 漂移；禁止以 Q2 換席改寫上週開獎')
ensure(sha256(DEFINITION_LOCK_PATH) === '44b13eab43c2857307d0564d7062e1b03fd5003d865f4ddcc364ac7ec96ae29b', 'Card② definition lock 漂移；禁止以 Q2 換席改寫上週開獎')
const episode = Number(scan.metadata?.episode)
ensure(episode === 46, `biaotai-scan episode 應為 46，實際 ${scan.metadata?.episode}`)
ensure(verdicts.episode === 'ep46', `verdicts episode 應為 ep46，實際 ${verdicts.episode}`)
ensure(scoring.episode === 'EP46', `scoring episode 應為 EP46，實際 ${scoring.episode}`)
ensure(scan.validation?.official_date_gate === 'PASS', 'biaotai-scan official_date_gate 非 PASS')
ensure(scan.validation?.dual_market_price === 'PASS', 'biaotai-scan dual_market_price 非 PASS')
ensure(scan.validation?.dual_market_institutional === 'PASS', 'biaotai-scan dual_market_institutional 非 PASS')

const q1 = scan.main_ranking ?? []
const q2 = scan.expressed_ranking ?? []
const q3 = scan.flow_out_ranking ?? []
const q4 = scan.divergence_ranking ?? []
ensure(sameJson(q1.map((item) => item.stock_id), ['2347', '6409']), 'main_ranking 不是 finalized Q1 2347／6409；禁止人工換股')
ensure(sameJson(q2.map((item) => item.stock_id), ['3017', '3443']), 'expressed_ranking 不是 finalized Q2 奇鋐／創意；禁止人工換股')
ensure(sameJson(q3.map((item) => item.stock_id), ['8299', '2458']), 'flow_out_ranking 不是 finalized Q3 8299／2458；禁止人工換股')
ensure(sameJson(q4.map((item) => item.stock_id), ['3583', '6515']), 'divergence_ranking 不是 finalized Q4 3583／6515；禁止人工換股')

// Selection preflight 已由唯一 runner 以 selection_week_end=2026-08-14 的固定 as-of
// 產生。出圖只驗 scan 內嵌 receipt、外部 receipt、finalization 三者 exact equality，
// 不得再呼叫 legacy positional preflight 重新抓 current 資料，否則同一張卡會隨日期漂移。
ensure(selectionPreflight.contract_version === 'selected-prefix-preflight-v1', 'selection preflight contract_version 不符')
ensure(selectionPreflight.gate === 'PASS' && (selectionPreflight.failed_quadrants ?? []).length === 0, 'selection preflight 不是全格 PASS')
ensure(sameJson(scan.selection_preflight, selectionPreflight), 'biaotai-scan 內嵌 selection_preflight 與外部 receipt 不同')
ensure(selectionFinalization.contract_version === 'selected-prefix-finalization-v1', 'selection finalization contract_version 不符')
ensure(selectionFinalization.episode === 'ep46', 'selection finalization episode 不符')
ensure(selectionFinalization.scan_sha256 === sha256(SCAN_PATH), 'selection finalization 沒綁 current biaotai-scan')
ensure(selectionFinalization.receipt_sha256 === sha256(SELECTION_PREFLIGHT_PATH), 'selection finalization 沒綁 current selection-preflight')
ensure(selectionFinalization.selection_week_end === dateOnly(scan.metadata.selection_week_end), 'selection finalization selection_week_end 漂移')
ensure(selectionFinalization.week_start === dateOnly(scan.metadata.week_start), 'selection finalization week_start 漂移')
ensure(selectionFinalization.price_start === dateOnly(scan.metadata.price_start), 'selection finalization price_start 漂移')
ensure(selectionPreflight.as_of_date === selectionFinalization.selection_week_end, 'selection preflight as-of 不是 selection_week_end')
ensure(selectionPreflight.source_hashes?.selection_policy === scan.selection_policy_hash, 'selection preflight 沒綁 current selection policy')
ensure(selectionPreflight.source_hashes?.selection_snapshot === scan.selection_snapshot_sha256, 'selection preflight 沒綁 current selection snapshot')
ensure(scan.selection_policy?.sector_concentration?.selection_gate === false, 'EP46 禁 sector cap；selection_gate 必須 false')
ensure(scan.selection_policy?.sector_concentration?.mode === 'disclosure_only', '產業集中只能揭露，不得改席次')

const q3Semantics = scan.quadrant_semantics?.q3
ensure(q3Semantics && sameJson(q3Semantics, scan.selection_policy?.q3_semantics), 'Q3 source definition 與 selection policy 不同')
ensure(q3Semantics.public_label === '③ 外資投信雙賣＋股價還撐著', 'Q3 公開格名不是主持人裁定原文')
ensure(q3Semantics.machine_key === 'foreign_trust_dual_sell_price_not_materially_lagging_market', 'Q3 machine key 漂移')
ensure(Number(q3Semantics.max_abs_excess_pct_points) === 5, 'Q3 價格還撐著的相對市場界線不是 ±5 個百分點')

const rankedByQuadrant = { q1, q2, q3, q4 }
for (const [quadrant, rows] of Object.entries(rankedByQuadrant)) {
  const receipt = selectionPreflight.quadrants?.[quadrant]
  const rankedCodes = rows.map((item) => item.stock_id)
  ensure(receipt?.capacity === 2 && receipt?.gate === 'PASS', `${quadrant} selection receipt 非 capacity=2 PASS`)
  ensure(sameJson(receipt.selected_stock_ids, rankedCodes), `${quadrant} scan ranking 與 receipt selected_stock_ids 不同`)
  ensure(!(receipt.resolved_prefix ?? []).some((item) => item.status === 'UNKNOWN'), `${quadrant} resolved prefix 含 UNKNOWN`)
  ensure(sameJson(
    (receipt.resolved_prefix ?? []).filter((item) => item.status === 'PASS').map((item) => item.stock_id),
    rankedCodes,
  ), `${quadrant} resolved prefix 的 PASS 順序與 finalized ranking 不同`)
  for (const item of receipt.resolved_prefix ?? []) {
    ensure(selectionPreflight.evaluations?.[item.stock_id]?.status === item.status, `${quadrant} ${item.stock_id} prefix/evaluation status 不同`)
  }
}
ensure(sameJson(selectionPreflight.quadrants.q1.resolved_prefix, [
  { stock_id: '2892', status: 'HARD_BLOCK' },
  { stock_id: '2347', status: 'PASS' },
  { stock_id: '6409', status: 'PASS' },
]), 'Q1 resolved prefix 不是 2892 HARD_BLOCK → 2347 PASS → 6409 PASS')
ensure(sameJson(selectionPreflight.quadrants.q2.resolved_prefix, [
  { stock_id: '3017', status: 'PASS' },
  { stock_id: '3443', status: 'PASS' },
]), 'Q2 resolved prefix 不是 3017／3443 PASS')

const rawRanking = [
  ...q1.map((item) => ({ ...item, quadrant: 1, sourceArray: 'main_ranking' })),
  ...q2.map((item) => ({ ...item, quadrant: 2, sourceArray: 'expressed_ranking' })),
  ...q3.map((item) => ({ ...item, quadrant: 3, sourceArray: 'flow_out_ranking' })),
  ...q4.map((item) => ({ ...item, quadrant: 4, sourceArray: 'divergence_ranking' })),
]
const rawCodes = rawRanking.map((item) => item.stock_id)
ensure(new Set(rawCodes).size === rawCodes.length, '四格 scanner ranking 出現重複代號')
const ranking = rawRanking
const rankingCodes = ranking.map((item) => item.stock_id)
ensure(new Set(rankingCodes).size === rankingCodes.length, 'ranking 出現重複代號')
ensure(sameJson(rankingCodes, ['2347', '6409', '3017', '3443', '8299', '2458', '3583', '6515']), 'finalized 計分母體不是主持人裁定的 2／2／2／2 八檔')

const evidenceByCode = new Map((scan.evidence ?? []).map((item) => [item.stock_id, item]))
for (const stock of q3) {
  const evidence = evidenceByCode.get(stock.stock_id)
  ensure(evidence, `Q3 ${stock.stock_id} 缺 source evidence`)
  ensure(Number(evidence.metrics?.foreign_lots) < 0 && Number(evidence.metrics?.trust_lots) < 0, `Q3 ${stock.stock_id} 不是外資投信週雙賣`)
  ensure(Number(evidence.metrics?.recent2_foreign_lots) < 0 && Number(evidence.metrics?.recent2_trust_lots) < 0, `Q3 ${stock.stock_id} 近 2 日不是外資投信雙賣`)
  ensure(Math.abs(Number(evidence.metrics?.excess_pct_points)) <= Number(q3Semantics.max_abs_excess_pct_points), `Q3 ${stock.stock_id} 股價已明顯落後市場，不符合「還撐著」`)
}
const q2BaselineCodes = new Set(scan.q2_entry_baseline?.public_q2_stock_ids ?? [])
const hydrate = (item) => {
  const evidence = evidenceByCode.get(item.stock_id)
  ensure(evidence, `${item.stock_id} 不在 biaotai-scan.evidence`)
  ensure(item.name === evidence.name, `${item.stock_id} ranking 與 evidence 名稱不同`)
  if (item.quadrant <= 2) ensure(item.status === evidence.status?.label, `${item.stock_id} status pill 未直接取 scanner status`)
  ensure(Math.abs(Number(item.foreign_lots) - Number(evidence.metrics.foreign_lots)) < 0.0001, `${item.stock_id} 外資值 drift`)
  ensure(Math.abs(Number(item.trust_lots) - Number(evidence.metrics.trust_lots)) < 0.0001, `${item.stock_id} 投信值 drift`)
  ensure(Math.abs(Number(item.adjusted_return_pct) - Number(evidence.price.adjusted_return_pct)) < 0.0001, `${item.stock_id} 報酬值 drift`)
  const q2Gate = item.quadrant === 2 ? evidence.gates?.quadrant_1_2 : null
  if (item.quadrant === 2) {
    const expectedClass = q2BaselineCodes.has(item.stock_id) ? 'continuation' : 'new'
    ensure(q2Gate?.entry_class === expectedClass, `${item.stock_id} Q2 entry_class 與正式公開 baseline 不一致`)
    ensure(q2Gate?.q2_entry_gate_pass === true && q2Gate?.authoritative_price_stage_gate_pass === true, `${item.stock_id} Q2 authoritative entry gate 非 PASS`)
    if (expectedClass === 'new') ensure(Number(evidence.metrics.raw_return_pct) > 20, `${item.stock_id} 新進 Q2 週原始報酬未嚴格超過 20%`)
    if (expectedClass === 'continuation') ensure(Number(evidence.metrics.foreign_lots) >= 500 && Number(evidence.metrics.trust_lots) >= 500, `${item.stock_id} 續訊號 Q2 未通過外資／投信各 500 張`)
  }
  return { ...item, evidence, q2Gate }
}
const selected = ranking.map(hydrate)
const retrospectiveItem = (stockId, quadrant, sourceArray) => {
  const evidence = evidenceByCode.get(stockId)
  ensure(evidence, `Card3 resolved prefix ${stockId} 不在 biaotai-scan.evidence`)
  return {
    stock_id: stockId,
    name: evidence.name,
    market: evidence.market,
    industry: evidence.industry,
    status: evidence.status?.label,
    foreign_lots: evidence.metrics?.foreign_lots,
    trust_lots: evidence.metrics?.trust_lots,
    adjusted_return_pct: evidence.price?.adjusted_return_pct,
    quadrant,
    sourceArray,
  }
}
const q1RetrospectiveCodes = selectionPreflight.quadrants.q1.resolved_prefix.map((item) => item.stock_id)
const q2RetrospectiveCodes = selectionPreflight.quadrants.q2.resolved_prefix.map((item) => item.stock_id)
const retrospectiveByCode = new Map([
  ...q1RetrospectiveCodes.map((code) => [code, retrospectiveItem(code, 1, 'selection_preflight.quadrants.q1.resolved_prefix')]),
  ...q2RetrospectiveCodes.map((code) => [code, retrospectiveItem(code, 2, 'selection_preflight.quadrants.q2.resolved_prefix')]),
])
// 卡面沿用既有可讀順序，資料 provenance 另保留 receipt 原始 prefix 順序。
const matrixDisplayCodes = ['2347', '2892', '6409', '3017', '3443']
ensure(sameJson([...retrospectiveByCode.keys()].sort(), [...matrixDisplayCodes].sort()), 'Card3 display 集合與 Q1＋Q2 resolved prefix 不同')
const matrixSelected = matrixDisplayCodes.map((code) => hydrate(retrospectiveByCode.get(code)))
const q1Selected = selected.filter((item) => item.quadrant === 1)
const q2Selected = selected.filter((item) => item.quadrant === 2)
const q3Selected = selected.filter((item) => item.quadrant === 3)
const q4Selected = selected.filter((item) => item.quadrant === 4)
ensure(JSON.stringify([q1Selected.length, q2Selected.length, q3Selected.length, q4Selected.length]) === JSON.stringify([2, 2, 2, 2]), '卡④不是 2／2／2／2')
const excludedCodes = new Set(Object.values(selectionPreflight.quadrants)
  .flatMap((quadrant) => quadrant.resolved_prefix ?? [])
  .filter((item) => item.status !== 'PASS')
  .map((item) => item.stock_id))
ensure(sameJson([...excludedCodes], ['2892']), 'selected-prefix receipt 的非 PASS 集合不是只有 2892')
const excludedEvaluation = selectionPreflight.evaluations['2892']
ensure(excludedEvaluation?.status === 'HARD_BLOCK' && excludedEvaluation.reason_code === 'annualized_volatility_below_20pct', '2892 preflight 結果不是波動不足 HARD_BLOCK')
const excludedVolatility = Number(excludedEvaluation.metrics?.annualized_volatility_pct)
const excludedBeta = Number(excludedEvaluation.metrics?.beta)
ensure(Number.isFinite(excludedVolatility) && Number.isFinite(excludedBeta), '2892 selection receipt 缺波動／Beta 證據')

const asOf = dateOnly(scan.metadata.week_end)
const actualStart = dateOnly(scan.metadata.week_start)
const priceStart = dateOnly(scan.metadata.price_start)
const issuedAt = asOf
const predictionStart = nextMonday(asOf)
const predictionEnd = addDays(predictionStart, 4)
const nextRevealEpisode = episode + 2
const marketTwse = scan.market_summary?.['上市']
const marketTpex = scan.market_summary?.['上櫃']
ensure(marketTwse && marketTpex, 'biaotai-scan 缺上市／上櫃 market_summary')
const exits = scan.exits ?? []
const displayRuleVersion = String(scan.metadata.rule_version).replace(/-\d{4}-\d{2}-\d{2}$/, '')

const profileByQuadrant = {
  1: 'quadrants-v2.q1-latent@1',
  2: 'quadrants-v2.q2-no-chase@2',
  3: 'quadrants-v2.q3-flow-out@1',
  4: 'quadrants-v2.q4-divergence-avoid@2',
}
const stanceByQuadrant = {
  1: '法人買＋價沒動',
  2: '已發動 · 追高別上',
  3: '流出要避',
  4: '看戲別當佈局',
}
const statusCodeForStock = (stock) => {
  if (stock.status.includes('衰退')) return 'continuation_decay'
  if (stock.status.includes('流出要避')) return 'flow_out_avoid'
  if (stock.status.includes('看戲別當佈局')) return 'divergence_watch_only'
  if (stock.status.includes('新訊號')) return 'new_signal'
  if (stock.status.includes('續訊號')) return 'continuation'
  throw new Error(`${stock.stock_id} scanner status 無法 typed 化：${stock.status}`)
}
const requiredProfiles = Object.values(profileByQuadrant)
const profileSnapshots = Object.fromEntries(requiredProfiles.map((profile) => {
  const snapshot = existingForecastContracts.profile_snapshots?.[profile]
  ensure(snapshot, `forecast-contracts 缺人工定案 profile snapshot：${profile}`)
  if (profile === 'quadrants-v2.q3-flow-out@1') {
    ensure(snapshot.direction === 'underperform', 'Q3 @1 必須是 underperform contract')
    ensure(snapshot.threshold?.metric === 'excess_return_vs_taiex_total_return_pp', 'Q3 @1 metric 漂移')
    ensure(snapshot.threshold?.hit === 'excess < -2' && snapshot.threshold?.partial === '-2 <= excess <= +2' && snapshot.threshold?.miss === 'excess > +2', 'Q3 @1 threshold 漂移')
    return [profile, {
      ...snapshot,
      note: '③流出要避：發卡週股價仍撐著；觀察窗若轉為落後大盤才算警語說對，持續突破則失效。',
    }]
  }
  return [profile, snapshot]
}))
ensure(profileSnapshots['quadrants-v2.q4-divergence-avoid@2']?.tie_policy === 'none', 'EP46 新發行 Q4 必須使用 @2 no-tie')
ensure(existingForecastContracts.post_result_adjudication?.timing === 'post_result', 'EP44→EP46 post-result adjudication pin 遺失')
const revealProfileSource = definitionLock.scoring_population?.source_contract_snapshot
const revealPopulationSource = definitionLock.scoring_population?.source_published_snapshot
ensure(revealProfileSource?.path === 'ep44/forecast-contracts.json' && revealProfileSource.sha256 === sha256(EP44_CONTRACTS_PATH), 'definition-lock source contract mirror 漂移')
ensure(revealPopulationSource?.path === 'ep44/published-calls.json' && revealPopulationSource.sha256 === sha256(EP44_PUBLISHED_PATH), 'definition-lock source population mirror 漂移')

const invalidationFor = (stock) => {
  if (stock.quadrant === 1) {
    const value = Number(Number(stock.evidence.price.ma20).toFixed(4))
    return {
      connector: 'AND',
      atoms: [{
        metric: 'close',
        reducer: 'any_window',
        op: '<',
        value,
        label: `觀察窗任一收盤跌破發卡日 MA20 ${value}，法人買盤沒有把價格撐住，埋伏論述失效。`,
        direction: 'breakdown',
      }],
      _single_atom_note: '單原子仍寫 AND，避免開獎時猜 connector。',
    }
  }
  const value = Number((Number(stock.evidence.price.week_high) * 1.02).toFixed(2))
  const reason = stock.quadrant === 2
    ? `代表它持續突破，「${stanceByQuadrant[stock.quadrant]}」失效。`
    : stock.quadrant === 3
      ? '代表流出後仍持續突破，「流出要避」失效。'
      : '代表背離後仍持續突破，「看戲別當佈局」警語失效。'
  return {
    connector: 'AND',
    atoms: [{
      metric: 'close',
      reducer: 'sustained_n_of_window',
      min_days: 2,
      op: '>',
      value,
      label: `觀察窗至少 2 個交易日收盤站上發卡週高加 2%（${value}），${reason}`,
      direction: 'breakout',
    }],
    _single_atom_note: '單原子仍寫 AND；突破型採 sustained_n_of_window，避免單日穿刺誤判。',
  }
}

const contracts = selected.map((stock) => ({
  call_id: `EP${episode}-${stock.stock_id}`,
  contract_profile: profileByQuadrant[stock.quadrant],
  stance: stanceByQuadrant[stock.quadrant],
  selection_snapshot: stock.quadrant === 2
    ? {
        entry_class: stock.q2Gate.entry_class,
        rule_id: stock.q2Gate.q2_entry_gate.rule_id,
        passed: stock.q2Gate.q2_entry_gate_pass,
        raw_return_pct: stock.evidence.metrics.raw_return_pct,
      }
    : stock.quadrant === 3
      ? {
          machine_key: q3Semantics.machine_key,
          public_label: q3Semantics.public_label,
          source_definition: q3Semantics.source_definition,
          max_abs_excess_pct_points: q3Semantics.max_abs_excess_pct_points,
          excess_pct_points_at_issue: stock.evidence.metrics.excess_pct_points,
        }
      : null,
  overrides: { invalidation: invalidationFor(stock) },
}))

const forecastContracts = {
  ...existingForecastContracts,
  schema_version: 'forecast-contracts-v2',
  episode: `EP${episode}`,
  issued_at: issuedAt,
  parent_population: 'published-calls.json',
  note: '本檔 contracts[] 與 profile_snapshots 是 EP46 新發行八檔（2／2／2／2；第一金 2892 依 selected-prefix preflight hard gate 排除）；EP44→EP46 八檔開獎的 baseline 一律回讀 ep44/forecast-contracts.json 的逐檔 issuance 契約。本檔 post_result_adjudication 只記 2026-08-14 事後 owner ruling，不反寫成 EP44 事前尺。',
  reveal_profile_source: revealProfileSource,
  reveal_population_source: revealPopulationSource,
  window: { start: predictionStart, end: predictionEnd },
  benchmark: 'individual_total_return_minus_TAIEX_total_return_index_pp',
  evaluation_order: ['data_pending', 'invalidation', 'threshold', 'large_hit_upgrade'],
  large_hit_rule: 'hit 且 |excess| >= 10pp → 公開 verdict 由「中」升「大中」',
  profile_snapshots: profileSnapshots,
  selection_policy: {
    policy_snapshot: scan.selection_policy,
    selection_snapshot_sha256: scan.selection_snapshot_sha256,
    selected_prefix_preflight: {
      path: 'ep46/selection-preflight.json',
      sha256: sha256(SELECTION_PREFLIGHT_PATH),
      gate: selectionPreflight.gate,
      as_of_date: selectionPreflight.as_of_date,
    },
    finalization: {
      path: 'ep46/selection-finalization.json',
      sha256: sha256(SELECTION_FINALIZATION_PATH),
    },
    q2_entry_policy: scan.q2_entry_policy,
    q2_entry_baseline: scan.q2_entry_baseline,
    q2_entry_review_eligible: scan.metadata.q2_entry_review_eligible,
  },
  post_result_adjudication: existingForecastContracts.post_result_adjudication,
  contracts,
  reveal_episode: `EP${nextRevealEpisode}`,
  _call_id_convention: 'call_id 一律 EP<N>-<四碼代號>；人口由 published-calls.json 管。',
}
writeJson(CONTRACTS_PATH, forecastContracts)

const benchmark = 'TAIEX 發行量加權股價報酬指數（TWSE MI_INDEX type=IND）'
const frozenCalls = {
  episode: `EP${episode}`,
  issued: issuedAt,
  status: 'FROZEN — scanner 四格 finalized ranking 零人工換股；selected-prefix receipt 排除第一金後，八檔計分母體全數 PASS。尚未對外發布。',
  note: '卡④唯一計分母體：①②③④各兩檔，共八檔。卡③保留 Q1＋Q2 resolved prefix 五檔作本週籌碼回顧；第一金不計分，同產業兩席不因 sector cap 換股。',
  roster_source: {
    path: 'ep46/biaotai-scan.json',
    sha256: sha256(SCAN_PATH),
    mapping: {
      main_ranking: 'q1',
      expressed_ranking: 'q2',
      flow_out_ranking: 'q3',
      divergence_ranking: 'q4',
    },
    q2_entry_policy: scan.q2_entry_policy,
    q2_entry_baseline: scan.q2_entry_baseline,
    q2_entry_review_eligible: scan.metadata.q2_entry_review_eligible,
    selection_policy: scan.selection_policy,
    quadrant_semantics: scan.quadrant_semantics,
  },
  preflight_evidence: {
    contract_version: selectionPreflight.contract_version,
    embedded_external_exact_match: true,
    external_path: 'ep46/selection-preflight.json',
    external_sha256: sha256(SELECTION_PREFLIGHT_PATH),
    finalization_path: 'ep46/selection-finalization.json',
    finalization_sha256: sha256(SELECTION_FINALIZATION_PATH),
    evaluated_on: selectionPreflight.as_of_date,
    end_date_exclusive: selectionPreflight.end_date_exclusive,
    included_result: 'PASS — 四格 selected prefix 全部決議，finalized 八檔均為 PASS',
    exclusion_result: '2892 HARD_BLOCK — annualized_volatility_below_20pct',
  },
  excluded_by_preflight: [{
    call_id: `EP${episode}-2892`,
    code: '2892',
    name: '第一金',
    source_array: 'selection_preflight.quadrants.q1.resolved_prefix',
    scanner_rank: selectionPreflight.quadrants.q1.resolved_prefix.findIndex((stock) => stock.stock_id === '2892') + 1,
    reason_code: 'annualized_volatility_below_20pct',
    observed: {
      beta: excludedBeta,
      annualized_volatility_pct: excludedVolatility,
      hard_floor_pct: 20,
    },
    owner_ruling: '不 override；防禦股不拿來賭發動。',
    disposition: 'card03_retrospective_only',
    scored: false,
    replacement: null,
  }],
  price_anchor_date: asOf,
  reveal_episode: `EP${nextRevealEpisode}`,
  groups: selected.map((stock) => stock.name),
  calls: selected.map((stock) => {
    const profile = profileByQuadrant[stock.quadrant]
    const direction = stock.quadrant === 1
      ? `① 法人買＋價沒動：週報酬 ${fmtSigned(stock.adjusted_return_pct, 2)}%，觀察是否跑贏加權報酬指數。`
      : stock.quadrant === 2
        ? `② 法人買＋價已動：週報酬 ${fmtSigned(stock.adjusted_return_pct, 2)}%，觀察窗若跑贏加權報酬指數，勸退語判失準。`
        : stock.quadrant === 3
          ? `${q3Semantics.public_label}：週報酬 ${fmtSigned(stock.adjusted_return_pct, 2)}%，流出要避；期末超額低於 −2 個百分點算中，持續突破則失效。`
          : `④ 外資投信對做／背離：週報酬 ${fmtSigned(stock.adjusted_return_pct, 2)}%，「看戲別當佈局」採 @2 no-tie；期末超額不高於 +2 個百分點算中。`
    return {
      call_id: `EP${episode}-${stock.stock_id}`,
      group: stock.name,
      unit: 'stock',
      named_constituents: [`${stock.stock_id} ${stock.name}`],
      direction,
      window: { start: predictionStart, end: predictionEnd },
      contract_profile: profile,
      source_status: stock.status,
      source_status_code: statusCodeForStock(stock),
      issuance_qualifiers: statusCodeForStock(stock) === 'continuation_decay' ? ['buy_flow_decay_below_50pct'] : [],
      threshold: {
        profile_ref: `forecast-contracts.json profile_snapshots[${profile}]`,
      },
      benchmark,
      signals: [
        { family: '外資', stance: `${stock.foreign_lots} 張（五日加總）`, source: `biaotai-scan.json ${stock.sourceArray}` },
        { family: '投信', stance: `${stock.trust_lots} 張（五日加總）`, source: '同上' },
        { family: '價格', stance: `${stock.evidence.price.start_close} → ${stock.evidence.price.end_close}；週高 ${stock.evidence.price.week_high}；MA20 ${stock.evidence.price.ma20}`, source: 'biaotai-scan.json evidence.price' },
        { family: 'preflight', stance: 'selected-prefix receipt PASS', source: 'selection-preflight.json ＋ selection-finalization.json' },
        ...(stock.quadrant === 2 ? [{
          family: 'q2_entry_gate',
          stance: `${stock.q2Gate.entry_class} · ${stock.q2Gate.q2_entry_gate.rule_id} · PASS`,
          source: 'biaotai-scan.json evidence.gates.quadrant_1_2',
        }] : []),
        ...(stock.quadrant === 3 ? [{
          family: 'q3_source_definition',
          stance: q3Semantics.source_definition,
          source: 'biaotai-scan.json quadrant_semantics.q3',
        }] : []),
      ],
      invalidation: invalidationFor(stock),
      spoken_evidence: 'ep46/下週族群風向/EP46-下週族群風向.html#quadrant-ranking',
    }
  }),
}
writeJson(FROZEN_PATH, frozenCalls)

ensure((verdicts.results ?? []).length === 8, '卡② verdicts 母體應為 8 檔')
ensure((scoring.items ?? []).length === 8, '卡② scoring 母體應為 8 檔')
const scoreCounts = (verdicts.results ?? []).reduce((out, item) => {
  out[item.verdict] = (out[item.verdict] ?? 0) + 1
  return out
}, { 大中: 0, 中: 0, 失準: 0, 平手: 0 })
for (const verdict of ['大中', '中', '失準', '平手']) {
  ensure(scoreCounts[verdict] === verdicts.strip?.[verdict], `${verdict} 計數與 verdicts.strip 不同`)
  ensure(scoreCounts[verdict] === scoring.expected_strip?.[verdict], `${verdict} 計數與 scoring.expected_strip 不同`)
}
const hitCount = scoreCounts.大中 + scoreCounts.中
const decidedCount = hitCount + scoreCounts.失準
const denominator = scoreCounts.大中 + scoreCounts.中 + scoreCounts.失準
ensure(decidedCount === denominator, '已決檔數與命中率分母不同')
const hitRate = hitCount / denominator * 100
ensure(Math.abs(hitRate - verdicts.hit_rate_pct) < 0.0001, '命中率無法由 strip 反算')
ensure(verdicts.hit_rate_pct === scoring.hit_rate_pct, 'verdicts 與 scoring 命中率不同')

const scoringByCode = new Map(scoring.items.map((item) => [parseStock(item.stock).code, item]))
const openingItems = verdicts.results.map((result) => {
  const item = scoringByCode.get(String(result.code))
  ensure(item, `scoring 找不到 ${result.code}`)
  ensure(item.verdict === result.verdict, `${result.code} verdict drift`)
  ensure(Math.abs(Number(item.excess_pp) - Number(result.excess_pp)) < 0.0001, `${result.code} excess drift`)
  return { ...item, verdict: result.verdict, excess_pp: result.excess_pp }
})

const verdictClass = {
  大中: { key: 'big', pill: 'p-big' },
  中: { key: 'hit', pill: 'p-hit' },
  失準: { key: 'miss', pill: 'p-miss' },
  平手: { key: 'tbd', pill: 'p-keep' },
}
const openingRows = openingItems.map((item) => {
  const stock = parseStock(item.stock)
  const verdict = verdictClass[item.verdict]
  const returnWord = item.raw_return_pct >= 0
    ? `漲 ${fmtNumber(Math.abs(item.raw_return_pct), 1)}%`
    : `跌 ${fmtNumber(Math.abs(item.raw_return_pct), 1)}%`
  const excessWord = item.excess_pp >= 0
    ? `贏報酬指數 ${fmtNumber(Math.abs(item.excess_pp), 2)} 個百分點`
    : `輸報酬指數 ${fmtNumber(Math.abs(item.excess_pp), 2)} 個百分點`
  return `<tr data-call-count="1" data-verdict="${verdict.key}"><td>${escapeHtml(stock.name)} ${stock.code}<span class="mini">${escapeHtml(item.slot)}</span></td><td class="actual ${item.raw_return_pct >= 0 ? 'up' : 'down'}">${returnWord}<span class="mini">${excessWord}</span></td><td class="verdict"><span class="pill ${verdict.pill}">${item.verdict}</span></td></tr>`
}).join('\n')

const statusText = (stock) => escapeHtml(stock.status)
const matrixRows = matrixSelected.map((stock) => `<tr data-stock-code="${stock.stock_id}" data-scored="false"><td>${escapeHtml(stock.name)} ${stock.stock_id}<span class="sub">${escapeHtml(stock.industry)}・${escapeHtml(stock.market)}</span></td><td class="up">${fmtLots(stock.foreign_lots)}</td><td class="up">${fmtLots(stock.trust_lots)}</td><td class="${stock.adjusted_return_pct >= 0 ? 'up' : 'down'}">${fmtSigned(stock.adjusted_return_pct, 2)}%</td><td class="nature">${statusText(stock)}</td></tr>`).join('\n')

const stockSummary = (stock) => `<div class="q-stock" data-stock-code="${stock.stock_id}" data-source-status="${statusText(stock)}"><div class="q-head"><span><span class="q-name">${escapeHtml(stock.name)}</span> <span class="q-code">${stock.stock_id}</span><span class="q-tag">${statusText(stock)}</span></span><span class="q-price ${stock.adjusted_return_pct >= 0 ? 'up' : 'down'}">${fmtSigned(stock.adjusted_return_pct, 1)}%</span></div><div class="q-sig">外資 <b>${fmtLots(stock.foreign_lots)} 張</b>、投信 <b>${fmtLots(stock.trust_lots)} 張</b></div></div>`
const q1Stocks = q1Selected.map(stockSummary).join('\n')
const q2Stocks = q2Selected.map(stockSummary).join('\n')
const q3Stocks = q3Selected.map(stockSummary).join('\n')
const q4Stocks = q4Selected.map(stockSummary).join('\n')
const q4DisclosureCopy = String(scan.q4_disclosure?.card_copy ?? '')
ensure(q4DisclosureCopy.length > 0, 'Q4 有公開席次但 scan.q4_disclosure.card_copy 缺失')
const q4Disclosure = `<div class="q-disclosure">${escapeHtml(q4DisclosureCopy)}</div>`

const cardData = {
  schema_version: 1,
  episode: `EP${episode}`,
  friday_carousel_variant: 'core4',
  generated_from: {
    'verdicts.computed.json': sha256(VERDICTS_PATH),
    'scoring-population.json': sha256(SCORING_PATH),
    'biaotai-scan.json': sha256(SCAN_PATH),
    'selection-preflight.json': sha256(SELECTION_PREFLIGHT_PATH),
    'selection-finalization.json': sha256(SELECTION_FINALIZATION_PATH),
    'frozen-calls.json': sha256(FROZEN_PATH),
    'forecast-contracts.json': sha256(CONTRACTS_PATH),
  },
  dates: {
    issued_at: issuedAt,
    price_start: priceStart,
    actual_start: actualStart,
    as_of: asOf,
    prediction_start: predictionStart,
    prediction_end: predictionEnd,
  },
  score: { counts: scoreCounts, hit_rate_pct: verdicts.hit_rate_pct, items: openingItems },
  market: {
    listed_count: marketTwse.evidence_count,
    otc_count: marketTpex.evidence_count,
    exits_count: exits.length,
  },
  ranking: selected.map((stock) => ({
    code: stock.stock_id,
    name: stock.name,
    quadrant: stock.quadrant,
    source_array: stock.sourceArray,
    status: stock.status,
    market: stock.market,
    industry: stock.industry,
    foreign_lots: stock.foreign_lots,
    trust_lots: stock.trust_lots,
    adjusted_return_pct: stock.adjusted_return_pct,
    q2_entry_class: stock.quadrant === 2 ? stock.q2Gate.entry_class : null,
    q2_entry_rule_id: stock.quadrant === 2 ? stock.q2Gate.q2_entry_gate.rule_id : null,
    q2_entry_gate_pass: stock.quadrant === 2 ? stock.q2Gate.q2_entry_gate_pass : null,
  })),
  matrix: matrixSelected.map((stock) => ({
    code: stock.stock_id,
    name: stock.name,
    source_array: stock.sourceArray,
    status: stock.status,
    // Card③ 永遠只回顧本週。即使同一檔也進 Card④，這一層仍不得計分。
    scored: false,
    included_in_card4_ranking: rankingCodes.includes(stock.stock_id),
    q2_entry_class: stock.quadrant === 2 ? stock.q2Gate.entry_class : null,
  })),
  retrospective_source_prefix: {
    source: 'selection-preflight.json',
    q1: q1RetrospectiveCodes,
    q2: q2RetrospectiveCodes,
    display_order: matrixDisplayCodes,
    scored: false,
  },
  excluded_by_preflight: frozenCalls.excluded_by_preflight,
  q4_disclosure: scan.q4_disclosure,
  empty_quadrants: [],
}
writeJson(CARD_DATA, cardData)

const html = `<!doctype html>
<html lang="zh-Hant" data-carousel-variant="core4" data-issued-at="${issuedAt}" data-expected-hit-rate="${fmtNumber(verdicts.hit_rate_pct, 1)}%" data-source-verdicts="${cardData.generated_from['verdicts.computed.json']}" data-source-scoring="${cardData.generated_from['scoring-population.json']}" data-source-scan="${cardData.generated_from['biaotai-scan.json']}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>韭菜之聲 EP.${episode} · 下週族群風向</title>
  <style>
@import url('https://fonts.googleapis.com/css2?family=Noto+Serif+TC:wght@700;900&family=Noto+Sans+TC:wght@500;700;900&display=swap');
@font-face{font-family:'Gloock';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/Gloock-Regular.ttf');}
@font-face{font-family:'PlexMono';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/IBMPlexMono-Regular.ttf');}
@font-face{font-family:'PlexMonoB';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/IBMPlexMono-Bold.ttf');}
:root{--cream:#F4EEE1;--ink:#23201B;--orange:#F0501C;--micro:#A99A86;--gloss:#6F665B;--line:#D8CDBA;--gold:#C9A24B;--grey:#8C8478;--brown:#8C4A3B;}
*{margin:0;padding:0;box-sizing:border-box}
html,body{min-width:1080px;background:var(--line)}
body{font-family:"Noto Sans TC",sans-serif;padding:40px;display:flex;flex-wrap:wrap;gap:40px}
.card{width:1080px;height:1080px;overflow:hidden;position:relative}.cream{background:var(--cream);color:var(--ink)}.dark{background:var(--ink);color:var(--cream)}
.layer{height:100%;padding:64px 76px;position:relative;display:flex;flex-direction:column}
.top{height:30px;flex:none;display:flex;justify-content:space-between;align-items:baseline;gap:18px;position:relative;z-index:4;font-size:20px;font-weight:700;color:var(--gloss);letter-spacing:1.5px;white-space:nowrap}.top .brand{font-weight:900;color:var(--ink)}.top .pg{font-family:'PlexMonoB',monospace;font-size:20px;color:var(--orange);letter-spacing:.5px}.dark .top{color:#B9AE9C}.dark .top .brand{color:var(--cream)}
.wm{position:absolute;z-index:0;right:-4px;bottom:36px;font-family:"Noto Serif TC","Songti TC",serif;font-size:205px;font-weight:900;letter-spacing:16px;color:rgba(35,32,27,.045);pointer-events:none;white-space:nowrap}.dark .wm{color:rgba(244,238,225,.05)}
.foot{height:50px;flex:none;margin-top:auto;padding-top:15px;border-top:1px solid rgba(169,154,134,.55);display:flex;justify-content:space-between;align-items:flex-start;gap:14px;position:relative;z-index:4;font-family:'PlexMono',monospace;font-size:18px;color:var(--micro);letter-spacing:.3px;white-space:nowrap}.dark .foot{border-top-color:rgba(216,205,186,.25);color:#8C8273}.up{color:var(--orange)}.down{color:var(--grey)}
.cover-body{position:relative;z-index:2;flex:1}.cover-kicker{margin-top:108px;font-size:34px;font-weight:900;letter-spacing:5px;color:var(--orange)}.cover-title{margin-top:22px;font-family:"Noto Serif TC","Songti TC",serif;font-size:140px;font-weight:900;line-height:1.1;letter-spacing:4px;color:var(--ink)}.cover-week{margin-top:27px;font-size:31px;font-weight:900;letter-spacing:2px;color:var(--gloss)}.cover-week .range{color:var(--orange)}.cover-sub{margin-top:37px;font-family:"Noto Serif TC","Songti TC",serif;font-size:43px;font-weight:700;line-height:1.52;letter-spacing:3px;color:#3A352D}.cover-sub .o{color:var(--orange)}
.inner-title{position:relative;z-index:2;margin-top:18px;font-family:"Noto Serif TC","Songti TC",serif;font-size:48px;font-weight:900;line-height:1.22;letter-spacing:8px;color:var(--ink)}.inner-title .o{color:var(--orange)}.inner-note{position:relative;z-index:2;margin-top:10px;font-size:20px;font-weight:500;line-height:1.45;color:var(--gloss)}.inner-note b{font-weight:900;color:var(--ink)}
.score{position:relative;z-index:2;display:flex;gap:24px;align-items:baseline;margin-top:12px}.score-item{display:flex;gap:7px;align-items:baseline;white-space:nowrap;flex:none}.score-item .n{font-family:'Gloock',serif;font-size:48px;line-height:1;color:var(--ink)}.score-item .n.big{color:var(--orange)}.score-item .n.miss{color:var(--grey)}.score-item .t{font-size:20px;font-weight:900;color:var(--gloss)}.score .strip-note{font-size:20px;font-weight:700;line-height:1.4;color:var(--gloss);margin-left:2px;max-width:270px}.score .strip-note b{font-family:'Gloock',serif;font-size:27px;color:var(--orange);font-weight:400}
.open-table{position:relative;z-index:2;width:100%;border-collapse:collapse;margin-top:9px;table-layout:fixed}.open-table col:nth-child(1){width:38%}.open-table col:nth-child(2){width:48%}.open-table col:nth-child(3){width:14%}.open-table th{padding:0 5px 9px;border-bottom:2px solid var(--line);font-size:20px;font-weight:700;color:var(--gloss);text-align:left}.open-table th:last-child{text-align:right}.open-table td{padding:6px 5px;border-bottom:1px solid var(--line);vertical-align:middle;font-size:23px;font-weight:700;line-height:1.24;color:var(--ink)}.open-table td.actual{font-weight:900}.open-table td.verdict{text-align:right}.mini{display:block;margin-top:1px;font-size:20px;font-weight:500;color:var(--gloss)}.pill{display:inline-block;min-width:76px;padding:5px 10px;border-radius:18px;text-align:center;font-size:22px;font-weight:900;letter-spacing:.5px}.p-big{background:var(--orange);color:var(--cream)}.p-hit{border:2px solid var(--orange);color:var(--orange)}.p-miss{background:var(--grey);color:var(--cream)}.p-keep{border:2px solid var(--line);color:var(--gloss)}
.market-score{position:relative;z-index:2;display:grid;grid-template-columns:1fr 1fr 1fr;gap:14px;margin-top:17px}.market-stat{padding:14px 16px;border-top:3px solid var(--orange);background:rgba(216,205,186,.23)}.market-stat .k{font-family:'PlexMonoB',monospace;font-size:18px;color:var(--gloss);letter-spacing:.7px}.market-stat .v{margin-top:4px;font-family:'Gloock',serif;font-size:31px;color:var(--ink);line-height:1}.market-stat .s{margin-top:4px;font-size:19px;font-weight:700;color:var(--gloss)}
.matrix{position:relative;z-index:2;width:100%;border-collapse:collapse;margin-top:16px;table-layout:fixed}.matrix col:nth-child(1){width:28%}.matrix col:nth-child(2){width:17%}.matrix col:nth-child(3){width:17%}.matrix col:nth-child(4){width:16%}.matrix col:nth-child(5){width:22%}.matrix th{padding:0 4px 10px;border-bottom:2px solid var(--line);font-size:20px;font-weight:700;color:var(--gloss);text-align:right}.matrix th:first-child{text-align:left}.matrix td{padding:10px 4px;border-bottom:1px solid var(--line);font-size:23px;font-weight:900;text-align:right;vertical-align:middle;color:var(--ink)}.matrix td:first-child{text-align:left}.matrix .sub{display:block;margin-top:2px;font-size:18px;font-weight:500;color:var(--gloss)}.matrix .nature{font-size:18px;line-height:1.28}
.dark .inner-title{color:var(--cream);font-size:46px;letter-spacing:7px}.dark .inner-note{color:#B0A794}.register-note{position:relative;z-index:2;margin-top:7px;font-family:'PlexMono',monospace;font-size:20px;line-height:1.35;color:#8C8273}
.quad-list{position:relative;z-index:2;margin-top:13px;display:grid;grid-template-columns:1fr 1fr;grid-template-rows:300px 300px;gap:16px 28px}.quad{height:300px;padding-left:18px;border-left:4px solid var(--orange)}.quad.gold{border-left-color:var(--gold)}.quad.grey{border-left-color:#B7AE9F}.quad.brown{border-left-color:var(--brown)}.quad-label{display:flex;align-items:center;gap:9px;font-family:'PlexMonoB',monospace;font-size:15px;color:#B9AE9C;letter-spacing:.55px}.dot{width:13px;height:13px;border-radius:3px;background:var(--orange)}.gold .dot{background:var(--gold)}.grey .dot{background:#B7AE9F}.brown .dot{background:var(--brown)}.quad h3{margin-top:8px;font-family:"Noto Serif TC","Songti TC",serif;font-size:27px;font-weight:900;line-height:1.25;letter-spacing:3px;color:var(--cream)}.quad .rule{margin-top:5px;font-family:'PlexMono',monospace;font-size:13px;color:#8C8273;letter-spacing:.3px}
	.q-stock{padding:7px 0 6px;border-bottom:1px solid rgba(216,205,186,.2)}.q-stock:last-of-type{border-bottom:0}.q-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px}.q-name{font-family:"Noto Serif TC","Songti TC",serif;font-size:21px;font-weight:900;letter-spacing:1.2px;color:var(--cream);white-space:nowrap}.q-code{font-family:'PlexMono',monospace;font-size:13px;color:#8C8273}.q-price{font-family:'Gloock',serif;font-size:27px;white-space:nowrap}.q-sig{margin-top:3px;font-size:16px;font-weight:500;line-height:1.28;color:#CDC4B2}.q-sig b{font-weight:900;color:var(--cream)}.q-tag{display:inline-block;margin-left:6px;padding:2px 7px;border:1.5px solid var(--gold);border-radius:12px;font-size:12px;font-weight:900;color:var(--gold);vertical-align:2px;white-space:nowrap}.q-disclosure{margin-top:6px;font-size:15px;font-weight:700;line-height:1.32;color:#B9AE9C}
.quad-take{position:relative;z-index:2;margin-top:10px;padding:8px 17px;border-left:4px solid var(--orange);font-family:"Noto Serif TC","Songti TC",serif;font-size:24px;font-weight:700;line-height:1.38;letter-spacing:1.7px;color:#CDC4B2}.quad-take strong{font-weight:900;color:var(--cream)}.quad-take .o{color:var(--orange)}
  </style>
</head>
<body data-subject="macro">
  <section class="card cream" data-role="cover" aria-label="下週族群風向封面">
    <div class="layer">
      <div class="top"><span class="brand">韭菜之聲 EP.${episode} · 下週族群風向</span><span class="pg">截至 <span data-date="${asOf}"></span> · 1/4</span></div>
      <div class="cover-body">
        <div class="cover-kicker">法人本週雙買 5 檔之後</div>
        <h1 class="cover-title">下週<br>誰先表態？</h1>
        <div class="cover-week">下週＝<span class="range" data-period-start="${predictionStart}" data-period-end="${predictionEnd}"></span></div>
        <p class="cover-sub"><span class="o">雙買五檔是本週回顧，</span><br>下週觀察共八檔。</p>
      </div>
      <div class="wm">風向</div>
      <div class="foot"><span>觀念分享 · 非投資建議</span><span>看籌碼方向，不是買進排序</span></div>
    </div>
  </section>

  <section class="card cream" data-role="opening" aria-label="上週開獎">
    <div class="layer">
      <div class="top"><span class="brand">韭菜之聲 EP.${episode} · 下週族群風向</span><span class="pg">截至 <span data-date="${asOf}"></span> · 2/4</span></div>
      <h2 class="inner-title">回頭驗證 ${escapeHtml(scoring.call_episode)} 公開的 <span class="o">8 檔</span></h2>
      <p class="inner-note"><b>基準：<span data-date="${priceStart}"></span> 收盤｜驗證至 <span data-date="${asOf}"></span> 收盤（5 個交易日）</b><br>一般平手＝差距在 2 個百分點內，不進命中率分母；②格跑贏大盤算失準。<br>華航失準→平手、崇越平手→中；兩筆皆為事後有利裁定。</p>
      <div class="score" aria-label="開獎計分">
        <div class="score-item"><span class="n big" data-score="big">${scoreCounts.大中}</span><span class="t">大中</span></div>
        <div class="score-item"><span class="n" data-score="hit">${scoreCounts.中}</span><span class="t">中</span></div>
        <div class="score-item"><span class="n miss" data-score="miss">${scoreCounts.失準}</span><span class="t">失準</span></div>
        <div class="score-item"><span class="n" data-score="tbd">${scoreCounts.平手}</span><span class="t">平手</span></div>
        <div class="strip-note">命中 ${hitCount}／已決 ${decidedCount}＝<b>${fmtNumber(verdicts.hit_rate_pct, 1)}%</b></div>
      </div>
      <table class="open-table" aria-label="${escapeHtml(scoring.call_episode)} 卡④點名 ${openingItems.length} 檔逐檔驗證">
        <colgroup><col><col><col></colgroup>
        <thead><tr><th>上週 call</th><th>本週實際</th><th>判定</th></tr></thead>
        <tbody>${openingRows}</tbody>
      </table>
      <div class="wm">開獎</div>
      <div class="foot"><span>本週實際窗 <span data-date="${actualStart}"></span>→<span data-date="${asOf}"></span> · 還原總報酬</span><span>兩筆皆為事後有利裁定</span></div>
    </div>
  </section>

  <section class="card cream" data-role="matrix" aria-label="籌碼矩陣" data-retrospective="true">
    <div class="layer">
      <div class="top"><span class="brand">韭菜之聲 EP.${episode} · 下週族群風向</span><span class="pg">截至 <span data-date="${asOf}"></span> · 3/4</span></div>
      <h2 class="inner-title">法人雙買 ${matrixSelected.length} 檔，<span class="o">退場 ${exits.length} 檔</span></h2>
      <p class="inner-note">法人窗 <span data-date="${actualStart}"></span>–<span data-date="${asOf}"></span>；價格窗 <span data-date="${priceStart}"></span>→<span data-date="${asOf}"></span>。</p>
      <div class="market-score">
        <div class="market-stat"><div class="k">SCAN · 上市＋上櫃</div><div class="v">${fmtInt(marketTwse.evidence_count)}＋${fmtInt(marketTpex.evidence_count)}</div><div class="s">四碼普通股全掃</div></div>
        <div class="market-stat"><div class="k">回顧 · ①＋②</div><div class="v">${q1RetrospectiveCodes.length}＋${q2RetrospectiveCodes.length}</div><div class="s">價沒動 ${q1RetrospectiveCodes.length} · 已發動 ${q2RetrospectiveCodes.length}</div></div>
        <div class="market-stat"><div class="k">EXITS</div><div class="v">${exits.length}</div><div class="s">不符合本週條件</div></div>
      </div>
      <table class="matrix" aria-label="本週法人買賣回顧">
        <colgroup><col><col><col><col><col></colgroup>
        <thead><tr><th>代表股</th><th>外資</th><th>投信</th><th>週報酬</th><th>本週狀態</th></tr></thead>
        <tbody>${matrixRows}</tbody>
      </table>
      <div class="wm">籌碼</div>
      <div class="foot"><span>TWSE T86＋TPEx 官方資料 · 上市櫃普通股</span><span>本頁只回顧本週法人籌碼</span></div>
    </div>
  </section>

  <section class="card dark" data-role="quadrants" aria-label="法人買賣與價格四象限">
    <div class="layer">
      <div class="top"><span class="brand">韭菜之聲 EP.${episode} · 下週族群風向</span><span class="pg">截至 <span data-date="${asOf}"></span> · 4/4</span></div>
      <h2 class="inner-title">下週看哪一格，<span class="o">不是哪一檔</span></h2>
      <p class="inner-note">觀察週 <span data-date="${predictionStart}"></span>–<span data-date="${predictionEnd}"></span>。上市＋上櫃全掃。</p>
      <p class="register-note"><span data-date="${predictionEnd}"></span>（EP${nextRevealEpisode}）逐檔開獎。</p>
      <div class="quad-list" id="quadrant-ranking">
        <article class="quad" data-quadrant="1">
          <div class="quad-label"><span class="dot"></span>① 法人買＋價沒動</div><h3>偷偷埋伏 · 最值錢</h3><div class="rule">PRICE STILL FLAT</div>
          ${q1Stocks}
        </article>
        <article class="quad gold" data-quadrant="2">
          <div class="quad-label"><span class="dot"></span>② 法人買＋價已噴</div><h3>已發動 · 追高別上</h3><div class="rule">新進②格 ＞20% · 續留②格沿原尺</div>
          ${q2Stocks}
        </article>
        <article class="quad grey" data-quadrant="3">
          <div class="quad-label"><span class="dot"></span>${escapeHtml(q3Semantics.public_label)}</div><h3>流出要避</h3><div class="rule">FLOW OUT · AVOID</div>
          ${q3Stocks}
        </article>
        <article class="quad brown" data-quadrant="4">
          <div class="quad-label"><span class="dot"></span>④ 外資投信對做／背離</div><h3>看戲別當佈局</h3><div class="rule">PROS DISAGREE</div>
          ${q4Stocks}
          ${q4Disclosure}
        </article>
      </div>
      <div class="quad-take">第一金波動不足，不拿來賭發動。<br><strong>四格共八檔，<span class="o">逐檔開獎，不把排行當買進順序。</span></strong></div>
      <div class="wm">表態</div>
      <div class="foot"><span>全市場實掃 · 上市 ${fmtInt(marketTwse.evidence_count)}＋上櫃 ${fmtInt(marketTpex.evidence_count)} · 四格分類</span><span>觀念分享 · 非投資建議</span></div>
    </div>
  </section>

  <script>
    const weekday = (dateStr) => new Date(dateStr + 'T00:00:00Z').toLocaleDateString('en', { weekday: 'short', timeZone: 'UTC' })
    const stamp = (dateStr) => dateStr + '(' + weekday(dateStr) + ')'
    document.querySelectorAll('[data-date]').forEach((node) => { node.textContent = stamp(node.dataset.date) })
    document.querySelectorAll('[data-period-start][data-period-end]').forEach((node) => { node.textContent = stamp(node.dataset.periodStart) + '–' + stamp(node.dataset.periodEnd) })
  </script>
</body>
</html>
`
const lockedCard2Section = html.match(/<section class="card[^"]*" data-role="opening"[\s\S]*?<\/section>/)?.[0]
ensure(lockedCard2Section, '找不到 Card② opening section，禁止繼續重生')
ensure(
  crypto.createHash('sha256').update(lockedCard2Section).digest('hex') === '197f6a40c94490fabbaaaa24d7465789fbf2fe550607a7a75a3a48378abc6d8c',
  'Card② HTML section 漂移；Q2 換席只能影響 Card③、Card④',
)
fs.writeFileSync(HTML, html)

const launchBrowser = async () => {
  const attempts = [{}, { channel: 'chromium' }, { channel: 'chrome' }]
  const errors = []
  for (const options of attempts) {
    try { return await chromium.launch(options) } catch (error) { errors.push(String(error.message).split('\n')[0]) }
  }
  throw new Error(`找不到可用的 Chromium：${errors.join(' | ')}`)
}

const browser = await launchBrowser()
const page = await browser.newPage({ viewport: { width: 1200, height: 1200 }, deviceScaleFactor: 2 })
await page.goto(`file://${HTML}`, { waitUntil: 'networkidle' })
await page.evaluate(async () => {
  await Promise.all([
    document.fonts.load('900 140px "Noto Serif TC"'),
    document.fonts.load('900 48px "Noto Serif TC"'),
    document.fonts.load('700 43px "Noto Serif TC"'),
    document.fonts.load('900 34px "Noto Sans TC"'),
    document.fonts.load('500 23px "Noto Sans TC"'),
    document.fonts.load('48px "Gloock"'),
    document.fonts.load('700 20px "PlexMonoB"'),
    document.fonts.load('18px "PlexMono"'),
  ])
  await document.fonts.ready
})
await page.waitForTimeout(500)

const genericQa = await page.evaluate(GENERIC_QA_FN)
const genericErrors = evaluateGeneric(genericQa, { expectSize: 1080, checkBalance: false })
const customQa = await page.evaluate(() => {
  const cards = [...document.querySelectorAll('.card')]
  const openingRows = [...document.querySelectorAll('[data-role="opening"] [data-call-count]')]
  const openingCounts = openingRows.reduce((out, row) => {
    const count = Number(row.dataset.callCount)
    out.total += count
    out[row.dataset.verdict] = (out[row.dataset.verdict] ?? 0) + count
    return out
  }, { total: 0, big: 0, hit: 0, miss: 0, tbd: 0 })
  const bodyText = document.body.innerText
  const openingText = document.querySelector('[data-role="opening"]')?.innerText ?? ''
  const matrix = document.querySelector('[data-role="matrix"]')
  const quadrants = document.querySelector('[data-role="quadrants"]')
  const matrixCodes = [...matrix.querySelectorAll('[data-stock-code]')].map((node) => node.dataset.stockCode)
  const matrixScored = [...matrix.querySelectorAll('[data-stock-code]')].map((node) => node.dataset.scored)
  const rankingCodes = [...quadrants.querySelectorAll('.q-stock[data-stock-code]')].map((node) => node.dataset.stockCode)
  const statuses = [...quadrants.querySelectorAll('.q-stock[data-stock-code]')].map((node) => ({ code: node.dataset.stockCode, source: node.dataset.sourceStatus, visible: node.querySelector('.q-tag')?.innerText }))
  const quadCounts = Object.fromEntries([...quadrants.querySelectorAll('[data-quadrant]')].map((quad) => [quad.dataset.quadrant, quad.querySelectorAll('.q-stock').length]))
  const matrixText = matrix.innerText
  const forwardPatterns = [/下週看[^，。]/, /下週還/, /續買/, /續抱/, /偷偷埋伏/, /最值錢/, /誰在佈局/, /在佈局/, /先看戲/, /當戲看/, /別追/, /追高別上/, /要避/, /風向計/, /不記分/, /不是預測題/]
  return {
    roles: cards.map((card) => card.dataset.role),
    backgrounds: cards.map((card) => getComputedStyle(card).backgroundColor),
    pageNumbers: cards.map((card) => card.querySelector('.pg')?.innerText.match(/(\d+\/\d+)$/)?.[1] ?? ''),
    openingCounts,
    renderedScores: Object.fromEntries([...document.querySelectorAll('[data-score]')].map((node) => [node.dataset.score, Number(node.textContent)])),
    groupedRows: openingRows.filter((row) => row.dataset.callCount !== '1').length,
    matrixCodes,
    matrixScored,
    rankingCodes,
    statuses,
    quadCounts,
    emptySignals: [...quadrants.querySelectorAll('.q-empty')].length + (quadrants.innerText.match(/NO SIGNAL/g) ?? []).length,
    matrixForward: forwardPatterns.filter((pattern) => pattern.test(matrixText)).map((pattern) => pattern.source),
    forbiddenMetaphor: (bodyText.match(/(?<!平)手/g) ?? []).length,
    lowercasePp: (document.documentElement.outerHTML.match(/pp/g) ?? []).length,
    coverTitle: document.querySelector('.cover-title')?.innerText.replace(/\s+/g, ''),
    kicker: document.querySelector('.cover-kicker')?.innerText.trim(),
    coverSub: document.querySelector('.cover-sub')?.innerText.replace(/\s+/g, ''),
    openingText,
    footerOpening: document.querySelector('[data-role="opening"] .foot')?.innerText ?? '',
    q3Label: quadrants.querySelector('[data-quadrant="3"] .quad-label')?.innerText.trim() ?? '',
    legacyQ3: bodyText.includes('法人賣＋價跌'),
  }
})

const customErrors = []
const expectedOpeningCounts = { total: 8, big: scoreCounts.大中, hit: scoreCounts.中, miss: scoreCounts.失準, tbd: scoreCounts.平手 }
const expectedScores = { big: scoreCounts.大中, hit: scoreCounts.中, miss: scoreCounts.失準, tbd: scoreCounts.平手 }
const expectedMatrixCodes = matrixSelected.map((stock) => stock.stock_id)
const expectedCodes = selected.map((stock) => stock.stock_id)
const expectedStatuses = selected.map((stock) => ({ code: stock.stock_id, source: stock.status, visible: stock.status }))
if (JSON.stringify(customQa.roles) !== JSON.stringify(['cover', 'opening', 'matrix', 'quadrants'])) customErrors.push(`roles=${customQa.roles.join('>')}`)
if (JSON.stringify(customQa.pageNumbers) !== JSON.stringify(['1/4', '2/4', '3/4', '4/4'])) customErrors.push(`pages=${customQa.pageNumbers.join('>')}`)
if (customQa.backgrounds.slice(0, 3).some((color) => color !== 'rgb(244, 238, 225)') || customQa.backgrounds[3] !== 'rgb(35, 32, 27)') customErrors.push(`color rhythm=${customQa.backgrounds.join('>')}`)
if (JSON.stringify(customQa.openingCounts) !== JSON.stringify(expectedOpeningCounts)) customErrors.push(`opening=${JSON.stringify(customQa.openingCounts)}`)
if (JSON.stringify(customQa.renderedScores) !== JSON.stringify(expectedScores)) customErrors.push(`strip=${JSON.stringify(customQa.renderedScores)}`)
if (customQa.groupedRows) customErrors.push(`卡②合併列 ${customQa.groupedRows}`)
if (JSON.stringify(customQa.matrixCodes) !== JSON.stringify(expectedMatrixCodes)) customErrors.push(`matrix codes=${customQa.matrixCodes.join(',')}`)
if (!customQa.matrixScored.every((value) => value === 'false')) customErrors.push(`matrix scored=${customQa.matrixScored.join(',')}`)
if (JSON.stringify(customQa.rankingCodes) !== JSON.stringify(expectedCodes)) customErrors.push(`ranking codes=${customQa.rankingCodes.join(',')}`)
if (JSON.stringify(customQa.statuses) !== JSON.stringify(expectedStatuses)) customErrors.push(`status pill 非 scanner 原文=${JSON.stringify(customQa.statuses)}`)
if (JSON.stringify(customQa.quadCounts) !== JSON.stringify({ 1: 2, 2: 2, 3: 2, 4: 2 })) customErrors.push(`quadrants=${JSON.stringify(customQa.quadCounts)}`)
if (customQa.emptySignals) customErrors.push(`四格仍有 ${customQa.emptySignals} 個空訊號／NO SIGNAL 元素`)
if (customQa.matrixForward.length) customErrors.push(`卡③出現前瞻語 ${customQa.matrixForward.join('、')}`)
if (customQa.forbiddenMetaphor) customErrors.push(`卡面出現 ${customQa.forbiddenMetaphor} 個非「平手」的手字`)
if (customQa.lowercasePp) customErrors.push(`HTML 出現 ${customQa.lowercasePp} 個 pp`)
if (customQa.coverTitle !== '下週誰先表態？') customErrors.push(`cover title=${customQa.coverTitle}`)
if (customQa.kicker !== '法人本週雙買 5 檔之後') customErrors.push(`kicker=${customQa.kicker}`)
if (customQa.coverSub !== '雙買五檔是本週回顧，下週觀察共八檔。') customErrors.push(`cover sub=${customQa.coverSub}`)
if (customQa.q3Label !== q3Semantics.public_label) customErrors.push(`Q3 label=${customQa.q3Label}`)
if (customQa.legacyQ3) customErrors.push('卡面仍有舊 Q3「法人賣＋價跌」')
for (const phrase of [
  '回頭驗證 EP44 公開的 8 檔',
  '基準：2026-08-07(Fri) 收盤｜驗證至 2026-08-14(Fri) 收盤（5 個交易日）',
  `命中 ${hitCount}／已決 ${decidedCount}＝${fmtNumber(verdicts.hit_rate_pct, 1)}%`,
  '一般平手＝差距在 2 個百分點內，不進命中率分母；②格跑贏大盤算失準。',
  '華航失準→平手、崇越平手→中；兩筆皆為事後有利裁定。',
]) if (!customQa.openingText.includes(phrase)) customErrors.push(`卡②缺 ${phrase}`)
for (const phrase of ['發的表', '母體＝']) if (customQa.openingText.includes(phrase)) customErrors.push(`卡②禁用 ${phrase}`)
for (const phrase of ['本週實際窗', '還原總報酬', '兩筆皆為事後有利裁定']) if (!customQa.footerOpening.includes(phrase)) customErrors.push(`開獎 footer 缺 ${phrase}`)
if (customQa.footerOpening.includes('baseline 留痕')) customErrors.push('開獎 footer 仍有 baseline 留痕')

console.log(`SOURCE verdicts.computed.json sha256=${cardData.generated_from['verdicts.computed.json']} · 8 檔 · 命中率 ${fmtNumber(verdicts.hit_rate_pct, 1)}%`)
console.log(`SOURCE scoring-population.json sha256=${cardData.generated_from['scoring-population.json']} · metadata 8 檔`)
console.log(`SOURCE biaotai-scan.json sha256=${cardData.generated_from['biaotai-scan.json']} · finalized ①=${q1.length}／②=${q2.length}／③=${q3.length}／④=${q4.length}／退場=${exits.length}`)
console.log(`SOURCE selection-preflight.json sha256=${cardData.generated_from['selection-preflight.json']} · retrospective prefix ①=${q1RetrospectiveCodes.length}／②=${q2RetrospectiveCodes.length}`)
console.log(`SOURCE frozen-calls.json sha256=${cardData.generated_from['frozen-calls.json']} · register=${frozenCalls.calls.length}`)
console.log(`SOURCE forecast-contracts.json sha256=${cardData.generated_from['forecast-contracts.json']} · contracts=${forecastContracts.contracts.length}`)
console.log(`QA canvas: ${genericQa.sizes.map((size) => `${size.width}x${size.height}`).join(', ')}`)
console.log(`QA sequence: ${customErrors.some((error) => error.startsWith('roles=') || error.startsWith('pages=') || error.startsWith('color rhythm=')) ? 'FAIL' : 'PASS (封面 → 上週開獎 → 籌碼矩陣 → 觀察排行；淺→淺→淺→深)'}`)
console.log(`QA generic: ${genericErrors.length ? genericErrors.join(' | ') : 'PASS (尺寸／溢出／裁字／安全區／星期／字型)'}`)
console.log(`QA opening: ${customQa.openingCounts.total} 檔 = ${scoreCounts.大中}大中／${scoreCounts.中}中／${scoreCounts.失準}失準／${scoreCounts.平手}平手`)
console.log(`QA roster: matrix=${customQa.matrixCodes.join(',')} · ranking=${customQa.rankingCodes.join(',')}`)
console.log(`QA quadrants: ①=${customQa.quadCounts['1']} · ②=${customQa.quadCounts['2']} · ③=${customQa.quadCounts['3']} · ④=${customQa.quadCounts['4']} · 空訊號=${customQa.emptySignals}`)
console.log(`QA no-pp/no-手: ${customQa.lowercasePp || customQa.forbiddenMetaphor ? 'FAIL' : 'PASS'}`)

if (genericErrors.length || customErrors.length) {
  for (const error of [...genericErrors, ...customErrors]) console.error(`❌ ${error}`)
  await browser.close()
  throw new Error('EP46 下週族群風向 card QA failed')
}

for (let index = 0; index < names.length; index += 1) {
  await page.evaluate((activeIndex) => {
    document.body.style.padding = '0'
    document.body.style.display = 'block'
    document.body.style.minWidth = '1080px'
    document.querySelectorAll('.card').forEach((card, cardIndex) => { card.style.display = cardIndex === activeIndex ? 'block' : 'none' })
    window.scrollTo(0, 0)
  }, index)
  await page.screenshot({ path: join(DIR, names[index]), clip: { x: 0, y: 0, width: 1080, height: 1080 } })
}
await browser.close()
ensure(sha256(join(DIR, names[1])) === 'b8343015c05b572a0954228ebabda3a4a680270dda3ac6ed1bf7c4ee9b4d7c42', 'Card② PNG 像素／排版漂移；Q2 換席只能影響 Card③、Card④')
const card2Rgba = execFileSync(
  'ffmpeg',
  ['-v', 'error', '-i', join(DIR, names[1]), '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'],
  // Playwright 的 deviceScaleFactor=2，raw RGBA 是 2160×2160×4 bytes。
  { maxBuffer: 32 * 1024 * 1024 },
)
ensure(
  crypto.createHash('sha256').update(card2Rgba).digest('hex') === 'd8eb8f997f1570dc9b0478685804995ed2f6cadeb402a309f5215b5f0592ceaa',
  'Card② decoded RGBA 漂移；禁止把第二格 Q2 當成第 2 張卡重畫',
)
console.log(`SHOT ${names.length} PNG files`)
