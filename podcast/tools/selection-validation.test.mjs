import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import {
  armDecision, buildSelectionValidationReport, dateLabel, eventReturn,
  freezeSelectionValidation, outcomeBaselineFromSelectionScan, POLICY_PATH, summarizeCalls,
  validateScanTradingSessions, verifySelectionValidationReport, writeSelectionValidationReport,
} from './selection-validation.mjs'
import { canonicalSha256 } from './preflight-new-call.mjs'

const ROOT = path.resolve(import.meta.dirname, '..')
const TOOL = path.join(import.meta.dirname, 'selection-validation.mjs')
const row = (v, d = 'RETAIN') => ({ comparable: true, baseline_verdict: v, decisions: { A: 'RETAIN', B: d, C: d } })
const write = (root, relative, value) => {
  const file = path.join(root, relative)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`)
}
const read = (root, relative) => JSON.parse(fs.readFileSync(path.join(root, relative), 'utf8'))
function fixture(t, extraWeeks = 0) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'warning-validation-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  write(root, POLICY_PATH, read(ROOT, POLICY_PATH))
  const fridays = ['2026-07-24', '2026-07-31', '2026-08-07', '2026-08-14', '2026-08-21', '2026-08-28', '2026-09-04', '2026-09-11', '2026-09-18'].slice(0, 7 + extraWeeks)
  const plus = (d, days) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + days); return x.toISOString().slice(0, 10) }
  for (const [i, end] of fridays.entries()) {
    const n = 40 + i * 2, baseline = plus(end, -7), start = plus(end, -4)
    const scan = {
      metadata: { episode: n, week_start: dateLabel(start), week_end: dateLabel(end), price_start: dateLabel(baseline), trading_days: [0, 1, 2, 3, 4].map(k => dateLabel(plus(start, k))), rule_version: 'fixture-rule-v1' },
      evidence: [
        { stock_id: '1234', name: '甲', market: '上市', price: { raw_return_pct: -1, adjusted_return_pct: -1, corporate_actions: [] }, metrics: { foreign_lots: -1, trust_lots: -2, excess_pct_points: -2 }, benchmark: { name: '加權價指數 FMTQIK' }, gates: { liquidity_at_least_50m: true, close_at_least_5: true, corporate_action_verified: true } },
        { stock_id: '5678', name: '乙', market: '上櫃', price: { raw_return_pct: 1, adjusted_return_pct: 1, corporate_actions: [] }, metrics: { foreign_lots: 1, trust_lots: -2, excess_pct_points: 2 }, benchmark: { name: '櫃買價指數 tradingIndex' }, gates: { liquidity_at_least_50m: true, close_at_least_5: true, corporate_action_verified: true } },
      ],
    }
    write(root, `ep${n}/biaotai-scan.json`, scan)
    write(root, `ep${n}/published-calls.json`, { episode: `EP${n}`, window: { start: plus(end, 3), end: plus(end, 7) }, published_at: null,
      calls: [{ call_id: `EP${n}-1234`, code: '1234', name: '甲', quadrant: 3, scored: true }, { call_id: `EP${n}-5678`, code: '5678', name: '乙', quadrant: 4, scored: true }] })
    write(root, `ep${n}/forecast-contracts.json`, { episode: `EP${n}`, profile_snapshots: { 'q3@1': { threshold: { metric: 'excess_return_vs_taiex_total_return_pp' } }, 'q4@1': { threshold: { metric: 'absolute_return' } } }, contracts: [{ call_id: `EP${n}-1234`, contract_profile: 'q3@1' }, { call_id: `EP${n}-5678`, contract_profile: 'q4@1' }] })
    write(root, `ep${n + 2}/verdicts.computed.json`, { parent_population: `ep${n}/published-calls.json`, results: [
      { call_id: `EP${n}-1234`, code: '1234', quadrant: 3, issuance_profile: 'q3@1', baseline_verdict: '中', verdict: '中' },
      { call_id: `EP${n}-5678`, code: '5678', quadrant: 4, issuance_profile: 'q4@1', baseline_verdict: '失準', verdict: '平手' },
    ] })
    write(root, `ep${n}/reveal-scan-contract.json`, { meta: { resolved_end: end, observation_window: { start, end }, price_window: { start: baseline, end } } })
  }
  write(root, 'ep54/reveal-scan-contract.json', { meta: { resolved_end: '2026-09-11', observation_window: { start: '2026-09-07', end: '2026-09-11' }, price_window: { start: '2026-09-04', end: '2026-09-11' } } })
  return root
}

test('abstaining from a correct warning can LOWER hit rate and utility, including zero silence cost', () => {
  const rows = [row('中', 'RESEARCH_NEEDED'), row('中'), row('失準'), row('失準')]
  const before = summarizeCalls(rows, 'A'), after = summarizeCalls(rows, 'C')
  assert.equal(before.retained_hit_rate_including_ties, 0.5)
  assert.equal(after.retained_hit_rate_including_ties, 1 / 3)
  assert.equal(after.paired_utility_delta, -1)
  assert.equal(after.comparable_n, 4)
  assert.equal(after.coverage, 3 / 4)
  assert.equal(after.delta_per_original_comparable_call, -0.25)
})
test('abstention cost is a sensitivity, ties remain in original denominator', () => {
  const rows = [row('平手', 'RESEARCH_NEEDED')]
  assert.equal(summarizeCalls(rows, 'C', 0).paired_utility_delta, 0)
  assert.equal(summarizeCalls(rows, 'C', 0.25).paired_utility_delta, -0.25)
  assert.equal(summarizeCalls(rows, 'C', 0.5).paired_utility_delta, -0.5)
  assert.equal(summarizeCalls(rows).comparable_n, 1)
})
test('unknown is distinct from abstain; empty means null hit-rate, not zero return or a win', () => {
  const result = summarizeCalls([row('中', 'UNKNOWN_FEATURE')])
  assert.equal(result.unknown_n, 1)
  assert.equal(result.abstained_n, 0)
  assert.equal(result.coverage, 0)
  assert.equal(result.retained_hit_rate_including_ties, null)
  assert.equal(summarizeCalls([]).coverage, null)
})
test('B and C have a genuine incremental contrast and Q2 is unchanged', () => {
  const f = { prior_return_pct: -1, prior_excess_price_index_pp: 1, market: '上櫃', benchmark_basis: 'price_index' }
  assert.equal(armDecision(3, f, 'B'), 'RETAIN')
  assert.equal(armDecision(3, f, 'C'), 'RESEARCH_NEEDED')
  assert.equal(armDecision(2, f, 'C'), 'RETAIN')
  assert.equal(armDecision(4, { ...f, prior_excess_price_index_pp: 0 }, 'C'), 'RETAIN')
  assert.equal(armDecision(4, { ...f, prior_excess_price_index_pp: null }, 'C'), 'UNKNOWN_FEATURE')
  assert.throws(() => armDecision(1, f, 'C'), /invalid quadrant/)
})
test('dividend-aware returns and invalid dates fail honestly', () => {
  assert.equal(eventReturn({ price: { raw_return_pct: -3, adjusted_return_pct: 2, corporate_actions: [{}] } }), 2)
  assert.equal(eventReturn({ price: { raw_return_pct: 2, adjusted_return_pct: null, corporate_actions: [{}] } }), null)
  assert.throws(() => dateLabel('2026-09-07(Tue)'), /weekday/)
  assert.throws(() => dateLabel('2026-02-30'), /calendar/)
})
test('selection validation accepts pinned Monday/Friday closure, never silently drops a real trading session', () => {
  const make = (closed = [], followingWeek = false) => {
    const dates = followingWeek
      ? ['2026-09-28', '2026-09-29', '2026-09-30', '2026-10-01', '2026-10-02']
      : ['2026-09-21', '2026-09-22', '2026-09-23', '2026-09-24', '2026-09-25']
    const observations = dates.map(date => ({ date, status: closed.includes(date) ? 'CLOSED' : 'COMPLETE',
      twse_source_sha256: 'a'.repeat(64), tpex_source_sha256: 'b'.repeat(64) }))
    const payload = { contract_version: 'dual-market-session-calendar-v1', selection_slot_date: dates.at(-1),
      market_as_of_date: dates.filter(date => !closed.includes(date)).at(-1), observations }
    const market_calendar = { ...payload, snapshot_sha256: canonicalSha256(payload) }
    const trading_days = dates.filter(date => !closed.includes(date))
    return { metadata: { episode: 58, week_start: dateLabel(dates[0]), week_end: dateLabel(dates.at(-1)),
      price_start: followingWeek ? '2026-09-24(Thu)' : '2026-09-18(Fri)', trading_days }, market_calendar,
    selection_preflight: { source_hashes: { market_calendar: market_calendar.snapshot_sha256 } } }
  }
  assert.deepEqual(validateScanTradingSessions(make(['2026-09-25']), 58),
    ['2026-09-21', '2026-09-22', '2026-09-23', '2026-09-24'])
  assert.equal(outcomeBaselineFromSelectionScan(make(['2026-09-25']), 58), '2026-09-24')
  assert.deepEqual(validateScanTradingSessions(make(['2026-09-28'], true), 58),
    ['2026-09-29', '2026-09-30', '2026-10-01', '2026-10-02'])
  assert.throws(() => validateScanTradingSessions(make(['2026-09-21']), 58), /unconfirmed dual-market closure 2026-09-21/u)
  assert.throws(() => validateScanTradingSessions(make(['2026-09-23']), 58), /unconfirmed dual-market closure 2026-09-23/u)
  const missing = make(['2026-09-25']); missing.metadata.trading_days.splice(1, 1)
  assert.throws(() => validateScanTradingSessions(missing, 58), /scan sessions ep58/u)
  const extra = make(['2026-09-25']); extra.metadata.trading_days.push('2026-09-25')
  assert.throws(() => validateScanTradingSessions(extra, 58), /scan sessions ep58/u)
  const forged = make(['2026-09-25']); forged.market_calendar.observations[4].status = 'COMPLETE'
  assert.throws(() => validateScanTradingSessions(forged, 58), /calendar SHA/u)
  const rehashedHoliday = make([])
  assert.throws(() => validateScanTradingSessions(rehashedHoliday, 58), /confirmed dual-market closure as trading 2026-09-25/u)
  const calendarRemoved = make(['2026-09-25'])
  delete calendarRemoved.market_calendar
  assert.throws(() => validateScanTradingSessions(calendarRemoved, 58), /calendar required for confirmed closure/u)
  const shortenedWeek = make(['2026-09-25'])
  shortenedWeek.metadata.week_start = '2026-09-22(Tue)'
  shortenedWeek.metadata.trading_days.shift()
  assert.throws(() => validateScanTradingSessions(shortenedWeek, 58), /must cover Monday-Friday/u)
  const staleBaseline = make(['2026-09-28'], true)
  staleBaseline.metadata.price_start = '2026-09-18(Fri)'
  assert.throws(() => validateScanTradingSessions(staleBaseline, 58), /last confirmed trading session/u)
})
test('Friday closure chains the next reveal to the last actual session, not the closed Friday slot', t => {
  const root = fixture(t, 2)
  for (const basename of ['biaotai-scan.json', 'published-calls.json', 'forecast-contracts.json']) {
    write(root, `ep58/${basename}`, read(ROOT, `ep58/${basename}`))
  }
  write(root, 'ep58/reveal-scan-contract.json', read(ROOT, 'ep58/reveal-scan-contract.json'))
  const ep56Calls = read(root, 'ep56/published-calls.json')
  ep56Calls.window.end = '2026-09-24'
  write(root, 'ep56/published-calls.json', ep56Calls)
  write(root, 'ep60/reveal-scan-contract.json', {
    meta: {
      resolved_end: '2026-10-02',
      observation_window: { start: '2026-09-29', end: '2026-10-02' },
      price_window: { start: '2026-09-24', end: '2026-10-02' },
    },
  })
  write(root, 'ep60/verdicts.computed.json', { parent_population: 'ep58/published-calls.json', results: [] })
  const report = buildSelectionValidationReport({ podcastDir: root, episodeArg: 'ep60', now: new Date('2026-10-03T00:00:00Z') })
  assert.equal(report.weeks.at(-1).source_episode, 'ep58')
  assert.equal(report.weeks.at(-1).outcome_start, '2026-09-29(Tue)')
  const reveal = read(root, 'ep60/reveal-scan-contract.json')
  reveal.meta.price_window.start = '2026-09-25'
  write(root, 'ep60/reveal-scan-contract.json', reveal)
  assert.throws(() => buildSelectionValidationReport({ podcastDir: root, episodeArg: 'ep60', now: new Date('2026-10-03T00:00:00Z') }), /window chain\/cutoff ep58/u)
})
test('six-week source replay exposes missing population rows, profile mismatch and later rulings', t => {
  const root = fixture(t)
  const outcome = read(root, 'ep42/biaotai-scan.json')
  outcome.evidence = outcome.evidence.slice(0, 1)
  write(root, 'ep42/biaotai-scan.json', outcome)
  const verdict = read(root, 'ep42/verdicts.computed.json')
  verdict.results[0].issuance_profile = 'different@2'
  write(root, 'ep42/verdicts.computed.json', verdict)
  const r = buildSelectionValidationReport({ podcastDir: root, episodeArg: 'ep52' })
  assert.equal(r.weeks.length, 6)
  assert.equal(r.calls.length, 12)
  assert.equal(r.population_diagnostic.missing.length, 1)
  assert.equal(r.population_diagnostic.missing[0].reason, 'MISSING_OUTCOME_ROW')
  assert.equal(r.calls[0].exclusion_reason, 'ISSUANCE_PROFILE_MISMATCH')
  assert.equal(r.calls[1].baseline_verdict, '失準')
  assert.equal(r.calls[1].final_verdict, '平手')
  assert.equal(r.prospective.performance_claim_allowed, false)
  assert.equal(r.decision.status, 'DO_NOT_PROMOTE')
})
test('report validates exact source replay, not just a declared SHA or status', t => {
  const root = fixture(t), opts = { podcastDir: root, episodeArg: 'ep52' }
  writeSelectionValidationReport(opts)
  verifySelectionValidationReport(opts)
  const r = read(root, 'ep52/selection-validation-report.json')
  r.arms.C.descriptive_total_q34.paired_utility_delta = 999
  write(root, 'ep52/selection-validation-report.json', r)
  assert.throws(() => verifySelectionValidationReport(opts), /differs/)
  writeSelectionValidationReport(opts)
  const s = read(root, 'ep40/biaotai-scan.json')
  s.evidence[0].price.raw_return_pct = 10
  write(root, 'ep40/biaotai-scan.json', s)
  assert.throws(() => verifySelectionValidationReport(opts), /differs/)
})
test('future-window corruption, wrong parent and duplicate populations cannot pass', t => {
  const root = fixture(t), opts = { podcastDir: root, episodeArg: 'ep52' }
  const v = read(root, 'ep42/verdicts.computed.json')
  write(root, 'ep42/verdicts.computed.json', { ...v, parent_population: 'ep50/published-calls.json' })
  assert.throws(() => buildSelectionValidationReport(opts), /parent mismatch/)
  write(root, 'ep42/verdicts.computed.json', v)
  const s = read(root, 'ep40/biaotai-scan.json')
  s.evidence.push(s.evidence[0])
  write(root, 'ep40/biaotai-scan.json', s)
  assert.throws(() => buildSelectionValidationReport(opts), /duplicate/)
})
test('freeze is create-only, wall-clock bounded, permits only publication metadata updates', t => {
  const root = fixture(t), opts = { podcastDir: root, episodeArg: 'ep52', now: new Date('2026-09-06T16:30:00Z') }
  assert.equal(freezeSelectionValidation(opts).status, 'FROZEN')
  const original = fs.readFileSync(path.join(root, 'ep52/selection-validation-issuance.json'), 'utf8')
  const c = read(root, 'ep52/published-calls.json')
  c.published_at = '2026-09-07 00:40:00'; c.assets = [{ new: 'metadata only' }]
  write(root, 'ep52/published-calls.json', c)
  assert.equal(freezeSelectionValidation({ ...opts, now: new Date('2026-09-08T00:00:00Z') }).existing, true)
  assert.equal(fs.readFileSync(path.join(root, 'ep52/selection-validation-issuance.json'), 'utf8'), original)
  c.calls.pop(); write(root, 'ep52/published-calls.json', c)
  assert.throws(() => freezeSelectionValidation(opts), /frozen decision/)
})
test('late initial freeze records MISSED; policy drift blocks an existing cohort', t => {
  const root = fixture(t), opts = { podcastDir: root, episodeArg: 'ep52', now: new Date('2026-09-07T01:00:00Z') }
  assert.equal(freezeSelectionValidation(opts).status, 'MISSED_ISSUANCE')
  const p = read(root, POLICY_PATH); p.version += '-changed'; write(root, POLICY_PATH, p)
  assert.throws(() => freezeSelectionValidation(opts), /policy drift/)
})
test('real freeze preview requires contracts and has no writes; filling the dependency permits an immutable freeze', t => {
  const root = fixture(t), ep = 'ep52', contracts = read(root, `${ep}/forecast-contracts.json`)
  const opts = { podcastDir: root, episodeArg: ep, now: new Date('2026-09-06T16:30:00Z') }
  const calls = read(root, `${ep}/published-calls.json`)
  const before = fs.readFileSync(path.join(root, `${ep}/published-calls.json`), 'utf8')
  fs.unlinkSync(path.join(root, `${ep}/forecast-contracts.json`))
  assert.throws(() => freezeSelectionValidation({ ...opts, previewCalls: calls }), /missing source.*forecast-contracts/)
  assert.equal(fs.readFileSync(path.join(root, `${ep}/published-calls.json`), 'utf8'), before)
  assert.equal(fs.existsSync(path.join(root, `${ep}/selection-validation-issuance.json`)), false)
  write(root, `${ep}/forecast-contracts.json`, contracts)
  assert.equal(freezeSelectionValidation({ ...opts, previewCalls: calls }).status, 'READY_TO_FREEZE')
  assert.equal(fs.existsSync(path.join(root, `${ep}/selection-validation-issuance.json`)), false)
  assert.equal(freezeSelectionValidation(opts).status, 'FROZEN')
  const frozen = fs.readFileSync(path.join(root, `${ep}/selection-validation-issuance.json`), 'utf8')
  assert.equal(freezeSelectionValidation(opts).existing, true)
  assert.equal(fs.readFileSync(path.join(root, `${ep}/selection-validation-issuance.json`), 'utf8'), frozen)
})
test('future settlement works without the current full-market scan; pilot never counts as formal', t => {
  const root = fixture(t)
  freezeSelectionValidation({ podcastDir: root, episodeArg: 'ep52', now: new Date('2026-09-06T16:30:00Z') })
  assert.equal(fs.existsSync(path.join(root, 'ep54/biaotai-scan.json')), false)
  const report = buildSelectionValidationReport({ podcastDir: root, episodeArg: 'ep54', now: new Date('2026-09-12T00:00:00Z') })
  assert.equal(report.prospective.cohorts[0].status, 'SETTLED')
  assert.equal(report.prospective.formal_settled_weeks, 0)
  assert.equal(report.prospective.cohorts[1].status, 'MISSING_ISSUANCE')
  assert.equal(report.prospective.cohorts[0].settlement.C[0].removed_hit, 0)
  assert.equal(report.arms.A.descriptive_total_q34.original_n, 12)
  assert.deepEqual(report.prospective.arms.C.by_profile, [])
})
test('exact historical oracle agrees with an independently computed six-week ledger', () => {
  // Fixed expected values were produced by a separate read-only reviewer before this implementation.
  const r = buildSelectionValidationReport({ podcastDir: ROOT, episodeArg: 'ep52' })
  const c = r.arms.C.descriptive_total_q34
  assert.equal(c.original_n, 24)
  assert.equal(c.retained_n, 11)
  assert.equal(c.removed_hit, 5)
  assert.equal(c.removed_miss, 5)
  assert.equal(c.removed_tie, 3)
  assert.equal(c.paired_utility_delta, 0)
  assert.equal(r.population_diagnostic.pre_eligible_n, 3742)
  assert.equal(r.population_diagnostic.complete_n, 3734)
  assert.equal(r.population_diagnostic.unique_stock_n, 810)
  assert.equal(r.population_diagnostic.missing.length, 8)
  assert.deepEqual(r.calls.filter(x => !x.comparable).map(x => x.call_id), ['EP40-3231', 'EP40-6669', 'EP40-2317'])
  assert.deepEqual(r.calls.filter(x => x.quadrant === 4 && x.decisions.C === 'RETAIN').map(x => x.call_id), ['EP42-1303', 'EP44-5434', 'EP46-6515', 'EP50-6515'])
})
test('real CLI writes, checks and fails on artifact tampering in an isolated root', t => {
  const root = fixture(t)
  const run = mode => spawnSync(process.execPath, [TOOL, '--episode', 'ep52', mode, '--podcast-dir', root], { encoding: 'utf8' })
  assert.equal(run('--write').status, 0)
  assert.equal(run('--check').status, 0)
  const r = read(root, 'ep52/selection-validation-report.json'); r.decision.status = 'PROMOTE'; write(root, 'ep52/selection-validation-report.json', r)
  assert.equal(run('--check').status, 1)
  assert.throws(() => buildSelectionValidationReport({ podcastDir: root, episodeArg: '../ep52' }), /invalid episode/)
})
test('pending cohort drift and forged settled envelopes are rejected before the result window', t => {
  const root = fixture(t), opts = { podcastDir: root, episodeArg: 'ep52' }
  freezeSelectionValidation({ ...opts, now: new Date('2026-09-06T16:30:00Z') })
  const issuance = read(root, 'ep52/selection-validation-issuance.json')
  write(root, 'ep52/selection-validation-issuance.json', { ...issuance, status: 'SETTLED', kind: 'WEEKLY' })
  assert.throws(() => buildSelectionValidationReport(opts), /issuance envelope/)
  write(root, 'ep52/selection-validation-issuance.json', issuance)
  const calls = read(root, 'ep52/published-calls.json'); calls.calls.pop(); write(root, 'ep52/published-calls.json', calls)
  assert.throws(() => buildSelectionValidationReport(opts), /frozen decision/)
})
test('Markdown claims cannot drift from the JSON result', t => {
  const root = fixture(t), opts = { podcastDir: root, episodeArg: 'ep52' }
  writeSelectionValidationReport(opts)
  fs.writeFileSync(path.join(root, 'ep52/selection-validation-report.md'), 'PROMOTE ALL THREE CANDIDATES')
  assert.throws(() => verifySelectionValidationReport(opts), /Markdown differs/)
})
test('future outcomes cannot be admitted by just changing a target cutoff', t => {
  const root = fixture(t)
  assert.throws(() => buildSelectionValidationReport({ podcastDir: root, episodeArg: 'ep54', now: new Date('2026-09-07T00:00:00Z') }), /not closed/)
})
test('formal cohorts settle separately from historical and pilot totals; unknown features cannot inflate cadence', t => {
  const root = fixture(t, 2), opts = { podcastDir: root, episodeArg: 'ep54', now: new Date('2026-09-12T00:00:00Z') }
  freezeSelectionValidation(opts)
  const report = buildSelectionValidationReport({ podcastDir: root, episodeArg: 'ep56', now: new Date('2026-09-19T00:00:00Z') })
  assert.equal(report.prospective.formal_settled_weeks, 1)
  assert.equal(report.prospective.formal_divergent_weeks, 1)
  assert.equal(report.arms.A.descriptive_total_q34.original_n, 12)
  assert.equal(report.prospective.arms.C.by_profile.reduce((n, x) => n + x.original_n, 0), 2)

  const incompleteRoot = fixture(t, 2)
  const scan = read(incompleteRoot, 'ep54/biaotai-scan.json'); scan.evidence = []
  write(incompleteRoot, 'ep54/biaotai-scan.json', scan)
  freezeSelectionValidation({ ...opts, podcastDir: incompleteRoot })
  const incomplete = buildSelectionValidationReport({ podcastDir: incompleteRoot, episodeArg: 'ep56', now: new Date('2026-09-19T00:00:00Z') })
  assert.equal(incomplete.prospective.cohorts[1].status, 'INCOMPLETE_FEATURES')
  assert.equal(incomplete.prospective.formal_settled_weeks, 0)
  assert.equal(incomplete.prospective.formal_divergent_weeks, 0)
  assert.equal(incomplete.prospective.cohorts[1].divergent, false)
})
