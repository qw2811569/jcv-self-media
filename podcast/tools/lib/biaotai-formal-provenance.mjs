import crypto from 'node:crypto'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'

import { validateHybridQuadrantSelection } from './hybrid-quadrant-selection.mjs'

export const FORMAL_SCANNER_INPUT_HASH_KEY = 'producer:scan_biaotai.py'
export const EP50_FORMAL_TRANSITION_CONTRACT_VERSION = 'ep50-formal-provenance-transition-v1'
export const EP50_FORMAL_TRANSITION_DECISION_BASENAME =
  '2026-08-29-ep50-formal-provenance-transition.md'
const QUADRANTS = ['q1', 'q2', 'q3', 'q4']
const STOCK_ID = /^[1-9][0-9]{3}$/
const SHA256 = /^[0-9a-f]{64}$/
const GIT_COMMIT = /^[0-9a-f]{40}$/
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const ATTESTATION_BEGIN = '<!-- ep50-formal-provenance-transition:begin -->'
const ATTESTATION_END = '<!-- ep50-formal-provenance-transition:end -->'
const REVIEW_WITNESS_CONTRACT_VERSION = 'ep50-formal-provenance-review-witness-v1'
const REVIEW_WITNESS_BEGIN = '<!-- ep50-formal-provenance-review-witness:begin -->'
const REVIEW_WITNESS_END = '<!-- ep50-formal-provenance-review-witness:end -->'
const ATTESTATION_FIELDS = new Set([
  'transition_contract',
  'episode',
  'revision',
  'previous_record_sha256',
  'decision',
  'transition_kind',
  'scope',
  'reason_code',
  'approved_at',
  'observation_starts_on',
  'approval_precedes_observation',
  'authorization_selection_change',
  'authorization_roster_change',
  'authorization_publication',
  'selection_policy_version',
  'selection_policy_sha256',
  'historical_producer_git_commit',
  'historical_producer_source_path',
  'historical_producer_scanner_sha256',
  'artifact_biaotai_scan_sha256',
  'artifact_selection_first_pass_sha256',
  'artifact_selection_preflight_sha256',
  'artifact_selection_finalization_sha256',
  'ledger_revision',
  'ledger_run_id',
  'ledger_row_sha256',
  'ledger_missing_input_hash_key',
  'historical_selection_snapshot_sha256',
  'historical_sector_context_sha256',
  ...QUADRANTS.map((quadrant) => `roster_${quadrant}`),
  'replay_performed_at',
  'replay_data_as_of',
  'replay_source_manifest_contract',
  'replay_source_count',
  'replay_source_manifest_sha256',
  'replay_scanner_source_sha256',
  'replay_selection_policy_version',
  'replay_selection_policy_sha256',
  'replay_selection_snapshot_sha256',
  'replay_sector_context_sha256',
  'replay_snapshot_relation',
  'replay_snapshot_difference_component',
  'replay_snapshot_difference_reason_code',
  'replay_outcome',
  ...QUADRANTS.map((quadrant) => `replay_roster_${quadrant}`),
  'claude_scope',
  'claude_decision',
  'claude_source',
  'claude_source_sha256',
  'codex_scope',
  'codex_decision',
  'codex_source',
  'codex_source_sha256',
])
const REVIEW_WITNESS_FIELDS = new Set([
  'witness_contract',
  'episode',
  'model',
  'scope',
  'decision',
  'transition_contract',
  'selection_policy_version',
  'selection_policy_sha256',
  'historical_selection_snapshot_sha256',
  'historical_sector_context_sha256',
  'replay_selection_snapshot_sha256',
  'replay_sector_context_sha256',
  'replay_snapshot_relation',
  'replay_snapshot_difference_component',
  'replay_snapshot_difference_reason_code',
  ...QUADRANTS.map((quadrant) => `roster_${quadrant}`),
  'authorization_selection_change',
  'authorization_roster_change',
  'authorization_publication',
])

const readJson = (file, label) => {
  if (!fs.existsSync(file)) throw new Error(`${label} 不存在：${file}`)
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (error) {
    throw new Error(`${label} 不是合法 JSON：${error.message}`)
  }
}

const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
const sha256Text = (value) => crypto.createHash('sha256').update(String(value)).digest('hex')
const sha256Bytes = (value) => crypto.createHash('sha256').update(value).digest('hex')
const canonicalJson = (value) => {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) =>
      `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`
  }
  return JSON.stringify(value)
}
const canonicalSha256 = (value) => sha256Text(canonicalJson(value))
const sourceManifestIdentity = (sources) => {
  if (!Array.isArray(sources) || !sources.length) {
    throw new Error('scan.sources 必須是非空 official source manifest')
  }
  const manifest = sources.map((source, index) => {
    const identity = {
      source: String(source?.source ?? ''),
      url: String(source?.url ?? ''),
      sha256: String(source?.sha256 ?? ''),
    }
    if (!identity.source || !identity.url || !SHA256.test(identity.sha256)) {
      throw new Error(`scan.sources[${index}] 缺 source／url／SHA-256`)
    }
    return identity
  })
  return {
    count: manifest.length,
    sha256: sha256Text(JSON.stringify(manifest)),
  }
}

const normalizeEpisode = (value, label) => {
  const match = String(value ?? '').match(/^ep([1-9]\d*)$/i)
    ?? String(value ?? '').match(/^([1-9]\d*)$/)
  if (!match) throw new Error(`${label} 不是 EP<正整數>：${String(value ?? '') || '(空值)'}`)
  return `EP${Number(match[1])}`
}

const episodeNumber = (episode) => Number(normalizeEpisode(episode, 'episode').slice(2))

const exactRoster = (value, label) => {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      !isDeepStrictEqual(Object.keys(value).sort(), [...QUADRANTS].sort())) {
    throw new Error(`${label} 必須 exact q1-q4`)
  }
  const roster = {}
  const seen = new Set()
  for (const quadrant of QUADRANTS) {
    if (!Array.isArray(value[quadrant])) throw new Error(`${label}.${quadrant} 必須是 array`)
    roster[quadrant] = value[quadrant].map((stockId) => String(stockId))
    if (new Set(roster[quadrant]).size !== roster[quadrant].length ||
        roster[quadrant].some((stockId) => !STOCK_ID.test(stockId))) {
      throw new Error(`${label}.${quadrant} 含重複或非四碼普通股代號`)
    }
    for (const stockId of roster[quadrant]) {
      if (seen.has(stockId)) throw new Error(`${label} 同一代號跨格重複：${stockId}`)
      seen.add(stockId)
    }
  }
  return roster
}

const receiptRoster = (receipt, label) => exactRoster(
  Object.fromEntries(QUADRANTS.map((quadrant) => [
    quadrant,
    receipt?.quadrants?.[quadrant]?.selected_stock_ids,
  ])),
  label,
)

const cardRoster = (cardData) => {
  if (!Array.isArray(cardData?.ranking)) throw new Error('formal card-data.ranking 必須是 array')
  const roster = Object.fromEntries(QUADRANTS.map((quadrant) => [quadrant, []]))
  const seen = new Set()
  for (const [index, row] of cardData.ranking.entries()) {
    const stockId = String(row?.code ?? '')
    const quadrantNumber = Number(row?.quadrant)
    if (!STOCK_ID.test(stockId) || !Number.isInteger(quadrantNumber) ||
        quadrantNumber < 1 || quadrantNumber > 4) {
      throw new Error(`formal card-data.ranking[${index}] 缺合法 code／quadrant`)
    }
    if (seen.has(stockId)) throw new Error(`formal card-data.ranking 代號重複：${stockId}`)
    seen.add(stockId)
    roster[`q${quadrantNumber}`].push(stockId)
  }
  return roster
}

const cardEmptyQuadrants = (cardData) => {
  if (!Array.isArray(cardData?.empty_quadrants)) {
    throw new Error('formal card-data.empty_quadrants 必須是 array')
  }
  const values = cardData.empty_quadrants.map(Number)
  if (values.some((value) => !Number.isInteger(value) || value < 1 || value > 4) ||
      new Set(values).size !== values.length) {
    throw new Error('formal card-data.empty_quadrants 含重複或非 1-4 格號')
  }
  return values.sort((a, b) => a - b)
}

const scannerMarkdownRoster = (file, policyVersion, policySha) => {
  const text = fs.readFileSync(file, 'utf8')
  const policyIdentity = `Selection policy：${policyVersion} · sha256 \`${policySha}\``
  if (!text.includes(policyIdentity)) {
    throw new Error('biaotai-scan.md 沒有投影 current selection policy version／SHA')
  }
  const headings = {
    q1: '埋伏主榜',
    q2: '已發動榜',
    q3: '③ 流出要避',
    q4: '④ 看戲別當佈局',
  }
  const roster = {}
  for (const [quadrant, heading] of Object.entries(headings)) {
    const marker = `## ${heading}`
    const start = text.indexOf(marker)
    if (start < 0) throw new Error(`biaotai-scan.md 缺 ${marker}`)
    const bodyStart = start + marker.length
    const next = text.indexOf('\n## ', bodyStart)
    const section = text.slice(bodyStart, next < 0 ? text.length : next)
    roster[quadrant] = section
      .split(/\r?\n/u)
      .filter((line) => line.startsWith('|'))
      .map((line) => line.match(/\b([1-9]\d{3})\b/u)?.[1] ?? null)
      .filter(Boolean)
  }
  return exactRoster(roster, 'biaotai-scan.md roster')
}

const loadJsonLines = (file, label) => {
  if (!fs.existsSync(file)) throw new Error(`${label} 不存在：${file}`)
  const entries = []
  for (const [index, line] of fs.readFileSync(file, 'utf8').split(/\r?\n/).entries()) {
    if (!line.trim()) continue
    try {
      const payload = JSON.parse(line)
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        throw new Error('不是 object')
      }
      entries.push({
        payload,
        line: index + 1,
        raw: line,
        raw_sha256: sha256Text(line),
      })
    } catch (error) {
      throw new Error(`${label} 第 ${index + 1} 行不合法：${error.message}`)
    }
  }
  return entries
}

const loadLedger = (file) => {
  if (!fs.existsSync(file)) throw new Error(`formal scanner 找不到 policy ledger：${file}`)
  return loadJsonLines(file, 'policy ledger')
}

const defaultTransitionAttestationPath = (episodeDir) => path.resolve(
  path.dirname(episodeDir),
  '..',
  '..',
  'decisions',
  EP50_FORMAL_TRANSITION_DECISION_BASENAME,
)

const loadTransitionAttestations = (file) => {
  if (!fs.existsSync(file)) throw new Error(`formal provenance transition decision 不存在：${file}`)
  const entries = []
  let block = null
  for (const [index, line] of fs.readFileSync(file, 'utf8').split(/\r?\n/).entries()) {
    if (line.trim() === ATTESTATION_BEGIN) {
      if (block != null) throw new Error(`transition decision 第 ${index + 1} 行 nested begin`)
      block = { begin_line: index + 1, fields: {}, raw_lines: [] }
      continue
    }
    if (line.trim() === ATTESTATION_END) {
      if (block == null) throw new Error(`transition decision 第 ${index + 1} 行 orphan end`)
      const actualKeys = Object.keys(block.fields).sort()
      const expectedKeys = [...ATTESTATION_FIELDS].sort()
      if (!isDeepStrictEqual(actualKeys, expectedKeys)) {
        const missing = expectedKeys.filter((key) => !actualKeys.includes(key))
        const extra = actualKeys.filter((key) => !ATTESTATION_FIELDS.has(key))
        throw new Error(
          `transition decision block ${block.begin_line}-${index + 1} fields 不完整；` +
          `missing=${JSON.stringify(missing)} extra=${JSON.stringify(extra)}`,
        )
      }
      entries.push({
        fields: block.fields,
        begin_line: block.begin_line,
        end_line: index + 1,
        raw_sha256: sha256Text(block.raw_lines.join('\n')),
      })
      block = null
      continue
    }
    if (block == null) continue
    block.raw_lines.push(line)
    const match = line.match(/^([a-z0-9_]+):[ \t]*(.*)$/)
    if (!match) throw new Error(`transition decision 第 ${index + 1} 行不是固定 key: value`)
    const [, key, value] = match
    if (Object.hasOwn(block.fields, key)) {
      throw new Error(`transition decision 第 ${index + 1} 行 key 重複：${key}`)
    }
    block.fields[key] = value.trim()
  }
  if (block != null) throw new Error(`transition decision block ${block.begin_line} 缺 end marker`)
  if (!entries.length) throw new Error('EP50 formal provenance transition decision 找不到 attestation block')
  return entries
}

const attestationBoolean = (value, label) => {
  if (value === 'true') return true
  if (value === 'false') return false
  throw new Error(`${label} 必須是 true／false`)
}

const attestationInteger = (value, label) => {
  if (!/^(0|[1-9]\d*)$/.test(String(value ?? ''))) throw new Error(`${label} 必須是非負整數`)
  return Number(value)
}

const attestationRoster = (fields, prefix, label) => exactRoster(
  Object.fromEntries(QUADRANTS.map((quadrant) => {
    const value = fields[`${prefix}${quadrant}`]
    return [quadrant, value === 'EMPTY' ? [] : String(value).split(',')]
  })),
  label,
)

const selectionSnapshotComponents = (scan) => {
  const components = scan?.selection_snapshot_components
  const expectedKeys = [
    'selection_slot_date',
    'market_as_of_date',
    'selection_policy_sha256',
    'provisional_rankings',
    'taxonomy_sha256',
    'sector_context_sha256',
  ].sort()
  if (!components || typeof components !== 'object' || Array.isArray(components) ||
      !isDeepStrictEqual(Object.keys(components).sort(), expectedKeys)) {
    throw new Error('EP50 historical selection_snapshot_components 不是 exact A3 canonical payload')
  }
  const componentRoster = exactRoster(
    components.provisional_rankings,
    'selection_snapshot_components.provisional_rankings',
  )
  const scanRoster = exactRoster(scan?.provisional_rankings, 'scan.provisional_rankings')
  const selectionSlotDate = String(
    scan?.metadata?.selection_slot_date ?? scan?.metadata?.selection_week_end ?? '',
  )
  const marketAsOfDate = String(scan?.metadata?.market_as_of_date ?? '')
  if (!ISO_DATE.test(components.selection_slot_date) ||
      !ISO_DATE.test(components.market_as_of_date) ||
      components.selection_slot_date !== selectionSlotDate ||
      components.market_as_of_date !== marketAsOfDate ||
      components.selection_policy_sha256 !== scan?.metadata?.selection_policy_sha256 ||
      !SHA256.test(String(components.taxonomy_sha256 ?? '')) ||
      !SHA256.test(String(components.sector_context_sha256 ?? '')) ||
      !isDeepStrictEqual(componentRoster, scanRoster) ||
      canonicalSha256(components) !== scan.selection_snapshot_sha256) {
    throw new Error('EP50 historical selection_snapshot_components 未自洽綁定 date／policy／rankings／snapshot')
  }
  return components
}

const loadReviewWitness = (file, label) => {
  const entries = []
  let block = null
  for (const [index, line] of fs.readFileSync(file, 'utf8').split(/\r?\n/).entries()) {
    if (line.trim() === REVIEW_WITNESS_BEGIN) {
      if (block != null) throw new Error(`${label} 第 ${index + 1} 行 nested witness begin`)
      block = { begin_line: index + 1, fields: {} }
      continue
    }
    if (line.trim() === REVIEW_WITNESS_END) {
      if (block == null) throw new Error(`${label} 第 ${index + 1} 行 orphan witness end`)
      const actualKeys = Object.keys(block.fields).sort()
      const expectedKeys = [...REVIEW_WITNESS_FIELDS].sort()
      if (!isDeepStrictEqual(actualKeys, expectedKeys)) {
        const missing = expectedKeys.filter((key) => !actualKeys.includes(key))
        const extra = actualKeys.filter((key) => !REVIEW_WITNESS_FIELDS.has(key))
        throw new Error(
          `${label} witness ${block.begin_line}-${index + 1} fields 不完整；` +
          `missing=${JSON.stringify(missing)} extra=${JSON.stringify(extra)}`,
        )
      }
      entries.push(block.fields)
      block = null
      continue
    }
    if (block == null) continue
    const match = line.match(/^([a-z0-9_]+):[ \t]*(.*)$/)
    if (!match) throw new Error(`${label} 第 ${index + 1} 行不是固定 key: value witness`)
    const [, key, value] = match
    if (Object.hasOwn(block.fields, key)) {
      throw new Error(`${label} 第 ${index + 1} 行 witness key 重複：${key}`)
    }
    block.fields[key] = value.trim()
  }
  if (block != null) throw new Error(`${label} witness block ${block.begin_line} 缺 end marker`)
  if (entries.length !== 1) {
    throw new Error(`${label} 必須有且只有一個 structured witness block；actual=${entries.length}`)
  }
  return entries[0]
}

const transitionReviewSource = (episodeDir, signoff, label, { model, transition }) => {
  const source = String(signoff?.source ?? '')
  if (!source || path.isAbsolute(source)) throw new Error(`${label}.source 必須是 episode-relative path`)
  const resolved = path.resolve(episodeDir, source)
  const relative = path.relative(episodeDir, resolved)
  if (relative === '..' || relative.startsWith(`..${path.sep}`)) {
    throw new Error(`${label}.source 不得離開 episodeDir`)
  }
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
    throw new Error(`${label}.source 不存在：${source}`)
  }
  const realEpisodeDir = fs.realpathSync(episodeDir)
  const realSource = fs.realpathSync(resolved)
  const realRelative = path.relative(realEpisodeDir, realSource)
  if (realRelative === '..' || realRelative.startsWith(`..${path.sep}`)) {
    throw new Error(`${label}.source 經 symlink 離開 episodeDir`)
  }
  if (signoff.source_sha256 !== sha256(resolved)) {
    throw new Error(`${label}.source_sha256 沒有 exact bind review source`)
  }
  const witness = loadReviewWitness(resolved, label)
  const expectedWitness = {
    witness_contract: REVIEW_WITNESS_CONTRACT_VERSION,
    episode: 'EP50',
    model,
    scope: signoff.scope,
    decision: signoff.decision,
    transition_contract: transition.transition_contract,
    selection_policy_version: transition.selection_policy_version,
    selection_policy_sha256: transition.selection_policy_sha256,
    historical_selection_snapshot_sha256: transition.historical_selection_snapshot_sha256,
    historical_sector_context_sha256: transition.historical_sector_context_sha256,
    replay_selection_snapshot_sha256: transition.replay_selection_snapshot_sha256,
    replay_sector_context_sha256: transition.replay_sector_context_sha256,
    replay_snapshot_relation: transition.replay_snapshot_relation,
    replay_snapshot_difference_component: transition.replay_snapshot_difference_component,
    replay_snapshot_difference_reason_code: transition.replay_snapshot_difference_reason_code,
    ...Object.fromEntries(QUADRANTS.map((quadrant) => [
      `roster_${quadrant}`,
      transition[`roster_${quadrant}`],
    ])),
    authorization_selection_change: transition.authorization_selection_change,
    authorization_roster_change: transition.authorization_roster_change,
    authorization_publication: transition.authorization_publication,
  }
  if (!isDeepStrictEqual(witness, expectedWitness)) {
    throw new Error(`${label} structured witness 沒有 exact 對照 transition identity／邊界`)
  }
}

/**
 * EP50-only transition：只修補 legacy ledger 遺漏 producer source SHA。
 * 它不能批准選股、名單或發布變更；任一 current artifact／ledger／replay／review
 * identity 漂移都會 fail closed。
 */
export function validateEp50FormalProvenanceTransition({
  episodeDir,
  attestationPath = defaultTransitionAttestationPath(episodeDir),
  ledgerEntry,
  scannerSha,
  scan,
  finalizedRoster,
  artifactPaths,
} = {}) {
  const episode = normalizeEpisode(path.basename(episodeDir), 'episodeDir')
  if (episode !== 'EP50') {
    throw new Error(`${EP50_FORMAL_TRANSITION_CONTRACT_VERSION} 僅限 EP50，不得套用 ${episode}`)
  }
  const entries = loadTransitionAttestations(attestationPath)
  for (const [index, entry] of entries.entries()) {
    const record = entry.fields
    const revision = attestationInteger(record.revision, `transition block ${entry.begin_line} revision`)
    if (record.transition_contract !== EP50_FORMAL_TRANSITION_CONTRACT_VERSION ||
        normalizeEpisode(record.episode, `transition block ${entry.begin_line} episode`) !== 'EP50' ||
        revision !== index + 1) {
      throw new Error(
        `formal provenance transition block ${entry.begin_line}-${entry.end_line} contract／episode／revision 不合法`,
      )
    }
    const expectedPrevious = index === 0 ? 'NONE' : entries[index - 1].raw_sha256
    if (record.previous_record_sha256 !== expectedPrevious) {
      throw new Error(`formal provenance transition revision ${revision} 沒有 append-only hash chain`)
    }
  }

  const transition = entries.at(-1).fields
  if (transition.decision !== 'approved' ||
      transition.transition_kind !== 'non_selection_provenance_grandfather' ||
      transition.scope !== 'EP50-only' ||
      transition.reason_code !== 'legacy_ledger_missing_producer_source_sha') {
    throw new Error('EP50 formal provenance transition 最新 revision 未批准 exact non-selection grandfather')
  }
  if (attestationBoolean(transition.authorization_selection_change, 'authorization_selection_change') ||
      attestationBoolean(transition.authorization_roster_change, 'authorization_roster_change') ||
      attestationBoolean(transition.authorization_publication, 'authorization_publication')) {
    throw new Error('EP50 formal provenance transition 不得授權 selection／roster／publication 變更')
  }

  const approvedAt = new Date(String(transition.approved_at ?? ''))
  const observationStartsOn = String(transition.observation_starts_on ?? '')
  const observationStart = new Date(`${observationStartsOn}T00:00:00+08:00`)
  const replayAt = new Date(String(transition.replay_performed_at ?? ''))
  if (!ISO_DATE.test(observationStartsOn) || Number.isNaN(approvedAt.getTime()) ||
      Number.isNaN(observationStart.getTime()) || Number.isNaN(replayAt.getTime()) ||
      replayAt > approvedAt || approvedAt >= observationStart ||
      !attestationBoolean(
        transition.approval_precedes_observation,
        'approval_precedes_observation',
      )) {
    throw new Error('EP50 formal provenance transition 必須由 observation window 前完成的 replay／approval 支撐')
  }

  const scanPolicyVersion = String(scan?.metadata?.selection_policy_version ?? '')
  const scanPolicySha = String(scan?.metadata?.selection_policy_sha256 ?? '')
  if (transition.selection_policy_version !== scanPolicyVersion ||
      transition.selection_policy_sha256 !== scanPolicySha) {
    throw new Error('EP50 formal provenance transition selection_policy 未 exact bind A3 scan')
  }
  const historicalCommit = String(transition.historical_producer_git_commit ?? '')
  const historicalSourcePath = String(transition.historical_producer_source_path ?? '')
  const historicalSourceSha = String(transition.historical_producer_scanner_sha256 ?? '')
  if (!GIT_COMMIT.test(historicalCommit) || !SHA256.test(historicalSourceSha) ||
      historicalSourcePath !== 'podcast/tools/scan_biaotai.py') {
    throw new Error('EP50 formal provenance transition 缺 historical producer commit／source SHA')
  }
  let historicalSourceBytes
  try {
    const sourceRepo = path.dirname(path.dirname(episodeDir))
    historicalSourceBytes = execFileSync(
      'git',
      ['-C', sourceRepo, 'show', `${historicalCommit}:${historicalSourcePath}`],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    )
  } catch (error) {
    throw new Error(`EP50 historical producer git blob 無法驗證：${error.stderr?.toString().trim() || error.message}`)
  }
  if (sha256Bytes(historicalSourceBytes) !== historicalSourceSha) {
    throw new Error('EP50 historical producer source SHA 與 git blob 不符')
  }

  const requiredArtifacts = {
    'biaotai-scan.json': 'artifact_biaotai_scan_sha256',
    'selection-first-pass.json': 'artifact_selection_first_pass_sha256',
    'selection-preflight.json': 'artifact_selection_preflight_sha256',
    'selection-finalization.json': 'artifact_selection_finalization_sha256',
  }
  for (const [name, field] of Object.entries(requiredArtifacts)) {
    const file = artifactPaths?.[name]
    if (!file || !fs.existsSync(file) || transition[field] !== sha256(file)) {
      throw new Error(`EP50 formal provenance transition 沒有 exact bind current ${name}`)
    }
  }

  const ledger = ledgerEntry?.payload
  if (!ledger || Object.hasOwn(ledger?.input_hashes ?? {}, FORMAL_SCANNER_INPUT_HASH_KEY)) {
    throw new Error('EP50 grandfather 僅適用 ledger 缺 producer source SHA，不適用既有錯 hash／其他漂移')
  }
  if (attestationInteger(transition.ledger_revision, 'ledger_revision') !== ledger.revision ||
      transition.ledger_run_id !== ledger.run_id ||
      transition.ledger_row_sha256 !== ledgerEntry.raw_sha256 ||
      transition.ledger_missing_input_hash_key !== FORMAL_SCANNER_INPUT_HASH_KEY) {
    throw new Error('EP50 formal provenance transition 沒有 exact bind legacy policy ledger row')
  }
  const historicalSnapshotComponents = selectionSnapshotComponents(scan)
  if (transition.historical_selection_snapshot_sha256 !== scan.selection_snapshot_sha256 ||
      transition.historical_selection_snapshot_sha256 !==
        ledger?.selection_finalization_identity?.selection_snapshot_sha256 ||
      transition.historical_sector_context_sha256 !==
        historicalSnapshotComponents.sector_context_sha256 ||
      !isDeepStrictEqual(attestationRoster(transition, 'roster_', 'transition finalized_roster'), finalizedRoster)) {
    throw new Error(
      'EP50 formal provenance transition 沒有 exact bind historical selection snapshot／sector context／roster',
    )
  }

  const sourceManifest = sourceManifestIdentity(scan.sources)
  if (transition.replay_data_as_of !== scan?.metadata?.market_as_of_date ||
      transition.replay_source_manifest_contract !== 'source-url-sha256-v1' ||
      attestationInteger(transition.replay_source_count, 'replay_source_count') !== sourceManifest.count ||
      transition.replay_source_manifest_sha256 !== sourceManifest.sha256) {
    throw new Error('EP50 current scanner replay 沒有 exact bind frozen source manifest')
  }
  const replaySectorContextSha = String(transition.replay_sector_context_sha256 ?? '')
  if (!SHA256.test(replaySectorContextSha) ||
      replaySectorContextSha === historicalSnapshotComponents.sector_context_sha256 ||
      transition.replay_snapshot_relation !== 'only_sector_context_differs_roster_exact' ||
      transition.replay_snapshot_difference_component !== 'sector_context_sha256' ||
      transition.replay_snapshot_difference_reason_code !==
        'historical_scanner_normal_week_gate_2pct_to_event_aware_3pct') {
    throw new Error('EP50 current scanner replay snapshot difference declaration 不合法')
  }
  const replaySnapshotComponents = {
    ...historicalSnapshotComponents,
    sector_context_sha256: replaySectorContextSha,
  }
  if (canonicalSha256(replaySnapshotComponents) !== transition.replay_selection_snapshot_sha256) {
    throw new Error('EP50 current scanner replay selection snapshot 沒有 canonical components oracle')
  }

  if (transition.replay_scanner_source_sha256 !== scannerSha ||
      transition.replay_selection_policy_version !== scanPolicyVersion ||
      transition.replay_selection_policy_sha256 !== scanPolicySha ||
      transition.replay_outcome !== 'exact_roster_match' ||
      !isDeepStrictEqual(
        attestationRoster(transition, 'replay_roster_', 'transition current_replay roster'),
        finalizedRoster,
      )) {
    throw new Error('EP50 current scanner replay 沒有 exact bind source／policy／same roster outcome')
  }

  for (const [model, expectedScope] of [
    ['claude', 'exact_a3_artifact_identity'],
    ['codex', 'ep50_non_selection_transition'],
  ]) {
    const signoff = {
      scope: transition[`${model}_scope`],
      decision: transition[`${model}_decision`],
      source: transition[`${model}_source`],
      source_sha256: transition[`${model}_source_sha256`],
    }
    if (signoff.decision !== 'APPROVE' || signoff.scope !== expectedScope) {
      throw new Error(`EP50 formal provenance transition ${model} signoff scope／decision 不合法`)
    }
    transitionReviewSource(
      episodeDir,
      signoff,
      `transition.signoffs.${model}`,
      { model, transition },
    )
  }

  return {
    contract_version: transition.transition_contract,
    revision: attestationInteger(transition.revision, 'transition revision'),
    current_replay_selection_snapshot_sha256: transition.replay_selection_snapshot_sha256,
  }
}

export function findBiaotaiSelectionCardDataFiles(episodeDir) {
  if (!fs.existsSync(episodeDir)) return []
  const matches = []
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name)
      if (entry.isSymbolicLink()) continue
      if (entry.isDirectory()) walk(file)
      else if (entry.name === 'card-data.json') {
        const payload = readJson(file, 'card-data.json')
        if (Object.hasOwn(payload ?? {}, 'ranking') ||
            Object.hasOwn(payload ?? {}, 'empty_quadrants') ||
            Object.hasOwn(payload ?? {}, 'public_issuance_projection')) {
          matches.push(file)
        }
      }
    }
  }
  walk(episodeDir)
  return matches.sort()
}

/**
 * Formal scanner lane 的 provenance closure。
 *
 * Carrier 決定 lane：有 ranking／empty_quadrants 就是 formal，即使同 episode
 * 另有 public-issuance research artifact 也不能跳過。只有沒有 formal fields、
 * 且 card-data 明寫 public_issuance_projection 時才是 editorial-only。
 */
export function validateFormalScannerProvenance({
  episodeDir,
  cardDataPath,
  ledgerPath = path.join(path.dirname(episodeDir), 'tools', 'biaotai-policy-ledger.jsonl'),
  scannerPath = path.join(path.dirname(episodeDir), 'tools', 'scan_biaotai.py'),
  transitionAttestationPath = defaultTransitionAttestationPath(episodeDir),
} = {}) {
  if (!episodeDir) throw new Error('episodeDir 必填')
  const expectedEpisode = normalizeEpisode(path.basename(episodeDir), 'episodeDir')
  const cardData = cardDataPath ? readJson(cardDataPath, 'selection card-data') : null
  const hasFormalCarrier = Object.hasOwn(cardData ?? {}, 'ranking') ||
    Object.hasOwn(cardData ?? {}, 'empty_quadrants')
  const hasProjection = Object.hasOwn(cardData ?? {}, 'public_issuance_projection')
  if (!hasFormalCarrier && hasProjection) {
    return {
      applicable: false,
      lane: 'thesis_led_editorial',
      reason: 'editorial_only_projection_without_formal_ranking',
    }
  }
  if (!cardDataPath || !hasFormalCarrier) {
    return { applicable: false, lane: 'absent', reason: 'formal_selection_card_data_not_found' }
  }

  const editorialOverridePath = path.join(episodeDir, 'biaotai-editorial-override.json')
  if (fs.existsSync(editorialOverridePath)) {
    throw new Error(
      'formal scanner carrier 不得與 biaotai-editorial-override.json 並存；' +
      '未簽字或不同 policy 的人工名單不得成為第二份選股權威',
    )
  }

  if (normalizeEpisode(cardData.episode, 'card-data.episode') !== expectedEpisode) {
    throw new Error(`card-data.episode 與目錄不符：${cardData.episode} != ${expectedEpisode}`)
  }
  const scanPath = path.join(episodeDir, 'biaotai-scan.json')
  const firstPassPath = path.join(episodeDir, 'selection-first-pass.json')
  const receiptPath = path.join(episodeDir, 'selection-preflight.json')
  const finalizationPath = path.join(episodeDir, 'selection-finalization.json')
  const scan = readJson(scanPath, 'biaotai-scan.json')
  const receipt = readJson(receiptPath, 'selection-preflight.json')
  const finalization = readJson(finalizationPath, 'selection-finalization.json')
  const scanSha = sha256(scanPath)
  const receiptSha = sha256(receiptPath)
  const finalizationSha = sha256(finalizationPath)

  if (normalizeEpisode(scan?.metadata?.episode, 'scan.metadata.episode') !== expectedEpisode) {
    throw new Error('scan.metadata.episode 與 formal card episode 不一致')
  }
  if (normalizeEpisode(finalization?.episode, 'selection-finalization.episode') !== expectedEpisode) {
    throw new Error('selection-finalization.episode 與 formal card episode 不一致')
  }
  if (finalization.contract_version !== 'selected-prefix-finalization-v1' ||
      finalization.scan_sha256 !== scanSha || finalization.receipt_sha256 !== receiptSha) {
    throw new Error('selection-finalization 沒有 exact bind current scan／finalized receipt')
  }
  if (finalization.first_pass_sha256 != null &&
      (!fs.existsSync(firstPassPath) || finalization.first_pass_sha256 !== sha256(firstPassPath))) {
    throw new Error('selection-finalization 沒有 exact bind current selection-first-pass.json')
  }
  if (finalization.selection_week_end !== scan?.metadata?.selection_week_end) {
    throw new Error('selection-finalization.selection_week_end 與 scan 不一致')
  }
  if (receipt.contract_version !== 'selected-prefix-preflight-v1' || receipt.gate !== 'PASS' ||
      scan?.selection_preflight?.contract_version !== 'selected-prefix-preflight-v1' ||
      scan?.selection_preflight?.gate !== 'PASS') {
    throw new Error('scan／finalized receipt 必須都是 selected-prefix-preflight-v1 PASS')
  }

  const finalizedRoster = receiptRoster(receipt, 'finalized receipt roster')
  const embeddedRoster = receiptRoster(scan.selection_preflight, 'scan embedded roster')
  if (!isDeepStrictEqual(embeddedRoster, finalizedRoster)) {
    throw new Error('scan embedded roster 與 finalized receipt roster 不一致')
  }

  const scanPolicyVersion = String(scan?.metadata?.selection_policy_version ?? '')
  const scanPolicyHash = String(scan?.metadata?.selection_policy_sha256 ?? '')
  if (!scanPolicyVersion || !SHA256.test(scanPolicyHash) ||
      scan.selection_policy_hash !== scanPolicyHash ||
      scan?.selection_policy?.policy_version !== scanPolicyVersion) {
    throw new Error('scan selection_policy version/hash/payload 沒有自洽')
  }
  const scanMarkdownPath = path.join(episodeDir, 'biaotai-scan.md')
  if (!fs.existsSync(scanMarkdownPath) || !fs.statSync(scanMarkdownPath).isFile()) {
    throw new Error(`${expectedEpisode} formal scanner 必須有 biaotai-scan.md 人讀投影`)
  }
  if (fs.existsSync(scanMarkdownPath)) {
    const markdownRoster = scannerMarkdownRoster(
      scanMarkdownPath,
      scanPolicyVersion,
      scanPolicyHash,
    )
    if (!isDeepStrictEqual(markdownRoster, finalizedRoster)) {
      throw new Error(
        `biaotai-scan.md 不是 finalized roster exact projection：` +
        `markdown=${JSON.stringify(markdownRoster)} finalized=${JSON.stringify(finalizedRoster)}`,
      )
    }
  }

  const allEpisodeRows = loadLedger(ledgerPath).filter((entry) =>
    Number(entry?.payload?.episode) === episodeNumber(expectedEpisode),
  )
  if (!allEpisodeRows.length) throw new Error(`${expectedEpisode} 沒有 policy ledger row`)
  const ledgerEntry = allEpisodeRows.at(-1)
  const ledger = ledgerEntry.payload
  if (ledger.valid_for_review !== true) {
    throw new Error(`${expectedEpisode} 最新 policy ledger row 不是 valid_for_review`)
  }
  if (ledger.selection_week_end !== scan?.metadata?.selection_week_end) {
    throw new Error('policy ledger selection_week_end 與 scan 不一致')
  }
  if (ledger.selection_policy_version !== scanPolicyVersion ||
      ledger.selection_policy_sha256 !== scanPolicyHash ||
      ledger?.selection_policy?.policy_version !== scanPolicyVersion ||
      !isDeepStrictEqual(ledger.selection_policy, scan.selection_policy)) {
    throw new Error('policy ledger 沒有 exact bind scan.selection_policy version/hash/payload')
  }

  if (!fs.existsSync(scannerPath)) throw new Error(`current scanner source 不存在：${scannerPath}`)
  const scannerSha = sha256(scannerPath)
  const ledgerScannerSha = ledger?.input_hashes?.[FORMAL_SCANNER_INPUT_HASH_KEY]
  let provenanceTransition = null
  if (ledgerScannerSha !== scannerSha) {
    if (ledgerScannerSha != null) {
      throw new Error(
        `policy ledger 未綁 current scan_biaotai.py source SHA；` +
        `${FORMAL_SCANNER_INPUT_HASH_KEY} expected=${scannerSha} actual=${ledgerScannerSha}`,
      )
    }
    if (!fs.existsSync(transitionAttestationPath)) {
      throw new Error(
        `policy ledger 未綁 current scan_biaotai.py source SHA；` +
        `${FORMAL_SCANNER_INPUT_HASH_KEY} expected=${scannerSha} actual=(缺)；` +
        `且沒有 ${EP50_FORMAL_TRANSITION_DECISION_BASENAME}`,
      )
    }
    provenanceTransition = validateEp50FormalProvenanceTransition({
      episodeDir,
      attestationPath: transitionAttestationPath,
      ledgerEntry,
      scannerSha,
      scan,
      finalizedRoster,
      artifactPaths: {
        'biaotai-scan.json': scanPath,
        'selection-first-pass.json': firstPassPath,
        'selection-preflight.json': receiptPath,
        'selection-finalization.json': finalizationPath,
      },
    })
  }

  const ledgerRoster = exactRoster(
    ledger?.selection_finalization_identity?.selected_stock_ids,
    'policy ledger finalized roster',
  )
  if (ledger?.selection_finalization_identity?.selection_snapshot_sha256 !==
      scan.selection_snapshot_sha256 ||
      ledger?.selection_finalization_identity?.preflight_contract_version !== receipt.contract_version ||
      ledger?.selection_finalization_identity?.preflight_gate !== receipt.gate ||
      !isDeepStrictEqual(ledgerRoster, finalizedRoster)) {
    throw new Error('policy ledger selection_finalization_identity 與 scan／finalized roster 不一致')
  }

  const generatedFrom = cardData.generated_from ?? {}
  for (const [name, expected] of [
    ['biaotai-scan.json', scanSha],
    ...(finalization.first_pass_sha256 == null
      ? []
      : [['selection-first-pass.json', sha256(firstPassPath)]]),
    ['selection-preflight.json', receiptSha],
    ['selection-finalization.json', finalizationSha],
  ]) {
    if (generatedFrom[name] !== expected) {
      throw new Error(`formal card-data.generated_from 沒有 pin current ${name}`)
    }
  }
  const hybridSelection = Object.hasOwn(cardData, 'hybrid_selection_authority')
    ? validateHybridQuadrantSelection({
        podcastDir: path.dirname(episodeDir),
        episodeDir,
        cardData,
        scan,
        finalization,
      })
    : null
  const effectiveRoster = hybridSelection?.roster ?? finalizedRoster
  const projectedRoster = cardRoster(cardData)
  if (!isDeepStrictEqual(projectedRoster, effectiveRoster)) {
    throw new Error(
      `formal card-data ranking 不是 ${hybridSelection ? 'hybrid' : 'finalized'} roster exact projection：` +
      `card=${JSON.stringify(projectedRoster)} expected=${JSON.stringify(effectiveRoster)}`,
    )
  }
  const expectedEmpty = QUADRANTS
    .filter((quadrant) => effectiveRoster[quadrant].length === 0)
    .map((quadrant) => Number(quadrant.slice(1)))
  if (!isDeepStrictEqual(cardEmptyQuadrants(cardData), expectedEmpty)) {
    throw new Error(
      `formal card-data empty_quadrants 不等於 finalized empty lanes：` +
      `card=${JSON.stringify(cardData.empty_quadrants)} finalized=${JSON.stringify(expectedEmpty)}`,
    )
  }

  return {
    applicable: true,
    lane: hybridSelection?.q1_authority === 'rule_trial' ? 'q1_rule_trial_scanner_q234' : hybridSelection ? 'hybrid_research_q1_scanner_q234' : 'formal_scanner',
    episode: expectedEpisode,
    selection_policy_version: scanPolicyVersion,
    selection_policy_sha256: scanPolicyHash,
    scanner_sha256: scannerSha,
    finalized_roster: effectiveRoster,
    ...(hybridSelection == null
      ? {}
      : {
          scanner_finalized_roster: finalizedRoster,
          hybrid_selection_contract: hybridSelection.contract_version,
          q1_cash_slots: hybridSelection.q1_cash_slots,
        }),
    ...(provenanceTransition == null
      ? {}
      : {
          provenance_transition: provenanceTransition.contract_version,
          provenance_transition_revision: provenanceTransition.revision,
        }),
  }
}
