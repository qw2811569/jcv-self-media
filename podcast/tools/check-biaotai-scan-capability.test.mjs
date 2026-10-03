#!/usr/bin/env node

import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

import {
  buildSelectionPreflightReceipt,
  canonicalSha256,
  createFinMindEvaluator,
  EXPERIMENT_BENCHMARK,
  Q1_ISSUANCE_PROFILE,
  SELECTION_EXPERIMENT_CONTRACT_VERSION,
  SELECTION_EXPERIMENT_ID,
} from './preflight-new-call.mjs'
import {
  rebuildA3Q1SectorConfirmation,
} from './lib/q1-sector-confirmation.mjs'

const checker = path.join(import.meta.dirname, 'check-biaotai-scan-capability.mjs')
const canonicalPolicy = path.join(
  import.meta.dirname,
  '..',
  'data',
  'biaotai-policy-q34-r6-2026-08-09.json',
)
const policy = JSON.parse(fs.readFileSync(canonicalPolicy, 'utf8'))
const canonicalSelectionPolicy = path.join(
  import.meta.dirname,
  '..',
  'data',
  'biaotai-selection-policy-a2-r1-2026-08-15.json',
)
const selectionPolicy = JSON.parse(fs.readFileSync(canonicalSelectionPolicy, 'utf8'))
const sha256File = (file) => crypto
  .createHash('sha256')
  .update(fs.readFileSync(file))
  .digest('hex')
const canonicalA3SelectionPolicy = path.join(
  import.meta.dirname,
  '..',
  'data',
  'biaotai-selection-policy-a3-sector-first-r1-2026-08-23.json',
)
const a3SelectionPolicy = JSON.parse(fs.readFileSync(canonicalA3SelectionPolicy, 'utf8'))
const a3SelectionPolicyHash = sha256File(canonicalA3SelectionPolicy)
const canonicalSectorTaxonomy = path.join(
  import.meta.dirname,
  '..',
  'data',
  'sector-taxonomy.json',
)
const sectorTaxonomyRaw = fs.readFileSync(canonicalSectorTaxonomy)
const A3_TRADING_DAYS = Object.freeze([
  '2026-08-17(Mon)',
  '2026-08-18(Tue)',
  '2026-08-19(Wed)',
  '2026-08-20(Thu)',
  '2026-08-21(Fri)',
])
const A3_SELECTION_SLOT_DATE = '2026-08-21'
const A3_MARKET_AS_OF_DATE = '2026-08-21'
const A3_EPISODE = 'ep48'
const policyHash = sha256File(canonicalPolicy)
const selectionPolicyHash = sha256File(canonicalSelectionPolicy)
const canonicalEpisodeRegistry = path.join(
  import.meta.dirname,
  '..',
  'episode-registry.json',
)
const canonicalEpisodeTypes = path.join(import.meta.dirname, 'episode-types.json')
const canonicalJson = (value) => {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map(
      (key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`,
    ).join(',')}}`
  }
  return JSON.stringify(value)
}
const ep44PublishedCalls = path.join(import.meta.dirname, '..', 'ep44', 'published-calls.json')
const ep44SourceScan = path.join(import.meta.dirname, '..', 'ep44', 'biaotai-scan.json')
const canonicalEp46Scan = path.join(
  import.meta.dirname,
  '..',
  'ep46',
  'biaotai-scan.json',
)

test('EP54 cohort replay 從 canonical policy bytes 取 pins，缺件與竄改不可借 receipt 過關', (t) => {
  const podcast = path.resolve(import.meta.dirname, '..')
  const source = path.join(podcast, 'ep54')
  if (!fs.existsSync(path.join(source, 'selection-first-pass.json'))) {
    t.skip('EP54 production replay fixture unavailable')
    return
  }
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ep54-capability-pins-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const ep = path.join(root, 'ep54')
  fs.mkdirSync(ep)
  for (const name of ['biaotai-scan.json', 'selection-first-pass.json']) {
    fs.copyFileSync(path.join(source, name), path.join(ep, name))
  }
  const freezeRel = 'data/strategy-evaluation/q1-live-strategy-freeze.json'
  const freeze = JSON.parse(fs.readFileSync(path.join(podcast, freezeRel), 'utf8'))
  for (const rel of [freezeRel, freeze.live_policy.path, freeze.shadow_policy.path]) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true })
    fs.copyFileSync(path.join(podcast, rel), path.join(root, rel))
  }
  const check = () => spawnSync(process.execPath, [checker, 'ep54', '--scan', path.join(ep, 'biaotai-scan.json')], { encoding: 'utf8' })
  const good = check()
  assert.equal(good.status, 0, good.stderr)
  const live = path.join(root, freeze.live_policy.path)
  fs.appendFileSync(live, '\n')
  const drift = check()
  assert.equal(drift.status, 1)
  assert.match(drift.stderr, /live_policy bytes\/version 與 governance freeze 不一致/)
  fs.unlinkSync(live)
  const missing = check()
  assert.equal(missing.status, 1)
  assert.match(missing.stderr, /live_policy 無法讀取/)
})

function refreshLegacyReceiptContract(payload) {
  if (payload.metadata?.episode !== 46) return
  const receipt = payload.selection_preflight
  const resolvedIds = []
  const failedQuadrants = []
  for (const quadrant of ['q1', 'q2', 'q3', 'q4']) {
    const lane = receipt.quadrants[quadrant]
    const unknown = lane.resolved_prefix.find((row) => row.status === 'UNKNOWN')
    lane.gate = unknown ? 'FAIL' : 'PASS'
    if (unknown) lane.unknown_stock_id = String(unknown.stock_id)
    else delete lane.unknown_stock_id
    if (lane.gate === 'FAIL') failedQuadrants.push(quadrant)
    resolvedIds.push(...lane.resolved_prefix.map((row) => String(row.stock_id)))
  }
  receipt.generated_at = '2026-08-14T23:10:37.567Z'
  receipt.lookback_start_date = '2025-08-14'
  receipt.scan_sha256 = 'f'.repeat(64)
  receipt.evaluations = Object.fromEntries(resolvedIds.map((stockId) => {
    const row = Object.values(receipt.quadrants)
      .flatMap((lane) => lane.resolved_prefix)
      .find((prefixRow) => String(prefixRow.stock_id) === stockId)
    return [stockId, { stock_id: stockId, status: row.status }]
  }))
  const externalKeys = [...new Set(['0050', ...resolvedIds])]
    .map((stockId) => `finmind:TaiwanStockPrice:${stockId}`)
  receipt.source_hashes = Object.fromEntries([
    ...externalKeys.map((key) => [key, 'a'.repeat(64)]),
    ['first_pass_scan', receipt.scan_sha256],
    ['selection_policy', selectionPolicyHash],
    ['selection_snapshot', payload.selection_snapshot_sha256],
  ])
  receipt.request_hashes = Object.fromEntries([
    ...externalKeys.map((key) => [key, 'b'.repeat(64)]),
    ['runner', 'c'.repeat(64)],
  ])
  receipt.failed_quadrants = failedQuadrants
  receipt.gate = failedQuadrants.length ? 'FAIL' : 'PASS'
  receipt.ep46_excluded_from_validation = true
  for (const key of [
    'selection_slot_date',
    'market_as_of_date',
    'receipt_path',
    'owner_override_exclusion',
    'selection_experiment',
    'first_pass_snapshot_path',
    'source_evidence',
  ]) delete receipt[key]
}

// scanRaw 預設是 JSON.stringify 的結果；嵌入原始 baseline 文字時要傳實際寫出的 bytes，標記才綁得上。
function legacyFinalizationMarkerFor(payload, scanRaw = `${JSON.stringify(payload)}\n`) {
  const receiptRaw = `${JSON.stringify(payload.selection_preflight, null, 2)}\n`
  return {
    contract_version: 'selected-prefix-finalization-v1',
    episode: 'ep46',
    week_start: String(payload.metadata?.week_start ?? '').slice(0, 10),
    selection_week_end: String(
      payload.metadata?.selection_slot_date
        ?? payload.metadata?.selection_week_end
        ?? '',
    ).slice(0, 10),
    price_start: String(payload.metadata?.price_start ?? '').slice(0, 10),
    scan_sha256: crypto.createHash('sha256').update(scanRaw).digest('hex'),
    receipt_sha256: crypto.createHash('sha256').update(receiptRaw).digest('hex'),
    completed_at: '2026-08-14T23:10:39.735Z',
  }
}

function fixture(overrides = {}) {
  const provisionalRankings = { q1: [], q2: ['3443'], q3: [], q4: [] }
  const selectionSnapshotHash = crypto
    .createHash('sha256')
    .update(canonicalJson({
      selection_week_end: '2026-08-14',
      selection_policy_sha256: selectionPolicyHash,
      provisional_rankings: provisionalRankings,
    }))
    .digest('hex')
  const payload = {
    schema_version: 1,
    policy,
    selection_policy: selectionPolicy,
    selection_policy_hash: selectionPolicyHash,
    selection_snapshot_sha256: selectionSnapshotHash,
    quadrant_semantics: { q3: selectionPolicy.q3_semantics },
    q2_entry_policy: {
      policy_version: 'q2-entry-r1-2026-08-14',
      entry_class_source: 'latest_prior_published_episode_public_q2_seats',
      new: {
        rule_id: 'q2_new_raw_weekly_return_gt_20',
        raw_return_operator: '>',
        raw_return_threshold_pct: 20,
        replaces_foreign_and_trust_each_500_lots: true,
      },
      continuation: {
        rule_id: 'q2_continuation_foreign_and_trust_each_at_least_500_lots',
        foreign_min_lots: 500,
        trust_min_lots: 500,
      },
      shared_gates: [
        'weekly_dual_buy',
        'q_at_least_0_02',
        'recent2_both_positive',
        'common_pass',
        'regime_price_gate',
      ],
      adoption: {
        owner_override_episode: 46,
        prospective_review_starts_after_episode: 46,
        prospective_review_episode_type: 'fri_even_episode',
        owner_override_counts_toward_prospective_review: false,
      },
    },
    q2_entry_baseline: {
      source_episode: 'EP44',
      source_selection_week_end: '2026-08-07',
      source_selection_week_end_label: '2026-08-07(Fri)',
      source_published_calls_path: 'podcast/ep44/published-calls.json',
      source_published_calls_sha256: sha256File(ep44PublishedCalls),
      source_scan_path: 'podcast/ep44/biaotai-scan.json',
      source_scan_sha256: sha256File(ep44SourceScan),
      source_published_at: '2026-08-14 05:31:31',
      public_q2_stock_ids: ['3017', '3081'],
    },
    metadata: {
      episode: 46,
      rule_version: 'v5.1-a2-provisional-r1-2026-08-15',
      week_start: '2026-08-10(Mon)',
      selection_week_end: '2026-08-14',
      price_start: '2026-08-07(Fri)',
      policy_version: policy.policy_version,
      policy_sha256: policyHash,
      selection_policy_version: selectionPolicy.policy_version,
      selection_policy_sha256: selectionPolicyHash,
      q2_entry_policy_version: 'q2-entry-r1-2026-08-14',
      q2_entry_review_eligible: false,
    },
    main_ranking: [],
    q1_a1_shadow_ranking: [],
    expressed_ranking: [{ stock_id: '3443' }],
    flow_out_ranking: [],
    divergence_ranking: [],
    divergence_shadow_ranking: [],
    same_quadrant_cooldown: [],
    provisional_rankings: provisionalRankings,
    selection_preflight: {
      contract_version: 'selected-prefix-preflight-v1',
      gate: 'PASS',
      as_of_date: '2026-08-14',
      end_date_exclusive: '2026-08-15',
      source_hashes: {
        selection_policy: selectionPolicyHash,
        selection_snapshot: selectionSnapshotHash,
      },
      ep46_excluded_from_validation: true,
      quadrants: {
        q1: { capacity: 2, resolved_prefix: [], selected_stock_ids: [] },
        q2: {
          capacity: 2,
          resolved_prefix: [{ stock_id: '3443', status: 'PASS' }],
          selected_stock_ids: ['3443'],
        },
        q3: { capacity: 2, resolved_prefix: [], selected_stock_ids: [] },
        q4: { capacity: 2, resolved_prefix: [], selected_stock_ids: [] },
      },
    },
    q4_disclosure: { requirement: 'required' },
    quadrant_34_candidate_counts: { flow_out: 0, divergence: 0 },
    quadrant_34_public_eligible_counts: { flow_out: 0, divergence: 0 },
    quadrant_34_raw_rankings: { flow_out: [], divergence: [] },
    evidence: [{
      stock_id: '3443',
      metrics: {
        raw_return_pct: 20.242,
        foreign_lots: 210,
        trust_lots: 293,
      },
      gates: {
        quadrant_1_2: {
          trigger: true,
          raw_price_stage: 'q2',
          weekly_dual_buy: true,
          q_at_least_0_02: true,
          recent2_both_positive: true,
          common_pass: true,
          regime_price_gate: true,
          entry_class: 'new',
          q2_new_raw_return_gt_20: true,
          q2_entry_gate: {
            policy_version: 'q2-entry-r1-2026-08-14',
            entry_class: 'new',
            rule_id: 'q2_new_raw_weekly_return_gt_20',
            passed: true,
          },
          q2_entry_gate_pass: true,
          q2_continuation_lots_gate_pass: false,
          authoritative_price_stage_gate_pass: true,
        },
      },
      status: { trigger: true },
    }],
    validation: {
      policy_hash_gate: 'PASS',
      selection_policy_hash_gate: 'PASS',
      selected_prefix_preflight_gate: 'PASS',
      q2_entry_policy_gate: 'PASS',
      q2_entry_baseline_hash_gate: 'PASS',
      issued_common_shares_gate: 'PASS',
    },
    ...overrides,
  }
  refreshLegacyReceiptContract(payload)
  return payload
}

function run(t, payload, episode = 'ep46', {
  episodeRegistry = null,
  firstPassRaw = null,
  firstPassSymlinkEscape = false,
  legacyFinalizationMarker = null,
  legacyFinalizationSymlinkEscape = false,
  selectionPolicyPath = canonicalSelectionPolicy,
  checkerPath = checker,
  policyPath = canonicalPolicy,
  rawQ2Baseline = null,
} = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'biaotai-capability-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const scan = path.join(
    dir,
    episode === 'ep46' ? 'biaotai-scan.json' : 'scan.json',
  )
  // rawQ2Baseline：把 baseline 的原始 JSON 文字原封嵌進 scan（例如保留 8912.0），不經 JSON.stringify 正規化。
  const scanRaw = rawQ2Baseline == null
    ? `${JSON.stringify(payload)}\n`
    : `${JSON.stringify({ ...payload, q2_entry_baseline: '__RAW_Q2_BASELINE__' }).split('"__RAW_Q2_BASELINE__"').join(rawQ2Baseline)}\n`
  fs.writeFileSync(scan, scanRaw)
  if (episode === 'ep46') {
    const receiptRaw = `${JSON.stringify(payload.selection_preflight, null, 2)}\n`
    fs.writeFileSync(path.join(dir, 'selection-preflight.json'), receiptRaw)
    const marker = legacyFinalizationMarker ?? legacyFinalizationMarkerFor(payload, scanRaw)
    const markerRaw = `${JSON.stringify(marker, null, 2)}\n`
    const markerPath = path.join(dir, 'selection-finalization.json')
    if (legacyFinalizationSymlinkEscape) {
      const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'biaotai-marker-outside-'))
      t.after(() => fs.rmSync(outside, { recursive: true, force: true }))
      const outsideMarker = path.join(outside, 'selection-finalization.json')
      fs.writeFileSync(outsideMarker, markerRaw)
      fs.symlinkSync(outsideMarker, markerPath)
    } else {
      fs.writeFileSync(markerPath, markerRaw)
    }
  }
  const extraArgs = []
  if (episodeRegistry) {
    const registryPath = path.join(dir, 'episode-registry.json')
    fs.writeFileSync(registryPath, episodeRegistry.bytes)
    extraArgs.push('--episode-registry', registryPath)
  }
  if (firstPassRaw != null) {
    const snapshotName = payload.selection_preflight?.first_pass_snapshot_path
    assert.match(snapshotName ?? '', /^[^/]+$/)
    const snapshotPath = path.join(dir, snapshotName)
    if (firstPassSymlinkEscape) {
      const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'biaotai-outside-'))
      t.after(() => fs.rmSync(outside, { recursive: true, force: true }))
      const outsideSnapshot = path.join(outside, snapshotName)
      fs.writeFileSync(outsideSnapshot, firstPassRaw)
      fs.symlinkSync(outsideSnapshot, snapshotPath)
    } else {
      fs.writeFileSync(snapshotPath, firstPassRaw)
    }
  }
  const selectionPolicyArgs = selectionPolicyPath == null
    ? []
    : ['--selection-policy', selectionPolicyPath]
  return spawnSync(
    process.execPath,
    [
      checkerPath,
      episode,
      '--scan',
      scan,
      '--policy',
      policyPath,
      ...selectionPolicyArgs,
      ...extraArgs,
    ],
    { encoding: 'utf8' },
  )
}

function refreshSelectionSnapshot(payload) {
  const digest = crypto
    .createHash('sha256')
    .update(canonicalJson({
      ...(payload.metadata.selection_slot_date || payload.metadata.market_as_of_date
        ? {
            selection_slot_date: payload.metadata.selection_slot_date,
            market_as_of_date: payload.metadata.market_as_of_date,
          }
        : { selection_week_end: payload.metadata.selection_week_end }),
      selection_policy_sha256: selectionPolicyHash,
      provisional_rankings: payload.provisional_rankings,
    }))
    .digest('hex')
  payload.selection_snapshot_sha256 = digest
  payload.selection_preflight.source_hashes.selection_snapshot = digest
  refreshLegacyReceiptContract(payload)
}

function q1CanonicalPrecisionFixture() {
  const payload = fixture()
  payload.main_ranking = [{ stock_id: '2347' }]
  payload.q1_a1_shadow_ranking = [{ stock_id: '2347' }]
  payload.expressed_ranking = []
  payload.provisional_rankings = { q1: ['2347'], q2: [], q3: [], q4: [] }
  payload.selection_preflight.quadrants.q1 = {
    capacity: 2,
    resolved_prefix: [{ stock_id: '2347', status: 'PASS' }],
    selected_stock_ids: ['2347'],
  }
  payload.selection_preflight.quadrants.q2 = {
    capacity: 2,
    resolved_prefix: [],
    selected_stock_ids: [],
  }
  payload.evidence = [{
    stock_id: '2347',
    price: { corporate_actions: [] },
    metrics: {
      raw_return_pct: -2.67666,
      adjusted_return_pct: -2.67666,
      foreign_lots: 300,
      trust_lots: 250,
      weak_share_ratio: 0.001,
      q_weaker_side_over_adv: 0.05,
      weak_ntd: 20_000_000,
      persistence: 0.6,
    },
    gates: {
      corporate_action_verified: true,
      quadrant_1_2: {
        trigger: true,
        raw_price_stage: 'q1',
        price_stage: 'q1',
        price_stage_basis: 'raw_return_pct',
        price_stage_return_pct: -2.67666,
        q1_price_band_pass: true,
      },
    },
    status: { trigger: true },
  }]
  refreshSelectionSnapshot(payload)
  return payload
}

function a3PeerRow(stockId, excessPctPoints) {
  return {
    stock_id: stockId,
    market: '上市',
    benchmark: {
      identity: 'twse_fmtqik',
      name: '加權價指數 FMTQIK',
    },
    industry_code: '37',
    price: { corporate_actions: [] },
    metrics: {
      display_bucket: null,
      excess_pct_points: excessPctPoints,
      weak_share_ratio: 0,
      q_weaker_side_over_adv: 0,
      weak_ntd: 0,
      persistence: 0,
    },
    gates: {
      liquidity_at_least_50m: true,
      close_at_least_5: true,
      corporate_action_verified: true,
      quadrant_1_2: {
        weekly_dual_buy: false,
        recent2_both_positive: false,
      },
    },
    status: { trigger: false },
  }
}

function a3DailyInstitutional() {
  return A3_TRADING_DAYS.map((date) => ({
    date,
    official_source_row_present: true,
    foreign_lots: 1,
    trust_lots: 1,
  }))
}

function a3EpisodeContract() {
  const registry = JSON.parse(fs.readFileSync(canonicalEpisodeRegistry, 'utf8'))
  const episodeTypes = JSON.parse(fs.readFileSync(canonicalEpisodeTypes, 'utf8'))
  const contractPayload = {
    contract_version: 'episode-slot-contract-v1',
    episode: A3_EPISODE,
    slot_type: 'fri',
    registry_entry: registry.episodes[A3_EPISODE],
    type_snapshot: episodeTypes.types.fri,
    source_hashes: {
      episode_registry: sha256File(canonicalEpisodeRegistry),
      episode_types: sha256File(canonicalEpisodeTypes),
    },
  }
  return {
    ...contractPayload,
    snapshot_sha256: canonicalSha256(contractPayload),
  }
}

function a3MarketCalendar() {
  const observations = A3_TRADING_DAYS.map((dateLabel) => {
    const date = dateLabel.slice(0, 10)
    return {
      date,
      status: 'COMPLETE',
      twse_source_sha256: crypto.createHash('sha256')
        .update(`a3-fixture-twse:${date}`).digest('hex'),
      tpex_source_sha256: crypto.createHash('sha256')
        .update(`a3-fixture-tpex:${date}`).digest('hex'),
    }
  })
  const payload = {
    contract_version: 'dual-market-session-calendar-v1',
    selection_slot_date: A3_SELECTION_SLOT_DATE,
    market_as_of_date: A3_MARKET_AS_OF_DATE,
    observations,
  }
  return {
    ...payload,
    snapshot_sha256: canonicalSha256(payload),
  }
}

function a3CapabilityFixture() {
  const payload = fixture()
  payload.metadata.episode = 48
  payload.metadata.rule_version = 'v5.2-a3-sector-first-r1-2026-08-23'
  payload.metadata.week_start = A3_TRADING_DAYS[0]
  payload.metadata.selection_week_end = A3_SELECTION_SLOT_DATE
  payload.metadata.selection_slot_date = A3_SELECTION_SLOT_DATE
  payload.metadata.market_as_of_date = A3_MARKET_AS_OF_DATE
  payload.metadata.trading_days = [...A3_TRADING_DAYS]
  payload.metadata.selection_policy_version = a3SelectionPolicy.policy_version
  payload.metadata.selection_policy_sha256 = a3SelectionPolicyHash
  payload.metadata.selection_policy_path = `data/${path.basename(canonicalA3SelectionPolicy)}`
  payload.selection_policy = a3SelectionPolicy
  payload.selection_policy_hash = a3SelectionPolicyHash
  payload.episode_contract = a3EpisodeContract()
  payload.market_calendar = a3MarketCalendar()
  payload.evidence[0].market = '上市'
  payload.evidence[0].benchmark = {
    identity: 'twse_fmtqik',
    name: '加權價指數 FMTQIK',
  }
  payload.evidence[0].industry_code = '24'
  payload.evidence[0].metrics.display_bucket = 'expressed'
  payload.evidence[0].metrics.excess_pct_points = 4
  payload.evidence[0].gates.liquidity_at_least_50m = true
  payload.evidence[0].gates.close_at_least_5 = true
  payload.evidence[0].gates.corporate_action_verified = true
  const q1Candidate = {
    stock_id: '9910',
    market: '上市',
    benchmark: {
      identity: 'twse_fmtqik',
      name: '加權價指數 FMTQIK',
    },
    industry_code: '37',
    daily_institutional: a3DailyInstitutional(),
    price: { corporate_actions: [] },
    metrics: {
      display_bucket: 'latent',
      raw_return_pct: -1,
      adjusted_return_pct: -1,
      excess_pct_points: -2,
      weak_share_ratio: 0.2,
      q_weaker_side_over_adv: 0.03,
      weak_ntd: 20_000_000,
      persistence: 0.6,
    },
    gates: {
      liquidity_at_least_50m: true,
      close_at_least_5: true,
      corporate_action_verified: true,
      quadrant_1_2: {
        trigger: true,
        raw_price_stage: 'q1',
        price_stage: 'q1',
        price_stage_basis: 'raw_return_pct',
        price_stage_return_pct: -1,
        q1_price_band_pass: true,
        weekly_dual_buy: true,
        recent2_both_positive: true,
      },
    },
    status: { trigger: true },
  }
  payload.evidence.push(
    q1Candidate,
    a3PeerRow('3701', 1),
    a3PeerRow('3702', 2),
    a3PeerRow('3703', 3),
  )
  const rebuilt = rebuildA3Q1SectorConfirmation({
    evidence: payload.evidence,
    selectionPolicy: a3SelectionPolicy,
    taxonomyRaw: sectorTaxonomyRaw,
    expectedTradingDays: A3_TRADING_DAYS,
  })
  assert.deepEqual(rebuilt.confirmedCandidateStockIds, ['9910'])
  const a2Shadow = [{ stock_id: '9910' }]
  payload.sector_context = rebuilt.sectorContext
  payload.q1_shadow_policy_version = selectionPolicy.policy_version
  payload.q1_shadow_ranking = a2Shadow
  payload.q1_a1_shadow_ranking = []
  payload.q1_a1_shadow_selected = []
  payload.q1_a2_shadow_ranking = a2Shadow
  payload.main_ranking = [{ stock_id: '9910' }]
  payload.provisional_rankings.q1 = ['9910']
  payload.selection_preflight.quadrants.q1 = {
    capacity: 2,
    resolved_prefix: [{ stock_id: '9910', status: 'PASS' }],
    selected_stock_ids: ['9910'],
  }
  delete payload.selection_preflight.ep46_excluded_from_validation
  payload.selection_preflight.owner_override_exclusion = {
    episode: 'EP48',
    owner_override_episode: 'EP48',
    owner_override_counts_toward_validation: false,
    excluded: true,
  }
  payload.owner_override_exclusion = structuredClone(
    payload.selection_preflight.owner_override_exclusion,
  )
  payload.selection_preflight.selection_slot_date = A3_SELECTION_SLOT_DATE
  payload.selection_preflight.market_as_of_date = A3_MARKET_AS_OF_DATE
  payload.selection_preflight.as_of_date = A3_MARKET_AS_OF_DATE
  payload.selection_preflight.end_date_exclusive = '2026-08-22'
  payload.selection_preflight.source_hashes.selection_policy = a3SelectionPolicyHash
  payload.selection_preflight.source_hashes.episode_contract =
    payload.episode_contract.snapshot_sha256
  payload.selection_preflight.source_hashes.market_calendar =
    payload.market_calendar.snapshot_sha256
  payload.selection_preflight.source_hashes.sector_taxonomy = rebuilt.taxonomySha256
  payload.selection_preflight.source_hashes.sector_context =
    rebuilt.sectorContext.context_sha256
  payload.selection_experiment = null
  const snapshotComponents = {
    selection_slot_date: A3_SELECTION_SLOT_DATE,
    market_as_of_date: A3_MARKET_AS_OF_DATE,
    selection_policy_sha256: a3SelectionPolicyHash,
    provisional_rankings: payload.provisional_rankings,
    taxonomy_sha256: rebuilt.taxonomySha256,
    sector_context_sha256: rebuilt.sectorContext.context_sha256,
  }
  payload.selection_snapshot_components = snapshotComponents
  payload.selection_snapshot_sha256 = crypto.createHash('sha256')
    .update(canonicalJson(snapshotComponents))
    .digest('hex')
  payload.selection_preflight.source_hashes.selection_snapshot =
    payload.selection_snapshot_sha256
  return payload
}

async function materializeA3FirstPass(firstPass) {
  const firstPassRaw = JSON.stringify(firstPass)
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
    asOfDate: A3_MARKET_AS_OF_DATE,
    endDateExclusive: '2026-08-22',
    sourceHashes,
    requestHashes,
    sourceEvidence,
    fetchImpl: async (url) => {
      const stockId = new URL(url).searchParams.get('data_id')
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          data: prospectivePriceRows(
            stockId,
            stockId === '0050' ? 0.006 : 0.03,
            A3_MARKET_AS_OF_DATE,
          ),
        }),
      }
    },
  })
  const receipt = await buildSelectionPreflightReceipt({
    scan: firstPass,
    scanRaw: firstPassRaw,
    asOfDate: A3_MARKET_AS_OF_DATE,
    endDateExclusive: '2026-08-22',
    evaluateStock: evaluator,
    sourceHashes,
    requestHashes,
    sourceEvidence,
    firstPassSnapshotPath: 'selection-first-pass.json',
    generatedAt: '2026-08-23T00:00:00.000Z',
  })
  return { receipt, firstPassRaw }
}

async function a3ImmutableCapabilityFixture() {
  const firstPass = a3CapabilityFixture()
  firstPass.selection_preflight = {
    contract_version: 'selected-prefix-preflight-v1',
    gate: 'PENDING',
    selection_slot_date: A3_SELECTION_SLOT_DATE,
    market_as_of_date: A3_MARKET_AS_OF_DATE,
    as_of_date: A3_MARKET_AS_OF_DATE,
    end_date_exclusive: '2026-08-22',
    receipt_path: 'selection-preflight.json',
    source_hashes: {
      selection_policy: a3SelectionPolicyHash,
      selection_snapshot: firstPass.selection_snapshot_sha256,
      episode_contract: firstPass.episode_contract.snapshot_sha256,
      market_calendar: firstPass.market_calendar.snapshot_sha256,
      sector_taxonomy: firstPass.sector_context.taxonomy.sha256,
      sector_context: firstPass.sector_context.context_sha256,
    },
  }
  firstPass.validation.selected_prefix_preflight_gate = 'PENDING'
  const { receipt, firstPassRaw } = await materializeA3FirstPass(firstPass)
  const payload = structuredClone(firstPass)
  payload.selection_preflight = receipt
  payload.validation.selected_prefix_preflight_gate = 'PASS'
  return { payload, firstPassRaw }
}

function prospectiveEpisodeRegistryFixture() {
  const value = {
    schema_version: 1,
    active_episode: 'ep48',
    episodes: {
      ep48: {
        episode: 48,
        air_date: '2026-08-14',
        weekday: 'fri',
        slot_type: 'fri',
        previous_published_episode: 'ep46',
        status: 'planned',
        exception: null,
      },
    },
  }
  return { value, bytes: `${JSON.stringify(value, null, 2)}\n` }
}

function prospectivePriceRows(stockId, dailyReturn, endDate = '2026-08-14') {
  const rows = []
  let close = 100
  const end = new Date(`${endDate}T00:00:00Z`)
  for (let index = 39; index >= 0; index -= 1) {
    const current = new Date(end)
    current.setUTCDate(current.getUTCDate() - index)
    rows.push({
      date: current.toISOString().slice(0, 10),
      close,
      stock_name: stockId,
    })
    close *= 1 + (index % 2 ? dailyReturn : -dailyReturn)
  }
  return rows
}

async function prospectiveUnionFixture() {
  const payload = q1CanonicalPrecisionFixture()
  payload.metadata.episode = 48
  payload.metadata.q2_entry_review_eligible = true
  payload.metadata.selection_slot_date = '2026-08-14'
  payload.metadata.market_as_of_date = '2026-08-14'
  payload.q1_a1_shadow_selected = [{ stock_id: '2347' }]
  refreshSelectionSnapshot(payload)
  const episodeRegistry = prospectiveEpisodeRegistryFixture()
  const episodeTypes = JSON.parse(fs.readFileSync(canonicalEpisodeTypes, 'utf8'))
  const registryEntry = episodeRegistry.value.episodes.ep48
  const episodeContractPayload = {
    contract_version: 'episode-slot-contract-v1',
    episode: 'ep48',
    slot_type: 'fri',
    registry_entry: registryEntry,
    type_snapshot: episodeTypes.types.fri,
    source_hashes: {
      episode_registry: crypto.createHash('sha256')
        .update(episodeRegistry.bytes).digest('hex'),
      episode_types: sha256File(canonicalEpisodeTypes),
    },
  }
  const episodeContract = {
    ...episodeContractPayload,
    snapshot_sha256: canonicalSha256(episodeContractPayload),
  }
  const marketCalendarPayload = {
    contract_version: 'dual-market-session-calendar-v1',
    selection_slot_date: '2026-08-14',
    market_as_of_date: '2026-08-14',
    observations: [{
      date: '2026-08-14',
      status: 'COMPLETE',
      twse_source_sha256: '1'.repeat(64),
      tpex_source_sha256: '2'.repeat(64),
    }],
  }
  const marketCalendar = {
    ...marketCalendarPayload,
    snapshot_sha256: canonicalSha256(marketCalendarPayload),
  }
  const ownerOverrideExclusion = {
    episode: 'EP48',
    owner_override_episode: 'EP46',
    owner_override_counts_toward_validation: false,
    excluded: false,
  }
  const issuanceContract = {
    selection_slot_date: '2026-08-14',
    market_as_of_date: '2026-08-14',
    episode_contract_snapshot_sha256: episodeContract.snapshot_sha256,
    market_calendar_snapshot_sha256: marketCalendar.snapshot_sha256,
    owner_override_exclusion: ownerOverrideExclusion,
    q1_profile_id: 'quadrants-v2.q1-latent@1',
    q1_profile_snapshot: Q1_ISSUANCE_PROFILE.profile_snapshot,
    benchmark: EXPERIMENT_BENCHMARK,
    evaluation_window: {
      start: '2026-08-17',
      end: '2026-08-21',
      source: 'selection_slot_date_plus_3_to_plus_7_calendar_days',
    },
    reveal_episode: 'EP50',
  }
  const issuanceHash = crypto.createHash('sha256')
    .update(canonicalJson(issuanceContract)).digest('hex')
  const experimentSnapshot = crypto.createHash('sha256')
    .update(canonicalJson({
      contract_version: SELECTION_EXPERIMENT_CONTRACT_VERSION,
      experiment_id: SELECTION_EXPERIMENT_ID,
      selection_slot_date: '2026-08-14',
      market_as_of_date: '2026-08-14',
      selection_policy_sha256: selectionPolicyHash,
      episode_contract_snapshot_sha256: episodeContract.snapshot_sha256,
      market_calendar_snapshot_sha256: marketCalendar.snapshot_sha256,
      owner_override_exclusion: ownerOverrideExclusion,
      rosters: { a2_live: ['2347'], a1_shadow: ['2347'] },
      issuance_contract: issuanceContract,
    })).digest('hex')
  payload.episode_contract = episodeContract
  payload.market_calendar = marketCalendar
  payload.owner_override_exclusion = ownerOverrideExclusion
  payload.selection_preflight = {
    contract_version: 'selected-prefix-preflight-v1',
    gate: 'PENDING',
    selection_slot_date: '2026-08-14',
    market_as_of_date: '2026-08-14',
    as_of_date: '2026-08-14',
    end_date_exclusive: '2026-08-15',
    receipt_path: 'selection-preflight.json',
    source_hashes: {
      selection_policy: selectionPolicyHash,
      selection_snapshot: payload.selection_snapshot_sha256,
      episode_contract: episodeContract.snapshot_sha256,
      market_calendar: marketCalendar.snapshot_sha256,
      experiment_snapshot: experimentSnapshot,
      experiment_issuance_contract: issuanceHash,
    },
  }
  payload.selection_experiment = {
    contract_version: SELECTION_EXPERIMENT_CONTRACT_VERSION,
    experiment_id: SELECTION_EXPERIMENT_ID,
    phase: 'PENDING',
    required_for_paired_evaluation: true,
    experiment_snapshot_sha256: experimentSnapshot,
    issuance_contract: issuanceContract,
    issuance_contract_sha256: issuanceHash,
    roster_rankings: { a2_live: ['2347'], a1_shadow: ['2347'] },
  }
  const firstPassRaw = JSON.stringify(payload)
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
    asOfDate: '2026-08-14',
    endDateExclusive: '2026-08-15',
    sourceHashes,
    requestHashes,
    sourceEvidence,
    fetchImpl: async (url) => {
      const stockId = new URL(url).searchParams.get('data_id')
      const dailyReturn = stockId === '0050' ? 0.006 : 0.03
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          data: prospectivePriceRows(stockId, dailyReturn),
        }),
      }
    },
  })
  const receipt = await buildSelectionPreflightReceipt({
    scan: payload,
    scanRaw: firstPassRaw,
    asOfDate: '2026-08-14',
    endDateExclusive: '2026-08-15',
    evaluateStock: evaluator,
    sourceHashes,
    requestHashes,
    sourceEvidence,
    firstPassSnapshotPath: 'selection-first-pass.json',
  })
  payload.selection_preflight = receipt
  payload.selection_experiment = receipt.selection_experiment
  payload.validation.selection_experiment_gate_a2 = 'PASS'
  payload.validation.selection_experiment_gate_a1 = 'PASS'
  return { payload, firstPassRaw, episodeRegistry }
}

test('v5 四象限 schema 即使 Q3/Q4 本週真空榜也 PASS', (t) => {
  const child = run(t, fixture())
  assert.equal(child.status, 0, child.stderr)
  assert.match(child.stdout, /PASS: EP46 biaotai scan = v5\.1-a2-provisional-r1/)
  assert.match(child.stdout, /③ 0／④ 0/)
})

test('Q1 price_stage 與 evidence metric 共用 rounded6 canonical 值時 PASS', (t) => {
  const child = run(t, q1CanonicalPrecisionFixture())
  assert.equal(child.status, 0, child.stderr)
})

test('Q1 price_stage 偷渡 full precision、metrics 為 rounded6 時 fail-closed', (t) => {
  const payload = q1CanonicalPrecisionFixture()
  payload.evidence[0].gates.quadrant_1_2.price_stage_return_pct = -2.6766595289
  const child = run(t, payload)
  assert.equal(child.status, 1)
  assert.match(child.stderr, /Q1 event-aware abs<=3 price_stage 不一致：2347/)
})

test('A3 capability 由 evidence＋canonical taxonomy 獨立重算；人工換股 fail-closed', async (t) => {
  const validFixture = await a3ImmutableCapabilityFixture()
  const valid = run(t, validFixture.payload, A3_EPISODE, {
    selectionPolicyPath: canonicalA3SelectionPolicy,
    firstPassRaw: validFixture.firstPassRaw,
  })
  assert.equal(valid.status, 0, valid.stderr)

  const swappedFixture = await a3ImmutableCapabilityFixture()
  swappedFixture.payload.provisional_rankings.q1 = ['3701']
  const snapshotComponents = {
    ...swappedFixture.payload.selection_snapshot_components,
    provisional_rankings: swappedFixture.payload.provisional_rankings,
  }
  swappedFixture.payload.selection_snapshot_components = snapshotComponents
  swappedFixture.payload.selection_snapshot_sha256 = crypto.createHash('sha256')
    .update(canonicalJson(snapshotComponents))
    .digest('hex')
  swappedFixture.payload.selection_preflight.source_hashes.selection_snapshot =
    swappedFixture.payload.selection_snapshot_sha256
  const child = run(t, swappedFixture.payload, A3_EPISODE, {
    selectionPolicyPath: canonicalA3SelectionPolicy,
    firstPassRaw: swappedFixture.firstPassRaw,
  })
  assert.equal(child.status, 1)
  assert.match(child.stderr, /A3 provisional Q1 不是 sector-confirmed intersection/)
})

test('正式 invocation 無 --selection-policy 時，A3 依 metadata canonical path PASS', async (t) => {
  const validFixture = await a3ImmutableCapabilityFixture()
  const child = run(t, validFixture.payload, A3_EPISODE, {
    selectionPolicyPath: null,
    firstPassRaw: validFixture.firstPassRaw,
  })
  assert.equal(child.status, 0, child.stderr)
  assert.match(child.stdout, /v5\.2-a3-sector-first-r1-2026-08-23/)
})

test('A2 metadata canonical path 與缺 path 的 legacy default 都不漂移', (t) => {
  const declared = fixture()
  declared.metadata.selection_policy_path =
    `data/${path.basename(canonicalSelectionPolicy)}`
  const declaredChild = run(t, declared, 'ep46', { selectionPolicyPath: null })
  assert.equal(declaredChild.status, 0, declaredChild.stderr)
  assert.match(declaredChild.stdout, /v5\.1-a2-provisional-r1-2026-08-15/)

  const legacyChild = run(t, fixture(), 'ep46', { selectionPolicyPath: null })
  assert.equal(legacyChild.status, 0, legacyChild.stderr)
  assert.match(legacyChild.stdout, /v5\.1-a2-provisional-r1-2026-08-15/)
})

test('metadata selection policy traversal／absolute／unknown 全部 fail-closed', (t) => {
  const traversal = a3CapabilityFixture()
  traversal.metadata.selection_policy_path =
    `data/../data/${path.basename(canonicalA3SelectionPolicy)}`
  const traversalChild = run(t, traversal, A3_EPISODE, { selectionPolicyPath: null })
  assert.equal(traversalChild.status, 1)
  assert.match(traversalChild.stderr, /metadata\.selection_policy_path 不得含 \.\. traversal/)

  const absolute = a3CapabilityFixture()
  absolute.metadata.selection_policy_path = canonicalA3SelectionPolicy
  const absoluteChild = run(t, absolute, A3_EPISODE, { selectionPolicyPath: null })
  assert.equal(absoluteChild.status, 1)
  assert.match(absoluteChild.stderr, /metadata\.selection_policy_path 不得是 absolute path/)

  const unknown = a3CapabilityFixture()
  unknown.metadata.selection_policy_path = 'data/not-allowlisted.json'
  const unknownChild = run(t, unknown, A3_EPISODE, { selectionPolicyPath: null })
  assert.equal(unknownChild.status, 1)
  assert.match(unknownChild.stderr, /basename 不在 A2\/A3 allowlist/)
})

test('顯式 --selection-policy symlink realpath 逃出 podcast/data 時 fail-closed', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'biaotai-policy-escape-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const outside = path.join(dir, 'outside.json')
  const symlink = path.join(dir, path.basename(canonicalA3SelectionPolicy))
  fs.writeFileSync(outside, fs.readFileSync(canonicalA3SelectionPolicy))
  fs.symlinkSync(outside, symlink)

  const child = run(t, a3CapabilityFixture(), A3_EPISODE, {
    selectionPolicyPath: symlink,
  })
  assert.equal(child.status, 1)
  assert.match(child.stderr, /--selection-policy realpath 逃出 canonical podcast\/data/)
})

test('A3 status／roster／context 全偽造為 PASS，逐日兩側 0 仍由 primitive 重算擋下', (t) => {
  const payload = a3CapabilityFixture()
  const candidate = payload.evidence.find((row) => row.stock_id === '9910')
  candidate.daily_institutional[2].foreign_lots = 0
  candidate.daily_institutional[2].trust_lots = 0
  candidate.status.trigger = true
  candidate.gates.quadrant_1_2.trigger = true
  payload.provisional_rankings.q1 = ['9910']

  const child = run(t, payload, A3_EPISODE, {
    selectionPolicyPath: canonicalA3SelectionPolicy,
  })
  assert.equal(child.status, 1)
  assert.match(
    child.stderr,
    /scan\.sector_context 與 evidence＋canonical taxonomy 獨立重算不一致/,
  )
  assert.match(
    child.stderr,
    /A3 provisional Q1 不是 sector-confirmed intersection 的 A2 排序/,
  )
})

test('A3 first-pass PENDING 不得誤報 EP46 legacy owner projection', (t) => {
  const payload = a3CapabilityFixture()
  payload.selection_preflight.gate = 'PENDING'
  payload.validation.selected_prefix_preflight_gate = 'PENDING'
  delete payload.selection_preflight.owner_override_exclusion
  const child = run(t, payload, A3_EPISODE, {
    selectionPolicyPath: canonicalA3SelectionPolicy,
  })
  assert.equal(child.status, 1)
  assert.match(child.stderr, /selected-prefix preflight 缺失或未 PASS/)
  assert.match(child.stderr, /validation\.selected_prefix_preflight_gate 不是 PASS/)
  assert.doesNotMatch(child.stderr, /owner override legacy exclusion projection/)
  assert.doesNotMatch(child.stderr, /owner_override_exclusion 與 canonical/)
})

test('A3 PASS receipt 只接受 generic owner authority，拒絕 legacy EP46 欄', async (t) => {
  const missingFixture = await a3ImmutableCapabilityFixture()
  delete missingFixture.payload.selection_preflight.owner_override_exclusion
  const missingChild = run(t, missingFixture.payload, A3_EPISODE, {
    selectionPolicyPath: canonicalA3SelectionPolicy,
    firstPassRaw: missingFixture.firstPassRaw,
  })
  assert.equal(missingChild.status, 1)
  assert.match(missingChild.stderr, /A3 PASS receipt 缺 canonical owner_override_exclusion/)

  const legacyFixture = await a3ImmutableCapabilityFixture()
  legacyFixture.payload.selection_preflight.ep46_excluded_from_validation = false
  const legacyChild = run(t, legacyFixture.payload, A3_EPISODE, {
    selectionPolicyPath: canonicalA3SelectionPolicy,
    firstPassRaw: legacyFixture.firstPassRaw,
  })
  assert.equal(legacyChild.status, 1)
  assert.match(legacyChild.stderr, /A3 receipt 不得夾帶 legacy EP46 exclusion projection/)
})

test('A3 final scan 刪 peer 並聯合重簽，仍被 immutable first-pass raw hash 擋下', async (t) => {
  const original = await a3ImmutableCapabilityFixture()
  const forgedFirstPass = JSON.parse(original.firstPassRaw)
  forgedFirstPass.evidence = forgedFirstPass.evidence.filter(
    (row) => row.stock_id !== '3703',
  )
  const rebuilt = rebuildA3Q1SectorConfirmation({
    evidence: forgedFirstPass.evidence,
    selectionPolicy: a3SelectionPolicy,
    taxonomyRaw: sectorTaxonomyRaw,
    expectedTradingDays: A3_TRADING_DAYS,
  })
  assert.deepEqual(rebuilt.confirmedCandidateStockIds, [])
  forgedFirstPass.sector_context = rebuilt.sectorContext
  forgedFirstPass.main_ranking = []
  forgedFirstPass.provisional_rankings.q1 = []
  forgedFirstPass.selection_preflight.source_hashes.sector_taxonomy =
    rebuilt.taxonomySha256
  forgedFirstPass.selection_preflight.source_hashes.sector_context =
    rebuilt.sectorContext.context_sha256
  forgedFirstPass.selection_snapshot_components = {
    ...forgedFirstPass.selection_snapshot_components,
    provisional_rankings: forgedFirstPass.provisional_rankings,
    taxonomy_sha256: rebuilt.taxonomySha256,
    sector_context_sha256: rebuilt.sectorContext.context_sha256,
  }
  forgedFirstPass.selection_snapshot_sha256 = crypto.createHash('sha256')
    .update(canonicalJson(forgedFirstPass.selection_snapshot_components))
    .digest('hex')
  forgedFirstPass.selection_preflight.source_hashes.selection_snapshot =
    forgedFirstPass.selection_snapshot_sha256

  const { receipt } = await materializeA3FirstPass(forgedFirstPass)
  const forgedFinal = structuredClone(forgedFirstPass)
  forgedFinal.selection_preflight = receipt
  forgedFinal.validation.selected_prefix_preflight_gate = 'PASS'
  const child = run(t, forgedFinal, A3_EPISODE, {
    selectionPolicyPath: canonicalA3SelectionPolicy,
    firstPassRaw: original.firstPassRaw,
  })
  assert.equal(child.status, 1)
  assert.match(
    child.stderr,
    /A3 immutable source replay FAIL：receipt\.scan_sha256\/first_pass_scan 未綁定 first-pass raw bytes/,
  )
})

test('prospective union issuance freeze 通過；shadow actual roster/hash 漂移 fail-closed', async (t) => {
  const fixtureValid = await prospectiveUnionFixture()
  const valid = run(t, fixtureValid.payload, 'ep48', fixtureValid)
  assert.equal(valid.status, 0, valid.stderr)

  const fixtureDrift = await prospectiveUnionFixture()
  fixtureDrift.payload.q1_a1_shadow_selected = []
  const child = run(t, fixtureDrift.payload, 'ep48', fixtureDrift)
  assert.equal(child.status, 1)
  assert.match(child.stderr, /A1 shadow actual roster 與 frozen receipt 不一致/)
})

test('prospective first-pass symlink 逃出 episode raw root 時 fail-closed', async (t) => {
  const value = await prospectiveUnionFixture()
  const child = run(t, value.payload, 'ep48', {
    ...value,
    firstPassSymlinkEscape: true,
  })
  assert.equal(child.status, 1)
  assert.match(child.stderr, /first-pass snapshot realpath 逃出 episode canonical raw root/)
})

test('EP46 legacy receipt source/request/evaluation/derived fields 必須 exact', (t) => {
  const mutations = [
    {
      mutate(payload) {
        delete payload.selection_preflight.source_hashes[
          'finmind:TaiwanStockPrice:3443'
        ]
      },
      error: /source_hashes keyset/,
    },
    {
      mutate(payload) {
        delete payload.selection_preflight.request_hashes[
          'finmind:TaiwanStockPrice:3443'
        ]
      },
      error: /request_hashes keyset/,
    },
    {
      mutate(payload) {
        payload.selection_preflight.scan_sha256 = '0'.repeat(64)
      },
      error: /scan_sha256 未綁/,
    },
    {
      mutate(payload) {
        payload.selection_preflight.evaluations['3443'].status = 'HARD_BLOCK'
      },
      error: /evaluation↔prefix 不一致/,
    },
    {
      mutate(payload) {
        payload.selection_preflight.quadrants.q2.gate = 'FAIL'
        payload.selection_preflight.failed_quadrants = ['q2']
      },
      error: /derived gate\/unknown\/selected 不一致/,
    },
    {
      mutate(payload) {
        payload.selection_preflight.unfrozen_extra = true
      },
      error: /top-level keyset/,
    },
  ]
  for (const { mutate, error } of mutations) {
    const payload = fixture()
    mutate(payload)
    const child = run(t, payload)
    assert.equal(child.status, 1)
    assert.match(child.stderr, error)
  }
})

test('EP46 joint re-sign embedded receipt/roster 仍被 immutable finalization marker 擋下', (t) => {
  const baseline = JSON.parse(fs.readFileSync(canonicalEp46Scan, 'utf8'))
  const frozenMarker = legacyFinalizationMarkerFor(baseline)

  const evaluationForgery = structuredClone(baseline)
  evaluationForgery.selection_preflight.evaluations['2892'].reason_code =
    'jointly_resigned_reason'
  evaluationForgery.selection_preflight.source_hashes[
    'finmind:TaiwanStockPrice:2892'
  ] = '0'.repeat(64)
  evaluationForgery.selection_preflight.scan_sha256 = '1'.repeat(64)
  evaluationForgery.selection_preflight.source_hashes.first_pass_scan =
    '1'.repeat(64)
  const evaluationChild = run(t, evaluationForgery, 'ep46', {
    legacyFinalizationMarker: frozenMarker,
  })
  assert.equal(evaluationChild.status, 1)
  assert.match(evaluationChild.stderr, /finalization scan_sha256 未綁實際/)
  assert.match(evaluationChild.stderr, /finalization receipt_sha256 未綁實際/)
  assert.doesNotMatch(
    evaluationChild.stderr,
    /evaluation↔prefix|source_hashes keyset|request_hashes keyset/,
  )

  const rosterForgery = structuredClone(baseline)
  const receipt = rosterForgery.selection_preflight
  receipt.evaluations['2892'].status = 'PASS'
  receipt.evaluations['2892'].reason_code = 'hard_gate_pass'
  delete receipt.evaluations['6409']
  receipt.quadrants.q1.resolved_prefix = [
    { stock_id: '2892', status: 'PASS' },
    { stock_id: '2347', status: 'PASS' },
  ]
  receipt.quadrants.q1.selected_stock_ids = ['2892', '2347']
  rosterForgery.main_ranking = [
    { stock_id: '2892' },
    { stock_id: '2347' },
  ]
  delete receipt.source_hashes['finmind:TaiwanStockPrice:6409']
  delete receipt.request_hashes['finmind:TaiwanStockPrice:6409']
  receipt.scan_sha256 = '2'.repeat(64)
  receipt.source_hashes.first_pass_scan = '2'.repeat(64)
  const rosterChild = run(t, rosterForgery, 'ep46', {
    legacyFinalizationMarker: frozenMarker,
  })
  assert.equal(rosterChild.status, 1)
  assert.match(rosterChild.stderr, /finalization scan_sha256 未綁實際/)
  assert.match(rosterChild.stderr, /finalization receipt_sha256 未綁實際/)
  assert.doesNotMatch(
    rosterChild.stderr,
    /evaluation↔prefix|source_hashes keyset|request_hashes keyset|不是 provisional ranked prefix|公開 q1 roster/,
  )
})

test('EP46 finalization marker symlink 逃出 episode raw root 時 fail-closed', (t) => {
  const child = run(t, fixture(), 'ep46', {
    legacyFinalizationSymlinkEscape: true,
  })
  assert.equal(child.status, 1)
  assert.match(child.stderr, /finalization anchor 無法讀取.*realpath 逃出/)
})

test('EP46 finalization marker week dates 必須由 canonical episode slot 推導', (t) => {
  const payload = fixture()
  const marker = legacyFinalizationMarkerFor(payload)
  marker.week_start = '2026-08-11'
  const child = run(t, payload, 'ep46', {
    legacyFinalizationMarker: marker,
  })
  assert.equal(child.status, 1)
  assert.match(child.stderr, /episode\/week dates 未綁 canonical episode slot/)
})

test('舊 Q1/Q2-only scan fail-closed，不得把缺 schema 當本週空榜', (t) => {
  const child = run(t, {
    schema_version: 1,
    metadata: { episode: 46, rule_version: 'v2-2026-08-14' },
    main_ranking: [],
    expressed_ranking: [],
    validation: {},
  })
  assert.equal(child.status, 1)
  assert.match(child.stderr, /不具 v5 四象限 capability/)
  assert.match(child.stderr, /flow_out_ranking/)
  assert.match(child.stderr, /Q3\/Q4 array 可以是空榜/)
})

test('只改版本字串仍不能冒充 v5 capability', (t) => {
  const payload = fixture()
  delete payload.quadrant_34_raw_rankings
  const child = run(t, payload)
  assert.equal(child.status, 1)
  assert.match(child.stderr, /quadrant_34_raw_rankings/)
})

test('new-entry 邊界或 authoritative gate 造假時 fail-closed', (t) => {
  const payload = fixture()
  payload.evidence[0].metrics.raw_return_pct = 20
  const child = run(t, payload)
  assert.equal(child.status, 1)
  assert.match(child.stderr, /new-entry raw>20 typed gate 不一致/)
})

test('Q2 baseline provenance 缺 hash 時 fail-closed', (t) => {
  const payload = fixture()
  delete payload.q2_entry_baseline.source_scan_sha256
  const child = run(t, payload)
  assert.equal(child.status, 1)
  assert.match(child.stderr, /q2_entry_baseline 缺正式/)
})

test('Q2 baseline source 內容與宣告 hash 不同時 fail-closed', (t) => {
  const payload = fixture()
  payload.q2_entry_baseline.source_scan_sha256 = 'c'.repeat(64)
  const child = run(t, payload)
  assert.equal(child.status, 1)
  assert.match(child.stderr, /Q2 baseline source scan source hash 不一致/)
})

// Q2 出處 v2（Codex R8 §4 × Claude R9）：與 scan_biaotai.py 同一契約。checker 從真的 tools
// 目錄跑，proof ref 指向 worktree 已版本化的真檔；這裡只驗出處形狀與雜湊，組成正確性由 Python 端驗。
function proofRef(role, rel) {
  const bytes = fs.readFileSync(path.join(import.meta.dirname, '..', rel))
  return { role, path: `podcast/${rel}`, sha256: crypto.createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length }
}
function v2Baseline(payload, evidence) {
  const base = { ...payload.q2_entry_baseline, publication_provenance_contract: 'q2-publication-provenance/v2' }
  if (evidence === 'published_at') {
    return { ...base, source_publication_evidence: 'published_at', source_owner_confirmation_recorded_at: null, source_publication_proof_refs: [] }
  }
  const refs = evidence === 'owner_confirmed_exact_ledger'
    ? [proofRef('owner_confirmation', 'ep44/published-calls.json')]
    : [proofRef('owner_confirmation', 'ep44/published-calls.json'), proofRef('card_html', 'ep44/biaotai-scan.json'),
      proofRef('card_asset', 'ep46/biaotai-scan.json'), proofRef('card_asset', 'ep46/published-calls.json'),
      proofRef('card_asset', 'episode-registry.json'), proofRef('card_asset', 'tools/biaotai-policy-ledger.jsonl')]
  // 與 scan_biaotai.py canonical_proof_refs 同序：(path, role, sha256, bytes)。
  refs.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : a.role < b.role ? -1 : a.role > b.role ? 1 : 0))
  return { ...base, source_publication_evidence: evidence, source_published_at: null,
    source_owner_confirmation_recorded_at: '2026-08-10T09:00:00+00:00', source_publication_proof_refs: refs }
}

test('Q2 出處 v2：時間戳、本人確認 exact-ledger、reviewed-post 三種合法出處都 PASS', (t) => {
  for (const evidence of ['published_at', 'owner_confirmed_exact_ledger', 'owner_confirmed_reviewed_post']) {
    const payload = fixture()
    payload.q2_entry_baseline = v2Baseline(payload, evidence)
    const child = run(t, payload)
    assert.equal(child.status, 0, `${evidence}\n${child.stderr}`)
  }
})

test('Q2 出處 v2：確認時間冒充發布時間、缺時區、版本不明、組成不對、證據檔被改都 fail-closed', (t) => {
  const cases = {
    確認時間冒充發布時間: [(b) => { b.source_published_at = b.source_owner_confirmation_recorded_at }, /本人確認證據不得填 source_published_at/],
    確認時間缺時區: [(b) => { b.source_owner_confirmation_recorded_at = '2026-08-10T09:00:00' }, /須是帶時區的 ISO datetime/],
    版本不明: [(b) => { b.publication_provenance_contract = 'q2-publication-provenance/v3' }, /出處契約版本不明/],
    組成不對: [(b) => { b.source_publication_proof_refs = b.source_publication_proof_refs.slice(0, 2) }, /proof refs 組成不合法/],
    出處種類不明: [(b) => { b.source_publication_evidence = 'owner_said_so' }, /source_publication_evidence 不合法/],
    證據檔雜湊不符: [(b) => { b.source_publication_proof_refs[0].sha256 = 'c'.repeat(64) }, /Q2 baseline proof (owner_confirmation|card_html|card_asset) source hash 不一致/],
    證據檔大小不符: [(b) => { b.source_publication_proof_refs[0].bytes += 1 }, /bytes 不一致/],
    證據路徑越界: [(b) => { b.source_publication_proof_refs[0].path = 'podcast/../secret.json' }, /proof ref 形狀不合法/],
  }
  for (const [label, [mutate, message]] of Object.entries(cases)) {
    const payload = fixture()
    payload.q2_entry_baseline = v2Baseline(payload, 'owner_confirmed_reviewed_post')
    mutate(payload.q2_entry_baseline)
    const child = run(t, payload)
    assert.equal(child.status, 1, `${label} 應 fail-closed\n${child.stderr}`)
    assert.match(child.stderr, message, label)
  }
})

test('Q2 出處 v2（Codex R10 H6）：同日／未來確認、重複卡圖、refs 反序、多一個欄位都 fail-closed，與 Python 同語義', (t) => {
  const cases = {
    同日確認: [(b) => { b.source_owner_confirmation_recorded_at = '2026-08-14T01:00:00+08:00' }, /嚴格早於本期選擇日/],
    未來確認: [(b) => { b.source_owner_confirmation_recorded_at = '2026-08-15T09:00:00+08:00' }, /嚴格早於本期選擇日/],
    同一張卡圖重複四次: [(b) => {
      const asset = b.source_publication_proof_refs.find((ref) => ref.role === 'card_asset')
      b.source_publication_proof_refs = [...b.source_publication_proof_refs.filter((ref) => ref.role !== 'card_asset'), asset, asset, asset, asset]
        .sort((x, y) => (x.path < y.path ? -1 : x.path > y.path ? 1 : x.role < y.role ? -1 : x.role > y.role ? 1 : 0))
    }, /排序且去重|組成不合法/],
    refs反序: [(b) => { b.source_publication_proof_refs.reverse() }, /排序且去重/],
    多一個欄位: [(b) => { b.source_extra = 'x' }, /欄位集合與 v2 契約不符/],
  }
  for (const [label, [mutate, message]] of Object.entries(cases)) {
    const payload = fixture()
    payload.q2_entry_baseline = v2Baseline(payload, 'owner_confirmed_reviewed_post')
    mutate(payload.q2_entry_baseline)
    const child = run(t, payload)
    assert.equal(child.status, 1, `${label} 應 fail-closed\n${child.stderr}`)
    assert.match(child.stderr, message, label)
  }
})

test('本週沒有 new-entry Q2 row 仍是合法 capability', (t) => {
  const payload = fixture()
  const q12 = payload.evidence[0].gates.quadrant_1_2
  payload.expressed_ranking = [{ stock_id: '3017' }]
  payload.evidence[0].stock_id = '3017'
  payload.provisional_rankings.q2 = ['3017']
  payload.selection_preflight.quadrants.q2.resolved_prefix[0].stock_id = '3017'
  payload.selection_preflight.quadrants.q2.selected_stock_ids = ['3017']
  payload.evidence[0].metrics.raw_return_pct = 16
  payload.evidence[0].metrics.foreign_lots = 900
  payload.evidence[0].metrics.trust_lots = 600
  q12.entry_class = 'continuation'
  q12.q2_new_raw_return_gt_20 = false
  q12.q2_entry_gate = {
    policy_version: 'q2-entry-r1-2026-08-14',
    entry_class: 'continuation',
    rule_id: 'q2_continuation_foreign_and_trust_each_at_least_500_lots',
    passed: true,
  }
  q12.q2_entry_gate_pass = true
  q12.q2_foreign_at_least_500 = true
  q12.q2_trust_at_least_500 = true
  q12.q2_continuation_lots_gate_pass = true
  refreshSelectionSnapshot(payload)
  const child = run(t, payload)
  assert.equal(child.status, 0, child.stderr)
})

test('baseline 外的 3443 偽裝 continuation 時 fail-closed', (t) => {
  const payload = fixture()
  const q12 = payload.evidence[0].gates.quadrant_1_2
  q12.entry_class = 'continuation'
  q12.q2_entry_gate = {
    policy_version: 'q2-entry-r1-2026-08-14',
    entry_class: 'continuation',
    rule_id: 'q2_continuation_foreign_and_trust_each_at_least_500_lots',
    passed: true,
  }
  q12.q2_foreign_at_least_500 = true
  q12.q2_trust_at_least_500 = true
  q12.q2_continuation_lots_gate_pass = true
  const child = run(t, payload)
  assert.equal(child.status, 1)
  assert.match(child.stderr, /entry_class 與 baseline 公開席不一致.*3443/)
})

test('continuation F/T 僅 1/1 卻宣告 gate pass 時 fail-closed', (t) => {
  const payload = fixture()
  const q12 = payload.evidence[0].gates.quadrant_1_2
  payload.expressed_ranking = [{ stock_id: '3017' }]
  payload.evidence[0].stock_id = '3017'
  payload.provisional_rankings.q2 = ['3017']
  payload.selection_preflight.quadrants.q2.resolved_prefix[0].stock_id = '3017'
  payload.selection_preflight.quadrants.q2.selected_stock_ids = ['3017']
  payload.evidence[0].metrics.raw_return_pct = 16
  payload.evidence[0].metrics.foreign_lots = 1
  payload.evidence[0].metrics.trust_lots = 1
  q12.entry_class = 'continuation'
  q12.q2_new_raw_return_gt_20 = false
  q12.q2_entry_gate = {
    policy_version: 'q2-entry-r1-2026-08-14',
    entry_class: 'continuation',
    rule_id: 'q2_continuation_foreign_and_trust_each_at_least_500_lots',
    passed: true,
  }
  q12.q2_entry_gate_pass = true
  q12.q2_foreign_at_least_500 = true
  q12.q2_trust_at_least_500 = true
  q12.q2_continuation_lots_gate_pass = true
  q12.authoritative_price_stage_gate_pass = true
  const child = run(t, payload)
  assert.equal(child.status, 1)
  assert.match(child.stderr, /continuation F\/T>=500 typed gate 不一致.*3017/)
})

test('raw Q2 但除權息後 price_stage UNKNOWN，不得把 entry gate 當成可發布 trigger', (t) => {
  const payload = fixture()
  const q12 = payload.evidence[0].gates.quadrant_1_2
  q12.price_stage = 'UNKNOWN'
  q12.authoritative_price_stage_gate_pass = false
  q12.trigger = false
  payload.evidence[0].status.trigger = false
  payload.expressed_ranking = []
  payload.provisional_rankings.q2 = []
  payload.selection_preflight.quadrants.q2.resolved_prefix = []
  payload.selection_preflight.quadrants.q2.selected_stock_ids = []
  const child = run(t, payload)
  assert.doesNotMatch(child.stderr, /Q2 authoritative entry gate 不一致|Q2 trigger 未保留 shared gates/)
})

test('未觸發 evidence 手塞 expressed_ranking 時 fail-closed', (t) => {
  const payload = fixture()
  const q12 = payload.evidence[0].gates.quadrant_1_2
  q12.q_at_least_0_02 = false
  q12.trigger = false
  payload.evidence[0].status.trigger = false
  const child = run(t, payload)
  assert.equal(child.status, 1)
  assert.match(child.stderr, /expressed_ranking 含未觸發 evidence：3443/)
})

test('Q2 公開超過 2 席時 fail-closed', (t) => {
  const payload = fixture()
  payload.expressed_ranking = [
    { stock_id: '3443' },
    { stock_id: '3443' },
    { stock_id: '3443' },
  ]
  const child = run(t, payload)
  assert.equal(child.status, 1)
  assert.match(child.stderr, /expressed_ranking 超過公開 Q2 2 席/)
})

test('CLI episode 與 scan metadata 不同時 fail-closed', (t) => {
  const child = run(t, fixture(), 'ep99')
  assert.equal(child.status, 1)
  assert.match(child.stderr, /CLI episode EP99 與 scan metadata\.episode=46 不一致/)
})

test('scanner 第一輪 PENDING receipt 不得通過 capability gate', (t) => {
  const payload = fixture()
  payload.selection_preflight.gate = 'PENDING'
  payload.validation.selected_prefix_preflight_gate = 'PENDING'
  const child = run(t, payload)
  assert.equal(child.status, 1)
  assert.match(child.stderr, /PENDING\/FAIL 一律 fail-closed/)
})

test('selected prefix 含 UNKNOWN 時 fail-closed', (t) => {
  const payload = fixture()
  payload.selection_preflight.quadrants.q2.resolved_prefix[0].status = 'UNKNOWN'
  payload.selection_preflight.quadrants.q2.selected_stock_ids = []
  payload.expressed_ranking = []
  const child = run(t, payload)
  assert.equal(child.status, 1)
  assert.match(child.stderr, /prefix 含 UNKNOWN/)
})

test('receipt 不是 provisional exact prefix 時 fail-closed', (t) => {
  const payload = fixture()
  payload.provisional_rankings.q2 = ['9999', '3443']
  const child = run(t, payload)
  assert.equal(child.status, 1)
  assert.match(child.stderr, /不是 provisional ranked prefix/)
})

test('receipt selection policy hash 不一致時 fail-closed', (t) => {
  const payload = fixture()
  payload.selection_preflight.source_hashes.selection_policy = 'a'.repeat(64)
  const child = run(t, payload)
  assert.equal(child.status, 1)
  assert.match(child.stderr, /selection_policy source hash 不一致/)
})

test('Q3 公開語意退回法人賣加價跌時 fail-closed', (t) => {
  const payload = fixture()
  payload.quadrant_semantics.q3 = {
    ...payload.quadrant_semantics.q3,
    public_label: '③ 法人賣＋價跌',
  }
  const child = run(t, payload)
  assert.equal(child.status, 1)
  assert.match(child.stderr, /Q3 canonical machine\/public semantics 不一致/)
})

// Codex R12 H6：對帳表也要過真 CLI，不只匯出的函式。表上每組 baseline 的 bytes 原封不動放進 fixture scan，
// 跑真的 capability CLI；結論必須等於表上宣告的值（Python 側：tests/test_q2_provenance_parity.py 走
// full validate_policy_week_record，讀同一張表）。拒絕的那幾組要求錯誤真的出在 baseline，不是 fixture 其他地方壞了。
// 真 CLI 跑在暫存根目錄：CLI 由自己的位置推 podcast 根，表上 Unicode 檔名那兩組需要的證據檔只放在這裡，
// 不寫進 repo。複製的是 CLI 實際讀到的檔（sparse worktree 只有這幾個也能全過）。
function isolatedCapabilityRoot(t, extraFiles) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'q2-parity-cli-'))
  t.after(() => fs.rmSync(base, { recursive: true, force: true }))
  const root = path.join(base, 'podcast')
  fs.cpSync(import.meta.dirname, path.join(root, 'tools'), { recursive: true, filter: (src) => !/\.test\.mjs$|__pycache__/u.test(src) })
  fs.cpSync(path.join(import.meta.dirname, '..', 'data'), path.join(root, 'data'), { recursive: true })
  for (const rel of ['episode-registry.json', 'ep44/published-calls.json', 'ep44/biaotai-scan.json', 'ep44/biaotai-scan.md',
    'ep44/frozen-calls.json', 'ep46/biaotai-scan.json', 'ep46/published-calls.json']) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true })
    fs.copyFileSync(path.join(import.meta.dirname, '..', rel), path.join(root, rel))
  }
  for (const [rel, text] of Object.entries(extraFiles)) fs.writeFileSync(path.join(base, rel), text)
  return {
    checkerPath: path.join(root, 'tools', 'check-biaotai-scan-capability.mjs'),
    policyPath: path.join(root, 'data', path.basename(canonicalPolicy)),
    selectionPolicyPath: path.join(root, 'data', path.basename(canonicalSelectionPolicy)),
  }
}

test('Q2 出處對帳表：每組 baseline 走真 CLI，結論與表上宣告相同', (t) => {
  const table = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../tests/fixtures/q2-provenance-parity.json'), 'utf8'))
  const isolated = isolatedCapabilityRoot(t, Object.assign({}, ...table.cases.map((row) => row.extra_files ?? {})))
  const verdicts = {}
  for (const row of table.cases) {
    const payload = fixture()
    assert.equal(payload.metadata.selection_slot_date ?? payload.metadata.selection_week_end, table.selection_day, '表的本期選擇日與 fixture 一致')
    payload.q2_entry_baseline = row.baseline_json ? JSON.parse(row.baseline_json) : structuredClone(row.baseline)
    const child = run(t, payload, 'ep46', { ...isolated, rawQ2Baseline: row.baseline_json ?? null })
    verdicts[row.label] = child.status === 0
    if (!row.accept) assert.match(child.stderr, /q2_entry_baseline|Q2 baseline proof/u, `${row.label}\n${child.stderr}`)
  }
  assert.deepEqual(verdicts, Object.fromEntries(table.cases.map((row) => [row.label, row.accept])))
})
