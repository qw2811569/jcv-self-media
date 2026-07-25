#!/usr/bin/env node
// verify-published-calls.mjs — 驗 issuance snapshot 沒被事後動過
//
// Qwen R16 反駁成立：「SHA-256 存而不驗＝沒存」。freeze 存指紋，這支負責驗。
// 用法：node tools/verify-published-calls.mjs ep40
//
// BLOCK 條件：
//   (a) 卡 HTML 的 SHA-256 與 snapshot 記錄不符 → 卡被改過但沒重凍（或 snapshot 被改）
//   (b) PNG 指紋不符／檔案消失
//   (c) snapshot 已標 published_at，但檔案指紋已變 → 公開後被竄改（最嚴重）
//   (d) calls[] 的代號在卡 HTML 的 forecast role 區塊裡找不到 → snapshot 灌水
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

const epArg = process.argv[2]
if (!epArg) {
  console.error('用法：node tools/verify-published-calls.mjs ep40')
  process.exit(2)
}
const podcastDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const snapPath = path.join(podcastDir, epArg, 'published-calls.json')
if (!fs.existsSync(snapPath)) {
  console.error(`找不到 ${epArg}/published-calls.json — 先跑 tools/freeze-published-calls.mjs ${epArg}`)
  process.exit(2)
}
const snap = JSON.parse(fs.readFileSync(snapPath, 'utf8'))
const errors = []
const sha = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex')

const cardPath = path.join(podcastDir, snap.card_source ?? '')
if (!snap.card_source || !fs.existsSync(cardPath)) {
  errors.push(`card_source 不存在：${snap.card_source}`)
} else {
  const actual = sha(cardPath)
  if (actual !== snap.card_html_sha256) {
    errors.push(
      `卡 HTML 指紋不符：\n      snapshot=${snap.card_html_sha256}\n      實際    =${actual}\n      → 卡改過但沒重凍${snap.published_at ? '（且已標 published_at＝公開後遭竄改，最嚴重）' : '，請重跑 freeze'}`
    )
  }
  const html = fs.readFileSync(cardPath, 'utf8')
  const markers =
    snap.forecast_role_policy === 'legacy-card03-card04'
      ? ['data-role="matrix"', 'data-role="ranking"', 'data-role="quadrants"']
      : ['data-role="quadrants"', 'data-role="ranking"']
  let roleText = ''
  for (const m of markers) {
    const i = html.indexOf(m)
    if (i === -1) continue
    const start = html.lastIndexOf('<section', i)
    const end = html.indexOf('</section>', i)
    roleText += html.slice(start === -1 ? i : start, end === -1 ? html.length : end)
  }
  for (const c of snap.calls ?? []) {
    if (!roleText.includes(c.code) || !roleText.includes(c.name)) {
      errors.push(`calls[] 的「${c.name} ${c.code}」在卡 forecast role 找不到 — snapshot 灌水`)
    }
  }
}

const cardDir = path.dirname(cardPath)
for (const a of snap.assets ?? []) {
  const p = path.join(cardDir, a.file)
  if (!fs.existsSync(p)) {
    errors.push(`PNG 消失：${a.file}`)
    continue
  }
  const actual = sha(p)
  if (actual !== a.sha256) {
    errors.push(`PNG 指紋不符：${a.file}（卡重畫過就要重跑 freeze；已公開則屬竄改）`)
  }
}

if (errors.length) {
  console.error(`BLOCK: ${errors.length} 項 snapshot 完整性問題`)
  for (const e of errors) console.error(`  - ${e}`)
  process.exit(1)
}
console.log(
  `PASS: ${snap.episode} snapshot 完整（計分 ${snap.calls?.length ?? 0} 檔／回顧 ${snap.disclosure?.length ?? 0} 筆／PNG ${snap.assets?.length ?? 0} 張指紋相符）`
)
console.log(`  policy=${snap.forecast_role_policy}｜published_at=${snap.published_at ?? '尚未公開'}`)
