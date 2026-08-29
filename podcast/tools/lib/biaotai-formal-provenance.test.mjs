import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import {
  FORMAL_SCANNER_INPUT_HASH_KEY,
  findBiaotaiSelectionCardDataFiles,
  validateEp50FormalProvenanceTransition,
  validateFormalScannerProvenance,
} from './biaotai-formal-provenance.mjs'

const hashFile = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
const writeJson = (file, value) => fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`)
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'))
const HASH = 'a'.repeat(64)
const TRANSITION_CONTRACT_VERSION = 'ep50-formal-provenance-transition-v1'
const ATTESTATION_BEGIN = '<!-- ep50-formal-provenance-transition:begin -->'
const ATTESTATION_END = '<!-- ep50-formal-provenance-transition:end -->'
const REVIEW_WITNESS_CONTRACT_VERSION = 'ep50-formal-provenance-review-witness-v1'
const REVIEW_WITNESS_BEGIN = '<!-- ep50-formal-provenance-review-witness:begin -->'
const REVIEW_WITNESS_END = '<!-- ep50-formal-provenance-review-witness:end -->'
const canonicalJson = (value) => {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) =>
      `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`
  }
  return JSON.stringify(value)
}
const canonicalSha = (value) => crypto.createHash('sha256').update(canonicalJson(value)).digest('hex')
const sourceManifestSha = (sources) => crypto.createHash('sha256').update(JSON.stringify(
  sources.map(({ source, url, sha256 }) => ({ source, url, sha256 })),
)).digest('hex')

const rosterValue = (values) => values.length ? values.join(',') : 'EMPTY'

function transitionAttestationBlock(transition) {
  const fields = [
    ['transition_contract', transition.contract_version],
    ['episode', transition.episode],
    ['revision', transition.revision],
    ['previous_record_sha256', transition.previous_record_sha256 ?? 'NONE'],
    ['decision', transition.decision],
    ['transition_kind', transition.transition_kind],
    ['scope', transition.scope],
    ['reason_code', transition.reason_code],
    ['approved_at', transition.approved_at],
    ['observation_starts_on', transition.observation_window.starts_on],
    ['approval_precedes_observation', transition.observation_window.approval_precedes_observation],
    ['authorization_selection_change', transition.authorization.selection_change],
    ['authorization_roster_change', transition.authorization.roster_change],
    ['authorization_publication', transition.authorization.publication],
    ['selection_policy_version', transition.selection_policy.version],
    ['selection_policy_sha256', transition.selection_policy.sha256],
    ['historical_producer_git_commit', transition.historical_producer.git_commit],
    ['historical_producer_source_path', transition.historical_producer.source_path],
    ['historical_producer_scanner_sha256', transition.historical_producer.scanner_source_sha256],
    ['artifact_biaotai_scan_sha256', transition.historical_artifacts['biaotai-scan.json']],
    ['artifact_selection_first_pass_sha256', transition.historical_artifacts['selection-first-pass.json']],
    ['artifact_selection_preflight_sha256', transition.historical_artifacts['selection-preflight.json']],
    ['artifact_selection_finalization_sha256', transition.historical_artifacts['selection-finalization.json']],
    ['ledger_revision', transition.ledger_binding.revision],
    ['ledger_run_id', transition.ledger_binding.run_id],
    ['ledger_row_sha256', transition.ledger_binding.row_sha256],
    ['ledger_missing_input_hash_key', transition.ledger_binding.missing_input_hash_key],
    ['historical_selection_snapshot_sha256', transition.historical_selection_snapshot_sha256],
    ['historical_sector_context_sha256', transition.historical_sector_context_sha256],
    ...['q1', 'q2', 'q3', 'q4'].map((quadrant) => [
      `roster_${quadrant}`,
      rosterValue(transition.finalized_roster[quadrant]),
    ]),
    ['replay_performed_at', transition.current_replay.performed_at],
    ['replay_data_as_of', transition.current_replay.data_as_of],
    ['replay_source_manifest_contract', transition.current_replay.source_manifest_contract],
    ['replay_source_count', transition.current_replay.source_count],
    ['replay_source_manifest_sha256', transition.current_replay.source_manifest_sha256],
    ['replay_scanner_source_sha256', transition.current_replay.scanner_source_sha256],
    ['replay_selection_policy_version', transition.current_replay.selection_policy_version],
    ['replay_selection_policy_sha256', transition.current_replay.selection_policy_sha256],
    ['replay_selection_snapshot_sha256', transition.current_replay.selection_snapshot_sha256],
    ['replay_sector_context_sha256', transition.current_replay.sector_context_sha256],
    ['replay_snapshot_relation', transition.current_replay.snapshot_relation],
    ['replay_snapshot_difference_component', transition.current_replay.snapshot_difference_component],
    [
      'replay_snapshot_difference_reason_code',
      transition.current_replay.snapshot_difference_reason_code,
    ],
    ['replay_outcome', transition.current_replay.outcome],
    ...['q1', 'q2', 'q3', 'q4'].map((quadrant) => [
      `replay_roster_${quadrant}`,
      rosterValue(transition.current_replay.finalized_roster[quadrant]),
    ]),
    ...transition.signoffs.flatMap((signoff) => [
      [`${signoff.model}_scope`, signoff.scope],
      [`${signoff.model}_decision`, signoff.decision],
      [`${signoff.model}_source`, signoff.source],
      [`${signoff.model}_source_sha256`, signoff.source_sha256],
    ]),
  ]
  return [
    ATTESTATION_BEGIN,
    ...fields.map(([key, value]) => `${key}: ${value}`),
    ATTESTATION_END,
  ].join('\n')
}

function writeTransitionAttestation(file, transition) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, `# EP50 formal provenance transition\n\n${transitionAttestationBlock(transition)}\n`)
}

function appendTransitionAttestation(file, transition) {
  fs.appendFileSync(file, `\n${transitionAttestationBlock(transition)}\n`)
}

function transitionBlockSha(transition) {
  const lines = transitionAttestationBlock(transition).split('\n')
  return crypto.createHash('sha256').update(lines.slice(1, -1).join('\n')).digest('hex')
}

function reviewWitnessBlock(transition, signoff) {
  const fields = [
    ['witness_contract', REVIEW_WITNESS_CONTRACT_VERSION],
    ['episode', transition.episode],
    ['model', signoff.model],
    ['scope', signoff.scope],
    ['decision', signoff.decision],
    ['transition_contract', transition.contract_version],
    ['selection_policy_version', transition.selection_policy.version],
    ['selection_policy_sha256', transition.selection_policy.sha256],
    ['historical_selection_snapshot_sha256', transition.historical_selection_snapshot_sha256],
    ['historical_sector_context_sha256', transition.historical_sector_context_sha256],
    ['replay_selection_snapshot_sha256', transition.current_replay.selection_snapshot_sha256],
    ['replay_sector_context_sha256', transition.current_replay.sector_context_sha256],
    ['replay_snapshot_relation', transition.current_replay.snapshot_relation],
    ['replay_snapshot_difference_component', transition.current_replay.snapshot_difference_component],
    [
      'replay_snapshot_difference_reason_code',
      transition.current_replay.snapshot_difference_reason_code,
    ],
    ...['q1', 'q2', 'q3', 'q4'].map((quadrant) => [
      `roster_${quadrant}`,
      rosterValue(transition.finalized_roster[quadrant]),
    ]),
    ['authorization_selection_change', transition.authorization.selection_change],
    ['authorization_roster_change', transition.authorization.roster_change],
    ['authorization_publication', transition.authorization.publication],
  ]
  return [
    REVIEW_WITNESS_BEGIN,
    ...fields.map(([key, value]) => `${key}: ${value}`),
    REVIEW_WITNESS_END,
  ].join('\n')
}

function writeReviewWitness(file, transition, signoff) {
  fs.writeFileSync(file, `# ${signoff.model} review\n\n${reviewWitnessBlock(transition, signoff)}\n`)
}

function rewriteReviewWitnesses(fx, transition) {
  for (const signoff of transition.signoffs) {
    const file = path.join(fx.episodeDir, signoff.source)
    writeReviewWitness(file, transition, signoff)
    signoff.source_sha256 = hashFile(file)
  }
}

function makeFixture({ episode = 'ep50' } = {}) {
  const episodeMatch = String(episode).match(/^ep([1-9]\d*)$/i)
  if (!episodeMatch) throw new Error(`fixture episode 不合法：${episode}`)
  const episodeNumber = Number(episodeMatch[1])
  const episodeSlug = `ep${episodeNumber}`
  const episodeLabel = `EP${episodeNumber}`
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'biaotai-formal-provenance-'))
  const podcastDir = path.join(root, 'podcast')
  const toolsDir = path.join(podcastDir, 'tools')
  const episodeDir = path.join(podcastDir, episodeSlug)
  const cardsDir = path.join(episodeDir, 'cards')
  fs.mkdirSync(toolsDir, { recursive: true })
  fs.mkdirSync(cardsDir, { recursive: true })
  const scannerPath = path.join(toolsDir, 'scan_biaotai.py')
  const ledgerPath = path.join(toolsDir, 'biaotai-policy-ledger.jsonl')
  const scanPath = path.join(episodeDir, 'biaotai-scan.json')
  const scanMarkdownPath = path.join(episodeDir, 'biaotai-scan.md')
  const firstPassPath = path.join(episodeDir, 'selection-first-pass.json')
  const receiptPath = path.join(episodeDir, 'selection-preflight.json')
  const finalizationPath = path.join(episodeDir, 'selection-finalization.json')
  const cardDataPath = path.join(cardsDir, 'card-data.json')
  const transitionAttestationPath = path.join(
    root,
    'docs',
    'decisions',
    '2026-08-29-ep50-formal-provenance-transition.md',
  )
  fs.writeFileSync(scannerPath, '# frozen scanner source\n')

  const roster = { q1: [], q2: ['2222'], q3: [], q4: ['4444'] }
  const quadrants = Object.fromEntries(Object.entries(roster).map(([quadrant, selected]) => [
    quadrant,
    {
      capacity: 2,
      gate: 'PASS',
      resolved_prefix: selected.map((stockId) => ({ stock_id: stockId, status: 'PASS' })),
      selected_stock_ids: selected,
    },
  ]))
  const receipt = {
    contract_version: 'selected-prefix-preflight-v1',
    gate: 'PASS',
    selection_slot_date: '2026-08-28',
    market_as_of_date: '2026-08-28',
    quadrants,
  }
  writeJson(receiptPath, receipt)
  const policy = { policy_version: 'formal-policy-v1', public_capacity: { q1: 2, q2: 2, q3: 2, q4: 2 } }
  const provisionalRankings = structuredClone(roster)
  const selectionSnapshotComponents = {
    selection_slot_date: '2026-08-28',
    market_as_of_date: '2026-08-28',
    selection_policy_sha256: HASH,
    provisional_rankings: provisionalRankings,
    taxonomy_sha256: 'c'.repeat(64),
    sector_context_sha256: 'd'.repeat(64),
  }
  const scan = {
    metadata: {
      episode: episodeNumber,
      selection_week_end: '2026-08-28',
      market_as_of_date: '2026-08-28',
      selection_policy_version: policy.policy_version,
      selection_policy_sha256: HASH,
    },
    selection_policy: policy,
    selection_policy_hash: HASH,
    provisional_rankings: provisionalRankings,
    selection_snapshot_components: selectionSnapshotComponents,
    selection_snapshot_sha256: canonicalSha(selectionSnapshotComponents),
    selection_preflight: receipt,
    divergence_ranking: [{ stock_id: '4444' }],
    sources: [{
      source: 'fixture official source',
      url: 'https://example.test/official?date=20260828',
      sha256: 'f'.repeat(64),
    }],
  }
  writeJson(firstPassPath, scan)
  writeJson(scanPath, scan)
  fs.writeFileSync(scanMarkdownPath, `# formal scan fixture

> Selection policy：${policy.policy_version} · sha256 \`${HASH}\`

## 埋伏主榜
| 股 |
|---|

## 已發動榜
| 股 |
|---|
| 二號 2222 |

## ③ 流出要避
| 股 |
|---|

## ④ 看戲別當佈局
| 股 |
|---|
| 四號 4444 |
`)
  writeJson(finalizationPath, {
    contract_version: 'selected-prefix-finalization-v1',
    episode: episodeSlug,
    selection_week_end: '2026-08-28',
    scan_sha256: hashFile(scanPath),
    receipt_sha256: hashFile(receiptPath),
    first_pass_sha256: hashFile(firstPassPath),
  })
  writeJson(cardDataPath, {
    episode: episodeLabel,
    generated_from: {
      'biaotai-scan.json': hashFile(scanPath),
      'selection-first-pass.json': hashFile(firstPassPath),
      'selection-preflight.json': hashFile(receiptPath),
      'selection-finalization.json': hashFile(finalizationPath),
    },
    ranking: [
      { code: '2222', name: '二號', quadrant: 2 },
      { code: '4444', name: '四號', quadrant: 4 },
    ],
    empty_quadrants: [1, 3],
  })
  const ledger = {
    episode: episodeNumber,
    revision: 4,
    run_id: '8'.repeat(64),
    selection_week_end: '2026-08-28',
    valid_for_review: true,
    selection_policy_version: policy.policy_version,
    selection_policy_sha256: HASH,
    selection_policy: policy,
    input_hashes: { [FORMAL_SCANNER_INPUT_HASH_KEY]: hashFile(scannerPath) },
    selection_finalization_identity: {
      contract_version: 'selected-prefix-finalization-identity-v1',
      selection_snapshot_sha256: scan.selection_snapshot_sha256,
      preflight_contract_version: receipt.contract_version,
      preflight_gate: receipt.gate,
      selected_stock_ids: roster,
    },
  }
  fs.writeFileSync(ledgerPath, `${JSON.stringify(ledger)}\n`)
  return {
    root,
    podcastDir,
    episodeDir,
    scannerPath,
    ledgerPath,
    scanPath,
    scanMarkdownPath,
    firstPassPath,
    receiptPath,
    finalizationPath,
    cardDataPath,
    transitionAttestationPath,
  }
}

function writeLegacyTransition(fx) {
  const ledger = JSON.parse(fs.readFileSync(fx.ledgerPath, 'utf8'))
  delete ledger.input_hashes[FORMAL_SCANNER_INPUT_HASH_KEY]
  const ledgerLine = JSON.stringify(ledger)
  fs.writeFileSync(fx.ledgerPath, `${ledgerLine}\n`)

  const reviewsDir = path.join(fx.episodeDir, 'reviews')
  fs.mkdirSync(reviewsDir, { recursive: true })
  execFileSync('git', ['init', '-q', fx.root])
  execFileSync('git', ['-C', fx.root, 'config', 'user.name', 'Fixture'])
  execFileSync('git', ['-C', fx.root, 'config', 'user.email', 'fixture@example.test'])
  execFileSync('git', ['-C', fx.root, 'add', 'podcast/tools/scan_biaotai.py'])
  execFileSync('git', ['-C', fx.root, 'commit', '-q', '-m', 'fixture historical producer'])
  const historicalCommit = execFileSync('git', ['-C', fx.root, 'rev-parse', 'HEAD'], {
    encoding: 'utf8',
  }).trim()

  const scan = readJson(fx.scanPath)
  const receipt = readJson(fx.receiptPath)
  const roster = Object.fromEntries(['q1', 'q2', 'q3', 'q4'].map((quadrant) => [
    quadrant,
    receipt.quadrants[quadrant].selected_stock_ids,
  ]))
  const replaySectorContextSha256 = 'e'.repeat(64)
  const replaySnapshotComponents = {
    ...scan.selection_snapshot_components,
    sector_context_sha256: replaySectorContextSha256,
  }
  const transition = {
    contract_version: TRANSITION_CONTRACT_VERSION,
    episode: 'EP50',
    revision: 1,
    previous_record_sha256: null,
    decision: 'approved',
    transition_kind: 'non_selection_provenance_grandfather',
    scope: 'EP50-only',
    reason_code: 'legacy_ledger_missing_producer_source_sha',
    approved_at: '2026-08-29T12:00:00+08:00',
    observation_window: {
      starts_on: '2026-08-31',
      approval_precedes_observation: true,
    },
    authorization: {
      selection_change: false,
      roster_change: false,
      publication: false,
    },
    selection_policy: {
      version: scan.metadata.selection_policy_version,
      sha256: scan.metadata.selection_policy_sha256,
    },
    historical_producer: {
      git_commit: historicalCommit,
      source_path: 'podcast/tools/scan_biaotai.py',
      scanner_source_sha256: hashFile(fx.scannerPath),
    },
    historical_artifacts: {
      'biaotai-scan.json': hashFile(fx.scanPath),
      'selection-first-pass.json': hashFile(fx.firstPassPath),
      'selection-preflight.json': hashFile(fx.receiptPath),
      'selection-finalization.json': hashFile(fx.finalizationPath),
    },
    ledger_binding: {
      revision: ledger.revision,
      run_id: ledger.run_id,
      row_sha256: crypto.createHash('sha256').update(ledgerLine).digest('hex'),
      missing_input_hash_key: FORMAL_SCANNER_INPUT_HASH_KEY,
    },
    historical_selection_snapshot_sha256: scan.selection_snapshot_sha256,
    historical_sector_context_sha256: scan.selection_snapshot_components.sector_context_sha256,
    finalized_roster: roster,
    current_replay: {
      performed_at: '2026-08-29T11:00:00+08:00',
      data_as_of: '2026-08-28',
      source_manifest_contract: 'source-url-sha256-v1',
      source_count: scan.sources.length,
      source_manifest_sha256: sourceManifestSha(scan.sources),
      scanner_source_sha256: hashFile(fx.scannerPath),
      selection_policy_version: scan.metadata.selection_policy_version,
      selection_policy_sha256: scan.metadata.selection_policy_sha256,
      selection_snapshot_sha256: canonicalSha(replaySnapshotComponents),
      sector_context_sha256: replaySectorContextSha256,
      snapshot_relation: 'only_sector_context_differs_roster_exact',
      snapshot_difference_component: 'sector_context_sha256',
      snapshot_difference_reason_code:
        'historical_scanner_normal_week_gate_2pct_to_event_aware_3pct',
      outcome: 'exact_roster_match',
      finalized_roster: roster,
    },
    signoffs: [
      {
        model: 'claude',
        scope: 'exact_a3_artifact_identity',
        decision: 'APPROVE',
        source: 'reviews/claude-a3-artifact-review.md',
        source_sha256: null,
      },
      {
        model: 'codex',
        scope: 'ep50_non_selection_transition',
        decision: 'APPROVE',
        source: 'reviews/codex-provenance-transition-review.md',
        source_sha256: null,
      },
    ],
  }
  rewriteReviewWitnesses(fx, transition)
  writeTransitionAttestation(fx.transitionAttestationPath, transition)
  return transition
}

function withFixture(run, options) {
  const fixture = makeFixture(options)
  try {
    return run(fixture)
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true })
  }
}

test('formal lane exact bind ledger、policy、finalization 與逐格 card ranking', () => withFixture((fx) => {
  assert.deepEqual(findBiaotaiSelectionCardDataFiles(fx.episodeDir), [fx.cardDataPath])
  const result = validateFormalScannerProvenance(fx)
  assert.equal(result.applicable, true)
  assert.equal(result.lane, 'formal_scanner')
  assert.deepEqual(result.finalized_roster, { q1: [], q2: ['2222'], q3: [], q4: ['4444'] })
}))

test('mutation: ranking 偷塞 outsider stock 必須 BLOCK', () => withFixture((fx) => {
  const card = readJson(fx.cardDataPath)
  card.ranking[0].code = '9999'
  writeJson(fx.cardDataPath, card)
  assert.throws(() => validateFormalScannerProvenance(fx), /ranking 不是 finalized roster exact projection/)
}))

test('mutation: finalized 空榜被 renderer 補股必須 BLOCK', () => withFixture((fx) => {
  const card = readJson(fx.cardDataPath)
  card.ranking.unshift({ code: '1111', name: '偷補', quadrant: 1 })
  card.empty_quadrants = [3]
  writeJson(fx.cardDataPath, card)
  assert.throws(() => validateFormalScannerProvenance(fx), /ranking 不是 finalized roster exact projection/)
}))

test('mutation: ledger policy version/hash mismatch 必須 BLOCK', () => withFixture((fx) => {
  const ledger = JSON.parse(fs.readFileSync(fx.ledgerPath, 'utf8'))
  ledger.selection_policy_version = 'same-policy-name-but-mutated'
  fs.writeFileSync(fx.ledgerPath, `${JSON.stringify(ledger)}\n`)
  assert.throws(() => validateFormalScannerProvenance(fx), /exact bind scan\.selection_policy/)
}))

test('mutation: scan/finalization 存在但同 episode 無 ledger 必須 BLOCK', () => withFixture((fx) => {
  fs.writeFileSync(fx.ledgerPath, '')
  assert.throws(() => validateFormalScannerProvenance(fx), /EP50 沒有 policy ledger row/)
}))

test('mutation: policy/version 不變但 scanner code drift 必須 BLOCK', () => withFixture((fx) => {
  fs.appendFileSync(fx.scannerPath, '# behavior changed\n')
  assert.throws(() => validateFormalScannerProvenance(fx), /未綁 current scan_biaotai\.py source SHA/)
}))

test('formal ranking carrier 不得因 public issuance artifact／projection 存在而跳過 provenance', () => withFixture((fx) => {
  const card = readJson(fx.cardDataPath)
  card.public_issuance_projection = []
  writeJson(fx.cardDataPath, card)
  writeJson(path.join(fx.episodeDir, 'public-issuance.json'), { episode: 'EP50' })
  const result = validateFormalScannerProvenance(fx)
  assert.equal(result.applicable, true)
  assert.equal(result.lane, 'formal_scanner')
}))

test('formal ranking carrier 不得與人工 editorial override 並存', () => withFixture((fx) => {
  writeJson(path.join(fx.episodeDir, 'biaotai-editorial-override.json'), {
    owner_signoff: null,
    source_scan_policy: 'a2-provisional-r1-2026-08-15',
    public_q1_stock_ids: ['9999'],
  })
  assert.throws(
    () => validateFormalScannerProvenance(fx),
    /不得與 biaotai-editorial-override\.json 並存/,
  )
}))

test('formal lane 的人讀 biaotai-scan.md 不得殘留 A2／神達 Q1', () => withFixture((fx) => {
  fs.writeFileSync(path.join(fx.episodeDir, 'biaotai-scan.md'), `# stale summary

> Selection policy：a2-provisional-r1-2026-08-15 · sha256 \`${HASH}\`

## 埋伏主榜
| 股 |
|---|
| 神達 9999 |

## 已發動榜
| 股 |
|---|
| 二號 2222 |

## ③ 流出要避
| 股 |
|---|

## ④ 看戲別當佈局
| 股 |
|---|
| 四號 4444 |
`)
  assert.throws(
    () => validateFormalScannerProvenance(fx),
    /biaotai-scan\.md 沒有投影 current selection policy/,
  )
}))

test('mutation: EP50 formal 刪除 biaotai-scan.md 必須 BLOCK', () => withFixture((fx) => {
  fs.rmSync(fx.scanMarkdownPath)
  assert.throws(
    () => validateFormalScannerProvenance(fx),
    /EP50 formal scanner 必須有 biaotai-scan\.md/,
  )
}))

test('mutation: 非 EP50 formal 刪除 biaotai-scan.md 也必須 BLOCK', () =>
  withFixture((fx) => {
    fs.rmSync(fx.scanMarkdownPath)
    assert.throws(
      () => validateFormalScannerProvenance(fx),
      /EP46 formal scanner 必須有 biaotai-scan\.md/,
    )
  }, { episode: 'ep46' }))

test('thesis_led_editorial-only carrier 明確跳過 formal provenance，不冒充 model PASS', () => withFixture((fx) => {
  const card = readJson(fx.cardDataPath)
  delete card.ranking
  delete card.empty_quadrants
  card.public_issuance_projection = []
  writeJson(fx.cardDataPath, card)
  fs.rmSync(fx.ledgerPath)
  fs.rmSync(fx.scanPath)
  const result = validateFormalScannerProvenance(fx)
  assert.deepEqual(result, {
    applicable: false,
    lane: 'thesis_led_editorial',
    reason: 'editorial_only_projection_without_formal_ranking',
  })
}))

test('EP50 legacy ledger 缺 producer hash 時，exact non-selection transition 可 grandfather', () => withFixture((fx) => {
  writeLegacyTransition(fx)
  const result = validateFormalScannerProvenance(fx)
  assert.equal(result.applicable, true)
  assert.equal(result.lane, 'formal_scanner')
  assert.equal(result.provenance_transition, TRANSITION_CONTRACT_VERSION)
}))

for (const [field, label] of [
  ['selection_change', 'selection change'],
  ['roster_change', 'roster change'],
  ['publication', 'publication'],
]) {
  test(`mutation: ${label} authorization false→true 即使雙 witness 同步也必須 BLOCK`, () =>
    withFixture((fx) => {
      const transition = writeLegacyTransition(fx)
      transition.authorization[field] = true
      rewriteReviewWitnesses(fx, transition)
      writeTransitionAttestation(fx.transitionAttestationPath, transition)
      assert.throws(
        () => validateFormalScannerProvenance(fx),
        /不得授權 selection／roster／publication 變更/,
      )
    }))
}

for (const [field, value, label] of [
  ['version', 'drifted-policy-v2', 'version'],
  ['sha256', '9'.repeat(64), 'SHA'],
]) {
  test(`mutation: transition selection policy ${label} drift 即使雙 witness 同步也必須 BLOCK`, () =>
    withFixture((fx) => {
      const transition = writeLegacyTransition(fx)
      transition.selection_policy[field] = value
      rewriteReviewWitnesses(fx, transition)
      writeTransitionAttestation(fx.transitionAttestationPath, transition)
      assert.throws(
        () => validateFormalScannerProvenance(fx),
        /selection_policy 未 exact bind A3 scan/,
      )
    }))
}

test('mutation: transition 偷換 A2 version＋valid non-A3 SHA 即使雙 witness 同步也必須 BLOCK', () =>
  withFixture((fx) => {
    const transition = writeLegacyTransition(fx)
    transition.selection_policy.version = 'a2-provisional-r1-2026-08-15'
    transition.selection_policy.sha256 = '7'.repeat(64)
    rewriteReviewWitnesses(fx, transition)
    writeTransitionAttestation(fx.transitionAttestationPath, transition)
    assert.throws(
      () => validateFormalScannerProvenance(fx),
      /selection_policy 未 exact bind A3 scan/,
    )
  }))

test('mutation: grandfather replay 缺 frozen source manifest 必須 BLOCK', () => withFixture((fx) => {
  const transition = writeLegacyTransition(fx)
  delete transition.current_replay.source_manifest_sha256
  writeTransitionAttestation(fx.transitionAttestationPath, transition)
  assert.throws(
    () => validateFormalScannerProvenance(fx),
    /current scanner replay 沒有 exact bind frozen source manifest/,
  )
}))

test('mutation: grandfather historical producer hash 與 git blob 不符必須 BLOCK', () => withFixture((fx) => {
  const transition = writeLegacyTransition(fx)
  transition.historical_producer.scanner_source_sha256 = 'e'.repeat(64)
  writeTransitionAttestation(fx.transitionAttestationPath, transition)
  assert.throws(
    () => validateFormalScannerProvenance(fx),
    /historical producer source SHA 與 git blob 不符/,
  )
}))

test('mutation: grandfather 後 current scanner code drift 必須 BLOCK', () => withFixture((fx) => {
  writeLegacyTransition(fx)
  fs.appendFileSync(fx.scannerPath, '# current behavior drifted after attestation\n')
  assert.throws(
    () => validateFormalScannerProvenance(fx),
    /current scanner replay 沒有 exact bind source／policy／same roster outcome/,
  )
}))

test('mutation: grandfather attestation roster 偷換 outsider 必須 BLOCK', () => withFixture((fx) => {
  const transition = writeLegacyTransition(fx)
  transition.finalized_roster.q2 = ['2222', '9999']
  writeTransitionAttestation(fx.transitionAttestationPath, transition)
  assert.throws(
    () => validateFormalScannerProvenance(fx),
    /沒有 exact bind historical selection snapshot／sector context／roster/,
  )
}))

test('mutation: replay selection snapshot 任填合法 SHA 也必須被 canonical oracle BLOCK', () => withFixture((fx) => {
  const transition = writeLegacyTransition(fx)
  transition.current_replay.selection_snapshot_sha256 = 'f'.repeat(64)
  writeTransitionAttestation(fx.transitionAttestationPath, transition)
  assert.throws(
    () => validateFormalScannerProvenance(fx),
    /replay selection snapshot 沒有 canonical components oracle/,
  )
}))

test('mutation: historical sector context 宣告未綁 snapshot components 必須 BLOCK', () => withFixture((fx) => {
  const transition = writeLegacyTransition(fx)
  transition.historical_sector_context_sha256 = 'f'.repeat(64)
  writeTransitionAttestation(fx.transitionAttestationPath, transition)
  assert.throws(
    () => validateFormalScannerProvenance(fx),
    /沒有 exact bind historical selection snapshot／sector context／roster/,
  )
}))

for (const [label, mutate] of [
  ['snapshot relation 擴張成多 component diff', (transition) => {
    transition.current_replay.snapshot_relation = 'multiple_components_differ'
  }],
  ['snapshot difference component 偷換 taxonomy', (transition) => {
    transition.current_replay.snapshot_difference_component = 'taxonomy_sha256'
  }],
  ['snapshot difference reason 改成模糊人工說法', (transition) => {
    transition.current_replay.snapshot_difference_reason_code = 'manual_research_adjustment'
  }],
]) {
  test(`mutation: ${label} 必須 BLOCK`, () => withFixture((fx) => {
    const transition = writeLegacyTransition(fx)
    mutate(transition)
    writeTransitionAttestation(fx.transitionAttestationPath, transition)
    assert.throws(
      () => validateFormalScannerProvenance(fx),
      /replay snapshot difference declaration 不合法/,
    )
  }))
}

test('mutation: grandfather 綁定後 ledger 原行任意漂移必須 BLOCK', () => withFixture((fx) => {
  writeLegacyTransition(fx)
  const ledger = JSON.parse(fs.readFileSync(fx.ledgerPath, 'utf8'))
  ledger.non_selection_note = 'mutated after attestation'
  fs.writeFileSync(fx.ledgerPath, `${JSON.stringify(ledger)}\n`)
  assert.throws(
    () => validateFormalScannerProvenance(fx),
    /沒有 exact bind legacy policy ledger row/,
  )
}))

test('mutation: append-only transition 最新 revision 撤銷後必須 BLOCK', () => withFixture((fx) => {
  const approved = writeLegacyTransition(fx)
  const revoked = structuredClone(approved)
  revoked.revision = 2
  revoked.previous_record_sha256 = transitionBlockSha(approved)
  revoked.decision = 'revoked'
  appendTransitionAttestation(fx.transitionAttestationPath, revoked)
  assert.throws(
    () => validateFormalScannerProvenance(fx),
    /最新 revision 未批准 exact non-selection grandfather/,
  )
}))

test('mutation: append-only transition previous hash 斷鏈必須 BLOCK', () => withFixture((fx) => {
  const approved = writeLegacyTransition(fx)
  const second = structuredClone(approved)
  second.revision = 2
  second.previous_record_sha256 = '0'.repeat(64)
  appendTransitionAttestation(fx.transitionAttestationPath, second)
  assert.throws(
    () => validateFormalScannerProvenance(fx),
    /revision 2 沒有 append-only hash chain/,
  )
}))

test('mutation: 雙模型 review source bytes 漂移必須 BLOCK', () => withFixture((fx) => {
  const transition = writeLegacyTransition(fx)
  const claudeSource = path.join(fx.episodeDir, transition.signoffs[0].source)
  fs.appendFileSync(claudeSource, 'mutated after signoff\n')
  assert.throws(
    () => validateFormalScannerProvenance(fx),
    /transition\.signoffs\.claude\.source_sha256 沒有 exact bind review source/,
  )
}))

test('mutation: Claude review 缺 structured witness block 必須 BLOCK', () => withFixture((fx) => {
  const transition = writeLegacyTransition(fx)
  const signoff = transition.signoffs.find(({ model }) => model === 'claude')
  const source = path.join(fx.episodeDir, signoff.source)
  fs.writeFileSync(source, '# Claude review\n\nAPPROVE in prose only.\n')
  signoff.source_sha256 = hashFile(source)
  writeTransitionAttestation(fx.transitionAttestationPath, transition)
  assert.throws(
    () => validateFormalScannerProvenance(fx),
    /必須有且只有一個 structured witness block；actual=0/,
  )
}))

test('mutation: Claude review 有兩個 structured witness blocks 必須 BLOCK', () => withFixture((fx) => {
  const transition = writeLegacyTransition(fx)
  const signoff = transition.signoffs.find(({ model }) => model === 'claude')
  const source = path.join(fx.episodeDir, signoff.source)
  fs.appendFileSync(source, `\n${reviewWitnessBlock(transition, signoff)}\n`)
  signoff.source_sha256 = hashFile(source)
  writeTransitionAttestation(fx.transitionAttestationPath, transition)
  assert.throws(
    () => validateFormalScannerProvenance(fx),
    /必須有且只有一個 structured witness block；actual=2/,
  )
}))

test('mutation: Codex structured witness 與 transition identity 不同必須 BLOCK', () => withFixture((fx) => {
  const transition = writeLegacyTransition(fx)
  const signoff = transition.signoffs.find(({ model }) => model === 'codex')
  const source = path.join(fx.episodeDir, signoff.source)
  const review = fs.readFileSync(source, 'utf8').replace(
    `replay_sector_context_sha256: ${transition.current_replay.sector_context_sha256}`,
    `replay_sector_context_sha256: ${'f'.repeat(64)}`,
  )
  fs.writeFileSync(source, review)
  signoff.source_sha256 = hashFile(source)
  writeTransitionAttestation(fx.transitionAttestationPath, transition)
  assert.throws(
    () => validateFormalScannerProvenance(fx),
    /structured witness 沒有 exact 對照 transition identity／邊界/,
  )
}))

test('mutation: review source symlink 逃出 episodeDir 必須 BLOCK', () => withFixture((fx) => {
  const transition = writeLegacyTransition(fx)
  const claudeSignoff = transition.signoffs[0]
  const claudeSource = path.join(fx.episodeDir, claudeSignoff.source)
  const externalReview = path.join(fx.root, 'external-claude-review.md')
  fs.writeFileSync(externalReview, 'external review bytes\n')
  fs.rmSync(claudeSource)
  fs.symlinkSync(externalReview, claudeSource)
  claudeSignoff.source_sha256 = hashFile(externalReview)
  writeTransitionAttestation(fx.transitionAttestationPath, transition)
  assert.throws(
    () => validateFormalScannerProvenance(fx),
    /source 經 symlink 離開 episodeDir/,
  )
}))

test('mutation: EP50 transition 不得套用其他 episode', () => withFixture((fx) => {
  writeLegacyTransition(fx)
  const ep51Dir = path.join(path.dirname(fx.episodeDir), 'ep51')
  assert.throws(
    () => validateEp50FormalProvenanceTransition({
      episodeDir: ep51Dir,
      attestationPath: fx.transitionAttestationPath,
    }),
    /僅限 EP50，不得套用 EP51/,
  )
}))

test('consumer CLI 對 thesis_led_editorial 不套 formal Q4 歷史揭露', () => withFixture((fx) => {
  const card = readJson(fx.cardDataPath)
  delete card.ranking
  delete card.empty_quadrants
  card.public_issuance_projection = [{ kind: 'comparison', id: '4444' }]
  writeJson(fx.cardDataPath, card)
  const cli = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'check-biaotai-card-disclosure.mjs')
  const output = execFileSync(process.execPath, [cli, 'ep50', '--podcast-dir', fx.podcastDir], { encoding: 'utf8' })
  assert.match(output, /PASS（不適用）: ep50 走 thesis_led_editorial/)
  assert.match(output, /不套 formal scanner 的 Q4 歷史揭露/)
}))

test('scan producer 會把自己的 source SHA 寫進 input_hashes', () => {
  const source = fs.readFileSync(path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'scan_biaotai.py'), 'utf8')
  assert.match(
    source,
    /"producer:scan_biaotai\.py": sha256_file\(Path\(__file__\)\.resolve\(\)\)/,
  )
})

test('check-biaotai-card-disclosure 會實際執行 formal provenance gate', () => withFixture((fx) => {
  const scan = readJson(fx.scanPath)
  scan.divergence_ranking = []
  writeJson(fx.scanPath, scan)
  const finalization = readJson(fx.finalizationPath)
  finalization.scan_sha256 = hashFile(fx.scanPath)
  writeJson(fx.finalizationPath, finalization)
  const card = readJson(fx.cardDataPath)
  card.generated_from['biaotai-scan.json'] = hashFile(fx.scanPath)
  card.generated_from['selection-finalization.json'] = hashFile(fx.finalizationPath)
  writeJson(fx.cardDataPath, card)

  const cli = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'check-biaotai-card-disclosure.mjs')
  const pass = execFileSync(process.execPath, [cli, 'ep50', '--podcast-dir', fx.podcastDir], { encoding: 'utf8' })
  assert.match(pass, /provenance lane=formal_scanner/)

  fs.appendFileSync(fx.scannerPath, '# drift after preregistration\n')
  assert.throws(
    () => execFileSync(process.execPath, [cli, 'ep50', '--podcast-dir', fx.podcastDir], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    }),
    (error) => {
      assert.match(`${error.stdout ?? ''}${error.stderr ?? ''}`, /未綁 current scan_biaotai\.py source SHA/)
      return true
    },
  )
}))
