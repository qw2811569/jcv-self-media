#!/usr/bin/env node
import assert from 'node:assert/strict'
import test from 'node:test'

import { nextSteps } from './slot-steps.mjs'

// 期望值來自 EPISODE-PLAYBOOK §5.3 的相依鏈：collect→check→promote 三步必須序列，
// 「未過 checker 不得留下可被下游誤吃的 canonical」。不是從實作反推。
test('market-pack 只 collect 完（draft）時，下一步是 check，不准跳到 sector-board', () => {
  const steps = nextSteps({ slot: 'wed', marketPack: 'draft', sectorBoard: 'absent' })
  assert.deepEqual(steps, ['check-market-pack'])
})

// §5.3：check-sector-board 要吃 market-pack.json 做斷言 parity，
// 所以 market-pack 沒 promote 成 canonical 之前，sector-board 這條線不得開跑。
test('market-pack 還沒 canonical 時，不得開始 collect-sector-board', () => {
  assert.deepEqual(
    nextSteps({ slot: 'wed', marketPack: 'draft', sectorBoard: 'absent' }),
    ['check-market-pack']
  )
  assert.deepEqual(
    nextSteps({ slot: 'wed', marketPack: 'canonical', sectorBoard: 'absent' }),
    ['collect-sector-board']
  )
})
