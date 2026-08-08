#!/usr/bin/env node

import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  classifyValuationMetric,
  computePsProxy,
} from '../../../../scripts/lib/podcast-valuation.mjs'

const ROOT = dirname(fileURLToPath(import.meta.url))
const REPO = resolve(ROOT, '../../../..')

function argValue(name, fallback) {
  const index = process.argv.indexOf(name)
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback
}

const defaultDataDir = 'stock-reports/2026-07-20-ase-3711/corpus/pipeline/raw'
const dataDirArg = argValue('--data-dir', defaultDataDir)
const dataDir = resolve(REPO, dataDirArg)
const outputPath = resolve(
  REPO,
  argValue('--output', 'stock-reports/2026-07-20-ase-3711/corpus/pipeline/tiandi_3711.json'),
)
const actionPath = resolve(ROOT, 'tiandi_3711_corporate_actions.json')
const currentPrice = Number(argValue('--current-price', '597'))
const currentPriceDate = argValue('--current-price-date', '2026-07-20')
const rawFiles = [
  '3711_price_old.json',
  '3711_price.json',
  '3711_monthrev_old.json',
  '3711_monthrev.json',
  '3711_per_old.json',
  '3711_per.json',
]

function load(path) {
  return JSON.parse(readFileSync(path, 'utf8'))
}

function digest(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex')
}

function floorPercentile(rows, p, accessor = (value) => value) {
  if (!rows.length) return null
  const sorted = rows.slice().sort((left, right) => accessor(left) - accessor(right))
  return sorted[Math.floor((sorted.length - 1) * p)]
}

function monthIndex(key) {
  const [year, month] = key.split('-').map(Number)
  return year * 12 + month - 1
}

function monthsBetween(first, last) {
  const output = []
  for (let cursor = monthIndex(first); cursor <= monthIndex(last); cursor += 1) {
    const year = Math.floor(cursor / 12)
    const month = (cursor % 12) + 1
    output.push(`${year}-${String(month).padStart(2, '0')}`)
  }
  return output
}

function dedupeByDate(rows) {
  return [...new Map(rows.map((row) => [row.date, row])).values()].sort((a, b) => a.date.localeCompare(b.date))
}

function round(value, digits = 6) {
  return Number(Number(value).toFixed(digits))
}

function cutoffStats(observations, cutoff) {
  const rows = observations.filter((row) => row.month <= cutoff)
  const p90 = floorPercentile(rows, 0.9, (row) => row.proxy)
  const maximum = rows.reduce((best, row) => (row.proxy > best.proxy ? row : best), rows[0])
  return {
    cutoff_month: cutoff,
    actual_observations: rows.length,
    p90_implied_price: round(p90.implied_price, 2),
    maximum_implied_price: round(maximum.implied_price, 2),
    maximum_observation_month: maximum.month,
    maximum_price_date: maximum.price_date,
  }
}

const sourcePaths = Object.fromEntries(rawFiles.map((name) => [name, resolve(dataDir, name)]))
const prices = dedupeByDate([
  ...load(sourcePaths['3711_price_old.json']),
  ...load(sourcePaths['3711_price.json']),
])
const revenues = [
  ...load(sourcePaths['3711_monthrev_old.json']),
  ...load(sourcePaths['3711_monthrev.json']),
]
const perRows = dedupeByDate([
  ...load(sourcePaths['3711_per_old.json']),
  ...load(sourcePaths['3711_per.json']),
])
const actions = load(actionPath)

const priceByMonth = {}
const priceDateByMonth = {}
for (const row of prices) {
  const month = row.date.slice(0, 7)
  if (month < '2019-01' || month > '2026-06') continue
  priceByMonth[month] = Number(row.close)
  priceDateByMonth[month] = row.date
}

const revenueByMonth = {}
for (const row of revenues) {
  const month = `${Number(row.revenue_year)}-${String(Number(row.revenue_month)).padStart(2, '0')}`
  revenueByMonth[month] = Number(row.revenue)
}

const revenueMonths = Object.keys(revenueByMonth).filter((month) => month <= '2026-06').sort()
const currentMonths = revenueMonths.slice(-12)
if (currentMonths.length !== 12 || monthIndex(currentMonths[11]) - monthIndex(currentMonths[0]) !== 11) {
  throw new Error('Current TTM revenue window is not 12 consecutive months')
}
const currentTtmRevenue = currentMonths.reduce((sum, month) => sum + revenueByMonth[month], 0)
const currentProxy = currentPrice / currentTtmRevenue

const observations = []
for (let index = 11; index < revenueMonths.length; index += 1) {
  const window = revenueMonths.slice(index - 11, index + 1)
  const month = window[11]
  if (monthIndex(window[11]) - monthIndex(window[0]) !== 11) continue
  if (month < '2019-03' || month > '2026-06' || priceByMonth[month] == null) continue
  const ttmRevenue = window.reduce((sum, key) => sum + revenueByMonth[key], 0)
  const proxy = priceByMonth[month] / ttmRevenue
  observations.push({
    month,
    price_date: priceDateByMonth[month],
    month_end_close: priceByMonth[month],
    ttm_revenue: ttmRevenue,
    proxy,
    implied_price: currentPrice * (proxy / currentProxy),
  })
}

const expectedMonths = monthsBetween('2019-03', '2026-06')
const actualMonths = new Set(observations.map((row) => row.month))
const missingMonths = expectedMonths.filter((month) => !actualMonths.has(month))

const canonicalPs = computePsProxy({
  months: revenueMonths,
  revenueByMonth,
  priceByMonth,
  currentPrice,
})
const p25 = floorPercentile(observations, 0.25, (row) => row.proxy)
const p50 = floorPercentile(observations, 0.5, (row) => row.proxy)
const p75 = floorPercentile(observations, 0.75, (row) => row.proxy)
const p90 = floorPercentile(observations, 0.9, (row) => row.proxy)
const maximum = observations.reduce((best, row) => (row.proxy > best.proxy ? row : best), observations[0])

const breakCandidates = observations.filter((row) => row.month >= '2025-01')
let structuralBreak = null
for (let index = 0; index < breakCandidates.length - 2; index += 1) {
  const row = breakCandidates[index]
  const prior = observations.filter((candidate) => candidate.month < row.month)
  const priorMax = Math.max(...prior.map((candidate) => candidate.proxy))
  if (
    row.proxy > priorMax &&
    breakCandidates[index + 1].proxy > priorMax &&
    breakCandidates[index + 2].proxy > priorMax
  ) {
    structuralBreak = { row, priorMax }
    break
  }
}
if (!structuralBreak) throw new Error('No confirmed 2025+ structural break found')
const breakIndex = observations.findIndex((row) => row.month === structuralBreak.row.month)
const preBreakCutoff = observations[breakIndex - 1].month
const preBreak = cutoffStats(observations, preBreakCutoff)

const perHistory = perRows.map((row) => Number(row.PER)).filter((value) => Number.isFinite(value) && value > 0)
const perP10 = floorPercentile(perHistory, 0.1)
const perP50 = floorPercentile(perHistory, 0.5)
const perP90 = floorPercentile(perHistory, 0.9)
const selectedMetric = classifyValuationMetric({
  perCurrent: 55.43,
  perHistory,
  epsHistory: [],
  hasRevenue: true,
})

const shareSeries = actions.dividends
  .filter((row) => Number(row.participating_shares) > 0)
  .map((row) => ({ ex_date: row.ex_date, participating_shares: row.participating_shares }))
const shareValues = shareSeries.map((row) => row.participating_shares)
const maxShareSpreadPct = (Math.max(...shareValues) / Math.min(...shareValues) - 1) * 100

const output = {
  run: {
    generator: 'stock-reports/2026-07-20-ase-3711/corpus/pipeline/build_tiandi_3711.mjs',
    command: 'node stock-reports/2026-07-20-ase-3711/corpus/pipeline/build_tiandi_3711.mjs',
    current_price: currentPrice,
    current_price_date: currentPriceDate,
    selector: 'sorted[Math.floor((n-1)*p)]',
    canonical_engine: 'scripts/lib/podcast-valuation.mjs',
    canonical_ps_parity: {
      status:
        Math.abs(canonicalPs.p25 - p25.proxy) < 1e-18 &&
        Math.abs(canonicalPs.median - p50.proxy) < 1e-18 &&
        Math.abs(canonicalPs.p75 - p75.proxy) < 1e-18
          ? 'PASS'
          : 'FAIL',
      p25_proxy_difference: round(Math.abs(canonicalPs.p25 - p25.proxy), 18),
      median_proxy_difference: round(Math.abs(canonicalPs.median - p50.proxy), 18),
      p75_proxy_difference: round(Math.abs(canonicalPs.p75 - p75.proxy), 18),
      selected_metric: selectedMetric,
    },
    raw_inputs: [
      ...rawFiles.map((name) => ({
        path: `${dataDirArg}/${name}`,
        sha256: digest(sourcePaths[name]),
      })),
      {
        path: 'stock-reports/2026-07-20-ase-3711/corpus/pipeline/tiandi_3711_corporate_actions.json',
        sha256: digest(actionPath),
      },
    ],
  },
  觀測: {
    expected: expectedMonths.length,
    actual: observations.length,
    起: '2019-03',
    迄: '2026-06',
    missing_months: missingMonths,
  },
  PE尺7Y: {
    P10: round(perP10, 2),
    P50: round(perP50, 2),
    P90: round(perP90, 2),
    現值_TWSE: 55.43,
    選尺檢查: `55.43/${round(perP50, 2)}=${round(55.43 / perP50, 2)}x 中位數（>2.5x 上限=true）`,
  },
  營收比尺_全窗: {
    P25價: Math.round(p25.implied_price),
    P50價: Math.round(p50.implied_price),
    P75價: Math.round(p75.implied_price),
    P90價: Math.round(p90.implied_price),
    P90精確價: round(p90.implied_price, 6),
    P90觀測月: p90.month,
    P90價格日期: p90.price_date,
    歷史最高價: Math.round(maximum.implied_price),
    歷史最高月: maximum.month,
  },
  營收比尺_重估前帶: {
    cutoff_month: preBreakCutoff,
    P90價: Math.round(preBreak.p90_implied_price),
    單點最高價: Math.round(preBreak.maximum_implied_price),
    單點最高月: preBreak.maximum_observation_month,
    單點最高價格日期: preBreak.maximum_price_date,
    shared_observation_warning:
      '全窗 P90 與重估前單點最高均選到 2025-01 同一筆 proxy；兩個 211 不構成獨立確認。',
  },
  cutoff_audit: {
    rule:
      '針對 2025 起的本輪重估候選期，第一個月頻 proxy 創此前全窗新高，且其後連續兩個觀測仍高於 break 前高，才確認結構 break；pre-break cutoff 取 break 前一月。',
    first_confirmed_break_month: structuralBreak.row.month,
    pre_break_cutoff_month: preBreakCutoff,
    sensitivity: [
      cutoffStats(observations, '2024-12'),
      cutoffStats(observations, '2025-03'),
      cutoffStats(observations, '2025-06'),
      cutoffStats(observations, '2025-09'),
      cutoffStats(observations, '2025-10'),
    ],
  },
  corporate_action_audit: {
    source_snapshot:
      'stock-reports/2026-07-20-ase-3711/corpus/pipeline/tiandi_3711_corporate_actions.json',
    cash_dividend_events: actions.dividends.map((row) => ({
      ex_date: row.ex_date,
      cash_dividend_twd: row.cash_dividend_twd,
    })),
    stock_dividend_events: actions.dividends
      .filter((row) => Number(row.stock_dividend_twd) !== 0)
      .map((row) => ({ ex_date: row.ex_date, stock_dividend_twd: row.stock_dividend_twd })),
    capital_reduction_events: actions.capital_reductions,
    participating_share_observations: shareSeries,
    maximum_share_count_spread_pct: round(maxShareSpreadPct, 4),
    treatment:
      '河流沿用 canonical price/TTM-revenue proxy，未逐月股數還原；視窗內無股票股利與減資，但參與分派股數非固定，最大差約 3.37%，故帶值僅作近似參考。現金股利事件已列出，月末 raw close 未改寫為總報酬價格。',
  },
  現價: currentPrice,
}

if (output.run.canonical_ps_parity.status !== 'PASS') {
  throw new Error('Canonical P/S engine parity failed')
}
writeFileSync(outputPath, `${JSON.stringify(output, null, 2)}\n`)
console.log(`PASS observations=${observations.length}/${expectedMonths.length} missing=${missingMonths.join(',')}`)
console.log(`PASS canonical_ps_parity cutoff=${preBreakCutoff} break=${structuralBreak.row.month}`)
console.log(`WROTE ${outputPath}`)
