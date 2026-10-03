import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import { boundMethodRolesFor } from './bound-method-roles.mjs'

export const METHOD_SNAPSHOT_SCHEMA = 'podcast-bound-method-snapshots/v1'
const SHA = /^[a-f0-9]{64}$/u
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex')

function regularWithin(root, relative) {
  if (typeof relative !== 'string' || !relative || path.isAbsolute(relative)
    || relative.split(/[\\/]/u).includes('..')) throw Error(`METHOD_SNAPSHOT_UNSAFE_PATH ${String(relative)}`)
  let target = root
  for (const part of relative.split('/')) {
    if (!part || part === '.') throw Error(`METHOD_SNAPSHOT_UNSAFE_PATH ${relative}`)
    target = path.join(target, part)
    const stat = fs.lstatSync(target)
    if (stat.isSymbolicLink()) throw Error(`METHOD_SNAPSHOT_SYMLINK ${relative}`)
  }
  if (!fs.lstatSync(target).isFile()) throw Error(`METHOD_SNAPSHOT_NOT_FILE ${relative}`)
  return target
}

function snapshotDirectory(root, episode) {
  if (!/^ep[1-9][0-9]*$/u.test(episode)) throw Error(`METHOD_SNAPSHOT_EPISODE ${episode}`)
  const cowork = path.join(root, episode, 'cowork')
  for (const dir of [path.join(root, episode), cowork]) {
    const stat = fs.lstatSync(dir)
    if (stat.isSymbolicLink() || !stat.isDirectory()) throw Error(`METHOD_SNAPSHOT_PARENT ${dir}`)
  }
  const directory = path.join(cowork, 'method-snapshots')
  try { fs.mkdirSync(directory) } catch (error) { if (error.code !== 'EEXIST') throw error }
  const stat = fs.lstatSync(directory)
  if (stat.isSymbolicLink() || !stat.isDirectory()) throw Error(`METHOD_SNAPSHOT_PARENT ${directory}`)
  return directory
}

function verifySnapshot(root, receipt) {
  const target = regularWithin(root, receipt.snapshot_path)
  const bytes = fs.readFileSync(target)
  if (bytes.length !== receipt.bytes || hash(bytes) !== receipt.sha256) {
    throw Error(`METHOD_SNAPSHOT_CORRUPT role=${receipt.role}`)
  }
}

export function readBoundMethodSnapshots({ podcastDir, episode, briefSha256 }) {
  const root = path.resolve(podcastDir)
  const briefBytes = fs.readFileSync(regularWithin(root, `${episode}/cowork/brief.research.json`))
  if (!SHA.test(briefSha256) || hash(briefBytes) !== briefSha256) throw Error('METHOD_SNAPSHOT_BRIEF_DRIFT')
  const brief = JSON.parse(briefBytes)
  if (brief.episode !== episode || brief.phase !== 'research' || !Array.isArray(brief.required_inputs)) {
    throw Error('METHOD_SNAPSHOT_BRIEF_INVALID')
  }
  const ROLES = new Set(boundMethodRolesFor(episode))
  const manifest = JSON.parse(fs.readFileSync(regularWithin(root, `${episode}/cowork/method-snapshots/manifest.json`)))
  if (manifest.schema_version !== METHOD_SNAPSHOT_SCHEMA || manifest.episode !== episode
    || manifest.brief_sha256 !== briefSha256 || !Array.isArray(manifest.inputs)) {
    throw Error('METHOD_SNAPSHOT_MANIFEST_DRIFT')
  }
  const bound = brief.required_inputs.filter(input => ROLES.has(input.role))
  if (manifest.inputs.length !== bound.length) throw Error('METHOD_SNAPSHOT_ROLE_DRIFT')
  const byRole = new Map(bound.map(input => [input.role, input]))
  if (byRole.size !== bound.length || new Set(manifest.inputs.map(input => input.role)).size !== manifest.inputs.length) {
    throw Error('METHOD_SNAPSHOT_DUPLICATE_ROLE')
  }
  for (const input of manifest.inputs) {
    const original = byRole.get(input.role)
    if (!original || !ROLES.has(input.role) || original.producer_lane !== 'none'
      || input.source_path !== original.path
      || input.sha256 !== original.sha256 || input.bytes !== original.bytes
      || input.snapshot_path !== `${episode}/cowork/method-snapshots/${input.sha256}.bin`) {
      throw Error(`METHOD_SNAPSHOT_MANIFEST_DRIFT role=${String(input.role)}`)
    }
    verifySnapshot(root, input)
  }
  return manifest
}

export function readActiveBoundMethodSnapshots({ podcastDir, episode }) {
  const root = path.resolve(podcastDir)
  const freeze = JSON.parse(fs.readFileSync(regularWithin(root, `${episode}/cowork/source-freeze.json`)))
  if (freeze.schema_version !== 'podcast-source-freeze/v1' || freeze.episode !== episode
    || !SHA.test(freeze.brief_research_sha256)) throw Error('METHOD_SNAPSHOT_SOURCE_FREEZE_INVALID')
  return readBoundMethodSnapshots({ podcastDir: root, episode, briefSha256: freeze.brief_research_sha256 })
}

export function hasBoundSourceFreeze({ podcastDir, episode }) {
  const root = path.resolve(podcastDir)
  try {
    regularWithin(root, `${episode}/cowork/source-freeze.json`)
    return true
  } catch (error) {
    if (error.code === 'ENOENT') {
      try {
        regularWithin(root, `${episode}/cowork/method-snapshots/manifest.json`)
      } catch (manifestError) {
        if (manifestError.code === 'ENOENT') return false
        throw manifestError
      }
      throw Error('METHOD_SNAPSHOT_SOURCE_FREEZE_MISSING')
    }
    throw error
  }
}

export function boundCardFormatReceipt({ podcastDir, episode }) {
  if (Number(episode.slice(2)) < 58 || !hasBoundSourceFreeze({ podcastDir, episode })) return null
  const manifest = readActiveBoundMethodSnapshots({ podcastDir, episode })
  const card = manifest.inputs.find(input => input.role === 'card_format_system')
  if (!card) throw Error('METHOD_SNAPSHOT_CARD_FORMAT_MISSING')
  return { rel: card.snapshot_path, sha256: card.sha256, bytes: card.bytes }
}

export function freezeBoundMethods({ podcastDir, episode, briefSha256 }) {
  const root = path.resolve(podcastDir)
  const briefPath = regularWithin(root, `${episode}/cowork/brief.research.json`)
  const briefBytes = fs.readFileSync(briefPath)
  if (!SHA.test(briefSha256) || hash(briefBytes) !== briefSha256) {
    throw Error('METHOD_SNAPSHOT_BRIEF_DRIFT')
  }
  const brief = JSON.parse(briefBytes)
  if (brief.episode !== episode || brief.phase !== 'research' || !Array.isArray(brief.required_inputs)) {
    throw Error('METHOD_SNAPSHOT_BRIEF_INVALID')
  }
  const directory = snapshotDirectory(root, episode)
  const ROLES = new Set(boundMethodRolesFor(episode))
  const inputs = brief.required_inputs.filter(input => ROLES.has(input.role)).map(input => {
    if (!SHA.test(input.sha256) || !Number.isSafeInteger(input.bytes) || input.bytes <= 0) {
      throw Error(`METHOD_SNAPSHOT_RECEIPT_INVALID role=${input.role}`)
    }
    return {
      role: input.role, source_path: input.path, sha256: input.sha256, bytes: input.bytes,
      snapshot_path: `${episode}/cowork/method-snapshots/${input.sha256}.bin`,
    }
  })
  if (new Set(inputs.map(input => input.role)).size !== inputs.length) throw Error('METHOD_SNAPSHOT_DUPLICATE_ROLE')
  inputs.sort((a, b) => a.role.localeCompare(b.role, 'en'))
  const manifest = { schema_version: METHOD_SNAPSHOT_SCHEMA, episode, brief_sha256: briefSha256, inputs }
  const manifestPath = path.join(directory, 'manifest.json')
  if (fs.existsSync(manifestPath)) {
    const current = readBoundMethodSnapshots({ podcastDir: root, episode, briefSha256 })
    if (JSON.stringify(current) !== JSON.stringify(manifest)) throw Error('METHOD_SNAPSHOT_MANIFEST_DRIFT')
    return { changed: false, path: `${episode}/cowork/method-snapshots/manifest.json`, input_count: inputs.length }
  }

  for (const input of inputs) {
    const source = fs.readFileSync(regularWithin(root, input.source_path))
    if (source.length !== input.bytes || hash(source) !== input.sha256) {
      throw Error(`METHOD_SNAPSHOT_SOURCE_DRIFT role=${input.role}`)
    }
    const target = path.join(directory, `${input.sha256}.bin`)
    try {
      const descriptor = fs.openSync(target, 'wx', 0o600)
      try { fs.writeFileSync(descriptor, source); fs.fsyncSync(descriptor) } finally { fs.closeSync(descriptor) }
    } catch (error) { if (error.code !== 'EEXIST') throw error }
    verifySnapshot(root, input)
  }
  const temporary = path.join(directory, `.manifest-${process.pid}-${Date.now()}.tmp`)
  const descriptor = fs.openSync(temporary, 'wx', 0o600)
  try {
    fs.writeFileSync(descriptor, `${JSON.stringify(manifest, null, 2)}\n`)
    fs.fsyncSync(descriptor)
  } finally { fs.closeSync(descriptor) }
  fs.renameSync(temporary, manifestPath)
  return { changed: true, path: `${episode}/cowork/method-snapshots/manifest.json`, input_count: inputs.length }
}
