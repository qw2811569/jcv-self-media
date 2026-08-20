import assert from 'node:assert/strict'
import test from 'node:test'
import { parseCmp, cmpHolds, atomProblems, normalizeCmp } from './threshold-grammar.mjs'

// 這支文法被打穿過兩次（2026-08-08 band 順序、2026-08-21 部分比對），
// 所以正例與負例都要在表上——只測會通過的字串，通過它不代表安全。

test('四種 band 寫法都認得，開閉區間分得出來', () => {
  assert.deepEqual(parseCmp('-2 <= excess <= +2'), { op: 'band', lo: -2, loOp: '<=', hi: 2, hiOp: '<=' })
  assert.deepEqual(parseCmp('-2 < excess < +2'), { op: 'band', lo: -2, loOp: '<', hi: 2, hiOp: '<' })
  assert.deepEqual(parseCmp('-2 <= excess < +2'), { op: 'band', lo: -2, loOp: '<=', hi: 2, hiOp: '<' })
  assert.deepEqual(parseCmp('-2 < excess <= +2'), { op: 'band', lo: -2, loOp: '<', hi: 2, hiOp: '<=' })
})

test('全形符號正規化', () => {
  assert.equal(normalizeCmp('-2 ≤ excess ≤ +2'), '-2 <= excess <= +2')
  assert.deepEqual(parseCmp('－2 ≤ excess ≤ ＋2'), { op: 'band', lo: -2, loOp: '<=', hi: 2, hiOp: '<=' })
})

test('開閉區間真的影響判定，不再一律當閉區間', () => {
  const closed = parseCmp('-2 <= excess <= +2')
  const open = parseCmp('-2 < excess < +2')
  assert.equal(cmpHolds(closed, -2), true)
  assert.equal(cmpHolds(open, -2), false)
  assert.equal(cmpHolds(closed, 2), true)
  assert.equal(cmpHolds(open, 2), false)
})

test('帶修飾語的散文與簡寫方言一律退回（整串吃不完就不算）', () => {
  // ep40 現役 q2-high-hold@1 的真實寫法：舊版會咬成 `excess > +2`，把條件整段丟掉
  assert.equal(parseCmp('excess > +2 且 法人 confirmation 成立'), null)
  assert.equal(parseCmp('-2 <= excess <= +2，或 excess > +2 但 confirmation 未成立'), null)
  assert.equal(parseCmp('excess <= +2（含貼平大盤）'), null)
  // frozen-calls.template.json 一度在教的方言
  assert.equal(parseCmp('-3..+3'), null)
  assert.equal(parseCmp('>=+3'), null)
  assert.equal(parseCmp('（無平手帶）'), null)
  assert.equal(parseCmp(''), null)
  assert.equal(parseCmp(null), null)
})

test('atomProblems：缺欄一律點名，不得靜默當成「沒觸發」', () => {
  const ok = { metric: 'close', reducer: 'any_window', op: '<', value: 90.065, direction: 'breakdown' }
  assert.deepEqual(atomProblems(ok), [])

  assert.match(atomProblems({ ...ok, value: undefined })[0], /value=.*不是有限數/)
  assert.match(atomProblems({ ...ok, value: 'garbage' })[0], /value=.*不是有限數/)
  // `Number(null) === 0`／`Number('') === 0`／`Number(true) === 1` 全是有限數，
  // 所以型別要先驗——這三個都必須被點名（Codex R3 C-R3-P1-1）
  assert.match(atomProblems({ ...ok, value: null })[0], /value=null（null）\s*不是有限數/)
  assert.match(atomProblems({ ...ok, value: '' })[0], /不是有限數/)
  assert.match(atomProblems({ ...ok, value: true })[0], /不是有限數/)
  assert.match(atomProblems({ ...ok, value: '90.065' })[0], /不是有限數/)
  assert.match(atomProblems({ ...ok, reducer: 'sustained_n_of_window' })[0], /缺 min_days/)
  assert.deepEqual(atomProblems({ ...ok, reducer: 'sustained_n_of_window', min_days: 2 }), [])
  assert.match(atomProblems({ ...ok, direction: undefined })[0], /direction/)
  assert.match(atomProblems({ ...ok, op: '==' })[0], /op/)
  // EP40 舊格式：原子是純字串
  assert.match(atomProblems('收盤跌破 165.5')[0], /自然語言字串/)
  // 法人型：reveal-scan 沒有這個資料源
  assert.match(atomProblems({ ...ok, metric: 'trust_lots_window_sum' })[0], /沒有資料源/)
})
