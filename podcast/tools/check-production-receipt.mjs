#!/usr/bin/env node

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { loadEpisodeContract } from './lib/episode-contract.mjs'
import {
  RECEIPT_FILE,
  LEGACY_RECEIPT_SCHEMA_VERSION,
  RECEIPT_SCHEMA_VERSION,
  resolveArtifactFiles,
  sha256File,
} from './lib/production-receipt.mjs'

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
  for (const [file, expectedSha] of expectedByPath) {
    if (!actualByPath.has(file)) fail(`${receiptArtifact.id} receipt 缺檔 ${file}`)
    if (actualByPath.get(file) !== expectedSha) fail(`${file} sha256 不一致`)
  }
  for (const file of actualByPath.keys()) {
    if (!expectedByPath.has(file)) fail(`${receiptArtifact.id} receipt 多出非 canonical 檔案 ${file}`)
  }
}

export function verifyProductionReceipt({ podcastDir, episodeArg }) {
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
    fail('episode_registry_sha256 不一致')
  }
  const expectedArtifacts = contract.type.producer_artifacts
  if (receipt.artifacts.map((artifact) => artifact.id).join(',') !== expectedArtifacts.map((artifact) => artifact.id).join(',')) {
    fail('artifact id/order 必須與 canonical episode type exact equality')
  }
  for (const artifact of expectedArtifacts) {
    const actual = receipt.artifacts.find((candidate) => candidate.id === artifact.id)
    if (receipt.schema_version === RECEIPT_SCHEMA_VERSION && actual.lane !== artifact.lane) {
      fail(`${artifact.id} lane 必須是 ${artifact.lane}，收到 ${actual.lane}`)
    }
    if (actual.state !== 'canonical') fail(`${artifact.id} state 必須是 canonical，收到 ${actual.state}`)
    if (JSON.stringify(actual.patterns) !== JSON.stringify(artifact.canonical_files)) {
      fail(`${artifact.id} patterns 必須與 canonical episode type exact equality`)
    }
    const expectedFiles = resolveArtifactFiles(podcastDir, contract, artifact)
    for (const pattern of artifact.canonical_files) {
      const rendered = pattern.replaceAll('{episode}', String(contract.episode))
      const regex = new RegExp(`^${rendered.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replaceAll('\\*', '.*')}$`)
      if (!expectedFiles.some((file) => regex.test(path.basename(file.path)))) {
        fail(`${artifact.id} canonical pattern 沒有檔案：${pattern}`)
      }
    }
    verifyExactFiles(actual, expectedFiles)
  }
  return { receipt, contract }
}

function parseCli(argv) {
  const episodeArg = argv[0]
  if (!episodeArg) fail('用法：node tools/check-production-receipt.mjs ep<N> [--podcast-dir <path>]')
  const dirIndex = argv.indexOf('--podcast-dir')
  const defaultPodcastDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  return {
    episodeArg,
    podcastDir: dirIndex === -1 ? defaultPodcastDir : path.resolve(argv[dirIndex + 1]),
  }
}

const invokedAsCli = process.argv[1] &&
  fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))
if (invokedAsCli) {
  try {
    const result = verifyProductionReceipt(parseCli(process.argv.slice(2)))
    console.log(`PASS production receipt ${result.contract.episodeArg} slot=${result.contract.slotType}`)
  } catch (error) {
    console.error(`FAIL production receipt: ${error.message}`)
    process.exitCode = 1
  }
}
