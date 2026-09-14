import test from 'node:test'
import assert from 'node:assert/strict'

import {
  TPEX_EX_DAILY_Q_DATASET,
  actualOfficialDividendDatasets,
  isCashDividendLabel,
  officialDividendMetadata,
  parseTpexExDailyQ,
  rocSlashToIso,
  tpexExDailyQUrl,
} from './weekly-scorecard-dividend.mjs'

const historicalFixture = {
  tables: [{
    fields: ['除權息日期', '代號', '名稱', '權/息', '現金股利'],
    data: [
      ['115/09/01', '8086', '宏捷科', '除息', '1.68000000'],
      ['115/09/01', '99999', '非四碼代號', '除息', '9.99'],
    ],
  }],
}

test('民國斜線日期只接受真實日曆日期', () => {
  assert.equal(rocSlashToIso('115/09/01'), '2026-09-01')
  assert.equal(rocSlashToIso('115/02/29'), null)
  assert.equal(rocSlashToIso('bad'), null)
})

test('歷史 exDailyQ fixture 依日期、代碼、類型與現金股利原樣正規化', () => {
  assert.deepEqual(parseTpexExDailyQ(historicalFixture), [{
    '公司代號': '8086',
    _event_date: '2026-09-01',
    _official_kind: '除息',
    _cash_dividend: 1.68,
    _amount_source: TPEX_EX_DAILY_Q_DATASET,
  }])
})

test('歷史查詢 URL 把同一事件日釘在 startDate 與 endDate', () => {
  const url = new URL(tpexExDailyQUrl('2026-09-01'))
  assert.equal(url.pathname, '/www/zh-tw/bulletin/exDailyQ')
  assert.equal(url.searchParams.get('startDate'), '2026/09/01')
  assert.equal(url.searchParams.get('endDate'), '2026/09/01')
})

test('FinMind 的息與除息都接受，其他事件 fail closed', () => {
  assert.equal(isCashDividendLabel('息'), true)
  assert.equal(isCashDividendLabel('除息'), true)
  assert.equal(isCashDividendLabel('權'), false)
})

test('每列只列實際命中的官方股利來源', () => {
  assert.deepEqual(actualOfficialDividendDatasets([]), [])
  assert.deepEqual(actualOfficialDividendDatasets([
    { amount_source: TPEX_EX_DAILY_Q_DATASET },
    { amount_source: TPEX_EX_DAILY_Q_DATASET },
  ]), [TPEX_EX_DAILY_Q_DATASET])
})

test('TPEx 歷史正規化不得偽造股利年度或決議進度', () => {
  const [row] = parseTpexExDailyQ(historicalFixture)
  assert.equal(Object.hasOwn(row, '股利年度'), false)
  assert.equal(Object.hasOwn(row, '決議（擬議）進度'), false)
  assert.deepEqual(officialDividendMetadata(row), {
    official_dividend_progress: null,
    official_dividend_year_roc: null,
    official_event_kind: '除息',
  })
})

test('TWSE 政策欄與事件種類維持各自語意', () => {
  assert.deepEqual(officialDividendMetadata({
    '股利年度': '114',
    '決議（擬議）進度': '股東會確認',
  }), {
    official_dividend_progress: '股東會確認',
    official_dividend_year_roc: '114',
    official_event_kind: null,
  })
})
