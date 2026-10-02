// market-fetch.mjs — 兩支 collector 共用的官方資料抓取層（R31 §A1）
//
// 為什麼抽出來：`collect-market-pack` 與 `collect-sector-board` 需要同一批東西——
// 兩市 master、當日行情、法人、content-addressed 落盤。每集自己寫一份的結果是
// `ep39/collect-weekly-scorecard-data.mjs:18-23` 日期寫死、複製整支改日期，
// 而全市場掃描腳本乾脆放在 `.tmp/`（已消失）。
//
// 兩個不可妥協的性質：
//   1. **raw 是 content-addressed，HTTP cache 不是事實來源**：
//      raw 存 `data/raw/<sha256>.json`，pack 只存 sha——路徑欄位可以被改，內容雜湊不行。
//      官方同一交易日仍可能盤後修訂；需要新鮮值的 collector 必須用 forceRefresh，
//      不能把「cache key 有日期」誤當成「內容永遠不變」。
//   2. **欄名定位，禁位置 fallback**：EP36 事故就是 `row[2]` 這種位置取值。
//      官方改欄序時位置取值會靜默拿到別欄，欄名找不到則是明確失敗。
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { supportsOfficialRelay, fetchViaOfficialRelay } from './official-vm-transport.mjs'

const HERE = path.dirname(new URL(import.meta.url).pathname)
export const podcastDir = path.resolve(HERE, '../..')
const RAW_DIR = path.join(podcastDir, 'data/raw')
const HTTP_CACHE = path.join(podcastDir, '.cache/official')

const UA = { 'User-Agent': 'Mozilla/5.0 (podcast-market-collector; official-data)' }

export const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex')

const canonicalJsonValue = (value) => {
  if (Array.isArray(value)) return value.map(canonicalJsonValue)
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value).sort().map((key) => [key, canonicalJsonValue(value[key])]),
    )
  }
  return value
}

/** 把任意 payload 凍結成 content-addressed raw，回傳 sha。同內容只會存一份。 */
export function freezeRaw(payload) {
  fs.mkdirSync(RAW_DIR, { recursive: true })
  // JSON.stringify 的 array-replacer 會套到所有巢狀 object。舊寫法只傳
  // Object.keys(payload)，拿 MI_INDEX 這類巢狀 response 來凍結時，tables 內
  // 的 fields/data 會被整批刪掉，最後留下「有 hash、沒 raw」的空殼。
  // 遞迴排序 object key，但保留 array 順序與所有巢狀欄位。
  const canonical = JSON.stringify(canonicalJsonValue(payload))
  const sha = sha256(canonical)
  const dest = path.join(RAW_DIR, `${sha}.json`)
  if (fs.existsSync(dest) && sha256(fs.readFileSync(dest)) === sha) return sha

  // raw 是後續 checker 重播的 authority，不能在 ENOSPC／kill 時先把
  // 最終檔 truncate 成半截。若同 hash 路徑已有損壞檔，用本次已重算出
  // 同 SHA 的 canonical bytes 原子修復；不信任「檔名存在」。
  const temporary = `${dest}.tmp-${process.pid}-${crypto.randomBytes(6).toString('hex')}`
  try {
    fs.writeFileSync(temporary, canonical, { flag: 'wx', mode: 0o600 })
    fs.renameSync(temporary, dest)
  } finally {
    if (fs.existsSync(temporary)) fs.unlinkSync(temporary)
  }
  if (sha256(fs.readFileSync(dest)) !== sha) throw new Error(`raw freeze SHA 重驗失敗：${sha}`)
  return sha
}

// 官方站偶發在 HTTP 200 的情況下把 body 送到一半就斷（read ECONNRESET），
// 或整條連線卡到逾時。舊版是裸 fetch 沒有重試，一次抓十幾個交易日只要中一次
// 就整批判 INCOMPLETE；而且 `res.json()` 對半截 body 拋的是 SyntaxError，
// 被上層歸因成「欄名找不到」——2026-08-19 盤後 producer 就是這樣誤診的。
//
// ⚠ timeout 這個值目前**沒有充分量測依據**：只有 n=1 的 40,014ms 觀測，
// 而複審獨立量到成功完成時間可達 233,005ms（慢在 origin 的 TTFB，不在本機）。
// 90 秒會砍掉一部分本來等得到的請求。要調整前請先補量測，不要把這行當成已驗結論。
const FETCH_TIMEOUT_MS = 90_000
const FETCH_ATTEMPTS = 3
const BACKOFF_MS = [1_000, 3_000]
// Once the alternate route succeeds, reuse it within this collector process.
// Otherwise a broken Mac route would cost 90 seconds again for every TPEx URL.
let preferOfficialRelay = false
let officialRelayUnavailable = false

// 4xx 是真的錯（日期沒資料、參數打錯），重試只是白跑並打擾官方站；
// 5xx／408／425／429 與連線層錯誤才值得再試一次。
const isRetriableStatus = (status) => status >= 500 || status === 408 || status === 425 || status === 429

// **opt-in**：只有顯式標記 retriable === true 的錯誤才重試。
// 舊版寫成 opt-out（`retriable === false` 才 break），結果任何沒標記的錯誤
// ——程式 bug、EACCES、EISDIR、stub 缺方法——都會白白重抓三次網路。
const isRetriable = (error) => error?.retriable === true

async function fetchOfficialOnce(url, cacheKey) {
  let res
  try {
    res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })
  } catch (cause) {
    // 連線層失敗：ECONNRESET／DNS／TLS／AbortSignal.timeout。這些才是重試有意義的情況。
    const error = new Error(`${cacheKey} 連線失敗：${cause?.message ?? cause}`)
    error.retriable = true
    error.cause = cause
    throw error
  }
  if (!res.ok) {
    const error = new Error(`${cacheKey} HTTP ${res.status}`)
    error.retriable = isRetriableStatus(res.status)
    throw error
  }
  // 先收成 text 再自己 parse。用 res.json() 的話，半截 body 與「回了一份合法但
  // 不是我們要的 JSON」會拋出同一種錯，診斷時分不出來。
  let text
  try {
    text = await res.text()
  } catch (cause) {
    const message = String(cause?.message ?? cause)
    const error = new Error(`${cacheKey} 回應 body 讀取失敗：${message}`)
    error.retriable = /terminated|ECONNRESET|ETIMEDOUT|fetch failed|timeout|aborted/i.test(message)
    error.cause = cause
    throw error
  }
  try {
    return JSON.parse(text)
  } catch (cause) {
    // 官方站對壞參數／未知路徑會回 200＋text/html，長得跟真截斷一模一樣。
    // 把 content-type 與開頭字元帶進訊息，讓兩者在 log 上分得開。
    const contentType = res.headers?.get?.('content-type') ?? '未知'
    const head = text.slice(0, 80).replace(/\s+/g, ' ')
    const error = new Error(
      `${cacheKey} 回應不是完整 JSON（${Buffer.byteLength(text)} bytes｜content-type ${contentType}｜開頭「${head}」）`,
    )
    error.retriable = true
    error.cause = cause
    throw error
  }
}

/**
 * 日期型 cacheKey 是不是「已經過去的交易日」（過去的官方檔內容不再變，可以重用 cache）。
 *
 * 「今天」必須用 Asia/Taipei 算。整條 pipeline 的交易日基準都是台北時間
 * （collect-market-pack.mjs 的 todayTaipei）；這裡若用 toISOString()（UTC），
 * 台北 00:00–08:00 之間 UTC 還停在昨天，當天的 cacheKey 就會被判成 historical，
 * 於是直接吃舊 cache、完全不重抓——盤前補跑最容易中。
 *
 * `now` 可注入，否則這個分支只有在台北凌晨那 8 小時才驗得到，測試等於沒有牙。
 */
export function isHistoricalCacheKey(cacheKey, now = new Date()) {
  if (!/\d{8}/.test(cacheKey)) return false
  const todayTaipeiCompact = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei' })
    .format(now)
    .replace(/-/g, '')
  return !cacheKey.includes(todayTaipeiCompact)
}

/**
 * 官方「查無資料」回應：TWSE `stat` 不是 OK（例如「很抱歉，沒有符合條件的資料!」）、
 * total 為 0、或所有資料表都沒有列。盤後提早抓常常拿到它——不是「真的沒有」，
 * 是「還沒公布」：EP60 在 16:02 抓到 T86 的空回應寫進 cache，之後每一輪都讀回
 * 同一份空檔，研究交接連續卡 2 小時 44 分；隔天這個日期 key 變成 historical，
 * 更會永遠不再重抓。所以查無資料一律不寫 cache；當天 key 在 cache 裡讀到也當沒命中重抓。
 * 寧可多打一次官方站（休市日每次都重抓），也不要把空結果凍結下來。
 */
export function isOfficialNoDataResponse(json) {
  if (Array.isArray(json)) return json.length === 0
  if (json === null || typeof json !== 'object') return false
  if (typeof json.stat === 'string' && json.stat.trim().toUpperCase() !== 'OK') return true
  if (json.total === 0 || json.totalCount === 0 || json.iTotalRecords === 0) return true
  if (Array.isArray(json.tables)) {
    return json.tables.every((table) => !Array.isArray(table?.data) || table.data.length === 0)
  }
  if (Array.isArray(json.data)) return json.data.length === 0
  if (Array.isArray(json.aaData)) return json.aaData.length === 0
  return false
}

// 測試／重放用的明確離線開關：不打官方站，cache 沒有就失敗；cache 裡的查無資料照用。
export const officialOffline = () => process.env.PODCAST_OFFICIAL_OFFLINE === '1'

// cacheKey 裡的日期是週六或週日（台北日期）：官方查無資料就是沒開盤，可信。
export function isWeekendCacheKey(cacheKey) {
  const m = String(cacheKey).match(/(\d{4})(\d{2})(\d{2})/)
  if (!m) return false
  const day = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).getUTCDay()
  return day === 0 || day === 6
}

/** 官方 GET。回傳 { json, fromCache }；forceRefresh 仍會把新版寫回 cache 並凍結 raw。 */
// `now` 只影響「這個 key 是不是今天」的判斷，預設真實時間；測試注入固定日期，免得週末跑測試變成另一條規則。
export async function fetchOfficial(url, cacheKey, { maxAgeMs = 6 * 3600_000, forceRefresh = false, now = new Date() } = {}) {
  fs.mkdirSync(HTTP_CACHE, { recursive: true })
  const cached = path.join(HTTP_CACHE, `${cacheKey}.json`)
  if (!forceRefresh && fs.existsSync(cached)) {
    const age = Date.now() - fs.statSync(cached).mtimeMs
    // 這層只按 key 判斷 cache；需要防盤後／回溯修訂的 caller 必須用 forceRefresh。
    // 未強制刷新時，日期型歷史 key 視為可重用，非日期型 key 才看 maxAge。
    const isHistorical = isHistoricalCacheKey(cacheKey, now)
    if (isHistorical || age < maxAgeMs) {
      try {
        const json = JSON.parse(fs.readFileSync(cached, 'utf8'))
        // 查無資料只在「週末」或「離線模式」才信任 cache：當天 key 是還沒公布（EP60 16:02 的空 T86），
        // 平日的歷史 key 也可能是舊版在公布前寫下的毒檔，不能用「多半是休市」永久信任——重抓一次確認。
        // 重抓仍是查無資料（真休市）也不寫 cache，所以每次讀都會再確認；成本是休市日多一次請求。
        if (!isOfficialNoDataResponse(json) || isWeekendCacheKey(cacheKey) || officialOffline()) {
          return { json, fromCache: true, raw_sha256: freezeRaw(json) }
        }
      } catch { /* 壞檔就重抓 */ }
    }
  }
  if (officialOffline()) {
    const error = new Error(`${cacheKey} 離線模式（PODCAST_OFFICIAL_OFFLINE=1）不打官方站，cache 也沒有可用檔`)
    error.retriable = false
    throw error
  }
  let json
  let lastError
  let fetched = false
  let transport
  const relayFirst = preferOfficialRelay || process.env.PODCAST_OFFICIAL_TRANSPORT === 'jcv-dev'
  for (let attempt = 1; attempt <= FETCH_ATTEMPTS; attempt += 1) {
    try {
      const relayAttempt = relayFirst ? attempt !== 2 : attempt === 2
      if (supportsOfficialRelay(url) && relayAttempt && !officialRelayUnavailable) {
        let relayed
        try { relayed = await fetchViaOfficialRelay(url) }
        catch (cause) {
          preferOfficialRelay = false
          const error = new Error(`${cacheKey} 官方 VM 代取失敗：${cause.message}`)
          // HTTP parameter/auth errors remain terminal; connection/body failures
          // get the next bounded attempt on the other transport.
          const status = String(cause.message).match(/HTTP (\d{3})/)
          const unavailable = /Permission denied|Host key verification failed|REMOTE HOST IDENTIFICATION HAS CHANGED|node:.*not found|spawn.*ssh.*ENOENT/i.test(String(cause.message)) || cause.code === 'ENOENT'
          // Infrastructure failure disables this optional route, not the direct
          // official source. Never accept a changed host key or bypass SSH auth.
          if (unavailable) officialRelayUnavailable = true
          error.retriable = status ? isRetriableStatus(Number(status[1]))
            : unavailable || /timeout|timed out|terminated|aborted|fetch failed|ECONN|ETIMEDOUT|Connection refused|Connection reset by peer|Could not resolve hostname|killed|Unexpected.*JSON|JSON.*position/i.test(String(cause.message)) || cause.killed === true
          error.cause = cause
          throw error
        }
        json = relayed.json
        preferOfficialRelay = true
        transport = relayed.provenance
        console.error(`[official-fetch] ${cacheKey} ${JSON.stringify(transport)}`)
      } else {
        json = await fetchOfficialOnce(url, cacheKey)
        transport = { transport: 'direct', official_url: url, fetched_at: new Date().toISOString() }
        console.error(`[official-fetch] ${cacheKey} ${JSON.stringify(transport)}`)
      }
      fetched = true
      break
    } catch (error) {
      lastError = error
      console.error(`[official-fetch] ${cacheKey} attempt=${attempt}/${FETCH_ATTEMPTS} failed: ${error.message}`)
      if (!isRetriable(error)) break
      if (attempt < FETCH_ATTEMPTS) {
        await new Promise((r) => setTimeout(r, BACKOFF_MS[attempt - 1] ?? 3_000))
      }
    }
  }
  if (!fetched) throw lastError

  // 持久化留在 retry loop **外**。寫檔失敗（EACCES／ENOSPC／EISDIR）是本機問題，
  // 網路那邊已經成功了，回頭重抓一次官方站毫無意義。
  if (isOfficialNoDataResponse(json)) {
    console.error(`[official-fetch] ${cacheKey} 官方回查無資料，不寫 cache（可能尚未公布，下一輪重抓）`)
  } else {
    fs.writeFileSync(cached, JSON.stringify(json))
  }
  await new Promise((r) => setTimeout(r, 1200)) // 官方站禮貌間隔
  return { json, fromCache: false, raw_sha256: freezeRaw(json), ...(transport ? { transport } : {}) }
}

const rocDotToIso = (value) => {
  const m = String(value ?? '').trim().match(/^(\d{3})[./](\d{2})[./](\d{2})$/)
  return m ? `${Number(m[1]) + 1911}-${m[2]}-${m[3]}` : null
}

const rocChineseToIso = (value) => {
  const m = String(value ?? '').trim().match(/^(\d{3})年(\d{2})月(\d{2})日$/)
  return m ? `${Number(m[1]) + 1911}-${m[2]}-${m[3]}` : null
}

const firstNumber = (value) => {
  const match = String(value ?? '').replaceAll(',', '').match(/-?\d+(?:\.\d+)?/)
  if (!match) return null
  const parsed = Number(match[0])
  return Number.isFinite(parsed) ? parsed : null
}

/**
 * 除權息還原總報酬。多事件按日期序處理，股利與認購款都依事件發生前持股數計。
 *
 * 單一純現金事件退化為 (P1 + cash) / P0 - 1；
 * 含配股事件退化為 (P1 * (1 + stockRatio) + cash) / P0 - 1。
 */
export function adjustedTotalReturnPct(startClose, endClose, events = []) {
  let shares = 1
  let cashflow = 0
  for (const event of [...events].sort((a, b) => String(a.date).localeCompare(String(b.date)))) {
    const heldBefore = shares
    const cash = Number(event.cash_dividend ?? 0)
    const stockRatio = Number(event.stock_dividend_ratio ?? 0)
    const subscriptionRatio = Number(event.subscription_ratio ?? 0)
    const subscriptionPrice = Number(event.subscription_price ?? 0)
    cashflow += heldBefore * cash
    cashflow -= heldBefore * subscriptionRatio * subscriptionPrice
    shares = heldBefore * (1 + stockRatio + subscriptionRatio)
  }
  return ((endClose * shares + cashflow) / startClose - 1) * 100
}

/**
 * 取「基期收盤之後、期末收盤之前（含）」的兩市公司行動。
 *
 * TWSE 必須走歷史 TWT49U；MI_INDEX 的 X 只代表「無比較」，不能當除權息事件。
 * 含權事件再走 TWT49UDetail 拆出現金、配股與現增。TPEx 以 live openapi
 * 為主，累積帳本只補 live 滾動窗之外的事件。
 */
export async function loadOfficialCorporateActions(baseline, endDate) {
  const twseHistory = await fetchOfficial(
    `https://www.twse.com.tw/rwd/zh/exRight/TWT49U?startDate=${ymd(baseline)}&endDate=${ymd(endDate)}&response=json`,
    `twse_exright_${ymd(baseline)}_${ymd(endDate)}`,
  )
  const tpexLive = await fetchOfficial(
    'https://www.tpex.org.tw/openapi/v1/tpex_exright_prepost',
    'tpex_exright_prepost',
  )

  const events = { twse: new Map(), tpex: new Map() }
  const sources = [{
    source_id: 'twse_corporate_actions',
    market: 'twse',
    endpoint: 'TWSE TWT49U',
    returned_date: endDate,
    date_semantics: 'query_end_date',
    raw_sha256: twseHistory.raw_sha256,
  }, {
    source_id: 'tpex_corporate_actions',
    market: 'tpex',
    endpoint: 'TPEx tpex_exright_prepost',
    returned_date: endDate,
    date_semantics: 'request_as_of_endpoint_response_date_null',
    raw_sha256: tpexLive.raw_sha256,
  }]
  const append = (market, code, event) => {
    if (!events[market].has(code)) events[market].set(code, [])
    events[market].get(code).push(event)
  }

  const twseFields = twseHistory.json.fields ?? []
  const twseIndex = {
    date: colIndex(twseFields, '資料日期'),
    code: colIndex(twseFields, '股票代號'),
    value: colIndex(twseFields, '權值+息值'),
    kind: colIndex(twseFields, '權/息'),
    detail: colIndex(twseFields, '詳細資料'),
  }
  for (const row of twseHistory.json.data ?? []) {
    const date = rocChineseToIso(row[twseIndex.date])
    const code = String(row[twseIndex.code] ?? '').trim()
    if (!date || date <= baseline || date > endDate || !/^[1-9]\d{3}$/.test(code)) continue
    const kind = String(row[twseIndex.kind] ?? '').trim()
    let cash = num(row[twseIndex.value]) ?? 0
    let stockRatio = 0
    let subscriptionRatio = 0
    let subscriptionPrice = 0
    let sourceEvidenceId = 'twse_corporate_actions'
    if (kind.includes('權')) {
      const detailParts = String(row[twseIndex.detail] ?? '')
        .replace(/[^\w,.-]/g, '')
        .split(',')
      if (detailParts.length !== 2 || !detailParts[0] || !detailParts[1]) {
        throw new Error(`TWSE TWT49U 詳細資料 key 不合法：${row[twseIndex.detail]}`)
      }
      const detail = await fetchOfficial(
        `https://www.twse.com.tw/rwd/zh/exRight/TWT49UDetail?STK_NO=${detailParts[0]}&T1=${detailParts[1]}&response=json`,
        `twse_exright_detail_${detailParts[0]}_${detailParts[1]}`,
      )
      const detailFields = detail.json.fields ?? []
      const detailRow = detail.json.data?.[0]
      if (!detailRow) throw new Error(`TWSE TWT49UDetail ${code} 無資料`)
      const detailMap = Object.fromEntries(detailFields.map((field, index) => [field, detailRow[index]]))
      cash = firstNumber(detailMap['(每股配發現金股利)除息']) ?? 0
      stockRatio = (firstNumber(detailMap['A. 按普通股股東持股比例每千股無償配股']) ?? 0) / 1000
      subscriptionRatio = (firstNumber(detailMap['按股東持股比例每千股認購']) ?? 0) / 1000
      subscriptionPrice = firstNumber(detailMap['每股認購金額']) ?? 0
      sourceEvidenceId = `twse_corporate_action_detail_${code}_${date.replaceAll('-', '')}`
      sources.push({
        source_id: sourceEvidenceId,
        market: 'twse',
        endpoint: 'TWSE TWT49UDetail',
        returned_date: date,
        raw_sha256: detail.raw_sha256,
      })
    }
    append('twse', code, {
      date,
      cash_dividend: cash,
      stock_dividend_ratio: stockRatio,
      subscription_ratio: subscriptionRatio,
      subscription_price: subscriptionPrice,
      source_evidence_id: sourceEvidenceId,
    })
  }

  const liveKeys = new Set()
  for (const row of tpexLive.json ?? []) {
    const date = rocToIso(row.ExRrightsExDividendDate)
    const code = String(row.SecuritiesCompanyCode ?? '').trim()
    if (!date || date <= baseline || date > endDate || !/^[1-9]\d{3}$/.test(code)) continue
    liveKeys.add(`${code}:${date}`)
    append('tpex', code, {
      date,
      cash_dividend: num(row.CashDividend) ?? 0,
      stock_dividend_ratio: num(row.StockDividendRatio) ?? 0,
      subscription_ratio: num(row.SubscriptionRatioToNewSharesIssued) ?? 0,
      subscription_price: num(row.SubscriptionPricePerShare) ?? 0,
      source_evidence_id: 'tpex_corporate_actions',
    })
  }

  const ledgerPath = path.join(podcastDir, 'data/tpex-corporate-actions.json')
  const ledgerUsed = []
  if (fs.existsSync(ledgerPath)) {
    const ledger = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'))
    for (const [code, codeEvents] of Object.entries(ledger.events ?? {})) {
      if (!/^[1-9]\d{3}$/.test(code)) continue
      for (const event of codeEvents) {
        const date = String(event.date ?? '')
        if (!date || date <= baseline || date > endDate || liveKeys.has(`${code}:${date}`)) continue
        append('tpex', code, {
          date,
          cash_dividend: Number(event.cash ?? 0),
          stock_dividend_ratio: Number(event.stock_ratio ?? 0),
          subscription_ratio: Number(event.sub_ratio ?? 0),
          subscription_price: Number(event.sub_price ?? 0),
          source_evidence_id: 'tpex_corporate_actions_ledger',
        })
        ledgerUsed.push(`${code}:${date}`)
      }
    }
    if (ledgerUsed.length) {
      sources.push({
        source_id: 'tpex_corporate_actions_ledger',
        market: 'tpex',
        endpoint: 'data/tpex-corporate-actions.json',
        returned_date: ledger.covered_to ?? endDate,
        date_semantics: 'cumulative_ledger_coverage_end',
        raw_sha256: freezeRaw(ledger),
        fallback_events_used: ledgerUsed.sort(),
      })
    }
  }

  for (const market of Object.keys(events)) {
    for (const codeEvents of events[market].values()) {
      codeEvents.sort((a, b) => a.date.localeCompare(b.date))
    }
  }
  return { events, sources }
}

/**
 * 兩市公司 master，加上 TWSE「最近上市公司」的首日 fallback。
 *
 * t187ap03_L 不是逐筆即時 master。2026-07-28 新上市的 7689 大鵬科CLMX，
 * 到 2026-07-29 的出表仍停在 1150727，導致「已在 MI_INDEX 股票桶」卻被
 * must_exist_in_official_master 排掉。recent-listing endpoint 明列股票上市
 * 買賣日，所以只在 listing_date <= asOf 且 primary master 尚未出現時補入。
 */
export async function loadOfficialCompanyMaster(asOf, { twseCandidateCodes = null } = {}) {
  const twse = await fetchOfficial(
    'https://openapi.twse.com.tw/v1/opendata/t187ap03_L',
    'twse_master',
  )
  const tpex = await fetchOfficial(
    'https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap03_O',
    'tpex_master',
  )
  const recent = await fetchOfficial(
    'https://www.twse.com.tw/rwd/zh/company/newlisting?response=json',
    'twse_newlisting',
  )

  const master = new Map()
  const twseReturnedDate = rocToIso(twse.json.find((row) => row['出表日期'])?.['出表日期'])
  const tpexReturnedDate = rocToIso(tpex.json.find((row) => row.Date)?.Date)
  for (const row of twse.json) {
    const code = String(row['公司代號'] ?? '').trim()
    if (!code) continue
    master.set(code, {
      industry_code: String(row['產業別'] ?? '').trim(),
      name: String(row['公司簡稱'] ?? '').trim(),
      market: 'twse',
      master_source: 't187ap03_L',
    })
  }
  for (const row of tpex.json) {
    const code = String(row.SecuritiesCompanyCode ?? '').trim()
    if (!code || master.has(code)) continue
    master.set(code, {
      industry_code: String(row.SecuritiesIndustryCode ?? '').trim(),
      name: String(row.CompanyAbbreviation ?? row.CompanyName ?? '').trim(),
      market: 'tpex',
      master_source: 'mopsfin_t187ap03_O',
    })
  }

  const fields = recent.json.fields ?? recent.json.tables?.[0]?.fields ?? []
  const data = recent.json.data ?? recent.json.tables?.[0]?.data ?? []
  const codeIdx = colIndex(fields, '公司代號')
  const nameIdx = colIndex(fields, '公司簡稱')
  const dateIdx = colIndex(fields, '股票上市買賣日期')
  const fallbackCodes = []
  const candidateSet = twseCandidateCodes ? new Set(twseCandidateCodes) : null
  for (const row of data) {
    const code = String(row[codeIdx] ?? '').trim()
    const listedAt = rocDotToIso(row[dateIdx])
    if (
      !/^[1-9]\d{3}$/.test(code)
      || !listedAt
      || listedAt > asOf
      || master.has(code)
      || (candidateSet && !candidateSet.has(code))
    ) continue
    master.set(code, {
      industry_code: '',
      name: String(row[nameIdx] ?? '').trim(),
      market: 'twse',
      master_source: 'twse_company_newlisting',
      listed_at: listedAt,
    })
    fallbackCodes.push(code)
  }

  return {
    master,
    fallback_codes: fallbackCodes.sort(),
    sources: [
      {
        source_id: 'twse_master',
        market: 'twse',
        endpoint: 'TWSE t187ap03_L',
        returned_date: twseReturnedDate,
        raw_sha256: twse.raw_sha256,
      },
      {
        source_id: 'tpex_master',
        market: 'tpex',
        endpoint: 'TPEx mopsfin_t187ap03_O',
        returned_date: tpexReturnedDate,
        raw_sha256: tpex.raw_sha256,
      },
      {
        source_id: 'twse_recent_listings',
        market: 'twse',
        endpoint: 'TWSE company/newlisting',
        // 此 endpoint 的 response date 為 null；returned_date 是本次查詢的 as-of，
        // 不是偽造的來源回報日期。語意另以 date_semantics 明載。
        returned_date: asOf,
        date_semantics: 'request_as_of_endpoint_response_date_null',
        fallback_codes_used: fallbackCodes.sort(),
        raw_sha256: recent.raw_sha256,
      },
    ],
  }
}

/**
 * 用欄名取值。找不到就 throw——**禁位置 fallback**。
 * EP36 事故是 row[2] 這種位置取值：官方改欄序時會靜默拿到別欄，
 * 而欄名找不到至少是明確失敗。
 */
export function colIndex(fields, ...candidates) {
  const norm = (s) => String(s).replace(/\s|　/g, '')
  for (const c of candidates) {
    const i = fields.findIndex((f) => norm(f) === norm(c))
    if (i !== -1) return i
  }
  for (const c of candidates) {
    const i = fields.findIndex((f) => norm(f).includes(norm(c)))
    if (i !== -1) return i
  }
  throw new Error(`欄名找不到：${candidates.join('／')}（實際欄：${fields.slice(0, 12).join('、')}…）`)
}

export const num = (s) => {
  const t = String(s ?? '').replace(/,/g, '').trim()
  if (t === '' || t === '--' || t === '---') return null
  const v = Number(t)
  return Number.isFinite(v) ? v : null
}

/** ROC 民國日 → ISO */
export const rocToIso = (s) => {
  const t = String(s ?? '').trim().replace(/\//g, '')
  if (!/^\d{7}$/.test(t)) return null
  return `${Number(t.slice(0, 3)) + 1911}-${t.slice(3, 5)}-${t.slice(5, 7)}`
}

export const ymd = (iso) => iso.replace(/-/g, '')
export const rocSlash = (iso) => {
  const [y, m, d] = iso.split('-')
  return `${Number(y) - 1911}/${m}/${d}`
}
