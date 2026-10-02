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
import {
  podcastDir,
  fetchOfficial,
  loadOfficialCompanyMaster,
  loadOfficialCorporateActions,
  adjustedTotalReturnPct,
  colIndex,
  num,
  ymd,
  rocSlash,
} from './lib/market-fetch.mjs'
import { isOrdinaryShare, runCanary, rule as ordinaryRule } from './lib/ordinary-share.mjs'
import { resolveTpexQuote } from './lib/market-pack-quote-raw.mjs'
import { parseEpisodeArg } from './lib/slot-params.mjs'
import { tradingSessionDates } from './lib/sector-card-window.mjs'

const arg = (n, d = null) => { const i = process.argv.indexOf(n); return i !== -1 ? process.argv[i + 1] : d }
const episode = parseEpisodeArg(arg('--episode'))
const baseline = arg('--baseline')
const endDate = arg('--end')
if (!baseline || !endDate) {
  console.error('用法：node tools/collect-sector-board.mjs --episode ep42 --baseline <iso> --end <iso> [--out <dir>] [--market-pack <path>]')
  process.exit(2)
}
const outDir = arg('--out', path.join(podcastDir, `ep${episode}`))
const MIN_TURNOVER = Number(arg('--min-turnover', '50000000'))
const TOP_N = Number(arg('--top-n', '40'))
const marketPackPath = arg('--market-pack', path.join(outDir, 'market-pack.json'))
if (!fs.existsSync(marketPackPath)) {
  console.error(`找不到同集 market-pack：${marketPackPath}`)
  console.error('族群榜 window.session_dates 必須綁已驗 market pack，不能只把期末日冒充整段交易窗。')
  process.exit(2)
}
const marketPack = JSON.parse(fs.readFileSync(marketPackPath, 'utf8'))
const marketWindow = {
  baseline_date: marketPack.baseline_date,
  session_dates: marketPack.session_dates,
  as_of: marketPack.as_of,
}
let sessionDates
try {
  sessionDates = tradingSessionDates(marketWindow)
} catch (error) {
  console.error(`market-pack 交易窗不合法：${error.message}`)
  process.exit(2)
}
if (marketWindow.baseline_date !== baseline || marketWindow.as_of !== endDate) {
  console.error(
    `族群榜窗與 market-pack 不一致：參數 ${baseline}→${endDate}，` +
    `market-pack ${marketWindow.baseline_date}→${marketWindow.as_of}`
  )
  process.exit(2)
}

const nowTaipei = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei', dateStyle: 'short', timeStyle: 'medium' }).format(new Date())
const errors = []
const evidence = []
const addEvidence = (id, role, market, endpoint, returnedDate, rawSha256, paths, extra = {}) =>
  evidence.push({
    source_id: id,
    role,
    market,
    metric_paths: paths,
    endpoint,
    returned_date: returnedDate,
    raw_sha256: rawSha256,
    fetched_at: nowTaipei,
    ...extra,
  })

// ---- 兩市當日行情 ----------------------------------------------------------
// 近期交易日的官方 payload 還會變（法人數值盤後改版、當日收盤行情要等定稿），
// 但 HTTP cache 的 key 只含日期，同一個 key 會一直回舊 payload。
// collect-market-pack.mjs 早就用「最近 7 個日曆日強制刷新」處理這件事；
// 這裡的 `mi_<date>` 還跟 collect-reveal-daily.mjs 共用同一顆 cache 檔，
// 那邊每次 forceRefresh 重抓、這邊不重抓，等於看同一個檔卻拿到不同新鮮度。
const todayTaipeiIso = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei' }).format(new Date())
const mutableQuoteFloor = (() => {
  const d = new Date(`${todayTaipeiIso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() - 7)
  return d.toISOString().slice(0, 10)
})()
const fetchQuoteOfficial = (url, cacheKey, iso) =>
  fetchOfficial(url, cacheKey, { forceRefresh: iso >= mutableQuoteFloor && iso <= todayTaipeiIso })

const quoteRaw = new Map()
async function quotesTwse(iso) {
  const { json, raw_sha256: rawSha256 } = await fetchQuoteOfficial(
    `https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=${ymd(iso)}&type=ALL&response=json`, `mi_${ymd(iso)}`, iso)
  quoteRaw.set(`twse:${iso}`, rawSha256)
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
  const url = `https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes?date=${rocSlash(iso)}&response=json`
  const fetchOfficialQuote = () => fetchQuoteOfficial(url, `tpex_q_${ymd(iso)}`, iso)
  // EP60 起，同集 market-pack 已綁並凍結的逐檔行情直接供族群榜使用。
  // 基期若不在 pack 交易窗、或法人尚未齊到能建立 flow_cross，仍照原路抓官方。
  // 此見證重用分支不作用於 EP59 與歷史集；壞掉的已宣告見證會阻擋，不轉去重抓掩蓋。
  const { json, raw_sha256: rawSha256 } = episode >= 60
    ? await resolveTpexQuote({
      pack: marketPack, episode, date: iso, rawDir: path.join(podcastDir, 'data/raw'), fetchOfficialQuote,
    })
    : await fetchOfficialQuote()
  quoteRaw.set(`tpex:${iso}`, rawSha256)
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

const startQ = { twse: await quotesTwse(baseline), tpex: await quotesTpex(baseline) }
const endQ = { twse: await quotesTwse(endDate), tpex: await quotesTpex(endDate) }
for (const [mk, q] of Object.entries(endQ)) if (!q) errors.push(`${endDate} ${mk} 沒有行情資料`)
for (const [mk, q] of Object.entries(startQ)) if (!q) errors.push(`${baseline} ${mk} 沒有行情資料`)
if (errors.length) {
  console.error('❌ 收集未完成：'); for (const e of errors) console.error(`   ${e}`)
  console.error('\nINCOMPLETE：不產出。單市場或缺基期的榜不得宣稱全市場。')
  process.exit(1)
}

// master 必須在期末行情之後載入，才能把「最近上市」fallback 限縮到
// 當天 MI_INDEX 真正出現的代號；否則歷史已下市但仍留在 recent-listing 的舊代號
// 也會被誤補進 master。
const masterBundle = await loadOfficialCompanyMaster(endDate, {
  twseCandidateCodes: endQ.twse.keys(),
})
const master = masterBundle.master
for (const source of masterBundle.sources) {
  addEvidence(
    source.source_id,
    'master',
    source.market,
    source.endpoint,
    source.returned_date,
    source.raw_sha256,
    ['scan_contract.ordinary_rule_id'],
    {
      ...(source.date_semantics ? { date_semantics: source.date_semantics } : {}),
      ...(source.fallback_codes_used ? { fallback_codes_used: source.fallback_codes_used } : {}),
    },
  )
}

// canary 先跑：規則過期時 parity 會全綠，只有 canary 抓得到
const canaryFails = runCanary(master)
if (canaryFails.length) {
  console.error('❌ 普通股規則 canary 失敗，不得繼續掃描：')
  for (const f of canaryFails) console.error(`   ${f}`)
  process.exit(1)
}

// ---- 公司行動還原（TWSE 歷史表＋TPEx live／累積帳本）------------------------
const corporateActionBundle = await loadOfficialCorporateActions(baseline, endDate)
for (const source of corporateActionBundle.sources) {
  addEvidence(
    source.source_id,
    'corporate_actions',
    source.market,
    source.endpoint,
    source.returned_date,
    source.raw_sha256,
    ['rows[].measures.published_return_pct', 'rows[].measures.return_basis'],
    {
      ...(source.date_semantics ? { date_semantics: source.date_semantics } : {}),
      ...(source.fallback_events_used ? { fallback_events_used: source.fallback_events_used } : {}),
    },
  )
}

// ---- 逐檔算 ---------------------------------------------------------------
const taxonomy = JSON.parse(fs.readFileSync(path.join(podcastDir, 'data/sector-taxonomy.json'), 'utf8'))
const groupOfCode = new Map()
for (const [g, codes] of Object.entries(taxonomy.groups)) for (const c of codes) groupOfCode.set(c, g)
const CATCH_ALL = taxonomy.catch_all_group_ids?.[0] ?? '其他'
const industryFallback = taxonomy.official_industry_fallback ?? {}
const industryNames = industryFallback.names ?? {}
const classify = (code, company) => {
  const manualTopic = groupOfCode.get(code)
  if (manualTopic) {
    return {
      id: manualTopic,
      label: manualTopic,
      basis: 'curated_topic_taxonomy',
      evidenceIds: [`taxonomy@${taxonomy.version}`],
    }
  }
  const industryCode = company?.industry_code ?? ''
  const industryName = industryFallback.enabled ? industryNames[industryCode] : null
  if (industryName) {
    return {
      id: `${industryFallback.id_prefix ?? 'industry:'}${industryCode}`,
      label: industryName,
      basis: 'official_industry_fallback',
      evidenceIds: [
        `taxonomy@${taxonomy.version}`,
        company?.market === 'tpex' ? 'tpex_master' : 'twse_master',
      ],
    }
  }
  return {
    id: CATCH_ALL,
    label: CATCH_ALL,
    basis: 'catch_all',
    evidenceIds: [`taxonomy@${taxonomy.version}`],
  }
}

const rows = []
const universe = {}
for (const mk of ['twse', 'tpex']) {
  const endMap = endQ[mk], startMap = startQ[mk]
  const codes = [...endMap.keys()].filter((c) => isOrdinaryShare(c, master.get(c)).ok).sort()
  let returnEligible = 0, liquidityEligible = 0
  // 四碼候選若在 predicate 階段被排除也要留痕。舊版先 filter 再建 excluded，
  // 7689 這種真差異股因此在 rows 與 excluded[] 兩邊都消失。
  const excluded = [...endMap.keys()]
    .filter((code) => /^[1-9]\d{3}$/.test(code))
    .map((code) => ({ code, verdict: isOrdinaryShare(code, master.get(code)) }))
    .filter(({ verdict }) => !verdict.ok)
    .map(({ code, verdict }) => ({
      code,
      name: endMap.get(code)?.name ?? master.get(code)?.name ?? '',
      stage: 'predicate',
      reason: verdict.reason,
    }))
  for (const code of codes) {
    const e = endMap.get(code), s = startMap.get(code)
    const co = master.get(code)
    const actions = corporateActionBundle.events[mk].get(code) ?? []
    const membership = classify(code, co)
    let pct = null, rawPct = null, status = 'ok'
    if (!s || !Number.isFinite(s.close) || !Number.isFinite(e.close)) { status = 'no_baseline'; excluded.push({ code, stage: 'return', reason: 'no_baseline' }) }
    else {
      rawPct = ((e.close / s.close) - 1) * 100
      // 多事件按日期序累乘持股、累計現金流；與 scan_biaotai 的 published return 契約一致。
      pct = s.close > 0 ? adjustedTotalReturnPct(s.close, e.close, actions) : null
      if (pct === null) { status = 'bad_baseline'; excluded.push({ code, stage: 'return', reason: 'bad_baseline' }) }
      else returnEligible += 1
    }
    const eligible = status === 'ok' && (e.turnover ?? 0) >= MIN_TURNOVER
    if (status === 'ok' && !eligible) excluded.push({ code, stage: 'liquidity', reason: `turnover<${MIN_TURNOVER}` })
    if (eligible) liquidityEligible += 1
    rows.push({
      security: { stock_id: code, name: e.name || co?.name || '', market: mk, security_type: 'ordinary',
        official_industry_code: co?.industry_code ?? '',
        official_industry_name: industryNames[co?.industry_code ?? ''] ?? '' },
      measures: { start_close: s?.close ?? null, end_close: e.close,
        published_return_pct: pct === null ? null : Math.round(pct * 100) / 100,
        debug_raw_return_pct: rawPct === null ? null : Math.round(rawPct * 1_000_000) / 1_000_000,
        return_basis: actions.length ? 'total_return_adjusted' : 'total_return',
        corporate_actions: actions,
        return_status: status, turnover_ntd: Math.round(e.turnover ?? 0), eligible },
      memberships: {
        leader_topic_id: membership.id,
        leader_topic_label: membership.label,
        leader_topic_basis: membership.basis,
        secondary_topic_ids: [],
        taxonomy_version: taxonomy.version,
        membership_evidence_ids: membership.evidenceIds,
      },
    })
  }
  const shaCodes = crypto.createHash('sha256').update(codes.join(',')).digest('hex')
  universe[mk] = { endpoint_count: codes.length, scanned_count: codes.length,
    return_eligible_count: returnEligible, liquidity_eligible_count: liquidityEligible,
    codes_sha256: shaCodes, excluded }
  addEvidence(
    `${mk}_quotes_baseline`,
    'quotes_baseline',
    mk,
    `${mk} 當日行情`,
    baseline,
    quoteRaw.get(`${mk}:${baseline}`),
    ['rows[].measures.start_close'],
  )
  addEvidence(
    `${mk}_quotes_end`,
    'quotes_end',
    mk,
    `${mk} 當日行情`,
    endDate,
    quoteRaw.get(`${mk}:${endDate}`),
    ['universe.' + mk + '.codes_sha256', 'rows[].measures.end_close', 'rows[].measures.turnover_ntd'],
    { selector: { ordinary_rule_id: ordinaryRule.rule_id } },
  )
}

// ---- 領軍：必要（≥3 過門檻）∩ 充分（TOP40≥3 且 TOP20≥2）--------------------
const ranked = rows.filter((r) => r.measures.eligible && Number.isFinite(r.measures.published_return_pct))
  .sort((a, b) => b.measures.published_return_pct - a.measures.published_return_pct)
const rankOf = new Map(ranked.map((r, i) => [r.security.stock_id, i + 1]))
const byGroup = new Map()
const groupLabel = new Map()
for (const r of rows) {
  const g = r.memberships.leader_topic_id
  if (!byGroup.has(g)) byGroup.set(g, [])
  byGroup.get(g).push(r)
  groupLabel.set(g, r.memberships.leader_topic_label ?? g)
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
    // 用詞（2026-07-29 用戶定）：「領軍」在崩盤週會把縮頭避險講成攻勢。
    // 改「N 個大類還站得住」——同時保留可被 check-sector-board 逐字重算的數量詞。
    text: leaders.length ? `本週全市場${'一二三四五六七八九'[leaders.length - 1] ?? leaders.length}個大類還站得住` : '本週全市場沒有整群站得住的大類',
    scope: 'all_market_ordinary', basis: 'published_return_pct',
  }],
  view_kind: 'representative',
  strong_row_ids: ranked.slice(0, 7).map((r) => r.security.stock_id),
  weak_row_ids: ranked.slice(-3).map((r) => r.security.stock_id),
  leader_topic_ids: leaders,
  leader_topic_labels: leaders.map((id) => groupLabel.get(id) ?? id),
  display_precision: 1,
}

const scan = {
  schema_version: 'sector-board/v1', episode,
  window: {
    kind: sessionDates.length === 1 ? 'single_day' : 'multi_day',
    baseline_date: baseline,
    session_dates: sessionDates,
    as_of: endDate,
    fetched_at: nowTaipei,
  },
  scan_contract: {
    claim_scope: 'all_market_ordinary', candidate_source: 'official_full_market',
    ordinary_rule_id: ordinaryRule.rule_id, rank_metric: 'published_return_pct',
    ordinary_master_fallback_codes: masterBundle.fallback_codes,
    return_basis: 'published_total_return_adjusted_when_action',
    debug_raw_metric: 'debug_raw_return_pct',
    min_turnover_ntd: MIN_TURNOVER, turnover_window: 'end_day',
    top_n: TOP_N, leader_profile: 'necessary_ge3_sufficient_top40ge3_top20ge2', sort: 'desc',
    catch_all_group_ids: taxonomy.catch_all_group_ids,
    grouping_precedence: industryFallback.enabled
      ? ['curated_topic_taxonomy', 'official_industry_fallback', 'catch_all']
      : ['curated_topic_taxonomy', 'catch_all'],
    official_industry_id_prefix: industryFallback.id_prefix ?? 'industry:',
  },
  universe, taxonomy: {
    version: taxonomy.version, snapshot_path: 'data/sector-taxonomy.json',
    sha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(podcastDir, 'data/sector-taxonomy.json'))).digest('hex'),
    leader_level: 'topic_then_official_industry_fallback',
  },
  source_evidence: evidence, board, rows,
}

fs.mkdirSync(outDir, { recursive: true })
const draft = path.join(outDir, 'sector-board.draft.json')
fs.writeFileSync(draft, `${JSON.stringify(scan, null, 1)}\n`)
console.log(`草稿：${path.relative(podcastDir, draft)}`)
console.log(`  母體：上市 ${universe.twse.scanned_count}／上櫃 ${universe.tpex.scanned_count} 檔普通股`)
console.log(`  可算報酬 ${universe.twse.return_eligible_count + universe.tpex.return_eligible_count}｜過門檻 ${universe.twse.liquidity_eligible_count + universe.tpex.liquidity_eligible_count}`)
console.log(`  領軍 ${leaders.length} 個：${leaders.map((id) => groupLabel.get(id) ?? id).join('、') || '（無）'}`)
console.log(`  TOP5：${ranked.slice(0, 5).map((r) => `${r.security.name} ${r.measures.published_return_pct}%`).join('、')}`)
console.log('\n下一步：node tools/check-sector-board.mjs --scan <draft> 通過後才 rename')
