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
// 2026-10-03 本人選「改用最新資料，從今天預測」：後來呢延到 2026-10-02(Fri) 收盤，預測日 2026-10-03。
const win = { start: '2026-09-21', end: '2026-10-02', timezone: 'Asia/Taipei' };
// 本輪直接向證交所抓休市表的時間；raw 存在同目錄 twse-holiday-schedule.json。
const holidayFetchedAt = '2026-09-25T15:05:59+08:00';
const mopsSiiAt = '2026-09-25T13:17:01+08:00';
const mopsOtcAt = '2026-09-25T13:17:03+08:00';
// sector-board.postclose.json 的 fetched_at 未帶時區，與同批 MOPS（+08:00）同一輪封存。
const boardAt = '2026-09-25T13:16:47+08:00';
const priorBoardAt = '2026-09-18T16:02:26+08:00';
const holidayRaw = fs.readFileSync(path.join(dir, 'twse-holiday-schedule.json'));
// 2026-10-03 改稿（本人：觀點太保守）：補兩組窗內已公布的官方數字。
// 三大法人 T86 是事件窗後才補抓的原件（發布日 9/21–9/24 在窗內），所以 feed 改走 retrospective_correction（EP56 前例）。
// 八月營收取 ep58 研究階段 2026-09-25 13:29 已封存的 TWSE／TPEx opendata（candidate-financials.json）。
const t86 = {
  '2026-09-21': '2026-10-03T15:26:34+08:00', '2026-09-22': '2026-10-03T15:26:38+08:00',
  '2026-09-23': '2026-10-03T15:26:42+08:00', '2026-09-24': '2026-10-03T15:26:45+08:00',
};
const t86Raw = date => fs.readFileSync(path.join(dir, 'raw', `twse-t86-${date.replaceAll('-', '')}.json`));
// 營收收據指原始 API 封存（candidate-financials.json 的 source_receipts），不借整理檔的 hash（Codex 卡審 R1 P1）。
const twseRevenueRel = '../../data/raw/1433847c51bcf84d9c3400d2f775cad6f393b6d85ab6d965b39518261fc45953.json';
const tpexRevenueRel = '../../data/raw/f293330ebb58898bb27877758212fefe0359d8a62e37cbbc8e897bb0059a1f33.json';
const twseRevenueRaw = fs.readFileSync(path.join(dir, twseRevenueRel));
const tpexRevenueRaw = fs.readFileSync(path.join(dir, tpexRevenueRel));
const revenueAt = '2026-09-25T13:29:36+08:00';
// FinMind 國巨四天逐日法人（10/3 補抓），與 T86 四天逐日相同，作四日合計的第二來源。
const finmindForeignRaw = fs.readFileSync(path.join(dir, 'raw', 'finmind-institutional-2327-20260921-20260924.json'));
const finmindForeignAt = '2026-10-03T16:56:33+08:00';
// 2026-10-04 三把尺＋四因子版補近一年本益比與法說新聞（最後一份 00:58:20 抓）；R7 同業改用課程 9/16 封存原件，export 時間不必再往後。
const correctedAt = '2026-10-04T00:59:00+08:00';
// 前瞻版新增原件：官方股價／本益比（10/3 抓）、官方季報（9/25 封存）、FinMind 第二源（10/3 抓）。
const fwd = name => fs.readFileSync(path.join(dir, 'raw', 'forward-20261003', name));
const dataRaw = rel => fs.readFileSync(path.join(dir, '../../data/raw', rel));
const fwdAt = { stockday: '2026-10-03T22:49:50+08:00', bwibbu: '2026-10-03T22:49:55+08:00', tpex: '2026-10-03T22:50:05+08:00', finmind: '2026-10-03T22:48:15+08:00' };
const mopsAt = '2026-09-25T13:29:36+08:00';
const mopsIncome = {
  '2327': ['5e767cf6e9482661b663e1b40dc8182365cbdf3aa7f3967ed9f3ebd7033d065a', '國巨'],
  '3017': ['a6827e3ff51694350bcd9efe65fbd93d41041d45b55e9ee68ed4bf3f2bb42992', '奇鋐'],
  '3324': ['ce9283c0fb6f114322fcf8b2f5bde677c13e76982eeb3e8bdfbea613ceaafcb3', '雙鴻'],
  '3653': ['40da570564641dd4735b132e54219686c09f2991c94c71cf1aa3ca1cf4dcf15a', '健策'],
};

// 近一年本益比：逐月原件依月份串接；中位數由 raw/forward-20261003/framework-20261004.py 算（與官方逐日同值）。
const peMonthList = ['202510', '202511', '202512', '202601', '202602', '202603', '202604', '202605', '202606', '202607', '202608', '202609', '202610'];
const peMonths = prefix => Buffer.concat(peMonthList.map(ym => fwd(`pe-1y/${prefix}-${ym}.json`)));
const peMedian = { '2327': '28.16', '3017': '40.89', '3324': '36.62', '3653': '94.23' };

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
  ...Object.entries(t86).map(([date, at]) => source(`twse-t86-${date.replaceAll('-', '')}`, 'official', 'twse', '臺灣證券交易所',
    `證交所三大法人買賣超日報 ${date}：國巨 2327 外陸資買賣超（不含外資自營商）`,
    `https://www.twse.com.tw/rwd/zh/fund/T86?date=${date.replaceAll('-', '')}&selectType=ALLBUT0999&response=json`, date, at,
    receipt(hash(t86Raw(date)), `raw/twse-t86-${date.replaceAll('-', '')}.json`))),
  source('twse-revenue-202608', 'official', 'twse', '臺灣證券交易所',
    '上市公司每月營業收入彙總（2026 年 8 月）：奇鋐單月年增 54.34%、前八月累計年增 76.10%；健策單月年增 90.90%',
    'https://openapi.twse.com.tw/v1/opendata/t187ap05_L', '2026-09-17', revenueAt,
    receipt(hash(twseRevenueRaw), 'podcast/data/raw/1433847c….json（twse_opendata_t187ap05_L 原始回應）')),
  source('tpex-revenue-202608', 'official', 'tpex', '證券櫃檯買賣中心',
    '上櫃公司每月營業收入彙總（2026 年 8 月）：雙鴻單月年增 67.18%',
    'https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap05_O', '2026-09-17', revenueAt,
    receipt(hash(tpexRevenueRaw), 'podcast/data/raw/f293330e….json（tpex_openapi_mopsfin_t187ap05_O 原始回應）')),
  source('finmind-institutional-2327-20260921-20260924', 'secondary', null, 'FinMind',
    'FinMind 國巨 2327 三大法人逐日買賣：2026-09-21 至 2026-09-24 外資淨買 +1,155,616／+7,871,240／−5,206,226／+2,132,480 股',
    'https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockInstitutionalInvestorsBuySell&data_id=2327&start_date=2026-09-21&end_date=2026-09-24',
    '2026-09-24', finmindForeignAt, receipt(hash(finmindForeignRaw), 'raw/finmind-institutional-2327-20260921-20260924.json')),
  source('sasugod-2327-institutional-20260924', 'secondary', null, '股市神探', '國巨 2026-09-24 外資買賣超 +2,132 張（轉錄證交所三大法人）',
    'https://report.sasugod.com/tw/2327', '2026-09-24', '2026-09-25T15:07:45+08:00',
    receipt('dc0e767797c6bc6f7144f34b5ff2ec683ce8a4167a73f341a02e8b65139ed5ea', 'raw/sasugod-2327.raw 法人欄')),
  source('sasugod-3017-revenue-202608', 'secondary', null, '股市神探', '奇鋐 2026 年 8 月營收 194.81 億元、年增 54.3%、今年累計年增 76.1%',
    'https://report.sasugod.com/tw/3017', '2026-09-21', '2026-09-25T15:07:46+08:00',
    receipt('f5a1fe2931e5ac34207cf8923e20927c4d214ffc8fa996b1f813061082c8758c', 'raw/sasugod-3017.raw 營收欄')),
  source('sasugod-3324-revenue-202608', 'secondary', null, '股市神探', '雙鴻 2026 年 8 月營收 31.41 億元、年增 67.2%、今年累計年增 81.0%',
    'https://report.sasugod.com/tw/3324', '2026-09-21', '2026-09-25T15:07:48+08:00',
    receipt('1803e6502d8f02b05cfabc01a303c997a55a7fea4d646ffbaeb5b5a089d1e7b1', 'raw/sasugod-3324.raw 營收欄')),
  ...[['2327', '202607', '2026-07-30', '國巨 2026-07-01 收 1,140 元、07-30 收 456.5 元'], ['2327', '202608', '2026-08-07', '國巨 2026-08-07 收 540 元'],
    ['2327', '202610', '2026-10-02', '國巨 2026-10-02 收 626 元'], ['3017', '202610', '2026-10-02', '奇鋐 2026-10-02 收 3,440 元'],
    ['3653', '202610', '2026-10-02', '健策 2026-10-02 收 6,800 元']].map(([sid, ym, pub, title]) =>
    source(`twse-stockday-${sid}-${ym}`, 'official', 'twse', '臺灣證券交易所', `證交所個股日成交：${title}`,
      `https://www.twse.com.tw/rwd/zh/afterTrading/STOCK_DAY?date=${ym}01&stockNo=${sid}&response=json`, pub, fwdAt.stockday,
      receipt(hash(fwd(`twse-stockday-${sid}-${ym}.json`)), `raw/forward-20261003/twse-stockday-${sid}-${ym}.json`))),
  source('tpex-tradingstock-3324-202610', 'official', 'tpex', '證券櫃檯買賣中心', '櫃買個股日成交：雙鴻 2026-10-02 收 1,505 元',
    'https://www.tpex.org.tw/www/zh-tw/afterTrading/tradingStock?code=3324&date=2026%2F10%2F01&response=json', '2026-10-02', fwdAt.tpex,
    receipt(hash(fwd('tpex-tradingstock-3324-202610.json')), 'raw/forward-20261003/tpex-tradingstock-3324-202610.json')),
  source('twse-bwibbu-20261002', 'official', 'twse', '臺灣證券交易所', '證交所個股本益比 2026-10-02：國巨 42.15、奇鋐 45.85、健策 153.46 倍',
    'https://www.twse.com.tw/rwd/zh/afterTrading/BWIBBU_d?date=20261002&selectType=ALL&response=json', '2026-10-02', fwdAt.bwibbu,
    receipt(hash(fwd('twse-bwibbu-20261002.json')), 'raw/forward-20261003/twse-bwibbu-20261002.json')),
  source('tpex-pe-20261002', 'official', 'tpex', '證券櫃檯買賣中心', '櫃買個股本益比 2026-10-02：雙鴻 34.71 倍',
    'https://www.tpex.org.tw/www/zh-tw/afterTrading/peQryDate?date=2026%2F10%2F02&response=json', '2026-10-02', fwdAt.tpex,
    receipt(hash(fwd('tpex-pe-20261002.json')), 'raw/forward-20261003/tpex-pe-20261002.json')),
  ...Object.entries(mopsIncome).map(([sid, [sha, name]]) => source(`mops-income-${sid}-202602`, 'official', 'mops', '公開資訊觀測站',
    `MOPS 綜合損益表 115 年第 2 季：${name}單季與上半年累計（第一季＝累計減第二季）`,
    'https://mopsov.twse.com.tw/mops/web/ajax_t164sb04', null, mopsAt, receipt(hash(dataRaw(`${sha}.json`)), `podcast/data/raw/${sha}.json`))),
  ...['2327', '3017', '3653', '3324'].map(sid => source(`finmind-price-${sid}`, 'secondary', null, 'FinMind',
    `FinMind TaiwanStockPrice ${sid} 2025-10-01 至 2026-10-02 日收盤`,
    `https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockPrice&data_id=${sid}&start_date=2025-10-01&end_date=2026-10-02`, '2026-10-02', fwdAt.finmind,
    receipt(hash(fwd(`finmind-TaiwanStockPrice-${sid}-2025-10-01-2026-10-02.json`)), `raw/forward-20261003/finmind-TaiwanStockPrice-${sid}-2025-10-01-2026-10-02.json`))),
  // 健策 2026-09-29 15:57:43 公告八月自結（截點前已公開，前一版漏讀；Codex 卡審 R3）。
  source('mops-3653-self-20260929', 'official', 'mops', '公開資訊觀測站', '健策重大訊息：八月自結歸屬母公司淨利 1,078.99 百萬元、年增 101%，每股盈餘 7.35 元（合併自結、未核閱）',
    'https://mopsov.twse.com.tw/mops/web/ajax_t05st01', '2026-09-29', '2026-10-03T23:55:49+08:00',
    receipt(hash(fwd('sources/mops-3653-self-20260929.html')), 'raw/forward-20261003/sources/mops-3653-self-20260929.html（POST，request 見同名 receipt）')),
  source('moneylink-3653-self-20260929', 'news', null, '富聯網', '《電零組》健策自結8月每股盈餘7.35元（2026-09-29 16:21）',
    'https://ww2.money-link.com.tw/RealtimeNews/NewsContent.aspx?PU=0010&SN=6315058001', '2026-09-29', '2026-10-04T00:28:19+08:00',
    receipt(hash(fwd('sources/moneylink-3653-self-20260929.html')), 'raw/forward-20261003/sources/moneylink-3653-self-20260929.html')),
  source('twse-fmtqik-202610', 'official', 'twse', '臺灣證券交易所', '證交所每日市場成交資訊：加權股價指數 2026-10-02 收 48,475.74 點',
    'https://www.twse.com.tw/rwd/zh/afterTrading/FMTQIK?date=20261001&response=json', '2026-10-02', '2026-10-04T00:28:21+08:00',
    receipt(hash(fwd('twse-fmtqik-202610.json')), 'raw/forward-20261003/twse-fmtqik-202610.json')),
  source('finmind-price-taiex', 'secondary', null, 'FinMind', 'FinMind TaiwanStockPrice TAIEX 2026-09-24 至 2026-10-02 收盤',
    'https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockPrice&data_id=TAIEX&start_date=2026-09-24&end_date=2026-10-02', '2026-10-02', '2026-10-04T00:28:23+08:00',
    receipt(hash(fwd('finmind-TaiwanStockPrice-TAIEX-2026-09-24-2026-10-02.json')), 'raw/forward-20261003/finmind-TaiwanStockPrice-TAIEX-2026-09-24-2026-10-02.json')),
  // 2026-10-04 本人：「用估值三把尺跟上漲四因子判斷」，課程做法只抓近一年、用法說會／公司指引推未來四季。
  // 近一年本益比：官方逐月原件 13 個檔串接後算一個 hash；FinMind 同期逐日 242 天與官方逐日完全相同。
  ...['2327', '3017', '3653'].map(sid => source(`twse-pe-1y-${sid}`, 'official', 'twse', '臺灣證券交易所',
    `證交所個股本益比 ${sid} 2025-10-02 至 2026-10-02 逐日（BWIBBU 逐月 13 檔）：近一年中位數 ${peMedian[sid]} 倍`,
    `https://www.twse.com.tw/rwd/zh/afterTrading/BWIBBU?date=20261001&stockNo=${sid}&response=json`, '2026-10-02', '2026-10-04T00:56:09+08:00',
    receipt(hash(peMonths(`twse-bwibbu-${sid}`)), `raw/forward-20261003/pe-1y/twse-bwibbu-${sid}-YYYYMM.json（202510–202610 依月份串接）`))),
  source('tpex-pe-1y-3324', 'official', 'tpex', '證券櫃檯買賣中心',
    `櫃買個股本益比 3324 2025-10-02 至 2026-10-02 逐日（peQryStock 逐月 13 檔）：近一年中位數 ${peMedian['3324']} 倍`,
    'https://www.tpex.org.tw/www/zh-tw/afterTrading/peQryStock?code=3324&date=2026%2F10%2F01&response=json', '2026-10-02', '2026-10-04T00:56:48+08:00',
    receipt(hash(peMonths('tpex-peqrystock-3324')), 'raw/forward-20261003/pe-1y/tpex-peqrystock-3324-YYYYMM.json（202510–202610 依月份串接）')),
  ...['2327', '3017', '3324', '3653'].map(sid => source(`finmind-per-1y-${sid}`, 'secondary', null, 'FinMind',
    `FinMind TaiwanStockPER ${sid} 2025-10-02 至 2026-10-02 逐日本益比（242 天，與官方逐日相同）`,
    `https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockPER&data_id=${sid}&start_date=2025-10-02&end_date=2026-10-02`, '2026-10-02', '2026-10-04T00:58:20+08:00',
    receipt(hash(fwd(`finmind-TaiwanStockPER-${sid}-2025-10-02-2026-10-02.json`)), `raw/forward-20261003/finmind-TaiwanStockPER-${sid}-2025-10-02-2026-10-02.json`))),
  source('cnyes-3017-20260812', 'news', null, '鉅亨網', '奇鋐法說：ASIC水冷第四季大批量生產、下半年優於上半年；Q2毛利率32.57%季增2.8個百分點、稅後純益95.67億季增20.86%（2026-08-12 18:17）',
    'https://news.cnyes.com/news/id/6573281', '2026-08-12', '2026-10-04T00:57:07+08:00',
    receipt(hash(fwd('sources/news/cnyes-6573281-avc-guidance-20260812.html')), 'raw/forward-20261003/sources/news/cnyes-6573281-avc-guidance-20260812.html')),
  source('moneydj-3324-20260810', 'news', null, 'MoneyDJ', '雙鴻Q2稅後淨利9.69億元、季減16.76%，毛利率28.42%（2026-08-10 09:07）',
    'https://www.moneydj.com/kmdj/news/newsviewer.aspx?a=8e944a55-222c-49a5-8a0f-ec57edacd4b1', '2026-08-10', '2026-10-04T00:57:44+08:00',
    receipt(hash(fwd('sources/news/moneydj-avc-q2-20260810.html')), 'raw/forward-20261003/sources/news/moneydj-avc-q2-20260810.html')),
  source('moneydj-3324-20260901', 'news', null, 'MoneyDJ', '雙鴻：第三季營收估季增15%至20%、全年年增70%以上（公司 2026-09-01 表示）',
    'https://www.moneydj.com/kmdj/news/newsviewer.aspx?a=ca385276-a12e-4d9c-8140-7ac3661d3214', '2026-09-01', '2026-10-04T00:50:42+08:00',
    receipt(hash(fwd('sources/news/moneydj-avc-outlook-20260901.html')), 'raw/forward-20261003/sources/news/moneydj-avc-outlook-20260901.html')),
  source('moneydj-3324-20260918', 'news', null, 'MoneyDJ', '雙鴻：ASIC產品第四季起貢獻，看好第四季為今年營運高峰（2026-09-18 12:27）',
    'https://www.moneydj.com/kmdj/news/newsviewer.aspx?a=c6193c79-470b-4b92-a3aa-9311ed084d10', '2026-09-18', '2026-10-04T00:50:42+08:00',
    receipt(hash(fwd('sources/news/moneydj-avc-asic-20260918.html')), 'raw/forward-20261003/sources/news/moneydj-avc-asic-20260918.html')),
  source('cnyes-3653-20260921', 'news', null, '鉅亨網', '健策：公司指引第三季營收季增約30%、第四季再季增約10%；Q2毛利率46.81%創高（優分析授權轉載，2026-09-21 10:30）',
    'https://m.cnyes.com/news/print/6611754', '2026-09-21', '2026-10-04T00:50:43+08:00',
    receipt(hash(fwd('sources/news/cnyes-6611754-jentech-asp.html')), 'raw/forward-20261003/sources/news/cnyes-6611754-jentech-asp.html')),
  // 國巨同期間同業（editorial-method〈未來股價〉第 4 點）：華新科、凱美第二季損益表（含業外明細）＋FinMind 季報／月營收。
  // 官方用課程 2026-09-16 封存的證交所上半年綜合損益（出表日 1150916）；10/4 抓的 MOPS 業外明細只做 source-map 計算依據（窗後才抓、頁面無發布日）。
  source('twse-income-2026h1', 'official', 'twse', '臺灣證券交易所', '上市公司綜合損益表（115 年上半年累計，出表日 115/09/16）：華新科、凱美、國巨',
    'https://openapi.twse.com.tw/v1/opendata/t187ap06_L_ci', '2026-09-16', '2026-09-16T16:14:06+08:00',
    receipt(hash(fs.readFileSync(path.join(dir, '../../../stock-reports/2026-09-15-wave-candidates/corpus/market-wide/raw-new/twse-income.json'))), 'stock-reports/2026-09-15-wave-candidates/corpus/market-wide/raw-new/twse-income.json（sha256 196f9ac3…，課程 source-manifest 登記）')),
  // FinMind 華新科／凱美季報（raw/forward-20261003/finmind-TaiwanStockFinancialStatements-{2492,2375}-…）只做 source-map 計算；發布日無原件可證，不掛 feed。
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
    event_id: 'yageo-hk-conference', event_type: 'linked_cluster', market: 'taiwan', category: 'corporate_action',
    local_date: '2026-09-21', local_date_end: '2026-09-23', time_precision: 'date_only', milestones: [],
    title: '國巨香港兩場法說之後',
    fact: '國巨（2327）九月二十一日與二十二至二十三日在香港兩場論壇都掛九月八日簡報；九月十八日收550元，二十四日收580元。',
    entity_names: ['國巨'], uncertainty: null,
    evidence_groups: [
      { claim_id: 'yageo-hk-conference-result', source_ids: ['mops-conferences-sii-202609', 'twse-close-20260924', 'sasugod-2327-20260924'] },
      { claim_id: 'yageo-after-20261002', source_ids: ['twse-stockday-2327-202607', 'twse-stockday-2327-202608', 'twse-stockday-2327-202610', 'finmind-price-2327', 'twse-fmtqik-202610', 'finmind-price-taiex'] },
      { claim_id: 'yageo-q2-mops', source_ids: ['mops-income-2327-202602', 'twse-revenue-202608', 'sasugod-2327-20260924'] },
      { claim_id: 'yageo-forward-pe-20261002', source_ids: ['mops-income-2327-202602', 'twse-revenue-202608', 'twse-stockday-2327-202610', 'twse-pe-1y-2327', 'finmind-per-1y-2327', 'finmind-price-2327', 'twse-bwibbu-20261002', 'twse-income-2026h1'] },
      { claim_id: 'yageo-foreign-net-202609', source_ids: ['twse-t86-20260921', 'twse-t86-20260922', 'twse-t86-20260923', 'twse-t86-20260924', 'sasugod-2327-institutional-20260924', 'finmind-institutional-2327-20260921-20260924'] },
    ],
  },
  {
    event_id: 'avc-hk-conference', event_type: 'linked_cluster', market: 'taiwan', category: 'corporate_action',
    local_date: '2026-09-22', local_date_end: '2026-09-24', time_precision: 'date_only', milestones: [],
    title: '奇鋐香港連場法說之後',
    fact: '奇鋐（3017）九月二十二至二十四日赴香港兩場論壇，仍掛八月十二日第二季簡報。',
    entity_names: ['奇鋐'], uncertainty: null,
    evidence_groups: [
      { claim_id: 'avc-hk-conference-result', source_ids: ['mops-conferences-sii-202609', 'twse-close-20260924', 'tpex-close-20260924', 'sasugod-3017-20260924'] },
      { claim_id: 'cooling-revenue-202608', source_ids: ['twse-revenue-202608', 'tpex-revenue-202608', 'sasugod-3017-revenue-202608', 'sasugod-3324-revenue-202608'] },
      { claim_id: 'avc-after-20261002', source_ids: ['twse-stockday-3017-202610', 'tpex-tradingstock-3324-202610', 'twse-close-20260918', 'tpex-close-20260918', 'finmind-price-3017', 'finmind-price-3324'] },
      { claim_id: 'avc-q2-mops', source_ids: ['mops-income-3017-202602', 'cnyes-3017-20260812'] },
      { claim_id: 'avc-forward-pe-20261002', source_ids: ['cnyes-3017-20260812', 'mops-income-3017-202602', 'twse-revenue-202608', 'twse-stockday-3017-202610', 'twse-pe-1y-3017', 'finmind-per-1y-3017', 'finmind-price-3017'] },
    ],
  },
  {
    event_id: 'auras-hk-conference', event_type: 'linked_cluster', market: 'taiwan', category: 'corporate_action',
    local_date: '2026-09-23', time_precision: 'date_only', milestones: [],
    title: '雙鴻法說後，與奇鋐的差距',
    fact: '雙鴻（3324）九月二十三日香港論壇仍掛八月十八日簡報。',
    entity_names: ['雙鴻'], uncertainty: null,
    evidence_groups: [
      { claim_id: 'auras-hk-conference-result', source_ids: ['mops-conferences-otc-202609', 'twse-close-20260918', 'tpex-close-20260918', 'twse-close-20260924', 'tpex-close-20260924', 'twse-holidays-2026', 'sasugod-3017-20260924', 'sasugod-3324-20260924'] },
      { claim_id: 'cooling-revenue-202608', source_ids: ['twse-revenue-202608', 'tpex-revenue-202608', 'sasugod-3017-revenue-202608', 'sasugod-3324-revenue-202608'] },
      { claim_id: 'cooling-after-20261002', source_ids: ['tpex-tradingstock-3324-202610', 'twse-stockday-3653-202610', 'twse-bwibbu-20261002', 'tpex-pe-20261002', 'finmind-price-3324', 'finmind-price-3653'] },
      { claim_id: 'cooling-q2-mops', source_ids: ['mops-income-3324-202602', 'mops-income-3653-202602', 'moneydj-3324-20260810', 'cnyes-3653-20260921'] },
      { claim_id: 'cooling-forward-pe-20261002', source_ids: ['moneydj-3324-20260901', 'moneydj-3324-20260918', 'cnyes-3653-20260921', 'mops-income-3324-202602', 'mops-income-3653-202602', 'tpex-tradingstock-3324-202610', 'twse-stockday-3653-202610', 'tpex-pe-1y-3324', 'twse-pe-1y-3653', 'finmind-per-1y-3324', 'finmind-per-1y-3653'] },
      { claim_id: 'jentech-aug-self-20260929', source_ids: ['mops-3653-self-20260929', 'moneylink-3653-self-20260929'] },
    ],
  },
];
const feed = {
  schema_version: 'weekly-taiwan-watch-feed/v1', episode: 'EP58', series: '每週台股大小事', window: win,
  // 2026-10-03 補入窗後才抓的 T86 原件，照實標 retrospective_correction（EP56 前例）；其餘來源仍是 9/25 封存。
  export: { producer: 'calendar-contract/v1', mode: 'retrospective_correction', exported_at: correctedAt, coverage: 'configured' },
  sources, candidates: events,
};
const feedRaw = serializeJson(feed);
const calendar = generateWeeklyTaiwanWatchCalendar(feed, feedRaw);
const calRaw = serializeJson(calendar);
const slot = (i, event_id, headline, watch, details, tone = 'light', claims = null) => {
  const ev = events.find(e => e.event_id === event_id);
  const dateLabel = ev.local_date_end && ev.local_date_end !== ev.local_date
    ? cardDateLabel(ev.local_date) + ' 至 ' + cardDateLabel(ev.local_date_end)
    : cardDateLabel(ev.local_date);
  return {
    role: 'review-' + i, event_id, evidence_claim_ids: claims ?? [ev.evidence_groups[0].claim_id],
    section: 'review', box_label: '消息之後', date_label: dateLabel,
    tone, headline, watch, details: details.map(([label, text]) => ({ label, text })),
  };
};
const editorial = {
  schema_version: 'weekly-taiwan-watch-editorial/v3', scope_id: 'weekly_event_review', episode: 'EP58', window: win,
  calendar_sha256: hash(calRaw),
  authored_from: 'EP56 預告三事件、EP58 實錄；10/3 本人要前瞻預測（行情到 10/2，預測日 10/3）；10/4 本人要用三把尺＋四因子，照 editorial-method〈未來股價〉整條鏈推未來四季並比同期間同業（framework-20261004.py v3_chain）。',
  cover: {
    kicker: '國巨、奇鋐、雙鴻、健策',
    headline: '雙鴻贏奇鋐，國巨輸大盤',
    headline_subject: { event_id: 'auras-hk-conference', stock_name: '雙鴻', stock_code: '3324', evidence_claim_ids: ['auras-hk-conference-result', 'cooling-after-20261002', 'cooling-forward-pe-20261002'] },
    question: '照公司展望與共同假設推算，雙鴻25倍、奇鋐29倍、國巨31倍。到十一月十三日，雙鴻贏奇鋐、國巨輸大盤；做不到就認錯。',
    scope: '後來股價：' + cardDateLabel('2026-09-24') + ' 至 ' + cardDateLabel('2026-10-02'),
    date_range: cardDateLabel(win.start) + ' 至 ' + cardDateLabel(win.end),
    box_label: '接下來的預測', footer_left: '台灣事件 × 3',
    footer_right: '全球事件 × 0｜收盤截至 ' + cardDateLabel('2026-10-02') + '｜預測日 ' + cardDateLabel('2026-10-03'),
  },
  slots: [
    slot(1, 'yageo-hk-conference', '國巨先假設平速，預測輸大盤',
      '九月二十四日到十月二日再漲7.93%，收626元；七月曾從1,140元跌到456.5元。',
      [['估值', '照七、八月的營收速度推，未來四季每股約20.1元、31倍；同業華新科35倍、凱美25倍。'], ['目前判斷', '獲利已改善；先假設接下來營收不再加速，照這條路徑預測到十一月十三日國巨報酬輸加權指數。'], ['下一個檢查點', '九月營收超過179億就提前撤回；到期沒輸加權指數也認錯。']],
      'light', ['yageo-hk-conference-result', 'yageo-after-20261002', 'yageo-forward-pe-20261002']),
    slot(2, 'avc-hk-conference', '差距縮回十點內，改看雙鴻',
      '九月十一日起雙鴻比奇鋐多漲的幅度，從20.25縮到8.58個百分點，碰到上週定的重評線。',
      [['估值', '公司說ASIC第四季大批量生產，推每股約117元、29倍。'], ['目前判斷', '奇鋐財已成立；第四季先假設多一成，倍數仍比雙鴻還高：預測雙鴻報酬贏奇鋐。'], ['下一個檢查點', '雙鴻九月營收不到31億元就提前撤回；到十一月十三日雙鴻沒贏奇鋐也認錯。']],
      'light', ['avc-hk-conference-result', 'avc-after-20261002', 'avc-q2-mops', 'avc-forward-pe-20261002']),
    slot(3, 'auras-hk-conference', '雙鴻贏奇鋐，健策先漲一成',
      '九月二十四日到十月二日，雙鴻跌11.99%、健策跌1.73%；健策本益比153倍。',
      [['估值', '雙鴻假設明年上半年營收年增七成，推每股60.2元、25倍；健策每股86.1元、79倍。'], ['目前判斷', '健策毛利率、獲利兩關有實績，預測到十一月十三日先收盤達7,480元；雙鴻董事長看明年全年成長更高。'], ['下一個檢查點', '健策先收盤在6,120元以下，或到十一月十三日都沒達到7,480元，就認錯；雙鴻同期沒贏奇鋐也認錯。']],
      'dark', ['auras-hk-conference-result', 'cooling-after-20261002', 'cooling-q2-mops', 'cooling-forward-pe-20261002', 'jentech-aug-self-20260929']),
  ],
  review: { status: 'pending', reviewers: [], approved_at: null },
};
for (const [name, data] of [['calendar-feed.json', feed], ['calendar.json', calendar], ['editorial.json', editorial]]) {
  fs.writeFileSync(path.join(dir, name), serializeJson(data));
}
console.log('EP58 weekly_event_review inputs generated; review pending.');
