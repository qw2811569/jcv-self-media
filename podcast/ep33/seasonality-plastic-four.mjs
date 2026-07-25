// Compute late-June / early-July returns from the local TWSE MI_INDEX cache.
// This script is intentionally local-first because podcast production should
// remain reproducible even when live network access is unavailable.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const outDir = __dirname
const cacheDir = resolve(__dirname, '../../../..', '.tmp/twse_mi_index_cache_v2')

const stocks = [
  { code: '1301', name: '台塑' },
  { code: '1303', name: '南亞' },
  { code: '1326', name: '台化' },
  { code: '6505', name: '台塑化' },
]

const windows = [
  { key: '0620_0701', label: '6/20→7/1', start: '06-20', end: '07-01' },
  { key: '0626_0701', label: '6/26→7/1', start: '06-26', end: '07-01' },
  { key: '0620_0630', label: '6/20→6/30', start: '06-20', end: '06-30' },
  { key: '0630_0710', label: '6/30→7/10', start: '06-30', end: '07-10' },
  { key: '0620_0710', label: '6/20→7/10', start: '06-20', end: '07-10' },
]

const historicalYears = Array.from({ length: 10 }, (_, i) => 2016 + i)

const currentNanya = {
  year: 2026,
  code: '1303',
  name: '南亞',
  window: '6/26→7/1',
  window_key: '0626_0701',
  start_date: '2026-06-26',
  end_date: '2026-07-01',
  start_close: 148,
  end_close: 183,
  return_pct: Number(((183 / 148 - 1) * 100).toFixed(4)),
  source: 'EP33 card-data-check / TWSE recheck',
}

const fmt = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

const pct = (v, digits = 2) => {
  if (!Number.isFinite(v)) return ''
  const abs = Math.abs(v).toFixed(digits)
  return `${v >= 0 ? '+' : '-'}${abs}%`
}

const compareDate = (a, b) => a.localeCompare(b)
const mean = (xs) => xs.reduce((sum, x) => sum + x, 0) / xs.length
const median = (xs) => {
  const sorted = [...xs].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

const stdev = (xs) => {
  if (xs.length < 2) return 0
  const m = mean(xs)
  return Math.sqrt(xs.reduce((sum, x) => sum + (x - m) ** 2, 0) / (xs.length - 1))
}

function loadDay(date) {
  const path = resolve(cacheDir, `${date}.json`)
  if (!existsSync(path)) return null
  return JSON.parse(readFileSync(path, 'utf8'))
}

function calendarDates(year, startMd, endMd) {
  const dates = []
  let cursor = new Date(`${year}-${startMd}T00:00:00+08:00`)
  const end = new Date(`${year}-${endMd}T00:00:00+08:00`)
  while (cursor <= end) {
    dates.push(cursor.toISOString().slice(0, 10))
    cursor.setUTCDate(cursor.getUTCDate() + 1)
  }
  return dates
}

function cachedRowsForYear(year) {
  const dates = calendarDates(year, '06-01', '07-31')
  return dates
    .map((date) => ({ date, data: loadDay(date) }))
    .filter((row) => row.data)
}

function stockRowsForYear(stock, year) {
  const rows = cachedRowsForYear(year)
    .map((day) => {
      const quote = day.data[stock.code]
      if (!quote || !Number.isFinite(quote.close)) return null
      return {
        year,
        code: stock.code,
        name: stock.name,
        date: day.date,
        close: quote.close,
      }
    })
    .filter(Boolean)
    .sort((a, b) => compareDate(a.date, b.date))
  return removeIsolatedSpikes(rows)
}

function removeIsolatedSpikes(rows) {
  return rows.filter((row, index) => {
    const prev = rows[index - 1]
    const next = rows[index + 1]
    if (!prev || !next) return true

    const fromPrev = row.close / prev.close - 1
    const toNext = next.close / row.close - 1
    const prevToNext = next.close / prev.close - 1

    // Local cache occasionally contains one-day spikes that revert immediately
    // on the next trading day. Ex-dividend gaps do not normally reverse like this.
    const isSpike =
      Math.abs(fromPrev) >= 0.15 &&
      Math.abs(toNext) >= 0.15 &&
      Math.sign(fromPrev) === -Math.sign(toNext) &&
      Math.abs(prevToNext) < 0.05

    if (isSpike) {
      missing.push(`isolated spike removed ${row.date} ${row.code} ${row.name} close=${row.close}`)
    }
    return !isSpike
  })
}

function pickOnOrAfter(rows, targetDate) {
  return rows.find((row) => compareDate(row.date, targetDate) >= 0)
}

function pickOnOrBefore(rows, targetDate) {
  return [...rows].reverse().find((row) => compareDate(row.date, targetDate) <= 0)
}

function windowReturn(rows, year, win) {
  const startTarget = `${year}-${win.start}`
  const endTarget = `${year}-${win.end}`
  const start = pickOnOrAfter(rows, startTarget)
  const end = pickOnOrBefore(rows, endTarget)
  if (!start || !end || compareDate(end.date, start.date) < 0) return null
  return {
    start_date: start.date,
    end_date: end.date,
    start_close: start.close,
    end_close: end.close,
    return_pct: Number(((end.close / start.close - 1) * 100).toFixed(4)),
  }
}

function summarize(values) {
  const xs = values.filter((x) => Number.isFinite(x))
  const sortedRows = [...xs].sort((a, b) => a - b)
  return {
    n: xs.length,
    avg: mean(xs),
    med: median(xs),
    winRate: xs.filter((x) => x > 0).length / xs.length,
    win: xs.filter((x) => x > 0).length,
    best: Math.max(...xs),
    worst: Math.min(...xs),
    sd: stdev(xs),
    q1: sortedRows[Math.floor((sortedRows.length - 1) * 0.25)],
    q3: sortedRows[Math.floor((sortedRows.length - 1) * 0.75)],
  }
}

function toCsv(rows) {
  const header = Object.keys(rows[0] || {})
  const escape = (value) => {
    const s = String(value ?? '')
    return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s
  }
  return [header.join(','), ...rows.map((row) => header.map((key) => escape(row[key])).join(','))].join('\n') + '\n'
}

function mdTable(headers, rows) {
  return [
    `| ${headers.join(' | ')} |`,
    `| ${headers.map(() => '---').join(' | ')} |`,
    ...rows.map((row) => `| ${row.join(' | ')} |`),
  ].join('\n')
}

const priceRows = []
const returnRows = []
const missing = []

for (const stock of stocks) {
  for (const year of historicalYears) {
    const rows = stockRowsForYear(stock, year)
    priceRows.push(...rows)
    if (rows.length === 0) {
      missing.push(`${year} ${stock.code}`)
      continue
    }

    for (const win of windows) {
      const result = windowReturn(rows, year, win)
      if (!result) {
        missing.push(`${year} ${stock.code} ${win.label}`)
        continue
      }
      returnRows.push({
        year,
        code: stock.code,
        name: stock.name,
        window: win.label,
        window_key: win.key,
        ...result,
        source: 'local TWSE MI_INDEX cache',
      })
    }
  }
}

returnRows.push(currentNanya)

const summaryRows = []
for (const stock of stocks) {
  for (const win of windows) {
    const rows = returnRows.filter((row) =>
      row.code === stock.code &&
      row.window_key === win.key &&
      row.year >= 2016 &&
      row.year <= 2025
    )
    if (rows.length === 0) continue
    const s = summarize(rows.map((row) => row.return_pct))
    summaryRows.push({
      code: stock.code,
      name: stock.name,
      window: win.label,
      sample: '2016-2025',
      n: s.n,
      avg_pct: Number(s.avg.toFixed(2)),
      median_pct: Number(s.med.toFixed(2)),
      win_rate_pct: Number((s.winRate * 100).toFixed(0)),
      win_count: s.win,
      best_pct: Number(s.best.toFixed(2)),
      worst_pct: Number(s.worst.toFixed(2)),
      stdev_pct: Number(s.sd.toFixed(2)),
      q1_pct: Number(s.q1.toFixed(2)),
      q3_pct: Number(s.q3.toFixed(2)),
    })
  }
}

for (const win of windows) {
  const yearlyBasketReturns = historicalYears.map((year) => {
    const rows = returnRows.filter((row) =>
      row.year === year &&
      row.window_key === win.key &&
      stocks.some((stock) => stock.code === row.code)
    )
    if (rows.length !== stocks.length) return null
    return Number(mean(rows.map((row) => row.return_pct)).toFixed(4))
  }).filter((x) => x !== null)
  if (yearlyBasketReturns.length === 0) continue

  const s = summarize(yearlyBasketReturns)
  summaryRows.push({
    code: 'FOUR_EQ',
    name: '塑化四寶等權',
    window: win.label,
    sample: '2016-2025',
    n: s.n,
    avg_pct: Number(s.avg.toFixed(2)),
    median_pct: Number(s.med.toFixed(2)),
    win_rate_pct: Number((s.winRate * 100).toFixed(0)),
    win_count: s.win,
    best_pct: Number(s.best.toFixed(2)),
    worst_pct: Number(s.worst.toFixed(2)),
    stdev_pct: Number(s.sd.toFixed(2)),
    q1_pct: Number(s.q1.toFixed(2)),
    q3_pct: Number(s.q3.toFixed(2)),
  })
}

mkdirSync(outDir, { recursive: true })
writeFileSync(resolve(outDir, 'plastic-four-seasonality-prices.csv'), toCsv(priceRows))
writeFileSync(resolve(outDir, 'plastic-four-seasonality-returns.csv'), toCsv(returnRows))
writeFileSync(resolve(outDir, 'plastic-four-seasonality-summary.csv'), toCsv(summaryRows))

const nanya0626 = returnRows
  .filter((row) => row.code === '1303' && row.window_key === '0626_0701')
  .sort((a, b) => a.year - b.year)
const nanya0626History = nanya0626.filter((row) => row.year <= 2025)
const nanya0626Stats = summarize(nanya0626History.map((row) => row.return_pct))
const nanya0701Stats = summarize(returnRows
  .filter((row) => row.code === '1303' && row.window_key === '0620_0701' && row.year <= 2025)
  .map((row) => row.return_pct))
const four0626Stats = summaryRows.find((row) => row.code === 'FOUR_EQ' && row.window === '6/26→7/1')
const four0710Stats = summaryRows.find((row) => row.code === 'FOUR_EQ' && row.window === '6/20→7/10')

const summaryTable = mdTable(
  ['標的', '窗口', '樣本', '平均', '中位數', '勝率', '最佳', '最差'],
  summaryRows
    .filter((row) => ['1303', 'FOUR_EQ', '1301', '1326', '6505'].includes(row.code))
    .filter((row) => ['6/26→7/1', '6/20→7/10'].includes(row.window))
    .map((row) => [
      `${row.name}${row.code === 'FOUR_EQ' ? '' : ` ${row.code}`}`,
      row.window,
      `${row.sample} n=${row.n}`,
      pct(row.avg_pct),
      pct(row.median_pct),
      `${row.win_count}/${row.n} (${row.win_rate_pct}%)`,
      pct(row.best_pct),
      pct(row.worst_pct),
    ])
)

const nanyaAnnualTable = mdTable(
  ['年', '窗口', '起日', '迄日', '起收', '迄收', '報酬'],
  nanya0626.map((row) => [
    String(row.year),
    row.window,
    row.start_date,
    row.end_date,
    fmt.format(row.start_close),
    fmt.format(row.end_close),
    pct(row.return_pct),
  ])
)

const plasticFourAnnualTable = mdTable(
  ['年', '台塑', '南亞', '台化', '台塑化', '四寶等權'],
  historicalYears.map((year) => {
    const rows = stocks.map((stock) => returnRows.find((row) =>
      row.year === year &&
      row.code === stock.code &&
      row.window_key === '0626_0701'
    ))
    const values = rows.map((row) => row?.return_pct).filter((v) => Number.isFinite(v))
    return [
      String(year),
      pct(rows[0]?.return_pct ?? NaN),
      pct(rows[1]?.return_pct ?? NaN),
      pct(rows[2]?.return_pct ?? NaN),
      pct(rows[3]?.return_pct ?? NaN),
      pct(mean(values)),
    ]
  })
)

const currentNote = `2026 年目前只把南亞放入同窗口對照：6/26 收 148、7/1 收 183，報酬 ${pct(currentNanya.return_pct)}。四寶其他三檔 2026 逐日價本地沒有已驗快照，不硬補。`

const narrative = `# EP33 南亞季底帳本研究｜塑化四寶季節性

> 生成時間：${new Date().toISOString()}  
> 資料：本地 TWSE MI_INDEX 快取（2016-2025 六七月日收盤價），另接 EP33 已驗南亞 2026/6/26→2026/7/1。  
> 口徑：用交易日對齊，起日取目標日當天或之後第一個交易日，迄日取目標日當天或之前最後一個交易日。  
> 注意：這裡是未還原股價路徑，不是含息總報酬；6-7 月常遇到除息，未還原股價可能低估或扭曲報酬。

## 先講結論

- ${currentNote}
- 南亞今年這段很兇，但歷史不是「每年六月底買南亞都會爽」。2016-2025 的南亞 6/26→7/1，平均 ${pct(nanya0626Stats.avg)}、中位數 ${pct(nanya0626Stats.med)}、勝率 ${nanya0626Stats.win}/${nanya0626Stats.n}。
- 如果用比較寬的 6/20→7/1，看半年底前後，南亞 2016-2025 平均 ${pct(nanya0701Stats.avg)}、中位數 ${pct(nanya0701Stats.med)}、勝率 ${nanya0701Stats.win}/${nanya0701Stats.n}。這比較像季底資金會拿來翻帳本，不是穩定套利規律。
- 塑化四寶等權 6/26→7/1 的歷史中位數是 ${four0626Stats ? pct(four0626Stats.median_pct) : 'NA'}，6/20→7/10 的歷史中位數是 ${four0710Stats ? pct(four0710Stats.median_pct) : 'NA'}。四寶不是每檔同一個故事，南亞這次特別是因為電子材料、南電、集團帳本重算一起被市場接起來。
- 所以口播可以保留「半年底市場把台塑集團帳本拿出來重算」這個市場語言，但主因要放在 AI 材料重估和塑膠主線，不能講成「集團作帳所以一定拉股價」。

## 2016-2025 季節性摘要

${summaryTable}

## 南亞 1303｜6/26→7/1 每年表現

${nanyaAnnualTable}

## 塑化四寶｜6/26→7/1 每年表現

${plasticFourAnnualTable}

## 口播怎麼用

可以細講「集團作帳」，但要把語氣改成市場語言：

> 我說的集團作帳，不是做假帳，也不是公司違法。比較精準的講法是，半年底到了，市場會把台塑集團這本帳翻出來重算一次。  
> 南亞以前常被當老塑化看，可是這次南電在漲、電子材料在漲、塑膠線又剛好變成全市場最強，大家就會問：南亞這本帳是不是被放在倉庫太久？  
> 可是歷史資料也提醒我，這不是什麼六月底買、七月初一定賺的日曆魔法。南亞 2016 到 2025 的 6/26 到 7/1，勝率沒有高到可以閉眼買。今年兇，是因為季底這個時間點，剛好撞上 AI 材料重估跟台塑集團帳本重算。

## Qwen 互評後修正

Qwen 的反對點比支持點強，採納：

- 不把「集團作帳」當主因。歷史資料不支持季底必拉，南亞 6/26→7/1 十年平均 ${pct(nanya0626Stats.avg)}，塑化四寶等權同窗口勝率只有 ${four0626Stats ? `${four0626Stats.win_count}/${four0626Stats.n}` : 'NA'}。
- 圖卡不能用「半年底／集團帳本」當主標，會太像因果機制。主標改成反直覺：南亞 +23%，但這不是季節魔法。
- 口播順序改成先拆迷思，再講今年為什麼特別。南亞今年是 AI 材料重估、塑膠類主線、台塑集團名字被市場接在一起，剛好撞上半年底時間點。
- 後續力道不綁集團作帳，回到兩個驗證點：塑膠類大紅有沒有守住、南亞爆量後有沒有開高轉弱。

## 圖卡建議

- 標題：南亞 +23% 不是季節魔法
- 副標：今年很兇，但歷史沒有支持「六月底必拉」。這波更像 AI 材料重估，剛好撞上塑膠主線和半年底帳本。
- 主數字：南亞 2026 6/26→7/1 ${pct(currentNanya.return_pct)}；2016-2025 同窗口歷史中位 ${pct(nanya0626Stats.med)}；塑化四寶等權同窗口勝率 ${four0626Stats ? `${four0626Stats.win_count}/${four0626Stats.n}` : 'NA'}；南亞 6/20→7/10 中位 ${pct(summaryRows.find((row) => row.code === '1303' && row.window === '6/20→7/10')?.median_pct ?? NaN)}。
- 風險註記：不是做假帳，不是保證季節行情；除息季未還原股價會扭曲報酬。

## 資料與限制

- 歷史價格：本地 TWSE MI_INDEX 快取 .tmp/twse_mi_index_cache_v2/YYYY-MM-DD.json。
- 2026 南亞：docs/self-media/podcast/ep33/card-data-check.md 已核對 6/26=148、7/1=183。
- 2026 四寶其他三檔：本地沒有已驗 6/26 與 7/1 價格，本稿先不硬補。
- 缺漏：${missing.length ? missing.join('; ') : '無'}。
`

writeFileSync(resolve(outDir, 'nanya-seasonality-research.md'), narrative)

console.log('wrote docs/self-media/podcast/ep33/plastic-four-seasonality-prices.csv')
console.log('wrote docs/self-media/podcast/ep33/plastic-four-seasonality-returns.csv')
console.log('wrote docs/self-media/podcast/ep33/plastic-four-seasonality-summary.csv')
console.log('wrote docs/self-media/podcast/ep33/nanya-seasonality-research.md')
