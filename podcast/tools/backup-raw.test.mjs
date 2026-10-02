import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const sourceScript = fileURLToPath(new URL('./backup-raw.mjs', import.meta.url))

function withSandbox(run) {
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'podcast-raw-backup-'))
  const toolsDir = path.join(sandbox, 'tools')
  const dataDir = path.join(sandbox, 'data')
  const rawDir = path.join(dataDir, 'raw')
  fs.mkdirSync(toolsDir, { recursive: true })
  fs.mkdirSync(rawDir, { recursive: true })
  fs.copyFileSync(sourceScript, path.join(toolsDir, 'backup-raw.mjs'))

  const writeRaw = (extension, contents) => {
    const bytes = Buffer.from(contents)
    const sha = crypto.createHash('sha256').update(bytes).digest('hex')
    const name = `${sha}.${extension}`
    fs.writeFileSync(path.join(rawDir, name), bytes)
    return { name, sha, bytes: bytes.length }
  }
  const writeReceipt = (files) => fs.writeFileSync(
    path.join(dataDir, 'raw-backup-receipt.json'),
    JSON.stringify({ backed_up_at: 'fixture', remote: 'fixture:', files }),
  )
  const check = () => spawnSync(process.execPath, [path.join(toolsDir, 'backup-raw.mjs'), '--check'], {
    cwd: sandbox,
    encoding: 'utf8',
    env: { ...process.env, PODCAST_RAW_REMOTE: 'fixture:never-contacted' },
  })

  try { run({ sandbox, dataDir, rawDir, writeRaw, writeReceipt, check }) } finally {
    fs.rmSync(sandbox, { recursive: true, force: true })
  }
}

test('accepts JSON, PDF, and TXT only when receipt names and content SHA match', () => {
  withSandbox(({ writeRaw, writeReceipt, check }) => {
    const files = ['json', 'pdf', 'txt'].map((ext) => writeRaw(ext, 'same raw bytes'))
    writeReceipt(files.map(({ name, sha, bytes }) => ({ name, sha, bytes })))

    const result = check()
    assert.equal(result.status, 0, result.stderr)
    assert.match(result.stdout, /PASS/u)
    assert.match(result.stdout, /3 份/u)
  })
})

test('legacy SHA-only receipt entry covers JSON, not a same-SHA PDF or TXT', () => {
  withSandbox(({ writeRaw, writeReceipt, check }) => {
    const files = ['json', 'pdf', 'txt'].map((ext) => writeRaw(ext, 'identical legacy bytes'))
    writeReceipt([{ sha: files[0].sha, bytes: files[0].bytes }])

    const result = check()
    assert.equal(result.status, 1)
    assert.match(result.stderr, /2 份 raw 不在收據裡/u)
    assert.equal(new Set(files.map(({ sha }) => sha)).size, 1, 'fixture must exercise identical content SHA across extensions')
  })
})

test('fails closed when a local content-addressed filename does not match its bytes', () => {
  withSandbox(({ rawDir, writeRaw, writeReceipt, check }) => {
    const file = writeRaw('pdf', 'original source')
    writeReceipt([{ name: file.name, sha: file.sha, bytes: file.bytes }])
    fs.writeFileSync(path.join(rawDir, file.name), 'changed source')

    const result = check()
    assert.equal(result.status, 1)
    assert.match(result.stderr, /raw 已損壞/u)
    assert.match(result.stderr, /檔名與內容 sha 不符/u)
  })
})

test('missing original raw directory is reported as not applicable, never as verified backup', () => {
  withSandbox(({ rawDir, check }) => {
    fs.rmSync(rawDir, { recursive: true, force: true })

    const result = check()
    assert.equal(result.status, 0, result.stderr)
    assert.match(result.stdout, /不適用/u)
    assert.match(result.stdout, /無法重驗/u)
    assert.doesNotMatch(result.stdout, /^PASS/u)
  })
})

test('fails when a prior receipt exists but the entire original raw directory is missing', () => {
  withSandbox(({ rawDir, writeRaw, writeReceipt, check }) => {
    const prior = writeRaw('json', 'previously backed up source')
    writeReceipt([{ name: prior.name, sha: prior.sha, bytes: prior.bytes }])
    fs.rmSync(rawDir, { recursive: true, force: true })

    const result = check()
    assert.equal(result.status, 1, result.stdout)
    assert.match(result.stderr, /raw|原檔|目錄|收據/u)
    assert.doesNotMatch(result.stdout, /^PASS|^不適用/u)
  })
})

test('fails on an unrecognized regular file in data/raw', () => {
  withSandbox(({ rawDir, writeReceipt, check }) => {
    fs.writeFileSync(path.join(rawDir, 'hash.csv'), 'unrecognized raw artifact')
    writeReceipt([])

    const result = check()
    assert.equal(result.status, 1, result.stdout)
    assert.match(result.stderr, /csv|未識別|不支援|raw/u)
    assert.doesNotMatch(result.stdout, /^PASS/u)
  })
})

test('fails when receipt contains a raw file whose original is missing locally', () => {
  withSandbox(({ writeRaw, writeReceipt, rawDir, check }) => {
    const ghost = writeRaw('txt', 'receipt-only original')
    writeReceipt([{ name: ghost.name, sha: ghost.sha, bytes: ghost.bytes }])
    fs.rmSync(path.join(rawDir, ghost.name))

    const result = check()
    assert.equal(result.status, 1, result.stdout)
    assert.match(result.stderr, /receipt|收據|缺檔|不存在/u)
    assert.doesNotMatch(result.stdout, /^PASS/u)
  })
})
