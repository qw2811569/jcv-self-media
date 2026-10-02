import { publicStyleText } from './public-style-rules.mjs'

// Review candidates, not forbidden phrases. A negation may be a necessary
// source-status or invalidation, so only a reviewer can decide KEEP/CUT.
export function voiceDefenseCandidates(script) {
  const publicText = publicStyleText(script).text
  const candidates = []
  for (const [index, row] of publicText.split('\n').entries()) {
    for (const piece of row.split(/(?<=[。！？!?])/u)) {
      const text = piece.trim().replace(/^#{1,6}\s+/u, '').trim()
      if (text.length < 2 || !/[不沒未別非無]/u.test(text)) continue
      candidates.push({ id: `c${String(candidates.length + 1).padStart(3, '0')}`, line: index + 1, text })
    }
  }
  return candidates
}
