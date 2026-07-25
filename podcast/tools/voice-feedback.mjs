#!/usr/bin/env node
// voice-feedback.mjs — 改稿回饋迴路（Qwen R23：缺跨集回饋是「每週都在調」的根因之一）
//
// 用戶每週三／五都在調口吻，但改完就散掉，下一集同型錯誤重犯。
// 這支把「用戶實際改了什麼」結構化保存，寫稿前撈出來當 few-shot。
//
// 用法：
//   node tools/voice-feedback.mjs                    # 看 top 模式（寫稿前必跑）
//   node tools/voice-feedback.mjs --brief            # 產寫稿 brief 用的 few-shot 區塊
//   node tools/voice-feedback.mjs --add ep42 card "原句" "改後" "病型" "為什麼"
//
// 資料：review/voice-feedback.jsonl（append-only，一行一筆）
import fs from 'node:fs'
import path from 'node:path'

const podcastDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const file = path.join(podcastDir, 'review/voice-feedback.jsonl')
const args = process.argv.slice(2)

if (args[0] === '--add') {
  const [, ep, surface, before, after, pattern, why] = args
  if (!ep || !before || !pattern) {
    console.error('用法：--add <ep> <card|draft|desc> "原句" "改後句" "病型" "為什麼"')
    process.exit(2)
  }
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.appendFileSync(
    file,
    JSON.stringify({ ep, surface: surface ?? 'draft', pattern, before, after: after ?? '（刪）', why: why ?? '', caught_by: 'user' }) + '\n'
  )
  console.log(`已記錄：[${pattern}] ${before} → ${after ?? '（刪）'}`)
  process.exit(0)
}

if (!fs.existsSync(file)) {
  console.error('尚無 review/voice-feedback.jsonl — 用 --add 記錄第一筆')
  process.exit(2)
}
const rows = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
const byPattern = new Map()
for (const r of rows) {
  if (!byPattern.has(r.pattern)) byPattern.set(r.pattern, [])
  byPattern.get(r.pattern).push(r)
}
const ranked = [...byPattern.entries()].sort((a, b) => b[1].length - a[1].length)

if (args.includes('--brief')) {
  // 寫稿 brief 用：top 3 模式各給一個真實對照
  console.log('## 上幾集你被改掉的寫法（寫稿前先看，別再犯）\n')
  for (const [pattern, list] of ranked.slice(0, 3)) {
    const s = list[list.length - 1]
    console.log(`**${pattern}**（累計 ${list.length} 次）`)
    console.log(`- ❌ ${s.before}`)
    console.log(`- ✅ ${s.after}`)
    console.log(`- 為什麼：${s.why}\n`)
  }
  process.exit(0)
}

console.log(`\n改稿回饋庫：${rows.length} 筆 · ${ranked.length} 種模式\n`)
for (const [pattern, list] of ranked) {
  console.log(`${String(list.length).padStart(2)}× ${pattern}`)
  for (const r of list.slice(-2)) {
    console.log(`      ❌ ${r.before}`)
    console.log(`      ✅ ${r.after}`)
  }
}
const eps = [...new Set(rows.map((r) => r.ep))]
console.log(`\n涵蓋集數：${eps.join('、')}`)
console.log('寫稿前跑 --brief 產 few-shot；用戶每改一處就 --add 記一筆')
