#!/usr/bin/env node

import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

import { loadEpisodeContract } from './lib/episode-contract.mjs'

const cli = path.join(import.meta.dirname, 'rollover-episode-registry.mjs')
const episodeTypesPath = path.join(import.meta.dirname, 'episode-types.json')

function makeFixture(t, { activeStatus = 'published', extraEpisodes = {} } = {}) {
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'episode-rollover-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  const registryPath = path.join(podcastDir, 'episode-registry.json')
  const registry = {
    schema_version: 1,
    active_episode: 'ep48',
    episodes: {
      ep48: {
        episode: 48,
        air_date: '2026-08-21',
        weekday: 'fri',
        slot_type: 'fri',
        previous_published_episode: 'ep47',
        status: activeStatus,
        exception: null,
      },
      ...extraEpisodes,
    },
  }
  fs.writeFileSync(registryPath, `${JSON.stringify(registry, null, 2)}\n`)
  return { podcastDir, registryPath }
}

function run(fixture, args, { exception = null } = {}) {
  let exceptionPath = null
  if (exception) {
    exceptionPath = path.join(fixture.podcastDir, 'exception.json')
    fs.writeFileSync(exceptionPath, `${JSON.stringify(exception, null, 2)}\n`)
  }
  return spawnSync(process.execPath, [
    cli,
    '--podcast-dir', fixture.podcastDir,
    '--registry', fixture.registryPath,
    '--episode-types', episodeTypesPath,
    ...args,
    ...(exceptionPath ? ['--exception-file', exceptionPath] : []),
  ], { encoding: 'utf8' })
}

function normalArgs(overrides = {}) {
  const values = {
    target: 'ep49',
    airDate: '2026-08-26',
    slot: 'wed',
    previousPublished: 'ep48',
    ...overrides,
  }
  return [
    '--target', values.target,
    '--air-date', values.airDate,
    '--slot', values.slot,
    '--previous-published', values.previousPublished,
  ]
}

function scheduleException(reason = '原定時段調整，主持人已明示本集仍計入 episode sequence。') {
  return {
    reason,
    original_slot: '2026-08-26(Wed)',
    replaces: '2026-08-26(Wed) 週三型時段',
    counts_as_episode: true,
    next_normal_slot: '2026-08-28(Fri)',
  }
}

test('成功：明示四個核心參數後 atomic rollover，active readback 是新集', (t) => {
  const fixture = makeFixture(t)
  const child = run(fixture, normalArgs())
  assert.equal(child.status, 0, `${child.stdout}${child.stderr}`)

  const registry = JSON.parse(fs.readFileSync(fixture.registryPath, 'utf8'))
  assert.equal(registry.active_episode, 'ep49')
  assert.deepEqual(registry.episodes.ep49, {
    episode: 49,
    air_date: '2026-08-26',
    weekday: 'wed',
    slot_type: 'wed',
    previous_published_episode: 'ep48',
    status: 'in_production',
    exception: null,
  })
  const contract = loadEpisodeContract({
    podcastDir: fixture.podcastDir,
    episodeArg: 'auto',
    episodeRegistryPath: fixture.registryPath,
    episodeTypesPath,
  })
  assert.equal(contract.episodeArg, 'ep49')
  assert.equal(contract.registry.air_date, '2026-08-26')
  assert.match(child.stdout, /"status": "ROLLOVER_OK"/)
})

test('negative：既有 target 不覆寫；跳號或前導零也拒絕', (t) => {
  const existing = {
    episode: 49,
    air_date: '2026-08-26',
    weekday: 'wed',
    slot_type: 'wed',
    previous_published_episode: 'ep48',
    status: 'planned',
    exception: null,
  }
  let fixture = makeFixture(t, { extraEpisodes: { ep49: existing } })
  let before = fs.readFileSync(fixture.registryPath, 'utf8')
  let child = run(fixture, normalArgs())
  assert.equal(child.status, 2)
  assert.match(child.stderr, /拒絕覆寫/)
  assert.equal(fs.readFileSync(fixture.registryPath, 'utf8'), before)

  fixture = makeFixture(t)
  before = fs.readFileSync(fixture.registryPath, 'utf8')
  child = run(fixture, normalArgs({ target: 'ep50' }))
  assert.equal(child.status, 2)
  assert.match(child.stderr, /拒絕跳號|必須是 ep49/)
  assert.equal(fs.readFileSync(fixture.registryPath, 'utf8'), before)

  child = run(fixture, normalArgs({ target: 'ep049' }))
  assert.equal(child.status, 2)
  assert.match(child.stderr, /必須是 ep<N>/)
  assert.equal(fs.readFileSync(fixture.registryPath, 'utf8'), before)
})

test('negative：air-date weekday 與 slot 不合且沒 exception，stage validation fail-closed 且原檔不變', (t) => {
  const fixture = makeFixture(t)
  const before = fs.readFileSync(fixture.registryPath, 'utf8')
  const child = run(fixture, normalArgs({ airDate: '2026-08-27' }))
  assert.equal(child.status, 2, `${child.stdout}${child.stderr}`)
  assert.match(child.stderr, /偏離|exception|weekday/)
  assert.equal(fs.readFileSync(fixture.registryPath, 'utf8'), before)
  assert.deepEqual(
    fs.readdirSync(fixture.podcastDir).filter((name) => name.includes('.rollover-')),
    [],
  )
})

test('必要 exception：錯 weekday 可明示；previous-published 尚未標 published 也不得默默猜', (t) => {
  let fixture = makeFixture(t)
  let child = run(
    fixture,
    normalArgs({ airDate: '2026-08-27' }),
    { exception: scheduleException() },
  )
  assert.equal(child.status, 0, `${child.stdout}${child.stderr}`)
  assert.equal(
    JSON.parse(fs.readFileSync(fixture.registryPath, 'utf8')).episodes.ep49.weekday,
    'thu',
  )

  fixture = makeFixture(t, { activeStatus: 'in_production' })
  const before = fs.readFileSync(fixture.registryPath, 'utf8')
  child = run(fixture, normalArgs())
  assert.equal(child.status, 2)
  assert.match(child.stderr, /尚未證明已發布|exception-file/)
  assert.equal(fs.readFileSync(fixture.registryPath, 'utf8'), before)

  child = run(fixture, normalArgs(), {
    exception: scheduleException('EP48 已錄但 registry 尚未標 published；主持人明示沿用 ep48。'),
  })
  assert.equal(child.status, 0, `${child.stdout}${child.stderr}`)
})

test('--dry-run 走完整 loadEpisodeContract staged validation，但不改 registry', (t) => {
  const fixture = makeFixture(t)
  const before = fs.readFileSync(fixture.registryPath, 'utf8')
  const child = run(fixture, [...normalArgs(), '--dry-run'])
  assert.equal(child.status, 0, `${child.stdout}${child.stderr}`)
  assert.match(child.stdout, /"status": "DRY_RUN_OK"/)
  assert.equal(fs.readFileSync(fixture.registryPath, 'utf8'), before)
})
