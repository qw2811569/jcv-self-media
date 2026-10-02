#!/usr/bin/env node
// verify-weekly-scorecard.mjs 的 `--data-only`：資料檢查全留、只拿掉 HTML／出圖檢查。
//
// fixture 用 `--artifact-dir` 指到 temp dir，`--episode` 仍要指一個真的存在的集目錄
// （`episodeContext` 有 mustExist）。釘住的 universe 版本刻意用假值，讓 live drift 恆為
// 「已變動」——drift 只是資訊，但這樣測試就不受 tracking-universe.md 之後換股影響。

import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

import { archiveOfficialDocument } from './lib/official-capital-events.mjs'

const verifier = path.join(import.meta.dirname, 'verify-weekly-scorecard.mjs')
const podcastDir = path.resolve(import.meta.dirname, '..')
const EPISODE = 'ep49'
const EPISODE_LABEL = 'EP49'

// 星期標籤全部寫死，不從被測程式的 dateLabel() 反推——expected 從 actual 的來源取，
// 兩邊一起錯的時候測試會照樣全綠。
const WEEK_START = '2026-09-02'
const FULL_END = '2026-09-09'
const PARTIAL_END = '2026-09-07'
const LABEL = {
  '2026-09-02': '2026-09-02（星期三）',
  '2026-09-07': '2026-09-07（星期一）',
  '2026-09-09': '2026-09-09（星期三）',
}

// 官方原件 fixture。**手寫官方那一列**，不從 payload 反推——
// 反推等於讓 verifier 的「獨立地面」跟被驗資料同源，任何漏件／改值都比不出來。
// 9999 那一列是填充：整個市場的除權息表不可能一筆都沒有，parse 出 0 筆本身就該紅。
const FILLER_OFFICIAL_ROW = ['115年08月05日', '9999', '填充', '200.00', '190.00', '10.000000', '息']
const TWSE_OFFICIAL_FIELDS = [
  '資料日期', '股票代號', '股票名稱', '除權息前收盤價', '除權息參考價', '權值+息值', '權/息',
]
const TPEX_OFFICIAL_FIELDS = [
  '除權息日期', '代號', '名稱', '除權息前收盤價', '除權息參考價', '權值', '息值', '權值+息值',
  '權/息', '現金股利', '每仟股無償配股', '現金增資股數',
]

function officialDocuments({ twseRows = [], policies = [], profiles = [] } = {}) {
  const archive = (id, payload) => archiveOfficialDocument({
    id,
    url: `fixture://${id}`,
    body: JSON.stringify(payload),
    fetchedAt: '2026-09-09 18:00:00',
  })
  return [
    archive('twse_twt49u', { fields: TWSE_OFFICIAL_FIELDS, data: [FILLER_OFFICIAL_ROW, ...twseRows] }),
    archive('tpex_exdailyq', { tables: [{ fields: TPEX_OFFICIAL_FIELDS, data: [] }] }),
    archive('twse_t187ap45_L', policies),
    archive('twse_t187ap03_L', profiles.length ? profiles : [
      { '出表日期': '1150908', '公司代號': '2330', '普通股每股面額': '新台幣                 10.0000元' },
    ]),
  ]
}

/** 官方那一列 → 掃描摘要應該長的樣子。producer 該產什麼，這裡就產什麼。 */
function scanEventsFor(twseRows, universeCodes, scannedFrom, end) {
  return twseRows
    .filter((row) => universeCodes.includes(row[1]))
    .map((row) => {
      const [, month, day] = row[0].match(/^(\d{3})年(\d{2})月(\d{2})日$/).slice(0)
      return {
        code: row[1],
        event_date: `${Number(row[0].slice(0, 3)) + 1911}-${month}-${day}`,
        kind: row[6],
        dataset: 'TWSE TWT49U 除權除息計算結果表官方抽核',
      }
    })
    .filter((event) => event.event_date > scannedFrom && event.event_date <= end)
}

function scorecardData({
  end = FULL_END,
  mutate = (payload) => payload,
  twseRows = [],
  policies = [],
  profiles = [],
} = {}) {
  const row = (code, name) => ({
    code,
    name,
    status: 'hold',
    status_label: '續抱',
    discipline_marker: '追蹤',
    start_date: '2026-08-01',
    official_crosscheck: { status: 'match' },
    cumulative: {
      close_start: 100,
      close_end: 110,
      cash_dividend_per_share: 0,
      stock_dividend_ratio: 0,
      published_return_pct: 10,
      debug_raw_return_pct: 10,
      display_return_pct: 10,
      events: [],
    },
    weekly: {
      close_start: 105,
      close_end: 107.1,
      cash_dividend_per_share: 0,
      stock_dividend_ratio: 0,
      published_return_pct: 2,
      debug_raw_return_pct: 2,
      display_return_pct: 2,
      events: [],
    },
  })
  return mutate({
    // schema_version 決定 verify 要驗到哪一層；不宣告版本會被 fail closed，
    // 所以 fixture 不能省略它（省略＝在測一個 producer 不會產出的形狀）。
    schema_version: 2,
    official_source_documents: officialDocuments({ twseRows, policies, profiles }),
    official_capital_event_scan: {
      twse_url: 'fixture://twse_twt49u',
      tpex_url: 'fixture://tpex_exdailyq',
      scanned_from: '2026-08-01',
      scanned_to: end,
      official_row_count: 1 + twseRows.length,
      universe_events: scanEventsFor(twseRows, ['2330', '2454'], '2026-08-01', end),
    },
    episode: EPISODE_LABEL,
    window: {
      week_start: WEEK_START,
      end,
      week_start_label: LABEL[WEEK_START],
      end_label: LABEL[end],
    },
    universe: {
      count: 2,
      version: 'fixture-universe-v0',
      codes: ['2330', '2454'],
    },
    rows: [row('2330', '台積電'), row('2454', '聯發科')],
  })
}

function csvFor(data) {
  const headers = [
    'code', 'name', 'cumulative_published_return_pct', 'weekly_published_return_pct',
    'status', 'status_label', 'discipline_marker', 'week_start',
  ]
  const body = data.rows.map((entry) => [
    entry.code,
    entry.name,
    entry.cumulative.display_return_pct.toFixed(2),
    entry.weekly.display_return_pct.toFixed(2),
    entry.status,
    entry.status_label,
    entry.discipline_marker,
    data.window.week_start,
  ].join(','))
  return `${[headers.join(','), ...body].join('\n')}\n`
}

function htmlFor(data) {
  const rows = data.rows.map((entry) => (
    `<div class="tr" data-code="${entry.code}" data-cum="${entry.cumulative.display_return_pct.toFixed(2)}"`
    + ` data-week="${entry.weekly.display_return_pct.toFixed(2)}"><span class="nm">${entry.name}</span></div>`
  )).join('\n')
  return [
    '<div class="card">',
    `<h1>${EPISODE_LABEL} 每週對帳單 ${data.window.end_label}</h1>`,
    rows,
    '<div class="se">本週沒有結算退出</div>',
    '</div>',
  ].join('\n')
}

function makeArtifacts(t, { end = FULL_END, mutate, csv, html = null, twseRows, policies, profiles } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'verify-weekly-scorecard-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const data = scorecardData({ end, mutate, twseRows, policies, profiles })
  fs.writeFileSync(
    path.join(dir, `weekly-scorecard-${end}-data.json`),
    `${JSON.stringify(data, null, 2)}\n`,
  )
  fs.writeFileSync(
    path.join(dir, `weekly-scorecard-${end}-data.csv`),
    csv ? csv(data) : csvFor(data),
  )
  if (html !== null) {
    fs.writeFileSync(path.join(dir, `${EPISODE_LABEL}-每週對帳單-${end}.html`), html(data))
  }
  return dir
}

function run(dir, extraArgs = []) {
  const child = spawnSync(
    process.execPath,
    [verifier, '--episode', EPISODE, '--artifact-dir', dir, ...extraArgs],
    { cwd: podcastDir, encoding: 'utf8' },
  )
  const jsonStart = child.stdout.indexOf('{')
  return {
    ...child,
    report: jsonStart === -1 ? null : JSON.parse(child.stdout.slice(jsonStart)),
  }
}

test('--data-only：沒有 HTML 也通過，但印的是 DATA_READY 不是 PASS', (t) => {
  const dir = makeArtifacts(t)
  const result = run(dir, ['--data-only'])
  assert.equal(result.status, 0, `${result.stdout}${result.stderr}`)
  assert.equal(result.report.status, 'DATA_READY')
  assert.equal(result.report.mode, 'data-only')
  assert.equal(result.report.render_checks, 'skipped')
  // 沒驗到的東西不准掛名：HTML 一致性欄位必須整個不存在，而不是印 null。
  assert.equal(Object.hasOwn(result.report, 'json_csv_html_return_consistency'), false)
  assert.equal(result.report.json_csv_return_consistency, '2/2')
  assert.equal(Object.hasOwn(result.report, 'complete_date_weekday_labels'), false)
  assert.equal(Object.hasOwn(result.report, 'empty_exit_state'), false)
  assert.doesNotMatch(result.stdout, /"status": "PASS"/u)
  // 資料面的檢查有真的跑：官方抽核與重算結果都在報告裡。
  assert.equal(result.report.official_price_crosscheck, '2/2 match')
  assert.equal(result.report.window_completeness, 'full(derived)')
})

test('同一份 artifact 在預設 full 模式必須 FAIL：HTML 是必要輸入', (t) => {
  const dir = makeArtifacts(t)
  const result = run(dir)
  assert.notEqual(result.status, 0)
  assert.match(result.stderr + result.stdout, /缺驗證輸入/u)
  assert.match(result.stderr + result.stdout, /EP49-每週對帳單-2026-09-09\.html/u)
})

test('full 模式有合法 HTML 時仍 PASS，預設行為沒被 data-only 改掉', (t) => {
  const dir = makeArtifacts(t, { html: htmlFor })
  const result = run(dir)
  assert.equal(result.status, 0, `${result.stdout}${result.stderr}`)
  assert.equal(result.report.status, 'PASS')
  assert.equal(result.report.mode, 'full')
  assert.equal(result.report.render_checks, 'verified')
  assert.equal(result.report.json_csv_html_return_consistency, '2/2')
  assert.equal(result.report.complete_date_weekday_labels, '1 PASS')
})

test('HTML 被竄改：full 抓得到，data-only 明說自己沒看——邊界要可反證', (t) => {
  const tamper = (data) => htmlFor(data).replace('data-cum="10.00"', 'data-cum="20.00"')
  const dir = makeArtifacts(t, { html: tamper })
  const full = run(dir)
  assert.notEqual(full.status, 0)
  assert.match(full.stderr + full.stdout, /HTML data attribute 與 JSON 不一致/u)

  const dataOnly = run(dir, ['--data-only'])
  assert.equal(dataOnly.status, 0, `${dataOnly.stdout}${dataOnly.stderr}`)
  assert.equal(dataOnly.report.status, 'DATA_READY')
  assert.equal(dataOnly.report.render_checks, 'skipped')
})

test('--data-only：JSON 報酬被灌水仍 FAIL（端點重算沒被拿掉）', (t) => {
  const dir = makeArtifacts(t, {
    mutate: (payload) => {
      payload.rows[0].cumulative.published_return_pct = 20
      payload.rows[0].cumulative.debug_raw_return_pct = 20
      payload.rows[0].cumulative.display_return_pct = 20
      return payload
    },
  })
  const result = run(dir, ['--data-only'])
  assert.notEqual(result.status, 0)
  assert.match(result.stderr + result.stdout, /published_return_pct=20 與端點重算/u)
})

test('--data-only：CSV 與 JSON 對不上仍 FAIL', (t) => {
  const dir = makeArtifacts(t, {
    csv: (data) => csvFor(data).replace('2330,台積電,10.00', '2330,台積電,12.00'),
  })
  const result = run(dir, ['--data-only'])
  assert.notEqual(result.status, 0)
  assert.match(result.stderr + result.stdout, /2330 累計報酬 JSON\/CSV 不一致/u)
})

test('--data-only：CSV 少一列仍 FAIL（釘住的 universe.count 還在把關）', (t) => {
  const dir = makeArtifacts(t, {
    csv: (data) => csvFor(data).split('\n').filter((line) => !line.startsWith('2454')).join('\n'),
  })
  const result = run(dir, ['--data-only'])
  assert.notEqual(result.status, 0)
  assert.match(result.stderr + result.stdout, /universe\.count=2 不符/u)
})

test('--data-only：官方抽核不是 match 仍 FAIL（原始官方價檢查沒被跳過）', (t) => {
  const dir = makeArtifacts(t, {
    mutate: (payload) => {
      payload.rows[1].official_crosscheck = { status: 'mismatch' }
      return payload
    },
  })
  const result = run(dir, ['--data-only'])
  assert.notEqual(result.status, 0)
  assert.match(result.stderr + result.stdout, /2454 官方抽核不是 match/u)
})

// 官方那一列（手寫）：2330 2026-09-04 除息，前收 105、參考價 102、息值 3。
const CASH_OFFICIAL_ROW = ['115年09月04日', '2330', '台積電', '105.00', '102.00', '3.000000', '息']

test('--data-only：有現金股利但還原沒生效仍 FAIL（公司行動視窗照驗）', (t) => {
  const dir = makeArtifacts(t, {
    twseRows: [CASH_OFFICIAL_ROW],
    mutate: (payload) => {
      const weekly = payload.rows[0].weekly
      weekly.events = [{
        date: '2026-09-04',
        date_label: '2026-09-04（星期五）',
        type_label: '除息',
        cash_dividend_per_share: 3,
        stock_dividend_ratio: 0,
        official_event_kind: '息',
        official_prior_close: 105,
        official_reference_price: 102,
        official_rights_and_dividend_value: 3,
        amount_source: 'TWSE TWT49U 除權除息計算結果表官方抽核',
      }]
      weekly.cash_dividend_per_share = 3
      return payload
    },
  })
  const result = run(dir, ['--data-only'])
  assert.notEqual(result.status, 0)
  assert.match(result.stderr + result.stdout, /有現金股利，但 published return 與 raw 完全相同/u)
})

test('--data-only：視窗未走滿時明講 partial，不冒充完整就緒', (t) => {
  const dir = makeArtifacts(t, { end: PARTIAL_END })
  const result = run(dir, ['--data-only'])
  assert.equal(result.status, 0, `${result.stdout}${result.stderr}`)
  assert.equal(result.report.status, 'DATA_READY_PARTIAL_WINDOW')
  assert.equal(result.report.window_completeness, 'partial(derived)')
  assert.equal(result.report.window_end, PARTIAL_END)
  assert.match(result.stdout, /本集視窗未走滿/u)
})

test('--data-only 重複給就報錯，不靜靜吃掉', (t) => {
  const dir = makeArtifacts(t)
  const result = run(dir, ['--data-only', '--data-only'])
  assert.equal(result.status, 2)
  assert.match(result.stderr, /參數不可重複：--data-only/u)
})


// ---- schema v2：配股率必須由 verify 自己從官方權值重算 ----------------------
// 下面這組刻意用整數比例（配股率 1.0＝1 股配 1 股），讓 expected 不必跟被測程式共用
// 任何四捨五入路徑；官方權值 50 是照交易所公式 100 − 100/(1+1) 手算出來的。
const STOCK_EVENT = {
  date: '2026-09-04',
  date_label: '2026-09-04（星期五）',
  type: 'stock_dividend',
  type_label: '除權',
  cash_dividend_per_share: 0,
  stock_dividend_ratio: 1,
  official_event_kind: '權',
  official_prior_close: 100,
  official_reference_price: 50,
  official_rights_and_dividend_value: 50,
  amount_source: 'TWSE TWT49U 除權除息計算結果表官方抽核',
}

// 官方那一列（手寫）：2330 2026-09-04 除權，前收 100、參考價 50、權值+息值 50。
// 申報配股 10.0 元/股 ÷ 官方面額 10 元 = 配股率 1.0，重建 100 − 100/(1+1) = 50 ✓。
const STOCK_OFFICIAL_ROW = ['115年09月04日', '2330', '台積電', '100.00', '50.00', '50.000000', '權']
const STOCK_POLICIES = [{
  '公司代號': '2330', '股利年度': '115', '決議（擬議）進度': '股東會確認',
  '股東配發-盈餘分配之現金股利(元/股)': '0.0',
  '股東配發-法定盈餘公積發放之現金(元/股)': '0.0',
  '股東配發-資本公積發放之現金(元/股)': '0.0',
  '股東配發-盈餘轉增資配股(元/股)': '10.0',
  '股東配發-法定盈餘公積轉增資配股(元/股)': '0.0',
  '股東配發-資本公積轉增資配股(元/股)': '0.0',
}]
const stockArtifactOptions = { twseRows: [STOCK_OFFICIAL_ROW], policies: STOCK_POLICIES }

function withStockEvent(extra = () => {}) {
  return (payload) => {
    const target = payload.rows[0]
    for (const window of ['cumulative', 'weekly']) {
      target[window].close_start = 100
      target[window].close_end = 60
      target[window].cash_dividend_per_share = 0
      target[window].stock_dividend_ratio = 1
      target[window].published_return_pct = 20
      target[window].display_return_pct = 20
      target[window].debug_raw_return_pct = -40
      target[window].events = [{ ...STOCK_EVENT }]
    }
    payload.official_capital_event_scan.universe_events = [{
      code: target.code,
      event_date: STOCK_EVENT.date,
      event_date_label: STOCK_EVENT.date_label,
      kind: '權',
      dataset: 'TWSE TWT49U 除權除息計算結果表官方抽核',
    }]
    extra(payload)
    return payload
  }
}

test('schema v2：配股事件形狀正確時通過（gate 的綠側 witness）', (t) => {
  const csv = (data) => csvFor(data)
  const dir = makeArtifacts(t, { ...stockArtifactOptions, mutate: withStockEvent(), csv })
  const result = run(dir, ['--data-only'])
  assert.equal(result.status, 0, `${result.stdout}${result.stderr}`)
  assert.equal(result.report.status, 'DATA_READY')
  // 純除權不得印成「除權 0.00 元」——摘要要講配股，不是講一個 0
  assert.match(result.report.weekly_events[0], /除權 配股 1000\.0000 股\/千股/u)
})

test('schema v2：配股率被改動，verify 自己用官方權值重算就抓得到', (t) => {
  const dir = makeArtifacts(t, {
    ...stockArtifactOptions,
    mutate: withStockEvent((payload) => {
      // 把事件與彙總一起改成自洽的錯值——只比欄位關係的檢查全部看不出來
      for (const window of ['cumulative', 'weekly']) {
        payload.rows[0][window].events[0].stock_dividend_ratio = 1.2
        payload.rows[0][window].stock_dividend_ratio = 1.2
        payload.rows[0][window].published_return_pct = 32
        payload.rows[0][window].display_return_pct = 32
      }
    }),
    csv: (data) => csvFor(data),
  })
  const result = run(dir, ['--data-only'])
  assert.notEqual(result.status, 0)
  assert.match(result.stderr + result.stdout, /重建權值\+息值/u)
})

test('schema v2：官方原件有、兩個窗都漏掉就必紅（連 producer 掃描摘要一起漏也一樣）', (t) => {
  const dir = makeArtifacts(t, {
    ...stockArtifactOptions,
    mutate: withStockEvent((payload) => {
      for (const window of ['cumulative', 'weekly']) {
        payload.rows[0][window].events = []
        payload.rows[0][window].stock_dividend_ratio = 0
        payload.rows[0][window].published_return_pct = -40
        payload.rows[0][window].display_return_pct = -40
      }
      // CA-03a：producer 的掃描摘要跟事件清單一起漏。兩份都是 producer 產的，
      // 互證不出東西；期望集合必須來自封存的官方原件。
      payload.official_capital_event_scan.universe_events = []
    }),
    csv: (data) => csvFor(data),
  })
  const result = run(dir, ['--data-only'])
  assert.notEqual(result.status, 0)
  assert.match(result.stderr + result.stdout, /事件集合與官方原件不一致/u)
  assert.match(result.stderr + result.stdout, /官方有而這裡缺=\[2026-09-04\]/u)
})

test('CA-01 schema v2：只有週窗漏掉事件、累計與掃描摘要都正確，仍必紅', (t) => {
  const dir = makeArtifacts(t, {
    ...stockArtifactOptions,
    mutate: withStockEvent((payload) => {
      const weekly = payload.rows[0].weekly
      weekly.events = []
      weekly.stock_dividend_ratio = 0
      weekly.published_return_pct = -40
      weekly.display_return_pct = -40
    }),
    csv: (data) => csvFor(data),
  })
  const result = run(dir, ['--data-only'])
  assert.notEqual(result.status, 0)
  assert.match(result.stderr + result.stdout, /2330 weekly \(2026-09-02, 2026-09-09\] 事件集合與官方原件不一致/u)
})

test('CA-02 schema v2：同日事件重複兩筆、彙總自洽，仍必紅（股數不得複利兩次）', (t) => {
  const dir = makeArtifacts(t, {
    ...stockArtifactOptions,
    mutate: withStockEvent((payload) => {
      for (const window of ['cumulative', 'weekly']) {
        const section = payload.rows[0][window]
        section.events = [{ ...STOCK_EVENT }, { ...STOCK_EVENT }]
        section.stock_dividend_ratio = 3
        section.published_return_pct = 140
        section.display_return_pct = 140
      }
    }),
    csv: (data) => csvFor(data),
  })
  const result = run(dir, ['--data-only'])
  assert.notEqual(result.status, 0)
  assert.match(result.stderr + result.stdout, /有同一天的重複事件：2026-09-04/u)
})

test('CA-03 schema v2：payload 內部自洽但與官方原件對不上，仍必紅', (t) => {
  const dir = makeArtifacts(t, {
    ...stockArtifactOptions,
    mutate: withStockEvent((payload) => {
      // 配股率 1.5 搭官方權值 60：100 − 100/(1+1.5) = 60，payload 自己重建得出來。
      // 但原件寫的是 50，所以只有「回去看原件」的檢查殺得掉。
      for (const window of ['cumulative', 'weekly']) {
        const section = payload.rows[0][window]
        section.events[0].stock_dividend_ratio = 1.5
        section.events[0].official_rights_and_dividend_value = 60
        section.events[0].official_reference_price = 40
        section.stock_dividend_ratio = 1.5
        section.published_return_pct = 50
        section.display_return_pct = 50
      }
    }),
    csv: (data) => csvFor(data),
  })
  const result = run(dir, ['--data-only'])
  assert.notEqual(result.status, 0)
  assert.match(result.stderr + result.stdout, /但封存官方原件寫的是/u)
})

test('CA-03 schema v2：完全不封存官方原件＝沒有獨立地面，必紅', (t) => {
  const dir = makeArtifacts(t, {
    ...stockArtifactOptions,
    mutate: withStockEvent((payload) => {
      delete payload.official_source_documents
    }),
    csv: (data) => csvFor(data),
  })
  const result = run(dir, ['--data-only'])
  assert.notEqual(result.status, 0)
  assert.match(result.stderr + result.stdout, /缺 official_source_documents/u)
})

test('CA-03 schema v2：封存原件被動過（SHA 對不上）必紅', (t) => {
  const dir = makeArtifacts(t, {
    ...stockArtifactOptions,
    mutate: withStockEvent((payload) => {
      const doc = payload.official_source_documents.find((entry) => entry.id === 'twse_twt49u')
      doc.sha256 = 'f'.repeat(64)
    }),
    csv: (data) => csvFor(data),
  })
  const result = run(dir, ['--data-only'])
  assert.notEqual(result.status, 0)
  assert.match(result.stderr + result.stdout, /還原後 SHA-256/u)
})

test('CA-05 schema v2：封存查詢窗蓋不住最早的累計起日就必紅（沒查到 ≠ 沒有）', (t) => {
  const dir = makeArtifacts(t, {
    ...stockArtifactOptions,
    mutate: withStockEvent((payload) => {
      payload.official_capital_event_scan.scanned_from = '2026-09-03'
    }),
    csv: (data) => csvFor(data),
  })
  const result = run(dir, ['--data-only'])
  assert.notEqual(result.status, 0)
  assert.match(result.stderr + result.stdout, /查詢窗蓋不住的期間/u)
})

test('CA-05 schema v2：事件日期跑到截止日之後就必紅', (t) => {
  const dir = makeArtifacts(t, {
    twseRows: [['115年09月11日', '2330', '台積電', '100.00', '50.00', '50.000000', '權']],
    policies: STOCK_POLICIES,
    mutate: withStockEvent((payload) => {
      for (const window of ['cumulative', 'weekly']) {
        payload.rows[0][window].events[0].date = '2026-09-11'
        payload.rows[0][window].events[0].date_label = '2026-09-11（星期五）'
      }
    }),
    csv: (data) => csvFor(data),
  })
  const result = run(dir, ['--data-only'])
  assert.notEqual(result.status, 0)
  assert.match(result.stderr + result.stdout, /不在視窗 \(2026-09-02, 2026-09-09\] 內/u)
})

test('schema v2：彙總值與事件清單對不上就必紅', (t) => {
  const dir = makeArtifacts(t, {
    ...stockArtifactOptions,
    mutate: withStockEvent((payload) => {
      payload.rows[0].weekly.events[0].stock_dividend_ratio = 0.5
    }),
    csv: (data) => csvFor(data),
  })
  const result = run(dir, ['--data-only'])
  assert.notEqual(result.status, 0)
  assert.match(result.stderr + result.stdout, /依事件逐日重放得到/u)
})

test('schema v2：官方標示「權」卻記成沒有配股就必紅', (t) => {
  const dir = makeArtifacts(t, {
    ...stockArtifactOptions,
    mutate: withStockEvent((payload) => {
      for (const window of ['cumulative', 'weekly']) {
        payload.rows[0][window].events[0].stock_dividend_ratio = 0
        payload.rows[0][window].events[0].cash_dividend_per_share = 50
        payload.rows[0][window].stock_dividend_ratio = 0
        payload.rows[0][window].cash_dividend_per_share = 50
        payload.rows[0][window].published_return_pct = -10
        payload.rows[0][window].display_return_pct = -10
      }
    }),
    csv: (data) => csvFor(data),
  })
  const result = run(dir, ['--data-only'])
  assert.notEqual(result.status, 0)
  assert.match(result.stderr + result.stdout, /官方標示「權」/u)
})

test('未知 schema_version 一律 fail closed，不當成舊版放行', (t) => {
  const dir = makeArtifacts(t, {
    mutate: (payload) => {
      delete payload.schema_version
      return payload
    },
  })
  const result = run(dir, ['--data-only'])
  assert.notEqual(result.status, 0)
  assert.match(result.stderr + result.stdout, /不認得的 schema_version/u)
})

test('schema v1 歷史快照仍可驗，但不要求官方事件欄位', (t) => {
  const dir = makeArtifacts(t, {
    mutate: (payload) => {
      payload.schema_version = 1
      delete payload.official_capital_event_scan
      return payload
    },
  })
  const result = run(dir, ['--data-only'])
  assert.equal(result.status, 0, `${result.stdout}${result.stderr}`)
  assert.equal(result.report.status, 'DATA_READY')
})

test('CA-03d schema 降級旁路：EP52 起自報 v1 不得跳過官方原件那層', (t) => {
  // 只看 payload 的 schema_version＝把「要不要被獨立驗證」交給被驗方決定。
  // 實測同一份 EP53 真資料改成 v1、刪 official_source_documents、清空 weekly 配股
  // 並把 CSV 一起重算成 −70%，舊版 verifier 仍回 DATA_READY。
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'verify-weekly-scorecard-downgrade-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const data = scorecardData({ ...stockArtifactOptions, mutate: withStockEvent() })
  data.episode = 'EP53'
  data.schema_version = 1
  delete data.official_source_documents
  for (const window of ['cumulative', 'weekly']) {
    data.rows[0][window].events = []
    data.rows[0][window].stock_dividend_ratio = 0
    data.rows[0][window].published_return_pct = -40
    data.rows[0][window].display_return_pct = -40
  }
  fs.writeFileSync(path.join(dir, `weekly-scorecard-${FULL_END}-data.json`), `${JSON.stringify(data, null, 2)}\n`)
  fs.writeFileSync(path.join(dir, `weekly-scorecard-${FULL_END}-data.csv`), csvFor(data))
  const child = spawnSync(
    process.execPath,
    [verifier, '--episode', 'ep53', '--artifact-dir', dir, '--data-only'],
    { cwd: podcastDir, encoding: 'utf8' },
  )
  assert.notEqual(child.status, 0)
  assert.match(child.stderr + child.stdout, /EP53 宣告 schema_version=1，但 EP52 起一律要 schema v2/u)
})

test('CA-03d 下限就是 52：EP52 自報 v1 也擋，不是只擋 EP53', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'verify-weekly-scorecard-ep52-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const data = scorecardData()
  data.episode = 'EP52'
  data.schema_version = 1
  delete data.official_source_documents
  fs.writeFileSync(path.join(dir, `weekly-scorecard-${FULL_END}-data.json`), `${JSON.stringify(data, null, 2)}\n`)
  fs.writeFileSync(path.join(dir, `weekly-scorecard-${FULL_END}-data.csv`), csvFor(data))
  const child = spawnSync(
    process.execPath,
    [verifier, '--episode', 'ep52', '--artifact-dir', dir, '--data-only'],
    { cwd: podcastDir, encoding: 'utf8' },
  )
  assert.notEqual(child.status, 0)
  assert.match(child.stderr + child.stdout, /EP52 宣告 schema_version=1，但 EP52 起一律要 schema v2/u)
})

test('v1 下限的另一側：EP49 歷史快照仍准用 v1（誤報也會殺掉 gate）', (t) => {
  const dir = makeArtifacts(t, {
    mutate: (payload) => {
      payload.schema_version = 1
      delete payload.official_source_documents
      delete payload.official_capital_event_scan
      return payload
    },
  })
  const result = run(dir, ['--data-only'])
  assert.equal(result.status, 0, `${result.stdout}${result.stderr}`)
  assert.equal(result.report.status, 'DATA_READY')
})
