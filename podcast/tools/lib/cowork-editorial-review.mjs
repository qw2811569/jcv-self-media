import crypto from 'node:crypto'

// EP54 起才要求整稿自審（`docs/self-media/podcast/review/cowork-autonomy-2026-09-09.md`）；
// EP53 及以前是舊集，不追溯套用。純函式，不讀 FS 不寫檔，呼叫端自己負責把三份 source 全文
// 讀進來再傳進來。
export const COWORK_SELF_REVIEW_FIRST_EPISODE = 54
export const COWORK_SELF_REVIEW_SCHEMA_VERSION = 'cowork-self-review/1'
export const COWORK_SELF_REVIEW_FENCE_TAG = 'cowork-self-review'

const SOURCE_KEYS = Object.freeze(['research', 'script', 'title'])
const ANSWER_KEYS = Object.freeze(['promise', 'sequence', 'listener', 'delivery'])
const ISO_UTC_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/u

function sha256(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex')
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0
}

function extractFencedBlocks(reviewText, tag) {
  const pattern = new RegExp('```' + tag + '[ \\t]*\\r?\\n([\\s\\S]*?)```', 'gu')
  const blocks = []
  let match = pattern.exec(reviewText)
  while (match) {
    blocks.push(match[1])
    match = pattern.exec(reviewText)
  }
  return blocks
}

function checkSources(review, sources, errors) {
  if (review.sources === null || typeof review.sources !== 'object' || Array.isArray(review.sources)) {
    errors.push('sources 缺物件')
    return
  }
  for (const key of SOURCE_KEYS) {
    const entry = review.sources[key]
    if (entry === null || typeof entry !== 'object' || !isNonEmptyString(entry.sha256)) {
      errors.push(`sources.${key}.sha256 缺值`)
      continue
    }
    const actualText = sources?.[key]
    if (typeof actualText !== 'string') {
      errors.push(`sources.${key} 缺實際文字比對來源（呼叫端未提供完整 UTF8 字串）`)
      continue
    }
    const actualSha = sha256(actualText)
    if (entry.sha256 !== actualSha) {
      errors.push(`sources.${key}.sha256 過時或不符：review=${entry.sha256} actual=${actualSha}`)
    }
  }
}

function checkAnswers(review, sources, errors) {
  if (review.answers === null || typeof review.answers !== 'object' || Array.isArray(review.answers)) {
    errors.push('answers 缺物件')
    return
  }
  const scriptText = typeof sources?.script === 'string' ? sources.script : ''
  for (const key of ANSWER_KEYS) {
    const entry = review.answers[key]
    if (entry === null || typeof entry !== 'object') {
      errors.push(`answers.${key} 缺物件`)
      continue
    }
    if (!isNonEmptyString(entry.answer)) errors.push(`answers.${key}.answer 缺非空短答案`)
    if (!isNonEmptyString(entry.anchor)) {
      errors.push(`answers.${key}.anchor 缺值`)
    } else if (!scriptText.includes(entry.anchor)) {
      errors.push(`answers.${key}.anchor 在稿中找不到這段原文，可能是編造或已過期`)
    }
  }
}

function checkLessons(review, errors) {
  if (review.lessons === null || typeof review.lessons !== 'object' || Array.isArray(review.lessons)) {
    errors.push('lessons 缺物件')
    return
  }
  if (!Array.isArray(review.lessons.applied)) {
    errors.push('lessons.applied 需為陣列（可為空陣列）')
  } else {
    review.lessons.applied.forEach((item, index) => {
      if (item === null || typeof item !== 'object') {
        errors.push(`lessons.applied[${index}] 缺物件`)
        return
      }
      if (!isNonEmptyString(item.case_id)) errors.push(`lessons.applied[${index}].case_id 缺值`)
      if (!isNonEmptyString(item.change)) errors.push(`lessons.applied[${index}].change 缺值`)
      if (!isNonEmptyString(item.evidence)) errors.push(`lessons.applied[${index}].evidence 缺值`)
    })
  }
  if (!isNonEmptyString(review.lessons.next_check)) {
    errors.push('lessons.next_check 缺非空值（空 applied 合法，但要在這裡講未採用原因或下次驗法）')
  }
}

function checkReviewedAt(review, now, errors) {
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime()
  if (!Number.isFinite(nowMs)) {
    errors.push('now 不是合法日期')
    return
  }
  if (!isNonEmptyString(review.reviewed_at) || !ISO_UTC_PATTERN.test(review.reviewed_at)) {
    errors.push('reviewed_at 需為 ISO UTC 字串（例：2026-09-10T08:00:00Z）')
    return
  }
  const reviewedMs = Date.parse(review.reviewed_at)
  if (!Number.isFinite(reviewedMs) || new Date(reviewedMs).toISOString().slice(0, 19) !== review.reviewed_at.slice(0, 19)) {
    errors.push('reviewed_at 不是合法日期')
    return
  }
  if (reviewedMs > nowMs) {
    errors.push('reviewed_at 晚於 now，未來時間拒絕')
  }
}

// 純函式：驗證 review.md 裡那段 ```cowork-self-review fenced JSON 是否為當版、完整、
// anchor 確實存在的整稿自審。不讀 FS、不寫檔——呼叫端把三份 source 全文與 reviewText 讀進來。
export function validateCoworkSelfReview({ reviewText, episode, sources, now = new Date() }) {
  if (!isNonEmptyString(reviewText)) {
    return { ok: false, errors: [`review.md 缺 \`\`\`${COWORK_SELF_REVIEW_FENCE_TAG} fenced block（檔案空白或未提供）`], review: null }
  }

  const blocks = extractFencedBlocks(reviewText, COWORK_SELF_REVIEW_FENCE_TAG)
  if (blocks.length === 0) {
    return { ok: false, errors: [`review.md 缺唯一 \`\`\`${COWORK_SELF_REVIEW_FENCE_TAG} fenced block`], review: null }
  }
  if (blocks.length > 1) {
    return { ok: false, errors: [`review.md 出現 ${blocks.length} 個 \`\`\`${COWORK_SELF_REVIEW_FENCE_TAG} fenced block，須唯一才能判定哪份是當版自審`], review: null }
  }

  let review
  try {
    review = JSON.parse(blocks[0])
  } catch (error) {
    return { ok: false, errors: [`cowork-self-review JSON 解析失敗：${error.message}`], review: null }
  }
  if (review === null || typeof review !== 'object' || Array.isArray(review)) {
    return { ok: false, errors: ['cowork-self-review 頂層必須是物件'], review: null }
  }

  const errors = []
  if (review.schema_version !== COWORK_SELF_REVIEW_SCHEMA_VERSION) {
    errors.push(`schema_version 需為 ${COWORK_SELF_REVIEW_SCHEMA_VERSION}，實際 ${JSON.stringify(review.schema_version)}`)
  }
  if (review.episode !== episode) {
    errors.push(`episode 不符：review 寫 ${JSON.stringify(review.episode)}，實際 ${episode}`)
  }
  checkReviewedAt(review, now, errors)
  checkSources(review, sources, errors)
  checkAnswers(review, sources, errors)
  checkLessons(review, errors)

  if (!Array.isArray(review.blocking_findings)) {
    errors.push('blocking_findings 需為陣列（可為空陣列）')
  } else if (review.blocking_findings.length > 0) {
    errors.push(`blocking_findings 非空（${review.blocking_findings.length} 項）：重大未解 finding 存在，本版自審不算通過`)
  }

  return { ok: errors.length === 0, errors, review }
}
