#!/usr/bin/env node

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'

const toolDir = path.dirname(fileURLToPath(import.meta.url))
const schemaPath = path.join(toolDir, 'weekly-market-events.schema.json')
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const PRIMARY_TYPES = new Set(['official', 'company_disclosure'])
const SECONDARY_TYPES = new Set(['independent_media', 'independent_research'])
const ROLE_COPY_PATTERNS = [
  [/\bQ[1-4]\b/i, 'Q1–Q4 內部格位'],
  [/第[一二三四]格/, '四象限格位'],
  [/誰先表態|籌碼矩陣/, '週五 forward 產品名稱'],
  [/(外資|投信).{0,10}(買超|賣超).{0,12}(張|百萬|億)/, '法人排行／張數'],
  [/(本週|這週).{0,12}(領漲|排行|週漲幅)/, '週三行情榜語意'],
  [/(下週|下禮拜).{0,12}(看好|佈局|布局|表態|上漲|下跌)/, '週五 forward call'],
]

function sha256Bytes(value) {
  return crypto.createHash('sha256').update(value).digest('hex')
}

export function sha256File(file) {
  return sha256Bytes(fs.readFileSync(file))
}

export function sourceSetPayload(event, sourceById) {
  const primary = sourceById.get(event.evidence.primary_source_id)
  const secondary = sourceById.get(event.evidence.independent_second_source_id)
  const supporting = [...event.evidence.supporting_source_ids]
    .sort()
    .map((sourceId) => {
      const source = sourceById.get(sourceId)
      return { source_id: sourceId, raw_sha256: source?.raw_sha256 ?? null }
    })
  return {
    primary: {
      source_id: event.evidence.primary_source_id,
      raw_sha256: primary?.raw_sha256 ?? null,
    },
    independent_second: {
      source_id: event.evidence.independent_second_source_id,
      raw_sha256: secondary?.raw_sha256 ?? null,
    },
    supporting,
  }
}

export function computeSourceSetSha256(event, sourceById) {
  return sha256Bytes(JSON.stringify(sourceSetPayload(event, sourceById)))
}

export function claimPayload(event, sourceSetSha256) {
  return {
    claim_id: event.claim_id,
    claim_text: event.new_fact,
    event_date: event.event_date,
    primary_number: event.primary_number,
    source_set_sha256: sourceSetSha256,
  }
}

export function computeClaimIntegritySha256(event, sourceSetSha256) {
  return sha256Bytes(JSON.stringify(claimPayload(event, sourceSetSha256)))
}

function parseJson(file, label) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (error) {
    throw new Error(`${label} JSON 解析失敗：${error.message}`)
  }
}

function sameJson(left, right) {
  return JSON.stringify(left) === JSON.stringify(right)
}

function dateMs(iso) {
  const value = Date.parse(`${iso}T00:00:00Z`)
  return Number.isFinite(value) ? value : null
}

function timestampMs(value) {
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : null
}

function normalizeDomain(value) {
  return String(value ?? '').toLowerCase().replace(/^www\./, '')
}

function validateDateLabel(value, label, errors) {
  if (!value || typeof value !== 'object') return
  const date = value.date
  const expectedMs = dateMs(date)
  if (expectedMs === null || new Date(expectedMs).toISOString().slice(0, 10) !== date) {
    errors.push(`${label}.date 不是有效完整日期：${String(date)}`)
    return
  }
  const expected = `${date}(${WEEKDAYS[new Date(expectedMs).getUTCDay()]})`
  if (value.label !== expected) errors.push(`${label}.label 應為 ${expected}，實為 ${String(value.label)}`)
}

function validateArtifactRef(ref, label, artifactDir, errors, currentArtifactPath) {
  if (!ref || typeof ref.path !== 'string') return
  const resolved = path.resolve(artifactDir, ref.path)
  if (currentArtifactPath && path.resolve(currentArtifactPath) === resolved) {
    errors.push(`${label}.path 不得指回 weekly-market-events 自己`)
    return
  }
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
    errors.push(`${label}.path 找不到檔案：${ref.path}`)
    return
  }
  const actual = sha256File(resolved)
  if (actual !== ref.sha256) errors.push(`${label}.sha256 漂移：宣告 ${ref.sha256}，實算 ${actual}`)
}

function selectionTuple(event) {
  const policyFirst = ['market_rule', 'policy'].includes(event.category) ? 0 : 1
  const affectedCount = event.scope.kind === 'market_wide'
    ? Number.MAX_SAFE_INTEGER
    : event.scope.affected_issuer_keys.length
  const marketRank = event.scope.major_issuer_rank?.rank ?? Number.MAX_SAFE_INTEGER
  return [policyFirst, -affectedCount, marketRank, -(timestampMs(event.confirmed_at) ?? 0), event.event_id]
}

function compareTuple(left, right) {
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] < right[index]) return -1
    if (left[index] > right[index]) return 1
  }
  return 0
}

function validateHistory(historyPath, schema, selectedEvents, errors) {
  if (!historyPath) {
    for (const event of selectedEvents) {
      if (event.novelty.state_version > 1) {
        errors.push(`${event.event_id} state_version=${event.novelty.state_version}，必須帶 --history 驗前一狀態`)
      }
    }
    return
  }
  if (!fs.existsSync(historyPath)) {
    errors.push(`--history 找不到：${historyPath}`)
    return
  }

  const require_ = createRequire(import.meta.url)
  const Ajv = require_('ajv')
  const validateRow = new Ajv({ allErrors: true, strict: false }).compile({
    ...schema.$defs.history_row,
    $defs: schema.$defs,
  })
  const rows = []
  const lines = fs.readFileSync(historyPath, 'utf8').split(/\r?\n/)
  for (const [index, raw] of lines.entries()) {
    if (!raw.trim()) continue
    let row
    try {
      row = JSON.parse(raw)
    } catch (error) {
      errors.push(`history:${index + 1} JSON 解析失敗：${error.message}`)
      continue
    }
    if (!validateRow(row)) {
      const detail = (validateRow.errors ?? []).map((item) => `${item.instancePath || item.dataPath || '/'} ${item.message}`).join('；')
      errors.push(`history:${index + 1} schema 失敗：${detail}`)
      continue
    }
    validateDateLabel(row.first_seen_week, `history:${index + 1}.first_seen_week`, errors)
    rows.push(row)
  }

  const seen = new Set()
  const rowsByEvent = new Map()
  for (const row of rows) {
    const key = `${row.event_id}@${row.state_version}`
    if (seen.has(key)) errors.push(`history 重複 ${key}，append-only ledger 不得覆寫同一 state`)
    seen.add(key)
    if (!rowsByEvent.has(row.event_id)) rowsByEvent.set(row.event_id, [])
    rowsByEvent.get(row.event_id).push(row)
  }

  for (const event of selectedEvents) {
    const priorRows = (rowsByEvent.get(event.event_id) ?? []).sort((a, b) => a.state_version - b.state_version)
    if (priorRows.some((row) => row.state_version === event.novelty.state_version)) {
      errors.push(`${event.event_id}@${event.novelty.state_version} 已在 history，NOVELTY gate 失敗`)
      continue
    }
    const previous = priorRows.at(-1)
    if (!previous) {
      if (event.novelty.state_version !== 1 || event.novelty.prior_state_version !== null) {
        errors.push(`${event.event_id} history 無舊狀態，必須從 state_version=1、prior=null 開始`)
      }
      continue
    }
    if (event.novelty.prior_state_version !== previous.state_version) {
      errors.push(`${event.event_id} prior_state_version 應接 history ${previous.state_version}`)
    }
    if (event.novelty.state_version !== previous.state_version + 1) {
      errors.push(`${event.event_id} state_version 必須從 ${previous.state_version} 遞增為 ${previous.state_version + 1}`)
    }
    if (event.novelty.transition_from !== previous.transition_to) {
      errors.push(`${event.event_id} transition_from 未接前一版 transition_to「${previous.transition_to}」`)
    }
  }
}

export function validateWeeklyMarketEvents({ artifactPath, expectStage = null, historyPath = null }) {
  const errors = []
  const schema = parseJson(schemaPath, 'weekly-market-events.schema.json')
  const artifact = parseJson(artifactPath, artifactPath)
  const require_ = createRequire(import.meta.url)
  const Ajv = require_('ajv')
  const validate = new Ajv({ allErrors: true, strict: false }).compile(schema)
  if (!validate(artifact)) {
    for (const item of validate.errors ?? []) {
      const at = item.instancePath || item.dataPath || '/'
      const extra = item.params?.additionalProperty ? `（多出 ${item.params.additionalProperty}）` : ''
      errors.push(`schema${at}：${item.message}${extra}`)
    }
  }
  if (errors.length) return { errors, artifact }

  if (expectStage && artifact.artifact_stage !== expectStage) {
    errors.push(`artifact_stage 必須是 ${expectStage}，實為 ${artifact.artifact_stage}`)
  }
  if (artifact.completeness !== 'full') {
    errors.push(`completeness=${artifact.completeness}；partial 不得 promote 或 render`)
  }

  validateDateLabel(artifact.window.start, 'window.start', errors)
  validateDateLabel(artifact.window.end, 'window.end', errors)
  const windowStart = dateMs(artifact.window.start.date)
  const windowEnd = dateMs(artifact.window.end.date)
  if (windowStart !== null && windowEnd !== null && windowStart > windowEnd) {
    errors.push('window.start 晚於 window.end')
  }
  if (!artifact.window.close_at.startsWith(`${artifact.window.end.date}T`)) {
    errors.push('window.close_at 日期必須等於 window.end')
  }
  const closeAt = timestampMs(artifact.window.close_at)
  const asOf = timestampMs(artifact.window.as_of)
  if (closeAt === null || asOf === null || asOf < closeAt) {
    errors.push('window.as_of 必須是有效時間且不得早於 close_at')
  }

  const planned = timestampMs(artifact.planned_release_at)
  if (planned === null || new Date(planned).getUTCDay() !== 0) {
    errors.push('planned_release_at 必須是週日 12:00（Asia/Taipei）')
  }
  if (windowEnd !== null && planned !== null) {
    const gapDays = (planned - windowEnd) / 86400000
    if (gapDays < 0 || gapDays > 4) errors.push('planned_release_at 必須落在本週收盤後 0–4 日內的週日')
  }

  const events = artifact.selected_events
  if ((events.length === 0) !== (artifact.release_action === 'skip')) {
    errors.push('0 件必須 release_action=skip；1–3 件必須 release_action=render')
  }
  const expectedRanks = events.map((_, index) => index + 1)
  const actualRanks = events.map((event) => event.selection_rank)
  if (!sameJson(expectedRanks, actualRanks)) {
    errors.push(`selection_rank 必須依陣列為 ${expectedRanks.join(',') || '空'}，實為 ${actualRanks.join(',') || '空'}`)
  }
  const expectedOrder = [...events].sort((a, b) => compareTuple(selectionTuple(a), selectionTuple(b))).map((event) => event.event_id)
  const actualOrder = events.map((event) => event.event_id)
  if (!sameJson(expectedOrder, actualOrder)) {
    errors.push(`selection order 應為市場規則／政策→影響公司數→市場 rank→新鮮度：${expectedOrder.join('、')}`)
  }

  const sourceById = new Map()
  for (const [index, source] of artifact.sources.entries()) {
    if (sourceById.has(source.source_id)) errors.push(`sources 重複 source_id=${source.source_id}`)
    sourceById.set(source.source_id, source)
    validateDateLabel(source.published_on, `sources[${index}].published_on`, errors)
    if (!source.published_at.startsWith(source.published_on.date)) {
      errors.push(`${source.source_id} published_at 與 published_on 日期不一致`)
    }
    if (timestampMs(source.published_at) === null) errors.push(`${source.source_id} published_at 不是有效 timestamp`)
    try {
      const host = normalizeDomain(new URL(source.url).hostname)
      if (host !== normalizeDomain(source.domain)) errors.push(`${source.source_id} domain 與 URL hostname 不一致`)
    } catch {
      errors.push(`${source.source_id} URL 不是有效 https URL`)
    }
    if (asOf !== null && timestampMs(source.published_at) > asOf) {
      errors.push(`${source.source_id} published_at 晚於 artifact as_of`)
    }
  }

  const artifactDir = path.dirname(path.resolve(artifactPath))
  const usedSourceIds = new Set()
  const eventIds = new Set()
  const claimIds = new Set()
  const issuerCounts = new Map()
  const categoryCounts = new Map()

  for (const [index, event] of events.entries()) {
    const label = `selected_events[${index}] ${event.event_id}`
    if (eventIds.has(event.event_id)) errors.push(`selected_events 重複 event_id=${event.event_id}`)
    if (claimIds.has(event.claim_id)) errors.push(`selected_events 重複 claim_id=${event.claim_id}`)
    eventIds.add(event.event_id)
    claimIds.add(event.claim_id)
    validateDateLabel(event.event_date, `${label}.event_date`, errors)
    if (event.primary_number) validateDateLabel(event.primary_number.as_of, `${label}.primary_number.as_of`, errors)
    if (windowStart !== null && windowEnd !== null) {
      const eventDate = dateMs(event.event_date.date)
      if (eventDate < windowStart || eventDate > windowEnd) errors.push(`${event.event_id} event_date 不在事件窗內`)
    }
    if (closeAt !== null && timestampMs(event.confirmed_at) > closeAt) {
      errors.push(`${event.event_id} 在本週收盤後才 confirmed，依規則必須滾到下一期`)
    }
    if (event.novelty.transition_from === event.novelty.transition_to) {
      errors.push(`${event.event_id} 沒有 state transition，NEW-FACT gate 失敗`)
    }
    if (event.novelty.state_version === 1 && event.novelty.prior_state_version !== null) {
      errors.push(`${event.event_id} state_version=1 時 prior_state_version 必須是 null`)
    }

    const affected = event.scope.affected_issuer_keys
    if (event.scope.kind === 'multi_issuer' && affected.length < 3) {
      errors.push(`${event.event_id} multi_issuer 至少要直接影響 3 家上市櫃公司`)
    }
    if (event.scope.kind === 'major_single_issuer' && (affected.length !== 1 || !event.scope.major_issuer_rank)) {
      errors.push(`${event.event_id} major_single_issuer 必須恰好一家公司且有 Top 10 rank 證據`)
    }
    if (event.scope.kind !== 'major_single_issuer' && event.scope.major_issuer_rank !== null) {
      errors.push(`${event.event_id} 非 major_single_issuer 不得塞單一公司 rank`)
    }
    if (event.scope.major_issuer_rank) {
      validateDateLabel(event.scope.major_issuer_rank.as_of, `${label}.scope.major_issuer_rank.as_of`, errors)
      usedSourceIds.add(event.scope.major_issuer_rank.source_id)
      const rankSource = sourceById.get(event.scope.major_issuer_rank.source_id)
      if (!rankSource) {
        errors.push(`${event.event_id} major_issuer_rank.source_id 找不到 source`)
      } else if (rankSource.source_type !== 'official') {
        errors.push(`${event.event_id} major_issuer_rank 必須綁 official source`)
      }
    }
    for (const issuer of affected) issuerCounts.set(issuer, (issuerCounts.get(issuer) ?? 0) + 1)
    categoryCounts.set(event.category, (categoryCounts.get(event.category) ?? 0) + 1)

    const primary = sourceById.get(event.evidence.primary_source_id)
    const secondary = sourceById.get(event.evidence.independent_second_source_id)
    const allEvidenceIds = [
      event.evidence.primary_source_id,
      event.evidence.independent_second_source_id,
      ...event.evidence.supporting_source_ids,
    ]
    for (const sourceId of allEvidenceIds) {
      usedSourceIds.add(sourceId)
      if (!sourceById.has(sourceId)) errors.push(`${event.event_id} evidence 指到不存在 source_id=${sourceId}`)
    }
    if (primary && !PRIMARY_TYPES.has(primary.source_type)) {
      errors.push(`${event.event_id} primary source 必須是 official 或 company_disclosure`)
    }
    if (secondary && !SECONDARY_TYPES.has(secondary.source_type)) {
      errors.push(`${event.event_id} second source 必須是獨立媒體或獨立研究`)
    }
    if (primary && secondary) {
      if (primary.source_id === secondary.source_id) errors.push(`${event.event_id} primary／second 不得同一 source`)
      if (normalizeDomain(primary.domain) === normalizeDomain(secondary.domain)) {
        errors.push(`${event.event_id} independent second source 不得與 primary 同 domain`)
      }
      if (primary.publisher.trim().toLowerCase() === secondary.publisher.trim().toLowerCase()) {
        errors.push(`${event.event_id} independent second source 不得與 primary 同 publisher`)
      }
      if (closeAt !== null && timestampMs(primary.published_at) > closeAt) {
        errors.push(`${event.event_id} primary source 在本週收盤後才發布，事件必須滾到下一期`)
      }
      if (timestampMs(event.confirmed_at) < timestampMs(primary.published_at)) {
        errors.push(`${event.event_id} confirmed_at 不得早於 primary source published_at`)
      }
      if (event.scope.kind === 'major_single_issuer' && primary.source_type !== 'company_disclosure') {
        errors.push(`${event.event_id} major_single_issuer 必須以公司正式揭露作 primary source`)
      }
    }

    const sourceSetSha = computeSourceSetSha256(event, sourceById)
    if (event.evidence.source_set_sha256 !== sourceSetSha) {
      errors.push(`${event.event_id} source_set_sha256 不符 current source raw hashes`)
    }
    const claimSha = computeClaimIntegritySha256(event, sourceSetSha)
    if (event.claim_integrity_sha256 !== claimSha) {
      errors.push(`${event.event_id} claim_integrity_sha256 不符 claim/date/number/source set`)
    }

    const boundaryText = [event.headline, event.new_fact, event.investor_recalc.summary, event.selection_reason].join('\n')
    for (const [pattern, description] of ROLE_COPY_PATTERNS) {
      if (pattern.test(boundaryText)) errors.push(`${event.event_id} 疑似複製 ${description}，不得當「本週台股大事」主體`)
    }
    validateArtifactRef(event.role_boundary.wednesday_actual_ref, `${label}.role_boundary.wednesday_actual_ref`, artifactDir, errors, artifactPath)
    validateArtifactRef(event.role_boundary.friday_forward_ref, `${label}.role_boundary.friday_forward_ref`, artifactDir, errors, artifactPath)

    const companion = event.role_boundary.podcast_companion
    if (event.role_boundary.mode === 'new_market_event' && companion !== null) {
      errors.push(`${event.event_id} mode=new_market_event 時 podcast_companion 必須是 null`)
    }
    if (event.role_boundary.mode === 'podcast_companion') {
      if (!companion) {
        errors.push(`${event.event_id} mode=podcast_companion 缺 binding`)
      } else {
        validateArtifactRef(companion.artifact, `${label}.role_boundary.podcast_companion.artifact`, artifactDir, errors, artifactPath)
        const expectedManifest = {
          ...claimPayload(event, sourceSetSha),
          claim_integrity_sha256: claimSha,
        }
        if (!sameJson(companion.claim_manifest, expectedManifest)) {
          errors.push(`${event.event_id} podcast_companion 的 claim/date/number/source hash 未與事件同源`)
        }
      }
    }
  }

  for (const [issuer, count] of issuerCounts) {
    if (count > 1) errors.push(`同一 issuer ${issuer} 入選 ${count} 件，超過每週 1 件`)
  }
  for (const [category, count] of categoryCounts) {
    if (count > 2) errors.push(`同一 category ${category} 入選 ${count} 件，超過每週 2 件`)
  }
  for (const sourceId of sourceById.keys()) {
    if (!usedSourceIds.has(sourceId)) errors.push(`sources 有未被任何入選事件使用的 source_id=${sourceId}`)
  }

  const excludedIds = new Set()
  for (const [index, candidate] of artifact.excluded_candidates.entries()) {
    if (excludedIds.has(candidate.candidate_id)) errors.push(`excluded_candidates 重複 ${candidate.candidate_id}`)
    excludedIds.add(candidate.candidate_id)
    if (eventIds.has(candidate.candidate_id)) errors.push(`${candidate.candidate_id} 同時 selected 與 excluded`)
    if (candidate.status !== 'confirmed' && !candidate.reason_codes.includes('not_confirmed')) {
      errors.push(`excluded_candidates[${index}] 非 confirmed，reason_codes 必須含 not_confirmed`)
    }
    if (candidate.status === 'confirmed' && candidate.reason_codes.includes('not_confirmed')) {
      errors.push(`excluded_candidates[${index}] status=confirmed，不得標 not_confirmed`)
    }
  }

  if (artifact.pilot.week_index > 1 && !historyPath) {
    errors.push(`pilot week ${artifact.pilot.week_index}/4 必須帶 --history，不能只靠本期 artifact 自證 novelty`)
  }
  validateHistory(historyPath, schema, events, errors)
  return { errors, artifact }
}

function usage() {
  console.error('用法：node tools/check-weekly-market-events.mjs <weekly-market-events.draft.json|weekly-market-events.json> [--expect-stage draft|canonical] [--history weekly-market-events-history.jsonl]')
}

function main() {
  const args = process.argv.slice(2)
  const artifactPath = args[0] && !args[0].startsWith('--') ? path.resolve(args[0]) : null
  const stageIndex = args.indexOf('--expect-stage')
  const historyIndex = args.indexOf('--history')
  const expectStage = stageIndex >= 0 ? args[stageIndex + 1] : null
  const historyPath = historyIndex >= 0 ? path.resolve(args[historyIndex + 1]) : null
  if (!artifactPath || !fs.existsSync(artifactPath) || (expectStage && !['draft', 'canonical'].includes(expectStage))) {
    usage()
    process.exit(2)
  }
  try {
    const { errors, artifact } = validateWeeklyMarketEvents({ artifactPath, expectStage, historyPath })
    if (errors.length) {
      console.error(`FAIL weekly-market-events：${errors.length} 項`)
      for (const error of errors) console.error(`- ${error}`)
      process.exit(1)
    }
    const count = artifact.selected_events.length
    console.log(`${count === 0 ? 'SKIP' : 'PASS'} weekly-market-events：${artifact.episode}｜pilot ${artifact.pilot.week_index}/4｜${count} 件｜週日 12:00｜未安裝外部排程`)
    console.log('confirmed-only、primary+independent second source、日期星期、scope/payoff/novelty、Wednesday/Friday role boundary、companion hash alignment：PASS')
  } catch (error) {
    console.error(`FAIL weekly-market-events：${error.message}`)
    process.exit(1)
  }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) main()
