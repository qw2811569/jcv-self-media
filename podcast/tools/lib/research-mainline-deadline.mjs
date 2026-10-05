// The decision lane owns STOCK/CASH before the Friday cutoff. After that
// cutoff, MISSED is an auditable process fact, not a retrospective stock call.
import { inspectResearchMainlinePreflight } from './research-mainline-preflight.mjs'
import { recordMissedIssuance } from '../record-research-mainline-missed.mjs'
import { setTimeout as delay } from 'node:timers/promises'

// Where the writer stood at the deadline, as recorded; unknown stays unknown.
function writerStopReason(before) {
  if (before.writer_state === 'MISSING') return '截止時沒有研究主線 writer state；是否曾啟動與實際停點無法由此確認。'
  if (before.writer_state === 'UNREADABLE') return `截止時 writer state 無法判讀：${before.writer_error}。`
  if (before.writer_state !== 'PRESENT') return '截止時 writer 停點未知（預檢沒有提供 writer state）。'
  if (!before.writer_status) return '截止時 writer state 存在，但沒有記錄停點狀態。'
  const at = `${before.writer_status}${before.writer_stage ? `/${before.writer_stage}` : ''}`
  if (before.writer_status === 'DECISION_DISPUTED') {
    return `截止時 writer 停在 ${at}：雙方具名分歧、未雙簽同一提案，不是忘記選股。`
  }
  const detail = typeof before.writer_next_action === 'string' && before.writer_next_action
    ? `（${before.writer_next_action.slice(0, 300)}）` : ''
  return `截止時 writer 停在 ${at}${detail}。`
}

export async function reconcileResearchMainlineDeadline({ podcastDir, now = new Date(),
  inspect = inspectResearchMainlinePreflight, record = recordMissedIssuance, pause = delay } = {}) {
  const before = inspect({ podcastDir, now })
  if (before.status !== 'MISSED_RECORDING_REQUIRED') return before
  const reason = '選股日截止前沒有正式發行紀錄；截止後依已驗官方交易日曆與 index 登記漏發，並非事前 CASH。'
    + writerStopReason(before)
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
