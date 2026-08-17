#!/usr/bin/env node
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import test, { after } from 'node:test'

const toolsDir = path.dirname(fileURLToPath(import.meta.url))
const podcastDir = path.resolve(toolsDir, '..')
const workDir = mkdtempSync(path.join(tmpdir(), 'build-transcript-ep45-'))

after(() => rmSync(workDir, { recursive: true, force: true }))

const copyFixture = (relativePath) => {
  const target = path.join(workDir, relativePath)
  mkdirSync(path.dirname(target), { recursive: true })
  cpSync(path.join(podcastDir, relativePath), target)
}

// EP45 的原始 SRT 住在 feature branch，還沒進 main（main 目前只有 ep28-42、ep44）。
// 這支測試釘的是「ASR 聽錯的數字會被修回稿面值」，斷言綁死真實語料
// （728 cues、逐值出現次數），換成合成 SRT 就失去那些保證。
// 所以 fixture 不在時 skip 並明講原因——不是靜默跳過，也不是為了過 CI 弱化斷言。
const ep45Srt = path.join(podcastDir, 'ep45/EP45-2026-08-12.srt')
const hasEp45 = existsSync(ep45Srt)

// tools 這兩份在任何分支都在，無條件複製——底下的規則測試靠它，
// 那條在 main 上也必須跑（規則本體就是這個 PR 的內容）。
for (const relativePath of ['tools/build-transcript.mjs', 'tools/asr-fixes.json']) copyFixture(relativePath)

// ep45 語料只在 feature branch，有才複製。
if (hasEp45) {
  for (const relativePath of ['ep45/EP45-2026-08-12.srt', 'ep45/drop-cues.json']) copyFixture(relativePath)
}

const sourceSrt = hasEp45 ? readFileSync(path.join(workDir, 'ep45/EP45-2026-08-12.srt'), 'utf8') : ''
const occurrenceCount = (text, needle) => text.split(needle).length - 1
const srtSeconds = (stamp) => {
  const match = stamp.match(/^(\d{2}):(\d{2}):(\d{2}),(\d{3})$/)
  assert.ok(match, `SRT 時間碼格式錯誤：${stamp}`)
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]) + Number(match[4]) / 1000
}

test('EP45 數字修正以實際 SRT 命中數為邊界，重建後六個 cue 都回到稿面值', { skip: hasEp45 ? false : 'ep45 語料只在 feature branch' }, () => {
  assert.deepEqual(
    ['8.43元', '30.86%', '10.08倍', '27.89倍', '3.89'].map((from) => occurrenceCount(sourceSrt, from)),
    [1, 1, 1, 1, 2],
    '來源 SRT 的命中數改變時必須重審，不能讓裸字串替換靜默擴大範圍',
  )

  const run = spawnSync(
    process.execPath,
    [path.join(workDir, 'tools/build-transcript.mjs'), 'ep45', '--srt', 'ep45/EP45-2026-08-12.srt'],
    { cwd: workDir, encoding: 'utf8' },
  )
  assert.equal(run.status, 0, `${run.stdout}\n${run.stderr}`)
  assert.equal(
    readFileSync(path.join(workDir, 'ep45/EP45-2026-08-12.srt'), 'utf8'),
    sourceSrt,
    'builder 必須保留原始 ASR SRT，不得用修正後文字覆蓋 raw evidence',
  )

  const transcript = readFileSync(path.join(workDir, 'ep45/ep45-逐字稿.md'), 'utf8')
  const correctedSrt = readFileSync(path.join(workDir, 'ep45/ep45-逐字稿.srt'), 'utf8')
  const timingRaw = readFileSync(path.join(workDir, 'ep45/transcript-timing.json'), 'utf8')
  const collapsedRaw = readFileSync(path.join(workDir, 'ep45/collapsed-cues.json'), 'utf8')
  const timing = JSON.parse(timingRaw)
  const collapsed = JSON.parse(collapsedRaw)
  const expectedLines = [
    '[12:19] 那緯穎它在第二季每股賺了80.43元,',
    '[14:53] 那最差是宏捷科負30.86%,',
    '[21:16] 大概是15.08倍,',
    '[23:32] 中間是17.89倍,',
    '[23:45] 要回到中間的是17.89倍,',
    '[24:05] 那3.98億到底難不難,',
    '[24:50] 要先跨過3.98億元,',
  ]
  expectedLines.forEach((line) => assert.ok(transcript.includes(line), `逐字稿缺少：${line}`))

  const forbiddenLines = [
    '[12:19] 那緯穎它在第二季每股賺了8.43元,',
    '[14:53] 那最差是宏捷科30.86%,',
    '[21:16] 大概是10.08倍,',
    '[23:32] 中間是27.89倍,',
    '[24:05] 那3.89億到底難不難,',
    '[24:50] 要先跨過3.89億元,',
  ]
  forbiddenLines.forEach((line) => assert.ok(!transcript.includes(line), `逐字稿仍殘留：${line}`))

  assert.deepEqual(
    ['80.43元', '負30.86%', '15.08倍', '17.89倍', '3.98'].map((value) => occurrenceCount(transcript, value)),
    [1, 1, 2, 2, 3],
    '最終值的全稿命中數必須包含原本正確的 cue，不能只驗新替換那一句',
  )

  for (const corrected of ['80.43元', '負30.86%', '15.08倍', '17.89倍', '3.98億', '3.98億元']) {
    assert.ok(timingRaw.includes(corrected), `timing JSON 缺少修正值：${corrected}`)
  }

  const correctedSrtCues = correctedSrt.trim().split(/\n{2,}/).map((block, i) => {
    const lines = block.split('\n')
    assert.equal(Number(lines[0]), i + 1, `corrected SRT cue ${i + 1} 編號錯誤`)
    assert.match(lines[1], /^\d{2}:\d{2}:\d{2},\d{3} --> \d{2}:\d{2}:\d{2},\d{3}$/)
    const [start, end] = lines[1].split(' --> ').map(srtSeconds)
    return {
      start: Number(start.toFixed(2)),
      end: Number(end.toFixed(2)),
      text: lines.slice(2).join(' '),
    }
  })
  const correctedSrtTexts = correctedSrtCues.map((cue) => cue.text)
  const timingTexts = timing.cues.map((cue) => cue.text)
  const transcriptTexts = transcript.split('\n')
    .filter((line) => /^\[\d{2}:\d{2}\] /.test(line))
    .map((line) => line.replace(/^\[\d{2}:\d{2}\] /, ''))
  assert.deepEqual(correctedSrtTexts, timingTexts, 'corrected SRT 與 timing JSON 必須逐 cue 一致')
  assert.deepEqual(
    correctedSrtCues.map(({ start, end }) => ({ start, end })),
    timing.cues.map(({ start, end }) => ({ start, end })),
    'corrected SRT 與 timing JSON 的 start/end 必須逐 cue 一致',
  )
  assert.deepEqual(transcriptTexts, timingTexts, '逐字稿與 timing JSON 必須逐 cue 一致')
  assert.equal(timing.cue_count, 728, 'EP45 最終 cue 數改變時必須人工重審')
  assert.equal(timing.cues.length, 728, 'timing cue_count 與實際 cues 必須一致')
  assert.equal(timing.collapsed_duplicate_cues, 2, 'EP45 應只收斂兩個重複 cue')
  assert.equal(collapsed.collapsed.length, 2, 'collapsed-cues.json 應記錄兩個收斂 cue')
  assert.equal(collapsed.dropped_by_drop_cues.length, 3, 'EP45 應只刪除三個已留證的幻覺 cue')
  assert.equal(
    createHash('sha256').update(JSON.stringify(timingTexts)).digest('hex'),
    'e77b7a12a81aa5926dd49435b62d07a18c147cd32bcec1f5678280f59d4354c1',
    'EP45 全部 728 個 cue 文字的 golden hash 改變時必須人工重審',
  )

  assert.equal(
    transcript,
    readFileSync(path.join(podcastDir, 'ep45/ep45-逐字稿.md'), 'utf8'),
    'repo 逐字稿必須可由 clean fixture byte-for-byte 重生',
  )
  assert.equal(
    correctedSrt,
    readFileSync(path.join(podcastDir, 'ep45/ep45-逐字稿.srt'), 'utf8'),
    'repo corrected SRT 必須可由 clean fixture byte-for-byte 重生',
  )
  assert.equal(
    timingRaw,
    readFileSync(path.join(podcastDir, 'ep45/transcript-timing.json'), 'utf8'),
    'repo timing JSON 必須可由 clean fixture byte-for-byte 重生',
  )
  assert.equal(
    collapsedRaw,
    readFileSync(path.join(podcastDir, 'ep45/collapsed-cues.json'), 'utf8'),
    'repo collapsed-cues.json 必須可由 clean fixture byte-for-byte 重生',
  )
})

test('ASR 規則明確拆開機器誤聽與主持人實際口誤', () => {
  const fixes = JSON.parse(readFileSync(path.join(workDir, 'tools/asr-fixes.json'), 'utf8'))
  const rules = fixes._rules.join('\n')
  assert.match(rules, /主持人實際講的 vs 機器辨識的/)
  assert.match(rules, /數字不豁免/)
  assert.match(rules, /主持人確實說錯.*逐字稿保留原話/)
})
