#!/usr/bin/env node
// check-card-process.mjs — §Z 矩陣裡「只能靠人」那幾條的收據制 gate（2026-08-04）
//
// 為什麼是收據不是 checklist：
//   這個 repo 已經有 §F 圖卡自檢 checklist，照樣漏。Qwen 2026-08-02 的診斷是
//   「checklist 在產出**之後**跑，作者已經做完所有決策，打勾只是回憶確認」。
//   2026-08-02 一輪內違反 9 條白紙黑字的規範，8 條靠用戶的眼睛抓到，
//   同一輪裡**有 gate 的規則一條都沒被違反**。
//
// 所以這支不問「你有沒有做」，問「做了什麼」——每一項要填**具體內容**，
// 而且收據綁卡 HTML 的 sha256，HTML 一改就失效，跟 check-visual-signoff 同型。
//
// 反橡皮圖章：
//   - audited 必須列出**真的存在的路徑**，且至少一條；只寫「有查」不算
//   - reviewers 至少兩個不同名字（鐵律 7：設計／文案定案不得 solo）
//   - 每一項的 finding 要嘛寫發現、要嘛明寫 none，空字串一律 FAIL
//
// 用法：
//   node tools/check-card-process.mjs ep42                      # 驗
//   node tools/check-card-process.mjs ep42 --scope 循環融資 --init  # 產空白收據範本
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

const podcastDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const epArg = process.argv[2]
if (!epArg) { console.error('用法：node tools/check-card-process.mjs ep42 [--scope <系列> --init]'); process.exit(2) }
const epDir = path.join(podcastDir, epArg)
if (!fs.existsSync(epDir)) { console.error(`找不到 ${epArg}/`); process.exit(2) }
const arg = (n) => { const i = process.argv.indexOf(n); return i !== -1 ? process.argv[i + 1] : null }
const scope = arg('--scope')
const receiptPath = path.join(epDir, 'card-process-receipt.json')
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')

// 每個系列子夾裡的卡 HTML＝一個 scope
const scopes = {}
for (const e of fs.readdirSync(epDir, { withFileTypes: true })) {
  if (!e.isDirectory()) continue
  const htmls = fs.readdirSync(path.join(epDir, e.name)).filter((f) => f.endsWith('.html'))
  if (htmls.length) scopes[e.name] = htmls.map((f) => `${e.name}/${f}`).sort()
}
if (!Object.keys(scopes).length) { console.log(`${epArg} 沒有卡 HTML — 製程收據不適用`); process.exit(0) }

const ITEMS = {
  'CARD-COPY-04': '工整對仗／自我指涉句：逐張讀過，發現什麼（沒有就寫 none）',
  'CARD-COPY-05': '禁解釋製作過程：有沒有「那兩檔在另一份卡」這類話（沒有就寫 none）',
  'CARD-ILLO-02': '插畫重生紀律：AI 生圖跑了幾輪、留哪張；全 deterministic SVG 就寫 n/a',
  'CARD-PROC-01': '派工／動手前 audit 了哪些既有成品（列真實路徑，至少一條）',
  'CARD-PROC-02': '這組卡的設計與文案定案，誰參與（至少兩個名字）',
}
const SCOPE_ITEMS = {
  '每週台股大小事': {
    'CARD-COPY-06': '逐卡逐格核對：用四個 event_id 各填 { verdict:"adds-judgment", finding:"具體結論" }，不得用一行總宣告代替',
  },
}
const itemsForScope = (name) => ({ ...ITEMS, ...(SCOPE_ITEMS[name] ?? {}) })
const itemTemplate = (key) => key === 'CARD-COPY-06' ? {} : ''

function weeklyCopyReviewErrors(review, cards) {
  const ids = [...new Set(cards.flatMap((rel) => {
    const html = fs.readFileSync(path.join(epDir, rel), 'utf8')
    return [...html.matchAll(/data-event-id="([^"]+)"/gu)].map((match) => match[1])
  }))]
  const value = review.items?.['CARD-COPY-06']
  const errors = []
  if (ids.length !== 4) errors.push(`CARD-COPY-06 從 HTML 讀到 ${ids.length} 個 event_id，必須是 4 個`)
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    errors.push('CARD-COPY-06 必須是以 event_id 為 key 的結構化 object，不能是一行總宣告')
    return errors
  }
  const keys = Object.keys(value).sort()
  const expected = [...ids].sort()
  if (keys.length !== expected.length || keys.some((key, index) => key !== expected[index])) {
    errors.push(`CARD-COPY-06 event_id 必須 exact equality：${expected.join('、')}`)
    return errors
  }
  for (const id of ids) {
    const row = value[id]
    if (!row || typeof row !== 'object' || Array.isArray(row)) {
      errors.push(`CARD-COPY-06 ${id} 缺結構化結論`)
      continue
    }
    if (row.verdict !== 'adds-judgment') errors.push(`CARD-COPY-06 ${id} verdict 必須是 adds-judgment`)
    if (!String(row.finding ?? '').trim()) errors.push(`CARD-COPY-06 ${id} finding 不得空白`)
  }
  return errors
}

if (process.argv.includes('--init')) {
  if (!scope || !scopes[scope]) { console.error(`--init 需要 --scope，可選：${Object.keys(scopes).join('、')}`); process.exit(2) }
  const prior = fs.existsSync(receiptPath) ? JSON.parse(fs.readFileSync(receiptPath, 'utf8')) : { episode: epArg.toUpperCase(), reviews: [] }
  prior.reviews = (prior.reviews ?? []).filter((r) => r.scope !== scope)
  prior._purpose = '§Z 矩陣「只能靠人」那幾條的收據。綁卡 HTML 的 sha256，HTML 一改就失效。'
  prior.reviews.push({
    scope,
    reviewed_at: new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei', dateStyle: 'short', timeStyle: 'medium' }).format(new Date()),
    reviewers: [],
    audited: [],
    items: Object.fromEntries(Object.keys(itemsForScope(scope)).map((k) => [k, itemTemplate(k)])),
    cards: scopes[scope].map((rel) => ({ rel, sha256: sha(path.join(epDir, rel)) })),
  })
  prior.reviews.sort((a, b) => a.scope.localeCompare(b.scope))
  fs.writeFileSync(receiptPath, `${JSON.stringify(prior, null, 2)}\n`)
  console.log(`INIT: ${scope} 空白收據已寫入 ${path.relative(podcastDir, receiptPath)}`)
  for (const [k, q] of Object.entries(itemsForScope(scope))) console.log(`  ${k}  ${q}`)
  process.exit(0)
}

console.log(`=== 卡面製程收據（${epArg.toUpperCase()}）===\n`)
if (!fs.existsSync(receiptPath)) {
  console.error(`❌ 沒有 card-process-receipt.json — ${Object.keys(scopes).length} 個系列都沒有製程紀錄`)
  console.error(`   產範本：node tools/check-card-process.mjs ${epArg} --scope <系列> --init`)
  process.exit(1)
}
const r = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
const byScope = new Map((r.reviews ?? []).map((x) => [x.scope, x]))
let fail = 0

for (const [name, cards] of Object.entries(scopes)) {
  const rev = byScope.get(name)
  if (!rev) { console.error(`❌ ${name}：沒有製程收據`); fail += 1; continue }

  const drift = cards.filter((rel) => {
    const rec = (rev.cards ?? []).find((c) => c.rel === rel)
    return !rec || rec.sha256 !== sha(path.join(epDir, rel))
  })
  const empty = Object.keys(itemsForScope(name)).filter((k) => (
    k !== 'CARD-COPY-06' && !String(rev.items?.[k] ?? '').trim()
  ))
  const audited = (rev.audited ?? []).filter((p) => fs.existsSync(path.join(podcastDir, p)) || fs.existsSync(p))
  const reviewers = [...new Set((rev.reviewers ?? []).map((x) => String(x).trim()).filter(Boolean))]

  const bad = []
  if (drift.length) bad.push(`${drift.length} 張卡在收據之後改過：${drift.join('、')}`)
  if (empty.length) bad.push(`${empty.length} 項沒填：${empty.join('、')}`)
  if (name === '每週台股大小事') bad.push(...weeklyCopyReviewErrors(rev, cards))
  if (!audited.length) bad.push('audited 沒有任何存在的路徑（只寫「有查」不算，要列真的查過的檔）')
  if (reviewers.length < 2) bad.push(`reviewers 只有 ${reviewers.length} 個，設計／文案定案不得 solo（鐵律 7）`)

  if (bad.length) { console.error(`❌ ${name}`); for (const b of bad) console.error(`   ${b}`); fail += 1 }
  else console.log(`✅ ${name}：${cards.length} 份 HTML · ${reviewers.join('／')} · audited ${audited.length} 筆 · ${rev.reviewed_at}`)
}

if (fail) { console.error('\nFAIL: 製程收據不完整'); process.exit(1) }
console.log('\nPASS: 製程收據有效')
