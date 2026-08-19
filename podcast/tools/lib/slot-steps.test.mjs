#!/usr/bin/env node
import assert from 'node:assert/strict'
import test from 'node:test'

import { nextSteps } from './slot-steps.mjs'

const wedState = (state) => ({
  requiredArtifactIds: ['marketPack', 'sectorBoard', 'weeklyScorecard'],
  ...state,
})

// 期望值來自 EPISODE-PLAYBOOK §5.3 的相依鏈：collect→check→promote 三步必須序列，
// 「未過 checker 不得留下可被下游誤吃的 canonical」。不是從實作反推。
test('market-pack 只 collect 完（draft）時，下一步是 check，不准跳到 sector-board', () => {
  const steps = nextSteps(wedState({ marketPack: 'draft', sectorBoard: 'absent', weeklyScorecard: 'canonical' }))
  assert.deepEqual(steps, ['check-market-pack'])
})

// §5.3：check-sector-board 要吃 market-pack.json 做斷言 parity，
// 所以 market-pack 沒 promote 成 canonical 之前，sector-board 這條線不得開跑。
test('market-pack 還沒 canonical 時，不得開始 collect-sector-board', () => {
  assert.deepEqual(
    nextSteps(wedState({ marketPack: 'draft', sectorBoard: 'absent', weeklyScorecard: 'canonical' })),
    ['check-market-pack']
  )
  assert.deepEqual(
    nextSteps(wedState({ marketPack: 'canonical', sectorBoard: 'absent', weeklyScorecard: 'canonical' })),
    ['collect-sector-board']
  )
})

// EPISODE-PLAYBOOK §5.3：週三 [A] 對帳單線與 [B] market-pack→sector-board 線完全並行。
// 上游 gate 紅要卡住它自己的下游，但不得餓死另一條獨立支線（Codex 2026-07-28 提的風險）。
test('上游 gate 紅時卡住該線下游，獨立支線仍要能跑', () => {
  const steps = nextSteps(
    wedState({ marketPack: 'draft', sectorBoard: 'absent', weeklyScorecard: 'absent' }),
    { 'check-market-pack': 'fail' }
  )
  assert.ok(!steps.includes('collect-sector-board'), 'market-pack gate 紅，sector-board 線必須停')
  assert.ok(!steps.includes('check-market-pack'), '同一支 gate 剛紅，不該立刻叫它重跑')
  assert.ok(steps.includes('collect-weekly-scorecard'), '對帳單是獨立支線，不該被餓死')
})
