// Shared fail-fast guard for model consumers on this Mac.
// Keep the threshold and filesystem calculation in one place so author/card
// lanes cannot silently drift into different ENOSPC behaviour.
import fs from 'node:fs'

export const DEFAULT_MIN_FREE_BYTES = 5 * 1024 * 1024 * 1024

export function diskSpaceSnapshot(paths = [], minFreeBytes = DEFAULT_MIN_FREE_BYTES) {
  const checks = []
  for (const target of [...new Set(paths)]) {
    try {
      const stat = fs.statfsSync(target)
      const freeBytes = Number(stat.bavail) * Number(stat.bsize)
      checks.push({ path: target, free_bytes: freeBytes })
    } catch (error) {
      checks.push({ path: target, error: error.message })
    }
  }
  const ok = checks.length > 0 && checks.every(item => Number.isFinite(item.free_bytes) && item.free_bytes >= minFreeBytes)
  return { ok, min_free_bytes: minFreeBytes, checks }
}
