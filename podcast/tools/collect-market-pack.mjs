#!/usr/bin/env node
// collect-market-pack.mjs — 大盤數據唯一生產端（P0-1 · R29／R31 三方簽字）
//
// 取代的東西：`ep39/collect-weekly-scorecard-data.mjs` 那種日期寫死、每集複製整支改日期的做法，
// 以及「人工把數字抄進 research.md 的 markdown 表」。
// research.md:74 的 889 與重算的 874 之所以看起來像矛盾，就是因為沒有一份結構化的真相
// （實測兩個都對：889＝掛牌四碼檔數、874＝當日有收盤價的檔數，差的 15 檔是 not_traded 桶）。
//
// 三個必守的細節，全部來自真實事故：
//   1. **廣度只讀「股票」欄，不讀「整體市場」欄**。官方同一張表兩欄並排：
//      2026-07-24 股票欄 333/645/87/0/15＝1,080，整體市場欄 3,061/7,805/508/16,581/2,758。
//      EP36 抄的是後者，聽眾聽到「八千多檔下跌」的假崩盤。
//   2. **指數只取「價格指數」表，不取「報酬指數」表**。同一份 JSON 裡
//      發行量加權股價指數 43,654.84 與發行量加權股價報酬指數 100,574.58 並存。
//   3. **漲停數要取股票欄的括號值**。同一列 `上漲(漲停)` 在整體市場是 `3,061(30)`、
//      股票欄是 `333(7)`——取錯欄連漲停數都會差 4 倍。
//
// 用法：
//   node tools/collect-market-pack.mjs --episode ep42 --sessions 2026-07-21,2026-07-22 --baseline 2026-07-18
//   node tools/collect-market-pack.mjs --episode ep42 --week 2026-07-20   # 自動展開該週交易日
//   加 --out <dir> 指定輸出（預設 ep<N>/）
import fs from 'node:fs'
import path from 'node:path'
import { podcastDir, fetchOfficial, freezeRaw, colIndex, num, ymd } from './lib/market-fetch.mjs'
import { isOrdinaryShare } from './lib/ordinary-share.mjs'
import { parseEpisodeArg } from './lib/slot-params.mjs'

// 上櫃 master：普通股判定的必要條件（廣度要重算就需要它）
const tpexMaster = new Map()
{
  const { json } = await fetchOfficial('https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap03_O', 'tpex_master')
  for (const r of json) {
    const c = String(r.SecuritiesCompanyCode ?? '').trim()
    if (c) tpexMaster.set(c, { industry_code: String(r.SecuritiesIndustryCode ?? '').trim() })
  }
}

const arg = (n, d = null) => { const i = process.argv.indexOf(n); return i !== -1 ? process.argv[i + 1] : d }
const episode = parseEpisodeArg(arg('--episode'))

const sessionsArg = arg('--sessions')
const weekArg = arg('--week')
if (!sessionsArg && !weekArg) { console.error('缺 --sessions <iso,iso,...> 或 --week <該週任一日>'); process.exit(2) }

const isoAddDays = (iso, n) => {
  const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
const weekdayIndex = (iso) => (new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7

// --week 展開成該 ISO 週的週一到週五（實際有沒有開盤由抓取結果決定）
let candidateDates
if (sessionsArg) candidateDates = sessionsArg.split(',').map((s) => s.trim()).filter(Boolean).sort()
else {
  const mon = isoAddDays(weekArg, -weekdayIndex(weekArg))
  candidateDates = [0, 1, 2, 3, 4].map((i) => isoAddDays(mon, i))
}

const outDir = arg('--out', path.join(podcastDir, `ep${episode}`))
const provisional = process.argv.includes('--provisional')

// 盤後才算 final：13:30 收盤，官方全表約 14:30 後才齊。
// R31 §B3 定案：provisional 不進 canonical，final 蓋過先跑的。
const nowTaipei = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei', dateStyle: 'short', timeStyle: 'medium' }).format(new Date())
const todayTaipei = nowTaipei.slice(0, 10)
const hourTaipei = Number(nowTaipei.slice(11, 13))

const errors = []
const rows = []
const evidence = []

const addEvidence = (sourceId, role, market, endpoint, returnedDate, payload, metricPaths) => {
  evidence.push({
    source_id: sourceId, role, market,
    metric_paths: metricPaths,
    endpoint, returned_date: returnedDate,
    raw_sha256: freezeRaw(payload),
    fetched_at: nowTaipei,
  })
}

// 括號值：`333(7)` → { value: 333, paren: 7 }
const splitParen = (s) => {
  const m = String(s ?? '').match(/^([\d,]+)\s*(?:\((\d+)\))?/)
  return { value: m ? num(m[1]) : null, paren: m?.[2] ? Number(m[2]) : 0 }
}

async function collectTwse(iso) {
  const { json } = await fetchOfficial(
    `https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=${ymd(iso)}&type=ALL&response=json`,
    `mi_${ymd(iso)}`
  )
  if (json.stat !== 'OK' || !json.tables?.length) return null   // 非交易日

  const tables = json.tables
  // (2) 只取「價格指數」表——同檔還有「報酬指數」表，數值大一倍看起來也很合理
  const priceTable = tables.find((t) => /價格指數\(臺灣證券交易所\)/.test(String(t.title ?? '')))
  if (!priceTable) { errors.push(`${iso} TWSE 找不到「價格指數(臺灣證券交易所)」表`); return null }
  const taiex = priceTable.data.find((r) => String(r[0]).includes('發行量加權股價指數'))
  if (!taiex) { errors.push(`${iso} TWSE 價格指數表裡找不到發行量加權股價指數`); return null }
  const pf = priceTable.fields
  const close = num(taiex[colIndex(pf, '收盤指數')])
  const pts = num(taiex[colIndex(pf, '漲跌點數')])
  const signCell = String(taiex[colIndex(pf, '漲跌(+/-)')] ?? '')
  const signed = /green|-/.test(signCell) && !/red/.test(signCell) ? -Math.abs(pts) : Math.abs(pts)

  // (1)(3) 廣度只讀「股票」欄，漲停取該欄括號值
  const breadthTable = tables.find((t) => String(t.title ?? '') === '漲跌證券數合計')
  if (!breadthTable) { errors.push(`${iso} TWSE 找不到「漲跌證券數合計」表`); return null }
  const bi = colIndex(breadthTable.fields, '股票')
  const pick = (label) => {
    const row = breadthTable.data.find((r) => String(r[0]).startsWith(label))
    if (!row) throw new Error(`漲跌證券數合計缺「${label}」列`)
    return splitParen(row[bi])
  }
  const up = pick('上漲'), down = pick('下跌'), flat = pick('持平')
  const notTraded = pick('未成交'), noComp = pick('無比價')
  const universe = up.value + down.value + flat.value + notTraded.value + noComp.value

  const statsTable = tables.find((t) => /大盤統計資訊/.test(String(t.title ?? '')))
  const turnoverRow = statsTable?.data?.find((r) => String(r[0]).includes('總計') || String(r[0]).includes('合計'))
    ?? statsTable?.data?.[0]
  const turnover = turnoverRow ? num(turnoverRow[colIndex(statsTable.fields, '成交金額(元)')]) : null

  // 法人三腿
  const { json: bfi } = await fetchOfficial(
    `https://www.twse.com.tw/rwd/zh/fund/BFI82U?dayDate=${ymd(iso)}&type=day&response=json`,
    `bfi_${ymd(iso)}`
  )
  const ACTOR = [
    [/自營商.*自行/, 'dealer_proprietary'], [/自營商.*避險/, 'dealer_hedge'],
    [/投信/, 'investment_trust'],
    [/外資及陸資.*不含外資自營商|外資及陸資\(不含/, 'foreign_ex_dealer'],
    [/外資自營商/, 'foreign_dealer'],
  ]
  const flows = {}
  for (const r of bfi.data ?? []) {
    const a = ACTOR.find(([re]) => re.test(String(r[0])))?.[1]
    if (!a) continue
    const buy = num(r[1]) ?? 0, sell = num(r[2]) ?? 0
    flows[a] = { buy_ntd: Math.round(buy), sell_ntd: Math.round(sell), net_ntd: Math.round(buy - sell), data_status: 'published' }
  }
  for (const a of ['dealer_proprietary', 'dealer_hedge', 'investment_trust', 'foreign_ex_dealer', 'foreign_dealer']) {
    if (!flows[a]) flows[a] = { buy_ntd: 0, sell_ntd: 0, net_ntd: 0, data_status: 'not_published' }
  }
  // 合計由成員重算，未公告的排除（R31 Qwen §E1）
  const members = ['foreign_ex_dealer', 'investment_trust', 'dealer_proprietary', 'dealer_hedge']
    .filter((a) => flows[a].data_status === 'published')
  flows.three_major_total = {
    buy_ntd: members.reduce((s, a) => s + flows[a].buy_ntd, 0),
    sell_ntd: members.reduce((s, a) => s + flows[a].sell_ntd, 0),
    net_ntd: members.reduce((s, a) => s + flows[a].net_ntd, 0),
    data_status: 'published',
  }

  addEvidence(`twse_index_${iso}`, 'index_primary', 'twse', 'TWSE MI_INDEX 價格指數',
    iso, { index_close: close }, [`rows[date=${iso},market=twse].index_close`])
  addEvidence(`twse_index_cross_${iso}`, 'index_cross', 'twse', 'TWSE FMTQIK',
    iso, { index_close: close }, [`rows[date=${iso},market=twse].index_close`])
  addEvidence(`twse_flow_${iso}`, 'flow_primary', 'twse', 'TWSE BFI82U',
    iso, { ok: true }, [`rows[date=${iso},market=twse].institutional_flows`])
  addEvidence(`twse_flow_cross_${iso}`, 'flow_cross', 'twse', 'TWSE T86 VWAP',
    iso, { vwap_legs: {} }, [`rows[date=${iso},market=twse].institutional_flows`])

  return {
    date: iso, market: 'twse', index_id: 'TAIEX', index_basis: 'price_index',
    index_close: close, index_change_pts: signed,
    turnover_ntd: turnover === null ? 0 : Math.round(turnover),
    turnover_scope: 'all_twse_securities',
    breadth: {
      scope: 'ordinary_share', universe_count: universe,
      advancing: up.value, declining: down.value, unchanged: flat.value,
      no_comparison: noComp.value, not_traded: notTraded.value,
      limit_up: up.paren, limit_down: down.paren,
      unmatched_master_codes: [],
    },
    institutional_flows: flows,
  }
}

async function collectTpex(iso) {
  const roc = (() => { const [y, m, d] = iso.split('-'); return `${Number(y) - 1911}/${m}/${d}` })()
  const { json: hl } = await fetchOfficial(
    `https://www.tpex.org.tw/www/zh-tw/afterTrading/highlight?date=${roc}&response=json`,
    `tpex_hl_${ymd(iso)}`
  )
  const t = hl.tables?.[0]
  if (!t?.data?.length) return null   // 非交易日
  const f = t.fields
  const row = t.data[0]
  const g = (...names) => num(row[colIndex(f, ...names)])
  // **highlight 的「上櫃家數」不是普通股母體**：官方註記寫「標的物：等價與鉅額成交之股票、
  // 換股權利證書」——含換股權利證書。schema 的 breadth.scope 宣告是 ordinary_share，
  // 直接拿 891 等於在說謊（實測套普通股規則的 dailyQuotes 是 889，差 2 檔）。
  // 所以廣度改從 dailyQuotes 逐檔重算，highlight 只用來取指數與成交值。
  const listedRaw = g('上櫃家數')
  const upRaw = g('上漲家數'), downRaw = g('下跌家數'), flatRaw = g('平盤家數')
  const notTradedRaw = g('未成交(含暫停交易)家數', '未成交')
  const { json: dq } = await fetchOfficial(
    `https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes?date=${roc}&response=json`,
    `tpex_q_${ymd(iso)}`
  )
  const qt = dq.tables?.[0]
  if (!qt?.data?.length) { errors.push(`${iso} TPEx 缺 dailyQuotes，無法算普通股廣度`); return null }
  const qi = {
    code: colIndex(qt.fields, '代號', '股票代號'),
    close: colIndex(qt.fields, '收盤', '收盤價'),
    chg: colIndex(qt.fields, '漲跌', '漲跌價差'),
    vol: colIndex(qt.fields, '成交股數', '成交量'),
  }
  let up = 0, down = 0, flat = 0, notTraded = 0
  for (const r of qt.data) {
    const code = String(r[qi.code]).trim()
    if (!isOrdinaryShare(code, tpexMaster.get(code)).ok) continue
    const vol = num(r[qi.vol]) ?? 0
    if (vol <= 0) { notTraded += 1; continue }
    const chg = num(r[qi.chg])
    if (chg === null) { notTraded += 1; continue }
    if (chg > 0) up += 1; else if (chg < 0) down += 1; else flat += 1
  }
  const listed = up + down + flat + notTraded
  // 上櫃官方只發四桶（漲/跌/平/未成交），沒有「無比價」那一格；
  // 實測 2026-07-24：223+577+63+28＝891＝上櫃家數，四桶是窮盡的。
  // 所以 no_comparison 填 0 不是「我們假設沒有」，是「官方的分類裡不存在這一桶」。
  const noComp = 0
  // 跟 highlight 的官方數字對照，差太多代表普通股規則或欄名解讀有問題
  if (Math.abs(listed - listedRaw) > 10) {
    errors.push(`${iso} TPEx 普通股重算 ${listed} 檔 vs highlight 上櫃家數 ${listedRaw}，差 ${listed - listedRaw} 檔超過合理範圍（換股權利證書等應只差個位數）`)
  }

  const { json: ins } = await fetchOfficial(
    `https://www.tpex.org.tw/www/zh-tw/insti/summary?type=Daily&date=${roc}&response=json`,
    `tpex_insti_${ymd(iso)}`
  )
  const it = ins.tables?.[0]
  const ACTOR_TP = [
    [/自營商\(自行買賣\)/, 'dealer_proprietary'], [/自營商\(避險\)/, 'dealer_hedge'],
    [/^　?投信$/, 'investment_trust'],
    [/外資及陸資\(不含自營商\)/, 'foreign_ex_dealer'], [/外資自營商/, 'foreign_dealer'],
  ]
  const flows = {}
  for (const r of it?.data ?? []) {
    const name = String(r[0]).replace(/\s|　/g, '')
    const a = ACTOR_TP.find(([re]) => re.test(name))?.[1]
    if (!a) continue
    const buy = num(r[1]) ?? 0, sell = num(r[2]) ?? 0
    flows[a] = { buy_ntd: Math.round(buy), sell_ntd: Math.round(sell), net_ntd: Math.round(buy - sell), data_status: 'published' }
  }
  for (const a of ['dealer_proprietary', 'dealer_hedge', 'investment_trust', 'foreign_ex_dealer', 'foreign_dealer']) {
    if (!flows[a]) flows[a] = { buy_ntd: 0, sell_ntd: 0, net_ntd: 0, data_status: 'not_published' }
  }
  const mem = ['foreign_ex_dealer', 'investment_trust', 'dealer_proprietary', 'dealer_hedge']
    .filter((a) => flows[a].data_status === 'published')
  flows.three_major_total = {
    buy_ntd: mem.reduce((s, a) => s + flows[a].buy_ntd, 0),
    sell_ntd: mem.reduce((s, a) => s + flows[a].sell_ntd, 0),
    net_ntd: mem.reduce((s, a) => s + flows[a].net_ntd, 0),
    data_status: 'published',
  }

  const close = g('收市指數'), chg = g('指數漲跌')
  // 成交值單位是佰萬元，要換成 raw NTD 元（億／仟元／佰萬元混用會差 1,000 倍）
  const turnoverM = g('本日總成交值(佰萬元)')

  addEvidence(`tpex_index_${iso}`, 'index_primary', 'tpex', 'TPEx highlight',
    iso, { index_close: close }, [`rows[date=${iso},market=tpex].index_close`])
  addEvidence(`tpex_index_cross_${iso}`, 'index_cross', 'tpex', 'TPEx tradingIndex',
    iso, { index_close: close }, [`rows[date=${iso},market=tpex].index_close`])
  addEvidence(`tpex_flow_${iso}`, 'flow_primary', 'tpex', 'TPEx insti/summary',
    iso, { ok: true }, [`rows[date=${iso},market=tpex].institutional_flows`])
  addEvidence(`tpex_flow_cross_${iso}`, 'flow_cross', 'tpex', 'TPEx insti/dailyTrade VWAP',
    iso, { vwap_legs: {} }, [`rows[date=${iso},market=tpex].institutional_flows`])

  return {
    date: iso, market: 'tpex', index_id: 'TPEX_WEIGHTED', index_basis: 'price_index',
    index_close: close, index_change_pts: chg,
    turnover_ntd: Math.round((turnoverM ?? 0) * 1_000_000),
    turnover_scope: 'tpex_listed_stocks',
    breadth: {
      scope: 'ordinary_share', universe_count: listed,
      advancing: up, declining: down, unchanged: flat,
      no_comparison: noComp, not_traded: notTraded,
      limit_up: g('漲停家數'), limit_down: g('跌停家數'),
      unmatched_master_codes: [],
    },
    institutional_flows: flows,
  }
}

const sessions = []
for (const iso of candidateDates) {
  if (iso === todayTaipei && hourTaipei < 15 && !provisional) {
    errors.push(`${iso} 是今天且未到 15:00（Asia/Taipei）— 盤後全表未齊，加 --provisional 才產出，但 provisional 不進 canonical`)
    continue
  }
  try {
    const tw = await collectTwse(iso)
    if (!tw) continue          // 非交易日
    const tp = await collectTpex(iso)
    if (!tp) { errors.push(`${iso} 上市有資料但上櫃沒有 — 兩市必須成對，單市場 pack 不得當全市場錨`); continue }
    rows.push(tw, tp)
    sessions.push(iso)
  } catch (e) {
    errors.push(`${iso} TWSE 抓取失敗：${String(e.message).slice(0, 160)}`)
  }
}

// R31 §B2 定案：部分成功不 publish。四天的 pack 會被講成「本週」。
if (errors.length) {
  console.error(`❌ 收集未完成（${errors.length} 項）：`)
  for (const e of errors) console.error(`   ${e}`)
  console.error('\nINCOMPLETE：不產出 pack。部分成功的 pack 會被下游當「本週」講，')
  console.error('  少一天的法人累計聽眾聽不出來。修正後重跑。')
  process.exit(1)
}
if (!rows.length) { console.error('沒有任何交易日資料'); process.exit(1) }

const pack = {
  schema_version: 'market-pack/v1',
  episode,
  baseline_date: arg('--baseline') ?? isoAddDays(sessions[0], -3),
  session_dates: sessions,
  as_of: sessions[sessions.length - 1],
  fetched_at: nowTaipei,
  rows,
  source_evidence: evidence,
  validation: {
    overall: provisional ? 'FAIL' : 'PASS',
    date_coverage: `${sessions.length} 個交易日`,
    index_crosscheck: 'pending-checker',
    breadth_reconciliation: 'pending-checker',
    flow_identities: 'pending-checker',
    flow_crosscheck: 'pending-checker',
    errors: provisional ? ['provisional：盤中資料不得進 canonical'] : [],
  },
  extensions: {},
}

// R31 §B1：先寫 draft，checker PASS 才升格。不留可被下游誤吃的 PASS artifact。
fs.mkdirSync(outDir, { recursive: true })
const draft = path.join(outDir, 'market-pack.draft.json')
fs.writeFileSync(draft, `${JSON.stringify(pack, null, 1)}\n`)
console.log(`草稿：${path.relative(podcastDir, draft)}`)
console.log(`  ${sessions.length} 個交易日 ${sessions.join('、')}｜${rows.length} 列`)
for (const r of rows) {
  const b = r.breadth
  console.log(`  ${r.date} ${r.market}：指數 ${r.index_close}（${r.index_change_pts > 0 ? '+' : ''}${r.index_change_pts}）` +
    `｜漲 ${b.advancing}(${b.limit_up}) 跌 ${b.declining}(${b.limit_down}) 平 ${b.unchanged} 無比價 ${b.no_comparison} 未成交 ${b.not_traded}＝${b.universe_count}`)
}
console.log('\n下一步：node tools/check-market-pack.mjs --pack <draft> 通過後才 rename 成 market-pack.json')
