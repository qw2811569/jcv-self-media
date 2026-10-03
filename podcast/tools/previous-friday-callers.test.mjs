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
import { priorFridayReviewLineage } from './lib/weekly-taiwan-watch-gate.mjs'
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
    put(`${episode}/event-forward-register.json`, { events: [{ event_id: `${episode}-event`, date: '2026-10-20' }] })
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
  assert.ok(!resolved.issues.some((issue) => AMBIGUOUS.test(issue)), resolved.issues.join('\n'))
  // fixture 的事件檔不是完整 register，所以 source 會被後續檢查擋下；要的是它擋在 ep60 而不是 ambiguity。
  assert.ok(resolved.issues.some((issue) => /ep60|EP60/u.test(issue)) || resolved.source?.episodeArg === 'ep60', resolved.issues.join('\n'))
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

test('weekly gate lineage：同日兩集直接報錯；只有一集時拿那一集的預告比對', (t) => {
  const current = { window: { start: '2026-10-05' }, slots: [{ event_id: 'ep60-a', headline: '新卡' }] }
  for (const [order, episodes] of Object.entries(ORDERS)) {
    const fx = root(t, episodes)
    assert.throws(() => priorFridayReviewLineage(fx.dir, 62, current), AMBIGUOUS, order)
  }
  const fx = root(t, SINGLE)
  assert.deepEqual(priorFridayReviewLineage(fx.dir, 62, current), [])
  // 對照的牙齒：拿 ep58 的預告來比就會報「未在前一週五集預告」。
  assert.notDeepEqual(priorFridayReviewLineage(fx.dir, 62, { ...current, slots: [{ event_id: 'ep58-a', headline: '新卡' }] }), [])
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
