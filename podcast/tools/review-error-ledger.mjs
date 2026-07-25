#!/usr/bin/env node
// review-error-ledger.mjs — 開獎錯誤審查與進化機制 · REPORT ONLY
// 設計 spec：三方 workflow wf_a8444a51-467（2026-07-12）。
//
// 鐵律：本腳本恆 process.exit(0)（永不 BLOCK）、對任何策略檔/registry/ledger 零寫入權，
//       唯一會寫的檔是 discuss-queue.md（只 append 討論卡，重跑 idempotent）。
//       它不改策略、不降級族群——只在「同一 (主錯誤型 × 族群) 跨滿 N 個不同開獎週」時提醒該討論。
//
// 用法：
//   node tools/review-error-ledger.mjs                      # 計數 + 印 tally + 達門檻 append 🔔 卡
//   node tools/review-error-ledger.mjs --reconcile --scorecard <本集§2A verdict檔>  # 對帳漏記(選)
//
// 計數規則（見 error-review-config.json）：
//   單位 = (primary_type × group)；一次 = 該組合在「一個不同 reveal_ep」出現且過閘。
//   過閘 = counts_toward_trigger:true（P/C 層）· status∉{void,discussed} · benchmark_adj:true
//          · verdict∈counting_verdicts(失準/翻轉)。門檻 = trigger_weeks 個相異 reveal_ep。
//   一週一(型×族群)只算 1；一個 call 只有一個 primary_type 進計數（secondary 只記不計）。

import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, '..')                                   // docs/self-media/podcast
const LEDGER = join(ROOT, 'review', 'error-ledger.jsonl')
const QUEUE = join(ROOT, 'review', 'discuss-queue.md')
const CONFIG = join(HERE, 'error-review-config.json')

const warns = []
const W = (m) => warns.push(m)

// ---- config ----
let cfg
try { cfg = JSON.parse(readFileSync(CONFIG, 'utf8')) }
catch (e) { console.log(`⚠ 讀不到 config（${e.message}）— 用內建預設 trigger_weeks=4`); cfg = {} }
const TRIGGER = cfg.trigger_weeks ?? 4
const COUNT_VERDICTS = cfg.counting_verdicts ?? ['失準', '翻轉']
const PROCESS_FIX_MIN = cfg.process_fix_min ?? 2
const configRaw = existsSync(CONFIG) ? readFileSync(CONFIG, 'utf8') : ''
const configSha = configRaw ? createHash('sha256').update(configRaw).digest('hex').slice(0, 12) : 'nofile'

// ---- ledger ----
if (!existsSync(LEDGER)) { console.log(`（無 ledger 檔 ${LEDGER}，尚未起帳）`); process.exit(0) }
const rows = []
readFileSync(LEDGER, 'utf8').split('\n').forEach((ln, i) => {
  const s = ln.trim(); if (!s) return
  try { rows.push({ __line: i + 1, ...JSON.parse(s) }) }
  catch { W(`L${i + 1} JSON 解析失敗，略過`) }
})

// ---- 驗證（report-only，不 throw；不合格者不計數）----
function layerOf(t) { return String(t || '').charAt(0) }        // P/C/M
function admissible(r) {
  if (r.status === 'void' || r.status === 'discussed') return false
  if (!r.primary_type || !r.group || !r.reveal_ep) { W(`L${r.__line} 缺 primary_type/group/reveal_ep`); return false }
  if (!r.objective_evidence) { W(`L${r.__line} objective_evidence 空 → 不計`); return false }
  if (r.counts_toward_trigger !== true) return false            // M 層走 process-fix lane
  if (!COUNT_VERDICTS.includes(r.verdict)) return false          // 只有 失準/翻轉 進計數
  if (r.benchmark_adj !== true) { W(`L${r.__line} benchmark_adj≠true（excess 未回填）→ 暫不計入觸發`); return false }
  if (!cfg.counting_layers || !cfg.counting_layers.includes(layerOf(r.primary_type))) return false
  return true
}

// ---- 計數：(primary_type × group) → 相異 reveal_ep 集合 ----
const buckets = new Map()   // key "P4×記憶體" → { weeks:Set, rows:[], streak:bool }
for (const r of rows) {
  if (!admissible(r)) continue
  const key = `${r.primary_type}×${r.group}`
  if (!buckets.has(key)) buckets.set(key, { weeks: new Set(), rows: [], type: r.primary_type, group: r.group })
  const b = buckets.get(key)
  b.weeks.add(r.reveal_ep)
  b.rows.push(r)
}

// ---- 觸發（達門檻 → append 🔔，idempotent）----
const triggered = [...buckets.values()].filter(b => b.weeks.size >= TRIGGER)
let appended = 0
if (triggered.length) {
  const existing = existsSync(QUEUE) ? readFileSync(QUEUE, 'utf8') : ''
  let add = ''
  for (const b of triggered) {
    const weeks = [...b.weeks].sort()
    const sig = `<!-- trigger:${b.type}×${b.group}:weeks=${weeks.join(',')} -->`
    if (existing.includes(sig)) continue                        // 這批週已開過卡 → 不重複 append
    const streak = b.rows.every(r => r.is_streak_continuation === true)
    add += `\n## 🔔 該討論了 · (${b.type} × ${b.group}) 達 ${b.weeks.size} 週\n${sig}\n`
      + `達 ${b.weeks.size} 個相異開獎週：${weeks.join(', ')}。是否單一連續 streak：${streak ? '是（比較像同一個 call held too long，非 N 次獨立方法錯）' : '否（視為多次獨立觸發）'}。\n`
      + `⚠ 本機制不自動改策略、不自動降級族群。以下為證據，**由三方＋奎叔決定**。\n\n**證據（每筆對應 ledger 行）**：\n`
    for (const r of b.rows) add += `  · ${r.reveal_ep}（${r.reveal_date}）${r.group}｜${r.verdict}｜excess ${r.excess_pp ?? 'n/a'}pp｜${r.objective_evidence}\n`
    add += `\n**脈絡**：整體方向準確率仍需對照隨機期望；此指紋 N=${b.weeks.size}，屬「值得一問」非「已證實」。\n`
      + `**可討論選項（不預設答案）**：(i) 這個 (方法×族群) 的判讀門檻要不要改？ (ii) 該族群 call 降為只觀察？ (iii) 判定為雜訊、維持現狀。\n`
      + `決定寫進 \`docs/decisions/\` 後，回填相關 ledger 行 status=discussed。\nconfig_version=${cfg.config_version || '?'} sha256=${configSha}（與現行 config 不符＝有人動過門檻，先查 git diff）\n\n---\n`
    appended++
  }
  if (add) writeFileSync(QUEUE, existing + add)
}

// ---- M 層 process-fix 提醒（同 M 型 ≥ process_fix_min 次，不進策略觸發）----
const mCount = new Map()
for (const r of rows) {
  if (r.status === 'void') continue
  if (layerOf(r.primary_type) !== 'M') continue
  mCount.set(r.primary_type, (mCount.get(r.primary_type) || 0) + 1)
}

// ---- 報告 ----
console.log('════ 開獎錯誤審查 · REPORT（不 BLOCK、不改策略）════')
console.log(`config v${cfg.config_version || '?'} sha=${configSha} · 門檻=${TRIGGER} 相異開獎週 · 單位=(主型×族群)`)
if (warns.length) { console.log('\n— 提醒（不計數者）—'); warns.forEach(w => console.log('  · ' + w)) }

console.log('\n— (主型×族群) 累計相異週（計數用；<門檻不觸發）—')
const sorted = [...buckets.entries()].sort((a, b) => b[1].weeks.size - a[1].weeks.size)
if (!sorted.length) console.log('  （目前無合格計數列——多為 benchmark_adj 待回填）')
for (const [k, b] of sorted) {
  const flag = b.weeks.size >= TRIGGER ? '  🔔達門檻' : ''
  console.log(`  ${k}: ${b.weeks.size} 週 [${[...b.weeks].sort().join(',')}]${flag}`)
}

// 純型別跨族群（觀察 view，不觸發）
const byType = new Map()
for (const b of buckets.values()) {
  if (!byType.has(b.type)) byType.set(b.type, new Set())
  byType.get(b.type).add(b.group)
}
console.log('\n— 純型別跨族群分佈（觀察脈絡，不自動觸發）—')
for (const [t, gs] of [...byType.entries()].sort((a, b) => b[1].size - a[1].size))
  console.log(`  ${t}: 出現在 ${gs.size} 個族群 [${[...gs].join(',')}]`)

if (mCount.size) {
  console.log('\n— M 層（量測/流程，走 process-fix lane，不討論選股）—')
  for (const [t, n] of mCount) console.log(`  ${t}: ${n} 次${n >= PROCESS_FIX_MIN ? `  🔧該補 check gate（≥${PROCESS_FIX_MIN}）` : ''}`)
}

console.log(`\n觸發卡本次新增：${appended} 張 → ${appended ? QUEUE : '（無達門檻，正常）'}`)
console.log('════ 完 ════')
process.exit(0)
