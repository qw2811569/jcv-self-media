import assert from 'node:assert/strict'
import test from 'node:test'

import {
  RESEARCH_MAINLINE_SETTLEMENT_DIRECTION,
  RESEARCH_MAINLINE_SETTLEMENT_THRESHOLD,
  RESEARCH_MAINLINE_SETTLEMENT_THRESHOLD_V2,
  evaluateResearchMainlineSettlementProfile,
  researchMainlineSettlementProfileProblems,
  researchMainlineSettlementRuleCopy,
} from './research-mainline-settlement-profile.mjs'

const profile = {
  direction: RESEARCH_MAINLINE_SETTLEMENT_DIRECTION,
  tie_policy: 'research_mainline_policy',
  large_hit_policy: 'none',
  threshold: { ...RESEARCH_MAINLINE_SETTLEMENT_THRESHOLD },
  policy_ref: {
    path: 'data/strategy-evaluation/research-mainline-shadow-policy-v1.json',
    version: 'research-mainline-shadow-v1',
    sha256: 'a'.repeat(64),
  },
  issuance_ref: {
    path: 'ep50/research-mainline-shadow-issuance.json',
    sha256: 'b'.repeat(64),
  },
}

test('研究主線 profile 的四個邊界與 settlement 一致', () => {
  assert.equal(evaluateResearchMainlineSettlementProfile(profile, { return_pct: 4.9999, verdict: '失準' }), '失準')
  assert.equal(evaluateResearchMainlineSettlementProfile(profile, { return_pct: 5, verdict: '平手' }), '平手')
  assert.equal(evaluateResearchMainlineSettlementProfile(profile, { return_pct: 10, verdict: '平手' }), '平手')
  assert.equal(evaluateResearchMainlineSettlementProfile(profile, { return_pct: 10.0001, verdict: '中' }), '中')
  assert.equal(evaluateResearchMainlineSettlementProfile(profile, { return_pct: 20, verdict: '大中' }), '大中')
})

test('研究主線 profile 不得偷換為舊 Q1 超額報酬尺', () => {
  const wrong = structuredClone(profile)
  wrong.direction = 'outperform'
  wrong.threshold = {
    metric: 'excess_return_vs_taiex_total_return_pp',
    hit: 'excess > +2',
    partial: '-2 <= excess <= +2',
    miss: 'excess < -2',
  }
  assert.match(researchMainlineSettlementProfileProblems(wrong).join('\n'), /research_mainline_settlement/u)
})

test('開獎時 settlement verdict 與 return_pct 不一致就 fail closed', () => {
  assert.throws(
    () => evaluateResearchMainlineSettlementProfile(profile, { return_pct: 12, verdict: '平手' }),
    /應為 中/u,
  )
})

test('v2 首個交易日開盤採自己的 metric；v1 週一 metric 不得混入', () => {
  const v2 = structuredClone(profile)
  v2.threshold = { ...RESEARCH_MAINLINE_SETTLEMENT_THRESHOLD_V2 }
  v2.metric = RESEARCH_MAINLINE_SETTLEMENT_THRESHOLD_V2.metric
  v2.policy_ref.path = 'data/strategy-evaluation/research-mainline-shadow-policy-v2.json'
  v2.policy_ref.version = 'research-mainline-shadow-v2'
  assert.deepEqual(researchMainlineSettlementProfileProblems(v2), [])
  assert.equal(evaluateResearchMainlineSettlementProfile(v2, { return_pct: 12, verdict: '中' }), '中')
  assert.match(researchMainlineSettlementRuleCopy(v2.threshold), /首個交易日開盤/u)
  v2.threshold = { ...RESEARCH_MAINLINE_SETTLEMENT_THRESHOLD }
  assert.match(researchMainlineSettlementProfileProblems(v2).join('\n'), /門檻必須 exact/u)
  v2.threshold = { ...RESEARCH_MAINLINE_SETTLEMENT_THRESHOLD_V2 }
  v2.metric = RESEARCH_MAINLINE_SETTLEMENT_THRESHOLD.metric
  assert.match(researchMainlineSettlementProfileProblems(v2).join('\n'), /profile\.metric 必須等於/u)
})
