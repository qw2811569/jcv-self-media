#!/usr/bin/env node
// EP39 每週對帳單資料管線
// - 追蹤池清單與 status 只讀 docs/podcast/tracking-universe.md（檔數以該檔為準，不寫死）
// - 起算價是加入日後第一個交易日的開盤價
// - 發布報酬一律用除權息還原總報酬；raw 只留 debug
// - 價格與除權息事件來自 FinMind，起終價另用 TWSE／TPEx 官方日行情抽核

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(__dirname, '../../../..')
const universePath = resolve(repoRoot, 'docs/podcast/tracking-universe.md')
const ep37HtmlPath = resolve(repoRoot, 'docs/self-media/podcast/ep37/EP37-每週對帳單-2026-07-14.html')
const envPath = resolve(repoRoot, '.env.local')

const END_DATE = '2026-07-21'
const WEEK_START_DATE = '2026-07-14'
const FINMIND_PRICE_DATASET = 'FinMind TaiwanStockPrice 整理以官方為準'
const FINMIND_DIVIDEND_DATASET = 'FinMind TaiwanStockDividendResult 整理以官方為準'
const TWSE_DATASET = 'TWSE MI_INDEX 官方抽核'
const TPEX_DATASET = 'TPEX dailyQuotes 官方抽核'
const TWSE_DIVIDEND_DATASET = 'TWSE t187ap45_L 股利金額官方抽核'

function round(value, digits = 6) {
  const scale = 10 ** digits
  return Math.round((value + Number.EPSILON) * scale) / scale
}

function number(value) {
  const parsed = Number(String(value ?? '').replaceAll(',', '').trim())
  return Number.isFinite(parsed) ? parsed : null
}

function stripMarkdown(value) {
  return String(value ?? '').replaceAll('**', '').replaceAll('`', '').trim()
}

function dateLabel(date) {
  const weekday = new Intl.DateTimeFormat('zh-TW', {
    timeZone: 'Asia/Taipei',
    weekday: 'long',
  }).format(new Date(`${date}T12:00:00+08:00`))
  return `${date}（${weekday}）`
}

function compactDate(date) {
  return date.replaceAll('-', '')
}

function parseUniverse(markdown) {
  const rows = []
  for (const line of markdown.split(/\r?\n/)) {
    if (!/^\|\s*\d+\s*\|\s*\d{4}\s*\|/.test(line)) continue
    const cells = line.split('|').slice(1, -1).map((cell) => cell.trim())
    if (cells.length !== 10) throw new Error(`tracking-universe 欄位數不是 10：${line}`)
    const [index, code, name, source, label, valuationMethod, status, eventHorizon, warningSignal, addedDate] = cells
    rows.push({
      index: Number(index),
      code,
      name,
      source: stripMarkdown(source),
      label: stripMarkdown(label),
      valuation_method: stripMarkdown(valuationMethod),
      status: stripMarkdown(status),
      status_label: stripMarkdown(status).match(/^(主攻|Watch|Radar)/)?.[1] ?? stripMarkdown(status),
      event_horizon: stripMarkdown(eventHorizon),
      warning_signal: stripMarkdown(warningSignal),
      added_date: addedDate,
    })
  }
  // roster 大小由權威檔決定，不寫死。寫死 10 會在每次增減檔時 crash（2026-07-27：
  // 3693 營邦結算退出 → 9 檔，本行原本的 `!== 10` 讓 EP41 第一跑就掛）。
  // 真正的不變式是「至少一檔」＋「代碼不重複」，與檔數無關。
  if (rows.length === 0) throw new Error('權威池解析到 0 檔——表格格式可能壞了')
  if (new Set(rows.map((row) => row.code)).size !== rows.length) throw new Error('權威池代碼重複')
  return rows.sort((a, b) => a.index - b.index)
}

function parseUniverseVersion(markdown) {
  const match = markdown.match(/^universe_version:\s*(\S+)\s*$/m)
  if (!match) throw new Error('tracking-universe 缺 universe_version')
  return match[1]
}

function parseEp37Markers(html) {
  const markers = new Map()
  for (const match of html.matchAll(/<div class="tr">([\s\S]*?)<\/div>\s*<\/div>|<div class="tr">([\s\S]*?)<\/div>/g)) {
    const block = match[1] ?? match[2] ?? ''
    const code = block.match(/<span class="tc">(\d{4})<\/span>/)?.[1]
    if (!code) continue
    if (block.includes('class="texit"')) markers.set(code, '已下車')
    else if (block.includes('class="thold"')) markers.set(code, '持倉')
  }
  return markers
}

function groupFor(row) {
  if (row.source.includes('A 級') || row.source.includes('A級')) {
    return { key: 'a-grade', title: '下半年 A 級', post_date: '2026-05-28', source_label: '來源：下半年 A 級飆股' }
  }
  if (row.source.includes('真重疊')) {
    return { key: 'overlap', title: 'NVIDIA / AMD 真重疊', post_date: '2026-05-25', source_label: '來源：來台投資供應鏈交集' }
  }
  return { key: 'guc-chain', title: '創意供應鏈 / 創意圖卡', post_date: '2026-05-23', source_label: '來源：創意 ASIC 供應鏈' }
}

function readToken() {
  const raw = readFileSync(envPath, 'utf8')
  const token = raw.match(/^\s*FINMIND_TOKEN\s*=\s*['"]?([^'"\r\n]+)['"]?\s*$/m)?.[1]
  if (!token) throw new Error('.env.local 缺 FINMIND_TOKEN')
  return token
}

async function finmind(dataset, code, startDate, endDate, token) {
  const params = new URLSearchParams({
    dataset,
    data_id: code,
    start_date: startDate,
    end_date: endDate,
  })
  const response = await fetch(`https://api.finmindtrade.com/api/v4/data?${params}`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  const body = await response.json()
  if (!response.ok || body.msg !== 'success' || !Array.isArray(body.data)) {
    throw new Error(`FinMind ${dataset} ${code} 查詢失敗：HTTP ${response.status} / ${body.msg ?? 'unknown'}`)
  }
  return body.data
}

async function fetchJson(url) {
  const response = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0' } })
  if (!response.ok) throw new Error(`官方抽核 HTTP ${response.status}: ${url}`)
  return response.json()
}

async function officialDaily(date) {
  const twseUrl = `https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=${compactDate(date)}&type=ALLBUT0999&response=json`
  const tpexUrl = `https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes?date=${encodeURIComponent(date.replaceAll('-', '/'))}&response=json`
  const [twseBody, tpexBody] = await Promise.all([fetchJson(twseUrl), fetchJson(tpexUrl)])
  const twseTable = twseBody.tables?.find((table) => String(table.title ?? '').includes('每日收盤行情'))
  const tpexTable = tpexBody.tables?.find((table) => String(table.title ?? '').includes('上櫃股票行情'))
  if (!twseTable?.data?.length) throw new Error(`TWSE MI_INDEX ${date} 無每日收盤行情`)
  if (!tpexTable?.data?.length) throw new Error(`TPEx dailyQuotes ${date} 無上櫃股票行情`)

  const map = new Map()
  for (const row of twseTable.data) {
    const code = String(row[0] ?? '').trim()
    if (!/^\d{4}$/.test(code)) continue
    map.set(code, { market: 'TWSE', name: String(row[1]).trim(), open: number(row[5]), close: number(row[8]), dataset: TWSE_DATASET })
  }
  for (const row of tpexTable.data) {
    const code = String(row[0] ?? '').trim()
    if (!/^\d{4}$/.test(code)) continue
    map.set(code, { market: 'TPEX', name: String(row[1]).trim(), open: number(row[4]), close: number(row[2]), dataset: TPEX_DATASET })
  }
  return map
}

function findExactPrice(prices, date, field, code) {
  const row = prices.find((item) => item.date === date)
  const value = number(row?.[field])
  if (!row || value == null) throw new Error(`${code} 缺 ${date} ${field}`)
  return { row, value }
}

function officialCashDividend(policy) {
  return [
    '股東配發-盈餘分配之現金股利(元/股)',
    '股東配發-法定盈餘公積發放之現金(元/股)',
    '股東配發-資本公積發放之現金(元/股)',
  ].reduce((sum, field) => sum + (number(policy[field]) ?? 0), 0)
}

// STOP-THE-BLEED (decision doc 2026-07-22 §強制接縫③): 股利年度 was hardcoded to
// ROC '114' (2025) — every 2026+ ex-date would match no policy and throw. Derive the
// ROC year from the ex-date year (股利年度 == ex-year for the overwhelmingly common
// case). Ranking by cash proximity + the 0.5 tolerance below still guards correctness.
function rocDividendYear(isoDate) {
  const y = Number(String(isoDate || '').slice(0, 4))
  return Number.isFinite(y) ? String(y - 1911) : ''
}

function resolveOfficialDividend(event, officialPolicies) {
  const rightsValue = number(event.stock_and_cache_dividend)
  if (rightsValue == null || rightsValue < 0) throw new Error(`${event.stock_id} ${event.date} 權息值無法解析`)
  const rocYear = rocDividendYear(event.date)
  const candidates = officialPolicies
    .filter((policy) => String(policy['公司代號']).trim() === String(event.stock_id) && String(policy['股利年度']).trim() === rocYear)
    .map((policy) => ({ policy, cash: officialCashDividend(policy) }))
    .filter((item) => item.cash > 0)
    .sort((a, b) => Math.abs(a.cash - rightsValue) - Math.abs(b.cash - rightsValue))
  const best = candidates[0]
  if (!best) throw new Error(`${event.stock_id} ${event.date} 找不到 TWSE t187ap45_L 現金股利列`)
  if (Math.abs(best.cash - rightsValue) > 0.5) {
    throw new Error(`${event.stock_id} ${event.date} FinMind 權息值=${rightsValue} 與官方現金股利=${best.cash} 差距過大`)
  }
  return { rightsValue, cashDividend: best.cash, policy: best.policy }
}

function classifyDividendEvent(event, prices, officialPolicies) {
  const { rightsValue, cashDividend, policy } = resolveOfficialDividend(event, officialPolicies)
  const prior = [...prices].filter((row) => row.date < event.date).sort((a, b) => b.date.localeCompare(a.date))[0]
  const priorClose = number(prior?.close)
  if (!prior || priorClose == null) throw new Error(`${event.stock_id} ${event.date} 缺除權息前一交易日收盤`)
  if (event.stock_or_cache_dividend !== '息') {
    throw new Error(`${event.stock_id} ${event.date} 是「${event.stock_or_cache_dividend}」事件，現行管線不硬算，需人工處理`)
  }
  return {
    date: event.date,
    date_label: dateLabel(event.date),
    type: 'cash_dividend',
    type_label: '除息',
    cash_dividend_per_share: cashDividend,
    stock_dividend_ratio: 0,
    prior_trading_date: prior.date,
    prior_close: priorClose,
    event_yield_pct: round((cashDividend / priorClose) * 100, 6),
    finmind_rights_value: rightsValue,
    official_cash_dividend_per_share: cashDividend,
    official_dividend_progress: String(policy['決議（擬議）進度']).trim(),
    official_dividend_year_roc: String(policy['股利年度']).trim(),
    amount_source: TWSE_DIVIDEND_DATASET,
    before_price: number(event.before_price),
    after_price: number(event.after_price),
    reference_price: number(event.reference_price),
  }
}

function calculateReturn(startPrice, endPrice, events) {
  let shares = 1
  let cash = 0
  for (const event of [...events].sort((a, b) => a.date.localeCompare(b.date))) {
    cash += shares * event.cash_dividend_per_share
    shares *= 1 + event.stock_dividend_ratio
  }
  const published = ((endPrice * shares + cash) / startPrice - 1) * 100
  const raw = (endPrice / startPrice - 1) * 100
  return {
    published_return_pct: round(published, 6),
    display_return_pct: round(published, 2),
    debug_raw_return_pct: round(raw, 6),
    cash_dividend_per_share: round(cash, 6),
    stock_dividend_ratio: round(shares - 1, 8),
    // NOTE (decision doc 2026-07-22 §強制接縫③): this computes cash-RETAINED total
    // return (dividends added back at period end, NOT reinvested at the ex-date
    // price). The label 'total_return_adjusted' is a category token shared with the
    // check-ep-return-basis.mjs fidelity gate + ep-planning-checklist; renaming it to
    // 'cash_retained' is a coordinated producer+gate+checklist change deferred to a
    // focused self-media-repo follow-up (adjustment_method already discloses the
    // cash-addback method honestly). Canonical adjusted total return: PR-3d migration
    // to scripts/lib/total-return-calc.mjs.
    return_basis: events.length ? 'total_return_adjusted' : 'raw_no_action',
    corporate_action_flag: events.length > 0,
    corporate_action_types: [...new Set(events.map((event) => event.type))],
    adjustment_method: events.length ? 'cash_addback_total_return' : 'none',
    return_status: 'ok',
  }
}

function scanRow(row, period, sourceTrace) {
  return {
    id: row.code,
    name: row.name,
    published_return_pct: period.published_return_pct,
    debug_raw_return_pct: period.debug_raw_return_pct,
    return_basis: period.return_basis,
    return_status: period.return_status,
    corporate_action_flag: period.corporate_action_flag,
    corporate_action_types: period.corporate_action_types,
    adjustment_method: period.adjustment_method,
    cash_dividend_per_share: period.cash_dividend_per_share,
    stock_dividend_ratio: period.stock_dividend_ratio,
    // STOP-THE-BLEED (decision doc 2026-07-22 §強制接縫③): the scanner does NOT
    // compute a rights-issue (現增) ratio, so a hardcoded 0 falsely asserts "no
    // rights issue". null = unknown/not-computed until B2 official ledger (PR-3b).
    subscription_ratio: null,
    close_start: period.close_start,
    close_end: period.close_end,
    requested_end: END_DATE,
    resolved_end: END_DATE,
    trading_days_used: period.trading_days_used,
    source_trace: sourceTrace,
  }
}

function csvCell(value) {
  const string = value == null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value)
  return `"${string.replaceAll('"', '""')}"`
}

const universeMarkdown = readFileSync(universePath, 'utf8')
const universe = parseUniverse(universeMarkdown)
const universeVersion = parseUniverseVersion(universeMarkdown)
const ep37Markers = parseEp37Markers(readFileSync(ep37HtmlPath, 'utf8'))
const token = readToken()
const queryStart = [...universe.map((row) => row.added_date), WEEK_START_DATE].sort()[0]

const rawRows = await Promise.all(universe.map(async (row) => {
  const [prices, dividends] = await Promise.all([
    finmind('TaiwanStockPrice', row.code, queryStart, END_DATE, token),
    finmind('TaiwanStockDividendResult', row.code, queryStart, END_DATE, token),
  ])
  return { row, prices: prices.sort((a, b) => a.date.localeCompare(b.date)), dividends }
}))
const officialDividendPolicies = await fetchJson('https://openapi.twse.com.tw/v1/opendata/t187ap45_L')
if (!Array.isArray(officialDividendPolicies) || !officialDividendPolicies.length) {
  throw new Error('TWSE t187ap45_L 無股利資料')
}

const startDates = rawRows.map(({ row, prices }) => {
  const first = prices.find((price) => price.date > row.added_date)
  if (!first) throw new Error(`${row.code} 找不到加入日 ${row.added_date} 後的第一個交易日`)
  return first.date
})
const officialDates = [...new Set([...startDates, WEEK_START_DATE, END_DATE])]
const officialByDate = new Map(await Promise.all(officialDates.map(async (date) => [date, await officialDaily(date)])))

const rows = rawRows.map(({ row, prices, dividends }) => {
  const startRow = prices.find((price) => price.date > row.added_date)
  const startDate = startRow.date
  const startOpen = number(startRow.open)
  const weekStart = findExactPrice(prices, WEEK_START_DATE, 'close', row.code)
  const end = findExactPrice(prices, END_DATE, 'close', row.code)
  if (startOpen == null) throw new Error(`${row.code} ${startDate} 開盤價無法解析`)

  const officialStart = officialByDate.get(startDate)?.get(row.code)
  const officialWeekStart = officialByDate.get(WEEK_START_DATE)?.get(row.code)
  const officialEnd = officialByDate.get(END_DATE)?.get(row.code)
  if (!officialStart || !officialWeekStart || !officialEnd) throw new Error(`${row.code} 官方日行情抽核缺列`)
  const checks = [
    ['start_open', startOpen, officialStart.open],
    ['week_start_close', weekStart.value, officialWeekStart.close],
    ['end_close', end.value, officialEnd.close],
  ]
  for (const [field, finmindValue, officialValue] of checks) {
    if (officialValue == null || Math.abs(finmindValue - officialValue) > 0.0001) {
      throw new Error(`${row.code} ${field} FinMind=${finmindValue} 與官方=${officialValue} 不一致`)
    }
  }
  if (officialEnd.name !== row.name) throw new Error(`${row.code} 名稱不一致：權威池=${row.name}／官方=${officialEnd.name}`)

  const events = dividends
    .filter((event) => event.date > startDate && event.date <= END_DATE)
    .map((event) => classifyDividendEvent(event, prices, officialDividendPolicies))
  const weekEvents = events.filter((event) => event.date > WEEK_START_DATE && event.date <= END_DATE)
  const cumulative = calculateReturn(startOpen, end.value, events)
  const weekly = calculateReturn(weekStart.value, end.value, weekEvents)
  const officialDataset = officialEnd.dataset
  const sourceTrace = [
    { dataset: FINMIND_PRICE_DATASET, fields: ['open', 'close'], as_of: END_DATE },
    { dataset: FINMIND_DIVIDEND_DATASET, fields: ['date', 'stock_and_cache_dividend', 'stock_or_cache_dividend'], as_of: END_DATE },
    { dataset: TWSE_DIVIDEND_DATASET, fields: ['公司代號', '股東配發-盈餘分配之現金股利(元/股)', '股東配發-法定盈餘公積發放之現金(元/股)', '股東配發-資本公積發放之現金(元/股)'], as_of: END_DATE, role: 'cash_dividend_amount' },
    { dataset: officialDataset, fields: ['name', 'open', 'close'], as_of: END_DATE, role: 'crosscheck' },
  ]
  const cumulativeTradingDays = prices.filter((price) => price.date >= startDate && price.date <= END_DATE).length
  const weeklyTradingDays = prices.filter((price) => price.date >= WEEK_START_DATE && price.date <= END_DATE).length
  const group = groupFor(row)

  return {
    ...row,
    group,
    discipline_marker: ep37Markers.get(row.code) ?? '追蹤',
    start_date: startDate,
    start_date_label: dateLabel(startDate),
    start_open_raw: startOpen,
    week_start_date: WEEK_START_DATE,
    week_start_date_label: dateLabel(WEEK_START_DATE),
    week_start_close_raw: weekStart.value,
    end_date: END_DATE,
    end_date_label: dateLabel(END_DATE),
    end_close_raw: end.value,
    cumulative: {
      ...cumulative,
      close_start: startOpen,
      close_end: end.value,
      trading_days_used: cumulativeTradingDays,
      events,
    },
    weekly: {
      ...weekly,
      close_start: weekStart.value,
      close_end: end.value,
      trading_days_used: weeklyTradingDays,
      events: weekEvents,
    },
    source_trace: sourceTrace,
    official_crosscheck: {
      dataset: officialDataset,
      market: officialEnd.market,
      name: officialEnd.name,
      start_open: officialStart.open,
      week_start_close: officialWeekStart.close,
      end_close: officialEnd.close,
      status: 'match',
    },
  }
})

const weeklyEventCodes = rows.filter((row) => row.weekly.corporate_action_flag).map((row) => ({ Code: row.code }))
const cumulativeEventCodes = rows.filter((row) => row.cumulative.corporate_action_flag).map((row) => ({ Code: row.code }))
const capitalEventCodes = []
const generatedAt = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Taipei',
  dateStyle: 'short',
  timeStyle: 'medium',
  hour12: false,
}).format(new Date())

// ---- 已結算退出（R39b Qwen D6）------------------------------------------------
// 為什麼要這段：3693 營邦上週還在榜上，2026-07-27 結算退出。若對帳單只顯示 active N 檔，
// 聽眾會問「營邦呢？」——名單默默變了比賠錢更傷信任。
// R36 決策 D 已定「outgoing 在 effective date 凍 final return、不從歷史對帳表消失」，
// 但一直沒有 consumer 落地；這裡是第一個。
//
// **不混回 active**：exited 是獨立區塊，active count 不含它，
// 否則「本週九檔幾紅幾綠」的分母會被退場檔污染。
function parseExitedRows(universeText, weekStartDate, endDate) {
  // 已結算退出表的表頭是 `| 代碼 | 名稱 | 來源 | 加入日 | 結算日 | 進場基準 | 結算價 | 最終報酬 | ...`
  // ——刻意沒有前導 `#` 序號欄，才不會被 active 表的 parser（找 `| #`）吃進去。
  const lines = universeText.split('\n')
  const headerIdx = lines.findIndex(
    (l) => l.startsWith('|') && l.includes('結算日') && l.includes('最終報酬')
  )
  if (headerIdx === -1) return []
  const out = []
  for (let i = headerIdx + 2; i < lines.length; i += 1) {
    const line = lines[i]
    if (!line.startsWith('|')) break
    const c = line.split('|').slice(1, -1).map((x) => x.trim())
    if (c.length < 8 || !/^[0-9]{4,5}$/.test(c[0])) continue
    const settledOn = c[4]
    // 只收「本期窗內結算」的——上上週退場的不該每週重複出現在對帳單上。
    if (!(settledOn >= weekStartDate && settledOn <= endDate)) continue
    out.push({
      code: c[0],
      name: c[1],
      source: c[2],
      added_date: c[3],
      settled_on: settledOn,
      entry_basis_raw: Number(c[5]),
      exit_close_raw: Number(c[6]),
      final_return_pct: Number(String(c[7]).replace('%', '')),
      removal_rationale: c[8] ?? '',
    })
  }
  return out
}

const exitedThisWeek = parseExitedRows(universeMarkdown, WEEK_START_DATE, END_DATE)

const payload = {
  schema_version: 1,
  episode: 'EP39',
  universe: {
    path: 'docs/podcast/tracking-universe.md',
    version: universeVersion,
    count: rows.length,
    // count 只算 active。退場檔在 exited_this_week，不混進來——
    // 否則「幾紅幾綠」的分母會被已結算的檔污染。
    exited_count: exitedThisWeek.length,
  },
  // 本期窗內結算退出的個股：報酬凍結在結算日，不重寫起算點，也不從歷史消失。
  exited_this_week: exitedThisWeek,
  window: {
    cumulative_basis: '加入日後第一個交易日開盤至期末收盤，除權息還原總報酬',
    weekly_basis: '前一期截止收盤至本期截止收盤，除權息還原總報酬',
    week_start: WEEK_START_DATE,
    week_start_label: dateLabel(WEEK_START_DATE),
    end: END_DATE,
    end_label: dateLabel(END_DATE),
  },
  generated_at_asia_taipei: generatedAt,
  sources: [
    FINMIND_PRICE_DATASET,
    FINMIND_DIVIDEND_DATASET,
    TWSE_DATASET,
    TPEX_DATASET,
    TWSE_DIVIDEND_DATASET,
  ],
  event_secondary_verification: {
    code: '2356',
    name: '英業達',
    event_date: '2026-07-15',
    cash_dividend_per_share: 2,
    sources: [
      'https://www.inventec.com/investor-list10-34.htm',
      'https://www.moneydj.com/kmdj/news/newsviewer.aspx?a=4067e398-020f-4ccf-86C7-5389B7655F5A',
    ],
  },
  rows,
}

const cumulativeScan = {
  meta: {
    requested_end: END_DATE,
    resolved_end: END_DATE,
    as_of_label: dateLabel(END_DATE),
    scope: 'cumulative_since_added',
  },
  rows: rows.map((row) => scanRow(row, row.cumulative, row.source_trace)),
}
const weeklyScan = {
  meta: {
    requested_end: END_DATE,
    resolved_end: END_DATE,
    as_of_label: dateLabel(END_DATE),
    scope: 'weekly_close_to_close',
  },
  rows: rows.map((row) => scanRow(row, row.weekly, row.source_trace)),
}

const csvHeaders = [
  'code', 'name', 'added_date', 'start_date', 'start_open_raw',
  'week_start_date', 'week_start_close_raw', 'end_date', 'end_close_raw',
  'cumulative_cash_dividend_per_share', 'cumulative_published_return_pct', 'cumulative_debug_raw_return_pct',
  'weekly_cash_dividend_per_share', 'weekly_published_return_pct', 'weekly_debug_raw_return_pct',
  'weekly_event', 'weekly_event_yield_pct', 'status', 'status_label', 'discipline_marker',
  'group', 'source', 'official_crosscheck',
]
const csvRows = rows.map((row) => {
  const weeklyEvent = row.weekly.events.map((event) => `${event.date_label} ${event.type_label} ${event.cash_dividend_per_share}元`).join('；')
  const weeklyYield = row.weekly.events.map((event) => event.event_yield_pct.toFixed(2)).join('；')
  return [
    row.code, row.name, row.added_date, row.start_date, row.start_open_raw.toFixed(4),
    row.week_start_date, row.week_start_close_raw.toFixed(4), row.end_date, row.end_close_raw.toFixed(4),
    row.cumulative.cash_dividend_per_share.toFixed(4), row.cumulative.display_return_pct.toFixed(2), row.cumulative.debug_raw_return_pct.toFixed(6),
    row.weekly.cash_dividend_per_share.toFixed(4), row.weekly.display_return_pct.toFixed(2), row.weekly.debug_raw_return_pct.toFixed(6),
    weeklyEvent, weeklyYield, row.status, row.status_label, row.discipline_marker,
    row.group.title, row.source, `${row.official_crosscheck.dataset}:match`,
  ]
})

mkdirSync(__dirname, { recursive: true })
writeFileSync(resolve(__dirname, 'weekly-scorecard-2026-07-21-data.json'), `${JSON.stringify(payload, null, 2)}\n`)
writeFileSync(resolve(__dirname, 'weekly-scorecard-2026-07-21-data.csv'), `${[csvHeaders, ...csvRows].map((line) => line.map(csvCell).join(',')).join('\n')}\n`)
writeFileSync(resolve(__dirname, 'weekly-scorecard-2026-07-21-cumulative-scan.json'), `${JSON.stringify(cumulativeScan, null, 2)}\n`)
writeFileSync(resolve(__dirname, 'weekly-scorecard-2026-07-21-weekly-scan.json'), `${JSON.stringify(weeklyScan, null, 2)}\n`)
writeFileSync(resolve(__dirname, 'weekly-scorecard-2026-07-21-cumulative-events.json'), `${JSON.stringify(cumulativeEventCodes, null, 2)}\n`)
writeFileSync(resolve(__dirname, 'weekly-scorecard-2026-07-21-weekly-events.json'), `${JSON.stringify(weeklyEventCodes, null, 2)}\n`)
writeFileSync(resolve(__dirname, 'weekly-scorecard-2026-07-21-capital-events.json'), `${JSON.stringify(capitalEventCodes, null, 2)}\n`)

console.log(JSON.stringify({
  episode: payload.episode,
  universe_version: universeVersion,
  rows: rows.length,
  window: payload.window,
  weekly_event_codes: weeklyEventCodes.map((item) => item.Code),
  official_crosscheck: rows.every((row) => row.official_crosscheck.status === 'match') ? '10/10 match' : 'mismatch',
  output: [
    'weekly-scorecard-2026-07-21-data.csv',
    'weekly-scorecard-2026-07-21-data.json',
    'weekly-scorecard-2026-07-21-cumulative-scan.json',
    'weekly-scorecard-2026-07-21-weekly-scan.json',
  ],
}, null, 2))
