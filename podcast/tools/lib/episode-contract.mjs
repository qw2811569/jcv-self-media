import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'

export class EpisodeContractError extends Error {
  constructor(message) {
    super(message)
    this.name = 'EpisodeContractError'
    this.code = 'EPISODE_CONTRACT_INVALID'
  }
}

function fail(message) {
  throw new EpisodeContractError(message)
}

function readJson(file, label) {
  let source
  try {
    source = fs.readFileSync(file, 'utf8')
  } catch (error) {
    fail(`${label} 無法讀取：${error.message}`)
  }
  let value
  try {
    value = JSON.parse(source)
  } catch (error) {
    fail(`${label} JSON 解析失敗：${error.message}`)
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    fail(`${label} 根節點必須是 object`)
  }
  return {
    value,
    sha256: createHash('sha256').update(source).digest('hex'),
  }
}

function closedObject(value, label, { required = [], allowed = required } = {}) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    fail(`${label} 必須是 object`)
  }
  for (const key of required) {
    if (!Object.hasOwn(value, key)) fail(`${label} 缺必要欄位 ${key}`)
  }
  const unknown = Object.keys(value).filter((key) => !allowed.includes(key))
  if (unknown.length) fail(`${label} 有 schema 未宣告欄位：${unknown.join('、')}`)
}

function nonEmptyString(value, label) {
  if (typeof value !== 'string' || !value.trim()) fail(`${label} 必須是非空字串`)
}

function stringArray(value, label, { nonEmpty = false } = {}) {
  if (!Array.isArray(value)) fail(`${label} 必須是陣列`)
  if (nonEmpty && value.length === 0) fail(`${label} 必須是非空陣列`)
  value.forEach((item, index) => nonEmptyString(item, `${label}[${index}]`))
  if (new Set(value).size !== value.length) fail(`${label} 不得重複`)
}

function validateManifestArtifacts(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    fail(`${label} 必須是 object`)
  }
  if (!Object.keys(value).length) fail(`${label} 不得為空`)
  for (const [key, child] of Object.entries(value)) {
    nonEmptyString(key, `${label} role`)
    if (typeof child === 'string') {
      nonEmptyString(child, `${label}.${key}`)
      const placeholders = [...child.matchAll(/\{([^{}]+)\}/g)].map((match) => match[1])
      const unknown = placeholders.filter((placeholder) => ![
        'episode', 'air_date', 'window_end',
      ].includes(placeholder))
      if (unknown.length) {
        fail(`${label}.${key} 有不支援的 placeholder：${[...new Set(unknown)].join('、')}`)
      }
    }
    else validateManifestArtifacts(child, `${label}.${key}`)
  }
}

export function staticManifestDescriptorMatches(actual, expected) {
  if (typeof expected !== 'string' || !expected.includes('{window_end}')) {
    return isDeepStrictEqual(actual, expected)
  }
  if (typeof actual !== 'string') return false
  const escaped = expected
    .split('{window_end}')
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('(20\\d{2}-\\d{2}-\\d{2})')
  const match = actual.match(new RegExp(`^${escaped}$`))
  if (!match) return false
  try {
    actualWeekday(match[1])
    return true
  } catch {
    return false
  }
}

function validateDynamicManifestArtifacts(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    fail(`${label} 必須是 object`)
  }
  for (const [role, config] of Object.entries(value)) {
    nonEmptyString(role, `${label} role`)
    closedObject(config, `${label}.${role}`, {
      required: ['since_episode'],
      allowed: ['since_episode'],
    })
    if (!Number.isInteger(config.since_episode) || config.since_episode < 1) {
      fail(`${label}.${role}.since_episode 必須是正整數`)
    }
  }
}

function validateType(type, key) {
  const label = `episode-types.types.${key}`
  const fields = [
    'id',
    'expected_weekday',
    'segment_roles',
    'required_artifact_roles',
    'prohibited_artifact_roles',
    'producer_artifacts',
    'manifest_artifacts',
    'dynamic_manifest_artifacts',
  ]
  closedObject(type, label, { required: fields, allowed: fields })
  nonEmptyString(type.id, `${label}.id`)
  if (type.id !== key) fail(`${label}.id 必須等於 key「${key}」`)
  if (!['wed', 'fri'].includes(type.expected_weekday)) {
    fail(`${label}.expected_weekday 只能是 wed 或 fri`)
  }
  stringArray(type.required_artifact_roles, `${label}.required_artifact_roles`, { nonEmpty: true })
  stringArray(type.prohibited_artifact_roles, `${label}.prohibited_artifact_roles`)

  if (!Array.isArray(type.segment_roles) || type.segment_roles.length !== 3) {
    fail(`${label}.segment_roles 必須恰有 3 段`)
  }
  const segmentFields = ['n', 'role_id', 'heading_lint_any_of', 'note']
  type.segment_roles.forEach((segment, index) => {
    const segmentLabel = `${label}.segment_roles[${index}]`
    closedObject(segment, segmentLabel, { required: segmentFields, allowed: segmentFields })
    if (!Number.isInteger(segment.n) || segment.n < 1 || segment.n > 3) {
      fail(`${segmentLabel}.n 必須是 1..3`)
    }
    nonEmptyString(segment.role_id, `${segmentLabel}.role_id`)
    stringArray(segment.heading_lint_any_of, `${segmentLabel}.heading_lint_any_of`, { nonEmpty: true })
    nonEmptyString(segment.note, `${segmentLabel}.note`)
  })
  const numbers = type.segment_roles.map((segment) => segment.n).sort()
  if (numbers.join(',') !== '1,2,3') fail(`${label}.segment_roles 段號必須 exact 1、2、3`)
  const roleIds = type.segment_roles.map((segment) => segment.role_id)
  if (new Set(roleIds).size !== roleIds.length) fail(`${label}.segment_roles role_id 不得重複`)

  if (!Array.isArray(type.producer_artifacts) || type.producer_artifacts.length === 0) {
    fail(`${label}.producer_artifacts 必須是非空陣列`)
  }
  const producerFields = ['id', 'lane', 'canonical_files']
  type.producer_artifacts.forEach((artifact, index) => {
    const artifactLabel = `${label}.producer_artifacts[${index}]`
    closedObject(artifact, artifactLabel, { required: producerFields, allowed: producerFields })
    nonEmptyString(artifact.id, `${artifactLabel}.id`)
    if (!['recording', 'release'].includes(artifact.lane)) {
      fail(`${artifactLabel}.lane 只能是 recording 或 release`)
    }
    stringArray(artifact.canonical_files, `${artifactLabel}.canonical_files`, { nonEmpty: true })
  })
  const producerIds = type.producer_artifacts.map((artifact) => artifact.id)
  if (new Set(producerIds).size !== producerIds.length) {
    fail(`${label}.producer_artifacts id 不得重複`)
  }
  // recording lane 可以為空：例如週三錄音不必等任何盤後 producer。
  // release lane 仍須非空，否則完整交付沒有可追蹤的資料產物。
  if (!type.producer_artifacts.some((artifact) => artifact.lane === 'release')) {
    fail(`${label}.producer_artifacts 必須至少有一個 release lane artifact`)
  }
  validateManifestArtifacts(type.manifest_artifacts, `${label}.manifest_artifacts`)
  validateDynamicManifestArtifacts(type.dynamic_manifest_artifacts, `${label}.dynamic_manifest_artifacts`)
  const manifestRoles = [
    ...Object.keys(type.manifest_artifacts),
    ...Object.keys(type.dynamic_manifest_artifacts),
  ].sort()
  const requiredRoles = [...type.required_artifact_roles].sort()
  if (JSON.stringify(manifestRoles) !== JSON.stringify(requiredRoles)) {
    fail(`${label}.required_artifact_roles 必須與 static＋dynamic manifest roles exact equality`)
  }
  const prohibitedOverlap = type.prohibited_artifact_roles.filter((role) => manifestRoles.includes(role))
  if (prohibitedOverlap.length) {
    fail(`${label}.prohibited_artifact_roles 與 manifest roles 衝突：${prohibitedOverlap.join('、')}`)
  }
}

const WEEKDAY = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']

function actualWeekday(isoDate) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) fail(`air_date 必須是 YYYY-MM-DD：${isoDate}`)
  const date = new Date(`${isoDate}T12:00:00+08:00`)
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== isoDate) {
    fail(`air_date 不是有效日期：${isoDate}`)
  }
  return WEEKDAY[date.getUTCDay()]
}

function validateException(exception, label) {
  const fields = ['reason', 'original_slot', 'replaces', 'counts_as_episode', 'next_normal_slot']
  closedObject(exception, label, { required: fields, allowed: fields })
  for (const field of ['reason', 'original_slot', 'replaces', 'next_normal_slot']) {
    nonEmptyString(exception[field], `${label}.${field}`)
  }
  if (typeof exception.counts_as_episode !== 'boolean') {
    fail(`${label}.counts_as_episode 必須是 boolean`)
  }
}

function validateReleasePreflightException(exception, label) {
  const fields = [
    'waiver_id',
    'kind',
    'scope',
    'expected_failure_id',
    'owner',
    'expires_on',
    'reason',
  ]
  closedObject(exception, label, { required: fields, allowed: fields })
  for (const field of ['waiver_id', 'owner', 'reason']) nonEmptyString(exception[field], `${label}.${field}`)
  if (exception.kind !== 'manual_production') {
    fail(`${label}.kind 只能是 manual_production`)
  }
  if (exception.scope !== 'mark_published_only') {
    fail(`${label}.scope 只能是 mark_published_only`)
  }
  if (exception.expected_failure_id !== 'production_receipt') {
    fail(`${label}.expected_failure_id 只能是 production_receipt`)
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(exception.expires_on)) {
    fail(`${label}.expires_on 必須是 YYYY-MM-DD`)
  }
  const expires = new Date(`${exception.expires_on}T12:00:00Z`)
  if (Number.isNaN(expires.getTime()) || expires.toISOString().slice(0, 10) !== exception.expires_on) {
    fail(`${label}.expires_on 不是有效日期：${exception.expires_on}`)
  }
}

function validateRegistryEntry(entry, key, types) {
  const label = `episode-registry.episodes.${key}`
  const fields = [
    'episode',
    'air_date',
    'weekday',
    'slot_type',
    'previous_published_episode',
    'status',
    'exception',
    'release_preflight_exception',
  ]
  closedObject(entry, label, {
    required: fields.filter((field) => field !== 'release_preflight_exception'),
    allowed: fields,
  })
  const keyMatch = key.match(/^ep(\d+)$/)
  if (!keyMatch || entry.episode !== Number(keyMatch[1])) {
    fail(`${label}.episode 必須與 key ${key} 一致`)
  }
  nonEmptyString(entry.air_date, `${label}.air_date`)
  if (!WEEKDAY.includes(entry.weekday)) fail(`${label}.weekday 不合法：${entry.weekday}`)
  const computedWeekday = actualWeekday(entry.air_date)
  if (entry.weekday !== computedWeekday) {
    fail(`${label}.weekday=${entry.weekday} 與 ${entry.air_date} 實際 ${computedWeekday} 不一致`)
  }
  if (!Object.hasOwn(types, entry.slot_type)) {
    fail(`${label}.slot_type=${entry.slot_type} 在 episode-types 不存在`)
  }
  if (!/^ep\d+$/.test(entry.previous_published_episode)) {
    fail(`${label}.previous_published_episode 必須是 ep<N>`)
  }
  if (!['planned', 'in_production', 'published', 'cancelled'].includes(entry.status)) {
    fail(`${label}.status 不合法：${entry.status}`)
  }
  if (entry.exception !== null) validateException(entry.exception, `${label}.exception`)
  if (entry.release_preflight_exception != null) {
    validateReleasePreflightException(entry.release_preflight_exception, `${label}.release_preflight_exception`)
  }
  const expected = types[entry.slot_type].expected_weekday
  if (entry.weekday !== expected && entry.exception === null) {
    fail(`${label} 實際 weekday=${entry.weekday} 偏離 ${entry.slot_type} 的 ${expected}，必須有 exception`)
  }
}

function renderValue(value, replacements) {
  if (typeof value === 'string') {
    return value.replaceAll('{episode}', replacements.episode).replaceAll('{air_date}', replacements.airDate)
  }
  if (Array.isArray(value)) return value.map((item) => renderValue(item, replacements))
  return Object.fromEntries(
    Object.entries(value).map(([key, child]) => [key, renderValue(child, replacements)]),
  )
}

export function assertLegacySegmentProjection(manifest, contract) {
  if (!Object.hasOwn(manifest, 'segment_contract')) return
  const actual = JSON.stringify(manifest.segment_contract)
  const expected = JSON.stringify(contract.legacySegmentProjection)
  if (actual !== expected) {
    fail('manifest.segment_contract 只是 legacy projection，必須與 canonical episode type exact projection 完全一致')
  }
}

export function legacySegmentProjectionForType(type) {
  if (!type || !Array.isArray(type.segment_roles)) {
    fail('canonical episode type 缺 segment_roles')
  }
  return type.segment_roles.map((segment) => ({
    n: segment.n,
    must_include: [...segment.heading_lint_any_of],
    note: segment.note,
  }))
}

export function buildManifest(contract) {
  const artifacts = renderValue(contract.type.manifest_artifacts, {
    episode: String(contract.episode),
    airDate: contract.registry.air_date,
  })
  for (const [role, config] of Object.entries(contract.type.dynamic_manifest_artifacts)) {
    if (contract.episode < config.since_episode) continue
    artifacts[role] = {
      status: 'planned',
      scope_id: role,
      since_episode: config.since_episode,
    }
  }
  return {
    schema_version: 1,
    episode: contract.episode,
    slot: contract.slotType,
    artifacts,
    contract_ref: {
      episode: contract.episodeArg,
      slot_type: contract.slotType,
      type_sha256: contract.sources.episodeTypes.sha256,
      registry_sha256: contract.sources.episodeRegistry.sha256,
    },
  }
}

// 驗收契約的版本身分：本集集型定義，加上本集 registry 中會影響驗收的欄位（不含 status，避免別的
// 狀態更新被當成契約漂移）。備援 runner 開工時釘住，check-fixed-units 的 verdict 帶同一個值，
// 兩邊不同就不採用那次 verdict（Codex R9 N1：只比集數／集型／播出日，改 episode-types 仍會錯放行）。
// dependencies：驗收另外讀到的 registry 內容（例如週五的前集候選列），由 lib/acceptance-identity.mjs 統一給。
export function contractIdentity(contract, dependencies = {}) {
  const { status: _status, ...registry } = contract.registry
  return createHash('sha256').update(stableJson({
    episode: contract.episodeArg, slot_type: contract.slotType, type: contract.type, registry, dependencies,
  })).digest('hex')
}

function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`
  }
  return JSON.stringify(value ?? null)
}

export function assertManifestMatchesContract(manifest, contract) {
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    fail('manifest 根節點必須是 object')
  }

  const expected = buildManifest(contract)
  for (const field of ['schema_version', 'episode', 'slot']) {
    if (!isDeepStrictEqual(manifest[field], expected[field])) {
      fail(
        `manifest.${field} 與 canonical contract 漂移：` +
          `expected=${JSON.stringify(expected[field])} actual=${JSON.stringify(manifest[field])}`,
      )
    }
  }

  closedObject(manifest.contract_ref, 'manifest.contract_ref', {
    required: Object.keys(expected.contract_ref),
    allowed: Object.keys(expected.contract_ref),
  })
  for (const field of Object.keys(expected.contract_ref)) {
    if (manifest.contract_ref[field] !== expected.contract_ref[field]) {
      fail(
        `manifest.contract_ref.${field} 與 canonical contract 漂移：` +
          `expected=${expected.contract_ref[field]} actual=${String(manifest.contract_ref[field])}`,
      )
    }
  }

  if (!manifest.artifacts || typeof manifest.artifacts !== 'object' || Array.isArray(manifest.artifacts)) {
    fail('manifest.artifacts 必須是 object')
  }
  const actualRoles = Object.keys(manifest.artifacts).sort()
  const expectedRoles = Object.keys(expected.artifacts).sort()
  if (!isDeepStrictEqual(actualRoles, expectedRoles)) {
    fail(
      'manifest.artifacts role keys 必須與 canonical contract exact equality：' +
        `expected=${expectedRoles.join(',')} actual=${actualRoles.join(',')}`,
    )
  }

  for (const role of Object.keys(contract.type.manifest_artifacts)) {
    if (!staticManifestDescriptorMatches(manifest.artifacts[role], expected.artifacts[role])) {
      fail(`manifest.artifacts.${role} 與 canonical static descriptor 漂移`)
    }
  }

  for (const [role, config] of Object.entries(contract.type.dynamic_manifest_artifacts)) {
    if (contract.episode < config.since_episode) continue
    const actual = manifest.artifacts[role]
    if (!actual || typeof actual !== 'object' || Array.isArray(actual)) {
      fail(`manifest.artifacts.${role} 必須是 planned placeholder 或 materialized object`)
    }
    if (actual.status === 'planned' && !isDeepStrictEqual(actual, expected.artifacts[role])) {
      fail(`manifest.artifacts.${role} planned placeholder 與 canonical contract 漂移`)
    }
  }

  return true
}

export function loadEpisodeContract({
  podcastDir,
  episodeArg,
  episodeTypesPath: explicitEpisodeTypesPath,
  episodeRegistryPath: explicitEpisodeRegistryPath,
}) {
  const episodeTypesPath = explicitEpisodeTypesPath
    ? path.resolve(explicitEpisodeTypesPath)
    : path.join(podcastDir, 'tools', 'episode-types.json')
  const episodeRegistryPath = explicitEpisodeRegistryPath
    ? path.resolve(explicitEpisodeRegistryPath)
    : path.join(podcastDir, 'episode-registry.json')
  const episodeTypes = readJson(episodeTypesPath, 'episode-types.json')
  const episodeRegistry = readJson(episodeRegistryPath, 'episode-registry.json')

  closedObject(episodeTypes.value, 'episode-types.json', {
    required: ['schema_version', 'types'],
    allowed: ['schema_version', 'types'],
  })
  if (episodeTypes.value.schema_version !== 1) fail('episode-types.json schema_version 必須是 1')
  closedObject(episodeTypes.value.types, 'episode-types.types', {
    allowed: Object.keys(episodeTypes.value.types),
  })
  if (!Object.keys(episodeTypes.value.types).length) fail('episode-types.types 不得為空')
  for (const [key, type] of Object.entries(episodeTypes.value.types)) validateType(type, key)

  closedObject(episodeRegistry.value, 'episode-registry.json', {
    required: ['schema_version', 'active_episode', 'episodes'],
    allowed: ['schema_version', 'active_episode', 'episodes'],
  })
  if (episodeRegistry.value.schema_version !== 1) fail('episode-registry.json schema_version 必須是 1')
  if (!/^ep\d+$/.test(episodeRegistry.value.active_episode)) {
    fail('episode-registry.active_episode 必須是 ep<N>')
  }
  closedObject(episodeRegistry.value.episodes, 'episode-registry.episodes', {
    allowed: Object.keys(episodeRegistry.value.episodes),
  })
  for (const [key, entry] of Object.entries(episodeRegistry.value.episodes)) {
    validateRegistryEntry(entry, key, episodeTypes.value.types)
  }
  if (!Object.hasOwn(episodeRegistry.value.episodes, episodeRegistry.value.active_episode)) {
    fail(`episode-registry.active_episode=${episodeRegistry.value.active_episode} 不在 episodes`)
  }

  const resolvedEpisodeArg = episodeArg === 'auto' ? episodeRegistry.value.active_episode : episodeArg
  if (!/^ep\d+$/.test(String(resolvedEpisodeArg ?? ''))) {
    fail(`集號要寫成 ep<N> 或 auto，收到「${String(resolvedEpisodeArg ?? '')}」`)
  }
  const registry = episodeRegistry.value.episodes[resolvedEpisodeArg]
  if (!registry) fail(`episode registry 裡 ${resolvedEpisodeArg} 不存在；禁止 fallback 奇偶或目錄名`)
  const type = episodeTypes.value.types[registry.slot_type]

  const contract = {
    episode: registry.episode,
    episodeArg: resolvedEpisodeArg,
    slotType: registry.slot_type,
    registry,
    type,
    sources: {
      episodeTypes: { path: episodeTypesPath, sha256: episodeTypes.sha256 },
      episodeRegistry: { path: episodeRegistryPath, sha256: episodeRegistry.sha256 },
    },
  }
  contract.legacySegmentProjection = legacySegmentProjectionForType(type)
  return contract
}
