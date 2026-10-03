import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

import { seasonWeeks, writeSeason } from './testlib/industry-season-fixture.mjs'
import {
  buildCoworkBrief,
  writeCoworkBrief,
  resolveIndustryInputs,
  resolvePriorActualTranscript,
  researchVoiceRoleLeaks,
} from './build-cowork-brief.mjs'
import { checkCoworkBrief } from './check-cowork-brief.mjs'
import { checkEditorialIntake } from './check-editorial-intake.mjs'
import { resolveMaterialCandidates } from './prepare-cowork-materials.mjs'
import { checkCoworkStaged } from './check-cowork-staged.mjs'
import { inspectCoworkHandoff } from './run-cowork-handoff.mjs'
import { freezeBoundMethods } from './lib/bound-method-snapshots.mjs'
import { authorContext } from './lib/podcast-author-context.mjs'
import { selectTranscript } from './lib/transcript-authority.mjs'

const TOOL = path.join(import.meta.dirname, 'build-cowork-brief.mjs')
const STAGED_CHECKER = path.join(import.meta.dirname, 'check-cowork-staged.mjs')
const TRACKING_SYNC = path.join(import.meta.dirname, 'sync-tracking-universe.mjs')
const EPISODE_TYPES = path.join(import.meta.dirname, 'episode-types.json')

function writeText(file, value = 'fixture') {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, `${value}\n`)
}

function writeJson(file, value) {
  writeText(file, JSON.stringify(value, null, 2))
}

function sha256File(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}

function writePostCloseWitness(root, airDate) {
  writeJson(path.join(root, '.tmp/post-close/latest.json'), {
    schema_version: 'post-close-operational-witness/v1',
    run_id: `${airDate.replaceAll('-', '')}T070103Z-fixture`,
    started_at: `${airDate}T07:01:03Z`,
    updated_at: `${airDate}T07:03:08Z`,
    status: 'RECORDING_DATA_READY_RELEASE_BLOCKED',
    phase: 'release-best-effort',
    exit_code: 0,
    episode: 'auto',
    node_path: '/fixture/node',
    node_version: 'v24.13.1',
    recording_lane_exit_code: 3,
    release_lane_exit_code: 1,
    strategy_evaluation_exit_code: 0,
    message: '錄音資料已就緒；release producer 未完成',
    log_path: '/fixture/post-close.log',
  })
}

function makePodcastRoot(t, prefix) {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  t.after(() => fs.rmSync(workspace, { recursive: true, force: true }))
  const root = path.join(workspace, 'docs/self-media/podcast')
  fs.mkdirSync(root, { recursive: true })
  return root
}

function writeTrackingSnapshot(root) {
  writeText(path.resolve(root, '../../podcast/tracking-universe.md'), `---
universe_version: 2026-07-27.002
last_updated: 2026-09-02T15:00:00+08:00
content_hash: ${'a'.repeat(64)}
---

# Tracking Universe

| # | 代碼 | 名稱 |
| --- | --- | --- |
| 1 | 3037 | 欣興 |`)
  const child = spawnSync(process.execPath, [
    TRACKING_SYNC,
    '--write',
    '--podcast-dir', root,
  ], { encoding: 'utf8' })
  assert.equal(child.status, 0, `${child.stdout}${child.stderr}`)
}

function baseDocs(root) {
  fs.mkdirSync(path.join(root, 'tools'), { recursive: true })
  fs.copyFileSync(EPISODE_TYPES, path.join(root, 'tools', 'episode-types.json'))
  writeText(path.join(root, 'episode-workflow.md'), 'current three segment workflow')
  writeText(path.join(root, 'editorial-method.md'), 'current editorial method')
  writeText(path.join(root, 'audience-and-tone.md'), 'audience contract')
  writeText(path.join(root, 'voice-profile-奎叔.md'), 'voice contract')
  writeText(path.join(root, 'review/error-ledger.jsonl'), '{"status":"open"}')
  writeText(path.join(root, 'decisions/owner-rulings.jsonl'), '{"id":"R001","owner_words_verbatim":true,"owner_words":"fixture ruling"}')
  for (const [, file] of METHOD_CANONICAL_FILES) writeText(path.join(root, file), `fixture ${file}`)
  for (const [, file] of VOICE_CALIBRATION_FILES) writeText(path.join(root, file), `fixture ${file}`)
}

// EP55 起補綁的方法規範原件；role 與檔名要跟 build-cowork-brief.mjs 的 METHOD_CANONICAL_INPUTS
// 一致，但這裡刻意寫死一份而不 import：import 過來就變成「拿被測值當 expected」，
// builder 少綁一份、role 拼錯都會跟著一起綠。
const METHOD_CANONICAL_FILES = [
  ['cowork_workflow', 'cowork-workflow.md'],
  ['production_guideline', 'production-guideline.md'],
  ['ep_planning_checklist', 'ep-planning-checklist.md'],
  ['episode_playbook', 'EPISODE-PLAYBOOK.md'],
  ['card_format_system', 'card-format-system.md'],
  ['short_video_tagging', 'short-video-tagging.md'],
  ['handoff_gate', 'handoff-gate.md'],
]

// EP55 起補綁的口吻校準原件；同樣刻意寫死而不 import，理由與 METHOD_CANONICAL_FILES 相同：
// import 過來就變成拿被測值當 expected，builder 少綁一份或 role 拼錯會跟著一起綠。
const VOICE_CALIBRATION_FILES = [
  ['voice_lexicon', 'voice-lexicon-奎叔.md'],
  ['pre_write_transcript_review', 'pre-write-transcript-review.md'],
]

test('前集已發布但尚無實錄時，只退到最近有 actual 逐字稿的已發布集', (t) => {
  const root = makePodcastRoot(t, 'prior-actual-fallback-')
  const registryPath = path.join(root, 'episode-registry.json')
  writeJson(registryPath, {
    episodes: {
      ep57: { status: 'published', previous_published_episode: 'ep56' },
      ep56: { status: 'published', previous_published_episode: 'ep54' },
      ep54: { status: 'published', previous_published_episode: null },
    },
  })
  writeText(path.join(root, 'ep56/ep56-逐字稿.md'), '# actual EP56')
  writeText(path.join(root, 'ep57/cowork/staged/broadcast-script.md'), '# staged is not actual')
  const contract = { registry: { previous_published_episode: 'ep57' }, sources: { episodeRegistry: { path: registryPath } } }
  assert.equal(resolvePriorActualTranscript(root, contract), 'ep56/ep56-逐字稿.md')
})

test('registry 舊 previous_published_episode 鏈不得跳過後來上架的 EP56 實錄', (t) => {
  const root = makePodcastRoot(t, 'prior-actual-stale-chain-')
  const registryPath = path.join(root, 'episode-registry.json')
  writeJson(registryPath, {
    episodes: {
      ep57: { status: 'published', air_date: '2026-09-23', previous_published_episode: 'ep53' },
      ep56: { status: 'published', air_date: '2026-09-18', previous_published_episode: 'ep53' },
      ep53: { status: 'published', air_date: '2026-09-09', previous_published_episode: null },
    },
  })
  writeText(path.join(root, 'ep56/ep56-逐字稿.md'), '# actual EP56')
  writeText(path.join(root, 'ep56/ep56-audio-edit-filter.txt'), 'filter instructions are not a transcript')
  writeText(path.join(root, 'ep53/ep53-逐字稿.md'), '# actual EP53')
  const contract = {
    registry: { air_date: '2026-09-25', previous_published_episode: 'ep57' },
    sources: { episodeRegistry: { path: registryPath } },
  }
  assert.equal(resolvePriorActualTranscript(root, contract), 'ep56/ep56-逐字稿.md')
})

test('已校對逐字稿優先於同集多份 ASR txt sidecar', (t) => {
  const root = makePodcastRoot(t, 'prior-actual-asr-sidecars-')
  const registryPath = path.join(root, 'episode-registry.json')
  writeJson(registryPath, { episodes: {
    ep58: { status: 'published', air_date: '2026-09-25', previous_published_episode: null },
  } })
  writeText(path.join(root, 'ep58/ep58-逐字稿.md'), '# actual EP58')
  writeText(path.join(root, 'ep58/ep58.txt'), 'raw ASR')
  writeText(path.join(root, 'ep58/ep58.mlx-turbo.txt'), 'second raw ASR')
  const contract = {
    registry: { air_date: '2026-09-30', previous_published_episode: 'ep58' },
    sources: { episodeRegistry: { path: registryPath } },
  }
  assert.equal(resolvePriorActualTranscript(root, contract), 'ep58/ep58-逐字稿.md')
})

test('前集鏈只有 staged 稿或形成循環時，不冒充 actual', (t) => {
  const root = makePodcastRoot(t, 'prior-actual-no-fake-')
  const registryPath = path.join(root, 'episode-registry.json')
  writeJson(registryPath, {
    episodes: {
      ep57: { status: 'published', previous_published_episode: 'ep56' },
      ep56: { status: 'published', previous_published_episode: 'ep57' },
    },
  })
  writeText(path.join(root, 'ep57/cowork/staged/broadcast-script.md'), '# staged is not actual')
  const contract = { registry: { previous_published_episode: 'ep57' }, sources: { episodeRegistry: { path: registryPath } } }
  assert.throws(() => resolvePriorActualTranscript(root, contract), /形成循環/u)
})

function sourceReceipt(root, relative, value) {
  const file = path.join(root, ...relative.split('/'))
  if (typeof value === 'string') writeText(file, value)
  else writeJson(file, value)
  return { path: relative, sha256: sha256File(file) }
}

function writeEditorialIntakePreclose(root, {
  episodeArg,
  episode,
  airDate,
  airDateLabel,
  slotType,
  marketAsOf,
  completedSessions,
}) {
  const sourceRoot = `${episodeArg}/editorial-intake-sources/preclose`
  const sources = {
    market: sourceReceipt(root, `${sourceRoot}/market-pack.provisional.json`, { as_of: marketAsOf }),
    sector: sourceReceipt(root, `${sourceRoot}/sector-board.preclose.json`, { rows: 1900 }),
    sii: sourceReceipt(root, `${sourceRoot}/mops-conferences-sii-202609.json`, { market: 'sii' }),
    otc: sourceReceipt(root, `${sourceRoot}/mops-conferences-otc-202609.json`, { market: 'otc' }),
    tracking: sourceReceipt(root, `${sourceRoot}/tracking-universe.snapshot.md`, '| 3037 | 欣興 |'),
  }
  writeJson(path.join(root, episodeArg, 'editorial-intake.preclose.json'), {
    schema_version: 'editorial-intake/preclose-v1',
    episode: `EP${episode}`,
    phase: 'preclose',
    air_date: airDateLabel,
    slot_type: slotType,
    captured_at: `${airDate}T09:10:00+08:00`,
    market_close_deadline: `${airDate}T13:30:00+08:00`,
    data_cutoff: {
      market_as_of: marketAsOf,
      completed_sessions: completedSessions,
      close_dependent_fields: [`${airDate} closing prices`],
    },
    source_receipts: [
      { id: 'provisional_market_pack', role: 'market_context', ...sources.market },
      { id: 'preclose_sector_board', role: 'full_market_candidate_scan', ...sources.sector },
      {
        id: 'mops_conferences_1',
        role: 'investor_conference_roster_and_decks',
        market: 'sii',
        ...sources.sii,
      },
      {
        id: 'mops_conferences_2',
        role: 'investor_conference_roster_and_decks',
        market: 'otc',
        ...sources.otc,
      },
      { id: 'tracking_universe', role: 'standing_watchlist', ...sources.tracking },
    ],
    prior_context: [],
    market_candidates: { top: [], bottom: [], eligible_count: 1900 },
    investor_conferences: [],
    tracking_universe: [{ stock_id: '3037', name: '欣興' }],
    candidate_union: [{
      stock_id: '3037',
      name: '欣興',
      origins: ['tracking_universe'],
      snapshot: {},
    }],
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
  })
}

function replaceWithEditorialIntakeLateStart(root) {
  fs.unlinkSync(path.join(root, 'ep52/editorial-intake.preclose.json'))
  fs.unlinkSync(path.join(root, 'ep52/editorial-intake.postclose-delta.json'))
  const sourceRoot = 'ep52/editorial-intake-sources/late-start'
  const sessions = ['2026-08-31', '2026-09-01', '2026-09-02', '2026-09-03']
  const sources = {
    market: sourceReceipt(root, `${sourceRoot}/market-pack.late-start.json`, {
      as_of: '2026-09-03',
      baseline_date: '2026-08-28',
      session_dates: sessions,
      rows: sessions.flatMap((date) => [
        { date, market: 'twse' },
        { date, market: 'tpex' },
      ]),
      validation: { overall: 'PENDING_CHECKER', errors: [] },
      extensions: {
        recording_freshness: {
          price_as_of: '2026-09-03',
          institutional_as_of: '2026-09-03',
          is_fallback: false,
          fallback_reason: null,
        },
      },
    }),
    sector: sourceReceipt(root, `${sourceRoot}/sector-board.late-start.json`, { rows: 1905 }),
    sii: sourceReceipt(root, `${sourceRoot}/mops-conferences-sii-202609.json`, { market: 'sii' }),
    otc: sourceReceipt(root, `${sourceRoot}/mops-conferences-otc-202609.json`, { market: 'otc' }),
    tracking: sourceReceipt(root, `${sourceRoot}/tracking-universe.snapshot.md`, '| 3037 | 欣興 |'),
  }
  writeJson(path.join(root, 'ep52/editorial-intake.late-start.json'), {
    schema_version: 'editorial-intake/late-start-v2',
    episode: 'EP52',
    phase: 'late_start',
    air_date: '2026-09-04(Fri)',
    slot_type: 'fri',
    captured_at: '2026-09-04T15:04:00+08:00',
    preclose_window_missed: true,
    preclose_window_close: '2026-09-04T13:30:00+08:00',
    late_start_opens_at: '2026-09-04T15:01:00+08:00',
    lost_capability: 'preclose_to_postclose_delta',
    gap_labels: [
      { id: 'preclose_window_missed', statement: '錯過 2026-09-04T13:30:00+08:00 前的候選底建立窗。' },
      { id: 'no_preclose_to_postclose_delta', statement: '沒有 preclose 基準，永遠不會有 delta。' },
      { id: 'hindsight_contaminated_selection', statement: '研究在 air date 收盤後開始，不得宣稱收盤前選定。' },
      { id: 'same_day_deck_timing_unknown', statement: '無法分辨當日簡報是收盤前或收盤後公告。' },
      { id: 'air_date_market_session_intentionally_excluded', statement: '錄音優先，明示排除 2026-09-04 session。' },
    ],
    data_cutoff: {
      market_as_of: '2026-09-03(Thu)',
      completed_sessions: [
        '2026-08-31(Mon)', '2026-09-01(Tue)', '2026-09-02(Wed)', '2026-09-03(Thu)',
      ],
      price_as_of: '2026-09-03(Thu)',
      institutional_as_of: '2026-09-03(Thu)',
      unavailable_preclose_fields: ['2026-09-04 pre-close candidate ranking'],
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
  })
}

function makeWedFixture(t, { slotMismatch = false } = {}) {
  const root = makePodcastRoot(t, 'cowork-brief-wed-')
  baseDocs(root)
  writeTrackingSnapshot(root)
  writePostCloseWitness(root, '2026-09-09')
  writeJson(path.join(root, 'episode-registry.json'), {
    schema_version: 1,
    active_episode: 'ep51',
    episodes: {
      ep50: {
        episode: 50,
        air_date: '2026-09-04',
        weekday: 'fri',
        slot_type: 'fri',
        previous_published_episode: 'ep49',
        status: 'published',
        exception: null,
      },
      ep51: {
        episode: 51,
        air_date: '2026-09-09',
        weekday: 'wed',
        slot_type: slotMismatch ? 'fri' : 'wed',
        previous_published_episode: 'ep50',
        status: 'in_production',
        exception: null,
      },
    },
  })
  writeText(path.join(root, 'ep50/EP50.txt'), 'actual published transcript')
  writeEditorialIntakePreclose(root, {
    episodeArg: 'ep51',
    episode: 51,
    airDate: '2026-09-09',
    airDateLabel: '2026-09-09(Wed)',
    slotType: slotMismatch ? 'fri' : 'wed',
    marketAsOf: '2026-09-08(Tue)',
    completedSessions: ['2026-09-07(Mon)', '2026-09-08(Tue)'],
  })
  writeJson(path.join(root, 'ep51/market-pack.json'), { episode: 51, as_of: '2026-09-09' })
  writeJson(path.join(root, 'ep51/sector-board.json'), { episode: 51, as_of: '2026-09-09' })
  writeJson(path.join(root, 'ep51/weekly-scorecard-2026-09-08-data.json'), { episode: 51 })
  writeText(path.join(root, 'ep51/holdings-source.md'), '南電與宏捷科實際持倉')
  writeJson(path.join(root, 'ep51/audience-brief.json'), { episode: 51 })
  writeText(path.join(root, 'ep51/cowork/staged/research-pack.md'), 'staged research')
  writeText(path.join(root, 'data/cowork-daily/2026-09-09.md'), '<!-- as_of: 2026-09-09 -->\n# 台股盤後分析 2026-09-09（三）\n\ndaily close analysis')
  const chainPath = path.join(root, '產業地圖/data/chains/ai-server.json')
  writeJson(chainPath, { id: 'ai-server', title: 'AI 伺服器' })
  writeIndustryCurriculum(root)
  writeJson(path.join(root, 'data/industry-map-series-state.json'), {
    schema_version: 'industry-map-series/v1',
    episodes: [
      {
        episode: 'ep51',
        air_date: '2026-09-09',
        chain_id: 'ai-server',
        purpose: 'first_pass',
        stage: 'prepared',
        chain_ref: {
          role: 'chain',
          path: '產業地圖/data/chains/ai-server.json',
          sha256: sha256File(chainPath),
        },
      },
    ],
  })
  return {
    root,
    episodeArg: 'ep51',
    daily: 'data/cowork-daily/2026-09-09.md',
  }
}

// 25 週課表 + 估值原件：週三 brief 要讓 Cowork 看到「這一週在整季的哪一格」與可讀／停用的估值格。
// W02 故意排成沒有 chain 檔的支線週，用來證明 chain-less 週次也能走完整條供料。
function writeIndustryCurriculum(root, overrides = {}) {
  // 完整檢查會從 overview.json 讀「哪些鏈是 reviewed」，缺檔就整條紅；fixture 要備齊。
  writeJson(path.join(root, '產業地圖/data/overview.json'), { chain_files: ['ai-server.json', 'hbm.json'] })
  writeJson(path.join(root, '產業地圖/data/chains/hbm.json'), { id: 'hbm', title: 'HBM' })
  // 25 週完整課表：消費端跑的是完整檢查（25 週、連續週三、與 roadmap 逐格相符、停用格逐家點名），
  // 沒有「寬鬆測試選項」能把正式 gate 關掉，所以 fixture 也要遵同一份契約。
  // W02 故意排成沒有 chain 檔的支線週，用來證明 chain-less 週次也能走完整條供料。
  writeSeason(root, {
    companies: [
      {
        ticker: '2317',
        name: '鴻海',
        chains: ['ai-server'],
        status: 'ready',
        pending_reason: null,
        metrics: {
          PE: { status: 'ready', current: 16.88 },
          PB: { status: 'ready', current: 1.88 },
          // 真資料裡 2317 的 PS 就是這個狀態：公司層 ready，單一把尺停用。
          PS: { status: 'share-count-disagreement', current: null, pending_reason: '股數口徑待對帳，P/S 暫不畫位置。' },
        },
      },
      {
        ticker: '6669',
        name: '緯穎',
        chains: ['ai-server'],
        status: 'corporate-action-basis-unverified',
        pending_reason: '減資基準待查。',
        metrics: {},
      },
      {
        ticker: '3081',
        name: '聯亞',
        chains: ['optical-interconnect'],
        status: 'ready',
        pending_reason: null,
        metrics: {
          PE: { status: 'ready', current: 42.1 },
          PB: { status: 'ready', current: 5.2 },
          PS: { status: 'ready', current: 6.7 },
        },
      },
    ],
    weeks: seasonWeeks({
      1: {
        chain_id: 'ai-server',
        topic_id: 'ai-server',
        topic_label: 'AI 伺服器（1/1）',
        subtitle: '誰在付錢、交付什麼',
        purpose: 'first_pass',
        valuation_focus: '2317',
        valuation_scope: ['ai-server'],
        valuation_gap: '緯穎 6669 三尺全停。',
        ...overrides,
      },
      2: {
        topic_id: 'optical-interconnect',
        topic_label: '光通訊／矽光子（支線 1/1）',
        subtitle: '沒有教材的支線',
        purpose: 'practicum',
        valuation_focus: '3081',
        valuation_scope: ['optical-interconnect'],
        valuation_gap: '本支線沒有 chain 檔。',
      },
    }),
  })
}

function writeEditorialIntakePostclose(root, episodeArg = 'ep52') {
  const relative = `${episodeArg}/editorial-intake.preclose.json`
  const base = JSON.parse(fs.readFileSync(path.join(root, relative)))
  const airDate = base.air_date.slice(0, 10)
  const preclose = { path: relative, sha256: sha256File(path.join(root, relative)) }
  const sourceRoot = `${episodeArg}/editorial-intake-sources/postclose`
  const rows = ['twse', 'tpex'].map((market) => ({
    date: base.air_date, market, index_close: 100, index_change_pts: 1,
    turnover_ntd: 1000, advancing: 2, declining: 1, institutional_net_ntd: null,
  }))
  const sources = [
    { id: 'current_market_pack', role: 'closing_market_delta', ...sourceReceipt(root, `${sourceRoot}/market-pack.postclose.json`, { as_of: airDate, rows }) },
    { id: 'current_sector_board', role: 'closing_candidate_delta', ...sourceReceipt(root, `${sourceRoot}/sector-board.postclose.json`, { rows: 1900 }) },
    ...['sii', 'otc'].map((market, index) => ({
      id: `mops_conferences_${index + 1}`, role: 'closing_conference_and_deck_delta', market,
      ...sourceReceipt(root, `${sourceRoot}/mops-conferences-${market}-202609.json`, { market }),
    })),
  ]
  writeJson(path.join(root, episodeArg, 'editorial-intake.postclose-delta.json'), {
    schema_version: 'editorial-intake/postclose-delta-v1', episode: base.episode, phase: 'postclose_delta',
    air_date: base.air_date, built_at: `${airDate}T18:47:37+08:00`, preclose,
    current_source_receipts: sources,
    market_delta: { before_as_of: base.data_cutoff.market_as_of, after_as_of: base.air_date, new_sessions: [base.air_date], rows },
    candidate_delta: { top_entered: [], top_exited: [], bottom_entered: [], bottom_exited: [], changed_returns: [] },
    conference_delta: {
      mops_ir_as_of: `${airDate}T18:47:37+08:00`,
      mainline_relevance: { basis: 'preclose_cross_signal_candidates', source: preclose, stock_ids: [] },
      pending_after_snapshot: [], added_events: [], removed_events: [], presentation_added: [],
    },
    required_rechecks: ['MOPS_IR_AFTER_SNAPSHOT_MANUAL_RECHECK：fixture snapshot 之後需重驗'],
  })
  assert.equal(checkEditorialIntake({ podcastDir: root, episodeArg, phase: 'postclose' }).status, 'PASS')
}

// 用同一個已過日期檢查的週三小 fixture，專測 EP53 起的責任切換。
function makeCodeFirstWedFixture(t, episodeNumber = 53) {
  const fixture = makeWedFixture(t)
  const root = fixture.root
  const episodeArg = `ep${episodeNumber}`
  fs.renameSync(path.join(root, 'ep51'), path.join(root, episodeArg))
  const files = [path.join(root, episodeArg)]
  while (files.length) {
    const file = files.pop()
    if (fs.statSync(file).isDirectory()) files.push(...fs.readdirSync(file).map((name) => path.join(file, name)))
    else fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replaceAll('ep51', episodeArg).replaceAll('EP51', episodeArg.toUpperCase()))
  }
  const registry = JSON.parse(fs.readFileSync(path.join(root, 'episode-registry.json')))
  registry.active_episode = episodeArg
  registry.episodes[episodeArg] = { ...registry.episodes.ep51, episode: episodeNumber }
  delete registry.episodes.ep51
  writeJson(path.join(root, 'episode-registry.json'), registry)
  const statePath = path.join(root, 'data/industry-map-series-state.json')
  fs.writeFileSync(statePath, fs.readFileSync(statePath, 'utf8').replaceAll('ep51', episodeArg))
  fs.unlinkSync(path.join(root, episodeArg, 'audience-brief.json'))
  writeEditorialIntakePostclose(root, episodeArg)
  writeNewsFixture(root, episodeArg, '2026-09-09', '2026-09-08')
  writeRelayResearchFixture(root)
  if (episodeNumber >= 55) writeSharedFixture(root, episodeArg, registry.episodes[episodeArg].air_date)
  return { ...fixture, episodeArg }
}

function writeSharedFixture(root, episodeArg, asOf) {
  const core = { as_of: asOf, sources: [], records: [], gaps: ['隔離測試，不是正式研究。'] }
  writeJson(path.join(root, episodeArg, 'cowork/shared-research.json'), {
    schema_version: 'shared-research/v1', ...core,
    source_sha: crypto.createHash('sha256').update(JSON.stringify(core)).digest('hex'),
  })
}

test('共用研究 EP55 wed/fri × research/writing 真建brief綁定，漂移擋下，EP54不追綁', t => {
  const receipts = []
  for (const { slot, fixture } of methodFixtures(t, 55)) {
    for (const phase of ['research', 'writing']) {
      const brief = methodBuild(fixture, slot, phase)
      const bound = brief.required_inputs.find(input => input.role === 'shared_research')
      const file = path.join(fixture.root, 'ep55/cowork/shared-research.json')
      assert.equal(bound.path, 'ep55/cowork/shared-research.json')
      assert.equal(bound.sha256, sha256File(file))
      assert.equal(bound.bytes, fs.statSync(file).size)
      assert.ok(brief.guardrails.source_policy.some(rule => rule.startsWith('shared_research 是')))
      writeCoworkBrief({ podcastDir: fixture.root, brief })
      const check = () => checkCoworkBrief({ podcastDir: fixture.root, episodeArg: 'ep55', phase,
        ...(slot === 'fri' ? { verifySelectionValidation: stubVerifier(['ep55/biaotai-scan.json']) } : {}) })
      assert.equal(check().ok, true, check().errors.join(' | '))
      const before = fs.readFileSync(file)
      fs.appendFileSync(file, '\n')
      assert.equal(check().ok, false)
      fs.writeFileSync(file, before)
      receipts.push({ slot, phase, ...bound, checker_ok: true, drift_blocked: true })
      console.log(`SHARED_BINDING_PASS ${JSON.stringify(receipts.at(-1))}`)
    }
  }
  for (const { slot, fixture } of methodFixtures(t, 54)) {
    for (const phase of ['research', 'writing']) {
      assert.equal(methodBuild(fixture, slot, phase).required_inputs.some(input => input.role === 'shared_research'), false)
    }
  }
  if (process.env.SHARED_BINDING_RECEIPT_OUT) {
    writeJson(process.env.SHARED_BINDING_RECEIPT_OUT, { status: 'PASS', fixture_only: true, receipts })
  }
})

const RELAY_RESEARCH_PATH = '產業地圖/research/sector-relay-top3'
const RELAY_RESEARCH_FILES = ['README.md', 'results/six-chain-report.md', 'results/fundamental-context.md', 'data-quality-findings.md']

function writeRelayResearchFixture(root) {
  fs.appendFileSync(path.join(root, 'editorial-method.md'), '\n### 週三產業接棒研究：當季機會決定選題\n\nFixture 當季機會優先，研究與持倉、評分窗分開。\n')
  const artifacts = {}
  for (const relative of RELAY_RESEARCH_FILES) {
    const file = path.join(root, RELAY_RESEARCH_PATH, relative)
    writeText(file, `fixture ${relative}: exploratory; NOT_VALIDATED; no current market claim`)
    artifacts[relative] = { sha256: sha256File(file), bytes: fs.statSync(file).size }
  }
  writeJson(path.join(root, RELAY_RESEARCH_PATH, 'results/verification-receipt.json'), {
    status: 'PASS', valid: true, checked_on: '2026-09-09(Wed)',
    primary_horizon_sessions: 60, diagnostic_horizon_sessions: 20,
    six_chain_full_market_validated: false, semantic_gain_validated: false, artifacts,
  })
}

test('EP53 研究與寫稿均綁已驗研究原件並交代接棒邊界', (t) => {
  const fixture = makeCodeFirstWedFixture(t)
  for (const phase of ['research', 'writing']) {
    const brief = buildCoworkBrief({ podcastDir: fixture.root, episodeArg: 'ep53', phase })
    const relay = brief.required_inputs.filter((input) => input.role.startsWith('industry_relay_'))
    assert.equal(relay.length, 5)
    for (const input of relay) {
      assert.equal(input.sha256, sha256File(path.join(fixture.root, input.path)))
      assert.equal(input.producer_lane, 'none')
    }
    const policy = brief.guardrails.source_policy.find((text) => text.startsWith('產業接棒研究採用：'))
    assert.match(policy, /60交易日.*20日.*週五/u)
    assert.match(policy, /未持有者不得稱續抱/u)
    assert.match(policy, /歷史研究截點與本週市場截點分開/u)
    if (phase === 'research') assert.ok(brief.output_contract.required_sections.includes('產業接棒研究採用與本週觀點修正'))
    else assert.equal(brief.output_contract.required_sections.length, 3)
  }
})

test('EP53 實際研究報告可被兩階段 consumer 讀取且不冒稱策略通過', (t) => {
  const fixture = makeCodeFirstWedFixture(t)
  for (const relative of [...RELAY_RESEARCH_FILES, 'results/verification-receipt.json']) {
    fs.copyFileSync(
      path.join(import.meta.dirname, '..', RELAY_RESEARCH_PATH, relative),
      path.join(fixture.root, RELAY_RESEARCH_PATH, relative),
    )
  }
  for (const phase of ['research', 'writing']) {
    const brief = buildCoworkBrief({ podcastDir: fixture.root, episodeArg: 'ep53', phase })
    const input = brief.required_inputs.find((item) => item.role === 'industry_relay_verification')
    const receipt = JSON.parse(fs.readFileSync(path.join(fixture.root, input.path), 'utf8'))
    assert.equal(receipt.status, 'PASS')
    assert.equal(receipt.six_chain_full_market_validated, false)
    assert.equal(receipt.semantic_gain_validated, false)
  }
})

test('接棒原件缺失或漂移、待驗／失敗收據、錯誤窗口／未來驗收均拒絕供稿', (t) => {
  const mutations = [
    (root) => fs.unlinkSync(path.join(root, RELAY_RESEARCH_PATH, 'README.md')),
    (root) => fs.unlinkSync(path.join(root, RELAY_RESEARCH_PATH, 'results/verification-receipt.json')),
    (root) => writeText(path.join(root, 'editorial-method.md'), 'removed section'),
    (root) => writeText(path.join(root, 'editorial-method.md'), '### 週三產業接棒研究：當季機會決定選題\n\n### Next\nother section'),
    (root) => fs.appendFileSync(path.join(root, 'editorial-method.md'), '\n### 週三產業接棒研究：當季機會決定選題\n\nextra\n'),
    (root) => fs.appendFileSync(path.join(root, RELAY_RESEARCH_PATH, 'results/six-chain-report.md'), 'guaranteed top three'),
    ...[
      { status: 'RUNNING' }, { status: 'FAILED' }, { valid: false },
      { primary_horizon_sessions: 20 }, { diagnostic_horizon_sessions: 60 },
      { checked_on: '2026-09-10(Thu)' }, { checked_on: '2026-09-09(Fri)' },
      { checked_on: '2026-02-30' }, { checked_on: '2026-02-30(Mon)' },
      { artifacts: null },
    ].map((change) => (root) => {
      const file = path.join(root, RELAY_RESEARCH_PATH, 'results/verification-receipt.json')
      writeJson(file, { ...JSON.parse(fs.readFileSync(file, 'utf8')), ...change })
    }),
    (root) => {
      const file = path.join(root, RELAY_RESEARCH_PATH, 'results/verification-receipt.json')
      const receipt = JSON.parse(fs.readFileSync(file, 'utf8'))
      delete receipt.artifacts['README.md'].bytes
      writeJson(file, receipt)
    },
  ]
  for (const mutate of mutations) {
    const fixture = makeCodeFirstWedFixture(t)
    mutate(fixture.root)
    for (const phase of ['research', 'writing']) {
      assert.throws(() => buildCoworkBrief({ podcastDir: fixture.root, episodeArg: 'ep53', phase }), /industry|README|regular|缺檔/u)
    }
  }
})

test('isolated EP53 Wednesday replay excludes later relay reports in both phases', (t) => {
  const original = makeCodeFirstWedFixture(t)
  // EP53 的隔日重播：只固定此測試的時鐘，不改正式日期或隔離驗證。
  t.mock.method(Date, 'now', () => Date.parse('2026-09-11T02:00:00Z'))
  const sourceRoot = fs.realpathSync(original.root)
  const entries = fs.readdirSync(sourceRoot).filter((name) => name !== '.tmp')
  const root = path.join(sourceRoot, '.tmp/friday-replay-wednesday-regression/docs/self-media/podcast')
  fs.mkdirSync(root, { recursive: true })
  for (const name of entries) fs.cpSync(path.join(sourceRoot, name), path.join(root, name), { recursive: true })
  writeTrackingSnapshot(root)
  const registry = JSON.parse(fs.readFileSync(path.join(root, 'episode-registry.json')))
  registry.active_episode = 'ep54'
  registry.episodes.ep53.status = 'published'
  registry.episodes.ep54 = { ...registry.episodes.ep53, episode: 54, air_date: '2026-09-11', weekday: 'fri', slot_type: 'fri', status: 'in_production', previous_published_episode: 'ep53' }
  writeJson(path.join(root, 'episode-registry.json'), registry)
  const deltaPath = path.join(root, 'ep53/editorial-intake.postclose-delta.json')
  const delta = JSON.parse(fs.readFileSync(deltaPath))
  delta.built_at = '2026-09-10T09:00:00+08:00'
  delta.conference_delta.mops_ir_as_of = delta.built_at
  writeJson(deltaPath, delta)
  const ref = (relative) => ({ path: relative, sha256: sha256File(path.join(root, relative)), bytes: fs.statSync(path.join(root, relative)).size })
  writeJson(path.join(root, 'replay-receipt.json'), {
    schema_version: 'isolated-replay-receipt/1', mode: 'isolated-replay', source_episode: 'ep53',
    air_date: '2026-09-09', historical_as_of: '2026-09-09', replay_built_at: '2026-09-10T02:00:00Z',
    operator: 'test', reason: 'isolated Wednesday fixture, not a production replay witness',
    source_preclose: ref('ep53/editorial-intake.preclose.json'),
    refetched_postclose: ref('ep53/editorial-intake.postclose-delta.json'),
  })
  const opts = { podcastDir: root, episodeArg: 'ep53' }
  assert.throws(() => buildCoworkBrief({ ...opts, phase: 'research' }), /REPLAY_FLAG_REQUIRED/)
  for (const phase of ['research', 'writing']) {
    const brief = buildCoworkBrief({ ...opts, phase, replay: true })
    assert.equal(brief.required_inputs.filter((input) => input.role.startsWith('industry_relay_')).length, 0)
    assert.equal(brief.output_contract.required_sections.includes('產業接棒研究採用與本週觀點修正'), false)
    assert.equal(brief.guardrails.source_policy.some((text) => text.startsWith('產業接棒研究採用：')), false)
  }
})

test('已交 brief 刪掉研究來源／採用責任、或驗收後改研究，實際 checker 轉紅', (t) => {
  for (const change of ['role', 'section', 'policy', 'source']) {
    const fixture = makeCodeFirstWedFixture(t)
    const options = { podcastDir: fixture.root, episodeArg: 'ep53', phase: 'research' }
    const brief = buildCoworkBrief(options)
    writeCoworkBrief({ podcastDir: fixture.root, brief })
    assert.equal(checkCoworkBrief(options).ok, true)
    if (change === 'role') brief.required_inputs = brief.required_inputs.filter((input) => input.role !== 'industry_relay_report')
    if (change === 'section') brief.task.required_sections = brief.task.required_sections.filter((text) => text !== '產業接棒研究採用與本週觀點修正')
    if (change === 'policy') brief.guardrails.source_policy = brief.guardrails.source_policy.filter((text) => !text.startsWith('產業接棒研究採用：'))
    if (change === 'source') fs.appendFileSync(path.join(fixture.root, RELAY_RESEARCH_PATH, 'data-quality-findings.md'), 'drift')
    else writeJson(path.join(fixture.root, 'ep53/cowork/brief.research.json'), brief)
    assert.equal(checkCoworkBrief(options).ok, false)
  }
})

// retrieved_at 與 as_of_date 是兩件事：T−1 收的新聞，as_of 仍是錄音日。
// brief 會擋「retrieved_at 在未來」，所以 fixture 不能拿錄音日當取得時刻。
function writeNewsFixture(root, episodeArg, asOfDate, retrievedAtDate = asOfDate) {
  const bytes = Buffer.from('<rss><channel></channel></rss>\n')
  const sha256 = crypto.createHash('sha256').update(bytes).digest('hex')
  const relative = `data/raw/${sha256}.txt`
  writeText(path.join(root, relative), bytes.toString().trim())
  const value = {
    version: 'research-news/v1', episode: episodeArg, as_of_date: asOfDate,
    retrieved_at: `${retrievedAtDate}T07:10:00Z`, retro_collected: false,
    coverage: [{ status: 'no-results', kept_count: 0 }], articles: [], quarantine: [], gaps: [], complete: true,
    source_receipts: [{ path: relative, sha256, bytes: bytes.length, source_url: 'https://feeds.feedburner.com/rsscna/finance', fetched_at: `${retrievedAtDate}T07:10:00Z` }],
  }
  writeJson(path.join(root, episodeArg, 'editorial-intake-sources/research/research-news.json'), value)
  return value
}

test('EP53 新聞必須綁 raw：缺件、SHA漂移、無 gap 空交付及越權 context 都擋', (t) => {
  const fixture = makeCodeFirstWedFixture(t)
  const options = { podcastDir: fixture.root, episodeArg: fixture.episodeArg, phase: 'research' }
  const file = path.join(fixture.root, 'ep53/editorial-intake-sources/research/research-news.json')
  const manifest = JSON.parse(fs.readFileSync(file))
  const brief = buildCoworkBrief(options)
  assert(brief.required_inputs.some((ref) => ref.role === 'research_news'))
  assert(brief.required_inputs.some((ref) => ref.path === manifest.source_receipts[0].path))
  fs.unlinkSync(file)
  assert.throws(() => buildCoworkBrief(options), /research-news/u)
  writeJson(file, { ...manifest, source_receipts: [] })
  assert.throws(() => buildCoworkBrief(options), /抓取失敗/u)
  writeJson(file, { ...manifest, selection_context: { source_refs: [{ path: 'ep53/draft.md' }] } })
  assert.throws(() => buildCoworkBrief(options), /越出/u)
  writeJson(file, { ...manifest, source_receipts: manifest.source_receipts.map((ref) => ({ ...ref, fetched_at: '2027-09-02T07:10:00Z' })) })
  assert.throws(() => buildCoworkBrief(options), /取得時刻/u)
  writeJson(file, { ...manifest, articles: [{
    title: 'NOT_IN_RAW', link: 'https://news.cnyes.com/news/id/fake', description: null,
    source: '鉅亨網', publication_date_raw: '2026-09-02T07:00:00Z', publication_date_iso: '2026-09-02T07:00:00Z',
    full_text_available: false, use_policy: 'whitelisted_source_media_claim_unverified', raw_ref: manifest.source_receipts[0],
  }] })
  assert.throws(() => buildCoworkBrief(options), /RSS 原件不一致/u)
  writeJson(file, manifest)
  writeText(path.join(fixture.root, manifest.source_receipts[0].path), 'corrupted')
  assert.throws(() => buildCoworkBrief(options), /SHA／bytes/u)
})

test('EP53 research 先綁人設及歷史教訓；writing 無人工 audience 前置並宣告標題敘述', (t) => {
  const fixture = makeCodeFirstWedFixture(t)
  const options = { podcastDir: fixture.root, episodeArg: fixture.episodeArg }
  const research = buildCoworkBrief({ ...options, phase: 'research' })
  for (const role of ['voice_profile', 'audience_and_tone', 'error_ledger']) {
    assert.equal(research.required_inputs.filter((r) => r.role === role).length, 1)
  }
  assert(research.output_contract.required_sections.includes('上次教訓、本次採用與下次驗證'))
  assert.equal(research.required_inputs.filter((ref) => ref.role === 'editorial_intake_postclose' || ref.role.startsWith('postclose_')).length, 5)
  writeCoworkBrief({ podcastDir: fixture.root, brief: research })
  assert.equal(checkCoworkBrief({ ...options, phase: 'research' }).ok, true)
  const writing = buildCoworkBrief({ ...options, phase: 'writing' })
  assert.equal(writing.required_inputs.some((r) => r.role === 'audience_brief'), false)
  assert.equal(writing.required_inputs.filter((r) => r.role === 'voice_profile').length, 1)
  assert.equal(writing.output_contract.title_and_description_path, 'ep53/cowork/staged/title-and-description.md')
  assert(writing.required_inputs.some((r) => r.role === 'editorial_intake'))
  assert(writing.required_inputs.some((r) => r.role === 'editorial_intake_postclose'))
  writeCoworkBrief({ podcastDir: fixture.root, brief: writing })
  assert.equal(checkCoworkBrief({ ...options, phase: 'writing' }).ok, true)
  writeText(path.join(fixture.root, 'voice-profile-奎叔.md'), 'changed voice')
  assert.match(checkCoworkBrief({ ...options, phase: 'writing' }).errors.join('\n'), /SHA 漂移 role=voice_profile/u)
})

for (const mutation of ['missing', 'malformed', 'missing-tpex', 'raw-drift', 'valid-change']) {
  test(`EP53 Wednesday delta ${mutation} 不可悄悄改掉已交付版本`, (t) => {
    const fixture = makeCodeFirstWedFixture(t)
    const options = { podcastDir: fixture.root, episodeArg: 'ep53', phase: 'research' }
    writeCoworkBrief({ podcastDir: fixture.root, brief: buildCoworkBrief(options) })
    const file = path.join(fixture.root, 'ep53/editorial-intake.postclose-delta.json')
    const delta = JSON.parse(fs.readFileSync(file))
    if (mutation === 'missing') fs.unlinkSync(file)
    if (mutation === 'malformed') writeText(file, '{}')
    if (mutation === 'missing-tpex') { delta.market_delta.rows = delta.market_delta.rows.filter((r) => r.market !== 'tpex'); writeJson(file, delta) }
    if (mutation === 'raw-drift') writeText(path.join(fixture.root, delta.current_source_receipts[0].path), 'corrupt')
    if (mutation === 'valid-change') { delta.required_rechecks.push('新增人工原文核對點'); writeJson(file, delta) }
    assert.equal(checkCoworkBrief(options).ok, false)
    if (mutation === 'valid-change') assert.doesNotThrow(() => buildCoworkBrief(options))
    else assert.throws(() => buildCoworkBrief(options))
  })
}

test('EP53 writing 主稿與標題敘述都完整才過；缺檔、空段、錯集、symlink、canonical覆寫均紅', (t) => {
  const fixture = makeCodeFirstWedFixture(t)
  const options = { podcastDir: fixture.root, episodeArg: fixture.episodeArg, phase: 'writing' }
  const brief = buildCoworkBrief(options)
  writeCoworkBrief({ podcastDir: fixture.root, brief })
  writeText(path.join(fixture.root, brief.output_contract.staged_path),
    '## 第一段 大盤週報\n市場。\n## 第二段 追蹤清單與每週對帳單\n研究。\n## 第三段 持倉動作\n動作。')
  const title = path.join(fixture.root, brief.output_contract.title_and_description_path)
  assert.equal(checkCoworkStaged(options).ok, false)
  for (const text of ['', '## 推薦標題\n## 節目描述', '## 推薦標題\nEP.52｜錯集\n## 節目描述\n說明']) {
    writeText(title, text)
    assert.equal(checkCoworkStaged(options).ok, false)
  }
  const valid = '## 推薦標題\nEP.53｜封裝的下一關\n## 節目描述\n營收跟得上期待嗎？'
  writeText(title, valid)
  assert.deepEqual(checkCoworkStaged(options).errors, [])
  fs.unlinkSync(title)
  fs.symlinkSync(path.join(fixture.root, 'voice-profile-奎叔.md'), title)
  assert.equal(checkCoworkStaged(options).ok, false)
  fs.unlinkSync(title)
  writeText(title, valid)
  writeText(path.join(fixture.root, 'ep53/title-and-description.md'), 'forbidden')
  assert.equal(checkCoworkStaged(options).ok, false)
})

function makeFriFixture(t) {
  const root = makePodcastRoot(t, 'cowork-brief-fri-')
  baseDocs(root)
  writePostCloseWitness(root, '2026-09-04')
  writeJson(path.join(root, 'episode-registry.json'), {
    schema_version: 1,
    active_episode: 'ep52',
    episodes: {
      ep51: {
        episode: 51,
        air_date: '2026-09-02',
        weekday: 'wed',
        slot_type: 'wed',
        previous_published_episode: 'ep50',
        status: 'published',
        exception: null,
      },
      ep52: {
        episode: 52,
        air_date: '2026-09-04',
        weekday: 'fri',
        slot_type: 'fri',
        previous_published_episode: 'ep51',
        status: 'in_production',
        exception: null,
      },
    },
  })
  writeText(path.join(root, 'ep51/EP51.txt'), 'actual Wednesday transcript')
  writeEditorialIntakePreclose(root, {
    episodeArg: 'ep52',
    episode: 52,
    airDate: '2026-09-04',
    airDateLabel: '2026-09-04(Fri)',
    slotType: 'fri',
    marketAsOf: '2026-09-03(Thu)',
    completedSessions: [
      '2026-08-31(Mon)', '2026-09-01(Tue)', '2026-09-02(Wed)', '2026-09-03(Thu)',
    ],
  })
  writeEditorialIntakePostclose(root)
  writeJson(path.join(root, 'ep52/market-pack.json'), { episode: 52, as_of: '2026-09-04' })
  writeJson(path.join(root, 'ep52/biaotai-scan.json'), { episode: 'EP52', evidence: [] })
  writeJson(path.join(root, 'ep52/reveal-scan-contract.json'), { episode: 'ep52' })
  writeJson(path.join(root, 'ep52/reveal-daily.json'), { episode: 'ep52' })
  writeJson(path.join(root, 'ep52/verdicts.computed.json'), {
    episode: 'ep52',
    parent_population: 'ep50/published-calls.json',
    source_contracts: 'ep50/forecast-contracts.json',
    results: [{ call_id: 'EP50-3374', issuance_profile: 'q2', profile: 'q2' }],
  })
  writeJson(path.join(root, 'ep50/frozen-calls.json'), {
    episode: 'ep50', calls: [{ call_id: 'EP50-3374', contract_profile: 'q2' }],
  })
  writeJson(path.join(root, 'ep50/published-calls.json'), {
    episode: 'ep50', calls: [{ call_id: 'EP50-3374', code: '3374', scored: true }],
  })
  writeJson(path.join(root, 'ep50/forecast-contracts.json'), {
    episode: 'EP50', parent_population: 'published-calls.json',
    contracts: [{ call_id: 'EP50-3374', contract_profile: 'q2' }],
    profile_snapshots: { q2: { direction: 'two_stage_no_chase' } },
  })
  writeJson(path.join(root, 'ep52/event-review-verdicts.json'), { episode: 'ep52' })
  writeJson(path.join(root, 'ep52/event-forward-register.json'), { episode: 'ep52' })
  writeText(path.join(root, 'ep52/holdings-source.md'), 'Friday holdings')
  writeText(path.join(root, 'data/cowork-daily/2026-09-04.md'), '<!-- as_of: 2026-09-04 -->\n# 台股盤後分析 2026-09-04（五）\n\nFriday daily close analysis')
  return {
    root,
    episodeArg: 'ep52',
    daily: 'data/cowork-daily/2026-09-04.md',
  }
}

test('isolated historical EP52 uses raw-first research/writing gates and keeps production authority closed', t => {
  const original = makeFriFixture(t)
  const sourceRoot = fs.realpathSync(original.root)
  const entries = fs.readdirSync(sourceRoot).filter(name => name !== '.tmp')
  const root = path.join(sourceRoot, '.tmp/friday-replay-regression/docs/self-media/podcast')
  fs.mkdirSync(root, { recursive: true })
  for (const name of entries) fs.cpSync(path.join(sourceRoot, name), path.join(root, name), { recursive: true })
  const registry = JSON.parse(fs.readFileSync(path.join(root, 'episode-registry.json')))
  registry.active_episode = 'ep53'; registry.episodes.ep52.status = 'published'
  registry.episodes.ep53 = { ...registry.episodes.ep52, episode: 53, air_date: '2026-09-09', weekday: 'wed', slot_type: 'wed', status: 'in_production', previous_published_episode: 'ep52' }
  writeJson(path.join(root, 'episode-registry.json'), registry)
  const deltaPath = path.join(root, 'ep52/editorial-intake.postclose-delta.json')
  const delta = JSON.parse(fs.readFileSync(deltaPath))
  delta.built_at = '2026-09-07T09:00:00+08:00'
  delta.conference_delta.mops_ir_as_of = delta.built_at
  writeJson(deltaPath, delta)
  const ref = relative => ({ path: relative, sha256: sha256File(path.join(root, relative)), bytes: fs.statSync(path.join(root, relative)).size })
  writeJson(path.join(root, 'replay-receipt.json'), {
    schema_version: 'isolated-replay-receipt/1', mode: 'isolated-replay', source_episode: 'ep52',
    air_date: '2026-09-04', historical_as_of: '2026-09-04', replay_built_at: '2026-09-07T02:00:00Z',
    operator: 'test', reason: 'fixture, never a historical operational witness',
    source_preclose: ref('ep52/editorial-intake.preclose.json'),
    refetched_postclose: ref('ep52/editorial-intake.postclose-delta.json'),
  })
  writeNewsFixture(root, 'ep52', '2026-09-04')
  const opts = { podcastDir: root, episodeArg: 'ep52' }
  assert.throws(() => buildCoworkBrief({ ...opts, phase: 'research' }), /REPLAY_FLAG_REQUIRED/)
  const research = buildCoworkBrief({ ...opts, phase: 'research', replay: true })
  writeCoworkBrief({ podcastDir: root, brief: research })
  assert.equal(research.post_close_witness, null)
  assert(research.required_inputs.some(r => r.role === 'voice_profile'))
  const checked = checkCoworkBrief({ ...opts, phase: 'research' })
  assert.equal(checked.ok, true, checked.errors.join('\n'))
  writeResearchStaged({ root, episodeArg: 'ep52' }, research)
  assert.equal(checkCoworkStaged({ ...opts, phase: 'research' }).ok, true)
  const writing = buildCoworkBrief({ ...opts, phase: 'writing', replay: true })
  assert.equal(writing.required_inputs.some(r => r.role === 'audience_brief'), false)
  assert.equal(writing.output_contract.title_and_description_path, 'ep52/cowork/staged/title-and-description.md')
  writeCoworkBrief({ podcastDir: root, brief: writing })
  const writtenCheck = checkCoworkBrief({ ...opts, phase: 'writing' })
  assert.equal(writtenCheck.ok, true, writtenCheck.errors.join('\n'))
  assert.equal(checkCoworkStaged({ ...opts, phase: 'writing' }).ok, false, 'missing draft/title never PASS')
  delete writing.replay; writing.post_close_witness = { status: 'READY', recording_lane_exit_code: 0, release_lane_exit_code: 0 }
  writeCoworkBrief({ podcastDir: root, brief: writing })
  assert.equal(checkCoworkBrief({ ...opts, phase: 'writing' }).ok, false, 'brief cannot opt itself back into production')
  assert.throws(() => buildCoworkBrief({ podcastDir: sourceRoot, episodeArg: 'ep52', phase: 'research', replay: true }), /DEDICATED_LAYOUT/)
})

function run(fixture, phase = 'research', extraArgs = []) {
  return spawnSync(process.execPath, [
    TOOL,
    '--episode', fixture.episodeArg,
    '--phase', phase,
    '--daily-analysis', fixture.daily,
    '--write',
    '--podcast-dir', fixture.root,
    ...extraArgs,
  ], { encoding: 'utf8' })
}

function runWithoutDailyArg(fixture, phase = 'research') {
  return spawnSync(process.execPath, [
    TOOL,
    '--episode', fixture.episodeArg,
    '--phase', phase,
    '--write',
    '--podcast-dir', fixture.root,
  ], { encoding: 'utf8' })
}

function runCheckThroughBuilder(fixture, phase = 'research') {
  return spawnSync(process.execPath, [
    TOOL,
    '--episode', fixture.episodeArg,
    '--phase', phase,
    '--daily-analysis', fixture.daily,
    '--check',
    '--podcast-dir', fixture.root,
  ], { encoding: 'utf8' })
}

function readBrief(fixture, phase) {
  return JSON.parse(fs.readFileSync(
    path.join(fixture.root, fixture.episodeArg, 'cowork', `brief.${phase}.json`),
    'utf8',
  ))
}

function runStagedCheck(fixture, phase = 'research') {
  return spawnSync(process.execPath, [
    STAGED_CHECKER,
    '--episode', fixture.episodeArg,
    '--phase', phase,
    '--check',
    '--podcast-dir', fixture.root,
  ], { encoding: 'utf8' })
}

function writeResearchStaged(fixture, brief) {
  writeText(
    path.join(fixture.root, fixture.episodeArg, 'cowork/staged/research-pack.md'),
    brief.output_contract.required_sections.map((section) => `## ${section}\n\nfixture`).join('\n\n'),
  )
}

test('兩階段交接沿用已確認口吻、第一段不限時，只有週三要求兩維度定調', (t) => {
  for (const makeFixture of [makeWedFixture, makeFriFixture]) {
    const fixture = makeFixture(t)
    if (fixture.episodeArg === 'ep52') writeJson(path.join(fixture.root, 'ep52/audience-brief.json'), { episode: 52 })
    for (const phase of ['research', 'writing']) {
      const child = run(fixture, phase)
      assert.equal(child.status, 0, `${child.stdout}${child.stderr}`)
      const brief = readBrief(fixture, phase)
      if (phase === 'research') writeResearchStaged(fixture, brief)
      const policies = brief.guardrails.source_policy.join('\n')
      assert.match(policies, /沒有三分鐘或900字硬上限/u)
      assert.match(policies, /無標籤不能作為退稿理由/u)
      assert.match(policies, /不再重寫舊集測口吻/u)
      if (brief.slot_type === 'wed') {
        assert.match(policies, /兩個不同維度/u)
        assert.match(policies, /這週沒有主軸/u)
        assert.match(policies, /同一股漲幅重述不算兩維/u)
      } else {
        assert.doesNotMatch(policies, /週三固定族群定調/u)
        assert.doesNotMatch(brief.output_contract.required_sections.join('\n'), /兩個不同維度/u)
      }
    }
  }
})

test('EP51 Wednesday research brief 只從 registry 取 slot/air_date，並綁 current tracking snapshot', (t) => {
  const fixture = makeWedFixture(t)
  const child = run(fixture)
  assert.equal(child.status, 0, `${child.stdout}${child.stderr}`)
  assert.match(child.stdout, /COWORK_BRIEF_WRITTEN ep51 phase=research inputs=22/u)
  const brief = readBrief(fixture, 'research')
  assert.equal(brief.slot_type, 'wed')
  assert.equal(brief.air_date, '2026-09-09')
  assert.equal(brief.canonical_contract.segment_count, 3)
  assert.equal(brief.required_inputs.length, 22)
  const roles = brief.required_inputs.map((receipt) => receipt.role)
  for (const role of [
    'market_pack', 'sector_board', 'weekly_scorecard', 'industry_series_state',
    'industry_chain', 'holdings_source', 'prior_actual_transcript', 'editorial_intake',
    'tracking_universe_snapshot', 'post_close_witness',
    'industry_map_curriculum', 'industry_map_roadmap', 'industry_valuation',
  ]) assert.ok(roles.includes(role), `missing ${role}`)
  assert.equal(roles.includes('daily_analysis'), false)
  assert.equal(brief.input_dispositions.daily_analysis.state, 'present')
  assert.equal(roles.some((role) => /audience|voice/.test(role)), false)
  for (const receipt of brief.required_inputs) {
    assert.match(receipt.sha256, /^[a-f0-9]{64}$/)
    assert.ok(receipt.bytes > 0)
  }
  assert.equal(brief.output_contract.staged_path, 'ep51/cowork/staged/research-pack.md')
  assert.match(brief.guardrails.obsolete_template_policy, /禁止套用過時.*四段模板/u)

  const checked = runCheckThroughBuilder(fixture)
  assert.equal(checked.status, 0, `${checked.stdout}${checked.stderr}`)
  assert.match(checked.stdout, /COWORK_BRIEF_PASS ep51 phase=research inputs=22/u)
  assert.doesNotMatch(`${checked.stdout}${checked.stderr}`, /unsettled top-level await/u)
})

test('writing phase 才加入 staged research、audience 與 voice 三類輸入', (t) => {
  const fixture = makeWedFixture(t)
  const child = run(fixture, 'writing')
  assert.equal(child.status, 0, `${child.stdout}${child.stderr}`)
  const brief = readBrief(fixture, 'writing')
  const roles = brief.required_inputs.map((receipt) => receipt.role)
  for (const role of ['staged_research_pack', 'audience_and_tone', 'voice_profile', 'audience_brief']) {
    assert.ok(roles.includes(role), `missing ${role}`)
  }
  for (const role of ['industry_map_curriculum', 'industry_map_roadmap', 'industry_valuation']) {
    assert.ok(roles.includes(role), `missing ${role}`)
  }
  assert.equal(brief.required_inputs.length, 20)
  assert.equal(roles.includes('editorial_intake'), false)
  assert.equal(brief.output_contract.staged_path, 'ep51/cowork/staged/broadcast-script.md')
})

test('Friday research brief 綁 reveal/calls，並把 release-only inputs 留在 non-consumable disposition', (t) => {
  const fixture = makeFriFixture(t)
  const child = run(fixture)
  assert.equal(child.status, 0, `${child.stdout}${child.stderr}`)
  const brief = readBrief(fixture, 'research')
  assert.equal(brief.slot_type, 'fri')
  const roles = brief.required_inputs.map((receipt) => receipt.role)
  for (const role of [
    'editorial_intake',
    'reveal_scan', 'reveal_daily', 'verdicts',
    'source_frozen_calls', 'parent_published_calls',
    'error_ledger',
  ]) assert.ok(roles.includes(role), `missing ${role}`)
  assert.equal(roles.includes('event_review_verdicts'), false)
  assert.equal(roles.includes('event_forward_register'), false)
  assert.equal(roles.includes('market_pack'), false)
  assert.equal(roles.includes('biaotai_scan'), false)
  assert.equal(brief.input_dispositions.market_pack.consumable, false)
  assert.equal(brief.input_dispositions.biaotai_scan.consumable, false)
  const intake = brief.required_inputs.find((receipt) => receipt.role === 'editorial_intake')
  assert.equal(intake.path, 'ep52/editorial-intake.preclose.json')
  assert.equal(intake.sha256, sha256File(path.join(fixture.root, intake.path)))
  assert.equal(intake.producer_lane, 'none')
  assert.equal(
    brief.required_inputs.find((receipt) => receipt.role === 'parent_published_calls').path,
    'ep50/published-calls.json',
  )
})

test('Friday research不以本集事件裁決為前置；writing仍要求兩件且checker拒絕research偷綁', (t) => {
  const fixture = makeFriFixture(t)
  const eventNames=['event-review-verdicts.json','event-forward-register.json']
  const saved=eventNames.map((name)=>fs.readFileSync(path.join(fixture.root,'ep52',name)))
  for(const name of eventNames) fs.unlinkSync(path.join(fixture.root,'ep52',name))
  const research=run(fixture)
  assert.equal(research.status,0,`${research.stdout}${research.stderr}`)
  const checked=runCheckThroughBuilder(fixture)
  assert.equal(checked.status,0,`${checked.stdout}${checked.stderr}`)
  const writing=run(fixture,'writing')
  assert.notEqual(writing.status,0)
  assert.match(`${writing.stdout}${writing.stderr}`,/event-review-verdicts/)
  for(let i=0;i<eventNames.length;i++) fs.writeFileSync(path.join(fixture.root,'ep52',eventNames[i]),saved[i])
  writeResearchStaged(fixture, readBrief(fixture, 'research'))
  writeJson(path.join(fixture.root,'ep52/audience-brief.json'), { fixture: 'writing phase input' })
  const writingReady=run(fixture,'writing')
  assert.equal(writingReady.status,0,`${writingReady.stdout}${writingReady.stderr}`)
  const brief=readBrief(fixture,'research')
  const eventPath='ep52/event-review-verdicts.json'
  brief.required_inputs.push({ ...brief.required_inputs[0], role:'event_review_verdicts', path:eventPath, sha256:sha256File(path.join(fixture.root,eventPath)), bytes:fs.statSync(path.join(fixture.root,eventPath)).size })
  writeJson(path.join(fixture.root,'ep52/cowork/brief.research.json'),brief)
  const leaked=checkCoworkBrief({podcastDir:fixture.root,episodeArg:'ep52',phase:'research'})
  assert.equal(leaked.ok,false)
  assert.match(leaked.errors.join('\n'),/事件裁決|unexpected|required_inputs/)
})

test('W1 negative：只允許 active episode 且 status 必須 planned/in_production', (t) => {
  const fixture = makeWedFixture(t)
  const registryPath = path.join(fixture.root, 'episode-registry.json')
  const registry = JSON.parse(fs.readFileSync(registryPath, 'utf8'))
  registry.active_episode = 'ep50'
  writeJson(registryPath, registry)
  let child = run(fixture)
  assert.equal(child.status, 1)
  assert.match(child.stderr, /只允許 active_episode：requested=ep51 active=ep50/u)

  registry.active_episode = 'ep51'
  registry.episodes.ep51.status = 'published'
  writeJson(registryPath, registry)
  child = run(fixture)
  assert.equal(child.status, 1)
  assert.match(child.stderr, /active episode status 必須是 planned 或 in_production.*status=published/u)
})

test('W2 negative：daily as_of 必須等於 air_date，首行不得 agent 操作自述', (t) => {
  const fixture = makeWedFixture(t)
  const daily = path.join(fixture.root, fixture.daily)
  writeText(daily, '<!-- as_of: 2026-08-14 -->\n# stale daily')
  let child = run(fixture)
  assert.equal(child.status, 1)
  assert.match(child.stderr, /daily_analysis as_of 漂移：registry=2026-09-09 metadata=2026-08-14/u)

  writeText(daily, "I'll start by confirming the date and reading the required project docs.\n# narration")
  child = run(fixture)
  assert.equal(child.status, 1)
  assert.match(child.stderr, /daily_analysis 首行不得是 agent 操作自述/u)
})

test('daily_analysis 由 air_date 自動定位；缺檔是 explicit optional absent，不阻擋 research', (t) => {
  const fixture = makeFriFixture(t)
  fs.unlinkSync(path.join(fixture.root, fixture.daily))

  const child = runWithoutDailyArg(fixture)
  assert.equal(child.status, 0, `${child.stdout}${child.stderr}`)
  const brief = readBrief(fixture, 'research')
  assert.equal(
    brief.required_inputs.some((receipt) => receipt.role === 'daily_analysis'),
    false,
  )
  assert.deepEqual(brief.input_dispositions.daily_analysis, {
    role: 'daily_analysis',
    path: 'data/cowork-daily/2026-09-04.md',
    requirement: 'optional',
    state: 'absent',
    producer_lane: 'none',
    consumable: false,
    reason: 'not_present_at_prepare',
  })
  const checked = runCheckThroughBuilder(fixture)
  assert.equal(checked.status, 0, `${checked.stdout}${checked.stderr}`)
})

test('derived daily 存在時是 content-addressed optional present，且不混入 required_inputs', (t) => {
  const fixture = makeFriFixture(t)
  const child = runWithoutDailyArg(fixture)
  assert.equal(child.status, 0, `${child.stdout}${child.stderr}`)
  const brief = readBrief(fixture, 'research')
  const dailyPath = path.join(fixture.root, fixture.daily)
  assert.equal(
    brief.required_inputs.some((receipt) => receipt.role === 'daily_analysis'),
    false,
  )
  assert.deepEqual(brief.input_dispositions.daily_analysis, {
    role: 'daily_analysis',
    path: 'data/cowork-daily/2026-09-04.md',
    requirement: 'optional',
    state: 'present',
    producer_lane: 'none',
    consumable: true,
    sha256: sha256File(dailyPath),
    bytes: fs.statSync(dailyPath).size,
  })
  assert.ok(brief.guardrails.source_policy.some((rule) => (
    rule.includes('input_dispositions') && rule.includes('consumable=true') && rule.includes('核對')
  )))

  const checked = runCheckThroughBuilder(fixture)
  assert.equal(checked.status, 0, `${checked.stdout}${checked.stderr}`)
})

test('daily caller path 沒有 authority：不是 registry air_date 的 exact path 就 BLOCK', (t) => {
  const fixture = makeFriFixture(t)
  writeText(
    path.join(fixture.root, 'data/cowork-daily/2026-09-03.md'),
    '<!-- as_of: 2026-09-03 -->\n# wrong date',
  )
  const child = spawnSync(process.execPath, [
    TOOL,
    '--episode', fixture.episodeArg,
    '--phase', 'research',
    '--daily-analysis', 'data/cowork-daily/2026-09-03.md',
    '--write',
    '--podcast-dir', fixture.root,
  ], { encoding: 'utf8' })
  assert.equal(child.status, 1)
  assert.match(child.stderr, /--daily-analysis 不得改寫 registry air_date 推導路徑/u)
})

test('daily optional state 或 bytes 在 prepare 後改變都 BLOCK；重跑 prepare才重新綁定', (t) => {
  const present = makeFriFixture(t)
  assert.equal(runWithoutDailyArg(present).status, 0)
  fs.appendFileSync(path.join(present.root, present.daily), '\nnew analysis\n')
  let checked = runCheckThroughBuilder(present)
  assert.equal(checked.status, 1)
  assert.match(checked.stderr, /input_dispositions 與 current registry.*不一致/u)
  assert.equal(runWithoutDailyArg(present).status, 0)
  checked = runCheckThroughBuilder(present)
  assert.equal(checked.status, 0, `${checked.stdout}${checked.stderr}`)

  const absent = makeFriFixture(t)
  fs.unlinkSync(path.join(absent.root, absent.daily))
  assert.equal(runWithoutDailyArg(absent).status, 0)
  writeText(
    path.join(absent.root, absent.daily),
    '<!-- as_of: 2026-09-04 -->\n# appeared after prepare',
  )
  checked = runCheckThroughBuilder(absent)
  assert.equal(checked.status, 1)
  assert.match(checked.stderr, /input_dispositions 與 current registry.*不一致/u)
})

test('schema-valid daily 跨日 path 仍由 checker exact rebuild BLOCK', (t) => {
  const fixture = makeFriFixture(t)
  assert.equal(runWithoutDailyArg(fixture).status, 0)
  const briefPath = path.join(fixture.root, 'ep52/cowork/brief.research.json')
  const brief = readBrief(fixture, 'research')
  brief.input_dispositions.daily_analysis.path = 'data/cowork-daily/2026-09-03.md'
  writeJson(briefPath, brief)

  const checked = runCheckThroughBuilder(fixture)
  assert.equal(checked.status, 1)
  assert.match(checked.stderr, /input_dispositions 與 current registry.*不一致/u)
  assert.doesNotMatch(checked.stderr, /schema /u)
})

test('editorial intake base 必須 preclose XOR late-start；零個或兩個都 BLOCK', (t) => {
  const missing = makeFriFixture(t)
  fs.unlinkSync(path.join(missing.root, 'ep52/editorial-intake.preclose.json'))
  let child = runWithoutDailyArg(missing)
  assert.equal(child.status, 1)
  assert.match(child.stderr, /editorial_intake 候選底必須恰有一個.*實際 0 個/u)
  assert.equal(fs.existsSync(path.join(missing.root, 'ep52/cowork/brief.research.json')), false)

  const conflicting = makeFriFixture(t)
  writeJson(path.join(conflicting.root, 'ep52/editorial-intake.late-start.json'), {
    schema_version: 'editorial-intake/late-start-v2',
  })
  child = runWithoutDailyArg(conflicting)
  assert.equal(child.status, 1)
  assert.match(child.stderr, /editorial_intake 候選底必須恰有一個.*實際 2 個/u)
})

test('editorial intake nested source receipt 漂移就 BLOCK，不能只綁 container SHA', (t) => {
  const fixture = makeFriFixture(t)
  fs.appendFileSync(
    path.join(fixture.root, 'ep52/editorial-intake-sources/preclose/market-pack.provisional.json'),
    '\nDRIFT\n',
  )
  const child = runWithoutDailyArg(fixture)
  assert.equal(child.status, 1)
  assert.match(child.stderr, /editorial_intake preclose validation BLOCK/u)
  assert.match(child.stderr, /sha256 與 current source 不一致/u)

  const afterPrepare = makeFriFixture(t)
  assert.equal(runWithoutDailyArg(afterPrepare).status, 0)
  fs.appendFileSync(
    path.join(afterPrepare.root, 'ep52/editorial-intake-sources/preclose/market-pack.provisional.json'),
    '\nDRIFT AFTER PREPARE\n',
  )
  const checked = runCheckThroughBuilder(afterPrepare)
  assert.equal(checked.status, 1)
  assert.match(checked.stderr, /editorial_intake preclose validation BLOCK/u)
})

test('late-start 是合法且唯一的 base intake 時，research 綁該 canonical receipt', (t) => {
  const fixture = makeFriFixture(t)
  replaceWithEditorialIntakeLateStart(fixture.root)
  const child = runWithoutDailyArg(fixture)
  assert.equal(child.status, 0, `${child.stdout}${child.stderr}`)
  const brief = readBrief(fixture, 'research')
  const intake = brief.required_inputs.find((receipt) => receipt.role === 'editorial_intake')
  assert.equal(intake.path, 'ep52/editorial-intake.late-start.json')
  assert.equal(intake.sha256, sha256File(path.join(fixture.root, intake.path)))
})

test('post-close witness 未證明錄音資料就緒時，在建立 brief 前 fail closed', (t) => {
  const fixture = makeWedFixture(t)
  const witnessPath = path.join(fixture.root, '.tmp/post-close/latest.json')
  const witness = JSON.parse(fs.readFileSync(witnessPath, 'utf8'))
  witness.status = 'NOT_READY_BUT_CONTAINS_READY'
  writeJson(witnessPath, witness)

  const child = run(fixture)
  assert.equal(child.status, 1)
  assert.match(child.stderr, /COWORK_BRIEF_BLOCKED status 只能是 READY 或 RECORDING_DATA_READY_RELEASE_BLOCKED/u)
  assert.equal(fs.existsSync(path.join(fixture.root, 'ep51/cowork/brief.research.json')), false)
})

test('Wed：canonical 漂移後 producer（sync --check／research --write）BLOCK 且不動舊 brief；consumer check 只綁 folder-local snapshot，照過', (t) => {
  const fixture = makeWedFixture(t)
  const built = run(fixture)
  assert.equal(built.status, 0, `${built.stdout}${built.stderr}`)
  const briefFile = path.join(fixture.root, 'ep51/cowork/brief.research.json')
  const briefBefore = fileState(briefFile)
  fs.appendFileSync(path.resolve(fixture.root, '../../podcast/tracking-universe.md'), '\nDRIFT\n')
  const synced = syncCli(fixture, '--check')
  assert.equal(synced.status, 1)
  assert.match(synced.stderr, /tracking universe snapshot 已漂移/u)
  const rebuilt = run(fixture)
  assert.equal(rebuilt.status, 1)
  assert.match(rebuilt.stderr, /COWORK_BRIEF_BLOCKED TRACKING_UNIVERSE_SNAPSHOT_BLOCKED tracking universe snapshot 已漂移/u)
  assert.deepEqual(fileState(briefFile), briefBefore)
  // consumer：brief 綁的是 snapshot 檔本身；canonical 之後怎麼變，是下一次 Mac producer prepare 的事，VM 讀不到也不該讀
  const checked = runCheckThroughBuilder(fixture)
  assert.equal(checked.status, 0, `${checked.stdout}${checked.stderr}`)
  assert.match(checked.stdout, /COWORK_BRIEF_PASS ep51 phase=research/u)
})

test('negative：缺任何必要檔案即 fail closed，不產生 brief', (t) => {
  const fixture = makeWedFixture(t)
  fs.unlinkSync(path.join(fixture.root, 'ep51/sector-board.json'))
  const child = run(fixture)
  assert.equal(child.status, 1)
  assert.match(child.stderr, /COWORK_BRIEF_BLOCKED.*sector_board.*缺檔/u)
  assert.equal(fs.existsSync(path.join(fixture.root, 'ep51/cowork/brief.research.json')), false)
})

test('negative：registry weekday 與 slot_type 錯配即 fail closed，不接受 CLI 猜 slot', (t) => {
  const fixture = makeWedFixture(t, { slotMismatch: true })
  const child = run(fixture)
  assert.equal(child.status, 2)
  assert.match(child.stderr, /COWORK_BRIEF_BLOCKED.*weekday=wed 偏離 fri 的 fri.*必須有 exception/u)
})

// ---- release-lane 歸屬（P0：witness 說可研究，required input 卻由 release lane 產出） ----
//
// 事實錨點：EP51（2026-09-02）的 witness 是 RECORDING_DATA_READY_RELEASE_BLOCKED、
// release_lane_exit_code=1，但 ep51/market-pack.json、sector-board.json、
// recording-market-pack.json、weekly-scorecard-*-data.json 全部存在。
// 所以「release blocked」是 run-level 結果，不等於 release 產物缺檔——
// 拿 witness status 當 artifact 存在性的代理，兩個概念會共用一個結構。
// 這組測試釘住的是：缺檔仍然 fail closed，但錯誤訊息必須指名是哪一條 producer
// lane 欠的、以及當下 witness 怎麼說，否則操作者只看得到 ENOENT，會誤判 gate 壞掉。

function producerLaneOf(brief, role) {
  const receipt = brief.required_inputs.find((item) => item.role === role)
  assert.ok(receipt, `missing role=${role}`)
  return receipt.producer_lane
}

test('Friday required input 與 non-consumable disposition 都記下 episode-types producer lane', (t) => {
  const fixture = makeFriFixture(t)
  const child = run(fixture)
  assert.equal(child.status, 0, `${child.stdout}${child.stderr}`)
  const brief = readBrief(fixture, 'research')

  assert.equal(brief.input_dispositions.recording_market_pack.producer_lane, 'release')
  assert.equal(brief.input_dispositions.market_pack.producer_lane, 'release')
  assert.equal(brief.input_dispositions.biaotai_scan.producer_lane, 'release')
  assert.equal(producerLaneOf(brief, 'reveal_scan'), 'recording')
  assert.equal(producerLaneOf(brief, 'reveal_daily'), 'recording')
  assert.equal(producerLaneOf(brief, 'verdicts'), 'recording')
  // 前一集的檔案不是今天 producer 的產物，不得被歸給任何 lane。
  assert.equal(producerLaneOf(brief, 'parent_published_calls'), 'none')
  assert.equal(producerLaneOf(brief, 'source_frozen_calls'), 'none')
  assert.equal(producerLaneOf(brief, 'holdings_source'), 'none')
  assert.equal(producerLaneOf(brief, 'error_ledger'), 'none')
  assert.equal(producerLaneOf(brief, 'editorial_intake'), 'none')

  assert.deepEqual(brief.post_close_witness, {
    status: 'RECORDING_DATA_READY_RELEASE_BLOCKED',
    recording_lane_exit_code: 3,
    release_lane_exit_code: 1,
  })
})

test('release-blocked witness + release-only 產物缺檔：research 仍放行且留下 closed disposition', (t) => {
  const fixture = makeFriFixture(t)
  fs.unlinkSync(path.join(fixture.root, 'ep52/market-pack.json'))
  fs.unlinkSync(path.join(fixture.root, 'ep52/biaotai-scan.json'))

  const child = run(fixture)
  assert.equal(child.status, 0, `${child.stdout}${child.stderr}`)
  const brief = readBrief(fixture, 'research')
  const roles = brief.required_inputs.map((receipt) => receipt.role)
  assert.equal(roles.includes('market_pack'), false)
  assert.equal(roles.includes('biaotai_scan'), false)
  for (const role of ['reveal_scan', 'reveal_daily', 'verdicts']) {
    assert.ok(roles.includes(role), `missing recording-required ${role}`)
  }
  assert.deepEqual(brief.input_dispositions, {
    daily_analysis: {
      role: 'daily_analysis',
      path: 'data/cowork-daily/2026-09-04.md',
      requirement: 'optional',
      state: 'present',
      producer_lane: 'none',
      consumable: true,
      sha256: sha256File(path.join(fixture.root, fixture.daily)),
      bytes: fs.statSync(path.join(fixture.root, fixture.daily)).size,
    },
    recording_market_pack: {
      role: 'recording_market_pack',
      path: 'ep52/recording-market-pack.json',
      requirement: 'conditional',
      state: 'unbound',
      producer_lane: 'release',
      consumable: false,
      reason: 'immutable_snapshot_not_bound',
    },
    market_pack: {
      role: 'market_pack',
      path: 'ep52/market-pack.json',
      requirement: 'deferred_release',
      state: 'deferred',
      producer_lane: 'release',
      consumable: false,
    },
    biaotai_scan: {
      role: 'biaotai_scan',
      path: 'ep52/biaotai-scan.json',
      requirement: 'deferred_release',
      state: 'deferred',
      producer_lane: 'release',
      consumable: false,
    },
  })
})

test('release/background canonical 後續出現或改寫，不得使已建立的 research staged gate 失效', (t) => {
  const fixture = makeFriFixture(t)
  fs.unlinkSync(path.join(fixture.root, 'ep52/market-pack.json'))
  fs.unlinkSync(path.join(fixture.root, 'ep52/biaotai-scan.json'))
  const built = run(fixture)
  assert.equal(built.status, 0, `${built.stdout}${built.stderr}`)
  const brief = readBrief(fixture, 'research')
  writeResearchStaged(fixture, brief)

  writeJson(path.join(fixture.root, 'ep52/market-pack.json'), { release: 'first' })
  writeJson(path.join(fixture.root, 'ep52/biaotai-scan.json'), { release: 'first' })
  writeJson(path.join(fixture.root, 'ep52/recording-market-pack.json'), { background: 'first' })
  let checked = runStagedCheck(fixture)
  assert.equal(checked.status, 0, `${checked.stdout}${checked.stderr}`)

  writeJson(path.join(fixture.root, 'ep52/market-pack.json'), { release: 'retry' })
  writeJson(path.join(fixture.root, 'ep52/biaotai-scan.json'), { release: 'retry' })
  writeJson(path.join(fixture.root, 'ep52/recording-market-pack.json'), { background: 'refresh' })
  checked = runStagedCheck(fixture)
  assert.equal(checked.status, 0, `${checked.stdout}${checked.stderr}`)
})

test('closed disposition 不得把 deferred release input 竄改成 consumable', (t) => {
  const fixture = makeFriFixture(t)
  const built = run(fixture)
  assert.equal(built.status, 0, `${built.stdout}${built.stderr}`)
  const briefPath = path.join(fixture.root, 'ep52/cowork/brief.research.json')
  const brief = readBrief(fixture, 'research')
  brief.input_dispositions.market_pack.consumable = true
  writeJson(briefPath, brief)

  const checked = runCheckThroughBuilder(fixture)
  assert.equal(checked.status, 1)
  assert.match(checked.stderr, /input_dispositions\/market_pack\/consumable.*equal to constant/u)
})

test('closed disposition 缺任何 policy-declared role 都 BLOCK', (t) => {
  const fixture = makeFriFixture(t)
  const built = run(fixture)
  assert.equal(built.status, 0, `${built.stdout}${built.stderr}`)
  const briefPath = path.join(fixture.root, 'ep52/cowork/brief.research.json')
  const brief = readBrief(fixture, 'research')
  delete brief.input_dispositions.biaotai_scan
  writeJson(briefPath, brief)

  const checked = runCheckThroughBuilder(fixture)
  assert.equal(checked.status, 1)
  assert.match(
    checked.stderr,
    /input_dispositions must have required property 'biaotai_scan'/u,
  )
})

test('checker 會重建 exact disposition，不接受 schema-valid 的跨集 path', (t) => {
  const fixture = makeFriFixture(t)
  const built = run(fixture)
  assert.equal(built.status, 0, `${built.stdout}${built.stderr}`)
  const briefPath = path.join(fixture.root, 'ep52/cowork/brief.research.json')
  const brief = readBrief(fixture, 'research')
  brief.input_dispositions.market_pack.path = 'ep53/market-pack.json'
  writeJson(briefPath, brief)

  const checked = runCheckThroughBuilder(fixture)
  assert.equal(checked.status, 1)
  assert.match(
    checked.stderr,
    /input_dispositions 與 current registry.*不一致/u,
  )
  assert.doesNotMatch(checked.stderr, /schema /u)
})

test('present-invalid recording market pack 維持 unbound/non-consumable，不成為可信來源', (t) => {
  const fixture = makeFriFixture(t)
  writeText(path.join(fixture.root, 'ep52/recording-market-pack.json'), 'not-json')
  const built = run(fixture)
  assert.equal(built.status, 0, `${built.stdout}${built.stderr}`)
  const brief = readBrief(fixture, 'research')
  assert.equal(
    brief.required_inputs.some((receipt) => receipt.path === 'ep52/recording-market-pack.json'),
    false,
  )
  assert.deepEqual(brief.input_dispositions.recording_market_pack, {
    role: 'recording_market_pack',
    path: 'ep52/recording-market-pack.json',
    requirement: 'conditional',
    state: 'unbound',
    producer_lane: 'release',
    consumable: false,
    reason: 'immutable_snapshot_not_bound',
  })
  assert.ok(
    brief.guardrails.source_policy.some((rule) => (
      rule.includes('consumable=false') && rule.includes('不得讀取或引用')
    )),
  )
})

test('recording lane 產物缺檔時，訊息指名 recording lane 而不是 release', (t) => {
  const fixture = makeFriFixture(t)
  fs.unlinkSync(path.join(fixture.root, 'ep52/reveal-daily.json'))
  const child = run(fixture)
  assert.equal(child.status, 1)
  assert.match(child.stderr, /reveal_daily 缺檔或無法讀取：ep52\/reveal-daily\.json/u)
  assert.match(child.stderr, /recording lane 產出（artifact=revealDaily）/u)
  assert.doesNotMatch(child.stderr, /reveal_daily[^\n]*release lane 產出/u)
})

// 校準：把歸屬換一個維度擾動。lane 若是寫死的，改 episode-types.json 不會有反應。
test('校準：deferred input 被改成 recording lane 時 fail closed', (t) => {
  const fixture = makeFriFixture(t)
  const typesPath = path.join(fixture.root, 'tools/episode-types.json')
  const types = JSON.parse(fs.readFileSync(typesPath, 'utf8'))
  types.types.fri.producer_artifacts.find((item) => item.id === 'marketPack').lane = 'recording'
  writeJson(typesPath, types)

  const child = run(fixture)
  assert.equal(child.status, 1)
  assert.match(child.stderr, /market_pack disposition 必須歸屬 release lane，實際 recording/u)
})

test('episode-types.json 出現無法歸屬的 canonical_files 形狀時 fail closed，不預設 none', (t) => {
  const fixture = makeFriFixture(t)
  const typesPath = path.join(fixture.root, 'tools/episode-types.json')
  const types = JSON.parse(fs.readFileSync(typesPath, 'utf8'))
  types.types.fri.producer_artifacts.find((item) => item.id === 'marketPack')
    .canonical_files = ['market-pack-{episode}.json']
  writeJson(typesPath, types)

  const child = run(fixture)
  assert.equal(child.status, 1)
  assert.match(child.stderr, /producer artifact marketPack 的 canonical_files 形狀無法歸屬：market-pack-\{episode\}\.json/u)
})

test('Wed weekly-scorecard 的 glob canonical_files 仍歸給 release lane', (t) => {
  const fixture = makeWedFixture(t)
  const child = run(fixture)
  assert.equal(child.status, 0, `${child.stdout}${child.stderr}`)
  const brief = readBrief(fixture, 'research')
  assert.equal(producerLaneOf(brief, 'weekly_scorecard'), 'release')
  assert.equal(producerLaneOf(brief, 'sector_board'), 'release')
  assert.equal(producerLaneOf(brief, 'tracking_universe_snapshot'), 'none')
  assert.equal(producerLaneOf(brief, 'industry_chain'), 'none')
  assert.equal(producerLaneOf(brief, 'industry_series_state'), 'none')
})

// 真正呼叫 receipt validator 與 editorial checker；行情／verdict 是合成 bytes，
// 不宣稱此 fixture 重播了官方行情或重算開獎。
function makeResumeFixture(t) {
  const fixture = makeFriFixture(t)
  const { root } = fixture
  const witnessPath = path.join(root, '.tmp/post-close/latest.json')
  const witness = JSON.parse(fs.readFileSync(witnessPath, 'utf8'))
  Object.assign(witness, { status: 'BLOCKED', phase: 'editorial-intake-postclose-collect', exit_code: 1,
    recording_lane_exit_code: -1, release_lane_exit_code: -1 })
  writeJson(witnessPath, witness)
  writeText(path.join(root, '.tmp/post-close/2026-09-04.log'), 'historical failed producer')
  fs.copyFileSync(path.join(import.meta.dirname, 'run-slot.mjs'), path.join(root, 'tools/run-slot.mjs'))
  fs.unlinkSync(path.join(root, 'ep52/market-pack.json'))
  fs.unlinkSync(path.join(root, 'ep52/biaotai-scan.json'))
  const types = JSON.parse(fs.readFileSync(path.join(root, 'tools/episode-types.json'), 'utf8'))
  writeJson(path.join(root, 'ep52/production-run-receipt.json'), {
    schema_version: 'production-run-receipt/v2', episode: 'ep52', slot_type: 'fri',
    started_at: '2026-09-04T10:56:11.077Z', completed_at: '2026-09-04T10:56:11.846Z',
    node: { exec_path: process.execPath, version: process.version },
    runner: { path: 'tools/run-slot.mjs', sha256: sha256File(path.join(root, 'tools/run-slot.mjs')) },
    contract: {
      episode_types_sha256: sha256File(path.join(root, 'tools/episode-types.json')),
      episode_registry_sha256: sha256File(path.join(root, 'episode-registry.json')),
    },
    disposition: 'REVIEW_REQUIRED', requested_lane: 'recording',
    recording_data_status: 'READY', release_data_status: 'INCOMPLETE',
    ran: ['check-reveal-scan', 'check-reveal-daily', 'compute-verdicts'], failures: [],
    artifacts: types.types.fri.producer_artifacts.map((artifact) => ({
      id: artifact.id, lane: artifact.lane, state: artifact.lane === 'recording' ? 'canonical' : 'absent',
      patterns: artifact.canonical_files,
      files: artifact.lane === 'recording' ? artifact.canonical_files.map((name) => ({
        path: `ep52/${name}`, sha256: sha256File(path.join(root, 'ep52', name)),
      })) : [],
    })),
  })
  return fixture
}

function resumeOptions(fixture, extra = {}) {
  return { podcastDir: fixture.root, episodeArg: fixture.episodeArg, phase: 'research', resumeRecording: true, ...extra }
}

function buildResume(fixture, extra = {}) {
  const brief = buildCoworkBrief(resumeOptions(fixture, extra))
  writeCoworkBrief({ podcastDir: fixture.root, brief })
  return brief
}

function rewriteFixtureJson(fixture, relative, mutator) {
  const file = path.join(fixture.root, relative)
  const value = JSON.parse(fs.readFileSync(file, 'utf8'))
  mutator(value)
  writeJson(file, value)
}

function makeResearchSourceFixture(t) {
  const fixture = makeFriFixture(t)
  const issuancePath = 'ep50/research-mainline-shadow-issuance.json'
  writeJson(path.join(fixture.root, issuancePath), {
    episode: 'ep50', calls: [{ stock_id: '3374', peer_comparison: ['original peer'], checkpoint: 'original checkpoint' }],
  })
  rewriteFixtureJson(fixture, 'ep50/forecast-contracts.json', (contracts) => {
    contracts.profile_snapshots.q2 = {
      direction: 'research_mainline_settlement',
      issuance_ref: { path: issuancePath, sha256: sha256File(path.join(fixture.root, issuancePath)) },
    }
  })
  return fixture
}

function buildFriday(fixture) {
  return buildCoworkBrief({ podcastDir: fixture.root, episodeArg: fixture.episodeArg, phase: 'research' })
}

test('Friday original sources: 兩原件具名綁定，沿 used profile 的 ref 而非固定檔名', (t) => {
  const fixture = makeResearchSourceFixture(t)
  const original = 'ep50/research-mainline-shadow-issuance.json'
  const renamed = 'ep50/frozen-research-issuance.json'
  fs.renameSync(path.join(fixture.root, original), path.join(fixture.root, renamed))
  rewriteFixtureJson(fixture, 'ep50/forecast-contracts.json', (value) => {
    value.profile_snapshots.q2.issuance_ref.path = renamed
  })
  const brief = buildFriday(fixture)
  for (const [role, relative] of [
    ['source_forecast_contracts', 'ep50/forecast-contracts.json'],
    ['source_research_mainline_issuance', renamed],
  ]) {
    assert.deepEqual(brief.required_inputs.find((row) => row.role === role), {
      role, path: relative, producer_lane: 'none',
      sha256: sha256File(path.join(fixture.root, relative)),
      bytes: fs.statSync(path.join(fixture.root, relative)).size,
    })
  }
})

for (const [label, mutate, expected] of [
  ['missing contracts', (f) => fs.unlinkSync(path.join(f.root, 'ep50/forecast-contracts.json')), /source_forecast_contracts.*缺檔/u],
  ['missing source path', (f) => rewriteFixtureJson(f, 'ep52/verdicts.computed.json', (v) => { delete v.source_contracts }), /source_contracts.*ep50\/forecast-contracts/u],
  ['wrong source episode', (f) => rewriteFixtureJson(f, 'ep52/verdicts.computed.json', (v) => { v.source_contracts = 'ep48/forecast-contracts.json' }), /source_contracts.*ep50\/forecast-contracts/u],
  ['wrong contracts parent', (f) => rewriteFixtureJson(f, 'ep50/forecast-contracts.json', (v) => { v.parent_population = 'ep48/published-calls.json' }), /parent_population/u],
  ['used research missing ref', (f) => rewriteFixtureJson(f, 'ep50/forecast-contracts.json', (v) => { delete v.profile_snapshots.q2.issuance_ref }), /issuance_ref/u],
  ['missing issuance', (f) => fs.unlinkSync(path.join(f.root, 'ep50/research-mainline-shadow-issuance.json')), /source_research_mainline_issuance.*缺檔/u],
  ['wrong issuance SHA', (f) => rewriteFixtureJson(f, 'ep50/forecast-contracts.json', (v) => { v.profile_snapshots.q2.issuance_ref.sha256 = 'a'.repeat(64) }), /issuance.*SHA/u],
  ['malformed issuance SHA', (f) => rewriteFixtureJson(f, 'ep50/forecast-contracts.json', (v) => { v.profile_snapshots.q2.issuance_ref.sha256 = true }), /issuance_ref.*sha256/u],
  ['foreign issuance ref', (f) => rewriteFixtureJson(f, 'ep50/forecast-contracts.json', (v) => { v.profile_snapshots.q2.issuance_ref.path = 'ep48/issuance.json' }), /issuance_ref\.path/u],
  ['traversal issuance ref', (f) => rewriteFixtureJson(f, 'ep50/forecast-contracts.json', (v) => { v.profile_snapshots.q2.issuance_ref.path = 'ep50/../ep48/issuance.json' }), /issuance_ref\.path/u],
  ['null issuance ref', (f) => rewriteFixtureJson(f, 'ep50/forecast-contracts.json', (v) => { v.profile_snapshots.q2.issuance_ref = null }), /issuance_ref/u],
  ['missing used profile', (f) => rewriteFixtureJson(f, 'ep50/forecast-contracts.json', (v) => { delete v.profile_snapshots.q2 }), /profile snapshot/u],
  ['duplicate contract', (f) => rewriteFixtureJson(f, 'ep50/forecast-contracts.json', (v) => { v.contracts.push(v.contracts[0]) }), /call_id.*重複/u],
  ['duplicate published call', (f) => rewriteFixtureJson(f, 'ep50/published-calls.json', (v) => { v.calls.push(v.calls[0]) }), /call_id.*重複/u],
  ['duplicate frozen call', (f) => rewriteFixtureJson(f, 'ep50/frozen-calls.json', (v) => { v.calls.push(v.calls[0]) }), /call_id.*重複/u],
  ['duplicate verdict call', (f) => rewriteFixtureJson(f, 'ep52/verdicts.computed.json', (v) => { v.results.push(v.results[0]) }), /call_id.*重複/u],
  ['missing scored contract', (f) => rewriteFixtureJson(f, 'ep50/forecast-contracts.json', (v) => { v.contracts = [] }), /call_id.*不一致/u],
  ['missing frozen call', (f) => rewriteFixtureJson(f, 'ep50/frozen-calls.json', (v) => { v.calls = [] }), /call_id.*不一致/u],
  ['wrong frozen profile', (f) => rewriteFixtureJson(f, 'ep50/frozen-calls.json', (v) => { v.calls[0].contract_profile = 'wrong' }), /contract_profile/u],
  ['missing verdict call', (f) => rewriteFixtureJson(f, 'ep52/verdicts.computed.json', (v) => { v.results = [] }), /call_id.*不一致/u],
  ['wrong original verdict profile', (f) => rewriteFixtureJson(f, 'ep52/verdicts.computed.json', (v) => { v.results[0].issuance_profile = 'wrong' }), /issuance_profile/u],
  ['missing nonpending verdict profile', (f) => rewriteFixtureJson(f, 'ep52/verdicts.computed.json', (v) => { delete v.results[0].issuance_profile }), /issuance_profile/u],
]) {
  test(`Friday original sources: ${label} BLOCK`, (t) => {
    const fixture = makeResearchSourceFixture(t)
    mutate(fixture)
    assert.throws(() => buildFriday(fixture), expected)
  })
}

test('Friday original sources: 非研究母體合法，unused research profile 不收錄也不要求原件', (t) => {
  const fixture = makeFriFixture(t)
  rewriteFixtureJson(fixture, 'ep50/forecast-contracts.json', (v) => {
    v.profile_snapshots.unused = {
      direction: 'research_mainline_settlement',
      issuance_ref: { path: 'ep48/missing-issuance.json', sha256: 'b'.repeat(64) },
    }
  })
  const brief = buildFriday(fixture)
  assert.ok(brief.required_inputs.some((row) => row.role === 'source_forecast_contracts'))
  assert.equal(brief.required_inputs.some((row) => row.role === 'source_research_mainline_issuance'), false)
})

test('Friday original sources: 明示 unscored call 不引入研究 profile，空母體仍可綁原契約', (t) => {
  const fixture = makeFriFixture(t)
  rewriteFixtureJson(fixture, 'ep50/published-calls.json', (v) => {
    v.calls.push({ call_id: 'EP50-6223', code: '6223', scored: false })
  })
  rewriteFixtureJson(fixture, 'ep50/frozen-calls.json', (v) => {
    v.calls.push({ call_id: 'EP50-6223', contract_profile: 'unused' })
  })
  rewriteFixtureJson(fixture, 'ep50/forecast-contracts.json', (v) => {
    v.profile_snapshots.unused = { direction: 'research_mainline_settlement' }
  })
  assert.equal(buildFriday(fixture).required_inputs.some((row) => row.role === 'source_research_mainline_issuance'), false)
  rewriteFixtureJson(fixture, 'ep50/published-calls.json', (v) => { v.calls[0].scored = false })
  rewriteFixtureJson(fixture, 'ep50/forecast-contracts.json', (v) => { v.contracts = [] })
  rewriteFixtureJson(fixture, 'ep52/verdicts.computed.json', (v) => { v.results = [] })
  assert.ok(buildFriday(fixture).required_inputs.some((row) => row.role === 'source_forecast_contracts'))
})

for (const source of ['ep50/forecast-contracts.json', 'ep50/research-mainline-shadow-issuance.json']) {
  test(`Friday original sources: 原件 symlink BLOCK ${source}`, (t) => {
    const fixture = makeResearchSourceFixture(t)
    const file = path.join(fixture.root, source)
    fs.renameSync(file, `${file}.original`)
    fs.symlinkSync(`${file}.original`, file)
    assert.throws(() => buildFriday(fixture), /不接受 symlink/u)
  })
}

test('Friday original sources: 多個 used profiles 共用 exact ref 只綁一次；不同 ref BLOCK', (t) => {
  const fixture = makeResearchSourceFixture(t)
  rewriteFixtureJson(fixture, 'ep50/published-calls.json', (v) => { v.calls.push({ call_id: 'EP50-6223', scored: true }) })
  rewriteFixtureJson(fixture, 'ep50/frozen-calls.json', (v) => { v.calls.push({ call_id: 'EP50-6223', contract_profile: 'q1' }) })
  rewriteFixtureJson(fixture, 'ep52/verdicts.computed.json', (v) => { v.results.push({ call_id: 'EP50-6223', issuance_profile: 'q1' }) })
  rewriteFixtureJson(fixture, 'ep50/forecast-contracts.json', (v) => {
    v.contracts.push({ call_id: 'EP50-6223', contract_profile: 'q1' })
    v.profile_snapshots.q1 = structuredClone(v.profile_snapshots.q2)
  })
  assert.equal(buildFriday(fixture).required_inputs.filter((row) => row.role === 'source_research_mainline_issuance').length, 1)
  rewriteFixtureJson(fixture, 'ep50/forecast-contracts.json', (v) => {
    v.profile_snapshots.q1.issuance_ref.path = 'ep50/different.json'
  })
  assert.throws(() => buildFriday(fixture), /issuance_ref.*不一致/u)
})

test('Friday original sources: data_pending 無 profile、有效裁定改 profile，不改原 issuance authority', (t) => {
  const fixture = makeResearchSourceFixture(t)
  rewriteFixtureJson(fixture, 'ep52/verdicts.computed.json', (v) => { v.results[0].profile = 'post-result-ruling' })
  assert.ok(buildFriday(fixture).required_inputs.some((row) => row.role === 'source_research_mainline_issuance'))
  rewriteFixtureJson(fixture, 'ep52/verdicts.computed.json', (v) => {
    v.results[0] = { call_id: 'EP50-3374', verdict: 'data_pending' }
  })
  assert.ok(buildFriday(fixture).required_inputs.some((row) => row.role === 'source_research_mainline_issuance'))
})

for (const source of ['ep50/forecast-contracts.json', 'ep50/research-mainline-shadow-issuance.json']) {
  test(`Friday original sources: checker 拒絕已綁原件 bytes 漂移 ${source}`, (t) => {
    const fixture = makeResearchSourceFixture(t)
    writeCoworkBrief({ podcastDir: fixture.root, brief: buildFriday(fixture) })
    const options = { podcastDir: fixture.root, episodeArg: 'ep52', phase: 'research' }
    assert.equal(checkCoworkBrief(options).ok, true)
    fs.appendFileSync(path.join(fixture.root, source), '\n')
    const checked = checkCoworkBrief(options)
    assert.equal(checked.ok, false)
    assert.match(checked.errors.join('\n'), /SHA|bytes/u)
  })
}

test('explicit recording resume CLI：真驗 receipt/current intake，保留舊 BLOCKED witness 與原 run 日期', (t) => {
  const fixture = makeResumeFixture(t)
  const preserved = ['.tmp/post-close/latest.json', '.tmp/post-close/2026-09-04.log', 'ep52/production-run-receipt.json']
  const hashes = preserved.map((name) => sha256File(path.join(fixture.root, name)))
  assert.equal(run(fixture).status, 1, 'ordinary prepare must still reject the old BLOCKED witness')
  const before = Date.now()
  const child = run(fixture, 'research', ['--resume-recording'])
  assert.equal(child.status, 0, `${child.stdout}${child.stderr}`)
  const after = Date.now()
  const brief = readBrief(fixture, 'research')
  assert.equal(brief.post_close_witness, null)
  assert.equal(brief.air_date, '2026-09-04')
  assert.equal(brief.recording_resume.original_completed_at, '2026-09-04T10:56:11.846Z')
  assert.equal(brief.recording_resume.release_data_status, 'INCOMPLETE')
  assert(Date.parse(brief.recording_resume.validated_at) >= before)
  assert(Date.parse(brief.recording_resume.validated_at) <= after)
  assert.deepEqual(preserved.map((name) => sha256File(path.join(fixture.root, name))), hashes)
  const roles = brief.required_inputs.map((row) => row.role)
  for (const role of ['production_run_receipt', 'editorial_intake_postclose', 'postclose_current_market_pack',
    'postclose_current_sector_board', 'postclose_mops_conferences_1', 'postclose_mops_conferences_2']) assert(roles.includes(role))
  assert(!roles.includes('post_close_witness'))
  assert(!roles.includes('market_pack'))
  assert.equal(runCheckThroughBuilder(fixture).status, 0)
})

test('resume CLI 禁止 check 旗標與回填 validation timestamp，且不產 brief', (t) => {
  const fixture = makeResumeFixture(t)
  for (const flags of [
    ['--check', '--resume-recording'],
    ['--write', '--resume-recording', '--validated-at', '2026-09-04T12:00:00Z'],
    ['--write', '--resume-recording', '--resume-recording'],
  ]) {
    const child = spawnSync(process.execPath, [TOOL, '--episode', 'ep52', '--phase', 'research',
      '--podcast-dir', fixture.root, ...flags], { encoding: 'utf8' })
    assert.equal(child.status, 1, `${child.stdout}${child.stderr}`)
  }
  assert(!fs.existsSync(path.join(fixture.root, 'ep52/cowork/brief.research.json')))
})

test('resume current rebuild 仍執行 receipt validator，不接受失敗 lane 或漂移 artifact', (t) => {
  const fixture = makeResumeFixture(t)
  buildResume(fixture)
  rewriteFixtureJson(fixture, 'ep52/production-run-receipt.json', (receipt) => { receipt.recording_data_status = 'BLOCKED' })
  let checked = checkCoworkBrief(resumeOptions(fixture))
  assert.equal(checked.ok, false)
  assert.match(checked.errors.join('\n'), /recording_data_status 必須是 READY/u)

  const drift = makeResumeFixture(t)
  buildResume(drift)
  fs.appendFileSync(path.join(drift.root, 'ep52/reveal-daily.json'), '\n')
  checked = checkCoworkBrief(resumeOptions(drift))
  assert.equal(checked.ok, false)
  assert.match(checked.errors.join('\n'), /reveal-daily.json sha256 不一致/u)
})

test('resume 缺收據、收據 symlink 或 parent symlink 都 fail closed', (t) => {
  const fixture = makeResumeFixture(t)
  const receipt = path.join(fixture.root, 'ep52/production-run-receipt.json')
  fs.renameSync(receipt, `${receipt}.saved`)
  assert.throws(() => buildCoworkBrief(resumeOptions(fixture)), /production_run_receipt 缺檔/u)
  fs.symlinkSync(`${receipt}.saved`, receipt)
  assert.throws(() => buildCoworkBrief(resumeOptions(fixture)), /不接受 symlink/u)
  fs.unlinkSync(receipt)
  fs.renameSync(`${receipt}.saved`, receipt)
  fs.renameSync(path.join(fixture.root, 'ep52'), path.join(fixture.root, 'owned-episode'))
  fs.symlinkSync(path.join(fixture.root, 'owned-episode'), path.join(fixture.root, 'ep52'))
  assert.throws(() => buildCoworkBrief(resumeOptions(fixture)), /不接受 symlink/u)
})

test('Friday current semantic：缺盤後 snapshot、單市場 delta 或偽造 preclose 皆阻擋 resume', (t) => {
  const missing = makeResumeFixture(t)
  fs.unlinkSync(path.join(missing.root, 'ep52/editorial-intake.postclose-delta.json'))
  assert.throws(() => buildCoworkBrief(resumeOptions(missing)), /editorial_intake_postclose 缺檔/u)
  const single = makeResumeFixture(t)
  rewriteFixtureJson(single, 'ep52/editorial-intake.postclose-delta.json', (delta) => { delta.market_delta.rows.pop() })
  assert.throws(() => buildCoworkBrief(resumeOptions(single)), /postclose validation BLOCK.*缺.*tpex/u)
  const preclose = makeResumeFixture(t)
  rewriteFixtureJson(preclose, 'ep52/editorial-intake.preclose.json', (base) => { base.captured_at = '2026-09-04T14:00:00+08:00' })
  assert.throws(() => buildCoworkBrief(resumeOptions(preclose)), /preclose validation BLOCK.*不得盤後偽造/u)
})

test('postclose immutable 子來源漂移與合法更新都使舊 brief 失效，包含 writing resume', (t) => {
  const fixture = makeResumeFixture(t)
  buildResume(fixture)
  writeText(path.join(fixture.root, 'ep52/cowork/staged/research-pack.md'), 'synthetic staged research; quality checked separately')
  writeJson(path.join(fixture.root, 'ep52/audience-brief.json'), { episode: 52 })
  const writing = buildResume(fixture, { phase: 'writing' })
  assert(writing.required_inputs.some((row) => row.role === 'editorial_intake_postclose'))
  assert(writing.required_inputs.some((row) => row.role === 'editorial_intake'))
  const source = 'ep52/editorial-intake-sources/postclose/mops-conferences-sii-202609.json'
  fs.appendFileSync(path.join(fixture.root, source), '\n')
  let checked = checkCoworkBrief(resumeOptions(fixture, { phase: 'writing' }))
  assert.equal(checked.ok, false)
  assert.match(checked.errors.join('\n'), /postclose validation BLOCK.*sha256/u)
  rewriteFixtureJson(fixture, 'ep52/editorial-intake.postclose-delta.json', (delta) => {
    delta.current_source_receipts.find((row) => row.path === source).sha256 = sha256File(path.join(fixture.root, source))
  })
  checked = checkCoworkBrief(resumeOptions(fixture, { phase: 'writing' }))
  assert.equal(checked.ok, false)
  assert.match(checked.errors.join('\n'), /SHA 漂移 role=editorial_intake_postclose/u)
})

test('late-start resume 合法且不要求 delta；writing 仍綁定並重驗唯一候選底', (t) => {
  const fixture = makeResumeFixture(t)
  replaceWithEditorialIntakeLateStart(fixture.root)
  const brief = buildResume(fixture)
  assert(!brief.required_inputs.some((row) => row.role.startsWith('postclose_')))
  assert.equal(checkCoworkBrief(resumeOptions(fixture)).ok, true)
  writeText(path.join(fixture.root, 'ep52/cowork/staged/research-pack.md'), 'synthetic staged research; quality checked separately')
  writeJson(path.join(fixture.root, 'ep52/audience-brief.json'), { episode: 52 })
  const writing = buildResume(fixture, { phase: 'writing' })
  assert(writing.required_inputs.some((row) => row.role === 'editorial_intake'))
  assert.equal(checkCoworkBrief(resumeOptions(fixture, { phase: 'writing' })).ok, true)
  fs.appendFileSync(path.join(fixture.root, 'ep52/editorial-intake.late-start.json'), '\n')
  assert.match(checkCoworkBrief(resumeOptions(fixture, { phase: 'writing' })).errors.join('\n'), /SHA 漂移 role=editorial_intake/u)
  writeJson(path.join(fixture.root, 'ep52/editorial-intake.postclose-delta.json'), {})
  assert.throws(() => buildCoworkBrief(resumeOptions(fixture)), /late-start 與 postclose delta 不得並存/u)
})

test('postclose 不接受跨集 immutable 路徑、重複 source role 或 symlink', (t) => {
  const fixture = makeResumeFixture(t)
  const source = 'ep52/editorial-intake-sources/postclose/market-pack.postclose.json'
  const destination = 'ep51/foreign-market.json'
  fs.copyFileSync(path.join(fixture.root, source), path.join(fixture.root, destination))
  rewriteFixtureJson(fixture, 'ep52/editorial-intake.postclose-delta.json', (delta) => {
    delta.current_source_receipts[0].path = destination
  })
  assert.throws(() => buildCoworkBrief(resumeOptions(fixture)), /本集 immutable/u)
  const alias = makeResumeFixture(t)
  fs.copyFileSync(path.join(alias.root, source), path.join(alias.root, 'ep52/editorial-intake-sources/foreign-market.json'))
  rewriteFixtureJson(alias, 'ep52/editorial-intake.postclose-delta.json', (delta) => {
    delta.current_source_receipts[0].path = 'ep52/editorial-intake-sources/postclose/../foreign-market.json'
  })
  assert.throws(() => buildCoworkBrief(resumeOptions(alias)), /postclose validation BLOCK.*path 不得含空段/u)
  const duplicate = makeResumeFixture(t)
  rewriteFixtureJson(duplicate, 'ep52/editorial-intake.postclose-delta.json', (delta) => {
    delta.current_source_receipts[3].id = delta.current_source_receipts[2].id
  })
  assert.throws(() => buildCoworkBrief(resumeOptions(duplicate)), /required_inputs role 不得重複/u)
  const link = makeResumeFixture(t)
  const file = path.join(link.root, source)
  fs.renameSync(file, `${file}.saved`)
  fs.symlinkSync(`${file}.saved`, file)
  assert.throws(() => buildCoworkBrief(resumeOptions(link)), /symlink/u)
})

test('resume schema closure：禁止混合 witness、未知欄位、缺 resume 及缺 production receipt binding', (t) => {
  for (const mutate of [
    (brief) => { brief.post_close_witness = { status: 'READY', recording_lane_exit_code: 0, release_lane_exit_code: 0 } },
    (brief) => { brief.recording_resume.extra = true },
    (brief) => { delete brief.recording_resume },
    (brief) => { brief.required_inputs = brief.required_inputs.filter((row) => row.role !== 'production_run_receipt') },
  ]) {
    const fixture = makeResumeFixture(t)
    const brief = buildResume(fixture)
    mutate(brief)
    writeJson(path.join(fixture.root, 'ep52/cowork/brief.research.json'), brief)
    assert.equal(checkCoworkBrief(resumeOptions(fixture)).ok, false)
  }
})

test('resume timestamp 不授權跳過 current 驗證：schema-valid 未來、早於原 run 及不合法日期都 BLOCK', (t) => {
  const fixture = makeResumeFixture(t)
  for (const value of ['2099-01-01T00:00:00Z', '2026-09-04T10:56:10Z', '2026-02-30T00:00:00Z', '2026-09-04T25:00:00Z', '2026-09-04T11:00:00']) {
    const brief = buildResume(fixture)
    brief.recording_resume.validated_at = value
    writeJson(path.join(fixture.root, 'ep52/cowork/brief.research.json'), brief)
    const checked = checkCoworkBrief(resumeOptions(fixture))
    assert.equal(checked.ok, false, value)
    assert.match(checked.errors.join('\n'), /validated_at|schema/u)
  }
  const brief = buildResume(fixture)
  brief.recording_resume.original_started_at = '2026-09-04T10:00:00Z'
  writeJson(path.join(fixture.root, 'ep52/cowork/brief.research.json'), brief)
  assert.match(checkCoworkBrief(resumeOptions(fixture)).errors.join('\n'), /recording_resume 與 current/u)
})

// ── selection validation 接線 ───────────────────────────────────────────────
// 這批測的是「本檔怎麼綁 report」，不是 root 的重播計算。verifier 是注入的假實作：
// 它只負責回傳 { report, sourceRefs }，好讓必要性、去重、SHA drift、report 身分
// 這四件事各自有獨立的紅燈。root 核心正確性等它落地後另做 QA。
const SELECTION_VALIDATION_REPORT = 'selection-validation-report.json'

function writeSelectionValidationReport(fixture, value = {}) {
  const relative = `${fixture.episodeArg}/${SELECTION_VALIDATION_REPORT}`
  writeJson(path.join(fixture.root, relative), {
    schema_version: 'selection-validation-report/v1',
    episode: fixture.episodeArg,
    ...value,
  })
  return relative
}

function stubVerifier(paths, { report, shaOverrides = {} } = {}) {
  return ({ podcastDir, episodeArg }) => ({
    report: report ?? { episode: episodeArg },
    sourceRefs: paths.map((relative) => ({
      path: relative,
      sha256: shaOverrides[relative] ?? sha256File(path.join(podcastDir, relative)),
    })),
  })
}

const buildFri = (fixture, verifier) => buildCoworkBrief({
  podcastDir: fixture.root,
  episodeArg: fixture.episodeArg,
  phase: 'research',
  dailyAnalysis: fixture.daily,
  verifySelectionValidation: verifier,
})

test('preclose raw 大盤、族群與 MOPS 原件直接供 Cowork 讀取，保留各自截點', (t) => {
  const fixture = makeFriFixture(t)
  const brief = buildFri(fixture)
  const roles = new Map(brief.required_inputs.map((r) => [r.role, r.path]))
  assert.equal(roles.get('intake_provisional_market_pack'), 'ep52/editorial-intake-sources/preclose/market-pack.provisional.json')
  assert.equal(roles.get('intake_preclose_sector_board'), 'ep52/editorial-intake-sources/preclose/sector-board.preclose.json')
  assert.ok(roles.has('postclose_current_market_pack'))
})

function currentResearchFixture(t) {
  const fixture = makeFriFixture(t)
  writeSelectionValidationReport(fixture)
  const ref = sourceReceipt(fixture.root, 'ep52/research-mainline-thesis-2026-09-04.md', 'original research, not the old result')
  const issuance = sourceReceipt(fixture.root, 'ep52/research-mainline-shadow-issuance.json', {
    episode: 'ep52', selection_date: '2026-09-04', issued_at: '2026-09-04T18:55:03+08:00',
    source_refs: [{ role: 'MAINLINE', ...ref }],
  })
  writeJson(path.join(fixture.root, 'ep52/forecast-contracts.json'), {
    selection_policy: { hybrid_selection_authority: { q1: { issuance_ref: issuance } } },
  })
  const verifier = stubVerifier(['ep52/forecast-contracts.json'])
  return { ...fixture, verifier }
}

test('current issuance 與原研究綁定，保留 historical role 的語意', (t) => {
  const fixture = currentResearchFixture(t)
  const brief = buildFri(fixture, fixture.verifier)
  const roles = new Map(brief.required_inputs.map((r) => [r.role, r.path]))
  assert.equal(roles.get('current_research_mainline_issuance'), 'ep52/research-mainline-shadow-issuance.json')
  assert.equal(roles.get('current_research_mainline'), 'ep52/research-mainline-thesis-2026-09-04.md')
  assert.ok(brief.guardrails.source_policy.some((s) => s.includes('issued_at')))
})

for (const mutation of ['issuance-sha', 'foreign-ref', 'closed-source', 'alias-source', 'source-sha', 'identity', 'symlink']) {
  test(`current research fail closed：${mutation}`, (t) => {
    const fixture = currentResearchFixture(t)
    const contractsPath = path.join(fixture.root, 'ep52/forecast-contracts.json')
    const contracts = JSON.parse(fs.readFileSync(contractsPath, 'utf8'))
    const issuancePath = path.join(fixture.root, 'ep52/research-mainline-shadow-issuance.json')
    const issuance = JSON.parse(fs.readFileSync(issuancePath, 'utf8'))
    if (mutation === 'closed-source') issuance.source_refs[0].path = 'ep52/biaotai-scan.json'
    if (mutation === 'alias-source') issuance.source_refs[0].path = 'ep52/./research-mainline-thesis-2026-09-04.md'
    if (mutation === 'source-sha') issuance.source_refs[0].sha256 = '0'.repeat(64)
    if (mutation === 'identity') issuance.episode = 'ep50'
    writeJson(issuancePath, issuance)
    contracts.selection_policy.hybrid_selection_authority.q1.issuance_ref.sha256 = sha256File(issuancePath)
    if (mutation === 'issuance-sha') contracts.selection_policy.hybrid_selection_authority.q1.issuance_ref.sha256 = '0'.repeat(64)
    if (mutation === 'foreign-ref') contracts.selection_policy.hybrid_selection_authority.q1.issuance_ref.path = 'ep50/research-mainline-shadow-issuance.json'
    if (mutation === 'symlink') {
      fs.renameSync(issuancePath, `${issuancePath}.original`)
      fs.symlinkSync(`${issuancePath}.original`, issuancePath)
    }
    writeJson(contractsPath, contracts)
    assert.throws(() => buildFri(fixture, fixture.verifier), /current research|symlink/u)
  })
}

function financialMaterialFixture(t) {
  const fixture = makeFriFixture(t)
  const relative = 'ep52/editorial-intake-sources/research/financial-raw.json'
  const source = sourceReceipt(fixture.root, relative, { amount: 123, period_basis: 'H1_YTD', unit: 'NTD' })
  const manifestPath = path.join(fixture.root, 'ep52/editorial-intake-sources/research/candidate-financials.json')
  const manifest = {
    version: 'candidate-financials/v1', episode: 'ep52', as_of_date: '2026-09-04',
    retrieved_at: '2026-09-07T03:00:00Z', retro_collected: true,
    candidates: [{ stock_id: '3037' }],
    source_receipts: [{ ...source, bytes: fs.statSync(path.join(fixture.root, relative)).size }],
    selection_context: { source_refs: resolveMaterialCandidates({ podcastRoot: fixture.root, episodeArg: 'ep52' }).sourceRefs },
  }
  writeJson(manifestPath, manifest)
  return { ...fixture, manifest, manifestPath }
}

test('market history 可精確綁持倉 ledger，財務集合不擴大；ledger 漂移與越界 ref 仍擋', (t) => {
  const fixture = makeFriFixture(t)
  const ledger = sourceReceipt(fixture.root, 'holdings-disclosure-ledger.json', {
    states: ['持倉', '已下車'], events: [{ code: '8086', state: '持倉', effective_date: '2026-09-01', episode: 'EP51', source: 'owner' }],
  })
  const raw = sourceReceipt(fixture.root, 'ep52/editorial-intake-sources/research/market-fixture.json', { date: '20260904' })
  const sized = (ref) => ({ ...ref, bytes: fs.statSync(path.join(fixture.root, ref.path)).size })
  const manifestPath = path.join(fixture.root, 'ep52/editorial-intake-sources/research/market-history.json')
  const manifest = {
    version: 'research-market-history/v1', episode: 'ep52', as_of_date: '2026-09-04',
    retrieved_at: '2026-09-07T03:00:00Z', retro_collected: true,
    candidates: [{ stock_id: '3037' }, { stock_id: '8086' }],
    source_receipts: [sized(raw)], selection_source_refs: [sized(ledger)],
  }
  writeJson(manifestPath, manifest)
  const originalIds = resolveMaterialCandidates({ podcastRoot: fixture.root, episodeArg: 'ep52' }).stockIds
  const brief = buildFri(fixture)
  assert.ok(brief.required_inputs.some((ref) => ref.path === ledger.path && ref.sha256 === ledger.sha256))
  assert.deepEqual(resolveMaterialCandidates({ podcastRoot: fixture.root, episodeArg: 'ep52' }).stockIds, originalIds)
  fs.appendFileSync(path.join(fixture.root, ledger.path), '\n')
  assert.throws(() => buildFri(fixture), /market history selection ref 漂移/)
  manifest.selection_source_refs = [{ ...sized(raw), path: 'ep52/draft.md' }]
  writeJson(manifestPath, manifest)
  assert.throws(() => buildFri(fixture), /market history selection ref 越出固定範圍/)
})

test('財務 manifest 與真實 raw 同時綁定，後補時間仍保留', (t) => {
  const fixture = financialMaterialFixture(t)
  const brief = buildFri(fixture)
  assert.ok(brief.required_inputs.some((r) => r.role === 'candidate_financials'))
  assert.ok(brief.required_inputs.some((r) => r.role === 'candidate_financial_source_1'))
  assert.ok(brief.guardrails.source_policy.some((s) => s.includes('retro_collected')))
})

for (const mutation of ['wrong-episode', 'wrong-date', 'no-retro', 'empty-candidate', 'missing-candidate', 'future-time', 'false-retro', 'no-context', 'context-drift', 'empty-sources', 'closed-path', 'sha-drift', 'byte-drift', 'missing-raw']) {
  test(`財務 raw 不可只留下漂亮表格：${mutation}`, (t) => {
    const fixture = financialMaterialFixture(t)
    const material = fixture.manifest
    if (mutation === 'wrong-episode') material.episode = 'ep50'
    if (mutation === 'wrong-date') material.as_of_date = '2026-09-03'
    if (mutation === 'no-retro') delete material.retro_collected
    if (mutation === 'empty-candidate') material.candidates = [{}]
    if (mutation === 'missing-candidate') material.candidates = [{ stock_id: '3026' }]
    if (mutation === 'future-time') material.retrieved_at = '2099-01-01T00:00:00Z'
    if (mutation === 'false-retro') material.retro_collected = false
    if (mutation === 'no-context') delete material.selection_context
    if (mutation === 'context-drift') material.selection_context.source_refs[0].sha256 = '0'.repeat(64)
    if (mutation === 'empty-sources') material.source_receipts = []
    if (mutation === 'closed-path') material.source_receipts[0].path = 'ep52/biaotai-scan.json'
    if (mutation === 'sha-drift') material.source_receipts[0].sha256 = '0'.repeat(64)
    if (mutation === 'byte-drift') material.source_receipts[0].bytes += 1
    if (mutation === 'missing-raw') fs.unlinkSync(path.join(fixture.root, material.source_receipts[0].path))
    writeJson(fixture.manifestPath, material)
    assert.throws(() => buildFri(fixture), /candidate_financial|缺檔/u)
  })
}

// EP54 的 fixture 用 EP52 的那份做 promotion：真正決定必要性的是 registry 的 episode
// 數字，而不是路徑字串，所以晉升時 registry 與集內檔案兩邊都要改，改漏會在 builder 炸開。
function promoteFridayFixtureToEp54(fixture) {
  return promoteFridayFixture(fixture, 54)
}

function promoteFridayFixture(fixture, episodeNumber) {
  const episodeArg = `ep${episodeNumber}`
  const upper = episodeArg.toUpperCase()
  const root = fixture.root
  const intakeRelative = 'editorial-intake.preclose.json'
  const shaBefore = sha256File(path.join(root, 'ep52', intakeRelative))
  fs.renameSync(path.join(root, 'ep52'), path.join(root, episodeArg))
  const files = []
  const stack = [path.join(root, episodeArg)]
  while (stack.length) {
    const dir = stack.pop()
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) { stack.push(full); continue }
      files.push(full)
      const before = fs.readFileSync(full, 'utf8')
      const after = before.replaceAll('ep52', episodeArg).replaceAll('EP52', upper)
        .replaceAll('"episode": 52', `"episode": ${episodeNumber}`)
      if (after !== before) fs.writeFileSync(full, after)
    }
  }
  // 改了 preclose 的 bytes，postclose 裡釘住它的 sha 就得跟著重算 —
  // 這正是 intake 契約要擋的漂移，晉升 fixture 不該順手把它繞過去。
  const shaAfter = sha256File(path.join(root, episodeArg, intakeRelative))
  assert.notEqual(shaAfter, shaBefore)
  for (const full of files) {
    const before = fs.readFileSync(full, 'utf8')
    const after = before.replaceAll(shaBefore, shaAfter)
    if (after !== before) fs.writeFileSync(full, after)
  }
  const registryPath = path.join(root, 'episode-registry.json')
  const registry = JSON.parse(fs.readFileSync(registryPath, 'utf8'))
  registry.active_episode = episodeArg
  registry.episodes[episodeArg] = { ...registry.episodes.ep52, episode: episodeNumber }
  delete registry.episodes.ep52
  writeJson(registryPath, registry)
  writeNewsFixture(root, episodeArg, '2026-09-04')
  if (episodeNumber >= 55) writeSharedFixture(root, episodeArg, registry.episodes[episodeArg].air_date)
  return { ...fixture, episodeArg }
}

test('EP52 pilot：沒有 report 就不綁，也不長出 selection validation 章節', (t) => {
  const fixture = makeFriFixture(t)
  const brief = buildFri(fixture, () => { throw new Error('不該被呼叫') })
  const roles = brief.required_inputs.map((receipt) => receipt.role)
  assert.equal(roles.some((role) => role.startsWith('selection_validation')), false)
  assert.equal(
    brief.task.required_sections.some((section) => section.includes('selection validation report')),
    false,
  )
})

test('EP52 pilot：report 在就綁 report 與 source，重複路徑只留一張 receipt', (t) => {
  const fixture = makeFriFixture(t)
  const reportPath = writeSelectionValidationReport(fixture)
  // 第一筆是已經被 role=verdicts 綁走的路徑；第二、三筆才是新的。
  const brief = buildFri(fixture, stubVerifier([
    'ep52/verdicts.computed.json',
    'ep50/published-calls.json',
    'ep52/biaotai-scan.json',
  ]))
  const byRole = new Map(brief.required_inputs.map((receipt) => [receipt.role, receipt]))
  assert.equal(byRole.get('selection_validation_report').path, reportPath)
  assert.equal(
    byRole.get('selection_validation_report').sha256,
    sha256File(path.join(fixture.root, reportPath)),
  )
  // ep50/published-calls.json 也已經被 role=parent_published_calls 綁走，所以編號只給
  // 當集 full scan 維持 closed；仍由 verifier/source SHA 核對，不給 Cowork 直接讀。
  assert.equal(byRole.has('selection_validation_source_1'), false)
  assert.equal(byRole.has('selection_validation_source_2'), false)
  const paths = brief.required_inputs.map((receipt) => receipt.path)
  assert.equal(new Set(paths).size, paths.length)
  assert.equal(paths.filter((value) => value === 'ep52/verdicts.computed.json').length, 1)
  assert.ok(brief.task.required_sections.some((section) => (
    section.includes('selection validation report') &&
    section.includes('retrospective') &&
    section.includes('反例')
  )))
  assert.deepEqual(
    brief.task.required_sections,
    brief.output_contract.required_sections,
  )
})

test('source SHA 與 current repo 不符一律 BLOCK — 包含已被別的 role 綁走的路徑', (t) => {
  const fixture = makeFriFixture(t)
  writeSelectionValidationReport(fixture)
  const fake = 'b'.repeat(64)
  assert.throws(
    () => buildFri(fixture, stubVerifier(['ep52/biaotai-scan.json'], {
      shaOverrides: { 'ep52/biaotai-scan.json': fake },
    })),
    /selection validation source 與 current repo SHA 不一致：ep52\/biaotai-scan\.json/u,
  )
  // 去重那條路最容易被寫成「跳過比對」：這筆的 receipt 由別的 role 產生，
  // 如果去重時連 SHA 一起跳過，drift 就從最常見的來源溜走。
  assert.throws(
    () => buildFri(fixture, stubVerifier(['ep52/verdicts.computed.json'], {
      shaOverrides: { 'ep52/verdicts.computed.json': fake },
    })),
    /selection validation source 與 current repo SHA 不一致：ep52\/verdicts\.computed\.json/u,
  )
})

test('report 身分與 sourceRefs 形狀 fail closed', (t) => {
  const fixture = makeFriFixture(t)
  writeSelectionValidationReport(fixture)
  const refs = ['ep52/biaotai-scan.json']
  assert.throws(
    () => buildFri(fixture, stubVerifier(refs, { report: { episode: 'ep50' } })),
    /report\.episode 必須是 ep52/u,
  )
  assert.throws(
    () => buildFri(fixture, () => ({ report: { episode: 'ep52' }, sourceRefs: [] })),
    /sourceRefs 必須是非空陣列/u,
  )
  assert.throws(
    () => buildFri(fixture, () => ({
      report: { episode: 'ep52' },
      sourceRefs: [{ path: 'ep52/biaotai-scan.json', sha256: 'NOT-A-SHA' }],
    })),
    /sha256 必須是小寫 64 位/u,
  )
  assert.throws(
    () => buildFri(fixture, () => ({ report: { episode: 'ep52' } })),
    /sourceRefs 必須是非空陣列/u,
  )
  assert.throws(
    () => buildFri(fixture, () => { throw new Error('policy drift') }),
    /selection validation 重播驗證失敗：policy drift/u,
  )
})

test('週三 brief 不碰 selection validation，即使集內剛好有 report', (t) => {
  const fixture = makeWedFixture(t)
  writeJson(path.join(fixture.root, `${fixture.episodeArg}/${SELECTION_VALIDATION_REPORT}`), {
    episode: fixture.episodeArg,
  })
  const brief = buildCoworkBrief({
    podcastDir: fixture.root,
    episodeArg: fixture.episodeArg,
    phase: 'research',
    dailyAnalysis: fixture.daily,
    verifySelectionValidation: () => { throw new Error('週三不該呼叫') },
  })
  assert.equal(
    brief.required_inputs.some((receipt) => receipt.role.startsWith('selection_validation')),
    false,
  )
})

test('EP54 起 Friday 缺 report 直接 BLOCK，不是靜靜略過', (t) => {
  const fixture = promoteFridayFixtureToEp54(makeFriFixture(t))
  assert.throws(
    () => buildFri(fixture, () => { throw new Error('不該被呼叫') }),
    /EP54 起 Friday brief 必須綁 selection validation report：缺 ep54\/selection-validation-report\.json/u,
  )
})

test('EP54 起 Friday 有 report 就綁進 required_inputs 與研究章節', (t) => {
  const fixture = promoteFridayFixtureToEp54(makeFriFixture(t))
  const reportPath = writeSelectionValidationReport(fixture)
  const brief = buildFri(fixture, stubVerifier(['ep54/biaotai-scan.json']))
  const byRole = new Map(brief.required_inputs.map((receipt) => [receipt.role, receipt]))
  assert.equal(byRole.get('selection_validation_report').path, reportPath)
  assert.equal(byRole.has('selection_validation_source_1'), false)
  assert.equal(brief.required_inputs.some(x => x.path === 'ep54/biaotai-scan.json'), false)
  assert.equal(brief.input_dispositions.biaotai_scan.consumable, false)
  assert.ok(brief.task.required_sections.some((section) => section.includes('selection validation report')))
})

// ---- 週三供料要看得到 25 週課表、當週課題與估值原件 ----

test('Wed research brief 綁課表／課綱／估值，並把當週課題與停用格寫進 required_sections', (t) => {
  const fixture = makeWedFixture(t)
  const child = run(fixture)
  assert.equal(child.status, 0, `${child.stdout}${child.stderr}`)
  const brief = readBrief(fixture, 'research')
  const byRole = new Map(brief.required_inputs.map((receipt) => [receipt.role, receipt]))
  assert.equal(byRole.get('industry_map_curriculum').path, 'data/industry-map-curriculum.json')
  assert.equal(byRole.get('industry_map_roadmap').path, 'industry-map-roadmap.md')
  assert.equal(byRole.get('industry_valuation').path, '產業地圖/data/valuation.json')

  const sections = brief.task.required_sections.join('\n')
  assert.match(sections, /本週課表安排（air_date 綁定，本週執行對象）：W01／25/u)
  assert.match(sections, /用途 first_pass/u)
  assert.match(sections, /預設打開 2317/u)
  // 停用格逐家點名，不得被摘要掉；整家停用要帶原因。
  assert.match(sections, /整家停用：6669 緯穎（corporate-action-basis-unverified：減資基準待查。）/u)
  // 公司層 ready 不代表三把尺都可讀：2317 的 PS 停用要逐尺點名，且不得因此當整家沒資料。
  assert.match(sections, /逐家逐尺可讀狀態：2317 鴻海：PE／PB。/u)
  assert.match(sections, /2317 鴻海 PS：share-count-disagreement（股數口徑待對帳，P\/S 暫不畫位置。）/u)
  assert.doesNotMatch(sections, /本週範圍內每一家的 PE／PB／PS 都可讀/u)
  // 課表是選題命令，但要交代它排在這個月的依據；依據不足要回報課表待修。這幾句要在供料裡，不靠 Cowork 自己記得。
  assert.match(sections, /這一格是課表排定的本週題目，同時提供科普素材與可讀估值格/u)
  assert.match(sections, /要講明它為什麼排在這個月、現在關注它的催化與相對理由/u)
  assert.match(sections, /依據不足就寫課表待修與缺什麼/u)
  assert.match(sections, /不得在口播念成課程進度，也不得只用「本月排這段」代替理由/u)
  // 已退役的舊上游指令不得從凍結 brief 或舊稿被複製回 generator。
  for (const retired of ['課表是教學排程', '不是買賣時刻表', '換教材不等於換股']) {
    assert.doesNotMatch(sections, new RegExp(retired, 'u'), `已退役原句不得再注入：${retired}`)
  }
  // 已錄進度只認 published actual transcript。
  assert.match(sections, /已錄進度只認 published actual transcript/u)
  // 本專案沒有具名共識 EPS，所以不得寫「利多已反映幾成」。
  assert.match(sections, /不得寫「利多已反映幾成」/u)
  assert.equal(brief.output_contract.required_sections.join('\n'), sections)
  assert.match(sections, /連續追蹤必須具名回收：延續哪次判斷、這週新增什麼、原理由是否仍成立/u)
  assert.match(sections, /沒有每月固定新增兩三檔、分散兩三族群或月底換股/u)
  assert.match(sections, /60交易日是研究成效觀察窗，不是最低持股期限/u)
})

// 定位修正的兩個 consumer：research 走 task／output_contract 的 required_sections，
// writing 的 required_sections 是三段固定單元，所以新語意只能從 guardrails.source_policy 進去。
// 這支測試讀的是實際 build 出來的 payload，不是 generator 原始碼——source grep 不算 consumer 證據。
test('當季優先序與進退條件同時進 research 與 writing consumer，退役原句兩邊都不得復活', (t) => {
  const fixture = makeCodeFirstWedFixture(t)
  // 用真實方法檔跑 consumer，避免 fixture 與 generator 一起保留舊標題而假綠。
  writeText(path.join(fixture.root, 'editorial-method.md'), fs.readFileSync(path.join(import.meta.dirname, '../editorial-method.md'), 'utf8'))
  const briefs = {}
  for (const phase of ['research', 'writing']) {
    const brief = buildCoworkBrief({ podcastDir: fixture.root, episodeArg: 'ep53', phase })
    const policy = brief.guardrails.source_policy.find((text) => text.startsWith('產業地圖服務當季波段：'))
    assert.ok(policy, `${phase} 的 source_policy 少了當季優先序`)
    assert.match(policy, /月份課表是依產業機會研究排定的執行順序，本週照課表講這一段/u)
    assert.match(policy, /並講明它排在這個月的催化、價格與相對理由/u)
    // 課表優先，但月份自己不算證據：缺依據要回報課表待修，不倒找理由，也不追短線漲幅換題。
    assert.match(policy, /課表要服務機會，月份本身不是證據——依據不足先指出課表哪一格待修、缺什麼證據/u)
    assert.match(policy, /不替既定課題倒找理由，也不追三日漲幅即興換題/u)
    assert.match(policy, /課表與本週題目由 Code 排定：要改題一律回報 Code，由 Code 更新未播課綱與供料後才重寫，Cowork 不自行改課表、不換題，原料不足也不得繞過課表/u)
    assert.match(policy, /延續追蹤、研究機會與本人實際成交分清楚，未持有者不得稱續抱/u)
    assert.match(policy, /資料缺口與停用估值格逐家逐尺記在研究包／內部附錄/u)
    assert.match(policy, /公開正文只講有證據的判斷與條件，不逐家宣告查不到，也不念內部禁說清單/u)
    // 退役的是整個 brief，不只是 required_sections：凍結原料或舊稿都不得把它複製回 generator。
    const payload = JSON.stringify(brief)
    for (const retired of ['課表是教學排程', '不是買賣時刻表', '換教材不等於換股']) {
      assert.equal(payload.includes(retired), false, `${phase} brief 仍帶已退役原句：${retired}`)
    }
    briefs[phase] = brief
  }

  const sections = briefs.research.task.required_sections
  assert.deepEqual(sections, briefs.research.output_contract.required_sections)
  const joined = sections.join('\n')
  assert.match(joined, /本週研究優先序（依月份課表執行，不由本週漲幅即興換題）/u)
  assert.match(joined, /先回收原主線在這一週的新證據，明說維持／升級／降級／撤回/u)
  assert.match(joined, /再講明課表把這一段排在這個月的依據——催化、現在價格與期待的關係/u)
  assert.match(joined, /相對其他候補、同層競爭與現金的理由/u)
  // 排課方便不是布局理由：教學銜接與財報窗單獨都不算，缺依據就報課表待修。
  assert.match(joined, /教學容易銜接或該月有財報都只是排課方便，單獨不足以證成布局時間/u)
  assert.match(joined, /依據不足就直接寫「這一格課表待修、缺哪一項證據」/u)
  assert.match(joined, /不得替既定課題倒找理由，也不得把月份本身當成證據/u)
  assert.match(joined, /課表與本週題目由 Code 排定：要改本週題目一律回報 Code，由 Code 更新未播課綱與供料後才重寫，Cowork 不自行改課表、不換題，原料不足也不得繞過課表/u)
  assert.match(joined, /現在這個價格對它的期待是什麼/u)
  assert.match(joined, /什麼證據出現算開始兌現、什麼出現會降級或撤回，以及各自可驗的窗口/u)
  // 持倉與研究仍要分清，但不是「本人一律不得出現在這一段」的一刀切人稱禁令。
  assert.match(joined, /研究中的假設位置與本人已執行的成交分開寫，未持有者不得稱續抱/u)
  // 預排教材的 air_date 機械綁定保留：格號、標籤、用途、首講／回訪都還在。
  assert.match(joined, /本週課表安排（air_date 綁定，本週執行對象）：W01／25 · AI 伺服器（1\/1）/u)
  assert.match(joined, /用途 first_pass · 本鏈首講，仍須回收前集原觀察/u)
  assert.match(joined, /研究包／內部附錄須逐家逐尺記錄停用格/u)
  assert.match(joined, /本週資料缺口（課表原文，不要求口播）/u)

  // writing 的 required_sections 只有三段固定單元；新語意不從這裡進，也不得偷偷擠進來。
  assert.equal(briefs.writing.output_contract.required_sections.length, 3)
  const writingPolicy = briefs.writing.guardrails.source_policy.join('\n')
  assert.match(writingPolicy, /每週具名回收延續的判斷與新證據/u)
  assert.match(writingPolicy, /沒有每月固定買兩三股的配置/u)
  assert.match(writingPolicy, /60交易日是觀察窗，不是最低持股期限/u)
  assert.equal(
    briefs.writing.output_contract.required_sections.some((section) => section.includes('本週研究優先序')),
    false,
  )
})

test('公司 ready、單尺停用：PE 停用與 PS 停用都要逐尺點名，不是只認得其中一種', (t) => {
  const fixture = makeWedFixture(t)
  const valuationPath = path.join(fixture.root, '產業地圖/data/valuation.json')
  const valuation = JSON.parse(fs.readFileSync(valuationPath, 'utf8'))
  // 真資料裡 3363 上詮就是這個形狀：company.status=ready，PE 因為參考期虧損而停用。
  valuation.companies.push({
    ticker: '3363',
    name: '上詮',
    chains: ['ai-server'],
    status: 'ready',
    pending_reason: null,
    metrics: {
      PE: { status: 'non-positive-reference-earnings', current: null, pending_reason: '官方財報參考期每股盈餘非正值。' },
      PB: { status: 'ready', current: 3.1 },
      PS: { status: 'ready', current: 2.4 },
    },
  })
  writeJson(valuationPath, valuation)
  const curriculumPath = path.join(fixture.root, 'data/industry-map-curriculum.json')
  const doc = JSON.parse(fs.readFileSync(curriculumPath, 'utf8'))
  doc.weeks[0].valuation_gap = '緯穎 6669 三尺全停。'
  writeJson(curriculumPath, doc)

  const child = run(fixture)
  assert.equal(child.status, 0, `${child.stdout}${child.stderr}`)
  const sections = readBrief(fixture, 'research').task.required_sections.join('\n')
  assert.match(sections, /3363 上詮：PB／PS。/u)
  assert.match(sections, /3363 上詮 PE：non-positive-reference-earnings（官方財報參考期每股盈餘非正值。）/u)
  // 停用一把尺不等於整家沒資料：3363 不能出現在整家停用那一段。
  assert.doesNotMatch(sections, /整家停用：[^。]*3363/u)
})

test('metrics 整個缺也是缺口：不得因為原件沒有那個 key 就少檢查一格', (t) => {
  const fixture = makeWedFixture(t)
  const valuationPath = path.join(fixture.root, '產業地圖/data/valuation.json')
  const valuation = JSON.parse(fs.readFileSync(valuationPath, 'utf8'))
  valuation.companies = valuation.companies.map((company) => (
    company.ticker === '2317' ? { ...company, metrics: {} } : company
  ))
  writeJson(valuationPath, valuation)
  const child = run(fixture)
  assert.equal(child.status, 0, `${child.stdout}${child.stderr}`)
  const sections = readBrief(fixture, 'research').task.required_sections.join('\n')
  assert.match(sections, /2317 鴻海：三把尺都不可讀/u)
  for (const ruler of ['PE', 'PB', 'PS']) {
    assert.match(sections, new RegExp(`2317 鴻海 ${ruler}：missing（原件沒有這把尺的紀錄）`, 'u'))
  }
})

test('roadmap 散文與機械課表逐格漂移時，brief 直接紅：消費端跑的是完整檢查', (t) => {
  const fixture = makeWedFixture(t)
  const roadmapPath = path.join(fixture.root, 'industry-map-roadmap.md')
  const original = fs.readFileSync(roadmapPath, 'utf8')
  assert.equal(run(fixture).status, 0)

  // 只改散文那一份的一格：JSON 沒動，形狀檢查全綠，但兩份已經對不上。
  fs.writeFileSync(roadmapPath, original.replace('AI 伺服器（1/1）', 'AI 伺服器（改過的標題）'))
  const child = run(fixture)
  assert.equal(child.status, 1, child.stdout)
  assert.match(child.stderr, /industry-map-roadmap\.md 一覽表 W01 與 data\/industry-map-curriculum\.json 不一致/u)
})

test('真實供料讀檔：跨鏈週分開本週與歷來，深化週不把空範圍說成全部可讀', (t) => {
  const { root } = makeWedFixture(t)
  const curriculumPath = path.join(root, 'data/industry-map-curriculum.json')
  const valuation = JSON.parse(fs.readFileSync(path.join(root, '產業地圖/data/valuation.json')))
  const season = JSON.parse(fs.readFileSync(curriculumPath))
  Object.assign(season.weeks[1], { purpose: 'cross_chain', revisit_of: 'W01' })
  Object.assign(season.weeks[2], {
    chain_id: null, purpose: 'cross_chain', revisit_of: 'W02',
    valuation_focus: null, valuation_scope: [], valuation_gap: '深化既有判斷，沒有新增比較格。',
  })
  writeSeason(root, { companies: valuation.companies, weeks: season.weeks })
  const receipt = (role, file) => ({ role, path: file, sha256: sha256File(path.join(root, file)) })
  for (const [index, own, historical, ready] of [
    [1, ['optical-interconnect'], ['ai-server'], ['3081']],
    [2, [], ['optical-interconnect', 'ai-server'], []],
  ]) {
    const week = season.weeks[index]
    writeJson(path.join(root, 'data/industry-map-series-state.json'), {
      schema_version: 'industry-map-series/v1',
      episodes: [{ episode: 'ep51', air_date: week.air_date, chain_id: null,
        purpose: 'cross_chain', stage: 'prepared', chain_ref: null }],
    })
    const inputs = resolveIndustryInputs(root, 'ep51', week.air_date, receipt)
    assert.deepEqual(inputs.valuationSummary.scope, own)
    assert.deepEqual(inputs.valuationSummary.history_scope, historical)
    assert.deepEqual(inputs.valuationSummary.ready, ready)
    assert.ok(inputs.valuationSummary.history_companies.some(s => s.startsWith('2317 鴻海：') && s.includes('PS=share-count-disagreement')))
    assert.equal(inputs.valuationSummary.history_companies.some(s => s.startsWith('3081 ')), index === 2)
    assert.deepEqual(inputs.valuationSummary.metric_gaps, [])
    assert.deepEqual(inputs.valuationSummary.unavailable, [])
  }
})

test('支線週（無 chain 檔）照樣供料：不綁 industry_chain，估值改綁該支線三家', (t) => {
  const fixture = makeWedFixture(t)
  const root = fixture.root
  // 把本集這一格改成課表的支線週：沒有 reviewed chain 檔，估值換成該支線。
  writeIndustryCurriculum(root, {
    chain_id: null,
    topic_id: 'optical-interconnect',
    topic_label: '光通訊／矽光子（支線 1/1）',
    purpose: 'practicum',
    valuation_focus: '3081',
    valuation_scope: ['optical-interconnect'],
    valuation_gap: '本支線沒有 chain 檔、沒有同層席位、沒有財務時鐘。',
  })
  const statePath = path.join(root, 'data/industry-map-series-state.json')
  const state = JSON.parse(fs.readFileSync(statePath, 'utf8'))
  state.episodes[0].chain_id = null
  state.episodes[0].purpose = 'practicum'
  state.episodes[0].chain_ref = null
  writeJson(statePath, state)

  const child = run(fixture)
  assert.equal(child.status, 0, `${child.stdout}${child.stderr}`)
  const brief = readBrief(fixture, 'research')
  const roles = brief.required_inputs.map((receipt) => receipt.role)
  assert.equal(roles.includes('industry_chain'), false)
  assert.ok(roles.includes('industry_map_curriculum'))
  assert.ok(roles.includes('industry_valuation'))
  const sections = brief.task.required_sections.join('\n')
  assert.match(sections, /本週課表安排（air_date 綁定，本週執行對象）：W01／25/u)
  assert.match(sections, /光通訊／矽光子（支線 1\/1）/u)
  assert.match(sections, /預設打開 3081/u)
  assert.match(sections, /本支線沒有 chain 檔、沒有同層席位、沒有財務時鐘。/u)
})

test('支線週的 state 還留著 chain_ref 就 fail closed，不得借別條鏈的教材頂替', (t) => {
  const fixture = makeWedFixture(t)
  writeIndustryCurriculum(fixture.root, {
    chain_id: null,
    topic_id: 'optical-interconnect',
    topic_label: '光通訊／矽光子（支線 1/1）',
    purpose: 'practicum',
    valuation_focus: '3081',
    valuation_scope: ['optical-interconnect'],
    valuation_gap: '本支線沒有 chain 檔。',
  })
  const statePath = path.join(fixture.root, 'data/industry-map-series-state.json')
  const state = JSON.parse(fs.readFileSync(statePath, 'utf8'))
  state.episodes[0].chain_id = null
  state.episodes[0].purpose = 'practicum'
  writeJson(statePath, state)
  const child = run(fixture)
  assert.equal(child.status, 1)
  assert.match(child.stderr, /chain_ref 必須是 null：課表 W01 沒有 reviewed chain 檔/u)
})

test('課表缺檔、缺這一週或與 state 不符時，brief 一律 fail closed 不產出', (t) => {
  const fixture = makeWedFixture(t)
  const root = fixture.root
  const curriculumPath = path.join(root, 'data/industry-map-curriculum.json')
  const original = fs.readFileSync(curriculumPath, 'utf8')

  fs.rmSync(curriculumPath)
  let child = run(fixture)
  assert.equal(child.status, 1)
  assert.match(child.stderr, /industry_map_curriculum 無法讀取/u)
  assert.equal(fs.existsSync(path.join(root, 'ep51/cowork/brief.research.json')), false)

  const doc = JSON.parse(original)
  doc.weeks = doc.weeks.filter((week) => week.air_date !== '2026-09-09')
  writeJson(curriculumPath, doc)
  child = run(fixture)
  assert.equal(child.status, 1)
  // 少一週先被完整檢查擋下（25 週、連續週三）；這正是「消費端跑完整檢查」該有的行為。
  assert.match(child.stderr, /weeks 必須是 25 週，收到 24/u)

  const drifted = JSON.parse(original)
  drifted.weeks[0].chain_id = 'hbm'
  writeJson(curriculumPath, drifted)
  child = run(fixture)
  assert.equal(child.status, 1)
  assert.match(child.stderr, /chain_id=ai-server 與課表 W01 的 hbm 不符/u)

  fs.writeFileSync(curriculumPath, original)
  fs.rmSync(path.join(root, 'industry-map-roadmap.md'))
  child = run(fixture)
  assert.equal(child.status, 1)
  assert.match(child.stderr, /industry-map-roadmap\.md/u)
})

test('課表宣告估值原件沒有的支線標籤時，brief fail closed', (t) => {
  const fixture = makeWedFixture(t)
  const curriculumPath = path.join(fixture.root, 'data/industry-map-curriculum.json')
  const doc = JSON.parse(fs.readFileSync(curriculumPath, 'utf8'))
  doc.weeks[0].valuation_scope = ['no-such-branch']
  writeJson(curriculumPath, doc)
  const child = run(fixture)
  assert.equal(child.status, 1)
  assert.match(child.stderr, /沒有的標籤：no-such-branch/u)
})

test('週五路徑不受課表接線影響：不綁課表／課綱／估值，也不加課題 section', (t) => {
  const fixture = makeFriFixture(t)
  const child = run(fixture)
  assert.equal(child.status, 0, `${child.stdout}${child.stderr}`)
  const brief = readBrief(fixture, 'research')
  const roles = brief.required_inputs.map((receipt) => receipt.role)
  for (const role of ['industry_map_curriculum', 'industry_map_roadmap', 'industry_valuation', 'industry_series_state']) {
    assert.equal(roles.includes(role), false, `friday 不該綁 ${role}`)
  }
  const sections = brief.task.required_sections.join('\n')
  assert.doesNotMatch(sections, /本週課表安排（air_date 綁定，本週執行對象）/u)
  assert.doesNotMatch(sections, /本週研究優先序（由當季證據決定/u)
  // 課表沒綁的檔期不得拿到課表專屬的選題政策，否則這條政策等於無條件常數。
  assert.equal(brief.guardrails.source_policy.some((text) => text.startsWith('產業地圖服務當季波段：')), false)
  assert.doesNotMatch(sections, /估值三把尺（本週固定段）/u)
})

test('未來週不得進供料：required_inputs 只有本集與 canonical，沒有其他週的 artifact', (t) => {
  const fixture = makeWedFixture(t)
  assert.equal(run(fixture).status, 0)
  const brief = readBrief(fixture, 'research')
  // 只有 prior_actual_transcript 這一個 role 允許指向別集（而且只能是**更早**已播出的那一集）。
  for (const receipt of brief.required_inputs) {
    const other = /^ep(\d+)\//u.exec(receipt.path)
    if (!other || other[1] === '51') continue
    assert.equal(receipt.role, 'prior_actual_transcript', `不得綁別集 artifact：${receipt.role} ${receipt.path}`)
    assert.ok(Number(other[1]) < 51, `prior transcript 只能是更早的集：${receipt.path}`)
  }
  // 課表本身只有教學欄位；供料裡不得出現任何未來週的行情或價格檔。
  const curriculum = JSON.parse(fs.readFileSync(path.join(fixture.root, 'data/industry-map-curriculum.json'), 'utf8'))
  for (const week of curriculum.weeks) {
    assert.deepEqual(
      Object.keys(week).filter((key) => /price|close|quote|market_pack|momentum/u.test(key)),
      [],
      `課表不得帶行情欄位：W${week.week}`,
    )
  }
})

// ---- portable consumer：Cowork VM 只掛 podcast 一個資料夾 ----
// 2026-09-09 EP53 真 Cowork 在 VM 跑 research check 撞到 `../../podcast/tracking-universe.md` ENOENT：
// producer（Mac research prepare）驗 canonical 綁 snapshot；consumer（VM 的 research check、writing prepare／check）
// 只驗 folder-local snapshot，不讀掛載外、不重建、不改寫。下面用真 CLI 在同一個掛載形狀走完三段。

const BRIEF_CHECKER = path.join(import.meta.dirname, 'check-cowork-brief.mjs')
const HANDOFF = path.join(import.meta.dirname, 'run-cowork-handoff.mjs')
const VALID_WRITING_SCRIPT = '## 第一段 大盤週報\n市場。\n## 第二段 追蹤清單與每週對帳單\n研究。\n## 第三段 持倉動作\n動作。'
const VALID_TITLE = '## 推薦標題\nEP.53｜封裝的下一關\n## 節目描述\n營收跟得上期待嗎？'

function stagedResearchMarkdown(brief) {
  return [
    `# ${brief.episode.toUpperCase()} Cowork 研究包`,
    '',
    ...brief.output_contract.required_sections.flatMap((section) => [`## ${section}`, '', `${section} 的研究內容。`, '']),
  ].join('\n')
}

function fileState(file) {
  const stats = fs.statSync(file, { bigint: true })
  return { size: stats.size, mtimeNs: stats.mtimeNs, sha256: sha256File(file) }
}

// 只重算 bytes／sha256、不碰頂層 metadata：證明 frontmatter gate 獨立於 sha gate。
function resignSnapshot(snapshot) {
  const bytes = Buffer.from(snapshot.markdown, 'utf8')
  snapshot.source.bytes = bytes.length
  snapshot.source.sha256 = crypto.createHash('sha256').update(bytes).digest('hex')
}

// 把 fixture 的 podcast 目錄搬成 Cowork VM 的掛載形狀：<vm>/mnt/podcast，上面沒有 docs/、沒有 ../../podcast/。
// 不是「刪一個檔」，是整個上層都不存在。tools/ 在真 VM 也在掛載內，fixture 只放 episode-types.json，
// 所以把 handoff 會 spawn 的 entry tool 用 symlink 接上真檔（Node ESM 以 realpath 載入，相對 import 仍解析到
// 真 tools/，被測的是真 code，不是 stub）。
function mountLikeCoworkVm(t, fixture) {
  const vm = fs.mkdtempSync(path.join(os.tmpdir(), 'cowork-vm-'))
  t.after(() => fs.rmSync(vm, { recursive: true, force: true }))
  const mounted = path.join(vm, 'mnt', 'podcast')
  fs.mkdirSync(path.dirname(mounted), { recursive: true })
  const workspace = path.resolve(fixture.root, '../../..')
  fs.renameSync(fixture.root, mounted)
  fs.rmSync(workspace, { recursive: true, force: true })
  assert.equal(fs.existsSync(path.resolve(mounted, '../../podcast/tracking-universe.md')), false)
  assert.equal(fs.existsSync(path.resolve(mounted, '..', '..')), true)
  assert.deepEqual(fs.readdirSync(path.resolve(mounted, '..', '..')), ['mnt'])
  for (const tool of ['check-cowork-staged.mjs', 'build-cowork-brief.mjs', 'sync-tracking-universe.mjs']) {
    fs.symlinkSync(path.join(import.meta.dirname, tool), path.join(mounted, 'tools', tool))
  }
  return { ...fixture, root: mounted }
}

function handoff(fixture, phase, mode) {
  return spawnSync(process.execPath, [
    HANDOFF, '--episode', fixture.episodeArg, '--phase', phase, '--mode', mode, '--podcast-dir', fixture.root,
  ], { encoding: 'utf8' })
}

function checkBriefCli(fixture, phase) {
  return spawnSync(process.execPath, [
    BRIEF_CHECKER, '--episode', fixture.episodeArg, '--phase', phase, '--check', '--podcast-dir', fixture.root,
  ], { encoding: 'utf8' })
}

function syncCli(fixture, mode) {
  return spawnSync(process.execPath, [TRACKING_SYNC, mode, '--podcast-dir', fixture.root], { encoding: 'utf8' })
}

test('portable consumer：Mac producer 綁 canonical 後，VM 掛載形狀用真 CLI 走完 research check → writing prepare → writing check，不改 snapshot／research brief', (t) => {
  const mac = makeCodeFirstWedFixture(t)
  const produced = run(mac)
  assert.equal(produced.status, 0, `${produced.stdout}${produced.stderr}`)
  assert.match(produced.stdout, /COWORK_BRIEF_WRITTEN ep53 phase=research/u)
  const research = readBrief(mac, 'research')
  const tracking = research.required_inputs.find((receipt) => receipt.role === 'tracking_universe_snapshot')
  assert.equal(tracking.path, 'data/cowork/tracking-universe.snapshot.json')
  writeText(path.join(mac.root, research.output_contract.staged_path), stagedResearchMarkdown(research))
  const snapshotBefore = fileState(path.join(mac.root, tracking.path))
  assert.equal(snapshotBefore.sha256, tracking.sha256)
  const researchBriefBefore = fileState(path.join(mac.root, 'ep53/cowork/brief.research.json'))

  const vm = mountLikeCoworkVm(t, mac)
  const snapshotFile = path.join(vm.root, tracking.path)
  const researchBriefFile = path.join(vm.root, 'ep53/cowork/brief.research.json')

  const researchCheck = checkBriefCli(vm, 'research')
  assert.equal(researchCheck.status, 0, `${researchCheck.stdout}${researchCheck.stderr}`)
  assert.match(researchCheck.stdout, /^COWORK_BRIEF_PASS ep53 phase=research inputs=\d+ path=ep53\/cowork\/brief\.research\.json$/mu)
  const researchStaged = handoff(vm, 'research', 'check')
  assert.equal(researchStaged.status, 0, `${researchStaged.stdout}${researchStaged.stderr}`)
  assert.match(researchStaged.stdout, /COWORK_STAGED_PASS ep53 phase=research/u)
  assert.match(researchStaged.stdout, /COWORK_HANDOFF_CHECK_PASS ep53 phase=research steps=1/u)

  const writingPrepare = handoff(vm, 'writing', 'prepare')
  assert.equal(writingPrepare.status, 0, `${writingPrepare.stdout}${writingPrepare.stderr}`)
  assert.match(writingPrepare.stdout, /COWORK_STAGED_PASS ep53 phase=research/u)
  assert.match(writingPrepare.stdout, /COWORK_BRIEF_WRITTEN ep53 phase=writing/u)
  assert.match(writingPrepare.stdout, /COWORK_HANDOFF_PREPARE_PASS ep53 phase=writing steps=2/u)
  const writing = readBrief(vm, 'writing')
  assert.equal(writing.required_inputs.find((receipt) => receipt.role === 'tracking_universe_snapshot').sha256, tracking.sha256)

  writeText(path.join(vm.root, writing.output_contract.staged_path), VALID_WRITING_SCRIPT)
  writeText(path.join(vm.root, writing.output_contract.title_and_description_path), VALID_TITLE)
  const writingCheck = handoff(vm, 'writing', 'check')
  assert.equal(writingCheck.status, 0, `${writingCheck.stdout}${writingCheck.stderr}`)
  assert.match(writingCheck.stdout, /COWORK_HANDOFF_CHECK_PASS ep53 phase=writing steps=1/u)

  // consumer 三段沒碰 snapshot 與 research brief：bytes、mtime、目錄內容一個都沒變
  assert.deepEqual(fileState(snapshotFile), snapshotBefore)
  assert.deepEqual(fileState(researchBriefFile), researchBriefBefore)
  assert.deepEqual(fs.readdirSync(path.dirname(snapshotFile)), ['tracking-universe.snapshot.json'])

  // producer 入口在同一形狀仍紅：canonical 缺就是缺，不因 consumer 可過而放寬；失敗也不動既有檔
  const producerCheck = syncCli(vm, '--check')
  assert.equal(producerCheck.status, 1)
  assert.match(producerCheck.stderr, /TRACKING_UNIVERSE_SNAPSHOT_BLOCKED tracking universe canonical source 缺檔/u)
  assert.equal(syncCli(vm, '--write').status, 1)
  const producerBrief = run(vm)
  assert.equal(producerBrief.status, 1)
  assert.match(producerBrief.stderr, /COWORK_BRIEF_BLOCKED TRACKING_UNIVERSE_SNAPSHOT_BLOCKED tracking universe canonical source 缺檔/u)
  assert.deepEqual(fileState(snapshotFile), snapshotBefore)
  assert.deepEqual(fileState(researchBriefFile), researchBriefBefore)
})

const VM_SNAPSHOT_MUTATIONS = [
  ['markdown 尾端追加（bytes 對不上）', (s) => { s.markdown += '\nDRIFT\n' }, /TRACKING_UNIVERSE_SNAPSHOT_BLOCKED tracking universe snapshot source\.bytes 與 markdown 不符/u],
  ['markdown 同長度改字（sha 對不上）', (s) => { s.markdown = s.markdown.replace('Tracking', 'Trucking') }, /TRACKING_UNIVERSE_SNAPSHOT_BLOCKED tracking universe snapshot source\.sha256 與 markdown 不符/u],
  ['frontmatter 改版本並重簽 sha／bytes，頂層 metadata 未跟', (s) => {
    s.markdown = s.markdown.replace('universe_version: 2026-07-27.002', 'universe_version: 2026-09-09.001')
    resignSnapshot(s)
  }, /TRACKING_UNIVERSE_SNAPSHOT_BLOCKED tracking universe snapshot universe_version 與 markdown frontmatter 不符/u],
]

test('新版真 consumer：產料→VM 全稿自審→修改失效→重審；編輯回饋變更不使 raw 過期', t => {
  // Synthetic EP55 on a fixture date: tests code wiring, never predicts future markets.
  const mac = makeCodeFirstWedFixture(t, 55)
  writeText(path.join(mac.root, 'ep50/cowork/review.md'), '前集編輯教訓：新主題要重整整章，下一次檢查開場與答案。')
  assert.equal(run(mac).status, 0)
  const research = readBrief(mac, 'research')
  assert.equal(research.required_inputs.some(input => input.role === 'prior_editorial_review'), false)
  assert.ok(research.guardrails.source_policy.some(item => item.includes('ep50/cowork/review.md')))
  assert.ok(research.guardrails.source_policy.some(item => item.includes('整稿')))
  writeText(path.join(mac.root, research.output_contract.staged_path), stagedResearchMarkdown(research))
  const vm = mountLikeCoworkVm(t, mac)
  const options = { podcastDir: vm.root, episodeArg: 'ep55', now: new Date('2026-09-09T13:00:00Z') }
  const researchBefore = fileState(path.join(vm.root, 'ep55/cowork/brief.research.json'))
  assert.equal(inspectCoworkHandoff(options).state, 'WRITING_PREPARE_REQUIRED')
  const prepared = handoff(vm, 'writing', 'prepare')
  assert.equal(prepared.status, 0, prepared.stderr)
  assert.equal(inspectCoworkHandoff(options).state, 'WRITING_REQUIRED')
  const scriptFile = path.join(vm.root, 'ep55/cowork/staged/broadcast-script.md')
  const titleFile = path.join(vm.root, 'ep55/cowork/staged/title-and-description.md')
  writeText(scriptFile, VALID_WRITING_SCRIPT)
  writeText(titleFile, VALID_TITLE.replaceAll('EP.53', 'EP.55'))
  const noReview = handoff(vm, 'writing', 'check')
  assert.notEqual(noReview.status, 0)
  assert.equal(inspectCoworkHandoff(options).state, 'WRITING_REVIEW_REQUIRED')
  const reviewFile = path.join(vm.root, 'ep55/cowork/review.md')
  function writeReview() {
    const script = fs.readFileSync(scriptFile, 'utf8')
    const anchor = script.split('\n').find(line => line.trim() && !line.startsWith('#'))
    const review = {
      schema_version: 'cowork-self-review/1', episode: 'ep55', reviewed_at: new Date().toISOString(),
      sources: {
        research: { sha256: sha256File(path.join(vm.root, 'ep55/cowork/staged/research-pack.md')) },
        script: { sha256: sha256File(scriptFile) }, title: { sha256: sha256File(titleFile) },
      },
      answers: Object.fromEntries(['promise', 'sequence', 'listener', 'delivery'].map(key => [key, { answer: 'fixture 只驗收據存在，不代表內容語意合格', anchor }])),
      lessons: { applied: [], next_check: 'fixture 不冒充真實採用教訓；下次以實稿與實錄驗證。' },
      blocking_findings: [],
    }
    writeText(reviewFile, `工程 fixture，不是 Cowork 自主交付。\n\n\`\`\`cowork-self-review\n${JSON.stringify(review)}\n\`\`\``)
  }
  writeReview()
  const first = handoff(vm, 'writing', 'check')
  assert.equal(first.status, 0, first.stderr)
  assert.equal(inspectCoworkHandoff(options).state, 'SELF_REVIEWED_DRAFT')
  fs.appendFileSync(scriptFile, '\n新增一段後，必須重新通讀。\n')
  assert.notEqual(handoff(vm, 'writing', 'check').status, 0)
  assert.equal(inspectCoworkHandoff(options).state, 'WRITING_REVIEW_REQUIRED')
  writeReview()
  assert.equal(handoff(vm, 'writing', 'check').status, 0)
  assert.equal(inspectCoworkHandoff(options).state, 'SELF_REVIEWED_DRAFT')
  assert.deepEqual(fileState(path.join(vm.root, 'ep55/cowork/brief.research.json')), researchBefore)
  fs.appendFileSync(path.join(vm.root, 'ep50/cowork/review.md'), '\n前集晚到的 Notion 回執不改本集凍結原料。')
  assert.equal(inspectCoworkHandoff(options).state, 'SELF_REVIEWED_DRAFT')
  assert.equal(handoff(vm, 'writing', 'check').status, 0)
  const recordedPath = path.join(vm.root, 'ep55/recording-binding.json')
  // 真 writing runner：即使重新簽過自審，公開稿的明文口吻錯誤仍必須讓 gate 紅。
  // 驗的是實際 consumer 路徑，不只測 analyzer helper。
  const cleanScript = fs.readFileSync(scriptFile, 'utf8')
  fs.appendFileSync(scriptFile, '\n那我就要問了，這週——誰先走強？\n')
  writeReview()
  const styleBlocked = handoff(vm, 'writing', 'check')
  assert.notEqual(styleBlocked.status, 0)
  assert.match(styleBlocked.stderr, /style .*\[em-dash\]/u)
  assert.match(styleBlocked.stdout, /COWORK_STYLE_AUDIT/u)
  assert.equal(inspectCoworkHandoff(options).state, 'WRITING_REVIEW_REQUIRED')
  fs.writeFileSync(scriptFile, cleanScript)
  writeReview()
  assert.equal(handoff(vm, 'writing', 'check').status, 0)
  writeJson(recordedPath, { note: 'fixture: any binding preserves manuscript; not an audio validation' })
  assert.equal(inspectCoworkHandoff(options).state, 'RECORDED_PROTECTED')
  writeText(recordedPath, 'malformed recording metadata')
  assert.equal(inspectCoworkHandoff(options).state, 'RECORDING_STATE_BLOCKED')
  fs.unlinkSync(recordedPath)
  fs.symlinkSync(path.join(vm.root, 'missing-recording.json'), recordedPath)
  assert.equal(inspectCoworkHandoff(options).state, 'RECORDING_STATE_BLOCKED')
  fs.unlinkSync(recordedPath)
  const rawInput = research.required_inputs.find(item => item.role === 'editorial_intake')
  fs.appendFileSync(path.join(vm.root, rawInput.path), '\nDRIFT\n')
  assert.equal(inspectCoworkHandoff(options).state, 'INPUT_BLOCKED')
  assert.notEqual(handoff(vm, 'writing', 'check').status, 0)
})

test('portable consumer negative：VM 形狀下 snapshot 被改、換 symlink 或刪除，research check 與 writing prepare 都 BLOCK；還原原 bytes 才回綠', (t) => {
  const mac = makeCodeFirstWedFixture(t)
  assert.equal(run(mac).status, 0)
  const research = readBrief(mac, 'research')
  writeText(path.join(mac.root, research.output_contract.staged_path), stagedResearchMarkdown(research))
  const vm = mountLikeCoworkVm(t, mac)
  const snapshotFile = path.join(vm.root, 'data/cowork/tracking-universe.snapshot.json')
  const writingBrief = path.join(vm.root, 'ep53/cowork/brief.writing.json')
  const original = fs.readFileSync(snapshotFile)
  assert.equal(checkBriefCli(vm, 'research').status, 0)

  const expectBlocked = (label, pattern) => {
    const check = checkBriefCli(vm, 'research')
    assert.equal(check.status, 1, `${label}: ${check.stdout}${check.stderr}`)
    assert.match(check.stderr, pattern, label)
    const prepare = handoff(vm, 'writing', 'prepare')
    assert.equal(prepare.status, 1, `${label}: ${prepare.stdout}${prepare.stderr}`)
    assert.match(prepare.stderr, pattern, label)
    assert.equal(fs.existsSync(writingBrief), false, label)
  }

  for (const [label, mutate, pattern] of VM_SNAPSHOT_MUTATIONS) {
    const snapshot = JSON.parse(original.toString('utf8'))
    mutate(snapshot)
    fs.writeFileSync(snapshotFile, `${JSON.stringify(snapshot, null, 2)}\n`)
    expectBlocked(label, pattern)
    fs.writeFileSync(snapshotFile, original)
    assert.equal(checkBriefCli(vm, 'research').status, 0, label)
  }

  // symlink：內容 byte-for-byte 相同也不收
  const copy = path.join(vm.root, 'data/cowork/tracking-universe.copy.json')
  fs.writeFileSync(copy, original)
  fs.unlinkSync(snapshotFile)
  fs.symlinkSync(copy, snapshotFile)
  expectBlocked('symlink', /TRACKING_UNIVERSE_SNAPSHOT_BLOCKED tracking universe folder-local snapshot 必須是 regular file 且不得為 symlink/u)
  fs.unlinkSync(snapshotFile)
  fs.unlinkSync(copy)

  expectBlocked('missing', /TRACKING_UNIVERSE_SNAPSHOT_BLOCKED tracking universe folder-local snapshot 缺檔/u)
  fs.writeFileSync(snapshotFile, original)
  assert.equal(checkBriefCli(vm, 'research').status, 0)
})

test('trackingUniverseAuthority 只決定讀法不改 payload；非法值 fail closed；checker 預設 bound 不需要 canonical', (t) => {
  const fixture = makeWedFixture(t)
  const options = { podcastDir: fixture.root, episodeArg: fixture.episodeArg, phase: 'research' }
  const canonical = buildCoworkBrief({ ...options, trackingUniverseAuthority: 'canonical' })
  const bound = buildCoworkBrief({ ...options, trackingUniverseAuthority: 'bound' })
  assert.deepEqual(bound, canonical)
  assert.deepEqual(buildCoworkBrief(options), canonical)
  assert.throws(
    () => buildCoworkBrief({ ...options, trackingUniverseAuthority: 'auto' }),
    /trackingUniverseAuthority 必須是 canonical\|bound：auto/u,
  )
  writeCoworkBrief({ podcastDir: fixture.root, brief: canonical })
  fs.rmSync(path.resolve(fixture.root, '../../podcast'), { recursive: true, force: true })
  assert.deepEqual(buildCoworkBrief({ ...options, trackingUniverseAuthority: 'bound' }), canonical)
  // 預設就是 bound：程式化呼叫端沒指定時不得偷讀掛載外
  assert.deepEqual(buildCoworkBrief(options), canonical)
  assert.throws(() => buildCoworkBrief({ ...options, trackingUniverseAuthority: 'canonical' }), /canonical source 缺檔/u)
  assert.deepEqual(checkCoworkBrief(options).errors, [])
})

// 使用者 2026-09-10 裁決：「cowork只負責寫稿跟回報，你跟claude才是將課程做好，
// 每週三的節目要怎麼安排做好，再給cowork」。所以 brief 交出去的角色欄位不能給 Cowork
// 無範圍的選題／重排權。這支讀實際 build 出來的 payload，不 grep generator 原始碼。
test('role boundary：brief 把排課留給 Code，Cowork 只在既定主題內寫稿與回報', (t) => {
  // ep53（codeFirst）與 ep55（EP54 起自主整稿）兩條分支都要守同一條界線。
  for (const episodeNumber of [53, 55]) {
    const fixture = makeCodeFirstWedFixture(t, episodeNumber)
    const episodeArg = `ep${episodeNumber}`
    for (const phase of ['research', 'writing']) {
      const brief = buildCoworkBrief({ podcastDir: fixture.root, episodeArg, phase })
      const payload = JSON.stringify(brief)
      const boundary = brief.task.responsibility_boundary
      assert.equal(brief.task.owner, 'claude-code', `${episodeArg}/${phase} owner 不得再誤標 Cowork 主筆`)

      // 上游：課表／月份機會理由／週三主題由 Code 排定後才交料。EP54 起另驗
      // 本機 Claude Code 主筆、Cowork 唯讀邊界；EP53 是歷史 brief，保留舊分支。
      if (episodeNumber >= 54) {
        assert.match(boundary, /課表、月份機會理由與本週三主題由 Codex＋Claude Code 先排定並隨供料交付/u)
        assert.match(boundary, /本機 Claude Code 在這個已定範圍內自主研究、整稿/u)
        assert.match(boundary, /新證據會動到本週主題或投資主張時回報 Code，不自行排課或換題/u)
        assert.match(boundary, /Cowork 排程只讀回報，不取 guard、不寫 staged／review／inbox/u)
      }
      assert.match(boundary, /Cowork/u)

      // 下游：整稿自主權限定在敘事層；選題與課表不在裡面。
      const finalDraft = brief.guardrails.source_policy.find((text) => text.startsWith('本機 Claude Code 負責最後整稿'))
      if (episodeNumber >= 54) {
        assert.ok(finalDraft, `${episodeArg}/${phase} 少了整稿權限的範圍限定`)
        assert.match(finalDraft, /敘事取捨與章節重排，範圍限於 Code 已排定的本週主題與課表格/u)
        // 一般敘事與定點查證仍自由，這不是把 Cowork 綁成逐句聽令。
        assert.match(finalDraft, /一般敘述順序、素材取捨、定點查證自主決定/u)
        assert.match(finalDraft, /不自行選題、不改課表、不換本週題目/u)
        assert.match(finalDraft, /反證若動到本週主題或投資主張本身，寫進 review\.md 回報 Code/u)
        const shortfall = brief.guardrails.source_policy.find((text) => text.startsWith('來源身份、日期或完整性驗證失敗'))
        assert.ok(shortfall, `${episodeArg}/${phase} 少了證據不足時的處置`)
        assert.match(shortfall, /在本週已定主題內換一個有證據的切角/u)
        assert.match(shortfall, /換的是切角不是題目，改題與改課表仍回報 Code/u)
        // 必要的錯誤回報只留內部：公開稿不寫流程自保。
        assert.match(shortfall, /缺件、課表待修與來源錯誤只寫進 review\.md／研究包內部附錄/u)
        assert.match(shortfall, /公開稿直接講判斷，不念流程自保旁白/u)
      } else {
        assert.equal(finalDraft, undefined, 'ep53 分支不該出現 EP54 起的整稿權限段')
      }

      // 改題與改課表的命令在兩條分支、兩個 phase 都要指名 Code。
      const seasonPolicy = brief.guardrails.source_policy.find((text) => text.startsWith('產業地圖服務當季波段：'))
      assert.ok(seasonPolicy, `${episodeArg}/${phase} 少了當季優先序 policy`)
      assert.match(seasonPolicy, /要改題一律回報 Code，由 Code 更新未播課綱與供料後才重寫/u)
      assert.match(seasonPolicy, /Cowork 不自行改課表、不換題/u)

      // 退役原句：無範圍的選題／重排權、Cowork 主筆與無範圍的自主整稿，
      // 不得從凍結原料或舊稿複製回來。
      for (const retired of [
        '最後整稿的選題、取捨及重排',
        '程式定時供原料；Cowork 自主研究、整稿',
        'Claude Cowork 主筆研究、廣播腳本、節目標題與敘述',
        'Cowork 負責最後整稿的敘事取捨與章節重排',
        '要改題先更新未播課綱與供料再寫稿',
        '要改本週題目必須先更新未播課綱與供料再寫稿',
      ]) {
        assert.equal(payload.includes(retired), false, `${episodeArg}/${phase} 仍帶已退役原句：${retired}`)
      }

      // 保留項：歷史來源、三段 canonical、writer guard 一個都沒被這輪改動拿掉。
      assert.equal(brief.canonical_contract.segment_count, 3)
      assert.equal(brief.canonical_contract.segments.length, 3)
      assert.equal(brief.guardrails.staged_output_only, true)
      assert.equal(brief.guardrails.canonical_write_policy, 'forbidden')
      assert.equal(brief.output_contract.direct_canonical_write, false)
      assert.ok(brief.guardrails.forbidden_paths.length > 0)
      assert.equal(
        brief.guardrails.forbidden_paths.includes(`${episodeArg}/deliverables.json`),
        false,
        '圖卡 manifest 由 card consumer 維護，不應鎖進寫稿 forbidden baseline',
      )
      assert.ok(brief.required_inputs.length > 0)
      assert.ok(brief.guardrails.source_policy.some((text) => text.includes('sha256')))
      assert.ok(brief.guardrails.source_policy.some((text) => text.includes('所有市場日期寫完整西元年與星期')))
      assert.ok(brief.guardrails.obsolete_template_policy.includes('三段 canonical'))
    }
  }
})


// ── EP55 起補綁方法規範原件 ─────────────────────────────────────────────────
// 綁的是「已經被現行 canonical 引用、卻沒有收據」的那批檔。所以正例要逐份對硬碟實算
// path/sha/bytes（不是數 length），負例要每一份各自有缺檔與 SHA drift 兩種紅燈，
// 另外還要證明 EP54 在同一批檔已經存在於樹上的情況下仍然不綁 —— 前向切換沒生效的話，
// 那個測試會是唯一會紅的一支。

function methodFriFixture(t, episodeNumber) {
  const fixture = promoteFridayFixture(makeFriFixture(t), episodeNumber)
  writeSelectionValidationReport(fixture)
  writeText(path.join(fixture.root, fixture.episodeArg, 'cowork/staged/research-pack.md'), 'staged research')
  return fixture
}

function methodBuild(fixture, slot, phase) {
  return buildCoworkBrief({
    podcastDir: fixture.root,
    episodeArg: fixture.episodeArg,
    phase,
    ...(slot === 'fri'
      ? { verifySelectionValidation: stubVerifier([`${fixture.episodeArg}/biaotai-scan.json`]) }
      : {}),
  })
}

function methodFixtures(t, episodeNumber) {
  return [
    { slot: 'wed', fixture: makeCodeFirstWedFixture(t, episodeNumber) },
    { slot: 'fri', fixture: methodFriFixture(t, episodeNumber) },
  ]
}

// Codex R18：週五第二段要對「上一個週五怎麼講」。prior_actual_transcript 是播出日前最近一集已發布的實錄，
// 週五集時多半是週三，所以另有 parent_friday_transcript，由唯一 resolver 找上一個週五再取那一集的實錄。
function parentFridayFixture(t, { ep50Transcript = true } = {}) {
  const fixture = methodFriFixture(t, 62)
  rewriteFixtureJson(fixture, 'episode-registry.json', registry => {
    registry.episodes.ep50 = { episode: 50, air_date: '2026-08-28', weekday: 'fri', slot_type: 'fri',
      previous_published_episode: 'ep49', status: 'published', exception: null }
  })
  // EP61 起前集實錄都要先明文選定：週三 EP51 給前集回看，週五 EP50 給開獎。
  const select = (episode, relative) => selectTranscript({ podcastDir: fixture.root, episode, path: relative,
    sha256: sha256File(path.join(fixture.root, relative)), reason: 'fixture：唯一一份實錄', selectedBy: 'test' })
  select('ep51', 'ep51/EP51.txt')
  if (ep50Transcript) {
    writeText(path.join(fixture.root, 'ep50/ep50-逐字稿.md'), '上週五實錄：3374 兩段式，不追價')
    select('ep50', 'ep50/ep50-逐字稿.md')
  }
  return { ...fixture, select }
}

const freezeResearch = (fixture) => {
  const { root, episodeArg: ep } = fixture
  const boundSha = sha256File(path.join(root, ep, 'cowork/brief.research.json'))
  freezeBoundMethods({ podcastDir: root, episode: ep, briefSha256: boundSha })
  writeJson(path.join(root, ep, 'cowork/source-freeze.json'), {
    schema_version: 'podcast-source-freeze/v1', episode: ep, brief_research_sha256: boundSha,
  })
}

test('EP62 週五 brief：parent_friday_transcript 鎖上一個週五 EP50 的實錄，prior_actual_transcript 仍是最近的週三 EP51', t => {
  const fixture = parentFridayFixture(t)
  const { root, episodeArg: ep } = fixture
  const research = methodBuild(fixture, 'fri', 'research')
  assert.equal(research.required_inputs.find(input => input.role === 'prior_actual_transcript').path, 'ep51/EP51.txt')
  const transcript = path.join(root, 'ep50/ep50-逐字稿.md')
  assert.deepEqual(research.input_dispositions.parent_friday_transcript, {
    role: 'parent_friday_transcript', episode: 'ep50', path: 'ep50/ep50-逐字稿.md', requirement: 'optional',
    state: 'present', producer_lane: 'none', consumable: true,
    sha256: sha256File(transcript), bytes: fs.statSync(transcript).size,
  })
  writeCoworkBrief({ podcastDir: root, brief: research })
  const check = () => checkCoworkBrief({ podcastDir: root, episodeArg: ep, phase: 'research',
    verifySelectionValidation: stubVerifier([`${ep}/biaotai-scan.json`]) })
  const checked = check()
  assert.equal(checked.ok, true, checked.errors.join('\n'))
  // 主筆模型看到的 context：兩個身分各自出現，上週五那一份不是週三。
  const context = authorContext(root, ep, 'research')
  assert.equal(context.contract.input_dispositions.parent_friday_transcript.path, 'ep50/ep50-逐字稿.md')
  assert.equal(context.contract.required_inputs.find(input => input.role === 'prior_actual_transcript').path, 'ep51/EP51.txt')
  // 寫稿階段照真實流程先凍結研究 brief，再重建：上週五實錄的身分與 bytes 不變。
  freezeResearch(fixture)
  const writing = methodBuild(fixture, 'fri', 'writing')
  assert.deepEqual(writing.input_dispositions.parent_friday_transcript, research.input_dispositions.parent_friday_transcript)
  // 鎖的是 bytes：研究凍結後上週五實錄被改，寫稿不重挑、直接擋；研究 brief 的 checker 同樣判紅。
  fs.appendFileSync(transcript, '\n補一句')
  assert.throws(() => methodBuild(fixture, 'fri', 'writing'), /parent_friday_transcript 在研究凍結後被改：ep50\/ep50-逐字稿\.md/u)
  const drifted = check()
  assert.equal(drifted.ok, false)
  assert.match(drifted.errors.join('\n'), /parent_friday_transcript 在研究凍結後被改/u)
})

test('EP62：上週五有實錄候選但沒明文選定就擋並給選定指令；研究凍結時缺件，之後才選定，寫稿仍沿用缺件', t => {
  const fixture = parentFridayFixture(t, { ep50Transcript: false })
  const { root } = fixture
  writeText(path.join(root, 'ep50/ep50-逐字稿.md'), '上週五實錄')
  assert.throws(() => methodBuild(fixture, 'fri', 'research'), error => {
    assert.match(error.message, /parent friday transcript ep50 尚未明文選定/u)
    assert.ok(error.message.includes('select-prior-transcript.mjs ep50 --list'), error.message)
    return true
  })
  fs.rmSync(path.join(root, 'ep50/ep50-逐字稿.md'))
  const research = methodBuild(fixture, 'fri', 'research')
  assert.equal(research.input_dispositions.parent_friday_transcript.reason, 'transcript_missing')
  writeCoworkBrief({ podcastDir: root, brief: research })
  freezeResearch(fixture)
  writeText(path.join(root, 'ep50/ep50-逐字稿.md'), '上週五實錄')
  fixture.select('ep50', 'ep50/ep50-逐字稿.md')
  assert.deepEqual(methodBuild(fixture, 'fri', 'writing').input_dispositions.parent_friday_transcript,
    research.input_dispositions.parent_friday_transcript, '研究後才選定，寫稿不補挑')
})

test('EP62：凍結的研究 brief 沒記 parent_friday_transcript（舊版 brief）就擋，不在寫稿階段補挑', t => {
  const fixture = parentFridayFixture(t)
  const research = methodBuild(fixture, 'fri', 'research')
  delete research.input_dispositions.parent_friday_transcript
  writeCoworkBrief({ podcastDir: fixture.root, brief: research })
  freezeResearch(fixture)
  assert.throws(() => methodBuild(fixture, 'fri', 'writing'), /凍結的研究 brief 沒有 parent_friday_transcript，不在寫稿階段補挑/u)
})

test('EP62：上一個週五沒有實錄或沒發布就照實 absent，不拿週三頂替；開獎母體與 resolver 指不同集就擋', t => {
  const fixture = parentFridayFixture(t, { ep50Transcript: false })
  const { root } = fixture
  assert.deepEqual(methodBuild(fixture, 'fri', 'research').input_dispositions.parent_friday_transcript, {
    role: 'parent_friday_transcript', requirement: 'optional', state: 'absent', consumable: false,
    reason: 'transcript_missing', episode: 'ep50',
  })
  writeText(path.join(root, 'ep50/ep50-逐字稿.md'), '上週五實錄')
  fixture.select('ep50', 'ep50/ep50-逐字稿.md')
  rewriteFixtureJson(fixture, 'episode-registry.json', registry => { registry.episodes.ep50.status = 'in_production' })
  const unpublished = methodBuild(fixture, 'fri', 'research').input_dispositions.parent_friday_transcript
  assert.deepEqual([unpublished.state, unpublished.consumable, unpublished.reason, unpublished.episode],
    ['absent', false, 'prior_friday_not_published', 'ep50'])
  rewriteFixtureJson(fixture, 'episode-registry.json', registry => { registry.episodes.ep50.status = 'published' })
  for (const name of ['published-calls.json', 'frozen-calls.json', 'forecast-contracts.json']) {
    fs.mkdirSync(path.join(root, 'ep49'), { recursive: true })
    fs.copyFileSync(path.join(root, 'ep50', name), path.join(root, 'ep49', name))
  }
  rewriteFixtureJson(fixture, 'ep62/verdicts.computed.json', verdicts => {
    verdicts.parent_population = 'ep49/published-calls.json'
    verdicts.source_contracts = 'ep49/forecast-contracts.json'
  })
  assert.throws(() => methodBuild(fixture, 'fri', 'research'), /上一個週五身分不一致：parent_published_calls=ep49\/published-calls\.json，resolver=ep50/u)
})

test('EP62：resolver 判不出唯一的上一個週五（同一天兩集、沒有更早的週五）時，開獎母體身分無從核對，擋下', t => {
  const fixture = parentFridayFixture(t)
  rewriteFixtureJson(fixture, 'episode-registry.json', registry => {
    registry.episodes.ep49 = { ...registry.episodes.ep50, episode: 49, previous_published_episode: 'ep48' }
  })
  assert.throws(() => methodBuild(fixture, 'fri', 'research'),
    /上一個週五無法唯一判定（prior_friday_ambiguous），parent_published_calls=ep50\/published-calls\.json 的身分無法核對/u)
  rewriteFixtureJson(fixture, 'episode-registry.json', registry => { delete registry.episodes.ep49; delete registry.episodes.ep50 })
  assert.throws(() => methodBuild(fixture, 'fri', 'research'), /上一個週五無法唯一判定（no_prior_friday）/u)
})

test('EP58 已消費 brief 用當集方法快照續做 research/writing，行情來源仍嚴格驗', t => {
  const fixture = methodFriFixture(t, 58)
  const ep = fixture.episodeArg
  const root = fixture.root
  const verifier = stubVerifier([`${ep}/biaotai-scan.json`])
  const options = phase => ({ podcastDir: root, episodeArg: ep, phase, verifySelectionValidation: verifier })
  const research = buildCoworkBrief(options('research'))
  writeCoworkBrief({ podcastDir: root, brief: research })
  const researchPath = path.join(root, ep, 'cowork/brief.research.json')
  const boundSha = sha256File(researchPath)
  freezeBoundMethods({ podcastDir: root, episode: ep, briefSha256: boundSha })
  writeJson(path.join(root, ep, 'cowork/source-freeze.json'), {
    schema_version: 'podcast-source-freeze/v1', episode: ep, brief_research_sha256: boundSha,
  })
  assert.equal(checkCoworkBrief(options('research')).ok, true)
  fs.appendFileSync(path.join(root, 'cowork-workflow.md'), 'new rule for next episode\n')
  assert.equal(checkCoworkBrief(options('research')).ok, true, '已消費後 root 方法更新不該拖垮本集')
  assert.equal(writeCoworkBrief({ podcastDir: root, brief: research }).changed, false,
    '已消費 brief 原版可重驗，但不改寫')
  const rebound = buildCoworkBrief(options('research'))
  assert.throws(() => writeCoworkBrief({ podcastDir: root, brief: rebound }),
    /已消費 research brief 不得重綁/u)
  assert.equal(sha256File(researchPath), boundSha, '被拒後原 brief bytes 保持不變')
  const producer = spawnSync(process.execPath, [path.join(import.meta.dirname, 'build-cowork-brief.mjs'),
    '--episode', ep, '--phase', 'research', '--write', '--podcast-dir', root], { encoding: 'utf8' })
  assert.equal(producer.status, 1)
  assert.match(producer.stderr, /已消費 research brief 不得重跑 producer/u)
  assert.equal(sha256File(researchPath), boundSha, 'CLI 拒絕後仍不得改動已消費 brief')
  const writing = buildCoworkBrief(options('writing'))
  writeCoworkBrief({ podcastDir: root, brief: writing })
  assert.equal(writing.required_inputs.find(input => input.role === 'cowork_workflow').sha256,
    research.required_inputs.find(input => input.role === 'cowork_workflow').sha256)
  assert.equal(checkCoworkBrief(options('writing')).ok, true)
  fs.appendFileSync(path.join(root, `${ep}/cowork/shared-research.json`), ' ')
  assert.equal(checkCoworkBrief(options('research')).ok, false, '市場研究來源漂移仍須擋')
})

test('EP55 兩集型兩階段都綁滿方法規範原件，逐份 path/SHA/bytes 對得上硬碟', (t) => {
  for (const { slot, fixture } of methodFixtures(t, 55)) {
    for (const phase of ['research', 'writing']) {
      const brief = methodBuild(fixture, slot, phase)
      const byRole = new Map(brief.required_inputs.map((receipt) => [receipt.role, receipt]))
      for (const [role, file] of METHOD_CANONICAL_FILES) {
        const absolute = path.join(fixture.root, file)
        assert.deepEqual(byRole.get(role), {
          role,
          path: file,
          sha256: sha256File(absolute),
          bytes: fs.statSync(absolute).size,
          producer_lane: 'none',
        }, `${slot}/${phase} 的 ${role} 收據不符`)
      }
    }
  }
})

test('EP54 不追綁：同一批檔就在樹上，required_inputs 仍然沒有它們', (t) => {
  for (const { slot, fixture } of methodFixtures(t, 54)) {
    for (const phase of ['research', 'writing']) {
      const brief = methodBuild(fixture, slot, phase)
      const roles = new Set(brief.required_inputs.map((receipt) => receipt.role))
      for (const [role, file] of METHOD_CANONICAL_FILES) {
        assert.ok(fs.existsSync(path.join(fixture.root, file)), `${file} 應該存在才算得上前向切換的證據`)
        assert.equal(roles.has(role), false, `${slot}/${phase} 不該在 EP54 綁 ${role}`)
      }
      assert.equal(
        brief.guardrails.source_policy.some((text) => text.startsWith('方法規範讀序')),
        false,
        `${slot}/${phase} EP54 不該出現方法規範讀序`,
      )
      assert.equal(brief.canonical_contract.priority.includes('EP55 起另綁'), false)
    }
  }
})

test('EP55 方法規範每一份缺檔都各自 BLOCK，訊息指名該 role', (t) => {
  for (const { slot, fixture } of methodFixtures(t, 55)) {
    const phase = slot === 'wed' ? 'research' : 'writing'
    for (const [role, file] of METHOD_CANONICAL_FILES) {
      const absolute = path.join(fixture.root, file)
      const parked = `${absolute}.parked`
      fs.renameSync(absolute, parked)
      assert.throws(
        () => methodBuild(fixture, slot, phase),
        // assert.throws 的 RegExp 比對的是 String(error)，前面還有 "CoworkBriefError: "，不能用 ^ 錨。
        new RegExp(`CoworkBriefError: ${role} 缺檔或無法讀取：${file.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}`, 'u'),
        `${slot}/${phase} 缺 ${file} 應該紅`,
      )
      fs.renameSync(parked, absolute)
    }
    assert.ok(methodBuild(fixture, slot, phase).required_inputs.length > 0, '還原後應該回綠')
  }
})

test('EP55 方法規範任一份改一個 byte，checker 就報該 role 的 SHA 漂移', (t) => {
  const fixture = makeCodeFirstWedFixture(t, 55)
  const brief = buildCoworkBrief({ podcastDir: fixture.root, episodeArg: 'ep55', phase: 'research' })
  writeCoworkBrief({ podcastDir: fixture.root, brief })
  const baseline = checkCoworkBrief({ podcastDir: fixture.root, episodeArg: 'ep55', phase: 'research' })
  assert.equal(baseline.ok, true, `基準線就紅的話下面每支 mutant 都會像被抓到：${baseline.errors.join(' | ')}`)
  for (const [role, file] of METHOD_CANONICAL_FILES) {
    const absolute = path.join(fixture.root, file)
    const before = fs.readFileSync(absolute, 'utf8')
    fs.writeFileSync(absolute, `${before}drift`)
    const result = checkCoworkBrief({ podcastDir: fixture.root, episodeArg: 'ep55', phase: 'research' })
    assert.equal(result.ok, false, `${file} 改了 checker 應該紅`)
    assert.ok(
      result.errors.some((message) => message.startsWith(`SHA 漂移 role=${role} `)),
      `${file} 的紅燈要指名 role=${role}，實際：${result.errors.join(' | ')}`,
    )
    fs.writeFileSync(absolute, before)
  }
  assert.equal(
    checkCoworkBrief({ podcastDir: fixture.root, episodeArg: 'ep55', phase: 'research' }).ok,
    true,
    '全部還原後 checker 要回綠，否則上面的紅燈不是我改的那件事造成的',
  )
})

test('EP55 讀序分 phase，且綁六份不移轉圖卡／短影音／handoff 主責', (t) => {
  for (const { slot, fixture } of methodFixtures(t, 55)) {
    const policies = {}
    for (const phase of ['research', 'writing']) {
      const brief = methodBuild(fixture, slot, phase)
      const readOrder = brief.guardrails.source_policy.find((text) => text.startsWith('方法規範讀序'))
      assert.ok(readOrder, `${slot}/${phase} 少了方法規範讀序`)
      policies[phase] = readOrder

      const legacy = brief.guardrails.source_policy.find((text) => text.startsWith('六份方法規範裡的舊分工'))
      assert.ok(legacy, `${slot}/${phase} 少了 legacy 覆蓋守則`)
      assert.match(legacy, /EPISODE-PLAYBOOK\.md §4「研究與生產分工」/u)
      assert.match(legacy, /EP50–52 legacy/u)
      assert.match(legacy, /現行分工只認 episode-workflow\.md、editorial-method\.md 與 cowork-workflow\.md/u)

      const downstream = brief.guardrails.source_policy.find((text) => text.startsWith('card_format_system、short_video_tagging、handoff_gate'))
      assert.ok(downstream, `${slot}/${phase} 少了下游主責邊界`)
      assert.match(downstream, /不移轉主責/u)
      assert.match(downstream, /仍由 Code 負責/u)
      assert.match(downstream, /release 紅燈不得倒灌成錄音 blocker/u)

      // 綁定要在 priority 裡宣告位階，否則 70KB 的舊文件會跟現行 canonical 平起平坐。
      assert.match(brief.canonical_contract.priority, /EP55 起另綁/u)
      assert.match(brief.canonical_contract.priority, /位階在上列 current canonical 之下/u)
      for (const [, file] of METHOD_CANONICAL_FILES) {
        assert.ok(
          brief.canonical_contract.priority.includes(file),
          `priority 沒點名 ${file}`,
        )
      }
    }
    assert.notEqual(policies.research, policies.writing, `${slot} 兩階段讀序不該一樣`)
    assert.match(policies.research, /先 ep_planning_checklist 的開工 gate/u)
    assert.match(policies.research, /研究階段只取判準，不在研究包裡寫成口播句/u)
    assert.match(policies.writing, /先 production_guideline 與 voice_profile/u)
    assert.match(policies.writing, /不得把規範原文當成內容寫進稿裡/u)
  }
})

// ── EP55 起補綁口吻校準原件 ─────────────────────────────────────────────────
// 這批綁定要擋的是一個很具體的失效：正式排程 persist_session:false，新 session 沒有任何對話記憶，
// 而現行 canonical 三份（cowork-workflow / editorial-method / voice-profile-奎叔）都查不到詞庫與回看步驟。
// 所以正例要逐份對硬碟實算 path/sha/bytes，負例要缺檔與 SHA drift 各自紅，讀序要真的分 phase，
// 而且 checker 這個 consumer 必須跟 builder 用同一份 research voice 允許清單 —— 只改 builder 的話
// 「checker 與 builder 用同一份允許清單」那支會是唯一會紅的。

function voiceBuild(fixture, slot, phase) {
  return methodBuild(fixture, slot, phase)
}

test('A 裁決原件：兩集型兩階段真檔綁定、缺檔與漂移判紅，保留來源歸屬', (t) => {
  const relative = 'decisions/owner-rulings.jsonl'
  const original = fs.readFileSync(path.resolve(import.meta.dirname, '..', relative))
  const receipts = []
  for (const { slot, fixture } of methodFixtures(t, 55)) {
    const target = path.join(fixture.root, relative)
    for (const phase of ['research', 'writing']) {
      fs.writeFileSync(target, original)
      const brief = voiceBuild(fixture, slot, phase)
      const input = brief.required_inputs.find((entry) => entry.role === 'owner_rulings')
      assert.deepEqual(input, { role: 'owner_rulings', path: relative, sha256: sha256File(target), bytes: original.length, producer_lane: 'none' })
      const policies = brief.guardrails.source_policy.join('\n')
      assert.match(policies, /owner_words_verbatim: true 且沒有 source_type/u)
      assert.match(policies, /false.*所選選項/u)
      assert.match(policies, /source_type.*不得引用為本人裁決/u)
      assert.match(policies, /supersedes/u)
      assert.match(policies, /owner_words 保留原筆原文.*歷史引用/u)
      assert.match(policies, /歷史原話可引用，不表示舊執行內容仍有效/u)
      assert.match(policies, /operationalized 沿 supersedes.*鏈尾/u)
      assert.match(policies, /source_type.*可以是 operationalized 的當前更正版本/u)
      assert.match(policies, /R035 → R038 → R040/u)
      assert.match(policies, /未被更正的目標與條件仍沿用/u)
      assert.match(policies, /R040 未重述 R035 的目標.*R038 的清洗後基準.*回查前筆/u)
      assert.match(policies, /不把更正擴大成撤銷本人目標或新增授權/u)
      assert.match(policies, /已落檔的本人裁決.*優先/u)
      writeCoworkBrief({ podcastDir: fixture.root, brief })
      const check = () => checkCoworkBrief({ podcastDir: fixture.root, episodeArg: brief.episode, phase,
        ...(slot === 'fri' ? { verifySelectionValidation: stubVerifier([`${fixture.episodeArg}/biaotai-scan.json`]) } : {}) })
      assert.equal(check().ok, true)
      fs.appendFileSync(target, '\n')
      assert.equal(check().ok, false, '追加一 byte 也不得沿用舊收據')
      fs.unlinkSync(target)
      assert.equal(check().ok, false, '消費端缺檔必紅')
      assert.throws(() => voiceBuild(fixture, slot, phase), /owner-rulings|owner_rulings/u)
      fs.writeFileSync(target, original)
      const entry = { slot, phase, ...input, checker_ok: check().ok, missing_blocked: true, drift_blocked: true }
      receipts.push(entry)
      console.log(`OWNER_RULINGS_BINDING_PASS ${JSON.stringify(entry)}`)
    }
  }
  if (process.env.OWNER_RULINGS_RECEIPT_OUT) {
    fs.mkdirSync(path.dirname(process.env.OWNER_RULINGS_RECEIPT_OUT), { recursive: true })
    fs.writeFileSync(process.env.OWNER_RULINGS_RECEIPT_OUT, `${JSON.stringify({ mode: 'isolated-real-rulings-fixture-market', receipts }, null, 2)}\n`)
  }
})

test('A 裁決原件：EP54 兩集型兩階段不追綁，即使裁決檔不存在仍沿舊契約', (t) => {
  for (const { slot, fixture } of methodFixtures(t, 54)) {
    fs.unlinkSync(path.join(fixture.root, 'decisions/owner-rulings.jsonl'))
    for (const phase of ['research', 'writing']) {
      const brief = voiceBuild(fixture, slot, phase)
      assert.equal(brief.required_inputs.some((entry) => entry.role === 'owner_rulings'), false)
      assert.equal(brief.guardrails.source_policy.some((text) => text.startsWith('完整裁決讀序')), false)
    }
  }
})

test('EP55 兩集型兩階段都綁滿口吻校準原件，逐份 path/SHA/bytes 對得上硬碟', (t) => {
  for (const { slot, fixture } of methodFixtures(t, 55)) {
    for (const phase of ['research', 'writing']) {
      const brief = voiceBuild(fixture, slot, phase)
      const byRole = new Map(brief.required_inputs.map((receipt) => [receipt.role, receipt]))
      for (const [role, file] of VOICE_CALIBRATION_FILES) {
        const absolute = path.join(fixture.root, file)
        assert.deepEqual(byRole.get(role), {
          role,
          path: file,
          sha256: sha256File(absolute),
          bytes: fs.statSync(absolute).size,
          producer_lane: 'none',
        }, `${slot}/${phase} 的 ${role} 收據不符`)
      }
    }
  }
})

test('EP54 不追綁口吻校準：兩份就在樹上，required_inputs 與讀序都沒有它們', (t) => {
  for (const { slot, fixture } of methodFixtures(t, 54)) {
    for (const phase of ['research', 'writing']) {
      const brief = voiceBuild(fixture, slot, phase)
      const roles = new Set(brief.required_inputs.map((receipt) => receipt.role))
      for (const [role, file] of VOICE_CALIBRATION_FILES) {
        assert.ok(fs.existsSync(path.join(fixture.root, file)), `${file} 應該存在才算得上前向切換的證據`)
        assert.equal(roles.has(role), false, `${slot}/${phase} 不該在 EP54 綁 ${role}`)
      }
      assert.equal(
        brief.guardrails.source_policy.some((text) => text.startsWith('口吻校準讀序')),
        false,
        `${slot}/${phase} EP54 不該出現口吻校準讀序`,
      )
      assert.equal(
        brief.guardrails.source_policy.some((text) => text.startsWith('口吻結論只認落檔')),
        false,
        `${slot}/${phase} EP54 不該出現口吻落檔權威段`,
      )
      assert.equal(brief.canonical_contract.priority.includes('份口吻校準原件'), false)
    }
  }
})

test('EP55 口吻校準每一份缺檔都各自 BLOCK，訊息指名該 role', (t) => {
  for (const { slot, fixture } of methodFixtures(t, 55)) {
    for (const phase of ['research', 'writing']) {
      for (const [role, file] of VOICE_CALIBRATION_FILES) {
        const absolute = path.join(fixture.root, file)
        const parked = `${absolute}.parked`
        fs.renameSync(absolute, parked)
        assert.throws(
          () => voiceBuild(fixture, slot, phase),
          new RegExp(`CoworkBriefError: ${role} 缺檔或無法讀取：${file.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}`, 'u'),
          `${slot}/${phase} 缺 ${file} 應該紅`,
        )
        fs.renameSync(parked, absolute)
      }
      assert.ok(voiceBuild(fixture, slot, phase).required_inputs.length > 0, `${slot}/${phase} 還原後應該回綠`)
    }
  }
})

test('EP55 口吻校準任一份改一個 byte，checker 就報該 role 的 SHA 漂移', (t) => {
  for (const { slot, fixture } of methodFixtures(t, 55)) {
  for (const phase of ['research', 'writing']) {
  const options = { podcastDir: fixture.root, episodeArg: 'ep55', phase,
    ...(slot === 'fri' ? { verifySelectionValidation: stubVerifier([`${fixture.episodeArg}/biaotai-scan.json`]) } : {}) }
  const brief = voiceBuild(fixture, slot, phase)
  writeCoworkBrief({ podcastDir: fixture.root, brief })
  const baseline = checkCoworkBrief(options)
  assert.equal(baseline.ok, true, `基準線就紅的話下面每支 mutant 都會像被抓到：${baseline.errors.join(' | ')}`)
  for (const [role, file] of VOICE_CALIBRATION_FILES) {
    const absolute = path.join(fixture.root, file)
    const before = fs.readFileSync(absolute, 'utf8')
    fs.writeFileSync(absolute, `${before}drift`)
    const result = checkCoworkBrief(options)
    assert.equal(result.ok, false, `${file} 改了 checker 應該紅`)
    assert.ok(
      result.errors.some((message) => message.startsWith(`SHA 漂移 role=${role} `)),
      `${file} 的紅燈要指名 role=${role}，實際：${result.errors.join(' | ')}`,
    )
    fs.writeFileSync(absolute, before)
  }
  assert.equal(
    checkCoworkBrief(options).ok,
    true,
    '全部還原後 checker 要回綠，否則上面的紅燈不是我改的那件事造成的',
  )
  }
  }
})

test('R041 現行 voice profile 的 §13B 免責只在描述，不在口播收尾', () => {
  const root = path.resolve(import.meta.dirname, '..')
  const profile = fs.readFileSync(path.join(root, 'voice-profile-奎叔.md'), 'utf8')
  const section = profile.split('**B. 正文嚴禁自保話術')[1]?.split('**C. 教學段')[0]
  assert.ok(section, '必須讀到現行 §13B，不能讓找不到段落變假綠')
  assert.doesNotMatch(section, /以及收尾一次 disclaimer|整集只在收尾一次/u)
  assert.match(section, /免責.*節目描述/u)
  assert.match(section, /口播.*不放/u)
})

test('R041 週三週五 playbook 索引無秒數預設，上架免責註解指定載體', () => {
  const root = path.resolve(import.meta.dirname, '..')
  const playbook = fs.readFileSync(path.join(root, 'EPISODE-PLAYBOOK.md'), 'utf8')
  const pointers = playbook.split('\n').filter((line) => line.includes('第一段自檢：'))
  assert.equal(pointers.length, 2, '週三與週五兩個實際讀序都須覆核')
  for (const line of pointers) {
    assert.match(line, /依內容估時，無秒數預設/u)
    assert.match(line, /最多三個必要數字/u)
    assert.doesNotMatch(line, /預設 30[–—-]45 秒/u)
  }
  const titleCheck = playbook.split('\n').find((line) => line.includes('# 推薦標題恰1'))
  assert.ok(titleCheck?.includes('title-and-description.md'), '註解須指明驗的是上架描述')
  const audience = fs.readFileSync(path.join(root, 'audience-and-tone.md'), 'utf8')
  assert.match(audience.split('\n').find((line) => line.startsWith('| 上架描述 |')), /免責一次與固定收尾（口播不放）/u)
})

test('EP55 口吻讀序分 phase：回看步驟先於動筆，且不認原對話、不覆寫 voice_profile', (t) => {
  for (const { slot, fixture } of methodFixtures(t, 55)) {
    const readOrders = {}
    for (const phase of ['research', 'writing']) {
      const brief = voiceBuild(fixture, slot, phase)
      const readOrder = brief.guardrails.source_policy.find((text) => text.startsWith('口吻校準讀序'))
      assert.ok(readOrder, `${slot}/${phase} 少了口吻校準讀序`)
      readOrders[phase] = readOrder
      assert.ok(readOrder.includes('voice_lexicon'), `${slot}/${phase} 讀序沒點名 voice_lexicon`)
      assert.ok(readOrder.includes('pre_write_transcript_review'), `${slot}/${phase} 讀序沒點名 pre_write_transcript_review`)
      assert.match(readOrder, /G 區.*效力邊界/u, `${slot}/${phase} 不能只交詞彙而漏讀逐條裁示`)

      const noPrior = brief.guardrails.source_policy.find((text) => text.startsWith('口吻結論只認落檔'))
      assert.ok(noPrior, `${slot}/${phase} 少了「不認原對話」段`)
      assert.match(noPrior, /不得宣稱「依原對話選定的口吻」/u)
      assert.match(noPrior, /review\/ep53-full-replay-20260910\/review\.md §13\.13、§13\.18/u)

      const authority = brief.guardrails.source_policy.find((text) => text.startsWith('voice_lexicon 與 pre_write_transcript_review'))
      assert.ok(authority, `${slot}/${phase} 少了口吻來源位階段`)
      assert.match(authority, /不覆寫也不被覆寫/u)
      assert.match(authority, /voice-profile-奎叔\.md 的維護權屬 Code/u)
      assert.match(authority, /voice-lexicon-奎叔\.md 與 pre-write-transcript-review\.md 的維護權屬 Cowork/u)
      assert.match(authority, /Cowork 在下一輪綁定前維護詞庫與回看規範/u)
      assert.match(authority, /Code 在下一輪綁定前維護 voice-profile-奎叔\.md/u)
      assert.match(authority, /不中途改已綁 SHA/u)
      assert.doesNotMatch(authority, /也不得改詞庫檔本身|由 Code 在下一輪綁定前維護根規範/u)
      // Codex R2：本人裁決大於統計；不得寫成「實錄較新的一方勝」。
      assert.match(authority, /本人已落檔的裁決大於統計/u)
      assert.match(authority, /稿錄落差只是人工核對的候選，不能直接當「拒唸」/u)
      assert.equal(
        /以實錄證據較新的一方/u.test(authority),
        false,
        '不得讓新統計自動覆蓋本人裁示',
      )

      assert.match(brief.canonical_contract.priority, /份口吻校準原件/u)
      for (const [, file] of VOICE_CALIBRATION_FILES) {
        assert.ok(brief.canonical_contract.priority.includes(file), `priority 沒點名 ${file}`)
      }
    }
    assert.notEqual(readOrders.research, readOrders.writing, `${slot} 兩階段口吻讀序不該一樣`)
    // 寫稿階段的硬要求：回看程序排在讀 staged research pack 之前，而且是「最近一集有逐字稿」不是集號減一。
    assert.match(readOrders.writing, /讀 staged research pack 之前/u)
    assert.match(readOrders.writing, /不是機械地集號減一/u)
    assert.match(readOrders.writing, /不阻擋寫稿、不升級成錄音 blocker/u)
    // 研究階段只取判準，不得把口吻寫成口播句，也不在這階段回寫詞庫。
    assert.match(readOrders.research, /不在研究包裡寫成口播句/u)
    assert.match(readOrders.research, /不回寫詞庫檔本身/u)

    // 本人已裁示 E：免責只留描述，不整批刪掉描述免責或順帶改其餘標語。
    for (const compliance of ['觀念分享', '非投資建議', '不報明牌', '用散戶視角', '與大戶座談', '韭菜之力']) {
      assert.ok(
        readOrders.writing.includes(compliance),
        `writing 讀序必須區分免責與標語「${compliance}」，避免整批刪除`,
      )
    }
    assert.match(readOrders.writing, /本人已裁示：口播不放免責聲明/u)
    assert.match(readOrders.writing, /免責保留於 Podcast 節目描述/u)
    assert.doesNotMatch(readOrders.writing, /仍待本人裁示/u)
    assert.match(readOrders.writing, /「老實說／坦白講」依本人裁示可自然使用/u)
    // Codex R3：v2 候選區是 E，D 是歸屬備查；回看規範裡的「D 區」是舊操作。
    assert.match(readOrders.research, /v2 候選區是 E 區，D 區是歸屬備查/u)
    assert.equal(
      /詞庫 D 區的本集新詞候選/u.test(readOrders.research + readOrders.writing),
      false,
      '不得把回看規範裡過時的「D 區候選」字樣拷貝進 brief',
    )

    // Regression（Codex round2 brief）：第 1 項只入 review 記錄，不得回頭被用來預測或
    // 決定本集開場——舊字句「依第一項決定本集開場寫法」曾經把兩者綁死，開場一律固定招呼語。
    assert.match(readOrders.writing, /第一項只入記錄，不用來預測或決定本集開場/u)
    assert.match(readOrders.writing, /開場一律固定招呼語「大家好，歡迎收聽韭菜之聲，我是奎叔。」/u)
    assert.equal(
      /依第一項.{0,6}決定.{0,10}開場/u.test(readOrders.writing),
      false,
      'writing 讀序不得再讓上一集回看結果去預測或決定本集開場',
    )
  }
})

test('research 的 voice role 允許清單：只放行已綁的口吻 role，未授權的 voice／audience role 仍然紅', () => {
  const ep55 = { episode: 55 }
  const ep54 = { episode: 54 }
  assert.deepEqual(researchVoiceRoleLeaks(['voice_lexicon', 'voice_profile', 'audience_and_tone'], ep55), [])
  assert.deepEqual(researchVoiceRoleLeaks(['pre_write_transcript_review'], ep55), [])
  // 沒被綁進 VOICE_CALIBRATION_INPUTS 的 voice/audience role 一律仍是 leak——放行清單不是整條 regex 關掉。
  assert.deepEqual(researchVoiceRoleLeaks(['voice_lexicon_v3', 'audience_brief'], ep55), ['voice_lexicon_v3', 'audience_brief'])
  // EP54 還沒綁，voice_lexicon 在那個集號仍是 leak；放行是跟著綁定走的，不是無條件加進白名單。
  assert.deepEqual(researchVoiceRoleLeaks(['voice_lexicon'], ep54), ['voice_lexicon'])
})

test('checker 與 builder 用同一份 research voice 允許清單：只改 builder 會在這裡紅', (t) => {
  for (const { slot, fixture } of methodFixtures(t, 55)) {
    if (slot !== 'wed') continue
    const brief = buildCoworkBrief({ podcastDir: fixture.root, episodeArg: 'ep55', phase: 'research' })
    assert.ok(
      brief.required_inputs.some((receipt) => receipt.role === 'voice_lexicon'),
      'builder 端要真的綁了 voice_lexicon，否則下面的綠燈沒有意義',
    )
    writeCoworkBrief({ podcastDir: fixture.root, brief })
    const result = checkCoworkBrief({ podcastDir: fixture.root, episodeArg: 'ep55', phase: 'research' })
    assert.equal(
      result.ok,
      true,
      `checker 仍用自己寫死的允許清單就會在這裡報 leak：${result.errors.join(' | ')}`,
    )
  }
})

// 隔離 rebuild receipt：把兩份「真的 root 原件」原樣 byte-copy 進隔離 fixture root，讓真 builder
// 產出 required_inputs，再對硬碟實算 SHA／bytes 比對。跟上面那批的差別是那批用 `fixture <file>` 佔位字串，
// 佔位字串永遠自洽，證不了真檔進得來（真檔有 CJK 檔名；當版 bytes 與 SHA 由 receipt 實算）。
// 市場原料仍是隔離 fixture（EP55 尚未有真行情，registry 的 active_episode 是 ep54，本測不碰），
// 所以 receipt 只證「綁定機制對真原件成立」，不是 EP55 的真實行情快照。
// 設 BINDING_RECEIPT_OUT 才落檔；不設就只跑斷言，CI 沒有副作用。
const REAL_PODCAST_ROOT = path.resolve(import.meta.dirname, '..')

test('隔離 rebuild：兩份真 root 原件 byte-copy 進 fixture，真 builder 的 required_inputs 逐份對得上', (t) => {
  const receipt = {
    generated_by: 'tools/build-cowork-brief.test.mjs',
    real_podcast_root: REAL_PODCAST_ROOT,
    isolation: '隔離 fixture root（tmp）；市場原料為 fixture，非 EP55 真實行情。registry active_episode（ep54）未被觸碰。',
    sources: [],
    builds: [],
  }
  const realBytes = new Map()
  for (const [role, file] of VOICE_CALIBRATION_FILES) {
    const absolute = path.join(REAL_PODCAST_ROOT, file)
    assert.ok(fs.existsSync(absolute), `真 root 原件不存在，receipt 不能拿 fixture 佔位頂替：${absolute}`)
    const bytes = fs.readFileSync(absolute)
    realBytes.set(file, bytes)
    receipt.sources.push({
      role,
      path: file,
      sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
      bytes: bytes.length,
    })
  }

  for (const { slot, fixture } of methodFixtures(t, 55)) {
    for (const [, file] of VOICE_CALIBRATION_FILES) {
      fs.writeFileSync(path.join(fixture.root, file), realBytes.get(file))
    }
    for (const phase of ['research', 'writing']) {
      const brief = voiceBuild(fixture, slot, phase)
      const byRole = new Map(brief.required_inputs.map((input) => [input.role, input]))
      const bound = []
      for (const source of receipt.sources) {
        const actual = byRole.get(source.role)
        assert.deepEqual(actual, {
          role: source.role,
          path: source.path,
          sha256: source.sha256,
          bytes: source.bytes,
          producer_lane: 'none',
        }, `${slot}/${phase} 的 ${source.role} 沒有綁到真 root 原件`)
        bound.push(actual)
      }
      const written = writeCoworkBrief({ podcastDir: fixture.root, brief })
      const checked = checkCoworkBrief({ podcastDir: fixture.root, episodeArg: brief.episode, phase,
        ...(slot === 'fri' ? { verifySelectionValidation: stubVerifier([`${fixture.episodeArg}/biaotai-scan.json`]) } : {}) })
      assert.equal(checked.ok, true, checked.errors.join(' | '))
      const writtenBytes = fs.readFileSync(written.target)
      assert.deepEqual(JSON.parse(writtenBytes).required_inputs, brief.required_inputs)
      receipt.builds.push({
        slot_type: slot,
        phase,
        episode: brief.episode,
        required_inputs_total: brief.required_inputs.length,
        brief_bytes: writtenBytes.length,
        brief_sha256: crypto.createHash('sha256').update(writtenBytes).digest('hex'),
        checker_ok: checked.ok,
        voice_calibration_inputs: bound,
        read_order: brief.guardrails.source_policy.find((text) => text.startsWith('口吻校準讀序')),
      })
      console.log(`BINDING_REBUILD_PASS ${slot}/${phase} ${brief.episode} required_inputs=${brief.required_inputs.length} voice_inputs=${bound.length} checker_ok=${checked.ok}`)
    }
  }
  assert.equal(receipt.builds.length, 4, 'research/writing × wed/fri 四組都要進 receipt')

  const out = process.env.BINDING_RECEIPT_OUT
  if (out) {
    fs.mkdirSync(path.dirname(out), { recursive: true })
    fs.writeFileSync(out, `${JSON.stringify(receipt, null, 2)}\n`)
  }
})


test('課程增量實際進入週三兩階段原件，移除正文或改政策會被 checker 擋下', (t) => {
  const fixture = makeCodeFirstWedFixture(t, 55)
  const realSource = fs.readFileSync(path.join(import.meta.dirname, '../industry-map-roadmap.md'), 'utf8')
  const chapter = realSource.split('<a id="course-transfer"></a>')[1].split('## 25 週一覽')[0]
  assert.ok(chapter.length > 2000, 'actual chapter must be substantial and not a stub')
  const roadmapPath = path.join(fixture.root, 'industry-map-roadmap.md')
  const realRoadmap = `${fs.readFileSync(roadmapPath, 'utf8')}\n${chapter}`
  fs.writeFileSync(roadmapPath, realRoadmap)
  const witness = { scope: 'actual course chapter bytes with isolated curriculum and market fixture; not production EP55 delivery', source_roadmap_sha256: crypto.createHash('sha256').update(realSource).digest('hex'), source_roadmap_bytes: Buffer.byteLength(realSource), chapter_sha256: crypto.createHash('sha256').update(chapter).digest('hex'), phases: {} }
  for (const phase of ['research', 'writing']) {
    const options = { podcastDir: fixture.root, episodeArg: 'ep55', phase }
    const brief = buildCoworkBrief(options)
    const receipt = brief.required_inputs.find(x => x.role === 'industry_map_roadmap')
    assert.equal(receipt.sha256, sha256File(roadmapPath))
    const consumed = fs.readFileSync(path.join(fixture.root, receipt.path), 'utf8')
    for (const anchor of ['## 9月20日課程轉入節目的講解素材', 'EP53已播內容與載板承諾保留', '1,975檔上市櫃普通股', '60個「市場×官方產業」分組', '散熱、ASIC、CCL', '同層', '40–50%', '創意', '巨有科技', '雙鴻', '台燿', '視陽', '零壹', '凱基金', '先獨立估每股基礎與倍數', 'market-observer.html', 'P/E＝同口徑EPS×倍數', '2026-09-15(Tue)']) assert.ok(consumed.includes(anchor), anchor)
    const coursePolicy = brief.guardrails.source_policy.find(x => x.startsWith('課程與節目共用研究：'))
    assert.ok(coursePolicy)
    for (const anchor of ['1,975檔／60個', '散熱、ASIC、CCL', '金融、資訊服務、健康', '不由40%倒推EPS']) assert.ok(coursePolicy.includes(anchor), anchor)
    assert.ok(!consumed.includes('課程固定30股只涵蓋既定樣本'), 'stale fixed universe must not reach Cowork')
    writeCoworkBrief({ podcastDir: fixture.root, brief })
    assert.equal(checkCoworkBrief(options).ok, true)
    fs.writeFileSync(roadmapPath, realRoadmap.replace('## 9月20日課程轉入節目的講解素材', 'REMOVED'))
    const changed = checkCoworkBrief(options)
    assert.equal(changed.ok, false)
    assert.ok(changed.errors.some(x => x.startsWith('SHA 漂移 role=industry_map_roadmap ')), changed.errors.join(' | '))
    fs.writeFileSync(roadmapPath, realRoadmap)
    const altered = structuredClone(brief)
    altered.guardrails.source_policy = altered.guardrails.source_policy.filter(x => !x.startsWith('課程與節目共用研究：'))
    writeCoworkBrief({ podcastDir: fixture.root, brief: altered })
    assert.equal(checkCoworkBrief(options).ok, false)
    writeCoworkBrief({ podcastDir: fixture.root, brief })
    assert.equal(checkCoworkBrief(options).ok, true)
    witness.phases[phase] = { receipt, consumed_characters: consumed.length, baseline_pass: true, removed_content_rejected: true, missing_policy_rejected: true, restored_pass: true }
    if (process.env.COURSE_TRANSFER_WITNESS_DIR) {
      fs.mkdirSync(process.env.COURSE_TRANSFER_WITNESS_DIR, { recursive: true })
      fs.writeFileSync(path.join(process.env.COURSE_TRANSFER_WITNESS_DIR, `podcast-brief.${phase}.fixture.json`), JSON.stringify(brief, null, 2))
    }
  }
  if (process.env.COURSE_TRANSFER_WITNESS_DIR) fs.writeFileSync(path.join(process.env.COURSE_TRANSFER_WITNESS_DIR, 'podcast-builder-witness.json'), JSON.stringify(witness, null, 2))
})

test('課程增量只向前適用週三EP55，不追改EP53或混入週五', (t) => {
  for (const [slot, fixture] of [['wed', makeCodeFirstWedFixture(t, 53)], ['fri', methodFriFixture(t, 55)]]) {
    for (const phase of ['research', 'writing']) {
      const brief = methodBuild(fixture, slot, phase)
      assert.equal(brief.guardrails.source_policy.some(x => x.startsWith('課程與節目共用研究：')), false)
    }
  }
})

test('前向課程原件由 EP57 兩階段實際綁定；缺檔、內容漂移和刪除政策皆擋下，EP55 不追綁', t => {
  const sourcePath = path.join(import.meta.dirname, '../course-transfer-current.md')
  const sourceBytes = fs.readFileSync(sourcePath)
  const fixture = makeCodeFirstWedFixture(t, 57)
  const forwardPath = path.join(fixture.root, 'course-transfer-current.md')
  const witness = { scope: 'real forward source bytes through actual builder/checker in isolated market/curriculum fixture; not formal EP57 production', source_path: 'course-transfer-current.md', source_sha256: sha256File(sourcePath), source_bytes: sourceBytes.length, phases: {} }
  for (const phase of ['research', 'writing']) {
    const options = { podcastDir: fixture.root, episodeArg: 'ep57', phase }
    assert.throws(() => buildCoworkBrief(options), /course_transfer_update.*缺檔|course-transfer-current\.md/u)
    fs.writeFileSync(forwardPath, sourceBytes)
    const brief = buildCoworkBrief(options)
    const receipt = brief.required_inputs.find(input => input.role === 'course_transfer_update')
    assert.deepEqual(receipt, { role: 'course_transfer_update', path: 'course-transfer-current.md', sha256: sha256File(sourcePath), bytes: sourceBytes.length, producer_lane: 'none' })
    assert.deepEqual(fs.readFileSync(path.join(fixture.root, receipt.path)), sourceBytes)
    const policy = brief.guardrails.source_policy.find(text => text.startsWith('課程與節目共用研究：'))
    assert.ok(policy.includes('course_transfer_update'))
    assert.ok(policy.includes('覆蓋 industry_map_roadmap'))
    assert.ok(policy.includes('ABF載板承諾'))
    assert.ok(policy.includes('本集市場截點'))
    assert.ok(!policy.includes('散熱、ASIC、CCL'))
    writeCoworkBrief({ podcastDir: fixture.root, brief })
    assert.equal(checkCoworkBrief(options).ok, true)
    fs.appendFileSync(forwardPath, '\nMUTATED FORWARD CONTENT\n')
    const drift = checkCoworkBrief(options)
    assert.equal(drift.ok, false)
    assert.ok(drift.errors.some(error => error.startsWith('SHA 漂移 role=course_transfer_update ')), drift.errors.join(' | '))
    fs.writeFileSync(forwardPath, sourceBytes)
    const missingPolicy = structuredClone(brief)
    missingPolicy.guardrails.source_policy = missingPolicy.guardrails.source_policy.filter(text => !text.startsWith('課程與節目共用研究：'))
    writeCoworkBrief({ podcastDir: fixture.root, brief: missingPolicy })
    assert.equal(checkCoworkBrief(options).ok, false)
    writeCoworkBrief({ podcastDir: fixture.root, brief })
    fs.unlinkSync(forwardPath)
    assert.equal(checkCoworkBrief(options).ok, false)
    fs.writeFileSync(forwardPath, sourceBytes)
    assert.equal(checkCoworkBrief(options).ok, true)
    witness.phases[phase] = { receipt, consumer_readback_equal: true, check_pass: true, missing_source_rejected: true, source_drift_rejected: true, deleted_policy_rejected: true, restored_pass: true }
    if (process.env.COURSE_FORWARD_WITNESS_DIR) {
      fs.mkdirSync(process.env.COURSE_FORWARD_WITNESS_DIR, { recursive: true })
      fs.writeFileSync(path.join(process.env.COURSE_FORWARD_WITNESS_DIR, `forward-brief.${phase}.fixture.json`), JSON.stringify(brief, null, 2))
    }
    fs.unlinkSync(forwardPath)
  }
  const historical = makeCodeFirstWedFixture(t, 55)
  for (const phase of ['research', 'writing']) {
    const options = { podcastDir: historical.root, episodeArg: 'ep55', phase }
    const before = buildCoworkBrief(options)
    fs.writeFileSync(path.join(historical.root, 'course-transfer-current.md'), 'A later revision must not change EP55.\n')
    const after = buildCoworkBrief(options)
    assert.deepEqual(after, before)
    assert.equal(after.required_inputs.some(input => input.role === 'course_transfer_update'), false)
    assert.ok(after.guardrails.source_policy.some(text => text.includes('散熱、ASIC、CCL是三條教學主線')))
    writeCoworkBrief({ podcastDir: historical.root, brief: after })
    assert.equal(checkCoworkBrief(options).ok, true)
  }
  const friday = methodFriFixture(t, 57)
  for (const phase of ['research', 'writing']) {
    const brief = methodBuild(friday, 'fri', phase)
    assert.equal(brief.required_inputs.some(input => input.role === 'course_transfer_update'), false)
    assert.equal(brief.guardrails.source_policy.some(text => text.startsWith('課程與節目共用研究：')), false)
  }
  witness.ep55_payload_unchanged = true
  witness.friday_excluded = true
  if (process.env.COURSE_FORWARD_WITNESS_DIR) fs.writeFileSync(path.join(process.env.COURSE_FORWARD_WITNESS_DIR, 'forward-consumer-witness.json'), JSON.stringify(witness, null, 2))
})

// 2026-09-18(Fri) 起週五、2026-09-23(Wed) 起週三由本機 Claude Code 主筆，Cowork 只讀回報。
// brief 裡每個以 Cowork 當主詞的子句都必須是下列「只讀／R036 詞庫所有權」之一；
// 新增任何 Cowork 子句（例如把改課表、換題、寫稿的責任又寫回 Cowork）這支就紅，須人工判斷後才能加進清單。
const EP58_ALLOWED_COWORK_CLAUSES = new Set([
  'Cowork 排程只讀回報，不取 guard、不寫 staged／review／inbox',
  'Cowork 排程只讀回報，不取得 guard、不寫 staged／review／inbox',
  'Cowork 排程只讀回報',
  'Cowork 只讀回報，不是主筆',
  'Cowork 只讀回報，不參與主流程寫入',
  'Code的writing prepare自動驗證並升格兩檔，Cowork不寫canonical',
  'voice_lexicon 與 pre_write_transcript_review 是被鎖 SHA 的口吻來源，位階與 voice_profile／audience_and_tone 並列，不覆寫也不被覆寫：voice-profile-奎叔.md 的維護權屬 Code，Cowork 不得直接改它',
  'voice-lexicon-奎叔.md 與 pre-write-transcript-review.md 的維護權屬 Cowork，Code 只提反證與修訂工單',
  'Cowork 在下一輪綁定前維護詞庫與回看規範，Code 在下一輪綁定前維護 voice-profile-奎叔.md',
])
// EP57 已凍結 brief 的原句；checker 會用 builder 重算逐欄比對，所以這兩句要一字不差地留在 EP57 以前。
const LEGACY_SEASON_SECTION_TAIL = '課表與本週題目由 Code 排定：要改本週題目一律回報 Code，由 Code 更新未播課綱與供料後才重寫，Cowork 不自行改課表、不換題，原料不足也不得繞過課表。'
const LEGACY_SEASON_POLICY_TAIL = '課表與本週題目由 Code 排定：要改題一律回報 Code，由 Code 更新未播課綱與供料後才重寫，Cowork 不自行改課表、不換題，原料不足也不得繞過課表。'

function coworkClauses(brief) {
  const { required_inputs: _inputs, post_close_witness: _witness, ...semantic } = brief
  return [...new Set(JSON.stringify(semantic).split(/[。；"]/u).filter((clause) => clause.includes('Cowork')))]
}

function consumedMethodFixtures(t, episodeNumber) {
  return methodFixtures(t, episodeNumber).map(({ slot, fixture }) => {
    if (slot === 'wed') {
      fs.copyFileSync(path.join(import.meta.dirname, '../course-transfer-current.md'), path.join(fixture.root, 'course-transfer-current.md'))
    }
    return { slot, fixture }
  })
}

// EP58+ writing brief 只在主筆消費 research brief、方法快照凍結後才建得出來；照正式順序走。
function buildConsumedPhases(fixture, slot) {
  const research = methodBuild(fixture, slot, 'research')
  writeCoworkBrief({ podcastDir: fixture.root, brief: research })
  const boundSha = sha256File(path.join(fixture.root, fixture.episodeArg, 'cowork/brief.research.json'))
  freezeBoundMethods({ podcastDir: fixture.root, episode: fixture.episodeArg, briefSha256: boundSha })
  writeJson(path.join(fixture.root, fixture.episodeArg, 'cowork/source-freeze.json'), {
    schema_version: 'podcast-source-freeze/v1', episode: fixture.episodeArg, brief_research_sha256: boundSha,
  })
  return { research, writing: methodBuild(fixture, slot, 'writing') }
}

test('EP58 起 brief 的 Cowork 子句只剩只讀與詞庫所有權；週三課表句主詞改為本機 Claude Code 主筆', (t) => {
  const seen = []
  for (const { slot, fixture } of consumedMethodFixtures(t, 58)) {
    const briefs = buildConsumedPhases(fixture, slot)
    for (const [phase, brief] of Object.entries(briefs)) {
      const label = `ep58/${slot}/${phase}`
      const clauses = coworkClauses(brief)
      assert.ok(clauses.length > 0, `${label} 應至少有 Cowork 只讀子句，零筆代表切句失效`)
      for (const clause of clauses) {
        assert.ok(EP58_ALLOWED_COWORK_CLAUSES.has(clause), `${label} 出現未宣告的 Cowork 子句：${clause}`)
      }
      const payload = JSON.stringify(brief)
      assert.equal(payload.includes('Cowork 不自行改課表'), false, `${label} 仍把課表責任寫給 Cowork`)
      if (slot === 'wed') {
        const policy = brief.guardrails.source_policy.find((text) => text.startsWith('產業地圖服務當季波段：'))
        assert.ok(policy, `${label} 少了當季優先序 policy`)
        assert.ok(policy.includes('由 Code 更新未播課綱與供料後才重寫，本機 Claude Code 主筆不自行改課表、不換題，原料不足也不得繞過課表。'), `${label} policy 主詞不是現行主筆`)
        if (phase === 'research') {
          const section = brief.task.required_sections.find((text) => text.startsWith('本週研究優先序'))
          assert.ok(section, `${label} 少了本週研究優先序段`)
          assert.ok(section.includes('由 Code 更新未播課綱與供料後才重寫，本機 Claude Code 主筆不自行改課表、不換題，原料不足也不得繞過課表。'), `${label} section 主詞不是現行主筆`)
          assert.deepEqual(brief.output_contract.required_sections, brief.task.required_sections)
        }
      }
      seen.push(label)
    }
  }
  assert.deepEqual(seen, ['ep58/wed/research', 'ep58/wed/writing', 'ep58/fri/research', 'ep58/fri/writing'])
})

test('EP57 週三 brief 的課表句逐字保留 Cowork 舊主詞，已凍結 brief 重算不漂移', (t) => {
  const fixture = makeCodeFirstWedFixture(t, 57)
  fs.copyFileSync(path.join(import.meta.dirname, '../course-transfer-current.md'), path.join(fixture.root, 'course-transfer-current.md'))
  for (const phase of ['research', 'writing']) {
    const options = { podcastDir: fixture.root, episodeArg: 'ep57', phase }
    const brief = buildCoworkBrief(options)
    const policy = brief.guardrails.source_policy.find((text) => text.startsWith('產業地圖服務當季波段：'))
    assert.ok(policy.includes(LEGACY_SEASON_POLICY_TAIL), `${phase} policy 舊句被改`)
    assert.equal(JSON.stringify(brief).includes('本機 Claude Code 主筆不自行改課表'), false, `${phase} 新主詞倒灌 EP57`)
    if (phase === 'research') {
      const section = brief.task.required_sections.find((text) => text.startsWith('本週研究優先序'))
      assert.ok(section.includes(LEGACY_SEASON_SECTION_TAIL), 'research section 舊句被改')
    }
    writeCoworkBrief({ podcastDir: fixture.root, brief })
    assert.deepEqual(checkCoworkBrief(options).errors, [], `${phase} 已寫 brief 應可原樣重驗`)
  }
})
