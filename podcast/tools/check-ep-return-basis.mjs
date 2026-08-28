#!/usr/bin/env node
// check-ep-return-basis.mjs — 定案前擋人的數據 gate（ep-planning-checklist.md §2.2.1/2.2.2/2.2.3）
// 三方共識 2026-07-11（Claude/Codex/Qwen）· EP36 南亞科除息用 raw 低估 + footer 掛 FinMind 兩個真錯後立。
// v2（2026-07-11 Round 4 簽字驗收後補牙齒）：加 price-jump sanity gate（抓漏標減資）、
//    候選/篩選源 teeth（B-2）、REQUIRED 補 as-of 欄、除息列公式重算抽驗。
//
// 用途：開獎/族群榜/點名任何個股報酬 % 與 footer 資料源，定案（出卡/錄製）前必跑。不過 = 不得定案。
//
// 用法：
//   node check-ep-return-basis.mjs --scan <scan_output.json> \
//        --footer "TWSE T86,TPEX insti,TWSE MI_INDEX,TWSE t187ap45_L,TPEX tpex_exright_prepost" \
//        [--candidate-source "TWSE T86,TPEX insti"]   # 候選/篩選名單的產生源（全市場籌碼/家數禁用 FinMind）
//        [--twt48u <本週除息股清單.json|逗號代碼>]      # fidelity：這些股 published 必 ≠ raw
//        [--capital-events <減資/現增/分割清單.json|逗號代碼>]  # 這些股必須 flag=true 或 blocked
//        [--sanity-pct 35]                             # 無 action 但 |報酬|>門檻 → BLOCK 疑漏標
//        [--cards "<glob 或目錄>"]                      # 撈 footer 文字給人眼審
//
// scan 可為陣列，或 { rows:[...], meta:{ candidate_source, requested_end, resolved_end, as_of_label } }。
// 每列須含 §2.2.3 契約欄位。退出碼：0 = PASS；2 = BLOCK。

import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { tradingSessionDates } from './lib/sector-card-window.mjs'

import { strictFinite, strictPositive, describeValue } from './lib/strict-number.mjs'

const args = process.argv.slice(2)
function opt(name, dflt = null) { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : dflt }

const scanPath = opt('--scan')
const footerRaw = opt('--footer')
const candidateRaw = opt('--candidate-source')
const twt48uRaw = opt('--twt48u')
const capitalRaw = opt('--capital-events')
const sanityPct = Number(opt('--sanity-pct', '35'))
const cardsGlob = opt('--cards')
const frozenCallsRaw = opt('--frozen-calls') // 上集 frozen-call 族群清單（開獎完整性）

const blocks = []
const warns = []
const B = (m) => blocks.push(m)
const W = (m) => warns.push(m)
const UNRELIABLE = ['finmind'] // 全市場籌碼/家數候選層禁用（Sponsor-gate、會標錯）

if (!scanPath) { console.error('缺 --scan <scan_output.json>'); process.exit(2) }

let parsed
try { parsed = JSON.parse(readFileSync(scanPath, 'utf8')) }
catch (e) { console.error(`讀不了 --scan：${e.message}`); process.exit(2) }

let rows, meta = {}
if (parsed?.schema_version === 'sector-board/v1') {
  try {
    const sessionDates = tradingSessionDates(parsed.window)
    const evidence = Array.isArray(parsed.source_evidence) ? parsed.source_evidence : []
    const evidenceById = new Map(evidence.map((item) => [item.source_id, item]))
    const traceItem = (item) => ({
      dataset: `${String(item.market ?? '').toUpperCase()} ${item.endpoint ?? item.source_id}`.trim(),
      fields: item.metric_paths ?? [],
      as_of: item.returned_date ?? parsed.window.as_of,
      source_id: item.source_id,
    })
    rows = parsed.rows.filter((row) => row.measures?.eligible === true).map((row) => {
      const measures = row.measures ?? {}
      const actions = Array.isArray(measures.corporate_actions) ? measures.corporate_actions : []
      const market = row.security?.market
      const actionEvidence = new Set(actions.map((action) => action.source_evidence_id).filter(Boolean))
      const sources = evidence.filter((item) => (
        item.market === market && (
          item.role === 'quotes_baseline' ||
          item.role === 'quotes_end' ||
          (item.role === 'corporate_actions' && (
            actionEvidence.size === 0 || actionEvidence.has(item.source_id)
          ))
        )
      ))
      for (const id of actionEvidence) {
        if (!evidenceById.has(id)) B(`【${row.security?.stock_id ?? '?'}】公司行動 source_evidence_id=${id} 找不到來源證據`)
      }
      const cash = actions.reduce((sum, action) => sum + (Number(action.cash_dividend) || 0), 0)
      const stock = actions.reduce((ratio, action) => (1 + ratio) * (1 + (Number(action.stock_dividend_ratio) || 0)) - 1, 0)
      const subscription = actions.reduce((sum, action) => sum + (Number(action.subscription_ratio) || 0), 0)
      return {
        id: row.security?.stock_id,
        name: row.security?.name,
        published_return_pct: measures.published_return_pct,
        debug_raw_return_pct: measures.debug_raw_return_pct,
        return_basis: actions.length ? 'total_return_adjusted' : 'raw_no_action',
        return_status: measures.return_status,
        corporate_action_flag: actions.length > 0,
        corporate_action_types: actions.map((action) => (
          Number(action.subscription_ratio) ? 'subscription' :
            Number(action.stock_dividend_ratio) ? 'cash_and_stock_dividend' : 'cash_dividend'
        )),
        adjustment_method: actions.length ? 'event_total_return' : 'none',
        cash_dividend_per_share: cash,
        stock_dividend_ratio: stock,
        subscription_ratio: subscription || null,
        close_start: measures.start_close,
        close_end: measures.end_close,
        requested_end: parsed.window.as_of,
        resolved_end: parsed.window.as_of,
        trading_days_used: sessionDates.length,
        source_trace: sources.map(traceItem),
      }
    })
    meta = {
      candidate_source: parsed.scan_contract?.candidate_source,
      requested_end: parsed.window.as_of,
      resolved_end: parsed.window.as_of,
      as_of_label: parsed.window.as_of,
      adapted_from: 'sector-board/v1',
    }
  } catch (error) {
    B(`sector-board/v1 轉換失敗：${error.message}`)
    rows = []
  }
} else if (Array.isArray(parsed)) rows = parsed
else if (parsed && Array.isArray(parsed.rows)) { rows = parsed.rows; meta = parsed.meta || {} }
else { console.error('--scan 內容不是陣列，也不是 {rows:[]}'); process.exit(2) }

if (!rows.length) {
  const sourceRows = Array.isArray(parsed) ? parsed.length : (Array.isArray(parsed?.rows) ? parsed.rows.length : 0)
  B(`--scan 有 ${sourceRows} 筆 source rows，但解析後待驗 population 是 0；空集合不能自行證明報酬口徑已驗過`)
}

// as-of 整合的必要欄位（發布列一律要能追溯到解析後的交易日窗）
const REQUIRED = ['published_return_pct', 'return_basis', 'return_status', 'source_trace', 'resolved_end', 'trading_days_used']

// 開獎掃描（reveal-scan）多一個欄位：`excess_pp_vs_taiex_total_return`。
// 走 threshold 路徑的 verdict 靠它（invalidation 觸發與 fixed_verdict 裁定不經 threshold，
// 那兩條路不讀 excess——別把「每一個 verdict 都由它決定」寫成通則）。
// 2026-08-21 之前 REQUIRED 不含它、全 repo 也沒有任何
// checker 讀它——只有消費者、沒有驗證者。基準若被換成價格指數而非報酬指數
// （正是 EP40→EP42 修正過的那個錯），八檔會同向平移而全程沒有 gate 會亮。
//
// **模式由呼叫端明寫 `--mode reveal`，不由輸入自己宣告。**
// 第一版用 `Boolean(meta.benchmark)` 自動偵測，Codex Round 2 實跑打穿：
// 掃描檔只要沒有 typed `meta.benchmark`（EP42 canonical 就是這樣），
// 整組 reveal 檢查自己關掉、EXIT 0 PASS——被檢查的資料可以決定要不要被檢查。
const modeArg = opt('--mode')
if (modeArg && !['reveal', 'weekly'].includes(modeArg)) {
  console.error(`--mode 只能是 reveal 或 weekly（收到 ${modeArg}）`)
  process.exit(2)
}
const revealMode = modeArg === 'reveal'
if (revealMode) REQUIRED.push('excess_pp_vs_taiex_total_return')
const usedDatasets = new Set()

// 開獎模式：先驗 benchmark 自己算得對，再用它重算每一列的 excess。
// meta.benchmark 是 typed 的（start_value / end_value / return_pct），所以這是純算術，不是抽驗。
let benchmarkReturnPct = null
if (revealMode) {
  const b = meta.benchmark ?? {}
  if (!meta.benchmark) B('--mode reveal 但掃描檔沒有 meta.benchmark（開獎的超額報酬全部靠它）')
  for (const k of ['name', 'start_date', 'end_date']) {
    if (b[k] === undefined || b[k] === null || b[k] === '') B(`meta.benchmark 缺 ${k}（開獎的超額報酬全部靠它）`)
  }
  // 數值欄一律 **strict** finite：兩個坑要一起躲。
  // (a) `"garbage"` 會讓下面的算術全變 NaN，而 `Math.abs(NaN - x) > 0.001` 是 false——
  //     不驗型別的話 NaN 反而全部靜默過關。
  // (b) `Number(null) === 0` 是有限數：第一版用 `Number.isFinite(Number(v))`，
  //     `start_value: null` 照樣過，然後 `s0 > 0` 不成立 → benchmarkReturnPct 留 null
  //     → **每一列的 excess 重算整段被跳過**，checker EXIT 0 PASS（Codex R3 C-R3-P0-1 實跑）。
  //     修 `Number('') === 0` 的人自己又踩一次，所以改用共用的 strict-number。
  for (const k of ['return_pct']) {
    if (strictFinite(b[k]) === null) B(`meta.benchmark.${k}=${describeValue(b[k])} 不是有限數`)
  }
  for (const k of ['start_value', 'end_value']) {
    if (strictPositive(b[k]) === null) B(`meta.benchmark.${k}=${describeValue(b[k])} 不是正數（指數點位不可能 <= 0）`)
  }
  if (!/報酬指數/.test(String(b.name ?? ''))) {
    B(`meta.benchmark.name「${b.name}」不是報酬指數——EP40→EP42 修正過的錯就是拿價格指數當基準，除息週會差 1–2pp`)
  }
  const s0 = strictPositive(b.start_value)
  const s1 = strictPositive(b.end_value)
  if (s0 !== null && s1 !== null) {
    const recomputed = ((s1 / s0) - 1) * 100
    if (Math.abs(recomputed - (strictFinite(b.return_pct) ?? NaN)) > 0.0005 || strictFinite(b.return_pct) === null) {
      B(`meta.benchmark.return_pct=${b.return_pct} 與 ${b.start_value}→${b.end_value} 重算 ${recomputed.toFixed(6)} 不符`)
    }
    benchmarkReturnPct = strictFinite(b.return_pct)
  }
}

for (const r of rows) {
  const tag = `${r.id ?? '?'} ${r.name ?? ''}`.trim()

  // (0) 必要欄位（缺 = 舊 schema / as-of 沒揭露 = 擋）
  for (const k of REQUIRED) {
    if (!(k in r)) B(`【${tag}】缺欄位 ${k}（scan 輸出未升級到 §2.2.3 契約）`)
  }
  if ('requested_end' in r && !('resolved_end' in r))
    B(`【${tag}】有 requested_end 卻缺 resolved_end（休市/盤中退回未揭露）`)

  // (1) 單位欄名紀律：法人必須 foreign_lots/trust_lots，禁裸 foreign/trust（張 vs 股漂移）
  if (('foreign' in r && !('foreign_lots' in r)) || ('trust' in r && !('trust_lots' in r)))
    B(`【${tag}】法人單位欄名要用 foreign_lots/trust_lots（防張 vs 股 ×1000 漂移）`)

  // (2) blocked 列不得出現在待發布輸出
  if (r.return_status && r.return_status !== 'ok')
    B(`【${tag}】return_status=${r.return_status}（BLOCK 列不得定案，要人工處理，不得退回 raw）`)

  // (3) corporate action 必須走還原總報酬、不得 none、published 不得等於 raw、且公式抽驗
  if (r.corporate_action_flag) {
    if (!Array.isArray(r.corporate_action_types) || r.corporate_action_types.length === 0)
      B(`【${tag}】corporate_action_flag=true 但沒列 corporate_action_types`)
    if (r.return_basis !== 'total_return_adjusted')
      B(`【${tag}】有 corporate action 但 return_basis=${r.return_basis}（必 total_return_adjusted）`)
    if (r.adjustment_method === 'none' || r.adjustment_method == null)
      B(`【${tag}】有 corporate action 但 adjustment_method=${r.adjustment_method}（不得為 none）`)
    // `Number('')` 與 `Number(null)` 都是 0，再 `|| 0` 一樣是 0——空值於是偽裝成「本來就沒有配息」，
    // 一次廢掉下面兩道檢查：`cash > 0` 短路掉「published 不得等於 raw」，
    // 而公式抽驗的 expect 退化成 raw，published 也等於 raw，差 0 照樣過。
    // 實測：ep46 的 8028 標成配息但金額留空、published==raw → 整支 PASS。
    const strictNum = (v) => {
      if (v === null || v === undefined) return null
      if (typeof v === 'number') return Number.isFinite(v) ? v : null
      const t = String(v).trim()
      if (t === '') return null
      const n = Number(t)
      return Number.isFinite(n) ? n : null
    }
    const cashRaw = strictNum(r.cash_dividend_per_share)
    const stockRaw = strictNum(r.stock_dividend_ratio)
    // 標了現金／股票股利卻沒有金額 → BLOCK。缺值不是 0，缺值是「不知道」。
    const types = r.corporate_action_types || []
    const saysCash = types.some((t) => /cash|現金|除息/i.test(String(t)))
    const saysStock = types.some((t) => /stock|股票|配股|除權/i.test(String(t)))
    if (saysCash && cashRaw === null)
      B(`【${tag}】corporate_action_types 含現金股利，但 cash_dividend_per_share=${JSON.stringify(r.cash_dividend_per_share)}（空值不是 0，是「不知道」）`)
    if (saysStock && stockRaw === null)
      B(`【${tag}】corporate_action_types 含股票股利，但 stock_dividend_ratio=${JSON.stringify(r.stock_dividend_ratio)}（空值不是 0，是「不知道」）`)
    const cash = cashRaw ?? 0
    const stock = stockRaw ?? 0
    if ((cash > 0 || stock > 0) && Number(r.published_return_pct) === Number(r.debug_raw_return_pct))
      B(`【${tag}】published_return_pct 等於 raw（配息>0 卻沒還原，adj 沒生效）`)
    // 公式抽驗（單一事件才能單式重算；多事件標人工抽驗）— 只驗純現金/現金+配股，不含現增減資
    const nTypes = (r.corporate_action_types || []).length
    const noSub = !Number(r.subscription_ratio)
    if (nTypes <= 1 && noSub && cash >= 0 && stock >= 0 &&
        Number.isFinite(Number(r.close_start)) && Number.isFinite(Number(r.close_end)) && Number(r.close_start) > 0) {
      const p0 = Number(r.close_start), p1 = Number(r.close_end)
      const expect = ((p1 * (1 + stock) + cash) / p0 - 1) * 100
      if (Math.abs(expect - Number(r.published_return_pct)) > 0.5)
        B(`【${tag}】published_return_pct=${r.published_return_pct} 與還原公式重算 ${expect.toFixed(2)} 差 >0.5pp（公式或欄位錯）`)
    } else if (nTypes > 1 || !noSub) {
      W(`【${tag}】多事件/含現增減資，check 無法單式重算 published，需人工抽驗`)
    }
  }

  // (3b) 開獎模式：excess 必須等於 published_return_pct − benchmark.return_pct
  // 走 threshold 路徑的 verdict 靠這個數（invalidation 觸發與 fixed_verdict 裁定不經 threshold）；
  // 在此之前沒有任何 checker 讀它。
  if (revealMode) {
    for (const k of ['published_return_pct', 'excess_pp_vs_taiex_total_return']) {
      if (strictFinite(r[k]) === null) B(`【${tag}】${k}=${describeValue(r[k])} 不是有限數（開獎模式下不接受非數、null 或字串）`)
    }
  }
  if (revealMode && benchmarkReturnPct !== null && Number.isFinite(Number(r.published_return_pct)) &&
      Number.isFinite(Number(r.excess_pp_vs_taiex_total_return))) {
    const expected = Number(r.published_return_pct) - benchmarkReturnPct
    const declared = Number(r.excess_pp_vs_taiex_total_return)
    // 兩邊都四捨五入到 4 位，容差取 0.001pp（單純吸收小數位表示差異，不吸收口徑差異）
    if (Math.abs(expected - declared) > 0.001) {
      B(`【${tag}】excess_pp_vs_taiex_total_return=${declared} 與 ${r.published_return_pct} − ${benchmarkReturnPct}（基準）＝ ${expected.toFixed(4)} 不符`)
    }
  }

  // (4) price-jump sanity gate：沒標 action 但 |報酬| 超門檻 → 疑漏標減資/現增/分割（穿透漏洞 #1）
  // 2026-08-21 拿掉 `r.return_basis === 'raw_no_action'` 這個 conjunct：
  // EP42 起的 reveal-scan 把「窗內無事件」列一律標 total_return_adjusted（ep42/44/46 共 23 列全部），
  // 於是這條 AND 的第二項恆偽、gate 對開獎路徑 100% 不可達。
  // 實測：ep46 的 3017 published_return_pct 改成 180 仍 PASS；只把 basis 換成 raw_no_action 才 BLOCK。
  // 要問的是「沒標 corporate action 卻出現異常報酬」，這跟用哪種 basis 表達無關。
  if (!r.corporate_action_flag &&
      Number.isFinite(Number(r.published_return_pct)) && Math.abs(Number(r.published_return_pct)) > sanityPct)
    B(`【${tag}】無 corporate action 但週報酬 ${r.published_return_pct}% 超 ±${sanityPct}%，疑漏標減資/現增/分割 → 人工確認事件分類（不得直接發布）`)

  // (5) as-of：requested_end != resolved_end 必須有 as-of 標註
  if (r.requested_end && r.resolved_end && r.requested_end !== r.resolved_end) {
    const rowMeta = r.__meta__ || {}
    const hasAsOf = meta.as_of_label || rowMeta.as_of_label ||
      (Array.isArray(r.warnings) && r.warnings.some(w => /as[-_ ]?of|截至|退回/i.test(String(w))))
    if (!hasAsOf)
      B(`【${tag}】requested_end(${r.requested_end})≠resolved_end(${r.resolved_end}) 但沒標 as-of（休市/盤中退回未揭露）`)
  }

  if (Array.isArray(r.source_trace))
    for (const s of r.source_trace) if (s && s.dataset) usedDatasets.add(normalize(s.dataset))
}

// (6) footer 源必須都在 source_trace 用到的 dataset 裡（禁掛沒算到的源當背書）
if (footerRaw) {
  for (const fs of splitSources(footerRaw)) {
    const n = normalize(fs)
    const hit = [...usedDatasets].some(d => d.includes(n) || n.includes(d))
    if (!hit) B(`footer 源「${fs}」不在任何 source_trace（沒實際餵進計算＝假背書，拿掉或補 source_trace）`)
    if (/finmind/i.test(fs) && !/抽核|以官方為準|轉錄|整理/.test(fs))
      B(`footer 出現「${fs}」但沒標角色降級（FinMind 只能寫成「MOPS 抽核，以官方為準」，禁與官方混寫成「FinMind 交叉」）`)
  }
}

// (7) 候選/篩選源 teeth（B-2 · 漏洞 #2）：全市場籌碼/家數的候選名單產生源禁用已知不可靠源
const candidateSources = candidateRaw ? splitSources(candidateRaw)
  : (meta.candidate_source ? splitSources(String(meta.candidate_source)) : null)
if (candidateSources) {
  for (const cs of candidateSources)
    if (UNRELIABLE.some(u => normalize(cs).includes(u)))
      B(`候選/篩選源「${cs}」是已知不可靠源（Sponsor-gate/會標錯）：footer 再誠實也救不了 selection bias，候選名單必走官方（TWSE/TPEX）`)
} else if (footerRaw && /t86|tpexinsti|dailytrade/.test(normalize(footerRaw))) {
  // 全市場法人籌碼/家數榜卡（footer 有 T86/TPEX insti/dailyTrade）沒宣告候選源 → 無法證明候選層沒用 FinMind 初篩
  B('全市場籌碼/家數榜卡未宣告候選名單產生源（--candidate-source / meta.candidate_source）→ 無法證明候選層沒用 FinMind 初篩（B-2），BLOCK')
}

// (8) fidelity 反向驗：本週已知除息股，必須被正確標記+還原（不只驗 ≠raw，否則漏標 flag=false 會穿透）
if (twt48uRaw) {
  const byId = new Map(rows.map(r => [String(r.id), r]))
  for (const code of readCodes(twt48uRaw, W, '--twt48u')) {
    const r = byId.get(String(code)); if (!r) continue
    if (r.corporate_action_flag !== true)
      B(`fidelity：${code} 在本週除息名單但 corporate_action_flag≠true（漏標，會被當 raw_no_action 放行）`)
    else if (r.return_basis !== 'total_return_adjusted')
      B(`fidelity：${code} 本週除息但 return_basis=${r.return_basis}（必 total_return_adjusted）`)
    if (Number(r.published_return_pct) === Number(r.debug_raw_return_pct))
      B(`fidelity：${code} 本週除息但 published==raw（adj 沒生效）`)
  }
}

// (9) 減資/現增/分割清單交叉（漏洞 #1 強化）：這些股必須 flag=true 或 blocked，不得 raw_no_action
if (capitalRaw) {
  const byId = new Map(rows.map(r => [String(r.id), r]))
  for (const code of readCodes(capitalRaw, W, '--capital-events')) {
    const r = byId.get(String(code)); if (!r) continue
    const handled = r.corporate_action_flag === true || (r.return_status && r.return_status !== 'ok')
    if (!handled)
      B(`capital-event：${code} 本週有減資/現增/分割，但掃描標成 raw_no_action（漏標 → 報酬會嚴重失真）`)
  }
}

// (10) --cards：撈 footer 文字給人眼審（提醒，非硬 gate）
if (cardsGlob) {
  for (const f of collectHtml(cardsGlob)) {
    const html = readFileSync(f, 'utf8')
    for (const m of html.matchAll(/<div class="foot"[^>]*>([\s\S]*?)<\/div>/g))
      W(`footer 待眼審 · ${f.split('/').pop()}：${stripTags(m[1]).trim().slice(0, 120)}`)
  }
}

// (11) 開獎完整性：上集 frozen-call 族群清單，本集開獎卡必逐一涵蓋（漏一個＝不完整）
if (frozenCallsRaw) {
  if (!cardsGlob) B('給了 --frozen-calls 卻沒 --cards：無法驗開獎卡有沒有逐族群涵蓋')
  else {
    const groups = readGroupLabels(frozenCallsRaw, W)
    const allHtml = collectHtml(cardsGlob).map(f => stripTags(readFileSync(f, 'utf8'))).join('\n')
    for (const g of groups)
      if (g && !allHtml.includes(g))
        B(`開獎漏族群「${g}」：上集 frozen-call 沒在本集開獎卡逐一開獎（完整性破，補上或明標「不開獎」原因）`)
    if (groups.length === 0) B('--frozen-calls 解析不出任何族群（fail-closed）')
  }

  // (12) forecast contract：calls[] 存在時驗 M2 register 完整性 + groups drift（無 calls[] 則跳過＝向後相容）
  try {
    const j = JSON.parse(readFileSync(frozenCallsRaw, 'utf8'))
    if (Array.isArray(j.calls) && j.calls.length) {
      const REQ = ['call_id', 'group', 'unit', 'direction', 'window', 'threshold', 'benchmark', 'signals', 'invalidation']
      for (const c of j.calls) {
        const miss = REQ.filter(k => c[k] == null || (Array.isArray(c[k]) && c[k].length === 0))
        if (miss.length) B(`M2 register 不完整：call「${c.call_id || c.group || '?'}」缺 ${miss.join('/')}（沒 register 的 call 開獎不得算命中）`)
      }
      // drift：dedup(calls[].group) 應等於實體 groups[]（雙真相來源不得分叉）
      if (Array.isArray(j.groups)) {
        const cg = [...new Set(j.calls.map(c => c.group).filter(Boolean))].sort()
        const gg = [...new Set(j.groups)].sort()
        if (JSON.stringify(cg) !== JSON.stringify(gg))
          B(`groups drift：calls[].group {${cg.join(',')}} ≠ groups[] {${gg.join(',')}}（§2.2.4 讀 groups[]、記帳讀 calls[]，不得分叉）`)
      }
    }
  } catch { /* 解析失敗已在 (11) readGroupLabels warn 過 */ }
}

function readGroupLabels(v, warn) {
  try {
    const j = JSON.parse(readFileSync(v, 'utf8'))
    const arr = Array.isArray(j) ? j : (j.groups || j.rows || j.data || [])
    return arr.map(x => typeof x === 'string' ? x.trim() : String(x.label || x.group || x.name || '').trim()).filter(Boolean)
  } catch (e) { warn(`--frozen-calls 讀取失敗：${e.message}`); return [] }
}

function normalize(s) { return String(s).toLowerCase().replace(/[\s_\-（）()]/g, '') }
function stripTags(s) { return s.replace(/<[^>]+>/g, '') }
function splitSources(s) { return s.split(/[,、＋+\/]/).map(x => x.trim()).filter(Boolean) }
function readCodes(v, warn, label) {
  try {
    if (v.endsWith('.json')) {
      const j = JSON.parse(readFileSync(v, 'utf8'))
      const arr = Array.isArray(j) ? j : (j.data || j.rows || [])
      const out = []
      for (const x of arr) {
        if (x && typeof x === 'object') {
          // 官方 TWSE/TPEX JSON 欄位名：大寫 Code（TWT48U_ALL）、SecuritiesCode/StockCode、中文公司代號 等
          const code = x.公司代號 ?? x.Code ?? x.code ?? x.SecuritiesCode ?? x.StockCode ??
                       x.SecuritiesCompanyCode ?? x.id
          if (code == null || String(code).trim() === '')
            B(`${label} 有一筆代碼欄位無法解析（官方 JSON 欄位名沒覆蓋？fail-closed 擋下，補欄位名再跑）`)
          else out.push(String(code).trim())
        } else if (x != null) {
          out.push(String(x).trim())
        }
      }
      return out
    }
    return v.split(/[,、\s]/).map(s => s.trim()).filter(Boolean)
  } catch (e) { warn(`${label} 讀取失敗，略過：${e.message}`); return [] }
}
function collectHtml(g) {
  try { const st = statSync(g); return st.isDirectory() ? readdirSync(g).filter(f => /\.html?$/i.test(f)).map(f => join(g, f)) : [g] }
  catch { return [] }
}

// ---- 報告 ----
if (warns.length) { console.log('— 提醒（非 BLOCK）—'); for (const w of warns) console.log('  · ' + w) }
if (blocks.length) {
  console.log(`\n❌ BLOCK（${blocks.length} 條）— 這份開獎／點名資料或卡片不得定案：`)
  for (const b of blocks) console.log('  ✗ ' + b)
  process.exit(2)
}
console.log('✅ PASS — 個股報酬 basis、footer、候選源皆合規，可定案。')
