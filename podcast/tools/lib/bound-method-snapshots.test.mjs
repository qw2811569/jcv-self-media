import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { freezeBoundMethods, hasBoundSourceFreeze, readBoundMethodSnapshots } from './bound-method-snapshots.mjs'
import { selectPriorTranscriptPath } from '../build-cowork-brief.mjs'

const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex')

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'method-snapshots-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const episode = 'ep58'
  fs.mkdirSync(path.join(root, episode, 'cowork'), { recursive: true })
  const method = Buffer.from('current editorial method\n')
  const market = Buffer.from('{"close":123}\n')
  fs.writeFileSync(path.join(root, 'editorial-method.md'), method)
  fs.writeFileSync(path.join(root, episode, 'market-pack.json'), market)
  const brief = { episode, phase: 'research', required_inputs: [
    { role: 'editorial_method', path: 'editorial-method.md', sha256: sha(method), bytes: method.length, producer_lane: 'none' },
    { role: 'market_pack', path: `${episode}/market-pack.json`, sha256: sha(market), bytes: market.length, producer_lane: 'recording' },
  ] }
  const briefPath = path.join(root, episode, 'cowork/brief.research.json')
  fs.writeFileSync(briefPath, `${JSON.stringify(brief)}\n`)
  return { root, podcastDir: root, episode, briefPath, briefSha256: sha(fs.readFileSync(briefPath)), method }
}

test('凍結已綁方法原件，不複製行情；root 後改仍能驗回原版', t => {
  const f = fixture(t)
  const first = freezeBoundMethods(f)
  assert.equal(first.changed, true)
  assert.equal(first.input_count, 1)
  const manifest = JSON.parse(fs.readFileSync(path.join(f.root, first.path), 'utf8'))
  assert.equal(manifest.inputs[0].source_path, 'editorial-method.md')
  assert.equal(fs.readFileSync(path.join(f.root, manifest.inputs[0].snapshot_path), 'utf8'), f.method.toString())
  assert.equal(fs.readdirSync(path.join(f.root, f.episode, 'cowork/method-snapshots')).length, 2)
  fs.writeFileSync(path.join(f.root, 'editorial-method.md'), 'new edition\n')
  assert.equal(freezeBoundMethods(f).changed, false)
})

test('未凍結前 root 方法檔變動時 fail closed，不建立錯版 manifest', t => {
  const f = fixture(t)
  fs.writeFileSync(path.join(f.root, 'editorial-method.md'), 'changed before consume\n')
  assert.throws(() => freezeBoundMethods(f), /METHOD_SNAPSHOT_SOURCE_DRIFT role=editorial_method/u)
  assert.equal(fs.existsSync(path.join(f.root, f.episode, 'cowork/method-snapshots/manifest.json')), false)
})

test('snapshot 損壞或 brief 重綁都不能沿用舊收據', t => {
  const f = fixture(t)
  const first = freezeBoundMethods(f)
  const manifest = JSON.parse(fs.readFileSync(path.join(f.root, first.path), 'utf8'))
  fs.writeFileSync(path.join(f.root, manifest.inputs[0].snapshot_path), 'bad\n')
  assert.throws(() => freezeBoundMethods(f), /METHOD_SNAPSHOT_CORRUPT/u)
  fs.appendFileSync(f.briefPath, ' ')
  assert.throws(() => freezeBoundMethods(f), /METHOD_SNAPSHOT_BRIEF_DRIFT/u)
})

test('方法來源 symlink 不可借用外部檔', t => {
  const f = fixture(t)
  fs.unlinkSync(path.join(f.root, 'editorial-method.md'))
  fs.symlinkSync(path.join(f.root, f.episode, 'market-pack.json'), path.join(f.root, 'editorial-method.md'))
  assert.throws(() => freezeBoundMethods(f), /METHOD_SNAPSHOT_SYMLINK/u)
})

test('source-freeze 缺檔可準備；dangling symlink 不可當成缺檔退回 live 規範', t => {
  const f = fixture(t)
  const marker = path.join(f.root, f.episode, 'cowork/source-freeze.json')
  assert.equal(hasBoundSourceFreeze(f), false)
  fs.symlinkSync(path.join(f.root, 'missing-freeze.json'), marker)
  assert.throws(() => hasBoundSourceFreeze(f), /METHOD_SNAPSHOT_SYMLINK/u)
})

test('已封存 manifest 卻遺失 source-freeze，不可退回 root 方法檔', t => {
  const f = fixture(t)
  freezeBoundMethods(f)
  assert.throws(() => hasBoundSourceFreeze(f), /METHOD_SNAPSHOT_SOURCE_FREEZE_MISSING/u)
})

// D-v2 第 4 項（D2）：前集實錄逐字稿在本集 research 消費時就凍結；EP58–EP60 已簽快照不回溯收緊。
function transcriptFixture(t, episode) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'prior-transcript-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.mkdirSync(path.join(root, episode, 'cowork'), { recursive: true })
  fs.mkdirSync(path.join(root, 'ep59'), { recursive: true })
  const method = Buffer.from('current editorial method\n')
  const transcript = Buffer.from('[00:01] 大家好，歡迎收聽韭菜之聲。\n')
  fs.writeFileSync(path.join(root, 'editorial-method.md'), method)
  fs.writeFileSync(path.join(root, 'ep59', 'ep59.mlx-turbo.txt'), transcript)
  const brief = { episode, phase: 'research', required_inputs: [
    { role: 'editorial_method', path: 'editorial-method.md', sha256: sha(method), bytes: method.length, producer_lane: 'none' },
    { role: 'prior_actual_transcript', path: 'ep59/ep59.mlx-turbo.txt', sha256: sha(transcript), bytes: transcript.length, producer_lane: 'none' },
  ] }
  const briefPath = path.join(root, episode, 'cowork/brief.research.json')
  fs.writeFileSync(briefPath, `${JSON.stringify(brief)}\n`)
  return { root, podcastDir: root, episode, briefPath, briefSha256: sha(fs.readFileSync(briefPath)), transcript }
}

test('EP61 起前集逐字稿進快照：之後原檔被改、旁邊多出 ASR 檔，讀到的仍是消費當下那一份', t => {
  const f = transcriptFixture(t, 'ep61')
  assert.equal(freezeBoundMethods(f).input_count, 2)
  fs.writeFileSync(path.join(f.root, 'ep59', 'ep59.mlx-turbo.txt'), '[00:01] 改過的新版\n')
  fs.writeFileSync(path.join(f.root, 'ep59', 'EP59.txt'), '[00:01] 新跑一輪的 ASR\n')
  const manifest = readBoundMethodSnapshots(f)
  const bound = manifest.inputs.find(input => input.role === 'prior_actual_transcript')
  assert.equal(bound.source_path, 'ep59/ep59.mlx-turbo.txt')
  assert.equal(fs.readFileSync(path.join(f.root, bound.snapshot_path), 'utf8'), f.transcript.toString())
  // writing 階段選路徑：有凍結就回凍結來源，不呼叫解析器。
  const frozenMethods = new Map(manifest.inputs.map(input => [input.role, input]))
  const chosen = selectPriorTranscriptPath({ root: f.root, contract: {}, frozenMethods,
    resolve: () => { throw Error('已凍結時不得重挑前集逐字稿') } })
  assert.equal(chosen, 'ep59/ep59.mlx-turbo.txt')
})

test('未凍結時才依檔名解析；EP60 以前不凍結前集逐字稿，舊快照照樣可讀', t => {
  assert.equal(selectPriorTranscriptPath({ root: '/x', contract: {}, frozenMethods: new Map(), resolve: () => 'ep59/ep59-逐字稿.md' }),
    'ep59/ep59-逐字稿.md')
  const f = transcriptFixture(t, 'ep60')
  assert.equal(freezeBoundMethods(f).input_count, 1, 'EP60 只凍方法檔，不回溯收緊')
  const manifest = readBoundMethodSnapshots(f)
  assert.deepEqual(manifest.inputs.map(input => input.role), ['editorial_method'])
})

test('EP61 的快照清單少了前集逐字稿：判漂移擋下，不退回重挑', t => {
  const f = transcriptFixture(t, 'ep61')
  freezeBoundMethods(f)
  const manifestPath = path.join(f.root, 'ep61/cowork/method-snapshots/manifest.json')
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  manifest.inputs = manifest.inputs.filter(input => input.role !== 'prior_actual_transcript')
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)
  assert.throws(() => readBoundMethodSnapshots(f), /METHOD_SNAPSHOT_ROLE_DRIFT/u)
})
