import assert from 'node:assert/strict'
import test from 'node:test'

import {
  analyzeCueCuts,
  buildAudioTimeline,
  deriveClipAudioWindow,
  findContainingSegment,
  mapSourceTime,
  validateTimingCues,
  wholeCutDurationBetween,
} from './shorts-audio-timeline.mjs'

const segments = [{
  sourceFrom: 0,
  sourceTo: 1362.651429,
  outputFrom: 0,
  outputTo: 1362.651429,
}]
const terminalOptions = {
  terminalCueIndex: 1,
  terminalSourceSeconds: 1362.651429,
  terminalToleranceSeconds: 0.02,
}
const terminalEndOptions = { ...terminalOptions, allowTerminalEnd: true }

test('whole-cut seconds respect interval bounds, kept source duration, and invalid cuts', () => {
  const byIdx = new Map([
    [1, { i: 1, start: 2, end: 10, text: '前段刪除' }],
    [2, { i: 2, start: 20, end: 30, text: '後段刪除' }],
    [3, { i: 3, start: 40, end: 50, text: '窗外刪除' }],
  ])
  const clip = { from_cue: 1, to_cue: 2, cuts: [{ cue: 1, whole: true }, { cue: 2, whole: true }, { cue: 3, whole: true }] }
  const keep = [{ sourceFrom: 0, sourceTo: 6 }, { sourceFrom: 8, sourceTo: 50 }]
  assert.equal(wholeCutDurationBetween(clip, byIdx, 0, 20), 8)
  assert.equal(wholeCutDurationBetween(clip, byIdx, 0, 20, keep), 6)
  assert.equal(wholeCutDurationBetween(clip, byIdx, 25, 60, keep), 5)
  assert.equal(wholeCutDurationBetween({ ...clip, cuts: [{ cue: 1, text: '前段' }] }, byIdx, 0, 20), 0)
  assert.equal(wholeCutDurationBetween({ ...clip, cuts: [{ cue: 1, whole: true }, { cue: 1, whole: true }] }, byIdx, 0, 20), 0)
})

test('20ms receipt tolerance clamps a rounded final cue to the real MP3 endpoint', () => {
  assert.equal(mapSourceTime(1362.66, segments, terminalEndOptions), 1362.651429)
  assert.equal(findContainingSegment(1361.16, 1362.66, segments, terminalEndOptions), segments[0])

  const clip = { n: 1, from_cue: 1, to_cue: 1, cuts: [] }
  const byIdx = new Map([[1, {
    i: 1,
    start: 1361.16,
    end: 1362.66,
    text: '下禮拜三見。',
  }]])
  const result = deriveClipAudioWindow(clip, byIdx, segments, terminalOptions)
  assert.deepEqual(result.errors, [])
  assert.equal(result.audioWindow.to_seconds, 1362.65)
})

test('tolerance remains fail-closed beyond the declared receipt margin', () => {
  assert.equal(mapSourceTime(1362.672, segments, terminalEndOptions), null)
  assert.equal(findContainingSegment(1361.16, 1362.672, segments, terminalEndOptions), null)
})

test('20ms tolerance 只有 terminal cue end 可明示啟用，非尾 cue 不得吃到', () => {
  assert.equal(mapSourceTime(1362.66, segments, terminalOptions), null)
  assert.equal(findContainingSegment(1361.16, 1362.66, segments, terminalOptions), null)

  const clip = { n: 1, from_cue: 1, to_cue: 1, cuts: [] }
  const byIdx = new Map([[1, { i: 1, start: 1361.16, end: 1362.66, text: '不是尾 cue。' }]])
  const result = deriveClipAudioWindow(clip, byIdx, segments, {
    ...terminalOptions,
    terminalCueIndex: 2,
  })
  assert.match(result.errors.join('\n'), /to_cue 1 終點 .*不在 keep map/u)
})

test('terminal tolerance never leaks into an internal edit boundary', () => {
  const editedSegments = [
    { sourceFrom: 0, sourceTo: 100, outputFrom: 0, outputTo: 100 },
    { sourceFrom: 110, sourceTo: 1362.651429, outputFrom: 100, outputTo: 1352.651429 },
  ]
  assert.equal(mapSourceTime(100.01, editedSegments, terminalEndOptions), null)
  assert.equal(findContainingSegment(99, 100.01, editedSegments, terminalEndOptions), null)

  const clip = { n: 1, from_cue: 1, to_cue: 1, cuts: [] }
  const byIdx = new Map([[1, { i: 1, start: 99, end: 100.01, text: '跨過內部剪輯點。' }]])
  const result = deriveClipAudioWindow(clip, byIdx, editedSegments, terminalOptions)
  assert.match(result.errors.join('\n'), /CUE_CROSSES_EDIT|不在 keep map/u)
})

const editReceipt = {
  schema_version: 'audio-edit-receipt/v2',
  source: { duration_seconds: 20 },
  output: { duration_seconds: 20 },
  keep_segments: [[0, 10], [10, 20]],
  kept_duration_seconds: 20,
  filter_chain: 'loudnorm',
}

const buildFromFilter = (filterScript, filterChain = 'loudnorm') => buildAudioTimeline({
  ...editReceipt,
  filter_chain: filterChain,
}, {
  expectedSchema: 'audio-edit-receipt/v2',
  toleranceSeconds: 0.02,
  filterScript,
})

test('canonical atrim/asetpts/concat 與 allowlisted 後處理可建立時間軸', () => {
  const filterChain = 'highpass=f=75,equalizer=f=110:t=q:w=0.9:g=2,acompressor=ratio=2.5,loudnorm=I=-16'
  const result = buildFromFilter(
    '[0:a]atrim=0:10,asetpts=PTS-STARTPTS[a0];' +
    '[0:a]atrim=10:20,asetpts=PTS-STARTPTS[a1];' +
    '[a0][a1]concat=n=2:v=0:a=1[cat];' +
    `[cat]${filterChain}[out]`,
    filterChain,
  )
  assert.deepEqual(result.errors, [])
})

test('單 branch 的 canonical filter 也要 exact 還原 EP50 actual chain', () => {
  const result = buildFromFilter(
    '[0:a]atrim=0:10,asetpts=PTS-STARTPTS,anull[a0];' +
    '[0:a]atrim=10:20,asetpts=PTS-STARTPTS,anull[a1];' +
    '[a0][a1]concat=n=2:v=0:a=1[outa]',
    'anull',
  )
  assert.deepEqual(result.errors, [])
})

test('receipt.filter_chain 不得用 script substring 冒充 exact actual chain', () => {
  const result = buildFromFilter(
    '[0:a]atrim=0:10,asetpts=PTS-STARTPTS[a0];' +
    '[0:a]atrim=10:20,asetpts=PTS-STARTPTS[a1];' +
    '[a0][a1]concat=n=2:v=0:a=1[cat];[cat]loudnorm[out]',
    '0',
  )
  assert.match(result.errors.join('\n'), /filter_chain 必須 exact 等於/u)
})

test('concat input 倒序不得用文字出現順序冒充正式音檔順序', () => {
  const result = buildFromFilter(
    '[0:a]atrim=0:10,asetpts=PTS-STARTPTS[a0];' +
    '[0:a]atrim=10:20,asetpts=PTS-STARTPTS[a1];' +
    '[a1][a0]concat=n=2:v=0:a=1[cat];[cat]loudnorm[out]',
  )
  assert.match(result.errors.join('\n'), /concat input 必須依序/u)
})

test('atempo 等改變時間的 filter 必須 fail closed', () => {
  const result = buildFromFilter(
    '[0:a]atrim=0:10,asetpts=PTS-STARTPTS[a0];' +
    '[0:a]atrim=10:20,asetpts=PTS-STARTPTS[a1];' +
    '[a0][a1]concat=n=2:v=0:a=1[cat];[cat]atempo=2,loudnorm[out]',
  )
  assert.match(result.errors.join('\n'), /含未允許、參數不符合 canonical grammar 或會改變時間的 filter：atempo=2/u)
})

test('未解析 filter 與缺 asetpts branch 都不得放行', () => {
  const unknownFilter = buildFromFilter(
    '[0:a]atrim=0:10,asetpts=PTS-STARTPTS[a0];' +
    '[0:a]atrim=10:20,asetpts=PTS-STARTPTS[a1];' +
    '[a0][a1]concat=n=2:v=0:a=1[cat];[cat]volume=0.8,loudnorm[out]',
  )
  assert.match(unknownFilter.errors.join('\n'), /含未允許、參數不符合 canonical grammar 或會改變時間的 filter：volume=0.8/u)

  const missingAsetpts = buildFromFilter(
    '[0:a]atrim=0:10[a0];' +
    '[0:a]atrim=10:20,asetpts=PTS-STARTPTS[a1];' +
    '[a0][a1]concat=n=2:v=0:a=1[cat];[cat]loudnorm[out]',
  )
  assert.match(missingAsetpts.errors.join('\n'), /branch 0 必須是/u)
})

test('allowlist filter 名稱正確但參數無法解析仍必須 fail closed', () => {
  const result = buildFromFilter(
    '[0:a]atrim=0:10,asetpts=PTS-STARTPTS[a0];' +
    '[0:a]atrim=10:20,asetpts=PTS-STARTPTS[a1];' +
    '[a0][a1]concat=n=2:v=0:a=1[cat];[cat]anull=garbage[out]',
    'anull=garbage',
  )
  assert.match(result.errors.join('\n'), /參數不符合 canonical grammar.*anull=garbage/u)
})

test('空 filter chain 與 dangling comma 必須 fail closed', () => {
  const emptyTail = buildFromFilter(
    '[0:a]atrim=0:10,asetpts=PTS-STARTPTS[a0];' +
    '[0:a]atrim=10:20,asetpts=PTS-STARTPTS[a1];' +
    '[a0][a1]concat=n=2:v=0:a=1[cat];[cat]   [out]',
  )
  assert.match(emptyTail.errors.join('\n'), /filter chain 不得為空/u)

  const danglingComma = buildFromFilter(
    '[0:a]atrim=0:10,asetpts=PTS-STARTPTS,   [a0];' +
    '[0:a]atrim=10:20,asetpts=PTS-STARTPTS[a1];' +
    '[a0][a1]concat=n=2:v=0:a=1[cat];[cat]loudnorm[out]',
  )
  assert.match(danglingComma.errors.join('\n'), /filter chain 不得為空/u)
})

test('同 cue whole/partial 重複或文字區間重疊一律拒絕', () => {
  assert.match(analyzeCueCuts([
    { whole: true },
    { text: '甲' },
  ], '甲乙').errors.join('\n'), /whole cut 不得/u)
  assert.match(analyzeCueCuts([
    { whole: true },
    { whole: true },
  ], '甲乙').errors.join('\n'), /whole cut 不得/u)
  assert.match(analyzeCueCuts([
    { text: '甲乙' },
    { text: '甲乙' },
  ], '甲乙丙丁').errors.join('\n'), /重複/u)
  assert.match(analyzeCueCuts([
    { text: '甲乙' },
    { text: '乙丙' },
  ], '甲乙丙丁').errors.join('\n'), /文字區間重疊/u)
})

test('不重疊 partial 只按原文唯一區間計算一次', () => {
  const analysis = analyzeCueCuts([
    { text: '甲乙' },
    { text: '戊己庚' },
  ], '甲乙丙丁戊己庚辛壬癸')
  assert.deepEqual(analysis.errors, [])
  assert.equal(analysis.deletedFraction, 0.5)
})

test('deriveClipAudioWindow 不得用 duplicate cut 把超長片算進 90 秒', () => {
  const longSegments = [{ sourceFrom: 0, sourceTo: 180, outputFrom: 0, outputTo: 180 }]
  const byIdx = new Map([[1, { i: 1, start: 0, end: 180, text: '測試句1' }]])
  const result = deriveClipAudioWindow({
    n: 1,
    from_cue: 1,
    to_cue: 1,
    cuts: [{ cue: 1, text: '測' }, { cue: 1, text: '測' }],
  }, byIdx, longSegments)
  assert.match(result.errors.join('\n'), /partial cut「測」重複/u)
  assert.equal(result.audioWindow, null)
})

test('timing cues 的 i 必須唯一且來源時間不得倒序或重疊', () => {
  const duplicate = validateTimingCues([
    { i: 1, start: 0, end: 10 },
    { i: 1, start: 10, end: 20 },
  ])
  assert.match(duplicate.errors.join('\n'), /i 1 重複；cue i 必須唯一/u)

  const nonMonotonic = validateTimingCues([
    { i: 1, start: 0, end: 10 },
    { i: 2, start: 9.99, end: 20 },
  ])
  assert.match(nonMonotonic.errors.join('\n'), /來源時間未單調遞增或與前一 cue 重疊/u)
})

test('zero-length 或空白 terminal cue 不得搶走真正尾 cue 身分', () => {
  const result = validateTimingCues([
    { i: 1, start: 0, end: 10, text: '真正尾句' },
    { i: 2, start: 10, end: 10, text: '   ' },
  ])
  assert.match(result.errors.join('\n'), /0 <= start < end/u)
  assert.match(result.errors.join('\n'), /text 必須是非空 string/u)
})
