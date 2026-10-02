// EP58 weekly_taiwan_watch inputs。兩段：
//   node ep58/每週台股大小事/build-inputs.mjs feed       → calendar-feed.json（來源收據取自 sources/receipts.json）
//   node tools/collect-weekly-taiwan-watch-calendar.mjs --episode ep58   → calendar.json（受控 collector）
//   node ep58/每週台股大小事/build-inputs.mjs editorial  → editorial.json（綁 calendar.json sha256）
// 卡②外資續賣時的分產業判斷取自本人錄後裁決；外資回補時沿用 EP58 已錄第二段。
// 卡③④的前期數據比較是圖卡編輯判讀，
// 不冒稱主持人在錄音裡已對尚未公布的結果下判斷。
import fs from 'node:fs'
import crypto from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { serializeJson } from '../../tools/lib/weekly-taiwan-watch.mjs'
import { cardDateLabel } from '../../tools/lib/episode-artifacts.mjs'

const dir = path.dirname(fileURLToPath(import.meta.url))
const phase = process.argv[2]
if (!['feed', 'editorial'].includes(phase)) {
  console.error('用法：node ep58/每週台股大小事/build-inputs.mjs feed|editorial')
  process.exit(2)
}
const hash = (s) => crypto.createHash('sha256').update(s).digest('hex')
const win = { start: '2026-09-29', end: '2026-10-02', timezone: 'Asia/Taipei' }
const receipts = JSON.parse(fs.readFileSync(path.join(dir, 'sources/receipts.json'), 'utf8'))
const receipt = (id) => {
  const r = receipts.receipts.find((x) => x.source_id === id)
  if (!r) throw new Error(`receipts.json 缺 ${id}`)
  return r
}

const SOURCE_META = [
  ['twse-holiday-2026', 'official', 'twse', '臺灣證券交易所', '臺灣證券交易所', '115年市場開休市日期：2026-09-25中秋節、2026-09-28教師節休市', null],
  ['ctee-holiday-20260917', 'news', null, '工商時報', '工商時報', '9月底中秋節及教師節連假 台股一連休市四天', '2026-09-17'],
  ['twse-bfi82u-20260924', 'official', 'twse', '臺灣證券交易所', '臺灣證券交易所', '三大法人買賣金額統計表 2026-09-24：外資及陸資、投信均為賣超', '2026-09-24'],
  ['cna-institutional-20260924', 'news', null, '中央社', '中央社', '三大法人賣超台股438.73億元：外資及陸資賣超338.02億元、投信賣超114.09億元', '2026-09-24'],
  ['twse-t86-20260924', 'official', 'twse', '臺灣證券交易所', '臺灣證券交易所', '三大法人買賣超日報 2026-09-24：欣興、南電、景碩外資與投信買賣超股數', '2026-09-24'],
  ['finmind-inst-abf-20260924', 'secondary', null, 'FinMind', 'FinMind', 'TaiwanStockInstitutionalInvestorsBuySell 2026-09-24：3037、8046、3189', null],
  ['yahoo-foreign-rank-20260924', 'news', null, 'Yahoo股市', 'Yahoo股市', '9/24上市外資及陸資買超排行前20名（含景碩）', '2026-09-24'],
  ['yahoo-trust-rank-20260924', 'news', null, 'Yahoo股市', 'Yahoo股市', '9/24上市投信買超排行前20名（含景碩）', '2026-09-24'],
  ['ust-par-yield-2026', 'official', 'us-treasury', 'U.S. Department of the Treasury', '美國財政部', 'Daily Treasury Par Yield Curve Rates 2026：10 Yr 09/22 4.96、09/23 5.11、09/24 5.18', '2026-09-24'],
  ['stockq-treasury', 'secondary', null, 'StockQ', 'StockQ', '美國公債殖利率日表：2026/09/24 十年期 5.18', '2026-09-24'],
  ['bea-schedule-full', 'official', 'bea', 'U.S. Bureau of Economic Analysis', '美國經濟分析局', 'Release Schedule 2026：September 30 8:30 AM Personal Income and Outlays, August 2026', null],
  ['bea-pio-july-2026', 'official', 'bea', 'U.S. Bureau of Economic Analysis', '美國經濟分析局', 'Personal Income and Outlays, July 2026（next release September 30, 2026, 8:30 a.m. EDT）', '2026-08-26'],
  ['fed-faq-2pct-pce', 'official', 'federal-reserve', 'Federal Reserve', '美國聯準會', 'FAQ：2% inflation over the longer run, as measured by the annual change in the PCE price index', null],
  ['te-core-pce', 'secondary', null, 'Trading Economics', 'Trading Economics', 'US Core PCE Price Index YoY calendar：2026-09-30 12:30 UTC Aug', null],
  ['ism-calendar-2026', 'official', 'ism', 'Institute for Supply Management', '美國供應管理協會', '2026 ISM PMI Reports Release Dates：October 2026 Manufacturing 1', null],
  ['ism-manufacturing-aug-2026', 'official', 'ism', 'Institute for Supply Management', '美國供應管理協會', 'August 2026 ISM Manufacturing PMI Report：PMI 54.6、New Orders 53.7、Prices 71.1', '2026-09-01'],
  ['te-ism-manufacturing', 'secondary', null, 'Trading Economics', 'Trading Economics', 'US ISM Manufacturing PMI calendar：2026-10-01 14:00 UTC Sep', null],
  ['te-nonfarm-payrolls', 'secondary', null, 'Trading Economics', 'Trading Economics', 'US Non Farm Payrolls calendar：2026-10-02 12:30 UTC Sep', null],
  ['bls-empsit-schedule', 'official', 'bls', 'U.S. Bureau of Labor Statistics', '美國勞工統計局', 'Schedule of Releases for the Employment Situation：September 2026 Oct. 02, 2026 08:30 AM', null],
]

function buildFeed() {
  const sources = SOURCE_META.map(([id, kind, authority_id, publisher, citation_label, title, published]) => {
    const r = receipt(id)
    return {
      source_id: id, kind, authority_id, publisher, citation_label, title, url: r.url,
      published_or_updated_at: published, retrieved_at: r.retrieved_at,
      raw_sha256: r.retrieval_status === 'fetched' ? r.sha256 : null,
      retrieval_status: r.retrieval_status,
      retrieval_note: r.retrieval_status === 'fetched' ? null : r.note,
    }
  })
  const candidates = [
    {
      event_id: 'taiwan-reopen-20260929', event_type: 'linked_cluster', market: 'taiwan', category: 'market_mechanics',
      local_date: '2026-09-29', local_date_end: '2026-09-30', time_precision: 'date_only', milestones: [],
      title: '連假後台股復市',
      fact: `台股${cardDateLabel('2026-09-25')}、${cardDateLabel('2026-09-28')}休市，${cardDateLabel('2026-09-29')}恢復交易；休市前${cardDateLabel('2026-09-24')}上市外資賣超三百多億元，美國十年期公債殖利率當晚收5.18%。`,
      entity_names: ['台股'], uncertainty: null,
      evidence_groups: [
        { claim_id: 'taiwan-reopen-date', source_ids: ['twse-holiday-2026', 'ctee-holiday-20260917'] },
        { claim_id: 'foreign-sell-20260924', source_ids: ['twse-bfi82u-20260924', 'cna-institutional-20260924'] },
        { claim_id: 'ust10y-20260924', source_ids: ['ust-par-yield-2026', 'stockq-treasury'] },
        { claim_id: 'abf-dual-buy-20260924', source_ids: ['twse-t86-20260924', 'finmind-inst-abf-20260924', 'yahoo-foreign-rank-20260924', 'yahoo-trust-rank-20260924'] },
      ],
    },
    {
      event_id: 'us-pce-august-20260930', event_type: 'linked_cluster', market: 'global', category: 'official_data',
      local_date: '2026-09-30', time_precision: 'exact',
      milestones: [{ label: '八月個人所得與支出', starts_at: '2026-09-30T20:30:00+08:00' }],
      title: '美國八月PCE物價公布',
      fact: `美國經濟分析局台灣時間${cardDateLabel('2026-09-30')} 20:30公布八月個人所得與支出，含美國聯準會2%通膨目標採用的PCE物價指數；同日另有第二季GDP第三次估計與年度修正。`,
      entity_names: ['美國經濟分析局', '美國聯準會'], uncertainty: null,
      evidence_groups: [
        { claim_id: 'pce-release-20260930', source_ids: ['bea-schedule-full', 'bea-pio-july-2026', 'te-core-pce'] },
        { claim_id: 'fed-target-uses-pce', source_ids: ['fed-faq-2pct-pce', 'te-core-pce'] },
      ],
    },
    {
      event_id: 'us-ism-september-20261001', event_type: 'single', market: 'global', category: 'official_data',
      local_date: '2026-10-01', time_precision: 'exact',
      milestones: [{ label: '九月製造業PMI', starts_at: '2026-10-01T22:00:00+08:00' }],
      title: '美國ISM九月製造業PMI',
      fact: `美國供應管理協會台灣時間${cardDateLabel('2026-10-01')} 22:00公布九月製造業PMI，這是每月第一個營業日的例行調查。`,
      entity_names: ['美國供應管理協會'], uncertainty: null,
      evidence_groups: [{ claim_id: 'ism-release-20261001', source_ids: ['ism-calendar-2026', 'te-ism-manufacturing'] }],
    },
    {
      event_id: 'us-jobs-september-20261002', event_type: 'single', market: 'global', category: 'official_data',
      local_date: '2026-10-02', time_precision: 'exact',
      milestones: [{ label: '九月就業報告', starts_at: '2026-10-02T20:30:00+08:00' }],
      title: '美國九月就業報告',
      fact: `美國勞工統計局台灣時間${cardDateLabel('2026-10-02')} 20:30公布九月就業報告。`,
      entity_names: ['美國勞工統計局'], uncertainty: null,
      evidence_groups: [{ claim_id: 'jobs-release-20261002', source_ids: ['bls-empsit-schedule', 'te-nonfarm-payrolls'] }],
    },
  ]
  const exportedAt = receipts.generated_at
  return {
    schema_version: 'weekly-taiwan-watch-feed/v1', episode: 'EP58', series: '每週台股大小事', window: win,
    export: { producer: 'calendar-contract/v1', mode: 'machine_generated', exported_at: exportedAt, coverage: 'configured' },
    sources, candidates,
  }
}

const slot = (i, eventId, claimIds, fields) => ({
  role: `preview-${i}`, event_id: eventId, evidence_claim_ids: claimIds, section: 'preview', box_label: '重點看什麼',
  ...fields,
  details: fields.details.map(([label, text]) => ({ label, text })),
})

function buildEditorial() {
  const calRaw = fs.readFileSync(path.join(dir, 'calendar.json'), 'utf8')
  return {
    schema_version: 'weekly-taiwan-watch-editorial/v3', scope_id: 'weekly_taiwan_watch', episode: 'EP58', window: win,
    calendar_sha256: hash(calRaw),
    authored_from: '卡②採本人2026-09-25錄後裁決：載板、液冷、AI電源按各自法人與股價分開判斷；這取代EP58已錄第二段以外資總額把三線一起降級的條件，卡面明標錄後更新。卡③④是編輯判讀，不冒充主持人已對結果下判斷；不改已錄腳本。',
    cover: {
      kicker: '外資賣超，載板三家卻同買',
      headline: '每週台股大小事',
      question: '上市外資大賣，載板三家仍獲雙買。復市後這股買盤能不能撐住？美國數據再檢驗利率壓力。',
      scope: '連假後四個交易日',
      date_range: `${cardDateLabel(win.start)} 至 ${cardDateLabel(win.end)}`,
      box_label: '本週判讀主軸',
      footer_left: '台灣事件 × 1',
      footer_right: `全球事件 × 2｜資料截至 ${cardDateLabel('2026-09-24')}`,
    },
    slots: [
      slot(1, 'taiwan-reopen-20260929', ['taiwan-reopen-date', 'foreign-sell-20260924', 'ust10y-20260924', 'abf-dual-buy-20260924'], {
        date_label: `${cardDateLabel('2026-09-29')} 至 ${cardDateLabel('2026-09-30')}`,
        time_label: '連假後頭兩個交易日',
        tone: 'light',
        headline: '外資賣超，載板三家卻同買',
        watch: '九月二十四日上市外資賣超，欣興、南電、景碩卻獲外資與投信同買。',
        details: [
          ['先看三家', '十月公布九月營收時，欣興約170億、南電約54億、景碩約47億，是各自七、八月平均的檢查線。'],
          ['再看買盤', '營收低於各自檢查線、外資又連賣就轉保守；法人接手、股價守住則續看。'],
          ['錄後更新', '整體外資再賣、十年期仍高於5.1%，新錢先縮小；載板不因此跟著降級。'],
        ],
      }),
      slot(2, 'us-pce-august-20260930', ['pce-release-20260930', 'fed-target-uses-pce'], {
        date_label: cardDateLabel('2026-09-30'),
        tone: 'light',
        headline: '八月物價會讓利率更難降嗎？',
        watch: '八月月增若比七月快，十年期留在5.1%以上就多一個理由；物價放慢，就少一個。',
        details: [
          ['七月基準', '整體PCE年增3.7%、核心3.3%，月增都是0.2%。'],
          ['同日修正', '同天有年度修正，七月值可能改；要比修正後的七月。'],
          ['GDP那份', '第二季GDP第三次估計是四到六月的舊帳，看八月物價。'],
          ['台股連動', '物價再加速、利率降不下來，靠未來成長撐估值的個股最怕被打折。'],
        ],
      }),
      slot(3, 'us-ism-september-20261001', ['ism-release-20261001', 'jobs-release-20261002'], {
        supporting_event_ids: ['us-jobs-september-20261002'],
        date_label: cardDateLabel('2026-10-01'),
        tone: 'dark',
        headline: '美國製造業也熱起來了嗎？',
        watch: '九月二十三日十年期跳升那天，標普全球快報的綜合指數偏熱。ISM只問製造業，看訂單和賣價是不是也熱。',
        details: [
          ['標普那份', '標普全球快報綜合指數從56升到58.4，同一天十年期從4.96%跳到5.11%。'],
          ['八月基準', 'ISM八月：PMI 54.6、新訂單53.7、物價71.1。'],
          ['熱度擴大', '新訂單與物價都不低於八月，才算第二份調查也看到熱度。'],
          ['就業數字', '十月二日20:30接著公布九月就業數字，台股反應在十月五日。'],
        ],
      }),
    ],
    review: { status: 'pending', reviewers: [], approved_at: null },
  }
}

if (phase === 'feed') {
  fs.writeFileSync(path.join(dir, 'calendar-feed.json'), serializeJson(buildFeed()))
  console.log('EP58 calendar-feed.json written；next: tools/collect-weekly-taiwan-watch-calendar.mjs --episode ep58')
} else {
  fs.writeFileSync(path.join(dir, 'editorial.json'), serializeJson(buildEditorial()))
  console.log('EP58 editorial.json written（review pending）；next: tools/build-weekly-taiwan-watch.mjs --episode ep58 --stage review')
}
