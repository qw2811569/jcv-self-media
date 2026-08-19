#!/usr/bin/env node

import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

function makeFixture(t, { gateExit }) {
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mark-published-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  const toolsDir = path.join(podcastDir, 'tools')
  const episodeDir = path.join(podcastDir, 'ep44')
  fs.mkdirSync(toolsDir)
  fs.mkdirSync(episodeDir)
  fs.copyFileSync(path.join(import.meta.dirname, 'mark-published.mjs'), path.join(toolsDir, 'mark-published.mjs'))
  fs.writeFileSync(
    path.join(toolsDir, 'ep-deliverables.check-all.mjs'),
    `console.error('CHECK-ALL fixture exit ${gateExit} args=' + JSON.stringify(process.argv.slice(2)))\nprocess.exit(${gateExit})\n`,
  )
  const cardPath = path.join(episodeDir, 'card.html')
  fs.writeFileSync(cardPath, '<html>fixture</html>\n')
  const snapPath = path.join(episodeDir, 'published-calls.json')
  const snapshot = {
    card_source: 'ep44/card.html',
    card_html_sha256: createHash('sha256').update(fs.readFileSync(cardPath)).digest('hex'),
    calls: [{ code: '2330' }],
  }
  const original = `${JSON.stringify(snapshot, null, 2)}\n`
  fs.writeFileSync(snapPath, original)
  const child = spawnSync(
    process.execPath,
    [path.join(toolsDir, 'mark-published.mjs'), 'ep44'],
    { encoding: 'utf8' },
  )
  return { child, snapPath, original }
}

test('negative：aggregate/release receipt gate 紅時 mark-published 不得改 snapshot', (t) => {
  const fixture = makeFixture(t, { gateExit: 1 })
  assert.equal(fixture.child.status, 1, `${fixture.child.stdout}${fixture.child.stderr}`)
  assert.match(`${fixture.child.stdout}${fixture.child.stderr}`, /BLOCK: release preflight 未過/)
  assert.match(`${fixture.child.stdout}${fixture.child.stderr}`, /CHECK-ALL fixture exit 1/)
  assert.match(`${fixture.child.stdout}${fixture.child.stderr}`, /args=\["ep44","--release-preflight"\]/)
  assert.equal(fs.readFileSync(fixture.snapPath, 'utf8'), fixture.original)
})

test('release preflight config error（exit 2）同樣不得改 snapshot', (t) => {
  const fixture = makeFixture(t, { gateExit: 2 })
  assert.equal(fixture.child.status, 1, `${fixture.child.stdout}${fixture.child.stderr}`)
  assert.match(`${fixture.child.stdout}${fixture.child.stderr}`, /BLOCK: release preflight 未過/)
  assert.equal(fs.readFileSync(fixture.snapPath, 'utf8'), fixture.original)
})

test('release preflight 綠後才允許 append-only 發布蓋章', (t) => {
  const fixture = makeFixture(t, { gateExit: 0 })
  assert.equal(fixture.child.status, 0, `${fixture.child.stdout}${fixture.child.stderr}`)
  assert.match(`${fixture.child.stdout}${fixture.child.stderr}`, /args=\["ep44","--release-preflight"\]/)
  const snapshot = JSON.parse(fs.readFileSync(fixture.snapPath, 'utf8'))
  assert.equal(snapshot.published_versions.length, 1)
  assert.equal(snapshot.scored_population_union[0], '2330')
})
