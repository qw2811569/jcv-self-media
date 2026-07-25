import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const DATE_START = '2026/07/03'
const DATE_END = '2026/07/08'
const FUTURE_DATES = ['2026/07/01', '2026/07/02', '2026/07/03', '2026/07/06', '2026/07/07', '2026/07/08']

function num(value) {
  const raw = String(value ?? '').replace(/,/g, '').replace(/\u00a0/g, '').trim()
  if (!raw || raw === '--' || raw === '---') return null
  const n = Number(raw)
  return Number.isFinite(n) ? n : null
}

async function fetchJson(url) {
  const res = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0' } })
  if (!res.ok) throw new Error(`${res.status} ${url}`)
  return res.json()
}

async function fetchText(url) {
  const res = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0' } })
  if (!res.ok) throw new Error(`${res.status} ${url}`)
  return res.text()
}

async function fetchOtcQuotes(date) {
  const url = `https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes?date=${encodeURIComponent(date)}&response=json`
  const json = await fetchJson(url)
  const table = json.tables?.find((t) => String(t.title || '').includes('上櫃股票行情'))
  return table?.data || []
}

async function fetchOtcInstitutions(date) {
  const url = `https://www.tpex.org.tw/www/zh-tw/insti/dailyTrade?date=${encodeURIComponent(date)}&type=Daily&response=json`
  const json = await fetchJson(url)
  const table = json.tables?.find((t) => String(t.title || '').includes('三大法人買賣明細'))
  const map = new Map()
  for (const row of table?.data || []) {
    const code = String(row[0] || '').trim()
    if (!/^[0-9]{4}$/.test(code)) continue
    map.set(code, {
      code,
      name: String(row[1] || '').trim(),
      foreign: num(row[10]) ?? 0,
      trust: num(row[13]) ?? 0,
      dealer: num(row[22]) ?? 0,
      total: num(row[23]) ?? 0,
    })
  }
  return map
}

async function fetchOtcCompanyMap() {
  const rows = await fetchJson('https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap03_O')
  const map = new Map()
  for (const r of rows) {
    const code = String(r.SecuritiesCompanyCode || '').trim()
    if (!/^[0-9]{4}$/.test(code)) continue
    map.set(code, {
      code,
      name: String(r.CompanyAbbreviation || r.CompanyName || '').trim(),
      industryCode: String(r.SecuritiesIndustryCode || '').trim(),
      shares: num(r.IssueShares),
    })
  }
  return map
}

function parseOtcQuote(row) {
  return {
    code: String(row[0] || '').trim(),
    name: String(row[1] || '').trim(),
    close: num(row[2]),
    open: num(row[4]),
    high: num(row[5]),
    low: num(row[6]),
    volume: num(row[8]),
    value: num(row[9]),
    shares: num(row[15]),
  }
}

function buildOtcRows(startRows, endRows, companyMap, tpexT86End, tpexT86Prev) {
  const start = new Map(startRows.map(parseOtcQuote).filter((r) => r.close).map((r) => [r.code, r]))
  const end = new Map(endRows.map(parseOtcQuote).filter((r) => r.close).map((r) => [r.code, r]))
  const rows = []
  for (const [code, e] of end) {
    if (!/^[0-9]{4}$/.test(code)) continue
    const info = companyMap.get(code)
    if (!info) continue
    const s = start.get(code)
    if (!s) continue
    const ret = ((e.close / s.close) - 1) * 100
    const t = tpexT86End.get(code)
    const p = tpexT86Prev.get(code)
    const shares = info.shares || e.shares
    rows.push({
      ...e,
      startClose: s.close,
      ret,
      industryCode: info.industryCode,
      marketCap: shares && e.close ? (shares * e.close) / 100_000_000 : null,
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

function cleanHtml(value) {
  return String(value || '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\\s+/g, ' ')
    .trim()
}

async function fetchTxfForeign(date) {
  const url = `https://www.taifex.com.tw/cht/3/futContractsDate?queryDate=${encodeURIComponent(date)}&commodityId=TXF`
  const html = await fetchText(url)
  const table = html.match(/<table[\s\S]*?<\/table>/i)?.[0]
  if (!table) throw new Error(`No futures table for ${date}`)
  const rows = [...table.matchAll(/<tr[\s\S]*?<\/tr>/gi)].map((m) => m[0])
  for (const row of rows) {
    const cells = [...row.matchAll(/<t[dh][^>]*>[\s\S]*?<\/t[dh]>/gi)].map((m) => cleanHtml(m[0]))
    const foreignIdx = cells.findIndex((c) => c === '外資')
    if (foreignIdx < 0) continue
    const values = cells.slice(foreignIdx + 1).map(num).filter((v) => v != null)
    if (values.length < 12) continue
    return {
      date,
      tradeLong: values[0],
      tradeShort: values[2],
      tradeNet: values[4],
      oiLong: values[6],
      oiShort: values[8],
      oiNet: values[10],
    }
  }
  throw new Error(`No foreign futures row for ${date}`)
}

function formatPct(value) {
  if (value == null || !Number.isFinite(value)) return ''
  return `${value >= 0 ? '+' : ''}${value.toFixed(2)}%`
}

function formatLots(value) {
  if (value == null || !Number.isFinite(value)) return ''
  return Math.round(value / 1000).toLocaleString('en-US')
}

function formatContracts(value) {
  if (value == null || !Number.isFinite(value)) return ''
  return Math.round(value).toLocaleString('en-US')
}

function mdTable(headers, rows) {
  return [
    `| ${headers.join(' |')} |`,
    `| ${headers.map(() => '---').join(' |')} |`,
    ...rows.map((row) => `| ${row.join(' | ')} |`),
  ].join('\n')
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

const [companyMap, startQuotes, endQuotes, t86End, t86Prev, futuresRows] = await Promise.all([
  fetchOtcCompanyMap(),
  fetchOtcQuotes(DATE_START),
  fetchOtcQuotes(DATE_END),
  fetchOtcInstitutions(DATE_END),
  fetchOtcInstitutions('2026/07/07'),
  Promise.all(FUTURE_DATES.map((date) => fetchTxfForeign(date).catch((error) => ({ date, error: error.message })))),
])

const otcRows = buildOtcRows(startQuotes, endQuotes, companyMap, t86End, t86Prev)
const liquidOtc = otcRows.filter((r) => (r.value || 0) >= 30_000_000 || (r.marketCap || 0) >= 80)
const weakest = [...liquidOtc].sort((a, b) => a.ret - b.ret).slice(0, 18)
const strongest = [...liquidOtc].sort((a, b) => b.ret - a.ret).slice(0, 12)
const foreignSell = [...liquidOtc].sort((a, b) => (a.foreign ?? 0) - (b.foreign ?? 0)).slice(0, 15)
const trustBuy2d = [...liquidOtc].sort((a, b) => b.trust2d - a.trust2d).slice(0, 15)

const futuresOk = futuresRows.filter((r) => !r.error)
const futuresTable = futuresOk.map((r) => {
  const previous = futuresOk[futuresOk.indexOf(r) - 1]
  const change = previous ? r.oiNet - previous.oiNet : null
  return [
    r.date,
    formatContracts(r.tradeLong),
    formatContracts(r.tradeShort),
    formatContracts(r.tradeNet),
    formatContracts(r.oiLong),
    formatContracts(r.oiShort),
    formatContracts(r.oiNet),
    change == null ? '' : formatContracts(change),
  ]
})

const sections = []
sections.push('# EP35 上櫃與期貨深度補資料\n')
sections.push(`> 上櫃價格來源：TPEx dailyQuotes，期間 ${DATE_START} → ${DATE_END}。法人來源：TPEx dailyTrade 2026/07/08，2 日欄另含 2026/07/07。期貨來源：TAIFEX 三大法人依日期，商品：臺股期貨 TXF。\n`)

sections.push('\n## 上櫃跌幅代表股（流動性過濾後）\n')
sections.push(mdTable(['股票', '7/3→7/8', '收盤', '市值(億)', '外資7/8(張)', '投信7/8(張)', '三大7/8(張)'], weakest.map(stockLine)))

sections.push('\n## 上櫃漲幅代表股（流動性過濾後）\n')
sections.push(mdTable(['股票', '7/3→7/8', '收盤', '市值(億)', '外資7/8(張)', '投信7/8(張)', '三大7/8(張)'], strongest.map(stockLine)))

sections.push('\n## 7/8 上櫃外資賣超前 15（流動性過濾後）\n')
sections.push(mdTable(['股票', '7/3→7/8', '收盤', '市值(億)', '外資7/8(張)', '投信7/8(張)', '三大7/8(張)'], foreignSell.map(stockLine)))

sections.push('\n## 7/7+7/8 上櫃投信買超前 15（流動性過濾後）\n')
sections.push(mdTable(
  ['股票', '7/3→7/8', '投信2日(張)', '外資2日(張)', '三大2日(張)', '收盤'],
  trustBuy2d.map((r) => [`${r.code} ${r.name}`, formatPct(r.ret), formatLots(r.trust2d), formatLots(r.foreign2d), formatLots(r.total2d), `${r.close}`])
))

sections.push('\n## 外資臺股期貨淨部位\n')
sections.push(mdTable(
  ['日期', '交易多方(口)', '交易空方(口)', '交易淨額(口)', '未平倉多方(口)', '未平倉空方(口)', '未平倉淨額(口)', '淨額日變動(口)'],
  futuresTable
))

const failedFutures = futuresRows.filter((r) => r.error)
if (failedFutures.length) {
  sections.push('\n## 期貨抓取失敗日期\n')
  sections.push(mdTable(['日期', '錯誤'], failedFutures.map((r) => [r.date, r.error])))
}

const outPath = resolve('docs/self-media/podcast/ep35/sector-depth-otc-futures-2026-07-08.md')
writeFileSync(outPath, `${sections.join('\n')}\n`)
console.log(outPath)
