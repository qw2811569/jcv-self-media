// Read-only early warning for Friday's separate research-mainline decision.
// The manuscript and card workers do not create this STOCK/CASH issuance.
import fs from 'node:fs'
import path from 'node:path'
import { checkResearchMainlineStrategyState } from '../check-research-mainline-strategy.mjs'
import { inspectResearchMainlineJob, JOB_STATE_CONTRACT } from './research-mainline-job.mjs'
import { validateResearchMainlineIndex } from './research-mainline-strategy.mjs'
import { FRIDAY_PROCESS_TERMINAL_STATUSES } from './friday-selection-authority.mjs'

function taipeiNow(now) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit',
    weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(now).filter(part => part.type !== 'literal').map(part => [part.type, part.value]))
  return { date: `${parts.year}-${parts.month}-${parts.day}`, weekday: parts.weekday,
    minute: Number(parts.hour) * 60 + Number(parts.minute) }
}

function nextWeeklyDate(value) {
  const date = new Date(`${value}T00:00:00Z`)
  if (!Number.isFinite(date.getTime())) throw new Error(`invalid selection date: ${value}`)
  date.setUTCDate(date.getUTCDate() + 7)
  return date.toISOString().slice(0, 10)
}

function nextDate(value) {
  const date = new Date(`${value}T00:00:00Z`)
  if (!Number.isFinite(date.getTime())) throw new Error(`invalid date: ${value}`)
  date.setUTCDate(date.getUTCDate() + 1)
  return date.toISOString().slice(0, 10)
}

// New writer stop statuses must be visible by default. Only these statuses
// have an automatic continuation; an unrecognized stop is not "still due".
const WRITER_AUTO_RETRY_STATUSES = new Set(['MODEL_STAGE_FAILED', 'MODEL_STILL_RUNNING', 'LOCKED', 'READY', 'NOT_DUE', 'ISSUED'])

export function verifiedMainlineForEpisode(mainline, episode) {
  return mainline?.episode === episode && (mainline.status === 'ISSUED_VERIFIED'
    || (mainline.status === 'TERMINAL_VERIFIED'
      && FRIDAY_PROCESS_TERMINAL_STATUSES.includes(mainline.settlement_status)))
}

// One reader for both the daytime notice and the after-deadline diagnosis.
// Only ENOENT means "no state"; anything unreadable says so.
function readWriterState(root, episode) {
  const file = path.join(root, 'data/mainline-jobs', episode, 'state.json')
  let state
  try { state = JSON.parse(fs.readFileSync(file, 'utf8')) }
  catch (error) {
    if (error.code === 'ENOENT') return { kind: 'missing' }
    return { kind: 'invalid', error: `研究主線 writer state 無法讀取：${error.message}` }
  }
  if (!state || state.contract_version !== JOB_STATE_CONTRACT
    || !state.stages || typeof state.stages !== 'object' || Array.isArray(state.stages)) {
    return { kind: 'invalid', error: `研究主線 writer state 契約不合法：${file}` }
  }
  if (state.last_status != null && (typeof state.last_status !== 'string' || !state.last_status)) {
    return { kind: 'invalid', error: `研究主線 writer state last_status 不合法：${file}` }
  }
  return { kind: 'ok', state }
}

// After the Friday deadline nothing retries any more, so every recorded stop
// counts, including the auto-retry ones a daytime notice may skip.
function writerStopAtDeadline(root, episode) {
  const read = readWriterState(root, episode)
  if (read.kind === 'missing') return { writer_state: 'MISSING' }
  if (read.kind === 'invalid') return { writer_state: 'UNREADABLE', writer_error: read.error }
  return { writer_state: 'PRESENT', writer_status: read.state.last_status ?? null,
    writer_stage: read.state.last_stage ?? null, writer_next_action: read.state.last_next_action ?? null }
}

function pausedWriter(root, episode) {
  const read = readWriterState(root, episode)
  if (read.kind === 'missing') return null
  if (read.kind === 'invalid') return { status: 'INPUT_BLOCKED', error: read.error }
  const { state } = read
  if (state.last_status == null) return null
  if (WRITER_AUTO_RETRY_STATUSES.has(state.last_status)) return null
  return { status: 'WRITER_ATTENTION_REQUIRED', writer_status: state.last_status,
    writer_stage: state.last_stage ?? null,
    next_action: state.last_next_action
      ? `研究主線 writer 停在 ${state.last_status}${state.last_stage ? `/${state.last_stage}` : ''}：${state.last_next_action}`
      : `研究主線 writer 停在 ${state.last_status}${state.last_stage ? `/${state.last_stage}` : ''}；Code 應立即檢查 ${episode} 的 state／當輪 log，必要時向本人提出具體裁決，不能等待下一輪自動恢復。` }
}

export function inspectResearchMainlinePreflight({ podcastDir, now = new Date(),
  verify = checkResearchMainlineStrategyState, inspectCalendar = inspectResearchMainlineJob,
  lookahead = true }) {
  const root = path.resolve(podcastDir)
  const local = taipeiNow(now)
  const registry = JSON.parse(fs.readFileSync(path.join(root, 'episode-registry.json'), 'utf8'))
  const episode = registry.active_episode
  const row = registry.episodes?.[episode]
  if (!/^ep[1-9]\d*$/u.test(episode ?? '') || !row) {
    return { status: 'INPUT_BLOCKED', episode: null, error: 'registry 無合法 active_episode' }
  }
  const issuanceDue = local.weekday === 'Fri' && local.minute >= 16 * 60 + 30
  if (issuanceDue && (row.slot_type !== 'fri' || row.air_date !== local.date)) {
    return { status: 'INPUT_BLOCKED', episode, target_date: local.date,
      error: `週五 ${local.date} 已到 16:30，但 registry active=${episode} 的日期／型別仍是 ${row.air_date}/${row.slot_type}；請先核對本日 exact 集號，不得靜默略過研究主線。` }
  }
  let index
  try {
    index = validateResearchMainlineIndex(JSON.parse(fs.readFileSync(path.join(root,
      'data/strategy-evaluation/research-mainline-shadow-index.json'), 'utf8')))
  } catch (error) {
    return { status: 'INPUT_BLOCKED', episode, error: `研究主線 index 無法驗證：${error.message}` }
  }
  const prior = index.entries.filter(entry => entry.cohort_kind === 'WEEKLY')
  const lastSelection = prior.at(-1)?.selection_date
  const expectedNext = lastSelection ? nextWeeklyDate(lastSelection) : null
  // A settled previous Friday is still a valid historical result, but it must
  // not hide that tomorrow's exact episode has not been made active yet.
  // Check this before the current episode's terminal fast path below.
  const nextFridayWindow = (local.weekday === 'Thu' && local.minute >= 19 * 60
      && expectedNext === nextDate(local.date))
    || (local.weekday === 'Fri' && !issuanceDue && expectedNext === local.date)
  if (lookahead && nextFridayWindow && (row.slot_type !== 'fri' || row.air_date !== expectedNext)) {
    const exactExists = Object.values(registry.episodes ?? {}).some(entry =>
      entry?.slot_type === 'fri' && entry.air_date === expectedNext)
    const issue = exactExists ? '該週五集已建但未成為 active_episode' : '該週五集尚未建集'
    return { status: 'INPUT_BLOCKED', episode, target_date: expectedNext,
      error: `${expectedNext}(Fri) 應有正式研究主線，但 registry active=${episode} 的日期／型別仍是 ${row.air_date}/${row.slot_type}；${issue}，週五 writer 將無法取得 exact 集號。`,
      next_action: exactExists
        ? 'Code 核對週五 exact 集的 registry active 切換與集號身分；不得自行重編集號或改寫已凍結原料。'
        : 'Code 核對 post-close 的 ensure-production-episode 與本人是否已決定停播；未有正式例外紀錄前不得自行預建空目錄或替 registry 猜集號。' }
  }
  const overdue = expectedNext && expectedNext < local.date
    ? Object.entries(registry.episodes ?? {}).find(([, entry]) =>
      entry?.slot_type === 'fri' && entry.air_date === expectedNext) ?? []
    : null
  const matching = index.entries.filter(entry => entry.episode === episode)
  const pastFridayDeadline = row.slot_type === 'fri' && row.air_date < local.date
  if (issuanceDue || pastFridayDeadline) {
    if (matching.length > 1) return { status: 'INPUT_BLOCKED', episode, error: '同集研究主線 index 重複登記' }
    if (matching.length === 1) {
      try {
        const checked = verify(root, episode)
        return { status: matching[0].issuance_ref ? 'ISSUED_VERIFIED' : 'TERMINAL_VERIFIED', episode,
          ...(!matching[0].issuance_ref ? { settlement_status: checked?.target_terminal_status ?? null,
            review_required: matching[0].sequence % 4 === 0
              && !index.reviews.some(review => review.end_sequence === matching[0].sequence) } : {}) }
      } catch (error) {
        return { status: 'INPUT_BLOCKED', episode, error: `研究主線登記未通過完整 checker：${error.message}` }
      }
    }
    const issuance = path.join(root, episode, 'research-mainline-shadow-issuance.json')
    if (fs.existsSync(issuance)) return { status: 'INPUT_BLOCKED', episode,
      error: 'issuance 已存在但未登記 index；不得再寫第二份或回頭改檔' }
  }
  const lastSequence = prior.length
  for (let reviewStart = 1; reviewStart + 3 <= lastSequence; reviewStart += 4) {
    const reviewEnd = reviewStart + 3
    const block = prior.filter(entry => entry.sequence >= reviewStart && entry.sequence <= reviewEnd)
    if (block.length !== 4 || block.some(entry => !entry.settlement_ref)) {
      return issuanceDue || pastFridayDeadline
        ? { status: 'INPUT_BLOCKED', episode,
          error: `研究主線第 ${reviewStart}–${reviewEnd} 週尚未全部結算，不能處理第 ${lastSequence + 1} 週發行或漏發。` }
        : { status: 'NOT_DUE', episode }
    }
    const review = index.reviews.find(item => item.start_sequence === reviewStart && item.end_sequence === reviewEnd)
    if (!review) return { status: 'FOUR_WEEK_REVIEW_REQUIRED', episode: issuanceDue || pastFridayDeadline ? episode : null,
      sequence: lastSequence + 1,
      ...(overdue && overdue[0] !== episode ? { overdue_week: { date: expectedNext, episode: overdue[0] ?? null } } : {}),
      next_action: `研究主線第 ${reviewStart}–${reviewEnd} 週已結算，正式回顧未簽；現在由 Codex＋Claude 完成真實雙向互審，不等下週五 16:30 才發現。${overdue && overdue[0] !== episode ? `${expectedNext}(Fri) ${overdue[0] || '未建集'} 也已逾期未登記；先核對休市／停播與正式回顧。` : ''}${pastFridayDeadline ? `簽完才可登記 ${episode} 漏發。` : ''}不可用 MISSED 冒充 CASH。` }
    try { verify(root, prior.at(-1).episode) }
    catch (error) { return { status: 'INPUT_BLOCKED', episode,
      error: `前四週 review 雖登記但未通過完整 checker：${error.message}` } }
  }
  if (overdue && overdue[0] !== episode) {
    return { status: 'INPUT_BLOCKED', episode: overdue[0] ?? null,
      error: overdue[0]
        ? `${expectedNext}(Fri) ${overdue[0]} 逾期仍無研究主線正式登記；先核對日曆與四週回顧，再決定 MISSED 或 VOID，不得靜默跳到下一集。`
        : `${expectedNext}(Fri) 研究主線週次已逾期，但 registry 沒有該週五集；先核對停播／集號／日曆，不得靜默跳週。` }
  }
  if (issuanceDue || pastFridayDeadline) {
    // Use the writer's read-only calendar gate, so preflight cannot instruct a
    // STOCK/CASH issuance or MISSED recording that the writer itself forbids.
    let writer
    try { writer = inspectCalendar({ podcastDir: root, episode, now }) }
    catch (error) { return { status: 'INPUT_BLOCKED', episode,
      error: `研究主線日曆預檢失敗：${error.message}` } }
    const calendarBlock = (writer.blockers ?? []).find(item =>
      item.code === 'CALENDAR_RULING_REQUIRED' || item.code === 'CALENDAR_EVIDENCE_REQUIRED')
    if (calendarBlock) return { status: calendarBlock.code, episode, sequence: lastSequence + 1,
      error: calendarBlock.message,
      next_action: calendarBlock.code === 'CALENDAR_RULING_REQUIRED'
        ? '本人裁決本週休市處理方式；未裁決前不得發 STOCK／CASH、不得登記 MISSED，也不得把空白圖卡稱為完成。'
        : 'Code 補齊並驗證當集 TWSE 原始休市表；不得推定交易日或冒充主動 CASH。' }
  }
  if (pastFridayDeadline) {
    const dispute = pausedWriter(root, episode)
    return { status: 'MISSED_RECORDING_REQUIRED', episode, ...writerStopAtDeadline(root, episode),
      ...(dispute?.writer_status === 'DECISION_DISPUTED'
        ? { next_action: `週五期限已過，依規登記 MISSED_ISSUANCE；但這次是雙方具名分歧，不是忘記選股。${dispute.next_action}；保留 v1／r2 證據，不回填 STOCK／CASH。` }
        : { next_action: '週五事前決策期限已過且未登記；前四週正式回顧已核對，依規登記 MISSED_ISSUANCE，不得回填 STOCK／CASH。' }) }
  }
  if (!issuanceDue) return { status: 'NOT_DUE', episode }
  const paused = pausedWriter(root, episode)
  if (paused) return { episode, ...paused }
  return { status: 'ISSUANCE_REQUIRED', episode, sequence: lastSequence + 1,
    next_action: '研究主線 Codex＋Claude 應在當集台北 23:59:59.999 前完成可驗的 STOCK／CASH 事前決策；稿件與圖卡流程不會代寫。' }
}
