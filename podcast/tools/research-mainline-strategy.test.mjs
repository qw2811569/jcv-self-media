import assert from 'node:assert/strict'
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'

import {
  CANONICAL_RESEARCH_MAINLINE_INDEX,
  CANONICAL_RESEARCH_MAINLINE_POLICY,
  RESEARCH_MAINLINE_INDEX_CONTRACT,
  RESEARCH_MAINLINE_ISSUANCE_CONTRACT,
  RESEARCH_MAINLINE_POLICY_CONTRACT,
  RESEARCH_MAINLINE_REVIEW_CONTRACT,
  RESEARCH_MAINLINE_SIGNOFF_CONTRACT,
  RESEARCH_MAINLINE_SETTLEMENT_CONTRACT,
  RESEARCH_MAINLINE_STRATEGY_ID,
  RESEARCH_MAINLINE_UNIVERSE_CONTRACT,
  ResearchMainlineStrategyError,
  deriveResearchMainlineVerdict,
  enforceResearchMainlineFourWeekReview,
  researchMainlineSha256Bytes,
  validateResearchMainlineIndex,
  validateResearchMainlineCandidateUniverse,
  validateResearchMainlineIssuance,
  validateResearchMainlinePolicy,
  validateResearchMainlineReview,
  validateResearchMainlineSignoff,
  validateResearchMainlineSettlement,
} from './lib/research-mainline-strategy.mjs'
import { assertNoIssuanceTerminalTiming, checkResearchMainlineStrategyState, main as checkMain } from './check-research-mainline-strategy.mjs'

import { RAW_MANIFEST_PATH, deriveResearchMainlineRawManifest } from './lib/research-mainline-raw-manifest.mjs'

function sealRawManifest(podcastDir) {
  writeJson(join(podcastDir, RAW_MANIFEST_PATH), deriveResearchMainlineRawManifest(podcastDir))
}

const H = (seed) => researchMainlineSha256Bytes(seed)

function clone(value) {
  return JSON.parse(JSON.stringify(value))
}

function addDays(value, days) {
  const date = new Date(`${value}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

function weekday(value) {
  return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(`${value}T00:00:00Z`).getUTCDay()]
}

function writeJson(path, value) {
  mkdirSync(dirname(path), { recursive: true })
  const raw = `${JSON.stringify(value, null, 2)}\n`
  writeFileSync(path, raw)
  return H(raw)
}

function artifactRef(path, seed = path) {
  return { path, sha256: H(seed) }
}

function basePolicy() {
  return {
    contract_version: RESEARCH_MAINLINE_POLICY_CONTRACT,
    strategy_id: RESEARCH_MAINLINE_STRATEGY_ID,
    policy_version: 'research-mainline-shadow-v1',
    effective_from: {
      episode: 'ep52',
      selection_date: '2026-09-04',
    },
    cadence: {
      slot_type: 'fri',
      max_stock_calls: 2,
      cash_allowed: true,
      execution_timing: 'MONDAY_OPEN',
      friday_close_entry_allowed: false,
      review_every_weekly_sequences: 4,
    },
    selection_contract: {
      lane: 'research_first',
      nomination_basis: [
        'supply_chain_role',
        'expectation_gap',
        'fundamental_comparison',
        'next_week_catalyst',
        'peer_comparison',
      ],
      chips_role: 'risk_only',
      chips_nomination_authority: false,
      legacy_strategy_nomination_authority: false,
      ambush_momentum_ceiling_pct: 3,
      momentum_may_be_labeled_ambush: false,
    },
    verdict_contract: {
      metric: 'monday_open_to_friday_close_return_pct',
      large_hit_min_inclusive: 20,
      hit_min_exclusive: 10,
      hit_max_exclusive: 20,
      tie_min_inclusive: 5,
      tie_max_inclusive: 10,
      miss_max_exclusive: 5,
    },
    revision: {
      kind: 'BASE',
      parent_policy_ref: null,
      reviewed_range: null,
      retroactive: false,
    },
  }
}

function policyRef(policySha = H('policy')) {
  return {
    path: CANONICAL_RESEARCH_MAINLINE_POLICY,
    version: 'research-mainline-shadow-v1',
    sha256: policySha,
  }
}

function stockCall(overrides = {}) {
  return {
    kind: 'STOCK',
    stock_id: '3189',
    name: '測試甲',
    market: 'TPEx',
    editorial_label: 'AMBUSH',
    prior_week_return_pct: 2.5,
    price_lane: 'QUIET',
    supply_chain_role: '位在需求先轉強、財報尚未完整反映的一層',
    expectation_gap: '市場仍用舊產品週期定價，新需求尚未被一致預期納入',
    nomination_provenance: {
      source: 'RESEARCH_MAINLINE',
      basis: [
        'supply_chain_role',
        'expectation_gap',
        'fundamental_comparison',
        'next_week_catalyst',
        'peer_comparison',
      ],
      chips_nomination_authority: false,
      legacy_strategy_nomination_authority: false,
    },
    fundamental_comparison: {
      period: '2026-H1',
      prior_period: '2025-H1',
      revenue_yoy_pct: 12.5,
      gross_margin_change_pp: -1.2,
      operating_income_yoy_pct: 8.4,
      operating_margin_change_pp: -0.8,
      evidence: '官方當期與去年同期損益，沒有把營收成長直接等同獲利成長',
    },
    next_week_catalyst: '2026-09-09(Wed) 公開營收與客戶新品節點可驗證接單方向',
    peer_comparison: [{
      stock_id: '3037',
      name: '測試乙',
      why_candidate_is_better: '同層比較下，候選股基期較低且催化時間更近',
    }],
    cash_comparison: '高估值與籌碼撤退支持空手，但可驗催化與反轉彈性讓一席試驗比全數現金更有資訊量',
    chip_risk: {
      role: 'risk_only',
      nomination_authority: false,
      verdict: 'WATCH',
      evidence: '籌碼只用來降低追價風險，不作為入選原因',
    },
    checkpoint: '下週營收或量價結構至少一項確認主線',
    invalidation: '催化未出現且同層領先股同步轉弱就撤回',
    ...overrides,
  }
}

function sourceRefs(sourcePath = 'evidence/research.md', sourceSha = H('source'), reviewerShas = {}) {
  const evidence = ['MAINLINE', 'CATALYST', 'PEER', 'MARKET'].map((role) => ({
    role,
    path: sourcePath,
    sha256: sourceSha,
  }))
  return [
    ...evidence,
    {
      role: 'UNIVERSE',
      path: reviewerShas.universePath ?? 'ep52/research-mainline-candidate-universe-2026-09-04.json',
      sha256: reviewerShas.universe ?? H('universe-source'),
    },
    { role: 'CODEX_MEMO', path: 'evidence/research-mainline-codex-2026-09-04.md', sha256: reviewerShas.codex ?? H('codex-source') },
    { role: 'CLAUDE_MEMO', path: 'evidence/research-mainline-claude-2026-09-04.md', sha256: reviewerShas.claude ?? H('claude-source') },
    { role: 'MUTUAL_REVIEW', path: 'evidence/research-mainline-mutual-review-2026-09-04.md', sha256: reviewerShas.mutual ?? H('mutual-source') },
  ]
}

function candidateUniverseFixture({ episode = 'ep52', selectionDate = '2026-09-04' } = {}) {
  const startDate = addDays(selectionDate, 3)
  const endDate = addDays(startDate, 4)
  return {
    contract_version: RESEARCH_MAINLINE_UNIVERSE_CONTRACT,
    strategy_id: RESEARCH_MAINLINE_STRATEGY_ID,
    episode,
    selection_date: selectionDate,
    evidence_as_of: selectionDate,
    discovery_window: {
      start_date: startDate,
      end_date: endDate,
    },
    coverage: {
      channels: ['MOPS_WINDOW', 'SUPPLY_CHAIN_PEERS'],
      markets: ['TWSE', 'TPEx'],
      full_market_exhaustiveness_claimed: false,
      statement: '掃描計分窗 MOPS 場次，再沿候選供應鏈加入同層 peer；不虛稱窮盡全市場。',
    },
    candidates: [
      {
        stock_id: '3189',
        name: '測試甲',
        market: 'TPEx',
        origins: ['MOPS_WINDOW'],
        event_dates: [`${addDays(startDate, 2)}(${weekday(addDays(startDate, 2))})`],
        supply_chain_role: '測試介面',
        disposition: 'DEEP_DIVE',
        reason: '公司窗口落在計分窗內，進入完整五項研究。',
      },
      {
        stock_id: '3037',
        name: '測試乙',
        market: 'TWSE',
        origins: ['SUPPLY_CHAIN_PEER'],
        event_dates: [],
        supply_chain_role: '同層比較',
        disposition: 'PEER_COMPARISON',
        reason: '作為最直覺的同層比較，不由籌碼直接提名。',
      },
    ],
    deep_dive_stock_ids: ['3189'],
  }
}

function issuanceFixture({
  episode = 'ep52',
  sequence = 1,
  selectionDate = '2026-09-04',
  policySha = H('policy'),
  calls = null,
  refs = null,
  cohortKind = 'WEEKLY',
} = {}) {
  const entryDate = cohortKind === 'PILOT' ? '2026-08-31' : addDays(selectionDate, 3)
  const catalystDate = addDays(entryDate, 2)
  const resolvedCalls = calls ?? [stockCall({
    next_week_catalyst: `${catalystDate}(${weekday(catalystDate)}) 公開營收與客戶新品節點可驗證接單方向`,
  })]
  return {
    contract_version: RESEARCH_MAINLINE_ISSUANCE_CONTRACT,
    strategy_id: RESEARCH_MAINLINE_STRATEGY_ID,
    episode,
    cohort_kind: cohortKind,
    sequence,
    status: 'FROZEN',
    selection_date: selectionDate,
    issued_at: `${selectionDate}T20:00:00+08:00`,
    evidence_as_of: selectionDate,
    policy_ref: policyRef(policySha),
    execution: {
      entry_date: entryDate,
      entry_timing: 'MONDAY_OPEN',
      friday_close_entry_allowed: false,
    },
    calls: resolvedCalls,
    source_refs: refs ?? sourceRefs('evidence/research.md', H('source'), {
      universePath: `${episode}/research-mainline-candidate-universe-${selectionDate}.json`,
    }),
  }
}

function settlementFixture(issuance, issuanceRef, {
  returnPct = 12,
  settlementPath = `${issuance.episode}/research-mainline-shadow-settlement.json`,
} = {}) {
  const priceEvidenceRef = artifactRef(`${issuance.episode}/reveal-daily.json`, 'market')
  return {
    path: settlementPath,
    value: {
      contract_version: RESEARCH_MAINLINE_SETTLEMENT_CONTRACT,
      strategy_id: RESEARCH_MAINLINE_STRATEGY_ID,
      episode: issuance.episode,
      cohort_kind: issuance.cohort_kind,
      sequence: issuance.sequence,
      settled_at: `${addDays(issuance.selection_date, 7)}T18:00:00+08:00`,
      issuance_ref: issuanceRef,
      price_evidence_ref: priceEvidenceRef,
      status: 'CLOSED_POSITIONS',
      window: {
        entry_date: issuance.execution.entry_date,
        exit_date: addDays(issuance.selection_date, 7),
        entry_price_basis: 'OPEN',
        exit_price_basis: 'CLOSE',
      },
      results: [{
        stock_id: issuance.calls[0].stock_id,
        entry_price: 100,
        entry_price_source: {
          date: issuance.execution.entry_date,
          field: 'open',
        },
        exit_price: 100 + returnPct,
        exit_price_source: {
          date: addDays(issuance.selection_date, 7),
          field: 'close',
        },
        adjustment: {
          cash_distribution_per_entry_share: 0,
          exit_share_factor: 1,
          evidence: '觀察窗內無除權息或分割；價格可直接比較',
        },
        return_pct: returnPct,
        verdict: deriveResearchMainlineVerdict(returnPct),
      }],
      reason: null,
      source_refs: [{ role: 'MARKET', ...priceEvidenceRef }],
    },
  }
}

function indexFixture(policySha = H('policy'), entries = [], reviews = []) {
  return {
    contract_version: RESEARCH_MAINLINE_INDEX_CONTRACT,
    strategy_id: RESEARCH_MAINLINE_STRATEGY_ID,
    active_policy_ref: policyRef(policySha),
    entries,
    reviews,
  }
}

function indexEntry(issuance, issuanceSha, settlement = null) {
  return {
    episode: issuance.episode,
    cohort_kind: issuance.cohort_kind,
    sequence: issuance.sequence,
    selection_date: issuance.selection_date,
    issuance_ref: {
      path: `${issuance.episode}/research-mainline-shadow-issuance.json`,
      sha256: issuanceSha,
    },
    settlement_ref: settlement
      ? { path: settlement.path, sha256: H(`settlement-${issuance.sequence}`) }
      : null,
  }
}

test('policy is a closed independent research-first contract', () => {
  const policy = basePolicy()
  assert.equal(validateResearchMainlinePolicy(policy), policy)

  const extra = clone(policy)
  extra.selection_contract.pretty_chip_score = true
  assert.throws(() => validateResearchMainlinePolicy(extra), /closed schema/u)

  const leaked = clone(policy)
  leaked.policy_version = 'borrowed-q1-authority'
  assert.throws(
    () => validateResearchMainlinePolicy(leaked),
    (error) => error instanceof ResearchMainlineStrategyError && /禁止引用 q1\/Q4\/A3\/A2 authority/u.test(error.message),
  )

  const leakedQ4 = clone(policy)
  leakedQ4.policy_version = 'borrowed-q4-authority'
  assert.throws(() => validateResearchMainlinePolicy(leakedQ4), /禁止引用 q1\/Q4\/A3\/A2 authority/u)
})

test('issuance allows at most two stocks or one CASH and chips never nominate', () => {
  const policy = basePolicy()
  const valid = issuanceFixture()
  assert.equal(validateResearchMainlineIssuance(valid, { policy }), valid)

  const three = issuanceFixture({
    calls: [stockCall(), stockCall({ stock_id: '8046' }), stockCall({ stock_id: '6274' })],
  })
  assert.throws(() => validateResearchMainlineIssuance(three), /最多只能凍結 2 檔/u)

  const chipNominates = issuanceFixture()
  chipNominates.calls[0].chip_risk.nomination_authority = true
  assert.throws(() => validateResearchMainlineIssuance(chipNominates), /nomination_authority 必須是 false/u)

  const provenanceLetsLegacyNominate = issuanceFixture()
  provenanceLetsLegacyNominate.calls[0].nomination_provenance.legacy_strategy_nomination_authority = true
  assert.throws(
    () => validateResearchMainlineIssuance(provenanceLetsLegacyNominate),
    /legacy_strategy_nomination_authority 必須是 false/u,
  )

  const cash = issuanceFixture({
    calls: [{ kind: 'CASH', reason: '沒有個股同時通過主線與催化檢驗', reentry_checkpoint: '等候新一週公開證據' }],
    refs: [
      { role: 'MAINLINE', path: 'evidence/research.md', sha256: H('source') },
      { role: 'UNIVERSE', path: 'ep52/research-mainline-candidate-universe-2026-09-04.json', sha256: H('universe-source') },
      { role: 'CODEX_MEMO', path: 'evidence/research-mainline-codex-2026-09-04.md', sha256: H('codex-source') },
      { role: 'CLAUDE_MEMO', path: 'evidence/research-mainline-claude-2026-09-04.md', sha256: H('claude-source') },
      { role: 'MUTUAL_REVIEW', path: 'evidence/research-mainline-mutual-review-2026-09-04.md', sha256: H('mutual-source') },
    ],
  })
  assert.equal(validateResearchMainlineIssuance(cash), cash)
  cash.calls.push(stockCall())
  assert.throws(() => validateResearchMainlineIssuance(cash), /CASH 必須單獨一筆/u)

  const missingMutualReview = issuanceFixture({
    refs: sourceRefs().filter((ref) => ref.role !== 'MUTUAL_REVIEW'),
  })
  assert.throws(() => validateResearchMainlineIssuance(missingMutualReview), /缺 MUTUAL_REVIEW/u)

  const missingUniverse = issuanceFixture({
    refs: sourceRefs().filter((ref) => ref.role !== 'UNIVERSE'),
  })
  assert.throws(() => validateResearchMainlineIssuance(missingUniverse), /缺 UNIVERSE/u)

  const wrongUniversePath = issuanceFixture()
  wrongUniversePath.source_refs.find((ref) => ref.role === 'UNIVERSE').path = 'evidence/universe.json'
  assert.throws(() => validateResearchMainlineIssuance(wrongUniversePath), /UNIVERSE path 必須是/u)

  const currentOnlyFundamentals = issuanceFixture()
  delete currentOnlyFundamentals.calls[0].fundamental_comparison
  assert.throws(() => validateResearchMainlineIssuance(currentOnlyFundamentals), /missing=fundamental_comparison/u)

  const missingCashComparison = issuanceFixture()
  delete missingCashComparison.calls[0].cash_comparison
  assert.throws(() => validateResearchMainlineIssuance(missingCashComparison), /missing=cash_comparison/u)

  const sharedReviewerFile = issuanceFixture()
  sharedReviewerFile.source_refs.find((ref) => ref.role === 'CLAUDE_MEMO').path = 'evidence/research-mainline-codex-2026-09-04.md'
  assert.throws(() => validateResearchMainlineIssuance(sharedReviewerFile), /canonical dated filename/u)

  const sharedReviewerBytes = issuanceFixture()
  sharedReviewerBytes.source_refs.find((ref) => ref.role === 'CLAUDE_MEMO').sha256 = H('codex-source')
  assert.throws(() => validateResearchMainlineIssuance(sharedReviewerBytes), /共用同一 SHA/u)

  const q1SourceAuthority = issuanceFixture()
  q1SourceAuthority.source_refs.find((ref) => ref.role === 'MAINLINE').path = 'evidence/q1-ranking.json'
  assert.throws(() => validateResearchMainlineIssuance(q1SourceAuthority), /禁止引用 q1\/Q4\/A3\/A2 authority/u)
})

test('candidate universe makes broad discovery auditable without claiming full-market exhaustiveness', () => {
  const universe = candidateUniverseFixture()
  const issuance = issuanceFixture()
  assert.equal(validateResearchMainlineCandidateUniverse(universe, { issuance }), universe)

  const oneCandidate = clone(universe)
  oneCandidate.candidates = [oneCandidate.candidates[0]]
  assert.throws(() => validateResearchMainlineCandidateUniverse(oneCandidate), /至少要有 2 檔/u)

  const missingChannel = clone(universe)
  missingChannel.coverage.channels = ['MOPS_WINDOW', 'COMPANY_IR']
  assert.throws(() => validateResearchMainlineCandidateUniverse(missingChannel), /SUPPLY_CHAIN_PEERS/u)

  const falseExhaustiveness = clone(universe)
  falseExhaustiveness.coverage.full_market_exhaustiveness_claimed = true
  assert.throws(() => validateResearchMainlineCandidateUniverse(falseExhaustiveness), /不得虛稱已窮盡全市場/u)

  const notDeepDived = clone(universe)
  notDeepDived.deep_dive_stock_ids = ['3037']
  assert.throws(() => validateResearchMainlineCandidateUniverse(notDeepDived), /必須對應 DEEP_DIVE/u)
})

test('fundamentals are exact prior-year comparables and catalysts are dated inside the execution week', () => {
  const q4Comparable = issuanceFixture({
    calls: [stockCall({
      fundamental_comparison: {
        ...stockCall().fundamental_comparison,
        period: '2026-Q4',
        prior_period: '2025-Q4',
      },
    })],
  })
  assert.equal(validateResearchMainlineIssuance(q4Comparable), q4Comparable)

  const mismatchedPeriod = issuanceFixture()
  mismatchedPeriod.calls[0].fundamental_comparison.prior_period = '2025-Q3'
  assert.throws(() => validateResearchMainlineIssuance(mismatchedPeriod), /同期間且相差一年/u)

  const undatedCatalyst = issuanceFixture()
  undatedCatalyst.calls[0].next_week_catalyst = '下週公開營收可驗證接單方向'
  assert.throws(() => validateResearchMainlineIssuance(undatedCatalyst), /YYYY-MM-DD\(Day\)/u)

  const outsideWeek = issuanceFixture()
  outsideWeek.calls[0].next_week_catalyst = '2026-09-14(Mon) 公開營收可驗證接單方向'
  assert.throws(() => validateResearchMainlineIssuance(outsideWeek), /必須落在 2026-09-07\(Mon\).*2026-09-11\(Fri\)/u)

  const wrongWeekday = issuanceFixture()
  wrongWeekday.calls[0].next_week_catalyst = '2026-09-09(Thu) 公開營收可驗證接單方向'
  assert.throws(() => validateResearchMainlineIssuance(wrongWeekday), /星期標記錯誤/u)
})

test('EP50 pilot freezes on the exact Sunday and enters on the exact Monday', () => {
  const pilot = issuanceFixture({
    episode: 'ep50',
    sequence: 0,
    selectionDate: '2026-08-30',
    cohortKind: 'PILOT',
    calls: [stockCall({ next_week_catalyst: '2026-09-03(Thu) 公司活動可驗證需求方向' })],
  })
  assert.equal(validateResearchMainlineIssuance(pilot), pilot)

  const wrongSunday = clone(pilot)
  wrongSunday.selection_date = '2026-08-29'
  wrongSunday.issued_at = '2026-08-29T20:00:00+08:00'
  assert.throws(() => validateResearchMainlineIssuance(wrongSunday), /PILOT.*2026-08-30/u)
})

test('price lanes are exact, momentum cannot enter issuance, and entry is Monday open only', () => {
  const momentumAmbush = issuanceFixture({
    calls: [stockCall({ prior_week_return_pct: 3.01, price_lane: 'MOMENTUM', editorial_label: 'AMBUSH' })],
  })
  assert.throws(() => validateResearchMainlineIssuance(momentumAmbush), /不得進埋伏股 issuance/u)

  const disclosedMomentum = issuanceFixture({
    calls: [stockCall({ prior_week_return_pct: 8, price_lane: 'MOMENTUM', editorial_label: 'MOMENTUM' })],
  })
  assert.throws(() => validateResearchMainlineIssuance(disclosedMomentum), /只能留在研究比較|不得進埋伏股 issuance/u)

  const mislabeledReversal = issuanceFixture({
    calls: [stockCall({ prior_week_return_pct: -3.01, price_lane: 'QUIET' })],
  })
  assert.throws(() => validateResearchMainlineIssuance(mislabeledReversal), /必須是 REVERSAL/u)

  const mislabeledQuiet = issuanceFixture({
    calls: [stockCall({ prior_week_return_pct: 3, price_lane: 'REVERSAL' })],
  })
  assert.throws(() => validateResearchMainlineIssuance(mislabeledQuiet), /必須是 QUIET/u)

  const quietBoundaries = issuanceFixture({
    calls: [
      stockCall({ stock_id: '3189', prior_week_return_pct: -3, price_lane: 'QUIET' }),
      stockCall({ stock_id: '8046', prior_week_return_pct: 3, price_lane: 'QUIET' }),
    ],
  })
  assert.equal(validateResearchMainlineIssuance(quietBoundaries), quietBoundaries)

  const fridayClose = issuanceFixture()
  fridayClose.execution.entry_timing = 'FRIDAY_CLOSE'
  fridayClose.execution.friday_close_entry_allowed = true
  assert.throws(() => validateResearchMainlineIssuance(fridayClose), /MONDAY_OPEN|必須是 false/u)

  const wrongMonday = issuanceFixture()
  wrongMonday.execution.entry_date = '2026-09-14'
  assert.throws(() => validateResearchMainlineIssuance(wrongMonday), /第一個 Monday/u)

  const backfilledAfterCutoff = issuanceFixture()
  backfilledAfterCutoff.issued_at = '2026-09-04T16:01:00Z'
  assert.throws(() => validateResearchMainlineIssuance(backfilledAfterCutoff), /不得在週一開盤後補凍結/u)
})

test('verdict boundaries exactly preserve 10 as tie and 20 as large hit', () => {
  assert.equal(deriveResearchMainlineVerdict(-99), '失準')
  assert.equal(deriveResearchMainlineVerdict(4.999), '失準')
  assert.equal(deriveResearchMainlineVerdict(5), '平手')
  assert.equal(deriveResearchMainlineVerdict(10), '平手')
  assert.equal(deriveResearchMainlineVerdict(10.001), '中')
  assert.equal(deriveResearchMainlineVerdict(19.999), '中')
  assert.equal(deriveResearchMainlineVerdict(20), '大中')
})

test('settlement keeps CLOSED_CASH and MISSED_ISSUANCE as distinct states', () => {
  const cash = issuanceFixture({
    calls: [{ kind: 'CASH', reason: '沒有合格股票', reentry_checkpoint: '等待催化' }],
    refs: sourceRefs().filter((ref) => [
      'MAINLINE',
      'UNIVERSE',
      'CODEX_MEMO',
      'CLAUDE_MEMO',
      'MUTUAL_REVIEW',
    ].includes(ref.role)),
  })
  const issuanceRef = artifactRef('ep52/research-mainline-shadow-issuance.json', 'cash-issuance')
  const closedCash = {
    contract_version: RESEARCH_MAINLINE_SETTLEMENT_CONTRACT,
    strategy_id: RESEARCH_MAINLINE_STRATEGY_ID,
    episode: 'ep52',
    cohort_kind: 'WEEKLY',
    sequence: 1,
    settled_at: '2026-09-11T18:00:00+08:00',
    issuance_ref: issuanceRef,
    price_evidence_ref: null,
    status: 'CLOSED_CASH',
    window: {
      entry_date: '2026-09-07',
      exit_date: '2026-09-11',
      entry_price_basis: 'OPEN',
      exit_price_basis: 'CLOSE',
    },
    results: [],
    reason: '本週維持現金，不灌成失準',
    source_refs: [],
  }
  assert.equal(validateResearchMainlineSettlement(closedCash, { issuance: cash }), closedCash)

  const missed = {
    ...closedCash,
    issuance_ref: null,
    status: 'MISSED_ISSUANCE',
    window: null,
    reason: '在 freeze deadline 前沒有產生 issuance',
  }
  assert.equal(validateResearchMainlineSettlement(missed), missed)
  assert.throws(
    () => validateResearchMainlineSettlement(missed, { issuance: cash }),
    /與 CASH 完全不同/u,
  )

  for (const status of ['VOID_CALENDAR', 'VOID_SOURCE']) {
    const voidWithoutIssuance = {
      ...missed,
      status,
      reason: `${status} 在 freeze deadline 前使本週無法發行`,
    }
    assert.equal(validateResearchMainlineSettlement(voidWithoutIssuance), voidWithoutIssuance)
  }
})

test('settlement derives the same-week Friday return from prices and explicit adjustments', () => {
  const issuance = issuanceFixture()
  const issuanceRef = artifactRef('ep52/research-mainline-shadow-issuance.json', 'issuance')
  const settlement = settlementFixture(issuance, issuanceRef, { returnPct: 12 }).value
  const priceEvidence = {
    artifact_ref: settlement.price_evidence_ref,
    resolve: ({ stock_id: stockId, date, field }) => {
      assert.equal(stockId, settlement.results[0].stock_id)
      if (date === settlement.window.entry_date && field === 'open') return 100
      if (date === settlement.window.exit_date && field === 'close') return 112
      throw new Error(`unexpected price locator ${date}/${field}`)
    },
  }
  assert.equal(validateResearchMainlineSettlement(settlement, { issuance, priceEvidence }), settlement)

  const fakeReturn = clone(settlement)
  fakeReturn.results[0].return_pct = 20
  fakeReturn.results[0].verdict = '大中'
  assert.throws(() => validateResearchMainlineSettlement(fakeReturn, { issuance }), /return_pct 必須由價格與 adjustment 重算/u)

  const lateFriday = clone(settlement)
  lateFriday.window.exit_date = '2026-09-18'
  assert.throws(() => validateResearchMainlineSettlement(lateFriday, { issuance }), /同週 Friday/u)

  const fridayCloseMasqueradingAsMondayOpen = clone(settlement)
  fridayCloseMasqueradingAsMondayOpen.results[0].entry_price = 90
  fridayCloseMasqueradingAsMondayOpen.results[0].exit_price = 100.8
  fridayCloseMasqueradingAsMondayOpen.results[0].return_pct = 12
  fridayCloseMasqueradingAsMondayOpen.results[0].verdict = '中'
  assert.throws(
    () => validateResearchMainlineSettlement(fridayCloseMasqueradingAsMondayOpen, { issuance, priceEvidence }),
    /與已驗官方 Monday open 不一致/u,
  )

  const swappedLocator = clone(settlement)
  swappedLocator.results[0].entry_price_source.field = 'close'
  assert.throws(
    () => validateResearchMainlineSettlement(swappedLocator, { issuance, priceEvidence }),
    /Monday open/u,
  )

  for (const field of ['price_evidence_ref']) {
    const missing = clone(settlement)
    delete missing[field]
    assert.throws(
      () => validateResearchMainlineSettlement(missing, { issuance, priceEvidence }),
      /closed schema/u,
    )
  }
  for (const field of ['entry_price_source', 'exit_price_source']) {
    const missing = clone(settlement)
    delete missing.results[0][field]
    assert.throws(
      () => validateResearchMainlineSettlement(missing, { issuance, priceEvidence }),
      /closed schema/u,
    )
  }

  const wrongFridayLocator = clone(settlement)
  wrongFridayLocator.results[0].exit_price_source.date = settlement.window.entry_date
  assert.throws(
    () => validateResearchMainlineSettlement(wrongFridayLocator, { issuance, priceEvidence }),
    /Friday close/u,
  )

  const mismatchedMarketRef = clone(settlement)
  mismatchedMarketRef.source_refs[0].sha256 = H('different-market-artifact')
  assert.throws(
    () => validateResearchMainlineSettlement(mismatchedMarketRef, { issuance, priceEvidence }),
    /MARKET source_ref.*price_evidence_ref/u,
  )

  const adjusted = clone(settlement)
  adjusted.results[0].entry_price = 100
  adjusted.results[0].exit_price = 50
  adjusted.results[0].adjustment.exit_share_factor = 2
  adjusted.results[0].return_pct = 0
  adjusted.results[0].verdict = '失準'
  assert.equal(validateResearchMainlineSettlement(adjusted, { issuance }), adjusted)
})

function fourClosedFixture() {
  const episodes = ['ep52', 'ep54', 'ep56', 'ep58', 'ep60']
  const dates = ['2026-09-04', '2026-09-11', '2026-09-18', '2026-09-25', '2026-10-02']
  const returns = [20, 15, 10, 4]
  const entries = []
  const issuancesByPath = new Map()
  const settlementsByPath = new Map()
  for (let i = 0; i < episodes.length; i += 1) {
    const issuance = issuanceFixture({ episode: episodes[i], sequence: i + 1, selectionDate: dates[i] })
    const issuancePath = `${episodes[i]}/research-mainline-shadow-issuance.json`
    const issuanceSha = H(`issuance-${i + 1}`)
    issuancesByPath.set(issuancePath, issuance)
    let settlement = null
    if (i < 4) {
      settlement = settlementFixture(issuance, { path: issuancePath, sha256: issuanceSha }, {
        returnPct: returns[i],
      })
      settlementsByPath.set(settlement.path, settlement.value)
    }
    entries.push(indexEntry(issuance, issuanceSha, settlement))
  }
  return { entries, issuancesByPath, settlementsByPath }
}

function reviewFixture(entries) {
  return {
    contract_version: RESEARCH_MAINLINE_REVIEW_CONTRACT,
    strategy_id: RESEARCH_MAINLINE_STRATEGY_ID,
    reviewed_at: '2026-10-02T19:00:00+08:00',
    range: { start_sequence: 1, end_sequence: 4, settled_weekly_count: 4 },
    policy_ref: policyRef(H('policy')),
    settlement_refs: entries.slice(0, 4).map((entry) => entry.settlement_ref),
    review_evidence_refs: {
      codex_memo: artifactRef('data/strategy-evaluation/reviews/research-mainline-codex-0001-0004-2026-10-02.md', 'codex-review'),
      claude_memo: artifactRef('data/strategy-evaluation/reviews/research-mainline-claude-0001-0004-2026-10-02.md', 'claude-review'),
      mutual_review: artifactRef('data/strategy-evaluation/reviews/research-mainline-mutual-0001-0004-2026-10-02.md', 'mutual-review'),
      signoff: artifactRef('data/strategy-evaluation/reviews/research-mainline-signoff-0001-0004-2026-10-02.json', 'review-signoff'),
    },
    metrics: {
      cohorts_closed_positions: 4,
      cohorts_closed_cash: 0,
      cohorts_missed_issuance: 0,
      cohorts_void_calendar: 0,
      cohorts_void_source: 0,
      stock_calls: 4,
      large_hits: 1,
      hits: 1,
      ties: 1,
      misses: 1,
      win_rate_pct: 50,
      win_rate_basis: 'all_stock_calls_in_denominator_including_ties',
      summary: '四週固定樣本完成；只依預先凍結規則檢視，不倒改舊 cohort。',
    },
    decision: {
      action: 'KEEP',
      rationale: '樣本仍少，維持原規則進入下一個四週區塊。',
      next_policy_ref: null,
      effective_from: null,
      retroactive: false,
    },
  }
}

function signoffFixture() {
  const reviewer = (statement) => ({
    correctness: 10,
    regression_safety: 10,
    coverage: 10,
    decision: 'LGTM',
    statement,
  })
  return {
    contract_version: RESEARCH_MAINLINE_SIGNOFF_CONTRACT,
    strategy_id: RESEARCH_MAINLINE_STRATEGY_ID,
    range: { start_sequence: 1, end_sequence: 4 },
    reviewers: {
      codex: reviewer('我已逐項驗證四週樣本、規則與反證。'),
      claude: reviewer('我已獨立複核四週樣本、規則與反證。'),
    },
  }
}

test('four-week review requires distinct canonical evidence and a machine-verifiable 10/10 signoff', () => {
  const review = reviewFixture(fourClosedFixture().entries)
  assert.equal(validateResearchMainlineReview(review), review)

  const sharedPath = clone(review)
  sharedPath.review_evidence_refs.claude_memo = clone(sharedPath.review_evidence_refs.codex_memo)
  assert.throws(() => validateResearchMainlineReview(sharedPath), /role-specific canonical path|不得共用同一路徑/u)

  const sharedSha = clone(review)
  sharedSha.review_evidence_refs.claude_memo.sha256 = sharedSha.review_evidence_refs.codex_memo.sha256
  assert.throws(() => validateResearchMainlineReview(sharedSha), /共用同一 SHA/u)

  const signoff = signoffFixture()
  assert.equal(validateResearchMainlineSignoff(signoff, { review }), signoff)
  signoff.reviewers.claude.coverage = 9.9
  assert.throws(() => validateResearchMainlineSignoff(signoff, { review }), /三維分數都必須精確為 10/u)
})

test('the fifth freeze fails until sequences 1-4 have an indexed valid review', () => {
  const fixture = fourClosedFixture()
  const withoutReview = indexFixture(H('policy'), fixture.entries, [])
  assert.equal(validateResearchMainlineIndex(withoutReview), withoutReview)
  assert.throws(
    () => enforceResearchMainlineFourWeekReview({
      index: withoutReview,
      issuancesByPath: fixture.issuancesByPath,
      settlementsByPath: fixture.settlementsByPath,
    }),
    /第 5 次 freeze 前缺四週 review/u,
  )

  const review = reviewFixture(fixture.entries)
  const reviewPath = 'data/strategy-evaluation/reviews/review-0001-0004.json'
  const reviewRow = {
    start_sequence: 1,
    end_sequence: 4,
    review_ref: artifactRef(reviewPath, 'review'),
  }
  const reviewedIndex = indexFixture(H('policy'), fixture.entries, [reviewRow])
  assert.equal(validateResearchMainlineReview(review, {
    entries: fixture.entries,
    settlementsByPath: fixture.settlementsByPath,
    issuancesByPath: fixture.issuancesByPath,
  }), review)

  assert.throws(
    () => validateResearchMainlineReview(review, {
      entries: fixture.entries,
      settlementsByPath: fixture.settlementsByPath,
      priceEvidenceBySettlementPath: new Map(),
      issuancesByPath: fixture.issuancesByPath,
    }),
    /缺已驗官方價格 resolver/u,
  )

  const inflatedByDroppingTie = clone(review)
  inflatedByDroppingTie.metrics.win_rate_pct = 66.7
  assert.throws(
    () => validateResearchMainlineReview(inflatedByDroppingTie, {
      entries: fixture.entries,
      settlementsByPath: fixture.settlementsByPath,
      issuancesByPath: fixture.issuancesByPath,
    }),
    /all stock_calls/u,
  )
  const result = enforceResearchMainlineFourWeekReview({
    index: reviewedIndex,
    issuancesByPath: fixture.issuancesByPath,
    settlementsByPath: fixture.settlementsByPath,
    reviewsByPath: new Map([[reviewPath, review]]),
  })
  assert.deepEqual(result.completed_groups, [[1, 4]])

  const lateReview = clone(review)
  lateReview.reviewed_at = '2026-10-02T21:00:00+08:00'
  assert.throws(
    () => enforceResearchMainlineFourWeekReview({
      index: reviewedIndex,
      issuancesByPath: fixture.issuancesByPath,
      settlementsByPath: fixture.settlementsByPath,
      reviewsByPath: new Map([[reviewPath, lateReview]]),
    }),
    /freeze 之前完成/u,
  )
})

test('fixed four-week blocks include MISSED_ISSUANCE instead of skipping the failed week', () => {
  const fixture = fourClosedFixture()
  const missedEntry = fixture.entries[1]
  fixture.issuancesByPath.delete(missedEntry.issuance_ref.path)
  missedEntry.issuance_ref = null
  const missed = fixture.settlementsByPath.get(missedEntry.settlement_ref.path)
  missed.issuance_ref = null
  missed.price_evidence_ref = null
  missed.status = 'MISSED_ISSUANCE'
  missed.window = null
  missed.results = []
  missed.reason = 'sequence 2 未在 deadline 前凍結，照樣保留在固定四週區塊'
  missed.source_refs = []

  const index = indexFixture(H('policy'), fixture.entries, [])
  assert.throws(
    () => enforceResearchMainlineFourWeekReview({
      index,
      issuancesByPath: fixture.issuancesByPath,
      settlementsByPath: fixture.settlementsByPath,
    }),
    /第 5 次 freeze 前缺四週 review/u,
  )

  const review = reviewFixture(fixture.entries)
  review.metrics.cohorts_closed_positions = 3
  review.metrics.cohorts_missed_issuance = 1
  review.metrics.stock_calls = 3
  review.metrics.hits = 0
  review.metrics.win_rate_pct = 33.3
  assert.equal(validateResearchMainlineReview(review, {
    entries: fixture.entries,
    settlementsByPath: fixture.settlementsByPath,
    issuancesByPath: fixture.issuancesByPath,
  }), review)
})

test('第五週又漏發也不能繞過前四週 review；如實記漏發後可補交真 review', () => {
  const fixture = fourClosedFixture()
  const fifth = fixture.entries[4]
  fixture.issuancesByPath.delete(fifth.issuance_ref.path)
  fifth.issuance_ref = null
  fifth.settlement_ref = artifactRef('ep60/research-mainline-shadow-settlement.json', 'fifth-missed')
  const terminal = {
    ...settlementFixture(issuanceFixture({ episode: 'ep60', sequence: 5, selectionDate: '2026-10-02' }),
      { path: 'ep60/research-mainline-shadow-issuance.json', sha256: H('fifth') }).value,
    issuance_ref: null, price_evidence_ref: null, status: 'MISSED_ISSUANCE', window: null,
    results: [], reason: '截止前沒有正式決策', source_refs: [],
  }
  fixture.settlementsByPath.set(fifth.settlement_ref.path, terminal)
  const index = indexFixture(H('policy'), fixture.entries, [])
  assert.throws(() => enforceResearchMainlineFourWeekReview({ index,
    issuancesByPath: fixture.issuancesByPath, settlementsByPath: fixture.settlementsByPath }),
  /第 5 次 freeze 前缺四週 review/u)

  const review = reviewFixture(fixture.entries)
  const reviewPath = 'data/strategy-evaluation/reviews/review-0001-0004.json'
  index.reviews.push({ start_sequence: 1, end_sequence: 4, review_ref: artifactRef(reviewPath, 'review') })
  assert.deepEqual(enforceResearchMainlineFourWeekReview({ index,
    issuancesByPath: fixture.issuancesByPath, settlementsByPath: fixture.settlementsByPath,
    reviewsByPath: new Map([[reviewPath, review]]) }).completed_groups, [[1, 4]])
})

test('a REVISE decision can only take effect after the reviewed cohort', () => {
  const fixture = fourClosedFixture()
  const review = reviewFixture(fixture.entries)
  const nextPolicy = basePolicy()
  nextPolicy.policy_version = 'research-mainline-shadow-v2'
  nextPolicy.effective_from = { episode: 'ep60', selection_date: '2026-10-02' }
  nextPolicy.revision = {
    kind: 'REVISION',
    parent_policy_ref: policyRef(H('policy')),
    reviewed_range: { start_sequence: 1, end_sequence: 4 },
    retroactive: false,
  }
  const nextPolicyPath = 'data/strategy-evaluation/research-mainline-shadow-policy-v2.json'
  review.decision = {
    action: 'REVISE',
    rationale: '新規則只從下一個尚未 freeze 的 cohort 開始。',
    next_policy_ref: {
      path: nextPolicyPath,
      version: nextPolicy.policy_version,
      sha256: H('next-policy'),
    },
    effective_from: clone(nextPolicy.effective_from),
    retroactive: false,
  }
  assert.equal(validateResearchMainlineReview(review, {
    entries: fixture.entries,
    settlementsByPath: fixture.settlementsByPath,
    issuancesByPath: fixture.issuancesByPath,
    policiesByPath: new Map([[nextPolicyPath, nextPolicy]]),
  }), review)

  const retroactive = clone(review)
  retroactive.decision.effective_from = { episode: 'ep58', selection_date: '2026-09-25' }
  assert.throws(
    () => validateResearchMainlineReview(retroactive, {
      entries: fixture.entries,
      settlementsByPath: fixture.settlementsByPath,
      issuancesByPath: fixture.issuancesByPath,
    }),
    /未來 episode\/date 生效/u,
  )
})

function cliFixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'research-mainline-cli-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const podcastDir = join(root, 'podcast')
  mkdirSync(podcastDir, { recursive: true })
  const policy = basePolicy()
  const policySha = writeJson(join(podcastDir, CANONICAL_RESEARCH_MAINLINE_POLICY), policy)
  writeJson(join(podcastDir, CANONICAL_RESEARCH_MAINLINE_INDEX), indexFixture(policySha))
  writeJson(join(podcastDir, 'episode-registry.json'), {
    schema_version: 1,
    active_episode: 'ep52',
    episodes: {
      ep50: { episode: 50, slot_type: 'fri' },
      ep51: { episode: 51, slot_type: 'wed' },
      ep52: { episode: 52, slot_type: 'fri', air_date: '2026-09-04' },
    },
  })
  return { podcastDir, policy, policySha }
}

function capture() {
  let text = ''
  return {
    stream: { write: (chunk) => { text += chunk } },
    get: () => text,
  }
}

function revealCashFixture(t) {
  const f = cliFixture(t)
  writeJson(join(f.podcastDir, 'episode-registry.json'), { schema_version: 1, active_episode: 'ep54', episodes: {
    ep52: { episode: 52, slot_type: 'fri', air_date: '2026-09-04', status: 'published' },
    ep54: { episode: 54, slot_type: 'fri', air_date: '2026-09-11', status: 'in_production' },
  } })
  const refs = sourceRefs().filter((ref) => ['MAINLINE', 'UNIVERSE', 'CODEX_MEMO', 'CLAUDE_MEMO', 'MUTUAL_REVIEW'].includes(ref.role))
  for (const ref of refs) {
    if (ref.role === 'UNIVERSE') ref.sha256 = writeJson(join(f.podcastDir, ref.path), candidateUniverseFixture())
    else {
      mkdirSync(dirname(join(f.podcastDir, ref.path)), { recursive: true })
      const raw = `${ref.role} frozen source\n`
      writeFileSync(join(f.podcastDir, ref.path), raw); ref.sha256 = H(raw)
    }
  }
  const issuance = issuanceFixture({ policySha: f.policySha, refs, calls: [{ kind: 'CASH', reason: '沒有合格股票', reentry_checkpoint: '等待催化' }] })
  const issuancePath = 'ep52/research-mainline-shadow-issuance.json'
  const issuanceSha = writeJson(join(f.podcastDir, issuancePath), issuance)
  const settlement = settlementFixture(issuance, { path: issuancePath, sha256: issuanceSha }).value
  Object.assign(settlement, { status: 'CLOSED_CASH', price_evidence_ref: null, results: [], reason: '現金不算失準', source_refs: [] })
  const settlementPath = 'ep52/research-mainline-shadow-settlement.json'
  const settlementSha = writeJson(join(f.podcastDir, settlementPath), settlement)
  const entry = indexEntry(issuance, issuanceSha)
  entry.settlement_ref = { path: settlementPath, sha256: settlementSha }
  writeJson(join(f.podcastDir, CANONICAL_RESEARCH_MAINLINE_INDEX), indexFixture(f.policySha, [entry]))
  const window = { start: '2026-09-07', end: '2026-09-11' }
  const parentSha = writeJson(join(f.podcastDir, 'ep52/published-calls.json'), { episode: 'EP52', window, calls: [{ code: '2455', call_id: 'EP52-2455', scored: true }] })
  const contractSha = writeJson(join(f.podcastDir, 'ep52/forecast-contracts.json'), { episode: 'EP52', window, parent_population: 'published-calls.json', contracts: [{ call_id: 'EP52-2455' }] })
  const lock = { episode: 'EP54', evaluation_window: window, scoring_population: { source_episode: 'EP52', codes: ['2455'], source_contract_snapshot: { path: 'ep52/forecast-contracts.json', sha256: contractSha }, source_published_snapshot: { path: 'ep52/published-calls.json', sha256: parentSha } } }
  writeJson(join(f.podcastDir, 'ep54/definition-lock.json'), lock)
  return { ...f, lock, entry, settlement }
}

test('recording reveal validates source CASH while current Friday issuance remains release-blocked', (t) => {
  const f=revealCashFixture(t)
  const output=capture(); const error=capture()
  assert.equal(checkMain(['--reveal','ep54'],{podcastDir:f.podcastDir,stdout:output.stream,stderr:error.stream}),0,error.get())
  assert.match(output.get(),/source=ep52 settlement=CLOSED_CASH/)
  sealRawManifest(f.podcastDir)
  for(const argv of [['--all'],['ep54']]) {
    const err=capture()
    assert.equal(checkMain(argv,{podcastDir:f.podcastDir,stdout:capture().stream,stderr:err.stream}),1)
    assert.match(err.get(),/ep54.*缺 frozen/)
  }
})
test('recording reveal rejects stale source hash, wrong source population and mismatched CASH settlement window', (t) => {
  for(const mutation of ['hash','codes','window','settlement']) {
    const f=revealCashFixture(t)
    if(mutation==='hash') f.lock.scoring_population.source_contract_snapshot.sha256='0'.repeat(64)
    if(mutation==='codes') f.lock.scoring_population.codes=['9999']
    if(mutation==='window') f.lock.evaluation_window.start='2026-09-08'
    if(mutation==='settlement') {
      f.settlement.window.entry_date='2026-09-08'
      f.entry.settlement_ref.sha256=writeJson(join(f.podcastDir,f.entry.settlement_ref.path),f.settlement)
      writeJson(join(f.podcastDir,CANONICAL_RESEARCH_MAINLINE_INDEX),indexFixture(f.policySha,[f.entry]))
    }
    writeJson(join(f.podcastDir,'ep54/definition-lock.json'),f.lock)
    const err=capture()
    assert.equal(checkMain(['--reveal','ep54'],{podcastDir:f.podcastDir,stdout:capture().stream,stderr:err.stream}),1,mutation)
    assert.match(err.get(),/current bytes|母體|window|entry_date|execution/,mutation)
  }
})
test('recording reveal requires indexed settlement; legacy does not invent new initialization prerequisites', (t) => {
  const f=revealCashFixture(t)
  f.entry.settlement_ref=null
  writeJson(join(f.podcastDir,CANONICAL_RESEARCH_MAINLINE_INDEX),indexFixture(f.policySha,[f.entry]))
  const err=capture()
  assert.equal(checkMain(['--reveal','ep54'],{podcastDir:f.podcastDir,stdout:capture().stream,stderr:err.stream}),1)
  assert.match(err.get(),/缺已結算/)
  assert.equal(checkMain(['--reveal','ep41'],{podcastDir:f.podcastDir,stdout:capture().stream,stderr:capture().stream}),0)
})

test('CLI leaves EP50 pilot optional but fails closed on a missing EP52 Friday issuance', (t) => {
  const fixture = cliFixture(t)
  const out50 = capture()
  const err50 = capture()
  assert.equal(checkMain(['ep50'], {
    podcastDir: fixture.podcastDir,
    stdout: out50.stream,
    stderr: err50.stream,
  }), 0)
  assert.match(out50.get(), /pilot_absent=true/u)

  const out52 = capture()
  const err52 = capture()
  assert.equal(checkMain(['ep52'], {
    podcastDir: fixture.podcastDir,
    stdout: out52.stream,
    stderr: err52.stream,
  }), 1)
  assert.match(err52.get(), /缺 frozen research-mainline issuance/u)

  const allOut = capture()
  const allErr = capture()
  sealRawManifest(fixture.podcastDir)
  assert.equal(checkMain(['--all'], {
    podcastDir: fixture.podcastDir,
    stdout: allOut.stream,
    stderr: allErr.stream,
  }), 1)
  assert.match(allErr.get(), /ep52.*缺 frozen research-mainline issuance/u)
})

test('CLI accepts terminal MISSED_ISSUANCE and VOID rows without issuance while preserving the WEEKLY sequence', (t) => {
  for (const status of ['MISSED_ISSUANCE', 'VOID_CALENDAR', 'VOID_SOURCE']) {
    const fixture = cliFixture(t)
    const settlement = {
      contract_version: RESEARCH_MAINLINE_SETTLEMENT_CONTRACT,
      strategy_id: RESEARCH_MAINLINE_STRATEGY_ID,
      episode: 'ep52',
      cohort_kind: 'WEEKLY',
      sequence: 1,
      settled_at: '2026-09-11T18:00:00+08:00',
      issuance_ref: null,
      price_evidence_ref: null,
      status,
      window: null,
      results: [],
      reason: `${status} 仍保留正式 sequence`,
      source_refs: [],
    }
    const settlementPath = `ep52/research-mainline-shadow-settlement-${status.toLowerCase()}.json`
    const settlementSha = writeJson(join(fixture.podcastDir, settlementPath), settlement)
    const index = indexFixture(fixture.policySha, [{
      episode: 'ep52',
      cohort_kind: 'WEEKLY',
      sequence: 1,
      selection_date: '2026-09-04',
      issuance_ref: null,
      settlement_ref: { path: settlementPath, sha256: settlementSha },
    }])
    writeJson(join(fixture.podcastDir, CANONICAL_RESEARCH_MAINLINE_INDEX), index)
    const out = capture()
    sealRawManifest(fixture.podcastDir)
    assert.equal(checkMain(['--all'], {
      podcastDir: fixture.podcastDir,
      stdout: out.stream,
      stderr: capture().stream,
    }), 0)
    assert.equal(checkResearchMainlineStrategyState(fixture.podcastDir, 'ep52').target_terminal_status, status,
      '當版 checker 應把真實 terminal 類型交給預檢／通知，不能只回無差別 PASS')
    assert.match(out.get(), /required_fridays=1/u)

    if (status === 'VOID_SOURCE') {
      const contradictory = clone(settlement)
      contradictory.issuance_ref = artifactRef('ep52/missing-issuance.json', 'missing')
      contradictory.window = {
        entry_date: '2026-09-07',
        exit_date: '2026-09-11',
        entry_price_basis: 'OPEN',
        exit_price_basis: 'CLOSE',
      }
      const contradictorySha = writeJson(join(fixture.podcastDir, settlementPath), contradictory)
      index.entries[0].settlement_ref.sha256 = contradictorySha
      writeJson(join(fixture.podcastDir, CANONICAL_RESEARCH_MAINLINE_INDEX), index)
      const err = capture()
      sealRawManifest(fixture.podcastDir)
      assert.equal(checkMain(['--all'], {
        podcastDir: fixture.podcastDir,
        stdout: capture().stream,
        stderr: err.stream,
      }), 1)
      assert.match(err.get(), /index 無 issuance.*settlement\.issuance_ref 非 null/u)
    }
  }
})

test('no-issuance terminal cannot unlock EP58 before deadline or masquerade as VOID_SOURCE', () => {
  const missed = { issuance_ref: null, status: 'MISSED_ISSUANCE', settled_at: '2026-09-25T20:00:00+08:00' }
  assert.throws(() => assertNoIssuanceTerminalTiming({ episode: 'ep58', airDate: '2999-09-25', selectionDate: '2026-09-25', settlement: missed }), /air_date 與 index selection_date/u)
  assert.throws(() => assertNoIssuanceTerminalTiming({ episode: 'ep58', airDate: '2026-09-25', selectionDate: '2026-09-25', settlement: missed }), /截止後真實登記/u)
  assert.throws(() => assertNoIssuanceTerminalTiming({ episode: 'ep58', airDate: '2026-09-24', selectionDate: '2026-09-25', settlement: missed }), /air_date 與 index selection_date/u)
  assert.throws(() => assertNoIssuanceTerminalTiming({ episode: 'ep58', airDate: '2026-09-25', selectionDate: '2026-09-25', settlement: {
    ...missed, status: 'VOID_SOURCE',
  } }), /尚無具來源證據的 writer/u)
})

test('CLI verifies the canonical policy/index/episode issuance and every source ref byte', (t) => {
  const fixture = cliFixture(t)
  const sourcePath = join(fixture.podcastDir, 'evidence', 'research.md')
  mkdirSync(dirname(sourcePath), { recursive: true })
  const sourceRaw = 'research evidence\n'
  writeFileSync(sourcePath, sourceRaw)
  const reviewerRaw = {
    'evidence/research-mainline-codex-2026-09-04.md': 'codex evidence\n',
    'evidence/research-mainline-claude-2026-09-04.md': 'claude evidence\n',
    'evidence/research-mainline-mutual-review-2026-09-04.md': 'mutual evidence\n',
  }
  for (const [rel, raw] of Object.entries(reviewerRaw)) {
    const path = join(fixture.podcastDir, rel)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, raw)
  }
  const sourceSha = H(sourceRaw)
  const universePath = 'ep52/research-mainline-candidate-universe-2026-09-04.json'
  const universeSha = writeJson(
    join(fixture.podcastDir, universePath),
    candidateUniverseFixture(),
  )
  const issuance = issuanceFixture({
    policySha: fixture.policySha,
    refs: sourceRefs('evidence/research.md', sourceSha, {
      codex: H(reviewerRaw['evidence/research-mainline-codex-2026-09-04.md']),
      claude: H(reviewerRaw['evidence/research-mainline-claude-2026-09-04.md']),
      mutual: H(reviewerRaw['evidence/research-mainline-mutual-review-2026-09-04.md']),
      universePath,
      universe: universeSha,
    }),
  })
  const issuanceRel = 'ep52/research-mainline-shadow-issuance.json'
  const issuanceSha = writeJson(join(fixture.podcastDir, issuanceRel), issuance)
  const index = indexFixture(fixture.policySha, [indexEntry(issuance, issuanceSha)])
  writeJson(join(fixture.podcastDir, CANONICAL_RESEARCH_MAINLINE_INDEX), index)

  const out = capture()
  const err = capture()
  assert.equal(checkMain(['ep52'], {
    podcastDir: fixture.podcastDir,
    stdout: out.stream,
    stderr: err.stream,
  }), 0)
  assert.match(out.get(), /required=true/u)

  const allOut = capture()
  sealRawManifest(fixture.podcastDir)
  assert.equal(checkMain(['--all'], {
    podcastDir: fixture.podcastDir,
    stdout: allOut.stream,
    stderr: capture().stream,
  }), 0)
  assert.match(allOut.get(), /mode=all episodes=ep52 required_fridays=1/u)

  const invalidUniverse = candidateUniverseFixture()
  invalidUniverse.coverage.full_market_exhaustiveness_claimed = true
  const invalidUniverseSha = writeJson(join(fixture.podcastDir, universePath), invalidUniverse)
  issuance.source_refs.find((ref) => ref.role === 'UNIVERSE').sha256 = invalidUniverseSha
  const invalidIssuanceSha = writeJson(join(fixture.podcastDir, issuanceRel), issuance)
  index.entries[0].issuance_ref.sha256 = invalidIssuanceSha
  writeJson(join(fixture.podcastDir, CANONICAL_RESEARCH_MAINLINE_INDEX), index)
  const invalidUniverseErr = capture()
  assert.equal(checkMain(['ep52'], {
    podcastDir: fixture.podcastDir,
    stdout: capture().stream,
    stderr: invalidUniverseErr.stream,
  }), 1)
  assert.match(invalidUniverseErr.get(), /不得虛稱已窮盡全市場/u)

  const restoredUniverseSha = writeJson(
    join(fixture.podcastDir, universePath),
    candidateUniverseFixture(),
  )
  issuance.source_refs.find((ref) => ref.role === 'UNIVERSE').sha256 = restoredUniverseSha
  const restoredIssuanceSha = writeJson(join(fixture.podcastDir, issuanceRel), issuance)
  index.entries[0].issuance_ref.sha256 = restoredIssuanceSha
  writeJson(join(fixture.podcastDir, CANONICAL_RESEARCH_MAINLINE_INDEX), index)

  const settlementRow = settlementFixture(issuance, {
    path: issuanceRel,
    sha256: restoredIssuanceSha,
  })
  const settlementSha = writeJson(
    join(fixture.podcastDir, settlementRow.path),
    settlementRow.value,
  )
  index.entries[0].settlement_ref = {
    path: settlementRow.path,
    sha256: settlementSha,
  }
  writeJson(join(fixture.podcastDir, CANONICAL_RESEARCH_MAINLINE_INDEX), index)
  const missingOfficialPriceErr = capture()
  assert.equal(checkMain(['ep52'], {
    podcastDir: fixture.podcastDir,
    stdout: capture().stream,
    stderr: missingOfficialPriceErr.stream,
  }), 1)
  assert.match(missingOfficialPriceErr.get(), /官方價格證據未通過回讀/u)

  writeFileSync(sourcePath, 'drifted evidence\n')
  assert.equal(checkMain(['ep52'], {
    podcastDir: fixture.podcastDir,
    stdout: capture().stream,
    stderr: err.stream,
  }), 1)
  assert.match(err.get(), /current bytes 不一致/u)
})
