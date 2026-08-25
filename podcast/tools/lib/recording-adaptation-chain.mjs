import crypto from 'node:crypto'

export const RECORDING_ADAPTATION_CLAIM_MODE = 'semantic_adaptation_not_verbatim'
export const RECORDING_ADAPTATION_CHAIN_SCHEMA = 'recording-card-adaptation-chain/v1'

export const RECORDING_ADAPTATION_CHAIN_ROOT_ANCHOR_KEYS = Object.freeze([
  'scope',
  'root_receipt_sha256',
])

export const RECORDING_ADAPTATION_CHAIN_HEAD_ANCHOR_KEYS = Object.freeze([
  'scope',
  'head_receipt_sha256',
])

export const RECORDING_ADAPTATION_ROOT_KEYS = Object.freeze([
  'scope',
  'accepted_at',
  'claim_mode',
  'reason',
  'old_targets',
  'current_targets',
  'review_evidence',
  'transcript',
  'canonical_card_format',
  'reviewers',
])

export const RECORDING_ADAPTATION_REVISION_KEYS = Object.freeze([
  ...RECORDING_ADAPTATION_ROOT_KEYS,
  'revision',
  'supersedes_receipt_sha256',
])

export const RECORDING_CARD_EXT = /\.(?:png|jpe?g|webp|html?)$/i

export function recordingCardKind(rel) {
  return /\.html?$/i.test(String(rel)) ? 'card_html' : 'card_image'
}

export function recordingReviewerIdentity(value) {
  if (typeof value !== 'string') return ''
  return value
    .normalize('NFKC')
    .replace(/\p{Default_Ignorable_Code_Point}/gu, '')
    .replace(/\s+/gu, ' ')
    .trim()
    .toLocaleLowerCase('en-US')
}

function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`
  if (value && typeof value === 'object') {
    const pairs = Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`)
    return `{${pairs.join(',')}}`
  }
  return JSON.stringify(value)
}

export function recordingAdaptationReceiptSha256(entry) {
  return crypto.createHash('sha256').update(stableJson(entry)).digest('hex')
}

export function recordingTargetSetSha256(targets) {
  const normalized = [...targets]
    .map(({ kind, rel, sha256, bytes }) => ({ kind, rel, sha256, bytes }))
    .sort((left, right) => {
      const leftKey = `${left.kind}\u0000${left.rel}`
      const rightKey = `${right.kind}\u0000${right.rel}`
      return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0
    })
  return crypto.createHash('sha256').update(stableJson(normalized)).digest('hex')
}

export function recordingAdaptationReviewSubjectSha256({
  scope,
  revision,
  currentTargets,
  canonicalCardFormat,
  transcript,
}) {
  return crypto.createHash('sha256').update(stableJson({
    schema_version: 'recording-card-adaptation-review-subject/v1',
    scope,
    revision,
    current_targets: [...currentTargets]
      .map(({ kind, rel, sha256, bytes }) => ({ kind, rel, sha256, bytes }))
      .sort((left, right) => {
        const leftKey = `${left.kind}\u0000${left.rel}`
        const rightKey = `${right.kind}\u0000${right.rel}`
        return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0
      }),
    canonical_card_format: {
      rel: canonicalCardFormat?.rel,
      sha256: canonicalCardFormat?.sha256,
      bytes: canonicalCardFormat?.bytes,
    },
    transcript: {
      rel: transcript?.rel,
      sha256: transcript?.sha256,
      bytes: transcript?.bytes,
      anchors: transcript?.anchors,
    },
  })).digest('hex')
}

const LEGACY_REVIEW_HEADING_ROLE = /^(?:[（(]|初審|獨立|採納|依|複核|交叉|終審|封存|r\d+\b|release\b|review\b|recheck\b|targeted\b|blocker\b|final\b)/iu

export function recordingReviewEvidenceHasExactReviewer(evidence, reviewer) {
  const identity = recordingReviewerIdentity(reviewer)
  if (typeof evidence !== 'string' || !identity) return false
  for (const rawLine of evidence.split(/\r?\n/u)) {
    const marker = rawLine.match(/^\s*REVIEWER\s*:\s*(.*?)\s*$/iu)
    if (marker && recordingReviewerIdentity(marker[1]) === identity) return true

    // 2026-08-24 以前的已封存 receipt 沒有 REVIEWER marker，只能從明確的
    // Markdown reviewer heading 相容讀取。角色字首採 allowlist，避免把
    // 「Codex Pro review」同時算成 Codex 與 Codex Pro。
    const heading = rawLine.match(/^\s*#{1,6}\s+(.+?)\s*$/u)
    if (!heading) continue
    const headingIdentity = recordingReviewerIdentity(heading[1])
    if (headingIdentity === identity) return true
    if (!headingIdentity.startsWith(`${identity} `)) continue
    const remainder = headingIdentity.slice(identity.length).trimStart()
    if (LEGACY_REVIEW_HEADING_ROLE.test(remainder)) return true
  }
  return false
}

function markerValues(evidence, marker) {
  const pattern = new RegExp(`^\\s*${marker}\\s*:\\s*(.*?)\\s*$`, 'iu')
  return evidence.split(/\r?\n/u).flatMap((line) => {
    const match = line.match(pattern)
    return match ? [match[1]] : []
  })
}

export function recordingReviewEvidenceErrors({
  evidence,
  reviewers,
  scope,
  revision,
  currentTargets,
  canonicalCardFormat,
  transcript,
  allowLegacyRoot = false,
}) {
  const errors = []
  const subjectMarkers = [
    ...markerValues(evidence, 'ADAPTATION_SCOPE'),
    ...markerValues(evidence, 'ADAPTATION_REVISION'),
    ...markerValues(evidence, 'CURRENT_TARGETS_SHA256'),
    ...markerValues(evidence, 'CANONICAL_CARD_FORMAT_SHA256'),
    ...markerValues(evidence, 'TRANSCRIPT_SHA256'),
    ...markerValues(evidence, 'REVIEW_SUBJECT_SHA256'),
  ]
  if (allowLegacyRoot && subjectMarkers.length === 0) {
    for (const reviewer of reviewers) {
      if (!recordingReviewEvidenceHasExactReviewer(evidence, reviewer)) {
        errors.push(`review evidence 未包含 exact reviewer identity：${reviewer}`)
      }
    }
    return errors
  }

  const expectedMarkers = new Map([
    ['ADAPTATION_SCOPE', String(scope)],
    ['ADAPTATION_REVISION', String(revision)],
    ['CURRENT_TARGETS_SHA256', recordingTargetSetSha256(currentTargets)],
    ['CANONICAL_CARD_FORMAT_SHA256', String(canonicalCardFormat?.sha256 ?? '')],
    ['TRANSCRIPT_SHA256', String(transcript?.sha256 ?? '')],
    ['REVIEW_SUBJECT_SHA256', recordingAdaptationReviewSubjectSha256({
      scope,
      revision,
      currentTargets,
      canonicalCardFormat,
      transcript,
    })],
    ['DECISION', 'PASS'],
  ])
  for (const [marker, expected] of expectedMarkers) {
    const values = markerValues(evidence, marker)
    if (values.length !== 1 || values[0] !== expected) {
      errors.push(`review evidence 必須精確含一行 ${marker}: ${expected}`)
    }
  }
  const expectedReviewers = reviewers.map(recordingReviewerIdentity).sort()
  const actualReviewers = markerValues(evidence, 'REVIEWER').map(recordingReviewerIdentity).sort()
  if (actualReviewers.length !== expectedReviewers.length
    || actualReviewers.some((identity, index) => identity !== expectedReviewers[index])) {
    errors.push('review evidence 的 REVIEWER markers 必須一人一行，且精確等於 receipt reviewers')
  }
  return errors
}
