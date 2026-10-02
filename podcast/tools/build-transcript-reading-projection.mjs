#!/usr/bin/env node
// 確定性的 Notion 閱讀投影。只寫本機檔；不呼叫 Notion、不代做聽校或短影音選段。
// node tools/build-transcript-reading-projection.mjs ep60 [--check] [--root <podcast root>]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { isCanonicalTranscriptHeading } from './lib/transcript-reading-heading.mjs'
import { formatAudioTime } from './lib/shorts-audio-timeline.mjs'

const podcastDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function readingText(text) {
  if ((text.match(/~~/gu) || []).length % 2) throw new Error('未閉合的剪輯刪除線')
  return text.replace(/~~/gu, '').replace(/\s{2,}⟵ .+$/u, '')
}

export function readNarration(source, episode) {
  if (!/^ep[1-9]\d*$/u.test(episode)) throw new Error('集數必須是 ep<N>')
  const lines = source.replace(/\r\n?/gu, '\n').split('\n')
  if (!new RegExp(`^# ${episode.toUpperCase()} 逐字稿(?:[ （·]|$)`, 'u').test(lines[0])) {
    throw new Error('逐字稿 heading 與集數不符')
  }
  const cues = []
  let fenced = false
  let footer = false
  let previous = -1
  for (const line of lines.slice(1)) {
    if (/^\s*```/u.test(line)) { fenced = !fenced; continue }
    if (fenced || footer || !line.trim() || /^>/u.test(line)) continue
    if (/^## (?:🎬|這裡結束)/u.test(line)) {
      throw new Error('不採用來源裡的手標短影音；請走已驗 shorts.json 與 render receipt')
    }
    if (/^#{1,6} /u.test(line)) { footer = true; continue }
    const match = line.match(/^\[(\d{2,}):([0-5]\d)\] (.+)$/u)
    if (!match) {
      throw new Error(`不支援的逐字稿正文行：${line.slice(0, 80)}`)
    }
    const seconds = Number(match[1]) * 60 + Number(match[2])
    if (seconds < previous) throw new Error('逐字稿時間碼倒退')
    previous = seconds
    const text = readingText(match[3])
    const readingLine = `[${match[1]}:${match[2]}] ${text}`
    if (Array.from(readingLine).length > 1999) throw new Error('單行超過 Notion paragraph 上限')
    cues.push({ at: `${match[1]}:${match[2]}`, text, line: readingLine })
  }
  if (fenced) throw new Error('未閉合的 code fence')
  if (!cues.length) throw new Error('逐字稿沒有時間碼正文')
  return cues
}

export function buildReadingProjection({ episode, source, publishedAudioSource = null, markers = [] }) {
  const cues = readNarration(source, episode)
  let identity = '來源音檔身分未確認'
  if (publishedAudioSource !== null) {
    if (publishedAudioSource.episode !== episode ||
        publishedAudioSource.kind !== 'official_published_audio_not_recording_master') {
      throw new Error('published-audio-source.json 集數或來源身分不符')
    }
    identity = '正式上架音檔，非錄音母帶'
  }
  const starts = new Map()
  const ends = new Map()
  let previousEnd = -1
  let previousAudioEnd = -1
  for (const [index, marker] of markers.entries()) {
    if (marker.id !== index + 1 || !Number.isInteger(marker.fromIndex) ||
        !Number.isInteger(marker.toIndex) || marker.fromIndex <= previousEnd ||
        marker.toIndex < marker.fromIndex || marker.toIndex >= cues.length ||
        !Number.isFinite(marker.from_seconds) || !Number.isFinite(marker.to_seconds) ||
        marker.from_seconds < 0 || marker.from_seconds < previousAudioEnd ||
        marker.to_seconds <= marker.from_seconds || typeof marker.title !== 'string' ||
        !marker.title.trim() || /[\r\n「」]/u.test(marker.title)) {
      throw new Error('短影音標記編號、原窗、正式音檔時間或標題無效')
    }
    previousEnd = marker.toIndex
    previousAudioEnd = marker.to_seconds
    starts.set(marker.fromIndex,
      `## 🎬 短影片 #${marker.id}｜標題「${marker.title}」｜正式音檔 ${formatAudioTime(marker.from_seconds)}–${formatAudioTime(marker.to_seconds)}`)
    ends.set(marker.toIndex, '## 這裡結束')
  }
  const heading = `逐字稿（${identity} · 含 ${markers.length} 支短影音標記 · ASR 初稿未聽校）`
  if (!isCanonicalTranscriptHeading(heading)) throw new Error('閱讀投影 heading 不符合同步契約')
  const lines = [`# ${heading}`, '']
  for (const [index, cue] of cues.entries()) {
    if (starts.has(index)) lines.push(starts.get(index))
    lines.push(cue.line)
    if (ends.has(index)) lines.push(ends.get(index))
  }
  return `${lines.join('\n').trimEnd()}\n`
}

// 不讀 shorts-candidates.json。已選段也必須通過 current mechanics 與 renderer --check。
export function loadApprovedMarkers(root, episode, source) {
  const epDir = path.join(root, episode)
  const shortsFile = path.join(epDir, 'shorts.json')
  if (!fs.existsSync(shortsFile)) return []
  const checked = spawnSync(process.execPath, [path.join(root, 'tools/render-shorts.mjs'), episode, '--check'], {
    cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  })
  if (checked.status !== 0) {
    throw new Error(`短影音 current 檢查未過：${checked.error?.message || `${checked.stdout || ''}${checked.stderr || ''}`.trim()}`)
  }
  const readJson = (name) => JSON.parse(fs.readFileSync(path.join(epDir, name), 'utf8'))
  const shorts = readJson('shorts.json')
  const receipt = readJson('shorts-render-receipt.json')
  const timing = readJson('transcript-timing.json')
  const cues = readNarration(source, episode)
  if (receipt.episode !== episode || !Array.isArray(timing.cues) ||
      timing.cues.length !== cues.length || timing.cues.some((cue, index) =>
        cue.at !== cues[index].at || cue.text !== cues[index].text)) {
    throw new Error('閱讀版來源與已驗短影音 timing 不一致')
  }
  if (!Array.isArray(shorts.clips) || !shorts.clips.length ||
      !Array.isArray(receipt.clips) || receipt.clips.length !== shorts.clips.length) {
    throw new Error('短影音定案或 render receipt clips 不完整')
  }
  const cueIndexes = new Map(timing.cues.map((cue, index) => [cue.i, index]))
  return receipt.clips.map((clip) => {
    const selected = shorts.clips.find((item) => item.n === clip.id)
    if (!selected || selected.from_cue !== clip.from_cue || selected.to_cue !== clip.to_cue || !clip.audio_window) {
      throw new Error('短影音缺相符定案或正式音檔時間；不代填母帶時間')
    }
    return { id: clip.id, title: selected.title,
      fromIndex: cueIndexes.get(clip.from_cue), toIndex: cueIndexes.get(clip.to_cue),
      from_seconds: clip.audio_window.from_seconds, to_seconds: clip.audio_window.to_seconds }
  })
}

export function runReadingProjection(argv) {
  let episode
  let root = podcastDir
  let check = false
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (/^ep[1-9]\d*$/u.test(arg) && !episode) episode = arg
    else if (arg === '--check') check = true
    else if (arg === '--root' && argv[i + 1]) root = path.resolve(argv[++i])
    else throw new Error(`未知或缺值參數：${arg}`)
  }
  if (!episode) throw new Error('用法：node tools/build-transcript-reading-projection.mjs ep<N> [--check] [--root <podcast root>]')
  const epDir = path.join(root, episode)
  const source = fs.readFileSync(path.join(epDir, `${episode}-逐字稿.md`), 'utf8')
  const sidecar = path.join(epDir, 'published-audio-source.json')
  const publishedAudioSource = fs.existsSync(sidecar) ? JSON.parse(fs.readFileSync(sidecar, 'utf8')) : null
  const markers = loadApprovedMarkers(root, episode, source)
  const expected = buildReadingProjection({ episode, source, publishedAudioSource, markers })
  const output = path.join(epDir, `${episode}-逐字稿.notion.md`)
  if (check) {
    if (!fs.existsSync(output) || fs.readFileSync(output, 'utf8') !== expected) {
      throw new Error('閱讀投影不存在或與 current 來源不一致')
    }
  } else {
    fs.writeFileSync(output, expected)
    if (fs.readFileSync(output, 'utf8') !== expected) throw new Error('閱讀投影寫後讀回不一致')
  }
  console.log(`${check ? 'PASS' : 'WROTE'}: ${output}（${readNarration(source, episode).length} 句，${markers.length} 支已驗短影音；僅本機閱讀投影）`)
  return { output, expected }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { runReadingProjection(process.argv.slice(2)) }
  catch (error) { console.error(`FAIL: ${error.message}`); process.exitCode = 1 }
}
