import { isDeepStrictEqual } from 'node:util'

export const STRATEGY_GOVERNANCE_FREEZE_SCHEMA = 'q1-strategy-governance-freeze/v1'
export const Q1_KPI_SCHEMA = 'q1-positive-performance/v1'

export const REQUIRED_SOURCE_KEYS = Object.freeze([
  'biaotai_scan',
  'selection_first_pass',
  'selection_preflight',
  'selection_finalization',
  'published_calls',
  'forecast_contracts',
])

const ISSUANCE_SOURCE_KEYS = Object.freeze([
  'biaotai_scan',
  'selection_first_pass',
  'selection_preflight',
  'selection_finalization',
])

const HIT_VERDICTS = new Set(['中', '大中'])
const BASELINE_VERDICTS = new Set([...HIT_VERDICTS, '平手', '失準'])
const POLICY_PIN_KEYS = Object.freeze(['path', 'version', 'sha256'])
const EPISODE_STATE_KEYS = Object.freeze([
  'episode',
  'selection_slot_date',
  'selection_slot_label',
  'status',
  'gate_outcome',
  'status_reason',
  'required_sources',
  'blocked_by_source',
  'publication_eligibility',
  'formal_scoring_eligible',
  'paired_strategy_evaluable',
  'q1_kpi_status',
])

export class StrategyGovernanceError extends Error {
  constructor(message) {
    super(message)
    this.name = 'StrategyGovernanceError'
  }
}

function fail(message) {
  throw new StrategyGovernanceError(message)
}

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function exactKeys(value, expected, label) {
  if (!isObject(value)) fail(`${label} 必須是 object`)
  const actual = Object.keys(value).sort()
  const wanted = [...expected].sort()
  if (!isDeepStrictEqual(actual, wanted)) {
    fail(`${label} 欄位必須 exact ${wanted.join('/')}；收到 ${actual.join('/') || '(empty)'}`)
  }
}

function nonEmptyString(value, label) {
  if (typeof value !== 'string' || !value.trim()) fail(`${label} 必須是非空字串`)
  return value
}

function normalizedEpisode(value, label = 'episode') {
  const episode = nonEmptyString(value, label).toLowerCase()
  if (!/^ep[1-9]\d*$/u.test(episode)) fail(`${label} 必須是 ep<N>：${value}`)
  return episode
}

function isoDate(value, label) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/u.test(value)) {
    fail(`${label} 必須是 YYYY-MM-DD`)
  }
  const parsed = new Date(`${value}T00:00:00Z`)
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    fail(`${label} 不是有效日期：${value}`)
  }
  return value
}

export function weekdayLabel(value) {
  const date = isoDate(value, 'date')
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][
    new Date(`${date}T00:00:00Z`).getUTCDay()
  ]
  return `${date}(${weekday})`
}

function sha256(value, label) {
  if (typeof value !== 'string' || !/^[a-f0-9]{64}$/u.test(value)) {
    fail(`${label} 必須是小寫 64 位 sha256`)
  }
  return value
}

function repoRelativePath(value, label) {
  const rel = nonEmptyString(value, label)
  if (rel.startsWith('/') || rel.includes('\\') || rel.split('/').includes('..')) {
    fail(`${label} 必須是無 traversal 的 repo-relative POSIX path：${rel}`)
  }
  return rel
}

function validatePolicyPin(pin, label) {
  exactKeys(pin, POLICY_PIN_KEYS, label)
  repoRelativePath(pin.path, `${label}.path`)
  nonEmptyString(pin.version, `${label}.version`)
  sha256(pin.sha256, `${label}.sha256`)
  return pin
}

function validateRequiredSources(value, episode, label = 'required_sources') {
  exactKeys(value, REQUIRED_SOURCE_KEYS, label)
  for (const key of REQUIRED_SOURCE_KEYS) {
    const rel = repoRelativePath(value[key], `${label}.${key}`)
    if (!rel.startsWith(`${episode}/`)) {
      fail(`${label}.${key} 必須位於 ${episode}/：${rel}`)
    }
  }
  return value
}

function validateEpisodeState(state, expectedEpisode, expectedSlot) {
  exactKeys(state, EPISODE_STATE_KEYS, 'current_episode_state')
  const episode = normalizedEpisode(state.episode, 'current_episode_state.episode')
  if (episode !== expectedEpisode) fail('current_episode_state.episode 必須等於 effective_episode')
  const slot = isoDate(state.selection_slot_date, 'current_episode_state.selection_slot_date')
  if (weekdayLabel(slot) !== state.selection_slot_label) {
    fail('current_episode_state.selection_slot_label 必須由 selection_slot_date 計算')
  }
  if (state.selection_slot_label !== expectedSlot) {
    fail('current_episode_state.selection_slot_label 必須等於 effective_slot')
  }
  validateRequiredSources(state.required_sources, episode)
  if (!Array.isArray(state.blocked_by_source)) fail('current_episode_state.blocked_by_source 必須是 array')
  const allowedSources = new Set(Object.values(state.required_sources))
  const seen = new Set()
  for (const [index, rel] of state.blocked_by_source.entries()) {
    repoRelativePath(rel, `current_episode_state.blocked_by_source[${index}]`)
    if (!allowedSources.has(rel)) fail(`blocked_by_source 不是 required source：${rel}`)
    if (seen.has(rel)) fail(`blocked_by_source 重複：${rel}`)
    seen.add(rel)
  }
  const allowedStatuses = new Set(['blocked_by_source', 'source_ready', 'formal'])
  if (!allowedStatuses.has(state.status)) fail(`current_episode_state.status 不合法：${state.status}`)
  if (!['BLOCKED_BY_SOURCE', 'SHADOW_ONLY', 'FORMAL'].includes(state.gate_outcome)) {
    fail(`current_episode_state.gate_outcome 不合法：${state.gate_outcome}`)
  }
  const allowedReasons = new Set([
    'issuance_not_finalized',
    'publication_contract_missing',
    'publication_not_verified',
    'formal_publication_verified',
  ])
  if (!allowedReasons.has(state.status_reason)) {
    fail(`current_episode_state.status_reason 不合法：${state.status_reason}`)
  }
  if (!['shadow_only', 'formal'].includes(state.publication_eligibility)) {
    fail(`current_episode_state.publication_eligibility 不合法：${state.publication_eligibility}`)
  }
  if (typeof state.formal_scoring_eligible !== 'boolean') {
    fail('current_episode_state.formal_scoring_eligible 必須是 boolean')
  }
  if (typeof state.paired_strategy_evaluable !== 'boolean') {
    fail('current_episode_state.paired_strategy_evaluable 必須是 boolean')
  }
  if (!['not_computable', 'shadow_only', 'eligible_when_settled'].includes(state.q1_kpi_status)) {
    fail(`current_episode_state.q1_kpi_status 不合法：${state.q1_kpi_status}`)
  }
  if (state.status === 'blocked_by_source') {
    if (!state.blocked_by_source.length) fail('blocked_by_source status 必須列出缺少來源')
    if (
      state.gate_outcome !== 'BLOCKED_BY_SOURCE'
      || state.publication_eligibility !== 'shadow_only'
      || state.formal_scoring_eligible !== false
      || state.paired_strategy_evaluable !== false
      || state.q1_kpi_status !== 'not_computable'
    ) {
      fail('blocked_by_source 只能是 shadow_only／不可正式計分／不可 paired evaluation')
    }
  }
  if (state.status === 'formal') {
    if (
      state.blocked_by_source.length
      || state.gate_outcome !== 'FORMAL'
      || state.publication_eligibility !== 'formal'
      || state.formal_scoring_eligible !== true
      || state.q1_kpi_status !== 'eligible_when_settled'
    ) fail('formal state 與 publication／KPI eligibility 矛盾')
  }
  return state
}

export function validateFreezeConfig(config) {
  exactKeys(config, [
    'schema_version',
    'effective_episode',
    'effective_slot',
    'minimum_frozen_friday_runs',
    'live_policy',
    'shadow_policy',
    'promotion',
    'current_episode_state',
  ], 'freeze')
  if (config.schema_version !== STRATEGY_GOVERNANCE_FREEZE_SCHEMA) {
    fail(`freeze.schema_version 必須是 ${STRATEGY_GOVERNANCE_FREEZE_SCHEMA}`)
  }
  const episode = normalizedEpisode(config.effective_episode, 'freeze.effective_episode')
  const slotMatch = nonEmptyString(config.effective_slot, 'freeze.effective_slot')
    .match(/^(\d{4}-\d{2}-\d{2})\(([A-Z][a-z]{2})\)$/u)
  if (!slotMatch || weekdayLabel(slotMatch[1]) !== config.effective_slot) {
    fail('freeze.effective_slot 必須是正確 weekday 的 YYYY-MM-DD(Ddd)')
  }
  if (slotMatch[2] !== 'Fri') fail('freeze.effective_slot 必須是 Friday')
  if (!Number.isInteger(config.minimum_frozen_friday_runs) || config.minimum_frozen_friday_runs < 1) {
    fail('freeze.minimum_frozen_friday_runs 必須是正整數')
  }
  validatePolicyPin(config.live_policy, 'freeze.live_policy')
  validatePolicyPin(config.shadow_policy, 'freeze.shadow_policy')
  if (config.live_policy.version === config.shadow_policy.version) {
    fail('live_policy 與 shadow_policy version 不得相同')
  }
  exactKeys(config.promotion, [
    'automatic_adoption',
    'minimum_informative_divergence_cohorts',
    'owner_threshold_status',
  ], 'freeze.promotion')
  if (config.promotion.automatic_adoption !== false) fail('promotion.automatic_adoption 必須是 false')
  if (
    !Number.isInteger(config.promotion.minimum_informative_divergence_cohorts)
    || config.promotion.minimum_informative_divergence_cohorts < 1
  ) fail('promotion.minimum_informative_divergence_cohorts 必須是正整數')
  if (config.promotion.owner_threshold_status !== 'ABSENT') {
    fail('owner threshold 未定義時 promotion.owner_threshold_status 必須是 ABSENT')
  }
  validateEpisodeState(config.current_episode_state, episode, config.effective_slot)
  return config
}

export function validatePolicyPins(config, actualPolicies) {
  validateFreezeConfig(config)
  exactKeys(actualPolicies, ['live_policy', 'shadow_policy'], 'actualPolicies')
  for (const key of ['live_policy', 'shadow_policy']) {
    validatePolicyPin(actualPolicies[key], `actualPolicies.${key}`)
    if (!isDeepStrictEqual(actualPolicies[key], config[key])) {
      fail(`${key} path/version/sha256 與 frozen bytes 不一致`)
    }
  }
  return true
}

function validateSourceExistence(sourceExists) {
  exactKeys(sourceExists, REQUIRED_SOURCE_KEYS, 'source_exists')
  for (const key of REQUIRED_SOURCE_KEYS) {
    if (typeof sourceExists[key] !== 'boolean') fail(`source_exists.${key} 必須是 boolean`)
  }
}

function stockIds(values, label) {
  if (!Array.isArray(values)) fail(`${label} 必須是 array`)
  const normalized = values.map((value, index) => {
    const id = String(value ?? '').trim()
    if (!/^[1-9]\d{3}$/u.test(id)) fail(`${label}[${index}] 必須是四碼普通股代號`)
    return id
  })
  if (new Set(normalized).size !== normalized.length) fail(`${label} 不得有重複 stock id`)
  return normalized
}

function parsePublicationTime(value, label) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:T.*)?$/u.test(value)) {
    fail(`${label} 必須是 ISO date/datetime`)
  }
  const parsed = Date.parse(value.length === 10 ? `${value}T00:00:00Z` : value)
  if (!Number.isFinite(parsed)) fail(`${label} 不是有效 ISO date/datetime：${value}`)
  return parsed
}

export function assessFormalPublication(publication) {
  if (publication == null) {
    return {
      formal: false,
      publication_eligibility: 'shadow_only',
      reasons: ['publication_missing'],
    }
  }
  exactKeys(publication, [
    'proof_type',
    'published_at',
    'observation_start',
    'frozen_q1_stock_ids',
    'published_q1_stock_ids',
  ], 'publication')
  nonEmptyString(publication.proof_type, 'publication.proof_type')
  const publishedAt = parsePublicationTime(publication.published_at, 'publication.published_at')
  const observationStart = parsePublicationTime(
    isoDate(publication.observation_start, 'publication.observation_start'),
    'publication.observation_start',
  )
  const frozen = stockIds(publication.frozen_q1_stock_ids, 'publication.frozen_q1_stock_ids')
  const published = stockIds(publication.published_q1_stock_ids, 'publication.published_q1_stock_ids')
  const reasons = []
  if (publication.proof_type !== 'url_verified') reasons.push('proof_not_url_verified')
  if (publishedAt >= observationStart) reasons.push('publication_not_before_observation')
  if (!isDeepStrictEqual([...frozen].sort(), [...published].sort())) reasons.push('q1_roster_mismatch')
  return {
    formal: reasons.length === 0,
    publication_eligibility: reasons.length ? 'shadow_only' : 'formal',
    reasons,
  }
}

export function deriveEpisodeSourceState({
  episode,
  selectionSlotDate,
  requiredSources,
  sourceExists,
  publication = null,
}) {
  const normalized = normalizedEpisode(episode)
  const slot = isoDate(selectionSlotDate, 'selectionSlotDate')
  validateRequiredSources(requiredSources, normalized)
  validateSourceExistence(sourceExists)
  const missing = REQUIRED_SOURCE_KEYS
    .filter((key) => !sourceExists[key])
    .map((key) => requiredSources[key])
  if (missing.length) {
    const issuanceMissing = ISSUANCE_SOURCE_KEYS.some((key) => !sourceExists[key])
    return {
      episode: normalized,
      selection_slot_date: slot,
      selection_slot_label: weekdayLabel(slot),
      status: 'blocked_by_source',
      gate_outcome: 'BLOCKED_BY_SOURCE',
      status_reason: issuanceMissing ? 'issuance_not_finalized' : 'publication_contract_missing',
      required_sources: { ...requiredSources },
      blocked_by_source: missing,
      publication_eligibility: 'shadow_only',
      formal_scoring_eligible: false,
      paired_strategy_evaluable: false,
      q1_kpi_status: 'not_computable',
    }
  }
  const publicationAssessment = assessFormalPublication(publication)
  const formal = publicationAssessment.formal
  return {
    episode: normalized,
    selection_slot_date: slot,
    selection_slot_label: weekdayLabel(slot),
    status: formal ? 'formal' : 'source_ready',
    gate_outcome: formal ? 'FORMAL' : 'SHADOW_ONLY',
    status_reason: formal ? 'formal_publication_verified' : 'publication_not_verified',
    required_sources: { ...requiredSources },
    blocked_by_source: [],
    publication_eligibility: publicationAssessment.publication_eligibility,
    formal_scoring_eligible: formal,
    paired_strategy_evaluable: false,
    q1_kpi_status: formal ? 'eligible_when_settled' : 'shadow_only',
  }
}

export function validateIssuanceFinalization({
  episode,
  selectionSlotDate,
  finalization,
  sourceSha256,
}) {
  const normalized = normalizedEpisode(episode)
  const slot = isoDate(selectionSlotDate, 'selectionSlotDate')
  if (!isObject(finalization)) fail('finalization 必須是 object')
  if (finalization.contract_version !== 'selected-prefix-finalization-v1') {
    fail('finalization.contract_version 必須是 selected-prefix-finalization-v1')
  }
  if (normalizedEpisode(finalization.episode, 'finalization.episode') !== normalized) {
    fail('finalization.episode 與 cohort episode 不一致')
  }
  if (finalization.selection_slot_date !== slot) {
    fail('finalization.selection_slot_date 與 frozen slot 不一致')
  }
  exactKeys(sourceSha256, [
    'biaotai_scan',
    'selection_first_pass',
    'selection_preflight',
  ], 'sourceSha256')
  for (const [key, markerField] of [
    ['biaotai_scan', 'scan_sha256'],
    ['selection_first_pass', 'first_pass_sha256'],
    ['selection_preflight', 'receipt_sha256'],
  ]) {
    sha256(sourceSha256[key], `sourceSha256.${key}`)
    sha256(finalization[markerField], `finalization.${markerField}`)
    if (finalization[markerField] !== sourceSha256[key]) {
      fail(`finalization.${markerField} 與 current ${key} bytes 不一致`)
    }
  }
  return true
}

function round6(value) {
  return Math.round((value + Number.EPSILON) * 1e6) / 1e6
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

function quadrant(value) {
  const parsed = Number(value)
  return Number.isInteger(parsed) ? parsed : null
}

function identityText(value, label) {
  const normalized = String(value ?? '').trim()
  if (!normalized) fail(`${label} 必須是非空 identity`)
  return normalized
}

export function computeQ1Kpi({ publishedCalls, verdicts }) {
  if (!isObject(publishedCalls) || !Array.isArray(publishedCalls.calls)) {
    fail('publishedCalls.calls 必須是 array')
  }
  if (!isObject(verdicts) || !Array.isArray(verdicts.results)) {
    fail('verdicts.results 必須是 array')
  }
  // 2026-08-30 起四象限 Q1 只是研究主線的呈現位置。舊 A3/A2 Q1 KPI
  // 只能吃自己發行的籌碼型 call，不得因為新策略也放在 quadrant=1
  // 就偷把新策略的成績算進舊實驗。
  const q1Calls = publishedCalls.calls.filter(
    (call) => call?.scored !== false
      && quadrant(call?.quadrant) === 1
      && !['research_mainline_ambush', 'q1_rule_trial'].includes(call?.source_status_code),
  )
  const issuedIds = new Set()
  for (const [index, call] of q1Calls.entries()) {
    const callId = nonEmptyString(call?.call_id, `publishedCalls.calls[Q1:${index}].call_id`)
    identityText(call?.code, `publishedCalls.calls[Q1:${index}].code`)
    identityText(call?.name, `publishedCalls.calls[Q1:${index}].name`)
    if (issuedIds.has(callId)) fail(`published Q1 call_id 重複：${callId}`)
    issuedIds.add(callId)
  }
  const resultById = new Map()
  for (const [index, result] of verdicts.results.entries()) {
    if (!issuedIds.has(result?.call_id)) continue
    const callId = nonEmptyString(result?.call_id, `verdicts.results[${index}].call_id`)
    if (resultById.has(callId)) fail(`verdict result call_id 重複：${callId}`)
    resultById.set(callId, result)
  }
  let hitCount = 0
  let tieCount = 0
  let missCount = 0
  const excess = []
  for (const call of q1Calls) {
    const result = resultById.get(call.call_id)
    if (!result) fail(`published Q1 call 缺 verdict result：${call.call_id}`)
    if (quadrant(result.quadrant) !== 1) {
      fail(`Q1 call ${call.call_id} 的 verdict quadrant 不是 1`)
    }
    if (identityText(result.code, `verdict ${call.call_id}.code`) !== identityText(call.code, `call ${call.call_id}.code`)) {
      fail(`Q1 call ${call.call_id} 的 verdict code 與 published call 不一致`)
    }
    if (identityText(result.name, `verdict ${call.call_id}.name`) !== identityText(call.name, `call ${call.call_id}.name`)) {
      fail(`Q1 call ${call.call_id} 的 verdict name 與 published call 不一致`)
    }
    if (!Object.hasOwn(result, 'baseline_verdict')) {
      fail(`Q1 call ${call.call_id} 缺 baseline_verdict；不得改用 post-result verdict`)
    }
    if (!BASELINE_VERDICTS.has(result.baseline_verdict)) {
      fail(`Q1 call ${call.call_id} baseline_verdict 不合法：${String(result.baseline_verdict)}`)
    }
    if (!Number.isFinite(result.excess_pp)) fail(`Q1 call ${call.call_id} excess_pp 必須是 finite number`)
    if (HIT_VERDICTS.has(result.baseline_verdict)) hitCount += 1
    else if (result.baseline_verdict === '平手') tieCount += 1
    else missCount += 1
    excess.push(result.excess_pp)
  }
  const issuedCount = q1Calls.length
  const legacyDenominator = hitCount + missCount
  const ignoredNonQ1 = verdicts.results.filter((result) => quadrant(result?.quadrant) !== 1).length
  const ignoredUnissuedQ1 = verdicts.results.filter(
    (result) => quadrant(result?.quadrant) === 1 && !issuedIds.has(result?.call_id),
  ).length
  return {
    schema_version: Q1_KPI_SCHEMA,
    denominator_policy: 'all_issued_q1_including_ties',
    verdict_field: 'baseline_verdict',
    excluded_quadrants: [2, 3, 4],
    issued_q1_count: issuedCount,
    hit_count: hitCount,
    tie_count: tieCount,
    miss_count: missCount,
    positive_success_rate_all_issued_pct: issuedCount ? round6((hitCount / issuedCount) * 100) : null,
    legacy_ex_tie_hit_rate_pct: legacyDenominator
      ? round6((hitCount / legacyDenominator) * 100)
      : null,
    mean_excess_pp: issuedCount
      ? round6(excess.reduce((sum, value) => sum + value, 0) / issuedCount)
      : null,
    median_excess_pp: issuedCount ? round6(median(excess)) : null,
    ignored_non_q1_result_count: ignoredNonQ1,
    ignored_unissued_q1_result_count: ignoredUnissuedQ1,
  }
}

export function validateQ1KpiProjection({ publishedCalls, verdicts, projection }) {
  const expected = computeQ1Kpi({ publishedCalls, verdicts })
  if (!isDeepStrictEqual(projection, expected)) {
    fail('Q1 KPI projection 與 published Q1 calls × baseline_verdict deterministic recompute 不一致')
  }
  return true
}
