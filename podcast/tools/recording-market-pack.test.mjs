import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'

// 本檔用 cache 預置模擬「T86 尚未發布」；離線模式讓 collector 不打官方站，也照用預置的查無資料檔。
process.env.PODCAST_OFFICIAL_OFFLINE = '1'
import test from 'node:test'

import {
  buildRecordingFreshness,
  t86PublicationState,
  unpublishedInstitutionalFlows,
  writeMarketPackDraft,
} from './lib/recording-market-pack.mjs'

const CHECKER = path.join(import.meta.dirname, 'check-market-pack.mjs')
const COLLECTOR = path.join(import.meta.dirname, 'collect-market-pack.mjs')
const PROMOTER = path.join(import.meta.dirname, 'promote-draft.mjs')
const RAW_DIR = path.resolve(import.meta.dirname, '../.tmp-fixtures/raw')
const ACTORS = [
  'dealer_proprietary',
  'dealer_hedge',
  'investment_trust',
  'foreign_ex_dealer',
  'foreign_dealer',
  'three_major_total',
]

function cleanupDir(t, root) {
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
}

function publishedFlows(offset = 0) {
  const values = {
    foreign_ex_dealer: [1000 + offset, 600 + offset],
    investment_trust: [400 + offset, 200 + offset],
    dealer_proprietary: [300 + offset, 100 + offset],
    dealer_hedge: [200 + offset, 150 + offset],
    foreign_dealer: [50 + offset, 50 + offset],
  }
  const flows = Object.fromEntries(Object.entries(values).map(([actor, [buy, sell]]) => [actor, {
    buy_ntd: buy,
    sell_ntd: sell,
    net_ntd: buy - sell,
    data_status: 'published',
  }]))
  const members = ['foreign_ex_dealer', 'investment_trust', 'dealer_proprietary', 'dealer_hedge']
  flows.three_major_total = {
    buy_ntd: members.reduce((sum, actor) => sum + flows[actor].buy_ntd, 0),
    sell_ntd: members.reduce((sum, actor) => sum + flows[actor].sell_ntd, 0),
    net_ntd: members.reduce((sum, actor) => sum + flows[actor].net_ntd, 0),
    data_status: 'published',
  }
  return flows
}

function row(date, market, flows, offset = 0) {
  return {
    date,
    market,
    index_id: market === 'twse' ? 'TAIEX' : 'TPEX_WEIGHTED',
    index_basis: 'price_index',
    index_close: (market === 'twse' ? 25000 : 250) + offset,
    index_change_pts: 10 + offset,
    turnover_ntd: 1_000_000 + offset,
    turnover_scope: market === 'twse' ? 'all_twse_securities' : 'tpex_listed_stocks',
    breadth: {
      scope: 'ordinary_share',
      universe_count: 10,
      advancing: 5,
      declining: 3,
      unchanged: 2,
      no_comparison: 0,
      not_traded: 0,
      limit_up: 1,
      limit_down: 1,
      unmatched_master_codes: [],
      limit_scope: market === 'twse' ? 'same_as_breadth' : 'tpex_highlight_includes_conversion_certificates',
      master_reconciliation_method: market === 'twse' ? 'not_available' : 'recomputed_from_quotes',
    },
    institutional_flows: flows,
  }
}

function writeRaw(t, value) {
  fs.mkdirSync(RAW_DIR, { recursive: true })
  const bytes = Buffer.from(JSON.stringify(value))
  const sha = crypto.createHash('sha256').update(bytes).digest('hex')
  const file = path.join(RAW_DIR, `${sha}.json`)
  const existed = fs.existsSync(file)
  if (!existed) fs.writeFileSync(file, bytes)
  t.after(() => { if (!existed) fs.rmSync(file, { force: true }) })
  return sha
}

function primaryFlowRaw(date, market, flows) {
  const names = market === 'twse' ? {
    dealer_proprietary: '自營商(自行買賣)',
    dealer_hedge: '自營商(避險)',
    investment_trust: '投信',
    foreign_ex_dealer: '外資及陸資(不含外資自營商)',
    foreign_dealer: '外資自營商',
    three_major_total: '合計',
  } : {
    dealer_proprietary: '自營商(自行買賣)',
    dealer_hedge: '自營商(避險)',
    investment_trust: '投信',
    foreign_ex_dealer: '外資及陸資(不含自營商)',
    foreign_dealer: '外資自營商',
    three_major_total: '三大法人合計',
  }
  const fields = ['單位名稱', '買進金額', '賣出金額', market === 'twse' ? '買賣差額' : '買賣超(元)']
  const data = ACTORS.map((actor) => [
    names[actor],
    flows[actor].buy_ntd,
    flows[actor].sell_ntd,
    flows[actor].net_ntd,
  ])
  return market === 'twse'
    ? { date: date.replaceAll('-', ''), fields, data }
    : { date: date.replaceAll('-', ''), tables: [{ title: '三大法人買賣金額彙總表', fields, data }] }
}

function evidence(t, { date, market, role, endpoint, raw }) {
  return {
    source_id: `${date}-${market}-${role}`,
    role,
    market,
    metric_paths: [`rows[date=${date},market=${market}]`],
    endpoint,
    returned_date: date,
    raw_sha256: writeRaw(t, raw),
    fetched_at: '2026-08-21 16:00:00',
  }
}

function makeRecordingPack(t) {
  const institutionalDate = '2026-08-20'
  const priceDate = '2026-08-21'
  const rows = []
  const sourceEvidence = []
  for (const [marketIndex, market] of ['twse', 'tpex'].entries()) {
    const flows = publishedFlows(marketIndex * 10)
    const publishedRow = row(institutionalDate, market, flows, marketIndex)
    rows.push(publishedRow)
    sourceEvidence.push(
      evidence(t, {
        date: institutionalDate,
        market,
        role: 'index_primary',
        endpoint: `${market} index primary`,
        raw: { date: institutionalDate, market, role: 'index_primary' },
      }),
      evidence(t, {
        date: institutionalDate,
        market,
        role: 'index_cross',
        endpoint: `${market} index cross`,
        raw: { date: institutionalDate, market, role: 'index_cross', index_close: publishedRow.index_close },
      }),
      evidence(t, {
        date: institutionalDate,
        market,
        role: 'flow_primary',
        endpoint: market === 'twse' ? 'TWSE BFI82U' : 'TPEx insti/summary',
        raw: primaryFlowRaw(institutionalDate, market, flows),
      }),
      evidence(t, {
        date: institutionalDate,
        market,
        role: 'flow_cross',
        endpoint: `${market} derived flow cross`,
        raw: {
          date: institutionalDate,
          market,
          method: market === 'tpex' ? 'detail_shares_x_daily_security_vwap' : 'fixture_vwap',
          coverage: { matched_rows: 1, unmatched_rows: 0 },
          vwap_legs: { 'foreign_ex_dealer.buy': flows.foreign_ex_dealer.buy_ntd },
          input_raw_sha256: {},
        },
      }),
    )

    const priceRow = row(priceDate, market, unpublishedInstitutionalFlows(), marketIndex + 2)
    rows.push(priceRow)
    sourceEvidence.push(
      evidence(t, {
        date: priceDate,
        market,
        role: 'index_primary',
        endpoint: `${market} index primary`,
        raw: { date: priceDate, market, role: 'index_primary' },
      }),
      evidence(t, {
        date: priceDate,
        market,
        role: 'index_cross',
        endpoint: `${market} index cross`,
        raw: { date: priceDate, market, role: 'index_cross', index_close: priceRow.index_close },
      }),
    )
  }
  rows.sort((a, b) => a.date.localeCompare(b.date) || a.market.localeCompare(b.market))
  return {
    schema_version: 'market-pack/v1',
    episode: 99,
    baseline_date: '2026-08-19',
    session_dates: [institutionalDate, priceDate],
    as_of: priceDate,
    fetched_at: '2026-08-21 16:00:00',
    rows,
    source_evidence: sourceEvidence,
    validation: {
      overall: 'PENDING_CHECKER',
      date_coverage: '2 個交易日',
      index_crosscheck: 'pending-checker',
      breadth_reconciliation: 'pending-checker',
      flow_identities: 'pending-checker',
      flow_crosscheck: 'pending-checker',
      errors: [],
    },
    extensions: {
      recording_freshness: {
        price_as_of: priceDate,
        institutional_as_of: institutionalDate,
        is_fallback: true,
        fallback_reason: '2026-08-21 TWSE T86 尚未發布',
      },
    },
  }
}

function runChecker(pack, args = ['--profile', 'recording']) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'recording-pack-check-'))
  const file = path.join(root, 'pack.json')
  fs.writeFileSync(file, `${JSON.stringify(pack, null, 2)}\n`)
  const child = spawnSync(process.execPath, [CHECKER, '--pack', file, ...args], {
    cwd: path.resolve(import.meta.dirname, '..'),
    encoding: 'utf8',
  })
  fs.rmSync(root, { recursive: true, force: true })
  return child
}

function installCollectorFixture(root) {
  const podcastDir = path.join(root, 'podcast')
  const toolsDir = path.join(podcastDir, 'tools')
  const libDir = path.join(toolsDir, 'lib')
  const dataDir = path.join(podcastDir, 'data')
  const cacheDir = path.join(podcastDir, '.cache/official')
  fs.mkdirSync(libDir, { recursive: true })
  fs.mkdirSync(dataDir, { recursive: true })
  fs.mkdirSync(cacheDir, { recursive: true })
  fs.copyFileSync(COLLECTOR, path.join(toolsDir, 'collect-market-pack.mjs'))
  // 影子樹整包複製 lib（不含測試）：寫死清單每加一個 import 就漂一次
  // （official-vm-transport、market-closure 先後漏掉，CLI 一啟動就 ERR_MODULE_NOT_FOUND）。
  for (const name of fs.readdirSync(path.join(import.meta.dirname, 'lib')).filter((file) => file.endsWith('.mjs') && !file.endsWith('.test.mjs'))) {
    fs.copyFileSync(path.join(import.meta.dirname, 'lib', name), path.join(libDir, name))
  }
  fs.copyFileSync(
    path.resolve(import.meta.dirname, '../data/ordinary-share-rule.json'),
    path.join(dataDir, 'ordinary-share-rule.json'),
  )

  const cache = (name, value) => fs.writeFileSync(path.join(cacheDir, `${name}.json`), JSON.stringify(value))
  cache('tpex_master', [{ SecuritiesCompanyCode: '1234', SecuritiesIndustryCode: '01' }])

  const t86Fields = [
    '證券代號',
    '外陸資買進股數(不含外資自營商)', '外陸資賣出股數(不含外資自營商)',
    '外資自營商買進股數', '外資自營商賣出股數',
    '投信買進股數', '投信賣出股數',
    '自營商買進股數(自行買賣)', '自營商賣出股數(自行買賣)',
    '自營商買進股數(避險)', '自營商賣出股數(避險)',
  ]
  const tpexDetailFields = [
    '代號', '名稱',
    '買進股數', '賣出股數', '買賣超股數',
    '買進股數', '賣出股數', '買賣超股數',
    '買進股數', '賣出股數', '買賣超股數',
    '買進股數', '賣出股數', '買賣超股數',
    '買進股數', '賣出股數', '買賣超股數',
    '買進股數', '賣出股數', '買賣超股數',
    '買進股數', '賣出股數', '買賣超股數',
    '三大法人買賣超股數合計',
  ]
  const bfi = {
    stat: 'OK',
    data: [
      ['自營商(自行買賣)', 300, 100],
      ['自營商(避險)', 200, 150],
      ['投信', 400, 200],
      ['外資及陸資(不含外資自營商)', 1000, 600],
      ['外資自營商', 50, 50],
    ],
  }
  const tpexInstitutional = {
    tables: [{
      data: [
        ['自營商(自行買賣)', 300, 100],
        ['自營商(避險)', 200, 150],
        ['投信', 400, 200],
        ['外資及陸資(不含自營商)', 1000, 600],
        ['外資自營商', 50, 50],
      ],
    }],
  }
  for (const iso of ['2026-08-14', '2026-08-17']) {
    const compact = iso.replaceAll('-', '')
    const [, month, day] = iso.split('-')
    const roc = `115/${month}/${day}`
    const close = iso.endsWith('14') ? 25000 : 25100
    cache(`mi_${compact}`, {
      stat: 'OK',
      tables: [
        {
          title: '價格指數(臺灣證券交易所)',
          fields: ['指數', '收盤指數', '漲跌(+/-)', '漲跌點數'],
          data: [['發行量加權股價指數', close, 'red', 10]],
        },
        {
          title: '漲跌證券數合計',
          fields: ['漲跌證券數', '股票'],
          data: [['上漲(漲停)', '5(1)'], ['下跌(跌停)', '3(1)'], ['持平', '2'], ['未成交', '0'], ['無比價', '0']],
        },
        {
          title: '每日收盤行情',
          fields: ['證券代號', '成交股數', '成交金額'],
          data: [['1234', 100, 10000]],
        },
      ],
    })
    cache(`fmtqik_${compact}`, {
      fields: ['日期', '成交金額', '發行量加權股價指數'],
      data: [[roc, 1_000_000, close]],
    })
    cache(`bfi_${compact}`, bfi)
    cache(`t86_${compact}`, iso.endsWith('17')
      ? { stat: 'OK', fields: [], data: [] }
      : { stat: 'OK', fields: t86Fields, data: [['1234', 10, 4, 1, 1, 3, 1, 2, 1, 1, 1]] })
    cache(`tpex_hl_${compact}`, {
      tables: [{
        fields: ['上櫃家數', '上漲家數', '下跌家數', '平盤家數', '未成交(含暫停交易)家數', '收市指數', '指數漲跌', '本日總成交值(佰萬元)', '漲停家數', '跌停家數'],
        data: [[1, 1, 0, 0, 0, 250, 1, 10, 0, 0]],
      }],
    })
    cache(`tpex_q_${compact}`, {
      tables: [{
        fields: ['代號', '收盤', '漲跌', '成交股數', '成交金額'],
        data: [['1234', 100, 1, 100, 10000]],
      }],
    })
    cache(`tpex_index_${compact}`, {
      tables: [{ title: '日成交量值指數', fields: ['日期', '櫃買指數'], data: [[roc, 250]] }],
    })
    cache(`tpex_insti_${compact}`, tpexInstitutional)
    cache(`tpex_detail_${compact}`, {
      tables: [{
        title: '三大法人買賣明細',
        fields: tpexDetailFields,
        data: [['1234', '測試', 10, 4, 6, 1, 1, 0, 11, 5, 6, 3, 1, 2, 2, 1, 1, 1, 1, 0, 3, 2, 1, 9]],
      }],
    })
  }
  return { podcastDir, collector: path.join(toolsDir, 'collect-market-pack.mjs') }
}

test('T86 未發布時 recording 保留價格 draft；標準模式仍 fail-closed', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'recording-pack-draft-'))
  cleanupDir(t, root)
  const missing = { stat: 'OK', fields: [], data: [] }
  const state = t86PublicationState(missing, { recording: true })
  assert.equal(state.published, false)
  assert.match(state.fallback_reason, /價格層保留/)
  assert.throws(() => t86PublicationState(missing), /T86 個股法人尚未發布/)

  const sessions = ['2026-08-20', '2026-08-21']
  const pack = {
    as_of: sessions.at(-1),
    rows: [row(sessions.at(-1), 'twse', unpublishedInstitutionalFlows())],
    extensions: { recording_freshness: buildRecordingFreshness(sessions, [{ date: sessions.at(-1), reason: state.fallback_reason }]) },
  }
  const draft = writeMarketPackDraft({ outDir: root, pack, recording: true })
  assert.equal(path.basename(draft), 'recording-market-pack.draft.json')
  const written = JSON.parse(fs.readFileSync(draft, 'utf8'))
  assert.equal(written.as_of, '2026-08-21')
  assert.equal(written.extensions.recording_freshness.institutional_as_of, '2026-08-20')
  assert.ok(ACTORS.every((actor) => written.rows[0].institutional_flows[actor].data_status === 'not_published'))
})

test('collect-market-pack CLI：最新 T86 缺時 recording 仍落 price-ready draft，未加 flag 則不產出', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'recording-pack-collector-'))
  cleanupDir(t, root)
  const fixture = installCollectorFixture(root)
  const recordingOut = path.join(root, 'recording-out')
  const common = [
    fixture.collector,
    '--episode', 'ep99',
    '--sessions', '2026-08-14,2026-08-17',
  ]
  const recording = spawnSync(process.execPath, [...common, '--out', recordingOut, '--recording'], {
    cwd: fixture.podcastDir,
    encoding: 'utf8',
  })
  assert.equal(recording.status, 0, recording.stderr || recording.stdout)
  const draftFile = path.join(recordingOut, 'recording-market-pack.draft.json')
  assert.equal(fs.existsSync(draftFile), true)
  const pack = JSON.parse(fs.readFileSync(draftFile, 'utf8'))
  assert.equal(pack.as_of, '2026-08-17')
  assert.deepEqual(pack.extensions.recording_freshness, {
    price_as_of: '2026-08-17',
    institutional_as_of: '2026-08-14',
    is_fallback: true,
    fallback_reason: pack.extensions.recording_freshness.fallback_reason,
  })
  assert.match(pack.extensions.recording_freshness.fallback_reason, /T86 個股法人尚未發布/u)
  assert.ok(pack.rows.filter((item) => item.date === '2026-08-17').every((item) =>
    ACTORS.every((actor) => item.institutional_flows[actor].data_status === 'not_published')))
  assert.ok(pack.rows.filter((item) => item.date === '2026-08-14').every((item) =>
    ACTORS.every((actor) => item.institutional_flows[actor].data_status === 'published')))

  const standardOut = path.join(root, 'standard-out')
  const standard = spawnSync(process.execPath, [...common, '--out', standardOut], {
    cwd: fixture.podcastDir,
    encoding: 'utf8',
  })
  assert.notEqual(standard.status, 0, standard.stderr || standard.stdout)
  assert.match(`${standard.stdout}${standard.stderr}`, /T86 個股法人尚未發布/u)
  assert.equal(fs.existsSync(path.join(standardOut, 'market-pack.draft.json')), false)
})

test('late-start 錄音優先指定 fallback date：即使 T86 已有 cache 也不吃當日法人，標準 recording 仍可讀完整日', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'recording-pack-priority-'))
  cleanupDir(t, root)
  const fixture = installCollectorFixture(root)
  const cacheDir = path.join(fixture.podcastDir, '.cache', 'official')
  // 把最新日改成「已發布」：若 collector 有讀 T86，就會變成非 fallback，
  // 因此這是 no-request 的程式外 witness，不是只 grep source。
  fs.copyFileSync(
    path.join(cacheDir, 't86_20260814.json'),
    path.join(cacheDir, 't86_20260817.json'),
  )

  const common = [
    fixture.collector,
    '--episode', 'ep99',
    '--sessions', '2026-08-14,2026-08-17',
    '--recording',
  ]
  const priorityOut = path.join(root, 'priority-out')
  const priority = spawnSync(process.execPath, [
    ...common,
    '--recording-institutional-fallback-date', '2026-08-17',
    '--out', priorityOut,
  ], { cwd: fixture.podcastDir, encoding: 'utf8' })
  assert.equal(priority.status, 0, priority.stderr || priority.stdout)
  const priorityPack = JSON.parse(fs.readFileSync(
    path.join(priorityOut, 'recording-market-pack.draft.json'),
    'utf8',
  ))
  assert.deepEqual(priorityPack.extensions.recording_freshness, {
    price_as_of: '2026-08-17',
    institutional_as_of: '2026-08-14',
    is_fallback: true,
    fallback_reason: priorityPack.extensions.recording_freshness.fallback_reason,
  })
  assert.match(priorityPack.extensions.recording_freshness.fallback_reason, /未請求當日 TWSE T86／BFI82U 與 TPEx 法人端點/u)
  assert.equal(priorityPack.source_evidence.some((item) => (
    item.returned_date === '2026-08-17' && ['flow_primary', 'flow_cross'].includes(item.role)
  )), false)

  const standardOut = path.join(root, 'standard-recording-out')
  const standard = spawnSync(process.execPath, [...common, '--out', standardOut], {
    cwd: fixture.podcastDir,
    encoding: 'utf8',
  })
  assert.equal(standard.status, 0, standard.stderr || standard.stdout)
  const standardPack = JSON.parse(fs.readFileSync(
    path.join(standardOut, 'recording-market-pack.draft.json'),
    'utf8',
  ))
  assert.equal(standardPack.extensions.recording_freshness.is_fallback, false)
  assert.equal(standardPack.extensions.recording_freshness.institutional_as_of, '2026-08-17')
  assert.equal(standardPack.source_evidence.some((item) => (
    item.returned_date === '2026-08-17' && item.role === 'flow_primary'
  )), true)
})

test('full release pack 不得傳 recording institutional fallback date', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'recording-pack-full-reject-'))
  cleanupDir(t, root)
  const fixture = installCollectorFixture(root)
  const child = spawnSync(process.execPath, [
    fixture.collector,
    '--episode', 'ep99',
    '--sessions', '2026-08-14,2026-08-17',
    '--recording-institutional-fallback-date', '2026-08-17',
    '--out', path.join(root, 'out'),
  ], { cwd: fixture.podcastDir, encoding: 'utf8' })
  assert.equal(child.status, 2, child.stderr || child.stdout)
  assert.match(`${child.stdout}${child.stderr}`, /full release pack 不得放寬法人資料/u)
})

test('recording checker 對價格新鮮、法人落後一天回 PASS 並印 REVIEW_REQUIRED', (t) => {
  const pack = makeRecordingPack(t)
  const child = runChecker(pack)
  assert.equal(child.status, 0, child.stderr || child.stdout)
  assert.match(child.stdout, /PASS/u)
  assert.match(child.stdout, /REVIEW_REQUIRED recording_freshness price_as_of=2026-08-21 institutional_as_of=2026-08-20/u)
})

test('偽造 institutional_as_of 等於 price_as_of 必須變紅', (t) => {
  const pack = makeRecordingPack(t)
  pack.extensions.recording_freshness.institutional_as_of = pack.extensions.recording_freshness.price_as_of
  const child = runChecker(pack)
  assert.notEqual(child.status, 0, child.stderr || child.stdout)
  assert.match(`${child.stdout}${child.stderr}`, /不得把 price_as_of 偽裝成法人已發布/u)
})

test('recording checker 不接受尚無真實收盤 row 的 Friday as_of', (t) => {
  const pack = makeRecordingPack(t)
  pack.extensions.recording_freshness.price_as_of = '2026-08-28'
  const child = runChecker(pack)
  assert.notEqual(child.status, 0, child.stderr || child.stdout)
  assert.match(`${child.stdout}${child.stderr}`, /不得把尚無收盤 row 的星期五寫成 as_of/u)
})

test('fallback pack 不加 recording profile 時維持 all-or-nothing', (t) => {
  const pack = makeRecordingPack(t)
  const child = runChecker(pack, [])
  assert.notEqual(child.status, 0, child.stderr || child.stdout)
  assert.match(`${child.stdout}${child.stderr}`, /非 recording profile 維持 all-or-nothing/u)
})

test('promote recording-market-pack 使用 process.execPath，PATH 沒有 node 仍可 atomic rename', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'recording-pack-promote-'))
  cleanupDir(t, root)
  const toolsDir = path.join(root, 'tools')
  const episodeDir = path.join(root, 'ep99')
  fs.mkdirSync(toolsDir, { recursive: true })
  fs.mkdirSync(episodeDir, { recursive: true })
  fs.copyFileSync(PROMOTER, path.join(toolsDir, 'promote-draft.mjs'))
  fs.writeFileSync(path.join(toolsDir, 'check-market-pack.mjs'), `
if (!process.argv.includes('--profile') || !process.argv.includes('recording')) process.exit(9)
console.log('PASS stub')
console.log('REVIEW_REQUIRED stub')
`)
  fs.writeFileSync(path.join(episodeDir, 'recording-market-pack.draft.json'), '{}\n')

  const child = spawnSync(process.execPath, [
    path.join(toolsDir, 'promote-draft.mjs'),
    'ep99',
    'recording-market-pack',
  ], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, PATH: '/definitely-no-node-here' },
  })
  assert.equal(child.status, 0, child.stderr || child.stdout)
  assert.match(child.stdout, /REVIEW_REQUIRED stub/u)
  assert.equal(fs.existsSync(path.join(episodeDir, 'recording-market-pack.draft.json')), false)
  assert.equal(fs.existsSync(path.join(episodeDir, 'recording-market-pack.json')), true)
})
