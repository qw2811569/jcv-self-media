import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { resolveIndustryInputs, industryWeekSections, resolveQ4WeekAdoption } from './build-cowork-brief.mjs'
import { checkIndustryQ4Due } from './check-industry-q4-due.mjs'

const source = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = relative => fs.readFileSync(path.join(source, relative), 'utf8')
const put = (root, relative, value) => {
  const target = path.join(root, relative)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.writeFileSync(target, typeof value === 'string' ? value : JSON.stringify(value, null, 2))
}
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'industry-q4-binding-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  for (const relative of ['data/industry-map-curriculum.json', 'industry-map-roadmap.md', 'episode-registry.json']) put(root, relative, read(relative))
  fs.mkdirSync(path.join(root, '產業地圖'), { recursive: true })
  fs.cpSync(path.join(source, '產業地圖/data'), path.join(root, '產業地圖/data'), { recursive: true })
  put(root, 'data/industry-map-series-state.json', { episodes: [{ episode: 'ep59', air_date: '2026-09-30', chain_id: null, purpose: 'cross_chain', chain_ref: null }] })
  put(root, 'data/q4-2026-opportunities.json', read('data/q4-2026-opportunities.json'))
  put(root, 'review/w04-2026-09-30-recheck.json', read('review/w04-2026-09-30-recheck.json'))
  put(root, 'data/challenger-models/wistron-forward-model-20260917.json', read('data/challenger-models/wistron-forward-model-20260917.json'))
  const makeReceipt = (role, relative) => {
    const bytes = fs.readFileSync(path.join(root, relative))
    return { role, path: relative, bytes: bytes.length, sha256: crypto.createHash('sha256').update(bytes).digest('hex') }
  }
  return { root, makeReceipt }
}
const load = f => resolveIndustryInputs(f.root, 'ep59', '2026-09-30', f.makeReceipt)
const runDueCli = (root, today = '2026-09-29') => spawnSync(process.execPath, [
  path.join(source, 'tools/check-industry-q4-due.mjs'), '--episode', 'ep59', '--today', today, '--root', root,
], { encoding: 'utf8' })

test('W04 暫定狀態不准凍結 brief；缺季度原件也不放行', t => {
  const f = fixture(t)
  const q4 = JSON.parse(read('data/q4-2026-opportunities.json'))
  q4.status = 'provisional'
  put(f.root, 'data/q4-2026-opportunities.json', q4)
  assert.throws(() => load(f), /尚待 2026-09-29\(Tue\) 收盤重算/u)
  fs.rmSync(path.join(f.root, 'data/q4-2026-opportunities.json'))
  assert.throws(() => load(f), /industry_q4_opportunities 缺檔/u)
})

test('W04 週二到期與錄音日共用採用判準；不能用明日結果冒充今日已完成', t => {
  const f = fixture(t)
  const q4 = JSON.parse(read('data/q4-2026-opportunities.json'))
  const week = JSON.parse(read('data/industry-map-curriculum.json')).weeks.find(item => item.week === 4)
  const result = JSON.parse(read('review/w04-2026-09-30-recheck.json'))
  const registry = JSON.parse(read('episode-registry.json'))
  registry.active_episode = 'ep59'
  put(f.root, 'episode-registry.json', registry)
  assert.doesNotThrow(() => resolveQ4WeekAdoption({ q4, week, result }))
  assert.throws(() => checkIndustryQ4Due({ root: f.root, episode: 'ep59', today: '2026-09-29' }), /結果缺錄音前日期/u)

  result.as_of = '2026-09-29(Tue)'
  put(f.root, q4.recheck.result_path, result)
  assert.equal(checkIndustryQ4Due({ root: f.root, episode: 'ep59', today: '2026-09-29' }).status, 'W04_RECHECK_READY')

  q4.status = 'provisional'
  put(f.root, 'data/q4-2026-opportunities.json', q4)
  assert.throws(() => checkIndustryQ4Due({ root: f.root, episode: 'ep59', today: '2026-09-29' }), /尚待 2026-09-29/u)

  registry.active_episode = 'ep61'
  registry.episodes.ep61 = { episode: 61, air_date: '2026-10-07', weekday: 'wed', slot_type: 'wed', status: 'in_production' }
  put(f.root, 'episode-registry.json', registry)
  assert.equal(checkIndustryQ4Due({ root: f.root, episode: 'ep61', today: '2026-10-06' }).status, 'NOT_APPLICABLE')
})

test('W04 尚未到期時回 NOT_DUE，不讀不存在的重算結果', t => {
  const f = fixture(t)
  const registry = JSON.parse(read('episode-registry.json'))
  registry.active_episode = 'ep59'
  put(f.root, 'episode-registry.json', registry)
  fs.rmSync(path.join(f.root, 'review/w04-2026-09-30-recheck.json'))
  assert.deepEqual(checkIndustryQ4Due({ root: f.root, episode: 'ep59', today: '2026-09-28' }), {
    status: 'NOT_DUE', episode: 'ep59', due: '2026-09-29(Tue)',
  })
})

test('真 Node CLI：9/29 缺結果與 due 漂到 9/30 都非零，不能被 main exit code 假綠掩蓋', t => {
  const f = fixture(t)
  const registry = JSON.parse(read('episode-registry.json'))
  registry.active_episode = 'ep59'
  put(f.root, 'episode-registry.json', registry)
  const q4 = JSON.parse(read('data/q4-2026-opportunities.json'))
  fs.rmSync(path.join(f.root, q4.recheck.result_path))
  const missing = runDueCli(f.root)
  assert.equal(missing.status, 3, `${missing.stdout}${missing.stderr}`)
  assert.match(missing.stderr, /W04_RECHECK_BLOCKED/u)

  q4.recheck.due = '2026-09-30(Wed)'
  put(f.root, 'data/q4-2026-opportunities.json', q4)
  const drifted = runDueCli(f.root)
  assert.equal(drifted.status, 3, `${drifted.stdout}${drifted.stderr}`)
  assert.match(drifted.stderr, /W04_RECHECK_BLOCKED.*recheck\.due 與採用判準不同步/u)
  assert.throws(() => load(f), /recheck\.due 與採用判準不同步/u)
})

test('真 Node CLI：roadmap 漂移時沿用 builder 完整課表檢查，不假報 READY', t => {
  const f = fixture(t)
  const registry = JSON.parse(read('episode-registry.json'))
  registry.active_episode = 'ep59'
  put(f.root, 'episode-registry.json', registry)
  const roadmap = read('industry-map-roadmap.md')
  assert.match(roadmap, /\| W04 \|/u)
  put(f.root, 'industry-map-roadmap.md', roadmap.replace('| W04 |', '| W04-DRIFT |'))
  const broken = runDueCli(f.root)
  assert.equal(broken.status, 3, `${broken.stdout}${broken.stderr}`)
  assert.match(broken.stderr, /W04_RECHECK_BLOCKED.*未通過完整課表檢查/us)
})

test('W04 採用時綁季度與重算雙 receipt，且換主線說法不叫加深 ABF', t => {
  const f = fixture(t)
  const q4 = JSON.parse(read('data/q4-2026-opportunities.json'))
  q4.status = 'adopted'
  q4.recheck.result_path = 'data/q4-recheck-20260929.json'
  put(f.root, q4.recheck.result_path, { as_of: '2026-09-30(Wed)', decision: 'adopted', ranking: ['odm', 'ccl'], researcher: 'Codex', cross_model_review: { reviewer: 'Claude', status: 'PASS' }, valuation_three_rulers: JSON.parse(read('review/w04-2026-09-30-recheck.json')).valuation_three_rulers })
  put(f.root, 'data/q4-2026-opportunities.json', q4)
  const industry = load(f)
  assert.equal(industry.q4Receipt.role, 'industry_q4_opportunities')
  assert.equal(industry.q4RecheckReceipt.role, 'industry_q4_recheck')
  assert.equal(industry.challengerModelReceipt.role, 'industry_q4_wistron_model')
  assert.equal(industry.revisitTopicId, 'abf-substrate')
  const joined = industryWeekSections(industry, 59).join('\n')
  assert.match(joined, /本週換主線/u)
  assert.match(joined, /W04 已複審研究題目/u)
  assert.match(joined, /緯創3231 PE=14\.65、PB=3\.04、PS=停用/u)
  assert.match(joined, /光聖6442 PE=44\.08、PB=9\.01、PS=9\.8/u)
  assert.match(joined, /EP57 實錄尚未核對/u)
  assert.doesNotMatch(joined, /加深了什麼|。。/u)
})

test('W04 重算結果缺日期、順位或獨立複審時仍擋下', t => {
  const f = fixture(t)
  const q4 = JSON.parse(read('data/q4-2026-opportunities.json'))
  q4.status = 'adopted'
  q4.recheck.result_path = 'data/q4-recheck-20260929.json'
  put(f.root, 'data/q4-2026-opportunities.json', q4)
  const result = { as_of: '2026-09-28(Mon)', decision: 'adopted', ranking: ['odm', 'ccl'], researcher: 'Codex', cross_model_review: { reviewer: 'Claude', status: 'PASS' } }
  put(f.root, q4.recheck.result_path, result)
  assert.throws(() => load(f), /結果缺錄音前日期/u)
  result.as_of = '2026-09-30(Wed)'
  result.ranking = ['ccl', 'odm']
  put(f.root, q4.recheck.result_path, result)
  assert.throws(() => load(f), /主線順位/u)
  result.ranking = ['odm', 'ccl']
  result.cross_model_review.reviewer = 'Codex'
  put(f.root, q4.recheck.result_path, result)
  assert.throws(() => load(f), /獨立反方複審/u)
})

test('季度來源週次與課表不一致時擋下', t => {
  const f = fixture(t)
  const q4 = JSON.parse(read('data/q4-2026-opportunities.json'))
  q4.weeks[0].angle = '錯的主題'
  put(f.root, 'data/q4-2026-opportunities.json', q4)
  assert.throws(() => load(f), /與課表不同步/u)
})

test('緯創挑戰週綁自己的前瞻模型，不拿同業三尺代算', t => {
  const f = fixture(t)
  const state = JSON.parse(fs.readFileSync(path.join(f.root, 'data/industry-map-series-state.json'), 'utf8'))
  state.episodes.push({ episode: 'ep61', air_date: '2026-10-14', chain_id: null, purpose: 'cross_chain', chain_ref: null })
  put(f.root, 'data/industry-map-series-state.json', state)
  const modelPath = 'data/challenger-models/wistron-forward-model-20260917.json'
  put(f.root, modelPath, read(modelPath))
  const industry = resolveIndustryInputs(f.root, 'ep61', '2026-10-14', f.makeReceipt)
  assert.equal(industry.challengerModelReceipt.role, 'industry_q4_wistron_model')
  const laterWeek = industryWeekSections(industry, 61).join('\n')
  assert.match(laterWeek, /緯創 3231 的專屬前瞻模型快照已綁/u)
  assert.match(laterWeek, /本週暫定研究題目（W05–W17 不沿用 W04 採用狀態）/u)
  fs.appendFileSync(path.join(f.root, modelPath), ' ')
  assert.throws(() => resolveIndustryInputs(f.root, 'ep61', '2026-10-14', f.makeReceipt), /原凍結模型 SHA 不符/u)
})

test('W05–W17 不因 W04 採用而冒充整季已定案', t => {
  const f = fixture(t)
  const state = JSON.parse(fs.readFileSync(path.join(f.root, 'data/industry-map-series-state.json'), 'utf8'))
  state.episodes.push({ episode: 'ep60', air_date: '2026-10-07', chain_id: null, purpose: 'cross_chain', chain_ref: null })
  put(f.root, 'data/industry-map-series-state.json', state)
  const q4 = JSON.parse(read('data/q4-2026-opportunities.json'))
  q4.status = 'adopted'
  put(f.root, 'data/q4-2026-opportunities.json', q4)
  const industry = resolveIndustryInputs(f.root, 'ep60', '2026-10-07', f.makeReceipt)
  assert.match(industryWeekSections(industry, 60).join('\n'), /本週暫定研究題目/u)
  q4.weeks[1].status = 'adopted'
  put(f.root, 'data/q4-2026-opportunities.json', q4)
  assert.throws(() => resolveIndustryInputs(f.root, 'ep60', '2026-10-07', f.makeReceipt), /不得冒充已採用/u)
})
