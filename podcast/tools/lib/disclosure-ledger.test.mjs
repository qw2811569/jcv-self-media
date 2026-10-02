#!/usr/bin/env node
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

import {
  assertDisclosureEvidence,
  assertLedgerMatchesCard,
  parseCardMarkers,
  parseDisclosureLedger,
  resolveDisclosedMarkers,
  resolveMarkers,
} from './disclosure-ledger.mjs'

const libDir = path.dirname(fileURLToPath(import.meta.url))
const podcastDir = path.dirname(path.dirname(libDir))

function ledger(events, states = ['持倉', '已下車']) {
  return { schema_version: 2, states, events }
}

function event(overrides = {}) {
  return {
    code: '2330',
    name: '台積電',
    state: '持倉',
    effective_date: '2026-06-30',
    episode: 'EP33',
    source: 'test',
    ...overrides,
  }
}

const PRIOR_CARD_HTML = '<section class="grp"><div class="tr" data-code="3231"><div class="stock"><div class="stock-main"><span class="code">3231</span><span class="marker exit">已下車</span></div></div><div class="metrics"></div></div></section>'
const PRIOR_CARD_SHA256 = crypto.createHash('sha256').update(PRIOR_CARD_HTML).digest('hex')

// ---- T1 解析規則 --------------------------------------------------------

test('同一天多筆取檔案順序較後者（append-only，後寫的是更新的揭露）', () => {
  const events = parseDisclosureLedger(ledger([
    event({ code: '3231', state: '持倉', effective_date: '2026-07-28' }),
    event({ code: '3231', state: '已下車', effective_date: '2026-07-28' }),
  ]))
  assert.equal(resolveMarkers(events, '2026-07-28').get('3231'), '已下車')
})

test('生效日晚於本期截止日的事件不得提前生效', () => {
  const events = parseDisclosureLedger(ledger([
    event({ code: '3231', state: '持倉', effective_date: '2026-06-30' }),
    event({ code: '3231', state: '已下車', effective_date: '2026-08-04' }),
  ]))
  assert.equal(resolveMarkers(events, '2026-07-28').get('3231'), '持倉')
  assert.equal(resolveMarkers(events, '2026-08-04').get('3231'), '已下車')
})

test('同一檔多次上下車，每期還原成當期狀態', () => {
  const events = parseDisclosureLedger(ledger([
    event({ code: '3231', state: '持倉', effective_date: '2026-06-30' }),
    event({ code: '3231', state: '已下車', effective_date: '2026-07-28' }),
    event({ code: '3231', state: '持倉', effective_date: '2026-08-11' }),
  ]))
  assert.equal(resolveMarkers(events, '2026-07-21').get('3231'), '持倉')
  assert.equal(resolveMarkers(events, '2026-07-28').get('3231'), '已下車')
  assert.equal(resolveMarkers(events, '2026-08-11').get('3231'), '持倉')
})

test('沒有任何事件的股票不出現在結果裡（不是空字串，是不存在）', () => {
  const events = parseDisclosureLedger(ledger([event({ code: '3231' })]))
  const markers = resolveMarkers(events, '2026-07-28')
  assert.equal(markers.has('9999'), false)
  assert.equal(markers.get('9999'), undefined)
})

test('既有事件未填 disclosed_at 時，知悉日預設為 effective_date', () => {
  const events = parseDisclosureLedger(ledger([event({ effective_date: '2026-06-30' })]))
  assert.equal(events[0].disclosed_at, '2026-06-30')
  assert.equal(events[0].recorded_at, '2026-06-30')
  assert.equal(events[0].effective_date_basis, 'fact_effective_date')
})

test('owner 確認的成交日可明標 basis，未知 basis 要 fail closed', () => {
  const [confirmed] = parseDisclosureLedger(ledger([event({
    effective_date: '2026-09-01',
    effective_date_basis: 'owner_confirmed_trade_date',
    disclosed_at: '2026-09-02',
    recorded_at: '2026-09-02',
    evidence: [{
      type: 'host_statement', observed_at: '2026-09-02', quote: '兩筆都在 2026-09-01 成交',
    }],
  })]))
  assert.equal(confirmed.effective_date_basis, 'owner_confirmed_trade_date')
  assert.throws(
    () => parseDisclosureLedger(ledger([event({
      effective_date_basis: 'owner_confirmed_trade_date',
    })])),
    /owner_confirmed_trade_date 必附.*host_statement/
  )
  assert.throws(
    () => parseDisclosureLedger(ledger([event({ effective_date_basis: 'guessed_trade_date' })])),
    /effective_date_basis 不支援/
  )
})

function delayedWistronEvents() {
  return parseDisclosureLedger(ledger([
    event({ code: '3231', name: '緯創', state: '持倉', effective_date: '2026-06-30' }),
    event({
      code: '3231', name: '緯創', state: '已下車', effective_date: '2026-07-28',
      episode: 'EP41', source: 'legacy event',
    }),
    event({
      event_id: '3231-exit-2026-07-24-correction',
      code: '3231', name: '緯創', state: '已下車', effective_date: '2026-07-24',
      disclosed_at: '2026-07-28', recorded_at: '2026-08-05', episode: 'EP43',
      source: '奎叔補述',
      supersedes: {
        code: '3231', state: '已下車', effective_date: '2026-07-28', episode: 'EP41',
      },
      evidence: [
        {
          type: 'host_statement', observed_at: '2026-08-05',
          quote: '我是那天上車沒錯，是在7/24先下車過，我忘記說而已',
        },
        {
          type: 'prior_card', observed_at: '2026-07-28', card_date: '2026-07-28',
          path: 'ep41/EP41-每週對帳單-2026-07-28.html',
          sha256: PRIOR_CARD_SHA256,
        },
      ],
    }),
    event({
      event_id: '3231-reentry-2026-07-28',
      code: '3231', name: '緯創', state: '持倉', effective_date: '2026-07-28',
      disclosed_at: '2026-08-05', recorded_at: '2026-08-05', episode: 'EP43',
      source: '奎叔告知',
      evidence: [{ type: 'host_statement', observed_at: '2026-08-05', quote: '緯創我又上車囉' }],
    }),
  ]))
}

// §Z.3 mutation witness（合法側）：舊實作只走 effective_date，會把 EP41 錯判為持倉而 throw。
test('合法 fixture：延遲知悉不誤報舊卡，事實軸仍解析成 7/28 再進場', () => {
  const events = delayedWistronEvents()
  assert.equal(resolveMarkers(events, '2026-07-28').get('3231'), '持倉')
  assert.equal(resolveDisclosedMarkers(events, '2026-07-28').get('3231'), '已下車')
  assert.doesNotThrow(() => assertLedgerMatchesCard(events, {
    cardDate: '2026-07-28', cardName: 'EP41.html', markers: new Map([['3231', '已下車']]),
  }))
})

test('行情截止日與製卡日分開：8/4 卡可納入 8/5 才知悉、但 7/28 已生效的買回', () => {
  const events = delayedWistronEvents()
  assert.doesNotThrow(() => assertLedgerMatchesCard(events, {
    cardDate: '2026-08-04',
    disclosedBy: '2026-08-05',
    cardName: 'EP43.html',
    markers: new Map([['3231', '持倉']]),
  }))
})

// §Z.3 mutation witness（違規側）：若有人把 EP41 手改成持倉，舊 effective-only gate 反而會放行；
// 新 gate 必須用當時已知軸看見「已下車」並擋住。
test('違規 fixture：手改舊卡再把新事件設晚知悉，仍會被 witness gate 擋住', () => {
  const events = delayedWistronEvents()
  assert.throws(
    () => assertLedgerMatchesCard(events, {
      cardDate: '2026-07-28', cardName: 'EP41-hand-edited.html', markers: new Map([['3231', '持倉']]),
    }),
    /3231：ledger=已下車／EP41-hand-edited\.html=持倉/
  )
})

// ---- T2 schema 驗證 -----------------------------------------------------

for (const field of ['code', 'state', 'effective_date', 'episode', 'source']) {
  test(`缺 ${field} 要 throw`, () => {
    const bad = event()
    delete bad[field]
    assert.throws(() => parseDisclosureLedger(ledger([bad])), new RegExp(`缺 ${field}`))
  })
}

test('未知 state 要 throw（不得靜默當成無標籤）', () => {
  assert.throws(
    () => parseDisclosureLedger(ledger([event({ state: '加碼中' })])),
    /state「加碼中」不在/
  )
})

test('code 不是四位數字要 throw', () => {
  assert.throws(() => parseDisclosureLedger(ledger([event({ code: '333' })])), /code 不是四位數字/)
})

test('生效日不是 ISO 日期要 throw', () => {
  assert.throws(() => parseDisclosureLedger(ledger([event({ effective_date: '2026/07/28' })])), /effective_date/)
})

test('時間軸必須 effective_date <= disclosed_at <= recorded_at', () => {
  assert.throws(
    () => parseDisclosureLedger(ledger([event({
      effective_date: '2026-07-28', disclosed_at: '2026-07-27', recorded_at: '2026-08-05',
    })])),
    /effective_date.*disclosed_at.*recorded_at/
  )
  assert.throws(
    () => parseDisclosureLedger(ledger([event({
      effective_date: '2026-07-28', disclosed_at: '2026-08-06', recorded_at: '2026-08-05',
    })])),
    /effective_date.*disclosed_at.*recorded_at/
  )
})

test('延遲知悉必附同 recorded_at 的奎叔逐字證據', () => {
  assert.throws(
    () => parseDisclosureLedger(ledger([event({
      effective_date: '2026-07-28', disclosed_at: '2026-08-05', recorded_at: '2026-08-05',
    })])),
    /延遲知悉.*host_statement/
  )
})

test('回填早於 recorded_at 的知悉日，必附同日 prior_card witness', () => {
  assert.throws(
    () => parseDisclosureLedger(ledger([event({
      effective_date: '2026-07-24', disclosed_at: '2026-07-28', recorded_at: '2026-08-05',
      evidence: [{
        type: 'host_statement', observed_at: '2026-08-05',
        quote: '我是那天上車沒錯，是在7/24先下車過，我忘記說而已',
      }],
    })])),
    /回填知悉日.*prior_card/
  )
})

test('supersedes 必須唯一命中前面的同 code/state 事件', () => {
  assert.throws(
    () => parseDisclosureLedger(ledger([
      event({ code: '3231', state: '已下車', effective_date: '2026-07-28', episode: 'EP41' }),
      event({
        code: '3231', state: '持倉', effective_date: '2026-07-28', episode: 'EP43',
        supersedes: { code: '3231', state: '已下車', effective_date: '2026-07-28', episode: 'EP41' },
      }),
    ])),
    /supersedes.*code\/state/
  )
})

test('prior_card evidence 必須真的在該卡找到同檔同狀態', () => {
  const events = delayedWistronEvents()
  assert.doesNotThrow(() => assertDisclosureEvidence(events, () => PRIOR_CARD_HTML))
  assert.throws(
    () => assertDisclosureEvidence(events, () =>
      `<section class="grp">${ROW('3231', '<span class="marker hold">持倉</span>')}</section>`
    ),
    /prior_card witness.*SHA-256 不符/
  )
})

test('events 空陣列要 throw（空 ledger 不算通過）', () => {
  assert.throws(() => parseDisclosureLedger(ledger([])), /缺 events/)
})

test('states 缺要 throw', () => {
  assert.throws(() => parseDisclosureLedger(ledger([event()], [])), /缺 states/)
})

// ---- parseCardMarkers ---------------------------------------------------

const ROW = (code, extra = '') =>
  `<div class="tr" data-code="${code}"><div class="stock"><div class="stock-main">` +
  `<span class="code">${code}</span>${extra}</div></div><div class="metrics"></div></div>`

test('多 class 的列（tr has-event）也要解析到', () => {
  const html = `<section class="grp">${
    ROW('2356', '<span class="marker hold">持倉</span>').replace('class="tr"', 'class="tr has-event"')
  }</section>`
  assert.equal(parseCardMarkers(html).markers.get('2356'), '持倉')
})

test('不得把隔壁列的標記貼到本列（舊 fallback 的真 bug）', () => {
  const html = `<section class="grp">${ROW('3189')}${ROW('8046', '<span class="marker exit">已下車</span>')}</section>`
  const { markers } = parseCardMarkers(html)
  assert.equal(markers.get('8046'), '已下車')
  assert.equal(markers.has('3189'), false, '景碩沒有標記，不能吃到南電的已下車')
})

test('一列都解析不出來要 throw，不得當成「前卡沒有任何標記」', () => {
  assert.throws(() => parseCardMarkers('<section class="grp"></section>'), /一列都解析不出來/)
})

// ---- T3 交叉見證雙向 ----------------------------------------------------

const CARD = { cardDate: '2026-07-21', cardName: 'EP39.html' }

test('一致時不 throw', () => {
  const events = parseDisclosureLedger(ledger([event({ code: '8046', state: '已下車' })]))
  assert.doesNotThrow(() => assertLedgerMatchesCard(events, {
    ...CARD, markers: new Map([['8046', '已下車']]),
  }))
})

test('ledger 有、前卡沒有 → throw', () => {
  const events = parseDisclosureLedger(ledger([event({ code: '8046', state: '已下車' })]))
  assert.throws(
    () => assertLedgerMatchesCard(events, { ...CARD, markers: new Map() }),
    /8046：ledger=已下車／EP39\.html=無/
  )
})

test('前卡有、ledger 沒有 → throw（反向也要擋，否則手改卡能繞過 ledger）', () => {
  const events = parseDisclosureLedger(ledger([event({ code: '2376', state: '持倉' })]))
  assert.throws(
    () => assertLedgerMatchesCard(events, {
      ...CARD, markers: new Map([['2376', '持倉'], ['8046', '已下車']]),
    }),
    /8046：ledger=無／EP39\.html=已下車/
  )
})

test('狀態不同 → throw', () => {
  const events = parseDisclosureLedger(ledger([event({ code: '8046', state: '持倉' })]))
  assert.throws(
    () => assertLedgerMatchesCard(events, { ...CARD, markers: new Map([['8046', '已下車']]) }),
    /8046：ledger=持倉／EP39\.html=已下車/
  )
})

test('沒有前卡時跳過對帳，不 throw', () => {
  const events = parseDisclosureLedger(ledger([event()]))
  assert.doesNotThrow(() => assertLedgerMatchesCard(events, null))
})

// ---- T4 真檔回歸：下一集爬得到今天這張卡 --------------------------------

test('EP41 卡的結構下一集爬得到，且與 ledger 解析一致', () => {
  const cardPath = path.join(podcastDir, 'ep41', 'EP41-每週對帳單-2026-07-28.html')
  const events = parseDisclosureLedger(
    JSON.parse(fs.readFileSync(path.join(podcastDir, 'holdings-disclosure-ledger.json'), 'utf8'))
  )
  const { markers } = parseCardMarkers(fs.readFileSync(cardPath, 'utf8'))
  assert.ok(markers.size > 0, '卡面解析不到任何標記')
  assert.doesNotThrow(() => assertLedgerMatchesCard(events, {
    markers, cardDate: '2026-07-28', cardName: path.basename(cardPath),
  }))
})

// EP33/34/35/37 是舊版型：沒有 data-code，代碼在 <div class="tn"> 裡的 <span class="tc">，
// 標記用 class="thold"/"texit"。既有卡 6 張裡有 4 張是這個格式，解析不到就等於
// 任何歷史集重跑都會炸。仍然要 row-scoped，不准用鄰近視窗。
test('舊版型卡也要解析得到，且一樣不得吃到隔壁列', () => {
  const legacy =
    '<div class="tr"> <div class="tn">景碩<span class="tc">3189</span></div> <div class="tv">x</div> </div>' +
    '<div class="tr"> <div class="tn">南電<span class="tc">8046</span><span class="texit">已下車</span></div> <div class="tv">x</div> </div>' +
    '<div class="tr"> <div class="tn">英業達<span class="tc">2356</span><span class="thold">持倉</span></div> <div class="tv">x</div> </div>'
  const { markers } = parseCardMarkers(legacy)
  assert.equal(markers.get('8046'), '已下車')
  assert.equal(markers.get('2356'), '持倉')
  assert.equal(markers.has('3189'), false, '景碩沒有標記，不能吃到南電的已下車')
})

// 期望值來自三方獨立實查（不是跑這支 parser 得到的）：EP33→EP41 六張卡的揭露狀態
// 一個字都沒變過，一律 4 持倉 + 1 已下車。舊 fallback 在 EP37 會多吐 6669 持倉、
// 3189 已下車、3711 已下車三個假值，這支測試就是釘住「不准再吐假值」。
test('六張既有卡（含四張舊版型）都解析得到，且值等於獨立實查的結果', () => {
  const expected = { 2356: '持倉', 2376: '持倉', 3231: '持倉', 8046: '已下車', 8086: '持倉' }
  const cards = [
    ['ep33', 'EP33-每週對帳單-2026-06-30.html'],
    ['ep34', 'EP34-每週對帳單-2026-07-07.html'],
    ['ep35', 'EP35-每週對帳單-2026-07-08.html'],
    ['ep37', 'EP37-每週對帳單-2026-07-14.html'],
    ['ep39', 'EP39-每週對帳單-2026-07-21.html'],
  ]
  for (const [dir, name] of cards) {
    const { markers } = parseCardMarkers(fs.readFileSync(path.join(podcastDir, dir, name), 'utf8'), name)
    assert.deepEqual(Object.fromEntries([...markers].sort()), expected, `${name} 揭露狀態不符`)
  }
})
