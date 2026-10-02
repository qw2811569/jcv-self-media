#!/usr/bin/env node

import { createHash, randomBytes } from 'node:crypto'
import {
  existsSync,
  linkSync,
  readFileSync,
  realpathSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import {
  dirname,
  isAbsolute,
  relative,
  resolve,
} from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import {
  CANONICAL_RESEARCH_MAINLINE_INDEX,
  RESEARCH_MAINLINE_ISSUANCE_BASENAME,
  RESEARCH_MAINLINE_SETTLEMENT_CONTRACT,
  RESEARCH_MAINLINE_STRATEGY_ID,
  deriveResearchMainlineVerdict,
  normalizeResearchMainlineEpisode,
  researchMainlineWeekFriday,
  researchMainlineWeekday,
  validateResearchMainlineIndex,
  validateResearchMainlineIssuance,
  validateResearchMainlineSettlement,
} from './lib/research-mainline-strategy.mjs'
import { loadResearchMainlinePriceEvidenceResolver } from './lib/research-mainline-price-evidence.mjs'
import { loadResearchMainlineCalendarForIssuance } from './lib/research-mainline-lineage.mjs'

export const RESEARCH_MAINLINE_SETTLEMENT_BASENAME = 'research-mainline-shadow-settlement.json'

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url))
const FIXED_PODCAST_DIR = resolve(SCRIPT_DIR, '..')
const STOCK_ID = /^\d{4,6}[A-Z]?$/u

const USAGE = `Usage:
  node podcast/tools/settle-research-mainline.mjs <reveal-episode> [--write]

The production CLI always reads the canonical podcast root, canonical
research-mainline index, canonical issuance filename, and canonical settlement
filename. The reveal episode's canonical definition-lock pins the source
issuance episode, and that same reveal episode's canonical reveal-daily bytes
must replay against pinned official raw.
Without --write it performs a read-only preview.`

export class ResearchMainlineSettlementProducerError extends Error {
  constructor(message) {
    super(message)
    this.name = 'ResearchMainlineSettlementProducerError'
  }
}

function fail(message) {
  throw new ResearchMainlineSettlementProducerError(message)
}

function sha256(raw) {
  return createHash('sha256').update(raw).digest('hex')
}

function asDate(value, label) {
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value)
  if (Number.isNaN(date.getTime())) fail(`${label} 不是有效時間`)
  return date
}

function requireClosedWindow(now, exitDate) {
  // 台股 13:30 收盤；14:00 才准 producer 進場，避免盤中或收盤撮合尚未定稿時結算。
  const earliest = new Date(`${exitDate}T14:00:00+08:00`)
  if (now.getTime() < earliest.getTime()) {
    fail(`尚未到 ${exitDate}(${researchMainlineWeekday(exitDate)}) 14:00 Asia/Taipei，禁止預造官方收盤價`)
  }
}

function containedFile(root, path, label) {
  if (!existsSync(path) || !statSync(path).isFile()) fail(`${label} 不存在或不是一般檔案`)
  const realRoot = realpathSync(root)
  const realFile = realpathSync(path)
  const physical = relative(realRoot, realFile)
  if (physical === '..' || physical.startsWith('../') || isAbsolute(physical)) {
    fail(`${label} symlink 逃出 podcast root`)
  }
  return realFile
}

function containedDirectory(root, path, label) {
  if (!existsSync(path) || !statSync(path).isDirectory()) fail(`${label} 不存在或不是目錄`)
  const realRoot = realpathSync(root)
  const realDirectory = realpathSync(path)
  const physical = relative(realRoot, realDirectory)
  if (physical === '..' || physical.startsWith('../') || isAbsolute(physical)) {
    fail(`${label} symlink 逃出 podcast root`)
  }
  return realDirectory
}

function readJson(root, path, label) {
  const file = containedFile(root, path, label)
  const raw = readFileSync(file)
  try {
    return {
      raw,
      sha256: sha256(raw),
      value: JSON.parse(raw.toString('utf8')),
    }
  } catch (error) {
    fail(`${label} 不是合法 JSON：${error.message}`)
  }
}

function jsonBytes(value) {
  return Buffer.from(`${JSON.stringify(value, null, 2)}\n`, 'utf8')
}

function writeNewFileAtomically(root, target, raw, label) {
  const parent = containedDirectory(root, dirname(target), `${label} parent`)
  const temporary = resolve(parent, `.${RESEARCH_MAINLINE_SETTLEMENT_BASENAME}.tmp-${process.pid}-${randomBytes(6).toString('hex')}`)
  try {
    writeFileSync(temporary, raw, { flag: 'wx', mode: 0o644 })
    // link(2) publishes the fully written inode only when target is absent; it
    // cannot silently overwrite a concurrent or manually created settlement.
    linkSync(temporary, target)
  } catch (error) {
    fail(`${label} 原子建立失敗：${error.message}`)
  } finally {
    if (existsSync(temporary)) unlinkSync(temporary)
  }
}

function replaceFileAtomically(root, target, raw, label) {
  const parent = containedDirectory(root, dirname(target), `${label} parent`)
  const temporary = resolve(parent, `.research-mainline-index.tmp-${process.pid}-${randomBytes(6).toString('hex')}`)
  try {
    writeFileSync(temporary, raw, { flag: 'wx', mode: 0o644 })
    renameSync(temporary, target)
  } catch (error) {
    fail(`${label} 原子更新失敗：${error.message}`)
  } finally {
    if (existsSync(temporary)) unlinkSync(temporary)
  }
}

function structurallyCoversWindow(daily, stockIds, entryDate, exitDate) {
  if (!daily?.series || typeof daily.series !== 'object' || Array.isArray(daily.series)) return false
  return stockIds.every((stockId) => {
    const rows = daily.series[stockId]
    if (!Array.isArray(rows)) return false
    const entry = rows.find((row) => row?.date === entryDate)
    const exit = rows.find((row) => row?.date === exitDate)
    return entry != null && exit != null && Object.hasOwn(entry, 'open') && Object.hasOwn(exit, 'close')
  })
}

function loadVerifiedEvidenceCandidate({ podcastDir, episode, artifactRef, stockIds, entryDate, exitDate }) {
  const resolver = loadResearchMainlinePriceEvidenceResolver({
    podcastDir,
    artifactRef,
  })
  for (const stockId of stockIds) {
    resolver.resolve({ stock_id: stockId, date: entryDate, field: 'open' })
    resolver.resolve({ stock_id: stockId, date: exitDate, field: 'close' })
  }
  const scanPath = resolve(podcastDir, episode, 'reveal-scan-contract.json')
  const scanLoaded = readJson(podcastDir, scanPath, `${episode}/reveal-scan-contract.json`)
  if (
    scanLoaded.value?.meta?.observation_window?.start !== entryDate
    || scanLoaded.value?.meta?.observation_window?.end !== exitDate
    || scanLoaded.value?.meta?.price_window?.end !== exitDate
  ) {
    fail(`${episode}/reveal-scan-contract.json 不是 ${entryDate}(${researchMainlineWeekday(entryDate)})→${exitDate}(${researchMainlineWeekday(exitDate)}) 的官方觀察窗`)
  }
  const rowsByStockId = new Map((scanLoaded.value.rows ?? []).map((row) => [String(row?.id ?? ''), row]))
  for (const stockId of stockIds) {
    if (!rowsByStockId.has(stockId)) fail(`${episode}/reveal-scan-contract.json 缺 stock_id=${stockId}`)
  }
  return {
    episode,
    artifactRef,
    resolver,
    scanPath: `${episode}/reveal-scan-contract.json`,
    scanSha256: scanLoaded.sha256,
    rowsByStockId,
  }
}

function loadPinnedPriceEvidence({ podcastDir, revealEpisode, stockIds, entryDate, exitDate }) {
  const artifactPath = resolve(podcastDir, revealEpisode, 'reveal-daily.json')
  const loaded = readJson(podcastDir, artifactPath, `${revealEpisode}/reveal-daily.json`)
  if (!structurallyCoversWindow(loaded.value, stockIds, entryDate, exitDate)) {
    fail(`${revealEpisode}/reveal-daily.json 未完整覆蓋 ${stockIds.join(',')} 的 ${entryDate} open 與 ${exitDate} close`)
  }
  const artifactRef = {
    path: `${revealEpisode}/reveal-daily.json`,
    sha256: loaded.sha256,
  }
  try {
    return loadVerifiedEvidenceCandidate({
      podcastDir,
      episode: revealEpisode,
      artifactRef,
      stockIds,
      entryDate,
      exitDate,
    })
  } catch (error) {
    fail(`${revealEpisode} canonical reveal-daily 未通過官方 raw 回讀：${error.message}`)
  }
}

function rounded(value) {
  return Number(value.toFixed(10))
}

export function deriveAdjustmentFromVerifiedScanRow(row, {
  entryDate,
  exitDate,
  scanPath,
  scanSha256,
}) {
  if (!row || typeof row !== 'object' || Array.isArray(row)) fail('verified scan row 不合法')
  const stockId = String(row.id ?? '')
  if (!STOCK_ID.test(stockId)) fail('verified scan row stock_id 不合法')
  if (typeof scanPath !== 'string' || !scanPath.trim() || !/^[a-f0-9]{64}$/u.test(scanSha256)) {
    fail('verified scan provenance 不合法')
  }
  const provenance = `${scanPath} sha256=${scanSha256}`
  if (row.corporate_action_flag !== false) {
    const actions = Array.isArray(row.corporate_actions)
      ? row.corporate_actions.map((action) => `${action?.date ?? 'unknown'}:${action?.source_evidence_id ?? 'unknown'}`).join('、')
      : 'missing corporate_actions'
    fail(`${stockId} ${entryDate}(${researchMainlineWeekday(entryDate)})→${exitDate}(${researchMainlineWeekday(exitDate)}) 官方觀察窗有公司行動（${actions}）；需專用調整資料，禁止猜 0/1`)
  }
  return {
    cash_distribution_per_entry_share: 0,
    exit_share_factor: 1,
    evidence: `${provenance} 已重播官方公司行動來源；${entryDate}(${researchMainlineWeekday(entryDate)})→${exitDate}(${researchMainlineWeekday(exitDate)}) 明確無 action，故 cash=0、factor=1`,
  }
}

function withoutSettledAt(settlement) {
  const { settled_at: _ignored, ...rest } = settlement
  return rest
}

function buildSettlement({ issuance, issuanceRef, now, priceEvidence }) {
  const entryDate = issuance.execution.entry_date
  const exitDate = issuance.execution.exit_date ?? researchMainlineWeekFriday(entryDate)
  const window = {
    entry_date: entryDate,
    exit_date: exitDate,
    entry_price_basis: 'OPEN',
    exit_price_basis: 'CLOSE',
  }
  if (issuance.calls.length === 1 && issuance.calls[0].kind === 'CASH') {
    return {
      contract_version: RESEARCH_MAINLINE_SETTLEMENT_CONTRACT,
      strategy_id: RESEARCH_MAINLINE_STRATEGY_ID,
      episode: issuance.episode,
      cohort_kind: issuance.cohort_kind,
      sequence: issuance.sequence,
      settled_at: now.toISOString(),
      issuance_ref: issuanceRef,
      price_evidence_ref: null,
      status: 'CLOSED_CASH',
      window,
      results: [],
      reason: '本週凍結為 CASH，依原 issuance 結算，不灌成失準。',
      source_refs: [],
    }
  }
  const results = issuance.calls.map((call) => {
    const stockId = String(call.stock_id)
    const entryPrice = priceEvidence.resolver.resolve({ stock_id: stockId, date: entryDate, field: 'open' })
    const exitPrice = priceEvidence.resolver.resolve({ stock_id: stockId, date: exitDate, field: 'close' })
    const adjustment = deriveAdjustmentFromVerifiedScanRow(
      priceEvidence.rowsByStockId.get(stockId),
      {
        entryDate,
        exitDate,
        scanPath: priceEvidence.scanPath,
        scanSha256: priceEvidence.scanSha256,
      },
    )
    const returnPct = rounded((
      ((exitPrice * adjustment.exit_share_factor + adjustment.cash_distribution_per_entry_share) / entryPrice) - 1
    ) * 100)
    return {
      stock_id: stockId,
      entry_price: entryPrice,
      entry_price_source: { date: entryDate, field: 'open' },
      exit_price: exitPrice,
      exit_price_source: { date: exitDate, field: 'close' },
      adjustment,
      return_pct: returnPct,
      verdict: deriveResearchMainlineVerdict(returnPct),
    }
  })
  return {
    contract_version: RESEARCH_MAINLINE_SETTLEMENT_CONTRACT,
    strategy_id: RESEARCH_MAINLINE_STRATEGY_ID,
    episode: issuance.episode,
    cohort_kind: issuance.cohort_kind,
    sequence: issuance.sequence,
    settled_at: now.toISOString(),
    issuance_ref: issuanceRef,
    price_evidence_ref: priceEvidence.artifactRef,
    status: 'CLOSED_POSITIONS',
    window,
    results,
    reason: null,
    source_refs: [{ role: 'MARKET', ...priceEvidence.artifactRef }],
  }
}

export function settleResearchMainline({
  podcastDir,
  revealEpisode: revealEpisodeInput,
  now: nowInput = new Date(),
  write = false,
}) {
  const root = resolve(podcastDir)
  containedDirectory(root, root, 'podcast root')
  const revealEpisode = normalizeResearchMainlineEpisode(revealEpisodeInput, 'revealEpisode')
  const lockLoaded = readJson(
    root,
    resolve(root, revealEpisode, 'definition-lock.json'),
    `${revealEpisode}/definition-lock.json`,
  )
  if (lockLoaded.value?.episode !== revealEpisode.toUpperCase()) {
    fail(`${revealEpisode}/definition-lock.json episode 必須是 ${revealEpisode.toUpperCase()}`)
  }
  const episode = normalizeResearchMainlineEpisode(
    lockLoaded.value?.scoring_population?.source_episode,
    `${revealEpisode}.definition-lock.scoring_population.source_episode`,
  )
  if (Number(episode.slice(2)) >= Number(revealEpisode.slice(2))) {
    fail(`${revealEpisode} source_episode=${episode} 必須早於 reveal episode`)
  }
  const now = asDate(nowInput, 'now')
  const indexPath = resolve(root, CANONICAL_RESEARCH_MAINLINE_INDEX)
  const indexLoaded = readJson(root, indexPath, CANONICAL_RESEARCH_MAINLINE_INDEX)
  const index = validateResearchMainlineIndex(indexLoaded.value)
  const entry = index.entries.find((candidate) => candidate.episode === episode)
  if (!entry) {
    return {
      episode,
      reveal_episode: revealEpisode,
      skipped: true,
      skip_reason: 'SOURCE_EPISODE_NOT_INDEXED',
      written: false,
    }
  }
  if (entry.settlement_ref !== null) {
    const canonicalSettlementPath = `${episode}/${RESEARCH_MAINLINE_SETTLEMENT_BASENAME}`
    if (entry.settlement_ref.path !== canonicalSettlementPath) {
      fail(`${episode} settlement_ref.path 必須是 canonical ${canonicalSettlementPath}`)
    }
    const existing = readJson(
      root,
      resolve(root, canonicalSettlementPath),
      `${episode} indexed settlement`,
    )
    if (existing.sha256 !== entry.settlement_ref.sha256) {
      fail(`${episode} indexed settlement current bytes 與 index SHA 不一致`)
    }
    if (entry.issuance_ref) {
      const issuanceLoaded = readJson(root, resolve(root, entry.issuance_ref.path), `${episode} indexed issuance`)
      if (issuanceLoaded.sha256 !== entry.issuance_ref.sha256) fail(`${episode} indexed issuance SHA 不一致`)
      const calendar = loadResearchMainlineCalendarForIssuance({ podcastDir: root, issuance: issuanceLoaded.value })
      const priceEvidence = existing.value.status === 'CLOSED_POSITIONS'
        ? loadResearchMainlinePriceEvidenceResolver({ podcastDir: root, artifactRef: existing.value.price_evidence_ref })
        : null
      validateResearchMainlineSettlement(existing.value, { issuance: issuanceLoaded.value, calendar, priceEvidence })
    } else validateResearchMainlineSettlement(existing.value)
    return {
      episode,
      reveal_episode: revealEpisode,
      skipped: true,
      skip_reason: 'ALREADY_SETTLED',
      settlement_ref: entry.settlement_ref,
      written: false,
    }
  }
  if (entry.issuance_ref === null) fail(`${episode} index entry 沒有 frozen issuance；不得用 settlement 補造 issuance`)
  const issuancePath = `${episode}/${RESEARCH_MAINLINE_ISSUANCE_BASENAME}`
  if (entry.issuance_ref.path !== issuancePath) {
    fail(`${episode} issuance_ref.path 必須是 canonical ${issuancePath}`)
  }
  const issuanceLoaded = readJson(root, resolve(root, issuancePath), `${episode} issuance`)
  if (issuanceLoaded.sha256 !== entry.issuance_ref.sha256) {
    fail(`${episode} issuance current bytes 與 index SHA 不一致`)
  }
  // v2 首個交易日開盤：進場日由 issuance 釘住的官方休市表重算，不信 issuance 自填。
  const calendar = loadResearchMainlineCalendarForIssuance({ podcastDir: root, issuance: issuanceLoaded.value })
  const issuance = validateResearchMainlineIssuance(issuanceLoaded.value, { calendar })
  if (
    issuance.episode !== entry.episode
    || issuance.cohort_kind !== entry.cohort_kind
    || issuance.sequence !== entry.sequence
    || issuance.selection_date !== entry.selection_date
  ) fail(`${episode} issuance identity 與 canonical index 不一致`)

  const exitDate = issuance.execution.exit_date ?? researchMainlineWeekFriday(issuance.execution.entry_date)
  requireClosedWindow(now, exitDate)
  const stockIds = issuance.calls
    .filter((call) => call.kind === 'STOCK')
    .map((call) => String(call.stock_id))
  const priceEvidence = stockIds.length
    ? loadPinnedPriceEvidence({
      podcastDir: root,
      revealEpisode,
      stockIds,
      entryDate: issuance.execution.entry_date,
      exitDate,
    })
    : null
  const generated = buildSettlement({
    issuance,
    issuanceRef: entry.issuance_ref,
    now,
    priceEvidence,
  })
  validateResearchMainlineSettlement(generated, {
    issuance,
    priceEvidence: priceEvidence?.resolver ?? null,
    calendar,
  })

  const settlementPath = `${episode}/${RESEARCH_MAINLINE_SETTLEMENT_BASENAME}`
  const absoluteSettlementPath = resolve(root, settlementPath)
  let settlement = generated
  let settlementRaw = jsonBytes(generated)
  let adoptedOrphan = false
  if (existsSync(absoluteSettlementPath)) {
    const existing = readJson(root, absoluteSettlementPath, `${episode} orphan settlement`)
    validateResearchMainlineSettlement(existing.value, {
      issuance,
      priceEvidence: priceEvidence?.resolver ?? null,
      calendar,
    })
    if (JSON.stringify(withoutSettledAt(existing.value)) !== JSON.stringify(withoutSettledAt(generated))) {
      fail(`${episode} canonical settlement 已存在但內容與本次官方重算不一致；拒絕覆寫`)
    }
    settlement = existing.value
    settlementRaw = existing.raw
    adoptedOrphan = true
  }
  const settlementRef = { path: settlementPath, sha256: sha256(settlementRaw) }
  const updatedIndex = structuredClone(index)
  updatedIndex.entries.find((candidate) => candidate.episode === episode).settlement_ref = settlementRef
  validateResearchMainlineIndex(updatedIndex)

  if (write) {
    if (!adoptedOrphan) {
      writeNewFileAtomically(root, absoluteSettlementPath, settlementRaw, `${episode} settlement`)
    }
    const currentIndex = readFileSync(containedFile(root, indexPath, CANONICAL_RESEARCH_MAINLINE_INDEX))
    if (sha256(currentIndex) !== indexLoaded.sha256) {
      fail('canonical index 在 producer 執行期間已改變；拒絕以 stale index 覆寫')
    }
    replaceFileAtomically(root, indexPath, jsonBytes(updatedIndex), CANONICAL_RESEARCH_MAINLINE_INDEX)
  }
  return {
    episode,
    reveal_episode: revealEpisode,
    skipped: false,
    settlement,
    settlement_ref: settlementRef,
    price_evidence_episode: priceEvidence?.episode ?? null,
    adopted_orphan: adoptedOrphan,
    written: Boolean(write),
  }
}

export function main(argv = process.argv.slice(2), { podcastDir = FIXED_PODCAST_DIR, now = new Date() } = {}) {
  const positional = argv.filter((value) => !value.startsWith('--'))
  const flags = argv.filter((value) => value.startsWith('--'))
  if (positional.length !== 1 || flags.some((flag) => flag !== '--write')) {
    console.error(USAGE)
    return 2
  }
  try {
    const result = settleResearchMainline({
      podcastDir,
      revealEpisode: positional[0],
      now,
      write: flags.includes('--write'),
    })
    if (result.skipped) {
      console.log(`SKIP source=${result.episode} reveal=${result.reveal_episode} reason=${result.skip_reason}`)
    } else {
      console.log(
        `${result.written ? 'WROTE' : 'PREVIEW'} ${result.settlement_ref.path} `
        + `sha256=${result.settlement_ref.sha256} status=${result.settlement.status}`
        + ` source=${result.episode} reveal=${result.reveal_episode}`,
      )
    }
    return 0
  } catch (error) {
    console.error(`BLOCK: ${error.message}`)
    return 1
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  process.exitCode = main()
}
