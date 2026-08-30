import assert from 'node:assert/strict'
import test from 'node:test'

import {
  StrategyGovernanceError,
  assessFormalPublication,
  computeQ1Kpi,
  deriveEpisodeSourceState,
  validateFreezeConfig,
  validateIssuanceFinalization,
  validatePolicyPins,
  validateQ1KpiProjection,
} from './lib/strategy-governance.mjs'

const LIVE_SHA = 'a'.repeat(64)
const SHADOW_SHA = 'b'.repeat(64)
const REQUIRED_SOURCES = Object.freeze({
  biaotai_scan: 'ep50/biaotai-scan.json',
  selection_first_pass: 'ep50/selection-first-pass.json',
  selection_preflight: 'ep50/selection-preflight.json',
  selection_finalization: 'ep50/selection-finalization.json',
  published_calls: 'ep50/published-calls.json',
  forecast_contracts: 'ep50/forecast-contracts.json',
})

function clone(value) {
  return JSON.parse(JSON.stringify(value))
}

function blockedState() {
  return {
    episode: 'ep50',
    selection_slot_date: '2026-08-28',
    selection_slot_label: '2026-08-28(Fri)',
    status: 'blocked_by_source',
    gate_outcome: 'BLOCKED_BY_SOURCE',
    status_reason: 'issuance_not_finalized',
    required_sources: { ...REQUIRED_SOURCES },
    blocked_by_source: Object.values(REQUIRED_SOURCES),
    publication_eligibility: 'shadow_only',
    formal_scoring_eligible: false,
    paired_strategy_evaluable: false,
    q1_kpi_status: 'not_computable',
  }
}

function freezeFixture() {
  return {
    schema_version: 'q1-strategy-governance-freeze/v1',
    effective_episode: 'ep50',
    effective_slot: '2026-08-28(Fri)',
    minimum_frozen_friday_runs: 4,
    live_policy: {
      path: 'data/live.json',
      version: 'a3-sector-first-r1-2026-08-23',
      sha256: LIVE_SHA,
    },
    shadow_policy: {
      path: 'data/shadow.json',
      version: 'a2-provisional-r1-2026-08-15',
      sha256: SHADOW_SHA,
    },
    promotion: {
      automatic_adoption: false,
      minimum_informative_divergence_cohorts: 8,
      owner_threshold_status: 'ABSENT',
    },
    current_episode_state: blockedState(),
  }
}

function allSources(exists = true) {
  return Object.fromEntries(Object.keys(REQUIRED_SOURCES).map((key) => [key, exists]))
}

function verifiedPublication(overrides = {}) {
  return {
    proof_type: 'url_verified',
    published_at: '2026-08-28T12:00:00+08:00',
    observation_start: '2026-08-31',
    frozen_q1_stock_ids: ['9910', '8422'],
    published_q1_stock_ids: ['8422', '9910'],
    ...overrides,
  }
}

test('freeze contract pins live/shadow policy and blocked EP50 state without mutating input', () => {
  const freeze = freezeFixture()
  const before = clone(freeze)
  assert.equal(validateFreezeConfig(freeze), freeze)
  assert.deepEqual(freeze, before)
  assert.equal(validatePolicyPins(freeze, {
    live_policy: clone(freeze.live_policy),
    shadow_policy: clone(freeze.shadow_policy),
  }), true)
})

test('policy bytes drift and a fake formal blocked state both fail closed', () => {
  const freeze = freezeFixture()
  assert.throws(
    () => validatePolicyPins(freeze, {
      live_policy: { ...freeze.live_policy, sha256: 'c'.repeat(64) },
      shadow_policy: clone(freeze.shadow_policy),
    }),
    (error) => error instanceof StrategyGovernanceError && /frozen bytes 不一致/u.test(error.message),
  )

  const fakeFormal = freezeFixture()
  fakeFormal.current_episode_state.formal_scoring_eligible = true
  assert.throws(
    () => validateFreezeConfig(fakeFormal),
    /blocked_by_source 只能是 shadow_only/u,
  )
})

test('missing formal scan bundle remains blocked_by_source/shadow_only even with a verified URL claim', () => {
  const sourceExists = allSources(true)
  sourceExists.biaotai_scan = false
  const state = deriveEpisodeSourceState({
    episode: 'ep50',
    selectionSlotDate: '2026-08-28',
    requiredSources: REQUIRED_SOURCES,
    sourceExists,
    publication: verifiedPublication(),
  })
  assert.equal(state.status, 'blocked_by_source')
  assert.equal(state.gate_outcome, 'BLOCKED_BY_SOURCE')
  assert.equal(state.status_reason, 'issuance_not_finalized')
  assert.deepEqual(state.blocked_by_source, ['ep50/biaotai-scan.json'])
  assert.equal(state.publication_eligibility, 'shadow_only')
  assert.equal(state.formal_scoring_eligible, false)
  assert.equal(state.q1_kpi_status, 'not_computable')
})

test('missing only publication contracts is blocked_by_source, not a formal issuance', () => {
  const sourceExists = allSources(true)
  sourceExists.published_calls = false
  sourceExists.forecast_contracts = false
  const state = deriveEpisodeSourceState({
    episode: 'ep50',
    selectionSlotDate: '2026-08-28',
    requiredSources: REQUIRED_SOURCES,
    sourceExists,
  })
  assert.equal(state.status, 'blocked_by_source')
  assert.equal(state.gate_outcome, 'BLOCKED_BY_SOURCE')
  assert.equal(state.status_reason, 'publication_contract_missing')
  assert.equal(state.publication_eligibility, 'shadow_only')
})

test('complete sources still stay shadow_only for local_seal/url_claimed, late publication, or roster drift', () => {
  const cases = [
    verifiedPublication({ proof_type: 'local_seal' }),
    verifiedPublication({ proof_type: 'url_claimed' }),
    verifiedPublication({ published_at: '2026-08-31' }),
    verifiedPublication({ published_q1_stock_ids: ['9910'] }),
  ]
  for (const publication of cases) {
    const state = deriveEpisodeSourceState({
      episode: 'ep50',
      selectionSlotDate: '2026-08-28',
      requiredSources: REQUIRED_SOURCES,
      sourceExists: allSources(true),
      publication,
    })
    assert.equal(state.status, 'source_ready')
    assert.equal(state.gate_outcome, 'SHADOW_ONLY')
    assert.equal(state.publication_eligibility, 'shadow_only')
    assert.equal(state.formal_scoring_eligible, false)
    assert.equal(state.q1_kpi_status, 'shadow_only')
  }
})

test('url_verified + prospective time + exact Q1 roster is the only formal publication path', () => {
  const assessment = assessFormalPublication(verifiedPublication())
  assert.deepEqual(assessment, {
    formal: true,
    publication_eligibility: 'formal',
    reasons: [],
  })
  const state = deriveEpisodeSourceState({
    episode: 'ep50',
    selectionSlotDate: '2026-08-28',
    requiredSources: REQUIRED_SOURCES,
    sourceExists: allSources(true),
    publication: verifiedPublication(),
  })
  assert.equal(state.status, 'formal')
  assert.equal(state.gate_outcome, 'FORMAL')
  assert.equal(state.formal_scoring_eligible, true)
  assert.equal(state.q1_kpi_status, 'eligible_when_settled')
})

test('finalization binds scan, first-pass, and preflight current bytes', () => {
  const sourceSha256 = {
    biaotai_scan: '1'.repeat(64),
    selection_first_pass: '2'.repeat(64),
    selection_preflight: '3'.repeat(64),
  }
  const finalization = {
    contract_version: 'selected-prefix-finalization-v1',
    episode: 'ep50',
    selection_slot_date: '2026-08-28',
    scan_sha256: sourceSha256.biaotai_scan,
    first_pass_sha256: sourceSha256.selection_first_pass,
    receipt_sha256: sourceSha256.selection_preflight,
  }
  assert.equal(validateIssuanceFinalization({
    episode: 'ep50',
    selectionSlotDate: '2026-08-28',
    finalization,
    sourceSha256,
  }), true)

  for (const field of ['scan_sha256', 'first_pass_sha256', 'receipt_sha256']) {
    assert.throws(
      () => validateIssuanceFinalization({
        episode: 'ep50',
        selectionSlotDate: '2026-08-28',
        finalization: { ...finalization, [field]: '4'.repeat(64) },
        sourceSha256,
      }),
      /current .* bytes 不一致/u,
      field,
    )
  }
})

function kpiFixture() {
  return {
    publishedCalls: {
      calls: [
        { call_id: 'Q1-HIT', code: '1111', name: '甲', quadrant: 1, scored: true },
        { call_id: 'Q1-TIE', code: '2222', name: '乙', quadrant: 1, scored: true },
        { call_id: 'Q1-MISS', code: '3333', name: '丙', quadrant: 1, scored: true },
        { call_id: 'Q1-UNSCORED', code: '4444', name: '丁', quadrant: 1, scored: false },
        { call_id: 'Q2-HIT', code: '5555', name: '戊', quadrant: 2, scored: true },
        { call_id: 'Q3-HIT', code: '6666', name: '己', quadrant: 3, scored: true },
        { call_id: 'Q4-HIT', code: '7777', name: '庚', quadrant: 4, scored: true },
      ],
    },
    verdicts: {
      results: [
        { call_id: 'Q1-HIT', code: '1111', name: '甲', quadrant: 1, baseline_verdict: '中', verdict: '失準', excess_pp: 6 },
        { call_id: 'Q1-TIE', code: '2222', name: '乙', quadrant: 1, baseline_verdict: '平手', verdict: '大中', excess_pp: 0 },
        { call_id: 'Q1-MISS', code: '3333', name: '丙', quadrant: 1, baseline_verdict: '失準', verdict: '中', excess_pp: -3 },
        { call_id: 'Q1-UNSCORED', quadrant: 1, baseline_verdict: '大中', verdict: '大中', excess_pp: 99 },
        { call_id: 'Q2-HIT', quadrant: 2, baseline_verdict: '大中', verdict: '大中', excess_pp: 20 },
        { call_id: 'Q3-HIT', quadrant: 3, baseline_verdict: '大中', verdict: '大中', excess_pp: 20 },
        { call_id: 'Q4-HIT', quadrant: 4, baseline_verdict: '大中', verdict: '大中', excess_pp: 20 },
      ],
    },
  }
}

test('Q1 KPI uses baseline_verdict, includes tie in main denominator, and excludes Q2-Q4', () => {
  const fixture = kpiFixture()
  const before = clone(fixture)
  const projection = computeQ1Kpi(fixture)
  assert.equal(projection.denominator_policy, 'all_issued_q1_including_ties')
  assert.equal(projection.verdict_field, 'baseline_verdict')
  assert.deepEqual(projection.excluded_quadrants, [2, 3, 4])
  assert.equal(projection.issued_q1_count, 3)
  assert.equal(projection.hit_count, 1)
  assert.equal(projection.tie_count, 1)
  assert.equal(projection.miss_count, 1)
  assert.equal(projection.positive_success_rate_all_issued_pct, 33.333333)
  assert.equal(projection.legacy_ex_tie_hit_rate_pct, 50)
  assert.equal(projection.mean_excess_pp, 1)
  assert.equal(projection.median_excess_pp, 0)
  assert.equal(projection.ignored_non_q1_result_count, 3)
  assert.equal(projection.ignored_unissued_q1_result_count, 1)
  assert.deepEqual(fixture, before)
})

test('a claimed 50% main Q1 rate that drops the tie is rejected', () => {
  const fixture = kpiFixture()
  const fake = computeQ1Kpi(fixture)
  fake.positive_success_rate_all_issued_pct = 50
  assert.throws(
    () => validateQ1KpiProjection({ ...fixture, projection: fake }),
    /deterministic recompute 不一致/u,
  )
})

test('empty formal Q1 roster is legal and does not borrow hits from Q2-Q4', () => {
  const projection = computeQ1Kpi({
    publishedCalls: { calls: [{ call_id: 'Q2', quadrant: 2, scored: true }] },
    verdicts: { results: [{ call_id: 'Q2', quadrant: 2, baseline_verdict: '大中', excess_pp: 30 }] },
  })
  assert.equal(projection.issued_q1_count, 0)
  assert.equal(projection.positive_success_rate_all_issued_pct, null)
  assert.equal(projection.legacy_ex_tie_hit_rate_pct, null)
  assert.equal(projection.mean_excess_pp, null)
  assert.equal(projection.ignored_non_q1_result_count, 1)
})

test('research_mainline_ambush Q1 不得進入舊 scanner Q1 KPI', () => {
  const projection = computeQ1Kpi({
    publishedCalls: {
      calls: [
        { call_id: 'LEGACY-Q1', code: '1111', name: '舊策略', quadrant: 1, scored: true },
        {
          call_id: 'RESEARCH-Q1',
          code: '6223',
          name: '旺矽',
          quadrant: 1,
          scored: true,
          source_status_code: 'research_mainline_ambush',
        },
      ],
    },
    verdicts: {
      results: [
        {
          call_id: 'LEGACY-Q1',
          code: '1111',
          name: '舊策略',
          quadrant: 1,
          baseline_verdict: '中',
          excess_pp: 4,
        },
        {
          call_id: 'RESEARCH-Q1',
          code: '6223',
          name: '旺矽',
          quadrant: 1,
          baseline_verdict: '大中',
          // 研究主線按 Monday open → Friday close 結算，不應被舊 KPI 要求 excess_pp。
          excess_pp: null,
        },
      ],
    },
  })
  assert.equal(projection.issued_q1_count, 1)
  assert.equal(projection.hit_count, 1)
  assert.equal(projection.tie_count, 0)
  assert.equal(projection.miss_count, 0)
  assert.equal(projection.positive_success_rate_all_issued_pct, 100)
  assert.equal(projection.mean_excess_pp, 4)
  assert.equal(projection.median_excess_pp, 4)
})

test('Q1 join fails closed on missing result, missing baseline, or duplicate Q1 result', () => {
  const base = {
    publishedCalls: { calls: [{ call_id: 'Q1', code: '1111', name: '甲', quadrant: 1, scored: true }] },
    verdicts: { results: [{ call_id: 'Q1', code: '1111', name: '甲', quadrant: 1, baseline_verdict: '中', excess_pp: 1 }] },
  }
  assert.throws(
    () => computeQ1Kpi({ ...base, verdicts: { results: [] } }),
    /缺 verdict result/u,
  )
  assert.throws(
    () => computeQ1Kpi({
      ...base,
      verdicts: { results: [{ call_id: 'Q1', code: '1111', name: '甲', quadrant: 1, verdict: '中', excess_pp: 1 }] },
    }),
    /缺 baseline_verdict/u,
  )
  assert.throws(
    () => computeQ1Kpi({
      ...base,
      verdicts: { results: [base.verdicts.results[0], clone(base.verdicts.results[0])] },
    }),
    /call_id 重複/u,
  )
  assert.throws(
    () => computeQ1Kpi({
      ...base,
      verdicts: { results: [{ ...base.verdicts.results[0], code: '9999' }] },
    }),
    /verdict code 與 published call 不一致/u,
  )
})
