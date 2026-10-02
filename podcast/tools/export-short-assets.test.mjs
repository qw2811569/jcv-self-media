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
const ffmpeg = ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg', 'ffmpeg']
  .find((candidate) => spawnSync(candidate, ['-version'], { stdio: 'ignore' }).status === 0)
const ffprobe = ['/opt/homebrew/bin/ffprobe', '/usr/local/bin/ffprobe', 'ffprobe']
  .find((candidate) => spawnSync(candidate, ['-version'], { stdio: 'ignore' }).status === 0)

function sha(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

function makeCase() {
  assert.ok(ffmpeg && ffprobe, '測試需要 ffmpeg + ffprobe')
  const root = mkdtempSync(path.join(tmpdir(), 'export-short-assets-'))
  const tools = path.join(root, 'tools')
  const lib = path.join(tools, 'lib')
  const epDir = path.join(root, 'ep99')
  mkdirSync(tools)
  mkdirSync(lib)
  mkdirSync(epDir)
  for (const name of ['export-short-assets.mjs', 'check-shorts.mjs', 'shorts-policy.json']) {
    copyFileSync(path.join(toolsDir, name), path.join(tools, name))
  }
  copyFileSync(path.join(toolsDir, 'lib', 'shorts-audio-timeline.mjs'), path.join(lib, 'shorts-audio-timeline.mjs'))

  const audioPath = path.join(epDir, 'ep99.mp3')
  const madeAudio = spawnSync(ffmpeg, [
    '-hide_banner', '-loglevel', 'error', '-nostdin', '-y',
    '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo', '-t', '150',
    '-c:a', 'libmp3lame', '-b:a', '32k', audioPath,
  ], { encoding: 'utf8' })
  assert.equal(madeAudio.status, 0, madeAudio.stderr)
  const probed = spawnSync(ffprobe, [
    '-v', 'error', '-show_entries', 'format=duration,start_time', '-of', 'json', audioPath,
  ], { encoding: 'utf8' })
  assert.equal(probed.status, 0, probed.stderr)
  const probe = JSON.parse(probed.stdout)
  const duration = Number(probe.format.duration)
  const containerStart = Number(probe.format.start_time ?? 0)

  const timingRaw = Buffer.from(`${JSON.stringify({
    episode: 'ep99',
    source_srt: 'ep99/ep99.srt',
    cues: [
      { i: 1, at: '00:00', start: 0, end: 5, dur: 5, text: '第一支先講答案' },
      { i: 2, at: '00:05', start: 5, end: 10, dur: 5, text: '整句會完整刪除' },
      { i: 3, at: '00:10', start: 10, end: 75, dur: 65, text: '第一支第二層證據與完整收尾' },
      { i: 4, at: '01:20', start: 80, end: 85, dur: 5, text: '第二支先講答案' },
      { i: 5, at: '01:25', start: 85, end: 145, dur: 60, text: '第二支原話需要字幕校正與完整收尾' },
    ],
  }, null, 2)}\n`)
  const srtRaw = Buffer.from('1\n00:00:00,000 --> 00:00:05,000\n第一支先講答案\n')
  writeFileSync(path.join(epDir, 'transcript-timing.json'), timingRaw)
  writeFileSync(path.join(epDir, 'ep99.srt'), srtRaw)
  const filterRaw = Buffer.from(`[0:a]atrim=0:${duration},asetpts=PTS-STARTPTS,anull[a0];\n[a0]concat=n=1:v=0:a=1[outa]\n`)
  writeFileSync(path.join(epDir, 'audio-edit-filter.txt'), filterRaw)
  const audioRaw = readFileSync(audioPath)
  const receiptRaw = Buffer.from(`${JSON.stringify({
    schema_version: 'audio-edit-receipt/v2',
    episode: 'ep99',
    source_timeline: { rel: 'ep99/transcript-timing.json', sha256: sha(timingRaw), bytes: timingRaw.length },
    source_srt: { rel: 'ep99/ep99.srt', sha256: sha(srtRaw), bytes: srtRaw.length },
    source: { rel: 'ep99/ep99.mp3', sha256: sha(audioRaw), bytes: audioRaw.length, duration_seconds: duration },
    output: {
      rel: 'ep99/ep99.mp3',
      sha256: sha(audioRaw),
      bytes: audioRaw.length,
      duration_seconds: duration,
      container_start_seconds: containerStart,
    },
    filter_script: { rel: 'ep99/audio-edit-filter.txt', sha256: sha(filterRaw), bytes: filterRaw.length },
    keep_segments: [[0, duration]],
    kept_duration_seconds: duration,
    filter_chain: 'anull',
    encoder: { codec: 'source_mp3_identity' },
  }, null, 2)}\n`)
  writeFileSync(path.join(epDir, 'audio-edit-receipt.json'), receiptRaw)
  writeFileSync(path.join(epDir, 'recording-binding.json'), `${JSON.stringify({
    episode: 'EP99',
    audio: {
      rel: 'ep99/ep99.mp3',
      sha256: sha(audioRaw),
      bytes: audioRaw.length,
      duration_seconds: Math.round(duration),
    },
  })}\n`)
  const clips = [
    {
      n: 1,
      title: '整句刪除仍對齊',
      type: '白話教學',
      from_cue: 1,
      to_cue: 3,
      subject_cue: 1,
      answer_cue: 1,
      closing_cue: 3,
      cuts: [{ cue: 2, whole: true }],
      evidence: [
        { kind: 'mechanism', cue: 1, quote: '先講答案' },
        { kind: 'financial', cue: 3, quote: '第二層證據' },
      ],
      final_seconds: 70,
    },
    {
      n: 2,
      title: '字幕校正會進SRT',
      type: '判準反差',
      from_cue: 4,
      to_cue: 5,
      subject_cue: 4,
      answer_cue: 4,
      closing_cue: 5,
      cuts: [],
      caption_overrides: [{
        cue: 5,
        source_text: '第二支原話需要字幕校正與完整收尾',
        display_text: '第二支專有名詞已校正與完整收尾',
        reason_ref: 'recording-corrections.md §1',
      }],
      evidence: [
        { kind: 'mechanism', cue: 4, quote: '先講答案' },
        { kind: 'financial', cue: 5, quote: '完整收尾' },
      ],
      final_seconds: 65,
    },
  ]
  const shortsRaw = Buffer.from(`${JSON.stringify({
    episode: 'ep99',
    contract_version: 'shorts-selection/v3',
    transcript_timing_sha256: sha(timingRaw),
    audio_edit_receipt: { rel: 'ep99/audio-edit-receipt.json', sha256: sha(receiptRaw) },
    clips,
  }, null, 2)}\n`)
  writeFileSync(path.join(epDir, 'shorts.json'), shortsRaw)
  return { root, tools, epDir, clips }
}

const run = (tools, args = []) => spawnSync(
  process.execPath,
  [path.join(tools, 'export-short-assets.mjs'), 'ep99', ...args],
  {
    encoding: 'utf8',
    env: { ...process.env, FFMPEG_BIN: ffmpeg, FFPROBE_BIN: ffprobe },
  },
)

test('匯出 deterministic MP3、剪後時間軸校正 SRT 與 current manifest', () => {
  const { root, tools, epDir } = makeCase()
  try {
    const first = run(tools)
    assert.equal(first.status, 0, `${first.stdout}\n${first.stderr}`)
    assert.match(first.stdout, /音訊剪輯素材/)
    assert.match(first.stdout, /不代表 MP4、9:16/)
    const assets = path.join(epDir, 'shorts-assets')
    const audio1 = readFileSync(path.join(assets, '01-整句刪除仍對齊.mp3'))
    const audio2 = readFileSync(path.join(assets, '02-字幕校正會進SRT.mp3'))
    const srt1 = readFileSync(path.join(assets, '01-整句刪除仍對齊.srt'), 'utf8')
    const srt2 = readFileSync(path.join(assets, '02-字幕校正會進SRT.srt'), 'utf8')
    assert.doesNotMatch(srt1, /整句會完整刪除/)
    assert.match(srt1, /00:00:05,000 --> 00:01:10,000\n第一支第二層證據與完整收尾/)
    assert.match(srt2, /第二支專有名詞已校正與完整收尾/)
    assert.doesNotMatch(srt2, /第二支原話需要字幕校正/)
    const manifest = JSON.parse(readFileSync(path.join(assets, 'manifest.json'), 'utf8'))
    assert.equal(manifest.schema_version, 'short-assets-manifest/v1')
    assert.equal(manifest.artifact_kind, 'audio_clip_assets_with_corrected_srt')
    assert.match(manifest.limitation, /不代表 MP4、9:16/)
    assert.equal(manifest.clips[0].output.audio.sha256, sha(audio1))
    assert.equal(manifest.clips[1].output.audio.sha256, sha(audio2))
    assert.equal(manifest.clips[0].expected_duration_seconds, 70)
    assert.equal(manifest.clips[1].expected_duration_seconds, 65)

    const checked = run(tools, ['--check'])
    assert.equal(checked.status, 0, `${checked.stdout}\n${checked.stderr}`)
    assert.match(checked.stdout, /PASS: ep99 短影音音訊剪輯素材 current/)

    const hashesBefore = [sha(audio1), sha(audio2)]
    const second = run(tools)
    assert.equal(second.status, 0, `${second.stdout}\n${second.stderr}`)
    assert.deepEqual([
      sha(readFileSync(path.join(assets, '01-整句刪除仍對齊.mp3'))),
      sha(readFileSync(path.join(assets, '02-字幕校正會進SRT.mp3'))),
    ], hashesBefore)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('--check 會抓到 MP3 bytes 漂移', () => {
  const { root, tools, epDir } = makeCase()
  try {
    assert.equal(run(tools).status, 0)
    appendFileSync(path.join(epDir, 'shorts-assets', '01-整句刪除仍對齊.mp3'), 'tampered')
    const checked = run(tools, ['--check'])
    assert.notEqual(checked.status, 0)
    assert.match(checked.stderr, /MP3 SHA／probe 與 manifest 不一致/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('partial text cut 必須 fail closed，不產出假對齊素材', () => {
  const { root, tools, epDir, clips } = makeCase()
  try {
    clips[0].cuts = [{ cue: 2, text: '完整' }]
    clips[0].final_seconds = 71
    const timingRaw = readFileSync(path.join(epDir, 'transcript-timing.json'))
    const receiptRaw = readFileSync(path.join(epDir, 'audio-edit-receipt.json'))
    writeFileSync(path.join(epDir, 'shorts.json'), `${JSON.stringify({
      episode: 'ep99',
      contract_version: 'shorts-selection/v3',
      transcript_timing_sha256: sha(timingRaw),
      audio_edit_receipt: { rel: 'ep99/audio-edit-receipt.json', sha256: sha(receiptRaw) },
      clips,
    }, null, 2)}\n`)
    const result = run(tools)
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /partial cut/)
    assert.equal(existsSync(path.join(epDir, 'shorts-assets')), false)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('--check 拒絕 manifest 頂層憑空新增完成／發布宣稱', () => {
  const { root, tools, epDir } = makeCase()
  try {
    assert.equal(run(tools).status, 0)
    const manifestPath = path.join(epDir, 'shorts-assets', 'manifest.json')
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
    manifest.publication_status = 'published'
    writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)
    const checked = run(tools, ['--check'])
    assert.notEqual(checked.status, 0)
    assert.match(checked.stderr, /manifest keys 不符.*publication_status/u)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('--check 拒絕 clip 憑空新增 9:16 MP4 交付宣稱', () => {
  const { root, tools, epDir } = makeCase()
  try {
    assert.equal(run(tools).status, 0)
    const manifestPath = path.join(epDir, 'shorts-assets', 'manifest.json')
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
    manifest.clips[0].delivered_format = '9:16 MP4 已燒錄字幕'
    writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)
    const checked = run(tools, ['--check'])
    assert.notEqual(checked.status, 0)
    assert.match(checked.stderr, /短影音 #1 keys 不符.*delivered_format/u)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
