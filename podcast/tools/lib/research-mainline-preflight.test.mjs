import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { inspectResearchMainlinePreflight as inspectPreflight } from './research-mainline-preflight.mjs'
import { JOB_STATE_CONTRACT } from './research-mainline-job.mjs'
import { reconcileResearchMainlineDeadline } from './research-mainline-deadline.mjs'
import { classifyLaneResult, renderNotification, notifyLaneResult } from './production-notify.mjs'

// Existing branch tests isolate preflight from the writer's already-tested
// read-only calendar gate. The calendar-to-notification seam is tested below.
const inspectResearchMainlinePreflight = args => inspectPreflight({
  inspectCalendar: () => ({ status: 'READY', blockers: [] }), ...args,
})

const hash = 'a'.repeat(64)
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mainline-preflight-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.mkdirSync(path.join(root, 'data/strategy-evaluation'), { recursive: true })
  const registry = { active_episode: 'ep60', episodes: { ep60: {
    slot_type: 'fri', air_date: '2026-10-02', status: 'in_production',
  } } }
  const entries = [52, 54, 56, 58].map((number, position) => ({
    episode: `ep${number}`, cohort_kind: 'WEEKLY', sequence: position + 1,
    selection_date: ['2026-09-04', '2026-09-11', '2026-09-18', '2026-09-25'][position],
    issuance_ref: position < 2 ? { path: `ep${number}/research-mainline-shadow-issuance.json`, sha256: hash } : null,
    settlement_ref: { path: `ep${number}/research-mainline-shadow-settlement.json`, sha256: hash },
  }))
  const index = { contract_version: 'research-mainline-shadow-index-v1',
    strategy_id: 'research-mainline-shadow-v1',
    active_policy_ref: { path: 'data/strategy-evaluation/research-mainline-shadow-policy-v2.json',
      version: 'research-mainline-shadow-v2', sha256: hash }, entries, reviews: [] }
  const write = () => {
    fs.writeFileSync(path.join(root, 'episode-registry.json'), JSON.stringify(registry))
    fs.writeFileSync(path.join(root, 'data/strategy-evaluation/research-mainline-shadow-index.json'), JSON.stringify(index))
  }
  write()
  return { root, registry, index, write }
}

test('第四週結算後即點名四週未審，不等週五 16:30 或晚間卡片 lane', t => {
  const f = fixture(t)
  const before = inspectResearchMainlinePreflight({ podcastDir: f.root, now: new Date('2026-09-26T01:00:00Z') })
  assert.equal(before.status, 'FOUR_WEEK_REVIEW_REQUIRED')
  assert.equal(before.episode, null)
  assert.match(before.next_action, /不等下週五 16:30/u)
  const due = inspectResearchMainlinePreflight({ podcastDir: f.root, now: new Date('2026-10-02T08:30:00Z') })
  assert.equal(due.status, 'FOUR_WEEK_REVIEW_REQUIRED')
  assert.equal(due.episode, 'ep60')
  assert.match(due.next_action, /不可用 MISSED 冒充 CASH/u)
})

test('尚未結算四週時，非發行時段不誤報', t => {
  const f = fixture(t)
  f.index.entries.pop()
  f.write()
  const before = inspectResearchMainlinePreflight({ podcastDir: f.root, now: new Date('2026-09-20T01:00:00Z') })
  assert.equal(before.status, 'NOT_DUE')
})

test('第四週有發行但尚未結算，不得誤報四週回顧已到期', t => {
  const f = fixture(t)
  f.index.entries[3].settlement_ref = null
  f.index.entries[3].issuance_ref = { path: 'ep58/research-mainline-shadow-issuance.json', sha256: hash }
  f.write()
  const before = inspectResearchMainlinePreflight({ podcastDir: f.root, now: new Date('2026-09-26T01:00:00Z') })
  assert.equal(before.status, 'NOT_DUE')
  const due = inspectResearchMainlinePreflight({ podcastDir: f.root, now: new Date('2026-10-02T08:30:00Z') })
  assert.equal(due.status, 'INPUT_BLOCKED')
  assert.match(due.error, /尚未全部結算/u)
  const overdue = inspectResearchMainlinePreflight({ podcastDir: f.root, now: new Date('2026-10-03T00:05:00Z') })
  assert.equal(overdue.status, 'INPUT_BLOCKED', '截止後四週未結算也不能退回 NOT_DUE 靜音')
})

test('到點仍是前一集 registry 時判缺件，不得以 NOT_DUE 靜默放行', t => {
  const f = fixture(t)
  f.registry.active_episode = 'ep58'
  f.registry.episodes.ep58 = { slot_type: 'fri', air_date: '2026-09-25', status: 'in_production' }
  f.write()
  const due = inspectResearchMainlinePreflight({ podcastDir: f.root, now: new Date('2026-10-02T08:30:00Z') })
  assert.equal(due.status, 'INPUT_BLOCKED')
  assert.equal(due.target_date, '2026-10-02')
  assert.match(renderNotification(classifyLaneResult('mainline', due)).title, /2026-10-02.*集號未就緒/u)
  assert.match(due.error, /registry active=ep58/u)
})

test('週四盤後未建週五 exact 集號，提前預警；建好後不誤報', async t => {
  const f = fixture(t)
  f.index.reviews.push({ start_sequence: 1, end_sequence: 4,
    review_ref: { path: 'data/strategy-evaluation/research-mainline-review-0001-0004-2026-09-26.json', sha256: hash } })
  f.registry.active_episode = 'ep59'
  f.registry.episodes.ep59 = { slot_type: 'wed', air_date: '2026-09-30', status: 'in_production' }
  delete f.registry.episodes.ep60
  f.write()
  const before = inspectResearchMainlinePreflight({ podcastDir: f.root,
    now: new Date('2026-10-01T10:50:00Z'), verify: () => ({}) })
  assert.equal(before.status, 'NOT_DUE', '週四盤後建集窗口未結束前不催')
  const missing = inspectResearchMainlinePreflight({ podcastDir: f.root,
    now: new Date('2026-10-01T11:00:00Z'), verify: () => ({}) })
  assert.equal(missing.status, 'INPUT_BLOCKED')
  assert.match(missing.error, /2026-10-02\(Fri\).*active=ep59/u)
  f.registry.active_episode = 'ep58'
  f.registry.episodes.ep58 = { slot_type: 'fri', air_date: '2026-09-25', status: 'published' }
  f.write()
  const staleFriday = inspectResearchMainlinePreflight({ podcastDir: f.root,
    now: new Date('2026-10-01T11:00:00Z'), verify: () => ({ target_terminal_status: 'MISSED_ISSUANCE' }) })
  assert.equal(staleFriday.status, 'INPUT_BLOCKED', '前週 Friday 已結算，也不能蓋掉明日建集警報')
  assert.match(staleFriday.error, /2026-10-02\(Fri\).*active=ep58/u)
  const notice = classifyLaneResult('mainline', staleFriday)
  assert.equal(notice.kind, 'blocked')
  assert.equal(notice.next, staleFriday.next_action, '通知不可把具體建集處置換成泛用訊息')
  assert.equal(notice.target_date, '2026-10-02')
  assert.match(renderNotification(notice).title, /2026-10-02.*集號未就緒/u)
  assert.doesNotMatch(renderNotification(notice).title, /EP58/u)
  assert.match(renderNotification(notice).body, /ensure-production-episode/u)
  const sent = []
  const transport = async message => { sent.push(message); return { outcome: 'sent', channel: 'test' } }
  assert.equal((await notifyLaneResult({ podcastDir: f.root, lane: 'mainline', result: staleFriday,
    now: new Date('2026-10-01T11:00:00Z'), transport })).action, 'notified')
  for (const time of ['2026-10-01T16:00:00Z', '2026-10-02T08:29:00Z']) {
    const fridayBeforeCutoff = inspectResearchMainlinePreflight({ podcastDir: f.root,
      now: new Date(time), verify: () => ({ target_terminal_status: 'MISSED_ISSUANCE' }) })
    assert.equal(fridayBeforeCutoff.status, 'INPUT_BLOCKED', '週五 16:30 前不可退回前週結案通知')
    assert.equal(fridayBeforeCutoff.target_date, '2026-10-02')
    assert.equal((await notifyLaneResult({ podcastDir: f.root, lane: 'mainline', result: fridayBeforeCutoff,
      now: new Date(time), transport })).action, 'deduped')
  }
  assert.equal(sent.length, 1, '跨週四午夜不得重送前集 MISSED 或洗掉缺號警報')
  f.registry.episodes.ep60 = { slot_type: 'fri', air_date: '2026-10-02', status: 'in_production' }
  f.write()
  const inactive = inspectResearchMainlinePreflight({ podcastDir: f.root,
    now: new Date('2026-10-01T11:00:00Z'), verify: () => ({ target_terminal_status: 'MISSED_ISSUANCE' }) })
  assert.equal(inactive.status, 'INPUT_BLOCKED')
  assert.match(inactive.error, /已建但未成為 active_episode/u)
  assert.match(inactive.next_action, /active 切換/u)
  f.registry.active_episode = 'ep60'
  f.write()
  const ready = inspectResearchMainlinePreflight({ podcastDir: f.root,
    now: new Date('2026-10-01T11:00:00Z'), verify: () => ({}) })
  assert.equal(ready.status, 'NOT_DUE', '週五集已建立，週四不提前叫選股模型')
})

test('週四晚補登前週 MISSED：先複驗當集終局，再回報下週缺號，不可誤稱寫入失敗', async t => {
  const f = fixture(t)
  f.index.entries.pop()
  f.registry.active_episode = 'ep58'
  f.registry.episodes.ep58 = { slot_type: 'fri', air_date: '2026-09-25', status: 'in_production' }
  f.write()
  const now = new Date('2026-10-01T11:00:00Z')
  const inspect = args => inspectResearchMainlinePreflight({ ...args,
    verify: () => ({ target_terminal_status: 'MISSED_ISSUANCE' }) })
  const record = ({ write }) => {
    if (write) {
      f.index.entries.push({ episode: 'ep58', cohort_kind: 'WEEKLY', sequence: 4,
        selection_date: '2026-09-25', issuance_ref: null,
        settlement_ref: { path: 'ep58/research-mainline-shadow-settlement.json', sha256: hash } })
      f.write()
    }
    return { settlement_ref: { path: 'ep58/research-mainline-shadow-settlement.json', sha256: hash } }
  }
  const result = await reconcileResearchMainlineDeadline({ podcastDir: f.root, now, inspect, record })
  assert.equal(result.status, 'INPUT_BLOCKED')
  assert.equal(result.auto_recorded, true)
  assert.equal(result.target_date, '2026-10-02')
  assert.match(result.error, /2026-10-02/u)
  assert.doesNotMatch(result.error, /複驗未過/u)
  assert.equal(result.settlement_ref.path, 'ep58/research-mainline-shadow-settlement.json')
})

test('週五截止後仍無發行或漏發登記，週六不可變回 NOT_DUE 靜音', t => {
  const f = fixture(t)
  f.index.reviews.push({ start_sequence: 1, end_sequence: 4,
    review_ref: { path: 'data/strategy-evaluation/research-mainline-review-0001-0004-2026-09-26.json', sha256: hash } })
  f.write()
  const overdue = inspectResearchMainlinePreflight({ podcastDir: f.root,
    now: new Date('2026-10-03T00:05:00Z'), verify: () => ({}) })
  assert.equal(overdue.status, 'MISSED_RECORDING_REQUIRED')
  assert.equal(overdue.episode, 'ep60')
  assert.match(overdue.next_action, /不得回填 STOCK／CASH/u)
})

test('逾期漏發前四週回顧未簽，先點名回顧，不指示無法通過 checker 的登記', t => {
  const f = fixture(t)
  const overdue = inspectResearchMainlinePreflight({ podcastDir: f.root,
    now: new Date('2026-10-03T00:05:00Z') })
  assert.equal(overdue.status, 'FOUR_WEEK_REVIEW_REQUIRED')
  assert.equal(overdue.episode, 'ep60')
  assert.match(overdue.next_action, /簽完才可登記 ep60 漏發/u)
})

test('週五截止後 registry 已切下集，仍追出前一週未登記的研究主線', t => {
  const f = fixture(t)
  f.index.reviews.push({ start_sequence: 1, end_sequence: 4,
    review_ref: { path: 'data/strategy-evaluation/research-mainline-review-0001-0004-2026-09-26.json', sha256: hash } })
  f.registry.active_episode = 'ep61'
  f.registry.episodes.ep61 = { slot_type: 'wed', air_date: '2026-10-07', status: 'in_production' }
  f.write()
  const result = inspectResearchMainlinePreflight({ podcastDir: f.root, now: new Date('2026-10-07T01:00:00Z'), verify: () => ({}) })
  assert.equal(result.status, 'INPUT_BLOCKED')
  assert.equal(result.episode, 'ep60')
  assert.match(result.error, /逾期仍無研究主線正式登記/u)
})

test('預期週五集未進 registry 也判紅，不把缺集當停播或 NOT_DUE', t => {
  const f = fixture(t)
  f.index.reviews.push({ start_sequence: 1, end_sequence: 4,
    review_ref: { path: 'data/strategy-evaluation/research-mainline-review-0001-0004-2026-09-26.json', sha256: hash } })
  delete f.registry.episodes.ep60
  f.registry.active_episode = 'ep61'
  f.registry.episodes.ep61 = { slot_type: 'wed', air_date: '2026-10-07', status: 'in_production' }
  f.write()
  const result = inspectResearchMainlinePreflight({ podcastDir: f.root, now: new Date('2026-10-07T01:00:00Z'), verify: () => ({}) })
  assert.equal(result.status, 'INPUT_BLOCKED')
  assert.equal(result.episode, null)
  assert.match(result.error, /registry 沒有該週五集/u)
})

test('四週回顧尚未簽時，通知仍須點出被切換掉的逾期週', t => {
  const f = fixture(t)
  f.registry.active_episode = 'ep61'
  f.registry.episodes.ep61 = { slot_type: 'wed', air_date: '2026-10-07', status: 'in_production' }
  f.write()
  const result = inspectResearchMainlinePreflight({ podcastDir: f.root, now: new Date('2026-10-07T01:00:00Z') })
  assert.equal(result.status, 'FOUR_WEEK_REVIEW_REQUIRED')
  assert.deepEqual(result.overdue_week, { date: '2026-10-02', episode: 'ep60' })
  assert.match(result.next_action, /2026-10-02\(Fri\) ep60 也已逾期未登記/u)
})

test('第五週漏發後，第六週仍須追第一至四週回顧', t => {
  const f = fixture(t)
  f.index.entries.push({ episode: 'ep60', cohort_kind: 'WEEKLY', sequence: 5,
    selection_date: '2026-10-02', issuance_ref: null,
    settlement_ref: { path: 'ep60/research-mainline-shadow-settlement.json', sha256: hash } })
  f.registry.active_episode = 'ep62'
  f.registry.episodes.ep62 = { slot_type: 'fri', air_date: '2026-10-16', status: 'in_production' }
  f.write()
  const due = inspectResearchMainlinePreflight({ podcastDir: f.root, now: new Date('2026-10-16T08:30:00Z') })
  assert.equal(due.status, 'FOUR_WEEK_REVIEW_REQUIRED')
  assert.match(due.next_action, /第 1–4 週/u)
})

test('手填 review index 不能解鎖；驗過前四週才點名正式發行', t => {
  const f = fixture(t)
  f.index.reviews.push({ start_sequence: 1, end_sequence: 4,
    review_ref: { path: 'data/strategy-evaluation/research-mainline-review-0001-0004-2026-09-26.json', sha256: hash } })
  f.write()
  const args = { podcastDir: f.root, now: new Date('2026-10-02T09:00:00Z') }
  assert.match(inspectResearchMainlinePreflight({ ...args, verify: () => { throw Error('fake signoff') } }).error, /fake signoff/u)
  const due = inspectResearchMainlinePreflight({ ...args, verify: () => ({}) })
  assert.equal(due.status, 'ISSUANCE_REQUIRED')
  assert.equal(due.sequence, 5)
  assert.match(due.next_action, /不會代寫/u)
})

test('writer 已停在人工處理狀態，預檢通知具名卡點而非反覆說尚未發行', t => {
  const f = fixture(t)
  f.index.reviews.push({ start_sequence: 1, end_sequence: 4,
    review_ref: { path: 'data/strategy-evaluation/research-mainline-review-0001-0004-2026-09-26.json', sha256: hash } })
  f.write()
  const stateDir = path.join(f.root, 'data/mainline-jobs/ep60')
  fs.mkdirSync(stateDir, { recursive: true })
  fs.writeFileSync(path.join(stateDir, 'state.json'), JSON.stringify({
    contract_version: JOB_STATE_CONTRACT, stages: {},
    last_status: 'MODEL_OUTPUT_UNVERIFIED', last_stage: 'codex_memo',
    last_next_action: '中斷的 memo 可能不完整，需人工核對',
  }))
  const result = inspectResearchMainlinePreflight({ podcastDir: f.root,
    now: new Date('2026-10-02T08:30:00Z'), verify: () => ({}) })
  assert.equal(result.status, 'WRITER_ATTENTION_REQUIRED')
  assert.equal(result.writer_status, 'MODEL_OUTPUT_UNVERIFIED')
  assert.match(result.next_action, /中斷的 memo 可能不完整/u)
  const event = classifyLaneResult('mainline', result)
  assert.equal(event.owner, 'Code（研究主線停住）')
  assert.match(renderNotification(event).body, /MODEL_OUTPUT_UNVERIFIED/u)
  fs.writeFileSync(path.join(stateDir, 'state.json'), JSON.stringify({
    contract_version: JOB_STATE_CONTRACT, stages: {}, last_status: 'DECISION_DISPUTED',
    last_next_action: 'r2 仍拒簽；不發行或冒充 CASH',
  }))
  const disputed = inspectResearchMainlinePreflight({ podcastDir: f.root,
    now: new Date('2026-10-02T08:30:00Z'), verify: () => ({}) })
  assert.equal(disputed.status, 'WRITER_ATTENTION_REQUIRED')
  assert.match(renderNotification(classifyLaneResult('mainline', disputed)).body, /DECISION_DISPUTED/u)
  fs.writeFileSync(path.join(stateDir, 'state.json'), JSON.stringify({
    contract_version: JOB_STATE_CONTRACT, stages: {}, last_status: 'SPAWN_WINDOW_CLOSED',
    last_stage: 'codex_mutual', last_next_action: '23:00 後不得再啟動模型，需人工接手',
  }))
  const closed = inspectResearchMainlinePreflight({ podcastDir: f.root,
    now: new Date('2026-10-02T15:05:00Z'), verify: () => ({}) })
  assert.equal(closed.status, 'WRITER_ATTENTION_REQUIRED')
  assert.equal(closed.writer_status, 'SPAWN_WINDOW_CLOSED')
  assert.match(renderNotification(classifyLaneResult('mainline', closed)).body, /SPAWN_WINDOW_CLOSED/u)
  fs.writeFileSync(path.join(stateDir, 'state.json'), JSON.stringify({
    contract_version: JOB_STATE_CONTRACT, stages: {}, last_status: 'SOURCE_INVENTORY_FAILED',
    last_stage: 'codex_mutual', last_next_action: '來源盤點失敗，需人工核對',
  }))
  const inventoryFailed = inspectResearchMainlinePreflight({ podcastDir: f.root,
    now: new Date('2026-10-02T09:05:00Z'), verify: () => ({}) })
  assert.equal(inventoryFailed.status, 'WRITER_ATTENTION_REQUIRED')
  assert.equal(inventoryFailed.writer_status, 'SOURCE_INVENTORY_FAILED')
  assert.match(inventoryFailed.next_action, /來源盤點失敗/u)
  fs.writeFileSync(path.join(stateDir, 'state.json'), JSON.stringify({
    contract_version: JOB_STATE_CONTRACT, stages: {}, last_status: 'DECISION_DISPUTED',
    last_next_action: 'r2 仍拒簽；不發行或冒充 CASH',
  }))
  const saturday = inspectResearchMainlinePreflight({ podcastDir: f.root,
    now: new Date('2026-10-03T01:00:00Z'), verify: () => ({}) })
  assert.equal(saturday.status, 'MISSED_RECORDING_REQUIRED')
  assert.equal(saturday.writer_status, 'DECISION_DISPUTED')
  assert.match(saturday.next_action, /r2 仍拒簽/u)
  assert.match(renderNotification(classifyLaneResult('mainline', saturday)).body, /具名分歧/u)
  fs.writeFileSync(path.join(stateDir, 'state.json'), JSON.stringify({
    contract_version: JOB_STATE_CONTRACT, stages: {}, last_status: 'ISSUED',
  }))
  assert.equal(inspectResearchMainlinePreflight({ podcastDir: f.root,
    now: new Date('2026-10-02T08:30:00Z'), verify: () => ({}) }).status, 'ISSUANCE_REQUIRED')
})

test('自動登記漏發時，reason 照實寫 writer 停點：可重試狀態、壞 state、沒有 state 都不混成同一句', async t => {
  const f = fixture(t)
  f.index.reviews.push({ start_sequence: 1, end_sequence: 4,
    review_ref: { path: 'data/strategy-evaluation/research-mainline-review-0001-0004-2026-09-26.json', sha256: hash } })
  f.write()
  const stateDir = path.join(f.root, 'data/mainline-jobs/ep60')
  const saturday = new Date('2026-10-03T01:00:00Z')
  const reasonFor = async raw => {
    fs.rmSync(stateDir, { recursive: true, force: true })
    if (raw !== null) {
      fs.mkdirSync(stateDir, { recursive: true })
      fs.writeFileSync(path.join(stateDir, 'state.json'),
        typeof raw === 'string' ? raw : JSON.stringify({ contract_version: JOB_STATE_CONTRACT, stages: {}, ...raw }))
    }
    const reasons = []
    await reconcileResearchMainlineDeadline({ podcastDir: f.root, now: saturday,
      inspect: args => inspectResearchMainlinePreflight({ ...args, verify: () => ({}) }),
      record: ({ reason }) => { reasons.push(reason); return { settlement_ref: null } } })
    assert.ok(reasons.length >= 1)
    assert.ok(reasons.every(reason => reason === reasons[0]))
    return reasons[0]
  }
  const disputed = await reasonFor({ last_status: 'DECISION_DISPUTED', last_stage: 'decision_r2',
    last_next_action: 'r2 仍拒簽；不發行或冒充 CASH' })
  assert.match(disputed, /並非事前 CASH/u)
  assert.match(disputed, /writer 停在 DECISION_DISPUTED\/decision_r2：雙方具名分歧/u)
  // 白天會自動重試的狀態，截止後也是真停點，不能說成「沒有紀錄」。
  const retryable = await reasonFor({ last_status: 'MODEL_STAGE_FAILED', last_stage: 'codex_memo',
    last_next_action: 'codex_memo 第 2 次失敗' })
  assert.match(retryable, /writer 停在 MODEL_STAGE_FAILED\/codex_memo（codex_memo 第 2 次失敗）。/u)
  const overdue = inspectResearchMainlinePreflight({ podcastDir: f.root, now: saturday, verify: () => ({}) })
  assert.equal(overdue.status, 'MISSED_RECORDING_REQUIRED')
  assert.equal(overdue.writer_status, 'MODEL_STAGE_FAILED')
  assert.equal(overdue.writer_stage, 'codex_memo')
  assert.match(await reasonFor('{not json'), /writer state 無法判讀：研究主線 writer state 無法讀取/u)
  assert.match(await reasonFor({ last_status: null }), /writer state 存在，但沒有記錄停點狀態/u)
  const missing = await reasonFor(null)
  assert.match(missing, /沒有研究主線 writer state；是否曾啟動與實際停點無法由此確認/u)
  assert.doesNotMatch(missing, /未啟動/u)
})

test('發行存在但沒有 index 不可報完成；登記後也要完整 checker 通過', t => {
  const f = fixture(t)
  fs.mkdirSync(path.join(f.root, 'ep60'))
  fs.writeFileSync(path.join(f.root, 'ep60/research-mainline-shadow-issuance.json'), '{}')
  const args = { podcastDir: f.root, now: new Date('2026-10-02T09:00:00Z') }
  assert.match(inspectResearchMainlinePreflight(args).error, /未登記 index/u)
  f.index.entries.push({ episode: 'ep60', cohort_kind: 'WEEKLY', sequence: 5,
    selection_date: '2026-10-02', issuance_ref: { path: 'ep60/research-mainline-shadow-issuance.json', sha256: hash },
    settlement_ref: null })
  f.write()
  assert.equal(inspectResearchMainlinePreflight({ ...args, verify: () => { throw Error('bad SHA') } }).status, 'INPUT_BLOCKED')
  assert.equal(inspectResearchMainlinePreflight({ ...args, verify: () => ({}) }).status, 'ISSUED_VERIFIED')
})

test('逾期後把 checker 的 terminal 類型傳給通知；截止前的假漏發不得當真', t => {
  const f = fixture(t)
  f.index.reviews.push({ start_sequence: 1, end_sequence: 4,
    review_ref: { path: 'data/strategy-evaluation/research-mainline-review-0001-0004-2026-09-26.json', sha256: hash } })
  f.index.entries.push({ episode: 'ep60', cohort_kind: 'WEEKLY', sequence: 5,
    selection_date: '2026-10-02', issuance_ref: null,
    settlement_ref: { path: 'ep60/research-mainline-shadow-settlement.json', sha256: hash } })
  f.write()
  const args = { podcastDir: f.root, now: new Date('2026-10-03T00:05:00Z') }
  const missed = inspectResearchMainlinePreflight({ ...args, verify: () => ({ target_terminal_status: 'MISSED_ISSUANCE' }) })
  const voided = inspectResearchMainlinePreflight({ ...args, verify: () => ({ target_terminal_status: 'VOID_CALENDAR' }) })
  assert.equal(missed.status, 'TERMINAL_VERIFIED')
  assert.equal(missed.settlement_status, 'MISSED_ISSUANCE')
  assert.equal(voided.settlement_status, 'VOID_CALENDAR')
  assert.equal(inspectResearchMainlinePreflight({ podcastDir: f.root,
    now: new Date('2026-10-02T09:00:00Z'), verify: () => { throw Error('deadline not passed') } }).status,
  'INPUT_BLOCKED')
})

test('writer 判週五休市需本人裁決時，期限前後都不誤報可發行或可記 MISSED', t => {
  const f = fixture(t)
  f.index.reviews.push({ start_sequence: 1, end_sequence: 4,
    review_ref: { path: 'data/strategy-evaluation/research-mainline-review-0001-0004-2026-09-26.json', sha256: hash } })
  f.write()
  const inspectCalendar = () => ({ status: 'CALENDAR_RULING_REQUIRED', model_calls: 0,
    blockers: [{ code: 'CALENDAR_RULING_REQUIRED', message: '2026-10-09(Fri) TWSE 休市；必須 BLOCK 交裁決' }] })
  for (const now of ['2026-10-02T08:30:00Z', '2026-10-03T00:05:00Z']) {
    const result = inspectPreflight({ podcastDir: f.root, now: new Date(now), verify: () => ({}), inspectCalendar })
    assert.equal(result.status, 'CALENDAR_RULING_REQUIRED')
    assert.equal(result.episode, 'ep60')
    assert.match(result.error, /2026-10-09/u)
    assert.match(result.next_action, /本人裁決/u)
    assert.doesNotMatch(result.next_action, /登記 MISSED_ISSUANCE/u)
  }
})

test('writer 缺官方日曆時預檢點名來源缺件，不誤報可發行', t => {
  const f = fixture(t)
  f.index.reviews.push({ start_sequence: 1, end_sequence: 4,
    review_ref: { path: 'data/strategy-evaluation/research-mainline-review-0001-0004-2026-09-26.json', sha256: hash } })
  f.write()
  const result = inspectPreflight({ podcastDir: f.root, now: new Date('2026-10-02T08:30:00Z'), verify: () => ({}),
    inspectCalendar: () => ({ blockers: [{ code: 'CALENDAR_EVIDENCE_REQUIRED', message: '缺 TWSE holidaySchedule 原始 bytes' }] }) })
  assert.equal(result.status, 'CALENDAR_EVIDENCE_REQUIRED')
  assert.match(result.next_action, /Code 補齊/u)
})

test('休市裁決通知指向本人，不會叫研究主線或 Code 去補造發行', () => {
  const event = classifyLaneResult('mainline', { episode: 'ep60', status: 'CALENDAR_RULING_REQUIRED',
    error: '2026-10-09(Fri) TWSE 休市', next_action: '本人裁決 VOID_CALENDAR 或新 policy' })
  assert.equal(event.owner, '本人（日曆裁決）')
  assert.match(renderNotification(event).body, /本人裁決/u)
})

test('三種無發行終局與圖卡驗收分開通知，VOID 不誤稱普通完成', () => {
  for (const terminal of ['MISSED_ISSUANCE', 'VOID_CALENDAR', 'VOID_SOURCE']) {
    const roles = ['friday_carousel', 'weekly_taiwan_watch', 'weekly_event_review']
    const event = classifyLaneResult('cards', { episode: 'ep60', air_date: '2026-10-02', status: 'CARDS_VERIFIED',
      process_settlement: terminal, expected_roles: roles,
      sets: roles.map(role => ({ role, status: 'PRESENT_UNVERIFIED', images: 4, required_images: 4 })) })
    assert.match(event.status, /CARDS_VERIFIED_MAINLINE_/u)
    assert.match(event.missing.join(' '), /Q1 空格/u)
    assert.match(renderNotification(event).title, /研究漏發|研究未發行/u)
  }
})
