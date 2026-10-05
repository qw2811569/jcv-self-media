#!/usr/bin/env node

import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'

import {
  assertManifestMatchesContract,
  buildManifest,
  loadEpisodeContract,
} from './lib/episode-contract.mjs'
import { sha256File, writeProductionReceipt } from './lib/production-receipt.mjs'
import {
  addCalendarDays,
  STRATEGY_COHORT_CONTRACT_VERSION,
  STRATEGY_COHORT_EFFECTIVE_EPISODE,
  STRATEGY_COHORT_EXPERIMENT_ID,
  strategyGovernanceAuthoritySha256,
  strategyPolicyPinsFromFreeze,
  verifySelectionPreflightReceipt,
} from './preflight-new-call.mjs'
import {
  registerCanonicalIssuances,
  selectionFinalizationGeneration,
  selectionExperimentRegistrationDisposition,
  strategyCohortRegistrationDisposition,
} from './lib/strategy-evaluation-loop.mjs'
import {
  validateFreezeConfig,
  validatePolicyPins,
} from './lib/strategy-governance.mjs'
import { parseEpisodeArg } from './lib/slot-params.mjs'
import { runSlot } from './lib/slot-runner.mjs'
import { confirmedDualMarketClosure } from './lib/market-closure.mjs'

export function findLedgerTail(markdown) {
  const lines = String(markdown).split(/\r?\n/)
  const sectionStart = lines.findIndex((line) => /^##\s+3\.\s+主題 Ledger/.test(line))
  if (sectionStart === -1) throw new Error('找不到 ep-planning-checklist.md §3 主題 Ledger')

  const nextHeadingOffset = lines
    .slice(sectionStart + 1)
    .findIndex((line) => /^##\s+/.test(line))
  const sectionEnd = nextHeadingOffset === -1
    ? lines.length
    : sectionStart + 1 + nextHeadingOffset
  const episodeRows = lines
    .slice(sectionStart + 1, sectionEnd)
    .filter((line) => /^\|\s*EP\d+\s*\|/.test(line))

  if (!episodeRows.length) throw new Error('ep-planning-checklist.md §3 Ledger 沒有 EP 資料列')
  return episodeRows.at(-1)
}

const ARTIFACT_SCHEMA = {
  'recording-market-pack': 'market-pack/v1',
  'market-pack': 'market-pack/v1',
  'sector-board': 'sector-board/v1',
}

function draftOrCanonical(episodeDir, kind, episode) {
  if (fs.existsSync(path.join(episodeDir, `${kind}.draft.json`))) return 'draft'
  const canonical = path.join(episodeDir, `${kind}.json`)
  if (!fs.existsSync(canonical)) return 'absent'

  try {
    const envelope = JSON.parse(fs.readFileSync(canonical, 'utf8'))
    const isPipelineDryRun = envelope.extensions != null &&
      Object.hasOwn(envelope.extensions, 'pipeline_dryrun')
    if (envelope.schema_version !== ARTIFACT_SCHEMA[kind] ||
        envelope.episode !== episode ||
        isPipelineDryRun) {
      return 'absent'
    }
    return 'canonical'
  } catch {
    return 'absent'
  }
}

const BIAOTAI_FINALIZATION_FILE = 'selection-finalization.json'
const BIAOTAI_LIVE_STRATEGY_FREEZE =
  'data/strategy-evaluation/q1-live-strategy-freeze.json'
const BIAOTAI_LIVE_STRATEGY_EFFECTIVE_EPISODE = 50
const ALLOWED_BIAOTAI_SELECTION_POLICY_BASENAMES = new Set([
  'biaotai-selection-policy-a2-r1-2026-08-15.json',
  'biaotai-selection-policy-a3-sector-first-r1-2026-08-23.json',
])

function canonicalBiaotaiSelectionPolicy(podcastDir, declared) {
  if (declared == null) return null
  if (typeof declared !== 'string' || !declared) {
    throw new Error('--biaotai-selection-policy 必須是 canonical repo-relative string')
  }
  if (path.isAbsolute(declared) || path.win32.isAbsolute(declared)) {
    throw new Error('--biaotai-selection-policy 不得是 absolute path')
  }
  if (declared.split(/[\\/]/).includes('..')) {
    throw new Error('--biaotai-selection-policy 不得含 .. traversal')
  }
  const requestedBasename = path.posix.basename(declared)
  if (!ALLOWED_BIAOTAI_SELECTION_POLICY_BASENAMES.has(requestedBasename)) {
    throw new Error(
      `--biaotai-selection-policy basename 不在 A2/A3 allowlist：${requestedBasename}`,
    )
  }
  if (declared !== `data/${requestedBasename}`) {
    throw new Error(
      '--biaotai-selection-policy 必須是 canonical repo-relative data/<allowlisted basename>',
    )
  }
  const dataDir = path.join(podcastDir, 'data')
  const canonicalDataDir = fs.realpathSync(dataDir)
  const canonicalCandidate = fs.realpathSync(path.join(podcastDir, declared))
  if (path.dirname(canonicalCandidate) !== canonicalDataDir) {
    throw new Error('--biaotai-selection-policy realpath 逃出 canonical podcast/data')
  }
  if (path.basename(canonicalCandidate) !== requestedBasename) {
    throw new Error('--biaotai-selection-policy symlink target basename 與 allowlist 宣告不一致')
  }
  return declared
}

function readJsonFile(file, label) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (error) {
    throw new Error(`${label} 無法讀取：${error.message}`)
  }
}

function actualBiaotaiPolicyPin(podcastDir, declared, label) {
  const relative = canonicalBiaotaiSelectionPolicy(podcastDir, declared)
  const file = path.join(podcastDir, relative)
  const policy = readJsonFile(file, label)
  return {
    path: relative,
    version: policy?.policy_version,
    sha256: sha256File(file),
  }
}

export function resolveBiaotaiSelectionPolicy({
  podcastDir,
  declared,
  episode,
  slotType,
  lane,
  status,
}) {
  const explicit = canonicalBiaotaiSelectionPolicy(podcastDir, declared)
  const runsFridayRelease = !status
    && slotType === 'fri'
    && (lane === 'release' || lane === 'all')
  if (!runsFridayRelease || episode < BIAOTAI_LIVE_STRATEGY_EFFECTIVE_EPISODE) {
    return explicit
  }

  const freezePath = path.join(podcastDir, BIAOTAI_LIVE_STRATEGY_FREEZE)
  if (!fs.existsSync(freezePath)) {
    throw new Error(
      `EP${BIAOTAI_LIVE_STRATEGY_EFFECTIVE_EPISODE}+ Friday release 缺 ` +
        `${BIAOTAI_LIVE_STRATEGY_FREEZE}；不得退回 scanner 預設 policy`,
    )
  }
  const freeze = readJsonFile(freezePath, 'biaotai live strategy freeze')
  validateFreezeConfig(freeze)
  const effectiveEpisode = parseEpisodeArg(freeze.effective_episode)
  if (effectiveEpisode !== BIAOTAI_LIVE_STRATEGY_EFFECTIVE_EPISODE) {
    throw new Error(
      `biaotai live strategy freeze effective_episode 必須維持 ` +
        `ep${BIAOTAI_LIVE_STRATEGY_EFFECTIVE_EPISODE}，目前=${freeze.effective_episode}`,
    )
  }
  const livePolicy = canonicalBiaotaiSelectionPolicy(podcastDir, freeze.live_policy.path)
  const shadowPolicy = canonicalBiaotaiSelectionPolicy(podcastDir, freeze.shadow_policy.path)
  validatePolicyPins(freeze, {
    live_policy: actualBiaotaiPolicyPin(podcastDir, livePolicy, 'frozen live policy'),
    shadow_policy: actualBiaotaiPolicyPin(podcastDir, shadowPolicy, 'frozen shadow policy'),
  })
  if (explicit && explicit !== livePolicy) {
    throw new Error(
      `EP${BIAOTAI_LIVE_STRATEGY_EFFECTIVE_EPISODE}+ Friday release ` +
        `--biaotai-selection-policy 必須等於 frozen live_policy ${livePolicy}`,
    )
  }
  return livePolicy
}

function restoreExactFileSnapshot(file, raw) {
  if (raw === null) {
    if (fs.existsSync(file)) fs.unlinkSync(file)
  } else {
    const temporary = `${file}.restore-${process.pid}`
    fs.writeFileSync(temporary, raw, { mode: 0o600 })
    const fd = fs.openSync(temporary, 'r')
    fs.fsyncSync(fd)
    fs.closeSync(fd)
    fs.renameSync(temporary, file)
  }
  const parentFd = fs.openSync(path.dirname(file), 'r')
  fs.fsyncSync(parentFd)
  fs.closeSync(parentFd)
}

function alreadyRegisteredSelection(podcastDir, episodeArg, selectionWeekEnd) {
  for (const name of ['issuance-cache.json', 'a3-a2-issuance-cache.json']) {
    const file = path.join(podcastDir, 'data/strategy-evaluation', name)
    if (!fs.existsSync(file)) continue
    const cache = readJsonFile(file, name)
    if (!Array.isArray(cache.entries)) throw new Error(`${name} 缺 entries；不得重跑 scanner`)
    if (cache.entries.some(entry => entry.episode === episodeArg)) return name
  }
  // The index is an independent append-once witness. A missing cache must not
  // make a registered week look fresh and allow the scanner to overwrite it.
  for (const name of ['issuance-index.json', 'a3-a2-issuance-index.json']) {
    const file = path.join(podcastDir, 'data/strategy-evaluation', name)
    if (!fs.existsSync(file)) continue
    const index = readJsonFile(file, name)
    if (!Array.isArray(index.entries)) throw new Error(`${name} 缺 entries；不得重跑 scanner`)
    if (index.entries.some(entry => entry.selection_week_end === selectionWeekEnd)) return name
  }
  return null
}

function isoPrefix(value) {
  return typeof value === 'string' ? value.match(/^(\d{4}-\d{2}-\d{2})/)?.[1] ?? null : null
}

function requiresProspectiveSelectionExperiment(scan) {
  // Legacy finalized scans predate policy-versioned experiment registration.
  // Current policies must delegate to the evaluator's single authority so A3
  // cannot be mistaken for the retired A2-vs-A1 paired experiment.
  if (scan?.selection_policy?.policy_version == null) return false
  return selectionExperimentRegistrationDisposition({
    episode: scan?.metadata?.episode,
    slotType: scan?.episode_contract?.slot_type,
    selectionPolicy: scan?.selection_policy,
  }).required
}

function hasFrozenSelectionExperiment(scan, receipt) {
  if (!requiresProspectiveSelectionExperiment(scan)) return true
  const experiment = receipt?.selection_experiment
  const live = experiment?.rosters?.a2_live
  const shadow = experiment?.rosters?.a1_shadow
  const proof = experiment?.shared_source_proof_sha256
  return (
    experiment?.contract_version === 'selected-prefix-union-preflight-v1'
    && experiment.experiment_id === 'q1-a2-live-vs-a1-shadow'
    && experiment.phase === 'FROZEN'
    && experiment.required_for_paired_evaluation === true
    && /^[0-9a-f]{64}$/.test(experiment.experiment_snapshot_sha256 ?? '')
    && /^[0-9a-f]{64}$/.test(experiment.issuance_contract_sha256 ?? '')
    && /^[0-9a-f]{64}$/.test(proof ?? '')
    && experiment.gate_a2 === 'PASS'
    && ['PASS', 'FAIL'].includes(experiment.gate_a1)
    && experiment.paired_admissible === (experiment.gate_a1 === 'PASS')
    && live?.source_proof_sha256 === proof
    && shadow?.source_proof_sha256 === proof
    && Array.isArray(live?.actual_selected_stock_ids)
    && Array.isArray(shadow?.actual_selected_stock_ids)
    && isDeepStrictEqual(scan.selection_experiment, experiment)
  )
}

function hasFrozenStrategyCohort(scan, receipt) {
  if (scan?.selection_policy?.policy_version == null) return true
  const required = strategyCohortRegistrationDisposition({
    episode: scan?.metadata?.episode,
    slotType: scan?.episode_contract?.slot_type,
    selectionPolicy: scan?.selection_policy,
  }).required
  if (!required) return receipt?.strategy_cohort == null
  const cohort = receipt?.strategy_cohort
  const live = cohort?.rosters?.a3_live
  const shadow = cohort?.rosters?.a2_shadow
  const proof = cohort?.shared_source_proof_sha256
  const expectedPairedAdmissible = cohort?.gate_a3 === 'PASS'
    && cohort?.gate_a2 === 'PASS'
    && Array.isArray(live?.actual_selected_stock_ids)
    && live.actual_selected_stock_ids.length > 0
    && Array.isArray(shadow?.actual_selected_stock_ids)
    && shadow.actual_selected_stock_ids.length > 0
    && receipt?.owner_override_exclusion?.excluded !== true
  return (
    cohort?.contract_version === STRATEGY_COHORT_CONTRACT_VERSION
    && cohort.experiment_id === STRATEGY_COHORT_EXPERIMENT_ID
    && cohort.phase === 'FROZEN'
    && cohort.prospective_pairing_intent === true
    && /^[0-9a-f]{64}$/.test(cohort.cohort_snapshot_sha256 ?? '')
    && /^[0-9a-f]{64}$/.test(cohort.issuance_contract_sha256 ?? '')
    && /^[0-9a-f]{64}$/.test(proof ?? '')
    && cohort.gate_a3 === 'PASS'
    && ['PASS', 'FAIL'].includes(cohort.gate_a2)
    && cohort.paired_admissible === expectedPairedAdmissible
    && live?.source_proof_sha256 === proof
    && shadow?.source_proof_sha256 === proof
    && Array.isArray(live?.actual_selected_stock_ids)
    && Array.isArray(shadow?.actual_selected_stock_ids)
    && isDeepStrictEqual(scan.selection_preflight?.strategy_cohort, cohort)
  )
}

function assertStrategyCohortFinalizationAuthority({
  podcastDir,
  scan,
  receipt,
  firstPassPath,
}) {
  const declaredEpisode = String(scan?.metadata?.episode ?? '')
  const normalizedEpisode = declaredEpisode.toLowerCase()
  const episode = parseEpisodeArg(
    normalizedEpisode.startsWith('ep')
      ? normalizedEpisode
      : `ep${normalizedEpisode}`,
  )
  const episodeKey = `ep${episode}`
  let canonicalContract = null
  if (episode >= STRATEGY_COHORT_EFFECTIVE_EPISODE) {
    try {
      canonicalContract = loadEpisodeContract({ podcastDir, episodeArg: episodeKey })
    } catch (error) {
      throw new Error(`EP52+ strategy cohort 缺 canonical episode contract：${error.message}`)
    }
    if (scan?.episode_contract?.slot_type !== canonicalContract.slotType) {
      throw new Error('EP52+ strategy cohort scan slot_type 與 canonical episode contract 不一致')
    }
  }
  const required = strategyCohortRegistrationDisposition({
    episode,
    slotType: canonicalContract?.slotType ?? scan?.episode_contract?.slot_type,
    selectionPolicy: scan?.selection_policy,
  }).required
  if (
    episode >= STRATEGY_COHORT_EFFECTIVE_EPISODE
    && canonicalContract?.slotType === 'fri'
    && scan?.selection_policy?.policy_version !== 'a3-sector-first-r1-2026-08-23'
  ) throw new Error('EP52+ Friday finalization 必須使用 frozen A3 live policy')
  if (!required) return

  let firstPassRaw
  let firstPass
  try {
    firstPassRaw = fs.readFileSync(firstPassPath, 'utf8')
    firstPass = JSON.parse(firstPassRaw)
  } catch (error) {
    throw new Error(`EP52+ A3 immutable first-pass 無法 replay：${error.message}`)
  }
  const cohort = receipt.strategy_cohort
  const freezePin = cohort.policy_pins?.governance_freeze
  if (freezePin?.path !== BIAOTAI_LIVE_STRATEGY_FREEZE) {
    throw new Error('EP52+ A3 strategy cohort governance freeze path 非 canonical')
  }
  const freezePath = path.join(podcastDir, BIAOTAI_LIVE_STRATEGY_FREEZE)
  if (!fs.existsSync(freezePath)) throw new Error('EP52+ A3 strategy cohort governance freeze 不存在')
  const freeze = readJsonFile(freezePath, 'biaotai live strategy freeze')
  validateFreezeConfig(freeze)
  const canonicalPins = strategyPolicyPinsFromFreeze(freeze, BIAOTAI_LIVE_STRATEGY_FREEZE)
  if (
    freeze.schema_version !== freezePin.version
    || strategyGovernanceAuthoritySha256(freeze) !== freezePin.sha256
    || !isDeepStrictEqual(freeze.live_policy, cohort.policy_pins?.live_policy)
    || !isDeepStrictEqual(freeze.shadow_policy, cohort.policy_pins?.shadow_policy)
  ) {
    throw new Error('EP52+ A3 strategy cohort policy pins 與 governance freeze 不一致')
  }
  validatePolicyPins(freeze, {
    live_policy: actualBiaotaiPolicyPin(podcastDir, freeze.live_policy.path, 'frozen live policy'),
    shadow_policy: actualBiaotaiPolicyPin(podcastDir, freeze.shadow_policy.path, 'frozen shadow policy'),
  })
  try {
    verifySelectionPreflightReceipt({
      scan: firstPass,
      scanRaw: firstPassRaw,
      receipt,
      strategyPolicyPins: canonicalPins,
    })
  } catch (error) {
    throw new Error(`EP52+ A3 strategy cohort first-pass replay FAIL：${error.message}`)
  }
}

export function writeBiaotaiFinalizationMarker({
  podcastDir,
  episodeArg,
  weekStart,
  selectionWeekEnd,
  priceStart,
}) {
  const episode = parseEpisodeArg(episodeArg)
  const episodeDir = path.join(podcastDir, `ep${episode}`)
  const scanPath = path.join(episodeDir, 'biaotai-scan.json')
  const receiptPath = path.join(episodeDir, 'selection-preflight.json')
  const firstPassPath = path.join(episodeDir, 'selection-first-pass.json')
  if (!fs.existsSync(scanPath) || !fs.existsSync(receiptPath)) {
    throw new Error('scan-biaotai finalization 缺 scan／selection receipt')
  }
  const scan = JSON.parse(fs.readFileSync(scanPath, 'utf8'))
  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
  if (!hasFrozenStrategyCohort(scan, receipt)) {
    throw new Error('EP52+ A3 finalization 缺同源凍結的 A3-live/A2-shadow strategy cohort')
  }
  const modern = selectionFinalizationGeneration({
    episodeKey: `ep${episode}`,
    metadataEpisode: scan.metadata?.episode,
    selectionWeekEnd: scan.metadata?.selection_week_end,
  }) === 'modern'
  if (modern && !Object.hasOwn(receipt, 'selection_slot_date')) {
    throw new Error('modern receipt 缺 selection_slot_date；不得降級 legacy')
  }
  if (modern && !fs.existsSync(firstPassPath)) {
    throw new Error('modern scan-biaotai finalization 缺 first-pass snapshot')
  }
  if (modern) {
    assertStrategyCohortFinalizationAuthority({
      podcastDir,
      scan,
      receipt,
      firstPassPath,
    })
  }
  const marker = {
    contract_version: 'selected-prefix-finalization-v1',
    episode: `ep${episode}`,
    week_start: weekStart,
    selection_week_end: selectionWeekEnd,
    ...(modern
      ? {
          selection_slot_date: scan.metadata?.selection_slot_date ?? selectionWeekEnd,
          market_as_of_date: scan.metadata?.market_as_of_date ?? selectionWeekEnd,
        }
      : {}),
    price_start: priceStart,
    scan_sha256: sha256File(scanPath),
    receipt_sha256: sha256File(receiptPath),
    ...(modern && fs.existsSync(firstPassPath)
      ? { first_pass_sha256: sha256File(firstPassPath) }
      : {}),
    completed_at: new Date().toISOString(),
  }
  const markerPath = path.join(episodeDir, BIAOTAI_FINALIZATION_FILE)
  const temporary = `${markerPath}.tmp-${process.pid}`
  fs.writeFileSync(temporary, `${JSON.stringify(marker, null, 2)}\n`)
  fs.renameSync(temporary, markerPath)
  return marker
}

function hasResolvedBiaotaiReceipt(episodeDir, episode, expectedSelection = {}) {
  const scanPath = path.join(episodeDir, 'biaotai-scan.json')
  const receiptPath = path.join(episodeDir, 'selection-preflight.json')
  const markerPath = path.join(episodeDir, BIAOTAI_FINALIZATION_FILE)
  const firstPassPath = path.join(episodeDir, 'selection-first-pass.json')
  if (!fs.existsSync(scanPath) || !fs.existsSync(receiptPath) || !fs.existsSync(markerPath)) {
    return false
  }
  try {
    const scan = JSON.parse(fs.readFileSync(scanPath, 'utf8'))
    const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
    const marker = JSON.parse(fs.readFileSync(markerPath, 'utf8'))
    const modern = selectionFinalizationGeneration({
      episodeKey: `ep${episode}`,
      metadataEpisode: scan.metadata?.episode,
      selectionWeekEnd: scan.metadata?.selection_week_end,
    }) === 'modern'
    if (modern && !Object.hasOwn(receipt, 'selection_slot_date')) return false
    const embedded = scan.selection_preflight
    const metadataEpisode = String(scan.metadata?.episode ?? '').replace(/^ep/i, '')
    const selectionWeekEnd = scan.metadata?.selection_week_end
    const selectionSlotDate = scan.metadata?.selection_slot_date ?? selectionWeekEnd
    const marketAsOfDate = scan.metadata?.market_as_of_date ?? selectionWeekEnd
    const weekStart = isoPrefix(scan.metadata?.week_start)
    const priceStart = isoPrefix(scan.metadata?.price_start)
    return (
      embedded?.contract_version === 'selected-prefix-preflight-v1'
      && embedded.gate === 'PASS'
      && isDeepStrictEqual(embedded, receipt)
      && hasFrozenSelectionExperiment(scan, receipt)
      && hasFrozenStrategyCohort(scan, receipt)
      && metadataEpisode === String(episode)
      && (modern
        ? (
            receipt.selection_slot_date === selectionSlotDate
            && receipt.market_as_of_date === marketAsOfDate
            && receipt.as_of_date === marketAsOfDate
            && receipt.end_date_exclusive === addCalendarDays(marketAsOfDate, 1)
          )
        : (
            receipt.as_of_date === selectionWeekEnd
            && receipt.end_date_exclusive === addCalendarDays(selectionWeekEnd, 1)
          ))
      && marker.contract_version === 'selected-prefix-finalization-v1'
      && marker.episode === `ep${episode}`
      && marker.week_start === weekStart
      && marker.selection_week_end === selectionWeekEnd
      && (!modern || marker.selection_slot_date === selectionSlotDate)
      && (!modern || marker.market_as_of_date === marketAsOfDate)
      && marker.price_start === priceStart
      && marker.scan_sha256 === sha256File(scanPath)
      && marker.receipt_sha256 === sha256File(receiptPath)
      && (!modern || (
        fs.existsSync(firstPassPath)
        && marker.first_pass_sha256 === sha256File(firstPassPath)
      ))
      && (!expectedSelection.week || weekStart === expectedSelection.week)
      && (!expectedSelection.end || selectionWeekEnd === expectedSelection.end)
      && (!expectedSelection.baseline || priceStart === expectedSelection.baseline)
    )
  } catch {
    return false
  }
}

export function readArtifactState(
  podcastDir,
  episodeArg,
  gateResults = {},
  expectedSelection = {},
) {
  const episode = parseEpisodeArg(episodeArg)
  const episodeDir = path.join(podcastDir, `ep${episode}`)
  const names = fs.existsSync(episodeDir) ? fs.readdirSync(episodeDir) : []
  const hasWeeklyScorecard = names.some((name) =>
    /^weekly-scorecard-\d{4}-\d{2}-\d{2}-data\.json$/.test(name)
  )

  const has = (f) => names.includes(f)
  const hasResolvedBiaotaiScan = hasResolvedBiaotaiReceipt(
    episodeDir,
    episode,
    typeof expectedSelection === 'string' ? { end: expectedSelection } : expectedSelection,
  )
  return {
    recordingMarketPack: draftOrCanonical(episodeDir, 'recording-market-pack', episode),
    marketPack: draftOrCanonical(episodeDir, 'market-pack', episode),
    sectorBoard: draftOrCanonical(episodeDir, 'sector-board', episode),
    // 週五線（2026-08-01 補）。這四個沒有 draft/canonical 兩段式——
    // 產物本身就是最終型，過不過由各自的 checker 決定。
    revealScan: !has('reveal-scan-contract.json')
      ? 'absent'
      : gateResults['check-reveal-scan'] === 'pass' ? 'canonical' : 'draft',
    revealDaily: !has('reveal-daily.json')
      ? 'absent'
      : gateResults['check-reveal-daily'] === 'pass' ? 'canonical' : 'draft',
    verdicts: !has('verdicts.computed.json')
      ? 'absent'
      : gateResults['check-scoring-population'] === 'pass' ? 'canonical' : 'draft',
    // first pass 會先寫 PENDING scan。那不是可以交給 checker 的 draft；
    // 若 runner/second pass 中斷，resume 必須重跑完整三步，不能只跑 checker 卡死。
    biaotaiScan: !hasResolvedBiaotaiScan
      ? 'absent'
      : gateResults['check-ma20-coverage'] === 'pass' ? 'canonical' : 'draft',
    weeklyScorecard: !hasWeeklyScorecard
      ? 'absent'
      : gateResults['verify-weekly-scorecard'] === 'pass'
        ? 'canonical'
        : 'draft',
  }
}

function requiredParam(params, name, step) {
  const value = params[name]
  if (!value) throw new Error(`${step} 需要 --${name}`)
  return String(value)
}

function nodeCommand(tool, ...args) {
  return { file: process.execPath, args: [`tools/${tool}`, ...args] }
}

export function pinnedHolidayProfileReplayArgs({ podcastDir, episodeArg, end }) {
  const root = path.resolve(podcastDir ?? path.join(import.meta.dirname, '..'))
  const intakeRel = `${episodeArg}/editorial-intake.postclose-delta.json`
  const intakePath = path.join(root, intakeRel)
  if (!fs.existsSync(intakePath)) return []
  const intake = JSON.parse(fs.readFileSync(intakePath, 'utf8'))
  const receipt = intake.current_source_receipts?.find(row => row?.id === 'current_sector_board')
  if (!receipt?.path || !receipt.path.startsWith(`${episodeArg}/`)) return []
  const boardPath = path.resolve(root, receipt.path)
  if (!boardPath.startsWith(path.join(root, episodeArg) + path.sep)) return []
  const board = JSON.parse(fs.readFileSync(boardPath, 'utf8'))
  if (!(board.window?.as_of < end)) return []
  // The research brief independently froze the intake bytes before this release
  // run. Never derive the caller's expected hash from the intake itself.
  const briefPath = path.join(root, episodeArg, 'cowork', 'brief.research.json')
  if (!fs.existsSync(briefPath)) throw new Error('休市回放缺已驗 research brief，不能自行重算 intake SHA')
  const brief = JSON.parse(fs.readFileSync(briefPath, 'utf8'))
  const pins = brief.required_inputs?.filter(row => row?.role === 'editorial_intake_postclose') ?? []
  if (brief.episode !== episodeArg || brief.phase !== 'research' || pins.length !== 1
    || pins[0].path !== intakeRel || pins[0].sha256 !== sha256File(intakePath)
    || pins[0].bytes !== fs.statSync(intakePath).size) {
    throw new Error('休市回放的 intake 與 research brief 鎖定 bytes 不符')
  }
  return ['--company-profile-replay', intakeRel,
    '--company-profile-replay-intake-sha256', pins[0].sha256]
}

export function buildCommands(step, params) {
  const episodeArg = `ep${parseEpisodeArg(params?.episodeArg)}`

  switch (step) {
    case 'collect-recording-market-pack':
      return [
        nodeCommand(
          'collect-market-pack.mjs',
          '--episode', episodeArg,
          '--week', requiredParam(params, 'week', step),
          '--recording',
        ),
      ]
    case 'check-recording-market-pack':
      return [
        nodeCommand(
          'check-market-pack.mjs',
          '--pack', `${episodeArg}/recording-market-pack.draft.json`,
          '--profile', 'recording',
        ),
        nodeCommand('promote-draft.mjs', episodeArg, 'recording-market-pack'),
      ]
    case 'collect-market-pack':
      return [
        nodeCommand(
          'collect-market-pack.mjs',
          '--episode', episodeArg,
          '--week', requiredParam(params, 'week', step)
        ),
      ]
    case 'collect-reveal-scan':
      return [nodeCommand('collect-reveal-scan.mjs', episodeArg, '--write')]
    case 'check-reveal-scan':
      return [nodeCommand('collect-reveal-scan.mjs', episodeArg, '--check')]
    case 'collect-reveal-daily':
      return [nodeCommand('collect-reveal-daily.mjs', episodeArg, '--write')]
    case 'check-reveal-daily':
      return [nodeCommand('check-reveal-daily.mjs', episodeArg)]
    case 'compute-verdicts':
      if (parseEpisodeArg(episodeArg) >= 63) return [
        nodeCommand('settle-research-shadow-nonblocking.mjs', episodeArg),
        nodeCommand('compute-verdicts.mjs', episodeArg, '--write'),
      ]
      return [
        {
          ...nodeCommand('settle-research-mainline.mjs', episodeArg, '--write'),
          failureGate: 'research-mainline-settlement',
        },
        {
          ...nodeCommand('check-research-mainline-strategy.mjs', '--reveal', episodeArg),
          failureGate: 'research-mainline-strategy',
        },
        nodeCommand('compute-verdicts.mjs', episodeArg, '--write'),
      ]
    case 'check-scoring-population':
      return [nodeCommand('check-scoring-population.mjs', `${episodeArg}/scoring-population.json`)]
    case 'scan-biaotai':
      {
        const asOfDate = requiredParam(params, 'end', step)
        const receiptPath = `${episodeArg}/selection-preflight.json`
        const firstPassPath = `${episodeArg}/selection-first-pass.json`
        const selectionPolicy = canonicalBiaotaiSelectionPolicy(
          path.resolve(params?.podcastDir ?? path.join(import.meta.dirname, '..')),
          params?.biaotaiSelectionPolicy,
        )
        const closure = confirmedDualMarketClosure(asOfDate)
        const scanArgs = [
          'tools/scan_biaotai.py',
          '--episode', episodeArg,
          '--week-start', requiredParam(params, 'week', step),
          '--week-end', asOfDate,
          '--price-start', requiredParam(params, 'baseline', step),
          ...(closure
            ? ['--verified-closure-last-session', closure.last_complete_session]
            : []),
          ...(selectionPolicy ? ['--selection-policy', selectionPolicy] : []),
          ...pinnedHolidayProfileReplayArgs({
            podcastDir: params?.podcastDir, episodeArg, end: asOfDate,
          }),
        ]
        if (params.selectionFirstPassExists) {
          const preflight = params.selectionReceiptExists
            ? nodeCommand(
                'preflight-new-call.mjs',
                '--scan', firstPassPath,
                '--verify-receipt', receiptPath,
              )
            : nodeCommand(
                'preflight-new-call.mjs',
                '--scan', firstPassPath,
                '--output', receiptPath,
                '--selection-slot-date', asOfDate,
              )
          return [
            { ...preflight, failureGate: 'selected-prefix-preflight' },
            {
              file: 'python3',
              args: [...scanArgs, '--selection-preflight', receiptPath],
              failureGate: 'scan-biaotai-final',
            },
          ]
        }
        return [
          {
            file: 'python3',
            args: [...scanArgs, '--no-history-write', '--no-policy-ledger-write'],
            failureGate: 'scan-biaotai-first',
          },
          {
            ...nodeCommand(
              'preflight-new-call.mjs',
              '--scan', `${episodeArg}/biaotai-scan.json`,
              '--output', receiptPath,
              '--selection-slot-date', asOfDate,
            ),
            failureGate: 'selected-prefix-preflight',
          },
          {
            file: 'python3',
            args: [...scanArgs, '--selection-preflight', receiptPath],
            failureGate: 'scan-biaotai-final',
          },
        ]
      }
    case 'check-ma20-coverage':
      return [
        nodeCommand('check-biaotai-scan-capability.mjs', episodeArg),
        nodeCommand('check-ma20-coverage.mjs', episodeArg),
        ...(parseEpisodeArg(episodeArg) >= 52 && parseEpisodeArg(episodeArg) < 62
          ? [{
              ...nodeCommand('check-research-mainline-strategy.mjs', episodeArg),
              failureGate: 'research-mainline-strategy',
            }]
          : []),
      ]
    case 'check-market-pack':
      return [
        nodeCommand('check-market-pack.mjs', '--pack', `${episodeArg}/market-pack.draft.json`),
        nodeCommand('promote-draft.mjs', episodeArg, 'market-pack'),
      ]
    case 'collect-sector-board':
      return [
        nodeCommand(
          'collect-sector-board.mjs',
          '--episode', episodeArg,
          '--baseline', requiredParam(params, 'baseline', step),
          '--end', requiredParam(params, 'end', step)
        ),
      ]
    case 'check-sector-board':
      return [
        nodeCommand(
          'check-sector-board.mjs',
          '--scan', `${episodeArg}/sector-board.draft.json`,
          '--market-pack', `${episodeArg}/market-pack.json`
        ),
        nodeCommand('promote-draft.mjs', episodeArg, 'sector-board'),
      ]
    case 'collect-weekly-scorecard':
      return [
        nodeCommand('collect-weekly-scorecard.mjs', '--episode', episodeArg),
      ]
    case 'verify-weekly-scorecard':
      return [
        ...(params.renderWeeklyScorecard === false
          ? []
          : [nodeCommand('gen-weekly-scorecard.mjs', '--episode', episodeArg)]),
        nodeCommand('verify-weekly-scorecard.mjs', '--episode', episodeArg),
      ]
    default:
      throw new Error(`未知 runner step：${step}`)
  }
}

function forward(stream, value) {
  if (value) stream.write(String(value))
}

const GATE_BY_STEP = {
  'collect-recording-market-pack': 'check-recording-market-pack',
  'check-recording-market-pack': 'check-recording-market-pack',
  'collect-market-pack': 'check-market-pack',
  'check-market-pack': 'check-market-pack',
  'collect-sector-board': 'check-sector-board',
  'check-sector-board': 'check-sector-board',
  'collect-weekly-scorecard': 'verify-weekly-scorecard',
  'verify-weekly-scorecard': 'verify-weekly-scorecard',
  'collect-reveal-scan': 'check-reveal-scan',
  'check-reveal-scan': 'check-reveal-scan',
  'collect-reveal-daily': 'check-reveal-daily',
  'check-reveal-daily': 'check-reveal-daily',
  'compute-verdicts': 'check-scoring-population',
  'check-scoring-population': 'check-scoring-population',
  'scan-biaotai': 'check-ma20-coverage',
  'check-ma20-coverage': 'check-ma20-coverage',
}

const DRY_RUN_EFFECT = {
  'collect-recording-market-pack': ['recordingMarketPack', 'draft'],
  'check-recording-market-pack': ['recordingMarketPack', 'canonical'],
  'collect-market-pack': ['marketPack', 'draft'],
  'check-market-pack': ['marketPack', 'canonical'],
  'collect-sector-board': ['sectorBoard', 'draft'],
  'check-sector-board': ['sectorBoard', 'canonical'],
  'collect-weekly-scorecard': ['weeklyScorecard', 'draft'],
  'verify-weekly-scorecard': ['weeklyScorecard', 'canonical'],
  'collect-reveal-scan': ['revealScan', 'draft'],
  'check-reveal-scan': ['revealScan', 'canonical'],
  'collect-reveal-daily': ['revealDaily', 'draft'],
  'check-reveal-daily': ['revealDaily', 'canonical'],
  'compute-verdicts': ['verdicts', 'draft'],
  'check-scoring-population': ['verdicts', 'canonical'],
  'scan-biaotai': ['biaotaiScan', 'draft'],
  'check-ma20-coverage': ['biaotaiScan', 'canonical'],
}

function shellWord(value) {
  const word = String(value)
  return /^[A-Za-z0-9_./:=+-]+$/.test(word)
    ? word
    : `'${word.replaceAll("'", "'\\''")}'`
}

function displayCommand(command) {
  const file = command.file === process.execPath ? 'node' : command.file
  return [file, ...command.args].map(shellWord).join(' ')
}

export function weeklyScorecardNeedsRender(podcastDir, episodeArg, contract) {
  const episode = parseEpisodeArg(episodeArg)
  const episodeDir = path.join(podcastDir, `ep${episode}`)
  if (!fs.existsSync(episodeDir)) return true
  const dates = fs.readdirSync(episodeDir)
    .map((name) => name.match(/^weekly-scorecard-(\d{4}-\d{2}-\d{2})-data\.json$/)?.[1])
    .filter(Boolean)
    .sort()
  const end = dates.at(-1)
  if (!end) return true

  const template = contract?.type?.manifest_artifacts?.weekly_scorecard
  if (typeof template !== 'string' || !template.includes('{window_end}')) {
    throw new Error('weekly_scorecard manifest descriptor 必須是含 {window_end} 的字串')
  }
  const relativeImage = template
    .replaceAll('{episode}', String(episode))
    .replaceAll('{window_end}', end)
  if (/\{[^}]+\}/.test(relativeImage)) {
    throw new Error(`weekly_scorecard manifest descriptor 尚有未解析 placeholder：${relativeImage}`)
  }
  if (
    path.isAbsolute(relativeImage)
    || path.win32.isAbsolute(relativeImage)
    || relativeImage.split(/[\\/]/).includes('..')
    || path.extname(relativeImage).toLowerCase() !== '.jpg'
  ) {
    throw new Error(`weekly_scorecard manifest descriptor 不是安全的 JPG 相對路徑：${relativeImage}`)
  }
  const imagePath = path.resolve(episodeDir, relativeImage)
  const relativeToEpisode = path.relative(episodeDir, imagePath)
  if (relativeToEpisode.startsWith('..') || path.isAbsolute(relativeToEpisode)) {
    throw new Error(`weekly_scorecard manifest descriptor 逃出 episode：${relativeImage}`)
  }
  const htmlPath = imagePath.replace(/\.jpg$/i, '.html')
  return !fs.existsSync(htmlPath) || !fs.existsSync(imagePath)
}

const RUN_LANES = new Set(['recording', 'release', 'all'])

function selectedProducerArtifacts(contract, lane) {
  if (!RUN_LANES.has(lane)) throw new Error(`--lane 只能是 recording、release 或 all，收到 ${lane}`)
  return lane === 'all'
    ? contract.type.producer_artifacts
    : contract.type.producer_artifacts.filter((artifact) => artifact.lane === lane)
}

function laneDataStatus(contract, state, failures, lane) {
  const artifacts = contract.type.producer_artifacts.filter((artifact) => artifact.lane === lane)
  if (artifacts.every((artifact) => state[artifact.id] === 'canonical')) return 'READY'
  if (failures.some((failure) => failure.lane === lane)) return 'BLOCKED'
  return 'INCOMPLETE'
}

const ARTIFACT_ID_BY_STEP = {
  'collect-recording-market-pack': 'recordingMarketPack',
  'check-recording-market-pack': 'recordingMarketPack',
  'collect-market-pack': 'marketPack',
  'check-market-pack': 'marketPack',
  'collect-sector-board': 'sectorBoard',
  'check-sector-board': 'sectorBoard',
  'collect-weekly-scorecard': 'weeklyScorecard',
  'verify-weekly-scorecard': 'weeklyScorecard',
  'collect-reveal-scan': 'revealScan',
  'check-reveal-scan': 'revealScan',
  'collect-reveal-daily': 'revealDaily',
  'check-reveal-daily': 'revealDaily',
  'compute-verdicts': 'verdicts',
  'check-scoring-population': 'verdicts',
  'scan-biaotai': 'biaotaiScan',
  'check-ma20-coverage': 'biaotaiScan',
}

export function runSlotShell(options) {
  const startedAt = new Date().toISOString()
  const podcastDir = path.resolve(options?.podcastDir ?? path.join(import.meta.dirname, '..'))
  const stdout = options?.stdout ?? process.stdout
  const stderr = options?.stderr ?? process.stderr
  const registerIssuances = options?.registerIssuances ?? registerCanonicalIssuances
  const contract = loadEpisodeContract({ podcastDir, episodeArg: options?.episodeArg })
  const manifestPlan = buildManifest(contract)
  const { episode, episodeArg, slotType } = contract
  const lane = options?.lane ?? 'all'
  const biaotaiSelectionPolicy = resolveBiaotaiSelectionPolicy({
    podcastDir,
    declared: options?.biaotaiSelectionPolicy,
    episode,
    slotType,
    lane,
    status: options?.status,
  })
  const episodeDir = path.join(podcastDir, episodeArg)
  const manifestPath = path.join(episodeDir, 'deliverables.json')
  if (episode >= 50 && fs.existsSync(manifestPath)) {
    let manifest
    try {
      manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
    } catch (error) {
      throw new Error(`${episodeArg}/deliverables.json 無法解析：${error.message}`)
    }
    assertManifestMatchesContract(manifest, contract)
  }
  if (options?.assertSlot && options.assertSlot !== slotType) {
    throw new Error(
      `${episodeArg} registry slot=${slotType}，但 --assert-slot=${options.assertSlot}；` +
        'assertion 不得覆蓋 canonical registry',
    )
  }
  const selectedArtifacts = selectedProducerArtifacts(contract, lane)
  const requiredArtifactIds = selectedArtifacts.map((artifact) => artifact.id)
  const artifactLaneById = Object.fromEntries(
    contract.type.producer_artifacts.map((artifact) => [artifact.id, artifact.lane]),
  )
  const gateResults = {}
  const failures = []
  const initialState = {
    requiredArtifactIds,
    ...readArtifactState(podcastDir, episodeArg, gateResults, {
      week: options?.week,
      end: options?.end,
      baseline: options?.baseline,
    }),
  }

  if (options?.status) {
    const state = { ...initialState }
    delete state.requiredArtifactIds
    return {
      episode,
      episodeArg,
      slotType,
      lane,
      status: 'REVIEW_REQUIRED',
      ran: [],
      state,
      gateResults,
      failures,
      requiredArtifactIds,
      recording_data_status: laneDataStatus(contract, state, failures, 'recording'),
      release_data_status: laneDataStatus(contract, state, failures, 'release'),
      manifestCreated: false,
      manifestPlan,
    }
  }

  let manifestCreated = false
  if (!options?.dryRun && !options?.plan) {
    if (!fs.existsSync(manifestPath)) {
      fs.mkdirSync(episodeDir, { recursive: true })
      fs.writeFileSync(manifestPath, `${JSON.stringify(manifestPlan, null, 2)}\n`)
      manifestCreated = true
    }
  }

  let markerBeforeThisRun = null
  let scannerRanThisRun = false
  const exec = (step, state) => {
    if (step === 'scan-biaotai' && !options?.dryRun && !options?.plan) {
      let registeredIn
      try { registeredIn = alreadyRegisteredSelection(podcastDir, episodeArg, contract.registry.air_date) }
      catch (error) { registeredIn = `無法驗證既有登記：${error.message}` }
      if (registeredIn) {
        gateResults['check-ma20-coverage'] = 'fail'
        failures.push({ step, lane: 'release', gate: 'scan-biaotai-finalization',
          command: 'registered-selection-guard', exitCode: null,
          error: `${episodeArg} 已有或無法核對 append-once 登記（${registeredIn}）；不得重跑 scanner 覆寫原 scan／receipt／first-pass。`,
        })
        return state
      }
    }
    const commands = buildCommands(step, {
      episodeArg,
      week: options?.week,
      baseline: options?.baseline,
      end: options?.end,
      renderWeeklyScorecard: weeklyScorecardNeedsRender(podcastDir, episodeArg, contract),
      selectionFirstPassExists: fs.existsSync(path.join(
        podcastDir, episodeArg, 'selection-first-pass.json',
      )),
      selectionReceiptExists: fs.existsSync(path.join(
        podcastDir, episodeArg, 'selection-preflight.json',
      )),
      podcastDir,
      biaotaiSelectionPolicy,
    })
    if (options?.dryRun || options?.plan) {
      for (const command of commands) {
        forward(stdout, `${options?.plan ? 'PLAN' : 'DRY-RUN'} ${displayCommand(command)}\n`)
      }
      if (step === GATE_BY_STEP[step]) gateResults[step] = 'pass'
      const [artifact, status] = DRY_RUN_EFFECT[step]
      return { ...state, [artifact]: status }
    }
    for (const command of commands) {
      const child = spawnSync(command.file, command.args, {
        cwd: podcastDir,
        encoding: 'utf8',
        maxBuffer: 32 * 1024 * 1024,
        // launchd 的 PATH 可能沒有 node；Python scanner 的 immutable replay verifier
        // 必須使用啟動本輪 run-slot 的同一支 Node binary。
        env: { ...process.env, PODCAST_NODE_BIN: process.execPath },
      })
      forward(stdout, child.stdout)
      forward(stderr, child.stderr)
      if (child.error || child.status !== 0) {
        if (step === 'check-ma20-coverage' && scannerRanThisRun) {
          restoreExactFileSnapshot(
            path.join(podcastDir, episodeArg, BIAOTAI_FINALIZATION_FILE),
            markerBeforeThisRun,
          )
        }
        const umbrellaGate = GATE_BY_STEP[step]
        gateResults[umbrellaGate] = 'fail'
        failures.push({
          step,
          lane: artifactLaneById[ARTIFACT_ID_BY_STEP[step]],
          gate: command.failureGate ?? umbrellaGate,
          command: path.basename(command.args[0]),
          exitCode: child.status,
          error: child.error?.message ?? null,
        })
        return {
          ...state,
          ...readArtifactState(podcastDir, episodeArg, gateResults, {
            week: options?.week,
            end: options?.end,
            baseline: options?.baseline,
          }),
        }
      }
    }
    if (step === GATE_BY_STEP[step]) {
      gateResults[step] = 'pass'
    }
    if (step === 'scan-biaotai') {
      const markerPath = path.join(
        podcastDir,
        `ep${parseEpisodeArg(episodeArg)}`,
        BIAOTAI_FINALIZATION_FILE,
      )
      const previousMarkerRaw = fs.existsSync(markerPath)
        ? fs.readFileSync(markerPath, 'utf8')
        : null
      try {
        writeBiaotaiFinalizationMarker({
          podcastDir,
          episodeArg,
          weekStart: options?.week,
          selectionWeekEnd: options?.end,
          priceStart: options?.baseline,
        })
        markerBeforeThisRun = previousMarkerRaw
        scannerRanThisRun = true
      } catch (error) {
        restoreExactFileSnapshot(markerPath, previousMarkerRaw)
        gateResults['check-ma20-coverage'] = 'fail'
        failures.push({
          step,
          lane: 'release',
          gate: 'scan-biaotai-finalization',
          command: BIAOTAI_FINALIZATION_FILE,
          exitCode: null,
          error: error.message,
        })
      }
    }
    if (step === 'check-ma20-coverage') {
      try {
        // Append-once issuance is irreversible. It may only see a scan after
        // capability, corporate-action coverage and research-mainline checks.
        registerIssuances(podcastDir, {
          ...options?.registrationOptions,
          asOfDate: options?.end,
        })
      } catch (error) {
        if (scannerRanThisRun) {
          restoreExactFileSnapshot(
            path.join(podcastDir, episodeArg, BIAOTAI_FINALIZATION_FILE),
            markerBeforeThisRun,
          )
        }
        gateResults['check-ma20-coverage'] = 'fail'
        failures.push({
          step,
          lane: 'release',
          gate: 'scan-biaotai-finalization',
          command: BIAOTAI_FINALIZATION_FILE,
          exitCode: null,
          error: error.message,
        })
      }
    }
    return {
      ...state,
      ...readArtifactState(podcastDir, episodeArg, gateResults, {
        week: options?.week,
        end: options?.end,
        baseline: options?.baseline,
      }),
    }
  }

  // registration 是 release gate。就算它紅，也只讓 biaotai 那條線停下；
  // recording lane 與其他互不相依 producer 仍必須跑，禁止再用 ran:[] 餓死。
  const coreResult = runSlot(initialState, { exec, gateResults })
  const allDataReady = requiredArtifactIds.every((key) => coreResult.state[key] === 'canonical')
  const state = { ...coreResult.state }
  delete state.requiredArtifactIds

  const result = {
    episode,
    episodeArg,
    slotType,
    lane,
    status: options?.plan
      ? 'PLAN'
      : options?.dryRun
        ? 'DRY_RUN'
      : failures.length
        ? 'BLOCKED'
        : 'REVIEW_REQUIRED',
    ran: coreResult.ran,
    state,
    gateResults: { ...gateResults },
    failures,
    requiredArtifactIds,
    allDataReady,
    recording_data_status: laneDataStatus(contract, state, failures, 'recording'),
    release_data_status: laneDataStatus(contract, state, failures, 'release'),
    manifestCreated,
    manifestPlan,
  }
  if (!options?.plan && !options?.dryRun && !options?.status) {
    const witness = writeProductionReceipt({
      podcastDir,
      contract,
      result,
      runnerPath: fileURLToPath(import.meta.url),
      startedAt,
    })
    result.receiptPath = witness.receiptPath
  }
  return result
}

const USAGE = [
  '用法：node tools/run-slot.mjs --episode ep<N>|auto [--plan|--dry-run|--status]',
  '      [--lane recording|release|all]（預設 all）',
  '      [--assert-slot wed|fri]',
  '      [--week YYYY-MM-DD --baseline YYYY-MM-DD --end YYYY-MM-DD]',
  '      [--biaotai-selection-policy data/<allowlisted A2/A3 policy.json>]',
  '      [--podcast-dir <path>]',
  '',
  '集型只由 episode-registry.json → episode-types.json 決定；--assert-slot 不參與決策。',
  'EP50+ Friday release 未帶 selection policy 時，必從 q1-live-strategy-freeze 解析並驗 hash。',
].join('\n')

function cliOptions(argv) {
  const options = {}
  const valueFlags = {
    '--episode': 'episodeArg',
    '--assert-slot': 'assertSlot',
    '--week': 'week',
    '--baseline': 'baseline',
    '--end': 'end',
    '--podcast-dir': 'podcastDir',
    '--biaotai-selection-policy': 'biaotaiSelectionPolicy',
    '--lane': 'lane',
  }
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index]
    if (token === '--dry-run') {
      options.dryRun = true
      continue
    }
    if (token === '--plan') {
      options.plan = true
      continue
    }
    if (token === '--status') {
      options.status = true
      continue
    }
    if (token === '--help' || token === '-h') {
      options.help = true
      continue
    }
    const key = valueFlags[token]
    if (!key) throw new Error(`未知參數：${token}`)
    const value = argv[index + 1]
    if (!value || value.startsWith('--')) throw new Error(`${token} 缺值`)
    options[key] = value
    index += 1
  }
  if (!options.help && !options.episodeArg) throw new Error('--episode 缺值（使用 ep<N> 或 auto）')
  if (options.lane && !RUN_LANES.has(options.lane)) {
    throw new Error(`--lane 只能是 recording、release 或 all，收到 ${options.lane}`)
  }
  const modes = [options.plan, options.dryRun, options.status].filter(Boolean).length
  if (modes > 1) throw new Error('--plan、--dry-run、--status 只能擇一')
  return options
}

export function main(argv = process.argv.slice(2)) {
  try {
    const options = cliOptions(argv)
    if (options.help) {
      process.stdout.write(`${USAGE}\n`)
      return 0
    }
    const result = runSlotShell(options)
    process.stdout.write(
      `RUN-SLOT ${result.episodeArg} slot=${result.slotType} lane=${result.lane} status=${result.status}\n`
    )
    process.stdout.write(
      `LANE-STATUS recording_data_status=${result.recording_data_status} ` +
      `release_data_status=${result.release_data_status}\n`,
    )
    if (result.requiredArtifactIds.length) {
      process.stdout.write(
        `STATE ${result.requiredArtifactIds.map((id) => `${id}=${result.state[id]}`).join(' ')}\n`,
      )
    }
    if (result.ran.length) process.stdout.write(`RAN ${result.ran.join(' → ')}\n`)
    if (result.status === 'PLAN') {
      const roles = Object.keys(result.manifestPlan.artifacts).sort()
      const planned = roles.filter(
        (role) => result.manifestPlan.artifacts[role]?.status === 'planned',
      )
      process.stdout.write(`MANIFEST-PLAN roles=${roles.join(',')} planned=${planned.join(',') || 'none'}\n`)
    }
    for (const failure of result.failures) {
      process.stderr.write(
        `BLOCKED ${failure.gate}: ${failure.command} ${formatFailureCause(failure)}\n`
      )
    }
    if (result.status === 'BLOCKED') return 1
    if (result.status === 'REVIEW_REQUIRED') return 3
    return 0
  } catch (error) {
    process.stderr.write(`RUN-SLOT ERROR: ${error.message}\n${USAGE}\n`)
    return 2
  }
}

export function formatFailureCause(failure) {
  if (failure?.exitCode !== null && failure?.exitCode !== undefined) {
    return `exit ${failure.exitCode}`
  }
  if (failure?.error) return `error ${failure.error}`
  return 'spawn-error'
}

const thisFile = fileURLToPath(import.meta.url)
if (process.argv[1] && path.resolve(process.argv[1]) === thisFile) {
  process.exitCode = main()
}
