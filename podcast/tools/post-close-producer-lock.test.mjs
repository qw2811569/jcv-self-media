#!/usr/bin/env node

import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import test from 'node:test'

const triggerSource = path.join(import.meta.dirname, 'post-close-trigger.sh')
const digest = bytes => crypto.createHash('sha256').update(bytes).digest('hex')

// Real shell + native OS lock; only Node producers are replaced. This proves
// producer exclusion, not market-data correctness or actual Cowork delivery.
function fixture(t) {
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'post-close-os-lock-'))
  const tools = path.join(root, 'tools')
  const receipts = path.join(root, '.tmp/post-close')
  fs.mkdirSync(tools, { recursive: true })
  fs.mkdirSync(receipts, { recursive: true })
  fs.mkdirSync(path.join(root, 'ep53'))
  fs.copyFileSync(triggerSource, path.join(tools, 'post-close-trigger.sh'))
  fs.writeFileSync(path.join(root, 'episode-registry.json'), JSON.stringify({
    active_episode: 'ep53',
    episodes: { ep53: { episode: 53, air_date: '2026-09-09', slot_type: 'wed', status: 'in_production' } },
  }))
  fs.writeFileSync(path.join(root, 'ep53/editorial-intake.preclose.json'), '{}\n')
  const witness = path.join(receipts, 'latest.json')
  fs.writeFileSync(witness, '{"status":"BLOCKED","run_id":"before-test"}\n')
  const fakeNode = path.join(root, 'fake-node.mjs')
  fs.writeFileSync(fakeNode, `#!${process.execPath}
import fs from 'node:fs'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
const label = process.env.PODCAST_LOCK_TEST_ATTEMPT
const args = process.argv.slice(2)
fs.appendFileSync('invocations.jsonl', JSON.stringify({ label, args }) + '\\n')
if (args[0] === '--version') { console.log('v24.13.1'); process.exit(0) }
if (path.basename(args[0] ?? '') === 'check-post-close-witness.mjs') process.exit(1)
// post-close 先用 resolve-market-baseline 由休市表解析行情基期；替身照原樣回傳候選日（Codex R8 L 類：沒接這個協定，真 shell 拿到空基期就提早 exit 2）。
if (path.basename(args[0] ?? '') === 'resolve-market-baseline.mjs') { console.log(args[1]); process.exit(0) }
if (path.basename(args[0] ?? '') === 'collect-editorial-intake.mjs') {
  fs.writeFileSync('entered-' + label, 'collector reached\\n')
  if (label === 'A') {
    const deadline = Date.now() + 12000
    while (!fs.existsSync('release-A')) {
      if (Date.now() > deadline) { console.error('fixture barrier timed out'); process.exit(99) }
      await delay(20)
    }
  }
  process.exit(17)
}
process.exit(0)
`, { mode: 0o755 })

  const children = []
  const start = label => {
    const child = spawn('/bin/bash', [path.join(tools, 'post-close-trigger.sh'), fakeNode], {
      cwd: root,
      detached: true,
      env: {
        ...process.env,
        PODCAST_TEST_DOW: '3',
        PODCAST_TEST_TODAY: '2026-09-09',
        PODCAST_TEST_NOW: '2026-09-09T15:01:00+08:00',
        PODCAST_DISABLE_DESKTOP_ALERT: '1',
        PODCAST_LOCK_TEST_ATTEMPT: label,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    const result = { child, stdout: '', stderr: '', closed: false }
    child.stdout.on('data', bytes => { result.stdout += bytes })
    child.stderr.on('data', bytes => { result.stderr += bytes })
    result.done = new Promise((resolve, reject) => {
      child.once('error', reject)
      child.once('close', (code, signal) => {
        result.closed = true
        result.code = code
        result.signal = signal
        resolve(result)
      })
    })
    children.push(result)
    return result
  }
  const invocations = () => {
    const file = path.join(root, 'invocations.jsonl')
    return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : []
  }
  t.after(async () => {
    fs.writeFileSync(path.join(root, 'release-A'), 'cleanup release\n')
    for (const result of children) {
      if (!result.closed) {
        try { process.kill(-result.child.pid, 'SIGKILL') } catch (error) {
          if (error.code !== 'ESRCH') throw error
        }
      }
      await result.done
    }
    fs.rmSync(root, { recursive: true, force: true })
  })
  return { root, witness, receipts, start, invocations }
}

async function waitForCollector(f, first) {
  const deadline = Date.now() + 5000
  while (!fs.existsSync(path.join(f.root, 'entered-A'))) {
    if (first.closed) assert.fail(`first shell exited before collector: ${first.code}\n${first.stderr}`)
    if (Date.now() > deadline) assert.fail(`first collector did not start\n${first.stderr}`)
    await delay(20)
  }
}

function receiptSnapshot(directory) {
  const files = []
  const visit = (current, prefix = '') => {
    for (const item of fs.readdirSync(current, { withFileTypes: true })) {
      const relative = path.join(prefix, item.name)
      const target = path.join(current, item.name)
      if (item.isDirectory()) visit(target, relative)
      else if (item.isFile()) files.push([relative, digest(fs.readFileSync(target))])
    }
  }
  visit(directory)
  return files.sort(([a], [b]) => a.localeCompare(b))
}

test('real producer shells: overlapping second does no work; failure releases OS lock for third', { timeout: 20000 }, async t => {
  const f = fixture(t)
  const first = f.start('A')
  await waitForCollector(f, first)
  const beforeWitness = fs.readFileSync(f.witness)
  const beforeReceipts = receiptSnapshot(f.receipts)
  const beforeCalls = f.invocations()
  const lockInode = fs.statSync(path.join(f.receipts, 'producer.lock')).ino

  const second = await f.start('B').done
  assert.notEqual(second.code, 0, 'overlapping shell must fail before any producer')
  assert.match(second.stderr, /POST_CLOSE_BUSY/u)
  assert.deepEqual(f.invocations(), beforeCalls, 'loser must not invoke even Node runtime/collectors')
  assert.equal(fs.existsSync(path.join(f.root, 'entered-B')), false)
  assert.deepEqual(fs.readFileSync(f.witness), beforeWitness)
  assert.deepEqual(receiptSnapshot(f.receipts), beforeReceipts, 'loser must not change log, run, alert or witness bytes')

  fs.writeFileSync(path.join(f.root, 'release-A'), 'continue\n')
  const finished = await first.done
  assert.equal(finished.code, 17, finished.stderr)
  assert.equal(JSON.parse(fs.readFileSync(f.witness, 'utf8')).exit_code, 17)

  const third = await f.start('C').done
  assert.equal(third.code, 17, `third must reach its intentional collector failure, not remain BUSY\n${third.stderr}`)
  assert.equal(fs.existsSync(path.join(f.root, 'entered-C')), true)
  assert.doesNotMatch(third.stderr, /POST_CLOSE_BUSY/u)
  assert.equal(fs.statSync(path.join(f.receipts, 'producer.lock')).ino, lockInode, 'lock inode must persist across owners')
  assert.deepEqual(f.invocations().filter(({ args }) => path.basename(args[0]) === 'collect-editorial-intake.mjs').map(({ label }) => label), ['A', 'C'])
})

for (const kind of ['symlink', 'directory']) {
  test(`producer lock ${kind} is rejected without touching witness or target`, async t => {
    const f = fixture(t)
    const lock = path.join(f.receipts, 'producer.lock')
    const target = path.join(f.root, 'protected-target')
    fs.writeFileSync(target, 'protected bytes\n')
    if (kind === 'symlink') fs.symlinkSync(target, lock)
    else fs.mkdirSync(lock)
    const before = fs.readFileSync(f.witness)
    const result = await f.start('B').done
    assert.equal(result.code, 2, result.stderr)
    assert.match(result.stderr, /POST_CLOSE_LOCK_BLOCKED/u)
    assert.deepEqual(f.invocations(), [])
    assert.deepEqual(fs.readFileSync(f.witness), before)
    assert.equal(fs.readFileSync(target, 'utf8'), 'protected bytes\n')
    if (kind === 'symlink') assert.equal(fs.readlinkSync(lock), target)
    else assert.equal(fs.statSync(lock).isDirectory(), true)
  })
}
