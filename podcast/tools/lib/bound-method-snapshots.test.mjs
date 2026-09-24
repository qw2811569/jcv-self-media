import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { freezeBoundMethods, hasBoundSourceFreeze } from './bound-method-snapshots.mjs'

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
