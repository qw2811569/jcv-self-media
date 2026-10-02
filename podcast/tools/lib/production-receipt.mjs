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

function isInside(parent, child) {
  const relative = path.relative(parent, child)
  return relative === '' || (
    !relative.startsWith(`..${path.sep}`) &&
    relative !== '..' &&
    !path.isAbsolute(relative)
  )
}

function canonicalPatternDescriptor(pattern, episode) {
  const rendered = pattern.replaceAll('{episode}', String(episode))
  if (
    rendered.includes('\0') ||
    rendered.includes('\\') ||
    path.posix.isAbsolute(rendered) ||
    /^[A-Za-z]:/u.test(rendered)
  ) {
    throw new Error(`canonical pattern 逃出本集目錄：${pattern}`)
  }
  const segments = rendered.split('/')
  if (segments.some((segment) => !segment || segment === '.' || segment === '..')) {
    throw new Error(`canonical pattern 逃出本集目錄：${pattern}`)
  }
  const directories = segments.slice(0, -1)
  if (directories.some((segment) => segment.includes('*'))) {
    throw new Error(`canonical pattern 子目錄必須明確：${pattern}`)
  }
  const basenamePattern = segments.at(-1)
  const basenameRegex = new RegExp(
    `^${basenamePattern.split('*').map(escapeRegex).join('[^/]*')}$`,
  )
  return { directories, basenameRegex }
}

export function canonicalArtifactPathMatches(pattern, episode, relativePath) {
  const descriptor = canonicalPatternDescriptor(pattern, episode)
  const segments = relativePath.split('/')
  if (segments.length !== descriptor.directories.length + 1) return false
  if (!descriptor.directories.every((segment, index) => segments[index] === segment)) return false
  return descriptor.basenameRegex.test(segments.at(-1))
}

function resolveCanonicalDirectory(episodeDir, directories, pattern) {
  const episodeStat = fs.lstatSync(episodeDir)
  if (episodeStat.isSymbolicLink()) throw new Error(`本集目錄不得是 symlink：${episodeDir}`)
  if (!episodeStat.isDirectory()) return null
  const episodeRoot = fs.realpathSync(episodeDir)
  let directory = episodeDir
  for (const segment of directories) {
    directory = path.join(directory, segment)
    let stat
    try {
      stat = fs.lstatSync(directory)
    } catch (error) {
      if (error.code === 'ENOENT') return null
      throw error
    }
    if (stat.isSymbolicLink()) {
      throw new Error(`canonical pattern 不得經過 symlink：${pattern}`)
    }
    if (!stat.isDirectory()) return null
    if (!isInside(episodeRoot, fs.realpathSync(directory))) {
      throw new Error(`canonical pattern 逃出本集目錄：${pattern}`)
    }
  }
  return { directory, episodeRoot }
}

export function resolveArtifactFiles(podcastDir, contract, artifact) {
  const podcastRoot = path.resolve(podcastDir)
  const episodeDir = path.resolve(podcastRoot, contract.episodeArg)
  if (!isInside(podcastRoot, episodeDir)) {
    throw new Error(`本集目錄逃出 podcast root：${contract.episodeArg}`)
  }
  if (!fs.existsSync(episodeDir)) return []
  const matched = new Set()
  for (const pattern of artifact.canonical_files) {
    const descriptor = canonicalPatternDescriptor(pattern, contract.episode)
    const canonicalDirectory = resolveCanonicalDirectory(episodeDir, descriptor.directories, pattern)
    if (!canonicalDirectory) continue
    const patternMatches = []
    for (const entry of fs.readdirSync(canonicalDirectory.directory, { withFileTypes: true })) {
      if (!descriptor.basenameRegex.test(entry.name)) continue
      const relative = [...descriptor.directories, entry.name].join('/')
      const file = path.join(canonicalDirectory.directory, entry.name)
      const stat = fs.lstatSync(file)
      if (stat.isSymbolicLink()) {
        throw new Error(`${artifact.id} canonical artifact 不得是 symlink：${relative}`)
      }
      if (!stat.isFile()) continue
      if (!isInside(canonicalDirectory.episodeRoot, fs.realpathSync(file))) {
        throw new Error(`${artifact.id} canonical artifact 逃出本集目錄：${relative}`)
      }
      patternMatches.push(relative)
    }
    if (patternMatches.length > 1) {
      throw new Error(
        `${artifact.id} canonical pattern 命中多檔：${pattern} -> ${patternMatches.sort().join('、')}`,
      )
    }
    if (patternMatches.length === 1) matched.add(patternMatches[0])
  }
  return [...matched].sort().map((relative) => ({
    path: `${contract.episodeArg}/${relative}`,
    sha256: sha256File(path.join(episodeDir, ...relative.split('/'))),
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
