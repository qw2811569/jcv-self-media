import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { compileSharedResearch, packetHash, readContained, renderSharedResearch,
  todayTaipei, validatePacket, writePacket } from './lib/shared-research.mjs'
import { prepareSharedResearch } from './prepare-shared-research.mjs'

function fixture(t) {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'shared-research-test-'))
  t.after(() => fs.rmSync(workspace, { recursive: true, force: true }))
  const root = path.join(workspace, 'docs/self-media/podcast')
  const put = (relative, value) => {
    const file = path.join(root, relative)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value))
  }
  const asOf = todayTaipei()
  put('產業地圖/data/overview.json', { chain_files: ['test.json'] })
  put('產業地圖/data/chains/test.json', {
    id: 'abf', as_of: asOf, title: '載板', sources: [{ id: 'official', organization: 'fixture', url: 'https://example.invalid' }],
    current_claims: [{ id: 'capacity', text: '有來源的產能研究', source_ids: ['official'], kind: 'fact', status: 'reviewed' }],
    competition: { members: [{ ticker: '8046', name: '南電', role: '角色', competitive_edge: '技術',
      receipt_subject: '公告', next_receipt: '後續交付', invalidation: '條件失效', source_ids: ['official'] }] },
  })
  put('review/error-ledger.jsonl', `${JSON.stringify({ call_id: 'L1', primary_type: 'P1', reveal_date: asOf,
    objective_evidence: 'PRIVATE_POSITION_CANARY', actions: ['PRIVATE_ACTION_CANARY'] })}\n`)
  put('ep54/selection-validation-report.json', {
    schema_version: 'selection-validation-report/v1', market_outcomes_through: asOf, source_refs: [],
    method: { horizon: 'original weekly window' }, limitations: ['不是60日勝率'], decision: { status: 'observe' },
    weeks: [{ source_episode: 52, outcome_start: asOf, outcome_end: asOf }],
    calls: [{ call_id: 'CALL1', source_episode: 52, code: '8046', name: '南電', comparable: false,
      issuance_profile: 'weekly-first-move', final_verdict: 'excluded', exclusion_reason: '缺原發布時間' }],
  })
  return { root, workspace, put, asOf }
}

test('compile deterministic, original windows/exclusions retained, private prose excluded, no network', t => {
  const f = fixture(t)
  const first = compileSharedResearch({ podcastDir: f.root, asOf: f.asOf })
  assert.deepEqual(first, compileSharedResearch({ podcastDir: f.root, asOf: f.asOf }))
  assert.equal(first.records.length, 5)
  assert.equal(first.records.find(r => r.id === 'outcome:CALL1').status, 'historical-excluded')
  assert.equal(first.records.find(r => r.id === 'outcome:CALL1').window.basis, 'weekly-first-move')
  assert.equal(JSON.stringify(first).includes('PRIVATE_'), false)
  assert.match(renderSharedResearch(first, { codes: ['8046'] }), /company:abf:8046/u)
  assert.throws(() => compileSharedResearch({ podcastDir: f.root, asOf: '2020-01-01' }), /CANNOT_BACKDATE/u)
})

test('bad source is quarantined and named; valid independent knowledge remains', t => {
  const f = fixture(t)
  f.put('review/error-ledger.jsonl', 'broken JSON')
  const packet = compileSharedResearch({ podcastDir: f.root, asOf: f.asOf })
  assert.ok(packet.records.some(r => r.kind === 'company_research'))
  assert.equal(packet.records.some(r => r.kind === 'lesson'), false)
  assert.ok(packet.gaps.some(g => g.includes('已審研究教訓 未納入')))
  f.put('ep54/selection-validation-report.json', {
    schema_version: 'selection-validation-report/v1', market_outcomes_through: f.asOf,
    source_refs: [{ path: 'review/error-ledger.jsonl', sha256: 'a'.repeat(64) }],
  })
  const drift = compileSharedResearch({ podcastDir: f.root, asOf: f.asOf })
  assert.ok(drift.gaps.some(g => g.includes('SOURCE_DRIFT')))
  assert.equal(drift.records.some(r => r.kind === 'selection_outcome'), false)
})

test('duplicate ledger IDs are isolated inside their lane instead of blocking the recording packet', t => {
  const f = fixture(t)
  const row = readContained(f.root, 'review/error-ledger.jsonl').toString('utf8')
  f.put('review/error-ledger.jsonl', row + row)
  const packet = compileSharedResearch({ podcastDir: f.root, asOf: f.asOf })
  assert.ok(packet.gaps.some(g => g.includes('已審研究教訓 未納入')))
  assert.equal(packet.records.some(r => r.kind === 'lesson'), false)
  assert.ok(packet.records.some(r => r.kind === 'company_research'))
})

test('only dated, sourced company profiles flow from the dashboard back to podcast research', t => {
  const f = fixture(t)
  fs.mkdirSync(path.join(f.workspace, 'src/data'), { recursive: true })
  fs.writeFileSync(path.join(f.workspace, 'src/data/companyProfiles.json'), JSON.stringify({
    '8227': { name: '巨有科技', industry: 'ASIC設計服務', description: '明確來源的業務', verified_on: f.asOf,
      sources: ['https://example.invalid/official'] },
    '0000': { name: '未驗', description: 'UNVERIFIED_CANARY' },
  }))
  const packet = compileSharedResearch({ podcastDir: f.root, asOf: f.asOf })
  assert.ok(packet.records.some(record => record.id === 'company:directory:8227'))
  assert.ok(packet.sources.some(source => source.path === 'workspace/src/data/companyProfiles.json'))
  assert.equal(JSON.stringify(packet).includes('UNVERIFIED_CANARY'), false)
})

test('semantic validation rejects forged shape, hash, future availability, unknown kind and windows', t => {
  const f = fixture(t)
  const packet = compileSharedResearch({ podcastDir: f.root, asOf: f.asOf })
  for (const mutate of [
    p => { p.records[0].stock_codes = null },
    p => { p.records[0].available_on = '2099-01-01' },
    p => { p.records[0].available_on = '2000-01-01' },
    p => { p.records[0].kind = 'private_trade' },
    p => { p.records[0].source_ids = ['unknown'] },
    p => { p.records[0].window = { start: '2099-01-01', end: '2099-02-01', basis: 'weekly' } },
    p => { p.sources.push(p.sources[0]) },
  ]) {
    const bad = structuredClone(packet)
    mutate(bad)
    bad.source_sha = packetHash(bad)
    assert.throws(() => validatePacket(bad), /SHARED_RESEARCH_/u)
  }
  assert.throws(() => validatePacket({ ...packet, source_sha: 'a'.repeat(64) }), /INVALID_PACKET/u)
  assert.throws(() => validatePacket(packet, { pinnedSha: 'a'.repeat(64) }), /PIN_MISMATCH/u)
})

test('frozen snapshot preserved, retries publish and repair version, missing publisher never blocks local packet', t => {
  const f = fixture(t)
  const options = { podcastDir: f.root, asOf: f.asOf, episode: 'ep55', write: true, publish: true, publishAuthorized: true }
  const first = prepareSharedResearch(options)
  assert.equal(first.publication.status, 'PUBLISHER_MISSING')
  const original = readContained(f.root, first.snapshot)
  fs.mkdirSync(path.join(f.workspace, 'scripts'), { recursive: true })
  fs.writeFileSync(path.join(f.workspace, 'scripts/publish-shared-research.mjs'), '// test stub')
  let calls = 0
  const retry = prepareSharedResearch({ ...options, runner: () => { calls++; return { status: 1 } } })
  assert.equal(calls, 1)
  assert.equal(retry.status, 'FROZEN_REUSED')
  assert.equal(retry.publication.status, 'PUBLISH_PENDING')
  assert.deepEqual(readContained(f.root, first.snapshot), original)
  fs.unlinkSync(path.join(f.root, `data/shared-research/versions/${first.packet.source_sha}.json`))
  prepareSharedResearch({ ...options, runner: () => { calls++; return { status: 0 } } })
  assert.equal(calls, 2)
  assert.ok(fs.existsSync(path.join(f.root, `data/shared-research/versions/${first.packet.source_sha}.json`)))
  const changed = structuredClone(first.packet)
  changed.gaps.push('new source')
  changed.source_sha = packetHash(changed)
  assert.throws(() => writePacket(path.join(f.root, first.snapshot), changed, { immutable: true }), /FROZEN_SNAPSHOT/u)
  writePacket(path.join(f.root, 'data/shared-research/latest.json'), changed)
  const superseded = prepareSharedResearch({ ...options, runner: () => { calls++; return { status: 0 } } })
  assert.equal(superseded.publication.status, 'NEWER_VERSION_PRESERVED')
  assert.equal(calls, 2)
  assert.equal(JSON.parse(readContained(f.root, 'data/shared-research/latest.json')).source_sha, changed.source_sha)
  assert.deepEqual(readContained(f.root, first.snapshot), original)
  assert.throws(() => prepareSharedResearch({ ...options, episode: 'ep54' }), /LEGACY_EPISODE/u)
  f.put('ep56/cowork/brief.research.json', '{}')
  assert.throws(() => prepareSharedResearch({ ...options, episode: 'ep56' }), /CONSUMED_EPISODE/u)
})

test('publisher exit zero without readback is pending; local success never implies VM delivery', t => {
  const f = fixture(t)
  fs.mkdirSync(path.join(f.workspace, 'scripts'), { recursive: true })
  fs.writeFileSync(path.join(f.workspace, 'scripts/publish-shared-research.mjs'), '// test stub')
  const options = { podcastDir: f.root, asOf: f.asOf, episode: 'ep55', write: true, publish: true, publishAuthorized: true }
  const blockedRunner = () => { throw new Error('must not upload without authorization') }
  const pending = prepareSharedResearch({ ...options, publishAuthorized: false, runner: blockedRunner })
  assert.equal(pending.publication.status, 'AWAITING_UPLOAD_AUTHORIZATION')
  const first = prepareSharedResearch({ ...options, runner: () => ({ status: 0 }) })
  assert.equal(first.publication.status, 'PUBLISH_PENDING')
  const local = prepareSharedResearch({ ...options, runner: () => ({ status: 0,
    stdout: JSON.stringify({ source_sha: first.packet.source_sha, publishStatus: 'LOCAL_ONLY',
      readback: { immutableBackend: 'local', latestBackend: 'local', latestPointsHere: true } }) }) })
  assert.equal(local.publication.status, 'PUBLISH_PENDING')
  assert.equal(local.publication.vm_consumer_verified, false)
  let captured
  const remote = prepareSharedResearch({ ...options, runner: (command, args, opts) => {
    captured = { command, args, opts }
    return { status: 0, stdout: JSON.stringify({ source_sha: first.packet.source_sha,
      mode: 'vm', ok: true, publishStatus: 'PUBLISHED_REMOTE',
      remote: { readback: { latestPointsHere: true, immutableBackend: 'remote', latestBackend: 'remote' } } }) }
  } })
  assert.ok(captured.args.includes('--vm'))
  assert.equal(captured.opts.timeout, 60000)
  assert.equal(remote.publication.status, 'PUBLISHED_REMOTE')
  assert.equal(remote.publication.vm_consumer_verified, false)
  assert.equal(remote.publication.storage_readback.latestPointsHere, true)
})

test('Cowork-only copied module works with no workspace import; unsafe source path rejected', t => {
  const f = fixture(t)
  const packet = compileSharedResearch({ podcastDir: f.root, asOf: f.asOf })
  f.put('packet.json', packet)
  fs.copyFileSync(path.join(import.meta.dirname, 'lib/shared-research.mjs'), path.join(f.root, 'reader.mjs'))
  const run = spawnSync(process.execPath, ['--input-type=module', '-e',
    "import fs from 'node:fs'; import {validatePacket} from './reader.mjs'; console.log(validatePacket(JSON.parse(fs.readFileSync('packet.json'))).source_sha)"],
  { cwd: f.root, encoding: 'utf8' })
  assert.equal(run.status, 0, run.stderr)
  assert.equal(run.stdout.trim(), packet.source_sha)
  assert.throws(() => readContained(f.root, '../escape'), /UNSAFE_PATH/u)
  fs.symlinkSync(path.join(f.root, 'packet.json'), path.join(f.root, 'linked.json'))
  assert.throws(() => readContained(f.root, 'linked.json'), /INVALID_SOURCE/u)
  assert.throws(() => writePacket(path.join(f.root, 'linked.json'), packet), /UNSAFE_OUTPUT/u)
})

test('CLI explicit --as-of cannot override episode registry/date', t => {
  const f = fixture(t)
  f.put('episode-registry.json', { episodes: { ep55: { air_date: '2020-01-01' } } })
  const run = spawnSync(process.execPath, [path.join(import.meta.dirname, 'prepare-shared-research.mjs'),
    '--podcast-dir', f.root, '--episode', 'ep55', '--as-of', f.asOf, '--write'], { encoding: 'utf8' })
  assert.equal(run.status, 1)
  assert.match(run.stderr, /EPISODE_DATE_MISMATCH/u)
  assert.equal(fs.existsSync(path.join(f.root, 'ep55/cowork/shared-research.json')), false)
})

test('CLI can retry an old frozen snapshot but cannot rebuild or redate it', t => {
  const f = fixture(t)
  f.put('episode-registry.json', { episodes: { ep55: { air_date: '2020-01-01' } } })
  const core = { as_of: '2020-01-01', sources: [], records: [], gaps: ['historical fixture'] }
  f.put('ep55/cowork/shared-research.json', { schema_version: 'shared-research/v1', ...core, source_sha: packetHash(core) })
  const before = readContained(f.root, 'ep55/cowork/shared-research.json')
  const run = spawnSync(process.execPath, [path.join(import.meta.dirname, 'prepare-shared-research.mjs'),
    '--podcast-dir', f.root, '--episode', 'ep55', '--write', '--publish'], { encoding: 'utf8' })
  assert.equal(run.status, 0, run.stderr)
  assert.match(run.stdout, /FROZEN_REUSED/u)
  assert.deepEqual(readContained(f.root, 'ep55/cowork/shared-research.json'), before)
})
