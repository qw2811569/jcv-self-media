#!/usr/bin/env node

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'

import { loadEpisodeContract } from './lib/episode-contract.mjs'
import {
  RECEIPT_FILE,
  LEGACY_RECEIPT_SCHEMA_VERSION,
  RECEIPT_SCHEMA_VERSION,
  canonicalArtifactPathMatches,
  resolveArtifactFiles,
  sha256File,
} from './lib/production-receipt.mjs'

export const VERIFY_LANES = ['all', 'recording']

// Asia/Taipei 自 1979 起固定 UTC+8、無 DST；用固定位移換算，不吃 process TZ 也不看 wallclock。
const TAIPEI_OFFSET_MS = 8 * 60 * 60 * 1000
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/

function fail(message) {
  throw new Error(message)
}

function closedObject(value, label, allowed) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(`${label} 必須是 object`)
  const unknown = Object.keys(value).filter((key) => !allowed.includes(key))
  if (unknown.length) fail(`${label} 有 schema 未宣告欄位：${unknown.join('、')}`)
  for (const key of allowed) {
    if (!Object.hasOwn(value, key)) fail(`${label} 缺必要欄位 ${key}`)
  }
}

function string(value, label) {
  if (typeof value !== 'string' || !value) fail(`${label} 必須是非空字串`)
}

function stringArray(value, label) {
  if (!Array.isArray(value)) fail(`${label} 必須是陣列`)
  value.forEach((item, index) => string(item, `${label}[${index}]`))
}

function validateReceiptSchema(receipt) {
  if (!receipt || typeof receipt !== 'object' || Array.isArray(receipt)) {
    fail('production receipt 必須是 object')
  }
  const legacy = receipt.schema_version === LEGACY_RECEIPT_SCHEMA_VERSION
  const current = receipt.schema_version === RECEIPT_SCHEMA_VERSION
  if (!legacy && !current) {
    fail(`schema_version 必須是 ${RECEIPT_SCHEMA_VERSION} 或 legacy ${LEGACY_RECEIPT_SCHEMA_VERSION}`)
  }
  const commonRootFields = [
    'schema_version', 'episode', 'slot_type', 'started_at', 'completed_at', 'node',
    'runner', 'contract', 'disposition', 'ran', 'failures', 'artifacts',
  ]
  const rootFields = current
    ? [...commonRootFields, 'requested_lane', 'recording_data_status', 'release_data_status']
    : commonRootFields
  closedObject(receipt, 'production receipt', rootFields)
  for (const field of ['episode', 'slot_type', 'started_at', 'completed_at', 'disposition']) {
    string(receipt[field], `production receipt.${field}`)
  }
  if (current) {
    for (const field of ['requested_lane', 'recording_data_status', 'release_data_status']) {
      string(receipt[field], `production receipt.${field}`)
    }
    if (!['recording', 'release', 'all'].includes(receipt.requested_lane)) {
      fail(`production receipt.requested_lane 不合法：${receipt.requested_lane}`)
    }
    for (const field of ['recording_data_status', 'release_data_status']) {
      if (!['READY', 'BLOCKED', 'INCOMPLETE'].includes(receipt[field])) {
        fail(`production receipt.${field} 不合法：${receipt[field]}`)
      }
    }
  }
  closedObject(receipt.node, 'production receipt.node', ['exec_path', 'version'])
  string(receipt.node.exec_path, 'production receipt.node.exec_path')
  string(receipt.node.version, 'production receipt.node.version')
  closedObject(receipt.runner, 'production receipt.runner', ['path', 'sha256'])
  string(receipt.runner.path, 'production receipt.runner.path')
  string(receipt.runner.sha256, 'production receipt.runner.sha256')
  closedObject(receipt.contract, 'production receipt.contract', [
    'episode_types_sha256', 'episode_registry_sha256',
  ])
  string(receipt.contract.episode_types_sha256, 'production receipt.contract.episode_types_sha256')
  string(receipt.contract.episode_registry_sha256, 'production receipt.contract.episode_registry_sha256')
  stringArray(receipt.ran, 'production receipt.ran')
  if (!Array.isArray(receipt.failures)) fail('production receipt.failures 必須是陣列')
  for (const [index, failure] of receipt.failures.entries()) {
    const fields = current
      ? ['step', 'lane', 'gate', 'command', 'exitCode', 'error']
      : ['step', 'gate', 'command', 'exitCode', 'error']
    closedObject(failure, `production receipt.failures[${index}]`, fields)
    if (current && !['recording', 'release'].includes(failure.lane)) {
      fail(`production receipt.failures[${index}].lane 不合法：${failure.lane}`)
    }
  }
  if (!Array.isArray(receipt.artifacts)) fail('production receipt.artifacts 必須是陣列')
  for (const [index, artifact] of receipt.artifacts.entries()) {
    const label = `production receipt.artifacts[${index}]`
    const fields = current
      ? ['id', 'lane', 'state', 'patterns', 'files']
      : ['id', 'state', 'patterns', 'files']
    closedObject(artifact, label, fields)
    string(artifact.id, `${label}.id`)
    if (current && !['recording', 'release'].includes(artifact.lane)) {
      fail(`${label}.lane 不合法：${artifact.lane}`)
    }
    string(artifact.state, `${label}.state`)
    stringArray(artifact.patterns, `${label}.patterns`)
    if (!Array.isArray(artifact.files)) fail(`${label}.files 必須是陣列`)
    for (const [fileIndex, file] of artifact.files.entries()) {
      closedObject(file, `${label}.files[${fileIndex}]`, ['path', 'sha256'])
      string(file.path, `${label}.files[${fileIndex}].path`)
      string(file.sha256, `${label}.files[${fileIndex}].sha256`)
    }
  }
}

function verifyExactFiles(receiptArtifact, expectedFiles) {
  const actualByPath = new Map(receiptArtifact.files.map((file) => [file.path, file.sha256]))
  const expectedByPath = new Map(expectedFiles.map((file) => [file.path, file.sha256]))
  if (actualByPath.size !== receiptArtifact.files.length) {
    fail(`${receiptArtifact.id} receipt files 路徑不得重複`)
  }
  for (const [file, expectedSha] of expectedByPath) {
    if (!actualByPath.has(file)) fail(`${receiptArtifact.id} receipt 缺檔 ${file}`)
    if (actualByPath.get(file) !== expectedSha) fail(`${file} sha256 不一致`)
  }
  for (const file of actualByPath.keys()) {
    if (!expectedByPath.has(file)) fail(`${receiptArtifact.id} receipt 多出非 canonical 檔案 ${file}`)
  }
}

function instantMs(value, label) {
  if (!ISO_INSTANT.test(value)) fail(`${label} 必須是帶時區的 ISO 時間戳，收到 ${value}`)
  const ms = Date.parse(value)
  if (!Number.isFinite(ms)) fail(`${label} 不是有效時間：${value}`)
  return ms
}

function taipeiDate(ms) {
  return new Date(ms + TAIPEI_OFFSET_MS).toISOString().slice(0, 10)
}

// 明示 recording 驗收的 envelope：只在 lane==='recording' 跑，不改動預設全量 release 驗證。
function verifyRecordingEnvelope(receipt, contract) {
  if (receipt.schema_version !== RECEIPT_SCHEMA_VERSION) {
    fail(`recording lane 驗收必須是 ${RECEIPT_SCHEMA_VERSION}，收到 ${receipt.schema_version}`)
  }
  if (!['recording', 'all'].includes(receipt.requested_lane)) {
    fail(`recording lane 驗收不接受 requested_lane=${receipt.requested_lane}`)
  }
  if (receipt.recording_data_status !== 'READY') {
    fail(`recording_data_status 必須是 READY，收到 ${receipt.recording_data_status}`)
  }
  const recordingFailures = receipt.failures.filter((failure) => failure.lane === 'recording')
  if (recordingFailures.length) {
    fail(`recording lane 有 failure：${recordingFailures.map((failure) => failure.gate).join('、')}`)
  }
  if (!receipt.ran.length) fail('recording lane 驗收不接受 ran 為空的 receipt')
  const startedMs = instantMs(receipt.started_at, 'production receipt.started_at')
  const completedMs = instantMs(receipt.completed_at, 'production receipt.completed_at')
  if (startedMs > completedMs) {
    fail(`started_at ${receipt.started_at} 晚於 completed_at ${receipt.completed_at}`)
  }
  const airDate = contract.registry.air_date
  for (const field of ['started_at', 'completed_at']) {
    const actual = taipeiDate(field === 'started_at' ? startedMs : completedMs)
    if (actual !== airDate) {
      fail(`${field} 的台北日期 ${actual} 不是本集 air_date ${airDate}`)
    }
  }
}

export function verifyProductionReceipt({ podcastDir, episodeArg, lane = 'all' }) {
  if (!VERIFY_LANES.includes(lane)) fail(`lane 只能是 ${VERIFY_LANES.join('、')}，收到 ${lane}`)
  const contract = loadEpisodeContract({ podcastDir, episodeArg })
  const receiptPath = path.join(podcastDir, contract.episodeArg, RECEIPT_FILE)
  if (!fs.existsSync(receiptPath)) fail(`缺 ${contract.episodeArg}/${RECEIPT_FILE}`)
  let receipt
  try {
    receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
  } catch (error) {
    fail(`${contract.episodeArg}/${RECEIPT_FILE} JSON 解析失敗：${error.message}`)
  }
  validateReceiptSchema(receipt)
  if (receipt.episode !== contract.episodeArg) fail(`episode 不一致：${receipt.episode}`)
  if (receipt.slot_type !== contract.slotType) fail(`slot_type 不一致：${receipt.slot_type}`)
  if (receipt.disposition !== 'REVIEW_REQUIRED') {
    fail(`disposition 必須是 REVIEW_REQUIRED，收到 ${receipt.disposition}`)
  }
  const nodeMajor = Number(receipt.node.version.match(/^v(\d+)/)?.[1])
  if (!Number.isInteger(nodeMajor) || nodeMajor < 22) fail(`receipt Node 必須 >=22，收到 ${receipt.node.version}`)
  if (receipt.runner.path !== 'tools/run-slot.mjs') fail(`runner.path 必須是 tools/run-slot.mjs`)
  const runnerPath = path.join(podcastDir, receipt.runner.path)
  if (!fs.existsSync(runnerPath)) fail('canonical runner tools/run-slot.mjs 不存在')
  if (receipt.runner.sha256 !== sha256File(runnerPath)) fail('runner.sha256 不一致')
  if (receipt.contract.episode_types_sha256 !== contract.sources.episodeTypes.sha256) {
    fail('episode_types_sha256 不一致')
  }
  if (receipt.contract.episode_registry_sha256 !== contract.sources.episodeRegistry.sha256) {
    fail('episode_registry_sha256 不一致' + (lane === 'recording'
      ? '；recording 接續只適用同一版本的當前集，請由操作者確認交接版本，不得改寫 receipt 或回填日期'
      : ''))
  }
  const expectedArtifacts = contract.type.producer_artifacts
  if (!isDeepStrictEqual(receipt.artifacts.map((artifact) => artifact.id), expectedArtifacts.map((artifact) => artifact.id))) {
    fail('artifact id/order 必須與 canonical episode type exact equality')
  }
  // 驗收集合一律由 canonical episode type 的 lane 決定，永不讀 receipt 自報的 lane。
  const verifiedIds = new Set(
    (lane === 'all'
      ? expectedArtifacts
      : expectedArtifacts.filter((artifact) => artifact.lane === lane)
    ).map((artifact) => artifact.id),
  )
  if (!verifiedIds.size) {
    fail(`${contract.slotType} 的 canonical episode type 沒有 ${lane} lane artifact，不得空集合 PASS`)
  }
  if (lane === 'recording') verifyRecordingEnvelope(receipt, contract)
  for (const artifact of expectedArtifacts) {
    const actual = receipt.artifacts.find((candidate) => candidate.id === artifact.id)
    if (receipt.schema_version === RECEIPT_SCHEMA_VERSION && actual.lane !== artifact.lane) {
      fail(`${artifact.id} lane 必須是 ${artifact.lane}，收到 ${actual.lane}`)
    }
    const verified = verifiedIds.has(artifact.id)
    if (verified && actual.state !== 'canonical') {
      fail(`${artifact.id} state 必須是 canonical，收到 ${actual.state}`)
    }
    if (JSON.stringify(actual.patterns) !== JSON.stringify(artifact.canonical_files)) {
      fail(`${artifact.id} patterns 必須與 canonical episode type exact equality`)
    }
    if (!verified) continue
    const expectedFiles = resolveArtifactFiles(podcastDir, contract, artifact)
    for (const pattern of artifact.canonical_files) {
      const episodePrefix = `${contract.episodeArg}/`
      if (!expectedFiles.some((file) => (
        file.path.startsWith(episodePrefix) &&
        canonicalArtifactPathMatches(pattern, contract.episode, file.path.slice(episodePrefix.length))
      ))) {
        fail(`${artifact.id} canonical pattern 沒有檔案：${pattern}`)
      }
    }
    verifyExactFiles(actual, expectedFiles)
  }
  return { receipt, contract, lane, verifiedArtifactIds: [...verifiedIds] }
}

const USAGE = '用法：node tools/check-production-receipt.mjs ep<N> [--podcast-dir <path>] ' +
  '[--lane all|recording]（預設 all）'

function parseCli(argv) {
  const episodeArg = argv[0]
  if (!episodeArg || episodeArg.startsWith('--')) fail(USAGE)
  const valueFlags = { '--podcast-dir': 'podcastDir', '--lane': 'lane' }
  const options = {}
  for (let index = 1; index < argv.length; index += 1) {
    const token = argv[index]
    const key = Object.hasOwn(valueFlags, token) ? valueFlags[token] : undefined
    if (!key) fail(`未知參數：${token}`)
    if (Object.hasOwn(options, key)) fail(`${token} 重複`)
    const value = argv[index + 1]
    if (!value || value.startsWith('--')) fail(`${token} 缺值`)
    options[key] = value
    index += 1
  }
  if (options.lane && !VERIFY_LANES.includes(options.lane)) {
    fail(`--lane 只能是 ${VERIFY_LANES.join('、')}，收到 ${options.lane}`)
  }
  const defaultPodcastDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  return {
    episodeArg,
    podcastDir: options.podcastDir ? path.resolve(options.podcastDir) : defaultPodcastDir,
    lane: options.lane ?? 'all',
  }
}

const invokedAsCli = process.argv[1] &&
  fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))
if (invokedAsCli) {
  try {
    const result = verifyProductionReceipt(parseCli(process.argv.slice(2)))
    console.log(
      `PASS production receipt ${result.contract.episodeArg} slot=${result.contract.slotType} ` +
      `lane=${result.lane} verified=${result.verifiedArtifactIds.join(',')}`,
    )
  } catch (error) {
    console.error(`FAIL production receipt: ${error.message}`)
    process.exitCode = 1
  }
}
