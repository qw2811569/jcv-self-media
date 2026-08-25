#!/usr/bin/env node

import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

const cli = path.join(import.meta.dirname, 'check-active-episode-date.mjs')
const episodeTypesPath = path.join(import.meta.dirname, 'episode-types.json')

function makeFixture(t, entry) {
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'active-episode-date-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  const registryPath = path.join(podcastDir, 'episode-registry.json')
  fs.writeFileSync(registryPath, `${JSON.stringify({
    schema_version: 1,
    active_episode: `ep${entry.episode}`,
    episodes: { [`ep${entry.episode}`]: entry },
  }, null, 2)}\n`)
  return { podcastDir, registryPath }
}

function run(fixture, today) {
  return spawnSync(process.execPath, [
    cli,
    '--today', today,
    '--podcast-dir', fixture.podcastDir,
    '--registry', fixture.registryPath,
    '--episode-types', episodeTypesPath,
  ], { encoding: 'utf8' })
}

function entry(overrides = {}) {
  return {
    episode: 49,
    air_date: '2026-08-26',
    weekday: 'wed',
    slot_type: 'wed',
    previous_published_episode: 'ep48',
    status: 'in_production',
    exception: null,
    ...overrides,
  }
}

test('active air_date、weekday、slot 都等於 TODAY 才放行', (t) => {
  const fixture = makeFixture(t, entry())
  const child = run(fixture, '2026-08-26')
  assert.equal(child.status, 0, `${child.stdout}${child.stderr}`)
  assert.match(child.stdout, /ACTIVE_EPISODE_DATE_OK ep49 2026-08-26\(wed\) slot=wed/)
})

test('P0 negative：現況 past active ep48(2026-08-21) 不得在 2026-08-26 scheduler 重跑', (t) => {
  const fixture = makeFixture(t, entry({
    episode: 48,
    air_date: '2026-08-21',
    weekday: 'fri',
    slot_type: 'fri',
    previous_published_episode: 'ep47',
  }))
  const child = run(fixture, '2026-08-26')
  assert.equal(child.status, 2, `${child.stdout}${child.stderr}`)
  assert.match(child.stderr, /ACTIVE_EPISODE_DATE_MISMATCH/)
  assert.match(child.stderr, /拒絕重跑舊集/)
})

test('negative：TODAY 對了但 slot/date 錯也由 canonical loader fail-closed', (t) => {
  const fixture = makeFixture(t, entry({ slot_type: 'fri' }))
  const child = run(fixture, '2026-08-26')
  assert.equal(child.status, 2, `${child.stdout}${child.stderr}`)
  assert.match(child.stderr, /偏離|exception|slot/i)
})
