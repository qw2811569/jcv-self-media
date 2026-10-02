#!/usr/bin/env node
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { colIndex, num, fetchOfficial, podcastDir as marketFetchPodcastDir, rocSlash } from './lib/market-fetch.mjs'
import { writeJsonAtomic } from './collect-candidate-financials.mjs'
import { parseTwseDay, parseTpexDay } from './collect-reveal-scan.mjs'
import { parseDisclosureLedger, resolveDisclosedMarkers } from './lib/disclosure-ledger.mjs'

export const hash = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex')
export const canonical = (v) => Array.isArray(v) ? v.map(canonical) : v && typeof v === 'object'
  ? Object.fromEntries(Object.keys(v).sort().map((key) => [key, canonical(v[key])])) : v
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

// prefix 對齊 market-fetch 原生 cache key：tpex_q_ 是 collect-market-pack／
// collect-sector-board 兩支日常 cron 已經在寫的 key；舊版讀 tpexq_ 是另一個
// keyspace（collect-reveal-daily／scan_biaotai 專用，每集才手動跑一次），
// clean run 靠不到它，逼近全 null。改讀 tpex_q_ 後，日常 cron 兩週歷史直接可用，
// 不必為了補這一源多打 10 次官方站。
const RESEARCH_SOURCE_TABLE = [['mi_', 'twse', 'price'], ['tpex_q_', 'tpex', 'price'], ['t86_', 'twse', 'flow'], ['tpex_detail_', 'tpex', 'flow']]

// URL 與 collect-market-pack.mjs／collect-sector-board.mjs 逐字同源，避免另造
// 一份可能跟官方參數格式不一致的第三份實作。
const RESEARCH_SOURCE_URL = {
  mi_: (date, compact) => `https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=${compact}&type=ALL&response=json`,
  tpex_q_: (date) => `https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes?date=${rocSlash(date)}&response=json`,
  t86_: (date, compact) => `https://www.twse.com.tw/rwd/zh/fund/T86?date=${compact}&selectType=ALLBUT0999&response=json`,
  tpex_detail_: (date) => `https://www.tpex.org.tw/www/zh-tw/insti/dailyTrade?date=${rocSlash(date)}&type=Daily&response=json`,
}

function validateResearchRequest({ episodeArg, asOfDate, stockIds }) {
  if (!/^ep[1-9][0-9]*$/u.test(episodeArg ?? '')) throw Error('INVALID_RESEARCH_EPISODE')
  const instant = new Date(`${asOfDate}T00:00:00Z`)
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(asOfDate ?? '') || !Number.isFinite(instant.getTime()) || instant.toISOString().slice(0, 10) !== asOfDate) throw Error('INVALID_RESEARCH_DATE')
  if (!Array.isArray(stockIds) || !stockIds.length || stockIds.some((id) => typeof id !== 'string' || !/^\d{4}$/u.test(id))) throw Error('INVALID_RESEARCH_STOCKS')
}

function researchWindowDates(asOfDate) {
  const dates = []
  const end = new Date(`${asOfDate}T00:00:00Z`)
  for (let offset = 13; offset >= 0; offset -= 1) {
    const day = new Date(end); day.setUTCDate(day.getUTCDate() - offset)
    if (![0, 6].includes(day.getUTCDay())) dates.push(day.toISOString().slice(0, 10))
  }
  return dates
}

/**
 * 零網路 projection 的前置補件：把過去兩週會用到的 4 源官方原件補進
 * `.cache/official` + content-addressed `data/raw`。只補缺的 cell，
 * 已存在（含日常 cron 已寫的 tpex_q_／mi_／t86_／tpex_detail_）一律重用，
 * 不重抓；避免 10 天 × 4 源 = 40 次官方站請求的過度重抓。
 *
 * transport 可注入（測試／隔離 root 用 fixture）；不注入時預設走
 * market-fetch 的 fetchOfficial —— 但那支內部 podcastDir 是它自己
 * import.meta.url 算出來的實體路徑，不吃呼叫端的 podcastRoot 參數。
 * 所以只有呼叫端的 podcastRoot 真的等於那個實體路徑時才准用預設值，
 * 否則會在不知情下把資料寫進真正的正式 root（隔離環境的大忌）。
 * 隔離環境要嘛整支程式連同 tools/ 一起實體複製到隔離 root 下跑
 * （import.meta.url 自然對齊），要嘛自己傳一個寫隔離 root 的 transport。
 */
export async function collectResearchMarketHistory({ podcastRoot, episodeArg, asOfDate, stockIds, transport, forceRefresh = false }) {
  validateResearchRequest({ episodeArg, asOfDate, stockIds })
  const root = path.resolve(podcastRoot)
  const effectiveTransport = transport ?? ((url, cacheKey, options) => {
    if (root !== marketFetchPodcastDir) throw Error('RESEARCH_COLLECT_ROOT_MISMATCH')
    return fetchOfficial(url, cacheKey, options)
  })
  const dates = researchWindowDates(asOfDate)
  const fetched = []
  const reused = []
  const gaps = []
  for (const date of dates) {
    const compact = date.replaceAll('-', '')
    const dayStatus = {}
    for (const [prefix, market, kind] of RESEARCH_SOURCE_TABLE) {
      if (kind === 'flow' && dayStatus.twse === 'CLOSED' && dayStatus.tpex === 'CLOSED') continue
      const cacheKey = `${prefix}${compact}`
      const url = RESEARCH_SOURCE_URL[prefix](date, compact)
      try {
        const result = await effectiveTransport(url, cacheKey, { forceRefresh })
        const json = result?.json
        // EP38 事故錨點：官方回應若冒出別的日期，寧可整批停下也不能讓它
        // 放入研究成品。transport 可留原始壞回應供稽核，但錯日期不能
        // 形成成功交付。not-retriable：這是資料錯誤不是網路錯誤。
        if (json?.date != null && String(json.date) !== compact) {
          throw Object.assign(Error(`RESEARCH_COLLECT_DATE_MISMATCH ${cacheKey} requested=${compact} returned=${json.date}`), { retriable: false })
        }
        if (kind === 'price') {
          dayStatus[market] = (market === 'twse' ? parseTwseDay : parseTpexDay)(json, date).status
        }
        const bucket = result?.fromCache ? reused : fetched
        bucket.push({ date, prefix, market, kind, cacheKey })
      } catch (error) {
        // 只有明確標記 retriable（連線層／5xx 這類網路問題）才記成 gap 續跑；
        // schema 壞掉、日期漂移、root 不符都是資料誠實問題，整批停下不裝沒事
        // ——不能把「這源這次抓不到」跟「這源給了錯資料」用同一種沉默吞掉。
        if (error?.retriable === true) { gaps.push({ date, prefix, market, kind, cacheKey, reason: error.message }); continue }
        throw error
      }
    }
  }
  return { ok: gaps.length === 0, fetched, reused, gaps }
}

function readPinned(root, relative) {
  if (path.isAbsolute(relative) || relative.split('/').some((part) => !part || part === '..' || part === '.') || relative.includes('\\')) throw Error('UNSAFE_RESEARCH_PATH')
  let file = root
  for (const part of relative.split('/')) {
    file = path.join(file, part)
    if (fs.lstatSync(file).isSymbolicLink()) throw Error('RESEARCH_SYMLINK')
  }
  const bytes = fs.readFileSync(file)
  return { json: JSON.parse(bytes), receipt: { path: relative, sha256: hash(bytes), bytes: bytes.length } }
}

export function parseResearchMarketDay(json, { market, kind, date, stockIds }) {
  if (json.date !== date.replaceAll('-', '') || String(json.stat).toLowerCase() !== 'ok') throw Error(`RESEARCH_DATE_OR_STATUS ${market} ${kind} ${date}`)
  const table = kind === 'price'
    ? json.tables?.find((t) => t.fields?.includes(market === 'twse' ? '收盤價' : '收盤'))
    : market === 'twse' ? json : json.tables?.find((t) => t.fields?.includes('三大法人買賣超股數合計'))
  if (!table?.data?.length) throw Error(`RESEARCH_TABLE_MISSING ${market} ${kind}`)
  const field = (row, name) => {
    return row[colIndex(table.fields, name)]
  }
  const number = (row, name) => {
    const value = num(field(row, name))
    return Number.isFinite(value) ? value : null
  }
  if (kind === 'flow' && market === 'tpex') {
    const expected = ['代號', '名稱', ...Array.from({ length: 7 }, () => ['買進股數', '賣出股數', '買賣超股數']).flat(), '三大法人買賣超股數合計']
    if (JSON.stringify(table.fields) !== JSON.stringify(expected)) throw Error('TPEX_FLOW_HEADER_DRIFT')
  }
  const rows = {}
  for (const row of table.data) {
    const id = String(field(row, market === 'twse' ? '證券代號' : '代號')).trim()
    if (!stockIds.includes(id)) continue
    const output = { stock_id: id, name: String(field(row, market === 'twse' ? '證券名稱' : '名稱')).trim(), market }
    if (kind === 'price') {
      for (const [key, twse, tpex] of [['open', '開盤價', '開盤'], ['high', '最高價', '最高'], ['low', '最低價', '最低'], ['close', '收盤價', '收盤'], ['volume_shares', '成交股數', '成交股數'], ['turnover_ntd', '成交金額', '成交金額(元)']]) {
        output[key] = number(row, market === 'twse' ? twse : tpex)
      }
      output.pe_raw = market === 'twse' ? field(row, '本益比') : null
      const pe = market === 'twse' ? number(row, '本益比') : null
      output.pe = pe > 0 ? pe : null
      output.pb = null
    } else if (market === 'twse') {
      output.foreign_ex_dealer_net_shares = number(row, '外陸資買賣超股數(不含外資自營商)')
      output.foreign_dealer_net_shares = number(row, '外資自營商買賣超股數')
      output.trust_net_shares = number(row, '投信買賣超股數')
      output.dealer_net_shares = number(row, '自營商買賣超股數')
      output.total_net_shares = number(row, '三大法人買賣超股數')
    } else {
      const v = row.map((cell, i) => i < 2 ? cell : num(cell))
      if (v.slice(2).some((n) => !Number.isFinite(n))) throw Error(`TPEX_FLOW_NUMBER ${id}`)
      for (let i = 2; i <= 20; i += 3) if (v[i] - v[i + 1] !== v[i + 2]) throw Error(`TPEX_FLOW_IDENTITY ${id}`)
      if (v[4] + v[7] !== v[10] || v[16] + v[19] !== v[22] || v[10] + v[13] + v[22] !== v[23]) throw Error(`TPEX_FLOW_TOTAL ${id}`)
      Object.assign(output, { foreign_ex_dealer_net_shares: v[4], foreign_dealer_net_shares: v[7], trust_net_shares: v[13], dealer_net_shares: v[22], total_net_shares: v[23] })
    }
    if (kind === 'flow') {
      output.actual_institutional_net_ntd = null
      const legs = ['foreign_ex_dealer_net_shares', 'foreign_dealer_net_shares', 'trust_net_shares', 'dealer_net_shares'].map((key) => output[key])
      if (legs.every(Number.isFinite) && legs.reduce((a, b) => a + b, 0) !== output.total_net_shares) throw Error(`FLOW_TOTAL ${id}`)
    }
    rows[id] = output
  }
  return rows
}

// 行情覆蓋獨立於財務／正式選股池。只讀既有來源，可先查覆蓋而不改正在消費的 manifest。
export function resolveResearchMarketCoverage({ podcastRoot, episodeArg, asOfDate, stockIds }) {
  validateResearchRequest({ episodeArg, asOfDate, stockIds })
  const root = path.resolve(podcastRoot)
  const ids = new Set(stockIds)
  const sourceRefs = []
  const taxonomy = readPinned(root, 'data/sector-taxonomy.json')
  sourceRefs.push(taxonomy.receipt)
  for (const members of Object.values(taxonomy.json.groups)) for (const id of members) ids.add(id)
  const revealPath = `${episodeArg}/reveal-daily.json`
  if (fs.existsSync(path.join(root, revealPath))) {
    const reveal = readPinned(root, revealPath)
    sourceRefs.push(reveal.receipt)
    for (const id of Object.keys(reveal.json.series ?? {})) ids.add(id)
  }
  const ledgerPath = 'holdings-disclosure-ledger.json'
  if (fs.existsSync(path.join(root, ledgerPath))) {
    const ledger = readPinned(root, ledgerPath)
    sourceRefs.push(ledger.receipt)
    for (const [id, marker] of resolveDisclosedMarkers(parseDisclosureLedger(ledger.json), asOfDate)) {
      if (marker === '持倉') ids.add(id)
    }
  }
  return { orderedIds: [...ids].sort(), sourceRefs, groups: taxonomy.json.groups }
}

export function buildResearchMarketHistory({ podcastRoot, episodeArg, asOfDate, stockIds }) {
  const { orderedIds, sourceRefs, groups } = resolveResearchMarketCoverage({ podcastRoot, episodeArg, asOfDate, stockIds })
  const root = path.resolve(podcastRoot)
  const dates = researchWindowDates(asOfDate)
  const candidates = orderedIds.map((stock_id) => ({ stock_id, series: [] }))
  const receipts = new Map()
  const gaps = []
  const closedDates = []
  for (const date of dates) {
    const parsed = {}
    const refs = {}
    const statuses = {}
    for (const [prefix, market, kind] of RESEARCH_SOURCE_TABLE) {
      if (kind === 'flow' && statuses.twse === 'CLOSED' && statuses.tpex === 'CLOSED') continue
      const cachePath = `.cache/official/${prefix}${date.replaceAll('-', '')}.json`
      if (!fs.existsSync(path.join(root, cachePath))) { gaps.push({ date, market, kind, reason: 'OFFICIAL_INPUT_NOT_COLLECTED_OR_NON_SESSION' }); continue }
      const cache = readPinned(root, cachePath)
      const sha = hash(JSON.stringify(canonical(cache.json)))
      const raw = readPinned(root, `data/raw/${sha}.json`)
      if (raw.receipt.sha256 !== sha) throw Error('RESEARCH_RAW_SHA_MISMATCH')
      receipts.set(raw.receipt.path, raw.receipt)
      if (kind === 'price') {
        statuses[market] = (market === 'twse' ? parseTwseDay : parseTpexDay)(raw.json, date).status
        if (statuses[market] === 'CLOSED') continue
      }
      parsed[`${market}_${kind}`] = parseResearchMarketDay(raw.json, { market, kind, date, stockIds: orderedIds })
      refs[`${market}_${kind}`] = raw.receipt.path
    }
    if (statuses.twse && statuses.tpex && statuses.twse !== statuses.tpex) throw Error(`RESEARCH_CALENDAR_DIVERGENCE ${date}`)
    if (statuses.twse === 'CLOSED' && statuses.tpex === 'CLOSED') { closedDates.push(date); continue }
    for (const candidate of candidates) {
      const price = parsed.twse_price?.[candidate.stock_id] ?? parsed.tpex_price?.[candidate.stock_id]
      const flow = price ? parsed[`${price.market}_flow`]?.[candidate.stock_id] : null
      if (!price || !flow) gaps.push({ date, stock_id: candidate.stock_id, reason: !price ? 'PRICE_ROW_MISSING' : 'FLOW_ROW_MISSING' })
      const prior = candidate.series.at(-1)?.price?.close
      candidate.series.push({ date, date_label: `${date}(${DAY_NAMES[new Date(`${date}T00:00:00Z`).getUTCDay()]})`, price: price ?? null, institutional: flow ?? null,
        raw_close_change_pct: prior > 0 && price?.close > 0 ? (price.close / prior - 1) * 100 : null,
        source_paths: price ? [refs[`${price.market}_price`], refs[`${price.market}_flow`]].filter(Boolean) : [] })
    }
  }
  const manifestPath = `${episodeArg}/editorial-intake-sources/research/market-history.json`
  const projectedAt = new Date().toISOString()
  const manifest = {
    version: 'research-market-history/v1', episode: episodeArg, as_of_date: asOfDate,
    retrieved_at: projectedAt, projected_at: projectedAt,
    retro_collected: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()) > asOfDate,
    dates: dates.filter((date) => !closedDates.includes(date)), official_closed_dates: closedDates,
    candidates, groups, selection_source_refs: sourceRefs,
    source_receipts: [...receipts.values()], gaps,
    policy: [
      '零網路整理既有 content-addressed 官方原件；projected_at 是整理時間，原抓取／公告時間未知，禁止回填成事前證據。',
      '開高低收為未還原價格；raw_close_change_pct 是收盤價格變動，除權息或資本事件未調整，不是正式開獎總報酬。',
      '成交金額為全市場該股成交；法人只提供真實淨股數。實際個股法人金額為 null，禁拿股數乘收盤價或 VWAP 充數。',
      '不同股票的淨股數不能當作等值資金移動；同時買 B 賣 A 也無法證明同一筆錢由 A 流向 B。',
      'TPEx 扁平重複欄名採既有已驗序列與算術見證；無雙層表頭身份再驗，整組對調風險仍在。',
      '本益比只取 MI_INDEX 原欄；零值或無欄即 null；全體 PB 與上櫃 PE 未補。',
      '群組沿用既有版本以便重播，不代表全市場或無偏樣本；工控組含3218大學光，該組分類待人工修訂，禁止據此宣稱純工控收益。',
      '行情另覆蓋截點前已揭露的持倉；只擴充研究資料，不增加正式選股、推定最新成交或把未知交易當續抱。',
    ],
  }
  const full = path.join(root, manifestPath)
  let parent = root
  for (const part of manifestPath.split('/')) {
    parent = path.join(parent, part)
    if (fs.existsSync(parent) && fs.lstatSync(parent).isSymbolicLink()) throw Error('RESEARCH_OUTPUT_SYMLINK')
  }
  if (fs.existsSync(full)) {
    const prior = readPinned(root, manifestPath).json
    const stable = (v) => JSON.stringify({ ...v, retrieved_at: null, projected_at: null, retro_collected: null })
    if (stable(prior) === stable(manifest)) return { manifest: prior, manifestPath, cacheHit: true }
  }
  writeJsonAtomic(full, manifest)
  return { manifest, manifestPath }
}
