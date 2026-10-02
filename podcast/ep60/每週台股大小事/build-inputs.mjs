// EP60《每週台股大小事》：預告 2026-10-05(Mon) 至 2026-10-08(Thu) 四個交易日（10-09 國慶補假）。
// 內容照 EP60 已錄第一段「下週要盯什麼」與第二段埋伏段：九月營收（載板三條線）、10-06 矽格與台星科法說、
// 10-08 凌晨聯準會九月會議紀錄、10-08 大立光法說。只用本目錄 raw/ 與 data/raw 封存原件；數字逐一回讀原件核過。
// 「最晚十二日出齊」不是法規字面（作業辦法只寫每月十日前），卡面改寫成可驗證的休市事實。
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { generateWeeklyTaiwanWatchCalendar, serializeJson } from '../../tools/lib/weekly-taiwan-watch.mjs';
import { cardDateLabel } from '../../tools/lib/episode-artifacts.mjs';

const dir = path.dirname(fileURLToPath(import.meta.url));
const hash = s => crypto.createHash('sha256').update(s).digest('hex');
const rawHash = name => hash(fs.readFileSync(path.join(dir, 'raw', name)));
const win = { start: '2026-10-05', end: '2026-10-08', timezone: 'Asia/Taipei' };
const boardAt = '2026-10-02T16:02:34+08:00';
const fetchedAt = '2026-10-02T20:45:00+08:00';
const mopsAt = '2026-10-01T18:32:20+08:00';
const holidayAt = '2026-09-25T15:05:59+08:00';
const lateAt = '2026-10-02T23:05:00+08:00';

const citationLabels = { '臺灣證券交易所': '證交所', '證券櫃檯買賣中心': '櫃買中心', '公開資訊觀測站': '公開資訊觀測站' };
const source = (source_id, kind, authority_id, publisher, title, url, published_or_updated_at, retrieved_at, extra = {}) => ({
  source_id, kind, authority_id, publisher, citation_label: citationLabels[publisher] ?? publisher, title, url,
  published_or_updated_at, retrieved_at, ...extra,
});
const receipt = (raw_sha256) => ({ raw_sha256, retrieval_status: 'fetched', retrieval_note: null });
const sources = [
  source('twse-holidays-2026', 'official', 'twse', '臺灣證券交易所',
    '115年市場開休市日期：2026-10-09 國慶日補假、2026-10-10 國慶日',
    'https://www.twse.com.tw/rwd/zh/holidaySchedule/holidaySchedule?response=json', null, holidayAt,
    receipt(rawHash('twse-holiday-schedule-2026.json'))),
  source('twse-reg-monthly-revenue', 'official', 'twse', '臺灣證券交易所',
    '上市公司資訊申報作業辦法第 3 條第 5 款：每月十日前申報上月份營業額',
    'https://twse-regulation.twse.com.tw/TW/law/DOC01_print.aspx?FLCODE=FL007250&FLNO=3', '2026-01-15', lateAt,
    receipt(rawHash('twse-reg-FL007250-art3.html'))),
  source('twse-t187ap05-202608', 'official', 'twse', '臺灣證券交易所',
    '上市公司每月營收（資料年月 11508）：欣興 8 月 177.46 億／7 月 162.54 億、南電 53.53／54.40 億、景碩 48.10／45.49 億；矽格 8 月年增 28.6%；大立光 8 月 50.12 億、年減 16.2%',
    'https://openapi.twse.com.tw/v1/opendata/t187ap05_L', '2026-10-02', fetchedAt, receipt(rawHash('twse-t187ap05-L.json'))),
  source('twse-close-20260924-1002', 'official', 'twse', '臺灣證券交易所',
    '收盤行情 9/24→10/2：南電 1240→1460、欣興 1185→1305、景碩 962→1050、矽格 243→257.5、大立光 6245→6290',
    'https://www.twse.com.tw/exchangeReport/MI_INDEX?response=json&date=20261002&type=ALLBUT0999', '2026-10-02', boardAt,
    receipt('c31b468c3d4a8ef404ba8332d5c3a9bf649ae5278269a2db9f1331fd8c8d73f2')),
  source('tpex-close-20260924-1002', 'official', 'tpex', '證券櫃檯買賣中心',
    '每日行情 9/24→10/2：台星科 183→188',
    'https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes?date=115/10/02&response=json', '2026-10-02', boardAt,
    receipt('70dfef8049b855093a61b3e114f7277e25b34bc94ae50579e79f5b28f7c682d6')),
  source('mops-conferences-sii-202610', 'official', 'mops', '公開資訊觀測站',
    '法人說明會一覽（上市，2026 年 10 月）：矽格 10/06 14:30 凱基證券聯合法說；大立光 10/08 14:30 線上法說，第三季營運報告及第四季展望',
    'https://mopsov.twse.com.tw/mops/web/ajax_t100sb02_1', '2026-10-01', mopsAt,
    receipt(rawHash('mops-conferences-sii-202610.html'))),
  source('mops-conferences-otc-202610', 'official', 'mops', '公開資訊觀測站',
    '法人說明會一覽（上櫃，2026 年 10 月）：台星科 10/06 14:30 凱基證券法人說明會',
    'https://mopsov.twse.com.tw/mops/web/ajax_t100sb02_1', '2026-10-01', mopsAt,
    receipt(rawHash('mops-conferences-otc-202610.html'))),
  source('finmind-monthrevenue-osat-largan', 'secondary', null, 'FinMind',
    '台星科 2026 年 4–8 月營收 490、484、434、421、402 百萬元，8 月年增 3.4%、第二季合計年增 20.3%；大立光 8 月 50.12 億（交叉核對證交所彙總表）',
    'https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockMonthRevenue', '2026-10-02', lateAt,
    receipt(rawHash('finmind-monthrevenue-3265-6257-3008.json'))),
  source('finmind-monthrevenue-abf', 'secondary', null, 'FinMind', '欣興、南電、景碩 2026 年 7、8 月營收（交叉核對證交所彙總表）',
    'https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockMonthRevenue', '2026-10-02', fetchedAt,
    receipt(rawHash('finmind-monthrevenue-abf-2026.json'))),
  source('sfipc-monthly-revenue-deadline', 'secondary', null, '財團法人證券投資人及期貨交易人保護中心',
    '從司法判決看財報不實案件的董監事責任 7：上市櫃及興櫃公司每月 10 日前需公告自結月營收資訊',
    'https://www.sfipc.org.tw/News_Content.aspx?n=7542&s=13189&sms=12324', '2025-10-07', lateAt,
    { ...receipt(rawHash('sfipc-monthly-revenue.html')), citation_label: '投保中心' }),
  source('cnbc-fed-decision-20260916', 'news', null, 'CNBC', 'Fed rate decision September 2026: Rates rise to 3.75%-4%（FOMC voted 12-0）',
    'https://www.cnbc.com/2026/09/16/fed-rate-decision-september-2026.html', '2026-09-16', lateAt,
    receipt(rawHash('cnbc-fed-decision-20260916.html'))),
  source('fed-fomc-calendar-2026', 'official', 'federal-reserve', 'Federal Reserve',
    '2026 FOMC Meetings：9 月 15–16 日會議；「minutes … are released three weeks after the date of the policy decision」',
    'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm', null, fetchedAt,
    { ...receipt(rawHash('fed-fomc-calendar-2026.html')), citation_label: '聯準會' }),
  source('fed-fomc-statement-20260916', 'official', 'federal-reserve', 'Federal Reserve',
    'FOMC statement 2026-09-16：raise the target range by 1/4 percentage point to 3-3/4 to 4 percent（12–0）',
    'https://www.federalreserve.gov/newsevents/pressreleases/monetary20260916a.htm', '2026-09-16', lateAt,
    { ...receipt(rawHash('fed-fomc-statement-20260916.html')), citation_label: '聯準會' }),
  source('fed-minutes-release-20260819', 'official', 'federal-reserve', 'Federal Reserve',
    'Minutes of the FOMC, July 28–29, 2026：August 19, 2026, For release at 2:00 p.m. EDT（決策後三週、美東下午兩點）',
    'https://www.federalreserve.gov/newsevents/pressreleases/monetary20260819a.htm', '2026-08-19', lateAt,
    { ...receipt(rawHash('fed-minutes-release-20260819.html')), citation_label: '聯準會' }),
  source('treasury-par-yield-2026', 'official', 'us-treasury', 'U.S. Department of the Treasury',
    'Daily Treasury Par Yield Curve Rates 2026：10 年期 9/29 5.26%、9/30 5.29%、10/1 5.24%',
    'https://home.treasury.gov/resource-center/data-chart-center/interest-rates/TextView?type=daily_treasury_yield_curve&field_tdr_date_value=2026',
    '2026-10-01', fetchedAt, { ...receipt(rawHash('treasury-par-yield-2026.csv')), citation_label: '美國財政部' }),
  source('bls-api-empsit-sep-2026', 'official', 'bls', 'U.S. Bureau of Labor Statistics',
    'BLS API CES0000000001／LNS14000000：9 月非農 +2.9 萬、失業率 4.2%',
    'https://api.bls.gov/publicAPI/v1/timeseries/data/', '2026-10-02', fetchedAt,
    { ...receipt(rawHash('bls-api-ces-lns-2026.json')), citation_label: '美國勞工統計局' }),
];
const events = [
  {
    event_id: 'tw-revenue-september-20261005', event_type: 'linked_cluster', market: 'taiwan', category: 'earnings',
    local_date: '2026-10-05', local_date_end: '2026-10-08', time_precision: 'date_only', milestones: [],
    title: '九月營收：載板三條檢查線',
    fact: '每月十日前申報上月營收；十月九、十日休市。欣興、南電、景碩以七、八月平均當檢查線。',
    entity_names: ['欣興', '南電', '景碩'], uncertainty: null,
    evidence_groups: [
      { claim_id: 'abf-revenue-lines', source_ids: ['twse-t187ap05-202608', 'twse-close-20260924-1002', 'finmind-monthrevenue-abf'] },
      { claim_id: 'revenue-deadline-holiday', source_ids: ['twse-reg-monthly-revenue', 'twse-holidays-2026', 'sfipc-monthly-revenue-deadline'] },
    ],
  },
  {
    event_id: 'tw-osat-conference-20261006', event_type: 'single', market: 'taiwan', category: 'earnings',
    local_date: '2026-10-06', time_precision: 'exact',
    milestones: [{ label: '矽格、台星科法說', starts_at: '2026-10-06T14:30:00+08:00' }],
    title: '矽格、台星科法說',
    fact: '矽格（6257）、台星科（3265）十月六日14:30出席凱基證券法說，在收盤後。',
    entity_names: ['矽格', '台星科'], uncertainty: null,
    evidence_groups: [{ claim_id: 'osat-conference', source_ids: ['mops-conferences-sii-202610', 'mops-conferences-otc-202610', 'finmind-monthrevenue-osat-largan', 'twse-t187ap05-202608', 'twse-close-20260924-1002', 'tpex-close-20260924-1002'] }],
  },
  {
    event_id: 'tw-largan-conference-20261008', event_type: 'single', market: 'taiwan', category: 'earnings',
    local_date: '2026-10-08', time_precision: 'exact',
    milestones: [{ label: '大立光法說', starts_at: '2026-10-08T14:30:00+08:00' }],
    title: '大立光法說',
    fact: '大立光（3008）十月八日14:30線上法說，報告第三季並說明第四季展望；八月營收年減16.2%。',
    entity_names: ['大立光'], uncertainty: null,
    evidence_groups: [{ claim_id: 'largan-conference', source_ids: ['mops-conferences-sii-202610', 'twse-t187ap05-202608', 'twse-holidays-2026', 'twse-close-20260924-1002', 'finmind-monthrevenue-osat-largan'] }],
  },
  {
    event_id: 'us-fomc-minutes-20261008', event_type: 'single', market: 'global', category: 'policy',
    local_date: '2026-10-08', time_precision: 'exact',
    milestones: [{ label: '聯準會九月會議紀錄', starts_at: '2026-10-08T02:00:00+08:00' }],
    title: '聯準會九月會議紀錄',
    fact: '聯準會九月十六日升息一碼到3.75%至4%；會議紀錄於決策後三週公布，台北時間十月八日凌晨。',
    entity_names: ['聯準會'], uncertainty: null,
    evidence_groups: [{ claim_id: 'fomc-minutes', source_ids: ['fed-fomc-calendar-2026', 'fed-minutes-release-20260819', 'fed-fomc-statement-20260916', 'cnbc-fed-decision-20260916', 'treasury-par-yield-2026', 'bls-api-empsit-sep-2026'] }],
  },
];
const feed = {
  schema_version: 'weekly-taiwan-watch-feed/v1', episode: 'EP60', series: '每週台股大小事', window: win,
  export: { producer: 'calendar-contract/v1', mode: 'machine_generated', exported_at: '2026-10-02T15:10:00Z', coverage: 'configured' },
  sources, candidates: events,
};
const feedRaw = serializeJson(feed);
const calendar = generateWeeklyTaiwanWatchCalendar(feed, feedRaw);
const calRaw = serializeJson(calendar);
const slot = (i, event_id, fields, details) => {
  const ev = events.find(e => e.event_id === event_id);
  const dateLabel = ev.local_date_end && ev.local_date_end !== ev.local_date
    ? cardDateLabel(ev.local_date) + ' 至 ' + cardDateLabel(ev.local_date_end)
    : cardDateLabel(ev.local_date);
  return {
    role: 'preview-' + i, event_id, evidence_claim_ids: ev.evidence_groups.map(group => group.claim_id),
    section: 'preview', box_label: '重點看什麼', date_label: dateLabel, ...fields,
    details: details.map(([label, text]) => ({ label, text })),
  };
};
const editorial = {
  schema_version: 'weekly-taiwan-watch-editorial/v3', scope_id: 'weekly_taiwan_watch', episode: 'EP60', window: win,
  calendar_sha256: hash(calRaw),
  authored_from: 'EP60 已錄第一段「下週要盯什麼」四件事與第二段埋伏段台星科判讀；不改已錄腳本。卡面去掉主持人第一人稱，判斷改寫成條件句。',
  cover: {
    kicker: '載板營收、三場法說、聯準會紀錄',
    headline: '每週台股大小事',
    question: '南電九月二十四日到十月二日漲近兩成，九月營收撐得住嗎？國慶連假前只剩四個交易日，三場法說都在收盤後。',
    scope: '國慶連假前四個交易日',
    date_range: cardDateLabel(win.start) + ' 至 ' + cardDateLabel(win.end),
    box_label: '本週判讀主軸', footer_left: '台灣事件 × 2',
    footer_right: '全球事件 × 1｜收盤截至 ' + cardDateLabel('2026-10-02'),
  },
  slots: [
    slot(1, 'tw-revenue-september-20261005', {
      time_label: '每月十日前申報', tone: 'light',
      headline: '載板九月營收守得住嗎？',
      watch: '南電、欣興、景碩從九月二十四日到十月二日漲17.7%、10.1%、9.1%；九月營收要撐住這段漲幅。',
      supporting_event_ids: [],
    }, [
      ['檢查線', '欣興170億、南電54億、景碩47億，是各自七、八月平均。'],
      ['站上', '站上檢查線又往上跳一階，代表漲價還在加速，股價才撐得住。'],
      ['跌破', '掉到線下、外資又連續賣，就轉保守。'],
      ['時間差', '九日、十日才公布的，要到十月十二日（週一）才反應。'],
    ]),
    slot(2, 'tw-osat-conference-20261006', {
      tone: 'light',
      headline: '三場法說，都排在收盤後',
      watch: '矽格、台星科十月六日，大立光十月八日，都是14:30；大立光那場遇連假，十月十二日才反應。',
      supporting_event_ids: ['tw-largan-conference-20261008'],
    }, [
      ['矽格', '九月二十四日到十月二日已漲6.0%，八月營收年增28.6%；沒講出新接單就不追。'],
      ['台星科', '第二季營收年增約兩成，但四到八月連四個月下滑，八月年增3.4%。'],
      ['大立光', '八月營收年減16.2%；看第四季展望有沒有止跌。'],
    ]),
    slot(3, 'us-fomc-minutes-20261008', {
      tone: 'dark',
      headline: '聯準會紀錄，還在談升息嗎？',
      watch: '九月十六日升息一碼後，十年期一度到5.29%；紀錄若還在討論升息，5.3%是警戒線。',
      supporting_event_ids: [],
    }, [
      ['公布時間', '美東十月七日下午兩點，台股十月八日開盤就反應。'],
      ['十年期', '九月三十日5.29%、十月一日5.24%。'],
      ['就業', '九月非農只增2.9萬人，失業率升到4.2%。'],
      ['台股連動', '十年期衝過5.3%、外資又連兩天賣，載板、被動元件的漲勢要重看。'],
    ]),
  ],
  review: { status: 'pending', reviewers: [], approved_at: null },
};
for (const s of editorial.slots) if (!s.supporting_event_ids.length) delete s.supporting_event_ids;
for (const [name, data] of [['calendar-feed.json', feed], ['calendar.json', calendar], ['editorial.json', editorial]]) {
  fs.writeFileSync(path.join(dir, name), serializeJson(data));
}
console.log('EP60 weekly_taiwan_watch inputs generated; review pending.');
