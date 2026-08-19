import { createHash } from 'node:crypto'
import {
  closeSync,
  existsSync,
  fsyncSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, isAbsolute, relative, resolve } from 'node:path'

export const INDEX_VERSION = 'strategy-experiment-issuance-index-v1'
export const RECEIPT_VERSION = 'selected-prefix-preflight-v1'
export const EXPERIMENT_VERSION = 'selected-prefix-union-preflight-v1'
export const EXPERIMENT_ID = 'q1-a2-live-vs-a1-shadow'
export const OUTCOME_VERSION = 'strategy-paired-outcome-v1'
export const LEDGER_VERSION = 'strategy-paired-evaluation-ledger-v1'
export const ROW_VERSION = 'strategy-paired-evaluation-row-v1'
export const REPORT_VERSION = 'strategy-paired-evaluation-report-v1'
export const UNION_RETURN_SOURCE_VERSION = 'strategy-union-return-source-v2'
export const COVERAGE_FAILURE_VERSION = 'strategy-outcome-coverage-failure-v1'
export const COVERAGE_MAX_ATTEMPTS = 3
export const COVERAGE_DEADLINE_DAYS_AFTER_WINDOW = 3
export const COVERAGE_MIN_ATTEMPTS_BEFORE_DEADLINE_TERMINAL = 2
export const DISPOSITIONS = Object.freeze([
  'week_void',
  'no_divergence',
  'paired_incomplete',
  'paired_informative',
])
export const REPORT_METRIC_KEYS = Object.freeze([
  'a2_weekly_baseline_hit_rate_pct',
  'a1_weekly_baseline_hit_rate_pct',
  'a2_week_win_rate_pct',
  'a1_week_win_rate_pct',
  'tied_week_rate_pct',
  'a2_mean_week_excess_pp',
  'a1_mean_week_excess_pp',
  'mean_week_excess_delta_pp_a2_minus_a1',
])

const HEX64 = /^[0-9a-f]{64}$/
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const STOCK_ID = /^\d{4}$/
const FORBIDDEN_OUTCOME_KEYS = new Set([
  'effective_verdict',
  'post_result_ruling',
  'post_result_ruling_id',
  'effect_on_host',
  'ruling',
  'verdict',
])
const BASELINE_VERDICTS = new Set(['大中', '中', '失準', '平手'])
const ARMS = Object.freeze(['a2_live', 'a1_shadow'])
const COVERAGE_FAILURE_REASONS = new Set([
  'SOURCE_FETCH_FAILED',
  'BASELINE_MISSING',
  'WINDOW_END_MISSING',
  'STOCK_COVERAGE_INCOMPLETE',
  'BENCHMARK_COVERAGE_INCOMPLETE',
  'CORPORATE_ACTION_UNVERIFIED',
])
const MARKET_DATASETS = new Set([
  'TWSE_MI_INDEX',
  'TPEX_DAILY_QUOTES',
  'TWSE_TWT49U',
  'TWSE_TWT49U_DETAIL',
  'TPEX_EXRIGHT_PREPOST',
  'TPEX_CORPORATE_ACTION_LEDGER',
])

export class EvaluationContractError extends Error {}

export function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`
  }
  return JSON.stringify(value)
}

export function sha256Text(value) {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}

export function sha256Object(value) {
  return sha256Text(stableJson(value))
}

function fail(message) {
  throw new EvaluationContractError(message)
}

function object(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(`${label} 必須是 object`)
  return value
}

function exactKeys(value, allowed, label) {
  object(value, label)
  const extras = Object.keys(value).filter((key) => !allowed.includes(key))
  const missing = allowed.filter((key) => !Object.hasOwn(value, key))
  if (extras.length) fail(`${label} 有未知欄位：${extras.join(', ')}`)
  if (missing.length) fail(`${label} 缺欄位：${missing.join(', ')}`)
}

function hex(value, label) {
  if (typeof value !== 'string' || !HEX64.test(value)) fail(`${label} 必須是 64 位小寫 SHA-256`)
  return value
}

function isoDate(value, label) {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) fail(`${label} 必須是 YYYY-MM-DD`)
  const [year, month, day] = value.split('-').map(Number)
  const parsed = new Date(Date.UTC(year, month - 1, day))
  if (
    parsed.getUTCFullYear() !== year
    || parsed.getUTCMonth() !== month - 1
    || parsed.getUTCDate() !== day
  ) fail(`${label} 不是有效日期：${value}`)
  return value
}

function weekdayLabel(value) {
  const date = isoDate(value, 'date')
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(`${date}T00:00:00Z`).getUTCDay()]
  return `${date}(${weekday})`
}

function addCalendarDays(value, days) {
  const date = new Date(`${isoDate(value, 'date')}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

function assertLabel(value, date, label) {
  if (value !== weekdayLabel(date)) fail(`${label} 必須是 ${weekdayLabel(date)}`)
}

function finite(value, label) {
  if (typeof value !== 'number' || !Number.isFinite(value)) fail(`${label} 必須是有限 number`)
  return value
}

function stockIds(value, label, { allowEmpty = true } = {}) {
  if (!Array.isArray(value) || (!allowEmpty && value.length === 0)) fail(`${label} 必須是 array`)
  const ids = value.map((id, index) => {
    if (typeof id !== 'string' || !STOCK_ID.test(id)) fail(`${label}[${index}] 必須是四碼股票代號`)
    return id
  })
  if (new Set(ids).size !== ids.length) fail(`${label} 有重複股票代號`)
  return ids
}

function hashMap(value, label) {
  object(value, label)
  for (const [key, digest] of Object.entries(value)) {
    if (!key) fail(`${label} 不得有空 key`)
    hex(digest, `${label}.${key}`)
  }
  return value
}

function parseJson(raw, label) {
  try {
    return JSON.parse(raw)
  } catch (error) {
    fail(`${label} 不是合法 JSON：${error.message}`)
  }
}

function resolveRef(basePath, refPath) {
  return isAbsolute(refPath) ? refPath : resolve(dirname(basePath), refPath)
}

function assertRealFileContained(root, path, label) {
  let rootReal
  let pathReal
  try {
    rootReal = realpathSync(root)
    pathReal = realpathSync(path)
  } catch (error) {
    fail(`${label} realpath 無法解析：${error.message}`)
  }
  const rel = relative(rootReal, pathReal)
  if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) {
    fail(`${label} realpath 逃出 canonical root`)
  }
  if (!statSync(pathReal).isFile()) fail(`${label} 必須是 regular file`)
  return pathReal
}

function assertRealDirectoryContained(root, path, label) {
  let rootReal
  let pathReal
  try {
    rootReal = realpathSync(root)
    pathReal = realpathSync(path)
  } catch (error) {
    fail(`${label} realpath 無法解析：${error.message}`)
  }
  const rel = relative(rootReal, pathReal)
  if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) {
    fail(`${label} realpath 逃出 canonical root`)
  }
  if (!statSync(pathReal).isDirectory()) fail(`${label} 必須是 directory`)
  return pathReal
}

function canonicalEvaluationLayout(artifactPath, expectedLeaf) {
  const leaf = dirname(resolve(artifactPath))
  const evaluationRoot = dirname(leaf)
  const dataRoot = dirname(evaluationRoot)
  if (
    basename(leaf) !== expectedLeaf
    || basename(evaluationRoot) !== 'strategy-evaluation'
    || basename(dataRoot) !== 'data'
  ) fail(`${expectedLeaf} artifact 不在 canonical podcast/data/strategy-evaluation layout`)
  assertRealDirectoryContained(dataRoot, evaluationRoot, 'strategy-evaluation root')
  assertRealDirectoryContained(evaluationRoot, leaf, `${expectedLeaf} root`)
  return { dataRoot, evaluationRoot, leaf }
}

function validateRef(ref, label) {
  exactKeys(ref, ['path', 'sha256'], label)
  if (typeof ref.path !== 'string' || !ref.path.trim()) fail(`${label}.path 必須是非空字串`)
  hex(ref.sha256, `${label}.sha256`)
  return ref
}

function readPinnedJson(indexPath, ref, label) {
  validateRef(ref, label)
  const path = resolveRef(indexPath, ref.path)
  if (!existsSync(path)) fail(`${label}.path 不存在：${path}`)
  const raw = readFileSync(path, 'utf8')
  if (sha256Text(raw) !== ref.sha256) fail(`${label}.sha256 與目前檔案 bytes 不一致`)
  return { path, raw, value: parseJson(raw, label) }
}

function validateWindow(window, label) {
  exactKeys(window, ['start', 'end', 'source'], label)
  isoDate(window.start, `${label}.start`)
  isoDate(window.end, `${label}.end`)
  if (window.end < window.start) fail(`${label}.end 不得早於 start`)
  if (typeof window.source !== 'string' || !window.source) fail(`${label}.source 必須是非空字串`)
  return window
}

function ensureNoForbiddenKeys(value, label = 'outcome') {
  if (Array.isArray(value)) {
    value.forEach((item, index) => ensureNoForbiddenKeys(item, `${label}[${index}]`))
    return
  }
  if (!value || typeof value !== 'object') return
  for (const [key, nested] of Object.entries(value)) {
    if (FORBIDDEN_OUTCOME_KEYS.has(key)) fail(`${label}.${key} 是禁止的 post-result/effective 欄位`)
    ensureNoForbiddenKeys(nested, `${label}.${key}`)
  }
}

export function validateIssuanceIndex(index) {
  exactKeys(index, ['contract_version', 'experiment_id', 'entries'], 'issuance index')
  if (index.contract_version !== INDEX_VERSION) fail(`issuance index.contract_version 必須是 ${INDEX_VERSION}`)
  if (index.experiment_id !== EXPERIMENT_ID) fail(`issuance index.experiment_id 必須是 ${EXPERIMENT_ID}`)
  if (!Array.isArray(index.entries)) fail('issuance index.entries 必須是 array')
  const seen = new Set()
  let previousWeek = null
  for (const [position, entry] of index.entries.entries()) {
    const label = `issuance index.entries[${position}]`
    exactKeys(entry, [
      'selection_week_end',
      'selection_week_end_label',
      'canonical_authority_sha256',
      'receipt',
      'outcome',
    ], label)
    isoDate(entry.selection_week_end, `${label}.selection_week_end`)
    assertLabel(entry.selection_week_end_label, entry.selection_week_end, `${label}.selection_week_end_label`)
    if (previousWeek !== null && entry.selection_week_end <= previousWeek) {
      fail('issuance index.entries 必須依 selection_week_end 嚴格遞增')
    }
    previousWeek = entry.selection_week_end
    validateRef(entry.receipt, `${label}.receipt`)
    hex(entry.canonical_authority_sha256, `${label}.canonical_authority_sha256`)
    if (entry.outcome !== null) validateRef(entry.outcome, `${label}.outcome`)
    const key = `${index.experiment_id}::${entry.selection_week_end}`
    if (seen.has(key)) fail(`issuance index 有重複 expected settlement：${key}`)
    seen.add(key)
  }
  return index
}

function rosterHash(ids) {
  return sha256Object(ids)
}

function sameStockSet(left, right) {
  return stableJson([...left].sort()) === stableJson([...right].sort())
}

function validateResolution({ row, arm, ranked, evaluations }) {
  const resolution = object(row.resolution, `selection_experiment.rosters.${arm}.resolution`)
  if (resolution.capacity !== 2) fail(`${arm}.resolution.capacity 必須是 2`)
  if (!['PASS', 'FAIL'].includes(resolution.gate)) fail(`${arm}.resolution.gate 只接受 PASS/FAIL`)
  if (!Array.isArray(resolution.resolved_prefix)) fail(`${arm}.resolution.resolved_prefix 必須是 array`)
  const prefix = resolution.resolved_prefix.map((item, index) => {
    object(item, `${arm}.resolution.resolved_prefix[${index}]`)
    if (typeof item.stock_id !== 'string' || !STOCK_ID.test(item.stock_id)) fail(`${arm} resolved prefix stock_id 不合法`)
    if (!['PASS', 'HARD_BLOCK', 'UNKNOWN'].includes(item.status)) fail(`${arm} resolved prefix status 不合法`)
    if (evaluations[item.stock_id]?.status !== item.status) fail(`${arm} ${item.stock_id} status 與 receipt.evaluations 不一致`)
    return { stock_id: item.stock_id, status: item.status }
  })
  if (stableJson(prefix.map((item) => item.stock_id)) !== stableJson(ranked.slice(0, prefix.length))) {
    fail(`${arm}.resolution.resolved_prefix 不是 ranked prefix`)
  }
  const unknowns = prefix.filter((item) => item.status === 'UNKNOWN')
  if (unknowns.length > 1 || (unknowns.length === 1 && prefix.at(-1).status !== 'UNKNOWN')) {
    fail(`${arm}.resolution UNKNOWN 只能出現在 prefix 最後一筆`)
  }
  const derivedSelected = prefix.filter((item) => item.status === 'PASS').map((item) => item.stock_id)
  if (derivedSelected.length > 2) fail(`${arm}.resolution PASS 席次超過 capacity`)
  if (unknowns.length === 0 && derivedSelected.length < 2 && prefix.length !== ranked.length) {
    fail(`${arm}.resolution 未滿兩席且無 UNKNOWN 時必須解析到 ranked pool exhaustion`)
  }
  if (derivedSelected.length === 2 && prefix.at(-1)?.status !== 'PASS') {
    fail(`${arm}.resolution 必須在第二個 PASS 立即停止`)
  }
  if (stableJson(resolution.selected_stock_ids) !== stableJson(derivedSelected)) {
    fail(`${arm}.resolution.selected_stock_ids 與 PASS prefix 不一致`)
  }
  const expectedGate = unknowns.length ? 'FAIL' : 'PASS'
  if (resolution.gate !== expectedGate) fail(`${arm}.resolution.gate 與 UNKNOWN 狀態不一致`)
  if (unknowns.length) {
    if (resolution.unknown_stock_id !== unknowns[0].stock_id) fail(`${arm}.resolution.unknown_stock_id 不一致`)
  } else if (Object.hasOwn(resolution, 'unknown_stock_id')) {
    fail(`${arm}.resolution 無 UNKNOWN 時不得有 unknown_stock_id`)
  }
  return { prefix, selected: derivedSelected, gate: expectedGate }
}

// Union receipt schema is isolated here so a future field-name migration has one seam.
export function adaptUnionReceipt(receipt, selectionWeekEnd) {
  object(receipt, 'receipt')
  if (receipt.contract_version !== RECEIPT_VERSION) fail(`receipt.contract_version 必須是 ${RECEIPT_VERSION}`)
  isoDate(selectionWeekEnd, 'issuance index selection_week_end')
  const legacyRoot = !Object.hasOwn(receipt, 'selection_slot_date')
  const commonRootKeys = [
    'contract_version', 'gate', 'generated_at', 'as_of_date', 'end_date_exclusive',
    'lookback_start_date', 'scan_sha256', 'source_hashes', 'request_hashes',
    'quadrants', 'evaluations', 'failed_quadrants', 'ep46_excluded_from_validation',
  ]
  if (legacyRoot) {
    exactKeys(receipt, commonRootKeys, 'legacy receipt root')
  } else {
    exactKeys(receipt, [
      ...commonRootKeys,
      'selection_slot_date', 'market_as_of_date', 'first_pass_snapshot_path',
      'source_evidence', 'owner_override_exclusion',
      ...(Object.hasOwn(receipt, 'selection_experiment') ? ['selection_experiment'] : []),
    ], 'prospective receipt root')
  }
  hashMap(receipt.source_hashes, 'receipt.source_hashes')
  hashMap(receipt.request_hashes, 'receipt.request_hashes')
  const evaluations = object(receipt.evaluations, 'receipt.evaluations')
  const isLegacyEp46 = receipt.selection_experiment == null
    && receipt.ep46_excluded_from_validation === true
    && !Object.hasOwn(receipt, 'selection_slot_date')
  if (isLegacyEp46) {
    if (selectionWeekEnd !== '2026-08-14') {
      fail('legacy validation exclusion 只允許 EP46/2026-08-14；future receipt 不得自我授權')
    }
    if (receipt.as_of_date !== selectionWeekEnd) fail('legacy EP46 receipt.as_of_date 與 selection week 不一致')
    if (receipt.end_date_exclusive !== addCalendarDays(selectionWeekEnd, 1)) fail('legacy EP46 end_date_exclusive 不一致')
    return {
      legacyWeekVoid: true,
      ownerExcluded: true,
      experimentId: EXPERIMENT_ID,
      selectionWeekEnd,
      evaluationWindow: null,
      experimentSnapshotSha256: null,
      issuanceContractSha256: null,
      sharedSourceProofSha256: null,
      sourceHashesSha256: sha256Object(receipt.source_hashes),
      rosters: null,
      pairedAdmissible: false,
      pairedInadmissibleReason: 'legacy_owner_override_excluded',
    }
  }
  if (receipt.selection_slot_date !== selectionWeekEnd) fail('receipt.selection_slot_date 與 issuance index selection_week_end 不一致')
  isoDate(receipt.market_as_of_date, 'receipt.market_as_of_date')
  if (receipt.as_of_date !== receipt.market_as_of_date) fail('receipt.as_of_date 必須等於 market_as_of_date')
  if (receipt.end_date_exclusive !== addCalendarDays(receipt.market_as_of_date, 1)) fail('receipt.end_date_exclusive 不一致')
  hex(receipt.scan_sha256, 'receipt.scan_sha256')
  if (receipt.source_hashes.first_pass_scan !== receipt.scan_sha256) fail('receipt scan_sha256/first_pass_scan 不一致')
  if (
    typeof receipt.first_pass_snapshot_path !== 'string'
    || !receipt.first_pass_snapshot_path
    || basename(receipt.first_pass_snapshot_path) !== receipt.first_pass_snapshot_path
  ) fail('receipt.first_pass_snapshot_path 必須是安全 basename')
  const ownerExclusion = object(receipt.owner_override_exclusion, 'receipt.owner_override_exclusion')
  exactKeys(ownerExclusion, [
    'episode', 'owner_override_episode', 'owner_override_counts_toward_validation', 'excluded',
  ], 'receipt.owner_override_exclusion')
  const episodeMatch = String(ownerExclusion.episode).match(/^EP([1-9]\d*)$/)
  const ownerMatch = String(ownerExclusion.owner_override_episode).match(/^EP([1-9]\d*)$/)
  if (!episodeMatch || !ownerMatch || typeof ownerExclusion.owner_override_counts_toward_validation !== 'boolean') {
    fail('owner_override_exclusion episode/counts schema 不合法')
  }
  const episodeNumber = Number(episodeMatch[1])
  const ownerEpisodeNumber = Number(ownerMatch[1])
  const expectedExcluded = episodeNumber === ownerEpisodeNumber
    && ownerExclusion.owner_override_counts_toward_validation === false
  if (ownerExclusion.excluded !== expectedExcluded) fail('owner_override_exclusion.excluded 無法由 owner authority 重算')
  if (receipt.ep46_excluded_from_validation !== ownerExclusion.excluded) fail('legacy exclusion projection 不一致')
  const sourceEvidence = object(receipt.source_evidence, 'receipt.source_evidence')
  exactKeys(sourceEvidence, [
    'contract_version', 'external_keys', 'request_descriptors', 'response_records',
  ], 'receipt.source_evidence')
  if (sourceEvidence.contract_version !== 'selected-prefix-source-evidence-v1') fail('source_evidence.contract_version 不一致')
  if (!Array.isArray(sourceEvidence.external_keys) || sourceEvidence.external_keys.length === 0) fail('source_evidence.external_keys 必須是非空 array')
  const externalKeys = [...sourceEvidence.external_keys]
  if (
    new Set(externalKeys).size !== externalKeys.length
    || stableJson(externalKeys) !== stableJson([...externalKeys].sort())
    || stableJson(Object.keys(object(sourceEvidence.request_descriptors, 'source_evidence.request_descriptors')).sort()) !== stableJson(externalKeys)
    || stableJson(Object.keys(object(sourceEvidence.response_records, 'source_evidence.response_records')).sort()) !== stableJson(externalKeys)
  ) fail('source_evidence external/request/response keyset 必須 exact unique sorted')
  for (const key of externalKeys) {
    if (receipt.source_hashes[key] !== sha256Object(sourceEvidence.response_records[key])) fail(`source_evidence response hash 不一致：${key}`)
    if (receipt.request_hashes[key] !== sha256Object(sourceEvidence.request_descriptors[key])) fail(`source_evidence request hash 不一致：${key}`)
  }
  const experiment = receipt.selection_experiment
  const fixedSourceKeys = [
    'episode_contract', 'first_pass_scan', 'market_calendar', 'selection_policy',
    'selection_snapshot',
    ...(experiment ? ['experiment_issuance_contract', 'experiment_snapshot'] : []),
  ]
  const expectedSourceKeys = [...fixedSourceKeys, ...externalKeys].sort()
  const expectedRequestKeys = ['runner', ...externalKeys].sort()
  if (stableJson(Object.keys(receipt.source_hashes).sort()) !== stableJson(expectedSourceKeys)) fail('receipt.source_hashes 不是 prospective exact keyset')
  if (stableJson(Object.keys(receipt.request_hashes).sort()) !== stableJson(expectedRequestKeys)) fail('receipt.request_hashes 不是 prospective exact keyset')
  if (!experiment) {
    if (
      !ownerExclusion.excluded
      || episodeNumber !== 46
      || ownerEpisodeNumber !== 46
      || selectionWeekEnd !== '2026-08-14'
    ) {
      fail('receipt 缺 selection_experiment；非 legacy week_void 不得猜 roster')
    }
    return {
      legacyWeekVoid: true,
      ownerExcluded: true,
      experimentId: EXPERIMENT_ID,
      selectionWeekEnd,
      evaluationWindow: null,
      experimentSnapshotSha256: null,
      issuanceContractSha256: null,
      sharedSourceProofSha256: null,
      sourceHashesSha256: sha256Object(receipt.source_hashes),
      rosters: null,
      pairedAdmissible: false,
      pairedInadmissibleReason: 'legacy_owner_override_excluded',
    }
  }
  object(experiment, 'receipt.selection_experiment')
  if (experiment.contract_version !== EXPERIMENT_VERSION) fail(`selection_experiment.contract_version 必須是 ${EXPERIMENT_VERSION}`)
  if (experiment.experiment_id !== EXPERIMENT_ID) fail(`selection_experiment.experiment_id 必須是 ${EXPERIMENT_ID}`)
  if (experiment.phase !== 'FROZEN') fail('selection_experiment.phase 必須是 FROZEN')
  if (experiment.required_for_paired_evaluation !== true) fail('prospective selection_experiment.required_for_paired_evaluation 必須是 true')
  const issuance = object(experiment.issuance_contract, 'selection_experiment.issuance_contract')
  validateWindow(issuance.evaluation_window, 'selection_experiment.issuance_contract.evaluation_window')
  if (
    issuance.selection_slot_date !== receipt.selection_slot_date
    || issuance.market_as_of_date !== receipt.market_as_of_date
    || issuance.episode_contract_snapshot_sha256 !== receipt.source_hashes.episode_contract
    || issuance.market_calendar_snapshot_sha256 !== receipt.source_hashes.market_calendar
    || stableJson(issuance.owner_override_exclusion) !== stableJson(ownerExclusion)
    || issuance.benchmark !== 'individual_total_return_minus_TAIEX_total_return_index_pp'
    || issuance.evaluation_window.start !== addCalendarDays(receipt.selection_slot_date, 3)
    || issuance.evaluation_window.end !== addCalendarDays(receipt.selection_slot_date, 7)
    || issuance.evaluation_window.source !== 'selection_slot_date_plus_3_to_plus_7_calendar_days'
    || issuance.reveal_episode !== `EP${episodeNumber + 2}`
  ) fail('issuance contract dates/authority/benchmark/window 與 frozen receipt 不一致')
  const issuanceHash = sha256Object(issuance)
  if (experiment.issuance_contract_sha256 !== issuanceHash) fail('selection_experiment.issuance_contract_sha256 不一致')
  if (receipt.source_hashes.experiment_issuance_contract !== issuanceHash) fail('receipt.source_hashes.experiment_issuance_contract 不一致')
  const policyHash = receipt.source_hashes.selection_policy
  hex(policyHash, 'receipt.source_hashes.selection_policy')
  const rosterRows = object(experiment.rosters, 'selection_experiment.rosters')
  const rosters = {}
  for (const arm of ARMS) {
    const row = object(rosterRows[arm], `selection_experiment.rosters.${arm}`)
    const ranked = stockIds(row.ranked_stock_ids, `selection_experiment.rosters.${arm}.ranked_stock_ids`)
    const selected = stockIds(row.actual_selected_stock_ids, `selection_experiment.rosters.${arm}.actual_selected_stock_ids`)
    if (!selected.every((id) => ranked.includes(id))) fail(`${arm} actual_selected_stock_ids 不是 ranked subset`)
    const checkedResolution = validateResolution({ row, arm, ranked, evaluations })
    if (stableJson(selected) !== stableJson(checkedResolution.selected)) fail(`${arm} actual_selected_stock_ids 與 resolution 不一致`)
    hex(row.source_proof_sha256, `selection_experiment.rosters.${arm}.source_proof_sha256`)
    rosters[arm] = {
      ranked_stock_ids: ranked,
      actual_selected_stock_ids: selected,
      roster_sha256: rosterHash(selected),
      source_proof_sha256: row.source_proof_sha256,
      resolved_stock_ids: checkedResolution.prefix.map((item) => item.stock_id),
      resolution_gate: checkedResolution.gate,
    }
  }
  if (!sameStockSet(rosters.a2_live.ranked_stock_ids, rosters.a1_shadow.ranked_stock_ids)) {
    fail('A1/A2 ranked lists 必須是同一 Q1 candidate set 的不同排序')
  }
  if (rosters.a2_live.source_proof_sha256 !== rosters.a1_shadow.source_proof_sha256) {
    fail('A1/A2 必須共用同一 source proof')
  }
  if (experiment.shared_source_proof_sha256 !== rosters.a2_live.source_proof_sha256) {
    fail('shared_source_proof_sha256 與 roster source proof 不一致')
  }
  const expectedUnionRanked = [...new Set([
    ...rosters.a2_live.ranked_stock_ids,
    ...rosters.a1_shadow.ranked_stock_ids,
  ])]
  const expectedUnionResolved = [...new Set([
    ...rosters.a2_live.resolved_stock_ids,
    ...rosters.a1_shadow.resolved_stock_ids,
  ])]
  if (stableJson(experiment.union_ranked_stock_ids) !== stableJson(expectedUnionRanked)) {
    fail('selection_experiment.union_ranked_stock_ids 不一致')
  }
  if (stableJson(experiment.union_resolved_stock_ids) !== stableJson(expectedUnionResolved)) {
    fail('selection_experiment.union_resolved_stock_ids 不一致')
  }
  const expectedSourceProof = sha256Object({
    scan_sha256: receipt.scan_sha256,
    selection_slot_date: receipt.selection_slot_date,
    market_as_of_date: receipt.market_as_of_date,
    end_date_exclusive: receipt.end_date_exclusive,
    union_resolved_stock_ids: expectedUnionResolved,
    source_hashes: receipt.source_hashes,
    request_hashes: receipt.request_hashes,
    source_evidence: sourceEvidence,
    evaluations,
  })
  if (experiment.shared_source_proof_sha256 !== expectedSourceProof) {
    fail('selection_experiment.shared_source_proof_sha256 無法由同一 union query receipt 重算')
  }
  const expectedSnapshot = sha256Object({
    contract_version: EXPERIMENT_VERSION,
    experiment_id: EXPERIMENT_ID,
    selection_slot_date: receipt.selection_slot_date,
    market_as_of_date: receipt.market_as_of_date,
    selection_policy_sha256: policyHash,
    episode_contract_snapshot_sha256: receipt.source_hashes.episode_contract,
    market_calendar_snapshot_sha256: receipt.source_hashes.market_calendar,
    owner_override_exclusion: ownerExclusion,
    rosters: {
      a2_live: rosters.a2_live.ranked_stock_ids,
      a1_shadow: rosters.a1_shadow.ranked_stock_ids,
    },
    issuance_contract: issuance,
  })
  if (experiment.experiment_snapshot_sha256 !== expectedSnapshot) fail('selection_experiment.experiment_snapshot_sha256 不一致')
  if (receipt.source_hashes.experiment_snapshot !== expectedSnapshot) fail('receipt.source_hashes.experiment_snapshot 不一致')
  if (!['PASS', 'FAIL'].includes(experiment.gate_a2) || !['PASS', 'FAIL'].includes(experiment.gate_a1)) {
    fail('selection_experiment gate_a2/gate_a1 只接受 PASS/FAIL')
  }
  if (
    experiment.gate_a2 !== rosters.a2_live.resolution_gate
    || experiment.gate_a1 !== rosters.a1_shadow.resolution_gate
  ) fail('selection_experiment gate_a2/gate_a1 與 per-roster resolution 不一致')
  if (typeof experiment.paired_admissible !== 'boolean') fail('selection_experiment.paired_admissible 必須是 boolean')
  const excluded = ownerExclusion.excluded
  const shouldAdmit = experiment.gate_a2 === 'PASS' && experiment.gate_a1 === 'PASS' && !excluded
  if (experiment.paired_admissible !== shouldAdmit) fail('selection_experiment.paired_admissible 與 gates/exclusion 不一致')
  if (shouldAdmit && experiment.paired_inadmissible_reason !== null) fail('paired admissible 時 reason 必須 null')
  if (!shouldAdmit && (typeof experiment.paired_inadmissible_reason !== 'string' || !experiment.paired_inadmissible_reason)) {
    fail('paired inadmissible 時 reason 必須是非空字串')
  }
  return {
    legacyWeekVoid: false,
    ownerExcluded: excluded,
    experimentId: experiment.experiment_id,
    selectionWeekEnd,
    evaluationWindow: issuance.evaluation_window,
    benchmark: issuance.benchmark,
    q1ProfileId: issuance.q1_profile_id,
    q1ProfileSnapshot: issuance.q1_profile_snapshot,
    selectionSlotDate: receipt.selection_slot_date,
    marketAsOfDate: receipt.market_as_of_date,
    ownerOverrideExclusion: ownerExclusion,
    experimentSnapshotSha256: expectedSnapshot,
    issuanceContractSha256: issuanceHash,
    sharedSourceProofSha256: experiment.shared_source_proof_sha256,
    sourceHashesSha256: sha256Object(receipt.source_hashes),
    rosters: Object.fromEntries(ARMS.map((arm) => [arm, {
      ranked_stock_ids: rosters[arm].ranked_stock_ids,
      actual_selected_stock_ids: rosters[arm].actual_selected_stock_ids,
      roster_sha256: rosters[arm].roster_sha256,
      source_proof_sha256: rosters[arm].source_proof_sha256,
    }])),
    pairedAdmissible: experiment.paired_admissible,
    pairedInadmissibleReason: experiment.paired_inadmissible_reason,
  }
}

function validateOutcomeResult(row, label) {
  exactKeys(row, ['stock_id', 'baseline_verdict', 'excess_pp'], label)
  if (typeof row.stock_id !== 'string' || !STOCK_ID.test(row.stock_id)) fail(`${label}.stock_id 必須是四碼股票代號`)
  if (!BASELINE_VERDICTS.has(row.baseline_verdict)) fail(`${label}.baseline_verdict 不合法`)
  finite(row.excess_pp, `${label}.excess_pp`)
  return row
}

function expectedBaselineVerdicts(adapted, excessPp) {
  const profile = adapted.q1ProfileSnapshot
  if (
    adapted.q1ProfileId !== 'quadrants-v2.q1-latent@1'
    || profile?.direction !== 'outperform'
    || profile?.threshold?.metric !== 'excess_return_vs_taiex_total_return_pp'
    || profile?.threshold?.hit !== 'excess > +2'
    || profile?.threshold?.partial !== '-2 <= excess <= +2'
    || profile?.threshold?.miss !== 'excess < -2'
  ) fail('frozen Q1 issuance profile 不受本 evaluator 支援；不得借 current profile 猜尺')
  if (excessPp > 2) return new Set(['中', '大中'])
  if (excessPp >= -2) return new Set(['平手'])
  return new Set(['失準'])
}

function validateOutcomeSourceRefs(refs, outcomePath) {
  if (!Array.isArray(refs) || refs.length === 0) fail('outcome.source_refs 至少要有一個 market-return source')
  const { evaluationRoot, leaf: outcomeRoot } = canonicalEvaluationLayout(outcomePath, 'outcomes')
  assertRealFileContained(outcomeRoot, outcomePath, 'outcome artifact')
  const roles = new Set()
  const payloads = new Map()
  let previousRole = null
  for (const [index, ref] of refs.entries()) {
    exactKeys(ref, ['role', 'path', 'sha256'], `outcome.source_refs[${index}]`)
    if (typeof ref.role !== 'string' || !ref.role) fail(`outcome.source_refs[${index}].role 必須非空`)
    if (roles.has(ref.role)) fail(`outcome.source_refs role 重複：${ref.role}`)
    if (previousRole !== null && ref.role <= previousRole) fail('outcome.source_refs 必須依 role 嚴格排序')
    roles.add(ref.role)
    previousRole = ref.role
    validateRef({ path: ref.path, sha256: ref.sha256 }, `outcome.source_refs[${index}]`)
    const sourcePath = assertRealFileContained(
      resolve(evaluationRoot, 'sources'),
      resolveRef(outcomePath, ref.path),
      `outcome.source_refs[${index}]`,
    )
    if (!existsSync(sourcePath)) fail(`outcome source 不存在：${sourcePath}`)
    const raw = readFileSync(sourcePath, 'utf8')
    if (sha256Text(raw) !== ref.sha256) fail(`outcome source ${ref.role} bytes/hash 漂移`)
    payloads.set(ref.role, { path: sourcePath, value: parseJson(raw, `outcome source ${ref.role}`) })
  }
  if (!payloads.has('union_total_returns')) fail('outcome.source_refs 缺 union_total_returns 權威來源')
  return payloads
}

function marketNumber(value) {
  const normalized = String(value ?? '').replaceAll(',', '').trim()
  if (!normalized || normalized === '--' || normalized === '---') return null
  const parsed = Number(normalized)
  return Number.isFinite(parsed) ? parsed : null
}

function fieldIndex(fields, candidates, label) {
  const normalize = (value) => String(value ?? '').replace(/[\s　]/g, '')
  for (const candidate of candidates) {
    const index = fields.findIndex((field) => normalize(field) === normalize(candidate))
    if (index >= 0) return index
  }
  for (const candidate of candidates) {
    const index = fields.findIndex((field) => normalize(field).includes(normalize(candidate)))
    if (index >= 0) return index
  }
  fail(`${label} 欄名找不到：${candidates.join('/')}`)
}

function rocDate(value) {
  const digits = String(value ?? '').replace(/[^0-9]/g, '')
  if (!/^\d{7}$/.test(digits)) return null
  return `${Number(digits.slice(0, 3)) + 1911}-${digits.slice(3, 5)}-${digits.slice(5, 7)}`
}

function expectedWeekdays(start, end) {
  const rows = []
  for (const current = new Date(`${start}T00:00:00Z`), last = new Date(`${end}T00:00:00Z`); current <= last; current.setUTCDate(current.getUTCDate() + 1)) {
    if (![0, 6].includes(current.getUTCDay())) rows.push(current.toISOString().slice(0, 10))
  }
  return rows
}

function readPinnedBytes(basePath, ref, label, { json = true, canonicalRoot = null } = {}) {
  validateRef(ref, label)
  let path = resolveRef(basePath, ref.path)
  if (!existsSync(path)) fail(`${label}.path 不存在：${path}`)
  if (canonicalRoot !== null) path = assertRealFileContained(canonicalRoot, path, label)
  const raw = readFileSync(path, 'utf8')
  if (sha256Text(raw) !== ref.sha256) fail(`${label}.sha256 與目前檔案 bytes 不一致`)
  return { path, raw, value: json ? parseJson(raw, label) : null }
}

function validateMarketRequest(record, index, sourcePath) {
  const label = `union_total_returns.requests[${index}]`
  exactKeys(record, ['request', 'request_sha256', 'response'], label)
  exactKeys(record.request, [
    'date', 'provider', 'dataset', 'url', 'cache_key', 'stock_id', 'event_date',
  ], `${label}.request`)
  isoDate(record.request.date, `${label}.request.date`)
  if (!['TWSE', 'TPEX', 'LOCAL_CANONICAL'].includes(record.request.provider)) fail(`${label}.request.provider 不合法`)
  if (!MARKET_DATASETS.has(record.request.dataset)) fail(`${label}.request.dataset 不合法`)
  if (typeof record.request.url !== 'string' || !record.request.url) fail(`${label}.request.url 必須非空`)
  if (record.request.cache_key !== null && (typeof record.request.cache_key !== 'string' || !record.request.cache_key)) {
    fail(`${label}.request.cache_key 必須 null 或非空字串`)
  }
  if (record.request.stock_id !== null && !STOCK_ID.test(record.request.stock_id)) fail(`${label}.request.stock_id 不合法`)
  if (record.request.event_date !== null) isoDate(record.request.event_date, `${label}.request.event_date`)
  const ymd = record.request.date.replaceAll('-', '')
  const expected = {
    TWSE_MI_INDEX: {
      provider: 'TWSE',
      url: `https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=${ymd}&type=ALLBUT0999&response=json`,
      cache_key: `strategy_eval_twse_${ymd}`,
    },
    TPEX_DAILY_QUOTES: {
      provider: 'TPEX',
      url: `https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes?date=${encodeURIComponent(record.request.date.replaceAll('-', '/'))}&response=json`,
      cache_key: `strategy_eval_tpex_${ymd}`,
    },
    TPEX_EXRIGHT_PREPOST: {
      provider: 'TPEX',
      url: 'https://www.tpex.org.tw/openapi/v1/tpex_exright_prepost',
      cache_key: 'strategy_eval_tpex_exright_prepost',
    },
  }[record.request.dataset]
  if (expected && (
    record.request.provider !== expected.provider
    || record.request.url !== expected.url
    || record.request.cache_key !== expected.cache_key
  )) fail(`${label}.request descriptor 與固定官方 endpoint 不一致`)
  if (record.request.dataset === 'TWSE_MI_INDEX' || record.request.dataset === 'TPEX_DAILY_QUOTES') {
    if (record.request.stock_id !== null || record.request.event_date !== null) fail(`${label}.request daily dataset 不得帶 event identity`)
  }
  if (record.request.dataset === 'TWSE_TWT49U_DETAIL' && (
    record.request.provider !== 'TWSE'
    || record.request.stock_id === null
    || record.request.event_date === null
    || !record.request.url.startsWith('https://www.twse.com.tw/rwd/zh/exRight/TWT49UDetail?')
  )) fail(`${label}.request TWSE detail descriptor 不合法`)
  if (record.request.dataset === 'TPEX_CORPORATE_ACTION_LEDGER' && (
    record.request.provider !== 'LOCAL_CANONICAL'
    || record.request.url !== 'local:data/tpex-corporate-actions.json'
    || record.request.cache_key !== null
  )) fail(`${label}.request local ledger descriptor 不合法`)
  if (record.request.dataset === 'TPEX_CORPORATE_ACTION_LEDGER') {
    const actual = resolveRef(sourcePath, record.response.path)
    const expectedPath = resolve(dirname(sourcePath), '../../tpex-corporate-actions.json')
    if (actual !== expectedPath) fail(`${label}.response 不是 canonical TPEx corporate-action ledger`)
  }
  if (record.request_sha256 !== sha256Object(record.request)) fail(`${label}.request_sha256 不一致`)
  const { dataRoot } = canonicalEvaluationLayout(sourcePath, 'sources')
  const responseRoot = record.request.provider === 'LOCAL_CANONICAL'
    ? dataRoot
    : resolve(dataRoot, 'raw')
  if (record.request.provider !== 'LOCAL_CANONICAL') {
    assertRealDirectoryContained(dataRoot, responseRoot, 'official raw root')
  }
  const pinned = readPinnedBytes(sourcePath, record.response, `${label}.response`, {
    canonicalRoot: responseRoot,
  })
  if (record.request.provider !== 'LOCAL_CANONICAL' && !pinned.path.endsWith(`/${record.response.sha256}.json`)) {
    fail(`${label}.response 必須是以自身 SHA 命名的 content-addressed raw`)
  }
  return { ...record, pinned }
}

function parseDailyRequest(record) {
  const { request, pinned } = record
  const payload = pinned.value
  const bodyDate = String(payload?.date ?? '').replaceAll('-', '')
  if (bodyDate && bodyDate !== request.date.replaceAll('-', '')) fail(`${request.dataset} response date 與 request 不一致`)
  const tables = Array.isArray(payload?.tables) ? payload.tables : []
  const title = request.dataset === 'TWSE_MI_INDEX' ? '每日收盤行情' : '上櫃股票行情'
  const table = tables.find((row) => String(row?.title ?? '').includes(title))
  const prices = new Map()
  if (table) {
    const codeIndex = fieldIndex(table.fields ?? [], request.dataset === 'TWSE_MI_INDEX' ? ['證券代號'] : ['代號', '股票代號'], request.dataset)
    const closeIndex = fieldIndex(table.fields ?? [], request.dataset === 'TWSE_MI_INDEX' ? ['收盤價'] : ['收盤'], request.dataset)
    for (const row of table.data ?? []) {
      const code = String(row[codeIndex] ?? '').trim()
      const close = marketNumber(row[closeIndex])
      if (STOCK_ID.test(code) && close !== null) prices.set(code, close)
    }
  }
  let benchmark = null
  if (request.dataset === 'TWSE_MI_INDEX') {
    const returnTable = tables.find((row) => String(row?.title ?? '') === '報酬指數(臺灣證券交易所)')
    if (returnTable) {
      const nameIndex = fieldIndex(returnTable.fields ?? [], ['報酬指數'], 'TWSE TAIEX total-return index')
      const closeIndex = fieldIndex(returnTable.fields ?? [], ['收盤指數'], 'TWSE TAIEX total-return index')
      const row = (returnTable.data ?? []).find((item) => String(item[nameIndex] ?? '').trim() === '發行量加權股價報酬指數')
      benchmark = row ? marketNumber(row[closeIndex]) : null
    }
  }
  return { prices, benchmark }
}

function corporateActionEvent(stockId, date, values, sourceRequestSha256) {
  return {
    stock_id: stockId,
    date,
    cash_dividend: Number(values.cash_dividend ?? 0),
    stock_dividend_ratio: Number(values.stock_dividend_ratio ?? 0),
    subscription_ratio: Number(values.subscription_ratio ?? 0),
    subscription_price: Number(values.subscription_price ?? 0),
    source_request_sha256: sourceRequestSha256,
  }
}

function parseCorporateActionRequests(records, baseline, endDate) {
  const events = new Map()
  const detail = new Map()
  const append = (event, priority) => {
    if (!event.date || event.date <= baseline || event.date > endDate || !STOCK_ID.test(event.stock_id)) return
    const key = `${event.stock_id}:${event.date}`
    const prior = events.get(key)
    if (prior && stableJson(prior.event) !== stableJson(event) && prior.priority === priority) {
      fail(`corporate action ${key} 同優先序來源互相矛盾`)
    }
    if (!prior || priority < prior.priority) events.set(key, { event, priority })
  }
  for (const record of records.filter((row) => row.request.dataset === 'TWSE_TWT49U_DETAIL')) {
    const fields = record.pinned.value?.fields ?? []
    const row = record.pinned.value?.data?.[0]
    if (!row) fail(`TWSE_TWT49U_DETAIL ${record.request.stock_id} 無資料`)
    const map = Object.fromEntries(fields.map((field, index) => [field, row[index]]))
    const first = (value) => {
      const matched = String(value ?? '').replaceAll(',', '').match(/-?\d+(?:\.\d+)?/)
      return matched ? Number(matched[0]) : 0
    }
    detail.set(`${record.request.stock_id}:${record.request.event_date}`, corporateActionEvent(
      record.request.stock_id,
      record.request.event_date,
      {
        cash_dividend: first(map['(每股配發現金股利)除息']),
        stock_dividend_ratio: first(map['A. 按普通股股東持股比例每千股無償配股']) / 1000,
        subscription_ratio: first(map['按股東持股比例每千股認購']) / 1000,
        subscription_price: first(map['每股認購金額']),
      },
      record.request_sha256,
    ))
  }
  for (const record of records) {
    if (record.request.dataset === 'TWSE_TWT49U') {
      const fields = record.pinned.value?.fields ?? []
      const dateIndex = fieldIndex(fields, ['資料日期'], 'TWSE_TWT49U')
      const codeIndex = fieldIndex(fields, ['股票代號'], 'TWSE_TWT49U')
      const valueIndex = fieldIndex(fields, ['權值+息值'], 'TWSE_TWT49U')
      const kindIndex = fieldIndex(fields, ['權/息'], 'TWSE_TWT49U')
      for (const row of record.pinned.value?.data ?? []) {
        const stockId = String(row[codeIndex] ?? '').trim()
        const date = rocDate(row[dateIndex])
        const kind = String(row[kindIndex] ?? '')
        const event = kind.includes('權')
          ? detail.get(`${stockId}:${date}`)
          : corporateActionEvent(stockId, date, { cash_dividend: marketNumber(row[valueIndex]) ?? 0 }, record.request_sha256)
        if (kind.includes('權') && !event) fail(`TWSE_TWT49U ${stockId}:${date} 缺 detail request`)
        append(event, 0)
      }
    }
    if (record.request.dataset === 'TPEX_EXRIGHT_PREPOST') {
      for (const row of Array.isArray(record.pinned.value) ? record.pinned.value : []) {
        const stockId = String(row.SecuritiesCompanyCode ?? '').trim()
        const date = rocDate(row.ExRrightsExDividendDate)
        append(corporateActionEvent(stockId, date, {
          cash_dividend: marketNumber(row.CashDividend) ?? 0,
          stock_dividend_ratio: marketNumber(row.StockDividendRatio) ?? 0,
          subscription_ratio: marketNumber(row.SubscriptionRatioToNewSharesIssued) ?? 0,
          subscription_price: marketNumber(row.SubscriptionPricePerShare) ?? 0,
        }, record.request_sha256), 0)
      }
    }
    if (record.request.dataset === 'TPEX_CORPORATE_ACTION_LEDGER') {
      for (const [stockId, rows] of Object.entries(record.pinned.value?.events ?? {})) {
        for (const row of rows) append(corporateActionEvent(stockId, row.date, {
          cash_dividend: row.cash,
          stock_dividend_ratio: row.stock_ratio,
          subscription_ratio: row.sub_ratio,
          subscription_price: row.sub_price,
        }, record.request_sha256), 1)
      }
    }
  }
  return [...events.values()].map((row) => row.event).sort((left, right) => (
    left.stock_id.localeCompare(right.stock_id) || left.date.localeCompare(right.date)
  ))
}

function adjustedReturn(startClose, endClose, events) {
  let shares = 1
  let cashflow = 0
  for (const event of events) {
    const held = shares
    cashflow += held * event.cash_dividend
    cashflow -= held * event.subscription_ratio * event.subscription_price
    shares = held * (1 + event.stock_dividend_ratio + event.subscription_ratio)
  }
  return round(((endClose * shares + cashflow) / startClose - 1) * 100)
}

export function expectedCoverageFailureTerminal(attempt, attemptedOn, deadlineDate) {
  return attempt >= COVERAGE_MAX_ATTEMPTS
    || (
      attempt >= COVERAGE_MIN_ATTEMPTS_BEFORE_DEADLINE_TERMINAL
      && attemptedOn >= deadlineDate
    )
}

export function validateCoverageFailureRecord({
  failure,
  raw,
  path,
  adapted,
  expectedAttempt,
  expectedPath,
  previous,
}) {
  exactKeys(failure, [
    'contract_version', 'experiment_id', 'selection_week_end', 'evaluation_window_sha256',
    'attempt', 'max_attempts', 'attempted_on', 'deadline_date', 'next_retry_not_before',
    'terminal', 'reason_codes', 'coverage_sha256', 'previous_receipt_sha256',
  ], `coverage failure receipt attempt ${expectedAttempt}`)
  if (path !== expectedPath) fail(`coverage failure receipt attempt ${expectedAttempt} 不是 canonical filename/path`)
  if (failure.contract_version !== COVERAGE_FAILURE_VERSION) fail('coverage failure receipt contract 不一致')
  if (failure.experiment_id !== adapted.experimentId || failure.selection_week_end !== adapted.selectionWeekEnd) {
    fail('coverage failure receipt issuance identity 不一致')
  }
  if (failure.evaluation_window_sha256 !== sha256Object(adapted.evaluationWindow)) {
    fail('coverage failure receipt window hash 不一致')
  }
  if (failure.attempt !== expectedAttempt || failure.max_attempts !== COVERAGE_MAX_ATTEMPTS) {
    fail('coverage failure receipt attempt/max_attempts 無法由 canonical chain 重算')
  }
  isoDate(failure.attempted_on, 'coverage failure receipt.attempted_on')
  const expectedDeadline = addCalendarDays(
    adapted.evaluationWindow.end,
    COVERAGE_DEADLINE_DAYS_AFTER_WINDOW,
  )
  if (failure.deadline_date !== expectedDeadline) {
    fail('coverage failure receipt.deadline_date 未由 frozen issuance window 重算')
  }
  if (failure.attempted_on < adapted.evaluationWindow.end) {
    fail('coverage failure receipt 不得早於 frozen evaluation window end')
  }
  if (previous) {
    if (previous.failure.terminal) fail('terminal coverage failure receipt 後不得再追加 attempt')
    if (failure.attempted_on < previous.failure.next_retry_not_before) {
      fail('coverage failure receipt 違反 next_retry_not_before')
    }
    if (failure.previous_receipt_sha256 !== sha256Text(previous.raw)) {
      fail('coverage failure receipt.previous_receipt_sha256 chain 不一致')
    }
  } else if (failure.previous_receipt_sha256 !== null) {
    fail('coverage failure receipt attempt 1.previous_receipt_sha256 必須 null')
  }
  const expectedTerminal = expectedCoverageFailureTerminal(
    expectedAttempt,
    failure.attempted_on,
    expectedDeadline,
  )
  if (failure.terminal !== expectedTerminal) {
    fail('coverage failure receipt.terminal 未由 typed retry policy 重算')
  }
  const expectedNextRetry = expectedTerminal ? null : addCalendarDays(failure.attempted_on, 1)
  if (failure.next_retry_not_before !== expectedNextRetry) {
    fail('coverage failure receipt.next_retry_not_before 未由 typed retry policy 重算')
  }
  if (
    !Array.isArray(failure.reason_codes)
    || failure.reason_codes.length === 0
    || new Set(failure.reason_codes).size !== failure.reason_codes.length
    || stableJson(failure.reason_codes) !== stableJson([...failure.reason_codes].sort())
    || failure.reason_codes.some((reason) => !COVERAGE_FAILURE_REASONS.has(reason))
  ) fail('coverage failure receipt.reason_codes 必須是 canonical typed unique sorted enum')
  hex(failure.coverage_sha256, 'coverage failure receipt.coverage_sha256')
  return { failure, raw, path }
}

function validateFailureReceipt(source, sourcePath, adapted, coverage) {
  if (source.status === 'COMPLETE') {
    if (source.failure_receipt !== null) fail('COMPLETE union_total_returns.failure_receipt 必須 null')
    return
  }
  const sourceLayout = canonicalEvaluationLayout(sourcePath, 'sources')
  const failureRoot = resolve(sourceLayout.evaluationRoot, 'failures')
  assertRealDirectoryContained(sourceLayout.evaluationRoot, failureRoot, 'coverage failure root')
  const pinned = readPinnedBytes(
    sourcePath,
    source.failure_receipt,
    'union_total_returns.failure_receipt',
    { canonicalRoot: failureRoot },
  )
  const sourceName = basename(sourcePath)
  const sourceMatch = sourceName.match(/^(\d{4}-\d{2}-\d{2})-(ep[1-9]\d*)-union-total-returns\.json$/)
  if (!sourceMatch || sourceMatch[1] !== adapted.selectionWeekEnd) {
    fail('union_total_returns source 不是 canonical week/episode filename')
  }
  const declaredAttempt = pinned.value?.attempt
  if (
    !Number.isInteger(declaredAttempt)
    || declaredAttempt < 1
    || declaredAttempt > COVERAGE_MAX_ATTEMPTS
  ) fail('coverage failure receipt bounded retry attempt 不合法')
  const declaredCanonicalPath = resolve(
    failureRoot,
    `${adapted.selectionWeekEnd}-${sourceMatch[2]}-attempt-${declaredAttempt}.json`,
  )
  if (pinned.path !== realpathSync(declaredCanonicalPath)) {
    fail('coverage failure receipt 不是 canonical filename/path')
  }
  let previous = null
  for (let attempt = 1; attempt <= declaredAttempt; attempt += 1) {
    const expectedPath = resolve(
      failureRoot,
      `${adapted.selectionWeekEnd}-${sourceMatch[2]}-attempt-${attempt}.json`,
    )
    if (!existsSync(expectedPath)) fail(`coverage failure canonical attempt ${attempt} 缺失`)
    const expectedRealPath = assertRealFileContained(
      failureRoot,
      expectedPath,
      `coverage failure canonical attempt ${attempt}`,
    )
    const raw = readFileSync(expectedRealPath, 'utf8')
    const failure = parseJson(raw, `coverage failure receipt attempt ${attempt}`)
    previous = validateCoverageFailureRecord({
      failure,
      raw,
      path: expectedRealPath,
      adapted,
      expectedAttempt: attempt,
      expectedPath: expectedRealPath,
      previous,
    })
  }
  if (pinned.path !== previous.path || pinned.raw !== previous.raw) {
    fail('union_total_returns.failure_receipt 必須 pin canonical terminal chain tail')
  }
  if (!previous.failure.terminal || previous.failure.next_retry_not_before !== null) {
    fail('只有 terminal typed failure receipt 可封存 INCOMPLETE outcome')
  }
  const nextPath = resolve(
    failureRoot,
    `${adapted.selectionWeekEnd}-${sourceMatch[2]}-attempt-${declaredAttempt + 1}.json`,
  )
  if (declaredAttempt < COVERAGE_MAX_ATTEMPTS && existsSync(nextPath)) {
    fail('terminal coverage failure receipt 後存在未授權的 later attempt')
  }
  if (stableJson(previous.failure.reason_codes) !== stableJson(coverage.failure_reason_codes)) {
    fail('coverage failure receipt reason_codes 不一致')
  }
  if (previous.failure.coverage_sha256 !== sha256Object(coverage)) {
    fail('coverage failure receipt coverage_sha256 不一致')
  }
}

export function deriveUnionReturnSource(source, adapted, sourcePath, { validateDeclared = true } = {}) {
  const { evaluationRoot, leaf: sourceRoot } = canonicalEvaluationLayout(sourcePath, 'sources')
  if (validateDeclared || existsSync(sourcePath)) {
    assertRealFileContained(sourceRoot, sourcePath, 'union_total_returns source')
  }
  exactKeys(source, [
    'contract_version', 'experiment_id', 'selection_week_end', 'benchmark',
    'evaluation_window', 'status', 'collector', 'requests', 'failed_requests',
    'trading_day_coverage', 'corporate_actions', 'failure_receipt', 'results',
  ], 'union_total_returns')
  if (source.contract_version !== UNION_RETURN_SOURCE_VERSION) fail('union_total_returns.contract_version 不一致')
  if (source.experiment_id !== adapted.experimentId || source.selection_week_end !== adapted.selectionWeekEnd) fail('union_total_returns issuance identity 不一致')
  if (source.benchmark !== adapted.benchmark) fail('union_total_returns.benchmark 不一致')
  if (stableJson(source.evaluation_window) !== stableJson(adapted.evaluationWindow)) fail('union_total_returns.evaluation_window 不一致')
  if (!['COMPLETE', 'INCOMPLETE'].includes(source.status)) fail('union_total_returns.status 不合法')
  const collectorRoot = resolve(evaluationRoot, 'collectors')
  assertRealDirectoryContained(evaluationRoot, collectorRoot, 'collector root')
  const collector = readPinnedBytes(sourcePath, source.collector, 'union_total_returns.collector', {
    json: false,
    canonicalRoot: collectorRoot,
  })
  if (!collector.path.endsWith(`/${source.collector.sha256}.mjs`)) {
    fail('union_total_returns.collector 必須是以自身 SHA 命名的 immutable source snapshot')
  }
  if (!Array.isArray(source.requests) || !Array.isArray(source.failed_requests)) fail('union_total_returns request lists 必須是 array')
  const records = source.requests.map((record, index) => validateMarketRequest(record, index, sourcePath))
  const requestHashes = new Set(records.map((row) => row.request_sha256))
  let previousKey = null
  for (const record of records) {
    const key = `${record.request.date}:${record.request.provider}:${record.request.dataset}:${record.request.stock_id ?? ''}`
    if (previousKey !== null && key <= previousKey) fail('union_total_returns.requests 必須依 canonical key 嚴格排序')
    previousKey = key
  }
  for (const [index, row] of source.failed_requests.entries()) {
    exactKeys(row, ['request', 'request_sha256', 'reason_code'], `union_total_returns.failed_requests[${index}]`)
    exactKeys(row.request, [
      'date', 'provider', 'dataset', 'url', 'cache_key', 'stock_id', 'event_date',
    ], `union_total_returns.failed_requests[${index}].request`)
    isoDate(row.request.date, `union_total_returns.failed_requests[${index}].request.date`)
    if (!['TWSE', 'TPEX', 'LOCAL_CANONICAL'].includes(row.request.provider) || !MARKET_DATASETS.has(row.request.dataset)) {
      fail('failed request provider/dataset 不合法')
    }
    if (row.request_sha256 !== sha256Object(row.request)) fail('failed request hash 不一致')
    if (row.reason_code !== 'SOURCE_FETCH_FAILED') fail('failed request reason_code 不合法')
    if (requestHashes.has(row.request_sha256)) fail('同一 request 不得同時 successful/failed')
  }
  const baseline = adapted.selectionWeekEnd
  const requestedWeekdays = expectedWeekdays(baseline, adapted.evaluationWindow.end)
  const daily = new Map()
  for (const record of records.filter((row) => ['TWSE_MI_INDEX', 'TPEX_DAILY_QUOTES'].includes(row.request.dataset))) {
    if (!requestedWeekdays.includes(record.request.date)) fail('daily market request 超出 frozen window')
    const parsed = parseDailyRequest(record)
    if (!daily.has(record.request.date)) daily.set(record.request.date, {})
    daily.get(record.request.date)[record.request.provider] = parsed
  }
  const officialDays = requestedWeekdays.filter((date) => daily.get(date)?.TWSE?.benchmark !== null && daily.get(date)?.TWSE?.benchmark !== undefined)
  const windowDays = officialDays.filter((date) => date >= adapted.evaluationWindow.start && date <= adapted.evaluationWindow.end)
  const endTradingDate = windowDays.at(-1) ?? null
  const expectedIds = [...new Set(ARMS.flatMap((arm) => adapted.rosters[arm].actual_selected_stock_ids))].sort()
  const stockDates = {}
  for (const stockId of expectedIds) {
    stockDates[stockId] = officialDays.filter((date) => (
      daily.get(date)?.TWSE?.prices.has(stockId) || daily.get(date)?.TPEX?.prices.has(stockId)
    ))
  }
  const benchmarkDates = officialDays.filter((date) => daily.get(date)?.TWSE?.benchmark !== null)
  const reasons = new Set(source.failed_requests.map((row) => row.reason_code))
  for (const date of requestedWeekdays) {
    if (!daily.get(date)?.TWSE || !daily.get(date)?.TPEX) reasons.add('SOURCE_FETCH_FAILED')
  }
  for (const dataset of ['TWSE_TWT49U', 'TPEX_EXRIGHT_PREPOST']) {
    if (!records.some((row) => row.request.dataset === dataset)) reasons.add('CORPORATE_ACTION_UNVERIFIED')
  }
  if (!daily.get(baseline)?.TWSE?.benchmark) reasons.add('BASELINE_MISSING')
  if (!endTradingDate) reasons.add('WINDOW_END_MISSING')
  if (benchmarkDates.length < 2 || !benchmarkDates.includes(baseline) || !benchmarkDates.includes(endTradingDate)) reasons.add('BENCHMARK_COVERAGE_INCOMPLETE')
  for (const stockId of expectedIds) {
    if (!stockDates[stockId].includes(baseline) || !stockDates[stockId].includes(endTradingDate)) reasons.add('STOCK_COVERAGE_INCOMPLETE')
  }
  const actionRecords = records.filter((row) => !['TWSE_MI_INDEX', 'TPEX_DAILY_QUOTES'].includes(row.request.dataset))
  const twseAction = actionRecords.find((row) => row.request.dataset === 'TWSE_TWT49U')
  const baselineYmd = baseline.replaceAll('-', '')
  const endYmd = adapted.evaluationWindow.end.replaceAll('-', '')
  if (twseAction && (
    twseAction.request.provider !== 'TWSE'
    || twseAction.request.date !== adapted.evaluationWindow.end
    || twseAction.request.url !== `https://www.twse.com.tw/rwd/zh/exRight/TWT49U?startDate=${baselineYmd}&endDate=${endYmd}&response=json`
    || twseAction.request.cache_key !== `strategy_eval_twse_exright_${baselineYmd}_${endYmd}`
    || twseAction.request.stock_id !== null
    || twseAction.request.event_date !== null
  )) fail('TWSE_TWT49U request 與 frozen evaluation window 不一致')
  const tpexAction = actionRecords.find((row) => row.request.dataset === 'TPEX_EXRIGHT_PREPOST')
  if (tpexAction && (
    tpexAction.request.date !== adapted.evaluationWindow.end
    || tpexAction.request.stock_id !== null
    || tpexAction.request.event_date !== null
  )) fail('TPEX_EXRIGHT_PREPOST request 與 frozen evaluation window 不一致')
  let actionEvents = []
  try {
    actionEvents = parseCorporateActionRequests(actionRecords, baseline, endTradingDate ?? adapted.evaluationWindow.end)
  } catch {
    reasons.add('CORPORATE_ACTION_UNVERIFIED')
  }
  const coverage = {
    baseline_date: baseline,
    requested_weekdays: requestedWeekdays,
    official_trading_days: officialDays,
    benchmark_dates: benchmarkDates,
    window_end_trading_date: endTradingDate,
    stock_dates: stockDates,
    complete: reasons.size === 0,
    failure_reason_codes: [...reasons].sort(),
  }
  if (validateDeclared && stableJson(source.trading_day_coverage) !== stableJson(coverage)) fail('union_total_returns.trading_day_coverage 無法由 pinned raw bytes 重算')
  if (validateDeclared && stableJson(source.corporate_actions) !== stableJson(actionEvents)) fail('union_total_returns.corporate_actions 無法由 pinned raw bytes 重算')
  const derivedResults = []
  if (coverage.complete) {
    const benchmarkStart = daily.get(baseline).TWSE.benchmark
    const benchmarkEnd = daily.get(endTradingDate).TWSE.benchmark
    const benchmarkReturn = round((benchmarkEnd / benchmarkStart - 1) * 100)
    for (const stockId of expectedIds) {
      const at = (date) => daily.get(date).TWSE.prices.get(stockId) ?? daily.get(date).TPEX.prices.get(stockId)
      const stockReturn = adjustedReturn(
        at(baseline),
        at(endTradingDate),
        actionEvents.filter((event) => event.stock_id === stockId),
      )
      derivedResults.push({
        stock_id: stockId,
        stock_total_return_pct: stockReturn,
        benchmark_total_return_pct: benchmarkReturn,
        excess_pp: round(stockReturn - benchmarkReturn),
      })
    }
  }
  if (validateDeclared) {
    if (source.status !== (coverage.complete ? 'COMPLETE' : 'INCOMPLETE')) fail('union_total_returns.status 與 raw coverage 不一致')
    if (stableJson(source.results) !== stableJson(derivedResults)) fail('union_total_returns.results 無法由 pinned official raw bytes 重算')
    validateFailureReceipt(source, sourcePath, adapted, coverage)
  }
  return { coverage, actionEvents, results: derivedResults }
}

function validateUnionReturnSource(source, adapted, normalizedOutcomes, outcomeStatus, sourcePath) {
  if (source.status !== outcomeStatus) fail('union_total_returns.status 與 outcome.status 不一致')
  const derived = deriveUnionReturnSource(source, adapted, sourcePath)
  const byStock = new Map(derived.results.map((row) => [row.stock_id, row]))
  for (const arm of ARMS) {
    for (const result of normalizedOutcomes[arm].results) {
      if (byStock.get(result.stock_id)?.excess_pp !== result.excess_pp) {
        fail(`outcome ${result.stock_id}.excess_pp 與 union_total_returns 權威來源不一致`)
      }
    }
  }
}

export function validateOutcomeArtifact(outcome, adapted, { outcomePath } = {}) {
  ensureNoForbiddenKeys(outcome)
  exactKeys(outcome, [
    'contract_version',
    'experiment_id',
    'selection_week_end',
    'experiment_snapshot_sha256',
    'issuance_contract_sha256',
    'benchmark',
    'evaluation_window',
    'source_refs',
    'outcome_source_proof_sha256',
    'status',
    'incomplete_reason',
    'rosters',
  ], 'outcome')
  if (outcome.contract_version !== OUTCOME_VERSION) fail(`outcome.contract_version 必須是 ${OUTCOME_VERSION}`)
  if (outcome.experiment_id !== adapted.experimentId) fail('outcome.experiment_id 不一致')
  if (outcome.selection_week_end !== adapted.selectionWeekEnd) fail('outcome.selection_week_end 不一致')
  if (outcome.experiment_snapshot_sha256 !== adapted.experimentSnapshotSha256) fail('outcome.experiment_snapshot_sha256 不一致')
  if (outcome.issuance_contract_sha256 !== adapted.issuanceContractSha256) fail('outcome.issuance_contract_sha256 不一致')
  if (outcome.benchmark !== adapted.benchmark) fail('outcome.benchmark 與 frozen issuance contract 不一致')
  if (stableJson(outcome.evaluation_window) !== stableJson(adapted.evaluationWindow)) fail('outcome.evaluation_window 不一致')
  if (typeof outcomePath !== 'string') fail('驗 outcome 必須提供 artifact path 才能回讀 source refs')
  const sourcePayloads = validateOutcomeSourceRefs(outcome.source_refs, outcomePath)
  if (!['COMPLETE', 'INCOMPLETE'].includes(outcome.status)) fail('outcome.status 只接受 COMPLETE/INCOMPLETE')
  const rosterRows = object(outcome.rosters, 'outcome.rosters')
  exactKeys(rosterRows, ARMS, 'outcome.rosters')
  const byStock = new Map()
  const normalized = {}
  for (const arm of ARMS) {
    const row = rosterRows[arm]
    exactKeys(row, ['roster_sha256', 'results'], `outcome.rosters.${arm}`)
    if (row.roster_sha256 !== adapted.rosters[arm].roster_sha256) fail(`outcome ${arm}.roster_sha256 不一致`)
    if (!Array.isArray(row.results)) fail(`outcome.rosters.${arm}.results 必須是 array`)
    const results = row.results.map((result, index) => validateOutcomeResult(result, `outcome.rosters.${arm}.results[${index}]`))
    for (const result of results) {
      if (!expectedBaselineVerdicts(adapted, result.excess_pp).has(result.baseline_verdict)) {
        fail(`outcome ${result.stock_id} baseline_verdict 與 frozen profile/excess_pp 不一致`)
      }
    }
    if (new Set(results.map((item) => item.stock_id)).size !== results.length) fail(`outcome ${arm} results 有重複股票`)
    if (outcome.status === 'COMPLETE') {
      const actual = adapted.rosters[arm].actual_selected_stock_ids
      if (stableJson(results.map((item) => item.stock_id).sort()) !== stableJson([...actual].sort())) {
        fail(`outcome ${arm} results 股票集合與 frozen roster 不一致`)
      }
    } else if (results.length) {
      fail('INCOMPLETE outcome 不得夾帶部分結果')
    }
    for (const result of results) {
      const canonical = stableJson(result)
      if (byStock.has(result.stock_id) && byStock.get(result.stock_id) !== canonical) {
        fail(`相同股票 ${result.stock_id} 在 A1/A2 結果不一致`)
      }
      byStock.set(result.stock_id, canonical)
    }
    normalized[arm] = { roster_sha256: row.roster_sha256, results }
  }
  if (outcome.status === 'COMPLETE' && outcome.incomplete_reason !== null) fail('COMPLETE outcome.incomplete_reason 必須 null')
  if (outcome.status === 'INCOMPLETE' && outcome.incomplete_reason !== 'typed_coverage_failure') {
    fail('INCOMPLETE outcome.incomplete_reason 只能是 typed_coverage_failure')
  }
  const unionSource = sourcePayloads.get('union_total_returns')
  validateUnionReturnSource(unionSource.value, adapted, normalized, outcome.status, unionSource.path)
  const expectedSourceProof = sha256Object({
    experiment_snapshot_sha256: adapted.experimentSnapshotSha256,
    issuance_contract_sha256: adapted.issuanceContractSha256,
    benchmark: adapted.benchmark,
    evaluation_window: adapted.evaluationWindow,
    rosters: Object.fromEntries(ARMS.map((arm) => [arm, normalized[arm].roster_sha256])),
    source_refs: outcome.source_refs,
  })
  if (outcome.outcome_source_proof_sha256 !== expectedSourceProof) fail('outcome_source_proof_sha256 不一致')
  return { ...outcome, rosters: normalized }
}

export function loadAuthority(indexPath) {
  const raw = readFileSync(indexPath, 'utf8')
  const index = validateIssuanceIndex(parseJson(raw, 'issuance index'))
  return { index, indexRaw: raw, indexSha256: sha256Text(raw) }
}

export function loadExpectedSettlement(indexPath, entry) {
  const receiptRef = readPinnedJson(indexPath, entry.receipt, 'issuance receipt')
  const adapted = adaptUnionReceipt(receiptRef.value, entry.selection_week_end)
  let outcomeRef = null
  if (entry.outcome !== null) outcomeRef = readPinnedJson(indexPath, entry.outcome, 'outcome artifact')
  return { entry, receiptRef, adapted, outcomeRef }
}

function dispositionFor(adapted, outcome) {
  if (adapted.legacyWeekVoid || adapted.ownerExcluded) return ['week_void', adapted.pairedInadmissibleReason]
  if (!adapted.pairedAdmissible) return ['paired_incomplete', adapted.pairedInadmissibleReason]
  if (!outcome || outcome.status === 'INCOMPLETE') {
    return ['paired_incomplete', outcome?.incomplete_reason ?? 'outcome_not_available']
  }
  const a2 = adapted.rosters.a2_live.actual_selected_stock_ids
  const a1 = adapted.rosters.a1_shadow.actual_selected_stock_ids
  if (sameStockSet(a2, a1)) return ['no_divergence', 'identical_frozen_rosters']
  return ['paired_informative', null]
}

function summarizeArm(results) {
  if (!results.length) fail('COMPLETE informative arm 不得無結果')
  const hits = results.filter((row) => row.baseline_verdict === '中' || row.baseline_verdict === '大中').length
  const scored = results.filter((row) => row.baseline_verdict !== '平手').length
  return {
    call_count: results.length,
    baseline_scored_count: scored,
    hit_share: scored ? hits / scored : null,
    mean_excess_pp: results.reduce((sum, row) => sum + row.excess_pp, 0) / results.length,
  }
}

export function buildEvaluationRow({ indexPath, entry, loaded, priorRows }) {
  const { receiptRef, adapted, outcomeRef } = loaded
  let outcome = null
  if (outcomeRef) outcome = validateOutcomeArtifact(outcomeRef.value, adapted, { outcomePath: outcomeRef.path })
  const rosterDiverges = adapted.rosters && !sameStockSet(
    adapted.rosters.a2_live.actual_selected_stock_ids,
    adapted.rosters.a1_shadow.actual_selected_stock_ids,
  )
  if (adapted.pairedAdmissible && rosterDiverges && !outcomeRef) {
    fail('paired-admissible settled week 必須 pin COMPLETE 或 INCOMPLETE outcome artifact')
  }
  const [disposition, dispositionReason] = dispositionFor(adapted, outcome)
  if (disposition === 'paired_informative' && !outcomeRef) fail('paired_informative 必須有 pinned outcome artifact')
  const key = `${EXPERIMENT_ID}::${entry.selection_week_end}`
  if (priorRows.some((row) => row.settlement_key === key)) fail(`重複 settlement key：${key}`)
  const sequence = priorRows.length + 1
  const outcomes = outcome?.status === 'COMPLETE' && !['week_void', 'paired_incomplete'].includes(disposition)
    ? {
        a2_live: outcome.rosters.a2_live.results,
        a1_shadow: outcome.rosters.a1_shadow.results,
      }
    : null
  const weekly = disposition === 'paired_informative'
    ? {
        a2_live: summarizeArm(outcomes.a2_live),
        a1_shadow: summarizeArm(outcomes.a1_shadow),
      }
    : null
  const window = adapted.evaluationWindow
  const row = {
    row_contract_version: ROW_VERSION,
    sequence,
    settlement_key: key,
    experiment_id: EXPERIMENT_ID,
    selection_week_end: entry.selection_week_end,
    selection_week_end_label: entry.selection_week_end_label,
    disposition,
    disposition_reason: dispositionReason,
    authority: {
      issuance_entry_sha256: sha256Object(entry),
      canonical_authority_sha256: entry.canonical_authority_sha256,
      receipt_path: entry.receipt.path,
      receipt_sha256: entry.receipt.sha256,
      outcome_path: entry.outcome?.path ?? null,
      outcome_sha256: entry.outcome?.sha256 ?? null,
    },
    bindings: {
      experiment_snapshot_sha256: adapted.experimentSnapshotSha256,
      issuance_contract_sha256: adapted.issuanceContractSha256,
      shared_source_proof_sha256: adapted.sharedSourceProofSha256,
      source_hashes_sha256: adapted.sourceHashesSha256,
      outcome_source_proof_sha256: outcome?.outcome_source_proof_sha256 ?? null,
      evaluation_window: window,
      evaluation_window_sha256: window ? sha256Object(window) : null,
      evaluation_window_labels: window
        ? { start: weekdayLabel(window.start), end: weekdayLabel(window.end) }
        : null,
      rosters: adapted.rosters
        ? Object.fromEntries(ARMS.map((arm) => [arm, {
            ranked_stock_ids: adapted.rosters[arm].ranked_stock_ids,
            actual_selected_stock_ids: adapted.rosters[arm].actual_selected_stock_ids,
            roster_sha256: adapted.rosters[arm].roster_sha256,
          }]))
        : null,
    },
    outcomes,
    weekly_comparison: weekly,
    previous_row_sha256: priorRows.at(-1)?.row_sha256 ?? null,
  }
  return { ...row, row_sha256: sha256Object(row) }
}

function validateLedgerRowShape(row, index) {
  exactKeys(row, [
    'row_contract_version', 'sequence', 'settlement_key', 'experiment_id',
    'selection_week_end', 'selection_week_end_label', 'disposition', 'disposition_reason',
    'authority', 'bindings', 'outcomes', 'weekly_comparison', 'previous_row_sha256',
    'row_sha256',
  ], `ledger row ${index + 1}`)
  if (row.row_contract_version !== ROW_VERSION) fail(`ledger row ${index + 1} contract version 不一致`)
  if (row.sequence !== index + 1) fail(`ledger row ${index + 1} sequence 不連續`)
  if (!DISPOSITIONS.includes(row.disposition)) fail(`ledger row ${index + 1} disposition 不合法`)
  isoDate(row.selection_week_end, `ledger row ${index + 1}.selection_week_end`)
  assertLabel(row.selection_week_end_label, row.selection_week_end, `ledger row ${index + 1}.selection_week_end_label`)
  const expectedPrevious = index === 0 ? null : undefined
  if (index === 0 && row.previous_row_sha256 !== expectedPrevious) fail('ledger 第一列 previous_row_sha256 必須 null')
  hex(row.row_sha256, `ledger row ${index + 1}.row_sha256`)
  const withoutHash = { ...row }
  delete withoutHash.row_sha256
  if (sha256Object(withoutHash) !== row.row_sha256) fail(`ledger row ${index + 1} hash chain payload 不一致`)
}

export function parseLedger(raw, { allowMissing = false } = {}) {
  if (raw === null && allowMissing) return []
  if (typeof raw !== 'string' || raw.trim() === '') fail('ledger 不得空白')
  const lines = raw.endsWith('\n') ? raw.slice(0, -1).split('\n') : raw.split('\n')
  if (lines.some((line) => !line.trim())) fail('ledger 不得有空白行')
  const rows = lines.map((line, index) => parseJson(line, `ledger line ${index + 1}`))
  const keys = new Set()
  rows.forEach((row, index) => {
    validateLedgerRowShape(row, index)
    if (index > 0 && row.previous_row_sha256 !== rows[index - 1].row_sha256) fail(`ledger row ${index + 1} previous hash 不一致`)
    if (keys.has(row.settlement_key)) fail(`ledger 有重複 settlement key：${row.settlement_key}`)
    keys.add(row.settlement_key)
  })
  return rows
}

export function readLedger(ledgerPath) {
  if (!existsSync(ledgerPath)) return { raw: null, rows: [] }
  const raw = readFileSync(ledgerPath, 'utf8')
  return { raw, rows: parseLedger(raw) }
}

function writeAtomicLocked(path, raw, { expectedRaw } = {}) {
  const lockPath = `${path}.lock`
  const tempPath = `${path}.tmp-${process.pid}`
  let lockFd
  try {
    lockFd = openSync(lockPath, 'wx', 0o600)
  } catch (error) {
    if (error.code === 'EEXIST') fail(`ledger lock 已存在：${lockPath}`)
    throw error
  }
  try {
    const currentRaw = existsSync(path) ? readFileSync(path, 'utf8') : null
    if (currentRaw !== expectedRaw) fail('ledger 在取得 lock 後與讀取版本不同；拒絕併發覆寫，請重跑')
    writeFileSync(tempPath, raw, { encoding: 'utf8', mode: 0o600 })
    const tempFd = openSync(tempPath, 'r')
    fsyncSync(tempFd)
    closeSync(tempFd)
    renameSync(tempPath, path)
    const parentFd = openSync(dirname(path), 'r')
    fsyncSync(parentFd)
    closeSync(parentFd)
  } finally {
    if (existsSync(tempPath)) unlinkSync(tempPath)
    if (lockFd !== undefined) closeSync(lockFd)
    if (existsSync(lockPath)) unlinkSync(lockPath)
  }
}

export function appendEvaluationRow(ledgerPath, row, priorRaw) {
  const line = `${stableJson(row)}\n`
  const nextRaw = priorRaw === null ? line : `${priorRaw.endsWith('\n') ? priorRaw : `${priorRaw}\n`}${line}`
  writeAtomicLocked(ledgerPath, nextRaw, { expectedRaw: priorRaw })
  return nextRaw
}

export function dueEntries(indexPath, index, asOfDate) {
  isoDate(asOfDate, '--as-of')
  return index.entries.filter((entry) => {
    const loaded = loadExpectedSettlement(indexPath, entry)
    const end = loaded.adapted.evaluationWindow?.end
    if (!end) return entry.selection_week_end <= asOfDate
    return end <= asOfDate
  })
}

export function rebuildRowsFromAuthority(indexPath, authority, asOfDate) {
  const due = dueEntries(indexPath, authority.index, asOfDate)
  const rows = []
  for (const entry of due) {
    const loaded = loadExpectedSettlement(indexPath, entry)
    rows.push(buildEvaluationRow({
      indexPath,
      entry,
      loaded,
      priorRows: rows,
    }))
  }
  return rows
}

export function verifyLedgerAgainstAuthority({ indexPath, ledgerPath, asOfDate }) {
  const authority = loadAuthority(indexPath)
  const expectedRows = rebuildRowsFromAuthority(indexPath, authority, asOfDate)
  const ledger = readLedger(ledgerPath)
  if (ledger.rows.length !== expectedRows.length) {
    const expectedKeys = expectedRows.map((row) => row.settlement_key)
    const actualKeys = ledger.rows.map((row) => row.settlement_key)
    fail(`settled-week 集合不完整：expected=${stableJson(expectedKeys)} actual=${stableJson(actualKeys)}`)
  }
  for (let index = 0; index < expectedRows.length; index += 1) {
    if (stableJson(ledger.rows[index]) !== stableJson(expectedRows[index])) {
      fail(`ledger row ${index + 1} 與 frozen issuance/outcome deterministic rebuild 不一致`)
    }
  }
  return { authority, expectedRows, ledger }
}

function round(value) {
  return Math.round((value + Number.EPSILON) * 1e6) / 1e6
}

export function buildReport({ rows, asOfDate, indexPath, indexSha256, ledgerPath, ledgerRaw }) {
  isoDate(asOfDate, '--as-of')
  const informative = rows.filter((row) => row.disposition === 'paired_informative')
  const metrics = Object.fromEntries(REPORT_METRIC_KEYS.map((key) => [key, null]))
  if (informative.length) {
    const a2Hits = informative.map((row) => row.weekly_comparison.a2_live.hit_share)
    const a1Hits = informative.map((row) => row.weekly_comparison.a1_shadow.hit_share)
    const a2Excess = informative.map((row) => row.weekly_comparison.a2_live.mean_excess_pp)
    const a1Excess = informative.map((row) => row.weekly_comparison.a1_shadow.mean_excess_pp)
    const a2Wins = a2Excess.filter((value, i) => value > a1Excess[i]).length
    const a1Wins = a1Excess.filter((value, i) => value < a1Excess[i]).length
    const ties = informative.length - a2Wins - a1Wins
    const mean = (items) => items.reduce((sum, value) => sum + value, 0) / items.length
    const meanNullable = (items) => {
      const scored = items.filter((value) => value !== null)
      return scored.length ? mean(scored) : null
    }
    const a2HitMean = meanNullable(a2Hits)
    const a1HitMean = meanNullable(a1Hits)
    Object.assign(metrics, {
      a2_weekly_baseline_hit_rate_pct: a2HitMean === null ? null : round(a2HitMean * 100),
      a1_weekly_baseline_hit_rate_pct: a1HitMean === null ? null : round(a1HitMean * 100),
      a2_week_win_rate_pct: round((a2Wins / informative.length) * 100),
      a1_week_win_rate_pct: round((a1Wins / informative.length) * 100),
      tied_week_rate_pct: round((ties / informative.length) * 100),
      a2_mean_week_excess_pp: round(mean(a2Excess)),
      a1_mean_week_excess_pp: round(mean(a1Excess)),
      mean_week_excess_delta_pp_a2_minus_a1: round(mean(a2Excess) - mean(a1Excess)),
    })
  }
  const counts = Object.fromEntries(DISPOSITIONS.map((name) => [name, rows.filter((row) => row.disposition === name).length]))
  return {
    contract_version: REPORT_VERSION,
    as_of_date: asOfDate,
    as_of_label: weekdayLabel(asOfDate),
    expected_set_authority: {
      path: indexPath,
      sha256: indexSha256,
      due_count: rows.length,
    },
    ledger: {
      path: ledgerPath,
      sha256: sha256Text(ledgerRaw ?? ''),
    },
    n_total_settled: rows.length,
    n_informative: informative.length,
    disposition_counts: counts,
    metrics,
    owner_threshold: { status: 'ABSENT', path: null, sha256: null },
    review_disposition: 'INSUFFICIENT',
    policy_action: 'KEEP',
    automatic_adoption: false,
    superiority_claim: false,
    computed_at: null,
  }
}

function ensureNoPromotionLanguage(value, label = 'report') {
  if (typeof value === 'string' && /ELIGIBLE|PROMOTED/.test(value)) fail(`${label} 不得出現 ELIGIBLE/PROMOTED`)
  if (Array.isArray(value)) return value.forEach((item, index) => ensureNoPromotionLanguage(item, `${label}[${index}]`))
  if (value && typeof value === 'object') {
    for (const [key, nested] of Object.entries(value)) ensureNoPromotionLanguage(nested, `${label}.${key}`)
  }
}

export function validateReport(report, expected) {
  ensureNoPromotionLanguage(report)
  exactKeys(report, [
    'contract_version', 'as_of_date', 'as_of_label', 'expected_set_authority',
    'ledger', 'n_total_settled', 'n_informative', 'disposition_counts', 'metrics',
    'owner_threshold', 'review_disposition', 'policy_action', 'automatic_adoption',
    'superiority_claim', 'computed_at',
  ], 'report')
  exactKeys(report.metrics, REPORT_METRIC_KEYS, 'report.metrics')
  if (report.n_informative === 0) {
    for (const key of REPORT_METRIC_KEYS) {
      if (report.metrics[key] !== null) fail(`n_informative=0 時 report.metrics.${key} 必須 explicit null`)
    }
  }
  if (report.owner_threshold?.status !== 'ABSENT') fail('owner threshold 未定義時 status 必須 ABSENT')
  if (report.review_disposition !== 'INSUFFICIENT' || report.policy_action !== 'KEEP') {
    fail('owner threshold 未定義時只能 INSUFFICIENT/KEEP')
  }
  if (stableJson(report) !== stableJson(expected)) fail('report 與 ledger/authority deterministic recompute 不一致')
  return report
}

export function atomicWriteJson(path, value) {
  const raw = `${stableJson(value)}\n`
  const expectedRaw = existsSync(path) ? readFileSync(path, 'utf8') : null
  writeAtomicLocked(path, raw, { expectedRaw })
  return raw
}
