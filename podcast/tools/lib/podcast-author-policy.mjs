// Owner decision 2026-09-17: local Claude CLI is the production author for Friday;
// after the VM incident, Wednesday follows the same non-blocking author route from
// the next normal Wednesday. This is workflow ownership, not an OS permission
// boundary between same-user tools.
export const AUTHOR_TRANSACTION_RELATIVE = 'cowork/author-transaction.json'

export const LOCAL_AUTHOR_CUTOFFS = Object.freeze({
  fri: '2026-09-18',
  wed: '2026-09-23',
})

export function podcastAuthorRole(entry) {
  const cutoff = LOCAL_AUTHOR_CUTOFFS[entry?.slot_type]
  return cutoff && /^\d{4}-\d{2}-\d{2}$/u.test(entry?.air_date ?? '') && entry.air_date >= cutoff
    ? 'claude-code'
    : 'cowork'
}
