import crypto from 'node:crypto'

import {
  recordingReviewerIdentity,
  recordingTargetSetSha256,
} from './recording-adaptation-chain.mjs'

export const RECORDING_TEXT_CORRECTION_CLAIM_MODE = 'post_record_text_correction_not_spoken'
export const RECORDING_TEXT_CORRECTION_CHAIN_SCHEMA = 'recording-text-correction-chain/v1'

export const RECORDING_TEXT_CORRECTION_CHAIN_ROOT_ANCHOR_KEYS = Object.freeze([
  'correction_id',
  'root_receipt_sha256',
])

export const RECORDING_TEXT_CORRECTION_CHAIN_HEAD_ANCHOR_KEYS = Object.freeze([
  'correction_id',
  'head_receipt_sha256',
])

export const RECORDING_TEXT_CORRECTION_ROOT_KEYS = Object.freeze([
  'correction_id',
  'accepted_at',
  'claim_mode',
  'reason',
  'old_targets',
  'current_targets',
  'correction_note',
  'authority_artifacts',
  'transcript',
  'review_evidence',
  'reviewers',
])

export const RECORDING_TEXT_CORRECTION_REVISION_KEYS = Object.freeze([
  ...RECORDING_TEXT_CORRECTION_ROOT_KEYS,
  'revision',
  'supersedes_receipt_sha256',
])

function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`
  }
  return JSON.stringify(value)
}

function artifactShape(artifact) {
  return {
    rel: artifact?.rel,
    sha256: artifact?.sha256,
    bytes: artifact?.bytes,
  }
}

function sortedArtifacts(artifacts) {
  return [...artifacts]
    .map(artifactShape)
    .sort((left, right) => String(left.rel).localeCompare(String(right.rel)))
}

function transcriptShape(transcript) {
  return {
    rel: transcript?.rel,
    sha256: transcript?.sha256,
    bytes: transcript?.bytes,
    anchors: transcript?.anchors,
  }
}

export function recordingTextCorrectionReceiptSha256(entry) {
  return crypto.createHash('sha256').update(stableJson(entry)).digest('hex')
}

export function recordingTextCorrectionAuthoritySetSha256(authorityArtifacts) {
  return crypto.createHash('sha256').update(stableJson(sortedArtifacts(authorityArtifacts))).digest('hex')
}

export function recordingTextCorrectionReviewSubjectSha256({
  correctionId,
  revision,
  claimMode,
  reason,
  oldTargets,
  currentTargets,
  correctionNote,
  authorityArtifacts,
  transcript,
}) {
  const normalizeTargets = (targets) => [...targets]
    .map(({ kind, rel, sha256, bytes }) => ({ kind, rel, sha256, bytes }))
    .sort((left, right) => `${left.kind}\u0000${left.rel}`.localeCompare(`${right.kind}\u0000${right.rel}`))
  return crypto.createHash('sha256').update(stableJson({
    schema_version: 'recording-text-correction-review-subject/v1',
    correction_id: correctionId,
    revision,
    claim_mode: claimMode,
    reason,
    old_targets: normalizeTargets(oldTargets),
    current_targets: normalizeTargets(currentTargets),
    correction_note: artifactShape(correctionNote),
    authority_artifacts: sortedArtifacts(authorityArtifacts),
    transcript: transcriptShape(transcript),
  })).digest('hex')
}

function markerValues(evidence, marker) {
  if (typeof evidence !== 'string') return []
  const pattern = new RegExp(`^\\s*${marker}\\s*:\\s*(.*?)\\s*$`, 'iu')
  return evidence.split(/\r?\n/u).flatMap((line) => {
    const match = line.match(pattern)
    return match ? [match[1]] : []
  })
}

export function recordingTextCorrectionReviewEvidenceErrors({
  evidence,
  reviewers,
  correctionId,
  revision,
  claimMode,
  reason,
  oldTargets,
  currentTargets,
  correctionNote,
  authorityArtifacts,
  transcript,
}) {
  const errors = []
  const expectedMarkers = new Map([
    ['TEXT_CORRECTION_ID', String(correctionId)],
    ['TEXT_CORRECTION_REVISION', String(revision)],
    ['OLD_TARGETS_SHA256', recordingTargetSetSha256(oldTargets)],
    ['CURRENT_TARGETS_SHA256', recordingTargetSetSha256(currentTargets)],
    ['CORRECTION_NOTE_SHA256', String(correctionNote?.sha256 ?? '')],
    ['AUTHORITY_ARTIFACTS_SHA256', recordingTextCorrectionAuthoritySetSha256(authorityArtifacts)],
    ['TRANSCRIPT_SHA256', String(transcript?.sha256 ?? '')],
    ['REVIEW_SUBJECT_SHA256', recordingTextCorrectionReviewSubjectSha256({
      correctionId,
      revision,
      claimMode,
      reason,
      oldTargets,
      currentTargets,
      correctionNote,
      authorityArtifacts,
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
