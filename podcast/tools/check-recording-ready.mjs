#!/usr/bin/env node

import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

import { loadEpisodeContract } from './lib/episode-contract.mjs'

const THIS_FILE = fileURLToPath(import.meta.url)
const DEFAULT_PODCAST_DIR = path.resolve(path.dirname(THIS_FILE), '..')

const REQUIRED_AUTHORING_FILES = Object.freeze([
  { rel: 'audience-brief.json', kind: 'json' },
  { rel: 'research.md', kind: 'text' },
  { rel: 'rundown.md', kind: 'text' },
  { rel: 'draft.md', kind: 'text' },
  { rel: 'title-and-description.md', kind: 'text' },
  { rel: 'insight-spine.json', kind: 'json' },
])

const RECORDING_PRODUCERS = Object.freeze({
  wed: Object.freeze(['recordingMarketPack']),
  fri: Object.freeze(['recordingMarketPack', 'revealScan', 'revealDaily', 'verdicts']),
})

const RECORDING_CANONICAL_FILES = Object.freeze({
  recordingMarketPack: Object.freeze(['recording-market-pack.json']),
  revealScan: Object.freeze(['reveal-scan-contract.json']),
  revealDaily: Object.freeze(['reveal-daily.json']),
  verdicts: Object.freeze(['verdicts.computed.json']),
})

function usage() {
  return '用法：node tools/check-recording-ready.mjs ep<N> [--podcast-dir path]'
}

function parseArgs(argv) {
  const args = [...argv]
  const episodeArgs = args.filter((value) => /^ep\d+$/i.test(value))
  const podcastDirIndex = args.indexOf('--podcast-dir')
  const podcastDir = podcastDirIndex === -1 ? DEFAULT_PODCAST_DIR : args[podcastDirIndex + 1]
  const allowedIndexes = new Set(episodeArgs.length === 1 ? [args.indexOf(episodeArgs[0])] : [])
  if (podcastDirIndex !== -1) {
    allowedIndexes.add(podcastDirIndex)
    allowedIndexes.add(podcastDirIndex + 1)
  }
  const unknown = args.filter((_, index) => !allowedIndexes.has(index))
  if (
    episodeArgs.length !== 1
    || !podcastDir
    || args.filter((value) => value === '--podcast-dir').length > 1
    || unknown.length
  ) {
    throw new Error(usage())
  }
  return {
    episodeArg: episodeArgs[0].toLowerCase(),
    podcastDir: path.resolve(podcastDir),
  }
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function inspectRequiredFile(file, { rel, kind }) {
  if (!fs.existsSync(file)) return `缺 ${rel}`
  let stat
  try {
    stat = fs.statSync(file)
  } catch (error) {
    return `${rel} 無法讀取：${error.message}`
  }
  if (!stat.isFile()) return `${rel} 不是一般檔案`
  let source
  try {
    source = fs.readFileSync(file, 'utf8')
  } catch (error) {
    return `${rel} 無法讀取：${error.message}`
  }
  if (!source.trim()) return `${rel} 是空檔`
  if (kind !== 'json') return null
  try {
    if (!isPlainObject(JSON.parse(source))) return `${rel} 根節點必須是 object`
  } catch (error) {
    return `${rel} JSON 解析失敗：${error.message}`
  }
  return null
}

function inspectDraftSegments(contract, episodeDir) {
  let draft
  try {
    draft = fs.readFileSync(path.join(episodeDir, 'draft.md'), 'utf8')
  } catch {
    return []
  }
  const issues = []
  let cursor = 0
  for (const segment of [...contract.type.segment_roles].sort((a, b) => a.n - b.n)) {
    const offsets = segment.heading_lint_any_of
      .map((token) => draft.indexOf(token, cursor))
      .filter((offset) => offset >= 0)
    if (offsets.length === 0) {
      issues.push(
        `draft.md 第${segment.n}段缺 canonical heading token：${segment.heading_lint_any_of.join('／')}`,
      )
      continue
    }
    cursor = Math.min(...offsets) + 1
  }
  return issues
}

function safeArtifactPath(episodeDir, rel) {
  if (typeof rel !== 'string' || !rel || /[*?\[\]]/.test(rel)) {
    throw new Error(`canonical_files 只能是明確檔名，收到「${String(rel)}」`)
  }
  const resolved = path.resolve(episodeDir, rel)
  if (resolved !== episodeDir && !resolved.startsWith(`${episodeDir}${path.sep}`)) {
    throw new Error(`canonical_files 逃出本集目錄：「${rel}」`)
  }
  return resolved
}

function commandForProducer(id, { episodeArg, episodeDir, podcastDir }) {
  const tool = (name) => path.join(podcastDir, 'tools', name)
  switch (id) {
    case 'recordingMarketPack':
      return [[
        tool('check-market-pack.mjs'),
        '--pack',
        path.join(episodeDir, 'recording-market-pack.json'),
        '--profile',
        'recording',
      ]]
    case 'revealScan':
      return [[tool('collect-reveal-scan.mjs'), episodeArg, '--check']]
    case 'revealDaily':
      return [[tool('check-reveal-daily.mjs'), episodeArg]]
    case 'verdicts':
      return [
        [tool('compute-verdicts.mjs'), episodeArg, '--verify'],
        [tool('check-scoring-population.mjs'), `${episodeArg}/scoring-population.json`],
      ]
    default:
      throw new Error(`沒有錄音 producer checker：${id}`)
  }
}

function commandsForAuthoring({ episodeArg, episodeDir, podcastDir }) {
  const tool = (name) => path.join(podcastDir, 'tools', name)
  return [
    [tool('check-audience-tone.mjs'), episodeArg, '--phase', 'brief'],
    [tool('lint-deliverable.mjs'), path.join(episodeDir, 'draft.md')],
    [tool('lint-deliverable.mjs'), path.join(episodeDir, 'title-and-description.md')],
  ]
}

function conciseDiagnostic(result) {
  const text = [result.stderr, result.stdout]
    .filter(Boolean)
    .join('\n')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  const preferred = text.find((line) => /BLOCK|❌|錯誤|失敗|缺/u.test(line)) ?? text.at(-1)
  return String(preferred ?? result.error?.message ?? 'checker 無診斷').slice(0, 500)
}

function runNodeTool(command, { podcastDir, timeoutMs = 30_000 } = {}) {
  const [script, ...args] = command
  if (!fs.existsSync(script)) {
    return { ok: false, exitCode: null, diagnostic: `缺 checker ${path.relative(podcastDir, script)}` }
  }
  const child = spawnSync(process.execPath, [script, ...args], {
    cwd: podcastDir,
    encoding: 'utf8',
    timeout: timeoutMs,
    maxBuffer: 8 * 1024 * 1024,
  })
  return {
    ok: child.status === 0,
    exitCode: child.status,
    diagnostic: conciseDiagnostic(child),
  }
}

function inspectProducerJson(file, id, episodeArg, episodeNumber) {
  const rel = path.basename(file)
  const baseProblem = inspectRequiredFile(file, { rel, kind: 'json' })
  if (baseProblem) return `${id}: ${baseProblem}`
  const value = JSON.parse(fs.readFileSync(file, 'utf8'))
  if (id === 'recordingMarketPack' && value.episode !== episodeNumber) {
    return `${id}: ${rel}.episode=${String(value.episode)}，應為 ${episodeNumber}`
  }
  if (['revealDaily', 'verdicts'].includes(id) && value.episode !== episodeArg) {
    return `${id}: ${rel}.episode=${String(value.episode)}，應為 ${episodeArg}`
  }
  return null
}

function inspectProducer({ definition, id, episodeArg, episodeDir, episodeNumber, podcastDir }) {
  const issues = []
  for (const rel of definition.canonical_files) {
    let file
    try {
      file = safeArtifactPath(episodeDir, rel)
    } catch (error) {
      issues.push(`${id}: ${error.message}`)
      continue
    }
    const problem = inspectProducerJson(file, id, episodeArg, episodeNumber)
    if (problem) issues.push(problem)
  }

  if (id === 'recordingMarketPack' && fs.existsSync(path.join(episodeDir, 'recording-market-pack.draft.json'))) {
    issues.push('recordingMarketPack: recording-market-pack.draft.json 仍存在，current producer state 不是 canonical')
  }
  if (issues.length) return issues

  for (const command of commandForProducer(id, { episodeArg, episodeDir, podcastDir })) {
    const result = runNodeTool(command, { podcastDir })
    if (!result.ok) {
      const label = path.basename(command[0])
      issues.push(`${id}: ${label} 未通過（exit ${String(result.exitCode)}）：${result.diagnostic}`)
    }
  }
  return issues
}

function recordingFreshnessContract(file, contract) {
  try {
    const pack = JSON.parse(fs.readFileSync(file, 'utf8'))
    const freshness = pack.extensions?.recording_freshness
    const fetchedDate = String(pack.fetched_at ?? '').slice(0, 10)
    if (fetchedDate !== contract.registry.air_date) {
      return {
        issue: `recordingMarketPack: fetched_at 必須屬於本集錄音日 ${contract.registry.air_date}，收到 ${String(pack.fetched_at ?? '缺')}；禁止沿用同集較早 pack`,
        review: null,
      }
    }
    const priceAsOf = String(freshness?.price_as_of ?? '')
    if (contract.registry.exception === null && priceAsOf !== contract.registry.air_date) {
      return {
        issue: `recordingMarketPack: 無 exception 時 price_as_of 必須等於 air_date ${contract.registry.air_date}，收到 ${priceAsOf || '缺'}`,
        review: null,
      }
    }
    if (contract.registry.exception !== null) {
      const airMs = Date.parse(`${contract.registry.air_date}T00:00:00Z`)
      const priceMs = Date.parse(`${priceAsOf}T00:00:00Z`)
      const lagDays = (airMs - priceMs) / 86_400_000
      if (!Number.isInteger(lagDays) || lagDays < 0 || lagDays > 3) {
        return {
          issue: `recordingMarketPack: exception 集的 price_as_of 必須在 air_date 前 0–3 日，收到 ${priceAsOf || '缺'}（air_date=${contract.registry.air_date}）`,
          review: null,
        }
      }
    }
    if (freshness?.is_fallback !== true) return { issue: null, review: null }
    return { issue: null, review: [
      'recordingMarketPack: 法人資料尚未發布，錄音前須由主持人確認分層 as-of',
      `price_as_of=${String(freshness.price_as_of ?? '缺')}`,
      `institutional_as_of=${String(freshness.institutional_as_of ?? '缺')}`,
      `reason=${String(freshness.fallback_reason ?? '缺')}`,
    ].join('；') }
  } catch {
    return { issue: null, review: null }
  }
}

function checkInsight({ episodeArg, podcastDir }) {
  const command = [
    path.join(podcastDir, 'tools', 'check-insight-spine.mjs'),
    episodeArg,
    '--podcast-dir',
    podcastDir,
  ]
  const result = runNodeTool(command, { podcastDir })
  if (result.exitCode === 0) return { status: 'PASS', diagnostic: result.diagnostic }
  if (result.exitCode === 3) return { status: 'REVISE', diagnostic: result.diagnostic }
  return { status: 'BLOCKED', diagnostic: result.diagnostic }
}

export function checkRecordingReady({ episodeArg, podcastDir = DEFAULT_PODCAST_DIR }) {
  const root = path.resolve(podcastDir)
  let contract
  try {
    contract = loadEpisodeContract({ podcastDir: root, episodeArg })
  } catch (error) {
    return {
      status: 'BLOCKED',
      exitCode: 1,
      episodeArg,
      slotType: null,
      issues: [`episode contract：${error.message}`],
      reviewReasons: [],
    }
  }

  const episodeDir = path.join(root, contract.episodeArg)
  const issues = []
  const reviewReasons = []
  for (const descriptor of REQUIRED_AUTHORING_FILES) {
    const problem = inspectRequiredFile(path.join(episodeDir, descriptor.rel), descriptor)
    if (problem) issues.push(problem)
  }
  issues.push(...inspectDraftSegments(contract, episodeDir))

  for (const command of commandsForAuthoring({
    episodeArg: contract.episodeArg,
    episodeDir,
    podcastDir: root,
  })) {
    const result = runNodeTool(command, { podcastDir: root })
    if (!result.ok) {
      issues.push(
        `authoring: ${path.basename(command[0])} 未通過（exit ${String(result.exitCode)}）：${result.diagnostic}`,
      )
    }
  }

  const producerIds = RECORDING_PRODUCERS[contract.slotType]
  if (!producerIds) {
    issues.push(`未知錄音集型：${contract.slotType}`)
  } else {
    const definitions = new Map(contract.type.producer_artifacts.map((item) => [item.id, item]))
    for (const id of producerIds) {
      const definition = definitions.get(id)
      if (!definition) {
        issues.push(`episode-types ${contract.slotType} 缺 recording producer ${id}`)
        continue
      }
      if (definition.lane !== 'recording') {
        issues.push(`episode-types ${contract.slotType}.${id}.lane 必須是 recording，收到 ${String(definition.lane)}`)
        continue
      }
      const expectedFiles = RECORDING_CANONICAL_FILES[id]
      if (!expectedFiles || JSON.stringify(definition.canonical_files) !== JSON.stringify(expectedFiles)) {
        issues.push(
          `episode-types ${contract.slotType}.${id}.canonical_files 必須 exact ${JSON.stringify(expectedFiles ?? [])}，收到 ${JSON.stringify(definition.canonical_files)}`,
        )
        continue
      }
      const producerIssues = inspectProducer({
        definition,
        id,
        episodeArg: contract.episodeArg,
        episodeDir,
        episodeNumber: contract.episode,
        podcastDir: root,
      })
      issues.push(...producerIssues)
      if (id === 'recordingMarketPack' && producerIssues.length === 0) {
        const freshness = recordingFreshnessContract(
          path.join(episodeDir, 'recording-market-pack.json'),
          contract,
        )
        if (freshness.issue) issues.push(freshness.issue)
        if (freshness.review) reviewReasons.push(freshness.review)
      }
    }
  }

  if (!issues.some((issue) => issue.startsWith('缺 insight-spine.json') || issue.includes('insight-spine.json JSON'))) {
    const insight = checkInsight({ episodeArg: contract.episodeArg, podcastDir: root })
    if (insight.status === 'BLOCKED') issues.push(`insightSpine: ${insight.diagnostic}`)
    if (insight.status === 'REVISE') reviewReasons.push(`insightSpine: ${insight.diagnostic}`)
  }

  const status = issues.length ? 'BLOCKED' : reviewReasons.length ? 'REVIEW_REQUIRED' : 'READY'
  return {
    status,
    exitCode: status === 'READY' ? 0 : status === 'REVIEW_REQUIRED' ? 3 : 1,
    episodeArg: contract.episodeArg,
    slotType: contract.slotType,
    issues,
    reviewReasons,
  }
}

function printResult(result) {
  const label = `${String(result.episodeArg ?? 'unknown').toUpperCase()}${result.slotType ? ` slot=${result.slotType}` : ''}`
  console.log(`${result.status} ${label}`)
  for (const issue of result.issues) console.log(`  BLOCK: ${issue}`)
  for (const reason of result.reviewReasons) console.log(`  REVIEW: ${reason}`)
  if (result.status === 'READY') {
    console.log('  錄音 critical path 已齊；圖卡、shorts、錄音後逐字稿與發布簽核不在本 gate。')
  }
}

export function main(argv = process.argv.slice(2)) {
  let options
  try {
    options = parseArgs(argv)
  } catch (error) {
    console.error(error.message)
    return 2
  }
  const result = checkRecordingReady(options)
  printResult(result)
  return result.exitCode
}

if (process.argv[1] && path.resolve(process.argv[1]) === THIS_FILE) {
  process.exitCode = main()
}
