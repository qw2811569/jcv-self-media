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
import {
  assertDisclosureEvidence,
  assertLedgerMatchesCard,
  parseCardMarkers,
  parseDisclosureLedger,
  resolveMarkers,
} from './lib/disclosure-ledger.mjs'
import { sourceMemberships } from './lib/scorecard-sources.mjs'
import { actualOfficialDividendDatasets } from './lib/weekly-scorecard-dividend.mjs'
import {
  TPEX_EX_RIGHTS_DATASET,
  TWSE_COMPANY_PROFILE_DATASET,
  TWSE_COMPANY_PROFILE_URL,
  TWSE_EX_RIGHTS_DATASET,
  archiveOfficialDocument,
  assertEventDateInWindow,
  assertExactEventDateSet,
  assertNoUnexplainedPriceJump,
  normalizeDividendPolicy,
  officialEventDatesInWindow,
  officialEventKey,
  parseCompanyParValues,
  parseTpexExRights,
  parseTwseExRights,
  reconcileEventCoverage,
  resolveOfficialCapitalEvent,
  tpexExRightsUrl,
  twseExRightsUrl,
} from './lib/official-capital-events.mjs'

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

// `Number('')`／`Number(null)` 都是 0，而 0 是有限數——舊版於是把「空白」與「真的是 0」
// 變成同一件事。稽核 #18 逐條列出被廢掉的守衛：
//   :322-327 findExactPrice 的 `value == null` 守衛（空白收盤變成 0 元）
//   :344     resolveOfficialDividend 的金額守衛
//   :455-461 parseExitedRows（「已結算退出」表格最終報酬欄空白 → final_return_pct = 0，卡面印 0.00%）
// 空白是「這格沒填」，不是「這格是零」。原字串留空／全空白一律回 null，讓上游的守衛真的擋得住。
function number(value) {
  if (value === null || value === undefined) return null
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  const raw = String(value).replaceAll(',', '').trim()
  if (raw === '') return null
  const parsed = Number(raw)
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
  const dataPath = path.join(priorEpisode.dir, `weekly-scorecard-${cardDate}-data.json`)
  if (!fs.existsSync(dataPath)) {
    throw new Error(`${cardName} 缺同日 scorecard data JSON，無法確認實際製卡／揭露知悉日`)
  }
  const generatedAt = JSON.parse(fs.readFileSync(dataPath, 'utf8')).generated_at_asia_taipei
  const disclosedBy = String(generatedAt ?? '').match(/^(\d{4}-\d{2}-\d{2})/)?.[1]
  if (!disclosedBy) {
    throw new Error(`${path.basename(dataPath)} 缺 generated_at_asia_taipei，無法確認揭露知悉日`)
  }
  const { markers } = parseCardMarkers(fs.readFileSync(cardPath, 'utf8'), cardName)
  return { markers, cardPath, cardDate, disclosedBy, cardName }
}

const disclosureLedgerPath = path.join(podcastDir, 'holdings-disclosure-ledger.json')

function loadDisclosureLedger() {
  const events = parseDisclosureLedger(JSON.parse(fs.readFileSync(disclosureLedgerPath, 'utf8')))
  assertDisclosureEvidence(events, (relativePath) => {
    const witnessPath = path.resolve(podcastDir, relativePath)
    if (!witnessPath.startsWith(`${podcastDir}${path.sep}`)) {
      throw new Error(`prior_card witness 超出 podcastDir：${relativePath}`)
    }
    return fs.readFileSync(witnessPath, 'utf8')
  })
  return events
}

function assertLedgerMatchesPriorCard(events, prior) {
  assertLedgerMatchesCard(
    events,
    prior,
    `檔案：${path.relative(podcastDir, disclosureLedgerPath)}`
  )
}

function groupFor(memberships) {
  if (memberships.includes('a-grade')) {
    return {
      key: 'a-grade',
      title: '下半年 A 級',
      post_date: '2026-05-28',
      source_label: '來源：下半年 A 級飆股',
    }
  }
  if (memberships.includes('overlap')) {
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
  return (await fetchOfficial(url)).json
}

// 官方原件要**原文**進封存，所以走 text() 再自己 parse；用 response.json() 會把 bytes 丟掉，
// verifier 就只剩 producer 萃取後的摘要可讀（CA-03：兩份摘要一起漏件時互證會一起假綠）。
//
// 這支刻意**不**共用 tools/lib/market-fetch.mjs：那支只回傳 json，原文 bytes 拿不到，
// 接過去會直接違反上面那條封存需求。共用的是「怎麼重試」這個規則，不是那個函式。
//
// 逾時與重試是 2026-08-19 盤後事故的同一個 semantic class：官方站偶發在 HTTP 200 下
// 把 body 送到一半就斷（read ECONNRESET），或整條連線卡著不放。原本這裡兩樣都沒有，
// undici 預設 headers/body 各 300 秒，配上 walk-back 最壞會卡到近一小時。
// timeout 這個值有量測依據（2026-09-11 curl 實測，--max-time 300）：
//   TWSE MI_INDEX type=ALL  http=200  size=4,504,385  ttfb=4.73s  total=154.39s
//   TPEx dailyQuotes        時好時壞（12.45s 拿到 31KB／10s 直接斷線 http=000）
// 慢的是 **body 傳輸**不是 TTFB：4.5MB 用了 150 秒，約 30 KB/s。
// 先前設 90s 會把本來等得到的請求砍掉——跟 2026-08-19 設 30s 是同一個錯，
// 差別只在那次的證據是 40s、這次是 154s。300s 給約 2 倍餘裕。
//
// ⚠ 這只是讓它等得到，不是好解。真正的問題是這支用 type=ALL 抓全市場 4.5MB，
//   但它只需要追蹤名單那幾檔的收盤價。換成較窄的 endpoint 才是根治，
//   那屬於行為改動，不在這輪修 bug 的範圍。
const OFFICIAL_TIMEOUT_MS = 300_000
// attempts 維持 3，但要知道它會跟 walk-back 相乘：最多 11 個日曆日 × 2 市場 × 3 次。
// 之所以還沒調，是因為調它需要失敗率的分布資料，不是再換一個沒量過的數字。
const OFFICIAL_ATTEMPTS = 3
const OFFICIAL_BACKOFF_MS = [1_000, 3_000]

// opt-in：只有顯式標記 retriable 的錯誤才重試。寫成 opt-out 的話，
// 程式錯誤（TypeError、EACCES）也會換來三次真實的官方站重抓。
async function fetchOfficialOnce(url) {
  let response
  try {
    response = await fetch(url, {
      headers: { 'user-agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(OFFICIAL_TIMEOUT_MS),
    })
  } catch (cause) {
    const error = new Error(`官方抽核連線失敗（${url}）：${cause?.message ?? cause}`)
    error.retriable = true
    error.cause = cause
    throw error
  }
  if (!response.ok) {
    const error = new Error(`官方抽核 HTTP ${response.status}: ${url}`)
    // 4xx 是真的錯（日期沒資料、參數打錯），重試只是白跑並打擾官方站。
    error.retriable = response.status >= 500 || [408, 425, 429].includes(response.status)
    throw error
  }
  // body 也要包在 try 裡。AbortSignal.timeout 同時管 headers 與 body：
  // headers 回來了、body 讀到一半才逾時的話，會從這一行拋 TimeoutError，
  // 而不是從上面的 fetch()。2026-09-11 實跑就是這樣讓 TimeoutError 穿過 retry
  // 直接打到頂層、進程崩掉（5:01 後 DOMException，未被捕捉）。
  let text
  try {
    text = await response.text()
  } catch (cause) {
    const message = String(cause?.message ?? cause)
    const error = new Error(`官方抽核讀取回應內容失敗（${url}）：${message}`)
    // 跟 tools/lib/market-fetch.mjs 同一套判準：只有連線層症狀才重試。
    // 無條件 true 會讓程式錯誤（例如 res.text is not a function）也換來三次真實重抓。
    error.retriable = /terminated|ECONNRESET|ETIMEDOUT|fetch failed|timeout|aborted/i.test(message)
    error.cause = cause
    throw error
  }
  const fetchedAt = asiaTaipeiTimestamp()
  let json
  try {
    json = JSON.parse(text)
  } catch (cause) {
    // 官方站對壞參數／未知路徑會回 200＋text/html，跟真的半截 body 長得一樣。
    // 帶上 byte 數與 content-type，兩者才分得開。
    const contentType = response.headers?.get?.('content-type') ?? '未知'
    const error = new Error(
      `官方抽核回應不是 JSON（${url}｜${Buffer.byteLength(text)} bytes｜content-type ${contentType}）：${cause.message}`,
    )
    error.retriable = true
    error.cause = cause
    throw error
  }
  return { url, text, json, fetchedAt }
}

async function fetchOfficial(url) {
  let lastError
  for (let attempt = 1; attempt <= OFFICIAL_ATTEMPTS; attempt += 1) {
    try {
      return await fetchOfficialOnce(url)
    } catch (error) {
      lastError = error
      if (error?.retriable !== true) break
      if (attempt < OFFICIAL_ATTEMPTS) {
        await new Promise((r) => setTimeout(r, OFFICIAL_BACKOFF_MS[attempt - 1] ?? 3_000))
      }
    }
  }
  throw lastError
}

function asiaTaipeiTimestamp() {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Taipei', dateStyle: 'short', timeStyle: 'medium', hour12: false,
  }).format(new Date())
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
  // 失敗的 promise 不留在 cache：否則同一次 run 內這個日期就永遠是那個錯誤，
  // 連重試的機會都沒有（walk-back 會一路把後面的日期也判成同樣失敗）。
  pending.catch(() => officialCache.delete(date))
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

// 事件金額與配股率一律走官方除權息計算結果表（見 lib/official-capital-events.mjs 的檔頭）。
// 這裡刻意不再有「找一列年度相近的申報股利、差 0.5 元以內就收下」那條路徑：
// 2026-09-08 實跑九檔，3189 就是靠那 0.5 元容差把申報的 1.75 元冒充成官方實際採用的
// 1.517564 元印出去的；而 6669 2026-09-02 的純除權事件，被同一段拿去比 6/22 那筆現金，
// 才吐出「FinMind 權息值=5185.002441 與官方現金股利=144.39154497 差距過大」。
function classifyDividendEvent(event, prices, officialByKey, policies, parValues) {
  const label = `${event.stock_id} ${dateLabel(event.date)}`
  const official = officialByKey.get(officialEventKey(event.stock_id, event.date))
  if (!official) {
    throw new Error(`${label} FinMind 有除權息事件，但官方除權息計算結果表沒有這一天，不得採信`)
  }
  const resolved = resolveOfficialCapitalEvent({ official, policies, parValues })

  // FinMind 的 stock_and_cache_dividend 是它自己算的「權值+息值」（導出量，不是金額也不是比率）。
  // 這裡只拿它當第二來源的交叉見證：對得上才用官方值，對不上代表兩邊在講不同的事件。
  const rightsValue = number(event.stock_and_cache_dividend)
  if (rightsValue == null || rightsValue < 0) throw new Error(`${label} FinMind 權息值無法解析`)
  const vendorTolerance = Math.max(0.01, Math.abs(official.rights_and_dividend_value) * 1e-5)
  const vendorDelta = Math.abs(rightsValue - official.rights_and_dividend_value)
  if (vendorDelta > vendorTolerance) {
    throw new Error(
      `${label} FinMind 權息值=${rightsValue} 與官方 ${official.dataset} 權值+息值=` +
      `${official.rights_and_dividend_value} 差 ${vendorDelta.toFixed(6)}（容差 ${vendorTolerance.toFixed(6)}）`
    )
  }

  const prior = [...prices].filter((row) => row.date < event.date).sort((left, right) => right.date.localeCompare(left.date))[0]
  const priorClose = number(prior?.close)
  if (!prior || priorClose == null) throw new Error(`${label} 缺除權息前一交易日收盤`)
  if (Math.abs(priorClose - official.prior_close) > 0.0001) {
    throw new Error(`${label} FinMind 前一交易日收盤=${priorClose} 與官方除權息前收盤價=${official.prior_close} 不一致`)
  }

  const cashDividend = resolved.cash_dividend_per_share
  const stockRatio = resolved.stock_dividend_ratio
  const hasCash = cashDividend > 0
  const hasStock = stockRatio > 0
  if (!hasCash && !hasStock) {
    throw new Error(`${label} 官方標示「${official.kind}」卻解出零現金零配股，事件等於沒發生，不合理`)
  }
  const type = hasCash && hasStock ? 'cash_and_stock_dividend' : hasStock ? 'stock_dividend' : 'cash_dividend'
  const typeLabel = hasCash && hasStock ? '除權息' : hasStock ? '除權' : '除息'

  return {
    date: event.date,
    date_label: dateLabel(event.date),
    type,
    type_label: typeLabel,
    cash_dividend_per_share: cashDividend,
    stock_dividend_ratio: stockRatio,
    prior_trading_date: prior.date,
    prior_close: priorClose,
    event_yield_pct: round((cashDividend / priorClose) * 100, 6),
    // 整個事件讓每股價值掉多少（現金＋配股一起），純除權時 event_yield_pct 是 0，
    // 只看它會誤以為那天沒事。
    event_value_pct: round((official.rights_and_dividend_value / priorClose) * 100, 6),
    finmind_rights_value: rightsValue,
    finmind_vs_official_delta: round(vendorDelta, 8),
    official_cash_dividend_per_share: cashDividend,
    official_stock_dividend_ratio: stockRatio,
    official_event_kind: official.kind,
    official_prior_close: official.prior_close,
    official_reference_price: official.reference_price,
    official_rights_and_dividend_value: official.rights_and_dividend_value,
    rebuilt_rights_and_dividend_value: round(resolved.rebuilt_rights_and_dividend_value, 6),
    rebuild_delta: round(resolved.rebuild_delta, 10),
    cash_source: resolved.cash_source,
    ratio_source: resolved.ratio_source,
    par_value: resolved.par_value,
    par_value_source: resolved.par_value_source,
    // 申報值只當旁證留檔。實跑九件裡四件與官方實際採用的息值對不上，所以它不是金額來源。
    declared_cash_per_share: resolved.declared_cash_per_share,
    official_dividend_progress: resolved.declared_dividend_progress,
    official_dividend_year_roc: resolved.declared_dividend_year_roc,
    amount_source: official.dataset,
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

function sourceTraceFor(dividendEvents, officialDataset, endDate) {
  return [
    { dataset: FINMIND_PRICE_DATASET, fields: ['open', 'close'], as_of: endDate },
    {
      dataset: FINMIND_DIVIDEND_DATASET,
      fields: ['date', 'stock_and_cache_dividend', 'stock_or_cache_dividend'],
      as_of: endDate,
    },
    ...actualOfficialDividendDatasets(dividendEvents).map((dataset) => ({
      dataset,
      fields: dataset === TPEX_EX_RIGHTS_DATASET
        ? ['除權息日期', '代號', '權/息', '除權息前收盤價', '除權息參考價', '權值', '息值', '權值+息值', '現金股利', '每仟股無償配股']
        : ['資料日期', '股票代號', '權/息', '除權息前收盤價', '除權息參考價', '權值+息值'],
      as_of: endDate,
      role: 'corporate_action_amount',
    })),
    // 配股率只有申報表給得出來（除權息計算結果表只印權值+息值合計）。
    // 只有真的用到配股率的列才列這一支，沒有配股的列不掛不相關的來源。
    ...(dividendEvents.some((event) => Number(event.stock_dividend_ratio) > 0 && event.par_value != null)
      ? [{
          dataset: TWSE_DIVIDEND_DATASET,
          fields: [
            '公司代號',
            '股東配發-盈餘轉增資配股(元/股)',
            '股東配發-法定盈餘公積轉增資配股(元/股)',
            '股東配發-資本公積轉增資配股(元/股)',
          ],
          as_of: endDate,
          role: 'stock_dividend_ratio',
        }]
      : []),
    { dataset: officialDataset, fields: ['name', 'open', 'close'], as_of: endDate, role: 'crosscheck' },
  ]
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
const publicDisclosureCorrections = disclosureEvents
  .filter((event) => event.episode === episode.label && String(event.public_correction ?? '').trim())
  .map((event) => ({ event_id: event.event_id, text: event.public_correction }))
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

// FinMind 會在同時打開十多條連線時偶發 ECONNRESET。對帳單只有單位數追蹤股，
// 逐檔抓取的時間成本很低，卻能避免把上游限流誤判成「本週沒有資料」。
const rawRows = []
for (const row of universe) {
  const prices = await finmind('TaiwanStockPrice', row.code, queryStart, endDate, token)
  const dividends = await finmind('TaiwanStockDividendResult', row.code, queryStart, endDate, token)
  rawRows.push({
    row,
    prices: prices.sort((left, right) => left.date.localeCompare(right.date)),
    dividends,
  })
}

const dividendPolicyDoc = await fetchOfficial('https://openapi.twse.com.tw/v1/opendata/t187ap45_L')
if (!Array.isArray(dividendPolicyDoc.json) || dividendPolicyDoc.json.length === 0) {
  throw new Error('TWSE t187ap45_L 無股利資料')
}
const dividendPolicies = dividendPolicyDoc.json.map(normalizeDividendPolicy)

// 面額是「配股(元/股) → 股數比率」的分母，必須有官方出處。
// 舊版 `DEFAULT_PAR_VALUE = 10` 是假設值：面額與申報配股同時偏移時（面額 5 配 9.913973），
// 參考價重建照樣過，所以那條防線擋不住這一類。
const companyProfileDoc = await fetchOfficial(TWSE_COMPANY_PROFILE_URL)
const parValues = parseCompanyParValues(companyProfileDoc.json, { sourceUrl: companyProfileDoc.url })

// 官方事件清單。**先掃官方、再拿 FinMind 來對**，不是反過來——
// 舊版只在 FinMind 已經回報「息」事件的那幾天去打 TPEx，所以 FinMind 漏掉一整個事件時
// 沒有任何一支查詢會去那一天，缺事件在全鏈都看不見。
// 兩支官方表都吃日期區間，整個累計視窗各一次請求就抓得完。
const officialScanStart = queryStart
const twseExRightsUrlUsed = twseExRightsUrl(officialScanStart, endDate)
const tpexExRightsUrlUsed = tpexExRightsUrl(officialScanStart, endDate)
const twseExRightsDoc = await fetchOfficial(twseExRightsUrlUsed)
const tpexExRightsDoc = await fetchOfficial(tpexExRightsUrlUsed)
const officialCapitalEvents = [
  ...parseTwseExRights(twseExRightsDoc.json, { sourceUrl: twseExRightsUrlUsed }),
  ...parseTpexExRights(tpexExRightsDoc.json, { sourceUrl: tpexExRightsUrlUsed }),
]

// 四份官方原件的**精確 bytes** 進 payload（gzip+base64，SHA-256 記的是原文）。
// verifier 從這裡重新 parse 出自己的期望事件集合與配股率，不看 producer 的萃取結果——
// CA-03 實測：producer 的兩份摘要（events 與 official_capital_event_scan）一起漏掉 6669 09-02 時，
// 舊 verifier 互證通過，把本週 −70% 判成 DATA_READY。
const officialSourceDocuments = [
  archiveOfficialDocument({
    id: 'twse_twt49u', dataset: TWSE_EX_RIGHTS_DATASET,
    url: twseExRightsDoc.url, body: twseExRightsDoc.text, fetchedAt: twseExRightsDoc.fetchedAt,
    query: { startDate: officialScanStart, endDate },
  }),
  archiveOfficialDocument({
    id: 'tpex_exdailyq', dataset: TPEX_EX_RIGHTS_DATASET,
    url: tpexExRightsDoc.url, body: tpexExRightsDoc.text, fetchedAt: tpexExRightsDoc.fetchedAt,
    query: { startDate: officialScanStart, endDate },
  }),
  archiveOfficialDocument({
    id: 'twse_t187ap45_L', dataset: TWSE_DIVIDEND_DATASET,
    url: dividendPolicyDoc.url, body: dividendPolicyDoc.text, fetchedAt: dividendPolicyDoc.fetchedAt,
    query: null,
  }),
  archiveOfficialDocument({
    id: 'twse_t187ap03_L', dataset: TWSE_COMPANY_PROFILE_DATASET,
    url: companyProfileDoc.url, body: companyProfileDoc.text, fetchedAt: companyProfileDoc.fetchedAt,
    query: null,
  }),
]
if (officialCapitalEvents.length === 0) {
  throw new Error('官方除權息計算結果表在整個視窗內回 0 筆——空集合不得當成「沒有事件」')
}
const officialCapitalEventsByKey = new Map(
  officialCapitalEvents.map((event) => [officialEventKey(event.code, event.event_date), event])
)
const officialCapitalEventDates = (code, windowStart) => officialCapitalEvents
  .filter((event) => event.code === code && event.event_date > windowStart && event.event_date <= endDate)
  .map((event) => event.event_date)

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
  const memberships = sourceMemberships(row.source)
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

  // 官方 vs FinMind 逐日對帳，再驗「沒有官方事件卻跳超過漲跌幅上限」的日子。
  // 前者抓漏報事件，後者抓減資／面額變更／分割這種根本不進除權息表的公司行動。
  const officialDatesSinceStart = officialCapitalEventDates(row.code, startDate)
  reconcileEventCoverage({
    code: row.code,
    officialDates: officialDatesSinceStart,
    vendorDates: dividends.map((event) => event.date),
    windowStart: startDate,
    windowEnd: endDate,
  })
  assertNoUnexplainedPriceJump({
    code: row.code,
    prices,
    officialDates: officialDatesSinceStart,
    windowStart: startDate,
    windowEnd: endDate,
  })

  const events = dividends
    .filter((event) => event.date > startDate && event.date <= endDate)
    .map((event) => classifyDividendEvent(event, prices, officialCapitalEventsByKey, dividendPolicies, parValues))
  const weekEvents = events.filter((event) => event.date > weekStartDate && event.date <= endDate)

  // **兩個窗各自**與官方原件比對，不是只比累計。
  // CA-01 實測：累計與官方掃描都留著 6669 09-02、只有 weekly.events 被清空時，
  // 舊鏈把本週印成 −70%（正確是 −10.516162%）而全鏈綠——因為週窗從來沒被反查過。
  for (const [windowName, windowStart, windowEvents] of [
    ['cumulative', startDate, events],
    ['weekly', weekStartDate, weekEvents],
  ]) {
    for (const event of windowEvents) {
      assertEventDateInWindow({
        label: `${row.code} ${windowName}`, date: event.date, windowStart, windowEnd: endDate,
      })
    }
    assertExactEventDateSet({
      label: `${row.code} ${windowName} (${windowStart}, ${endDate}]`,
      expected: officialEventDatesInWindow({
        officialEvents: officialCapitalEvents, code: row.code, windowStart, windowEnd: endDate,
      }),
      actual: windowEvents.map((event) => event.date),
    })
  }
  const cumulative = calculateReturn(startOpen, end.value, events)
  const weekly = calculateReturn(weekStart.value, end.value, weekEvents)
  const officialDataset = officialEnd.dataset
  const sourceTrace = sourceTraceFor(events, officialDataset, endDate)

  return {
    ...row,
    source_memberships: memberships,
    group: groupFor(memberships),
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
// 反查用的公司行動清單。**必須來自官方掃描**——舊版寫死 `[]`，
// 於是 `check-ep-return-basis.mjs --capital-events` 那個迴圈跑 0 圈，
// 「這些股必 flag=true 或 blocked」這條反向驗從 EP39 到 EP50 一次都沒實際比對過任何一檔。
// 拿 weekly-events.json（本管線自己的 flag 產的）去反查本管線，也只是自己驗自己。
const capitalEventCodes = [...new Set(
  officialCapitalEvents
    .filter((event) => universe.some((row) => row.code === event.code))
    .filter((event) => event.event_date > weekStartDate && event.event_date <= endDate)
    .filter((event) => String(event.kind).includes('權'))
    .map((event) => event.code)
)].sort().map((code) => ({ Code: code }))
const generatedAt = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Taipei',
  dateStyle: 'short',
  timeStyle: 'medium',
  hour12: false,
}).format(new Date())

const payload = {
  // v2：每個事件都帶官方除權除息計算結果表的原始欄位（前收盤／參考價／權值+息值／權息別），
  // verify 才有辦法自己重算配股率，而不是只能相信 producer 說 match。
  schema_version: 2,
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
    resolution_axis: 'effective_date',
    event_count: disclosureEvents.length,
    // 只列本期真的有標籤的，方便 verify 逐檔對帳；沒標籤的不進來
    markers: Object.fromEntries([...markers].filter(([code]) => rows.some((row) => row.code === code)).sort()),
    crosschecked_against: priorCard
      ? { card: path.relative(podcastDir, priorCard.cardPath), as_of: priorCard.cardDate }
      : null,
    witness_axis: 'effective_date with disclosed_at <= prior card cutoff',
    corrections: publicDisclosureCorrections,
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
    ...actualOfficialDividendDatasets(rows.flatMap((row) => row.cumulative.events)),
    // 配股率的來源是申報表，不是除權息計算結果表；有用到才列，沒用到不掛。
    ...(rows.some((row) => row.cumulative.events.some(
      (event) => Number(event.stock_dividend_ratio) > 0 && event.par_value != null,
    )) ? [TWSE_DIVIDEND_DATASET] : []),
  ],
  event_official_verification: rows.flatMap((row) => row.weekly.events.map((event) => ({
    code: row.code,
    name: row.name,
    event_date: event.date,
    event_date_label: event.date_label,
    official_event_kind: event.official_event_kind,
    cash_dividend_per_share: event.cash_dividend_per_share,
    stock_dividend_ratio: event.stock_dividend_ratio,
    cash_source: event.cash_source,
    ratio_source: event.ratio_source,
    par_value: event.par_value,
    par_value_source: event.par_value_source,
    official_prior_close: event.official_prior_close,
    official_reference_price: event.official_reference_price,
    official_rights_and_dividend_value: event.official_rights_and_dividend_value,
    rebuilt_rights_and_dividend_value: event.rebuilt_rights_and_dividend_value,
    rebuild_delta: event.rebuild_delta,
    declared_cash_per_share: event.declared_cash_per_share,
    sources: [FINMIND_DIVIDEND_DATASET, event.amount_source],
  }))),
  // 官方原件精確 bytes。**這是 verifier 唯一的獨立地面**：它不重打 API（避免 verify 的結論
  // 隨當下網路狀態漂移），改成核 SHA 後從這裡重新 parse。七個正式產出物檔名不變。
  official_source_documents: officialSourceDocuments,
  official_capital_event_scan: {
    twse_url: twseExRightsUrlUsed,
    tpex_url: tpexExRightsUrlUsed,
    scanned_from: officialScanStart,
    scanned_to: endDate,
    official_row_count: officialCapitalEvents.length,
    universe_events: officialCapitalEvents
      .filter((event) => universe.some((row) => row.code === event.code))
      .filter((event) => event.event_date > officialScanStart && event.event_date <= endDate)
      .map((event) => ({
        code: event.code,
        event_date: event.event_date,
        event_date_label: dateLabel(event.event_date),
        kind: event.kind,
        dataset: event.dataset,
      }))
      .sort((left, right) => left.event_date.localeCompare(right.event_date) || left.code.localeCompare(right.code)),
  },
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
  rows: rows.map((row) => scanRow(
    row,
    row.cumulative,
    sourceTraceFor(row.cumulative.events, row.official_crosscheck.dataset, endDate),
    endDate
  )),
}
const weeklyScan = {
  meta: {
    episode: episode.label,
    requested_end: endDate,
    resolved_end: endDate,
    as_of_label: dateLabel(endDate),
    scope: 'weekly_close_to_close',
  },
  rows: rows.map((row) => scanRow(
    row,
    row.weekly,
    sourceTraceFor(row.weekly.events, row.official_crosscheck.dataset, endDate),
    endDate
  )),
}

const csvHeaders = [
  'code', 'name', 'added_date', 'start_date', 'start_open_raw',
  'week_start_date', 'week_start_close_raw', 'end_date', 'end_close_raw',
  'cumulative_cash_dividend_per_share', 'cumulative_published_return_pct', 'cumulative_debug_raw_return_pct',
  'weekly_cash_dividend_per_share', 'weekly_published_return_pct', 'weekly_debug_raw_return_pct',
  // yield 只算現金，純除權那列會是 0.00；value 是整個事件讓每股價值掉幾 %，
  // 兩欄語意不同，所以是加欄不是改欄（既有 consumer 全部 header-driven）。
  'weekly_event', 'weekly_event_yield_pct', 'weekly_event_value_pct', 'status', 'status_label', 'discipline_marker',
  'group', 'source', 'source_memberships', 'official_crosscheck',
]
const csvRows = rows.map((row) => {
  // 純除權事件的現金是 0；照舊格式會印成「除權 0元」，等於在卡上宣稱那天沒事發生。
  const weeklyEvent = row.weekly.events
    .map((event) => {
      const parts = []
      if (event.cash_dividend_per_share > 0) parts.push(`現金 ${event.cash_dividend_per_share}元`)
      if (event.stock_dividend_ratio > 0) {
        parts.push(`配股 ${round(event.stock_dividend_ratio * 1000, 4)}股/千股`)
      }
      return `${event.date_label} ${event.type_label} ${parts.join('＋')}`
    })
    .join('；')
  const weeklyYield = row.weekly.events.map((event) => event.event_yield_pct.toFixed(2)).join('；')
  const weeklyValue = row.weekly.events.map((event) => event.event_value_pct.toFixed(2)).join('；')
  return [
    row.code, row.name, row.added_date, row.start_date, row.start_open_raw.toFixed(4),
    row.week_start_date, row.week_start_close_raw.toFixed(4), row.end_date, row.end_close_raw.toFixed(4),
    row.cumulative.cash_dividend_per_share.toFixed(4),
    row.cumulative.display_return_pct.toFixed(2),
    row.cumulative.debug_raw_return_pct.toFixed(6),
    row.weekly.cash_dividend_per_share.toFixed(4),
    row.weekly.display_return_pct.toFixed(2),
    row.weekly.debug_raw_return_pct.toFixed(6),
    weeklyEvent, weeklyYield, weeklyValue, row.status, row.status_label, row.discipline_marker,
    row.group.title, row.source, row.source_memberships.join('|'), `${row.official_crosscheck.dataset}:match`,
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
