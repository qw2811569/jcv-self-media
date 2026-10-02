import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { scopedCardRegistrySha, legacyPublishedCardRegistrySha, compatibleFridayBriefRegistrySha } from './card-registry-source.mjs'

const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex')
const save = (file, value) => fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`)

test('卡片 registry 投影忽略本集發布狀態與後來建號，仍看見舊集變動', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'card-registry-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'episode-registry.json')
  const registry = { schema_version: 1, active_episode: 'ep59', episodes: {
    ep58: { episode: 58, air_date: '2026-09-25', status: 'published' },
    ep59: { episode: 59, air_date: '2026-09-30', status: 'in_production' },
  } }
  save(file, registry)
  const before = scopedCardRegistrySha(file, 'ep59')
  registry.episodes.ep59.status = 'published'
  registry.active_episode = 'ep60'
  registry.episodes.ep60 = { episode: 60, air_date: '2026-10-02', status: 'in_production' }
  save(file, registry)
  assert.equal(scopedCardRegistrySha(file, 'ep59'), before)
  registry.episodes.ep58.air_date = '2026-09-24'
  save(file, registry)
  assert.notEqual(scopedCardRegistrySha(file, 'ep59'), before)
})

test('EP58 舊全檔簽章只接受可重建的發布與未來建號變化', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'card-registry-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'episode-registry.json')
  const registry = { schema_version: 1, active_episode: 'ep58', episodes: {
    ep58: { episode: 58, air_date: '2026-09-25', status: 'in_production' },
  } }
  save(file, registry)
  const signed = sha(fs.readFileSync(file))
  registry.episodes.ep58.status = 'published'
  registry.active_episode = 'ep59'
  registry.episodes.ep59 = { episode: 59, air_date: '2026-09-30', status: 'in_production' }
  save(file, registry)
  assert.equal(legacyPublishedCardRegistrySha(file, 'ep58', signed), signed)
  registry.episodes.ep58.air_date = '2026-09-24'
  save(file, registry)
  assert.equal(legacyPublishedCardRegistrySha(file, 'ep58', signed), null)
  registry.episodes.ep58.air_date = '2026-09-25'
  registry.episodes.ep58.status = 'cancelled'
  save(file, registry)
  assert.equal(legacyPublishedCardRegistrySha(file, 'ep58', signed), null)
})

test('EP60 週五圖卡與已綁 brief 只容忍前一集週三上架，不容忍日期或其他來源漂移', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'card-registry-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'episode-registry.json')
  const registry = { schema_version: 1, active_episode: 'ep60', episodes: {
    ep58: { episode: 58, air_date: '2026-09-25', slot_type: 'fri', status: 'published' },
    ep59: { episode: 59, air_date: '2026-09-30', slot_type: 'wed', status: 'in_production' },
    ep60: { episode: 60, air_date: '2026-10-02', slot_type: 'fri', status: 'in_production' },
  } }
  save(file, registry)
  const boundBrief = sha(fs.readFileSync(file))
  const cardSource = scopedCardRegistrySha(file, 'ep60')
  registry.episodes.ep59.status = 'published'
  save(file, registry)
  assert.equal(scopedCardRegistrySha(file, 'ep60'), cardSource)
  assert.equal(compatibleFridayBriefRegistrySha(file, 'ep60', boundBrief), boundBrief)
  registry.episodes.ep59.air_date = '2026-09-29'
  save(file, registry)
  assert.notEqual(scopedCardRegistrySha(file, 'ep60'), cardSource)
  assert.equal(compatibleFridayBriefRegistrySha(file, 'ep60', boundBrief), null)
  registry.episodes.ep59.air_date = '2026-09-30'
  registry.episodes.ep60.air_date = '2026-10-09'
  save(file, registry)
  assert.notEqual(scopedCardRegistrySha(file, 'ep60'), cardSource)
  assert.equal(compatibleFridayBriefRegistrySha(file, 'ep60', boundBrief), null)
})
