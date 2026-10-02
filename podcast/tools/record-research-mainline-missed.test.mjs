import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { recordMissedIssuance } from './record-research-mainline-missed.mjs'
import { validateResearchMainlineSettlement } from './lib/research-mainline-strategy.mjs'
const policyRel = 'data/strategy-evaluation/research-mainline-shadow-policy-v1.json'
const indexRel = 'data/strategy-evaluation/research-mainline-shadow-index.json'
// 正式 index 在 2026-10-03 已結算出 EP60（seq 5）。這兩條要測的是「EP60 截止當下還沒有紀錄」，
// 所以複製正式 index 後截掉 EP60 的 entry，不能隨正式資料長大而變紅（Codex R8 G 類）。
function withoutEp60(index) {
  return { ...index, entries: index.entries.filter(entry => entry.episode !== 'ep60') }
}
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'missed-issuance-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.mkdirSync(path.join(root, 'data/strategy-evaluation'), { recursive: true })
  fs.mkdirSync(path.join(root, 'ep52'))
  const policyRaw = fs.readFileSync(path.resolve(import.meta.dirname, '..', policyRel))
  const policy = JSON.parse(policyRaw)
  fs.writeFileSync(path.join(root, policyRel), policyRaw)
  const index = { contract_version: 'research-mainline-shadow-index-v1', strategy_id: policy.strategy_id,
    active_policy_ref: { path: policyRel, sha256: createHash('sha256').update(policyRaw).digest('hex'), version: policy.policy_version }, entries: [], reviews: [] }
  fs.writeFileSync(path.join(root, indexRel), JSON.stringify(index))
  fs.writeFileSync(path.join(root, 'episode-registry.json'), JSON.stringify({ episodes: { ep52: { slot_type: 'fri', air_date: '2026-09-04' } } }))
  return { root, options: { podcastDir: root, episode: 'ep52', reason: 'Fixture: deadline passed without issuance', now: new Date('2026-09-05T00:00:00+08:00') } }
}
test('preview is read-only; write appends a real MISSED record, never CASH or fake calls', t => {
  const f = fixture(t)
  const before = fs.readFileSync(path.join(f.root, indexRel))
  const preview = recordMissedIssuance(f.options)
  assert.equal(preview.status, 'MISSED_ISSUANCE')
  assert.deepEqual(preview.settlement.results, [])
  assert.equal(preview.settlement.issuance_ref, null)
  assert.ok(fs.readFileSync(path.join(f.root, indexRel)).equals(before))
  assert.equal(fs.existsSync(path.join(f.root, preview.settlement_ref.path)), false)
  const result = recordMissedIssuance({ ...f.options, write: true })
  assert.equal(result.settlement.settled_at, '2026-09-04T16:00:00.000Z')
  const index = JSON.parse(fs.readFileSync(path.join(f.root, indexRel)))
  assert.equal(index.entries.length, 1)
  assert.equal(index.entries[0].issuance_ref, null)
  assert.deepEqual(index.entries[0].settlement_ref, result.settlement_ref)
  assert.doesNotThrow(() => validateResearchMainlineSettlement(result.settlement))
  assert.throws(() => recordMissedIssuance({ ...f.options, write: true }), /already has authority/)
})
test('cutoff, missing reason, non-Friday, skipped sequence and policy drift are rejected', t => {
  const f = fixture(t)
  assert.throws(() => recordMissedIssuance({ ...f.options, now: '2026-09-04T23:59:59+08:00' }), /deadline not passed/)
  assert.throws(() => recordMissedIssuance({ ...f.options, reason: ' ' }), /reason required/)
  const registry = path.join(f.root, 'episode-registry.json')
  fs.writeFileSync(registry, JSON.stringify({ episodes: { ep52: { slot_type: 'wed', air_date: '2026-09-04' } } }))
  assert.throws(() => recordMissedIssuance(f.options), /Friday required/)
  fs.writeFileSync(registry, JSON.stringify({ episodes: { ep52: { slot_type: 'fri', air_date: '2026-09-11' } } }))
  assert.throws(() => recordMissedIssuance({ ...f.options, now: '2026-09-12T00:00:00+08:00' }), /non-consecutive/)
  fs.writeFileSync(registry, JSON.stringify({ episodes: { ep52: { slot_type: 'fri', air_date: '2026-09-04' } } }))
  fs.appendFileSync(path.join(f.root, policyRel), '\n')
  assert.throws(() => recordMissedIssuance(f.options), /policy mismatch/)
})
test('existing issuance, orphan settlement, symlink, or live lock cannot be overwritten', t => {
  const f = fixture(t)
  const issuance = path.join(f.root, 'ep52/research-mainline-shadow-issuance.json')
  fs.writeFileSync(issuance, '{}')
  assert.throws(() => recordMissedIssuance(f.options), /already has authority/)
  fs.unlinkSync(issuance)
  fs.symlinkSync(path.join(f.root, policyRel), issuance)
  assert.throws(() => recordMissedIssuance(f.options), /symlink rejected/)
  fs.unlinkSync(issuance)
  fs.mkdirSync(path.join(f.root, 'data/strategy-evaluation/.process-settlement-lock'))
  assert.throws(() => recordMissedIssuance({ ...f.options, write: true }), /EEXIST/)
  assert.equal(fs.existsSync(path.join(f.root, 'ep52/research-mainline-shadow-settlement.json')), false)
})
test('concurrent index edit is preserved and an interrupted settlement is never silently overwritten', t => {
  const f = fixture(t)
  const indexPath = path.join(f.root, indexRel)
  const before = fs.readFileSync(indexPath, 'utf8')
  const originalWrite = fs.writeFileSync
  t.mock.method(fs, 'writeFileSync', (file, ...args) => {
    const result = originalWrite(file, ...args)
    if (String(file).endsWith('/ep52/research-mainline-shadow-settlement.json')) fs.appendFileSync(indexPath, '\n')
    return result
  })
  assert.throws(() => recordMissedIssuance({ ...f.options, write: true }), /stale index/)
  assert.equal(fs.readFileSync(indexPath, 'utf8'), `${before}\n`)
  assert.equal(fs.existsSync(path.join(f.root, 'data/strategy-evaluation/.process-settlement-lock')), false)
  assert.throws(() => recordMissedIssuance(f.options), /already has authority/)
})

test('v2 休市週不能被過期漏發工具自動寫成 MISSED', t => {
  const f = fixture(t)
  const realRoot = path.resolve(import.meta.dirname, '..')
  const index = withoutEp60(JSON.parse(fs.readFileSync(path.join(realRoot, indexRel))))
  const v2Path = 'data/strategy-evaluation/research-mainline-shadow-policy-v2.json'
  index.active_policy_ref = { path: v2Path, version: 'research-mainline-shadow-v2',
    sha256: createHash('sha256').update(fs.readFileSync(path.join(realRoot, v2Path))).digest('hex') }
  const realIndex = Buffer.from(JSON.stringify(index))
  const active = index.active_policy_ref
  const activePolicy = JSON.parse(fs.readFileSync(path.join(realRoot, active.path)))
  for (const rel of [active.path, activePolicy.revision.authority_ref.path]) {
    fs.copyFileSync(path.join(realRoot, rel), path.join(f.root, rel))
  }
  fs.writeFileSync(path.join(f.root, indexRel), realIndex)
  fs.mkdirSync(path.join(f.root, 'ep60'))
  fs.writeFileSync(path.join(f.root, 'episode-registry.json'), JSON.stringify({ episodes: {
    ep60: { slot_type: 'fri', air_date: '2026-10-02' },
  } }))
  const options = { ...f.options, episode: 'ep60', now: new Date('2026-10-03T00:01:00+08:00') }
  assert.throws(() => recordMissedIssuance(options), /v2 official calendar required/u)
  const calendarRel = 'ep60/research-mainline-trading-calendar-2026-10-02.json'
  fs.copyFileSync(path.join(realRoot, 'ep58/下週族群風向/twse-holiday-schedule.json'), path.join(f.root, calendarRel))
  assert.throws(() => recordMissedIssuance(options), /交裁決/u)
  assert.equal(fs.existsSync(path.join(f.root, 'ep60/research-mainline-shadow-settlement.json')), false)
  assert.ok(fs.readFileSync(path.join(f.root, indexRel)).equals(realIndex))
})

test('v3 週五休市但週四開市時仍有選股週；逾期未發可記 MISSED，不能誤判規則缺口', t => {
  const f = fixture(t)
  const realRoot = path.resolve(import.meta.dirname, '..')
  const realIndex = Buffer.from(JSON.stringify(withoutEp60(JSON.parse(fs.readFileSync(path.join(realRoot, indexRel))))))
  const active = JSON.parse(realIndex).active_policy_ref
  for (const rel of [
    'data/strategy-evaluation/research-mainline-shadow-policy-v2.json',
    'data/strategy-evaluation/research-mainline-shadow-v2-amendment-authority-2026-09-25.json',
    active.path,
    'data/strategy-evaluation/research-mainline-shadow-v3-amendment-authority-2026-09-26.json',
  ]) fs.copyFileSync(path.join(realRoot, rel), path.join(f.root, rel))
  fs.writeFileSync(path.join(f.root, indexRel), realIndex)
  fs.mkdirSync(path.join(f.root, 'ep60'))
  fs.writeFileSync(path.join(f.root, 'episode-registry.json'), JSON.stringify({ episodes: {
    ep60: { slot_type: 'fri', air_date: '2026-10-02' },
  } }))
  fs.copyFileSync(path.join(realRoot, 'ep58/下週族群風向/twse-holiday-schedule.json'),
    path.join(f.root, 'ep60/research-mainline-trading-calendar-2026-10-02.json'))
  const preview = recordMissedIssuance({ ...f.options, episode: 'ep60', now: new Date('2026-10-03T00:01:00+08:00') })
  assert.equal(preview.status, 'MISSED_ISSUANCE')
  assert.equal(fs.existsSync(path.join(f.root, 'ep60/research-mainline-shadow-settlement.json')), false)
})
