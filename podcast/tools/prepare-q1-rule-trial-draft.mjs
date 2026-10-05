#!/usr/bin/env node
// Deterministic trial roster projection. The editorial draft supplies dates and
// previous-week reveal; current stock rows and Q1 profile are rebuilt from scanner.
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { Q1_TRIAL_CONTRACT, Q1_TRIAL_PROFILE_ID, Q1_TRIAL_PROFILE, verifyQ1TrialScan,
  validateQ1TrialProfiles } from './lib/q1-rule-trial.mjs'
import { validateHybridQuadrantSelection } from './lib/hybrid-quadrant-selection.mjs'
import { renderFridayCarouselHtml } from './lib/friday-carousel-presentation.mjs'
import { validateDraftProjection } from './prepare-friday-release.mjs'
import { buildManifest, loadEpisodeContract } from './lib/episode-contract.mjs'
const sha = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex')
const read = file => JSON.parse(fs.readFileSync(file))
const bytes = obj => `${JSON.stringify(obj, null, 2)}\n`
export function prepareTrialDraft({ root, episodeArg, check = false }) {
  const ep = path.join(root, episodeArg)
  const contract = loadEpisodeContract({ podcastDir: root, episodeArg })
  const htmlRel = buildManifest(contract).artifacts.friday_carousel.source_html
  const cardDir = path.dirname(path.join(ep, htmlRel))
  const cardPath = path.join(cardDir, 'card-data.json')
  const projectionPath = path.join(cardDir, 'draft-roster-projection.json')
  const scanPath = path.join(ep, 'biaotai-scan.json')
  const scan = read(scanPath)
  const lane = verifyQ1TrialScan({ podcastDir: root, scan })
  const card = read(cardPath)
  const projection = read(projectionPath)
  if (card.draft !== true || card.canonical_frozen_calls_sha256 !== null) throw Error('trial assembler only accepts an unpromoted editorial draft')
  if (check) {
    const html = fs.readFileSync(path.join(ep, htmlRel), 'utf8')
    validateDraftProjection({ root, episodeArg, paths: { scan: scanPath,
      finalization: path.join(ep, 'selection-finalization.json'), epDir: ep, contract }, projection, card, html })
    return { status: 'Q1_TRIAL_DRAFT_CHECK_PASS', codes: lane.ranking.map(row => row.stock_id) }
  }
  const q234Rows = [scan.expressed_ranking ?? [], scan.flow_out_ranking ?? [], scan.divergence_ranking ?? []]
  const rows = [lane.ranking, ...q234Rows].flatMap((values, index) => values.map(row => ({
    code: String(row.stock_id), name: row.name, quadrant: index + 1, market: row.market, industry: row.industry,
    source_array: index === 0 ? 'q1_rule_trial.ranking' : ['expressed_ranking','flow_out_ranking','divergence_ranking'][index-1],
    status: index === 0 ? '試行' : (typeof row.status === 'string' ? row.status : row.status?.label),
    foreign_lots: (row.metrics ?? row).foreign_lots, trust_lots: (row.metrics ?? row).trust_lots, adjusted_return_pct: (row.metrics ?? row).adjusted_return_pct,
    ...(index === 1 ? { q2_entry_class: (row.gates ?? scan.evidence.find(e=>e.stock_id===row.stock_id)?.gates)?.quadrant_1_2?.entry_class } : {}),
  })))
  const codes = rows.map(row => row.code)
  if (new Set(codes).size !== codes.length) throw Error('trial roster overlaps other quadrants; do not silently drop or substitute')
  const pack = read(path.join(ep, 'market-pack.json'))
  const markets = pack.rows.filter(row => row.date === lane.selection_date)
  const breadth = Math.round(markets.reduce((n,row)=> n+row.breadth.advancing,0) / markets.reduce((n,row)=>n+row.breadth.universe_count,0)*1000)/10
  const authority = { contract_version: Q1_TRIAL_CONTRACT,
    copy_bindings: { cover_kicker: { metric: 'both_markets_advancing_share_pct', value: breadth },
      cover_q1_count: { metric: 'hybrid_roster_q1_count', value: lane.ranking.length },
      cover_non_q1_count: { metric: 'hybrid_roster_non_q1_count', value: codes.length - lane.ranking.length } },
    q1: { lane: 'rule_trial_scanner', capacity: 2, stock_ids: lane.ranking.map(row => String(row.stock_id)),
      cash_slots: 2 - lane.ranking.length, profile_id: Q1_TRIAL_PROFILE_ID, policy_ref: lane.policy_ref, snapshot_ref: lane.snapshot_ref },
    q2_q4: { lane: 'formal_scanner', stock_ids_by_quadrant: Object.fromEntries(q234Rows.map((values,i)=>[`q${i+2}`,values.map(row=>String(row.stock_id))])),
      finalization_ref: { path: `${episodeArg}/selection-finalization.json`, sha256: sha(path.join(ep,'selection-finalization.json')) } } }
  card.ranking = rows
  card.matrix = rows.map(row => ({ code: row.code, name: row.name, quadrant: row.quadrant, source_array: row.source_array,
    status: ['① 埋伏股','② 已發動','③ 雙賣風險','④ 法人分歧'][row.quadrant-1], source_status: row.status,
    q1_shadow: false, scored: false, included_in_card4_ranking: true }))
  card.empty_quadrants = [1,2,3,4].filter(q => !rows.some(row => row.quadrant === q))
  delete card.q1_research_issuance
  card.q1_rule_trial = { state: lane.ranking.length ? 'SELECTED' : 'NO_MATCH', profile_id: Q1_TRIAL_PROFILE_ID,
    public_copy: read(path.join(root, lane.policy_ref.path)).public_copy }
  card.hybrid_selection_authority = authority
  for (const key of Object.keys(card.generated_from)) if (key.includes('research-mainline-shadow')) delete card.generated_from[key]
  Object.assign(card.generated_from, { 'biaotai-scan.json': sha(scanPath), 'market-pack.json': sha(path.join(ep,'market-pack.json')),
    'selection-finalization.json': authority.q2_q4.finalization_ref.sha256,
    [lane.policy_ref.path]: lane.policy_ref.sha256, [lane.snapshot_ref.path]: lane.snapshot_ref.sha256 })
  const roster = projection.draft_roster
  const contracts = projection.draft_contracts
  const priorCalls = new Map((roster.calls ?? []).filter(row => row.quadrant !== 1).map(row => [String(row.code),row]))
  const priorContracts = new Map((contracts.contracts ?? []).map(row => [row.call_id,row]))
  const window = { start: card.dates.prediction_start, end: card.dates.prediction_end }
  const trialCalls = rows.filter(row => row.quadrant === 1).map(row => ({ call_id: `${card.episode}-${row.code}`, code: row.code,
    group: row.name, unit: 'stock', named_constituents: [`${row.code} ${row.name}`], direction: '埋伏股（試行）', quadrant: 1,
    window, contract_profile: Q1_TRIAL_PROFILE_ID, source_status: '試行', source_status_code: 'q1_rule_trial', issuance_qualifiers: [],
    threshold: { profile_ref: `forecast-contracts.json profile_snapshots[${Q1_TRIAL_PROFILE_ID}]` },
    benchmark: 'TAIEX 發行量加權股價報酬指數', signals: [], invalidation_policy: '依事前 profile 與固定窗口計分',
    spoken_evidence: `${episodeArg}/${htmlRel}#quadrant-ranking` }))
  const remaining = rows.filter(row=>row.quadrant!==1).map(row=> {
    const call = priorCalls.get(row.code)
    if (!call || call.quadrant !== row.quadrant) throw Error(`draft 缺當集 Q${row.quadrant} contract ${row.code}，不得代造其門檻`)
    return call
  })
  roster.calls = [...trialCalls,...remaining]
  roster.hybrid_selection_authority = authority
  delete roster.q1_research_issuance
  roster.q1_rule_trial = card.q1_rule_trial
  roster.roster_source = { path: `${episodeArg}/biaotai-scan.json`, sha256: sha(scanPath) }
  roster.price_anchor_date = lane.selection_date
  roster.groups = roster.calls.map(row=>row.group)
  for (const id of Object.keys(contracts.profile_snapshots ?? {})) {
    if (contracts.profile_snapshots[id].direction === 'research_mainline_settlement' || id.includes('q1-') || id.includes('research-mainline')) delete contracts.profile_snapshots[id]
  }
  if (trialCalls.length) contracts.profile_snapshots[Q1_TRIAL_PROFILE_ID] = Q1_TRIAL_PROFILE
  contracts.contracts = [...trialCalls.map(row=>({call_id:row.call_id,contract_profile:row.contract_profile,stance:row.direction})),
    ...remaining.map(row=>{const value=priorContracts.get(row.call_id); if(!value)throw Error(`draft 缺 contract ${row.call_id}`); return value})]
  contracts.selection_policy = { ...contracts.selection_policy, lane: 'q1_rule_trial_scanner_q234', hybrid_selection_authority: authority }
  delete contracts.selection_policy.q1_research_issuance
  // This is the existing positive-direction large-hit rule, kept explicit.
  contracts.large_hit_rule = 'hit 且 |excess| >= 10pp → 公開 verdict 由「中」升「大中」'
  validateQ1TrialProfiles(contracts, authority.q1.stock_ids)
  validateHybridQuadrantSelection({ podcastDir: root, episodeDir: ep, cardData: card, scan,
    finalization: read(path.join(ep,'selection-finalization.json')) })
  const html = renderFridayCarouselHtml(card, read(path.join(cardDir,'render-options.json')))
  validateDraftProjection({ root, episodeArg, paths: { scan: scanPath,
    finalization: path.join(ep,'selection-finalization.json'), epDir: ep, contract }, projection, card, html })
  // Only draft artifacts; no canonical writer or publication side effects.
  fs.writeFileSync(cardPath, bytes(card))
  fs.writeFileSync(projectionPath, bytes(projection))
  fs.writeFileSync(path.join(ep,htmlRel), html)
  return { status: 'Q1_TRIAL_DRAFT_PREPARED', codes: authority.q1.stock_ids }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  const value = key => args[args.indexOf(key)+1]
  try {
    const root = args.includes('--root') ? path.resolve(value('--root')) : path.resolve(import.meta.dirname,'..')
    const episodeArg = value('--episode')
    if (!/^ep\d+$/.test(episodeArg ?? '')) throw Error('--episode ep<N> required')
    console.log(JSON.stringify(prepareTrialDraft({ root, episodeArg, check: args.includes('--check') })))
  } catch(error) { console.error(`BLOCK: ${error.message}`); process.exitCode = 2 }
}
