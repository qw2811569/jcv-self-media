import test from 'node:test'
import assert from 'node:assert/strict'
import { evaluateQ4ReturnBand, q4ReturnBandProblems } from './q4-return-band.mjs'

const profile = {
  direction: 'risk_reward_no_position_return_band',
  tie_policy: 'published_total_return_band',
  large_hit_policy: 'none',
  threshold: {
    metric: 'individual_total_return_adjusted_pct',
    hit_lt: 5,
    tie_gte: 5,
    tie_lte: 10,
    miss_gt: 10,
  },
}

test('Q4 入場誘因尺使用 reveal adj_pct 精度並遵守 5%／10% 閉區間', () => {
  assert.equal(evaluateQ4ReturnBand(profile, 4.9999), '中')
  assert.equal(evaluateQ4ReturnBand(profile, 5), '平手')
  assert.equal(evaluateQ4ReturnBand(profile, 5.0001), '平手')
  assert.equal(evaluateQ4ReturnBand(profile, 10), '平手')
  assert.equal(evaluateQ4ReturnBand(profile, 10.0001), '失準')
})

test('Q4 入場誘因尺只接受數值型還原總報酬且不容許門檻有洞', () => {
  const wrongMetric = structuredClone(profile)
  wrongMetric.threshold.metric = 'excess_return_vs_taiex_total_return_pp'
  assert.match(q4ReturnBandProblems(wrongMetric).join('\n'), /individual_total_return_adjusted_pct/)

  const hole = structuredClone(profile)
  hole.threshold.tie_gte = 5.1
  assert.match(q4ReturnBandProblems(hole).join('\n'), /門檻有洞或重疊/)

  const missingLargeHitPolicy = structuredClone(profile)
  delete missingLargeHitPolicy.large_hit_policy
  assert.match(q4ReturnBandProblems(missingLargeHitPolicy).join('\n'), /large_hit_policy=.*none/)
})

test('Q4 入場誘因尺拒絕四捨五入後的字串與非有限值', () => {
  assert.throws(() => evaluateQ4ReturnBand(profile, '5.7'), /不是有限數/)
  assert.throws(() => evaluateQ4ReturnBand(profile, Number.NaN), /不是有限數/)
})
