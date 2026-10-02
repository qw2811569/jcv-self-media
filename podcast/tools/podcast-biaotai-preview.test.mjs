import assert from 'node:assert/strict'
import test from 'node:test'

import { fridayTarget, runBiaotaiPreview } from './podcast-biaotai-preview.mjs'

test('上週五休市就往前一天找基期；成功即停', () => {
  const calls = []
  const spawn = (_cmd, args) => {
    const start = args[args.indexOf('--price-start') + 1]
    calls.push(start)
    return { status: start === '2026-09-24' ? 0 : 2, stdout: '', stderr: 'ABORT: 價格窗缺目標交易日' }
  }
  const result = runBiaotaiPreview('/podcast', { episodeArg: 'ep60', slotType: 'fri', airDate: '2026-10-02' }, { spawn })
  assert.equal(result.status, 'PREVIEW_WRITTEN')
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
