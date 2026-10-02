import path from 'node:path'

export function artifactPaths(value) {
  if (typeof value === 'string') return [value]
  if (value && typeof value === 'object') return Object.values(value).flatMap(artifactPaths)
  return []
}

function invalidArtifactLeaves(value) {
  if (value == null || typeof value === 'string') return []
  if (Array.isArray(value)) return value.flatMap(invalidArtifactLeaves)
  if (typeof value === 'object') return Object.values(value).flatMap(invalidArtifactLeaves)
  return [value]
}

function containsPlannedDescriptor(value) {
  return value !== null && typeof value === 'object'
    && (value.status === 'planned' || Object.values(value).some(containsPlannedDescriptor))
}

export function normalizeArtifactRel(value) {
  if (typeof value !== 'string' || !value || value.includes('\\')) return null
  const normalized = path.posix.normalize(value)
  if (path.posix.isAbsolute(normalized)
    || normalized === '..'
    || normalized.startsWith('../')) return null
  return normalized.replace(/^\.\//u, '')
}

export function cardRoleProjectionFromArtifacts(cardRels, artifacts) {
  const assignments = new Map(cardRels.map((rel) => [rel, new Set()]))
  const wantedByNormalized = new Map()
  const errors = []
  for (const rel of cardRels) {
    const normalized = normalizeArtifactRel(rel)
    if (!normalized) continue
    const originals = wantedByNormalized.get(normalized) ?? []
    originals.push(rel)
    wantedByNormalized.set(normalized, originals)
  }

  for (const [role, value] of Object.entries(artifacts ?? {})) {
    if (containsPlannedDescriptor(value)) {
      // Contract metadata supplies zero paths; it is never authority for an existing card.
      const valid = !Array.isArray(value) && value.status === 'planned'
        && Object.keys(value).length === 3
        && ['status', 'scope_id', 'since_episode'].every((key) => Object.hasOwn(value, key))
        && value.scope_id === role
        && Number.isInteger(value.since_episode) && value.since_episode > 0
      if (!valid) {
        errors.push(`deliverables.${role} planned placeholder 必須是頂層 exact status/scope_id/since_episode metadata，且 scope_id 等於 role、since_episode 為正整數`)
      }
      continue
    }
    for (const invalidValue of invalidArtifactLeaves(value)) {
      errors.push(`deliverables.${role} 含非路徑 artifact value：${JSON.stringify(invalidValue)}`)
    }
    for (const rawRel of artifactPaths(value)) {
      const normalized = normalizeArtifactRel(rawRel)
      if (!normalized) {
        errors.push(`deliverables.${role} 含不合法 artifact path：${JSON.stringify(rawRel)}`)
        continue
      }
      for (const original of wantedByNormalized.get(normalized) ?? []) {
        assignments.get(original).add(role)
      }
    }
  }

  const mapping = {}
  for (const rel of [...assignments.keys()].sort()) {
    const roles = [...assignments.get(rel)].sort()
    if (roles.length !== 1) {
      errors.push(`${rel} 必須恰好對應一個 deliverables role，實際 ${roles.length} 個${roles.length ? `：${roles.join('、')}` : ''}`)
    } else mapping[rel] = roles[0]
  }
  return { mapping, errors }
}
