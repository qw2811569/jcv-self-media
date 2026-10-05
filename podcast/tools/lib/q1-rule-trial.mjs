import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'

export const Q1_TRIAL_CONTRACT = 'rule-trial-q1-scanner-q234-v1'
export const Q1_TRIAL_PROFILE_ID = 'quadrants-v2.q1-rule-trial@1'
export const Q1_TRIAL_POLICY_PATH = 'data/strategy-evaluation/q1-rule-trial-policy-v1.json'
export const Q1_TRIAL_PROFILE = Object.freeze({ direction: 'outperform', threshold: {
  metric: 'excess_return_vs_taiex_total_return_pp', hit: 'excess > +2',
  partial: '-2 <= excess <= +2', miss: 'excess < -2',
}, return_basis: 'previous_close_to_friday_close_total_return',
  note: 'EP62 起埋伏規則試行；公開計分沿用其他三格收盤窗，首交易日開盤成績只供試行回報。' })
export const q1TrialEpisode = episode => Number(String(episode).replace(/^ep/iu, '')) >= 62
export const isQ1TrialCard = card => card?.hybrid_selection_authority?.contract_version === Q1_TRIAL_CONTRACT
const fail = message => { throw new Error(`q1 rule trial: ${message}`) }
const sha = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex')
export function verifyQ1TrialScan({ podcastDir, scan }) {
  if (!scan?.q1_rule_trial) fail('缺 scanner q1_rule_trial；不得退回 research issuance 或舊 scanner Q1')
  const tool = fileURLToPath(new URL('../q1_rule_trial.py', import.meta.url))
  const result = spawnSync('python3', [tool, '--verify-scan', '-', '--podcast-dir', podcastDir], {
    input: JSON.stringify(scan), encoding: 'utf8', timeout: 30_000,
  })
  if (result.status !== 0) fail(`immutable replay 拒收：${result.stderr?.trim() || result.error?.message || result.status}`)
  return scan.q1_rule_trial
}
export function validateQ1TrialProfiles(contracts, q1Codes) {
  const ids = q1Codes.map(code => `${contracts.episode}-${code}`)
  const trial = (contracts.contracts ?? []).filter(row => row.contract_profile === Q1_TRIAL_PROFILE_ID)
  if (!isDeepStrictEqual(trial.map(row => row.call_id), ids)) fail('trial profile calls 必須 exact 等於 Q1 roster')
  if (q1Codes.length && !isDeepStrictEqual(contracts.profile_snapshots?.[Q1_TRIAL_PROFILE_ID], Q1_TRIAL_PROFILE)) fail('trial profile snapshot 漂移')
  if ((contracts.contracts ?? []).some(row => row.contract_profile?.startsWith('research-mainline'))) fail('研究主線 profile 不得進 trial 公開計分')
}
export function trialSourceFiles(root, scan) {
  const lane = verifyQ1TrialScan({ podcastDir: root, scan })
  const base = path.posix.dirname(lane.snapshot_ref.path)
  return [Q1_TRIAL_POLICY_PATH, lane.snapshot_ref.path,
    ...lane.snapshot.sources.map(ref => path.posix.join(base, ref.path))]
}
export function validateQ1TrialAuthority({ podcastDir, episodeDir, cardData, scan, finalization }) {
  const episode = path.basename(episodeDir)
  if (!q1TrialEpisode(episode)) fail('trial authority 不得回溯 EP62 前')
  const lane = verifyQ1TrialScan({ podcastDir, scan })
  if (lane.episode !== Number(episode.slice(2))) fail('trial scan episode 不同')
  const authority = cardData.hybrid_selection_authority
  const q1 = authority?.q1
  if (authority.contract_version !== Q1_TRIAL_CONTRACT || q1?.lane !== 'rule_trial_scanner'
    || q1.capacity !== 2 || q1.profile_id !== Q1_TRIAL_PROFILE_ID) fail('trial authority identity／capacity 不同')
  if (!isDeepStrictEqual(q1.policy_ref, lane.policy_ref) || !isDeepStrictEqual(q1.snapshot_ref, lane.snapshot_ref)) fail('trial policy／snapshot refs 不是 scanner exact refs')
  const ids = lane.ranking.map(row => String(row.stock_id))
  const policy = JSON.parse(fs.readFileSync(path.join(podcastDir, Q1_TRIAL_POLICY_PATH)))
  if (cardData.q1_rule_trial?.state !== (ids.length ? 'SELECTED' : 'NO_MATCH')
    || cardData.q1_rule_trial?.profile_id !== Q1_TRIAL_PROFILE_ID
    || !isDeepStrictEqual(cardData.q1_rule_trial?.public_copy, policy.public_copy)) fail('trial state／public_copy 不是 policy exact projection')
  if (lane.revenue_coverage?.complete !== true || lane.revenue_coverage.coverage_pct !== 100
    || lane.eligible_base_count !== lane.revenue_coverage.eligible_base_count) fail('trial revenue coverage incomplete')
  if (!isDeepStrictEqual(q1.stock_ids, ids) || q1.cash_slots !== 2 - ids.length) fail('trial Q1 roster／cash_slots 不是 scanner exact projection')
  if (Object.hasOwn(q1, 'issuance_ref') || Object.hasOwn(q1, 'process_settlement_ref')) fail('trial 不接受 research authority refs')
  const q234 = authority.q2_q4
  const ref = q234?.finalization_ref
  if (q234?.lane !== 'formal_scanner' || ref?.path !== `${episode}/selection-finalization.json`
    || sha(path.join(podcastDir, ref.path)) !== ref.sha256
    || !isDeepStrictEqual(JSON.parse(fs.readFileSync(path.join(podcastDir, ref.path))), finalization)) fail('trial Q234 finalization identity 不同')
  const roster = { q1: ids, q2: (scan.expressed_ranking ?? []).map(row => String(row.stock_id)),
    q3: (scan.flow_out_ranking ?? []).map(row => String(row.stock_id)), q4: (scan.divergence_ranking ?? []).map(row => String(row.stock_id)) }
  if (!isDeepStrictEqual(q234.stock_ids_by_quadrant, { q2: roster.q2, q3: roster.q3, q4: roster.q4 })) fail('trial Q234 不是 finalized scanner exact roster')
  const codes = Object.values(roster).flat()
  if (new Set(codes).size !== codes.length) fail('trial 跨象限重複股票')
  const projection = Object.fromEntries(Object.entries(roster).map(([q]) => [q, (cardData.ranking ?? []).filter(row => row.quadrant === Number(q.slice(1))).map(row => String(row.code))]))
  if (!isDeepStrictEqual(projection, roster) || !isDeepStrictEqual((cardData.matrix ?? []).map(row => String(row.code)), codes)) fail('trial card ranking／matrix 不是同源同序')
  if (!isDeepStrictEqual(cardData.empty_quadrants, Object.entries(roster).filter(([, values]) => !values.length).map(([q]) => Number(q.slice(1))))) fail('trial empty_quadrants 不同')
  const packPath = path.join(episodeDir, 'market-pack.json')
  const pack = JSON.parse(fs.readFileSync(packPath))
  const rows = (pack.rows ?? []).filter(row => row.date === lane.selection_date)
  if (pack.schema_version !== 'market-pack/v1' || pack.episode !== lane.episode || pack.as_of !== lane.selection_date
    || rows.length !== 2 || new Set(rows.map(row => row.market)).size !== 2
    || !rows.some(row => row.market === 'twse') || !rows.some(row => row.market === 'tpex')) fail('trial market-pack 日期／雙市場不同')
  if (!Array.isArray(pack.session_dates) || pack.session_dates.length === 0
    || pack.session_dates.at(-1) !== lane.selection_date || new Set(pack.session_dates).size !== pack.session_dates.length) fail('trial market-pack session_dates 必須唯一且尾日為 selection_date')
  if (rows.some(row => row.breadth?.scope !== 'ordinary_share' || !Number.isInteger(row.breadth.universe_count)
    || row.breadth.universe_count <= 0 || !Number.isInteger(row.breadth.advancing) || row.breadth.advancing < 0
    || row.breadth.advancing > row.breadth.universe_count)) fail('trial breadth 非法')
  const breadth = Math.round(rows.reduce((n,row) => n + row.breadth.advancing, 0) / rows.reduce((n,row) => n + row.breadth.universe_count, 0) * 1000) / 10
  const bindings = { cover_kicker: { metric: 'both_markets_advancing_share_pct', value: breadth },
    cover_non_q1_count: { metric: 'hybrid_roster_non_q1_count', value: codes.length - ids.length },
    cover_q1_count: { metric: 'hybrid_roster_q1_count', value: ids.length } }
  if (!isDeepStrictEqual(authority.copy_bindings, bindings)) fail('trial copy_bindings 漂移')
  for (const [key, digest] of [['market-pack.json', sha(packPath)], ['biaotai-scan.json', sha(path.join(episodeDir, 'biaotai-scan.json'))],
    ['selection-finalization.json', ref.sha256], [Q1_TRIAL_POLICY_PATH, lane.policy_ref.sha256], [lane.snapshot_ref.path, lane.snapshot_ref.sha256]]) {
    if (cardData.generated_from?.[key] !== digest) fail(`trial generated_from 未釘 ${key}`)
  }
  return { contract_version: Q1_TRIAL_CONTRACT, roster, ranking_codes: codes, q1_stock_ids: ids,
    q1_cash_slots: 2 - ids.length, q1_authority: 'rule_trial', copy_bindings: bindings,
    issuance: null, process_settlement: null, policy: JSON.parse(fs.readFileSync(path.join(podcastDir, Q1_TRIAL_POLICY_PATH))),
    candidate_universe_ref: null, candidate_universe_deep_dive_count: null }
}

export function evaluateQ1TrialPublicCopy({ label, empty, registerNote, count, publicCopy }) {
  const errors = []
  if (label !== publicCopy.label) errors.push('Q1 trial quad-label 必須 exact 等於 policy label')
  if ((count === 0 && empty !== publicCopy.empty) || (count > 0 && empty !== '')) errors.push('Q1 trial 空格文案必須位於 Q1 q-disclosure 且與名單一致')
  if (!registerNote.includes(publicCopy.disclosure)) errors.push('Q1 trial register-note 缺 policy 進場價揭露')
  return errors
}
