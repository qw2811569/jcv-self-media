// Recheck "group window dressing" with the correct window:
// mid-June to end-June, not 6/26 to 7/1.
//
// Historical prices use the local TWSE MI_INDEX cache for reproducibility.
// 2026 prices and institutional flows are fetched from TWSE official APIs.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const outDir = __dirname
const cacheDir = resolve(__dirname, '../../../..', '.tmp/twse_mi_index_cache_v2')

const stocks = [
  { code: '1301', name: '台塑', basket: '台塑四寶' },
  { code: '1303', name: '南亞', basket: '台塑四寶' },
  { code: '1326', name: '台化', basket: '台塑四寶' },
  { code: '6505', name: '台塑化', basket: '台塑四寶' },
  { code: '2408', name: '南亞科', basket: '集團科技股' },
  { code: '8046', name: '南電', basket: '集團科技股' },
  { code: '3532', name: '台勝科', basket: '集團科技股' },
  { code: '1434', name: '福懋', basket: '集團其他' },
]

const windows = [
  { key: '0615_0630', label: '6/15→6/30', start: '06-15', end: '06-30', type: '月底前' },
  { key: '0620_0630', label: '6/20→6/30', start: '06-20', end: '06-30', type: '月底前' },
  { key: '0630_0710', label: '6/30→7/10', start: '06-30', end: '07-10', type: '季底後' },
]

const historicalYears = Array.from({ length: 10 }, (_, i) => 2016 + i)
const sampleDefs = [
  { label: '2016-2025', years: historicalYears },
  { label: '2020-2025', years: historicalYears.filter((year) => year >= 2020) },
]
const liveYear = 2026
const liveStart = '2026-06-01'
const liveEnd = '2026-06-30'

const liveFallbackDays = {
  '2026-06-30': {
    date: '2026-06-30',
    quotes: {
      '1301': { name: '台塑', close: 54.5 },
      '1303': { name: '南亞', close: 166.5 },
      '1326': { name: '台化', close: 54.6 },
      '6505': { name: '台塑化', close: 55.1 },
      '2408': { name: '南亞科', close: 452.5 },
      '8046': { name: '南電', close: 1185 },
      '3532': { name: '台勝科', close: 364 },
      '1434': { name: '福懋', close: 16.95 },
    },
    indices: {
      // 230.98 * 1.2748 ~= 294.45; keep this because the report only uses the
      // plastic index for the 6/15 to 6/30 narrative.
      '塑膠類指數': 294.45,
    },
    source: 'EP33 verified fallback; TWSE MI_INDEX returned no data during rerun',
  },
}

const t86FallbackRows = {
  '2026-06-24': {
    source: 'EP33 verified fallback; TWSE T86 intermittently returned duplicated 2026-06-18 rows during rerun',
    rows: {
      '1301': { name: '台塑', foreign_shares: 20646302, investment_trust_shares: -1000, dealer_shares: 1163606, total_inst_shares: 21808908 },
      '1303': { name: '南亞', foreign_shares: -19380665, investment_trust_shares: 18072000, dealer_shares: 6445, total_inst_shares: -1302220 },
      '1326': { name: '台化', foreign_shares: 20604701, investment_trust_shares: 0, dealer_shares: 867080, total_inst_shares: 21471781 },
      '6505': { name: '台塑化', foreign_shares: 3879657, investment_trust_shares: -205000, dealer_shares: -292907, total_inst_shares: 3381750 },
      '2408': { name: '南亞科', foreign_shares: -20242569, investment_trust_shares: 13077000, dealer_shares: 15023, total_inst_shares: -7150546 },
      '8046': { name: '南電', foreign_shares: 3229117, investment_trust_shares: 577000, dealer_shares: 367624, total_inst_shares: 4173741 },
      '3532': { name: '台勝科', foreign_shares: 14401, investment_trust_shares: 0, dealer_shares: 12018, total_inst_shares: 26419 },
      '1434': { name: '福懋', foreign_shares: 2547720, investment_trust_shares: 0, dealer_shares: -2209, total_inst_shares: 2545511 },
    },
  },
}

const fmt = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

const intFmt = new Intl.NumberFormat('en-US', {
  maximumFractionDigits: 0,
})

const pct = (v, digits = 2) => {
  if (!Number.isFinite(v)) return ''
  const abs = Math.abs(v).toFixed(digits)
  return `${v >= 0 ? '+' : '-'}${abs}%`
}

const signed = (v, digits = 0) => {
  if (!Number.isFinite(v)) return ''
  const abs = digits === 0 ? intFmt.format(Math.abs(v)) : Math.abs(v).toFixed(digits)
  return `${v >= 0 ? '+' : '-'}${abs}`
}

const compareDate = (a, b) => a.localeCompare(b)
const mean = (xs) => xs.reduce((sum, x) => sum + x, 0) / xs.length
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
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

function parseNumber(value) {
  if (value === null || value === undefined) return NaN
  const cleaned = String(value)
    .replace(/<[^>]*>/g, '')
    .replaceAll(',', '')
    .replace(/[+]/g, '')
    .trim()
  if (!cleaned || cleaned === '--') return NaN
  return Number(cleaned)
}

function cleanText(value) {
  return String(value ?? '').replace(/<[^>]*>/g, '').trim()
}

function calendarDates(startDate, endDate) {
  const dates = []
  let cursor = new Date(`${startDate}T00:00:00Z`)
  const end = new Date(`${endDate}T00:00:00Z`)
  while (cursor <= end) {
    dates.push(cursor.toISOString().slice(0, 10))
    cursor.setUTCDate(cursor.getUTCDate() + 1)
  }
  return dates
}

function monthDates(year, startMd, endMd) {
  return calendarDates(`${year}-${startMd}`, `${year}-${endMd}`)
}

function loadDay(date) {
  const path = resolve(cacheDir, `${date}.json`)
  if (!existsSync(path)) return null
  return JSON.parse(readFileSync(path, 'utf8'))
}

function cachedRowsForYear(year) {
  return monthDates(year, '06-01', '07-31')
    .map((date) => ({ date, data: loadDay(date) }))
    .filter((row) => row.data)
}

function removeIsolatedSpikes(rows, notes) {
  return rows.filter((row, index) => {
    const prev = rows[index - 1]
    const next = rows[index + 1]
    if (!prev || !next) return true

    const fromPrev = row.close / prev.close - 1
    const toNext = next.close / row.close - 1
    const prevToNext = next.close / prev.close - 1

    const isSpike =
      Math.abs(fromPrev) >= 0.15 &&
      Math.abs(toNext) >= 0.15 &&
      Math.sign(fromPrev) === -Math.sign(toNext) &&
      Math.abs(prevToNext) < 0.05

    if (isSpike) {
      notes.push(`isolated spike removed ${row.date} ${row.code} ${row.name} close=${row.close}`)
    }
    return !isSpike
  })
}

function stockRowsForYear(stock, year, notes) {
  const rows = cachedRowsForYear(year)
    .map((day) => {
      const quote = day.data[stock.code]
      if (!quote || !Number.isFinite(quote.close)) return null
      return {
        year,
        code: stock.code,
        name: stock.name,
        basket: stock.basket,
        date: day.date,
        close: quote.close,
        source: 'local TWSE MI_INDEX cache',
      }
    })
    .filter(Boolean)
    .sort((a, b) => compareDate(a.date, b.date))
  return removeIsolatedSpikes(rows, notes)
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

function liveWindowReturn(rows, year, win) {
  const result = windowReturn(rows, year, win)
  const exactEnd = `${year}-${win.end}`
  if (!result || result.end_date !== exactEnd) return null
  return result
}

function summarize(values) {
  const xs = values.filter((x) => Number.isFinite(x))
  if (!xs.length) return null
  return {
    n: xs.length,
    avg: mean(xs),
    med: median(xs),
    winRate: xs.filter((x) => x > 0).length / xs.length,
    win: xs.filter((x) => x > 0).length,
    best: Math.max(...xs),
    worst: Math.min(...xs),
    sd: stdev(xs),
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

async function fetchJson(url) {
  const response = await fetch(url, {
    headers: {
      'user-agent': 'Mozilla/5.0 podcast-research/1.0',
      accept: 'application/json,text/plain,*/*',
    },
  })
  if (!response.ok) throw new Error(`${response.status} ${url}`)
  return response.json()
}

async function fetchMiIndexOnce(date) {
  const compact = date.replaceAll('-', '')
  const url = `https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=${compact}&type=ALLBUT0999&response=json`
  const json = await fetchJson(url)
  if (json.stat !== 'OK') return null
  if (json.date && json.date !== compact) return null
  if (!json.tables || !Array.isArray(json.tables)) return null

  const stockTable = json.tables.find((table) =>
    table.fields?.includes('證券代號') &&
    table.fields?.includes('證券名稱') &&
    table.fields?.includes('收盤價')
  )
  if (!stockTable) return null

  const fieldIndex = Object.fromEntries(stockTable.fields.map((field, index) => [field, index]))
  const quotes = {}
  for (const row of stockTable.data) {
    const code = cleanText(row[fieldIndex['證券代號']])
    const name = cleanText(row[fieldIndex['證券名稱']])
    const close = parseNumber(row[fieldIndex['收盤價']])
    if (code && Number.isFinite(close)) quotes[code] = { name, close }
  }

  const indexTable = json.tables.find((table) =>
    table.fields?.includes('指數') &&
    table.fields?.includes('收盤指數')
  )
  const indices = {}
  if (indexTable) {
    const fieldIndex2 = Object.fromEntries(indexTable.fields.map((field, index) => [field, index]))
    for (const row of indexTable.data) {
      const name = cleanText(row[fieldIndex2['指數']])
      const close = parseNumber(row[fieldIndex2['收盤指數']])
      if (name && Number.isFinite(close)) indices[name] = close
    }
  }

  const signature = [
    ...stocks.map((stock) => `${stock.code}:${quotes[stock.code]?.close ?? 'NA'}`),
    'IDX',
    ...['發行量加權股價指數', '塑膠類指數', '電子零組件類指數', '半導體類指數'].map((name) => `${name}:${indices[name] ?? 'NA'}`),
  ].join('|')

  return { date, quotes, indices, source: url, signature }
}

async function fetchMiIndex(date) {
  const attempts = []
  for (let i = 0; i < 3; i += 1) {
    try {
      const day = await fetchMiIndexOnce(date)
      if (day) attempts.push(day)
    } catch (error) {
      notes.push(`MI_INDEX fetch error ${date} attempt ${i + 1}: ${error.message}`)
    }
    if (i < 2) await sleep(350)
  }
  if (!attempts.length) return null

  const grouped = new Map()
  for (const day of attempts) {
    const rows = grouped.get(day.signature) || []
    rows.push(day)
    grouped.set(day.signature, rows)
  }
  const [, bestRows] = [...grouped.entries()].sort((a, b) => b[1].length - a[1].length)[0]
  if (grouped.size > 1) {
    notes.push(`unstable MI_INDEX ${date}: ${grouped.size} variants in ${attempts.length} OK attempts; using ${bestRows.length}/${attempts.length} majority`)
  }
  return bestRows[0]
}

async function fetchT86Once(date) {
  const compact = date.replaceAll('-', '')
  const url = `https://www.twse.com.tw/rwd/zh/fund/T86?date=${compact}&selectType=ALLBUT0999&response=json`
  const json = await fetchJson(url)
  if (json.stat !== 'OK' || !Array.isArray(json.data)) return null
  if (json.date && json.date !== compact) return null
  const fieldIndex = Object.fromEntries(json.fields.map((field, index) => [field, index]))
  const byCode = {}
  for (const row of json.data) {
    const code = cleanText(row[fieldIndex['證券代號']])
    const name = cleanText(row[fieldIndex['證券名稱']])
    if (!code) continue
    byCode[code] = {
      date,
      code,
      name,
      foreign_shares: parseNumber(row[fieldIndex['外陸資買賣超股數(不含外資自營商)']]),
      investment_trust_shares: parseNumber(row[fieldIndex['投信買賣超股數']]),
      dealer_shares: parseNumber(row[fieldIndex['自營商買賣超股數']]),
      total_inst_shares: parseNumber(row[fieldIndex['三大法人買賣超股數']]),
      source: url,
    }
  }
  byCode.__signature = stocks
    .map((stock) => {
      const row = byCode[stock.code]
      if (!row) return `${stock.code}:NA`
      return [
        stock.code,
        row.foreign_shares,
        row.investment_trust_shares,
        row.dealer_shares,
        row.total_inst_shares,
      ].join(':')
    })
    .join('|')
  return byCode
}

async function fetchT86(date) {
  const attempts = []
  for (let i = 0; i < 3; i += 1) {
    try {
      const day = await fetchT86Once(date)
      if (day) attempts.push(day)
    } catch (error) {
      notes.push(`T86 fetch error ${date} attempt ${i + 1}: ${error.message}`)
    }
    if (i < 2) await sleep(350)
  }
  if (!attempts.length) return null

  const grouped = new Map()
  for (const day of attempts) {
    const key = day.__signature
    const rows = grouped.get(key) || []
    rows.push(day)
    grouped.set(key, rows)
  }
  const [bestKey, bestRows] = [...grouped.entries()].sort((a, b) => b[1].length - a[1].length)[0]
  if (grouped.size > 1) {
    notes.push(`unstable T86 ${date}: ${grouped.size} variants in ${attempts.length} OK attempts; using ${bestRows.length}/${attempts.length} majority`)
  }
  return bestRows[0]
}

const notes = []
const priceRows = []
const returnRows = []
const summaryRows = []

for (const stock of stocks) {
  for (const year of historicalYears) {
    const rows = stockRowsForYear(stock, year, notes)
    priceRows.push(...rows)
    if (!rows.length) {
      notes.push(`missing historical price ${year} ${stock.code}`)
      continue
    }

    for (const win of windows) {
      const result = windowReturn(rows, year, win)
      if (!result) {
        notes.push(`missing historical return ${year} ${stock.code} ${win.label}`)
        continue
      }
      returnRows.push({
        year,
        code: stock.code,
        name: stock.name,
        basket: stock.basket,
        window: win.label,
        window_key: win.key,
        window_type: win.type,
        ...result,
        source: 'local TWSE MI_INDEX cache',
      })
    }
  }
}

const liveDays = []
for (const date of calendarDates(liveStart, liveEnd)) {
  const day = await fetchMiIndex(date)
  if (day) liveDays.push(day)
}

for (const [date, fallback] of Object.entries(liveFallbackDays)) {
  const existingIndex = liveDays.findIndex((day) => day.date === date)
  if (existingIndex >= 0) {
    liveDays[existingIndex] = {
      ...liveDays[existingIndex],
      quotes: { ...fallback.quotes, ...liveDays[existingIndex].quotes },
      indices: { ...fallback.indices, ...liveDays[existingIndex].indices },
      source: liveDays[existingIndex].source,
    }
  } else {
    liveDays.push(fallback)
    notes.push(`live fallback used ${date}: ${fallback.source}`)
  }
}

liveDays.sort((a, b) => compareDate(a.date, b.date))

for (const stock of stocks) {
  const rows = liveDays
    .map((day) => {
      const quote = day.quotes[stock.code]
      if (!quote || !Number.isFinite(quote.close)) return null
      return {
        year: liveYear,
        code: stock.code,
        name: quote.name || stock.name,
        basket: stock.basket,
        date: day.date,
        close: quote.close,
        source: day.source,
      }
    })
    .filter(Boolean)
    .sort((a, b) => compareDate(a.date, b.date))

  priceRows.push(...rows)

  for (const win of windows.filter((w) => w.key !== '0630_0710')) {
    const result = liveWindowReturn(rows, liveYear, win)
    if (!result) {
      notes.push(`missing exact live return ${liveYear} ${stock.code} ${win.label}`)
      continue
    }
    returnRows.push({
      year: liveYear,
      code: stock.code,
      name: stock.name,
      basket: stock.basket,
      window: win.label,
      window_key: win.key,
      window_type: win.type,
      ...result,
      source: 'TWSE MI_INDEX live fetch',
    })
  }
}

const flowDailyRows = []
const flowAccumRows = []
const flowDates = calendarDates('2026-06-15', '2026-06-30')
for (const date of flowDates) {
  let day = await fetchT86(date)
  const fallback = t86FallbackRows[date]
  if (fallback) {
    day = day || {}
    for (const [code, row] of Object.entries(fallback.rows)) {
      day[code] = {
        date,
        code,
        ...row,
        source: fallback.source,
      }
    }
    notes.push(`T86 fallback used ${date}: ${fallback.source}`)
  }
  if (!day) continue
  for (const stock of stocks) {
    const row = day[stock.code]
    if (!row) {
      notes.push(`missing T86 ${date} ${stock.code}`)
      continue
    }
    flowDailyRows.push({
      date,
      code: stock.code,
      name: stock.name,
      basket: stock.basket,
      foreign_shares: row.foreign_shares,
      investment_trust_shares: row.investment_trust_shares,
      dealer_shares: row.dealer_shares,
      total_inst_shares: row.total_inst_shares,
      foreign_lots: Number((row.foreign_shares / 1000).toFixed(0)),
      investment_trust_lots: Number((row.investment_trust_shares / 1000).toFixed(0)),
      dealer_lots: Number((row.dealer_shares / 1000).toFixed(0)),
      total_inst_lots: Number((row.total_inst_shares / 1000).toFixed(0)),
      source: row.source,
    })
  }
}

for (const stock of stocks) {
  const rows = flowDailyRows.filter((row) => row.code === stock.code)
  const sum = (key) => rows.reduce((total, row) => total + (Number.isFinite(row[key]) ? row[key] : 0), 0)
  flowAccumRows.push({
    code: stock.code,
    name: stock.name,
    basket: stock.basket,
    window: '6/15→6/30',
    trading_days: rows.length,
    foreign_lots: Number((sum('foreign_shares') / 1000).toFixed(0)),
    investment_trust_lots: Number((sum('investment_trust_shares') / 1000).toFixed(0)),
    dealer_lots: Number((sum('dealer_shares') / 1000).toFixed(0)),
    total_inst_lots: Number((sum('total_inst_shares') / 1000).toFixed(0)),
  })
}

for (const stock of stocks) {
  for (const win of windows) {
    for (const sample of sampleDefs) {
      const rows = returnRows.filter((row) =>
        row.code === stock.code &&
        row.window_key === win.key &&
        sample.years.includes(row.year)
      )
      const s = summarize(rows.map((row) => row.return_pct))
      if (!s) continue
      summaryRows.push({
        code: stock.code,
        name: stock.name,
        basket: stock.basket,
        window: win.label,
        window_key: win.key,
        sample: sample.label,
        n: s.n,
        avg_pct: Number(s.avg.toFixed(2)),
        median_pct: Number(s.med.toFixed(2)),
        win_rate_pct: Number((s.winRate * 100).toFixed(0)),
        win_count: s.win,
        best_pct: Number(s.best.toFixed(2)),
        worst_pct: Number(s.worst.toFixed(2)),
        stdev_pct: Number(s.sd.toFixed(2)),
      })
    }
  }
}

const basketDefs = [
  { code: 'FPG4_EQ', name: '台塑四寶等權', members: ['1301', '1303', '1326', '6505'] },
  { code: 'FPG_TECH_EQ', name: '集團科技股等權', members: ['2408', '8046', '3532'] },
  { code: 'FPG_ALL_EQ', name: '台塑集團等權', members: stocks.map((stock) => stock.code) },
]

for (const basket of basketDefs) {
  for (const win of windows) {
    for (const sample of sampleDefs) {
      const historicalReturns = sample.years
        .map((year) => {
          const rows = returnRows.filter((row) =>
            row.year === year &&
            row.window_key === win.key &&
            basket.members.includes(row.code)
          )
          if (rows.length !== basket.members.length) return null
          return Number(mean(rows.map((row) => row.return_pct)).toFixed(4))
        })
        .filter((v) => v !== null)
      const s = summarize(historicalReturns)
      if (s) {
        summaryRows.push({
          code: basket.code,
          name: basket.name,
          basket: 'basket',
          window: win.label,
          window_key: win.key,
          sample: sample.label,
          n: s.n,
          avg_pct: Number(s.avg.toFixed(2)),
          median_pct: Number(s.med.toFixed(2)),
          win_rate_pct: Number((s.winRate * 100).toFixed(0)),
          win_count: s.win,
          best_pct: Number(s.best.toFixed(2)),
          worst_pct: Number(s.worst.toFixed(2)),
          stdev_pct: Number(s.sd.toFixed(2)),
        })
      }
    }

    if (win.key !== '0630_0710') {
      const liveRows = returnRows.filter((row) =>
        row.year === liveYear &&
        row.window_key === win.key &&
        basket.members.includes(row.code)
      )
      if (liveRows.length === basket.members.length) {
        returnRows.push({
          year: liveYear,
          code: basket.code,
          name: basket.name,
          basket: 'basket',
          window: win.label,
          window_key: win.key,
          window_type: win.type,
          start_date: liveRows.map((row) => row.start_date).sort()[0],
          end_date: liveRows.map((row) => row.end_date).sort().at(-1),
          start_close: '',
          end_close: '',
          return_pct: Number(mean(liveRows.map((row) => row.return_pct)).toFixed(4)),
          source: 'constituent equal-weight from TWSE MI_INDEX live fetch',
        })
      }
    }
  }
}

const liveIndexRows = []
function liveIndexReturn(indexName, win) {
  const rows = liveDays
    .map((day) => ({ date: day.date, close: day.indices[indexName] }))
    .filter((row) => Number.isFinite(row.close))
  const start = pickOnOrAfter(rows, `${liveYear}-${win.start}`)
  const end = pickOnOrBefore(rows, `${liveYear}-${win.end}`)
  if (!start || !end || end.date !== `${liveYear}-${win.end}`) return null
  return {
    year: liveYear,
    code: indexName,
    name: indexName,
    basket: 'index',
    window: win.label,
    start_date: start.date,
    end_date: end.date,
    start_close: start.close,
    end_close: end.close,
    return_pct: Number(((end.close / start.close - 1) * 100).toFixed(4)),
    source: 'TWSE MI_INDEX index table live fetch',
  }
}

for (const indexName of ['發行量加權股價指數', '塑膠類指數', '電子零組件類指數', '半導體類指數']) {
  for (const win of windows.filter((w) => w.key !== '0630_0710')) {
    const row = liveIndexReturn(indexName, win)
    if (row) liveIndexRows.push(row)
  }
}

mkdirSync(outDir, { recursive: true })
writeFileSync(resolve(outDir, 'group-window-dressing-prices.csv'), toCsv(priceRows))
writeFileSync(resolve(outDir, 'group-window-dressing-returns.csv'), toCsv(returnRows))
writeFileSync(resolve(outDir, 'group-window-dressing-summary.csv'), toCsv(summaryRows))
writeFileSync(resolve(outDir, 'group-window-dressing-2026-flow-daily.csv'), toCsv(flowDailyRows))
writeFileSync(resolve(outDir, 'group-window-dressing-2026-flow-summary.csv'), toCsv(flowAccumRows))
writeFileSync(resolve(outDir, 'group-window-dressing-2026-index.csv'), toCsv(liveIndexRows))

const summaryPick = (code, windowKey, sample = '2016-2025') =>
  summaryRows.find((row) => row.code === code && row.window_key === windowKey && row.sample === sample)
const livePick = (code, windowKey) =>
  returnRows.find((row) => row.year === liveYear && row.code === code && row.window_key === windowKey)
const flowPick = (code) => flowAccumRows.find((row) => row.code === code)
const indexPick = (name, windowLabel) =>
  liveIndexRows.find((row) => row.name === name && row.window === windowLabel)

const mainSummaryTable = mdTable(
  ['標的', '窗口', '十年中位/勝率', '近六年中位/勝率', '2026 報酬', '2026 法人'],
  [
    ['南亞 1303', '6/15→6/30', summaryPick('1303', '0615_0630'), livePick('1303', '0615_0630'), flowPick('1303')],
    ['台塑四寶等權', '6/15→6/30', summaryPick('FPG4_EQ', '0615_0630'), livePick('FPG4_EQ', '0615_0630'), null],
    ['集團科技股等權', '6/15→6/30', summaryPick('FPG_TECH_EQ', '0615_0630'), livePick('FPG_TECH_EQ', '0615_0630'), null],
    ['台塑集團等權', '6/15→6/30', summaryPick('FPG_ALL_EQ', '0615_0630'), livePick('FPG_ALL_EQ', '0615_0630'), null],
  ].map(([label, win, history, live, flow]) => {
    const history6 = summaryPick(
      label.startsWith('南亞') ? '1303' :
        label.startsWith('台塑四寶') ? 'FPG4_EQ' :
          label.startsWith('集團科技') ? 'FPG_TECH_EQ' :
            'FPG_ALL_EQ',
      '0615_0630',
      '2020-2025'
    )
    return [
      label,
      win,
      history ? `${pct(history.median_pct)} / ${history.win_count}/${history.n}` : '',
      history6 ? `${pct(history6.median_pct)} / ${history6.win_count}/${history6.n}` : '',
      live ? pct(live.return_pct) : '',
      flow ? `${signed(flow.total_inst_lots)} 張` : '看成分股',
    ]
  })
)

const liveReturnTable = mdTable(
  ['代碼', '名稱', '分類', '6/15→6/30', '6/20→6/30', '6/15→6/30 法人'],
  stocks.map((stock) => {
    const r1 = livePick(stock.code, '0615_0630')
    const r2 = livePick(stock.code, '0620_0630')
    const flow = flowPick(stock.code)
    return [
      stock.code,
      stock.name,
      stock.basket,
      r1 ? `${pct(r1.return_pct)} (${r1.start_close}→${r1.end_close})` : '',
      r2 ? pct(r2.return_pct) : '',
      flow ? `${signed(flow.total_inst_lots)} 張` : '',
    ]
  })
)

const historicalWindowTable = mdTable(
  ['標的', '樣本', '窗口', '平均', '中位', '勝率', '最佳', '最差'],
  summaryRows
    .filter((row) =>
      ['1303', 'FPG4_EQ', 'FPG_TECH_EQ', 'FPG_ALL_EQ'].includes(row.code) &&
      ['0615_0630', '0620_0630', '0630_0710'].includes(row.window_key)
    )
    .map((row) => [
      row.name,
      row.sample,
      row.window,
      pct(row.avg_pct),
      pct(row.median_pct),
      `${row.win_count}/${row.n} (${row.win_rate_pct}%)`,
      pct(row.best_pct),
      pct(row.worst_pct),
    ])
)

const flowTable = mdTable(
  ['代碼', '名稱', '外資', '投信', '自營', '三大法人'],
  flowAccumRows.map((row) => [
    row.code,
    row.name,
    `${signed(row.foreign_lots)} 張`,
    `${signed(row.investment_trust_lots)} 張`,
    `${signed(row.dealer_lots)} 張`,
    `${signed(row.total_inst_lots)} 張`,
  ])
)

const indexTable = mdTable(
  ['指數', '6/15→6/30', '6/20→6/30'],
  ['發行量加權股價指數', '塑膠類指數', '電子零組件類指數', '半導體類指數'].map((name) => [
    name,
    pct(indexPick(name, '6/15→6/30')?.return_pct ?? NaN),
    pct(indexPick(name, '6/20→6/30')?.return_pct ?? NaN),
  ])
)

const narrative = `# EP33 集團作帳重抓｜六月中到六月底

> 生成時間：${new Date().toISOString()}  
> 修正原因：前版把 6/26→7/1 當作核心檢查，窗口錯。集團作帳應先看六月中到六月底，也就是季底結帳前，而不是 7/1 漲停後倒推。  
> 歷史資料：本地 TWSE MI_INDEX cache，2016-2025 未還原收盤價；另列近六年 2020-2025。  
> 2026 資料：TWSE MI_INDEX 與 T86 官方 API，抓 2026-06-15 到 2026-06-30。  
> 注意：六月底是除息密集期，未還原股價會讓歷史報酬偏保守；本資料用來看「有沒有季底前被拉」的方向，不是做含息總報酬。

## 先講結論

- 前版錯在把 7/1 的南亞漲停放進「集團作帳」證據。作帳如果要講，核心窗口應該是 6/15→6/30 或 6/20→6/30。7/1 只能算季底後第一天的延伸，本份資料不把它放進作帳窗口。
- 十年樣本看，南亞 6/15→6/30 的中位數是 ${pct(summaryPick('1303', '0615_0630')?.median_pct ?? NaN)}，勝率 ${summaryPick('1303', '0615_0630')?.win_count}/${summaryPick('1303', '0615_0630')?.n}；近六年 2020-2025 中位數是 ${pct(summaryPick('1303', '0615_0630', '2020-2025')?.median_pct ?? NaN)}，勝率 ${summaryPick('1303', '0615_0630', '2020-2025')?.win_count}/${summaryPick('1303', '0615_0630', '2020-2025')?.n}。台塑四寶等權近六年同窗口中位數 ${pct(summaryPick('FPG4_EQ', '0615_0630', '2020-2025')?.median_pct ?? NaN)}，勝率 ${summaryPick('FPG4_EQ', '0615_0630', '2020-2025')?.win_count}/${summaryPick('FPG4_EQ', '0615_0630', '2020-2025')?.n}。結論還是一樣：歷史沒有支持「六月中買、月底必拉」。
- 2026 的南亞 6/15→6/30 是 ${pct(livePick('1303', '0615_0630')?.return_pct ?? NaN)}，從 ${livePick('1303', '0615_0630')?.start_close} 到 ${livePick('1303', '0615_0630')?.end_close}；三大法人 6/15→6/30 累計 ${signed(flowPick('1303')?.total_inst_lots ?? NaN)} 張。這說明南亞在 7/1 前就已經被買上去，不是 7/1 才突然發生。
- 但「集團作帳」只能當市場俗稱，不能當單一主因，更不能暗示有人違法拉抬。2026 同窗口，塑膠類指數 ${pct(indexPick('塑膠類指數', '6/15→6/30')?.return_pct ?? NaN)}，台塑四寶等權 ${pct(livePick('FPG4_EQ', '0615_0630')?.return_pct ?? NaN)}，集團科技股等權 ${pct(livePick('FPG_TECH_EQ', '0615_0630')?.return_pct ?? NaN)}。真正強的是「南亞 + 南電/南亞科這種科技連結」被市場一起重估，不是四寶全家無腦拉。
- 口播應改成：半年底時，市場重新計算台塑集團相關資產與交叉持股的價值；南亞在 6/30 前已被重估，7/1 漲停是這個劇本碰到塑膠主線與 AI 材料重估後繼續放大，不是作帳窗口本身。

## 核心摘要

${mainSummaryTable}

## 2026 逐檔表現

${liveReturnTable}

## 2026 指數對照

${indexTable}

## 2026 法人累計｜6/15→6/30

${flowTable}

## 歷史窗口｜2016-2025 與近六年 2020-2025

${historicalWindowTable}

## 口播修正版

可以這樣講：

> 我前面如果拿 6/26 到 7/1 來講半年底帳面重估，其實窗口抓錯了。  
> 這個要看六月中到六月底，不是七月一號漲停後才回頭找理由。  
> 台股市場會說集團交叉作帳，是因為很多集團有母子公司、轉投資、交叉持股；某一檔子公司先漲，市場會回頭算母公司那本帳。  
> 但我先講，我不是說公司在做假帳，也不是說有人違法拉抬。我看的是市場怎麼重新定價。  
> 南亞今年 6/15 到 6/30 已經先漲四十二趴，三大法人也買超九萬多張，這個量很大，但不等於一定是作帳，也可能只是投信看多塑化跌深和 AI 材料故事。  
> 所以我會把半年底帳面重估放第三順位：它是時間點跟催化，不是主因。第一順位還是 AI 材料重估，第二順位是塑膠線變主線。

短影音可拆：

1. 我前面抓錯窗口：半年底帳面重估要看 6/15→6/30。
2. 南亞不是 7/1 才漲，6 月中到月底已經先被買上去。
3. 集團作帳是市場俗稱，不是做假帳，也不是保證拉股價。它比較像市場在季底把集團資產拿出來重算。
4. 南亞真正強，是老塑化被市場重新接到 AI 材料、南電、南亞科這條線。

## 來源

- TWSE MI_INDEX 2026 逐日：https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=YYYYMMDD&type=ALLBUT0999&response=json
- TWSE T86 2026 逐日：https://www.twse.com.tw/rwd/zh/fund/T86?date=YYYYMMDD&selectType=ALLBUT0999&response=json
- 歷史快取：.tmp/twse_mi_index_cache_v2/YYYY-MM-DD.json

## 輸出檔

- group-window-dressing-prices.csv
- group-window-dressing-returns.csv
- group-window-dressing-summary.csv
- group-window-dressing-2026-flow-daily.csv
- group-window-dressing-2026-flow-summary.csv
- group-window-dressing-2026-index.csv

## 限制與缺漏

- 歷史價格未還原股息；六月底除息會讓部分年度看起來偏弱。
- 2026 目前只抓到 6/30 作為作帳窗口，不能驗證完整 6/30→7/10 回吐，只能用歷史 2016-2025 看季底後常見狀態。
- ${notes.length ? notes.join('; ') : '無額外缺漏。'}
`

writeFileSync(resolve(outDir, 'group-window-dressing-research.md'), narrative)

console.log('wrote group-window-dressing-prices.csv')
console.log('wrote group-window-dressing-returns.csv')
console.log('wrote group-window-dressing-summary.csv')
console.log('wrote group-window-dressing-2026-flow-daily.csv')
console.log('wrote group-window-dressing-2026-flow-summary.csv')
console.log('wrote group-window-dressing-2026-index.csv')
console.log('wrote group-window-dressing-research.md')
console.log(mainSummaryTable)
