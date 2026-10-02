import { isDeepStrictEqual } from 'node:util'

import { deriveResearchMainlineVerdict } from './research-mainline-strategy.mjs'
import { strictFinite, describeValue } from './strict-number.mjs'

export const RESEARCH_MAINLINE_SETTLEMENT_DIRECTION = 'research_mainline_settlement'
export const RESEARCH_MAINLINE_SETTLEMENT_METRIC = 'monday_open_to_friday_close_return_pct'
export const RESEARCH_MAINLINE_SETTLEMENT_METRIC_V2 = 'first_trading_day_open_to_friday_close_return_pct'
export const RESEARCH_MAINLINE_SETTLEMENT_METRIC_V3 = 'first_trading_day_open_to_last_trading_day_close_return_pct'

export const RESEARCH_MAINLINE_SETTLEMENT_THRESHOLD = Object.freeze({
  metric: RESEARCH_MAINLINE_SETTLEMENT_METRIC,
  large_hit_min_inclusive: 20,
  hit_min_exclusive: 10,
  hit_max_exclusive: 20,
  tie_min_inclusive: 5,
  tie_max_inclusive: 10,
  miss_max_exclusive: 5,
})
export const RESEARCH_MAINLINE_SETTLEMENT_THRESHOLD_V2 = Object.freeze({
  ...RESEARCH_MAINLINE_SETTLEMENT_THRESHOLD,
  metric: RESEARCH_MAINLINE_SETTLEMENT_METRIC_V2,
})
export const RESEARCH_MAINLINE_SETTLEMENT_THRESHOLD_V3 = Object.freeze({
  ...RESEARCH_MAINLINE_SETTLEMENT_THRESHOLD,
  metric: RESEARCH_MAINLINE_SETTLEMENT_METRIC_V3,
})

export const RESEARCH_MAINLINE_SELECTION_RULE_COPY =
  '供應鏈位置 · 獲利品質 · 預期差 · 下週催化 · 同層比較'

export const researchMainlineSettlementRuleCopy = (
  threshold = RESEARCH_MAINLINE_SETTLEMENT_THRESHOLD,
) => (
  `${threshold.metric === RESEARCH_MAINLINE_SETTLEMENT_METRIC ? '週一開盤' : '該週首個交易日開盤'}→${threshold.metric === RESEARCH_MAINLINE_SETTLEMENT_METRIC_V3 ? '最後交易日' : '週五'}收盤：低於 ${threshold.miss_max_exclusive}% 失準 · `
  + `${threshold.tie_min_inclusive}%–${threshold.tie_max_inclusive}% 平手 · `
  + `超過 ${threshold.hit_min_exclusive}%、未滿 ${threshold.large_hit_min_inclusive}% 中 · `
  + `${threshold.large_hit_min_inclusive}% 以上大中`
)

export const researchMainlineQ1RuleCopy = (
  threshold = RESEARCH_MAINLINE_SETTLEMENT_THRESHOLD,
) => `${RESEARCH_MAINLINE_SELECTION_RULE_COPY} ${researchMainlineSettlementRuleCopy(threshold)}`

const SHA256 = /^[a-f0-9]{64}$/u

export const researchMainlineSettlementProfileProblems = (profile) => {
  const problems = []
  const version = profile?.policy_ref?.version
  const expectedThreshold = version === 'research-mainline-shadow-v3'
    ? RESEARCH_MAINLINE_SETTLEMENT_THRESHOLD_V3
    : version === 'research-mainline-shadow-v2'
      ? RESEARCH_MAINLINE_SETTLEMENT_THRESHOLD_V2
      : RESEARCH_MAINLINE_SETTLEMENT_THRESHOLD
  if (profile?.direction !== RESEARCH_MAINLINE_SETTLEMENT_DIRECTION) {
    problems.push(`direction=${JSON.stringify(profile?.direction)} 不是 ${RESEARCH_MAINLINE_SETTLEMENT_DIRECTION}`)
  }
  if (profile?.tie_policy !== 'research_mainline_policy') {
    problems.push(`tie_policy=${JSON.stringify(profile?.tie_policy)} 必須是 research_mainline_policy`)
  }
  if (profile?.large_hit_policy !== 'none') {
    problems.push(`large_hit_policy=${JSON.stringify(profile?.large_hit_policy)} 必須是 none`)
  }
  if (!isDeepStrictEqual(profile?.threshold, expectedThreshold)) {
    problems.push('門檻必須 exact 等於研究主線政策：<5 失準、5..10 平手、>10..<20 中、>=20 大中')
  }
  if ((version !== 'research-mainline-shadow-v1' || profile?.metric !== undefined) && profile?.metric !== expectedThreshold.metric) {
    problems.push(`profile.metric 必須等於 ${expectedThreshold.metric}`)
  }
  for (const [field, expectedSuffix] of [
    ['policy_ref', `research-mainline-shadow-policy-${version === 'research-mainline-shadow-v3' ? 'v3' : version === 'research-mainline-shadow-v2' ? 'v2' : 'v1'}.json`],
    ['issuance_ref', 'research-mainline-shadow-issuance.json'],
  ]) {
    const ref = profile?.[field]
    if (!ref || typeof ref !== 'object' || Array.isArray(ref)) {
      problems.push(`${field} 必須是 artifact ref`)
      continue
    }
    if (typeof ref.path !== 'string' || !ref.path.endsWith(expectedSuffix)) {
      problems.push(`${field}.path 必須指向 ${expectedSuffix}`)
    }
    if (!SHA256.test(String(ref.sha256 ?? ''))) {
      problems.push(`${field}.sha256 必須是小寫 64 位 sha256`)
    }
  }
  if (profile?.policy_ref && !['research-mainline-shadow-v1', 'research-mainline-shadow-v2', 'research-mainline-shadow-v3'].includes(version)) {
    problems.push('policy_ref.version 必須是 research-mainline-shadow-v1/v2/v3')
  }
  return problems
}

export const evaluateResearchMainlineSettlementProfile = (profile, settlementResult) => {
  const problems = researchMainlineSettlementProfileProblems(profile)
  if (problems.length) throw new TypeError(problems.join('；'))
  const returnPct = strictFinite(settlementResult?.return_pct)
  if (returnPct === null) {
    throw new TypeError(`settlement return_pct=${describeValue(settlementResult?.return_pct)} 不是有限數`)
  }
  const expected = deriveResearchMainlineVerdict(returnPct)
  if (settlementResult?.verdict !== expected) {
    throw new TypeError(`settlement verdict=${settlementResult?.verdict ?? '(missing)'}，${returnPct}% 應為 ${expected}`)
  }
  return expected
}
