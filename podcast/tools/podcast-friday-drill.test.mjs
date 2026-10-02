// 2026-09-23 減時後續：修訂差異重審、狀態通知、隔離週五端到端演練。
// 替身邊界（明說，不冒稱 live）：模型（Claude／Codex）、Notion client、通知 transport、
// cowork handoff inspector、錄前 gate 執行都是測試替身；真的在跑的是 productionTick、
// runDeliveryJob 全流程、diff/快照/封存邏輯、通知去重，以及最後以負例實跑的 check-recording-ready
// 與 check-friday-events（證明假 gate 沒有繞過真 checker）。不代表自然排程或真內容品質。
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { productionTick } from './run-podcast-production-tick.mjs'
import { runDeliveryJob, inspectDeliveryEvidence } from './run-podcast-delivery-job.mjs'
import { notifyLaneResult, sendFlowTest, macosTransport, classifyLaneResult, renderNotification, tickExitCode, notifyReported, runAndNotify } from './lib/production-notify.mjs'
import { checkRecordingReady } from './check-recording-ready.mjs'
import { checkFridayEvents } from './check-friday-events.mjs'
import { drillFixture, SCRIPT_V1 } from './delivery-drill-fixture.mjs'
import { main as notifyResearchMainlineStartup } from './notify-research-mainline-startup.mjs'

const inboxIdle = async () => ({ status: 'INBOX_IDLE', blocks_consumers: false })

test('研究主線前置通知點名決策者，未驗發行不冒充圖卡已好', () => {
  const due = classifyLaneResult('mainline', { episode: 'ep60', status: 'ISSUANCE_REQUIRED',
    next_action: '截止前完成正式 STOCK／CASH' })
  assert.equal(due.owner, '研究主線（Codex＋Claude）')
  assert.match(renderNotification(due).title, /EP60 研究主線卡關/u)
  assert.match(renderNotification(due).body, /正式 STOCK／CASH/u)
  assert.equal(classifyLaneResult('mainline', { status: 'ISSUED_VERIFIED' }), null)
  const startup = classifyLaneResult('mainline', { episode: 'ep60', status: 'WRITER_STARTUP_FAILED',
    error: 'writer import graph failed' })
  assert.equal(startup.owner, 'Code（研究主線程式啟動）')
  assert.match(renderNotification(startup).body, /writer import graph failed/u)
  assert.notEqual(startup.status, due.status, 'writer 啟動失敗不能與正常待發行共用去重狀態')
  const missed = classifyLaneResult('mainline', { episode: 'ep58', status: 'TERMINAL_VERIFIED',
    settlement_status: 'MISSED_ISSUANCE' })
  assert.equal(missed.kind, 'missed')
  assert.match(renderNotification(missed).title, /研究主線漏發/u)
  assert.match(renderNotification(missed).body, /不是主動留現金/u)
  const completeSets = [
    { role: 'friday_carousel', status: 'PRESENT_UNVERIFIED', images: 4, required_images: 4 },
    { role: 'weekly_taiwan_watch', status: 'PRESENT_UNVERIFIED', images: 4, required_images: 4 },
    { role: 'weekly_event_review', status: 'PRESENT_UNVERIFIED', images: 4, required_images: 4 },
  ]
  const cards = classifyLaneResult('cards', { episode: 'ep58', air_date: '2026-09-25', status: 'ALREADY_VERIFIED',
    expected_roles: completeSets.map(set => set.role), sets: completeSets, process_settlement: 'MISSED_ISSUANCE' })
  assert.equal(cards.kind, 'missed')
  assert.match(renderNotification(cards).title, /圖卡已驗收／研究漏發/u)
  assert.match(renderNotification(cards).body, /Q1 空格不是主動 CASH/u)
  assert.doesNotMatch(renderNotification(cards).body, /圖卡雙審與 gate 通過；看/u)
  assert.equal(tickExitCode({ mainline: { episode: 'ep58', status: 'TERMINAL_VERIFIED',
    settlement_status: 'MISSED_ISSUANCE' } }, { mainline: false }), 3)
  const voided = classifyLaneResult('mainline', { episode: 'ep60', status: 'TERMINAL_VERIFIED',
    settlement_status: 'VOID_CALENDAR' })
  assert.equal(voided.kind, 'blocked')
  assert.doesNotMatch(renderNotification(voided).body, /漏發已登記/u)
  const unrecorded = classifyLaneResult('mainline', { episode: 'ep60', status: 'MISSED_RECORDING_REQUIRED',
    next_action: '逾期後如實登記 MISSED_ISSUANCE' })
  assert.equal(unrecorded.kind, 'blocked')
  assert.match(renderNotification(unrecorded).body, /逾期漏發尚未登記/u)
})

test('研究 writer 啟動失敗與待發行通知各自去重，不在每個 tick 互相重送', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mainline-startup-notify-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.writeFileSync(path.join(root, 'episode-registry.json'), JSON.stringify({ active_episode: 'ep60', episodes: {
    ep60: { slot_type: 'fri', air_date: '2026-10-02' },
  } }))
  const tx = fakeTransport()
  const preflight = { episode: 'ep60', status: 'ISSUANCE_REQUIRED' }
  const now = new Date('2026-10-02T08:31:00Z')
  const send = async () => [
    await notifyResearchMainlineStartup({ podcastDir: root, now, transport: tx.transport }),
    await notifyLaneResult({ podcastDir: root, lane: 'mainline', result: preflight, transport: tx.transport }),
  ]
  assert.deepEqual((await send()).map(x => x.action), ['notified', 'notified'])
  assert.deepEqual((await send()).map(x => x.action), ['deduped', 'deduped'])
  assert.equal(tx.sent.length, 2)
})
function fakeTransport() {
  const sent = [], hooks = []
  let failNext = 0
  const transport = async message => {
    sent.push(message)
    for (const hook of hooks) hook(message)
    if (failNext > 0) { failNext--; return { outcome: 'failed', channel: 'fake', error: 'fake transport down' } }
    return { outcome: 'sent', channel: 'fake' }
  }
  return { transport, sent, onMessage: fn => hooks.push(fn), failNext: n => { failNext = n } }
}

test('週五隔離演練：上游卡關→退件→作者修訂→diff 審查→當版雙簽→採用→錄前 gate→Notion 暫故障→零模型續接→通知', async t => {
  const f = drillFixture(t)
  const tx = fakeTransport()
  f.write(`${f.ep}/event-review-verdicts.json`, { drill: true })
  f.write(`${f.ep}/event-forward-register.json`, { drill: true })
  let cards = async () => ({ episode: f.ep, status: 'WAITING_RESEARCH' })
  const tick = () => productionTick({ inbox: inboxIdle, cards: () => cards(), delivery: () => runDeliveryJob(f.options), pause: () => new Promise(resolve => setTimeout(resolve, 5)),
    onResult: (lane, result) => notifyLaneResult({ podcastDir: f.root, lane, result, now: f.options.now, transport: tx.transport }) })

  // T1 上游 INPUT_BLOCKED：delivery 不叫模型，但要有具體通知（缺件／負責人／下一步），稿與卡分開。
  f.setHandoff({ state: 'INPUT_BLOCKED', errors: ['writing brief 缺 ep56/event-forward-register.json 綁定'], next_action: '回報來源驗證錯誤；保留原料，交程式修復' })
  let polls = 0
  cards = () => new Promise(resolve => { const id = setInterval(() => { if (++polls > 2) { clearInterval(id); resolve({ episode: f.ep, status: 'WAITING_RESEARCH' }) } }, 5) })
  const t1 = await tick()
  assert.equal(t1.delivery.status, 'INPUT_BLOCKED')
  assert.equal(f.activity.models.length, 0)
  const blocked = tx.sent.filter(m => m.title.includes('稿件'))
  assert.equal(blocked.length, 1, '同狀態重複輪詢只通知一次')
  assert.match(blocked[0].body, /INPUT_BLOCKED｜負責：Code（來源綁定）｜下一步：回報來源驗證錯誤[^｜]*｜缺：writing brief 缺 ep56\/event-forward-register\.json 綁定/u)
  assert.equal(tx.sent.filter(m => m.title.includes('圖卡')).length, 1)
  cards = async () => ({ episode: f.ep, status: 'WAITING_RESEARCH' })

  // T2 主筆交稿；Codex 以事實錯誤退件（全稿審查，因為沒有前一輪基準）。
  f.setHandoff({ state: 'SELF_REVIEWED_DRAFT' })
  f.activity.codex = 'REJECT'; f.activity.issues = ['第3行「外資賣超 1,234 億」與研究包 1,243 億不符']
  const t2 = await tick()
  assert.equal(t2.delivery.status, 'WRITING_REVIEW_REQUIRED')
  assert.deepEqual(f.activity.models, ['claude-review-1', 'codex-review-1'])
  assert.equal(f.state().rounds[0].scope.mode, 'full')
  assert.match(tx.sent.at(-1).body, /負責：本機 Claude Code｜下一步：[^｜]+｜缺：第3行「外資賣超 1,234 億」與研究包 1,243 億不符/u)
  // 週五：事件檔由程式判定適用，Codex brief 點名兩個 canonical 事件檔。
  assert.equal(t2.delivery.event_files.applicable, true)
  assert.match(f.activity.briefs['codex-1.md'], /ep56\/event-review-verdicts\.json、ep56\/event-forward-register\.json/u)
  // 首輪快照與完整原文封存。
  const r1 = f.state().rounds[0]
  assert.equal(f.read(`${r1.dir}/snapshot/broadcast-script.md`), SCRIPT_V1)
  assert.deepEqual(Object.keys(r1.archived_reviews).map(p => path.basename(p)).sort(), ['claude-review-1.md', 'codex-review-1.json'])

  // T3 同版再 tick：不付費、通知去重。
  const sentBefore = tx.sent.length
  await tick()
  assert.equal(f.activity.models.length, 2)
  assert.equal(tx.sent.length, sentBefore)

  // T4 作者只改一個數字並重簽自審；diff 審查、兩方依當版 subject 簽，Notion 暫故障。
  f.write(`${f.ep}/cowork/staged/broadcast-script.md`, SCRIPT_V1.replace('1,234', '1,243'))
  f.write(`${f.ep}/cowork/review.md`, 'self-review v2（修訂後重簽）')
  f.activity.codex = 'ACCEPT'; f.activity.failNotion = true
  let cardsDoneAt = null, deliveryNotifiedAt = null, release
  const completeCardSets = ['friday_carousel', 'weekly_taiwan_watch', 'weekly_event_review']
    .map(role => ({ role, status: 'PRESENT_UNVERIFIED', images: 4, required_images: 4 }))
  const expectedCardRoles = completeCardSets.map(set => set.role)
  cards = () => new Promise(resolve => { release = resolve })
  tx.onMessage(message => {
    if (message.title.includes('稿件') && deliveryNotifiedAt === null && release) { deliveryNotifiedAt = Date.now(); setTimeout(() => { cardsDoneAt = Date.now(); release({ episode: f.ep, air_date: '2026-09-18', status: 'CARDS_VERIFIED', expected_roles: expectedCardRoles, sets: completeCardSets }) }, 20) }
  })
  const t4 = await tick()
  assert.ok(deliveryNotifiedAt !== null && cardsDoneAt !== null && deliveryNotifiedAt < cardsDoneAt, '稿件通知不等圖卡')
  assert.equal(t4.delivery.status, 'DELIVERY_REPAIR_REQUIRED')
  assert.match(t4.delivery.error, /NOTION_MCP_TIMEOUT/u)
  assert.deepEqual(f.activity.models.slice(2), ['claude-review-2', 'codex-review-2', 'claude-final-2'], '仍是既有三步，不追加第四個模型')
  assert.equal(f.activity.gates, 1, '錄前 gate（替身）有跑')
  const scope = t4.delivery.accepted.review_scope
  assert.equal(scope.mode, 'diff'); assert.equal(scope.baseline_round, 1)
  assert.deepEqual(scope.facts.sort(), ['1,234', '1,243'])
  const diff = f.read(scope.diff)
  assert.match(diff, /- 外資本週賣超 1,234 億元/u); assert.match(diff, /\+ 外資本週賣超 1,243 億元/u)
  assert.match(diff, / 大家好，市場觀察。/u, '改動附上下文')
  assert.match(diff, /第3行「外資賣超 1,234 億」與研究包 1,243 億不符/u, '前輪 issue 原文')
  for (const brief of ['claude-2.md', 'codex-2.md', 'confirm-2.md']) assert.match(f.activity.briefs[brief], /修訂差異重審.*改動短不等於安全/u, brief)
  assert.match(f.activity.briefs['codex-2.md'], /changed_facts_verified/u)
  assert.equal(f.activity.remoteWrites, 0)
  assert.equal(tx.sent.filter(m => /稿件卡關/u.test(m.title) && /DELIVERY_REPAIR_REQUIRED/u.test(m.body)).length, 1)

  // T5 Notion 恢復，transport 失敗：零模型續接到 DELIVERED；通知失敗不吃掉稿件成功。
  f.activity.failNotion = false
  cards = async () => ({ episode: f.ep, air_date: '2026-09-18', status: 'ALREADY_VERIFIED', expected_roles: expectedCardRoles, sets: completeCardSets })
  tx.failNext(1)
  const t5 = await tick()
  assert.equal(t5.delivery.status, 'DELIVERED')
  assert.equal(f.activity.models.length, 5)
  const writes = f.activity.remoteWrites
  const log = () => f.read('data/production-notify/log.jsonl').trim().split('\n').map(JSON.parse)
  const failed = log().at(-1)
  assert.equal(failed.outcome, 'failed'); assert.equal(failed.status, 'DELIVERED'); assert.equal(failed.semantics, 'transport_accepted_not_read')
  assert.match(failed.body, /https:\/\/www\.notion\.so\/drill-page/u)
  assert.equal(log().filter(r => r.lane === 'cards' && r.status === 'CARDS_VERIFIED').length, 1, 'ALREADY_VERIFIED 與 CARDS_VERIFIED 同一狀態，不重發')

  // T6 下一個 tick 重送通知：不叫模型、不再寫 Notion。T7 已送達後去重。
  await tick()
  assert.equal(f.activity.models.length, 5); assert.equal(f.activity.remoteWrites, writes)
  assert.equal(log().at(-1).outcome, 'sent'); assert.equal(log().at(-1).status, 'DELIVERED')
  const n = tx.sent.length
  await tick()
  assert.equal(tx.sent.length, n)

  // 當版雙簽證據成立；假 gate 沒有繞過真 checker：真的 recording-ready／friday-events 對這個最小 fixture 必須 BLOCKED。
  assert.equal(inspectDeliveryEvidence(f.root, f.ep).ok, true)
  const ready = checkRecordingReady({ episodeArg: f.ep, podcastDir: f.root })
  assert.notEqual(ready.status, 'READY'); assert.ok(ready.issues.length > 0)
  const events = checkFridayEvents({ episodeArg: f.ep, podcastDir: f.root })
  assert.equal(events.status, 'BLOCKED'); assert.ok(events.issues.length > 0)
  // 修訂差異依據被改動＝錄前證據失效。
  f.write(scope.diff, 'tampered')
  assert.equal(inspectDeliveryEvidence(f.root, f.ep).ok, false)
})

async function rejectedFirstRound(t, overrides = {}) {
  const f = drillFixture(t, overrides)
  f.activity.codex = 'REJECT'; f.activity.issues = ['數字與研究包不符']
  assert.equal((await runDeliveryJob(f.options)).status, 'WRITING_REVIEW_REQUIRED')
  f.activity.codex = 'ACCEPT'
  return f
}

test('快照或封存原文被改動：fail closed，不叫模型、不扣額度、不退回全稿', async t => {
  for (const target of ['snapshot', 'archived-review', 'record']) {
    const f = await rejectedFirstRound(t)
    const r1 = f.state().rounds[0]
    if (target === 'snapshot') f.write(`${r1.dir}/snapshot/broadcast-script.md`, 'rewritten baseline')
    if (target === 'archived-review') f.write(Object.keys(r1.archived_reviews)[0], 'rewritten review')
    if (target === 'record') { const s = f.state(); s.rounds[0].issues = ['被改寫的 issue']; f.write(`${f.job}/latest.json`, s) }
    f.write(`${f.ep}/cowork/staged/broadcast-script.md`, SCRIPT_V1.replace('1,234', '1,243'))
    const r = await runDeliveryJob(f.options)
    assert.match(r.error, /DELIVERY_REVIEW_BASELINE_TAMPERED/u, target)
    assert.equal(f.activity.models.length, 2, target)
    assert.equal(r.attempts, 1, target)
  }
})

test('原料／研究包或段落結構變更走全稿；只有稿件數字變更才走 diff', async t => {
  const cases = [
    ['research', f => f.write(`${f.ep}/cowork/staged/research-pack.md`, '研究包改版'), 'full', /研究包/u],
    ['heading', f => f.write(`${f.ep}/cowork/staged/broadcast-script.md`, SCRIPT_V1.replace('# 第二段', '# 新段落')), 'full', /結構/u],
    ['number', f => f.write(`${f.ep}/cowork/staged/broadcast-script.md`, SCRIPT_V1.replace('1,234', '1,243')), 'diff', /只有口播稿/u],
  ]
  for (const [name, change, mode, reason] of cases) {
    const f = await rejectedFirstRound(t)
    change(f)
    const r = await runDeliveryJob(f.options)
    assert.equal(r.status, 'DELIVERED', `${name} ${r.error}`)
    assert.equal(r.accepted.review_scope.mode, mode, name)
    assert.match(r.accepted.review_scope.reason, reason, name)
    assert.equal(f.activity.models.length, 5, `${name}：diff 與 full 都是完整三步，不自動 PASS`)
  }
})

test('小字串大事實：Codex 未逐一交代事實敏感字串就停在最終確認前；沒有數字的改動也不自動通過', async t => {
  const f = await rejectedFirstRound(t)
  f.write(`${f.ep}/cowork/staged/broadcast-script.md`, SCRIPT_V1.replace('1,234', '1,243'))
  f.activity.factsVerified = 'none'
  const r = await runDeliveryJob(f.options)
  assert.match(r.error, /DELIVERY_DIFF_FACTS_UNVERIFIED 1,234、1,243|DELIVERY_DIFF_FACTS_UNVERIFIED 1,243、1,234/u)
  assert.deepEqual(f.activity.models.slice(2), ['claude-review-2', 'codex-review-2'], '沒有進 Claude 最終確認')
  assert.equal(f.activity.remoteWrites, 0)

  // 同一行上沒改的數字也列入：整句被改就要重驗（「賣超」改「買超」時 1,234 必須再交代）。
  const h = await rejectedFirstRound(t)
  h.write(`${h.ep}/cowork/staged/broadcast-script.md`, SCRIPT_V1.replace('賣超', '買超'))
  await runDeliveryJob(h.options)
  assert.deepEqual(h.state().rounds[1].scope.facts, ['1,234'])
  // 「背景」改「轉折」：改動行沒有數字，程式不假裝抓得到；仍要兩方對當版 subject 實質簽名，Claude 退件就不採用。
  const g = await rejectedFirstRound(t)
  g.write(`${g.ep}/cowork/staged/broadcast-script.md`, SCRIPT_V1.replace('這是本週的背景。', '這是本週的轉折。'))
  g.activity.final = 'REJECT'; g.activity.issues = ['定性改變：研究包沒有支持「轉折」']
  const r2 = await runDeliveryJob(g.options)
  assert.equal(r2.accepted, undefined)
  assert.equal(r2.status, 'WRITING_REVIEW_REQUIRED')
  assert.deepEqual(g.state().rounds[1].scope.facts, [])
  assert.match(g.read(g.state().rounds[1].scope.diff), /仍須逐行判斷改動是否改變事實/u)
  assert.equal(fs.existsSync(path.join(g.root, g.ep, 'draft.md')), false)
})

test('diff 模式不重置額度：兩輪退件後第三個版本仍停在 REPAIR_REQUIRED', async t => {
  const f = await rejectedFirstRound(t)
  f.activity.codex = 'REJECT'
  f.write(`${f.ep}/cowork/staged/broadcast-script.md`, SCRIPT_V1.replace('1,234', '1,240'))
  await runDeliveryJob(f.options)
  assert.equal(f.state().rounds[1].scope.mode, 'diff')
  f.write(`${f.ep}/cowork/staged/broadcast-script.md`, SCRIPT_V1.replace('1,234', '1,243'))
  f.activity.codex = 'ACCEPT'
  assert.equal((await runDeliveryJob(f.options)).status, 'REPAIR_REQUIRED')
  assert.equal(f.activity.models.length, 4)
})

test('通知：狀態改變才送、同狀態去重、運輸恢復後仍可重送、停用不冒稱送達、transport 例外不外洩', async t => {
  const f = drillFixture(t)
  const tx = fakeTransport()
  const send = result => notifyLaneResult({ podcastDir: f.root, lane: 'delivery', result, transport: tx.transport })
  const blocked = { episode: 'ep56', author: '本機 Claude Code', status: 'WRITING_REVIEW_REQUIRED', review_issues: ['缺出處'] }
  assert.equal((await send(blocked)).action, 'notified')
  assert.equal((await send(blocked)).action, 'deduped')
  assert.equal((await send({ ...blocked, status: 'REVIEWING' })).action, 'ignored', '過渡狀態不通知')
  assert.equal((await send(blocked)).action, 'deduped', '過渡狀態不重置去重')
  assert.equal((await send({ ...blocked, review_issues: ['另一個缺件'] })).action, 'notified', '缺件內容變了就是新狀態')
  const calendar = { episode: 'ep60', status: 'SOURCE_UNAVAILABLE', error: 'TWSE HTTP 503' }
  assert.equal((await notifyLaneResult({ podcastDir: f.root, lane: 'calendar', result: calendar, transport: tx.transport })).action, 'notified')
  assert.equal((await notifyLaneResult({ podcastDir: f.root, lane: 'mainline', result: { episode: 'ep60', status: 'FOUR_WEEK_REVIEW_REQUIRED' }, transport: tx.transport })).action, 'notified')
  assert.equal((await notifyLaneResult({ podcastDir: f.root, lane: 'calendar', result: calendar, transport: tx.transport })).action, 'deduped',
    '日曆與研究預檢不能共用去重 key，否則每十分鐘互相洗掉狀態並重送')
  tx.failNext(99)
  const down = { episode: 'ep56', status: 'DELIVERY_REPAIR_REQUIRED', error: 'NOTION_MCP_TIMEOUT' }
  for (let i = 0; i < 5; i++) assert.equal((await send(down)).action, 'send_failed')
  tx.failNext(0)
  assert.equal((await send(down)).action, 'notified', '前五次失敗後運輸恢復仍須送達')
  const disabled = await notifyLaneResult({ podcastDir: f.root, lane: 'cards', result: { episode: 'ep56', status: 'CARDS_VERIFIED' },
    transport: macosTransport({ env: { PODCAST_DISABLE_DESKTOP_ALERT: '1' }, run: () => assert.fail('停用時不得執行 osascript') }) })
  assert.equal(disabled.outcome, 'disabled')
  const thrown = await notifyLaneResult({ podcastDir: f.root, lane: 'delivery', result: { episode: 'ep56', status: 'DELIVERED', notion: { page_url: 'https://www.notion.so/x' } }, transport: async () => { throw Error('boom') } })
  assert.equal(thrown.action, 'send_failed'); assert.match(thrown.body, /https:\/\/www\.notion\.so\/x/u)
  assert.equal(classifyLaneResult('delivery', { episode: 'ep56', status: 'DELIVERED' }).next.includes('缺 Notion 網址'), true)
  assert.deepEqual(classifyLaneResult('cards', { episode: 'ep56', status: 'INPUT_BLOCKED', steps: [{ label: 'research-input-check', code: 1 }] }).missing, ['research-input-check 未過'])
  const cardBinding = classifyLaneResult('cards', { episode: 'ep57', status: 'INPUT_BLOCKED', input_errors: ['SHA 漂移 role=course_transfer_update'],
    next_action: 'Code 核對 course_transfer_update', steps: [{ label: 'research-input-check', code: 1 }] })
  assert.equal(cardBinding.owner, 'Code（來源綁定）')
  assert.deepEqual(cardBinding.missing, ['SHA 漂移 role=course_transfer_update', 'research-input-check 未過'])
  assert.equal(cardBinding.next, 'Code 核對 course_transfer_update')
  const q1Missing = classifyLaneResult('cards', { episode: 'ep58', status: 'WAITING_CARD_INPUT',
    sets: [{ role: 'friday_carousel', label: '下週族群表態', images: 4, required_images: 4, status: 'MISSING' }],
    waiting_inputs: [{ role: 'friday_carousel', missing: ['ep58/research-mainline-shadow-issuance.json／settlement.json'] }],
    next_action: '舊通知誤指 release lane' })
  assert.equal(q1Missing.owner, '研究主線（Codex＋Claude）')
  assert.match(q1Missing.missing[0], /4\/4 張草稿（未驗收）/u)
  assert.match(q1Missing.next, /release 不會代寫/u)
  assert.doesNotMatch(q1Missing.next, /舊通知/u)
  const v3Q1Missing = classifyLaneResult('cards', { episode: 'ep60', status: 'WAITING_CARD_INPUT',
    waiting_inputs: [{ role: 'friday_carousel', missing: ['ep60/research-mainline-shadow-issuance.json／settlement.json'] }] })
  assert.match(v3Q1Missing.next, /週五休市不取消選股/u)
  assert.match(v3Q1Missing.next, /最後開市日收盤/u)
  const scannerMissing = classifyLaneResult('cards', { episode: 'ep58', status: 'WAITING_CARD_INPUT',
    waiting_inputs: [{ role: 'friday_carousel', missing: ['ep58/selection-finalization.json'] }] })
  assert.equal(scannerMissing.owner, 'Code（週五 release lane）')
  const manyErrors = renderNotification({ ...cardBinding, missing: Array.from({ length: 20 }, (_, n) => `SHA 漂移 role=source_${n} ${'a'.repeat(64)}`) })
  assert.ok(manyErrors.body.length > 900)
  assert.match(manyErrors.body.slice(0, 900), /下一步：Code 核對 course_transfer_update/u)
  assert.equal(classifyLaneResult('delivery', { episode: 'ep56', status: 'WRITING_REQUIRED', author: '本機 Claude Code' }).owner, '本機 Claude Code')
})

test('macOS transport 以 argv 傳文字（引號不會變成 AppleScript 原始碼）；流程測試最多一次', async t => {
  const f = drillFixture(t)
  const calls = []
  const transport = macosTransport({ env: {}, run: (file, args) => { calls.push([file, args]); return { status: 0 } } })
  const r = await transport({ title: 't"x', body: 'b" & do shell script "rm"' })
  assert.equal(r.outcome, 'sent')
  assert.equal(calls[0][0], '/usr/bin/osascript')
  assert.deepEqual(calls[0][1].slice(-2), ['t"x', 'b" & do shell script "rm"'])
  assert.ok(!calls[0][1].slice(0, -2).join(' ').includes('rm'))
  const first = await sendFlowTest({ podcastDir: f.root, transport })
  assert.equal(first.action, 'flow_test'); assert.match(first.title, /流程測試/u)
  assert.equal((await sendFlowTest({ podcastDir: f.root, transport })).action, 'already_sent')
  assert.equal(calls.length, 2)
})

// 2026-09-23 Codex 實跑反例收尾：通知 state 競態、崩潰無集號、停用後恢復。
const notifyState = f => JSON.parse(f.read('data/production-notify/state.json'))

test('通知競態①跨 lane：圖卡 transport 未完成時稿件先寫 state，圖卡後寫不得蓋掉稿件紀錄；稿件不等圖卡', async t => {
  const f = drillFixture(t)
  let releaseCards
  const cardsGate = new Promise(resolve => { releaseCards = resolve })
  const slow = async () => { await cardsGate; return { outcome: 'sent', channel: 'fake' } }
  const fast = async () => ({ outcome: 'sent', channel: 'fake' })
  const cards = notifyLaneResult({ podcastDir: f.root, lane: 'cards', result: { episode: 'ep58', status: 'CARDS_VERIFIED' }, transport: slow })
  const delivery = await notifyLaneResult({ podcastDir: f.root, lane: 'delivery', result: { episode: 'ep58', status: 'DELIVERED', notion: { page_url: 'https://www.notion.so/d' } }, transport: fast })
  assert.equal(delivery.action, 'notified', '圖卡 transport 還卡著，稿件通知已完成（跨 lane 不互等）')
  releaseCards()
  assert.equal((await cards).action, 'notified')
  assert.deepEqual(Object.keys(notifyState(f)).sort(), ['cards:ep58', 'delivery:ep58'])
  const again = await notifyLaneResult({ podcastDir: f.root, lane: 'delivery', result: { episode: 'ep58', status: 'DELIVERED', notion: { page_url: 'https://www.notion.so/d' } }, transport: () => assert.fail('已送過不得重送') })
  assert.equal(again.action, 'deduped')
})

test('通知競態②同 key 同時通知：transport 只呼叫一次，後到者去重', async t => {
  const f = drillFixture(t)
  let calls = 0, release
  const gate = new Promise(resolve => { release = resolve })
  const transport = async () => { calls++; await gate; return { outcome: 'sent', channel: 'fake' } }
  const result = { episode: 'ep58', status: 'DELIVERY_REPAIR_REQUIRED', error: 'NOTION_MCP_TIMEOUT' }
  const both = Promise.all([1, 2].map(() => notifyLaneResult({ podcastDir: f.root, lane: 'delivery', result, transport })))
  await new Promise(resolve => setTimeout(resolve, 5))
  release()
  const actions = (await both).map(r => r.action)
  assert.deepEqual(actions, ['notified', 'deduped'])
  assert.equal(calls, 1)
  assert.equal(f.read('data/production-notify/log.jsonl').trim().split('\n').length, 1)
})

test('崩潰沒有集號：用已驗 registry 集號回報；判不出集號就明寫未能判定；沒回報時出口碼交給 shell 通用警示', async t => {
  const f = drillFixture(t)
  const tx = fakeTransport()
  const results = {}
  const out = await productionTick({ inbox: inboxIdle, cards: async () => { throw Error('cards boom') }, delivery: async () => { throw Error('delivery boom') }, pause: () => new Promise(r => setTimeout(r, 1)),
    onResult: async (lane, result) => { results[lane] = await notifyLaneResult({ podcastDir: f.root, lane, result, transport: tx.transport, episodeHint: lane === 'delivery' ? 'ep56' : null }) } })
  assert.equal(out.delivery.status, 'WORKER_ERROR')
  assert.equal(results.delivery.action, 'notified'); assert.equal(results.delivery.key, 'delivery:ep56'); assert.match(results.delivery.title, /EP56 稿件卡關/u)
  assert.equal(results.cards.action, 'notified'); assert.equal(results.cards.key, 'cards:unresolved'); assert.equal(results.cards.episode_resolved, false)
  assert.match(results.cards.title, /集數未能判定/u); assert.match(results.cards.body, /cards boom/u)
  const reported = Object.fromEntries(Object.entries(results).map(([k, v]) => [k, notifyReported(v)]))
  assert.equal(tickExitCode(out, reported), 4)
  assert.equal(tickExitCode(out, { ...reported, cards: notifyReported({ action: 'ignored' }) }), 3, 'quiet ignore 不算已通知')
  assert.equal(tickExitCode(out, { ...reported, delivery: notifyReported({ action: 'send_failed' }) }), 3)
  assert.equal(tickExitCode(out, { ...reported, delivery: notifyReported({ action: 'deduped', outcome: 'failed' }) }), 3, '失敗達上限不算已通知')
  assert.equal(tickExitCode({ cards: { status: 'CARDS_VERIFIED', sets: [{ role: 'friday_carousel', status: 'PRESENT_UNVERIFIED' }] }, delivery: { status: 'NOT_DUE' } }, {}), 3)
  assert.equal(tickExitCode({ cards: { status: 'CARDS_VERIFIED', sets: [{ role: 'friday_carousel', status: 'PRESENT_UNVERIFIED' }] } }, { cards: false }), 3,
    '卡已完成但通知沒送達，shell 須收到非零出口碼')
  assert.equal(tickExitCode({ cards: { status: 'CARDS_VERIFIED', episode: 'ep58' } }, {}), 3, '缺 sets 的假完成通知已判卡關，出口碼不能仍成功')
})

test('人工 delivery 入口走同一個通知：成功與崩潰都回報，崩潰照樣 throw', async t => {
  const f = drillFixture(t)
  const tx = fakeTransport()
  const logs = []
  const ok = await runAndNotify({ podcastDir: f.root, lane: 'delivery', episodeHint: 'ep56', transport: tx.transport, log: n => logs.push(n),
    run: async () => ({ episode: 'ep56', status: 'DELIVERED', notion: { page_url: 'https://www.notion.so/m' } }) })
  assert.equal(ok.status, 'DELIVERED')
  await assert.rejects(runAndNotify({ podcastDir: f.root, lane: 'delivery', episodeHint: 'ep56', transport: tx.transport, log: n => logs.push(n),
    run: async () => { throw Error('manual boom') } }), /manual boom/u)
  assert.deepEqual(logs.map(n => [n.action, n.status]), [['notified', 'DELIVERED'], ['notified', 'WORKER_ERROR']])
  assert.match(tx.sent[1].body, /manual boom/u)
})

test('停用期間不反覆記錄；取消停用後同狀態正常送一次', async t => {
  const f = drillFixture(t)
  const result = { episode: 'ep56', status: 'CARDS_VERIFIED' }
  const off = macosTransport({ env: { PODCAST_DISABLE_DESKTOP_ALERT: '1' }, run: () => assert.fail('停用時不得執行 osascript') })
  assert.equal((await notifyLaneResult({ podcastDir: f.root, lane: 'cards', result, transport: off })).outcome, 'disabled')
  assert.equal((await notifyLaneResult({ podcastDir: f.root, lane: 'cards', result, transport: off })).action, 'deduped')
  const runs = []
  const on = macosTransport({ env: {}, run: (...a) => { runs.push(a); return { status: 0 } } })
  const resumed = await notifyLaneResult({ podcastDir: f.root, lane: 'cards', result, transport: on })
  assert.equal(resumed.action, 'notified'); assert.equal(resumed.outcome, 'sent'); assert.equal(runs.length, 1)
  assert.equal((await notifyLaneResult({ podcastDir: f.root, lane: 'cards', result, transport: on })).action, 'deduped')
  assert.equal(runs.length, 1)
})
