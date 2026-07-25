import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const DATE_START = '20260703'
const DATE_END = '20260709'

const INDUSTRY_NAMES = {
  '03': '塑膠工業',
  '17': '金融保險',
  '18': '貿易百貨',
  '22': '生技醫療業',
  '28': '電子零組件業',
}

const ELECTRONIC_BUCKETS = {
  ABF載板: ['3037', '8046', '3189'],
  被動元件: ['2327', '2492', '3042', '6173'],
  PCB: ['2368', '2383', '6213', '6274'],
  連接器: ['3533', '3605', '3665', '6191'],
}

const PLASTIC_FOUR = ['1301', '1303', '1326', '6505']

function num(value) {
  const raw = String(value ?? '').replace(/,/g, '').trim()
  if (!raw || raw === '--' || raw === '---') return null
  const n = Number(raw)
  return Number.isFinite(n) ? n : null
}

async function fetchJson(url) {
  const res = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0' } })
  if (!res.ok) throw new Error(`${res.status} ${url}`)
  return res.json()
}

function stockTable(json) {
  const table = json.tables?.find((t) => String(t.title || '').includes('每日收盤行情'))
  return table?.data || []
}

async function fetchCloseRows(date, type = 'ALLBUT0999') {
  const url = `https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=${date}&type=${type}&response=json`
  const json = await fetchJson(url)
  return stockTable(json)
}

async function fetchIndustryMap() {
  const rows = await fetchJson('https://openapi.twse.com.tw/v1/opendata/t187ap03_L')
  const map = new Map()
  for (const r of rows) {
    const code = String(r['公司代號'] || '').trim()
    if (!code) continue
    map.set(code, {
      code,
      name: String(r['公司簡稱'] || r['公司名稱'] || '').trim(),
      industryCode: String(r['產業別'] || '').padStart(2, '0'),
      shares: num(r['已發行普通股數或TDR原股發行股數']),
    })
  }
  return map
}

function parseClose(row) {
  const code = String(row[0] || '').trim()
  return {
    code,
    name: String(row[1] || '').trim(),
    volume: num(row[2]),
    value: num(row[4]),
    open: num(row[5]),
    high: num(row[6]),
    low: num(row[7]),
    close: num(row[8]),
  }
}

async function fetchT86(date, selectType = 'ALLBUT0999') {
  const url = `https://www.twse.com.tw/rwd/zh/fund/T86?date=${date}&selectType=${selectType}&response=json`
  const json = await fetchJson(url)
  const map = new Map()
  for (const r of json.data || []) {
    const code = String(r[0] || '').trim()
    if (!/^[0-9]{4}$/.test(code)) continue
    map.set(code, {
      code,
      name: String(r[1] || '').trim(),
      foreign: num(r[4]) ?? 0,
      trust: num(r[10]) ?? 0,
      dealer: num(r[11]) ?? 0,
      total: num(r[18]) ?? 0,
    })
  }
  return map
}

function formatPct(value) {
  if (value == null || !Number.isFinite(value)) return ''
  return `${value >= 0 ? '+' : ''}${value.toFixed(2)}%`
}

function formatLots(value) {
  if (value == null || !Number.isFinite(value)) return ''
  return Math.round(value / 1000).toLocaleString('en-US')
}

function buildStockRows(startRows, endRows, industryMap, t86End, t86Prev) {
  const start = new Map(startRows.map(parseClose).filter((r) => r.close).map((r) => [r.code, r]))
  const end = new Map(endRows.map(parseClose).filter((r) => r.close).map((r) => [r.code, r]))
  const rows = []
  for (const [code, e] of end) {
    const s = start.get(code)
    if (!s) continue
    const info = industryMap.get(code)
    if (!info) continue
    const ret = ((e.close / s.close) - 1) * 100
    const marketCap = info.shares && e.close ? (info.shares * e.close) / 100_000_000 : null
    const t = t86End.get(code)
    const p = t86Prev.get(code)
    rows.push({
      ...e,
      startClose: s.close,
      ret,
      industryCode: info.industryCode,
      industry: INDUSTRY_NAMES[info.industryCode] || info.industryCode,
      marketCap,
      foreign: t?.foreign ?? null,
      trust: t?.trust ?? null,
      dealer: t?.dealer ?? null,
      total: t?.total ?? null,
      foreign2d: (t?.foreign ?? 0) + (p?.foreign ?? 0),
      trust2d: (t?.trust ?? 0) + (p?.trust ?? 0),
      total2d: (t?.total ?? 0) + (p?.total ?? 0),
    })
  }
  return rows
}

function mdTable(headers, rows) {
  return [
    `| ${headers.join(' |')} |`,
    `| ${headers.map(() => '---').join(' |')} |`,
    ...rows.map((row) => `| ${row.join(' | ')} |`),
  ].join('\n')
}

function topByIndustry(rows, industryCode, limit = 8) {
  return rows
    .filter((r) => r.industryCode === industryCode)
    .filter((r) => (r.value || 0) >= 10_000_000 || (r.marketCap || 0) >= 50)
    .sort((a, b) => b.ret - a.ret)
    .slice(0, limit)
}

function weakestByIndustry(rows, industryCode, limit = 12) {
  return rows
    .filter((r) => r.industryCode === industryCode)
    .filter((r) => (r.value || 0) >= 10_000_000 || (r.marketCap || 0) >= 50)
    .sort((a, b) => a.ret - b.ret)
    .slice(0, limit)
}

function stockLine(r) {
  return [
    `${r.code} ${r.name}`,
    formatPct(r.ret),
    `${r.startClose} → ${r.close}`,
    `${r.marketCap ? r.marketCap.toFixed(0) : ''}`,
    formatLots(r.foreign),
    formatLots(r.trust),
    formatLots(r.total),
  ]
}

const [industryMap, startRows, endRows, t86End, t86Prev] = await Promise.all([
  fetchIndustryMap(),
  fetchCloseRows(DATE_START),
  fetchCloseRows(DATE_END),
  fetchT86(DATE_END),
  fetchT86('20260708'),
])

const rows = buildStockRows(startRows, endRows, industryMap, t86End, t86Prev)

const sections = []
sections.push(`# EP36 上市族群深度補資料\n`)
sections.push(`> 期間：2026-07-03 → 2026-07-09。價格來源：TWSE MI_INDEX。法人來源：TWSE T86 2026-07-09，2 日欄另含 2026-07-07。\n`)

for (const [code, title] of [
  ['22', '生技醫療代表股'],
  ['17', '金融代表股'],
  ['18', '貿易百貨代表股'],
]) {
  const top = topByIndustry(rows, code, 8)
  sections.push(`\n## ${title}\n`)
  sections.push(mdTable(['股票', '7/3→7/9', '收盤', '市值(億)', '外資7/9(張)', '投信7/9(張)', '三大7/9(張)'], top.map(stockLine)))
}

sections.push(`\n## 電子零組件落後拆解\n`)
sections.push(mdTable(['股票', '7/3→7/9', '收盤', '市值(億)', '外資7/9(張)', '投信7/9(張)', '三大7/9(張)'], weakestByIndustry(rows, '28', 12).map(stockLine)))

sections.push(`\n## 電子零組件自選分層\n`)
for (const [bucket, codes] of Object.entries(ELECTRONIC_BUCKETS)) {
  const bucketRows = codes.map((code) => rows.find((r) => r.code === code)).filter(Boolean)
  sections.push(`\n### ${bucket}\n`)
  sections.push(mdTable(['股票', '7/3→7/9', '收盤', '市值(億)', '外資7/9(張)', '投信7/9(張)', '三大7/9(張)'], bucketRows.map(stockLine)))
}

sections.push(`\n## 塑膠四寶急彈拆解\n`)
sections.push(mdTable(['股票', '7/3→7/9', '收盤', '市值(億)', '外資7/9(張)', '投信7/9(張)', '三大7/9(張)'], PLASTIC_FOUR.map((code) => rows.find((r) => r.code === code)).filter(Boolean).map(stockLine)))

sections.push(`\n## 7/9 外資賣超前 15（上市普通股）\n`)
sections.push(mdTable(['股票', '7/3→7/9', '收盤', '市值(億)', '外資7/9(張)', '投信7/9(張)', '三大7/9(張)'], rows.filter((r) => /^[0-9]{4}$/.test(r.code)).sort((a,b)=>(a.foreign ?? 0)-(b.foreign ?? 0)).slice(0,15).map(stockLine)))

sections.push(`\n## 7/9 投信買超前 15（上市普通股）\n`)
sections.push(mdTable(['股票', '7/3→7/9', '收盤', '市值(億)', '外資7/9(張)', '投信7/9(張)', '三大7/9(張)'], rows.filter((r) => /^[0-9]{4}$/.test(r.code)).sort((a,b)=>(b.trust ?? 0)-(a.trust ?? 0)).slice(0,15).map(stockLine)))

sections.push(`\n## 7/8+7/9 投信買超前 15（上市普通股）\n`)
sections.push(mdTable(
  ['股票', '7/3→7/9', '投信2日(張)', '外資2日(張)', '三大2日(張)', '收盤'],
  rows
    .filter((r) => /^[0-9]{4}$/.test(r.code))
    .sort((a, b) => b.trust2d - a.trust2d)
    .slice(0, 15)
    .map((r) => [`${r.code} ${r.name}`, formatPct(r.ret), formatLots(r.trust2d), formatLots(r.foreign2d), formatLots(r.total2d), `${r.close}`])
))

const outPath = resolve('docs/self-media/podcast/ep36/sector-depth-listed-2026-07-09.md')
writeFileSync(outPath, `${sections.join('\n')}\n`)
console.log(outPath)
