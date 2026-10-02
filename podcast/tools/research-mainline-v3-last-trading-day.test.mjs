import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

import {
  RESEARCH_MAINLINE_ISSUANCE_CONTRACT_V3,
  RESEARCH_MAINLINE_SETTLEMENT_CONTRACT,
  RESEARCH_MAINLINE_STRATEGY_ID,
  parseResearchMainlineTradingCalendar,
  resolveResearchMainlineExecutionWindow,
  validateResearchMainlineIssuance,
  validateResearchMainlineSettlement,
} from './lib/research-mainline-strategy.mjs'
import { loadResearchMainlinePolicyLineage, expectedResearchMainlinePolicyEntry } from './lib/research-mainline-lineage.mjs'
import { researchMainlineSettlementProfileProblems } from './lib/research-mainline-settlement-profile.mjs'
import { confirmedDualMarketClosure, requiredClosureRecheck } from './lib/market-closure.mjs'
import { deriveAdjustmentFromVerifiedScanRow } from './settle-research-mainline.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const raw = rel => readFileSync(join(root, rel))
const hash = data => createHash('sha256').update(data).digest('hex')
const calendarRaw = readFileSync(join(root, 'tools/fixtures/research-mainline/twse-holiday-schedule-2026.json'))
const calendar = parseResearchMainlineTradingCalendar(calendarRaw)
const policy = JSON.parse(raw('data/strategy-evaluation/research-mainline-shadow-policy-v3.json'))
const index = JSON.parse(raw('data/strategy-evaluation/research-mainline-shadow-index.json'))
const policyRef = index.active_policy_ref

function issuance() {
  const episode = 'ep60'
  const selectionDate = '2026-10-02'
  const refs = ['MAINLINE', 'UNIVERSE', 'CODEX_MEMO', 'CLAUDE_MEMO', 'MUTUAL_REVIEW'].map(role => ({
    role,
    path: `${episode}/${role === 'MAINLINE' ? `research-mainline-thesis-${selectionDate}.md`
      : role === 'UNIVERSE' ? `research-mainline-candidate-universe-${selectionDate}.json`
        : role === 'CODEX_MEMO' ? `research-mainline-codex-${selectionDate}.md`
          : role === 'CLAUDE_MEMO' ? `research-mainline-claude-${selectionDate}.md`
            : `research-mainline-mutual-review-${selectionDate}.md`}`,
    sha256: hash(role),
  }))
  refs.push({ role: 'CALENDAR', path: `${episode}/research-mainline-trading-calendar-${selectionDate}.json`, sha256: hash(calendarRaw) })
  return {
    contract_version: RESEARCH_MAINLINE_ISSUANCE_CONTRACT_V3,
    strategy_id: RESEARCH_MAINLINE_STRATEGY_ID,
    episode,
    cohort_kind: 'WEEKLY',
    sequence: 5,
    status: 'FROZEN',
    selection_date: selectionDate,
    issued_at: '2026-10-02T20:00:00+08:00',
    evidence_as_of: selectionDate,
    policy_ref: policyRef,
    execution: {
      entry_date: '2026-10-05', entry_timing: 'FIRST_TRADING_DAY_OPEN',
      exit_date: '2026-10-08', skipped_closed_dates: ['2026-10-09'],
      friday_close_entry_allowed: false,
    },
    calls: [{ kind: 'CASH', reason: '本測試只驗證結算時計，不代選股票', reentry_checkpoint: '下次核對' }],
    source_refs: refs,
  }
}

test('v3 lineage 向後生效，v1/v2 舊週仍走當時 policy', () => {
  const lineage = loadResearchMainlinePolicyLineage({ podcastDir: root, activeRef: policyRef })
  assert.deepEqual(lineage.map(row => row.policy.policy_version), [
    'research-mainline-shadow-v3', 'research-mainline-shadow-v2', 'research-mainline-shadow-v1',
  ])
  assert.equal(expectedResearchMainlinePolicyEntry(lineage, { episode: 'ep58', selection_date: '2026-09-25' }).policy.policy_version, 'research-mainline-shadow-v2')
  assert.equal(expectedResearchMainlinePolicyEntry(lineage, { episode: 'ep60', selection_date: '2026-10-02' }).policy.policy_version, 'research-mainline-shadow-v3')
})

test('週五休市不阻止選股：官方日曆推 10/5 開盤至 10/8 收盤；v2 仍 BLOCK', () => {
  assert.equal(confirmedDualMarketClosure('2026-10-09')?.last_complete_session, '2026-10-08')
  assert.match(requiredClosureRecheck('2026-10-09'), /2026-10-08/u)
  assert.doesNotMatch(requiredClosureRecheck('2026-10-09'), /2026-09-24/u)
  assert.deepEqual(resolveResearchMainlineExecutionWindow({
    selectionDate: '2026-10-02', entryTiming: 'FIRST_TRADING_DAY_OPEN',
    exitRule: policy.calendar_contract.exit_rule, calendar,
  }), { entry_date: '2026-10-05', exit_date: '2026-10-08', skipped_closed_dates: ['2026-10-09'] })
  assert.throws(() => resolveResearchMainlineExecutionWindow({
    selectionDate: '2026-10-02', entryTiming: 'FIRST_TRADING_DAY_OPEN', calendar,
  }), /週五休市的結算規則/u)
})

test('日曆邊界：僅週五開市用當日開收盤；整週休市歸規則缺口，不誤報日曆證據壞掉', () => {
  const rows = JSON.parse(calendarRaw)
  for (const [date, weekday] of [['1151005', '一'], ['1151006', '二'], ['1151007', '三'], ['1151008', '四']]) {
    rows.push({ Name: '測試休市', Date: date, Weekday: weekday, Description: '依規定放假1日。' })
  }
  const closed = parseResearchMainlineTradingCalendar(JSON.stringify(rows))
  assert.throws(() => resolveResearchMainlineExecutionWindow({
    selectionDate: '2026-10-02', entryTiming: 'FIRST_TRADING_DAY_OPEN',
    exitRule: 'LAST_TWSE_TRADING_DAY_OF_WEEK_CLOSE', calendar: closed,
  }), error => error.code === 'CALENDAR_RULING_REQUIRED')
  const fridayOnly = parseResearchMainlineTradingCalendar(JSON.stringify(rows.filter(row => row.Date !== '1151009')))
  assert.deepEqual(resolveResearchMainlineExecutionWindow({
    selectionDate: '2026-10-02', entryTiming: 'FIRST_TRADING_DAY_OPEN',
    exitRule: 'LAST_TWSE_TRADING_DAY_OF_WEEK_CLOSE', calendar: fridayOnly,
  }), { entry_date: '2026-10-09', exit_date: '2026-10-09', skipped_closed_dates: [
    '2026-10-05', '2026-10-06', '2026-10-07', '2026-10-08',
  ] })
})

test('v3 issuance 與結算必須釘住最後交易日，不准偷填休市週五', () => {
  const valid = issuance()
  assert.equal(validateResearchMainlineIssuance(valid, { policy, calendar }), valid)
  const wrong = structuredClone(valid)
  wrong.execution.exit_date = '2026-10-09'
  assert.throws(() => validateResearchMainlineIssuance(wrong, { policy, calendar }), /日曆推導的出場日/u)
  const settlement = {
    contract_version: RESEARCH_MAINLINE_SETTLEMENT_CONTRACT,
    strategy_id: RESEARCH_MAINLINE_STRATEGY_ID,
    episode: 'ep60', cohort_kind: 'WEEKLY', sequence: 5,
    settled_at: '2026-10-08T18:00:00+08:00',
    issuance_ref: { path: 'ep60/research-mainline-shadow-issuance.json', sha256: hash('issuance') },
    price_evidence_ref: null,
    status: 'CLOSED_CASH',
    window: { entry_date: '2026-10-05', exit_date: '2026-10-08', entry_price_basis: 'OPEN', exit_price_basis: 'CLOSE' },
    results: [], reason: '事前正式發行 CASH', source_refs: [],
  }
  assert.equal(validateResearchMainlineSettlement(settlement, { issuance: valid, calendar }), settlement)
  settlement.window.exit_date = '2026-10-09'
  assert.throws(() => validateResearchMainlineSettlement(settlement, { issuance: valid, calendar }), /政策出場日不一致/u)
})

test('v3 開獎 profile 只接受最後交易日 metric，不能沿用 v2 週五時計', () => {
  const threshold = { ...policy.verdict_contract }
  const profile = {
    direction: 'research_mainline_settlement', metric: threshold.metric,
    tie_policy: 'research_mainline_policy', large_hit_policy: 'none', threshold,
    policy_ref: policyRef,
    issuance_ref: { path: 'ep60/research-mainline-shadow-issuance.json', sha256: hash('issuance') },
  }
  assert.deepEqual(researchMainlineSettlementProfileProblems(profile), [])
  profile.threshold.metric = 'first_trading_day_open_to_friday_close_return_pct'
  assert.ok(researchMainlineSettlementProfileProblems(profile).some(problem => /門檻/u.test(problem)))
})

test('v3 settlement 證據不把 10/08(Thu) 錯標成 Friday', () => {
  const adjustment = deriveAdjustmentFromVerifiedScanRow({ id: '3189', corporate_action_flag: false }, {
    entryDate: '2026-10-05', exitDate: '2026-10-08',
    scanPath: 'ep62/reveal-scan-contract.json', scanSha256: hash('verified scan'),
  })
  assert.match(adjustment.evidence, /2026-10-08\(Thu\)/u)
  assert.doesNotMatch(adjustment.evidence, /2026-10-08\(Fri\)/u)
})
