import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import {
  RESEARCH_MAINLINE_ISSUANCE_BASENAME,
  validateResearchMainlineSettlement,
} from './research-mainline-strategy.mjs'
import { FRIDAY_PROCESS_TERMINAL_STATUSES } from './research-mainline-statuses.mjs'

// 無 issuance 的 Q1 只有這三個合法 terminal；CLOSED_CASH 是有 issuance 的主動決策，不在內。
export { FRIDAY_PROCESS_TERMINAL_STATUSES } from './research-mainline-statuses.mjs'

const SHA256 = /^[a-f0-9]{64}$/u
const fileSha256 = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex')

// index 一集只能有一筆登記；重複登記會讓「哪一筆是 active」變成挑的，不是讀的。
export function resolveResearchMainlineEntry({ episode, index }) {
  const wanted = String(episode).toLowerCase()
  const rows = (index?.entries ?? []).filter((entry) => entry?.episode === wanted)
  if (rows.length > 1) throw new Error(`research-mainline index ${wanted} 重複登記 ${rows.length} 筆，不得挑一筆當授權`)
  return rows[0] ?? null
}

// 漏發週的唯一授權來源：canonical index 登記的 settlement 檔本身。
// bytes、schema、episode、sequence、cohort 全部在這裡實讀實比，card-data 的自宣 ref 不進來。
export function loadVerifiedProcessTerminal({ podcastDir, episode, entry }) {
  const wanted = String(episode).toLowerCase()
  if (!entry) throw new Error(`${wanted} 未登記於 research-mainline index：未登記不是已驗證漏發`)
  if (entry.episode !== wanted) throw new Error(`index entry episode=${entry.episode} 不是 ${wanted}`)
  if (entry.issuance_ref !== null) throw new Error(`${wanted} index 已登記 issuance，不得走 process terminal 分支`)
  const ref = entry.settlement_ref
  if (!ref || typeof ref !== 'object' || Array.isArray(ref)) {
    throw new Error(`${wanted} index settlement_ref 缺件：null issuance 沒有 settlement 就是未驗證漏發`)
  }
  const keys = Object.keys(ref).sort().join(',')
  if (keys !== 'path,sha256') throw new Error(`${wanted} index settlement_ref closed schema 不符：actual=${keys}`)
  if (typeof ref.path !== 'string' || !ref.path || path.isAbsolute(ref.path) || ref.path.includes('\\')) {
    throw new Error(`${wanted} settlement_ref.path 必須是 podcast-relative POSIX path`)
  }
  if (!ref.path.startsWith(`${wanted}/`)) throw new Error(`${wanted} settlement_ref.path 必須位於 ${wanted}/：${ref.path}`)
  const root = path.resolve(podcastDir)
  const target = path.resolve(root, ref.path)
  const rel = path.relative(root, target)
  if (rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
    throw new Error(`${wanted} settlement_ref.path 逃出 podcast root`)
  }
  if (!fs.existsSync(target) || !fs.statSync(target).isFile()) throw new Error(`${wanted} settlement_ref.path 不存在：${ref.path}`)
  if (!SHA256.test(String(ref.sha256 ?? '')) || fileSha256(target) !== ref.sha256) {
    throw new Error(`${wanted} settlement_ref.sha256 與 current bytes 不一致`)
  }
  const settlement = validateResearchMainlineSettlement(JSON.parse(fs.readFileSync(target, 'utf8')))
  assertProcessTerminalSettlement({ episode: wanted, settlement })
  if (Number(wanted.slice(2)) >= 58) {
    const registryPath = path.join(root, 'episode-registry.json')
    if (!fs.existsSync(registryPath)) throw new Error(`${wanted} 缺 episode-registry.json；不能驗證漏發截止`)
    const airDate = JSON.parse(fs.readFileSync(registryPath, 'utf8'))?.episodes?.[wanted]?.air_date
    const selectionDate = entry.selection_date
    const cutoff = Date.parse(`${selectionDate}T23:59:59.999+08:00`)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(selectionDate ?? '') || !Number.isFinite(cutoff)) {
      throw new Error(`${wanted} 缺合法 index selection_date；不能驗證漏發截止`)
    }
    if (airDate !== selectionDate || new Date(`${selectionDate}T00:00:00Z`).getUTCDay() !== 5) {
      throw new Error(`${wanted} registry air_date 與 index selection_date／星期五不一致；不能移動漏發截止`)
    }
    if (settlement.status !== 'MISSED_ISSUANCE') {
      throw new Error(`${wanted} 無 issuance 的 ${settlement.status} 尚無具來源證據的 writer`)
    }
    const settledAt = Date.parse(settlement.settled_at)
    if (Date.now() <= cutoff || !Number.isFinite(settledAt) || settledAt <= cutoff || settledAt > Date.now()) {
      throw new Error(`${wanted} MISSED_ISSUANCE 未到當集截止或 settled_at 倒填，不得解鎖卡片`)
    }
  }
  if (settlement.cohort_kind !== entry.cohort_kind || settlement.sequence !== entry.sequence) {
    throw new Error(`index ${wanted} sequence/cohort 與 settlement 不一致：index=${entry.cohort_kind}#${entry.sequence} settlement=${settlement.cohort_kind}#${settlement.sequence}`)
  }
  const issuancePath = path.join(root, wanted, RESEARCH_MAINLINE_ISSUANCE_BASENAME)
  if (fs.existsSync(issuancePath)) throw new Error(`${wanted} 已有 ${RESEARCH_MAINLINE_ISSUANCE_BASENAME}，不得登記成 ${settlement.status}`)
  return { ref: { path: ref.path, sha256: ref.sha256 }, settlement }
}

function assertProcessTerminalSettlement({ episode, settlement }) {
  const wanted = String(episode).toLowerCase()
  if (String(settlement?.episode ?? '').toLowerCase() !== wanted) {
    throw new Error(`settlement.episode=${settlement?.episode ?? '(missing)'} 不是 ${wanted}`)
  }
  if (settlement.issuance_ref !== null) throw new Error(`${wanted} process terminal settlement.issuance_ref 必須是 null`)
  if (!FRIDAY_PROCESS_TERMINAL_STATUSES.includes(settlement.status)) {
    throw new Error(`${wanted} settlement.status=${settlement.status ?? '(missing)'} 不是 process terminal；CLOSED_CASH 是有 issuance 的主動決策，不得當漏發`)
  }
  if (settlement.cohort_kind !== 'WEEKLY') throw new Error(`${wanted} process terminal 只能是 WEEKLY cohort`)
}

// Missing research issuance must never reactivate the retired scanner Q1 lane.
export function requireFridayResearchAuthority({
  episode,
  policy,
  activeResearchEntry,
  verifiedProcessSettlement = null,
}) {
  const number = Number(String(episode).replace(/^ep/i, ''))
  // EP52 is the existing research-first cutover, not a new strategy revision.
  const effective = Number(String(policy?.effective_from?.episode ?? 'ep52').replace(/^ep/i, ''))
  if (!Number.isInteger(number) || !Number.isInteger(effective)) {
    throw new Error('研究選股契約集號無效，不能退回舊 Q1')
  }
  if (activeResearchEntry?.issuance_ref) {
    return { mode: 'issuance', status: null, settlement: null, ref: activeResearchEntry.issuance_ref }
  }
  // 唯一的例外：caller 已從 index 實讀、bytes 已驗的 process terminal（漏發／作廢），Q1 只能投影成空格。
  if (number >= effective && verifiedProcessSettlement) {
    assertProcessTerminalSettlement({ episode, settlement: verifiedProcessSettlement.settlement })
    return {
      mode: 'process_settlement',
      status: verifiedProcessSettlement.settlement.status,
      settlement: verifiedProcessSettlement.settlement,
      ref: verifiedProcessSettlement.ref ?? null,
    }
  }
  if (number >= effective) {
    throw new Error(`${episode} 缺正式 research-mainline issuance：未發行不等於已驗證空手，禁止退回 scanner Q1`)
  }
  return { mode: 'legacy', status: null, settlement: null, ref: null }
}
