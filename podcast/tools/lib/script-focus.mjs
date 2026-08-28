import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

export const SCRIPT_FOCUS_SCHEMA_VERSION = 'script-focus/v1'
export const SCRIPT_FOCUS_SINCE_EPISODE = 51

const FOCUS_MARKER = /^<!--\s*script-focus:topic=([a-z0-9][a-z0-9-]*)\s+role=([a-z0-9][a-z0-9-]*)\s*-->$/u
const COUNTED_STOCK_SET = /[0-9一二兩三四五六七八九十百]+檔(?!案)/gu
const ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/u
const SHA256_PATTERN = /^[a-f0-9]{64}$/u

class ScriptFocusContractError extends Error {
  constructor(message) {
    super(message)
    this.name = 'ScriptFocusContractError'
  }
}

function fail(message) {
  throw new ScriptFocusContractError(message)
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function closedObject(value, label, fields) {
  if (!isPlainObject(value)) fail(`${label} 必須是 object`)
  for (const field of fields) {
    if (!Object.hasOwn(value, field)) fail(`${label} 缺必要欄位 ${field}`)
  }
  const unknown = Object.keys(value).filter((field) => !fields.includes(field))
  if (unknown.length) fail(`${label} 有 schema 未宣告欄位：${unknown.join('、')}`)
}

function nonEmptyString(value, label, { minChars = 1 } = {}) {
  if (typeof value !== 'string' || value.trim().length < minChars) {
    fail(`${label} 必須是至少 ${minChars} 字的非空字串`)
  }
}

function id(value, label) {
  nonEmptyString(value, label)
  if (!ID_PATTERN.test(value)) fail(`${label} 只能用小寫英數與連字號`)
}

function stringArray(value, label, { minItems = 1, minChars = 1 } = {}) {
  if (!Array.isArray(value) || value.length < minItems) {
    fail(`${label} 至少要有 ${minItems} 項`)
  }
  value.forEach((item, index) => nonEmptyString(item, `${label}[${index}]`, { minChars }))
  const normalized = value.map(normalizeForMatch)
  if (new Set(normalized).size !== normalized.length) fail(`${label} 不得重複`)
}

function sha256(source) {
  return createHash('sha256').update(source).digest('hex')
}

function normalizeForMatch(source) {
  return String(source)
    .normalize('NFKC')
    .replace(/\[([^\]]+)\]\([^)]+\)/gu, '$1')
    .replace(/[`*_~]/gu, '')
    .replace(/\s/gu, '')
}

function parseChineseInteger(source) {
  if (/^\d+$/u.test(source)) return Number(source)
  const digit = new Map([
    ['一', 1], ['二', 2], ['兩', 2], ['三', 3], ['四', 4],
    ['五', 5], ['六', 6], ['七', 7], ['八', 8], ['九', 9],
  ])
  if (source === '十') return 10
  if (source.includes('百')) return null
  if (source.includes('十')) {
    const [tensSource, onesSource] = source.split('十')
    const tens = tensSource ? digit.get(tensSource) : 1
    const ones = onesSource ? digit.get(onesSource) : 0
    if (!Number.isInteger(tens) || !Number.isInteger(ones)) return null
    return tens * 10 + ones
  }
  return digit.get(source) ?? null
}

function countInTrigger(trigger, label) {
  const matches = [...normalizeForMatch(trigger).matchAll(COUNTED_STOCK_SET)]
  if (matches.length !== 1) fail(`${label} 必須恰好包含一個「N檔」數字集合`)
  const number = parseChineseInteger(matches[0][0].slice(0, -1))
  if (!Number.isInteger(number)) fail(`${label} 的檔數無法解析：${matches[0][0]}`)
  return number
}

function validateCountedSets(value) {
  if (!Array.isArray(value)) fail('script-focus-contract.json.counted_sets 必須是陣列')
  const ids = new Set()
  const triggers = new Set()
  for (const [index, countedSet] of value.entries()) {
    const label = `script-focus-contract.json.counted_sets[${index}]`
    closedObject(countedSet, label, ['id', 'triggers', 'expected_count', 'members'])
    id(countedSet.id, `${label}.id`)
    if (ids.has(countedSet.id)) fail(`${label}.id 不得重複：${countedSet.id}`)
    ids.add(countedSet.id)
    if (!Number.isInteger(countedSet.expected_count) || countedSet.expected_count < 2 || countedSet.expected_count > 20) {
      fail(`${label}.expected_count 必須是 2..20 的整數`)
    }
    stringArray(countedSet.triggers, `${label}.triggers`)
    stringArray(countedSet.members, `${label}.members`, { minItems: 2, minChars: 2 })
    if (countedSet.members.length !== countedSet.expected_count) {
      fail(`${label}.members 必須恰有 ${countedSet.expected_count} 檔，收到 ${countedSet.members.length} 檔`)
    }
    countedSet.triggers.forEach((trigger, triggerIndex) => {
      const triggerLabel = `${label}.triggers[${triggerIndex}]`
      const triggerCount = countInTrigger(trigger, triggerLabel)
      if (triggerCount !== countedSet.expected_count) {
        fail(`${triggerLabel} 說 ${triggerCount} 檔，但 expected_count 是 ${countedSet.expected_count}`)
      }
      const normalized = normalizeForMatch(trigger)
      if (triggers.has(normalized)) fail(`${triggerLabel} 與另一個 counted set 重複`)
      triggers.add(normalized)
    })
  }
  return triggers
}

function validateCountedSetExemptions(value, countedSetTriggers) {
  if (!Array.isArray(value)) fail('script-focus-contract.json.counted_set_exemptions 必須是陣列')
  const exemptions = new Set()
  for (const [index, exemption] of value.entries()) {
    const label = `script-focus-contract.json.counted_set_exemptions[${index}]`
    closedObject(exemption, label, ['trigger', 'reason'])
    nonEmptyString(exemption.trigger, `${label}.trigger`)
    countInTrigger(exemption.trigger, `${label}.trigger`)
    nonEmptyString(exemption.reason, `${label}.reason`, { minChars: 8 })
    const normalized = normalizeForMatch(exemption.trigger)
    if (countedSetTriggers.has(normalized)) fail(`${label}.trigger 已由 counted_sets 管理，不得同時豁免`)
    if (exemptions.has(normalized)) fail(`${label}.trigger 不得重複`)
    exemptions.add(normalized)
  }
}

function validateTopics(value) {
  if (!Array.isArray(value) || value.length === 0) {
    fail('script-focus-contract.json.topics 至少要宣告一個本集焦點主題')
  }
  const topicIds = new Set()
  const globalLabels = new Set()
  for (const [index, topic] of value.entries()) {
    const label = `script-focus-contract.json.topics[${index}]`
    closedObject(topic, label, ['id', 'labels', 'roles'])
    id(topic.id, `${label}.id`)
    if (topicIds.has(topic.id)) fail(`${label}.id 不得重複：${topic.id}`)
    topicIds.add(topic.id)
    stringArray(topic.labels, `${label}.labels`, { minChars: 2 })
    for (const [labelIndex, topicLabel] of topic.labels.entries()) {
      const normalized = normalizeForMatch(topicLabel)
      if (globalLabels.has(normalized)) fail(`${label}.labels[${labelIndex}] 與另一主題重複`)
      globalLabels.add(normalized)
    }
    if (!Array.isArray(topic.roles) || topic.roles.length === 0) {
      fail(`${label}.roles 至少要有一個角色`)
    }
    const roleIds = new Set()
    const anchors = new Set()
    const normalizedTopicLabels = new Set(topic.labels.map(normalizeForMatch))
    let requiredRoles = 0
    for (const [roleIndex, role] of topic.roles.entries()) {
      const roleLabel = `${label}.roles[${roleIndex}]`
      closedObject(role, roleLabel, ['id', 'required', 'new_information_any_of'])
      id(role.id, `${roleLabel}.id`)
      if (roleIds.has(role.id)) fail(`${roleLabel}.id 不得重複：${role.id}`)
      roleIds.add(role.id)
      if (typeof role.required !== 'boolean') fail(`${roleLabel}.required 必須是 boolean`)
      if (role.required) requiredRoles += 1
      stringArray(role.new_information_any_of, `${roleLabel}.new_information_any_of`, { minChars: 2 })
      for (const [anchorIndex, anchor] of role.new_information_any_of.entries()) {
        const normalized = normalizeForMatch(anchor)
        if (normalizedTopicLabels.has(normalized)) {
          fail(`${roleLabel}.new_information_any_of[${anchorIndex}] 不能只重複主題名稱「${anchor}」；必須是真正的新資訊錨點`)
        }
        if (anchors.has(normalized)) {
          fail(`${roleLabel}.new_information_any_of[${anchorIndex}] 已被同主題另一角色使用；不同角色必須有不同的新資訊錨點`)
        }
        anchors.add(normalized)
      }
    }
    if (requiredRoles === 0) fail(`${label}.roles 至少要有一個 required=true`)
  }
}

export function validateScriptFocusContract(contract, episodeArg) {
  closedObject(contract, 'script-focus-contract.json', [
    'schema_version',
    'episode',
    'draft_sha256',
    'counted_sets',
    'counted_set_exemptions',
    'topics',
  ])
  if (contract.schema_version !== SCRIPT_FOCUS_SCHEMA_VERSION) {
    fail(`script-focus-contract.json.schema_version 必須是 ${SCRIPT_FOCUS_SCHEMA_VERSION}`)
  }
  if (contract.episode !== episodeArg) {
    fail(`script-focus-contract.json.episode 必須是 ${episodeArg}，不可跨集沿用`)
  }
  if (typeof contract.draft_sha256 !== 'string' || !SHA256_PATTERN.test(contract.draft_sha256)) {
    fail('script-focus-contract.json.draft_sha256 必須是 64 碼小寫 SHA256')
  }
  const triggers = validateCountedSets(contract.counted_sets)
  validateCountedSetExemptions(contract.counted_set_exemptions, triggers)
  validateTopics(contract.topics)
  return contract
}

function removeHtmlComments(line, state) {
  let rest = line
  let visible = ''
  while (rest.length > 0) {
    if (state.inComment) {
      const end = rest.indexOf('-->')
      if (end === -1) return visible
      rest = rest.slice(end + 3)
      state.inComment = false
      continue
    }
    const start = rest.indexOf('<!--')
    if (start === -1) return visible + rest
    visible += rest.slice(0, start)
    rest = rest.slice(start + 4)
    const end = rest.indexOf('-->')
    if (end === -1) {
      state.inComment = true
      return visible
    }
    rest = rest.slice(end + 3)
  }
  return visible
}

export function extractSpokenUnits(source) {
  const units = []
  const orphanMarkers = []
  const pendingMarkers = []
  const commentState = { inComment: false }
  let fence = null
  let current = null

  function flush() {
    if (!current?.parts.length) {
      current = null
      return
    }
    units.push({
      text: current.parts.join(' ').trim(),
      markers: current.markers,
      startLine: current.startLine,
    })
    current = null
  }

  const lines = source.replace(/\r\n?/gu, '\n').split('\n')
  for (const [index, rawLine] of lines.entries()) {
    const trimmed = rawLine.trim()
    const fenceMarker = trimmed.match(/^(`{3,}|~{3,})/u)?.[1] ?? null
    if (fence !== null) {
      if (fenceMarker && fenceMarker[0] === fence.character && fenceMarker.length >= fence.length) fence = null
      continue
    }
    if (fenceMarker) {
      flush()
      fence = { character: fenceMarker[0], length: fenceMarker.length }
      continue
    }

    const focus = trimmed.match(FOCUS_MARKER)
    if (focus) {
      flush()
      pendingMarkers.push({ topic: focus[1], role: focus[2], line: index + 1 })
      continue
    }

    let visible = removeHtmlComments(rawLine, commentState).trim()
    if (/^#{1,6}\s+/u.test(visible) || /^(?:-{3,}|\*{3,}|_{3,})$/u.test(visible)) {
      flush()
      continue
    }
    if (!visible) {
      flush()
      continue
    }
    visible = visible.replace(/^>\s?/u, '')
    const listItem = visible.match(/^(?:[-*+]|\d+[.)])\s+(.*)$/u)
    if (listItem) {
      flush()
      visible = listItem[1]
      current = { parts: [], markers: pendingMarkers.splice(0), startLine: index + 1 }
      current.parts.push(visible)
      flush()
      continue
    }
    if (current === null) {
      current = { parts: [], markers: pendingMarkers.splice(0), startLine: index + 1 }
    }
    current.parts.push(visible)
  }
  flush()
  orphanMarkers.push(...pendingMarkers)
  return { units, orphanMarkers }
}

function allLiteralRanges(haystack, needles) {
  const ranges = []
  for (const needle of needles) {
    const normalizedNeedle = normalizeForMatch(needle)
    let cursor = 0
    while (cursor <= haystack.length - normalizedNeedle.length) {
      const start = haystack.indexOf(normalizedNeedle, cursor)
      if (start === -1) break
      ranges.push({ start, end: start + normalizedNeedle.length })
      cursor = start + Math.max(normalizedNeedle.length, 1)
    }
  }
  return ranges
}

function snippet(source, max = 72) {
  const compact = source.replace(/\s+/gu, ' ').trim()
  return compact.length <= max ? compact : `${compact.slice(0, max)}…`
}

function inspectCountedSets(contract, units) {
  const issues = []
  const triggers = contract.counted_sets.flatMap((item) => item.triggers)
  const exemptions = contract.counted_set_exemptions.map((item) => item.trigger)

  for (const unit of units) {
    const normalized = normalizeForMatch(unit.text)
    const coveredRanges = allLiteralRanges(normalized, [...triggers, ...exemptions])
    for (const match of normalized.matchAll(COUNTED_STOCK_SET)) {
      const start = match.index
      const end = start + match[0].length
      const covered = coveredRanges.some((range) => start >= range.start && end <= range.end)
      if (!covered) {
        issues.push(
          `draft.md 第 ${unit.startLine} 行有未登錄的數字集合「${match[0]}」：請在 script-focus-contract.json 的 counted_sets 具名成分，或以 counted_set_exemptions 寫清楚為何不是股票集合。原文：「${snippet(unit.text)}」`,
        )
      }
    }
  }

  for (const countedSet of contract.counted_sets) {
    const first = units.find((unit) => {
      const normalized = normalizeForMatch(unit.text)
      return countedSet.triggers.some((trigger) => normalized.includes(normalizeForMatch(trigger)))
    })
    if (!first) {
      issues.push(`draft.md 沒有出現 counted set「${countedSet.id}」的任何 trigger：${countedSet.triggers.join('／')}`)
      continue
    }
    const normalized = normalizeForMatch(first.text)
    const missing = countedSet.members.filter((member) => !normalized.includes(normalizeForMatch(member)))
    if (missing.length) {
      issues.push(
        `「${countedSet.triggers[0]}」第一次出現時，請在同一口播段直接講完${countedSet.members.join('、')}；目前缺：${missing.join('、')}（draft.md 第 ${first.startLine} 行）`,
      )
    }
  }
  return issues
}

function inspectTopics(contract, units, orphanMarkers) {
  const issues = []
  const topics = new Map(contract.topics.map((topic) => [topic.id, topic]))

  for (const marker of orphanMarkers) {
    issues.push(`draft.md 第 ${marker.line} 行的 focus marker 後面沒有口播段：topic=${marker.topic} role=${marker.role}`)
  }

  for (const unit of units) {
    for (const marker of unit.markers) {
      const topic = topics.get(marker.topic)
      if (!topic) {
        issues.push(`draft.md 第 ${marker.line} 行使用未在 contract 宣告的 topic=${marker.topic}`)
        continue
      }
      if (!topic.roles.some((role) => role.id === marker.role)) {
        issues.push(`draft.md 第 ${marker.line} 行的 topic=${marker.topic} 沒有 role=${marker.role}`)
      }
      const normalized = normalizeForMatch(unit.text)
      if (!topic.labels.some((label) => normalized.includes(normalizeForMatch(label)))) {
        issues.push(`draft.md 第 ${marker.line} 行的 focus marker 沒有綁到「${topic.labels.join('／')}」口播內容`)
      }
    }
  }

  for (const topic of contract.topics) {
    const roles = new Map(topic.roles.map((role) => [role.id, role]))
    const occurrences = units.filter((unit) => {
      const normalized = normalizeForMatch(unit.text)
      return topic.labels.some((label) => normalized.includes(normalizeForMatch(label)))
    })
    if (occurrences.length === 0) {
      issues.push(`draft.md 沒有出現 focus topic「${topic.labels.join('／')}」；contract 不可沿用過期主題`)
      continue
    }

    const roleUses = new Map()
    const spokenByRole = new Map()
    for (const [occurrenceIndex, unit] of occurrences.entries()) {
      const markers = unit.markers.filter((marker) => marker.topic === topic.id)
      if (markers.length === 0) {
        issues.push(
          `「${topic.labels[0]}」第 ${occurrenceIndex + 1} 個口播段沒有角色標記；請在段前加 <!-- script-focus:topic=${topic.id} role=<角色> -->，或刪掉沒有新資訊的重複段（draft.md 第 ${unit.startLine} 行）`,
        )
        continue
      }
      if (markers.length > 1) {
        issues.push(`「${topic.labels[0]}」同一口播段只能有一個角色，draft.md 第 ${unit.startLine} 行收到 ${markers.length} 個`)
        continue
      }
      const marker = markers[0]
      const role = roles.get(marker.role)
      if (!role) continue
      roleUses.set(role.id, (roleUses.get(role.id) ?? 0) + 1)
      const normalized = normalizeForMatch(unit.text)
      const addsInformation = role.new_information_any_of.some((anchor) => (
        normalized.includes(normalizeForMatch(anchor))
      ))
      if (!addsInformation) {
        issues.push(
          `「${topic.labels[0]}」的 ${role.id} 段沒有新增該角色資訊；同段至少要講到：${role.new_information_any_of.join('／')}（draft.md 第 ${unit.startLine} 行）`,
        )
      }
      const previous = spokenByRole.get(role.id)
      if (previous === normalized) {
        issues.push(`「${topic.labels[0]}」的 ${role.id} 段逐字重複；保留一段即可（draft.md 第 ${unit.startLine} 行）`)
      }
      spokenByRole.set(role.id, normalized)
    }

    for (const role of topic.roles) {
      const uses = roleUses.get(role.id) ?? 0
      if (uses > 1) {
        issues.push(`「${topic.labels[0]}」的角色 ${role.id} 出現 ${uses} 段；同一角色最多一次，後面若沒有新角色就刪掉`)
      }
      if (role.required && uses === 0) {
        issues.push(`「${topic.labels[0]}」缺必要角色 ${role.id}`)
      }
    }
  }
  return issues
}

export function inspectScriptFocus({ episodeDir, episodeArg }) {
  const match = String(episodeArg).toLowerCase().match(/^ep(\d+)$/u)
  if (!match) return [`episode 必須是 ep<N>，收到 ${String(episodeArg)}`]
  const episode = Number(match[1])
  if (episode < SCRIPT_FOCUS_SINCE_EPISODE) return []

  const draftFile = path.join(episodeDir, 'draft.md')
  let draft
  try {
    draft = fs.readFileSync(draftFile, 'utf8')
  } catch (error) {
    return [`draft.md 無法讀取：${error.message}`]
  }
  const contractFile = path.join(episodeDir, 'script-focus-contract.json')
  let contract
  try {
    contract = JSON.parse(fs.readFileSync(contractFile, 'utf8'))
  } catch (error) {
    const prefix = error instanceof SyntaxError ? 'JSON 解析失敗' : '無法讀取'
    return [`缺有效的 script-focus-contract.json（EP51 起錄音前必填）：${prefix}：${error.message}`]
  }
  try {
    validateScriptFocusContract(contract, String(episodeArg).toLowerCase())
  } catch (error) {
    return [error.message]
  }

  const issues = []
  const currentDraftSha = sha256(draft)
  if (contract.draft_sha256 !== currentDraftSha) {
    issues.push(
      `script-focus-contract.json 沒有綁到 current draft.md；目前 SHA256=${currentDraftSha}。請先重審數字集合與主題角色，再更新 draft_sha256`,
    )
  }
  const { units, orphanMarkers } = extractSpokenUnits(draft)
  issues.push(...inspectCountedSets(contract, units))
  issues.push(...inspectTopics(contract, units, orphanMarkers))
  return issues
}

export function currentDraftSha256(episodeDir) {
  return sha256(fs.readFileSync(path.join(episodeDir, 'draft.md'), 'utf8'))
}
