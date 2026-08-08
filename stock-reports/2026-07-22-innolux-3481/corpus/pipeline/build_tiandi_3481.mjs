#!/usr/bin/env node
// 群創 3481 天地板河流（P/S proxy）builder · PLAYBOOK v1.7 Phase 5 前置
// 本檔自足，不依賴其他標的的 builder。與一般 builder 的明文差異：三次現金減資＋2021 增資使股數在窗內變動約 -24%~+8%，
// raw per-share proxy 會被股數事件機械性扭曲，故本檔以「市值口徑」為主序列、raw canonical 為 engine-parity 參考序列。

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

const defaultDataDir = 'stock-reports/2026-07-22-innolux-3481/corpus/pipeline/raw'
const dataDirArg = argValue('--data-dir', defaultDataDir)
const dataDir = resolve(REPO, dataDirArg)
const outputPath = resolve(
  REPO,
  argValue('--output', 'stock-reports/2026-07-22-innolux-3481/corpus/pipeline/tiandi_3481.json'),
)
const actionPath = resolve(ROOT, 'tiandi_3481_corporate_actions.json')
const currentPrice = Number(argValue('--current-price', '50.7'))
const currentPriceDate = argValue('--current-price-date', '2026-07-21')
const perCurrent = Number(argValue('--per-current', '460.91'))
const rawFiles = ['3481_price.json', '3481_monthrev.json', '3481_per.json']

const load = (path) => JSON.parse(readFileSync(path, 'utf8'))
const digest = (path) => createHash('sha256').update(readFileSync(path)).digest('hex')
const round = (value, digits = 6) => Number(Number(value).toFixed(digits))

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
    output.push(`${Math.floor(cursor / 12)}-${String((cursor % 12) + 1).padStart(2, '0')}`)
  }
  return output
}

const sourcePaths = Object.fromEntries(rawFiles.map((name) => [name, resolve(dataDir, name)]))
const prices = load(sourcePaths['3481_price.json'])
const revenues = load(sourcePaths['3481_monthrev.json'])
const perRows = load(sourcePaths['3481_per.json'])
const actions = load(actionPath)

const WINDOW_FIRST = '2019-06'
const WINDOW_LAST = '2026-06'

const priceByMonth = {}
const priceDateByMonth = {}
for (const row of prices) {
  const month = row.date.slice(0, 7)
  if (month < WINDOW_FIRST || month > WINDOW_LAST) continue
  priceByMonth[month] = Number(row.close)
  priceDateByMonth[month] = row.date
}

const revenueByMonth = {}
for (const row of revenues) {
  const month = `${Number(row.revenue_year)}-${String(Number(row.revenue_month)).padStart(2, '0')}`
  revenueByMonth[month] = Number(row.revenue)
}

// 股數：季末申報股本/10，取「該月月底可得的最近一季」；窗首早於首季申報者用首筆回填（已在 JSON note 註記近似）
const shareSeries = actions.share_series
  .slice()
  .sort((a, b) => a.quarter_end.localeCompare(b.quarter_end))
function sharesAtMonth(month) {
  const monthEnd = `${month}-31`
  let chosen = shareSeries[0]
  for (const row of shareSeries) {
    if (row.quarter_end <= monthEnd) chosen = row
    else break
  }
  return chosen.shares
}

const revenueMonths = Object.keys(revenueByMonth).filter((month) => month <= WINDOW_LAST).sort()
const currentMonths = revenueMonths.slice(-12)
if (currentMonths.length !== 12 || monthIndex(currentMonths[11]) - monthIndex(currentMonths[0]) !== 11) {
  throw new Error('Current TTM revenue window is not 12 consecutive months')
}
const currentTtmRevenue = currentMonths.reduce((sum, month) => sum + revenueByMonth[month], 0)
const currentShares = sharesAtMonth(WINDOW_LAST)
const currentProxyRaw = currentPrice / currentTtmRevenue
const currentProxyMktcap = (currentPrice * currentShares) / currentTtmRevenue

const observations = []
for (let index = 11; index < revenueMonths.length; index += 1) {
  const window = revenueMonths.slice(index - 11, index + 1)
  const month = window[11]
  if (monthIndex(window[11]) - monthIndex(window[0]) !== 11) continue
  if (month < WINDOW_FIRST || month > WINDOW_LAST || priceByMonth[month] == null) continue
  const ttmRevenue = window.reduce((sum, key) => sum + revenueByMonth[key], 0)
  const shares = sharesAtMonth(month)
  const proxyRaw = priceByMonth[month] / ttmRevenue
  const proxyMktcap = (priceByMonth[month] * shares) / ttmRevenue
  observations.push({
    month,
    price_date: priceDateByMonth[month],
    month_end_close: priceByMonth[month],
    ttm_revenue: ttmRevenue,
    shares,
    proxy_raw: proxyRaw,
    proxy_mktcap: proxyMktcap,
    implied_price_raw: currentPrice * (proxyRaw / currentProxyRaw),
    implied_price_mktcap: currentPrice * (proxyMktcap / currentProxyMktcap),
  })
}

const expectedMonths = monthsBetween(WINDOW_FIRST, WINDOW_LAST)
const actualMonths = new Set(observations.map((row) => row.month))
const missingMonths = expectedMonths.filter((month) => !actualMonths.has(month))

// canonical engine parity（raw 序列）
const canonicalPs = computePsProxy({
  months: revenueMonths,
  revenueByMonth,
  priceByMonth,
  currentPrice,
})

function bandStats(accessor, impliedAccessor) {
  const stats = {}
  for (const [key, p] of [['p10', 0.1], ['p25', 0.25], ['p50', 0.5], ['p75', 0.75], ['p90', 0.9]]) {
    const row = floorPercentile(observations, p, accessor)
    stats[key] = {
      proxy: accessor(row),
      implied_price: round(impliedAccessor(row), 2),
      month: row.month,
    }
  }
  const maximum = observations.reduce((best, row) => (accessor(row) > accessor(best) ? row : best), observations[0])
  const minimum = observations.reduce((best, row) => (accessor(row) < accessor(best) ? row : best), observations[0])
  stats.max = { proxy: accessor(maximum), implied_price: round(impliedAccessor(maximum), 2), month: maximum.month }
  stats.min = { proxy: accessor(minimum), implied_price: round(impliedAccessor(minimum), 2), month: minimum.month }
  return stats
}

const bandRaw = bandStats((row) => row.proxy_raw, (row) => row.implied_price_raw)
const bandMktcap = bandStats((row) => row.proxy_mktcap, (row) => row.implied_price_mktcap)

// prospective structural break rule（主序列＝市值口徑）：2025 起第一個創此前全窗新高、
// 且其後連續兩觀測仍高於 break 前高者＝確認 break；pre-break cutoff＝break 前一月
function detectBreak(accessor) {
  const candidates = observations.filter((row) => row.month >= '2025-01')
  for (let index = 0; index < candidates.length; index += 1) {
    const row = candidates[index]
    const prior = observations.filter((candidate) => candidate.month < row.month)
    const priorMax = Math.max(...prior.map(accessor))
    const later = observations.filter((candidate) => candidate.month > row.month)
    if (accessor(row) > priorMax) {
      if (later.length >= 2 && accessor(later[0]) > priorMax && accessor(later[1]) > priorMax) {
        return { month: row.month, prior_max_proxy: round(priorMax, 12), confirm: 'two-subsequent' }
      }
      if (later.length < 2) {
        return { month: row.month, prior_max_proxy: round(priorMax, 12), confirm: `INSUFFICIENT-TAIL(${later.length})` }
      }
    }
  }
  return null
}

const breakMktcap = detectBreak((row) => row.proxy_mktcap)
let preBreak = null
if (breakMktcap && breakMktcap.confirm === 'two-subsequent') {
  const breakIdx = observations.findIndex((row) => row.month === breakMktcap.month)
  const cutoff = observations[breakIdx - 1].month
  const rows = observations.filter((row) => row.month <= cutoff)
  const p90row = floorPercentile(rows, 0.9, (row) => row.proxy_mktcap)
  const maxRow = rows.reduce((best, row) => (row.proxy_mktcap > best.proxy_mktcap ? row : best), rows[0])
  preBreak = {
    cutoff_month: cutoff,
    observations: rows.length,
    p90_implied_price_mktcap: round(p90row.implied_price_mktcap, 2),
    max_implied_price_mktcap: round(maxRow.implied_price_mktcap, 2),
    max_month: maxRow.month,
  }
}

// break 未確認時的誠實替代：多 cutoff 敏感度表（供 Phase 5 用，不冒充 confirmed break）
const cutoffSensitivity = ['2024-12', '2025-06', '2025-12', '2026-03', '2026-04'].map((cutoff) => {
  const rows = observations.filter((row) => row.month <= cutoff)
  if (!rows.length) return { cutoff_month: cutoff, observations: 0 }
  const p90row = floorPercentile(rows, 0.9, (row) => row.proxy_mktcap)
  const maxRow = rows.reduce((best, row) => (row.proxy_mktcap > best.proxy_mktcap ? row : best), rows[0])
  return {
    cutoff_month: cutoff,
    observations: rows.length,
    p90_implied_price_mktcap: round(p90row.implied_price_mktcap, 2),
    max_implied_price_mktcap: round(maxRow.implied_price_mktcap, 2),
    max_month: maxRow.month,
  }
})

const perHistory = perRows.map((row) => Number(row.PER)).filter((value) => Number.isFinite(value) && value > 0)
const selectedMetric = classifyValuationMetric({
  perCurrent,
  perHistory,
  epsHistory: [],
  hasRevenue: true,
})

const shareValues = observations.map((row) => row.shares)
const maxShareSpreadPct = (Math.max(...shareValues) / Math.min(...shareValues) - 1) * 100

const output = {
  run: {
    generator: 'stock-reports/2026-07-22-innolux-3481/corpus/pipeline/build_tiandi_3481.mjs',
    command: 'node stock-reports/2026-07-22-innolux-3481/corpus/pipeline/build_tiandi_3481.mjs',
    current_price: currentPrice,
    current_price_date: currentPriceDate,
    current_ttm_revenue: currentTtmRevenue,
    current_shares: currentShares,
    selector: 'sorted[Math.floor((n-1)*p)]',
    canonical_engine: 'scripts/lib/podcast-valuation.mjs',
    primary_series: 'proxy_mktcap',
    primary_series_reason: '窗內股數 105.6 億股→79.9 億股（減資×3＋2021 增資），spread 見 max_share_spread_pct；raw per-share proxy 受股數事件機械扭曲',
    canonical_ps_parity: {
      status:
        Math.abs(canonicalPs.p25 - bandRaw.p25.proxy) < 1e-15 &&
        Math.abs(canonicalPs.median - bandRaw.p50.proxy) < 1e-15 &&
        Math.abs(canonicalPs.p75 - bandRaw.p75.proxy) < 1e-15
          ? 'PASS'
          : 'FAIL',
      p25_difference: Math.abs(canonicalPs.p25 - bandRaw.p25.proxy),
      median_difference: Math.abs(canonicalPs.median - bandRaw.p50.proxy),
      p75_difference: Math.abs(canonicalPs.p75 - bandRaw.p75.proxy),
      selected_metric: selectedMetric,
      per_current: perCurrent,
    },
    raw_inputs: [
      ...rawFiles.map((name) => ({ path: `${dataDirArg}/${name}`, sha256: digest(sourcePaths[name]) })),
      { path: 'stock-reports/2026-07-22-innolux-3481/corpus/pipeline/tiandi_3481_corporate_actions.json', sha256: digest(actionPath) },
    ],
  },
  window: {
    expected_first: WINDOW_FIRST,
    expected_last: WINDOW_LAST,
    expected_observations: expectedMonths.length,
    actual_observations: observations.length,
    missing_months: missingMonths,
    max_share_spread_pct: round(maxShareSpreadPct, 2),
  },
  band_raw: bandRaw,
  band_mktcap: bandMktcap,
  structural_break_mktcap: breakMktcap,
  pre_break_mktcap: preBreak,
  cutoff_sensitivity_mktcap: cutoffSensitivity,
  observations,
}

writeFileSync(outputPath, `${JSON.stringify(output, null, 1)}\n`)
console.log(JSON.stringify({
  observations: observations.length,
  missing: missingMonths.length,
  parity: output.run.canonical_ps_parity.status,
  selected_metric: selectedMetric,
  share_spread_pct: output.window.max_share_spread_pct,
  band_mktcap_summary: Object.fromEntries(Object.entries(bandMktcap).map(([k, v]) => [k, v.implied_price])),
  structural_break: breakMktcap,
  pre_break: preBreak,
}, null, 1))
