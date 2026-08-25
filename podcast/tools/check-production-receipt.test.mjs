#!/usr/bin/env node

import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

const toolsDir = import.meta.dirname

function sha256(file) {
  return createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}

function makeFixture(t) {
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'production-receipt-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  const fixtureTools = path.join(podcastDir, 'tools')
  const episodeDir = path.join(podcastDir, 'ep41')
  fs.mkdirSync(path.join(fixtureTools, 'lib'), { recursive: true })
  fs.mkdirSync(episodeDir)
  for (const relative of [
    'check-production-receipt.mjs',
    'episode-types.json',
    'run-slot.mjs',
  ]) {
    fs.copyFileSync(path.join(toolsDir, relative), path.join(fixtureTools, relative))
  }
  fs.copyFileSync(
    path.join(toolsDir, 'lib', 'episode-contract.mjs'),
    path.join(fixtureTools, 'lib', 'episode-contract.mjs'),
  )
  fs.copyFileSync(
    path.join(toolsDir, 'lib', 'production-receipt.mjs'),
    path.join(fixtureTools, 'lib', 'production-receipt.mjs'),
  )
  fs.copyFileSync(
    path.join(toolsDir, '..', 'episode-registry.json'),
    path.join(podcastDir, 'episode-registry.json'),
  )
  const files = [
    ['recording-market-pack.json', '{"recording":true}\n'],
    ['market-pack.json', '{"market":true}\n'],
    ['sector-board.json', '{"sector":true}\n'],
    ['weekly-scorecard-2026-07-29-data.json', '{"scorecard":true}\n'],
    ['EP41-每週對帳單-2026-07-29.html', '<html>scorecard</html>\n'],
    ['EP41-每週對帳單-2026-07-29.jpg', 'jpeg fixture\n'],
  ]
  for (const [name, body] of files) fs.writeFileSync(path.join(episodeDir, name), body)

  const evidence = (id, lane, patterns, names) => ({
    id,
    lane,
    state: 'canonical',
    patterns,
    files: names.map((name) => ({ path: `ep41/${name}`, sha256: sha256(path.join(episodeDir, name)) })),
  })
  const receipt = {
    schema_version: 'production-run-receipt/v2',
    episode: 'ep41',
    slot_type: 'wed',
    started_at: '2026-08-08T01:00:00.000Z',
    completed_at: '2026-08-08T01:00:01.000Z',
    node: { exec_path: process.execPath, version: process.version },
    runner: { path: 'tools/run-slot.mjs', sha256: sha256(path.join(fixtureTools, 'run-slot.mjs')) },
    contract: {
      episode_types_sha256: sha256(path.join(fixtureTools, 'episode-types.json')),
      episode_registry_sha256: sha256(path.join(podcastDir, 'episode-registry.json')),
    },
    disposition: 'REVIEW_REQUIRED',
    requested_lane: 'all',
    recording_data_status: 'READY',
    release_data_status: 'READY',
    ran: ['fixture-producer'],
    failures: [],
    artifacts: [
      evidence('recordingMarketPack', 'recording', ['recording-market-pack.json'], ['recording-market-pack.json']),
      evidence('marketPack', 'release', ['market-pack.json'], ['market-pack.json']),
      evidence('sectorBoard', 'release', ['sector-board.json'], ['sector-board.json']),
      evidence(
        'weeklyScorecard',
        'release',
        ['weekly-scorecard-*-data.json', 'EP{episode}-每週對帳單-*.html', 'EP{episode}-每週對帳單-*.jpg'],
        [
          'weekly-scorecard-2026-07-29-data.json',
          'EP41-每週對帳單-2026-07-29.html',
          'EP41-每週對帳單-2026-07-29.jpg',
        ],
      ),
    ],
  }
  const receiptPath = path.join(episodeDir, 'production-run-receipt.json')
  fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
  const run = () => spawnSync(
    process.execPath,
    [path.join(fixtureTools, 'check-production-receipt.mjs'), 'ep41', '--podcast-dir', podcastDir],
    { encoding: 'utf8' },
  )
  return { podcastDir, fixtureTools, episodeDir, receiptPath, receipt, run }
}

test('canonical receipt 與 runner/contract/artifact exact equality 全部一致才 PASS', (t) => {
  const fixture = makeFixture(t)
  const child = fixture.run()
  assert.equal(child.status, 0, `${child.stdout}${child.stderr}`)
  assert.match(child.stdout, /PASS production receipt ep41 slot=wed/)
})

test('legacy v1 receipt 仍可驗；v1 不得偽造 v2 lane/status 欄位', (t) => {
  const fixture = makeFixture(t)
  fixture.receipt.schema_version = 'production-run-receipt/v1'
  delete fixture.receipt.requested_lane
  delete fixture.receipt.recording_data_status
  delete fixture.receipt.release_data_status
  for (const artifact of fixture.receipt.artifacts) delete artifact.lane
  fs.writeFileSync(fixture.receiptPath, `${JSON.stringify(fixture.receipt, null, 2)}\n`)
  let child = fixture.run()
  assert.equal(child.status, 0, `${child.stdout}${child.stderr}`)

  fixture.receipt.recording_data_status = 'READY'
  fs.writeFileSync(fixture.receiptPath, `${JSON.stringify(fixture.receipt, null, 2)}\n`)
  child = fixture.run()
  assert.equal(child.status, 1)
  assert.match(child.stderr, /schema 未宣告欄位：recording_data_status/)
})

test('negative：BLOCKED producer receipt 不得被 release gate 接受', (t) => {
  const fixture = makeFixture(t)
  fixture.receipt.disposition = 'BLOCKED'
  fs.writeFileSync(fixture.receiptPath, `${JSON.stringify(fixture.receipt, null, 2)}\n`)
  const child = fixture.run()
  assert.equal(child.status, 1, `${child.stdout}${child.stderr}`)
  assert.match(`${child.stdout}${child.stderr}`, /disposition 必須是 REVIEW_REQUIRED，收到 BLOCKED/)
})

test('negative：receipt 後 artifact 被改寫，hash mismatch 必須紅', (t) => {
  const fixture = makeFixture(t)
  fs.appendFileSync(path.join(fixture.episodeDir, 'market-pack.json'), 'tampered\n')
  const child = fixture.run()
  assert.equal(child.status, 1, `${child.stdout}${child.stderr}`)
  assert.match(`${child.stdout}${child.stderr}`, /market-pack\.json sha256 不一致/)
})

test('negative：contract source 漂移，舊 receipt 不得繼續通過', (t) => {
  const fixture = makeFixture(t)
  fs.appendFileSync(path.join(fixture.podcastDir, 'episode-registry.json'), '\n')
  const child = fixture.run()
  assert.equal(child.status, 1, `${child.stdout}${child.stderr}`)
  assert.match(`${child.stdout}${child.stderr}`, /episode_registry_sha256 不一致/)
})

test('negative：receipt schema 是 closed object，未知欄位必須紅', (t) => {
  const fixture = makeFixture(t)
  fixture.receipt.release_ready = true
  fs.writeFileSync(fixture.receiptPath, `${JSON.stringify(fixture.receipt, null, 2)}\n`)
  const child = fixture.run()
  assert.equal(child.status, 1, `${child.stdout}${child.stderr}`)
  assert.match(`${child.stdout}${child.stderr}`, /schema 未宣告欄位：release_ready/)
})
