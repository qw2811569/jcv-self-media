#!/usr/bin/env node

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { loadEpisodeContract } from './lib/episode-contract.mjs'
import { confirmedDualMarketClosure, requiredClosureRecheck } from './lib/market-closure.mjs'
import {
  LATE_START_ACCEPTED_PACK_VALIDATION,
  LATE_START_GAP_LABEL_IDS,
  LATE_START_LOST_CAPABILITY,
  LATE_START_REQUIRED_GAP_LABEL_IDS,
  LATE_START_SCHEMA,
  lateStartClosesAt,
  lateStartOpensAt,
  precloseWindowClose,
} from './lib/editorial-intake.mjs'

const THIS_FILE = fileURLToPath(import.meta.url)
const DEFAULT_PODCAST_DIR = path.resolve(path.dirname(THIS_FILE), '..')
const PRE_CLOSE_SCHEMA = 'editorial-intake/preclose-v1'
const POST_CLOSE_SCHEMA = 'editorial-intake/postclose-delta-v1'
const PHASES = Object.freeze(['preclose', 'postclose', 'late-start'])
const WEEKDAYS = Object.freeze(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'])

function usage() {
  return [
    '用法：node tools/check-editorial-intake.mjs ep<N>|auto --phase preclose|postclose|late-start',
    '      [--podcast-dir path]',
  ].join('\n')
}

function parseArgs(argv) {
  const options = { podcastDir: DEFAULT_PODCAST_DIR, episodeArg: null, phase: null }
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index]
    if (token === '--episode' || token === '--phase' || token === '--podcast-dir') {
      const value = argv[++index]
      if (!value) throw new Error(usage())
      if (token === '--episode') options.episodeArg = value
      if (token === '--phase') options.phase = value
      if (token === '--podcast-dir') options.podcastDir = path.resolve(value)
      continue
    }
    if (!token.startsWith('-') && options.episodeArg === null) {
      options.episodeArg = token
      continue
    }
    throw new Error(usage())
  }
  if (!options.episodeArg || !PHASES.includes(options.phase)) {
    throw new Error(usage())
  }
  return options
}

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function exactKeys(value, expected, label, errors) {
  if (!isObject(value)) {
    errors.push(`${label} 必須是 object`)
    return false
  }
  const expectedSet = new Set(expected)
  for (const key of expected) {
    if (!Object.hasOwn(value, key)) errors.push(`${label} 缺必要欄位 ${key}`)
  }
  const unknown = Object.keys(value).filter((key) => !expectedSet.has(key))
  if (unknown.length) errors.push(`${label} 有 schema 未宣告欄位：${unknown.join('、')}`)
  return true
}

function parseIsoDate(value, label, errors) {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(String(value ?? ''))) {
    errors.push(`${label} 必須是 YYYY-MM-DD`)
    return null
  }
  const parsed = new Date(`${value}T00:00:00Z`)
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    errors.push(`${label} 不是有效日期：${value}`)
    return null
  }
  return value
}

function expectedDateLabel(iso) {
  const date = new Date(`${iso}T00:00:00Z`)
  return `${iso}(${WEEKDAYS[date.getUTCDay()]})`
}

function parseDateLabel(value, label, errors) {
  const match = String(value ?? '').match(/^(\d{4}-\d{2}-\d{2})\((Sun|Mon|Tue|Wed|Thu|Fri|Sat)\)$/u)
  if (!match) {
    errors.push(`${label} 必須是 YYYY-MM-DD(Www)`)
    return null
  }
  const iso = parseIsoDate(match[1], label, errors)
  if (iso && value !== expectedDateLabel(iso)) {
    errors.push(`${label} 星期標籤錯誤：應為 ${expectedDateLabel(iso)}，收到 ${value}`)
    return null
  }
  return iso
}

function parseTimestamp(value, label, errors) {
  const match = String(value ?? '').match(
    /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/u,
  )
  if (!match) {
    errors.push(`${label} 必須是含時區的 ISO datetime`)
    return null
  }
  if (!parseIsoDate(match[1], `${label} 日期`, errors)) return null
  const [, , hour, minute, second] = match
  if (Number(hour) > 23 || Number(minute) > 59 || Number(second) > 59) {
    errors.push(`${label} 時間不存在：${value}`)
    return null
  }
  const timestamp = Date.parse(value)
  if (!Number.isFinite(timestamp)) {
    errors.push(`${label} 不是有效時間：${value}`)
    return null
  }
  return timestamp
}

function sha256File(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}

function isInside(root, target) {
  const relative = path.relative(root, target)
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative))
}

function containedRegularFile(root, relativePath, label, errors) {
  if (typeof relativePath !== 'string' || !relativePath.trim()) {
    errors.push(`${label}.path 必須是非空相對路徑`)
    return null
  }
  if (path.isAbsolute(relativePath) || relativePath.includes('\\')) {
    errors.push(`${label}.path 必須是 podcast root 內的 POSIX 相對路徑：${relativePath}`)
    return null
  }
  const parts = relativePath.split('/')
  if (parts.some((part) => !part || part === '.' || part === '..')) {
    errors.push(`${label}.path 不得含空段、. 或 ..：${relativePath}`)
    return null
  }
  const rootAbsolute = path.resolve(root)
  const target = path.resolve(rootAbsolute, ...parts)
  if (!isInside(rootAbsolute, target) || target === rootAbsolute) {
    errors.push(`${label}.path 跳出 podcast root：${relativePath}`)
    return null
  }

  let cursor = rootAbsolute
  for (const [index, part] of parts.entries()) {
    cursor = path.join(cursor, part)
    let stat
    try {
      stat = fs.lstatSync(cursor)
    } catch (error) {
      errors.push(`${label}.path 無法讀取：${relativePath}（${error.code ?? error.message}）`)
      return null
    }
    if (stat.isSymbolicLink()) {
      errors.push(`${label}.path 不得經過 symlink：${relativePath}`)
      return null
    }
    const final = index === parts.length - 1
    if (!final && !stat.isDirectory()) {
      errors.push(`${label}.path 中間節點不是目錄：${relativePath}`)
      return null
    }
    if (final && !stat.isFile()) {
      errors.push(`${label}.path 必須指向一般檔案：${relativePath}`)
      return null
    }
  }

  let realRoot
  let realTarget
  try {
    realRoot = fs.realpathSync(rootAbsolute)
    realTarget = fs.realpathSync(target)
  } catch (error) {
    errors.push(`${label}.path realpath 失敗：${relativePath}（${error.message}）`)
    return null
  }
  if (!isInside(realRoot, realTarget)) {
    errors.push(`${label}.path realpath 跳出 podcast root：${relativePath}`)
    return null
  }
  return target
}

function validateReceipt(receipt, label, podcastDir, errors, { expectedFile = null } = {}) {
  if (!isObject(receipt)) {
    errors.push(`${label} 必須是 source receipt object`)
    return null
  }
  const file = containedRegularFile(podcastDir, receipt.path, label, errors)
  if (!/^[a-f0-9]{64}$/u.test(String(receipt.sha256 ?? ''))) {
    errors.push(`${label}.sha256 必須是 64 位小寫 SHA-256`)
  }
  if (file && expectedFile && path.resolve(file) !== path.resolve(expectedFile)) {
    errors.push(`${label}.path 必須指向 current ${path.relative(podcastDir, expectedFile).split(path.sep).join('/')}`)
  }
  if (file && /^[a-f0-9]{64}$/u.test(String(receipt.sha256 ?? ''))) {
    const current = sha256File(file)
    if (current !== receipt.sha256) {
      errors.push(`${label}.sha256 與 current source 不一致：${receipt.path}`)
    }
  }
  return file
}

function validateReceiptSet(
  receipts,
  label,
  podcastDir,
  errors,
  { requiredRoles, mopsRole },
) {
  if (!Array.isArray(receipts) || receipts.length === 0) {
    errors.push(`${label} 必須是非空陣列`)
    return
  }
  const paths = []
  for (const [index, receipt] of receipts.entries()) {
    const itemLabel = `${label}[${index}]`
    if (!isObject(receipt)) {
      errors.push(`${itemLabel} 必須是 object`)
      continue
    }
    if (typeof receipt.id !== 'string' || !receipt.id.trim()) errors.push(`${itemLabel}.id 必須是非空字串`)
    if (typeof receipt.role !== 'string' || !receipt.role.trim()) errors.push(`${itemLabel}.role 必須是非空字串`)
    validateReceipt(receipt, itemLabel, podcastDir, errors)
    if (typeof receipt.path === 'string') paths.push(receipt.path)
  }
  if (new Set(paths).size !== paths.length) errors.push(`${label}.path 不得重複使用同一 source`)
  for (const role of requiredRoles) {
    const count = receipts.filter((receipt) => receipt?.role === role).length
    if (count !== 1) errors.push(`${label} 必須恰有一份 role=${role}，目前 ${count}`)
  }

  const mops = receipts.filter((receipt) => /^mops_conferences_/u.test(String(receipt?.id ?? '')))
  const markets = new Set()
  for (const [index, receipt] of mops.entries()) {
    if (receipt.role !== mopsRole) {
      errors.push(`${label} MOPS receipt[${index}].role 必須是 ${mopsRole}`)
    }
    if (!['sii', 'otc'].includes(receipt.market)) {
      errors.push(`${label} MOPS receipt[${index}].market 只能是 sii／otc`)
    } else {
      markets.add(receipt.market)
    }
  }
  for (const market of ['sii', 'otc']) {
    if (!markets.has(market)) errors.push(`${label} 缺 MOPS ${market} source coverage`)
  }
}

function validatePriorContext(receipts, podcastDir, errors) {
  if (!Array.isArray(receipts)) {
    errors.push('preclose.prior_context 必須是 array')
    return
  }
  for (const [index, receipt] of receipts.entries()) {
    validateReceipt(receipt, `preclose.prior_context[${index}]`, podcastDir, errors)
  }
}

function validatePreclose(preclose, contract, podcastDir, errors) {
  const keys = [
    'schema_version', 'episode', 'phase', 'air_date', 'slot_type', 'captured_at',
    'market_close_deadline', 'data_cutoff', 'source_receipts', 'prior_context',
    'market_candidates', 'investor_conferences', 'tracking_universe', 'candidate_union', 'coverage',
  ]
  if (!exactKeys(preclose, keys, 'preclose', errors)) return
  if (preclose.schema_version !== PRE_CLOSE_SCHEMA) errors.push(`preclose.schema_version 必須是 ${PRE_CLOSE_SCHEMA}`)
  if (preclose.episode !== contract.episodeArg.toUpperCase()) {
    errors.push(`preclose.episode 必須是 ${contract.episodeArg.toUpperCase()}`)
  }
  if (preclose.phase !== 'preclose') errors.push('preclose.phase 必須是 preclose')
  if (preclose.slot_type !== contract.slotType) errors.push(`preclose.slot_type 必須是 ${contract.slotType}`)

  const airDate = contract.registry.air_date
  const airDateLabel = expectedDateLabel(airDate)
  if (preclose.air_date !== airDateLabel) errors.push(`preclose.air_date 必須是 ${airDateLabel}`)
  const closeDeadline = `${airDate}T13:30:00+08:00`
  if (preclose.market_close_deadline !== closeDeadline) {
    errors.push(`preclose.market_close_deadline 必須是 ${closeDeadline}`)
  }
  const capturedAt = parseTimestamp(preclose.captured_at, 'preclose.captured_at', errors)
  const closeAt = Date.parse(closeDeadline)
  if (capturedAt !== null && capturedAt >= closeAt) {
    errors.push('preclose.captured_at 必須早於市場收盤；不得盤後偽造 preclose')
  }

  if (exactKeys(
    preclose.data_cutoff,
    ['market_as_of', 'completed_sessions', 'close_dependent_fields'],
    'preclose.data_cutoff',
    errors,
  )) {
    const marketAsOf = parseDateLabel(preclose.data_cutoff.market_as_of, 'preclose.data_cutoff.market_as_of', errors)
    if (marketAsOf && marketAsOf >= airDate) {
      errors.push(`preclose.data_cutoff.market_as_of 必須早於 air_date ${airDate}`)
    }
    if (marketAsOf && capturedAt !== null) {
      const completedSessionClose = Date.parse(`${marketAsOf}T13:30:00+08:00`)
      if (capturedAt <= completedSessionClose) {
        errors.push('preclose.captured_at 必須晚於 market_as_of 的收盤，不能引用尚未完成的 session')
      }
    }
    const sessions = preclose.data_cutoff.completed_sessions
    if (!Array.isArray(sessions) || sessions.length === 0) {
      errors.push('preclose.data_cutoff.completed_sessions 必須是非空陣列')
    } else {
      const dates = sessions.map((item, index) => (
        parseDateLabel(item, `preclose.data_cutoff.completed_sessions[${index}]`, errors)
      ))
      const validDates = dates.filter(Boolean)
      if (validDates.length === dates.length) {
        if (new Set(validDates).size !== validDates.length) errors.push('preclose.data_cutoff.completed_sessions 不得重複')
        if (validDates.some((date, index) => index > 0 && date <= validDates[index - 1])) {
          errors.push('preclose.data_cutoff.completed_sessions 必須嚴格遞增')
        }
        if (marketAsOf && validDates.at(-1) !== marketAsOf) {
          errors.push('preclose.data_cutoff.completed_sessions 最後一日必須等於 market_as_of')
        }
        if (validDates.some((date) => date >= airDate)) {
          errors.push('preclose.data_cutoff.completed_sessions 不得含 air_date 或更晚日期')
        }
      }
    }
    if (
      !Array.isArray(preclose.data_cutoff.close_dependent_fields)
      || preclose.data_cutoff.close_dependent_fields.length === 0
      || preclose.data_cutoff.close_dependent_fields.some((item) => typeof item !== 'string' || !item.trim())
    ) {
      errors.push('preclose.data_cutoff.close_dependent_fields 必須是非空字串陣列')
    }
  }

  validateReceiptSet(preclose.source_receipts, 'preclose.source_receipts', podcastDir, errors, {
    requiredRoles: ['market_context', 'full_market_candidate_scan', 'standing_watchlist'],
    mopsRole: 'investor_conference_roster_and_decks',
  })
  validatePriorContext(preclose.prior_context, podcastDir, errors)

  validateCandidatePopulation(preclose, 'preclose', errors)
}

// preclose 與 late-start 的候選母體宣稱完全同型（強弱榜、法說、追蹤清單、union 與 coverage），
// 差別只在時間窗與 gap 宣告。這段共用，才不會只在其中一條 lane 修牙齒。
function validateCandidatePopulation(node, label, errors) {
  if (exactKeys(
    node.market_candidates,
    ['top', 'bottom', 'eligible_count'],
    `${label}.market_candidates`,
    errors,
  )) {
    for (const field of ['top', 'bottom']) {
      if (!Array.isArray(node.market_candidates[field])) {
        errors.push(`${label}.market_candidates.${field} 必須是 array`)
      }
    }
    if (!Number.isInteger(node.market_candidates.eligible_count) || node.market_candidates.eligible_count < 0) {
      errors.push(`${label}.market_candidates.eligible_count 必須是非負整數`)
    }
  }
  for (const field of ['investor_conferences', 'tracking_universe']) {
    if (!Array.isArray(node[field])) errors.push(`${label}.${field} 必須是 array`)
  }

  const coverageKeys = [
    'twse_ordinary_count', 'tpex_ordinary_count', 'eligible_market_candidates',
    'ranked_top_count', 'ranked_bottom_count', 'investor_conference_count',
    'tracking_stock_count', 'candidate_union_count', 'mops_markets',
  ]
  if (exactKeys(node.coverage, coverageKeys, `${label}.coverage`, errors)) {
    const countKeys = coverageKeys.filter((key) => key !== 'mops_markets')
    for (const key of countKeys) {
      if (!Number.isInteger(node.coverage[key]) || node.coverage[key] < 0) {
        errors.push(`${label}.coverage.${key} 必須是非負整數`)
      }
    }
    for (const key of ['twse_ordinary_count', 'tpex_ordinary_count']) {
      if (!Number.isInteger(node.coverage[key]) || node.coverage[key] <= 0) {
        errors.push(`${label}.coverage.${key} 必須是大於 0 的 scanned count`)
      }
    }
    if (!Array.isArray(node.coverage.mops_markets)) {
      errors.push(`${label}.coverage.mops_markets 必須是 array`)
    } else if (node.coverage.mops_markets.some((market) => !['sii', 'otc'].includes(market))) {
      errors.push(`${label}.coverage.mops_markets 只能含 sii／otc`)
    }
    const expectedCounts = {
      eligible_market_candidates: node.market_candidates?.eligible_count,
      ranked_top_count: node.market_candidates?.top?.length,
      ranked_bottom_count: node.market_candidates?.bottom?.length,
      investor_conference_count: node.investor_conferences?.length,
      tracking_stock_count: node.tracking_universe?.length,
    }
    for (const [key, expected] of Object.entries(expectedCounts)) {
      if (Number.isInteger(expected) && node.coverage[key] !== expected) {
        errors.push(`${label}.coverage.${key} 必須等於 current artifact count ${expected}`)
      }
    }
  }

  if (!Array.isArray(node.candidate_union) || node.candidate_union.length === 0) {
    errors.push(`${label}.candidate_union 不得為空`)
  } else {
    const stockIds = node.candidate_union.map((candidate, index) => {
      const stockId = String(candidate?.stock_id ?? '')
      if (!/^\d{4}$/u.test(stockId)) errors.push(`${label}.candidate_union[${index}].stock_id 必須是四碼`)
      return stockId
    })
    if (new Set(stockIds).size !== stockIds.length) errors.push(`${label}.candidate_union stock_id 不得重複`)
  }
  if (
    isObject(node.coverage)
    && (!Number.isInteger(node.coverage.candidate_union_count)
      || node.coverage.candidate_union_count <= 0
      || node.coverage.candidate_union_count !== node.candidate_union?.length)
  ) {
    errors.push(`${label}.coverage.candidate_union_count 必須大於 0 且等於 candidate_union.length`)
  }
}

function validateDeltaRows(marketDelta, airDate, errors) {
  const closure = confirmedDualMarketClosure(airDate)
  if (closure) {
    if (!Array.isArray(marketDelta.new_sessions) || marketDelta.new_sessions.length !== 0) {
      errors.push('休市日 postclose.market_delta.new_sessions 必須為空')
    }
    if (!Array.isArray(marketDelta.rows) || marketDelta.rows.length !== 0) {
      errors.push('休市日 postclose.market_delta.rows 必須為空')
    }
    return
  }
  if (!Array.isArray(marketDelta.new_sessions) || marketDelta.new_sessions.length === 0) {
    errors.push('postclose.market_delta.new_sessions 必須是非空陣列')
    return
  }
  const newSessionDates = marketDelta.new_sessions.map((item, index) => (
    parseDateLabel(item, `postclose.market_delta.new_sessions[${index}]`, errors)
  )).filter(Boolean)
  if (new Set(newSessionDates).size !== newSessionDates.length) {
    errors.push('postclose.market_delta.new_sessions 不得重複')
  }
  if (!newSessionDates.includes(airDate)) {
    errors.push(`postclose.market_delta.new_sessions 必須含 air_date ${expectedDateLabel(airDate)}`)
  }
  if (!Array.isArray(marketDelta.rows) || marketDelta.rows.length === 0) {
    errors.push('postclose.market_delta.rows 必須是非空陣列')
    return
  }

  const marketsByDate = new Map()
  const rowKeys = new Set()
  for (const [index, row] of marketDelta.rows.entries()) {
    const label = `postclose.market_delta.rows[${index}]`
    if (!isObject(row)) {
      errors.push(`${label} 必須是 object`)
      continue
    }
    const date = parseDateLabel(row.date, `${label}.date`, errors)
    if (date && !newSessionDates.includes(date)) errors.push(`${label}.date 不在 new_sessions`)
    if (!['twse', 'tpex'].includes(row.market)) errors.push(`${label}.market 只能是 twse／tpex`)
    if (date && ['twse', 'tpex'].includes(row.market)) {
      const key = `${date}:${row.market}`
      if (rowKeys.has(key)) errors.push(`${label} 重複 date/market：${key}`)
      rowKeys.add(key)
      if (!marketsByDate.has(date)) marketsByDate.set(date, new Set())
      marketsByDate.get(date).add(row.market)
    }
    if (!Number.isFinite(row.index_close) || row.index_close <= 0) errors.push(`${label}.index_close 必須大於 0`)
    if (!Number.isFinite(row.index_change_pts)) errors.push(`${label}.index_change_pts 必須是有限數字`)
    if (!Number.isFinite(row.turnover_ntd) || row.turnover_ntd <= 0) errors.push(`${label}.turnover_ntd 必須大於 0`)
    for (const field of ['advancing', 'declining']) {
      if (!Number.isInteger(row[field]) || row[field] < 0) errors.push(`${label}.${field} 必須是非負整數`)
    }
    if (Number.isInteger(row.advancing) && Number.isInteger(row.declining) && row.advancing + row.declining <= 0) {
      errors.push(`${label} advancing＋declining 不得為 0`)
    }
    if (row.institutional_net_ntd !== null && !Number.isFinite(row.institutional_net_ntd)) {
      errors.push(`${label}.institutional_net_ntd 必須是有限數字或 null`)
    }
  }
  for (const date of newSessionDates) {
    for (const market of ['twse', 'tpex']) {
      if (!marketsByDate.get(date)?.has(market)) {
        errors.push(`postclose.market_delta.rows 缺 ${expectedDateLabel(date)} ${market} air-date delta`)
      }
    }
  }
}

function validatePostclose(postclose, preclose, contract, podcastDir, preclosePath, errors) {
  const keys = [
    'schema_version', 'episode', 'phase', 'air_date', 'built_at', 'preclose',
    'current_source_receipts', 'market_delta', 'candidate_delta', 'conference_delta', 'required_rechecks',
  ]
  if (!exactKeys(postclose, keys, 'postclose', errors)) return
  if (postclose.schema_version !== POST_CLOSE_SCHEMA) {
    errors.push(`postclose.schema_version 必須是 ${POST_CLOSE_SCHEMA}`)
  }
  if (postclose.episode !== contract.episodeArg.toUpperCase()) {
    errors.push(`postclose.episode 必須是 ${contract.episodeArg.toUpperCase()}`)
  }
  if (postclose.phase !== 'postclose_delta') errors.push('postclose.phase 必須是 postclose_delta')
  const airDate = contract.registry.air_date
  const airDateLabel = expectedDateLabel(airDate)
  const closure = confirmedDualMarketClosure(airDate)
  if (postclose.air_date !== airDateLabel) errors.push(`postclose.air_date 必須是 ${airDateLabel}`)
  if (preclose?.air_date && postclose.air_date !== preclose.air_date) {
    errors.push('postclose.air_date 必須與 current preclose 相同')
  }
  const builtAt = parseTimestamp(postclose.built_at, 'postclose.built_at', errors)
  const closeAt = Date.parse(`${closure?.last_complete_session ?? airDate}T13:30:00+08:00`)
  if (builtAt !== null && builtAt <= closeAt) {
    errors.push('postclose.built_at 必須晚於最後完整交易日市場收盤')
  }
  const precloseCapturedAt = preclose?.captured_at
    ? parseTimestamp(preclose.captured_at, 'preclose.captured_at', errors)
    : null
  if (closure && builtAt !== null && precloseCapturedAt !== null && builtAt <= precloseCapturedAt) {
    errors.push('休市日 postclose.built_at 必須晚於 current preclose.captured_at')
  }
  validateReceipt(postclose.preclose, 'postclose.preclose', podcastDir, errors, { expectedFile: preclosePath })
  validateReceiptSet(postclose.current_source_receipts, 'postclose.current_source_receipts', podcastDir, errors, {
    requiredRoles: ['closing_market_delta', 'closing_candidate_delta'],
    mopsRole: 'closing_conference_and_deck_delta',
  })
  if (closure) {
    const packReceipt = postclose.current_source_receipts?.find((item) => item.role === 'closing_market_delta')
    const packFile = packReceipt && containedRegularFile(podcastDir, packReceipt.path, 'postclose.current_market_pack', errors)
    if (packFile) {
      try {
        const pack = JSON.parse(fs.readFileSync(packFile, 'utf8'))
        if (pack.as_of !== closure.last_complete_session
          || pack.session_dates?.at(-1) !== closure.last_complete_session
          || pack.session_dates?.includes(airDate)) {
          errors.push('休市日 current market pack 必須停在最後完整交易日，且不得含 air_date session')
        }
      } catch (error) {
        errors.push(`休市日 current market pack 無法解析：${error.message}`)
      }
    }
  }

  if (exactKeys(
    postclose.market_delta,
    ['before_as_of', 'after_as_of', 'new_sessions', 'rows'],
    'postclose.market_delta',
    errors,
  )) {
    const before = parseDateLabel(postclose.market_delta.before_as_of, 'postclose.market_delta.before_as_of', errors)
    const after = parseDateLabel(postclose.market_delta.after_as_of, 'postclose.market_delta.after_as_of', errors)
    if (before && before !== preclose?.data_cutoff?.market_as_of?.slice(0, 10)) {
      errors.push('postclose.market_delta.before_as_of 必須等於 current preclose market_as_of')
    }
    if (after && after !== (closure?.last_complete_session ?? airDate)) {
      errors.push(`postclose.market_delta.after_as_of 必須是 ${closure?.last_complete_session ?? airDate}`)
    }
    if (closure && before !== closure.last_complete_session) {
      errors.push(`休市日 postclose.market_delta.before_as_of 必須是 ${closure.last_complete_session}`)
    }
    if (before && before >= airDate) errors.push('postclose.market_delta.before_as_of 必須早於 air_date')
    validateDeltaRows(postclose.market_delta, airDate, errors)
  }

  if (exactKeys(
    postclose.candidate_delta,
    ['top_entered', 'top_exited', 'bottom_entered', 'bottom_exited', 'changed_returns'],
    'postclose.candidate_delta',
    errors,
  )) {
    for (const field of ['top_entered', 'top_exited', 'bottom_entered', 'bottom_exited', 'changed_returns']) {
      if (!Array.isArray(postclose.candidate_delta[field])) errors.push(`postclose.candidate_delta.${field} 必須是 array`)
    }
  }
  if (exactKeys(
    postclose.conference_delta,
    [
      'mops_ir_as_of', 'mainline_relevance', 'pending_after_snapshot',
      'added_events', 'removed_events', 'presentation_added',
    ],
    'postclose.conference_delta',
    errors,
  )) {
    const conferenceDelta = postclose.conference_delta
    const mopsAsOf = parseTimestamp(conferenceDelta.mops_ir_as_of, 'postclose.conference_delta.mops_ir_as_of', errors)
    if (conferenceDelta.mops_ir_as_of !== postclose.built_at) {
      errors.push('postclose.conference_delta.mops_ir_as_of 必須等於 postclose.built_at；不得擴張 snapshot 時間窗')
    }

    const relevance = conferenceDelta.mainline_relevance
    if (exactKeys(relevance, ['basis', 'source', 'stock_ids'], 'postclose.conference_delta.mainline_relevance', errors)) {
      if (relevance.basis !== 'preclose_cross_signal_candidates') {
        errors.push('postclose.conference_delta.mainline_relevance.basis 必須是 preclose_cross_signal_candidates')
      }
      if (exactKeys(relevance.source, ['path', 'sha256'], 'postclose.conference_delta.mainline_relevance.source', errors)) {
        validateReceipt(
          relevance.source,
          'postclose.conference_delta.mainline_relevance.source',
          podcastDir,
          errors,
          { expectedFile: preclosePath },
        )
        if (
          relevance.source.path !== postclose.preclose?.path
          || relevance.source.sha256 !== postclose.preclose?.sha256
        ) {
          errors.push('postclose.conference_delta.mainline_relevance.source 必須與 postclose.preclose 同一份 frozen receipt')
        }
      }
      const stockIds = relevance.stock_ids
      if (!Array.isArray(stockIds) || stockIds.some((stockId) => !/^\d{4}$/u.test(String(stockId)))) {
        errors.push('postclose.conference_delta.mainline_relevance.stock_ids 必須是四位股票代碼陣列')
      } else {
        if (new Set(stockIds).size !== stockIds.length) {
          errors.push('postclose.conference_delta.mainline_relevance.stock_ids 不得重複')
        }
        if (JSON.stringify(stockIds) !== JSON.stringify([...stockIds].sort())) {
          errors.push('postclose.conference_delta.mainline_relevance.stock_ids 必須排序')
        }
        const expected = (preclose?.candidate_union ?? [])
          .filter((candidate) => (
            Array.isArray(candidate.origins)
            && candidate.origins.includes('investor_conference')
            && candidate.origins.some((origin) => origin !== 'investor_conference')
          ))
          .map((candidate) => candidate.stock_id)
          .sort()
        if (JSON.stringify(stockIds) !== JSON.stringify(expected)) {
          errors.push('postclose.conference_delta.mainline_relevance.stock_ids 必須由 current preclose cross-signal candidates 推得')
        }
      }
    }

    const pending = conferenceDelta.pending_after_snapshot
    if (!Array.isArray(pending)) {
      errors.push('postclose.conference_delta.pending_after_snapshot 必須是 array')
    } else {
      const relevantIds = new Set(Array.isArray(relevance?.stock_ids) ? relevance.stock_ids : [])
      const eventIds = []
      for (const [index, item] of pending.entries()) {
        const label = `postclose.conference_delta.pending_after_snapshot[${index}]`
        if (!exactKeys(
          item,
          ['event_id', 'stock_id', 'name', 'scheduled_at', 'status', 'reason', 'checkpoint'],
          label,
          errors,
        )) continue
        if (typeof item.event_id !== 'string' || !item.event_id.trim()) errors.push(`${label}.event_id 必須是非空字串`)
        else eventIds.push(item.event_id)
        if (!/^\d{4}$/u.test(String(item.stock_id ?? ''))) errors.push(`${label}.stock_id 必須是四位股票代碼`)
        if (!relevantIds.has(item.stock_id)) errors.push(`${label}.stock_id 不在 mainline_relevance.stock_ids`)
        if (typeof item.name !== 'string' || !item.name.trim()) errors.push(`${label}.name 必須是非空字串`)
        let scheduledAt = null
        if (item.scheduled_at !== null) {
          scheduledAt = parseTimestamp(item.scheduled_at, `${label}.scheduled_at`, errors)
          if (String(item.scheduled_at).slice(0, 10) !== airDate) errors.push(`${label}.scheduled_at 必須是 air_date ${airDate}`)
        }
        if (item.status !== 'PENDING_AFTER_SNAPSHOT') errors.push(`${label}.status 必須是 PENDING_AFTER_SNAPSHOT`)
        if (![
          'scheduled_after_snapshot',
          'scheduled_time_unavailable',
          'no_new_presentation_observed_at_snapshot',
        ].includes(item.reason)) errors.push(`${label}.reason 不在封閉字彙`)
        if (item.reason === 'scheduled_after_snapshot' && (scheduledAt === null || mopsAsOf === null || scheduledAt <= mopsAsOf)) {
          errors.push(`${label}.reason=scheduled_after_snapshot 時 scheduled_at 必須晚於 mops_ir_as_of`)
        }
        if (item.reason === 'scheduled_time_unavailable' && item.scheduled_at !== null) {
          errors.push(`${label}.reason=scheduled_time_unavailable 時 scheduled_at 必須是 null`)
        }
        if (item.checkpoint !== 'manual_recheck_after_event') errors.push(`${label}.checkpoint 必須是 manual_recheck_after_event`)
      }
      if (new Set(eventIds).size !== eventIds.length) errors.push('postclose.conference_delta.pending_after_snapshot.event_id 不得重複')
    }
    for (const field of ['added_events', 'removed_events', 'presentation_added']) {
      if (!Array.isArray(postclose.conference_delta[field])) errors.push(`postclose.conference_delta.${field} 必須是 array`)
    }
  }
  if (
    !Array.isArray(postclose.required_rechecks)
    || postclose.required_rechecks.length === 0
    || postclose.required_rechecks.some((item) => typeof item !== 'string' || !item.trim())
  ) {
    errors.push('postclose.required_rechecks 必須是非空字串陣列')
  } else if (!postclose.required_rechecks.some((item) => item.includes('MOPS_IR_AFTER_SNAPSHOT_MANUAL_RECHECK'))) {
    errors.push('postclose.required_rechecks 必須含 MOPS_IR_AFTER_SNAPSHOT_MANUAL_RECHECK，as-of 後 IR 不得冒充已納入 frozen snapshot')
  }
  if (closure && !postclose.required_rechecks?.includes(requiredClosureRecheck(airDate))) {
    errors.push('休市日 postclose.required_rechecks 必須明示最後完整交易日與無當日行情')
  }
}

// late-start 的 market pack 不能只信 intake 自己怎麼寫。這裡把 receipt 指到的那份
// pack 讀出來當獨立 oracle：as-of、provisional 與否、法人分層都從來源本身取，
// 再回頭比對 intake 的 data_cutoff 與 gap label。宣告與來源對不上就擋。
function crossCheckLateStartMarketPack(lateStart, airDate, podcastDir, errors) {
  const receipts = Array.isArray(lateStart.source_receipts) ? lateStart.source_receipts : []
  const packReceipts = receipts.filter((receipt) => receipt?.role === 'market_context')
  if (packReceipts.length !== 1) return null
  const label = 'late_start market_context source'
  const file = containedRegularFile(podcastDir, packReceipts[0].path, label, errors)
  if (!file) return null
  let pack
  try {
    pack = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (error) {
    errors.push(`${label} JSON 解析失敗：${error.message}`)
    return null
  }
  if (!isObject(pack)) {
    errors.push(`${label} JSON 根節點必須是 object`)
    return null
  }
  const packAsOf = parseIsoDate(pack.as_of, `${label}.as_of`, errors)
  if (packAsOf && packAsOf >= airDate) {
    errors.push(`${label}.as_of 必須早於 air_date ${airDate}；late-start frozen pack 明示排除 air-date session`)
  }
  const sessions = Array.isArray(pack.session_dates) ? pack.session_dates : []
  if (!sessions.length || sessions.at(-1) !== pack.as_of) {
    errors.push(`${label}.session_dates 最後一日必須等於 pack.as_of ${String(pack.as_of)}，收到 ${String(sessions.at(-1))}`)
  }
  if (sessions.some((date) => date >= airDate)) {
    errors.push(`${label}.session_dates 不得含 air_date ${airDate} 或更晚日期`)
  }
  const rows = Array.isArray(pack.rows) ? pack.rows : []
  for (const session of sessions) {
    const markets = rows.filter((row) => row?.date === session).map((row) => row.market).sort()
    if (markets.join(',') !== 'tpex,twse') {
      errors.push(`${label}.rows 的 ${session} 必須恰有 TWSE／TPEx 成對完整 session，收到 ${markets.join(',') || '空'}`)
    }
  }
  const validation = isObject(pack.validation) ? pack.validation : null
  if (!validation) {
    errors.push(`${label} 缺 validation`)
  } else {
    if (!LATE_START_ACCEPTED_PACK_VALIDATION.includes(validation.overall)) {
      errors.push(`${label}.validation.overall=${String(validation.overall)} 不可接受；late-start 不得建立在 provisional／盤中 pack 上`)
    }
    if (!Array.isArray(validation.errors) || validation.errors.length) {
      errors.push(`${label}.validation.errors 必須為空，收到 ${JSON.stringify(validation.errors)}`)
    }
  }
  const freshness = pack.extensions?.recording_freshness
  if (!isObject(freshness) || typeof freshness.is_fallback !== 'boolean') {
    errors.push(`${label} 必須是 --recording pack 且含 recording_freshness.is_fallback`)
    return null
  }
  if (freshness.price_as_of !== pack.as_of) {
    errors.push(`${label}.recording_freshness.price_as_of 必須等於 pack.as_of ${String(pack.as_of)}`)
  }
  if (freshness.institutional_as_of > freshness.price_as_of) {
    errors.push(`${label}.recording_freshness.institutional_as_of 不得晚於 price_as_of`)
  }
  return { freshness, sessions, asOf: pack.as_of }
}

function validateLateStartGapLabels(lateStart, freshness, airDate, errors) {
  const labels = lateStart.gap_labels
  if (!Array.isArray(labels) || labels.length === 0) {
    errors.push('late_start.gap_labels 必須是非空陣列')
    return
  }
  const ids = []
  for (const [index, label] of labels.entries()) {
    const item = `late_start.gap_labels[${index}]`
    if (!isObject(label)) {
      errors.push(`${item} 必須是 object`)
      continue
    }
    const keys = Object.keys(label).sort().join(',')
    if (keys !== 'id,statement') errors.push(`${item} 只能有 id 與 statement，收到：${keys}`)
    if (!LATE_START_GAP_LABEL_IDS.includes(label.id)) {
      errors.push(`${item}.id「${String(label.id)}」不在 late-start gap label 字彙內；不得自創標籤`)
    } else {
      ids.push(label.id)
    }
    if (typeof label.statement !== 'string' || !label.statement.trim()) {
      errors.push(`${item}.statement 必須是非空字串`)
    }
  }
  if (new Set(ids).size !== ids.length) errors.push('late_start.gap_labels id 不得重複')
  for (const required of LATE_START_REQUIRED_GAP_LABEL_IDS) {
    if (!ids.includes(required)) errors.push(`late_start.gap_labels 缺必填 ${required}`)
  }
  // 分層 as-of 是 source 事實，不是文案選擇：來源說分層就必須標，沒分層就不准標。
  if (freshness === null) return
  const airDateExcluded = ids.includes('air_date_market_session_intentionally_excluded')
  const sourceExcludesAirDate = freshness.price_as_of < airDate
  if (sourceExcludesAirDate && !airDateExcluded) {
    errors.push('late_start frozen pack 早於 air_date，gap_labels 必須含 air_date_market_session_intentionally_excluded')
  }
  if (!sourceExcludesAirDate && airDateExcluded) {
    errors.push('late_start source pack 沒有排除 air-date session，不得宣告 air_date_market_session_intentionally_excluded')
  }
  const declared = ids.includes('layered_institutional_as_of')
  if (freshness.is_fallback === true && !declared) {
    errors.push('late_start market pack 的法人 as-of 落後價格 as-of，gap_labels 必須含 layered_institutional_as_of')
  }
  if (freshness.is_fallback === false && declared) {
    errors.push('late_start market pack 沒有分層 as-of，不得宣告 layered_institutional_as_of')
  }
}

function validateLateStart(lateStart, contract, podcastDir, errors) {
  const keys = [
    'schema_version', 'episode', 'phase', 'air_date', 'slot_type', 'captured_at',
    'preclose_window_missed', 'preclose_window_close', 'late_start_opens_at',
    'lost_capability', 'gap_labels', 'data_cutoff', 'source_receipts', 'prior_context',
    'market_candidates', 'investor_conferences', 'tracking_universe', 'candidate_union', 'coverage',
  ]
  if (!exactKeys(lateStart, keys, 'late_start', errors)) return
  if (lateStart.schema_version !== LATE_START_SCHEMA) {
    errors.push(`late_start.schema_version 必須是 ${LATE_START_SCHEMA}`)
  }
  if (lateStart.episode !== contract.episodeArg.toUpperCase()) {
    errors.push(`late_start.episode 必須是 ${contract.episodeArg.toUpperCase()}`)
  }
  if (lateStart.phase !== 'late_start') errors.push('late_start.phase 必須是 late_start')
  if (lateStart.slot_type !== contract.slotType) errors.push(`late_start.slot_type 必須是 ${contract.slotType}`)

  const airDate = contract.registry.air_date
  const airDateLabel = expectedDateLabel(airDate)
  if (lateStart.air_date !== airDateLabel) errors.push(`late_start.air_date 必須是 ${airDateLabel}`)

  const windowClose = precloseWindowClose(airDate)
  const opensAt = lateStartOpensAt(airDate)
  const closesAt = lateStartClosesAt(airDate)
  if (lateStart.preclose_window_close !== windowClose) {
    errors.push(`late_start.preclose_window_close 必須是 ${windowClose}`)
  }
  if (lateStart.late_start_opens_at !== opensAt) {
    errors.push(`late_start.late_start_opens_at 必須是 ${opensAt}`)
  }
  const capturedAt = parseTimestamp(lateStart.captured_at, 'late_start.captured_at', errors)
  if (capturedAt !== null) {
    if (capturedAt < Date.parse(opensAt)) {
      errors.push(`late_start.captured_at 必須不早於 ${opensAt}；錄音優先 lane 尚未開啟，也不得倒填成 preclose`)
    }
    if (capturedAt >= Date.parse(closesAt)) {
      errors.push(`late_start.captured_at 必須早於 ${closesAt}；跨日建立的不是 air_date ${airDate} 的 intake`)
    }
  }
  if (lateStart.preclose_window_missed !== true) {
    errors.push('late_start.preclose_window_missed 必須是 true；這份 intake 定義上就沒有盤前候選底')
  }
  if (lateStart.lost_capability !== LATE_START_LOST_CAPABILITY) {
    errors.push(`late_start.lost_capability 必須是 ${LATE_START_LOST_CAPABILITY}`)
  }

  const sourcePack = crossCheckLateStartMarketPack(lateStart, airDate, podcastDir, errors)
  const freshness = sourcePack?.freshness ?? null
  validateLateStartGapLabels(lateStart, freshness, airDate, errors)

  if (exactKeys(
    lateStart.data_cutoff,
    ['market_as_of', 'completed_sessions', 'price_as_of', 'institutional_as_of', 'unavailable_preclose_fields'],
    'late_start.data_cutoff',
    errors,
  )) {
    const marketAsOf = parseDateLabel(lateStart.data_cutoff.market_as_of, 'late_start.data_cutoff.market_as_of', errors)
    if (marketAsOf && marketAsOf >= airDate) {
      errors.push(`late_start.data_cutoff.market_as_of 必須早於 air_date ${airDate}`)
    }
    if (marketAsOf && sourcePack && marketAsOf !== sourcePack.asOf) {
      errors.push(`late_start.data_cutoff.market_as_of 必須等於 source pack.as_of ${sourcePack.asOf}`)
    }
    const priceAsOf = parseDateLabel(lateStart.data_cutoff.price_as_of, 'late_start.data_cutoff.price_as_of', errors)
    if (priceAsOf && marketAsOf && priceAsOf !== marketAsOf) {
      errors.push('late_start.data_cutoff.price_as_of 必須等於 market_as_of')
    }
    const institutionalAsOf = parseDateLabel(
      lateStart.data_cutoff.institutional_as_of,
      'late_start.data_cutoff.institutional_as_of',
      errors,
    )
    if (institutionalAsOf && institutionalAsOf > airDate) {
      errors.push('late_start.data_cutoff.institutional_as_of 不得晚於 air_date')
    }
    if (freshness) {
      if (priceAsOf && freshness.price_as_of !== priceAsOf) {
        errors.push(`late_start.data_cutoff.price_as_of 必須等於 source pack 的 ${freshness.price_as_of}`)
      }
      if (institutionalAsOf && freshness.institutional_as_of !== institutionalAsOf) {
        errors.push(`late_start.data_cutoff.institutional_as_of 必須等於 source pack 的 ${freshness.institutional_as_of}`)
      }
    }
    const sessions = lateStart.data_cutoff.completed_sessions
    if (!Array.isArray(sessions) || sessions.length === 0) {
      errors.push('late_start.data_cutoff.completed_sessions 必須是非空陣列')
    } else {
      const dates = sessions.map((item, index) => (
        parseDateLabel(item, `late_start.data_cutoff.completed_sessions[${index}]`, errors)
      ))
      const validDates = dates.filter(Boolean)
      if (validDates.length === dates.length) {
        if (new Set(validDates).size !== validDates.length) {
          errors.push('late_start.data_cutoff.completed_sessions 不得重複')
        }
        if (validDates.some((date, index) => index > 0 && date <= validDates[index - 1])) {
          errors.push('late_start.data_cutoff.completed_sessions 必須嚴格遞增')
        }
        if (marketAsOf && validDates.at(-1) !== marketAsOf) {
          errors.push('late_start.data_cutoff.completed_sessions 最後一日必須等於 market_as_of')
        }
        if (validDates.some((date) => date >= airDate)) {
          errors.push('late_start.data_cutoff.completed_sessions 不得含 air_date 或之後的日期')
        }
        if (sourcePack && JSON.stringify(validDates) !== JSON.stringify(sourcePack.sessions)) {
          errors.push('late_start.data_cutoff.completed_sessions 必須與 source pack.session_dates exact equality')
        }
      }
    }
    if (
      !Array.isArray(lateStart.data_cutoff.unavailable_preclose_fields)
      || lateStart.data_cutoff.unavailable_preclose_fields.length === 0
      || lateStart.data_cutoff.unavailable_preclose_fields.some((item) => typeof item !== 'string' || !item.trim())
    ) {
      errors.push('late_start.data_cutoff.unavailable_preclose_fields 必須是非空字串陣列')
    }
  }

  validateReceiptSet(lateStart.source_receipts, 'late_start.source_receipts', podcastDir, errors, {
    requiredRoles: ['market_context', 'full_market_candidate_scan', 'standing_watchlist'],
    mopsRole: 'investor_conference_roster_and_decks',
  })
  if (!Array.isArray(lateStart.prior_context)) {
    errors.push('late_start.prior_context 必須是 array')
  } else {
    for (const [index, receipt] of lateStart.prior_context.entries()) {
      validateReceipt(receipt, `late_start.prior_context[${index}]`, podcastDir, errors)
    }
  }
  validateCandidatePopulation(lateStart, 'late_start', errors)
}

function readArtifact(podcastDir, relativePath, label, errors) {
  const file = containedRegularFile(podcastDir, relativePath, label, errors)
  if (!file) return { file: null, value: null }
  try {
    const value = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (!isObject(value)) {
      errors.push(`${label} JSON 根節點必須是 object`)
      return { file, value: null }
    }
    return { file, value }
  } catch (error) {
    errors.push(`${label} JSON 解析失敗：${error.message}`)
    return { file, value: null }
  }
}

export function checkEditorialIntake({ podcastDir = DEFAULT_PODCAST_DIR, episodeArg, phase }) {
  const root = path.resolve(podcastDir)
  const errors = []
  let contract
  try {
    contract = loadEpisodeContract({ podcastDir: root, episodeArg })
  } catch (error) {
    return { status: 'BLOCKED', errors: [`episode contract：${error.message}`], episodeArg, phase }
  }
  if (contract.episode < 50) {
    errors.push('editorial intake gate 只適用 EP50+；legacy 集不得建立假 receipt')
  }
  if (!PHASES.includes(phase)) errors.push(`phase 必須是 ${PHASES.join('、')}`)

  const precloseRelative = `${contract.episodeArg}/editorial-intake.preclose.json`
  const lateStartRelative = `${contract.episodeArg}/editorial-intake.late-start.json`
  const hasPreclose = fs.existsSync(path.join(root, contract.episodeArg, 'editorial-intake.preclose.json'))
  const hasLateStart = fs.existsSync(path.join(root, contract.episodeArg, 'editorial-intake.late-start.json'))
  // 一集只能有一個候選底 provenance。兩份同時在，下游沒辦法回答「主張是收盤前還收盤後選的」。
  if (hasPreclose && hasLateStart) {
    errors.push(`${precloseRelative} 與 ${lateStartRelative} 不得同時存在；一集只能有一個候選底 provenance`)
  }

  if (phase === 'late-start') {
    const lateStartArtifact = readArtifact(root, lateStartRelative, 'late-start artifact', errors)
    if (lateStartArtifact.value) validateLateStart(lateStartArtifact.value, contract, root, errors)
    return {
      status: errors.length ? 'BLOCKED' : 'PASS',
      errors,
      episodeArg: contract.episodeArg,
      episode: contract.episode,
      phase,
      candidateCount: lateStartArtifact.value?.candidate_union?.length ?? 0,
      gapLabelIds: (lateStartArtifact.value?.gap_labels ?? [])
        .map((label) => label?.id)
        .filter((id) => typeof id === 'string'),
      lateStartPath: lateStartArtifact.file,
      preclosePath: null,
      postclosePath: null,
    }
  }

  const precloseArtifact = readArtifact(root, precloseRelative, 'preclose artifact', errors)
  if (precloseArtifact.value) validatePreclose(precloseArtifact.value, contract, root, errors)

  let postcloseArtifact = { file: null, value: null }
  if (phase === 'postclose') {
    const postcloseRelative = `${contract.episodeArg}/editorial-intake.postclose-delta.json`
    postcloseArtifact = readArtifact(root, postcloseRelative, 'postclose artifact', errors)
    if (postcloseArtifact.value && precloseArtifact.value) {
      validatePostclose(
        postcloseArtifact.value,
        precloseArtifact.value,
        contract,
        root,
        precloseArtifact.file,
        errors,
      )
    }
  }

  return {
    status: errors.length ? 'BLOCKED' : 'PASS',
    errors,
    episodeArg: contract.episodeArg,
    episode: contract.episode,
    phase,
    candidateCount: precloseArtifact.value?.candidate_union?.length ?? 0,
    gapLabelIds: [],
    lateStartPath: null,
    preclosePath: precloseArtifact.file,
    postclosePath: postcloseArtifact.file,
  }
}

export function main(argv = process.argv.slice(2)) {
  let options
  try {
    options = parseArgs(argv)
  } catch (error) {
    console.error(error.message)
    return 2
  }
  const result = checkEditorialIntake(options)
  if (result.status !== 'PASS') {
    console.error(`EDITORIAL_INTAKE_BLOCKED ${String(result.episodeArg ?? options.episodeArg).toUpperCase()} phase=${options.phase}`)
    result.errors.forEach((error) => console.error(`  - ${error}`))
    return 1
  }
  // late-start 的 PASS 不能讀成「什麼都沒少」，所以把 gap label 印在成功訊息裡。
  const gaps = result.gapLabelIds?.length ? ` gaps=${result.gapLabelIds.join(',')}` : ''
  console.log(
    `EDITORIAL_INTAKE_PASS ${result.episodeArg.toUpperCase()} phase=${result.phase} candidates=${result.candidateCount}${gaps}`,
  )
  return 0
}

if (process.argv[1] && path.resolve(process.argv[1]) === THIS_FILE) {
  process.exitCode = main()
}
