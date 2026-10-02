#!/usr/bin/env node
// 驗 shorts-copy.md 是否仍精確對齊 shorts.json 與已匯出的音訊素材 manifest。
// 用法：node tools/check-shorts-copy.mjs ep51

import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const podcastDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const episode = process.argv[2]

if (!episode || !/^ep\d+$/u.test(episode)) {
  console.error('用法：node tools/check-shorts-copy.mjs ep51')
  process.exit(2)
}

const errors = []
const push = (message) => errors.push(message)
const episodeDir = path.join(podcastDir, episode)

function readRequired(relativePath) {
  const absolutePath = path.join(episodeDir, relativePath)
  if (!fs.existsSync(absolutePath)) {
    push(`缺 ${episode}/${relativePath}`)
    return null
  }
  const stats = fs.lstatSync(absolutePath)
  if (stats.isSymbolicLink() || !stats.isFile()) {
    push(`${episode}/${relativePath} 必須是 regular file 且不得為 symlink`)
    return null
  }
  return fs.readFileSync(absolutePath)
}

function parseJson(bytes, relativePath) {
  if (!bytes) return null
  try {
    return JSON.parse(bytes.toString('utf8'))
  } catch (error) {
    push(`${episode}/${relativePath} 不是合法 JSON：${error.message}`)
    return null
  }
}

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return null
  const totalMilliseconds = Math.round(seconds * 1000)
  const minutes = Math.floor(totalMilliseconds / 60000)
  const secondsPart = Math.floor((totalMilliseconds % 60000) / 1000)
  const milliseconds = totalMilliseconds % 1000
  return `${String(minutes).padStart(2, '0')}:${String(secondsPart).padStart(2, '0')}.${String(milliseconds).padStart(3, '0')}`
}

function inspectInternalFences(markdown) {
  const lines = markdown.split('\n')
  const publicLines = []
  let inside = false

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    const trimmed = line.trim()
    if (trimmed === '<!-- internal:start -->') {
      if (inside) push(`internal fence 不得巢狀（第 ${index + 1} 行）`)
      inside = true
      continue
    }
    if (trimmed === '<!-- internal:end -->') {
      if (!inside) push(`internal:end 沒有對應 internal:start（第 ${index + 1} 行）`)
      inside = false
      continue
    }

    const sourceMetadata = /^\s*(?:>\s*)?(?:[-*]\s*)?(?:來源|source(?:\s+note)?|內部來源|internal\s+source|sha256|檔案|file)\s*[：:]/iu.test(line)
    if (sourceMetadata && !inside) {
      push(`internal source metadata 必須放在 internal fence 內（第 ${index + 1} 行）`)
    }
    if (!inside) publicLines.push(line)
  }

  if (inside) push('internal:start 缺少對應 internal:end')
  return publicLines.join('\n')
}

function collectClipSections(markdown) {
  const matches = [...markdown.matchAll(/^##\s+(\d+)｜([^\n]+)$/gmu)]
  const allLevelTwo = [...markdown.matchAll(/^##\s+([^\n]+)$/gmu)]
  if (matches.length !== allLevelTwo.length) {
    push('所有二級標題都必須使用 `## n｜<shorts title>` 格式')
  }
  return matches.map((match, index) => ({
    n: Number(match[1]),
    title: match[2].trim(),
    body: markdown.slice(
      match.index + match[0].length,
      matches[index + 1]?.index ?? markdown.length,
    ),
  }))
}

const shortsBytes = readRequired('shorts.json')
const manifestBytes = readRequired('shorts-assets/manifest.json')
const copyBytes = readRequired('shorts-copy.md')
const shorts = parseJson(shortsBytes, 'shorts.json')
const manifest = parseJson(manifestBytes, 'shorts-assets/manifest.json')
const markdown = copyBytes?.toString('utf8') ?? null

if (shorts && shorts.episode !== episode) push(`shorts.json episode 必須是 ${episode}`)
if (manifest && manifest.episode !== episode) push(`manifest episode 必須是 ${episode}`)

if (shortsBytes && manifest) {
  const boundSha = manifest.inputs?.shorts?.sha256
  const currentSha = sha256(shortsBytes)
  if (!/^[a-f0-9]{64}$/u.test(boundSha ?? '')) {
    push('manifest inputs.shorts.sha256 缺失或格式錯誤')
  } else if (boundSha !== currentSha) {
    push('manifest inputs.shorts.sha256 與 current shorts.json 不符——請先重新匯出 shorts assets')
  }
}

const clips = Array.isArray(shorts?.clips) ? shorts.clips : []
const manifestClips = Array.isArray(manifest?.clips) ? manifest.clips : []
if (shorts && !Array.isArray(shorts.clips)) push('shorts.json clips 必須是 array')
if (manifest && !Array.isArray(manifest.clips)) push('manifest clips 必須是 array')
if (shorts && clips.length === 0) push('shorts.json clips 不得為空')

const clipNumbers = clips.map((clip) => clip?.n)
if (new Set(clipNumbers).size !== clipNumbers.length || clipNumbers.some((n) => !Number.isInteger(n) || n < 1)) {
  push('shorts.json clips.n 必須是唯一正整數')
}
const manifestNumbers = manifestClips.map((clip) => clip?.n)
if (new Set(manifestNumbers).size !== manifestNumbers.length || manifestNumbers.some((n) => !Number.isInteger(n) || n < 1)) {
  push('manifest clips.n 必須是唯一正整數')
}
const expectedNumberKey = [...clipNumbers].sort((a, b) => a - b).join(',')
const manifestNumberKey = [...manifestNumbers].sort((a, b) => a - b).join(',')
if (shorts && manifest && expectedNumberKey !== manifestNumberKey) {
  push(`manifest clip 集合與 shorts.json 不符（shorts=${expectedNumberKey || '空'}；manifest=${manifestNumberKey || '空'}）`)
}

if (markdown !== null) {
  const publicMarkdown = inspectInternalFences(markdown)
  const disclaimer = '內容僅作觀念分享，非投資建議。'
  const exactDisclaimerCount = markdown.split(disclaimer).length - 1
  const disclaimerLines = markdown.split('\n').filter((line) => /投資建議/u.test(line))
  if (exactDisclaimerCount !== 1 || disclaimerLines.length !== 1 || disclaimerLines[0].trim() !== disclaimer) {
    push(`整檔必須且只能有一次固定 disclaimer：${disclaimer}`)
  }
  if (!publicMarkdown.split('\n').some((line) => line.trim() === disclaimer)) {
    push('固定 disclaimer 必須位於 public 區域，不得藏在 internal fence')
  }

  const sections = collectClipSections(publicMarkdown)
  const sectionNumbers = sections.map((section) => section.n)
  for (const n of new Set([...clipNumbers, ...sectionNumbers])) {
    const count = sectionNumbers.filter((candidate) => candidate === n).length
    if (clipNumbers.includes(n) && count !== 1) push(`#${n} 必須恰有一個 clip section（現在 ${count} 個）`)
    if (!clipNumbers.includes(n)) push(`shorts-copy.md 有未授權的 clip section #${n}`)
  }

  const manifestByNumber = new Map(manifestClips.map((clip) => [clip.n, clip]))
  for (const clip of clips) {
    const tag = `#${clip?.n ?? '缺 n'}`
    if (typeof clip?.title !== 'string' || !clip.title.trim()) push(`${tag} shorts.json title 缺失`)
    if (typeof clip?.opening_card !== 'string' || !clip.opening_card.trim()) push(`${tag} shorts.json opening_card 缺失`)

    const section = sections.find((candidate) => candidate.n === clip.n)
    if (!section) continue
    if (section.title !== clip.title) {
      push(`${tag} section title 必須 exact 等於 shorts.json title「${clip.title}」`)
    }

    const manifestClip = manifestByNumber.get(clip.n)
    if (!manifestClip) continue
    if (manifestClip.title !== clip.title) push(`${tag} manifest title 與 shorts.json title 不符`)
    const from = formatTime(manifestClip.formal_audio_window?.from_seconds)
    const to = formatTime(manifestClip.formal_audio_window?.to_seconds)
    const duration = manifestClip.expected_duration_seconds
    if (!from || !to || !Number.isFinite(duration) || duration <= 0) {
      push(`${tag} manifest formal_audio_window／expected_duration_seconds 無效`)
      continue
    }
    if (Number.isFinite(manifestClip.formal_audio_window?.final_seconds)
      && manifestClip.formal_audio_window.final_seconds !== duration) {
      push(`${tag} manifest formal_audio_window.final_seconds 與 expected_duration_seconds 不符`)
    }

    const expectedLines = [
      `- 時間：\`${from}–${to}\`（${duration} 秒）`,
      `- 開場字卡：「${clip.opening_card}」`,
      `- 封面標題：「${clip.title}」`,
    ]
    const sectionLines = section.body.split('\n').map((line) => line.trimEnd())
    for (const expectedLine of expectedLines) {
      const count = sectionLines.filter((line) => line === expectedLine).length
      if (count !== 1) push(`${tag} 必須恰有一行 exact metadata：${expectedLine}`)
    }

    const postHeadings = [...section.body.matchAll(/^### IG \/ Threads 貼文\s*$/gmu)]
    if (postHeadings.length !== 1) {
      push(`${tag} 必須恰有一個 \`### IG / Threads 貼文\`（現在 ${postHeadings.length} 個）`)
      continue
    }
    const postStart = postHeadings[0].index + postHeadings[0][0].length
    const afterHeading = section.body.slice(postStart)
    const nextHeading = afterHeading.search(/^#{2,3}\s+/mu)
    const rawPost = nextHeading === -1 ? afterHeading : afterHeading.slice(0, nextHeading)
    const cleanedPost = rawPost.replace(disclaimer, '').replace(/^\s*---\s*$/gmu, '').trim()
    if (!cleanedPost) push(`${tag} IG / Threads 貼文不得為空`)
  }
}

if (errors.length) {
  console.error(`❌ ${episode} shorts copy gate FAIL`)
  for (const error of errors) console.error(`- ${error}`)
  process.exit(1)
}

console.log(`✅ PASS: ${episode} shorts-copy.md 已對齊 ${clips.length} 支 current shorts assets`)
