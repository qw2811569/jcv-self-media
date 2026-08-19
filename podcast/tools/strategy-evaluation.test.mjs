import assert from 'node:assert/strict'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { spawn, spawnSync } from 'node:child_process'
import test from 'node:test'

import {
  EXPERIMENT_ID,
  EXPERIMENT_VERSION,
  INDEX_VERSION,
  OUTCOME_VERSION,
  REPORT_METRIC_KEYS,
  adaptUnionReceipt,
  parseLedger,
  sha256Object,
  sha256Text,
  stableJson,
} from './lib/strategy-evaluation.mjs'
import { internalTestMain as checkInternalTestMain } from './check-strategy-evaluation.mjs'
import { internalTestMain as reportInternalTestMain } from './report-strategy-evaluation.mjs'
import { internalTestMain as settleInternalTestMain } from './settle-strategy-evaluation.mjs'

const TOOL_DIR = dirname(fileURLToPath(import.meta.url))
const SETTLE = join(TOOL_DIR, 'settle-strategy-evaluation.mjs')
const REPORT = join(TOOL_DIR, 'report-strategy-evaluation.mjs')
const CHECK = join(TOOL_DIR, 'check-strategy-evaluation.mjs')
const INTERNAL_DRIVER = join(TOOL_DIR, 'strategy-evaluation-internal.test-driver.mjs')
const LOOP_LIB = join(TOOL_DIR, 'lib', 'strategy-evaluation-loop.mjs')
const H = (seed) => sha256Text(seed)
const INTERNAL_MAINS = new Map([
  [SETTLE, settleInternalTestMain],
  [REPORT, reportInternalTestMain],
  [CHECK, checkInternalTestMain],
])

function run(script, args) {
  const main = INTERNAL_MAINS.get(script)
  if (!main) return spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' })
  let stdout = ''
  let stderr = ''
  const stdoutWrite = process.stdout.write
  const stderrWrite = process.stderr.write
  process.stdout.write = (chunk) => { stdout += String(chunk); return true }
  process.stderr.write = (chunk) => { stderr += String(chunk); return true }
  try {
    return { status: main(args), stdout, stderr }
  } finally {
    process.stdout.write = stdoutWrite
    process.stderr.write = stderrWrite
  }
}

function runAsync(script, args) {
  return new Promise((resolveResult) => {
    const source = [
      `import { internalTestMain } from ${JSON.stringify(pathToFileURL(script).href)}`,
      `process.exitCode = internalTestMain(${JSON.stringify(args)})`,
    ].join('\n')
    const child = spawn(
      process.execPath,
      ['--input-type=module', '--eval', source],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    )
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk) => { stdout += chunk })
    child.stderr.on('data', (chunk) => { stderr += chunk })
    child.on('close', (status) => resolveResult({ status, stdout, stderr }))
  })
}

function pinned(dir, name, value) {
  const raw = `${stableJson(value)}\n`
  const path = join(dir, name)
  writeFileSync(path, raw)
  return { path: basename(path), sha256: sha256Text(raw) }
}

function pinnedRaw(dir, name, value) {
  const raw = `${stableJson(value)}\n`
  const digest = sha256Text(raw)
  const path = join(dir, `${digest}.json`)
  writeFileSync(path, raw)
  return { path: basename(path), sha256: digest }
}

function makeReceipt({
  week = '2026-08-14',
  live = ['1001', '1002', '1003'],
  shadow = ['1003', '1001', '1002'],
  statuses = {},
  ownerExcluded = false,
} = {}) {
  const episode = ownerExcluded ? 46 : 48
  const ownerOverrideExclusion = {
    episode: `EP${episode}`,
    owner_override_episode: 'EP46',
    owner_override_counts_toward_validation: false,
    excluded: ownerExcluded,
  }
  const episodeContractHash = H('episode-contract')
  const marketCalendarHash = H('market-calendar')
  const issuance = {
    selection_slot_date: week,
    market_as_of_date: week,
    episode_contract_snapshot_sha256: episodeContractHash,
    market_calendar_snapshot_sha256: marketCalendarHash,
    owner_override_exclusion: ownerOverrideExclusion,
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
      start: '2026-08-17',
      end: '2026-08-21',
      source: 'selection_slot_date_plus_3_to_plus_7_calendar_days',
    },
    reveal_episode: `EP${episode + 2}`,
  }
  const policyHash = H('policy')
  const scanHash = H('first-pass-scan')
  const issuanceHash = sha256Object(issuance)
  const snapshot = sha256Object({
    contract_version: EXPERIMENT_VERSION,
    experiment_id: EXPERIMENT_ID,
    selection_slot_date: week,
    market_as_of_date: week,
    selection_policy_sha256: policyHash,
    episode_contract_snapshot_sha256: episodeContractHash,
    market_calendar_snapshot_sha256: marketCalendarHash,
    owner_override_exclusion: ownerOverrideExclusion,
    rosters: { a2_live: live, a1_shadow: shadow },
    issuance_contract: issuance,
  })
  const evaluations = Object.fromEntries([...new Set([...live, ...shadow])].map((stockId) => [
    stockId,
    { stock_id: stockId, status: statuses[stockId] ?? 'PASS' },
  ]))
  const resolveRank = (ranked) => {
    const resolvedPrefix = []
    const selected = []
    let unknown = null
    for (const stockId of ranked) {
      if (selected.length >= 2) break
      const status = evaluations[stockId].status
      resolvedPrefix.push({ stock_id: stockId, status })
      if (status === 'UNKNOWN') {
        unknown = stockId
        break
      }
      if (status === 'PASS') selected.push(stockId)
    }
    return {
      capacity: 2,
      gate: unknown ? 'FAIL' : 'PASS',
      resolved_prefix: resolvedPrefix,
      selected_stock_ids: selected,
      ...(unknown ? { unknown_stock_id: unknown } : {}),
    }
  }
  const a2Resolution = resolveRank(live)
  const a1Resolution = resolveRank(shadow)
  const unionRanked = [...new Set([...live, ...shadow])]
  const unionResolved = [...new Set([
    ...a2Resolution.resolved_prefix.map((row) => row.stock_id),
    ...a1Resolution.resolved_prefix.map((row) => row.stock_id),
  ])]
  const externalStockIds = [...new Set(['0050', ...unionResolved])].sort()
  const sourceEvidence = {
    contract_version: 'selected-prefix-source-evidence-v1',
    external_keys: externalStockIds.map((stockId) => `finmind:TaiwanStockPrice:${stockId}`).sort(),
    request_descriptors: {},
    response_records: {},
  }
  for (const stockId of externalStockIds) {
    const key = `finmind:TaiwanStockPrice:${stockId}`
    sourceEvidence.request_descriptors[key] = {
      dataset: 'TaiwanStockPrice', data_id: stockId,
      start_date: '2025-08-14', end_date: '2026-08-15',
    }
    sourceEvidence.response_records[key] = {
      kind: 'http_response', http_status: 200, ok: true,
      raw_body: stableJson({ data: [] }), transport: 'fixture',
    }
  }
  const sourceHashes = {
    selection_policy: policyHash,
    selection_snapshot: H('selection-snapshot'),
    episode_contract: episodeContractHash,
    market_calendar: marketCalendarHash,
    first_pass_scan: scanHash,
    ...Object.fromEntries(sourceEvidence.external_keys.map((key) => [
      key, sha256Object(sourceEvidence.response_records[key]),
    ])),
    ...(!ownerExcluded ? {
      experiment_issuance_contract: issuanceHash,
      experiment_snapshot: snapshot,
    } : {}),
  }
  const requestHashes = {
    runner: H('runner'),
    ...Object.fromEntries(sourceEvidence.external_keys.map((key) => [
      key, sha256Object(sourceEvidence.request_descriptors[key]),
    ])),
  }
  const shared = sha256Object({
    scan_sha256: scanHash,
    selection_slot_date: week,
    market_as_of_date: week,
    end_date_exclusive: '2026-08-15',
    union_resolved_stock_ids: unionResolved,
    source_hashes: sourceHashes,
    request_hashes: requestHashes,
    source_evidence: sourceEvidence,
    evaluations,
  })
  const admissible = a2Resolution.gate === 'PASS' && a1Resolution.gate === 'PASS' && !ownerExcluded
  const receipt = {
    contract_version: 'selected-prefix-preflight-v1',
    gate: 'PASS',
    generated_at: '2026-08-14T12:00:00.000Z',
    selection_slot_date: week,
    market_as_of_date: week,
    as_of_date: week,
    end_date_exclusive: '2026-08-15',
    lookback_start_date: '2025-08-14',
    scan_sha256: scanHash,
    first_pass_snapshot_path: 'selection-first-pass.json',
    source_hashes: sourceHashes,
    request_hashes: requestHashes,
    source_evidence: sourceEvidence,
    quadrants: {},
    evaluations,
    failed_quadrants: [],
    owner_override_exclusion: ownerOverrideExclusion,
    ep46_excluded_from_validation: ownerExcluded,
  }
  if (ownerExcluded) return receipt
  receipt.selection_experiment = {
      contract_version: EXPERIMENT_VERSION,
      experiment_id: EXPERIMENT_ID,
      phase: 'FROZEN',
      required_for_paired_evaluation: !ownerExcluded,
      experiment_snapshot_sha256: snapshot,
      issuance_contract: issuance,
      issuance_contract_sha256: issuanceHash,
      gate_a2: a2Resolution.gate,
      gate_a1: a1Resolution.gate,
      paired_admissible: admissible,
      paired_inadmissible_reason: admissible
        ? null
        : ownerExcluded
          ? 'owner_override_excluded'
          : a2Resolution.gate !== 'PASS'
            ? 'a2_prefix_incomplete'
            : 'a1_prefix_incomplete',
      union_ranked_stock_ids: unionRanked,
      union_resolved_stock_ids: unionResolved,
      shared_source_proof_sha256: shared,
      rosters: {
        a2_live: {
          ranked_stock_ids: live,
          actual_selected_stock_ids: a2Resolution.selected_stock_ids,
          resolution: a2Resolution,
          source_proof_sha256: shared,
        },
        a1_shadow: {
          ranked_stock_ids: shadow,
          actual_selected_stock_ids: a1Resolution.selected_stock_ids,
          resolution: a1Resolution,
          source_proof_sha256: shared,
        },
      },
  }
  return receipt
}

function result(stockId, offset = 0) {
  return {
    stock_id: stockId,
    baseline_verdict: offset > 2 ? '中' : offset >= -2 ? '平手' : '失準',
    excess_pp: offset,
  }
}

function makeOutcome(receipt, { status = 'COMPLETE', incompleteReason = null } = {}) {
  const experiment = receipt.selection_experiment
  const arm = (name, base) => {
    const ids = experiment.rosters[name].actual_selected_stock_ids
    return {
      roster_sha256: sha256Object(ids),
      results: status === 'COMPLETE' ? ids.map((id, index) => result(id, base + index)) : [],
    }
  }
  const outcome = {
    contract_version: OUTCOME_VERSION,
    experiment_id: EXPERIMENT_ID,
    selection_week_end: receipt.as_of_date,
    experiment_snapshot_sha256: experiment.experiment_snapshot_sha256,
    issuance_contract_sha256: experiment.issuance_contract_sha256,
    benchmark: experiment.issuance_contract.benchmark,
    evaluation_window: experiment.issuance_contract.evaluation_window,
    source_refs: [],
    outcome_source_proof_sha256: null,
    status,
    incomplete_reason: status === 'COMPLETE' ? null : (incompleteReason ?? 'official_outcome_pending'),
    rosters: {
      a2_live: arm('a2_live', 4),
      a1_shadow: arm('a1_shadow', 1),
    },
  }
  const byStock = new Map()
  for (const name of ['a2_live', 'a1_shadow']) {
    outcome.rosters[name].results = outcome.rosters[name].results.map((row) => {
      if (!byStock.has(row.stock_id)) byStock.set(row.stock_id, row)
      return byStock.get(row.stock_id)
    })
  }
  return outcome
}

function fixture({ receipt = makeReceipt(), outcome = undefined, indexEntries = null } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'strategy-eval-'))
  const dataDir = join(dir, 'data')
  const evaluationRoot = join(dataDir, 'strategy-evaluation')
  const sourcesDir = join(evaluationRoot, 'sources')
  const outcomesDir = join(evaluationRoot, 'outcomes')
  const collectorsDir = join(evaluationRoot, 'collectors')
  const rawDir = join(dataDir, 'raw')
  const episodeDir = join(dir, 'ep48')
  for (const directory of [evaluationRoot, sourcesDir, outcomesDir, collectorsDir, rawDir, episodeDir]) {
    mkdirSync(directory, { recursive: true })
  }
  const storedReceiptRef = pinned(episodeDir, 'selection-preflight.json', receipt)
  const receiptRef = {
    ...storedReceiptRef,
    path: relative(evaluationRoot, join(episodeDir, storedReceiptRef.path)),
  }
  const outcomeValue = outcome === undefined ? makeOutcome(receipt) : outcome
  let outcomeRef = null
  let marketSourcePath = null
  if (outcomeValue !== null) {
    const unionResults = new Map()
    for (const arm of ['a2_live', 'a1_shadow']) {
      for (const row of outcomeValue.rosters[arm].results) unionResults.set(row.stock_id, row)
    }
    const dates = ['2026-08-14', '2026-08-17', '2026-08-18', '2026-08-19', '2026-08-20', '2026-08-21']
    const marketResults = [...unionResults.values()].sort((a, b) => a.stock_id.localeCompare(b.stock_id)).map((row) => ({
      stock_id: row.stock_id,
      stock_total_return_pct: row.excess_pp,
      benchmark_total_return_pct: 0,
      excess_pp: row.excess_pp,
    }))
    const responseRef = (name, value) => {
      const ref = pinnedRaw(rawDir, name, value)
      return { ...ref, path: relative(sourcesDir, join(rawDir, ref.path)) }
    }
    const records = []
    const add = (request, response) => records.push({
      request,
      request_sha256: sha256Object(request),
      response,
    })
    for (const date of dates) {
      const ymd = date.replaceAll('-', '')
      const isEnd = date === '2026-08-21'
      const twsePayload = {
        date: ymd,
        stat: 'OK',
        tables: [{
          title: `${date} 每日收盤行情`,
          fields: ['證券代號', '收盤價'],
          data: marketResults.map((row) => [row.stock_id, String(isEnd ? 100 + row.excess_pp : 100)]),
        }, {
          title: '報酬指數(臺灣證券交易所)',
          fields: ['報酬指數', '收盤指數'],
          data: [['發行量加權股價報酬指數', '100']],
        }],
      }
      const twseRequest = {
        date, provider: 'TWSE', dataset: 'TWSE_MI_INDEX',
        url: `https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=${ymd}&type=ALLBUT0999&response=json`,
        cache_key: `strategy_eval_twse_${ymd}`, stock_id: null, event_date: null,
      }
      add(twseRequest, responseRef(`twse-${ymd}.json`, twsePayload))
      const tpexRequest = {
        date, provider: 'TPEX', dataset: 'TPEX_DAILY_QUOTES',
        url: `https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes?date=${encodeURIComponent(date.replaceAll('-', '/'))}&response=json`,
        cache_key: `strategy_eval_tpex_${ymd}`, stock_id: null, event_date: null,
      }
      add(tpexRequest, responseRef(`tpex-${ymd}.json`, {
        date: ymd,
        stat: 'ok',
        tables: [{ title: '上櫃股票行情', fields: ['代號', '收盤'], data: [] }],
      }))
    }
    const twseActionRequest = {
      date: '2026-08-21', provider: 'TWSE', dataset: 'TWSE_TWT49U',
      url: 'https://www.twse.com.tw/rwd/zh/exRight/TWT49U?startDate=20260814&endDate=20260821&response=json',
      cache_key: 'strategy_eval_twse_exright_20260814_20260821', stock_id: null, event_date: null,
    }
    add(twseActionRequest, responseRef('twse-actions.json', {
      fields: ['資料日期', '股票代號', '權值+息值', '權/息'], data: [],
    }))
    const tpexActionRequest = {
      date: '2026-08-21', provider: 'TPEX', dataset: 'TPEX_EXRIGHT_PREPOST',
      url: 'https://www.tpex.org.tw/openapi/v1/tpex_exright_prepost',
      cache_key: 'strategy_eval_tpex_exright_prepost', stock_id: null, event_date: null,
    }
    add(tpexActionRequest, responseRef('tpex-actions.json', []))
    records.sort((left, right) => {
      const key = (row) => `${row.request.date}:${row.request.provider}:${row.request.dataset}:${row.request.stock_id ?? ''}`
      return key(left).localeCompare(key(right))
    })
    const collectorRaw = readFileSync(LOOP_LIB, 'utf8')
    const collectorDigest = sha256Text(collectorRaw)
    const collectorSnapshot = join(collectorsDir, `${collectorDigest}.mjs`)
    writeFileSync(collectorSnapshot, collectorRaw)
    const collectorRef = { path: relative(sourcesDir, collectorSnapshot), sha256: collectorDigest }
    const marketSourceRef = pinned(sourcesDir, '2026-08-14-ep48-union-total-returns.json', {
      contract_version: 'strategy-union-return-source-v2',
      experiment_id: EXPERIMENT_ID,
      selection_week_end: receipt.as_of_date,
      benchmark: outcomeValue.benchmark,
      evaluation_window: outcomeValue.evaluation_window,
      status: outcomeValue.status,
      collector: collectorRef,
      requests: records,
      failed_requests: [],
      trading_day_coverage: {
        baseline_date: '2026-08-14',
        requested_weekdays: dates,
        official_trading_days: dates,
        benchmark_dates: dates,
        window_end_trading_date: '2026-08-21',
        stock_dates: Object.fromEntries(marketResults.map((row) => [row.stock_id, dates])),
        complete: true,
        failure_reason_codes: [],
      },
      corporate_actions: [],
      failure_receipt: null,
      results: marketResults,
    })
    marketSourcePath = join(sourcesDir, marketSourceRef.path)
    const outcomeSourceRef = {
      ...marketSourceRef,
      path: relative(outcomesDir, marketSourcePath),
    }
    outcomeValue.source_refs = [{ role: 'union_total_returns', ...outcomeSourceRef }]
    outcomeValue.outcome_source_proof_sha256 = sha256Object({
      experiment_snapshot_sha256: outcomeValue.experiment_snapshot_sha256,
      issuance_contract_sha256: outcomeValue.issuance_contract_sha256,
      benchmark: outcomeValue.benchmark,
      evaluation_window: outcomeValue.evaluation_window,
      rosters: {
        a2_live: outcomeValue.rosters.a2_live.roster_sha256,
        a1_shadow: outcomeValue.rosters.a1_shadow.roster_sha256,
      },
      source_refs: outcomeValue.source_refs,
    })
    const storedOutcomeRef = pinned(outcomesDir, '2026-08-14-ep48.json', outcomeValue)
    outcomeRef = {
      ...storedOutcomeRef,
      path: relative(evaluationRoot, join(outcomesDir, storedOutcomeRef.path)),
    }
  }
  const entries = indexEntries ?? [{
    selection_week_end: receipt.as_of_date,
    selection_week_end_label: '2026-08-14(Fri)',
    canonical_authority_sha256: H('canonical-authority'),
    receipt: receiptRef,
    outcome: outcomeRef,
  }]
  const indexPath = join(evaluationRoot, 'issuance-index.json')
  writeFileSync(indexPath, `${stableJson({
    contract_version: INDEX_VERSION,
    experiment_id: EXPERIMENT_ID,
    entries,
  })}\n`)
  return {
    dir,
    indexPath,
    ledgerPath: join(evaluationRoot, 'ledger.jsonl'),
    reportPath: join(evaluationRoot, 'report.json'),
    receipt,
    receiptRef,
    outcomeRef,
    marketSourcePath,
    episodeDir,
  }
}

function settleArgs(fx) {
  return [
    '--issuance-index', fx.indexPath,
    '--selection-week-end', '2026-08-14',
    '--as-of', '2026-08-21',
    '--ledger', fx.ledgerPath,
  ]
}

function checkArgs(fx, withReport = false) {
  return [
    '--issuance-index', fx.indexPath,
    '--ledger', fx.ledgerPath,
    '--as-of', '2026-08-21',
    ...(withReport ? ['--report', fx.reportPath] : []),
  ]
}

test('four terminal dispositions are deterministic and only informative increments paired n', () => {
  const cases = [
    { expected: 'week_void', receipt: makeReceipt({ ownerExcluded: true }), outcome: null },
    { expected: 'paired_incomplete', receipt: makeReceipt({ statuses: { 1003: 'UNKNOWN' } }), outcome: null },
    { expected: 'no_divergence', receipt: makeReceipt({ shadow: ['1001', '1002', '1003'] }) },
    { expected: 'paired_informative', receipt: makeReceipt() },
  ]
  for (const item of cases) {
    const fx = fixture({ receipt: item.receipt, outcome: item.outcome })
    const settled = run(SETTLE, settleArgs(fx))
    assert.equal(settled.status, 0, settled.stderr)
    const [row] = parseLedger(readFileSync(fx.ledgerPath, 'utf8'))
    assert.equal(row.disposition, item.expected)
    if (item.expected === 'week_void') {
      assert.equal(row.bindings.evaluation_window_labels, null)
    } else {
      assert.equal(row.bindings.evaluation_window_labels.end, '2026-08-21(Fri)')
    }
  }
})

test('legacy exclusion cannot be replayed onto an arbitrary future selection week', () => {
  const receipt = makeReceipt({ ownerExcluded: true })
  receipt.selection_slot_date = '2026-08-21'
  receipt.market_as_of_date = '2026-08-21'
  receipt.as_of_date = '2026-08-21'
  receipt.end_date_exclusive = '2026-08-22'
  assert.throws(
    () => adaptUnionReceipt(receipt, '2026-08-21'),
    /非 legacy week_void 不得猜 roster/,
  )
})

test('two seats per arm still count as one informative week and report is deterministic', () => {
  const fx = fixture()
  assert.equal(run(SETTLE, settleArgs(fx)).status, 0)
  const policyPath = join(fx.dir, 'live-policy.json')
  writeFileSync(policyPath, '{"bytes":"must-not-change"}\n')
  const policyBefore = readFileSync(policyPath)
  const reported = run(REPORT, [
    '--issuance-index', fx.indexPath,
    '--ledger', fx.ledgerPath,
    '--as-of', '2026-08-21',
    '--output', fx.reportPath,
  ])
  assert.equal(reported.status, 0, reported.stderr)
  const report = JSON.parse(readFileSync(fx.reportPath, 'utf8'))
  assert.equal(report.n_total_settled, 1)
  assert.equal(report.n_informative, 1, 'four stock calls must remain one weekly paired sample')
  assert.equal(report.review_disposition, 'INSUFFICIENT')
  assert.equal(report.policy_action, 'KEEP')
  assert.equal(report.owner_threshold.status, 'ABSENT')
  assert.equal(run(CHECK, checkArgs(fx, true)).status, 0)
  assert.deepEqual(readFileSync(policyPath), policyBefore)
  const first = readFileSync(fx.reportPath)
  assert.equal(run(REPORT, [
    '--issuance-index', fx.indexPath, '--ledger', fx.ledgerPath,
    '--as-of', '2026-08-21', '--output', fx.reportPath,
  ]).status, 0)
  assert.deepEqual(readFileSync(fx.reportPath), first)
})

test('duplicate settle rejects and leaves append-only ledger bytes unchanged', () => {
  const fx = fixture()
  assert.equal(run(SETTLE, settleArgs(fx)).status, 0)
  const before = readFileSync(fx.ledgerPath)
  const duplicate = run(SETTLE, settleArgs(fx))
  assert.equal(duplicate.status, 1)
  assert.match(duplicate.stderr, /沒有尚未 settle/)
  assert.deepEqual(readFileSync(fx.ledgerPath), before)
})

test('exclusive lock refuses a racing writer and leaves no partial ledger', () => {
  const fx = fixture()
  writeFileSync(`${fx.ledgerPath}.lock`, 'held\n')
  const raced = run(SETTLE, settleArgs(fx))
  assert.equal(raced.status, 1)
  assert.match(raced.stderr, /ledger lock 已存在/)
  assert.throws(() => readFileSync(fx.ledgerPath), /ENOENT/)
})

test('two real writer processes cannot append the same settlement twice', async () => {
  const fx = fixture()
  const results = await Promise.all([
    runAsync(SETTLE, settleArgs(fx)),
    runAsync(SETTLE, settleArgs(fx)),
  ])
  assert.deepEqual(results.map((row) => row.status).sort(), [0, 1], stableJson(results))
  const rows = parseLedger(readFileSync(fx.ledgerPath, 'utf8'))
  assert.equal(rows.length, 1)
  assert.equal(rows[0].sequence, 1)
})

test('checker uses independent due-set authority and rejects a missing settled week', () => {
  const fx = fixture()
  const checked = run(CHECK, checkArgs(fx, true))
  assert.equal(checked.status, 1)
  assert.match(checked.stderr, /settled-week 集合不完整/)
})

test('checker requires the canonical report instead of treating it as optional', () => {
  const fx = fixture()
  const checked = run(CHECK, checkArgs(fx))
  assert.equal(checked.status, 1)
  assert.match(checked.stderr, /缺少 --report/)
})

test('hash-chain and pinned source mutations fail closed', () => {
  const fx = fixture()
  assert.equal(run(SETTLE, settleArgs(fx)).status, 0)
  const row = JSON.parse(readFileSync(fx.ledgerPath, 'utf8'))
  row.disposition_reason = 'tampered'
  writeFileSync(fx.ledgerPath, `${stableJson(row)}\n`)
  assert.equal(run(CHECK, checkArgs(fx)).status, 1)

  const fx2 = fixture()
  writeFileSync(resolve(dirname(fx2.indexPath), fx2.receiptRef.path), '{"tampered":true}\n')
  const sourceDrift = run(SETTLE, settleArgs(fx2))
  assert.equal(sourceDrift.status, 1)
  assert.match(sourceDrift.stderr, /sha256.*不一致/)
})

test('post-result/effective verdict and incomplete roster outcome are rejected', () => {
  const receipt = makeReceipt()
  const contaminated = makeOutcome(receipt)
  contaminated.rosters.a2_live.results[0].effective_verdict = '大中'
  const fx = fixture({ receipt, outcome: contaminated })
  const blocked = run(SETTLE, settleArgs(fx))
  assert.equal(blocked.status, 1)
  assert.match(blocked.stderr, /禁止的 post-result\/effective/)

  const incompleteSet = makeOutcome(receipt)
  incompleteSet.rosters.a2_live.results.pop()
  const fx2 = fixture({ receipt, outcome: incompleteSet })
  const blockedSet = run(SETTLE, settleArgs(fx2))
  assert.equal(blockedSet.status, 1)
  assert.match(blockedSet.stderr, /股票集合.*不一致/)
})

test('baseline verdict is mechanically recomputed from frozen profile and outcome source is reread', () => {
  const receipt = makeReceipt()
  const wrongVerdict = makeOutcome(receipt)
  wrongVerdict.rosters.a2_live.results[0].baseline_verdict = '失準'
  let fx = fixture({ receipt, outcome: wrongVerdict })
  let blocked = run(SETTLE, settleArgs(fx))
  assert.equal(blocked.status, 1)
  assert.match(blocked.stderr, /frozen profile\/excess_pp 不一致/)

  fx = fixture({ receipt: makeReceipt() })
  writeFileSync(fx.marketSourcePath, '{"drift":true}\n')
  blocked = run(SETTLE, settleArgs(fx))
  assert.equal(blocked.status, 1)
  assert.match(blocked.stderr, /bytes\/hash 漂移/)

  fx = fixture({ receipt: makeReceipt() })
  const outcomePath = resolve(dirname(fx.indexPath), fx.outcomeRef.path)
  const outcomeJson = JSON.parse(readFileSync(outcomePath, 'utf8'))
  for (const arm of ['a2_live', 'a1_shadow']) {
    for (const row of outcomeJson.rosters[arm].results) {
      if (row.stock_id === '1001') row.excess_pp = 6
    }
  }
  const changedOutcomeRaw = `${stableJson(outcomeJson)}\n`
  writeFileSync(outcomePath, changedOutcomeRaw)
  const indexJson = JSON.parse(readFileSync(fx.indexPath, 'utf8'))
  indexJson.entries[0].outcome.sha256 = sha256Text(changedOutcomeRaw)
  writeFileSync(fx.indexPath, `${stableJson(indexJson)}\n`)
  blocked = run(SETTLE, settleArgs(fx))
  assert.equal(blocked.status, 1)
  assert.match(blocked.stderr, /union_total_returns 權威來源不一致/)
})

test('coordinated source/outcome/index re-sign still cannot disagree with pinned official raw bytes', () => {
  const fx = fixture()
  const source = JSON.parse(readFileSync(fx.marketSourcePath, 'utf8'))
  source.results[0].stock_total_return_pct += 1
  source.results[0].excess_pp += 1
  const sourceRaw = `${stableJson(source)}\n`
  writeFileSync(fx.marketSourcePath, sourceRaw)

  const outcomePath = resolve(dirname(fx.indexPath), fx.outcomeRef.path)
  const outcome = JSON.parse(readFileSync(outcomePath, 'utf8'))
  outcome.source_refs[0].sha256 = sha256Text(sourceRaw)
  for (const arm of ['a2_live', 'a1_shadow']) {
    for (const row of outcome.rosters[arm].results) {
      if (row.stock_id === source.results[0].stock_id) {
        row.excess_pp = source.results[0].excess_pp
        row.baseline_verdict = row.excess_pp > 2 ? '中' : row.excess_pp >= -2 ? '平手' : '失準'
      }
    }
  }
  outcome.outcome_source_proof_sha256 = sha256Object({
    experiment_snapshot_sha256: outcome.experiment_snapshot_sha256,
    issuance_contract_sha256: outcome.issuance_contract_sha256,
    benchmark: outcome.benchmark,
    evaluation_window: outcome.evaluation_window,
    rosters: {
      a2_live: outcome.rosters.a2_live.roster_sha256,
      a1_shadow: outcome.rosters.a1_shadow.roster_sha256,
    },
    source_refs: outcome.source_refs,
  })
  const outcomeRaw = `${stableJson(outcome)}\n`
  writeFileSync(outcomePath, outcomeRaw)
  const index = JSON.parse(readFileSync(fx.indexPath, 'utf8'))
  index.entries[0].outcome.sha256 = sha256Text(outcomeRaw)
  writeFileSync(fx.indexPath, `${stableJson(index)}\n`)

  const blocked = run(SETTLE, settleArgs(fx))
  assert.equal(blocked.status, 1)
  assert.match(blocked.stderr, /pinned official raw bytes 重算/)
})

test('paired-admissible missing outcome cannot be terminalized by operator timing', () => {
  const fx = fixture({ receipt: makeReceipt(), outcome: null })
  const blocked = run(SETTLE, settleArgs(fx))
  assert.equal(blocked.status, 1)
  assert.match(blocked.stderr, /必須 pin COMPLETE 或 INCOMPLETE outcome artifact/)
})

test('frozen issuance window/profile hashes cannot be refreshed after selection', () => {
  const receipt = makeReceipt()
  receipt.selection_experiment.issuance_contract.evaluation_window.end = '2026-08-22'
  const fx = fixture({ receipt, outcome: null })
  const blocked = run(SETTLE, settleArgs(fx))
  assert.equal(blocked.status, 1)
  assert.match(blocked.stderr, /issuance contract dates|issuance_contract_sha256 不一致/)
})

test('union adapter rejects different candidate sets and per-arm status forks', () => {
  const differentSet = makeReceipt({ shadow: ['1001', '1002', '1004'] })
  let fx = fixture({ receipt: differentSet, outcome: null })
  let blocked = run(SETTLE, settleArgs(fx))
  assert.equal(blocked.status, 1)
  assert.match(blocked.stderr, /同一 Q1 candidate set/)

  const statusFork = makeReceipt()
  statusFork.selection_experiment.rosters.a1_shadow.resolution.resolved_prefix[0].status = 'HARD_BLOCK'
  fx = fixture({ receipt: statusFork, outcome: null })
  blocked = run(SETTLE, settleArgs(fx))
  assert.equal(blocked.status, 1)
  assert.match(blocked.stderr, /receipt\.evaluations 不一致/)
})

test('baseline hit-rate denominator excludes 平手 and can remain null with informative n=1', () => {
  const receipt = makeReceipt()
  const outcome = makeOutcome(receipt)
  for (const arm of ['a2_live', 'a1_shadow']) {
    for (const row of outcome.rosters[arm].results) {
      row.baseline_verdict = '平手'
      row.excess_pp = 0
    }
  }
  const fx = fixture({ receipt, outcome })
  assert.equal(run(SETTLE, settleArgs(fx)).status, 0)
  assert.equal(run(REPORT, [
    '--issuance-index', fx.indexPath, '--ledger', fx.ledgerPath,
    '--as-of', '2026-08-21', '--output', fx.reportPath,
  ]).status, 0)
  const report = JSON.parse(readFileSync(fx.reportPath, 'utf8'))
  assert.equal(report.n_informative, 1)
  assert.equal(report.metrics.a2_weekly_baseline_hit_rate_pct, null)
  assert.equal(report.metrics.a1_weekly_baseline_hit_rate_pct, null)
})

test('n_informative=0 emits explicit null metrics; zero and missing fields fail checker', () => {
  const receipt = makeReceipt({ shadow: ['1001', '1002', '1003'] })
  const fx = fixture({ receipt })
  assert.equal(run(SETTLE, settleArgs(fx)).status, 0)
  assert.equal(run(REPORT, [
    '--issuance-index', fx.indexPath, '--ledger', fx.ledgerPath,
    '--as-of', '2026-08-21', '--output', fx.reportPath,
  ]).status, 0)
  const report = JSON.parse(readFileSync(fx.reportPath, 'utf8'))
  assert.equal(report.n_informative, 0)
  for (const key of REPORT_METRIC_KEYS) assert.equal(report.metrics[key], null)

  report.metrics.a2_week_win_rate_pct = 0
  writeFileSync(fx.reportPath, `${JSON.stringify(report)}\n`)
  let checked = run(CHECK, checkArgs(fx, true))
  assert.equal(checked.status, 1)
  assert.match(checked.stderr, /必須 explicit null/)

  report.metrics.a2_week_win_rate_pct = null
  delete report.metrics.a1_week_win_rate_pct
  writeFileSync(fx.reportPath, `${JSON.stringify(report)}\n`)
  checked = run(CHECK, checkArgs(fx, true))
  assert.equal(checked.status, 1)
  assert.match(checked.stderr, /缺欄位/)
})

test('official raw, collector, and outcome source symlink escapes fail closed', () => {
  const rawFixture = fixture()
  const rawSource = JSON.parse(readFileSync(rawFixture.marketSourcePath, 'utf8'))
  const rawPath = resolve(dirname(rawFixture.marketSourcePath), rawSource.requests[0].response.path)
  const outsideRaw = join(rawFixture.dir, 'outside-raw.json')
  copyFileSync(rawPath, outsideRaw)
  rmSync(rawPath)
  symlinkSync(outsideRaw, rawPath)
  let blocked = run(SETTLE, settleArgs(rawFixture))
  assert.equal(blocked.status, 1)
  assert.match(blocked.stderr, /requests\[0\]\.response realpath 逃出 canonical root/)

  const collectorFixture = fixture()
  const collectorSource = JSON.parse(readFileSync(collectorFixture.marketSourcePath, 'utf8'))
  const collectorPath = resolve(dirname(collectorFixture.marketSourcePath), collectorSource.collector.path)
  const outsideCollector = join(collectorFixture.dir, 'outside-collector.mjs')
  copyFileSync(collectorPath, outsideCollector)
  rmSync(collectorPath)
  symlinkSync(outsideCollector, collectorPath)
  blocked = run(SETTLE, settleArgs(collectorFixture))
  assert.equal(blocked.status, 1)
  assert.match(blocked.stderr, /collector.*realpath 逃出 canonical root/)

  const sourceFixture = fixture()
  const outsideSource = join(sourceFixture.dir, 'outside-source.json')
  copyFileSync(sourceFixture.marketSourcePath, outsideSource)
  rmSync(sourceFixture.marketSourcePath)
  symlinkSync(outsideSource, sourceFixture.marketSourcePath)
  blocked = run(SETTLE, settleArgs(sourceFixture))
  assert.equal(blocked.status, 1)
  assert.match(blocked.stderr, /outcome\.source_refs\[0\].*realpath 逃出 canonical root/)
})

test('lower-level CLIs are nonpublic and direct path-bearing invocation is blocked', () => {
  for (const script of [SETTLE, REPORT, CHECK]) {
    const help = spawnSync(process.execPath, [script, '--help'], { encoding: 'utf8' })
    assert.equal(help.status, 0, help.stderr)
    assert.match(help.stdout, /NONPUBLIC TEST HELPER/)
    assert.match(help.stdout, /strategy-evaluation-loop\.mjs/)
    assert.doesNotMatch(help.stdout, /--issuance-index|--ledger|--output/)
    const blocked = spawnSync(process.execPath, [script, '--issuance-index', '/tmp/empty.json'], {
      encoding: 'utf8',
    })
    assert.equal(blocked.status, 1)
      assert.match(blocked.stderr, /nonpublic test helper/)
  }
  assert.equal(existsSync(INTERNAL_DRIVER), false, 'test helper must be import-only; no executable driver')
  const driverBlocked = spawnSync(process.execPath, [INTERNAL_DRIVER, 'report'], {
    encoding: 'utf8',
  })
  assert.notEqual(driverBlocked.status, 0)
  assert.match(driverBlocked.stderr, /Cannot find module|MODULE_NOT_FOUND/)
})

test('report output cannot alias ledger or issuance authority', () => {
  const fx = fixture()
  assert.equal(run(SETTLE, settleArgs(fx)).status, 0)
  const ledgerBefore = readFileSync(fx.ledgerPath)
  const blocked = run(REPORT, [
    '--issuance-index', fx.indexPath, '--ledger', fx.ledgerPath,
    '--as-of', '2026-08-21', '--output', fx.ledgerPath,
  ])
  assert.equal(blocked.status, 1)
  assert.match(blocked.stderr, /不得覆寫/)
  assert.deepEqual(readFileSync(fx.ledgerPath), ledgerBefore)

  const nestedSourcePath = fx.marketSourcePath
  const nestedBefore = readFileSync(nestedSourcePath)
  const nestedBlocked = run(REPORT, [
    '--issuance-index', fx.indexPath, '--ledger', fx.ledgerPath,
    '--as-of', '2026-08-21', '--output', nestedSourcePath,
  ])
  assert.equal(nestedBlocked.status, 1)
  assert.match(nestedBlocked.stderr, /遞迴 authority\/source ref/)
  assert.deepEqual(readFileSync(nestedSourcePath), nestedBefore)

  const aliasDir = join(fx.dir, 'episode-alias')
  symlinkSync(fx.episodeDir, aliasDir, 'dir')
  const receiptPath = join(fx.episodeDir, 'selection-preflight.json')
  const receiptBefore = readFileSync(receiptPath)
  const aliasBlocked = run(REPORT, [
    '--issuance-index', fx.indexPath, '--ledger', fx.ledgerPath,
    '--as-of', '2026-08-21', '--output', join(aliasDir, 'selection-preflight.json'),
  ])
  assert.equal(aliasBlocked.status, 1)
  assert.match(aliasBlocked.stderr, /遞迴 authority\/source ref/)
  assert.deepEqual(readFileSync(receiptPath), receiptBefore)
})

test('empty low-level issuance index cannot emit a formal report', () => {
  const fx = fixture({ indexEntries: [] })
  const blocked = run(REPORT, [
    '--issuance-index', fx.indexPath, '--ledger', fx.ledgerPath,
    '--as-of', '2026-08-21', '--output', fx.reportPath,
  ])
  assert.equal(blocked.status, 1)
  assert.match(blocked.stderr, /空 issuance index.*不得產生正式 report/)
})
