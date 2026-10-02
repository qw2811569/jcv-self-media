import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { assertIsolatedReplayRoot } from './check-replay-isolation.mjs'
import { acquireGuard, releaseGuard } from './cowork-session-guard.mjs'

function fixture(t) {
  const base = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'replay-test-'))
  t.after(() => fs.rmSync(base, { recursive: true, force: true }))
  const root = path.join(base, '.tmp/friday-replay-test/docs/self-media/podcast')
  fs.mkdirSync(path.join(root, 'ep52/cowork'), { recursive: true })
  const put = (p, value) => fs.writeFileSync(path.join(root, p), JSON.stringify(value))
  const pin = (p, value) => {
    put(p, value)
    const bytes = fs.readFileSync(path.join(root, p))
    return { path: p, sha256: crypto.createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length }
  }
  const receipt = {
    schema_version: 'isolated-replay-receipt/1', mode: 'isolated-replay', source_episode: 'ep52',
    air_date: '2026-09-04', historical_as_of: '2026-09-04', replay_built_at: '2026-09-07T02:00:00Z',
    operator: 'unit test', reason: 'historical replay',
    source_preclose: pin('ep52/editorial-intake.preclose.json', { air_date: '2026-09-04(Fri)', captured_at: '2026-09-04T11:00:00+08:00' }),
    refetched_postclose: pin('ep52/editorial-intake.postclose-delta.json', { air_date: '2026-09-04(Fri)', built_at: '2026-09-07T09:00:00+08:00' }),
  }
  const registry = { active_episode: 'ep53', episodes: { ep52: { air_date: '2026-09-04', status: 'published' } } }
  put('episode-registry.json', registry)
  put('replay-receipt.json', receipt)
  return { root, base, receipt, registry, put, pin, check: () => assertIsolatedReplayRoot({ podcastDir: root, episodeArg: 'ep52' }) }
}

test('real copied CLI accepts exact historical episode and preserves registry', t => {
  const f = fixture(t), before = fs.readFileSync(path.join(f.root, 'episode-registry.json'))
  assert.equal(f.check().sourceEpisode, 'ep52')
  fs.mkdirSync(path.join(f.root, 'tools'))
  fs.copyFileSync(path.join(import.meta.dirname, 'check-replay-isolation.mjs'), path.join(f.root, 'tools/check-replay-isolation.mjs'))
  const result = spawnSync(process.execPath, ['tools/check-replay-isolation.mjs', '--episode', 'ep52', '--podcast-dir', f.root], { cwd: f.root, encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /REPLAY_ISOLATION_PASS ep52/)
  assert.deepEqual(fs.readFileSync(path.join(f.root, 'episode-registry.json')), before)
})

for (const [name, change, error] of [
  ['future clock', r => { r.replay_built_at = '2099-09-07T02:00:00Z' }, /FUTURE/],
  ['same day disguised as historical', r => { r.replay_built_at = '2026-09-04T15:00:00Z' }, /NOT_HISTORICAL/],
  ['fake mode', r => { r.mode = 'production' }, /RECEIPT_MODE/],
  ['different episode', r => { r.source_episode = 'ep54' }, /EPISODE_MISMATCH/],
  ['different cutoff', r => { r.historical_as_of = '2026-09-03' }, /AIR_DATE/],
  ['undeclared receipt keys', r => { r.extra = true }, /RECEIPT_SCHEMA/],
  ['escaping source', r => { r.source_preclose.path = '../ep52/editorial-intake.preclose.json' }, /SOURCE_REF/],
]) test('reject ' + name, t => {
  const f = fixture(t)
  change(f.receipt); f.put('replay-receipt.json', f.receipt)
  assert.throws(f.check, error)
})

test('reject changed bytes and old postclose disguised as refetch', t => {
  const f = fixture(t)
  const old = { air_date: '2026-09-04(Fri)', built_at: '2026-09-04T18:00:00+08:00' }
  f.put('ep52/editorial-intake.postclose-delta.json', old)
  assert.throws(f.check, /SOURCE_DRIFT/)
  f.receipt.refetched_postclose = f.pin('ep52/editorial-intake.postclose-delta.json', old)
  f.put('replay-receipt.json', f.receipt)
  assert.throws(f.check, /NOT_REAL_REFETCH/)
})

test('reject registry drift, symbolic aliases and lookalike xtmp', t => {
  const f = fixture(t)
  f.registry.episodes.ep52.air_date = '2026-09-09'; f.put('episode-registry.json', f.registry)
  assert.throws(f.check, /REGISTRY_DATE/)
  fs.symlinkSync(f.root, path.join(f.base, 'alias'))
  assert.throws(() => assertIsolatedReplayRoot({ podcastDir: path.join(f.base, 'alias'), episodeArg: 'ep52' }), /SYMLINK/)
  const lookalike = path.join(f.base, 'xtmp/friday-replay-test/docs/self-media/podcast')
  fs.mkdirSync(lookalike, { recursive: true })
  assert.throws(() => assertIsolatedReplayRoot({ podcastDir: lookalike, episodeArg: 'ep52' }), /DEDICATED_LAYOUT/)
})

test('guard remains production-safe; exact replay preserves contention and owner release', t => {
  const f = fixture(t)
  assert.throws(() => acquireGuard({ podcastDirArg: f.root, episodeArg: 'ep52' }), /status=published/)
  assert.throws(() => acquireGuard({ podcastDirArg: path.resolve(import.meta.dirname, '..'), episodeArg: 'ep52', replay: true }), /DEDICATED_LAYOUT/)
  assert.throws(() => acquireGuard({ podcastDirArg: f.root, episodeArg: 'auto', replay: true }), /EPISODE_MISMATCH/)
  const owner = acquireGuard({ podcastDirArg: f.root, episodeArg: 'ep52', replay: true })
  assert.throws(() => acquireGuard({ podcastDirArg: f.root, episodeArg: 'ep52', replay: true }), /BUSY/)
  assert.throws(() => releaseGuard({ podcastDirArg: f.root, episodeArg: 'ep52', token: 'wrong' }), /token 不符/)
  releaseGuard({ podcastDirArg: f.root, episodeArg: 'ep52', token: owner.token })
  assert.equal(fs.existsSync(owner.lockDir), false)
})
