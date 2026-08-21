#!/usr/bin/env node
import assert from 'node:assert/strict'
import test from 'node:test'

import {
  buildRevealScanContract,
  deriveWindowsFromPinnedCalendar,
  fetchPinned,
  resolveRevealScanWindows,
  sealTradingCalendar,
  validateRevealScanContract,
} from './collect-reveal-scan.mjs'

const CODES = ['2347', '6409', '3017', '3443', '8299', '2458', '3583', '6515']
const OBSERVATION_DATES = [
  '2026-08-17',
  '2026-08-18',
  '2026-08-19',
  '2026-08-20',
  '2026-08-21',
]
const PRICE_DATES = ['2026-08-14', ...OBSERVATION_DATES]
const SHA = {
  twse: 'a'.repeat(64),
  tpex: 'b'.repeat(64),
  benchmarkStart: 'c'.repeat(64),
  benchmarkEnd: 'd'.repeat(64),
  twseActions: 'e'.repeat(64),
  tpexActions: 'f'.repeat(64),
  exclusion: '1'.repeat(64),
}

function makeLock() {
  return {
    episode: 'EP48',
    scoring_population: {
      codes: [...CODES],
      source_episode: 'EP46',
      source_published_snapshot: {
        path: 'ep46/published-calls.json',
        sha256: '2'.repeat(64),
      },
    },
    evaluation_window: { start: '2026-08-17', end: '2026-08-21' },
    price_window: {
      start_rule: 'previous_trading_session(evaluation_window.start)',
      start_expected: '2026-08-14',
      end: '2026-08-21',
    },
  }
}

function makeCalendar() {
  return sealTradingCalendar({
    contract_version: 'dual-market-session-calendar-v1',
    source_policy: 'fixture official dual market intersection',
    fetch_policy: 'force_refresh',
    observations: PRICE_DATES.map((date) => ({
      date,
      status: 'COMPLETE',
      twse_source_sha256: SHA.twse,
      tpex_source_sha256: SHA.tpex,
    })),
  })
}

function makeMarketDays() {
  return Object.fromEntries(PRICE_DATES.map((date, dayIndex) => {
    const isEnd = date === '2026-08-21'
    const twseQuotes = {}
    const tpexQuotes = {}
    for (const [index, code] of CODES.entries()) {
      const quote = {
        name: `股票${code}`,
        close: 100 + index + (isEnd ? 10 : dayIndex),
      }
      if (code === '8299') tpexQuotes[code] = quote
      else twseQuotes[code] = quote
    }
    return [date, {
      date,
      status: 'COMPLETE',
      twse: {
        url: `https://www.twse.com.tw/fixture/${date}`,
        raw_sha256: SHA.twse,
        quotes: twseQuotes,
      },
      tpex: {
        url: `https://www.tpex.org.tw/fixture/${date}`,
        raw_sha256: SHA.tpex,
        quotes: tpexQuotes,
      },
    }]
  }))
}

function makeInputs() {
  return {
    episodeArg: 'ep48',
    lock: makeLock(),
    sourceCalls: CODES.map((code) => ({ code, name: `股票${code}`, scored: true })),
    calendar: makeCalendar(),
    marketDays: makeMarketDays(),
    benchmark: {
      name: '發行量加權股價報酬指數',
      start_date: '2026-08-14',
      start_value: 1000,
      end_date: '2026-08-21',
      end_value: 1010,
      return_pct: 1,
      source_urls: ['https://www.twse.com.tw/start', 'https://www.twse.com.tw/end'],
      raw_sha256: [SHA.benchmarkStart, SHA.benchmarkEnd],
    },
    corporateActions: [],
    corporateActionSources: [{
      source_id: 'twse_corporate_actions',
      dataset: 'TWSE TWT49U/TWT49UDetail',
      url: 'https://www.twse.com.tw/actions',
      raw_sha256: SHA.twseActions,
    }, {
      source_id: 'tpex_corporate_actions',
      dataset: 'TPEx tpex_exright_prepost',
      url: 'https://www.tpex.org.tw/actions',
      raw_sha256: SHA.tpexActions,
    }],
    exclusionChecks: {
      twse_reduction_resume_rows: 0,
      twse_par_value_resume_rows: 0,
      tpex_target_suspension_rows: 0,
      sources: [{
        dataset: 'fixture exclusions',
        url: 'https://example.invalid/exclusions',
        raw_sha256: SHA.exclusion,
      }],
    },
  }
}

function buildValid() {
  const inputs = makeInputs()
  return { inputs, doc: buildRevealScanContract(inputs) }
}

test('baseline：官方日曆導出 2026-08-14(Fri)，雙窗分欄且八列 exact', () => {
  const { inputs, doc } = buildValid()
  assert.equal(validateRevealScanContract(doc, inputs.lock), true)
  assert.deepEqual(doc.meta.price_window, {
    start: '2026-08-14',
    end: '2026-08-21',
    session_dates: OBSERVATION_DATES,
  })
  assert.deepEqual(doc.meta.observation_window, {
    start: '2026-08-17',
    end: '2026-08-21',
    session_dates: OBSERVATION_DATES,
  })
  assert.deepEqual(doc.rows.map((row) => row.id), CODES)
  assert.ok(doc.rows.every((row) => (
    row.price_window.start === '2026-08-14'
    && row.price_window.end === '2026-08-21'
    && row.observation_window.start === '2026-08-17'
    && row.observation_window.end === '2026-08-21'
    && !Object.hasOwn(row, 'window')
  )))
  assert.equal(doc.rows.find((row) => row.id === '8299').market, '上櫃')
})

test('previousTradingSession 必須與 definition-lock.price_window.start_expected 相等', () => {
  const lock = makeLock()
  lock.price_window.start_expected = '2026-08-13'
  assert.throws(
    () => deriveWindowsFromPinnedCalendar(lock, makeCalendar()),
    /previousTradingSession.*2026-08-14.*start_expected=2026-08-13/,
  )
})

test('register 物種排第一列不改 scoring 母體基準日；但正式 contract 仍拒絕多列', () => {
  const lock = makeLock()
  const scan = {
    rows: [{ id: '9999', window: '2026-08-17→2026-08-21' }, ...CODES.map((id) => ({
      id,
      window: '2026-08-14→2026-08-21',
    }))],
  }
  assert.equal(resolveRevealScanWindows({ lock, scan }).priceWindow.start, '2026-08-14')

  const { doc } = buildValid()
  doc.rows.unshift({ ...doc.rows[0], id: '9999' })
  assert.throws(() => validateRevealScanContract(doc, lock), /scoring rows.*多 9999|rows 必須 exact/)
})

test('mutation：八列 price window 全改成 2026-08-17 起算必紅', () => {
  const { inputs, doc } = buildValid()
  for (const row of doc.rows) row.price_window.start = '2026-08-17'
  assert.throws(() => validateRevealScanContract(doc, inputs.lock), /row\.price_window/)
})

test('mutation：缺 market 必紅；八列少一或多一也必紅', () => {
  const missingMarket = buildValid()
  delete missingMarket.doc.rows[0].market
  assert.throws(
    () => validateRevealScanContract(missingMarket.doc, missingMarket.inputs.lock),
    /缺 market/,
  )

  const missingRow = buildValid()
  missingRow.doc.rows.pop()
  assert.throws(
    () => validateRevealScanContract(missingRow.doc, missingRow.inputs.lock),
    /scoring rows.*缺 6515|rows 必須 exact/,
  )

  const extraRow = buildValid()
  extraRow.doc.rows.push({ ...extraRow.doc.rows[0], id: '9999' })
  assert.throws(
    () => validateRevealScanContract(extraRow.doc, extraRow.inputs.lock),
    /scoring rows.*多 9999|rows 必須 exact/,
  )
})

test('mutation：窗內除息必走逐事件還原；把 adjusted 報酬退回 raw 必紅', () => {
  const inputs = makeInputs()
  inputs.corporateActions = [{
    code: '2347',
    date: '2026-08-19',
    cash_dividend: 2,
    stock_dividend_ratio: 0,
    subscription_ratio: 0,
    subscription_price: 0,
    source_evidence_id: 'twse_corporate_actions',
  }]
  const doc = buildRevealScanContract(inputs)
  const row = doc.rows.find((candidate) => candidate.id === '2347')
  assert.equal(row.corporate_action_flag, true)
  assert.ok(row.adj_pct > row.raw_pct)
  row.adj_pct = row.raw_pct
  row.published_return_pct = Math.round(row.raw_pct * 10_000) / 10_000
  assert.throws(() => validateRevealScanContract(doc, inputs.lock), /adjusted return 重算不符/)
})

test('mutation：停牌／缺價與 exclusion event 都 fail closed', () => {
  const missingQuote = makeInputs()
  delete missingQuote.marketDays['2026-08-19'].twse.quotes['2347']
  assert.throws(() => buildRevealScanContract(missingQuote), /缺官方收盤（停牌或資料缺口）/)

  const exclusion = makeInputs()
  exclusion.exclusionChecks.tpex_target_suspension_rows = 1
  assert.throws(() => buildRevealScanContract(exclusion), /exclusion_checks 必須三項皆 0/)
})

test('mutation：Number(null) coercion 域逐一必紅', async (t) => {
  await t.test('官方 quote.close=null', () => {
    const inputs = makeInputs()
    inputs.marketDays['2026-08-14'].twse.quotes['2347'].close = null
    assert.throws(() => buildRevealScanContract(inputs), /close=.*null.*不是正數/)
  })

  const rowNumericKeys = [
    'close_start', 'close_end', 'raw_pct', 'adj_pct', 'published_return_pct',
    'debug_raw_return_pct', 'excess_pp_vs_taiex_total_return', 'trading_days_used',
  ]
  for (const key of rowNumericKeys) {
    await t.test(`row.${key}=null`, () => {
      const { inputs, doc } = buildValid()
      doc.rows[0][key] = null
      assert.throws(() => validateRevealScanContract(doc, inputs.lock))
    })
  }

  for (const key of ['start_value', 'end_value', 'return_pct']) {
    await t.test(`benchmark.${key}=null`, () => {
      const { inputs, doc } = buildValid()
      doc.meta.benchmark[key] = null
      assert.throws(() => validateRevealScanContract(doc, inputs.lock))
    })
  }

  for (const key of [
    'twse_reduction_resume_rows', 'twse_par_value_resume_rows', 'tpex_target_suspension_rows',
  ]) {
    await t.test(`exclusion.${key}=null`, () => {
      const { inputs, doc } = buildValid()
      doc.meta.corporate_action_exclusion_checks[key] = null
      assert.throws(() => validateRevealScanContract(doc, inputs.lock))
    })
  }

  for (const key of [
    'cash_dividend', 'stock_dividend_ratio', 'subscription_ratio', 'subscription_price',
  ]) {
    await t.test(`corporate action ${key}=null`, () => {
      const inputs = makeInputs()
      const action = {
        code: '2347',
        date: '2026-08-19',
        cash_dividend: 2,
        stock_dividend_ratio: 0,
        subscription_ratio: 0,
        subscription_price: 0,
        source_evidence_id: 'twse_corporate_actions',
      }
      action[key] = null
      inputs.corporateActions = [action]
      assert.throws(() => buildRevealScanContract(inputs), /必須是 >= 0 的有限數/)
    })
  }

  for (const key of [
    'cash_dividend_per_share', 'stock_dividend_ratio', 'subscription_ratio',
    'subscription_cost_per_initial_share', 'ending_shares_per_initial_share',
  ]) {
    await t.test(`corporate action summary ${key}=null`, () => {
      const inputs = makeInputs()
      inputs.corporateActions = [{
        code: '2347',
        date: '2026-08-19',
        cash_dividend: 2,
        stock_dividend_ratio: 0,
        subscription_ratio: 0,
        subscription_price: 0,
        source_evidence_id: 'twse_corporate_actions',
      }]
      const doc = buildRevealScanContract(inputs)
      doc.rows.find((row) => row.id === '2347')[key] = null
      assert.throws(() => validateRevealScanContract(doc, inputs.lock))
    })
  }
})

test('所有官方 fetch 都顯式 forceRefresh=true 且要求 raw SHA', async () => {
  const seen = []
  const fetcher = async (url, key, options) => {
    seen.push({ url, key, options })
    return { json: { ok: true }, raw_sha256: '9'.repeat(64) }
  }
  await fetchPinned(fetcher, 'https://example.invalid/official', 'fixture')
  assert.deepEqual(seen[0].options, { forceRefresh: true })

  await assert.rejects(
    () => fetchPinned(async () => ({ json: {}, raw_sha256: null }), 'https://example.invalid/bad', 'bad'),
    /缺 json\/raw_sha256/,
  )

  let attempts = 0
  const retried = await fetchPinned(async (url, key, options) => {
    attempts += 1
    assert.deepEqual(options, { forceRefresh: true })
    if (attempts < 3) throw new Error('terminated')
    return { json: { ok: true }, raw_sha256: '8'.repeat(64) }
  }, 'https://example.invalid/transient', 'transient')
  assert.deepEqual(retried.json, { ok: true })
  assert.equal(attempts, 3)

  let permanentAttempts = 0
  await assert.rejects(
    () => fetchPinned(async () => {
      permanentAttempts += 1
      throw new Error('schema contract broken')
    }, 'https://example.invalid/permanent', 'permanent'),
    /schema contract broken/,
  )
  assert.equal(permanentAttempts, 1, '非 transient 錯誤不得重試')
})
