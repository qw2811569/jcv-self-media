import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

const toolsDir = path.dirname(fileURLToPath(import.meta.url))

function makeCase({ episode = 'ep99' } = {}) {
  const root = mkdtempSync(path.join(tmpdir(), 'render-shorts-'))
  const tools = path.join(root, 'tools')
  const lib = path.join(tools, 'lib')
  const epDir = path.join(root, episode)
  mkdirSync(tools)
  mkdirSync(lib)
  mkdirSync(epDir)
  for (const name of ['render-shorts.mjs', 'check-shorts.mjs', 'shorts-policy.json']) {
    copyFileSync(path.join(toolsDir, name), path.join(tools, name))
  }
  copyFileSync(path.join(toolsDir, 'lib', 'shorts-audio-timeline.mjs'), path.join(lib, 'shorts-audio-timeline.mjs'))
  const timingRaw = `${JSON.stringify({
    episode,
    source_srt: `${episode}/${episode}.srt`,
    cues: [
    { i: 1, at: '00:00', start: 0, end: 60, dur: 60, text: '第一段原文' },
    { i: 2, at: '01:40', start: 100, end: 160, dur: 60, text: '第二段原文' },
    { i: 3, at: '03:20', start: 200, end: 260, dur: 60, text: '第三段原文' },
  ] }, null, 2)}\n`
  writeFileSync(path.join(epDir, 'transcript-timing.json'), timingRaw)
  const srtRaw = '1\n00:00:00,000 --> 00:01:00,000\n第一段原文\n'
  const sourceAudio = Buffer.from('fixture source audio')
  const outputAudio = Buffer.from('fixture formal audio')
  writeFileSync(path.join(epDir, `${episode}.srt`), srtRaw)
  writeFileSync(path.join(epDir, `${episode}.wav`), sourceAudio)
  writeFileSync(path.join(epDir, `${episode}.mp3`), outputAudio)
  const sourceSha = createHash('sha256').update(sourceAudio).digest('hex')
  const outputSha = createHash('sha256').update(outputAudio).digest('hex')
  const filterScriptRaw = '[0:a]atrim=0:60,asetpts=PTS-STARTPTS[a0];[0:a]atrim=100:160,asetpts=PTS-STARTPTS[a1];[0:a]atrim=200:260,asetpts=PTS-STARTPTS[a2];[a0][a1][a2]concat=n=3:v=0:a=1[cat];[cat]loudnorm[out]\n'
  const filterScriptRel = `${episode}/${episode}-audio-edit-filter.txt`
  writeFileSync(path.join(epDir, `${episode}-audio-edit-filter.txt`), filterScriptRaw)
  const editReceiptRaw = `${JSON.stringify({
    schema_version: 'audio-edit-receipt/v2',
    episode,
    source_timeline: {
      rel: `${episode}/transcript-timing.json`,
      sha256: createHash('sha256').update(timingRaw).digest('hex'),
      bytes: Buffer.byteLength(timingRaw),
    },
    source_srt: {
      rel: `${episode}/${episode}.srt`,
      sha256: createHash('sha256').update(srtRaw).digest('hex'),
      bytes: Buffer.byteLength(srtRaw),
    },
    source: { rel: `${episode}/${episode}.wav`, sha256: sourceSha, bytes: sourceAudio.length, duration_seconds: 260 },
    output: { rel: `${episode}/${episode}.mp3`, sha256: outputSha, bytes: outputAudio.length, duration_seconds: 180, container_start_seconds: 0 },
    filter_script: {
      rel: filterScriptRel,
      sha256: createHash('sha256').update(filterScriptRaw).digest('hex'),
      bytes: Buffer.byteLength(filterScriptRaw),
    },
    keep_segments: [[0, 60], [100, 160], [200, 260]],
    kept_duration_seconds: 180,
    filter_chain: 'loudnorm',
    encoder: { codec: 'fixture' },
  }, null, 2)}\n`
  writeFileSync(path.join(epDir, 'audio-edit-receipt.json'), editReceiptRaw)
  writeFileSync(path.join(epDir, 'recording-binding.json'), `${JSON.stringify({
    episode: episode.toUpperCase(),
    audio: { rel: `${episode}/${episode}.mp3`, sha256: outputSha, bytes: outputAudio.length, duration_seconds: 180 },
  })}\n`)
  const clip = (n, cue) => ({
    n,
    title: `測試${n}`,
    type: '白話教學',
    from_cue: cue,
    to_cue: cue,
    subject_cue: cue,
    answer_cue: cue,
    closing_cue: cue,
    cuts: [],
    evidence: [
      { kind: 'price', cue, quote: `${['第一', '第二', '第三'][cue - 1]}段原文` },
      { kind: 'mechanism', cue, quote: '原文' },
    ],
    final_seconds: 60,
  })
  writeFileSync(path.join(epDir, 'shorts.json'), `${JSON.stringify({
    episode,
    contract_version: Number(episode.slice(2)) >= 48 ? 'shorts-selection/v3' : 'shorts-selection/v2',
    transcript_timing_sha256: createHash('sha256').update(timingRaw).digest('hex'),
    audio_edit_receipt: {
      rel: `${episode}/audio-edit-receipt.json`,
      sha256: createHash('sha256').update(editReceiptRaw).digest('hex'),
    },
    clips: [
      clip(1, 1),
      { ...clip(2, 2), caption_overrides: [{ cue: 2, source_text: '第二段原文', display_text: '第二段字幕', reason_ref: 'recording-corrections.md §1' }] },
      clip(3, 3),
    ],
  }, null, 2)}\n`)
  return { root, tools, epDir, editReceiptRaw }
}

const run = (tools, args = [], episode = 'ep99') => spawnSync(
  process.execPath,
  [path.join(tools, 'render-shorts.mjs'), episode, ...args],
  { encoding: 'utf8' },
)

test('write 產生 exact 標註版與綁輸入指紋的 receipt，--check 可重驗', () => {
  const { root, tools, epDir } = makeCase()
  try {
    const written = run(tools)
    assert.equal(written.status, 0, `${written.stdout}\n${written.stderr}`)
    const outputPath = path.join(epDir, 'ep99-逐字稿-標註版.md')
    const receiptPath = path.join(epDir, 'shorts-render-receipt.json')
    assert.ok(existsSync(outputPath))
    assert.ok(existsSync(receiptPath))

    const markdown = readFileSync(outputPath, 'utf8')
    assert.ok(markdown.indexOf('短影片 #1') < markdown.indexOf('短影片 #2'))
    assert.ok(markdown.indexOf('短影片 #2') < markdown.indexOf('短影片 #3'))
    assert.match(markdown, /短影片 #1｜標題「測試1」｜正式音檔 00:00\.00–01:00\.00/)
    assert.match(markdown, /^\[01:00\.00\] 第二段字幕/m)
    assert.doesNotMatch(markdown, /^\[01:40\] 第二段字幕/m)
    assert.equal((markdown.match(/前 8 秒答案/g) ?? []).length, 3)
    assert.match(markdown, /第二段字幕 〔字幕校正；原話：第二段原文〕/)
    const receipt = JSON.parse(readFileSync(receiptPath, 'utf8'))
    assert.equal(receipt.schema_version, 'shorts-render-receipt/v3')
    assert.match(receipt.inputs.shorts_policy_sha256, /^[a-f0-9]{64}$/)
    assert.match(receipt.inputs.audio_edit_receipt_sha256, /^[a-f0-9]{64}$/)
    assert.match(receipt.inputs.filter_script_sha256, /^[a-f0-9]{64}$/)
    assert.match(receipt.inputs.source_audio_sha256, /^[a-f0-9]{64}$/)
    assert.match(receipt.inputs.output_audio_sha256, /^[a-f0-9]{64}$/)
    assert.equal(receipt.audio.rel, 'ep99/ep99.mp3')
    assert.deepEqual(receipt.clips[0].audio_window, {
      from_seconds: 0,
      to_seconds: 60,
      raw_seconds: 60,
      cut_seconds: 0,
      final_seconds: 60,
      start_quote: '第一段原文',
      end_quote: '第一段原文',
    })
    assert.equal(receipt.markers.start_count, 3)
    assert.equal(receipt.markers.end_count, 3)
    assert.equal(receipt.output.sha256, createHash('sha256').update(readFileSync(outputPath)).digest('hex'))

    const checked = run(tools, ['--check'])
    assert.equal(checked.status, 0, `${checked.stdout}\n${checked.stderr}`)
    assert.match(checked.stdout, /PASS: ep99 本機短影音標註版 current/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('EP47 renderer 維持 v2 母帶 cue 格式，不要求 v3 filter authority', () => {
  const { root, tools, epDir } = makeCase({ episode: 'ep47' })
  try {
    const written = run(tools, [], 'ep47')
    assert.equal(written.status, 0, `${written.stdout}\n${written.stderr}`)
    const markdown = readFileSync(path.join(epDir, 'ep47-逐字稿-標註版.md'), 'utf8')
    assert.match(markdown, /^\[01:40\] 第二段字幕/m)
    assert.doesNotMatch(markdown, /正式音檔/)
    const receipt = JSON.parse(readFileSync(path.join(epDir, 'shorts-render-receipt.json'), 'utf8'))
    assert.equal(receipt.schema_version, 'shorts-render-receipt/v2')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('--check 遇到 audio-edit-receipt 漂移必須判紅', () => {
  const { root, tools, epDir } = makeCase()
  try {
    assert.equal(run(tools).status, 0)
    appendFileSync(path.join(epDir, 'audio-edit-receipt.json'), ' ')
    const checked = run(tools, ['--check'])
    assert.notEqual(checked.status, 0)
    assert.match(checked.stderr, /audio_edit_receipt\.sha256 與 current audio-edit-receipt\.json 不符/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('--check 遇到手改 output 必須判紅', () => {
  const { root, tools, epDir } = makeCase()
  try {
    assert.equal(run(tools).status, 0)
    appendFileSync(path.join(epDir, 'ep99-逐字稿-標註版.md'), '偷改\n')
    const checked = run(tools, ['--check'])
    assert.notEqual(checked.status, 0)
    assert.match(checked.stderr, /標註版與 current timing \+ shorts 重算不一致/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('--check 缺產物時只能失敗，不得偷寫檔', () => {
  const { root, tools, epDir } = makeCase()
  try {
    const checked = run(tools, ['--check'])
    assert.notEqual(checked.status, 0)
    assert.equal(existsSync(path.join(epDir, 'ep99-逐字稿-標註版.md')), false)
    assert.equal(existsSync(path.join(epDir, 'shorts-render-receipt.json')), false)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
