// EP56「大小事後來呢」承接 EP54 預告三事件，只用封存原料。
// 2026-09-24 回溯修正；今天新增的核對不冒稱 9/18 已完成。
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { generateWeeklyTaiwanWatchCalendar, serializeJson } from '../../tools/lib/weekly-taiwan-watch.mjs';
import { cardDateLabel } from '../../tools/lib/episode-artifacts.mjs';

const dir = path.dirname(fileURLToPath(import.meta.url));
const hash = s => crypto.createHash('sha256').update(s).digest('hex');
const win = { start: '2026-09-14', end: '2026-09-18', timezone: 'Asia/Taipei' };
const verifiedAt = '2026-09-25T05:46:34+08:00';
const priorVerifiedAt = '2026-09-24T16:52:28+08:00';
const marketHistoryAt = '2026-09-18T08:48:26Z';
const researchDocAt = '2026-09-18T10:46:30Z';
const marketPackAt = '2026-09-18T20:44:09+08:00';
const citationLabels = {
  '臺灣證券交易所': '證交所',
  '證券櫃檯買賣中心': '櫃買中心',
  'Federal Reserve': '聯準會',
  'U.S. Bureau of Labor Statistics': '美國勞工統計局',
  'U.S. Department of the Treasury': '美國財政部',
  'Taiwan Semiconductor Manufacturing Company Limited': '台積電',
  '帆宣系統科技股份有限公司': '帆宣',
};
const source = (source_id, kind, authority_id, publisher, title, url, published_or_updated_at, retrieved_at = priorVerifiedAt) => ({
  source_id, kind, authority_id, publisher, citation_label: citationLabels[publisher] ?? publisher, title, url,
  published_or_updated_at, retrieved_at,
});
const sources = [
  source('mops-conferences-ep56', 'official', 'mops', '公開資訊觀測站',
    'EP56 9/18 封存法說公告：台積電 9/14 與奇鋐 9/16 場次及附件',
    'https://mopsov.twse.com.tw/mops/web/ajax_t100sb02_1', null, '2026-09-18T16:03:04+08:00'),
  source('moneylink-conferences-ep54', 'secondary', null, '富聯網',
    'EP54 封存法說日程：台積電 9/14、奇鋐 9/16',
    'https://www.moneylink.com.tw/TWStock/TWStockMarket.aspx?mainOptionType=2&optionType=6', null, '2026-09-11T13:37:57Z'),
  source('mops-avc-deck', 'official', 'mops', '公開資訊觀測站',
    '奇鋐 8/12 第二季簡報，仍為 9/16 論壇登記附件',
    'https://mopsov.twse.com.tw/nas/STR/301720260812M001.pdf', '2026-08-12', researchDocAt),
  source('mops-tsmc-deck', 'official', 'mops', '公開資訊觀測站',
    '台積電 7/16 簡報；9/14 瑞銀場公告引用已公開資訊',
    'https://mopsov.twse.com.tw/nas/STR/233020260716M001.pdf', '2026-07-16', researchDocAt),
  source('tsmc-q2-2026-transcript', 'official', 'tsmc', 'Taiwan Semiconductor Manufacturing Company Limited',
    '2026 Q2 法說逐字稿：全年資本支出 600–640 億美元，70–80% 投先進製程',
    'https://investor.tsmc.com/english/encrypt/files/encrypt_file/reports/2026-07/547d1696765e05ce3adb81c108ce1c8c1682b80c/TSMC%202Q26%20Transcript.pdf', '2026-07-16', verifiedAt),
  source('mops-uis-backlog-20260611', 'official', 'mops', '公開資訊觀測站',
    '漢唐 6/11 法說簡報：具名台積電廠期；1–5 月新接單 674.14 億、5 月底未認列 1939.37 億',
    'https://mopsov.twse.com.tw/nas/STR/240420260611M001.pdf', '2026-06-11', '2026-09-20T07:28:04+08:00'),
  source('mops-uis-backlog-20250619', 'official', 'mops', '公開資訊觀測站',
    '漢唐 2025 年 6/19 法說簡報：2025 年 1–5 月新接單 836.77 億、5 月底未認列 1322.66 億',
    'https://mopsov.twse.com.tw/nas/STR/240420250619M001.pdf', '2025-06-19', verifiedAt),
  source('finmind-fab-services-q2-2026', 'secondary', null, 'FinMind',
    '2026 Q2 財報漢唐營益率 19.96%，供第三季營益率比較',
    'https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockFinancialStatements&start_date=2026-06-30&end_date=2026-06-30', null, '2026-09-16T16:11:14+08:00'),
  source('twse-market-20260924', 'official', 'twse', '臺灣證券交易所',
    '證交所 9/24 收盤行情及漢唐近四季本益比 19.38 倍',
    'https://www.twse.com.tw/exchangeReport/MI_INDEX?response=json&date=20260924&type=ALLBUT0999', '2026-09-24', '2026-09-25T05:46:11+08:00'),
  ...['2026-09-11', '2026-09-14', '2026-09-16', '2026-09-17', '2026-09-18'].map(date =>
    source(`twse-close-${date.replaceAll('-', '')}`, 'official', 'twse', '臺灣證券交易所',
      `證交所 ${date} 收盤行情`,
      `https://www.twse.com.tw/exchangeReport/MI_INDEX?response=json&date=${date.replaceAll('-', '')}&type=ALLBUT0999`, date, marketHistoryAt)),
  source('twse-avc-20260924', 'official', 'twse', '臺灣證券交易所',
    '奇鋐 9/24 收盤 3555 元（月成交資訊）',
    'https://www.twse.com.tw/exchangeReport/STOCK_DAY?response=json&date=20260924&stockNo=3017', '2026-09-24'),
  source('twse-tsmc-20260924', 'official', 'twse', '臺灣證券交易所',
    '台積電 9/24 收盤 2475 元（月成交資訊）',
    'https://www.twse.com.tw/exchangeReport/STOCK_DAY?response=json&date=20260924&stockNo=2330', '2026-09-24'),
  source('twse-uis-20260924', 'official', 'twse', '臺灣證券交易所',
    '漢唐 9/24 收盤 1285 元（月成交資訊）',
    'https://www.twse.com.tw/exchangeReport/STOCK_DAY?response=json&date=20260924&stockNo=2404', '2026-09-24'),
  source('twse-holidays-2026', 'official', 'twse', '臺灣證券交易所',
    '115 年開休市日期：9/25 中秋節、9/28 教師節休市',
    'https://www.twse.com.tw/holidaySchedule/holidaySchedule?response=html', null),
  ...['2026-09-11', '2026-09-16', '2026-09-17', '2026-09-18'].map(date =>
    source(`tpex-close-${date.replaceAll('-', '')}`, 'official', 'tpex', '證券櫃檯買賣中心',
      `櫃買中心 ${date} 每日行情`,
      `https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes?date=${date.replaceAll('-', '%2F')}&response=json`, date, marketHistoryAt)),
  source('tpex-auras-20260924', 'official', 'tpex', '證券櫃檯買賣中心',
    '雙鴻 9/24 收盤 1710 元（每日行情）',
    'https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes?date=115/09/24&response=json', '2026-09-24'),
  ...['2026-09-14', '2026-09-16', '2026-09-18'].map(date =>
    source(`tpex-index-${date.replaceAll('-', '')}`, 'official', 'tpex', '證券櫃檯買賣中心',
      `櫃買中心 ${date} highlight 指數收盤`,
      `https://www.tpex.org.tw/www/zh-tw/afterTrading/highlight?date=${Number(date.slice(0, 4)) - 1911}/${date.slice(5, 7)}/${date.slice(8, 10)}&response=json`, date, marketPackAt)),
  source('fed-september-decision', 'official', 'federal-reserve', 'Federal Reserve',
    '2026-09-16 FOMC 決議：升息一碼',
    'https://www.federalreserve.gov/newsevents/pressreleases/monetary20260916a.htm', '2026-09-16'),
  source('bls-august-cpi', 'official', 'bls', 'U.S. Bureau of Labor Statistics',
    'EP56 事件帳封存八月 CPI 年增 3.40%、核心 2.45%',
    'https://api.bls.gov/publicAPI/v1/timeseries/data/', '2026-09-11'),
  source('treasury-yield-curve-ep56', 'official', 'us-treasury', 'U.S. Department of the Treasury',
    'EP56 事件帳封存十年債殖利率 9/16 5.01%、9/17 4.94%',
    'https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/2026/all?type=daily_treasury_yield_curve&field_tdr_date_value=2026&page&_format=csv', '2026-09-17'),
  source('kiplinger-fed-calendar-ep54', 'news', null, 'Kiplinger',
    'EP54 封存九月聯準會日期查證',
    'https://www.kiplinger.com/investing/when-is-the-next-fed-meeting', null, '2026-09-11T13:37:57Z'),
];
const events = [
  {
    event_id: 'avc-q3-guidance-20260916', event_type: 'single', market: 'taiwan', category: 'earnings',
    local_date: '2026-09-16', time_precision: 'date_only', milestones: [],
    title: '奇鋐論壇後的書面資料與股價',
    fact: '奇鋐（3017）九月十六日論壇仍用八月十二日簡報。以九月十一日收盤為基準，十八日奇鋐漲1.78%、雙鴻漲8.82%；到九月二十四日則為漲5.49%、漲25.74%。',
    entity_names: ['奇鋐', '雙鴻'], uncertainty: null,
    evidence_groups: [{ claim_id: 'avc-q3-guidance-20260916-date', source_ids: ['mops-conferences-ep56', 'moneylink-conferences-ep54', 'mops-avc-deck', 'twse-close-20260911', 'twse-close-20260916', 'twse-close-20260918', 'twse-avc-20260924', 'tpex-close-20260911', 'tpex-close-20260916', 'tpex-close-20260918', 'tpex-auras-20260924', 'twse-holidays-2026'] }],
  },
  {
    event_id: 'tsmc-ubs-20260914', event_type: 'single', market: 'taiwan', category: 'earnings',
    local_date: '2026-09-14', time_precision: 'date_only', milestones: [],
    title: '台積電建廠計畫，回頭檢驗廠務股',
    fact: '台積電九月十四日瑞銀場沿用舊簡報；七月法說提出未來數年在台灣建十三座先進製程與封裝廠。',
    entity_names: ['台積電'], uncertainty: null,
    evidence_groups: [{ claim_id: 'tsmc-ubs-20260914-date', source_ids: ['mops-conferences-ep56', 'moneylink-conferences-ep54', 'mops-tsmc-deck', 'tsmc-q2-2026-transcript', 'mops-uis-backlog-20260611', 'mops-uis-backlog-20250619', 'finmind-fab-services-q2-2026', 'twse-close-20260911', 'twse-market-20260924'] }],
  },
  {
    event_id: 'fomc-september-decision', event_type: 'single', market: 'global', category: 'policy',
    local_date: '2026-09-17', time_precision: 'exact',
    milestones: [{ label: '利率決議', starts_at: '2026-09-17T02:00:00+08:00' }],
    title: '聯準會決議後，利率壓力暫緩',
    fact: '八月 CPI 九月十一日公布，十四日加權跌0.70%、櫃買跌0.21%。聯準會十七日台北凌晨升息一碼；到十八日收盤，兩市以十六日收盤為基準累計收高。',
    entity_names: ['聯準會'], uncertainty: null,
    evidence_groups: [{ claim_id: 'fomc-september-dates', source_ids: ['fed-september-decision', 'bls-august-cpi', 'treasury-yield-curve-ep56', 'twse-close-20260914', 'twse-close-20260916', 'twse-close-20260918', 'tpex-index-20260914', 'tpex-index-20260916', 'tpex-index-20260918', 'kiplinger-fed-calendar-ep54'] }],
  },
];
const feed = {
  schema_version: 'weekly-taiwan-watch-feed/v1', episode: 'EP56', series: '每週台股大小事', window: win,
  export: { producer: 'calendar-contract/v1', mode: 'retrospective_correction', exported_at: verifiedAt, coverage: 'configured' },
  sources, candidates: events,
};
const feedRaw = serializeJson(feed);
const calendar = generateWeeklyTaiwanWatchCalendar(feed, feedRaw);
const calRaw = serializeJson(calendar);
const slot = (i, event_id, headline, watch, details, tone = 'light') => {
  const ev = events.find(e => e.event_id === event_id);
  return {
    role: 'review-' + i, event_id, evidence_claim_ids: [ev.evidence_groups[0].claim_id],
    section: 'review', box_label: '消息之後', date_label: cardDateLabel(ev.local_date),
    tone, headline, watch, details: details.map(([label, text]) => ({ label, text })),
  };
};
const editorial = {
  schema_version: 'weekly-taiwan-watch-editorial/v3', scope_id: 'weekly_event_review', episode: 'EP56', window: win,
  calendar_sha256: hash(calRaw),
  authored_from: 'EP54 公開預告三事件、EP56 封存 MOPS／市場資料與已錄口播；台積電法說逐字稿接產業地圖、2026 Q2 財報及漢唐工程研究，9/24 收盤價、休市日與本人降級裁示單獨補追。',
  cover: {
    kicker: '奇鋐、台積電、聯準會',
    headline: '奇鋐論壇後也漲，與雙鴻差距卻擴大',
    headline_subject: { event_id: 'avc-q3-guidance-20260916', stock_name: '奇鋐', stock_code: '3017', evidence_claim_ids: ['avc-q3-guidance-20260916-date'] },
    question: '論壇前漲幅差近六個百分點，到九月二十四日擴到二十個。為什麼兩檔同漲，距離還拉開？',
    scope: '回收上週三件預告；另補追至九月二十四日',
    date_range: cardDateLabel(win.start) + ' 至 ' + cardDateLabel(win.end),
    box_label: '先看時間順序', footer_left: '台灣事件 × 2',
    footer_right: '全球事件 × 1｜補追至 ' + cardDateLabel('2026-09-24'),
  },
  slots: [
    slot(1, 'avc-q3-guidance-20260916', '漲幅差從七個百分點擴到二十個',
      '論壇後兩檔都漲，雙鴻卻繼續拉開差距；奇鋐由主線候選降為觀察。',
      [['公開資料', '九月十六日論壇附件仍是八月十二日簡報。'], ['漲幅差', '十八日7.04個百分點；二十四日20.25個百分點。'], ['目前判斷', '差距擴大，奇鋐暫降觀察，等新的獲利展望。'], ['下一個檢查點', '二十九日再比兩檔；二十五、二十八日休市。']]),
    slot(2, 'tsmc-ubs-20260914', '漢唐廠期具名，法說前新單放緩',
      '漢唐現行台積電廠期具名；法說前的一到五月，全公司新接單約674億，比去年同期約837億少19%。',
      [['現行合約', '漢唐年報列台積電F20P3、F22P3、AP7P2。'], ['新單反差', '法說前1–5月新單674億，去年837億；在手1939億。'], ['目前判斷', '13座是多年建廠；新接單還得另看。'], ['下一個檢查點', '下次法說看新單；設備材料另追。']]),
    slot(3, 'fomc-september-decision', '升息後兩天，兩市累計收高',
      '通膨一升一降；十年債5.01%→4.94%，兩市到十八日累計都漲。',
      [['上期待驗', 'CPI 3.37%→3.40%；核心2.48%→2.45%。'], ['盤面反應', '十四日兩市跌；十六至十八日加權+2.90%、櫃買+3.37%。'], ['目前判斷', '利率壓力上週先鬆動，改看十年債走向。'], ['下一個檢查點', '九月二十五日再看殖利率是否續降。']], 'dark'),
  ],
  review: { status: 'pending', reviewers: [], approved_at: null },
};
for (const [name, data] of [['calendar-feed.json', feed], ['calendar.json', calendar], ['editorial.json', editorial]]) {
  fs.writeFileSync(path.join(dir, name), serializeJson(data));
}
console.log('EP56 weekly_event_review inputs generated; changed TSMC page pending re-review.');
