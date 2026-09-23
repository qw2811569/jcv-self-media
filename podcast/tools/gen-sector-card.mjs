#!/usr/bin/env node
// 族群榜共用 renderer：identity、順序、報酬、topic 與 bar width 只讀 sector-board.json；
// 選配的 episode-local editorial 只供應已綁來源的公開文案與逐檔產品 tag。

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'

import {
  cardDateLabel,
  episodeContext,
  outputDirectory,
  parseValueArgs,
  playwrightLaunchOptions,
  podcastDir,
  sha256,
} from './lib/episode-artifacts.mjs'
import { sectorCardTitle, tradingSessionDates } from './lib/sector-card-window.mjs'

const usage = [
  '用法：node tools/gen-sector-card.mjs --episode ep41',
  '      [--scan <sector-board.json>] [--editorial <card-data.json>]',
  '      [--out-dir <dir>] [--validate-only true]',
].join('\n')

let cli
let episode
let scanPath
let editorialPath
let validateOnly = false
try {
  cli = parseValueArgs(process.argv.slice(2), [
    '--episode',
    '--scan',
    '--editorial',
    '--out-dir',
    '--validate-only',
  ])
  if (!cli.episode) throw new Error('缺 --episode')
  episode = episodeContext(cli.episode)
  scanPath = cli.scan ? path.resolve(process.cwd(), cli.scan) : path.join(episode.dir, 'sector-board.json')
  if (!fs.existsSync(scanPath)) throw new Error(`找不到 canonical sector board：${scanPath}`)
  editorialPath = cli.editorial ? path.resolve(process.cwd(), cli.editorial) : null
  if (editorialPath && !fs.existsSync(editorialPath)) throw new Error(`找不到 editorial card data：${editorialPath}`)
  if (cli['validate-only'] && cli['validate-only'] !== 'true') {
    throw new Error('--validate-only 只接受 true')
  }
  validateOnly = cli['validate-only'] === 'true'
} catch (error) {
  console.error(`${error.message}\n${usage}`)
  process.exit(2)
}

const scanRaw = fs.readFileSync(scanPath, 'utf8')
const scanHash = sha256(scanRaw)
const scan = JSON.parse(scanRaw)
const outDir = cli['out-dir']
  ? outputDirectory(cli['out-dir'], episode)
  : path.join(episode.dir, '本週族群榜')

if (scan.schema_version !== 'sector-board/v1') {
  throw new Error(`schema_version 必須 sector-board/v1，實為 ${JSON.stringify(scan.schema_version)}`)
}
if (scan.episode !== episode.number) {
  throw new Error(`sector-board episode=${JSON.stringify(scan.episode)}，與 --episode ${episode.label} 不一致`)
}
if (!scan.window?.baseline_date || !scan.window?.as_of) throw new Error('sector-board 缺 window baseline_date / as_of')
const baselineLabel = cardDateLabel(scan.window.baseline_date)
const asOfLabel = cardDateLabel(scan.window.as_of)
const sessionDates = tradingSessionDates(scan.window)

const rows = Array.isArray(scan.rows) ? scan.rows : null
const board = scan.board
if (!rows || !board) throw new Error('sector-board 缺 rows / board')
if (!Array.isArray(board.strong_row_ids) || !Array.isArray(board.weak_row_ids)) {
  throw new Error('sector-board 缺 strong_row_ids / weak_row_ids')
}
if (!Array.isArray(board.leader_topic_ids) || !Array.isArray(board.claims) || board.claims.length === 0) {
  throw new Error('sector-board 缺 leader_topic_ids / claims')
}
const precision = board.display_precision
if (!Number.isInteger(precision) || precision < 0 || precision > 4) {
  throw new Error(`board.display_precision 不合法：${precision}`)
}

const rowMap = new Map()
for (const row of rows) {
  const id = row.security?.stock_id
  if (!id) throw new Error('rows 有列缺 security.stock_id')
  if (rowMap.has(id)) throw new Error(`rows 代號重複：${id}`)
  rowMap.set(id, row)
}
const ranked = rows
  .filter((row) => row.measures?.eligible && Number.isFinite(row.measures?.published_return_pct))
  .sort((left, right) => right.measures.published_return_pct - left.measures.published_return_pct)
const expectedStrong = ranked.slice(0, 7).map((row) => row.security.stock_id)
const expectedWeak = ranked.slice(-3).map((row) => row.security.stock_id)
const sameSequence = (left, right) => (
  left.length === right.length && left.every((value, index) => value === right[index])
)
if (!sameSequence(board.strong_row_ids, expectedStrong)) {
  throw new Error(
    `strong_row_ids 與 rows 重算不一致：宣告 ${board.strong_row_ids.join(',')}／` +
    `重算 ${expectedStrong.join(',')}`
  )
}
if (!sameSequence(board.weak_row_ids, expectedWeak)) {
  throw new Error(
    `weak_row_ids 與 rows 重算不一致：宣告 ${board.weak_row_ids.join(',')}／` +
    `重算 ${expectedWeak.join(',')}`
  )
}
const overlap = board.strong_row_ids.filter((id) => board.weak_row_ids.includes(id))
if (overlap.length) throw new Error(`strong / weak 顯示集合重疊：${overlap.join('、')}`)

function canonicalRow(id) {
  const row = rowMap.get(id)
  if (!row) throw new Error(`顯示列 ${id} 不在 rows`)
  if (!row.measures?.eligible || !Number.isFinite(row.measures?.published_return_pct)) {
    throw new Error(`顯示列 ${id} 不是 eligible return row`)
  }
  if (!row.security?.name || !row.security?.market || !row.memberships?.leader_topic_id) {
    throw new Error(`顯示列 ${id} 缺 name / market / leader_topic_id`)
  }
  return row
}

const strongRows = board.strong_row_ids.map(canonicalRow)
const weakRows = board.weak_row_ids.map(canonicalRow)
if (strongRows.length === 0 || weakRows.length === 0) throw new Error('strong / weak 顯示集合不得為空')
const displayedRows = [...strongRows, ...weakRows]

function loadBoardPresentation() {
  const presentation = board.presentation
  if (presentation == null) return null
  if (!presentation || typeof presentation !== 'object' || Array.isArray(presentation)) {
    throw new Error('board.presentation 必須是 object')
  }
  for (const field of ['headline', 'subtitle', 'boundary']) {
    const value = String(presentation[field] ?? '').trim()
    if (!value) throw new Error(`board.presentation.${field} 不得為空`)
    if (FORBIDDEN_PUBLIC_SCOPE.test(value)) {
      throw new Error(`board.presentation.${field} 不得寫 Top40／Top50／只有`)
    }
  }
  if (/[？?]\s*$/u.test(presentation.headline)) {
    throw new Error('board.presentation.headline 必須是主結論，不得用問句')
  }
  if (!Array.isArray(presentation.product_tags)) {
    throw new Error('board.presentation.product_tags 必須是 array')
  }
  const displayIds = displayedRows.map((row) => row.security.stock_id)
  const tagIds = presentation.product_tags.map((item) => item?.stock_id)
  if (!sameSequence(tagIds, displayIds)) {
    throw new Error(`board.presentation.product_tags ID／順序必須等於前七後三：${displayIds.join(',')}`)
  }
  const tagMap = new Map()
  for (const item of presentation.product_tags) {
    const row = rowMap.get(item.stock_id)
    const label = String(item.label ?? '').trim()
    if (!label || [...label].length > 12) {
      throw new Error(`board.presentation.product_tags.${item.stock_id}.label 必須為 1–12 字`)
    }
    const evidence = item.evidence
    if (!evidence || typeof evidence !== 'object' || Array.isArray(evidence)) {
      throw new Error(`board.presentation.product_tags.${item.stock_id}.evidence 必須是 object`)
    }
    if (evidence.kind === 'official_url') {
      if (typeof evidence.publisher !== 'string' || !evidence.publisher.trim()) {
        throw new Error(`board.presentation.product_tags.${item.stock_id}.evidence.publisher 不得為空`)
      }
      if (!/^https:\/\//u.test(String(evidence.url ?? ''))) {
        throw new Error(`board.presentation.product_tags.${item.stock_id}.evidence.url 必須是 https`)
      }
      const publisherDomain = String(evidence.publisher_domain ?? '').trim().toLowerCase()
      if (!publisherDomain || publisherDomain.includes('/') || publisherDomain.includes(':')) {
        throw new Error(`board.presentation.product_tags.${item.stock_id}.evidence.publisher_domain 不合法`)
      }
      const hostname = new URL(evidence.url).hostname.toLowerCase()
      if (!hostMatchesDomain(hostname, publisherDomain)) {
        throw new Error(`board.presentation.product_tags.${item.stock_id}.evidence.url 不在公司官網 ${publisherDomain}`)
      }
      if (evidence.supports_public_label !== label) {
        throw new Error(`board.presentation.product_tags.${item.stock_id}.evidence.supports_public_label 必須等於公開 tag`)
      }
    } else if (evidence.kind === 'curated_taxonomy') {
      const evidenceId = String(evidence.evidence_id ?? '').trim()
      if (!evidenceId || !row.memberships.membership_evidence_ids?.includes(evidenceId)) {
        throw new Error(`board.presentation.product_tags.${item.stock_id} 找不到 taxonomy evidence ${evidenceId}`)
      }
      if (row.memberships.leader_topic_basis !== 'curated_topic_taxonomy') {
        throw new Error(`board.presentation.product_tags.${item.stock_id} 不是 curated topic membership`)
      }
    } else {
      throw new Error(`board.presentation.product_tags.${item.stock_id}.evidence.kind 必須是 official_url／curated_taxonomy`)
    }
    tagMap.set(item.stock_id, label)
  }
  return { data: presentation, tagMap }
}

const FORBIDDEN_PUBLIC_SCOPE = /(?:Top|TOP)\s*(?:40|50)|前\s*(?:40|50)\s*名|只有/u
const FIRST_PARTY_SOURCE_TIERS = new Set(['company', 'official_exchange', 'filing'])
const OFFICIAL_EXCHANGE_DOMAINS = ['twse.com.tw', 'tpex.org.tw']

function hostMatchesDomain(hostname, domain) {
  return hostname === domain || hostname.endsWith(`.${domain}`)
}

function resolvePodcastSource(relativePath, label) {
  if (typeof relativePath !== 'string' || !relativePath.trim() || path.isAbsolute(relativePath)) {
    throw new Error(`${label}.path 必須是 podcast/ 底下的相對路徑`)
  }
  const resolved = path.resolve(podcastDir, relativePath)
  const relative = path.relative(podcastDir, resolved)
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error(`${label}.path 超出 podcast/：${relativePath}`)
  }
  if (!fs.existsSync(resolved)) throw new Error(`${label}.path 不存在：${resolved}`)
  return resolved
}

function assertSourceKeys(keys, sources, label) {
  if (!Array.isArray(keys) || keys.length === 0) throw new Error(`${label}.source_keys 不得為空`)
  const duplicates = keys.filter((key, index) => keys.indexOf(key) !== index)
  if (duplicates.length) throw new Error(`${label}.source_keys 重複：${duplicates.join('、')}`)
  for (const key of keys) {
    if (!Object.hasOwn(sources, key)) throw new Error(`${label}.source_keys 找不到 sources.${key}`)
  }
}

function sameSet(left, right) {
  return left.length === right.length && left.every((value) => right.includes(value))
}

function assertCompleteDateWeekdayLabels(value, label) {
  const matches = [...String(value).matchAll(/(\d{4}-\d{2}-\d{2})\(([A-Za-z]{3})\)/g)]
  if (matches.length === 0) {
    throw new Error(`${label} 至少要有一個 YYYY-MM-DD(Ddd) 完整日期`)
  }
  for (const match of matches) {
    const expected = cardDateLabel(match[1])
    if (match[0] !== expected) {
      throw new Error(`${label} 日期星期不一致：${match[0]} 應為 ${expected}`)
    }
  }
}

function loadAudienceCheckpoint() {
  const briefPath = path.join(episode.dir, 'audience-brief.json')
  if (!fs.existsSync(briefPath)) return null

  const raw = fs.readFileSync(briefPath, 'utf8')
  const data = JSON.parse(raw)
  if (data.schema_version !== 'audience-brief/v1' || data.episode !== episode.label) {
    throw new Error('audience-brief schema／episode 不一致')
  }
  if (!Array.isArray(data.carousel_scopes)) {
    throw new Error('audience-brief.carousel_scopes 必須是 array')
  }
  const matches = data.carousel_scopes.filter((scope) => scope?.scope === '本週族群榜')
  if (matches.length === 0) return null
  if (matches.length !== 1) throw new Error('audience-brief 本週族群榜 scope 必須恰好一筆')

  const checkpoint = String(matches[0].next_public_checkpoint ?? '').trim()
  if (!checkpoint) throw new Error('audience-brief 本週族群榜 next_public_checkpoint 不得為空')
  if (FORBIDDEN_PUBLIC_SCOPE.test(checkpoint)) {
    throw new Error('audience-brief 本週族群榜 next_public_checkpoint 不得寫 Top40／Top50／只有')
  }
  assertCompleteDateWeekdayLabels(checkpoint, 'audience-brief 本週族群榜 next_public_checkpoint')
  return { path: briefPath, hash: sha256(raw), checkpoint }
}

function loadEditorial() {
  if (!editorialPath) return null
  const raw = fs.readFileSync(editorialPath, 'utf8')
  const data = JSON.parse(raw)
  if (data.schema_version !== 'sector-card-editorial/v1') {
    throw new Error(`editorial schema_version 必須 sector-card-editorial/v1，實為 ${JSON.stringify(data.schema_version)}`)
  }
  if (data.episode !== episode.number) {
    throw new Error(`editorial episode=${JSON.stringify(data.episode)}，與 --episode ${episode.label} 不一致`)
  }
  for (const field of ['headline', 'subtitle', 'boundary']) {
    if (typeof data[field] !== 'string' || !data[field].trim()) throw new Error(`editorial.${field} 不得為空`)
    if (FORBIDDEN_PUBLIC_SCOPE.test(data[field])) throw new Error(`editorial.${field} 不得寫 Top40／Top50／只有`)
  }
  if (typeof data.next_checkpoint !== 'string' || !data.next_checkpoint.trim()) {
    throw new Error('editorial.next_checkpoint 不得為空')
  }
  if (FORBIDDEN_PUBLIC_SCOPE.test(data.next_checkpoint)) {
    throw new Error('editorial.next_checkpoint 不得寫 Top40／Top50／只有')
  }
  if (
    typeof data.selection_scope !== 'string'
    || !data.selection_scope.includes('沿全市場排名往後檢查')
    || !data.selection_scope.includes('不是完整排除所有同鏈公司的結果')
  ) {
    throw new Error('editorial.selection_scope 必須交代沿全市場排名往後檢查，且不是完整排除所有同鏈公司的結果')
  }
  if (FORBIDDEN_PUBLIC_SCOPE.test(data.selection_scope)) {
    throw new Error('editorial.selection_scope 不得寫 Top40／Top50／只有')
  }

  const sources = data.sources
  if (!sources || typeof sources !== 'object' || Array.isArray(sources)) {
    throw new Error('editorial.sources 必須是 object')
  }
  for (const requiredKey of ['canonical_ranking', 'product_research']) {
    const source = sources[requiredKey]
    if (!source || source.kind !== 'local') throw new Error(`editorial.sources.${requiredKey}.kind 必須是 local`)
    if (!/^[a-f0-9]{64}$/.test(String(source.sha256 ?? ''))) {
      throw new Error(`editorial.sources.${requiredKey}.sha256 不合法`)
    }
    const resolved = resolvePodcastSource(source.path, `editorial.sources.${requiredKey}`)
    const actualHash = sha256(fs.readFileSync(resolved))
    if (actualHash !== source.sha256) {
      throw new Error(`editorial.sources.${requiredKey} hash mismatch：宣告 ${source.sha256}／實際 ${actualHash}`)
    }
    source.resolved_path = resolved
  }
  if (path.resolve(sources.canonical_ranking.resolved_path) !== path.resolve(scanPath)) {
    throw new Error('editorial.sources.canonical_ranking.path 必須就是 --scan 使用的檔案')
  }
  if (sources.canonical_ranking.sha256 !== scanHash) {
    throw new Error('editorial canonical_ranking hash 與 --scan 不一致')
  }
  if (!Array.isArray(data.official_sources) || data.official_sources.length === 0) {
    throw new Error('editorial.official_sources 不得為空')
  }
  const officialSourceIds = new Set()
  const officialSourcesByStock = new Map()
  for (const [index, source] of data.official_sources.entries()) {
    const sourceId = String(source.source_id ?? '').trim()
    if (!sourceId || officialSourceIds.has(sourceId)) {
      throw new Error(`editorial.official_sources[${index}].source_id 必須非空且不重複`)
    }
    officialSourceIds.add(sourceId)
    if (!Array.isArray(source.stock_ids) || source.stock_ids.length === 0) {
      throw new Error(`editorial.official_sources[${index}].stock_ids 不得為空`)
    }
    if (new Set(source.stock_ids).size !== source.stock_ids.length) {
      throw new Error(`editorial.official_sources[${index}].stock_ids 不得重複`)
    }
    if (!FIRST_PARTY_SOURCE_TIERS.has(source.source_tier)) {
      throw new Error(`editorial.official_sources[${index}].source_tier 必須是 company／official_exchange／filing`)
    }
    if (typeof source.publisher !== 'string' || !source.publisher.trim()) {
      throw new Error(`editorial.official_sources[${index}].publisher 不得為空`)
    }
    if (!Array.isArray(source.supports_public_labels) || source.supports_public_labels.length === 0) {
      throw new Error(`editorial.official_sources[${index}].supports_public_labels 不得為空`)
    }
    if (
      source.supports_public_labels.some((label) => typeof label !== 'string' || !label.trim())
      || new Set(source.supports_public_labels).size !== source.supports_public_labels.length
    ) {
      throw new Error(`editorial.official_sources[${index}].supports_public_labels 必須是不重複的非空字串`)
    }
    if (!Array.isArray(source.urls) || source.urls.length === 0) {
      throw new Error(`editorial.official_sources[${index}].urls 不得為空`)
    }
    let publisherDomain = null
    if (source.source_tier === 'company') {
      publisherDomain = String(source.publisher_domain ?? '').trim().toLowerCase()
      if (!publisherDomain || publisherDomain.includes('/') || publisherDomain.includes(':')) {
        throw new Error(`editorial.official_sources[${index}].publisher_domain 必須是公司官網 domain`)
      }
    }
    for (const url of source.urls) {
      if (!/^https:\/\//u.test(url)) throw new Error(`editorial.official_sources[${index}] URL 必須是 https：${url}`)
      const hostname = new URL(url).hostname.toLowerCase()
      if (source.source_tier === 'company' && !hostMatchesDomain(hostname, publisherDomain)) {
        throw new Error(`editorial.official_sources[${index}] URL 不在公司官網 ${publisherDomain}：${url}`)
      }
      if (
        source.source_tier !== 'company'
        && !OFFICIAL_EXCHANGE_DOMAINS.some((domain) => hostMatchesDomain(hostname, domain))
      ) {
        throw new Error(`editorial.official_sources[${index}] 不是 TWSE／TPEx／MOPS 第一方 URL：${url}`)
      }
    }
    for (const stockId of source.stock_ids) {
      if (typeof stockId !== 'string' || !stockId.trim()) {
        throw new Error(`editorial.official_sources[${index}].stock_ids 只能放非空字串`)
      }
      const stockSources = officialSourcesByStock.get(stockId) ?? []
      stockSources.push(source)
      officialSourcesByStock.set(stockId, stockSources)
    }
  }

  function assertOfficialLabelSource(stockId, publicLabel, label) {
    const matchingSources = (officialSourcesByStock.get(stockId) ?? [])
      .filter((source) => source.supports_public_labels.includes(publicLabel))
    if (matchingSources.length === 0) {
      throw new Error(`${label} 缺可核對的第一方來源：${stockId} 「${publicLabel}」`)
    }
  }

  const displayIds = [...board.strong_row_ids, ...board.weak_row_ids]
  if (!Array.isArray(data.business_tags)) throw new Error('editorial.business_tags 必須是 array')
  const tagIds = data.business_tags.map((item) => item.stock_id)
  if (!sameSequence(tagIds, displayIds)) {
    throw new Error(`editorial.business_tags ID／順序必須等於 canonical 前七後三：${displayIds.join(',')}`)
  }
  const tagMap = new Map()
  for (const item of data.business_tags) {
    const tag = String(item.business_tag ?? '').trim()
    if (!tag || [...tag].length > 18) throw new Error(`business_tag ${item.stock_id} 必須為 1–18 字`)
    if (item.truth_guard != null) {
      const required = item.truth_guard.required_phrases
      const forbidden = item.truth_guard.forbidden_phrases
      if (!Array.isArray(required) || required.length === 0 || !Array.isArray(forbidden)) {
        throw new Error(`business_tag ${item.stock_id} truth_guard 必須有 required_phrases 與 forbidden_phrases`)
      }
      for (const phrase of required) {
        if (typeof phrase !== 'string' || !phrase || !tag.includes(phrase)) {
          throw new Error(`business_tag ${item.stock_id} 缺 truth_guard 必顯詞「${phrase}」`)
        }
      }
      for (const phrase of forbidden) {
        if (typeof phrase !== 'string' || !phrase) {
          throw new Error(`business_tag ${item.stock_id} truth_guard forbidden_phrases 不合法`)
        }
        if (tag.includes(phrase)) {
          throw new Error(`business_tag ${item.stock_id} 命中 truth_guard 禁詞「${phrase}」`)
        }
      }
      const stageBoundary = item.truth_guard.stage_boundary
      if (
        !stageBoundary
        || typeof stageBoundary.public_stage !== 'string'
        || !stageBoundary.public_stage.trim()
        || typeof stageBoundary.not_established !== 'string'
        || !stageBoundary.not_established.trim()
      ) {
        throw new Error(`business_tag ${item.stock_id} truth_guard.stage_boundary 必須明載 public_stage 與 not_established`)
      }
    }
    assertSourceKeys(item.source_keys, sources, `business_tags.${item.stock_id}`)
    assertOfficialLabelSource(item.stock_id, tag, `business_tags.${item.stock_id}`)
    tagMap.set(item.stock_id, tag)
  }

  const strongSignal = data.strong_signal
  if (!strongSignal || !Array.isArray(strongSignal.stock_ids) || strongSignal.stock_ids.length === 0) {
    throw new Error('editorial.strong_signal.stock_ids 不得為空')
  }
  if (new Set(strongSignal.stock_ids).size !== strongSignal.stock_ids.length) {
    throw new Error('editorial.strong_signal.stock_ids 不得重複')
  }
  assertSourceKeys(strongSignal.source_keys, sources, 'strong_signal')
  const rankById = new Map(ranked.map((row, index) => [row.security.stock_id, index + 1]))
  if (!Array.isArray(strongSignal.members) || strongSignal.members.length !== strongSignal.stock_ids.length) {
    throw new Error('editorial.strong_signal.members 數量必須等於 stock_ids')
  }
  if (!sameSequence(strongSignal.members.map((member) => member.stock_id), strongSignal.stock_ids)) {
    throw new Error('editorial.strong_signal.members ID／順序必須等於 stock_ids')
  }
  for (const member of strongSignal.members) {
    const id = member.stock_id
    const row = rowMap.get(id)
    const rank = rankById.get(id)
    if (!row || !row.measures?.eligible || !rank) throw new Error(`strong_signal ${id} 不是 eligible ranked row`)
    if (member.rank !== rank) {
      throw new Error(`strong_signal ${id} rank 與 canonical 不一致：宣告 ${member.rank}／實際 ${rank}`)
    }
    if (member.return_pct !== row.measures.published_return_pct) {
      throw new Error(`strong_signal ${id} return 與 canonical 不一致：宣告 ${member.return_pct}／實際 ${row.measures.published_return_pct}`)
    }
    if (row.measures.published_return_pct <= 0) throw new Error(`strong_signal ${id} 報酬不是正值`)
  }
  if (!Array.isArray(strongSignal.role_groups) || strongSignal.role_groups.length === 0) {
    throw new Error('editorial.strong_signal.role_groups 不得為空')
  }
  const roleIds = []
  for (const [index, group] of strongSignal.role_groups.entries()) {
    if (typeof group.label !== 'string' || !group.label.trim()) {
      throw new Error(`strong_signal.role_groups[${index}].label 不得為空`)
    }
    if (!Array.isArray(group.stock_ids) || group.stock_ids.length === 0) {
      throw new Error(`strong_signal.role_groups[${index}].stock_ids 不得為空`)
    }
    for (const stockId of group.stock_ids) {
      assertOfficialLabelSource(stockId, group.label.trim(), `strong_signal.role_groups[${index}]`)
    }
    roleIds.push(...group.stock_ids)
  }
  if (new Set(roleIds).size !== roleIds.length || !sameSet(roleIds, strongSignal.stock_ids)) {
    throw new Error('strong_signal.role_groups 必須無重複且完整分組 strong_signal')
  }

  const pressureSignal = data.pressure_signal
  if (!pressureSignal || !Array.isArray(pressureSignal.stock_ids)) {
    throw new Error('editorial.pressure_signal.stock_ids 必須是 array')
  }
  if (!sameSequence(pressureSignal.stock_ids, board.weak_row_ids)) {
    throw new Error(`editorial.pressure_signal 必須等於 canonical weak set：${board.weak_row_ids.join(',')}`)
  }
  assertSourceKeys(pressureSignal.source_keys, sources, 'pressure_signal')
  for (const id of pressureSignal.stock_ids) {
    if (rowMap.get(id).measures.published_return_pct >= 0) throw new Error(`pressure_signal ${id} 報酬不是負值`)
  }

  const verdictPath = resolvePodcastSource(data.card_verdict_path, 'editorial.card_verdict')
  if (path.dirname(verdictPath) !== path.dirname(editorialPath)) {
    throw new Error('editorial.card_verdict_path 必須與 card-data.json 同資料夾')
  }
  const verdict = JSON.parse(fs.readFileSync(verdictPath, 'utf8'))
  if (verdict.schema_version !== 'sector-card-verdict/v1' || verdict.episode !== episode.number) {
    throw new Error('episode-local card-verdict schema／episode 不一致')
  }
  const verdictChar = String(verdict.verdict_char ?? '').trim()
  if ([...verdictChar].length !== 1) throw new Error('episode-local card-verdict verdict_char 必須是單一漢字')
  if (String(verdict.verdict_line ?? '').trim() !== data.headline.trim()) {
    throw new Error('episode-local card-verdict verdict_line 必須等於 editorial.headline')
  }

  return {
    data,
    hash: sha256(raw),
    tagMap,
    verdict: { char: verdictChar, line: verdict.verdict_line.trim(), path: verdictPath },
  }
}

const editorial = loadEditorial()
const presentation = editorial ? null : loadBoardPresentation()
const audienceCheckpoint = editorial ? null : loadAudienceCheckpoint()

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;')
}

const barScaleMax = Math.max(...displayedRows.map((row) => Math.abs(row.measures.published_return_pct)))

function withWidths(sourceRows) {
  return sourceRows.map((row) => ({
    row,
    width: barScaleMax === 0
      ? 0
      : Math.round((Math.abs(row.measures.published_return_pct) / barScaleMax) * 1000) / 10,
  }))
}

function rowHtml(item, index, kind) {
  const row = item.row
  const value = row.measures.published_return_pct
  const signedValue = `${value >= 0 ? '+' : '−'}${Math.abs(value).toFixed(precision)}%`
  const id = row.security.stock_id
  const name = row.security.name
  const topic = row.memberships.leader_topic_id
  const topicLabel = row.memberships.leader_topic_label ?? topic
  const businessTag = editorial?.tagMap.get(id) ?? presentation?.tagMap.get(id) ?? topicLabel
  const businessTagAttribute = editorial || presentation
    ? ` data-business-tag="${escapeHtml(businessTag)}"`
    : ''
  const marketPill = row.security.market === 'tpex' ? '<b>櫃</b>' : ''
  const numberLabel = kind === 'strong' ? String(index + 1).padStart(2, '0') : `W${index + 1}`
  return `    <div class="r${kind === 'weak' ? ' dn' : ''}" data-kind="${kind}" data-stock-id="${id}" data-return="${value.toFixed(precision)}" data-return-raw="${value}" data-bar-width="${item.width.toFixed(1)}" data-topic-id="${escapeHtml(topic)}"${businessTagAttribute}><span class="no">${numberLabel}</span><span class="nm">${escapeHtml(name)}</span><span class="tg">${marketPill}${escapeHtml(businessTag)}</span><span class="bar"><i style="width:${item.width.toFixed(1)}%"></i></span><span class="pct">${signedValue}</span></div>`
}

const displayRows = [
  ...withWidths(strongRows).map((item, index) => rowHtml(item, index, 'strong')),
  ...withWidths(weakRows).map((item, index) => rowHtml(item, index, 'weak')),
].join('\n')

const primaryClaim = editorial?.data.headline ?? presentation?.data.headline ?? String(board.claims[0].text)
const leaderCount = board.leader_topic_ids.length
// 2026-07-30 用戶定案：**沒有逐檔證據閉環時，卡不講族群結論**。
// 起因：表格是「個股報酬前七強＋後三弱」，footer 卻是「族群層門檻」（過門檻≥3檔 ∩ TOP40≥3 ∩ TOP20≥2），
// 兩種選法放同一張卡，EP41 出現 footer 宣告三個大類、表格只證明得了光電一個。
// 用戶原話：「下面就是族群，如果跟上面不同，那就是你們找資料找錯了」——資料沒錯，是卡把兩種視圖混在一起。
// 解法：預設卡只呈現它自己證明得了的個股強弱；若另給 episode-local editorial，
// 族群收斂必須逐檔綁 canonical rank／return、第一方產品來源與未知邊界後才可上卡。
const strongNames = strongRows.slice(0, 3).map((row) => row.security.name).join('、')
const weakNames = weakRows.map((row) => row.security.name).join('、')
// 大字＝**本集的一字定調**，不是寫死的「領／散」。
// 2026-07-29 用戶抓到：EP41 稿的定調字是「躲」（三天 −8.3%、1,510 檔下跌），
// 卡上卻還印「領」，卡與稿不同調。定調字是每集重新判斷的編輯決定（PLAYBOOK §3「每集重新判斷」），
// 寫死在 renderer 等於卡永遠只會講領軍或散。
// 來源：ep<N>/card-verdict.json 的 `verdict_char`（單一漢字）；沒有該檔才 fallback 回舊行為。
const verdictPath = path.join(episode.dir, 'card-verdict.json')
let quoteBig = leaderCount ? '領' : '散'
let verdictLine = ''
let verdictNote = ''
let episodeCardTitle = ''
if (editorial) {
  quoteBig = editorial.verdict.char
  verdictLine = editorial.verdict.line
} else if (fs.existsSync(verdictPath)) {
  const v = JSON.parse(fs.readFileSync(verdictPath, 'utf8'))
  const ch = String(v.verdict_char ?? '').trim()
  if ([...ch].length !== 1) {
    throw new Error(`card-verdict.json 的 verdict_char 必須是單一漢字，收到「${ch}」`)
  }
  quoteBig = ch
  verdictLine = String(v.verdict_line ?? '').trim()
  verdictNote = String(v.verdict_note ?? '').trim()
  episodeCardTitle = String(v.card_title ?? '').trim()
}
const title = editorial?.data.headline ?? presentation?.data.headline ?? (episodeCardTitle || sectorCardTitle(scan.window))
const leaderLabels = Array.isArray(board.leader_topic_labels)
  ? board.leader_topic_labels
  : board.leader_topic_ids
// 2026-07-29 用戶抓到兩個問題後改：
//   ① 舊版只印「領軍主題：A、B、C」，但卡上只放前 7 強，第 8 名以後的大類在卡上**看不到任何代表股**
//      （EP41 的建材營造第 13 名就是這樣，看卡的人查不到證據）。改成每個大類都附它最前面那一檔＋名次。
//   ② 舊版 footer 寫「canonical rows」，內部術語漏到卡面，觀眾看不懂。改白話。
const eligibleRanked = rows
  .filter((row) => row.measures?.eligible && Number.isFinite(row.measures?.published_return_pct))
  .sort((a, b) => b.measures.published_return_pct - a.measures.published_return_pct)
const topOfTopic = (topicId) => {
  const idx = eligibleRanked.findIndex((row) => row.memberships?.leader_topic_id === topicId)
  return idx === -1 ? null : { name: eligibleRanked[idx].security.name, rank: idx + 1 }
}
const leaderIdsForCard = Array.isArray(board.leader_topic_ids) ? board.leader_topic_ids : []
// 只標**卡上看不到的**大類。光電這種在 11 列裡已經有 5 檔的，再附一次代表股是重複，
// 還會把這行撐成兩行（2026-07-29 用戶抓）。看得到的就讓版面自己講。
const shownTopics = new Set([...strongRows, ...weakRows].map((r) => r.memberships?.leader_topic_id))
const leaderWithRep = leaderLabels.map((label, i) => {
  const topicId = leaderIdsForCard[i]
  if (shownTopics.has(topicId)) return label
  const rep = topOfTopic(topicId)
  return rep ? `${label}（${rep.name} 第 ${rep.rank}）` : label
})
// 前綴拿掉：主標已經是「N 個大類還站得住」，footer 再寫一次「還站得住的大類：」是同一句話講兩遍，
// 而且會把這行擠成兩行（2026-07-29 用戶連抓兩次）。
// 預設卡不宣告族群結論（見上方 title 註解），footer 大字改成本集的定調句；
// episode-local editorial 通過來源閉環時才使用它的 verdict。
const quoteHeadline = verdictLine || '強勢股各自表現，不把零散漲停硬湊成族群。'
// 小字只留口徑。股名在表格 11 列與副標都已經有了，footer 再列一次是第三遍
// （用戶：「上面有點名個股，下面還點名」）。
const quoteBody = verdictNote || '排名只看全市場普通股，先扣掉成交量太小的，再依這段期間的漲跌排。'
const signalBodyHtml = editorial
  ? `<span class="checkpoint"><b>續航看｜</b>${escapeHtml(editorial.data.next_checkpoint)}</span>`
  : audienceCheckpoint
    ? `<span class="checkpoint"><b>驗證點｜</b>${escapeHtml(audienceCheckpoint.checkpoint)}</span>`
    : escapeHtml(quoteBody)
const quoteHeadlineHtml = editorial ? '' : `<div class="h">${escapeHtml(quoteHeadline)}</div>`
const boundaryHtml = editorial
  ? `<div class="boundary">${escapeHtml(editorial.data.boundary)}</div>`
  : presentation
    ? `<div class="insight"><div class="boundary"><b>判讀｜</b>${escapeHtml(presentation.data.boundary)}</div>${signalBodyHtml}</div>`
    : ''
const calloutHtml = presentation
  ? ''
  : `<div class="quote"><div class="big">${quoteBig}</div><div class="qx">${quoteHeadlineHtml}<div class="p">${signalBodyHtml}</div></div></div>`
const boundaryLineHtml = boundaryHtml ? `  ${boundaryHtml}\n` : ''

function expectedDomRow(row, kind) {
  const expected = {
    kind,
    id: row.security.stock_id,
    value: row.measures.published_return_pct.toFixed(precision),
    barWidth: (
      barScaleMax === 0
        ? 0
        : Math.round((Math.abs(row.measures.published_return_pct) / barScaleMax) * 1000) / 10
    ).toFixed(1),
    topic: row.memberships.leader_topic_id,
  }
  if (editorial || presentation) {
    expected.businessTag = editorial?.tagMap.get(row.security.stock_id) ?? presentation.tagMap.get(row.security.stock_id)
  }
  return expected
}

const expectedDomRows = [
  ...strongRows.map((row) => expectedDomRow(row, 'strong')),
  ...weakRows.map((row) => expectedDomRow(row, 'weak')),
]
const cardName = '本週族群榜'
const htmlPath = path.join(outDir, `${episode.label}-${cardName}-${scan.window.as_of}.html`)
const imagePath = path.join(outDir, `${episode.label}-${cardName}-${scan.window.as_of}.jpg`)

if (validateOnly) {
  console.log(JSON.stringify({
    episode: episode.label,
    source: scanPath,
    source_sha256: scanHash,
    editorial: editorialPath,
    editorial_sha256: editorial?.hash ?? null,
    audience_brief: audienceCheckpoint?.path ?? null,
    audience_brief_sha256: audienceCheckpoint?.hash ?? null,
    audience_checkpoint: audienceCheckpoint?.checkpoint ?? null,
    canonical_rows: expectedDomRows,
    bar_scale_max: barScaleMax,
    product_tags: presentation?.data.product_tags ?? null,
    strong_signal_ids: editorial?.data.strong_signal.stock_ids ?? null,
    pressure_signal_ids: editorial?.data.pressure_signal.stock_ids ?? null,
    boundary: editorial?.data.boundary ?? presentation?.data.boundary ?? null,
    output_dir: outDir,
    would_write: [htmlPath, imagePath],
  status: 'PASS',
  }, null, 2))
  process.exit(0)
}

const localFontPath = path.join(os.homedir(), 'Library/Fonts/NotoSansTC-VariableFont_wght.ttf')
if (!fs.existsSync(localFontPath)) throw new Error(`缺本機字型：${localFontPath}`)
const localFontUrl = pathToFileURL(localFontPath).href

const subtitle = editorial?.data.subtitle
  ?? presentation?.data.subtitle
  ?? `價格前段 ${strongNames}，壓力端 ${weakNames}。`
const sourceFooterHtml = editorial
  ? `${baselineLabel}→${asOfLabel} · <b>TWSE / TPEx</b>`
  : `收盤價 ${baselineLabel}→${asOfLabel} · 資料 <b>TWSE / TPEx</b>`
const editorialHashMeta = editorial
  ? `<meta name="sector-card-editorial-sha256" content="${editorial.hash}">`
  : ''
const editorialHashAttribute = editorial
  ? ` data-editorial-sha256="${editorial.hash}"`
  : ''
const audienceHashAttribute = audienceCheckpoint
  ? ` data-audience-sha256="${audienceCheckpoint.hash}"`
  : ''
const rankingHtml = `<!DOCTYPE html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="sector-board-sha256" content="${scanHash}">${editorialHashMeta}<style>
@import url('https://fonts.googleapis.com/css2?family=Noto+Serif+TC:wght@700;900&display=swap');
@font-face{font-family:'Noto Sans TC Local';src:url('${localFontUrl}') format('truetype');font-style:normal;font-weight:100 900;font-display:block}
@font-face{font-family:'Gloock';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/Gloock-Regular.ttf');}
@font-face{font-family:'PlexMono';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/IBMPlexMono-Regular.ttf');}
@font-face{font-family:'PlexMonoB';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/IBMPlexMono-Bold.ttf');}
:root{--cream:#F4EEE1;--ink:#23201B;--o:#F0501C;--micro:#A99A86;--line:#D8CDBA;--gloss:#6F665B;--gray:#C9BEAA;--track:#E4DACA;}
*{margin:0;padding:0;box-sizing:border-box}
body{background:#cfc8ba;font-family:"Noto Sans TC Local",sans-serif;padding:40px}
.card{width:1080px;height:1080px;background:var(--cream);color:var(--ink);position:relative;overflow:hidden;padding:52px 64px;display:flex;flex-direction:column}
.wm{position:absolute;left:0;right:0;top:46%;text-align:center;font-family:"Noto Serif TC",serif;font-weight:900;font-size:122px;letter-spacing:16px;text-indent:16px;color:rgba(35,32,27,.045);z-index:0}
.meta{display:flex;justify-content:space-between;align-items:baseline;font-family:'PlexMono',monospace;font-size:18px;color:var(--micro);letter-spacing:.5px;z-index:3}
.meta b{font-family:"Noto Sans TC Local";font-weight:900;color:var(--ink);letter-spacing:1px}
.chap{font-family:"Noto Serif TC","Songti TC",serif;font-weight:900;font-size:52px;letter-spacing:3px;margin-top:20px;z-index:3;display:flex;align-items:baseline;gap:16px;white-space:nowrap}
.chap .ix{color:var(--o);font-family:'PlexMono';font-size:31px;font-weight:400;letter-spacing:0}
.sub{font-family:"Noto Serif TC",serif;font-weight:700;font-size:23px;letter-spacing:.5px;color:var(--gloss);margin-top:10px;line-height:1.45;z-index:3}
.rank{margin-top:15px;z-index:3;display:flex;flex-direction:column;gap:1px}
.r{display:flex;align-items:center;height:47px}
.r .no{font-family:'PlexMono';font-size:18px;color:var(--micro);width:42px;flex:none;letter-spacing:.5px}
.r .nm{font-family:"Noto Serif TC","Songti TC",serif;font-weight:900;font-size:31px;letter-spacing:1px;width:210px;flex:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.r .tg{font-family:'PlexMono';font-size:16px;color:var(--micro);width:116px;flex:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.r .tg b{font-family:"Noto Sans TC Local";font-size:14px;color:var(--o);margin-right:4px}
.r .bar{flex:1;height:12px;background:var(--track);border-radius:7px;position:relative;margin:0 18px}
.r .bar i{position:absolute;left:0;top:0;bottom:0;border-radius:7px;background:var(--o)}
.r.dn .bar i{background:var(--gloss)}
.r .pct{font-family:'Gloock',serif;font-size:42px;color:var(--o);width:142px;flex:none;text-align:right;white-space:nowrap}
.r.dn .nm{color:var(--gloss)}.r.dn .pct{color:var(--gloss)}
.quote{margin-top:auto;display:flex;align-items:flex-start;gap:20px;z-index:3;padding-top:10px}
.quote .big{font-family:"Noto Serif TC","Songti TC",serif;font-weight:900;font-size:96px;line-height:.82;color:var(--o);flex:none}
.quote .qx .h{font-family:"Noto Serif TC",serif;font-weight:700;font-size:27px;letter-spacing:1px}
.quote .qx .p{font-family:'PlexMono';font-size:16px;color:var(--gloss);line-height:1.45;margin-top:6px;letter-spacing:.1px}
.card.editorial{--track:#E4DACA;--gloss:#6F665B;--micro:#A99A86;--line:#D8CDBA;padding:58px 70px;background:var(--cream);color:var(--ink)}
.card.editorial .wm{color:rgba(35,32,27,.045)}
.card.editorial .meta{font-size:20px;letter-spacing:1px}
.card.editorial .meta b{letter-spacing:2px;color:var(--ink)}
.card.editorial .meta b[style]{color:var(--ink)!important}
.card.editorial .chap{font-size:58px;letter-spacing:6px;margin-top:26px;gap:18px}
.card.editorial .chap .ix{font-size:34px}
.card.editorial .sub{font-size:27px;letter-spacing:1px;margin-top:14px;line-height:1.45;white-space:pre-line}
.card.editorial .rank{margin-top:16px}
.card.editorial .r{height:49px}
.card.editorial .r .no{font-size:20px;width:46px;letter-spacing:1px}
.card.editorial .r .nm{font-size:36px;letter-spacing:2px;width:206px}
.card.editorial .r .tg{font-family:'PlexMono',"Noto Sans TC Local",sans-serif;font-size:22px;font-weight:500;letter-spacing:0;width:220px;margin-left:10px;color:var(--ink);white-space:nowrap;overflow:visible;text-overflow:clip}
.card.editorial .r .tg b{font-family:"Noto Sans TC Local";font-size:16px;margin-right:4px}
.card.editorial .r .bar{height:13px;margin:0 18px}
.card.editorial .r .pct{font-size:44px;width:148px}
.card.editorial .boundary{margin-top:14px;font-family:'PlexMono',"Noto Sans TC Local",sans-serif;font-size:16px;line-height:1.35;color:var(--micro);letter-spacing:.3px;white-space:nowrap}
.card.editorial .quote{gap:24px;padding-top:10px;align-items:center}
.card.editorial .quote .big{font-size:108px}
.card.editorial .quote .qx{min-width:0;flex:1}
.card.editorial .quote .qx .p{font-family:'PlexMono',"Noto Sans TC Local",sans-serif;font-size:19px;font-weight:400;line-height:1.45;margin-top:0}
.checkpoint{display:block;white-space:nowrap;color:var(--gloss);font-size:18px}
.checkpoint b{font-family:'PlexMonoB',"Noto Sans TC Local",sans-serif;color:var(--o);font-size:inherit}
.card.editorial .checkpoint{font-size:19px}
.insight{margin-top:auto;border-left:7px solid var(--o);padding:13px 0 13px 20px;z-index:3;display:flex;flex-direction:column;gap:8px}
.insight .boundary,.insight .checkpoint{margin:0;font-family:"Noto Sans TC Local",sans-serif;font-size:20px;line-height:1.35;letter-spacing:.2px;color:var(--gloss);white-space:nowrap}
.insight b{font-family:'PlexMonoB',"Noto Sans TC Local",sans-serif;color:var(--o);font-size:inherit}
.foot{margin-top:8px;padding-top:8px;border-top:1px solid var(--line);display:grid;grid-template-columns:minmax(0,1fr) auto;grid-template-rows:auto auto;align-items:center;font-family:'PlexMono';font-size:14px;color:var(--micro);letter-spacing:.1px;z-index:3;column-gap:16px;row-gap:5px}
.foot span{white-space:nowrap}.foot .legend{grid-column:1;grid-row:1}.foot .scope{grid-column:2;grid-row:1}.foot .disclaimer{grid-column:1;grid-row:2}.foot .source{grid-column:2;grid-row:2}.foot b{font-family:'PlexMonoB';color:var(--gloss)}
.card.editorial .foot{margin-top:10px;padding-top:9px;font-size:15px;letter-spacing:.2px;column-gap:16px;row-gap:5px}
</style></head><body>
<div class="card${editorial || presentation ? ' editorial' : ''}" id="card" data-role="sector_board" data-episode="${episode.label}" data-source-sha256="${scanHash}" data-bar-scale="absolute-return-shared" data-bar-scale-max="${barScaleMax.toFixed(precision)}"${editorialHashAttribute}${audienceHashAttribute}><div class="wm">韭菜之聲</div>
  <div class="meta"><span><b>韭菜之聲</b> ${episode.label}</span><span>${cardName} · 截至 <b style="font-family:'PlexMonoB';color:var(--ink)">${asOfLabel}</b></span></div>
  <div class="chap" data-trading-days="${sessionDates.length}"><span class="ix">①</span> ${escapeHtml(title)}</div>
  <div class="sub" data-claim="${escapeHtml(primaryClaim)}">${escapeHtml(subtitle)}</div>
  <div class="rank">
${displayRows}
  </div>
${boundaryLineHtml}
  ${calloutHtml}
  <div class="foot"><span class="legend">條長＝同一尺度的絕對漲跌幅 · 橘強灰弱 ·「櫃」＝上櫃</span><span class="scope">全市場普通股 · 流動性門檻後排名</span><span class="disclaimer">觀念分享 · 非投資建議</span><span class="source">${sourceFooterHtml}</span></div>
</div>
</body></html>`

// ── 弱勢 bar 的對比下限（2026-08-06 立）────────────────────────────────────
//
// 為什麼有這條：弱勢 bar 的寬度是 |報酬|/該組最大值，所以跌最慘的那檔寬度＝100%。
// 舊版填色用 --gray #C9BEAA，對軌道 --track #E4DACA 的亮度對比只有 1.33:1，
// 兩個都是米灰 — 填滿 100% 的時候整條長得跟空軌道一樣。
// 結果是**跌最多的看起來最沒事**，視覺編碼對讀者是反的。
// EP41 沒被發現，是因為那集三檔壓力股都是 −26.9~−27.0、三條都接近 100%，
// 一起看起來空的，差異倒過來也看不出來。EP43 竣邦-KY −26.9(100%) 配
// 和泰車 −8.8(32.7%) 才把它照出來。
//
// 門檻只管弱勢 bar。強勢橘 --o #F0501C 對軌道是 2.59:1，低於 3.0 但**明文豁免**：
// 它的可辨識性來自色相（橘 vs 米）不是亮度，且 §4.5 A 色票鎖死不得改。
// 豁免寫在這裡，不是靜默略過。
const BAR_MIN_CONTRAST = 3.0
const THUMBNAIL_WIDTH = 240
// 族群榜排行頁沿 EP31／EP33／EP37：tag 是輔助欄，不得為追數字門檻放大到壓過股名與 bar。
// 下限按本頁實際 18／32／19px 在 240px 預覽的縮放值設，另仍須人工實看縮圖。
const THUMBNAIL_MIN_TYPE_PX = {
  business_tag: 4.0,
  headline: 7.1,
  checkpoint: 4.2,
  boundary: 3.5,
  return_value: 9.0,
}

const relativeLuminance = (hex) => {
  const h = hex.replace('#', '')
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
  const lin = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}
const contrastRatio = (a, b) => {
  const [la, lb] = [relativeLuminance(a), relativeLuminance(b)]
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

// 斷言綁的是**實際輸出的那份 CSS**，不是另外抄一份常數。
// 只驗常數的話，有人改了 CSS 卻沒改常數就會靜默通過 — 那是量錯東西。
function assertWeakBarContrast(cssSource) {
  const tokens = Object.fromEntries(
    [...cssSource.matchAll(/--([a-z]+):(#[0-9A-Fa-f]{6})/g)].map((m) => [m[1], m[2]]),
  )
  const weakFillVar = cssSource.match(/\.r\.dn \.bar i\{background:var\(--([a-z]+)\)\}/)?.[1]
  const trackVar = cssSource.match(/\.r \.bar\{[^}]*background:var\(--([a-z]+)\)/)?.[1]
  if (!weakFillVar || !trackVar) {
    throw new Error('對比斷言找不到弱勢 bar 或軌道的填色宣告 — CSS 結構改過就要同步改這條斷言，不得讓它靜默失效')
  }
  const [fill, track] = [tokens[weakFillVar], tokens[trackVar]]
  if (!fill || !track) throw new Error(`對比斷言解不出色票：--${weakFillVar}／--${trackVar}`)
  const ratio = contrastRatio(fill, track)
  if (ratio < BAR_MIN_CONTRAST) {
    throw new Error(
      `弱勢 bar 對比 ${ratio.toFixed(2)}:1 低於門檻 ${BAR_MIN_CONTRAST}:1`
      + `（填色 --${weakFillVar} ${fill}／軌道 --${trackVar} ${track}）。`
      + '寬度 100% 的那一列會看起來像空軌道，跌最多的反而最沒事。',
    )
  }
  return { fill_var: weakFillVar, fill, track_var: trackVar, track, ratio: Math.round(ratio * 100) / 100 }
}

async function renderRankingCard(htmlPath, imagePath) {
  fs.mkdirSync(outDir, { recursive: true })
  fs.writeFileSync(htmlPath, rankingHtml)
  const browser = await chromium.launch(playwrightLaunchOptions(chromium))
  try {
    const page = await browser.newPage({
      deviceScaleFactor: 2,
      viewport: { width: 1280, height: 1900 },
    })
    await page.goto(pathToFileURL(htmlPath).href, { waitUntil: 'networkidle' })
    await page.evaluate(async () => {
      await document.fonts.load('900 52px "Noto Serif TC"')
      await document.fonts.load('900 31px "Noto Serif TC"')
      await document.fonts.ready
    })
    await page.waitForTimeout(700)
    const check = await page.evaluate(({
      expected,
      expectedHash,
      expectedEditorialHash,
      expectedAudienceHash,
      expectedClaim,
      expectedHasPresentation,
      thumbnailWidth,
    }) => {
      const card = document.querySelector('.card')
      const rank = card?.querySelector('.rank')
      const foot = card?.querySelector('.foot')
      const hasEditorial = Boolean(expectedEditorialHash)
      const hasEnhancedLayout = hasEditorial || expectedHasPresentation
      if (!card || !rank || !foot) throw new Error('missing card/rank/foot')
      if (card.getAttribute('data-role') !== 'sector_board') {
        throw new Error('card role mismatch')
      }
      if (card.getAttribute('data-source-sha256') !== expectedHash) {
        throw new Error('source sha mismatch')
      }
      if (hasEditorial && card.getAttribute('data-editorial-sha256') !== expectedEditorialHash) {
        throw new Error('editorial sha mismatch')
      }
      if (expectedAudienceHash && card.getAttribute('data-audience-sha256') !== expectedAudienceHash) {
        throw new Error('audience brief sha mismatch')
      }
      if (card.querySelector('.sub')?.getAttribute('data-claim') !== expectedClaim) {
        throw new Error('claim mismatch')
      }
      const rendered = [...rank.querySelectorAll('.r')].map((row) => {
        const item = {
          kind: row.getAttribute('data-kind'),
          id: row.getAttribute('data-stock-id'),
          value: row.getAttribute('data-return'),
          barWidth: row.getAttribute('data-bar-width'),
          topic: row.getAttribute('data-topic-id'),
        }
        if (hasEnhancedLayout) item.businessTag = row.getAttribute('data-business-tag')
        return item
      })
      if (JSON.stringify(rendered) !== JSON.stringify(expected)) {
        throw new Error(`DOM rows != canonical rows: ${JSON.stringify(rendered)}`)
      }

      const badDates = []
      const dateMatches = [...card.textContent.matchAll(/(\d{4}-\d{2}-\d{2})\(([A-Za-z]{3})\)/g)]
      for (const match of dateMatches) {
        const real = new Date(`${match[1]}T12:00:00+08:00`).toLocaleDateString(
          'en-US',
          { weekday: 'short', timeZone: 'Asia/Taipei' },
        )
        if (real !== match[2]) badDates.push(`${match[0]} 實為 ${real}`)
      }
      if (dateMatches.length === 0) throw new Error('no complete date weekday labels')

      const cardRect = card.getBoundingClientRect()
      const footRect = foot.getBoundingClientRect()
      const outOfBounds = [...card.querySelectorAll('.meta,.chap,.sub,.r,.boundary,.insight,.quote,.checkpoint,.foot')]
        .filter((element) => {
          const rect = element.getBoundingClientRect()
          return (
            rect.left < cardRect.left ||
            rect.right > cardRect.right ||
            rect.top < cardRect.top ||
            rect.bottom > cardRect.bottom
          )
        })
        .map((element) => element.className)
      const editorialChecks = {}
      if (hasEnhancedLayout) {
        const thumbnailScale = thumbnailWidth / cardRect.width
        editorialChecks.thumbnail_width = thumbnailWidth
        editorialChecks.thumbnail_type_px = Object.fromEntries([
          ['business_tag', card.querySelector('.r .tg')],
          ['headline', card.querySelector('.chap')],
          ['checkpoint', card.querySelector('.checkpoint')],
          ['boundary', card.querySelector('.boundary')],
          ['return_value', card.querySelector('.r .pct')],
        ].map(([key, element]) => [
          key,
          element ? Number((parseFloat(getComputedStyle(element).fontSize) * thumbnailScale).toFixed(2)) : null,
        ]))
        editorialChecks.clipped_business_tags = [...card.querySelectorAll('.r .tg')]
          .filter((element) => element.scrollWidth > element.clientWidth + 1)
          .map((element) => element.closest('.r')?.getAttribute('data-stock-id'))
        editorialChecks.callout_out_of_bounds = [...card.querySelectorAll('.chap,.checkpoint,.boundary,.insight')]
          .filter((element) => {
            const rect = element.getBoundingClientRect()
            return rect.left < cardRect.left || rect.right > cardRect.right
          })
          .map((element) => element.className)
      }
      const scaleMax = Number(card.getAttribute('data-bar-scale-max'))
      const barScaleErrors = [...card.querySelectorAll('.r')]
        .filter((row) => {
          const value = Math.abs(Number(row.getAttribute('data-return-raw')))
          const declaredWidth = Number(row.getAttribute('data-bar-width'))
          const expectedWidth = scaleMax === 0 ? 0 : Math.round((value / scaleMax) * 1000) / 10
          return !Number.isFinite(scaleMax)
            || card.getAttribute('data-bar-scale') !== 'absolute-return-shared'
            || Math.abs(declaredWidth - expectedWidth) > 0.11
        })
        .map((row) => row.getAttribute('data-stock-id'))
      const unreadableReturns = [...card.querySelectorAll('.r')]
        .filter((row) => !/^[+−]\d+(?:\.\d+)?%$/u.test(row.querySelector('.pct')?.textContent.trim() ?? ''))
        .map((row) => row.getAttribute('data-stock-id'))
      return {
        card_role: card.getAttribute('data-role'),
        card_height: cardRect.height,
        rows: rendered.length,
        strong_rows: rendered.filter((row) => row.kind === 'strong').length,
        weak_rows: rendered.filter((row) => row.kind === 'weak').length,
        date_labels_checked: dateMatches.length,
        foot_bottom_gap: cardRect.bottom - footRect.bottom,
        bad_dates: badDates,
        bar_scale_errors: barScaleErrors,
        unreadable_returns: unreadableReturns,
        out_of_bounds: outOfBounds,
        ...editorialChecks,
      }
    }, {
      expected: expectedDomRows,
      expectedHash: scanHash,
      expectedEditorialHash: editorial?.hash ?? '',
      expectedAudienceHash: audienceCheckpoint?.hash ?? '',
      expectedClaim: primaryClaim,
      expectedHasPresentation: Boolean(presentation),
      thumbnailWidth: THUMBNAIL_WIDTH,
    })
    if (
      check.card_height !== 1080 ||
      check.foot_bottom_gap < 0 ||
      check.bad_dates.length ||
      check.bar_scale_errors.length ||
      check.unreadable_returns.length ||
      check.out_of_bounds.length ||
      ((editorial || presentation) && check.clipped_business_tags.length) ||
      ((editorial || presentation) && check.callout_out_of_bounds.length) ||
      ((editorial || presentation) && Object.entries(THUMBNAIL_MIN_TYPE_PX).some(
        ([key, minimum]) => !Number.isFinite(check.thumbnail_type_px[key]) || check.thumbnail_type_px[key] < minimum,
      ))
    ) {
      throw new Error(
        `layout／240px type gate failed: ${JSON.stringify({ check, minimum: THUMBNAIL_MIN_TYPE_PX })}`,
      )
    }
    const card = await page.$('.card')
    if (!card) throw new Error('missing .card')
    await card.screenshot({ path: imagePath, type: 'jpeg', quality: 95 })
    return check
  } finally {
    await browser.close()
  }
}

// 出圖前先擋：對比不過就不該產出一張「跌最多看起來最沒事」的卡。
const barContrast = assertWeakBarContrast(rankingHtml)
const check = await renderRankingCard(htmlPath, imagePath)

console.log(JSON.stringify({
  episode: episode.label,
  source: scanPath,
  source_sha256: scanHash,
  ...(editorial ? {
    editorial: editorialPath,
    editorial_sha256: editorial.hash,
  } : {}),
  ...(audienceCheckpoint ? {
    audience_brief: audienceCheckpoint.path,
    audience_brief_sha256: audienceCheckpoint.hash,
    audience_checkpoint: audienceCheckpoint.checkpoint,
  } : {}),
  window: {
    baseline: baselineLabel,
    as_of: asOfLabel,
  },
  canonical_rows: expectedDomRows,
  ...(editorial ? {
    strong_signal_ids: editorial.data.strong_signal.stock_ids,
    pressure_signal_ids: editorial.data.pressure_signal.stock_ids,
    boundary: editorial.data.boundary,
  } : presentation ? {
    product_tags: presentation.data.product_tags,
    boundary: presentation.data.boundary,
  } : {}),
  bar_scale: {
    kind: 'absolute-return-shared',
    max: barScaleMax,
  },
  bar_contrast: barContrast,
  claims: editorial
    ? [{
        text: primaryClaim,
        scope: editorial.data.selection_scope,
        basis: 'canonical ranks/returns + sourced business tags',
        boundary: editorial.data.boundary,
      }]
    : presentation
      ? [{
          text: primaryClaim,
          scope: 'displayed strong/pressure rows',
          basis: 'canonical ranks/returns + sourced product tags',
          boundary: presentation.data.boundary,
        }]
      : board.claims,
  wrote: [htmlPath, imagePath],
  check,
}, null, 2))
