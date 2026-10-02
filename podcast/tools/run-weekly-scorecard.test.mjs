import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { acquireScorecardLock, resolveWindow, runWeeklyScorecard, scorecardCodeFiles } from './run-weekly-scorecard.mjs'

const now = new Date('2026-09-08T20:45:00+08:00')
const suffixes = ['data.csv', 'cumulative-scan.json', 'weekly-scan.json', 'cumulative-events.json', 'weekly-events.json', 'capital-events.json', 'data.json']
const prefix = 'weekly-scorecard-2026-09-08'

test('收據涵蓋實際本地 import 閉包，expected 不由受測清單生成', () => {
  const seen = new Set()
  const visit = (name) => {
    if (seen.has(name)) return
    seen.add(name)
    const source = fs.readFileSync(path.join(import.meta.dirname, name), 'utf8')
    // 對這四支 ESM 的本地 from/import 語法做回歸檢查，不宣稱通用 JS parser。
    for (const match of source.matchAll(/(?:from\s*|import\s*\(\s*|import\s*)['"](\.[^'"]+)['"]/gu)) {
      visit(path.normalize(path.join(path.dirname(name), match[1])))
    }
  }
  for (const entry of ['run-weekly-scorecard.mjs', 'collect-weekly-scorecard.mjs', 'verify-weekly-scorecard.mjs', 'gen-weekly-scorecard.mjs']) visit(entry)
  seen.add('episode-types.json')
  assert.deepEqual([...scorecardCodeFiles].sort(), [...seen].sort())
})
function fixture(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'scorecard-runner-'))
  t.after(() => fs.rmSync(base, { recursive: true, force: true }))
  const root = path.join(base, 'self-media', 'podcast')
  fs.mkdirSync(path.join(root, 'tools'), { recursive: true })
  fs.mkdirSync(path.join(root, 'ep51'))
  fs.mkdirSync(path.join(root, 'ep53'))
  fs.mkdirSync(path.join(base, 'podcast'))
  fs.copyFileSync(path.join(import.meta.dirname, 'episode-types.json'), path.join(root, 'tools', 'episode-types.json'))
  for (const name of scorecardCodeFiles.filter(name => name !== 'episode-types.json')) {
    fs.mkdirSync(path.dirname(path.join(root, 'tools', name)), { recursive: true })
    fs.writeFileSync(path.join(root, 'tools', name), 'fixture')
  }
  const entry = (episode, air_date, status) => ({ episode, air_date, weekday: 'wed', slot_type: 'wed', previous_published_episode: `ep${episode - 1}`, status, exception: null })
  fs.writeFileSync(path.join(root, 'episode-registry.json'), JSON.stringify({ schema_version: 1, active_episode: 'ep53', episodes: {
    ep51: entry(51, '2026-09-02', 'published'), ep53: entry(53, '2026-09-09', 'in_production'),
  } }))
  fs.writeFileSync(path.join(base, 'podcast', 'tracking-universe.md'), 'fixture universe')
  fs.writeFileSync(path.join(root, 'holdings-disclosure-ledger.json'), '{}')
  fs.writeFileSync(path.join(root, 'ep51', 'weekly-scorecard-2026-09-01-data.json'), JSON.stringify({ episode: 'EP51', window: { week_start: '2026-08-25', end: '2026-09-01', completeness: 'full' } }))
  const calls = []
  let failRender = false
  let partial = false
  let drift = false
  let corrupt = false
  const execute = async (_, script, args) => {
    calls.push(script)
    const arg = (key) => args[args.indexOf(key) + 1]
    if (script === 'collect-weekly-scorecard.mjs') {
      const dir = arg('--out-dir')
      for (const suffix of suffixes) fs.writeFileSync(path.join(dir, `${prefix}-${suffix}`), suffix === 'data.json' ? JSON.stringify({ episode: 'EP53', window: { week_start: '2026-09-01', end: '2026-09-08', completeness: partial ? 'partial' : 'full' } }) : '{}')
    }
    if (script === 'gen-weekly-scorecard.mjs') {
      if (failRender) throw new Error('render interrupted')
      const dir = arg('--out-dir')
      fs.writeFileSync(path.join(dir, 'EP53-每週對帳單-2026-09-08.html'), '<html>fixture</html>')
      fs.writeFileSync(path.join(dir, 'EP53-每週對帳單-2026-09-08.jpg'), 'fixture JPG')
      if (drift) fs.writeFileSync(path.join(root, 'holdings-disclosure-ledger.json'), '{"changed":true}')
    }
  }
  const inspect = async () => { if (corrupt) throw new Error('JPG decode failed'); return { width: 1080, height: 1920 } }
  const run = (options = {}) => runWeeklyScorecard({ root, now, mode: 'prepare', execute, inspect, ...options })
  return { root, calls, run, set: (value) => { ({ failRender = false, partial = false, drift = false, corrupt = false } = value) } }
}

test('週二完整窗、7 份資料與真圖片驗收入口；重跑沿用相同 bytes', async t => {
  const f = fixture(t)
  const result = await f.run()
  assert.equal(result.status, 'CARD_READY')
  assert.equal(result.outputs.length, 9)
  assert.equal(result.published, false)
  assert.equal(result.window.week_start, '2026-09-01')
  assert.equal(result.window.end, '2026-09-08')
  assert.match(result.window.label, /2026-09-01.*2026-09-08/)
  const again = await f.run()
  assert.equal(again.disposition, 'EXISTING_VERIFIED')
  assert.equal(f.calls.filter(x => x === 'collect-weekly-scorecard.mjs').length, 1)
  assert.equal(f.calls.filter(x => x === 'gen-weekly-scorecard.mjs').length, 1)
  assert.match(fs.readFileSync(path.join(f.root, '每週對帳單.html'), 'utf8'), /ep53\/每週對帳單\/EP53-每週對帳單-2026-09-08.jpg/)
  assert.equal((await f.run({ mode: 'check', now: new Date('2026-09-10T12:00:00+08:00') })).status, 'CARD_READY')
})

test('前一期節目尚未上架仍承接完整對帳資料，不修改 registry', t => {
  const f = fixture(t)
  const registryPath = path.join(f.root, 'episode-registry.json')
  const registry = JSON.parse(fs.readFileSync(registryPath, 'utf8'))
  registry.episodes.ep51.status = 'in_production'
  fs.writeFileSync(registryPath, JSON.stringify(registry))
  const before = fs.readFileSync(registryPath, 'utf8')
  const result = resolveWindow(f.root, 'ep53', now)
  assert.equal(result.previousFile, path.join(f.root, 'ep51', 'weekly-scorecard-2026-09-01-data.json'))
  assert.equal(fs.readFileSync(registryPath, 'utf8'), before)
})

test('最近週三缺檔或 partial 不得退回更早已發布集', t => {
  const f = fixture(t)
  const registryPath = path.join(f.root, 'episode-registry.json')
  const registry = JSON.parse(fs.readFileSync(registryPath, 'utf8'))
  registry.episodes.ep51.status = 'in_production'
  registry.episodes.ep49 = { ...registry.episodes.ep51, episode: 49, air_date: '2026-08-26', status: 'published' }
  fs.writeFileSync(registryPath, JSON.stringify(registry))
  const prior = path.join(f.root, 'ep51', 'weekly-scorecard-2026-09-01-data.json')
  fs.unlinkSync(prior)
  assert.throws(() => resolveWindow(f.root, 'ep53', now), /ep51/)
  for (const completeness of ['partial', 'unknown', undefined]) {
    fs.writeFileSync(prior, JSON.stringify({ episode: 'EP51', window: { week_start: '2026-08-25', end: '2026-09-01', completeness } }))
    assert.throws(() => resolveWindow(f.root, 'ep53', now), /完整對帳窗不連續/)
  }
})

test('partial 不交付，不出圖；收集失敗可再跑', async t => {
  const f = fixture(t)
  f.set({ partial: true })
  await assert.rejects(f.run(), /完整週二/)
  assert.equal(f.calls.includes('gen-weekly-scorecard.mjs'), false)
  assert.equal(fs.existsSync(path.join(f.root, 'ep53', 'weekly-scorecard-delivery.json')), false)
  f.set({})
  assert.equal((await f.run()).status, 'CARD_READY')
})

test('render 失敗保留 frozen raw；retry 不重抓行情', async t => {
  const f = fixture(t)
  f.set({ failRender: true })
  await assert.rejects(f.run(), /render interrupted/)
  f.set({})
  assert.equal((await f.run()).status, 'CARD_READY')
  assert.equal(f.calls.filter(x => x === 'collect-weekly-scorecard.mjs').length, 1)
})

test('正式資料只發布一部分時，以 frozen batch 接續，不生成第二套來源', async t => {
  const f = fixture(t)
  f.set({ failRender: true })
  await assert.rejects(f.run(), /render interrupted/)
  const name = `${prefix}-data.csv`
  fs.copyFileSync(path.join(f.root, 'ep53', '.weekly-scorecard-staging', 'batch-2026-09-08', name), path.join(f.root, 'ep53', name))
  f.set({})
  assert.equal((await f.run()).status, 'CARD_READY')
  assert.equal(f.calls.filter(x => x === 'collect-weekly-scorecard.mjs').length, 1)
})

test('交付 JPG 缺件時只補圖，已交付 raw 與 HTML 保留', async t => {
  const f = fixture(t)
  const first = await f.run()
  fs.unlinkSync(path.join(f.root, 'ep53', '每週對帳單', 'EP53-每週對帳單-2026-09-08.jpg'))
  const second = await f.run()
  assert.deepEqual(second.outputs.slice(0, 8), first.outputs.slice(0, 8))
  assert.equal(f.calls.filter(x => x === 'collect-weekly-scorecard.mjs').length, 1)
  assert.equal(f.calls.filter(x => x === 'gen-weekly-scorecard.mjs').length, 2)
})

test('已交付後來源變動標待複核，固定入口保留最後成功卡與本輪狀態', async t => {
  const f = fixture(t)
  const delivered = await f.run()
  fs.writeFileSync(path.join(f.root, 'holdings-disclosure-ledger.json'), '{"new_disclosure":true}')
  await assert.rejects(f.run(), error => error.code === 'REVIEW_REQUIRED_SOURCE_CHANGED')
  assert.equal(JSON.parse(fs.readFileSync(path.join(f.root, '.tmp/weekly-scorecard/latest.json'))).status, 'REVIEW_REQUIRED_SOURCE_CHANGED')
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(f.root, '.tmp/weekly-scorecard/last-success.json'))), delivered)
  const page = fs.readFileSync(path.join(f.root, '每週對帳單.html'), 'utf8')
  assert.match(page, /現有圖卡保留待複核/)
  assert.match(page, /最近交付 · EP53/)
  assert.match(page, /2026-09-08/)
})

test('週三不與另一 producer 同時收 raw，但可補畫已有完整 raw', async t => {
  const f = fixture(t)
  const wednesday = new Date('2026-09-09T15:01:00+08:00')
  await assert.rejects(f.run({ now: wednesday }), /週三僅補畫/)
  assert.equal(f.calls.includes('collect-weekly-scorecard.mjs'), false)
  assert.match(fs.readFileSync(path.join(f.root, '每週對帳單.html'), 'utf8'), /本輪尚未完成/)
  await f.run()
  fs.unlinkSync(path.join(f.root, 'ep53', 'weekly-scorecard-delivery.json'))
  assert.equal((await f.run({ now: wednesday })).status, 'CARD_READY')
  assert.equal(f.calls.filter(x => x === 'collect-weekly-scorecard.mjs').length, 1)
})

test('來源漂移、JPG 解碼失敗，都不能寫 CARD_READY', async t => {
  for (const option of [{ drift: true }, { corrupt: true }]) {
    const f = fixture(t)
    f.set(option)
    await assert.rejects(f.run(), /來源漂移|decode failed/)
    assert.equal(fs.existsSync(path.join(f.root, 'ep53', 'weekly-scorecard-delivery.json')), false)
    assert.equal(JSON.parse(fs.readFileSync(path.join(f.root, '.tmp', 'weekly-scorecard', 'latest.json'))).status, 'BLOCKED')
  }
})

test('Cowork 已有 brief 而 raw 缺件時，不重收原料', async t => {
  const f = fixture(t)
  fs.mkdirSync(path.join(f.root, 'ep53', 'cowork'))
  fs.writeFileSync(path.join(f.root, 'ep53', 'cowork', 'brief.research.json'), '{}')
  await assert.rejects(f.run(), /Cowork 已收到/)
  assert.equal(f.calls.length, 0)
})

test('日期、前卡窗口、歷史集與 owner 均有檢查', async t => {
  const f = fixture(t)
  assert.throws(() => resolveWindow(f.root, 'auto', new Date('2026-09-08T18:00:00+08:00')), /18:30/)
  assert.throws(() => resolveWindow(f.root, 'ep51', now), /active episode/)
  const dir = path.join(f.root, '.tmp', 'weekly-scorecard')
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, 'ep53.lock')
  const fd = acquireScorecardLock(file)
  try { await assert.rejects(f.run(), /BUSY/) } finally { fs.closeSync(fd) }
  // 留下空鎖檔也能立即重跑，不要求人為解鎖。
  assert.equal(fs.existsSync(file), true)
  assert.equal((await f.run()).status, 'CARD_READY')
})

test('真跨程序：持鎖程序被終止後 OS 釋放，留檔可接續', { timeout: 6000 }, async t => {
  const f = fixture(t)
  const file = path.join(f.root, 'process.lock')
  const moduleUrl = new URL('./run-weekly-scorecard.mjs', import.meta.url).href
  const script = `import { acquireScorecardLock } from ${JSON.stringify(moduleUrl)}; acquireScorecardLock(${JSON.stringify(file)}); process.stdout.write('HELD'); setInterval(() => {}, 1000);`
  const child = spawn(process.execPath, ['--input-type=module', '-e', script], { stdio: ['ignore', 'pipe', 'pipe'] })
  t.after(() => { if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL') })
  const [chunk] = await once(child.stdout, 'data')
  assert.equal(chunk.toString(), 'HELD')
  assert.throws(() => acquireScorecardLock(file), /BUSY/)
  const closed = once(child, 'close')
  child.kill('SIGKILL')
  await closed
  assert.equal(fs.existsSync(file), true)
  const fd = acquireScorecardLock(file)
  fs.closeSync(fd)
})
