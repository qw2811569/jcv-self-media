#!/usr/bin/env node
// collect-sector-board.mjs — 族群榜唯一生產端（P0-2 · R30／R31 三方簽字）
//
// 取代的東西：掃描腳本躺在 `.tmp/ep39-overnight-dump/`（ephemeral，已消失）只 console.log TOP 40，
// 人工抄進 `research.md` §11，再人工抄進 `gen-sector-card.mjs` 的字面陣列
// （`strong[] = [{ no:'01', nm:'樺漢', tg:'工控', pct:'24.1', w:100 }, ...]`）。
// 三段兩次人工抄，中間零機械連結。
//
// EP39 事故的核心不是數字算錯——那 10 檔的漲幅是對的。錯的是 **scope**：
// 它們是 tracking pool 的 10 檔，被講成全市場 TOP 10。所以這支的重點是
// **證明母體真的是全市場**，不只是算對漲幅。
//
// 用法：
//   node tools/collect-sector-board.mjs --episode ep42 --baseline 2026-07-22 --end 2026-07-24
//   加 --out <dir>（預設 ep<N>/）
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { podcastDir, fetchOfficial, freezeRaw, colIndex, num, ymd, rocSlash } from './lib/market-fetch.mjs'
import { isOrdinaryShare, runCanary, rule as ordinaryRule } from './lib/ordinary-share.mjs'
import { parseEpisodeArg } from './lib/slot-params.mjs'

const arg = (n, d = null) => { const i = process.argv.indexOf(n); return i !== -1 ? process.argv[i + 1] : d }
const episode = parseEpisodeArg(arg('--episode'))
const baseline = arg('--baseline')
const endDate = arg('--end')
if (!baseline || !endDate) {
  console.error('用法：node tools/collect-sector-board.mjs --episode ep42 --baseline <iso> --end <iso> [--out <dir>]')
  process.exit(2)
}
const outDir = arg('--out', path.join(podcastDir, `ep${episode}`))
const MIN_TURNOVER = Number(arg('--min-turnover', '50000000'))
const TOP_N = Number(arg('--top-n', '40'))

const nowTaipei = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei', dateStyle: 'short', timeStyle: 'medium' }).format(new Date())
const errors = []
const evidence = []
const addEvidence = (id, role, market, endpoint, returnedDate, payload, paths) =>
  evidence.push({ source_id: id, role, market, metric_paths: paths, endpoint, returned_date: returnedDate, raw_sha256: freezeRaw(payload), fetched_at: nowTaipei })

// ---- master（普通股判定的必要條件）----------------------------------------
async function loadMaster() {
  const m = new Map()
  const { json: tw } = await fetchOfficial('https://openapi.twse.com.tw/v1/opendata/t187ap03_L', 'twse_master')
  for (const r of tw) {
    const c = String(r['公司代號'] ?? '').trim()
    if (c) m.set(c, { industry_code: String(r['產業別'] ?? '').trim(), name: String(r['公司簡稱'] ?? '').trim(), market: 'twse' })
  }
  const { json: tp } = await fetchOfficial('https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap03_O', 'tpex_master')
  for (const r of tp) {
    const c = String(r.SecuritiesCompanyCode ?? '').trim()
    if (c && !m.has(c)) m.set(c, { industry_code: String(r.SecuritiesIndustryCode ?? '').trim(), name: String(r.CompanyAbbreviation ?? r.CompanyName ?? '').trim(), market: 'tpex' })
  }
  return m
}

// ---- 兩市當日行情 ----------------------------------------------------------
async function quotesTwse(iso) {
  const { json } = await fetchOfficial(
    `https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=${ymd(iso)}&type=ALL&response=json`, `mi_${ymd(iso)}`)
  if (json.stat !== 'OK') return null
  const t = (json.tables ?? []).find((x) => Array.isArray(x.fields) && x.fields.includes('證券代號') && x.fields.includes('成交金額'))
  if (!t) { errors.push(`${iso} TWSE 找不到每日收盤行情表`); return null }
  const iC = colIndex(t.fields, '證券代號'), iN = colIndex(t.fields, '證券名稱')
  const iClose = colIndex(t.fields, '收盤價'), iVal = colIndex(t.fields, '成交金額')
  const out = new Map()
  for (const r of t.data) {
    const code = String(r[iC]).trim()
    out.set(code, { name: String(r[iN]).trim(), close: num(r[iClose]), turnover: num(r[iVal]) })
  }
  return out
}
async function quotesTpex(iso) {
  const { json } = await fetchOfficial(
    `https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes?date=${rocSlash(iso)}&response=json`, `tpex_q_${ymd(iso)}`)
  const t = json.tables?.[0]
  if (!t?.data?.length) return null
  const iC = colIndex(t.fields, '代號', '股票代號'), iN = colIndex(t.fields, '名稱', '股票名稱')
  const iClose = colIndex(t.fields, '收盤', '收盤價'), iVal = colIndex(t.fields, '成交金額(元)', '成交金額')
  const out = new Map()
  for (const r of t.data) {
    const code = String(r[iC]).trim()
    out.set(code, { name: String(r[iN]).trim(), close: num(r[iClose]), turnover: num(r[iVal]) })
  }
  return out
}

const master = await loadMaster()

// canary 先跑：規則過期時 parity 會全綠，只有 canary 抓得到
const canaryFails = runCanary(master)
if (canaryFails.length) {
  console.error('❌ 普通股規則 canary 失敗，不得繼續掃描：')
  for (const f of canaryFails) console.error(`   ${f}`)
  process.exit(1)
}

const startQ = { twse: await quotesTwse(baseline), tpex: await quotesTpex(baseline) }
const endQ = { twse: await quotesTwse(endDate), tpex: await quotesTpex(endDate) }
for (const [mk, q] of Object.entries(endQ)) if (!q) errors.push(`${endDate} ${mk} 沒有行情資料`)
for (const [mk, q] of Object.entries(startQ)) if (!q) errors.push(`${baseline} ${mk} 沒有行情資料`)
if (errors.length) {
  console.error('❌ 收集未完成：'); for (const e of errors) console.error(`   ${e}`)
  console.error('\nINCOMPLETE：不產出。單市場或缺基期的榜不得宣稱全市場。')
  process.exit(1)
}

// ---- 公司行動還原（複用累積帳本）------------------------------------------
const ledgerPath = path.join(podcastDir, 'data/tpex-corporate-actions.json')
const ledger = fs.existsSync(ledgerPath) ? JSON.parse(fs.readFileSync(ledgerPath, 'utf8')) : { events: {} }
const adjustFactor = (code) => {
  // 基期 < 事件 ≤ 期末 的公司行動要還原，否則除息股會被算成大跌
  let cash = 0, ratio = 0, subR = 0, subP = 0
  for (const ev of ledger.events?.[code] ?? []) {
    if (ev.date > baseline && ev.date <= endDate) {
      cash += ev.cash ?? 0; ratio += ev.stock_ratio ?? 0
      subR += ev.sub_ratio ?? 0; subP = ev.sub_price ?? subP
    }
  }
  return { cash, ratio, subR, subP, any: cash > 0 || ratio > 0 || subR > 0 }
}

// ---- 逐檔算 ---------------------------------------------------------------
const taxonomy = JSON.parse(fs.readFileSync(path.join(podcastDir, 'data/sector-taxonomy.json'), 'utf8'))
const groupOfCode = new Map()
for (const [g, codes] of Object.entries(taxonomy.groups)) for (const c of codes) groupOfCode.set(c, g)
const CATCH_ALL = taxonomy.catch_all_group_ids?.[0] ?? '其他'

const rows = []
const universe = {}
for (const mk of ['twse', 'tpex']) {
  const endMap = endQ[mk], startMap = startQ[mk]
  const codes = [...endMap.keys()].filter((c) => isOrdinaryShare(c, master.get(c)).ok).sort()
  let returnEligible = 0, liquidityEligible = 0
  const excluded = []
  for (const code of codes) {
    const e = endMap.get(code), s = startMap.get(code)
    const co = master.get(code)
    const adj = adjustFactor(code)
    let pct = null, status = 'ok'
    if (!s || !Number.isFinite(s.close) || !Number.isFinite(e.close)) { status = 'no_baseline'; excluded.push({ code, stage: 'return', reason: 'no_baseline' }) }
    else {
      // 還原：把基期價調到期末基準，公式同 scan_biaotai（現金＋配股＋現增）
      const startAdj = (s.close - adj.cash + adj.subR * adj.subP) / (1 + adj.ratio + adj.subR)
      pct = startAdj > 0 ? ((e.close / startAdj) - 1) * 100 : null
      if (pct === null) { status = 'bad_baseline'; excluded.push({ code, stage: 'return', reason: 'bad_baseline' }) }
      else returnEligible += 1
    }
    const eligible = status === 'ok' && (e.turnover ?? 0) >= MIN_TURNOVER
    if (status === 'ok' && !eligible) excluded.push({ code, stage: 'liquidity', reason: `turnover<${MIN_TURNOVER}` })
    if (eligible) liquidityEligible += 1
    rows.push({
      security: { stock_id: code, name: e.name || co?.name || '', market: mk, security_type: 'ordinary',
        official_industry_code: co?.industry_code ?? '', official_industry_name: '' },
      measures: { start_close: s?.close ?? null, end_close: e.close,
        published_return_pct: pct === null ? null : Math.round(pct * 100) / 100,
        return_basis: adj.any ? 'total_return_adjusted' : 'total_return',
        return_status: status, turnover_ntd: Math.round(e.turnover ?? 0), eligible },
      memberships: { leader_topic_id: groupOfCode.get(code) ?? CATCH_ALL, secondary_topic_ids: [],
        taxonomy_version: taxonomy.version, membership_evidence_ids: [`taxonomy@${taxonomy.version}`] },
    })
  }
  const shaCodes = crypto.createHash('sha256').update(codes.join(',')).digest('hex')
  universe[mk] = { endpoint_count: codes.length, scanned_count: codes.length,
    return_eligible_count: returnEligible, liquidity_eligible_count: liquidityEligible,
    codes_sha256: shaCodes, excluded }
  addEvidence(`${mk}_quotes_end`, 'quotes_end', mk, `${mk} 當日行情`, endDate, { codes }, [`universe.${mk}.codes_sha256`])
}

// ---- 領軍：必要（≥3 過門檻）∩ 充分（TOP40≥3 且 TOP20≥2）--------------------
const ranked = rows.filter((r) => r.measures.eligible && Number.isFinite(r.measures.published_return_pct))
  .sort((a, b) => b.measures.published_return_pct - a.measures.published_return_pct)
const rankOf = new Map(ranked.map((r, i) => [r.security.stock_id, i + 1]))
const byGroup = new Map()
for (const r of rows) {
  const g = r.memberships.leader_topic_id
  if (!byGroup.has(g)) byGroup.set(g, [])
  byGroup.get(g).push(r)
}
const catchAllSet = new Set(taxonomy.catch_all_group_ids ?? [])
const leaders = []
for (const [g, members] of byGroup) {
  if (catchAllSet.has(g)) continue
  const el = members.filter((r) => r.measures.eligible)
  if (el.length < 3) continue
  const t40 = el.filter((r) => (rankOf.get(r.security.stock_id) ?? 1e9) <= 40).length
  const t20 = el.filter((r) => (rankOf.get(r.security.stock_id) ?? 1e9) <= 20).length
  if (t40 >= 3 && t20 >= 2) leaders.push(g)
}

const board = {
  claims: [{
    text: leaders.length ? `本週全市場${'一二三四五六七八九'[leaders.length - 1] ?? leaders.length}個頭領軍` : '本週全市場沒有成形的領軍族群',
    scope: 'all_market_ordinary', basis: 'published_return_pct',
  }],
  view_kind: 'representative',
  strong_row_ids: ranked.slice(0, 7).map((r) => r.security.stock_id),
  weak_row_ids: ranked.slice(-3).map((r) => r.security.stock_id),
  leader_topic_ids: leaders,
  display_precision: 1,
}

const scan = {
  schema_version: 'sector-board/v1', episode,
  window: { kind: 'single_day', baseline_date: baseline, session_dates: [endDate], as_of: endDate, fetched_at: nowTaipei },
  scan_contract: {
    claim_scope: 'all_market_ordinary', candidate_source: 'official_full_market',
    ordinary_rule_id: ordinaryRule.rule_id, rank_metric: 'published_return_pct',
    return_basis: 'total_return', min_turnover_ntd: MIN_TURNOVER, turnover_window: 'end_day',
    top_n: TOP_N, leader_profile: 'necessary_ge3_sufficient_top40ge3_top20ge2', sort: 'desc',
    catch_all_group_ids: taxonomy.catch_all_group_ids,
  },
  universe, taxonomy: {
    version: taxonomy.version, snapshot_path: 'data/sector-taxonomy.json',
    sha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(podcastDir, 'data/sector-taxonomy.json'))).digest('hex'),
    leader_level: 'topic',
  },
  source_evidence: evidence, board, rows,
}

fs.mkdirSync(outDir, { recursive: true })
const draft = path.join(outDir, 'sector-board.draft.json')
fs.writeFileSync(draft, `${JSON.stringify(scan, null, 1)}\n`)
console.log(`草稿：${path.relative(podcastDir, draft)}`)
console.log(`  母體：上市 ${universe.twse.scanned_count}／上櫃 ${universe.tpex.scanned_count} 檔普通股`)
console.log(`  可算報酬 ${universe.twse.return_eligible_count + universe.tpex.return_eligible_count}｜過門檻 ${universe.twse.liquidity_eligible_count + universe.tpex.liquidity_eligible_count}`)
console.log(`  領軍 ${leaders.length} 個：${leaders.join('、') || '（無）'}`)
console.log(`  TOP5：${ranked.slice(0, 5).map((r) => `${r.security.name} ${r.measures.published_return_pct}%`).join('、')}`)
console.log('\n下一步：node tools/check-sector-board.mjs --scan <draft> 通過後才 rename')
