import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import {
  collectAndWriteTdccEvidence,
  collectTdccEvidence,
  dateLabel,
  parseArgs,
  parseOfficialObservation,
  parseTwsthrLargeHolderPercentages,
  sha256Bytes,
} from './collect-tdcc-large-holders.mjs'

const OFFICIAL_URL = 'https://official.invalid/qryStock'
const SECONDARY_TEMPLATE = 'https://secondary.invalid/StockHolders.aspx?STOCK={stock_id}'

function bootstrapHtml() {
  return `<!doctype html><html><body>
    <input type="hidden" name="SYNCHRONIZER_TOKEN" value="fixture-token">
    <input type="hidden" name="SYNCHRONIZER_URI" value="/qryStock">
    <input type="hidden" name="firDate" value="20260828">
    <select name="scaDate">
      <option value="20260828">20260828</option>
      <option value="20260821">20260821</option>
    </select>
  </body></html>`
}

function officialHtml({ stockId, name, date, levels, includeTotal = true, selectedDate = date, totalLevel = '16' }) {
  const compact = date.replaceAll('-', '')
  const selectedCompact = selectedDate.replaceAll('-', '')
  const [, month, day] = date.split('-')
  const rows = Object.entries(levels).map(([level, percentage]) => `
    <tr>
      <td align="center">${level}</td>
      <td align="center">fixture range ${level}</td>
      <td align="right">1</td>
      <td align="right">1,000</td>
      <td align="right">${Number(percentage).toFixed(2)}</td>
    </tr>`).join('')
  return `<!doctype html><html><body>
    <select name="scaDate">
      <option value="20260828"${selectedCompact === '20260828' ? ' selected' : ''}>20260828</option>
      <option value="20260821"${selectedCompact === '20260821' ? ' selected' : ''}>20260821</option>
    </select>
    <p>證券代號：${stockId}<br>證券名稱：${name}</p>
    <span>資料日期：115年${month}月${day}日</span>
    <table class="table">
      <thead><tr><th>序</th><th>持股/單位數分級</th><th>人數</th><th>股數/單位數</th><th>占集保庫存數比例 (%)</th></tr></thead>
      <tbody>${rows}
        ${totalLevel === '17' ? '<tr><td>16</td><td>差異數調整（說明4）</td><td></td><td>-100</td><td>-0.01</td></tr>' : ''}
        ${includeTotal ? `<tr><td>${totalLevel}</td><td>合 計</td><td>10</td><td>10,000</td><td>100.00</td></tr>` : ''}
      </tbody>
    </table>
    <div data-requested-date="${compact}"></div>
  </body></html>`
}

function secondaryHtml({ stockId, name, percentages }) {
  const rows = Object.entries(percentages).map(([date, percentage]) => `
    <tr><td></td><td></td><td>${date.replaceAll('-', '')}&nbsp;</td><td>1,000</td><td>100</td><td>10</td><td>800</td><td>${Number(percentage).toFixed(2)}</td><tr/>`).join('')
  return `<!doctype html><html><body>
    <div>${stockId} ${name}</div>
    <table id="layout"><tr><td>
      <table id="Details">
        <tr><td></td><td></td><td>資料日期</td><td>集保總張數</td><td>總股東人數</td><td>平均張數/人</td><td>&gt;400張 大股東 持有張數</td><td>&gt;400張 大股東 持有百分比</td></tr>
        ${rows}
      </table>
    </td></tr>
    </table>
  </body></html>`
}

const FIXTURE = {
  '3037': {
    name: '欣興',
    official: {
      '2026-08-21': { 12: 2.93, 13: 2.54, 14: 2.44, 15: 69.57 },
      '2026-08-28': { 12: 2.9, 13: 2.5, 14: 2.4, 15: 69.8 },
    },
    secondary: { '2026-08-21': 77.5, '2026-08-28': 77.59 },
  },
  '8046': {
    name: '南電',
    official: {
      '2026-08-21': { 12: 1, 13: 2, 14: 3, 15: 54 },
      '2026-08-28': { 12: 1, 13: 2, 14: 3, 15: 54.5 },
    },
    secondary: { '2026-08-21': 60, '2026-08-28': 60.51 },
  },
}

function htmlResponse(html, { cookie = false, status = 200 } = {}) {
  const headers = new Headers({ 'content-type': 'text/html; charset=utf-8' })
  if (cookie) headers.append('set-cookie', 'JSESSIONID=fixture-session; Path=/; HttpOnly')
  return new Response(html, { status, headers })
}

function deterministicFetch({ mutateOfficial, secondaryOverrides = {} } = {}) {
  const calls = []
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url: String(url), method: options.method ?? 'GET' })
    if (String(url) === OFFICIAL_URL && !options.method) {
      return htmlResponse(bootstrapHtml(), { cookie: true })
    }
    if (String(url) === OFFICIAL_URL && options.method === 'POST') {
      assert.match(String(options.headers.Cookie), /JSESSIONID=fixture-session/u)
      const body = new URLSearchParams(options.body)
      assert.equal(body.get('SYNCHRONIZER_TOKEN'), 'fixture-token')
      assert.equal(body.get('firDate'), '20260828')
      const stockId = body.get('stockNo')
      const compact = body.get('scaDate')
      const date = `${compact.slice(0, 4)}-${compact.slice(4, 6)}-${compact.slice(6, 8)}`
      const row = FIXTURE[stockId]
      assert.ok(row, `unexpected stock ${stockId}`)
      const params = { stockId, name: row.name, date, levels: row.official[date] }
      return htmlResponse(mutateOfficial ? mutateOfficial(params) : officialHtml(params))
    }
    if (String(url).startsWith('https://secondary.invalid/')) {
      const stockId = new URL(url).searchParams.get('STOCK')
      const row = FIXTURE[stockId]
      assert.ok(row, `unexpected secondary stock ${stockId}`)
      return htmlResponse(secondaryHtml({
        stockId,
        name: row.name,
        percentages: { ...row.secondary, ...(secondaryOverrides[stockId] ?? {}) },
      }))
    }
    throw new Error(`unexpected URL ${url}`)
  }
  return { fetchImpl, calls }
}

function options(extra = {}) {
  return {
    episode: 'ep50',
    stocks: [
      { stock_id: '3037', name: '欣興' },
      { stock_id: '8046', name: '南電' },
    ],
    start: '2026-08-21',
    end: '2026-08-28',
    crosscheckTwsthr: true,
    delayMs: 0,
    ...extra,
  }
}

function dependencies(mock, extra = {}) {
  return {
    fetchImpl: mock.fetchImpl,
    officialUrl: OFFICIAL_URL,
    secondaryUrlTemplate: SECONDARY_TEMPLATE,
    now: new Date('2026-08-29T04:00:00Z'),
    delayMs: 0,
    timeoutMs: 5_000,
    ...extra,
  }
}

test('官方 parser 只接受指定代號、完整日期、唯一級距 12–15 與 100% 總計', () => {
  const html = officialHtml({
    stockId: '3037', name: '欣興', date: '2026-08-21', levels: FIXTURE['3037'].official['2026-08-21'], totalLevel: '17',
  })
  assert.deepEqual(
    parseOfficialObservation(html, { stockId: '3037', name: '欣興', date: '2026-08-21' }),
    {
      official_name: '欣興',
      level_pct: { 12: 2.93, 13: 2.54, 14: 2.44, 15: 69.57 },
      computed_large_holder_pct: 77.48,
    },
  )
  assert.equal(dateLabel('2026-08-21'), '2026-08-21(Fri)')
})

test('官方 parser 對缺級距、缺總計、日期錯置全部 fail closed', () => {
  const base = { stockId: '3037', name: '欣興', date: '2026-08-21' }
  assert.throws(
    () => parseOfficialObservation(officialHtml({ ...base, levels: { 12: 1, 13: 2, 15: 4 } }), base),
    /級距 12–15 不完整/u,
  )
  assert.throws(
    () => parseOfficialObservation(officialHtml({ ...base, levels: FIXTURE['3037'].official['2026-08-21'], includeTotal: false }), base),
    /缺唯一總計列/u,
  )
  assert.throws(
    () => parseOfficialObservation(officialHtml({ ...base, levels: FIXTURE['3037'].official['2026-08-21'], selectedDate: '2026-08-28' }), base),
    /selected 日期不是 2026-08-21\(Fri\)/u,
  )
})

test('twsthr parser 以日期欄定位同兩期，不把圖表中碰巧出現的數字當證據', () => {
  const html = secondaryHtml({ stockId: '3037', name: '欣興', percentages: FIXTURE['3037'].secondary })
  assert.deepEqual(
    parseTwsthrLargeHolderPercentages(html, {
      stockId: '3037', name: '欣興', dates: ['2026-08-21', '2026-08-28'],
    }),
    { '2026-08-21': 77.5, '2026-08-28': 77.59 },
  )
})

test('完整收集同層 peer set，逐檔逐期保存官方 response SHA 並通過 0.02pp 容差', async () => {
  const mock = deterministicFetch()
  const payload = await collectTdccEvidence(options(), dependencies(mock))

  assert.equal(payload.schema_version, 'tdcc-large-holder-evidence-v2')
  assert.equal(payload.episode, 'EP50')
  assert.deepEqual(payload.window, { start: '2026-08-21(Fri)', end: '2026-08-28(Fri)' })
  assert.deepEqual(payload.peer_set_coverage, {
    rule: '輸入的同層 peer 每檔都必須有 start/end 兩期 TDCC 官方查詢；禁止只查入選股',
    requested_stock_ids: ['3037', '8046'],
    completed_stock_ids: ['3037', '8046'],
    requested_count: 2,
    completed_count: 2,
    observation_count: 4,
    status: 'PASS',
  })
  assert.equal(payload.retrieved_at, '2026-08-29T12:00:00+08:00')
  assert.equal(mock.calls.length, 10, '2 stocks × 2 dates × (bootstrap+query) + 2 secondary')

  const first = payload.stocks[0].observations[0]
  const expectedHtml = officialHtml({
    stockId: '3037', name: '欣興', date: '2026-08-21', levels: FIXTURE['3037'].official['2026-08-21'],
  })
  assert.equal(first.official_query.response_sha256, sha256Bytes(Buffer.from(expectedHtml)))
  assert.equal(first.official_query.response_bytes, Buffer.byteLength(expectedHtml))
  assert.equal(first.computed_large_holder_pct, 77.48)
  assert.deepEqual(first.secondary_crosscheck, {
    url: 'https://secondary.invalid/StockHolders.aspx?STOCK=3037',
    method: 'GET',
    response_sha256: first.secondary_crosscheck.response_sha256,
    response_bytes: first.secondary_crosscheck.response_bytes,
    aggregated_large_holder_pct: 77.5,
    difference_vs_official_sum_pp: 0.02,
    tolerance_pp: 0.02,
    status: 'PASS',
  })
})

test('未開 --crosscheck-twsthr 時只取官方資料，不偷偷把第二源變成必要依賴', async () => {
  const mock = deterministicFetch()
  const payload = await collectTdccEvidence(options({ crosscheckTwsthr: false }), dependencies(mock))
  assert.equal(mock.calls.length, 8, '2 stocks × 2 dates × (bootstrap+query)')
  assert.equal('secondary_crosscheck' in payload.sources, false)
  assert.equal(payload.stocks.every((stock) => stock.observations.every((observation) => (
    observation.source === 'TDCC_official_query' && !('secondary_crosscheck' in observation)
  ))), true)
})

test('第二源與官方逐級加總差 0.03pp 時 fail closed', async () => {
  const mock = deterministicFetch({ secondaryOverrides: { '3037': { '2026-08-21': 77.51 } } })
  await assert.rejects(
    () => collectTdccEvidence(options(), dependencies(mock)),
    /差 0\.03pp，超過 0\.02pp/u,
  )
})

test('任一 peer 任一期解析失敗時不發布部分 output', async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'tdcc-collector-'))
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
  const output = path.join(directory, 'evidence.json')
  const mock = deterministicFetch({
    mutateOfficial(params) {
      if (params.stockId === '8046' && params.date === '2026-08-28') {
        return officialHtml({ ...params, levels: { 12: 1, 13: 2, 15: 54.5 } })
      }
      return officialHtml(params)
    },
  })
  await assert.rejects(
    () => collectAndWriteTdccEvidence(options({ output }), dependencies(mock)),
    /級距 12–15 不完整/u,
  )
  assert.equal(fs.existsSync(output), false)
  assert.deepEqual(fs.readdirSync(directory), [])
})

test('成功時最後一步才以完整 JSON 原子發布', async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'tdcc-collector-'))
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
  const output = path.join(directory, 'nested', 'evidence.json')
  const mock = deterministicFetch()
  const payload = await collectAndWriteTdccEvidence(options({ output }), dependencies(mock))
  assert.deepEqual(JSON.parse(fs.readFileSync(output, 'utf8')), payload)
  assert.deepEqual(fs.readdirSync(path.dirname(output)), ['evidence.json'])
})

test('CLI 參數把每個 --stock 視為同層 peer set，拒絕重複代號與假日期', () => {
  const parsed = parseArgs([
    '--episode', 'ep50', '--stock', '3037:欣興', '--stock', '8046:南電',
    '--start', '2026-08-21', '--end', '2026-08-28', '--output', 'fixture.json', '--crosscheck-twsthr', '--delay-ms', '0',
  ])
  assert.equal(parsed.episode, 'EP50')
  assert.deepEqual(parsed.stocks, [{ stock_id: '3037', name: '欣興' }, { stock_id: '8046', name: '南電' }])
  assert.equal(parsed.crosscheckTwsthr, true)
  assert.equal(parsed.delayMs, 0)
  assert.throws(
    () => parseArgs([
      '--episode', 'ep50', '--stock', '3037:欣興', '--stock', '3037:欣興',
      '--start', '2026-08-21', '--end', '2026-08-28', '--output', 'fixture.json',
    ]),
    /重複代號/u,
  )
  assert.throws(
    () => parseArgs([
      '--episode', 'ep50', '--stock', '3037:欣興',
      '--start', '2026-02-30', '--end', '2026-08-28', '--output', 'fixture.json',
    ]),
    /不是有效日曆日期/u,
  )
})
