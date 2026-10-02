import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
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

// 守門替身：記錄 acquire／release，模擬共用 writer guard。
function guardStub() {
  const log = { acquired: 0, released: 0, held: false }
  return {
    log,
    acquire: () => {
      if (log.held) throw new Error('BUSY：writer guard 已被持有')
      log.held = true; log.acquired += 1
      return { token: 'stub-token' }
    },
    release: () => { log.held = false; log.released += 1 },
  }
}

const good = '# 稿\n' + '口播'.repeat(2000)
const deps = (dir, overrides) => {
  const guard = guardStub()
  return { guard, deps: { recordingReady: () => false, biaotai: () => null, checkDraft: () => ({ ok: true, issues: [] }),
    acquire: guard.acquire, release: guard.release, ...overrides } }
}
const writeDraft = (dir, text) => {
  fs.mkdirSync(path.join(dir, 'ep60', 'fallback'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'ep60', 'fallback', 'fallback-draft.md'), text)
}

test('非錄音日 NOT_DUE；正常 lane 已可錄就不叫模型、不拿鎖', async (t) => {
  const dir = fixture(t)
  assert.equal((await runDeadline({ podcastDir: dir, now: new Date('2026-10-01T09:30:00Z') })).status, 'NOT_DUE')
  const { guard, deps: d } = deps(dir, { recordingReady: () => true, runModel: async () => { throw new Error('不該叫') } })
  assert.equal((await runDeadline({ podcastDir: dir, now: fridayEvening, deps: d })).status, 'NORMAL_LANE_READY')
  assert.equal(guard.log.acquired, 0)
})

test('寫好並驗收：第一次 WRITTEN 留收據；第二次自然進入只認收據相符的稿', async (t) => {
  const dir = fixture(t)
  let brief = null
  const { guard, deps: d } = deps(dir, { runModel: async (file) => { brief = fs.readFileSync(file, 'utf8'); writeDraft(dir, good); return { code: 0, group_gone: true } } })
  const first = await runDeadline({ podcastDir: dir, now: fridayEvening, deps: d })
  assert.equal(first.status, 'FALLBACK_DRAFT_WRITTEN')
  assert.equal(guard.log.released, 1, '用完要放回共用 guard')
  assert.match(brief, /四類逐類交代/u)
  assert.ok(brief.includes(`工作目錄：${dir}`), 'brief 指向注入的 podcastDir')
  const second = await runDeadline({ podcastDir: dir, now: fridayEvening, deps: { ...d, runModel: async () => { throw new Error('不該重叫') } } })
  assert.equal(second.status, 'FALLBACK_ALREADY_WRITTEN')
  // 稿件被改過：收據 SHA 不符，不能再算寫好
  fs.appendFileSync(path.join(dir, 'ep60', 'fallback', 'fallback-draft.md'), '偷改')
  const third = await runDeadline({ podcastDir: dir, now: fridayEvening, deps: { ...d, runModel: async () => { writeDraft(dir, good); return { code: 0, group_gone: true } } } })
  assert.equal(third.status, 'FALLBACK_DRAFT_WRITTEN')
  assert.ok(fs.existsSync(path.join(dir, 'ep60', 'fallback', 'fallback-draft.rejected-1.md')), '沒對上收據的舊稿要移開，不覆蓋證據')
})

test('失敗稿第二次不放行：短稿、逾時、檢查沒過都重寫；兩次都失敗就 EXHAUSTED', async (t) => {
  const dir = fixture(t)
  const { deps: d } = deps(dir)
  const short = await runDeadline({ podcastDir: dir, now: fridayEvening, deps: { ...d, runModel: async () => { writeDraft(dir, '短'); return { code: 0, group_gone: true } } } })
  assert.equal(short.status, 'FALLBACK_FAILED')
  assert.match(short.reason, /bytes/u)
  // 不刪稿，讓 runner 自然第二次進來：短稿沒有通過收據，必須重寫，不能回 ALREADY_WRITTEN
  const timeout = await runDeadline({ podcastDir: dir, now: fridayEvening, deps: { ...d, runModel: async () => { writeDraft(dir, good); return { code: 124, group_gone: true } } } })
  assert.equal(timeout.status, 'FALLBACK_FAILED')
  assert.match(timeout.reason, /model exit 124/u)
  const exhausted = await runDeadline({ podcastDir: dir, now: fridayEvening, deps: { ...d, runModel: async () => { throw new Error('不該叫第三次') } } })
  assert.equal(exhausted.status, 'FALLBACK_ATTEMPTS_EXHAUSTED')
})

test('檢查沒過 → CHECK_FAILED，第二次自然進入會重寫而不是放行', async (t) => {
  const dir = fixture(t)
  const { deps: d } = deps(dir)
  const gaps = await runDeadline({ podcastDir: dir, now: fridayEvening, deps: { ...d,
    runModel: async () => { writeDraft(dir, good); return { code: 0, group_gone: true } },
    checkDraft: () => ({ ok: false, issues: ['第二段缺週五固定單元「誰先表態」'] }) } })
  assert.equal(gaps.status, 'FALLBACK_CHECK_FAILED')
  let called = false
  const again = await runDeadline({ podcastDir: dir, now: fridayEvening, deps: { ...d,
    runModel: async () => { called = true; writeDraft(dir, good); return { code: 0, group_gone: true } } } })
  assert.equal(called, true)
  assert.equal(again.status, 'FALLBACK_DRAFT_WRITTEN')
})

test('模型程序還活著：保留共用 guard，不放鎖', async (t) => {
  const dir = fixture(t)
  const { guard, deps: d } = deps(dir, { runModel: async () => { writeDraft(dir, good); return { code: 124, group_gone: false } } })
  const alive = await runDeadline({ podcastDir: dir, now: fridayEvening, deps: d })
  assert.equal(alive.status, 'FALLBACK_GROUP_ALIVE')
  assert.equal(guard.log.released, 0)
  assert.equal(guard.log.held, true)
})

test('正常主筆持有同一把 writer guard：GUARD_BUSY，不叫模型', async (t) => {
  const dir = fixture(t)
  const { guard, deps: d } = deps(dir, { runModel: async () => { throw new Error('不該叫') } })
  guard.acquire() // 正常主筆先拿到
  const result = await runDeadline({ podcastDir: dir, now: fridayEvening, deps: d })
  assert.equal(result.status, 'GUARD_BUSY')
})

test('原料清單只認存在的檔；週三備援也要跑正文檢查', (t) => {
  const dir = fixture(t)
  const list = materialList(dir, { episodeArg: 'ep60', slotType: 'fri', airDate: '2026-10-02' })
  assert.equal(list.find((m) => m.rel === 'ep58/published-calls.json').exists, true)
  assert.equal(list.find((m) => m.rel === 'ep60/holdings-source.md').exists, false)
  assert.match(buildBrief(dir, { episodeArg: 'ep59', slotType: 'wed', airDate: '2026-09-30' }, []), /check-fixed-units\.mjs ep59/u)
})

test('週三亂稿：12,000 bytes 但零段落，正文檢查 CLI 必須 BLOCK', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wed-garbage-'))
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }))
  const file = path.join(tmp, 'garbage.md')
  fs.writeFileSync(file, '亂'.repeat(4000))
  const run = spawnSync(process.execPath, [path.join(import.meta.dirname, 'check-fixed-units.mjs'), 'ep59', '--script', file, '--apply-anyway'], { encoding: 'utf8' })
  assert.notEqual(run.status, 0, run.stdout + run.stderr)
  assert.match(run.stdout, /BLOCK/u)
})

test('通知分類：寫好歸本人；失敗、程序未結束、次數用完歸 Code；缺段兩邊都要看', () => {
  assert.equal(classifyLaneResult('deadline', { status: 'FALLBACK_DRAFT_WRITTEN', draft: 'ep60/fallback/fallback-draft.md' }).owner, '本人（可錄備援稿）')
  for (const status of ['FALLBACK_FAILED', 'FALLBACK_GROUP_ALIVE', 'FALLBACK_ATTEMPTS_EXHAUSTED']) {
    assert.equal(classifyLaneResult('deadline', { status, model_exit: 1 }).owner, 'Code（備援稿失敗）', status)
  }
  assert.equal(classifyLaneResult('deadline', { status: 'FALLBACK_CHECK_FAILED', draft: 'x', check_issues: ['缺'] }).owner, '本人＋Code（備援稿有缺段）')
  assert.equal(classifyLaneResult('deadline', { status: 'GUARD_BUSY' }), null)
})

// Codex R4 F1：成功之後原料更正（本人補持倉），舊收據不能沿用。
test('成功後原料更正：第二次自然進入要重寫，不回 ALREADY_WRITTEN', async (t) => {
  const dir = fixture(t)
  const { deps: d } = deps(dir)
  let runs = 0
  const model = async () => { runs += 1; writeDraft(dir, good); return { code: 0, group_gone: true } }
  assert.equal((await runDeadline({ podcastDir: dir, now: fridayEvening, deps: { ...d, runModel: model } })).status, 'FALLBACK_DRAFT_WRITTEN')
  fs.mkdirSync(path.join(dir, 'ep60'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'ep60', 'holdings-source.md'), '# 持倉更正\n本人 10/02 補充：九月三十日之後另有一筆賣出。\n')
  const again = await runDeadline({ podcastDir: dir, now: fridayEvening, deps: { ...d, runModel: model } })
  assert.equal(again.status, 'FALLBACK_DRAFT_WRITTEN')
  assert.equal(runs, 2, '原料改了要重新寫、重新驗')
})

// Codex R5 F1：檢查程式實際讀的榜單 JSON（正式／早版）換了，成功收據也要失效。
test('成功後只換榜單 JSON：第二次自然進入要重寫重驗', async (t) => {
  for (const rel of [['ep60', 'biaotai-scan.json'], ['ep60', 'biaotai-preview', 'biaotai-scan.json']]) {
    const dir = fixture(t)
    const { deps: d } = deps(dir)
    const file = path.join(dir, ...rel)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, '{"main_ranking":[{"stock_id":"2379","name":"瑞昱"}]}\n')
    let runs = 0
    const model = async () => { runs += 1; writeDraft(dir, good); return { code: 0, group_gone: true } }
    assert.equal((await runDeadline({ podcastDir: dir, now: fridayEvening, deps: { ...d, runModel: model } })).status, 'FALLBACK_DRAFT_WRITTEN')
    fs.writeFileSync(file, '{"main_ranking":[{"stock_id":"8016","name":"矽創"}]}\n')
    await runDeadline({ podcastDir: dir, now: fridayEvening, deps: { ...d, runModel: model } })
    assert.equal(runs, 2, rel.join('/'))
  }
})

// Codex R6 新 F1：成功收據不能代替正文 gate。規則檔（episode-types 等）改版讓同一份稿不合格時，
// 收據與原料指紋都沒變，捷徑也要當場重驗、擋下重寫。真 CLI 的端到端見證見 R7 r7-claude-f1-witness.mjs。
test('成功後規則改版、同一份稿現在不合格：捷徑當場重驗，不回 ALREADY_WRITTEN', async (t) => {
  const dir = fixture(t)
  let verdict = { ok: true, issues: [] }
  let checks = 0
  const { deps: d } = deps(dir, { checkDraft: () => { checks += 1; return verdict } })
  let runs = 0
  const model = async () => { runs += 1; writeDraft(dir, good); return { code: 0, group_gone: true } }
  const tick = () => runDeadline({ podcastDir: dir, now: fridayEvening, deps: { ...d, runModel: model } })
  assert.equal((await tick()).status, 'FALLBACK_DRAFT_WRITTEN')
  assert.equal((await tick()).status, 'FALLBACK_ALREADY_WRITTEN')
  assert.equal(checks, 2, '捷徑也要跑一次正文 gate')
  assert.equal(runs, 1)
  verdict = { ok: false, issues: ['第一段：缺必備段落'] }
  const again = await tick()
  assert.equal(again.status, 'FALLBACK_CHECK_FAILED')
  assert.deepEqual(again.stale_receipt_issues, ['第一段：缺必備段落'])
  assert.equal(runs, 2, '舊稿現在不合格就重寫')
})
