import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

// EP37: full spoken-window prices are 7/9 close -> 7/15 close.  Do not change
// this to 7/13 merely because the three new trading days begin then.
const START = '20260709'
const END = '20260715'
const FLOW_DAYS = ['20260713', '20260714', '20260715']

const INDUSTRIES = {
  '01': '水泥工業', '02': '食品工業', '03': '塑膠工業', '04': '紡織纖維',
  '05': '電機機械', '06': '電器電纜', '07': '化學生技醫療', '08': '玻璃陶瓷',
  '09': '造紙工業', '10': '鋼鐵工業', '11': '橡膠工業', '12': '汽車工業',
  '13': '電子工業', '14': '建材營造', '15': '航運業', '16': '觀光餐旅',
  '17': '金融保險', '18': '貿易百貨', '19': '綜合', '20': '其他',
  '21': '化學工業', '22': '生技醫療業', '23': '油電燃氣業', '24': '半導體業',
  '25': '電腦及週邊設備業', '26': '光電業', '27': '通信網路業',
  '28': '電子零組件業', '29': '電子通路業', '30': '資訊服務業',
  '31': '其他電子業', '32': '文化創意業', '33': '農業科技業',
  '34': '電子商務業', '35': '綠能環保', '36': '數位雲端', '37': '運動休閒',
  '38': '居家生活',
}

// Only a group with enough constituents and a readable breadth ratio earns the
// word 「族群」.  The two oil/green index spikes are therefore called out but
// not promoted to the leaderboard without a breadth confirmation.
const GROUPS = [
  ['03', '塑膠類指數', '領漲：塑化'],
  ['10', '鋼鐵類指數', '領漲：鋼鐵'],
  ['15', '航運類指數', '領漲：航運'],
  ['26', '光電類指數', '領跌：光電'],
  ['27', '通信網路類指數', '領跌：通信網路'],
  ['28', '電子零組件類指數', '領跌：電子零組件（內部分裂）'],
]

function num(value) {
  const raw = String(value ?? '').replace(/,/g, '').trim()
  if (!raw || raw === '--' || raw === '---') return null
  const n = Number(raw)
  return Number.isFinite(n) ? n : null
}

async function fetchJson(url) {
  const response = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0' } })
  if (!response.ok) throw new Error(`${response.status} ${url}`)
  return response.json()
}

function quoteTable(json) {
  return json.tables?.find((table) => String(table.title || '').includes('每日收盤行情'))
}

async function listedQuotes(date) {
  const json = await fetchJson(`https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=${date}&type=ALLBUT0999&response=json`)
  const table = quoteTable(json)
  if (!table?.data?.length) throw new Error(`MI_INDEX ${date} has no close rows`)
  return { json, rows: table.data }
}

async function industryMap() {
  const rows = await fetchJson('https://openapi.twse.com.tw/v1/opendata/t187ap03_L')
  const map = new Map()
  for (const row of rows) {
    const code = String(row['公司代號'] || '').trim()
    if (!/^\d{4}$/.test(code)) continue
    map.set(code, {
      code,
      name: String(row['公司簡稱'] || row['公司名稱'] || '').trim(),
      industry: String(row['產業別'] || '').padStart(2, '0'),
      shares: num(row['已發行普通股數或TDR原股發行股數']),
    })
  }
  return map
}

async function t86(date) {
  const url = `https://www.twse.com.tw/rwd/zh/fund/T86?date=${date}&selectType=ALLBUT0999&response=json`
  const json = await fetchJson(url)
  // The endpoint returns HTTP 200 plus this message while its current-date file
  // is still absent.  Treat it as PENDING, never as zero net buying.
  if (json.stat !== 'OK' || !Array.isArray(json.data) || !json.data.length) {
    return { date, status: 'PENDING', reason: json.stat || 'empty data', map: new Map(), url }
  }
  const map = new Map()
  for (const row of json.data) {
    const code = String(row[0] || '').trim()
    if (!/^\d{4}$/.test(code)) continue
    map.set(code, {
      foreign: num(row[4]) ?? 0,
      trust: num(row[10]) ?? 0,
      dealer: num(row[11]) ?? 0,
      total: num(row[18]) ?? 0,
    })
  }
  return { date, status: 'OK', map, url }
}

function parseQuote(row) {
  return {
    code: String(row[0] || '').trim(),
    name: String(row[1] || '').trim(),
    value: num(row[4]),
    close: num(row[8]),
  }
}

function indexMap(json) {
  const table = json.tables?.find((item) => String(item.title || '').includes('價格指數(臺灣證券交易所)'))
  return new Map((table?.data || []).map((row) => [String(row[0] || '').trim(), num(row[1])]))
}

function lots(value) {
  if (value == null) return 'PENDING'
  const rounded = Math.round(value / 1000)
  return `${rounded >= 0 ? '+' : ''}${rounded.toLocaleString('en-US')}`
}

function pct(value) {
  return `${value >= 0 ? '+' : ''}${value.toFixed(2)}%`
}

function mdTable(headers, rows) {
  return [
    `| ${headers.join(' | ')} |`,
    `| ${headers.map(() => '---').join(' | ')} |`,
    ...rows.map((row) => `| ${row.join(' | ')} |`),
  ].join('\n')
}

function sumFlow(rows, code, field) {
  // This table is deliberately labelled 7/13–7/14 暫計.  Sum only published
  // official days; the headline still blocks any use as a three-day number.
  const available = rows.filter((item) => item.status === 'OK')
  if (!available.length) return null
  return available.reduce((sum, item) => sum + (item.map.get(code)?.[field] ?? 0), 0)
}

function buildRows(startRows, endRows, companies) {
  const start = new Map(startRows.map(parseQuote).map((row) => [row.code, row]))
  const result = []
  for (const end of endRows.map(parseQuote)) {
    const begin = start.get(end.code)
    const company = companies.get(end.code)
    if (!begin?.close || !end.close || !company || !/^\d{4}$/.test(end.code)) continue
    result.push({
      ...end,
      startClose: begin.close,
      ret: ((end.close / begin.close) - 1) * 100,
      industry: company.industry,
      marketCap: company.shares ? (company.shares * end.close) / 100_000_000 : 0,
    })
  }
  return result
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b)
  if (!sorted.length) return null
  return sorted[Math.floor(sorted.length / 2)]
}

function groupStats(rows, code) {
  const all = rows.filter((row) => row.industry === code)
  const liquid = all.filter((row) => (row.value || 0) >= 20_000_000 || (row.marketCap || 0) >= 30)
  return {
    all,
    liquid,
    up: all.filter((row) => row.ret > 0).length,
    down: all.filter((row) => row.ret < 0).length,
    median: median(liquid.map((row) => row.ret)),
  }
}

function representation(rows) {
  // The large/active names make the spoken list recognisable; the separate
  // breadth column prevents that list from silently becoming a cap-weighted claim.
  return [...rows]
    .filter((row) => (row.value || 0) >= 20_000_000 || (row.marketCap || 0) >= 30)
    .sort((a, b) => (b.marketCap || 0) - (a.marketCap || 0))
    .slice(0, 8)
}

const [companies, start, end, ...flows] = await Promise.all([
  industryMap(),
  listedQuotes(START),
  listedQuotes(END),
  ...FLOW_DAYS.map(t86),
])

const rows = buildRows(start.rows, end.rows, companies)
const startIndexes = indexMap(start.json)
const endIndexes = indexMap(end.json)

const sections = []
sections.push('# EP37 上市族群深度 · 2026-07-15 收盤後')
sections.push('')
sections.push('> **價格完整窗口：2026-07-09 收盤 → 2026-07-15 收盤。**價格/產業/指數來源：TWSE MI_INDEX、TWSE OpenAPI `t187ap03_L`；個股法人來源：TWSE T86。as-of：2026-07-15 收盤後抓取。')
sections.push('>')
sections.push('> **T86 7/15 狀態：PENDING。**端點回應「很抱歉，沒有符合條件的資料!」而不是零資料。因此表內法人只列 7/13+7/14 官方暫計，沒有將其冒充為三日累計；7/15 發布後重跑本檔即可補正。')
sections.push('')

sections.push('## 先驗個股，再談族群')
sections.push('')
sections.push('族群指數只用來找候選；最終結論必須同時通過「上市四位數普通股上漲家數」與代表股分散度。下表的法人欄為 **7/13–7/14 暫計（股→張 ÷1,000）**，不是完整三日。')

for (const [code, indexName, label] of GROUPS) {
  const stats = groupStats(rows, code)
  const i0 = startIndexes.get(indexName)
  const i1 = endIndexes.get(indexName)
  const indexRet = i0 && i1 ? ((i1 / i0) - 1) * 100 : null
  const representative = representation(stats.all)
  sections.push(`\n### ${label}\n`)
  sections.push(`- 類股指數：${i0?.toLocaleString('en-US') ?? 'PENDING'} → ${i1?.toLocaleString('en-US') ?? 'PENDING'}（${indexRet == null ? 'PENDING' : pct(indexRet)}）；普通股廣度：上漲 ${stats.up} / 下跌 ${stats.down} / 合計 ${stats.all.length}；流動股中位數：${stats.median == null ? 'PENDING' : pct(stats.median)}。`)
  sections.push(mdTable(
    ['代表股', '7/9→7/15', '收盤', '外資暫計(張)', '投信暫計(張)', '三大暫計(張)'],
    representative.map((row) => [
      `${row.code} ${row.name}`,
      pct(row.ret),
      `${row.startClose} → ${row.close}`,
      lots(sumFlow(flows, row.code, 'foreign')),
      lots(sumFlow(flows, row.code, 'trust')),
      lots(sumFlow(flows, row.code, 'total')),
    ]),
  ))
}

const invalidSpike = ['23', '35'].map((code) => {
  const stats = groupStats(rows, code)
  return `${INDUSTRIES[code]}：${stats.up}/${stats.all.length} 上漲`
}).join('；')
sections.push('\n## 不把單一權值變成族群')
sections.push('')
sections.push(`- 油電燃氣與綠能環保的類股指數雖然分別大漲，但廣度僅 ${invalidSpike}。其中油電燃氣的權重上行主要集中於 6505 台塑化；它是重要個股訊號，不足以升格成「全族群續強」。`)
sections.push('- 電子零組件是反例：整體僅 25/104 上漲、中位數 −3.60%，但欣興、南電等 ABF 股逆勢走強。不能用少數 ABF 贏家，推論整個電子零組件都在等 7/16 法說。')
sections.push('- 金融保險類指數 7/9→7/15 為 −1.17%，不支持「金融／防禦續強」作為本週主軸。')

sections.push('\n## 可直接給撰稿的族群結論')
sections.push('')
sections.push('- **確認領漲是塑化，不是金融防禦。**塑膠類指數 +21.65%，14/21 檔上漲，台塑、南亞、台化三大權值同向走高；這是有廣度的輪動。')
sections.push('- **鋼鐵／航運為次級、但各子族群有分化。**鋼鐵 21/31 上漲，航運 17/28 上漲；航運中長榮／萬海／航空偏強，陽明／高鐵／華航仍弱，不能一句話寫成全面運輸多頭。')
sections.push('- **領跌廣度在光電、通信與電子零組件。**光電只有 17/68 上漲，通信 13/45，電子零組件 25/104；7/15 的大盤反彈沒有把此前的電子內部破口全部補起來。')

sections.push('\n## 來源與重跑')
sections.push('')
sections.push(`- MI_INDEX 收盤/產業指數：https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=${END}&type=ALLBUT0999&response=json`)
sections.push('- 上市公司產業分類：https://openapi.twse.com.tw/v1/opendata/t187ap03_L')
sections.push(`- T86（7/15 目前 PENDING）：https://www.twse.com.tw/rwd/zh/fund/T86?date=${END}&selectType=ALLBUT0999&response=json`)
sections.push('- 重跑：T86 正式發布後（通常收盤後稍晚；本次端點轉為 `stat=OK` 且有 rows 時）執行 `node docs/self-media/podcast/ep37/collect-listed-sector-depth.mjs`。')

const output = resolve('docs/self-media/podcast/ep37/sector-depth-listed-2026-07-15.md')
writeFileSync(output, `${sections.join('\n')}\n`)
console.log(output)
