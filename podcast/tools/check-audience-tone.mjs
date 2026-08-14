#!/usr/bin/env node

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  AUDIENCE_GATE_SINCE_EPISODE,
  currentCanonicalRefs,
  detectEpisodeOutputs,
  detectHandoffTopicSignals,
  expectedHandoffArtifacts,
  readBriefFile,
  readCanonicalAudienceVersion,
  readSignoffFile,
  reviewSubjectSha256,
  requiredReviewIds,
  sha256File,
  validateAudienceBrief,
  validateAudienceSignoff,
} from './lib/audience-tone-contract.mjs'

const args = process.argv.slice(2)
const epArg = args.shift()
let phase = 'brief'
let initBrief = false
let initSignoff = false
let podcastDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
let valid = Boolean(epArg && /^ep\d+$/i.test(epArg))

for (let i = 0; i < args.length; i += 1) {
  if (args[i] === '--phase' && ['brief', 'handoff'].includes(args[i + 1])) phase = args[++i]
  else if (args[i] === '--podcast-dir' && args[i + 1]) podcastDir = path.resolve(args[++i])
  else if (args[i] === '--init-brief') initBrief = true
  else if (args[i] === '--init-signoff') initSignoff = true
  else valid = false
}

if (!valid || (initBrief && initSignoff)) {
  console.error('用法：node tools/check-audience-tone.mjs ep46 [--init-brief|--init-signoff] [--phase brief|handoff] [--podcast-dir <path>]')
  process.exit(2)
}

const episode = Number(epArg.replace(/\D/g, ''))
const episodeDir = path.join(podcastDir, epArg.toLowerCase())
const briefPath = path.join(episodeDir, 'audience-brief.json')
const signoffPath = path.join(episodeDir, 'audience-tone-signoff.json')
const inside = (root, target) => {
  const rel = path.relative(root, target)
  return rel === '' || (!rel.startsWith(`..${path.sep}`) && rel !== '..' && !path.isAbsolute(rel))
}
if (!fs.existsSync(podcastDir) || !fs.statSync(podcastDir).isDirectory()) {
  console.error(`REFUSE: podcast 目錄不存在或不是目錄：${podcastDir}`)
  process.exit(2)
}
const realPodcastDir = fs.realpathSync(podcastDir)
if (fs.existsSync(episodeDir)) {
  const realEpisodeDir = fs.realpathSync(episodeDir)
  if (!inside(realPodcastDir, realEpisodeDir) || !fs.statSync(realEpisodeDir).isDirectory()) {
    console.error(`REFUSE: ${epArg.toLowerCase()} 經 symlink 解析到 podcast/ 外或不是目錄`)
    process.exit(2)
  }
}

if (initBrief) {
  if (fs.existsSync(briefPath)) {
    console.error(`REFUSE: ${path.relative(podcastDir, briefPath)} 已存在；--init-brief 不覆寫`)
    process.exit(1)
  }
  const template = JSON.parse(
    fs.readFileSync(path.join(podcastDir, 'tools', 'audience-brief.template.json'), 'utf8'),
  )
  template.episode = `EP${episode}`
  template.audience_version = readCanonicalAudienceVersion(podcastDir)
  template.canonical_refs = currentCanonicalRefs(podcastDir)
  fs.mkdirSync(episodeDir, { recursive: true })
  fs.writeFileSync(briefPath, `${JSON.stringify(template, null, 2)}\n`)
  console.log(`INIT: ${path.relative(podcastDir, briefPath)}（不覆寫模式）`)
  console.log(`NEXT: 填完後跑 node tools/check-audience-tone.mjs ${epArg.toLowerCase()} --phase brief`)
  process.exit(0)
}

if (episode < AUDIENCE_GATE_SINCE_EPISODE) {
  console.log(`PASS: EP${episode} 早於 audience/tone gate 生效集數 EP${AUDIENCE_GATE_SINCE_EPISODE}（legacy N/A；不回溯判紅）`)
  process.exit(0)
}

let brief
try {
  brief = readBriefFile(episodeDir)
} catch (error) {
  console.error(`✗ ${error.message}`)
  process.exit(1)
}
const briefResult = validateAudienceBrief(brief, { expectedEpisode: episode, podcastDir })
if (!briefResult.ok) {
  for (const error of briefResult.errors) console.error(`✗ ${error}`)
  console.error(`FAIL: EP${episode} audience brief 未過（${briefResult.errors.length} 項）`)
  process.exit(1)
}

if (initSignoff) {
  if (fs.existsSync(signoffPath)) {
    console.error(`REFUSE: ${path.relative(podcastDir, signoffPath)} 已存在；--init-signoff 不覆寫`)
    process.exit(1)
  }
  const artifacts = expectedHandoffArtifacts(episodeDir)
  const detectedOutputs = detectEpisodeOutputs(episodeDir)
  const plannedOutputs = new Set(brief.planned_outputs)
  const undeclaredOutputs = detectedOutputs.filter((output) => !plannedOutputs.has(output))
  if (undeclaredOutputs.length) {
    console.error(`REFUSE: 已產出 ${undeclaredOutputs.join('、')}，但 audience-brief.json 的 planned_outputs 未宣告；先修 brief 並重跑 --phase brief`)
    process.exit(1)
  }
  for (const rel of ['draft.md', 'title-and-description.md', 'recording-binding.json']) {
    if (!artifacts.some((artifact) => artifact.rel === rel)) {
      console.error(`REFUSE: 缺 ${epArg.toLowerCase()}/${rel}，不能建立 handoff 簽核`)
      process.exit(1)
    }
  }
  if (!artifacts.some((artifact) => /逐字稿.*\.(?:md|txt)$/i.test(artifact.rel) || /\.srt$/i.test(artifact.rel))) {
    console.error(`REFUSE: ${epArg.toLowerCase()} 缺最終逐字稿或 SRT，不能建立 handoff 簽核`)
    process.exit(1)
  }
  const detectedTopics = detectHandoffTopicSignals(artifacts, episodeDir)
  if (detectedTopics.performance && brief.conditional_topics.performance.applies !== true) {
    console.error('REFUSE: current 成品已有績效／追蹤報酬命題，但 brief 的 performance.applies=false')
    process.exit(1)
  }
  if (detectedTopics.valuation && brief.conditional_topics.valuation.applies !== true) {
    console.error('REFUSE: current 成品已有估值／便宜貴命題，但 brief 的 valuation.applies=false')
    process.exit(1)
  }
  const template = JSON.parse(
    fs.readFileSync(path.join(podcastDir, 'tools', 'audience-tone-signoff.template.json'), 'utf8'),
  )
  template.episode = `EP${episode}`
  template.brief_sha256 = sha256File(briefPath)
  template.artifacts = artifacts
  const reviewIds = requiredReviewIds(brief, detectedOutputs, detectedTopics)
  template.review_subject_sha256 = reviewSubjectSha256({
    briefSha256: template.brief_sha256,
    artifacts,
    requiredIds: reviewIds,
  })
  template.checks = reviewIds.map((id) => ({
    id,
    decision: 'pending',
    finding: '__FILL__',
    anchors: [],
  }))
  fs.writeFileSync(signoffPath, `${JSON.stringify(template, null, 2)}\n`)
  console.log(`INIT: ${path.relative(podcastDir, signoffPath)}（綁 ${artifacts.length} 份 current artifacts）`)
  console.log('REVIEW: initial 與 cross-review 原文格式見 tools/audience-tone-review.template.md')
  console.log(`NEXT: 兩名 reviewer 填完後跑 node tools/check-audience-tone.mjs ${epArg.toLowerCase()} --phase handoff`)
  process.exit(0)
}

if (phase === 'brief') {
  console.log(`PASS: EP${episode} audience brief preflight`)
  console.log(`  brief_sha256=${sha256File(briefPath)}`)
  console.log('  NOTE: 只證 schema／canonical 指紋／必填欄位完整，不是文案品質判定。')
  process.exit(0)
}

let signoff
try {
  signoff = readSignoffFile(episodeDir)
} catch (error) {
  console.error(`✗ ${error.message}`)
  process.exit(1)
}
const handoff = validateAudienceSignoff(signoff, {
  brief,
  expectedEpisode: episode,
  episodeDir,
  podcastDir,
})
if (!handoff.ok) {
  for (const error of handoff.errors) console.error(`✗ ${error}`)
  console.error(`FAIL: EP${episode} audience/tone handoff 未過（${handoff.errors.length} 項）`)
  process.exit(1)
}

console.log(`PASS: EP${episode} audience/tone receipt integrity`)
console.log(`  outputs=${handoff.detectedOutputs.join(',')} · review_gates=${handoff.requiredIds.join(',')}`)
console.log('  NOTE: 此 PASS 證明 brief／成品 hash／雙 reviewer／逐項 anchor 完整；不代表機器判定文案自然。')
