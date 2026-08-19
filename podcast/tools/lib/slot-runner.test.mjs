#!/usr/bin/env node
import assert from 'node:assert/strict'
import test from 'node:test'

import { runSlot } from './slot-runner.mjs'

// 執行器用注入的：測試不真的 spawn 子行程。
// 真 spawn 慢又脆，而這片要釘的是**編排語意**（跑到不能再跑為止、跑了哪些、為什麼停），
// 不是 child_process 本身。
function fakeExecutor(transitions) {
  const ran = []
  return {
    ran,
    exec(step, state) {
      ran.push(step)
      return { ...state, ...(transitions[step] ?? {}) }
    },
  }
}

test('一路跑到沒有可跑的 step 為止，並回報跑了哪些、為什麼停', () => {
  const executor = fakeExecutor({
    'collect-market-pack': { marketPack: 'draft' },
    'check-market-pack': { marketPack: 'canonical' },
    'collect-weekly-scorecard': { weeklyScorecard: 'canonical' },
    'collect-sector-board': { sectorBoard: 'canonical' },
  })
  const result = runSlot(
    {
      requiredArtifactIds: ['marketPack', 'sectorBoard', 'weeklyScorecard'],
      marketPack: 'absent',
      sectorBoard: 'absent',
      weeklyScorecard: 'absent',
    },
    { exec: executor.exec }
  )
  assert.equal(result.status, 'EXHAUSTED')
  assert.deepEqual(executor.ran, [
    'collect-market-pack',
    'collect-weekly-scorecard',
    'check-market-pack',
    'collect-sector-board',
  ])
})

// gate 紅時那條線本輪不再產生 step（Slice 2 的語意），編排層要照樣收斂、
// 不能因為某條線停了就卡住不回。
test('上游 gate 紅時該線不跑，其餘照跑後正常結束', () => {
  const executor = fakeExecutor({ 'collect-weekly-scorecard': { weeklyScorecard: 'canonical' } })
  const result = runSlot(
    {
      requiredArtifactIds: ['marketPack', 'sectorBoard', 'weeklyScorecard'],
      marketPack: 'draft',
      sectorBoard: 'absent',
      weeklyScorecard: 'absent',
    },
    { exec: executor.exec, gateResults: { 'check-market-pack': 'fail' } }
  )
  assert.equal(result.status, 'EXHAUSTED')
  assert.deepEqual(executor.ran, ['collect-weekly-scorecard'])
})
