#!/usr/bin/env node
// check-forecast-contracts.mjs — 契約覆蓋 gate（Codex R17 C3 · Q3 裁決）
//
// 規則：契約檔的 call_id 集合必須「完全等於」published-calls 的計分母體，不是子集也不是超集。
// 只替部分股寫契約＝其餘檔到開獎才臨場決定判準＝事後改尺。
//
// 用法：node tools/check-forecast-contracts.mjs ep40
//
// BLOCK：
//   (a) 契約缺檔／多檔（exact equality 不成立）
//   (b) 契約檔複製了人口欄位（stock/name/groups/named_constituents）→ 第二母體
//   (c) contract_profile 不在 profile_snapshots 內
//   (d) 缺 window／benchmark／evaluation_order
//   (e) window 與 published-calls 不一致
import fs from 'node:fs'
import path from 'node:path'

const epArg = process.argv[2]
if (!epArg) {
  console.error('用法：node tools/check-forecast-contracts.mjs ep40')
  process.exit(2)
}
const podcastDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const contractPath = path.join(podcastDir, epArg, 'forecast-contracts.json')
const popPath = path.join(podcastDir, epArg, 'published-calls.json')
for (const [p, label] of [[contractPath, 'forecast-contracts.json'], [popPath, 'published-calls.json']]) {
  if (!fs.existsSync(p)) {
    console.error(`找不到 ${epArg}/${label}`)
    process.exit(2)
  }
}
const contract = JSON.parse(fs.readFileSync(contractPath, 'utf8'))
const pop = JSON.parse(fs.readFileSync(popPath, 'utf8'))
const errors = []

for (const field of ['window', 'benchmark', 'evaluation_order', 'profile_snapshots']) {
  if (!contract[field]) errors.push(`缺必填欄 ${field}`)
}

// (a) exact equality
const expected = new Set((pop.calls ?? []).filter((c) => c.scored !== false).map((c) => `${pop.episode}-${c.code}`))
const actual = new Set((contract.contracts ?? []).map((c) => c.call_id))
for (const id of expected) {
  if (!actual.has(id)) errors.push(`契約缺檔：${id} 在公開卡計分母體內卻沒有事前判定契約（＝開獎才臨場定尺）`)
}
for (const id of actual) {
  if (!expected.has(id)) errors.push(`契約多檔：${id} 不在公開卡計分母體內（契約不得新增人口）`)
}

// (b) 不得複製人口
const POPULATION_FIELDS = ['stock', 'name', 'code', 'groups', 'group', 'named_constituents', 'observation_only']
for (const c of contract.contracts ?? []) {
  for (const f of POPULATION_FIELDS) {
    if (f in c) errors.push(`${c.call_id}: 契約不得含人口欄位「${f}」— 股名/代號一律由 published-calls 管（第二母體防線）`)
  }
  // (c) profile 必須存在
  if (!c.contract_profile) {
    errors.push(`${c.call_id}: 缺 contract_profile`)
  } else if (!contract.profile_snapshots?.[c.contract_profile]) {
    errors.push(`${c.call_id}: contract_profile「${c.contract_profile}」不在 profile_snapshots 內`)
  }
  const ov = c.overrides ?? {}
  if (ov.invalidation && !['AND', 'OR'].includes(ov.invalidation.connector)) {
    errors.push(`${c.call_id}: invalidation.connector 必須明寫 AND 或 OR（部分命中不觸發·真值表紀律）`)
  }
}
for (const f of POPULATION_FIELDS) {
  if (f in contract) errors.push(`契約檔頂層不得含人口欄位「${f}」`)
}

// (e) window 一致
if (contract.window && pop.window) {
  for (const k of ['start', 'end']) {
    if (contract.window[k] !== pop.window[k]) {
      errors.push(`window.${k} 不一致：契約=${contract.window[k]}、published=${pop.window[k]}`)
    }
  }
}

if (errors.length) {
  console.error(`BLOCK: ${errors.length} 項契約覆蓋問題`)
  for (const e of errors) console.error(`  - ${e}`)
  process.exit(1)
}
const byProfile = {}
for (const c of contract.contracts) byProfile[c.contract_profile] = (byProfile[c.contract_profile] ?? 0) + 1
console.log(`PASS: ${epArg.toUpperCase()} 契約覆蓋完整（${actual.size} 檔 === 計分母體 ${expected.size} 檔）`)
for (const [p, n] of Object.entries(byProfile)) console.log(`  ${p}：${n} 檔`)
console.log(`  窗口 ${contract.window.start} → ${contract.window.end}｜${contract.benchmark}`)
