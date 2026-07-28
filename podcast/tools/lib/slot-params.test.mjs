#!/usr/bin/env node
import assert from 'node:assert/strict'
import test from 'node:test'

import { deriveParams } from './slot-params.mjs'

// 期望值來自 EPISODE-PLAYBOOK §P1（集號＝§3 Ledger 尾列＋1）與 §P2（奇數→wed／偶數→fri），
// 不是從實作反推。Ledger 尾列現況是 `| EP40 | 7/24(五) | …摘要… |`。
test('集號＝Ledger 尾列＋1；集型由奇偶決定，不看今天星期', () => {
  assert.deepEqual(
    deriveParams('| EP40 | 7/24(五) | EP38 三條 frozen calls＋EP36 遺留案開獎 |'),
    { episode: 41, slotType: 'wed' }
  )
})

test('偶數集是週五型（EP40 是 7/24 五，EP41 是週三）', () => {
  assert.equal(deriveParams('| EP39 | 7/22(三) | 補漲週三個頭 |').slotType, 'fri')
  assert.equal(deriveParams('| EP41 | 7/29(三) | … |').slotType, 'fri')
})
