#!/usr/bin/env node
// Record a missed deadline, never manufacture a retrospective STOCK/CASH call.
import fs from 'node:fs'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import {
  CANONICAL_RESEARCH_MAINLINE_INDEX,
  RESEARCH_MAINLINE_SETTLEMENT_CONTRACT, RESEARCH_MAINLINE_STRATEGY_ID,
  RESEARCH_MAINLINE_POLICY_CONTRACT_V2,
  RESEARCH_MAINLINE_POLICY_CONTRACT_V3,
  normalizeResearchMainlineEpisode, researchMainlineWeekday,
  parseResearchMainlineTradingCalendar, resolveResearchMainlineExecutionWindow,
  validateResearchMainlineIndex,
  validateResearchMainlineSettlement,
} from './lib/research-mainline-strategy.mjs'
import { expectedResearchMainlinePolicyEntry, loadResearchMainlinePolicyLineage } from './lib/research-mainline-lineage.mjs'

const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const bytes = value => Buffer.from(`${JSON.stringify(value, null, 2)}\n`)
function contained(root, relative) {
  const resolved = path.resolve(root, relative)
  if (!resolved.startsWith(`${root}${path.sep}`)) throw new Error('path escapes root')
  let current = root
  for (const part of path.relative(root, resolved).split(path.sep)) {
    current = path.join(current, part)
    if (fs.existsSync(current) && fs.lstatSync(current).isSymbolicLink()) throw new Error(`symlink rejected: ${relative}`)
  }
  return resolved
}
export function recordMissedIssuance({ podcastDir, episode: input, reason, now = new Date(), write = false }) {
  const root = fs.realpathSync(podcastDir)
  const episode = normalizeResearchMainlineEpisode(input, 'episode')
  if (typeof reason !== 'string' || !reason.trim()) throw new Error('reason required')
  const timestamp = new Date(now)
  if (!Number.isFinite(timestamp.getTime())) throw new Error('invalid now')
  const registryPath = contained(root, 'episode-registry.json')
  const registryRaw = fs.readFileSync(registryPath)
  const row = JSON.parse(registryRaw).episodes?.[episode]
  if (!row || row.slot_type !== 'fri' || researchMainlineWeekday(row.air_date) !== 'Fri') throw new Error('registered Friday required')
  const cutoff = new Date(`${row.air_date}T23:59:59.999+08:00`)
  if (timestamp <= cutoff) throw new Error('deadline not passed; cannot declare MISSED_ISSUANCE')
  const issuancePath = contained(root, `${episode}/research-mainline-shadow-issuance.json`)
  const settlementPath = contained(root, `${episode}/research-mainline-shadow-settlement.json`)
  const indexPath = contained(root, CANONICAL_RESEARCH_MAINLINE_INDEX)
  const indexRaw = fs.readFileSync(indexPath)
  const index = validateResearchMainlineIndex(JSON.parse(indexRaw))
  // active policy 可換版（v2 起首個交易日開盤）；週次序號仍從 lineage 根部的 v1 起算，不因換版重置。
  let lineage
  try {
    lineage = loadResearchMainlinePolicyLineage({ podcastDir: root, activeRef: index.active_policy_ref })
  } catch (error) { throw new Error(`active policy mismatch: ${error.message}`) }
  const policyPath = contained(root, index.active_policy_ref.path)
  const policyRaw = fs.readFileSync(policyPath)
  if (index.active_policy_ref.sha256 !== hash(policyRaw) || index.active_policy_ref.version !== lineage[0].policy.policy_version) throw new Error('active policy mismatch')
  const policy = lineage.at(-1).policy
  if (index.entries.some(entry => entry.episode === episode) || fs.existsSync(issuancePath) || fs.existsSync(settlementPath)) throw new Error('episode already has authority; refusing overwrite')
  const weekly = index.entries.filter(entry => entry.cohort_kind === 'WEEKLY')
  const sequence = weekly.length + 1
  const expected = new Date(`${policy.effective_from.selection_date}T00:00:00Z`)
  expected.setUTCDate(expected.getUTCDate() + 7 * (sequence - 1))
  if (row.air_date !== expected.toISOString().slice(0, 10) || Number(episode.slice(2)) < Number(policy.effective_from.episode.slice(2))) throw new Error('non-consecutive selection date/episode')
  // A holiday-blocked v2 week is not automatically a procedural miss. Only
  // record MISSED when the official calendar proves this cohort had a valid
  // entry/Friday-exit window; otherwise ask for the owner's calendar ruling.
  const effective = expectedResearchMainlinePolicyEntry(lineage, { episode, selection_date: row.air_date })
  let calendarPath = null
  let calendarRaw = null
  if ([RESEARCH_MAINLINE_POLICY_CONTRACT_V2, RESEARCH_MAINLINE_POLICY_CONTRACT_V3].includes(effective.policy.contract_version)) {
    calendarPath = contained(root, `${episode}/research-mainline-trading-calendar-${row.air_date}.json`)
    try { calendarRaw = fs.readFileSync(calendarPath) }
    catch (error) { throw new Error(`v2 official calendar required before MISSED_ISSUANCE: ${error.message}`) }
    const calendar = parseResearchMainlineTradingCalendar(calendarRaw)
    resolveResearchMainlineExecutionWindow({ selectionDate: row.air_date,
      entryTiming: 'FIRST_TRADING_DAY_OPEN', exitRule: effective.policy.calendar_contract.exit_rule, calendar })
  }
  const settlement = validateResearchMainlineSettlement({
    contract_version: RESEARCH_MAINLINE_SETTLEMENT_CONTRACT,
    strategy_id: RESEARCH_MAINLINE_STRATEGY_ID, episode, cohort_kind: 'WEEKLY', sequence,
    settled_at: timestamp.toISOString(), issuance_ref: null, price_evidence_ref: null,
    status: 'MISSED_ISSUANCE', window: null, results: [], reason: reason.trim(), source_refs: [],
  })
  const raw = bytes(settlement)
  const ref = { path: `${episode}/research-mainline-shadow-settlement.json`, sha256: hash(raw) }
  const updated = structuredClone(index)
  updated.entries.push({ episode, cohort_kind: 'WEEKLY', sequence, selection_date: row.air_date, issuance_ref: null, settlement_ref: ref })
  validateResearchMainlineIndex(updated)
  if (write) {
    const lock = contained(root, 'data/strategy-evaluation/.process-settlement-lock')
    fs.mkdirSync(lock) // No timeout-based lock stealing.
    const temporary = `${indexPath}.${randomUUID()}.tmp`
    try {
      if (fs.existsSync(issuancePath) || fs.existsSync(settlementPath)
        || !fs.readFileSync(indexPath).equals(indexRaw)
        || !fs.readFileSync(policyPath).equals(policyRaw)
        || (calendarPath && !fs.readFileSync(calendarPath).equals(calendarRaw))
        || !fs.readFileSync(registryPath).equals(registryRaw)) throw new Error('authority changed during prepare')
      fs.writeFileSync(settlementPath, raw, { flag: 'wx' })
      fs.writeFileSync(temporary, bytes(updated), { flag: 'wx' })
      if (!fs.readFileSync(indexPath).equals(indexRaw)) throw new Error('stale index; settlement retained for recovery')
      fs.renameSync(temporary, indexPath)
    } finally {
      if (fs.existsSync(temporary)) fs.unlinkSync(temporary)
      fs.rmdirSync(lock)
    }
  }
  return { episode, status: settlement.status, settlement_ref: ref, settlement, written: write }
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [episode, ...args] = process.argv.slice(2)
  const reasonIndex = args.indexOf('--reason')
  try {
    if (!episode || reasonIndex < 0 || !args[reasonIndex + 1] || args.some((arg, i) => i !== reasonIndex + 1 && !['--reason', '--write'].includes(arg))) throw new Error('Usage: node tools/record-research-mainline-missed.mjs ep<N> --reason "reason" [--write]')
    console.log(JSON.stringify(recordMissedIssuance({ podcastDir: path.resolve(import.meta.dirname, '..'), episode, reason: args[reasonIndex + 1], write: args.includes('--write') }), null, 2))
  } catch (error) { console.error(`BLOCK: ${error.message}`); process.exitCode = 1 }
}
