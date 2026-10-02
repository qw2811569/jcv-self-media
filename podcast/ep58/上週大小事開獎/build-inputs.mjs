// EP58「大小事後來呢」承接 EP56 預告三家公司（國巨、奇鋐、雙鴻香港法說），只用封存原料與本輪實抓休市表。
// 事件判斷取自 ep58/event-review-verdicts.json；9/28 休市依證交所休市表更正為 9/29 收盤再對。
// 未留抓取時間的新聞（經濟日報、sasugod）不進卡面來源，媒體說法不上卡。
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { generateWeeklyTaiwanWatchCalendar, serializeJson } from '../../tools/lib/weekly-taiwan-watch.mjs';
import { cardDateLabel } from '../../tools/lib/episode-artifacts.mjs';

const dir = path.dirname(fileURLToPath(import.meta.url));
const hash = s => crypto.createHash('sha256').update(s).digest('hex');
const win = { start: '2026-09-21', end: '2026-09-25', timezone: 'Asia/Taipei' };
// 本輪直接向證交所抓休市表的時間；raw 存在同目錄 twse-holiday-schedule.json。
const holidayFetchedAt = '2026-09-25T15:05:59+08:00';
const mopsSiiAt = '2026-09-25T13:17:01+08:00';
const mopsOtcAt = '2026-09-25T13:17:03+08:00';
// sector-board.postclose.json 的 fetched_at 未帶時區，與同批 MOPS（+08:00）同一輪封存。
const boardAt = '2026-09-25T13:16:47+08:00';
const priorBoardAt = '2026-09-18T16:02:26+08:00';
const holidayRaw = fs.readFileSync(path.join(dir, 'twse-holiday-schedule.json'));

const citationLabels = {
  '臺灣證券交易所': '證交所',
  '證券櫃檯買賣中心': '櫃買中心',
};
const source = (source_id, kind, authority_id, publisher, title, url, published_or_updated_at, retrieved_at, extra = {}) => ({
  source_id, kind, authority_id, publisher, citation_label: citationLabels[publisher] ?? publisher, title, url,
  published_or_updated_at, retrieved_at, ...extra,
});
// 第二參數只記 raw 出處供人查；schema 規定 fetched 的 retrieval_note 為 null。
const receipt = (raw_sha256, _provenance) => ({ raw_sha256, retrieval_status: 'fetched', retrieval_note: null });
const sources = [
  source('mops-conferences-sii-202609', 'official', 'mops', '公開資訊觀測站',
    'MOPS 2026-09 上市法說一覽：國巨 9/21、9/22–23 香港兩場皆掛 9/8 簡報；奇鋐 9/22–24 香港兩場掛 8/12 第二季簡報',
    'https://mopsov.twse.com.tw/mops/web/ajax_t100sb02_1', null, mopsSiiAt, { ...receipt('47b60656138b5b50a8352e2b0f422b867f2451503a89a3cf01fcaa3b23c1257c', 'ep58/editorial-intake-sources/postclose/mops-conferences-sii-202609.json raw_sha256'), citation_label: '公開資訊觀測站（上市）' }),
  source('mops-conferences-otc-202609', 'official', 'mops', '公開資訊觀測站',
    'MOPS 2026-09 上櫃法說一覽：雙鴻 9/23 09:00 香港美銀論壇，簡報 332420260818M001.pdf',
    'https://mopsov.twse.com.tw/mops/web/ajax_t100sb02_1', null, mopsOtcAt, { ...receipt('c542c9214de8f90e7b106a22b19797aba9e7bfdeeb6ca7654486879142f1f95f', 'ep58/editorial-intake-sources/postclose/mops-conferences-otc-202609.json raw_sha256'), citation_label: '公開資訊觀測站（上櫃）' }),
  source('twse-close-20260924', 'official', 'twse', '臺灣證券交易所',
    '證交所 9/18、9/24 收盤行情：國巨 550→580、奇鋐 3430→3555、健策 5525→6920',
    'https://www.twse.com.tw/exchangeReport/MI_INDEX?response=json&date=20260924&type=ALLBUT0999', '2026-09-24', boardAt, receipt('e8dafc437317a5a456c7ddf9e19dd63f3075f00d0dd17db5536e041784d4ff30', 'ep58 sector-board.postclose twse_quotes_end；9/18 基準 raw aed1f436')),
  source('tpex-close-20260924', 'official', 'tpex', '證券櫃檯買賣中心',
    '櫃買中心 9/18、9/24 每日行情：雙鴻 1480→1710',
    'https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes?date=115/09/24&response=json', '2026-09-24', boardAt, receipt('cdc77506d601b67f6b167b57e9182373d4460523a077750f81319d52c150deae', 'ep58 sector-board.postclose tpex_quotes_end；9/18 基準 raw 28c436ba')),
  source('twse-close-20260918', 'official', 'twse', '臺灣證券交易所',
    '證交所 9/11、9/18 收盤行情：奇鋐 3370→3430',
    'https://www.twse.com.tw/exchangeReport/MI_INDEX?response=json&date=20260918&type=ALLBUT0999', '2026-09-18', priorBoardAt, receipt('6b0bbe5904d51df59d7ecd74deebf204eee57bfa23aa224ebdc5ea0891561179', 'ep56 sector-board.postclose twse_quotes_end；9/11 基準 raw 88cb6e65')),
  source('tpex-close-20260918', 'official', 'tpex', '證券櫃檯買賣中心',
    '櫃買中心 9/11、9/18 每日行情：雙鴻 1360→1480',
    'https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes?date=115/09/18&response=json', '2026-09-18', priorBoardAt, receipt('60c06f4078983c5e251411a5698b926a0a7fa189cb170aaba9ba3612426c9995', 'ep56 sector-board.postclose tpex_quotes_end；9/11 基準 raw c13da677')),
  source('sasugod-2327-20260924', 'secondary', null, '股市神探', '國巨 2026-09-24 成交資料：收盤 580.00 元（轉錄證交所）',
    'https://report.sasugod.com/tw/2327', '2026-09-24', '2026-09-25T15:07:45+08:00',
    receipt('dc0e767797c6bc6f7144f34b5ff2ec683ce8a4167a73f341a02e8b65139ed5ea', 'raw/sasugod-2327.raw')),
  source('sasugod-3017-20260924', 'secondary', null, '股市神探', '奇鋐 2026-09-24 成交資料：收盤 3,555.00 元（轉錄證交所）',
    'https://report.sasugod.com/tw/3017', '2026-09-24', '2026-09-25T15:07:46+08:00',
    receipt('f5a1fe2931e5ac34207cf8923e20927c4d214ffc8fa996b1f813061082c8758c', 'raw/sasugod-3017.raw')),
  source('sasugod-3324-20260924', 'secondary', null, '股市神探', '雙鴻 2026-09-24 成交資料：收盤 1,710.00 元（轉錄櫃買中心）',
    'https://report.sasugod.com/tw/3324', '2026-09-24', '2026-09-25T15:07:48+08:00',
    receipt('1803e6502d8f02b05cfabc01a303c997a55a7fea4d646ffbaeb5b5a089d1e7b1', 'raw/sasugod-3324.raw')),
  // udn 9774992 為 2026-09-24 11:16 盤中新聞，不支持收盤數字，不列卡面交叉（Claude review-2）。
  {
    ...source('twse-holidays-2026', 'official', 'twse', '臺灣證券交易所',
      '115 年開休市日期：9/25 中秋節、9/28 教師節休市',
      'https://www.twse.com.tw/rwd/zh/holidaySchedule/holidaySchedule?response=json', null, holidayFetchedAt),
    ...receipt(hash(holidayRaw), '本輪實抓，存於同目錄 twse-holiday-schedule.json'),
  },
];
const events = [
  {
    event_id: 'yageo-hk-conference', event_type: 'single', market: 'taiwan', category: 'corporate_action',
    local_date: '2026-09-21', local_date_end: '2026-09-23', time_precision: 'date_only', milestones: [],
    title: '國巨香港兩場法說之後',
    fact: '國巨（2327）九月二十一日與二十二至二十三日在香港兩場論壇都掛九月八日簡報；九月十八日收550元，二十四日收580元。',
    entity_names: ['國巨'], uncertainty: null,
    evidence_groups: [{ claim_id: 'yageo-hk-conference-result', source_ids: ['mops-conferences-sii-202609', 'twse-close-20260924', 'sasugod-2327-20260924'] }],
  },
  {
    event_id: 'avc-hk-conference', event_type: 'single', market: 'taiwan', category: 'corporate_action',
    local_date: '2026-09-22', local_date_end: '2026-09-24', time_precision: 'date_only', milestones: [],
    title: '奇鋐香港連場法說之後',
    fact: '奇鋐（3017）九月二十二至二十四日赴香港兩場論壇，仍掛八月十二日第二季簡報。',
    entity_names: ['奇鋐'], uncertainty: null,
    evidence_groups: [{ claim_id: 'avc-hk-conference-result', source_ids: ['mops-conferences-sii-202609', 'twse-close-20260924', 'tpex-close-20260924', 'sasugod-3017-20260924'] }],
  },
  {
    event_id: 'auras-hk-conference', event_type: 'single', market: 'taiwan', category: 'corporate_action',
    local_date: '2026-09-23', time_precision: 'date_only', milestones: [],
    title: '雙鴻法說後，與奇鋐的差距',
    fact: '雙鴻（3324）九月二十三日香港論壇仍掛八月十八日簡報。',
    entity_names: ['雙鴻'], uncertainty: null,
    evidence_groups: [{ claim_id: 'auras-hk-conference-result', source_ids: ['mops-conferences-otc-202609', 'twse-close-20260918', 'tpex-close-20260918', 'twse-close-20260924', 'tpex-close-20260924', 'twse-holidays-2026', 'sasugod-3017-20260924', 'sasugod-3324-20260924'] }],
  },
];
const feed = {
  schema_version: 'weekly-taiwan-watch-feed/v1', episode: 'EP58', series: '每週台股大小事', window: win,
  // 重建既有卡片只改文案，不冒稱在事件窗後重新匯出了當週原料。
  export: { producer: 'calendar-contract/v1', mode: 'machine_generated', exported_at: '2026-09-25T13:18:15Z', coverage: 'configured' },
  sources, candidates: events,
};
const feedRaw = serializeJson(feed);
const calendar = generateWeeklyTaiwanWatchCalendar(feed, feedRaw);
const calRaw = serializeJson(calendar);
const slot = (i, event_id, headline, watch, details, tone = 'light') => {
  const ev = events.find(e => e.event_id === event_id);
  const dateLabel = ev.local_date_end && ev.local_date_end !== ev.local_date
    ? cardDateLabel(ev.local_date) + ' 至 ' + cardDateLabel(ev.local_date_end)
    : cardDateLabel(ev.local_date);
  return {
    role: 'review-' + i, event_id, evidence_claim_ids: [ev.evidence_groups[0].claim_id],
    section: 'review', box_label: '消息之後', date_label: dateLabel,
    tone, headline, watch, details: details.map(([label, text]) => ({ label, text })),
  };
};
const editorial = {
  schema_version: 'weekly-taiwan-watch-editorial/v3', scope_id: 'weekly_event_review', episode: 'EP58', window: win,
  calendar_sha256: hash(calRaw),
  authored_from: 'EP56 公開預告三事件；ep58/event-review-verdicts.json 的主持人判斷；MOPS 與兩市行情取 ep58／ep56 封存原料；休市表本輪實抓並把 9/28 更正為休市。',
  cover: {
    kicker: '國巨、奇鋐、雙鴻',
    headline: '奇鋐降回觀察，雙鴻也不追',
    headline_subject: { event_id: 'avc-hk-conference', stock_name: '奇鋐', stock_code: '3017', evidence_claim_ids: ['avc-hk-conference-result'] },
    question: '同樣做散熱，健策漲了兩成五，奇鋐不到半成。市場到底在買誰？',
    scope: '股價比較：' + cardDateLabel('2026-09-18') + ' 至 ' + cardDateLabel('2026-09-24'),
    date_range: cardDateLabel(win.start) + ' 至 ' + cardDateLabel(win.end),
    box_label: '這週的取捨', footer_left: '台灣事件 × 3',
    footer_right: '全球事件 × 0｜收盤截至 ' + cardDateLabel('2026-09-24'),
  },
  slots: [
    slot(1, 'yageo-hk-conference', '國巨漲5.45%，簡報仍是舊版',
      '市場先拿舊資料漲價；這筆錢買的是期待，還不是已公布的獲利。',
      [['先前掛檔', '同份九月八日簡報，九月十一日新北、十六日台北論壇就已掛出。'], ['目前判斷', '被動元件暫不升級；股價先漲，第三季毛利率才是下一關。'], ['下一個檢查點', '十月看九月營收；第三季財報再核對報價與產品組合。']]),
    slot(2, 'avc-hk-conference', '奇鋐先降觀察，雙鴻漲幅領先',
      '兩場法說後，雙鴻與奇鋐自九月十一日起的漲幅差距，從7.04擴到20.25個百分點。',
      [['上週條件', '差距沒縮就降級；這週擴大，所以奇鋐降回觀察。'], ['目前判斷', '獲利改善判斷暫留；第三季毛利率低於30%，或伺服器占比下修，就撤回。'], ['下一個檢查點', '九月二十九日再比一次，差距縮回10個百分點內才重評。']]),
    slot(3, 'auras-hk-conference', '雙鴻有買盤，現在仍不追',
      '九月十八日至二十四日，健策漲25.25%、雙鴻漲15.54%、奇鋐漲3.64%；同層各漲各的。',
      [['先前掛檔', '九月十六日台北論壇已掛同份八月十八日簡報。'], ['目前判斷', '第三季獲利還沒公布；這波先不追雙鴻。'], ['下一個檢查點', '第三季財報核對毛利率與產品組合，再決定要不要追。']], 'dark'),
  ],
  review: { status: 'pending', reviewers: [], approved_at: null },
};
for (const [name, data] of [['calendar-feed.json', feed], ['calendar.json', calendar], ['editorial.json', editorial]]) {
  fs.writeFileSync(path.join(dir, name), serializeJson(data));
}
console.log('EP58 weekly_event_review inputs generated; review pending.');
