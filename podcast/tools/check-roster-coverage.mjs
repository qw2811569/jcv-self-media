#!/usr/bin/env node
// check-roster-coverage.mjs — 卡「最後一頁」點名的每一檔，名冊都要有
//
// 這次出事的漏法：掃卡只看 <tr> 表格，最後一頁是 div 結構就整頁沒掃到，
// 於是誤判 EP32/34/36 是「純族群制、沒點名個股」。用戶：「從第一次族群表態開始，
// 最後一頁都是點名個股，我拜託你，你們發現問題是選擇隱藏嗎？」
//
// 為什麼按「名稱」比對而不是代號：EP32/34 的卡上根本不印代號（只寫「聯茂 CCL材料」），
// 而 EP38/40 的卡上會出現「2410–2400 是燈」這種價位數字。用 4 位數 regex 兩邊都會錯。
// 名稱字典來自 FinMind TaiwanStockInfo（data/stock-names.json，3,125 檔）。
//
// 為什麼只掃最後一頁：最後一頁才是 forecast role（下週看哪一格）。
// 前面幾頁是本週籌碼回顧，被點到不代表是預測母體。
//
// 用法：node tools/check-roster-coverage.mjs [--verbose]
import fs from 'node:fs'
import path from 'node:path'

const podcastDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const roster = JSON.parse(fs.readFileSync(path.join(podcastDir, 'data/forecast-roster.json'), 'utf8'))
const NAMES = JSON.parse(fs.readFileSync(path.join(podcastDir, 'data/stock-names.json'), 'utf8'))
const verbose = process.argv.includes('--verbose')

// 各集的卡檔（新增集數沒登記就 FAIL，不會靜默跳過）
const CARD_OF = {
  EP32: 'ep32/下週族群風向/下週族群風向.html',
  EP34: 'ep34/下週族群風向/下週族群風向.html',
  EP36: 'ep36/下週族群風向/下週族群風向.html',
  EP38: 'ep38/誰先表態圖卡/EP38-誰先表態.html',
  EP40: 'ep40/下週族群風向/EP40-下週族群風向.html',
}

// 名稱字典：長名優先比對，否則「統一」會先吃掉「統一超」、「南亞」吃掉「南亞科」
const byName = new Map()
for (const [code, v] of Object.entries(NAMES)) {
  if (v.name.length < 2) continue
  if (!byName.has(v.name)) byName.set(v.name, code)
}
// 卡上用的俗稱／簡寫（官方名對不上時的補充；只加確定的，不猜）
const ALIAS = {
  日月光: '3711', 台積: '2330', 台積電: '2330', 環球晶: '6488', 中美晶: '5483',
  南電: '8046', 華邦電: '2344', 力積電: '6770', 南亞科: '2408', 世界先進: '5347',
  東和鋼鐵: '2006', 統一超: '2912', 遠東銀: '2845', 台灣高鐵: '2633', 遠東新: '1402',
  中華電: '2412', 長榮航: '2618', 元大期貨: '6023',
}
// ALIAS 要覆蓋字典：FinMind 的「日月光」是已下市的 2311，卡上講的是合併後的日月光投控 3711
for (const [n, c] of Object.entries(ALIAS)) byName.set(n, c)

// 同時是常用中文詞的股名。卡上不印代號的集數（EP32/34）只能靠名稱比對，
// 這幾個會被散文誤觸：「籌碼數字在前一頁」→ 數字 5287、「EP36 正文已點名」→ 正文 4906、
// 「三星財報」（韓廠）→ 三星 5007（台廠鋼鐵）。印代號的集數不受影響（要求代號相鄰）。
const AMBIGUOUS_IN_PROSE = new Set(['數字', '正文', '三星', '大江', '中興'])
const SORTED_NAMES = [...byName.keys()].sort((a, b) => b.length - a.length)

const strip = (html) =>
  html
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&[a-z]+;/g, ' ')
    .replace(/\s+/g, ' ')

// 最後一頁 = 最後一個 "EP.<n>" 卡頭之後的內容（五集卡都用這個頁首格式）
const lastPage = (text, epNum) => {
  const marks = [...text.matchAll(new RegExp(`EP\\.\\s*${epNum}`, 'g'))].map((m) => m.index)
  if (marks.length < 2) return null
  return text.slice(marks[marks.length - 1])
}

let fail = 0
console.log('=== 名冊 × 卡面最後一頁 雙向覆蓋檢查 ===\n')

// 觀察窗是手打的，手打的東西一定會錯（2026-07-26 實際錯過一次：EP40 寫成
// 2026-07-28~08-01＝週二到週六）。兩道驗：必須週一到週五；有 frozen snapshot 時必須一致。
const WD = '一二三四五六日'
for (const ep of roster.episodes) {
  const [a, b] = (ep.window ?? '').split('~')
  const da = new Date(`${a}T00:00:00Z`), db = new Date(`${b}T00:00:00Z`)
  if (Number.isNaN(+da) || Number.isNaN(+db)) { console.error(`❌ ${ep.episode}：觀察窗格式壞 ${ep.window}`); fail += 1; continue }
  const wa = (da.getUTCDay() + 6) % 7, wb = (db.getUTCDay() + 6) % 7
  if (wa !== 0 || wb !== 4) {
    console.error(`❌ ${ep.episode}：觀察窗 ${a}(週${WD[wa]})~${b}(週${WD[wb]}) 不是週一到週五`)
    fail += 1
  }
  const snapPath = path.join(podcastDir, ep.episode.toLowerCase(), 'published-calls.json')
  if (fs.existsSync(snapPath)) {
    const w = JSON.parse(fs.readFileSync(snapPath, 'utf8')).window ?? {}
    if (w.start && w.end && (`${w.start}~${w.end}` !== ep.window)) {
      console.error(`❌ ${ep.episode}：名冊窗 ${ep.window} ≠ frozen snapshot 窗 ${w.start}~${w.end}`)
      console.error('      → 月底 evaluator 讀名冊 CSV 會算出跟 frozen cohort 不同的報酬')
      fail += 1
    }
  }
}
if (!fail) console.log('觀察窗：五集皆為週一~週五，且與 frozen snapshot 一致\n')

for (const ep of roster.episodes) {
  const rel = CARD_OF[ep.episode]
  if (!rel) { console.error(`❌ ${ep.episode}：名冊有這集但 CARD_OF 沒登記卡檔 — 無法驗證`); fail += 1; continue }
  const abs = path.join(podcastDir, rel)
  if (!fs.existsSync(abs)) { console.error(`❌ ${ep.episode}：卡檔不存在 ${rel}`); fail += 1; continue }

  const full = strip(fs.readFileSync(abs, 'utf8'))
  const page = lastPage(full, ep.episode.replace(/\D/g, ''))
  if (!page) { console.error(`❌ ${ep.episode}：抓不到最後一頁（找不到 ≥2 個 EP.<n> 卡頭）`); fail += 1; continue }

  // 一律用名稱比對，不看有沒有代號。
  // 早期版本按「卡上有無代號」二選一，EP36 打臉了那個假設：同一頁裡
  // 「兆豐金 2886」有代號，但「台泥 −4.7 萬張」「遠東銀也在這格」沒有。混合才是常態。
  // 撞常用詞由 AMBIGUOUS_IN_PROSE 擋，長名優先 + 吃掉已匹配區段避免子字串重複命中。
  let scratch = page
  const onCard = new Map()
  for (const nm of SORTED_NAMES) {
    if (AMBIGUOUS_IN_PROSE.has(nm)) continue
    if (!scratch.includes(nm)) continue
    onCard.set(byName.get(nm), nm)
    scratch = scratch.split(nm).join(' '.repeat(nm.length))
  }

  const inRoster = new Map(ep.rows.filter((r) => r.code).map((r) => [r.code, r.name]))
  // 卡上出現但明文登記為「非點名」的（例如 EP36 講統一 1216 業務時提到統一超 2912）。
  // 走白名單不走啟發式：啟發式會連真的漏收一起濾掉，白名單至少留下決策紀錄。
  const acked = new Map((ep.mentions_not_calls ?? []).map((m) => [m.code, m.reason]))
  const missing = [...onCard].filter(([c]) => !inRoster.has(c) && !acked.has(c))
  const phantom = [...inRoster].filter(([c]) => !onCard.has(c))

  console.log(`${ep.episode}（名冊 ${inRoster.size} 檔｜最後一頁偵測 ${onCard.size} 檔）`)
  if (verbose) console.log(`   偵測到：${[...onCard].map(([c, n]) => `${n}${c}`).join('、')}`)
  if (missing.length) {
    console.error(`   ❌ 卡上有、名冊沒有：${missing.map(([c, n]) => `${n} ${c}`).join('、')}`)
    console.error('      → 這就是漏掉整頁 div 結構的失效模式，補進 forecast-roster.json')
    fail += 1
  }
  if (phantom.length) {
    console.error(`   ❌ 名冊有、最後一頁找不到：${phantom.map(([c, n]) => `${n} ${c}`).join('、')}`)
    console.error('      → 幻覺、卡被改過、或該檔其實只出現在前面幾頁（不屬 forecast 母體）')
    fail += 1
  }
  for (const [c, reason] of acked) {
    if (onCard.has(c)) console.log(`   ℹ 卡上有 ${onCard.get(c)} ${c} 但登記為非點名：${reason.slice(0, 46)}…`)
    else { console.error(`   ❌ ${c} 登記在 mentions_not_calls 但卡上根本沒出現 — 白名單過期`); fail += 1 }
  }
  if (!missing.length && !phantom.length) console.log('   ✅ 雙向一致')
  console.log('')
}

for (const ep of Object.keys(CARD_OF)) {
  if (!roster.episodes.some((e) => e.episode === ep)) {
    console.error(`❌ ${ep}：有卡檔但名冊沒這集 — 忘了回填`); fail += 1
  }
}

if (fail) { console.error(`FAIL: ${fail} 項不一致`); process.exit(1) }
console.log('PASS: 五集名冊與卡面最後一頁雙向一致')
