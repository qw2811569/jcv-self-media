#!/usr/bin/env node
// A small, offline warning-selection experiment. Never writes a public call or verdict.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { fileURLToPath } from 'node:url'
import { confirmedDualMarketClosure } from './lib/market-closure.mjs'

export const POLICY_PATH = 'data/strategy-evaluation/warning-confirmation-shadow-policy-v1.json'
const ROOT = path.resolve(import.meta.dirname, '..')
const SELF = fileURLToPath(import.meta.url)
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const ARMS = ['A', 'B', 'C']
const sha = raw => crypto.createHash('sha256').update(raw).digest('hex')
const stableJson = value => Array.isArray(value) ? `[${value.map(stableJson).join(',')}]`
  : value && typeof value === 'object'
    ? `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`
    : JSON.stringify(value)
const fail = message => { throw new Error(`selection validation: ${message}`) }
const finite = x => typeof x === 'number' && Number.isFinite(x)
const ratio = (a, b) => b ? a / b : null
const mean = xs => xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null
const median = xs => {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b), m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}
const jsonBytes = value => `${JSON.stringify(value, null, 2)}\n`
const object = (x, label) => {
  if (!x || typeof x !== 'object' || Array.isArray(x)) fail(`${label} must be an object`)
  return x
}

export function dateLabel(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}(\([A-Z][a-z]{2}\))?$/.test(value)) fail(`invalid date ${value}`)
  const bare = value.slice(0, 10), d = new Date(`${bare}T00:00:00Z`)
  if (!Number.isFinite(d.getTime()) || d.toISOString().slice(0, 10) !== bare) fail(`invalid calendar date ${value}`)
  const label = `${bare}(${DAYS[d.getUTCDay()]})`
  if (value.length > 10 && value !== label) fail(`weekday mismatch ${value}`)
  return label
}
const dateKey = value => dateLabel(value).slice(0, 10)
function episodeNumber(episodeArg) {
  if (!/^ep[1-9]\d*$/.test(episodeArg)) fail(`invalid episode ${episodeArg}`)
  return Number(episodeArg.slice(2))
}
function localPath(root, relative, { output = false } = {}) {
  if (typeof relative !== 'string' || !relative || path.isAbsolute(relative) || relative.includes('\\') || relative.split('/').some(x => !x || x === '..' || x === '.')) fail(`unsafe path ${relative}`)
  let cursor = fs.realpathSync(root)
  for (const part of relative.split('/')) {
    cursor = path.join(cursor, part)
    if (fs.existsSync(cursor)) {
      if (fs.lstatSync(cursor).isSymbolicLink()) fail(`symlink ${relative}`)
    } else if (!output) fail(`missing source ${relative}`)
  }
  return cursor
}
function sourceReader(root) {
  const cache = new Map(), refs = new Map()
  const read = relative => {
    if (!cache.has(relative)) {
      const raw = fs.readFileSync(localPath(root, relative))
      const value = object(JSON.parse(raw), relative)
      cache.set(relative, value)
      refs.set(relative, { path: relative, sha256: sha(raw) })
    }
    return cache.get(relative)
  }
  return { read, refs }
}
function uniqueMap(rows, key, label) {
  if (!Array.isArray(rows)) fail(`${label} must be an array`)
  const result = new Map()
  for (const row of rows) {
    object(row, label)
    const id = String(row[key] ?? '')
    if (!id || result.has(id)) fail(`duplicate/missing ${key} in ${label}: ${id}`)
    result.set(id, row)
  }
  return result
}
export function validateScanTradingSessions(scan, n) {
  if (scan.metadata?.episode !== n) fail(`scan episode mismatch ep${n}`)
  const m = scan.metadata
  for (const key of ['week_start', 'week_end', 'price_start']) dateLabel(m[key])
  if (!(dateKey(m.price_start) < dateKey(m.week_start) && dateKey(m.week_start) <= dateKey(m.week_end))) fail(`scan date order ep${n}`)
  const startMs = Date.parse(`${dateKey(m.week_start)}T00:00:00Z`)
  const endMs = Date.parse(`${dateKey(m.week_end)}T00:00:00Z`)
  if (new Date(startMs).getUTCDay() !== 1 || new Date(endMs).getUTCDay() !== 5
    || endMs - startMs !== 4 * 86_400_000) fail(`scan week must cover Monday-Friday ep${n}`)
  let baselineMs = startMs - 86_400_000
  while ([0, 6].includes(new Date(baselineMs).getUTCDay())
    || confirmedDualMarketClosure(new Date(baselineMs).toISOString().slice(0, 10))) baselineMs -= 86_400_000
  if (dateKey(m.price_start) !== new Date(baselineMs).toISOString().slice(0, 10)) {
    fail(`scan price_start must be last confirmed trading session before week ep${n}`)
  }
  const sessions = (m.trading_days ?? []).map(dateKey)
  if (!sessions.length || new Set(sessions).size !== sessions.length || !isDeepStrictEqual(sessions, [...sessions].sort())) fail(`scan sessions ep${n}`)
  const weekdays = []
  for (let ms = Date.parse(`${dateKey(m.week_start)}T00:00:00Z`); ms <= Date.parse(`${dateKey(m.week_end)}T00:00:00Z`); ms += 86_400_000) {
    const day = new Date(ms)
    if (day.getUTCDay() !== 0 && day.getUTCDay() !== 6) weekdays.push(day.toISOString().slice(0, 10))
  }
  if (!weekdays.length || weekdays.length > 5) fail(`scan week bounds ep${n}`)
  const calendar = scan.market_calendar
  if (calendar === undefined && weekdays.some(day => confirmedDualMarketClosure(day))) {
    fail(`scan market calendar required for confirmed closure ep${n}`)
  }
  let expected = weekdays
  if (calendar !== undefined) {
    if (calendar?.contract_version !== 'dual-market-session-calendar-v1'
      || calendar.selection_slot_date !== dateKey(m.week_end)
      || !Array.isArray(calendar.observations)) fail(`scan market calendar ep${n}`)
    const payload = { ...calendar }
    delete payload.snapshot_sha256
    if (calendar.snapshot_sha256 !== sha(stableJson(payload))
      || (scan.selection_preflight?.source_hashes?.market_calendar
        && scan.selection_preflight.source_hashes.market_calendar !== calendar.snapshot_sha256)) fail(`scan market calendar SHA ep${n}`)
    const byDate = new Map()
    for (const row of calendar.observations) {
      if (typeof row?.date !== 'string' || byDate.has(row.date)) fail(`scan market calendar duplicate/date ep${n}`)
      byDate.set(row.date, row)
    }
    expected = weekdays.filter(day => {
      const row = byDate.get(day)
      // Thursday trial witness uses independently verified Friday closure,
      // not a future empty-quote response. Recheck the caller claim against
      // this consumer's dual-market authority before accepting pinned replay.
      if (n >= 62 && row?.status === 'VERIFIED_CLOSED_ADVANCE') {
        const closure = confirmedDualMarketClosure(day)
        if (day !== dateKey(m.week_end) || !closure
          || row.proof !== 'caller_independently_verified_dual_market_closure'
          || row.last_complete_session !== closure.last_complete_session
          || calendar.market_as_of_date !== closure.last_complete_session) fail(`scan advance closure authority ep${n}`)
        return false
      }
      if (!row || !['COMPLETE', 'CLOSED'].includes(row.status)
        || !/^[a-f0-9]{64}$/u.test(row.twse_source_sha256)
        || !/^[a-f0-9]{64}$/u.test(row.tpex_source_sha256)) fail(`scan market calendar missing/invalid ${day} ep${n}`)
      if (row.status === 'CLOSED' && !confirmedDualMarketClosure(day)) {
        fail(`scan market calendar unconfirmed dual-market closure ${day} ep${n}`)
      }
      if (row.status === 'COMPLETE' && confirmedDualMarketClosure(day)) {
        fail(`scan market calendar lists confirmed dual-market closure as trading ${day} ep${n}`)
      }
      return row.status === 'COMPLETE'
    })
    if (calendar.market_as_of_date !== expected.at(-1)) fail(`scan market calendar as-of ep${n}`)
  }
  if (!isDeepStrictEqual(sessions, expected)) fail(`scan sessions ep${n}: expected ${expected.join(',')}, actual ${sessions.join(',')}`)
  return sessions
}
export function outcomeBaselineFromSelectionScan(scan, n) {
  // week_end 仍是星期五的選股槽位；遇到週五休市，實際價格基準是該週最後交易日。
  return validateScanTradingSessions(scan, n).at(-1)
}
function validateScan(scan, n) {
  validateScanTradingSessions(scan, n)
  return uniqueMap(scan.evidence, 'stock_id', `ep${n} evidence`)
}
export function eventReturn(row) {
  const p = row?.price
  if (!p || !Array.isArray(p.corporate_actions)) return null
  const x = p.corporate_actions.length ? p.adjusted_return_pct : p.raw_return_pct
  return finite(x) ? x : null
}
function feature(row) {
  const ret = eventReturn(row), excess = row?.metrics?.excess_pct_points
  const benchmark = row?.benchmark?.name
  return {
    prior_return_pct: ret,
    prior_excess_price_index_pp: finite(excess) ? excess : null,
    market: row?.market ?? null,
    benchmark_name: typeof benchmark === 'string' && benchmark ? benchmark : null,
    benchmark_basis: typeof benchmark === 'string' && /價指數|FMTQIK|tradingIndex/.test(benchmark) ? 'price_index' : 'unknown',
    return_basis: row?.price?.corporate_actions?.length ? 'corporate_action_adjusted' : 'raw_no_corporate_action',
  }
}
export function armDecision(q, f, arm) {
  if (![2, 3, 4].includes(q) || !ARMS.includes(arm)) fail('invalid quadrant/arm')
  if (arm === 'A' || q === 2) return 'RETAIN'
  if (!finite(f.prior_return_pct)) return 'UNKNOWN_FEATURE'
  if (f.prior_return_pct > 0) return 'RESEARCH_NEEDED'
  if (arm === 'B') return 'RETAIN'
  if (!finite(f.prior_excess_price_index_pp) || !['上市', '上櫃'].includes(f.market) || f.benchmark_basis !== 'price_index') return 'UNKNOWN_FEATURE'
  return f.prior_excess_price_index_pp <= 0 ? 'RETAIN' : 'RESEARCH_NEEDED'
}
export function verdictValue(verdict) {
  if (['中', '大中'].includes(verdict)) return 1
  if (verdict === '失準') return -1
  if (verdict === '平手') return 0
  return null
}
function callsProjection(calls, contracts, scan) {
  const n = episodeNumber(String(calls.episode).toLowerCase())
  if (String(contracts.episode).toLowerCase() !== `ep${n}`) fail('contracts episode mismatch')
  const byId = validateScan(scan, n)
  const callMap = uniqueMap(calls.calls, 'call_id', 'calls')
  const contractMap = uniqueMap(contracts.contracts, 'call_id', 'contracts')
  const window = { start: dateLabel(calls.window?.start), end: dateLabel(calls.window?.end) }
  if (dateKey(window.start) <= dateKey(scan.metadata.week_end) || dateKey(window.end) < dateKey(window.start)) fail('forecast window overlaps feature window')
  const rows = []
  for (const call of callMap.values()) {
    if (call.scored !== true || ![2, 3, 4].includes(call.quadrant)) continue
    const c = contractMap.get(call.call_id)
    const profile = c?.contract_profile
    if (!profile || (c.code !== undefined && String(c.code) !== String(call.code))) fail(`missing/mismatched contract ${call.call_id}`)
    const source = byId.get(String(call.code))
    const f = feature(source)
    rows.push({
      call_id: call.call_id, code: String(call.code), name: call.name, quadrant: call.quadrant,
      issuance_profile: profile, issuance_contract: c,
      profile_snapshot: contracts.profile_snapshots?.[profile] ?? null,
      feature: f,
      decisions: Object.fromEntries(ARMS.map(a => [a, armDecision(call.quadrant, f, a)])),
    })
  }
  return { episode: `ep${n}`, window, rule_version: scan.metadata.rule_version ?? 'unknown', calls: rows }
}
export function summarizeCalls(rows, arm = 'C', silenceCost = 0) {
  const eligible = rows.filter(x => x.comparable === true && verdictValue(x.baseline_verdict) !== null)
  const known = eligible.filter(x => x.decisions[arm] !== 'UNKNOWN_FEATURE')
  const retained = known.filter(x => x.decisions[arm] === 'RETAIN')
  const omitted = known.filter(x => x.decisions[arm] === 'RESEARCH_NEEDED')
  const count = (xs, v) => xs.filter(x => verdictValue(x.baseline_verdict) === v).length
  const baseline = known.reduce((sum, x) => sum + verdictValue(x.baseline_verdict), 0)
  const candidate = retained.reduce((sum, x) => sum + verdictValue(x.baseline_verdict), 0) - silenceCost * omitted.length
  return {
    original_n: rows.length, comparable_n: eligible.length, known_n: known.length,
    unknown_n: eligible.length - known.length, retained_n: retained.length, abstained_n: omitted.length,
    baseline_hit: count(known, 1), baseline_miss: count(known, -1), baseline_tie: count(known, 0),
    retained_hit: count(retained, 1), retained_miss: count(retained, -1), retained_tie: count(retained, 0),
    removed_hit: count(omitted, 1), removed_miss: count(omitted, -1), removed_tie: count(omitted, 0),
    coverage: ratio(retained.length, eligible.length),
    retained_hit_rate_including_ties: ratio(count(retained, 1), retained.length),
    baseline_utility_sum: baseline, candidate_utility_sum: candidate,
    paired_utility_delta: candidate - baseline,
    delta_per_original_comparable_call: ratio(candidate - baseline, eligible.length),
    abstention_cost: silenceCost,
  }
}
function grouped(rows, keyFn, arm) {
  const groups = new Map()
  for (const row of rows) {
    const key = keyFn(row)
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(row)
  }
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b, 'en')).map(([key, entries]) => ({ key, ...summarizeCalls(entries, arm) }))
}
function weeklyUncertainty(groups) {
  const xs = groups.map(x => x.delta_per_original_comparable_call).filter(finite)
  const m = mean(xs)
  const se = xs.length > 1 ? Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1) / xs.length) : null
  return { weeks: xs.length, mean_delta: m, median_delta: median(xs), weekly_standard_error: se,
    leave_one_week_out_means: xs.map((_, i) => mean(xs.filter((__, j) => i !== j))),
    inference: 'descriptive_only; small dependent week clusters, mixed rule/profile versions, no superiority test' }
}
function publicationTiming(calls) {
  if (!calls.published_at) return 'PUBLICATION_UNVERIFIED'
  const stamp = String(calls.published_at).replace(' ', 'T')
  const zoned = /Z$|[+-]\d{2}:\d{2}$/.test(stamp) ? stamp : `${stamp}+08:00`
  const time = Date.parse(zoned)
  if (!Number.isFinite(time)) return 'PUBLICATION_TIME_UNKNOWN'
  return time < Date.parse(`${dateKey(calls.window.start)}T09:00:00+08:00`) ? 'RECORDED_BEFORE_WINDOW_NOT_EXTERNALLY_REVERIFIED' : 'PUBLISHED_AFTER_WINDOW_OPEN'
}
function loadPolicy(read) {
  const p = read(POLICY_PATH)
  if (p.schema_version !== 'warning-confirmation-shadow/v1' || p.promotion?.automatic !== false || p.freeze?.retroactive !== false || p.parameter_search !== 'forbidden') fail('policy identity/safety drift')
  if (!isDeepStrictEqual(p.utility, { hit: 1, miss: -1, tie: 0, abstain: 0 }) || !isDeepStrictEqual(p.historical_source_episodes, [40, 42, 44, 46, 48, 50]) || p.effective_episode !== 54 || p.pilot_episode !== 52) fail('policy requires a new implementation/version')
  return p
}
function validateIssuance(issuance, { n, policyRef, projection }) {
  const expectedKind = n === 52 ? 'PILOT' : 'WEEKLY'
  const expectedSequence = n === 52 ? 0 : (n - 54) / 2 + 1
  if (issuance.schema_version !== 'warning-confirmation-issuance/v1' || issuance.episode !== `ep${n}` || issuance.kind !== expectedKind || issuance.sequence !== expectedSequence || !['FROZEN', 'MISSED_ISSUANCE'].includes(issuance.status)) fail(`ep${n} invalid issuance envelope/status/kind`)
  if (!isDeepStrictEqual(issuance.policy_ref, policyRef) || !isDeepStrictEqual(issuance.projection, projection) || issuance.decision_sha256 !== sha(jsonBytes(projection))) fail(`ep${n} frozen decision/policy drift`)
  const stamped = Date.parse(issuance.frozen_at), deadline = Date.parse(`${dateKey(projection.window.start)}T09:00:00+08:00`)
  if (!Number.isFinite(stamped) || (issuance.status === 'FROZEN') !== (stamped < deadline)) fail(`ep${n} issuance status/clock mismatch`)
}
function writeJson(root, relative, value, exclusive = false) {
  const target = localPath(root, relative, { output: true })
  fs.mkdirSync(path.dirname(target), { recursive: true })
  const bytes = jsonBytes(value)
  if (!exclusive && fs.existsSync(target) && fs.readFileSync(target, 'utf8') === bytes) return
  fs.writeFileSync(target, bytes, { flag: exclusive ? 'wx' : 'w' })
}

export function freezeSelectionValidation({ podcastDir = ROOT, episodeArg, now = new Date(), previewCalls = null }) {
  const n = episodeNumber(episodeArg), { read, refs } = sourceReader(podcastDir), policy = loadPolicy(read)
  if (n < policy.effective_episode && n !== policy.pilot_episode) return { status: 'LEGACY_NOT_ENROLLED' }
  if (n % 2 !== 0) fail('warning issuance requires a Friday episode, not a midweek episode')
  const relative = `${episodeArg}/selection-validation-issuance.json`
  const scan = read(`${episodeArg}/biaotai-scan.json`)
  const projection = callsProjection(previewCalls ?? read(`${episodeArg}/published-calls.json`), read(`${episodeArg}/forecast-contracts.json`), scan)
  const policyRef = refs.get(POLICY_PATH), decisionHash = sha(jsonBytes(projection))
  const stamp = now instanceof Date ? now : new Date(now)
  if (!Number.isFinite(stamp.getTime())) fail('invalid freeze clock')
  if (fs.existsSync(path.join(podcastDir, relative))) {
    const existing = read(relative)
    validateIssuance(existing, { n, policyRef, projection })
    return { status: existing.status, existing: true }
  }
  if (previewCalls !== null) return { status: 'READY_TO_FREEZE', preview: true }
  const status = stamp.getTime() < Date.parse(`${dateKey(projection.window.start)}T09:00:00+08:00`) ? 'FROZEN' : 'MISSED_ISSUANCE'
  const issuance = {
    schema_version: 'warning-confirmation-issuance/v1', episode: episodeArg,
    kind: n === policy.pilot_episode ? 'PILOT' : 'WEEKLY',
    sequence: n === policy.pilot_episode ? 0 : (n - policy.effective_episode) / 2 + 1,
    status, frozen_at: stamp.toISOString(), policy_ref: policyRef,
    decision_sha256: decisionHash, projection,
    source_refs_at_freeze: [...refs.values()],
    publication: 'internal shadow only; does not establish public publication',
  }
  writeJson(podcastDir, relative, issuance, true)
  return { status, existing: false }
}

export function buildSelectionValidationReport({ podcastDir = ROOT, episodeArg, now = new Date() }) {
  const target = episodeNumber(episodeArg), { read, refs } = sourceReader(podcastDir), policy = loadPolicy(read)
  if (target < 52) fail('validation reports begin at ep52')
  if (target % 2 !== 0) fail('warning report requires a Friday episode')
  // Recording already has the original-call reveal. Do not wait for this week's full-market T86 scan.
  const reveal = read(`${episodeArg}/reveal-scan-contract.json`)
  const cutoff = dateKey(reveal.meta?.resolved_end), allCalls = [], population = [], gaps = [], weeks = []
  if (dateKey(reveal.meta?.observation_window?.end) !== cutoff) fail('reveal cutoff mismatch')
  if (Date.parse(`${cutoff}T13:30:00+08:00`) > new Date(now).getTime()) fail('outcome market session is not closed yet')
  const sourceEpisodes = [...policy.historical_source_episodes]
  for (let n = 52; n < target; n += 2) sourceEpisodes.push(n)
  for (const n of sourceEpisodes) {
    const ep = `ep${n}`, out = `ep${n + 2}`
    const scan = read(`${ep}/biaotai-scan.json`)
    const preMap = validateScan(scan, n)
    const historical = policy.historical_source_episodes.includes(n)
    const post = historical ? read(`${out}/biaotai-scan.json`) : null
    const postMap = post ? validateScan(post, n + 2) : new Map()
    const callSource = read(`${ep}/published-calls.json`), contracts = read(`${ep}/forecast-contracts.json`)
    const projection = callsProjection(callSource, contracts, scan)
    const outcomeWindow = post ? { start: post.metadata.week_start, end: post.metadata.week_end, baseline: post.metadata.price_start }
      : (() => { const r = read(`${out}/reveal-scan-contract.json`).meta; return { ...r.observation_window, baseline: r.price_window.start } })()
    if (dateKey(outcomeWindow.baseline) !== outcomeBaselineFromSelectionScan(scan, n) || dateKey(outcomeWindow.end) > cutoff) fail(`window chain/cutoff ${ep}`)
    if (dateKey(projection.window.start) !== dateKey(outcomeWindow.start) || dateKey(projection.window.end) !== dateKey(outcomeWindow.end)) fail(`call/outcome window mismatch ${ep}`)
    const verdicts = read(`${out}/verdicts.computed.json`)
    if (verdicts.parent_population !== `${ep}/published-calls.json`) fail(`verdict parent mismatch ${out}`)
    const resultMap = uniqueMap(verdicts.results, 'call_id', `${out} results`)
    let eligibleN = 0, completeN = 0
    for (const pre of preMap.values()) {
      if (!historical) break
      if (!['liquidity_at_least_50m', 'close_at_least_5', 'corporate_action_verified'].every(k => pre.gates?.[k] === true)) continue
      eligibleN++
      const f = feature(pre), after = postMap.get(String(pre.stock_id)), next = eventReturn(after)
      if (!finite(f.prior_return_pct) || !finite(next)) {
        gaps.push({ episode: ep, code: String(pre.stock_id), reason: !after ? 'MISSING_OUTCOME_ROW' : 'MISSING_VALID_RETURN' })
        continue
      }
      completeN++
      const foreign = pre.metrics?.foreign_lots, trust = pre.metrics?.trust_lots
      const signal = !finite(foreign) || !finite(trust) ? 'unknown_flow' : foreign > 0 && trust > 0 ? 'dual_buy' : foreign < 0 && trust < 0 ? 'dual_sell' : foreign * trust < 0 ? 'divergence' : 'other'
      population.push({ episode: ep, code: String(pre.stock_id), signal, prior_positive: f.prior_return_pct > 0, next_return_pct: next })
    }
    weeks.push({ source_episode: ep, outcome_episode: out, feature_end: dateLabel(scan.metadata.week_end), outcome_start: dateLabel(outcomeWindow.start), outcome_end: dateLabel(outcomeWindow.end), rule_version: projection.rule_version, pre_eligible_n: historical ? eligibleN : null, complete_n: historical ? completeN : null, missing_n: historical ? eligibleN - completeN : null, full_market_scope: historical ? 'fixed_historical_diagnostic' : 'not_required_for_call_settlement', publication_timing: publicationTiming(callSource) })
    for (const call of projection.calls) {
      const result = resultMap.get(call.call_id)
      if (result && (String(result.code) !== call.code || result.quadrant !== call.quadrant)) fail(`result identity mismatch ${call.call_id}`)
      const resultProfile = result?.issuance_profile ?? result?.profile
      const baseline = result?.baseline_verdict ?? result?.verdict ?? null
      const reason = !result ? 'MISSING_RESULT' : resultProfile !== call.issuance_profile ? 'ISSUANCE_PROFILE_MISMATCH' : verdictValue(baseline) === null ? 'UNRESOLVED_VERDICT' : null
      allCalls.push({ ...call, source_episode: ep, outcome_episode: out, rule_version: projection.rule_version,
        predictor_axis: { B: 'prior_individual_event_aware_weekly_return', C_additional: 'prior_same_market_price_index_excess', benchmark_name: call.feature.benchmark_name, benchmark_basis: call.feature.benchmark_basis, market: call.feature.market },
        outcome_axis: { metric: call.profile_snapshot?.threshold?.metric ?? call.profile_snapshot?.stage_b_threshold?.metric ?? 'see_original_contract', profile: call.issuance_profile },
        axis_identity: false,
        benchmark_market_match: call.quadrant === 4 && /@3$/.test(call.issuance_profile) ? null : call.feature.market === '上市',
        baseline_verdict: baseline, final_verdict: result?.verdict ?? null, result_issuance_profile: resultProfile ?? null,
        comparable: reason === null, exclusion_reason: reason,
        outcome_total_return_pct: result?.metric_values?.individual_total_return_adjusted_pct ?? result?.individual_return_pct ?? null,
        outcome_metric_values: result?.metric_values ?? null, publication_timing: publicationTiming(callSource) })
    }
  }
  const groups = new Map()
  for (const row of population) {
    const key = `${row.signal}/${row.prior_positive ? 'prior_up' : 'prior_flat_or_down'}`
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(row)
  }
  const marketDiagnostics = [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([key, rows]) => ({
    key, n: rows.length, next_gt_10_n: rows.filter(x => x.next_return_pct > 10).length,
    next_negative_n: rows.filter(x => x.next_return_pct < 0).length,
    mean_next_return_pct: mean(rows.map(x => x.next_return_pct)), median_next_return_pct: median(rows.map(x => x.next_return_pct)),
    interpretation: 'all pre-eligible scanner rows with known outcomes; not a nominated strategy or independent samples',
  }))
  const forward = []
  for (let n = 52; n <= target; n += 2) {
    const relative = `ep${n}/selection-validation-issuance.json`
    if (!fs.existsSync(path.join(podcastDir, relative))) {
      forward.push({ episode: `ep${n}`, status: n === 52 ? 'PILOT_NOT_CAPTURED' : 'MISSING_ISSUANCE', kind: n === 52 ? 'PILOT' : 'WEEKLY' })
      continue
    }
    const issuance = read(relative)
    const fresh = callsProjection(read(`ep${n}/published-calls.json`), read(`ep${n}/forecast-contracts.json`), read(`ep${n}/biaotai-scan.json`))
    validateIssuance(issuance, { n, policyRef: refs.get(POLICY_PATH), projection: fresh })
    const closed = dateKey(issuance.projection.window.end) <= cutoff
    const outcomeCalls = allCalls.filter(x => x.source_episode === `ep${n}`)
    const featuresComplete = issuance.projection.calls.every(x => ARMS.every(a => x.decisions[a] !== 'UNKNOWN_FEATURE'))
    forward.push({ episode: `ep${n}`, kind: issuance.kind, frozen_at: issuance.frozen_at, window: issuance.projection.window,
      status: issuance.status !== 'FROZEN' ? issuance.status : !featuresComplete ? 'INCOMPLETE_FEATURES' : closed ? (outcomeCalls.length === issuance.projection.calls.length && outcomeCalls.every(x => x.comparable) ? 'SETTLED' : 'INCOMPLETE_SETTLEMENT') : 'PENDING_WINDOW',
      divergent: issuance.projection.calls.some(x => x.quadrant >= 3 && x.decisions.C !== 'UNKNOWN_FEATURE' && x.decisions.C !== x.decisions.A),
      settlement: closed && issuance.status === 'FROZEN' ? Object.fromEntries(ARMS.map(a => [a, grouped(outcomeCalls, x => `Q${x.quadrant}/${x.issuance_profile}`, a)])) : null })
  }
  const historicalCalls = allCalls.filter(x => policy.historical_source_episodes.includes(episodeNumber(x.source_episode)))
  const arms = Object.fromEntries(ARMS.map(arm => {
    const q34 = historicalCalls.filter(x => [3, 4].includes(x.quadrant)), byWeek = grouped(q34, x => x.source_episode, arm)
    return [arm, {
      descriptive_total_q34: summarizeCalls(q34, arm),
      by_quadrant: grouped(historicalCalls, x => `Q${x.quadrant}`, arm),
      by_profile: grouped(historicalCalls, x => `Q${x.quadrant}/${x.issuance_profile}`, arm),
      by_rule_and_profile: grouped(historicalCalls, x => `${x.rule_version}/Q${x.quadrant}/${x.issuance_profile}`, arm),
      by_week: byWeek, uncertainty: weeklyUncertainty(byWeek),
      silence_cost_sensitivity: policy.silence_cost_sensitivity.map(cost => summarizeCalls(q34, arm, cost)),
    }]
  }))
  const formal = forward.filter(x => x.kind === 'WEEKLY' && x.status === 'SETTLED')
  const formalEpisodes = new Set(formal.map(x => x.episode))
  const prospectiveCalls = allCalls.filter(x => formalEpisodes.has(x.source_episode))
  const refList = [...refs.values()].sort((a, b) => a.path.localeCompare(b.path, 'en'))
  return {
    schema_version: 'selection-validation-report/v1', episode: episodeArg, market_outcomes_through: dateLabel(cutoff),
    policy_ref: refs.get(POLICY_PATH), implementation_sha256: sha(fs.readFileSync(SELF)), source_refs: refList,
    method: { historical: 'RETROSPECTIVE_EXPLORATORY', candidate_arms_tested: ['B', 'C'], threshold_search: false,
      utility: policy.utility, denominator: policy.denominator, benchmark: policy.return_limits,
      public_score_changed: false, original_profiles_preserved: true, transaction_backtest: false },
    weeks, calls: allCalls, arms,
    population_diagnostic: { pre_eligible_n: weeks.reduce((s, x) => s + x.pre_eligible_n, 0), complete_n: population.length,
      unique_stock_n: new Set(population.map(x => x.code)).size, missing: gaps, groups: marketDiagnostics,
      scope: 'historical scanner common gates; not a freshly reconstructed full-market ordinary-share universe; no sector taxonomy or winner-picked controls' },
    prospective: { cohorts: forward, formal_settled_weeks: formal.length, formal_divergent_weeks: formal.filter(x => x.divergent).length,
      arms: Object.fromEntries(ARMS.map(a => [a, {
        by_profile: grouped(prospectiveCalls, x => `Q${x.quadrant}/${x.issuance_profile}`, a),
        by_week_and_profile: grouped(prospectiveCalls, x => `${x.source_episode}/Q${x.quadrant}/${x.issuance_profile}`, a),
      }])),
      performance_claim_allowed: false, automatic_promotion: false },
    decision: { status: 'DO_NOT_PROMOTE',
      candidate_dispositions: Object.fromEntries(['B', 'C'].map(a => [a,
        arms[a].descriptive_total_q34.paired_utility_delta <= 0 || (arms[a].descriptive_total_q34.coverage ?? 0) < policy.promotion.minimum_coverage
          ? 'REJECT_FOR_LIVE_ADOPTION' : 'SHADOW_ONLY_NOT_CONFIRMED'])),
      rationale: 'Historical evidence only; examine lost correct warnings, profiles, coverage and week dependence. Future review conditions and independent approval still required.',
      next_action: 'Use failed warnings and counterexamples in next research; keep four quadrants and frozen calls; do not automatically convert flow labels into a direction claim.' },
    limitations: [
      'Outcome labels are archived baseline_verdict/verdict records, not a fresh execution or authority certification of compute-verdicts; legacy adjudication gaps require separate review.',
      'Historical rules, publication times and Q4 profiles differ; pooled totals are descriptive accounting, not one homogeneous strategy.',
      'Missing outcomes remain in the coverage ledger; no missing row is assigned zero return.',
      'Later post-result rulings are shown separately; diagnostics use baseline_verdict when present.',
      'Predictor relative return uses the original market price index; outcome uses the original issuance profile, possibly a different total-return benchmark.',
      'Policy was chosen after observing prior failures. No historical week is a clean out-of-sample test.',
      'Immutable local timestamp and hash are audit aids, not an independent trusted timestamp or proof of public publication.',
    ],
  }
}

export function renderSelectionValidationReport(report) {
  const lines = [`# 選股驗證：${report.episode.toUpperCase()}`, '', `已完成結果截至 ${report.market_outcomes_through}。結論：**新濾網不升為正式選股規則**。`, '',
    '原四象限、原始預測與成績保持原樣。以下是歷史探索性比較，未宣稱勝率提升。', '',
    '| Q3/Q4 警告實驗 | 原始可比筆數 | 保留警告 | 移除正確警告 | 避免錯誤警告 | 淨效用差 | 覆蓋率 |', '|---|---:|---:|---:|---:|---:|---:|']
  for (const a of ARMS) {
    const s = report.arms[a].descriptive_total_q34
    lines.push(`| ${a} ${a === 'A' ? '原規則' : a === 'B' ? '先前個股漲跌確認' : '再加原市場相對強弱'} | ${s.comparable_n} | ${s.retained_n} | ${s.removed_hit} | ${s.removed_miss} | ${s.paired_utility_delta} | ${s.coverage === null ? '—' : (s.coverage * 100).toFixed(1) + '%'} |`)
  }
  lines.push('', '效用：原警告命中 +1、失準 −1、平手與主動暫緩 0；分母保留全部原可比 calls。另列沉默成本 0.25／0.5 敏感度。這是警告品質的假說衡量，並非投資損益。', '', '## 實際研究決策', '',
    '- 原有法人流向／分歧標籤仍可描述籌碼；要推導下週方向，須有價格承接、事件及同業證據。',
    '- B、C 均保留反例與代價，不因保留組勝率好看就採用。下週仍保留四象限，不補假買進或放空訊號。',
    '- Q2 單獨復盤已發動股票的延續／反轉，沒有修改其原契約；Q1 沿用獨立研究主線。', '',
    '## 哪些地方值得帶回下週研究', '',
    '| 象限與原始判定尺 | 原筆數 | 契約可比 | 命中 | 失準 | 平手 |', '|---|---:|---:|---:|---:|---:|')
  for (const s of report.arms.A.by_profile) lines.push(`| ${s.key} | ${s.original_n} | ${s.comparable_n} | ${s.baseline_hit} | ${s.baseline_miss} | ${s.baseline_tie} |`)
  lines.push('', '不同 profile 不合併成單一策略勝率。Q2 的問題是「已發動」如何區分延續與轉弱；Q3 的問題是雙賣後價格是否真的失去承接；Q4 的問題是法人分歧是否只是換手。每次研究須提出下一週的具名事件、價格與同業反證，不能只重述籌碼標籤。', '',
    '| 歷史全母體訊號／前週價格 | stock-week | 次週漲逾10% | 次週下跌 | 次週平均／中位報酬 |', '|---|---:|---:|---:|---:|')
  for (const g of report.population_diagnostic.groups.filter(x => !x.key.startsWith('other/') && !x.key.startsWith('unknown_flow/'))) lines.push(`| ${g.key} | ${g.n} | ${g.next_gt_10_n} | ${g.next_negative_n} | ${g.mean_next_return_pct.toFixed(2)}%／${g.median_next_return_pct.toFixed(2)}% |`)
  lines.push('', '這張表涵蓋前週就合格的母體，依同一股票的下一完整收盤週觀察；不是事後挑飆股。它只提供研究反例與問題，不代表買進組合，也沒有證明法人行為造成價格變化。', '', '## 六週及後續資料覆蓋', '',
    '| 來源→結果 | 結果週末 | 規則 | 事前合格 | 結果齊全 | 缺漏 | 發布時間證據 |', '|---|---|---|---:|---:|---:|---|')
  for (const w of report.weeks) lines.push(`| ${w.source_episode}→${w.outcome_episode} | ${w.outcome_end} | ${w.rule_version} | ${w.pre_eligible_n ?? '—'} | ${w.complete_n ?? '—'} | ${w.missing_n ?? '—'} | ${w.publication_timing} |`)
  lines.push('', `全母體診斷固定六週，共 ${report.population_diagnostic.complete_n} 個結果齊全 stock-week，${report.population_diagnostic.unique_stock_n} 檔不重複股票；不能把股票筆數當獨立週樣本。原 calls 另持續逐週結算。`, '', '## 原始契約異常與缺漏', '')
  for (const c of report.calls.filter(x => !x.comparable)) lines.push(`- ${c.call_id}：${c.exclusion_reason}；原 ${c.issuance_profile}，結果 ${c.result_issuance_profile}。保留紀錄、排除可比摘要，原公開成績不回改。`)
  for (const g of report.population_diagnostic.missing) lines.push(`- ${g.episode} ${g.code}：${g.reason}。`)
  lines.push('', '## 真正事前追蹤', '')
  for (const c of report.prospective.cohorts) lines.push(`- ${c.episode} ${c.kind}：${c.status}；${c.window ? `${c.window.start} 至 ${c.window.end}` : '尚無凍結窗口'}；${c.divergent === true ? '兩臂有差異' : '尚無已驗差異'}。`)
  lines.push('', 'EP52 是管線 pilot；EP54 起正式逐週記錄。過窗漏發明列 MISSED，空手與漏發分開。滿足 20 個正式週、8 個差異週等條件才可送審，仍須分象限／profile 的前瞻證據及雙模型、主持人裁決。此刻不宣稱完成未來績效驗證。', '',
    '逐筆來源 SHA、各象限、原 profile、版本、每週效用、敏感度與全母體動能分組見同名 JSON。', '',
    '重播使用存檔的原始 verdict／baseline_verdict；不等於重新認證全部歷史裁決。舊契約的授權缺口須另列稽核，不能回填成當時已有授權。', '',
    '[方法參考：Bailey 等人的回測過度擬合研究](https://www.davidhbailey.com/dhbpapers/overfitting.pdf)。只固定 B/C 兩個候選，不反覆調參數挑贏家。', '')
  return lines.join('\n')
}
export function writeSelectionValidationReport({ podcastDir = ROOT, episodeArg, now }) {
  const report = buildSelectionValidationReport({ podcastDir, episodeArg, now })
  writeJson(podcastDir, `${episodeArg}/selection-validation-report.json`, report)
  fs.writeFileSync(localPath(podcastDir, `${episodeArg}/selection-validation-report.md`, { output: true }), renderSelectionValidationReport(report))
  return report
}
export function verifySelectionValidationReport({ podcastDir = ROOT, episodeArg, now }) {
  const file = localPath(podcastDir, `${episodeArg}/selection-validation-report.json`)
  const actual = JSON.parse(fs.readFileSync(file, 'utf8'))
  const expected = buildSelectionValidationReport({ podcastDir, episodeArg, now })
  if (!isDeepStrictEqual(actual, expected)) fail('report differs from current source replay; regenerate before handoff')
  const markdown = fs.readFileSync(localPath(podcastDir, `${episodeArg}/selection-validation-report.md`), 'utf8')
  if (markdown !== renderSelectionValidationReport(actual)) fail('report Markdown differs from verified JSON')
  return { report: actual, sourceRefs: actual.source_refs }
}
export function main(argv = process.argv.slice(2)) {
  const opts = { podcastDir: ROOT }, seen = new Set()
  try {
    for (let i = 0; i < argv.length; i++) {
      const arg = argv[i]
      if (seen.has(arg)) fail(`duplicate option ${arg}`)
      seen.add(arg)
      if (['--write', '--check', '--freeze'].includes(arg)) { opts.mode = arg; continue }
      if (!['--episode', '--podcast-dir'].includes(arg) || !argv[i + 1] || argv[i + 1].startsWith('--')) fail(`invalid option ${arg}`)
      opts[arg === '--episode' ? 'episodeArg' : 'podcastDir'] = argv[++i]
    }
    if (['--write', '--check', '--freeze'].filter(x => seen.has(x)).length !== 1) fail('choose exactly one --write/--check/--freeze')
    episodeNumber(opts.episodeArg)
    const result = opts.mode === '--freeze' ? freezeSelectionValidation(opts) : opts.mode === '--check' ? verifySelectionValidationReport(opts).report : writeSelectionValidationReport(opts)
    console.log(`SELECTION_VALIDATION_PASS ${opts.episodeArg} ${result.status ?? result.decision.status}`)
    return 0
  } catch (error) { console.error(`SELECTION_VALIDATION_BLOCKED ${error.message}`); return 1 }
}
if (process.argv[1] && path.resolve(process.argv[1]) === SELF) process.exitCode = main()
