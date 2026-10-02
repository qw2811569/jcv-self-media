// 研究主線 policy 版本鏈與 v2 交易日曆的唯一讀檔入口。
// active policy 可以換版，但鏈尾必須回到原 v1 BASE bytes；每一集只能用「當時生效」的那一版。
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'

import {
  CANONICAL_RESEARCH_MAINLINE_POLICY,
  RESEARCH_MAINLINE_ISSUANCE_CONTRACT_V2,
  RESEARCH_MAINLINE_ISSUANCE_CONTRACT_V3,
  RESEARCH_MAINLINE_POLICY_PATH_PATTERN,
  ResearchMainlineStrategyError,
  normalizeResearchMainlineEpisode,
  parseResearchMainlineTradingCalendar,
  validateResearchMainlineAmendmentAuthority,
  validateResearchMainlinePolicy,
} from './research-mainline-strategy.mjs'

const MAX_LINEAGE_DEPTH = 32
const SHA256 = /^[a-f0-9]{64}$/u

function fail(message) {
  throw new ResearchMainlineStrategyError(message)
}

const sha256 = (raw) => createHash('sha256').update(raw).digest('hex')
const episodeNo = (value) => Number(normalizeResearchMainlineEpisode(value).slice(2))

function readContained(podcastDir, rel, label) {
  if (typeof rel !== 'string' || !rel.trim() || path.isAbsolute(rel) || rel.includes('\\') || rel.split('/').includes('..')) {
    fail(`${label} 必須是 podcast-relative POSIX path`)
  }
  const root = path.resolve(podcastDir)
  const target = path.resolve(root, rel)
  if (!fs.existsSync(target) || !fs.statSync(target).isFile()) fail(`${label} 找不到檔案：${rel}`)
  const realRoot = fs.realpathSync(root)
  const physical = path.relative(realRoot, fs.realpathSync(target))
  if (physical === '..' || physical.startsWith(`..${path.sep}`) || path.isAbsolute(physical)) {
    fail(`${label} symlink 逃出 podcast root：${rel}`)
  }
  return fs.readFileSync(target)
}

function readPinned(podcastDir, ref, label) {
  if (!ref || typeof ref !== 'object' || !SHA256.test(String(ref.sha256 ?? ''))) fail(`${label} 缺 sha256`)
  const raw = readContained(podcastDir, ref.path, `${label}.path`)
  if (sha256(raw) !== ref.sha256) fail(`${label}.sha256 與 current bytes 不一致：${ref.path}`)
  try {
    return { raw, value: JSON.parse(raw.toString('utf8')) }
  } catch (error) {
    fail(`${label} 不是合法 JSON：${error.message}`)
  }
}

// 回傳 newest → root。root 必須是 canonical v1 BASE；AMENDMENT 必須有已驗授權且實際改動欄位與授權相符。
export function loadResearchMainlinePolicyLineage({ podcastDir, activeRef }) {
  if (!activeRef || typeof activeRef !== 'object') fail('active_policy_ref 缺件')
  if (!RESEARCH_MAINLINE_POLICY_PATH_PATTERN.test(String(activeRef.path ?? ''))) {
    fail(`active_policy_ref.path 必須是 data/strategy-evaluation/research-mainline-shadow-policy-v<N>.json：${activeRef.path}`)
  }
  const lineage = []
  const seen = new Set()
  let ref = activeRef
  while (ref) {
    if (lineage.length >= MAX_LINEAGE_DEPTH) fail('research-mainline policy lineage 過深')
    if (seen.has(ref.path)) fail(`research-mainline policy lineage cycle：${ref.path}`)
    seen.add(ref.path)
    if (!RESEARCH_MAINLINE_POLICY_PATH_PATTERN.test(String(ref.path ?? ''))) fail(`policy ref path 不合法：${ref.path}`)
    const loaded = readPinned(podcastDir, ref, `policy ${ref.path}`)
    const policy = validateResearchMainlinePolicy(loaded.value)
    if (policy.policy_version !== ref.version) fail(`policy ${ref.path} version 與 ref 不一致`)
    lineage.push({ ref: { path: ref.path, version: ref.version, sha256: ref.sha256 }, policy, authority: null })
    if (policy.revision.kind === 'BASE') {
      if (ref.path !== CANONICAL_RESEARCH_MAINLINE_POLICY) fail(`lineage root 必須是 ${CANONICAL_RESEARCH_MAINLINE_POLICY}`)
      break
    }
    ref = policy.revision.parent_policy_ref
  }
  if (lineage.at(-1)?.policy.revision.kind !== 'BASE') fail('research-mainline policy lineage 沒有回到 BASE')
  for (let index = 0; index < lineage.length - 1; index += 1) {
    const child = lineage[index].policy
    const parent = lineage[index + 1].policy
    if (
      episodeNo(child.effective_from.episode) <= episodeNo(parent.effective_from.episode)
      || child.effective_from.selection_date <= parent.effective_from.selection_date
    ) fail(`policy ${child.policy_version} effective_from 必須嚴格晚於 parent ${parent.policy_version}`)
    if (child.revision.kind === 'AMENDMENT') {
      const authorityRef = child.revision.authority_ref
      const authority = readPinned(podcastDir, authorityRef, `${child.policy_version} amendment authority`).value
      lineage[index].authority = validateResearchMainlineAmendmentAuthority(authority, { policy: child, parent })
    }
  }
  return lineage
}

// 每一集只能用 selection 當時生效的那一版：最新一版中 effective_from 不晚於該集者。
export function expectedResearchMainlinePolicyEntry(lineage, { episode, selection_date: selectionDate }) {
  const number = episodeNo(episode)
  const entry = lineage.find(({ policy }) => (
    episodeNo(policy.effective_from.episode) <= number
    && policy.effective_from.selection_date <= selectionDate
  ))
  if (!entry) fail(`${episode} ${selectionDate} 早於所有 research-mainline policy 的 effective_from`)
  return entry
}

export function assertResearchMainlinePolicyRefIsEffective(lineage, { episode, selection_date: selectionDate, policyRef, label }) {
  const expected = expectedResearchMainlinePolicyEntry(lineage, { episode, selection_date: selectionDate })
  if (!isDeepStrictEqual(policyRef, expected.ref)) {
    fail(`${label} 必須是 ${episode}（${selectionDate}）當時生效的 ${expected.ref.version}：${expected.ref.path}`)
  }
  return expected
}

// v1 issuance 回 null（週一不靠日曆）；v2 issuance 讀它自己釘住的 CALENDAR bytes。
export function loadResearchMainlineCalendarForIssuance({ podcastDir, issuance }) {
  if (![RESEARCH_MAINLINE_ISSUANCE_CONTRACT_V2, RESEARCH_MAINLINE_ISSUANCE_CONTRACT_V3].includes(issuance?.contract_version)) return null
  const refs = (Array.isArray(issuance.source_refs) ? issuance.source_refs : []).filter((ref) => ref?.role === 'CALENDAR')
  if (refs.length !== 1) fail('v2 issuance.source_refs 必須精確有 1 筆 CALENDAR')
  if (!SHA256.test(String(refs[0].sha256 ?? ''))) fail('v2 issuance CALENDAR 缺 sha256')
  const raw = readContained(podcastDir, refs[0].path, 'v2 issuance CALENDAR')
  if (sha256(raw) !== refs[0].sha256) fail(`v2 issuance CALENDAR sha256 與 current bytes 不一致：${refs[0].path}`)
  return parseResearchMainlineTradingCalendar(raw)
}
