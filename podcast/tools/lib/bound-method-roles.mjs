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

// EP61 起，前集實錄逐字稿也進方法快照：主筆消費 research brief 當下的 bytes 才是本集的回看基準。
// 之後旁邊多出 ASR 檔、或同一路徑被改，writing 階段都讀快照，不悄悄換來源（Codex×Claude D-v2 第 4 項）。
// EP60 的 research brief 綁的是 ep59.mlx-turbo.txt，之後 ep59-逐字稿.md 出現，舊解析器在 writing 就會改挑 md。
// EP58–EP60 已簽快照不回溯收緊，所以只從 EP61 起生效。
export const PRIOR_TRANSCRIPT_BINDING_FIRST_EPISODE = 61

export function boundMethodRolesFor(episode) {
  const number = Number(String(episode ?? '').replace(/^ep/u, ''))
  if (!Number.isInteger(number) || number < 1) throw Error(`bound method roles 需要 ep<N>：${String(episode)}`)
  return number >= PRIOR_TRANSCRIPT_BINDING_FIRST_EPISODE
    ? Object.freeze([...BOUND_METHOD_ROLES, 'prior_actual_transcript'])
    : BOUND_METHOD_ROLES
}
