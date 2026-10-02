import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'

const script = path.join(import.meta.dirname, 'ensure-production-episode.mjs')
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'episode-autostart-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.mkdirSync(path.join(root, 'tools'))
  fs.copyFileSync(path.join(import.meta.dirname, 'episode-types.json'), path.join(root, 'tools/episode-types.json'))
  const episodes = Object.fromEntries([
    [53, '2026-09-09', 'wed', 'published'], [54, '2026-09-11', 'fri', 'in_production'],
  ].map(([episode, air_date, slot_type, status]) => [`ep${episode}`, {
    episode, air_date, weekday: slot_type, slot_type, status,
    previous_published_episode: `ep${episode - 1}`, exception: null,
  }]))
  fs.writeFileSync(path.join(root, 'episode-registry.json'), JSON.stringify({ schema_version: 1, active_episode: 'ep54', episodes }))
  const run = (today, mode = '--write') => spawnSync(process.execPath, [script, '--podcast-dir', root, '--today', today, mode], { encoding: 'utf8' })
  const read = () => fs.readFileSync(path.join(root, 'episode-registry.json'), 'utf8')
  return { root, run, read }
}
test('真 CLI：9/15 T-1 → EP55；9/16 重試不改 bytes；9/17 → EP56；9/18 重試', (t) => {
  const f = fixture(t)
  const before = f.read()
  let result = f.run('2026-09-15', '--check')
  assert.equal(result.status, 0, result.stderr)
  assert.equal(JSON.parse(result.stdout).episode, 'ep55')
  assert.equal(f.read(), before)
  result = f.run('2026-09-15')
  assert.equal(result.status, 0, result.stderr)
  let registry = JSON.parse(f.read())
  assert.equal(registry.episodes.ep54.status, 'in_production')
  assert.equal(registry.episodes.ep55.previous_published_episode, 'ep53')
  const wedBytes = f.read()
  assert.equal(f.run('2026-09-16').status, 0)
  assert.equal(f.read(), wedBytes)
  result = f.run('2026-09-17')
  assert.equal(result.status, 0, result.stderr)
  registry = JSON.parse(f.read())
  assert.equal(registry.active_episode, 'ep56')
  assert.equal(registry.episodes.ep56.air_date, '2026-09-18')
  const friBytes = f.read()
  assert.equal(f.run('2026-09-18').status, 0)
  assert.equal(f.read(), friBytes)
})
test('錄製當天維持 EP54；不得因想準備下集提早切 active', (t) => {
  const f = fixture(t); const before = f.read()
  assert.equal(f.run('2026-09-11').status, 0)
  assert.equal(f.read(), before)
})
test('漏一週、錯日期、未登記同名資料夾均不覆寫', (t) => {
  const f = fixture(t); const before = f.read()
  for (const date of ['2026-09-22', '2026-02-30']) assert.equal(f.run(date).status, 2)
  fs.mkdirSync(path.join(f.root, 'ep55'))
  assert.equal(f.run('2026-09-15').status, 2)
  assert.equal(f.read(), before)
})
