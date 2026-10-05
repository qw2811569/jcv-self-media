import { Q1_TRIAL_CONTRACT, q1TrialEpisode, validateQ1TrialAuthority } from './q1-rule-trial.mjs'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import path from 'node:path'

import {
  CANONICAL_RESEARCH_MAINLINE_INDEX,
  RESEARCH_MAINLINE_ISSUANCE_BASENAME,
  validateResearchMainlineCandidateUniverse,
  validateResearchMainlineIndex,
  validateResearchMainlineIssuance,
  validateResearchMainlinePolicy,
  validateResearchMainlineSettlement,
} from './research-mainline-strategy.mjs'
import {
  assertResearchMainlinePolicyRefIsEffective,
  loadResearchMainlineCalendarForIssuance,
  loadResearchMainlinePolicyLineage,
} from './research-mainline-lineage.mjs'
import { confirmedDualMarketClosure } from './market-closure.mjs'

export const HYBRID_QUADRANT_SELECTION_CONTRACT = 'research-q1-scanner-q234-v2'
// 無 issuance 的 process terminal：Q1 只能投影成空格，不是 CASH、不是 scanner。
export const HYBRID_PROCESS_TERMINAL_STATUSES = Object.freeze(['MISSED_ISSUANCE', 'VOID_CALENDAR', 'VOID_SOURCE'])

const SHA256 = /^[a-f0-9]{64}$/u
const QUADRANTS = ['q1', 'q2', 'q3', 'q4']

const fail = (message) => { throw new Error(`hybrid quadrant selection: ${message}`) }
const sha256 = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex')
const exactKeys = (value, expected, label) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(`${label} 必須是 object`)
  const actual = Object.keys(value).sort()
  const wanted = [...expected].sort()
  if (!isDeepStrictEqual(actual, wanted)) {
    fail(`${label} closed schema 不符：actual=${actual.join(',')} expected=${wanted.join(',')}`)
  }
}
const exactCodes = (value, label) => {
  if (!Array.isArray(value)) fail(`${label} 必須是 array`)
  const codes = value.map(String)
  if (codes.some((code) => !/^\d{4,6}[A-Z]?$/u.test(code))) fail(`${label} 含非法代號`)
  if (new Set(codes).size !== codes.length) fail(`${label} 有重複代號`)
  return codes
}
const containedRef = (podcastDir, ref, label, { version = false } = {}) => {
  exactKeys(ref, version ? ['path', 'sha256', 'version'] : ['path', 'sha256'], label)
  if (typeof ref.path !== 'string' || !ref.path || path.isAbsolute(ref.path) || ref.path.includes('\\')) {
    fail(`${label}.path 必須是 podcast-relative POSIX path`)
  }
  const root = path.resolve(podcastDir)
  const target = path.resolve(root, ref.path)
  const rel = path.relative(root, target)
  if (rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) fail(`${label}.path 逃出 podcast root`)
  if (!fs.existsSync(target) || !fs.statSync(target).isFile()) fail(`${label}.path 不存在：${ref.path}`)
  if (!SHA256.test(String(ref.sha256 ?? '')) || sha256(target) !== ref.sha256) fail(`${label}.sha256 與 current bytes 不一致`)
  return { path: target, value: JSON.parse(fs.readFileSync(target, 'utf8')) }
}

export function bothMarketsAdvancingSharePct(marketPack, { episode, asOf }) {
  if (marketPack?.schema_version !== 'market-pack/v1') {
    fail(`market-pack schema_version=${marketPack?.schema_version ?? '(missing)'} 不是 market-pack/v1`)
  }
  if (Number(marketPack?.episode) !== Number(episode)) {
    fail(`market-pack episode=${marketPack?.episode ?? '(missing)'} 不是 ${episode}`)
  }
  if (String(marketPack?.as_of ?? '') !== String(asOf)) {
    fail(`market-pack as_of=${marketPack?.as_of ?? '(missing)'} 不是 ${asOf}`)
  }
  const sessionDates = marketPack?.session_dates
  if (!Array.isArray(sessionDates) || sessionDates.length === 0
      || sessionDates.at(-1) !== asOf || new Set(sessionDates).size !== sessionDates.length) {
    fail(`market-pack session_dates 必須唯一且尾日為 ${asOf}`)
  }
  const rows = (marketPack?.rows ?? []).filter((row) => String(row?.date) === String(asOf))
  const byMarket = new Map(rows.map((row) => [String(row?.market), row]))
  if (rows.length !== 2 || byMarket.size !== 2 || !byMarket.has('twse') || !byMarket.has('tpex')) {
    fail(`market-pack ${asOf} 必須精確有 twse／tpex 兩列`)
  }
  let advancing = 0
  let universe = 0
  for (const market of ['twse', 'tpex']) {
    const breadth = byMarket.get(market)?.breadth
    if (breadth?.scope !== 'ordinary_share') fail(`market-pack ${asOf} ${market} breadth.scope 不是 ordinary_share`)
    const rowAdvancing = breadth?.advancing
    const rowUniverse = breadth?.universe_count
    if (!Number.isInteger(rowAdvancing) || !Number.isInteger(rowUniverse)
        || rowAdvancing < 0 || rowUniverse <= 0 || rowAdvancing > rowUniverse) {
      fail(`market-pack ${asOf} ${market} 廣度數字不合法`)
    }
    advancing += rowAdvancing
    universe += rowUniverse
  }
  return Math.round((advancing / universe) * 1000) / 10
}

export function loadPinnedResearchMainlineCandidateUniverse({ podcastDir, issuance }) {
  const universeRefs = (issuance?.source_refs ?? []).filter((ref) => ref?.role === 'UNIVERSE')
  if (universeRefs.length !== 1) fail(`issuance source_refs 必須精確有 1 份 UNIVERSE，實際 ${universeRefs.length}`)
  const ref = {
    path: universeRefs[0].path,
    sha256: universeRefs[0].sha256,
  }
  const loaded = containedRef(podcastDir, ref, 'issuance UNIVERSE ref')
  const universe = validateResearchMainlineCandidateUniverse(loaded.value, { issuance })
  return {
    ref,
    universe,
    deep_dive_count: universe.deep_dive_stock_ids.length,
  }
}

const QUADRANT_GLYPHS = ['①', '②', '③', '④']
const normalizeCopy = (value) => String(value ?? '').replace(/\s+/gu, ' ').trim()
const quadrantCountClaims = (value, surface) => {
  const claims = []
  const normalized = normalizeCopy(value)
  const pattern = /(?<![①②③④])([①②③④])(?![①②③④])[^\d①②③④]{0,8}(\d+)(?=\s*(?:檔|[·・]|$))/gu
  for (const match of normalized.matchAll(pattern)) {
    claims.push({
      surface,
      quadrant: QUADRANT_GLYPHS.indexOf(match[1]),
      glyph: match[1],
      value: Number(match[2]),
    })
  }
  return claims
}
const quadrantCountBandClaims = (value) => {
  const claims = []
  const normalized = normalizeCopy(value)
  const pattern = /([①②③④])[^①②③④\d]{0,12}(\d+)/gu
  for (const match of normalized.matchAll(pattern)) {
    claims.push({ glyph: match[1], value: Number(match[2]) })
  }
  return claims
}
const evaluateQuadrantCountBand = ({ value, surface, quadrantCounts, q1ProcessState = null }) => {
  if (HYBRID_PROCESS_TERMINAL_STATUSES.includes(q1ProcessState)) {
    const normalized = normalizeCopy(value)
    if (!/①\s*未發行/u.test(normalized) || /①\s*\d/u.test(normalized)) {
      return [`hybrid ${surface} Q1 漏發只能寫「① 未發行」，不得寫成 0 檔或 CASH：實際=${value || '(empty)'}`]
    }
    const rest = normalized.replace(/①\s*未發行/u, '')
    const claims = quadrantCountBandClaims(rest)
    if (!isDeepStrictEqual(claims.map((claim) => claim.glyph), QUADRANT_GLYPHS.slice(1))) {
      return [`hybrid ${surface} 必須依序宣告 ②③④ 三格數字：實際=${value || '(empty)'}`]
    }
    return claims.flatMap((claim, index) => claim.value === quadrantCounts?.[index + 1] ? []
      : [`hybrid ${surface}象限數字 ${claim.glyph} ${claim.value} 必須 exact 綁定該格 q-stock 數 ${quadrantCounts?.[index + 1]}。`])
  }
  const claims = quadrantCountBandClaims(value)
  const glyphs = claims.map((claim) => claim.glyph)
  if (!isDeepStrictEqual(glyphs, QUADRANT_GLYPHS)) {
    return [`hybrid ${surface} 必須完整且依序宣告 ①②③④ 四格數字：實際=${value || '(empty)'}`]
  }
  const errors = []
  for (const [index, claim] of claims.entries()) {
    const expected = quadrantCounts?.[index]
    if (!Number.isInteger(expected) || claim.value !== expected) {
      errors.push(`hybrid ${surface}象限數字 ${claim.glyph} ${claim.value} 必須 exact 綁定該格 q-stock 數 ${expected}。`)
    }
  }
  return errors
}

export function evaluateHybridCarouselCopy({
  coverKicker,
  coverSub,
  matrixTitle,
  matrixNote,
  matrixFootCountsText,
  matrixVisibleText,
  rankingTitle,
  rankingVisibleText,
  forwardRenderedText = '',
  q1QuadrantText = '',
  quadrantCounts,
  quadrantTotal,
  copyBindings,
  q1ProcessState = null,
}) {
  const errors = []
  const kickerMatch = normalizeCopy(coverKicker).match(/兩市\s*(?:僅\s*)?(\d+(?:\.\d+)?)%\s*(?:個股\s*)?上漲/u)
  const expectedKickerPct = Math.round(Number(copyBindings?.cover_kicker?.value))
  if (!kickerMatch || Number(kickerMatch[1]) !== expectedKickerPct) {
    errors.push(`hybrid 封面「兩市（僅）N% 上漲」必須 exact 綁定兩市廣度四捨五入值 ${expectedKickerPct}%：實際=${coverKicker || '(empty)'}`)
  }
  const normalizedCoverSub = String(coverSub ?? '').replace(/\s+/gu, ' ')
  const remainingMatch = normalizedCoverSub.match(/其餘\s*(\d+)\s*檔/u)
  const expectedRemaining = copyBindings?.cover_non_q1_count?.value
  const terminalQ1 = HYBRID_PROCESS_TERMINAL_STATUSES.includes(q1ProcessState)
  if (terminalQ1) {
    const forward = normalizeCopy(forwardRenderedText)
    const q1Cell = normalizeCopy(q1QuadrantText)
    if (/(?:埋伏(?:格|股)?|①)[\s：:]*(?:[0-9０-９零〇一二兩三四五六七八九十]+\s*(?:檔|支|席)?|無(?!發行))|現金|CASH|空手/iu.test(forward)
      || /[0-9０-９零〇]+\s*(?:檔|支|席)|CASH|現金|空手/iu.test(q1Cell)) {
      errors.push('hybrid Q1 未發行，前瞻卡面不得在其他位置改稱 0 檔、CASH 或空手')
    }
  }
  if (terminalQ1 ? !new RegExp(`下週\\s*${expectedRemaining}\\s*檔`, 'u').test(normalizedCoverSub)
    : !remainingMatch || Number(remainingMatch[1]) !== expectedRemaining) {
    errors.push(`hybrid 封面副標「其餘 N 檔」必須 exact 綁定非 Q1 roster 數 ${expectedRemaining}：實際=${coverSub || '(empty)'}`)
  }
  const q1Match = normalizedCoverSub.match(/埋伏\s*(\d+)\s*檔/u)
  const expectedQ1 = copyBindings?.cover_q1_count?.value
  if (terminalQ1 ? !/埋伏格\s*本週未發行/u.test(normalizedCoverSub) || q1Match
    : !q1Match || Number(q1Match[1]) !== expectedQ1) {
    errors.push(`hybrid 封面副標「埋伏 N 檔」必須 exact 綁定 Q1 roster 數 ${expectedQ1}：實際=${coverSub || '(empty)'}`)
  }
  const matrixQ1Match = String(matrixNote ?? '').replace(/\s+/gu, ' ').match(/①\s*(\d+)\s*檔/u)
  if (terminalQ1 ? !/①\s*未發行/u.test(matrixNote ?? '') || matrixQ1Match
    : !matrixQ1Match || Number(matrixQ1Match[1]) !== expectedQ1) {
    errors.push(`hybrid 卡③「① N 檔」必須 exact 綁定 Q1 roster 數 ${expectedQ1}：實際=${matrixNote || '(empty)'}`)
  }
  const rankingQ1Match = String(rankingTitle ?? '').replace(/\s+/gu, ' ').match(/埋伏格\s*(\d+)\s*檔/u)
  if (terminalQ1 ? !/埋伏格\s*本週未發行/u.test(rankingTitle ?? '') || rankingQ1Match
    : !rankingQ1Match || Number(rankingQ1Match[1]) !== expectedQ1) {
    errors.push(`hybrid 卡④「埋伏格 N 檔」必須 exact 綁定 Q1 roster 數 ${expectedQ1}：實際=${rankingTitle || '(empty)'}`)
  }
  const matrixTotalMatch = normalizeCopy(matrixTitle).match(/下週\s*(\d+)\s*檔/u)
  if (!matrixTotalMatch || Number(matrixTotalMatch[1]) !== quadrantTotal) {
    errors.push(`hybrid 卡③標題「下週 N 檔」必須 exact 綁定四格 q-stock 總數 ${quadrantTotal}：實際=${matrixTitle || '(empty)'}`)
  }
  errors.push(...evaluateQuadrantCountBand({
    value: matrixNote,
    surface: '卡③ inner-note 數字帶',
    quadrantCounts,
    q1ProcessState,
  }))
  errors.push(...evaluateQuadrantCountBand({
    value: matrixFootCountsText,
    surface: '卡③頁腳數字帶',
    quadrantCounts,
    q1ProcessState,
  }))
  const claims = [
    ...quadrantCountClaims(matrixVisibleText, '卡③'),
    ...quadrantCountClaims(rankingVisibleText, '卡④'),
  ]
  for (const claim of claims) {
    if (terminalQ1 && claim.quadrant === 0) {
      errors.push(`hybrid ${claim.surface} Q1 沒有 issuance，任何 ① 數字都會把未發行誤寫成空手`)
      continue
    }
    const expected = quadrantCounts?.[claim.quadrant]
    if (!Number.isInteger(expected) || claim.value !== expected) {
      errors.push(`hybrid ${claim.surface}象限數字 ${claim.glyph} ${claim.value} 必須 exact 綁定該格 q-stock 數 ${expected}。`)
    }
  }
  return errors
}
// 無 issuance 的 Q1 只能由 canonical index 已登記、bytes 相符、status 為 process terminal 的 settlement 授權。
// card-data 自己宣告的 ref 只是「聲明」，這裡從 index／settlement 檔實際回讀，不信卡面。
function loadIndexedProcessTerminalSettlement({ podcastDir, episode, settlementRef, issuanceRef, policyRef }) {
  if (issuanceRef !== null) fail('Q1 process_settlement_ref 與 issuance_ref 不得同時存在；漏發週沒有 issuance')
  const loaded = containedRef(podcastDir, settlementRef, 'authority.q1.process_settlement_ref')
  if (!settlementRef.path.startsWith(`${episode}/`)) fail(`Q1 process_settlement_ref.path 必須位於 ${episode}/：${settlementRef.path}`)
  const rawStatus = loaded.value?.status
  if (!HYBRID_PROCESS_TERMINAL_STATUSES.includes(rawStatus)) {
    fail(`Q1 process_settlement_ref 只接受 ${HYBRID_PROCESS_TERMINAL_STATUSES.join('／')}，實際 ${rawStatus ?? '(missing)'}；CLOSED_CASH 是有 issuance 的主動決策，不得當漏發投影`)
  }
  if (loaded.value?.issuance_ref !== null) fail(`Q1 ${rawStatus} settlement.issuance_ref 必須是 null`)
  const settlement = validateResearchMainlineSettlement(loaded.value)
  if (settlement.episode !== episode) fail(`Q1 process settlement episode=${settlement.episode} 不是 ${episode}`)
  if (settlement.cohort_kind !== 'WEEKLY') fail('Q1 process settlement 只能是 WEEKLY cohort')
  const issuancePath = path.join(path.resolve(podcastDir), episode, RESEARCH_MAINLINE_ISSUANCE_BASENAME)
  if (fs.existsSync(issuancePath)) fail(`${episode} 已有 ${RESEARCH_MAINLINE_ISSUANCE_BASENAME}，不得再投影成 ${settlement.status}`)
  const indexPath = path.join(path.resolve(podcastDir), CANONICAL_RESEARCH_MAINLINE_INDEX)
  if (!fs.existsSync(indexPath) || !fs.statSync(indexPath).isFile()) fail(`缺 canonical research-mainline index：${CANONICAL_RESEARCH_MAINLINE_INDEX}`)
  const index = validateResearchMainlineIndex(JSON.parse(fs.readFileSync(indexPath, 'utf8')))
  const entry = index.entries.find((row) => row.episode === episode) ?? null
  if (!entry) fail(`research-mainline index 未登記 ${episode}；未登記的 settlement 不是已驗證漏發`)
  if (entry.issuance_ref !== null) fail(`research-mainline index ${episode} 已登記 issuance，不得投影成 ${settlement.status}`)
  if (!isDeepStrictEqual(entry.settlement_ref, { path: settlementRef.path, sha256: settlementRef.sha256 })) {
    fail(`Q1 process_settlement_ref 不是 index ${episode} 登記的 exact settlement_ref`)
  }
  if (entry.sequence !== settlement.sequence || entry.cohort_kind !== settlement.cohort_kind) {
    fail(`index ${episode} sequence/cohort 與 settlement 不一致：index=${entry.cohort_kind}#${entry.sequence} settlement=${settlement.cohort_kind}#${settlement.sequence}`)
  }
  // 漏發週沒有 issuance 可綁 policy；綁該集 selection 當時生效的版本，不是「現在」的 active。
  // 否則 v2 換版後，已發布的 EP56 漏發卡會被當成 policy 不符。
  const lineage = loadResearchMainlinePolicyLineage({ podcastDir, activeRef: index.active_policy_ref })
  try {
    assertResearchMainlinePolicyRefIsEffective(lineage, {
      episode,
      selection_date: entry.selection_date,
      policyRef,
      label: 'Q1 policy_ref',
    })
  } catch (error) {
    fail(`Q1 policy_ref 不是 index active_policy_ref 鏈上 ${episode} 當時生效的 exact ref：${error.message}`)
  }
  return settlement
}

const scannerRoster = (scan) => ({
  q1: (scan.main_ranking ?? []).map((row) => String(row.stock_id)),
  q2: (scan.expressed_ranking ?? []).map((row) => String(row.stock_id)),
  q3: (scan.flow_out_ranking ?? []).map((row) => String(row.stock_id)),
  q4: (scan.divergence_ranking ?? []).map((row) => String(row.stock_id)),
})
const cardRoster = (cardData) => Object.fromEntries(QUADRANTS.map((quadrant) => [
  quadrant,
  (cardData.ranking ?? [])
    .filter((row) => Number(row.quadrant) === Number(quadrant.slice(1)))
    .map((row) => String(row.code)),
]))

export function validateHybridQuadrantSelection({ podcastDir, episodeDir, cardData, scan, finalization }) {
  if (cardData?.hybrid_selection_authority?.contract_version === Q1_TRIAL_CONTRACT) return validateQ1TrialAuthority({ podcastDir, episodeDir, cardData, scan, finalization })
  if (q1TrialEpisode(path.basename(episodeDir))) fail('EP62 trial 必須使用規則 scanner authority')
  const authority = cardData?.hybrid_selection_authority
  exactKeys(authority, ['contract_version', 'copy_bindings', 'q1', 'q2_q4'], 'card-data.hybrid_selection_authority')
  if (authority.contract_version !== HYBRID_QUADRANT_SELECTION_CONTRACT) {
    fail(`contract_version 必須是 ${HYBRID_QUADRANT_SELECTION_CONTRACT}`)
  }
  const episode = path.basename(path.resolve(episodeDir)).toLowerCase()
  if (!/^ep\d+$/u.test(episode)) fail('episodeDir 無法推導 ep<N>')
  const episodeNumber = Number(episode.slice(2))

  // closed schema 兩個分支：有 issuance（既有）／無 issuance 但 index 已登記 process terminal settlement。
  const q1Mode = Object.hasOwn(authority.q1 ?? {}, 'process_settlement_ref') ? 'process_settlement' : 'issuance'
  exactKeys(authority.q1, q1Mode === 'process_settlement'
    ? ['lane', 'capacity', 'stock_ids', 'cash_slots', 'issuance_ref', 'policy_ref', 'process_settlement_ref']
    : ['lane', 'capacity', 'stock_ids', 'cash_slots', 'issuance_ref', 'policy_ref'], 'authority.q1')
  if (authority.q1.lane !== 'research_mainline') fail('authority.q1.lane 必須是 research_mainline')
  if (authority.q1.capacity !== 2) fail('authority.q1.capacity 必須是 2')
  const q1Codes = exactCodes(authority.q1.stock_ids, 'authority.q1.stock_ids')
  const policyLoaded = containedRef(podcastDir, authority.q1.policy_ref, 'authority.q1.policy_ref', { version: true })
  const policy = validateResearchMainlinePolicy(policyLoaded.value)
  let issuance = null
  let processSettlement = null
  let candidateUniverse = { ref: null, deep_dive_count: null }
  let q1SourceKey
  let q1SourceSha
  if (q1Mode === 'issuance') {
    if (authority.q1.issuance_ref === null) fail('Q1 issuance_ref 為 null 時必須改走 process_settlement_ref 分支；null issuance 不是已驗證空手')
    const issuanceLoaded = containedRef(podcastDir, authority.q1.issuance_ref, 'authority.q1.issuance_ref')
    issuance = validateResearchMainlineIssuance(issuanceLoaded.value, {
      policy,
      calendar: loadResearchMainlineCalendarForIssuance({ podcastDir, issuance: issuanceLoaded.value }),
    })
    candidateUniverse = loadPinnedResearchMainlineCandidateUniverse({ podcastDir, issuance })
    if (issuance.episode !== episode) fail(`research issuance episode=${issuance.episode} 不是 ${episode}`)
    if (!isDeepStrictEqual(issuance.policy_ref, authority.q1.policy_ref)) fail('Q1 policy_ref 不是 issuance 的 exact policy_ref')
    const issuanceCodes = issuance.calls.filter((call) => call.kind === 'STOCK').map((call) => String(call.stock_id))
    if (!isDeepStrictEqual(q1Codes, issuanceCodes)) fail(`Q1 不是 research issuance exact STOCK roster：card=${q1Codes} issuance=${issuanceCodes}`)
    q1SourceKey = 'research-mainline-shadow-issuance.json'
    q1SourceSha = authority.q1.issuance_ref.sha256
  } else {
    processSettlement = loadIndexedProcessTerminalSettlement({
      podcastDir,
      episode,
      settlementRef: authority.q1.process_settlement_ref,
      issuanceRef: authority.q1.issuance_ref,
      policyRef: authority.q1.policy_ref,
    })
    if (q1Codes.length !== 0) fail(`Q1 ${processSettlement.status} 不得有任何 stock_ids：card=${q1Codes}`)
    q1SourceKey = 'research-mainline-shadow-settlement.json'
    q1SourceSha = authority.q1.process_settlement_ref.sha256
  }
  if (!Number.isInteger(authority.q1.cash_slots) || authority.q1.cash_slots < 0 || authority.q1.cash_slots > 2) {
    fail('Q1 cash_slots 必須是 0..2 整數')
  }
  if (authority.q1.cash_slots !== authority.q1.capacity - q1Codes.length) fail('Q1 cash_slots 沒有精確表示未用席次')

  exactKeys(authority.q2_q4, [
    'lane', 'stock_ids_by_quadrant', 'finalization_ref',
  ], 'authority.q2_q4')
  if (authority.q2_q4.lane !== 'formal_scanner') fail('authority.q2_q4.lane 必須是 formal_scanner')
  exactKeys(authority.q2_q4.stock_ids_by_quadrant, ['q2', 'q3', 'q4'], 'authority.q2_q4.stock_ids_by_quadrant')
  const finalizationLoaded = containedRef(podcastDir, authority.q2_q4.finalization_ref, 'authority.q2_q4.finalization_ref')
  if (!isDeepStrictEqual(finalizationLoaded.value, finalization)) fail('Q2–Q4 finalization_ref 不是 caller 驗過的 current finalization')
  const scanRoster = scannerRoster(scan)
  const q2q4 = Object.fromEntries(['q2', 'q3', 'q4'].map((quadrant) => [
    quadrant,
    exactCodes(authority.q2_q4.stock_ids_by_quadrant[quadrant], `authority.q2_q4.${quadrant}`),
  ]))
  for (const quadrant of ['q2', 'q3', 'q4']) {
    if (!isDeepStrictEqual(q2q4[quadrant], scanRoster[quadrant])) {
      fail(`${quadrant} 不是 current scanner finalized roster exact projection`)
    }
  }

  exactKeys(authority.copy_bindings, [
    'cover_kicker',
    'cover_non_q1_count',
    'cover_q1_count',
  ], 'authority.copy_bindings')
  const marketPackPath = path.join(episodeDir, 'market-pack.json')
  if (!fs.existsSync(marketPackPath) || !fs.statSync(marketPackPath).isFile()) fail('缺少 current market-pack.json')
  const marketPack = JSON.parse(fs.readFileSync(marketPackPath, 'utf8'))
  const marketPackSha = sha256(marketPackPath)
  const marketWeekEndLabel = String(scan?.metadata?.week_end ?? '')
  const marketWeekEndMatch = marketWeekEndLabel.match(/^(\d{4}-\d{2}-\d{2})\((Mon|Tue|Wed|Thu|Fri|Sat|Sun)\)$/u)
  if (!marketWeekEndMatch) fail('scan.metadata.week_end 不是完整 YYYY-MM-DD(ddd)')
  const slotEnd = marketWeekEndMatch[1]
  const slotEndDate = new Date(`${slotEnd}T00:00:00Z`)
  const actualIso = Number.isNaN(slotEndDate.getTime()) ? '' : slotEndDate.toISOString().slice(0, 10)
  const actualWeekday = Number.isNaN(slotEndDate.getTime())
    ? ''
    : new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'UTC' }).format(slotEndDate)
  if (actualIso !== slotEnd || actualWeekday !== marketWeekEndMatch[2]) {
    fail(`scan.metadata.week_end 日期／星期不一致：${marketWeekEndLabel}`)
  }
  const marketAsOf = scan?.metadata?.market_as_of_date ?? slotEnd
  if (marketAsOf !== slotEnd) {
    const closure = confirmedDualMarketClosure(slotEnd)
    if (!closure || closure.last_complete_session !== marketAsOf) {
      fail(`scan.metadata.market_as_of_date=${marketAsOf} 不是 ${slotEnd} 已驗雙市場休市的最後完整交易日`)
    }
  }
  const advancingSharePct = bothMarketsAdvancingSharePct(marketPack, {
    episode: episodeNumber,
    asOf: marketAsOf,
  })
  const expectedCopyBindings = {
    cover_kicker: {
      metric: 'both_markets_advancing_share_pct',
      value: advancingSharePct,
    },
    cover_non_q1_count: {
      metric: 'hybrid_roster_non_q1_count',
      value: ['q2', 'q3', 'q4'].reduce((sum, quadrant) => sum + q2q4[quadrant].length, 0),
    },
    cover_q1_count: {
      metric: 'hybrid_roster_q1_count',
      value: q1Codes.length,
    },
  }
  for (const key of ['cover_kicker', 'cover_non_q1_count', 'cover_q1_count']) {
    exactKeys(authority.copy_bindings[key], ['metric', 'value'], `authority.copy_bindings.${key}`)
    if (!isDeepStrictEqual(authority.copy_bindings[key], expectedCopyBindings[key])) {
      fail(`${key} 數字 binding 不是 current source exact projection：actual=${JSON.stringify(authority.copy_bindings[key])} expected=${JSON.stringify(expectedCopyBindings[key])}`)
    }
  }

  const expectedRoster = { q1: q1Codes, ...q2q4 }
  const allCodes = QUADRANTS.flatMap((quadrant) => expectedRoster[quadrant])
  if (new Set(allCodes).size !== allCodes.length) fail('hybrid 四格之間出現重複代號')
  const projectedRoster = cardRoster(cardData)
  if (!isDeepStrictEqual(projectedRoster, expectedRoster)) {
    fail(`card ranking 不是 hybrid roster exact projection：card=${JSON.stringify(projectedRoster)} expected=${JSON.stringify(expectedRoster)}`)
  }
  const matrixCodes = (cardData.matrix ?? []).map((row) => String(row.code))
  const rankingCodes = QUADRANTS.flatMap((quadrant) => expectedRoster[quadrant])
  if (!isDeepStrictEqual(matrixCodes, rankingCodes)) fail('card matrix 與 hybrid ranking 不同源同序')
  const expectedEmpty = QUADRANTS
    .filter((quadrant) => expectedRoster[quadrant].length === 0)
    .map((quadrant) => Number(quadrant.slice(1)))
  if (!isDeepStrictEqual(cardData.empty_quadrants ?? [], expectedEmpty)) fail('card empty_quadrants 與 hybrid roster 不一致')

  const generated = cardData.generated_from ?? {}
  for (const [key, expected] of [
    ['market-pack.json', marketPackSha],
    [q1SourceKey, q1SourceSha],
    [path.basename(authority.q1.policy_ref.path), authority.q1.policy_ref.sha256],
    ['selection-finalization.json', authority.q2_q4.finalization_ref.sha256],
  ]) {
    if (generated[key] !== expected) fail(`card-data.generated_from 沒有 pin current ${key}`)
  }
  if (q1Mode === 'process_settlement' && Object.hasOwn(generated, 'research-mainline-shadow-issuance.json')) {
    fail('card-data.generated_from 不得在無 issuance 的 process terminal 週宣稱 pin 了 research-mainline-shadow-issuance.json')
  }
  return {
    contract_version: authority.contract_version,
    roster: expectedRoster,
    ranking_codes: rankingCodes,
    q1_stock_ids: q1Codes,
    q1_cash_slots: authority.q1.cash_slots,
    copy_bindings: authority.copy_bindings,
    candidate_universe_ref: candidateUniverse.ref,
    candidate_universe_deep_dive_count: candidateUniverse.deep_dive_count,
    q1_authority: q1Mode,
    issuance,
    process_settlement: processSettlement,
    policy,
  }
}
