import { strictFinite, describeValue } from './strict-number.mjs'

export const Q4_RETURN_BAND_DIRECTION = 'risk_reward_no_position_return_band'
export const Q4_RETURN_BAND_METRIC = 'individual_total_return_adjusted_pct'

export const q4ReturnBandProblems = (profile) => {
  const problems = []
  if (profile?.direction !== Q4_RETURN_BAND_DIRECTION) {
    problems.push(`direction=${JSON.stringify(profile?.direction)} 不是 ${Q4_RETURN_BAND_DIRECTION}`)
  }
  if (profile?.large_hit_policy !== 'none') {
    problems.push(`large_hit_policy=${JSON.stringify(profile?.large_hit_policy)} 必須是 none`)
  }
  const threshold = profile?.threshold
  if (!threshold || typeof threshold !== 'object' || Array.isArray(threshold)) {
    return [...problems, 'threshold 必須是 typed object']
  }
  if (threshold.metric !== Q4_RETURN_BAND_METRIC) {
    problems.push(`threshold.metric=${JSON.stringify(threshold.metric)} 不是 ${Q4_RETURN_BAND_METRIC}`)
  }
  const fields = ['hit_lt', 'tie_gte', 'tie_lte', 'miss_gt']
  const values = Object.fromEntries(fields.map((field) => [field, strictFinite(threshold[field])]))
  for (const field of fields) {
    if (values[field] === null) problems.push(`threshold.${field}=${describeValue(threshold[field])} 不是有限數`)
  }
  if (problems.length) return problems
  if (values.hit_lt !== values.tie_gte) problems.push('hit_lt 與 tie_gte 必須相同，否則門檻有洞或重疊')
  if (values.tie_lte !== values.miss_gt) problems.push('tie_lte 與 miss_gt 必須相同，否則門檻有洞或重疊')
  if (!(values.tie_gte < values.tie_lte)) problems.push('平手帶下界必須小於上界')
  return problems
}

export const evaluateQ4ReturnBand = (profile, adjustedReturnPct) => {
  const problems = q4ReturnBandProblems(profile)
  if (problems.length) throw new TypeError(problems.join('；'))
  const value = strictFinite(adjustedReturnPct)
  if (value === null) {
    throw new TypeError(`adjusted_return_pct=${describeValue(adjustedReturnPct)} 不是有限數`)
  }
  const threshold = profile.threshold
  if (value < threshold.hit_lt) return '中'
  if (value >= threshold.tie_gte && value <= threshold.tie_lte) return '平手'
  if (value > threshold.miss_gt) return '失準'
  throw new RangeError(`Q4 return band 尺有洞（adjusted_return_pct=${value}）`)
}
