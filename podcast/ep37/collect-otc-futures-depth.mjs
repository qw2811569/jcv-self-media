import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const START = '2026/07/09'
const END = '2026/07/15'
const FLOW_DATES = ['2026/07/13', '2026/07/14', '2026/07/15']
const INDEX_START = '115/07/09'
const INDEX_END = '115/07/15'

const INDUSTRIES = {
  '02': '食品', '03': '塑膠', '04': '紡織', '05': '電機', '06': '電器電纜',
  '08': '玻璃', '09': '造紙', '10': '鋼鐵', '11': '橡膠', '12': '汽車',
  '14': '建材營造', '15': '航運', '16': '觀光餐旅', '17': '金融保險',
  '18': '貿易百貨', '20': '其他', '21': '化學', '22': '生技醫療',
  '23': '油電燃氣', '24': '半導體', '25': '電腦週邊', '26': '光電',
  '27': '通信網路', '28': '電子零組件', '29': '電子通路',
  '30': '資訊服務', '31': '其他電子', '32': '文化創意', '33': '農業科技',
  '34': '電子商務', '35': '綠能環保', '36': '數位雲端',
  '37': '運動休閒', '38': '居家生活',
}

function num(value) {
  const raw = String(value ?? '').replace(/,/g, '').replace(/\u00a0/g, '').trim()
  if (!raw || raw === '--' || raw === '---') return null
  const parsed = Number(raw)
  return Number.isFinite(parsed) ? parsed : null
}

function cleanHtml(value) {
  return String(value || '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

async function fetchJson(url) {
  const response = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0' } })
  if (!response.ok) throw new Error(`${response.status} ${url}`)
  return response.json()
}

async function fetchText(url) {
  const response = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0' } })
  if (!response.ok) throw new Error(`${response.status} ${url}`)
  return response.text()
}

async function dailyQuotes(date) {
  const url = `https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes?date=${encodeURIComponent(date)}&response=json`
  const json = await fetchJson(url)
  const table = json.tables?.find((item) => String(item.title || '').includes('上櫃股票行情'))
  const rows = (table?.data || []).filter((row) => /^\d{4}$/.test(String(row[0] || '').trim()))
  return { url, date: json.date, rows }
}

async function dailyInstitutions(date) {
  const url = `https://www.tpex.org.tw/www/zh-tw/insti/dailyTrade?date=${encodeURIComponent(date)}&type=Daily&response=json`
  const json = await fetchJson(url)
  const table = json.tables?.find((item) => String(item.title || '').includes('三大法人買賣明細'))
  const map = new Map()
  for (const row of table?.data || []) {
    const code = String(row[0] || '').trim()
    if (!/^\d{4}$/.test(code)) continue
    map.set(code, {
      foreign: num(row[10]) ?? 0,
      trust: num(row[13]) ?? 0,
      dealer: num(row[22]) ?? 0,
      total: num(row[23]) ?? 0,
    })
  }
  return { url, date: json.date, map }
}

async function companyMap() {
  const url = 'https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap03_O'
  const rows = await fetchJson(url)
  const map = new Map()
  for (const row of rows) {
    const code = String(row.SecuritiesCompanyCode || '').trim()
    if (!/^\d{4}$/.test(code)) continue
    map.set(code, {
      industryCode: String(row.SecuritiesIndustryCode || '').trim(),
      shares: num(row.IssueShares),
    })
  }
  return { url, map }
}

async function tradingIndex() {
  const url = `https://www.tpex.org.tw/www/zh-tw/afterTrading/tradingIndex?date=${encodeURIComponent(END)}&response=json`
  const json = await fetchJson(url)
  const table = json.tables?.find((item) => String(item.title || '').includes('日成交量值指數'))
  const map = new Map((table?.data || []).map((row) => [String(row[0]), num(row[4])]))
  return { url, start: map.get(INDEX_START), end: map.get(INDEX_END) }
}

async function txfForeign(date) {
  const url = `https://www.taifex.com.tw/cht/3/futContractsDate?queryDate=${encodeURIComponent(date)}&commodityId=TXF`
  const html = await fetchText(url)
  const tables = [...html.matchAll(/<table[\s\S]*?<\/table>/gi)].map((match) => match[0])
  for (const table of tables) {
    for (const row of [...table.matchAll(/<tr[\s\S]*?<\/tr>/gi)].map((match) => match[0])) {
      const cells = [...row.matchAll(/<t[dh][^>]*>[\s\S]*?<\/t[dh]>/gi)].map((match) => cleanHtml(match[0]))
      const foreignIndex = cells.findIndex((cell) => cell === '外資')
      if (foreignIndex < 0) continue
      const values = cells.slice(foreignIndex + 1).map(num).filter((value) => value != null)
      if (values.length < 12) continue
      return { date, url, oiLong: values[6], oiShort: values[8], oiNet: values[10] }
    }
  }
  return { date, url, oiLong: null, oiShort: null, oiNet: null }
}

function parseQuote(row) {
  return {
    code: String(row[0] || '').trim(),
    name: String(row[1] || '').trim(),
    close: num(row[2]),
    value: num(row[9]),
    shares: num(row[15]),
  }
}

function sumFlow(flowDays, code, field) {
  return flowDays.reduce((sum, day) => sum + (day.map.get(code)?.[field] ?? 0), 0)
}

function buildRows(startQuotes, endQuotes, companies, flowDays) {
  const start = new Map(startQuotes.map(parseQuote).filter((row) => row.close).map((row) => [row.code, row]))
  const rows = []
  for (const end of endQuotes.map(parseQuote).filter((row) => row.close)) {
    const beginning = start.get(end.code)
    const company = companies.get(end.code)
    if (!beginning || !company) continue
    const shares = company.shares || end.shares
    rows.push({
      ...end,
      startClose: beginning.close,
      ret: ((end.close / beginning.close) - 1) * 100,
      industryCode: company.industryCode,
      industry: INDUSTRIES[company.industryCode] || company.industryCode || '其他',
      marketCap: shares ? (shares * end.close) / 100_000_000 : null,
      foreign3d: sumFlow(flowDays, end.code, 'foreign'),
      trust3d: sumFlow(flowDays, end.code, 'trust'),
      dealer3d: sumFlow(flowDays, end.code, 'dealer'),
      total3d: sumFlow(flowDays, end.code, 'total'),
    })
  }
  return rows
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

function sectorRows(rows) {
  const groups = new Map()
  for (const row of rows) {
    if (!groups.has(row.industry)) groups.set(row.industry, [])
    groups.get(row.industry).push(row)
  }
  return [...groups.entries()]
    .filter(([, stocks]) => stocks.length >= 8)
    .map(([industry, stocks]) => ({
      industry,
      count: stocks.length,
      median: median(stocks.map((stock) => stock.ret)),
      up: stocks.filter((stock) => stock.ret > 0).length,
      down: stocks.filter((stock) => stock.ret < 0).length,
      flat: stocks.filter((stock) => stock.ret === 0).length,
    }))
    .sort((a, b) => b.median - a.median)
}

function pct(value) {
  if (value == null || !Number.isFinite(value)) return 'PENDING'
  return `${value >= 0 ? '+' : ''}${value.toFixed(2)}%`
}

function lots(value) {
  return value == null ? 'PENDING' : Math.round(value / 1000).toLocaleString('en-US')
}

function contracts(value) {
  return value == null ? 'PENDING' : Math.round(value).toLocaleString('en-US')
}

function mdTable(headers, rows) {
  return [
    `| ${headers.join(' | ')} |`,
    `| ${headers.map(() => '---').join(' | ')} |`,
    ...rows.map((row) => `| ${row.join(' | ')} |`),
  ].join('\n')
}

function stockLine(row) {
  return [
    `${row.code} ${row.name}`,
    row.industry,
    pct(row.ret),
    `${row.startClose} → ${row.close}`,
    row.marketCap ? row.marketCap.toFixed(0) : '',
    lots(row.foreign3d),
    lots(row.trust3d),
    lots(row.total3d),
  ]
}

const [companies, startQuotes, endQuotes, flowDays, index, futureStart, futureEnd] = await Promise.all([
  companyMap(),
  dailyQuotes(START),
  dailyQuotes(END),
  Promise.all(FLOW_DATES.map(dailyInstitutions)),
  tradingIndex(),
  txfForeign(START),
  txfForeign(END),
])

if (!startQuotes.rows.length || !endQuotes.rows.length || flowDays.some((day) => !day.map.size)) {
  throw new Error('上櫃官方資料不完整，不用舊檔補數')
}

const rows = buildRows(startQuotes.rows, endQuotes.rows, companies.map, flowDays)
const liquidRows = rows.filter((row) => (row.value || 0) >= 30_000_000 || (row.marketCap || 0) >= 80)
const strongest = [...liquidRows].sort((a, b) => b.ret - a.ret).slice(0, 12)
const weakest = [...liquidRows].sort((a, b) => a.ret - b.ret).slice(0, 15)
const sectors = sectorRows(rows)
const cardCodes = ['5483', '3624', '5425']
const cardRows = cardCodes.map((code) => rows.find((row) => row.code === code)).filter(Boolean)

const sections = []
sections.push('# EP37 上櫃族群與外資台指期 · 2026-07-15 收盤後')
sections.push('')
sections.push(`> 完整窗口：${START} 收盤 → ${END} 收盤。價格與法人一律來自 TPEx 官方檔。`)
sections.push('')
sections.push('## 官方檔有效性')
sections.push('')
sections.push(`- dailyQuotes：7/9 四碼普通股 ${startQuotes.rows.length} 檔；7/15 四碼普通股 ${endQuotes.rows.length} 檔。原始 10,000 多筆包含 ETF、權證等，不得因總筆數大就誤判為無效。`)
sections.push(`- dailyTrade：${FLOW_DATES.join('、')} 均有四碼普通股法人明細。`)
sections.push(`- 可比價普通股 ${rows.length} 檔；流動性過濾後 ${liquidRows.length} 檔。`)
sections.push('')
sections.push('## 櫃買指數')
sections.push('')
sections.push(`- ${index.start?.toFixed(2) ?? 'PENDING'} → ${index.end?.toFixed(2) ?? 'PENDING'}，週漲跌 ${index.start && index.end ? pct(((index.end / index.start) - 1) * 100) : 'PENDING'}。`)
sections.push('')
sections.push('## 圖卡納入的上櫃代表股')
sections.push('')
sections.push(mdTable(['股票', '產業', '7/9→7/15 raw 收盤', '收盤', '市值(億)', '外資3日(張)', '投信3日(張)', '三大3日(張)'], cardRows.map(stockLine)))
sections.push('')
sections.push('- 中美晶是個股逆勢代表，不等於上櫃半導體整群轉強。')
sections.push('- 光頡、台半代表上櫃電子的弱邊，與櫃買指數同期下跌相互驗證。')
sections.push('')
sections.push('## 上櫃漲幅代表（流動性過濾後）')
sections.push('')
sections.push('> 下表是 raw 收盤價變化；碰到除權息的個股須另做還原，不直接當總報酬。')
sections.push('')
sections.push(mdTable(['股票', '產業', 'raw 週價變', '收盤', '市值(億)', '外資3日(張)', '投信3日(張)', '三大3日(張)'], strongest.map(stockLine)))
sections.push('')
sections.push('## 上櫃跌幅代表（流動性過濾後）')
sections.push('')
sections.push(mdTable(['股票', '產業', 'raw 週價變', '收盤', '市值(億)', '外資3日(張)', '投信3日(張)', '三大3日(張)'], weakest.map(stockLine)))
sections.push('')
sections.push('## 上櫃產業廣度（全普通股中位數）')
sections.push('')
sections.push(mdTable(['產業', '中位數週價變', '上漲', '下跌', '持平', '檔數'], sectors.map((sector) => [sector.industry, pct(sector.median), sector.up, sector.down, sector.flat, sector.count])))
sections.push('')
sections.push('## 外資臺股期貨未平倉（TXF）')
sections.push('')
sections.push(mdTable(['日期', '未平倉多方', '未平倉空方', '淨部位'], [
  [START, contracts(futureStart.oiLong), contracts(futureStart.oiShort), contracts(futureStart.oiNet)],
  [END, contracts(futureEnd.oiLong), contracts(futureEnd.oiShort), contracts(futureEnd.oiNet)],
]))
sections.push('')
sections.push('## 來源')
sections.push('')
sections.push(`- TPEx dailyQuotes：${endQuotes.url}`)
sections.push(`- TPEx dailyTrade：${flowDays.at(-1).url}`)
sections.push(`- TPEx company map：${companies.url}`)
sections.push(`- TPEx tradingIndex：${index.url}`)
sections.push(`- TAIFEX TXF：${futureEnd.url}`)

const output = resolve('docs/self-media/podcast/ep37/sector-depth-otc-futures-2026-07-15.md')
writeFileSync(output, `${sections.join('\n')}\n`)
console.log(output)
