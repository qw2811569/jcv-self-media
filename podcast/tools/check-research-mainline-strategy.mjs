#!/usr/bin/env node

import {
  existsSync,
  readFileSync,
  realpathSync,
  statSync,
} from 'node:fs'
import {
  isAbsolute,
  relative,
  resolve,
} from 'node:path'
import { pathToFileURL } from 'node:url'

import {
  CANONICAL_RESEARCH_MAINLINE_INDEX,
  RESEARCH_MAINLINE_ISSUANCE_BASENAME,
  ResearchMainlineStrategyError,
  enforceResearchMainlineFourWeekReview,
  normalizeResearchMainlineEpisode,
  researchMainlineSha256Bytes,
  validateResearchMainlineIndex,
  validateResearchMainlineCandidateUniverse,
  validateResearchMainlineIssuance,
  validateResearchMainlinePolicy,
  validateResearchMainlineReview,
  validateResearchMainlineSignoff,
  validateResearchMainlineSettlement,
} from './lib/research-mainline-strategy.mjs'
import { loadResearchMainlinePriceEvidenceResolver } from './lib/research-mainline-price-evidence.mjs'
import {
  assertResearchMainlinePolicyRefIsEffective,
  loadResearchMainlineCalendarForIssuance,
  loadResearchMainlinePolicyLineage,
} from './lib/research-mainline-lineage.mjs'
import { checkResearchMainlineRawManifest } from './lib/research-mainline-raw-manifest.mjs'
import { confirmedDualMarketClosure } from './lib/market-closure.mjs'

const USAGE = `Usage:
  node podcast/tools/check-research-mainline-strategy.mjs <episode>
  node podcast/tools/check-research-mainline-strategy.mjs --reveal <reveal-episode>
  node podcast/tools/check-research-mainline-strategy.mjs --all

Read-only fixed-root gate for the independent research-mainline-shadow-v1
policy, append-only index, episode issuance, settlements, and four-closed-week
reviews. EP52+ Friday slots require an indexed frozen issuance. EP50 remains an
optional pilot: absent is allowed, present must pass the same closed contract.`

function fail(message) {
  throw new ResearchMainlineStrategyError(message)
}

function readJson(path, label) {
  let raw
  try {
    raw = readFileSync(path)
  } catch (error) {
    fail(`${label} 無法讀取：${error.message}`)
  }
  try {
    return {
      raw,
      sha256: researchMainlineSha256Bytes(raw),
      value: JSON.parse(raw.toString('utf8')),
    }
  } catch (error) {
    fail(`${label} 不是合法 JSON：${error.message}`)
  }
}

function readBytes(path, label) {
  try {
    const raw = readFileSync(path)
    return { raw, sha256: researchMainlineSha256Bytes(raw) }
  } catch (error) {
    fail(`${label} 無法讀取：${error.message}`)
  }
}

function containedFile(podcastDir, rel, label) {
  if (typeof rel !== 'string' || !rel.trim() || isAbsolute(rel) || rel.includes('\\')) {
    fail(`${label} 必須是 podcast-relative POSIX file path`)
  }
  const root = resolve(podcastDir)
  const target = resolve(root, rel)
  const lexical = relative(root, target)
  if (lexical === '..' || lexical.startsWith('../') || isAbsolute(lexical)) {
    fail(`${label} 逃出 podcast root：${rel}`)
  }
  if (!existsSync(target)) fail(`${label} 找不到檔案：${rel}`)
  if (!statSync(target).isFile()) fail(`${label} 不是一般檔案：${rel}`)
  let realRoot
  let realTarget
  try {
    realRoot = realpathSync(root)
    realTarget = realpathSync(target)
  } catch (error) {
    fail(`${label} 無法 realpath：${error.message}`)
  }
  const physical = relative(realRoot, realTarget)
  if (physical === '..' || physical.startsWith('../') || isAbsolute(physical)) {
    fail(`${label} symlink 逃出 podcast root：${rel}`)
  }
  return target
}

function verifiedRef(podcastDir, ref, label, { json = true } = {}) {
  const path = containedFile(podcastDir, ref.path, `${label}.path`)
  const loaded = json ? readJson(path, label) : readBytes(path, label)
  if (loaded.sha256 !== ref.sha256) {
    fail(`${label}.sha256 與 current bytes 不一致：${ref.path}`)
  }
  return json ? loaded : { raw: loaded.raw, sha256: loaded.sha256 }
}

function validateSourceRefBytes(podcastDir, sourceRefs, label) {
  for (const [index, ref] of sourceRefs.entries()) {
    verifiedRef(podcastDir, ref, `${label}[${index}]`, { json: false })
  }
}

function loadEpisodeRegistry(podcastDir) {
  const path = resolve(podcastDir, 'episode-registry.json')
  return readJson(path, 'episode-registry.json').value
}

function episodeRegistrySlot(podcastDir, episode) {
  const registry = loadEpisodeRegistry(podcastDir)
  const state = registry?.episodes?.[episode]
  if (!state) return null
  if (!['wed', 'fri'].includes(state.slot_type)) fail(`episode-registry ${episode}.slot_type 不合法`)
  return state.slot_type
}

export function assertNoIssuanceTerminalTiming({ episode, airDate, selectionDate, settlement }) {
  if (!settlement || settlement.issuance_ref !== null) return
  const sourceDate = Number(episode.slice(2)) >= 58 ? selectionDate : airDate
  const cutoff = Date.parse(`${sourceDate}T23:59:59.999+08:00`)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(sourceDate ?? '') || !Number.isFinite(cutoff)) {
    fail(`${episode} 缺合法 index selection_date，不能驗證研究主線漏發截止`)
  }
  if (Number(episode.slice(2)) >= 58
    && (airDate !== sourceDate || new Date(`${sourceDate}T00:00:00Z`).getUTCDay() !== 5)) {
    fail(`${episode} registry air_date 與 index selection_date／星期五不一致；不能移動漏發截止`)
  }
  if (settlement.status === 'MISSED_ISSUANCE') {
    const settledAt = Date.parse(settlement.settled_at)
    if (Date.now() <= cutoff || !Number.isFinite(settledAt) || settledAt <= cutoff || settledAt > Date.now()) {
      fail(`${episode} MISSED_ISSUANCE 必須在當集 23:59:59.999 台北截止後真實登記；不能倒填或提前解鎖卡片`)
    }
  } else if (Number(episode.slice(2)) >= 58 && ['VOID_CALENDAR', 'VOID_SOURCE'].includes(settlement.status)) {
    fail(`${episode} 無 issuance 的 ${settlement.status} 尚無具來源證據的 writer，不得作為發行替代`)
  }
}

export function checkAllResearchMainlineStrategyState(podcastDir) {
  const registry = loadEpisodeRegistry(podcastDir)
  if (!registry?.episodes || typeof registry.episodes !== 'object' || Array.isArray(registry.episodes)) {
    fail('episode-registry.json 缺 episodes object')
  }
  const pilotPath = resolve(podcastDir, 'ep50', RESEARCH_MAINLINE_ISSUANCE_BASENAME)
  const episodes = Object.entries(registry.episodes)
    .filter(([episode, state]) => {
      const normalized = normalizeResearchMainlineEpisode(episode, 'episode-registry episode key')
      const number = Number(normalized.slice(2))
      if (normalized === 'ep50') return existsSync(pilotPath)
      return number >= 52 && state?.slot_type === 'fri'
    })
    .map(([episode]) => normalizeResearchMainlineEpisode(episode))
    .sort((left, right) => Number(left.slice(2)) - Number(right.slice(2)))

  // Even before EP52 is registered and when the optional pilot is absent, CI
  // must still validate the tracked canonical policy/index rather than no-op.
  const targets = episodes.length ? episodes : ['ep50']
  const results = targets.map((episode) => checkResearchMainlineStrategyState(podcastDir, episode))
  return {
    checked_episodes: episodes,
    required_fridays: results.filter((result) => result.required).length,
    entries: results[0].entries,
    reviews: results[0].reviews,
  }
}

export function checkResearchMainlineStrategyState(podcastDir, episodeInput) {
  const episode = normalizeResearchMainlineEpisode(episodeInput)
  const episodeNo = Number(episode.slice(2))
  const indexPath = resolve(podcastDir, CANONICAL_RESEARCH_MAINLINE_INDEX)
  const indexLoaded = readJson(indexPath, 'canonical research-mainline index')
  const index = validateResearchMainlineIndex(indexLoaded.value)
  // active policy 可換版；鏈尾必須是原 v1 BASE bytes，舊 cohort 永遠讀自己當時的 policy。
  const lineage = loadResearchMainlinePolicyLineage({ podcastDir, activeRef: index.active_policy_ref })
  const policiesByPath = new Map(lineage.map((row) => [row.ref.path, row.policy]))
  const policyHashes = new Map(lineage.map((row) => [row.ref.path, row.ref.sha256]))
  const loadingPolicies = new Set()
  const loadPolicyRef = (ref, label) => {
    if (policiesByPath.has(ref.path)) {
      if (policyHashes.get(ref.path) !== ref.sha256) fail(`${label} 與已載入 policy bytes 矛盾`)
      const existing = policiesByPath.get(ref.path)
      if (existing.policy_version !== ref.version) fail(`${label}.version 與 policy 不一致`)
      return existing
    }
    if (loadingPolicies.has(ref.path)) fail(`${label} policy parent cycle`)
    loadingPolicies.add(ref.path)
    const loaded = verifiedRef(podcastDir, ref, label)
    const candidate = validateResearchMainlinePolicy(loaded.value)
    policiesByPath.set(ref.path, candidate)
    policyHashes.set(ref.path, loaded.sha256)
    if (candidate.policy_version !== ref.version) fail(`${label}.version 與 policy.policy_version 不一致`)
    if (candidate.revision.kind !== 'BASE') {
      const parent = loadPolicyRef(candidate.revision.parent_policy_ref, `${label}.parent_policy_ref`)
      if (
        Number(candidate.effective_from.episode.slice(2)) <= Number(parent.effective_from.episode.slice(2))
        || candidate.effective_from.selection_date <= parent.effective_from.selection_date
      ) fail(`${label} revision effective_from 必須嚴格晚於 parent policy`)
    }
    loadingPolicies.delete(ref.path)
    return candidate
  }

  const issuancesByPath = new Map()
  const settlementsByPath = new Map()
  const priceEvidenceBySettlementPath = new Map()
  const reviewsByPath = new Map()
  const calendarsByIssuancePath = new Map()
  for (const entry of index.entries) {
    let issuance = null
    if (entry.issuance_ref !== null) {
      const expectedPath = `${entry.episode}/${RESEARCH_MAINLINE_ISSUANCE_BASENAME}`
      if (entry.issuance_ref.path !== expectedPath) {
        fail(`index ${entry.episode}.issuance_ref.path 必須是 ${expectedPath}`)
      }
      const loaded = verifiedRef(podcastDir, entry.issuance_ref, `${entry.episode} issuance_ref`)
      const issuancePolicy = loadPolicyRef(loaded.value.policy_ref, `${entry.episode} issuance.policy_ref`)
      const effective = assertResearchMainlinePolicyRefIsEffective(lineage, {
        episode: entry.cohort_kind === 'PILOT' ? lineage.at(-1).policy.effective_from.episode : entry.episode,
        selection_date: entry.cohort_kind === 'PILOT' ? lineage.at(-1).policy.effective_from.selection_date : entry.selection_date,
        policyRef: loaded.value.policy_ref,
        label: `${entry.episode} issuance.policy_ref`,
      })
      const calendar = loadResearchMainlineCalendarForIssuance({ podcastDir, issuance: loaded.value })
      issuance = validateResearchMainlineIssuance(loaded.value, { policy: issuancePolicy, calendar })
      if (effective.authority && Date.parse(issuance.issued_at) <= Date.parse(effective.authority.recorded_at)) {
        fail(`${entry.episode} issuance 早於 ${effective.ref.version} 授權登錄時間；amendment 只能向後生效`)
      }
      calendarsByIssuancePath.set(entry.issuance_ref.path, calendar)
      if (
        issuance.episode !== entry.episode
        || issuance.cohort_kind !== entry.cohort_kind
        || issuance.sequence !== entry.sequence
        || issuance.selection_date !== entry.selection_date
      ) fail(`index entry 與 ${entry.episode} issuance identity 不一致`)
      validateSourceRefBytes(podcastDir, issuance.source_refs, `${entry.episode}.issuance.source_refs`)
      const universeRef = issuance.source_refs.find((ref) => ref.role === 'UNIVERSE')
      const universeLoaded = verifiedRef(
        podcastDir,
        universeRef,
        `${entry.episode}.issuance.candidate_universe`,
      )
      validateResearchMainlineCandidateUniverse(universeLoaded.value, { issuance })
      issuancesByPath.set(entry.issuance_ref.path, issuance)
    }
    if (entry.settlement_ref !== null) {
      const loaded = verifiedRef(podcastDir, entry.settlement_ref, `${entry.episode} settlement_ref`)
      let priceEvidence = null
      if (loaded.value?.status === 'CLOSED_POSITIONS') {
        try {
          priceEvidence = loadResearchMainlinePriceEvidenceResolver({
            podcastDir,
            artifactRef: loaded.value.price_evidence_ref,
          })
        } catch (error) {
          fail(`${entry.episode} settlement 官方價格證據未通過回讀：${error.message}`)
        }
      }
      const settlement = validateResearchMainlineSettlement(loaded.value, {
        issuance,
        priceEvidence,
        calendar: entry.issuance_ref ? calendarsByIssuancePath.get(entry.issuance_ref.path) ?? null : null,
      })
      if (
        settlement.episode !== entry.episode
        || settlement.cohort_kind !== entry.cohort_kind
        || settlement.sequence !== entry.sequence
      ) fail(`index entry 與 ${entry.episode} settlement identity 不一致`)
      if (issuance === null && settlement.issuance_ref !== null) {
        fail(`${entry.episode} index 無 issuance，但 settlement.issuance_ref 非 null`)
      }
      if (issuance !== null) {
        if (
          settlement.issuance_ref.path !== entry.issuance_ref.path
          || settlement.issuance_ref.sha256 !== entry.issuance_ref.sha256
        ) fail(`${entry.episode} settlement.issuance_ref 與 index 不一致`)
      }
      validateSourceRefBytes(podcastDir, settlement.source_refs, `${entry.episode}.settlement.source_refs`)
      settlementsByPath.set(entry.settlement_ref.path, settlement)
      if (priceEvidence !== null) {
        priceEvidenceBySettlementPath.set(entry.settlement_ref.path, priceEvidence)
      }
    }
  }

  for (const row of index.reviews) {
    const loaded = verifiedRef(podcastDir, row.review_ref, `review ${row.start_sequence}-${row.end_sequence}`)
    const review = loaded.value
    if (review.decision?.action === 'REVISE') {
      loadPolicyRef(review.decision.next_policy_ref, `review ${row.start_sequence}-${row.end_sequence}.next_policy_ref`)
    }
    validateResearchMainlineReview(review, {
      entries: index.entries,
      settlementsByPath,
      priceEvidenceBySettlementPath,
      issuancesByPath,
      policiesByPath,
      calendarsByIssuancePath,
    })
    if (
      review.range.start_sequence !== row.start_sequence
      || review.range.end_sequence !== row.end_sequence
    ) fail(`index review range ${row.start_sequence}-${row.end_sequence} 與 artifact 不一致`)
    for (const [position, ref] of review.settlement_refs.entries()) {
      verifiedRef(podcastDir, ref, `review ${row.start_sequence}-${row.end_sequence}.settlement_refs[${position}]`)
    }
    loadPolicyRef(review.policy_ref, `review ${row.start_sequence}-${row.end_sequence}.policy_ref`)
    for (const [role, ref] of Object.entries(review.review_evidence_refs)) {
      if (role === 'signoff') {
        const signoff = verifiedRef(
          podcastDir,
          ref,
          `review ${row.start_sequence}-${row.end_sequence}.review_evidence_refs.signoff`,
        ).value
        validateResearchMainlineSignoff(signoff, { review })
        continue
      }
      verifiedRef(podcastDir, ref, `review ${row.start_sequence}-${row.end_sequence}.review_evidence_refs.${role}`, {
        json: false,
      })
    }
    reviewsByPath.set(row.review_ref.path, review)
  }

  const cadence = enforceResearchMainlineFourWeekReview({
    index,
    issuancesByPath,
    settlementsByPath,
    reviewsByPath,
    policiesByPath,
    calendarsByIssuancePath,
  })

  const targetEntry = index.entries.find((entry) => entry.episode === episode) ?? null
  const targetIssuanceRel = `${episode}/${RESEARCH_MAINLINE_ISSUANCE_BASENAME}`
  const targetIssuanceExists = existsSync(resolve(podcastDir, targetIssuanceRel))
  const targetSettlement = targetEntry?.settlement_ref
    ? settlementsByPath.get(targetEntry.settlement_ref.path) ?? null
    : null
  if (targetEntry?.issuance_ref === null && targetSettlement) {
    const record = loadEpisodeRegistry(podcastDir)?.episodes?.[episode]
    assertNoIssuanceTerminalTiming({ episode, airDate: record?.air_date,
      selectionDate: targetEntry.selection_date, settlement: targetSettlement })
  }
  const terminalWithoutIssuance = targetEntry?.issuance_ref === null
    && targetSettlement !== null
    && ['MISSED_ISSUANCE', 'VOID_CALENDAR', 'VOID_SOURCE'].includes(targetSettlement.status)
  const slot = episodeRegistrySlot(podcastDir, episode)
  if (episodeNo >= 52 && slot === null) {
    fail(`EP52+ 必須先在 episode-registry.json 登記 slot_type：${episode}`)
  }
  const required = episodeNo >= 52 && slot === 'fri'
  if (
    required
    && !terminalWithoutIssuance
    && (!targetIssuanceExists || targetEntry?.issuance_ref === null || !targetEntry)
  ) {
    fail(`${episode} 是 EP52+ Friday，缺 frozen research-mainline issuance/index ref`)
  }
  if (targetIssuanceExists) {
    if (!targetEntry?.issuance_ref) fail(`${episode} issuance 已存在但未登記 index`)
    if (targetEntry.issuance_ref.path !== targetIssuanceRel) fail(`${episode} index 未指向 canonical issuance path`)
  } else if (targetEntry?.issuance_ref) {
    fail(`${episode} index 宣稱 issuance，但 canonical file 不存在`)
  }

  return {
    episode,
    required,
    pilot_absent: episode === 'ep50' && !targetIssuanceExists,
    entries: index.entries.length,
    reviews: index.reviews.length,
    active_policy_version: lineage[0].ref.version,
    completed_review_groups: cadence.completed_groups,
    target_terminal_status: terminalWithoutIssuance ? targetSettlement.status : null,
  }
}

// Recording reviews the source issuance. Requiring the current episode's next
// issuance here would invert recording/release dependencies. Release --all stays strict.
export function checkResearchMainlineRevealState(podcastDir, revealInput) {
  const reveal = normalizeResearchMainlineEpisode(revealInput)
  if (Number(reveal.slice(2)) < 52) {
    const legacy = checkResearchMainlineStrategyState(podcastDir, reveal)
    return { ...legacy, reveal_episode: reveal, settlement_status: 'LEGACY_NOT_REQUIRED' }
  }
  const registry = loadEpisodeRegistry(podcastDir)
  const current = registry.episodes?.[reveal]
  if (current?.slot_type !== 'fri') fail(`${reveal} reveal 必須為已登記 Friday`)
  const lock = readJson(containedFile(podcastDir, `${reveal}/definition-lock.json`, 'reveal lock'), 'reveal lock').value
  if (lock.episode !== reveal.toUpperCase()) fail('reveal lock episode 不一致')
  const source = normalizeResearchMainlineEpisode(lock.scoring_population?.source_episode, 'reveal source')
  if (Number(source.slice(2)) >= Number(reveal.slice(2))) fail('reveal source 必須早於本集')
  if (registry.episodes?.[source]?.slot_type !== 'fri') fail('reveal source 必須為已登記 Friday')
  const sources = {}
  for (const [field, basename] of [['source_contract_snapshot', 'forecast-contracts.json'], ['source_published_snapshot', 'published-calls.json']]) {
    const ref = lock.scoring_population?.[field]
    if (ref?.path !== `${source}/${basename}` || !/^[a-f0-9]{64}$/.test(ref.sha256 ?? '')) fail(`${field} 未exact釘住source`)
    sources[field] = verifiedRef(podcastDir, ref, field).value
  }
  const parent = sources.source_published_snapshot
  const contracts = sources.source_contract_snapshot
  if (parent.episode !== source.toUpperCase() || contracts.episode !== source.toUpperCase()) fail('source snapshot episode 不一致')
  if (contracts.parent_population !== 'published-calls.json') fail('source parent_population 不一致')
  const expectedWindow = lock.evaluation_window
  for (const snapshot of [parent, contracts]) {
    if (snapshot.window?.start !== expectedWindow?.start || snapshot.window?.end !== expectedWindow?.end) fail('reveal window 與source snapshot 不一致')
  }
  const expectedRevealEnd = confirmedDualMarketClosure(current.air_date)?.last_complete_session
    ?? current.air_date
  if (expectedRevealEnd !== expectedWindow?.end) {
    fail('reveal window.end 與本集最後完整交易日不一致')
  }
  const calls = (parent.calls ?? []).filter((call) => call.scored !== false)
  const codes = calls.map((call) => String(call.code)).sort()
  const declaredCodes = (lock.scoring_population?.codes ?? []).map(String).sort()
  if (!codes.length || new Set(codes).size !== codes.length || JSON.stringify(codes) !== JSON.stringify(declaredCodes)) fail('reveal scored codes 母體不一致')
  const callIds = calls.map((call) => call.call_id).sort()
  if (JSON.stringify(callIds) !== JSON.stringify((contracts.contracts ?? []).map((call) => call.call_id).sort())) fail('reveal source contracts 母體不一致')
  // This still checks every indexed issuance/settlement, policy and four-week
  // review. Only the required-issuance target is the source episode.
  const checked = checkResearchMainlineStrategyState(podcastDir, source)
  const index = readJson(resolve(podcastDir, CANONICAL_RESEARCH_MAINLINE_INDEX), 'canonical index').value
  const entry = index.entries.find((row) => row.episode === source)
  if (!entry && Number(source.slice(2)) < 52) return { ...checked, reveal_episode: reveal, settlement_status: 'LEGACY_NOT_INDEXED' }
  if (!entry?.settlement_ref) fail(`${source} reveal 缺已結算 indexed settlement`)
  if (entry.settlement_ref.path !== `${source}/research-mainline-shadow-settlement.json`) fail('reveal settlement path 非canonical')
  const settlement = verifiedRef(podcastDir, entry.settlement_ref, 'reveal settlement').value
  // MISSED_ISSUANCE／VOID_* 的 null window 已由完整策略檢查驗證；不得把沒有
  // 事前發行的週，硬說成有可核對的股票觀察窗。
  if (settlement.window
    && (settlement.window.entry_date !== expectedWindow.start
      || settlement.window.exit_date !== expectedWindow.end)) {
    fail('reveal settlement window 與本次觀察窗不一致')
  }
  if (settlement.status === 'CLOSED_POSITIONS') {
    if (settlement.price_evidence_ref?.path !== `${reveal}/reveal-daily.json`) fail('reveal settlement price_evidence_ref 不屬本次reveal')
    verifiedRef(podcastDir, settlement.price_evidence_ref, 'reveal current daily')
  }
  // CLOSED_CASH deliberately has no market result. Full checker above validates
  // a genuine CASH issuance, empty results and no fabricated price evidence.
  return { ...checked, reveal_episode: reveal, settlement_status: settlement.status }
}

export function main(argv = process.argv.slice(2), {
  podcastDir = resolve(import.meta.dirname, '..'),
  stdout = process.stdout,
  stderr = process.stderr,
} = {}) {
  if (argv.includes('--help') || argv.includes('-h')) {
    stdout.write(`${USAGE}\n`)
    return 0
  }
  if (argv.length === 1 && argv[0] === '--all') {
    try {
      try { checkResearchMainlineRawManifest(podcastDir) }
      catch (error) { fail(error.message) }
      const result = checkAllResearchMainlineStrategyState(podcastDir)
      stdout.write(
        `PASS research-mainline strategy mode=all `
        + `episodes=${result.checked_episodes.join(',') || 'none'} `
        + `required_fridays=${result.required_fridays} `
        + `entries=${result.entries} reviews=${result.reviews}\n`,
      )
      return 0
    } catch (error) {
      if (error instanceof ResearchMainlineStrategyError) {
        stderr.write(`FAIL: ${error.message}\n`)
        return 1
      }
      throw error
    }
  }
  if (argv.length === 2 && argv[0] === '--reveal') {
    try {
      const result = checkResearchMainlineRevealState(podcastDir, argv[1])
      stdout.write(`PASS research-mainline reveal=${result.reveal_episode} source=${result.episode} settlement=${result.settlement_status} entries=${result.entries} reviews=${result.reviews}\n`)
      return 0
    } catch (error) {
      if (error instanceof ResearchMainlineStrategyError) {
        stderr.write(`FAIL: ${error.message}\n`)
        return 1
      }
      throw error
    }
  }
  if (argv.length !== 1) {
    stderr.write(`${USAGE}\n`)
    return 1
  }
  try {
    const result = checkResearchMainlineStrategyState(podcastDir, argv[0])
    stdout.write(
      `PASS research-mainline strategy episode=${result.episode} `
      + `required=${result.required} pilot_absent=${result.pilot_absent} `
      + `entries=${result.entries} reviews=${result.reviews}\n`,
    )
    return 0
  } catch (error) {
    if (error instanceof ResearchMainlineStrategyError) {
      stderr.write(`FAIL: ${error.message}\n`)
      return 1
    }
    throw error
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exitCode = main()
