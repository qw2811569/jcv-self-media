#!/usr/bin/env node
// check-errata-dispositions.mjs 的 CLI 整合測試。
// 走 spawn 真 CLI＋--root hermetic temp tree（不 stub）：argv、exit code、輸出格式
// 與 check-all 會看到的行為端到端驗。fixture 形狀照四集真實格式（見 lib 測試註解）。
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import test, { after } from 'node:test'

const toolsDir = path.dirname(fileURLToPath(import.meta.url))
const cli = path.join(toolsDir, 'check-errata-dispositions.mjs')
const scratch = mkdtempSync(path.join(tmpdir(), 'errata-gate-cli-'))
after(() => rmSync(scratch, { recursive: true, force: true }))

const EP42_FIXTURE = [
  '# EP42 錄音待更正清單',
  '',
  '| 你講的 | 正確值 | 說明 |',
  '|---|---|---|',
  '| ⚠ 「緯創總共最後收在 165.5」 | 收 **176.0** | 165.5 是停損線 |',
  '| ⚠ 「鴻海是收在 242.85」 | 收 **250.5** | 同上 |',
  '| 「三天內跌了 8.8%」 | 8.28% | 沒標記的不列管 |',
].join('\n')

const EP45_FIXTURE = [
  '# EP45 錄音待確認清單',
  '',
  '| 時間碼 | 錄音原話 | 正確值或正稿 | 處理 |',
  '|---|---|---|---|',
  '| `[12:19]` | ⚠ 「緯穎第二季每股賺了 8.43 元」 | **80.43 元** | Shorts 避開 |',
  '| `[14:52]` | ⚠ 「最差是宏捷科 30.86%」 | **負** 30.86% | Shorts 避開 |',
].join('\n')

function buildTree(name, eps) {
  const root = path.join(scratch, name, 'podcast')
  mkdirSync(root, { recursive: true })
  for (const [ep, files] of Object.entries(eps)) {
    const dir = path.join(root, ep)
    mkdirSync(dir, { recursive: true })
    for (const [fname, content] of Object.entries(files)) {
      writeFileSync(path.join(dir, fname), typeof content === 'string' ? content : JSON.stringify(content))
    }
  }
  return root
}

function run(root, ...args) {
  const result = spawnSync(process.execPath, [cli, ...args, '--root', root], {
    encoding: 'utf8',
    timeout: 30_000,
    cwd: scratch, // 刻意從外面跑，驗 --root 真的生效
  })
  return { ...result, all: `${result.stdout ?? ''}${result.stderr ?? ''}` }
}

test('backlog：pre-gate 積欠逐條列出、不擋（exit 0）', () => {
  const root = buildTree('backlog-debt', { ep42: { 'recording-corrections.md': EP42_FIXTURE }, ep45: { 'recording-corrections.md': EP45_FIXTURE } })
  const r = run(root, '--backlog')
  assert.equal(r.status, 0, r.all)
  assert.match(r.all, /pre-gate 積欠.*4 條/)
  assert.match(r.all, /EP42:5 .*緯創/)
  assert.match(r.all, /EP45:5 .*緯穎/)
  assert.match(r.all, /governed 層（EP≥47）：無未裁處/)
})

test('backlog：有 governed 未裁處 → exit 1（下一集出貨會被擋的信號）', () => {
  const root = buildTree('backlog-governed', { ep47: { 'recording-corrections.md': EP45_FIXTURE } })
  const r = run(root, '--backlog')
  assert.equal(r.status, 1, r.all)
  assert.match(r.all, /下一集出貨會被擋/)
})

test('ship EP48：EP47 未裁處 → 擋，點名哪集哪條', () => {
  const root = buildTree('block', { ep47: { 'recording-corrections.md': EP45_FIXTURE } })
  const r = run(root, 'ep48')
  assert.equal(r.status, 1, r.all)
  const first = r.stdout.trim().split('\n')[0]
  assert.match(first, /待更正處置：EP48 被擋/)
  assert.match(r.all, /EP47:5 .*緯穎/)
  assert.match(r.all, /corrections-dispositions\.json/)
})

test('ship EP48：EP47 全部裁處（合格 sidecar）→ 放行', () => {
  const rows = EP45_FIXTURE.split('\n').filter((l) => l.includes('⚠'))
  const sidecar = {
    dispositions: [
      { key: rows[0].slice(3, 20), type: '已封鎖 Shorts', anchor: 'shorts.json 候選段 #1 整段刪除，收據在 card-process-receipt.json' },
      { key: rows[1].slice(3, 20), type: '判定不對外', anchor: 'ep47 無短影音候選、IG 未引用該句，收據：shorts.json 空窗宣告', reason: '該句所在段落未進任何短影音與圖卡，對外流通面為零，僅逐字稿歷史紀錄保留原話' },
    ],
  }
  const root = buildTree('pass', { ep47: { 'recording-corrections.md': EP45_FIXTURE, 'corrections-dispositions.json': sidecar } })
  const r = run(root, 'ep48')
  assert.equal(r.status, 0, r.all)
  assert.match(r.stdout, /待更正處置：EP48 可出貨（governed 層未裁處 0）/)
  assert.match(r.stdout, /已裁處分佈：已封鎖 Shorts×1、判定不對外×1/)
})

test('ship EP48：只剩 pre-gate 積欠 → 放行但 debt 列帳可見', () => {
  const root = buildTree('debt-only', { ep42: { 'recording-corrections.md': EP42_FIXTURE } })
  const r = run(root, 'ep48')
  assert.equal(r.status, 0, r.all)
  assert.match(r.stdout, /EP48 可出貨/)
  assert.match(r.stdout, /pre-gate 積欠 2 條未裁處（EP42×2）/)
})

test('ship EP46（早於生效集數）：不適用 blocking，積欠仍列帳', () => {
  const root = buildTree('presince', { ep42: { 'recording-corrections.md': EP42_FIXTURE } })
  const r = run(root, 'ep46')
  assert.equal(r.status, 0, r.all)
  assert.match(r.stdout, /早於生效集數 EP47，不適用 blocking/)
})

test('sweep 掃法擋得住：兩條「判定不對外」貼同一句理由 → exit 1', () => {
  const sameReason = '這句不影響聽眾判斷，所以不需要對外更正，保留逐字稿原話即可'
  const sidecar = {
    dispositions: [
      { key: '緯穎第二季', type: '判定不對外', anchor: 'anchor-甲的收據參考', reason: sameReason },
      { key: '宏捷科', type: '判定不對外', anchor: 'anchor-乙的收據參考', reason: sameReason },
    ],
  }
  const root = buildTree('sweep', { ep47: { 'recording-corrections.md': EP45_FIXTURE, 'corrections-dispositions.json': sidecar } })
  const r = run(root, 'ep48')
  assert.equal(r.status, 1, r.all)
  assert.match(r.all, /reason.*重複/)
})

test('governed sidecar JSON 爛掉 → exit 1（receipt 不可驗＝沒裁處）', () => {
  const root = buildTree('broken-json', { ep47: { 'recording-corrections.md': EP45_FIXTURE, 'corrections-dispositions.json': '{ not json' } })
  const r = run(root, 'ep48')
  assert.equal(r.status, 1, r.all)
  assert.match(r.all, /讀不了/)
})

test('零參數 → 用法 exit 2', () => {
  const r = spawnSync(process.execPath, [cli], { encoding: 'utf8' })
  assert.equal(r.status, 2)
  assert.match(r.stderr, /用法/)
})

test('gate 是純讀：跑完不得在集目錄寫任何檔', () => {
  const root = buildTree('readonly', { ep42: { 'recording-corrections.md': EP42_FIXTURE } })
  const before = readdirSync(path.join(root, 'ep42')).sort()
  const r = run(root, '--backlog')
  assert.equal(r.status, 0, r.all)
  assert.deepEqual(readdirSync(path.join(root, 'ep42')).sort(), before)
  assert.equal(readFileSync(path.join(root, 'ep42', 'recording-corrections.md'), 'utf8'), EP42_FIXTURE)
})
