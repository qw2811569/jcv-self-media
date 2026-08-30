import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  addCalendarDays,
  buildSelectionPreflightReceipt,
  CONTRACT_VERSION,
  createFinMindEvaluator,
  EXPERIMENT_BENCHMARK,
  evaluatePriceHistory,
  Q1_ISSUANCE_PROFILE,
  resolveSelectedPrefix,
  runCli,
  SELECTION_EXPERIMENT_CONTRACT_VERSION,
  SELECTION_EXPERIMENT_ID,
  STRATEGY_COHORT_CONTRACT_VERSION,
  STRATEGY_COHORT_EXPERIMENT_ID,
  strategyCohortPairingDisposition,
  strategyGovernanceAuthoritySha256,
  validateDateContract,
  validateScanContract,
  verifySelectionPreflightReceipt,
} from './preflight-new-call.mjs'
import { rebuildA3Q1SectorConfirmation } from './lib/q1-sector-confirmation.mjs'

const HASH = 'a'.repeat(64)
const LIVE_SELECTION_POLICY_PATH = new URL(
  '../data/biaotai-selection-policy-a2-r1-2026-08-15.json',
  import.meta.url,
)
const A3_SELECTION_POLICY_RAW = readFileSync(new URL(
  '../data/biaotai-selection-policy-a3-sector-first-r1-2026-08-23.json',
  import.meta.url,
))
const A3_SELECTION_POLICY = JSON.parse(A3_SELECTION_POLICY_RAW.toString('utf8'))
const A3_SELECTION_POLICY_HASH = createHash('sha256')
  .update(A3_SELECTION_POLICY_RAW)
  .digest('hex')
const A2_SELECTION_POLICY_RAW = readFileSync(new URL(
  '../data/biaotai-selection-policy-a2-r1-2026-08-15.json',
  import.meta.url,
))
const A2_SELECTION_POLICY_HASH = createHash('sha256')
  .update(A2_SELECTION_POLICY_RAW)
  .digest('hex')
const STRATEGY_FREEZE_RAW = readFileSync(new URL(
  '../data/strategy-evaluation/q1-live-strategy-freeze.json',
  import.meta.url,
))
const STRATEGY_FREEZE_HASH = strategyGovernanceAuthoritySha256(
  JSON.parse(STRATEGY_FREEZE_RAW.toString('utf8')),
)
const SECTOR_TAXONOMY_RAW = readFileSync(new URL(
  '../data/sector-taxonomy.json',
  import.meta.url,
))
const A3_TRADING_DAYS = Object.freeze([
  '2026-08-17(Mon)',
  '2026-08-18(Tue)',
  '2026-08-19(Wed)',
  '2026-08-20(Thu)',
  '2026-08-21(Fri)',
])

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map(
      (key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`,
    ).join(',')}}`
  }
  return JSON.stringify(value)
}

function scanFixture(rankings = {}, {
  episode = 46,
  overrideCounts = false,
  slotType = 'fri',
  selectionSlotDate = '2026-08-14',
  marketAsOfDate = '2026-08-14',
  airDate = selectionSlotDate,
  originalSlot = null,
} = {}) {
  const provisionalRankings = {
    q1: rankings.q1 ?? [],
    q2: rankings.q2 ?? [],
    q3: rankings.q3 ?? [],
    q4: rankings.q4 ?? [],
  }
  const normalizedRankings = Object.fromEntries(Object.entries(provisionalRankings).map(
    ([quadrant, rows]) => [quadrant, rows.map((row) => String(
      typeof row === 'string' ? row : row.stock_id,
    ))],
  ))
  const snapshotHash = createHash('sha256').update(canonicalJson({
    selection_slot_date: selectionSlotDate,
    market_as_of_date: marketAsOfDate,
    selection_policy_sha256: HASH,
    provisional_rankings: normalizedRankings,
  })).digest('hex')
  const episodeContractPayload = {
    contract_version: 'episode-slot-contract-v1',
    episode: `ep${episode}`,
    slot_type: slotType,
    registry_entry: {
      episode,
      air_date: airDate,
      slot_type: slotType,
      exception: originalSlot == null ? null : { original_slot: originalSlot },
    },
    type_snapshot: { id: slotType, expected_weekday: slotType },
    source_hashes: { episode_registry: '1'.repeat(64), episode_types: '2'.repeat(64) },
  }
  const episodeContract = {
    ...episodeContractPayload,
    snapshot_sha256: createHash('sha256').update(canonicalJson(episodeContractPayload)).digest('hex'),
  }
  const observations = marketAsOfDate === selectionSlotDate
    ? [{
        date: marketAsOfDate,
        status: 'COMPLETE',
        twse_source_sha256: '3'.repeat(64),
        tpex_source_sha256: '4'.repeat(64),
      }]
    : [
        {
          date: marketAsOfDate,
          status: 'COMPLETE',
          twse_source_sha256: '3'.repeat(64),
          tpex_source_sha256: '4'.repeat(64),
        },
        {
          date: selectionSlotDate,
          status: 'CLOSED',
          twse_source_sha256: '5'.repeat(64),
          tpex_source_sha256: '6'.repeat(64),
        },
      ]
  const marketCalendarPayload = {
    contract_version: 'dual-market-session-calendar-v1',
    selection_slot_date: selectionSlotDate,
    market_as_of_date: marketAsOfDate,
    observations,
  }
  const marketCalendar = {
    ...marketCalendarPayload,
    snapshot_sha256: createHash('sha256').update(canonicalJson(marketCalendarPayload)).digest('hex'),
  }
  const experimentRequired = episode > 46 && slotType === 'fri'
  const validationExclusion = {
    episode: `EP${episode}`,
    owner_override_episode: 'EP46',
    owner_override_counts_toward_validation: overrideCounts,
    excluded: episode === 46 && !overrideCounts,
  }
  const shadowRanking = (rankings.q1Shadow ?? rankings.q1 ?? []).map((row) => String(
    typeof row === 'string' ? row : row.stock_id,
  ))
  const issuanceContract = {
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
  const issuanceContractHash = createHash('sha256')
    .update(canonicalJson(issuanceContract)).digest('hex')
  const experimentSnapshotHash = createHash('sha256').update(canonicalJson({
    contract_version: SELECTION_EXPERIMENT_CONTRACT_VERSION,
    experiment_id: SELECTION_EXPERIMENT_ID,
    selection_slot_date: selectionSlotDate,
    market_as_of_date: marketAsOfDate,
    selection_policy_sha256: HASH,
    episode_contract_snapshot_sha256: episodeContract.snapshot_sha256,
    market_calendar_snapshot_sha256: marketCalendar.snapshot_sha256,
    owner_override_exclusion: validationExclusion,
    rosters: { a2_live: normalizedRankings.q1, a1_shadow: shadowRanking },
    issuance_contract: issuanceContract,
  })).digest('hex')
  const scan = {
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
        owner_override_counts_toward_validation: overrideCounts,
      },
    },
    selection_policy_hash: HASH,
    episode_contract: episodeContract,
    market_calendar: marketCalendar,
    owner_override_exclusion: validationExclusion,
    selection_snapshot_sha256: snapshotHash,
    selection_preflight: {
      contract_version: CONTRACT_VERSION,
      gate: 'PENDING',
      selection_slot_date: selectionSlotDate,
      market_as_of_date: marketAsOfDate,
      as_of_date: marketAsOfDate,
      end_date_exclusive: addCalendarDays(marketAsOfDate, 1),
      receipt_path: 'selection-preflight.json',
      source_hashes: {
        selection_policy: HASH,
        selection_snapshot: snapshotHash,
        episode_contract: episodeContract.snapshot_sha256,
        market_calendar: marketCalendar.snapshot_sha256,
        ...(experimentRequired ? {
          experiment_snapshot: experimentSnapshotHash,
          experiment_issuance_contract: issuanceContractHash,
        } : {}),
      },
    },
    provisional_rankings: provisionalRankings,
  }
  if (experimentRequired) {
    scan.selection_experiment = {
      contract_version: SELECTION_EXPERIMENT_CONTRACT_VERSION,
      experiment_id: SELECTION_EXPERIMENT_ID,
      phase: 'PENDING',
      required_for_paired_evaluation: true,
      experiment_snapshot_sha256: experimentSnapshotHash,
      issuance_contract: issuanceContract,
      issuance_contract_sha256: issuanceContractHash,
      roster_rankings: {
        a2_live: normalizedRankings.q1,
        a1_shadow: shadowRanking,
      },
    }
  }
  return scan
}

function a3DailyInstitutional() {
  return A3_TRADING_DAYS.map((date) => ({
    date,
    official_source_row_present: true,
    foreign_lots: 1,
    trust_lots: 1,
  }))
}

function a3EvidenceRow(stockId, excessPctPoints, { candidate = false } = {}) {
  return {
    stock_id: stockId,
    market: '上市',
    benchmark: {
      identity: 'twse_fmtqik',
      name: '加權價指數 FMTQIK',
    },
    industry_code: '37',
    ...(candidate ? { daily_institutional: a3DailyInstitutional() } : {}),
    price: { corporate_actions: [] },
    metrics: {
      display_bucket: candidate ? 'latent' : null,
      raw_return_pct: candidate ? -1 : 4,
      adjusted_return_pct: candidate ? -1 : 4,
      excess_pct_points: excessPctPoints,
      weak_share_ratio: candidate ? 0.2 : 0,
      q_weaker_side_over_adv: candidate ? 0.03 : 0,
      weak_ntd: candidate ? 20_000_000 : 0,
      persistence: candidate ? 0.6 : 0,
    },
    gates: {
      liquidity_at_least_50m: true,
      close_at_least_5: true,
      corporate_action_verified: true,
      quadrant_1_2: {
        trigger: candidate,
        raw_price_stage: candidate ? 'q1' : null,
        price_stage: candidate ? 'q1' : null,
        price_stage_basis: candidate ? 'raw_return_pct' : null,
        price_stage_return_pct: candidate ? -1 : null,
        q1_price_band_pass: candidate,
        weekly_dual_buy: candidate,
        recent2_both_positive: candidate,
      },
    },
    status: { trigger: candidate },
  }
}

function strategyPolicyPins() {
  return {
    governance_freeze: {
      path: 'data/strategy-evaluation/q1-live-strategy-freeze.json',
      version: 'q1-strategy-governance-freeze/v1',
      sha256: STRATEGY_FREEZE_HASH,
    },
    live_policy: {
      path: 'data/biaotai-selection-policy-a3-sector-first-r1-2026-08-23.json',
      version: 'a3-sector-first-r1-2026-08-23',
      sha256: A3_SELECTION_POLICY_HASH,
    },
    shadow_policy: {
      path: 'data/biaotai-selection-policy-a2-r1-2026-08-15.json',
      version: 'a2-provisional-r1-2026-08-15',
      sha256: A2_SELECTION_POLICY_HASH,
    },
  }
}

function a3ScanFixture(
  rankings = { q1: ['9910'] },
  { episode = 48, divergentA2Shadow = false } = {},
) {
  const scan = scanFixture(rankings, {
    episode,
    slotType: 'fri',
    selectionSlotDate: '2026-08-21',
    marketAsOfDate: '2026-08-21',
  })
  scan.metadata.week_start = A3_TRADING_DAYS[0]
  scan.metadata.trading_days = [...A3_TRADING_DAYS]
  const marketCalendarPayload = {
    contract_version: 'dual-market-session-calendar-v1',
    selection_slot_date: '2026-08-21',
    market_as_of_date: '2026-08-21',
    observations: A3_TRADING_DAYS.map((date, index) => ({
      date: date.slice(0, 10),
      status: 'COMPLETE',
      twse_source_sha256: (index + 1).toString(16).repeat(64),
      tpex_source_sha256: (index + 6).toString(16).repeat(64),
    })),
  }
  scan.market_calendar = {
    ...marketCalendarPayload,
    snapshot_sha256: createHash('sha256')
      .update(canonicalJson(marketCalendarPayload))
      .digest('hex'),
  }
  scan.selection_preflight.source_hashes.market_calendar =
    scan.market_calendar.snapshot_sha256
  scan.selection_policy = A3_SELECTION_POLICY
  scan.selection_policy_hash = A3_SELECTION_POLICY_HASH
  scan.owner_override_exclusion = {
    episode: `EP${episode}`,
    owner_override_episode: 'EP48',
    owner_override_counts_toward_validation: false,
    excluded: episode === 48,
  }
  delete scan.selection_experiment
  delete scan.selection_preflight.source_hashes.experiment_snapshot
  delete scan.selection_preflight.source_hashes.experiment_issuance_contract
  const shadowOnlyCandidate = a3EvidenceRow('3701', 1, {
    candidate: divergentA2Shadow,
  })
  if (divergentA2Shadow) {
    shadowOnlyCandidate.daily_institutional[0].foreign_lots = -1
    shadowOnlyCandidate.daily_institutional[0].trust_lots = -1
  }
  scan.evidence = [
    a3EvidenceRow('9910', -2, { candidate: true }),
    shadowOnlyCandidate,
    a3EvidenceRow('3702', 2),
    a3EvidenceRow('3703', 3),
    ...(divergentA2Shadow ? [a3EvidenceRow('3704', 4)] : []),
  ]
  const rebuilt = rebuildA3Q1SectorConfirmation({
    evidence: scan.evidence,
    selectionPolicy: A3_SELECTION_POLICY,
    taxonomyRaw: SECTOR_TAXONOMY_RAW,
    expectedTradingDays: A3_TRADING_DAYS,
  })
  assert.deepEqual(rebuilt.confirmedCandidateStockIds, ['9910'])
  scan.sector_context = rebuilt.sectorContext
  scan.q1_shadow_policy_version = 'a2-provisional-r1-2026-08-15'
  scan.q1_shadow_ranking = rebuilt.stockFirstCandidateStockIds.map((stock_id) => ({ stock_id }))
  scan.q1_a2_shadow_ranking = rebuilt.stockFirstCandidateStockIds.map((stock_id) => ({ stock_id }))
  scan.q1_a1_shadow_ranking = []
  scan.provisional_rankings.q1 = [...rebuilt.confirmedCandidateStockIds]
  scan.selection_preflight.source_hashes.selection_policy = A3_SELECTION_POLICY_HASH
  const snapshotComponents = {
    selection_slot_date: '2026-08-21',
    market_as_of_date: '2026-08-21',
    selection_policy_sha256: A3_SELECTION_POLICY_HASH,
    provisional_rankings: scan.provisional_rankings,
    taxonomy_sha256: rebuilt.taxonomySha256,
    sector_context_sha256: rebuilt.sectorContext.context_sha256,
  }
  scan.selection_snapshot_components = snapshotComponents
  scan.selection_snapshot_sha256 = createHash('sha256')
    .update(canonicalJson(snapshotComponents))
    .digest('hex')
  scan.selection_preflight.source_hashes.selection_snapshot =
    scan.selection_snapshot_sha256
  scan.selection_preflight.source_hashes.sector_taxonomy = rebuilt.taxonomySha256
  scan.selection_preflight.source_hashes.sector_context =
    rebuilt.sectorContext.context_sha256
  return scan
}

function replayableEvaluator(statuses = {}, queried = [], {
  asOfDate = '2026-08-14',
  endDateExclusive = addCalendarDays(asOfDate, 1),
} = {}) {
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
    asOfDate,
    endDateExclusive,
    sourceHashes,
    requestHashes,
    sourceEvidence,
    fetchImpl: async (url) => {
      const stockId = new URL(url).searchParams.get('data_id')
      if (stockId !== '0050') queried.push(stockId)
      const status = statuses[stockId] ?? 'PASS'
      const payload = status === 'UNKNOWN'
        ? { data: null }
        : {
            data: priceRows(
              stockId,
              status === 'HARD_BLOCK' ? 0.003 : 0.03,
              40,
              asOfDate,
            ),
          }
      return { ok: true, status: 200, text: async () => JSON.stringify(payload) }
    },
  })
  return { evaluator, sourceHashes, requestHashes, sourceEvidence }
}

test('日期必須鎖 selection week，end-exclusive 恰為次日', () => {
  const scan = scanFixture()
  assert.equal(addCalendarDays('2026-08-14', 1), '2026-08-15')
  assert.equal(validateDateContract(scan, '2026-08-14', '2026-08-15'), '2026-08-14')
  assert.throws(
    () => validateDateContract(scan, '2026-08-15', '2026-08-16'),
    /!= metadata\.market_as_of_date/,
  )
  assert.throws(
    () => validateDateContract(scan, '2026-08-14', '2026-08-16'),
    /必須是 2026-08-15/,
  )
})

test('scan contract 要求四格、policy hash 與 preflight 宣告', () => {
  const scan = scanFixture({ q1: [{ stock_id: '2347' }, '6409'] })
  assert.deepEqual(validateScanContract(scan).q1, ['2347', '6409'])
  assert.throws(
    () => validateScanContract({ ...scan, selection_policy_hash: 'bad' }),
    /64 位小寫 SHA-256/,
  )
  assert.throws(
    () => validateScanContract({ ...scan, provisional_rankings: { ...scan.provisional_rankings, q4: null } }),
    /q4 必須是 array/,
  )
  assert.throws(
    () => validateScanContract(scanFixture({ q1: ['2347', '2347'] })),
    /重複代號/,
  )
})

test('first-pass snapshot 不得跨週或跨 ranking 套用', () => {
  const scan = scanFixture({ q1: ['2347', '6409'] })
  const rankingMutation = structuredClone(scan)
  rankingMutation.provisional_rankings.q1.reverse()
  assert.throws(
    () => validateScanContract(rankingMutation),
    /selection_snapshot_sha256 未綁定/,
  )
  const sourceMutation = structuredClone(scan)
  sourceMutation.selection_preflight.source_hashes.selection_snapshot = 'b'.repeat(64)
  assert.throws(
    () => validateScanContract(sourceMutation),
    /selection_snapshot source hash/,
  )
})

test('A3 first-pass 可走 runner；receipt 只以 generic owner exclusion 為權威', async () => {
  const scan = a3ScanFixture({ q1: ['9910'] })
  assert.deepEqual(validateScanContract(scan).q1, ['9910'])
  const scanRaw = JSON.stringify(scan)
  await assert.rejects(
    buildSelectionPreflightReceipt({
      scan,
      scanRaw,
      asOfDate: '2026-08-21',
      endDateExclusive: '2026-08-22',
      evaluateStock: async (stockId) => ({ stock_id: stockId, status: 'PASS' }),
    }),
    /A2 prospective／A3 receipt 必須綁安全 first-pass snapshot basename/,
  )
  const replay = replayableEvaluator({}, [], {
    asOfDate: '2026-08-21',
    endDateExclusive: '2026-08-22',
  })
  const receipt = await buildSelectionPreflightReceipt({
    scan,
    scanRaw,
    asOfDate: '2026-08-21',
    endDateExclusive: '2026-08-22',
    evaluateStock: replay.evaluator,
    sourceHashes: replay.sourceHashes,
    requestHashes: replay.requestHashes,
    sourceEvidence: replay.sourceEvidence,
    firstPassSnapshotPath: 'selection-first-pass.json',
    generatedAt: '2026-08-23T00:00:00.000Z',
  })
  assert.equal(receipt.gate, 'PASS')
  assert.deepEqual(receipt.owner_override_exclusion, scan.owner_override_exclusion)
  assert.equal(Object.hasOwn(receipt, 'ep46_excluded_from_validation'), false)
  assert.equal(verifySelectionPreflightReceipt({
    scan,
    scanRaw,
    receipt,
    strategyPolicyPins: strategyPolicyPins(),
  }), true)

  const legacyLeak = structuredClone(receipt)
  legacyLeak.ep46_excluded_from_validation = true
  assert.throws(
    () => verifySelectionPreflightReceipt({ scan, scanRaw, receipt: legacyLeak }),
    /A3 receipt 不得夾帶 legacy EP46 exclusion projection/,
  )
  const genericMissing = structuredClone(receipt)
  delete genericMissing.owner_override_exclusion
  assert.throws(
    () => verifySelectionPreflightReceipt({ scan, scanRaw, receipt: genericMissing }),
    /owner override exclusion/,
  )
})

test('EP52 起 A3/A2 cohort 必須在同一 first-pass source proof 事前凍結', async () => {
  const scan = a3ScanFixture(
    { q1: ['9910'] },
    { episode: 52, divergentA2Shadow: true },
  )
  const scanRaw = JSON.stringify(scan)
  const queried = []
  const replay = replayableEvaluator({}, queried, {
    asOfDate: '2026-08-21',
    endDateExclusive: '2026-08-22',
  })
  const receipt = await buildSelectionPreflightReceipt({
    scan,
    scanRaw,
    asOfDate: '2026-08-21',
    endDateExclusive: '2026-08-22',
    evaluateStock: replay.evaluator,
    sourceHashes: replay.sourceHashes,
    requestHashes: replay.requestHashes,
    sourceEvidence: replay.sourceEvidence,
    firstPassSnapshotPath: 'selection-first-pass.json',
    strategyPolicyPins: strategyPolicyPins(),
    generatedAt: '2026-08-23T00:00:00.000Z',
  })
  assert.equal(receipt.strategy_cohort.contract_version, STRATEGY_COHORT_CONTRACT_VERSION)
  assert.equal(receipt.strategy_cohort.experiment_id, STRATEGY_COHORT_EXPERIMENT_ID)
  assert.deepEqual(receipt.strategy_cohort.rosters.a3_live.actual_selected_stock_ids, ['9910'])
  assert.deepEqual(receipt.strategy_cohort.rosters.a2_shadow.actual_selected_stock_ids, ['3701', '9910'])
  assert.equal(
    receipt.strategy_cohort.rosters.a3_live.source_proof_sha256,
    receipt.strategy_cohort.rosters.a2_shadow.source_proof_sha256,
  )
  assert.deepEqual(queried, ['9910', '3701'])
  assert.equal(verifySelectionPreflightReceipt({
    scan,
    scanRaw,
    receipt,
    strategyPolicyPins: strategyPolicyPins(),
  }), true)

  const missing = structuredClone(receipt)
  delete missing.strategy_cohort
  assert.throws(
    () => verifySelectionPreflightReceipt({
      scan,
      scanRaw,
      receipt: missing,
      strategyPolicyPins: strategyPolicyPins(),
    }),
    /strategy cohort canonical policy pins/,
  )
  const forgedPins = strategyPolicyPins()
  forgedPins.shadow_policy.sha256 = 'f'.repeat(64)
  const forgedReplay = replayableEvaluator({}, [], {
    asOfDate: '2026-08-21',
    endDateExclusive: '2026-08-22',
  })
  const coherentlyForgedReceipt = await buildSelectionPreflightReceipt({
    scan,
    scanRaw,
    asOfDate: '2026-08-21',
    endDateExclusive: '2026-08-22',
    evaluateStock: forgedReplay.evaluator,
    sourceHashes: forgedReplay.sourceHashes,
    requestHashes: forgedReplay.requestHashes,
    sourceEvidence: forgedReplay.sourceEvidence,
    firstPassSnapshotPath: 'selection-first-pass.json',
    strategyPolicyPins: forgedPins,
    generatedAt: '2026-08-23T00:00:00.000Z',
  })
  assert.throws(
    () => verifySelectionPreflightReceipt({
      scan,
      scanRaw,
      receipt: coherentlyForgedReceipt,
      strategyPolicyPins: strategyPolicyPins(),
    }),
    /strategy cohort canonical policy pins/,
  )
})

test('strategy cohort pairing disposition 分清五種不可配對原因', () => {
  const disposition = ({
    gateA3 = 'PASS',
    gateA2 = 'PASS',
    a3 = ['9910'],
    a2 = ['9910'],
    excluded = false,
  } = {}) => strategyCohortPairingDisposition({
    gateA3,
    gateA2,
    a3SelectedStockIds: a3,
    a2SelectedStockIds: a2,
    ownerOverrideExcluded: excluded,
  })

  assert.deepEqual(disposition(), {
    paired_admissible: true,
    paired_inadmissible_reason: null,
  })
  assert.equal(disposition({ excluded: true }).paired_inadmissible_reason, 'owner_override_excluded')
  assert.equal(disposition({ gateA3: 'FAIL' }).paired_inadmissible_reason, 'a3_prefix_incomplete')
  assert.equal(disposition({ gateA2: 'FAIL' }).paired_inadmissible_reason, 'a2_prefix_incomplete')
  assert.equal(disposition({ a3: [] }).paired_inadmissible_reason, 'a3_no_position')
  assert.equal(disposition({ a2: [] }).paired_inadmissible_reason, 'a2_no_position')
})

test('A2 shadow prefix incomplete 必須記 gate_a2=FAIL，verifier 不接受 receipt 自證 PASS', async () => {
  const scan = a3ScanFixture(
    { q1: ['9910'] },
    { episode: 52, divergentA2Shadow: true },
  )
  const scanRaw = JSON.stringify(scan)
  const replay = replayableEvaluator({ 3701: 'UNKNOWN' }, [], {
    asOfDate: '2026-08-21',
    endDateExclusive: '2026-08-22',
  })
  const receipt = await buildSelectionPreflightReceipt({
    scan,
    scanRaw,
    asOfDate: '2026-08-21',
    endDateExclusive: '2026-08-22',
    evaluateStock: replay.evaluator,
    sourceHashes: replay.sourceHashes,
    requestHashes: replay.requestHashes,
    sourceEvidence: replay.sourceEvidence,
    firstPassSnapshotPath: 'selection-first-pass.json',
    strategyPolicyPins: strategyPolicyPins(),
    generatedAt: '2026-08-23T00:00:00.000Z',
  })

  assert.equal(receipt.strategy_cohort.gate_a3, 'PASS')
  assert.equal(receipt.strategy_cohort.gate_a2, 'FAIL')
  assert.equal(receipt.strategy_cohort.paired_admissible, false)
  assert.equal(receipt.strategy_cohort.paired_inadmissible_reason, 'a2_prefix_incomplete')
  assert.equal(verifySelectionPreflightReceipt({
    scan,
    scanRaw,
    receipt,
    strategyPolicyPins: strategyPolicyPins(),
  }), true)

  const selfAttestedGate = structuredClone(receipt)
  selfAttestedGate.strategy_cohort.gate_a2 = 'PASS'
  assert.throws(
    () => verifySelectionPreflightReceipt({
      scan,
      scanRaw,
      receipt: selfAttestedGate,
      strategyPolicyPins: strategyPolicyPins(),
    }),
    /strategy_cohort 不是由 immutable source\/evaluations 重算所得/,
  )
})

test('A3 status／roster／context 全偽造為 PASS，逐日兩側 0 在外部 evaluator 前 fail-closed', async () => {
  const scan = a3ScanFixture({ q1: ['9910'] })
  const candidate = scan.evidence.find((row) => row.stock_id === '9910')
  candidate.daily_institutional[2].foreign_lots = 0
  candidate.daily_institutional[2].trust_lots = 0
  candidate.status.trigger = true
  candidate.gates.quadrant_1_2.trigger = true
  scan.provisional_rankings.q1 = ['9910']
  const queried = []

  await assert.rejects(
    buildSelectionPreflightReceipt({
      scan,
      scanRaw: JSON.stringify(scan),
      asOfDate: '2026-08-21',
      endDateExclusive: '2026-08-22',
      evaluateStock: async (stockId) => {
        queried.push(stockId)
        return { stock_id: stockId, status: 'PASS' }
      },
      firstPassSnapshotPath: 'selection-first-pass.json',
    }),
    /A3 Q1 primitive audit FAIL：.*sector_context.*A3 provisional Q1/,
  )
  assert.deepEqual(queried, [])
})

test('A3 builder 必須用 immutable source evidence 自驗，不接受 evaluator 假 PASS', async () => {
  const scan = a3ScanFixture({ q1: ['9910'] })
  const scanRaw = JSON.stringify(scan)
  const replay = replayableEvaluator({ 9910: 'HARD_BLOCK' }, [], {
    asOfDate: '2026-08-21',
    endDateExclusive: '2026-08-22',
  })
  const hardBlock = await replay.evaluator('9910')
  const forgedEvaluator = async (stockId) => ({
    ...hardBlock,
    stock_id: stockId,
    status: 'PASS',
  })
  await assert.rejects(
    buildSelectionPreflightReceipt({
      scan,
      scanRaw,
      asOfDate: '2026-08-21',
      endDateExclusive: '2026-08-22',
      evaluateStock: forgedEvaluator,
      sourceHashes: replay.sourceHashes,
      requestHashes: replay.requestHashes,
      sourceEvidence: replay.sourceEvidence,
      firstPassSnapshotPath: 'selection-first-pass.json',
      generatedAt: '2026-08-23T00:00:00.000Z',
    }),
    /receipt\.evaluations 不是由 immutable source\/evaluations 重算所得/,
  )
})

test('A3 taxonomy/context snapshot 任一 binding 漂移即 fail-closed', () => {
  const sourceDrift = a3ScanFixture({ q1: ['9910'] })
  sourceDrift.selection_preflight.source_hashes.sector_context = '9'.repeat(64)
  assert.throws(
    () => validateScanContract(sourceDrift),
    /source hashes 未綁 taxonomy／sector context/,
  )

  const componentDrift = a3ScanFixture({ q1: ['9910'] })
  componentDrift.selection_snapshot_components.taxonomy_sha256 = '9'.repeat(64)
  assert.throws(
    () => validateScanContract(componentDrift),
    /selection_snapshot_components 未綁/,
  )
})

test('A3 刪 peer 並聯合重簽 derived hashes，仍在外部 evaluator 前被獨立重算擋下', async () => {
  const forged = a3ScanFixture({ q1: ['9910'] })
  forged.evidence = forged.evidence.filter((row) => row.stock_id !== '3701')
  forged.sector_context.context_sha256 = '9'.repeat(64)
  forged.selection_snapshot_components.sector_context_sha256 = '9'.repeat(64)
  forged.selection_snapshot_sha256 = createHash('sha256')
    .update(canonicalJson(forged.selection_snapshot_components))
    .digest('hex')
  forged.selection_preflight.source_hashes.sector_context = '9'.repeat(64)
  forged.selection_preflight.source_hashes.selection_snapshot =
    forged.selection_snapshot_sha256
  const forgedRaw = JSON.stringify(forged)
  const queried = []
  await assert.rejects(
    buildSelectionPreflightReceipt({
      scan: forged,
      scanRaw: forgedRaw,
      asOfDate: '2026-08-21',
      endDateExclusive: '2026-08-22',
      evaluateStock: async (stockId) => {
        queried.push(stockId)
        return { stock_id: stockId, status: 'PASS' }
      },
      firstPassSnapshotPath: 'selection-first-pass.json',
    }),
    /A3 Q1 primitive audit FAIL：.*sector_context/,
  )
  assert.deepEqual(queried, [])
})

test('兩個 PASS 後停止，不讀 tail', async () => {
  const queried = []
  const result = await resolveSelectedPrefix(['2347', '6409', '9910'], async (stockId) => {
    queried.push(stockId)
    return { stock_id: stockId, status: 'PASS' }
  })
  assert.deepEqual(queried, ['2347', '6409'])
  assert.deepEqual(result.resolved_prefix, [
    { stock_id: '2347', status: 'PASS' },
    { stock_id: '6409', status: 'PASS' },
  ])
  assert.deepEqual(result.selected_stock_ids, ['2347', '6409'])
  assert.equal(result.gate, 'PASS')
})

test('HARD_BLOCK 不占席並繼續解析；pool 耗盡可少於兩席', async () => {
  const statuses = { 2892: 'HARD_BLOCK', 2347: 'PASS', 9910: 'HARD_BLOCK' }
  const result = await resolveSelectedPrefix(['2892', '2347', '9910'], async (stockId) => ({
    stock_id: stockId,
    status: statuses[stockId],
  }))
  assert.equal(result.gate, 'PASS')
  assert.deepEqual(result.selected_stock_ids, ['2347'])
  assert.deepEqual(result.resolved_prefix.map((row) => row.status), ['HARD_BLOCK', 'PASS', 'HARD_BLOCK'])
})

test('selection-determining prefix 遇 UNKNOWN 立即 FAIL，不可跳過遞補', async () => {
  const queried = []
  const statuses = { 2347: 'PASS', 6409: 'UNKNOWN', 9910: 'PASS' }
  const result = await resolveSelectedPrefix(['2347', '6409', '9910'], async (stockId) => {
    queried.push(stockId)
    return { stock_id: stockId, status: statuses[stockId] }
  })
  assert.equal(result.gate, 'FAIL')
  assert.equal(result.unknown_stock_id, '6409')
  assert.deepEqual(result.selected_stock_ids, ['2347'])
  assert.deepEqual(queried, ['2347', '6409'])
})

test('receipt 固定四格 capacity=2、hash、排除 EP46 與 prefix 結果', async () => {
  const scan = scanFixture({
    q1: ['2892', '2347', '6409', '9910'],
    q2: ['3017', '3443', '6446'],
    q3: ['8299', '2458', '2731'],
    q4: ['3583', '6515', '2027'],
  })
  const statuses = { 2892: 'HARD_BLOCK' }
  const queried = []
  const receipt = await buildSelectionPreflightReceipt({
    scan,
    scanRaw: JSON.stringify(scan),
    asOfDate: '2026-08-14',
    endDateExclusive: '2026-08-15',
    generatedAt: '2026-08-15T00:00:00.000Z',
    evaluateStock: async (stockId) => {
      queried.push(stockId)
      return { stock_id: stockId, status: statuses[stockId] ?? 'PASS' }
    },
  })
  assert.equal(receipt.contract_version, CONTRACT_VERSION)
  assert.equal(receipt.gate, 'PASS')
  assert.equal(receipt.as_of_date, '2026-08-14')
  assert.equal(receipt.end_date_exclusive, '2026-08-15')
  assert.equal(receipt.ep46_excluded_from_validation, true)
  assert.match(receipt.scan_sha256, /^[0-9a-f]{64}$/)
  assert.equal(receipt.source_hashes.selection_policy, scan.selection_policy_hash)
  assert.equal(receipt.source_hashes.selection_snapshot, scan.selection_snapshot_sha256)
  assert.equal(Object.hasOwn(receipt, 'selection_policy_sha256'), false)
  assert.ok(Object.values(receipt.source_hashes).every((value) => /^[0-9a-f]{64}$/.test(value)))
  assert.ok(Object.values(receipt.request_hashes).every((value) => /^[0-9a-f]{64}$/.test(value)))
  assert.deepEqual(receipt.quadrants.q1.selected_stock_ids, ['2347', '6409'])
  assert.deepEqual(receipt.quadrants.q1.resolved_prefix.map((row) => row.status), ['HARD_BLOCK', 'PASS', 'PASS'])
  assert.equal(receipt.quadrants.q4.capacity, 2)
  assert.ok(!queried.includes('9910'), 'Q1 第三個 PASS 後的 tail 不得查詢')
  assert.ok(!queried.includes('6446'), 'Q2 第二個 PASS 後的 tail 不得查詢')
})

test('validation exclusion 只套用 policy 指定且不計點的 owner override episode', async () => {
  for (const [scan, expected] of [
    [scanFixture({ q1: ['2347'] }), true],
    [scanFixture({ q1: ['2347'] }, { episode: 47, slotType: 'wed' }), false],
    [scanFixture({ q1: ['2347'] }, { overrideCounts: true }), false],
  ]) {
    const receipt = await buildSelectionPreflightReceipt({
      scan,
      scanRaw: JSON.stringify(scan),
      asOfDate: '2026-08-14',
      endDateExclusive: '2026-08-15',
      evaluateStock: async (stockId) => ({ stock_id: stockId, status: 'PASS' }),
    })
    assert.equal(receipt.ep46_excluded_from_validation, expected)
  }
})

test('任一格 prefix UNKNOWN 使整份 receipt FAIL', async () => {
  const scan = scanFixture({ q1: ['2347'], q2: ['3017'], q3: ['8299'], q4: ['3583'] })
  const receipt = await buildSelectionPreflightReceipt({
    scan,
    scanRaw: JSON.stringify(scan),
    asOfDate: '2026-08-14',
    endDateExclusive: '2026-08-15',
    evaluateStock: async (stockId) => ({
      stock_id: stockId,
      status: stockId === '3017' ? 'UNKNOWN' : 'PASS',
    }),
  })
  assert.equal(receipt.gate, 'FAIL')
  assert.deepEqual(receipt.failed_quadrants, ['q2'])
  assert.equal(receipt.quadrants.q2.unknown_stock_id, '3017')
})

test('prospective A2/A1 共用 union preflight，兩邊各自 HARD_BLOCK 後正確遞補', async () => {
  const scan = scanFixture({
    q1: ['1001', '1002', '1003', '1004', '1005'],
    q1Shadow: ['1004', '1005', '1002', '1003', '1001'],
    q2: ['3001', '3002'],
    q3: ['4001', '4002'],
    q4: ['5001', '5002'],
  }, { episode: 48 })
  const before = canonicalJson(scan)
  const policyBytes = canonicalJson(scan.selection_policy)
  const livePolicyFileBytes = readFileSync(LIVE_SELECTION_POLICY_PATH)
  const queried = []
  const replay = replayableEvaluator({ 1001: 'HARD_BLOCK', 1004: 'HARD_BLOCK' }, queried)
  const receipt = await buildSelectionPreflightReceipt({
    scan,
    scanRaw: JSON.stringify(scan),
    asOfDate: '2026-08-14',
    endDateExclusive: '2026-08-15',
    evaluateStock: replay.evaluator,
    sourceHashes: replay.sourceHashes,
    requestHashes: replay.requestHashes,
    sourceEvidence: replay.sourceEvidence,
    firstPassSnapshotPath: 'selection-first-pass.json',
  })
  const experiment = receipt.selection_experiment
  assert.equal(receipt.gate, 'PASS')
  assert.equal(experiment.contract_version, SELECTION_EXPERIMENT_CONTRACT_VERSION)
  assert.equal(experiment.gate_a2, 'PASS')
  assert.equal(experiment.gate_a1, 'PASS')
  assert.equal(experiment.paired_admissible, true)
  assert.deepEqual(
    experiment.rosters.a2_live.actual_selected_stock_ids,
    ['1002', '1003'],
  )
  assert.deepEqual(
    experiment.rosters.a1_shadow.actual_selected_stock_ids,
    ['1005', '1002'],
  )
  assert.deepEqual(
    experiment.union_resolved_stock_ids,
    ['1001', '1002', '1003', '1004', '1005'],
  )
  assert.equal(
    experiment.rosters.a2_live.source_proof_sha256,
    experiment.rosters.a1_shadow.source_proof_sha256,
  )
  assert.ok(queried.includes('1001') && queried.includes('1004'))
  assert.equal(canonicalJson(scan), before, 'preflight 不得改 first-pass/live scan bytes')
  assert.equal(canonicalJson(scan.selection_policy), policyBytes, '不得改 live policy bytes')
  assert.deepEqual(
    readFileSync(LIVE_SELECTION_POLICY_PATH),
    livePolicyFileBytes,
    'runner/preflight 不得寫 canonical live policy file',
  )
})

test('shadow UNKNOWN 不擋 A2 live receipt，但 paired experiment 必為 invalid', async () => {
  const scan = scanFixture({
    q1: ['1001', '1003', '1002'],
    q1Shadow: ['1001', '1002', '1003'],
    q2: ['3001', '3002'],
    q3: ['4001', '4002'],
    q4: ['5001', '5002'],
  }, { episode: 48 })
  const replay = replayableEvaluator({ 1002: 'UNKNOWN' })
  const receipt = await buildSelectionPreflightReceipt({
    scan,
    scanRaw: JSON.stringify(scan),
    asOfDate: '2026-08-14',
    endDateExclusive: '2026-08-15',
    evaluateStock: replay.evaluator,
    sourceHashes: replay.sourceHashes,
    requestHashes: replay.requestHashes,
    sourceEvidence: replay.sourceEvidence,
    firstPassSnapshotPath: 'selection-first-pass.json',
  })
  assert.equal(receipt.gate, 'PASS', 'A1-only UNKNOWN 不得擋 live')
  assert.deepEqual(receipt.failed_quadrants, [])
  assert.equal(receipt.selection_experiment.gate_a2, 'PASS')
  assert.equal(receipt.selection_experiment.gate_a1, 'FAIL')
  assert.equal(receipt.selection_experiment.paired_admissible, false)
  assert.equal(
    receipt.selection_experiment.paired_inadmissible_reason,
    'a1_prefix_incomplete',
  )
  assert.deepEqual(
    receipt.selection_experiment.rosters.a1_shadow.actual_selected_stock_ids,
    ['1001'],
  )
})

test('prospective experiment snapshot 拒絕 shadow rank drift、跨週 replay 與漏 freeze', () => {
  const scan = scanFixture({
    q1: ['1001', '1002'],
    q1Shadow: ['1002', '1001'],
  }, { episode: 48 })
  const rankDrift = structuredClone(scan)
  rankDrift.selection_experiment.roster_rankings.a1_shadow.reverse()
  assert.throws(() => validateScanContract(rankDrift), /snapshot 未綁定/)

  const weekReplay = structuredClone(scan)
  weekReplay.metadata.selection_week_end = '2026-08-21'
  weekReplay.metadata.selection_slot_date = '2026-08-21'
  weekReplay.metadata.market_as_of_date = '2026-08-21'
  weekReplay.selection_preflight.selection_slot_date = '2026-08-21'
  weekReplay.selection_preflight.market_as_of_date = '2026-08-21'
  weekReplay.selection_preflight.as_of_date = '2026-08-21'
  weekReplay.selection_preflight.end_date_exclusive = '2026-08-22'
  assert.throws(() => validateScanContract(weekReplay), /selection_snapshot_sha256 未綁定/)

  const missedIssuance = structuredClone(scan)
  delete missedIssuance.selection_experiment
  assert.throws(() => validateScanContract(missedIssuance), /不得錯過 A1\/A2 freeze/)
})

test('experiment required 只讀 canonical fri slot，不准 episode parity 代替', () => {
  const oddFriday = scanFixture({ q1: ['1001', '1002'] }, {
    episode: 47,
    slotType: 'fri',
  })
  assert.doesNotThrow(() => validateScanContract(oddFriday))
  delete oddFriday.selection_experiment
  assert.throws(() => validateScanContract(oddFriday), /不得錯過 A1\/A2 freeze/)

  const evenWednesday = scanFixture({ q1: ['1001', '1002'] }, {
    episode: 48,
    slotType: 'wed',
  })
  assert.equal(Object.hasOwn(evenWednesday, 'selection_experiment'), false)
  assert.doesNotThrow(() => validateScanContract(evenWednesday))
})

test('special Friday 必須綁 registry exception.original_slot，不能借另一個 Friday', () => {
  const special = scanFixture({ q1: ['1001', '1002'] }, {
    episode: 48,
    selectionSlotDate: '2026-08-14',
    marketAsOfDate: '2026-08-14',
    airDate: '2026-08-22',
    originalSlot: '2026-08-21(Fri)',
  })
  assert.throws(
    () => validateScanContract(special),
    /必須綁 canonical episode slot 2026-08-21/,
  )

  const matching = scanFixture({ q1: ['1001', '1002'] }, {
    episode: 48,
    selectionSlotDate: '2026-08-21',
    marketAsOfDate: '2026-08-20',
    airDate: '2026-08-22',
    originalSlot: '2026-08-21(Fri)',
  })
  assert.doesNotThrow(() => validateScanContract(matching))
})

test('calendar Friday 休市仍可用最後完整交易日 freeze，兩日期各自入 snapshot', async () => {
  const scan = scanFixture({
    q1: ['1001', '1002'],
    q1Shadow: ['1002', '1001'],
  }, {
    episode: 48,
    selectionSlotDate: '2026-08-14',
    marketAsOfDate: '2026-08-13',
  })
  const replay = replayableEvaluator({}, [], {
    asOfDate: '2026-08-13',
    endDateExclusive: '2026-08-14',
  })
  const scanRaw = JSON.stringify(scan)
  const receipt = await buildSelectionPreflightReceipt({
    scan,
    scanRaw,
    asOfDate: '2026-08-13',
    endDateExclusive: '2026-08-14',
    evaluateStock: replay.evaluator,
    sourceHashes: replay.sourceHashes,
    requestHashes: replay.requestHashes,
    sourceEvidence: replay.sourceEvidence,
    firstPassSnapshotPath: 'selection-first-pass.json',
  })
  assert.equal(receipt.selection_slot_date, '2026-08-14')
  assert.equal(receipt.market_as_of_date, '2026-08-13')
  assert.equal(receipt.selection_experiment.issuance_contract.evaluation_window.start, '2026-08-17')
  assert.equal(verifySelectionPreflightReceipt({ scan, scanRaw, receipt }), true)

  const missingClosureProof = structuredClone(scan)
  missingClosureProof.market_calendar.observations.pop()
  const payload = { ...missingClosureProof.market_calendar }
  delete payload.snapshot_sha256
  missingClosureProof.market_calendar.snapshot_sha256 = createHash('sha256')
    .update(canonicalJson(payload)).digest('hex')
  missingClosureProof.selection_preflight.source_hashes.market_calendar =
    missingClosureProof.market_calendar.snapshot_sha256
  assert.throws(
    () => validateScanContract(missingClosureProof),
    /未逐日證明 2026-08-14 是 CLOSED/,
  )
})

test('CLI first-pass scan symlink 逃出 episode raw root 時 fail-closed', async (t) => {
  const temp = mkdtempSync(join(tmpdir(), 'preflight-path-containment-'))
  t.after(() => rmSync(temp, { recursive: true, force: true }))
  const episodeRoot = join(temp, 'ep48')
  const outsideRoot = join(temp, 'outside')
  mkdirSync(episodeRoot)
  mkdirSync(outsideRoot)
  const outsideScan = join(outsideRoot, 'biaotai-scan.json')
  writeFileSync(outsideScan, `${JSON.stringify(scanFixture({ q1: ['1001'] }, { episode: 48 }))}\n`)
  const scanLink = join(episodeRoot, 'biaotai-scan.json')
  symlinkSync(outsideScan, scanLink)
  await assert.rejects(
    () => runCli([
      '--scan', scanLink,
      '--output', join(episodeRoot, 'selection-preflight.json'),
      '--selection-slot-date', '2026-08-14',
    ]),
    /realpath 逃出 episode canonical raw root/,
  )
})

test('owner override exclusion 即使連同 experiment 自簽仍以 canonical policy 重算', () => {
  const scan = scanFixture({
    q1: ['1001', '1002'],
    q1Shadow: ['1002', '1001'],
  }, { episode: 48 })
  const forged = structuredClone(scan)
  forged.owner_override_exclusion.excluded = true
  forged.selection_experiment.issuance_contract.owner_override_exclusion.excluded = true
  forged.selection_experiment.issuance_contract_sha256 = createHash('sha256')
    .update(canonicalJson(forged.selection_experiment.issuance_contract)).digest('hex')
  const experimentPayload = {
    contract_version: SELECTION_EXPERIMENT_CONTRACT_VERSION,
    experiment_id: SELECTION_EXPERIMENT_ID,
    selection_slot_date: forged.metadata.selection_slot_date,
    market_as_of_date: forged.metadata.market_as_of_date,
    selection_policy_sha256: forged.selection_policy_hash,
    episode_contract_snapshot_sha256: forged.episode_contract.snapshot_sha256,
    market_calendar_snapshot_sha256: forged.market_calendar.snapshot_sha256,
    owner_override_exclusion: forged.owner_override_exclusion,
    rosters: {
      a2_live: forged.selection_experiment.roster_rankings.a2_live,
      a1_shadow: forged.selection_experiment.roster_rankings.a1_shadow,
    },
    issuance_contract: forged.selection_experiment.issuance_contract,
  }
  forged.selection_experiment.experiment_snapshot_sha256 = createHash('sha256')
    .update(canonicalJson(experimentPayload)).digest('hex')
  forged.selection_preflight.source_hashes.experiment_snapshot =
    forged.selection_experiment.experiment_snapshot_sha256
  forged.selection_preflight.source_hashes.experiment_issuance_contract =
    forged.selection_experiment.issuance_contract_sha256
  assert.throws(
    () => validateScanContract(forged),
    /owner_override_exclusion 與 policy\/episode 不一致/,
  )
})

test('immutable raw scan、exact source keyset 與共同偽造 derived receipt 都必須紅', async () => {
  const scan = scanFixture({
    q1: ['1001', '1002', '1003'],
    q1Shadow: ['1001', '1002', '1003'],
  }, { episode: 48 })
  const scanRaw = JSON.stringify(scan)
  const replay = replayableEvaluator({ 1001: 'HARD_BLOCK' })
  const receipt = await buildSelectionPreflightReceipt({
    scan,
    scanRaw,
    asOfDate: '2026-08-14',
    endDateExclusive: '2026-08-15',
    evaluateStock: replay.evaluator,
    sourceHashes: replay.sourceHashes,
    requestHashes: replay.requestHashes,
    sourceEvidence: replay.sourceEvidence,
    firstPassSnapshotPath: 'selection-first-pass.json',
  })
  assert.equal(verifySelectionPreflightReceipt({ scan, scanRaw, receipt }), true)

  assert.throws(
    () => verifySelectionPreflightReceipt({ scan, scanRaw: `${scanRaw}\n`, receipt }),
    /first_pass_scan 未綁定 first-pass raw bytes/,
  )

  const keysetForgery = structuredClone(receipt)
  const externalKey = keysetForgery.source_evidence.external_keys.find(
    (key) => key !== 'finmind_price_0050',
  )
  delete keysetForgery.request_hashes[externalKey]
  assert.throws(
    () => verifySelectionPreflightReceipt({ scan, scanRaw, receipt: keysetForgery }),
    /request_hashes exact keyset\/hash/,
  )

  const jointForgery = structuredClone(receipt)
  jointForgery.evaluations['1001'].status = 'PASS'
  const forgedResolution = {
    capacity: 2,
    gate: 'PASS',
    resolved_prefix: [
      { stock_id: '1001', status: 'PASS' },
      { stock_id: '1002', status: 'PASS' },
    ],
    selected_stock_ids: ['1001', '1002'],
  }
  jointForgery.quadrants.q1 = forgedResolution
  jointForgery.failed_quadrants = []
  jointForgery.gate = 'PASS'
  jointForgery.selection_experiment.gate_a2 = 'PASS'
  jointForgery.selection_experiment.gate_a1 = 'PASS'
  jointForgery.selection_experiment.paired_admissible = true
  jointForgery.selection_experiment.paired_inadmissible_reason = null
  jointForgery.selection_experiment.union_resolved_stock_ids = ['1001', '1002']
  for (const rosterKey of ['a2_live', 'a1_shadow']) {
    jointForgery.selection_experiment.rosters[rosterKey].resolution = forgedResolution
    jointForgery.selection_experiment.rosters[rosterKey].actual_selected_stock_ids =
      ['1001', '1002']
  }
  const forgedProof = createHash('sha256').update(canonicalJson({
    scan_sha256: jointForgery.scan_sha256,
    selection_slot_date: jointForgery.selection_slot_date,
    market_as_of_date: jointForgery.market_as_of_date,
    end_date_exclusive: jointForgery.end_date_exclusive,
    union_resolved_stock_ids:
      jointForgery.selection_experiment.union_resolved_stock_ids,
    source_hashes: jointForgery.source_hashes,
    request_hashes: jointForgery.request_hashes,
    source_evidence: jointForgery.source_evidence,
    evaluations: jointForgery.evaluations,
  })).digest('hex')
  jointForgery.selection_experiment.shared_source_proof_sha256 = forgedProof
  for (const rosterKey of ['a2_live', 'a1_shadow']) {
    jointForgery.selection_experiment.rosters[rosterKey].source_proof_sha256 = forgedProof
  }
  assert.throws(
    () => verifySelectionPreflightReceipt({ scan, scanRaw, receipt: jointForgery }),
    /receipt\.evaluations 不是由 immutable source\/evaluations 重算所得/,
  )
})

test('issuance profile／benchmark／evaluation window 即使重算自簽 hash 仍不得漂移', () => {
  const base = scanFixture({
    q1: ['1001', '1002'],
    q1Shadow: ['1002', '1001'],
  }, { episode: 48 })
  const mutations = [
    (contract) => { contract.q1_profile_snapshot.threshold.hit = 'excess > +99' },
    (contract) => { contract.benchmark = 'current_benchmark_borrowed_after_result' },
    (contract) => { contract.evaluation_window.end = '2026-08-28' },
  ]
  for (const mutate of mutations) {
    const scan = structuredClone(base)
    mutate(scan.selection_experiment.issuance_contract)
    scan.selection_experiment.issuance_contract_sha256 = createHash('sha256')
      .update(canonicalJson(scan.selection_experiment.issuance_contract)).digest('hex')
    scan.selection_experiment.experiment_snapshot_sha256 = createHash('sha256')
      .update(canonicalJson({
        contract_version: SELECTION_EXPERIMENT_CONTRACT_VERSION,
        experiment_id: SELECTION_EXPERIMENT_ID,
        selection_week_end: scan.metadata.selection_week_end,
        selection_policy_sha256: scan.selection_policy_hash,
        rosters: {
          a2_live: scan.selection_experiment.roster_rankings.a2_live,
          a1_shadow: scan.selection_experiment.roster_rankings.a1_shadow,
        },
        issuance_contract: scan.selection_experiment.issuance_contract,
      })).digest('hex')
    scan.selection_preflight.source_hashes.experiment_snapshot =
      scan.selection_experiment.experiment_snapshot_sha256
    scan.selection_preflight.source_hashes.experiment_issuance_contract =
      scan.selection_experiment.issuance_contract_sha256
    assert.throws(
      () => validateScanContract(scan),
      /issuance contract\/profile\/window 不一致/,
    )
  }
})

test('union issuance hash canonicalization 固定 object key sort、array 保序', () => {
  const scan = scanFixture({
    q1: ['1001', '1002'],
    q1Shadow: ['1002', '1001'],
  }, { episode: 48 })
  assert.equal(
    scan.selection_experiment.issuance_contract_sha256,
    '388594e23deaeb6df493b201852430420842772f21b69adf12e0fc50816e3de3',
  )
  assert.equal(
    scan.selection_experiment.experiment_snapshot_sha256,
    '33e157fed77d21c05beeac99d3afc786dcd032df528d09e1adc4609bd63adcac',
  )
})

function priceRows(stockId, dailyReturn, count = 40, lastDate = '2026-08-14') {
  const end = new Date(`${lastDate}T00:00:00Z`)
  const rows = []
  let close = 100
  for (let index = count - 1; index >= 0; index -= 1) {
    const date = new Date(end)
    date.setUTCDate(date.getUTCDate() - index)
    rows.push({
      date: date.toISOString().slice(0, 10),
      close,
      stock_name: stockId,
    })
    close *= 1 + (index % 2 ? dailyReturn : -dailyReturn)
  }
  return rows
}

test('波動低於 20% 才 HARD_BLOCK；低 Beta 高波動只 review', () => {
  const benchmark = priceRows('0050', 0.006)
  const lowVol = evaluatePriceHistory(priceRows('2892', 0.003), benchmark, '2026-08-14', '2892')
  const highVol = evaluatePriceHistory(priceRows('6409', 0.03), benchmark, '2026-08-14', '6409')
  assert.equal(lowVol.status, 'HARD_BLOCK')
  assert.equal(lowVol.reason_code, 'annualized_volatility_below_20pct')
  assert.equal(highVol.status, 'PASS')
  assert.ok(highVol.metrics.annualized_volatility_pct >= 20)
})

test('行情未涵蓋 as-of 或混入未來觀察必為資料錯誤', () => {
  const benchmark = priceRows('0050', 0.006)
  assert.throws(
    () => evaluatePriceHistory(priceRows('2347', 0.02, 40, '2026-08-13'), benchmark, '2026-08-14', '2347'),
    /最後觀察日不是 2026-08-14/,
  )
  const future = priceRows('2347', 0.02)
  future.push({ date: '2026-08-15', close: 101, stock_name: '2347' })
  assert.throws(
    () => evaluatePriceHistory(future, benchmark, '2026-08-14', '2347'),
    /selection as-of 之後資料/,
  )
})

test('FinMind request 明帶 end-exclusive，原始 response 與無 token request 各自留 hash', async () => {
  const sourceHashes = {}
  const requestHashes = {}
  const requested = []
  const payloads = {
    '0050': priceRows('0050', 0.006),
    '2347': priceRows('2347', 0.02),
  }
  const evaluator = createFinMindEvaluator({
    token: 'test-secret-token',
    asOfDate: '2026-08-14',
    endDateExclusive: '2026-08-15',
    sourceHashes,
    requestHashes,
    fetchImpl: async (url) => {
      const parsed = new URL(url)
      requested.push(parsed)
      const stockId = parsed.searchParams.get('data_id')
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ data: payloads[stockId] }),
      }
    },
  })
  const result = await evaluator('2347')
  assert.equal(result.status, 'PASS')
  assert.equal(requested.length, 2)
  for (const request of requested) {
    assert.equal(request.searchParams.get('start_date'), '2025-08-14')
    assert.equal(request.searchParams.get('end_date'), '2026-08-15')
    assert.equal(request.searchParams.get('token'), 'test-secret-token')
  }
  assert.equal(Object.keys(sourceHashes).length, 2)
  assert.equal(Object.keys(requestHashes).length, 2)
  assert.ok(Object.values(sourceHashes).every((value) => /^[0-9a-f]{64}$/.test(value)))
  assert.ok(Object.values(requestHashes).every((value) => /^[0-9a-f]{64}$/.test(value)))
  assert.doesNotMatch(JSON.stringify({ sourceHashes, requestHashes }), /test-secret-token/)
})

test('FinMind 連線或 payload 錯誤不得靜默 PASS，統一回 UNKNOWN', async () => {
  for (const fetchImpl of [
    async () => { throw new Error('offline') },
    async () => ({ ok: true, status: 200, text: async () => '{"data":null}' }),
  ]) {
    const evaluator = createFinMindEvaluator({
      token: 'test-token',
      asOfDate: '2026-08-14',
      endDateExclusive: '2026-08-15',
      sourceHashes: {},
      requestHashes: {},
      fetchImpl,
    })
    const result = await evaluator('2347')
    assert.equal(result.status, 'UNKNOWN')
    assert.notEqual(result.reason_code, 'hard_gate_pass')
  }
})
