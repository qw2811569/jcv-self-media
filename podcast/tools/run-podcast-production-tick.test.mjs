import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { productionTick, inspectPriorCardDebts } from './run-podcast-production-tick.mjs'
import { reconcileResearchMainlineDeadline } from './lib/research-mainline-deadline.mjs'
import { classifyLaneResult, notifyLaneResult } from './lib/production-notify.mjs'
const inboxReady = async () => ({ status: 'INBOX_IDLE', blocks_consumers: false })

test('週五截止後才機械登記漏發，並在同一輪重新驗 canonical', async () => {
  const calls = []
  let recorded = false
  const inspect = () => recorded
    ? { status: 'TERMINAL_VERIFIED', episode: 'ep60', settlement_status: 'MISSED_ISSUANCE' }
    : { status: 'MISSED_RECORDING_REQUIRED', episode: 'ep60' }
  const record = args => {
    calls.push(args)
    if (args.write) recorded = true
    return { settlement_ref: { path: 'ep60/research-mainline-shadow-settlement.json', sha256: 'a'.repeat(64) } }
  }
  const result = await reconcileResearchMainlineDeadline({ podcastDir: '/isolated',
    now: new Date('2026-10-03T00:10:00+08:00'), inspect, record })
  assert.equal(result.status, 'TERMINAL_VERIFIED')
  assert.equal(result.auto_recorded, true)
  assert.deepEqual(calls.map(call => call.write), [false, true])
  assert.ok(calls.every(call => call.reason.includes('並非事前 CASH')))
  assert.equal((await reconcileResearchMainlineDeadline({ podcastDir: '/isolated', inspect, record })).auto_recorded, undefined)
  assert.equal(calls.length, 2, '已登記不得再寫')
})

test('日曆／回顧／規則未核對完成時不自動登記漏發', async () => {
  const statuses = ['ISSUANCE_REQUIRED', 'FOUR_WEEK_REVIEW_REQUIRED', 'CALENDAR_RULING_REQUIRED', 'CALENDAR_EVIDENCE_REQUIRED']
  for (const status of statuses) {
    const result = await reconcileResearchMainlineDeadline({ podcastDir: '/isolated',
      inspect: () => ({ status, episode: 'ep60' }), record: () => assert.fail('不可動 canonical') })
    assert.equal(result.status, status)
  }
  const failure = await reconcileResearchMainlineDeadline({ podcastDir: '/isolated',
    inspect: () => ({ status: 'MISSED_RECORDING_REQUIRED', episode: 'ep60' }),
    record: () => { throw Error('calendar missing') } })
  assert.equal(failure.status, 'INPUT_BLOCKED')
  assert.match(failure.error, /calendar missing/u)
})

test('兩個凌晨排程搶同一 append-once 鎖時，輸家等正式結果而不誤報失敗', async () => {
  let checks = 0, pauses = 0
  const result = await reconcileResearchMainlineDeadline({ podcastDir: '/isolated',
    inspect: () => ++checks >= 4
      ? { status: 'TERMINAL_VERIFIED', episode: 'ep60', settlement_status: 'MISSED_ISSUANCE' }
      : { status: 'MISSED_RECORDING_REQUIRED', episode: 'ep60' },
    record: args => { if (args.write) { const error = Error('process lock held'); error.code = 'EEXIST'; throw error } },
    pause: async () => { pauses++ } })
  assert.equal(result.status, 'TERMINAL_VERIFIED')
  assert.equal(pauses, 3)
  const issuance = await reconcileResearchMainlineDeadline({ podcastDir: '/isolated',
    inspect: () => ++checks >= 6
      ? { status: 'ISSUED_VERIFIED', episode: 'ep60' }
      : { status: 'MISSED_RECORDING_REQUIRED', episode: 'ep60' },
    record: args => { if (args.write) { const error = Error('writer won'); error.code = 'EEXIST'; throw error } },
    pause: async () => {} })
  assert.equal(issuance.status, 'ISSUED_VERIFIED')
  let exhausted = 0
  const locked = await reconcileResearchMainlineDeadline({ podcastDir: '/isolated',
    inspect: () => ({ status: 'MISSED_RECORDING_REQUIRED', episode: 'ep60' }),
    record: args => { if (args.write) { const error = Error('lock held'); error.code = 'EEXIST'; throw error } },
    pause: async () => { exhausted++ } })
  assert.equal(locked.status, 'INPUT_BLOCKED')
  assert.equal(exhausted, 20, '鎖一直未放時只能有界等待，不可無限卡住排程')
  let wrongTerminalChecks = 0
  const wrongTerminal = await reconcileResearchMainlineDeadline({ podcastDir: '/isolated',
    inspect: () => ++wrongTerminalChecks === 1
      ? { status: 'MISSED_RECORDING_REQUIRED', episode: 'ep60' }
      : { status: 'TERMINAL_VERIFIED', episode: 'ep60', settlement_status: 'VOID_CALENDAR' },
    record: args => { if (args.write) { const error = Error('lock held'); error.code = 'EEXIST'; throw error } },
    pause: async () => {} })
  assert.equal(wrongTerminal.status, 'INPUT_BLOCKED', '競爭者 VOID 不能冒認為本輪 MISSED 寫入成功')
})

test('rollover 後仍逐集讀取舊卡欠件；不阻擋新集也不啟動模型', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'card-debt-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.writeFileSync(path.join(root, 'episode-registry.json'), JSON.stringify({
    active_episode: 'ep59', episodes: { ep55: {}, ep56: {}, ep57: {}, ep58: {}, ep59: {} },
  }))
  const seen = []
  const debts = await inspectPriorCardDebts({ podcastDir: root, cards: async args => {
    assert.equal(args.check, true)
    seen.push(args.episodeArg)
    const wed = args.episodeArg === 'ep55' || args.episodeArg === 'ep57'
    const roles = wed ? ['weekly_scorecard', 'sector_board'] : ['friday_carousel', 'weekly_taiwan_watch', 'weekly_event_review']
    const airDates = { ep55: '2026-09-16', ep56: '2026-09-18', ep57: '2026-09-23', ep58: '2026-09-25' }
    return { episode: args.episodeArg, air_date: airDates[args.episodeArg], status: args.episodeArg === 'ep58' ? 'INCOMPLETE' : 'ALREADY_VERIFIED',
      expected_roles: roles,
      sets: args.episodeArg === 'ep58' ? [{ role: 'friday_carousel', label: '下週族群表態',
        status: 'MISSING', images: 0, required_images: 4 }]
        : roles.map(role => ({ role, status: 'PRESENT_UNVERIFIED', images: wed ? 1 : 4, required_images: wed ? 1 : 4 })) }
  } })
  assert.deepEqual(seen, ['ep55', 'ep56', 'ep57', 'ep58'], '歷史欠卡也必須具名回報，不悄悄縮成 EP58+')
  assert.deepEqual(debts.map(row => row.episode), ['ep58'])
  const notice = classifyLaneResult('cards', debts[0])
  assert.equal(notice.kind, 'blocked')
  assert.match(notice.missing.join(' '), /下週族群表態 0\/4 張/u)
  const falselyDone = await inspectPriorCardDebts({ podcastDir: root, cards: async args => ({
    episode: args.episodeArg, status: 'ALREADY_VERIFIED',
    expected_roles: ['friday_carousel', 'weekly_taiwan_watch', 'weekly_event_review'],
    sets: [{ role: 'weekly_taiwan_watch', status: 'PRESENT_UNVERIFIED', images: 4, required_images: 4 },
      { role: 'weekly_event_review', status: 'PRESENT_UNVERIFIED', images: 4, required_images: 4 }],
  }) })
  assert.deepEqual(falselyDone.map(row => row.episode), ['ep55', 'ep56', 'ep57', 'ep58'])
  assert.match(classifyLaneResult('cards', falselyDone.at(-1)).missing.join(' '), /下週族群表態 未列入圖卡交付清單/u)
  fs.mkdirSync(path.join(root, 'tools'))
  fs.copyFileSync(path.join(import.meta.dirname, 'episode-types.json'), path.join(root, 'tools/episode-types.json'))
  fs.writeFileSync(path.join(root, 'episode-registry.json'), JSON.stringify({ schema_version: 1, active_episode: 'ep59', episodes: {
    ep58: { episode: 58, air_date: '2026-09-25', weekday: 'fri', slot_type: 'fri', status: 'published', previous_published_episode: 'ep56', exception: null },
    ep59: { episode: 59, air_date: '2026-09-30', weekday: 'wed', slot_type: 'wed', status: 'in_production', previous_published_episode: 'ep58', exception: null },
  } }))
  const actual = await inspectPriorCardDebts({ podcastDir: root })
  assert.equal(actual[0].status, 'REPAIR_REQUIRED', actual[0].error)
})

test('定時 tick 遇到假完成但下週族群表態 0/4，實際通知必報缺件', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'card-tick-notice-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const sent = []
  const result = await productionTick({ inbox: inboxReady,
    cards: async () => ({ episode: 'ep60', air_date: '2026-10-02', slot_type: 'fri', status: 'CARDS_VERIFIED',
      expected_roles: ['friday_carousel', 'weekly_taiwan_watch', 'weekly_event_review'],
      sets: [
        { role: 'friday_carousel', label: '下週族群表態', status: 'PRESENT_UNVERIFIED', images: 0, required_images: 4, missing: [] },
        { role: 'weekly_taiwan_watch', status: 'PRESENT_UNVERIFIED', images: 4, required_images: 4, missing: [] },
        { role: 'weekly_event_review', status: 'PRESENT_UNVERIFIED', images: 4, required_images: 4, missing: [] },
      ] }),
    delivery: async () => ({ status: 'NOT_DUE' }),
    onResult: (lane, value) => notifyLaneResult({ podcastDir: root, lane, result: value,
      transport: async message => { sent.push(message); return { outcome: 'sent', channel: 'test' } } }),
  })
  assert.equal(result.cards.status, 'CARDS_VERIFIED', 'worker 的假完成回執未被測試偷換')
  assert.equal(sent.length, 1)
  assert.match(sent[0].body, /下週族群表態 0\/4 張/u)
  const state = JSON.parse(fs.readFileSync(path.join(root, 'data/production-notify/state.json'), 'utf8'))
  assert.equal(state['cards:ep60'].status, 'SETS_INCOMPLETE')
  assert.equal(state['cards:ep60'].kind, 'blocked')
  assert.equal(state['cards:ep60'].outcome, 'sent')
})

test('long card job cannot block ready script delivery', async () => {
  let finishCards, calls = 0
  const cards = () => new Promise(resolve => { finishCards = resolve })
  const result = await productionTick({ inbox: inboxReady, cards, delivery: async () => {
    calls++
    if (calls === 1) return { status: 'WRITING_REQUIRED' }
    finishCards({ status: 'CARDS_VERIFIED' }); return { status: 'DELIVERED' }
  }, pause: async () => {} })
  assert.equal(calls, 2); assert.equal(result.delivery.status, 'DELIVERED')
})
test('互審執行逾時只重試 delivery，圖卡還在跑也不等下一個十分鐘 tick', async () => {
  let finishCards, calls = 0
  const cards = () => new Promise(resolve => { finishCards = resolve })
  const result = await productionTick({ inbox: inboxReady, cards, delivery: async () => {
    calls++
    if (calls === 1) return { status: 'REVIEW_RETRY_REQUIRED' }
    finishCards({ status: 'CARDS_VERIFIED' }); return { status: 'DELIVERED' }
  }, pause: async () => {} })
  assert.equal(calls, 2)
  assert.equal(result.delivery.status, 'DELIVERED')
})
test('card exception does not cancel the delivery lane', async () => {
  const result = await productionTick({ inbox: inboxReady, cards: async () => { throw Error('renderer failed') }, delivery: async () => ({ status: 'DELIVERED' }) })
  assert.equal(result.cards.status, 'WORKER_ERROR'); assert.equal(result.delivery.status, 'DELIVERED')
  const drift = await productionTick({ inbox: inboxReady,
    cards: async () => { throw Error('CARD_ROLE_CONTRACT_DRIFT：fri 預期 friday_carousel') },
    delivery: async () => ({ status: 'DELIVERED' }) })
  const notice = classifyLaneResult('cards', drift.cards)
  assert.equal(notice.kind, 'blocked')
  assert.match(notice.missing.join(' '), /CARD_ROLE_CONTRACT_DRIFT.*friday_carousel/u)
  assert.match(notice.next, /latest\.json 可能仍是上輪成功回執/u)
})
test('研究主線紅燈先回報，但不阻擋獨立稿件與圖卡 lane', async () => {
  const order = []
  const result = await productionTick({ inbox: async () => ({ status: 'INBOX_IDLE', blocks_consumers: false }),
    mainline: async () => { order.push('mainline'); return { status: 'FOUR_WEEK_REVIEW_REQUIRED' } },
    cards: async () => { order.push('cards'); return { status: 'CARDS_VERIFIED' } },
    delivery: async () => { order.push('delivery'); return { status: 'DELIVERED' } } })
  assert.equal(order[0], 'mainline')
  assert.equal(result.mainline.status, 'FOUR_WEEK_REVIEW_REQUIRED')
  assert.equal(result.cards.status, 'CARDS_VERIFIED')
  assert.equal(result.delivery.status, 'DELIVERED')
})
test('completed delivery is not polled again while cards render', async () => {
  let calls = 0
  await productionTick({ inbox: inboxReady, cards: async () => ({ status: 'REVIEW_REQUIRED' }), delivery: async () => { calls++; return { status: 'DELIVERED' } }, pause: () => assert.fail('no waiting') })
  assert.equal(calls, 1)
})

test('inbox 採用必須先於兩條下游；不完整交易同時阻擋稿件與圖卡', async () => {
  const order = []
  await productionTick({ inbox: async () => { order.push('inbox'); return { status: 'ACCEPTED', blocks_consumers: false } },
    cards: async () => { order.push('cards'); return { status: 'CARDS_VERIFIED' } },
    delivery: async () => { order.push('delivery'); return { status: 'DELIVERED' } },
  })
  assert.equal(order[0], 'inbox')
  const result = await productionTick({ inbox: async () => ({ status: 'INBOX_TRANSACTION_BLOCKED', blocks_consumers: true }),
    cards: () => assert.fail('不能讀半份研究'), delivery: () => assert.fail('不能採半份稿'),
  })
  assert.equal(result.cards.status, 'INBOX_TRANSACTION_BLOCKED')
  assert.equal(result.delivery.status, 'INBOX_TRANSACTION_BLOCKED')
})

test('inbox 拋錯不讓下游誤認為沒有新稿', async () => {
  const result = await productionTick({ inbox: () => { throw Error('disk full') },
    cards: () => assert.fail('fail closed'), delivery: () => assert.fail('fail closed'),
  })
  assert.equal(result.inbox.status, 'WORKER_ERROR')
  assert.equal(result.delivery.status, 'INBOX_TRANSACTION_BLOCKED')
})

test('圖卡製作中到達的第二包，先收件再重查交稿狀態', async () => {
  const order = []; let finish, deliveries = 0
  await productionTick({ inbox: async () => { order.push('inbox'); return { status: 'INBOX_IDLE', blocks_consumers: false } },
    cards: () => new Promise(resolve => { finish = resolve }), pause: async () => {},
    delivery: async () => {
      order.push('delivery'); deliveries++
      if (deliveries === 1) return { status: 'WRITING_REQUIRED' }
      finish({ status: 'CARDS_VERIFIED' }); return { status: 'DELIVERED' }
    },
  })
  assert.deepEqual(order, ['inbox', 'delivery', 'inbox', 'delivery'])
})
