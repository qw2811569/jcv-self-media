import { createHash } from 'node:crypto'
import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, isAbsolute, relative, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { gunzipSync } from 'node:zlib'

import {
  EXPERIMENT_ID,
  INDEX_VERSION,
  OUTCOME_VERSION,
  COVERAGE_DEADLINE_DAYS_AFTER_WINDOW,
  COVERAGE_MAX_ATTEMPTS,
  EvaluationContractError,
  adaptUnionReceipt,
  appendEvaluationRow,
  buildReport,
  deriveUnionReturnSource,
  expectedCoverageFailureTerminal,
  loadAuthority,
  readLedger,
  rebuildRowsFromAuthority,
  sha256Object,
  sha256Text,
  stableJson,
  validateCoverageFailureRecord,
  validateReport,
  verifyLedgerAgainstAuthority,
} from './strategy-evaluation.mjs'
import { fetchOfficial } from './market-fetch.mjs'
import { loadEpisodeContract } from './episode-contract.mjs'
import {
  canonicalSha256,
  STRATEGY_COHORT_CONTRACT_VERSION,
  STRATEGY_COHORT_EFFECTIVE_EPISODE,
  STRATEGY_COHORT_EXPERIMENT_ID,
  strategyGovernanceAuthoritySha256,
  strategyPolicyPinsFromFreeze,
  verifySelectionPreflightReceipt,
} from '../preflight-new-call.mjs'

export const CACHE_VERSION = 'strategy-canonical-issuance-cache-v1'
export const DISCOVERY_VERSION = 'canonical-selection-finalization-discovery-v1'
export const FAILURE_VERSION = 'strategy-outcome-coverage-failure-v1'
export const MARKET_SOURCE_VERSION = 'strategy-union-return-source-v2'
export const MAX_COLLECTION_ATTEMPTS = COVERAGE_MAX_ATTEMPTS
export const DEADLINE_DAYS_AFTER_WINDOW = COVERAGE_DEADLINE_DAYS_AFTER_WINDOW
export const FAILURE_REASONS = Object.freeze([
  'SOURCE_FETCH_FAILED',
  'BASELINE_MISSING',
  'WINDOW_END_MISSING',
  'STOCK_COVERAGE_INCOMPLETE',
  'BENCHMARK_COVERAGE_INCOMPLETE',
  'CORPORATE_ACTION_UNVERIFIED',
])

export class EvaluationRetryPendingError extends EvaluationContractError {}

const HEX64 = /^[0-9a-f]{64}$/
const EPISODE = /^ep([1-9]\d*)$/
const A2_SELECTION_POLICY_VERSION = 'a2-provisional-r1-2026-08-15'
const A3_SELECTION_POLICY_VERSION = 'a3-sector-first-r1-2026-08-23'
const STRATEGY_GOVERNANCE_FREEZE_PATH = 'data/strategy-evaluation/q1-live-strategy-freeze.json'
export const STRATEGY_COHORT_CACHE_VERSION = 'strategy-prospective-cohort-cache-v1'
export const STRATEGY_COHORT_INDEX_VERSION = 'strategy-prospective-cohort-index-v1'
const SOURCE_CORRECTIONS_VERSION = 'strategy-source-corrections-v1'
// First externally pushed witness for the already-registered EP52/54/56/58
// cohorts and EP58 source correction. HEAD alone can be moved by a local commit.
const SOURCE_BOOTSTRAP_COMMIT = '81bf1b77e072acc6c656f4fb8b505ae015a0b82c'
const LEGACY_EP46_SELECTION_WEEK_END = '2026-08-14'
const LEGACY_EP46_RECEIPT_SHA256 = 'b53f05c7bafa736af2cd4d78c35164d80e7b992b4bb729bf93273295ce0611aa'
const LEGACY_EP46_OWNER_DECISION_SHA256 = '2c876948dc89389f6b639f6358690b367e80da39a99166b30adec2f98fb70c01'
const LEGACY_EP46_OWNER_DECISION_REF = Object.freeze({
  path: '../../../../decisions/2026-08-15-biaotai-selection-a2-provisional.md',
  sha256: LEGACY_EP46_OWNER_DECISION_SHA256,
})
const VENDORED_EP46_OWNER_DECISION_REF = Object.freeze({
  path: '../../vendor/portfolio-dashboard/decisions/2026-08-15-biaotai-selection-a2-provisional.md',
  sha256: LEGACY_EP46_OWNER_DECISION_SHA256,
})

function fail(message) {
  throw new EvaluationContractError(message)
}

function assertExactKeys(value, expected, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(`${label} 必須是 object`)
  const actual = Object.keys(value).sort()
  const wanted = [...expected].sort()
  if (stableJson(actual) !== stableJson(wanted)) {
    const extras = actual.filter((key) => !wanted.includes(key))
    const missing = wanted.filter((key) => !actual.includes(key))
    fail(`${label} 必須 closed schema：extras=${extras.join(',') || 'none'} missing=${missing.join(',') || 'none'}`)
  }
}

function loadCanonicalStrategyPolicyPins(podcastDir) {
  const freezePath = resolve(podcastDir, STRATEGY_GOVERNANCE_FREEZE_PATH)
  const freeze = readJson(freezePath, 'strategy governance freeze')
  return strategyPolicyPinsFromFreeze(freeze, STRATEGY_GOVERNANCE_FREEZE_PATH)
}

function readJson(path, label) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch (error) {
    fail(`${label} 無法讀取/解析：${error.message}`)
  }
}

function shaFile(path) {
  return sha256Text(readFileSync(path, 'utf8'))
}

function dateAdd(date, days) {
  const value = new Date(`${date}T00:00:00Z`)
  if (Number.isNaN(value.getTime())) fail(`非法日期：${date}`)
  value.setUTCDate(value.getUTCDate() + days)
  return value.toISOString().slice(0, 10)
}

function assertIsoDate(date, label) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? '')) fail(`${label} 必須是 YYYY-MM-DD`)
  const parsed = new Date(`${date}T00:00:00Z`)
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) fail(`${label} 不是有效日期`)
}

function weekdayLabel(date) {
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(`${date}T00:00:00Z`).getUTCDay()]
  return `${date}(${weekday})`
}

export function selectionExperimentRegistrationDisposition({
  episode,
  slotType,
  selectionPolicy,
}) {
  const episodeMatch = String(episode ?? '').match(/^(?:ep)?([1-9]\d*)$/i)
  const ownerMatch = String(
    selectionPolicy?.adoption?.owner_override_episode ?? '',
  ).match(/^(?:ep)?([1-9]\d*)$/i)
  if (!episodeMatch || !ownerMatch) {
    fail('selection experiment registration 缺合法 episode/owner override episode')
  }
  const episodeNumber = Number(episodeMatch[1])
  const ownerOverrideEpisode = Number(ownerMatch[1])
  const ownerOverrideExcluded = episodeNumber === ownerOverrideEpisode
    && selectionPolicy?.adoption?.owner_override_counts_toward_validation === false
  return {
    required: selectionPolicy?.policy_version === A2_SELECTION_POLICY_VERSION
      && episodeNumber > ownerOverrideEpisode
      && slotType === 'fri',
    owner_override_excluded: ownerOverrideExcluded,
  }
}

export function strategyCohortRegistrationDisposition({
  episode,
  slotType,
  selectionPolicy,
}) {
  const match = String(episode ?? '').match(/^(?:ep)?([1-9]\d*)$/i)
  if (!match) fail('strategy cohort registration 缺合法 episode')
  const episodeNumber = Number(match[1])
  return {
    required: selectionPolicy?.policy_version === A3_SELECTION_POLICY_VERSION
      && episodeNumber >= STRATEGY_COHORT_EFFECTIVE_EPISODE
      && slotType === 'fri',
    experiment_id: STRATEGY_COHORT_EXPERIMENT_ID,
  }
}

export function strategyCohortRegistrationDispositionFromAuthorities({
  episode,
  canonicalSlotType,
  frozenSlotType,
  selectionPolicy,
}) {
  if (typeof canonicalSlotType !== 'string') {
    fail('A3/A2 cohort registration 缺 canonical slot_type authority')
  }
  const disposition = strategyCohortRegistrationDisposition({
    episode,
    slotType: canonicalSlotType,
    selectionPolicy,
  })
  if (!disposition.required) return disposition
  if (typeof frozenSlotType !== 'string') {
    fail('A3/A2 cohort registration 缺 frozen slot_type authority')
  }
  if (frozenSlotType !== canonicalSlotType) {
    fail(
      `A3/A2 cohort frozen scan slot_type ${frozenSlotType} `
      + `與 canonical registry ${canonicalSlotType} 不一致`,
    )
  }
  return disposition
}

function refFrom(cachePath, path) {
  return { path: relative(dirname(cachePath), path), sha256: shaFile(path) }
}

function finalizedCohortRegistryProjectionRef(cachePath, registryPath, registry, entries) {
  const episodes = Object.fromEntries(entries.map((entry) => [
    entry.episode,
    registry.episodes[entry.episode],
  ]))
  return {
    path: relative(dirname(cachePath), registryPath),
    sha256: sha256Object({
      contract_version: 'finalized-cohort-registry-projection-v1',
      schema_version: registry.schema_version,
      episodes,
    }),
  }
}

function isLegacyEp46OwnerExclusion(entry) {
  const owner = entry?.owner_exclusion
  return entry?.episode === 'ep46'
    && entry?.selection_week_end === LEGACY_EP46_SELECTION_WEEK_END
    && owner?.kind === 'legacy_ep46_prepublication_owner_override'
    && owner?.episode === 'ep46'
    && owner?.selection_week_end === LEGACY_EP46_SELECTION_WEEK_END
    && owner?.receipt_sha256 === LEGACY_EP46_RECEIPT_SHA256
}

// 46f7792 relocated one already-registered authority file without migrating the
// append-once refs produced by the old locator. This is deliberately not a
// generic "same hash means any path may move" rule: only the one reviewed
// EP46 old-ref -> vendored-ref tuple is normalized, including the exact SHA.
function normalizeKnownImmutableRefMigration(entry) {
  if (!isLegacyEp46OwnerExclusion(entry)) return entry?.owner_exclusion
  const owner = entry.owner_exclusion
  if (stableJson(owner.decision) !== stableJson(LEGACY_EP46_OWNER_DECISION_REF)) return owner
  return { ...owner, decision: { ...VENDORED_EP46_OWNER_DECISION_REF } }
}

function cacheForDiscoveryComparison(cache) {
  return {
    ...cache,
    entries: cache.entries.map((entry) => ({
      ...entry,
      owner_exclusion: normalizeKnownImmutableRefMigration(entry),
    })),
  }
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

function expectedEpisodeContractDeclaration(contract) {
  const payload = {
    contract_version: 'episode-slot-contract-v1',
    episode: contract.episodeArg,
    slot_type: contract.slotType,
    registry_entry: contract.registry,
    type_snapshot: contract.type,
    source_hashes: {
      episode_registry: contract.sources.episodeRegistry.sha256,
      episode_types: contract.sources.episodeTypes.sha256,
    },
  }
  return { ...payload, snapshot_sha256: canonicalSha256(payload) }
}

function assertFrozenEpisodeContractLifecycle({
  episodeKey,
  frozenContract,
  currentContract,
  receipt,
}) {
  assertExactKeys(frozenContract, [
    'contract_version',
    'episode',
    'slot_type',
    'registry_entry',
    'type_snapshot',
    'source_hashes',
    'snapshot_sha256',
  ], `${episodeKey} frozen episode contract`)
  assertExactKeys(frozenContract.source_hashes, [
    'episode_registry',
    'episode_types',
  ], `${episodeKey} frozen episode contract source_hashes`)
  if (
    frozenContract.contract_version !== 'episode-slot-contract-v1'
    || !HEX64.test(frozenContract.source_hashes.episode_registry ?? '')
    || !HEX64.test(frozenContract.source_hashes.episode_types ?? '')
    || !HEX64.test(frozenContract.snapshot_sha256 ?? '')
  ) fail(`${episodeKey} frozen episode contract schema/hash 不合法`)

  const { snapshot_sha256: frozenSnapshotSha256, ...frozenPayload } = frozenContract
  if (frozenSnapshotSha256 !== canonicalSha256(frozenPayload)) {
    fail(`${episodeKey} frozen episode contract snapshot hash 未綁自身 canonical bytes`)
  }
  if (receipt.source_hashes?.episode_contract !== frozenSnapshotSha256) {
    fail(`${episodeKey} receipt 未精確綁定 frozen episode contract snapshot hash`)
  }

  if (
    !frozenContract.registry_entry
    || typeof frozenContract.registry_entry !== 'object'
    || Array.isArray(frozenContract.registry_entry)
  ) fail(`${episodeKey} frozen episode contract registry_entry 必須是 object`)
  const {
    status: frozenStatus,
    ...frozenStableRegistry
  } = frozenContract.registry_entry
  const {
    status: currentStatus,
    ...currentStableRegistry
  } = currentContract.registry_entry
  // The type snapshot is historical issuance evidence, not current workflow
  // configuration. Its integrity is enforced by the frozen self-hash plus the
  // receipt/first-pass chain below; comparing it to today's type would revoke
  // every valid issuance whenever the production schema evolves.
  const frozenStable = {
    contract_version: frozenContract.contract_version,
    episode: frozenContract.episode,
    slot_type: frozenContract.slot_type,
    registry_entry: frozenStableRegistry,
  }
  const currentStable = {
    contract_version: currentContract.contract_version,
    episode: currentContract.episode,
    slot_type: currentContract.slot_type,
    registry_entry: currentStableRegistry,
  }
  if (stableJson(frozenStable) !== stableJson(currentStable)) {
    fail(`${episodeKey} canonical episode contract stable fields drift between frozen and current`)
  }
  const unchanged = frozenStatus === currentStatus
  const publishedForward = frozenStatus === 'in_production' && currentStatus === 'published'
  if (!unchanged && !publishedForward) {
    fail(`${episodeKey} registry.status lifecycle 只允許不變或 in_production -> published`)
  }
}

export function selectionFinalizationGeneration({
  episodeKey,
  metadataEpisode,
  selectionWeekEnd,
}) {
  const pinnedLegacy = episodeKey === 'ep46'
    && Number(metadataEpisode) === 46
    && selectionWeekEnd === LEGACY_EP46_SELECTION_WEEK_END
  return pinnedLegacy ? 'legacy' : 'modern'
}

function canonicalSelectionSlotDate(contract) {
  if (contract.slotType !== 'fri') fail(`${contract.episodeArg} 不是 canonical Friday slot`)
  const originalSlot = contract.registry.exception?.original_slot
  const expected = originalSlot
    ? String(originalSlot).match(/\d{4}-\d{2}-\d{2}/)?.[0]
    : contract.registry.air_date
  assertIsoDate(expected, `${contract.episodeArg} canonical selection slot`)
  if (new Date(`${expected}T00:00:00Z`).getUTCDay() !== 5) {
    fail(`${contract.episodeArg} canonical original Friday slot 不是 calendar Friday`)
  }
  return expected
}

function assertFinalization({
  episodeKey,
  contract,
  episodeDir,
  scanPath,
  receiptPath,
  finalizationPath,
}) {
  assertRealFileContained(episodeDir, scanPath, `${episodeKey} final scan`)
  assertRealFileContained(episodeDir, receiptPath, `${episodeKey} receipt`)
  assertRealFileContained(episodeDir, finalizationPath, `${episodeKey} finalization`)
  const marker = readJson(finalizationPath, `${episodeKey} selection finalization`)
  const scan = readJson(scanPath, `${episodeKey} scan`)
  const receipt = readJson(receiptPath, `${episodeKey} receipt`)
  const episodeNumber = Number(episodeKey.match(EPISODE)?.[1])
  const modern = selectionFinalizationGeneration({
    episodeKey,
    metadataEpisode: scan.metadata?.episode,
    selectionWeekEnd: scan.metadata?.selection_week_end,
  }) === 'modern'
  if (modern && !Object.hasOwn(receipt, 'selection_slot_date')) {
    fail(`${episodeKey} modern receipt 缺 selection_slot_date；不得降級 legacy`)
  }
  assertExactKeys(marker, modern
    ? [
        'contract_version', 'episode', 'week_start', 'selection_week_end',
        'selection_slot_date', 'market_as_of_date', 'price_start', 'scan_sha256',
        'receipt_sha256', 'first_pass_sha256', 'completed_at',
      ]
    : [
        'contract_version', 'episode', 'week_start', 'selection_week_end',
        'price_start', 'scan_sha256', 'receipt_sha256', 'completed_at',
      ], `${episodeKey} finalization marker`)
  const firstPassPath = modern && typeof receipt.first_pass_snapshot_path === 'string'
    ? resolve(episodeDir, receipt.first_pass_snapshot_path)
    : null
  const canonicalSlotDate = canonicalSelectionSlotDate(contract)
  const expectedEpisodeContract = modern
    ? expectedEpisodeContractDeclaration(contract)
    : null
  if (modern) {
    assertFrozenEpisodeContractLifecycle({
      episodeKey,
      frozenContract: scan.episode_contract,
      currentContract: expectedEpisodeContract,
      receipt,
    })
  }
  if (
    marker.contract_version !== 'selected-prefix-finalization-v1'
    || marker.episode !== episodeKey
    || marker.selection_week_end !== scan.metadata?.selection_week_end
    || marker.scan_sha256 !== shaFile(scanPath)
    || marker.receipt_sha256 !== shaFile(receiptPath)
    || scan.selection_preflight?.gate !== 'PASS'
    || stableJson(scan.selection_preflight) !== stableJson(receipt)
    || String(scan.metadata?.episode) !== String(episodeNumber)
    || marker.selection_week_end !== canonicalSlotDate
    || (modern
      ? (
          receipt.selection_slot_date !== canonicalSlotDate
          || receipt.as_of_date !== receipt.market_as_of_date
          || receipt.end_date_exclusive !== dateAdd(receipt.market_as_of_date, 1)
          || marker.selection_slot_date !== canonicalSlotDate
          || marker.market_as_of_date !== receipt.market_as_of_date
          || scan.metadata?.selection_week_end !== canonicalSlotDate
          || scan.metadata?.selection_slot_date !== canonicalSlotDate
          || scan.metadata?.market_as_of_date !== receipt.market_as_of_date
          || receipt.first_pass_snapshot_path !== 'selection-first-pass.json'
          || !existsSync(firstPassPath)
          || marker.first_pass_sha256 !== shaFile(firstPassPath)
          || receipt.scan_sha256 !== shaFile(firstPassPath)
          || receipt.source_hashes?.first_pass_scan !== shaFile(firstPassPath)
          || stableJson(scan.selection_experiment ?? null) !== stableJson(receipt.selection_experiment ?? null)
        )
      : (
          receipt.as_of_date !== marker.selection_week_end
          || receipt.end_date_exclusive !== dateAdd(marker.selection_week_end, 1)
        ))
  ) fail(`${episodeKey} finalization/scan/receipt 不是 successful exact finalization`)
  if (contract.episode !== episodeNumber || contract.slotType !== 'fri') {
    fail(`${episodeKey} registry identity/slot 與 finalization 不一致`)
  }
  if (modern) {
    assertRealFileContained(episodeDir, firstPassPath, `${episodeKey} immutable first-pass`)
    const firstPassRaw = readFileSync(firstPassPath, 'utf8')
    let firstPass
    try {
      firstPass = JSON.parse(firstPassRaw)
    } catch (error) {
      fail(`${episodeKey} immutable first-pass 無法解析：${error.message}`)
    }
    if (stableJson(firstPass.episode_contract) !== stableJson(scan.episode_contract)) {
      fail(`${episodeKey} immutable first-pass 未精確綁定 frozen episode contract bytes`)
    }
    try {
      const cohortDisposition = strategyCohortRegistrationDisposition({
        episode: episodeKey,
        slotType: contract.slotType,
        selectionPolicy: firstPass.selection_policy,
      })
      verifySelectionPreflightReceipt({
        scan: firstPass,
        scanRaw: firstPassRaw,
        receipt,
        strategyPolicyPins: cohortDisposition.required
          ? loadCanonicalStrategyPolicyPins(dirname(episodeDir))
          : null,
      })
    } catch (error) {
      fail(`${episodeKey} immutable first-pass/raw replay FAIL：${error.message}`)
    }
  }
  return { marker, scan, receipt, firstPassPath }
}

function legacyOwnerAuthority({ podcastDir, cachePath, episodeKey, selectionWeekEnd, scan, receipt, receiptSha256 }) {
  if (receipt.ep46_excluded_from_validation !== true) return null
  if (
    episodeKey !== 'ep46'
    || selectionWeekEnd !== LEGACY_EP46_SELECTION_WEEK_END
    || receiptSha256 !== LEGACY_EP46_RECEIPT_SHA256
  ) {
    fail('validation exclusion 只允許已裁定 EP46/2026-08-14；future boolean 不得自我授權')
  }
  const adoption = scan.selection_policy?.adoption
  if (
    Number(adoption?.owner_override_episode) !== 46
    // 2026-08-21 更正：正確分類是 post-audio-publication / pre-card-publication / pre-observation-window。
    // 舊值 `pre_publication` 是依「EP46 尚未首次發布」這個已知有誤的前提寫的，
    // 兩者都收（歷史 artifact 不追改），但新產物一律用更正後的分類。
    || !['pre_publication', 'post_audio_pre_card_pre_window'].includes(adoption?.owner_override_stage)
    || adoption?.owner_override_counts_toward_validation !== false
    || adoption?.paired_outcome_n_at_adoption !== 0
    || adoption?.superiority_claim !== false
  ) fail('EP46 exclusion 未綁 owner adoption authority')
  if (Object.hasOwn(receipt, 'owner_override_exclusion')) {
    const expected = {
      episode: 'EP46',
      owner_override_episode: 'EP46',
      owner_override_counts_toward_validation: false,
      excluded: true,
    }
    if (stableJson(receipt.owner_override_exclusion) !== stableJson(expected)) {
      fail('EP46 exclusion receipt owner authority snapshot 不一致')
    }
  }
  // `selection_policy_path` 是 scan_biaotai.py 寫進 artifact 的，舊版寫的是 `.resolve()` 後的
  // **絕對路徑**（ep46/biaotai-scan.json 裡就是 `/Users/<人名>/app/test/...`）。
  // 那讓一份 tracked artifact 只在一台機器上有效：CI（Linux runner）與 VM 都讀不到，
  // 而且沒有任何 gate 發現——這條線第一次跑 CI 就是掛在這裡（7 支測試 ENOENT）。
  // 身分本來就不是靠路徑保證的：下面兩行已經要求它必須住在 podcastDir/data 底下、
  // 而且 bytes 要命中 scan.selection_policy_hash。所以只取 basename 解析，identity 不變、可攜性回來。
  const declaredPolicyPath = String(scan.metadata?.selection_policy_path ?? '')
  if (!declaredPolicyPath) fail('EP46 exclusion scan 缺 metadata.selection_policy_path')
  const policyPath = resolve(podcastDir, 'data', basename(declaredPolicyPath))
  assertRealFileContained(resolve(podcastDir, 'data'), policyPath, 'EP46 legacy selection policy')
  if (!existsSync(policyPath) || shaFile(policyPath) !== scan.selection_policy_hash) {
    fail('EP46 exclusion selection policy bytes/hash 不一致')
  }
  // 舊版讀 `resolve(podcastDir, '../../decisions/…')`——**跳出這個 repo**，到隔壁主 repo 拿檔。
  // 在巢狀佈局的機器上剛好拿得到，CI（standalone checkout）與 VM 都拿不到：
  // jcv-self-media#45 第一次跑 CI 就 8 支 ENOENT。而那份檔當時**兩個 repo 都沒有 track**，
  // 只存在一台筆電上——證明這次 override 有被授權的證據，沒有任何人能複驗。
  //
  // 決議層 canonical 一律住主 repo（CLAUDE.md 三層 authority；`2026-08-04` 那次搬的是研究 corpus，
  // 決議層沒動）。這邊改讀 repo 內的**逐 byte 唯讀副本**，identity 仍靠 SHA 保證。
  // 已知殘留：跨 repo 逐 byte 對帳需要主 repo 的 read-only deploy key，尚未配置；
  // 在那之前這裡只能保證「原 bytes 滅失即紅」，對「主 repo 已更正、副本還是舊的」是瞎的。
  const vendorDir = resolve(podcastDir, 'vendor/portfolio-dashboard/decisions')
  const decisionPath = resolve(vendorDir, '2026-08-15-biaotai-selection-a2-provisional.md')
  if (!existsSync(decisionPath)) fail('EP46 exclusion 缺 canonical owner decision 的 vendor 副本')
  assertRealFileContained(vendorDir, decisionPath, 'EP46 owner decision vendor 副本')
  if (shaFile(decisionPath) !== LEGACY_EP46_OWNER_DECISION_SHA256) {
    fail('EP46 owner decision bytes 未命中已裁定 immutable SHA-256')
  }
  const decision = readFileSync(decisionPath, 'utf8')
  if (!/EP46/.test(decision) || !/week_void/.test(decision) || !/owner/i.test(decision)) {
    fail('EP46 owner decision 缺 episode/week_void/owner authority 語意')
  }
  // 更正鏈：8/15 那份的事實前提「EP46 尚未首次發布」在寫下當時已不成立
  // （音檔 2026-08-14 22:39 就上架）。correction decision 必須同時在場，
  // 否則就是拿一份已知有錯前提的裁定原樣生效。
  const correctionPath = resolve(vendorDir, '2026-08-21-ep46-publication-timeline-correction.md')
  if (!existsSync(correctionPath)) {
    fail('EP46 exclusion 缺 2026-08-21 發布時間線更正——8/15 的 pre_publication 前提已知有誤，不得原樣生效')
  }
  assertRealFileContained(vendorDir, correctionPath, 'EP46 timeline correction vendor 副本')
  const correction = readFileSync(correctionPath, 'utf8')
  if (!/post-audio/.test(correction) || !/2026-08-14/.test(correction)) {
    fail('EP46 timeline correction 缺 post-audio 分類或音檔上架日')
  }
  return {
    kind: 'legacy_ep46_prepublication_owner_override',
    episode: episodeKey,
    selection_week_end: selectionWeekEnd,
    receipt_sha256: receiptSha256,
    policy: refFrom(cachePath, policyPath),
    decision: refFrom(cachePath, decisionPath),
  }
}

export function canonicalEvaluationPaths(podcastDir) {
  const root = resolve(podcastDir, 'data/strategy-evaluation')
  return {
    root,
    cache: resolve(root, 'issuance-cache.json'),
    index: resolve(root, 'issuance-index.json'),
    cohortCache: resolve(root, 'a3-a2-issuance-cache.json'),
    cohortIndex: resolve(root, 'a3-a2-issuance-index.json'),
    sourceCorrections: resolve(root, 'a3-a2-source-corrections.json'),
    ledger: resolve(root, 'strategy-evaluation-ledger.jsonl'),
    report: resolve(root, 'strategy-evaluation-report.json'),
    outcomes: resolve(root, 'outcomes'),
    sources: resolve(root, 'sources'),
    failures: resolve(root, 'failures'),
    collectors: resolve(root, 'collectors'),
    lock: resolve(root, '.loop.lock'),
  }
}

export function outcomePaths(paths, episodeKey, selectionWeekEnd) {
  const stem = `${selectionWeekEnd}-${episodeKey}`
  return {
    outcome: resolve(paths.outcomes, `${stem}.json`),
    source: resolve(paths.sources, `${stem}-union-total-returns.json`),
    failure: resolve(paths.failures, `${stem}.json`),
  }
}

export function discoverCanonicalIssuances(podcastDir) {
  const paths = canonicalEvaluationPaths(podcastDir)
  const registryPath = resolve(podcastDir, 'episode-registry.json')
  const registry = readJson(registryPath, 'episode registry')
  if (registry.schema_version !== 1 || !registry.episodes || typeof registry.episodes !== 'object') {
    fail('episode registry schema 不合法')
  }
  const entries = []
  for (const [episodeKey, record] of Object.entries(registry.episodes)) {
    const match = episodeKey.match(EPISODE)
    if (!match || record.slot_type !== 'fri') continue
    let contract
    try {
      contract = loadEpisodeContract({ podcastDir, episodeArg: episodeKey })
    } catch (error) {
      fail(`${episodeKey} canonical episode contract 無法驗證：${error.message}`)
    }
    if (contract.slotType !== 'fri') fail(`${episodeKey} registry/episode contract slot_type 分叉`)
    const episodeDir = resolve(podcastDir, episodeKey)
    const scanPath = resolve(episodeDir, 'biaotai-scan.json')
    const receiptPath = resolve(episodeDir, 'selection-preflight.json')
    const finalizationPath = resolve(episodeDir, 'selection-finalization.json')
    if (!existsSync(finalizationPath)) continue
    if (!existsSync(scanPath) || !existsSync(receiptPath)) {
      fail(`${episodeKey} canonical finalization 已存在但 scan/receipt 不完整`)
    }
    const { marker, scan, receipt, firstPassPath } = assertFinalization({
      episodeKey, contract, episodeDir, scanPath, receiptPath, finalizationPath,
    })
    const experiment = receipt.selection_experiment
    const experimentDisposition = selectionExperimentRegistrationDisposition({
      episode: episodeKey,
      slotType: contract.slotType,
      selectionPolicy: scan.selection_policy,
    })
    const ownerExclusion = legacyOwnerAuthority({
      podcastDir,
      cachePath: paths.cache,
      episodeKey,
      selectionWeekEnd: marker.selection_week_end,
      scan,
      receipt,
      receiptSha256: marker.receipt_sha256,
    })
    if (experimentDisposition.owner_override_excluded && !ownerExclusion) {
      if (experiment) {
        fail(`${episodeKey} owner override exclusion 不得註冊 prospective validation`)
      }
      continue
    }
    if (!experiment && !ownerExclusion) {
      if (experimentDisposition.required) {
        fail(`${episodeKey} successful finalization 缺適用 policy 的 prospective selection_experiment`)
      }
      continue
    }
    if (experiment && !experimentDisposition.required) {
      fail(`${episodeKey} 非 A2 prospective issuance 不得註冊 A2-live vs A1-shadow selection_experiment`)
    }
    if (experiment && (
      experiment.experiment_id !== EXPERIMENT_ID
      || experiment.phase !== 'FROZEN'
      || experiment.issuance_contract?.evaluation_window == null
    )) fail(`${episodeKey} selection_experiment 尚未形成 frozen issuance`)
    const adapted = adaptUnionReceipt(receipt, marker.selection_week_end)
    if (experiment && adapted.legacyWeekVoid) fail(`${episodeKey} prospective experiment 不得降級成 legacy week_void`)
    if (ownerExclusion && !adapted.legacyWeekVoid && !adapted.ownerExcluded) {
      fail(`${episodeKey} owner exclusion discovery 與 receipt adapter 不一致`)
    }
    const generated = outcomePaths(paths, episodeKey, marker.selection_week_end)
    entries.push({
      episode: episodeKey,
      selection_week_end: marker.selection_week_end,
      selection_week_end_label: weekdayLabel(marker.selection_week_end),
      evaluation_window: experiment?.issuance_contract?.evaluation_window ?? null,
      finalization: refFrom(paths.cache, finalizationPath),
      scan: refFrom(paths.cache, scanPath),
      receipt: refFrom(paths.cache, receiptPath),
      first_pass: firstPassPath ? refFrom(paths.cache, firstPassPath) : null,
      outcome: existsSync(generated.outcome) ? refFrom(paths.cache, generated.outcome) : null,
      owner_exclusion: ownerExclusion,
    })
  }
  entries.sort((left, right) => left.selection_week_end.localeCompare(right.selection_week_end))
  return {
    contract_version: CACHE_VERSION,
    experiment_id: EXPERIMENT_ID,
    discovery: {
      contract_version: DISCOVERY_VERSION,
      episode_registry: refFrom(paths.cache, registryPath),
      generated_at: null,
    },
    entries,
  }
}

function validateStrategyCohortAuthority({ podcastDir, scan, receipt }) {
  const cohort = receipt.strategy_cohort
  if (!cohort || typeof cohort !== 'object' || Array.isArray(cohort)) {
    fail(`ep${scan?.metadata?.episode ?? '?'} A3 prospective finalization 缺 strategy_cohort`)
  }
  if (
    cohort.contract_version !== STRATEGY_COHORT_CONTRACT_VERSION
    || cohort.experiment_id !== STRATEGY_COHORT_EXPERIMENT_ID
    || cohort.effective_episode !== `ep${STRATEGY_COHORT_EFFECTIVE_EPISODE}`
    || cohort.phase !== 'FROZEN'
    || cohort.prospective_pairing_intent !== true
  ) fail('A3/A2 strategy cohort contract/id/effective episode 不符')
  const pins = cohort.policy_pins
  assertExactKeys(pins, ['governance_freeze', 'live_policy', 'shadow_policy'], 'strategy cohort policy pins')
  const validatePinnedFile = (pin, label, { governanceProjection = false } = {}) => {
    assertExactKeys(pin, ['path', 'version', 'sha256'], label)
    if (
      typeof pin.path !== 'string'
      || pin.path.startsWith('/')
      || pin.path.includes('\\')
      || pin.path.split('/').includes('..')
      || !HEX64.test(pin.sha256 ?? '')
    ) fail(`${label} path/sha256 不合法`)
    const root = resolve(podcastDir)
    const file = resolve(root, pin.path)
    assertRealFileContained(root, file, label)
    const raw = readFileSync(file, 'utf8')
    const value = readJson(file, label)
    const actualSha256 = governanceProjection
      ? strategyGovernanceAuthoritySha256(value)
      : sha256Text(raw)
    if (actualSha256 !== pin.sha256) {
      fail(`${label} ${governanceProjection ? 'current authority' : 'current bytes'} 與 issuance pin 不一致`)
    }
    return { raw, value }
  }
  const governance = validatePinnedFile(
    pins.governance_freeze,
    'strategy governance freeze',
    { governanceProjection: true },
  )
  const live = validatePinnedFile(pins.live_policy, 'strategy A3 live policy')
  const shadow = validatePinnedFile(pins.shadow_policy, 'strategy A2 shadow policy')
  if (
    governance.value.schema_version !== pins.governance_freeze.version
    || stableJson(governance.value.live_policy) !== stableJson(pins.live_policy)
    || stableJson(governance.value.shadow_policy) !== stableJson(pins.shadow_policy)
  ) fail('strategy cohort pins 與 q1-live-strategy-freeze 宣告不一致')
  if (
    live.value.policy_version !== pins.live_policy.version
    || shadow.value.policy_version !== pins.shadow_policy.version
    || scan.selection_policy_hash !== pins.live_policy.sha256
    || scan.selection_policy?.policy_version !== pins.live_policy.version
    || scan.selection_policy?.q1_shadow?.policy_version !== pins.shadow_policy.version
  ) fail('strategy cohort A3/A2 policy identity 與 scan/frozen bytes 不一致')
  if (
    receipt.source_hashes?.strategy_governance_freeze !== pins.governance_freeze.sha256
    || receipt.source_hashes?.strategy_shadow_policy !== pins.shadow_policy.sha256
    || receipt.source_hashes?.strategy_cohort_snapshot !== cohort.cohort_snapshot_sha256
    || receipt.source_hashes?.strategy_cohort_issuance_contract
      !== cohort.issuance_contract_sha256
  ) fail('strategy cohort source hashes 未綁定 governance/policies/cohort')
  return cohort
}

function loadSourceCorrectionLedger(paths) {
  if (!existsSync(paths.sourceCorrections)) return { contract_version: SOURCE_CORRECTIONS_VERSION, entries: [] }
  const ledger = readJson(paths.sourceCorrections, 'A3/A2 source corrections ledger')
  assertExactKeys(ledger, ['contract_version', 'entries'], 'A3/A2 source corrections ledger')
  if (ledger.contract_version !== SOURCE_CORRECTIONS_VERSION || !Array.isArray(ledger.entries)) {
    fail('A3/A2 source corrections ledger contract 不合法')
  }
  const seen = new Set()
  for (const entry of ledger.entries) {
    assertExactKeys(entry, ['episode', 'correction_sha256', 'registered_at'], 'source correction ledger entry')
    if (!EPISODE.test(entry.episode) || !HEX64.test(entry.correction_sha256)
      || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(entry.registered_at)
      || !Number.isFinite(Date.parse(entry.registered_at)) || seen.has(entry.episode)) {
      fail('A3/A2 source corrections ledger entry 非法或同集重複')
    }
    seen.add(entry.episode)
  }
  return ledger
}

export function validateSourceCorrectionFirstRegistrationClock({ episode, old, marker, correctedAt, now }) {
  const corrected = Date.parse(correctedAt)
  const completed = Date.parse(marker?.completed_at)
  const windowStart = Date.parse(`${old?.evaluation_window?.start}T00:00:00+08:00`)
  if (!old || old.paired_admissible !== false || old.settlement !== null
    || !Number.isFinite(corrected) || !Number.isFinite(completed)
    || !Number.isFinite(windowStart) || !Number.isFinite(now) || now >= windowStart
    || completed > corrected || corrected > now) {
    fail(`${episode} source correction 首次登記必須在觀察窗前，且 marker.completed_at ≤ corrected_at ≤ 真實現在`)
  }
}

function prepareSourceCorrectionLedger(paths, podcastDir) {
  const existing = loadSourceCorrectionLedger(paths)
  const byEpisode = new Map(existing.entries.map((entry) => [entry.episode, entry]))
  const now = Date.now()
  const entries = [...existing.entries]
  const episodes = readdirSync(podcastDir).filter((name) => EPISODE.test(name)).sort()
  for (const episode of episodes) {
    const correctionPath = resolve(podcastDir, episode, 'selection-source-correction.json')
    if (!existsSync(correctionPath)) continue
    const correctionSha = shaFile(correctionPath)
    const prior = byEpisode.get(episode)
    if (prior) {
      if (prior.correction_sha256 !== correctionSha) fail(`${episode} 已登記 source correction bytes 漂移；不得再換代`)
      continue
    }
    const correction = readJson(correctionPath, `${episode} new source correction`)
    const old = readJson(paths.cohortCache, 'registered A3/A2 cohort cache').entries
      .find((entry) => entry.episode === episode)
    const marker = readJson(resolve(podcastDir, episode, 'selection-finalization.json'), `${episode} replacement marker`)
    validateSourceCorrectionFirstRegistrationClock({ episode, old, marker, correctedAt: correction.corrected_at, now })
    entries.push({ episode, correction_sha256: correctionSha, registered_at: new Date(now).toISOString() })
  }
  return { contract_version: SOURCE_CORRECTIONS_VERSION, entries }
}

function assertGitAnchoredSourceCorrection({ paths, episodeDir, episodeKey, old, oldIndex, correction }) {
  // Fixtures live outside this checkout. The production fixed-root consumer must
  // have an external, immutable HEAD witness; a self-consistent worktree is not one.
  const podcastDir = resolve(paths.root, '../..')
  if (podcastDir !== resolve(import.meta.dirname, '../..')) return
  const show = (relativePath, revision = 'HEAD') => {
    const output = spawnSync('git', ['-C', podcastDir, 'show', `${revision}:podcast/${relativePath}`], {
      maxBuffer: 64 * 1024 * 1024,
    })
    if (output.status !== 0) fail(`${episodeKey} source correction 缺 git ${revision} 錨點：${relativePath}`)
    return output.stdout
  }
  const exactPaths = [
    `${episodeKey}/selection-source-correction.json`,
    `${episodeKey}/${correction.prior.finalization_path}`,
    `${episodeKey}/${correction.prior.receipt_path}`,
    `${episodeKey}/${correction.prior.first_pass_gzip_path}`,
    `${episodeKey}/selection-finalization.json`,
    `${episodeKey}/selection-preflight.json`,
    `${episodeKey}/selection-first-pass.json`,
    `${episodeKey}/biaotai-scan.json`,
  ]
  for (const rel of exactPaths) {
    const worktree = readFileSync(resolve(podcastDir, rel))
    if (!show(rel).equals(worktree)) fail(`${episodeKey} source correction git HEAD/worktree 漂移：${rel}`)
    if (episodeKey === 'ep58' && !show(rel, SOURCE_BOOTSTRAP_COMMIT).equals(worktree)) {
      fail(`${episodeKey} source correction 首次外部錨點之後不得再換代：${rel}`)
    }
  }
  for (const rel of exactPaths.slice(0, 4)) {
    const history = spawnSync('git', ['-C', podcastDir, 'rev-list', '--count', 'HEAD', '--', `:(top)podcast/${rel}`], { encoding: 'utf8' })
    if (history.status !== 0 || Number(history.stdout.trim()) !== 1) {
      fail(`${episodeKey} source correction 不可變原件在 git 歷史被改寫：${rel}`)
    }
  }
  const fromHead = (rel) => {
    try { return JSON.parse(show(rel).toString('utf8')) }
    catch (error) { fail(`${episodeKey} source correction git HEAD JSON 無法解析：${rel} ${error.message}`) }
  }
  const headCache = fromHead('data/strategy-evaluation/a3-a2-issuance-cache.json')
  const headIndex = fromHead('data/strategy-evaluation/a3-a2-issuance-index.json')
  const headLedger = fromHead('data/strategy-evaluation/a3-a2-source-corrections.json')
  if (stableJson(headCache.entries?.find((entry) => entry.episode === episodeKey)) !== stableJson(old)
    || stableJson(headIndex.entries?.find((entry) => entry.selection_week_end === old.selection_week_end)) !== stableJson(oldIndex)
    || stableJson(headLedger.entries?.find((entry) => entry.episode === episodeKey))
      !== stableJson(loadSourceCorrectionLedger(paths).entries.find((entry) => entry.episode === episodeKey))) {
    fail(`${episodeKey} source correction cache/index/ledger 缺相同的 git HEAD 錨點`)
  }
}

function assertHistoricalCohortPrefix(paths) {
  const podcastDir = resolve(paths.root, '../..')
  if (podcastDir !== resolve(import.meta.dirname, '../..')) return
  const anchored = [
    ['cache', 'issuance-cache.json'],
    ['index', 'issuance-index.json'],
    ['cohortCache', 'a3-a2-issuance-cache.json'],
    ['cohortIndex', 'a3-a2-issuance-index.json'],
    ['sourceCorrections', 'a3-a2-source-corrections.json'],
  ]
  for (const [key, basename] of anchored) {
    const rel = `podcast/data/strategy-evaluation/${basename}`
    const current = readJson(paths[key], `current ${basename}`)
    for (const revision of [SOURCE_BOOTSTRAP_COMMIT, 'HEAD']) {
      const result = spawnSync('git', ['-C', podcastDir, 'show', `${revision}:${rel}`], { maxBuffer: 64 * 1024 * 1024 })
      if (result.status !== 0) fail(`${basename} 缺 git ${revision} 歷史錨點`)
      let witness
      try { witness = JSON.parse(result.stdout.toString('utf8')) }
      catch { fail(`${basename} git ${revision} 歷史錨點 JSON 損壞`) }
      if (!Array.isArray(witness.entries) || !Array.isArray(current.entries)
        || current.entries.length < witness.entries.length
        || witness.entries.some((entry, index) => stableJson(entry) !== stableJson(current.entries[index]))) {
        fail(`${basename} 已登記 entries 不再以 git ${revision} 為前綴`)
      }
    }
  }
}

export function validateSourceCorrectionSemantics({ episodeKey, prior, old, oldReceipt, receipt, cohort }) {
  if (prior.scan_bytes_available !== false) {
    fail(`${episodeKey} 舊 scan bytes 未能重放，source correction 不得冒稱有原件`)
  }
  if (old.paired_admissible !== false || cohort.paired_admissible !== false
    || stableJson(old.evaluation_window) !== stableJson(cohort.issuance_contract?.evaluation_window)) {
    fail(`${episodeKey} correction 只能修無可計分部位及相同觀察窗`)
  }
  const sameActual = (left, right) => stableJson(left) === stableJson(right)
  for (const arm of ['a3_live', 'a2_shadow']) {
    const oldRoster = oldReceipt.strategy_cohort?.rosters?.[arm]
    const newRoster = receipt.strategy_cohort?.rosters?.[arm]
    if (!sameActual(oldRoster?.actual_selected_stock_ids, old.rosters?.[arm]?.actual_selected_stock_ids)
      || !sameActual(oldRoster?.ranked_stock_ids, old.rosters?.[arm]?.ranked_stock_ids)
      || !sameActual(oldRoster?.actual_selected_stock_ids, newRoster?.actual_selected_stock_ids)) {
      fail(`${episodeKey} source correction ${arm} 實際選取改變，不得沿用舊 cohort`)
    }
  }
  if (oldReceipt.strategy_cohort?.paired_admissible !== old.paired_admissible
    || receipt.strategy_cohort?.paired_admissible !== old.paired_admissible
    || oldReceipt.strategy_cohort?.paired_inadmissible_reason !== old.paired_inadmissible_reason
    || receipt.strategy_cohort?.paired_inadmissible_reason !== old.paired_inadmissible_reason
    || oldReceipt.strategy_cohort?.cohort_snapshot_sha256 !== old.cohort_snapshot_sha256
    || oldReceipt.strategy_cohort?.issuance_contract_sha256 !== old.issuance_contract_sha256
    || receipt.strategy_cohort?.issuance_contract_sha256 !== old.issuance_contract_sha256
    || stableJson(oldReceipt.strategy_cohort?.issuance_contract?.evaluation_window) !== stableJson(old.evaluation_window)
    || stableJson(old.policy_pins) !== stableJson(cohort.policy_pins)) {
    fail(`${episodeKey} source correction cohort eligibility/contract 改變，不得沿用舊 cohort`)
  }
}

function resolveVoidSourceCorrection({ paths, episodeDir, episodeKey, marker, receipt, cohort, sourceCorrectionLedger, allowPendingGitAnchor }) {
  const correctionPath = resolve(episodeDir, 'selection-source-correction.json')
  if (!existsSync(correctionPath)) return null
  const registered = (sourceCorrectionLedger ?? loadSourceCorrectionLedger(paths)).entries
    .find((entry) => entry.episode === episodeKey)
  if (!registered || registered.correction_sha256 !== shaFile(correctionPath)) {
    fail(`${episodeKey} source correction 未登記或 bytes 漂移；不得套用 overlay`)
  }
  const correction = readJson(correctionPath, `${episodeKey} source correction`)
  assertExactKeys(correction, [
    'contract_version', 'episode', 'status', 'corrected_at', 'prior', 'replacement',
  ], `${episodeKey} source correction`)
  if (correction.contract_version !== 'selection-source-correction-v1'
    || correction.episode !== episodeKey || correction.status !== 'VOID_SOURCE') {
    fail(`${episodeKey} source correction identity/status 不合法`)
  }
  assertExactKeys(correction.prior, [
    'finalization_path', 'finalization_sha256', 'scan_sha256', 'scan_bytes_available',
    'receipt_path', 'receipt_sha256', 'first_pass_gzip_path', 'first_pass_sha256',
  ], `${episodeKey} source correction prior`)
  assertExactKeys(correction.replacement, [
    'finalization_sha256', 'scan_sha256', 'receipt_sha256', 'first_pass_sha256',
  ], `${episodeKey} source correction replacement`)
  const correctedAt = Date.parse(correction.corrected_at)
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(correction.corrected_at)
    || !Number.isFinite(correctedAt)) fail(`${episodeKey} correction corrected_at 必須是真實 UTC 毫秒時間`)

  const cache = readJson(paths.cohortCache, 'registered A3/A2 cohort cache')
  const index = readJson(paths.cohortIndex, 'registered A3/A2 cohort index')
  if (!Array.isArray(cache.entries) || !Array.isArray(index.entries)) fail(`${episodeKey} correction 缺已登記 cohort/index`)
  const old = cache.entries.find((entry) => entry.episode === episodeKey)
  const oldIndex = index.entries.find((entry) => entry.selection_week_end === marker.selection_week_end)
  const projectedIndex = projectStrategyCohortIndex(cache).entries.find((entry) => entry.selection_week_end === marker.selection_week_end)
  if (!old || old.selection_week_end !== marker.selection_week_end
    || !oldIndex || stableJson(oldIndex) !== stableJson(projectedIndex)) {
    fail(`${episodeKey} correction 舊 cohort/index 不一致，不得套用 overlay`)
  }
  const registeredAt = Date.parse(registered.registered_at)
  const completedAt = Date.parse(marker.completed_at)
  const windowStart = Date.parse(`${old.evaluation_window.start}T00:00:00+08:00`)
  if (!Number.isFinite(registeredAt) || !Number.isFinite(completedAt) || !Number.isFinite(windowStart)
    || completedAt > correctedAt || correctedAt > registeredAt || registeredAt >= windowStart) {
    fail(`${episodeKey} correction 時序不是 marker.completed_at ≤ corrected_at ≤ registered_at < 觀察窗起點`)
  }
  const alreadyRegisteredOnDisk = loadSourceCorrectionLedger(paths).entries
    .some((entry) => entry.episode === episodeKey)
  if (alreadyRegisteredOnDisk || !allowPendingGitAnchor) {
    assertGitAnchoredSourceCorrection({ paths, episodeDir, episodeKey, old, oldIndex, correction })
  }
  if (correctedAt >= Date.parse(`${old.evaluation_window.start}T00:00:00+08:00`)) {
    fail(`${episodeKey} correction 只能在觀察窗前修無可計分部位；不得改事後成績`)
  }
  const prior = correction.prior
  const archive = (relativePath, label) => {
    if (typeof relativePath !== 'string' || !relativePath.startsWith('superseded/')
      || relativePath.split('/').some((segment) => segment === '..' || segment === '.')) {
      fail(`${episodeKey} ${label} 必須在同集 superseded/`)
    }
    const file = resolve(episodeDir, relativePath)
    assertRealFileContained(episodeDir, file, `${episodeKey} ${label}`)
    return file
  }
  const oldMarkerPath = archive(prior.finalization_path, 'old finalization')
  const oldReceiptPath = archive(prior.receipt_path, 'old receipt')
  const oldFirstPassPath = archive(prior.first_pass_gzip_path, 'old first-pass archive')
  const oldMarker = readJson(oldMarkerPath, `${episodeKey} old finalization`)
  const oldReceipt = readJson(oldReceiptPath, `${episodeKey} old receipt`)
  let oldFirstPassRaw
  try { oldFirstPassRaw = gunzipSync(readFileSync(oldFirstPassPath), { maxOutputLength: 32 * 1024 * 1024 }).toString('utf8') }
  catch (error) { fail(`${episodeKey} old first-pass gzip 無法解壓：${error.message}`) }
  if (shaFile(oldMarkerPath) !== prior.finalization_sha256
    || shaFile(oldReceiptPath) !== prior.receipt_sha256
    || sha256Text(oldFirstPassRaw) !== prior.first_pass_sha256
    || prior.finalization_sha256 !== old.finalization.sha256
    || prior.scan_sha256 !== old.scan.sha256
    || prior.receipt_sha256 !== old.receipt.sha256
    || prior.first_pass_sha256 !== old.first_pass.sha256
    || oldMarker.scan_sha256 !== prior.scan_sha256
    || oldMarker.receipt_sha256 !== prior.receipt_sha256
    || oldMarker.first_pass_sha256 !== prior.first_pass_sha256
    || oldMarker.selection_week_end !== marker.selection_week_end) {
    fail(`${episodeKey} source correction 舊版 SHA/index 錨點漂移`)
  }
  const replacement = correction.replacement
  if (replacement.finalization_sha256 !== shaFile(resolve(episodeDir, 'selection-finalization.json'))
    || replacement.scan_sha256 !== marker.scan_sha256
    || replacement.receipt_sha256 !== marker.receipt_sha256
    || replacement.first_pass_sha256 !== marker.first_pass_sha256) {
    fail(`${episodeKey} source correction 新版 finalization/SHA 漂移`)
  }
  validateSourceCorrectionSemantics({ episodeKey, prior, old, oldReceipt, receipt, cohort })
  return old
}

export function discoverCanonicalStrategyCohorts(podcastDir, { sourceCorrectionLedger = null, allowPendingGitAnchor = false } = {}) {
  const paths = canonicalEvaluationPaths(podcastDir)
  const registryPath = resolve(podcastDir, 'episode-registry.json')
  const registry = readJson(registryPath, 'episode registry')
  if (registry.schema_version !== 1 || !registry.episodes || typeof registry.episodes !== 'object') {
    fail('episode registry schema 不合法')
  }
  const entries = []
  for (const [episodeKey, record] of Object.entries(registry.episodes)) {
    const match = episodeKey.match(EPISODE)
    if (!match || record.slot_type !== 'fri') continue
    const episodeDir = resolve(podcastDir, episodeKey)
    const finalizationPath = resolve(episodeDir, 'selection-finalization.json')
    if (!existsSync(finalizationPath)) continue
    const scanPath = resolve(episodeDir, 'biaotai-scan.json')
    const receiptPath = resolve(episodeDir, 'selection-preflight.json')
    if (!existsSync(scanPath) || !existsSync(receiptPath)) {
      fail(`${episodeKey} canonical finalization 已存在但 scan/receipt 不完整`)
    }
    let contract
    try {
      contract = loadEpisodeContract({ podcastDir, episodeArg: episodeKey })
    } catch (error) {
      fail(`${episodeKey} canonical episode contract 無法驗證：${error.message}`)
    }
    const finalized = assertFinalization({
      episodeKey,
      contract,
      episodeDir,
      scanPath,
      receiptPath,
      finalizationPath,
    })
    const disposition = strategyCohortRegistrationDispositionFromAuthorities({
      episode: episodeKey,
      canonicalSlotType: contract.slotType,
      frozenSlotType: finalized.scan.episode_contract?.slot_type,
      selectionPolicy: finalized.scan.selection_policy,
    })
    if (!disposition.required) {
      if (finalized.receipt.strategy_cohort) {
        fail(`${episodeKey} 非 EP52+ A3 Friday 不得夾帶 strategy_cohort`)
      }
      continue
    }
    const cohort = validateStrategyCohortAuthority({
      podcastDir,
      scan: finalized.scan,
      receipt: finalized.receipt,
    })
    const projected = {
      episode: episodeKey,
      selection_week_end: finalized.marker.selection_week_end,
      selection_week_end_label: weekdayLabel(finalized.marker.selection_week_end),
      evaluation_window: cohort.issuance_contract.evaluation_window,
      finalization: refFrom(paths.cohortCache, finalizationPath),
      scan: refFrom(paths.cohortCache, scanPath),
      receipt: refFrom(paths.cohortCache, receiptPath),
      first_pass: refFrom(paths.cohortCache, finalized.firstPassPath),
      cohort_snapshot_sha256: cohort.cohort_snapshot_sha256,
      issuance_contract_sha256: cohort.issuance_contract_sha256,
      policy_pins: cohort.policy_pins,
      paired_admissible: cohort.paired_admissible,
      paired_inadmissible_reason: cohort.paired_inadmissible_reason,
      settlement: null,
      rosters: Object.fromEntries(['a3_live', 'a2_shadow'].map((arm) => [arm, {
        ranked_stock_ids: cohort.rosters[arm].ranked_stock_ids,
        actual_selected_stock_ids: cohort.rosters[arm].actual_selected_stock_ids,
        roster_sha256: sha256Object(cohort.rosters[arm].actual_selected_stock_ids),
      }])),
    }
    entries.push(resolveVoidSourceCorrection({
      paths, episodeDir, episodeKey, marker: finalized.marker,
      receipt: finalized.receipt, cohort, sourceCorrectionLedger, allowPendingGitAnchor,
    }) ?? projected)
  }
  entries.sort((left, right) => left.selection_week_end.localeCompare(right.selection_week_end))
  if (new Set(entries.map((entry) => entry.selection_week_end)).size !== entries.length) {
    fail('A3/A2 strategy cohort selection_week_end 重複；不得覆蓋 append-only identity')
  }
  return {
    contract_version: STRATEGY_COHORT_CACHE_VERSION,
    experiment_id: STRATEGY_COHORT_EXPERIMENT_ID,
    effective_episode: `ep${STRATEGY_COHORT_EFFECTIVE_EPISODE}`,
    discovery: {
      contract_version: DISCOVERY_VERSION,
      episode_registry_projection: finalizedCohortRegistryProjectionRef(
        paths.cohortCache,
        registryPath,
        registry,
        entries,
      ),
      generated_at: null,
    },
    entries,
  }
}

export function projectStrategyCohortIndex(cache) {
  if (
    cache?.contract_version !== STRATEGY_COHORT_CACHE_VERSION
    || cache.experiment_id !== STRATEGY_COHORT_EXPERIMENT_ID
    || cache.effective_episode !== `ep${STRATEGY_COHORT_EFFECTIVE_EPISODE}`
    || !Array.isArray(cache.entries)
  ) fail('A3/A2 strategy cohort cache contract 不合法')
  return {
    contract_version: STRATEGY_COHORT_INDEX_VERSION,
    experiment_id: STRATEGY_COHORT_EXPERIMENT_ID,
    effective_episode: cache.effective_episode,
    entries: cache.entries.map((entry) => ({
      selection_week_end: entry.selection_week_end,
      selection_week_end_label: entry.selection_week_end_label,
      canonical_authority_sha256: sha256Object({
        episode: entry.episode,
        selection_week_end: entry.selection_week_end,
        finalization: entry.finalization,
        scan: entry.scan,
        receipt: entry.receipt,
        first_pass: entry.first_pass,
        cohort_snapshot_sha256: entry.cohort_snapshot_sha256,
        issuance_contract_sha256: entry.issuance_contract_sha256,
        policy_pins: entry.policy_pins,
        paired_admissible: entry.paired_admissible,
        paired_inadmissible_reason: entry.paired_inadmissible_reason,
        settlement: entry.settlement,
        rosters: entry.rosters,
      }),
      receipt: entry.receipt,
      cohort_snapshot_sha256: entry.cohort_snapshot_sha256,
      issuance_contract_sha256: entry.issuance_contract_sha256,
      policy_pins: entry.policy_pins,
      paired_admissible: entry.paired_admissible,
      paired_inadmissible_reason: entry.paired_inadmissible_reason,
      settlement: entry.settlement,
      rosters: entry.rosters,
    })),
  }
}

export function projectEvaluationIndex(cache) {
  if (cache.contract_version !== CACHE_VERSION || cache.experiment_id !== EXPERIMENT_ID) {
    fail('canonical issuance cache contract 不合法')
  }
  return {
    contract_version: INDEX_VERSION,
    experiment_id: EXPERIMENT_ID,
    entries: cache.entries.map((entry) => ({
      selection_week_end: entry.selection_week_end,
      selection_week_end_label: entry.selection_week_end_label,
      canonical_authority_sha256: sha256Object({
        episode: entry.episode,
        selection_week_end: entry.selection_week_end,
        finalization: entry.finalization,
        scan: entry.scan,
        receipt: entry.receipt,
        first_pass: entry.first_pass,
        owner_exclusion: entry.owner_exclusion,
      }),
      receipt: entry.receipt,
      outcome: entry.outcome,
    })),
  }
}

export function assertCacheMatchesDiscovery(podcastDir) {
  const paths = canonicalEvaluationPaths(podcastDir)
  const discovered = discoverCanonicalIssuances(podcastDir)
  if (!existsSync(paths.cache)) fail('canonical issuance cache 缺失；空手填不得 PASS')
  const cache = readJson(paths.cache, 'canonical issuance cache')
  if (stableJson(cacheForDiscoveryComparison(cache)) !== stableJson(cacheForDiscoveryComparison(discovered))) {
    fail('issuance cache 與 episode registry/finalizations independent discovery 不一致')
  }
  return { paths, cache, cacheRaw: readFileSync(paths.cache, 'utf8'), discovered }
}

export function withLoopLock(paths, callback) {
  mkdirSync(paths.root, { recursive: true })
  let fd
  try {
    fd = openSync(paths.lock, 'wx', 0o600)
  } catch (error) {
    if (error.code === 'EEXIST') fail(`strategy evaluation loop lock 已存在：${paths.lock}`)
    throw error
  }
  try {
    return callback()
  } finally {
    if (fd !== undefined) closeSync(fd)
    if (existsSync(paths.lock)) unlinkSync(paths.lock)
  }
}

export async function withLoopLockAsync(paths, callback) {
  mkdirSync(paths.root, { recursive: true })
  let fd
  try {
    fd = openSync(paths.lock, 'wx', 0o600)
  } catch (error) {
    if (error.code === 'EEXIST') fail(`strategy evaluation loop lock 已存在：${paths.lock}`)
    throw error
  }
  try {
    return await callback()
  } finally {
    if (fd !== undefined) closeSync(fd)
    if (existsSync(paths.lock)) unlinkSync(paths.lock)
  }
}

export function atomicCasWrite(path, value, expectedRaw) {
  const current = existsSync(path) ? readFileSync(path, 'utf8') : null
  if (current !== expectedRaw) fail(`${path} CAS snapshot 漂移；拒絕覆寫`)
  mkdirSync(dirname(path), { recursive: true })
  const raw = `${stableJson(value)}\n`
  const temporary = `${path}.tmp-${process.pid}`
  writeFileSync(temporary, raw, { mode: 0o600 })
  const fd = openSync(temporary, 'r')
  fsyncSync(fd)
  closeSync(fd)
  renameSync(temporary, path)
  const parentFd = openSync(dirname(path), 'r')
  fsyncSync(parentFd)
  closeSync(parentFd)
  return raw
}

function restoreRawSnapshot(path, raw) {
  mkdirSync(dirname(path), { recursive: true })
  if (raw === null) {
    if (existsSync(path)) unlinkSync(path)
  } else {
    const temporary = `${path}.rollback-${process.pid}`
    writeFileSync(temporary, raw, { mode: 0o600 })
    const fd = openSync(temporary, 'r')
    fsyncSync(fd)
    closeSync(fd)
    renameSync(temporary, path)
  }
  const parentFd = openSync(dirname(path), 'r')
  fsyncSync(parentFd)
  closeSync(parentFd)
}

function transactionalCasBundle(writes, { testOnlyFailAfterCommit = null } = {}) {
  const staged = writes.map((write, index) => ({
    ...write,
    raw: `${stableJson(write.value)}\n`,
    temporary: `${write.path}.bundle-${process.pid}-${index}`,
  }))
  const committed = []
  try {
    for (const item of staged) {
      const current = existsSync(item.path) ? readFileSync(item.path, 'utf8') : null
      if (current !== item.expectedRaw) fail(`${item.path} bundle CAS snapshot 漂移；拒絕覆寫`)
      mkdirSync(dirname(item.path), { recursive: true })
      writeFileSync(item.temporary, item.raw, { mode: 0o600 })
      const fd = openSync(item.temporary, 'r')
      fsyncSync(fd)
      closeSync(fd)
    }
    for (const item of staged) {
      const current = existsSync(item.path) ? readFileSync(item.path, 'utf8') : null
      if (current !== item.expectedRaw) fail(`${item.path} bundle commit 前 snapshot 漂移`)
    }
    for (const [index, item] of staged.entries()) {
      renameSync(item.temporary, item.path)
      committed.push(item)
      if (testOnlyFailAfterCommit === index + 1) {
        throw new Error(`test-only injected bundle failure after commit ${index + 1}`)
      }
    }
    for (const parent of new Set(staged.map((item) => dirname(item.path)))) {
      const parentFd = openSync(parent, 'r')
      fsyncSync(parentFd)
      closeSync(parentFd)
    }
  } catch (error) {
    let rollbackError = null
    for (const item of [...committed].reverse()) {
      try {
        restoreRawSnapshot(item.path, item.expectedRaw)
      } catch (cause) {
        rollbackError ??= cause
      }
    }
    if (rollbackError) {
      fail(`transaction bundle 失敗且 rollback 失敗：${error.message}; rollback=${rollbackError.message}`)
    }
    throw error
  } finally {
    for (const item of staged) if (existsSync(item.temporary)) unlinkSync(item.temporary)
  }
  return Object.fromEntries(staged.map((item) => [item.path, item.raw]))
}

function immutableIssuanceProjection(entry) {
  return {
    episode: entry.episode,
    selection_week_end: entry.selection_week_end,
    evaluation_window: entry.evaluation_window,
    finalization: entry.finalization,
    scan: entry.scan,
    receipt: entry.receipt,
    first_pass: entry.first_pass,
    owner_exclusion: normalizeKnownImmutableRefMigration(entry),
  }
}

function assertRegisteredIssuancesAppendOnly(paths, discovered) {
  const discoveredByWeek = new Map(discovered.entries.map((entry) => [entry.selection_week_end, entry]))
  let registeredCache = null
  if (existsSync(paths.cache)) {
    registeredCache = readJson(paths.cache, 'existing canonical issuance cache')
    if (registeredCache.contract_version !== CACHE_VERSION || !Array.isArray(registeredCache.entries)) {
      fail('existing canonical issuance cache contract 不合法')
    }
    for (const existing of registeredCache.entries) {
      const next = discoveredByWeek.get(existing.selection_week_end)
      if (!next) fail(`已註冊 issuance 不得消失：${existing.selection_week_end}`)
      if (stableJson(immutableIssuanceProjection(existing)) !== stableJson(immutableIssuanceProjection(next))) {
        fail(`已註冊 issuance drift；append-once 拒絕重簽：${existing.selection_week_end}`)
      }
      if (existing.outcome && stableJson(existing.outcome) !== stableJson(next.outcome)) {
        fail(`已 pin outcome ref 不得漂移：${existing.selection_week_end}`)
      }
    }
  }
  const registeredByWeek = new Map((registeredCache?.entries ?? []).map((entry) => [entry.selection_week_end, entry]))
  const materialized = {
    ...discovered,
    entries: discovered.entries.map((next) => {
      const existing = registeredByWeek.get(next.selection_week_end)
      return existing ? { ...existing, outcome: next.outcome } : next
    }),
  }
  if (existsSync(paths.index)) {
    const current = loadAuthority(paths.index).index
    const projected = projectEvaluationIndex(materialized)
    const projectedByWeek = new Map(projected.entries.map((entry) => [entry.selection_week_end, entry]))
    for (const existing of current.entries) {
      const next = projectedByWeek.get(existing.selection_week_end)
      if (!next) fail(`已註冊 index issuance 不得消失：${existing.selection_week_end}`)
      if (
        existing.canonical_authority_sha256 !== next.canonical_authority_sha256
        || stableJson(existing.receipt) !== stableJson(next.receipt)
      ) fail(`已註冊 index authority drift；append-once 拒絕重簽：${existing.selection_week_end}`)
      if (existing.outcome && stableJson(existing.outcome) !== stableJson(next.outcome)) {
        fail(`已註冊 index outcome ref 不得漂移：${existing.selection_week_end}`)
      }
    }
  }
  return materialized
}

function assertRegisteredStrategyCohortsAppendOnly(paths, discovered) {
  let registered = null
  if (existsSync(paths.cohortCache)) {
    registered = readJson(paths.cohortCache, 'existing A3/A2 cohort cache')
    if (
      registered.contract_version !== STRATEGY_COHORT_CACHE_VERSION
      || registered.experiment_id !== STRATEGY_COHORT_EXPERIMENT_ID
      || !Array.isArray(registered.entries)
    ) fail('existing A3/A2 cohort cache contract 不合法')
    const discoveredByWeek = new Map(
      discovered.entries.map((entry) => [entry.selection_week_end, entry]),
    )
    for (const existing of registered.entries) {
      const next = discoveredByWeek.get(existing.selection_week_end)
      if (!next) fail(`已註冊 A3/A2 cohort 不得消失：${existing.selection_week_end}`)
      if (stableJson(existing) !== stableJson(next)) {
        fail(`已註冊 A3/A2 cohort drift；append-once 拒絕重簽：${existing.selection_week_end}`)
      }
    }
  }
  if (existsSync(paths.cohortIndex)) {
    const current = readJson(paths.cohortIndex, 'existing A3/A2 cohort index')
    const projected = projectStrategyCohortIndex(discovered)
    const projectedByWeek = new Map(
      projected.entries.map((entry) => [entry.selection_week_end, entry]),
    )
    for (const existing of current.entries ?? []) {
      const next = projectedByWeek.get(existing.selection_week_end)
      if (!next || stableJson(existing) !== stableJson(next)) {
        fail(`已註冊 A3/A2 cohort index drift：${existing.selection_week_end}`)
      }
    }
  }
  return discovered
}

function writeCombinedDiscoveryBundle(paths, discovered, cohorts, sourceCorrectionLedger, options = {}) {
  const effectiveCorrectionLedger = sourceCorrectionLedger ?? loadSourceCorrectionLedger(paths)
  const cacheBefore = existsSync(paths.cache) ? readFileSync(paths.cache, 'utf8') : null
  const indexBefore = existsSync(paths.index) ? readFileSync(paths.index, 'utf8') : null
  const cohortCacheBefore = existsSync(paths.cohortCache)
    ? readFileSync(paths.cohortCache, 'utf8')
    : null
  const cohortIndexBefore = existsSync(paths.cohortIndex)
    ? readFileSync(paths.cohortIndex, 'utf8')
    : null
  const sourceCorrectionsBefore = existsSync(paths.sourceCorrections)
    ? readFileSync(paths.sourceCorrections, 'utf8')
    : null
  const materialized = assertRegisteredIssuancesAppendOnly(paths, discovered)
  const materializedCohorts = assertRegisteredStrategyCohortsAppendOnly(paths, cohorts)
  const writes = [
    { path: paths.index, value: projectEvaluationIndex(materialized), expectedRaw: indexBefore },
    { path: paths.cache, value: materialized, expectedRaw: cacheBefore },
    {
      path: paths.cohortIndex,
      value: projectStrategyCohortIndex(materializedCohorts),
      expectedRaw: cohortIndexBefore,
    },
    { path: paths.cohortCache, value: materializedCohorts, expectedRaw: cohortCacheBefore },
  ]
  if (effectiveCorrectionLedger.entries.length || sourceCorrectionsBefore !== null) {
    const previous = loadSourceCorrectionLedger(paths)
    if (stableJson(previous.entries) !== stableJson(effectiveCorrectionLedger.entries.slice(0, previous.entries.length))) {
      fail('A3/A2 source correction ledger append-only 漂移')
    }
    writes.push({ path: paths.sourceCorrections, value: effectiveCorrectionLedger, expectedRaw: sourceCorrectionsBefore })
  }
  return transactionalCasBundle(writes, options)
}

function writeDiscoveryBundleWithAsOf({
  paths,
  discovered,
  cohorts,
  sourceCorrectionLedger,
  asOfDate,
  todayDate,
  bundleOptions = {},
}) {
  const indexBefore = existsSync(paths.index) ? readFileSync(paths.index, 'utf8') : null
  const cacheBefore = existsSync(paths.cache) ? readFileSync(paths.cache, 'utf8') : null
  const cohortIndexBefore = existsSync(paths.cohortIndex)
    ? readFileSync(paths.cohortIndex, 'utf8')
    : null
  const cohortCacheBefore = existsSync(paths.cohortCache)
    ? readFileSync(paths.cohortCache, 'utf8')
    : null
  const sourceCorrectionsBefore = existsSync(paths.sourceCorrections)
    ? readFileSync(paths.sourceCorrections, 'utf8')
    : null
  writeCombinedDiscoveryBundle(paths, discovered, cohorts, sourceCorrectionLedger, bundleOptions)
  try {
    // This second gate intentionally reads the newly registered index/cache.
    // A marker-only crash recovery therefore cannot bypass a newer selection.
    assertOperationalAsOf(paths, asOfDate, todayDate)
    return discovered
  } catch (error) {
    let rollbackError = null
    for (const [path, raw] of [
      [paths.cohortCache, cohortCacheBefore],
      [paths.cohortIndex, cohortIndexBefore],
      [paths.sourceCorrections, sourceCorrectionsBefore],
      [paths.cache, cacheBefore],
      [paths.index, indexBefore],
    ]) {
      try {
        restoreRawSnapshot(path, raw)
      } catch (cause) {
        rollbackError ??= cause
      }
    }
    if (rollbackError) {
      fail(`issuance registration monotonic gate 失敗且 rollback 失敗：${error.message}; rollback=${rollbackError.message}`)
    }
    throw error
  }
}

export function registerCanonicalIssuances(podcastDir, options = {}) {
  const paths = canonicalEvaluationPaths(podcastDir)
  return withLoopLock(paths, () => {
    const { asOfDate, todayDate = taipeiToday(), ...bundleOptions } = options
    const sourceCorrectionLedger = prepareSourceCorrectionLedger(paths, podcastDir)
    const discovered = discoverCanonicalIssuances(podcastDir)
    const cohorts = discoverCanonicalStrategyCohorts(podcastDir, { sourceCorrectionLedger, allowPendingGitAnchor: true })
    const operationalAsOfDate = asOfDate ?? resolveCanonicalOperationalAsOf(
      paths,
      [...discovered.entries, ...cohorts.entries],
    )
    return writeDiscoveryBundleWithAsOf({
      paths,
      discovered,
      cohorts,
      sourceCorrectionLedger,
      asOfDate: operationalAsOfDate,
      todayDate,
      bundleOptions,
    })
  })
}

export function collectorSha256(path) {
  if (!existsSync(path)) fail(`collector source 不存在：${path}`)
  return createHash('sha256').update(readFileSync(path)).digest('hex')
}

function isoWeekdays(start, end) {
  const days = []
  const current = new Date(`${start}T00:00:00Z`)
  const last = new Date(`${end}T00:00:00Z`)
  if (Number.isNaN(current.getTime()) || Number.isNaN(last.getTime()) || last < current) fail('evaluation window 日期不合法')
  while (current <= last) {
    if (![0, 6].includes(current.getUTCDay())) days.push(current.toISOString().slice(0, 10))
    current.setUTCDate(current.getUTCDate() + 1)
  }
  return days
}

function canonicalRequest({ date, provider, dataset, url, cacheKey, stockId = null, eventDate = null }) {
  return {
    date,
    provider,
    dataset,
    url,
    cache_key: cacheKey,
    stock_id: stockId,
    event_date: eventDate,
  }
}

function requestSort(left, right) {
  const key = (row) => `${row.request.date}:${row.request.provider}:${row.request.dataset}:${row.request.stock_id ?? ''}`
  return key(left).localeCompare(key(right))
}

function rawRefFor(sourcePath, podcastDir, rawSha256) {
  if (!HEX64.test(rawSha256 ?? '')) fail('official fetch 缺 raw_sha256')
  const dataRoot = resolve(podcastDir, 'data')
  const rawRoot = resolve(dataRoot, 'raw')
  const rawPath = resolve(rawRoot, `${rawSha256}.json`)
  assertRealDirectoryContained(dataRoot, rawRoot, 'official raw root')
  const rawReal = assertRealFileContained(rawRoot, rawPath, 'official content-addressed raw')
  if (shaFile(rawReal) !== rawSha256) fail(`content-addressed raw 不存在或 hash 不符：${rawSha256}`)
  return { path: relative(dirname(sourcePath), rawPath), sha256: rawSha256 }
}

async function collectRequest({ descriptor, sourcePath, podcastDir, fetcher }) {
  const requestSha256 = sha256Object(descriptor)
  try {
    // Settlement is an authoritative result, not a convenience read. A date-keyed
    // cache may have been populated before close, so every first collection attempt
    // re-fetches official bytes and then pins the returned content hash.
    const response = await fetcher(descriptor.url, descriptor.cache_key, { forceRefresh: true })
    return {
      ok: true,
      json: response.json,
      record: {
        request: descriptor,
        request_sha256: requestSha256,
        response: rawRefFor(sourcePath, podcastDir, response.raw_sha256),
      },
    }
  } catch (error) {
    if (error instanceof EvaluationContractError) throw error
    return {
      ok: false,
      record: {
        request: descriptor,
        request_sha256: requestSha256,
        reason_code: 'SOURCE_FETCH_FAILED',
      },
    }
  }
}

function findTwseDetailRequests(payload, baseline, endDate) {
  const fields = payload?.fields ?? []
  const exact = (name) => fields.findIndex((field) => String(field).replace(/[\s　]/g, '') === name.replace(/[\s　]/g, ''))
  const dateIndex = exact('資料日期')
  const codeIndex = exact('股票代號')
  const kindIndex = exact('權/息')
  const detailIndex = exact('詳細資料')
  if ([dateIndex, codeIndex, kindIndex, detailIndex].some((index) => index < 0)) return []
  const rows = []
  for (const row of payload?.data ?? []) {
    if (!String(row[kindIndex] ?? '').includes('權')) continue
    const digits = String(row[dateIndex] ?? '').replace(/[^0-9]/g, '')
    if (!/^\d{7}$/.test(digits)) continue
    const date = `${Number(digits.slice(0, 3)) + 1911}-${digits.slice(3, 5)}-${digits.slice(5, 7)}`
    const stockId = String(row[codeIndex] ?? '').trim()
    if (date <= baseline || date > endDate || !/^\d{4}$/.test(stockId)) continue
    const parts = String(row[detailIndex] ?? '').replace(/[^\w,.-]/g, '').split(',')
    if (parts.length !== 2 || !parts[0] || !parts[1]) fail(`TWSE TWT49U detail key 不合法：${stockId}:${date}`)
    rows.push({ stockId, date, key: parts })
  }
  return rows.sort((left, right) => left.stockId.localeCompare(right.stockId) || left.date.localeCompare(right.date))
}

export async function collectCanonicalMarketRequests({
  podcastDir,
  sourcePath,
  adapted,
  fetcher = fetchOfficial,
}) {
  const successful = []
  const failed = []
  const accept = async (descriptor) => {
    const result = await collectRequest({ descriptor, sourcePath, podcastDir, fetcher })
    ;(result.ok ? successful : failed).push(result.record)
    return result
  }
  for (const date of isoWeekdays(adapted.selectionWeekEnd, adapted.evaluationWindow.end)) {
    const ymd = date.replaceAll('-', '')
    await accept(canonicalRequest({
      date,
      provider: 'TWSE',
      dataset: 'TWSE_MI_INDEX',
      url: `https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=${ymd}&type=ALLBUT0999&response=json`,
      cacheKey: `strategy_eval_twse_${ymd}`,
    }))
    await accept(canonicalRequest({
      date,
      provider: 'TPEX',
      dataset: 'TPEX_DAILY_QUOTES',
      url: `https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes?date=${encodeURIComponent(date.replaceAll('-', '/'))}&response=json`,
      cacheKey: `strategy_eval_tpex_${ymd}`,
    }))
  }
  const startYmd = adapted.selectionWeekEnd.replaceAll('-', '')
  const endYmd = adapted.evaluationWindow.end.replaceAll('-', '')
  const twseActions = await accept(canonicalRequest({
    date: adapted.evaluationWindow.end,
    provider: 'TWSE',
    dataset: 'TWSE_TWT49U',
    url: `https://www.twse.com.tw/rwd/zh/exRight/TWT49U?startDate=${startYmd}&endDate=${endYmd}&response=json`,
    cacheKey: `strategy_eval_twse_exright_${startYmd}_${endYmd}`,
  }))
  await accept(canonicalRequest({
    date: adapted.evaluationWindow.end,
    provider: 'TPEX',
    dataset: 'TPEX_EXRIGHT_PREPOST',
    url: 'https://www.tpex.org.tw/openapi/v1/tpex_exright_prepost',
    cacheKey: 'strategy_eval_tpex_exright_prepost',
  }))
  if (twseActions.ok) {
    for (const detail of findTwseDetailRequests(
      twseActions.json,
      adapted.selectionWeekEnd,
      adapted.evaluationWindow.end,
    )) {
      await accept(canonicalRequest({
        date: adapted.evaluationWindow.end,
        provider: 'TWSE',
        dataset: 'TWSE_TWT49U_DETAIL',
        url: `https://www.twse.com.tw/rwd/zh/exRight/TWT49UDetail?STK_NO=${detail.key[0]}&T1=${detail.key[1]}&response=json`,
        cacheKey: `strategy_eval_twse_exright_detail_${detail.key[0]}_${detail.key[1]}`,
        stockId: detail.stockId,
        eventDate: detail.date,
      }))
    }
  }
  const ledgerPath = resolve(podcastDir, 'data/tpex-corporate-actions.json')
  if (existsSync(ledgerPath)) {
    const ledgerReal = assertRealFileContained(resolve(podcastDir, 'data'), ledgerPath, 'TPEx corporate-action ledger')
    const descriptor = canonicalRequest({
      date: adapted.evaluationWindow.end,
      provider: 'LOCAL_CANONICAL',
      dataset: 'TPEX_CORPORATE_ACTION_LEDGER',
      url: 'local:data/tpex-corporate-actions.json',
      cacheKey: null,
    })
    successful.push({
      request: descriptor,
      request_sha256: sha256Object(descriptor),
      response: { path: relative(dirname(sourcePath), ledgerPath), sha256: shaFile(ledgerReal) },
    })
  }
  successful.sort(requestSort)
  failed.sort(requestSort)
  return { requests: successful, failed_requests: failed }
}

function immutableJsonWrite(path, value) {
  const raw = `${stableJson(value)}\n`
  if (existsSync(path)) {
    if (readFileSync(path, 'utf8') !== raw) fail(`append-only artifact 已存在但 bytes 不同：${path}`)
    return raw
  }
  return atomicCasWrite(path, value, null)
}

function immutableBytesWrite(path, bytes) {
  if (existsSync(path)) {
    if (!readFileSync(path).equals(bytes)) fail(`immutable bytes artifact 已存在但內容不同：${path}`)
    return
  }
  mkdirSync(dirname(path), { recursive: true })
  const temporary = `${path}.tmp-${process.pid}`
  writeFileSync(temporary, bytes, { mode: 0o600 })
  const fd = openSync(temporary, 'r')
  fsyncSync(fd)
  closeSync(fd)
  renameSync(temporary, path)
  const parentFd = openSync(dirname(path), 'r')
  fsyncSync(parentFd)
  closeSync(parentFd)
}

function failureAttemptPaths(paths, episode, week) {
  return Array.from({ length: MAX_COLLECTION_ATTEMPTS }, (_, index) => (
    resolve(paths.failures, `${week}-${episode}-attempt-${index + 1}.json`)
  ))
}

function priorFailure(paths, episode, adapted) {
  const attempts = failureAttemptPaths(paths, episode, adapted.selectionWeekEnd)
  let last = null
  for (const [index, path] of attempts.entries()) {
    if (!existsSync(path)) break
    const attempt = index + 1
    const expectedRealPath = assertRealFileContained(
      paths.failures,
      path,
      `coverage failure attempt ${attempt}`,
    )
    const raw = readFileSync(expectedRealPath, 'utf8')
    const failure = readJson(expectedRealPath, `coverage failure attempt ${attempt}`)
    const formal = validateCoverageFailureRecord({
      failure,
      raw,
      path: expectedRealPath,
      adapted,
      expectedAttempt: attempt,
      expectedPath: expectedRealPath,
      previous: last
        ? { failure: last.value, raw: last.raw, path: last.path }
        : null,
    })
    last = { path: formal.path, raw: formal.raw, value: formal.failure }
  }
  return last
}

function baselineVerdict(excessPp) {
  if (excessPp > 2) return '中'
  if (excessPp >= -2) return '平手'
  return '失準'
}

function outcomeFromSource({ adapted, sourcePath, source }) {
  const byStock = new Map(source.results.map((row) => [row.stock_id, row]))
  const rosters = Object.fromEntries(['a2_live', 'a1_shadow'].map((arm) => [arm, {
    roster_sha256: adapted.rosters[arm].roster_sha256,
    results: source.status === 'COMPLETE'
      ? adapted.rosters[arm].actual_selected_stock_ids.map((stockId) => ({
          stock_id: stockId,
          baseline_verdict: baselineVerdict(byStock.get(stockId).excess_pp),
          excess_pp: byStock.get(stockId).excess_pp,
        }))
      : [],
  }]))
  const outcomePath = sourcePath.replace(/-union-total-returns\.json$/, '.json').replace('/sources/', '/outcomes/')
  const sourceRefs = [{
    role: 'union_total_returns',
    path: relative(dirname(outcomePath), sourcePath),
    sha256: sha256Text(`${stableJson(source)}\n`),
  }]
  const outcome = {
    contract_version: OUTCOME_VERSION,
    experiment_id: adapted.experimentId,
    selection_week_end: adapted.selectionWeekEnd,
    experiment_snapshot_sha256: adapted.experimentSnapshotSha256,
    issuance_contract_sha256: adapted.issuanceContractSha256,
    benchmark: adapted.benchmark,
    evaluation_window: adapted.evaluationWindow,
    source_refs: sourceRefs,
    outcome_source_proof_sha256: null,
    status: source.status,
    incomplete_reason: source.status === 'INCOMPLETE' ? 'typed_coverage_failure' : null,
    rosters,
  }
  outcome.outcome_source_proof_sha256 = sha256Object({
    experiment_snapshot_sha256: adapted.experimentSnapshotSha256,
    issuance_contract_sha256: adapted.issuanceContractSha256,
    benchmark: adapted.benchmark,
    evaluation_window: adapted.evaluationWindow,
    rosters: Object.fromEntries(['a2_live', 'a1_shadow'].map((arm) => [arm, rosters[arm].roster_sha256])),
    source_refs: sourceRefs,
  })
  return { outcomePath, outcome }
}

export async function produceCanonicalOutcome({
  podcastDir,
  paths,
  episode,
  adapted,
  asOfDate,
  fetcher = fetchOfficial,
}) {
  const generated = outcomePaths(paths, episode, adapted.selectionWeekEnd)
  if (existsSync(generated.outcome)) return { status: 'EXISTS', path: generated.outcome }
  for (const directory of [paths.sources, paths.outcomes, paths.failures, paths.collectors]) {
    mkdirSync(directory, { recursive: true })
  }
  const collectorPath = new URL('./strategy-evaluation-loop.mjs', import.meta.url).pathname
  const collectorBytes = readFileSync(collectorPath)
  const collectorDigest = createHash('sha256').update(collectorBytes).digest('hex')
  const collectorSnapshotPath = resolve(paths.collectors, `${collectorDigest}.mjs`)
  immutableBytesWrite(collectorSnapshotPath, collectorBytes)
  const collector = {
    path: relative(dirname(generated.source), collectorSnapshotPath),
    sha256: collectorDigest,
  }
  const collected = await collectCanonicalMarketRequests({
    podcastDir,
    sourcePath: generated.source,
    adapted,
    fetcher,
  })
  const skeleton = {
    contract_version: MARKET_SOURCE_VERSION,
    experiment_id: adapted.experimentId,
    selection_week_end: adapted.selectionWeekEnd,
    benchmark: adapted.benchmark,
    evaluation_window: adapted.evaluationWindow,
    status: 'INCOMPLETE',
    collector,
    requests: collected.requests,
    failed_requests: collected.failed_requests,
    trading_day_coverage: {},
    corporate_actions: [],
    failure_receipt: null,
    results: [],
  }
  const computed = deriveUnionReturnSource(skeleton, adapted, generated.source, { validateDeclared: false })
  skeleton.trading_day_coverage = computed.coverage
  skeleton.corporate_actions = computed.actionEvents
  skeleton.results = computed.results
  skeleton.status = computed.coverage.complete ? 'COMPLETE' : 'INCOMPLETE'
  if (!computed.coverage.complete) {
    const previous = priorFailure(paths, episode, adapted)
    if (previous?.value.terminal) fail('terminal failure receipt 已存在但 outcome 缺失')
    if (previous?.value.next_retry_not_before && asOfDate < previous.value.next_retry_not_before) {
      throw new EvaluationRetryPendingError(`next retry not before ${previous.value.next_retry_not_before}`)
    }
    const attempt = (previous?.value.attempt ?? 0) + 1
    const deadlineDate = dateAdd(adapted.evaluationWindow.end, DEADLINE_DAYS_AFTER_WINDOW)
    const terminal = expectedCoverageFailureTerminal(attempt, asOfDate, deadlineDate)
    const receipt = {
      contract_version: FAILURE_VERSION,
      experiment_id: adapted.experimentId,
      selection_week_end: adapted.selectionWeekEnd,
      evaluation_window_sha256: sha256Object(adapted.evaluationWindow),
      attempt,
      max_attempts: MAX_COLLECTION_ATTEMPTS,
      attempted_on: asOfDate,
      deadline_date: deadlineDate,
      next_retry_not_before: terminal ? null : dateAdd(asOfDate, 1),
      terminal,
      reason_codes: [...computed.coverage.failure_reason_codes].sort(),
      coverage_sha256: sha256Object(computed.coverage),
      previous_receipt_sha256: previous ? sha256Text(previous.raw) : null,
    }
    const failurePath = failureAttemptPaths(paths, episode, adapted.selectionWeekEnd)[attempt - 1]
    immutableJsonWrite(failurePath, receipt)
    if (!terminal) throw new EvaluationRetryPendingError(`coverage retry ${attempt}/${MAX_COLLECTION_ATTEMPTS} scheduled`)
    skeleton.failure_receipt = {
      path: relative(dirname(generated.source), failurePath),
      sha256: sha256Text(`${stableJson(receipt)}\n`),
    }
  }
  immutableJsonWrite(generated.source, skeleton)
  const built = outcomeFromSource({ adapted, sourcePath: generated.source, source: skeleton })
  immutableJsonWrite(built.outcomePath, built.outcome)
  return { status: skeleton.status, path: built.outcomePath }
}

function resolveCacheRef(cachePath, ref) {
  return isAbsolute(ref.path) ? resolve(ref.path) : resolve(dirname(cachePath), ref.path)
}

function sameSet(left, right) {
  return stableJson([...left].sort()) === stableJson([...right].sort())
}

async function produceAllDue({ podcastDir, paths, cache, asOfDate, fetcher }) {
  const pending = []
  for (const entry of cache.entries) {
    const receiptPath = resolveCacheRef(paths.cache, entry.receipt)
    const receipt = readJson(receiptPath, `${entry.episode} issuance receipt`)
    const adapted = adaptUnionReceipt(receipt, entry.selection_week_end)
    const windowEnd = adapted.evaluationWindow?.end
    if (!windowEnd || windowEnd > asOfDate || adapted.ownerExcluded || adapted.legacyWeekVoid || !adapted.pairedAdmissible) continue
    if (sameSet(
      adapted.rosters.a2_live.actual_selected_stock_ids,
      adapted.rosters.a1_shadow.actual_selected_stock_ids,
    )) continue
    try {
      await produceCanonicalOutcome({ podcastDir, paths, episode: entry.episode, adapted, asOfDate, fetcher })
    } catch (error) {
      if (!(error instanceof EvaluationRetryPendingError)) throw error
      pending.push({ episode: entry.episode, selection_week_end: entry.selection_week_end, reason: error.message })
    }
  }
  return pending
}

function writeDiscoveryCaches(paths, discovered, cohorts) {
  writeCombinedDiscoveryBundle(paths, discovered, cohorts)
}

function appendMissingRows(paths, asOfDate) {
  const authority = { index: projectEvaluationIndex(readJson(paths.cache, 'issuance cache')) }
  const expected = rebuildRowsFromAuthority(paths.index, authority, asOfDate)
  let ledger = readLedger(paths.ledger)
  for (let index = 0; index < ledger.rows.length; index += 1) {
    if (stableJson(ledger.rows[index]) !== stableJson(expected[index])) fail(`既有 canonical ledger row ${index + 1} 與 authority 不一致`)
  }
  while (ledger.rows.length < expected.length) {
    const next = expected[ledger.rows.length]
    appendEvaluationRow(paths.ledger, next, ledger.raw)
    ledger = readLedger(paths.ledger)
  }
  return ledger
}

export function checkCanonicalIssuanceRegistrationState(podcastDir, asOfDate) {
  assertIsoDate(asOfDate, 'canonical issuance check as-of')
  assertHistoricalCohortPrefix(canonicalEvaluationPaths(podcastDir))
  const { paths, cache, cacheRaw } = assertCacheMatchesDiscovery(podcastDir)
  if (!existsSync(paths.index)) fail('canonical projected issuance index 缺失')
  const expectedIndexRaw = `${stableJson(projectEvaluationIndex(cache))}\n`
  if (readFileSync(paths.index, 'utf8') !== expectedIndexRaw) fail('issuance index cache 與 independent discovery projection 不一致')
  const verified = verifyLedgerAgainstAuthority({ indexPath: paths.index, ledgerPath: paths.ledger, asOfDate })
  const discoveredCohorts = discoverCanonicalStrategyCohorts(podcastDir)
  if (!existsSync(paths.cohortCache) || !existsSync(paths.cohortIndex)) {
    fail('A3/A2 prospective cohort cache/index 缺失')
  }
  const cohortCacheRaw = readFileSync(paths.cohortCache, 'utf8')
  const cohortIndexRaw = readFileSync(paths.cohortIndex, 'utf8')
  if (cohortCacheRaw !== `${stableJson(discoveredCohorts)}\n`) {
    fail('A3/A2 cohort cache 與 independent finalization discovery 不一致')
  }
  if (cohortIndexRaw !== `${stableJson(projectStrategyCohortIndex(discoveredCohorts))}\n`) {
    fail('A3/A2 cohort index 與 independent discovery projection 不一致')
  }
  if (readFileSync(paths.cache, 'utf8') !== cacheRaw) fail('checker 執行期間 issuance cache snapshot 漂移')
  const after = discoverCanonicalIssuances(podcastDir)
  if (stableJson(cacheForDiscoveryComparison(after)) !== stableJson(cacheForDiscoveryComparison(cache))) {
    fail('checker 執行期間 canonical finalizations snapshot 漂移')
  }
  const cohortsAfter = discoverCanonicalStrategyCohorts(podcastDir)
  if (stableJson(cohortsAfter) !== stableJson(discoveredCohorts)) {
    fail('checker 執行期間 A3/A2 cohort finalizations snapshot 漂移')
  }
  return {
    paths,
    cache,
    rows: verified.ledger.rows,
    ledgerRaw: verified.ledger.raw,
    expectedIndexRaw,
    cohorts: discoveredCohorts,
  }
}

export function checkCanonicalEvaluationState(podcastDir, asOfDate) {
  const registered = checkCanonicalIssuanceRegistrationState(podcastDir, asOfDate)
  const { paths, cache, rows, ledgerRaw, expectedIndexRaw } = registered
  if (!existsSync(paths.report)) fail('canonical strategy evaluation report 缺失；report 不得 optional')
  const expectedReport = buildReport({
    rows,
    asOfDate,
    indexPath: paths.index,
    indexSha256: sha256Text(expectedIndexRaw),
    ledgerPath: paths.ledger,
    ledgerRaw,
  })
  validateReport(readJson(paths.report, 'canonical strategy evaluation report'), expectedReport)
  return { paths, cache, rows, report: expectedReport }
}

export function taipeiToday(now = new Date()) {
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) fail('today clock 必須是有效 Date')
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Taipei',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now)
  const map = Object.fromEntries(parts.map((part) => [part.type, part.value]))
  return `${map.year}-${map.month}-${map.day}`
}

function canonicalOperationalAnchors(paths, discoveredEntries = []) {
  const anchors = []
  if (existsSync(paths.report)) {
    const report = readJson(paths.report, 'canonical strategy evaluation report')
    assertIsoDate(report.as_of_date, 'canonical report.as_of_date')
    anchors.push({ source: 'report', date: report.as_of_date })
  }
  if (existsSync(paths.index)) {
    const index = loadAuthority(paths.index).index
    for (const entry of index.entries) {
      anchors.push({ source: 'index', date: entry.selection_week_end })
    }
  }
  if (existsSync(paths.cache)) {
    const cache = readJson(paths.cache, 'canonical issuance cache')
    if (cache.contract_version !== CACHE_VERSION || !Array.isArray(cache.entries)) {
      fail('canonical issuance cache contract 不合法')
    }
    for (const entry of cache.entries) {
      assertIsoDate(entry.selection_week_end, 'issuance cache selection_week_end')
      anchors.push({ source: 'issuance-cache', date: entry.selection_week_end })
    }
  }
  if (existsSync(paths.cohortIndex)) {
    const index = readJson(paths.cohortIndex, 'A3/A2 cohort index')
    for (const entry of index.entries ?? []) {
      assertIsoDate(entry.selection_week_end, 'A3/A2 cohort index selection_week_end')
      anchors.push({ source: 'a3-a2-cohort-index', date: entry.selection_week_end })
    }
  }
  if (existsSync(paths.cohortCache)) {
    const cache = readJson(paths.cohortCache, 'A3/A2 cohort cache')
    for (const entry of cache.entries ?? []) {
      assertIsoDate(entry.selection_week_end, 'A3/A2 cohort cache selection_week_end')
      anchors.push({ source: 'a3-a2-cohort-cache', date: entry.selection_week_end })
    }
  }
  if (existsSync(paths.failures)) {
    for (const name of readdirSync(paths.failures).sort()) {
      if (!/^\d{4}-\d{2}-\d{2}-ep[1-9]\d*-attempt-[1-3]\.json$/.test(name)) continue
      const failure = readJson(resolve(paths.failures, name), `canonical failure ${name}`)
      assertIsoDate(failure.attempted_on, `canonical failure ${name}.attempted_on`)
      anchors.push({ source: `failure:${name}`, date: failure.attempted_on })
    }
  }
  for (const entry of discoveredEntries) {
    assertIsoDate(entry?.selection_week_end, 'discovery selection_week_end')
    anchors.push({ source: 'discovery', date: entry.selection_week_end })
  }
  return anchors
}

function latestCanonicalOperationalAnchor(paths, discoveredEntries = []) {
  return canonicalOperationalAnchors(paths, discoveredEntries).sort((left, right) => (
    right.date.localeCompare(left.date) || left.source.localeCompare(right.source)
  ))[0]
}

export function resolveCanonicalOperationalAsOf(paths, discoveredEntries = []) {
  const latest = latestCanonicalOperationalAnchor(paths, discoveredEntries)
  if (!latest) fail('canonical issuance registration 找不到 operational as-of anchor')
  return latest.date
}

export function assertOperationalAsOf(paths, asOfDate, todayDate = taipeiToday()) {
  assertIsoDate(asOfDate, '--as-of')
  assertIsoDate(todayDate, 'Asia/Taipei today')
  if (asOfDate > todayDate) {
    fail(`--as-of ${asOfDate} 晚於 Asia/Taipei today ${todayDate}；禁止 future settle`)
  }
  const latest = latestCanonicalOperationalAnchor(paths)
  if (latest && asOfDate < latest.date) {
    fail(`--as-of ${asOfDate} 早於 canonical ${latest.source} as-of ${latest.date}；禁止時間倒退`)
  }
  return { todayDate, latest: latest ?? null }
}

export async function runAutomaticEvaluationLoop({
  podcastDir,
  asOfDate,
  dryRun = false,
  fetcher = fetchOfficial,
  todayDate = taipeiToday(),
}) {
  const paths = canonicalEvaluationPaths(podcastDir)
  assertOperationalAsOf(paths, asOfDate, todayDate)
  const initial = discoverCanonicalIssuances(podcastDir)
  const initialCohorts = discoverCanonicalStrategyCohorts(podcastDir)
  if (dryRun) {
    const due = initial.entries.filter((entry) => {
      if (!entry.evaluation_window) return entry.selection_week_end <= asOfDate
      return entry.evaluation_window.end <= asOfDate
    })
    return {
      status: 'DRY_RUN',
      discovered: initial.entries.length,
      prospective_cohorts: initialCohorts.entries.length,
      due: due.map((entry) => entry.selection_week_end),
      writes: 0,
    }
  }
  return withLoopLockAsync(paths, async () => {
    assertOperationalAsOf(paths, asOfDate, todayDate)
    const lockedInitial = discoverCanonicalIssuances(podcastDir)
    const lockedCohorts = discoverCanonicalStrategyCohorts(podcastDir)
    writeDiscoveryBundleWithAsOf({
      paths,
      discovered: lockedInitial,
      cohorts: lockedCohorts,
      asOfDate,
      todayDate,
    })
    const pending = await produceAllDue({ podcastDir, paths, cache: lockedInitial, asOfDate, fetcher })
    const refreshed = discoverCanonicalIssuances(podcastDir)
    const refreshedCohorts = discoverCanonicalStrategyCohorts(podcastDir)
    writeDiscoveryCaches(paths, refreshed, refreshedCohorts)
    if (pending.length) throw new EvaluationRetryPendingError(`official coverage retry pending: ${stableJson(pending)}`)
    const ledger = appendMissingRows(paths, asOfDate)
    const indexRaw = readFileSync(paths.index, 'utf8')
    const report = buildReport({
      rows: ledger.rows,
      asOfDate,
      indexPath: paths.index,
      indexSha256: sha256Text(indexRaw),
      ledgerPath: paths.ledger,
      ledgerRaw: ledger.raw,
    })
    const reportBefore = existsSync(paths.report) ? readFileSync(paths.report, 'utf8') : null
    atomicCasWrite(paths.report, report, reportBefore)
    const checked = checkCanonicalEvaluationState(podcastDir, asOfDate)
    return {
      status: 'PASS',
      discovered: refreshed.entries.length,
      settled: checked.rows.length,
      informative: checked.report.n_informative,
      prospective_cohorts: refreshedCohorts.entries.length,
    }
  })
}
