#!/usr/bin/env node

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  AUDIENCE_GATE_SINCE_EPISODE,
  AudienceArtifactOperationalError,
  VOICE_05_CANDIDATE_REL,
  currentCanonicalRefs,
  detectEpisodeOutputs,
  detectHandoffTopicSignals,
  expectedHandoffArtifacts,
  findReviewDirectoryViolations,
  isFinalTranscriptArtifact,
  readBriefFile,
  readCanonicalAudienceVersion,
  readSignoffFile,
  reviewSubjectSha256,
  requiredReviewIds,
  sha256File,
  validateAudienceBrief,
  validateAudienceSignoff,
} from './lib/audience-tone-contract.mjs'
import {
  VOICE_05_SINCE_EPISODE,
  Voice05OperationalError,
  scanVoice05Candidates,
  writeVoice05CandidateManifest,
} from './lib/voice-05-contract.mjs'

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
let episodeStat = null
try {
  episodeStat = fs.lstatSync(episodeDir)
} catch (error) {
  if (error?.code !== 'ENOENT') throw error
}
if (episodeStat) {
  if (episodeStat.isSymbolicLink()) {
    console.error(`REFUSE: ${epArg.toLowerCase()} episode root 不得是 symlink；不會 follow`)
    process.exit(2)
  }
  const realEpisodeDir = fs.realpathSync(episodeDir)
  if (!inside(realPodcastDir, realEpisodeDir) || !fs.statSync(realEpisodeDir).isDirectory()) {
    console.error(`REFUSE: ${epArg.toLowerCase()} 經 symlink 解析到 podcast/ 外或不是目錄`)
    process.exit(2)
  }
}

function walkEpisodeEntries(dir, root = dir) {
  const found = []
  const entries = fs.readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name))
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    const rel = path.relative(root, full).split(path.sep).join('/')
    const stat = fs.lstatSync(full)
    found.push({ rel, isDirectory: stat.isDirectory() })
    if (stat.isDirectory()) found.push(...walkEpisodeEntries(full, root))
  }
  return found
}

function isTranscriptLikeMarker(rel) {
  const base = path.basename(rel)
  return /(?:逐字稿|transcript|字幕).*(?:\.md|\.txt)$/iu.test(base) || /\.srt$/iu.test(base)
}

function postRecordMarkers() {
  if (!fs.existsSync(episodeDir)) return []
  const markers = []
  const controlBasenames = new Set([
    'recording-binding.json',
    'audience-tone-signoff.json',
    VOICE_05_CANDIDATE_REL,
  ])
  for (const entry of walkEpisodeEntries(episodeDir)) {
    const base = path.posix.basename(entry.rel).normalize('NFKC').toLowerCase()
    if (controlBasenames.has(base)) markers.push(entry.rel)
    if (base === 'reviews') markers.push(entry.isDirectory ? `${entry.rel}/` : entry.rel)
    if (isTranscriptLikeMarker(entry.rel)) markers.push(entry.rel)
  }
  return [...new Set(markers)].sort((a, b) => a.localeCompare(b))
}

function audienceArtifactDiscoveryForInit() {
  try {
    return {
      artifacts: expectedHandoffArtifacts(episodeDir),
      detectedOutputs: detectEpisodeOutputs(episodeDir),
    }
  } catch (error) {
    if (!(error instanceof AudienceArtifactOperationalError)) throw error
    console.error(`REFUSE: audience current artifact discovery 失敗：${error.message}`)
    process.exit(1)
  }
}

if (episode >= AUDIENCE_GATE_SINCE_EPISODE && phase === 'brief' && !initSignoff) {
  const markers = postRecordMarkers()
  if (markers.length) {
    console.error(`REFUSE: --phase brief 只允許乾淨的錄音前階段；已發現 post-record marker：${markers.join('、')}。請改跑 --phase handoff；不得靠刪除單一 binding 降級。`)
    process.exit(1)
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
  template.audience_version = readCanonicalAudienceVersion(podcastDir, episode)
  template.canonical_refs = currentCanonicalRefs(podcastDir, episode)
  fs.mkdirSync(episodeDir, { recursive: true })
  fs.writeFileSync(briefPath, `${JSON.stringify(template, null, 2)}\n`)
  console.log(`INIT: ${path.relative(podcastDir, briefPath)}（不覆寫模式）`)
  if (episode >= 50) {
    console.log(`NEXT: 填完後依 thesis 寫 research／rundown／draft，再跑 node tools/check-recording-ready.mjs ${epArg.toLowerCase()}`)
  } else {
    console.log(`NEXT: 填完後跑 node tools/check-audience-tone.mjs ${epArg.toLowerCase()} --phase brief（legacy）`)
  }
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
  const reviewDirectoryViolations = findReviewDirectoryViolations(episodeDir)
  if (reviewDirectoryViolations.length) {
    for (const violation of reviewDirectoryViolations) {
      console.error(`✗ reviews/ 只允許 .md/.json review 證據，且不得藏 public artifact 或 symlink：${violation.rel}（${violation.reason}）`)
    }
    console.error('REFUSE: reviews/ 內含非 review extension、公開 artifact 或 symlink；未清除違規路徑前不建立 candidate manifest 或 signoff')
    process.exit(1)
  }
  let { artifacts, detectedOutputs } = audienceArtifactDiscoveryForInit()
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
  if (!artifacts.some((artifact) => isFinalTranscriptArtifact(artifact.rel))) {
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
  template.voice_05 = null
  let voice05CandidateCount = null
  if (episode >= VOICE_05_SINCE_EPISODE) {
    try {
      const candidateManifest = scanVoice05Candidates({ episodeDir })
      const candidatePath = writeVoice05CandidateManifest({
        episodeDir,
        manifest: candidateManifest,
        targetRel: VOICE_05_CANDIDATE_REL,
      })
      voice05CandidateCount = candidateManifest.candidates.length
      template.voice_05 = {
        candidate_manifest: {
          rel: VOICE_05_CANDIDATE_REL,
          sha256: sha256File(candidatePath),
        },
        reviewer_receipts: [],
      }
      artifacts = audienceArtifactDiscoveryForInit().artifacts
    } catch (error) {
      console.error(`REFUSE: VOICE-05 current candidate manifest 建立失敗：${error.message}`)
      process.exit(1)
    }
  }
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
  if (voice05CandidateCount !== null) {
    console.log(`VOICE-05: candidates=${voice05CandidateCount}；兩名 reviewer 各自填 structured receipt，content hit 本身不是 machine FAIL`)
  }
  console.log('REVIEW: initial 與 cross-review 原文格式見 tools/audience-tone-review.template.md')
  console.log(`NEXT: 兩名 reviewer 填完後跑 node tools/check-audience-tone.mjs ${epArg.toLowerCase()} --phase handoff`)
  process.exit(0)
}

if (phase === 'brief') {
  let voice05Summary = ''
  if (episode >= VOICE_05_SINCE_EPISODE) {
    try {
      const manifest = scanVoice05Candidates({ episodeDir })
      voice05Summary = ` · VOICE-05=REPORT candidates=${manifest.candidates.length} surfaces=${manifest.artifacts.length}`
    } catch (error) {
      if (error instanceof Voice05OperationalError && error.message === '找不到可掃描的公開文字 artifact') {
        voice05Summary = ' · VOICE-05=DEFERRED(no-scannable-artifact)'
      } else {
        console.error(`VOICE-05 BRIEF SCAN ERROR: ${error.message}`)
        process.exit(2)
      }
    }
  }
  console.log(`PASS: EP${episode} audience brief preflight${voice05Summary}`)
  console.log(`  brief_sha256=${sha256File(briefPath)}`)
  console.log('  NOTE: VOICE-05 只回報 current candidate 數；命中不判紅，也不代表語意裁決。')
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
if (handoff.voice05CandidateCount !== undefined) {
  console.log(`  voice05_candidates=${handoff.voice05CandidateCount}`)
}
console.log('  NOTE: 此 PASS 證明 brief／成品 hash／雙 reviewer／逐項 anchor 完整；不代表機器判定文案自然。')
