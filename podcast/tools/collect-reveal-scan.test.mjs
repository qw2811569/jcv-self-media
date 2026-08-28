#!/usr/bin/env node
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import {
  buildRevealScanContract,
  checkStoredRevealScan,
  collectCorporateActions,
  deriveWindowsFromPinnedCalendar,
  exclusionCoverageWindow,
  fetchPinned,
  parseTpexDay,
  parseTwseDay,
  resolveRevealScanWindows,
  sealTradingCalendar,
  tpexSuspensionRows,
  twseEventRows,
  validateRevealScanContract,
} from './collect-reveal-scan.mjs'
import { validateRevealDailyContract } from './lib/reveal-daily-contract.mjs'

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
        url: `https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=${date.replaceAll('-', '')}&type=ALLBUT0999&response=json`,
        raw_sha256: SHA.twse,
        quotes: twseQuotes,
      },
      tpex: {
        url: `https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes?date=${encodeURIComponent(date.replaceAll('-', '/'))}&response=json`,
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
      source_urls: [
        'https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=20260814&type=IND&response=json',
        'https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=20260821&type=IND&response=json',
      ],
      raw_sha256: [SHA.benchmarkStart, SHA.benchmarkEnd],
    },
    corporateActions: [],
    corporateActionSources: [{
      source_id: 'twse_corporate_actions',
      dataset: 'TWSE TWT49U/TWT49UDetail',
      url: 'https://www.twse.com.tw/rwd/zh/exRight/TWT49U?startDate=20260814&endDate=20260821&response=json',
      raw_sha256: SHA.twseActions,
    }, {
      source_id: 'tpex_corporate_actions',
      dataset: 'TPEx tpex_exright_prepost',
      url: 'https://www.tpex.org.tw/openapi/v1/tpex_exright_prepost',
      raw_sha256: SHA.tpexActions,
    }],
    exclusionChecks: {
      twse_reduction_resume_rows: 0,
      twse_par_value_resume_rows: 0,
      tpex_target_suspension_rows: 0,
      sources: [{
        dataset: 'TWSE TWTAUU',
        url: 'https://www.twse.com.tw/exchangeReport/TWTAUU?startDate=20250821&endDate=20260821&response=json',
        raw_sha256: SHA.exclusion,
      }, {
        dataset: 'TWSE TWTB8U',
        url: 'https://www.twse.com.tw/exchangeReport/TWTB8U?startDate=20250821&endDate=20260821&response=json',
        raw_sha256: SHA.exclusion,
      }, {
        dataset: 'TPEx tpex_spendi_history',
        url: 'https://www.tpex.org.tw/openapi/v1/tpex_spendi_history',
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

test('v3 母體數量由 frozen source 決定，不把八檔寫死', () => {
  const inputs = makeInputs()
  inputs.lock.scoring_population.codes = inputs.lock.scoring_population.codes.slice(0, 7)
  inputs.sourceCalls = inputs.sourceCalls.slice(0, 7)
  const doc = buildRevealScanContract(inputs)
  assert.equal(validateRevealScanContract(doc, inputs.lock), true)
  assert.deepEqual(doc.rows.map((row) => row.id), inputs.lock.scoring_population.codes)
})

test('stored checker：既有 contract 必須重走 validator，不能靠檔案存在冒充 canonical', (t) => {
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'reveal-scan-check-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  const episodeDir = path.join(podcastDir, 'ep48')
  fs.mkdirSync(episodeDir)
  const { inputs, doc } = buildValid()
  fs.writeFileSync(path.join(episodeDir, 'definition-lock.json'), JSON.stringify(inputs.lock))
  fs.writeFileSync(path.join(episodeDir, 'reveal-scan-contract.json'), JSON.stringify(doc))
  assert.throws(
    () => checkStoredRevealScan({ episodeArg: 'ep48', podcastDir }),
    /缺 content-addressed raw/,
    'stored checker 缺 raw 必須 fail-closed，不能把結構自洽當官方證據',
  )

  const downgradedLock = structuredClone(inputs.lock)
  delete downgradedLock.price_window
  fs.writeFileSync(path.join(episodeDir, 'definition-lock.json'), JSON.stringify(downgradedLock))
  assert.throws(
    () => checkStoredRevealScan({ episodeArg: 'ep48', podcastDir }),
    /price_window/,
    'v3 適用性不得靠刪 lock.price_window 降級成 legacy',
  )
  fs.writeFileSync(path.join(episodeDir, 'definition-lock.json'), JSON.stringify(inputs.lock))

  doc.rows[0].market = null
  fs.writeFileSync(path.join(episodeDir, 'reveal-scan-contract.json'), JSON.stringify(doc))
  assert.throws(
    () => checkStoredRevealScan({ episodeArg: 'ep48', podcastDir }),
    /缺 market 或 market 不合法/,
  )
})

test('previousTradingSession 必須與 definition-lock.price_window.start_expected 相等', () => {
  const lock = makeLock()
  lock.price_window.start_expected = '2026-08-13'
  assert.throws(
    () => deriveWindowsFromPinnedCalendar(lock, makeCalendar()),
    /previousTradingSession.*2026-08-14.*start_expected=2026-08-13/,
  )
})

test('exclusion positive-control 用滾動 12 個月，跨年週與閏日都不丟 price window 前段', () => {
  assert.deepEqual(
    exclusionCoverageWindow({ start: '2025-12-26', end: '2026-01-02' }),
    { start: '2025-01-02', end: '2026-01-02' },
  )
  assert.deepEqual(
    exclusionCoverageWindow({ start: '2024-02-23', end: '2024-02-29' }),
    { start: '2023-02-28', end: '2024-02-29' },
  )
  assert.throws(
    () => exclusionCoverageWindow({ start: '2024-01-01', end: '2026-01-02' }),
    /未覆蓋 price_window\.start/,
    'price window 超過一年時不能默默丟掉前段',
  )
})

test('previousTradingSession 有多個完整候選時必須取 observation start 前最後一個', () => {
  const calendar = makeCalendar()
  calendar.observations.unshift({
    date: '2026-08-13',
    status: 'COMPLETE',
    twse_source_sha256: SHA.twse,
    tpex_source_sha256: SHA.tpex,
  })
  const resealed = sealTradingCalendar({ ...calendar, snapshot_sha256: undefined })
  assert.equal(deriveWindowsFromPinnedCalendar(makeLock(), resealed).priceWindow.start, '2026-08-14')
})

test('episode identity：ep48 argv 不得配別集 definition-lock', () => {
  const inputs = makeInputs()
  inputs.lock.episode = 'EP46'
  assert.throws(() => buildRevealScanContract(inputs), /definition-lock\.episode=EP46.*argv EP48/)
})

test('mutation：連 calendar snapshot 一起重簽也不能把 previous session 偷換成 2026-08-13(Thu)', () => {
  const { inputs, doc } = buildValid()
  const observations = doc.meta.trading_calendar.observations.map((row) => (
    row.date === '2026-08-14' ? { ...row, status: 'CLOSED' } : row
  ))
  observations.unshift({
    date: '2026-08-13',
    status: 'COMPLETE',
    twse_source_sha256: SHA.twse,
    tpex_source_sha256: SHA.tpex,
  })
  doc.meta.trading_calendar = sealTradingCalendar({
    ...doc.meta.trading_calendar,
    observations,
  })
  assert.throws(
    () => validateRevealScanContract(doc, inputs.lock),
    /previousTradingSession.*2026-08-13.*start_expected=2026-08-14/,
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

test('legacy ep40/42/44/46：7/8/11 檔與 ep40 重複物種都不破壞相容 resolver', () => {
  const podcastDir = path.resolve(import.meta.dirname, '..')
  const expected = {
    ep40: '2026-07-17',
    ep42: '2026-07-24',
    ep44: '2026-07-31',
    ep46: '2026-08-07',
  }
  for (const [episode, baseDay] of Object.entries(expected)) {
    const lock = JSON.parse(fs.readFileSync(path.join(podcastDir, episode, 'definition-lock.json')))
    const scan = JSON.parse(fs.readFileSync(path.join(podcastDir, episode, 'reveal-scan-contract.json')))
    assert.equal(
      resolveRevealScanWindows({ lock, scan }).priceWindow.start,
      baseDay,
      `${episode} legacy base day`,
    )
    assert.equal(
      checkStoredRevealScan({ episodeArg: episode, podcastDir }).rows.length,
      scan.rows.length,
      `${episode} legacy stored checker`,
    )
  }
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
    /scoring ids.*缺 6515|rows 必須 exact/,
  )

  const extraRow = buildValid()
  extraRow.doc.rows.push({ ...extraRow.doc.rows[0], id: '9999' })
  assert.throws(
    () => validateRevealScanContract(extraRow.doc, extraRow.inputs.lock),
    /scoring ids.*多 9999|rows 必須 exact/,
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

test('多公司行動依日序複利：配股＋現增後的現金股利要乘新股數', () => {
  const inputs = makeInputs()
  inputs.corporateActions = [{
    code: '2347',
    date: '2026-08-18',
    cash_dividend: 0,
    stock_dividend_ratio: 0.1,
    subscription_ratio: 0.2,
    subscription_price: 85,
    source_evidence_id: 'twse_corporate_actions',
  }, {
    code: '2347',
    date: '2026-08-19',
    cash_dividend: 2,
    stock_dividend_ratio: 0,
    subscription_ratio: 0,
    subscription_price: 0,
    source_evidence_id: 'twse_corporate_actions',
  }]
  const row = buildRevealScanContract(inputs).rows.find((candidate) => candidate.id === '2347')
  assert.equal(row.ending_shares_per_initial_share, 1.3)
  assert.equal(row.cash_dividend_per_share, 2.6)
  assert.equal(row.subscription_cost_per_initial_share, 17)
  assert.equal(row.adj_pct, 28.6)
  assert.equal(row.published_return_pct, 28.6)
  assert.deepEqual(row.corporate_action_types, ['cash_dividend', 'stock_dividend', 'subscription'])
})

test('mutation：8299 公司行動若誤接 TWSE source 必紅；同 code/date 重複事件必紅', () => {
  const wrongMarket = makeInputs()
  wrongMarket.corporateActions = [{
    code: '8299',
    date: '2026-08-19',
    cash_dividend: 2,
    stock_dividend_ratio: 0,
    subscription_ratio: 0,
    subscription_price: 0,
    source_evidence_id: 'twse_corporate_actions',
  }]
  assert.throws(() => buildRevealScanContract(wrongMarket), /來源.*與行情市場 tpex 不一致/)

  const duplicate = makeInputs()
  const action = {
    code: '2347',
    date: '2026-08-19',
    cash_dividend: 2,
    stock_dividend_ratio: 0,
    subscription_ratio: 0,
    subscription_price: 0,
    source_evidence_id: 'twse_corporate_actions',
  }
  duplicate.corporateActions = [action, { ...action }]
  assert.throws(() => buildRevealScanContract(duplicate), /重複 code\/date/)
})

test('mutation：停牌／缺價與 exclusion event 都 fail closed', () => {
  const missingQuote = makeInputs()
  delete missingQuote.marketDays['2026-08-19'].twse.quotes['2347']
  assert.throws(() => buildRevealScanContract(missingQuote), /缺官方收盤（停牌或資料缺口）/)

  const exclusion = makeInputs()
  exclusion.exclusionChecks.tpex_target_suspension_rows = 1
  assert.throws(() => buildRevealScanContract(exclusion), /exclusion_checks 必須三項皆 0/)
})

test('mutation：source trace、benchmark 與 exclusion 的 pinned SHA/dataset 漂移必紅', () => {
  const trace = buildValid()
  trace.doc.rows[0].source_trace[0].raw_sha256 = null
  assert.throws(() => validateRevealScanContract(trace.doc, trace.inputs.lock), /缺 pinned raw SHA|cardinality 不一致/)

  const benchmark = buildValid()
  benchmark.doc.meta.benchmark.raw_sha256[0] = null
  assert.throws(
    () => validateRevealScanContract(benchmark.doc, benchmark.inputs.lock),
    /缺 pinned raw SHA|benchmark 缺兩端官方 URL\/raw SHA/,
  )

  const exclusion = buildValid()
  exclusion.doc.meta.corporate_action_exclusion_checks.sources[0].dataset = 'TWSE fake'
  assert.throws(() => validateRevealScanContract(exclusion.doc, exclusion.inputs.lock), /dataset 集合不符|不在官方 source allowlist/)
})

test('mutation：stored validator 不接受假官方、假 evidence、錯 types/version/name/date', () => {
  const evil = buildValid()
  evil.doc.rows[0].source_trace[0].urls[0] = 'https://evil.invalid/fake'
  assert.throws(() => validateRevealScanContract(evil.doc, evil.inputs.lock), /官方 endpoint/)

  const fakeEvidence = makeInputs()
  fakeEvidence.corporateActions = [{
    code: '2347', date: '2026-08-19', cash_dividend: 2,
    stock_dividend_ratio: 0, subscription_ratio: 0, subscription_price: 0,
    source_evidence_id: 'fake',
  }]
  fakeEvidence.corporateActionSources.push({
    source_id: 'fake',
    dataset: 'TWSE TWT49U/TWT49UDetail',
    url: fakeEvidence.corporateActionSources[0].url,
    raw_sha256: '7'.repeat(64),
  })
  assert.throws(() => buildRevealScanContract(fakeEvidence), /source_id.*重複|source_evidence_id.*不一致/)

  const wrongTypes = makeInputs()
  wrongTypes.corporateActions = [{
    code: '2347', date: '2026-08-19', cash_dividend: 2,
    stock_dividend_ratio: 0, subscription_ratio: 0, subscription_price: 0,
    source_evidence_id: 'twse_corporate_actions',
  }]
  const wrongTypesDoc = buildRevealScanContract(wrongTypes)
  const actionRow = wrongTypesDoc.rows.find((row) => row.id === '2347')
  actionRow.corporate_action_types = ['stock_dividend']
  assert.throws(() => validateRevealScanContract(wrongTypesDoc, wrongTypes.lock), /corporate_action_types.*不一致/)

  const duplicateStored = buildRevealScanContract(wrongTypes)
  const duplicateRow = duplicateStored.rows.find((row) => row.id === '2347')
  duplicateRow.corporate_actions.push({ ...duplicateRow.corporate_actions[0] })
  assert.throws(() => validateRevealScanContract(duplicateStored, wrongTypes.lock), /重複 code\/date/)

  const version = buildValid()
  version.doc.meta.contract_version = 'bogus'
  assert.throws(() => validateRevealScanContract(version.doc, version.inputs.lock), /contract_version/)

  const blankName = buildValid()
  blankName.doc.rows[0].name = ''
  assert.throws(() => validateRevealScanContract(blankName.doc, blankName.inputs.lock), /name 不得空白/)

  const wrongDate = buildValid()
  wrongDate.doc.rows[0].source_trace[0].urls[0] = wrongDate.doc.rows[0].source_trace[0].urls[0]
    .replace('date=20260814', 'date=20260813')
  assert.throws(() => validateRevealScanContract(wrongDate.doc, wrongDate.inputs.lock), /日期與 price_window 不一致/)

  const evilBenchmark = buildValid()
  evilBenchmark.doc.meta.benchmark.source_urls[0] = 'https://evil.invalid/fake'
  assert.throws(() => validateRevealScanContract(evilBenchmark.doc, evilBenchmark.inputs.lock), /benchmark source trace|官方 endpoint/)
})

test('official status：未知錯誤不得冒充休市／0 事件；只接受已驗 no-data 形狀', async () => {
  assert.throws(
    () => parseTwseDay({ stat: 'ERROR', tables: [] }, '2026-08-17'),
    /不在允許狀態/,
  )
  assert.deepEqual(
    parseTwseDay({ stat: '很抱歉，沒有符合條件的資料!', tables: [] }, '2026-02-17'),
    { status: 'CLOSED', quotes: {} },
  )
  assert.throws(
    () => parseTpexDay({ date: '20260817', stat: 'error', tables: [] }, '2026-08-17'),
    /stat=error 不合法/,
  )
  assert.deepEqual(
    parseTpexDay({
      date: '20260217', stat: 'ok',
      tables: [{ title: '上櫃股票行情', fields: [], data: [] }],
    }, '2026-02-17'),
    { status: 'CLOSED', quotes: {} },
  )
  assert.throws(
    () => twseEventRows({ stat: 'ERROR' }, 'TWSE TWTAUU', CODES, { start: '2026-08-14', end: '2026-08-21' }),
    /不在允許狀態/,
  )
  assert.throws(
    () => twseEventRows({
      stat: 'OK',
      title: '變更股票面額恢復買賣參考價格',
      params: { action: 'TWTB8U', startDate: '20260814', endDate: '20260821', response: 'json' },
      fields: ['恢復買賣日期', '股票代號'],
      data: [],
    }, 'TWSE TWTAUU', CODES, { start: '2026-08-14', end: '2026-08-21' }),
    /dataset fingerprint/,
    'TWTAUU/TWTB8U 真官方 raw 也不得互換',
  )
  assert.deepEqual(
    twseEventRows({
      stat: 'OK',
      title: '114年08月21日 至 115年08月21日 股票減資恢復買賣參考價格',
      strDate: '20250821',
      endDate: '20260821',
      fields: ['恢復買賣日期', '股票代號'],
      data: [['115年01月12日', '1414']],
    }, 'TWSE TWTAUU', CODES, { start: '2026-08-14', end: '2026-08-21' }, {
      responseWindow: { start: '2025-08-21', end: '2026-08-21' },
      requireBindableBody: true,
    }),
    [],
    'TWTAUU 真官方 strDate/endDate shape 要能通過 positive-control 驗證',
  )
  assert.throws(
    () => twseEventRows({ stat: '很抱歉，沒有符合條件的資料!' }, 'TWSE TWTB8U', CODES, {
      start: '2026-08-14', end: '2026-08-21',
    }, {
      responseWindow: { start: '2025-08-21', end: '2026-08-21' },
      requireBindableBody: true,
    }),
    /coverage probe 不得以 generic NO_DATA/,
    'TWTB8U 不得被跨請求共用的 generic body 頂掉',
  )
  const coverageOptions = {
    responseWindow: { start: '2025-08-21', end: '2026-08-21' },
    requireBindableBody: true,
    requireData: false,
  }
  const twseCoverageFixtures = [{
    dataset: 'TWSE TWTAUU',
    response: {
      stat: 'OK', title: '股票減資恢復買賣參考價格', strDate: '20250821', endDate: '20260821',
      fields: ['恢復買賣日期', '股票代號'],
    },
  }, {
    dataset: 'TWSE TWTB8U',
    response: {
      stat: 'OK', title: '變更股票面額恢復買賣參考價格',
      params: { action: 'TWTB8U', startDate: '20250821', endDate: '20260821', response: 'json' },
      fields: ['恢復買賣日期', '股票代號'],
    },
  }]
  const malformedCoverageRows = [
    { row: [], error: /欄數必須 exact/ },
    { row: ['115年01月12日', '1414', '多餘欄'], error: /欄數必須 exact/ },
    { row: [null, null], error: /股票代號不合法/ },
    { row: ['garbage', '9999'], error: /恢復買賣日期無法解析/ },
    { row: ['114年08月20日', '1414'], error: /不在 coverage/ },
  ]
  for (const { dataset, response } of twseCoverageFixtures) {
    for (const { row, error } of malformedCoverageRows) {
      assert.throws(
        () => twseEventRows({ ...response, data: [row] }, dataset, CODES, {
          start: '2026-08-14', end: '2026-08-21',
        }, coverageOptions),
        error,
        `${dataset} 必須先逐列驗完整 positive-control schema，再過濾非目標 code`,
      )
    }
  }
  assert.deepEqual(
    twseEventRows({
      stat: 'OK', title: '變更股票面額恢復買賣參考價格',
      params: { action: 'TWTB8U', startDate: '20230712', endDate: '20240712', response: 'json' },
      fields: ['恢復買賣日期', '股票代號'], data: [],
    }, 'TWSE TWTB8U', CODES, { start: '2024-07-11', end: '2024-07-12' }, {
      responseWindow: { start: '2023-07-12', end: '2024-07-12' },
      requireBindableBody: true,
      requireData: false,
    }),
    [],
    '官方可綁定的 TWTB8U 空表就是 0 事件，不得因稀疏資料鎖死 producer',
  )
  assert.throws(
    () => tpexSuspensionRows([{
      ExRrightsExDividendDate: '1150812',
      SecuritiesCompanyCode: '6023',
    }], CODES, { start: '2026-08-14', end: '2026-08-21' }),
    /dataset fingerprint 欄 DateOfSuspendedTrading/,
    '除權息 array 不得冒充停復牌 dataset',
  )
  await assert.rejects(
    () => collectCorporateActions({
      priceWindow: { start: '2026-08-14', end: '2026-08-21' },
      codes: CODES,
      fetcher: async (url) => ({
        json: url.includes('TWT49U') ? { stat: 'ERROR' } : [],
        raw_sha256: '6'.repeat(64),
      }),
    }),
    /TWSE TWT49U stat=ERROR 不在允許狀態/,
  )
})

test('TWT49UDetail 只接受真實小寫 ok／exact code；TPEx 滾動快照必須覆蓋起點', async () => {
  const parent = {
    stat: 'OK',
    strDate: '20260814',
    endDate: '20260821',
    fields: ['資料日期', '股票代號', '權值+息值', '權/息', '詳細資料'],
    data: [['115年08月19日', '2347', '0', '權', '2347,20260819']],
  }
  const detail = {
    stat: 'ok',
    fields: [
      '股票代號', '(每股配發現金股利)除息',
      'A. 按普通股股東持股比例每千股無償配股', '按股東持股比例每千股認購', '每股認購金額',
    ],
    data: [['2347  ', '1 元／股', '100 股', '0 股', '0 元／股']],
  }
  const tpexCoverage = [{
    ExRrightsExDividendDate: '1150812',
    SecuritiesCompanyCode: '6023',
  }]
  const responseFor = (detailJson) => async (url) => ({
    json: url.includes('TWT49UDetail')
      ? detailJson
      : url.includes('TWT49U?')
        ? parent
        : tpexCoverage,
    raw_sha256: '6'.repeat(64),
  })
  const result = await collectCorporateActions({
    priceWindow: { start: '2026-08-14', end: '2026-08-21' },
    codes: CODES,
    fetcher: responseFor(detail),
  })
  assert.equal(result.actions[0].code, '2347')
  assert.equal(result.actions[0].stock_dividend_ratio, 0.1)

  await assert.rejects(
    () => collectCorporateActions({
      priceWindow: { start: '2026-08-14', end: '2026-08-21' },
      codes: CODES,
      fetcher: responseFor({ ...detail, stat: 'ERROR' }),
    }),
    /TWT49UDetail.*stat=ERROR.*ok/,
  )
  const shortWindowResponse = async (url) => ({
    json: url.includes('TWT49U?')
      ? { ...parent, endDate: '20260818' }
      : url.includes('TWT49UDetail')
        ? detail
        : tpexCoverage,
    raw_sha256: '6'.repeat(64),
  })
  await assert.rejects(
    () => collectCorporateActions({
      priceWindow: { start: '2026-08-14', end: '2026-08-21' },
      codes: CODES,
      fetcher: shortWindowResponse,
    }),
    /response range=20260814→20260818.*20260814→20260821 不一致/,
  )
  await assert.rejects(
    () => collectCorporateActions({
      priceWindow: { start: '2026-08-14', end: '2026-08-21' },
      codes: CODES,
      fetcher: async (url) => ({
        json: url.includes('TWT49U')
          ? {
              stat: '很抱歉，沒有符合條件的資料!',
              strDate: '20260814',
              endDate: '20260821',
              data: [],
            }
          : [{ ExRrightsExDividendDate: '1150815', SecuritiesCompanyCode: '6023' }],
        raw_sha256: '6'.repeat(64),
      }),
    }),
    /滾動快照最早只到 2026-08-15\(Sat\).*未覆蓋.*2026-08-14\(Fri\)/,
  )
})

test('reveal-daily v3：codes、pinned sessions、source SHA、open/close 都須 exact', () => {
  const { inputs, doc: scan } = buildValid()
  const daily = {
    episode: 'ep48',
    base_day: '2026-08-14',
    price_window: { start: '2026-08-14', end: '2026-08-21' },
    observation_window: { start: '2026-08-17', end: '2026-08-21' },
    official_trading_days: 5,
    official_source_sha256: Object.fromEntries(PRICE_DATES.map((date) => [date, {
      twse: SHA.twse,
      tpex: SHA.tpex,
    }])),
    series: Object.fromEntries(CODES.map((code) => [code, PRICE_DATES.map((date) => ({
      date, open: 100, close: 101,
    }))])),
  }
  assert.equal(validateRevealDailyContract({ lock: inputs.lock, scan, daily, episodeArg: 'ep48' }), true)

  const wrongEpisode = structuredClone(daily)
  wrongEpisode.episode = 'ep49'
  assert.throws(
    () => validateRevealDailyContract({ lock: inputs.lock, scan, daily: wrongEpisode, episodeArg: 'ep49' }),
    /definition-lock\.episode=EP48.*ep49 不一致/,
  )

  const downgradedLock = structuredClone(inputs.lock)
  delete downgradedLock.price_window
  assert.throws(
    () => validateRevealDailyContract({ lock: downgradedLock, scan, daily, episodeArg: 'ep48' }),
    /price_window/,
    'daily checker 不得因 lock.price_window 被刪而降級',
  )

  const missingDay = structuredClone(daily)
  missingDay.series['8299'].splice(2, 1)
  assert.throws(
    () => validateRevealDailyContract({ lock: inputs.lock, scan, daily: missingDay, episodeArg: 'ep48' }),
    /dates 與 pinned sessions 不一致/,
  )
  const wrongSha = structuredClone(daily)
  wrongSha.official_source_sha256['2026-08-21'].tpex = '9'.repeat(64)
  assert.throws(
    () => validateRevealDailyContract({ lock: inputs.lock, scan, daily: wrongSha, episodeArg: 'ep48' }),
    /source SHA.*不一致/,
  )
  const nullOpen = structuredClone(daily)
  nullOpen.series['2347'][0].open = null
  assert.throws(
    () => validateRevealDailyContract({ lock: inputs.lock, scan, daily: nullOpen, episodeArg: 'ep48' }),
    /null 不得 coercion/,
  )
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
  const implementation = fs.readFileSync(new URL('./collect-reveal-scan.mjs', import.meta.url), 'utf8')
  assert.equal(
    [...implementation.matchAll(/\bfetcher\s*\(/g)].length,
    1,
    '官方 fetcher 只能在 fetchPinned 內呼叫，不得新增 bypass callsite',
  )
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

test('stored v3 checker 要將 row.name exact 綁定 locked source snapshot', () => {
  const podcastDir = path.resolve(import.meta.dirname, '..')
  const lock = JSON.parse(fs.readFileSync(path.join(podcastDir, 'ep48', 'definition-lock.json')))
  const scan = JSON.parse(fs.readFileSync(path.join(podcastDir, 'ep48', 'reveal-scan-contract.json')))
  scan.rows[0].name = '完全錯的公司名'
  assert.throws(
    () => validateRevealScanContract(scan, lock, { podcastDir }),
    /locked source snapshot name/,
  )

  const daily = JSON.parse(fs.readFileSync(path.join(podcastDir, 'ep48', 'reveal-daily.json')))
  assert.throws(
    () => validateRevealDailyContract({ lock, scan, daily, episodeArg: 'ep48', podcastDir }),
    /locked source snapshot name/,
    'standalone daily checker 也必須重驗 upstream scan evidence',
  )
})
