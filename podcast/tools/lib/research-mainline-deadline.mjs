// The decision lane owns STOCK/CASH before the Friday cutoff. After that
// cutoff, MISSED is an auditable process fact, not a retrospective stock call.
import { inspectResearchMainlinePreflight } from './research-mainline-preflight.mjs'
import { recordMissedIssuance } from '../record-research-mainline-missed.mjs'
import { setTimeout as delay } from 'node:timers/promises'

export async function reconcileResearchMainlineDeadline({ podcastDir, now = new Date(),
  inspect = inspectResearchMainlinePreflight, record = recordMissedIssuance, pause = delay } = {}) {
  const before = inspect({ podcastDir, now })
  if (before.status !== 'MISSED_RECORDING_REQUIRED') return before
  const reason = '選股日截止前沒有正式發行紀錄；截止後依已驗官方交易日曆與 index 登記漏發，並非事前 CASH。'
  const args = { podcastDir, episode: before.episode, reason, now }
  try {
    record({ ...args, write: false })
    const receipt = record({ ...args, write: true })
    // The old episode's settlement must be verified independently of the
    // next-Friday lookahead. Otherwise a valid append can be misreported as
    // failed solely because tomorrow's exact episode is still missing.
    const after = inspect({ podcastDir, now, lookahead: false })
    if (after.status !== 'TERMINAL_VERIFIED' || after.settlement_status !== 'MISSED_ISSUANCE') {
      return { status: 'INPUT_BLOCKED', episode: before.episode,
        error: `漏發已寫入但完整複驗未過：${after.status} ${after.error ?? ''}`,
        next_action: 'Code 查正式 index、settlement 與 checker；不可重寫或補造 STOCK／CASH。' }
    }
    const current = inspect({ podcastDir, now })
    return { ...current, auto_recorded: true, prior_settlement_verified: true,
      settlement_ref: receipt.settlement_ref }
  } catch (error) {
    // Another authorized writer may have won the append-once race. Recheck
    // canonical state, but never overwrite either side of that race. Its
    // critical section is short; a bounded wait avoids a false failure alert.
    for (let attempt = 0; attempt < (error.code === 'EEXIST' ? 20 : 1); attempt += 1) {
      if (error.code === 'EEXIST') await pause(100)
      const after = inspect({ podcastDir, now, lookahead: false })
      if (after.status === 'TERMINAL_VERIFIED' && after.settlement_status === 'MISSED_ISSUANCE') {
        return { ...inspect({ podcastDir, now }), prior_settlement_verified: true }
      }
      if (after.status === 'ISSUED_VERIFIED') return after
    }
    return { status: 'INPUT_BLOCKED', episode: before.episode,
      error: `截止後漏發登記未完成：${error.message}`,
      next_action: 'Code 核對官方日曆、四週回顧、index 與已有發行紀錄；不可將錯誤改填主動 CASH。' }
  }
}
