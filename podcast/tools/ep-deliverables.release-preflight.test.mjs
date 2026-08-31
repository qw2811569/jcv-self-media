#!/usr/bin/env node

import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

const sourceTools = import.meta.dirname
const WEEKLY_CALL_LOG_ENV = 'WEEKLY_TAIWAN_WATCH_CALL_LOG'
const PASSING_SCRIPTS = [
  'check-audience-tone.mjs',
  'check-definition-lock.mjs',
  'check-ep-deliverables.mjs',
  'check-biaotai-card-disclosure.mjs',
  'check-biaotai-scan-capability.mjs',
  'check-scoring-population.mjs',
  'verify-published-calls.mjs',
  'check-forecast-contracts.mjs',
  'check-roster-coverage.mjs',
  'check-ma20-coverage.mjs',
  'lint-deliverable.mjs',
  'check-predicate-parity.mjs',
  'check-market-pack.mjs',
  'check-holdings-signoff.mjs',
  'check-weekly-taiwan-watch.mjs',
  'check-card-source-alignment.mjs',
  'check-visual-signoff.mjs',
  'check-card-process.mjs',
  'backup-raw.mjs',
]

function makeFixture(t, { waiver = 'valid', secondFailure = false, weeklyFailure = false } = {}) {
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'release-preflight-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  const toolsDir = path.join(podcastDir, 'tools')
  const libDir = path.join(toolsDir, 'lib')
  const epDir = path.join(podcastDir, 'ep44')
  const weeklyCallLog = path.join(podcastDir, 'weekly-calls.jsonl')
  fs.mkdirSync(libDir, { recursive: true })
  fs.mkdirSync(epDir, { recursive: true })
  fs.writeFileSync(weeklyCallLog, '')

  for (const rel of [
    'ep-deliverables.check-all.mjs',
    'check-production-receipt.mjs',
    'episode-types.json',
    'lib/episode-contract.mjs',
    'lib/production-receipt.mjs',
  ]) {
    fs.copyFileSync(path.join(sourceTools, rel), path.join(toolsDir, rel))
  }

  const registry = JSON.parse(fs.readFileSync(path.join(sourceTools, '..', 'episode-registry.json'), 'utf8'))
  registry.active_episode = 'ep44'
  registry.episodes.ep44.release_preflight_exception = {
    waiver_id: 'EP44-MANUAL-PRODUCTION-TEST',
    kind: 'manual_production',
    scope: 'mark_published_only',
    expected_failure_id: 'production_receipt',
    owner: 'fixture host',
    expires_on: waiver === 'expired' ? '2000-01-01' : '2099-12-31',
    reason: 'fixture was manually produced; do not forge a runner receipt',
  }
  if (waiver === 'absent') delete registry.episodes.ep44.release_preflight_exception
  fs.writeFileSync(path.join(podcastDir, 'episode-registry.json'), `${JSON.stringify(registry, null, 2)}\n`)

  for (const script of PASSING_SCRIPTS) {
    const fail = (secondFailure && script === 'check-roster-coverage.mjs') ||
      (weeklyFailure && script === 'check-weekly-taiwan-watch.mjs')
    const recordWeeklyArgs = script === 'check-weekly-taiwan-watch.mjs'
      ? `import fs from 'node:fs'\nfs.appendFileSync(process.env.${WEEKLY_CALL_LOG_ENV}, JSON.stringify(process.argv.slice(2)) + '\\n')\n`
      : ''
    fs.writeFileSync(
      path.join(toolsDir, script),
      recordWeeklyArgs +
        `${fail ? `console.error('${weeklyFailure && script === 'check-weekly-taiwan-watch.mjs' ? 'WEEKLY FAILURE' : 'SECOND FAILURE'}')\nprocess.exit(1)` : "console.log('STUB PASS')"}\n`,
    )
  }
  fs.writeFileSync(path.join(toolsDir, 'collect-market-pack.mjs'), '// capability fixture\n')
  fs.writeFileSync(path.join(epDir, 'draft.md'), '非投資建議\n')
  fs.writeFileSync(path.join(epDir, 'title-and-description.md'), '非投資建議\n')
  fs.writeFileSync(path.join(epDir, 'market-pack.json'), '{}\n')

  const run = (...args) => spawnSync(
    process.execPath,
    [path.join(toolsDir, 'ep-deliverables.check-all.mjs'), 'ep44', ...args],
    {
      cwd: podcastDir,
      encoding: 'utf8',
      env: {
        ...process.env,
        NODE_OPTIONS: '--jitless',
        [WEEKLY_CALL_LOG_ENV]: weeklyCallLog,
      },
      timeout: 30_000,
    },
  )
  return {
    run,
    weeklyCalls: () => fs.readFileSync(weeklyCallLog, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line)),
  }
}

test('一般總 gate 即使 registry 有 waiver，producer receipt 仍如實紅', (t) => {
  const result = makeFixture(t).run()
  const all = `${result.stdout}${result.stderr}`
  assert.equal(result.status, 1, all)
  assert.match(all, /❌ 唯一 producer 執行收據/)
  assert.doesNotMatch(all, /PASS_WITH_EXPECTED_RED/)
})

test('release mode 只接受 valid waiver 加唯一 production_receipt red', (t) => {
  const result = makeFixture(t).run('--release-preflight')
  const all = `${result.stdout}${result.stderr}`
  assert.equal(result.status, 0, all)
  assert.match(all, /❌ 唯一 producer 執行收據/)
  assert.match(all, /RELEASE PREFLIGHT: 接受 1 個 expected red/)
  assert.match(all, /PASS_WITH_EXPECTED_RED/)
})

test('無 waiver 或過期 waiver 都不得接受 producer red', (t) => {
  for (const waiver of ['absent', 'expired']) {
    const result = makeFixture(t, { waiver }).run('--release-preflight')
    assert.equal(result.status, 1, `${waiver}\n${result.stdout}${result.stderr}`)
  }
})

test('producer receipt 再加第二個紅燈時 fail closed', (t) => {
  const result = makeFixture(t, { secondFailure: true }).run('--release-preflight')
  const all = `${result.stdout}${result.stderr}`
  assert.equal(result.status, 1, all)
  assert.match(all, /FAIL: 2\//)
  assert.doesNotMatch(all, /PASS_WITH_EXPECTED_RED/)
})

test('一般 aggregate 以 review stage 驗 weekly child', (t) => {
  const fixture = makeFixture(t)
  const result = fixture.run()

  assert.equal(result.status, 1, `${result.stdout}${result.stderr}`)
  assert.deepEqual(fixture.weeklyCalls(), [
    ['ep44', '--slot', 'fri', '--stage', 'review'],
  ])
})

test('release preflight 以 release stage 驗 weekly child', (t) => {
  const fixture = makeFixture(t)
  const result = fixture.run('--release-preflight')

  assert.equal(result.status, 0, `${result.stdout}${result.stderr}`)
  assert.deepEqual(fixture.weeklyCalls(), [
    ['ep44', '--slot', 'fri', '--stage', 'release'],
  ])
})

test('weekly child 在 release preflight 失敗時 aggregate 必須 fail closed', (t) => {
  const fixture = makeFixture(t, { weeklyFailure: true })
  const result = fixture.run('--release-preflight')
  const all = `${result.stdout}${result.stderr}`

  assert.equal(result.status, 1, all)
  assert.match(all, /❌ 每週事件圖卡雙系列（資料覆蓋／人工簽核）.*WEEKLY FAILURE/su)
  assert.doesNotMatch(all, /PASS_WITH_EXPECTED_RED/)
})
