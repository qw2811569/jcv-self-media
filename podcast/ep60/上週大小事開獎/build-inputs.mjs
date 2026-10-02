// EP60「大小事後來呢」承接 EP58《每週台股大小事》預告三件事：連假後外資與載板、美國八月 PCE、
// 美國九月 ISM（附十月二日就業報告）。只用本目錄 raw/ 與 data/raw 封存原料；數字逐一回讀原件核過。
// 9/29、9/30 三大法人金額證交所事後有修訂（當晚 296.36 億、現行官方檔 308.57 億），卡面只用「約三百億」。
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { generateWeeklyTaiwanWatchCalendar, serializeJson } from '../../tools/lib/weekly-taiwan-watch.mjs';
import { cardDateLabel } from '../../tools/lib/episode-artifacts.mjs';

const dir = path.dirname(fileURLToPath(import.meta.url));
const hash = s => crypto.createHash('sha256').update(s).digest('hex');
const rawHash = name => hash(fs.readFileSync(path.join(dir, 'raw', name)));
const win = { start: '2026-09-29', end: '2026-10-02', timezone: 'Asia/Taipei' };
const boardAt = '2026-10-02T16:02:34+08:00';
const fetchedAt = '2026-10-02T20:45:00+08:00';
const cacheAt = '2026-10-02T18:52:00+08:00';

const citationLabels = { '臺灣證券交易所': '證交所', '證券櫃檯買賣中心': '櫃買中心' };
const source = (source_id, kind, authority_id, publisher, title, url, published_or_updated_at, retrieved_at, extra = {}) => ({
  source_id, kind, authority_id, publisher, citation_label: citationLabels[publisher] ?? publisher, title, url,
  published_or_updated_at, retrieved_at, ...extra,
});
const receipt = (raw_sha256) => ({ raw_sha256, retrieval_status: 'fetched', retrieval_note: null });
const sources = [
  source('twse-bfi82u-20260929-1002', 'official', 'twse', '臺灣證券交易所',
    '三大法人買賣金額：外資 9/29 賣超 625.8 億，9/30 至 10/2 買超 308.6、219.4、26.2 億',
    'https://www.twse.com.tw/rwd/zh/fund/BFI82U?type=day&dayDate=20260929&response=json', '2026-10-02', cacheAt,
    receipt(rawHash('twse-bfi82u-20260929.json'))),
  source('twse-t86-abf-20260929-1002', 'official', 'twse', '臺灣證券交易所',
    '個股三大法人：9/29 至 10/2 外資買超南電 4,093 張、欣興 5,404 張、景碩 4,229 張',
    'https://www.twse.com.tw/rwd/zh/fund/T86?date=20261002&selectType=ALLBUT0999&response=json', '2026-10-02', cacheAt,
    receipt(rawHash('twse-t86-20261002.json'))),
  source('twse-close-20261002', 'official', 'twse', '臺灣證券交易所',
    '收盤行情 9/24→10/2：南電 1240→1460、欣興 1185→1305、富世達 2530→2310、台達電 1910→1885',
    'https://www.twse.com.tw/exchangeReport/MI_INDEX?response=json&date=20261002&type=ALLBUT0999', '2026-10-02', boardAt,
    receipt('c31b468c3d4a8ef404ba8332d5c3a9bf649ae5278269a2db9f1331fd8c8d73f2')),
  source('tpex-close-20261002', 'official', 'tpex', '證券櫃檯買賣中心',
    '每日行情 9/24→10/2：雙鴻 1710→1505',
    'https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes?date=115/10/02&response=json', '2026-10-02', boardAt,
    receipt('70dfef8049b855093a61b3e114f7277e25b34bc94ae50579e79f5b28f7c682d6')),
  source('cna-insti-20260930', 'news', null, '中央社', '三大法人買超台股386.57億元（9/30 外資買超296.36億元）',
    'https://www.cna.com.tw/news/afe/202609300173.aspx', '2026-09-30', fetchedAt, receipt(rawHash('cna-insti-20260930.html'))),
  source('treasury-par-yield-2026', 'official', 'us-treasury', 'U.S. Department of the Treasury',
    'Daily Treasury Par Yield Curve Rates 2026：10 年期 9/25 5.17%、9/29 5.26%、9/30 5.29%、10/1 5.24%',
    'https://home.treasury.gov/resource-center/data-chart-center/interest-rates/TextView?type=daily_treasury_yield_curve&field_tdr_date_value=2026',
    '2026-10-01', fetchedAt, { ...receipt(rawHash('treasury-par-yield-2026.csv')), citation_label: '美國財政部' }),
  source('bea-pio-aug-2026', 'official', 'bea', 'U.S. Bureau of Economic Analysis',
    'Personal Income and Outlays, August 2026：PCE 物價月增 0.3%（7 月修正 0.1%）、核心 0.2%（7 月 0.1%）',
    'https://www.bea.gov/news/2026/personal-income-and-outlays-august-2026', '2026-09-30', fetchedAt,
    { ...receipt(rawHash('bea-pio-aug-2026.html')), citation_label: '美國經濟分析局' }),
  source('wichita-pce-aug-2026', 'secondary', null, 'Wichita Liberty', 'August 2026 PCE Inflation Report 轉述 BEA 數字',
    'https://www.wichitaliberty.org/economics/august-2026-pce-inflation-report/', '2026-09-30', fetchedAt,
    receipt(rawHash('wichita-pce-aug-2026.html'))),
  source('cna-insti-20261002', 'news', null, '中央社', '三大法人買超台股95.57億元（10/2）；指數連 2 日收盤新高',
    'https://www.cna.com.tw/news/afe/202610020167.aspx', '2026-10-02', fetchedAt, receipt(rawHash('cna-insti-20261002.html'))),
  source('ism-pmi-sep-2026', 'official', 'ism', 'Institute for Supply Management',
    'September 2026 Manufacturing PMI 54.5：新訂單 55.3（8 月 53.7）、物價 77.9（8 月 71.1）',
    'https://www.ismworld.org/supply-management-news-and-reports/reports/ism-pmi-reports/pmi/september/',
    '2026-10-01', fetchedAt, { ...receipt(rawHash('ism-pmi-sep-2026-ismworld.html')), citation_label: 'ISM' }),
  source('prnewswire-ism-sep-2026', 'secondary', null, 'PR Newswire', 'ISM 官方新聞稿：Manufacturing PMI at 54.5%; September 2026 ISM Manufacturing PMI Report',
    'https://www.prnewswire.com/news-releases/manufacturing-pmi-at-54-5-september-2026-ism-manufacturing-pmi-report-302894520.html',
    '2026-10-01', fetchedAt, receipt(rawHash('ism-pmi-sep-2026.html'))),
  source('fxstreet-ism-sep-2026', 'news', null, 'FXStreet', 'US ISM Manufacturing PMI fell to 54.5 in September',
    'https://www.fxstreet.com/news/us-ism-manufacturing-pmi-fell-to-545-in-september-202610011406', '2026-10-01', fetchedAt,
    receipt(rawHash('fxstreet-ism-sep-2026.html'))),
  // bls.gov 網頁對程式與瀏覽器自動化都回 403；改用白名單內的 BLS 官方 API（api.bls.gov）。
  // CES0000000001 非農就業人數：9 月 159,044 千、8 月 159,015 千、7 月 158,882 千、6 月 158,892 千 → +29k、+133k、−10k。
  source('bls-api-empsit-sep-2026', 'official', 'bls', 'U.S. Bureau of Labor Statistics',
    'BLS API CES0000000001／LNS14000000：9 月非農 +2.9 萬、失業率 4.2%（8 月 4.1%）；7 月 −1.0 萬、8 月 +13.3 萬',
    'https://api.bls.gov/publicAPI/v1/timeseries/data/', '2026-10-02', fetchedAt,
    { ...receipt(rawHash('bls-api-ces-lns-2026.json')), citation_label: '美國勞工統計局' }),
  source('cnbc-jobs-sep-2026', 'news', null, 'CNBC', 'Labor market faltered in September as jobs increased by just 29,000, unemployment rate rose to 4.2%',
    'https://www.cnbc.com/2026/10/02/jobs-report-september-2026.html', '2026-10-02', fetchedAt, receipt(rawHash('cnbc-jobs-sep-2026.html'))),
  source('twse-t187ap05-202608', 'official', 'twse', '臺灣證券交易所',
    '上市公司每月營收（資料年月 11508）：欣興 8 月 177.46 億／7 月 162.54 億、南電 53.53／54.40 億、景碩 48.10／45.49 億',
    'https://openapi.twse.com.tw/v1/opendata/t187ap05_L', '2026-10-02', fetchedAt, receipt(rawHash('twse-t187ap05-L.json'))),
  source('finmind-monthrevenue-abf', 'secondary', null, 'FinMind', '欣興、南電、景碩 2026 年 7、8 月營收（交叉核對證交所彙總表）',
    'https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockMonthRevenue', '2026-10-02', fetchedAt,
    receipt(rawHash('finmind-monthrevenue-abf-2026.json'))),
  source('fed-2pct-target', 'official', 'federal-reserve', 'Federal Reserve',
    'Why does the Federal Reserve aim for inflation of 2 percent over the longer run?（以 PCE 年增率衡量）',
    'https://www.federalreserve.gov/faqs/economy_14400.htm', null, fetchedAt,
    { ...receipt(rawHash('fed-2pct-target-faq.html')), citation_label: '聯準會' }),
  source('fed-fomc-calendar-2026', 'official', 'federal-reserve', 'Federal Reserve',
    '2026 FOMC Meetings：9 月 15–16 日會議；紀錄依慣例會後三週公布（推算美東 10/7、台北 10/8 凌晨）',
    'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm', null, fetchedAt,
    { ...receipt(rawHash('fed-fomc-calendar-2026.html')), citation_label: '聯準會' }),
  source('twse-fmtqik-20261001', 'official', 'twse', '臺灣證券交易所', '10/1 加權指數收 48,353.49 點，漲 413.36 點',
    'https://www.twse.com.tw/rwd/zh/afterTrading/FMTQIK?date=20261001&response=json', '2026-10-01', cacheAt,
    receipt(rawHash('twse-fmtqik-20261001.json'))),
];
const events = [
  {
    event_id: 'taiwan-reopen-20260929', event_type: 'single', market: 'taiwan', category: 'market_mechanics',
    local_date: '2026-09-29', local_date_end: '2026-09-30', time_precision: 'date_only', milestones: [],
    title: '連假後外資與載板',
    fact: '外資九月二十九日賣超六百多億，九月三十日起連三天買回；南電（8046）、欣興、景碩這週外資都買超。',
    entity_names: ['南電', '欣興', '景碩'], uncertainty: null,
    evidence_groups: [{ claim_id: 'taiwan-reopen-result', source_ids: ['twse-bfi82u-20260929-1002', 'twse-t86-abf-20260929-1002', 'twse-close-20261002', 'tpex-close-20261002', 'cna-insti-20260930', 'twse-t187ap05-202608', 'finmind-monthrevenue-abf'] }],
  },
  {
    event_id: 'us-pce-august-20260930', event_type: 'single', market: 'global', category: 'policy',
    local_date: '2026-09-30', time_precision: 'date_only', milestones: [],
    title: '美國八月 PCE 物價',
    fact: '八月 PCE 物價月增0.3%，七月修正後0.1%；核心月增0.2%，七月0.1%。十年期公債殖利率九月三十日收5.29%。',
    entity_names: ['PCE'], uncertainty: null,
    evidence_groups: [{ claim_id: 'us-pce-august-result', source_ids: ['bea-pio-aug-2026', 'wichita-pce-aug-2026', 'fed-2pct-target', 'treasury-par-yield-2026', 'twse-fmtqik-20261001', 'cna-insti-20261002'] }],
  },
  {
    event_id: 'us-ism-september-20261001', event_type: 'linked_cluster', market: 'global', category: 'policy',
    local_date: '2026-10-01', local_date_end: '2026-10-02', time_precision: 'date_only', milestones: [],
    title: '美國九月 ISM 與就業報告',
    fact: '九月 ISM 新訂單55.3、物價77.9，都高於八月；十月二日九月非農只增2.9萬人，失業率4.2%。',
    entity_names: ['ISM', '非農'], uncertainty: null,
    evidence_groups: [
      { claim_id: 'us-ism-september-result', source_ids: ['ism-pmi-sep-2026', 'prnewswire-ism-sep-2026', 'fxstreet-ism-sep-2026'] },
      { claim_id: 'us-jobs-september-result', source_ids: ['bls-api-empsit-sep-2026', 'cnbc-jobs-sep-2026', 'fed-fomc-calendar-2026'] },
    ],
  },
];
const feed = {
  schema_version: 'weekly-taiwan-watch-feed/v1', episode: 'EP60', series: '每週台股大小事', window: win,
  export: { producer: 'calendar-contract/v1', mode: 'machine_generated', exported_at: '2026-10-02T12:50:00Z', coverage: 'configured' },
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
    role: 'review-' + i, event_id, evidence_claim_ids: ev.evidence_groups.map(group => group.claim_id),
    section: 'review', box_label: '消息之後', date_label: dateLabel,
    tone, headline, watch, details: details.map(([label, text]) => ({ label, text })),
  };
};
const editorial = {
  schema_version: 'weekly-taiwan-watch-editorial/v3', scope_id: 'weekly_event_review', episode: 'EP60', window: win,
  calendar_sha256: hash(calRaw),
  authored_from: 'EP58 每週台股大小事三格預告；ep60/cowork/staged/event-review-verdicts.json 主筆研究判讀；證交所、櫃買中心、美國官方發布原件與第二來源本輪封存。',
  cover: {
    kicker: '外資、載板、美國物價與就業',
    headline: '利率壓在5%以上，南電一週漲近兩成',
    headline_subject: { event_id: 'taiwan-reopen-20260929', stock_name: '南電', stock_code: '8046', evidence_claim_ids: ['taiwan-reopen-result'] },
    question: '美國物價與製造業訂單都比八月熱，十年期衝到5.29%。外資只賣一天就連買三天，買了什麼？',
    scope: '股價比較：' + cardDateLabel('2026-09-24') + ' 至 ' + cardDateLabel('2026-10-02'),
    date_range: cardDateLabel(win.start) + ' 至 ' + cardDateLabel(win.end),
    box_label: '這週的取捨', footer_left: '台灣事件 × 1',
    footer_right: '全球事件 × 2｜收盤截至 ' + cardDateLabel('2026-10-02'),
  },
  slots: [
    slot(1, 'taiwan-reopen-20260929', '外資只賣一天，載板漲近兩成',
      '外資賣一天後連買三天，載板三家這週都獲外資買超；液冷卻往下走。',
      [['外資', '九月二十九日賣超625.8億，之後三天買回；四天合計仍賣超71.7億。'],
       ['三條線', '載板南電漲17.7%、欣興10.1%、景碩9.1%；液冷雙鴻跌12.0%；電源台達電跌1.3%。'],
       ['目前判斷', '三條線各走各的；利率只決定新錢放多少，不再一起升降級。'],
       ['下一個檢查點', '九月營收待公布；檢查線欣興170億、南電54億、景碩47億，十月十二日再核對。']]),
    slot(2, 'us-pce-august-20260930', '八月物價又加速，月增0.3%',
      '整體、核心都比七月快，聯準會降息更難；台股這次卻沒被打下去。',
      [['年增', '整體3.4%、核心3.0%，都還在聯準會目標2%之上。'],
       ['台股反應', '十年期收5.29%；隔天加權仍漲413點創新高。'],
       ['目前判斷', '利率高檔成常態；台股照獲利選股，載板漲、液冷跌。'],
       ['下一個檢查點', '美國九月CPI公布後，看物價是否再加速。']]),
    slot(3, 'us-ism-september-20261001', '訂單與賣價變熱，就業卻冷掉',
      '製造業新訂單與賣價都上升，就業卻突然冷掉；報告一出，美債殖利率回落。',
      [['製造業', '新訂單53.7升到55.3、賣價71.1跳到77.9；總指數54.5，略低於八月。'],
       ['就業', '預期增8.4萬，實際2.9萬；七、八月合計下修6萬人。'],
       ['目前判斷', '物價熱、就業冷，聯準會兩難；利率較可能留在高檔，往上衝的壓力減輕。'],
       ['下一個檢查點', '十月五日台股反應；十月八日凌晨聯準會九月會議紀錄。']], 'dark'),
  ],
  review: { status: 'pending', reviewers: [], approved_at: null },
};
for (const [name, data] of [['calendar-feed.json', feed], ['calendar.json', calendar], ['editorial.json', editorial]]) {
  fs.writeFileSync(path.join(dir, name), serializeJson(data));
}
console.log('EP60 weekly_event_review inputs generated; review pending.');
