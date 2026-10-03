// 每週台股大小事的合成輸入 factory（從 weekly-taiwan-watch.test.mjs 抽出，單元測試與上一個週五的
// 公開入口 witness 共用同一份；不讀本機未版控的集數資料）。
import { generateWeeklyTaiwanWatchCalendar, hashText, serializeJson } from './weekly-taiwan-watch.mjs'

export const ROLES = ['lead-event', 'event-2', 'event-3', 'event-4-close']

export function fixture() {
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

export function fixtureForEpisode(episode) {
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

export function eventReviewFixture(episode) {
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
