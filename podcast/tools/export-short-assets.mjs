#!/usr/bin/env node
// 從 current shorts selection 匯出「音訊剪輯素材」：每支 MP3、剪後時間軸 SRT、manifest。
//
// 這不是 9:16 成片，也不代表字幕燒錄、畫面合成或發布完成。
// 先跑 check-shorts，且用 audio-edit-receipt 的正式音檔時間軸推導所有切點。
//
// 用法：
//   node tools/export-short-assets.mjs ep51
//   node tools/export-short-assets.mjs ep51 --check

// 可用 FFMPEG_BIN／FFPROBE_BIN 指定 binary；macOS Homebrew 路徑會自動 fallback。

// cuts 支援範圍：cuts:[] 與 {cue,whole:true}。文字比例只能估秒數，無法精確落到
// 音訊 sample，因此 partial cut 一律 fail closed，避免字幕與音軌假對齊。

import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  buildAudioTimeline,
  deriveClipAudioWindow,
  findContainingSegment,
  mapSourceTime,
  validateTimingCues,
} from './lib/shorts-audio-timeline.mjs'

const toolsDir = path.dirname(fileURLToPath(import.meta.url))
const podcastDir = path.resolve(toolsDir, '..')
const argv = process.argv.slice(2)
const episode = argv.shift()
const checkOnly = argv.length === 1 && argv[0] === '--check'

if (!episode || !/^ep\d+$/u.test(episode) || (argv.length > 0 && !checkOnly)) {
  console.error('用法：node tools/export-short-assets.mjs ep51 [--check]')
  process.exit(2)
}

class ExportError extends Error {}
process.on('uncaughtException', (error) => {
  if (error instanceof ExportError) console.error(`❌ ${error.message}`)
  else console.error(error?.stack || error)
  process.exitCode = 1
})
const fail = (message) => { throw new ExportError(message) }
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')
const round3 = (value) => Number(value.toFixed(3))
const posixRel = (absolute) => path.relative(podcastDir, absolute).split(path.sep).join('/')
const readRequired = (absolute, label) => {
  if (!fs.existsSync(absolute)) fail(`缺 ${label}`)
  return fs.readFileSync(absolute)
}
const parseJson = (bytes, label) => {
  try {
    return JSON.parse(bytes.toString('utf8'))
  } catch (error) {
    fail(`${label} 不是合法 JSON：${error.message}`)
  }
}
const metadata = (absolute, rel = posixRel(absolute)) => {
  const bytes = readRequired(absolute, rel)
  return { rel, sha256: sha256(bytes), bytes: bytes.length }
}

const epDir = path.join(podcastDir, episode)
if (!fs.existsSync(epDir) || !fs.statSync(epDir).isDirectory()) fail(`缺 ${episode}/`)
const realEpDir = fs.realpathSync(epDir)
const insideEpisode = (absolute) => {
  const real = fs.realpathSync(absolute)
  const relative = path.relative(realEpDir, real)
  return relative !== '' && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative)
}

const shortsPath = path.join(epDir, 'shorts.json')
const timingPath = path.join(epDir, 'transcript-timing.json')
const receiptPath = path.join(epDir, 'audio-edit-receipt.json')
const policyPath = path.join(toolsDir, 'shorts-policy.json')
const outputDir = path.join(epDir, 'shorts-assets')
const manifestPath = path.join(outputDir, 'manifest.json')

// Exporter 不另開一套較鬆的 selection validator；canonical mechanics gate 先過才動 ffmpeg。
const checked = spawnSync(process.execPath, [path.join(toolsDir, 'check-shorts.mjs'), episode], {
  cwd: podcastDir,
  encoding: 'utf8',
  stdio: ['ignore', 'pipe', 'pipe'],
})
if (checked.status !== 0) {
  fail(`shorts mechanics gate 未過：\n${`${checked.stdout ?? ''}${checked.stderr ?? ''}`.trim()}`)
}

const shortsRaw = readRequired(shortsPath, `${episode}/shorts.json`)
const timingRaw = readRequired(timingPath, `${episode}/transcript-timing.json`)
const receiptRaw = readRequired(receiptPath, `${episode}/audio-edit-receipt.json`)
const policyRaw = readRequired(policyPath, 'tools/shorts-policy.json')
const shorts = parseJson(shortsRaw, 'shorts.json')
const timing = parseJson(timingRaw, 'transcript-timing.json')
const receipt = parseJson(receiptRaw, 'audio-edit-receipt.json')
const policy = parseJson(policyRaw, 'shorts-policy.json')

const timingValidation = validateTimingCues(timing.cues)
if (timingValidation.errors.length) fail(timingValidation.errors.join('；'))
const cues = timing.cues
const byIdx = new Map(cues.map((cue) => [cue.i, cue]))

const resolveBoundPath = (bound, label) => {
  if (!bound || typeof bound.rel !== 'string' || !bound.rel) fail(`audio-edit-receipt.json ${label}.rel 缺失`)
  const absolute = path.resolve(podcastDir, bound.rel)
  if (!fs.existsSync(absolute)) fail(`audio-edit-receipt.json ${label} 檔案不存在：${bound.rel}`)
  if (!insideEpisode(absolute) || !fs.statSync(fs.realpathSync(absolute)).isFile()) {
    fail(`audio-edit-receipt.json ${label} 必須是 ${episode}/ 內的一般檔案`)
  }
  return absolute
}

const formalAudioPath = resolveBoundPath(receipt.output, 'output')
const filterScriptPath = resolveBoundPath(receipt.filter_script, 'filter_script')
const filterScriptRaw = readRequired(filterScriptPath, receipt.filter_script.rel)
const builtTimeline = buildAudioTimeline(receipt, {
  expectedSchema: policy.audio_timeline_binding.edit_receipt_schema,
  toleranceSeconds: policy.audio_timeline_binding.duration_tolerance_seconds,
  filterScript: filterScriptRaw.toString('utf8'),
})
if (builtTimeline.errors.length) fail(`正式音檔 keep map 無效：${builtTimeline.errors.join('；')}`)
const audioMapOptions = {
  terminalCueIndex: timingValidation.terminalCueIndex,
  terminalSourceSeconds: builtTimeline.sourceDurationSeconds,
  terminalToleranceSeconds: policy.audio_timeline_binding.duration_tolerance_seconds,
}
const terminalOptionsFor = (cue) => cue?.i === audioMapOptions.terminalCueIndex
  ? { ...audioMapOptions, allowTerminalEnd: true }
  : {}

const commandWorks = (candidate, flag) => {
  const result = spawnSync(candidate, [flag], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  return result.status === 0
}
const resolveBinary = (name, envName) => {
  const configured = process.env[envName]
  const candidates = [configured, name, `/opt/homebrew/bin/${name}`, `/usr/local/bin/${name}`].filter(Boolean)
  for (const candidate of [...new Set(candidates)]) {
    if (commandWorks(candidate, '-version')) return candidate
  }
  fail(`找不到可執行的 ${name}；可用 ${envName} 指定`)
}
const ffmpeg = resolveBinary('ffmpeg', 'FFMPEG_BIN')
const ffprobe = resolveBinary('ffprobe', 'FFPROBE_BIN')
const ffmpegVersionResult = spawnSync(ffmpeg, ['-version'], { encoding: 'utf8' })
const ffmpegVersion = String(ffmpegVersionResult.stdout || '').split(/\r?\n/u)[0].trim()
if (!ffmpegVersion) fail('無法讀取 ffmpeg version')

const formatFilterTime = (seconds) => Number(seconds).toFixed(6)
const formatSrtTime = (seconds) => {
  const milliseconds = Math.max(0, Math.round(seconds * 1000))
  const hours = Math.floor(milliseconds / 3_600_000)
  const minutes = Math.floor((milliseconds % 3_600_000) / 60_000)
  const secs = Math.floor((milliseconds % 60_000) / 1000)
  const ms = milliseconds % 1000
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(ms).padStart(3, '0')}`
}
const safeTitleStem = (title) => {
  const stem = String(title ?? '')
    .replace(/[\u0000-\u001f/\\:*?"<>|]/gu, '-')
    .replace(/\s+/gu, ' ')
    .replace(/^[.\s-]+|[.\s-]+$/gu, '')
  if (!stem) fail('短影音 title 無法產生安全檔名')
  return stem
}
const probeAudio = (absolute) => {
  const result = spawnSync(ffprobe, [
    '-v', 'error',
    '-select_streams', 'a:0',
    '-show_entries', 'format=duration,start_time:stream=codec_name,sample_rate,channels',
    '-of', 'json',
    absolute,
  ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  if (result.status !== 0) fail(`ffprobe 失敗：${result.stderr.trim()}`)
  const parsed = parseJson(Buffer.from(result.stdout), `ffprobe ${path.basename(absolute)}`)
  const stream = parsed.streams?.[0]
  const duration = Number(parsed.format?.duration)
  const start = Number(parsed.format?.start_time ?? 0)
  if (!stream || !Number.isFinite(duration) || duration <= 0 || !Number.isFinite(start)) {
    fail(`ffprobe ${path.basename(absolute)} 缺有效 audio stream／duration／start_time`)
  }
  return {
    codec: stream.codec_name,
    sample_rate_hz: Number(stream.sample_rate),
    channels: Number(stream.channels),
    duration_seconds: round3(duration),
    container_start_seconds: round3(start),
  }
}

const clipPlans = []
for (const [index, clip] of (shorts.clips ?? []).entries()) {
  const id = clip.n ?? index + 1
  if (!Array.isArray(clip.cuts)) fail(`短影音 #${id} cuts 必須是 array`)
  const unsupported = clip.cuts.find((cut) => cut?.whole !== true)
  if (unsupported) {
    fail(`短影音 #${id} cue ${unsupported?.cue ?? '缺欄'} 是 partial cut；exporter 只接受 cuts:[] 或 {cue,whole:true}`)
  }

  const derived = deriveClipAudioWindow(clip, byIdx, builtTimeline.segments, audioMapOptions)
  if (derived.errors.length || !derived.audioWindow) {
    fail(`短影音 #${id} 正式音檔時間無法重算：${derived.errors.join('；')}`)
  }
  const window = derived.audioWindow
  const fromCue = byIdx.get(clip.from_cue)
  const toCue = byIdx.get(clip.to_cue)
  const exactWindowStart = mapSourceTime(fromCue.start, builtTimeline.segments)
  const exactWindowEnd = mapSourceTime(toCue.end, builtTimeline.segments, terminalOptionsFor(toCue))
  if (exactWindowStart === null || exactWindowEnd === null || exactWindowEnd <= exactWindowStart) {
    fail(`短影音 #${id} 無法取得 exact 正式音檔窗`)
  }
  const wholeCutIntervals = clip.cuts.map((cut) => {
    const cue = byIdx.get(cut.cue)
    const containing = cue && findContainingSegment(
      cue.start,
      cue.end,
      builtTimeline.segments,
      terminalOptionsFor(cue),
    )
    const start = cue && containing ? mapSourceTime(cue.start, builtTimeline.segments) : null
    const end = cue && containing
      ? mapSourceTime(cue.end, builtTimeline.segments, terminalOptionsFor(cue))
      : null
    if (start === null || end === null || end <= start) {
      fail(`短影音 #${id} whole cut cue ${cut.cue} 無法映射正式音檔`)
    }
    return { cue: cut.cue, from_seconds: start, to_seconds: end }
  }).sort((left, right) => left.from_seconds - right.from_seconds)

  const audioSegments = []
  let cursor = exactWindowStart
  for (const cut of wholeCutIntervals) {
    if (cut.from_seconds < exactWindowStart || cut.to_seconds > exactWindowEnd) {
      fail(`短影音 #${id} whole cut cue ${cut.cue} 超出 clip 正式音檔窗`)
    }
    if (cut.from_seconds < cursor - 1e-6) fail(`短影音 #${id} whole cut 音訊區間重疊`)
    if (cut.from_seconds > cursor + 1e-6) audioSegments.push([cursor, cut.from_seconds])
    cursor = cut.to_seconds
  }
  if (cursor < exactWindowEnd - 1e-6) audioSegments.push([cursor, exactWindowEnd])
  if (!audioSegments.length) fail(`短影音 #${id} cuts 移除了整支音訊`)

  const cutDurationBefore = (point) => wholeCutIntervals.reduce((sum, cut) => {
    if (point <= cut.from_seconds) return sum
    return sum + Math.max(0, Math.min(point, cut.to_seconds) - cut.from_seconds)
  }, 0)
  const isWholeCut = new Set(wholeCutIntervals.map((cut) => cut.cue))
  const captions = new Map((clip.caption_overrides ?? []).map((override) => [override.cue, override.display_text]))
  const subtitleRows = []
  for (const cue of cues) {
    if (cue.i < clip.from_cue || cue.i > clip.to_cue || isWholeCut.has(cue.i)) continue
    const mappedStart = mapSourceTime(cue.start, builtTimeline.segments)
    const mappedEnd = mapSourceTime(cue.end, builtTimeline.segments, terminalOptionsFor(cue))
    if (mappedStart === null || mappedEnd === null) fail(`短影音 #${id} cue ${cue.i} 無法映射字幕時間`)
    const start = mappedStart - exactWindowStart - cutDurationBefore(mappedStart)
    const end = mappedEnd - exactWindowStart - cutDurationBefore(mappedEnd)
    if (end <= start) fail(`短影音 #${id} cue ${cue.i} 剪後字幕沒有正長度`)
    subtitleRows.push({ cue: cue.i, start, end, text: captions.get(cue.i) ?? cue.text })
  }
  if (!subtitleRows.length) fail(`短影音 #${id} 沒有可輸出的字幕 cue`)
  const srt = Buffer.from(`${subtitleRows.map((row, rowIndex) => [
    String(rowIndex + 1),
    `${formatSrtTime(row.start)} --> ${formatSrtTime(row.end)}`,
    row.text,
  ].join('\n')).join('\n\n')}\n`)
  const exactExpectedDuration = audioSegments.reduce((sum, [from, to]) => sum + to - from, 0)
  if (Math.abs(exactExpectedDuration - window.final_seconds) > 0.03) {
    fail(`短影音 #${id} exporter 音訊段長 ${exactExpectedDuration.toFixed(3)}s 與 mechanics ${window.final_seconds.toFixed(2)}s 不一致`)
  }
  clipPlans.push({
    id,
    clip,
    window,
    wholeCutIntervals,
    audioSegments,
    expectedDuration: exactExpectedDuration,
    subtitleRows,
    srt,
    audioName: `${String(id).padStart(2, '0')}-${safeTitleStem(clip.title)}.mp3`,
    srtName: `${String(id).padStart(2, '0')}-${safeTitleStem(clip.title)}.srt`,
  })
}

const encoderProfile = {
  ffmpeg_version: ffmpegVersion,
  codec: 'libmp3lame',
  bitrate_kbps: 192,
  sample_rate_hz: 44100,
  channels: 2,
  threads: 1,
  bitexact_flags: true,
  metadata: 'stripped',
}
const inputState = {
  shorts: metadata(shortsPath),
  transcript_timing: metadata(timingPath),
  audio_edit_receipt: metadata(receiptPath),
  shorts_policy: metadata(policyPath),
  filter_script: metadata(filterScriptPath, receipt.filter_script.rel),
  formal_audio: {
    ...metadata(formalAudioPath, receipt.output.rel),
    duration_seconds: receipt.output.duration_seconds,
    container_start_seconds: receipt.output.container_start_seconds,
  },
}

const ffmpegFilterFor = (plan) => {
  const branches = plan.audioSegments.map(([from, to], index) => (
    `[0:a]atrim=start=${formatFilterTime(from)}:end=${formatFilterTime(to)},asetpts=PTS-STARTPTS[a${index}]`
  ))
  const concat = `${plan.audioSegments.map((_, index) => `[a${index}]`).join('')}concat=n=${plan.audioSegments.length}:v=0:a=1[outa]`
  return `${branches.join(';')};${concat}`
}
const runFfmpeg = (plan, destination) => {
  const filter = ffmpegFilterFor(plan)
  const args = [
    '-hide_banner', '-loglevel', 'error', '-nostdin', '-y',
    '-fflags', '+bitexact',
    '-threads', '1',
    '-i', formalAudioPath,
    '-filter_complex_threads', '1',
    '-filter_complex', filter,
    '-map', '[outa]', '-vn',
    '-c:a', 'libmp3lame', '-b:a', '192k', '-ar', '44100', '-ac', '2',
    '-threads', '1', '-flags:a', '+bitexact', '-map_metadata', '-1',
    destination,
  ]
  const result = spawnSync(ffmpeg, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  if (result.status !== 0) fail(`ffmpeg 匯出短影音 #${plan.id} 失敗：${result.stderr.trim()}`)
  return { filter }
}

const stableClip = (plan) => ({
  n: plan.id,
  title: plan.clip.title,
  type: plan.clip.type,
  selection: {
    from_cue: plan.clip.from_cue,
    to_cue: plan.clip.to_cue,
    cuts: plan.clip.cuts,
    caption_overrides: plan.clip.caption_overrides ?? [],
  },
  formal_audio_window: plan.window,
  export_audio_segments: plan.audioSegments.map(([from, to]) => ({
    from_seconds: round3(from),
    to_seconds: round3(to),
  })),
  expected_duration_seconds: round3(plan.expectedDuration),
  subtitle_cue_count: plan.subtitleRows.length,
  ffmpeg_filter: ffmpegFilterFor(plan),
})

const assertExactKeys = (value, expectedKeys, label) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(`${label} 必須是 object`)
  const actual = Object.keys(value).sort()
  const expected = [...expectedKeys].sort()
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    const unknown = actual.filter((key) => !expected.includes(key))
    const missing = expected.filter((key) => !actual.includes(key))
    fail(
      `${label} keys 不符` +
      `${unknown.length ? `；未知=${unknown.join(',')}` : ''}` +
      `${missing.length ? `；缺=${missing.join(',')}` : ''}`,
    )
  }
}

const manifestBase = {
  schema_version: 'short-assets-manifest/v1',
  episode,
  artifact_kind: 'audio_clip_assets_with_corrected_srt',
  limitation: '本資料夾只有音訊剪輯素材與校正後字幕；不代表 MP4、9:16、字幕燒錄、音畫合成或發布完成。',
  inputs: inputState,
  encoder: encoderProfile,
}

const generatedNames = new Set(['manifest.json', ...clipPlans.flatMap((plan) => [plan.audioName, plan.srtName])])
const assertOutputDirSafe = () => {
  if (!fs.existsSync(outputDir)) return
  if (!fs.statSync(outputDir).isDirectory()) fail(`${episode}/shorts-assets 必須是 directory`)
  const unexpected = fs.readdirSync(outputDir).filter((name) => (
    name !== 'manifest.json' && !/^\d{2}-.+\.(?:mp3|srt)$/u.test(name)
  ))
  if (unexpected.length) fail(`${episode}/shorts-assets 含非 exporter 產物，拒絕覆寫：${unexpected.join(', ')}`)
}

if (checkOnly) {
  assertOutputDirSafe()
  if (!fs.existsSync(manifestPath)) fail(`缺 ${episode}/shorts-assets/manifest.json`)
  const manifest = parseJson(fs.readFileSync(manifestPath), 'shorts-assets/manifest.json')
  assertExactKeys(
    manifest,
    [...Object.keys(manifestBase), 'generated_at', 'clips'],
    'shorts-assets manifest',
  )
  for (const key of ['schema_version', 'episode', 'artifact_kind', 'limitation', 'inputs', 'encoder']) {
    if (JSON.stringify(manifest[key]) !== JSON.stringify(manifestBase[key])) {
      fail(`shorts-assets manifest ${key} 與 current inputs 不一致`)
    }
  }
  if (Number.isNaN(Date.parse(manifest.generated_at))) fail('shorts-assets manifest generated_at 不是合法 timestamp')
  if (!Array.isArray(manifest.clips) || manifest.clips.length !== clipPlans.length) fail('shorts-assets manifest clips 支數不符')
  const actualNames = new Set(fs.readdirSync(outputDir))
  for (const name of actualNames) {
    if (!generatedNames.has(name)) fail(`shorts-assets 有 stale 或未知產物：${name}`)
  }
  for (const plan of clipPlans) {
    const record = manifest.clips.find((clip) => clip.n === plan.id)
    if (!record) fail(`shorts-assets manifest 缺短影音 #${plan.id}`)
    const stable = stableClip(plan)
    assertExactKeys(record, [...Object.keys(stable), 'output'], `shorts-assets manifest 短影音 #${plan.id}`)
    assertExactKeys(record.output, ['audio', 'subtitles'], `shorts-assets manifest 短影音 #${plan.id} output`)
    for (const key of Object.keys(stable)) {
      if (JSON.stringify(record[key]) !== JSON.stringify(stable[key])) {
        fail(`shorts-assets manifest 短影音 #${plan.id} ${key} 與 current selection 不一致`)
      }
    }
    const audioPath = path.join(outputDir, plan.audioName)
    const srtPath = path.join(outputDir, plan.srtName)
    const audioMeta = metadata(audioPath, `${episode}/shorts-assets/${plan.audioName}`)
    const srtMeta = metadata(srtPath, `${episode}/shorts-assets/${plan.srtName}`)
    if (JSON.stringify(record.output?.audio) !== JSON.stringify({ ...audioMeta, probe: probeAudio(audioPath) })) {
      fail(`短影音 #${plan.id} MP3 SHA／probe 與 manifest 不一致`)
    }
    if (!fs.readFileSync(srtPath).equals(plan.srt)) fail(`短影音 #${plan.id} SRT 與 current timing／caption overrides 不一致`)
    if (JSON.stringify(record.output?.subtitles) !== JSON.stringify({ ...srtMeta, cue_count: plan.subtitleRows.length })) {
      fail(`短影音 #${plan.id} SRT SHA 與 manifest 不一致`)
    }
    if (Math.abs(record.output.audio.probe.duration_seconds - plan.expectedDuration) > 0.15) {
      fail(`短影音 #${plan.id} MP3 時長與 current clip plan 相差超過 0.15s`)
    }
    const verifyDir = fs.mkdtempSync(path.join(os.tmpdir(), `short-assets-check-${episode}-${plan.id}-`))
    try {
      const rerendered = path.join(verifyDir, plan.audioName)
      runFfmpeg(plan, rerendered)
      if (!fs.readFileSync(rerendered).equals(fs.readFileSync(audioPath))) {
        fail(`短影音 #${plan.id} MP3 不是 current deterministic ffmpeg 輸出`)
      }
    } finally {
      fs.rmSync(verifyDir, { recursive: true, force: true })
    }
  }
  console.log(`PASS: ${episode} 短影音音訊剪輯素材 current（${clipPlans.length} 支 MP3 + SRT；不代表 9:16 成片）`)
  process.exit(0)
}

assertOutputDirSafe()
const stageDir = fs.mkdtempSync(path.join(epDir, '.shorts-assets-stage-'))
let installed = false
try {
  const records = []
  for (const plan of clipPlans) {
    const audioPath = path.join(stageDir, plan.audioName)
    const srtPath = path.join(stageDir, plan.srtName)
    runFfmpeg(plan, audioPath)
    fs.writeFileSync(srtPath, plan.srt)
    if (!fs.readFileSync(srtPath).equals(plan.srt)) fail(`短影音 #${plan.id} SRT write readback 不一致`)
    const probe = probeAudio(audioPath)
    if (Math.abs(probe.duration_seconds - plan.expectedDuration) > 0.15) {
      fail(`短影音 #${plan.id} MP3 時長 ${probe.duration_seconds}s 與預期 ${plan.expectedDuration.toFixed(3)}s 相差超過 0.15s`)
    }
    records.push({
      ...stableClip(plan),
      output: {
        audio: { ...metadata(audioPath, `${episode}/shorts-assets/${plan.audioName}`), probe },
        subtitles: {
          ...metadata(srtPath, `${episode}/shorts-assets/${plan.srtName}`),
          cue_count: plan.subtitleRows.length,
        },
      },
    })
  }
  const manifest = {
    ...manifestBase,
    generated_at: new Date().toISOString(),
    clips: records,
  }
  const manifestRaw = Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`)
  fs.writeFileSync(path.join(stageDir, 'manifest.json'), manifestRaw)
  if (!fs.readFileSync(path.join(stageDir, 'manifest.json')).equals(manifestRaw)) fail('shorts-assets manifest write readback 不一致')

  const backupDir = path.join(epDir, `.shorts-assets-backup-${process.pid}-${Date.now()}`)
  if (fs.existsSync(outputDir)) fs.renameSync(outputDir, backupDir)
  try {
    fs.renameSync(stageDir, outputDir)
    installed = true
    if (fs.existsSync(backupDir)) fs.rmSync(backupDir, { recursive: true, force: true })
  } catch (error) {
    if (fs.existsSync(backupDir) && !fs.existsSync(outputDir)) fs.renameSync(backupDir, outputDir)
    throw error
  }
} finally {
  if (!installed && fs.existsSync(stageDir)) fs.rmSync(stageDir, { recursive: true, force: true })
}

console.log(`寫出 ${episode}/shorts-assets/（${clipPlans.length} 支 MP3 + 校正後 SRT + manifest）`)
console.log('完成層級：音訊剪輯素材；不代表 MP4、9:16、字幕燒錄或發布完成。')
