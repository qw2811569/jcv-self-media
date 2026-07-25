#!/usr/bin/env node
// ep-deliverables.check-all.mjs — 週五集出卡總 gate（串所有子 gate）
//
// Codex R22 稽核抓到的洞：`check-ep-deliverables.mjs` 只驗「交付物存不存在」就 PASS，
// 沒串 verify-published-calls／契約 exact equality／禁詞 lint／卡面數字同步。
// 結果是「有一堆檢查但沒人強制跑」——當時 hash gate 其實是 BLOCK，主 gate 卻放行。
//
// 用法：node tools/ep-deliverables.check-all.mjs ep40 [--slot fri]
// 任一子 gate FAIL → 整體 FAIL，明列是哪一關。
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const epArg = process.argv[2]
const slot = process.argv.includes('--slot') ? process.argv[process.argv.indexOf('--slot') + 1] : 'fri'
if (!epArg) {
  console.error('用法：node tools/ep-deliverables.check-all.mjs ep40 [--slot fri]')
  process.exit(2)
}
const podcastDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const run = (script, args) => {
  try {
    const out = execFileSync('node', [path.join(podcastDir, 'tools', script), ...args], {
      cwd: podcastDir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    return { ok: true, out: out.trim().split('\n')[0] }
  } catch (e) {
    const msg = `${e.stdout ?? ''}${e.stderr ?? ''}`.trim().split('\n').slice(0, 3).join('\n      ')
    return { ok: false, out: msg || String(e.message).slice(0, 200) }
  }
}

const checks = [
  ['定義鎖定', 'check-definition-lock.mjs', [epArg]],
  ['交付物結構', 'check-ep-deliverables.mjs', [epArg, '--slot', slot]],
  ['計分母體（含反向集合驗）', 'check-scoring-population.mjs', [`${epArg}/scoring-population.json`]],
  ['issuance snapshot 指紋', 'verify-published-calls.mjs', [epArg]],
  ['契約覆蓋 exact equality', 'check-forecast-contracts.mjs', [epArg]],
  ['口播稿 lint', 'lint-deliverable.mjs', [`${epArg}/draft.md`]],
  ['上架文案 lint', 'lint-deliverable.mjs', [`${epArg}/title-and-description.md`]],
]

const results = []
for (const [label, script, args] of checks) {
  if (!fs.existsSync(path.join(podcastDir, 'tools', script))) {
    results.push([label, false, `工具不存在：${script}`])
    continue
  }
  const r = run(script, args)
  results.push([label, r.ok, r.out])
}

// 發佈狀態（不是 FAIL 條件，但要明報）
const snapPath = path.join(podcastDir, epArg, 'published-calls.json')
let publishNote = ''
if (fs.existsSync(snapPath)) {
  const snap = JSON.parse(fs.readFileSync(snapPath, 'utf8'))
  publishNote = snap.published_at
    ? `已蓋章 ${snap.published_at}（版本 ${snap.published_versions?.length ?? 1}）`
    : '⚠ 尚未蓋章：卡若已發佈，跑 tools/mark-published.mjs 啟動 append-only 保護'
}

console.log(`\n=== ${epArg.toUpperCase()} 出卡總 gate（slot=${slot}）===\n`)
for (const [label, ok, out] of results) {
  console.log(`${ok ? '✅' : '❌'} ${label}`)
  console.log(`     ${out}`)
}
if (publishNote) console.log(`\n📌 發佈狀態：${publishNote}`)

const failed = results.filter((r) => !r[1])
if (failed.length) {
  console.error(`\nFAIL: ${failed.length}/${results.length} 關未過 — ${failed.map((f) => f[0]).join('、')}`)
  process.exit(1)
}
console.log(`\nPASS: ${results.length}/${results.length} 關全過`)
