import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { prepareRevealInputs, parseArgs } from './prepare-reveal-inputs.mjs'

const productionRoot = path.resolve(import.meta.dirname, '..')
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'prepare-reveal-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.mkdirSync(path.join(root, 'tools/lib'), { recursive: true })
  for (const file of ['tools/episode-types.json', 'tools/check-definition-lock.mjs', 'tools/init-reveal-adjudication.mjs', 'tools/lib/episode-contract.mjs', 'tools/lib/evaluation-plan.mjs']) fs.copyFileSync(path.join(productionRoot, file), path.join(root, file))
  fs.mkdirSync(path.join(root, 'ep52')); fs.mkdirSync(path.join(root, 'ep54'))
  const write = (rel, value) => fs.writeFileSync(path.join(root, rel), `${JSON.stringify(value, null, 2)}\n`)
  const read = (rel) => JSON.parse(fs.readFileSync(path.join(root, rel)))
  write('episode-registry.json', { schema_version: 1, active_episode: 'ep54', episodes: {
    ep52: { episode: 52, air_date: '2026-09-04', weekday: 'fri', slot_type: 'fri', previous_published_episode: 'ep51', status: 'published', exception: null },
    ep54: { episode: 54, air_date: '2026-09-11', weekday: 'fri', slot_type: 'fri', previous_published_episode: 'ep52', status: 'in_production', exception: null },
  } })
  fs.writeFileSync(path.join(root, 'ep52/card.html'), '<p>frozen card</p>')
  write('ep52/published-calls.json', {
    episode: 'EP52', forecast_role_policy: 'quadrants-v2', published_at: null, published_versions: [],
    window: { start: '2026-09-07', end: '2026-09-11' }, card_source: 'ep52/card.html',
    card_html_sha256: createHash('sha256').update('<p>frozen card</p>').digest('hex'),
    calls: [{ code: '2455', call_id: 'EP52-2455', scored: true }, { code: '9999', call_id: 'EP52-9999', scored: false }],
  })
  write('ep52/forecast-contracts.json', {
    episode: 'EP52', parent_population: 'published-calls.json', window: { start: '2026-09-07', end: '2026-09-11' },
    benchmark: 'profile-specific', evaluation_order: ['data_pending', 'invalidation', 'threshold', 'large_hit_upgrade'],
    contracts: [{ call_id: 'EP52-2455', contract_profile: 'q2@1' }], profile_snapshots: { 'q2@1': {} },
  })
  const options = { podcastDir: root, episodeArg: 'ep54', sourceArg: 'ep52', priceStart: '2026-09-04', now: new Date('2026-09-11T09:00:00Z') }
  return { root, options, write, read }
}
test('preview不寫檔；真作業日、scored=true、來源hash，不編造公開與績效', (t) => {
  const f = fixture(t)
  const { lock, status } = prepareRevealInputs(f.options)
  assert.equal(status, 'PREVIEW'); assert.equal(lock.locked_at, '2026-09-11')
  assert.deepEqual(lock.scoring_population.codes, ['2455'])
  assert.match(lock.scoring_population.source_contract_snapshot.sha256, /^[a-f0-9]{64}$/)
  assert.equal(lock.price_window.start_expected, '2026-09-04')
  assert.equal(fs.existsSync(path.join(f.root, 'ep54/definition-lock.json')), false)
  assert.equal(Object.hasOwn(lock, 'hit_rate_pct'), false)
  assert.equal(f.read('ep52/published-calls.json').published_at, null)
})
test('建立後既有check-definition及init-adjudication真CLI可消費；拒overwrite、check保留日期', (t) => {
  const f = fixture(t)
  assert.equal(prepareRevealInputs({ ...f.options, write: true }).status, 'CREATED')
  for (const tool of ['check-definition-lock.mjs', 'init-reveal-adjudication.mjs']) {
    const run = spawnSync(process.execPath, [path.join(f.root, 'tools', tool), 'ep54'], { encoding: 'utf8' })
    assert.equal(run.status, 0, `${tool}\n${run.stdout}\n${run.stderr}`)
  }
  assert.equal(f.read('ep54/reveal-adjudication.json').post_result_adjudication, null)
  assert.throws(() => prepareRevealInputs({ ...f.options, write: true }), /REFUSE_OVERWRITE/)
  assert.equal(prepareRevealInputs({ ...f.options, check: true, now: new Date('2026-09-12T09:00:00Z') }).lock.locked_at, '2026-09-11')
})
for (const [name, mutate, pattern] of [
  ['missing scored', (f) => { const j=f.read('ep52/published-calls.json'); delete j.calls[0].scored; f.write('ep52/published-calls.json',j) }, /scored boolean/],
  ['duplicate code', (f) => { const j=f.read('ep52/published-calls.json'); j.calls.push(j.calls[0]); f.write('ep52/published-calls.json',j) }, /重複/],
  ['contract population drift', (f) => { const j=f.read('ep52/forecast-contracts.json'); j.contracts=[]; f.write('ep52/forecast-contracts.json',j) }, /scored母體/],
  ['window mismatch', (f) => { const j=f.read('ep52/forecast-contracts.json'); j.window.end='2026-09-10'; f.write('ep52/forecast-contracts.json',j) }, /window/],
  ['card bytes drift', (f) => fs.writeFileSync(path.join(f.root,'ep52/card.html'),'changed'), /HTML SHA/],
  ['missing profile', (f) => { const j=f.read('ep52/forecast-contracts.json'); j.profile_snapshots={}; f.write('ep52/forecast-contracts.json',j) }, /profile_snapshot/],
  ['published target', (f) => { const j=f.read('episode-registry.json'); j.episodes.ep54.status='published'; f.write('episode-registry.json',j) }, /已發布/],
]) test(name, (t) => { const f=fixture(t); mutate(f); assert.throws(()=>prepareRevealInputs({...f.options,write:true}),pattern); assert.equal(fs.existsSync(path.join(f.root,'ep54/definition-lock.json')),false) })
test('check拒絕source更新，price-start不冒稱官方已驗', (t) => {
  const f=fixture(t); prepareRevealInputs({...f.options,write:true})
  const j=f.read('ep52/forecast-contracts.json'); j.note='modified'; f.write('ep52/forecast-contracts.json',j)
  assert.throws(()=>prepareRevealInputs({...f.options,check:true}),/source_contract_snapshot/)
  assert.throws(()=>prepareRevealInputs({...f.options,priceStart:'2026-09-07'}),/順序/)
})
test('CLI只接明確參數；拒絕根路徑覆寫與write/check同時', () => {
  assert.deepEqual(parseArgs(['--episode','ep54','--source','ep52','--price-start','2026-09-04','--write']),{episodeArg:'ep54',sourceArg:'ep52',priceStart:'2026-09-04',write:true})
  assert.throws(()=>parseArgs(['--podcast-dir','/tmp']),/無效參數/)
  assert.throws(()=>parseArgs(['--write','--check']),/不可同時/)
})
test('previous-window用source觀察窗exact選擇，不按EP-2；零或多match拒絕', (t) => {
  const f=fixture(t)
  assert.equal(prepareRevealInputs({...f.options,sourceArg:'previous-window'}).lock.scoring_population.source_episode,'EP52')
  const p=f.read('ep52/published-calls.json'); p.window.end='2026-09-10'; f.write('ep52/published-calls.json',p)
  assert.throws(()=>prepareRevealInputs({...f.options,sourceArg:'previous-window'}),/找到 0/)
  p.window.end='2026-09-11'; f.write('ep52/published-calls.json',p)
  const r=f.read('episode-registry.json'); r.episodes.ep50={...r.episodes.ep52,episode:50,air_date:'2026-08-28',previous_published_episode:'ep49'}; f.write('episode-registry.json',r)
  fs.mkdirSync(path.join(f.root,'ep50')); f.write('ep50/published-calls.json',{...p,episode:'EP50'})
  assert.throws(()=>prepareRevealInputs({...f.options,sourceArg:'previous-window'}),/找到 2/)
})

test('已確認雙市場休市：開獎窗綁最後完整交易日，不要求休市日假收盤', (t) => {
  const f = fixture(t)
  const registry = f.read('episode-registry.json')
  registry.episodes.ep54.air_date = '2026-09-25'
  f.write('episode-registry.json', registry)
  for (const file of ['ep52/published-calls.json', 'ep52/forecast-contracts.json']) {
    const value = f.read(file)
    value.window = { start: '2026-09-21', end: '2026-09-24' }
    f.write(file, value)
  }
  const result = prepareRevealInputs({
    ...f.options,
    sourceArg: 'previous-window',
    now: new Date('2026-09-25T05:00:00Z'),
  })
  assert.equal(result.lock.evaluation_window.end, '2026-09-24')
  assert.equal(result.lock.price_window.end, '2026-09-24')
})
