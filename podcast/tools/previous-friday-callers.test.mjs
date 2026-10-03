// 上一個週五的每個呼叫點都有行為 witness（Codex R13 H1）。語法 gate 連兩輪被普通 JS 寫法穿過，所以封閉保證改放在
// 行為：同一天兩集的 registry 正反兩種列順序，各呼叫點依自己的責任斷言；每支另有「只有一個合法前集」的對照，
// 防止一律拒絕的實作假綠。新增呼叫點時，registry 讀取清單（previous-friday.test.mjs）會紅，提醒補到這裡。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { fridayInputReadiness } from './lib/friday-fixed-units.mjs'
import { resolvePreviousFridaySource } from './check-friday-events.mjs'
import { inspectRecordingPreflight } from './podcast-recording-preflight.mjs'
import { createHash } from 'node:crypto'
import { checkWeeklyTaiwanWatch } from './lib/weekly-taiwan-watch-gate.mjs'
import {
  buildWeeklyTaiwanWatch, serializeJson, seriesCardFilename, seriesHtmlFilename, seriesProfile, seriesRolesFromCards,
} from './lib/weekly-taiwan-watch.mjs'
import { renderWeeklyTaiwanWatchHtml } from './lib/weekly-taiwan-watch-render.mjs'
import { eventReviewFixture, fixtureForEpisode } from './lib/weekly-taiwan-watch.fixture.mjs'
import { authorPrepareDigest } from './lib/author-prepare-digest.mjs'
import { acceptanceIdentity } from './lib/acceptance-identity.mjs'

const row = (episode, air_date, slot_type, status = 'published', previous = null) => ({
  episode, air_date, weekday: slot_type === 'wed' ? 'wed' : 'fri', slot_type, previous_published_episode: previous, status, exception: null,
})
const TIE = { ep58: row(58, '2026-10-02', 'fri', 'published', 'ep57'), ep60: row(60, '2026-10-02', 'fri', 'published', 'ep59') }
const OTHERS = {
  ep56: row(56, '2026-09-25', 'fri', 'published', 'ep55'),
  ep61: row(61, '2026-10-07', 'wed', 'published', 'ep60'),
  ep62: row(62, '2026-10-09', 'fri', 'in_production', 'ep61'),
}
const ORDERS = {
  'ep58 在前': { ...OTHERS, ep58: TIE.ep58, ep60: TIE.ep60 },
  'ep60 在前': { ...OTHERS, ep60: TIE.ep60, ep58: TIE.ep58 },
}
const SINGLE = { ...OTHERS, ep60: TIE.ep60 }
const AMBIGUOUS = /同一天播出（ep58、ep60）/u

function root(t, episodes) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'previous-friday-callers-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const put = (rel, value) => {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
    fs.writeFileSync(path.join(dir, rel), typeof value === 'string' ? value : JSON.stringify(value))
  }
  put('episode-registry.json', { schema_version: 1, active_episode: 'ep62', episodes })
  // 兩個同日候選都有完整可讀的原料：選錯集時看得出來，不會被「缺檔」掩蓋。
  for (const [episode, name] of [['ep58', '前集甲'], ['ep60', '前集乙']]) {
    put(`${episode}/published-calls.json`, { calls: [{ name }] })
    // 合法的前向事件 register（schema／集數／播出日／狀態齊全），對照組才能斷言「解出且 SHA 正確」（Codex R14）。
    put(`${episode}/event-forward-register.json`, { schema_version: 'friday-event-forward/v1', episode, air_date: '2026-10-02',
      status: 'recording_ready', events: [{ event_id: `${episode}-event`, date: '2026-10-20' }] })
    put(`${episode}/每週台股大小事/editorial.json`, { slots: [{ section: 'preview', event_id: `${episode}-a` }] })
    put(`${episode}/上週大小事開獎/editorial.json`, { window: { end: '2026-09-30' }, slots: [{ headline: `${episode} 舊卡` }] })
  }
  return { dir, put, registryPath: path.join(dir, 'episode-registry.json') }
}
const fridayContract = (registryPath) => ({
  episodeArg: 'ep62', episode: 62, slotType: 'fri', type: 'friday',
  registry: { air_date: '2026-10-09', previous_published_episode: 'ep61' },
  sources: { episodeRegistry: { path: registryPath } },
})

test('friday-fixed-units：同日兩集沒有前集、不讀任一集的開獎名單；只有一集時讀那一集', (t) => {
  for (const [order, episodes] of Object.entries(ORDERS)) {
    const fx = root(t, episodes)
    const ready = fridayInputReadiness({ contract: fridayContract(fx.registryPath), podcastDir: fx.dir })
    assert.equal(ready.priorFriday, null, order)
    assert.ok(ready.inputIssues.some((issue) => AMBIGUOUS.test(issue)), `${order}: ${ready.inputIssues.join('\n')}`)
    assert.deepEqual([ready.calls, ready.events], [[], []], order)
  }
  const fx = root(t, SINGLE)
  const ready = fridayInputReadiness({ contract: fridayContract(fx.registryPath), podcastDir: fx.dir })
  assert.equal(ready.priorFriday, 'ep60')
  assert.deepEqual(ready.calls.map((call) => call.name), ['前集乙'])
  assert.ok(!ready.inputIssues.some((issue) => AMBIGUOUS.test(issue)))
})

test('check-friday-events：同日兩集回 source=null＋ambiguity；只有一集時解出那一集', (t) => {
  for (const [order, episodes] of Object.entries(ORDERS)) {
    const fx = root(t, episodes)
    const resolved = resolvePreviousFridaySource({ contract: fridayContract(fx.registryPath), podcastDir: fx.dir })
    assert.equal(resolved.source, null, order)
    assert.ok(resolved.issues.some((issue) => AMBIGUOUS.test(issue)), `${order}: ${resolved.issues.join('\n')}`)
  }
  const fx = root(t, SINGLE)
  const resolved = resolvePreviousFridaySource({ contract: fridayContract(fx.registryPath), podcastDir: fx.dir })
  assert.deepEqual(resolved.issues, [])
  assert.equal(resolved.source?.episodeArg, 'ep60')
  assert.equal(resolved.source?.sha256, createHash('sha256').update(fs.readFileSync(path.join(fx.dir, 'ep60/event-forward-register.json'))).digest('hex'))
})

test('recording-preflight：同日兩集要 Code 處理；只有一集時照常列那一集的未到期事件', (t) => {
  const thursdayNight = new Date('2026-10-08T12:00:00Z') // 台北 10/08（四）20:00，看 10/09（五）那集
  for (const [order, episodes] of Object.entries(ORDERS)) {
    const fx = root(t, episodes)
    fx.put('ep62/holdings-source.md', '# EP62 持倉\n本人 10/08 回覆：十月二日之後沒有新的買賣。\n')
    const result = inspectRecordingPreflight({ podcastDir: fx.dir, now: thursdayNight, freeBytes: 50 * 1024 ** 3 })
    assert.equal(result.status, 'CODE_ACTION_REQUIRED', `${order}: ${JSON.stringify(result)}`)
    assert.ok(result.code_issues.some((issue) => AMBIGUOUS.test(issue)), order)
    assert.ok(!result.notes.some((note) => /ep58|ep60/u.test(note)), `${order}: 不得任選一集列事件`)
  }
  const fx = root(t, SINGLE)
  fx.put('ep62/holdings-source.md', '# EP62 持倉\n本人 10/08 回覆：十月二日之後沒有新的買賣。\n')
  const result = inspectRecordingPreflight({ podcastDir: fx.dir, now: thursdayNight, freeBytes: 50 * 1024 ** 3 })
  assert.ok(!result.code_issues.some((issue) => AMBIGUOUS.test(issue)))
  assert.ok(result.notes.some((note) => note.includes('ep60-event（2026-10-20）')), result.notes.join('\n'))
})

// weekly gate 走公開入口 checkWeeklyTaiwanWatch 全程（Codex R14：只測內部 lineage 函式時，外層漏接呼叫也全綠）。
// 兩個系列都用已版控的合成 factory 備齊：feed／calendar／editorial、重算的 card-data、真 renderer 的 HTML、
// 符合 gate 的 PNG header（不是渲染出來的卡圖）。card lint 固定回技術 PASS。
function weeklySeries(fx) {
  const artifacts = {}
  const review = eventReviewFixture('EP62')
  for (const [scope, value] of [['weekly_event_review', review], ['weekly_taiwan_watch', fixtureForEpisode('EP62')]]) {
    const profile = seriesProfile(scope)
    value.editorial.window = structuredClone(value.calendar.window)
    value.editorialRaw = serializeJson(value.editorial)
    const rebuilt = buildWeeklyTaiwanWatch(value, { requireApproval: true })
    const dir = profile.seriesDirName
    for (const [name, raw] of [['calendar-feed.json', value.feedRaw], ['calendar.json', value.calendarRaw], ['editorial.json', value.editorialRaw],
      ['card-data.json', serializeJson(rebuilt)], [seriesHtmlFilename('EP62', profile), renderWeeklyTaiwanWatchHtml(rebuilt, { reviewStatus: 'approved' })]]) {
      fx.put(`ep62/${dir}/${name}`, raw)
    }
    const cards = {}
    for (const [index, role] of seriesRolesFromCards(rebuilt.cards).entries()) {
      const name = seriesCardFilename('EP62', index + 1, role, profile)
      const png = Buffer.alloc(25)
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(png)
      png.write('IHDR', 12)
      png.writeUInt32BE(1080, 16)
      png.writeUInt32BE(1080, 20)
      png[24] = index
      fs.mkdirSync(path.join(fx.dir, 'ep62', dir), { recursive: true })
      fs.writeFileSync(path.join(fx.dir, 'ep62', dir, name), png)
      cards[role] = `${dir}/${name}`
    }
    artifacts[scope] = { feed: `${dir}/calendar-feed.json`, calendar: `${dir}/calendar.json`, editorial: `${dir}/editorial.json`,
      card_data: `${dir}/card-data.json`, html: `${dir}/${seriesHtmlFilename('EP62', profile)}`, cards }
  }
  fx.put('ep62/deliverables.json', { schema_version: 1, episode: 62, slot: 'fri', artifacts })
  fs.mkdirSync(path.join(fx.dir, 'tools'), { recursive: true })
  fs.copyFileSync(path.join(import.meta.dirname, 'episode-types.json'), path.join(fx.dir, 'tools/episode-types.json'))
  // 兩個同日候選的前集預告都對得上本集回顧；選錯集不會因為預告對不上而被看出來，只能靠 ambiguity。
  for (const episode of ['ep58', 'ep60']) {
    fx.put(`${episode}/每週台股大小事/editorial.json`, { slots: review.editorial.slots.map((slot) => ({ event_id: slot.event_id })) })
    fx.put(`${episode}/上週大小事開獎/editorial.json`, { window: { end: '2026-08-01' }, slots: [{ headline: '舊標題' }] })
  }
}
const runWeekly = (fx) => checkWeeklyTaiwanWatch({ podcastDir: fx.dir, episodeArg: 'ep62', slot: 'fri',
  runCardLint: () => ({ ok: true, message: 'synthetic lint callback' }), requireApproval: true })

test('weekly gate（公開入口）：同日兩集只報 ambiguity；只有一集時通過，且真的拿那一集的預告比對', (t) => {
  for (const [order, episodes] of Object.entries(ORDERS)) {
    const fx = root(t, episodes)
    weeklySeries(fx)
    const result = runWeekly(fx)
    assert.ok(result.errors.length > 0 && result.errors.every((error) => AMBIGUOUS.test(error)), `${order}: ${result.errors.join('\n')}`)
  }
  const fx = root(t, SINGLE)
  weeklySeries(fx)
  assert.deepEqual(runWeekly(fx).errors, [])
  // 對照的牙齒：把唯一前集 ep60 的預告換掉，公開入口就要報 lineage 錯——證明單一前集時 lineage 也被走到。
  fx.put('ep60/每週台股大小事/editorial.json', { slots: [{ event_id: 'not-previewed' }] })
  assert.ok(runWeekly(fx).errors.some((error) => /未在前一週五集/u.test(error)))
})

test('author-prepare-digest：同日兩集不把任一集的事件檔算進輸入；只有一集時算進那一集', (t) => {
  for (const [order, episodes] of Object.entries(ORDERS)) {
    const fx = root(t, episodes)
    const { inputs } = authorPrepareDigest({ podcastDir: fx.dir, episode: 'ep62' })
    assert.ok(!Object.keys(inputs).some((name) => /^ep(58|60)\/event-forward-register\.json$/u.test(name)), `${order}: ${Object.keys(inputs).join(', ')}`)
  }
  const fx = root(t, SINGLE)
  const { inputs } = authorPrepareDigest({ podcastDir: fx.dir, episode: 'ep62' })
  assert.ok(Object.hasOwn(inputs, 'ep60/event-forward-register.json'), Object.keys(inputs).join(', '))
})

test('acceptance-identity：列順序不改身分；任一同日候選的日期變了，身分就變', (t) => {
  const identities = Object.values(ORDERS).map((episodes) => acceptanceIdentity(fridayContract(root(t, episodes).registryPath)))
  assert.equal(identities[0], identities[1])
  const moved = acceptanceIdentity(fridayContract(root(t, { ...ORDERS['ep58 在前'], ep58: { ...TIE.ep58, air_date: '2026-09-30' } }).registryPath))
  assert.notEqual(moved, identities[0])
  assert.notEqual(acceptanceIdentity(fridayContract(root(t, SINGLE).registryPath)), identities[0])
})
