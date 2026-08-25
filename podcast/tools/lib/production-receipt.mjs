import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

export const RECEIPT_SCHEMA_VERSION = 'production-run-receipt/v2'
export const LEGACY_RECEIPT_SCHEMA_VERSION = 'production-run-receipt/v1'
export const RECEIPT_FILE = 'production-run-receipt.json'

export function sha256File(file) {
  return createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function patternRegex(pattern, episode) {
  const rendered = pattern.replaceAll('{episode}', String(episode))
  return new RegExp(`^${rendered.split('*').map(escapeRegex).join('.*')}$`)
}

export function resolveArtifactFiles(podcastDir, contract, artifact) {
  const episodeDir = path.join(podcastDir, contract.episodeArg)
  const names = fs.existsSync(episodeDir) ? fs.readdirSync(episodeDir) : []
  const matched = new Set()
  for (const pattern of artifact.canonical_files) {
    const regex = patternRegex(pattern, contract.episode)
    for (const name of names) {
      if (regex.test(name) && fs.statSync(path.join(episodeDir, name)).isFile()) matched.add(name)
    }
  }
  return [...matched].sort().map((name) => ({
    path: `${contract.episodeArg}/${name}`,
    sha256: sha256File(path.join(episodeDir, name)),
  }))
}

export function collectArtifactEvidence(podcastDir, contract, state) {
  return contract.type.producer_artifacts.map((artifact) => ({
    id: artifact.id,
    lane: artifact.lane,
    state: state[artifact.id] ?? 'absent',
    patterns: [...artifact.canonical_files],
    files: resolveArtifactFiles(podcastDir, contract, artifact),
  }))
}

function atomicJsonWrite(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const temp = `${file}.tmp-${process.pid}`
  fs.writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`)
  fs.renameSync(temp, file)
}

export function writeProductionReceipt({
  podcastDir,
  contract,
  result,
  runnerPath,
  startedAt,
}) {
  const receipt = {
    schema_version: RECEIPT_SCHEMA_VERSION,
    episode: contract.episodeArg,
    slot_type: contract.slotType,
    started_at: startedAt,
    completed_at: new Date().toISOString(),
    node: {
      exec_path: process.execPath,
      version: process.version,
    },
    runner: {
      path: 'tools/run-slot.mjs',
      sha256: sha256File(runnerPath),
    },
    contract: {
      episode_types_sha256: contract.sources.episodeTypes.sha256,
      episode_registry_sha256: contract.sources.episodeRegistry.sha256,
    },
    disposition: result.status,
    requested_lane: result.lane,
    recording_data_status: result.recording_data_status,
    release_data_status: result.release_data_status,
    ran: [...result.ran],
    failures: result.failures.map((failure) => ({ ...failure })),
    artifacts: collectArtifactEvidence(podcastDir, contract, result.state),
  }
  const receiptPath = path.join(podcastDir, contract.episodeArg, RECEIPT_FILE)
  atomicJsonWrite(receiptPath, receipt)
  return { receipt, receiptPath }
}
