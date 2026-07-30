#!/usr/bin/env node
// open-loops.mjs — 「這一集欠什麼」的機械盤點（2026-07-30 立）
//
// 為什麼要這支：企劃時要回答「上幾集留了什麼尾巴、哪些 call 該開獎、我講過哪些話不能再講」。
// 這些資訊**本來就有記**，但散在四個地方而且全是散文：
//   1. ep-planning-checklist.md §3 Ledger — 每集一列，鉤子寫成 ⚠ 前綴的句子
//   2. ep*/frozen-calls.json 與 ep*/published-calls.json — 發過的 call、觀察窗、reveal_episode
//   3. review/error-ledger.jsonl — 開獎後的錯誤記帳
//   4. voice-profile-奎叔.md §8 — 已用過的比喻
// 在此之前唯一會讀 Ledger 的是 run-slot.mjs，而它只取尾列來推集號，**完全不看 ⚠ 鉤子**。
// 所以「防重講／別漏開獎」實質上靠人記得，每企劃一集付一次（CLAUDE.md 鐵律 15）。
//
// 誠實邊界（重要，別把本工具的 PASS 當成「沒欠」）：
//   error-ledger 是**錯誤**帳本，只記失準／翻轉之類的案子。所以「某個 call 不在裡面」
//   不等於「已開獎且命中」——它同樣可能代表「從來沒開獎」。本工具對這種情況一律印
//   UNVERIFIED 並說明理由，不印「已結案」。要真的能判定，得另立 reveal receipt
//   （每次開獎寫一筆，含 call_id + verdict + 證據），那是另一件事。
//
// 用法：
//   node tools/open-loops.mjs ep42
//   node tools/open-loops.mjs ep42 --json

import fs from 'node:fs'
import path from 'node:path'
// Ledger 節定位借 run-slot 的 fail-closed 版本（單一權威，見 loadLedger 註解）
import { findLedgerTail } from './run-slot.mjs'

const HERE = path.dirname(new URL(import.meta.url).pathname)
const ROOT = path.resolve(HERE, '..')

const target = (process.argv[2] || '').toLowerCase()
const asJson = process.argv.includes('--json')
// 週三型集不得正式開獎（ep-planning-checklist §-1(d)：只能在下一個週五型集開）。
// 所以對 wed 集，到期項降成提醒、不 BLOCK——否則每個週三集都紅一次，
// 紅久了就沒人看，跟沒有 gate 一樣（誤報與漏報同樣會殺掉一支 gate）。
const slotIdx = process.argv.indexOf('--slot')
const slot = slotIdx !== -1 ? process.argv[slotIdx + 1] : null
if (!/^ep\d+$/.test(target)) {
  console.error('用法：node tools/open-loops.mjs ep<N> [--json]')
  process.exit(2)
}
const targetNo = Number(target.slice(2))

const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8')
const readJson = (p) => JSON.parse(read(p))
const exists = (p) => fs.existsSync(path.join(ROOT, p))

// ── Ledger：每集一列，抓集號、播出日、⚠ 鉤子 ────────────────────────────
// 節定位沿用 run-slot.mjs 的 findLedgerTail（單一權威，不重寫）。
// 為什麼一定要用它：`## 1. 集型` 之前有一行散文寫著「本檔 §3 主題 Ledger——…」，
// 用 includes('主題 Ledger') 會match到那句、然後在下一個 `## ` 就停，一列都讀不到。
// run-slot.test.mjs 已經為同一個坑立過測試（「只取 §3 Ledger 尾列，忽略後續章節的 EP 表格」）。
function loadLedger() {
  const md = read('ep-planning-checklist.md')
  findLedgerTail(md) // 借它的 fail-closed：節不見或沒有資料列時直接 throw
  const lines = md.split(/\r?\n/)
  const start = lines.findIndex((l) => /^##\s+3\.\s+主題 Ledger/.test(l))
  const offset = lines.slice(start + 1).findIndex((l) => /^##\s+/.test(l))
  const end = offset === -1 ? lines.length : start + 1 + offset
  return lines
    .slice(start + 1, end)
    .filter((l) => /^\|\s*EP\d+\s*\|/.test(l))
    .map((l) => {
      const cells = l.split('|').slice(1, -1)
      const ep = Number(cells[0].replace(/\D/g, ''))
      const body = cells.slice(2).join('|')
      const hooks = (body.match(/⚠[^⚠]*/g) || [])
        .map((h) => h.replace(/\s*\|\s*$/, '').trim())
        .filter((h) => h.length > 2)
      return { ep, airRaw: (cells[1] || '').trim(), hooks }
    })
    .sort((a, b) => a.ep - b.ep)
}

// ── call 帳：frozen 與 published 兩種都收 ───────────────────────────────
function loadCalls() {
  const out = []
  for (const dir of fs.readdirSync(ROOT).filter((d) => /^ep\d+$/.test(d))) {
    for (const kind of ['frozen-calls.json', 'published-calls.json']) {
      const rel = path.join(dir, kind)
      if (!exists(rel)) continue
      let d
      try { d = readJson(rel) } catch { continue }
      const calls = Array.isArray(d.calls) ? d.calls : []
      if (!calls.length) continue
      out.push({
        file: rel,
        kind: kind.replace('-calls.json', ''),
        issuedEp: Number(String(d.episode || dir).replace(/\D/g, '')),
        revealEp: d.reveal_episode ? Number(String(d.reveal_episode).replace(/\D/g, '')) : null,
        windowEnd: d.window?.end ?? d.resolved_end ?? null,
        callIds: calls.map((c) => c.call_id).filter(Boolean),
      })
    }
  }
  return out.sort((a, b) => a.issuedEp - b.issuedEp)
}

// ep*/scoring-population.json 是**開獎那一集**寫的計分母體，帶 `call_episode` 指回被開的那集。
// 這是唯一能機械回答「某一集的 call 被開過沒有」的東西——error-ledger 不行（只記錯誤案）。
// 注意粒度：它綁到「集」，不綁到 call_id（items 裡沒有 call_id），
// 所以本工具只能說「EP38 那批在 EP40 開過」，不能說「EP38-2884 這一條開過」。
// 這個粒度差是實情，不是本工具偷懶——要逐條可追，得讓 scoring-population 的 items 帶 call_id。
function loadRevealsByCallEpisode() {
  const map = new Map()
  for (const dir of fs.readdirSync(ROOT).filter((d) => /^ep\d+$/.test(d))) {
    const rel = path.join(dir, 'scoring-population.json')
    if (!exists(rel)) continue
    let d
    try { d = readJson(rel) } catch { continue }
    const callEp = Number(String(d.call_episode || '').replace(/\D/g, ''))
    if (!callEp) continue
    const list = map.get(callEp) ?? []
    list.push({
      revealEp: Number(String(d.episode || dir).replace(/\D/g, '')),
      revealDate: d.reveal_date ?? null,
      items: Array.isArray(d.items) ? d.items.length : null,
      file: rel,
    })
    map.set(callEp, list)
  }
  return map
}

// error-ledger 只記錯誤案，所以這裡只能回答「有沒有被記過」，不能回答「有沒有開獎」。
function loadLedgeredCallIds() {
  if (!exists('review/error-ledger.jsonl')) return new Set()
  return new Set(
    read('review/error-ledger.jsonl')
      .split('\n')
      .filter(Boolean)
      .map((l) => { try { return JSON.parse(l).call_id } catch { return null } })
      .filter(Boolean),
  )
}

function loadMetaphors() {
  const line = read('voice-profile-奎叔.md').split('\n').find((l) => l.includes('已用過禁用表'))
  if (!line) return []
  return line.split(':').slice(1).join(':').split('·')
    .map((item) => {
      const owner = item.match(/\(EP(\d+)[^)]*\)/i)
      return {
        ownerEp: owner ? Number(owner[1]) : null,
        text: item.replace(/\([^)]*\)/g, '').replace(/[。，、\s]+$/, '').trim(),
      }
    })
    .filter((e) => e.text.length >= 2)
}

const ledger = loadLedger()
const calls = loadCalls()
const ledgered = loadLedgeredCallIds()
const revealed = loadRevealsByCallEpisode()
const metaphors = loadMetaphors()

const prev = ledger.filter((r) => r.ep < targetNo).slice(-1)[0] ?? null
const report = { target, prev_episode: prev?.ep ?? null, due_reveals: [], closed: [], unverified: [], prev_hooks: [], recent_metaphors: [] }

// 1 · 硬到期：reveal_episode 指名本集，或未指名但觀察窗已結束——且**尚未**被任何一集開過。
// 已經開過的不再列（誤報會讓人學會忽略這支工具，跟漏報一樣致命）。
for (const c of calls) {
  const priorReveals = (revealed.get(c.issuedEp) ?? []).filter((r) => r.revealEp < targetNo)
  if (priorReveals.length) continue
  const named = c.revealEp === targetNo
  const unassignedAndClosed = c.revealEp === null && c.windowEnd !== null && c.issuedEp < targetNo
  if (named || unassignedAndClosed) {
    report.due_reveals.push({
      ...c,
      why: named ? `reveal_episode 指名 ${target.toUpperCase()}` : `reveal_episode 未指定，觀察窗 ${c.windowEnd} 已結束`,
      ledgered: c.callIds.filter((id) => ledgered.has(id)).length,
    })
  }
}

// 2 · 已開過的，列出來給企劃當背景（開在哪一集、幾條）
const seenClosed = new Set()
for (const c of calls) {
  for (const r of (revealed.get(c.issuedEp) ?? [])) {
    if (r.revealEp >= targetNo) continue
    const key = `${c.issuedEp}->${r.revealEp}`
    if (seenClosed.has(key)) continue
    seenClosed.add(key)
    report.closed.push({ issuedEp: c.issuedEp, revealEp: r.revealEp, revealDate: r.revealDate, items: r.items, evidence: r.file })
  }
}

// 3 · UNVERIFIED：發過、窗也過了，但既沒有 scoring-population 指回它、error-ledger 也沒有。
// 這才是真正「查無開獎紀錄」，跟上面「已開過」要分清楚。
const dueFiles = new Set(report.due_reveals.map((d) => d.file))
for (const c of calls) {
  if (c.issuedEp >= targetNo) continue
  if (dueFiles.has(c.file)) continue // 已在 §1 列為到期，不重複印
  if ((revealed.get(c.issuedEp) ?? []).length) continue
  if (c.callIds.some((id) => ledgered.has(id))) continue
  report.unverified.push({ file: c.file, issuedEp: c.issuedEp, count: c.callIds.length, callIds: c.callIds })
}

if (prev) report.prev_hooks = prev.hooks
report.recent_metaphors = metaphors.filter((m) => m.ownerEp !== null && m.ownerEp >= targetNo - 4)

if (asJson) {
  console.log(JSON.stringify(report, null, 2))
  process.exit(0)
}

const H = (s) => `\n=== ${s} ===`
console.log(`${target.toUpperCase()} 欠什麼（機械盤點·非人工回憶）`)

console.log(H('1. 必須開獎'))
if (!report.due_reveals.length) console.log('  （無）')
for (const d of report.due_reveals) {
  console.log(`  ${d.file}  ${d.kind}·${d.callIds.length} 筆`)
  console.log(`     ${d.why}`)
  console.log(`     call: ${d.callIds.join('、')}`)
  console.log(`     error-ledger 已記 ${d.ledgered} / ${d.callIds.length} 筆`)
}

console.log(H('2. 已開過（背景，不用再開）'))
if (!report.closed.length) console.log('  （無）')
for (const c of report.closed) {
  console.log(`  EP${c.issuedEp} 的 call → 開在 EP${c.revealEp}（${c.revealDate ?? '日期未記'}·${c.items ?? '?'} 條）`)
  console.log(`     證據：${c.evidence}`)
}

console.log(H('3. 查無開獎紀錄（UNVERIFIED，不是「已結案」）'))
if (!report.unverified.length) console.log('  （無）')
for (const u of report.unverified) {
  console.log(`  ${u.file}  ${u.count} 筆  ${u.callIds.join('、')}`)
}
if (report.unverified.length) {
  console.log('  ⚠ 這批既沒有 scoring-population 指回它，error-ledger 也沒有。')
  console.log('    可能是全命中沒人記、也可能從沒開獎——本工具區分不了，一律當待查。')
}

console.log(H(`4. 上一集（EP${report.prev_episode ?? '?'}）留的鉤子`))
if (!report.prev_hooks.length) console.log('  （無）')
for (const h of report.prev_hooks) console.log(`  ${h.length > 150 ? `${h.slice(0, 150)}…` : h}`)

console.log(H('5. 近四集已用過的比喻（不得重用）'))
if (!report.recent_metaphors.length) console.log('  （無）')
for (const m of report.recent_metaphors) console.log(`  EP${m.ownerEp}  ${m.text}`)

const blocking = slot === 'wed' ? 0 : report.due_reveals.length
if (slot === 'wed' && report.due_reveals.length) {
  console.log(`\n提醒：${report.due_reveals.length} 組 call 已到期，但週三型集不得正式開獎`)
  console.log('（ep-planning-checklist §-1(d)：只能在下一個週五型集開。這裡不 BLOCK，但下一個週五集必須清掉。）')
} else {
  console.log(`\n${blocking ? `BLOCKING: ${blocking} 組 call 到期未開獎` : 'OK: 無硬到期項'}`)
}
console.log('（本工具只盤點，不判定對錯；UNVERIFIED 一律當成待查，不當成通過。）')
process.exit(blocking ? 1 : 0)
