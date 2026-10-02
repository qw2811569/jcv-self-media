import assert from 'node:assert/strict'
import test from 'node:test'

import {
  assertLateStartWindow,
  buildLateStartIntake,
  buildPostcloseDelta,
  buildPrecloseIntake,
  dateLabel,
  parseMopsConferenceHtml,
  parseTrackingUniverse,
  rankSectorBoard,
  sha256Bytes,
} from './editorial-intake.mjs'

const receipt = (path) => ({ path, sha256: sha256Bytes(path) })

function board(rows) {
  return {
    universe: { twse: { scanned_count: 1000 }, tpex: { scanned_count: 800 } },
    rows: rows.map(([stockId, name, market, pct]) => ({
      security: {
        stock_id: stockId,
        name,
        market,
        official_industry_name: '電子零組件',
      },
      measures: { eligible: true, published_return_pct: pct, turnover_ntd: 100_000_000 },
      memberships: { leader_topic_label: '高速互連' },
    })),
  }
}

const mopsHtml = `
<table id="myTable">
<tr class="even" data-type="body">
  <td>3443</td><td>創意</td><td align="center">115/08/25</td><td>14:00</td>
  <td>線上法說會</td><td>說明第二季營運概況 &amp; 展望</td>
  <td><a href="#" onclick='document.fm_fileDownload.fileName.value="344320260825M001.pdf";document.fm_fileDownload.submit();'>中文</a></td>
  <td>內容檔案於當日會後公告</td><td><a href="https://example.com/ir">IR</a></td>
</tr>
<tr class='odd' data-type='body'>
  <td>6108</td><td>競國</td><td>115/08/25 至 115/08/26</td><td>09:00</td>
  <td>台北</td><td>法人座談會</td><td>尚未公告</td><td>尚未公告</td><td>&nbsp;</td>
</tr>
</table>`

test('MOPS parser preserves event range and presentation filenames', () => {
  const rows = parseMopsConferenceHtml(mopsHtml, { market: 'sii' })
  assert.equal(rows.length, 2)
  assert.deepEqual(rows[0].presentation_files_zh, ['344320260825M001.pdf'])
  assert.equal(rows[0].summary, '說明第二季營運概況 & 展望')
  assert.equal(rows[1].start_date, '2026-08-25')
  assert.equal(rows[1].end_date, '2026-08-26')
  assert.match(rows[0].event_id, /^sii:3443:2026-08-25:/u)
})

test('tracking parser reads the canonical markdown table without inventing holdings', () => {
  const stocks = parseTrackingUniverse(`
| # | 代碼 | 名稱 | status |
|---|---|---|---|
| 1 | 3037 | **欣興** | 主攻 |
| 2 | \`3711\` | 日月光投控 | Watch |
`)
  assert.deepEqual(stocks, [
    { stock_id: '3037', name: '欣興' },
    { stock_id: '3711', name: '日月光投控' },
  ])
})

test('preclose intake merges broad machine origins before drafting', () => {
  const sectorBoard = board([
    ['3234', '光環', 'tpex', 20],
    ['6108', '競國', 'twse', -12],
    ['3037', '欣興', 'twse', 2],
    ['5001', '中間甲', 'twse', 0],
    ['5002', '中間乙', 'tpex', -1],
  ])
  const intake = buildPrecloseIntake({
    episode: 'EP50',
    airDate: '2026-08-28',
    slotType: 'fri',
    capturedAt: '2026-08-28T09:10:00+08:00',
    weekStart: '2026-08-24',
    marketPack: {
      as_of: '2026-08-27',
      session_dates: ['2026-08-24', '2026-08-25', '2026-08-26', '2026-08-27'],
    },
    marketPackReceipt: receipt('.tmp/editorial/preclose-market.json'),
    sectorBoard,
    sectorBoardReceipt: receipt('.tmp/editorial/preclose-sector.json'),
    conferenceEvents: parseMopsConferenceHtml(mopsHtml, { market: 'sii' }),
    conferenceReceipts: [receipt('.tmp/editorial/mops-sii.json'), receipt('.tmp/editorial/mops-otc.json')],
    trackingStocks: [{ stock_id: '3037', name: '欣興' }],
    trackingReceipt: receipt('../podcast/tracking-universe.md'),
  })
  assert.equal(intake.schema_version, 'editorial-intake/preclose-v1')
  assert.equal(intake.data_cutoff.market_as_of, '2026-08-27(Thu)')
  assert.equal(intake.coverage.twse_ordinary_count, 1000)
  assert.deepEqual(
    intake.candidate_union.find((row) => row.stock_id === '6108').origins,
    ['bottom_mover', 'investor_conference'],
  )
  assert.deepEqual(
    intake.candidate_union.find((row) => row.stock_id === '3037').origins,
    ['top_mover', 'tracking_universe'],
  )
})

test('preclose intake cannot be fabricated after market close', () => {
  assert.throws(() => buildPrecloseIntake({
    episode: 'EP50',
    airDate: '2026-08-28',
    slotType: 'fri',
    capturedAt: '2026-08-28T13:31:00+08:00',
    weekStart: '2026-08-24',
    marketPack: { as_of: '2026-08-27', session_dates: ['2026-08-27'] },
    marketPackReceipt: receipt('market.json'),
    sectorBoard: board([['3234', '光環', 'tpex', 20]]),
    sectorBoardReceipt: receipt('sector.json'),
    conferenceEvents: [],
    conferenceReceipts: [receipt('sii.json'), receipt('otc.json')],
    trackingStocks: [],
    trackingReceipt: receipt('tracking.md'),
  }), /必須早於/u)
})

test('postclose output is a delta and exposes new deck and ranking changes', () => {
  const precloseBoard = board([
    ['3234', '光環', 'tpex', 20],
    ['6108', '競國', 'twse', -12],
  ])
  const preclose = buildPrecloseIntake({
    episode: 'EP50',
    airDate: '2026-08-28',
    slotType: 'fri',
    capturedAt: '2026-08-28T09:10:00+08:00',
    weekStart: '2026-08-24',
    marketPack: { as_of: '2026-08-27', session_dates: ['2026-08-27'] },
    marketPackReceipt: receipt('pre-market.json'),
    sectorBoard: precloseBoard,
    sectorBoardReceipt: receipt('pre-sector.json'),
    conferenceEvents: parseMopsConferenceHtml(mopsHtml.replace('344320260825M001.pdf', ''), { market: 'sii' }),
    conferenceReceipts: [receipt('pre-sii.json'), receipt('pre-otc.json')],
    trackingStocks: [],
    trackingReceipt: receipt('tracking.md'),
  })
  const delta = buildPostcloseDelta({
    preclose,
    precloseReceipt: receipt('ep50/editorial-intake.preclose.json'),
    builtAt: '2026-08-28T15:40:00+08:00',
    currentMarketPack: {
      as_of: '2026-08-28',
      session_dates: ['2026-08-27', '2026-08-28'],
      rows: [{
        date: '2026-08-28', market: 'twse', index_close: 100, index_change_pts: 1,
        turnover_ntd: 10, breadth: { advancing: 600, declining: 300 },
        institutional_flows: { three_major_total: { net_ntd: 20 } },
      }],
    },
    currentMarketPackReceipt: receipt('current-market.json'),
    currentSectorBoard: board([
      ['3443', '創意', 'twse', 30],
      ['3234', '光環', 'tpex', 10],
      ['6108', '競國', 'twse', -20],
    ]),
    currentSectorBoardReceipt: receipt('current-sector.json'),
    currentConferenceEvents: parseMopsConferenceHtml(mopsHtml, { market: 'sii' }),
    currentConferenceReceipts: [receipt('current-sii.json'), receipt('current-otc.json')],
  })
  assert.equal(delta.schema_version, 'editorial-intake/postclose-delta-v1')
  assert.deepEqual(delta.market_delta.new_sessions, ['2026-08-28(Fri)'])
  assert.equal(delta.candidate_delta.top_entered[0].stock_id, '3443')
  assert.equal(delta.conference_delta.presentation_added[0].files[0], '344320260825M001.pdf')
  assert.equal(delta.conference_delta.mops_ir_as_of, '2026-08-28T15:40:00+08:00')
  assert.equal(delta.conference_delta.mainline_relevance.basis, 'preclose_cross_signal_candidates')
  assert.deepEqual(delta.conference_delta.pending_after_snapshot, [])
  assert.equal(Object.hasOwn(delta, 'market_candidates'), false)
  assert.match(delta.required_rechecks.join('\n'), /MOPS_IR_AFTER_SNAPSHOT_MANUAL_RECHECK/u)
  assert.match(delta.required_rechecks.join('\n'), /不以「有新檔」直接等同值得講/u)
})

test('雙市場確認休市日只延續最後完整交易日，不虛構 air-date market delta', () => {
  const preclose = {
    schema_version: 'editorial-intake/preclose-v1',
    episode: 'EP58',
    air_date: '2026-09-25(Fri)',
    data_cutoff: {
      market_as_of: '2026-09-24(Thu)',
      completed_sessions: ['2026-09-24(Thu)'],
    },
    market_candidates: { top: [], bottom: [] },
    investor_conferences: [],
    candidate_union: [],
  }
  const args = {
    preclose,
    precloseReceipt: receipt('ep58/editorial-intake.preclose.json'),
    builtAt: '2026-09-25T13:15:00+08:00',
    currentMarketPack: { as_of: '2026-09-24', session_dates: ['2026-09-24'], rows: [] },
    currentMarketPackReceipt: receipt('ep58/market-pack.json'),
    currentSectorBoard: board([['3037', '欣興', 'twse', 1]]),
    currentSectorBoardReceipt: receipt('ep58/sector-board.json'),
    currentConferenceEvents: [],
    currentConferenceReceipts: [receipt('ep58/mops-sii.json'), receipt('ep58/mops-otc.json')],
  }
  const delta = buildPostcloseDelta(args)
  assert.deepEqual(delta.market_delta.new_sessions, [])
  assert.deepEqual(delta.market_delta.rows, [])
  assert.equal(delta.market_delta.after_as_of, '2026-09-24(Thu)')
  assert.match(delta.required_rechecks.join('\n'), /2026-09-25 上市與上櫃中秋節休市/u)
  assert.throws(() => buildPostcloseDelta({
    ...args,
    currentMarketPack: { as_of: '2026-09-25', session_dates: ['2026-09-25'], rows: [] },
  }), /as_of 必須/u)
})

test('postclose 15:30 snapshot 只把 preclose cross-signal 的晚場事件列 pending，不被 conference-only 事件拖延', () => {
  const event = ({ stockId, name, time }) => ({
    market: 'sii',
    stock_id: stockId,
    name,
    start_date: '2026-08-28',
    end_date: '2026-08-28',
    time,
    location: 'fixture',
    summary: 'fixture',
    presentation_files_zh: [],
    presentation_files_en: [],
    company_ir_url: null,
    event_id: `sii:${stockId}:2026-08-28:${time.replace(':', '')}`,
  })
  const relevantLate = event({ stockId: '1001', name: '交叉訊號', time: '15:45' })
  const conferenceOnlyLate = event({ stockId: '1002', name: '只有法說', time: '16:00' })
  const preclose = buildPrecloseIntake({
    episode: 'EP50',
    airDate: '2026-08-28',
    slotType: 'fri',
    capturedAt: '2026-08-28T09:10:00+08:00',
    weekStart: '2026-08-24',
    marketPack: { as_of: '2026-08-27', session_dates: ['2026-08-27'] },
    marketPackReceipt: receipt('pre-market.json'),
    sectorBoard: board([
      ['1001', '交叉訊號', 'twse', -20],
      ['1003', '榜首', 'twse', 10],
    ]),
    sectorBoardReceipt: receipt('pre-sector.json'),
    conferenceEvents: [relevantLate, conferenceOnlyLate],
    conferenceReceipts: [receipt('pre-sii.json'), receipt('pre-otc.json')],
    trackingStocks: [],
    trackingReceipt: receipt('tracking.md'),
  })
  const delta = buildPostcloseDelta({
    preclose,
    precloseReceipt: receipt('ep50/editorial-intake.preclose.json'),
    builtAt: '2026-08-28T15:30:00+08:00',
    currentMarketPack: {
      as_of: '2026-08-28',
      session_dates: ['2026-08-27', '2026-08-28'],
      rows: [],
    },
    currentMarketPackReceipt: receipt('current-market.json'),
    currentSectorBoard: board([
      ['1001', '交叉訊號', 'twse', -20],
      ['1003', '榜首', 'twse', 10],
    ]),
    currentSectorBoardReceipt: receipt('current-sector.json'),
    currentConferenceEvents: [relevantLate, conferenceOnlyLate],
    currentConferenceReceipts: [receipt('current-sii.json'), receipt('current-otc.json')],
  })
  assert.deepEqual(delta.conference_delta.mainline_relevance.stock_ids, ['1001'])
  assert.deepEqual(delta.conference_delta.pending_after_snapshot, [{
    event_id: relevantLate.event_id,
    stock_id: '1001',
    name: '交叉訊號',
    scheduled_at: '2026-08-28T15:45:00+08:00',
    status: 'PENDING_AFTER_SNAPSHOT',
    reason: 'scheduled_after_snapshot',
    checkpoint: 'manual_recheck_after_event',
  }])
})

test('ranker uses eligible full-market rows, not official category labels', () => {
  const ranked = rankSectorBoard(board([
    ['1001', '甲', 'twse', 1],
    ['1002', '乙', 'tpex', 10],
    ['1003', '丙', 'twse', -5],
    ['1004', '丁', 'tpex', 0],
  ]), { limit: 2 })
  assert.deepEqual(ranked.top.map((row) => row.stock_id), ['1002', '1001'])
  assert.deepEqual(ranked.bottom.map((row) => row.stock_id), ['1003', '1004'])
  assert.equal(dateLabel('2026-08-28'), '2026-08-28(Fri)')
})


// --- late-start（15:01 後的 frozen-as-of 錄音候選底）-----------------------------

const LATE_SESSIONS = ['2026-08-24', '2026-08-25', '2026-08-26', '2026-08-27']

function latePack({
  asOf = '2026-08-27',
  sessions = LATE_SESSIONS,
  fallback = false,
  overall = 'PENDING_CHECKER',
  validationErrors = [],
  freshness,
} = {}) {
  const recordingFreshness = freshness === null ? null : (freshness ?? (fallback
    ? {
      price_as_of: asOf,
      institutional_as_of: sessions.at(-2),
      is_fallback: true,
      fallback_reason: 'T86 尚未發布',
    }
    : {
      price_as_of: asOf, institutional_as_of: asOf, is_fallback: false, fallback_reason: null,
    }))
  return {
    as_of: asOf,
    baseline_date: '2026-08-21',
    session_dates: sessions,
    validation: { overall, errors: validationErrors },
    extensions: recordingFreshness === null ? {} : { recording_freshness: recordingFreshness },
  }
}

function lateStart(overrides = {}) {
  const sectorBoard = overrides.sectorBoard ?? board([
    ['3234', '光環', 'tpex', 20],
    ['6108', '競國', 'twse', -12],
    ['3037', '欣興', 'twse', 2],
    ['5001', '中間甲', 'twse', 0],
    ['5002', '中間乙', 'tpex', -1],
  ])
  return buildLateStartIntake({
    episode: 'EP50',
    airDate: '2026-08-28',
    slotType: 'fri',
    capturedAt: '2026-08-28T15:01:00+08:00',
    weekStart: '2026-08-24',
    marketPack: latePack(),
    marketPackReceipt: receipt('.tmp/editorial/late-market.json'),
    sectorBoard,
    sectorBoardReceipt: receipt('.tmp/editorial/late-sector.json'),
    conferenceEvents: parseMopsConferenceHtml(mopsHtml, { market: 'sii' }),
    conferenceReceipts: [receipt('.tmp/editorial/mops-sii.json'), receipt('.tmp/editorial/mops-otc.json')],
    trackingStocks: [{ stock_id: '3037', name: '欣興' }],
    trackingReceipt: receipt('../podcast/tracking-universe.md'),
    ...overrides,
  })
}

test('late-start 在 15:00:59 仍被拒絕，15:01:00 才准建立', () => {
  assert.throws(
    () => lateStart({ capturedAt: '2026-08-28T15:00:59+08:00' }),
    /必須不早於 2026-08-28T15:01:00\+08:00/u,
  )
  const intake = lateStart({ capturedAt: '2026-08-28T15:01:00+08:00' })
  assert.equal(intake.schema_version, 'editorial-intake/late-start-v2')
  assert.equal(intake.phase, 'late_start')
  assert.equal(intake.captured_at, '2026-08-28T15:01:00+08:00')
  assert.equal(intake.late_start_opens_at, '2026-08-28T15:01:00+08:00')
  assert.equal(intake.preclose_window_close, '2026-08-28T13:30:00+08:00')
})

test('late-start 不得倒填成 preclose，也不得跨日冒充當集 intake', () => {
  assert.throws(() => lateStart({ capturedAt: '2026-08-28T09:10:00+08:00' }), /不得倒填成 preclose/u)
  assert.throws(
    () => lateStart({ capturedAt: '2026-08-29T00:00:00+08:00' }),
    /跨日建立的不是 air_date 2026-08-28 的 intake/u,
  )
  // 邊界另一側：23:59:59 仍屬同一個播出日。
  assert.equal(lateStart({ capturedAt: '2026-08-28T23:59:59+08:00' }).phase, 'late_start')
})

test('assertLateStartWindow 的窗兩端都可獨立反證', () => {
  assert.deepEqual(
    assertLateStartWindow({ airDate: '2026-08-28', capturedAt: '2026-08-28T15:01:00+08:00' }),
    { opensAt: '2026-08-28T15:01:00+08:00', closesAt: '2026-08-29T00:00:00+08:00' },
  )
  assert.throws(
    () => assertLateStartWindow({ airDate: '2026-08-28', capturedAt: '2026-08-28T13:29:00+08:00' }),
    /必須不早於/u,
  )
})

test('late-start 只吃 frozen-as-of 完整 pack：provisional／偷夾 air-date session／非 recording pack 一律擋', () => {
  assert.throws(
    () => lateStart({
      marketPack: latePack({ overall: 'FAIL', validationErrors: ['provisional：盤中資料不得進 canonical'] }),
    }),
    /provisional／盤中 pack 不得當 frozen-as-of 錄音候選底/u,
  )
  assert.throws(
    () => lateStart({ marketPack: latePack({ asOf: '2026-08-28', sessions: [...LATE_SESSIONS, '2026-08-28'] }) }),
    /frozen market_as_of 必須早於 air_date 2026-08-28/u,
  )
  assert.throws(
    () => lateStart({ marketPack: latePack({ freshness: null }) }),
    /必須是 --recording pack/u,
  )
  // 未知 validation 狀態要 fail closed，不是預設放行。
  assert.throws(
    () => lateStart({ marketPack: latePack({ overall: 'LOOKS_FINE' }) }),
    /validation\.overall=LOOKS_FINE/u,
  )
})

test('late-start gap labels 誠實記下失去的是差分與事前性，分層 as-of 依來源加標', () => {
  const clean = lateStart()
  assert.deepEqual(clean.gap_labels.map((label) => label.id), [
    'preclose_window_missed',
    'no_preclose_to_postclose_delta',
    'hindsight_contaminated_selection',
    'same_day_deck_timing_unknown',
    'air_date_market_session_intentionally_excluded',
  ])
  assert.equal(clean.preclose_window_missed, true)
  assert.equal(clean.lost_capability, 'preclose_to_postclose_delta')
  assert.equal(clean.data_cutoff.institutional_as_of, '2026-08-27(Thu)')

  const layered = lateStart({ marketPack: latePack({ fallback: true }) })
  assert.deepEqual(layered.gap_labels.map((label) => label.id).slice(-1), ['layered_institutional_as_of'])
  assert.equal(layered.data_cutoff.institutional_as_of, '2026-08-26(Wed)')
  assert.match(layered.gap_labels.at(-1).statement, /T86 尚未發布/u)
})

test('late-start 是 frozen 候選底而不是 delta：排除 air-date session、不生任何 delta 欄位', () => {
  const intake = lateStart()
  assert.deepEqual(intake.data_cutoff.completed_sessions.at(-1), '2026-08-27(Thu)')
  assert.equal(intake.data_cutoff.market_as_of, '2026-08-27(Thu)')
  for (const key of ['market_delta', 'candidate_delta', 'conference_delta', 'required_rechecks', 'preclose']) {
    assert.equal(Object.hasOwn(intake, key), false, `late-start 不得出現 delta 欄位 ${key}`)
  }
  assert.deepEqual(
    intake.candidate_union.find((row) => row.stock_id === '6108').origins,
    ['bottom_mover', 'investor_conference'],
  )
  // 報酬快照只到 frozen as-of，欄位名不得暗示含 air-date 收盤。
  const mover = intake.candidate_union.find((row) => row.stock_id === '3234')
  assert.equal(mover.snapshot.frozen_as_of_return_pct, 20)
  assert.equal(Object.hasOwn(mover.snapshot, 'late_start_return_pct'), false)
  assert.equal(Object.hasOwn(mover.snapshot, 'preclose_return_pct'), false)
  assert.equal(intake.coverage.twse_ordinary_count, 1000)
  assert.equal(intake.coverage.candidate_union_count, intake.candidate_union.length)
})

test('late-start 仍要求 MOPS 雙市場 receipt 與完整 source receipt', () => {
  assert.throws(
    () => lateStart({ conferenceReceipts: [receipt('.tmp/editorial/mops-sii.json')] }),
    /至少要覆蓋 sii\/otc/u,
  )
  assert.throws(() => lateStart({ sectorBoardReceipt: { path: 'x.json' } }), /sector_board\.sha256 不合法/u)
})
