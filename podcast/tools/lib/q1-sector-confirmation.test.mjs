import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import {
  A3_RULE_VERSION,
  EXPECTED_TAXONOMY_SHA256,
  auditA3Q1SectorConfirmation,
  canonicalSha256,
  excessPctPointsToMicroPp,
  loadA3SectorConfirmationInputs,
  medianMicroPpX2,
  microPpX2ToDisplayPctPoints,
  rebuildA3Q1SectorConfirmation,
  validateA3SelectionPolicy,
  validateCuratedTaxonomyStructure,
} from './q1-sector-confirmation.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const podcastDir = path.resolve(here, '..', '..')
const selectionPolicyPath = path.join(
  podcastDir,
  'data',
  'biaotai-selection-policy-a3-sector-first-r1-2026-08-23.json',
)
const taxonomyPath = path.join(podcastDir, 'data', 'sector-taxonomy.json')
const selectionPolicy = JSON.parse(fs.readFileSync(selectionPolicyPath, 'utf8'))
const canonicalTaxonomyRaw = fs.readFileSync(taxonomyPath)
const canonicalTaxonomy = JSON.parse(canonicalTaxonomyRaw.toString('utf8'))
const FIVE_TRADING_DAYS = [
  '2026-08-17(Mon)',
  '2026-08-18(Tue)',
  '2026-08-19(Wed)',
  '2026-08-20(Thu)',
  '2026-08-21(Fri)',
]

function positiveDailyInstitutional(days = FIVE_TRADING_DAYS) {
  return days.map((date, index) => ({
    date,
    official_source_row_present: true,
    foreign_lots: index + 1,
    trust_lots: index + 2,
  }))
}

function marketCalendarFor(days = FIVE_TRADING_DAYS, {
  marketAsOfDate = days.at(-1)?.slice(0, 10),
  selectionSlotDate = '2026-08-21',
  closedDates = [],
} = {}) {
  const observations = [
    ...days.map((day) => ({ date: day.slice(0, 10), status: 'COMPLETE' })),
    ...closedDates.map((date) => ({ date, status: 'CLOSED' })),
  ].sort((left, right) => left.date.localeCompare(right.date))
  return {
    selection_slot_date: selectionSlotDate,
    market_as_of_date: marketAsOfDate,
    observations,
  }
}

function evidenceRow(stockId, excess, {
  candidate = false,
  industryCode = '37',
  basePass = true,
  weakShare = 0,
  market = '上市',
  dailyInstitutional = positiveDailyInstitutional(),
} = {}) {
  return {
    stock_id: String(stockId),
    market,
    industry_code: industryCode,
    benchmark: {
      name: market === '上市'
        ? '加權價指數 FMTQIK'
        : '櫃買價指數 tradingIndex',
    },
    status: { trigger: candidate },
    daily_institutional: dailyInstitutional.map((row) => ({ ...row })),
    metrics: {
      display_bucket: candidate ? 'latent' : null,
      excess_pct_points: excess,
      weak_share_ratio: weakShare,
      q_weaker_side_over_adv: 0.03,
      weak_ntd: 10_000_000,
      persistence: 1,
    },
    gates: {
      liquidity_at_least_50m: basePass,
      close_at_least_5: basePass,
      corporate_action_verified: basePass,
      quadrant_1_2: {
        weekly_dual_buy: false,
        recent2_both_positive: false,
      },
    },
  }
}

function validEvidence() {
  return [
    evidenceRow('9910', -9, { candidate: true, weakShare: 0.2 }),
    evidenceRow('8601', 1),
    evidenceRow('8602', 2),
    evidenceRow('8603', 3),
  ]
}

function rebuild(evidence, expectedTradingDays = FIVE_TRADING_DAYS) {
  return rebuildA3Q1SectorConfirmation({
    evidence,
    selectionPolicy,
    taxonomyRaw: canonicalTaxonomyRaw,
    expectedTradingDays,
  })
}

function scanFrom(evidence, expectedTradingDays = FIVE_TRADING_DAYS, {
  weekStart = '2026-08-17(Mon)',
  marketCalendar = marketCalendarFor(expectedTradingDays),
} = {}) {
  const rebuilt = rebuild(evidence, expectedTradingDays)
  const shadow = rebuilt.stockFirstCandidateStockIds.map(
    (stockId) => ({ stock_id: stockId }),
  )
  return {
    metadata: {
      week_start: weekStart,
      selection_slot_date: marketCalendar.selection_slot_date,
      market_as_of_date: marketCalendar.market_as_of_date,
      trading_days: [...expectedTradingDays],
    },
    episode_contract: {
      slot_type: 'fri',
      registry_entry: {
        air_date: marketCalendar.selection_slot_date,
        exception: null,
      },
    },
    market_calendar: marketCalendar,
    evidence,
    sector_context: rebuilt.sectorContext,
    provisional_rankings: { q1: rebuilt.confirmedCandidateStockIds },
    q1_shadow_policy_version: 'a2-provisional-r1-2026-08-15',
    q1_shadow_ranking: shadow,
    q1_a1_shadow_ranking: [],
    q1_a2_shadow_ranking: shadow,
  }
}

function resignSectorContext(sectorContext) {
  const payload = structuredClone(sectorContext)
  delete payload.context_sha256
  delete payload.display
  sectorContext.context_sha256 = canonicalSha256(payload)
}

test('policy/taxonomy loader exact 綁定 A3 rule 與 canonical raw SHA', () => {
  const loaded = loadA3SectorConfirmationInputs({
    selectionPolicyPath,
    taxonomyPath,
  })
  assert.equal(loaded.selectionPolicy.rule_version, A3_RULE_VERSION)
  assert.equal(loaded.taxonomySha256, EXPECTED_TAXONOMY_SHA256)
  assert.deepEqual(validateA3SelectionPolicy(loaded.selectionPolicy), [])
})

test('Q1 daily accumulation policy 必須 exact 綁定，不得刪改或降級為 disclosure', () => {
  for (const mutate of [
    (policy) => { policy.q1_daily_accumulation.selection_gate = false },
    (policy) => { delete policy.q1_daily_accumulation.zero_lots },
  ]) {
    const changedPolicy = structuredClone(selectionPolicy)
    mutate(changedPolicy)
    assert.match(
      validateA3SelectionPolicy(changedPolicy).join('\n'),
      /daily accumulation exact contract/,
    )
  }
})

test('taxonomy raw bytes 漂移與 policy pin 漂移皆 fail-closed', () => {
  assert.throws(
    () => rebuildA3Q1SectorConfirmation({
      evidence: validEvidence(),
      selectionPolicy,
      taxonomyRaw: Buffer.concat([Buffer.from(' '), canonicalTaxonomyRaw]),
      expectedTradingDays: FIVE_TRADING_DAYS,
    }),
    /raw sha256.*policy pin/,
  )
  const changedPolicy = structuredClone(selectionPolicy)
  changedPolicy.q1_sector_confirmation.taxonomy.sha256 = '0'.repeat(64)
  assert.match(
    validateA3SelectionPolicy(changedPolicy).join('\n'),
    /exact contract/,
  )
})

test('curated taxonomy 空群、保留 id、跨群重複均 fail-closed', () => {
  const contract = selectionPolicy.q1_sector_confirmation.taxonomy
  for (const mutate of [
    (taxonomy) => { taxonomy.groups['空群'] = [] },
    (taxonomy) => { taxonomy.groups['industry:24'] = ['9999'] },
    (taxonomy) => { taxonomy.groups['重複群'] = ['2886'] },
  ]) {
    const taxonomy = structuredClone(canonicalTaxonomy)
    mutate(taxonomy)
    assert.throws(
      () => validateCuratedTaxonomyStructure(taxonomy, contract),
      /不得為空|不合法|同時屬於/,
    )
  }
})

test('micro-pp half-away、半 micro median 與 negative zero 都是 exact integer', () => {
  assert.deepEqual(
    [1, 1.2345675, -1.2345675, 5e-7, -5e-7, -0]
      .map(excessPctPointsToMicroPp),
    [1_000_000, 1_234_568, -1_234_568, 1, -1, 0],
  )
  assert.equal(medianMicroPpX2([1, 2, 3]), 4)
  assert.equal(medianMicroPpX2([1, 2, 3, 4]), 5)
  assert.equal(medianMicroPpX2([-4, -3, -2, -1]), -5)
  assert.deepEqual(
    [1, 3, -1, -3, 0, 3_527_381].map(microPpX2ToDisplayPctPoints),
    [0, 0.000002, 0, -0.000002, 0, 1.76369],
  )
})

test('leave-candidate-out：候選自己的大漲不得替同族群開 gate', () => {
  const rebuilt = rebuild([
    evidenceRow('9910', 100, { candidate: true, weakShare: 0.2 }),
    evidenceRow('8601', -3),
    evidenceRow('8602', -2),
    evidenceRow('8603', -1),
  ])
  const candidate = rebuilt.sectorContext.candidate_evaluations[0]
  const display = rebuilt.sectorContext.display.candidate_evaluations[0]
  assert.deepEqual(candidate.eligible_peer_stock_ids, ['8601', '8602', '8603'])
  assert.equal(candidate.excluded_candidate_stock_id, '9910')
  assert.equal('candidate_excluded_from_peers' in candidate, false)
  assert.equal(candidate.peer_median_micro_pp_x2, -4_000_000)
  assert.equal(candidate.median_including_candidate_micro_pp_x2, -3_000_000)
  assert.equal(candidate.lco_delta_micro_pp_x2, -1_000_000)
  assert.equal(display.peer_median_excess_pct_points, -2)
  assert.equal(candidate.confirmed, false)
})

test('零 peers 仍揭露 including-candidate median，LCO median/delta 維持 null', () => {
  const rebuilt = rebuild([
    evidenceRow('9910', -9, { candidate: true, weakShare: 0.2 }),
  ])
  const candidate = rebuilt.sectorContext.candidate_evaluations[0]
  assert.equal(candidate.peer_median_micro_pp_x2, null)
  assert.equal(candidate.median_including_candidate_micro_pp_x2, -18_000_000)
  assert.equal(candidate.lco_delta_micro_pp_x2, null)
  assert.deepEqual(
    candidate.failure_reasons,
    ['eligible_peers_below_3', 'peer_median_excess_not_positive'],
  )
})

test('同 group 所有 Q1 latent co-candidates 都從彼此 peers 排除', () => {
  const rebuilt = rebuild([
    evidenceRow('9910', 100, { candidate: true, weakShare: 0.2 }),
    evidenceRow('9911', 100, { candidate: true, weakShare: 0.1 }),
    evidenceRow('8601', 1),
    evidenceRow('8602', 2),
    evidenceRow('8603', 3),
  ])
  assert.deepEqual(rebuilt.confirmedCandidateStockIds, ['9910', '9911'])
  for (const [stockId, coCandidate] of [['9910', '9911'], ['9911', '9910']]) {
    const candidate = rebuilt.sectorContext.candidate_evaluations
      .find((row) => row.stock_id === stockId)
    assert.deepEqual(candidate.excluded_co_candidate_stock_ids, [coCandidate])
    assert.equal(candidate.eligible_peer_stock_ids.includes(coCandidate), false)
    assert.equal(candidate.eligible_peer_count, 3)
  }
})

test('mixed benchmark 同 group 逐候選 partition，不使整組 abort', () => {
  const rebuilt = rebuild([
    evidenceRow('2002', 0, {
      candidate: true,
      industryCode: '10',
      weakShare: 0.2,
    }),
    evidenceRow('1101', 1, { industryCode: '10' }),
    evidenceRow('1301', 2, { industryCode: '10' }),
    evidenceRow('1802', 3, { industryCode: '10' }),
    evidenceRow('1605', 99, { industryCode: '10', market: '上櫃' }),
    evidenceRow('1402', 99, { industryCode: '10', market: '上櫃' }),
  ])
  const candidate = rebuilt.sectorContext.candidate_evaluations[0]
  assert.deepEqual(candidate.benchmark, {
    identity: 'twse_fmtqik',
    name: '加權價指數 FMTQIK',
    market: '上市',
  })
  assert.deepEqual(candidate.eligible_peer_stock_ids, ['1101', '1301', '1802'])
  assert.deepEqual(
    candidate.excluded_benchmark_mismatch_stock_ids,
    ['1402', '1605'],
  )
  assert.equal(candidate.confirmed, true)
})

test('catch-all：industry:20/31/19 即使 peers 全部上漲也不得確認', () => {
  for (const industryCode of ['20', '31', '19']) {
    const rebuilt = rebuild([
      evidenceRow(`9${industryCode}0`, -1, {
        candidate: true,
        industryCode,
        weakShare: 0.2,
      }),
      evidenceRow(`8${industryCode}1`, 1, { industryCode }),
      evidenceRow(`8${industryCode}2`, 2, { industryCode }),
      evidenceRow(`8${industryCode}3`, 3, { industryCode }),
    ])
    const candidate = rebuilt.sectorContext.candidate_evaluations[0]
    assert.equal(candidate.membership.group_id, `industry:${industryCode}`)
    assert.equal(candidate.membership.is_catch_all, true)
    assert.deepEqual(candidate.failure_reasons, ['catch_all_fail_closed'])
    assert.deepEqual(rebuilt.confirmedCandidateStockIds, [])
  }
})

test('taxonomy precedence：人工主題優先於 industry:20 catch-all', () => {
  const rebuilt = rebuild([
    evidenceRow('2886', -1, {
      candidate: true,
      industryCode: '20',
      weakShare: 0.2,
    }),
    evidenceRow('2884', 1, { industryCode: '20' }),
    evidenceRow('2880', 2, { industryCode: '20' }),
    evidenceRow('2892', 3, { industryCode: '20' }),
  ])
  const candidate = rebuilt.sectorContext.candidate_evaluations[0]
  assert.equal(candidate.membership.group_id, '金控')
  assert.equal(candidate.membership.basis, 'curated_topic_taxonomy')
  assert.equal(candidate.membership.is_catch_all, false)
  assert.equal(candidate.confirmed, true)
})

test('Q1 daily gate 逐日至少一方正買才通過，結果與 contract 納入 context', () => {
  const rebuilt = rebuild(validEvidence())
  const candidate = rebuilt.sectorContext.candidate_evaluations[0]
  assert.deepEqual(
    rebuilt.sectorContext.q1_daily_accumulation,
    selectionPolicy.q1_daily_accumulation,
  )
  assert.deepEqual(candidate.daily_accumulation, {
    expected_trading_days: FIVE_TRADING_DAYS,
    every_trading_day_at_least_one_side_positive: true,
    failing_trading_days: [],
  })
  assert.equal(candidate.confirmed, true)
})

test('Q1 daily gate：兩側皆非正才 fail，但仍留在 A2 stock-first 並當 co-candidate 排除', () => {
  const failingDaily = positiveDailyInstitutional()
  failingDaily[0].foreign_lots = 0
  failingDaily[0].trust_lots = 0
  failingDaily[1].foreign_lots = -0
  failingDaily[1].trust_lots = -0
  failingDaily[2].foreign_lots = -2
  failingDaily[2].trust_lots = -1
  const rebuilt = rebuild([
    evidenceRow('9910', 100, {
      candidate: true,
      weakShare: 0.2,
      dailyInstitutional: failingDaily,
    }),
    evidenceRow('9911', 100, { candidate: true, weakShare: 0.1 }),
    evidenceRow('8601', 1),
    evidenceRow('8602', 2),
    evidenceRow('8603', 3),
  ])
  const failed = rebuilt.sectorContext.candidate_evaluations[0]
  const passed = rebuilt.sectorContext.candidate_evaluations[1]
  assert.deepEqual(rebuilt.stockFirstCandidateStockIds, ['9910', '9911'])
  assert.deepEqual(rebuilt.confirmedCandidateStockIds, ['9911'])
  assert.deepEqual(failed.daily_accumulation, {
    expected_trading_days: FIVE_TRADING_DAYS,
    every_trading_day_at_least_one_side_positive: false,
    failing_trading_days: FIVE_TRADING_DAYS.slice(0, 3),
  })
  assert.deepEqual(
    failed.failure_reasons,
    ['daily_accumulation_no_positive_side_on_some_trading_days'],
  )
  assert.deepEqual(passed.excluded_co_candidate_stock_ids, ['9910'])
  assert.equal(passed.eligible_peer_stock_ids.includes('9910'), false)
})

test('Q1 daily gate：官方個股列缺失或 provenance marker 遺失都必須 UNKNOWN', () => {
  for (const mutate of [
    (row) => { row.official_source_row_present = false },
    (row) => { delete row.official_source_row_present },
  ]) {
    const evidence = validEvidence()
    mutate(evidence[0].daily_institutional[2])
    assert.throws(
      () => rebuild(evidence),
      /2026-08-19\(Wed\).*UNKNOWN/,
    )
  }
})

test('四日假期週以 scanner 實際交易日為準，不得硬編五日', () => {
  const holidayWeek = [
    '2026-08-18(Tue)',
    '2026-08-19(Wed)',
    '2026-08-20(Thu)',
    '2026-08-21(Fri)',
  ]
  const rebuilt = rebuild([
    evidenceRow('9910', -9, {
      candidate: true,
      weakShare: 0.2,
      dailyInstitutional: positiveDailyInstitutional(holidayWeek),
    }),
    evidenceRow('8601', 1),
    evidenceRow('8602', 2),
    evidenceRow('8603', 3),
  ], holidayWeek)
  assert.deepEqual(
    rebuilt.sectorContext.candidate_evaluations[0]
      .daily_accumulation.expected_trading_days,
    holidayWeek,
  )
  assert.deepEqual(rebuilt.confirmedCandidateStockIds, ['9910'])
  const scan = scanFrom([
    evidenceRow('9910', -9, {
      candidate: true,
      weakShare: 0.2,
      dailyInstitutional: positiveDailyInstitutional(holidayWeek),
    }),
    evidenceRow('8601', 1),
    evidenceRow('8602', 2),
    evidenceRow('8603', 3),
  ], holidayWeek, {
    marketCalendar: marketCalendarFor(holidayWeek, {
      closedDates: ['2026-08-17'],
    }),
  })
  assert.deepEqual(auditA3Q1SectorConfirmation({
    scan,
    selectionPolicy,
    taxonomyRaw: canonicalTaxonomyRaw,
  }).errors, [])
})

test('daily_institutional 漏日、重複、亂序皆 fail-closed', () => {
  const mutations = [
    (rows) => rows.slice(0, -1),
    (rows) => [...rows.slice(0, 1), { ...rows[0] }, ...rows.slice(2)],
    (rows) => [rows[1], rows[0], ...rows.slice(2)],
  ]
  for (const mutate of mutations) {
    const dailyInstitutional = mutate(positiveDailyInstitutional())
    assert.throws(
      () => rebuild([
        evidenceRow('9910', -9, {
          candidate: true,
          dailyInstitutional,
        }),
        evidenceRow('8601', 1),
        evidenceRow('8602', 2),
        evidenceRow('8603', 3),
      ]),
      /逐日法人日期.*不一致|重複或未排序/,
    )
  }
})

test('scanner trading days 必須非空、無重複、已排序的 canonical full-year weekday labels', () => {
  for (const invalidDays of [
    [],
    [FIVE_TRADING_DAYS[0], FIVE_TRADING_DAYS[0]],
    [FIVE_TRADING_DAYS[1], FIVE_TRADING_DAYS[0]],
    ['2026-08-17'],
    ['2026-08-17(Tue)'],
  ]) {
    assert.throws(
      () => rebuild(validEvidence(), invalidDays),
      /scanner 實際交易日.*不得為空|必須是 canonical date label|格式不合法|重複或未排序/,
    )
  }
})

test('daily institutional 法人張數必須是 finite number，boolean/string/null 均不可信', () => {
  for (const invalidValue of [Infinity, Number.NaN, true, '1', null]) {
    const dailyInstitutional = positiveDailyInstitutional()
    dailyInstitutional[0].foreign_lots = invalidValue
    assert.throws(
      () => rebuild([
        evidenceRow('9910', -9, {
          candidate: true,
          dailyInstitutional,
        }),
        evidenceRow('8601', 1),
        evidenceRow('8602', 2),
        evidenceRow('8603', 3),
      ]),
      /逐日法人日期／張數不合法/,
    )
  }
})

test('fixed context payload 不含 float display，hash 只簽 fixed evidence', () => {
  const rebuilt = rebuild(validEvidence())
  const sectorContext = rebuilt.sectorContext
  const payload = structuredClone(sectorContext)
  delete payload.context_sha256
  delete payload.display
  assert.equal(sectorContext.context_sha256, canonicalSha256(payload))
  assert.deepEqual(
    sectorContext.context_hash_excludes,
    ['context_sha256', 'display'],
  )
  assert.equal(
    sectorContext.groups[0].members.every(
      (row) => Number.isSafeInteger(row.excess_micro_pp),
    ),
    true,
  )
})

test('自述竄改 peers 並重簽 context hash，獨立 gate 仍 fail-closed', () => {
  const scan = scanFrom(validEvidence())
  const candidate = scan.sector_context.candidate_evaluations[0]
  candidate.eligible_peer_stock_ids.unshift('9910')
  candidate.eligible_peer_count += 1
  candidate.peer_excess_micro_pp_sorted.push(99_000_000)
  candidate.peer_excess_micro_pp_sorted.sort((left, right) => left - right)
  resignSectorContext(scan.sector_context)
  const result = auditA3Q1SectorConfirmation({
    scan,
    selectionPolicy,
    taxonomyRaw: canonicalTaxonomyRaw,
  })
  assert.match(result.errors.join('\n'), /獨立重算不一致/)
})

test('daily primitive 兩側皆 0 後偽造通過結果、roster 並重簽，獨立 gate 仍抓到', () => {
  const evidence = validEvidence()
  evidence[0].daily_institutional[0].foreign_lots = 0
  evidence[0].daily_institutional[0].trust_lots = 0
  const scan = scanFrom(evidence)
  const candidate = scan.sector_context.candidate_evaluations[0]
  assert.equal(candidate.confirmed, false)
  candidate.daily_accumulation.every_trading_day_at_least_one_side_positive = true
  candidate.daily_accumulation.failing_trading_days = []
  candidate.confirmed = true
  candidate.failure_reasons = []
  scan.sector_context.confirmed_candidate_stock_ids = ['9910']
  scan.provisional_rankings.q1 = ['9910']
  resignSectorContext(scan.sector_context)

  const result = auditA3Q1SectorConfirmation({
    scan,
    selectionPolicy,
    taxonomyRaw: canonicalTaxonomyRaw,
  })
  assert.match(result.errors.join('\n'), /sector_context.*獨立重算不一致/)
  assert.match(result.errors.join('\n'), /provisional Q1/)
  assert.deepEqual(result.rebuilt.confirmedCandidateStockIds, [])
})

test('metadata/daily/context/roster 聯合縮成單日並重簽，calendar COMPLETE roster 仍在 evaluator 前擋下', () => {
  const scan = scanFrom(validEvidence())
  const forgedTradingDays = [FIVE_TRADING_DAYS[0]]
  for (const row of scan.evidence) {
    row.daily_institutional = row.daily_institutional.slice(0, 1)
  }
  scan.metadata.trading_days = forgedTradingDays
  const forged = rebuild(scan.evidence, forgedTradingDays)
  scan.sector_context = forged.sectorContext
  scan.provisional_rankings.q1 = forged.confirmedCandidateStockIds
  scan.selection_snapshot_components = {
    provisional_rankings: scan.provisional_rankings,
    sector_context_sha256: forged.sectorContext.context_sha256,
  }
  scan.selection_snapshot_sha256 = canonicalSha256(
    scan.selection_snapshot_components,
  )

  const result = auditA3Q1SectorConfirmation({
    scan,
    selectionPolicy,
    taxonomyRaw: canonicalTaxonomyRaw,
  })
  assert.equal(result.rebuilt, null)
  assert.match(
    result.errors.join('\n'),
    /market calendar COMPLETE roster.*metadata\.trading_days 不一致/,
  )
})

test('week_start 也竄改成 Friday，daily/context/roster/snapshot 全重簽仍被 canonical episode slot 擋下', () => {
  const scan = scanFrom(validEvidence())
  const forgedTradingDays = [FIVE_TRADING_DAYS.at(-1)]
  for (const row of scan.evidence) {
    row.daily_institutional = row.daily_institutional.slice(-1)
  }
  scan.metadata.week_start = FIVE_TRADING_DAYS.at(-1)
  scan.metadata.trading_days = forgedTradingDays
  const forged = rebuild(scan.evidence, forgedTradingDays)
  scan.sector_context = forged.sectorContext
  scan.provisional_rankings.q1 = forged.confirmedCandidateStockIds
  scan.selection_snapshot_components = {
    provisional_rankings: scan.provisional_rankings,
    sector_context_sha256: forged.sectorContext.context_sha256,
  }
  scan.selection_snapshot_sha256 = canonicalSha256(
    scan.selection_snapshot_components,
  )

  const result = auditA3Q1SectorConfirmation({
    scan,
    selectionPolicy,
    taxonomyRaw: canonicalTaxonomyRaw,
  })
  assert.equal(result.rebuilt, null)
  assert.match(
    result.errors.join('\n'),
    /metadata\.week_start.*canonical episode slot.*2026-08-17\(Mon\)/,
  )
})

test('peer 中位數由正翻負，舊 sector_context 與 roster 都會被抓到', () => {
  const scan = scanFrom(validEvidence())
  assert.deepEqual(scan.provisional_rankings.q1, ['9910'])
  scan.evidence[1].metrics.excess_pct_points = -3
  scan.evidence[2].metrics.excess_pct_points = -2
  scan.evidence[3].metrics.excess_pct_points = 1
  const result = auditA3Q1SectorConfirmation({
    scan,
    selectionPolicy,
    taxonomyRaw: canonicalTaxonomyRaw,
  })
  assert.equal(
    result.rebuilt.sectorContext.candidate_evaluations[0]
      .peer_median_micro_pp_x2,
    -4_000_000,
  )
  assert.deepEqual(result.rebuilt.confirmedCandidateStockIds, [])
  assert.match(result.errors.join('\n'), /sector_context.*獨立重算不一致/)
  assert.match(result.errors.join('\n'), /provisional Q1/)
})

test('人工換股並自改 provisional roster，仍須等於 evidence 重算交集', () => {
  const scan = scanFrom(validEvidence())
  scan.provisional_rankings.q1 = ['8601']
  const result = auditA3Q1SectorConfirmation({
    scan,
    selectionPolicy,
    taxonomyRaw: canonicalTaxonomyRaw,
  })
  assert.match(result.errors.join('\n'), /provisional Q1/)
})
