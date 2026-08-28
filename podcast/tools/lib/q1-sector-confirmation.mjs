import crypto from 'node:crypto'
import fs from 'node:fs'
import { isDeepStrictEqual } from 'node:util'

export const A2_SELECTION_POLICY_VERSION = 'a2-provisional-r1-2026-08-15'
export const A3_SELECTION_POLICY_VERSION = 'a3-sector-first-r1-2026-08-23'
export const A3_RULE_VERSION = 'v5.2-a3-sector-first-r1-2026-08-23'
export const EXPECTED_TAXONOMY_SHA256 =
  'f4297b2bbf852290aa6f580b262b9b5ae82d729ceadd2bd40129cfae2b274a43'
export const MICRO_PP_SCALE = 1_000_000

const A2_Q1_RANKING = [
  'weak_share_ratio_desc',
  'q_weaker_side_over_adv_desc',
  'weak_ntd_desc',
  'persistence_desc',
  'stock_id_asc',
]

const EXPECTED_A3_PRICE_STAGE = {
  rule: 'abs(event_aware_return_pct) <= 3.0',
  lower_bound_pct: -3,
  upper_bound_pct: 3,
  corporate_action_present_basis: 'adjusted_return_pct',
  corporate_action_absent_basis: 'raw_return_pct',
  unverified_action_status: 'UNKNOWN',
}

const EXPECTED_Q1_DAILY_ACCUMULATION = {
  contract_version: 'q1-daily-one-side-buy-v1',
  selection_gate: true,
  scope: 'q1_only',
  rule: 'foreign_lots > 0 or trust_lots > 0 on every actual trading day',
  weekly_dual_buy_prerequisite: 'inherited_from_a2_q1_eligibility',
  trading_day_basis: 'scanner_verified_actual_trading_days',
  zero_lots: 'not_positive_for_that_side; the other side must be > 0',
  daily_buy_cap_lots: null,
  quantity_interpretation:
    'continuity_only; small-buy size is not mechanically defined',
}

const EXPECTED_A3_SECTOR_CONTRACT = {
  contract_version: 'q1-sector-confirmation-v1',
  mode: 'leave_candidate_out_peer_price_confirmation_before_a2_rank',
  universe_source: 'full_frozen_evidence',
  taxonomy: {
    path: 'data/sector-taxonomy.json',
    version: '2026-07-29',
    sha256: EXPECTED_TAXONOMY_SHA256,
    membership_precedence: [
      'curated_topic_taxonomy',
      'official_industry_fallback',
      'catch_all',
    ],
    official_industry_id_prefix: 'industry:',
    catch_all_fail_closed: {
      group_ids: [
        '其他',
        '未分類',
        'industry:20',
        'industry:31',
        'industry:19',
      ],
      group_labels: ['其他', '未分類', '其他電子', '綜合'],
    },
    curated_group_structure: {
      stock_membership_cardinality: 'zero_or_one',
      stock_id_pattern: '^[1-9][0-9]{3}$',
      empty_groups: 'fail_closed',
      duplicate_stock_ids_within_group: 'fail_closed',
      duplicate_stock_ids_across_groups: 'fail_closed',
      official_industry_prefix_reserved: true,
      catch_all_id_or_label: 'fail_closed',
      benchmark_partition_stage: 'after_taxonomy_membership',
    },
  },
  peer_universe: {
    ordinary_share_source: 'scanner_evidence_already_filtered_to_ordinary',
    common_base_gates: [
      'liquidity_at_least_50m',
      'close_at_least_5',
      'corporate_action_verified',
    ],
    benchmark_partition: {
      match_fields: ['identity', 'name'],
      candidate_market_benchmarks: {
        上市: {
          identity: 'twse_fmtqik',
          name: '加權價指數 FMTQIK',
        },
        上櫃: {
          identity: 'tpex_trading_index',
          name: '櫃買價指數 tradingIndex',
        },
      },
      mixed_benchmark_group_behavior: 'partition_per_candidate_not_group_abort',
    },
  },
  peer_confirmation: {
    candidate_exclusion_key: 'stock_id',
    candidate_exclusion_scope: 'all_q1_latent_candidates_in_same_group',
    excluded_co_candidate_field: 'excluded_co_candidate_stock_ids',
    eligible_peers_min: 3,
    metric_source: 'excess_pct_points',
    fixed_point: {
      scale_micro_pp_per_pp: MICRO_PP_SCALE,
      evidence_field: 'excess_micro_pp',
      quantization: 'round_half_away_from_zero',
      negative_zero: 'normalize_to_zero',
      peer_median_field: 'peer_median_micro_pp_x2',
      median_including_candidate_field: 'median_including_candidate_micro_pp_x2',
      lco_delta_field: 'lco_delta_micro_pp_x2',
      lco_delta_definition: 'peer_median_minus_median_including_candidate',
    },
    aggregation: 'median',
    even_count_rule: 'sum_two_middle_in_micro_pp_x2',
    operator: '>',
    threshold_micro_pp_x2: 0,
  },
  institutional_sync: {
    selection_gate: false,
    mode: 'disclosure_only',
    fields: ['weekly_dual_buy', 'recent2_both_positive'],
  },
  selection_effect: {
    q1_candidate_intersection_required: true,
    post_intersection_ranking: 'q1_ranking',
    public_seats_min: 0,
    public_seats_max: 2,
    padding: 'forbidden',
    same_sector_multiple_seats: true,
  },
}

export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map(
      (key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`,
    ).join(',')}}`
  }
  return JSON.stringify(value)
}

export function canonicalSha256(value) {
  return crypto.createHash('sha256').update(canonicalJson(value)).digest('hex')
}

function sha256Raw(raw) {
  return crypto.createHash('sha256').update(raw).digest('hex')
}

function parseJsonObject(raw, label) {
  let parsed
  try {
    parsed = JSON.parse(Buffer.isBuffer(raw) ? raw.toString('utf8') : String(raw))
  } catch (error) {
    throw new Error(`${label} 不是合法 JSON：${error.message}`)
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`${label} 必須是 JSON object`)
  }
  return parsed
}

function exactObject(actual, expected) {
  return isDeepStrictEqual(actual, expected)
}

function safeIntegerFromBigInt(value, label) {
  const result = Number(value)
  if (!Number.isSafeInteger(result)) {
    throw new Error(`${label} 超出 JavaScript safe integer 範圍`)
  }
  return result === 0 ? 0 : result
}

export function excessPctPointsToMicroPp(value) {
  if ((typeof value !== 'number' && typeof value !== 'string') ||
      (typeof value === 'number' && !Number.isFinite(value))) {
    throw new Error('A3 excess_pct_points 必須是有限數字')
  }
  const text = String(value).trim()
  const match = /^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/.exec(text)
  if (!match || (!match[2] && !match[3])) {
    throw new Error('A3 excess_pct_points 必須是有限數字')
  }
  const sign = match[1] === '-' ? -1n : 1n
  const fraction = match[3] ?? ''
  const exponent = Number(match[4] ?? '0')
  if (!Number.isSafeInteger(exponent) || Math.abs(exponent) > 1_000) {
    throw new Error('A3 excess_pct_points exponent 不合法')
  }
  const digits = `${match[2] || '0'}${fraction}`.replace(/^0+(?=\d)/, '')
  let magnitude = BigInt(digits || '0')
  const decimalShift = exponent - fraction.length + 6
  if (decimalShift >= 0) {
    magnitude *= 10n ** BigInt(decimalShift)
  } else {
    const divisor = 10n ** BigInt(-decimalShift)
    const quotient = magnitude / divisor
    const remainder = magnitude % divisor
    magnitude = quotient + (remainder * 2n >= divisor ? 1n : 0n)
  }
  return safeIntegerFromBigInt(sign * magnitude, 'A3 excess_micro_pp')
}

export function medianMicroPpX2(values) {
  if (!Array.isArray(values) || values.length === 0 ||
      values.some((value) => !Number.isSafeInteger(value))) {
    throw new Error('A3 median 需要至少一個 micro-pp safe integer')
  }
  const ordered = [...values].sort((left, right) => left - right)
  const midpoint = Math.floor(ordered.length / 2)
  const result = ordered.length % 2
    ? BigInt(ordered[midpoint]) * 2n
    : BigInt(ordered[midpoint - 1]) + BigInt(ordered[midpoint])
  return safeIntegerFromBigInt(result, 'A3 median_micro_pp_x2')
}

export function microPpX2ToPctPoints(value) {
  if (value == null) return null
  if (!Number.isSafeInteger(value)) {
    throw new Error('A3 display median 必須是 micro-pp x2 safe integer')
  }
  if (value === 0) return 0
  return value / (2 * MICRO_PP_SCALE)
}

export function microPpX2ToDisplayPctPoints(value) {
  if (value == null) return null
  if (!Number.isSafeInteger(value)) {
    throw new Error('A3 display median 必須是 micro-pp x2 safe integer')
  }
  const sign = value < 0 ? -1 : 1
  const magnitude = Math.abs(value)
  let roundedMicro = Math.floor(magnitude / 2)
  if (magnitude % 2 === 1 && roundedMicro % 2 === 1) roundedMicro += 1
  const result = sign * roundedMicro / MICRO_PP_SCALE
  return result === 0 ? 0 : result
}

export function validateCuratedTaxonomyStructure(taxonomy, taxonomyContract) {
  const groups = taxonomy?.groups
  if (!groups || typeof groups !== 'object' || Array.isArray(groups)) {
    throw new Error('A3 sector taxonomy groups 必須是 object')
  }
  const structure = taxonomyContract.curated_group_structure
  const stockIdPattern = new RegExp(structure.stock_id_pattern)
  const reservedPrefix = taxonomyContract.official_industry_id_prefix
  const forbiddenGroupIds = new Set([
    ...taxonomyContract.catch_all_fail_closed.group_ids.map(String),
    ...taxonomyContract.catch_all_fail_closed.group_labels.map(String),
  ])
  const ownerByStockId = new Map()
  for (const [groupId, rawStockIds] of Object.entries(groups)) {
    if (!groupId || groupId.startsWith(reservedPrefix) ||
        forbiddenGroupIds.has(groupId)) {
      throw new Error(`A3 curated group id 不合法／保留：${groupId}`)
    }
    if (!Array.isArray(rawStockIds) || rawStockIds.length === 0) {
      throw new Error(`A3 curated group ${groupId} 不得為空`)
    }
    const stockIds = rawStockIds.map(String)
    if (stockIds.some((stockId) => !stockIdPattern.test(stockId))) {
      throw new Error(`A3 curated group ${groupId} 含非四碼普通股代號`)
    }
    if (new Set(stockIds).size !== stockIds.length) {
      throw new Error(`A3 curated group ${groupId} 內 stock_id 重複`)
    }
    for (const stockId of stockIds) {
      const previous = ownerByStockId.get(stockId)
      if (previous != null) {
        throw new Error(`A3 curated stock ${stockId} 同時屬於 ${previous}／${groupId}`)
      }
      ownerByStockId.set(stockId, groupId)
    }
  }
}

export function validateA3SelectionPolicy(selectionPolicy) {
  const errors = []
  if (selectionPolicy?.schema_version !== 1 ||
      selectionPolicy?.policy_version !== A3_SELECTION_POLICY_VERSION) {
    errors.push('A3 selection policy schema/version 不符')
    return errors
  }
  if (selectionPolicy.rule_version !== A3_RULE_VERSION) {
    errors.push('A3 selection policy rule_version 不符')
  }
  if (selectionPolicy.status !== 'prospective_candidate' ||
      selectionPolicy.supersedes_for_q1_selection_only !== A2_SELECTION_POLICY_VERSION) {
    errors.push('A3 必須維持 prospective_candidate，且只 supersede A2 Q1 selection')
  }
  if (!exactObject(selectionPolicy.known_limitations, {
    curated_groups_total: 12,
    curated_groups_structurally_unconfirmable_under_min_3_peers: 6,
    structural_reason: 'group_size_below_4_before_candidate_and_benchmark_exclusions',
    expected_confirmation_basis: 'mostly_official_industry_fallback',
    interpretation: 'prospective_structure_not_superiority_evidence',
  })) {
    errors.push('A3 known limitations 必須明列 curated taxonomy 結構限制')
  }
  if (!exactObject(selectionPolicy.public_capacity, {
    q1: 2, q2: 2, q3: 2, q4: 2,
  })) {
    errors.push('A3 public capacity 必須維持每格 0–2 席')
  }
  if (!exactObject(selectionPolicy.q1_price_stage, EXPECTED_A3_PRICE_STAGE)) {
    errors.push('A3 不得改動 A2 Q1 event-aware price eligibility')
  }
  if (!exactObject(
    selectionPolicy.q1_daily_accumulation,
    EXPECTED_Q1_DAILY_ACCUMULATION,
  )) {
    errors.push('A3 Q1 daily accumulation exact contract 不符')
  }
  if (!exactObject(selectionPolicy.q1_ranking, A2_Q1_RANKING)) {
    errors.push('A3 confirmed intersection 後必須沿用 A2 ranking')
  }
  if (!exactObject(
    selectionPolicy.q1_sector_confirmation,
    EXPECTED_A3_SECTOR_CONTRACT,
  )) {
    errors.push('A3 sector confirmation exact contract 不符')
  }
  if (!exactObject(selectionPolicy.q1_shadow, {
    policy_version: A2_SELECTION_POLICY_VERSION,
    mode: 'stock_first_without_sector_confirmation',
    ranking: A2_Q1_RANKING,
  })) {
    errors.push('A3 shadow 必須是原 A2 stock-first ranking')
  }
  if (selectionPolicy.q3_semantics?.machine_key !==
        'foreign_trust_dual_sell_price_not_materially_lagging_market' ||
      selectionPolicy.q3_semantics?.public_label !==
        '③ 外資投信雙賣＋股價還撐著') {
    errors.push('A3 不得改動 Q3 canonical semantics')
  }
  if (selectionPolicy.selected_prefix_preflight?.contract_version !==
        'selected-prefix-preflight-v1') {
    errors.push('A3 必須沿用 selected-prefix-preflight-v1')
  }
  if (!exactObject(selectionPolicy.adoption, {
    owner_override_episode: 48,
    owner_override_stage: 'pre_publication',
    owner_override_counts_toward_validation: false,
    paired_outcome_n_at_adoption: 0,
    superiority_claim: false,
  })) {
    errors.push('A3 adoption 必須鎖定 EP48 pre-publication owner override／n=0／不宣稱優越')
  }
  return errors
}

function assertA3SelectionPolicy(selectionPolicy) {
  const errors = validateA3SelectionPolicy(selectionPolicy)
  if (errors.length) throw new Error(errors.join('；'))
}

function parsePinnedTaxonomy(taxonomyRaw, selectionPolicy) {
  const taxonomy = parseJsonObject(taxonomyRaw, 'A3 canonical sector taxonomy')
  const taxonomySha256 = sha256Raw(taxonomyRaw)
  const taxonomyContract = selectionPolicy.q1_sector_confirmation.taxonomy
  if (taxonomyContract.sha256 !== EXPECTED_TAXONOMY_SHA256 ||
      taxonomySha256 !== EXPECTED_TAXONOMY_SHA256) {
    throw new Error('A3 canonical sector taxonomy raw sha256 與 policy pin 不符')
  }
  if (taxonomy.version !== taxonomyContract.version) {
    throw new Error(
      'A3 taxonomy version 與 data/sector-taxonomy.json 不一致；必須發新 policy revision',
    )
  }
  validateCuratedTaxonomyStructure(taxonomy, taxonomyContract)
  return { taxonomy, taxonomySha256 }
}

export function loadA3SectorConfirmationInputs({
  selectionPolicyPath,
  taxonomyPath,
}) {
  const selectionPolicyRaw = fs.readFileSync(selectionPolicyPath)
  const selectionPolicy = parseJsonObject(selectionPolicyRaw, 'A3 selection policy')
  assertA3SelectionPolicy(selectionPolicy)
  const taxonomyRaw = fs.readFileSync(taxonomyPath)
  const { taxonomy, taxonomySha256 } = parsePinnedTaxonomy(
    taxonomyRaw,
    selectionPolicy,
  )
  return {
    selectionPolicy,
    selectionPolicySha256: sha256Raw(selectionPolicyRaw),
    taxonomy,
    taxonomyRaw,
    taxonomySha256,
  }
}

function finiteMetric(row, key) {
  const value = row?.metrics?.[key]
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`A3 ${String(row?.stock_id ?? '')} 缺有效 ${key}`)
  }
  return value
}

function compareA2Q1Rows(left, right) {
  return (finiteMetric(right, 'weak_share_ratio') -
      finiteMetric(left, 'weak_share_ratio')) ||
    (finiteMetric(right, 'q_weaker_side_over_adv') -
      finiteMetric(left, 'q_weaker_side_over_adv')) ||
    (finiteMetric(right, 'weak_ntd') - finiteMetric(left, 'weak_ntd')) ||
    (finiteMetric(right, 'persistence') - finiteMetric(left, 'persistence')) ||
    String(left.stock_id).localeCompare(String(right.stock_id))
}

function evidenceBenchmark(row, selectionPolicy) {
  const market = String(row?.market ?? '')
  const partition = selectionPolicy.q1_sector_confirmation
    .peer_universe.benchmark_partition
  const expected = partition.candidate_market_benchmarks[market]
  const benchmark = row?.benchmark
  if (!expected || !benchmark || typeof benchmark !== 'object' ||
      Array.isArray(benchmark)) {
    throw new Error(`A3 ${String(row?.stock_id ?? '')} 缺 canonical market benchmark`)
  }
  const identity = benchmark.identity ?? expected.identity
  const name = benchmark.name
  if (identity !== expected.identity || name !== expected.name) {
    throw new Error(
      `A3 ${String(row?.stock_id ?? '')} benchmark 與 ${market} contract 不符`,
    )
  }
  return { identity, name, market }
}

function sectorMembership(row, selectionPolicy, taxonomy, taxonomySha256) {
  const taxonomyContract = selectionPolicy.q1_sector_confirmation.taxonomy
  const stockId = String(row?.stock_id ?? '')
  const curatedMatches = Object.entries(taxonomy.groups ?? {})
    .filter(([, stockIds]) => stockIds.map(String).includes(stockId))
    .map(([groupId]) => groupId)
  if (curatedMatches.length > 1) {
    throw new Error(`sector taxonomy 對 ${stockId} 有多個人工主題：${curatedMatches.join(',')}`)
  }

  let groupId
  let groupLabel
  let basis
  if (curatedMatches.length === 1) {
    groupId = curatedMatches[0]
    groupLabel = groupId
    basis = 'curated_topic_taxonomy'
  } else {
    const industryCode = String(row?.industry_code ?? '')
    const fallback = taxonomy.official_industry_fallback ?? {}
    const industryName = fallback.enabled === true
      ? fallback.names?.[industryCode]
      : null
    if (industryName) {
      groupId = `${taxonomyContract.official_industry_id_prefix}${industryCode}`
      groupLabel = String(industryName)
      basis = 'official_industry_fallback'
    } else {
      groupId = String((taxonomy.catch_all_group_ids ?? ['其他'])[0])
      groupLabel = groupId
      basis = 'catch_all'
    }
  }

  const configured = taxonomyContract.catch_all_fail_closed
  const canonicalCatchAll = (taxonomy.catch_all_group_ids ?? []).map(String)
  const catchAllIds = new Set([
    ...canonicalCatchAll,
    ...configured.group_ids.map(String),
  ])
  const catchAllLabels = new Set([
    ...canonicalCatchAll,
    ...configured.group_labels.map(String),
  ])
  const catchAllIdMatch = catchAllIds.has(groupId)
  const catchAllLabelMatch = catchAllLabels.has(groupLabel)
  return {
    group_id: groupId,
    group_label: groupLabel,
    basis,
    taxonomy_version: String(taxonomy.version),
    taxonomy_sha256: taxonomySha256,
    catch_all_id_match: catchAllIdMatch,
    catch_all_label_match: catchAllLabelMatch,
    is_catch_all: catchAllIdMatch || catchAllLabelMatch,
  }
}

const WEEKDAY_BY_UTC_DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const CANONICAL_DATE_LABEL =
  /^(\d{4})-(\d{2})-(\d{2})\((Mon|Tue|Wed|Thu|Fri|Sat|Sun)\)$/
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/

function parseIsoDate(value, label) {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) {
    throw new Error(`${label} 必須是 YYYY-MM-DD`)
  }
  const parsed = new Date(`${value}T00:00:00Z`)
  if (!Number.isFinite(parsed.getTime()) ||
      parsed.toISOString().slice(0, 10) !== value) {
    throw new Error(`${label} 不是有效日期：${value}`)
  }
  return parsed
}

function dateLabelFromIso(value, label) {
  const parsed = parseIsoDate(value, label)
  return `${value}(${WEEKDAY_BY_UTC_DAY[parsed.getUTCDay()]})`
}

function isCanonicalTradingDayLabel(value) {
  if (typeof value !== 'string') return false
  const match = CANONICAL_DATE_LABEL.exec(value)
  if (!match) return false
  const isoDate = `${match[1]}-${match[2]}-${match[3]}`
  const parsed = new Date(`${isoDate}T00:00:00Z`)
  return Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === isoDate &&
    WEEKDAY_BY_UTC_DAY[parsed.getUTCDay()] === match[4]
}

function validateQ1TradingDayLabels(values, label) {
  if (!Array.isArray(values) || values.length === 0) {
    throw new Error(`${label} 實際交易日不得為空`)
  }
  const labels = []
  for (const value of values) {
    if (typeof value !== 'string') {
      throw new Error(`${label} 實際交易日必須是 canonical date label`)
    }
    if (!isCanonicalTradingDayLabel(value)) {
      throw new Error(`${label} 實際交易日格式不合法：${value}`)
    }
    labels.push(value)
  }
  if (new Set(labels).size !== labels.length ||
      !isDeepStrictEqual(labels, [...labels].sort())) {
    throw new Error(`${label} 實際交易日重複或未排序`)
  }
  return labels
}

function canonicalFridaySlotFromEpisodeContract(scan) {
  const contract = scan?.episode_contract
  const registryEntry = contract?.registry_entry
  if (!contract || typeof contract !== 'object' || Array.isArray(contract) ||
      contract.slot_type !== 'fri' || !registryEntry ||
      typeof registryEntry !== 'object' || Array.isArray(registryEntry)) {
    throw new Error('A3 缺已驗 Friday episode_contract')
  }
  const selectionSlotDate = registryEntry.exception == null
    ? registryEntry.air_date
    : registryEntry.exception?.original_slot
  const parsed = parseIsoDate(
    selectionSlotDate,
    'A3 episode_contract canonical selection slot',
  )
  if (parsed.getUTCDay() !== 5) {
    throw new Error('A3 episode_contract canonical selection slot 必須是 Friday')
  }
  if (scan?.metadata?.selection_slot_date !== selectionSlotDate ||
      scan?.market_calendar?.selection_slot_date !== selectionSlotDate) {
    throw new Error(
      'A3 canonical episode slot 與 metadata/market_calendar selection slot 不一致',
    )
  }
  return selectionSlotDate
}

function selectionWeekStartFromFridaySlot(selectionSlotDate) {
  const parsed = parseIsoDate(selectionSlotDate, 'A3 canonical Friday slot')
  parsed.setUTCDate(parsed.getUTCDate() - 4)
  return parsed.toISOString().slice(0, 10)
}

function deriveQ1TradingDaysFromMarketCalendar(scan) {
  const selectionSlotDate = canonicalFridaySlotFromEpisodeContract(scan)
  const weekStartIso = selectionWeekStartFromFridaySlot(selectionSlotDate)
  const expectedWeekStartLabel = dateLabelFromIso(
    weekStartIso,
    'A3 canonical selection week start',
  )
  if (scan?.metadata?.week_start !== expectedWeekStartLabel) {
    throw new Error(
      `A3 metadata.week_start 與 canonical episode slot 推導 ${expectedWeekStartLabel} 不一致`,
    )
  }
  const calendar = scan?.market_calendar
  if (!calendar || typeof calendar !== 'object' || Array.isArray(calendar) ||
      !Array.isArray(calendar.observations) || !calendar.observations.length) {
    throw new Error('A3 缺已驗 market_calendar.observations')
  }
  const marketAsOfDate = calendar.market_as_of_date
  parseIsoDate(marketAsOfDate, 'A3 market_calendar.market_as_of_date')
  if (scan?.metadata?.market_as_of_date !== marketAsOfDate) {
    throw new Error('A3 market calendar market_as_of 與 metadata 不一致')
  }
  if (weekStartIso > marketAsOfDate) {
    throw new Error('A3 selection week 起日晚於 market_as_of')
  }

  const observationDates = new Set()
  const completeDates = []
  for (const [index, row] of calendar.observations.entries()) {
    if (!row || typeof row !== 'object' || Array.isArray(row) ||
        !['COMPLETE', 'CLOSED'].includes(row.status)) {
      throw new Error(`A3 market_calendar.observations[${index}] 不合法`)
    }
    parseIsoDate(row.date, `A3 market_calendar.observations[${index}].date`)
    if (observationDates.has(row.date)) {
      throw new Error('A3 market_calendar observation 日期重複')
    }
    observationDates.add(row.date)
    if (row.status === 'COMPLETE' && row.date >= weekStartIso &&
        row.date <= marketAsOfDate) {
      completeDates.push(row.date)
    }
  }
  completeDates.sort()
  if (!completeDates.length || completeDates.at(-1) !== marketAsOfDate) {
    throw new Error('A3 market calendar selection week 缺 market_as_of COMPLETE')
  }
  return completeDates.map((date, index) => dateLabelFromIso(
    date,
    `A3 market calendar COMPLETE roster[${index}]`,
  ))
}

function evaluateQ1DailyAccumulation({
  stockId,
  dailyRows,
  expectedTradingDays,
}) {
  if (!Array.isArray(dailyRows) || dailyRows.length === 0) {
    throw new Error(`A3 Q1 ${stockId} 缺完整逐交易日法人資料`)
  }
  const observedDates = []
  const failingTradingDays = []
  for (const dailyRow of dailyRows) {
    if (!dailyRow || typeof dailyRow !== 'object' || Array.isArray(dailyRow)) {
      throw new Error(`A3 Q1 ${stockId} 逐日法人列不是 object`)
    }
    const day = dailyRow.date
    if (dailyRow.official_source_row_present !== true) {
      throw new Error(
        `A3 Q1 ${stockId} ${day ?? '日期不明'} ` +
        '法人官方來源缺個股列，資料狀態 UNKNOWN',
      )
    }
    const foreign = dailyRow.foreign_lots
    const trust = dailyRow.trust_lots
    if (typeof day !== 'string' || typeof foreign !== 'number' ||
        !Number.isFinite(foreign) || typeof trust !== 'number' ||
        !Number.isFinite(trust)) {
      throw new Error(`A3 Q1 ${stockId} 逐日法人日期／張數不合法`)
    }
    observedDates.push(day)
    if (!(foreign > 0 || trust > 0)) failingTradingDays.push(day)
  }
  if (new Set(observedDates).size !== observedDates.length ||
      !isDeepStrictEqual(observedDates, [...observedDates].sort())) {
    throw new Error(`A3 Q1 ${stockId} 逐日法人日期重複或未排序`)
  }
  if (!isDeepStrictEqual(observedDates, expectedTradingDays)) {
    throw new Error(`A3 Q1 ${stockId} 逐日法人日期與 scanner 實際交易日不一致`)
  }
  return {
    expected_trading_days: [...expectedTradingDays],
    every_trading_day_at_least_one_side_positive:
      failingTradingDays.length === 0,
    failing_trading_days: failingTradingDays,
  }
}

export function rebuildA3Q1SectorConfirmation({
  evidence,
  selectionPolicy,
  taxonomyRaw,
  expectedTradingDays,
}) {
  assertA3SelectionPolicy(selectionPolicy)
  if (!Array.isArray(evidence) || evidence.length === 0) {
    throw new Error('A3 full frozen evidence 不得為空')
  }
  const { taxonomy, taxonomySha256 } = parsePinnedTaxonomy(
    taxonomyRaw,
    selectionPolicy,
  )
  const contract = selectionPolicy.q1_sector_confirmation
  const baseGateKeys = contract.peer_universe.common_base_gates.map(String)
  const seenStockIds = new Set()
  const frozenRows = evidence.map((row, frozenIndex) => {
    const stockId = String(row?.stock_id ?? '')
    if (!stockId || seenStockIds.has(stockId)) {
      throw new Error(`A3 full frozen evidence stock_id 缺失或重複：${stockId}`)
    }
    seenStockIds.add(stockId)
    const excessMicroPp = excessPctPointsToMicroPp(
      finiteMetric(row, 'excess_pct_points'),
    )
    const gates = row?.gates
    if (!gates || typeof gates !== 'object' || Array.isArray(gates) ||
        baseGateKeys.some((key) => typeof gates[key] !== 'boolean')) {
      throw new Error(`A3 ${stockId} 缺完整 common base gates`)
    }
    const q12 = gates.quadrant_1_2
    return {
      frozen_index: frozenIndex,
      stock_id: stockId,
      excess_micro_pp: excessMicroPp,
      common_base_gate_pass: baseGateKeys.every((key) => gates[key]),
      common_base_gates: Object.fromEntries(
        baseGateKeys.map((key) => [key, gates[key]]),
      ),
      institutional_sync_disclosure: {
        weekly_dual_buy: q12?.weekly_dual_buy ?? null,
        recent2_both_positive: q12?.recent2_both_positive ?? null,
      },
      benchmark: evidenceBenchmark(row, selectionPolicy),
      membership: sectorMembership(
        row,
        selectionPolicy,
        taxonomy,
        taxonomySha256,
      ),
    }
  })

  const membersByGroup = new Map()
  for (const row of frozenRows) {
    const groupId = row.membership.group_id
    const members = membersByGroup.get(groupId) ?? []
    members.push(row)
    membersByGroup.set(groupId, members)
  }
  const groups = [...membersByGroup.keys()].sort().map((groupId) => {
    const members = membersByGroup.get(groupId)
    const labels = new Set(members.map((row) => row.membership.group_label))
    const bases = new Set(members.map((row) => row.membership.basis))
    if (labels.size !== 1 || bases.size !== 1) {
      throw new Error(`A3 sector group ${groupId} label/basis 不一致`)
    }
    return {
      group_id: groupId,
      group_label: [...labels][0],
      basis: [...bases][0],
      is_catch_all: members.some((row) => row.membership.is_catch_all),
      members: members.map((row) => ({
        stock_id: row.stock_id,
        frozen_index: row.frozen_index,
        excess_micro_pp: row.excess_micro_pp,
        common_base_gate_pass: row.common_base_gate_pass,
        common_base_gates: row.common_base_gates,
        benchmark: row.benchmark,
        institutional_sync_disclosure: row.institutional_sync_disclosure,
      })),
    }
  })
  const groupById = new Map(groups.map((group) => [group.group_id, group]))
  const stockFirstCandidates = evidence
    .filter((row) => row?.status?.trigger === true &&
      row?.metrics?.display_bucket === 'latent')
    .sort(compareA2Q1Rows)
  const q1CandidateStockIds = new Set(
    stockFirstCandidates.map((row) => String(row.stock_id)),
  )
  const requiredTradingDays = validateQ1TradingDayLabels(
    expectedTradingDays,
    'A3 scanner',
  )
  const confirmation = contract.peer_confirmation
  const dailyContract = selectionPolicy.q1_daily_accumulation
  const candidateDisplay = []
  const candidateEvaluations = stockFirstCandidates.map((candidate) => {
    const stockId = String(candidate.stock_id)
    const dailyAccumulation = evaluateQ1DailyAccumulation({
      stockId,
      dailyRows: candidate.daily_institutional,
      expectedTradingDays: requiredTradingDays,
    })
    const membership = sectorMembership(
      candidate,
      selectionPolicy,
      taxonomy,
      taxonomySha256,
    )
    const group = groupById.get(membership.group_id)
    const benchmark = evidenceBenchmark(candidate, selectionPolicy)
    const excludedCoCandidateStockIds = group.members
      .filter((row) => row.stock_id !== stockId &&
        q1CandidateStockIds.has(row.stock_id))
      .map((row) => row.stock_id)
      .sort()
    const excludedBenchmarkMismatchStockIds = group.members
      .filter((row) => !q1CandidateStockIds.has(row.stock_id) &&
        row.common_base_gate_pass &&
        (row.benchmark.identity !== benchmark.identity ||
          row.benchmark.name !== benchmark.name))
      .map((row) => row.stock_id)
      .sort()
    const peers = group.members.filter((row) =>
      !q1CandidateStockIds.has(row.stock_id) &&
      row.common_base_gate_pass &&
      row.benchmark.identity === benchmark.identity &&
      row.benchmark.name === benchmark.name)
    const peerValues = peers.map((row) => row.excess_micro_pp)
      .sort((left, right) => left - right)
    const peerMedianMicroPpX2 = peerValues.length
      ? medianMicroPpX2(peerValues)
      : null
    const medianIncludingCandidateMicroPpX2 = medianMicroPpX2([
      ...peerValues,
      excessPctPointsToMicroPp(candidate.metrics.excess_pct_points),
    ])
    const lcoDeltaMicroPpX2 = peerMedianMicroPpX2 == null
      ? null
      : peerMedianMicroPpX2 - medianIncludingCandidateMicroPpX2
    const failures = []
    if (!dailyAccumulation.every_trading_day_at_least_one_side_positive) {
      failures.push('daily_accumulation_no_positive_side_on_some_trading_days')
    }
    if (membership.is_catch_all) failures.push('catch_all_fail_closed')
    if (peers.length < confirmation.eligible_peers_min) {
      failures.push('eligible_peers_below_3')
    }
    if (peerMedianMicroPpX2 == null ||
        !(peerMedianMicroPpX2 > confirmation.threshold_micro_pp_x2)) {
      failures.push('peer_median_excess_not_positive')
    }
    candidateDisplay.push({
      stock_id: stockId,
      peer_excess_pct_points_sorted: peerValues.map(
        (value) => value / MICRO_PP_SCALE,
      ),
      peer_median_excess_pct_points:
        microPpX2ToDisplayPctPoints(peerMedianMicroPpX2),
      median_including_candidate_excess_pct_points:
        microPpX2ToDisplayPctPoints(medianIncludingCandidateMicroPpX2),
      lco_delta_excess_pct_points:
        microPpX2ToDisplayPctPoints(lcoDeltaMicroPpX2),
    })
    return {
      stock_id: stockId,
      daily_accumulation: dailyAccumulation,
      membership,
      benchmark,
      excluded_candidate_stock_id: stockId,
      excluded_co_candidate_stock_ids: excludedCoCandidateStockIds,
      excluded_benchmark_mismatch_stock_ids: excludedBenchmarkMismatchStockIds,
      eligible_peer_stock_ids: peers.map((row) => row.stock_id),
      eligible_peer_count: peers.length,
      peer_excess_micro_pp_sorted: peerValues,
      peer_median_micro_pp_x2: peerMedianMicroPpX2,
      median_including_candidate_micro_pp_x2: medianIncludingCandidateMicroPpX2,
      lco_delta_micro_pp_x2: lcoDeltaMicroPpX2,
      institutional_sync_disclosure: {
        weekly_dual_buy_peer_stock_ids: peers
          .filter((row) => row.institutional_sync_disclosure.weekly_dual_buy === true)
          .map((row) => row.stock_id),
        recent2_both_positive_peer_stock_ids: peers
          .filter((row) => row.institutional_sync_disclosure.recent2_both_positive === true)
          .map((row) => row.stock_id),
        selection_gate: false,
      },
      confirmed: failures.length === 0,
      failure_reasons: failures,
    }
  })

  const payload = {
    contract_version: contract.contract_version,
    policy_version: selectionPolicy.policy_version,
    universe_source: contract.universe_source,
    taxonomy: {
      path: contract.taxonomy.path,
      version: taxonomy.version,
      sha256: taxonomySha256,
      membership_precedence: contract.taxonomy.membership_precedence,
      catch_all_fail_closed: contract.taxonomy.catch_all_fail_closed,
    },
    peer_universe: contract.peer_universe,
    peer_confirmation: confirmation,
    q1_daily_accumulation: dailyContract,
    institutional_sync: contract.institutional_sync,
    frozen_evidence_count: frozenRows.length,
    groups,
    candidate_evaluations: candidateEvaluations,
    confirmed_candidate_stock_ids: candidateEvaluations
      .filter((row) => row.confirmed)
      .map((row) => row.stock_id),
    context_hash_excludes: ['context_sha256', 'display'],
  }
  const sectorContext = {
    ...payload,
    display: { candidate_evaluations: candidateDisplay },
    context_sha256: canonicalSha256(payload),
  }
  return {
    taxonomySha256,
    sectorContext,
    stockFirstCandidateStockIds: stockFirstCandidates.map(
      (row) => String(row.stock_id),
    ),
    confirmedCandidateStockIds: sectorContext.confirmed_candidate_stock_ids,
  }
}

export function auditA3Q1SectorConfirmation({
  scan,
  selectionPolicy,
  taxonomyRaw,
}) {
  const errors = validateA3SelectionPolicy(selectionPolicy)
  if (errors.length) return { errors, rebuilt: null }
  let rebuilt
  try {
    const calendarTradingDays = deriveQ1TradingDaysFromMarketCalendar(scan)
    const metadataTradingDays = validateQ1TradingDayLabels(
      scan?.metadata?.trading_days,
      'A3 metadata',
    )
    if (!isDeepStrictEqual(metadataTradingDays, calendarTradingDays)) {
      throw new Error(
        'A3 market calendar COMPLETE roster 與 metadata.trading_days 不一致',
      )
    }
    rebuilt = rebuildA3Q1SectorConfirmation({
      evidence: scan?.evidence,
      selectionPolicy,
      taxonomyRaw,
      expectedTradingDays: calendarTradingDays,
    })
  } catch (error) {
    return {
      errors: [`A3 sector confirmation 無法獨立重算：${error.message}`],
      rebuilt: null,
    }
  }
  if (!isDeepStrictEqual(scan?.sector_context, rebuilt.sectorContext)) {
    errors.push('scan.sector_context 與 evidence＋canonical taxonomy 獨立重算不一致')
  }
  if (!isDeepStrictEqual(
    scan?.provisional_rankings?.q1?.map(String),
    rebuilt.confirmedCandidateStockIds,
  )) {
    errors.push('A3 provisional Q1 不是 sector-confirmed intersection 的 A2 排序')
  }
  const a2ShadowIds = scan?.q1_a2_shadow_ranking?.map(
    (row) => String(row?.stock_id ?? ''),
  )
  if (scan?.q1_shadow_policy_version !== A2_SELECTION_POLICY_VERSION ||
      !isDeepStrictEqual(a2ShadowIds, rebuilt.stockFirstCandidateStockIds) ||
      !isDeepStrictEqual(
        scan?.q1_shadow_ranking?.map((row) => String(row?.stock_id ?? '')),
        rebuilt.stockFirstCandidateStockIds,
      ) ||
      !isDeepStrictEqual(scan?.q1_a1_shadow_ranking, [])) {
    errors.push('A3 shadow 必須獨立保留完整 A2 stock-first 排名，不得冒充 A2/A1 experiment')
  }
  return { errors, rebuilt }
}
