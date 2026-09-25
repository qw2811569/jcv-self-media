import assert from 'node:assert/strict'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import test from 'node:test'
import { gzipSync } from 'node:zlib'

import {
  canonicalEvaluationPaths,
  checkCanonicalEvaluationState,
  checkCanonicalIssuanceRegistrationState,
  discoverCanonicalIssuances,
  discoverCanonicalStrategyCohorts,
  assertOperationalAsOf,
  projectEvaluationIndex,
  produceCanonicalOutcome,
  registerCanonicalIssuances,
  resolveCanonicalOperationalAsOf,
  runAutomaticEvaluationLoop,
  selectionExperimentRegistrationDisposition,
  strategyCohortRegistrationDisposition,
  strategyCohortRegistrationDispositionFromAuthorities,
  taipeiToday,
  validateSourceCorrectionSemantics,
  validateSourceCorrectionFirstRegistrationClock,
} from './lib/strategy-evaluation-loop.mjs'
import {
  parseLedger,
  deriveUnionReturnSource,
  sha256Object,
  sha256Text,
  stableJson,
  validateOutcomeArtifact,
} from './lib/strategy-evaluation.mjs'
import {
  addCalendarDays,
  buildSelectionPreflightReceipt,
  createFinMindEvaluator,
  strategyGovernanceAuthoritySha256,
} from './preflight-new-call.mjs'
import { writeBiaotaiFinalizationMarker } from './run-slot.mjs'

const H = (seed) => sha256Text(seed)
const LOOP_CLI = join(import.meta.dirname, 'strategy-evaluation-loop.mjs')
const LIVE_PODCAST_DIR = join(import.meta.dirname, '..')

function writeJson(path, value) {
  mkdirSync(dirname(path), { recursive: true })
  const raw = `${stableJson(value)}\n`
  writeFileSync(path, raw)
  return H(raw)
}

function snapshotTree(root) {
  if (!existsSync(root)) return []
  const rows = []
  const visit = (directory) => {
    for (const name of readdirSync(directory).sort()) {
      const path = join(directory, name)
      const stat = statSync(path)
      if (stat.isDirectory()) visit(path)
      else rows.push([path.slice(root.length + 1), H(readFileSync(path))])
    }
  }
  visit(root)
  return rows
}

// 2026-08-21：`scan.metadata.selection_policy_path` 曾是 `.resolve()` 後的絕對路徑，
// 於是 tracked artifact 只在產生它的那台機器上有效——這條線第一次跑 CI 就 7 支 ENOENT。
// ep46/biaotai-scan.json 的 sha 被 7 個地方釘住（含公開卡 HTML），所以不能改它的 bytes；
// 正解是 consumer 依 basename 解析（identity 本來就靠 selection_policy_hash，不靠路徑）。
// `legacyAbsolutePolicyPath` 讓測試模擬「那台機器不存在」的情況。
function makeLegacyFixture(t, { legacyAbsolutePolicyPath = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'strategy-loop-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const podcastDir = join(root, 'docs', 'self-media', 'podcast')
  const episodeDir = join(podcastDir, 'ep46')
  mkdirSync(episodeDir, { recursive: true })
  mkdirSync(join(podcastDir, 'tools'), { recursive: true })
  copyFileSync(
    join(LIVE_PODCAST_DIR, 'episode-registry.json'),
    join(podcastDir, 'episode-registry.json'),
  )
  copyFileSync(
    join(LIVE_PODCAST_DIR, 'tools', 'episode-types.json'),
    join(podcastDir, 'tools', 'episode-types.json'),
  )
  const receiptPath = join(episodeDir, 'selection-preflight.json')
  copyFileSync(join(LIVE_PODCAST_DIR, 'ep46', 'selection-preflight.json'), receiptPath)
  const receipt = JSON.parse(readFileSync(receiptPath, 'utf8'))
  const scan = JSON.parse(readFileSync(join(LIVE_PODCAST_DIR, 'ep46', 'biaotai-scan.json'), 'utf8'))
  // 舊版直接用 artifact 裡存的路徑 copy——而那是 `.resolve()` 後的絕對路徑
  // （`/Users/<人名>/app/test/...`），所以這支在 CI（Linux runner）永遠 ENOENT。
  // 這條線第一次跑 CI 就是掛在這裡，7 支測試一起紅，而且與被測邏輯無關。
  // 改成從 live 樹的 podcast/data 依 basename 取；artifact 的 identity 靠 sha 不靠路徑。
  const policyFileName = String(scan.metadata.selection_policy_path).split('/').at(-1)
  const livePolicyPath = join(LIVE_PODCAST_DIR, 'data', policyFileName)
  const policyPath = join(podcastDir, 'data', policyFileName)
  mkdirSync(dirname(policyPath), { recursive: true })
  copyFileSync(livePolicyPath, policyPath)
  scan.metadata.selection_policy_path = legacyAbsolutePolicyPath
    ? `/nonexistent-machine/home/someone/app/test/docs/self-media/podcast/data/${policyFileName}`
    : policyFileName
  const scanPath = join(episodeDir, 'biaotai-scan.json')
  const scanSha = writeJson(scanPath, scan)
  const marker = JSON.parse(readFileSync(join(LIVE_PODCAST_DIR, 'ep46', 'selection-finalization.json'), 'utf8'))
  marker.scan_sha256 = scanSha
  marker.receipt_sha256 = H(readFileSync(receiptPath, 'utf8'))
  writeJson(join(episodeDir, 'selection-finalization.json'), marker)
  // 決議副本住 repo 內的 vendor 目錄，不再從隔壁主 repo 抓——
  // 舊 fixture 走 `LIVE_PODCAST_DIR/../../decisions`，在 CI（standalone checkout）是 ENOENT。
  const vendorDir = join(podcastDir, 'vendor', 'portfolio-dashboard', 'decisions')
  mkdirSync(vendorDir, { recursive: true })
  for (const name of [
    '2026-08-15-biaotai-selection-a2-provisional.md',
    '2026-08-21-ep46-publication-timeline-correction.md',
  ]) {
    copyFileSync(join(LIVE_PODCAST_DIR, 'vendor', 'portfolio-dashboard', 'decisions', name), join(vendorDir, name))
  }
  return { podcastDir, vendorDir }
}

function adaptedProspective() {
  const rosters = {
    a2_live: ['1001', '1002'],
    a1_shadow: ['1003', '1001'],
  }
  return {
    legacyWeekVoid: false,
    ownerExcluded: false,
    experimentId: 'q1-a2-live-vs-a1-shadow',
    selectionWeekEnd: '2026-08-14',
    evaluationWindow: {
      start: '2026-08-17',
      end: '2026-08-21',
      source: 'selection_week_end_datetime_plus_3_to_plus_7_calendar_days',
    },
    benchmark: 'individual_total_return_minus_TAIEX_total_return_index_pp',
    q1ProfileId: 'quadrants-v2.q1-latent@1',
    q1ProfileSnapshot: {
      direction: 'outperform',
      threshold: {
        metric: 'excess_return_vs_taiex_total_return_pp',
        hit: 'excess > +2',
        partial: '-2 <= excess <= +2',
        miss: 'excess < -2',
      },
    },
    experimentSnapshotSha256: H('experiment'),
    issuanceContractSha256: H('issuance'),
    sharedSourceProofSha256: H('proof'),
    sourceHashesSha256: H('source-hashes'),
    rosters: Object.fromEntries(Object.entries(rosters).map(([arm, ids]) => [arm, {
      ranked_stock_ids: ids,
      actual_selected_stock_ids: ids,
      roster_sha256: sha256Object(ids),
      source_proof_sha256: H('proof'),
    }])),
    pairedAdmissible: true,
    pairedInadmissibleReason: null,
  }
}

function legacyModernReceipt(firstPassSha) {
  const week = '2026-08-14'
  const live = ['1001', '1002', '1003']
  const shadow = ['1003', '1001', '1002']
  const owner = {
    episode: 'EP48', owner_override_episode: 'EP46',
    owner_override_counts_toward_validation: false, excluded: false,
  }
  const episodeContract = H('episode-contract')
  const marketCalendar = H('market-calendar')
  const issuance = {
    selection_slot_date: week,
    market_as_of_date: week,
    episode_contract_snapshot_sha256: episodeContract,
    market_calendar_snapshot_sha256: marketCalendar,
    owner_override_exclusion: owner,
    q1_profile_id: 'quadrants-v2.q1-latent@1',
    q1_profile_snapshot: {
      direction: 'outperform',
      threshold: {
        metric: 'excess_return_vs_taiex_total_return_pp',
        hit: 'excess > +2', partial: '-2 <= excess <= +2', miss: 'excess < -2',
      },
    },
    benchmark: 'individual_total_return_minus_TAIEX_total_return_index_pp',
    evaluation_window: {
      start: '2026-08-17', end: '2026-08-21',
      source: 'selection_slot_date_plus_3_to_plus_7_calendar_days',
    },
    reveal_episode: 'EP50',
  }
  const policy = H('policy')
  const issuanceHash = sha256Object(issuance)
  const experimentHash = sha256Object({
    contract_version: 'selected-prefix-union-preflight-v1',
    experiment_id: 'q1-a2-live-vs-a1-shadow',
    selection_slot_date: week,
    market_as_of_date: week,
    selection_policy_sha256: policy,
    episode_contract_snapshot_sha256: episodeContract,
    market_calendar_snapshot_sha256: marketCalendar,
    owner_override_exclusion: owner,
    rosters: { a2_live: live, a1_shadow: shadow },
    issuance_contract: issuance,
  })
  const evaluations = Object.fromEntries(live.map((stockId) => [stockId, { stock_id: stockId, status: 'PASS' }]))
  const sourceEvidence = {
    contract_version: 'selected-prefix-source-evidence-v1',
    external_keys: ['0050', ...live].map((id) => `finmind:TaiwanStockPrice:${id}`).sort(),
    request_descriptors: {},
    response_records: {},
  }
  for (const key of sourceEvidence.external_keys) {
    const stockId = key.split(':').at(-1)
    sourceEvidence.request_descriptors[key] = {
      dataset: 'TaiwanStockPrice', data_id: stockId,
      start_date: '2025-08-14', end_date: '2026-08-15',
    }
    sourceEvidence.response_records[key] = {
      kind: 'http_response', http_status: 200, ok: true, raw_body: '{"data":[]}',
    }
  }
  const sourceHashes = {
    episode_contract: episodeContract,
    experiment_issuance_contract: issuanceHash,
    experiment_snapshot: experimentHash,
    first_pass_scan: firstPassSha,
    market_calendar: marketCalendar,
    selection_policy: policy,
    selection_snapshot: H('selection-snapshot'),
    ...Object.fromEntries(sourceEvidence.external_keys.map((key) => [key, sha256Object(sourceEvidence.response_records[key])])),
  }
  const requestHashes = {
    runner: H('runner'),
    ...Object.fromEntries(sourceEvidence.external_keys.map((key) => [key, sha256Object(sourceEvidence.request_descriptors[key])])),
  }
  const a2Resolution = {
    capacity: 2, gate: 'PASS',
    resolved_prefix: live.slice(0, 2).map((stock_id) => ({ stock_id, status: 'PASS' })),
    selected_stock_ids: live.slice(0, 2),
  }
  const a1Resolution = {
    capacity: 2, gate: 'PASS',
    resolved_prefix: shadow.slice(0, 2).map((stock_id) => ({ stock_id, status: 'PASS' })),
    selected_stock_ids: shadow.slice(0, 2),
  }
  const unionResolved = ['1001', '1002', '1003']
  const proof = sha256Object({
    scan_sha256: firstPassSha,
    selection_slot_date: week,
    market_as_of_date: week,
    end_date_exclusive: '2026-08-15',
    union_resolved_stock_ids: unionResolved,
    source_hashes: sourceHashes,
    request_hashes: requestHashes,
    source_evidence: sourceEvidence,
    evaluations,
  })
  return {
    contract_version: 'selected-prefix-preflight-v1',
    gate: 'PASS',
    selection_slot_date: week,
    market_as_of_date: week,
    as_of_date: week,
    end_date_exclusive: '2026-08-15',
    scan_sha256: firstPassSha,
    first_pass_snapshot_path: 'selection-first-pass.json',
    source_hashes: sourceHashes,
    request_hashes: requestHashes,
    source_evidence: sourceEvidence,
    evaluations,
    owner_override_exclusion: owner,
    ep46_excluded_from_validation: false,
    selection_experiment: {
      contract_version: 'selected-prefix-union-preflight-v1',
      experiment_id: 'q1-a2-live-vs-a1-shadow',
      phase: 'FROZEN',
      required_for_paired_evaluation: true,
      experiment_snapshot_sha256: experimentHash,
      issuance_contract: issuance,
      issuance_contract_sha256: issuanceHash,
      gate_a2: 'PASS', gate_a1: 'PASS', paired_admissible: true,
      paired_inadmissible_reason: null,
      union_ranked_stock_ids: live,
      union_resolved_stock_ids: unionResolved,
      rosters: {
        a2_live: {
          ranked_stock_ids: live, actual_selected_stock_ids: live.slice(0, 2),
          resolution: a2Resolution, source_proof_sha256: proof,
        },
        a1_shadow: {
          ranked_stock_ids: shadow, actual_selected_stock_ids: shadow.slice(0, 2),
          resolution: a1Resolution, source_proof_sha256: proof,
        },
      },
      shared_source_proof_sha256: proof,
    },
  }
}

function legacyModernFinalizationFixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'strategy-modern-finalization-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const podcastDir = join(root, 'podcast')
  const episodeDir = join(podcastDir, 'ep48')
  mkdirSync(episodeDir, { recursive: true })
  writeJson(join(podcastDir, 'episode-registry.json'), {
    schema_version: 1,
    episodes: { ep48: { episode: 48, slot_type: 'fri', status: 'in_production' } },
  })
  const firstPassPath = join(episodeDir, 'selection-first-pass.json')
  const firstPassSha = writeJson(firstPassPath, { immutable: 'first-pass' })
  const receipt = legacyModernReceipt(firstPassSha)
  const receiptPath = join(episodeDir, 'selection-preflight.json')
  const receiptSha = writeJson(receiptPath, receipt)
  const scan = {
    metadata: {
      episode: 48, selection_week_end: '2026-08-14',
      selection_slot_date: '2026-08-14', market_as_of_date: '2026-08-14',
    },
    selection_policy: { adoption: { owner_override_episode: 46 } },
    selection_preflight: receipt,
    selection_experiment: receipt.selection_experiment,
  }
  const scanPath = join(episodeDir, 'biaotai-scan.json')
  const scanSha = writeJson(scanPath, scan)
  writeJson(join(episodeDir, 'selection-finalization.json'), {
    contract_version: 'selected-prefix-finalization-v1',
    episode: 'ep48', week_start: '2026-08-10', selection_week_end: '2026-08-14',
    selection_slot_date: '2026-08-14', market_as_of_date: '2026-08-14',
    price_start: '2026-08-07', scan_sha256: scanSha, receipt_sha256: receiptSha,
    first_pass_sha256: firstPassSha, completed_at: '2026-08-15T00:00:00.000Z',
  })
  return { podcastDir, firstPassPath }
}

function priceRows(stockId, dailyReturn, count, lastDate) {
  const end = new Date(`${lastDate}T00:00:00Z`)
  const rows = []
  let close = 100
  for (let index = count - 1; index >= 0; index -= 1) {
    const date = new Date(end)
    date.setUTCDate(date.getUTCDate() - index)
    rows.push({ date: date.toISOString().slice(0, 10), close, stock_name: stockId })
    close *= 1 + (index % 2 ? dailyReturn : -dailyReturn)
  }
  return rows
}

async function makeModernFinalizationFixture(t, {
  episode = 48,
  selectionSlotDate = '2026-08-14',
  marketAsOfDate = selectionSlotDate,
  airDate = selectionSlotDate,
  exception = null,
  stockDailyReturn = 0.03,
} = {}) {
  const root = mkdtempSync(join(tmpdir(), 'strategy-modern-finalization-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const podcastDir = join(root, 'podcast')
  const episodeKey = `ep${episode}`
  const episodeDir = join(podcastDir, episodeKey)
  mkdirSync(episodeDir, { recursive: true })
  mkdirSync(join(podcastDir, 'tools'), { recursive: true })
  copyFileSync(
    join(LIVE_PODCAST_DIR, 'tools', 'episode-types.json'),
    join(podcastDir, 'tools', 'episode-types.json'),
  )
  const weekday = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][
    new Date(`${airDate}T00:00:00Z`).getUTCDay()
  ]
  writeJson(join(podcastDir, 'episode-registry.json'), {
    schema_version: 1,
    active_episode: episodeKey,
    episodes: {
      [episodeKey]: {
        episode,
        air_date: airDate,
        weekday,
        slot_type: 'fri',
        previous_published_episode: `ep${episode - 1}`,
        status: 'in_production',
        exception,
      },
    },
  })
  const registryRaw = readFileSync(join(podcastDir, 'episode-registry.json'), 'utf8')
  const typesRaw = readFileSync(join(podcastDir, 'tools', 'episode-types.json'), 'utf8')
  const registryEntry = JSON.parse(registryRaw).episodes[episodeKey]
  const typeSnapshot = JSON.parse(typesRaw).types.fri
  const episodeContractPayload = {
    contract_version: 'episode-slot-contract-v1',
    episode: episodeKey,
    slot_type: 'fri',
    registry_entry: registryEntry,
    type_snapshot: typeSnapshot,
    source_hashes: {
      episode_registry: H(registryRaw),
      episode_types: H(typesRaw),
    },
  }
  const episodeContract = {
    ...episodeContractPayload,
    snapshot_sha256: sha256Object(episodeContractPayload),
  }
  const observations = [{
    date: marketAsOfDate,
    status: 'COMPLETE',
    twse_source_sha256: H(`twse-${marketAsOfDate}`),
    tpex_source_sha256: H(`tpex-${marketAsOfDate}`),
  }]
  for (
    let date = addCalendarDays(marketAsOfDate, 1);
    date <= selectionSlotDate;
    date = addCalendarDays(date, 1)
  ) {
    const day = new Date(`${date}T00:00:00Z`).getUTCDay()
    if (day !== 0 && day !== 6) observations.push({
      date,
      status: 'CLOSED',
      twse_source_sha256: H(`twse-closed-${date}`),
      tpex_source_sha256: H(`tpex-closed-${date}`),
    })
  }
  const marketCalendarPayload = {
    contract_version: 'dual-market-session-calendar-v1',
    selection_slot_date: selectionSlotDate,
    market_as_of_date: marketAsOfDate,
    observations,
  }
  const marketCalendar = {
    ...marketCalendarPayload,
    snapshot_sha256: sha256Object(marketCalendarPayload),
  }
  const live = ['1001', '1002', '1003']
  const shadow = ['1003', '1001', '1002']
  const rankings = { q1: live, q2: [], q3: [], q4: [] }
  const policyHash = H('policy')
  const selectionSnapshot = sha256Object({
    selection_slot_date: selectionSlotDate,
    market_as_of_date: marketAsOfDate,
    selection_policy_sha256: policyHash,
    provisional_rankings: rankings,
  })
  const owner = {
    episode: `EP${episode}`,
    owner_override_episode: 'EP46',
    owner_override_counts_toward_validation: false,
    excluded: false,
  }
  const issuance = {
    selection_slot_date: selectionSlotDate,
    market_as_of_date: marketAsOfDate,
    episode_contract_snapshot_sha256: episodeContract.snapshot_sha256,
    market_calendar_snapshot_sha256: marketCalendar.snapshot_sha256,
    owner_override_exclusion: owner,
    q1_profile_id: 'quadrants-v2.q1-latent@1',
    q1_profile_snapshot: {
      direction: 'outperform',
      threshold: {
        metric: 'excess_return_vs_taiex_total_return_pp',
        hit: 'excess > +2',
        partial: '-2 <= excess <= +2',
        miss: 'excess < -2',
      },
    },
    benchmark: 'individual_total_return_minus_TAIEX_total_return_index_pp',
    evaluation_window: {
      start: addCalendarDays(selectionSlotDate, 3),
      end: addCalendarDays(selectionSlotDate, 7),
      source: 'selection_slot_date_plus_3_to_plus_7_calendar_days',
    },
    reveal_episode: `EP${episode + 2}`,
  }
  const issuanceHash = sha256Object(issuance)
  const experimentHash = sha256Object({
    contract_version: 'selected-prefix-union-preflight-v1',
    experiment_id: 'q1-a2-live-vs-a1-shadow',
    selection_slot_date: selectionSlotDate,
    market_as_of_date: marketAsOfDate,
    selection_policy_sha256: policyHash,
    episode_contract_snapshot_sha256: episodeContract.snapshot_sha256,
    market_calendar_snapshot_sha256: marketCalendar.snapshot_sha256,
    owner_override_exclusion: owner,
    rosters: { a2_live: live, a1_shadow: shadow },
    issuance_contract: issuance,
  })
  const firstPass = {
    metadata: {
      episode,
      selection_week_end: selectionSlotDate,
      selection_slot_date: selectionSlotDate,
      market_as_of_date: marketAsOfDate,
    },
    selection_policy: {
      policy_version: 'a2-provisional-r1-2026-08-15',
      adoption: {
        owner_override_episode: 46,
        owner_override_counts_toward_validation: false,
      },
    },
    selection_policy_hash: policyHash,
    episode_contract: episodeContract,
    market_calendar: marketCalendar,
    owner_override_exclusion: owner,
    selection_snapshot_sha256: selectionSnapshot,
    selection_preflight: {
      contract_version: 'selected-prefix-preflight-v1',
      gate: 'PENDING',
      selection_slot_date: selectionSlotDate,
      market_as_of_date: marketAsOfDate,
      as_of_date: marketAsOfDate,
      end_date_exclusive: addCalendarDays(marketAsOfDate, 1),
      receipt_path: 'selection-preflight.json',
      source_hashes: {
        selection_policy: policyHash,
        selection_snapshot: selectionSnapshot,
        episode_contract: episodeContract.snapshot_sha256,
        market_calendar: marketCalendar.snapshot_sha256,
        experiment_snapshot: experimentHash,
        experiment_issuance_contract: issuanceHash,
      },
    },
    provisional_rankings: rankings,
    selection_experiment: {
      contract_version: 'selected-prefix-union-preflight-v1',
      experiment_id: 'q1-a2-live-vs-a1-shadow',
      phase: 'PENDING',
      required_for_paired_evaluation: true,
      experiment_snapshot_sha256: experimentHash,
      issuance_contract: issuance,
      issuance_contract_sha256: issuanceHash,
      roster_rankings: { a2_live: live, a1_shadow: shadow },
    },
  }
  const firstPassPath = join(episodeDir, 'selection-first-pass.json')
  const firstPassRaw = `${stableJson(firstPass)}\n`
  writeFileSync(firstPassPath, firstPassRaw)
  const sourceHashes = {}
  const requestHashes = {}
  const sourceEvidence = {
    contract_version: 'selected-prefix-source-evidence-v1',
    external_keys: [],
    request_descriptors: {},
    response_records: {},
  }
  const evaluator = createFinMindEvaluator({
    token: 'fixture-token',
    asOfDate: marketAsOfDate,
    endDateExclusive: addCalendarDays(marketAsOfDate, 1),
    sourceHashes,
    requestHashes,
    sourceEvidence,
    fetchImpl: async (url) => {
      const stockId = new URL(url).searchParams.get('data_id')
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          data: priceRows(
            stockId,
            stockId === '0050' ? 0.006 : stockDailyReturn,
            40,
            marketAsOfDate,
          ),
        }),
      }
    },
  })
  const receipt = await buildSelectionPreflightReceipt({
    scan: firstPass,
    scanRaw: firstPassRaw,
    asOfDate: marketAsOfDate,
    endDateExclusive: addCalendarDays(marketAsOfDate, 1),
    generatedAt: `${addCalendarDays(selectionSlotDate, 1)}T00:00:00.000Z`,
    evaluateStock: evaluator,
    sourceHashes,
    requestHashes,
    sourceEvidence,
    firstPassSnapshotPath: 'selection-first-pass.json',
  })
  const receiptPath = join(episodeDir, 'selection-preflight.json')
  const receiptSha = writeJson(receiptPath, receipt)
  const scan = {
    ...firstPass,
    selection_preflight: receipt,
    selection_experiment: receipt.selection_experiment,
  }
  const scanPath = join(episodeDir, 'biaotai-scan.json')
  const scanSha = writeJson(scanPath, scan)
  const finalizationPath = join(episodeDir, 'selection-finalization.json')
  writeJson(finalizationPath, {
    contract_version: 'selected-prefix-finalization-v1',
    episode: episodeKey,
    week_start: addCalendarDays(selectionSlotDate, -4),
    selection_week_end: selectionSlotDate,
    selection_slot_date: selectionSlotDate,
    market_as_of_date: marketAsOfDate,
    price_start: addCalendarDays(selectionSlotDate, -7),
    scan_sha256: scanSha,
    receipt_sha256: receiptSha,
    first_pass_sha256: H(firstPassRaw),
    completed_at: `${addCalendarDays(selectionSlotDate, 1)}T00:00:00.000Z`,
  })
  return {
    podcastDir,
    firstPassPath,
    episodeKey,
    receiptPath,
    scanPath,
    finalizationPath,
  }
}

async function makeA3CohortFixture(t, { removeCohort = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'strategy-a3-a2-cohort-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const podcastDir = join(root, 'podcast')
  const episodeDir = join(podcastDir, 'ep52')
  mkdirSync(episodeDir, { recursive: true })
  mkdirSync(join(podcastDir, 'tools'), { recursive: true })
  copyFileSync(
    join(LIVE_PODCAST_DIR, 'tools', 'episode-types.json'),
    join(podcastDir, 'tools', 'episode-types.json'),
  )
  const registry = {
    schema_version: 1,
    active_episode: 'ep52',
    episodes: {
      ep52: {
        episode: 52,
        air_date: '2026-08-28',
        weekday: 'fri',
        slot_type: 'fri',
        previous_published_episode: 'ep51',
        status: 'in_production',
        exception: null,
      },
    },
  }
  const registryPath = join(podcastDir, 'episode-registry.json')
  writeJson(registryPath, registry)
  const registryRaw = readFileSync(registryPath, 'utf8')
  const typesPath = join(podcastDir, 'tools', 'episode-types.json')
  const typesRaw = readFileSync(typesPath, 'utf8')
  const typeSnapshot = JSON.parse(typesRaw).types.fri
  const episodeContractPayload = {
    contract_version: 'episode-slot-contract-v1',
    episode: 'ep52',
    slot_type: 'fri',
    registry_entry: registry.episodes.ep52,
    type_snapshot: typeSnapshot,
    source_hashes: {
      episode_registry: H(registryRaw),
      episode_types: H(typesRaw),
    },
  }
  const episodeContract = {
    ...episodeContractPayload,
    snapshot_sha256: sha256Object(episodeContractPayload),
  }
  const firstPass = JSON.parse(readFileSync(
    join(LIVE_PODCAST_DIR, 'ep50', 'selection-first-pass.json'),
    'utf8',
  ))
  firstPass.metadata.episode = 52
  firstPass.episode_contract = episodeContract
  firstPass.owner_override_exclusion = {
    episode: 'EP52',
    owner_override_episode: 'EP48',
    owner_override_counts_toward_validation: false,
    excluded: false,
  }
  firstPass.selection_preflight.source_hashes.episode_contract =
    episodeContract.snapshot_sha256
  const firstPassPath = join(episodeDir, 'selection-first-pass.json')
  const firstPassRaw = `${stableJson(firstPass)}\n`
  writeFileSync(firstPassPath, firstPassRaw)

  const dataDir = join(podcastDir, 'data')
  const strategyDir = join(dataDir, 'strategy-evaluation')
  mkdirSync(strategyDir, { recursive: true })
  for (const rel of [
    'data/biaotai-selection-policy-a3-sector-first-r1-2026-08-23.json',
    'data/biaotai-selection-policy-a2-r1-2026-08-15.json',
    'data/strategy-evaluation/q1-live-strategy-freeze.json',
  ]) {
    const target = join(podcastDir, rel)
    mkdirSync(dirname(target), { recursive: true })
    copyFileSync(join(LIVE_PODCAST_DIR, rel), target)
  }
  const freezeRel = 'data/strategy-evaluation/q1-live-strategy-freeze.json'
  const freezeRaw = readFileSync(join(podcastDir, freezeRel), 'utf8')
  const freeze = JSON.parse(freezeRaw)
  const strategyPolicyPins = {
    governance_freeze: {
      path: freezeRel,
      version: freeze.schema_version,
      sha256: strategyGovernanceAuthoritySha256(freeze),
    },
    live_policy: freeze.live_policy,
    shadow_policy: freeze.shadow_policy,
  }
  const sourceHashes = {}
  const requestHashes = {}
  const sourceEvidence = {
    contract_version: 'selected-prefix-source-evidence-v1',
    external_keys: [],
    request_descriptors: {},
    response_records: {},
  }
  const evaluator = createFinMindEvaluator({
    token: 'fixture-token',
    asOfDate: '2026-08-28',
    endDateExclusive: '2026-08-29',
    sourceHashes,
    requestHashes,
    sourceEvidence,
    fetchImpl: async (url) => {
      const stockId = new URL(url).searchParams.get('data_id')
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          data: priceRows(stockId, stockId === '0050' ? 0.006 : 0.03, 40, '2026-08-28'),
        }),
      }
    },
  })
  const receipt = await buildSelectionPreflightReceipt({
    scan: firstPass,
    scanRaw: firstPassRaw,
    asOfDate: '2026-08-28',
    endDateExclusive: '2026-08-29',
    evaluateStock: evaluator,
    sourceHashes,
    requestHashes,
    sourceEvidence,
    firstPassSnapshotPath: 'selection-first-pass.json',
    strategyPolicyPins,
    generatedAt: '2026-08-29T00:00:00.000Z',
  })
  if (removeCohort) delete receipt.strategy_cohort
  const receiptPath = join(episodeDir, 'selection-preflight.json')
  const receiptSha = writeJson(receiptPath, receipt)
  const scan = {
    ...firstPass,
    selection_preflight: receipt,
    selection_experiment: null,
  }
  const scanPath = join(episodeDir, 'biaotai-scan.json')
  const scanSha = writeJson(scanPath, scan)
  const finalizationPath = join(episodeDir, 'selection-finalization.json')
  if (removeCohort) {
    writeJson(finalizationPath, {
      contract_version: 'selected-prefix-finalization-v1',
      episode: 'ep52',
      week_start: '2026-08-24',
      selection_week_end: '2026-08-28',
      selection_slot_date: '2026-08-28',
      market_as_of_date: '2026-08-28',
      price_start: '2026-08-21',
      scan_sha256: scanSha,
      receipt_sha256: receiptSha,
      first_pass_sha256: H(firstPassRaw),
      completed_at: '2026-08-29T00:00:00.000Z',
    })
  } else {
    writeBiaotaiFinalizationMarker({
      podcastDir,
      episodeArg: 'ep52',
      weekStart: '2026-08-24',
      selectionWeekEnd: '2026-08-28',
      priceStart: '2026-08-21',
    })
  }
  return { podcastDir, receiptPath, scanPath, finalizationPath }
}

async function appendA3CohortFixtureEpisode(podcastDir, { episode, registryRecord }) {
  const episodeKey = `ep${episode}`
  const episodeDir = join(podcastDir, episodeKey)
  mkdirSync(episodeDir, { recursive: true })
  const registryPath = join(podcastDir, 'episode-registry.json')
  const registry = JSON.parse(readFileSync(registryPath, 'utf8'))
  registry.active_episode = episodeKey
  registry.episodes[episodeKey] = registryRecord
  writeJson(registryPath, registry)
  const registryRaw = readFileSync(registryPath, 'utf8')
  const typesPath = join(podcastDir, 'tools', 'episode-types.json')
  const typesRaw = readFileSync(typesPath, 'utf8')
  const typeSnapshot = JSON.parse(typesRaw).types[registryRecord.slot_type]
  const episodeContractPayload = {
    contract_version: 'episode-slot-contract-v1',
    episode: episodeKey,
    slot_type: registryRecord.slot_type,
    registry_entry: registryRecord,
    type_snapshot: typeSnapshot,
    source_hashes: {
      episode_registry: H(registryRaw),
      episode_types: H(typesRaw),
    },
  }
  const episodeContract = {
    ...episodeContractPayload,
    snapshot_sha256: sha256Object(episodeContractPayload),
  }
  const firstPass = JSON.parse(readFileSync(
    join(LIVE_PODCAST_DIR, 'ep50', 'selection-first-pass.json'),
    'utf8',
  ))
  firstPass.metadata.episode = episode
  firstPass.episode_contract = episodeContract
  firstPass.owner_override_exclusion = {
    episode: `EP${episode}`,
    owner_override_episode: 'EP48',
    owner_override_counts_toward_validation: false,
    excluded: false,
  }
  firstPass.selection_preflight.source_hashes.episode_contract =
    episodeContract.snapshot_sha256
  const firstPassPath = join(episodeDir, 'selection-first-pass.json')
  writeJson(firstPassPath, firstPass)
  const firstPassRaw = readFileSync(firstPassPath, 'utf8')

  const freezeRel = 'data/strategy-evaluation/q1-live-strategy-freeze.json'
  const freeze = JSON.parse(readFileSync(join(podcastDir, freezeRel), 'utf8'))
  const strategyPolicyPins = {
    governance_freeze: {
      path: freezeRel,
      version: freeze.schema_version,
      sha256: strategyGovernanceAuthoritySha256(freeze),
    },
    live_policy: freeze.live_policy,
    shadow_policy: freeze.shadow_policy,
  }
  const sourceHashes = {}
  const requestHashes = {}
  const sourceEvidence = {
    contract_version: 'selected-prefix-source-evidence-v1',
    external_keys: [],
    request_descriptors: {},
    response_records: {},
  }
  const evaluator = createFinMindEvaluator({
    token: 'fixture-token',
    asOfDate: '2026-08-28',
    endDateExclusive: '2026-08-29',
    sourceHashes,
    requestHashes,
    sourceEvidence,
    fetchImpl: async (url) => {
      const stockId = new URL(url).searchParams.get('data_id')
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          data: priceRows(stockId, stockId === '0050' ? 0.006 : 0.03, 40, '2026-08-28'),
        }),
      }
    },
  })
  const receipt = await buildSelectionPreflightReceipt({
    scan: firstPass,
    scanRaw: firstPassRaw,
    asOfDate: '2026-08-28',
    endDateExclusive: '2026-08-29',
    evaluateStock: evaluator,
    sourceHashes,
    requestHashes,
    sourceEvidence,
    firstPassSnapshotPath: 'selection-first-pass.json',
    strategyPolicyPins,
    generatedAt: '2026-08-29T00:00:00.000Z',
  })
  const receiptPath = join(episodeDir, 'selection-preflight.json')
  writeJson(receiptPath, receipt)
  const scanPath = join(episodeDir, 'biaotai-scan.json')
  writeJson(scanPath, {
    ...firstPass,
    selection_preflight: receipt,
    selection_experiment: null,
  })
  writeBiaotaiFinalizationMarker({
    podcastDir,
    episodeArg: episodeKey,
    weekStart: '2026-08-24',
    selectionWeekEnd: '2026-08-28',
    priceStart: '2026-08-21',
  })
}

function fakeOfficialFetcher(podcastDir) {
  return async (url) => {
    let payload
    if (url.includes('/MI_INDEX?')) {
      const date = url.match(/date=(\d{8})/)?.[1]
      const isEnd = date === '20260821'
      payload = {
        date,
        stat: 'OK',
        tables: [{
          title: '每日收盤行情',
          fields: ['證券代號', '收盤價'],
          data: [
            ['1001', isEnd ? '110' : '100'],
            ['1002', isEnd ? '105' : '100'],
            ['1003', '100'],
          ],
        }, {
          title: '報酬指數(臺灣證券交易所)',
          fields: ['報酬指數', '收盤指數'],
          data: [['發行量加權股價報酬指數', isEnd ? '102' : '100']],
        }],
      }
    } else if (url.includes('/dailyQuotes?')) {
      const encoded = url.match(/date=([^&]+)/)?.[1]
      payload = {
        date: decodeURIComponent(encoded).replaceAll('/', ''),
        stat: 'ok',
        tables: [{ title: '上櫃股票行情', fields: ['代號', '收盤'], data: [] }],
      }
    } else if (url.includes('/TWT49U?')) {
      payload = { fields: ['資料日期', '股票代號', '權值+息值', '權/息'], data: [] }
    } else if (url.endsWith('/tpex_exright_prepost')) {
      payload = []
    } else {
      throw new Error(`unexpected URL ${url}`)
    }
    const raw = stableJson(payload)
    const sha = H(raw)
    const rawPath = join(podcastDir, 'data', 'raw', `${sha}.json`)
    mkdirSync(dirname(rawPath), { recursive: true })
    writeFileSync(rawPath, raw)
    return { json: payload, raw_sha256: sha, fromCache: false }
  }
}

function registerFixture(fixture, options = {}) {
  const marker = JSON.parse(readFileSync(
    join(fixture.podcastDir, fixture.episodeKey ?? 'ep46', 'selection-finalization.json'),
    'utf8',
  ))
  return registerCanonicalIssuances(fixture.podcastDir, {
    todayDate: '2026-12-31',
    ...options,
    asOfDate: options.asOfDate ?? marker.selection_week_end,
  })
}

function rewriteRegisteredOwnerDecisionRef(fixture, decision) {
  const paths = canonicalEvaluationPaths(fixture.podcastDir)
  const cache = JSON.parse(readFileSync(paths.cache, 'utf8'))
  assert.equal(cache.entries.length, 1)
  cache.entries[0].owner_exclusion.decision = decision
  writeJson(paths.cache, cache)
  writeJson(paths.index, projectEvaluationIndex(cache))
  return paths
}

test('registration derives experiment requirement from the applicable policy contract', () => {
  const a3OwnerOverride = {
    policy_version: 'a3-sector-first-r1-2026-08-23',
    status: 'prospective_candidate',
    adoption: {
      owner_override_episode: 48,
      owner_override_counts_toward_validation: false,
      paired_outcome_n_at_adoption: 0,
      superiority_claim: false,
    },
  }
  assert.deepEqual(selectionExperimentRegistrationDisposition({
    episode: 'ep48',
    slotType: 'fri',
    selectionPolicy: a3OwnerOverride,
  }), {
    required: false,
    owner_override_excluded: true,
  })
  assert.deepEqual(selectionExperimentRegistrationDisposition({
    episode: 'EP50',
    slotType: 'fri',
    selectionPolicy: a3OwnerOverride,
  }), {
    required: false,
    owner_override_excluded: false,
  })

  const a2Policy = {
    policy_version: 'a2-provisional-r1-2026-08-15',
    adoption: {
      owner_override_episode: 'EP46',
      owner_override_counts_toward_validation: false,
    },
  }
  assert.deepEqual(selectionExperimentRegistrationDisposition({
    episode: 'ep48',
    slotType: 'fri',
    selectionPolicy: a2Policy,
  }), {
    required: true,
    owner_override_excluded: false,
  })
  assert.deepEqual(selectionExperimentRegistrationDisposition({
    episode: 'ep46',
    slotType: 'fri',
    selectionPolicy: a2Policy,
  }), {
    required: false,
    owner_override_excluded: true,
  })
  assert.equal(selectionExperimentRegistrationDisposition({
    episode: 'ep48',
    slotType: 'wed',
    selectionPolicy: a2Policy,
  }).required, false)
})

test('A3/A2 cohort registration 只從 EP52 Friday 生效，EP50 不回填', () => {
  const policy = { policy_version: 'a3-sector-first-r1-2026-08-23' }
  assert.deepEqual(strategyCohortRegistrationDisposition({
    episode: 'ep50', slotType: 'fri', selectionPolicy: policy,
  }), {
    required: false,
    experiment_id: 'q1-a3-live-vs-a2-shadow',
  })
  assert.deepEqual(strategyCohortRegistrationDisposition({
    episode: 'ep52', slotType: 'fri', selectionPolicy: policy,
  }), {
    required: true,
    experiment_id: 'q1-a3-live-vs-a2-shadow',
  })
  assert.equal(strategyCohortRegistrationDisposition({
    episode: 'ep52', slotType: 'wed', selectionPolicy: policy,
  }).required, false)
  assert.equal(strategyCohortRegistrationDisposition({
    episode: 'ep52', slotType: 'fri',
    selectionPolicy: { policy_version: 'a2-provisional-r1-2026-08-15' },
  }).required, false)
})

test('A3/A2 cohort registration 只接受 canonical registry 與 frozen scan 一致的 slot', () => {
  const selectionPolicy = { policy_version: 'a3-sector-first-r1-2026-08-23' }
  assert.deepEqual(strategyCohortRegistrationDispositionFromAuthorities({
    episode: 'ep52',
    canonicalSlotType: 'fri',
    frozenSlotType: 'fri',
    selectionPolicy,
  }), {
    required: true,
    experiment_id: 'q1-a3-live-vs-a2-shadow',
  })
  assert.throws(
    () => strategyCohortRegistrationDispositionFromAuthorities({
      episode: 'ep52',
      canonicalSlotType: 'fri',
      frozenSlotType: 'wed',
      selectionPolicy,
    }),
    /frozen scan slot_type wed 與 canonical registry fri 不一致/,
  )
})

test('EP52 wed scan 與 receipt 即使 coherent 重簽，仍不得凌駕 canonical Friday registry', async (t) => {
  const fixture = await makeA3CohortFixture(t)
  rmSync(fixture.finalizationPath)
  const receipt = JSON.parse(readFileSync(fixture.receiptPath, 'utf8'))
  const firstPass = JSON.parse(readFileSync(
    join(fixture.podcastDir, 'ep52', 'selection-first-pass.json'),
    'utf8',
  ))
  const registry = JSON.parse(readFileSync(
    join(fixture.podcastDir, 'episode-registry.json'),
    'utf8',
  ))
  const forgedRegistry = structuredClone(registry)
  forgedRegistry.episodes.ep52 = {
    ...forgedRegistry.episodes.ep52,
    air_date: '2026-08-26',
    weekday: 'wed',
    slot_type: 'wed',
  }
  const episodeTypesRaw = readFileSync(
    join(fixture.podcastDir, 'tools', 'episode-types.json'),
    'utf8',
  )
  const forgedContractPayload = {
    contract_version: 'episode-slot-contract-v1',
    episode: 'ep52',
    slot_type: 'wed',
    registry_entry: forgedRegistry.episodes.ep52,
    type_snapshot: JSON.parse(episodeTypesRaw).types.wed,
    source_hashes: {
      episode_registry: H(`${stableJson(forgedRegistry)}\n`),
      episode_types: H(episodeTypesRaw),
    },
  }
  firstPass.episode_contract = {
    ...forgedContractPayload,
    snapshot_sha256: sha256Object(forgedContractPayload),
  }
  firstPass.selection_preflight.source_hashes.episode_contract =
    firstPass.episode_contract.snapshot_sha256
  const firstPassPath = join(fixture.podcastDir, 'ep52', 'selection-first-pass.json')
  writeJson(firstPassPath, firstPass)
  const firstPassRaw = readFileSync(firstPassPath, 'utf8')
  receipt.scan_sha256 = H(firstPassRaw)
  receipt.source_hashes.first_pass_scan = receipt.scan_sha256
  receipt.source_hashes.episode_contract = firstPass.episode_contract.snapshot_sha256
  delete receipt.source_hashes.strategy_governance_freeze
  delete receipt.source_hashes.strategy_shadow_policy
  delete receipt.source_hashes.strategy_cohort_snapshot
  delete receipt.strategy_cohort
  const receiptSha = writeJson(fixture.receiptPath, receipt)
  const scanSha = writeJson(fixture.scanPath, {
    ...firstPass,
    selection_preflight: receipt,
    selection_experiment: null,
  })
  writeJson(fixture.finalizationPath, {
    contract_version: 'selected-prefix-finalization-v1',
    episode: 'ep52',
    week_start: '2026-08-24',
    selection_week_end: '2026-08-28',
    selection_slot_date: '2026-08-28',
    market_as_of_date: '2026-08-28',
    price_start: '2026-08-21',
    scan_sha256: scanSha,
    receipt_sha256: receiptSha,
    first_pass_sha256: H(firstPassRaw),
    completed_at: '2026-08-29T00:00:00.000Z',
  })

  assert.throws(
    () => discoverCanonicalStrategyCohorts(fixture.podcastDir),
    /canonical episode contract stable fields drift between frozen and current/,
  )
})

test('EP52 A3/A2 cohort 以獨立 append-only index 註冊，不改寫 legacy A2/A1 ledger', async (t) => {
  const fixture = await makeA3CohortFixture(t)
  const discovered = discoverCanonicalStrategyCohorts(fixture.podcastDir)
  assert.equal(discovered.entries.length, 1)
  assert.equal(discovered.entries[0].episode, 'ep52')
  assert.deepEqual(Object.keys(discovered.entries[0].rosters).sort(), ['a2_shadow', 'a3_live'])
  assert.deepEqual(discovered.entries[0].rosters.a3_live.actual_selected_stock_ids, [])
  assert.deepEqual(discovered.entries[0].rosters.a2_shadow.actual_selected_stock_ids, ['6670'])
  assert.equal(discovered.entries[0].paired_admissible, false)
  assert.equal(discovered.entries[0].paired_inadmissible_reason, 'a3_no_position')
  assert.equal(discovered.entries[0].settlement, null)
  const registryPath = join(fixture.podcastDir, 'episode-registry.json')
  const registry = JSON.parse(readFileSync(registryPath, 'utf8'))
  registry.episodes.ep53 = {
    episode: 53,
    air_date: '2026-09-02',
    weekday: 'wed',
    slot_type: 'wed',
    previous_published_episode: 'ep52',
    status: 'in_production',
    exception: null,
  }
  writeJson(registryPath, registry)
  assert.equal(
    stableJson(discoverCanonicalStrategyCohorts(fixture.podcastDir)),
    stableJson(discovered),
    '新增未 finalization episode 不得改寫既有 A3/A2 cohort authority',
  )
  const paths = canonicalEvaluationPaths(fixture.podcastDir)
  registerCanonicalIssuances(fixture.podcastDir, {
    asOfDate: '2026-08-28',
    todayDate: '2026-08-30',
  })
  const cohortIndex = JSON.parse(readFileSync(paths.cohortIndex, 'utf8'))
  assert.equal(cohortIndex.experiment_id, 'q1-a3-live-vs-a2-shadow')
  assert.equal(cohortIndex.entries.length, 1)
  assert.equal(cohortIndex.entries[0].paired_admissible, false)
  assert.equal(cohortIndex.entries[0].paired_inadmissible_reason, 'a3_no_position')
  assert.equal(cohortIndex.entries[0].settlement, null)
  assert.equal(existsSync(paths.ledger), false, 'A3/A2 issuance 不得寫入 legacy A2/A1 ledger')
  assert.equal(
    JSON.parse(readFileSync(paths.index, 'utf8')).experiment_id,
    'q1-a2-live-vs-a1-shadow',
  )
  assert.deepEqual(JSON.parse(readFileSync(paths.index, 'utf8')).entries, [])
})

test('已登記且無可計分部位的來源修正保留舊 cohort；archive／時間／新版 SHA 漂移均擋', async (t) => {
  const fixture = await makeA3CohortFixture(t)
  const { podcastDir, scanPath, receiptPath, finalizationPath } = fixture
  const episodeDir = join(podcastDir, 'ep52')
  const firstPassPath = join(episodeDir, 'selection-first-pass.json')
  const paths = canonicalEvaluationPaths(podcastDir)
  registerCanonicalIssuances(podcastDir, { asOfDate: '2026-08-28', todayDate: '2026-08-30' })
  const before = JSON.parse(readFileSync(paths.cohortCache, 'utf8')).entries[0]
  const archivedDir = join(episodeDir, 'superseded')
  mkdirSync(archivedDir)
  copyFileSync(finalizationPath, join(archivedDir, 'selection-finalization-g1.json'))
  copyFileSync(receiptPath, join(archivedDir, 'selection-preflight-g1.json'))
  writeFileSync(join(archivedDir, 'selection-first-pass-g1.json.gz'), gzipSync(readFileSync(firstPassPath)))

  const scan = JSON.parse(readFileSync(scanPath, 'utf8'))
  scan.source_correction_test = 'same roster, newly verified source'
  const newScanSha = writeJson(scanPath, scan)
  assert.throws(() => registerCanonicalIssuances(podcastDir, {
    asOfDate: '2026-08-28', todayDate: '2026-08-30',
  }), /finalization\/scan\/receipt 不是 successful exact finalization/u, '未宣告更正不能無痕重簽')
  const marker = JSON.parse(readFileSync(finalizationPath, 'utf8'))
  marker.scan_sha256 = newScanSha
  marker.completed_at = '2026-08-29T00:00:00.000Z'
  const newMarkerSha = writeJson(finalizationPath, marker)
  const correctionPath = join(episodeDir, 'selection-source-correction.json')
  const correction = {
    contract_version: 'selection-source-correction-v1', episode: 'ep52', status: 'VOID_SOURCE',
    corrected_at: '2026-08-29T00:00:01.000Z',
    prior: {
      finalization_path: 'superseded/selection-finalization-g1.json',
      finalization_sha256: before.finalization.sha256,
      scan_sha256: before.scan.sha256, scan_bytes_available: false,
      receipt_path: 'superseded/selection-preflight-g1.json',
      receipt_sha256: before.receipt.sha256,
      first_pass_gzip_path: 'superseded/selection-first-pass-g1.json.gz',
      first_pass_sha256: before.first_pass.sha256,
    },
    replacement: {
      finalization_sha256: newMarkerSha,
      scan_sha256: newScanSha,
      receipt_sha256: before.receipt.sha256,
      first_pass_sha256: before.first_pass.sha256,
    },
  }
  writeJson(correctionPath, correction)
  // 首次登記時鐘須由真 registration 路徑呼叫；只單測 helper 會漏掉接線。
  const realNow = Date.now
  try {
    Date.now = () => Date.parse('2026-09-02T00:00:00.000Z')
    assert.throws(() => registerCanonicalIssuances(podcastDir, {
      asOfDate: '2026-08-28', todayDate: '2026-08-30',
    }), /首次登記必須在觀察窗前/u)
  } finally {
    Date.now = realNow
  }
  writeJson(paths.sourceCorrections, {
    contract_version: 'strategy-source-corrections-v1',
    entries: [{ episode: 'ep52', correction_sha256: H(readFileSync(correctionPath, 'utf8')), registered_at: '2026-08-29T00:00:02.000Z' }],
  })
  const after = discoverCanonicalStrategyCohorts(podcastDir).entries[0]
  assert.deepEqual(after, before, '計分舊 entry 一 byte 意義不變')
  registerCanonicalIssuances(podcastDir, { asOfDate: '2026-08-28', todayDate: '2026-08-30' })

  // 負例必經真 consumer：即使攻擊者連 ledger SHA 一起重簽，舊 scan 原件
  // 不存在時也不能改口稱它仍在。只測 helper 會漏掉 caller 沒接線的回歸。
  correction.prior.scan_bytes_available = true
  writeJson(correctionPath, correction)
  const forgedLedger = JSON.parse(readFileSync(paths.sourceCorrections, 'utf8'))
  forgedLedger.entries[0].correction_sha256 = H(readFileSync(correctionPath, 'utf8'))
  writeJson(paths.sourceCorrections, forgedLedger)
  assert.throws(() => discoverCanonicalStrategyCohorts(podcastDir), /舊 scan bytes/u)
  correction.prior.scan_bytes_available = false
  writeJson(correctionPath, correction)
  forgedLedger.entries[0].correction_sha256 = H(readFileSync(correctionPath, 'utf8'))
  writeJson(paths.sourceCorrections, forgedLedger)
  assert.deepEqual(discoverCanonicalStrategyCohorts(podcastDir).entries[0], before)

  correction.replacement.scan_sha256 = H('wrong replacement')
  writeJson(correctionPath, correction)
  assert.throws(() => discoverCanonicalStrategyCohorts(podcastDir), /未登記或 bytes 漂移/u)
  correction.replacement.scan_sha256 = newScanSha
  correction.corrected_at = '2026-08-31T00:00:01.000Z'
  writeJson(correctionPath, correction)
  assert.throws(() => discoverCanonicalStrategyCohorts(podcastDir), /未登記或 bytes 漂移/u)
  correction.corrected_at = '2026-08-29T00:00:01.000Z'
  writeJson(correctionPath, correction)
  writeFileSync(join(archivedDir, 'selection-finalization-g1.json'), '{}\n')
  assert.throws(() => discoverCanonicalStrategyCohorts(podcastDir), /舊版 SHA\/index 錨點漂移/u)
})

test('source correction 四個語意閘門逐一拒絕改選、可計分部位、契約漂移與舊 scan 假原件', () => {
  const window = { start: '2026-09-29', end: '2026-10-02' }
  const rosters = {
    a3_live: { actual_selected_stock_ids: [], ranked_stock_ids: [] },
    a2_shadow: { actual_selected_stock_ids: ['6531', '1513'], ranked_stock_ids: ['6531', '1513'] },
  }
  const old = {
    paired_admissible: false, paired_inadmissible_reason: 'a3_no_position',
    evaluation_window: window, cohort_snapshot_sha256: H('snapshot'), issuance_contract_sha256: H('contract'),
    policy_pins: { governance: H('governance') }, rosters,
  }
  const oldReceipt = { strategy_cohort: {
    paired_admissible: false, paired_inadmissible_reason: 'a3_no_position',
    cohort_snapshot_sha256: old.cohort_snapshot_sha256,
    issuance_contract_sha256: old.issuance_contract_sha256,
    issuance_contract: { evaluation_window: window }, rosters,
  } }
  const receipt = structuredClone(oldReceipt)
  const cohort = { paired_admissible: false, issuance_contract: { evaluation_window: window }, policy_pins: old.policy_pins }
  const args = { episodeKey: 'ep58', prior: { scan_bytes_available: false }, old, oldReceipt, receipt, cohort }
  assert.doesNotThrow(() => validateSourceCorrectionSemantics(args))
  assert.throws(() => validateSourceCorrectionSemantics({ ...args, receipt: {
    strategy_cohort: { ...receipt.strategy_cohort, rosters: {
      ...rosters, a2_shadow: { ...rosters.a2_shadow, actual_selected_stock_ids: ['6531'] },
    } },
  } }), /實際選取改變/u)
  assert.throws(() => validateSourceCorrectionSemantics({ ...args, cohort: { ...cohort, paired_admissible: true } }), /無可計分部位/u)
  assert.throws(() => validateSourceCorrectionSemantics({ ...args, receipt: {
    strategy_cohort: { ...receipt.strategy_cohort, issuance_contract_sha256: H('changed') },
  } }), /eligibility\/contract 改變/u)
  assert.throws(() => validateSourceCorrectionSemantics({ ...args, prior: { scan_bytes_available: true } }), /舊 scan bytes/u)
})

test('source correction 首次收件用真實時鐘；倒填完成時間與事後換代均擋', () => {
  const old = { paired_admissible: false, settlement: null, evaluation_window: { start: '2026-09-29' } }
  const marker = { completed_at: '2026-09-25T14:20:31.000Z' }
  const correctedAt = '2026-09-25T14:20:51.000Z'
  const now = Date.parse('2026-09-25T14:21:00.000Z')
  const args = { episode: 'ep58', old, marker, correctedAt, now }
  assert.doesNotThrow(() => validateSourceCorrectionFirstRegistrationClock(args))
  assert.throws(() => validateSourceCorrectionFirstRegistrationClock({ ...args, now: Date.parse('2026-09-25T14:20:50.000Z') }), /首次登記/u)
  assert.throws(() => validateSourceCorrectionFirstRegistrationClock({ ...args, now: Date.parse('2026-09-28T16:00:00.000Z') }), /觀察窗前/u)
  assert.throws(() => validateSourceCorrectionFirstRegistrationClock({ ...args, marker: { completed_at: '2026-10-05T01:00:00.000Z' } }), /marker.completed_at/u)
  assert.throws(() => validateSourceCorrectionFirstRegistrationClock({ ...args, old: { ...old, settlement: { status: 'CLOSED' } } }), /首次登記/u)
})

test('兩個 A3/A2 finalization 不得共用 selection_week_end 覆蓋 append-only identity', async (t) => {
  const fixture = await makeA3CohortFixture(t)
  await appendA3CohortFixtureEpisode(fixture.podcastDir, {
    episode: 54,
    registryRecord: {
      episode: 54,
      air_date: '2026-09-12',
      weekday: 'sat',
      slot_type: 'fri',
      previous_published_episode: 'ep53',
      status: 'in_production',
      exception: {
        reason: 'duplicate-week fail-closed fixture',
        original_slot: '2026-08-28',
        replaces: '2026-08-28 Friday slot',
        counts_as_episode: true,
        next_normal_slot: '2026-09-16(Wed)',
      },
    },
  })
  assert.throws(
    () => discoverCanonicalStrategyCohorts(fixture.podcastDir),
    /strategy cohort selection_week_end 重複/,
  )
})

test('EP52 successful finalization 缺 A3/A2 cohort 必須 fail closed', async (t) => {
  const fixture = await makeA3CohortFixture(t, { removeCohort: true })
  assert.throws(
    () => discoverCanonicalStrategyCohorts(fixture.podcastDir),
    /strategy cohort canonical policy pins|strategy_cohort/,
  )
})

test('EP52 finalization marker 寫入前 replay source proof 並重驗 frozen policy bytes', async (t) => {
  const proofFixture = await makeA3CohortFixture(t)
  rmSync(proofFixture.finalizationPath)
  const receipt = JSON.parse(readFileSync(proofFixture.receiptPath, 'utf8'))
  const forgedProof = 'f'.repeat(64)
  receipt.strategy_cohort.shared_source_proof_sha256 = forgedProof
  receipt.strategy_cohort.rosters.a3_live.source_proof_sha256 = forgedProof
  receipt.strategy_cohort.rosters.a2_shadow.source_proof_sha256 = forgedProof
  writeJson(proofFixture.receiptPath, receipt)
  const scan = JSON.parse(readFileSync(proofFixture.scanPath, 'utf8'))
  scan.selection_preflight = receipt
  writeJson(proofFixture.scanPath, scan)
  assert.throws(
    () => writeBiaotaiFinalizationMarker({
      podcastDir: proofFixture.podcastDir,
      episodeArg: 'ep52',
      weekStart: '2026-08-24',
      selectionWeekEnd: '2026-08-28',
      priceStart: '2026-08-21',
    }),
    /strategy cohort first-pass replay FAIL/,
  )
  assert.equal(existsSync(proofFixture.finalizationPath), false)

  const policyFixture = await makeA3CohortFixture(t)
  rmSync(policyFixture.finalizationPath)
  const shadowPolicyPath = join(
    policyFixture.podcastDir,
    'data/biaotai-selection-policy-a2-r1-2026-08-15.json',
  )
  writeFileSync(shadowPolicyPath, `${readFileSync(shadowPolicyPath, 'utf8').trimEnd()} \n`)
  assert.throws(
    () => writeBiaotaiFinalizationMarker({
      podcastDir: policyFixture.podcastDir,
      episodeArg: 'ep52',
      weekStart: '2026-08-24',
      selectionWeekEnd: '2026-08-28',
      priceStart: '2026-08-21',
    }),
    /shadow_policy path\/version\/sha256 與 frozen bytes 不一致/,
  )
  assert.equal(existsSync(policyFixture.finalizationPath), false)

  const slotFixture = await makeA3CohortFixture(t)
  rmSync(slotFixture.finalizationPath)
  const slotReceipt = JSON.parse(readFileSync(slotFixture.receiptPath, 'utf8'))
  delete slotReceipt.strategy_cohort
  writeJson(slotFixture.receiptPath, slotReceipt)
  const slotScan = JSON.parse(readFileSync(slotFixture.scanPath, 'utf8'))
  slotScan.episode_contract.slot_type = 'wed'
  slotScan.selection_preflight = slotReceipt
  writeJson(slotFixture.scanPath, slotScan)
  assert.throws(
    () => writeBiaotaiFinalizationMarker({
      podcastDir: slotFixture.podcastDir,
      episodeArg: 'ep52',
      weekStart: '2026-08-24',
      selectionWeekEnd: '2026-08-28',
      priceStart: '2026-08-21',
    }),
    /scan slot_type 與 canonical episode contract 不一致/,
  )
  assert.equal(existsSync(slotFixture.finalizationPath), false)
})

test('A3/A2 cohort policy bytes 或已註冊 cache 漂移都 fail closed', async (t) => {
  const fixture = await makeA3CohortFixture(t)
  const paths = canonicalEvaluationPaths(fixture.podcastDir)
  registerCanonicalIssuances(fixture.podcastDir, {
    asOfDate: '2026-08-28',
    todayDate: '2026-08-30',
  })
  const freezePath = join(
    fixture.podcastDir,
    'data/strategy-evaluation/q1-live-strategy-freeze.json',
  )
  const freeze = JSON.parse(readFileSync(freezePath, 'utf8'))
  freeze.current_episode_state.status_reason = 'publication_contract_missing'
  writeJson(freezePath, freeze)
  assert.equal(discoverCanonicalStrategyCohorts(fixture.podcastDir).entries.length, 1)

  const governanceDrift = structuredClone(freeze)
  governanceDrift.minimum_frozen_friday_runs += 1
  writeJson(freezePath, governanceDrift)
  assert.throws(
    () => discoverCanonicalStrategyCohorts(fixture.podcastDir),
    /strategy cohort canonical policy pins|strategy governance freeze current authority/,
  )
  writeJson(freezePath, freeze)

  const shadowPolicyPath = join(
    fixture.podcastDir,
    'data/biaotai-selection-policy-a2-r1-2026-08-15.json',
  )
  const shadowPolicyRaw = readFileSync(shadowPolicyPath, 'utf8')
  writeFileSync(shadowPolicyPath, `${shadowPolicyRaw.trimEnd()} \n`)
  assert.throws(
    () => discoverCanonicalStrategyCohorts(fixture.podcastDir),
    /current bytes 與 issuance pin 不一致/,
  )
  writeFileSync(shadowPolicyPath, shadowPolicyRaw)

  const cache = JSON.parse(readFileSync(paths.cohortCache, 'utf8'))
  cache.entries[0].paired_admissible = !cache.entries[0].paired_admissible
  writeJson(paths.cohortCache, cache)
  assert.throws(
    () => registerCanonicalIssuances(fixture.podcastDir, {
      asOfDate: '2026-08-28',
      todayDate: '2026-08-30',
    }),
    /已註冊 A3\/A2 cohort drift/,
  )
})

test('已註冊 A3/A2 cohort index 漂移不得被下一次 registration 靜默洗回', async (t) => {
  const fixture = await makeA3CohortFixture(t)
  const paths = canonicalEvaluationPaths(fixture.podcastDir)
  registerCanonicalIssuances(fixture.podcastDir, {
    asOfDate: '2026-08-28',
    todayDate: '2026-08-30',
  })
  const index = JSON.parse(readFileSync(paths.cohortIndex, 'utf8'))
  assert.equal(index.entries.length, 1)
  index.entries[0].paired_admissible = !index.entries[0].paired_admissible
  writeJson(paths.cohortIndex, index)

  assert.throws(
    () => registerCanonicalIssuances(fixture.podcastDir, {
      asOfDate: '2026-08-28',
      todayDate: '2026-08-30',
    }),
    /已註冊 A3\/A2 cohort index drift/,
  )
})

test('registration owner override exclusion is exact and malformed authority fails closed', () => {
  for (const counts of [undefined, true, 'false', 0, null]) {
    const disposition = selectionExperimentRegistrationDisposition({
      episode: 48,
      slotType: 'fri',
      selectionPolicy: {
        policy_version: 'a3-sector-first-r1-2026-08-23',
        adoption: {
          owner_override_episode: 48,
          ...(counts === undefined
            ? {}
            : { owner_override_counts_toward_validation: counts }),
        },
      },
    })
    assert.equal(disposition.owner_override_excluded, false)
    assert.equal(disposition.required, false)
  }
  assert.throws(
    () => selectionExperimentRegistrationDisposition({
      episode: 'ep48',
      slotType: 'fri',
      selectionPolicy: { policy_version: 'a3-sector-first-r1-2026-08-23', adoption: {} },
    }),
    /缺合法 episode\/owner override episode/,
  )
  assert.throws(
    () => selectionExperimentRegistrationDisposition({
      episode: '48x',
      slotType: 'fri',
      selectionPolicy: { adoption: { owner_override_episode: 48 } },
    }),
    /缺合法 episode\/owner override episode/,
  )
})

test('dry-run independently discovers EP46 but performs exactly zero canonical writes', async (t) => {
  const fixture = makeLegacyFixture(t)
  const result = await runAutomaticEvaluationLoop({
    podcastDir: fixture.podcastDir,
    asOfDate: '2026-08-16',
    dryRun: true,
  })
  assert.equal(result.status, 'DRY_RUN')
  assert.equal(result.writes, 0)
  assert.deepEqual(result.due, ['2026-08-14'])
  assert.equal(existsSync(canonicalEvaluationPaths(fixture.podcastDir).root), false)
})

test('production CLI exposes only fixed-path as-of/dry-run controls', () => {
  const help = spawnSync(process.execPath, [LOOP_CLI, '--help'], { encoding: 'utf8' })
  assert.equal(help.status, 0, help.stderr)
  assert.match(help.stdout, /only production entrypoint/)
  assert.match(help.stdout, /does not accept hand-written envelopes/)
  assert.doesNotMatch(help.stdout, /--ledger|--issuance-index|--output/)
})

test('production CLI rejects future Asia/Taipei as-of before discovery or writes', () => {
  const future = addCalendarDays(taipeiToday(), 1)
  const result = spawnSync(process.execPath, [LOOP_CLI, '--as-of', future, '--dry-run'], {
    encoding: 'utf8',
  })
  assert.equal(result.status, 1)
  assert.match(result.stderr, /晚於 Asia\/Taipei today/)
})

test('single fixed loop registers, settles week_void, writes mandatory report and verifies it', async (t) => {
  const fixture = makeLegacyFixture(t)
  const result = await runAutomaticEvaluationLoop({
    podcastDir: fixture.podcastDir,
    asOfDate: '2026-08-16',
  })
  assert.equal(result.status, 'PASS')
  assert.equal(result.settled, 1)
  assert.equal(result.informative, 0)
  const paths = canonicalEvaluationPaths(fixture.podcastDir)
  const rows = parseLedger(readFileSync(paths.ledger, 'utf8'))
  assert.equal(rows[0].disposition, 'week_void')
  const report = JSON.parse(readFileSync(paths.report, 'utf8'))
  assert.equal(report.n_informative, 0)
  assert.ok(Object.values(report.metrics).every((value) => value === null))
  assert.equal(checkCanonicalEvaluationState(fixture.podcastDir, '2026-08-16').rows.length, 1)
})

test('modern prospective finalization registers only when first-pass bytes and union proof are exact', async (t) => {
  const fixture = await makeModernFinalizationFixture(t)
  const discovered = discoverCanonicalIssuances(fixture.podcastDir)
  assert.equal(discovered.entries.length, 1)
  assert.equal(discovered.entries[0].first_pass.sha256, H(readFileSync(fixture.firstPassPath, 'utf8')))
  registerFixture(fixture)
  const before = readFileSync(canonicalEvaluationPaths(fixture.podcastDir).cache)
  writeFileSync(fixture.firstPassPath, '{"tampered":true}\n')
  assert.throws(() => registerFixture(fixture), /successful exact finalization/)
  assert.deepEqual(readFileSync(canonicalEvaluationPaths(fixture.podcastDir).cache), before)
})

test('frozen finalization remains valid after registry publishes and workflow type evolves', async (t) => {
  const fixture = await makeModernFinalizationFixture(t)
  const registryPath = join(fixture.podcastDir, 'episode-registry.json')
  const registry = JSON.parse(readFileSync(registryPath, 'utf8'))
  registry.episodes[fixture.episodeKey].status = 'published'
  writeJson(registryPath, registry)
  const typesPath = join(fixture.podcastDir, 'tools', 'episode-types.json')
  const types = JSON.parse(readFileSync(typesPath, 'utf8'))
  types.types.fri.segment_roles[0].note = 'current workflow schema evolved after issuance freeze'
  writeJson(typesPath, types)

  const discovered = discoverCanonicalIssuances(fixture.podcastDir)
  assert.deepEqual(discovered.entries.map((entry) => entry.episode), [fixture.episodeKey])
})

test('registry lifecycle compatibility rejects stable episode field drift', async (t) => {
  const fixture = await makeModernFinalizationFixture(t)
  const registryPath = join(fixture.podcastDir, 'episode-registry.json')
  const registry = JSON.parse(readFileSync(registryPath, 'utf8'))
  registry.episodes[fixture.episodeKey].status = 'published'
  registry.episodes[fixture.episodeKey].previous_published_episode = 'ep46'
  writeJson(registryPath, registry)

  assert.throws(
    () => discoverCanonicalIssuances(fixture.podcastDir),
    /canonical episode contract stable fields drift/,
  )
})

test('single-file frozen type snapshot resign cannot escape receipt binding', async (t) => {
  const fixture = await makeModernFinalizationFixture(t)
  const scan = JSON.parse(readFileSync(fixture.scanPath, 'utf8'))
  scan.episode_contract.type_snapshot.segment_roles[0].note = 'forged after finalization'
  const forgedPayload = { ...scan.episode_contract }
  delete forgedPayload.snapshot_sha256
  scan.episode_contract.snapshot_sha256 = sha256Object(forgedPayload)
  writeJson(fixture.scanPath, scan)

  assert.throws(
    () => discoverCanonicalIssuances(fixture.podcastDir),
    /receipt 未精確綁定 frozen episode contract snapshot hash/,
  )
})

test('EP50 coordinated deletion and hash resign cannot downgrade modern finalization', async (t) => {
  const fixture = await makeModernFinalizationFixture(t, {
    episode: 50,
    selectionSlotDate: '2026-08-28',
    marketAsOfDate: '2026-08-28',
    airDate: '2026-08-28',
  })
  const receipt = JSON.parse(readFileSync(fixture.receiptPath, 'utf8'))
  for (const key of ['selection_slot_date', 'market_as_of_date', 'first_pass_snapshot_path']) {
    delete receipt[key]
  }
  delete receipt.selection_experiment
  const receiptSha = writeJson(fixture.receiptPath, receipt)
  const scan = JSON.parse(readFileSync(fixture.scanPath, 'utf8'))
  scan.selection_policy = {
    policy_version: 'a3-sector-first-r1-2026-08-23',
    adoption: {
      owner_override_episode: 48,
      owner_override_counts_toward_validation: false,
    },
  }
  delete scan.selection_policy.policy_version
  delete scan.episode_contract
  delete scan.selection_experiment
  scan.selection_preflight = receipt
  const scanSha = writeJson(fixture.scanPath, scan)
  const marker = JSON.parse(readFileSync(fixture.finalizationPath, 'utf8'))
  for (const key of ['selection_slot_date', 'market_as_of_date', 'first_pass_sha256']) {
    delete marker[key]
  }
  marker.scan_sha256 = scanSha
  marker.receipt_sha256 = receiptSha
  writeJson(fixture.finalizationPath, marker)

  assert.throws(
    () => discoverCanonicalIssuances(fixture.podcastDir),
    /modern receipt 缺 selection_slot_date；不得降級 legacy/,
  )
})

test('receipt root and finalization marker are closed schemas', async (t) => {
  const receiptFixture = await makeModernFinalizationFixture(t)
  const receipt = JSON.parse(readFileSync(receiptFixture.receiptPath, 'utf8'))
  receipt.unknown_root_field = 'forged'
  const receiptSha = writeJson(receiptFixture.receiptPath, receipt)
  const scan = JSON.parse(readFileSync(receiptFixture.scanPath, 'utf8'))
  scan.selection_preflight = receipt
  const scanSha = writeJson(receiptFixture.scanPath, scan)
  const marker = JSON.parse(readFileSync(receiptFixture.finalizationPath, 'utf8'))
  marker.receipt_sha256 = receiptSha
  marker.scan_sha256 = scanSha
  writeJson(receiptFixture.finalizationPath, marker)
  assert.throws(
    () => registerFixture(receiptFixture),
    /prospective receipt root.*unknown_root_field|closed schema/,
  )

  const markerFixture = await makeModernFinalizationFixture(t)
  const markerWithUnknown = JSON.parse(readFileSync(markerFixture.finalizationPath, 'utf8'))
  markerWithUnknown.unknown_marker_field = true
  writeJson(markerFixture.finalizationPath, markerWithUnknown)
  assert.throws(
    () => registerFixture(markerFixture),
    /finalization marker.*closed schema.*unknown_marker_field/,
  )
})

test('odd-numbered and special Friday episodes are discovered by canonical slot, not parity', async (t) => {
  const odd = await makeModernFinalizationFixture(t, {
    episode: 47,
    selectionSlotDate: '2026-08-21',
    airDate: '2026-08-21',
  })
  assert.deepEqual(
    discoverCanonicalIssuances(odd.podcastDir).entries.map((entry) => entry.episode),
    ['ep47'],
  )

  const special = await makeModernFinalizationFixture(t, {
    episode: 49,
    selectionSlotDate: '2026-08-21',
    marketAsOfDate: '2026-08-21',
    airDate: '2026-08-22',
    exception: {
      reason: 'special Saturday recording for Friday slot',
      original_slot: '2026-08-21(五)',
      replaces: '2026-08-21(五) 的週五型時段',
      counts_as_episode: true,
      next_normal_slot: '2026-08-26(三)',
    },
  })
  const discovered = discoverCanonicalIssuances(special.podcastDir)
  assert.equal(discovered.entries[0].selection_week_end, '2026-08-21')
  const registryPath = join(special.podcastDir, 'episode-registry.json')
  const registry = JSON.parse(readFileSync(registryPath, 'utf8'))
  registry.episodes.ep49.exception.original_slot = '2026-08-14(五)'
  writeJson(registryPath, registry)
  assert.throws(
    () => discoverCanonicalIssuances(special.podcastDir),
    /canonical episode contract|successful exact finalization|canonical original Friday slot/,
  )
})

test('registration bundle rolls index/cache back exactly when the second write phase fails', (t) => {
  const fixture = makeLegacyFixture(t)
  registerFixture(fixture)
  const paths = canonicalEvaluationPaths(fixture.podcastDir)
  const beforeIndex = readFileSync(paths.index)
  const beforeCache = readFileSync(paths.cache)
  assert.throws(
    () => registerFixture(fixture, { testOnlyFailAfterCommit: 1 }),
    /test-only injected bundle failure/,
  )
  assert.deepEqual(readFileSync(paths.index), beforeIndex)
  assert.deepEqual(readFileSync(paths.cache), beforeCache)
})

test('marker-only registration rechecks as-of against newly discovered week and rolls all cache writes back', async (t) => {
  const fixture = await makeModernFinalizationFixture(t, {
    selectionSlotDate: '2026-08-21',
    marketAsOfDate: '2026-08-21',
    airDate: '2026-08-21',
  })
  const paths = canonicalEvaluationPaths(fixture.podcastDir)
  assert.equal(existsSync(paths.cache), false)
  assert.equal(existsSync(paths.index), false)
  assert.throws(
    () => registerFixture(fixture, { asOfDate: '2026-08-20' }),
    /canonical index as-of 2026-08-21.*禁止時間倒退/,
  )
  assert.equal(existsSync(paths.cache), false)
  assert.equal(existsSync(paths.index), false)
  assert.equal(existsSync(fixture.finalizationPath), true, 'pre-existing marker is not a registration write')
})

test('production entry post-discovery monotonic gate rolls registration bundle back before settle/report', async (t) => {
  const fixture = await makeModernFinalizationFixture(t, {
    selectionSlotDate: '2026-08-21',
    marketAsOfDate: '2026-08-21',
    airDate: '2026-08-21',
  })
  const paths = canonicalEvaluationPaths(fixture.podcastDir)
  const markerBefore = readFileSync(fixture.finalizationPath)
  const source = [
    `import { main } from ${JSON.stringify(new URL('./strategy-evaluation-loop.mjs', import.meta.url).href)}`,
    `process.exitCode = await main(['--as-of', '2026-08-20'], { podcastDir: ${JSON.stringify(fixture.podcastDir)}, todayDate: '2026-12-31' })`,
  ].join('\n')
  const child = spawnSync(process.execPath, ['--input-type=module', '--eval', source], {
    encoding: 'utf8',
  })
  assert.equal(child.status, 1)
  assert.match(child.stderr, /canonical index as-of 2026-08-21.*禁止時間倒退/)
  for (const path of [
    paths.index,
    paths.cache,
    paths.cohortIndex,
    paths.cohortCache,
    paths.ledger,
    paths.report,
  ]) {
    assert.equal(existsSync(path), false, `${path} must remain absent`)
  }
  assert.deepEqual(readFileSync(fixture.finalizationPath), markerBefore)
})

test('append-once registration rejects coordinated replayable receipt/final scan/marker drift', async (t) => {
  const original = await makeModernFinalizationFixture(t)
  registerFixture(original)
  const paths = canonicalEvaluationPaths(original.podcastDir)
  const beforeIndex = readFileSync(paths.index)
  const beforeCache = readFileSync(paths.cache)
  const replacement = await makeModernFinalizationFixture(t, { stockDailyReturn: 0.025 })
  copyFileSync(replacement.receiptPath, original.receiptPath)
  copyFileSync(replacement.scanPath, original.scanPath)
  copyFileSync(replacement.finalizationPath, original.finalizationPath)
  assert.throws(
    () => registerFixture(original),
    /append-once 拒絕重簽/,
  )
  assert.deepEqual(readFileSync(paths.index), beforeIndex)
  assert.deepEqual(readFileSync(paths.cache), beforeCache)
})

test('EP46 exact locator alias preserves registered cache/index/ledger/report bytes', async (t) => {
  const fixture = makeLegacyFixture(t)
  registerFixture(fixture)
  const decisionSha = JSON.parse(readFileSync(canonicalEvaluationPaths(fixture.podcastDir).cache, 'utf8'))
    .entries[0].owner_exclusion.decision.sha256
  const paths = rewriteRegisteredOwnerDecisionRef(fixture, {
    path: '../../../../decisions/2026-08-15-biaotai-selection-a2-provisional.md',
    sha256: decisionSha,
  })
  const beforeRegistration = {
    cache: readFileSync(paths.cache),
    index: readFileSync(paths.index),
  }
  const registeredAuthoritySha = JSON.parse(beforeRegistration.index.toString('utf8'))
    .entries[0].canonical_authority_sha256

  await runAutomaticEvaluationLoop({
    podcastDir: fixture.podcastDir,
    asOfDate: '2026-08-16',
    todayDate: '2026-08-30',
  })

  assert.deepEqual(readFileSync(paths.cache), beforeRegistration.cache)
  assert.deepEqual(readFileSync(paths.index), beforeRegistration.index)
  assert.equal(
    JSON.parse(readFileSync(paths.cache, 'utf8')).entries[0].owner_exclusion.decision.path,
    '../../../../decisions/2026-08-15-biaotai-selection-a2-provisional.md',
  )
  assert.equal(
    JSON.parse(readFileSync(paths.index, 'utf8')).entries[0].canonical_authority_sha256,
    registeredAuthoritySha,
  )
  assert.equal(checkCanonicalIssuanceRegistrationState(fixture.podcastDir, '2026-08-16').rows.length, 1)

  const settled = Object.fromEntries(
    ['cache', 'index', 'ledger', 'report'].map((key) => [key, readFileSync(paths[key])]),
  )
  registerFixture(fixture, { asOfDate: '2026-08-16' })
  for (const [key, bytes] of Object.entries(settled)) {
    assert.deepEqual(readFileSync(paths[key]), bytes, `${key} must remain byte-exact`)
  }
})

test('EP46 locator alias rejects exact old path when decision SHA differs', (t) => {
  const fixture = makeLegacyFixture(t)
  registerFixture(fixture)
  const paths = rewriteRegisteredOwnerDecisionRef(fixture, {
    path: '../../../../decisions/2026-08-15-biaotai-selection-a2-provisional.md',
    sha256: `0${'2c876948dc89389f6b639f6358690b367e80da39a99166b30adec2f98fb70c01'.slice(1)}`,
  })
  const beforeCache = readFileSync(paths.cache)
  const beforeIndex = readFileSync(paths.index)
  assert.throws(() => registerFixture(fixture), /append-once 拒絕重簽/)
  assert.deepEqual(readFileSync(paths.cache), beforeCache)
  assert.deepEqual(readFileSync(paths.index), beforeIndex)
})

test('EP46 locator alias rejects arbitrary path even when decision SHA is identical', (t) => {
  const fixture = makeLegacyFixture(t)
  registerFixture(fixture)
  const decisionSha = JSON.parse(readFileSync(canonicalEvaluationPaths(fixture.podcastDir).cache, 'utf8'))
    .entries[0].owner_exclusion.decision.sha256
  const paths = rewriteRegisteredOwnerDecisionRef(fixture, {
    path: '../../vendor/portfolio-dashboard/decisions/./2026-08-15-biaotai-selection-a2-provisional.md',
    sha256: decisionSha,
  })
  const beforeCache = readFileSync(paths.cache)
  const beforeIndex = readFileSync(paths.index)
  assert.throws(() => registerFixture(fixture), /append-once 拒絕重簽/)
  assert.deepEqual(readFileSync(paths.cache), beforeCache)
  assert.deepEqual(readFileSync(paths.index), beforeIndex)
})

test('registration rejects episode artifact symlinks whose realpath escapes canonical episode root', async (t) => {
  const fixture = await makeModernFinalizationFixture(t)
  const outside = join(fixture.podcastDir, 'outside-selection-preflight.json')
  copyFileSync(fixture.receiptPath, outside)
  rmSync(fixture.receiptPath)
  symlinkSync(outside, fixture.receiptPath)
  assert.throws(
    () => registerFixture(fixture),
    /realpath 逃出 canonical root/,
  )
})

test('as-of is monotonic against canonical report, failure attempts, and issuance index', async (t) => {
  const settled = makeLegacyFixture(t)
  await runAutomaticEvaluationLoop({
    podcastDir: settled.podcastDir,
    asOfDate: '2026-08-16',
    todayDate: '2026-08-30',
  })
  await assert.rejects(
    runAutomaticEvaluationLoop({
      podcastDir: settled.podcastDir,
      asOfDate: '2026-08-15',
      todayDate: '2026-08-30',
    }),
    /禁止時間倒退/,
  )

  const indexed = makeLegacyFixture(t)
  registerFixture(indexed)
  assert.throws(
    () => assertOperationalAsOf(
      canonicalEvaluationPaths(indexed.podcastDir),
      '2026-08-13',
      '2026-08-30',
    ),
    /canonical index as-of 2026-08-14/,
  )

  const failureRoot = mkdtempSync(join(tmpdir(), 'strategy-failure-asof-'))
  t.after(() => rmSync(failureRoot, { recursive: true, force: true }))
  const failurePaths = canonicalEvaluationPaths(failureRoot)
  writeJson(join(failurePaths.failures, '2026-08-14-ep48-attempt-1.json'), {
    attempted_on: '2026-08-20',
  })
  assert.throws(
    () => assertOperationalAsOf(failurePaths, '2026-08-19', '2026-08-30'),
    /canonical failure:.* as-of 2026-08-20/,
  )
})

test('registration default as-of 取 canonical report、failure 與 discovery 的最晚日期', () => {
  const root = mkdtempSync(join(tmpdir(), 'strategy-registration-asof-'))
  try {
    const paths = canonicalEvaluationPaths(root)
    writeJson(paths.report, { as_of_date: '2026-08-20' })
    writeJson(join(paths.failures, '2026-08-14-ep48-attempt-1.json'), {
      attempted_on: '2026-08-22',
    })
    assert.equal(
      resolveCanonicalOperationalAsOf(paths, [{ selection_week_end: '2026-08-21' }]),
      '2026-08-22',
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('registration default as-of 對壞日期與無 anchor fail closed', () => {
  const root = mkdtempSync(join(tmpdir(), 'strategy-registration-asof-invalid-'))
  try {
    const paths = canonicalEvaluationPaths(root)
    assert.throws(() => resolveCanonicalOperationalAsOf(paths), /找不到 operational as-of anchor/)
    writeJson(paths.report, { as_of_date: '2026-02-30' })
    assert.throws(() => resolveCanonicalOperationalAsOf(paths), /不是有效日期/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('empty hand-filled cache/index cannot hide an independently discovered settlement', async (t) => {
  const fixture = makeLegacyFixture(t)
  await runAutomaticEvaluationLoop({ podcastDir: fixture.podcastDir, asOfDate: '2026-08-16' })
  const paths = canonicalEvaluationPaths(fixture.podcastDir)
  const cache = JSON.parse(readFileSync(paths.cache, 'utf8'))
  const index = JSON.parse(readFileSync(paths.index, 'utf8'))
  cache.entries = []
  index.entries = []
  writeJson(paths.cache, cache)
  writeJson(paths.index, index)
  assert.throws(
    () => checkCanonicalEvaluationState(fixture.podcastDir, '2026-08-16'),
    /independent discovery 不一致/,
  )
})

test('two automatic writers share one canonical lock; only one may mutate', async (t) => {
  const fixture = makeLegacyFixture(t)
  const results = await Promise.allSettled([
    runAutomaticEvaluationLoop({ podcastDir: fixture.podcastDir, asOfDate: '2026-08-16' }),
    runAutomaticEvaluationLoop({ podcastDir: fixture.podcastDir, asOfDate: '2026-08-16' }),
  ])
  assert.equal(results.filter((row) => row.status === 'fulfilled').length, 1)
  assert.equal(results.filter((row) => row.status === 'rejected').length, 1)
  assert.match(results.find((row) => row.status === 'rejected').reason.message, /loop lock 已存在/)
})

test('two real processes with different as-of cannot roll canonical state backward', async (t) => {
  const fixture = makeLegacyFixture(t)
  const runChild = (asOfDate) => new Promise((resolveResult) => {
    const source = [
      `import { runAutomaticEvaluationLoop } from ${JSON.stringify(`file://${join(import.meta.dirname, 'lib/strategy-evaluation-loop.mjs')}`)}`,
      `try { await runAutomaticEvaluationLoop({ podcastDir: ${JSON.stringify(fixture.podcastDir)}, asOfDate: ${JSON.stringify(asOfDate)}, todayDate: '2026-08-30' }); process.exitCode = 0 }`,
      `catch (error) { process.stderr.write(error.message + '\\n'); process.exitCode = 1 }`,
    ].join('\n')
    const child = spawn(process.execPath, ['--input-type=module', '--eval', source], {
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let stderr = ''
    child.stderr.on('data', (chunk) => { stderr += chunk })
    child.on('close', (status) => resolveResult({ status, stderr }))
  })
  const raced = await Promise.all([runChild('2026-08-15'), runChild('2026-08-16')])
  assert.ok(raced.some((row) => row.status === 0))
  assert.ok(raced.some((row) => row.status === 1 && /loop lock 已存在/.test(row.stderr)))
  const forward = await runChild('2026-08-16')
  assert.equal(forward.status, 0, forward.stderr)
  const backward = await runChild('2026-08-15')
  assert.equal(backward.status, 1)
  assert.match(backward.stderr, /禁止時間倒退/)
  const report = JSON.parse(readFileSync(canonicalEvaluationPaths(fixture.podcastDir).report, 'utf8'))
  assert.equal(report.as_of_date, '2026-08-16')
})

test('deterministic producer recomputes stock and TAIEX total returns from pinned official bytes', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'strategy-market-producer-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const podcastDir = join(root, 'podcast')
  const paths = canonicalEvaluationPaths(podcastDir)
  const adapted = adaptedProspective()
  const produced = await produceCanonicalOutcome({
    podcastDir,
    paths,
    episode: 'ep48',
    adapted,
    asOfDate: '2026-08-21',
    fetcher: fakeOfficialFetcher(podcastDir),
  })
  assert.equal(produced.status, 'COMPLETE')
  const outcome = JSON.parse(readFileSync(produced.path, 'utf8'))
  validateOutcomeArtifact(outcome, adapted, { outcomePath: produced.path })
  const sourcePath = join(paths.sources, '2026-08-14-ep48-union-total-returns.json')
  const source = JSON.parse(readFileSync(sourcePath, 'utf8'))
  assert.deepEqual(source.results.map((row) => [row.stock_id, row.excess_pp]), [
    ['1001', 8], ['1002', 3], ['1003', -2],
  ])
  assert.equal(source.trading_day_coverage.window_end_trading_date, '2026-08-21')
})

test('coverage failure has typed bounded retries and only terminal attempt may create INCOMPLETE', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'strategy-market-retry-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const podcastDir = join(root, 'podcast')
  const paths = canonicalEvaluationPaths(podcastDir)
  const adapted = adaptedProspective()
  const fetcher = async () => { throw new Error('opaque transport error must not enter receipt') }
  await assert.rejects(
    produceCanonicalOutcome({ podcastDir, paths, episode: 'ep48', adapted, asOfDate: '2026-08-21', fetcher }),
    /coverage retry 1\/3 scheduled/,
  )
  await assert.rejects(
    produceCanonicalOutcome({ podcastDir, paths, episode: 'ep48', adapted, asOfDate: '2026-08-21', fetcher }),
    /next retry not before 2026-08-22/,
  )
  await assert.rejects(
    produceCanonicalOutcome({ podcastDir, paths, episode: 'ep48', adapted, asOfDate: '2026-08-22', fetcher }),
    /coverage retry 2\/3 scheduled/,
  )
  const terminal = await produceCanonicalOutcome({
    podcastDir, paths, episode: 'ep48', adapted, asOfDate: '2026-08-23', fetcher,
  })
  assert.equal(terminal.status, 'INCOMPLETE')
  const outcome = JSON.parse(readFileSync(terminal.path, 'utf8'))
  assert.equal(outcome.incomplete_reason, 'typed_coverage_failure')
  validateOutcomeArtifact(outcome, adapted, { outcomePath: terminal.path })
  const failure = JSON.parse(readFileSync(join(paths.failures, '2026-08-14-ep48-attempt-3.json'), 'utf8'))
  assert.equal(failure.terminal, true)
  assert.equal(failure.next_retry_not_before, null)
  assert.equal(failure.attempt, 3)
  assert.ok(failure.reason_codes.every((code) => /^[A-Z_]+$/.test(code)))
  assert.equal(JSON.stringify(failure).includes('opaque transport error'), false)

  const sourcePath = join(paths.sources, '2026-08-14-ep48-union-total-returns.json')
  const sourceRaw = readFileSync(sourcePath, 'utf8')
  const attemptPaths = [1, 2, 3].map((attempt) => (
    join(paths.failures, `2026-08-14-ep48-attempt-${attempt}.json`)
  ))
  const attemptRaws = attemptPaths.map((path) => readFileSync(path, 'utf8'))
  const validSource = JSON.parse(sourceRaw)

  const wrongName = join(paths.failures, '2026-08-14-ep48-terminal-copy.json')
  writeFileSync(wrongName, attemptRaws[2])
  const wrongPathSource = structuredClone(validSource)
  wrongPathSource.failure_receipt = {
    path: '../failures/2026-08-14-ep48-terminal-copy.json',
    sha256: H(attemptRaws[2]),
  }
  assert.throws(
    () => deriveUnionReturnSource(wrongPathSource, adapted, sourcePath),
    /canonical filename\/path/,
  )

  const resignTail = () => {
    let priorRaw = readFileSync(attemptPaths[0], 'utf8')
    for (let index = 1; index < attemptPaths.length; index += 1) {
      const row = JSON.parse(readFileSync(attemptPaths[index], 'utf8'))
      row.previous_receipt_sha256 = H(priorRaw)
      writeJson(attemptPaths[index], row)
      priorRaw = readFileSync(attemptPaths[index], 'utf8')
    }
    const source = JSON.parse(sourceRaw)
    source.failure_receipt.sha256 = H(priorRaw)
    return source
  }

  const deadlineForgery = JSON.parse(attemptRaws[0])
  deadlineForgery.deadline_date = '2026-08-25'
  writeJson(attemptPaths[0], deadlineForgery)
  assert.throws(
    () => deriveUnionReturnSource(resignTail(), adapted, sourcePath),
    /deadline_date 未由 frozen issuance window重算|deadline_date 未由 frozen issuance window 重算/,
  )

  attemptRaws.forEach((raw, index) => writeFileSync(attemptPaths[index], raw))
  const terminalForgery = JSON.parse(attemptRaws[0])
  terminalForgery.terminal = true
  terminalForgery.next_retry_not_before = null
  writeJson(attemptPaths[0], terminalForgery)
  assert.throws(
    () => deriveUnionReturnSource(resignTail(), adapted, sourcePath),
    /terminal 未由 typed retry policy 重算/,
  )
})

test('prior failure chain is formally validated before a next attempt can write', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'strategy-prior-failure-formal-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const podcastDir = join(root, 'podcast')
  const paths = canonicalEvaluationPaths(podcastDir)
  const adapted = adaptedProspective()
  const fetcher = async () => { throw new Error('typed fixture transport failure') }
  await assert.rejects(
    produceCanonicalOutcome({ podcastDir, paths, episode: 'ep48', adapted, asOfDate: '2026-08-21', fetcher }),
    /coverage retry 1\/3 scheduled/,
  )
  const attempt1Path = join(paths.failures, '2026-08-14-ep48-attempt-1.json')
  const original = readFileSync(attempt1Path, 'utf8')
  const mutations = [
    {
      label: 'unknown field',
      pattern: /有未知欄位.*unknown_field/,
      apply: (value) => { value.unknown_field = true },
    },
    {
      label: 'untyped reason',
      pattern: /reason_codes.*canonical typed/,
      apply: (value) => { value.reason_codes = ['FREE_TEXT'] },
    },
    {
      label: 'invalid coverage hash',
      pattern: /coverage_sha256.*64 位小寫 SHA-256/,
      apply: (value) => { value.coverage_sha256 = '0'.repeat(63) },
    },
  ]
  for (const mutation of mutations) {
    writeFileSync(attempt1Path, original)
    const value = JSON.parse(original)
    mutation.apply(value)
    writeJson(attempt1Path, value)
    const before = snapshotTree(paths.root)
    await assert.rejects(
      produceCanonicalOutcome({ podcastDir, paths, episode: 'ep48', adapted, asOfDate: '2026-08-22', fetcher }),
      mutation.pattern,
      mutation.label,
    )
    assert.deepEqual(snapshotTree(paths.root), before, `${mutation.label} must be zero-write`)
    assert.equal(existsSync(join(paths.failures, '2026-08-14-ep48-attempt-2.json')), false)
    assert.equal(existsSync(join(paths.sources, '2026-08-14-ep48-union-total-returns.json')), false)
    assert.equal(existsSync(join(paths.outcomes, '2026-08-14-ep48.json')), false)
  }
})

// ── 可攜性：artifact 裡存著別台機器的絕對路徑時，仍然要跑得動 ─────────────
// 這是 CI（Linux runner）與 VM 的真實條件。identity 由 selection_policy_hash 保證，
// 路徑只是指向哪一份，所以依 basename 解析既安全又可攜。
test('selection_policy_path 是別台機器的絕對路徑時，仍以 basename 解析而不是 ENOENT', async (t) => {
  const fixture = makeLegacyFixture(t, { legacyAbsolutePolicyPath: true })
  const declared = JSON.parse(readFileSync(join(fixture.podcastDir, 'ep46/biaotai-scan.json'), 'utf8'))
    .metadata.selection_policy_path
  assert.match(declared, /^\/nonexistent-machine\//)

  const result = await runAutomaticEvaluationLoop({
    podcastDir: fixture.podcastDir,
    asOfDate: '2026-08-16',
    dryRun: true,
  })
  assert.equal(result.status, 'DRY_RUN')
  assert.deepEqual(result.due, ['2026-08-14'])
})

// ── 2026-08-21：決議副本住 repo 內，且更正鏈必須在場 ────────────────────
// 舊版讀 `../../decisions/…` 跳出 repo，CI 與 VM 都拿不到（jcv-self-media#45 首跑 8 支 ENOENT），
// 而那份檔當時兩個 repo 都沒 track——證明 override 被授權的證據沒有人能複驗。
test('缺 2026-08-21 更正 → BLOCK（8/15 的 pre_publication 前提已知有誤，不得原樣生效）', async (t) => {
  const fixture = makeLegacyFixture(t)
  rmSync(join(fixture.vendorDir, '2026-08-21-ep46-publication-timeline-correction.md'))

  await assert.rejects(
    () => runAutomaticEvaluationLoop({ podcastDir: fixture.podcastDir, asOfDate: '2026-08-16', dryRun: true }),
    /缺 2026-08-21 發布時間線更正/,
  )
})

test('決議副本 bytes 被改 → BLOCK（identity 靠 SHA，不靠路徑）', async (t) => {
  const fixture = makeLegacyFixture(t)
  const p = join(fixture.vendorDir, '2026-08-15-biaotai-selection-a2-provisional.md')
  writeFileSync(p, `${readFileSync(p, 'utf8')}\n（有人加了一行）\n`)

  await assert.rejects(
    () => runAutomaticEvaluationLoop({ podcastDir: fixture.podcastDir, asOfDate: '2026-08-16', dryRun: true }),
    /未命中已裁定 immutable SHA-256/,
  )
})
