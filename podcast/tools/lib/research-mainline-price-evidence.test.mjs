import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import {
  buildRevealScanContract,
  sealTradingCalendar,
} from '../collect-reveal-scan.mjs'
import { loadResearchMainlinePriceEvidenceResolver } from './research-mainline-price-evidence.mjs'

const EPISODE = 'ep48'
const STOCK_ID = '2347'
const DATES = [
  '2026-08-14',
  '2026-08-17',
  '2026-08-18',
  '2026-08-19',
  '2026-08-20',
  '2026-08-21',
]

const sha256 = (raw) => createHash('sha256').update(raw).digest('hex')

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const raw = `${JSON.stringify(value, null, 2)}\n`
  fs.writeFileSync(file, raw)
  return sha256(raw)
}

function pinRaw(podcastDir, value) {
  const raw = JSON.stringify(value)
  const hash = sha256(raw)
  const file = path.join(podcastDir, 'data', 'raw', `${hash}.json`)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, raw)
  return { hash, file }
}

function marketPayloads(date, index) {
  const compact = date.replaceAll('-', '')
  const open = 99 + index
  const close = 100 + index
  return {
    open,
    close,
    twse: {
      date: compact,
      stat: 'OK',
      tables: [{
        title: `${date} 每日收盤行情`,
        fields: ['證券代號', '證券名稱', '開盤價', '收盤價'],
        data: [[STOCK_ID, '聯強', String(open), String(close)]],
      }],
    },
    tpex: {
      date: compact,
      stat: 'ok',
      tables: [{
        title: `${date} 上櫃股票行情`,
        fields: ['代號', '名稱', '收盤', '開盤'],
        data: [['8299', '群聯', '500', '495']],
      }],
    },
  }
}

function benchmarkPayload(date, value) {
  return {
    date: date.replaceAll('-', ''),
    stat: 'OK',
    tables: [{
      title: '報酬指數(臺灣證券交易所)',
      fields: ['報酬指數', '收盤指數'],
      data: [['發行量加權股價報酬指數', String(value)]],
    }],
  }
}

function fixture(t) {
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'research-mainline-price-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  const episodeDir = path.join(podcastDir, EPISODE)
  fs.mkdirSync(episodeDir, { recursive: true })

  const sourceSnapshot = {
    calls: [{ code: STOCK_ID, name: '聯強', scored: true }],
  }
  const sourcePath = path.join(podcastDir, 'ep46', 'published-calls.json')
  const sourceSha = writeJson(sourcePath, sourceSnapshot)
  const lock = {
    episode: 'EP48',
    scoring_population: {
      codes: [STOCK_ID],
      source_episode: 'EP46',
      source_published_snapshot: {
        path: 'ep46/published-calls.json',
        sha256: sourceSha,
      },
    },
    evaluation_window: { start: '2026-08-17', end: '2026-08-21' },
    price_window: {
      start_rule: 'previous_trading_session(evaluation_window.start)',
      start_expected: '2026-08-14',
      end: '2026-08-21',
    },
  }

  const marketDays = {}
  const sourceHashes = {}
  const rawFiles = {}
  for (const [index, date] of DATES.entries()) {
    const payload = marketPayloads(date, index)
    const twse = pinRaw(podcastDir, payload.twse)
    const tpex = pinRaw(podcastDir, payload.tpex)
    rawFiles[`${date}:twse`] = twse.file
    rawFiles[`${date}:tpex`] = tpex.file
    sourceHashes[date] = { twse: twse.hash, tpex: tpex.hash }
    marketDays[date] = {
      date,
      status: 'COMPLETE',
      twse: {
        url: `https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=${date.replaceAll('-', '')}&type=ALLBUT0999&response=json`,
        raw_sha256: twse.hash,
        quotes: { [STOCK_ID]: { name: '聯強', close: payload.close } },
      },
      tpex: {
        url: `https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes?date=${encodeURIComponent(date.replaceAll('-', '/'))}&response=json`,
        raw_sha256: tpex.hash,
        quotes: { '8299': { name: '群聯', close: 500 } },
      },
    }
  }
  const calendar = sealTradingCalendar({
    contract_version: 'dual-market-session-calendar-v1',
    source_policy: 'fixture official dual market intersection',
    fetch_policy: 'force_refresh',
    observations: DATES.map((date) => ({
      date,
      status: 'COMPLETE',
      twse_source_sha256: sourceHashes[date].twse,
      tpex_source_sha256: sourceHashes[date].tpex,
    })),
  })

  const benchmarkStart = pinRaw(podcastDir, benchmarkPayload(DATES[0], 1000))
  const benchmarkEnd = pinRaw(podcastDir, benchmarkPayload(DATES.at(-1), 1010))
  const twseActions = pinRaw(podcastDir, {
    stat: 'OK',
    strDate: '20260814',
    endDate: '20260821',
    fields: ['資料日期', '股票代號', '權值+息值', '權/息', '詳細資料'],
    data: [],
  })
  const reduction = pinRaw(podcastDir, {
    stat: 'OK',
    title: '上市公司減資恢復買賣參考價格',
    strDate: '20250821',
    endDate: '20260821',
    fields: ['恢復買賣日期', '股票代號'],
    data: [],
  })
  const parValue = pinRaw(podcastDir, {
    stat: 'OK',
    title: '上市公司變更股票面額恢復買賣參考價格',
    params: {
      action: 'TWTB8U',
      startDate: '20250821',
      endDate: '20260821',
      response: 'json',
    },
    fields: ['恢復買賣日期', '股票代號'],
    data: [],
  })
  const tpexSuspension = pinRaw(podcastDir, [{
    SecuritiesCompanyCode: '9999',
    DateOfSuspendedTrading: '1150101',
    DateOfResumedTrading: '1150102',
  }])

  const scan = buildRevealScanContract({
    episodeArg: EPISODE,
    lock,
    sourceCalls: sourceSnapshot.calls,
    calendar,
    marketDays,
    benchmark: {
      name: '發行量加權股價報酬指數',
      start_date: DATES[0],
      start_value: 1000,
      end_date: DATES.at(-1),
      end_value: 1010,
      return_pct: 1,
      source_urls: [
        'https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=20260814&type=IND&response=json',
        'https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=20260821&type=IND&response=json',
      ],
      raw_sha256: [benchmarkStart.hash, benchmarkEnd.hash],
    },
    corporateActions: [],
    corporateActionSources: [{
      source_id: 'twse_corporate_actions',
      dataset: 'TWSE TWT49U/TWT49UDetail',
      url: 'https://www.twse.com.tw/rwd/zh/exRight/TWT49U?startDate=20260814&endDate=20260821&response=json',
      raw_sha256: twseActions.hash,
    }],
    exclusionChecks: {
      twse_reduction_resume_rows: 0,
      twse_par_value_resume_rows: 0,
      tpex_target_suspension_rows: 0,
      sources: [{
        dataset: 'TWSE TWTAUU',
        url: 'https://www.twse.com.tw/exchangeReport/TWTAUU?startDate=20250821&endDate=20260821&response=json',
        raw_sha256: reduction.hash,
      }, {
        dataset: 'TWSE TWTB8U',
        url: 'https://www.twse.com.tw/exchangeReport/TWTB8U?startDate=20250821&endDate=20260821&response=json',
        raw_sha256: parValue.hash,
      }, {
        dataset: 'TPEx tpex_spendi_history',
        url: 'https://www.tpex.org.tw/openapi/v1/tpex_spendi_history',
        raw_sha256: tpexSuspension.hash,
      }],
    },
  })

  const daily = {
    episode: EPISODE,
    base_day: DATES[0],
    price_window: { start: DATES[0], end: DATES.at(-1) },
    observation_window: { start: DATES[1], end: DATES.at(-1) },
    official_trading_days: DATES.length - 1,
    official_source_sha256: Object.fromEntries(DATES.map((date) => [date, sourceHashes[date]])),
    series: {
      [STOCK_ID]: DATES.map((date, index) => ({
        date,
        open: 99 + index,
        close: 100 + index,
      })),
    },
  }
  writeJson(path.join(episodeDir, 'definition-lock.json'), lock)
  writeJson(path.join(episodeDir, 'reveal-scan-contract.json'), scan)
  const dailyPath = path.join(episodeDir, 'reveal-daily.json')
  const dailySha = writeJson(dailyPath, daily)
  return {
    podcastDir,
    artifactRef: { path: `${EPISODE}/reveal-daily.json`, sha256: dailySha },
    rawFiles,
  }
}

test('resolver 先重播 official raw，再依 stock/date/field 取嚴格正數', (t) => {
  const fx = fixture(t)
  const resolver = loadResearchMainlinePriceEvidenceResolver({
    podcastDir: fx.podcastDir,
    artifactRef: fx.artifactRef,
  })
  assert.equal(resolver.episode, EPISODE)
  assert.equal(resolver.resolve({ stock_id: STOCK_ID, date: '2026-08-14', field: 'open' }), 99)
  assert.equal(resolver.resolve({ stock_id: STOCK_ID, date: '2026-08-21', field: 'close' }), 105)
})

test('wrong artifact ref hash fail closed', (t) => {
  const fx = fixture(t)
  assert.throws(
    () => loadResearchMainlinePriceEvidenceResolver({
      podcastDir: fx.podcastDir,
      artifactRef: { ...fx.artifactRef, sha256: '0'.repeat(64) },
    }),
    /sha256 與 reveal-daily current bytes 不一致/u,
  )
})

test('wrong date、field 與 missing code 都不得 fallback', (t) => {
  const fx = fixture(t)
  const resolver = loadResearchMainlinePriceEvidenceResolver({
    podcastDir: fx.podcastDir,
    artifactRef: fx.artifactRef,
  })
  assert.throws(
    () => resolver.resolve({ stock_id: STOCK_ID, date: '2026-08-13', field: 'open' }),
    /缺 stock_id=2347 date=2026-08-13/u,
  )
  assert.throws(
    () => resolver.resolve({ stock_id: STOCK_ID, date: '2026-08-14', field: 'high' }),
    /field 只能是 open 或 close/u,
  )
  assert.throws(
    () => resolver.resolve({ stock_id: '9999', date: '2026-08-14', field: 'open' }),
    /缺 stock_id=9999/u,
  )
})

test('pinned official raw bytes 漂移時，即使 reveal-daily ref 未變也必紅', (t) => {
  const fx = fixture(t)
  fs.appendFileSync(fx.rawFiles['2026-08-14:twse'], ' ')
  assert.throws(
    () => loadResearchMainlinePriceEvidenceResolver({
      podcastDir: fx.podcastDir,
      artifactRef: fx.artifactRef,
    }),
    /raw.*SHA 與.*不一致/u,
  )
})
