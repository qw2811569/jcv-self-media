import test from 'node:test'
import assert from 'node:assert/strict'

import {
  TPEX_EX_RIGHTS_DATASET,
  TWSE_COMPANY_PROFILE_DATASET,
  TWSE_EX_RIGHTS_DATASET,
  archiveOfficialDocument,
  assertEventDateInWindow,
  assertExactEventDateSet,
  assertNoUnexplainedPriceJump,
  dividendYearMatchesEvent,
  kindFlags,
  normalizeDividendPolicy,
  officialEventDatesInWindow,
  parseCompanyParValues,
  parseTpexExRights,
  parseTwseExRights,
  reconcileEventCoverage,
  reconstructRightsValue,
  resolveOfficialCapitalEvent,
  restoreOfficialDocument,
  rocCompactToIso,
  rocLabelToIso,
  rocSlashToIso,
  tpexExRightsUrl,
  twseExRightsUrl,
} from './official-capital-events.mjs'

// 以下 fixture 全部抄自 2026-09-08(Tue) 實際抓到的官方回應（收據見
// .tmp/podcast-automation-20260908/claude-capital-lane/SOURCES.json 的 SHA-256），
// 欄位順序與數值原樣保留，不手打近似值。
const TWSE_FIELDS = [
  '資料日期', '股票代號', '股票名稱', '除權息前收盤價', '除權息參考價', '權值+息值', '權/息',
  '漲停價格', '跌停價格', '開盤競價基準', '減除股利參考價', '詳細資料',
  '最近一次申報資料 季別/日期', '最近一次申報每股 (單位)淨值', '最近一次申報每股 (單位)盈餘',
]
const twseBody = {
  fields: TWSE_FIELDS,
  data: [
    ['115年07月02日', '3189', '景碩', '888.00', '886.48', '1.517564', '息',
      '975.00', '798.00', '886.00', '886.48', '3189,20260702', '115年第1季', '100.00', '10.00'],
    ['115年09月02日', '6669', '緯穎', '7,800.00', '2,614.99', '5,185.002642', '權',
      '2,875.00', '2,355.00', '2,615.00', '2,614.99', '6669,20260902', '115年第2季', '734.59', '156.38'],
  ],
}
const twsePolicies = [
  {
    '公司代號': '6669', '股利年度': '114', '決議（擬議）進度': '股東會確認',
    '股東配發-盈餘分配之現金股利(元/股)': '144.39154497',
    '股東配發-法定盈餘公積發放之現金(元/股)': '0.0',
    '股東配發-資本公積發放之現金(元/股)': '0.0',
    '股東配發-盈餘轉增資配股(元/股)': '19.82794600',
    '股東配發-法定盈餘公積轉增資配股(元/股)': '0.0',
    '股東配發-資本公積轉增資配股(元/股)': '0.0',
  },
  {
    '公司代號': '3189', '股利年度': '114', '決議（擬議）進度': '董事會決議',
    '股東配發-盈餘分配之現金股利(元/股)': '1.75000000',
    '股東配發-法定盈餘公積發放之現金(元/股)': '0.0',
    '股東配發-資本公積發放之現金(元/股)': '0.0',
    '股東配發-盈餘轉增資配股(元/股)': '0.0',
    '股東配發-法定盈餘公積轉增資配股(元/股)': '0.0',
    '股東配發-資本公積轉增資配股(元/股)': '0.0',
  },
].map(normalizeDividendPolicy)

const TPEX_FIELDS = [
  '除權息日期', '代號', '名稱', '除權息前收盤價', '除權息參考價', '權值', '息值', '權值+息值',
  '權/息', '漲停價', '跌停價', '開始交易基準價', '減除股利參考價', '現金股利', '每仟股無償配股',
  '現金增資股數', '現金增資認購價', '公開承銷股數', '員工認購股數', '原股東認購股數', '按持股比例仟股認購',
]
const tpexBody = {
  tables: [{
    fields: TPEX_FIELDS,
    data: [
      ['115/09/01', '8086', '宏捷科', '120.00', '118.32', '0.000000', '1.680000', '1.680000',
        '除息', '130.00', '108.00', '118.50', '118.32', '1.68000000', '0.00000000',
        '0', '0.00', '0', '0', '0', '0.00000000'],
    ],
  }],
}

// `普通股每股面額` 的原文帶不定長度空白，抄自 2026-09-08 實讀 t187ap03_L。
const profileRows = [
  { '出表日期': '1150907', '公司代號': '6669', '普通股每股面額': '新台幣                 10.0000元' },
  { '出表日期': '1150907', '公司代號': '3189', '普通股每股面額': '新台幣                 10.0000元' },
  { '出表日期': '1150907', '公司代號': '9998', '普通股每股面額': '美金                 1.0000元' },
]
const parValues = parseCompanyParValues(profileRows, { sourceUrl: 'twse://t187ap03_L' })

const twseEvents = parseTwseExRights(twseBody, { sourceUrl: 'twse://TWT49U' })
const [event3189, event6669] = twseEvents
const [event8086] = parseTpexExRights(tpexBody, { sourceUrl: 'tpex://exDailyQ' })

test('民國日期兩種寫法都只接受真實日曆日', () => {
  assert.equal(rocLabelToIso('115年09月02日'), '2026-09-02')
  assert.equal(rocLabelToIso('115年02月30日'), null)
  assert.equal(rocSlashToIso('115/09/01'), '2026-09-01')
  assert.equal(rocSlashToIso('115/13/01'), null)
})

test('查詢 URL 把整個視窗一次帶進官方端點', () => {
  const twse = new URL(twseExRightsUrl('2026-05-23', '2026-09-08'))
  assert.equal(twse.searchParams.get('startDate'), '20260523')
  assert.equal(twse.searchParams.get('endDate'), '20260908')
  const tpex = new URL(tpexExRightsUrl('2026-05-23', '2026-09-08'))
  assert.equal(tpex.searchParams.get('startDate'), '2026/05/23')
  assert.equal(tpex.searchParams.get('endDate'), '2026/09/08')
})

test('官方「權/息」欄拆成兩個 flag，空值 fail closed', () => {
  assert.deepEqual(kindFlags('權'), { hasStock: true, hasCash: false })
  assert.deepEqual(kindFlags('息'), { hasStock: false, hasCash: true })
  assert.deepEqual(kindFlags('權息'), { hasStock: true, hasCash: true })
  assert.deepEqual(kindFlags('除息'), { hasStock: false, hasCash: true })
  assert.throws(() => kindFlags(''), /「權\/息」欄位是空的/)
})

test('TWT49U 正規化保留千分位數值與官方權息別', () => {
  assert.equal(event6669.code, '6669')
  assert.equal(event6669.event_date, '2026-09-02')
  assert.equal(event6669.kind, '權')
  assert.equal(event6669.prior_close, 7800)
  assert.equal(event6669.reference_price, 2614.99)
  assert.equal(event6669.rights_and_dividend_value, 5185.002642)
  // TWT49U 沒有拆開的權值／息值，也沒有配股率——null 是「這支表沒有」，不是 0。
  assert.equal(event6669.rights_value, null)
  assert.equal(event6669.stock_ratio_official, null)
  assert.equal(event6669.dataset, TWSE_EX_RIGHTS_DATASET)
})

test('TWT48U 預告表的形狀餵進來會直接 fail，不會被當成結果表', () => {
  // TWT48U 的欄位是「除權除息日期／無償配股率／現金股利」，沒有「資料日期」「權值+息值」。
  // 它還整組忽略日期參數（實測 startDate=endDate=20260902 仍回 09-07 以後的未來事件），
  // 拿去查歷史只會拿到空集合，所以連解析都不准通過。
  const twt48uShape = {
    fields: ['除權除息日期', '股票代號', '名稱', '除權息', '無償配股率', '現金增資配股率', '現金增資認購價', '現金股利'],
    data: [['115年09月07日', '00400A', '主動國泰動能高息', '息', '0.00000000', '0.00000000', '0.00000000', '0.12000000']],
  }
  assert.throws(() => parseTwseExRights(twt48uShape), /缺欄位/)
})

test('官方公式重建參考價與權值，與交易所印的值一致', () => {
  const stock = reconstructRightsValue({ priorClose: 7800, cash: 0, stockRatio: 19.827946 / 10 })
  assert.ok(Math.abs(stock.rights_and_dividend_value - 5185.002642) < 1e-5, String(stock.rights_and_dividend_value))
  const cash = reconstructRightsValue({ priorClose: 888, cash: 1.517564, stockRatio: 0 })
  assert.ok(Math.abs(cash.reference_price - 886.482436) < 1e-6, String(cash.reference_price))
})

test('純除權事件的比率來自申報配股率，並且被官方權值驗過', () => {
  const resolved = resolveOfficialCapitalEvent({ official: event6669, policies: twsePolicies, parValues })
  assert.equal(resolved.cash_dividend_per_share, 0)
  assert.equal(resolved.stock_dividend_ratio, 1.9827946)
  assert.equal(resolved.par_value, 10)
  assert.match(resolved.par_value_source, /t187ap03_L/)
  assert.ok(resolved.rebuild_delta < 1e-5, String(resolved.rebuild_delta))
  assert.match(resolved.ratio_source, /t187ap45_L/)
  // 同一份 114 年度股利分派拆成兩個除權息日：6/22 除息、9/2 除權。
  // 9/2 這天的現金必須是 0，把申報現金拿來用就是重複配息。
  assert.equal(resolved.declared_cash_per_share, 144.39154497)
})

test('配股率被改動就重建不出官方權值（比率 mutation 必紅）', () => {
  const drifted = twsePolicies.map((policy) => (
    policy.code === '6669' ? { ...policy, declared_stock_per_share: 19.83 } : policy
  ))
  assert.throws(
    () => resolveOfficialCapitalEvent({ official: event6669, policies: drifted, parValues }),
    /重建不出官方權值/,
  )
})

test('純除息取官方息值，不取申報現金（3189 實測差 13.3%）', () => {
  const resolved = resolveOfficialCapitalEvent({ official: event3189, policies: twsePolicies, parValues })
  assert.equal(resolved.cash_dividend_per_share, 1.517564)
  assert.equal(resolved.stock_dividend_ratio, 0)
  assert.equal(resolved.declared_cash_per_share, 1.75)
  assert.notEqual(resolved.cash_dividend_per_share, resolved.declared_cash_per_share)
})

test('上櫃列的現金與配股率直接取官方欄位，不外接申報表', () => {
  const resolved = resolveOfficialCapitalEvent({ official: event8086, policies: [], parValues })
  assert.equal(resolved.cash_dividend_per_share, 1.68)
  assert.equal(resolved.stock_dividend_ratio, 0)
  // 上櫃比率直接取官方欄位，這條路徑用不到面額——null 是「不需要」，不是「未知」。
  assert.equal(resolved.par_value, null)
  assert.match(resolved.cash_source, new RegExp(TPEX_EX_RIGHTS_DATASET))
})

test('上市權息同日 fail closed，不准從合計倒推拆分', () => {
  const both = { ...event6669, kind: '權息' }
  assert.throws(() => resolveOfficialCapitalEvent({ official: both, policies: twsePolicies, parValues }), /拆不開/)
})

test('官方列自己對不上（欄位錯位）就 fail closed', () => {
  const broken = { ...event6669, reference_price: 2000 }
  assert.throws(() => resolveOfficialCapitalEvent({ official: broken, policies: twsePolicies, parValues }), /官方列自己對不上/)
})

test('有現金增資就 fail closed，不硬算', () => {
  const withSubscription = { ...event8086, subscription_shares_official: 5_000_000 }
  assert.throws(() => resolveOfficialCapitalEvent({ official: withSubscription, policies: [], parValues }), /現金增資/)
})

test('沒有任何配股 > 0 的申報列時不得猜比率', () => {
  assert.throws(
    () => resolveOfficialCapitalEvent({ official: event6669, policies: [], parValues }),
    /配得上這次事件/,
  )
})

test('官方有、廠商沒有的事件必紅；反過來也必紅', () => {
  assert.throws(() => reconcileEventCoverage({
    code: '6669',
    officialDates: ['2026-09-02'],
    vendorDates: [],
    windowStart: '2026-05-23',
    windowEnd: '2026-09-08',
  }), /FinMind 事件清單沒有/)
  assert.throws(() => reconcileEventCoverage({
    code: '6669',
    officialDates: [],
    vendorDates: ['2026-09-02'],
    windowStart: '2026-05-23',
    windowEnd: '2026-09-08',
  }), /官方除權息表沒有這幾天/)
  assert.deepEqual(reconcileEventCoverage({
    code: '6669',
    officialDates: ['2026-09-02'],
    vendorDates: ['2026-09-02'],
    windowStart: '2026-05-23',
    windowEnd: '2026-09-08',
  }), { official: ['2026-09-02'], vendor: ['2026-09-02'] })
})

test('沒有官方事件卻跳過漲跌幅上限＝有沒登記的公司行動，必紅', () => {
  const prices = [
    { date: '2026-09-01', close: 7800 },
    { date: '2026-09-02', close: 2615 },
  ]
  // 有官方事件時這一天是預期內的
  assert.equal(assertNoUnexplainedPriceJump({
    code: '6669', prices, officialDates: ['2026-09-02'],
    windowStart: '2026-05-23', windowEnd: '2026-09-08',
  }), 2)
  // 沒有官方事件時同一天就是未登記的公司行動
  assert.throws(() => assertNoUnexplainedPriceJump({
    code: '6669', prices, officialDates: [],
    windowStart: '2026-05-23', windowEnd: '2026-09-08',
  }), /減資／面額變更／分割不進除權息表/)
})

test('正常波動不得誤報（gate 的另一側也要有 witness）', () => {
  const prices = [
    { date: '2026-09-01', close: 100 },
    { date: '2026-09-02', close: 110 },
    { date: '2026-09-03', close: 99.1 },
  ]
  assert.equal(assertNoUnexplainedPriceJump({
    code: '9999', prices, officialDates: [],
    windowStart: '2026-05-23', windowEnd: '2026-09-08',
  }), 3)
})

// ── CA-01～CA-05（Codex 子代理 2026-09-08 獨立審查的五個必修反例）────────────
// 每一支都對應一個「舊鏈實際回 DATA_READY」的錯誤數字，不是假想。

test('CA-01 兩個窗各自取官方事件，週窗不得只靠累計包含', () => {
  const officialEvents = [event3189, event6669]
  // 累計窗 (2026-05-23, 2026-09-08] 兩筆都在；週窗 (2026-09-01, 2026-09-08] 只有 9/2 那筆。
  assert.deepEqual(officialEventDatesInWindow({
    officialEvents, code: '6669', windowStart: '2026-05-23', windowEnd: '2026-09-08',
  }), ['2026-09-02'])
  assert.deepEqual(officialEventDatesInWindow({
    officialEvents, code: '6669', windowStart: '2026-09-02', windowEnd: '2026-09-08',
  }), [])
  // 週窗漏掉 9/2＝本週被印成 −70%（正確 −10.516162%）。集合比對必須抓到。
  assert.throws(() => assertExactEventDateSet({
    label: '6669 weekly', expected: ['2026-09-02'], actual: [],
  }), /官方有而這裡缺=\[2026-09-02\]/)
})

test('CA-02 同日重複事件必紅（去重會讓股數複利兩次）', () => {
  assert.throws(() => assertExactEventDateSet({
    label: '6669 weekly', expected: ['2026-09-02'], actual: ['2026-09-02', '2026-09-02'],
  }), /有同一天的重複事件/)
  // reconcileEventCoverage 舊版一進來就 new Set()，重複在對帳層完全看不見。
  assert.throws(() => reconcileEventCoverage({
    code: '6669',
    officialDates: ['2026-09-02'],
    vendorDates: ['2026-09-02', '2026-09-02'],
    windowStart: '2026-05-23',
    windowEnd: '2026-09-08',
  }), /FinMind 在 2026-09-02 回了同一天多筆/)
  // 綠側 witness：不重複時照常通過，集合相等就回排序後的期望值。
  assert.deepEqual(assertExactEventDateSet({
    label: '6669 weekly', expected: ['2026-09-02'], actual: ['2026-09-02'],
  }), ['2026-09-02'])
})

test('CA-03 官方原件封存後可還原成同一組 bytes，被動過就 fail closed', () => {
  const body = JSON.stringify(twseBody)
  const doc = archiveOfficialDocument({
    id: 'twse_twt49u', url: 'twse://TWT49U', body, fetchedAt: '2026-09-08 21:00:00',
  })
  assert.equal(doc.bytes, Buffer.byteLength(body, 'utf8'))
  assert.equal(restoreOfficialDocument(doc), body)
  // verifier 從還原的原件重新 parse，拿到的是原件說的事件，不是 producer 的摘要。
  assert.deepEqual(
    parseTwseExRights(JSON.parse(restoreOfficialDocument(doc))).map((event) => event.event_date),
    ['2026-07-02', '2026-09-02'],
  )
  assert.throws(() => restoreOfficialDocument({ ...doc, sha256: 'f'.repeat(64) }), /SHA-256/)
  assert.throws(() => restoreOfficialDocument({ ...doc, bytes: doc.bytes + 1 }), /bytes，與封存宣告的/)
  assert.throws(() => restoreOfficialDocument({ ...doc, encoding: 'plain' }), /不認得/)
  assert.throws(() => restoreOfficialDocument({ ...doc, sha256: undefined }), /缺欄位 sha256/)
})

test('CA-04a 股利年度配不上事件年度就不得當比率來源', () => {
  assert.equal(dividendYearMatchesEvent('114', '2026-09-02'), true)
  assert.equal(dividendYearMatchesEvent('115', '2026-09-02'), true)
  assert.equal(dividendYearMatchesEvent('100', '2026-09-02'), false)
  assert.equal(dividendYearMatchesEvent(null, '2026-09-02'), false)
  const stalePolicies = twsePolicies.map((policy) => (
    policy.code === '6669' ? { ...policy, year_roc: '100' } : policy
  ))
  assert.throws(
    () => resolveOfficialCapitalEvent({ official: event6669, policies: stalePolicies, parValues }),
    /配得上這次事件（民國 115 年）/,
  )
})

test('CA-04b 必要配股欄位缺席或負數不得當 0 吞掉', () => {
  const base = {
    '公司代號': '6669', '股利年度': '114', '決議（擬議）進度': '股東會確認',
    '股東配發-盈餘分配之現金股利(元/股)': '144.39154497',
    '股東配發-法定盈餘公積發放之現金(元/股)': '0.0',
    '股東配發-資本公積發放之現金(元/股)': '0.0',
    '股東配發-盈餘轉增資配股(元/股)': '19.82794600',
    '股東配發-法定盈餘公積轉增資配股(元/股)': '0.0',
    '股東配發-資本公積轉增資配股(元/股)': '0.0',
  }
  assert.deepEqual(normalizeDividendPolicy(base).missing_fields, [])
  assert.deepEqual(normalizeDividendPolicy(base).invalid_fields, [])

  const missing = { ...base }
  delete missing['股東配發-法定盈餘公積轉增資配股(元/股)']
  assert.deepEqual(
    normalizeDividendPolicy(missing).missing_fields,
    ['股東配發-法定盈餘公積轉增資配股(元/股)'],
  )
  assert.throws(
    () => resolveOfficialCapitalEvent({ official: event6669, policies: [normalizeDividendPolicy(missing)], parValues }),
    /有缺欄或非法值，不得當成 0 吞掉/,
  )

  // 一正一負湊出同一個總和：加總後比率一樣，重建照樣過，錯的申報值完全隱形。
  const negative = normalizeDividendPolicy({
    ...base,
    '股東配發-盈餘轉增資配股(元/股)': '20.82794600',
    '股東配發-法定盈餘公積轉增資配股(元/股)': '-1',
  })
  assert.equal(negative.declared_stock_per_share, 20.827946)
  assert.equal(negative.invalid_fields.length, 1)
  assert.throws(
    () => resolveOfficialCapitalEvent({ official: event6669, policies: [negative], parValues }),
    /有缺欄或非法值/,
  )
})

test('CA-04c 面額只能來自官方 t187ap03_L，沒有預設 10 元', () => {
  assert.equal(parValues.get('6669').par_value, 10)
  assert.equal(parValues.get('6669').as_of, '2026-09-07')
  assert.equal(parValues.get('6669').dataset, TWSE_COMPANY_PROFILE_DATASET)
  assert.equal(rocCompactToIso('1150907'), '2026-09-07')
  // 幣別不是新台幣＝配股(元/股) 除不出股數比率，不放進可用集合。
  assert.equal(parValues.get('9998').par_value, null)
  assert.match(parValues.get('9998').reason, /不是新台幣計價/)
  // 完全不給面額來源時 fail closed，而不是退回假設值。
  assert.throws(
    () => resolveOfficialCapitalEvent({ official: event6669, policies: twsePolicies }),
    /沒有給 t187ap03_L 面額來源/,
  )
  const withoutCode = parseCompanyParValues([
    { '出表日期': '1150907', '公司代號': '3189', '普通股每股面額': '新台幣                 10.0000元' },
  ])
  assert.throws(
    () => resolveOfficialCapitalEvent({ official: event6669, policies: twsePolicies, parValues: withoutCode }),
    /查不到普通股面額，不得假設 10 元/,
  )
  assert.throws(() => parseCompanyParValues([]), /不是非空陣列/)
})

test('CA-05 事件日期必須是真日曆日且落在 (start, end]', () => {
  assert.equal(assertEventDateInWindow({
    label: '6669 weekly', date: '2026-09-02', windowStart: '2026-09-01', windowEnd: '2026-09-08',
  }), '2026-09-02')
  // 截止日以後的未來事件
  assert.throws(() => assertEventDateInWindow({
    label: '6669 weekly', date: '2026-09-10', windowStart: '2026-09-01', windowEnd: '2026-09-08',
  }), /不在視窗 \(2026-09-01, 2026-09-08\] 內/)
  // 起日當天（既有契約：當天開盤才買進，那天已經除息，不領這一筆）
  assert.throws(() => assertEventDateInWindow({
    label: '6669 weekly', date: '2026-09-01', windowStart: '2026-09-01', windowEnd: '2026-09-08',
  }), /不在視窗/)
  // 不存在的日曆日
  assert.throws(() => assertEventDateInWindow({
    label: '6669 weekly', date: '2026-02-30', windowStart: '2026-01-01', windowEnd: '2026-12-31',
  }), /不是實際存在的日曆日/)
  assert.throws(
    () => resolveOfficialCapitalEvent({ official: { ...event6669, event_date: '2026-02-30' }, policies: twsePolicies, parValues }),
    /不是實際存在的日曆日/,
  )
})
