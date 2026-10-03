import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { inspectRecordingPreflight, targetAirDate } from './podcast-recording-preflight.mjs'
import { classifyLaneResult } from './lib/production-notify.mjs'

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'recording-preflight-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  fs.writeFileSync(path.join(dir, 'episode-registry.json'), JSON.stringify({ episodes: {
    ep58: { episode: 58, air_date: '2026-09-25', slot_type: 'fri' },
    ep59: { episode: 59, air_date: '2026-09-30', slot_type: 'wed' },
    ep60: { episode: 60, air_date: '2026-10-02', slot_type: 'fri' },
  } }))
  fs.mkdirSync(path.join(dir, 'ep58'))
  fs.writeFileSync(path.join(dir, 'ep58', 'event-forward-register.json'), JSON.stringify({ events: [
    { event_id: 'sep-revenue', date: '2026-10-10' }, { event_id: 'reopen', date: '2026-09-29' },
  ] }))
  return dir
}

const thursdayNight = new Date('2026-10-01T12:00:00Z') // 台北 10/01（四）20:00
const big = 50 * 1024 ** 3

test('前一晚就問本人持倉：週四晚上看週五那集', (t) => {
  const dir = fixture(t)
  const result = inspectRecordingPreflight({ podcastDir: dir, now: thursdayNight, freeBytes: big })
  assert.equal(result.status, 'OWNER_INPUT_REQUIRED')
  assert.equal(result.episode, 'ep60')
  assert.match(result.owner_asks[0], /2026-09-30 上一集之後到現在有沒有新的買賣/u)
  assert.ok(result.notes.some((note) => note.includes('sep-revenue（2026-10-10）')))
  assert.ok(!result.notes.some((note) => note.includes('reopen')))
})

test('持倉檔已在就 READY；週一 NOT_DUE', (t) => {
  const dir = fixture(t)
  fs.mkdirSync(path.join(dir, 'ep60'))
  fs.writeFileSync(path.join(dir, 'ep60', 'holdings-source.md'), '# EP60 持倉\n')
  assert.equal(inspectRecordingPreflight({ podcastDir: dir, now: thursdayNight, freeBytes: big }).status, 'OWNER_INPUT_REQUIRED', '只有標題的空檔不算確認')
  fs.writeFileSync(path.join(dir, 'ep60', 'holdings-source.md'), '# EP60 持倉\n本人 10/01 回覆：九月三十日之後沒有新的買賣。\n')
  assert.equal(inspectRecordingPreflight({ podcastDir: dir, now: thursdayNight, freeBytes: big }).status, 'READY')
  assert.equal(targetAirDate(new Date('2026-10-05T02:00:00Z')), null) // 台北週一上午
  assert.equal(targetAirDate(new Date('2026-10-06T12:00:00Z')), '2026-10-07') // 台北週二晚上看週三
})

test('registry 還沒有下一集：用最大集數＋1 當預計集數', (t) => {
  const dir = fixture(t)
  const result = inspectRecordingPreflight({ podcastDir: dir, now: new Date('2026-10-06T12:00:00Z'), freeBytes: big })
  assert.equal(result.episode, 'ep61')
  assert.equal(result.planned_episode, true)
  assert.match(result.owner_asks[0], /ep61（2026-10-07）/u)
})

test('磁碟不足 5 GiB 是 Code 要先處理的卡點', (t) => {
  const dir = fixture(t)
  fs.mkdirSync(path.join(dir, 'ep60'))
  fs.writeFileSync(path.join(dir, 'ep60', 'holdings-source.md'), '# EP60 持倉\n本人 10/01 回覆：九月三十日之後沒有新的買賣。\n')
  const result = inspectRecordingPreflight({ podcastDir: dir, now: thursdayNight, freeBytes: 3 * 1024 ** 3 })
  assert.equal(result.status, 'CODE_ACTION_REQUIRED')
  assert.match(result.code_issues[0], /低於 5 GiB/u)
})

test('通知分類：本人要回答的歸本人，READY 不通知', () => {
  const owner = classifyLaneResult('preflight', { status: 'OWNER_INPUT_REQUIRED', episode: 'ep60', owner_asks: ['持倉確認'] })
  assert.equal(owner.owner, '本人（錄前確認）')
  assert.deepEqual(owner.missing, ['持倉確認'])
  assert.equal(classifyLaneResult('preflight', { status: 'READY' }), null)
})

test('上一個週五的事件預告檔壞掉要報 Code，不能靜默略過', (t) => {
  const dir = fixture(t)
  fs.writeFileSync(path.join(dir, 'ep58', 'event-forward-register.json'), '{ broken')
  fs.mkdirSync(path.join(dir, 'ep60'))
  fs.writeFileSync(path.join(dir, 'ep60', 'holdings-source.md'), '# EP60 持倉\n本人 10/01 回覆：九月三十日之後沒有新的買賣。\n')
  const result = inspectRecordingPreflight({ podcastDir: dir, now: thursdayNight, freeBytes: big })
  assert.equal(result.status, 'CODE_ACTION_REQUIRED')
  assert.match(result.code_issues.join('\n'), /event-forward-register\.json 讀不到/u)
})
