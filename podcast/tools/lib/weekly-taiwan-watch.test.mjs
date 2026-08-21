import assert from 'node:assert/strict'
import test from 'node:test'

import {
  buildWeeklyTaiwanWatch,
  EVENT_ROLES,
  generateWeeklyTaiwanWatchCalendar,
  hashText,
  serializeJson,
  validateWeeklyTaiwanWatchInputs,
} from './weekly-taiwan-watch.mjs'
import { renderWeeklyTaiwanWatchHtml } from './weekly-taiwan-watch-render.mjs'

const ROLES = EVENT_ROLES

function fixture() {
  const sources = [
    ['official-a', 'official', 'taifex', '臺灣期貨交易所', 'https://www.taifex.com.tw/file/a.pdf'],
    ['news-a', 'news', null, '新聞 A', 'https://news-a.example.com/calendar'],
    ['official-b', 'official', 'analog-devices', 'Analog Devices', 'https://investor.analog.com/calendar'],
    ['news-b', 'news', null, '新聞 B', 'https://news-b.example.com/calendar'],
    ['official-c', 'official', 'federal-reserve', 'Federal Reserve', 'https://www.federalreserve.gov/calendar.htm'],
    ['news-c', 'news', null, '新聞 C', 'https://news-c.example.com/calendar'],
    ['official-d', 'official', 'moea-statistics', '經濟部統計處', 'https://mnscdn.moea.gov.tw/calendar'],
    ['secondary-d', 'secondary', null, '第二源 D', 'https://secondary-d.example.com/calendar'],
    ['official-extra', 'official', 'twse', '臺灣證券交易所', 'https://www.twse.com.tw/calendar'],
  ].map(([source_id, kind, authority_id, publisher, url]) => ({
    source_id,
    kind,
    authority_id,
    publisher,
    title: `${publisher} 行事曆`,
    url,
    published_or_updated_at: '2026-08-18',
    retrieved_at: '2026-08-18T12:00:00+08:00',
  }))
  const candidates = [
    {
      event_id: 'event-a', event_type: 'single', market: 'taiwan', category: 'market_mechanics',
      local_date: '2026-08-19', time_precision: 'date_only', milestones: [],
      title: '台指期結算', fact: '台指期月契約進入結算日。', entity_names: ['台指期'], uncertainty: null,
      evidence_groups: [{ claim_id: 'settlement', source_ids: ['official-a', 'news-a'] }],
    },
    {
      event_id: 'event-b', event_type: 'single', market: 'global', category: 'earnings',
      local_date: '2026-08-19', time_precision: 'exact',
      milestones: [
        { label: '財報', starts_at: '2026-08-19T07:00:00-04:00' },
        { label: '法說', starts_at: '2026-08-19T10:00:00-04:00' },
      ],
      title: 'Analog Devices 財報與法說', fact: 'Analog Devices 先公布財報，接著舉行法說。', entity_names: ['Analog Devices'], uncertainty: null,
      evidence_groups: [{ claim_id: 'results', source_ids: ['official-b', 'news-b'] }],
    },
    {
      event_id: 'event-c', event_type: 'single', market: 'global', category: 'policy',
      local_date: '2026-08-20', time_precision: 'exact',
      milestones: [{ label: '紀要', starts_at: '2026-08-19T14:00:00-04:00' }],
      title: '聯準會會議紀要', fact: '聯準會公布最近一次利率會議紀要。', entity_names: ['聯準會'], uncertainty: null,
      evidence_groups: [{ claim_id: 'minutes', source_ids: ['official-c', 'news-c'] }],
    },
    {
      event_id: 'event-d', event_type: 'single', market: 'taiwan', category: 'official_data',
      local_date: '2026-08-20', time_precision: 'unannounced', milestones: [],
      title: '台灣外銷訂單', fact: '經濟部統計處將公布接單金額與主要貨品類別變化。', entity_names: ['經濟部統計處'], uncertainty: '精確時間未定',
      evidence_groups: [{ claim_id: 'release', source_ids: ['official-d', 'secondary-d'] }],
    },
  ]
  const feed = {
    schema_version: 'weekly-taiwan-watch-feed/v1',
    episode: 'EP46',
    series: '每週台股大小事',
    window: { start: '2026-08-17', end: '2026-08-21', timezone: 'Asia/Taipei' },
    export: { producer: 'calendar-contract/v1', mode: 'machine_generated', exported_at: '2026-08-18T12:00:00+08:00', coverage: 'configured' },
    sources,
    candidates,
  }
  const feedRaw = serializeJson(feed)
  const calendar = generateWeeklyTaiwanWatchCalendar(feed, feedRaw)
  const calendarRaw = serializeJson(calendar)
  const editorial = {
    schema_version: 'weekly-taiwan-watch-editorial/v3',
    episode: 'EP46',
    calendar_sha256: hashText(calendarRaw),
    authored_from: 'EP46 draft lines 391 to 412',
    cover: {
      kicker: '結算 · 利率 · 需求',
      headline: '每週台股大小事',
      question: '哪個只改變當天波動，哪個會改變下一段利率與需求預期？',
    },
    slots: ROLES.map((role, index) => ({
      role,
      event_id: candidates[index].event_id,
      watch: `這是第 ${index + 1} 件事件的具體觀察，不拿事件名稱當判讀。`,
      details: [
        { label: '觀察一', text: `第 ${index + 1} 件事的第一條判讀` },
        { label: '觀察二', text: `第 ${index + 1} 件事的第二條判讀` },
        { label: '判讀邊界', text: `第 ${index + 1} 件事的資料與判讀邊界` },
      ],
    })),
    review: {
      status: 'approved',
      reviewers: ['Qwen qwen3.8-max', 'Claude'],
      approved_at: '2026-08-18T13:00:00+08:00',
    },
  }
  const editorialRaw = serializeJson(editorial)
  return { feed, feedRaw, calendar, calendarRaw, editorial, editorialRaw }
}

function nineCardFixture() {
  const value = fixture()
  const clones = value.feed.candidates.map((candidate, index) => ({
    ...structuredClone(candidate),
    event_id: `event-${String.fromCharCode(101 + index)}`,
  }))
  clones.at(-1).local_date_end = '2026-08-21'
  value.feed.candidates.push(...clones)
  value.feedRaw = serializeJson(value.feed)
  value.calendar = generateWeeklyTaiwanWatchCalendar(value.feed, value.feedRaw)
  value.calendarRaw = serializeJson(value.calendar)
  const roles = [
    'review-1', 'review-2', 'review-3', 'review-4',
    'forward-1', 'forward-2', 'forward-3', 'forward-4-close',
  ]
  value.editorial.calendar_sha256 = hashText(value.calendarRaw)
  value.editorial.slots = roles.map((role, index) => ({
    role,
    event_id: value.feed.candidates[index].event_id,
    section: index < 4 ? 'review' : 'preview',
    box_label: index < 4 ? '開獎結果' : '我會看什麼',
    watch: `第 ${index + 1} 件事件要看市場條件是否成立，不能只重述事件名稱。`,
    details: [
      { label: '觀察一', text: `第 ${index + 1} 件事的第一個條件是否成立。` },
      { label: '觀察二', text: `第 ${index + 1} 件事的第二個條件如何變化。` },
      { label: '判讀邊界', text: `第 ${index + 1} 件事只在原定口徑內解讀。` },
    ],
    ...(index === roles.length - 1 ? { tone: 'dark' } : {}),
  }))
  value.editorialRaw = serializeJson(value.editorial)
  return value
}

test('合法 feed 產出一封面與固定四 event role，日期與台灣時間由程式換算', () => {
  const f = fixture()
  validateWeeklyTaiwanWatchInputs(f, { requireApproval: true })
  const data = buildWeeklyTaiwanWatch(f)
  assert.equal(data.cover.role, 'cover')
  assert.equal(data.cover.index, 1)
  assert.equal(data.cover.date_range, '2026-08-19(Wed) 至 2026-08-20(Thu)')
  assert.equal(data.cover.events.length, 4)
  assert.equal(data.cover.events[0].lens_label, '觀察一')
  assert.equal(data.cover.events[0].lens_text, '第 1 件事的第一條判讀')
  assert.deepEqual(data.cards.map((card) => card.role), ROLES)
  assert.deepEqual(data.cards.map((card) => card.index), [2, 3, 4, 5])
  assert.equal(data.cards[0].time_label, null)
  assert.equal(data.cards[1].time_label, '台灣時間 19:00 財報 · 22:00 法說')
  assert.equal(data.cards[2].time_label, '台灣時間 02:00 紀要')
  assert.equal(data.cards[3].time_label, null)
})

test('閉環 profile 可產出一封面、八事件、日期範圍與末頁唯一深底', () => {
  const f = nineCardFixture()
  const data = buildWeeklyTaiwanWatch(f, { requireApproval: true })
  assert.equal(data.cover.events.length, 8)
  assert.equal(data.cards.length, 8)
  assert.deepEqual(data.cards.map((card) => card.index), [2, 3, 4, 5, 6, 7, 8, 9])
  assert.deepEqual(data.cards.map((card) => card.role), [
    'review-1', 'review-2', 'review-3', 'review-4',
    'forward-1', 'forward-2', 'forward-3', 'forward-4-close',
  ])
  assert.equal(data.cards.at(-1).date_label, '2026-08-20(Thu) 至 2026-08-21(Fri)')
  assert.deepEqual(data.cards.filter((card) => card.tone === 'dark').map((card) => card.role), ['forward-4-close'])
  const html = renderWeeklyTaiwanWatchHtml(data, { reviewStatus: 'approved' })
  assert.equal((html.match(/<section class="card/gu) ?? []).length, 9)
  for (let index = 1; index <= 9; index += 1) assert.match(html, new RegExp(`${index}/9`))
  assert.equal((html.match(/非投資建議/gu) ?? []).length, 1)
})

test('linked cluster 每個 claim 都要雙證，footer 必須保留全部 publisher', () => {
  const f = fixture()
  f.feed.candidates[0].event_type = 'linked_cluster'
  f.feed.candidates[0].evidence_groups.push({
    claim_id: 'corporate-action',
    source_ids: ['official-extra', 'news-b'],
  })
  f.feedRaw = serializeJson(f.feed)
  f.calendar = generateWeeklyTaiwanWatchCalendar(f.feed, f.feedRaw)
  f.calendarRaw = serializeJson(f.calendar)
  f.editorial.calendar_sha256 = hashText(f.calendarRaw)
  f.editorialRaw = serializeJson(f.editorial)
  const data = buildWeeklyTaiwanWatch(f)
  assert.deepEqual(data.cards[0].source_labels, [
    '官方：臺灣期貨交易所／臺灣證券交易所',
    '交叉：新聞 A／新聞 B',
  ])

  f.feed.candidates[0].evidence_groups[1].source_ids = ['news-b', 'news-c']
  f.feedRaw = serializeJson(f.feed)
  assert.throws(() => generateWeeklyTaiwanWatchCalendar(f.feed, f.feedRaw), /缺官方來源/)
})

test('renderer 固定五張、exact role，時間未公告與免責都只顯示一次', () => {
  const f = fixture()
  const html = renderWeeklyTaiwanWatchHtml(buildWeeklyTaiwanWatch(f), { reviewStatus: 'approved' })
  const roles = [...html.matchAll(/<section class="card[^"]*" data-role="([^"]+)"/gu)].map((match) => match[1])
  assert.deepEqual(roles, ['cover', ...ROLES])
  assert.match(html, /data-card-family="weekly_taiwan_watch"/)
  for (let index = 1; index <= 5; index += 1) assert.match(html, new RegExp(`${index}/5`))
  assert.equal((html.match(/精確時間未定/gu) ?? []).length, 1)
  assert.equal((html.match(/非投資建議/gu) ?? []).length, 1)
  assert.doesNotMatch(html, />null</)
  assert.match(html, /<span class="latin-run">Analog Devices<\/span>/)
  assert.equal((html.match(/class="cover-watermark"/gu) ?? []).length, 1)
  assert.match(html, /事件窗｜2026-08-17\(Mon\) 至 2026-08-21\(Fri\)/)
  assert.match(html, /<div class="watch-label">判讀主軸<\/div>/)
  assert.doesNotMatch(html, /下週｜|本週怎麼讀/)
  assert.match(html, /\.cover-watermark\{[^}]*letter-spacing:16px/)
  assert.doesNotMatch(html, /class="wm"|\.wm\{|rgba?\(/)
  const style = html.match(/<style>([\s\S]*?)<\/style>/u)[1]
  const colors = [...new Set([...style.matchAll(/#[0-9A-Fa-f]{6}\b/gu)].map((match) => match[0].toUpperCase()))]
  assert.deepEqual(colors.sort(), ['#23201B', '#6F665B', '#A99A86', '#D8CDBA', '#F0501C', '#F4EEE1'].sort())
})

test('calendar 只能是 feed 經 collector 的 canonical exact 產物', () => {
  const changed = fixture()
  changed.calendar.events[0].fact = '人工改過 calendar 事實。'
  changed.calendarRaw = serializeJson(changed.calendar)
  changed.editorial.calendar_sha256 = hashText(changed.calendarRaw)
  changed.editorialRaw = serializeJson(changed.editorial)
  assert.throws(() => validateWeeklyTaiwanWatchInputs(changed), /不是目前 calendar-feed.*exact 產物/)

  const omitted = fixture()
  const fifth = structuredClone(omitted.feed.candidates[0])
  fifth.event_id = 'event-e'
  omitted.feed.candidates.push(fifth)
  omitted.feedRaw = serializeJson(omitted.feed)
  assert.throws(() => validateWeeklyTaiwanWatchInputs(omitted), /不是目前 calendar-feed.*exact 產物/)
})

test('calendar contract 不接受人工模式或未知 producer 冒充機器輸入', () => {
  const manual = fixture()
  manual.feed.export.mode = 'manual'
  manual.feedRaw = serializeJson(manual.feed)
  assert.throws(
    () => generateWeeklyTaiwanWatchCalendar(manual.feed, manual.feedRaw),
    /calendar-feed schema/,
  )

  const unknownProducer = fixture()
  unknownProducer.feed.export.producer = 'spreadsheet-copy/v1'
  unknownProducer.feedRaw = serializeJson(unknownProducer.feed)
  assert.throws(
    () => generateWeeklyTaiwanWatchCalendar(unknownProducer.feed, unknownProducer.feedRaw),
    /calendar-feed schema/,
  )
})

test('official kind 必須由受控 authority 與 exact hostname 證明', () => {
  const fake = fixture()
  fake.feed.sources[0].url = 'https://example.com/?next=www.taifex.com.tw'
  fake.feedRaw = serializeJson(fake.feed)
  assert.throws(() => generateWeeklyTaiwanWatchCalendar(fake.feed, fake.feedRaw), /official host.*不在 authority registry/)

  const selfDeclared = fixture()
  selfDeclared.feed.sources[1].kind = 'official'
  selfDeclared.feed.sources[1].authority_id = null
  selfDeclared.feedRaw = serializeJson(selfDeclared.feed)
  assert.throws(() => generateWeeklyTaiwanWatchCalendar(selfDeclared.feed, selfDeclared.feedRaw), /authority_id 不在受控 registry/)
})

test('人工面不得加入 fact 欄或 machine fact 重貼，日期時間必須帶正確星期', () => {
  const factField = fixture()
  factField.editorial.slots[0].title = '人工改寫事件'
  assert.throws(() => validateWeeklyTaiwanWatchInputs(factField), /editorial schema/)

  const time = fixture()
  time.editorial.slots[1].details[0].text = '19:00 看財報'
  assert.doesNotThrow(() => validateWeeklyTaiwanWatchInputs(time))

  const wrongWeekday = fixture()
  wrongWeekday.editorial.slots[1].details[0].text = '2026-08-19(Thu) 19:00 看財報'
  assert.throws(() => validateWeeklyTaiwanWatchInputs(wrongWeekday), /日期星期錯誤/)

  const title = fixture()
  title.editorial.slots[2].details[0].text = title.calendar.events[2].title
  assert.throws(() => validateWeeklyTaiwanWatchInputs(title), /不得重打 machine entity|不得重貼 machine fact/)

  const entity = fixture()
  entity.editorial.slots[1].watch = '我會先看 Analog Devices 的盤後反應，再判斷需求是否擴散。'
  assert.doesNotThrow(() => validateWeeklyTaiwanWatchInputs(entity))

  const emptyEntities = fixture()
  emptyEntities.feed.candidates[1].entity_names = []
  emptyEntities.feedRaw = serializeJson(emptyEntities.feed)
  assert.throws(() => generateWeeklyTaiwanWatchCalendar(emptyEntities.feed, emptyEntities.feedRaw), /calendar-feed schema/)

  const missingEntity = fixture()
  missingEntity.feed.candidates[1].entity_names = ['不存在主體']
  missingEntity.feedRaw = serializeJson(missingEntity.feed)
  assert.throws(
    () => generateWeeklyTaiwanWatchCalendar(missingEntity.feed, missingEntity.feedRaw),
    /未出現在 title 或 fact/,
  )

  for (const badEntity of ['（）', '　　', '\u200B\u200B']) {
    const normalizedEmpty = fixture()
    normalizedEmpty.feed.candidates[1].entity_names = [badEntity]
    normalizedEmpty.feedRaw = serializeJson(normalizedEmpty.feed)
    assert.throws(
      () => generateWeeklyTaiwanWatchCalendar(normalizedEmpty.feed, normalizedEmpty.feedRaw),
      /正規化後不得少於 2 字/,
    )
  }
})

test('detail 必須新增判讀，machine fact 不得拿資料流程狀態填格', () => {
  const repeated = fixture()
  repeated.editorial.slots[0].details[0].text = '這是第 1 件事件的具體觀察'
  assert.throws(() => validateWeeklyTaiwanWatchInputs(repeated), /沒有新增判讀/)

  const semanticOverlap = fixture()
  semanticOverlap.editorial.slots[2].watch = '我會看政策條件是否改變利率路徑'
  semanticOverlap.editorial.slots[2].details[0].text = '政策條件是否改變：就業轉弱'
  assert.doesNotThrow(
    () => validateWeeklyTaiwanWatchInputs(semanticOverlap),
    '未校準的字串相似度不得冒充語意 hard gate；改由 CARD-COPY-06 人審',
  )

  const processFact = fixture()
  processFact.feed.candidates[3].fact = '經濟部已確認這項數據的發布日期。'
  processFact.feedRaw = serializeJson(processFact.feed)
  assert.throws(() => generateWeeklyTaiwanWatchCalendar(processFact.feed, processFact.feedRaw), /只描述來源確認狀態/)

  const sameCardDuplicate = fixture()
  sameCardDuplicate.editorial.slots[0].details[1].text = sameCardDuplicate.editorial.slots[0].details[0].text
  assert.throws(() => validateWeeklyTaiwanWatchInputs(sameCardDuplicate), /同卡 detail text 不得重複/)

  const crossCardDuplicate = fixture()
  crossCardDuplicate.editorial.slots[1].details[0].text = crossCardDuplicate.editorial.slots[0].details[0].text
  assert.throws(() => validateWeeklyTaiwanWatchInputs(crossCardDuplicate), /detail text 不得跨卡重複/)

  const longCjkTitle = fixture()
  longCjkTitle.feed.candidates[0].title = '這是一個超過固定字數而且無法穩定排版的全中文事件標題'
  longCjkTitle.feedRaw = serializeJson(longCjkTitle.feed)
  assert.throws(() => generateWeeklyTaiwanWatchCalendar(longCjkTitle.feed, longCjkTitle.feedRaw), /全 CJK title 超過 18 字/)
})

test('過程宣告先正規化再比對，零寬字元與版位說明都不能繞過', () => {
  for (const copy of [
    '接下來先說我怎麼判讀，再逐項看。',
    '這一格先交代我的判讀方式與順序。',
    '我先\u200B把話講清楚，再看數字。',
    '這週只守一個原則，再依條件判斷。',
  ]) {
    const candidate = fixture()
    candidate.editorial.slots[0].details[0].text = copy
    assert.throws(() => validateWeeklyTaiwanWatchInputs(candidate), /含過程宣告/)
  }
})

test('缺判讀、TODO、重複判讀與 event id 都不得出卡', () => {
  const blank = fixture()
  blank.editorial.slots[2].watch = '            '
  assert.throws(() => validateWeeklyTaiwanWatchInputs(blank), /editorial schema|watch/)

  const todo = fixture()
  todo.editorial.slots[2].watch = 'TODO 稍後再補這一格的觀察。'
  assert.throws(() => validateWeeklyTaiwanWatchInputs(todo), /TODO/)

  const duplicated = fixture()
  for (const slot of duplicated.editorial.slots) slot.watch = '先看價格與量能是否同向，再決定這件事有沒有擴散。'
  assert.throws(() => validateWeeklyTaiwanWatchInputs(duplicated), /不得重複/)

  const event = fixture()
  event.editorial.slots[1].event_id = event.editorial.slots[0].event_id
  assert.throws(() => validateWeeklyTaiwanWatchInputs(event), /event_id 重複/)
})

test('date_only 不得塞時間，exact timestamp 必須換算到宣告的台灣日期', () => {
  const dateOnly = fixture()
  dateOnly.feed.candidates[0].milestones.push({ label: '偷填時間', starts_at: '2026-08-19T10:00:00+08:00' })
  dateOnly.feedRaw = serializeJson(dateOnly.feed)
  assert.throws(() => generateWeeklyTaiwanWatchCalendar(dateOnly.feed, dateOnly.feedRaw), /date_only.*milestones/)

  const wrongDay = fixture()
  wrongDay.feed.candidates[2].local_date = '2026-08-19'
  wrongDay.feedRaw = serializeJson(wrongDay.feed)
  assert.throws(() => generateWeeklyTaiwanWatchCalendar(wrongDay.feed, wrongDay.feedRaw), /台灣日期/)
})

test('source retrieval 必須先於 export，且年份與目標週相容', () => {
  const afterExport = fixture()
  afterExport.feed.sources[0].retrieved_at = '2026-08-18T13:00:00+08:00'
  afterExport.feed.export.exported_at = '2026-08-18T12:00:00+08:00'
  afterExport.feedRaw = serializeJson(afterExport.feed)
  assert.throws(
    () => generateWeeklyTaiwanWatchCalendar(afterExport.feed, afterExport.feedRaw),
    /retrieved_at 晚於 calendar export\/generation/,
  )

  const wrongYear = fixture()
  wrongYear.feed.sources[0].retrieved_at = '2025-08-18T12:00:00+08:00'
  wrongYear.feedRaw = serializeJson(wrongYear.feed)
  assert.throws(
    () => generateWeeklyTaiwanWatchCalendar(wrongYear.feed, wrongYear.feedRaw),
    /年份或交易窗不相容/,
  )
})

test('raw receipt profile 可在 review 誠實標 partial，configured 不得混入 fetch_failed', () => {
  const partial = fixture()
  for (const source of partial.feed.sources) {
    source.raw_sha256 = 'a'.repeat(64)
    source.retrieval_status = 'fetched'
    source.retrieval_note = null
  }
  partial.feed.sources[0].raw_sha256 = null
  partial.feed.sources[0].retrieval_status = 'fetch_failed'
  partial.feed.sources[0].retrieval_note = 'HTTP 403'
  partial.feed.export.coverage = 'partial'
  partial.feedRaw = serializeJson(partial.feed)
  assert.doesNotThrow(() => generateWeeklyTaiwanWatchCalendar(partial.feed, partial.feedRaw))

  partial.feed.export.coverage = 'configured'
  partial.feedRaw = serializeJson(partial.feed)
  assert.throws(
    () => generateWeeklyTaiwanWatchCalendar(partial.feed, partial.feedRaw),
    /coverage configured 不得含 fetch_failed source/,
  )
})

test('review 可用 partial feed，但 release 必須 configured 且雙 reviewer approved', () => {
  const pending = fixture()
  pending.editorial.review = { status: 'pending', reviewers: [], approved_at: null }
  pending.editorialRaw = serializeJson(pending.editorial)
  assert.doesNotThrow(() => validateWeeklyTaiwanWatchInputs(pending, { requireApproval: false }))
  assert.throws(() => validateWeeklyTaiwanWatchInputs(pending, { requireApproval: true }), /approved/)

  const partial = fixture()
  partial.feed.export.coverage = 'partial'
  partial.feedRaw = serializeJson(partial.feed)
  partial.calendar = generateWeeklyTaiwanWatchCalendar(partial.feed, partial.feedRaw)
  partial.calendarRaw = serializeJson(partial.calendar)
  partial.editorial.calendar_sha256 = hashText(partial.calendarRaw)
  partial.editorialRaw = serializeJson(partial.editorial)
  assert.doesNotThrow(() => validateWeeklyTaiwanWatchInputs(partial, { requireApproval: false }))
  assert.throws(() => validateWeeklyTaiwanWatchInputs(partial, { requireApproval: true }), /coverage 必須 configured/)
})

// 封面大標是 LOCK 常數，不是自由欄位。
// 用戶 2026-08-18：「每週台股大小事，大標就是這幾個字」。
// 帶狀系列每週固定發，大標週週漂就認不出是同一個系列——所以 schema 用 const 釘死，
// 本週在演什麼寫 kicker。這支測試防止有人把它改回自由文字。
test('封面大標固定是系列名，改成別的字要擋', () => {
  const ok = fixture()
  assert.doesNotThrow(() => validateWeeklyTaiwanWatchInputs(ok, { requireApproval: false }))

  const drifted = fixture()
  drifted.editorial.cover.headline = '先拆結算雜訊，再看利率與需求方向'
  drifted.editorialRaw = serializeJson(drifted.editorial)
  assert.throws(
    () => validateWeeklyTaiwanWatchInputs(drifted, { requireApproval: false }),
    /headline/,
    '大標改成本週敘述應該被 schema 擋下',
  )
})
