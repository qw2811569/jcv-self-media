#!/usr/bin/env node
// check-sector-board.mjs — 族群榜 gate（P0-2 · R30 三方簽字定案）
//
// EP39 事故的核心不是「數字算錯」，是**數字對、scope 錯**：
// 那 10 檔的漲幅確實正確（research.md 有逐檔驗），但它們是 tracking pool 的 10 檔，
// 不是全市場掃描的 TOP 10。聽眾聽到「全市場領軍」，實際是「池內領軍」。
// 所以這支必須在**數字完全正確**的狀態下仍然擋下來——這跟「算錯」型的 gate 不同級。
//
// 而且同一件事在四個載體各講一個版本：
//   parser 輸出 TPEx 874 → research.md:74 手抄成 889 → 卡面寫「三個頭」→ 口播講「兩個頭」。
// 四段四個版本，中間沒有任何機械連結可以對帳。
//
// 五類檢查：
//   1. schema 契約（sector-scan/v1 的 12 key）
//   2. 候選源（必須 official，不得 tracking_pool／known_list／FinMind）
//   3. 母體錨定兩層：count 上界檢查 + code-set exact equality
//   4. 領軍證據：必要（≥3 檔過門檻）∩ 充分（TOP40≥3 且 TOP20≥2）
//   5. 斷言 parity：claims 文字裡的頭數／scope 用詞，與 rows+taxonomy 重算 exact 一致
//
// 用法：
//   node tools/check-sector-board.mjs ep42
//   node tools/check-sector-board.mjs --scan <path> [--market-pack <path>]
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { adjustedTotalReturnPct } from './lib/market-fetch.mjs'

const podcastDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const argOf = (n) => { const i = process.argv.indexOf(n); return i !== -1 ? process.argv[i + 1] : null }
const epArg = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : null
const positionalScan = epArg?.endsWith('.json') ? path.resolve(podcastDir, epArg) : null
const scanPath = argOf('--scan') ?? positionalScan ?? (epArg ? path.join(podcastDir, epArg, 'sector-board.json') : null)
const packPath = argOf('--market-pack')
  ?? (positionalScan ? path.join(path.dirname(positionalScan), 'market-pack.json') : (epArg ? path.join(podcastDir, epArg, 'market-pack.json') : null))

if (!scanPath) {
  console.error('用法：node tools/check-sector-board.mjs ep42｜<scan.json>｜--scan <path> [--market-pack <path>]')
  process.exit(2)
}
if (!fs.existsSync(scanPath)) {
  console.error(`找不到 ${scanPath}`)
  console.error('  族群榜的數字必須先落盤成 sector-board.json。')
  console.error('  現況是掃描腳本在 .tmp/（ephemeral，已消失）→ 人工抄進 research.md → 再人工抄進')
  console.error('  gen-sector-card.mjs 的字面陣列。三段兩次人工抄，抄錯不會有人知道。')
  process.exit(2)
}
const scan = JSON.parse(fs.readFileSync(scanPath, 'utf8'))
const pack = packPath && fs.existsSync(packPath) ? JSON.parse(fs.readFileSync(packPath, 'utf8')) : null

const errors = []
const E = (code, m) => errors.push(`【${code}】${m}`)

// ---- 1. schema 契約 --------------------------------------------------------
const ROOT = ['schema_version', 'episode', 'window', 'scan_contract', 'universe', 'taxonomy', 'source_evidence', 'board', 'rows']
if (scan.schema_version !== 'sector-board/v1') {
  E('schema', `schema_version 必須 sector-board/v1，實為「${scan.schema_version}」— 舊的 pool-only JSON 會被新 parser 當全市場`)
}
for (const k of ROOT) if (!(k in scan)) E('schema', `root 缺 ${k}`)

const contract = scan.scan_contract ?? {}
const universe = scan.universe ?? {}
const rows = Array.isArray(scan.rows) ? scan.rows : []
const board = scan.board ?? {}

// ---- 2. 候選源 -------------------------------------------------------------
// EP39 事故的直接成因。數字可以全對，只要來源是池，就不能宣稱全市場。
const OFFICIAL_SOURCES = ['official_full_market']
const src = contract.candidate_source
if (!OFFICIAL_SOURCES.includes(src)) {
  E('全市場斷言', `candidate_source=${src ?? 'missing'}，只接受 ${OFFICIAL_SOURCES.join('／')}。` +
    `tracking_pool／known_list／FinMind 初篩都會讓榜單 selection-biased（` +
    `ep-planning-checklist.md:124-126 候選只能官方；card-format-system.md:133 說 FinMind 可用是舊的，本 gate 採前者）`)
}
// provenance：舊版是 `for (const ev of scan.source_evidence ?? [])`——陣列空的時候
// 迴圈整個不跑，**零證據直接過關**，卻仍宣稱 official_full_market。
// 而且 raw_sha256 只檢查欄位在不在，從沒拿去比對真檔；`.tmp/` 那條檢查也形同虛設
// （實測 EP41 的 16 筆證據沒有一筆帶 local_path）。
const evidence = Array.isArray(scan.source_evidence) ? scan.source_evidence : []
if (OFFICIAL_SOURCES.includes(src) && evidence.length === 0) {
  E('provenance', '宣稱 official_full_market 但 source_evidence 是空的 —— ' +
    '沒有任何可還原的輸入，這個斷言證明不了。零證據不能等於通過。')
}
// data/raw/ 是內容定址的（檔名＝sha256）。
// 它被 podcast/.gitignore 排除（本機／外部儲存），乾淨 checkout 上不會有——
// 那種情況必須明確 BLOCK 說「驗不了」，不能因為驗不了就當通過。
//
// **這裡證明得到與證明不到的，要講清楚：**
// 證明得到：每一筆宣告的指紋都拿得出對應原件（抄一個不存在的 sha 會被抓）。
// 證明不到：這個原件**就是這個來源**的原件。raw blob 是裸陣列、不帶任何描述自己的
// 欄位（沒有 endpoint／date／market），所以把 A 來源的指紋抄到 B 來源身上，
// 這裡抓不出來——實測驗過確實抓不到。
// 而且因為是內容定址，「檔案 sha 等於宣告 sha」幾乎恆真，那條比對只擋得住 raw 被改壞，
// 擋不住張冠李戴。要真的綁住 provenance，raw 落盤時必須連 endpoint／date 一起記。
const rawDir = path.join(podcastDir, 'data/raw')
const rawDirExists = fs.existsSync(rawDir)
if (evidence.length > 0 && !rawDirExists) {
  E('provenance', `data/raw/ 不在本機（它不進版控），無法比對 ${evidence.length} 筆 raw_sha256。` +
    'provenance 驗不了就是驗不了——要驗請先還原 raw evidence（見 tools/backup-raw.mjs）。')
}
for (const ev of evidence) {
  const id = ev.source_id ?? '?'
  if (/^\.tmp\//.test(String(ev.local_path ?? ''))) {
    E('provenance', `候選來源路徑 ${ev.local_path} 為 ephemeral（.tmp/ 會被清掉），` +
      `不可作為全市場斷言依據；需落盤到 data/ 並附 SHA-256`)
  }
  if (!ev.raw_sha256) {
    E('provenance', `source_evidence[${id}] 缺 raw_sha256 — 無法還原當時輸入`)
    continue
  }
  if (!ev.returned_date) E('provenance', `source_evidence[${id}] 缺 returned_date — 無法確認資料屬於哪一天`)
  if (!rawDirExists) continue
  const rawPath = path.join(rawDir, `${ev.raw_sha256}.json`)
  if (!fs.existsSync(rawPath)) {
    E('provenance', `source_evidence[${id}] 的 raw_sha256=${String(ev.raw_sha256).slice(0, 12)}… ` +
      '在 data/raw/ 找不到對應檔 — 宣告了指紋卻拿不出原件')
    continue
  }
  const actual = crypto.createHash('sha256').update(fs.readFileSync(rawPath)).digest('hex')
  if (actual !== ev.raw_sha256) {
    E('provenance', `source_evidence[${id}] 指紋對不上：宣告 ${String(ev.raw_sha256).slice(0, 12)}…，` +
      `實檔 ${actual.slice(0, 12)}… — raw 被改過或指紋是抄的`)
  }
}

// ---- 3. 母體錨定（兩層）----------------------------------------------------
// 第一層：count。scan 若是 N 日交集，只能做上界檢查，不可 exact equality。
// 第二層：code-set。count 相等不證明成員——10 個真池股加 1,943 個假代碼也湊得出 1,953。
const MARKETS = ['twse', 'tpex']
const windowKind = scan.window?.kind ?? (Array.isArray(scan.window?.session_dates) && scan.window.session_dates.length > 1 ? 'intersection' : 'single_day')

for (const mk of MARKETS) {
  const u = universe[mk]
  if (!u) { E('母體', `universe 缺 ${mk} — 單市場掃描不得宣稱全市場（上櫃漏掉聽眾聽不出來）`); continue }
  const scanned = new Set(rows.filter((r) => r.security?.market === mk).map((r) => r.security?.stock_id))
  if (scanned.size !== u.scanned_count) {
    E('母體', `${mk}：rows 實際 ${scanned.size} 檔 ≠ universe.scanned_count ${u.scanned_count}`)
  }
  // 漏斗 exact：端點 ⊇ 交集 ⊇ 報酬可算 ⊇ 過門檻
  const chain = [
    ['endpoint_count', u.endpoint_count],
    ['scanned_count', u.scanned_count],
    ['return_eligible_count', u.return_eligible_count],
    ['liquidity_eligible_count', u.liquidity_eligible_count],
  ].filter(([, v]) => Number.isInteger(v))
  for (let i = 1; i < chain.length; i += 1) {
    if (chain[i][1] > chain[i - 1][1]) {
      E('母體', `${mk}：${chain[i][0]} ${chain[i][1]} > ${chain[i - 1][0]} ${chain[i - 1][1]} — 漏斗只能越縮越小`)
    }
  }
  // market-pack 錨（同日同市場才 exact；N 日交集只能當上界）
  if (pack) {
    // 必須挑**同一天**那列。market-pack 是多日的，取 counts[0] 會拿到別天——
    // 同一類跨日比對錯誤在 check-market-pack 也犯過一次。
    const asOf = scan.window?.as_of
    const packRows = (pack.rows ?? []).filter((r) => r.market === mk && (!asOf || r.date === asOf))
    const counts = packRows.map((r) => r.breadth?.universe_count).filter(Number.isInteger)
    if (!packRows.length && (pack.rows ?? []).some((r) => r.market === mk)) {
      E('母體', `${mk}：market-pack 沒有 ${asOf} 那一天的列（有其他天）— 不得拿別天的 count 當錨`)
    }
    if (!counts.length) {
      E('母體', `${mk}：market-pack 沒有這個市場的 breadth.universe_count，無法錨定`)
    } else if (windowKind === 'single_day') {
      if (u.endpoint_count !== counts[0]) {
        E('母體', `${mk}：單日窗下 endpoint_count ${u.endpoint_count} 必須 === market-pack universe_count ${counts[0]}（同日同市場同 ordinary 規則，差異只能是 bug）`)
      }
    } else {
      const minCount = Math.min(...counts)
      if (u.scanned_count > minCount) {
        E('母體', `${mk}：${windowKind} 窗的交集 ${u.scanned_count} > 各端點日最小 count ${minCount} — 交集不可能大於任一端點日`)
      }
    }
  } else {
    // market-pack 未接上時退化為結構性不等式（只擋數量荒謬，不擋成員偽造）
    if (u.scanned_count < 100) {
      E('母體', `${mk}：scanned_count 只有 ${u.scanned_count} 檔卻宣稱全市場 — ` +
        `雙市場普通股各約 850-1,100 檔。這是「池內冒充全市場」的指紋`)
    }
  }
  // code-set exact：唯一的充分證明
  if (Array.isArray(u.expected_codes)) {
    const expected = new Set(u.expected_codes)
    const missing = [...expected].filter((c) => !scanned.has(c))
    const extra = [...scanned].filter((c) => !expected.has(c))
    if (missing.length || extra.length) {
      E('母體', `${mk}：code-set 不一致 — 缺 ${missing.length} 檔（${missing.slice(0, 5).join('、')}…）、` +
        `多 ${extra.length} 檔（${extra.slice(0, 5).join('、')}…）。count 相等不證明成員`)
    }
  } else if (u.codes_sha256) {
    // Codex R31 §E4 false negative 2：原本只要有任意 codes_sha256 就放行，
    // 從不重算比對——等於「附一個字串就算證明」。
    const canon = [...scanned].sort().join(',')
    const got = crypto.createHash('sha256').update(canon).digest('hex')
    if (got !== u.codes_sha256) {
      E('母體', `${mk}：codes_sha256 不符 — 宣告 ${String(u.codes_sha256).slice(0, 16)}…、` +
        `實際 rows 重算 ${got.slice(0, 16)}…。附字串不等於證明`)
    }
  } else {
    E('母體', `${mk}：缺 expected_codes 與 codes_sha256 — 只有 count 無法證明掃到的是哪些檔`)
  }
}

// ---- 4. 領軍證據（必要 ∩ 充分）--------------------------------------------
// 讀 R30 簽字的 nested 契約（rows[].security / .measures / .memberships），
// 不是扁平欄位。Codex R31 §E4 抓到：checker 原本讀 r.taxonomy_group_id、
// r.adjusted_return_pct、r.liquidity_eligible，但簽字的是 nested；
// 合法 v1 artifact 會讓 checker 看到 0 member、0 ranked row，**有 leader 的真產出全部 FAIL**。
// 我的 fixture 用扁平形狀所以沒抓到——fixture 跟著錯誤實作長，就驗不出實作偏離契約。
const groupOf = (r) => r.memberships?.leader_topic_id ?? r.taxonomy_group_id
const returnOf = (r) => r.measures?.published_return_pct ?? r.adjusted_return_pct
const eligibleOf = (r) => r.measures?.eligible ?? r.liquidity_eligible
const idOf = (r) => r.security?.stock_id

// 新 collector 的發布報酬契約：raw 只能待在 debug_raw_return_pct；
// 有公司行動時，published 必須由同一批事件重算成還原總報酬。
if (contract.debug_raw_metric === 'debug_raw_return_pct') {
  const sourceIds = new Set((scan.source_evidence ?? []).map((item) => item.source_id))
  for (const r of rows) {
    const measures = r.measures ?? {}
    if (measures.return_status !== 'ok') continue
    const start = measures.start_close
    const end = measures.end_close
    if (!Number.isFinite(start) || !Number.isFinite(end) || start <= 0) {
      E('報酬口徑', `${idOf(r) ?? '?'} return_status=ok 但 start/end close 不合法`)
      continue
    }
    const raw = ((end / start) - 1) * 100
    if (!Number.isFinite(measures.debug_raw_return_pct)
      || Math.abs(measures.debug_raw_return_pct - raw) > 0.00001) {
      E('報酬口徑', `${idOf(r)} debug_raw_return_pct 無法由兩端 raw close 重算`)
    }
    const actions = measures.corporate_actions ?? []
    for (const action of actions) {
      if (!action.source_evidence_id || !sourceIds.has(action.source_evidence_id)) {
        E('provenance', `${idOf(r)} 公司行動 ${action.date ?? '?'} 的 source_evidence_id ` +
          `${action.source_evidence_id ?? 'missing'} 找不到對應 raw evidence`)
      }
    }
    const expected = adjustedTotalReturnPct(start, end, actions)
    if (!Number.isFinite(measures.published_return_pct)
      || Math.abs(measures.published_return_pct - expected) > 0.011) {
      E('報酬口徑', `${idOf(r)} published_return_pct=${measures.published_return_pct}，` +
        `依 corporate_actions 重算=${expected.toFixed(6)}（容忍僅供 2 位小數發布捨入）`)
    }
    const expectedBasis = actions.length ? 'total_return_adjusted' : 'total_return'
    if (measures.return_basis !== expectedBasis) {
      E('報酬口徑', `${idOf(r)} return_basis=${measures.return_basis}，事件數 ${actions.length} 應為 ${expectedBasis}`)
    }
  }
}

// 人工主題沒覆蓋時必須落官方產業 fallback；不能再把有產業碼的 97% 股票
// 全塞進「其他」，然後把「領軍 0 個」誤講成市場結論。
if ((contract.grouping_precedence ?? []).includes('official_industry_fallback')) {
  const industryPrefix = contract.official_industry_id_prefix ?? 'industry:'
  for (const r of rows) {
    const membership = r.memberships ?? {}
    const industryCode = r.security?.official_industry_code ?? ''
    const industryName = r.security?.official_industry_name ?? ''
    if (!membership.leader_topic_basis || !membership.leader_topic_label) {
      E('族群覆蓋', `${idOf(r) ?? '?'} 缺 leader_topic_basis / leader_topic_label`)
      continue
    }
    if (membership.leader_topic_basis === 'official_industry_fallback') {
      if (!industryCode || !industryName) {
        E('族群覆蓋', `${idOf(r)} 宣告 official_industry_fallback 但官方產業碼／名稱為空`)
      }
      if (membership.leader_topic_id !== `${industryPrefix}${industryCode}`) {
        E('族群覆蓋', `${idOf(r)} fallback id=${membership.leader_topic_id}，` +
          `應為 ${industryPrefix}${industryCode}`)
      }
      if (membership.leader_topic_label !== industryName) {
        E('族群覆蓋', `${idOf(r)} fallback label=${membership.leader_topic_label}，應為 ${industryName}`)
      }
    } else if (membership.leader_topic_basis === 'catch_all' && industryCode && industryName) {
      E('族群覆蓋', `${idOf(r)} 已有官方產業 ${industryCode} ${industryName} 卻仍落 catch-all`)
    }
  }
}

const shapeIsNested = rows.some((r) => r.measures || r.memberships)
const shapeIsFlat = rows.some((r) => r.taxonomy_group_id !== undefined || r.adjusted_return_pct !== undefined)
if (shapeIsFlat && !shapeIsNested) {
  E('schema', 'rows 用扁平欄位（taxonomy_group_id／adjusted_return_pct／liquidity_eligible），' +
    '但 R30 簽字的契約是 nested（security／measures／memberships）。' +
    '扁平形狀只該出現在舊 fixture，真 collector 必須產 nested')
}

const byGroup = new Map()
for (const r of rows) {
  const g = groupOf(r)
  if (!g) continue
  if (!byGroup.has(g)) byGroup.set(g, [])
  byGroup.get(g).push(r)
}
// 代號重複＝資料完整性問題。台股代號全市場唯一，重複只可能是：
// 掃描把同一檔收兩次、或兩段資料 merge 時撞號。任何以代號當 key 的下游（排名、族群歸屬、
// 卡面對帳）都會被靜默覆蓋——建 fixture 時就踩到過。
const seenIds = new Map()
for (const r of rows) {
  const id = r.security?.stock_id
  if (!id) { E('schema', `rows 有列缺 security.stock_id`); continue }
  if (seenIds.has(id)) {
    E('資料完整性', `代號 ${id} 重複（${seenIds.get(id)} vs ${r.security?.name}）— ` +
      `台股代號全市場唯一；重複會讓排名／族群歸屬被靜默覆蓋`)
  } else seenIds.set(id, r.security?.name)
}

const ranked = rows
  .filter((r) => Number.isFinite(returnOf(r)) && eligibleOf(r))
  .sort((a, b) => returnOf(b) - returnOf(a))
const rankOf = new Map(ranked.map((r, i) => [idOf(r), i + 1]))

// ---- 榜上真正顯示的那幾列（R39 Codex blocker#2 ＋ Qwen 第七個）------------------
// 原本 checker 從 leader_topic_ids 驗到 claims，**完全沒碰 strong_row_ids／weak_row_ids**
// （實測 grep -c = 0），而那兩個才是卡面上聽眾看到的 7 強 3 弱。
// 後果：整排換掉、順序打亂、或塞進不在母體的代號，checker 照樣 PASS。
// 這裡照 collector 的同一規則獨立重算（collect-sector-board.mjs:196-197），再逐項比對。
const expectStrong = ranked.slice(0, 7).map(idOf)
const expectWeak = ranked.slice(-3).map(idOf)
const gotStrong = board.strong_row_ids ?? []
const gotWeak = board.weak_row_ids ?? []

const sameSeq = (a, b) => a.length === b.length && a.every((x, i) => x === b[i])
if (!Array.isArray(board.strong_row_ids) || !Array.isArray(board.weak_row_ids)) {
  E('display-set-missing', 'artifact 缺 strong_row_ids／weak_row_ids —— 卡面顯示的榜沒有可驗來源')
} else {
  // 順序也要對：卡面是排行榜，第 1 名跟第 7 名換位置是實質錯誤，不是排版差異。
  if (!sameSeq(gotStrong, expectStrong)) {
    E('strong-set-mismatch',
      `strong_row_ids 與重算不符\n     宣告 ${gotStrong.join(',') || '(空)'}\n     重算 ${expectStrong.join(',')}`)
  }
  if (!sameSeq(gotWeak, expectWeak)) {
    E('weak-set-mismatch',
      `weak_row_ids 與重算不符\n     宣告 ${gotWeak.join(',') || '(空)'}\n     重算 ${expectWeak.join(',')}`)
  }
  // Qwen R39b 第七個 blocker：eligible < 10 時 slice(0,7) 與 slice(-3) 會重疊，
  // 同一檔同時出現在「本週最強」與「本週最弱」。collector 不擋、renderer 不擋。
  const overlap = gotStrong.filter((id) => gotWeak.includes(id))
  if (overlap.length) {
    E('strong-weak-overlap',
      `同一檔同時列入強榜與弱榜：${overlap.join('、')}（eligible ${ranked.length} 檔不足以切出互斥的 7＋3）` +
      `\n     這不是排序問題，是卡面會同時說某檔最強又最弱`)
  }
  // 榜上每一列都必須在母體內——防「憑空多一檔」。
  const pop = new Set(ranked.map(idOf))
  const ghosts = [...gotStrong, ...gotWeak].filter((id) => !pop.has(id))
  if (ghosts.length) {
    E('display-row-not-in-population', `榜上有不在 eligible 母體的代號：${ghosts.join('、')}`)
  }
}

// 領軍判準抽成函式，好讓「宣告的」與「重算的」用同一套規則
const qualifies = (gid) => {
  const members = (byGroup.get(gid) ?? []).filter(eligibleOf)
  if (members.length < 3) return { ok: false, members, why: `過門檻僅 ${members.length} 檔（需 ≥3）` }
  const inTop40 = members.filter((r) => (rankOf.get(idOf(r)) ?? 1e9) <= 40).length
  const inTop20 = members.filter((r) => (rankOf.get(idOf(r)) ?? 1e9) <= 20).length
  if (inTop40 < 3 || inTop20 < 2) {
    return { ok: false, members, inTop40, inTop20, why: `過門檻 ${members.length} 檔，但 TOP40 僅 ${inTop40} 檔、TOP20 僅 ${inTop20} 檔（需 TOP40≥3 且 TOP20≥2）；是參與者不是領軍` }
  }
  return { ok: true, members, inTop40, inTop20 }
}

// catch-all 桶（「其他」「未分類」）不該能當領軍主題——它不是主題，是「沒歸到主題的剩下」。
// 但不能寫死在 gate 裡，要由 scan 明文宣告，否則 taxonomy 改名就繞過去了。
const catchAll = new Set(contract.catch_all_group_ids ?? [])
if (!contract.catch_all_group_ids) {
  E('schema', 'scan_contract 缺 catch_all_group_ids — 必須明文宣告哪些是 catch-all 桶' +
    '（「其他」「未分類」之類）。不宣告的話那種桶會因為成員多而自動「合格」成領軍主題')
}
const leaderIds = board.leader_topic_ids ?? []
if (board.leader_topic_labels !== undefined) {
  const expectedLabels = leaderIds.map((gid) => {
    const member = (byGroup.get(gid) ?? [])[0]
    return member?.memberships?.leader_topic_label ?? gid
  })
  if (!Array.isArray(board.leader_topic_labels)
    || board.leader_topic_labels.length !== expectedLabels.length
    || board.leader_topic_labels.some((label, index) => label !== expectedLabels[index])) {
    E('領軍證據', `leader_topic_labels 與 leader_topic_ids 的 canonical label 不一致；` +
      `宣告 ${JSON.stringify(board.leader_topic_labels)}，重算 ${JSON.stringify(expectedLabels)}`)
  }
}
// 宣告的每個頭都要真的合格
for (const gid of leaderIds) {
  if (catchAll.has(gid)) {
    E('領軍證據', `「${gid}」是 catch-all 桶，不得宣稱為領軍主題`)
    continue
  }
  const v = qualifies(gid)
  if (!v.ok) E('領軍證據', `族群「${gid}」${v.why}，不可宣稱領軍`)
}
// **反向也要驗**：重算全部 qualifying groups，宣告漏掉的要點名。
// Codex R31 §E4 false negative 1：原本只迭代 board.leader_topic_ids，
// 漏掉第四個真正合格的頭仍 PASS——那不符合「必要∩充分」的 equality，
// 而且正是「講兩個頭但其實有三個」那類事故的另一面。
const allQualifying = [...byGroup.keys()].filter((g) => !catchAll.has(g) && qualifies(g).ok)
const undeclared = allQualifying.filter((g) => !leaderIds.includes(g))
if (undeclared.length) {
  E('領軍證據', `這些族群合格但沒被宣告為頭：${undeclared.join('、')}。` +
    `領軍集合必須 exact——漏講跟多講一樣是錯的口徑`)
}

// ---- 5. 斷言 parity --------------------------------------------------------
// 卡面寫「三個頭」但重算是 2 → exit 1。四段各自表述就是這樣發生的。
const CN_NUM = { 一: 1, 二: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 }
for (const claim of board.claims ?? []) {
  const text = String(claim.text ?? '')
  // 「個頭」是舊用詞、「個大類」是 2026-07-29 起的新用詞；兩個都要能被重算對帳，
  // 否則換個講法就等於把這條 parity 關掉。
  const m = text.match(/([一二兩三四五六七八九\d]+)\s*個(?:頭|大類)/)
  if (m) {
    const said = CN_NUM[m[1]] ?? Number(m[1])
    if (Number.isFinite(said) && said !== leaderIds.length) {
      E('claim-mismatch', `斷言「${text.slice(0, 30)}」寫 ${said} 個頭，但 leader_topic_ids 重算 = ${leaderIds.length}` +
        `（${leaderIds.join('、')}）。三載體必須同源`)
    }
  }
  // scope 用詞與 candidate_source 必須一致。刪掉「全市場」三個字不能豁免——
  // 「全場第」「最強」「領軍」「排行」同樣是最高級斷言。
  const superlative = text.match(/全市場|全場第|領軍|最強|排行|這週就是/)
  if (superlative && claim.scope !== 'all_market_ordinary') {
    E('全市場斷言', `斷言含「${superlative[0]}」但 claim.scope=${claim.scope ?? 'missing'}，` +
      `最高級用詞必須搭 all_market_ordinary`)
  }
  if (superlative && !OFFICIAL_SOURCES.includes(src)) {
    E('全市場斷言', `斷言含「${superlative[0]}」但 candidate_source=${src}；` +
      `數字就算全對，來源是池就不是全市場（EP39 事故：漲幅正確、scope 錯）`)
  }
}

// ---- 輸出 ------------------------------------------------------------------
console.log(`=== 族群榜 gate（${path.relative(podcastDir, scanPath)}）===\n`)
console.log(`EP${scan.episode}｜窗 ${scan.window?.session_dates?.join('~') ?? '?'}（${windowKind}）`)
console.log(`候選源 ${src ?? 'missing'}｜rows ${rows.length} 檔｜族群 ${byGroup.size} 個｜領軍 ${leaderIds.length} 個`)
console.log(`market-pack 錨：${pack ? '已接上' : '未接上（退化為結構性不等式，只擋數量荒謬）'}\n`)

if (errors.length) {
  console.error(`❌ ${errors.length} 項不合格：`)
  for (const e of errors) console.error(`   ${e}`)
  console.error('\nFAIL: 族群榜不得定案')
  console.error('  注意：這些錯不是「數字算錯」。EP39 那 10 檔漲幅完全正確，錯的是 scope——')
  console.error('  池內 10 檔被講成全市場領軍。數字對不代表可以發。')
  process.exit(1)
}
console.log('PASS: 候選源官方、母體雙層錨定、領軍證據充分、斷言與重算一致')
