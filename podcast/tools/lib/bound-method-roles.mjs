// Shared role list for brief binding and the per-episode method snapshot.
// The path in each pair is the root source before any episode-local freeze.
export const METHOD_CANONICAL_INPUTS = Object.freeze([
  Object.freeze(['cowork_workflow', 'cowork-workflow.md']),
  Object.freeze(['production_guideline', 'production-guideline.md']),
  Object.freeze(['ep_planning_checklist', 'ep-planning-checklist.md']),
  Object.freeze(['episode_playbook', 'EPISODE-PLAYBOOK.md']),
  Object.freeze(['card_format_system', 'card-format-system.md']),
  Object.freeze(['short_video_tagging', 'short-video-tagging.md']),
  Object.freeze(['handoff_gate', 'handoff-gate.md']),
])

export const VOICE_CALIBRATION_INPUTS = Object.freeze([
  Object.freeze(['voice_lexicon', 'voice-lexicon-奎叔.md']),
  Object.freeze(['pre_write_transcript_review', 'pre-write-transcript-review.md']),
])

export const BOUND_METHOD_ROLES = Object.freeze([
  'episode_workflow', 'editorial_method', 'voice_profile', 'audience_and_tone',
  'error_ledger', 'course_transfer_update', 'owner_rulings',
  ...METHOD_CANONICAL_INPUTS.map(([role]) => role),
  ...VOICE_CALIBRATION_INPUTS.map(([role]) => role),
])
