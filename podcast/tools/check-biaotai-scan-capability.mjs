#!/usr/bin/env node

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'

import {
  canonicalFridaySelectionSlotDate,
  canonicalSha256,
  EPISODE_CONTRACT_VERSION,
  loadStrategyPolicyPins,
  verifySelectionPreflightReceipt,
} from './preflight-new-call.mjs'
import { loadEpisodeContract } from './lib/episode-contract.mjs'
import {
  A2_SELECTION_POLICY_VERSION,
  A3_SELECTION_POLICY_VERSION,
  auditA3Q1SectorConfirmation,
} from './lib/q1-sector-confirmation.mjs'

const EXPECTED_RULE_VERSION = 'v5.1-a2-provisional-r1-2026-08-15'
const EXPECTED_A3_RULE_VERSION = 'v5.2-a3-sector-first-r1-2026-08-23'
const EXPECTED_Q2_POLICY_VERSION = 'q2-entry-r1-2026-08-14'
const EXPECTED_POLICY_VERSION = 'q34-r6-2026-08-09'
const toolsDir = path.dirname(new URL(import.meta.url).pathname)
const podcastDir = path.resolve(toolsDir, '..')
const podcastDataDir = path.join(podcastDir, 'data')
const sectorTaxonomyPath = path.join(podcastDir, 'data', 'sector-taxonomy.json')
const A2_SELECTION_POLICY_BASENAME =
  'biaotai-selection-policy-a2-r1-2026-08-15.json'
const A3_SELECTION_POLICY_BASENAME =
  'biaotai-selection-policy-a3-sector-first-r1-2026-08-23.json'
const ALLOWED_SELECTION_POLICY_BASENAMES = new Set([
  A2_SELECTION_POLICY_BASENAME,
  A3_SELECTION_POLICY_BASENAME,
])
const args = process.argv.slice(2)
const epArg = args[0]
const scanIndex = args.indexOf('--scan')
const policyIndex = args.indexOf('--policy')
const selectionPolicyIndex = args.indexOf('--selection-policy')
const episodeRegistryIndex = args.indexOf('--episode-registry')
const episodeTypesIndex = args.indexOf('--episode-types')

if (!/^ep[1-9]\d*$/.test(epArg ?? '') ||
    (scanIndex !== -1 && !args[scanIndex + 1]) ||
    (policyIndex !== -1 && !args[policyIndex + 1]) ||
    (selectionPolicyIndex !== -1 && !args[selectionPolicyIndex + 1]) ||
    (episodeRegistryIndex !== -1 && !args[episodeRegistryIndex + 1]) ||
    (episodeTypesIndex !== -1 && !args[episodeTypesIndex + 1])) {
  console.error(
    '用法：node tools/check-biaotai-scan-capability.mjs ep<N> ' +
    '[--scan <biaotai-scan.json>] [--policy <policy.json>] ' +
    '[--selection-policy <selection-policy.json>] ' +
    '[--episode-registry <episode-registry.json>] [--episode-types <episode-types.json>]',
  )
  process.exit(2)
}

const scanPath = path.resolve(
  scanIndex === -1
    ? path.join(podcastDir, epArg, 'biaotai-scan.json')
    : args[scanIndex + 1],
)
const policyPath = path.resolve(
  policyIndex === -1
    ? path.join(podcastDir, 'data', 'biaotai-policy-q34-r6-2026-08-09.json')
    : args[policyIndex + 1],
)
const episodeRegistryPath = path.resolve(
  episodeRegistryIndex === -1
    ? path.join(podcastDir, 'episode-registry.json')
    : args[episodeRegistryIndex + 1],
)
const episodeTypesPath = path.resolve(
  episodeTypesIndex === -1
    ? path.join(podcastDir, 'tools', 'episode-types.json')
    : args[episodeTypesIndex + 1],
)

function readJson(file, label) {
  if (!fs.existsSync(file)) throw new Error(`${label} 不存在：${file}`)
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (error) {
    throw new Error(`${label} 不是合法 JSON：${error.message}`)
  }
}

function nonNegativeInteger(value) {
  return Number.isInteger(value) && value >= 0
}

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map(
      (key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`,
    ).join(',')}}`
  }
  return JSON.stringify(value)
}

function pathIsContained(root, candidate) {
  const rel = path.relative(root, candidate)
  return rel === '' || (
    !path.isAbsolute(rel)
    && rel !== '..'
    && !rel.startsWith(`..${path.sep}`)
  )
}

function canonicalRawPath(candidate, root, label) {
  const canonicalRoot = fs.realpathSync(root)
  const canonicalCandidate = fs.realpathSync(candidate)
  if (!pathIsContained(canonicalRoot, canonicalCandidate)) {
    throw new Error(`${label} realpath 逃出 episode canonical raw root`)
  }
  return canonicalCandidate
}

function canonicalSelectionPolicyPath(candidate, label) {
  const requestedBasename = path.basename(candidate)
  if (!ALLOWED_SELECTION_POLICY_BASENAMES.has(requestedBasename)) {
    throw new Error(`${label} basename 不在 A2/A3 allowlist：${requestedBasename}`)
  }
  const canonicalDataRoot = fs.realpathSync(podcastDataDir)
  const canonicalCandidate = fs.realpathSync(candidate)
  if (path.dirname(canonicalCandidate) !== canonicalDataRoot) {
    throw new Error(`${label} realpath 逃出 canonical podcast/data`)
  }
  if (path.basename(canonicalCandidate) !== requestedBasename) {
    throw new Error(`${label} symlink target basename 與 allowlist 宣告不一致`)
  }
  return canonicalCandidate
}

function resolveSelectionPolicyPath(scan) {
  if (selectionPolicyIndex !== -1) {
    const declared = args[selectionPolicyIndex + 1]
    if (!path.isAbsolute(declared) && declared.split(/[\\/]/).includes('..')) {
      throw new Error('--selection-policy 不得含 .. traversal')
    }
    return canonicalSelectionPolicyPath(
      path.resolve(declared),
      '--selection-policy',
    )
  }

  const metadata = scan?.metadata
  if (!Object.hasOwn(metadata ?? {}, 'selection_policy_path')) {
    return canonicalSelectionPolicyPath(
      path.join(podcastDataDir, A2_SELECTION_POLICY_BASENAME),
      'default A2 selection policy',
    )
  }
  const declared = metadata.selection_policy_path
  if (typeof declared !== 'string' || !declared) {
    throw new Error('metadata.selection_policy_path 必須是 canonical repo-relative string')
  }
  if (path.isAbsolute(declared) || path.win32.isAbsolute(declared)) {
    throw new Error('metadata.selection_policy_path 不得是 absolute path')
  }
  if (declared.split(/[\\/]/).includes('..')) {
    throw new Error('metadata.selection_policy_path 不得含 .. traversal')
  }
  const requestedBasename = path.posix.basename(declared)
  if (!ALLOWED_SELECTION_POLICY_BASENAMES.has(requestedBasename)) {
    throw new Error(
      `metadata.selection_policy_path basename 不在 A2/A3 allowlist：${requestedBasename}`,
    )
  }
  if (declared !== `data/${requestedBasename}`) {
    throw new Error(
      'metadata.selection_policy_path 必須是 canonical repo-relative data/<allowlisted basename>',
    )
  }
  return canonicalSelectionPolicyPath(
    path.join(podcastDir, declared),
    'metadata.selection_policy_path',
  )
}

function oneYearBefore(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value ?? '')) return null
  const parsed = new Date(`${value}T00:00:00Z`)
  if (Number.isNaN(parsed.getTime())) return null
  const month = parsed.getUTCMonth()
  parsed.setUTCFullYear(parsed.getUTCFullYear() - 1)
  if (parsed.getUTCMonth() !== month) parsed.setUTCDate(0)
  return parsed.toISOString().slice(0, 10)
}

function exactKeyset(value, expected) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value) &&
    isDeepStrictEqual(Object.keys(value).sort(), [...expected].sort())
}

function validateLegacyEp46Receipt({ receipt, scan, errors }) {
  const expectedTopKeys = [
    'as_of_date',
    'contract_version',
    'end_date_exclusive',
    'ep46_excluded_from_validation',
    'evaluations',
    'failed_quadrants',
    'gate',
    'generated_at',
    'lookback_start_date',
    'quadrants',
    'request_hashes',
    'scan_sha256',
    'source_hashes',
  ]
  if (!exactKeyset(receipt, expectedTopKeys)) {
    errors.push('EP46 legacy receipt top-level keyset 不符合 frozen contract')
  }
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(receipt.generated_at ?? '') ||
      Number.isNaN(Date.parse(receipt.generated_at))) {
    errors.push('EP46 legacy receipt generated_at 不是 UTC ISO timestamp')
  }
  if (receipt.lookback_start_date !== oneYearBefore(receipt.as_of_date)) {
    errors.push('EP46 legacy receipt lookback_start_date 不是 as_of 前一年')
  }
  if (!/^[0-9a-f]{64}$/.test(receipt.scan_sha256 ?? '') ||
      receipt.scan_sha256 !== receipt.source_hashes?.first_pass_scan) {
    errors.push('EP46 legacy receipt scan_sha256 未綁 source_hashes.first_pass_scan')
  }

  const resolvedIds = []
  const expectedFailed = []
  if (!exactKeyset(receipt.quadrants, ['q1', 'q2', 'q3', 'q4'])) {
    errors.push('EP46 legacy receipt quadrants keyset 必須 exact q1..q4')
  }
  for (const quadrant of ['q1', 'q2', 'q3', 'q4']) {
    const lane = receipt.quadrants?.[quadrant]
    if (!lane || typeof lane !== 'object' || Array.isArray(lane) ||
        !Array.isArray(lane.resolved_prefix) ||
        !Array.isArray(lane.selected_stock_ids)) {
      errors.push(`EP46 legacy receipt ${quadrant} lane keyset 不符`)
      continue
    }
    const prefix = Array.isArray(lane.resolved_prefix) ? lane.resolved_prefix : []
    const statuses = prefix.map((row) => row?.status)
    if (prefix.some((row) => !exactKeyset(row, ['status', 'stock_id']))) {
      errors.push(`EP46 legacy receipt ${quadrant} resolved_prefix row keyset 不符`)
    }
    const unknownIndex = statuses.indexOf('UNKNOWN')
    const expectedGate = unknownIndex === -1 ? 'PASS' : 'FAIL'
    const expectedUnknown = unknownIndex === -1
      ? null
      : String(prefix[unknownIndex]?.stock_id ?? '')
    const expectedSelected = prefix
      .filter((row) => row?.status === 'PASS')
      .slice(0, lane.capacity)
      .map((row) => String(row.stock_id))
    const laneExpectedKeys = expectedUnknown === null
      ? ['capacity', 'gate', 'resolved_prefix', 'selected_stock_ids']
      : ['capacity', 'gate', 'resolved_prefix', 'selected_stock_ids', 'unknown_stock_id']
    if (!exactKeyset(lane, laneExpectedKeys) ||
        lane.gate !== expectedGate ||
        !isDeepStrictEqual((lane.selected_stock_ids ?? []).map(String), expectedSelected) ||
        (expectedUnknown !== null && lane.unknown_stock_id !== expectedUnknown) ||
        (expectedUnknown === null && Object.hasOwn(lane, 'unknown_stock_id')) ||
        (unknownIndex !== -1 && unknownIndex !== prefix.length - 1)) {
      errors.push(`EP46 legacy receipt ${quadrant} derived gate/unknown/selected 不一致`)
    }
    let passCount = 0
    const terminalIndex = statuses.findIndex((status) => {
      if (status === 'PASS') passCount += 1
      return status === 'UNKNOWN' || passCount === lane.capacity
    })
    const rankedLength = scan.provisional_rankings?.[quadrant]?.length
    if ((terminalIndex !== -1 && prefix.length !== terminalIndex + 1) ||
        (terminalIndex === -1 && prefix.length !== rankedLength)) {
      errors.push(`EP46 legacy receipt ${quadrant} resolved prefix 未在決定點 exact 停止`)
    }
    if (expectedGate === 'FAIL') expectedFailed.push(quadrant)
    for (const row of prefix) resolvedIds.push(String(row?.stock_id ?? ''))
  }
  const uniqueResolvedIds = [...new Set(resolvedIds)]
  if (uniqueResolvedIds.length !== resolvedIds.length) {
    errors.push('EP46 legacy receipt resolved prefix 跨格重複 stock_id')
  }
  if (!exactKeyset(receipt.evaluations, uniqueResolvedIds)) {
    errors.push('EP46 legacy receipt evaluations keyset 不等於 resolved prefix')
  } else {
    for (const stockId of uniqueResolvedIds) {
      const evaluation = receipt.evaluations[stockId]
      const prefixRows = Object.values(receipt.quadrants)
        .flatMap((lane) => lane.resolved_prefix)
        .filter((row) => String(row.stock_id) === stockId)
      if (evaluation?.stock_id !== stockId ||
          prefixRows.length !== 1 ||
          evaluation?.status !== prefixRows[0]?.status) {
        errors.push(`EP46 legacy receipt evaluation↔prefix 不一致：${stockId}`)
      }
    }
  }
  const externalKeys = ['0050', ...uniqueResolvedIds]
    .sort()
    .map((stockId) => `finmind:TaiwanStockPrice:${stockId}`)
  const expectedSourceKeys = [
    ...externalKeys,
    'first_pass_scan',
    'selection_policy',
    'selection_snapshot',
  ]
  const expectedRequestKeys = [...externalKeys, 'runner']
  if (!exactKeyset(receipt.source_hashes, expectedSourceKeys)) {
    errors.push('EP46 legacy receipt source_hashes keyset 不等於 benchmark＋resolved prefix＋frozen inputs')
  }
  if (!exactKeyset(receipt.request_hashes, expectedRequestKeys)) {
    errors.push('EP46 legacy receipt request_hashes keyset 不等於 benchmark＋resolved prefix＋runner')
  }
  if (Object.values(receipt.source_hashes ?? {}).some((value) => !/^[0-9a-f]{64}$/.test(value)) ||
      Object.values(receipt.request_hashes ?? {}).some((value) => !/^[0-9a-f]{64}$/.test(value))) {
    errors.push('EP46 legacy receipt source/request hash 格式錯誤')
  }
  const expectedGate = expectedFailed.length ? 'FAIL' : 'PASS'
  if (!isDeepStrictEqual(receipt.failed_quadrants, expectedFailed) ||
      receipt.gate !== expectedGate) {
    errors.push('EP46 legacy receipt top-level gate/failed_quadrants 非 lane derivation')
  }
  if (scan.metadata?.episode !== 46 || receipt.ep46_excluded_from_validation !== true) {
    errors.push('EP46 legacy receipt exclusion flag 與 canonical owner episode 不一致')
  }
}

function datePrefix(value) {
  const match = String(value ?? '').match(/^(\d{4}-\d{2}-\d{2})/)
  return match?.[1] ?? null
}

function offsetDate(value, days) {
  const parsed = new Date(`${value}T00:00:00Z`)
  parsed.setUTCDate(parsed.getUTCDate() + days)
  return parsed.toISOString().slice(0, 10)
}

function validateLegacyEp46Finalization({
  scan,
  receipt,
  scanPath,
  episodeContract,
  errors,
}) {
  const episodeRoot = path.dirname(scanPath)
  if (path.basename(scanPath) !== 'biaotai-scan.json') {
    errors.push('EP46 finalization 必須錨定 canonical biaotai-scan.json')
  }
  let receiptPath
  let finalizationPath
  try {
    receiptPath = canonicalRawPath(
      path.join(episodeRoot, 'selection-preflight.json'),
      episodeRoot,
      'EP46 external selection-preflight',
    )
    finalizationPath = canonicalRawPath(
      path.join(episodeRoot, 'selection-finalization.json'),
      episodeRoot,
      'EP46 selection-finalization',
    )
    const canonicalRoot = fs.realpathSync(episodeRoot)
    if (path.dirname(receiptPath) !== canonicalRoot ||
        path.dirname(finalizationPath) !== canonicalRoot) {
      throw new Error('EP46 finalization artifacts 必須直屬 episode canonical raw root')
    }
  } catch (error) {
    errors.push(`EP46 legacy finalization anchor 無法讀取：${error.message}`)
    return
  }

  let externalReceipt
  let marker
  const scanRaw = fs.readFileSync(scanPath)
  const receiptRaw = fs.readFileSync(receiptPath)
  try {
    externalReceipt = JSON.parse(receiptRaw.toString('utf8'))
    marker = readJson(finalizationPath, 'EP46 selection-finalization')
  } catch (error) {
    errors.push(`EP46 legacy finalization JSON 無法解析：${error.message}`)
    return
  }
  if (!isDeepStrictEqual(externalReceipt, receipt) ||
      canonicalJson(externalReceipt) !== canonicalJson(receipt)) {
    errors.push('EP46 external receipt JSON 未 stable/exact 等於 embedded selection_preflight')
  }
  const markerKeys = [
    'completed_at',
    'contract_version',
    'episode',
    'price_start',
    'receipt_sha256',
    'scan_sha256',
    'selection_week_end',
    'week_start',
  ]
  if (!exactKeyset(marker, markerKeys) ||
      marker.contract_version !== 'selected-prefix-finalization-v1') {
    errors.push('EP46 selection-finalization marker schema/keyset 不符')
  }
  let canonicalSelectionSlot = null
  try {
    canonicalSelectionSlot = canonicalFridaySelectionSlotDate({
      slot_type: episodeContract.slotType,
      registry_entry: episodeContract.registry,
    })
  } catch (error) {
    errors.push(`EP46 finalization 無法解析 canonical selection slot：${error.message}`)
  }
  const expectedDates = {
    episode: 'ep46',
    week_start: canonicalSelectionSlot == null
      ? null
      : offsetDate(canonicalSelectionSlot, -4),
    selection_week_end: canonicalSelectionSlot,
    price_start: canonicalSelectionSlot == null
      ? null
      : offsetDate(canonicalSelectionSlot, -7),
  }
  if (marker.episode !== expectedDates.episode ||
      marker.week_start !== expectedDates.week_start ||
      marker.selection_week_end !== expectedDates.selection_week_end ||
      marker.price_start !== expectedDates.price_start ||
      Object.values(expectedDates).some((value) => value == null)) {
    errors.push('EP46 selection-finalization episode/week dates 未綁 canonical episode slot')
  }
  if (datePrefix(scan.metadata?.week_start) !== expectedDates.week_start ||
      datePrefix(
        scan.metadata?.selection_slot_date ?? scan.metadata?.selection_week_end,
      ) !== expectedDates.selection_week_end ||
      datePrefix(scan.metadata?.price_start) !== expectedDates.price_start) {
    errors.push('EP46 scan metadata week dates 未綁 canonical episode slot')
  }
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(marker.completed_at ?? '') ||
      Number.isNaN(Date.parse(marker.completed_at))) {
    errors.push('EP46 selection-finalization completed_at 不是 UTC ISO timestamp')
  }
  const actualScanHash = crypto.createHash('sha256').update(scanRaw).digest('hex')
  const actualReceiptHash = crypto.createHash('sha256').update(receiptRaw).digest('hex')
  if (marker.scan_sha256 !== actualScanHash) {
    errors.push('EP46 selection-finalization scan_sha256 未綁實際 biaotai-scan.json raw bytes')
  }
  if (marker.receipt_sha256 !== actualReceiptHash) {
    errors.push('EP46 selection-finalization receipt_sha256 未綁實際 selection-preflight.json raw bytes')
  }
}

function verifyBaselineSourceHash(relativePath, expectedHash, label, errors) {
  if (typeof relativePath !== 'string' || !relativePath) return
  const workspaceRoot = path.resolve(podcastDir, '..')
  const resolved = path.resolve(workspaceRoot, relativePath)
  if (!resolved.startsWith(`${podcastDir}${path.sep}`)) {
    errors.push(`${label} path 逃出 podcastDir：${relativePath}`)
    return
  }
  if (!fs.existsSync(resolved)) {
    errors.push(`${label} source 不存在：${relativePath}`)
    return
  }
  const actualHash = crypto
    .createHash('sha256')
    .update(fs.readFileSync(resolved))
    .digest('hex')
  if (actualHash !== expectedHash) {
    errors.push(`${label} source hash 不一致`)
  }
}

// Q2 出處 v2（Codex R8 §4 × Claude R9；與 scan_biaotai.py 的 validate_q2_publication_evidence 同一契約）：
// 本人確認證明「卡有發出」，recorded_at 是「何時得知」，不得當 source_published_at。
const Q2_PUBLICATION_PROVENANCE_CONTRACT = 'q2-publication-provenance/v2'
const Q2_OWNER_EVIDENCE = new Set(['owner_confirmed_exact_ledger', 'owner_confirmed_reviewed_post'])
const Q2_PROOF_REF_ROLES = new Set(['owner_confirmation', 'card_html', 'card_asset'])

function verifyProofRef(ref, errors) {
  const keys = ref && typeof ref === 'object' ? Object.keys(ref).sort().join(',') : ''
  if (keys !== 'bytes,path,role,sha256' || !Q2_PROOF_REF_ROLES.has(ref.role) ||
      typeof ref.path !== 'string' || !ref.path.startsWith('podcast/') ||
      ref.path.split('/').some((part) => part === '' || part === '.' || part === '..') ||
      !/^[0-9a-f]{64}$/.test(ref.sha256 ?? '') || !Number.isSafeInteger(ref.bytes) || ref.bytes < 0) {
    errors.push(`Q2 baseline proof ref 形狀不合法：${JSON.stringify(ref)}`)
    return
  }
  let cursor = path.resolve(podcastDir, '..')
  for (const part of ref.path.split('/')) {
    cursor = path.join(cursor, part)
    if (fs.existsSync(cursor) && fs.lstatSync(cursor).isSymbolicLink()) {
      errors.push(`Q2 baseline proof ref 不得經過 symlink：${ref.path}`)
      return
    }
  }
  verifyBaselineSourceHash(ref.path, ref.sha256, `Q2 baseline proof ${ref.role}`, errors)
  if (fs.existsSync(cursor) && fs.statSync(cursor).size !== ref.bytes) {
    errors.push(`Q2 baseline proof ${ref.role} bytes 不一致：${ref.path}`)
  }
}

const Q2_V2_BASELINE_FIELDS = [
  'publication_provenance_contract', 'source_episode', 'source_selection_week_end', 'source_selection_week_end_label',
  'source_published_calls_path', 'source_published_calls_sha256', 'source_scan_path', 'source_scan_sha256',
  'source_publication_evidence', 'source_published_at', 'source_owner_confirmation_recorded_at',
  'source_publication_proof_refs', 'public_q2_stock_ids',
].sort()
const taipeiDay = (iso) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei' }).format(new Date(iso))
// 與 scan_biaotai.py canonical_proof_refs 同序：(path, role, sha256, bytes) 嚴格遞增＝已排序且不重複。
const refKeyLess = (a, b) => {
  for (const key of ['path', 'role', 'sha256']) {
    if (a[key] !== b[key]) return a[key] < b[key]
  }
  return a.bytes < b.bytes
}

// 回傳 null 表示出處合法；否則回傳錯誤訊息。只檢查出處種類、時間與 refs 組成，來源檔雜湊另驗。
// 與 scan_biaotai.py 的 validate_q2_publication_evidence 同一份語義（Codex R10 H6：同日／未來確認、
// 重複或亂序 refs、未定義欄位，這裡原本都放行）。selectionDay 是 scan 本期選擇日（YYYY-MM-DD）。
function q2PublicationProvenanceError(baseline, selectionDay) {
  if (!Object.hasOwn(baseline, 'publication_provenance_contract')) {
    return typeof baseline.source_published_at === 'string' && baseline.source_published_at.length > 0
      ? null
      : 'q2_entry_baseline 缺正式 published calls／source scan provenance'
  }
  if (baseline.publication_provenance_contract !== Q2_PUBLICATION_PROVENANCE_CONTRACT) {
    return `q2_entry_baseline 出處契約版本不明：${String(baseline.publication_provenance_contract)}`
  }
  if (Object.keys(baseline).sort().join(',') !== Q2_V2_BASELINE_FIELDS.join(',')) {
    return 'q2_entry_baseline 欄位集合與 v2 契約不符（缺欄位或有未定義欄位）'
  }
  const evidence = baseline.source_publication_evidence
  const refs = baseline.source_publication_proof_refs
  if (!Array.isArray(refs)) return 'q2_entry_baseline source_publication_proof_refs 必須是陣列'
  if (evidence === 'published_at') {
    return typeof baseline.source_published_at === 'string' && baseline.source_published_at.length > 0 &&
      baseline.source_owner_confirmation_recorded_at === null && refs.length === 0
      ? null
      : 'q2_entry_baseline published_at 證據須有真發布時間，且不得帶本人確認欄位'
  }
  if (!Q2_OWNER_EVIDENCE.has(evidence)) return `q2_entry_baseline source_publication_evidence 不合法：${String(evidence)}`
  if (baseline.source_published_at !== null) return 'q2_entry_baseline 本人確認證據不得填 source_published_at'
  const recordedAt = baseline.source_owner_confirmation_recorded_at
  if (typeof recordedAt !== 'string' || !/(Z|[+-]\d{2}:\d{2})$/.test(recordedAt) || Number.isNaN(Date.parse(recordedAt))) {
    return 'q2_entry_baseline source_owner_confirmation_recorded_at 須是帶時區的 ISO datetime'
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(selectionDay ?? '') || !(taipeiDay(recordedAt) < selectionDay)) {
    return 'q2_entry_baseline 本人確認必須嚴格早於本期選擇日（Asia/Taipei）'
  }
  if (refs.some((ref, index) => index > 0 && !refKeyLess(refs[index - 1], ref))) {
    return 'q2_entry_baseline source_publication_proof_refs 必須排序且去重'
  }
  const roles = refs.map((ref) => ref?.role)
  const count = (role) => roles.filter((value) => value === role).length
  const distinctAssets = new Set(refs.filter((ref) => ref?.role === 'card_asset').map((ref) => ref.path)).size
  if (evidence === 'owner_confirmed_exact_ledger'
    ? roles.length !== 1 || count('owner_confirmation') !== 1
    : count('owner_confirmation') !== 1 || count('card_html') !== 1 || distinctAssets < 4) {
    return `q2_entry_baseline ${evidence} 的 proof refs 組成不合法`
  }
  return null
}

let scan
let policy
let selectionPolicy
let selectionPolicyPath
let episodeContract
let canonicalScanPath
let sectorTaxonomyRaw = null
try {
  const requestedEpisodeRoot = fs.realpathSync(path.dirname(scanPath))
  canonicalScanPath = canonicalRawPath(
    scanPath,
    path.dirname(scanPath),
    'biaotai scan',
  )
  if (path.dirname(canonicalScanPath) !== requestedEpisodeRoot) {
    throw new Error('biaotai scan 必須直屬 episode canonical raw root')
  }
  scan = readJson(canonicalScanPath, 'biaotai scan')
  selectionPolicyPath = resolveSelectionPolicyPath(scan)
  policy = readJson(policyPath, 'Round 6 policy')
  selectionPolicy = readJson(selectionPolicyPath, 'selection policy')
  if (selectionPolicy?.policy_version === A3_SELECTION_POLICY_VERSION) {
    if (!fs.existsSync(sectorTaxonomyPath)) {
      throw new Error(`canonical sector taxonomy 不存在：${sectorTaxonomyPath}`)
    }
    sectorTaxonomyRaw = fs.readFileSync(sectorTaxonomyPath)
  }
  const expectedEpisodeBeforeContractLoad = Number(epArg.slice(2))
  if (scan.metadata?.episode !== expectedEpisodeBeforeContractLoad) {
    throw new Error(
      `CLI episode ${epArg.toUpperCase()} 與 scan metadata.episode=${String(scan.metadata?.episode)} 不一致`,
    )
  }
  episodeContract = loadEpisodeContract({
    podcastDir,
    episodeArg: epArg,
    episodeRegistryPath,
    episodeTypesPath,
  })
} catch (error) {
  console.error(`FAIL: ${error.message}`)
  process.exit(1)
}

const errors = []
const expectedEpisode = Number(epArg.slice(2))
const expectedEpisodeContractPayload = {
  contract_version: EPISODE_CONTRACT_VERSION,
  episode: epArg,
  slot_type: episodeContract.slotType,
  registry_entry: episodeContract.registry,
  type_snapshot: episodeContract.type,
  source_hashes: {
    episode_registry: episodeContract.sources.episodeRegistry.sha256,
    episode_types: episodeContract.sources.episodeTypes.sha256,
  },
}
const expectedEpisodeContract = {
  ...expectedEpisodeContractPayload,
  snapshot_sha256: canonicalSha256(expectedEpisodeContractPayload),
}
try {
  const canonicalFridaySlot = canonicalFridaySelectionSlotDate(expectedEpisodeContract)
  const scanSelectionSlot = scan.metadata?.selection_slot_date
    ?? scan.metadata?.selection_week_end
  if (canonicalFridaySlot !== null && scanSelectionSlot !== canonicalFridaySlot) {
    errors.push(
      `metadata.selection_slot_date 必須綁 canonical episode slot ${canonicalFridaySlot}`,
    )
  }
} catch (error) {
  errors.push(`canonical episode selection slot 不合法：${error.message}`)
}
if (scan.metadata?.episode !== expectedEpisode) {
  errors.push(
    `CLI episode ${epArg.toUpperCase()} 與 scan metadata.episode=${String(scan.metadata?.episode)} 不一致`,
  )
}
const requireArray = (key) => {
  if (!Array.isArray(scan[key])) errors.push(`缺少四格 capability array：${key}`)
}
for (const key of [
  'main_ranking',
  'q1_a1_shadow_ranking',
  'expressed_ranking',
  'flow_out_ranking',
  'divergence_ranking',
  'divergence_shadow_ranking',
  'same_quadrant_cooldown',
]) requireArray(key)

const expectedRuleVersion = selectionPolicy?.policy_version === A3_SELECTION_POLICY_VERSION
  ? EXPECTED_A3_RULE_VERSION
  : EXPECTED_RULE_VERSION
if (scan.metadata?.rule_version !== expectedRuleVersion) {
  errors.push(
    `metadata.rule_version 必須是 ${expectedRuleVersion}，實為 ${String(scan.metadata?.rule_version)}`,
  )
}
const q2Policy = scan.q2_entry_policy
if (q2Policy?.policy_version !== EXPECTED_Q2_POLICY_VERSION ||
    q2Policy?.entry_class_source !== 'latest_prior_published_episode_public_q2_seats' ||
    q2Policy?.new?.rule_id !== 'q2_new_raw_weekly_return_gt_20' ||
    q2Policy?.new?.raw_return_operator !== '>' ||
    q2Policy?.new?.raw_return_threshold_pct !== 20 ||
    q2Policy?.continuation?.foreign_min_lots !== 500 ||
    q2Policy?.continuation?.trust_min_lots !== 500 ||
    q2Policy?.adoption?.owner_override_episode !== 46 ||
    q2Policy?.adoption?.owner_override_counts_toward_prospective_review !== false) {
  errors.push('q2_entry_policy 未完整綁定 new raw>20／continuation F&T>=500／EP46 override')
}
if (scan.metadata?.q2_entry_policy_version !== EXPECTED_Q2_POLICY_VERSION) {
  errors.push('metadata.q2_entry_policy_version 未綁定 v5 Q2 policy')
}
if (scan.metadata?.episode === 46 &&
    scan.metadata?.q2_entry_review_eligible !== false) {
  errors.push('EP46 owner override 不得計入 Q2 prospective review')
}

const q2Baseline = scan.q2_entry_baseline
const q2SelectionDay = datePrefix(scan.metadata?.selection_slot_date ?? scan.metadata?.selection_week_end)
if (!q2Baseline ||
    typeof q2Baseline.source_episode !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(q2Baseline.source_selection_week_end ?? '') ||
    !/^\d{4}-\d{2}-\d{2}\([A-Z][a-z]{2}\)$/.test(q2Baseline.source_selection_week_end_label ?? '') ||
    !/^[0-9a-f]{64}$/.test(q2Baseline.source_published_calls_sha256 ?? '') ||
    !/^[0-9a-f]{64}$/.test(q2Baseline.source_scan_sha256 ?? '') ||
    typeof q2Baseline.source_published_calls_path !== 'string' ||
    typeof q2Baseline.source_scan_path !== 'string' ||
    !Array.isArray(q2Baseline.public_q2_stock_ids)) {
  errors.push('q2_entry_baseline 缺正式 published calls／source scan provenance')
} else if (q2PublicationProvenanceError(q2Baseline, q2SelectionDay)) {
  errors.push(q2PublicationProvenanceError(q2Baseline, q2SelectionDay))
} else {
  for (const ref of q2Baseline.source_publication_proof_refs ?? []) verifyProofRef(ref, errors)
  verifyBaselineSourceHash(
    q2Baseline.source_published_calls_path,
    q2Baseline.source_published_calls_sha256,
    'Q2 baseline published calls',
    errors,
  )
  verifyBaselineSourceHash(
    q2Baseline.source_scan_path,
    q2Baseline.source_scan_sha256,
    'Q2 baseline source scan',
    errors,
  )
}
if (policy.policy_version !== EXPECTED_POLICY_VERSION) {
  errors.push(
    `canonical policy_version 必須是 ${EXPECTED_POLICY_VERSION}，實為 ${String(policy.policy_version)}`,
  )
}
if (scan.metadata?.policy_version !== policy.policy_version ||
    scan.policy?.policy_version !== policy.policy_version) {
  errors.push('scan metadata／payload 沒有綁定 canonical Round 6 policy_version')
}
if (!isDeepStrictEqual(scan.policy, policy)) {
  errors.push('scan.policy 與 canonical Round 6 policy payload 不一致')
}

const expectedPolicyHash = crypto
  .createHash('sha256')
  .update(fs.readFileSync(policyPath))
  .digest('hex')
if (scan.metadata?.policy_sha256 !== expectedPolicyHash) {
  errors.push(
    `metadata.policy_sha256 未綁定 canonical policy（expected ${expectedPolicyHash}）`,
  )
}
if (scan.validation?.policy_hash_gate !== 'PASS') {
  errors.push('validation.policy_hash_gate 不是 PASS')
}
if (scan.validation?.q2_entry_policy_gate !== 'PASS') {
  errors.push('validation.q2_entry_policy_gate 不是 PASS')
}
if (scan.validation?.q2_entry_baseline_hash_gate !== 'PASS') {
  errors.push('validation.q2_entry_baseline_hash_gate 不是 PASS')
}
if (scan.validation?.issued_common_shares_gate !== 'PASS') {
  errors.push('validation.issued_common_shares_gate 不是 PASS')
}

const isA2SelectionPolicy =
  selectionPolicy?.policy_version === A2_SELECTION_POLICY_VERSION
const isA3SelectionPolicy =
  selectionPolicy?.policy_version === A3_SELECTION_POLICY_VERSION
let a3SectorAudit = null
if (isA2SelectionPolicy) {
  if (selectionPolicy?.status !== 'provisional_live' ||
      !isDeepStrictEqual(selectionPolicy?.public_capacity, {
        q1: 2, q2: 2, q3: 2, q4: 2,
      }) ||
      !isDeepStrictEqual(selectionPolicy?.q1_ranking, [
        'weak_share_ratio_desc',
        'q_weaker_side_over_adv_desc',
        'weak_ntd_desc',
        'persistence_desc',
        'stock_id_asc',
      ]) ||
      selectionPolicy?.sector_concentration?.selection_gate !== false ||
      selectionPolicy?.sector_concentration?.mode !== 'disclosure_only' ||
      selectionPolicy?.q3_semantics?.machine_key !==
        'foreign_trust_dual_sell_price_not_materially_lagging_market' ||
      selectionPolicy?.q3_semantics?.public_label !==
        '③ 外資投信雙賣＋股價還撐著' ||
      selectionPolicy?.adoption?.owner_override_episode !== 46 ||
      selectionPolicy?.adoption?.owner_override_counts_toward_validation !== false ||
      selectionPolicy?.adoption?.paired_outcome_n_at_adoption !== 0 ||
      selectionPolicy?.adoption?.superiority_claim !== false) {
    errors.push('canonical A2 policy 未鎖定 price/rank/max2/NO-CAP/Q3 semantics')
  }
} else if (isA3SelectionPolicy) {
  a3SectorAudit = auditA3Q1SectorConfirmation({
    scan,
    selectionPolicy,
    taxonomyRaw: sectorTaxonomyRaw,
  })
  errors.push(...a3SectorAudit.errors)
} else {
  errors.push(`selection policy_version 不支援：${String(selectionPolicy?.policy_version)}`)
}
if (!isDeepStrictEqual(scan.selection_policy, selectionPolicy)) {
  errors.push('scan.selection_policy 與 canonical selection policy 不一致')
}
const expectedSelectionPolicyHash = crypto
  .createHash('sha256')
  .update(fs.readFileSync(selectionPolicyPath))
  .digest('hex')
if (scan.selection_policy_hash !== expectedSelectionPolicyHash ||
    scan.metadata?.selection_policy_sha256 !== expectedSelectionPolicyHash ||
    scan.metadata?.selection_policy_version !== selectionPolicy?.policy_version) {
  errors.push('scan 未以 canonical hash/version 綁定 selection policy')
}
if (scan.validation?.selection_policy_hash_gate !== 'PASS') {
  errors.push('validation.selection_policy_hash_gate 不是 PASS')
}
if (scan.quadrant_semantics?.q3?.machine_key !==
      'foreign_trust_dual_sell_price_not_materially_lagging_market' ||
    scan.quadrant_semantics?.q3?.public_label !==
      '③ 外資投信雙賣＋股價還撐著') {
  errors.push('Q3 canonical machine/public semantics 不一致')
}

const rankingKeys = ['q1', 'q2', 'q3', 'q4']
if (!scan.provisional_rankings || rankingKeys.some(
  (key) => !Array.isArray(scan.provisional_rankings?.[key]),
)) {
  errors.push('provisional_rankings 必須完整包含 q1..q4 arrays')
}
const expectedSelectionSnapshotComponents = {
  ...(scan.metadata?.selection_slot_date || scan.metadata?.market_as_of_date
    ? {
        selection_slot_date: scan.metadata?.selection_slot_date,
        market_as_of_date: scan.metadata?.market_as_of_date,
      }
    : { selection_week_end: scan.metadata?.selection_week_end }),
  selection_policy_sha256: expectedSelectionPolicyHash,
  provisional_rankings: scan.provisional_rankings,
  ...(isA3SelectionPolicy && a3SectorAudit?.rebuilt
    ? {
        taxonomy_sha256: a3SectorAudit.rebuilt.taxonomySha256,
        sector_context_sha256: a3SectorAudit.rebuilt.sectorContext.context_sha256,
      }
    : {}),
}
if (isA3SelectionPolicy && !isDeepStrictEqual(
  scan.selection_snapshot_components,
  expectedSelectionSnapshotComponents,
)) {
  errors.push('A3 selection_snapshot_components 未綁 canonical taxonomy／獨立 sector context')
}
const expectedSelectionSnapshotHash = crypto
  .createHash('sha256')
  .update(canonicalJson(expectedSelectionSnapshotComponents))
  .digest('hex')
if (scan.selection_snapshot_sha256 !== expectedSelectionSnapshotHash) {
  errors.push('selection_snapshot_sha256 未綁定本週 policy/rankings')
}

const receipt = scan.selection_preflight
if (receipt?.contract_version !== 'selected-prefix-preflight-v1' ||
    receipt?.gate !== 'PASS') {
  errors.push('selected-prefix preflight 缺失或未 PASS（PENDING/FAIL 一律 fail-closed）')
} else {
  const selectionSlotDate = scan.metadata?.selection_slot_date
    ?? scan.metadata?.selection_week_end
  const asOf = scan.metadata?.market_as_of_date
    ?? scan.metadata?.selection_week_end
  const asOfDate = /^\d{4}-\d{2}-\d{2}$/.test(asOf ?? '')
    ? new Date(`${asOf}T00:00:00Z`)
    : null
  const expectedExclusive = asOfDate
    ? new Date(asOfDate.getTime() + 86400000).toISOString().slice(0, 10)
    : null
  if (receipt.as_of_date !== asOf || receipt.end_date_exclusive !== expectedExclusive ||
      (receipt.selection_slot_date != null && receipt.selection_slot_date !== selectionSlotDate) ||
      (receipt.market_as_of_date != null && receipt.market_as_of_date !== asOf)) {
    errors.push('selected-prefix preflight selection-slot/market-as-of/end-exclusive 不一致')
  }
  const hashes = receipt.source_hashes
  if (!hashes || typeof hashes !== 'object' || Array.isArray(hashes) ||
      Object.keys(hashes).length === 0 ||
      Object.values(hashes).some((value) => !/^[0-9a-f]{64}$/.test(value))) {
    errors.push('selected-prefix preflight source_hashes 缺失或格式錯誤')
  } else if (hashes.selection_policy !== expectedSelectionPolicyHash) {
    errors.push('selected-prefix preflight selection_policy source hash 不一致')
  } else if (hashes.selection_snapshot !== expectedSelectionSnapshotHash) {
    errors.push('selected-prefix preflight selection_snapshot source hash 不一致')
  }
  if (isA3SelectionPolicy && a3SectorAudit?.rebuilt && hashes &&
      (hashes.sector_taxonomy !== a3SectorAudit.rebuilt.taxonomySha256 ||
       hashes.sector_context !== a3SectorAudit.rebuilt.sectorContext.context_sha256)) {
    errors.push('A3 selected-prefix preflight 未綁 canonical taxonomy／獨立 sector context hash')
  }
  const publicKeys = {
    q1: 'main_ranking',
    q2: 'expressed_ranking',
    q3: 'flow_out_ranking',
    q4: 'divergence_ranking',
  }
  for (const key of rankingKeys) {
    const lane = receipt.quadrants?.[key]
    const ranked = scan.provisional_rankings?.[key]
    if (!lane || lane.capacity !== 2 || !Array.isArray(lane.resolved_prefix) ||
        !Array.isArray(lane.selected_stock_ids) || !Array.isArray(ranked)) {
      errors.push(`selected-prefix preflight ${key} schema/capacity 不符`)
      continue
    }
    const prefixIds = lane.resolved_prefix.map((row) => String(row?.stock_id ?? ''))
    if (!isDeepStrictEqual(prefixIds, ranked.slice(0, prefixIds.length))) {
      errors.push(`selected-prefix preflight ${key} 不是 provisional ranked prefix`)
    }
    if (lane.resolved_prefix.some(
      (row) => !['PASS', 'HARD_BLOCK', 'UNKNOWN'].includes(row?.status),
    )) {
      errors.push(`selected-prefix preflight ${key} status 非 contract enum`)
    }
    if (lane.resolved_prefix.some((row) => row?.status === 'UNKNOWN')) {
      errors.push(`selected-prefix preflight ${key} prefix 含 UNKNOWN，必須 fail-closed`)
    }
    const expectedSelected = lane.resolved_prefix
      .filter((row) => row.status === 'PASS')
      .slice(0, lane.capacity)
      .map((row) => String(row.stock_id))
    if (!isDeepStrictEqual(lane.selected_stock_ids.map(String), expectedSelected)) {
      errors.push(`selected-prefix preflight ${key} selected_stock_ids 非 prefix PASS 順序`)
    }
    if (expectedSelected.length < lane.capacity && prefixIds.length < ranked.length) {
      errors.push(`selected-prefix preflight ${key} 未填滿席次卻提前停止 prefix`)
    }
    const publicIds = (scan[publicKeys[key]] ?? []).map((row) => String(row?.stock_id))
    if (!isDeepStrictEqual(publicIds, expectedSelected)) {
      errors.push(`公開 ${key} roster 與 selected-prefix receipt 不一致`)
    }
  }
  if (expectedEpisode === 46) {
    validateLegacyEp46Receipt({ receipt, scan, errors })
    validateLegacyEp46Finalization({
      scan,
      receipt,
      scanPath: canonicalScanPath,
      episodeContract,
      errors,
    })
  }
}
if (scan.validation?.selected_prefix_preflight_gate !== 'PASS') {
  errors.push('validation.selected_prefix_preflight_gate 不是 PASS')
}

const experimentOwnerEpisodeRaw = String(
  scan.selection_policy?.adoption?.owner_override_episode ?? '',
).replace(/^ep/i, '')
const experimentOwnerEpisode = /^\d+$/.test(experimentOwnerEpisodeRaw)
  ? Number(experimentOwnerEpisodeRaw)
  : null
const ownerOverrideCounts =
  scan.selection_policy?.adoption?.owner_override_counts_toward_validation === true
const expectedExclusion = {
  episode: `EP${scan.metadata?.episode}`,
  owner_override_episode: `EP${experimentOwnerEpisode}`,
  owner_override_counts_toward_validation: ownerOverrideCounts,
  excluded: scan.metadata?.episode === experimentOwnerEpisode && !ownerOverrideCounts,
}
const experimentRequired = isA2SelectionPolicy &&
  Number.isInteger(scan.metadata?.episode) &&
  Number.isInteger(experimentOwnerEpisode) &&
  scan.metadata.episode > experimentOwnerEpisode &&
  episodeContract.slotType === 'fri'

if (isA2SelectionPolicy &&
    receipt?.ep46_excluded_from_validation !== expectedExclusion.excluded) {
  errors.push('owner override legacy exclusion projection 與 policy/episode 不一致')
}
if (isA3SelectionPolicy && receipt?.gate === 'PASS' &&
    !isDeepStrictEqual(receipt?.owner_override_exclusion, expectedExclusion)) {
  errors.push('A3 PASS receipt 缺 canonical owner_override_exclusion')
} else if (receipt?.owner_override_exclusion != null &&
           !isDeepStrictEqual(receipt.owner_override_exclusion, expectedExclusion)) {
  errors.push('owner_override_exclusion 與 canonical policy/episode 不一致')
}
if (isA3SelectionPolicy &&
    Object.hasOwn(receipt ?? {}, 'ep46_excluded_from_validation')) {
  errors.push('A3 receipt 不得夾帶 legacy EP46 exclusion projection')
}
if (scan.owner_override_exclusion != null &&
    !isDeepStrictEqual(scan.owner_override_exclusion, expectedExclusion)) {
  errors.push('scan.owner_override_exclusion 與 canonical policy/episode 不一致')
}

if (experimentRequired) {
  if (!isDeepStrictEqual(scan.episode_contract, expectedEpisodeContract)) {
    errors.push('prospective scan.episode_contract 未 exact 綁定 canonical registry/type bytes')
  }
  if (!isDeepStrictEqual(scan.selection_experiment, receipt?.selection_experiment)) {
    errors.push('final scan.selection_experiment 與 immutable receipt 不一致')
  }
  if (!isDeepStrictEqual(receipt?.owner_override_exclusion, expectedExclusion)) {
    errors.push('prospective receipt 缺 snapshot-bound owner_override_exclusion')
  }
  const snapshotName = receipt?.first_pass_snapshot_path
  let snapshotPath = null
  if (typeof snapshotName === 'string' && path.basename(snapshotName) === snapshotName) {
    try {
      snapshotPath = canonicalRawPath(
        path.join(path.dirname(scanPath), snapshotName),
        path.dirname(scanPath),
        'first-pass snapshot',
      )
    } catch (error) {
      errors.push(error.message)
    }
  }
  if (!snapshotPath || !fs.existsSync(snapshotPath)) {
    errors.push('prospective receipt 缺 immutable first-pass snapshot bytes')
  } else {
    const firstPassRaw = fs.readFileSync(snapshotPath, 'utf8')
    try {
      const firstPassScan = JSON.parse(firstPassRaw)
      const strategyPolicyPins = await loadStrategyPolicyPins(firstPassScan, snapshotPath)
      verifySelectionPreflightReceipt({ scan: firstPassScan, scanRaw: firstPassRaw, receipt, strategyPolicyPins })
    } catch (error) {
      errors.push(`prospective immutable source replay FAIL：${error.message}`)
    }
  }
  const shadowActual = (scan.q1_a1_shadow_selected ?? [])
    .map((row) => String(row?.stock_id ?? ''))
  if (!isDeepStrictEqual(
    shadowActual,
    receipt?.selection_experiment?.rosters?.a1_shadow?.actual_selected_stock_ids ?? [],
  )) {
    errors.push('A1 shadow actual roster 與 frozen receipt 不一致')
  }
} else if (isA2SelectionPolicy &&
           scan.metadata?.episode > experimentOwnerEpisode &&
           episodeContract.slotType !== 'fri' && receipt?.selection_experiment) {
  errors.push('canonical 非 fri slot 不得用 parity 夾帶 selection_experiment')
}
if (isA3SelectionPolicy &&
    (scan.selection_experiment != null ||
     receipt?.selection_experiment != null ||
     (scan.q1_a1_shadow_selected?.length ?? 0) !== 0 ||
     scan.validation?.selection_experiment_gate_a2 != null ||
     scan.validation?.selection_experiment_gate_a1 != null)) {
  errors.push('A3 不得包進既有 A2-live vs A1-shadow experiment')
}
if (isA3SelectionPolicy && receipt?.gate === 'PASS') {
  const snapshotName = receipt.first_pass_snapshot_path
  let snapshotPath = null
  if (typeof snapshotName === 'string' && path.basename(snapshotName) === snapshotName) {
    try {
      snapshotPath = canonicalRawPath(
        path.join(path.dirname(scanPath), snapshotName),
        path.dirname(scanPath),
        'A3 first-pass snapshot',
      )
    } catch (error) {
      errors.push(error.message)
    }
  }
  if (!snapshotPath || !fs.existsSync(snapshotPath)) {
    errors.push('A3 PASS receipt 缺 immutable first-pass snapshot bytes')
  } else {
    const firstPassRaw = fs.readFileSync(snapshotPath, 'utf8')
    try {
      const firstPassScan = JSON.parse(firstPassRaw)
      const strategyPolicyPins = await loadStrategyPolicyPins(firstPassScan, snapshotPath)
      verifySelectionPreflightReceipt({ scan: firstPassScan, scanRaw: firstPassRaw, receipt, strategyPolicyPins })
    } catch (error) {
      errors.push(`A3 immutable source replay FAIL：${error.message}`)
    }
  }
}

const raw = scan.quadrant_34_raw_rankings
if (!raw || !Array.isArray(raw.flow_out) || !Array.isArray(raw.divergence)) {
  errors.push('quadrant_34_raw_rankings 必須完整包含 flow_out／divergence arrays')
}
const counts = scan.quadrant_34_candidate_counts
if (!counts ||
    !nonNegativeInteger(counts.flow_out) ||
    !nonNegativeInteger(counts.divergence)) {
  errors.push('quadrant_34_candidate_counts 必須完整包含非負整數 flow_out／divergence')
} else if (raw?.flow_out && raw?.divergence &&
           (counts.flow_out !== raw.flow_out.length ||
            counts.divergence !== raw.divergence.length)) {
  errors.push('quadrant_34_candidate_counts 與 raw rankings 長度不一致')
}
const eligible = scan.quadrant_34_public_eligible_counts
if (!eligible ||
    !nonNegativeInteger(eligible.flow_out) ||
    !nonNegativeInteger(eligible.divergence)) {
  errors.push('quadrant_34_public_eligible_counts 必須完整包含非負整數 flow_out／divergence')
}
if (!scan.q4_disclosure || typeof scan.q4_disclosure !== 'object') {
  errors.push('q4_disclosure 缺失；④ 不得在未揭露歷史紀錄時發布')
}

const baselineQ2StockIds = new Set(
  Array.isArray(q2Baseline?.public_q2_stock_ids)
    ? q2Baseline.public_q2_stock_ids.map(String)
    : [],
)
if (!Array.isArray(scan.evidence) || scan.evidence.length === 0) {
  errors.push('evidence 必須包含 typed Q2 entry gate')
} else {
  for (const row of scan.evidence) {
    const q12 = row?.gates?.quadrant_1_2
    if (!q12 || q12.raw_price_stage !== 'q2') continue
    const stockId = String(row?.stock_id)
    const expectedEntryClass = baselineQ2StockIds.has(stockId)
      ? 'continuation'
      : 'new'
    if (!['new', 'continuation'].includes(q12.entry_class)) {
      errors.push(`Q2 evidence entry_class 非 typed enum：${stockId}`)
      continue
    }
    if (q12.entry_class !== expectedEntryClass) {
      errors.push(
        `Q2 evidence entry_class 與 baseline 公開席不一致：${stockId} ` +
        `expected=${expectedEntryClass} actual=${q12.entry_class}`,
      )
    }
    if ('q2_scale_pass' in q12 ||
        'selected_scale_pass' in q12 ||
        'selected_entry_gate_pass' in q12) {
      errors.push(`Q2 evidence 留有曖昧 legacy gate 欄：${stockId}`)
    }
    const foreignLots = Number(row?.metrics?.foreign_lots)
    const trustLots = Number(row?.metrics?.trust_lots)
    const rawReturn = Number(row?.metrics?.raw_return_pct)
    let expectedEntryGate
    if (q12.entry_class === 'new') {
      expectedEntryGate = Number.isFinite(rawReturn) && rawReturn > 20
      if (q12.q2_new_raw_return_gt_20 !== expectedEntryGate ||
          q12.q2_entry_gate?.entry_class !== 'new' ||
          q12.q2_entry_gate?.rule_id !== 'q2_new_raw_weekly_return_gt_20') {
        errors.push(`new-entry raw>20 typed gate 不一致：${stockId}`)
      }
    } else {
      expectedEntryGate = (
        Number.isFinite(foreignLots) && foreignLots >= 500 &&
        Number.isFinite(trustLots) && trustLots >= 500
      )
      if (q12.q2_foreign_at_least_500 !== (foreignLots >= 500) ||
          q12.q2_trust_at_least_500 !== (trustLots >= 500) ||
          q12.q2_continuation_lots_gate_pass !== expectedEntryGate ||
          q12.q2_entry_gate?.entry_class !== 'continuation' ||
          q12.q2_entry_gate?.rule_id !==
            'q2_continuation_foreign_and_trust_each_at_least_500_lots') {
        errors.push(`continuation F/T>=500 typed gate 不一致：${stockId}`)
      }
    }
    const authoritativeStage = q12.price_stage ?? q12.raw_price_stage
    const expectedAuthoritativeGate = authoritativeStage === 'q2'
      ? expectedEntryGate
      : authoritativeStage === 'q1'
        ? q12.q1_scale_pass === true
        : false
    if (q12.q2_entry_gate?.policy_version !== EXPECTED_Q2_POLICY_VERSION ||
        q12.q2_entry_gate?.passed !== expectedEntryGate ||
        q12.q2_entry_gate_pass !== expectedEntryGate ||
        q12.authoritative_price_stage_gate_pass !== expectedAuthoritativeGate) {
      errors.push(`Q2 authoritative entry gate 不一致：${stockId}`)
    }
    const expectedTrigger = [
      q12.weekly_dual_buy,
      q12.q_at_least_0_02,
      q12.recent2_both_positive,
      expectedAuthoritativeGate,
      q12.common_pass,
      q12.regime_price_gate,
    ].every(Boolean)
    if (q12.trigger !== expectedTrigger) {
      errors.push(`Q2 trigger 未保留 shared gates：${stockId}`)
    }
    if (row?.status?.trigger === true &&
        (!q12.trigger || !expectedAuthoritativeGate)) {
      errors.push(`公開 trigger 未通過 authoritative Q2 gate：${stockId}`)
    }
  }
}

if (Array.isArray(scan.evidence) && Array.isArray(scan.provisional_rankings?.q1)) {
  const q1Rows = scan.evidence.filter((row) => (
    row?.status?.trigger === true &&
    row?.gates?.quadrant_1_2?.price_stage === 'q1'
  ))
  for (const row of q1Rows) {
    const stockId = String(row?.stock_id)
    const q12 = row?.gates?.quadrant_1_2
    const hasAction = (row?.price?.corporate_actions?.length ?? 0) > 0
    const expectedBasis = hasAction ? 'adjusted_return_pct' : 'raw_return_pct'
    const expectedReturn = Number(
      row?.metrics?.[hasAction ? 'adjusted_return_pct' : 'raw_return_pct'],
    )
    if (row?.gates?.corporate_action_verified !== true ||
        q12?.price_stage_basis !== expectedBasis ||
        Number(q12?.price_stage_return_pct) !== expectedReturn ||
        q12?.q1_price_band_pass !== (Number.isFinite(expectedReturn) && Math.abs(expectedReturn) <= 3)) {
      errors.push(`Q1 event-aware abs<=3 price_stage 不一致：${stockId}`)
    }
    for (const metric of [
      'weak_share_ratio',
      'q_weaker_side_over_adv',
      'weak_ntd',
      'persistence',
    ]) {
      if (!Number.isFinite(Number(row?.metrics?.[metric]))) {
        errors.push(`Q1 A2 ranking metric 缺失：${stockId}.${metric}`)
      }
    }
  }
  if (isA2SelectionPolicy) {
    const expectedQ1 = q1Rows.sort((left, right) => {
      const lm = left.metrics
      const rm = right.metrics
      return (Number(rm.weak_share_ratio) - Number(lm.weak_share_ratio)) ||
        (Number(rm.q_weaker_side_over_adv) - Number(lm.q_weaker_side_over_adv)) ||
        (Number(rm.weak_ntd) - Number(lm.weak_ntd)) ||
        (Number(rm.persistence) - Number(lm.persistence)) ||
        String(left.stock_id).localeCompare(String(right.stock_id))
    }).map((row) => String(row.stock_id))
    if (!isDeepStrictEqual(scan.provisional_rankings.q1.map(String), expectedQ1)) {
      errors.push('provisional Q1 未依 weak_share→q→weak_ntd→persistence→stock_id 排序')
    }
    const expectedShadowQ1 = [...q1Rows].sort((left, right) => {
      const lm = left.metrics
      const rm = right.metrics
      return (Number(rm.q_weaker_side_over_adv) - Number(lm.q_weaker_side_over_adv)) ||
        (Number(rm.weak_share_ratio) - Number(lm.weak_share_ratio)) ||
        (Number(rm.weak_ntd) - Number(lm.weak_ntd)) ||
        (Number(rm.persistence) - Number(lm.persistence)) ||
        String(left.stock_id).localeCompare(String(right.stock_id))
    }).map((row) => String(row.stock_id))
    if (!isDeepStrictEqual(
      scan.q1_a1_shadow_ranking.map((row) => String(row?.stock_id)),
      expectedShadowQ1,
    )) {
      errors.push('Q1 A1 q-first shadow ranking 缺失或排序錯誤')
    }
  }
}

if (Array.isArray(scan.expressed_ranking)) {
  if (scan.expressed_ranking.length > 2) {
    errors.push('expressed_ranking 超過公開 Q2 2 席')
  }
  const evidenceByStockId = new Map()
  if (Array.isArray(scan.evidence)) {
    for (const row of scan.evidence) {
      const stockId = String(row?.stock_id)
      const rows = evidenceByStockId.get(stockId) ?? []
      rows.push(row)
      evidenceByStockId.set(stockId, rows)
    }
  }
  const rankedStockIds = new Set()
  for (const rankingRow of scan.expressed_ranking) {
    const stockId = String(rankingRow?.stock_id ?? '')
    if (!stockId) {
      errors.push('expressed_ranking 列缺 stock_id')
      continue
    }
    if (rankedStockIds.has(stockId)) {
      errors.push(`expressed_ranking 重複 stock_id：${stockId}`)
    }
    rankedStockIds.add(stockId)
    const matchingEvidence = evidenceByStockId.get(stockId) ?? []
    if (matchingEvidence.length !== 1) {
      errors.push(
        `expressed_ranking 無唯一 evidence：${stockId} count=${matchingEvidence.length}`,
      )
      continue
    }
    const evidenceRow = matchingEvidence[0]
    const q12 = evidenceRow?.gates?.quadrant_1_2
    if (evidenceRow?.status?.trigger !== true || q12?.trigger !== true) {
      errors.push(`expressed_ranking 含未觸發 evidence：${stockId}`)
    }
  }
}

for (const [key, quadrant] of [
  ['flow_out_ranking', 3],
  ['divergence_ranking', 4],
]) {
  if (!Array.isArray(scan[key])) continue
  if (scan[key].length > 2) errors.push(`${key} 超過公開 2 席`)
  for (const row of scan[key]) {
    if (row?.quadrant !== quadrant) {
      errors.push(`${key} 含 quadrant != ${quadrant} 的列：${String(row?.stock_id)}`)
    }
  }
}

if (errors.length) {
  console.error(`FAIL: ${epArg.toUpperCase()} biaotai scan 不具 v5 四象限 capability`)
  for (const error of errors) console.error(`- ${error}`)
  console.error('Q3/Q4 array 可以是空榜，但 schema／policy／raw pool／candidate counts 不得缺席。')
  process.exit(1)
}

console.log(
  `PASS: ${epArg.toUpperCase()} biaotai scan = ${expectedRuleVersion}；` +
  `① ${scan.main_ranking.length}／② ${scan.expressed_ranking.length}／` +
  `③ ${scan.flow_out_ranking.length}／④ ${scan.divergence_ranking.length}；` +
  `③④全市場候選 ${counts.flow_out}／${counts.divergence}`,
)
