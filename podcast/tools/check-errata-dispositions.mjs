#!/usr/bin/env node
// check-errata-dispositions.mjs — 錄音待更正 ⚠ 條目的裁處 gate（Brief 3A · sinceEp=47）
//
// 爆炸鏈：EP42 上架 17 天、`recording-corrections.md` 建立 16 天，一條更正都沒出去。
// EP42-45 的 ⚠ 條目零處置、零對外更正，而且沒有任何 gate 會叫——
// check-ep-deliverables 只驗結構（自註「不涵蓋語意與數據口徑」），
// review-error-ledger 只管開獎判定錯誤且明文「恆 exit 0、永不 BLOCK」。
//
// 裁決（兩層，詳見 podcast/gates/ERRATA-GATE-closure.md）：
//   pre-gate（EP < 47）— 未裁處 ⚠ 只報不擋。舊集在規則存在前就出了貨，
//     拿舊帳永遠綁架新集＝把 gate 變成釘子戶，這是 brief 明文禁止的失敗模式。
//     但積欠**每次跑都列出來**、逐條裁處才消失——不設日落、不靜默消失。
//   governed（EP ≥ 47）— 未裁處 ⚠ 擋「下一集」出貨（exit 1，點名哪集哪條）。
//     不設滾動窗：governed 層的帳沒有理由腐爛；裁處成本是四選一＋receipt，
//     拒絕裁處十集就該大聲擋十集，不該悄悄降級成 report-only。
//
// 裁處不是「欄位有填就算」——「判定不對外」是零外部動作的逃生門，所以：
//   每種處置都要 anchor（receipt）；「判定不對外」另需 ≥20 字可反駁理由，
//   且同集 reason／anchor 不得重複（整批貼同一句＝sweep，擋）；
//   一 key 只准命中一條 ⚠ row（寬 key 一把掃＝擋）。gate 驗不了 receipt 的真實性，
//   但把「靜默不做」變成「逐條、可 audit、造價不低的聲明」——這是靜態 checker 的天花板。
//
// 用法：
//   node tools/check-errata-dispositions.mjs ep48 [--root <podcastDir>]    # 出貨 gate（check-all 呼叫）
//   node tools/check-errata-dispositions.mjs --backlog [--root <podcastDir>] # 列全部積欠待辦

import fs from 'node:fs'
import path from 'node:path'
import {
  SINCE_ERRATA_GATE,
  CORRECTIONS_FILE,
  DISPOSITIONS_FILE,
  parseCorrectionsText,
  adjudicate,
} from './lib/errata-corpus.mjs'

const defaultPodcastDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const rootIdx = process.argv.indexOf('--root')
const podcastDir = rootIdx !== -1 ? path.resolve(process.argv[rootIdx + 1]) : defaultPodcastDir
if (rootIdx !== -1 && !process.argv[rootIdx + 1]) {
  console.error('用法：--root <podcastDir>')
  process.exit(2)
}
if (!fs.existsSync(podcastDir) || !fs.statSync(podcastDir).isDirectory()) {
  console.error(`找不到 podcast 目錄：${podcastDir}`)
  process.exit(2)
}

const backlogMode = process.argv.includes('--backlog')
let epArg = null
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i]
  if (a === '--root') { i++; continue }
  if (!a.startsWith('--')) { epArg = a; break }
}
if (!backlogMode && !epArg) {
  console.error('用法：node tools/check-errata-dispositions.mjs ep48｜--backlog（可加 --root <podcastDir>）')
  process.exit(2)
}
const shipEp = epArg ? Number(String(epArg).replace(/\D/g, '')) || 0 : null

// ---- 掃全部 epNN 目錄：有清單檔或裁處檔的集才進裁決 ----
const episodes = []
for (const name of fs.readdirSync(podcastDir)) {
  const m = /^ep(\d+)$/.exec(name)
  if (!m) continue
  const dir = path.join(podcastDir, name)
  if (!fs.statSync(dir).isDirectory()) continue
  const corrPath = path.join(dir, CORRECTIONS_FILE)
  const sidePath = path.join(dir, DISPOSITIONS_FILE)
  const hasCorr = fs.existsSync(corrPath)
  if (!hasCorr && !fs.existsSync(sidePath)) continue
  const items = hasCorr ? parseCorrectionsText(fs.readFileSync(corrPath, 'utf8')) : []
  let sidecar = null
  if (fs.existsSync(sidePath)) {
    try {
      sidecar = JSON.parse(fs.readFileSync(sidePath, 'utf8'))
    } catch (e) {
      sidecar = { __error: String(e.message).split('\n')[0] }
    }
  }
  episodes.push({ ep: Number(m[1]), items, sidecar })
}
episodes.sort((a, b) => a.ep - b.ep)

const { blockers, debt, sweepTally, blocks, governs } = adjudicate({ episodes, shipEp })

// ---- 輸出 ----
const fmtUndisposed = (b) => `EP${b.ep}:${b.item.line} ⚠ ${b.item.excerpt}`
const undisposedOf = (list) => list.filter((b) => b.kind === 'undisposed')
const receiptErrsOf = (list) => list.filter((b) => b.kind !== 'undisposed')
const tallyByEp = (list) => {
  const t = new Map()
  for (const u of undisposedOf(list)) t.set(u.ep, (t.get(u.ep) ?? 0) + 1)
  return [...t.entries()].sort((a, b) => a[0] - b[0]).map(([ep, n]) => `EP${ep}×${n}`)
}
const HOW_TO = '裁處方式：在該集目錄寫 corrections-dispositions.json（key=⚠ row 原文 substring，' +
  'type=已對外更正／已封鎖 Shorts／判定不對外／已重錄，每種都要 anchor；判定不對外另需 reason）。' +
  '格式與裁決全文：podcast/gates/ERRATA-GATE-closure.md'

if (backlogMode) {
  console.log(`=== 待更正處置積欠（生效集數 EP${SINCE_ERRATA_GATE} 起擋出貨；之前只報不擋）===`)
  const gu = undisposedOf(blockers)
  const ge = receiptErrsOf(blockers)
  console.log(gu.length || ge.length
    ? `\n❌ governed 層（EP≥${SINCE_ERRATA_GATE}，下一集出貨會被擋）：未裁處 ${gu.length} 條、receipt 問題 ${ge.length} 筆`
    : `\n✅ governed 層（EP≥${SINCE_ERRATA_GATE}）：無未裁處`)
  for (const b of gu) console.log(`  ${fmtUndisposed(b)}`)
  for (const b of ge) console.log(`  EP${b.ep} ${b.message}`)
  const du = undisposedOf(debt)
  const de = receiptErrsOf(debt)
  console.log(du.length || de.length
    ? `\n📌 pre-gate 積欠（EP<${SINCE_ERRATA_GATE}，不擋出貨，逐條裁處才消失）：${du.length} 條`
    : `\n✅ pre-gate 積欠（EP<${SINCE_ERRATA_GATE}）：無`)
  for (const b of du) console.log(`  ${fmtUndisposed(b)}`)
  for (const b of de) console.log(`  EP${b.ep} ${b.message}`)
  if (Object.keys(sweepTally).length) {
    console.log(`\n已裁處分佈：${Object.entries(sweepTally).map(([k, v]) => `${k}×${v}`).join('、')}`)
  }
  if (du.length || gu.length) console.log(`\n${HOW_TO}`)
  process.exit(blockers.length ? 1 : 0)
}

if (blocks) {
  const gu = undisposedOf(blockers)
  console.log(`待更正處置：EP${shipEp} 被擋 — governed 層有 ${gu.length} 條 ⚠ 未裁處、receipt 問題 ${receiptErrsOf(blockers).length} 筆`)
  for (const b of gu) console.log(`  ${fmtUndisposed(b)}`)
  for (const b of receiptErrsOf(blockers)) console.log(`  EP${b.ep} ${b.message}`)
  if (debt.length) console.log(`（另有 pre-gate 積欠 ${undisposedOf(debt).length} 條：${tallyByEp(debt).join('、')}——不擋，但不會自己消失）`)
  console.log(HOW_TO)
  process.exit(1)
}

const debtN = undisposedOf(debt).length
const line1 = governs
  ? `待更正處置：EP${shipEp} 可出貨（governed 層未裁處 0）`
  : `待更正處置：EP${shipEp} 早於生效集數 EP${SINCE_ERRATA_GATE}，不適用 blocking（積欠仍列帳）`
console.log(line1)
if (debtN) {
  console.log(`📌 pre-gate 積欠 ${debtN} 條未裁處（${tallyByEp(debt).join('、')}）——只報不擋；跑 --backlog 看逐條`)
  for (const b of receiptErrsOf(debt)) console.log(`  EP${b.ep} ${b.message}`)
}
if (Object.keys(sweepTally).length) {
  console.log(`已裁處分佈：${Object.entries(sweepTally).map(([k, v]) => `${k}×${v}`).join('、')}`)
}
if (governs && !episodes.some((e) => e.ep === shipEp)) {
  console.log(`（EP${shipEp} 自己的 ${CORRECTIONS_FILE} 尚未產生——錄後 QA 建清單後，自下一集出貨起受檢）`)
}
process.exit(0)
