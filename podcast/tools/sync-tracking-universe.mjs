#!/usr/bin/env node

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { fileURLToPath } from 'node:url'

export const TRACKING_SNAPSHOT_SCHEMA_VERSION = 'cowork-tracking-universe-snapshot/v1'
export const TRACKING_SNAPSHOT_PATH = 'data/cowork/tracking-universe.snapshot.json'
export const TRACKING_SOURCE_PATH = '../../podcast/tracking-universe.md'
// snapshot 的欄位集合是封閉的：consumer 端只拿得到這份檔，沒有 canonical 可以對，
// 所以形狀本身就是契約——多一個、少一個 key 都不是 producer 產的。
const SNAPSHOT_KEYS = Object.freeze(['schema_version', 'source', 'universe_version', 'last_updated', 'content_hash', 'markdown'])
const SNAPSHOT_SOURCE_KEYS = Object.freeze(['path', 'sha256', 'bytes'])
const SNAPSHOT_METADATA_KEYS = Object.freeze(['universe_version', 'last_updated', 'content_hash'])

const DEFAULT_PODCAST_DIR = path.resolve(import.meta.dirname, '..')

function fail(message) {
  throw new Error(`TRACKING_UNIVERSE_SNAPSHOT_BLOCKED ${message}`)
}

function sourceMetadata(raw) {
  const block = /^---\n([\s\S]*?)\n---\n/u.exec(raw)
  if (!block) fail('canonical source 缺 YAML frontmatter')
  const field = (name) => {
    const match = new RegExp(`^${name}:\\s*(.+)$`, 'mu').exec(block[1])
    if (!match) fail(`canonical source frontmatter 缺 ${name}`)
    return match[1].trim().replace(/^['"]|['"]$/gu, '')
  }
  return {
    universe_version: field('universe_version'),
    last_updated: field('last_updated'),
    content_hash: field('content_hash'),
  }
}

function regularFile(file, label) {
  let stats
  try {
    stats = fs.lstatSync(file)
  } catch (error) {
    fail(`${label} 缺檔：${file}（${error.message}）`)
  }
  if (stats.isSymbolicLink() || !stats.isFile()) fail(`${label} 必須是 regular file 且不得為 symlink：${file}`)
}

function isWithin(root, candidate) {
  const relative = path.relative(root, candidate)
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative))
}

function sameKeys(value, keys) {
  return isDeepStrictEqual([...Object.keys(value)].sort(), [...keys].sort())
}

export function buildTrackingUniverseSnapshot(podcastDir = DEFAULT_PODCAST_DIR) {
  const root = path.resolve(podcastDir)
  const sourceFile = path.resolve(root, TRACKING_SOURCE_PATH)
  regularFile(sourceFile, 'tracking universe canonical source')
  const source = fs.readFileSync(sourceFile)
  if (!source.length) fail('tracking universe canonical source 不得為空')
  const markdown = source.toString('utf8')
  const metadata = sourceMetadata(markdown)
  return {
    schema_version: TRACKING_SNAPSHOT_SCHEMA_VERSION,
    source: {
      path: TRACKING_SOURCE_PATH,
      sha256: crypto.createHash('sha256').update(source).digest('hex'),
      bytes: source.length,
    },
    ...metadata,
    markdown,
  }
}

export function trackingSnapshotFile(podcastDir = DEFAULT_PODCAST_DIR) {
  return path.join(path.resolve(podcastDir), TRACKING_SNAPSHOT_PATH)
}

// producer 讀法（Mac 上的 research prepare／--check）：canonical 在，先重建再逐 byte 對 snapshot。
export function readCurrentTrackingUniverseSnapshot(podcastDir = DEFAULT_PODCAST_DIR) {
  const expected = buildTrackingUniverseSnapshot(podcastDir)
  const target = trackingSnapshotFile(podcastDir)
  regularFile(target, 'tracking universe folder-local snapshot')
  let actual
  try {
    actual = JSON.parse(fs.readFileSync(target, 'utf8'))
  } catch (error) {
    fail(`tracking universe snapshot JSON 解析失敗：${error.message}`)
  }
  if (!isDeepStrictEqual(actual, expected)) {
    fail(`tracking universe snapshot 已漂移；先執行 node tools/sync-tracking-universe.mjs --write`)
  }
  return actual
}

// consumer 讀法（主筆／驗收 consumer 的 research check、writing prepare／check）：執行環境只掛 podcast 這一個
// 資料夾，`../../podcast/tracking-universe.md` 在掛載外，2026-09-09 EP53 真 Cowork 實測 ENOENT。
// 所以 consumer 只驗 folder-local snapshot 的自洽：key 集合、schema、source.path、markdown 的
// bytes／sha256 要對得上 source 欄、frontmatter 要對得上頂層 metadata、檔案是 regular file 且
// realpath 留在 podcast root 內。不重建、不改寫、不放寬——snapshot 與 canonical 是否一致由
// producer 在綁定當下保證，brief receipt 再把這份 snapshot 的 bytes 綁死。
export function readBoundTrackingUniverseSnapshot(podcastDir = DEFAULT_PODCAST_DIR) {
  const root = path.resolve(podcastDir)
  const target = trackingSnapshotFile(root)
  regularFile(target, 'tracking universe folder-local snapshot')
  let rootReal
  let targetReal
  try {
    rootReal = fs.realpathSync(root)
    targetReal = fs.realpathSync(target)
  } catch (error) {
    fail(`tracking universe snapshot realpath 失敗：${error.message}`)
  }
  if (!isWithin(rootReal, targetReal)) fail(`tracking universe snapshot realpath 越出 podcast root：${target}`)
  const raw = fs.readFileSync(targetReal)
  let actual
  try {
    actual = JSON.parse(raw.toString('utf8'))
  } catch (error) {
    fail(`tracking universe snapshot JSON 解析失敗：${error.message}`)
  }
  if (!actual || typeof actual !== 'object' || Array.isArray(actual)) fail('tracking universe snapshot 必須是 JSON object')
  if (!sameKeys(actual, SNAPSHOT_KEYS)) fail(`tracking universe snapshot 欄位集合不符：${Object.keys(actual).sort().join(',')}`)
  if (actual.schema_version !== TRACKING_SNAPSHOT_SCHEMA_VERSION) {
    fail(`tracking universe snapshot schema_version 不符：${String(actual.schema_version)}`)
  }
  if (!actual.source || typeof actual.source !== 'object' || Array.isArray(actual.source) || !sameKeys(actual.source, SNAPSHOT_SOURCE_KEYS)) {
    fail('tracking universe snapshot source 欄位集合不符')
  }
  if (actual.source.path !== TRACKING_SOURCE_PATH) {
    fail(`tracking universe snapshot source.path 不是 canonical 相對路徑：${String(actual.source.path)}`)
  }
  if (typeof actual.markdown !== 'string' || !actual.markdown.length) fail('tracking universe snapshot markdown 不得為空')
  const markdownBytes = Buffer.from(actual.markdown, 'utf8')
  if (actual.source.bytes !== markdownBytes.length) {
    fail(`tracking universe snapshot source.bytes 與 markdown 不符：source=${String(actual.source.bytes)} markdown=${markdownBytes.length}`)
  }
  const markdownSha256 = crypto.createHash('sha256').update(markdownBytes).digest('hex')
  if (actual.source.sha256 !== markdownSha256) {
    fail(`tracking universe snapshot source.sha256 與 markdown 不符：source=${String(actual.source.sha256)} markdown=${markdownSha256}`)
  }
  const metadata = sourceMetadata(actual.markdown)
  for (const key of SNAPSHOT_METADATA_KEYS) {
    if (actual[key] !== metadata[key]) {
      fail(`tracking universe snapshot ${key} 與 markdown frontmatter 不符：snapshot=${String(actual[key])} frontmatter=${metadata[key]}`)
    }
  }
  return actual
}

function writeAtomic(target, value) {
  fs.mkdirSync(path.dirname(target), { recursive: true })
  const source = `${JSON.stringify(value, null, 2)}\n`
  if (fs.existsSync(target) && fs.readFileSync(target, 'utf8') === source) return false
  const temporary = `${target}.${process.pid}.${Date.now()}.tmp`
  try {
    fs.writeFileSync(temporary, source, { encoding: 'utf8', flag: 'wx', mode: 0o600 })
    fs.renameSync(temporary, target)
  } catch (error) {
    try { fs.unlinkSync(temporary) } catch {}
    fail(`snapshot atomic write 失敗：${error.message}`)
  }
  if (fs.readFileSync(target, 'utf8') !== source) fail('snapshot write readback 不一致')
  return true
}

function parseCli(argv) {
  const options = { podcastDir: DEFAULT_PODCAST_DIR, mode: null }
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index]
    if (token === '--write' || token === '--check' || token === '--check-bound') {
      if (options.mode) fail('--write、--check 與 --check-bound 只能擇一')
      options.mode = token.slice(2)
      continue
    }
    if (token === '--podcast-dir') {
      const value = argv[index + 1]
      if (!value || value.startsWith('--')) fail('--podcast-dir 缺值')
      options.podcastDir = path.resolve(value)
      index += 1
      continue
    }
    fail(`未知參數：${token}`)
  }
  if (!options.mode) fail('必須指定 --write、--check 或 --check-bound')
  return options
}

function main() {
  try {
    const options = parseCli(process.argv.slice(2))
    const target = trackingSnapshotFile(options.podcastDir)
    if (options.mode === 'write') {
      const snapshot = buildTrackingUniverseSnapshot(options.podcastDir)
      const changed = writeAtomic(target, snapshot)
      console.log(
        `TRACKING_UNIVERSE_SNAPSHOT_${changed ? 'WRITTEN' : 'CURRENT'} ` +
        `version=${snapshot.universe_version} stocks_source_bytes=${snapshot.source.bytes} ` +
        `path=${TRACKING_SNAPSHOT_PATH}`,
      )
      return
    }
    if (options.mode === 'check-bound') {
      // consumer 自診斷入口：跟 build-cowork-brief 的 consumer 讀法走同一個函式，不讀掛載外。
      const snapshot = readBoundTrackingUniverseSnapshot(options.podcastDir)
      console.log(
        `TRACKING_UNIVERSE_SNAPSHOT_BOUND_PASS version=${snapshot.universe_version} ` +
        `source_sha256=${snapshot.source.sha256} path=${TRACKING_SNAPSHOT_PATH}`,
      )
      return
    }
    const snapshot = readCurrentTrackingUniverseSnapshot(options.podcastDir)
    console.log(
      `TRACKING_UNIVERSE_SNAPSHOT_PASS version=${snapshot.universe_version} ` +
      `source_sha256=${snapshot.source.sha256} path=${TRACKING_SNAPSHOT_PATH}`,
    )
  } catch (error) {
    console.error(error.message)
    process.exit(1)
  }
}

const isMain = process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))
if (isMain) main()
