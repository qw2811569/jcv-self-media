import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import {
  buildRevealScanContract,
  sealTradingCalendar,
} from './collect-reveal-scan.mjs'
import {
  CANONICAL_RESEARCH_MAINLINE_INDEX,
  RESEARCH_MAINLINE_INDEX_CONTRACT,
  RESEARCH_MAINLINE_ISSUANCE_CONTRACT,
  RESEARCH_MAINLINE_STRATEGY_ID,
} from './lib/research-mainline-strategy.mjs'
import {
  RESEARCH_MAINLINE_SETTLEMENT_BASENAME,
  deriveAdjustmentFromVerifiedScanRow,
  settleResearchMainline,
} from './settle-research-mainline.mjs'

const STOCK_ID = '3189'
const SOURCE_EPISODE = 'ep52'
const REVEAL_EPISODE = 'ep54'
const BASE_DATE = '2026-09-04'
const ENTRY_DATE = '2026-09-07'
const EXIT_DATE = '2026-09-11'
const DATES = [BASE_DATE, '2026-09-07', '2026-09-08', '2026-09-09', '2026-09-10', EXIT_DATE]

const sha256 = (raw) => createHash('sha256').update(raw).digest('hex')

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const raw = `${JSON.stringify(value, null, 2)}\n`
  fs.writeFileSync(file, raw)
  return sha256(raw)
}

function pinRaw(podcastDir, value) {
  const raw = JSON.stringify(value)
  const hash = sha256(raw)
  const file = path.join(podcastDir, 'data', 'raw', `${hash}.json`)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, raw)
  return { hash, file }
}

function marketPayloads(date, index) {
  const compact = date.replaceAll('-', '')
  const open = index === 1 ? 100 : 90 + index
  const close = index === DATES.length - 1 ? 105 : 95 + index
  return {
    open,
    close,
    twse: {
      date: compact,
      stat: 'OK',
      tables: [{
        title: `${date} 每日收盤行情`,
        fields: ['證券代號', '證券名稱', '開盤價', '收盤價'],
        data: [[STOCK_ID, '測試甲', String(open), String(close)]],
      }],
    },
    tpex: {
      date: compact,
      stat: 'ok',
      tables: [{
        title: `${date} 上櫃股票行情`,
        fields: ['代號', '名稱', '收盤', '開盤'],
        data: [['8299', '測試乙', '500', '495']],
      }],
    },
  }
}

function benchmarkPayload(date, value) {
  return {
    date: date.replaceAll('-', ''),
    stat: 'OK',
    tables: [{
      title: '報酬指數(臺灣證券交易所)',
      fields: ['報酬指數', '收盤指數'],
      data: [['發行量加權股價報酬指數', String(value)]],
    }],
  }
}

function policyRef(seed = 'policy') {
  return {
    path: 'data/strategy-evaluation/research-mainline-shadow-policy-v1.json',
    version: 'research-mainline-shadow-v1',
    sha256: sha256(seed),
  }
}

function stockCall() {
  return {
    kind: 'STOCK',
    stock_id: STOCK_ID,
    name: '測試甲',
    market: 'TWSE',
    editorial_label: 'AMBUSH',
    prior_week_return_pct: 2.5,
    price_lane: 'QUIET',
    supply_chain_role: '位在需求先轉強、財報尚未完整反映的一層',
    expectation_gap: '市場仍用舊產品週期定價，新需求尚未被一致預期納入',
    nomination_provenance: {
      source: 'RESEARCH_MAINLINE',
      basis: [
        'supply_chain_role',
        'expectation_gap',
        'fundamental_comparison',
        'next_week_catalyst',
        'peer_comparison',
      ],
      chips_nomination_authority: false,
      legacy_strategy_nomination_authority: false,
    },
    fundamental_comparison: {
      period: '2026-H1',
      prior_period: '2025-H1',
      revenue_yoy_pct: 12.5,
      gross_margin_change_pp: -1.2,
      operating_income_yoy_pct: 8.4,
      operating_margin_change_pp: -0.8,
      evidence: '官方當期與去年同期損益，沒有把營收成長直接等同獲利成長',
    },
    next_week_catalyst: '2026-09-09(Wed) 公開營收與客戶新品節點可驗證接單方向',
    peer_comparison: [{
      stock_id: '3037',
      name: '測試乙',
      why_candidate_is_better: '候選股基期較低且催化時間更近',
    }],
    cash_comparison: '可驗催化與反轉彈性讓一席試驗比全數現金更有資訊量',
    chip_risk: {
      role: 'risk_only',
      nomination_authority: false,
      verdict: 'WATCH',
      evidence: '籌碼只降低信念，不作為入選原因',
    },
    checkpoint: '下週營收或量價結構至少一項確認主線',
    invalidation: '催化未出現且同層領先股同步轉弱就撤回',
  }
}

function sourceRefs({ episode = SOURCE_EPISODE, selectionDate = BASE_DATE, cash = false } = {}) {
  const refs = [
    { role: 'MAINLINE', path: 'evidence/research.md', sha256: sha256('mainline') },
    {
      role: 'UNIVERSE',
      path: `${episode}/research-mainline-candidate-universe-${selectionDate}.json`,
      sha256: sha256('universe'),
    },
    { role: 'CODEX_MEMO', path: `evidence/research-mainline-codex-${selectionDate}.md`, sha256: sha256('codex') },
    { role: 'CLAUDE_MEMO', path: `evidence/research-mainline-claude-${selectionDate}.md`, sha256: sha256('claude') },
    { role: 'MUTUAL_REVIEW', path: `evidence/research-mainline-mutual-review-${selectionDate}.md`, sha256: sha256('mutual') },
  ]
  if (!cash) refs.splice(1, 0,
    { role: 'CATALYST', path: 'evidence/catalyst.json', sha256: sha256('catalyst') },
    { role: 'PEER', path: 'evidence/peer.json', sha256: sha256('peer') },
    { role: 'MARKET', path: 'evidence/market.json', sha256: sha256('market') },
  )
  return refs
}

function issuance({ cash = false } = {}) {
  return {
    contract_version: RESEARCH_MAINLINE_ISSUANCE_CONTRACT,
    strategy_id: RESEARCH_MAINLINE_STRATEGY_ID,
    episode: SOURCE_EPISODE,
    cohort_kind: 'WEEKLY',
    sequence: 1,
    status: 'FROZEN',
    selection_date: BASE_DATE,
    issued_at: `${BASE_DATE}T20:00:00+08:00`,
    evidence_as_of: BASE_DATE,
    policy_ref: policyRef(),
    execution: {
      entry_date: ENTRY_DATE,
      entry_timing: 'MONDAY_OPEN',
      friday_close_entry_allowed: false,
    },
    calls: cash
      ? [{ kind: 'CASH', reason: '沒有合格股票', reentry_checkpoint: '等待可驗催化' }]
      : [stockCall()],
    source_refs: sourceRefs({ cash }),
  }
}

function canonicalIndex(issuanceSha, { entries = null } = {}) {
  return {
    contract_version: RESEARCH_MAINLINE_INDEX_CONTRACT,
    strategy_id: RESEARCH_MAINLINE_STRATEGY_ID,
    active_policy_ref: policyRef(),
    entries: entries ?? [{
      episode: SOURCE_EPISODE,
      cohort_kind: 'WEEKLY',
      sequence: 1,
      selection_date: BASE_DATE,
      issuance_ref: {
        path: `${SOURCE_EPISODE}/research-mainline-shadow-issuance.json`,
        sha256: issuanceSha,
      },
      settlement_ref: null,
    }],
    reviews: [],
  }
}

function setupBase(t, { cash = false, indexEntries = null } = {}) {
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'settle-research-mainline-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  const source = issuance({ cash })
  const issuancePath = path.join(podcastDir, SOURCE_EPISODE, 'research-mainline-shadow-issuance.json')
  const issuanceSha = writeJson(issuancePath, source)
  writeJson(
    path.join(podcastDir, CANONICAL_RESEARCH_MAINLINE_INDEX),
    canonicalIndex(issuanceSha, { entries: indexEntries }),
  )
  fs.mkdirSync(path.join(podcastDir, REVEAL_EPISODE), { recursive: true })
  writeJson(path.join(podcastDir, REVEAL_EPISODE, 'definition-lock.json'), {
    episode: REVEAL_EPISODE.toUpperCase(),
    scoring_population: {
      codes: [STOCK_ID],
      source_episode: SOURCE_EPISODE.toUpperCase(),
    },
  })
  return { podcastDir, source }
}

function addVerifiedRevealEvidence(podcastDir) {
  const sourceSnapshot = { calls: [{ code: STOCK_ID, name: '測試甲', scored: true }] }
  const sourcePath = path.join(podcastDir, SOURCE_EPISODE, 'published-calls.json')
  const sourceSha = writeJson(sourcePath, sourceSnapshot)
  const lock = {
    episode: REVEAL_EPISODE.toUpperCase(),
    scoring_population: {
      codes: [STOCK_ID],
      source_episode: SOURCE_EPISODE.toUpperCase(),
      source_published_snapshot: {
        path: `${SOURCE_EPISODE}/published-calls.json`,
        sha256: sourceSha,
      },
    },
    evaluation_window: { start: ENTRY_DATE, end: EXIT_DATE },
    price_window: {
      start_rule: 'previous_trading_session(evaluation_window.start)',
      start_expected: BASE_DATE,
      end: EXIT_DATE,
    },
  }

  const marketDays = {}
  const sourceHashes = {}
  const rawFiles = {}
  const dailySeries = []
  for (const [index, date] of DATES.entries()) {
    const payload = marketPayloads(date, index)
    const twse = pinRaw(podcastDir, payload.twse)
    const tpex = pinRaw(podcastDir, payload.tpex)
    rawFiles[`${date}:twse`] = twse.file
    sourceHashes[date] = { twse: twse.hash, tpex: tpex.hash }
    marketDays[date] = {
      date,
      status: 'COMPLETE',
      twse: {
        url: `https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=${date.replaceAll('-', '')}&type=ALLBUT0999&response=json`,
        raw_sha256: twse.hash,
        quotes: { [STOCK_ID]: { name: '測試甲', close: payload.close } },
      },
      tpex: {
        url: `https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes?date=${encodeURIComponent(date.replaceAll('-', '/'))}&response=json`,
        raw_sha256: tpex.hash,
        quotes: { '8299': { name: '測試乙', close: 500 } },
      },
    }
    dailySeries.push({ date, open: payload.open, close: payload.close })
  }
  const calendar = sealTradingCalendar({
    contract_version: 'dual-market-session-calendar-v1',
    source_policy: 'fixture official dual market intersection',
    fetch_policy: 'force_refresh',
    observations: DATES.map((date) => ({
      date,
      status: 'COMPLETE',
      twse_source_sha256: sourceHashes[date].twse,
      tpex_source_sha256: sourceHashes[date].tpex,
    })),
  })
  const benchmarkStart = pinRaw(podcastDir, benchmarkPayload(BASE_DATE, 1000))
  const benchmarkEnd = pinRaw(podcastDir, benchmarkPayload(EXIT_DATE, 1010))
  const twseActions = pinRaw(podcastDir, {
    stat: 'OK',
    strDate: BASE_DATE.replaceAll('-', ''),
    endDate: EXIT_DATE.replaceAll('-', ''),
    fields: ['資料日期', '股票代號', '權值+息值', '權/息', '詳細資料'],
    data: [],
  })
  const reduction = pinRaw(podcastDir, {
    stat: 'OK',
    title: '上市公司減資恢復買賣參考價格',
    strDate: '20250911',
    endDate: '20260911',
    fields: ['恢復買賣日期', '股票代號'],
    data: [],
  })
  const parValue = pinRaw(podcastDir, {
    stat: 'OK',
    title: '上市公司變更股票面額恢復買賣參考價格',
    params: {
      action: 'TWTB8U',
      startDate: '20250911',
      endDate: '20260911',
      response: 'json',
    },
    fields: ['恢復買賣日期', '股票代號'],
    data: [],
  })
  const tpexSuspension = pinRaw(podcastDir, [{
    SecuritiesCompanyCode: '9999',
    DateOfSuspendedTrading: '1150101',
    DateOfResumedTrading: '1150102',
  }])
  const scan = buildRevealScanContract({
    episodeArg: REVEAL_EPISODE,
    lock,
    sourceCalls: sourceSnapshot.calls,
    calendar,
    marketDays,
    benchmark: {
      name: '發行量加權股價報酬指數',
      start_date: BASE_DATE,
      start_value: 1000,
      end_date: EXIT_DATE,
      end_value: 1010,
      return_pct: 1,
      source_urls: [
        `https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=${BASE_DATE.replaceAll('-', '')}&type=IND&response=json`,
        `https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=${EXIT_DATE.replaceAll('-', '')}&type=IND&response=json`,
      ],
      raw_sha256: [benchmarkStart.hash, benchmarkEnd.hash],
    },
    corporateActions: [],
    corporateActionSources: [{
      source_id: 'twse_corporate_actions',
      dataset: 'TWSE TWT49U/TWT49UDetail',
      url: `https://www.twse.com.tw/rwd/zh/exRight/TWT49U?startDate=${BASE_DATE.replaceAll('-', '')}&endDate=${EXIT_DATE.replaceAll('-', '')}&response=json`,
      raw_sha256: twseActions.hash,
    }],
    exclusionChecks: {
      twse_reduction_resume_rows: 0,
      twse_par_value_resume_rows: 0,
      tpex_target_suspension_rows: 0,
      sources: [{
        dataset: 'TWSE TWTAUU',
        url: 'https://www.twse.com.tw/exchangeReport/TWTAUU?startDate=20250911&endDate=20260911&response=json',
        raw_sha256: reduction.hash,
      }, {
        dataset: 'TWSE TWTB8U',
        url: 'https://www.twse.com.tw/exchangeReport/TWTB8U?startDate=20250911&endDate=20260911&response=json',
        raw_sha256: parValue.hash,
      }, {
        dataset: 'TPEx tpex_spendi_history',
        url: 'https://www.tpex.org.tw/openapi/v1/tpex_spendi_history',
        raw_sha256: tpexSuspension.hash,
      }],
    },
  })
  const daily = {
    episode: REVEAL_EPISODE,
    base_day: BASE_DATE,
    price_window: { start: BASE_DATE, end: EXIT_DATE },
    observation_window: { start: ENTRY_DATE, end: EXIT_DATE },
    official_trading_days: 5,
    official_source_sha256: Object.fromEntries(DATES.map((date) => [date, sourceHashes[date]])),
    series: { [STOCK_ID]: dailySeries },
  }
  writeJson(path.join(podcastDir, REVEAL_EPISODE, 'definition-lock.json'), lock)
  writeJson(path.join(podcastDir, REVEAL_EPISODE, 'reveal-scan-contract.json'), scan)
  writeJson(path.join(podcastDir, REVEAL_EPISODE, 'reveal-daily.json'), daily)
  return { rawFiles }
}

test('reveal episode lock 推回 source issuance，機械結算 Monday open 到 Friday close 並更新 index SHA', (t) => {
  const fx = setupBase(t)
  addVerifiedRevealEvidence(fx.podcastDir)
  const result = settleResearchMainline({
    podcastDir: fx.podcastDir,
    revealEpisode: REVEAL_EPISODE,
    now: '2026-09-11T15:00:00+08:00',
    write: true,
  })
  assert.equal(result.skipped, false)
  assert.equal(result.episode, SOURCE_EPISODE)
  assert.equal(result.reveal_episode, REVEAL_EPISODE)
  assert.equal(result.settlement.status, 'CLOSED_POSITIONS')
  assert.equal(result.settlement.price_evidence_ref.path, `${REVEAL_EPISODE}/reveal-daily.json`)
  assert.deepEqual(result.settlement.results[0].entry_price_source, { date: ENTRY_DATE, field: 'open' })
  assert.deepEqual(result.settlement.results[0].exit_price_source, { date: EXIT_DATE, field: 'close' })
  assert.equal(result.settlement.results[0].entry_price, 100)
  assert.equal(result.settlement.results[0].exit_price, 105)
  assert.equal(result.settlement.results[0].return_pct, 5)
  assert.equal(result.settlement.results[0].verdict, '平手')
  assert.deepEqual(
    {
      cash: result.settlement.results[0].adjustment.cash_distribution_per_entry_share,
      factor: result.settlement.results[0].adjustment.exit_share_factor,
    },
    { cash: 0, factor: 1 },
  )
  assert.match(result.settlement.results[0].adjustment.evidence, /reveal-scan-contract\.json sha256=.*明確無 action/u)

  const settlementFile = path.join(fx.podcastDir, SOURCE_EPISODE, RESEARCH_MAINLINE_SETTLEMENT_BASENAME)
  const settlementRaw = fs.readFileSync(settlementFile)
  assert.equal(sha256(settlementRaw), result.settlement_ref.sha256)
  const index = JSON.parse(fs.readFileSync(path.join(fx.podcastDir, CANONICAL_RESEARCH_MAINLINE_INDEX), 'utf8'))
  assert.deepEqual(index.entries[0].settlement_ref, result.settlement_ref)
})

test('source episode 未被 index 登記時是成功 SKIP，不建立 MISSED 或 settlement', (t) => {
  const fx = setupBase(t, { indexEntries: [] })
  const before = fs.readFileSync(path.join(fx.podcastDir, CANONICAL_RESEARCH_MAINLINE_INDEX))
  const result = settleResearchMainline({
    podcastDir: fx.podcastDir,
    revealEpisode: REVEAL_EPISODE,
    now: '2026-09-11T15:00:00+08:00',
    write: true,
  })
  assert.equal(result.skipped, true)
  assert.equal(result.skip_reason, 'SOURCE_EPISODE_NOT_INDEXED')
  assert.equal(
    fs.existsSync(path.join(fx.podcastDir, SOURCE_EPISODE, RESEARCH_MAINLINE_SETTLEMENT_BASENAME)),
    false,
  )
  assert.deepEqual(fs.readFileSync(path.join(fx.podcastDir, CANONICAL_RESEARCH_MAINLINE_INDEX)), before)
})

test('已標 settlement 的 index 只有 current canonical bytes 通過才准 SKIP', (t) => {
  const fx = setupBase(t)
  const indexPath = path.join(fx.podcastDir, CANONICAL_RESEARCH_MAINLINE_INDEX)
  const index = JSON.parse(fs.readFileSync(indexPath, 'utf8'))
  index.entries[0].settlement_ref = {
    path: `${SOURCE_EPISODE}/${RESEARCH_MAINLINE_SETTLEMENT_BASENAME}`,
    sha256: 'f'.repeat(64),
  }
  writeJson(indexPath, index)
  assert.throws(
    () => settleResearchMainline({
      podcastDir: fx.podcastDir,
      revealEpisode: REVEAL_EPISODE,
      now: '2026-09-11T15:00:00+08:00',
      write: true,
    }),
    /indexed settlement 不存在/u,
  )
})

test('EP50 window 尚未發生時整筆拒絕，不能預造價格或改 index', (t) => {
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'settle-research-mainline-future-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  const pilot = {
    ...issuance(),
    episode: 'ep50',
    cohort_kind: 'PILOT',
    sequence: 0,
    selection_date: '2026-08-30',
    issued_at: '2026-08-30T15:23:17+08:00',
    evidence_as_of: '2026-08-30',
    execution: {
      entry_date: '2026-08-31',
      entry_timing: 'MONDAY_OPEN',
      friday_close_entry_allowed: false,
    },
    calls: [{ ...stockCall(), next_week_catalyst: '2026-09-01(Tue) 公司活動可驗證需求方向' }],
    source_refs: sourceRefs({ episode: 'ep50', selectionDate: '2026-08-30' }),
  }
  const issuanceSha = writeJson(path.join(podcastDir, 'ep50', 'research-mainline-shadow-issuance.json'), pilot)
  const index = canonicalIndex(issuanceSha, { entries: [{
    episode: 'ep50',
    cohort_kind: 'PILOT',
    sequence: 0,
    selection_date: '2026-08-30',
    issuance_ref: { path: 'ep50/research-mainline-shadow-issuance.json', sha256: issuanceSha },
    settlement_ref: null,
  }] })
  const indexPath = path.join(podcastDir, CANONICAL_RESEARCH_MAINLINE_INDEX)
  writeJson(indexPath, index)
  writeJson(path.join(podcastDir, 'ep52', 'definition-lock.json'), {
    episode: 'EP52',
    scoring_population: { codes: [STOCK_ID], source_episode: 'EP50' },
  })
  const before = fs.readFileSync(indexPath)
  assert.throws(
    () => settleResearchMainline({
      podcastDir,
      revealEpisode: 'ep52',
      now: '2026-08-30T20:00:00+08:00',
      write: true,
    }),
    /尚未到 2026-09-04\(Fri\).*禁止預造/u,
  )
  assert.deepEqual(fs.readFileSync(indexPath), before)
  assert.equal(fs.existsSync(path.join(podcastDir, 'ep50', RESEARCH_MAINLINE_SETTLEMENT_BASENAME)), false)
})

test('已登記 cohort 缺官方 raw 或 reveal-daily 時 fail closed 且零 mutation', (t) => {
  const fx = setupBase(t)
  const before = fs.readFileSync(path.join(fx.podcastDir, CANONICAL_RESEARCH_MAINLINE_INDEX))
  assert.throws(
    () => settleResearchMainline({
      podcastDir: fx.podcastDir,
      revealEpisode: REVEAL_EPISODE,
      now: '2026-09-11T15:00:00+08:00',
      write: true,
    }),
    /reveal-daily\.json.*不存在/u,
  )
  assert.deepEqual(fs.readFileSync(path.join(fx.podcastDir, CANONICAL_RESEARCH_MAINLINE_INDEX)), before)
  assert.equal(
    fs.existsSync(path.join(fx.podcastDir, SOURCE_EPISODE, RESEARCH_MAINLINE_SETTLEMENT_BASENAME)),
    false,
  )
})

test('pinned official raw 漂移時不得相信 reveal-daily current JSON', (t) => {
  const fx = setupBase(t)
  const evidence = addVerifiedRevealEvidence(fx.podcastDir)
  fs.appendFileSync(evidence.rawFiles[`${ENTRY_DATE}:twse`], ' ')
  const before = fs.readFileSync(path.join(fx.podcastDir, CANONICAL_RESEARCH_MAINLINE_INDEX))
  assert.throws(
    () => settleResearchMainline({
      podcastDir: fx.podcastDir,
      revealEpisode: REVEAL_EPISODE,
      now: '2026-09-11T15:00:00+08:00',
      write: true,
    }),
    /官方 raw 回讀.*raw.*SHA.*不一致/u,
  )
  assert.deepEqual(fs.readFileSync(path.join(fx.podcastDir, CANONICAL_RESEARCH_MAINLINE_INDEX)), before)
})

test('adjustment 只有已驗 scan 明確無公司行動才准填 0/1', () => {
  const options = {
    entryDate: ENTRY_DATE,
    exitDate: EXIT_DATE,
    scanPath: `${REVEAL_EPISODE}/reveal-scan-contract.json`,
    scanSha256: 'a'.repeat(64),
  }
  assert.deepEqual(
    deriveAdjustmentFromVerifiedScanRow({ id: STOCK_ID, corporate_action_flag: false }, options),
    {
      cash_distribution_per_entry_share: 0,
      exit_share_factor: 1,
      evidence: `${REVEAL_EPISODE}/reveal-scan-contract.json sha256=${'a'.repeat(64)} 已重播官方公司行動來源；${ENTRY_DATE}(Mon)→${EXIT_DATE}(Fri) 明確無 action，故 cash=0、factor=1`,
    },
  )
  assert.throws(
    () => deriveAdjustmentFromVerifiedScanRow({
      id: STOCK_ID,
      corporate_action_flag: true,
      corporate_actions: [{
        code: STOCK_ID,
        date: '2026-09-09',
        source_evidence_id: 'twse_corporate_actions',
      }],
    }, options),
    /有公司行動.*需專用調整資料.*禁止猜 0\/1/u,
  )
})

test('CASH cohort 不需要價格 fallback，但仍等 Friday close 後才正式結算', (t) => {
  const fx = setupBase(t, { cash: true })
  const result = settleResearchMainline({
    podcastDir: fx.podcastDir,
    revealEpisode: REVEAL_EPISODE,
    now: '2026-09-11T15:00:00+08:00',
    write: true,
  })
  assert.equal(result.settlement.status, 'CLOSED_CASH')
  assert.equal(result.settlement.price_evidence_ref, null)
  assert.deepEqual(result.settlement.results, [])
  assert.match(result.settlement.reason, /不灌成失準/u)
})
