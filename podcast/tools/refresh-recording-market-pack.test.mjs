#!/usr/bin/env node

import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import {
  mondayOf,
  runRecordingMarketPackRefresh,
} from './refresh-recording-market-pack.mjs'

function fixture(t, { slotType = 'fri', airDate = '2026-08-21', episode = 48 } = {}) {
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'recording-refresh-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  fs.mkdirSync(path.join(podcastDir, 'tools'), { recursive: true })
  fs.writeFileSync(path.join(podcastDir, 'tools', 'collect-market-pack.mjs'), '// fixture\n')
  fs.writeFileSync(path.join(podcastDir, 'tools', 'check-market-pack.mjs'), '// fixture\n')
  const episodeDir = path.join(podcastDir, `ep${episode}`)
  fs.mkdirSync(episodeDir, { recursive: true })
  const canonical = path.join(episodeDir, 'recording-market-pack.json')
  const old = `${JSON.stringify({ old: 'fallback-canonical' }, null, 2)}\n`
  fs.writeFileSync(canonical, old)
  return {
    podcastDir,
    episodeDir,
    canonical,
    old,
    loadContract: () => ({
      episode,
      episodeArg: `ep${episode}`,
      slotType,
      registry: { air_date: airDate },
    }),
  }
}

function pack({ fallback = false, asOf = '2026-08-21' } = {}) {
  return {
    schema_version: 'market-pack/v1',
    episode: 48,
    as_of: asOf,
    extensions: {
      recording_freshness: {
        price_as_of: asOf,
        institutional_as_of: fallback ? '2026-08-20' : asOf,
        is_fallback: fallback,
        fallback_reason: fallback ? 'T86 尚未發布' : null,
      },
    },
  }
}

function fakeExecutor({ collectedPack = pack(), collectStatus = 0, checkStatus = 0 } = {}) {
  const calls = []
  const execute = ({ step, file, args, cwd }) => {
    calls.push({ step, file, args: [...args], cwd })
    if (step === 'collect-recording-market-pack-refresh' && collectStatus === 0) {
      const out = args[args.indexOf('--out') + 1]
      fs.writeFileSync(
        path.join(out, 'recording-market-pack.draft.json'),
        `${JSON.stringify(collectedPack, null, 2)}\n`,
      )
    }
    return {
      status: step === 'collect-recording-market-pack-refresh' ? collectStatus : checkStatus,
      stdout: '',
      stderr: (step === 'collect-recording-market-pack-refresh' ? collectStatus : checkStatus) === 0
        ? ''
        : 'fixture failure',
      error: null,
    }
  }
  return { execute, calls }
}

test('週起點由完整 ISO 日期交 datetime 計算，不手算 epoch', () => {
  assert.equal(mondayOf('2026-08-21'), '2026-08-17')
  assert.equal(mondayOf('2026-08-19'), '2026-08-17')
  assert.throws(() => mondayOf('2026-02-30'), /不是有效 YYYY-MM-DD/)
})

test('EP53+ 17:15 舊排程不抓料、不覆寫已交接 pack，也不與尚未交接的 raw-first 搶 writer', (t) => {
  for (const consumed of [false, true]) {
    const f = fixture(t, { episode: 54, airDate: '2026-09-11' })
    if (consumed) {
      fs.mkdirSync(path.join(f.episodeDir, 'cowork'))
      fs.writeFileSync(path.join(f.episodeDir, 'cowork/brief.research.json'), 'frozen brief')
    }
    const result = runRecordingMarketPackRefresh({
      podcastDir: f.podcastDir, today: '2026-09-11', loadContract: f.loadContract,
      execute: () => assert.fail('raw-first 不得被舊 refresh 重抓'),
    })
    assert.equal(result.exitCode, 0)
    assert.equal(result.witness.status, 'SKIPPED_RAW_FIRST_OWNER')
    assert.equal(fs.readFileSync(f.canonical, 'utf8'), f.old)
    assert.equal(fs.readdirSync(f.episodeDir).some((name) => name.startsWith('.recording-refresh-')), false)
  }
})

test('17:15 seam 強制 collect --recording → checker --profile recording → 完整當日 pack 才取代 canonical', (t) => {
  const f = fixture(t)
  const fake = fakeExecutor()
  const result = runRecordingMarketPackRefresh({
    podcastDir: f.podcastDir,
    episodeArg: 'auto',
    today: '2026-08-21',
    loadContract: f.loadContract,
    execute: fake.execute,
    nodePath: '/opt/node/bin/node',
    startedAt: '2026-08-21T09:15:00.000Z',
  })

  assert.equal(result.exitCode, 0)
  assert.equal(result.witness.status, 'REFRESHED')
  assert.deepEqual(fake.calls.map((call) => call.step), [
    'collect-recording-market-pack-refresh',
    'check-recording-market-pack-refresh',
  ])
  const collectArgs = fake.calls[0].args
  assert.deepEqual(collectArgs.slice(1, 6), [
    '--episode', 'ep48', '--week', '2026-08-17', '--recording',
  ])
  assert.equal(path.dirname(collectArgs[collectArgs.indexOf('--out') + 1]), f.episodeDir)
  assert.deepEqual(fake.calls[1].args.slice(-4), [
    '--pack', path.join(collectArgs[collectArgs.indexOf('--out') + 1], 'recording-market-pack.draft.json'),
    '--profile', 'recording',
  ])
  assert.deepEqual(JSON.parse(fs.readFileSync(f.canonical, 'utf8')), pack())
  assert.equal(fs.readdirSync(f.episodeDir).some((name) => name.startsWith('.recording-refresh-')), false)
  const latest = JSON.parse(fs.readFileSync(path.join(f.podcastDir, '.tmp/recording-refresh/latest.json'), 'utf8'))
  assert.equal(latest.status, 'REFRESHED')
  assert.notEqual(latest.canonical_sha256_before, latest.canonical_sha256_after)
})

test('collector 失敗：不跑 checker，舊 canonical byte-for-byte 保留', (t) => {
  const f = fixture(t)
  const fake = fakeExecutor({ collectStatus: 1 })
  const result = runRecordingMarketPackRefresh({
    podcastDir: f.podcastDir,
    today: '2026-08-21',
    loadContract: f.loadContract,
    execute: fake.execute,
  })
  assert.equal(result.exitCode, 1)
  assert.equal(result.witness.status, 'BLOCKED')
  assert.equal(result.witness.canonical_preserved, true)
  assert.equal(fs.readFileSync(f.canonical, 'utf8'), f.old)
  assert.deepEqual(fake.calls.map((call) => call.step), ['collect-recording-market-pack-refresh'])
})

test('checker 失敗：staging draft 不升格，舊 canonical 保留', (t) => {
  const f = fixture(t)
  const fake = fakeExecutor({ checkStatus: 1 })
  const result = runRecordingMarketPackRefresh({
    podcastDir: f.podcastDir,
    today: '2026-08-21',
    loadContract: f.loadContract,
    execute: fake.execute,
  })
  assert.equal(result.exitCode, 1)
  assert.equal(result.witness.phase, 'check')
  assert.equal(result.witness.canonical_preserved, true)
  assert.equal(fs.readFileSync(f.canonical, 'utf8'), f.old)
})

test('17:15 T86 仍未發布：checker 雖通過也不以 fallback 覆蓋，回 T86_NOT_READY', (t) => {
  const f = fixture(t)
  const fake = fakeExecutor({ collectedPack: pack({ fallback: true }) })
  const result = runRecordingMarketPackRefresh({
    podcastDir: f.podcastDir,
    today: '2026-08-21',
    loadContract: f.loadContract,
    execute: fake.execute,
  })
  assert.equal(result.exitCode, 3)
  assert.equal(result.witness.status, 'T86_NOT_READY')
  assert.equal(result.witness.canonical_preserved, true)
  assert.equal(fs.readFileSync(f.canonical, 'utf8'), f.old)
})

test('不是當日完整 pack 即使 checker 回 0 也 fail closed', (t) => {
  const f = fixture(t)
  const fake = fakeExecutor({ collectedPack: pack({ asOf: '2026-08-20' }) })
  const result = runRecordingMarketPackRefresh({
    podcastDir: f.podcastDir,
    today: '2026-08-21',
    loadContract: f.loadContract,
    execute: fake.execute,
  })
  assert.equal(result.exitCode, 1)
  assert.equal(result.witness.phase, 'freshness')
  assert.equal(result.witness.canonical_preserved, true)
  assert.equal(fs.readFileSync(f.canonical, 'utf8'), f.old)
})

test('active episode 的 slot/air_date 與今天不一致時，任何 command 都不跑', (t) => {
  const f = fixture(t, { slotType: 'fri', airDate: '2026-08-21' })
  const fake = fakeExecutor()
  assert.throws(() => runRecordingMarketPackRefresh({
    podcastDir: f.podcastDir,
    today: '2026-08-19',
    loadContract: f.loadContract,
    execute: fake.execute,
  }), /active episode 與刷新日不一致/)
  assert.equal(fake.calls.length, 0)
  assert.equal(fs.readFileSync(f.canonical, 'utf8'), f.old)
})

test('root 舊 draft 不會被 refresh 誤 promote；每次只吃本輪唯一 staging', (t) => {
  const f = fixture(t)
  const stale = path.join(f.episodeDir, 'recording-market-pack.draft.json')
  fs.writeFileSync(stale, '{"stale":true}\n')
  const fake = fakeExecutor({ collectStatus: 1 })
  const result = runRecordingMarketPackRefresh({
    podcastDir: f.podcastDir,
    today: '2026-08-21',
    loadContract: f.loadContract,
    execute: fake.execute,
  })
  assert.equal(result.exitCode, 1)
  assert.equal(fs.readFileSync(stale, 'utf8'), '{"stale":true}\n')
  assert.equal(fs.readFileSync(f.canonical, 'utf8'), f.old)
})
