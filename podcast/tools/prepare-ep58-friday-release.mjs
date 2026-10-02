#!/usr/bin/env node
// EP58 one-time local release preparation. It does not publish or rewrite the
// four-card renderer; it promotes only a reviewed, formally settled projection.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { checkResearchMainlineStrategyState } from './check-research-mainline-strategy.mjs'
import { validateHybridQuadrantSelection } from './lib/hybrid-quadrant-selection.mjs'

const podcastDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const epDir = path.join(podcastDir, 'ep58')
const cardDir = path.join(epDir, '下週族群風向')
const read = (name) => JSON.parse(fs.readFileSync(path.join(cardDir, name), 'utf8'))
const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
const fail = (message) => { throw new Error(`EP58 release: ${message}`) }
const insist = (condition, message) => { if (!condition) fail(message) }
const mode = process.argv[2] ?? '--check'
insist(['--check', '--prepare', '--promote'].includes(mode), 'usage: node tools/prepare-ep58-friday-release.mjs [--check|--prepare|--promote]')

const projection = read('draft-roster-projection.json')
const card = read('card-data.json')
const htmlPath = path.join(cardDir, 'EP58-下週族群風向.html')
const frozenPath = path.join(epDir, 'frozen-calls.json')
const contractPath = path.join(epDir, 'forecast-contracts.json')
const publishedPath = path.join(epDir, 'published-calls.json')
insist(projection.schema_version === 'ep58-draft-roster-projection-v1' && projection.episode === 'EP58', 'projection identity')
insist(card.episode === 'EP58' && card.draft === true && card.canonical_frozen_calls_sha256 === null, 'only an unpromoted draft may be prepared')
insist(!fs.existsSync(publishedPath), 'published-calls already exists')
if (mode !== '--promote') insist(![frozenPath, contractPath].some(fs.existsSync), 'canonical release files already exist')
else insist(fs.existsSync(frozenPath) && fs.existsSync(contractPath), 'prepare canonical roster and contract first')
insist(fs.readFileSync(htmlPath, 'utf8').includes('data-draft="true"'), 'HTML is not an unpromoted draft')
const roster = structuredClone(projection.draft_roster)
const contracts = structuredClone(projection.draft_contracts)
insist(roster.q1_research_issuance?.state !== 'UNISSUED', 'Q1 is unissued; wait for a formal issuance or post-deadline MISSED_ISSUANCE settlement')
insist(roster.q1_research_issuance?.release_blocker === null, 'Q1 has a release blocker')
insist(roster.q1_research_issuance?.state === card.q1_research_issuance?.state, 'Q1 projection/card drift')
insist(isDeepStrictEqual(roster.hybrid_selection_authority, card.hybrid_selection_authority), 'hybrid authority projection/card drift')
insist(isDeepStrictEqual(roster.calls.map((row) => row.code), card.ranking.map((row) => row.code)), 'roster/card call order drift')
insist(isDeepStrictEqual(roster.calls.map((row) => row.call_id), contracts.contracts.map((row) => row.call_id)), 'roster/contract call order drift')
insist(roster.calls.length >= 5 && roster.calls.length <= 7, 'unexpected EP58 formal call count')
insist(roster.roster_source?.sha256 === sha(path.join(epDir, 'biaotai-scan.json')), 'scanner bytes drift')
const state = checkResearchMainlineStrategyState(podcastDir, 'ep58')
insist(state?.ok !== false, 'research mainline state failed')
const scan = JSON.parse(fs.readFileSync(path.join(epDir, 'biaotai-scan.json'), 'utf8'))
const finalization = JSON.parse(fs.readFileSync(path.join(epDir, 'selection-finalization.json'), 'utf8'))
validateHybridQuadrantSelection({ podcastDir, episodeDir: epDir, cardData: card, scan, finalization })
const now = new Date().toISOString()
const issueDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date(now))
roster.status = 'FROZEN — 尚未對外發布'
roster.issued = now
delete roster.drafted_at
delete roster.canonical_frozen_calls
delete roster.canonical_frozen_calls_note
contracts.issued_at = now
delete contracts.drafted_at
contracts.note = contracts.note.replace(/^DRAFT：不是 ep58\/forecast-contracts\.json，只是本卡草稿投影。/u, '')
insist(!contracts.note.startsWith('DRAFT'), 'draft note still in forecast contract')
const output = { q1: roster.q1_research_issuance.state, calls: roster.calls.map((row) => row.call_id), projection_sha256: sha(path.join(cardDir, 'draft-roster-projection.json')), card_sha256: sha(path.join(cardDir, 'card-data.json')), html_sha256: sha(htmlPath), now, mode }
if (mode === '--prepare') {
  // Exclusive create prevents replacing an existing canonical identity. The
  // caller runs freeze-published-calls and all release gates before delivery.
  fs.writeFileSync(frozenPath, `${JSON.stringify(roster, null, 2)}\n`, { flag: 'wx' })
  fs.writeFileSync(contractPath, `${JSON.stringify(contracts, null, 2)}\n`, { flag: 'wx' })
  output.frozen_sha256 = sha(frozenPath)
  output.forecast_sha256 = sha(contractPath)
}
if (mode === '--promote') {
  const frozen = JSON.parse(fs.readFileSync(frozenPath, 'utf8'))
  const forecast = JSON.parse(fs.readFileSync(contractPath, 'utf8'))
  insist(frozen.episode === 'EP58' && frozen.status === 'FROZEN — 尚未對外發布', 'frozen roster identity/status')
  insist(isDeepStrictEqual(frozen.calls, roster.calls), 'frozen roster changed from reviewed projection')
  insist(isDeepStrictEqual(forecast.contracts, contracts.contracts)
    && isDeepStrictEqual(forecast.profile_snapshots, contracts.profile_snapshots)
    && isDeepStrictEqual(forecast.selection_policy, contracts.selection_policy), 'forecast contract changed from reviewed projection')
  const currentHtml = fs.readFileSync(htmlPath, 'utf8')
  const releaseHtml = currentHtml.replace('data-draft="true" data-release-ready="false"', `data-draft="false" data-release-ready="true" data-issued-at="${issueDate}"`)
  insist(releaseHtml !== currentHtml, 'draft HTML root marker not found exactly once')
  const releaseCard = { ...card, draft: false, canonical_frozen_calls_sha256: sha(frozenPath),
    generated_from: { ...card.generated_from, 'frozen-calls.json': sha(frozenPath), 'forecast-contracts.json': sha(contractPath) },
    dates: { ...card.dates, issued_at: issueDate } }
  fs.writeFileSync(htmlPath, releaseHtml)
  fs.writeFileSync(path.join(cardDir, 'card-data.json'), `${JSON.stringify(releaseCard, null, 2)}\n`)
  output.release_html_sha256 = sha(htmlPath)
  output.release_card_sha256 = sha(path.join(cardDir, 'card-data.json'))
  output.next_action = 'Run freeze-published-calls.mjs ep58 --policy quadrants-v2, then check-forecast-contracts and check-card-qa. Do not claim published.'
}
console.log(JSON.stringify(output, null, 2))
