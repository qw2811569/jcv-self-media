#!/usr/bin/env node
// 每週對帳單資料管線
// - 只用 --episode 決定集目錄與 payload identity
// - 週起點接前一份已釘住 scorecard artifact 的截止日；期末取兩市最新共同官方收盤，
//   但不超過週起點 + 7 日。尚未走完整週時明標 partial，重跑同一指令會自然前進。
// - --week-start / --end 只供歷史 full-window 重跑，且必須通過 continuity 與 +7 日斷言
// - 追蹤池檔數不寫死；已結算退出另列，不混入 active 分母

import fs from 'node:fs'
import path from 'node:path'

import {
  addCalendarDays,
  assertIsoDate,
  dateLabel,
  episodeContext,
  loadScorecardData,
  outputDirectory,
  parseValueArgs,
  podcastDir,
  scorecardDataFiles,
} from './lib/episode-artifacts.mjs'

const usage = [
  '用法：node tools/collect-weekly-scorecard.mjs --episode ep41',
  '      [--week-start YYYY-MM-DD --end YYYY-MM-DD] [--out-dir <dir>]',
].join('\n')

let cli
let episode
try {
  cli = parseValueArgs(process.argv.slice(2), ['--episode', '--week-start', '--end', '--out-dir'])
  if (!cli.episode) throw new Error('缺 --episode')
  if (Boolean(cli['week-start']) !== Boolean(cli.end)) {
    throw new Error('--week-start 與 --end 必須一起給；不可只覆寫半個視窗')
  }
  episode = episodeContext(cli.episode)
} catch (error) {
  console.error(`${error.message}\n${usage}`)
  process.exit(2)
}

const universePath = path.join(podcastDir, '../../podcast/tracking-universe.md')
const envPath = path.resolve(podcastDir, '../../../.env.local')
const outDir = outputDirectory(cli['out-dir'], episode)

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

function compactDate(date) {
  return date.replaceAll('-', '')
}

function taipeiToday() {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Taipei',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date())
  const get = (type) => parts.find((part) => part.type === type)?.value
  return `${get('year')}-${get('month')}-${get('day')}`
}

function parseUniverse(markdown) {
  const rows = []
  for (const line of markdown.split(/\r?\n/)) {
    if (!/^\|\s*\d+\s*\|\s*\d{4}\s*\|/.test(line)) continue
    const cells = line.split('|').slice(1, -1).map((cell) => cell.trim())
    // 這是欄位數，不是 roster 大小；必須保留 exact 10。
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
      added_date: assertIsoDate(addedDate, `${code} added_date`),
    })
  }
  if (rows.length === 0) throw new Error('權威池解析到 0 檔——表格格式可能壞了')
  if (new Set(rows.map((row) => row.code)).size !== rows.length) throw new Error('權威池代碼重複')
  return rows.sort((left, right) => left.index - right.index)
}

function parseUniverseVersion(markdown) {
  const match = markdown.match(/^universe_version:\s*(\S+)\s*$/m)
  if (!match) throw new Error('tracking-universe 缺 universe_version')
  return match[1]
}

function earlierEpisodeContexts() {
  return fs.readdirSync(podcastDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && /^ep[1-9]\d*$/.test(entry.name))
    .map((entry) => episodeContext(entry.name))
    .filter((context) => context.number < episode.number)
    .sort((left, right) => right.number - left.number)
}

function priorScorecardSnapshot() {
  const priorEpisode = earlierEpisodeContexts()
    .find((context) => scorecardDataFiles(context.dir).length > 0)
  if (!priorEpisode) return null
  const snapshot = loadScorecardData(priorEpisode)
  const expectedEnd = addCalendarDays(snapshot.data.window.week_start, 7)
  if (snapshot.data.window.end !== expectedEnd) {
    throw new Error(
      `${priorEpisode.label} 前一份 scorecard 不是完整 7 日窗：` +
      `${snapshot.data.window.week_start} → ${snapshot.data.window.end}（預期 ${expectedEnd}）；` +
      '不得拿 partial snapshot 當下一期起點'
    )
  }
  return { episode: priorEpisode, snapshot }
}

function bootstrapWeekStart() {
  const prior = priorScorecardSnapshot()
  if (prior) return { weekStart: prior.snapshot.data.window.end, prior }

  // EP39 之前只有 CSV/HTML，沒有 JSON。歷史 bootstrap 只准沿用本集已釘住的 JSON，
  // 不從檔名或集號猜日期。
  if (scorecardDataFiles(episode.dir).length > 0) {
    const own = loadScorecardData(episode)
    return { weekStart: own.data.window.week_start, prior: null }
  }
  throw new Error(`${episode.label} 找不到前一份完整 scorecard JSON，也沒有本集釘住視窗`)
}

// 從上一集的卡爬出它印了什麼 marker。**這不是資料來源**，是交叉見證：
// 拿來跟 ledger 在同一個截止日的解析結果對帳，不一致就 throw（見 resolveMarkers）。
// 回傳 null 代表沒有可比對的前卡（例如第一集），此時跳過對帳。
function previousCardMarkers() {
  const priorEpisode = earlierEpisodeContexts().find((context) => (
    fs.readdirSync(context.dir)
      .some((name) => /^EP\d+-每週對帳單-\d{4}-\d{2}-\d{2}\.html$/.test(name))
  ))
  if (!priorEpisode) return null
  const htmlNames = fs.readdirSync(priorEpisode.dir)
    .filter((name) => /^EP\d+-每週對帳單-\d{4}-\d{2}-\d{2}\.html$/.test(name))
    .sort()
  if (!htmlNames.length) return null
  const cardName = htmlNames.at(-1)
  const cardDate = cardName.match(/(\d{4}-\d{2}-\d{2})\.html$/)[1]
  const cardPath = path.join(priorEpisode.dir, cardName)
  const html = fs.readFileSync(cardPath, 'utf8')
  const markers = new Map()

  // 只認整列 block 內的 marker。舊版還有一段「以股號為中心取前 250／後 500 字元」的
  // fallback，那會把隔壁列的已下車貼到本列頭上（利益揭露標到別檔）——已刪除，不補回來。
  const rowRe = /<div class="tr[^"]*"[^>]*data-code="(\d{4})"[^>]*>([\s\S]*?)(?=<div class="tr|<\/section>)/g
  let matched = 0
  for (const match of html.matchAll(rowRe)) {
    matched += 1
    if (/marker exit/.test(match[2])) markers.set(match[1], '已下車')
    else if (/marker hold/.test(match[2])) markers.set(match[1], '持倉')
  }
  if (!matched) {
    throw new Error(
      `${cardName} 一列都解析不出來（結構可能改過）；` +
      '拒絕當成「前卡沒有任何 marker」通過，否則揭露漂掉不會有人知道'
    )
  }
  return { markers, cardPath, cardDate, cardName }
}

const disclosureLedgerPath = path.join(podcastDir, 'holdings-disclosure-ledger.json')

function loadDisclosureLedger() {
  const raw = JSON.parse(fs.readFileSync(disclosureLedgerPath, 'utf8'))
  const allowed = new Set(raw.states ?? [])
  if (!allowed.size) throw new Error('holdings-disclosure-ledger 缺 states')
  if (!Array.isArray(raw.events) || !raw.events.length) {
    throw new Error('holdings-disclosure-ledger 缺 events')
  }
  raw.events.forEach((event, index) => {
    for (const field of ['code', 'state', 'effective_date', 'episode', 'source']) {
      if (!event[field]) throw new Error(`holdings-disclosure-ledger events[${index}] 缺 ${field}`)
    }
    if (!/^\d{4}$/.test(event.code)) {
      throw new Error(`holdings-disclosure-ledger events[${index}] code 不是四位數字：${event.code}`)
    }
    if (!allowed.has(event.state)) {
      throw new Error(
        `holdings-disclosure-ledger events[${index}] state「${event.state}」不在 ${[...allowed].join('／')}`
      )
    }
    assertIsoDate(event.effective_date, `holdings-disclosure-ledger events[${index}].effective_date`)
  })
  return raw.events
}

// 某檔在 asOf 當期的狀態 = 所有 effective_date <= asOf 的事件中日期最大的那筆；
// 同日多筆取檔案順序較後者（append-only，後寫的是更新的揭露）。
function resolveMarkers(events, asOf) {
  const latest = new Map()
  events.forEach((event, index) => {
    if (event.effective_date > asOf) return
    const held = latest.get(event.code)
    if (held && (held.effective_date > event.effective_date
      || (held.effective_date === event.effective_date && held.index > index))) return
    latest.set(event.code, { ...event, index })
  })
  return new Map([...latest].map(([code, event]) => [code, event.state]))
}

// ledger 是權威，前卡是見證。兩邊在「前卡自己的截止日」上必須一致。
// 不一致有兩種可能，都必須擋下來：ledger 漏記了某次揭露，或有人手改了卡繞過 ledger。
function assertLedgerMatchesPriorCard(events, prior) {
  if (!prior) return
  const expected = resolveMarkers(events, prior.cardDate)
  const codes = [...new Set([...expected.keys(), ...prior.markers.keys()])].sort()
  const diffs = codes
    .filter((code) => (expected.get(code) ?? '無') !== (prior.markers.get(code) ?? '無'))
    .map((code) => `${code}：ledger=${expected.get(code) ?? '無'}／${prior.cardName}=${prior.markers.get(code) ?? '無'}`)
  if (diffs.length) {
    throw new Error(
      `揭露 ledger 與前一張卡在 ${dateLabel(prior.cardDate)} 對不上：\n  ${diffs.join('\n  ')}\n` +
      `修法：確認事實後往 ${path.relative(podcastDir, disclosureLedgerPath)} append 事件（不要改卡）`
    )
  }
}

function groupFor(row) {
  if (row.source.includes('A 級') || row.source.includes('A級')) {
    return {
      key: 'a-grade',
      title: '下半年 A 級',
      post_date: '2026-05-28',
      source_label: '來源：下半年 A 級飆股',
    }
  }
  if (row.source.includes('真重疊')) {
    return {
      key: 'overlap',
      title: 'NVIDIA / AMD 真重疊',
      post_date: '2026-05-25',
      source_label: '來源：來台投資供應鏈交集',
    }
  }
  return {
    key: 'guc-chain',
    title: '創意供應鏈 / 創意圖卡',
    post_date: '2026-05-23',
    source_label: '來源：創意 ASIC 供應鏈',
  }
}

function readToken() {
  const raw = fs.readFileSync(envPath, 'utf8')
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

const officialCache = new Map()

async function officialDaily(date) {
  if (officialCache.has(date)) return officialCache.get(date)
  const pending = (async () => {
    const twseUrl = `https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=${compactDate(date)}&type=ALLBUT0999&response=json`
    const tpexUrl = `https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes?date=${encodeURIComponent(date.replaceAll('-', '/'))}&response=json`
    const [twseBody, tpexBody] = await Promise.all([fetchJson(twseUrl), fetchJson(tpexUrl)])
    const twseTable = twseBody.tables?.find((table) => String(table.title ?? '').includes('每日收盤行情'))
    const tpexTable = tpexBody.tables?.find((table) => String(table.title ?? '').includes('上櫃股票行情'))
    if (!twseTable?.data?.length) throw new Error(`TWSE MI_INDEX ${dateLabel(date)} 無每日收盤行情`)
    if (!tpexTable?.data?.length) throw new Error(`TPEx dailyQuotes ${dateLabel(date)} 無上櫃股票行情`)

    const map = new Map()
    for (const row of twseTable.data) {
      const code = String(row[0] ?? '').trim()
      if (!/^\d{4}$/.test(code)) continue
      map.set(code, {
        market: 'TWSE',
        name: String(row[1]).trim(),
        open: number(row[5]),
        close: number(row[8]),
        dataset: TWSE_DATASET,
      })
    }
    for (const row of tpexTable.data) {
      const code = String(row[0] ?? '').trim()
      if (!/^\d{4}$/.test(code)) continue
      map.set(code, {
        market: 'TPEX',
        name: String(row[1]).trim(),
        open: number(row[4]),
        close: number(row[2]),
        dataset: TPEX_DATASET,
      })
    }
    return map
  })()
  officialCache.set(date, pending)
  return pending
}

async function latestCommonOfficialDate(notAfter) {
  const misses = []
  for (let offset = 0; offset <= 10; offset += 1) {
    const candidate = addCalendarDays(notAfter, -offset)
    try {
      await officialDaily(candidate)
      return candidate
    } catch (error) {
      misses.push(`${dateLabel(candidate)}：${error.message}`)
    }
  }
  throw new Error(`近 11 個日曆日找不到兩市共同官方收盤：\n${misses.join('\n')}`)
}

function findExactPrice(prices, date, field, code) {
  const row = prices.find((item) => item.date === date)
  const value = number(row?.[field])
  if (!row || value == null) throw new Error(`${code} 缺 ${dateLabel(date)} ${field}`)
  return { row, value }
}

function officialCashDividend(policy) {
  return [
    '股東配發-盈餘分配之現金股利(元/股)',
    '股東配發-法定盈餘公積發放之現金(元/股)',
    '股東配發-資本公積發放之現金(元/股)',
  ].reduce((sum, field) => sum + (number(policy[field]) ?? 0), 0)
}

function candidateDividendYears(isoDate) {
  const year = Number(isoDate.slice(0, 4))
  return [String(year - 1911), String(year - 1912)]
}

function resolveOfficialDividend(event, officialPolicies) {
  const rightsValue = number(event.stock_and_cache_dividend)
  if (rightsValue == null || rightsValue < 0) throw new Error(`${event.stock_id} ${dateLabel(event.date)} 權息值無法解析`)
  const rocYears = candidateDividendYears(event.date)
  const candidates = officialPolicies
    .filter((policy) => String(policy['公司代號']).trim() === String(event.stock_id))
    .filter((policy) => rocYears.includes(String(policy['股利年度']).trim()))
    .map((policy) => ({ policy, cash: officialCashDividend(policy) }))
    .filter((item) => item.cash > 0)
    .sort((left, right) => {
      const amountDiff = Math.abs(left.cash - rightsValue) - Math.abs(right.cash - rightsValue)
      if (amountDiff !== 0) return amountDiff
      return Number(right.policy['股利年度']) - Number(left.policy['股利年度'])
    })
  const best = candidates[0]
  if (!best) {
    throw new Error(`${event.stock_id} ${dateLabel(event.date)} 找不到 TWSE t187ap45_L 現金股利列（查 ${rocYears.join('／')} 年）`)
  }
  if (Math.abs(best.cash - rightsValue) > 0.5) {
    throw new Error(`${event.stock_id} ${dateLabel(event.date)} FinMind 權息值=${rightsValue} 與官方現金股利=${best.cash} 差距過大`)
  }
  return { rightsValue, cashDividend: best.cash, policy: best.policy }
}

function classifyDividendEvent(event, prices, officialPolicies) {
  const { rightsValue, cashDividend, policy } = resolveOfficialDividend(event, officialPolicies)
  const prior = [...prices].filter((row) => row.date < event.date).sort((left, right) => right.date.localeCompare(left.date))[0]
  const priorClose = number(prior?.close)
  if (!prior || priorClose == null) throw new Error(`${event.stock_id} ${dateLabel(event.date)} 缺除權息前一交易日收盤`)
  if (event.stock_or_cache_dividend !== '息') {
    throw new Error(`${event.stock_id} ${dateLabel(event.date)} 是「${event.stock_or_cache_dividend}」事件，現行管線不硬算，需人工處理`)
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
  for (const event of [...events].sort((left, right) => left.date.localeCompare(right.date))) {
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
    return_basis: events.length ? 'total_return_adjusted' : 'raw_no_action',
    corporate_action_flag: events.length > 0,
    corporate_action_types: [...new Set(events.map((event) => event.type))],
    adjustment_method: events.length ? 'cash_addback_total_return' : 'none',
    return_status: 'ok',
  }
}

function scanRow(row, period, sourceTrace, endDate) {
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
    subscription_ratio: null,
    close_start: period.close_start,
    close_end: period.close_end,
    requested_end: endDate,
    resolved_end: endDate,
    trading_days_used: period.trading_days_used,
    source_trace: sourceTrace,
  }
}

function parseExitedRows(universeText, weekStartDate, endDate) {
  const lines = universeText.split(/\r?\n/)
  const headerIndex = lines.findIndex(
    (line) => line.startsWith('|') && line.includes('結算日') && line.includes('最終報酬')
  )
  if (headerIndex === -1) return []

  const exited = []
  for (let index = headerIndex + 2; index < lines.length; index += 1) {
    const line = lines[index]
    if (!line.startsWith('|')) break
    const cells = line.split('|').slice(1, -1).map((cell) => cell.trim())
    if (cells.length < 8 || !/^[0-9]{4,5}$/.test(cells[0])) continue
    const settledOn = assertIsoDate(cells[4], `${cells[0]} 結算日`)
    if (!(settledOn >= weekStartDate && settledOn <= endDate)) continue
    const entryBasis = number(cells[5])
    const exitClose = number(cells[6])
    const finalReturn = number(String(cells[7]).replace('%', ''))
    if (entryBasis == null || exitClose == null || finalReturn == null) {
      throw new Error(`${cells[0]} 已結算退出列的進場／結算／報酬無法解析`)
    }
    exited.push({
      code: cells[0],
      name: cells[1],
      source: cells[2],
      added_date: assertIsoDate(cells[3], `${cells[0]} 加入日`),
      settled_on: settledOn,
      settled_on_label: dateLabel(settledOn),
      entry_basis_raw: entryBasis,
      exit_close_raw: exitClose,
      final_return_pct: finalReturn,
      removal_rationale: cells[8] ?? '',
      // 卡面用的短理由。removal_rationale 是內部全文（含 signal_score、tier 術語、markdown），
      // 印上卡沒人看得懂；短理由另立一欄，缺了就不印，不從全文硬截。
      removal_summary: stripMarkdown(cells[9] ?? ''),
    })
  }
  return exited
}

function csvCell(value) {
  const string = value == null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value)
  return `"${string.replaceAll('"', '""')}"`
}

const universeMarkdown = fs.readFileSync(universePath, 'utf8')
const universe = parseUniverse(universeMarkdown)
const universeVersion = parseUniverseVersion(universeMarkdown)
const disclosureEvents = loadDisclosureLedger()
const priorCard = previousCardMarkers()
assertLedgerMatchesPriorCard(disclosureEvents, priorCard)
const token = readToken()

const bootstrap = bootstrapWeekStart()
const expectedWeekStart = bootstrap.weekStart
let weekStartDate
let endDate
let latestOfficialDate = null

try {
  if (cli['week-start']) {
    weekStartDate = assertIsoDate(cli['week-start'], '--week-start')
    endDate = assertIsoDate(cli.end, '--end')
    if (weekStartDate !== expectedWeekStart) {
      throw new Error(
        `--week-start ${dateLabel(weekStartDate)} 不等於前一期釘住截止 ${dateLabel(expectedWeekStart)}`
      )
    }
    const expectedEnd = addCalendarDays(weekStartDate, 7)
    if (endDate !== expectedEnd) {
      throw new Error(`歷史手填窗只接受完整 7 日：--end 應為 ${dateLabel(expectedEnd)}，實為 ${dateLabel(endDate)}`)
    }
  } else {
    weekStartDate = expectedWeekStart
    latestOfficialDate = await latestCommonOfficialDate(taipeiToday())
    const fullEnd = addCalendarDays(weekStartDate, 7)
    endDate = latestOfficialDate < fullEnd ? latestOfficialDate : fullEnd
  }
  if (endDate <= weekStartDate) {
    throw new Error(`期末 ${dateLabel(endDate)} 必須晚於週起點 ${dateLabel(weekStartDate)}`)
  }
  await officialDaily(endDate)
  await officialDaily(weekStartDate)
} catch (error) {
  console.error(`視窗解析失敗：${error.message}\n${usage}`)
  process.exit(2)
}

// marker 要用本期截止日解析，所以排在視窗定案之後。
const markers = resolveMarkers(disclosureEvents, endDate)

const expectedFullEnd = addCalendarDays(weekStartDate, 7)
const windowCompleteness = endDate === expectedFullEnd ? 'full' : 'partial'
const queryStart = [...universe.map((row) => row.added_date), weekStartDate].sort()[0]

const rawRows = await Promise.all(universe.map(async (row) => {
  const [prices, dividends] = await Promise.all([
    finmind('TaiwanStockPrice', row.code, queryStart, endDate, token),
    finmind('TaiwanStockDividendResult', row.code, queryStart, endDate, token),
  ])
  return {
    row,
    prices: prices.sort((left, right) => left.date.localeCompare(right.date)),
    dividends,
  }
}))

const officialDividendPolicies = await fetchJson('https://openapi.twse.com.tw/v1/opendata/t187ap45_L')
if (!Array.isArray(officialDividendPolicies) || officialDividendPolicies.length === 0) {
  throw new Error('TWSE t187ap45_L 無股利資料')
}

const startDates = rawRows.map(({ row, prices }) => {
  const first = prices.find((price) => price.date > row.added_date)
  if (!first) throw new Error(`${row.code} 找不到加入日 ${dateLabel(row.added_date)} 後的第一個交易日`)
  return first.date
})
const officialDates = [...new Set([...startDates, weekStartDate, endDate])]
const officialByDate = new Map(await Promise.all(
  officialDates.map(async (date) => [date, await officialDaily(date)])
))

const rows = rawRows.map(({ row, prices, dividends }) => {
  const startRow = prices.find((price) => price.date > row.added_date)
  const startDate = startRow.date
  const startOpen = number(startRow.open)
  const weekStart = findExactPrice(prices, weekStartDate, 'close', row.code)
  const end = findExactPrice(prices, endDate, 'close', row.code)
  if (startOpen == null) throw new Error(`${row.code} ${dateLabel(startDate)} 開盤價無法解析`)

  const officialStart = officialByDate.get(startDate)?.get(row.code)
  const officialWeekStart = officialByDate.get(weekStartDate)?.get(row.code)
  const officialEnd = officialByDate.get(endDate)?.get(row.code)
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
  if (officialEnd.name !== row.name) {
    throw new Error(`${row.code} 名稱不一致：權威池=${row.name}／官方=${officialEnd.name}`)
  }

  const events = dividends
    .filter((event) => event.date > startDate && event.date <= endDate)
    .map((event) => classifyDividendEvent(event, prices, officialDividendPolicies))
  const weekEvents = events.filter((event) => event.date > weekStartDate && event.date <= endDate)
  const cumulative = calculateReturn(startOpen, end.value, events)
  const weekly = calculateReturn(weekStart.value, end.value, weekEvents)
  const officialDataset = officialEnd.dataset
  const sourceTrace = [
    { dataset: FINMIND_PRICE_DATASET, fields: ['open', 'close'], as_of: endDate },
    {
      dataset: FINMIND_DIVIDEND_DATASET,
      fields: ['date', 'stock_and_cache_dividend', 'stock_or_cache_dividend'],
      as_of: endDate,
    },
    {
      dataset: TWSE_DIVIDEND_DATASET,
      fields: [
        '公司代號',
        '股東配發-盈餘分配之現金股利(元/股)',
        '股東配發-法定盈餘公積發放之現金(元/股)',
        '股東配發-資本公積發放之現金(元/股)',
      ],
      as_of: endDate,
      role: 'cash_dividend_amount',
    },
    { dataset: officialDataset, fields: ['name', 'open', 'close'], as_of: endDate, role: 'crosscheck' },
  ]

  return {
    ...row,
    group: groupFor(row),
    discipline_marker: markers.get(row.code) ?? '追蹤',
    start_date: startDate,
    start_date_label: dateLabel(startDate),
    start_open_raw: startOpen,
    week_start_date: weekStartDate,
    week_start_date_label: dateLabel(weekStartDate),
    week_start_close_raw: weekStart.value,
    end_date: endDate,
    end_date_label: dateLabel(endDate),
    end_close_raw: end.value,
    cumulative: {
      ...cumulative,
      close_start: startOpen,
      close_end: end.value,
      trading_days_used: prices.filter((price) => price.date >= startDate && price.date <= endDate).length,
      events,
    },
    weekly: {
      ...weekly,
      close_start: weekStart.value,
      close_end: end.value,
      trading_days_used: prices.filter((price) => price.date >= weekStartDate && price.date <= endDate).length,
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

const exitedThisWeek = parseExitedRows(universeMarkdown, weekStartDate, endDate)
const weeklyEventCodes = rows.filter((row) => row.weekly.corporate_action_flag).map((row) => ({ Code: row.code }))
const cumulativeEventCodes = rows.filter((row) => row.cumulative.corporate_action_flag).map((row) => ({ Code: row.code }))
const capitalEventCodes = []
const generatedAt = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Taipei',
  dateStyle: 'short',
  timeStyle: 'medium',
  hour12: false,
}).format(new Date())

const payload = {
  schema_version: 1,
  episode: episode.label,
  universe: {
    path: 'docs/podcast/tracking-universe.md',
    version: universeVersion,
    count: rows.length,
    codes: rows.map((row) => row.code),
    exited_count: exitedThisWeek.length,
  },
  disclosure: {
    path: 'docs/self-media/podcast/holdings-disclosure-ledger.json',
    resolved_as_of: endDate,
    event_count: disclosureEvents.length,
    // 只列本期真的有標籤的，方便 verify 逐檔對帳；沒標籤的不進來
    markers: Object.fromEntries([...markers].filter(([code]) => rows.some((row) => row.code === code)).sort()),
    crosschecked_against: priorCard
      ? { card: path.relative(podcastDir, priorCard.cardPath), as_of: priorCard.cardDate }
      : null,
  },
  exited_this_week: exitedThisWeek,
  window: {
    cumulative_basis: '加入日後第一個交易日開盤至期末收盤，除權息還原總報酬',
    weekly_basis: '前一期截止收盤至本期截止收盤，除權息還原總報酬',
    week_start: weekStartDate,
    week_start_label: dateLabel(weekStartDate),
    end: endDate,
    end_label: dateLabel(endDate),
    expected_full_end: expectedFullEnd,
    completeness: windowCompleteness,
    resolution: cli.end
      ? 'explicit_full_window_with_continuity_assertion'
      : 'previous_pinned_end_to_latest_common_official_close',
    latest_common_official_close: latestOfficialDate,
  },
  previous_scorecard: bootstrap.prior ? {
    episode: bootstrap.prior.episode.label,
    path: path.relative(podcastDir, bootstrap.prior.snapshot.path),
    pinned_end: bootstrap.prior.snapshot.data.window.end,
  } : null,
  generated_at_asia_taipei: generatedAt,
  sources: [
    FINMIND_PRICE_DATASET,
    FINMIND_DIVIDEND_DATASET,
    TWSE_DATASET,
    TPEX_DATASET,
    TWSE_DIVIDEND_DATASET,
  ],
  event_official_verification: rows.flatMap((row) => row.weekly.events.map((event) => ({
    code: row.code,
    name: row.name,
    event_date: event.date,
    event_date_label: event.date_label,
    cash_dividend_per_share: event.cash_dividend_per_share,
    sources: [FINMIND_DIVIDEND_DATASET, event.amount_source],
  }))),
  rows,
}

const cumulativeScan = {
  meta: {
    episode: episode.label,
    requested_end: endDate,
    resolved_end: endDate,
    as_of_label: dateLabel(endDate),
    scope: 'cumulative_since_added',
  },
  rows: rows.map((row) => scanRow(row, row.cumulative, row.source_trace, endDate)),
}
const weeklyScan = {
  meta: {
    episode: episode.label,
    requested_end: endDate,
    resolved_end: endDate,
    as_of_label: dateLabel(endDate),
    scope: 'weekly_close_to_close',
  },
  rows: rows.map((row) => scanRow(row, row.weekly, row.source_trace, endDate)),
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
  const weeklyEvent = row.weekly.events
    .map((event) => `${event.date_label} ${event.type_label} ${event.cash_dividend_per_share}元`)
    .join('；')
  const weeklyYield = row.weekly.events.map((event) => event.event_yield_pct.toFixed(2)).join('；')
  return [
    row.code, row.name, row.added_date, row.start_date, row.start_open_raw.toFixed(4),
    row.week_start_date, row.week_start_close_raw.toFixed(4), row.end_date, row.end_close_raw.toFixed(4),
    row.cumulative.cash_dividend_per_share.toFixed(4),
    row.cumulative.display_return_pct.toFixed(2),
    row.cumulative.debug_raw_return_pct.toFixed(6),
    row.weekly.cash_dividend_per_share.toFixed(4),
    row.weekly.display_return_pct.toFixed(2),
    row.weekly.debug_raw_return_pct.toFixed(6),
    weeklyEvent, weeklyYield, row.status, row.status_label, row.discipline_marker,
    row.group.title, row.source, `${row.official_crosscheck.dataset}:match`,
  ]
})

const prefix = `weekly-scorecard-${endDate}`
const outputNames = [
  `${prefix}-data.csv`,
  `${prefix}-data.json`,
  `${prefix}-cumulative-scan.json`,
  `${prefix}-weekly-scan.json`,
  `${prefix}-cumulative-events.json`,
  `${prefix}-weekly-events.json`,
  `${prefix}-capital-events.json`,
]
fs.mkdirSync(outDir, { recursive: true })
fs.writeFileSync(path.join(outDir, outputNames[0]), `${[csvHeaders, ...csvRows].map((line) => line.map(csvCell).join(',')).join('\n')}\n`)
fs.writeFileSync(path.join(outDir, outputNames[1]), `${JSON.stringify(payload, null, 2)}\n`)
fs.writeFileSync(path.join(outDir, outputNames[2]), `${JSON.stringify(cumulativeScan, null, 2)}\n`)
fs.writeFileSync(path.join(outDir, outputNames[3]), `${JSON.stringify(weeklyScan, null, 2)}\n`)
fs.writeFileSync(path.join(outDir, outputNames[4]), `${JSON.stringify(cumulativeEventCodes, null, 2)}\n`)
fs.writeFileSync(path.join(outDir, outputNames[5]), `${JSON.stringify(weeklyEventCodes, null, 2)}\n`)
fs.writeFileSync(path.join(outDir, outputNames[6]), `${JSON.stringify(capitalEventCodes, null, 2)}\n`)

console.log(JSON.stringify({
  episode: payload.episode,
  universe_version: universeVersion,
  active_rows: rows.length,
  exited_this_week: exitedThisWeek.map((row) => `${row.code} ${row.name} ${row.final_return_pct}%`),
  window: payload.window,
  weekly_event_codes: weeklyEventCodes.map((item) => item.Code),
  official_crosscheck: `${rows.length}/${rows.length} match`,
  output_dir: outDir,
  output: outputNames,
}, null, 2))
