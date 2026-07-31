#!/usr/bin/env node
// check-visual-signoff.mjs — 人眼看過的 receipt（R33 §C3）
//
// 為什麼機械 gate 不夠：有些東西驗不了——bar 寬度比例「看起來」對不對、
// kicker 文案「像不像韭菜之聲會講的話」、四張卡滑過去故事連不連貫、
// 是不是「靜帳」那個感覺（#F4EEE1/#F0501C、數字是主角）。
//
// 但「必須人眼看」不等於「靠人記得看」。receipt 把它變成可查的狀態：
// 簽核綁在**當時那幾張 PNG 的 sha256** 上，PNG 重 render 後舊簽核自動失效。
//
// 用法：
//   node tools/check-visual-signoff.mjs ep42                     # 驗
//   node tools/check-visual-signoff.mjs ep42 --sign 奎叔 [--note "..."]   # 簽
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

const podcastDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const epArg = process.argv[2]
if (!epArg) { console.error('用法：node tools/check-visual-signoff.mjs ep42 [--sign <人>]'); process.exit(2) }
const epDir = path.join(podcastDir, epArg)
if (!fs.existsSync(epDir)) { console.error(`找不到 ${epArg}/`); process.exit(2) }
const arg = (n) => { const i = process.argv.indexOf(n); return i !== -1 ? process.argv[i + 1] : null }
const signBy = arg('--sign')
const receiptPath = path.join(epDir, 'visual-signoff.json')

const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')
const collectPngs = () => {
  const out = []
  const walk = (d, prefix) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const abs = path.join(d, e.name)
      const rel = prefix ? `${prefix}/${e.name}` : e.name
      if (e.isDirectory()) walk(abs, rel)
      else if (/\.(png|jpe?g)$/i.test(e.name)) out.push({ rel, sha256: sha(abs) })
    }
  }
  walk(epDir, '')
  return out
}

const pngs = collectPngs()
if (!pngs.length) {
  console.log(`${epArg} 沒有卡圖 — 視覺簽核不適用`)
  process.exit(0)
}

if (signBy) {
  const receipt = {
    _purpose: '人眼看過的憑證。綁在當時那幾張 PNG 的 sha256 上——重 render 後這份自動失效，不是靠人記得重看。',
    _what_human_checks: [
      'bar 寬度比例看起來對不對（機械只驗數值，驗不了視覺平衡）',
      'kicker 文案像不像韭菜之聲會講的話',
      '四張卡滑過去敘事連不連貫',
      '品牌感：#F4EEE1/#F0501C、數字是主角',
    ],
    episode: epArg.toUpperCase(),
    reviewed_at: new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei', dateStyle: 'short', timeStyle: 'medium' }).format(new Date()),
    reviewed_by: signBy,
    note: arg('--note') ?? null,
    pngs,
  }
  fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
  console.log(`SIGNED: ${epArg.toUpperCase()} ${pngs.length} 張卡圖，簽核人 ${signBy}`)
  process.exit(0)
}

console.log(`=== 視覺簽核（${epArg.toUpperCase()}）===\n`)
if (!fs.existsSync(receiptPath)) {
  console.error(`❌ 沒有 visual-signoff.json — ${pngs.length} 張卡圖沒有人眼看過的紀錄`)
  console.error('   機械 gate 驗不了視覺平衡、文案聲音、跨卡敘事、品牌感。')
  console.error(`   看完後簽：node tools/check-visual-signoff.mjs ${epArg} --sign <你的名字>`)
  process.exit(1)
}
const r = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
let fail = 0
if (!r.reviewed_by) { console.error('❌ reviewed_by 是空的 — 沒有人負責就不是簽核'); fail += 1 }

const now = new Map(pngs.map((p) => [p.rel, p.sha256]))
const signed = new Map((r.pngs ?? []).map((p) => [p.rel, p.sha256]))
const changed = [...now].filter(([rel, s]) => signed.has(rel) && signed.get(rel) !== s)
const added = [...now.keys()].filter((rel) => !signed.has(rel))
const removed = [...signed.keys()].filter((rel) => !now.has(rel))

if (changed.length) {
  console.error(`❌ ${changed.length} 張卡圖在簽核後重 render 過：`)
  for (const [rel] of changed) console.error(`   ${rel}`)
  console.error('   舊簽核不適用於新圖 — 重看後重簽')
  fail += 1
}
if (added.length) {
  console.error(`❌ ${added.length} 張卡圖沒被簽核涵蓋：${added.join('、')}`)
  fail += 1
}
if (removed.length) console.warn(`⚠ 簽核裡有 ${removed.length} 張圖已不存在：${removed.join('、')}`)

if (fail) { console.error(`\nFAIL: 視覺簽核不完整`); process.exit(1) }
console.log(`✅ ${pngs.length} 張卡圖全部經 ${r.reviewed_by} 於 ${r.reviewed_at} 看過且未再變動`)
console.log('\nPASS: 視覺簽核有效')
