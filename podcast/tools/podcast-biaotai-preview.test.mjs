import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { fridayTarget, runBiaotaiPreview } from './podcast-biaotai-preview.mjs'
import { readCompletePreview } from './lib/biaotai-preview-complete.mjs'

// 假 scanner：成功時照真 scan_biaotai 的順序先寫 JSON 再寫 markdown。
const writeOutputs = (args, { md = true } = {}) => {
  const out = args[args.indexOf('--output-dir') + 1]
  fs.mkdirSync(out, { recursive: true })
  fs.writeFileSync(path.join(out, 'biaotai-scan.json'), '{"main_ranking":[]}\n')
  if (md) fs.writeFileSync(path.join(out, 'biaotai-scan.md'), '| 瑞昱 |\n')
}
const tempRoot = (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'biaotai-preview-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  return root
}

test('上週五休市就往前一天找基期；成功即停，成功後才標完成', (t) => {
  const root = tempRoot(t)
  const calls = []
  const spawn = (_cmd, args) => {
    const start = args[args.indexOf('--price-start') + 1]
    calls.push(start)
    if (start === '2026-09-24') writeOutputs(args)
    return { status: start === '2026-09-24' ? 0 : 2, stdout: '', stderr: 'ABORT: 價格窗缺目標交易日' }
  }
  const result = runBiaotaiPreview(root, { episodeArg: 'ep60', slotType: 'fri', airDate: '2026-10-02' }, { spawn })
  assert.equal(result.status, 'PREVIEW_WRITTEN')
  assert.ok(readCompletePreview(root, 'ep60'), '成功要留完成標記')
  assert.deepEqual(calls, ['2026-09-25', '2026-09-24'])
  assert.equal(result.price_start, '2026-09-24')
})

test('資料還沒齊：三個基期都失敗回 PREVIEW_NOT_READY，帶最後一行原因', () => {
  const spawn = () => ({ status: 2, stdout: '', stderr: 'ABORT: 2026-10-02(Fri) 法人資料未完整涵蓋上市與上櫃' })
  const result = runBiaotaiPreview('/podcast', { episodeArg: 'ep60', slotType: 'fri', airDate: '2026-10-02' }, { spawn })
  assert.equal(result.status, 'PREVIEW_NOT_READY')
  assert.match(result.reason, /法人資料未完整/u)
})

test('不寫正式歷史：一定帶 --no-history-write 與 --no-policy-ledger-write，輸出到 biaotai-preview', () => {
  let seen = null
  const spawn = (_cmd, args) => { seen = args; return { status: 0 } }
  runBiaotaiPreview('/podcast', { episodeArg: 'ep61', slotType: 'fri', airDate: '2026-10-09' }, { spawn })
  assert.ok(seen.includes('--no-history-write'))
  assert.ok(seen.includes('--no-policy-ledger-write'))
  assert.equal(seen[seen.indexOf('--output-dir') + 1], '/podcast/ep61/biaotai-preview')
  assert.equal(seen[seen.indexOf('--week-start') + 1], '2026-10-05')
  assert.equal(runBiaotaiPreview('/podcast', { episodeArg: 'ep61', slotType: 'wed', airDate: '2026-10-07' }, { spawn }).status, 'NOT_FRIDAY')
})

test('只有今天是週五集才跑', () => {
  assert.equal(fridayTarget('/nonexistent', new Date('2026-10-02T09:00:00Z')), null)
})

// Codex R10 H2：scanner 寫完 JSON、寫 markdown 前失敗，三次都失敗。
test('scanner 寫出 JSON 後失敗：回 PREVIEW_NOT_READY，不標完成；上一輪的舊標記也先撤掉', (t) => {
  const root = tempRoot(t)
  const spawn = (_cmd, args) => { writeOutputs(args, { md: false }); return { status: 1, stdout: '', stderr: 'EIO markdown' } }
  const ok = (_cmd, args) => { writeOutputs(args); return { status: 0 } }
  assert.equal(runBiaotaiPreview(root, { episodeArg: 'ep62', slotType: 'fri', airDate: '2026-10-09' }, { spawn: ok }).status, 'PREVIEW_WRITTEN')
  assert.ok(readCompletePreview(root, 'ep62'))
  const result = runBiaotaiPreview(root, { episodeArg: 'ep62', slotType: 'fri', airDate: '2026-10-09' }, { spawn })
  assert.equal(result.status, 'PREVIEW_NOT_READY')
  assert.equal(readCompletePreview(root, 'ep62'), null, '失敗輪不得沿用舊標記')
})

test('scanner 回成功但 markdown 沒寫出：不標完成', (t) => {
  const root = tempRoot(t)
  const spawn = (_cmd, args) => { writeOutputs(args, { md: false }); return { status: 0 } }
  const result = runBiaotaiPreview(root, { episodeArg: 'ep62', slotType: 'fri', airDate: '2026-10-09' }, { spawn })
  assert.equal(result.status, 'PREVIEW_NOT_READY')
  assert.equal(readCompletePreview(root, 'ep62'), null)
})
