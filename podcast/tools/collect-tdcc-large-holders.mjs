#!/usr/bin/env node

import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'

const DEFAULT_OFFICIAL_URL = 'https://www.tdcc.com.tw/portal/zh/smWeb/qryStock'
const DEFAULT_SECONDARY_URL_TEMPLATE = 'https://www.twsthr.info/StockHolders.aspx?STOCK={stock_id}'
const LEVELS = ['12', '13', '14', '15']
const SECONDARY_TOLERANCE_PP = 0.02
const DEFAULT_DELAY_MS = 350

function usage() {
  return [
    '用法：node tools/collect-tdcc-large-holders.mjs \\',
    '  --episode ep<N> --stock <代號>:<名稱> [--stock <代號>:<名稱> ...] \\',
    '  --start YYYY-MM-DD --end YYYY-MM-DD --output <path> [--crosscheck-twsthr]',
    '',
    '範例：',
    '  node tools/collect-tdcc-large-holders.mjs --episode ep50 \\',
    '    --stock 3037:欣興 --stock 8046:南電 --stock 3189:景碩 \\',
    '    --start 2026-08-21 --end 2026-08-28 \\',
    '    --output ep50/tdcc-large-holder-evidence.json --crosscheck-twsthr',
    '',
    '每個 --stock 都視為同一層 peer set。任一股票、任一期、級距 12–15、',
    '日期或第二源交叉比對失敗時，不會發布部分 output。',
  ].join('\n')
}

function ensure(condition, message) {
  if (!condition) throw new Error(message)
}

export function sha256Bytes(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

function decodeHtmlEntities(value) {
  return String(value)
    .replace(/&nbsp;|&#160;/giu, ' ')
    .replace(/&amp;/giu, '&')
    .replace(/&lt;/giu, '<')
    .replace(/&gt;/giu, '>')
    .replace(/&quot;/giu, '"')
    .replace(/&#0*39;|&apos;/giu, "'")
    .replace(/&#x([0-9a-f]+);/giu, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#([0-9]+);/gu, (_, decimal) => String.fromCodePoint(Number.parseInt(decimal, 10)))
}

function stripHtml(value) {
  return decodeHtmlEntities(String(value)
    .replace(/<script\b[\s\S]*?<\/script>/giu, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/giu, ' ')
    .replace(/<br\s*\/?\s*>/giu, ' ')
    .replace(/<[^>]*>/gu, ' '))
    .replace(/\s+/gu, ' ')
    .trim()
}

function htmlAttributes(tag) {
  const attributes = {}
  for (const match of tag.matchAll(/([:\w-]+)\s*=\s*(["'])([\s\S]*?)\2/gu)) {
    attributes[match[1].toLowerCase()] = decodeHtmlEntities(match[3])
  }
  return attributes
}

function inputValue(html, name) {
  for (const match of html.matchAll(/<input\b[^>]*>/giu)) {
    const attributes = htmlAttributes(match[0])
    if (attributes.name === name) return attributes.value ?? ''
  }
  return null
}

function optionValues(html) {
  const values = []
  for (const match of html.matchAll(/<option\b[^>]*>/giu)) {
    const value = htmlAttributes(match[0]).value
    if (/^\d{8}$/u.test(String(value ?? ''))) values.push(value)
  }
  return values
}

function selectedOptionValue(html) {
  for (const match of html.matchAll(/<option\b[^>]*>/giu)) {
    if (!/\bselected\b/iu.test(match[0])) continue
    const value = htmlAttributes(match[0]).value
    if (/^\d{8}$/u.test(String(value ?? ''))) return value
  }
  return null
}

function tableFragments(html) {
  const fragments = []
  for (const opening of html.matchAll(/<table\b[^>]*>/giu)) {
    const tagPattern = /<\/?table\b[^>]*>/giu
    tagPattern.lastIndex = opening.index + opening[0].length
    let depth = 1
    for (let tag = tagPattern.exec(html); tag; tag = tagPattern.exec(html)) {
      depth += /^<\/table\b/iu.test(tag[0]) ? -1 : 1
      if (depth !== 0) continue
      fragments.push(html.slice(opening.index, tag.index + tag[0].length))
      break
    }
  }
  return fragments
}

function tableRows(table) {
  // twsthr.info 的歷史表實際以 `<tr/>` 結束資料列；瀏覽器會容錯，
  // collector 必須先正規化，否則只能讀到表頭卻誤以為日期不存在。
  const normalized = table.replace(/<tr\s*\/>/giu, '</tr>')
  return [...normalized.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/giu)].map((row) => (
    [...row[1].matchAll(/<(?:td|th)\b[^>]*>([\s\S]*?)<\/(?:td|th)>/giu)]
      .map((cell) => stripHtml(cell[1]))
  ))
}

function finiteNumber(value, label) {
  const normalized = String(value).replace(/,/gu, '').replace(/%/gu, '').trim()
  ensure(/^-?\d+(?:\.\d+)?$/u.test(normalized), `${label} 不是可解析數字：${String(value)}`)
  const parsed = Number(normalized)
  ensure(Number.isFinite(parsed), `${label} 不是有限數字`)
  return parsed
}

function round2(value) {
  return Number(Number(value).toFixed(2))
}

function compactDate(isoDate) {
  return isoDate.replaceAll('-', '')
}

export function parseFullDate(value, label = '日期') {
  ensure(/^\d{4}-\d{2}-\d{2}$/u.test(String(value ?? '')), `${label} 必須是完整 YYYY-MM-DD：${String(value)}`)
  const [year, month, day] = value.split('-').map(Number)
  const parsed = new Date(Date.UTC(year, month - 1, day))
  ensure(
    parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day,
    `${label} 不是有效日曆日期：${value}`,
  )
  return parsed
}

export function dateLabel(value) {
  const parsed = parseFullDate(value)
  const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'UTC' }).format(parsed)
  return `${value}(${weekday})`
}

function taipeiTimestamp(now = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Taipei',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now).filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]))
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}+08:00`
}

function normalizeEpisode(value) {
  const match = String(value ?? '').trim().match(/^(?:ep)?(\d+)$/iu)
  ensure(match && Number(match[1]) > 0, `--episode 不合法：${String(value)}`)
  return `EP${Number(match[1])}`
}

function normalizeSecurityName(value) {
  return String(value ?? '').replace(/\s+/gu, '').trim()
}

function parseStock(value) {
  const match = String(value ?? '').match(/^(\d{4}):(.+)$/u)
  ensure(match, `--stock 必須是四碼代號:名稱：${String(value)}`)
  const stock = { stock_id: match[1], name: match[2].trim() }
  ensure(normalizeSecurityName(stock.name).length > 0, `--stock ${stock.stock_id} 缺名稱`)
  return stock
}

export function parseArgs(argv) {
  const options = { stocks: [], crosscheckTwsthr: false, delayMs: DEFAULT_DELAY_MS }
  const valueFlags = new Set(['--episode', '--stock', '--start', '--end', '--output', '--delay-ms'])
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index]
    if (flag === '--help' || flag === '-h') return { help: true }
    if (flag === '--crosscheck-twsthr') {
      options.crosscheckTwsthr = true
      continue
    }
    ensure(valueFlags.has(flag), `未知參數：${flag}\n${usage()}`)
    ensure(argv[index + 1] !== undefined, `${flag} 缺值\n${usage()}`)
    const value = argv[++index]
    if (flag === '--episode') options.episode = normalizeEpisode(value)
    if (flag === '--stock') options.stocks.push(parseStock(value))
    if (flag === '--start') options.start = value
    if (flag === '--end') options.end = value
    if (flag === '--output') options.output = path.resolve(value)
    if (flag === '--delay-ms') {
      ensure(/^\d+$/u.test(value), `--delay-ms 必須是非負整數：${value}`)
      options.delayMs = Number(value)
    }
  }

  ensure(options.episode, `缺 --episode\n${usage()}`)
  ensure(options.stocks.length > 0, `至少需要一個 --stock\n${usage()}`)
  ensure(options.output, `缺 --output\n${usage()}`)
  const startDate = parseFullDate(options.start, '--start')
  const endDate = parseFullDate(options.end, '--end')
  ensure(startDate < endDate, `--start 必須早於 --end：${options.start} → ${options.end}`)
  const ids = options.stocks.map((stock) => stock.stock_id)
  ensure(new Set(ids).size === ids.length, `同層 peer set 有重複代號：${ids.join(', ')}`)
  return options
}

function parseOfficialIdentity(html) {
  const stockIdMatch = html.match(/證券代號[：:]\s*([0-9A-Za-z]+)/u)
  ensure(stockIdMatch, 'TDCC 官方回應缺證券代號')
  const tail = html.slice(stockIdMatch.index)
  const nameMatch = tail.match(/證券名稱[：:]\s*([^<\r\n]+)/u)
  ensure(nameMatch, `TDCC 官方回應 ${stockIdMatch[1]} 缺證券名稱`)
  return { stock_id: stockIdMatch[1].trim(), name: decodeHtmlEntities(nameMatch[1]).trim() }
}

function parseOfficialDisplayDate(html) {
  const match = html.match(/資料日期[：:]\s*(\d{2,3})年\s*(\d{1,2})月\s*(\d{1,2})日/u)
  ensure(match, 'TDCC 官方回應缺結果資料日期')
  const year = Number(match[1]) + 1911
  const date = `${String(year).padStart(4, '0')}-${String(Number(match[2])).padStart(2, '0')}-${String(Number(match[3])).padStart(2, '0')}`
  parseFullDate(date, 'TDCC 官方結果資料日期')
  return date
}

export function parseOfficialObservation(html, { stockId, name, date }) {
  const identity = parseOfficialIdentity(html)
  ensure(identity.stock_id === stockId, `TDCC 官方回應代號錯置：要求 ${stockId}，回傳 ${identity.stock_id}`)
  ensure(
    normalizeSecurityName(identity.name) === normalizeSecurityName(name),
    `TDCC 官方回應名稱錯置：${stockId} 要求「${name}」，回傳「${identity.name}」`,
  )
  const displayDate = parseOfficialDisplayDate(html)
  ensure(displayDate === date, `TDCC 官方回應日期錯置：要求 ${dateLabel(date)}，回傳 ${dateLabel(displayDate)}`)
  ensure(selectedOptionValue(html) === compactDate(date), `TDCC 官方回應 selected 日期不是 ${dateLabel(date)}`)

  const matchingTables = tableFragments(html).filter((table) => {
    const text = stripHtml(table)
    return text.includes('持股/單位數分級') && text.includes('占集保庫存數比例')
  })
  ensure(matchingTables.length === 1, `TDCC 官方回應 ${stockId} ${dateLabel(date)} 結果表數量應為 1，實際 ${matchingTables.length}`)
  const rows = tableRows(matchingTables[0])
  const byLevel = new Map()
  for (const cells of rows) {
    if (!LEVELS.includes(cells[0])) continue
    ensure(cells.length >= 5, `TDCC ${stockId} ${dateLabel(date)} 級距 ${cells[0]} 欄位不完整`)
    ensure(!byLevel.has(cells[0]), `TDCC ${stockId} ${dateLabel(date)} 級距 ${cells[0]} 重複`)
    const percentage = finiteNumber(cells[4], `TDCC ${stockId} ${dateLabel(date)} 級距 ${cells[0]} 比例`)
    ensure(percentage >= 0 && percentage <= 100, `TDCC ${stockId} ${dateLabel(date)} 級距 ${cells[0]} 比例越界`)
    byLevel.set(cells[0], percentage)
  }
  ensure(LEVELS.every((level) => byLevel.has(level)), `TDCC ${stockId} ${dateLabel(date)} 級距 12–15 不完整`)

  // 有「差異數調整」時合計會落在第 17 列，沒有時通常是第 16 列；
  // 不綁序號，只接受唯一「合計」且比例必須精確為 100.00%。
  const totalRows = rows.filter((cells) => /合\s*計/u.test(cells[1] ?? ''))
  ensure(totalRows.length === 1 && totalRows[0].length >= 5, `TDCC ${stockId} ${dateLabel(date)} 缺唯一總計列`)
  const totalPct = finiteNumber(totalRows[0][4], `TDCC ${stockId} ${dateLabel(date)} 總計比例`)
  ensure(Math.abs(totalPct - 100) < 0.001, `TDCC ${stockId} ${dateLabel(date)} 總計不是 100.00%：${totalPct}`)

  const levelPct = Object.fromEntries(LEVELS.map((level) => [level, byLevel.get(level)]))
  const computed = round2(LEVELS.reduce((sum, level) => sum + levelPct[level], 0))
  ensure(computed >= 0 && computed <= 100, `TDCC ${stockId} ${dateLabel(date)} 級距 12–15 加總越界：${computed}`)
  return {
    official_name: identity.name,
    level_pct: levelPct,
    computed_large_holder_pct: computed,
  }
}

export function parseTwsthrLargeHolderPercentages(html, { stockId, name, dates }) {
  const pageText = stripHtml(html)
  ensure(
    pageText.includes(`${stockId} ${name}`) || pageText.includes(`${stockId}${name}`),
    `twsthr.info 回應無法確認 ${stockId} ${name}`,
  )
  const matchingTables = tableFragments(html).filter((table) => {
    const opening = table.match(/^<table\b[^>]*>/iu)?.[0] ?? ''
    if (String(htmlAttributes(opening).id ?? '').toLowerCase() !== 'details') return false
    const text = stripHtml(table)
    return text.includes('資料日期') && text.includes('400張') && text.includes('大股東') && text.includes('持有百分比')
  })
  ensure(matchingTables.length === 1, `twsthr.info ${stockId} 大戶彙總表數量應為 1，實際 ${matchingTables.length}`)
  const rows = tableRows(matchingTables[0])
  const header = rows.find((cells) => cells.includes('資料日期') && cells.some((cell) => (
    cell.includes('400張') && cell.includes('大股東') && cell.includes('持有百分比')
  )))
  ensure(header, `twsthr.info ${stockId} 缺大戶彙總表頭`)
  const dateIndex = header.findIndex((cell) => cell === '資料日期')
  const pctIndex = header.findIndex((cell) => cell.includes('400張') && cell.includes('大股東') && cell.includes('持有百分比'))
  ensure(dateIndex >= 0 && pctIndex >= 0, `twsthr.info ${stockId} 無法定位日期／大戶百分比欄`)

  const result = {}
  for (const date of dates) {
    const compact = compactDate(date)
    const matches = rows.filter((cells) => String(cells[dateIndex] ?? '').replace(/\s+/gu, '') === compact)
    ensure(matches.length === 1, `twsthr.info ${stockId} ${dateLabel(date)} 應有唯一資料列，實際 ${matches.length}`)
    const percentage = finiteNumber(matches[0][pctIndex], `twsthr.info ${stockId} ${dateLabel(date)} 大戶比例`)
    ensure(percentage >= 0 && percentage <= 100, `twsthr.info ${stockId} ${dateLabel(date)} 大戶比例越界`)
    result[date] = percentage
  }
  return result
}

function cookieHeader(headers) {
  const raw = typeof headers.getSetCookie === 'function'
    ? headers.getSetCookie()
    : [headers.get('set-cookie')].filter(Boolean)
  const cookies = raw.map((value) => value.split(';', 1)[0].trim()).filter(Boolean)
  ensure(cookies.length > 0, 'TDCC bootstrap 回應缺 session cookie')
  return cookies.join('; ')
}

async function responseBytes(response, label) {
  ensure(response && typeof response.arrayBuffer === 'function', `${label} 沒有有效 HTTP response`)
  ensure(response.ok, `${label} HTTP ${String(response.status)}`)
  const contentType = response.headers.get('content-type') ?? ''
  ensure(/text\/html/iu.test(contentType), `${label} Content-Type 不是 HTML：${contentType || '(empty)'}`)
  const bytes = Buffer.from(await response.arrayBuffer())
  ensure(bytes.length > 0, `${label} 回應為空`)
  let html
  try {
    html = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw new Error(`${label} 不是有效 UTF-8`)
  }
  return { bytes, html, response_sha256: sha256Bytes(bytes), response_bytes: bytes.length }
}

async function fetchOfficialObservation({ fetchImpl, officialUrl, stock, date, timeoutMs }) {
  const userAgent = 'Mozilla/5.0 (jiucai-podcast-tdcc-collector; official-data)'
  const bootstrapResponse = await fetchImpl(officialUrl, {
    headers: { 'User-Agent': userAgent },
    signal: AbortSignal.timeout(timeoutMs),
  })
  const bootstrap = await responseBytes(bootstrapResponse, `TDCC bootstrap ${stock.stock_id} ${dateLabel(date)}`)
  const token = inputValue(bootstrap.html, 'SYNCHRONIZER_TOKEN')
  const synchronizerUri = inputValue(bootstrap.html, 'SYNCHRONIZER_URI') ?? new URL(officialUrl).pathname
  const firstDate = inputValue(bootstrap.html, 'firDate')
  ensure(token, `TDCC bootstrap ${stock.stock_id} ${dateLabel(date)} 缺 SYNCHRONIZER_TOKEN`)
  ensure(/^\d{8}$/u.test(String(firstDate ?? '')), `TDCC bootstrap ${stock.stock_id} ${dateLabel(date)} 缺 firDate`)
  ensure(optionValues(bootstrap.html).includes(compactDate(date)), `TDCC 官方可選期別不含 ${dateLabel(date)}`)

  const body = new URLSearchParams({
    SYNCHRONIZER_TOKEN: token,
    SYNCHRONIZER_URI: synchronizerUri,
    method: 'submit',
    firDate: firstDate,
    scaDate: compactDate(date),
    sqlMethod: 'StockNo',
    stockNo: stock.stock_id,
    stockName: '',
  })
  const queryResponse = await fetchImpl(officialUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      Cookie: cookieHeader(bootstrapResponse.headers),
      Referer: officialUrl,
      'User-Agent': userAgent,
    },
    body,
    signal: AbortSignal.timeout(timeoutMs),
  })
  const query = await responseBytes(queryResponse, `TDCC query ${stock.stock_id} ${dateLabel(date)}`)
  const parsed = parseOfficialObservation(query.html, { stockId: stock.stock_id, name: stock.name, date })
  return {
    ...parsed,
    receipt: {
      url: officialUrl,
      method: 'POST',
      requested_date: dateLabel(date),
      response_sha256: query.response_sha256,
      response_bytes: query.response_bytes,
      bootstrap_response_sha256: bootstrap.response_sha256,
      bootstrap_response_bytes: bootstrap.response_bytes,
    },
  }
}

async function fetchSecondaryStock({ fetchImpl, secondaryUrlTemplate, stock, dates, timeoutMs }) {
  const url = secondaryUrlTemplate.replace('{stock_id}', encodeURIComponent(stock.stock_id))
  ensure(url !== secondaryUrlTemplate, 'twsthr.info URL template 缺 {stock_id}')
  const response = await fetchImpl(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (jiucai-podcast-tdcc-collector; secondary-crosscheck)' },
    signal: AbortSignal.timeout(timeoutMs),
  })
  const payload = await responseBytes(response, `twsthr.info ${stock.stock_id}`)
  return {
    percentages: parseTwsthrLargeHolderPercentages(payload.html, {
      stockId: stock.stock_id,
      name: stock.name,
      dates,
    }),
    receipt: {
      url,
      method: 'GET',
      response_sha256: payload.response_sha256,
      response_bytes: payload.response_bytes,
    },
  }
}

function sleep(ms) {
  return ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve()
}

export async function collectTdccEvidence(options, dependencies = {}) {
  const episode = normalizeEpisode(options.episode)
  const stocks = (options.stocks ?? []).map((stock) => parseStock(`${stock.stock_id}:${stock.name}`))
  ensure(stocks.length > 0, '同層 peer set 不得為空')
  ensure(new Set(stocks.map((stock) => stock.stock_id)).size === stocks.length, '同層 peer set 有重複代號')
  const start = options.start
  const end = options.end
  const startDate = parseFullDate(start, 'start')
  const endDate = parseFullDate(end, 'end')
  ensure(startDate < endDate, `start 必須早於 end：${start} → ${end}`)
  const dates = [start, end]
  const fetchImpl = dependencies.fetchImpl ?? globalThis.fetch
  ensure(typeof fetchImpl === 'function', '環境缺 fetch')
  const officialUrl = dependencies.officialUrl ?? DEFAULT_OFFICIAL_URL
  const secondaryUrlTemplate = dependencies.secondaryUrlTemplate ?? DEFAULT_SECONDARY_URL_TEMPLATE
  const timeoutMs = dependencies.timeoutMs ?? 45_000
  const delayMs = dependencies.delayMs ?? options.delayMs ?? DEFAULT_DELAY_MS
  const retrievedAt = taipeiTimestamp(dependencies.now ?? new Date())
  const crosscheckTwsthr = options.crosscheckTwsthr === true

  const completedStocks = []
  for (const stock of stocks) {
    const observations = []
    for (const date of dates) {
      const official = await fetchOfficialObservation({ fetchImpl, officialUrl, stock, date, timeoutMs })
      observations.push({
        date,
        date_label: dateLabel(date),
        source: crosscheckTwsthr ? 'TDCC_official_query+twsthr_crosscheck' : 'TDCC_official_query',
        level_pct: official.level_pct,
        computed_large_holder_pct: official.computed_large_holder_pct,
        official_query: official.receipt,
      })
      await sleep(delayMs)
    }

    if (crosscheckTwsthr) {
      const secondary = await fetchSecondaryStock({ fetchImpl, secondaryUrlTemplate, stock, dates, timeoutMs })
      for (const observation of observations) {
        const secondaryPct = secondary.percentages[observation.date]
        const difference = round2(secondaryPct - observation.computed_large_holder_pct)
        ensure(
          Math.abs(secondaryPct - observation.computed_large_holder_pct) <= SECONDARY_TOLERANCE_PP + 1e-9,
          `twsthr.info ${stock.stock_id} ${observation.date_label} 與 TDCC 逐級加總差 ${Math.abs(difference).toFixed(2)}pp，超過 ${SECONDARY_TOLERANCE_PP.toFixed(2)}pp`,
        )
        observation.secondary_crosscheck = {
          ...secondary.receipt,
          aggregated_large_holder_pct: secondaryPct,
          difference_vs_official_sum_pp: difference,
          tolerance_pp: SECONDARY_TOLERANCE_PP,
          status: 'PASS',
        }
      }
    }
    completedStocks.push({ stock_id: stock.stock_id, name: stock.name, observations })
  }

  const requestedIds = stocks.map((stock) => stock.stock_id)
  const completedIds = completedStocks.map((stock) => stock.stock_id)
  ensure(
    completedIds.length === requestedIds.length && completedIds.every((id, index) => id === requestedIds[index]),
    `同層 peer set 覆蓋不完整：要求 ${requestedIds.join(',')}，完成 ${completedIds.join(',')}`,
  )
  for (const stock of completedStocks) {
    ensure(stock.observations.length === dates.length, `${stock.stock_id} 期別覆蓋不完整`)
    ensure(stock.observations.every((observation, index) => observation.date === dates[index]), `${stock.stock_id} 期別順序／日期錯置`)
  }

  return {
    schema_version: 'tdcc-large-holder-evidence-v2',
    episode,
    threshold: '持股分級 12–15（逾 400 張）比例逐級加總',
    retrieved_at: retrievedAt,
    window: {
      start: dateLabel(start),
      end: dateLabel(end),
    },
    peer_set_coverage: {
      rule: '輸入的同層 peer 每檔都必須有 start/end 兩期 TDCC 官方查詢；禁止只查入選股',
      requested_stock_ids: requestedIds,
      completed_stock_ids: completedIds,
      requested_count: requestedIds.length,
      completed_count: completedIds.length,
      observation_count: completedStocks.reduce((sum, stock) => sum + stock.observations.length, 0),
      status: 'PASS',
    },
    sources: {
      official_query: { url: officialUrl, role: 'primary' },
      ...(crosscheckTwsthr ? {
        secondary_crosscheck: {
          url_template: secondaryUrlTemplate,
          role: 'secondary_only',
          rounding_tolerance_pp: SECONDARY_TOLERANCE_PP,
        },
      } : {}),
    },
    stocks: completedStocks,
  }
}

function writeJsonAtomic(output, payload) {
  const parent = path.dirname(output)
  fs.mkdirSync(parent, { recursive: true })
  const temporary = path.join(parent, `.${path.basename(output)}.tmp-${process.pid}-${Date.now()}`)
  try {
    fs.writeFileSync(temporary, `${JSON.stringify(payload, null, 2)}\n`, { mode: 0o600, flag: 'wx' })
    fs.renameSync(temporary, output)
  } catch (error) {
    try { fs.unlinkSync(temporary) } catch {}
    throw error
  }
}

export async function collectAndWriteTdccEvidence(options, dependencies = {}) {
  const payload = await collectTdccEvidence(options, dependencies)
  ensure(options.output, '缺 output')
  writeJsonAtomic(path.resolve(options.output), payload)
  return payload
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  if (options.help) {
    process.stdout.write(`${usage()}\n`)
    return
  }
  const payload = await collectAndWriteTdccEvidence(options)
  process.stdout.write(
    `PASS ${payload.episode}：同層 peer ${payload.peer_set_coverage.completed_count}/${payload.peer_set_coverage.requested_count} 檔、`
      + `${payload.peer_set_coverage.observation_count} 個官方期別；${payload.window.start} → ${payload.window.end}；${options.output}\n`,
  )
}

const isMain = process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))
if (isMain) {
  main().catch((error) => {
    process.stderr.write(`FAIL ${error.message}\n`)
    process.exitCode = 1
  })
}
