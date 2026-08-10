#!/usr/bin/env node
// 三集瑞-KY 6862 天地板河流 builder · PLAYBOOK v1.8 Phase 5
//
// 與矽晶圓／群創兩案的明文差異，先講清楚再算：
//   1. 6862 於 2024-10-23（星期三）掛牌，**沒有七年河流**。可得窗口 22 個月。
//      本檔不外推、不接舊同業序列補齊，改成把 expected/actual 觀測數與缺月清單
//      印在產物裡，讓「窗口短」變成一個可稽核的數字而不是一句 caveat。
//   2. 窗內無股票股利、無減資、無分割，股數自掛牌起固定 50,000,000 股
//      （由 raw/6862_dividend.json 逐筆驗證）。所以 per-share proxy 不需要
//      群創那種市值口徑改寫——但「不需要」這件事要證明，不是假設。
//   3. 引擎 rationale 字串寫死「自身 3Y」。本案窗口不是 3Y，故產物**不採用**
//      引擎的 rationale 文案，只採用它的數值，並自帶正確窗口敘述。

import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  classifyValuationMetric,
  computeBand,
  computePsProxy,
  percentileRank,
  positionFromPercentile,
  robustLatest,
  valuateStock,
} from '../../../../scripts/lib/podcast-valuation.mjs'

const ROOT = dirname(fileURLToPath(import.meta.url))
const REPO = resolve(ROOT, '../../../..')

const RAW_FILES = [
  '6862_price.json',
  '6862_per.json',
  '6862_monthrev.json',
  '6862_income.json',
  '6862_dividend.json',
]

const load = (name) => JSON.parse(readFileSync(resolve(ROOT, 'raw', name), 'utf8')).data
const digest = (name) => createHash('sha256').update(readFileSync(resolve(ROOT, 'raw', name))).digest('hex')
const round = (value, digits = 6) => (value == null ? null : Number(Number(value).toFixed(digits)))

function weekdayLabel(iso) {
  const names = '一二三四五六日'
  const day = new Date(`${iso}T00:00:00Z`).getUTCDay()
  return `${iso}（星期${names[(day + 6) % 7]}）`
}

function monthIndex(key) {
  const [year, month] = key.split('-').map(Number)
  return year * 12 + month - 1
}

function monthKey(index) {
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`
}

const lock = JSON.parse(readFileSync(resolve(ROOT, 'data-lock.json'), 'utf8'))
const locked = Object.fromEntries(lock.entries.map((entry) => [entry.key, entry]))
const analysis = JSON.parse(readFileSync(resolve(ROOT, 'analysis.json'), 'utf8'))

const prices = load('6862_price.json')
const pers = load('6862_per.json')
const monthly = load('6862_monthrev.json')
const income = load('6862_income.json')
const dividends = load('6862_dividend.json')

const currentPrice = locked.price_close.value
const currentPriceDate = '2026-08-07'
if (prices.at(-1).close !== currentPrice || prices.at(-1).date !== currentPriceDate) {
  throw new Error(`price lock drift: raw=${prices.at(-1).date}/${prices.at(-1).close} locked=${currentPriceDate}/${currentPrice}`)
}

// ── 股數事件稽核：窗內任何股票股利／減資／分割都會讓 per-share proxy 失真 ──
const shareEvents = dividends.map((row) => ({
  announcement_date: row.AnnouncementDate,
  announcement_date_label: weekdayLabel(row.AnnouncementDate),
  ex_dividend_date: row.CashExDividendTradingDate,
  ex_dividend_date_label: weekdayLabel(row.CashExDividendTradingDate),
  cash_dividend: row.CashEarningsDistribution,
  stock_dividend: row.StockEarningsDistribution + row.StockStatutorySurplus,
  shares_participating: row.ParticipateDistributionOfTotalShares,
}))
const stockDividendTotal = shareEvents.reduce((sum, event) => sum + event.stock_dividend, 0)
if (stockDividendTotal !== 0) {
  throw new Error(`stock dividend detected (${stockDividendTotal}); per-share proxy needs a share-count bridge`)
}
const shareCounts = [...new Set(shareEvents.map((event) => event.shares_participating))]
if (shareCounts.length !== 1 || shareCounts[0] !== locked.shares_issued.value) {
  throw new Error(`share count moved inside the window: ${JSON.stringify(shareCounts)}`)
}

// ── 河流窗口盤點：expected vs actual，缺月列出來 ──
const revenueByMonth = {}
for (const row of monthly) {
  revenueByMonth[`${row.revenue_year}-${String(row.revenue_month).padStart(2, '0')}`] = row.revenue
}
const observedMonths = Object.keys(revenueByMonth).sort()
const firstMonth = observedMonths[0]
const lastMonth = observedMonths.at(-1)
const expectedMonths = []
for (let cursor = monthIndex(firstMonth); cursor <= monthIndex(lastMonth); cursor += 1) {
  expectedMonths.push(monthKey(cursor))
}
const missingMonths = expectedMonths.filter((month) => !(month in revenueByMonth))

const priceByMonth = {}
for (const row of prices) {
  const key = row.date.slice(0, 7)
  if (!priceByMonth[key] || row.date > priceByMonth[key].date) priceByMonth[key] = row
}
const priceCloseByMonth = Object.fromEntries(
  Object.entries(priceByMonth).map(([key, row]) => [key, row.close]),
)

// 七年 = 84 個月；能算出的 12 個月滾動 P/S 窗口數 = max(0, months - 11)
const SEVEN_YEAR_MONTHS = 84
const psWindowsActual = Math.max(0, expectedMonths.length - missingMonths.length - 11)
const psWindowsSevenYear = SEVEN_YEAR_MONTHS - 11

const perHistory = pers.filter((row) => row.PER > 0).map((row) => row.PER)

// ── 倍數的分母 regime 切分（本輪自我審查的 P0 修正）─────────────────────────
// 交易所本益比的分母是最近四季 EPS。2025Q2 的 1.88 億元匯兌損失在該季財報
// 公告後才進到分母，於是同一條 P/E 序列橫跨兩個 regime：之前分母乾淨，
// 之後分母被壓低而倍數被墊高。
//
// 第一版把全期中位數 18.95 倍拿去乘「剔除匯損後的 EPS」——那等於把同一個
// 匯損調整做了兩次（分母加回去、倍數卻還留著因為分母被壓低而墊高的部分）。
// 溢價拆帳的殘差因此從 +2.8% 被算成 -20.5%，方向完全相反。
//
// 切點**由序列自己找**，不用猜的日期。第一版拿 2025-08-15 當切點是憑「財報大概
// 那時候公告」猜的；獨立審查指出實際跳點在 2025-08-26（12.84 → 16.38，+27.6%），
// 差 7 個交易日，中位數因此差 0.20 倍、殘差差 1.3 個百分點。
// 現在改成掃出序列中第一個單日跳幅超過門檻的位置，並把跳點前後值一起存證。
const PER_REGIME_JUMP_THRESHOLD = 1.15
function findRegimeBreak(rows) {
  const positive = rows.filter((row) => row.PER > 0)
  for (let index = 1; index < positive.length; index += 1) {
    const before = positive[index - 1]
    const after = positive[index]
    if (after.PER / before.PER > PER_REGIME_JUMP_THRESHOLD) {
      return {
        date: after.date,
        before_date: before.date,
        before_per: before.PER,
        after_per: after.PER,
        jump_pct: Number((after.PER / before.PER - 1).toFixed(6)),
      }
    }
  }
  throw new Error('no P/E regime break found; the split must not be guessed')
}
const regimeBreak = findRegimeBreak(pers)
const FX_QUARTER_IN_DENOMINATOR_FROM = regimeBreak.date
const perBeforeFx = pers.filter((row) => row.PER > 0 && row.date < FX_QUARTER_IN_DENOMINATOR_FROM).map((row) => row.PER)
const perAfterFx = pers.filter((row) => row.PER > 0 && row.date >= FX_QUARTER_IN_DENOMINATOR_FROM).map((row) => row.PER)
const pbrHistory = pers.filter((row) => row.PBR > 0).map((row) => row.PBR)
const epsHistory = income
  .filter((row) => row.type === 'EPS')
  .sort((left, right) => left.date.localeCompare(right.date))
  .map((row) => row.value)

const engine = valuateStock({
  code: '6862',
  price: currentPrice,
  perCurrent: locked.per_twse.value,
  perHistory,
  pbrCurrent: locked.pbr_twse.value,
  pbrHistory,
  epsHistory,
  months: observedMonths,
  revenueByMonth,
  priceByMonth: priceCloseByMonth,
})

const metricChoice = classifyValuationMetric({
  perCurrent: locked.per_twse.value,
  perHistory,
  epsHistory,
  hasRevenue: observedMonths.length >= 12,
})

// ── 抽格獨立驗算：不搬引擎的值，用同一份輸入自己再算一次 ──
function floorPercentile(sortedValues, ratio) {
  return sortedValues[Math.floor((sortedValues.length - 1) * ratio)]
}
const perSorted = perHistory.slice().sort((left, right) => left - right)
const pbrSorted = pbrHistory.slice().sort((left, right) => left - right)
const perRobust = robustLatest(perHistory)
const independent = {
  per_robust_current: round(perRobust),
  per_p25: round(floorPercentile(perSorted, 0.25)),
  per_median: round(floorPercentile(perSorted, 0.5)),
  per_p75: round(floorPercentile(perSorted, 0.75)),
  per_percentile: percentileRank(perRobust, perHistory),
  band_low: round(currentPrice * (floorPercentile(perSorted, 0.25) / perRobust), 4),
  band_high: round(currentPrice * (floorPercentile(perSorted, 0.75) / perRobust), 4),
}
const engineBand = computeBand({
  price: currentPrice,
  currentMultiple: engine.currentMultiple,
  lowMultiple: engine.p25Multiple,
  highMultiple: engine.p75Multiple,
})
const parityGaps = []
const compare = (name, mine, theirs, tolerance) => {
  if (mine == null || theirs == null || Math.abs(mine - theirs) > tolerance) {
    parityGaps.push({ cell: name, independent: mine, engine: theirs, tolerance })
  }
}
compare('current_multiple', independent.per_robust_current, round(engine.currentMultiple), 1e-6)
compare('p25', independent.per_p25, round(engine.p25Multiple), 1e-6)
compare('median', independent.per_median, round(engine.medianMultiple), 1e-6)
compare('p75', independent.per_p75, round(engine.p75Multiple), 1e-6)
compare('percentile', independent.per_percentile, engine.percentile, 1e-9)
compare('band_low', independent.band_low, round(engineBand.low, 4), 1e-4)
compare('band_high', independent.band_high, round(engineBand.high, 4), 1e-4)
if (metricChoice !== engine.metric) {
  parityGaps.push({ cell: 'metric', independent: metricChoice, engine: engine.metric, tolerance: 0 })
}
if (parityGaps.length > 0) {
  throw new Error(`engine parity failed: ${JSON.stringify(parityGaps)}`)
}

const psStats = computePsProxy({
  months: observedMonths,
  revenueByMonth,
  priceByMonth: priceCloseByMonth,
  currentPrice,
})

// ── forward 分母：TTM 已含兩個衰退季，用它算出來的 P/E 不是「未來」——明說 ──
const ttmEps = locked.ttm_eps.value
const forwardScenarios = [
  {
    id: 'trough-run-rate',
    label: '谷底延續',
    annual_eps: round(analysis.quarterly['2026-03-31'].eps * 4, 2),
    basis: '2026Q1 單季 EPS 1.00 元 × 4，假設毛利率與營收都停在 Q1 水準',
  },
  {
    id: 'ttm',
    label: 'TTM 現況',
    annual_eps: round(ttmEps, 2),
    basis: '2025Q2 至 2026Q1 四季合計，含 2025Q2 被業外吃掉的那一季',
  },
  {
    id: 'operating-only',
    label: '剔除業外',
    annual_eps: round(
      (analysis.annual['2025'].operating_income_mm * (1 - 0.2) * 1_000_000) /
        locked.shares_issued.value,
      2,
    ),
    basis: 'FY2025 營業利益 557.874 百萬元，套 20% 有效稅率、除以 50,000,000 股；隔離 2025Q2 的一次性業外',
  },
  {
    id: 'fy2024-peak',
    label: '2024 高點',
    annual_eps: round(locked.fy2024_eps.value, 2),
    basis: '上市後獲利高點，作為循環上緣錨；不是預測值',
  },
]
for (const scenario of forwardScenarios) {
  scenario.implied_per_at_current_price = round(currentPrice / scenario.annual_eps, 2)
  scenario.price_at_median_per = round(scenario.annual_eps * independent.per_median, 1)
  scenario.price_at_p25_per = round(scenario.annual_eps * independent.per_p25, 1)
  scenario.price_at_p75_per = round(scenario.annual_eps * independent.per_p75, 1)
}

const payload = {
  schema_version: 1,
  topic: '6862-ai-server-power-inductor-analysis',
  generated_from: {
    data_lock_version: lock.lock_version,
    as_of: lock.asOf,
    raw_sha256: Object.fromEntries(RAW_FILES.map((name) => [name, digest(name)])),
    engine: 'scripts/lib/podcast-valuation.mjs',
    engine_sha256: createHash('sha256')
      .update(readFileSync(resolve(REPO, 'scripts/lib/podcast-valuation.mjs')))
      .digest('hex'),
  },
  price: {
    close: currentPrice,
    date: currentPriceDate,
    date_label: weekdayLabel(currentPriceDate),
  },
  window_contract: {
    playbook_target: '7 年河流（84 個月）',
    listing_date: '2024-10-23',
    listing_date_label: weekdayLabel('2024-10-23'),
    revenue_months_expected_for_7y: SEVEN_YEAR_MONTHS,
    revenue_months_actual: expectedMonths.length - missingMonths.length,
    revenue_months_first: firstMonth,
    revenue_months_last: lastMonth,
    revenue_months_missing: missingMonths,
    ps_windows_expected_for_7y: psWindowsSevenYear,
    ps_windows_actual: psWindowsActual,
    per_observations_expected_for_7y: '約 1,700 個交易日',
    per_observations_actual: perHistory.length,
    coverage_ratio_vs_7y: round((expectedMonths.length - missingMonths.length) / SEVEN_YEAR_MONTHS, 4),
    verdict: 'ACCEPTED-PARTIAL',
    verdict_reason:
      '可得歷史只有七年目標的四分之一弱，且完全不含 2021-22 缺貨潮。' +
      '本案的百分位帶只描述「上市至今這 22 個月」，不能當長週期估值帶引用；' +
      'PLAYBOOK Phase 5 要求的「2021-22 缺貨潮帶當可守區錨」在本標的不存在，' +
      '改以同業 3357 臺慶科的同窗口數字作橫向錨（見 comps_6862.json）',
  },
  share_count_audit: {
    shares_issued: locked.shares_issued.value,
    stock_dividend_total: stockDividendTotal,
    capital_reduction_events: 0,
    split_events: 0,
    events: shareEvents,
    verdict:
      '窗內只有兩次現金股利（2025-07-02（星期三）除息 6.0 元、2026-07-07（星期二）除息 5.0 元），' +
      '無股票股利、無減資、無分割，發行股數自掛牌起固定 50,000,000 股。' +
      '故 per-share proxy 不需要股數橋接；價格序列未還原現金股利，' +
      '兩次除息合計 11.0 元的價格缺口內含在河流帶裡',
  },
  metric_selection: {
    chosen: engine.metric,
    engine_agrees: metricChoice === engine.metric,
    eps_history_quarters: epsHistory.length,
    negative_eps_quarters: epsHistory.filter((value) => value < 0).length,
    per_current_over_median: round(locked.per_twse.value / independent.per_median, 4),
    gate_band: '[0.4, 2.5]× 自身中位數',
    caveat:
      '引擎判定 EPS「乾淨」的條件是沒有負值季度——2025Q2 EPS 0.00 元不是負值，' +
      '所以機器讓 P/E 尺過關。但那一季稅後淨利只有 17 千元，是被 -188,375 千元業外' +
      '壓掉的結果，分母因此被墊低、現值 P/E 被墊高。本案照引擎結果報 P/E 尺，' +
      '同時在 forward_scenarios 給出剔除業外的第二把尺，兩個都印，不擇一。',
  },
  pe_river: {
    current_multiple: independent.per_robust_current,
    current_multiple_basis: '引擎 robustLatest：時序最後 5 筆的中位數，非單日值',
    twse_reported_per: locked.per_twse.value,
    p25: independent.per_p25,
    median: independent.per_median,
    p75: independent.per_p75,
    percentile: independent.per_percentile,
    percentile_selector: 'floor selector sorted[floor((n-1)*p)]，非線性內插',
    band_low: independent.band_low,
    band_high: independent.band_high,
    position: positionFromPercentile(independent.per_percentile),
    observations: perHistory.length,
  },
  pe_regime_split: {
    split_date: FX_QUARTER_IN_DENOMINATOR_FROM,
    split_date_label: weekdayLabel(FX_QUARTER_IN_DENOMINATOR_FROM),
    split_detection: {
      method: `掃描本益比序列，取第一個單日跳幅超過 ${PER_REGIME_JUMP_THRESHOLD}× 的位置；不使用推測的財報公告日`,
      previous_trading_day: regimeBreak.before_date,
      previous_trading_day_label: weekdayLabel(regimeBreak.before_date),
      per_before: regimeBreak.before_per,
      per_after: regimeBreak.after_per,
      jump_pct: regimeBreak.jump_pct,
      superseded_guess: '2025-08-15（星期五）',
      superseded_reason:
        '第一版憑「財報大概那時候公告」猜切點，比實際跳點早 7 個交易日，' +
        '中位數因此算成 15.28 倍（實際 15.08 倍）、殘差算成 +2.8%（實際 +4.1%）',
    },
    split_reason:
      '2025Q2 財報公告後，該季被匯兌損失壓到近零的 EPS 進入交易所本益比的最近四季分母。' +
      '此日之前的倍數由乾淨分母算出，之後的倍數含被壓低的分母',
    before: {
      observations: perBeforeFx.length,
      p25: round(floorPercentile(perBeforeFx.slice().sort((a, b) => a - b), 0.25)),
      median: round(floorPercentile(perBeforeFx.slice().sort((a, b) => a - b), 0.5)),
      p75: round(floorPercentile(perBeforeFx.slice().sort((a, b) => a - b), 0.75)),
    },
    after: {
      observations: perAfterFx.length,
      p25: round(floorPercentile(perAfterFx.slice().sort((a, b) => a - b), 0.25)),
      median: round(floorPercentile(perAfterFx.slice().sort((a, b) => a - b), 0.5)),
      p75: round(floorPercentile(perAfterFx.slice().sort((a, b) => a - b), 0.75)),
    },
    usage_rule:
      '要乘「剔除匯損後的 EPS」時，倍數必須取 before 段（分母同樣乾淨）；' +
      '要乘「交易所口徑的 TTM EPS」時，倍數取全期或 after 段。' +
      '混用就是把同一個匯損調整做兩次',
  },
  pb_reference: {
    current_multiple: round(robustLatest(pbrHistory)),
    p25: round(floorPercentile(pbrSorted, 0.25)),
    median: round(floorPercentile(pbrSorted, 0.5)),
    p75: round(floorPercentile(pbrSorted, 0.75)),
    percentile: percentileRank(robustLatest(pbrHistory), pbrHistory),
    observations: pbrHistory.length,
    reading:
      'P/E 在自身分布高位、P/B 在低位，是同一件事的兩面：' +
      '分子（股價）跌，但分母的 E 跌得比 B 更快——' +
      'CB 進來把淨值墊高，獲利卻同時縮水',
  },
  ps_reference: {
    // 引擎的 proxy 是「股價 ÷ 近 12 月營收總額」，分母沒除以股數，量級是 1e-8，
    // 直接印出來沒人讀得懂。乘回股數就是市值/營收，與一般講的 P/S 同義。
    current: round(psStats.current * locked.shares_issued.value, 4),
    p25: round(psStats.p25 * locked.shares_issued.value, 4),
    median: round(psStats.median * locked.shares_issued.value, 4),
    p75: round(psStats.p75 * locked.shares_issued.value, 4),
    percentile: psStats.percentile,
    windows: psWindowsActual,
    unit: '市值 ÷ 近 12 個月營收（倍）',
    scaling_note:
      `引擎回傳值為股價÷營收總額（量級 1e-8），本欄乘回發行股數 ${locked.shares_issued.value.toLocaleString('en-US')} 股換算為市值口徑；` +
      '百分位由引擎在未縮放序列上計算，縮放是單調變換不改變百分位',
    ps_ttm_crosscheck: analysis.market.ps_ttm,
  },
  forward_scenarios: forwardScenarios,
  engine_parity: {
    status: 'PASS',
    checked_cells: 8,
    method: '不搬引擎輸出比對，改用同一份輸入在本檔獨立重算 P/E 各格與 band 兩端後逐格比較',
    gaps: parityGaps,
  },
  rationale_policy:
    '引擎 rationale 字串固定寫「自身 3Y 第 N 百分位」。本標的窗口是 22 個月不是 3 年，' +
    '故本產物不採用該字串，正文一律改述為「上市至今 22 個月」。',
}

const outputPath = resolve(ROOT, 'tiandi_6862.json')
writeFileSync(outputPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8')

console.log(`metric        : ${engine.metric}（引擎與獨立重算一致）`)
console.log(`P/E river     : p25=${independent.per_p25} median=${independent.per_median} p75=${independent.per_p75} current=${independent.per_robust_current}`)
console.log(`band          : ${independent.band_low} ~ ${independent.band_high}（現價 ${currentPrice}）`)
console.log(`percentile    : ${independent.per_percentile} → ${positionFromPercentile(independent.per_percentile)}`)
console.log(`window        : ${payload.window_contract.revenue_months_actual}/${SEVEN_YEAR_MONTHS} 月，缺月 ${missingMonths.length} 個 → ${payload.window_contract.verdict}`)
console.log(`WROTE ${outputPath}`)
