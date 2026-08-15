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

import {
  AUDIENCE_GATE_SINCE_EPISODE,
  readBriefFile,
  validateAudienceBrief,
} from './lib/audience-tone-contract.mjs'

const podcastDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const epArg = process.argv[2]
if (!epArg || !/^ep\d+$/i.test(epArg)) { console.error('用法：node tools/check-card-process.mjs ep42 [--scope <系列> --init]'); process.exit(2) }
const epDir = path.join(podcastDir, epArg)
if (!fs.existsSync(epDir)) { console.error(`找不到 ${epArg}/`); process.exit(2) }
const inside = (root, target) => {
  const rel = path.relative(root, target)
  return rel === '' || (!rel.startsWith(`..${path.sep}`) && rel !== '..' && !path.isAbsolute(rel))
}
const realPodcastDir = fs.realpathSync(podcastDir)
const realEpDir = fs.realpathSync(epDir)
if (!inside(realPodcastDir, realEpDir) || !fs.statSync(realEpDir).isDirectory()) {
  console.error(`REFUSE: ${epArg} 經 symlink 解析到 podcast/ 外或不是目錄`)
  process.exit(2)
}
const episode = Number(String(epArg).replace(/\D/g, '')) || 0
const audienceGateApplies = episode >= AUDIENCE_GATE_SINCE_EPISODE
const arg = (n) => { const i = process.argv.indexOf(n); return i !== -1 ? process.argv[i + 1] : null }
const scope = arg('--scope')
const receiptPath = path.join(epDir, 'card-process-receipt.json')
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')

// HTML 所在資料夾＝一個 scope；遞迴掃描，避免 social/ig/topic 這種深層卡繞過收據。
// 單張根目錄卡（每週對帳單）也必須進 gate。
const scopes = {}
const htmls = []
const walkHtml = (dir) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walkHtml(full)
    else if (entry.isFile() && entry.name.endsWith('.html')) {
      htmls.push(path.relative(epDir, full).split(path.sep).join('/'))
    }
  }
}
walkHtml(epDir)
for (const rel of htmls.sort()) {
  const dirname = path.posix.dirname(rel)
  const scopeName = dirname === '.' ? '根目錄卡' : dirname
  ;(scopes[scopeName] ??= []).push(rel)
}
if (!Object.keys(scopes).length) { console.log(`${epArg} 沒有卡 HTML — 製程收據不適用`); process.exit(0) }

const ITEMS = {
  'CARD-COPY-04': '工整對仗／自我指涉句：逐張讀過，發現什麼（沒有就寫 none）',
  'CARD-COPY-05': '禁解釋製作過程：有沒有「那兩檔在另一份卡」這類話（沒有就寫 none）',
  'CARD-ILLO-02': '插畫重生紀律：AI 生圖跑了幾輪、留哪張；全 deterministic SVG 就寫 n/a',
  'CARD-PROC-01': '派工／動手前 audit 了哪些既有成品（列真實路徑，至少一條）',
  'CARD-PROC-02': '這組卡的設計與文案定案，誰參與（至少兩個名字）',
}
if (audienceGateApplies) {
  ITEMS['CARD-COVER-02'] = '封面停留命題：用四行「主標：」「具體錨點：」「觀眾問題：」「淘汰平淡候選：」記錄 current 封面與退稿證據'
  ITEMS['CARD-AUD-01'] = '受眾契約：entry state、主角、衝突、股票／財務 payoff、next checkpoint 如何落到這組 current 卡（逐張寫 finding）'
}

const COVER_FINDING_FIELDS = ['主標', '具體錨點', '觀眾問題', '淘汰平淡候選']

function missingCoverFindingFields(value) {
  const text = String(value ?? '')
  return COVER_FINDING_FIELDS.filter((field) => {
    const match = text.match(new RegExp(`(?:^|\\n)${field}：\\s*(\\S.*)$`, 'm'))
    return !match || !match[1].trim()
  })
}

const requiredAudienceAudits = audienceGateApplies
  ? ['audience-and-tone.md', 'voice-profile-奎叔.md', 'card-format-system.md', `${epArg}/audience-brief.json`]
  : []

function currentAudienceSnapshot() {
  if (!audienceGateApplies) return null
  let brief
  try {
    brief = readBriefFile(epDir)
  } catch (error) {
    throw new Error(error.message)
  }
  const validated = validateAudienceBrief(brief, { expectedEpisode: episode, podcastDir })
  if (!validated.ok) throw new Error(`audience brief 未過：${validated.errors.join('；')}`)
  return {
    brief_sha256: sha(path.join(epDir, 'audience-brief.json')),
    audience_version: brief.audience_version,
    primary_entry_state: brief.primary_entry_state,
    named_subject: brief.named_subject,
    current_conflict: brief.current_conflict,
    stock_or_financial_payoff: brief.stock_or_financial_payoff,
    next_public_checkpoint: brief.next_public_checkpoint,
    canonical_refs: brief.canonical_refs,
  }
}

if (process.argv.includes('--init')) {
  if (!scope || !scopes[scope]) { console.error(`--init 需要 --scope，可選：${Object.keys(scopes).join('、')}`); process.exit(2) }
  let audience = null
  try {
    audience = currentAudienceSnapshot()
  } catch (error) {
    console.error(`REFUSE: ${error.message}`)
    process.exit(1)
  }
  const prior = fs.existsSync(receiptPath) ? JSON.parse(fs.readFileSync(receiptPath, 'utf8')) : { episode: epArg.toUpperCase(), reviews: [] }
  prior.reviews = (prior.reviews ?? []).filter((r) => r.scope !== scope)
  prior._purpose = '§Z 矩陣「只能靠人」那幾條的收據。綁卡 HTML 的 sha256，HTML 一改就失效。'
  prior.reviews.push({
    scope,
    reviewed_at: new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei', dateStyle: 'short', timeStyle: 'medium' }).format(new Date()),
    reviewers: [],
    audited: [],
    items: Object.fromEntries(Object.keys(ITEMS).map((k) => [k, ''])),
    cards: scopes[scope].map((rel) => ({ rel, sha256: sha(path.join(epDir, rel)) })),
    ...(audience ? { audience } : {}),
  })
  prior.reviews.sort((a, b) => a.scope.localeCompare(b.scope))
  fs.writeFileSync(receiptPath, `${JSON.stringify(prior, null, 2)}\n`)
  console.log(`INIT: ${scope} 空白收據已寫入 ${path.relative(podcastDir, receiptPath)}`)
  for (const [k, q] of Object.entries(ITEMS)) console.log(`  ${k}  ${q}`)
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
  const empty = Object.keys(ITEMS).filter((k) => !String(rev.items?.[k] ?? '').trim())
  const audited = (rev.audited ?? []).filter((p) => fs.existsSync(path.join(podcastDir, p)) || fs.existsSync(p))
  const auditedRel = new Set(audited.map((p) => {
    const abs = path.isAbsolute(p) ? path.resolve(p) : path.resolve(podcastDir, p)
    return path.relative(podcastDir, abs).split(path.sep).join('/')
  }))
  const reviewers = [...new Set((rev.reviewers ?? []).map((x) => String(x).trim()).filter(Boolean))]

  const bad = []
  if (drift.length) bad.push(`${drift.length} 張卡在收據之後改過：${drift.join('、')}`)
  if (empty.length) bad.push(`${empty.length} 項沒填：${empty.join('、')}`)
  if (!audited.length) bad.push('audited 沒有任何存在的路徑（只寫「有查」不算，要列真的查過的檔）')
  if (audienceGateApplies) {
    const missingCoverFields = missingCoverFindingFields(rev.items?.['CARD-COVER-02'])
    if (missingCoverFields.length) {
      bad.push(`CARD-COVER-02 缺四行證據：${missingCoverFields.join('、')}`)
    }
    const missingAudits = requiredAudienceAudits.filter((rel) => !auditedRel.has(rel))
    if (missingAudits.length) bad.push(`CARD-AUD-01 缺必讀原檔：${missingAudits.join('、')}`)
    try {
      const current = currentAudienceSnapshot()
      if (JSON.stringify(rev.audience) !== JSON.stringify(current)) {
        bad.push('CARD-AUD-01 audience snapshot 與 current brief／canonical 指紋不一致')
      }
    } catch (error) {
      bad.push(`CARD-AUD-01 ${error.message}`)
    }
  }
  if (reviewers.length < 2) bad.push(`reviewers 只有 ${reviewers.length} 個，設計／文案定案不得 solo（鐵律 7）`)

  if (bad.length) { console.error(`❌ ${name}`); for (const b of bad) console.error(`   ${b}`); fail += 1 }
  else console.log(`✅ ${name}：${cards.length} 份 HTML · ${reviewers.join('／')} · audited ${audited.length} 筆 · ${rev.reviewed_at}`)
}

if (fail) { console.error('\nFAIL: 製程收據不完整'); process.exit(1) }
console.log('\nPASS: 製程收據有效')
