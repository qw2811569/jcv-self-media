import assert from 'node:assert/strict'
import test from 'node:test'

import { buildShortCandidates } from './shorts-candidates.mjs'

const sha = 'a'.repeat(64)
const timing = {
  cues: [
    { i: 10, at: '00:00', start: 0, end: 10, text: '問題是這段內容為什麼值得停下來看' },
    { i: 20, at: '00:10', start: 10, end: 20, text: '營收成長 10% 不是結論' },
    { i: 30, at: '00:20', start: 20, end: 30, text: '第二層證據是金額來到 20 億元' },
    { i: 40, at: '00:30', start: 30, end: 40, text: '先把兩個數字放在一起看' },
    { i: 50, at: '00:40', start: 40, end: 50, text: '中間不能跳過推理的橋樑' },
    { i: 60, at: '00:50', start: 50, end: 60, text: '這才是觀眾真正能帶走的判斷' },
    { i: 70, at: '01:00', start: 60, end: 70, text: '最後把結論收敘成一句話' },
  ],
}

const build = (overrides = {}) => buildShortCandidates({
  episode: 'ep99',
  timing,
  transcriptTimingSha256: sha,
  ...overrides,
})

test('同一輸入必須 deterministic，且支援非連號 cue', () => {
  const first = build()
  const second = build()
  assert.deepEqual(first, second)
  assert.equal(first.candidates[0].from_cue, 10)
  assert.equal(first.candidates[0].to_cue, 60)
  assert.equal(first.candidates[0].hook_cue, 10)
})

test('recording-corrections 標 ⚠ 的句子會把整窗排除', () => {
  const output = build({
    recordingCorrections: '| ⚠ 「營收成長 10%」 | 正確值 | 口誤 |',
    recordingCorrectionsSha256: 'b'.repeat(64),
  })
  assert.deepEqual(output.excluded_bad_number_cues, [20])
  assert.deepEqual(output.candidates, [])
})

test('零候選是合法產物，不得自動伪造 shorts-skipped', () => {
  const noEvidence = structuredClone(timing)
  noEvidence.cues = noEvidence.cues.map((cue) => ({ ...cue, text: '這句沒有數字證據但時間碼完整' }))
  const output = build({ timing: noEvidence })
  assert.equal(output.qualified_window_count, 0)
  assert.deepEqual(output.candidates, [])
})

test('topN 非 1-50 整數時 fail closed', () => {
  assert.throws(() => build({ topN: 0 }), /topN/)
  assert.throws(() => build({ topN: Number.NaN }), /topN/)
  assert.throws(() => build({ topN: 51 }), /topN/)
})
