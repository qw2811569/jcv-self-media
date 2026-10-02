#!/usr/bin/env node
// 新標的進卡前的 selected-prefix preflight。
//
// 只解析足以唯一決定每格最多兩席的排名前綴：PASS 取席、HARD_BLOCK 往下找、
// UNKNOWN 立即讓整份 receipt FAIL。所有行情查詢必須顯式鎖 selection as-of 與
// end-exclusive，避免日後重跑讀到選股日以後的資料。

import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { readFile, realpath, rename, writeFile } from 'node:fs/promises'
import { basename, dirname, isAbsolute, relative, resolve, sep } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { auditA3Q1SectorConfirmation } from './lib/q1-sector-confirmation.mjs'
import { validateFreezeConfig } from './lib/strategy-governance.mjs'

export const CONTRACT_VERSION = 'selected-prefix-preflight-v1'
export const SELECTION_EXPERIMENT_CONTRACT_VERSION = 'selected-prefix-union-preflight-v1'
export const SELECTION_EXPERIMENT_ID = 'q1-a2-live-vs-a1-shadow'
export const STRATEGY_COHORT_CONTRACT_VERSION = 'q1-strategy-cohort-preflight-v1'
export const STRATEGY_COHORT_EXPERIMENT_ID = 'q1-a3-live-vs-a2-shadow'
export const STRATEGY_COHORT_EFFECTIVE_EPISODE = 52
export const SOURCE_EVIDENCE_CONTRACT_VERSION = 'selected-prefix-source-evidence-v1'
export const EPISODE_CONTRACT_VERSION = 'episode-slot-contract-v1'
export const MARKET_CALENDAR_CONTRACT_VERSION = 'dual-market-session-calendar-v1'
export const Q1_ISSUANCE_PROFILE = Object.freeze({
  profile_id: 'quadrants-v2.q1-latent@1',
  profile_snapshot: {
    direction: 'outperform',
    threshold: {
      metric: 'excess_return_vs_taiex_total_return_pp',
      hit: 'excess > +2',
      partial: '-2 <= excess <= +2',
      miss: 'excess < -2',
    },
  },
})
export const EXPERIMENT_BENCHMARK = 'individual_total_return_minus_TAIEX_total_return_index_pp'
export const QUADRANTS = Object.freeze(['q1', 'q2', 'q3', 'q4'])
export const CAPACITY = 2
export const VOLATILITY_HARD_FLOOR_PCT = 20
export const LOW_BETA_REVIEW_FLOOR = 0.3

const A2_SELECTION_POLICY_VERSION = 'a2-provisional-r1-2026-08-15'
const A3_SELECTION_POLICY_VERSION = 'a3-sector-first-r1-2026-08-23'
const HEX64 = /^[0-9a-f]{64}$/
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const STOCK_ID = /^\d{4}$/

class ContractError extends Error {}

class DataError extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}

function sha256(value) {
  return createHash('sha256').update(value).digest('hex')
}

export function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`
  }
  return JSON.stringify(value)
}

export function canonicalSha256(value) {
  return sha256(stableJson(value))
}

export function strategyGovernanceAuthorityProjection(freeze) {
  validateFreezeConfig(freeze)
  return {
    schema_version: freeze.schema_version,
    effective_episode: freeze.effective_episode,
    effective_slot: freeze.effective_slot,
    minimum_frozen_friday_runs: freeze.minimum_frozen_friday_runs,
    live_policy: freeze.live_policy,
    shadow_policy: freeze.shadow_policy,
    promotion: freeze.promotion,
  }
}

export function strategyGovernanceAuthoritySha256(freeze) {
  return canonicalSha256(strategyGovernanceAuthorityProjection(freeze))
}

export function strategyPolicyPinsFromFreeze(
  freeze,
  freezePath = 'data/strategy-evaluation/q1-live-strategy-freeze.json',
) {
  return {
    governance_freeze: {
      path: freezePath,
      version: freeze.schema_version,
      sha256: strategyGovernanceAuthoritySha256(freeze),
    },
    live_policy: { ...freeze.live_policy },
    shadow_policy: { ...freeze.shadow_policy },
  }
}

function isA3SelectionPolicy(scan) {
  return scan?.selection_policy?.policy_version === A3_SELECTION_POLICY_VERSION
}

function strategyCohortRequired(scan) {
  if (!isA3SelectionPolicy(scan)) return false
  const episode = episodeNumber(scan?.metadata?.episode)
  if (episode === null || episode < STRATEGY_COHORT_EFFECTIVE_EPISODE) return false
  const episodeContract = validateEpisodeContractDeclaration(scan, { required: true })
  return episodeContract.slot_type === 'fri'
}

export function strategyCohortPairingDisposition({
  gateA3,
  gateA2,
  a3SelectedStockIds,
  a2SelectedStockIds,
  ownerOverrideExcluded,
}) {
  if (!['PASS', 'FAIL'].includes(gateA3) || !['PASS', 'FAIL'].includes(gateA2)) {
    throw new ContractError('strategy cohort pairing gates 必須是 PASS 或 FAIL')
  }
  if (!Array.isArray(a3SelectedStockIds) || !Array.isArray(a2SelectedStockIds)) {
    throw new ContractError('strategy cohort pairing selected rosters 必須是 arrays')
  }
  if (typeof ownerOverrideExcluded !== 'boolean') {
    throw new ContractError('strategy cohort pairing owner override 必須是 boolean')
  }
  const pairedAdmissible = gateA3 === 'PASS'
    && gateA2 === 'PASS'
    && a3SelectedStockIds.length > 0
    && a2SelectedStockIds.length > 0
    && !ownerOverrideExcluded
  return {
    paired_admissible: pairedAdmissible,
    paired_inadmissible_reason: pairedAdmissible
      ? null
      : ownerOverrideExcluded
        ? 'owner_override_excluded'
        : gateA3 !== 'PASS'
          ? 'a3_prefix_incomplete'
          : gateA2 !== 'PASS'
            ? 'a2_prefix_incomplete'
            : a3SelectedStockIds.length === 0
              ? 'a3_no_position'
              : 'a2_no_position',
  }
}

function policyPin(pin, label) {
  if (!pin || typeof pin !== 'object' || Array.isArray(pin)) {
    throw new ContractError(`${label} 必須是 object`)
  }
  const keys = Object.keys(pin).sort()
  if (!isDeepStrictEqual(keys, ['path', 'sha256', 'version'])) {
    throw new ContractError(`${label} 必須 exact path/version/sha256`)
  }
  if (
    typeof pin.path !== 'string'
    || !pin.path
    || pin.path.startsWith('/')
    || pin.path.includes('\\')
    || pin.path.split('/').includes('..')
  ) throw new ContractError(`${label}.path 必須是無 traversal 的 repo-relative POSIX path`)
  if (typeof pin.version !== 'string' || !pin.version) {
    throw new ContractError(`${label}.version 必須是非空字串`)
  }
  if (!HEX64.test(pin.sha256 ?? '')) throw new ContractError(`${label}.sha256 不合法`)
  return pin
}

function validateStrategyPolicyPins(scan, pins) {
  if (!pins || typeof pins !== 'object' || Array.isArray(pins)) {
    throw new ContractError('A3/A2 strategy cohort 缺 policy pins')
  }
  const keys = Object.keys(pins).sort()
  if (!isDeepStrictEqual(keys, ['governance_freeze', 'live_policy', 'shadow_policy'])) {
    throw new ContractError('strategy cohort policy pins 必須 exact governance/live/shadow')
  }
  const governance = policyPin(pins.governance_freeze, 'strategy cohort governance_freeze')
  const live = policyPin(pins.live_policy, 'strategy cohort live_policy')
  const shadow = policyPin(pins.shadow_policy, 'strategy cohort shadow_policy')
  if (governance.version !== 'q1-strategy-governance-freeze/v1') {
    throw new ContractError('strategy cohort governance freeze version 不符')
  }
  if (
    live.version !== A3_SELECTION_POLICY_VERSION
    || live.sha256 !== scan.selection_policy_hash
    || live.version !== scan.selection_policy?.policy_version
  ) throw new ContractError('strategy cohort A3 live policy pin 與 first-pass scan 不一致')
  if (
    shadow.version !== A2_SELECTION_POLICY_VERSION
    || shadow.version !== scan.selection_policy?.q1_shadow?.policy_version
  ) throw new ContractError('strategy cohort A2 shadow policy pin 與 A3 q1_shadow 不一致')
  return { governance_freeze: governance, live_policy: live, shadow_policy: shadow }
}

function strategyShadowRanking(scan, liveRanking) {
  const rows = scan.q1_a2_shadow_ranking
  if (!Array.isArray(rows)) throw new ContractError('A3 prospective scan 缺 q1_a2_shadow_ranking')
  const shadow = rows.map((row, index) => stockIdOf(row, 'q1_a2_shadow', index))
  if (new Set(shadow).size !== shadow.length) {
    throw new ContractError('A3 prospective q1_a2_shadow_ranking 有重複代號')
  }
  if (!liveRanking.every((stockId) => shadow.includes(stockId))) {
    throw new ContractError('A3 live ranking 必須是 A2 stock-first shadow ranking 的子集')
  }
  return shadow
}

function usesLegacyEp46ExclusionProjection(scan) {
  return scan?.selection_policy?.policy_version === A2_SELECTION_POLICY_VERSION
}

export function parseIsoDate(value, label) {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) {
    throw new ContractError(`${label} 必須是 YYYY-MM-DD`)
  }
  const [year, month, day] = value.split('-').map(Number)
  const parsed = new Date(Date.UTC(year, month - 1, day))
  if (
    parsed.getUTCFullYear() !== year
    || parsed.getUTCMonth() !== month - 1
    || parsed.getUTCDate() !== day
  ) {
    throw new ContractError(`${label} 不是有效日期：${value}`)
  }
  return parsed
}

export function addCalendarDays(value, days) {
  const parsed = parseIsoDate(value, '日期')
  parsed.setUTCDate(parsed.getUTCDate() + days)
  return parsed.toISOString().slice(0, 10)
}

function oneYearBefore(value) {
  const parsed = parseIsoDate(value, 'as_of_date')
  const targetMonth = parsed.getUTCMonth()
  parsed.setUTCFullYear(parsed.getUTCFullYear() - 1)
  // 2/29 往前一年會被 Date 正規化到 3/1，這裡收斂到 2 月最後一日。
  if (parsed.getUTCMonth() !== targetMonth) parsed.setUTCDate(0)
  return parsed.toISOString().slice(0, 10)
}

function dateOnly(value, label) {
  if (typeof value !== 'string') throw new ContractError(`${label} 缺值`)
  const match = value.match(/^(\d{4}-\d{2}-\d{2})/)
  if (!match) throw new ContractError(`${label} 不含完整日期：${value}`)
  parseIsoDate(match[1], label)
  return match[1]
}

function selectionDates(scan) {
  const selectionSlotDate = dateOnly(
    scan?.metadata?.selection_slot_date ?? scan?.metadata?.selection_week_end,
    'metadata.selection_slot_date',
  )
  const marketAsOfDate = dateOnly(
    scan?.metadata?.market_as_of_date ?? scan?.metadata?.selection_week_end,
    'metadata.market_as_of_date',
  )
  if (marketAsOfDate > selectionSlotDate) {
    throw new ContractError('metadata.market_as_of_date 不得晚於 selection_slot_date')
  }
  return { selectionSlotDate, marketAsOfDate }
}

export function validateDateContract(scan, asOfDate, endDateExclusive) {
  parseIsoDate(asOfDate, '--as-of')
  parseIsoDate(endDateExclusive, '--end-date-exclusive')
  const { selectionSlotDate, marketAsOfDate } = selectionDates(scan)
  if (asOfDate !== marketAsOfDate) {
    throw new ContractError(`--as-of ${asOfDate} != metadata.market_as_of_date ${marketAsOfDate}`)
  }
  const expectedEnd = addCalendarDays(asOfDate, 1)
  if (endDateExclusive !== expectedEnd) {
    throw new ContractError(`--end-date-exclusive 必須是 ${expectedEnd}（as-of 次日）`)
  }
  if (scan?.selection_preflight?.as_of_date !== marketAsOfDate) {
    throw new ContractError('scan.selection_preflight.as_of_date 與 market as-of 不一致')
  }
  if (scan?.selection_preflight?.end_date_exclusive !== expectedEnd) {
    throw new ContractError('scan.selection_preflight.end_date_exclusive 不是 selection week 次日')
  }
  if (
    Object.hasOwn(scan?.selection_preflight ?? {}, 'selection_slot_date')
    && scan.selection_preflight.selection_slot_date !== selectionSlotDate
  ) {
    throw new ContractError('scan.selection_preflight.selection_slot_date 不一致')
  }
  if (
    Object.hasOwn(scan?.selection_preflight ?? {}, 'market_as_of_date')
    && scan.selection_preflight.market_as_of_date !== marketAsOfDate
  ) {
    throw new ContractError('scan.selection_preflight.market_as_of_date 不一致')
  }
  return marketAsOfDate
}

function stockIdOf(entry, quadrant, index) {
  const value = typeof entry === 'string' ? entry : entry?.stock_id
  const stockId = String(value ?? '')
  if (!STOCK_ID.test(stockId)) {
    throw new ContractError(`provisional_rankings.${quadrant}[${index}].stock_id 必須是四碼普通股代號`)
  }
  return stockId
}

function expectedEpisodeContractSnapshot(contract) {
  if (!contract || typeof contract !== 'object' || Array.isArray(contract)) {
    throw new ContractError('scan.episode_contract 缺值')
  }
  const payload = { ...contract }
  delete payload.snapshot_sha256
  return canonicalSha256(payload)
}

export function canonicalFridaySelectionSlotDate(contract) {
  if (contract?.slot_type !== 'fri') return null
  const entry = contract.registry_entry
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
    throw new ContractError('scan.episode_contract.registry_entry 缺值')
  }
  const rawSlot = entry.exception == null
    ? entry.air_date
    : entry.exception?.original_slot
  const slotDate = dateOnly(
    rawSlot,
    entry.exception == null
      ? 'episode registry air_date'
      : 'episode registry exception.original_slot',
  )
  if (parseIsoDate(slotDate, 'canonical Friday selection slot').getUTCDay() !== 5) {
    throw new ContractError('canonical Friday selection slot 必須是 calendar Friday')
  }
  return slotDate
}

export function validateEpisodeContractDeclaration(scan, { required = false } = {}) {
  const contract = scan?.episode_contract
  if (!contract) {
    if (required) throw new ContractError('prospective issuance 缺 canonical episode_contract')
    return null
  }
  const episode = episodeNumber(scan?.metadata?.episode)
  if (
    contract.contract_version !== EPISODE_CONTRACT_VERSION
    || contract.episode !== `ep${episode}`
    || !['wed', 'fri'].includes(contract.slot_type)
    || contract.registry_entry?.episode !== episode
    || contract.registry_entry?.slot_type !== contract.slot_type
    || contract.type_snapshot?.id !== contract.slot_type
    || contract.type_snapshot?.expected_weekday !== contract.slot_type
  ) {
    throw new ContractError('scan.episode_contract 與 episode/slot canonical projection 不一致')
  }
  const canonicalFridaySlot = canonicalFridaySelectionSlotDate(contract)
  if (
    canonicalFridaySlot !== null
    && canonicalFridaySlot !== selectionDates(scan).selectionSlotDate
  ) {
    throw new ContractError(
      `metadata.selection_slot_date 必須綁 canonical episode slot ${canonicalFridaySlot}`,
    )
  }
  assertHashMap(contract.source_hashes, 'scan.episode_contract.source_hashes')
  if (
    Object.keys(contract.source_hashes).sort().join(',')
    !== 'episode_registry,episode_types'
  ) {
    throw new ContractError('scan.episode_contract source keyset 必須 exact episode_registry/episode_types')
  }
  const expected = expectedEpisodeContractSnapshot(contract)
  if (contract.snapshot_sha256 !== expected) {
    throw new ContractError('scan.episode_contract.snapshot_sha256 未綁定 canonical projection')
  }
  return contract
}

function validateMarketCalendarDeclaration(scan, { required = false } = {}) {
  const calendar = scan?.market_calendar
  if (!calendar) {
    if (required) throw new ContractError('prospective issuance 缺 immutable market_calendar')
    return null
  }
  const { selectionSlotDate, marketAsOfDate } = selectionDates(scan)
  if (
    calendar.contract_version !== MARKET_CALENDAR_CONTRACT_VERSION
    || calendar.selection_slot_date !== selectionSlotDate
    || calendar.market_as_of_date !== marketAsOfDate
    || !Array.isArray(calendar.observations)
    || !calendar.observations.length
  ) {
    throw new ContractError('scan.market_calendar 與 selection slot/market as-of 不一致')
  }
  for (const [index, row] of calendar.observations.entries()) {
    if (
      !ISO_DATE.test(String(row?.date ?? ''))
      || !['COMPLETE', 'CLOSED'].includes(row?.status)
      || !HEX64.test(String(row?.twse_source_sha256 ?? ''))
      || !HEX64.test(String(row?.tpex_source_sha256 ?? ''))
    ) {
      throw new ContractError(`scan.market_calendar.observations[${index}] 不合法`)
    }
  }
  const completeDates = calendar.observations
    .filter((row) => row.status === 'COMPLETE')
    .map((row) => row.date)
  if (!completeDates.length || [...completeDates].sort().at(-1) !== marketAsOfDate) {
    throw new ContractError('scan.market_calendar 未證明 market_as_of_date 是最後完整雙市場交易日')
  }
  const observationByDate = new Map()
  for (const row of calendar.observations) {
    if (observationByDate.has(row.date) || row.date > selectionSlotDate) {
      throw new ContractError('scan.market_calendar observation 日期重複或晚於 selection slot')
    }
    observationByDate.set(row.date, row)
  }
  for (
    let cursor = addCalendarDays(marketAsOfDate, 1);
    cursor <= selectionSlotDate;
    cursor = addCalendarDays(cursor, 1)
  ) {
    const weekday = parseIsoDate(cursor, 'market calendar cursor').getUTCDay()
    if (weekday === 0 || weekday === 6) continue
    if (observationByDate.get(cursor)?.status !== 'CLOSED') {
      throw new ContractError(
        `scan.market_calendar 未逐日證明 ${cursor} 是 CLOSED`,
      )
    }
  }
  const payload = { ...calendar }
  delete payload.snapshot_sha256
  const expected = canonicalSha256(payload)
  if (calendar.snapshot_sha256 !== expected) {
    throw new ContractError('scan.market_calendar.snapshot_sha256 未綁定 observations')
  }
  return calendar
}

export function validateScanContract(scan) {
  if (!scan || typeof scan !== 'object' || Array.isArray(scan)) {
    throw new ContractError('scan JSON root 必須是 object')
  }
  if (!scan.selection_policy || typeof scan.selection_policy !== 'object') {
    throw new ContractError('scan.selection_policy 缺值')
  }
  if (!HEX64.test(String(scan.selection_policy_hash ?? ''))) {
    throw new ContractError('scan.selection_policy_hash 必須是 64 位小寫 SHA-256')
  }
  if (!HEX64.test(String(scan.selection_snapshot_sha256 ?? ''))) {
    throw new ContractError('scan.selection_snapshot_sha256 必須是 64 位小寫 SHA-256')
  }
  if (!scan.selection_preflight || typeof scan.selection_preflight !== 'object') {
    throw new ContractError('scan.selection_preflight 缺值')
  }
  if (scan.selection_preflight.contract_version !== CONTRACT_VERSION) {
    throw new ContractError(`scan.selection_preflight.contract_version 必須是 ${CONTRACT_VERSION}`)
  }
  if (scan.selection_preflight.gate !== 'PENDING') {
    throw new ContractError('scan.selection_preflight.gate 必須是 first-pass PENDING')
  }
  assertHashMap(scan.selection_preflight.source_hashes, 'scan.selection_preflight.source_hashes')
  if (scan.selection_preflight.source_hashes.selection_policy !== scan.selection_policy_hash) {
    throw new ContractError('first-pass selection_policy source hash 與 scan.selection_policy_hash 不一致')
  }
  if (scan.selection_preflight.source_hashes.selection_snapshot !== scan.selection_snapshot_sha256) {
    throw new ContractError('first-pass selection_snapshot source hash 與 scan.selection_snapshot_sha256 不一致')
  }
  let a3SectorAudit = null
  if (isA3SelectionPolicy(scan)) {
    let taxonomyRaw
    try {
      taxonomyRaw = readFileSync(new URL('../data/sector-taxonomy.json', import.meta.url))
    } catch (error) {
      throw new ContractError(`A3 canonical sector taxonomy 無法讀取：${error.message}`)
    }
    a3SectorAudit = auditA3Q1SectorConfirmation({
      scan,
      selectionPolicy: scan.selection_policy,
      taxonomyRaw,
    })
    if (a3SectorAudit.errors.length) {
      throw new ContractError(`A3 Q1 primitive audit FAIL：${a3SectorAudit.errors.join('；')}`)
    }
  }
  if (!scan.provisional_rankings || typeof scan.provisional_rankings !== 'object') {
    throw new ContractError('scan.provisional_rankings 缺值')
  }

  const rankings = {}
  for (const quadrant of QUADRANTS) {
    const rows = scan.provisional_rankings[quadrant]
    if (!Array.isArray(rows)) {
      throw new ContractError(`scan.provisional_rankings.${quadrant} 必須是 array`)
    }
    rankings[quadrant] = rows.map((row, index) => stockIdOf(row, quadrant, index))
    if (new Set(rankings[quadrant]).size !== rankings[quadrant].length) {
      throw new ContractError(`scan.provisional_rankings.${quadrant} 有重複代號`)
    }
  }
  const dates = selectionDates(scan)
  const explicitDateContract = Object.hasOwn(scan?.metadata ?? {}, 'selection_slot_date')
    || Object.hasOwn(scan?.metadata ?? {}, 'market_as_of_date')
  let a3SnapshotBindings = {}
  if (isA3SelectionPolicy(scan)) {
    const taxonomySha256 = a3SectorAudit?.rebuilt?.taxonomySha256
    const sectorContextSha256 = a3SectorAudit?.rebuilt?.sectorContext?.context_sha256
    if (!HEX64.test(String(taxonomySha256 ?? '')) ||
        !HEX64.test(String(sectorContextSha256 ?? ''))) {
      throw new ContractError('A3 scan 缺 canonical taxonomy／sector context hash')
    }
    if (scan.selection_preflight.source_hashes.sector_taxonomy !== taxonomySha256 ||
        scan.selection_preflight.source_hashes.sector_context !== sectorContextSha256) {
      throw new ContractError('A3 first-pass source hashes 未綁 taxonomy／sector context')
    }
    a3SnapshotBindings = {
      taxonomy_sha256: taxonomySha256,
      sector_context_sha256: sectorContextSha256,
    }
  }
  const expectedSnapshotPayload = {
    ...(explicitDateContract ? {
      selection_slot_date: dates.selectionSlotDate,
      market_as_of_date: dates.marketAsOfDate,
    } : {
      selection_week_end: dates.selectionSlotDate,
    }),
    selection_policy_sha256: scan.selection_policy_hash,
    provisional_rankings: rankings,
    ...a3SnapshotBindings,
  }
  if (isA3SelectionPolicy(scan) && !isDeepStrictEqual(
    scan.selection_snapshot_components,
    expectedSnapshotPayload,
  )) {
    throw new ContractError('A3 selection_snapshot_components 未綁 taxonomy／sector context')
  }
  const expectedSnapshot = sha256(stableJson(expectedSnapshotPayload))
  if (scan.selection_snapshot_sha256 !== expectedSnapshot) {
    throw new ContractError('scan.selection_snapshot_sha256 未綁定本週 policy/rankings')
  }
  const experimentRequired = prospectiveSelectionExperimentRequired(scan)
  const expectedExclusion = ownerOverrideExclusionSnapshot(scan)
  if (
    (experimentRequired || Object.hasOwn(scan, 'owner_override_exclusion'))
    && !isDeepStrictEqual(scan.owner_override_exclusion, expectedExclusion)
  ) {
    throw new ContractError('scan.owner_override_exclusion 與 policy/episode 不一致')
  }
  const episodeContract = validateEpisodeContractDeclaration(scan, { required: experimentRequired })
  const marketCalendar = validateMarketCalendarDeclaration(scan, { required: experimentRequired })
  if (
    episodeContract
    && scan.selection_preflight.source_hashes.episode_contract !== episodeContract.snapshot_sha256
  ) {
    throw new ContractError('first-pass episode_contract source hash 不一致')
  }
  if (
    marketCalendar
    && scan.selection_preflight.source_hashes.market_calendar !== marketCalendar.snapshot_sha256
  ) {
    throw new ContractError('first-pass market_calendar source hash 不一致')
  }
  validateSelectionExperimentDeclaration(scan, rankings)
  return rankings
}

function prospectiveSelectionExperimentRequired(scan) {
  if (!usesLegacyEp46ExclusionProjection(scan)) return false
  const episode = episodeNumber(scan?.metadata?.episode)
  const ownerOverrideEpisode = episodeNumber(
    scan?.selection_policy?.adoption?.owner_override_episode,
  )
  const episodeContract = validateEpisodeContractDeclaration(scan, { required: false })
  if (episode !== null && ownerOverrideEpisode !== null && episode > ownerOverrideEpisode) {
    if (!episodeContract) {
      throw new ContractError('prospective episode 必須由 canonical episode_contract 決定 slot')
    }
    return episodeContract.slot_type === 'fri'
  }
  return (
    episode !== null
    && ownerOverrideEpisode !== null
    && episode > ownerOverrideEpisode
    && episodeContract?.slot_type === 'fri'
  )
}

function expectedExperimentIssuanceContract(scan) {
  const { selectionSlotDate, marketAsOfDate } = selectionDates(scan)
  const episode = episodeNumber(scan?.metadata?.episode)
  if (episode === null) throw new ContractError('metadata.episode 不合法')
  if (parseIsoDate(selectionSlotDate, 'metadata.selection_slot_date').getUTCDay() !== 5) {
    throw new ContractError('prospective strategy issuance selection_slot_date 必須是 calendar Friday')
  }
  const episodeContract = validateEpisodeContractDeclaration(scan, { required: true })
  if (episodeContract.slot_type !== 'fri') {
    throw new ContractError('prospective strategy issuance 只適用 canonical slot_type=fri')
  }
  const marketCalendar = validateMarketCalendarDeclaration(scan, { required: true })
  const validationExclusion = ownerOverrideExclusionSnapshot(scan)
  return {
    selection_slot_date: selectionSlotDate,
    market_as_of_date: marketAsOfDate,
    episode_contract_snapshot_sha256: episodeContract.snapshot_sha256,
    market_calendar_snapshot_sha256: marketCalendar.snapshot_sha256,
    owner_override_exclusion: validationExclusion,
    q1_profile_id: Q1_ISSUANCE_PROFILE.profile_id,
    q1_profile_snapshot: Q1_ISSUANCE_PROFILE.profile_snapshot,
    benchmark: EXPERIMENT_BENCHMARK,
    evaluation_window: {
      start: addCalendarDays(selectionSlotDate, 3),
      end: addCalendarDays(selectionSlotDate, 7),
      source: 'selection_slot_date_plus_3_to_plus_7_calendar_days',
    },
    reveal_episode: `EP${episode + 2}`,
  }
}

function expectedSelectionExperimentSnapshot(
  scan,
  rankings,
  shadowRanking,
  issuanceContract,
) {
  const { selectionSlotDate, marketAsOfDate } = selectionDates(scan)
  const episodeContract = validateEpisodeContractDeclaration(scan, { required: true })
  const marketCalendar = validateMarketCalendarDeclaration(scan, { required: true })
  return sha256(stableJson({
    contract_version: SELECTION_EXPERIMENT_CONTRACT_VERSION,
    experiment_id: SELECTION_EXPERIMENT_ID,
    selection_slot_date: selectionSlotDate,
    market_as_of_date: marketAsOfDate,
    selection_policy_sha256: scan.selection_policy_hash,
    episode_contract_snapshot_sha256: episodeContract.snapshot_sha256,
    market_calendar_snapshot_sha256: marketCalendar.snapshot_sha256,
    owner_override_exclusion: ownerOverrideExclusionSnapshot(scan),
    rosters: {
      a2_live: rankings.q1,
      a1_shadow: shadowRanking,
    },
    issuance_contract: issuanceContract,
  }))
}

function expectedStrategyCohortSnapshot({
  scan,
  scanRaw,
  liveRanking,
  shadowRanking,
  policyPins,
  issuanceContract,
}) {
  const { selectionSlotDate, marketAsOfDate } = selectionDates(scan)
  const episodeContract = validateEpisodeContractDeclaration(scan, { required: true })
  const marketCalendar = validateMarketCalendarDeclaration(scan, { required: true })
  return sha256(stableJson({
    contract_version: STRATEGY_COHORT_CONTRACT_VERSION,
    experiment_id: STRATEGY_COHORT_EXPERIMENT_ID,
    effective_episode: `ep${STRATEGY_COHORT_EFFECTIVE_EPISODE}`,
    selection_slot_date: selectionSlotDate,
    market_as_of_date: marketAsOfDate,
    first_pass_scan_sha256: sha256(scanRaw),
    episode_contract_snapshot_sha256: episodeContract.snapshot_sha256,
    market_calendar_snapshot_sha256: marketCalendar.snapshot_sha256,
    owner_override_exclusion: ownerOverrideExclusionSnapshot(scan),
    policy_pins: policyPins,
    rosters: {
      a3_live: liveRanking,
      a2_shadow: shadowRanking,
    },
    issuance_contract: issuanceContract,
  }))
}

function strategyCohortDeclaration(scan, scanRaw, rankings, strategyPolicyPins) {
  if (!strategyCohortRequired(scan)) return null
  const policyPins = validateStrategyPolicyPins(scan, strategyPolicyPins)
  const shadowRanking = strategyShadowRanking(scan, rankings.q1)
  const issuanceContract = expectedExperimentIssuanceContract(scan)
  const issuanceContractSha256 = sha256(stableJson(issuanceContract))
  const cohortSnapshotSha256 = expectedStrategyCohortSnapshot({
    scan,
    scanRaw,
    liveRanking: rankings.q1,
    shadowRanking,
    policyPins,
    issuanceContract,
  })
  return {
    policy_pins: policyPins,
    roster_rankings: {
      a3_live: rankings.q1,
      a2_shadow: shadowRanking,
    },
    issuance_contract: issuanceContract,
    issuance_contract_sha256: issuanceContractSha256,
    cohort_snapshot_sha256: cohortSnapshotSha256,
  }
}

function validateSelectionExperimentDeclaration(scan, rankings) {
  const required = prospectiveSelectionExperimentRequired(scan)
  const declaration = scan.selection_experiment
  if (!usesLegacyEp46ExclusionProjection(scan) && declaration) {
    throw new ContractError('A3 不得夾帶既有 A2-live vs A1-shadow experiment')
  }
  if (!declaration) {
    if (required) {
      throw new ContractError('prospective issuance 缺 scan.selection_experiment；不得錯過 A1/A2 freeze')
    }
    return null
  }
  if (declaration.contract_version !== SELECTION_EXPERIMENT_CONTRACT_VERSION) {
    throw new ContractError(
      `scan.selection_experiment.contract_version 必須是 ${SELECTION_EXPERIMENT_CONTRACT_VERSION}`,
    )
  }
  if (declaration.experiment_id !== SELECTION_EXPERIMENT_ID) {
    throw new ContractError(`scan.selection_experiment.experiment_id 必須是 ${SELECTION_EXPERIMENT_ID}`)
  }
  if (declaration.phase !== 'PENDING') {
    throw new ContractError('scan.selection_experiment.phase 必須是 first-pass PENDING')
  }
  if (declaration.required_for_paired_evaluation !== required) {
    throw new ContractError('scan.selection_experiment.required_for_paired_evaluation 與 prospective episode 不一致')
  }
  const liveRanking = declaration.roster_rankings?.a2_live
  const shadowRanking = declaration.roster_rankings?.a1_shadow
  if (!Array.isArray(liveRanking) || !Array.isArray(shadowRanking)) {
    throw new ContractError('scan.selection_experiment.roster_rankings 必須含 A2 live 與 A1 shadow arrays')
  }
  const normalizedLive = liveRanking.map((row, index) => stockIdOf(row, 'q1', index))
  const normalizedShadow = shadowRanking.map((row, index) => stockIdOf(row, 'q1_a1_shadow', index))
  if (new Set(normalizedShadow).size !== normalizedShadow.length) {
    throw new ContractError('scan.selection_experiment A1 shadow ranking 有重複代號')
  }
  if (stableJson(normalizedLive) !== stableJson(rankings.q1)) {
    throw new ContractError('scan.selection_experiment A2 live ranking 與 provisional q1 不一致')
  }
  if (
    normalizedShadow.length !== normalizedLive.length
    || stableJson([...normalizedShadow].sort()) !== stableJson([...normalizedLive].sort())
  ) {
    throw new ContractError('scan.selection_experiment A1/A2 必須是同一 Q1 candidate set 的兩種排序')
  }
  const issuanceContract = expectedExperimentIssuanceContract(scan)
  const issuanceContractHash = sha256(stableJson(issuanceContract))
  if (
    stableJson(declaration.issuance_contract) !== stableJson(issuanceContract)
    || declaration.issuance_contract_sha256 !== issuanceContractHash
  ) {
    throw new ContractError('scan.selection_experiment issuance contract/profile/window 不一致')
  }
  const expectedSnapshot = expectedSelectionExperimentSnapshot(
    scan,
    rankings,
    normalizedShadow,
    issuanceContract,
  )
  if (declaration.experiment_snapshot_sha256 !== expectedSnapshot) {
    throw new ContractError('scan.selection_experiment snapshot 未綁定本週 policy/A1/A2 rankings')
  }
  if (scan.selection_preflight.source_hashes.experiment_snapshot !== expectedSnapshot) {
    throw new ContractError('first-pass experiment_snapshot source hash 與 declaration 不一致')
  }
  if (
    scan.selection_preflight.source_hashes.experiment_issuance_contract
    !== issuanceContractHash
  ) {
    throw new ContractError('first-pass experiment issuance contract source hash 不一致')
  }
  return {
    ...declaration,
    roster_rankings: {
      a2_live: normalizedLive,
      a1_shadow: normalizedShadow,
    },
    issuance_contract: issuanceContract,
    issuance_contract_sha256: issuanceContractHash,
  }
}

export async function resolveSelectedPrefix(stockIds, evaluateStock, capacity = CAPACITY) {
  const resolvedPrefix = []
  const selectedStockIds = []
  let unknownStockId = null

  for (const stockId of stockIds) {
    if (selectedStockIds.length >= capacity) break
    const evaluation = await evaluateStock(stockId)
    const status = evaluation?.status
    if (!['PASS', 'HARD_BLOCK', 'UNKNOWN'].includes(status)) {
      throw new ContractError(`preflight ${stockId} 回傳非法 status：${status}`)
    }
    resolvedPrefix.push({ stock_id: stockId, status })
    if (status === 'UNKNOWN') {
      unknownStockId = stockId
      break
    }
    if (status === 'PASS') selectedStockIds.push(stockId)
  }

  return {
    capacity,
    gate: unknownStockId ? 'FAIL' : 'PASS',
    resolved_prefix: resolvedPrefix,
    selected_stock_ids: selectedStockIds,
    ...(unknownStockId ? { unknown_stock_id: unknownStockId } : {}),
  }
}

function assertHashMap(value, label) {
  const entries = Object.entries(value ?? {})
  if (!entries.length || entries.some(([, digest]) => !HEX64.test(String(digest)))) {
    throw new ContractError(`${label} 必須非空，且所有值都是 64 位小寫 SHA-256`)
  }
}

function finMindSourceKey(stockId) {
  return safeKey(`finmind:TaiwanStockPrice:${stockId}`)
}

function unknownEvaluation(stockId, error) {
  return {
    stock_id: stockId,
    status: 'UNKNOWN',
    reason_code: error instanceof DataError ? error.code : 'unexpected_error',
  }
}

function validateSourceEvidenceShape(sourceEvidence) {
  if (
    !sourceEvidence
    || sourceEvidence.contract_version !== SOURCE_EVIDENCE_CONTRACT_VERSION
    || !Array.isArray(sourceEvidence.external_keys)
    || !sourceEvidence.request_descriptors
    || !sourceEvidence.response_records
  ) {
    throw new ContractError('source_evidence schema 缺失或版本錯誤')
  }
  const keys = [...sourceEvidence.external_keys]
  if (new Set(keys).size !== keys.length || !isDeepStrictEqual(keys, [...keys].sort())) {
    throw new ContractError('source_evidence.external_keys 必須 unique/sorted')
  }
  const requestKeys = Object.keys(sourceEvidence.request_descriptors).sort()
  const responseKeys = Object.keys(sourceEvidence.response_records).sort()
  if (!isDeepStrictEqual(keys, requestKeys) || !isDeepStrictEqual(keys, responseKeys)) {
    throw new ContractError('source_evidence request/response keyset 必須 exact parity')
  }
  return keys
}

function replayPriceQuery(sourceEvidence, stockId, asOfDate, endDateExclusive) {
  const key = finMindSourceKey(stockId)
  const descriptor = sourceEvidence.request_descriptors[key]
  const record = sourceEvidence.response_records[key]
  const expectedDescriptor = {
    dataset: 'TaiwanStockPrice',
    data_id: stockId,
    start_date: oneYearBefore(asOfDate),
    end_date: endDateExclusive,
  }
  if (!isDeepStrictEqual(descriptor, expectedDescriptor)) {
    throw new ContractError(`source_evidence request descriptor 漂移：${stockId}`)
  }
  if (record?.kind === 'transport_error') {
    throw new DataError(String(record.error_code || 'network_error'), `${stockId} transport error`)
  }
  if (
    record?.kind !== 'http_response'
    || !Number.isInteger(record.http_status)
    || typeof record.ok !== 'boolean'
    || typeof record.raw_body !== 'string'
  ) {
    throw new ContractError(`source_evidence response record 不合法：${stockId}`)
  }
  if (!record.ok) throw new DataError('http_error', `${stockId} FinMind HTTP ${record.http_status}`)
  let payload
  try {
    payload = JSON.parse(record.raw_body)
  } catch {
    throw new DataError('invalid_json', `${stockId} FinMind 回應不是 JSON`)
  }
  if (!Array.isArray(payload?.data)) {
    throw new DataError('invalid_payload', `${stockId} FinMind data 缺值`)
  }
  return payload.data
}

export function replayEvaluationsFromSourceEvidence({
  sourceEvidence,
  stockIds,
  asOfDate,
  endDateExclusive,
}) {
  validateSourceEvidenceShape(sourceEvidence)
  const evaluations = {}
  let benchmarkRows
  let benchmarkError
  try {
    benchmarkRows = replayPriceQuery(sourceEvidence, '0050', asOfDate, endDateExclusive)
  } catch (error) {
    benchmarkError = error
  }
  for (const stockId of stockIds) {
    try {
      if (benchmarkError) throw benchmarkError
      const stockRows = replayPriceQuery(sourceEvidence, stockId, asOfDate, endDateExclusive)
      evaluations[stockId] = evaluatePriceHistory(stockRows, benchmarkRows, asOfDate, stockId)
    } catch (error) {
      evaluations[stockId] = unknownEvaluation(stockId, error)
    }
  }
  return evaluations
}

function resolvePrefixFromEvaluationMap(stockIds, evaluations, capacity = CAPACITY) {
  const resolvedPrefix = []
  const selectedStockIds = []
  let unknownStockId = null
  for (const stockId of stockIds) {
    if (selectedStockIds.length >= capacity) break
    const status = evaluations[stockId]?.status
    if (!['PASS', 'HARD_BLOCK', 'UNKNOWN'].includes(status)) {
      throw new ContractError(`evaluation ${stockId} status 缺失或非法`)
    }
    resolvedPrefix.push({ stock_id: stockId, status })
    if (status === 'UNKNOWN') {
      unknownStockId = stockId
      break
    }
    if (status === 'PASS') selectedStockIds.push(stockId)
  }
  return {
    capacity,
    gate: unknownStockId ? 'FAIL' : 'PASS',
    resolved_prefix: resolvedPrefix,
    selected_stock_ids: selectedStockIds,
    ...(unknownStockId ? { unknown_stock_id: unknownStockId } : {}),
  }
}

export async function buildSelectionPreflightReceipt({
  scan,
  scanRaw,
  asOfDate,
  endDateExclusive,
  evaluateStock,
  sourceHashes = {},
  requestHashes = {},
  sourceEvidence,
  firstPassSnapshotPath = null,
  strategyPolicyPins = null,
  generatedAt = new Date().toISOString(),
}) {
  const rankings = validateScanContract(scan)
  const experimentDeclaration = validateSelectionExperimentDeclaration(scan, rankings)
  const cohortDeclaration = strategyCohortDeclaration(
    scan,
    scanRaw,
    rankings,
    strategyPolicyPins,
  )
  const needsImmutableFirstPass = Boolean(experimentDeclaration) || isA3SelectionPolicy(scan)
  if (needsImmutableFirstPass && (
    typeof firstPassSnapshotPath !== 'string' ||
    !firstPassSnapshotPath ||
    basename(firstPassSnapshotPath) !== firstPassSnapshotPath
  )) {
    throw new ContractError('A2 prospective／A3 receipt 必須綁安全 first-pass snapshot basename')
  }
  validateDateContract(scan, asOfDate, endDateExclusive)
  const { selectionSlotDate, marketAsOfDate } = selectionDates(scan)
  if (typeof evaluateStock !== 'function') throw new ContractError('evaluateStock 必須是 function')

  for (const [key, digest] of Object.entries(scan.selection_preflight.source_hashes)) {
    if (Object.hasOwn(sourceHashes, key) && sourceHashes[key] !== digest) {
      throw new ContractError(`source_hashes.${key} 不得覆寫 first-pass hash`)
    }
    sourceHashes[key] = digest
  }
  const firstPassScanHash = sha256(scanRaw)
  if (
    Object.hasOwn(sourceHashes, 'first_pass_scan')
    && sourceHashes.first_pass_scan !== firstPassScanHash
  ) {
    throw new ContractError('source_hashes.first_pass_scan 與實際 scan bytes 不一致')
  }
  sourceHashes.first_pass_scan = firstPassScanHash
  if (cohortDeclaration) {
    sourceHashes.strategy_governance_freeze =
      cohortDeclaration.policy_pins.governance_freeze.sha256
    sourceHashes.strategy_shadow_policy =
      cohortDeclaration.policy_pins.shadow_policy.sha256
    sourceHashes.strategy_cohort_snapshot =
      cohortDeclaration.cohort_snapshot_sha256
    sourceHashes.strategy_cohort_issuance_contract =
      cohortDeclaration.issuance_contract_sha256
  }
  requestHashes.runner = sha256(stableJson({
    contract_version: CONTRACT_VERSION,
    selection_slot_date: selectionSlotDate,
    market_as_of_date: marketAsOfDate,
    as_of_date: asOfDate,
    end_date_exclusive: endDateExclusive,
    selection_policy_hash: scan.selection_policy_hash,
    selection_snapshot_sha256: scan.selection_snapshot_sha256,
    provisional_rankings: rankings,
    selection_experiment_snapshot_sha256:
      experimentDeclaration?.experiment_snapshot_sha256 ?? null,
    selection_experiment_roster_rankings:
      experimentDeclaration?.roster_rankings ?? null,
    ...(cohortDeclaration ? {
      strategy_cohort_snapshot_sha256:
        cohortDeclaration.cohort_snapshot_sha256,
      strategy_cohort_roster_rankings:
        cohortDeclaration.roster_rankings,
    } : {}),
    episode_contract_snapshot_sha256:
      scan.episode_contract?.snapshot_sha256 ?? null,
    market_calendar_snapshot_sha256:
      scan.market_calendar?.snapshot_sha256 ?? null,
    owner_override_exclusion: ownerOverrideExclusionSnapshot(scan),
  }))

  const evaluationCache = new Map()
  const evaluations = {}
  const cachedEvaluator = async (stockId) => {
    if (!evaluationCache.has(stockId)) {
      evaluationCache.set(stockId, Promise.resolve(evaluateStock(stockId)))
    }
    const evaluation = await evaluationCache.get(stockId)
    evaluations[stockId] = evaluation
    return evaluation
  }

  const quadrants = {}
  for (const quadrant of QUADRANTS) {
    quadrants[quadrant] = await resolveSelectedPrefix(
      rankings[quadrant],
      cachedEvaluator,
      CAPACITY,
    )
  }

  let selectionExperiment = null
  if (experimentDeclaration) {
    const a1Resolution = await resolveSelectedPrefix(
      experimentDeclaration.roster_rankings.a1_shadow,
      cachedEvaluator,
      CAPACITY,
    )
    const a2Resolution = quadrants.q1
    const unionRankedStockIds = [...new Set([
      ...experimentDeclaration.roster_rankings.a2_live,
      ...experimentDeclaration.roster_rankings.a1_shadow,
    ])]
    const unionResolvedStockIds = [...new Set([
      ...a2Resolution.resolved_prefix.map((row) => row.stock_id),
      ...a1Resolution.resolved_prefix.map((row) => row.stock_id),
    ])]
    const gateA2 = a2Resolution.gate
    const gateA1 = a1Resolution.gate
    const excluded = ownerOverrideExcludedFromValidation(scan)
    const pairedAdmissible = gateA2 === 'PASS' && gateA1 === 'PASS' && !excluded
    selectionExperiment = {
      contract_version: SELECTION_EXPERIMENT_CONTRACT_VERSION,
      experiment_id: SELECTION_EXPERIMENT_ID,
      phase: 'FROZEN',
      required_for_paired_evaluation:
        experimentDeclaration.required_for_paired_evaluation,
      experiment_snapshot_sha256:
        experimentDeclaration.experiment_snapshot_sha256,
      issuance_contract: experimentDeclaration.issuance_contract,
      issuance_contract_sha256:
        experimentDeclaration.issuance_contract_sha256,
      gate_a2: gateA2,
      gate_a1: gateA1,
      paired_admissible: pairedAdmissible,
      paired_inadmissible_reason: pairedAdmissible
        ? null
        : excluded
          ? 'owner_override_excluded'
          : gateA2 !== 'PASS'
            ? 'a2_prefix_incomplete'
            : 'a1_prefix_incomplete',
      union_ranked_stock_ids: unionRankedStockIds,
      union_resolved_stock_ids: unionResolvedStockIds,
      rosters: {
        a2_live: {
          ranked_stock_ids: experimentDeclaration.roster_rankings.a2_live,
          actual_selected_stock_ids: a2Resolution.selected_stock_ids,
          resolution: a2Resolution,
        },
        a1_shadow: {
          ranked_stock_ids: experimentDeclaration.roster_rankings.a1_shadow,
          actual_selected_stock_ids: a1Resolution.selected_stock_ids,
          resolution: a1Resolution,
        },
      },
    }
  }

  let strategyCohort = null
  if (cohortDeclaration) {
    const a3Resolution = quadrants.q1
    const a2Resolution = await resolveSelectedPrefix(
      cohortDeclaration.roster_rankings.a2_shadow,
      cachedEvaluator,
      CAPACITY,
    )
    const unionRankedStockIds = [...new Set([
      ...cohortDeclaration.roster_rankings.a3_live,
      ...cohortDeclaration.roster_rankings.a2_shadow,
    ])]
    const unionResolvedStockIds = [...new Set([
      ...a3Resolution.resolved_prefix.map((row) => row.stock_id),
      ...a2Resolution.resolved_prefix.map((row) => row.stock_id),
    ])]
    const gateA3 = a3Resolution.gate
    const gateA2 = a2Resolution.gate
    const excluded = ownerOverrideExcludedFromValidation(scan)
    const pairingDisposition = strategyCohortPairingDisposition({
      gateA3,
      gateA2,
      a3SelectedStockIds: a3Resolution.selected_stock_ids,
      a2SelectedStockIds: a2Resolution.selected_stock_ids,
      ownerOverrideExcluded: excluded,
    })
    strategyCohort = {
      contract_version: STRATEGY_COHORT_CONTRACT_VERSION,
      experiment_id: STRATEGY_COHORT_EXPERIMENT_ID,
      effective_episode: `ep${STRATEGY_COHORT_EFFECTIVE_EPISODE}`,
      phase: 'FROZEN',
      prospective_pairing_intent: true,
      policy_pins: cohortDeclaration.policy_pins,
      cohort_snapshot_sha256: cohortDeclaration.cohort_snapshot_sha256,
      issuance_contract: cohortDeclaration.issuance_contract,
      issuance_contract_sha256: cohortDeclaration.issuance_contract_sha256,
      gate_a3: gateA3,
      gate_a2: gateA2,
      ...pairingDisposition,
      union_ranked_stock_ids: unionRankedStockIds,
      union_resolved_stock_ids: unionResolvedStockIds,
      rosters: {
        a3_live: {
          ranked_stock_ids: cohortDeclaration.roster_rankings.a3_live,
          actual_selected_stock_ids: a3Resolution.selected_stock_ids,
          resolution: a3Resolution,
        },
        a2_shadow: {
          ranked_stock_ids: cohortDeclaration.roster_rankings.a2_shadow,
          actual_selected_stock_ids: a2Resolution.selected_stock_ids,
          resolution: a2Resolution,
        },
      },
    }
  }

  const capturedSourceEvidence = sourceEvidence ?? evaluateStock.sourceEvidence ?? null
  if (needsImmutableFirstPass && !capturedSourceEvidence) {
    throw new ContractError('A2 prospective／A3 receipt 缺 immutable raw source_evidence')
  }
  if (capturedSourceEvidence) {
    capturedSourceEvidence.external_keys = Object.keys(
      capturedSourceEvidence.request_descriptors ?? {},
    ).sort()
    validateSourceEvidenceShape(capturedSourceEvidence)
  }
  assertHashMap(sourceHashes, 'source_hashes')
  assertHashMap(requestHashes, 'request_hashes')
  if (selectionExperiment) {
    const sharedSourceProof = sha256(stableJson({
      scan_sha256: firstPassScanHash,
      selection_slot_date: selectionSlotDate,
      market_as_of_date: marketAsOfDate,
      end_date_exclusive: endDateExclusive,
      union_resolved_stock_ids: selectionExperiment.union_resolved_stock_ids,
      source_hashes: Object.fromEntries(Object.entries(sourceHashes).sort()),
      request_hashes: Object.fromEntries(Object.entries(requestHashes).sort()),
      source_evidence: capturedSourceEvidence,
      evaluations,
    }))
    selectionExperiment.shared_source_proof_sha256 = sharedSourceProof
    selectionExperiment.rosters.a2_live.source_proof_sha256 = sharedSourceProof
    selectionExperiment.rosters.a1_shadow.source_proof_sha256 = sharedSourceProof
  }
  if (strategyCohort) {
    const sharedSourceProof = sha256(stableJson({
      scan_sha256: firstPassScanHash,
      selection_slot_date: selectionSlotDate,
      market_as_of_date: marketAsOfDate,
      end_date_exclusive: endDateExclusive,
      union_resolved_stock_ids: strategyCohort.union_resolved_stock_ids,
      source_hashes: Object.fromEntries(Object.entries(sourceHashes).sort()),
      request_hashes: Object.fromEntries(Object.entries(requestHashes).sort()),
      source_evidence: capturedSourceEvidence,
      evaluations,
    }))
    strategyCohort.shared_source_proof_sha256 = sharedSourceProof
    strategyCohort.rosters.a3_live.source_proof_sha256 = sharedSourceProof
    strategyCohort.rosters.a2_shadow.source_proof_sha256 = sharedSourceProof
  }
  const failedQuadrants = QUADRANTS.filter((quadrant) => quadrants[quadrant].gate === 'FAIL')
  const validationExclusion = ownerOverrideExclusionSnapshot(scan)
  const receipt = {
    contract_version: CONTRACT_VERSION,
    gate: failedQuadrants.length ? 'FAIL' : 'PASS',
    generated_at: generatedAt,
    selection_slot_date: selectionSlotDate,
    market_as_of_date: marketAsOfDate,
    as_of_date: asOfDate,
    end_date_exclusive: endDateExclusive,
    lookback_start_date: oneYearBefore(asOfDate),
    scan_sha256: firstPassScanHash,
    first_pass_snapshot_path: firstPassSnapshotPath,
    source_hashes: Object.fromEntries(Object.entries(sourceHashes).sort()),
    request_hashes: Object.fromEntries(Object.entries(requestHashes).sort()),
    ...(capturedSourceEvidence ? { source_evidence: capturedSourceEvidence } : {}),
    quadrants,
    evaluations,
    failed_quadrants: failedQuadrants,
    owner_override_exclusion: validationExclusion,
    ...(usesLegacyEp46ExclusionProjection(scan)
      ? { ep46_excluded_from_validation: validationExclusion.excluded }
      : {}),
    ...(selectionExperiment ? { selection_experiment: selectionExperiment } : {}),
    ...(strategyCohort ? { strategy_cohort: strategyCohort } : {}),
  }
  if (needsImmutableFirstPass) {
    verifySelectionPreflightReceipt({ scan, scanRaw, receipt, strategyPolicyPins })
  }
  return receipt
}

function contractEqual(actual, expected, label) {
  if (!isDeepStrictEqual(actual, expected)) {
    throw new ContractError(`${label} 不是由 immutable source/evaluations 重算所得`)
  }
}

export function verifySelectionPreflightReceipt({
  scan,
  scanRaw,
  receipt,
  strategyPolicyPins = null,
}) {
  const rankings = validateScanContract(scan)
  let rawScan
  try {
    rawScan = JSON.parse(scanRaw)
  } catch {
    throw new ContractError('first-pass scan raw bytes 不是合法 JSON')
  }
  contractEqual(rawScan, scan, 'first-pass scan object')
  if (receipt?.contract_version !== CONTRACT_VERSION) {
    throw new ContractError(`receipt.contract_version 必須是 ${CONTRACT_VERSION}`)
  }
  const { selectionSlotDate, marketAsOfDate } = selectionDates(scan)
  const endDateExclusive = addCalendarDays(marketAsOfDate, 1)
  validateDateContract(scan, receipt.as_of_date, receipt.end_date_exclusive)
  if (
    receipt.selection_slot_date !== selectionSlotDate
    || receipt.market_as_of_date !== marketAsOfDate
    || receipt.as_of_date !== marketAsOfDate
    || receipt.end_date_exclusive !== endDateExclusive
  ) {
    throw new ContractError('receipt selection slot/market as-of/date contract 漂移')
  }
  const scanHash = sha256(scanRaw)
  if (
    receipt.scan_sha256 !== scanHash
    || receipt.source_hashes?.first_pass_scan !== scanHash
  ) {
    throw new ContractError('receipt.scan_sha256/first_pass_scan 未綁定 first-pass raw bytes')
  }

  const experimentRequired = prospectiveSelectionExperimentRequired(scan)
  const needsImmutableFirstPass = experimentRequired || isA3SelectionPolicy(scan)
  if (needsImmutableFirstPass) {
    if (
      typeof receipt.first_pass_snapshot_path !== 'string'
      || !receipt.first_pass_snapshot_path
      || basename(receipt.first_pass_snapshot_path) !== receipt.first_pass_snapshot_path
    ) {
      throw new ContractError('A2 prospective／A3 receipt first_pass_snapshot_path 必須是安全 basename')
    }
  }
  const sourceEvidence = receipt.source_evidence
  const externalKeys = validateSourceEvidenceShape(sourceEvidence)
  const expectedExternalSourceHashes = Object.fromEntries(externalKeys.map((key) => [
    key,
    canonicalSha256(sourceEvidence.response_records[key]),
  ]))
  const expectedExternalRequestHashes = Object.fromEntries(externalKeys.map((key) => [
    key,
    canonicalSha256(sourceEvidence.request_descriptors[key]),
  ]))
  const expectedSourceHashes = {
    ...scan.selection_preflight.source_hashes,
    first_pass_scan: scanHash,
    ...expectedExternalSourceHashes,
  }
  const experimentDeclaration = validateSelectionExperimentDeclaration(scan, rankings)
  const canonicalStrategyPins = strategyCohortRequired(scan)
    ? validateStrategyPolicyPins(scan, strategyPolicyPins)
    : null
  if (canonicalStrategyPins) {
    contractEqual(
      receipt.strategy_cohort?.policy_pins,
      canonicalStrategyPins,
      'strategy cohort canonical policy pins',
    )
  }
  const cohortDeclaration = strategyCohortDeclaration(
    scan,
    scanRaw,
    rankings,
    canonicalStrategyPins,
  )
  if (cohortDeclaration) {
    Object.assign(expectedSourceHashes, {
      strategy_governance_freeze:
        cohortDeclaration.policy_pins.governance_freeze.sha256,
      strategy_shadow_policy:
        cohortDeclaration.policy_pins.shadow_policy.sha256,
      strategy_cohort_snapshot:
        cohortDeclaration.cohort_snapshot_sha256,
      strategy_cohort_issuance_contract:
        cohortDeclaration.issuance_contract_sha256,
    })
  }
  const expectedRunnerHash = canonicalSha256({
    contract_version: CONTRACT_VERSION,
    selection_slot_date: selectionSlotDate,
    market_as_of_date: marketAsOfDate,
    as_of_date: marketAsOfDate,
    end_date_exclusive: endDateExclusive,
    selection_policy_hash: scan.selection_policy_hash,
    selection_snapshot_sha256: scan.selection_snapshot_sha256,
    provisional_rankings: rankings,
    selection_experiment_snapshot_sha256:
      experimentDeclaration?.experiment_snapshot_sha256 ?? null,
    selection_experiment_roster_rankings:
      experimentDeclaration?.roster_rankings ?? null,
    ...(cohortDeclaration ? {
      strategy_cohort_snapshot_sha256:
        cohortDeclaration.cohort_snapshot_sha256,
      strategy_cohort_roster_rankings:
        cohortDeclaration.roster_rankings,
    } : {}),
    episode_contract_snapshot_sha256:
      scan.episode_contract?.snapshot_sha256 ?? null,
    market_calendar_snapshot_sha256:
      scan.market_calendar?.snapshot_sha256 ?? null,
    owner_override_exclusion: ownerOverrideExclusionSnapshot(scan),
  })
  const expectedRequestHashes = {
    runner: expectedRunnerHash,
    ...expectedExternalRequestHashes,
  }
  contractEqual(receipt.source_hashes, Object.fromEntries(
    Object.entries(expectedSourceHashes).sort(),
  ), 'receipt.source_hashes exact keyset/hash')
  contractEqual(receipt.request_hashes, Object.fromEntries(
    Object.entries(expectedRequestHashes).sort(),
  ), 'receipt.request_hashes exact keyset/hash')

  const stockIdsFromEvidence = externalKeys
    .map((key) => sourceEvidence.request_descriptors[key]?.data_id)
    .filter((stockId) => stockId !== '0050')
  if (
    new Set(stockIdsFromEvidence).size !== stockIdsFromEvidence.length
    || !externalKeys.some((key) => sourceEvidence.request_descriptors[key]?.data_id === '0050')
  ) {
    throw new ContractError('source_evidence 必須恰有一份 0050 與每檔一份 price request')
  }
  const recomputedEvaluations = replayEvaluationsFromSourceEvidence({
    sourceEvidence,
    stockIds: stockIdsFromEvidence,
    asOfDate: marketAsOfDate,
    endDateExclusive,
  })
  const quadrants = Object.fromEntries(QUADRANTS.map((quadrant) => [
    quadrant,
    resolvePrefixFromEvaluationMap(rankings[quadrant], recomputedEvaluations),
  ]))
  let a1Resolution = null
  if (experimentDeclaration) {
    a1Resolution = resolvePrefixFromEvaluationMap(
      experimentDeclaration.roster_rankings.a1_shadow,
      recomputedEvaluations,
    )
  }
  let a2ShadowResolution = null
  if (cohortDeclaration) {
    a2ShadowResolution = resolvePrefixFromEvaluationMap(
      cohortDeclaration.roster_rankings.a2_shadow,
      recomputedEvaluations,
    )
  }
  const neededStockIds = [...new Set([
    ...QUADRANTS.flatMap((quadrant) => (
      quadrants[quadrant].resolved_prefix.map((row) => row.stock_id)
    )),
    ...(a1Resolution?.resolved_prefix ?? []).map((row) => row.stock_id),
    ...(a2ShadowResolution?.resolved_prefix ?? []).map((row) => row.stock_id),
  ])].sort()
  if (!isDeepStrictEqual([...stockIdsFromEvidence].sort(), neededStockIds)) {
    throw new ContractError('source_evidence/evaluations 不是 exact selected-prefix union keyset')
  }
  const exactEvaluations = Object.fromEntries(
    neededStockIds.map((stockId) => [stockId, recomputedEvaluations[stockId]]),
  )
  contractEqual(receipt.evaluations, exactEvaluations, 'receipt.evaluations')
  contractEqual(receipt.quadrants, quadrants, 'receipt.quadrants')
  const failedQuadrants = QUADRANTS.filter((quadrant) => quadrants[quadrant].gate === 'FAIL')
  contractEqual(receipt.failed_quadrants, failedQuadrants, 'receipt.failed_quadrants')
  if (receipt.gate !== (failedQuadrants.length ? 'FAIL' : 'PASS')) {
    throw new ContractError('receipt.gate 與重算 quadrants 不一致')
  }
  const validationExclusion = ownerOverrideExclusionSnapshot(scan)
  contractEqual(receipt.owner_override_exclusion, validationExclusion, 'owner override exclusion')
  if (usesLegacyEp46ExclusionProjection(scan)) {
    if (receipt.ep46_excluded_from_validation !== validationExclusion.excluded) {
      throw new ContractError('legacy EP46 exclusion projection 不一致')
    }
  } else if (Object.hasOwn(receipt, 'ep46_excluded_from_validation')) {
    throw new ContractError('A3 receipt 不得夾帶 legacy EP46 exclusion projection')
  }

  if (experimentDeclaration) {
    const a2Resolution = quadrants.q1
    const unionRankedStockIds = [...new Set([
      ...experimentDeclaration.roster_rankings.a2_live,
      ...experimentDeclaration.roster_rankings.a1_shadow,
    ])]
    const unionResolvedStockIds = [...new Set([
      ...a2Resolution.resolved_prefix.map((row) => row.stock_id),
      ...a1Resolution.resolved_prefix.map((row) => row.stock_id),
    ])]
    const gateA2 = a2Resolution.gate
    const gateA1 = a1Resolution.gate
    const pairedAdmissible = gateA2 === 'PASS' && gateA1 === 'PASS'
      && !validationExclusion.excluded
    const proof = canonicalSha256({
      scan_sha256: scanHash,
      selection_slot_date: selectionSlotDate,
      market_as_of_date: marketAsOfDate,
      end_date_exclusive: endDateExclusive,
      union_resolved_stock_ids: unionResolvedStockIds,
      source_hashes: receipt.source_hashes,
      request_hashes: receipt.request_hashes,
      source_evidence: sourceEvidence,
      evaluations: exactEvaluations,
    })
    const expectedExperiment = {
      contract_version: SELECTION_EXPERIMENT_CONTRACT_VERSION,
      experiment_id: SELECTION_EXPERIMENT_ID,
      phase: 'FROZEN',
      required_for_paired_evaluation:
        experimentDeclaration.required_for_paired_evaluation,
      experiment_snapshot_sha256:
        experimentDeclaration.experiment_snapshot_sha256,
      issuance_contract: experimentDeclaration.issuance_contract,
      issuance_contract_sha256:
        experimentDeclaration.issuance_contract_sha256,
      gate_a2: gateA2,
      gate_a1: gateA1,
      paired_admissible: pairedAdmissible,
      paired_inadmissible_reason: pairedAdmissible
        ? null
        : validationExclusion.excluded
          ? 'owner_override_excluded'
          : gateA2 !== 'PASS'
            ? 'a2_prefix_incomplete'
            : 'a1_prefix_incomplete',
      union_ranked_stock_ids: unionRankedStockIds,
      union_resolved_stock_ids: unionResolvedStockIds,
      rosters: {
        a2_live: {
          ranked_stock_ids: experimentDeclaration.roster_rankings.a2_live,
          actual_selected_stock_ids: a2Resolution.selected_stock_ids,
          resolution: a2Resolution,
          source_proof_sha256: proof,
        },
        a1_shadow: {
          ranked_stock_ids: experimentDeclaration.roster_rankings.a1_shadow,
          actual_selected_stock_ids: a1Resolution.selected_stock_ids,
          resolution: a1Resolution,
          source_proof_sha256: proof,
        },
      },
      shared_source_proof_sha256: proof,
    }
    contractEqual(receipt.selection_experiment, expectedExperiment, 'selection_experiment')
  } else if (receipt.selection_experiment) {
    throw new ContractError('非 experiment issuance 不得夾帶 selection_experiment')
  }
  if (cohortDeclaration) {
    const a3Resolution = quadrants.q1
    const unionRankedStockIds = [...new Set([
      ...cohortDeclaration.roster_rankings.a3_live,
      ...cohortDeclaration.roster_rankings.a2_shadow,
    ])]
    const unionResolvedStockIds = [...new Set([
      ...a3Resolution.resolved_prefix.map((row) => row.stock_id),
      ...a2ShadowResolution.resolved_prefix.map((row) => row.stock_id),
    ])]
    const gateA3 = a3Resolution.gate
    const gateA2 = a2ShadowResolution.gate
    const pairingDisposition = strategyCohortPairingDisposition({
      gateA3,
      gateA2,
      a3SelectedStockIds: a3Resolution.selected_stock_ids,
      a2SelectedStockIds: a2ShadowResolution.selected_stock_ids,
      ownerOverrideExcluded: validationExclusion.excluded,
    })
    const proof = canonicalSha256({
      scan_sha256: scanHash,
      selection_slot_date: selectionSlotDate,
      market_as_of_date: marketAsOfDate,
      end_date_exclusive: endDateExclusive,
      union_resolved_stock_ids: unionResolvedStockIds,
      source_hashes: receipt.source_hashes,
      request_hashes: receipt.request_hashes,
      source_evidence: sourceEvidence,
      evaluations: exactEvaluations,
    })
    const expectedCohort = {
      contract_version: STRATEGY_COHORT_CONTRACT_VERSION,
      experiment_id: STRATEGY_COHORT_EXPERIMENT_ID,
      effective_episode: `ep${STRATEGY_COHORT_EFFECTIVE_EPISODE}`,
      phase: 'FROZEN',
      prospective_pairing_intent: true,
      policy_pins: cohortDeclaration.policy_pins,
      cohort_snapshot_sha256: cohortDeclaration.cohort_snapshot_sha256,
      issuance_contract: cohortDeclaration.issuance_contract,
      issuance_contract_sha256: cohortDeclaration.issuance_contract_sha256,
      gate_a3: gateA3,
      gate_a2: gateA2,
      ...pairingDisposition,
      union_ranked_stock_ids: unionRankedStockIds,
      union_resolved_stock_ids: unionResolvedStockIds,
      rosters: {
        a3_live: {
          ranked_stock_ids: cohortDeclaration.roster_rankings.a3_live,
          actual_selected_stock_ids: a3Resolution.selected_stock_ids,
          resolution: a3Resolution,
          source_proof_sha256: proof,
        },
        a2_shadow: {
          ranked_stock_ids: cohortDeclaration.roster_rankings.a2_shadow,
          actual_selected_stock_ids: a2ShadowResolution.selected_stock_ids,
          resolution: a2ShadowResolution,
          source_proof_sha256: proof,
        },
      },
      shared_source_proof_sha256: proof,
    }
    contractEqual(receipt.strategy_cohort, expectedCohort, 'strategy_cohort')
  } else if (receipt.strategy_cohort) {
    throw new ContractError(`strategy_cohort 只能從 ep${STRATEGY_COHORT_EFFECTIVE_EPISODE} A3 Friday 發行`)
  }
  return true
}

function episodeNumber(value) {
  if (Number.isInteger(value) && value > 0) return value
  const match = String(value ?? '').match(/^(?:ep)?([1-9]\d*)$/i)
  return match ? Number(match[1]) : null
}

function ownerOverrideExcludedFromValidation(scan) {
  const adoption = scan.selection_policy?.adoption
  return (
    episodeNumber(scan?.metadata?.episode) === episodeNumber(adoption?.owner_override_episode)
    && adoption?.owner_override_counts_toward_validation === false
  )
}

function ownerOverrideExclusionSnapshot(scan) {
  const adoption = scan.selection_policy?.adoption
  const episode = episodeNumber(scan?.metadata?.episode)
  const ownerOverrideEpisode = episodeNumber(adoption?.owner_override_episode)
  if (episode === null || ownerOverrideEpisode === null) {
    throw new ContractError('selection policy owner override contract 缺 episode')
  }
  return {
    episode: `EP${episode}`,
    owner_override_episode: `EP${ownerOverrideEpisode}`,
    owner_override_counts_toward_validation:
      adoption?.owner_override_counts_toward_validation === true,
    excluded: ownerOverrideExcludedFromValidation(scan),
  }
}

function numericClose(row) {
  const value = Number(row?.close)
  return Number.isFinite(value) && value > 0 ? value : null
}

function normalizedPriceRows(rows, asOfDate, stockId) {
  if (!Array.isArray(rows) || !rows.length) {
    throw new DataError('no_price', `${stockId} 查無股價資料`)
  }
  const byDate = new Map()
  for (const row of rows) {
    const date = typeof row?.date === 'string' ? row.date.slice(0, 10) : ''
    const close = numericClose(row)
    if (!ISO_DATE.test(date) || close === null) continue
    if (date > asOfDate) {
      throw new DataError('future_observation', `${stockId} 回傳 selection as-of 之後資料`)
    }
    byDate.set(date, { date, close, name: String(row.stock_name ?? '') })
  }
  const normalized = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date))
  if (!normalized.length || normalized.at(-1).date !== asOfDate) {
    throw new DataError('as_of_not_covered', `${stockId} 最後觀察日不是 ${asOfDate}`)
  }
  return normalized
}

function returnMap(rows) {
  const result = new Map()
  for (let index = 1; index < rows.length; index += 1) {
    result.set(rows[index].date, rows[index].close / rows[index - 1].close - 1)
  }
  return result
}

function mean(values) {
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

function populationVariance(values) {
  const average = mean(values)
  return values.reduce((sum, value) => sum + (value - average) ** 2, 0) / values.length
}

function round(value, digits) {
  const scale = 10 ** digits
  return Math.round((value + Number.EPSILON) * scale) / scale
}

export function evaluatePriceHistory(stockRows, benchmarkRows, asOfDate, stockId) {
  const stock = normalizedPriceRows(stockRows, asOfDate, stockId)
  const benchmark = normalizedPriceRows(benchmarkRows, asOfDate, '0050')
  const stockReturns = returnMap(stock)
  const benchmarkReturns = returnMap(benchmark)
  const commonDates = [...stockReturns.keys()].filter((date) => benchmarkReturns.has(date)).sort()
  if (stockReturns.size < 30 || commonDates.length < 30) {
    throw new DataError('sample_below_30', `${stockId} 有效報酬樣本少於 30`)
  }

  const stockSeries = commonDates.map((date) => stockReturns.get(date))
  const benchmarkSeries = commonDates.map((date) => benchmarkReturns.get(date))
  const stockMean = mean(stockSeries)
  const benchmarkMean = mean(benchmarkSeries)
  const covariance = stockSeries.reduce(
    (sum, value, index) => sum + (value - stockMean) * (benchmarkSeries[index] - benchmarkMean),
    0,
  ) / commonDates.length
  const benchmarkVariance = populationVariance(benchmarkSeries)
  const beta = benchmarkVariance ? covariance / benchmarkVariance : 0
  const annualizedVolatilityPct = Math.sqrt(populationVariance([...stockReturns.values()])) * Math.sqrt(252) * 100
  const yearReturnPct = (stock.at(-1).close / stock[0].close - 1) * 100
  const status = annualizedVolatilityPct < VOLATILITY_HARD_FLOOR_PCT ? 'HARD_BLOCK' : 'PASS'

  return {
    stock_id: stockId,
    name: stock.at(-1).name,
    status,
    reason_code: status === 'HARD_BLOCK' ? 'annualized_volatility_below_20pct' : 'hard_gate_pass',
    metrics: {
      annualized_volatility_pct: round(annualizedVolatilityPct, 1),
      volatility_hard_floor_pct: VOLATILITY_HARD_FLOOR_PCT,
      beta: round(beta, 3),
      low_beta_review: beta < LOW_BETA_REVIEW_FLOOR && annualizedVolatilityPct >= VOLATILITY_HARD_FLOOR_PCT,
      one_year_return_pct: round(yearReturnPct, 1),
      close: stock.at(-1).close,
      observation_count: stockReturns.size,
      beta_common_observation_count: commonDates.length,
      last_observation_date: stock.at(-1).date,
    },
  }
}

function safeKey(value) {
  return value.replace(/[^A-Za-z0-9_.:-]/g, '_')
}

export function createFinMindEvaluator({
  token,
  asOfDate,
  endDateExclusive,
  sourceHashes,
  requestHashes,
  fetchImpl = globalThis.fetch,
  sourceEvidence = {
    contract_version: SOURCE_EVIDENCE_CONTRACT_VERSION,
    external_keys: [],
    request_descriptors: {},
    response_records: {},
  },
}) {
  if (!token) throw new ContractError('找不到 FINMIND token')
  if (typeof fetchImpl !== 'function') throw new ContractError('環境沒有 fetch')
  const startDate = oneYearBefore(asOfDate)

  async function queryPrice(stockId) {
    const descriptor = {
      dataset: 'TaiwanStockPrice',
      data_id: stockId,
      start_date: startDate,
      end_date: endDateExclusive,
    }
    const key = safeKey(`finmind:${descriptor.dataset}:${stockId}`)
    sourceEvidence.request_descriptors[key] = descriptor
    requestHashes[key] = sha256(stableJson(descriptor))
    const params = new URLSearchParams({ ...descriptor, token })
    let response
    try {
      response = await fetchImpl(`https://api.finmindtrade.com/api/v4/data?${params}`, {
        signal: AbortSignal.timeout(60_000),
      })
    } catch {
      const record = { kind: 'transport_error', error_code: 'network_error' }
      sourceEvidence.response_records[key] = record
      sourceHashes[key] = canonicalSha256(record)
      throw new DataError('network_error', `${stockId} FinMind 連線失敗`)
    }
    const raw = await response.text()
    const record = {
      kind: 'http_response',
      http_status: response.status,
      ok: response.ok,
      raw_body: raw,
    }
    sourceEvidence.response_records[key] = record
    sourceHashes[key] = canonicalSha256(record)
    if (!response.ok) throw new DataError('http_error', `${stockId} FinMind HTTP ${response.status}`)
    let payload
    try {
      payload = JSON.parse(raw)
    } catch {
      throw new DataError('invalid_json', `${stockId} FinMind 回應不是 JSON`)
    }
    if (!Array.isArray(payload?.data)) {
      throw new DataError('invalid_payload', `${stockId} FinMind data 缺值`)
    }
    return payload.data
  }

  let benchmarkPromise
  const evaluator = async (stockId) => {
    try {
      benchmarkPromise ??= queryPrice('0050')
      const [benchmarkResult, stockResult] = await Promise.allSettled([
        benchmarkPromise,
        queryPrice(stockId),
      ])
      if (benchmarkResult.status === 'rejected') throw benchmarkResult.reason
      if (stockResult.status === 'rejected') throw stockResult.reason
      const benchmarkRows = benchmarkResult.value
      const stockRows = stockResult.value
      return evaluatePriceHistory(stockRows, benchmarkRows, asOfDate, stockId)
    } catch (error) {
      return unknownEvaluation(stockId, error)
    }
  }
  evaluator.sourceEvidence = sourceEvidence
  return evaluator
}

function parseArgs(argv) {
  const values = {}
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index]
    if (![
      '--scan', '--output', '--as-of', '--end-date-exclusive',
      '--selection-slot-date', '--verify-receipt',
    ].includes(flag)) {
      throw new ContractError(`未知參數：${flag}`)
    }
    const value = argv[index + 1]
    if (!value || value.startsWith('--')) throw new ContractError(`${flag} 缺值`)
    if (values[flag]) throw new ContractError(`${flag} 重複`)
    values[flag] = value
    index += 1
  }
  if (!values['--scan']) throw new ContractError('--scan 必填')
  if (values['--verify-receipt']) {
    if (values['--output'] || values['--selection-slot-date'] || values['--as-of']) {
      throw new ContractError('--verify-receipt 不得和 build mode flags 混用')
    }
    return {
      scanPath: resolve(values['--scan']),
      verifyReceiptPath: resolve(values['--verify-receipt']),
    }
  }
  if (!values['--output']) throw new ContractError('--output 必填')
  const legacyDates = values['--as-of'] || values['--end-date-exclusive']
  if (legacyDates && (!values['--as-of'] || !values['--end-date-exclusive'])) {
    throw new ContractError('--as-of 與 --end-date-exclusive 必須一起提供')
  }
  if (!values['--selection-slot-date'] && !legacyDates) {
    throw new ContractError('--selection-slot-date 必填')
  }
  return {
    scanPath: resolve(values['--scan']),
    outputPath: resolve(values['--output']),
    selectionSlotDate: values['--selection-slot-date'] ?? null,
    asOfDate: values['--as-of'] ?? null,
    endDateExclusive: values['--end-date-exclusive'] ?? null,
  }
}

async function loadFinMindToken() {
  const direct = Object.entries(process.env).find(([key, value]) => key.toUpperCase().includes('FINMIND') && value)
  if (direct) return direct[1]
  const scriptDir = dirname(fileURLToPath(import.meta.url))
  const envPath = resolve(scriptDir, '../../../..', '.env.local')
  let text
  try {
    text = await readFile(envPath, 'utf8')
  } catch {
    throw new ContractError('找不到 FINMIND token；環境變數與 .env.local 都沒有')
  }
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^\s*([^#=]*FINMIND[^=]*)=(.*)$/i)
    if (!match) continue
    const value = match[2].trim().replace(/^(['"])(.*)\1$/, '$2')
    if (value) return value
  }
  throw new ContractError('找不到 FINMIND token；環境變數與 .env.local 都沒有')
}

export async function loadStrategyPolicyPins(scan, scanPath) {
  if (!strategyCohortRequired(scan)) return null
  const podcastDir = dirname(dirname(resolve(scanPath)))
  const freezeRel = 'data/strategy-evaluation/q1-live-strategy-freeze.json'
  const freezePath = resolve(podcastDir, freezeRel)
  let freezeRaw
  let freeze
  try {
    freezeRaw = await readFile(freezePath, 'utf8')
    freeze = JSON.parse(freezeRaw)
  } catch (error) {
    throw new ContractError(`strategy cohort governance freeze 無法讀取：${error.message}`)
  }
  if (
    freeze?.schema_version !== 'q1-strategy-governance-freeze/v1'
    || freeze?.live_policy?.version !== A3_SELECTION_POLICY_VERSION
    || freeze?.shadow_policy?.version !== A2_SELECTION_POLICY_VERSION
  ) throw new ContractError('strategy cohort governance freeze 未宣告 A3 live/A2 shadow')
  const pins = strategyPolicyPinsFromFreeze(freeze, freezeRel)
  for (const key of ['live_policy', 'shadow_policy']) {
    const pin = policyPin(pins[key], `strategy cohort ${key}`)
    const policyPath = resolve(podcastDir, pin.path)
    const policyRaw = await readFile(policyPath, 'utf8').catch((error) => {
      throw new ContractError(`strategy cohort ${key} 無法讀取：${error.message}`)
    })
    let policy
    try { policy = JSON.parse(policyRaw) } catch (error) {
      throw new ContractError(`strategy cohort ${key} 不是合法 JSON：${error.message}`)
    }
    if (sha256(policyRaw) !== pin.sha256 || policy.policy_version !== pin.version) {
      throw new ContractError(`strategy cohort ${key} bytes/version 與 governance freeze 不一致`)
    }
  }
  return validateStrategyPolicyPins(scan, pins)
}

function pathIsContained(root, candidate) {
  const rel = relative(root, candidate)
  return rel === '' || (!isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${sep}`))
}

async function canonicalPathInsideRoot(candidate, root, label, { mayNotExist = false } = {}) {
  let actual
  try {
    actual = await realpath(candidate)
  } catch (error) {
    if (!mayNotExist || error?.code !== 'ENOENT') throw error
    const parent = await realpath(dirname(candidate))
    actual = resolve(parent, basename(candidate))
  }
  if (!pathIsContained(root, actual)) {
    throw new ContractError(`${label} realpath 逃出 episode canonical raw root`)
  }
  return actual
}

async function validateCliPathContainment(args) {
  const anchorPath = args.verifyReceiptPath ?? args.outputPath
  const episodeRoot = await realpath(dirname(anchorPath))
  const anchor = await canonicalPathInsideRoot(
    anchorPath,
    episodeRoot,
    args.verifyReceiptPath ? '--verify-receipt' : '--output',
    { mayNotExist: !args.verifyReceiptPath },
  )
  const scan = await canonicalPathInsideRoot(args.scanPath, episodeRoot, '--scan')
  if (dirname(anchor) !== episodeRoot || dirname(scan) !== episodeRoot) {
    throw new ContractError('scan／receipt 必須同在 episode canonical raw root')
  }
  return episodeRoot
}

async function atomicWriteJson(path, payload) {
  const temporary = `${path}.tmp-${process.pid}`
  await writeFile(
    temporary,
    `${JSON.stringify(payload, null, 2)}\n`,
    { encoding: 'utf8', flag: 'wx' },
  )
  await rename(temporary, path)
}

async function freezeFirstPassSnapshot(path, raw, episodeRoot) {
  await canonicalPathInsideRoot(
    path,
    episodeRoot,
    'first-pass snapshot',
    { mayNotExist: true },
  )
  try {
    const existing = await readFile(path, 'utf8')
    if (existing !== raw) {
      throw new ContractError(`first-pass snapshot 已存在且 bytes 不同：${path}`)
    }
    return
  } catch (error) {
    if (error instanceof ContractError) throw error
    if (error?.code !== 'ENOENT') throw error
  }
  const temporary = `${path}.tmp-${process.pid}`
  await writeFile(temporary, raw, { encoding: 'utf8', flag: 'wx' })
  await rename(temporary, path)
}

export async function runCli(argv = process.argv.slice(2)) {
  const args = parseArgs(argv)
  const episodeRoot = await validateCliPathContainment(args)
  const scanRaw = await readFile(args.scanPath, 'utf8')
  let scan
  try {
    scan = JSON.parse(scanRaw)
  } catch {
    throw new ContractError(`scan 不是合法 JSON：${args.scanPath}`)
  }
  if (args.verifyReceiptPath) {
    const receipt = JSON.parse(await readFile(args.verifyReceiptPath, 'utf8'))
    const strategyPolicyPins = await loadStrategyPolicyPins(scan, args.scanPath)
    if (strategyPolicyPins) {
      contractEqual(
        receipt.strategy_cohort?.policy_pins,
        strategyPolicyPins,
        'strategy cohort canonical policy pins',
      )
    }
    verifySelectionPreflightReceipt({ scan, scanRaw, receipt, strategyPolicyPins })
    console.log(`PASS ${CONTRACT_VERSION} verified → ${args.verifyReceiptPath}`)
    return 0
  }
  const rankings = validateScanContract(scan)
  const dates = selectionDates(scan)
  if (args.selectionSlotDate && args.selectionSlotDate !== dates.selectionSlotDate) {
    throw new ContractError(
      `--selection-slot-date ${args.selectionSlotDate} != metadata.selection_slot_date ${dates.selectionSlotDate}`,
    )
  }
  const asOfDate = args.asOfDate ?? dates.marketAsOfDate
  const endDateExclusive = args.endDateExclusive ?? addCalendarDays(asOfDate, 1)
  validateDateContract(scan, asOfDate, endDateExclusive)

  const declaredReceiptPath = scan.selection_preflight?.receipt_path
  if (declaredReceiptPath) {
    const absoluteDeclared = resolve(dirname(args.scanPath), declaredReceiptPath)
    if (absoluteDeclared !== args.outputPath) {
      throw new ContractError(`--output 與 scan.selection_preflight.receipt_path 不一致`)
    }
  }
  if (!QUADRANTS.some((quadrant) => rankings[quadrant].length)) {
    throw new ContractError('四格 provisional_rankings 全空；無法建立有外部來源的 preflight receipt')
  }

  const sourceHashes = {}
  const requestHashes = {}
  const sourceEvidence = {
    contract_version: SOURCE_EVIDENCE_CONTRACT_VERSION,
    external_keys: [],
    request_descriptors: {},
    response_records: {},
  }
  const token = await loadFinMindToken()
  const evaluateStock = createFinMindEvaluator({
    token,
    asOfDate,
    endDateExclusive,
    sourceHashes,
    requestHashes,
    sourceEvidence,
  })
  const firstPassSnapshotPath = resolve(dirname(args.outputPath), 'selection-first-pass.json')
  await canonicalPathInsideRoot(
    firstPassSnapshotPath,
    episodeRoot,
    'first-pass snapshot',
    { mayNotExist: true },
  )
  const receipt = await buildSelectionPreflightReceipt({
    scan,
    scanRaw,
    asOfDate,
    endDateExclusive,
    evaluateStock,
    sourceHashes,
    requestHashes,
    sourceEvidence,
    firstPassSnapshotPath: basename(firstPassSnapshotPath),
    strategyPolicyPins: await loadStrategyPolicyPins(scan, args.scanPath),
  })
  if (receipt.gate === 'PASS') {
    await freezeFirstPassSnapshot(firstPassSnapshotPath, scanRaw, episodeRoot)
  }
  await atomicWriteJson(args.outputPath, receipt)
  console.log(`${receipt.gate} ${CONTRACT_VERSION} → ${args.outputPath}`)
  return receipt.gate === 'PASS' ? 0 : 1
}

const isMain = process.argv[1]
  && import.meta.url === pathToFileURL(resolve(process.argv[1])).href

if (isMain) {
  runCli().then(
    (exitCode) => { process.exitCode = exitCode },
    (error) => {
      const prefix = error instanceof ContractError ? 'CONTRACT_ERROR' : 'ERROR'
      console.error(`${prefix}: ${error.message}`)
      process.exitCode = 2
    },
  )
}
