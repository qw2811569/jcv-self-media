#!/usr/bin/env node
// 機械開獎：從凍結契約 ＋ 報酬掃描算出 verdict 與 strip，不經 LLM。
//
// 為什麼要這支：EP42 的開獎判定花了 3h20m 三輪三方 review，而**淨產出是 0 個判定改善**
// （命中數全程 3 檔，命中率上升全部來自分母 7→5）。判定本身是四則運算＋窗內路徑，
// 沒有一段 code 在算它——verdict 一直是 LLM 讀散文填進 scoring-population.json 的。
// 這是「確定性重複流程要進 runner」（CLAUDE.md 鐵律 15）最貴的一個違反。
//
// 判定尺（2026-08-08 主持人裁定「全格一律用期末超額報酬」，取代 2026-08-01 裁定）：
//   全部 → 純期末超額 vs threshold；② 格窗內收紅天數（stage_a）路徑作廢——
//          大盤上漲時它會把所有勸退判成失敗，量錯了東西。
//   全部 → 法人型 invalidation atom 一律不計分（實查 EP42 七檔從沒觸發過）
//
// 用法：
//   node tools/compute-verdicts.mjs ep42                    # 算，印表
//   node tools/compute-verdicts.mjs ep42 --write            # 寫進 ep42/verdicts.computed.json
//   node tools/compute-verdicts.mjs ep42 --verify           # 比對現有 scoring-population.json
//   node tools/compute-verdicts.mjs ep42 --sync-scoring-population # 由本次結果對齊既有計分母體（保留證據欄）
//   node tools/compute-verdicts.mjs ep42 --daily <json>     # 餵逐日收盤（② 格需要）

import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'

const podcastDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const argv = process.argv.slice(2)
const ep = argv.find((a) => /^ep\d+$/.test(a))
const arg = (f) => { const i = argv.indexOf(f); return i >= 0 ? argv[i + 1] : null }
const doWrite = argv.includes('--write')
const doVerify = argv.includes('--verify')
const doSyncScoringPopulation = argv.includes('--sync-scoring-population')

if (!ep) {
  console.error('用法：node tools/compute-verdicts.mjs ep42 [--write] [--verify] [--sync-scoring-population] [--daily <json>]')
  process.exit(2)
}

const readJson = (rel, required = true) => {
  const p = path.join(podcastDir, rel)
  if (!fs.existsSync(p)) {
    if (!required) return null
    console.error(`❌ 缺 ${rel}`)
    process.exit(1)
  }
  return JSON.parse(fs.readFileSync(p, 'utf8'))
}
const sha256File = (rel) => createHash('sha256').update(fs.readFileSync(path.join(podcastDir, rel))).digest('hex')
const assertLockedSource = (ref, expectedPath, label) => {
  if (!ref || ref.path !== expectedPath || !/^[0-9a-f]{64}$/.test(String(ref.sha256 ?? ''))) {
    console.error(`❌ definition-lock.scoring_population.${label} 必須鎖 ${expectedPath} 的 sha256`)
    process.exit(1)
  }
  const actualSha = sha256File(expectedPath)
  if (actualSha !== ref.sha256) {
    console.error(`❌ ${expectedPath} SHA 漂移：lock=${ref.sha256}，actual=${actualSha}`)
    process.exit(1)
  }
}

// ── 輸入 ───────────────────────────────────────────────────
if (ep === 'ep38') {
  const legacyGaps = ['definition-lock.json', 'forecast-contracts.json', 'reveal-scan-contract.json']
    .filter((file) => !fs.existsSync(path.join(podcastDir, ep, file)))
  if (legacyGaps.length) {
    console.error(`❌ LEGACY_CONTRACT_GAP: ${ep.toUpperCase()} 缺 ${legacyGaps.join('、')}`)
    console.error('   既有 ep38/verdicts.computed.json 是明載 post_hoc_independent_recomputation 的凍結檔；runner 不得假裝由缺件契約重算成功。')
    process.exit(1)
  }
}

const targetContracts = readJson(`${ep}/forecast-contracts.json`)
const scan = readJson(`${ep}/reveal-scan-contract.json`)
const lock = readJson(`${ep}/definition-lock.json`)

// 母體來自 definition-lock 指名的來源集的 issuance snapshot。
// `forecast-contracts.parent_population` 只寫檔名（'published-calls.json'），不含集號，
// 集號的權威是 definition-lock.scoring_population.source_episode（開工第一件事就鎖的那個）。
const srcEp = lock?.scoring_population?.source_episode
if (!srcEp) { console.error('❌ definition-lock.scoring_population.source_episode 缺——母體來源沒鎖'); process.exit(1) }
const targetEpisodeNumber = Number(ep.slice(2))
const sourceContractRel = `${String(srcEp).toLowerCase()}/forecast-contracts.json`
if (targetEpisodeNumber >= 46) {
  assertLockedSource(lock.scoring_population.source_contract_snapshot, sourceContractRel, 'source_contract_snapshot')
}
const sourceContracts = readJson(sourceContractRel)
const parentRel = `${String(srcEp).toLowerCase()}/${sourceContracts.parent_population || 'published-calls.json'}`
if (targetEpisodeNumber >= 46) {
  assertLockedSource(lock.scoring_population.source_published_snapshot, parentRel, 'source_published_snapshot')
}
const parent = readJson(parentRel)

// target 端可 pin source issuance snapshot；有 pin 就 fail-closed 驗路徑與 bytes。
// 這讓 post-result ruling 無法悄悄把 EP44 原始契約一起改掉，再假裝是事前規則。
if (targetEpisodeNumber >= 46 && (!targetContracts.reveal_profile_source || !targetContracts.reveal_population_source)) {
  console.error('❌ target forecast-contracts 缺 reveal_profile_source/reveal_population_source mirrors')
  process.exit(1)
}
if (targetEpisodeNumber >= 46) {
  const ref = targetContracts.reveal_profile_source
  const lockedRef = lock.scoring_population.source_contract_snapshot
  if (ref.path !== lockedRef.path || ref.sha256 !== lockedRef.sha256) {
    console.error('❌ reveal_profile_source 必須 exact mirror definition-lock source_contract_snapshot，target 不是 authority')
    process.exit(1)
  }
}
if (targetEpisodeNumber >= 46) {
  const ref = targetContracts.reveal_population_source
  const lockedRef = lock.scoring_population.source_published_snapshot
  if (ref.path !== lockedRef.path || ref.sha256 !== lockedRef.sha256) {
    console.error('❌ reveal_population_source 必須 exact mirror definition-lock source_published_snapshot，target 不是 authority')
    process.exit(1)
  }
}

// 母體必須與 definition-lock 鎖的清單 exact equality——否則就是「開獎母體被偷改」
{
  const locked = [...(lock.scoring_population.codes || [])].sort()
  const inSnap = (parent.calls || []).filter((c) => c.scored !== false).map((c) => String(c.code)).sort()
  if (locked.join(',') !== inSnap.join(',')) {
    console.error('❌ 母體不符 definition-lock：')
    console.error(`   lock:     ${locked.join(', ')}`)
    console.error(`   snapshot: ${inSnap.join(', ')}`)
    process.exit(1)
  }
}

// ②格 stage_a（窗內紅天數）已於 2026-08-08 裁定作廢，不再參與判定。
// daily 讀入與 redDays() 保留只供歷史回放（EP42 舊尺審計），現行判定不讀它。
const dailyPath = arg('--daily') || path.join(podcastDir, ep, 'reveal-daily.json')
const dailyDoc = fs.existsSync(dailyPath) ? JSON.parse(fs.readFileSync(dailyPath, 'utf8')) : null
const daily = dailyDoc?.series || null
const baseDay = dailyDoc?.base_day || null
const officialDays = dailyDoc?.official_trading_days || null

// ── 尺：把散文 threshold 解析成可執行判斷 ──────────────────
// 契約裡 threshold 目前是自然語言字串（"excess > +2"），R2/R3 已定案要 typed 化。
// 在 typed 化落地前，這裡只認得下面這組固定樣式，**認不得就 throw**——
// 絕不猜，否則就是把歧義程式化（Codex R2 §Phase2 原話）。
const parseCmp = (s) => {
  // band 必須先試：單邊 regex 會在 "-2 <= excess <= +2" 裡先咬到後半段的 "excess <= +2"，
  // 於是 band 分支永遠不可達、partial 被靜默放寬成「excess <= +2」，q1 的 miss 變成不可能命中。
  // EP44 富邦金 excess −4.91（契約 miss: excess < −2）因此被判成平手，而平手不進分母——
  // 同一個 bug 少記一筆失準又縮小分母，方向對節目有利，這種錯最不該留。
  const band = String(s).match(/([+-]?\d+(?:\.\d+)?)\s*<=\s*excess\s*<=\s*([+-]?\d+(?:\.\d+)?)/)
  if (band) return { op: 'band', lo: Number(band[1]), hi: Number(band[2]) }
  const m = String(s).match(/excess\s*(<=|>=|<|>)\s*([+-]?\d+(?:\.\d+)?)/)
  if (m) return { op: m[1], value: Number(m[2]) }
  return null
}

// 自我檢查：這條規則被打穿過一次，往後每次跑都先驗 parser 本身。
// 契約是散文，代碼是 regex——兩者漂移沒有其他 gate 在管（--verify 是拿同一次運算自己驗自己）。
{
  const b = parseCmp('-2 <= excess <= +2')
  if (!b || b.op !== 'band' || b.lo !== -2 || b.hi !== 2) {
    console.error(`❌ parseCmp 自我檢查失敗：band 字串被解析成 ${JSON.stringify(b)}`)
    process.exit(1)
  }
}
const cmpHolds = (c, x) => {
  if (!c) return false
  if (c.op === 'band') return x >= c.lo && x <= c.hi
  if (c.op === '<') return x < c.value
  if (c.op === '<=') return x <= c.value
  if (c.op === '>') return x > c.value
  if (c.op === '>=') return x >= c.value
  return false
}

const LARGE_HIT_PP = (() => {
  const m = String(sourceContracts.large_hit_rule || '').match(/>=\s*(\d+(?:\.\d+)?)\s*pp/)
  return m ? Number(m[1]) : 10
})()

// ── ② 格 stage_a：窗內紅天數 ────────────────────────────────
// 契約明定 max(對前日收漲天數, 紅K天數)，分母是官方交易日數（不因停牌縮小）。
// series[0] 是報酬基準日，只用來當第一個觀察日的「前一日」，本身不計入天數。
const redDays = (series) => {
  if (!Array.isArray(series) || series.length < 2) return null
  let upVsPrev = 0
  let redK = 0
  let counted = 0
  for (let i = 1; i < series.length; i++) {
    const d = series[i]
    if (baseDay && !(d.date > baseDay)) continue
    counted++
    if (Number.isFinite(d.close) && Number.isFinite(series[i - 1].close) && d.close > series[i - 1].close) upVsPrev++
    if (Number.isFinite(d.close) && Number.isFinite(d.open) && d.close > d.open) redK++
  }
  return { upVsPrev, redK, max: Math.max(upVsPrev, redK), counted }
}

// ── 主計算 ─────────────────────────────────────────────────
const byCode = new Map(scan.rows.map((r) => [String(r.id), r]))
const sourceSnaps = sourceContracts.profile_snapshots || {}
const targetSnaps = targetContracts.profile_snapshots || {}
const adjudication = targetContracts.post_result_adjudication || null
const adjudicationSnaps = adjudication?.profile_snapshots || {}

if (adjudication && adjudication.source_episode !== String(srcEp).toUpperCase()) {
  console.error(`❌ post_result_adjudication.source_episode=${adjudication.source_episode}，與 definition-lock ${String(srcEp).toUpperCase()} 不符`)
  process.exit(1)
}

const sourceByCall = new Map()
for (const c of sourceContracts.contracts || []) {
  if (!c.call_id) { console.error(`❌ ${sourceContractRel}: contract 缺 call_id`); process.exit(1) }
  if (sourceByCall.has(c.call_id)) { console.error(`❌ ${sourceContractRel}: call_id 重複 ${c.call_id}`); process.exit(1) }
  sourceByCall.set(c.call_id, c)
}

// issuance contract 與公開母體 exact equality；profile 一律由逐檔 contract_profile 取，
// 絕不再用 call.quadrant 猜。quadrant 只留給輸出顯示。
const scoredParent = (parent.calls || []).filter((c) => c.scored !== false)
const parentCallIds = new Set(scoredParent.map((c) => c.call_id))
for (const call of scoredParent) {
  const c = sourceByCall.get(call.call_id)
  if (!c) { console.error(`❌ ${call.call_id}: source episode 缺逐檔 issuance contract`); process.exit(1) }
  if (!c.contract_profile || !sourceSnaps[c.contract_profile]) {
    console.error(`❌ ${call.call_id}: source contract_profile「${c.contract_profile || '（缺）'}」找不到 profile snapshot`)
    process.exit(1)
  }
}
for (const callId of sourceByCall.keys()) {
  if (!parentCallIds.has(callId)) { console.error(`❌ ${sourceContractRel}: 多出不在公開計分母體的 contract ${callId}`); process.exit(1) }
}

const qualifiers = adjudication?.qualifiers || []
const qualifierByCall = new Map()
for (const q of qualifiers) {
  if (!q.call_id || !q.type) { console.error('❌ post_result_adjudication.qualifiers 每筆都要有 call_id/type'); process.exit(1) }
  const key = `${q.call_id}::${q.type}`
  if (qualifierByCall.has(key)) { console.error(`❌ post-result qualifier 重複：${key}`); process.exit(1) }
  qualifierByCall.set(key, q)
}

const sourceParentByCall = new Map((parent.calls || []).map((call) => [call.call_id, call]))
for (const q of qualifiers.filter((item) => item.type === 'buy_flow_decay_below_50pct')) {
  const sourceCall = sourceParentByCall.get(q.call_id)
  if (!sourceCall) { console.error(`❌ ${q.call_id}: 衰退 qualifier 找不到 source published call`); process.exit(1) }
  const expectedSource = `${parentRel}#${q.call_id}.signal`
  if (q.source !== expectedSource) {
    console.error(`❌ ${q.call_id}: qualifier source 必須是 ${expectedSource}`)
    process.exit(1)
  }
  const match = String(sourceCall.signal ?? '').match(/上週\s*([\d,]+)\s*(?:張)?\s*(?:降到|→)\s*本週\s*([\d,]+)/)
  if (!match) {
    console.error(`❌ ${q.call_id}: source published signal 沒有可機械解析的上週→本週買量`)
    process.exit(1)
  }
  const prior = Number(match[1].replaceAll(',', ''))
  const issue = Number(match[2].replaceAll(',', ''))
  const ratio = Number((issue / prior).toFixed(6))
  if (q.prior_week_lots !== prior || q.issue_week_lots !== issue || q.issue_to_prior_ratio !== ratio) {
    console.error(`❌ ${q.call_id}: qualifier 數值與 source signal 不符；source=${prior}→${issue} (${ratio})`)
    process.exit(1)
  }
  if (!(prior > 0 && issue >= 0 && ratio < 0.5)) {
    console.error(`❌ ${q.call_id}: buy_flow_decay_below_50pct 條件不成立`)
    process.exit(1)
  }
}

const rulings = adjudication?.rulings || []
if (adjudication && (adjudication.authority !== 'owner' || adjudication.timing !== 'post_result')) {
  console.error('❌ post_result_adjudication 必須 authority=owner 且 timing=post_result')
  process.exit(1)
}
for (const ruling of rulings) {
  const applies = ruling.applies_to || {}
  const byIds = Array.isArray(applies.call_ids) && applies.call_ids.length > 0
  const byProfile = typeof applies.source_contract_profile === 'string' && applies.source_contract_profile.length > 0
  if (byIds === byProfile) {
    console.error(`❌ ${ruling.ruling_id || '未命名 ruling'}: applies_to 必須且只能選 call_ids 或 source_contract_profile`)
    process.exit(1)
  }
  if (byProfile && applies.coverage !== 'all_source_calls') {
    console.error(`❌ ${ruling.ruling_id}: profile 範圍 ruling 必須明寫 coverage=all_source_calls`)
    process.exit(1)
  }
  if (!ruling.effective_profile) { console.error(`❌ ${ruling.ruling_id}: 缺 effective_profile`); process.exit(1) }
  if (ruling.timing !== 'post_result') { console.error(`❌ ${ruling.ruling_id}: timing 必須是 post_result`); process.exit(1) }
  if (!adjudicationSnaps[ruling.effective_profile] && !targetSnaps[ruling.effective_profile]) {
    console.error(`❌ ${ruling.ruling_id}: effective_profile「${ruling.effective_profile}」沒有 target-side snapshot`)
    process.exit(1)
  }
}

const rulingsFor = (sourceCall) => rulings.filter((ruling) => {
  const applies = ruling.applies_to || {}
  if (Array.isArray(applies.call_ids)) return applies.call_ids.includes(sourceCall.call_id)
  return applies.source_contract_profile === sourceCall.contract_profile
})

// 「衰退」不是 q1/q4 通則，必須有逐檔 qualifier ＋ 專用 owner ruling/profile。
// 任一邊被刪都 BLOCK，不能偷偷落回 q1 再把華航算失準。
for (const q of qualifiers.filter((item) => item.type === 'buy_flow_decay_below_50pct')) {
  const sourceCall = sourceByCall.get(q.call_id)
  if (!sourceCall) { console.error(`❌ ${q.call_id}: 衰退 qualifier 找不到 source contract`); process.exit(1) }
  const dedicated = rulingsFor(sourceCall).filter((r) => r.requires_qualifier === q.type)
  if (dedicated.length !== 1) {
    console.error(`❌ ${q.call_id}: 衰退 qualifier「${q.type}」必須有且僅有一個專用 post-result owner ruling`)
    process.exit(1)
  }
  const prof = adjudicationSnaps[dedicated[0].effective_profile] || targetSnaps[dedicated[0].effective_profile]
  if (!prof || prof.direction !== 'fixed_verdict') {
    console.error(`❌ ${q.call_id}: 衰退 qualifier 的專用裁定 profile 必須是 fixed_verdict`)
    process.exit(1)
  }
}
for (const ruling of rulings.filter((r) => r.requires_qualifier)) {
  const ids = ruling.applies_to?.call_ids || []
  if (ids.length !== 1 || !qualifierByCall.has(`${ids[0]}::${ruling.requires_qualifier}`)) {
    console.error(`❌ ${ruling.ruling_id}: requires_qualifier=${ruling.requires_qualifier}，但 target 沒有唯一逐檔 qualifier`)
    process.exit(1)
  }
}

const evaluateProfile = (prof, excess, callId, trace, label) => {
  if (prof.direction === 'fixed_verdict') {
    if (!['大中', '中', '失準', '平手'].includes(prof.verdict)) {
      console.error(`❌ ${callId}: fixed_verdict profile 的 verdict 非法（${prof.verdict}）`)
      process.exit(1)
    }
    trace.push(`${label}: fixed_verdict → ${prof.verdict}`)
    return prof.verdict
  }

  if (prof.direction === 'two_stage_no_chase') {
    const sb = prof.stage_b_threshold
    const hit = parseCmp(sb?.hit)
    const miss = parseCmp(sb?.miss)
    if (!hit || !miss) { console.error(`❌ ${callId}: stage_b threshold 解析不了（${sb?.hit} / ${sb?.miss}）`); process.exit(1) }
    const verdict = cmpHolds(hit, excess) ? '中' : cmpHolds(miss, excess) ? '失準' : null
    if (!verdict) { console.error(`❌ ${callId}: stage_b 兩條都不成立，尺有洞（excess=${excess}）`); process.exit(1) }
    trace.push(`${label}: two_stage_no_chase（2026-08-08 stage_a 作廢）→ ${verdict}`)
    return verdict
  }

  const t = prof.threshold
  const hit = parseCmp(t?.hit)
  const miss = parseCmp(t?.miss)
  const partial = prof.tie_policy === 'none' ? null : parseCmp(t?.partial)
  if (!hit || !miss || (prof.tie_policy !== 'none' && !partial)) {
    console.error(`❌ ${callId}: threshold 解析不了（direction=${prof.direction}）`)
    process.exit(1)
  }
  const verdict = cmpHolds(hit, excess) ? '中'
    : partial && cmpHolds(partial, excess) ? '平手'
      : cmpHolds(miss, excess) ? '失準' : null
  if (!verdict) { console.error(`❌ ${callId}: threshold 尺有洞（excess=${excess}）`); process.exit(1) }
  trace.push(`${label}: threshold（${prof.direction}${prof.tie_policy === 'none' ? ' · no-tie' : ''}）→ ${verdict}`)
  return verdict
}

const largeHitUpgrade = (verdict, excess, trace, label) => {
  if (verdict !== '中' || Math.abs(excess) < LARGE_HIT_PP) return verdict
  trace.push(`${label}: |excess| ${Math.abs(excess).toFixed(2)} >= ${LARGE_HIT_PP}pp → 大中`)
  return '大中'
}

const expectedEffects = new Map((adjudication?.expected_effects || []).map((effect) => [effect.call_id, effect]))
if (expectedEffects.size !== (adjudication?.expected_effects || []).length) {
  console.error('❌ post_result_adjudication.expected_effects call_id 重複')
  process.exit(1)
}
const VERDICT_RANK = new Map([['失準', 0], ['平手', 1], ['中', 2], ['大中', 3]])
const classifyEffect = (baseline, effective) => {
  const delta = VERDICT_RANK.get(effective) - VERDICT_RANK.get(baseline)
  return delta > 0 ? 'favorable' : delta < 0 ? 'unfavorable' : 'unchanged'
}
const computedEffects = []

const results = []
for (const call of parent.calls || []) {
  if (call.scored === false) continue
  const code = String(call.code)
  const row = byCode.get(code)
  const trace = []
  const sourceCall = sourceByCall.get(call.call_id)
  const issuanceProfileId = sourceCall.contract_profile
  const issuanceProfile = sourceSnaps[issuanceProfileId]
  const matchingRulings = rulingsFor(sourceCall)
  if (matchingRulings.length > 1) {
    console.error(`❌ ${call.call_id}: 同時命中 ${matchingRulings.length} 個 post-result rulings，裁定不唯一`)
    process.exit(1)
  }
  const ruling = matchingRulings[0] || null
  const profileId = ruling?.effective_profile || issuanceProfileId
  const prof = ruling ? (adjudicationSnaps[profileId] || targetSnaps[profileId]) : issuanceProfile

  // 判定次序第 0 步：data_pending
  if (!row) {
    results.push({ call_id: call.call_id, code, name: call.name, quadrant: call.quadrant,
      verdict: 'data_pending', reason: '報酬掃描沒有這一檔', trace })
    continue
  }
  if (row.return_status !== 'ok' || !Number.isFinite(row.excess_pp_vs_taiex_total_return)) {
    results.push({ call_id: call.call_id, code, name: call.name, quadrant: call.quadrant,
      verdict: 'data_pending', reason: `return_status=${row.return_status}`, trace })
    continue
  }
  const excess = Number(row.excess_pp_vs_taiex_total_return)
  trace.push(`excess = ${excess.toFixed(4)} pp（${row.return_basis}）`)
  trace.push(`issuance contract: ${sourceContractRel}#${call.call_id} → ${issuanceProfileId}`)
  const baselineTrace = []
  let baselineVerdict = evaluateProfile(issuanceProfile, excess, call.call_id, baselineTrace, 'baseline')
  baselineVerdict = largeHitUpgrade(baselineVerdict, excess, baselineTrace, 'baseline large_hit_upgrade')
  trace.push(...baselineTrace)

  let verdict = baselineVerdict
  if (ruling) {
    trace.push(`⚠ post-result owner ruling ${ruling.ruling_id}（${adjudication.decided_at}；非事前 issuance 尺）`)
    verdict = evaluateProfile(prof, excess, call.call_id, trace, `effective ${profileId}`)
    verdict = largeHitUpgrade(verdict, excess, trace, 'effective large_hit_upgrade')
    const expected = expectedEffects.get(call.call_id)
    if (!expected) { console.error(`❌ ${call.call_id}: 有 post-result ruling 卻缺 expected_effects 稽核列`); process.exit(1) }
    if (expected.baseline_profile !== issuanceProfileId || expected.effective_profile !== profileId ||
        expected.baseline_verdict !== baselineVerdict || expected.effective_verdict !== verdict) {
      console.error(`❌ ${call.call_id}: owner ruling effect 漂移；宣告 ${expected.baseline_profile}/${expected.baseline_verdict} → ${expected.effective_profile}/${expected.effective_verdict}，實算 ${issuanceProfileId}/${baselineVerdict} → ${profileId}/${verdict}`)
      process.exit(1)
    }
    const computedEffect = classifyEffect(baselineVerdict, verdict)
    if (expected.effect_on_host !== computedEffect) {
      console.error(`❌ ${call.call_id}: effect_on_host 必須由 verdict 機械推導；宣告 ${expected.effect_on_host}，實算 ${computedEffect}`)
      process.exit(1)
    }
    computedEffects.push({ call_id: call.call_id, name: call.name, baseline_verdict: baselineVerdict,
      effective_verdict: verdict, effect_on_host: computedEffect })
    trace.push(`effect disclosure: ${baselineVerdict} → ${verdict}（${computedEffect}）`)
  }

  results.push({ call_id: call.call_id, code, name: call.name, quadrant: call.quadrant,
    issuance_profile: issuanceProfileId, profile: profileId, baseline_verdict: baselineVerdict,
    post_result_ruling: ruling?.ruling_id || null,
    excess_pp: Number(excess.toFixed(4)), verdict, trace })
}

for (const callId of expectedEffects.keys()) {
  if (!results.some((result) => result.call_id === callId && result.post_result_ruling)) {
    console.error(`❌ ${callId}: expected_effects 有列，但沒有實際套用 post-result ruling`)
    process.exit(1)
  }
}

// ── strip ─────────────────────────────────────────────────
const VERDICTS = ['大中', '中', '失準', '平手']
const strip = Object.fromEntries(VERDICTS.map((v) => [v, results.filter((r) => r.verdict === v).length]))
const pending = results.filter((r) => r.verdict === 'data_pending').length
// 命中率分母不含平手（契約既有口徑）
const denom = strip['大中'] + strip['中'] + strip['失準']
const hitRate = denom ? ((strip['大中'] + strip['中']) / denom) * 100 : null
const favorable = computedEffects.filter((effect) => effect.effect_on_host === 'favorable')
const unchanged = computedEffects.filter((effect) => effect.effect_on_host === 'unchanged')
const unfavorable = computedEffects.filter((effect) => effect.effect_on_host === 'unfavorable')
const transitionText = (effects) => effects.map((effect) =>
  `${effect.name} ${effect.baseline_verdict}→${effect.effective_verdict}`).join('、')
const disclosureParts = [
  `本次事後裁定有 ${favorable.length} 筆朝主持人有利方向移動：${transitionText(favorable) || '無'}`,
]
if (unfavorable.length) disclosureParts.push(`另有 ${unfavorable.length} 筆不利移動：${transitionText(unfavorable)}`)
if (unchanged.length) disclosureParts.push(`另有 ${unchanged.length} 筆不變：${transitionText(unchanged)}`)
const computedFavorableDisclosure = `${disclosureParts.join('；')}。不得把 ${hitRate === null ? '無法計算的' : `${hitRate.toFixed(1)}%`} 命中率寫成完全沿用事前尺的自然結果。`
if (adjudication && adjudication._favorable_effect_disclosure !== computedFavorableDisclosure) {
  console.error('❌ post_result_adjudication._favorable_effect_disclosure 與機械重算不一致')
  console.error(`   declared: ${adjudication._favorable_effect_disclosure || '（缺）'}`)
  console.error(`   computed: ${computedFavorableDisclosure}`)
  process.exit(1)
}

const out = {
  _purpose: '機械算出的開獎結果。verdict 由契約 ＋ 報酬掃描決定，不經 LLM。',
  _ruling: 'baseline 一律取 source episode 每檔 issuance contract/profile，不用象限猜。EP46 target 另存 2026-08-14 post-result owner rulings：華航混合 call 失準→平手、EP44 全部 q4 改套 @2 no-tie（崇越平手→中、智伸科中→中）；兩筆對主持人有利，明文留痕，不反寫 EP44 事前尺。',
  episode: ep,
  // deterministic artifact：裁定時間在 target post_result_adjudication.decided_at，
  // 這裡不得塞 wall-clock，否則相同輸入每次 --write 都會產生不同 bytes/hash。
  computed_at: null,
  parent_population: parentRel,
  source_contracts: sourceContractRel,
  target_contracts: `${ep}/forecast-contracts.json`,
  strip,
  data_pending: pending,
  hit_rate_pct: hitRate === null ? null : Number(hitRate.toFixed(1)),
  hit_rate_basis: '（大中＋中）÷（大中＋中＋失準）；平手不進分母',
  results,
}

// ── 輸出 ───────────────────────────────────────────────────
console.log(`=== ${ep.toUpperCase()} 機械開獎（母體 ${parentRel}）===`)
for (const r of results) {
  const ex = r.excess_pp === undefined ? '—' : `${r.excess_pp > 0 ? '+' : ''}${r.excess_pp.toFixed(2)}pp`
  console.log(`  ${r.code} ${String(r.name).padEnd(4)} q${r.quadrant}  ${String(r.verdict).padEnd(5)} ${ex.padStart(10)}`)
  for (const t of r.trace) console.log(`      ${t}`)
  if (r.reason) console.log(`      ⚠ ${r.reason}`)
}
console.log(`\nstrip: ${VERDICTS.map((v) => `${strip[v]} ${v}`).join(' / ')}` +
  (pending ? ` / ${pending} data_pending` : '') +
  (hitRate === null ? '' : ` ＝ 命中率 ${hitRate.toFixed(1)}%`))

let exitCode = 0

if (doVerify) {
  const popPath = path.join(podcastDir, ep, 'scoring-population.json')
  if (!fs.existsSync(popPath)) {
    console.log('\n--verify：無 scoring-population.json 可比對')
  } else {
    const pop = JSON.parse(fs.readFileSync(popPath, 'utf8'))
    const byCall = new Map((pop.items || []).map((i) => [String(i.stock).split(' ')[0], i]))
    const diffs = []
    for (const r of results) {
      const it = byCall.get(r.code)
      if (!it) { diffs.push(`${r.code} ${r.name}: 現有母體沒有這一檔`); continue }
      if (it.verdict !== r.verdict) diffs.push(`${r.code} ${r.name}: 現有「${it.verdict}」vs 機械「${r.verdict}」`)
    }
    console.log('')
    if (diffs.length) {
      console.error(`❌ --verify：${diffs.length} 筆與現有 scoring-population.json 不一致`)
      diffs.forEach((d) => console.error(`   ${d}`))
      console.error('   不一致不代表機械錯——也可能是現有檔是人工填的舊尺。逐筆看 trace 再定。')
      exitCode = 1
    } else {
      console.log(`PASS --verify：${results.length} 筆與現有 scoring-population.json 完全一致`)
    }
  }
}

if (doWrite) {
  const p = path.join(podcastDir, ep, 'verdicts.computed.json')
  fs.writeFileSync(p, `${JSON.stringify(out, null, 2)}\n`)
  console.log(`\n寫出 ${ep}/verdicts.computed.json`)
}

if (doSyncScoringPopulation) {
  const rel = `${ep}/scoring-population.json`
  const p = path.join(podcastDir, rel)
  if (!fs.existsSync(p)) {
    console.error(`❌ --sync-scoring-population：缺 ${rel}；本 producer 只對齊既有 card-first 母體，不自行發明證據列`)
    process.exit(1)
  }
  if (pending) {
    console.error(`❌ --sync-scoring-population：仍有 ${pending} 筆 data_pending，不寫半套終局`)
    process.exit(1)
  }
  const pop = JSON.parse(fs.readFileSync(p, 'utf8'))
  const resultByCode = new Map(results.map((result) => [result.code, result]))
  const itemCodes = (pop.items || []).map((item) => String(item.stock || '').match(/\d{4,6}[A-Z]?/)?.[0] ?? null)
  const missing = [...resultByCode.keys()].filter((code) => !itemCodes.includes(code))
  const extra = itemCodes.filter((code) => !resultByCode.has(code))
  if (missing.length || extra.length || itemCodes.some((code) => !code)) {
    console.error(`❌ --sync-scoring-population：母體不相等（missing=${missing.join(',') || 'none'}；extra=${extra.join(',') || 'none'}）`)
    process.exit(1)
  }
  pop.verification_status = 'computed'
  pop.note = 'items 由 tools/compute-verdicts.mjs --sync-scoring-population 對齊；verdict/excess/profile/trace 不得手改，改判定要回到 source issuance contract 與 target post-result adjudication。'
  pop.expected_strip = strip
  pop.hit_rate_pct = out.hit_rate_pct
  pop.hit_rate_basis = out.hit_rate_basis
  pop.verdict_provenance = {
    source_contracts: sourceContractRel,
    target_contracts: `${ep}/forecast-contracts.json`,
    post_result_adjudication: adjudication ? {
      schema_version: adjudication.schema_version,
      decided_at: adjudication.decided_at,
      authority: adjudication.authority,
      timing: adjudication.timing,
      favorable_effect_disclosure: computedFavorableDisclosure,
      effects: computedEffects,
    } : null,
  }
  pop.items = pop.items.map((item) => {
    const code = String(item.stock).match(/\d{4,6}[A-Z]?/)[0]
    const result = resultByCode.get(code)
    return {
      ...item,
      verdict: result.verdict,
      excess_pp: result.excess_pp,
      contract_profile: result.issuance_profile,
      effective_profile: result.profile,
      baseline_verdict: result.baseline_verdict,
      post_result_ruling: result.post_result_ruling,
      effect_on_host: expectedEffects.get(result.call_id)?.effect_on_host ?? null,
      verdict_trace: result.trace,
    }
  })
  fs.writeFileSync(p, `${JSON.stringify(pop, null, 2)}\n`)
  console.log(`\nSYNCED: ${rel}（保留 ${pop.items.length} 筆 card/evidence 欄，只覆寫機械 verdict 派生欄）`)
}

process.exit(exitCode)
