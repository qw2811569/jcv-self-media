import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

import { checkEditorialIntake } from './check-editorial-intake.mjs'

const CHECKER = path.join(import.meta.dirname, 'check-editorial-intake.mjs')
const EPISODE_TYPES = path.join(import.meta.dirname, 'episode-types.json')

function sha256File(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`)
}

function sourceReceipt(root, relative, value, extra = {}) {
  const file = path.join(root, ...relative.split('/'))
  if (typeof value === 'string') {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, value)
  } else {
    writeJson(file, value)
  }
  return { path: relative, sha256: sha256File(file), ...extra }
}

function registry(episode = 50) {
  const episodeArg = `ep${episode}`
  return {
    schema_version: 1,
    active_episode: episodeArg,
    episodes: {
      [episodeArg]: {
        episode,
        air_date: '2026-08-28',
        weekday: 'fri',
        slot_type: 'fri',
        previous_published_episode: `ep${episode - 1}`,
        status: 'in_production',
        exception: null,
      },
    },
  }
}

function makeFixture(t, { episode = 50 } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'editorial-intake-check-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.mkdirSync(path.join(root, 'tools'), { recursive: true })
  fs.copyFileSync(EPISODE_TYPES, path.join(root, 'tools', 'episode-types.json'))
  writeJson(path.join(root, 'episode-registry.json'), registry(episode))
  const episodeArg = `ep${episode}`
  const episodeLabel = `EP${episode}`
  const preSourceRoot = `${episodeArg}/editorial-intake-sources/preclose`
  const postSourceRoot = `${episodeArg}/editorial-intake-sources/postclose`

  const preSources = {
    market: sourceReceipt(root, `${preSourceRoot}/market-pack.provisional.json`, { as_of: '2026-08-27' }),
    sector: sourceReceipt(root, `${preSourceRoot}/sector-board.preclose.json`, { rows: 1900 }),
    sii: sourceReceipt(root, `${preSourceRoot}/mops-conferences-sii-202608.json`, { market: 'sii' }),
    otc: sourceReceipt(root, `${preSourceRoot}/mops-conferences-otc-202608.json`, { market: 'otc' }),
    tracking: sourceReceipt(root, `${preSourceRoot}/tracking-universe.snapshot.md`, '| 3037 | 欣興 |\n'),
  }
  const preclose = {
    schema_version: 'editorial-intake/preclose-v1',
    episode: episodeLabel,
    phase: 'preclose',
    air_date: '2026-08-28(Fri)',
    slot_type: 'fri',
    captured_at: '2026-08-28T09:10:00+08:00',
    market_close_deadline: '2026-08-28T13:30:00+08:00',
    data_cutoff: {
      market_as_of: '2026-08-27(Thu)',
      completed_sessions: [
        '2026-08-24(Mon)', '2026-08-25(Tue)', '2026-08-26(Wed)', '2026-08-27(Thu)',
      ],
      close_dependent_fields: ['2026-08-28 closing prices'],
    },
    source_receipts: [
      { id: 'provisional_market_pack', role: 'market_context', ...preSources.market },
      { id: 'preclose_sector_board', role: 'full_market_candidate_scan', ...preSources.sector },
      { id: 'mops_conferences_1', role: 'investor_conference_roster_and_decks', market: 'sii', ...preSources.sii },
      { id: 'mops_conferences_2', role: 'investor_conference_roster_and_decks', market: 'otc', ...preSources.otc },
      { id: 'tracking_universe', role: 'standing_watchlist', ...preSources.tracking },
    ],
    prior_context: [],
    market_candidates: { top: [], bottom: [], eligible_count: 1900 },
    investor_conferences: [],
    tracking_universe: [{ stock_id: '3037', name: '欣興' }],
    candidate_union: [{ stock_id: '3037', name: '欣興', origins: ['tracking_universe'], snapshot: {} }],
    coverage: {
      twse_ordinary_count: 1100,
      tpex_ordinary_count: 800,
      eligible_market_candidates: 1900,
      ranked_top_count: 0,
      ranked_bottom_count: 0,
      investor_conference_count: 0,
      tracking_stock_count: 1,
      candidate_union_count: 1,
      mops_markets: [],
    },
  }
  const preclosePath = path.join(root, episodeArg, 'editorial-intake.preclose.json')
  writeJson(preclosePath, preclose)

  const postSources = {
    market: sourceReceipt(root, `${postSourceRoot}/market-pack.postclose.json`, { as_of: '2026-08-28' }),
    sector: sourceReceipt(root, `${postSourceRoot}/sector-board.postclose.json`, { rows: 1905 }),
    sii: sourceReceipt(root, `${postSourceRoot}/mops-conferences-sii-202608.json`, { market: 'sii' }),
    otc: sourceReceipt(root, `${postSourceRoot}/mops-conferences-otc-202608.json`, { market: 'otc' }),
  }
  const postclose = {
    schema_version: 'editorial-intake/postclose-delta-v1',
    episode: episodeLabel,
    phase: 'postclose_delta',
    air_date: '2026-08-28(Fri)',
    built_at: '2026-08-28T15:40:00+08:00',
    preclose: {
      path: `${episodeArg}/editorial-intake.preclose.json`,
      sha256: sha256File(preclosePath),
    },
    current_source_receipts: [
      { id: 'current_market_pack', role: 'closing_market_delta', ...postSources.market },
      { id: 'current_sector_board', role: 'closing_candidate_delta', ...postSources.sector },
      { id: 'mops_conferences_1', role: 'closing_conference_and_deck_delta', market: 'sii', ...postSources.sii },
      { id: 'mops_conferences_2', role: 'closing_conference_and_deck_delta', market: 'otc', ...postSources.otc },
    ],
    market_delta: {
      before_as_of: '2026-08-27(Thu)',
      after_as_of: '2026-08-28(Fri)',
      new_sessions: ['2026-08-28(Fri)'],
      rows: [
        {
          date: '2026-08-28(Fri)', market: 'twse', index_close: 45000, index_change_pts: 100,
          turnover_ntd: 700_000_000_000, advancing: 700, declining: 400, institutional_net_ntd: 10,
        },
        {
          date: '2026-08-28(Fri)', market: 'tpex', index_close: 300, index_change_pts: 2,
          turnover_ntd: 150_000_000_000, advancing: 500, declining: 300, institutional_net_ntd: null,
        },
      ],
    },
    candidate_delta: {
      top_entered: [], top_exited: [], bottom_entered: [], bottom_exited: [], changed_returns: [],
    },
    conference_delta: {
      mops_ir_as_of: '2026-08-28T15:40:00+08:00',
      mainline_relevance: {
        basis: 'preclose_cross_signal_candidates',
        source: {
          path: `${episodeArg}/editorial-intake.preclose.json`,
          sha256: sha256File(preclosePath),
        },
        stock_ids: [],
      },
      pending_after_snapshot: [],
      added_events: [],
      removed_events: [],
      presentation_added: [],
    },
    required_rechecks: ['MOPS_IR_AFTER_SNAPSHOT_MANUAL_RECHECK：snapshot frozen as-of 2026-08-28T15:40:00+08:00。'],
  }
  const postclosePath = path.join(root, episodeArg, 'editorial-intake.postclose-delta.json')
  writeJson(postclosePath, postclose)

  const rewritePreclose = (mutator) => {
    const value = JSON.parse(fs.readFileSync(preclosePath, 'utf8'))
    mutator(value)
    writeJson(preclosePath, value)
  }
  const rewritePostclose = (mutator) => {
    const value = JSON.parse(fs.readFileSync(postclosePath, 'utf8'))
    mutator(value)
    writeJson(postclosePath, value)
  }
  return {
    root, episodeArg, preclosePath, postclosePath, preSources, postSources,
    rewritePreclose, rewritePostclose,
  }
}

function errorsOf(fixture, phase) {
  return checkEditorialIntake({
    podcastDir: fixture.root,
    episodeArg: fixture.episodeArg,
    phase,
  }).errors.join('\n')
}

test('valid：EP50 preclose 與 postclose delta 都通過，CLI 也回 PASS', (t) => {
  const fixture = makeFixture(t)
  assert.equal(errorsOf(fixture, 'preclose'), '')
  assert.equal(errorsOf(fixture, 'postclose'), '')
  const child = spawnSync(process.execPath, [
    CHECKER, fixture.episodeArg, '--phase', 'postclose', '--podcast-dir', fixture.root,
  ], { encoding: 'utf8' })
  assert.equal(child.status, 0, `${child.stdout}${child.stderr}`)
  assert.match(child.stdout, /EDITORIAL_INTAKE_PASS EP50 phase=postclose candidates=1/u)
})

test('valid：已確認休市日可交零市場差分，但拒絕假造當日交易列', (t) => {
  const fixture = makeFixture(t)
  const registryFile = path.join(fixture.root, 'episode-registry.json')
  const registryValue = JSON.parse(fs.readFileSync(registryFile, 'utf8'))
  registryValue.episodes.ep50.air_date = '2026-09-25'
  writeJson(registryFile, registryValue)
  const preMarketFile = path.join(fixture.root, fixture.preSources.market.path)
  writeJson(preMarketFile, { as_of: '2026-09-24' })
  fixture.rewritePreclose((value) => {
    value.air_date = '2026-09-25(Fri)'
    value.captured_at = '2026-09-25T09:10:00+08:00'
    value.market_close_deadline = '2026-09-25T13:30:00+08:00'
    value.data_cutoff.market_as_of = '2026-09-24(Thu)'
    value.data_cutoff.completed_sessions = ['2026-09-24(Thu)']
    value.source_receipts.find((item) => item.role === 'market_context').sha256 = sha256File(preMarketFile)
  })
  const postMarketFile = path.join(fixture.root, fixture.postSources.market.path)
  writeJson(postMarketFile, { as_of: '2026-09-24', session_dates: ['2026-09-24'] })
  fixture.rewritePostclose((value) => {
    value.air_date = '2026-09-25(Fri)'
    value.built_at = '2026-09-25T13:17:04+08:00'
    value.preclose.sha256 = sha256File(fixture.preclosePath)
    value.current_source_receipts.find((item) => item.role === 'closing_market_delta').sha256 = sha256File(postMarketFile)
    value.market_delta = {
      before_as_of: '2026-09-24(Thu)', after_as_of: '2026-09-24(Thu)',
      new_sessions: [], rows: [],
    }
    value.conference_delta.mops_ir_as_of = value.built_at
    value.conference_delta.mainline_relevance.source.sha256 = sha256File(fixture.preclosePath)
    value.required_rechecks.push('2026-09-25 上市與上櫃中秋節休市；行情截至 2026-09-24，不存在 2026-09-25 收盤或當日法人資料。')
  })
  assert.equal(errorsOf(fixture, 'postclose'), '')
  fixture.rewritePostclose((value) => {
    value.market_delta.new_sessions = ['2026-09-25(Fri)']
  })
  assert.match(errorsOf(fixture, 'postclose'), /休市日 postclose.market_delta.new_sessions 必須為空/u)
})

test('hostile：盤後偽造 preclose 必須 BLOCK', (t) => {
  const fixture = makeFixture(t)
  fixture.rewritePreclose((value) => { value.captured_at = '2026-08-28T13:31:00+08:00' })
  assert.match(errorsOf(fixture, 'preclose'), /不得盤後偽造 preclose/u)
})

test('hostile：MOPS 少 sii／otc 任一市場必須 BLOCK', (t) => {
  const fixture = makeFixture(t)
  fixture.rewritePreclose((value) => {
    value.source_receipts = value.source_receipts.filter((receipt) => receipt.market !== 'otc')
  })
  assert.match(errorsOf(fixture, 'preclose'), /缺 MOPS otc source coverage/u)
})

test('hostile：postclose current source hash drift 必須 BLOCK', (t) => {
  const fixture = makeFixture(t)
  fs.appendFileSync(path.join(fixture.root, fixture.postSources.sii.path), '\nDRIFT\n')
  assert.match(errorsOf(fixture, 'postclose'), /sha256 與 current source 不一致/u)
})

test('hostile：postclose parent SHA drift 必須 BLOCK', (t) => {
  const fixture = makeFixture(t)
  fs.appendFileSync(fixture.preclosePath, '\n')
  assert.match(errorsOf(fixture, 'postclose'), /postclose\.preclose\.sha256 與 current source 不一致/u)
})

test('hostile：postclose 缺 MOPS/IR as-of 必須 BLOCK', (t) => {
  const fixture = makeFixture(t)
  fixture.rewritePostclose((value) => { delete value.conference_delta.mops_ir_as_of })
  assert.match(errorsOf(fixture, 'postclose'), /mops_ir_as_of/u)
})

test('hostile：pending_after_snapshot 股票不在 data-driven relevance 必須 BLOCK', (t) => {
  const fixture = makeFixture(t)
  fixture.rewritePostclose((value) => {
    value.conference_delta.pending_after_snapshot = [{
      event_id: 'sii:1001:2026-08-28:fixture',
      stock_id: '1001',
      name: '測試公司',
      scheduled_at: '2026-08-28T16:00:00+08:00',
      status: 'PENDING_AFTER_SNAPSHOT',
      reason: 'scheduled_after_snapshot',
      checkpoint: 'manual_recheck_after_event',
    }]
  })
  assert.match(errorsOf(fixture, 'postclose'), /不在 mainline_relevance\.stock_ids/u)
})

test('hostile：postclose 沒有 frozen snapshot 的人工重驗 marker 必須 BLOCK', (t) => {
  const fixture = makeFixture(t)
  fixture.rewritePostclose((value) => { value.required_rechecks = ['一般 checkpoint。'] })
  assert.match(errorsOf(fixture, 'postclose'), /MOPS_IR_AFTER_SNAPSHOT_MANUAL_RECHECK/u)
})

test('hostile：TWSE／TPEx scanned count 任一為零必須 BLOCK', (t) => {
  const fixture = makeFixture(t)
  fixture.rewritePreclose((value) => { value.coverage.tpex_ordinary_count = 0 })
  assert.match(errorsOf(fixture, 'preclose'), /tpex_ordinary_count 必須是大於 0/u)
})

test('hostile：candidate union 為空必須 BLOCK', (t) => {
  const fixture = makeFixture(t)
  fixture.rewritePreclose((value) => {
    value.candidate_union = []
    value.coverage.candidate_union_count = 0
  })
  const errors = errorsOf(fixture, 'preclose')
  assert.match(errors, /candidate_union 不得為空/u)
  assert.match(errors, /candidate_union_count 必須大於 0/u)
})

test('hostile：postclose 必須有 air-date delta 且 TWSE／TPEx 成對', (t) => {
  const fixture = makeFixture(t)
  fixture.rewritePostclose((value) => {
    value.market_delta.new_sessions = ['2026-08-27(Thu)']
    value.market_delta.rows = value.market_delta.rows.filter((row) => row.market === 'twse')
  })
  const errors = errorsOf(fixture, 'postclose')
  assert.match(errors, /new_sessions 必須含 air_date 2026-08-28\(Fri\)/u)
  assert.match(errors, /缺 2026-08-27\(Thu\) tpex air-date delta/u)
})

test('hostile：source path 不得經過 symlink', (t) => {
  const fixture = makeFixture(t)
  const target = path.join(fixture.root, fixture.preSources.sii.path)
  const linkRelative = `${fixture.episodeArg}/editorial-intake-sources/preclose/mops-sii-link.json`
  const link = path.join(fixture.root, linkRelative)
  fs.symlinkSync(target, link)
  fixture.rewritePreclose((value) => {
    const receipt = value.source_receipts.find((item) => item.market === 'sii')
    receipt.path = linkRelative
    receipt.sha256 = sha256File(target)
  })
  assert.match(errorsOf(fixture, 'preclose'), /不得經過 symlink/u)
})

test('EP49 與更早集數不得建立假 editorial intake receipt', (t) => {
  const fixture = makeFixture(t, { episode: 49 })
  assert.match(errorsOf(fixture, 'preclose'), /只適用 EP50\+/u)
})


// --- late-start phase -------------------------------------------------------

const LATE_PACK = {
  as_of: '2026-08-27',
  baseline_date: '2026-08-21',
  session_dates: ['2026-08-24', '2026-08-25', '2026-08-26', '2026-08-27'],
  rows: ['2026-08-24', '2026-08-25', '2026-08-26', '2026-08-27']
    .flatMap((date) => [{ date, market: 'twse' }, { date, market: 'tpex' }]),
  validation: { overall: 'PENDING_CHECKER', errors: [] },
  extensions: {
    recording_freshness: {
      price_as_of: '2026-08-27',
      institutional_as_of: '2026-08-27',
      is_fallback: false,
      fallback_reason: null,
    },
  },
}

function lateStartGapLabels() {
  return [
    { id: 'preclose_window_missed', statement: '錯過 2026-08-28T13:30:00+08:00 前的候選底建立窗。' },
    { id: 'no_preclose_to_postclose_delta', statement: '沒有 preclose 基準，永遠不會有 delta。' },
    { id: 'hindsight_contaminated_selection', statement: '研究在 air date 收盤後開始，不得宣稱收盤前選定。' },
    { id: 'same_day_deck_timing_unknown', statement: '無法分辨當日簡報是收盤前或收盤後公告。' },
    { id: 'air_date_market_session_intentionally_excluded', statement: '錄音優先，明示排除 2026-08-28 session。' },
  ]
}

function makeLateStartFixture(t, { episode = 50, withPreclose = false } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'editorial-intake-late-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.mkdirSync(path.join(root, 'tools'), { recursive: true })
  fs.copyFileSync(EPISODE_TYPES, path.join(root, 'tools', 'episode-types.json'))
  writeJson(path.join(root, 'episode-registry.json'), registry(episode))
  const episodeArg = `ep${episode}`
  const sourceRoot = `${episodeArg}/editorial-intake-sources/late-start`

  const sources = {
    market: sourceReceipt(root, `${sourceRoot}/market-pack.late-start.json`, LATE_PACK),
    sector: sourceReceipt(root, `${sourceRoot}/sector-board.late-start.json`, { rows: 1905 }),
    sii: sourceReceipt(root, `${sourceRoot}/mops-conferences-sii-202608.json`, { market: 'sii' }),
    otc: sourceReceipt(root, `${sourceRoot}/mops-conferences-otc-202608.json`, { market: 'otc' }),
    tracking: sourceReceipt(root, `${sourceRoot}/tracking-universe.snapshot.md`, '| 3037 | 欣興 |\n'),
  }
  const lateStart = {
    schema_version: 'editorial-intake/late-start-v2',
    episode: `EP${episode}`,
    phase: 'late_start',
    air_date: '2026-08-28(Fri)',
    slot_type: 'fri',
    captured_at: '2026-08-28T15:04:00+08:00',
    preclose_window_missed: true,
    preclose_window_close: '2026-08-28T13:30:00+08:00',
    late_start_opens_at: '2026-08-28T15:01:00+08:00',
    lost_capability: 'preclose_to_postclose_delta',
    gap_labels: lateStartGapLabels(),
    data_cutoff: {
      market_as_of: '2026-08-27(Thu)',
      completed_sessions: [
        '2026-08-24(Mon)', '2026-08-25(Tue)', '2026-08-26(Wed)', '2026-08-27(Thu)',
      ],
      price_as_of: '2026-08-27(Thu)',
      institutional_as_of: '2026-08-27(Thu)',
      unavailable_preclose_fields: ['2026-08-28 pre-close candidate ranking'],
    },
    source_receipts: [
      { id: 'late_start_market_pack', role: 'market_context', ...sources.market },
      { id: 'late_start_sector_board', role: 'full_market_candidate_scan', ...sources.sector },
      { id: 'mops_conferences_1', role: 'investor_conference_roster_and_decks', market: 'sii', ...sources.sii },
      { id: 'mops_conferences_2', role: 'investor_conference_roster_and_decks', market: 'otc', ...sources.otc },
      { id: 'tracking_universe', role: 'standing_watchlist', ...sources.tracking },
    ],
    prior_context: [],
    market_candidates: { top: [], bottom: [], eligible_count: 1905 },
    investor_conferences: [],
    tracking_universe: [{ stock_id: '3037', name: '欣興' }],
    candidate_union: [{ stock_id: '3037', name: '欣興', origins: ['tracking_universe'], snapshot: {} }],
    coverage: {
      twse_ordinary_count: 1100,
      tpex_ordinary_count: 800,
      eligible_market_candidates: 1905,
      ranked_top_count: 0,
      ranked_bottom_count: 0,
      investor_conference_count: 0,
      tracking_stock_count: 1,
      candidate_union_count: 1,
      mops_markets: ['otc', 'sii'],
    },
  }
  const lateStartPath = path.join(root, episodeArg, 'editorial-intake.late-start.json')
  writeJson(lateStartPath, lateStart)
  if (withPreclose) {
    writeJson(path.join(root, episodeArg, 'editorial-intake.preclose.json'), { schema_version: 'editorial-intake/preclose-v1' })
  }
  const rewrite = (mutator) => {
    const value = JSON.parse(fs.readFileSync(lateStartPath, 'utf8'))
    mutator(value)
    writeJson(lateStartPath, value)
  }
  return { root, episodeArg, lateStartPath, sources, rewrite }
}

test('valid：EP50 late-start 通過，CLI 的 PASS 行必須把 gap label 一起印出來', (t) => {
  const fixture = makeLateStartFixture(t)
  assert.equal(errorsOf(fixture, 'late-start'), '')
  const child = spawnSync(process.execPath, [
    CHECKER, fixture.episodeArg, '--phase', 'late-start', '--podcast-dir', fixture.root,
  ], { encoding: 'utf8' })
  assert.equal(child.status, 0, `${child.stdout}${child.stderr}`)
  assert.match(child.stdout, /EDITORIAL_INTAKE_PASS EP50 phase=late-start candidates=1/u)
  // PASS 不得讀成「什麼都沒少」。
  assert.match(child.stdout, /gaps=preclose_window_missed,no_preclose_to_postclose_delta,/u)
  assert.match(child.stdout, /air_date_market_session_intentionally_excluded/u)
})

test('hostile：late-start 在 15:01 前建立必須 BLOCK（倒填成假 preclose）', (t) => {
  const fixture = makeLateStartFixture(t)
  fixture.rewrite((value) => { value.captured_at = '2026-08-28T15:00:59+08:00' })
  assert.match(errorsOf(fixture, 'late-start'), /必須不早於 2026-08-28T15:01:00\+08:00/u)
  fixture.rewrite((value) => { value.captured_at = '2026-08-28T15:01:00+08:00' })
  assert.equal(errorsOf(fixture, 'late-start'), '')
})

test('hostile：late-start 跨日建立必須 BLOCK', (t) => {
  const fixture = makeLateStartFixture(t)
  fixture.rewrite((value) => { value.captured_at = '2026-08-29T09:00:00+08:00' })
  assert.match(errorsOf(fixture, 'late-start'), /跨日建立的不是 air_date 2026-08-28 的 intake/u)
})

test('hostile：late-start 少任一必填 gap label 或自創標籤都要 BLOCK', (t) => {
  const fixture = makeLateStartFixture(t)
  fixture.rewrite((value) => {
    value.gap_labels = value.gap_labels.filter((label) => label.id !== 'hindsight_contaminated_selection')
  })
  assert.match(errorsOf(fixture, 'late-start'), /缺必填 hindsight_contaminated_selection/u)

  const invented = makeLateStartFixture(t)
  invented.rewrite((value) => {
    value.gap_labels.push({ id: 'basically_equivalent_to_preclose', statement: '其實跟盤前一樣。' })
  })
  assert.match(errorsOf(invented, 'late-start'), /不在 late-start gap label 字彙內；不得自創標籤/u)
})

test('hostile：來源 pack 分層 as-of 卻拿掉 layered gap label 必須 BLOCK', (t) => {
  const fixture = makeLateStartFixture(t)
  const packPath = path.join(fixture.root, fixture.sources.market.path)
  const pack = JSON.parse(fs.readFileSync(packPath, 'utf8'))
  pack.extensions.recording_freshness = {
    price_as_of: '2026-08-27', institutional_as_of: '2026-08-26', is_fallback: true, fallback_reason: 'T86 尚未發布',
  }
  writeJson(packPath, pack)
  fixture.rewrite((value) => {
    value.source_receipts.find((item) => item.role === 'market_context').sha256 = sha256File(packPath)
    value.data_cutoff.institutional_as_of = '2026-08-26(Wed)'
  })
  assert.match(errorsOf(fixture, 'late-start'), /gap_labels 必須含 layered_institutional_as_of/u)
})

test('hostile：宣稱分層但來源 pack 沒分層必須 BLOCK（不得倒過來灌假邊界）', (t) => {
  const fixture = makeLateStartFixture(t)
  fixture.rewrite((value) => {
    value.gap_labels.push({ id: 'layered_institutional_as_of', statement: '假裝有分層。' })
  })
  assert.match(errorsOf(fixture, 'late-start'), /沒有分層 as-of，不得宣告 layered_institutional_as_of/u)
})

test('hostile：late-start 建在 provisional pack 上必須 BLOCK', (t) => {
  const fixture = makeLateStartFixture(t)
  const packPath = path.join(fixture.root, fixture.sources.market.path)
  const pack = JSON.parse(fs.readFileSync(packPath, 'utf8'))
  pack.validation = { overall: 'FAIL', errors: ['provisional：盤中資料不得進 canonical'] }
  writeJson(packPath, pack)
  fixture.rewrite((value) => {
    value.source_receipts.find((item) => item.role === 'market_context').sha256 = sha256File(packPath)
  })
  const errors = errorsOf(fixture, 'late-start')
  assert.match(errors, /validation\.overall=FAIL 不可接受/u)
  assert.match(errors, /validation\.errors 必須為空/u)
})

test('hostile：late-start source hash drift 必須 BLOCK', (t) => {
  const fixture = makeLateStartFixture(t)
  fs.appendFileSync(path.join(fixture.root, fixture.sources.sii.path), '\nDRIFT\n')
  assert.match(errorsOf(fixture, 'late-start'), /sha256 與 current source 不一致/u)
})

test('hostile：late-start 少 sii／otc 任一市場必須 BLOCK', (t) => {
  const fixture = makeLateStartFixture(t)
  fixture.rewrite((value) => {
    value.source_receipts = value.source_receipts.filter((receipt) => receipt.market !== 'otc')
  })
  assert.match(errorsOf(fixture, 'late-start'), /缺 MOPS otc source coverage/u)
})

test('hostile：late-start 的 TWSE／TPEx scanned count 與 candidate union 仍有牙齒', (t) => {
  const fixture = makeLateStartFixture(t)
  fixture.rewrite((value) => {
    value.coverage.tpex_ordinary_count = 0
    value.candidate_union = []
    value.coverage.candidate_union_count = 0
  })
  const errors = errorsOf(fixture, 'late-start')
  assert.match(errors, /late_start\.coverage\.tpex_ordinary_count 必須是大於 0/u)
  assert.match(errors, /late_start\.candidate_union 不得為空/u)
})

test('hostile：frozen late-start 少了 air-date excluded gap 必須 BLOCK', (t) => {
  const fixture = makeLateStartFixture(t)
  fixture.rewrite((value) => {
    value.gap_labels = value.gap_labels.filter((label) => label.id !== 'air_date_market_session_intentionally_excluded')
  })
  const errors = errorsOf(fixture, 'late-start')
  assert.match(errors, /必須含 air_date_market_session_intentionally_excluded/u)
})

test('hostile：frozen late-start source pack 不得偷夾 air-date session，且每日兩市必須成對', (t) => {
  const fixture = makeLateStartFixture(t)
  const packPath = path.join(fixture.root, fixture.sources.market.path)
  const pack = JSON.parse(fs.readFileSync(packPath, 'utf8'))
  pack.as_of = '2026-08-28'
  pack.session_dates.push('2026-08-28')
  pack.rows.push({ date: '2026-08-28', market: 'twse' })
  pack.extensions.recording_freshness = {
    price_as_of: '2026-08-28', institutional_as_of: '2026-08-28', is_fallback: false, fallback_reason: null,
  }
  writeJson(packPath, pack)
  fixture.rewrite((value) => {
    value.source_receipts.find((item) => item.role === 'market_context').sha256 = sha256File(packPath)
  })
  const errors = errorsOf(fixture, 'late-start')
  assert.match(errors, /frozen pack 明示排除 air-date session/u)
  assert.match(errors, /2026-08-28 必須恰有 TWSE／TPEx 成對完整 session/u)
})

test('hostile：late-start 不得夾帶 delta 欄位，也不得改掉 lost_capability', (t) => {
  const fixture = makeLateStartFixture(t)
  fixture.rewrite((value) => {
    value.candidate_delta = { top_entered: [] }
    value.lost_capability = 'nothing'
  })
  const errors = errorsOf(fixture, 'late-start')
  assert.match(errors, /late_start 有 schema 未宣告欄位：candidate_delta/u)
  assert.match(errors, /lost_capability 必須是 preclose_to_postclose_delta/u)
})

test('hostile：preclose 與 late-start 同時存在必須 BLOCK（provenance 不得兩份）', (t) => {
  const fixture = makeLateStartFixture(t, { withPreclose: true })
  const message = /不得同時存在；一集只能有一個候選底 provenance/u
  assert.match(errorsOf(fixture, 'late-start'), message)
  assert.match(errorsOf(fixture, 'preclose'), message)
})

test('late-start 也只適用 EP50+', (t) => {
  const fixture = makeLateStartFixture(t, { episode: 49 })
  assert.match(errorsOf(fixture, 'late-start'), /只適用 EP50\+/u)
})
