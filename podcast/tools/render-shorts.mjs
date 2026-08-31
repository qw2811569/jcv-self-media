#!/usr/bin/env node
// 把 shorts.json 的挑段與刪除標記套回 transcript-timing，產生本機標註版。
//
// 完成層級要分開：這支只能證明「本機標註版 current」，
// 不能據此宣稱 Notion 已同步，更不等於 MP4／字幕／9:16 影音已完成。
//
// 用法：
//   node tools/render-shorts.mjs ep42
//   node tools/render-shorts.mjs ep42 --check

import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  buildAudioTimeline,
  deriveClipAudioWindow,
  findContainingSegment,
  formatAudioTime,
  mapSourceTime,
  validateTimingCues,
} from './lib/shorts-audio-timeline.mjs'

const toolsDir = path.dirname(fileURLToPath(import.meta.url))
const podcastDir = path.resolve(toolsDir, '..')
const argv = process.argv.slice(2)
const ep = argv.shift()
const checkOnly = argv.length === 1 && argv[0] === '--check'
if (!ep || !/^ep\d+$/u.test(ep) || (argv.length > 0 && !checkOnly)) {
  console.error('用法：node tools/render-shorts.mjs ep42 [--check]')
  process.exit(2)
}

const epDir = path.join(podcastDir, ep)
const timingPath = path.join(epDir, 'transcript-timing.json')
const shortsPath = path.join(epDir, 'shorts.json')
const policyPath = path.join(toolsDir, 'shorts-policy.json')
const audioEditReceiptPath = path.join(epDir, 'audio-edit-receipt.json')
const outputPath = path.join(epDir, `${ep}-逐字稿-標註版.md`)
const receiptPath = path.join(epDir, 'shorts-render-receipt.json')
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

const fail = (message) => {
  console.error(`❌ ${message}`)
  process.exit(1)
}
const readRequired = (file, label) => {
  if (!fs.existsSync(file)) fail(`缺 ${ep}/${label}`)
  return fs.readFileSync(file)
}
const parseJson = (bytes, label) => {
  try { return JSON.parse(bytes.toString('utf8')) } catch (error) {
    fail(`${label} 不是合法 JSON：${error.message}`)
  }
}

// render 前先跑完整 mechanics gate；不合規時不得產生新 receipt。
const checked = spawnSync(process.execPath, [path.join(toolsDir, 'check-shorts.mjs'), ep], {
  cwd: podcastDir,
  encoding: 'utf8',
  stdio: ['ignore', 'pipe', 'pipe'],
})
if (checked.status !== 0) {
  fail(`shorts mechanics gate 未過：\n${`${checked.stdout ?? ''}${checked.stderr ?? ''}`.trim()}`)
}

const timingRaw = readRequired(timingPath, 'transcript-timing.json')
const shortsRaw = readRequired(shortsPath, 'shorts.json')
const policyRaw = readRequired(policyPath, '../tools/shorts-policy.json')
const timing = parseJson(timingRaw, 'transcript-timing.json')
const shorts = parseJson(shortsRaw, 'shorts.json')
const policy = parseJson(policyRaw, 'shorts-policy.json')
const timingValidation = validateTimingCues(timing.cues)
if (timingValidation.errors.length) fail(`transcript-timing.json cues 無效：${timingValidation.errors.join('；')}`)
const timingCues = timing.cues
const byIdx = new Map(timingCues.map((cue) => [cue.i, cue]))
const epNumber = Number(ep.slice(2))
const audioTimelineRequired = epNumber >= policy.audio_timeline_binding.from_episode
const strictV2 = [policy.strict_contract.version, policy.audio_timeline_binding.version].includes(shorts.contract_version)
let audioEditReceiptRaw = null
let audioEditReceipt = null
let filterScriptRaw = null
let audioTimeline = null
let audioMapOptions = {}
const audioWindows = new Map()
if (audioTimelineRequired) {
  audioEditReceiptRaw = readRequired(audioEditReceiptPath, 'audio-edit-receipt.json')
  audioEditReceipt = parseJson(audioEditReceiptRaw, 'audio-edit-receipt.json')
  const filterScriptPath = path.resolve(podcastDir, audioEditReceipt.filter_script.rel)
  filterScriptRaw = readRequired(filterScriptPath, path.basename(filterScriptPath))
  const built = buildAudioTimeline(audioEditReceipt, {
    expectedSchema: policy.audio_timeline_binding.edit_receipt_schema,
    toleranceSeconds: policy.audio_timeline_binding.duration_tolerance_seconds,
    filterScript: filterScriptRaw.toString('utf8'),
  })
  if (built.errors.length) fail(`正式音檔 keep map 無效：${built.errors.join('；')}`)
  audioTimeline = built
  audioMapOptions = {
    terminalCueIndex: timingValidation.terminalCueIndex,
    terminalSourceSeconds: built.sourceDurationSeconds,
    terminalToleranceSeconds: policy.audio_timeline_binding.duration_tolerance_seconds,
  }
  for (const [index, clip] of (shorts.clips || []).entries()) {
    const derived = deriveClipAudioWindow(
      clip,
      byIdx,
      audioTimeline.segments,
      audioMapOptions,
    )
    if (derived.errors.length || !derived.audioWindow) fail(`短影音 #${clip.n ?? index + 1} 正式音檔時間無法重算：${derived.errors.join('；')}`)
    audioWindows.set(clip.n ?? index + 1, derived.audioWindow)
  }
}

const terminalEndOptionsFor = (cue) => Number.isInteger(audioMapOptions.terminalCueIndex)
  && cue?.i === audioMapOptions.terminalCueIndex
  ? { ...audioMapOptions, allowTerminalEnd: true }
  : {}

const starts = new Map()
const ends = new Map()
const cutsByCue = new Map()
const captionsByCue = new Map()
for (const [index, clip] of (shorts.clips || []).entries()) {
  const id = clip.n ?? index + 1
  starts.set(clip.from_cue, { id, clip })
  ends.set(clip.to_cue, { id, clip })
  for (const cut of clip.cuts || []) {
    if (!cutsByCue.has(cut.cue)) cutsByCue.set(cut.cue, [])
    cutsByCue.get(cut.cue).push(cut)
  }
  for (const override of clip.caption_overrides || []) {
    captionsByCue.set(override.cue, override)
  }
}

const strike = (text, cuts) => {
  if (cuts.some((cut) => cut.whole)) return `~~${text}~~`
  let output = text
  for (const cut of [...cuts].sort((left, right) => (right.text?.length || 0) - (left.text?.length || 0))) {
    if (!cut.text || !output.includes(cut.text)) continue
    output = output.replace(cut.text, `~~${cut.text}~~`)
  }
  return output
}

const lines = [
  `# ${ep.toUpperCase()} 逐字稿 · 短影音標註版`,
  '',
  `> 由 \`tools/render-shorts.mjs\` 從 \`transcript-timing.json\` ＋ \`shorts.json\`${audioTimelineRequired ? ' ＋ `audio-edit-receipt.json` 的正式 MP3 時間軸' : ''} 生成，**不要手改**。`,
  '> `~~刪除線~~` ＝剪掉的贅字。每支的「原窗 − 刪除 = 成品」秒數已由 `tools/check-shorts.mjs` 驗過。',
  '',
]

for (const cue of timingCues) {
  const start = starts.get(cue.i)
  if (start) {
    const extra = start.clip.card ? `｜配〈${start.clip.card}〉圖卡` : ''
    const audioWindow = audioWindows.get(start.id)
    const formalTime = audioWindow ? `｜正式音檔 ${formatAudioTime(audioWindow.from_seconds)}–${formatAudioTime(audioWindow.to_seconds)}` : ''
    lines.push('', `## 🎬 短影片 #${start.id}｜標題「${start.clip.title}」${formalTime}｜約 ${Math.round(audioWindow?.final_seconds ?? start.clip.final_seconds)} 秒｜${extra}`, '')
    if (start.clip.opening_card) lines.push(`> 前 3 秒字卡：${start.clip.opening_card}`, '')
  }
  const cuts = cutsByCue.get(cue.i) || []
  const caption = captionsByCue.get(cue.i)
  const displayText = caption
    ? `${caption.display_text} 〔字幕校正；原話：${caption.source_text}〕`
    : cue.text
  const marked = cuts.length ? strike(displayText, cuts) : displayText
  const anchorLabels = []
  for (const clip of shorts.clips || []) {
    if (clip.subject_cue === cue.i) anchorLabels.push('主角')
    if (clip.answer_cue === cue.i) anchorLabels.push('前 8 秒答案')
    if (clip.closing_cue === cue.i) anchorLabels.push('收尾')
    if (!strictV2 && clip.hook_cue === cue.i) anchorLabels.push('鉤子')
  }
  const anchors = anchorLabels.length ? `  ⟵ ${[...new Set(anchorLabels)].join('／')}` : ''
  let cueTime = `[${cue.at}]`
  if (audioTimelineRequired) {
    const containingSegment = findContainingSegment(cue.start, cue.end, audioTimeline.segments, terminalEndOptionsFor(cue))
    const mappedStart = containingSegment ? mapSourceTime(cue.start, audioTimeline.segments) : null
    cueTime = mappedStart === null
      ? `[正式 MP3 無對應｜母帶 ${cue.at}]`
      : `[${formatAudioTime(mappedStart)}]`
  }
  lines.push(`${cueTime} ${marked}${anchors}`)
  const end = ends.get(cue.i)
  if (end) {
    const tail = end.clip.outro_card ? `（收尾字卡：${end.clip.outro_card}）` : ''
    lines.push('', `## 這裡結束${tail}`, '')
  }
}

const expected = Buffer.from(`${lines.join('\n')}\n`)
const startCount = (expected.toString('utf8').match(/^## 🎬 /gmu) ?? []).length
const endCount = (expected.toString('utf8').match(/^## 這裡結束/gmu) ?? []).length
if (startCount !== shorts.clips.length || endCount !== shorts.clips.length) {
  fail(`marker 數不成對：start=${startCount} end=${endCount} clips=${shorts.clips.length}`)
}
const cueOrder = new Map(timingCues.map((cue, index) => [cue.i, index]))
const stableReceipt = {
  schema_version: audioTimelineRequired ? 'shorts-render-receipt/v3' : strictV2 ? 'shorts-render-receipt/v2' : 'shorts-render-receipt/v1',
  episode: ep,
  inputs: {
    transcript_timing_sha256: sha256(timingRaw),
    shorts_sha256: sha256(shortsRaw),
    ...(strictV2 ? {
      shorts_policy_sha256: audioTimelineRequired
        ? sha256(policyRaw)
        : policy.audio_timeline_binding.legacy_v2_policy_sha256,
    } : {}),
    ...(audioTimelineRequired ? {
      audio_edit_receipt_sha256: sha256(audioEditReceiptRaw),
      filter_script_sha256: sha256(filterScriptRaw),
      source_audio_sha256: audioEditReceipt.source.sha256,
      output_audio_sha256: audioEditReceipt.output.sha256,
    } : {}),
  },
  ...(audioTimelineRequired ? {
    audio: {
      rel: audioEditReceipt.output.rel,
      sha256: audioEditReceipt.output.sha256,
      duration_seconds: audioEditReceipt.output.duration_seconds,
      container_start_seconds: audioEditReceipt.output.container_start_seconds,
    },
  } : {}),
  output: {
    path: `${ep}/${path.basename(outputPath)}`,
    sha256: sha256(expected),
    bytes: expected.length,
  },
  markers: { start_count: startCount, end_count: endCount },
  clips: shorts.clips
    .map((clip, index) => ({
      id: clip.n ?? index + 1,
      from_cue: clip.from_cue,
      to_cue: clip.to_cue,
      ...(audioTimelineRequired ? { audio_window: audioWindows.get(clip.n ?? index + 1) } : {}),
    }))
    .sort((left, right) => cueOrder.get(left.from_cue) - cueOrder.get(right.from_cue)),
}

if (checkOnly) {
  if (!fs.existsSync(outputPath)) fail(`缺 ${ep}/${path.basename(outputPath)}`)
  const actual = fs.readFileSync(outputPath)
  if (!actual.equals(expected)) fail('標註版與 current timing + shorts 重算不一致')
  if (!fs.existsSync(receiptPath)) fail(`缺 ${ep}/shorts-render-receipt.json`)
  const receipt = parseJson(fs.readFileSync(receiptPath), 'shorts-render-receipt.json')
  for (const key of ['schema_version', 'episode']) {
    if (receipt[key] !== stableReceipt[key]) fail(`render receipt ${key} 已過期`)
  }
  for (const key of ['inputs', ...(audioTimelineRequired ? ['audio'] : []), 'output', 'markers', 'clips']) {
    if (JSON.stringify(receipt[key]) !== JSON.stringify(stableReceipt[key])) {
      fail(`render receipt ${key} 與 current 產物不一致`)
    }
  }
  if (Number.isNaN(Date.parse(receipt.generated_at))) fail('render receipt generated_at 不是合法 timestamp')
  console.log(`PASS: ${ep} 本機短影音標註版 current（${shorts.clips.length} 支；不代表 Notion 或影音已完成）`)
  process.exit(0)
}

fs.writeFileSync(outputPath, expected)
if (!fs.readFileSync(outputPath).equals(expected)) fail('標註版 write readback 不一致')
const receipt = { ...stableReceipt, generated_at: new Date().toISOString() }
fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
const receiptReadback = parseJson(fs.readFileSync(receiptPath), 'shorts-render-receipt.json')
if (JSON.stringify(receiptReadback) !== JSON.stringify(receipt)) fail('render receipt write readback 不一致')
console.log(`寫出 ${ep}/${path.basename(outputPath)}（${shorts.clips.length} 支）`)
console.log(`寫出 ${ep}/shorts-render-receipt.json`)
