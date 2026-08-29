import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

const HEX64 = /^[0-9a-f]{64}$/
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const STOCK_ID = /^\d{4,6}[A-Z]?$/
const REQUIRED_TOP_LEVEL = [
  'episode',
  'status',
  'issued_at',
  'evidence_as_of',
  'window',
  'policy',
  'source_hashes',
  'thesis',
  'roles',
  'card_projection',
]
const REQUIRED_WINDOW_FIELDS = [
  'evidence_start',
  'evidence_end',
  'entry_date',
  'evaluation_start',
  'evaluation_end',
  'timezone',
]
const REQUIRED_SOURCE_ROLES = ['research', 'scan', 'tdcc']
const REQUIRED_CALL_FIELDS = [
  'why_now',
  'why_this',
  'catalyst',
  'invalidation',
  'counter_evidence',
]
const REQUIRED_PUBLIC_ROW_FIELDS = [
  'public_role',
  'public_status',
  'card_signal',
  'display_quadrant',
  'name',
  'evidence',
]
const FINALIZATION_FIELDS = [
  'episode',
  'issuance_sha256',
  'source_hashes',
  'exact_call_ids',
  'exact_comparison_stock_ids',
  'exact_projection_order',
]

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`
  if (isPlainObject(value)) {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`
  }
  return JSON.stringify(value)
}

export function sha256File(file) {
  return createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}

function hasSubstance(value) {
  if (typeof value === 'string') return value.trim().length > 0
  if (Array.isArray(value)) return value.length > 0 && value.every(hasSubstance)
  if (isPlainObject(value)) return Object.keys(value).length > 0
  return value !== null && value !== undefined
}

function normalizedEpisode(value) {
  const match = String(value ?? '').trim().match(/^ep(\d+)$/i)
  return match ? `EP${Number(match[1])}` : null
}

function validDate(value) {
  if (!ISO_DATE.test(String(value ?? ''))) return false
  const parsed = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

function projectionProblem(item, index) {
  if (!isPlainObject(item)) return `card_projection[${index}] 必須是 {kind,id}`
  if (!['ambush', 'comparison'].includes(item.kind)) {
    return `card_projection[${index}].kind 必須是 ambush 或 comparison`
  }
  if (typeof item.id !== 'string' || item.id.trim() === '') {
    return `card_projection[${index}].id 不得為空`
  }
  const keys = Object.keys(item).sort()
  if (stableJson(keys) !== stableJson(['id', 'kind'])) {
    return `card_projection[${index}] 只能含 kind、id；顯示文案不得成為第二選股母體`
  }
  return null
}

function safeEpisodeFile(episodeDir, rel, label, errors) {
  if (typeof rel !== 'string' || rel.trim() === '') {
    errors.push(`${label}.path 不得為空`)
    return null
  }
  if (path.isAbsolute(rel)) {
    errors.push(`${label}.path 必須是 episode-relative path，不得使用絕對路徑：${rel}`)
    return null
  }
  const root = path.resolve(episodeDir)
  const target = path.resolve(root, rel)
  const relative = path.relative(root, target)
  if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    errors.push(`${label}.path 逃出 episodeDir：${rel}`)
    return null
  }
  if (!fs.existsSync(target)) {
    errors.push(`${label}.path 找不到檔案：${rel}`)
    return null
  }
  try {
    const realRoot = fs.realpathSync(root)
    const realTarget = fs.realpathSync(target)
    const realRelative = path.relative(realRoot, realTarget)
    if (realRelative === '..' || realRelative.startsWith(`..${path.sep}`) || path.isAbsolute(realRelative)) {
      errors.push(`${label}.path 的 symlink 逃出 episodeDir：${rel}`)
      return null
    }
  } catch (error) {
    errors.push(`${label}.path 無法解析：${rel}（${error.message}）`)
    return null
  }
  return target
}

function validateDates(issuance, errors) {
  for (const field of ['issued_at', 'evidence_as_of']) {
    if (!validDate(issuance[field])) errors.push(`${field} 必須是有效 YYYY-MM-DD：${issuance[field] ?? '(missing)'}`)
  }
  if (!isPlainObject(issuance.window)) {
    errors.push('window 必須是物件')
    return
  }
  for (const field of REQUIRED_WINDOW_FIELDS) {
    if (!(field in issuance.window)) errors.push(`window 缺必填欄 ${field}`)
  }
  for (const field of REQUIRED_WINDOW_FIELDS.filter((field) => field !== 'timezone')) {
    if (!validDate(issuance.window[field])) {
      errors.push(`window.${field} 必須是有效 YYYY-MM-DD：${issuance.window[field] ?? '(missing)'}`)
    }
  }
  if (issuance.window.timezone !== 'Asia/Taipei') {
    errors.push(`window.timezone 必須是 Asia/Taipei：${issuance.window.timezone ?? '(missing)'}`)
  }
  if (
    validDate(issuance.evidence_as_of)
    && validDate(issuance.window.evidence_end)
    && issuance.evidence_as_of !== issuance.window.evidence_end
  ) {
    errors.push(`evidence_as_of 必須等於 window.evidence_end：${issuance.evidence_as_of} != ${issuance.window.evidence_end}`)
  }
  const ordered = [
    ['window.evidence_start', issuance.window.evidence_start],
    ['window.evidence_end', issuance.window.evidence_end],
    ['window.entry_date', issuance.window.entry_date],
    ['window.evaluation_start', issuance.window.evaluation_start],
    ['window.evaluation_end', issuance.window.evaluation_end],
  ]
  if (ordered.every(([, value]) => validDate(value))) {
    for (let i = 1; i < ordered.length; i += 1) {
      const [leftName, left] = ordered[i - 1]
      const [rightName, right] = ordered[i]
      const strictlyLater = rightName === 'window.evaluation_start'
      if ((strictlyLater && left >= right) || (!strictlyLater && left > right)) {
        errors.push(`日期窗順序錯誤：${leftName}=${left} ${strictlyLater ? '必須早於' : '不得晚於'} ${rightName}=${right}`)
      }
    }
  }
  if (
    validDate(issuance.issued_at)
    && validDate(issuance.window.evaluation_start)
    && issuance.issued_at >= issuance.window.evaluation_start
  ) {
    errors.push(`issued_at=${issuance.issued_at} 必須早於 evaluation_start=${issuance.window.evaluation_start}`)
  }
}

function validatePolicy(issuance, errors) {
  const policy = issuance.policy
  if (!isPlainObject(policy)) {
    errors.push('policy 必須是物件')
    return []
  }
  for (const field of [
    'id',
    'version',
    'frozen_at',
    'peer_set',
    'lane',
    'formal_scanner_role',
    'formal_scanner_alpha_included',
  ]) {
    if (!(field in policy)) errors.push(`policy 缺必填欄 ${field}`)
  }
  for (const field of ['id', 'version']) {
    if (typeof policy[field] !== 'string' || policy[field].trim() === '') errors.push(`policy.${field} 不得為空`)
  }
  if (!validDate(policy.frozen_at)) errors.push(`policy.frozen_at 必須是有效 YYYY-MM-DD：${policy.frozen_at ?? '(missing)'}`)
  if (policy.lane !== 'thesis_led_editorial') {
    errors.push(`policy.lane 必須明寫 thesis_led_editorial：${policy.lane ?? '(missing)'}`)
  }
  if (policy.formal_scanner_role !== 'evidence_only') {
    errors.push(`policy.formal_scanner_role 必須明寫 evidence_only：${policy.formal_scanner_role ?? '(missing)'}`)
  }
  if (policy.formal_scanner_alpha_included !== false) {
    errors.push('policy.formal_scanner_alpha_included 必須明寫 false；編輯選股不得灌入正式 scanner alpha')
  }
  if (
    validDate(policy.frozen_at)
    && validDate(issuance.issued_at)
    && policy.frozen_at > issuance.issued_at
  ) {
    errors.push(`policy.frozen_at=${policy.frozen_at} 不得晚於 issued_at=${issuance.issued_at}`)
  }
  if (
    validDate(policy.frozen_at)
    && validDate(issuance.window?.evaluation_start)
    && policy.frozen_at >= issuance.window.evaluation_start
  ) {
    errors.push(`policy.frozen_at=${policy.frozen_at} 必須早於 evaluation_start=${issuance.window.evaluation_start}，禁止看完結果再改尺`)
  }
  if (!Array.isArray(policy.peer_set)) {
    errors.push('policy.peer_set 必須是 stock_id array')
    return []
  }
  const peerSet = policy.peer_set.map(String)
  const seen = new Set()
  for (const stockId of peerSet) {
    if (!STOCK_ID.test(stockId)) errors.push(`policy.peer_set 含非法 stock_id：${stockId}`)
    if (seen.has(stockId)) errors.push(`policy.peer_set 重複 stock_id：${stockId}`)
    seen.add(stockId)
  }
  return peerSet
}

function validatePublicRow(row, label, errors) {
  for (const field of REQUIRED_PUBLIC_ROW_FIELDS) {
    if (!(field in row)) errors.push(`${label} 缺公開角色必填欄 ${field}`)
  }
  for (const field of ['public_role', 'public_status', 'card_signal', 'name']) {
    if (typeof row[field] !== 'string' || row[field].trim() === '') errors.push(`${label}.${field} 不得為空`)
  }
  if (!Number.isInteger(row.display_quadrant) || row.display_quadrant < 1 || row.display_quadrant > 4) {
    errors.push(`${label}.display_quadrant 必須是 1–4 的整數：${row.display_quadrant ?? '(missing)'}`)
  }
  if (!isPlainObject(row.evidence)) {
    errors.push(`${label}.evidence 必須是物件`)
    return
  }
  for (const field of ['weekly_return_pct', 'week_high_return_pct']) {
    if (!Number.isFinite(row.evidence[field])) {
      errors.push(`${label}.evidence.${field} 必須是 finite number：${row.evidence[field] ?? '(missing)'}`)
    }
  }
  const cardSignalNumberFields = row.evidence.card_signal_number_fields
  if (!Array.isArray(cardSignalNumberFields)) {
    errors.push(`${label}.evidence.card_signal_number_fields 必須是 array；卡面百分比不得靠自由文字手填`)
    return
  }
  const percentTokens = [...String(row.card_signal ?? '').matchAll(/([+-]?\d+(?:\.\d+)?)\s*[%％]/gu)]
    .map((match) => ({
      raw: match[1],
      value: Number(match[1]),
      decimals: match[1].split('.')[1]?.length ?? 0,
    }))
  if (percentTokens.length !== cardSignalNumberFields.length) {
    errors.push(
      `${label}.card_signal 百分比數量=${percentTokens.length}`
      + `，但 evidence.card_signal_number_fields 宣告=${cardSignalNumberFields.length}`,
    )
    return
  }
  for (const [index, field] of cardSignalNumberFields.entries()) {
    if (typeof field !== 'string' || field.trim() === '') {
      errors.push(`${label}.evidence.card_signal_number_fields[${index}] 必須是非空欄名`)
      continue
    }
    const evidenceValue = row.evidence[field]
    if (!Number.isFinite(evidenceValue)) {
      errors.push(`${label}.evidence.${field} 必須是 finite number，才能支撐 card_signal 第 ${index + 1} 個百分比`)
      continue
    }
    const token = percentTokens[index]
    const expected = Number(evidenceValue.toFixed(token.decimals))
    if (!Number.isFinite(token.value) || Math.abs(token.value - expected) > 1e-9) {
      errors.push(
        `${label}.card_signal 第 ${index + 1} 個百分比=${token.raw}%`
        + ` 與 evidence.${field}=${evidenceValue} 按 ${token.decimals} 位小數顯示不一致`,
      )
    }
  }
}

function validateThesis(issuance, errors) {
  if (!isPlainObject(issuance.thesis)) {
    errors.push('thesis 必須是物件')
    return
  }
  for (const field of ['id', 'sector', 'claim']) {
    if (!hasSubstance(issuance.thesis[field])) errors.push(`thesis.${field} 不得為空`)
  }
}

function validateRoles(issuance, peerSet, errors) {
  const roles = issuance.roles
  if (!isPlainObject(roles)) {
    errors.push('roles 必須是物件')
    return { ambush: [], comparisons: [] }
  }
  for (const field of ['ambush_candidates', 'comparisons']) {
    if (!Array.isArray(roles[field])) errors.push(`roles.${field} 必須是 array`)
  }
  const ambush = Array.isArray(roles.ambush_candidates) ? roles.ambush_candidates : []
  const comparisons = Array.isArray(roles.comparisons) ? roles.comparisons : []
  if (ambush.length > 2) {
    errors.push(`roles.ambush_candidates 最多 2 檔；0 檔合法，不得為了填版硬塞（目前 ${ambush.length} 檔）`)
  }
  const callIds = new Set()
  const stockIds = new Set()
  const episode = normalizedEpisode(issuance.episode)
  for (const [index, call] of ambush.entries()) {
    const label = `roles.ambush_candidates[${index}]`
    if (!isPlainObject(call)) {
      errors.push(`${label} 必須是物件`)
      continue
    }
    validatePublicRow(call, label, errors)
    if (call.scored !== true) errors.push(`${label}.scored 必須明寫 true`)
    if (call.is_recommendation !== true) errors.push(`${label}.is_recommendation 必須明寫 true`)
    if (call.selection_lane !== 'thesis_led_editorial') {
      errors.push(`${label}.selection_lane 必須明寫 thesis_led_editorial：${call.selection_lane ?? '(missing)'}`)
    }
    if (!isPlainObject(call.model_eligibility)) {
      errors.push(`${label}.model_eligibility 必須是物件`)
    } else {
      if (call.model_eligibility.formal_model_eligible !== false) {
        errors.push(`${label}.model_eligibility.formal_model_eligible 必須明寫 false`)
      }
      if (call.model_eligibility.contributes_to_formal_model_alpha !== false) {
        errors.push(`${label}.model_eligibility.contributes_to_formal_model_alpha 必須明寫 false`)
      }
      if (!hasSubstance(call.model_eligibility.exclusion_reason)) {
        errors.push(`${label}.model_eligibility.exclusion_reason 不得為空`)
      }
    }
    if (!STOCK_ID.test(String(call.stock_id ?? ''))) errors.push(`${label}.stock_id 非法：${call.stock_id ?? '(missing)'}`)
    const expectedCallId = episode && call.stock_id ? `${episode}-${call.stock_id}` : null
    if (typeof call.call_id !== 'string' || call.call_id.trim() === '') {
      errors.push(`${label}.call_id 不得為空`)
    } else {
      if (expectedCallId && call.call_id !== expectedCallId) {
        errors.push(`${label}.call_id 必須等於 ${expectedCallId}：${call.call_id}`)
      }
      if (callIds.has(call.call_id)) errors.push(`正式 call_id 重複：${call.call_id}`)
      callIds.add(call.call_id)
    }
    const stockId = String(call.stock_id ?? '')
    if (stockIds.has(stockId)) errors.push(`正式 stock_id 重複：${stockId}`)
    stockIds.add(stockId)
    for (const field of REQUIRED_CALL_FIELDS) {
      if (!hasSubstance(call[field])) errors.push(`${label}.${field} 是正式 call 必填，且不得為空`)
    }
  }
  const comparisonIds = new Set()
  for (const [index, row] of comparisons.entries()) {
    const label = `roles.comparisons[${index}]`
    if (!isPlainObject(row)) {
      errors.push(`${label} 必須是物件`)
      continue
    }
    validatePublicRow(row, label, errors)
    const stockId = String(row.stock_id ?? '')
    if (!STOCK_ID.test(stockId)) errors.push(`${label}.stock_id 非法：${row.stock_id ?? '(missing)'}`)
    if (row.scored !== false) errors.push(`${label}.scored 必須明寫 false；比較列不得偷進計分母體`)
    if (row.is_recommendation !== false) errors.push(`${label}.is_recommendation 必須明寫 false；比較列不得冒充推薦`)
    if (comparisonIds.has(stockId)) errors.push(`comparison stock_id 重複：${stockId}`)
    comparisonIds.add(stockId)
    if (stockIds.has(stockId)) errors.push(`${stockId} 同時出現在正式 call 與 comparison，角色不唯一`)
  }
  const peerIds = new Set(peerSet)
  for (const stockId of [...stockIds, ...comparisonIds]) {
    if (stockId && !peerIds.has(stockId)) errors.push(`${stockId} 在公開角色內，但不在 policy.peer_set`)
  }
  return { ambush, comparisons }
}

function validateProjection(issuance, roleRows, errors) {
  if (!Array.isArray(issuance.card_projection)) {
    errors.push('card_projection 必須是 array')
    return []
  }
  const projection = issuance.card_projection
  for (const [index, item] of projection.entries()) {
    const problem = projectionProblem(item, index)
    if (problem) errors.push(problem)
  }
  const expectedKeys = [
    ...roleRows.ambush.map((call) => `ambush:${call.call_id}`),
    ...roleRows.comparisons.map((row) => `comparison:${row.stock_id}`),
  ]
  const actualKeys = projection.map((item) => `${item?.kind}:${item?.id}`)
  const expectedSet = new Set(expectedKeys)
  const actualSet = new Set(actualKeys)
  if (actualSet.size !== actualKeys.length) errors.push('card_projection 有重複列')
  for (const key of expectedKeys) {
    if (!actualSet.has(key)) errors.push(`card_projection 缺角色：${key}`)
  }
  for (const key of actualKeys) {
    if (!expectedSet.has(key)) errors.push(`card_projection 新增未授權角色：${key}`)
  }
  return projection
}

function validateSourceHashes(episodeDir, issuance, peerSet, roleRows, errors) {
  const sourceHashes = issuance.source_hashes
  if (!isPlainObject(sourceHashes)) {
    errors.push('source_hashes 必須是物件')
    return
  }
  for (const role of REQUIRED_SOURCE_ROLES) {
    if (!(role in sourceHashes)) errors.push(`source_hashes 缺必填來源 ${role}`)
  }
  const resolved = new Map()
  for (const [role, descriptor] of Object.entries(sourceHashes)) {
    const label = `source_hashes.${role}`
    if (!isPlainObject(descriptor)) {
      errors.push(`${label} 必須是 {path,sha256}`)
      continue
    }
    if (!HEX64.test(String(descriptor.sha256 ?? ''))) errors.push(`${label}.sha256 必須是 64 位小寫 sha256`)
    const target = safeEpisodeFile(episodeDir, descriptor.path, label, errors)
    if (!target) continue
    resolved.set(role, target)
    const actual = sha256File(target)
    if (HEX64.test(String(descriptor.sha256 ?? '')) && actual !== descriptor.sha256) {
      errors.push(`${label} hash drift：finalized=${descriptor.sha256} actual=${actual} path=${descriptor.path}`)
    }
  }
  const tdccPath = resolved.get('tdcc')
  if (!tdccPath) return
  let tdcc
  try {
    tdcc = JSON.parse(fs.readFileSync(tdccPath, 'utf8'))
  } catch (error) {
    errors.push(`TDCC source 無法解析 JSON：${error.message}`)
    return
  }
  if (!Array.isArray(tdcc.stocks)) {
    errors.push('TDCC source.stocks 必須是 array')
    return
  }
  if (tdcc.episode && normalizedEpisode(tdcc.episode) !== normalizedEpisode(issuance.episode)) {
    errors.push(`TDCC source episode 不一致：${tdcc.episode} != ${issuance.episode}`)
  }
  const byStock = new Map()
  for (const [index, row] of tdcc.stocks.entries()) {
    const stockId = String(row?.stock_id ?? '')
    if (byStock.has(stockId)) errors.push(`TDCC source.stocks 重複 stock_id：${stockId}`)
    byStock.set(stockId, { row, index })
  }
  const publicRoleByStock = new Map([
    ...roleRows.ambush,
    ...roleRows.comparisons,
  ].map((row) => [String(row?.stock_id ?? ''), row]))
  for (const stockId of peerSet) {
    const found = byStock.get(stockId)
    if (!found) {
      errors.push(`TDCC peer coverage 缺檔：policy.peer_set 的 ${stockId} 不在 TDCC source.stocks`)
      continue
    }
    const observations = Array.isArray(found.row.observations) ? found.row.observations : []
    const observationByDate = new Map()
    for (const observation of observations) {
      const date = observation?.date
      if (observationByDate.has(date)) errors.push(`TDCC ${stockId} observation 日期重複：${date ?? '(missing)'}`)
      observationByDate.set(date, observation)
    }
    const publicRole = publicRoleByStock.get(stockId)
    for (const [field, evidenceField] of [
      ['evidence_start', 'tdcc_start_pct'],
      ['evidence_end', 'tdcc_end_pct'],
    ]) {
      const date = issuance.window?.[field]
      const observation = observationByDate.get(date)
      if (validDate(date) && !observation) {
        errors.push(`TDCC peer coverage 不完整：${stockId} 缺 ${field}=${date} observation`)
        continue
      }
      if (!publicRole) continue
      const sourceValue = observation?.computed_large_holder_pct
      const publicValue = publicRole.evidence?.[evidenceField]
      if (!Number.isFinite(sourceValue)) {
        errors.push(`TDCC ${stockId} ${date} computed_large_holder_pct 必須是 finite number`)
      }
      if (!Number.isFinite(publicValue)) {
        errors.push(`公開角色 ${stockId}.evidence.${evidenceField} 必須是 finite number`)
      }
      if (
        Number.isFinite(sourceValue)
        && Number.isFinite(publicValue)
        && Math.abs(sourceValue - publicValue) > 1e-9
      ) {
        errors.push(
          `TDCC 公開值漂移：${stockId}.evidence.${evidenceField}=${publicValue}`
          + `，但 ${date} source=${sourceValue}`,
        )
      }
    }
  }
}

function validateFinalization(episodeDir, issuance, finalization, roleRows, projection, errors) {
  if (!isPlainObject(finalization)) {
    errors.push('public-issuance-finalization 必須是物件')
    return null
  }
  for (const field of FINALIZATION_FIELDS) {
    if (!(field in finalization)) errors.push(`public-issuance-finalization 缺必填欄 ${field}`)
  }
  if (normalizedEpisode(finalization.episode) !== normalizedEpisode(issuance.episode)) {
    errors.push(`finalization.episode 不一致：${finalization.episode ?? '(missing)'} != ${issuance.episode}`)
  }
  const issuancePath = path.join(episodeDir, 'public-issuance.json')
  let actualIssuanceHash = null
  if (!fs.existsSync(issuancePath)) {
    errors.push('找不到 public-issuance.json，無法驗 issuance_sha256')
  } else {
    actualIssuanceHash = sha256File(issuancePath)
    try {
      const diskIssuance = JSON.parse(fs.readFileSync(issuancePath, 'utf8'))
      if (stableJson(diskIssuance) !== stableJson(issuance)) {
        errors.push('傳入的 issuance 與 episodeDir/public-issuance.json 不一致')
      }
    } catch (error) {
      errors.push(`public-issuance.json 無法解析：${error.message}`)
    }
    if (finalization.issuance_sha256 !== actualIssuanceHash) {
      errors.push(`finalization.issuance_sha256 drift：finalized=${finalization.issuance_sha256 ?? '(missing)'} actual=${actualIssuanceHash}`)
    }
  }
  if (stableJson(finalization.source_hashes) !== stableJson(issuance.source_hashes)) {
    errors.push('finalization.source_hashes 未 exact bind public-issuance.source_hashes')
  }
  const exactCallIds = roleRows.ambush.map((call) => call.call_id)
  const exactComparisonIds = roleRows.comparisons.map((row) => String(row.stock_id))
  if (stableJson(finalization.exact_call_ids) !== stableJson(exactCallIds)) {
    errors.push(`finalization.exact_call_ids 未 exact bind 正式 call 順序：want=${stableJson(exactCallIds)} got=${stableJson(finalization.exact_call_ids)}`)
  }
  if (stableJson(finalization.exact_comparison_stock_ids) !== stableJson(exactComparisonIds)) {
    errors.push(`finalization.exact_comparison_stock_ids 未 exact bind comparison 順序：want=${stableJson(exactComparisonIds)} got=${stableJson(finalization.exact_comparison_stock_ids)}`)
  }
  if (stableJson(finalization.exact_projection_order) !== stableJson(projection)) {
    errors.push('finalization.exact_projection_order 未 exact bind card_projection（含角色、成員與順序）')
  }
  return actualIssuanceHash
}

function cardDataProjection(cardData) {
  if (Array.isArray(cardData?.public_issuance_projection)) return cardData.public_issuance_projection
  if (Array.isArray(cardData?.public_issuance?.projection)) return cardData.public_issuance.projection
  if (Array.isArray(cardData?.public_issuance?.card_projection)) return cardData.public_issuance.card_projection
  return null
}

function validateCardData(cardData, issuance, finalization, projection, issuanceHash, errors) {
  if (cardData === undefined || cardData === null) return
  if (!isPlainObject(cardData)) {
    errors.push('cardData 必須是物件')
    return
  }
  if (cardData.episode && normalizedEpisode(cardData.episode) !== normalizedEpisode(issuance.episode)) {
    errors.push(`cardData.episode 不一致：${cardData.episode} != ${issuance.episode}`)
  }
  const rendered = cardDataProjection(cardData)
  if (!rendered) {
    errors.push('cardData 缺 public_issuance_projection；renderer 必須把 finalized projection 原樣投影')
    return
  }
  if (stableJson(rendered) !== stableJson(projection)) {
    errors.push(
      `renderer/card-data projection 有增刪或換序：want=${stableJson(projection)} got=${stableJson(rendered)}`,
    )
  }
  const projectedHash = cardData.public_issuance_sha256 ?? cardData.public_issuance?.issuance_sha256
  if (projectedHash !== undefined && projectedHash !== (issuanceHash ?? finalization.issuance_sha256)) {
    errors.push(`cardData.public_issuance_sha256 不一致：${projectedHash}`)
  }
}

/**
 * Validate the only authority chain allowed to populate a thesis-led public card:
 * issuance -> finalization -> renderer/card-data projection.
 *
 * Validation failures are returned rather than thrown so renderers and CLI gates
 * can print every problem in one run. Unexpected programmer/I/O errors still throw.
 */
export function validatePublicIssuance({ episodeDir, issuance, finalization, cardData } = {}) {
  if (typeof episodeDir !== 'string' || episodeDir.trim() === '') {
    throw new TypeError('validatePublicIssuance requires episodeDir')
  }
  const errors = []
  if (!isPlainObject(issuance)) {
    return { ok: false, errors: ['public-issuance 必須是物件'], summary: null }
  }
  for (const field of REQUIRED_TOP_LEVEL) {
    if (!(field in issuance)) errors.push(`public-issuance 缺必填欄 ${field}`)
  }
  const episode = normalizedEpisode(issuance.episode)
  if (!episode) errors.push(`episode 必須是 EP<number>：${issuance.episode ?? '(missing)'}`)
  const dirEpisode = normalizedEpisode(path.basename(path.resolve(episodeDir)))
  if (dirEpisode && episode && dirEpisode !== episode) {
    errors.push(`episode 與目錄不一致：${episode} != ${path.basename(episodeDir)}`)
  }
  if (typeof issuance.status !== 'string' || issuance.status.trim() === '') {
    errors.push('status 不得為空')
  } else if (/draft|proposed/i.test(issuance.status)) {
    errors.push(`status=${issuance.status} 尚未凍結，不得進入 public renderer`)
  }
  validateDates(issuance, errors)
  const peerSet = validatePolicy(issuance, errors)
  validateThesis(issuance, errors)
  const roleRows = validateRoles(issuance, peerSet, errors)
  const projection = validateProjection(issuance, roleRows, errors)
  validateSourceHashes(episodeDir, issuance, peerSet, roleRows, errors)
  const issuanceHash = validateFinalization(episodeDir, issuance, finalization, roleRows, projection, errors)
  validateCardData(cardData, issuance, finalization ?? {}, projection, issuanceHash, errors)
  return {
    ok: errors.length === 0,
    errors,
    summary: {
      episode,
      ambush_count: roleRows.ambush.length,
      comparison_count: roleRows.comparisons.length,
      projection_count: projection.length,
      policy_peer_count: peerSet.length,
      evaluation_start: issuance.window?.evaluation_start ?? null,
      evaluation_end: issuance.window?.evaluation_end ?? null,
      issuance_sha256: issuanceHash,
    },
  }
}
