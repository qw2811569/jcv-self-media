import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { parseArgs, quantile, collectAndCompute } from './collect-abf-valuation.mjs'

test('parseArgs: 預設值 + 覆寫 as-of/out', () => {
  const defaults = parseArgs([])
  assert.equal(defaults.asOf, '2026-09-07')
  assert.equal(defaults.out, '.tmp/curriculum-continuity-20260911/abf')

  const custom = parseArgs(['--as-of=2026-01-02', '--out=/tmp/foo'])
  assert.equal(custom.asOf, '2026-01-02')
  assert.equal(custom.out, '/tmp/foo')
})

test('parseArgs: 非 YYYY-MM-DD 一律 throw，不猜格式', () => {
  assert.throws(() => parseArgs(['--as-of=2026/01/02']), /YYYY-MM-DD/)
  assert.throws(() => parseArgs(['--as-of=today']), /YYYY-MM-DD/)
})

// Round 2 修正(1) 的迴歸測試：舊版 --as-of 2026-09-10（space 形式）被靜默 continue 吃掉，
// 仍沿用預設 2026-09-07 印成功；--as-of=2026-02-31 通過舊 regex（只驗格式不驗真日曆）。
test('parseArgs: space 形式參數要吃進去，不能靜默忽略', () => {
  const spaced = parseArgs(['--as-of', '2026-09-10', '--out', '/tmp/bar'])
  assert.equal(spaced.asOf, '2026-09-10')
  assert.equal(spaced.out, '/tmp/bar')
})

test('parseArgs: 非真日曆日期（2月31日）要 throw，不能通過只驗格式的 regex', () => {
  assert.throws(() => parseArgs(['--as-of=2026-02-31']), /valid YYYY-MM-DD calendar date/)
  assert.throws(() => parseArgs(['--as-of', '2026-02-31']), /valid YYYY-MM-DD calendar date/)
})

test('parseArgs: 未知參數 fail-closed，不靜默 continue', () => {
  assert.throws(() => parseArgs(['--wat=1']), /Unknown argument/)
  assert.throws(() => parseArgs(['--wat']), /Unknown argument|requires a value/)
})

test('parseArgs: as-of 早於歷史起點要 throw', () => {
  assert.throws(() => parseArgs(['--as-of=2020-01-01']), /before history start/)
})

test('quantile: percentile 用 <=current 比例，current 缺值回傳 null', () => {
  const q = quantile([1, 2, 3, 4, 5], 3)
  assert.equal(q.median, 3)
  assert.equal(q.percentile, 60) // 3 個 <=3 / 5 筆
  assert.equal(q.n, 5)

  const missing = quantile([1, 2, 3], null)
  assert.equal(missing.percentile, null)
})

function mkTmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'abf-valuation-test-'))
}

const FIXTURE_AS_OF = '2026-09-07'

// Round 2 修正(2)：loadDataset cache 檔名現在含 as_of（隔離不同截點快取），
// fixture 寫入路徑要跟著改，否則會踩到「快取不存在→試圖打真網路」而非讀到 fixture。
function writeFixtureDatasets(
  rawDir,
  ticker,
  { per, pbr, price, sharesIssued, monthsRevenue = 14, shareholdingRows, asOf = FIXTURE_AS_OF, skip = [] }
) {
  const valuation = [{ stock_id: ticker, date: asOf, PER: per, PBR: pbr, dividend_yield: 0 }]
  if (!skip.includes('valuation')) {
    fs.writeFileSync(path.join(rawDir, `valuation-${ticker}-${asOf}.json`), JSON.stringify(valuation))
  }

  const price_rows = [{ stock_id: ticker, date: asOf, close: price }]
  if (!skip.includes('price')) {
    fs.writeFileSync(path.join(rawDir, `price-${ticker}-${asOf}.json`), JSON.stringify(price_rows))
  }

  const shareholding = shareholdingRows ?? [
    { stock_id: ticker, date: asOf, NumberOfSharesIssued: sharesIssued, RecentlyDeclareDate: '2026-08-01' },
  ]
  if (!skip.includes('shareholding')) {
    fs.writeFileSync(path.join(rawDir, `shareholding-${ticker}-${asOf}.json`), JSON.stringify(shareholding))
  }

  const revenue = []
  let y = 2025
  let m = 6
  for (let i = 0; i < monthsRevenue; i++) {
    revenue.push({
      stock_id: ticker,
      date: new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10),
      revenue_year: y,
      revenue_month: m,
      revenue: 1_000_000_000,
      create_time: `${y}-${String(m).padStart(2, '0')}-05 00:00:00`,
    })
    m += 1
    if (m > 12) {
      m = 1
      y += 1
    }
  }
  if (!skip.includes('revenue')) {
    fs.writeFileSync(path.join(rawDir, `revenue-${ticker}-${asOf}.json`), JSON.stringify(revenue))
  }
}

function officialFixture({ ticker, price, per, pbr, sharesRow, basicShares, basicDate = '1150907' }) {
  return {
    per: [[ticker, '測試', String(price), '0.1', 114, String(per), String(pbr), '115/2']],
    shares: [[ticker, '測試', 'TW0000000000', String(sharesRow), '0', '0', 0, 0, '100', '100', '', '115/09/03']],
    basic: [{ 公司代號: ticker, 出表日期: basicDate, 已發行普通股數或TDR原股發行股數: String(basicShares) }],
  }
}

test('collectAndCompute: 三表股數一致才開 PS，否則 share-count-disagreement 不 guess', async () => {
  const rawDir = mkTmpDir()
  const ticker = '9999'
  writeFixtureDatasets(rawDir, ticker, { per: 10, pbr: 2, price: 100, sharesIssued: 500_000_000 })

  const official = officialFixture({
    ticker,
    price: 100,
    per: 10,
    pbr: 2,
    sharesRow: 500_000_000,
    basicShares: 400_000_000, // 故意不一致
  })

  const result = await collectAndCompute({ ticker, name: '測試公司' }, '2026-09-07', rawDir, official)
  assert.equal(result.metrics.PE.status, 'ready')
  assert.equal(result.metrics.PB.status, 'ready')
  assert.equal(result.metrics.PS.status, 'share-count-disagreement')
  assert.equal(result.metrics.PS.current, null)
  assert.match(result.metrics.PS.pending_reason, /股數口徑待對帳/)
  assert.equal(result.status, 'ready') // PE/PB 仍可用，不因 PS 一尺缺失整檔停擺
})

// Round 2 修正(bug 3) 的迴歸測試：fixture 只有 as_of 當天一筆價格，沒有任何歷史月末點
// （`ends` map 必然為空），舊版仍會標 status:'ready' 只是 percentile 為 null——看起來像
// 「算過了只是沒資料」，其實是完全沒算。現在要落獨立狀態，不能假裝 ready。
test('collectAndCompute: 三表股數一致但沒有可驗歷史月末點，PS 落 insufficient-verified-history 不假裝 ready', async () => {
  const rawDir = mkTmpDir()
  const ticker = '9998'
  writeFixtureDatasets(rawDir, ticker, { per: 10, pbr: 2, price: 100, sharesIssued: 500_000_000 })

  const official = officialFixture({
    ticker,
    price: 100,
    per: 10,
    pbr: 2,
    sharesRow: 500_000_000,
    basicShares: 500_000_000,
  })

  const result = await collectAndCompute({ ticker, name: '測試公司' }, '2026-09-07', rawDir, official)
  assert.equal(result.audit.shares.matched, true) // 股數三表本身沒問題
  assert.equal(result.metrics.PS.status, 'insufficient-verified-history')
  assert.equal(result.metrics.PS.current, null)
  assert.equal(result.metrics.PS.percentile, null)
  assert.deepEqual(result.metrics.PS.excluded_months, [])
  assert.match(result.metrics.PS.pending_reason, /實際可入分位 0 筆/)
  assert.equal(result.metrics.PE.status, 'ready') // PE/PB 不連坐
  assert.equal(result.metrics.PB.status, 'ready')
})

// Round 2 修正(bug 2) 的迴歸測試：股數三表對齊不代表 as_of 當天有完整 12 個月 TTM
// 營收可用。舊版把這個情況也塞進 share-count-disagreement，誤導下一個人去查股數
// （查了也查不出問題，因為股數本來就對得上）。
test('collectAndCompute: 股數三表對齊但缺完整 TTM 營收，PS 落 current-ttm-unavailable 不借用股數口徑文案', async () => {
  const rawDir = mkTmpDir()
  const ticker = '9993'
  writeFixtureDatasets(rawDir, ticker, {
    per: 10,
    pbr: 2,
    price: 100,
    sharesIssued: 500_000_000,
    monthsRevenue: 1, // 遠不足 12 個月 TTM，point() 對 latestPriceRow 必然回傳 null
  })

  const official = officialFixture({
    ticker,
    price: 100,
    per: 10,
    pbr: 2,
    sharesRow: 500_000_000,
    basicShares: 500_000_000,
  })

  const result = await collectAndCompute({ ticker, name: '測試公司' }, '2026-09-07', rawDir, official)
  assert.equal(result.audit.shares.matched, true)
  assert.equal(result.metrics.PS.status, 'current-ttm-unavailable')
  assert.equal(result.metrics.PS.current, null)
  assert.equal(result.metrics.PS.percentile, null)
  assert.match(result.metrics.PS.pending_reason, /缺完整 12 個月 TTM 營收/)
  assert.doesNotMatch(result.metrics.PS.pending_reason, /股數口徑待對帳/) // 不可借用股數衝突的誤導理由
  assert.equal(result.metrics.PE.status, 'ready') // PE/PB 不連坐
  assert.equal(result.metrics.PB.status, 'ready')
})

test('collectAndCompute: 官方 PER 交叉不符要 throw，不靜默吞', async () => {
  const rawDir = mkTmpDir()
  const ticker = '9997'
  writeFixtureDatasets(rawDir, ticker, { per: 10, pbr: 2, price: 100, sharesIssued: 500_000_000 })

  const official = officialFixture({
    ticker,
    price: 100,
    per: 99, // 故意不一致
    pbr: 2,
    sharesRow: 500_000_000,
    basicShares: 500_000_000,
  })

  await assert.rejects(
    () => collectAndCompute({ ticker, name: '測試公司' }, '2026-09-07', rawDir, official),
    /PER mismatch/
  )
})

test('collectAndCompute: 非正值本益比不 guess，落 non-positive-reference-earnings', async () => {
  const rawDir = mkTmpDir()
  const ticker = '9996'
  writeFixtureDatasets(rawDir, ticker, { per: -5, pbr: 2, price: 100, sharesIssued: 500_000_000 })

  const official = officialFixture({
    ticker,
    price: 100,
    per: -5,
    pbr: 2,
    sharesRow: 500_000_000,
    basicShares: 500_000_000,
  })

  const result = await collectAndCompute({ ticker, name: '測試公司' }, '2026-09-07', rawDir, official)
  assert.equal(result.metrics.PE.status, 'non-positive-reference-earnings')
  assert.equal(result.metrics.PE.current, null)
  assert.equal(result.metrics.PB.status, 'ready') // 另一尺不連坐
})

// Round 2 修正(bug 1) 的迴歸測試：loadDataset 的 cache validate() 舊版只驗 r.date > asOf，
// 沒驗 r.date < startDate——換 as_of 或視窗時，混進視窗外的舊列會靜默污染分位，不會被擋。
// 現在兩端都驗，混進視窗外的列直接 throw 逼重抓，不吃錯範圍的 cache。
test('collectAndCompute: cache 內混入早於視窗起點的列要 throw，不靜默污染分位', async () => {
  const rawDir = mkTmpDir()
  const ticker = '9992'
  writeFixtureDatasets(rawDir, ticker, { per: 10, pbr: 2, price: 100, sharesIssued: 500_000_000, skip: ['price'] })
  // 手寫壞 cache：混入一筆遠早於視窗起點（START_PRICE=2023-09-01）的列，模擬視窗外污染。
  fs.writeFileSync(
    path.join(rawDir, `price-${ticker}-2026-09-07.json`),
    JSON.stringify([
      { stock_id: ticker, date: '2020-01-01', close: 50 },
      { stock_id: ticker, date: '2026-09-07', close: 100 },
    ])
  )

  const official = officialFixture({
    ticker,
    price: 100,
    per: 10,
    pbr: 2,
    sharesRow: 500_000_000,
    basicShares: 500_000_000,
  })

  await assert.rejects(
    () => collectAndCompute({ ticker, name: '測試公司' }, '2026-09-07', rawDir, official),
    /Invalid price series/
  )
  for (const date of ['2026-02-31', '2026-9-01', undefined]) {
    fs.writeFileSync(path.join(rawDir, `price-${ticker}-2026-09-07.json`), JSON.stringify([
      { stock_id: ticker, date, close: 50 },
      { stock_id: ticker, date: '2026-09-07', close: 100 },
    ]))
    await assert.rejects(() => collectAndCompute({ ticker, name: '測試公司' }, '2026-09-07', rawDir, official), /Invalid price series/)
  }
})

// Round 2 修正(4) 的迴歸測試：舊版把 shareholding/revenue 塞進同一個 Promise.all，
// 任一失敗會讓整家公司 throw，跟報告聲稱的「三尺獨立、缺一尺不連坐」矛盾。
test('collectAndCompute: shareholding 資料源失敗只擋 PS，PE/PB 不連坐；理由不可誤用股數衝突文案', async () => {
  const rawDir = mkTmpDir()
  const ticker = '9995'
  writeFixtureDatasets(rawDir, ticker, {
    per: 10,
    pbr: 2,
    price: 100,
    sharesIssued: 500_000_000,
    skip: ['shareholding'],
  })
  // 壞快取（非陣列）模擬 collector 路徑真的失敗，不必打真網路就能讓 validate() throw。
  fs.writeFileSync(path.join(rawDir, `shareholding-${ticker}-2026-09-07.json`), JSON.stringify({ oops: true }))

  const official = officialFixture({
    ticker,
    price: 100,
    per: 10,
    pbr: 2,
    sharesRow: 500_000_000,
    basicShares: 500_000_000,
  })

  const result = await collectAndCompute({ ticker, name: '測試公司' }, '2026-09-07', rawDir, official)
  assert.equal(result.metrics.PE.status, 'ready')
  assert.equal(result.metrics.PB.status, 'ready')
  assert.equal(result.metrics.PS.status, 'source-unavailable')
  assert.equal(result.metrics.PS.current, null)
  assert.match(result.metrics.PS.pending_reason, /資料源不可用/)
  assert.doesNotMatch(result.metrics.PS.pending_reason, /股數口徑待對帳/) // 不可借用股數衝突的誤導理由
  assert.equal(result.status, 'ready')
})

// Round 2 修正(3) 的迴歸測試：公司基本資料的「出表日期」（ROC）換算成 as_of 後要相等，
// 用今天的 basic 表比對過去某天的股數不算同截點三表驗證。
test('collectAndCompute: 股數數字三邊一致但 basic 出表日期換算後不等於 as_of，PS 仍要停用', async () => {
  const rawDir = mkTmpDir()
  const ticker = '9994'
  writeFixtureDatasets(rawDir, ticker, { per: 10, pbr: 2, price: 100, sharesIssued: 500_000_000 })

  const official = officialFixture({
    ticker,
    price: 100,
    per: 10,
    pbr: 2,
    sharesRow: 500_000_000,
    basicShares: 500_000_000, // 數字對得上
    basicDate: '1150801', // 但出表日期是 2026-08-01，不是 as_of 2026-09-07
  })

  const result = await collectAndCompute({ ticker, name: '測試公司' }, '2026-09-07', rawDir, official)
  assert.equal(result.metrics.PS.status, 'share-count-disagreement')
  assert.equal(result.audit.shares.matched, false)
  assert.equal(result.audit.shares.basic_date_iso, '2026-08-01')
  assert.match(result.metrics.PS.pending_reason, /非同截點/)
  assert.equal(result.metrics.PE.status, 'ready') // PE/PB 不受影響
})

// Round 2 修正(6) 的迴歸測試：用真實封存的 3189 資料重現 Codex 獨立核出的
// 2026-03-17 股數跳變（456,925,960 → 526,925,960，+15.32%），該月要從 PS 分位
// 統計排除、但明列在 excluded_unverified_months，不是直接消音丟棄。
test('collectAndCompute: 真實 3189 資料要排除 2026-03 無第二來源核對的股數跳變月份', async (t) => {
  const REAL_RAW = path.resolve(import.meta.dirname, '../../../..', '.tmp/curriculum-continuity-20260911/abf/raw')
  const ticker = '3189'
  const asOf = '2026-09-07'
  if (!fs.existsSync(path.join(REAL_RAW, `shareholding-${ticker}-${asOf}.json`))) {
    // 封存 raw 不在（例如乾淨 checkout），跳過這條真實資料迴歸測試，不假裝驗過。
    t.skip('封存raw尚未解開；此案未執行，不當成驗證通過')
    return
  }
  const rawDir = mkTmpDir()
  for (const key of ['valuation', 'price', 'shareholding', 'revenue']) {
    fs.copyFileSync(
      path.join(REAL_RAW, `${key}-${ticker}-${asOf}.json`),
      path.join(rawDir, `${key}-${ticker}-${asOf}.json`)
    )
  }
  const official = {
    per: JSON.parse(fs.readFileSync(path.join(REAL_RAW, 'twse-per.json'))).data,
    shares: JSON.parse(fs.readFileSync(path.join(REAL_RAW, 'twse-shares.json'))).data,
    basic: JSON.parse(fs.readFileSync(path.join(REAL_RAW, 'twse-basic.json'))),
  }

  const result = await collectAndCompute({ ticker, name: '景碩' }, asOf, rawDir, official)
  assert.equal(result.metrics.PS.status, 'ready')
  const flagged = result.metrics.PS.excluded_unverified_months
  assert.ok(Array.isArray(flagged) && flagged.length >= 1, 'expected at least one flagged month')
  const march = flagged.find((e) => e.month === '2026-03')
  assert.ok(march, `expected 2026-03 in excluded_unverified_months, got ${JSON.stringify(flagged)}`)
  assert.ok(march.pct > 10, `expected >10% jump, got ${march.pct}`)
  assert.equal(march.from, 456925960)
  assert.equal(march.to, 526925960)
  // excluded_months 是給 canonical 用的扁平字串清單，要含事件排除月份（不只 excluded_unverified_months 的物件形式）。
  assert.ok(Array.isArray(result.metrics.PS.excluded_months))
  assert.ok(result.metrics.PS.excluded_months.includes('2026-03'))
})
