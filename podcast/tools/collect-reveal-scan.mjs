#!/usr/bin/env node
// EP<N> 週五開獎的正式報酬 producer。
//
// 輸入 authority 只有 definition-lock.json：
//   - scoring_population.codes 決定 rows exact population
//   - evaluation_window 是觀察窗
//   - price_window 是計價窗契約；起點必須由 pinned 雙市場官方交易日曆導出
//
// 官方同一交易日盤後仍可能修訂，因此本檔每一個 HTTP request 都走
// fetchOfficial(..., { forceRefresh: true })。任何缺表、回傳日期不符、單市場缺日、
// 停牌、未涵蓋資本事件或非嚴格有限數都 BLOCK，不以 0／raw 報酬補洞。

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  colIndex,
  fetchOfficial,
  num,
  podcastDir as defaultPodcastDir,
  rocToIso,
  ymd,
} from './lib/market-fetch.mjs'
import { describeValue, strictFinite, strictPositive } from './lib/strict-number.mjs'

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const STOCK_ID = /^[1-9]\d{3}$/
const HEX64 = /^[0-9a-f]{64}$/
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const CALENDAR_LOOKBACK_DAYS = 14
const PINNED_FETCH_ATTEMPTS = 3
const PINNED_FETCH_BACKOFF_MS = [500, 1_500]
const BENCHMARK_NAME = '發行量加權股價報酬指數'
const SOURCE_POLICY = '上市收盤走 TWSE MI_INDEX、上櫃走 TPEx dailyQuotes。除權息走 TWSE TWT49U/TWT49UDetail 與 TPEx tpex_exright_prepost；另以 TWSE TWTAUU/TWTB8U、TPEx tpex_spendi_history 擋未涵蓋的減資、面額變更與停復牌事件。全程官方源，沒有把 raw 冒充 total return。'

export class RevealScanError extends Error {
  constructor(message) {
    super(message)
    this.name = 'RevealScanError'
  }
}

function fail(message) {
  throw new RevealScanError(message)
}

function parseIsoDate(value, label) {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) fail(`${label} 必須是 YYYY-MM-DD`)
  const [year, month, day] = value.split('-').map(Number)
  const parsed = new Date(Date.UTC(year, month - 1, day))
  if (
    parsed.getUTCFullYear() !== year
    || parsed.getUTCMonth() !== month - 1
    || parsed.getUTCDate() !== day
  ) fail(`${label} 不是有效日期：${value}`)
  return parsed
}

function addCalendarDays(value, delta) {
  const parsed = parseIsoDate(value, '日期')
  parsed.setUTCDate(parsed.getUTCDate() + delta)
  return parsed.toISOString().slice(0, 10)
}

function dateLabel(value) {
  const parsed = parseIsoDate(value, '日期標籤')
  return `${value}(${WEEKDAYS[parsed.getUTCDay()]})`
}

function weekdayDates(start, end) {
  parseIsoDate(start, '日期窗 start')
  parseIsoDate(end, '日期窗 end')
  if (start > end) fail(`日期窗顛倒：${start} → ${end}`)
  const dates = []
  for (let cursor = start; cursor <= end; cursor = addCalendarDays(cursor, 1)) {
    const weekday = parseIsoDate(cursor, '交易日曆日期').getUTCDay()
    if (weekday !== 0 && weekday !== 6) dates.push(cursor)
  }
  return dates
}

function stableValue(value) {
  if (Array.isArray(value)) return value.map(stableValue)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, stableValue(value[key])]))
  }
  return value
}

function sha256Value(value) {
  return crypto.createHash('sha256').update(JSON.stringify(stableValue(value))).digest('hex')
}

function sha256File(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}

function round(value, digits = 6) {
  const finite = strictFinite(value)
  if (finite === null) fail(`不能四捨五入非有限數：${describeValue(value)}`)
  const factor = 10 ** digits
  return Math.round((finite + Number.EPSILON) * factor) / factor
}

function strictNonNegative(value, label) {
  const finite = strictFinite(value)
  if (finite === null || finite < 0) fail(`${label}=${describeValue(value)} 必須是 >= 0 的有限數`)
  return finite
}

function officialNonNegative(value, label) {
  if (value === null || value === undefined) fail(`${label}=${describeValue(value)} 不是官方數字`)
  if (typeof value === 'boolean') fail(`${label}=${describeValue(value)} 不是官方數字`)
  if (typeof value === 'number') return strictNonNegative(value, label)
  const text = String(value).replaceAll(',', '').trim()
  if (!/^-?\d+(?:\.\d+)?$/.test(text)) fail(`${label}=${describeValue(value)} 解析不出官方數字`)
  const parsed = Number(text)
  return strictNonNegative(parsed, label)
}

function firstOfficialNumber(value, label) {
  if (value === null || value === undefined) fail(`${label}=${describeValue(value)} 不是官方數字`)
  const match = String(value).replaceAll(',', '').match(/-?\d+(?:\.\d+)?/)
  if (!match) fail(`${label}=${describeValue(value)} 解析不出官方數字`)
  return officialNonNegative(match[0], label)
}

function exactCodeSet(actual, expected, label) {
  const actualStrings = actual.map(String)
  const expectedStrings = expected.map(String)
  if (new Set(actualStrings).size !== actualStrings.length) fail(`${label} 有重複代碼`)
  const a = [...actualStrings].sort()
  const e = [...expectedStrings].sort()
  if (JSON.stringify(a) !== JSON.stringify(e)) {
    const missing = e.filter((code) => !a.includes(code))
    const extra = a.filter((code) => !e.includes(code))
    fail(`${label} 與 definition-lock 不相等（缺 ${missing.join('、') || '無'}；多 ${extra.join('、') || '無'}）`)
  }
}

function validateLock(lock, { requirePrice = true } = {}) {
  if (!lock || typeof lock !== 'object' || Array.isArray(lock)) fail('definition-lock root 必須是 object')
  const codes = lock.scoring_population?.codes?.map(String)
  if (!Array.isArray(codes) || codes.length !== 8) fail('definition-lock.scoring_population.codes 必須恰有八檔')
  if (new Set(codes).size !== codes.length || codes.some((code) => !STOCK_ID.test(code))) {
    fail('definition-lock.scoring_population.codes 必須是八個不重複四碼股票代號')
  }
  const observation = lock.evaluation_window
  if (!observation?.start || !observation?.end) fail('definition-lock.evaluation_window 缺 start/end')
  parseIsoDate(observation.start, 'evaluation_window.start')
  parseIsoDate(observation.end, 'evaluation_window.end')
  if (observation.start > observation.end) fail('definition-lock.evaluation_window 起訖顛倒')

  const price = lock.price_window
  if (!price && !requirePrice) return { codes, observation, price: null }
  if (!price || price.start_rule !== 'previous_trading_session(evaluation_window.start)') {
    fail('definition-lock.price_window.start_rule 必須是 previous_trading_session(evaluation_window.start)')
  }
  parseIsoDate(price.start_expected, 'price_window.start_expected')
  parseIsoDate(price.end, 'price_window.end')
  if (price.end !== observation.end) fail('definition-lock.price_window.end 必須等於 evaluation_window.end')
  return { codes, observation, price }
}

function calendarSnapshot(calendar) {
  const payload = { ...calendar }
  delete payload.snapshot_sha256
  return sha256Value(payload)
}

export function sealTradingCalendar(calendar) {
  return { ...calendar, snapshot_sha256: calendarSnapshot(calendar) }
}

export function deriveWindowsFromPinnedCalendar(lock, calendar) {
  const { observation, price } = validateLock(lock)
  if (
    calendar?.contract_version !== 'dual-market-session-calendar-v1'
    || calendar?.fetch_policy !== 'force_refresh'
    || !Array.isArray(calendar.observations)
    || !calendar.observations.length
  ) fail('pinned official trading calendar 不合法')
  if (calendar.snapshot_sha256 !== calendarSnapshot(calendar)) fail('pinned official trading calendar snapshot_sha256 不符')

  const byDate = new Map()
  for (const [index, row] of calendar.observations.entries()) {
    parseIsoDate(row?.date, `trading_calendar.observations[${index}].date`)
    if (byDate.has(row.date)) fail(`trading calendar 日期重複：${row.date}`)
    if (!['COMPLETE', 'CLOSED'].includes(row.status)) fail(`trading calendar ${row.date} status 不合法`)
    for (const key of ['twse_source_sha256', 'tpex_source_sha256']) {
      if (!HEX64.test(String(row[key] ?? ''))) fail(`trading calendar ${row.date}.${key} 缺 pinned raw SHA`)
    }
    byDate.set(row.date, row)
  }
  for (const date of weekdayDates(observation.start, observation.end)) {
    if (!byDate.has(date)) fail(`pinned official trading calendar 缺觀察窗工作日 ${date}`)
  }

  const previousTradingSession = [...byDate.values()]
    .filter((row) => row.status === 'COMPLETE' && row.date < observation.start)
    .map((row) => row.date)
    .sort()
    .at(-1)
  if (!previousTradingSession) fail(`交易日曆無法導出 ${observation.start} 的 previousTradingSession`)
  if (previousTradingSession !== price.start_expected) {
    fail(`previousTradingSession(${observation.start})=${previousTradingSession}，與 price_window.start_expected=${price.start_expected} 不一致`)
  }

  const observationSessions = [...byDate.values()]
    .filter((row) => row.status === 'COMPLETE' && row.date >= observation.start && row.date <= observation.end)
    .map((row) => row.date)
    .sort()
  if (observationSessions[0] !== observation.start) fail(`evaluation_window.start ${observation.start} 不是完整雙市場交易日`)
  if (observationSessions.at(-1) !== observation.end) fail(`evaluation_window.end ${observation.end} 不是完整雙市場交易日`)

  return {
    priceWindow: {
      start: previousTradingSession,
      end: price.end,
      session_dates: observationSessions,
    },
    observationWindow: {
      start: observation.start,
      end: observation.end,
      session_dates: observationSessions,
    },
  }
}

function parseLegacyWindow(value, label) {
  const parts = String(value ?? '').split('→').map((part) => part.trim())
  if (parts.length !== 2) fail(`${label} 不是 start→end`)
  parseIsoDate(parts[0], `${label}.start`)
  parseIsoDate(parts[1], `${label}.end`)
  return { start: parts[0], end: parts[1] }
}

// reveal-daily 的相容入口。新 producer 一律讀 typed meta/row windows；舊集只有
// rows[*].window 時，只看 definition-lock 母體代號的 rows，絕不取 rows[0]。
export function resolveRevealScanWindows({ lock, scan }) {
  const { codes, observation, price } = validateLock(lock, { requirePrice: false })
  if (!scan || !Array.isArray(scan.rows)) fail('reveal-scan 缺 rows[]')
  const scoreRows = scan.rows.filter((row) => codes.includes(String(row?.id ?? '')))
  exactCodeSet(scoreRows.map((row) => row.id), codes, 'reveal-scan scoring rows')

  const typedPrice = scan.meta?.price_window
  const typedObservation = scan.meta?.observation_window
  if (typedPrice || typedObservation) {
    if (!typedPrice || !typedObservation) fail('reveal-scan 必須同時有 meta.price_window 與 meta.observation_window')
    const priceWindow = {
      start: typedPrice.start,
      end: typedPrice.end,
      session_dates: [...(typedPrice.session_dates ?? [])],
    }
    const observationWindow = {
      start: typedObservation.start,
      end: typedObservation.end,
      session_dates: [...(typedObservation.session_dates ?? [])],
    }
    parseIsoDate(priceWindow.start, 'reveal-scan meta.price_window.start')
    parseIsoDate(priceWindow.end, 'reveal-scan meta.price_window.end')
    if (priceWindow.start >= priceWindow.end) fail('reveal-scan meta.price_window 起訖不合法')
    if (price && (priceWindow.start !== price.start_expected || priceWindow.end !== price.end)) {
      fail('reveal-scan meta.price_window 與 definition-lock 不一致')
    }
    if (!price && priceWindow.end !== observation.end) fail('reveal-scan meta.price_window.end 與 evaluation_window.end 不一致')
    if (observationWindow.start !== observation.start || observationWindow.end !== observation.end) fail('reveal-scan meta.observation_window 與 definition-lock 不一致')
    for (const row of scoreRows) {
      if (JSON.stringify(row.price_window) !== JSON.stringify({ start: priceWindow.start, end: priceWindow.end })) {
        fail(`${row.id} row.price_window 與 meta.price_window 不一致`)
      }
      if (JSON.stringify(row.observation_window) !== JSON.stringify({ start: observationWindow.start, end: observationWindow.end })) {
        fail(`${row.id} row.observation_window 與 meta.observation_window 不一致`)
      }
    }
    return { priceWindow, observationWindow }
  }

  const legacyWindows = [...new Set(scoreRows.map((row) => String(row.window ?? '')))]
  if (legacyWindows.length !== 1) fail('legacy reveal-scan scoring rows 的 window 不一致')
  const legacyPrice = parseLegacyWindow(legacyWindows[0], 'legacy scoring rows window')
  if (price && (legacyPrice.start !== price.start_expected || legacyPrice.end !== price.end)) {
    fail('legacy scoring rows window 與 definition-lock.price_window 不一致')
  }
  if (!price && legacyPrice.end !== observation.end) fail('legacy scoring rows window.end 與 evaluation_window.end 不一致')
  return {
    priceWindow: { ...legacyPrice, session_dates: [] },
    observationWindow: { start: observation.start, end: observation.end, session_dates: [] },
  }
}

export async function fetchPinned(fetcher, url, cacheKey) {
  let response
  let lastError
  for (let attempt = 1; attempt <= PINNED_FETCH_ATTEMPTS; attempt += 1) {
    try {
      response = await fetcher(url, cacheKey, { forceRefresh: true })
      break
    } catch (error) {
      lastError = error
      const message = String(error?.message ?? error)
      const transient = /terminated|ECONNRESET|ETIMEDOUT|fetch failed|timeout|aborted/i.test(message)
      if (!transient || attempt === PINNED_FETCH_ATTEMPTS) throw error
      await new Promise((resolve) => setTimeout(resolve, PINNED_FETCH_BACKOFF_MS[attempt - 1]))
    }
  }
  if (!response) throw lastError
  if (!response.json || !HEX64.test(String(response.raw_sha256 ?? ''))) {
    fail(`${cacheKey} 官方 fetch 缺 json/raw_sha256`)
  }
  return response
}

function findTable(json, titlePart) {
  return (json?.tables ?? []).find((table) => String(table?.title ?? '').includes(titlePart)) ?? null
}

function parseTwseDay(json, date) {
  if (String(json?.date ?? '') !== ymd(date)) fail(`TWSE MI_INDEX 回傳日期 ${json?.date} ≠ ${date}`)
  const table = findTable(json, '每日收盤行情')
  if (!table || !Array.isArray(table.data) || table.data.length === 0) {
    if (String(json?.stat ?? '').toUpperCase() !== 'OK') return { status: 'CLOSED', quotes: {} }
    fail(`TWSE MI_INDEX ${date} stat=OK 但每日收盤行情缺表／空表`)
  }
  const codeIndex = colIndex(table.fields ?? [], '證券代號')
  const nameIndex = colIndex(table.fields ?? [], '證券名稱')
  const closeIndex = colIndex(table.fields ?? [], '收盤價')
  const quotes = {}
  for (const row of table.data) {
    const code = String(row[codeIndex] ?? '').trim()
    if (!STOCK_ID.test(code)) continue
    quotes[code] = { name: String(row[nameIndex] ?? '').trim(), close: num(row[closeIndex]) }
  }
  return { status: 'COMPLETE', quotes }
}

function parseTpexDay(json, date) {
  if (String(json?.date ?? '') !== ymd(date)) fail(`TPEx dailyQuotes 回傳日期 ${json?.date} ≠ ${date}`)
  const table = findTable(json, '上櫃股票行情')
  if (!table || !Array.isArray(table.data) || table.data.length === 0) {
    if (String(json?.stat ?? '').toLowerCase() !== 'ok') return { status: 'CLOSED', quotes: {} }
    fail(`TPEx dailyQuotes ${date} stat=ok 但上櫃股票行情缺表／空表`)
  }
  const codeIndex = colIndex(table.fields ?? [], '代號', '股票代號')
  const nameIndex = colIndex(table.fields ?? [], '名稱', '股票名稱')
  const closeIndex = colIndex(table.fields ?? [], '收盤')
  const quotes = {}
  for (const row of table.data) {
    const code = String(row[codeIndex] ?? '').trim()
    if (!STOCK_ID.test(code)) continue
    quotes[code] = { name: String(row[nameIndex] ?? '').trim(), close: num(row[closeIndex]) }
  }
  return { status: 'COMPLETE', quotes }
}

async function collectMarketDay(date, fetcher) {
  const twseUrl = `https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=${ymd(date)}&type=ALLBUT0999&response=json`
  const tpexUrl = `https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes?date=${encodeURIComponent(date.replaceAll('-', '/'))}&response=json`
  const twse = await fetchPinned(fetcher, twseUrl, `reveal_scan_twse_${ymd(date)}`)
  const tpex = await fetchPinned(fetcher, tpexUrl, `reveal_scan_tpex_${ymd(date)}`)
  const twseParsed = parseTwseDay(twse.json, date)
  const tpexParsed = parseTpexDay(tpex.json, date)
  if (twseParsed.status !== tpexParsed.status) {
    fail(`${dateLabel(date)} 雙市場日曆分歧：TWSE=${twseParsed.status}、TPEx=${tpexParsed.status}`)
  }
  return {
    date,
    status: twseParsed.status,
    twse: {
      url: twseUrl,
      raw_sha256: twse.raw_sha256,
      quotes: twseParsed.quotes,
    },
    tpex: {
      url: tpexUrl,
      raw_sha256: tpex.raw_sha256,
      quotes: tpexParsed.quotes,
    },
  }
}

async function collectPinnedCalendar(lock, fetcher) {
  const { observation } = validateLock(lock)
  const marketDays = {}
  for (const date of weekdayDates(observation.start, observation.end)) {
    marketDays[date] = await collectMarketDay(date, fetcher)
  }
  let previous = null
  for (let offset = 1; offset <= CALENDAR_LOOKBACK_DAYS; offset += 1) {
    const date = addCalendarDays(observation.start, -offset)
    const weekday = parseIsoDate(date, 'previous trading session probe').getUTCDay()
    if (weekday === 0 || weekday === 6) continue
    const day = await collectMarketDay(date, fetcher)
    marketDays[date] = day
    if (day.status === 'COMPLETE') {
      previous = date
      break
    }
  }
  if (!previous) fail(`${CALENDAR_LOOKBACK_DAYS} 天內找不到 evaluation_window.start 的前一個完整雙市場交易日`)
  const observations = Object.values(marketDays).sort((a, b) => a.date.localeCompare(b.date)).map((day) => ({
    date: day.date,
    status: day.status,
    twse_source_sha256: day.twse.raw_sha256,
    tpex_source_sha256: day.tpex.raw_sha256,
  }))
  const calendar = {
    contract_version: 'dual-market-session-calendar-v1',
    source_policy: 'TWSE MI_INDEX + TPEx dailyQuotes exact returned-date/nonempty-table intersection',
    fetch_policy: 'force_refresh',
    observations,
  }
  calendar.snapshot_sha256 = calendarSnapshot(calendar)
  deriveWindowsFromPinnedCalendar(lock, calendar)
  return { calendar, marketDays }
}

function parseBenchmark(json, date) {
  if (String(json?.date ?? '') !== ymd(date)) fail(`TWSE benchmark 回傳日期 ${json?.date} ≠ ${date}`)
  const table = findTable(json, '報酬指數(臺灣證券交易所)')
  if (!table || !Array.isArray(table.data) || table.data.length === 0) fail(`TWSE benchmark ${date} 缺報酬指數表`)
  const nameIndex = colIndex(table.fields ?? [], '報酬指數')
  const closeIndex = colIndex(table.fields ?? [], '收盤指數')
  const row = table.data.find((candidate) => String(candidate[nameIndex] ?? '').trim() === BENCHMARK_NAME)
  if (!row) fail(`TWSE benchmark ${date} 找不到「${BENCHMARK_NAME}」`)
  const value = strictPositive(num(row[closeIndex]))
  if (value === null) fail(`TWSE benchmark ${date} 點位不是正數`)
  return value
}

async function collectBenchmark(priceWindow, fetcher) {
  const fetchOne = async (date) => {
    const url = `https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=${ymd(date)}&type=IND&response=json`
    const response = await fetchPinned(fetcher, url, `reveal_scan_benchmark_${ymd(date)}`)
    return { date, url, value: parseBenchmark(response.json, date), raw_sha256: response.raw_sha256 }
  }
  const start = await fetchOne(priceWindow.start)
  const end = await fetchOne(priceWindow.end)
  return {
    name: BENCHMARK_NAME,
    start_date: start.date,
    start_value: start.value,
    end_date: end.date,
    end_value: end.value,
    return_pct: round(((end.value / start.value) - 1) * 100, 6),
    source_urls: [start.url, end.url],
    raw_sha256: [start.raw_sha256, end.raw_sha256],
  }
}

function rocChineseDate(value) {
  const match = String(value ?? '').trim().match(/^(\d{3})年(\d{2})月(\d{2})日$/)
  return match ? `${Number(match[1]) + 1911}-${match[2]}-${match[3]}` : null
}

function officialRocDate(value) {
  return rocChineseDate(value) ?? rocToIso(value)
}

function normalizeAction(action, label) {
  const normalized = {
    code: String(action.code ?? ''),
    date: String(action.date ?? ''),
    cash_dividend: strictNonNegative(action.cash_dividend, `${label}.cash_dividend`),
    stock_dividend_ratio: strictNonNegative(action.stock_dividend_ratio, `${label}.stock_dividend_ratio`),
    subscription_ratio: strictNonNegative(action.subscription_ratio, `${label}.subscription_ratio`),
    subscription_price: strictNonNegative(action.subscription_price, `${label}.subscription_price`),
    source_evidence_id: String(action.source_evidence_id ?? ''),
  }
  if (!STOCK_ID.test(normalized.code)) fail(`${label}.code 不合法`)
  parseIsoDate(normalized.date, `${label}.date`)
  if (!normalized.source_evidence_id) fail(`${label}.source_evidence_id 缺值`)
  if (
    normalized.cash_dividend === 0
    && normalized.stock_dividend_ratio === 0
    && normalized.subscription_ratio === 0
  ) fail(`${label} 官方事件四個數值全為 0，拒絕把空事件當已還原`)
  if (normalized.subscription_ratio > 0 && normalized.subscription_price <= 0) {
    fail(`${label} 有現增比例但 subscription_price 不是正數`)
  }
  return normalized
}

async function collectCorporateActions({ priceWindow, codes, fetcher }) {
  const codeSet = new Set(codes)
  const twseUrl = `https://www.twse.com.tw/rwd/zh/exRight/TWT49U?startDate=${ymd(priceWindow.start)}&endDate=${ymd(priceWindow.end)}&response=json`
  const tpexUrl = 'https://www.tpex.org.tw/openapi/v1/tpex_exright_prepost'
  const twse = await fetchPinned(fetcher, twseUrl, `reveal_scan_twse_actions_${ymd(priceWindow.start)}_${ymd(priceWindow.end)}`)
  const tpex = await fetchPinned(fetcher, tpexUrl, 'reveal_scan_tpex_exright_prepost')
  const actions = []
  const sources = [{
    source_id: 'twse_corporate_actions',
    dataset: 'TWSE TWT49U/TWT49UDetail',
    url: twseUrl,
    raw_sha256: twse.raw_sha256,
  }, {
    source_id: 'tpex_corporate_actions',
    dataset: 'TPEx tpex_exright_prepost',
    url: tpexUrl,
    raw_sha256: tpex.raw_sha256,
  }]

  const fields = twse.json?.fields ?? []
  const data = twse.json?.data ?? []
  if (String(twse.json?.stat ?? '').toUpperCase() === 'OK' && (!Array.isArray(fields) || !Array.isArray(data))) {
    fail('TWSE TWT49U stat=OK 但 fields/data 不合法')
  }
  if (Array.isArray(data) && data.length) {
    const indexes = {
      date: colIndex(fields, '資料日期'),
      code: colIndex(fields, '股票代號'),
      value: colIndex(fields, '權值+息值'),
      kind: colIndex(fields, '權/息'),
      detail: colIndex(fields, '詳細資料'),
    }
    for (const row of data) {
      const code = String(row[indexes.code] ?? '').trim()
      const date = rocChineseDate(row[indexes.date])
      if (!codeSet.has(code) || !date || date <= priceWindow.start || date > priceWindow.end) continue
      const kind = String(row[indexes.kind] ?? '').trim()
      let cash = kind.includes('息') ? strictNonNegative(num(row[indexes.value]), `TWSE TWT49U ${code}:${date} 權值+息值`) : 0
      let stockRatio = 0
      let subscriptionRatio = 0
      let subscriptionPrice = 0
      let sourceEvidenceId = 'twse_corporate_actions'
      if (kind.includes('權')) {
        const parts = String(row[indexes.detail] ?? '').replace(/[^\w,.-]/g, '').split(',')
        if (parts.length !== 2 || !parts[0] || !parts[1]) fail(`TWSE TWT49U ${code}:${date} 詳細資料 key 不合法`)
        const detailUrl = `https://www.twse.com.tw/rwd/zh/exRight/TWT49UDetail?STK_NO=${parts[0]}&T1=${parts[1]}&response=json`
        const detail = await fetchPinned(fetcher, detailUrl, `reveal_scan_twse_action_detail_${parts[0]}_${parts[1]}`)
        const detailFields = detail.json?.fields ?? []
        const detailRow = detail.json?.data?.[0]
        if (!detailRow) fail(`TWSE TWT49UDetail ${code}:${date} 無資料`)
        const detailMap = Object.fromEntries(detailFields.map((field, index) => [field, detailRow[index]]))
        cash = firstOfficialNumber(detailMap['(每股配發現金股利)除息'], `${code}:${date} 每股現金股利`)
        stockRatio = firstOfficialNumber(detailMap['A. 按普通股股東持股比例每千股無償配股'], `${code}:${date} 每千股無償配股`) / 1000
        subscriptionRatio = firstOfficialNumber(detailMap['按股東持股比例每千股認購'], `${code}:${date} 每千股認購`) / 1000
        subscriptionPrice = firstOfficialNumber(detailMap['每股認購金額'], `${code}:${date} 每股認購金額`)
        sourceEvidenceId = `twse_corporate_action_detail_${code}_${ymd(date)}`
        sources.push({
          source_id: sourceEvidenceId,
          dataset: 'TWSE TWT49UDetail',
          url: detailUrl,
          raw_sha256: detail.raw_sha256,
        })
      }
      actions.push(normalizeAction({
        code,
        date,
        cash_dividend: cash,
        stock_dividend_ratio: stockRatio,
        subscription_ratio: subscriptionRatio,
        subscription_price: subscriptionPrice,
        source_evidence_id: sourceEvidenceId,
      }, `TWSE action ${code}:${date}`))
    }
  }

  if (!Array.isArray(tpex.json)) fail('TPEx tpex_exright_prepost root 必須是 array')
  for (const row of tpex.json) {
    const code = String(row?.SecuritiesCompanyCode ?? '').trim()
    const date = rocToIso(row?.ExRrightsExDividendDate)
    if (!codeSet.has(code) || !date || date <= priceWindow.start || date > priceWindow.end) continue
    actions.push(normalizeAction({
      code,
      date,
      cash_dividend: officialNonNegative(row.CashDividend, `TPEx ${code}:${date} CashDividend`),
      stock_dividend_ratio: officialNonNegative(row.StockDividendRatio, `TPEx ${code}:${date} StockDividendRatio`),
      subscription_ratio: officialNonNegative(row.SubscriptionRatioToNewSharesIssued, `TPEx ${code}:${date} SubscriptionRatioToNewSharesIssued`),
      subscription_price: officialNonNegative(row.SubscriptionPricePerShare, `TPEx ${code}:${date} SubscriptionPricePerShare`),
      source_evidence_id: 'tpex_corporate_actions',
    }, `TPEx action ${code}:${date}`))
  }
  actions.sort((left, right) => left.code.localeCompare(right.code) || left.date.localeCompare(right.date))
  return { actions, sources }
}

function twseEventRows(json, dataset, codes, priceWindow) {
  const data = json?.data ?? []
  if (!Array.isArray(data)) fail(`${dataset} data 必須是 array`)
  if (data.length === 0) return []
  const fields = json?.fields ?? []
  const dateIndex = colIndex(fields, '恢復買賣日期')
  const codeIndex = colIndex(fields, '股票代號')
  const codeSet = new Set(codes)
  return data.filter((row) => {
    const date = officialRocDate(row[dateIndex])
    const code = String(row[codeIndex] ?? '').trim()
    return codeSet.has(code) && date && date > priceWindow.start && date <= priceWindow.end
  })
}

async function collectExclusionChecks({ priceWindow, codes, fetcher }) {
  const startYmd = ymd(priceWindow.start)
  const endYmd = ymd(priceWindow.end)
  const descriptors = [
    {
      key: 'twseReduction',
      dataset: 'TWSE TWTAUU',
      url: `https://www.twse.com.tw/exchangeReport/TWTAUU?startDate=${startYmd}&endDate=${endYmd}&response=json`,
    },
    {
      key: 'twsePar',
      dataset: 'TWSE TWTB8U',
      url: `https://www.twse.com.tw/exchangeReport/TWTB8U?startDate=${startYmd}&endDate=${endYmd}&response=json`,
    },
    {
      key: 'tpexSuspension',
      dataset: 'TPEx tpex_spendi_history',
      url: 'https://www.tpex.org.tw/openapi/v1/tpex_spendi_history',
    },
  ]
  const responses = {}
  const sources = []
  for (const descriptor of descriptors) {
    const response = await fetchPinned(fetcher, descriptor.url, `reveal_scan_${descriptor.key}_${startYmd}_${endYmd}`)
    responses[descriptor.key] = response.json
    sources.push({ dataset: descriptor.dataset, url: descriptor.url, raw_sha256: response.raw_sha256 })
  }
  const reductionRows = twseEventRows(responses.twseReduction, 'TWSE TWTAUU', codes, priceWindow)
  const parRows = twseEventRows(responses.twsePar, 'TWSE TWTB8U', codes, priceWindow)
  if (!Array.isArray(responses.tpexSuspension)) fail('TPEx tpex_spendi_history root 必須是 array')
  const codeSet = new Set(codes)
  const suspensionRows = responses.tpexSuspension.filter((row) => {
    const code = String(row?.SecuritiesCompanyCode ?? '').trim()
    if (!codeSet.has(code)) return false
    const suspended = rocToIso(row.DateOfSuspendedTrading)
    const resumed = rocToIso(row.DateOfResumedTrading)
    if (!suspended) fail(`TPEx tpex_spendi_history ${code} 停牌日無法解析`)
    return suspended <= priceWindow.end && (!resumed || resumed > priceWindow.start)
  })
  const result = {
    twse_reduction_resume_rows: reductionRows.length,
    twse_par_value_resume_rows: parRows.length,
    tpex_target_suspension_rows: suspensionRows.length,
    sources,
  }
  if (reductionRows.length || parRows.length || suspensionRows.length) {
    fail(`計價窗有未涵蓋資本／停復牌事件：TWTAUU=${reductionRows.length}、TWTB8U=${parRows.length}、TPEx suspension=${suspensionRows.length}`)
  }
  return result
}

function actionCalculation(startClose, endClose, actions) {
  const start = strictPositive(startClose)
  const end = strictPositive(endClose)
  if (start === null || end === null) fail('報酬起訖收盤必須是正數')
  let shares = 1
  let cashflow = 0
  let stockShares = 0
  let subscriptionShares = 0
  let subscriptionCost = 0
  const normalizedActions = []
  for (const [index, raw] of [...actions].sort((a, b) => a.date.localeCompare(b.date)).entries()) {
    const action = normalizeAction(raw, `corporate_actions[${index}]`)
    const before = shares
    cashflow += before * action.cash_dividend
    const currentSubscriptionCost = before * action.subscription_ratio * action.subscription_price
    cashflow -= currentSubscriptionCost
    const currentStockShares = before * action.stock_dividend_ratio
    const currentSubscriptionShares = before * action.subscription_ratio
    stockShares += currentStockShares
    subscriptionShares += currentSubscriptionShares
    subscriptionCost += currentSubscriptionCost
    shares += currentStockShares + currentSubscriptionShares
    normalizedActions.push(action)
  }
  const cashPerInitialShare = cashflow + subscriptionCost
  const types = []
  if (cashPerInitialShare > 0) types.push('cash_dividend')
  if (stockShares > 0) types.push('stock_dividend')
  if (subscriptionShares > 0) types.push('subscription')
  return {
    returnPct: ((end * shares + cashflow) / start - 1) * 100,
    cashPerInitialShare,
    stockSharesPerInitialShare: stockShares,
    subscriptionSharesPerInitialShare: subscriptionShares,
    subscriptionCostPerInitialShare: subscriptionCost,
    endingSharesPerInitialShare: shares,
    types,
    actions: normalizedActions,
  }
}

function sourceFor(sources, id) {
  const source = sources.find((candidate) => candidate.source_id === id)
  if (!source) fail(`公司行動找不到 source_evidence_id=${id}`)
  return source
}

export function buildRevealScanContract({
  episodeArg,
  lock,
  sourceCalls,
  calendar,
  marketDays,
  benchmark,
  corporateActions,
  corporateActionSources,
  exclusionChecks,
}) {
  const { codes } = validateLock(lock)
  if (!/^ep\d+$/.test(String(episodeArg ?? ''))) fail('episodeArg 必須是 ep<N>')
  if (!Array.isArray(sourceCalls)) fail('source published calls 必須是 array')
  const scoredCalls = sourceCalls.filter((call) => call.scored !== false)
  exactCodeSet(scoredCalls.map((call) => call.code), codes, 'source scored calls')
  const callByCode = new Map(scoredCalls.map((call) => [String(call.code), call]))
  for (const code of codes) {
    if (!String(callByCode.get(code)?.name ?? '').trim()) fail(`source call ${code} 缺 name`)
  }

  const { priceWindow, observationWindow } = deriveWindowsFromPinnedCalendar(lock, calendar)
  const requiredDates = [priceWindow.start, ...priceWindow.session_dates]
  if (!marketDays || typeof marketDays !== 'object') fail('marketDays 缺值')
  const calendarByDate = new Map(calendar.observations.map((row) => [row.date, row]))
  for (const date of requiredDates) {
    if (marketDays[date]?.status !== 'COMPLETE') fail(`${dateLabel(date)} 不是完整雙市場交易日`)
    const pinned = calendarByDate.get(date)
    if (
      pinned?.twse_source_sha256 !== marketDays[date]?.twse?.raw_sha256
      || pinned?.tpex_source_sha256 !== marketDays[date]?.tpex?.raw_sha256
    ) fail(`${dateLabel(date)} marketDays 與 pinned trading calendar SHA 不一致`)
  }

  for (const key of ['name', 'start_date', 'end_date', 'start_value', 'end_value', 'return_pct']) {
    if (!Object.hasOwn(benchmark ?? {}, key)) fail(`benchmark 缺 ${key}`)
  }
  if (benchmark.name !== BENCHMARK_NAME) fail(`benchmark.name 必須是 ${BENCHMARK_NAME}`)
  if (benchmark.start_date !== priceWindow.start || benchmark.end_date !== priceWindow.end) fail('benchmark 日期與 price_window 不一致')
  const benchmarkStart = strictPositive(benchmark.start_value)
  const benchmarkEnd = strictPositive(benchmark.end_value)
  const benchmarkReturn = strictFinite(benchmark.return_pct)
  if (benchmarkStart === null || benchmarkEnd === null || benchmarkReturn === null) fail('benchmark 數值必須嚴格有限且點位 > 0')
  if (Math.abs(((benchmarkEnd / benchmarkStart - 1) * 100) - benchmarkReturn) > 0.0005) fail('benchmark.return_pct 重算不符')

  if (!Array.isArray(corporateActions) || !Array.isArray(corporateActionSources)) fail('corporate action inputs 不合法')
  const normalizedActions = corporateActions.map((action, index) => normalizeAction(action, `corporateActions[${index}]`))
  for (const [index, source] of corporateActionSources.entries()) {
    if (!source?.source_id || !source?.dataset || !source?.url || !HEX64.test(String(source?.raw_sha256 ?? ''))) {
      fail(`corporateActionSources[${index}] 缺 source_id/dataset/url/raw_sha256`)
    }
  }
  if (
    exclusionChecks?.twse_reduction_resume_rows !== 0
    || exclusionChecks?.twse_par_value_resume_rows !== 0
    || exclusionChecks?.tpex_target_suspension_rows !== 0
  ) fail('corporate_action_exclusion_checks 必須三項皆 0')

  const rows = codes.map((code) => {
    let marketKey = null
    const quoteRecords = []
    for (const date of requiredDates) {
      const day = marketDays[date]
      const twseQuote = day.twse?.quotes?.[code]
      const tpexQuote = day.tpex?.quotes?.[code]
      if (twseQuote && tpexQuote) fail(`${code} ${dateLabel(date)} 同時出現在 TWSE 與 TPEx`)
      if (!twseQuote && !tpexQuote) fail(`${code} ${dateLabel(date)} 缺官方收盤（停牌或資料缺口）`)
      const currentMarket = tpexQuote ? 'tpex' : 'twse'
      if (marketKey && currentMarket !== marketKey) fail(`${code} 計價窗內市場身分漂移`)
      marketKey = currentMarket
      const quote = tpexQuote ?? twseQuote
      const close = strictPositive(quote.close)
      if (close === null) fail(`${code} ${dateLabel(date)} close=${describeValue(quote.close)} 不是正數`)
      quoteRecords.push({ date, close, name: String(quote.name ?? '').trim() })
    }
    const startClose = quoteRecords.find((quote) => quote.date === priceWindow.start)?.close
    const endClose = quoteRecords.find((quote) => quote.date === priceWindow.end)?.close
    const actions = normalizedActions.filter((action) => action.code === code && action.date > priceWindow.start && action.date <= priceWindow.end)
    for (const action of actions) sourceFor(corporateActionSources, action.source_evidence_id)
    const rawReturn = ((endClose / startClose) - 1) * 100
    const calculation = actionCalculation(startClose, endClose, actions)
    const market = marketKey === 'tpex' ? '上櫃' : '上市'
    const quoteSource = marketDays[priceWindow.start][marketKey]
    const endQuoteSource = marketDays[priceWindow.end][marketKey]
    const marketDataset = marketKey === 'tpex' ? 'TPEx dailyQuotes' : 'TWSE MI_INDEX'
    const actionDataset = marketKey === 'tpex' ? 'TPEx tpex_exright_prepost' : 'TWSE TWT49U/TWT49UDetail'
    const primaryActionSource = corporateActionSources.find((source) => source.dataset === actionDataset)
    if (!primaryActionSource) fail(`${code} 缺 ${actionDataset} source trace`)
    const sourceTrace = [{
      dataset: marketDataset,
      role: `${market}收盤價（${dateLabel(priceWindow.start)}、${dateLabel(priceWindow.end)}）`,
      urls: [quoteSource.url, endQuoteSource.url],
      raw_sha256: [quoteSource.raw_sha256, endQuoteSource.raw_sha256],
    }, {
      dataset: actionDataset,
      role: `公司行動查證（${dateLabel(observationWindow.start)}→${dateLabel(observationWindow.end)}，目標 ${actions.length} 列）`,
      url: primaryActionSource.url,
      raw_sha256: primaryActionSource.raw_sha256,
      ...(actions.length ? { event_sources: [...new Set(actions.map((action) => action.source_evidence_id))] } : {}),
    }, ...[...new Set(actions.map((action) => action.source_evidence_id))]
      .filter((sourceId) => sourceId !== primaryActionSource.source_id)
      .map((sourceId) => {
        const source = sourceFor(corporateActionSources, sourceId)
        return {
          dataset: source.dataset,
          role: `公司行動逐事件明細（${sourceId}）`,
          url: source.url,
          raw_sha256: source.raw_sha256,
        }
      }), {
      dataset: 'TWSE MI_INDEX',
      role: `基準：${BENCHMARK_NAME} ${dateLabel(priceWindow.start)} ${benchmarkStart} → ${dateLabel(priceWindow.end)} ${benchmarkEnd} ＝ ${benchmarkReturn.toFixed(6)}%`,
      urls: benchmark.source_urls,
      raw_sha256: benchmark.raw_sha256,
    }]
    const row = {
      id: code,
      name: String(callByCode.get(code).name).trim(),
      market,
      close_start: startClose,
      close_end: endClose,
      raw_pct: round(rawReturn, 6),
      adj_pct: round(calculation.returnPct, 6),
      published_return_pct: round(calculation.returnPct, 4),
      return_basis: 'total_return_adjusted',
      return_status: 'ok',
      corporate_action_flag: actions.length > 0,
      corporate_action_types: calculation.types,
      adjustment_method: actions.length ? 'official_event_total_return' : 'none_required_no_action_in_window',
      debug_raw_return_pct: round(rawReturn, 6),
      excess_pp_vs_taiex_total_return: round(round(calculation.returnPct, 4) - benchmarkReturn, 4),
      requested_end: priceWindow.end,
      resolved_end: priceWindow.end,
      trading_days_used: priceWindow.session_dates.length,
      price_window: { start: priceWindow.start, end: priceWindow.end },
      observation_window: { start: observationWindow.start, end: observationWindow.end },
      source_trace: sourceTrace,
    }
    if (actions.length) {
      row.corporate_actions = calculation.actions
      row.cash_dividend_per_share = round(calculation.cashPerInitialShare, 8)
      row.stock_dividend_ratio = round(calculation.stockSharesPerInitialShare, 8)
      row.subscription_ratio = round(calculation.subscriptionSharesPerInitialShare, 8)
      row.subscription_cost_per_initial_share = round(calculation.subscriptionCostPerInitialShare, 8)
      row.ending_shares_per_initial_share = round(calculation.endingSharesPerInitialShare, 8)
    }
    return row
  })

  exactCodeSet(rows.map((row) => row.id), codes, 'producer rows')
  const episodeNumber = Number(episodeArg.slice(2))
  const doc = {
    meta: {
      candidate_source: `${lock.scoring_population.source_published_snapshot?.path ?? lock.scoring_population.source_episode} 凍結 scored calls，由 ${episodeArg}/definition-lock.json exact lock`,
      requested_end: priceWindow.end,
      resolved_end: priceWindow.end,
      as_of_label: `計價窗 ${dateLabel(priceWindow.start)} 收 → ${dateLabel(priceWindow.end)} 收；觀察窗 ${dateLabel(observationWindow.start)} → ${dateLabel(observationWindow.end)}`,
      contract_version: 'v3-typed-windows',
      row_composition: `${rows.length} 列＝definition-lock 母體逐檔，無增刪`,
      price_window: priceWindow,
      observation_window: observationWindow,
      trading_calendar: calendar,
      _footer: `計價窗 ${dateLabel(priceWindow.start)}→${dateLabel(priceWindow.end)} 收盤 · 觀察窗 ${dateLabel(observationWindow.start)}→${dateLabel(observationWindow.end)} · 公司行動依 TWSE/TPEx 官方表逐事件還原 · 還原總報酬扣加權報酬指數`,
      _source_policy: SOURCE_POLICY,
      _benchmark_source: `TWSE MI_INDEX（type=IND）表內「${BENCHMARK_NAME}」：${dateLabel(priceWindow.start)} ${benchmarkStart} → ${dateLabel(priceWindow.end)} ${benchmarkEnd} ＝ ${benchmarkReturn.toFixed(6)}%。`,
      _status: `EP${episodeNumber} 開獎價格、雙窗與來源口徑由 producer 產生；verdict 仍由 verdicts.computed.json 機械產出。`,
      benchmark,
      corporate_action_exclusion_checks: exclusionChecks,
    },
    rows,
  }
  validateRevealScanContract(doc, lock)
  return doc
}

export function validateRevealScanContract(doc, lock) {
  const { codes } = validateLock(lock)
  const { priceWindow, observationWindow } = resolveRevealScanWindows({ lock, scan: doc })
  if (doc.rows.length !== codes.length) fail(`reveal-scan rows 必須 exact ${codes.length} 列`)
  exactCodeSet(doc.rows.map((row) => row.id), codes, 'reveal-scan rows')
  for (const row of doc.rows) {
    if (!['上市', '上櫃'].includes(row.market)) fail(`${row.id} 缺 market 或 market 不合法`)
    if (typeof row.corporate_action_flag !== 'boolean') fail(`${row.id}.corporate_action_flag 必須是 boolean`)
    for (const key of [
      'close_start', 'close_end', 'raw_pct', 'adj_pct', 'published_return_pct',
      'debug_raw_return_pct', 'excess_pp_vs_taiex_total_return', 'trading_days_used',
    ]) {
      if (strictFinite(row[key]) === null) fail(`${row.id}.${key}=${describeValue(row[key])} 不是嚴格有限數`)
    }
    if (strictPositive(row.close_start) === null || strictPositive(row.close_end) === null) fail(`${row.id} 收盤必須 > 0`)
    if (!Number.isInteger(row.trading_days_used) || row.trading_days_used !== priceWindow.session_dates.length) {
      fail(`${row.id}.trading_days_used 與 pinned session_dates 不一致`)
    }
    if (row.requested_end !== priceWindow.end || row.resolved_end !== priceWindow.end) fail(`${row.id} requested/resolved end 不一致`)
    if (row.return_basis !== 'total_return_adjusted' || row.return_status !== 'ok') fail(`${row.id} return basis/status 不合法`)
    if (!Array.isArray(row.corporate_action_types) || !Array.isArray(row.source_trace) || row.source_trace.length < 3) {
      fail(`${row.id} corporate_action_types/source_trace 不合法`)
    }
    const rawExpected = ((row.close_end / row.close_start) - 1) * 100
    if (Math.abs(rawExpected - row.raw_pct) > 0.000001 || Math.abs(rawExpected - row.debug_raw_return_pct) > 0.000001) {
      fail(`${row.id} raw return 重算不符`)
    }
    if (row.corporate_action_flag) {
      const cash = strictFinite(row.cash_dividend_per_share)
      const stock = strictFinite(row.stock_dividend_ratio)
      const subscription = strictFinite(row.subscription_ratio)
      const subscriptionCost = strictFinite(row.subscription_cost_per_initial_share)
      const endingShares = strictPositive(row.ending_shares_per_initial_share)
      if ([cash, stock, subscription, subscriptionCost].some((value) => value === null || value < 0) || endingShares === null) {
        fail(`${row.id} corporate action 數字有 null／空白／非有限值`)
      }
      if (row.corporate_action_types.length === 0 || (cash === 0 && stock === 0 && subscription === 0)) {
        fail(`${row.id} corporate_action_flag=true 但事件內容為空`)
      }
      if (!Array.isArray(row.corporate_actions) || row.corporate_actions.length === 0) {
        fail(`${row.id} corporate_action_flag=true 但缺 corporate_actions[]`)
      }
      for (const [index, action] of row.corporate_actions.entries()) {
        if (String(action?.code ?? '') !== String(row.id)) fail(`${row.id}.corporate_actions[${index}].code 不一致`)
        if (action.date <= priceWindow.start || action.date > priceWindow.end) {
          fail(`${row.id}.corporate_actions[${index}].date 不在 price_window`)
        }
      }
      const calculation = actionCalculation(row.close_start, row.close_end, row.corporate_actions)
      if (
        Math.abs(calculation.cashPerInitialShare - cash) > 0.00000001
        || Math.abs(calculation.stockSharesPerInitialShare - stock) > 0.00000001
        || Math.abs(calculation.subscriptionSharesPerInitialShare - subscription) > 0.00000001
        || Math.abs(calculation.subscriptionCostPerInitialShare - subscriptionCost) > 0.00000001
        || Math.abs(calculation.endingSharesPerInitialShare - endingShares) > 0.00000001
      ) fail(`${row.id} corporate action 摘要與逐事件明細不一致`)
      const formula = calculation.returnPct
      if (Math.abs(formula - row.adj_pct) > 0.000002 || Math.abs(round(formula, 4) - row.published_return_pct) > 0.0001) {
        fail(`${row.id} corporate action adjusted return 重算不符`)
      }
    } else {
      if (row.corporate_action_types.length !== 0) fail(`${row.id} flag=false 卻有 corporate_action_types`)
      for (const key of [
        'corporate_actions', 'cash_dividend_per_share', 'stock_dividend_ratio',
        'subscription_ratio', 'subscription_cost_per_initial_share',
        'ending_shares_per_initial_share',
      ]) {
        if (Object.hasOwn(row, key)) fail(`${row.id} flag=false 卻帶 ${key}`)
      }
      if (Math.abs(row.adj_pct - row.raw_pct) > 0.000001) fail(`${row.id} 無事件但 adj_pct ≠ raw_pct`)
    }
    if (Math.abs(round(row.adj_pct, 4) - row.published_return_pct) > 0.0001) fail(`${row.id} published_return_pct 重算不符`)
    const excessExpected = round(row.published_return_pct - doc.meta?.benchmark?.return_pct, 4)
    if (strictFinite(excessExpected) === null || Math.abs(excessExpected - row.excess_pp_vs_taiex_total_return) > 0.0001) {
      fail(`${row.id} excess_pp_vs_taiex_total_return 重算不符`)
    }
  }
  if (doc.meta?._source_policy !== SOURCE_POLICY) fail('meta._source_policy 與 ep46 frozen policy 不一致')
  if (doc.meta?.benchmark?.start_date !== priceWindow.start || doc.meta?.benchmark?.end_date !== priceWindow.end) {
    fail('meta.benchmark 日期與 price_window 不一致')
  }
  if (doc.meta?.benchmark?.name !== BENCHMARK_NAME) fail(`meta.benchmark.name 必須是 ${BENCHMARK_NAME}`)
  for (const key of ['start_value', 'end_value']) {
    if (strictPositive(doc.meta?.benchmark?.[key]) === null) fail(`meta.benchmark.${key} 不是正數`)
  }
  const benchmarkReturn = strictFinite(doc.meta?.benchmark?.return_pct)
  if (benchmarkReturn === null) fail('meta.benchmark.return_pct 不是嚴格有限數')
  const benchmarkExpected = ((doc.meta.benchmark.end_value / doc.meta.benchmark.start_value) - 1) * 100
  if (Math.abs(benchmarkExpected - benchmarkReturn) > 0.0005) fail('meta.benchmark.return_pct 重算不符')
  for (const key of [
    'twse_reduction_resume_rows', 'twse_par_value_resume_rows', 'tpex_target_suspension_rows',
  ]) {
    if (doc.meta?.corporate_action_exclusion_checks?.[key] !== 0) {
      fail(`meta.corporate_action_exclusion_checks.${key} 必須是 number 0`)
    }
  }
  if (observationWindow.start !== lock.evaluation_window.start || observationWindow.end !== lock.evaluation_window.end) {
    fail('observation window 漂移')
  }
  return true
}

function readLockedSourceCalls({ podcastDir, lock }) {
  const ref = lock.scoring_population?.source_published_snapshot
  if (!ref?.path || !HEX64.test(String(ref.sha256 ?? ''))) fail('definition-lock 缺 source_published_snapshot path/sha256')
  const root = path.resolve(podcastDir)
  const sourcePath = path.resolve(root, ref.path)
  if (!sourcePath.startsWith(`${root}${path.sep}`) || !fs.existsSync(sourcePath)) fail(`source_published_snapshot path 不合法／不存在：${ref.path}`)
  const actual = sha256File(sourcePath)
  if (actual !== ref.sha256) fail(`source_published_snapshot SHA 漂移：lock=${ref.sha256} actual=${actual}`)
  const source = JSON.parse(fs.readFileSync(sourcePath, 'utf8'))
  if (!Array.isArray(source.calls)) fail('source published snapshot 缺 calls[]')
  return source.calls
}

export async function collectRevealScan({
  episodeArg,
  podcastDir = defaultPodcastDir,
  fetcher = fetchOfficial,
}) {
  const lockPath = path.join(podcastDir, episodeArg, 'definition-lock.json')
  if (!fs.existsSync(lockPath)) fail(`缺 ${episodeArg}/definition-lock.json`)
  const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'))
  const { codes } = validateLock(lock)
  const sourceCalls = readLockedSourceCalls({ podcastDir, lock })
  const { calendar, marketDays } = await collectPinnedCalendar(lock, fetcher)
  const { priceWindow } = deriveWindowsFromPinnedCalendar(lock, calendar)
  const benchmark = await collectBenchmark(priceWindow, fetcher)
  const { actions, sources } = await collectCorporateActions({ priceWindow, codes, fetcher })
  const exclusionChecks = await collectExclusionChecks({ priceWindow, codes, fetcher })
  return buildRevealScanContract({
    episodeArg,
    lock,
    sourceCalls,
    calendar,
    marketDays,
    benchmark,
    corporateActions: actions,
    corporateActionSources: sources,
    exclusionChecks,
  })
}

function atomicWrite(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const temporary = `${file}.tmp-${process.pid}`
  fs.writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 })
  fs.renameSync(temporary, file)
}

export async function main(argv = process.argv.slice(2)) {
  const episodeArg = argv.find((value) => /^ep\d+$/.test(value))
  const doWrite = argv.includes('--write')
  if (!episodeArg || argv.some((value) => value !== episodeArg && value !== '--write')) {
    console.error('用法：node tools/collect-reveal-scan.mjs ep48 [--write]')
    return 2
  }
  try {
    const doc = await collectRevealScan({ episodeArg })
    const price = doc.meta.price_window
    const observation = doc.meta.observation_window
    console.log(`REVEAL-SCAN ${episodeArg.toUpperCase()} rows=${doc.rows.length}`)
    console.log(`PRICE ${dateLabel(price.start)} → ${dateLabel(price.end)} sessions=${price.session_dates.length}`)
    console.log(`OBSERVATION ${dateLabel(observation.start)} → ${dateLabel(observation.end)} sessions=${observation.session_dates.length}`)
    console.log(`MARKETS ${doc.rows.map((row) => `${row.id}:${row.market}`).join(' ')}`)
    if (doWrite) {
      const output = path.join(defaultPodcastDir, episodeArg, 'reveal-scan-contract.json')
      atomicWrite(output, doc)
      console.log(`WROTE ${episodeArg}/reveal-scan-contract.json`)
    }
    return 0
  } catch (error) {
    console.error(`BLOCK: ${error.message}`)
    return 1
  }
}

const thisFile = fileURLToPath(import.meta.url)
if (process.argv[1] && path.resolve(process.argv[1]) === thisFile) {
  process.exitCode = await main()
}
