import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { buildBrief, materialList, runDeadline } from './podcast-recording-deadline.mjs'
import { classifyLaneResult } from './lib/production-notify.mjs'

const fridayEvening = new Date('2026-10-02T09:30:00Z') // 台北 10/02（五）17:30

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'recording-deadline-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  fs.writeFileSync(path.join(dir, 'episode-registry.json'), JSON.stringify({ episodes: {
    ep58: { air_date: '2026-09-25', slot_type: 'fri' },
    ep59: { air_date: '2026-09-30', slot_type: 'wed' },
    ep60: { air_date: '2026-10-02', slot_type: 'fri' },
  } }))
  fs.mkdirSync(path.join(dir, 'ep58'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'ep58', 'published-calls.json'), '{}')
  return dir
}

const notReady = () => false
const noScan = () => null

test('非錄音日 NOT_DUE；正常 lane 已可錄就不叫模型', async (t) => {
  const dir = fixture(t)
  assert.equal((await runDeadline({ podcastDir: dir, now: new Date('2026-10-01T09:30:00Z') })).status, 'NOT_DUE')
  let called = false
  const result = await runDeadline({ podcastDir: dir, now: fridayEvening,
    deps: { recordingReady: () => true, biaotai: noScan, runModel: async () => { called = true } } })
  assert.equal(result.status, 'NORMAL_LANE_READY')
  assert.equal(called, false)
})

test('截止點沒可錄稿：叫模型寫備援稿，寫出來就回報路徑', async (t) => {
  const dir = fixture(t)
  let brief = null
  const result = await runDeadline({ podcastDir: dir, now: fridayEvening, deps: {
    recordingReady: notReady, biaotai: noScan,
    runModel: async (file) => {
      brief = fs.readFileSync(file, 'utf8')
      fs.writeFileSync(path.join(dir, 'ep60', 'fallback', 'fallback-draft.md'), '# 稿\n')
      return { code: 0 }
    },
  } })
  assert.equal(result.status, 'FALLBACK_DRAFT_WRITTEN')
  assert.equal(result.draft, 'ep60/fallback/fallback-draft.md')
  assert.match(brief, /check-friday-fixed-units\.mjs ep60 --script ep60\/fallback\/fallback-draft\.md/u)
  assert.match(brief, /禁止週一到週五逐日各一行/u)
  assert.match(brief, /（缺）ep60\/holdings-source\.md/u)
  assert.ok(!fs.existsSync(path.join(dir, 'ep60', 'fallback', '.lock')), '鎖要釋放')
})

test('模型沒寫出稿＝FALLBACK_FAILED；已有備援稿不重叫；鎖住時不重複跑', async (t) => {
  const dir = fixture(t)
  const failed = await runDeadline({ podcastDir: dir, now: fridayEvening,
    deps: { recordingReady: notReady, biaotai: noScan, runModel: async () => ({ code: 1 }) } })
  assert.equal(failed.status, 'FALLBACK_FAILED')
  assert.equal(failed.model_exit, 1)
  fs.mkdirSync(path.join(dir, 'ep60', 'fallback', '.lock'))
  const running = await runDeadline({ podcastDir: dir, now: fridayEvening,
    deps: { recordingReady: notReady, biaotai: noScan, runModel: async () => { throw new Error('不該叫') } } })
  assert.equal(running.status, 'FALLBACK_RUNNING')
  fs.rmSync(path.join(dir, 'ep60', 'fallback', '.lock'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'ep60', 'fallback', 'fallback-draft.md'), '# 已有\n')
  const again = await runDeadline({ podcastDir: dir, now: fridayEvening,
    deps: { recordingReady: notReady, biaotai: noScan, runModel: async () => { throw new Error('不該叫') } } })
  assert.equal(again.status, 'FALLBACK_ALREADY_WRITTEN')
})

test('原料清單只認存在的檔；週五帶上一個週五的公開主張', (t) => {
  const dir = fixture(t)
  const list = materialList(dir, { episodeArg: 'ep60', slotType: 'fri', airDate: '2026-10-02' })
  assert.equal(list.find((m) => m.rel === 'ep58/published-calls.json').exists, true)
  assert.equal(list.find((m) => m.rel === 'ep60/holdings-source.md').exists, false)
  assert.match(buildBrief(dir, { episodeArg: 'ep59', slotType: 'wed', airDate: '2026-09-30' }, []), /本週族群榜、第二段每週對帳單/u)
})

test('通知分類：備援稿寫好歸本人、失敗歸 Code', () => {
  assert.equal(classifyLaneResult('deadline', { status: 'FALLBACK_DRAFT_WRITTEN', draft: 'ep60/fallback/fallback-draft.md' }).owner, '本人（可錄備援稿）')
  assert.equal(classifyLaneResult('deadline', { status: 'FALLBACK_FAILED', model_exit: 1 }).owner, 'Code（備援稿失敗）')
  assert.equal(classifyLaneResult('deadline', { status: 'NORMAL_LANE_READY' }), null)
})
