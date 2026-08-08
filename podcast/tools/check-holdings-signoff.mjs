#!/usr/bin/env node
// check-holdings-signoff.mjs — 持倉段的人工簽核 receipt（R25 Codex P0-9／P0-10）
//
// 爆炸鏈（Codex R25）：研究候選、現股、權證、已賣／剩餘部位混在一起 →
// 候選被講成已買、部分出場被講成全出 → **聽眾收到錯誤的利益揭露**。
//
// Calibrate 實測：持倉**零結構化 artifact**，只存在於 draft.md 的散文裡——
// 它們本來就沒有分開的地方可以混。
//
// Qwen R26 判「傷害是 P0 但可控性極低，唯一 control 是人工 sign-off，不能機械化」。
// 對，機器不知道你到底買了沒。但**「不能機械化」不等於「不留紀錄」**：
//   機器能驗的：簽核有沒有綁到「現在這一版持倉段」、段內每個代號有沒有被登記、
//               每筆有沒有標清楚是現股／權證／研究候選、持有／已出場
//   機器驗不了的：那些登記是不是真的（只有本人知道）
//
// 所以這支跟視覺簽核同一招：**簽核綁持倉段的內容指紋，段內任何字改了就失效**。
// 段外改動不失效——否則每次修稿都要重簽，那是誤擋，人就學會無腦重簽。
//
// 用法：
//   node tools/check-holdings-signoff.mjs ep42
//   node tools/check-holdings-signoff.mjs --dir <path> [--print-hash]
//   node tools/check-holdings-signoff.mjs ep42 --sign 奎叔
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

const podcastDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const arg = (n, d = null) => { const i = process.argv.indexOf(n); return i !== -1 ? process.argv[i + 1] : d }
const epArg = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : null
const dir = arg('--dir', epArg ? path.join(podcastDir, epArg) : null)
if (!dir) { console.error('用法：node tools/check-holdings-signoff.mjs ep42｜--dir <path>'); process.exit(2) }
if (!fs.existsSync(dir)) { console.error(`找不到 ${dir}`); process.exit(2) }

const draftPath = path.join(dir, 'draft.md')
if (!fs.existsSync(draftPath)) {
  console.log('沒有 draft.md — 持倉簽核不適用')
  process.exit(0)
}
const draft = fs.readFileSync(draftPath, 'utf8')

// 持倉段用明確標記界定。沒有標記就找不到段——那本身要說清楚，不是靜默略過。
const SECTION = /<!--\s*holdings:start\s*-->([\s\S]*?)<!--\s*holdings:end\s*-->/
const m = draft.match(SECTION)
if (!m) {
  // 稿裡有講持倉但沒標記段落，跟「這集不談持倉」是兩件事
  //
  // 但偵測前要先扣掉固定收尾詞：check-ep-deliverables 強制每一集收尾寫
  // 「祝大家買進就漲停，賣出就跌停」，那句必然含「買進」。不扣掉的話，
  // 一個 gate 要求你寫的字會讓另一個 gate 判你違規——任何沒有持倉段的集數
  // 都會被誤報卡死（EP44 實例）。扣的是那一整行，不是「買進」兩個字，
  // 所以正文裡真的講「買進成本」「買進部位」仍然抓得到。
  const OUTRO_LINE = /^韭菜之聲[，,]\s*祝大家買進就漲停[，,]\s*賣出就跌停[。.]?\s*我是奎叔[，,]\s*(?:下)?星期[三五]見[。.]?$/gm
  const scanText = draft.replace(OUTRO_LINE, '')
  const mentions = /持倉|部位|成本|出場|買進|抱著/.test(scanText)
  if (mentions) {
    console.error('❌ 稿裡提到持倉相關字眼，但沒有 <!-- holdings:start/end --> 標記')
    console.error('   沒有界定的段就無法綁簽核——研究候選、現股、權證、已出場會混在散文裡（Codex R25 P0-9）')
    process.exit(1)
  }
  console.log('沒有持倉段 — 不適用')
  process.exit(0)
}
const section = m[1]
const sectionSha = crypto.createHash('sha256').update(section.trim()).digest('hex')

if (process.argv.includes('--print-hash')) {
  console.log(`section_sha256=${sectionSha}`)
  process.exit(0)
}

const receiptPath = path.join(dir, 'holdings-signoff.json')
const signBy = arg('--sign')
// 段內出現的四碼代號＝必須被登記的對象
const codesInSection = [...new Set(section.match(/\b[1-9]\d{3}\b/g) ?? [])]

if (signBy) {
  const receipt = {
    _purpose: '持倉段的人工簽核。機器驗不了「你到底買了沒」，但驗得了「這份簽核綁的是不是現在這一版持倉段」。',
    _what_human_confirms: [
      '每一筆是現股／權證／研究候選，分清楚了',
      '持有／部分出場／全數出場，狀態正確',
      '沒有把研究候選講成已買，沒有把部分出場講成全出',
    ],
    reviewed_at: new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei', dateStyle: 'short', timeStyle: 'medium' }).format(new Date()),
    reviewed_by: signBy,
    section_sha256: sectionSha,
    positions: codesInSection.map((c) => ({ code: c, name: '', kind: 'TODO(equity|warrant|research_candidate)', state: 'TODO(holding|partial_exit|exited|not_held)' })),
  }
  fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
  console.log(`SIGNED: ${path.basename(dir)} 持倉段（${codesInSection.length} 個代號）`)
  console.log('  ⚠ positions 的 kind／state 是 TODO — 要逐筆填，那才是這份簽核的內容')
  process.exit(0)
}

console.log(`=== 持倉簽核（${path.basename(dir)}）===\n`)
console.log(`持倉段 ${section.trim().split('\n').length} 行｜提到 ${codesInSection.length} 個代號：${codesInSection.join('、') || '（無）'}`)

const errors = []
if (!fs.existsSync(receiptPath)) {
  errors.push('沒有 holdings-signoff.json — 持倉段沒有人確認過。' +
    '機器不知道你買了沒，但「沒人確認」跟「確認過」必須分得出來')
} else {
  const r = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
  if (!r.reviewed_by) errors.push('reviewed_by 是空的 — 沒具名就不是簽核')
  if (r.section_sha256 !== sectionSha) {
    errors.push(`持倉段在簽核後改過（section 指紋不符）— ` +
      `簽的是舊版。改了持倉內容就要重看重簽，這正是「候選被講成已買」的入口`)
  }
  const registered = new Set((r.positions ?? []).map((p) => String(p.code)))
  const missing = codesInSection.filter((c) => !registered.has(c))
  if (missing.length) {
    errors.push(`段內提到 ${missing.join('、')} 但 positions 沒列進 — ` +
      `沒登記的部位就是混在散文裡的那些`)
  }
  const todo = (r.positions ?? []).filter((p) => /TODO/.test(`${p.kind}${p.state}`))
  if (todo.length) {
    errors.push(`${todo.length} 筆的 kind／state 還是 TODO（${todo.map((p) => p.code).join('、')}）— ` +
      `沒填等於沒分清楚現股／權證／候選、持有／已出場`)
  }
}

if (errors.length) {
  console.error(`\n❌ ${errors.length} 項：`)
  for (const e of errors) console.error(`   ${e}`)
  console.error('\nFAIL: 持倉段未經確認，不得錄音')
  process.exit(1)
}
console.log('\nPASS: 持倉段有具名簽核，且簽的是現在這一版')
