#!/usr/bin/env node
// check-tracking-universe.test.mjs — witness 先行（R34 內圈紀律）
//
// 這支**先於 gate 存在**。它宣告 gate 該有的雙向 witness：
//   reject witness：真實 stale + pending（Calibrate 實測：57 天、content_hash: pending、5 個日期全過期）
//   accept witness：合法的新鮮 universe，不得被誤擋
//
// Codex R34 §C 指定的第一步：可注入 path／as-of 的真實回放。
// 可注入是關鍵——寫死「今天」的話這支測試會隨時間自己變紅（date-boundary flake）。
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { execFileSync } from 'node:child_process'

const podcastDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const GATE = path.join(podcastDir, 'tools/check-tracking-universe.mjs')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tu-test-'))

const run = (file, asOf) => {
  try {
    const out = execFileSync('node', [GATE, '--file', file, '--as-of', asOf], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    return { code: 0, out }
  } catch (e) { return { code: e.status ?? 1, out: `${e.stdout ?? ''}${e.stderr ?? ''}` } }
}

const write = (name, front) => {
  const f = path.join(tmp, name)
  fs.writeFileSync(f, `---\n${front}\n---\n\n| 代號 | 名稱 |\n|---|---|\n| 2330 | 台積電 |\n`)
  return f
}

// 「名單沒變」與「沒人看過」必須分得出來。
// 用戶 2026-07-26：「十檔沒變，但我本來設計要讓你們每個月更新這十檔，但你們都沒有更新」——
// 名單不變是合法結果，但如果 gate 只看 last_updated，touch 一下時間戳就綠了，
// 月度檢視照樣沒發生。所以 freshness 看 last_reviewed，last_updated 只記「內容何時變過」。

const cases = [
  // ---- reject witnesses（每個都必須 BLOCK 且點名）----
  {
    name: 'stale：57 天前更新（Calibrate 實測的真實狀態）',
    file: write('stale.md', 'last_updated: 2026-05-29T17:30:00+08:00\ncontent_hash: abc123\nlast_reviewed: 2026-05-29\nreviewed_roster_hash: abc123\nreviewed_by: Claude'),
    asOf: '2026-07-26', expect: 1, match: /58 天|57 天|超過.*30/,
  },
  {
    name: 'content_hash 仍是 pending（Calibrate 實測）',
    file: write('pending.md', 'last_updated: 2026-07-20T10:00:00+08:00\ncontent_hash: pending\nlast_reviewed: 2026-07-20\nreviewed_roster_hash: pending\nreviewed_by: 奎叔'),
    asOf: '2026-07-26', expect: 1, match: /pending/,
  },
  {
    name: '缺 last_updated 欄',
    file: write('nofield.md', 'content_hash: abc123\nlast_reviewed: 2026-07-25\nreviewed_roster_hash: abc123\nreviewed_by: 奎叔'),
    asOf: '2026-07-26', expect: 1, match: /缺 last_updated/,
  },
  {
    name: '檔案不存在',
    file: path.join(tmp, 'nope.md'),
    asOf: '2026-07-26', expect: 2, match: /找不到/,
  },
  // ---- 檢視 vs 更新的分離 ----
  {
    name: '名單沒變但兩個月沒檢視（用戶點出的真實情境）',
    file: write('noreview.md', 'last_updated: 2026-05-29T17:30:00+08:00\ncontent_hash: abc123\nlast_reviewed: 2026-05-29\nreviewed_roster_hash: abc123\nreviewed_by: Claude'),
    asOf: '2026-07-26', expect: 1, match: /檢視|review/,
  },
  {
    name: '名單沒變、上個月有檢視 → 合法（不得因為 last_updated 老就擋）',
    file: write('reviewed.md', 'last_updated: 2026-05-29T17:30:00+08:00\ncontent_hash: abc123\nlast_reviewed: 2026-07-20\nreviewed_roster_hash: abc123\nreviewed_by: 奎叔'),
    asOf: '2026-07-26', expect: 0, match: /PASS/,
  },
  {
    name: '檢視的是舊名單（roster hash 對不上）',
    file: write('staleroster.md', 'last_updated: 2026-07-20T10:00:00+08:00\ncontent_hash: newhash\nlast_reviewed: 2026-07-25\nreviewed_roster_hash: oldhash\nreviewed_by: 奎叔'),
    asOf: '2026-07-26', expect: 1, match: /對不上|roster/,
  },
  {
    name: '有檢視日期但沒具名（沒人負責就不是檢視）',
    file: write('noby.md', 'last_updated: 2026-07-20T10:00:00+08:00\ncontent_hash: abc\nlast_reviewed: 2026-07-25\nreviewed_roster_hash: abc'),
    asOf: '2026-07-26', expect: 1, match: /具名|reviewed_by/,
  },
  // ---- accept witnesses（合法輸入不得被誤擋，Codex §B2 的 boundary 兩側）----
  {
    name: '合法：剛更新',
    file: write('fresh.md', 'last_updated: 2026-07-25T10:00:00+08:00\ncontent_hash: deadbeef\nlast_reviewed: 2026-07-25\nreviewed_roster_hash: deadbeef\nreviewed_by: 奎叔'),
    asOf: '2026-07-26', expect: 0, match: /PASS/,
  },
  {
    name: 'boundary：剛好 30 天（門檻內側，不得擋）',
    file: write('b30.md', 'last_updated: 2026-06-26T10:00:00+08:00\ncontent_hash: deadbeef\nlast_reviewed: 2026-06-26\nreviewed_roster_hash: deadbeef\nreviewed_by: 奎叔'),
    asOf: '2026-07-26', expect: 0, match: /PASS/,
  },
  {
    name: 'boundary：31 天（門檻外側，必須擋）',
    file: write('b31.md', 'last_updated: 2026-06-25T10:00:00+08:00\ncontent_hash: deadbeef\nlast_reviewed: 2026-06-25\nreviewed_roster_hash: deadbeef\nreviewed_by: 奎叔'),
    asOf: '2026-07-26', expect: 1, match: /31 天/,
  },
]

console.log('=== 十檔 universe gate · witness 測試 ===\n')
let fail = 0
for (const c of cases) {
  const r = run(c.file, c.asOf)
  const codeOk = r.code === c.expect
  const msgOk = c.match.test(r.out)
  const ok = codeOk && msgOk
  console.log(`${ok ? '✅' : '❌'} ${c.name}`)
  if (!ok) {
    console.log(`   期望 exit ${c.expect} 得到 ${r.code}｜訊息符合 ${c.match}：${msgOk}`)
    console.log(`   實際輸出：${r.out.trim().split('\n').slice(0, 2).join(' / ')}`)
    fail += 1
  }
}
fs.rmSync(tmp, { recursive: true, force: true })
console.log(`\n${cases.length - fail}/${cases.length} 通過`)
if (fail) { console.error('FAIL'); process.exit(1) }
console.log('PASS')
