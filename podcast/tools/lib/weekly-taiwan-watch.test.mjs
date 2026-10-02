import assert from 'node:assert/strict'
import test from 'node:test'

import {
  buildWeeklyTaiwanWatch,
  generateWeeklyTaiwanWatchCalendar,
  hashText,
  serializeJson,
  seriesCardFilename,
  seriesHtmlFilename,
  seriesProfile,
  requiresDirectJudgmentCarouselCopy,
  validateWeeklyTaiwanWatchInputs,
} from './weekly-taiwan-watch.mjs'
import {
  assertEventCardAccentTypography,
  assertEventReviewDetailTypography,
  renderWeeklyTaiwanWatchHtml,
} from './weekly-taiwan-watch-render.mjs'

const ROLES = ['lead-event', 'event-2', 'event-3', 'event-4-close']

test('事件回顧 typography gate 以 computed style 擋下單列放大', () => {
  const normalText = { fontSize: '28px', lineHeight: '35.84px', fontWeight: '900' }
  const normalLabel = { fontSize: '24px', lineHeight: '28.8px', fontWeight: '700' }
  assert.doesNotThrow(() => assertEventReviewDetailTypography({
    texts: [normalText, normalText, normalText],
    labels: [normalLabel, normalLabel, normalLabel],
  }, 2))
  assert.throws(() => assertEventReviewDetailTypography({
    texts: [normalText, { ...normalText, fontSize: '34px' }, normalText],
    labels: [normalLabel, normalLabel, normalLabel],
  }, 2), /detail 2 fontSize 必須 28px/u)
})

test('週更事件卡橘色標籤 gate 擋下 IG 不可讀的小字', () => {
  const normalWatchLabel = { fontSize: '22px', fontWeight: '700' }
  const normalDetailLabel = { fontSize: '24px', fontWeight: '700' }
  const normalTime = { fontSize: '21px', fontWeight: '700' }
  assert.doesNotThrow(() => assertEventCardAccentTypography({
    watchLabels: [normalWatchLabel],
    detailLabels: [normalDetailLabel, normalDetailLabel, normalDetailLabel],
    times: [normalTime],
  }, 2))
  assert.throws(() => assertEventCardAccentTypography({
    watchLabels: [{ ...normalWatchLabel, fontSize: '18px' }],
    detailLabels: [normalDetailLabel, normalDetailLabel, normalDetailLabel],
    times: [normalTime],
  }, 2), /watch label 1 fontSize 必須 22px/u)
  assert.throws(() => assertEventCardAccentTypography({
    watchLabels: [normalWatchLabel],
    detailLabels: [{ ...normalDetailLabel, fontSize: '15px' }],
    times: [normalTime],
  }, 2), /detail label 1 fontSize 必須 24px/u)
})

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
      title: '台指期結算，奇鋐同日除息', fact: '奇鋐 3017 每股除息 20.88 元，和台指期結算落在同一天。', entity_names: ['台指期', '奇鋐'], uncertainty: null,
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

function fixtureForEpisode(episode) {
  const value = fixture()
  value.feed.episode = episode
  value.feedRaw = serializeJson(value.feed)
  value.calendar = generateWeeklyTaiwanWatchCalendar(value.feed, value.feedRaw)
  value.calendarRaw = serializeJson(value.calendar)
  value.editorial.episode = episode
  value.editorial.calendar_sha256 = hashText(value.calendarRaw)
  value.editorialRaw = serializeJson(value.editorial)
  return value
}

function eventReviewFixture(episode) {
  const value = fixtureForEpisode(episode)
  value.editorial.scope_id = 'weekly_event_review'
  value.editorial.cover.headline = '奇鋐除息日上漲，一週卻跌 10.79%'
  value.editorial.cover.headline_subject = {
    event_id: 'event-a',
    stock_name: '奇鋐',
    stock_code: '3017',
    evidence_claim_ids: ['settlement'],
  }
  value.editorial.slots[0].evidence_claim_ids = ['settlement']
  value.editorial.slots = value.editorial.slots.map((slot, slotIndex) => ({
    ...slot,
    section: 'review',
    box_label: '消息之後',
    details: slot.details.map((detail, detailIndex) => detailIndex === slot.details.length - 1
      ? { ...detail, label: '目前判斷', text: `偏保守，先等第 ${slotIndex + 1} 個公開檢查點。` }
      : detail),
  }))
  value.editorialRaw = serializeJson(value.editorial)
  return value
}

function threeGlobalEventFixture() {
  const value = fixture()
  value.feed.candidates[0].market = 'global'
  value.feedRaw = serializeJson(value.feed)
  value.calendar = generateWeeklyTaiwanWatchCalendar(value.feed, value.feedRaw)
  value.calendarRaw = serializeJson(value.calendar)
  value.editorial.calendar_sha256 = hashText(value.calendarRaw)
  value.editorial.cover.footer_left = '台灣事件 × 0'
  value.editorial.cover.footer_right = '全球事件 × 3'
  value.editorial.slots = value.editorial.slots.slice(0, 3)
  value.editorial.slots.at(-1).tone = 'dark'
  value.editorialRaw = serializeJson(value.editorial)
  return value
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
    box_label: index < 4 ? '消息之後' : '重點看什麼',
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
  assert.deepEqual(data.window, {
    start: '2026-08-17',
    end: '2026-08-21',
    timezone: 'Asia/Taipei',
  })
  assert.equal(data.cover.date_range, '2026-08-17(Mon) 至 2026-08-21(Fri)')
  assert.equal(data.cover.events.length, 4)
  assert.equal(data.cover.events[0].lens_label, '觀察一')
  assert.equal(data.cover.events[0].lens_text, '第 1 件事的第一條判讀')
  assert.deepEqual(data.cards.map((card) => card.role), ROLES)
  assert.deepEqual(data.cards.map((card) => card.index), [2, 3, 4, 5])
  assert.equal(data.cards[0].time_label, null)
  assert.equal(data.cards[1].time_label, '台灣時間 19:00 財報 · 22:00 法說')
  assert.equal(data.cards[2].time_label, '台灣時間 02:00 紀要')
  assert.equal(data.cards[3].time_label, null)
  assert.equal(data.cards.some((card) => Object.hasOwn(card, 'supporting_event_ids')), false)
  assert.deepEqual(data.cards[0].source_labels, ['官方：臺灣期貨交易所', '交叉：新聞 A'])
})

for (const scope of ['weekly_taiwan_watch', 'weekly_event_review']) {
  test(`真三候選 ${scope}：三個 feed events 全數轉成三張事件卡，不湊第四件`, () => {
    const f = scope === 'weekly_event_review' ? eventReviewFixture('EP52') : fixtureForEpisode('EP52')
    f.feed.candidates = f.feed.candidates.slice(0, 3)
    f.feedRaw = serializeJson(f.feed)
    f.calendar = generateWeeklyTaiwanWatchCalendar(f.feed, f.feedRaw)
    f.calendarRaw = serializeJson(f.calendar)
    f.editorial.calendar_sha256 = hashText(f.calendarRaw)
    f.editorial.slots = f.editorial.slots.slice(0, 3)
    f.editorial.slots.at(-1).tone = 'dark'
    f.editorialRaw = serializeJson(f.editorial)

    const data = buildWeeklyTaiwanWatch(f, { requireApproval: true })
    assert.equal(f.feed.candidates.length, 3)
    assert.equal(f.calendar.generation.candidate_count, 3)
    assert.equal(f.calendar.generation.emitted_count, 3)
    assert.deepEqual(f.calendar.events, f.feed.candidates)
    assert.equal(data.cover.events.length, 3)
    assert.deepEqual(data.cards.map((card) => card.event_id), f.feed.candidates.map((event) => event.event_id))
    assert.deepEqual(data.cards.map((card) => card.fact), f.feed.candidates.map((event) => event.fact))
    assert.deepEqual(data.cards.map((card) => card.tone), ['light', 'light', 'dark'])
    const html = renderWeeklyTaiwanWatchHtml(data, { reviewStatus: 'approved' })
    assert.equal((html.match(/<section class="card/gu) ?? []).length, 4)
    for (let index = 1; index <= 4; index += 1) assert.match(html, new RegExp(`${index}/4`))
  })
}

test('真三候選邊界：feed 與 calendar 各自拒絕兩件或九件，不只靠下游 slots', () => {
  for (const count of [2, 9]) {
    const f = fixture()
    const events = Array.from({ length: count }, (_, index) => ({
      ...structuredClone(f.feed.candidates[index % f.feed.candidates.length]),
      event_id: `boundary-event-${index + 1}`,
    }))
    const feed = { ...f.feed, candidates: events }
    assert.throws(() => generateWeeklyTaiwanWatchCalendar(feed, serializeJson(feed)), /calendar-feed schema.*candidates/u)
    f.calendar.events = events
    f.calendarRaw = serializeJson(f.calendar)
    f.editorial.calendar_sha256 = hashText(f.calendarRaw)
    f.editorialRaw = serializeJson(f.editorial)
    assert.throws(() => validateWeeklyTaiwanWatchInputs(f), /calendar schema.*events/u)
  }
})

for (const scopeId of ['weekly_taiwan_watch', 'weekly_event_review']) {
  for (const explicitWindow of [false, true]) {
    test(`${scopeId} 保留節目窗口，不縮成入選事件日期（editorial window=${explicitWindow}）`, () => {
      const value = scopeId === 'weekly_event_review' ? eventReviewFixture('EP52') : fixtureForEpisode('EP52')
      if (explicitWindow) {
        value.editorial.window = structuredClone(value.calendar.window)
        value.editorial.cover.date_range = '2026-08-17(Mon) 至 2026-08-21(Fri)'
      }
      value.editorialRaw = serializeJson(value.editorial)
      const before = structuredClone(value)
      const data = buildWeeklyTaiwanWatch(value)
      assert.deepEqual(data.window, { start: '2026-08-17', end: '2026-08-21', timezone: 'Asia/Taipei' })
      assert.equal(data.cover.date_range, '2026-08-17(Mon) 至 2026-08-21(Fri)')
      assert.equal(data.cards[0].date_label, '2026-08-19(Wed)')
      assert.equal(data.cards.at(-1).date_label, '2026-08-20(Thu)')
      assert.equal(data.cover.scope, '2 個交易日 · 4 件事')
      assert.deepEqual(value, before)
      assert.notEqual(data.window, value.calendar.window)
      assert.notEqual(data.window, value.editorial.window)
    })
  }

  test(`${scopeId} 不以 editorial window 覆蓋不同的 calendar window`, () => {
    const value = scopeId === 'weekly_event_review' ? eventReviewFixture('EP52') : fixtureForEpisode('EP52')
    value.editorial.window = { ...value.calendar.window, start: '2026-08-19' }
    value.editorialRaw = serializeJson(value.editorial)
    assert.throws(() => buildWeeklyTaiwanWatch(value), /editorial window 必須與 calendar window exact equality/u)
  })
}

test('封面物價使用既有 prose nowrap 保護，文字內容保持不變', () => {
  const data = buildWeeklyTaiwanWatch(fixture())
  const question = '被動元件先驗三家營收能否同步成長，台積電再看需求；週五物價公布後，長債是否鬆動估值壓力？'
  data.cover.question = question
  const html = renderWeeklyTaiwanWatchHtml(data)
  const markup = html.match(/<div class="cover-question">\s*<div class="watch-label">[^<]+<\/div>\s*<p>(.*?)<\/p>/u)?.[1]
  assert.ok(markup)
  assert.match(markup, /週五<span class="nowrap">物價<\/span>公布後/u)
  assert.equal(markup.replace(/<[^>]+>/gu, ''), question)
})

test('fact 以 balance 分行保留完整時間敘述，不用改文案或字級處理孤行', () => {
  const data = buildWeeklyTaiwanWatch(fixture())
  const fact = '美國八月消費者物價指數於美東時間 2026-09-11(Fri) 08:30 公布，台灣時間為同日 20:30。'
  data.cards[0].fact = fact
  const html = renderWeeklyTaiwanWatchHtml(data)
  const factStyle = html.match(/\.fact\{([^}]+)\}/u)?.[1]
  assert.ok(factStyle)
  assert.match(factStyle, /(?:^|;)text-wrap:balance(?:;|$)/u)
  assert.match(factStyle, /(?:^|;)font-size:27px(?:;|$)/u)
  assert.match(html, /\.event-card\.dense \.fact\{font-size:24px;line-height:1\.42\}/u)
  const markup = html.match(/<p class="fact" data-fact>(.*?)<\/p>/u)?.[1]
  assert.ok(markup)
  assert.equal(markup.replace(/<[^>]+>/gu, ''), fact)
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

test('九卡呈現層支援段落 tag、display headline、章標、hero、第四列與術語白話', () => {
  const f = nineCardFixture()
  f.editorial.slots[3].headline = '訂單創高，台股反應分開走'
  f.editorial.slots[3].details[0].hero = true
  f.editorial.slots[4].chapter = '從這張開始：本週還沒發生'
  f.editorial.slots.at(-1).details.push({
    label: '第四列對帳',
    text: '第四列補上事件範圍與回看時間。',
  })
  f.editorialRaw = serializeJson(f.editorial)
  const data = buildWeeklyTaiwanWatch(f, { requireApproval: true })
  assert.equal(data.cards[3].headline, '訂單創高，台股反應分開走')
  assert.equal(data.cards[3].details[0].hero, true)
  assert.equal(data.cards[4].chapter, '從這張開始：本週還沒發生')
  assert.equal(data.cards.at(-1).details.length, 4)

  const renderData = structuredClone(data)
  renderData.cards[1].title = 'Analog Devices 財報'
  renderData.cards[1].fact = '調整後 EPS 3.45 美元；optical、power 年增。'
  renderData.cards[4].title = '輝達 FY27 Q2 財報'
  renderData.cards[4].fact = '先公布 FY27 Q2 結果與 CFO 書面說明。'
  renderData.cards[5].fact = '同時公布 PCE 與 GDP，沒有 FOMC 或 CPI。'
  renderData.cards[6].time_label = 'Wyoming 當地會期｜時間表未公開'
  renderData.cards[0].details[0].text = '落後 9.53 個百分點，漲跌仍分歧，條件是第二次確認；基期 2025-07。'
  const html = renderWeeklyTaiwanWatchHtml(renderData, { reviewStatus: 'approved' })
  for (const tag of ['本週回顧 1/4', '本週回顧 4/4', '本週焦點 1/4', '本週焦點 4/4']) {
    assert.match(html, new RegExp(tag))
  }
  const visible = html.replace(/<[^>]+>/gu, '')
  for (const copy of [
    'Analog Devices（ADI）財報',
    '每股盈餘（EPS）',
    '光通訊與電源',
    '2027 會計年度第二季',
    '財務長',
    'PCE 與 GDP',
    '聯準會利率會議（FOMC）',
    '消費者物價（CPI）',
    '美國懷俄明州',
  ]) assert.match(visible, new RegExp(copy.replace(/[()]/gu, '\\$&')))
  const fiscalQuarterFact = visible.match(/先公布 2027 會計年度第二季[^。]+。/u)?.[0]
  assert.ok(fiscalQuarterFact, 'FY27 Q2 與 CFO 白話轉換後的完整 fact 必須存在')
  assert.doesNotMatch(fiscalQuarterFact, /[\p{Script=Han}] +[\p{Script=Han}]/u)
  assert.match(fiscalQuarterFact, /第二季結果與財務長書面說明/u)
  assert.doesNotMatch(visible, /[\p{Script=Han}）] +[\p{Script=Han}（]/u)
  assert.match(html, /class="chapter">從這張開始：本週還沒發生/)
  assert.match(html, /class="detail hero">/)
  for (const copy of ['9.53 個百分點', '漲跌', '分歧', '條件是', '第二次', '2025-07', '3.45 美元']) {
    assert.match(html, new RegExp(`<span class="nowrap">${copy.replace(/[.]/gu, '\\$&')}</span>`))
  }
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
  assert.equal(Object.hasOwn(data.cards[0], 'evidence_claim_ids'), false)
  assert.deepEqual(data.cards[0].source_labels, [
    '官方：臺灣期貨交易所／臺灣證券交易所',
    '交叉：新聞 A／新聞 B',
  ])

  f.feed.candidates[0].evidence_groups[1].source_ids = ['news-b', 'news-c']
  f.feedRaw = serializeJson(f.feed)
  assert.throws(() => generateWeeklyTaiwanWatchCalendar(f.feed, f.feedRaw), /缺官方來源/)
})

test('evidence claim selector 可跨 primary 與 supporting event 精準合併來源', () => {
  const f = fixture()
  f.feed.candidates[0].event_type = 'linked_cluster'
  f.feed.candidates[0].evidence_groups.push({
    claim_id: 'corporate-action',
    source_ids: ['official-extra', 'news-b'],
  })
  const supportingEvent = structuredClone(f.feed.candidates[1])
  supportingEvent.event_id = 'event-e'
  f.feed.candidates.push(supportingEvent)
  f.feedRaw = serializeJson(f.feed)
  f.calendar = generateWeeklyTaiwanWatchCalendar(f.feed, f.feedRaw)
  f.calendarRaw = serializeJson(f.calendar)
  f.editorial.calendar_sha256 = hashText(f.calendarRaw)
  f.editorial.slots[0].supporting_event_ids = ['event-e']
  f.editorial.slots[0].evidence_claim_ids = ['corporate-action', 'results']
  f.editorialRaw = serializeJson(f.editorial)

  const card = buildWeeklyTaiwanWatch(f).cards[0]
  assert.deepEqual(card.evidence_claim_ids, ['corporate-action', 'results'])
  assert.deepEqual(card.source_labels, [
    '官方：臺灣證券交易所／Analog Devices',
    '交叉：新聞 B',
  ])
})

test('evidence_claim_ids 不接受未知 claim', () => {
  const f = fixture()
  f.editorial.slots[0].evidence_claim_ids = ['missing-claim']
  f.editorialRaw = serializeJson(f.editorial)
  assert.throws(
    () => validateWeeklyTaiwanWatchInputs(f),
    /evidence_claim_ids.*missing-claim.*不在 calendar/,
  )
})

test('evidence_claim_ids 不接受只屬於未選 event 的 claim', () => {
  const f = fixture()
  f.editorial.slots[0].evidence_claim_ids = ['results']
  f.editorialRaw = serializeJson(f.editorial)
  assert.throws(
    () => validateWeeklyTaiwanWatchInputs(f),
    /evidence_claim_ids.*results.*不屬於本 slot 選用事件/,
  )
})

test('evidence_claim_ids 同一 slot 內不得重複', () => {
  const f = fixture()
  f.editorial.slots[0].evidence_claim_ids = ['settlement', 'settlement']
  f.editorialRaw = serializeJson(f.editorial)
  assert.throws(
    () => validateWeeklyTaiwanWatchInputs(f),
    /editorial schema.*duplicate items/,
  )
})

test('一張 primary event 卡可合併 supporting events，來源全留但封面件數只算 primary', () => {
  const f = fixture()
  const supportingEvent = structuredClone(f.feed.candidates[1])
  supportingEvent.event_id = 'event-e'
  f.feed.candidates.push(supportingEvent)
  f.feedRaw = serializeJson(f.feed)
  f.calendar = generateWeeklyTaiwanWatchCalendar(f.feed, f.feedRaw)
  f.calendarRaw = serializeJson(f.calendar)
  f.editorial.calendar_sha256 = hashText(f.calendarRaw)
  f.editorial.slots[2].supporting_event_ids = ['event-e']
  f.editorialRaw = serializeJson(f.editorial)

  const data = buildWeeklyTaiwanWatch(f)
  const card = data.cards.find((candidate) => candidate.event_id === 'event-c')
  assert.deepEqual(card.supporting_event_ids, ['event-e'])
  assert.deepEqual(card.source_labels, [
    '官方：Federal Reserve／Analog Devices',
    '交叉：新聞 C／新聞 B',
  ])
  assert.equal(data.cover.footer_right, '全球事件 × 2')
})

test('supporting event 不在 calendar 時 fail closed', () => {
  const f = fixture()
  f.editorial.slots[0].supporting_event_ids = ['event-missing']
  f.editorialRaw = serializeJson(f.editorial)
  assert.throws(
    () => validateWeeklyTaiwanWatchInputs(f),
    /supporting_event_ids.*event-missing.*不在 calendar/,
  )
})

test('slot 不得把 primary event 同時列成 supporting event', () => {
  const f = fixture()
  f.editorial.slots[0].supporting_event_ids = ['event-a']
  f.editorialRaw = serializeJson(f.editorial)
  assert.throws(
    () => validateWeeklyTaiwanWatchInputs(f),
    /event event-a.*不得同時是 primary 與 supporting/,
  )
})

test('supporting_event_ids 同一 slot 內不得重複', () => {
  const f = fixture()
  f.editorial.slots[0].supporting_event_ids = ['event-b', 'event-b']
  f.editorialRaw = serializeJson(f.editorial)
  assert.throws(
    () => validateWeeklyTaiwanWatchInputs(f),
    /editorial schema.*duplicate items/,
  )
})

test('event 不得跨 slot 同時作為 primary 與 supporting', () => {
  const f = fixture()
  f.editorial.slots[0].supporting_event_ids = ['event-b']
  f.editorialRaw = serializeJson(f.editorial)
  assert.throws(
    () => validateWeeklyTaiwanWatchInputs(f),
    /event event-b.*跨 slot 重複使用/,
  )
})

test('同一 supporting event 不得跨兩個 slot 重複使用', () => {
  const f = fixture()
  const supportingEvent = structuredClone(f.feed.candidates[0])
  supportingEvent.event_id = 'event-e'
  f.feed.candidates.push(supportingEvent)
  f.feedRaw = serializeJson(f.feed)
  f.calendar = generateWeeklyTaiwanWatchCalendar(f.feed, f.feedRaw)
  f.calendarRaw = serializeJson(f.calendar)
  f.editorial.calendar_sha256 = hashText(f.calendarRaw)
  f.editorial.slots[0].supporting_event_ids = ['event-e']
  f.editorial.slots[1].supporting_event_ids = ['event-e']
  f.editorialRaw = serializeJson(f.editorial)
  assert.throws(
    () => validateWeeklyTaiwanWatchInputs(f),
    /event event-e.*跨 slot 重複使用/,
  )
})

test('renderer 依 current slots 產生 exact role，時間未公告與免責都只顯示一次', () => {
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

test('三個全 global 事件不硬補台灣事件，產出封面加三張且末頁唯一深底', () => {
  const f = threeGlobalEventFixture()
  const data = buildWeeklyTaiwanWatch(f)
  const html = renderWeeklyTaiwanWatchHtml(data, { reviewStatus: 'approved' })
  const roles = [...html.matchAll(/<section class="card[^"]*" data-role="([^"]+)"/gu)].map((match) => match[1])
  assert.deepEqual(roles, ['cover', 'lead-event', 'event-2', 'event-3'])
  assert.equal(data.cards.length, 3)
  assert.equal(data.cover.events.length, 3)
  assert.deepEqual(data.cards.map((card) => card.index), [2, 3, 4])
  for (let index = 1; index <= 4; index += 1) assert.match(html, new RegExp(`${index}/4`))
  assert.equal((html.match(/class="card event-card dark/gu) ?? []).length, 1)
  assert.match(html, /class="card event-card dark[^>]*data-role="event-3"/u)
  assert.equal((html.match(/非投資建議/gu) ?? []).length, 1)
})

test('事件輪播必須只有末頁一張深底', () => {
  const none = threeGlobalEventFixture()
  none.editorial.slots.at(-1).tone = 'light'
  none.editorialRaw = serializeJson(none.editorial)
  assert.throws(
    () => validateWeeklyTaiwanWatchInputs(none),
    /深底必須恰好一張.*最後一張事件卡/u,
  )

  const early = threeGlobalEventFixture()
  early.editorial.slots[0].tone = 'dark'
  early.editorialRaw = serializeJson(early.editorial)
  assert.throws(
    () => validateWeeklyTaiwanWatchInputs(early),
    /深底必須恰好一張.*最後一張事件卡/u,
  )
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
  entity.editorial.slots[1].watch = '先看 Analog Devices 的盤後反應，再判斷需求是否擴散。'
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
  semanticOverlap.editorial.slots[2].watch = '重點是政策條件是否改變利率路徑'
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

test('回溯修正可保留真實建立日，但不能把舊年來源冒充當週原料', () => {
  const corrected = fixture()
  corrected.feed.export.mode = 'retrospective_correction'
  corrected.feed.export.exported_at = '2026-08-27T12:00:00+08:00'
  corrected.feed.sources[0].retrieved_at = '2026-08-27T11:00:00+08:00'
  corrected.feedRaw = serializeJson(corrected.feed)
  const calendar = generateWeeklyTaiwanWatchCalendar(corrected.feed, corrected.feedRaw)
  assert.equal(calendar.generation.mode, 'retrospective_correction')
  const wrongYear = structuredClone(corrected.feed)
  wrongYear.sources[0].retrieved_at = '2025-08-27T11:00:00+08:00'
  assert.throws(() => generateWeeklyTaiwanWatchCalendar(wrongYear, serializeJson(wrongYear)), /年份或交易窗不相容/)
  const normal = structuredClone(corrected.feed)
  normal.export.mode = 'machine_generated'
  assert.throws(() => generateWeeklyTaiwanWatchCalendar(normal, serializeJson(normal)), /年份或交易窗不相容/)
})

test('raw receipt profile 可在 review 誠實標 partial，configured 不得混入 fetch_failed', () => {
  const partial = fixture()
  for (const source of partial.feed.sources) {
    source.raw_sha256 = 'a'.repeat(64)
    source.retrieval_status = 'fetched'
    source.retrieval_note = null
  }
  partial.feed.sources[8].raw_sha256 = null
  partial.feed.sources[8].retrieval_status = 'fetch_failed'
  partial.feed.sources[8].retrieval_note = 'HTTP 403'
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

test('抓取失敗的官方來源不得被候選事件引用來湊交叉證據', () => {
  const citedFailure = fixture()
  for (const source of citedFailure.feed.sources) {
    source.raw_sha256 = 'a'.repeat(64)
    source.retrieval_status = 'fetched'
    source.retrieval_note = null
  }
  citedFailure.feed.sources[0].raw_sha256 = null
  citedFailure.feed.sources[0].retrieval_status = 'fetch_failed'
  citedFailure.feed.sources[0].retrieval_note = 'HTTP 403 captcha'
  citedFailure.feed.export.coverage = 'partial'
  citedFailure.feedRaw = serializeJson(citedFailure.feed)
  assert.throws(() => generateWeeklyTaiwanWatchCalendar(citedFailure.feed, citedFailure.feedRaw),
    /event event-a claim settlement 引用抓取失敗的 source official-a/u)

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

test('每週台股大小事封面大標仍由 scope profile 固定', () => {
  const value = fixture()
  value.editorial.cover.headline = '先拆結算雜訊，再看利率與需求方向'
  value.editorialRaw = serializeJson(value.editorial)
  assert.throws(
    () => validateWeeklyTaiwanWatchInputs(value, { requireApproval: false }),
    /cover\.headline 必須固定/u,
  )
})

for (const episode of ['EP50', 'EP999']) {
  test(`${episode} 每週台股大小事只接受逐字固定主標`, () => {
    const value = fixtureForEpisode(episode)
    assert.doesNotThrow(
      () => validateWeeklyTaiwanWatchInputs(value, { requireApproval: false }),
    )
  })

  test(`${episode} 每週台股大小事拒絕本期動態主標`, () => {
    const value = fixtureForEpisode(episode)
    value.editorial.cover.headline = '先拆結算雜訊，再看利率與需求方向'
    value.editorialRaw = serializeJson(value.editorial)
    assert.throws(
      () => validateWeeklyTaiwanWatchInputs(value, { requireApproval: false }),
      /cover\.headline 必須固定為「每週台股大小事」/u,
    )
  })

  test(`${episode} 每週台股大小事 renderer 保留 exact h1 且不用 dynamic-headline`, () => {
    const data = buildWeeklyTaiwanWatch(fixture(), { requireApproval: true })
    data.episode = episode
    data.cover.headline = '每週台股大小事'
    const html = renderWeeklyTaiwanWatchHtml(data, { reviewStatus: 'approved' })
    assert.match(html, /<section class="card cover-card" data-role="cover">/u)
    assert.match(html, /<h1 class="cover-title">每週台股大小事<\/h1>/u)
    assert.doesNotMatch(html, /<section class="[^"]*\bdynamic-headline\b[^"]*" data-role="cover">/u)
    assert.match(html, /\.cover-card h1\{[^}]*text-wrap:balance/u)
  })

  test(`${episode} weekly_event_review 仍接受本期動態主標`, () => {
    const value = eventReviewFixture(episode)
    const data = buildWeeklyTaiwanWatch(value, { requireApproval: true })
    const html = renderWeeklyTaiwanWatchHtml(data, { reviewStatus: 'approved' })
    assert.equal(data.cover.headline, '奇鋐除息日上漲，一週卻跌 10.79%')
    assert.match(html, /class="card cover-card dynamic-headline"/u)
    assert.match(html, /<h1 class="cover-title">奇鋐除息日上漲，一週卻跌 10\.79%<\/h1>/u)
    assert.match(html, /\.cover-card\.dynamic-headline h1\{[^}]*text-wrap:wrap/u)
  })
}

test('每週台股大小事 preview label 直接寫「重點看什麼」', () => {
  const value = fixture()
  const data = buildWeeklyTaiwanWatch(value, { requireApproval: true })
  assert.deepEqual(data.cards.map((card) => card.box_label), Array(4).fill('重點看什麼'))

  const oldLabel = fixture()
  oldLabel.editorial.slots[0].section = 'preview'
  oldLabel.editorial.slots[0].box_label = '我會看什麼'
  oldLabel.editorialRaw = serializeJson(oldLabel.editorial)
  assert.throws(
    () => validateWeeklyTaiwanWatchInputs(oldLabel, { requireApproval: false }),
    /box_label 必須 重點看什麼/u,
  )
})

test('每週台股大小事封面與 slot 公開欄位不得重複自稱', () => {
  const mutations = [
    ['cover.question', (value) => { value.editorial.cover.question = '我會先看這四件事的價格反應，再判斷哪一個條件改變下一段市場方向。' }],
    ['cover.footer_right', (value) => { value.editorial.cover.footer_right = '全球事件 × 2｜我看公開資料' }],
    ['slot.headline', (value) => { value.editorial.slots[0].headline = '我看這次的數字反應' }],
    ['slot.chapter', (value) => { value.editorial.slots[0].chapter = '我們先看客觀數據' }],
    ['slot.time_label', (value) => { value.editorial.slots[0].time_label = '我會在公布後更新' }],
    ['slot.watch', (value) => { value.editorial.slots[0].watch = '我目前維持中性，先看公開數據。' }],
    ['slot.footer_note', (value) => { value.editorial.slots[0].footer_note = '我會在公布後回看。' }],
    ['slot.detail.label', (value) => { value.editorial.slots[0].details[0].label = '我的判斷' }],
    ['slot.detail.text', (value) => { value.editorial.slots[0].details[0].text = '我會先看價格是否轉向。' }],
  ]
  for (const [label, mutate] of mutations) {
    const value = fixture()
    mutate(value)
    value.editorialRaw = serializeJson(value.editorial)
    assert.throws(
      () => validateWeeklyTaiwanWatchInputs(value, { requireApproval: false }),
      /不要重複自稱「我／我們」/u,
      label,
    )
  }
})

test('每週台股大小事以週一發文日為視角，不得沿用週五錄音的「下週」', () => {
  const current = fixture()
  const data = buildWeeklyTaiwanWatch(current, { requireApproval: true })
  const html = renderWeeklyTaiwanWatchHtml(data, { reviewStatus: 'approved' })
  assert.match(html, /本週焦點 1\/4/u)
  assert.doesNotMatch(html, /下週前瞻/u)

  const cover = fixture()
  cover.editorial.cover.question = '下週先看這四件事，再判斷利率、需求與價格條件有沒有改變。'
  cover.editorialRaw = serializeJson(cover.editorial)
  assert.throws(
    () => validateWeeklyTaiwanWatchInputs(cover, { requireApproval: false }),
    /週一發文日.*本週.*下週/u,
  )

  const slot = fixture()
  slot.editorial.slots[0].watch = '下週先看價格與利率條件是否轉向，再決定後續判讀。'
  slot.editorialRaw = serializeJson(slot.editorial)
  assert.throws(
    () => validateWeeklyTaiwanWatchInputs(slot, { requireApproval: false }),
    /週一發文日.*下週/u,
  )
})

test('去自稱 gate 只綁 weekly carousel scopes，不外溢到 Podcast', () => {
  assert.equal(requiresDirectJudgmentCarouselCopy('weekly_taiwan_watch'), true)
  assert.equal(requiresDirectJudgmentCarouselCopy('weekly_event_review'), true)
  assert.equal(requiresDirectJudgmentCarouselCopy('podcast'), false)
})

test('事件後續 profile 拆開固定系列名與本期封面命題，舊 artifact slug 只留在檔名', () => {
  const value = fixture()
  value.editorial.scope_id = 'weekly_event_review'
  value.editorial.cover.headline = '奇鋐除息日上漲，一週卻跌 10.79%'
  value.editorial.cover.headline_subject = {
    event_id: 'event-a',
    stock_name: '奇鋐',
    stock_code: '3017',
    evidence_claim_ids: ['settlement'],
  }
  value.editorial.slots[0].evidence_claim_ids = ['settlement']
  value.editorial.slots = value.editorial.slots.map((slot, slotIndex) => ({
    ...slot,
    section: 'review',
    box_label: '消息之後',
    details: slot.details.map((detail, detailIndex) => detailIndex === slot.details.length - 1
      ? { ...detail, label: '目前判斷', text: `偏保守，先等第 ${slotIndex + 1} 個公開檢查點。` }
      : detail),
  }))
  value.editorialRaw = serializeJson(value.editorial)

  const data = buildWeeklyTaiwanWatch(value, { requireApproval: true })
  const profile = seriesProfile('weekly_event_review')
  assert.equal(data.series, '大小事後來呢')
  assert.equal(data.cover.headline, '奇鋐除息日上漲，一週卻跌 10.79%')
  assert.equal(seriesHtmlFilename('EP48', profile), 'EP48-上週大小事開獎.html')
  assert.equal(
    seriesCardFilename('EP48', 1, 'cover', profile),
    'EP48-上週大小事開獎-01-cover.png',
  )
  const html = renderWeeklyTaiwanWatchHtml(data, { reviewStatus: 'approved' })
  assert.match(html, /韭菜之聲 EP\.46<\/b> · 大小事後來呢/)
  assert.match(html, /class="card cover-card dynamic-headline"/)
  assert.match(html, /<h1 class="cover-title">奇鋐除息日上漲，一週卻跌 10\.79%<\/h1>/)
  assert.match(html, /\.cover-card\.dynamic-headline h1\{font-size:100px;[^}]*word-break:keep-all;/)
  assert.match(html, /後來呢 1\/4/)
  // 3/5 是 renderer 產生的頁碼，不屬於 editorial 公開文案 gate 的輸入。
  assert.match(html, /2026-08-17\(Mon\) 至 2026-08-21\(Fri\) · 3\/5/)
  assert.match(html, /<div class="watch-label">消息之後<\/div>/)
  assert.match(html, /class="detail stance"/)
  assert.doesNotMatch(html, /\.detail\.stance[^{}]*\{[^{}]*(?:font-size|line-height)/)
  assert.match(html, /html\[data-series="weekly-event-review"\] \.event-card \.detail-text\{font-size:28px;line-height:1\.28\}/)
  assert.match(html, /html\[data-series="weekly-event-review"\] \.detail\.stance\{box-shadow:inset 8px 0 0 var\(--orange\)\}/)

  const unnamedStock = structuredClone(value)
  unnamedStock.editorial.cover.headline = '消息公布後，盤面反應值得追'
  unnamedStock.editorialRaw = serializeJson(unnamedStock.editorial)
  assert.throws(
    () => validateWeeklyTaiwanWatchInputs(unnamedStock, { requireApproval: false }),
    /cover\.headline 必須點名台股個股「奇鋐」/u,
  )

  const missingSubject = structuredClone(value)
  delete missingSubject.editorial.cover.headline_subject
  missingSubject.editorialRaw = serializeJson(missingSubject.editorial)
  assert.throws(
    () => validateWeeklyTaiwanWatchInputs(missingSubject, { requireApproval: false }),
    /cover\.headline_subject 必填/u,
  )

  value.editorial.cover.headline = '大小事後來呢'
  value.editorialRaw = serializeJson(value.editorial)
  assert.throws(
    () => validateWeeklyTaiwanWatchInputs(value, { requireApproval: false }),
    /必須寫本期具體衝突/u,
  )
})

test('事件後續每張都必須保留目前判斷與下一個公開檢查點', () => {
  const eventReviewFixture = () => {
    const value = fixture()
    value.editorial.scope_id = 'weekly_event_review'
    value.editorial.cover.headline = '奇鋐除息日上漲，一週卻跌 10.79%'
    value.editorial.cover.headline_subject = {
      event_id: 'event-a',
      stock_name: '奇鋐',
      stock_code: '3017',
      evidence_claim_ids: ['settlement'],
    }
    value.editorial.slots[0].evidence_claim_ids = ['settlement']
    value.editorial.slots = value.editorial.slots.map((slot, slotIndex) => ({
      ...slot,
      section: 'review',
      box_label: '消息之後',
      details: slot.details.map((detail, index) => index === slot.details.length - 1
        ? { ...detail, label: '目前判斷', text: `第 ${slotIndex + 1} 件事偏保守，先等下一個公開檢查點。` }
        : detail),
    }))
    value.editorialRaw = serializeJson(value.editorial)
    return value
  }

  assert.doesNotThrow(
    () => validateWeeklyTaiwanWatchInputs(eventReviewFixture(), { requireApproval: false }),
    'current weekly_event_review baseline 應通過',
  )

  const pending = eventReviewFixture()
  pending.feed.candidates[0].title = '台指期結算與奇鋐除息結果待公布'
  pending.feed.candidates[0].fact = '台指期與奇鋐 3017 除息結果尚待公布。'
  pending.feedRaw = serializeJson(pending.feed)
  pending.calendar = generateWeeklyTaiwanWatchCalendar(pending.feed, pending.feedRaw)
  pending.calendarRaw = serializeJson(pending.calendar)
  pending.editorial.calendar_sha256 = hashText(pending.calendarRaw)
  pending.editorial.slots[0].section = 'preview'
  pending.editorial.slots[0].box_label = '待驗收'
  pending.editorialRaw = serializeJson(pending.editorial)
  assert.doesNotThrow(
    () => validateWeeklyTaiwanWatchInputs(pending, { requireApproval: false }),
    '未發生事件應以 preview／待驗收保留在同一系列',
  )
  const pendingHtml = renderWeeklyTaiwanWatchHtml(
    buildWeeklyTaiwanWatch(pending, { requireApproval: false }),
    { reviewStatus: 'pending' },
  )
  assert.match(pendingHtml, /<span class="series-tag">待驗收 1\/1<\/span>/u)
  assert.match(pendingHtml, /<span class="series-tag">已發生 1\/3<\/span>/u)
  assert.match(pendingHtml, /<div class="watch-label">待驗收<\/div>/u)

  const pendingMisfiledAsReview = structuredClone(pending)
  pendingMisfiledAsReview.editorial.slots[0].section = 'review'
  pendingMisfiledAsReview.editorial.slots[0].box_label = '消息之後'
  pendingMisfiledAsReview.editorialRaw = serializeJson(pendingMisfiledAsReview.editorial)
  assert.throws(
    () => validateWeeklyTaiwanWatchInputs(pendingMisfiledAsReview, { requireApproval: false }),
    /必須 preview，不得混入消息之後/u,
  )

  const completedMisfiledAsPending = eventReviewFixture()
  completedMisfiledAsPending.editorial.slots[0].section = 'preview'
  completedMisfiledAsPending.editorial.slots[0].box_label = '待驗收'
  completedMisfiledAsPending.editorialRaw = serializeJson(completedMisfiledAsPending.editorial)
  assert.throws(
    () => validateWeeklyTaiwanWatchInputs(completedMisfiledAsPending, { requireApproval: false }),
    /section=preview 必須.*待公布/u,
  )

  const missingStance = eventReviewFixture()
  missingStance.editorial.slots[0].details.at(-1).label = '我現在怎麼看'
  missingStance.editorialRaw = serializeJson(missingStance.editorial)
  assert.throws(
    () => validateWeeklyTaiwanWatchInputs(missingStance, { requireApproval: false }),
    /必須恰有一列「目前判斷」/u,
  )

  const repeatedHeadline = eventReviewFixture()
  repeatedHeadline.editorial.slots[0].headline = '訂單創高，隔天大小型股走兩邊'
  repeatedHeadline.editorial.slots[0].watch = '訂單創高，隔天大小型股走兩邊。'
  repeatedHeadline.editorialRaw = serializeJson(repeatedHeadline.editorial)
  assert.throws(
    () => validateWeeklyTaiwanWatchInputs(repeatedHeadline, { requireApproval: false }),
    /watch 只是重述同卡 headline/u,
  )

  const redundantFirstPerson = eventReviewFixture()
  redundantFirstPerson.editorial.slots[0].details.at(-1).text = '我偏保守，先等下一個公開檢查點。'
  redundantFirstPerson.editorialRaw = serializeJson(redundantFirstPerson.editorial)
  assert.throws(
    () => validateWeeklyTaiwanWatchInputs(redundantFirstPerson, { requireApproval: false }),
    /圖卡不要重複自稱「我／我們」/u,
  )

  const embeddedFirstPerson = eventReviewFixture()
  embeddedFirstPerson.editorial.slots[0].details[0].text = '需求還在，這裡我看下一季營收。'
  embeddedFirstPerson.editorialRaw = serializeJson(embeddedFirstPerson.editorial)
  assert.throws(
    () => validateWeeklyTaiwanWatchInputs(embeddedFirstPerson, { requireApproval: false }),
    /圖卡不要重複自稱「我／我們」/u,
  )

  const footerFirstPerson = eventReviewFixture()
  footerFirstPerson.editorial.slots[0].footer_note = '我會再看下一份數據。'
  footerFirstPerson.editorialRaw = serializeJson(footerFirstPerson.editorial)
  assert.throws(
    () => validateWeeklyTaiwanWatchInputs(footerFirstPerson, { requireApproval: false }),
    /圖卡不要重複自稱「我／我們」/u,
  )

  const coverFirstPerson = eventReviewFixture()
  coverFirstPerson.editorial.cover.question = '我現在怎麼看這四件事公布後的股票與盤面反應？'
  coverFirstPerson.editorialRaw = serializeJson(coverFirstPerson.editorial)
  assert.throws(
    () => validateWeeklyTaiwanWatchInputs(coverFirstPerson, { requireApproval: false }),
    /圖卡封面要直接寫判斷/u,
  )

  for (const term of [
    '開獎', '對答案', '命中', '失準', '勝率', '說對', '說錯', '猜對', '全中',
    '戰績', '分數', '分母', '勝敗', '押對', '賭', '幾勝幾敗',
    '3 中', '３ 中', '3/5', '３／５', '3 比 2', '３ 比 ２', '3比2',
    '三比二', '九比三', '五分之三',
  ]) {
    const gamblingFrame = eventReviewFixture()
    gamblingFrame.editorial.slots[0].footer_note = `本次${term}，下週再看公開資料。`
    gamblingFrame.editorialRaw = serializeJson(gamblingFrame.editorial)
    assert.throws(
      () => validateWeeklyTaiwanWatchInputs(gamblingFrame, { requireApproval: false }),
      /不得用開獎、命中、勝率或其他輸贏框架/u,
      term,
    )
  }

  for (const copy of [
    '三家公司比去年多兩成，先看需求是否延續。',
    '營收比去年增加 20%，先看毛利率是否跟上。',
    '毛利率提高百分之三，先看需求能否延續。',
    '第 3 頁／共 5 頁只描述版面，不是成績。',
  ]) {
    const nonScoreCopy = eventReviewFixture()
    nonScoreCopy.editorial.slots[0].footer_note = copy
    nonScoreCopy.editorialRaw = serializeJson(nonScoreCopy.editorial)
    assert.doesNotThrow(
      () => validateWeeklyTaiwanWatchInputs(nonScoreCopy, { requireApproval: false }),
      copy,
    )
  }

  const coverGamblingFrame = eventReviewFixture()
  coverGamblingFrame.editorial.cover.question = '四件事開獎後，股票與整體市場接下來會怎麼反應？'
  coverGamblingFrame.editorialRaw = serializeJson(coverGamblingFrame.editorial)
  assert.throws(
    () => validateWeeklyTaiwanWatchInputs(coverGamblingFrame, { requireApproval: false }),
    /不得用開獎、命中、勝率或其他輸贏框架/u,
  )

  const missingReturnIndexClaim = eventReviewFixture()
  missingReturnIndexClaim.editorial.slots[0].evidence_claim_ids = ['settlement']
  missingReturnIndexClaim.editorial.slots[0].details[0].text = '一週比含息大盤少 9.53 個百分點。'
  missingReturnIndexClaim.editorialRaw = serializeJson(missingReturnIndexClaim.editorial)
  assert.throws(
    () => validateWeeklyTaiwanWatchInputs(missingReturnIndexClaim, { requireApproval: false }),
    /evidence_claim_ids 必須綁定對應的台股報酬指數來源/u,
  )

  const linkedReturnIndexClaim = eventReviewFixture()
  linkedReturnIndexClaim.feed.sources.push({
    source_id: 'finmind-index-taiex',
    kind: 'secondary',
    authority_id: null,
    publisher: 'FinMind',
    title: 'TAIEX 報酬指數 2026-08-14 至 2026-08-21',
    url: 'https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockTotalReturnIndex',
    published_or_updated_at: '2026-08-18',
    retrieved_at: '2026-08-18T11:00:00+08:00',
  })
  linkedReturnIndexClaim.feed.candidates[0].evidence_groups[0].source_ids.push('finmind-index-taiex')
  linkedReturnIndexClaim.feedRaw = serializeJson(linkedReturnIndexClaim.feed)
  linkedReturnIndexClaim.calendar = generateWeeklyTaiwanWatchCalendar(
    linkedReturnIndexClaim.feed,
    linkedReturnIndexClaim.feedRaw,
  )
  linkedReturnIndexClaim.calendarRaw = serializeJson(linkedReturnIndexClaim.calendar)
  linkedReturnIndexClaim.editorial.calendar_sha256 = hashText(linkedReturnIndexClaim.calendarRaw)
  linkedReturnIndexClaim.editorial.slots[0].evidence_claim_ids = ['settlement']
  linkedReturnIndexClaim.editorial.slots[0].details[0].text = '一週比含息大盤少 9.53 個百分點。'
  linkedReturnIndexClaim.editorial.slots.forEach((slot, index) => {
    slot.details.at(-1).text = `第 ${index + 1} 件事偏保守，先看下一個公開檢查點。`
  })
  linkedReturnIndexClaim.editorialRaw = serializeJson(linkedReturnIndexClaim.editorial)
  assert.doesNotThrow(
    () => validateWeeklyTaiwanWatchInputs(linkedReturnIndexClaim, { requireApproval: false }),
  )

  const bareRating = eventReviewFixture()
  bareRating.editorial.slots[0].details.at(-1).text = '中性偏保守。'
  bareRating.editorialRaw = serializeJson(bareRating.editorial)
  assert.throws(
    () => validateWeeklyTaiwanWatchInputs(bareRating, { requireApproval: false }),
    /不得只寫多空評級/u,
  )

  const decoratedBareRating = eventReviewFixture()
  decoratedBareRating.editorial.slots[0].details.at(-1).text = '整體偏多。'
  decoratedBareRating.editorialRaw = serializeJson(decoratedBareRating.editorial)
  assert.throws(
    () => validateWeeklyTaiwanWatchInputs(decoratedBareRating, { requireApproval: false }),
    /不得只寫多空評級/u,
  )

  const heroJudgment = eventReviewFixture()
  heroJudgment.editorial.slots[0].details.at(-1).hero = true
  heroJudgment.editorialRaw = serializeJson(heroJudgment.editorial)
  assert.throws(
    () => validateWeeklyTaiwanWatchInputs(heroJudgment, { requireApproval: false }),
    /必須使用同一字級，不得單獨設 hero/u,
  )

  const missingCheckpoint = eventReviewFixture()
  missingCheckpoint.editorial.slots[0].details.at(-1).text = '需求確實強，股價卻沒有反應。'
  missingCheckpoint.editorialRaw = serializeJson(missingCheckpoint.editorial)
  assert.throws(
    () => validateWeeklyTaiwanWatchInputs(missingCheckpoint, { requireApproval: false }),
    /必須有下一個公開檢查點/u,
  )
})
