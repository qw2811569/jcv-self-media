#!/usr/bin/env node
// check-metaphor-writeback.mjs — 主比喻回寫對帳
//
// 為什麼要這支：`voice-profile-奎叔.md §8` 的「已用過禁用表」是靠人手動累加的。
// `lint-deliverable` 會驗「新稿有沒有用到表上的舊比喻」，但**不驗「上一集的比喻有沒有被加進表」**。
// 那是漏報型缺口：漏了不會紅，只會讓下一集重複用同一個比喻而沒有任何東西擋。
// 2026-07-30 實證：表上最後一筆停在 EP38，EP39／EP40 兩集的主比喻從沒被回寫，
// 而這件事是人翻檔案翻到的，不是 gate 抓到的。§8 自己把這個缺口寫進註記，但註記不會執行。
//
// 判定時機：以 `ep<N>/recording-binding.json` 為「這集已經錄完」的訊號。
// 那正是 PLAYBOOK §7.5 規定的回寫時點——錄完才能寫（寫早了會讓本集自己的稿被 lint 判成用舊比喻）。
//
// 沒有主比喻的集數也要表態：在表上寫 `（EP<N> 無主比喻）`。
// 「沒有」跟「忘了寫」必須分得出來，否則靜默就是預設答案。
//
// 用法：node tools/check-metaphor-writeback.mjs
import fs from 'node:fs'
import path from 'node:path'

const podcastDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const profile = path.join(podcastDir, 'voice-profile-奎叔.md')
if (!fs.existsSync(profile)) {
  console.error('找不到 voice-profile-奎叔.md')
  process.exit(2)
}
const text = fs.readFileSync(profile, 'utf8')

const written = new Set()
for (const m of text.matchAll(/（?\(?EP(\d+)\s*(?:用|無主比喻)\)?）?/g)) written.add(Number(m[1]))
const declaredNone = new Set()
for (const m of text.matchAll(/（?\(?EP(\d+)\s*無主比喻\)?）?/g)) declaredNone.add(Number(m[1]))

const recorded = []
for (const d of fs.readdirSync(podcastDir).filter((x) => /^ep\d+$/.test(x)).sort()) {
  if (fs.existsSync(path.join(podcastDir, d, 'recording-binding.json'))) {
    recorded.push({ dir: d, n: Number(d.slice(2)) })
  }
}

console.log('=== 主比喻回寫對帳 ===\n')
console.log(`已錄完（有 recording-binding.json）：${recorded.map((r) => r.dir).join('、') || '（無）'}`)
console.log(`表上已回寫：${[...written].sort((a, b) => a - b).map((n) => `EP${n}`).join('、') || '（無）'}`)
if (declaredNone.size) console.log(`表態無主比喻：${[...declaredNone].map((n) => `EP${n}`).join('、')}`)
console.log('')

const missing = recorded.filter((r) => !written.has(r.n))
if (missing.length) {
  console.error(`❌ ${missing.length} 集已錄完但主比喻沒回寫：${missing.map((r) => `EP${r.n}`).join('、')}`)
  console.error('   回寫到 voice-profile-奎叔.md §8 已用過禁用表，格式 `<比喻>(EP<N> 用)`。')
  console.error('   這一集真的沒有主比喻就寫 `（EP<N> 無主比喻）`——「沒有」跟「忘了」要分得出來。')
  console.error('   ⚠ 必須讀該集逐字稿定主比喻，不能從 Ledger 摘要猜（§8 明文）。')
  process.exit(1)
}
console.log(`PASS: ${recorded.length} 集已錄完，主比喻全部有回寫或已表態`)
