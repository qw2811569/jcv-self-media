// 短影音候選的純函式 producer。build-transcript 與 CLI 共用同一份邏輯，
// 避免自動管線與人工指令漂移。

export const SHORTS_CANDIDATE_SCHEMA_VERSION = 'shorts-candidates/v1'
export const SHORTS_CANDIDATE_RULE_VERSION = 'short-video-tagging@2026-08-23'
export const SHORTS_CANDIDATE_RULES = Object.freeze({
  minSeconds: 60,
  maxSeconds: 90,
  hookSeconds: 8,
})

const NUMBER = /\d/u
const UNIT = /(%|百分點|億|萬|點|元|張|倍|成)/u
const HOOK_PATTERN = /(為什麼|怎麼會|怎麼辦|是不是|對不對|嗎[？?]?$|呢[？?]?$|容易誤判|要看的是|你會發現|問題是|重點是|但是[^，]{4,}|可是[^，]{4,}|反而|其實[^，]{4,})/u

const normalize = (value) => String(value).replace(/[*\s,，]/gu, '')
const hasEvidence = (text) => NUMBER.test(text) && UNIT.test(text)

function validateInput({ episode, timing, topN, transcriptTimingSha256, recordingCorrectionsSha256 }) {
  if (!/^ep\d+$/u.test(String(episode))) throw new Error(`episode 不合法：${episode}`)
  if (!Number.isInteger(topN) || topN < 1 || topN > 50) throw new Error('topN 必須是 1-50 的整數')
  if (!/^[a-f0-9]{64}$/u.test(String(transcriptTimingSha256))) {
    throw new Error('transcriptTimingSha256 必須是 64 位 sha256')
  }
  if (recordingCorrectionsSha256 !== null && !/^[a-f0-9]{64}$/u.test(String(recordingCorrectionsSha256))) {
    throw new Error('recordingCorrectionsSha256 必須是 null 或 64 位 sha256')
  }
  const cues = timing?.cues
  if (!Array.isArray(cues) || cues.length === 0) throw new Error('transcript-timing 沒有 cues')
  let previousIndex = -Infinity
  for (const cue of cues) {
    if (!Number.isInteger(cue?.i) || cue.i <= previousIndex) throw new Error('cue.i 必須是嚴格遞增的整數')
    if (!Number.isFinite(cue.start) || !Number.isFinite(cue.end) || cue.end < cue.start) {
      throw new Error(`cue ${cue.i} 時間碼不合法`)
    }
    if (typeof cue.text !== 'string') throw new Error(`cue ${cue.i} 缺 text`)
    previousIndex = cue.i
  }
  return cues
}

export function buildShortCandidates({
  episode,
  timing,
  transcriptTimingSha256,
  recordingCorrections = '',
  recordingCorrectionsSha256 = null,
  topN = 10,
}) {
  const cues = validateInput({
    episode,
    timing,
    topN,
    transcriptTimingSha256,
    recordingCorrectionsSha256,
  })
  const { minSeconds, maxSeconds, hookSeconds } = SHORTS_CANDIDATE_RULES

  const badCues = new Set()
  for (const line of String(recordingCorrections).split('\n')) {
    if (!line.startsWith('|') || !line.includes('⚠')) continue
    const match = line.match(/[「『]([^」』]+)[」』]/u)
    if (!match) continue
    const spoken = normalize(match[1])
    if (spoken.length < 4) continue
    for (const cue of cues) {
      if (normalize(cue.text).includes(spoken)) badCues.add(cue.i)
    }
  }

  const windows = []
  for (let startPosition = 0; startPosition < cues.length; startPosition += 1) {
    if (badCues.has(cues[startPosition].i)) continue
    for (let endPosition = startPosition + 1; endPosition < cues.length; endPosition += 1) {
      const first = cues[startPosition]
      const last = cues[endPosition]
      const raw = Number((last.end - first.start).toFixed(2))
      if (raw < minSeconds) continue
      if (raw > maxSeconds) break

      const window = cues.slice(startPosition, endPosition + 1)
      if (window.some((cue) => badCues.has(cue.i))) continue
      const evidence = window.filter((cue) => hasEvidence(cue.text)).length
      if (evidence < 2) continue
      const hookLimit = first.start + hookSeconds
      const hook = window.find((cue) =>
        cue.start < hookLimit && cue.text.length >= 10 && HOOK_PATTERN.test(cue.text))
      if (!hook) continue

      const words = window.reduce((sum, cue) => sum + cue.text.length, 0)
      const evidencePerMinute = Number((evidence / (raw / 60)).toFixed(2))
      const charsPerSecond = Number((words / raw).toFixed(2))
      windows.push({
        from_cue: first.i,
        to_cue: last.i,
        hook_cue: hook.i,
        raw,
        evidence,
        bad: 0,
        words,
        evidence_per_min: evidencePerMinute,
        chars_per_sec: charsPerSecond,
        score: Number((evidencePerMinute * 2 + charsPerSecond).toFixed(2)),
        hook_text: hook.text,
        preview: window.map((cue) => cue.text).join('').slice(0, 90),
      })
    }
  }

  windows.sort((left, right) =>
    right.score - left.score || left.from_cue - right.from_cue || left.to_cue - right.to_cue)
  const picked = []
  for (const candidate of windows) {
    if (picked.some((kept) =>
      candidate.from_cue <= kept.to_cue && kept.from_cue <= candidate.to_cue)) continue
    picked.push(candidate)
    if (picked.length >= topN) break
  }

  return {
    schema_version: SHORTS_CANDIDATE_SCHEMA_VERSION,
    rule_version: SHORTS_CANDIDATE_RULE_VERSION,
    _purpose: '短影音候選窗（機械掃描產物）。不是定案，不等於本機標註版或 Notion 已同步。',
    _rules: `窗 ${minSeconds}-${maxSeconds}s、鉤子落在前 ${hookSeconds}s、證據 >= 2 句、排除 recording-corrections 標 ⚠ 的 cue`,
    episode,
    transcript_timing_sha256: transcriptTimingSha256,
    recording_corrections_sha256: recordingCorrectionsSha256,
    transcript_cue_count: cues.length,
    excluded_bad_number_cues: [...badCues].sort((a, b) => a - b),
    qualified_window_count: windows.length,
    candidates: picked.map((candidate, index) => ({ rank: index + 1, ...candidate })),
  }
}
