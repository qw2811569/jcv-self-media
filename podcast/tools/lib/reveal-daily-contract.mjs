import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import { colIndex, num } from './market-fetch.mjs'
import { strictPositive } from './strict-number.mjs'
import {
  parseTpexDay,
  parseTwseDay,
  resolveRevealScanWindows,
  validateRevealScanContract,
} from '../collect-reveal-scan.mjs'

function fail(message) {
  throw new Error(message)
}

function exactStrings(actual, expected, label) {
  if (!Array.isArray(actual) || new Set(actual).size !== actual.length) fail(`${label} 有重複／不是 array`)
  const left = [...actual].map(String).sort()
  const right = [...expected].map(String).sort()
  if (JSON.stringify(left) !== JSON.stringify(right)) fail(`${label} 集合不相等`)
}

function readRaw(podcastDir, hash, label) {
  const file = path.join(podcastDir, 'data', 'raw', `${hash}.json`)
  if (!fs.existsSync(file)) fail(`${label} 缺 raw ${hash}`)
  const raw = fs.readFileSync(file)
  const actual = crypto.createHash('sha256').update(raw).digest('hex')
  if (actual !== hash) fail(`${label} raw SHA 與內容不一致`)
  try {
    return JSON.parse(raw.toString('utf8'))
  } catch {
    fail(`${label} raw 不是 JSON`)
  }
}

function table(json, keyword) {
  return (json?.tables ?? []).find((candidate) => String(candidate?.title ?? '').includes(keyword)) ?? null
}

function rawOhlc(json, market, date) {
  const parsed = market === '上櫃' ? parseTpexDay(json, date) : parseTwseDay(json, date)
  if (parsed.status !== 'COMPLETE') fail(`${market} ${date} raw 不是 COMPLETE`)
  const target = table(json, market === '上櫃' ? '上櫃股票行情' : '每日收盤行情')
  const codeIndex = colIndex(target.fields, market === '上櫃' ? '代號' : '證券代號', '股票代號')
  const openIndex = colIndex(target.fields, market === '上櫃' ? '開盤' : '開盤價')
  const result = {}
  for (const row of target.data) {
    const code = String(row[codeIndex] ?? '').trim()
    if (!Object.hasOwn(parsed.quotes, code)) continue
    result[code] = { open: num(row[openIndex]), close: parsed.quotes[code].close }
  }
  return result
}

export function validateRevealDailyContract({ lock, scan, daily, episodeArg, podcastDir = null }) {
  if (!daily || typeof daily !== 'object' || Array.isArray(daily)) fail('reveal-daily root 必須是 object')
  if (lock?.episode !== String(episodeArg ?? '').toUpperCase()) {
    fail(`definition-lock.episode=${lock?.episode ?? '缺值'} 與 ${episodeArg} 不一致`)
  }
  const windows = resolveRevealScanWindows({ lock, scan })
  const isV3 = Number(String(episodeArg).slice(2)) >= 48
    || Boolean(lock?.price_window)
    || scan?.meta?.contract_version === 'v3-typed-windows'
  if (isV3) validateRevealScanContract(scan, lock, { podcastDir })
  const codes = lock.scoring_population.codes.map(String)

  if (daily.episode !== episodeArg) fail(`reveal-daily.episode=${daily.episode} 與 ${episodeArg} 不一致`)
  if (daily.base_day !== windows.priceWindow.start) fail('reveal-daily.base_day 與 price_window.start 不一致')
  if (isV3 && JSON.stringify(daily.price_window) !== JSON.stringify({
    start: windows.priceWindow.start,
    end: windows.priceWindow.end,
  })) fail('reveal-daily.price_window 不一致')
  if (JSON.stringify(daily.observation_window) !== JSON.stringify({
    start: windows.observationWindow.start,
    end: windows.observationWindow.end,
  })) fail('reveal-daily.observation_window 不一致')
  if (!daily.series || typeof daily.series !== 'object' || Array.isArray(daily.series)) fail('reveal-daily.series 不合法')
  exactStrings(Object.keys(daily.series), codes, 'reveal-daily series codes')

  const expectedDates = isV3
    ? [windows.priceWindow.start, ...windows.priceWindow.session_dates]
    : null
  if (isV3 && daily.official_trading_days !== windows.observationWindow.session_dates.length) {
    fail('reveal-daily.official_trading_days 與 pinned observation sessions 不一致')
  }

  for (const code of codes) {
    const rows = daily.series[code]
    if (!Array.isArray(rows) || rows.length === 0) fail(`${code} reveal-daily series 缺列`)
    const dates = rows.map((row) => String(row?.date ?? ''))
    if (new Set(dates).size !== dates.length || dates.some((date, index) => index > 0 && date <= dates[index - 1])) {
      fail(`${code} reveal-daily 日期重複／未遞增`)
    }
    if (expectedDates && JSON.stringify(dates) !== JSON.stringify(expectedDates)) {
      fail(`${code} reveal-daily dates 與 pinned sessions 不一致`)
    }
    if (!expectedDates && (dates[0] !== windows.priceWindow.start || dates.at(-1) > windows.observationWindow.end)) {
      fail(`${code} legacy reveal-daily 日期窗不一致`)
    }
    for (const row of rows) {
      if (strictPositive(row.open) === null || strictPositive(row.close) === null) {
        fail(`${code} ${row.date} open/close 必須是嚴格正數，null 不得 coercion`)
      }
    }
  }

  if (isV3) {
    const evidence = daily.official_source_sha256
    if (!evidence || typeof evidence !== 'object' || Array.isArray(evidence)) fail('reveal-daily 缺 official_source_sha256')
    exactStrings(Object.keys(evidence), expectedDates, 'reveal-daily source dates')
    const calendarByDate = new Map(scan.meta.trading_calendar.observations.map((row) => [row.date, row]))
    for (const date of expectedDates) {
      const actual = evidence[date]
      const expected = calendarByDate.get(date)
      if (
        actual?.twse !== expected?.twse_source_sha256
        || actual?.tpex !== expected?.tpex_source_sha256
      ) fail(`reveal-daily ${date} source SHA 與 reveal-scan pinned calendar 不一致`)
    }
    if (podcastDir) {
      const rawByDate = new Map(expectedDates.map((date) => {
        const hashes = evidence[date]
        const twseRaw = readRaw(podcastDir, hashes.twse, `reveal-daily ${date} TWSE`)
        const tpexRaw = readRaw(podcastDir, hashes.tpex, `reveal-daily ${date} TPEx`)
        return [date, {
          twse: rawOhlc(twseRaw, '上市', date),
          tpex: rawOhlc(tpexRaw, '上櫃', date),
        }]
      }))
      const marketByCode = new Map(scan.rows.map((row) => [String(row.id), row.market]))
      for (const code of codes) {
        for (const row of daily.series[code]) {
          const raw = rawByDate.get(row.date)
          const twseQuote = raw.twse[code]
          const tpexQuote = raw.tpex[code]
          if (Boolean(twseQuote) === Boolean(tpexQuote)) fail(`${code} ${row.date} raw 不是 exact 單一市場`)
          const market = tpexQuote ? '上櫃' : '上市'
          const quote = tpexQuote ?? twseQuote
          if (market !== marketByCode.get(code)) fail(`${code} ${row.date} raw market 與 reveal-scan 不一致`)
          if (quote.open !== row.open || quote.close !== row.close) {
            fail(`${code} ${row.date} OHLC 與 pinned raw 不一致`)
          }
        }
      }
    }
  }
  return true
}
