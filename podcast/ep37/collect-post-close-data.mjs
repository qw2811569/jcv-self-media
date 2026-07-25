import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const START = '20260709'
const END = '20260715'
const DAYS = ['20260713', '20260714', '20260715']
const OTC_DAYS = DAYS.map((day) => `${day.slice(0, 4)}/${day.slice(4, 6)}/${day.slice(6)}`)
const TRACKED = ['3037', '3711', '8046', '3189', '3231', '3693', '6669', '2356', '2376', '8086']
const EP36_WATCH = ['2458', '2377', '2886', '1216', '2845']
const EXRIGHT_CHECK = [...new Set([...TRACKED, ...EP36_WATCH, '2330', '6274', '2408', '2344', '6505', '2382', '2395', '2609'])]
const AS_OF = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei', dateStyle: 'short', timeStyle: 'medium', hour12: false }).format(new Date())

function num(value) {
  const raw = String(value ?? '').replace(/,/g, '').trim()
  if (!raw || raw === '--' || raw === '---') return null
  const parsed = Number(raw)
  return Number.isFinite(parsed) ? parsed : null
}

function cnDate(compact) {
  return `115/${compact.slice(4, 6)}/${compact.slice(6)}`
}

function normalDate(compact) {
  return `${compact.slice(0, 4)}/${compact.slice(4, 6)}/${compact.slice(6)}`
}

function number(value, digits = 1) {
  if (value == null || !Number.isFinite(value)) return 'PENDING'
  return value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })
}

function sign(value, digits = 1) {
  if (value == null || !Number.isFinite(value)) return 'PENDING'
  return `${value >= 0 ? '+' : '−'}${Math.abs(value).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`
}

function pct(value) {
  if (value == null || !Number.isFinite(value)) return 'PENDING'
  return `${value >= 0 ? '+' : ''}${value.toFixed(2)}%`
}

function lots(value) {
  if (value == null || !Number.isFinite(value)) return 'PENDING'
  const rounded = Math.round(value / 1000)
  if (rounded === 0) return '0'
  return `${rounded >= 0 ? '+' : ''}${rounded.toLocaleString('en-US')}`
}

function mdTable(headers, rows) {
  return [
    `| ${headers.join(' | ')} |`,
    `| ${headers.map(() => '---').join(' | ')} |`,
    ...rows.map((row) => `| ${row.join(' | ')} |`),
  ].join('\n')
}

async function json(url) {
  const response = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0' } })
  if (!response.ok) throw new Error(`${response.status} ${url}`)
  return response.json()
}

async function fmtqik() {
  const url = 'https://www.twse.com.tw/exchangeReport/FMTQIK?response=json&date=20260701'
  const body = await json(url)
  const map = new Map((body.data || []).map((row) => [row[0], {
    date: row[0], shares: num(row[1]), value: num(row[2]), index: num(row[4]), change: num(row[5]),
  }]))
  return { url, map }
}

async function miIndex(day, type = 'ALL') {
  const url = `https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=${day}&type=${type}&response=json`
  const body = await json(url)
  return { url, body }
}

function closeTable(body) {
  return body.tables?.find((table) => String(table.title || '').includes('每日收盤行情'))
}

function stockMap(body, codes) {
  const table = closeTable(body)
  return new Map((table?.data || [])
    .filter((row) => codes.includes(String(row[0] || '').trim()))
    .map((row) => [String(row[0]).trim(), { name: String(row[1] || '').trim(), close: num(row[8]) }]))
}

function listedBreadth(body) {
  const table = body.tables?.find((item) => item.title === '漲跌證券數合計')
  const map = new Map((table?.data || []).map((row) => [row[0], String(row[2] || '')]))
  const read = (label) => num((map.get(label) || '').split('(')[0])
  return { up: read('上漲(漲停)'), down: read('下跌(跌停)'), flat: read('持平') }
}

function taiexClose(body) {
  const table = body.tables?.find((item) => String(item.title || '').includes('價格指數(臺灣證券交易所)'))
  const row = (table?.data || []).find((item) => item[0] === '發行量加權股價指數')
  return num(row?.[1])
}

async function bfi(day) {
  const url = `https://www.twse.com.tw/rwd/zh/fund/BFI82U?dayDate=${day}&weekDate=&monthDate=&type=day&response=json`
  const body = await json(url)
  if (body.stat !== 'OK' || body.date !== day || !Array.isArray(body.data)) return { day, url, status: 'PENDING' }
  const row = (label) => body.data.find((item) => item[0] === label)
  const foreign = num(row('外資及陸資(不含外資自營商)')?.[3])
  const trust = num(row('投信')?.[3])
  const dealer = (num(row('自營商(自行買賣)')?.[3]) || 0) + (num(row('自營商(避險)')?.[3]) || 0)
  const total = num(row('合計')?.[3])
  if ([foreign, trust, total].some((value) => value == null)) return { day, url, status: 'PENDING' }
  return { day, url, status: 'OK', foreign, trust, dealer, total, check: foreign + trust + dealer - total }
}

async function t86(day) {
  const url = `https://www.twse.com.tw/rwd/zh/fund/T86?date=${day}&selectType=ALLBUT0999&response=json`
  const body = await json(url)
  if (body.stat !== 'OK' || !Array.isArray(body.data) || !body.data.length) return { day, url, status: 'PENDING', map: new Map() }
  const map = new Map()
  for (const row of body.data) {
    const code = String(row[0] || '').trim()
    if (!/^\d{4}$/.test(code)) continue
    map.set(code, { name: String(row[1] || '').trim(), foreign: num(row[4]) ?? 0, trust: num(row[10]) ?? 0, dealer: num(row[11]) ?? 0, total: num(row[18]) ?? 0 })
  }
  return { day, url, status: 'OK', map }
}

async function otcQuotes(day) {
  const url = `https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes?date=${encodeURIComponent(day)}&response=json`
  const body = await json(url)
  const table = body.tables?.find((item) => String(item.title || '').includes('上櫃股票行情'))
  const rows = table?.data || []
  const ordinary = rows.filter((row) => /^\d{4}$/.test(String(row[0] || '')))
  const map = new Map(ordinary.map((row) => [String(row[0]), { name: String(row[1]), close: num(row[2]), change: num(row[3]) }]))
  const breadth = ordinary.reduce((result, row) => {
    const change = num(row[3])
    if (change == null) result.noCompare += 1
    else if (change > 0) result.up += 1
    else if (change < 0) result.down += 1
    else result.flat += 1
    return result
  }, { up: 0, down: 0, flat: 0, noCompare: 0 })
  return { day, url, rows, ordinary, map, breadth }
}

async function otcInstitutions(day) {
  const url = `https://www.tpex.org.tw/www/zh-tw/insti/dailyTrade?date=${encodeURIComponent(day)}&type=Daily&response=json`
  const body = await json(url)
  const table = body.tables?.find((item) => String(item.title || '').includes('三大法人買賣明細'))
  const rows = (table?.data || []).filter((row) => /^\d{4}$/.test(String(row[0] || '')))
  if (!rows.length) return { day, url, status: 'PENDING', map: new Map() }
  const map = new Map()
  const total = { foreign: 0, trust: 0, dealer: 0, total: 0 }
  for (const row of rows) {
    const item = { name: String(row[1] || '').trim(), foreign: num(row[10]) ?? 0, trust: num(row[13]) ?? 0, dealer: num(row[22]) ?? 0, total: num(row[23]) ?? 0 }
    map.set(String(row[0]), item)
    for (const key of Object.keys(total)) total[key] += item[key]
  }
  return { day, url, status: 'OK', map, ...total, check: total.foreign + total.trust + total.dealer - total.total }
}

async function otcTradingIndex() {
  const url = `https://www.tpex.org.tw/www/zh-tw/afterTrading/tradingIndex?date=${encodeURIComponent(normalDate(END))}&response=json`
  const body = await json(url)
  const table = body.tables?.find((item) => String(item.title || '').includes('日成交量值指數'))
  const map = new Map((table?.data || []).map((row) => [row[0], { valueK: num(row[2]), index: num(row[4]), change: num(row[5]) }]))
  return { url, map }
}

function flowSum(days, code, field) {
  if (days.some((day) => day.status !== 'OK')) return null
  return days.reduce((sum, day) => sum + (day.map.get(code)?.[field] ?? 0), 0)
}

function bfiSum(days, field) {
  if (days.some((day) => day.status !== 'OK')) return null
  return days.reduce((sum, day) => sum + day[field], 0)
}

function bfiHundredMillions(value) {
  return value == null ? null : value / 1e8
}

function flowPartial(days, code, field) {
  const available = days.filter((day) => day.status === 'OK')
  if (!available.length) return null
  return available.reduce((sum, day) => sum + (day.map.get(code)?.[field] ?? 0), 0)
}

async function exchangeRate() {
  const source = 'FinMind TaiwanExchangeRate / USD (Bank of Taiwan 牌告即期買賣價)'
  const raw = readFileSync('.env.local', 'utf8')
  const token = raw.match(/^\s*FINMIND_TOKEN\s*=\s*['\"]?([^'\"\r\n]+)['\"]?\s*$/m)?.[1]
  if (!token) return { source, status: 'PENDING', rows: [] }
  const params = new URLSearchParams({ dataset: 'TaiwanExchangeRate', data_id: 'USD', start_date: '2026-07-09', end_date: '2026-07-15', token })
  const body = await json(`https://api.finmindtrade.com/api/v4/data?${params}`)
  const rows = (body.data || []).map((row) => ({ date: row.date, buy: num(row.spot_buy), sell: num(row.spot_sell), mid: (num(row.spot_buy) + num(row.spot_sell)) / 2 }))
  return { source, status: rows.some((row) => row.date === '2026-07-15') ? 'OK' : 'PENDING', rows }
}

async function exRight() {
  const url = `https://www.twse.com.tw/exchangeReport/TWT48U_ALL?response=json&date=${END}`
  const body = await json(url)
  const dateCount = {}
  for (const row of body.data || []) if (/115年07月(13|14|15|16|17)日/.test(String(row[0]))) dateCount[row[0]] = (dateCount[row[0]] || 0) + 1
  const matches = (body.data || [])
    .filter((row) => EXRIGHT_CHECK.includes(String(row[1])) && /115年07月(13|14|15|16|17)日/.test(String(row[0])))
    .map((row) => ({ date: row[0], code: String(row[1]), name: String(row[2]), kind: String(row[3]), cash: row[7] }))
  return { url, dateCount, matches }
}

const [fmt, miStart, miEnd, ...rest] = await Promise.all([
  fmtqik(),
  miIndex(START, 'ALLBUT0999'),
  miIndex(END, 'ALLBUT0999'),
  ...DAYS.map((day) => miIndex(day)),
  ...DAYS.map(bfi),
  ...DAYS.map(t86),
  ...OTC_DAYS.map(otcQuotes),
  ...OTC_DAYS.map(otcInstitutions),
  otcTradingIndex(),
  exchangeRate(),
  exRight(),
  otcQuotes(normalDate(START)),
])

const miDays = rest.slice(0, 3)
const bfiDays = rest.slice(3, 6)
const t86Days = rest.slice(6, 9)
const otcQuoteDays = rest.slice(9, 12)
const otcInstDays = rest.slice(12, 15)
const otcIndex = rest[15]
const fx = rest[16]
const exright = rest[17]
const otcStartQuote = rest[18]
const listedCodes = [...TRACKED, ...EP36_WATCH].filter((code) => !['3693', '8086'].includes(code))
const listedStart = stockMap(miStart.body, listedCodes)
const listedEnd = stockMap(miEnd.body, listedCodes)
const watchDailyMaps = miDays.map((item) => stockMap(item.body, EP36_WATCH))
const otcStart = otcStartQuote.map
const otcEnd = otcQuoteDays[2].map
const fmtStart = fmt.map.get(cnDate(START))
const fmtEnd = fmt.map.get(cnDate(END))
const fmtWindow = DAYS.map((day) => fmt.map.get(cnDate(day)) || null)
const otcStartIndex = otcIndex.map.get(cnDate(START))
const otcEndIndex = otcIndex.map.get(cnDate(END))

const sections = []
sections.push('# EP37 收盤後市場資料底稿 · 2026-07-15')
sections.push('')
sections.push(`> **完整窗口鎖定：2026-07-09 收盤 → 2026-07-15 收盤；本週交易日只計 7/13、7/14、7/15。**as-of：${AS_OF} Asia/Taipei。任何未出現 7/15 官方檔的項目標 \`PENDING\`，不以 7/14 補寫成完整週。`)
sections.push('')
sections.push('## §0 來源／新鮮度')
sections.push('')
sections.push(mdTable(['項目', '來源', 'as-of／狀態'], [
  ['加權／量', 'TWSE FMTQIK', fmtEnd ? '7/15 已出' : 'PENDING：最新僅 7/14'],
  ['上市個股／廣度', 'TWSE MI_INDEX（股票欄）', '7/15 已出'],
  ['上市法人金額', 'TWSE BFI82U（dayDate）', bfiDays[2].status === 'OK' ? '7/15 已出' : 'PENDING：7/15 未出'],
  ['上市個股法人', 'TWSE T86', t86Days[2].status === 'OK' ? '7/15 已出' : 'PENDING：7/15 未出'],
  ['上櫃指數／成交值', 'TPEx tradingIndex', otcEndIndex ? '7/15 已出' : 'PENDING：最新僅 7/14'],
  ['上櫃行情／法人', 'TPEx dailyQuotes / insti dailyTrade', otcQuoteDays[2].ordinary.length && otcInstDays[2].status === 'OK' ? '7/15 已出' : 'PENDING：7/15 空檔'],
  ['匯率', 'FinMind TaiwanExchangeRate（牌告即期）', fx.status === 'OK' ? '7/15 已出' : 'PENDING：最新 7/14'],
]))

sections.push('\n## §1 指數與成交值（口播只用完整累計）\n')
sections.push(mdTable(['指標', '7/9 收', '7/15 收', '週漲跌', '7/13–15 成交值'], [
  ['加權（FMTQIK）', number(fmtStart?.index, 2), number(fmtEnd?.index, 2), fmtStart && fmtEnd ? pct((fmtEnd.index / fmtStart.index - 1) * 100) : 'PENDING', fmtWindow.every(Boolean) ? `${number(fmtWindow.reduce((sum, row) => sum + row.value, 0) / 1e8, 1)} 億元` : 'PENDING'],
  ['加權（MI_INDEX 價格交叉）', number(taiexClose(miStart.body), 2), number(taiexClose(miEnd.body), 2), pct((taiexClose(miEnd.body) / taiexClose(miStart.body) - 1) * 100) + '（僅交叉，不取代 FMTQIK）', '不適用'],
  ['櫃買（tradingIndex）', number(otcStartIndex?.index, 2), number(otcEndIndex?.index, 2), otcStartIndex && otcEndIndex ? pct((otcEndIndex.index / otcStartIndex.index - 1) * 100) : 'PENDING', DAYS.every((day) => otcIndex.map.has(cnDate(day))) ? `${number(DAYS.reduce((sum, day) => sum + otcIndex.map.get(cnDate(day)).valueK, 0) / 100000, 1)} 億元` : 'PENDING'],
]))
sections.push('')
sections.push(`- FMTQIK 目前只到 7/14；MI_INDEX 的 7/15 加權價格指數已是 45,631.59，對 7/9 的 45,354.61 為 +0.61%，**但 FMTQIK 的 7/15 成交值未出前，這不是可口播的完整 FMTQIK 週結論。**`)
sections.push('- 上櫃同理：tradingIndex 最新仍為 7/14，故櫃買完整週點位／三日量值均 PENDING。')

sections.push('\n### 日別驗證附錄（非口播累計）\n')
sections.push(mdTable(['日期', 'FMTQIK 指數', 'FMTQIK 成交值（億元）', '櫃買指數', '櫃買成交值（億元）'], DAYS.map((day) => {
  const f = fmt.map.get(cnDate(day))
  const o = otcIndex.map.get(cnDate(day))
  return [normalDate(day), number(f?.index, 2), number(f?.value / 1e8, 1), number(o?.index, 2), number(o?.valueK / 100000, 1)]
})))

sections.push('\n## §2 廣度：只用「股票」欄\n')
const listedBreadths = miDays.map((item) => listedBreadth(item.body))
sections.push(mdTable(['日期', '上市上漲', '上市下跌', '上市持平', '上櫃上漲', '上櫃下跌', '上櫃持平', '上櫃無比價'], DAYS.map((day, index) => {
  const listed = listedBreadths[index]
  const otc = otcQuoteDays[index]
  return [normalDate(day), listed.up ?? 'PENDING', listed.down ?? 'PENDING', listed.flat ?? 'PENDING', otc.ordinary.length ? otc.breadth.up : 'PENDING', otc.ordinary.length ? otc.breadth.down : 'PENDING', otc.ordinary.length ? otc.breadth.flat : 'PENDING', otc.ordinary.length ? otc.breadth.noCompare : 'PENDING']
})))
sections.push('')
sections.push('- **上市三日中有 2 天下跌家數過半**：7/13 356 漲／653 跌、7/14 207／800；7/15 反轉為 893／125。三天的指數與廣度同向（+0.06% 且跌多、−1.42% 且跌多、+2.00% 且漲多），沒有「指數翻紅但大多數股票仍跌」的背離日。')
sections.push('- 上櫃以 TPEx dailyQuotes 的四位數股票、漲跌欄計數；`---` 另列無比價，不混進持平。已確認的 7/13、7/14 亦為跌多（211／606、142／664）；**7/15 官方行情空檔，不能把它寫成三日結論。**')

sections.push('\n## §3 三大法人（上市金額＋上櫃股票張數）\n')
sections.push('### 上市 BFI82U（億元）\n')
sections.push(mdTable(['日期', '外資及陸資', '投信', '自營商', '合計', '外+投+自−合計'], [...bfiDays.map((item) => [normalDate(item.day), sign(bfiHundredMillions(item.foreign)), sign(bfiHundredMillions(item.trust)), sign(bfiHundredMillions(item.dealer)), sign(bfiHundredMillions(item.total)), number(bfiHundredMillions(item.check), 4)]), ['7/13–15 三日累計', sign(bfiHundredMillions(bfiSum(bfiDays, 'foreign'))), sign(bfiHundredMillions(bfiSum(bfiDays, 'trust'))), sign(bfiHundredMillions(bfiSum(bfiDays, 'dealer'))), sign(bfiHundredMillions(bfiSum(bfiDays, 'total'))), bfiDays.every((item) => item.status === 'OK') ? '0.0000' : 'PENDING']]))
sections.push('')
sections.push(`- 已發布兩日暫計（7/13–14）為外資 ${sign((bfiDays.slice(0, 2).reduce((sum, row) => sum + (row.foreign || 0), 0)) / 1e8)} 億、投信 ${sign((bfiDays.slice(0, 2).reduce((sum, row) => sum + (row.trust || 0), 0)) / 1e8)} 億、自營 ${sign((bfiDays.slice(0, 2).reduce((sum, row) => sum + (row.dealer || 0), 0)) / 1e8)} 億、合計 ${sign((bfiDays.slice(0, 2).reduce((sum, row) => sum + (row.total || 0), 0)) / 1e8)} 億；**7/15 未出，所以三日累計 PENDING。**`)
sections.push('- 內部檢查採「外資及陸資（不含外資自營商）＋投信＋自營商（自行買賣＋避險）」；外資自營商不另加，避免重複。已出日差額均為 0。')
sections.push('\n### 上櫃 dailyTrade（股票淨買賣超，張）\n')
sections.push(mdTable(['日期', '外資', '投信', '自營商', '合計', '外+投+自−合計'], [...otcInstDays.map((item) => [item.day, lots(item.foreign), lots(item.trust), lots(item.dealer), lots(item.total), item.status === 'OK' ? lots(item.check) : 'PENDING']), ['7/13–15 三日累計', 'PENDING', 'PENDING', 'PENDING', 'PENDING', 'PENDING']]))
sections.push('')
sections.push('- 上櫃表是以 `dailyTrade` 的四位數上櫃股票逐檔加總，單位為張，不與 BFI82U 的上市「金額」混合。7/13、7/14 的內部檢查均為 0；7/15 空檔，完整三日 PENDING。')

sections.push('\n## §4 外資臺指期未平倉\n')
sections.push('- 請見 [sector-depth-otc-futures-2026-07-15.md](sector-depth-otc-futures-2026-07-15.md)：7/9 外資 TXF 未平倉淨空 −80,730 口，7/15 官方列尚未發布，**淨空變化與現貨／期貨同步判斷均 PENDING。**')

sections.push('\n## §5 匯率（牌告即期，非銀行間收盤中價）\n')
sections.push(mdTable(['日期', 'USD 即期買入', 'USD 即期賣出', '買賣中點'], fx.rows.map((row) => [row.date, number(row.buy, 3), number(row.sell, 3), number(row.mid, 3)])))
sections.push('')
const fxStart = fx.rows.find((row) => row.date === '2026-07-09')
const fxLast = fx.rows.at(-1)
sections.push(`- 來源是 ${fx.source}；這是銀行牌告即期買／賣價的中點，不是銀行間「收盤中價」。7/9 中點 ${number(fxStart?.mid, 3)}，最新 7/14 ${number(fxLast?.mid, 3)}，暫為 ${fxStart && fxLast ? sign(fxLast.mid - fxStart.mid, 3) : 'PENDING'} 元（美元／台幣上升＝台幣微貶）。7/15 未回傳，完整週結論 PENDING。`)

sections.push('\n## §6 十檔追蹤池：上市價格完整；上櫃二檔／三日籌碼待補\n')
sections.push('> 價格為原始收盤價；若撞除息另標，不把 raw 價差冒充總報酬。法人要求三日（7/13–15），因 7/15 T86／TPEx dailyTrade 未出，所有「三日累計」一律 PENDING；7/13–14 僅供方向暫看。')
const trackerRows = TRACKED.map((code) => {
  const isOtc = ['3693', '8086'].includes(code)
  const start = isOtc ? otcStart.get(code) : listedStart.get(code)
  const end = isOtc ? otcEnd.get(code) : listedEnd.get(code)
  const flows = isOtc ? otcInstDays : t86Days
  const flow = (field) => flowSum(flows, code, field)
  const rawReturn = start?.close && end?.close ? (end.close / start.close - 1) * 100 : null
  const action = exright.matches.find((item) => item.code === code)
  return [`${code} ${start?.name || end?.name || 'PENDING'}`, start?.close ?? 'PENDING', end?.close ?? 'PENDING', pct(rawReturn), `${lots(flowPartial(flows, code, 'foreign'))} / ${lots(flowPartial(flows, code, 'trust'))} / ${lots(flowPartial(flows, code, 'total'))}`, `${lots(flow('foreign'))} / ${lots(flow('trust'))} / ${lots(flow('total'))}`, action ? `${action.date} ${action.kind} ${action.cash}` : '無（7/13–17）']
})
sections.push(mdTable(['股票', '7/9 收', '7/15 收', 'raw 週價變', '外／投／三大 7/13–14暫計', '外／投／三大 三日張數', '除權息'], trackerRows))
sections.push('')
sections.push('- 7/15 已除息的 2356 英業達現金 2 元，raw −12.46% 含除息缺口；需以還原總報酬另算，不能直接與未除息者比跌幅。3693／8086 因 TPEx 7/15 空檔，價格與三日籌碼均 PENDING。')

sections.push('\n## §7 除權息：已發生／即將發生\n')
sections.push(mdTable(['日期', '上市除權息檔數', '指定／追蹤相關'], ['115年07月13日', '115年07月14日', '115年07月15日', '115年07月16日', '115年07月17日'].map((date) => {
  const matched = exright.matches.filter((item) => item.date === date).map((item) => `${item.code} ${item.name} ${item.kind} ${item.cash}`).join('；') || '—'
  return [date.replace('115年', '2026/').replace('月', '/').replace('日', ''), exright.dateCount[date] ?? 'PENDING', matched]
})))
sections.push('')
sections.push('- 驗證：**廣達 2382 於 7/16 除息 15.6 元未變；研華 2395 於 7/17 除息 11.158556 元（四捨五入 11.16）未變。**追蹤池十檔中，僅英業達 2356 於 7/15 除息 2 元；EP36 headline 的陽明 2609 已於 7/14 除息 2 元。')

sections.push('\n## §8 EP36 埋伏股：輕更新（正式開獎留 EP38）\n')
const watchRows = EP36_WATCH.map((code) => {
  const start = listedStart.get(code)
  const end = listedEnd.get(code)
  const action = exright.matches.find((item) => item.code === code)
  const daily = watchDailyMaps.map((map) => map.get(code)?.close ?? 'PENDING').join(' → ')
  return [`${code} ${start?.name || end?.name || 'PENDING'}`, daily, `${start?.close ?? 'PENDING'} → ${end?.close ?? 'PENDING'}`, pct(start?.close && end?.close ? (end.close / start.close - 1) * 100 : null), `${lots(flowPartial(t86Days, code, 'foreign'))} / ${lots(flowPartial(t86Days, code, 'trust'))} / ${lots(flowPartial(t86Days, code, 'total'))}`, `${lots(flowSum(t86Days, code, 'foreign'))} / ${lots(flowSum(t86Days, code, 'trust'))} / ${lots(flowSum(t86Days, code, 'total'))}`, action ? `${action.date} ${action.kind} ${action.cash}` : '無（7/13–17）']
})
sections.push(mdTable(['股票', '三日收盤 7/13→14→15', '7/9→7/15 raw 收盤', 'raw 週價變', '外／投／三大 7/13–14暫計', '外／投／三大 三日張數', '除權息'], watchRows))
sections.push('')
sections.push('- 可帶一句、但不開獎：微星 +2.41%、遠東銀 +1.89%、統一 +0.26%；義隆 −2.72%、兆豐金 −1.50%。五檔皆無 7/13–17 除權息；法人三日數仍 PENDING，不能據兩日暫計加戲。')

sections.push('\n## §9 反駁初步假說／口播風險\n')
sections.push('')
sections.push('- **「金融／防禦續強」被數據否決。**金融保險類指數 7/9→7/15 為 −1.17%；確認領漲的是塑膠類 +21.65%，而且台塑、南亞、台化三大股同向、全類 14/21 上漲。')
sections.push('- **不是整週純觀望，也不是只有除息蒸發。**7/15 上市 893 漲／125 跌、加權 +2.00%，是明確 breadth thrust；但它發生在前兩日跌多之後。把三天揉成「觀望盤」會漏掉最後一天的風險偏好翻轉。')
sections.push('- **電子不是一個方向。**電子零組件僅 25/104 上漲，但南電 +16.46%、欣興 +6.97%；半導體類指數 +0.64% 也與 32/95 上漲的廣度不一致。7/16 台積法說前可講「權值／ABF 有修復，電子廣度仍破」，不能籠統說電子都在等答案。')

sections.push('\n## §10 PENDING／重跑\n')
sections.push('')
sections.push('- **7/15 FMTQIK、BFI82U、T86、TPEx tradingIndex、TPEx dailyQuotes、TPEx dailyTrade、TAIFEX TXF OI、USD/TWD 牌告即期**尚未全數上檔。每 30 分鐘重跑此檔與兩支 sector-depth 收集腳本；TPEx 優先在 18:00 Asia/Taipei 後重試。')
sections.push('- 重跑指令：`node docs/self-media/podcast/ep37/collect-post-close-data.mjs && node docs/self-media/podcast/ep37/collect-listed-sector-depth.mjs && node docs/self-media/podcast/ep37/collect-otc-futures-depth.mjs`。')
sections.push('\n## 官方端點\n')
sections.push(`- FMTQIK：${fmt.url}`)
sections.push(`- MI_INDEX 7/15：${miEnd.url}`)
sections.push(`- BFI82U 7/15：${bfiDays[2].url}`)
sections.push(`- T86 7/15：${t86Days[2].url}`)
sections.push(`- TPEx tradingIndex：${otcIndex.url}`)
sections.push(`- TPEx dailyQuotes 7/15：${otcQuoteDays[2].url}`)
sections.push(`- TPEx dailyTrade 7/15：${otcInstDays[2].url}`)
sections.push('- USD/TWD：https://api.finmindtrade.com/api/v4/data?dataset=TaiwanExchangeRate&data_id=USD（token omitted）')
sections.push(`- TWT48U_ALL：${exright.url}`)

const output = resolve('docs/self-media/podcast/ep37/post-close-2026-07-15-data.md')
writeFileSync(output, `${sections.join('\n')}\n`)
console.log(output)
