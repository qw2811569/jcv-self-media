import fs from 'node:fs'
import path from 'node:path'

export const CORRECTION_DISPLAY_DECISIONS_FILE = 'correction-display-decisions.json'

function requiredText(value, field) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`${field} 不得為空字串`)
  }
  return value.trim()
}

function requiredIsoDate(value, field) {
  const date = requiredText(value, field)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`${field} 必須是 YYYY-MM-DD`)
  const parsed = new Date(`${date}T12:00:00Z`)
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    throw new Error(`${field} 不是合法日期：${date}`)
  }
  return date
}

export function resolveCorrectionDisplay({ artifactDir, episodeLabel, corrections }) {
  if (!Array.isArray(corrections)) throw new Error('disclosure.corrections 必須是 array')

  const correctionById = new Map()
  for (const [index, correction] of corrections.entries()) {
    const eventId = requiredText(correction?.event_id, `disclosure.corrections[${index}].event_id`)
    requiredText(correction?.text, `disclosure.corrections[${index}].text`)
    if (correctionById.has(eventId)) throw new Error(`disclosure.corrections event_id 重複：${eventId}`)
    correctionById.set(eventId, correction)
  }

  const recordPath = path.join(artifactDir, CORRECTION_DISPLAY_DECISIONS_FILE)
  if (!fs.existsSync(recordPath)) {
    return { visibleCorrections: corrections, suppressedCorrections: [], recordPath: null }
  }

  let record
  try {
    record = JSON.parse(fs.readFileSync(recordPath, 'utf8'))
  } catch (error) {
    throw new Error(`${CORRECTION_DISPLAY_DECISIONS_FILE} 無法解析：${error.message}`)
  }
  if (!record || Array.isArray(record) || typeof record !== 'object') {
    throw new Error(`${CORRECTION_DISPLAY_DECISIONS_FILE} root 必須是 object`)
  }
  if (record.schema_version !== 'correction-display-decisions/v1') {
    throw new Error(`${CORRECTION_DISPLAY_DECISIONS_FILE} schema_version 必須是 correction-display-decisions/v1`)
  }
  if (requiredText(record.episode, 'correction-display-decisions.episode') !== episodeLabel) {
    throw new Error(`correction-display-decisions.episode 必須是 ${episodeLabel}`)
  }
  if (!Array.isArray(record.suppressed_corrections)) {
    throw new Error('correction-display-decisions.suppressed_corrections 必須是 array')
  }

  const suppressedCorrections = record.suppressed_corrections.map((item, index) => {
    const prefix = `correction-display-decisions.suppressed_corrections[${index}]`
    const eventId = requiredText(item?.event_id, `${prefix}.event_id`)
    const decidedBy = requiredText(item?.decided_by, `${prefix}.decided_by`)
    const decidedOn = requiredIsoDate(item?.decided_on, `${prefix}.decided_on`)
    const reason = requiredText(item?.reason, `${prefix}.reason`)
    if (!correctionById.has(eventId)) {
      throw new Error(`${prefix}.event_id 找不到本集 disclosure correction：${eventId}`)
    }
    return {
      event_id: eventId,
      decided_by: decidedBy,
      decided_on: decidedOn,
      reason,
    }
  })

  const suppressedIds = new Set(suppressedCorrections.map((item) => item.event_id))
  if (suppressedIds.size !== suppressedCorrections.length) {
    throw new Error('correction-display-decisions.suppressed_corrections event_id 重複')
  }
  return {
    visibleCorrections: corrections.filter((correction) => !suppressedIds.has(correction.event_id)),
    suppressedCorrections,
    recordPath,
  }
}

export function correctionSuppressionNotice(suppressedCorrections) {
  if (!suppressedCorrections.length) return ''
  const named = suppressedCorrections
    .map((item) => `${item.event_id} — ${item.decided_by}`)
    .join('；')
  return `本集有 ${suppressedCorrections.length} 筆更正被抑制：${named}`
}
