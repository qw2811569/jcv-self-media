#!/usr/bin/env node
// freeze-published-calls.mjs — 出卡當下凍結公開母體（issuance snapshot）
//
// 為什麼要這支：開獎母體如果每次回頭 grep 可編輯的 HTML，就會每次結果不同（EP40 一晚吵四次的根因）。
// 出卡當下抽一次、連同 PNG 指紋一起凍結；下一集開獎只讀這份 json，永不再碰 HTML。
//
// 用法：node tools/freeze-published-calls.mjs ep40 [--force]
// 產出：ep<N>/published-calls.json
//
// 母體邊界（§2.2.6 · 2026-07-25 R14 收窄）：
//   計分母體＝卡④四象限（data-role="quadrants"／"ranking"）點名的個股。
//   卡③籌碼矩陣＝回顧已發生籌碼，寫進 disclosure[] 不計分。
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

const epArg = process.argv[2]
const force = process.argv.includes('--force')
const policyArg = (() => {
  const i = process.argv.indexOf('--policy')
  return i !== -1 ? process.argv[i + 1] : 'quadrants-v2'
})()
if (!epArg) {
  console.error('用法：node tools/freeze-published-calls.mjs ep40 [--force]')
  process.exit(2)
}
const podcastDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const epDir = path.resolve(podcastDir, epArg)
if (!fs.existsSync(epDir)) {
  console.error(`找不到 ${epArg}/`)
  process.exit(2)
}

// 唯一性必須是**整集全域**的，不能只在「第一個命中的目錄」裡成立。
// 第一版用 `.find()` 挑一個目錄、再數該目錄內的 html：兩個候選目錄各放一份有效卡時，
// 檔案系統列舉順序就決定了凍哪一張，而且完全沒有 ambiguity 訊號
// （Codex Round 2 實跑：EXIT 0 FROZEN）。凍結會啟動 append-only 鎖，錯了不可逆。
const candidates = fs
  .readdirSync(epDir, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => path.join(epDir, d.name))
  .flatMap((dir) => fs.readdirSync(dir)
    .filter((f) => f.endsWith('.html') && /風向|表態/.test(f))
    .map((f) => ({ dir, file: f, rel: path.relative(epDir, path.join(dir, f)) })))
  .sort((a, b) => a.rel.localeCompare(b.rel))
if (!candidates.length) {
  console.error(`${epArg}/ 底下找不到族群風向卡`)
  process.exit(2)
}
// 舊版是 `.find(f => f.endsWith('.html'))`——取目錄裡「第一個」html，
// 也就是讓檔名排序決定要凍哪一張卡。目錄裡多一份舊版存檔（`0-archive-舊版.html` 之類）
// 就會凍到錯的來源，連 card_html_sha256 一起錯；而 published_at 一旦回填就被 append-only 鎖住，
// 錯的 snapshot 變成不可逆。這種事不能靠「目錄剛好只有一張」。
// --card 吃的是 episode-relative path（`<目錄>/<檔名>`），不是裸 basename——
// 裸 basename 在跨目錄同名時一樣有歧義。
const cardArg = (() => { const i = process.argv.indexOf('--card'); return i >= 0 ? process.argv[i + 1] : null })()
let picked
if (cardArg) {
  const matches = candidates.filter((c) => c.rel === cardArg || c.file === cardArg)
  if (matches.length !== 1) {
    console.error(`❌ --card ${cardArg} 在 ${epArg}/ 底下命中 ${matches.length} 份（要剛好 1 份）。候選：`)
    for (const c of candidates) console.error(`   ${c.rel}`)
    process.exit(2)
  }
  picked = matches[0]
} else if (candidates.length !== 1) {
  console.error(`❌ ${epArg}/ 底下有 ${candidates.length} 份族群風向卡，凍結來源不唯一：`)
  for (const c of candidates) console.error(`   ${c.rel}`)
  console.error('   凍結是不可逆的（published_at 會啟動 append-only 鎖）。')
  console.error('   把非本次出貨的卡移出，或用 --card <目錄>/<檔名> 明寫要凍哪一份。')
  process.exit(2)
} else {
  picked = candidates[0]
}
const cardDir = picked.dir
const htmlFile = picked.file
const html = fs.readFileSync(path.join(cardDir, htmlFile), 'utf8')

function section(role) {
  const i = html.indexOf(`data-role="${role}"`)
  if (i === -1) return ''
  const start = html.lastIndexOf('<section', i)
  const end = html.indexOf('</section>', i)
  return html.slice(start === -1 ? i : start, end === -1 ? html.length : end)
}

// 從同集 biaotai-scan.json 撈發卡當下的量化特徵（找不到就留 null，不編造）
let scanEvidence = null
let scanRankingStatus = null
try {
  const sp = path.join(epDir, 'biaotai-scan.json')
  if (fs.existsSync(sp)) {
    const scan = JSON.parse(fs.readFileSync(sp, 'utf8'))
    scanEvidence = Object.fromEntries((scan.evidence ?? []).map((e) => [e.stock_id, e]))
    scanRankingStatus = new Map()
    for (const key of ['main_ranking', 'expressed_ranking', 'flow_out_ranking', 'divergence_ranking']) {
      for (const row of scan[key] ?? []) {
        const code = String(row.stock_id ?? '')
        if (!code) continue
        if (scanRankingStatus.has(code)) {
          console.error(`BLOCK: biaotai scan 公開四格重複代號 ${code}`)
          process.exit(1)
        }
        scanRankingStatus.set(code, typeof row.status === 'string' ? row.status : row.status?.label ?? null)
      }
    }
  }
} catch { scanEvidence = null }

function attributionOf(code) {
  const e = scanEvidence?.[code]
  if (!e) return null
  const m = e.metrics ?? {}
  const q12 = e.gates?.quadrant_1_2 ?? {}
  return {
    q: m.q_weaker_side_over_adv ?? null,
    foreign_lots: m.foreign_lots ?? null,
    trust_lots: m.trust_lots ?? null,
    recent2_foreign: m.recent2_foreign_lots ?? null,
    recent2_trust: m.recent2_trust_lots ?? null,
    price_state: m.price_state ?? null,
    raw_return_pct: m.raw_return_pct ?? null,
    excess_pct_points: m.excess_pct_points ?? null,
    avg_daily_volume_lots: m.avg_daily_volume_lots ?? null,
    industry: e.industry ?? null,
    q2_entry_class: q12.raw_price_stage === 'q2' ? q12.entry_class ?? null : null,
    q2_entry_rule_id: q12.raw_price_stage === 'q2' ? q12.q2_entry_gate?.rule_id ?? null : null,
    q2_entry_gate_pass: q12.raw_price_stage === 'q2' ? q12.q2_entry_gate_pass ?? null : null,
  }
}

function stripTags(s) {
  return s
    .replace(/<[^>]+>/g, ' ')
    .replaceAll('&gt;', '>')
    .replaceAll('&lt;', '<')
    .replaceAll('&amp;', '&')
    .replaceAll('&quot;', '"')
    .replace(/\s+/g, ' ')
    .trim()
}

const DECAY_QUALIFIER = 'buy_flow_decay_below_50pct'

function statusCodeForLabel(sourceStatus) {
  const value = String(sourceStatus ?? '')
  if (value.includes('衰退')) return 'continuation_decay'
  if (value.includes('流出要避')) return 'flow_out_avoid'
  if (value.includes('看戲別當佈局')) return 'divergence_watch_only'
  if (value.includes('新訊號')) return 'new_signal'
  if (value.includes('續訊號')) return 'continuation'
  if (value.includes('退場')) return 'exit'
  if (value.includes('未觸發')) return 'not_triggered'
  return null
}

function issuanceQualifiersForStatusCode(statusCode) {
  return statusCode === 'continuation_decay' ? [DECAY_QUALIFIER] : []
}

function scanStatusForCode(code, quadrant) {
  const ranked = scanRankingStatus?.get(code) ?? null
  const evidenceStatus = scanEvidence?.[code]?.status
  const evidenceLabel = typeof evidenceStatus === 'string' ? evidenceStatus : evidenceStatus?.label ?? null
  if (ranked && (quadrant === 1 || quadrant === 2)) {
    const rankedCode = statusCodeForLabel(ranked)
    const evidenceCode = statusCodeForLabel(evidenceLabel)
    if (evidenceCode && rankedCode !== evidenceCode) {
      console.error(`BLOCK: ${code} Q${quadrant} ranking/evidence status 不同源（ranking=${ranked}；evidence=${evidenceLabel}）`)
      process.exit(1)
    }
  }
  return ranked ?? ((quadrant === 1 || quadrant === 2) ? evidenceLabel : null)
}

// core4_plus_evidence：證據頁只補充同一批 call 的可讀依據，不擴大計分母體。
// 先建 code→signal，再由四象限頁決定 calls；兩頁集合稍後做 fail-closed parity。
const evidenceSection = section('evidence')
const evidenceSignals = new Map()
const evidenceCodes = []
if (evidenceSection) {
  const evidenceRe = /<article class="evidence-stock"[^>]*data-stock-code="(\d{4})"[^>]*>([\s\S]*?)<\/article>/g
  let em
  while ((em = evidenceRe.exec(evidenceSection)) !== null) {
    const code = em[1]
    if (evidenceSignals.has(code)) {
      console.error(`BLOCK: 證據頁重複個股 ${code}`)
      process.exit(1)
    }
    evidenceCodes.push(code)
    evidenceSignals.set(code, stripTags(em[2]))
  }
}

// ---- 卡④：計分母體 -------------------------------------------------------
const calls = []
const SCORED_ROLES = policyArg === 'legacy-card03-card04' ? ['quadrants', 'ranking', 'matrix'] : ['quadrants', 'ranking']
for (const role of SCORED_ROLES) {
  const sec = section(role)
  if (!sec) continue
  const quadRe = /<article class="quad[^"]*" data-quadrant="(\d)">([\s\S]*?)(?=<article class="quad|<p class="m-note|$)/g
  let qm
  while ((qm = quadRe.exec(sec)) !== null) {
    const quadrant = Number(qm[1])
    const body = qm[2]
    const h3 = body.match(/<h3>([\s\S]*?)<\/h3>/)
    const slot = h3 ? stripTags(h3[1]) : ''
    const stockRe = /<div class="q-stock"([^>]*)>([\s\S]*?)<\/div>\s*<\/div>/g
    let sm
    while ((sm = stockRe.exec(body)) !== null) {
      const attrs = sm[1]
      const b = sm[2]
      const name = b.match(/q-name">([^<]+)/)
      const code = b.match(/q-code">(\d{4})/)
      if (!name || !code) continue
      const price = b.match(/class="q-price[^"]*">([^<]+)/)
      const sig = b.match(/q-sig">([\s\S]*)/)
      const statusAttr = attrs.match(/\bdata-source-status="([^"]*)"/)
      const visibleTag = b.match(/class="q-tag">([^<]*)/)
      const htmlStatus = stripTags(statusAttr?.[1] ?? visibleTag?.[1] ?? '') || null
      const scanStatus = scanStatusForCode(code[1], quadrant)
      const htmlStatusCode = statusCodeForLabel(htmlStatus)
      const scanStatusCode = statusCodeForLabel(scanStatus)
      if (scanStatusCode && !htmlStatusCode) {
        console.error(`BLOCK: ${code[1]} scan status=「${scanStatus}」，但卡面沒有可對齊的 typed status`)
        process.exit(1)
      }
      if (scanStatusCode && htmlStatusCode !== scanStatusCode) {
        console.error(`BLOCK: ${code[1]} status 不同源（scan=${scanStatus}/${scanStatusCode}；card=${htmlStatus}/${htmlStatusCode}）`)
        process.exit(1)
      }
      const sourceStatus = scanStatus ?? htmlStatus
      const sourceStatusCode = scanStatusCode ?? htmlStatusCode
      calls.push({
        call_id: `${epArg.toUpperCase()}-${code[1]}`,
        code: code[1],
        name: name[1].trim(),
        card_role: role,
        quadrant,
        slot,
        price_at_issue: price ? price[1].trim() : null,
        signal: evidenceSignals.get(code[1]) ?? (sig ? stripTags(sig[1]) : ''),
        // 卡面 q-tag/status 是 issuance 語意的一部分。特別是「衰退」不能在 freeze 時掉字，
        // 否則 forecast checker 只看見 q1/q2，會把混合 call 靜默當成純方向 call。
        source_status: sourceStatus,
        source_status_code: sourceStatusCode,
        issuance_qualifiers: issuanceQualifiersForStatusCode(sourceStatusCode),
        scored: true,
        // 歸因快照（R24 A 裁決）：月底要回答「什麼特徵的 call 比較準」，
        // 這些值在開獎時 scan 已被覆蓋，必須在發卡當下凍住。
        attribution: attributionOf(code[1]),
      })
    }
  }
}

if (evidenceSection) {
  const callCodes = calls.map((call) => call.code)
  if (JSON.stringify(evidenceCodes) !== JSON.stringify(callCodes)) {
    console.error(`BLOCK: 證據頁與四象限點名不同源同序（evidence=${evidenceCodes.join(',')}；calls=${callCodes.join(',')}）`)
    process.exit(1)
  }
  const emptySignals = calls.filter((call) => !call.signal).map((call) => call.code)
  if (emptySignals.length) {
    console.error(`BLOCK: 證據頁無法為四象限 call 提供 signal：${emptySignals.join(',')}`)
    process.exit(1)
  }
}

// legacy policy：卡③是表格式，calls 需另抽（v2 不走這段）
if (SCORED_ROLES.includes('matrix')) {
  const sec = section('matrix')
  const rowRe = /<tr[^>]*>([\s\S]*?)<\/tr>/g
  let rm
  while ((rm = rowRe.exec(sec)) !== null) {
    const rowText = stripTags(rm[1])
    // 性質欄＝最後一個 <td>。原本用 rowText.slice(-12) 盲切字元，
    // 一列兩檔時（「玉山金 2884／第一金 2892 … +1.0／+1.5% 真沒動」）
    // 會把價格欄一起切進來還被截頭，產出 ".0／+1.5% 真沒動" 這種髒字串。
    const cells = [...rm[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/g)].map((c) => stripTags(c[1]).trim())
    const nature = cells.length ? cells[cells.length - 1] : rowText.slice(-12)
    const codes = [...rowText.matchAll(/(\d{4})\b/g)].map((m) => m[1]).filter((c) => c !== '2026')
    for (const code of new Set(codes)) {
      if (calls.some((c) => c.code === code)) continue
      const nameMatch = rowText.match(new RegExp(`([\\u4e00-\\u9fa5]{2,8}(?:-KY)?)[*＊†\\s]*${code}`))
      if (!nameMatch) continue
      calls.push({
        call_id: `${epArg.toUpperCase()}-${code}`,
        code,
        name: nameMatch[1],
        card_role: 'matrix',
        quadrant: null,
        slot: nature,
        price_at_issue: null,
        signal: rowText.slice(0, 120),
        scored: true,
      })
    }
  }
}

// ---- 卡③：回顧層，不計分 ------------------------------------------------
const disclosure = []
const matrix = SCORED_ROLES.includes('matrix') ? '' : section('matrix')
if (matrix) {
  const rowRe = /<tr[^>]*>([\s\S]*?)<\/tr>/g
  let rm
  while ((rm = rowRe.exec(matrix)) !== null) {
    const cells = [...rm[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/g)].map((m) => stripTags(m[1]))
    if (!cells.length) continue
    // 先 strip tags 再抓「股名＋代號」，否則會抓到 class="..." 這類屬性字串當股名
    const rowText = stripTags(rm[1])
    const codes = [...rowText.matchAll(/(\d{4})\b/g)].map((m) => m[1]).filter((c) => c !== '2026')
    for (const code of new Set(codes)) {
      const nameMatch = rowText.match(new RegExp(`([\\u4e00-\\u9fa5]{2,8}(?:-KY)?)[*＊†\\s]*${code}`))
      disclosure.push({
        code,
        name: nameMatch ? nameMatch[1] : null,
        card_role: 'matrix',
        layer: 'retrospective',
        nature: cells[cells.length - 1] ?? '',
        scored: false,
        note: '卡③籌碼矩陣＝回顧已發生法人籌碼，不是下週承諾（§2.2.6 R14）',
      })
    }
  }
}

// ---- publication proof：PNG 指紋 ----------------------------------------
const cardHtmlSha = crypto.createHash('sha256').update(fs.readFileSync(path.join(cardDir, htmlFile))).digest('hex')
const assets = fs
  .readdirSync(cardDir)
  .filter((f) => f.endsWith('.png'))
  .sort()
  .map((f) => ({
    file: f,
    sha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(cardDir, f))).digest('hex'),
    bytes: fs.statSync(path.join(cardDir, f)).size,
  }))

let priorVersions = []
const asOf = (html.match(/data-date="(\d{4}-\d{2}-\d{2})"/) ?? [])[1] ?? null
const issuedAt = (html.match(/data-issued-at="(\d{4}-\d{2}-\d{2})"/) ?? [])[1] ?? asOf
// 評估窗＝卡④「觀察週 <start>–<end>」，不是卡頭的截至日（Codex R16 P0：window 分叉）
const quadSec = section('quadrants') || section('ranking')
const windowDates = [...quadSec.matchAll(/觀察週[^<]*<span data-date="(\d{4}-\d{2}-\d{2})"><\/span>[^<]*<span data-date="(\d{4}-\d{2}-\d{2})"><\/span>/g)][0]
const evalWindow = windowDates
  ? { start: windowDates[1], end: windowDates[2], source: '卡④觀察週' }
  : { start: null, end: null, source: 'PARSE_FAILED' }
const outPath = path.join(epDir, 'published-calls.json')
if (fs.existsSync(outPath)) {
  const prev = JSON.parse(fs.readFileSync(outPath, 'utf8'))
  // published_at 一旦有值＝已對外承諾，--force 也不得覆寫（Codex R16 D5：force 曾是 append-only 的後門）
  if (prev.published_at) {
    console.error(`BLOCK: ${epArg}/published-calls.json 已標 published_at=${prev.published_at}`)
    console.error('  首次公開後只能 append 更正版，不得覆寫（§2.2.6 append-only）。--force 不能繞過此鎖。')
    process.exit(1)
  }
  if (!force) {
    console.error(`BLOCK: ${epArg}/published-calls.json 已存在（尚未公開）。確認要重凍再加 --force。`)
    process.exit(1)
  }
  priorVersions = prev.published_versions ?? []
}

const snapshot = {
  episode: epArg.toUpperCase(),
  issued_at: issuedAt,
  card_source: path.relative(podcastDir, path.join(cardDir, htmlFile)),
  card_html_sha256: cardHtmlSha,
  forecast_role_policy: policyArg,
  scoring_basis:
    '計分母體＝四象限排行頁點名個股；evidence 頁只補同一母體的依據、不新增點名（§2.2.6 · 卡③籌碼矩陣＝回顧不計分）',
  benchmark: '個股除權息還原總報酬，扣同窗 TAIEX 發行量加權股價報酬指數（TWSE MI_INDEX type=IND）',
  window: evalWindow,
  reveal_episode: null,
  published_at: null,
  published_urls: [],
  // append-only 版本鏈：首次公開後每次更正 append 一筆，母體＝所有已公開版本的聯集
  // （Codex R16 D5：last-publish-wins 允許看到行情後刪輸家，已廢止）
  published_versions: priorVersions,
  assets,
  calls,
  disclosure,
}
// v2 生效前提：本集卡③必須是純回顧，不得有個股級前瞻／行動詞
if (policyArg === 'quadrants-v2') {
  const FORWARD_PATTERNS = [
    // 對未來的指示／建議＝前瞻語
    /下週看[^，。]/, /下週還/, /續買/, /續抱/, /偷偷埋伏/, /最值錢/,
    /誰在佈局/, /在佈局/, /先看戲/, /當戲看/, /別追/, /追高別上/, /要避/,
    /風向計/, /不記分/, /不當發動題/, /不是預測題/,
  ]
  const mtxt = stripTags(section('matrix'))
  const hit = FORWARD_PATTERNS.filter((re) => re.test(mtxt)).map((re) => re.source)
  if (hit.length) {
    console.error(`BLOCK: 卡③出現前瞻／行動詞「${hit.join('、')}」，不夠格宣告 quadrants-v2`)
    console.error('  v2 的前提是卡③純回顧。要嘛把這些詞清掉，要嘛該檔進卡④接受計分。')
    console.error('  （legacy 集請加 --policy legacy-card03-card04）')
    process.exit(1)
  }
}

if (!calls.length) {
  console.error('BLOCK: forecast role 抽不到任何個股 — DOM 結構可能已變，不寫出空 snapshot（fail-closed）')
  process.exit(1)
}
if (evalWindow.source === 'PARSE_FAILED') {
  console.error('BLOCK: 抽不到卡④觀察週日期 — 評估窗不明不得凍結')
  process.exit(1)
}
fs.writeFileSync(outPath, `${JSON.stringify(snapshot, null, 2)}\n`)
console.log(`FROZEN: ${path.relative(podcastDir, outPath)}`)
console.log(`  計分母體 ${calls.length} 檔：${calls.map((c) => `${c.name} ${c.code}`).join('、')}`)
console.log(`  回顧層 ${disclosure.length} 筆（不計分）· PNG ${assets.length} 張已存指紋`)
console.log('  ⚠ 卡實際發佈後，回填 published_at／published_urls 才算 freeze 完成')
