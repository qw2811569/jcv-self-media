#!/usr/bin/env node

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

import { loadEpisodeContract } from './lib/episode-contract.mjs'
import { findCurriculumWeek, loadCurriculum, stampDate } from './check-industry-map-curriculum.mjs'

const THIS_FILE = fileURLToPath(import.meta.url)
const DEFAULT_PODCAST_DIR = path.resolve(path.dirname(THIS_FILE), '..')
const STATE_REL = 'data/industry-map-series-state.json'
const CURRICULUM_REL = '產業地圖/data/overview.json'
const SERIES_SCHEMA = 'industry-map-series/v1'
const REQUIRED_INPUT_ROLES = Object.freeze([
  'recording_market_pack',
  'market_pack',
  'sector_board',
  'research_codex',
  'research_claude',
  'editorial_debate',
  'editorial_thesis',
  'rundown',
  'draft',
])
const MOMENTUM_ASSESSMENTS = new Set([
  'pending', 'emerging', 'confirmed', 'extended', 'mixed', 'weakening', 'broken', 'not_evaluable',
])
const VIEW_DECISIONS = new Set([
  'pending', 'initiate', 'maintain', 'strengthen', 'weaken', 'reverse', 'no_call',
])
const STAGES = new Set(['prepared', 'covered', 'deferred'])
const ENTRY_KEYS = Object.freeze([
  'episode', 'air_date', 'chain_id', 'purpose', 'stage', 'chain_ref', 'input_refs',
  'market_link', 'momentum', 'view_update', 'transcript_ref', 'spoken_anchor', 'defer_reason',
])
const HEX64 = /^[0-9a-f]{64}$/u
const SYSTEM_PYTHON = '/usr/bin/python3'
const TAIPEI_DATE = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' })
// 用途由 25 週課表決定，不由排序推導；deepen 是「同一條鏈的續講」，不再拿 first_pass 冒充。
const PURPOSES = new Set(['first_pass', 'deepen', 'revisit', 'cross_chain', 'review', 'practicum'])

function usage() {
  return [
    '用法：node tools/prepare-industry-map-week.mjs --status|--prepare|--check|--finalize',
    '      --episode ep<N>|auto [--podcast-dir path] [--write]',
    'finalize covered：--outcome covered [--transcript ep<N>/<file> --anchor <實際口播字串>] --write',
    '      （R056：registry 須為 published，且 finalize 當下用 sync-published-registry.py --proof 重驗同集 RSS；',
    '        逐字稿與 anchor 選填但必須成對；--rss-file <file> 只供測試／離線重放）',
    'finalize deferred：--outcome deferred --reason <未完成原因> --write',
  ].join('\n')
}

function parseArgs(argv) {
  const options = { podcastDir: DEFAULT_PODCAST_DIR }
  const actions = new Map([
    ['--status', 'status'],
    ['--prepare', 'prepare'],
    ['--check', 'check'],
    ['--finalize', 'finalize'],
  ])
  const valueFlags = new Map([
    ['--episode', 'episodeArg'],
    ['--podcast-dir', 'podcastDir'],
    ['--outcome', 'outcome'],
    ['--transcript', 'transcript'],
    ['--anchor', 'anchor'],
    ['--reason', 'reason'],
    ['--rss-file', 'rssFile'],
  ])
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index]
    if (actions.has(token)) {
      if (options.action) throw new Error(`四種模式只能擇一\n${usage()}`)
      options.action = actions.get(token)
      continue
    }
    if (token === '--write') {
      options.write = true
      continue
    }
    if (token === '--help' || token === '-h') {
      options.help = true
      continue
    }
    const key = valueFlags.get(token)
    const value = argv[index + 1]
    if (!key || !value || value.startsWith('--')) throw new Error(`未知參數或缺值：${token}\n${usage()}`)
    options[key] = ['podcastDir', 'rssFile'].includes(key) ? path.resolve(value) : value
    index += 1
  }
  if (options.help) return options
  if (!options.action || !options.episodeArg) throw new Error(usage())
  if (options.write && !['prepare', 'finalize'].includes(options.action)) {
    throw new Error('--write 只可搭配 --prepare 或 --finalize')
  }
  return options
}

function sha256Bytes(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex')
}

function sha256File(file) {
  return sha256Bytes(fs.readFileSync(file))
}

function readJson(file, label = path.basename(file)) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (error) {
    throw new Error(`${label} 無法讀取：${error.message}`)
  }
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function exactKeys(value, label, required, allowed = required) {
  if (!isPlainObject(value)) throw new Error(`${label} 必須是 object`)
  for (const key of required) if (!Object.hasOwn(value, key)) throw new Error(`${label} 缺 ${key}`)
  const extra = Object.keys(value).filter((key) => !allowed.includes(key))
  if (extra.length) throw new Error(`${label} 多出欄位：${extra.join('、')}`)
}

function validIsoDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(String(value ?? ''))) return false
  const parsed = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

function calendarDaysBetween(start, end) {
  return Math.round((new Date(`${end}T00:00:00Z`) - new Date(`${start}T00:00:00Z`)) / 86_400_000)
}

function safeRelativeFile(podcastDir, rel, label) {
  if (typeof rel !== 'string' || !rel || path.isAbsolute(rel) || path.win32.isAbsolute(rel)) {
    throw new Error(`${label}.path 必須是 podcast-relative path`)
  }
  const segments = rel.split(/[\\/]/u)
  if (segments.includes('..') || segments.includes('.tmp') || segments.includes('tmp')) {
    throw new Error(`${label}.path 不得指向 traversal／暫存區：${rel}`)
  }
  const resolved = path.resolve(podcastDir, rel)
  if (!resolved.startsWith(`${podcastDir}${path.sep}`)) throw new Error(`${label}.path 逃出 podcast 目錄：${rel}`)
  return resolved
}

function assertActualTranscriptPath(rel, label) {
  if (typeof rel !== 'string' || !rel) throw new Error(`${label} 必須是明確檔案路徑`)
  const transcriptName = path.basename(rel).toLowerCase()
  if (transcriptName === 'draft.md' || transcriptName === 'rundown.md' || transcriptName.includes('outline')) {
    throw new Error(`${label}=${transcriptName} 是預寫／企劃檔，不是 actual transcript`)
  }
}

function assertSpokenAnchor(anchor, label) {
  if ([...String(anchor ?? '').trim()].length < 8) {
    throw new Error(`${label} 至少 8 個字，不能用任意短字串冒充實際口播證據`)
  }
}

function fileRef(podcastDir, role, rel) {
  const file = safeRelativeFile(podcastDir, rel, role)
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return null
  return { role, path: rel, sha256: sha256File(file) }
}

function validateRefShape(podcastDir, ref, label, issues) {
  try {
    exactKeys(ref, label, ['role', 'path', 'sha256'])
    if (typeof ref.role !== 'string' || !ref.role) throw new Error(`${label}.role 不合法`)
    if (!/^[0-9a-f]{64}$/u.test(String(ref.sha256 ?? ''))) throw new Error(`${label}.sha256 必須是 64 hex`)
    return safeRelativeFile(podcastDir, ref.path, label)
  } catch (error) {
    issues.push(error.message)
    return null
  }
}

function validateRef(podcastDir, ref, label, issues) {
  const file = validateRefShape(podcastDir, ref, label, issues)
  if (!file) return
  try {
    if (!fs.existsSync(file)) throw new Error(`${label} 找不到 ${ref.path}`)
    const actual = sha256File(file)
    if (actual !== ref.sha256) throw new Error(`${label} SHA 漂移：${ref.path}`)
  } catch (error) {
    issues.push(error.message)
  }
}

function curriculum(podcastDir) {
  const file = path.join(podcastDir, CURRICULUM_REL)
  const value = readJson(file, CURRICULUM_REL)
  if (!Array.isArray(value.chain_files) || value.chain_files.length === 0) {
    throw new Error(`${CURRICULUM_REL}.chain_files 不得為空`)
  }
  if (new Set(value.chain_files).size !== value.chain_files.length) {
    throw new Error(`${CURRICULUM_REL}.chain_files 不得重複`)
  }
  const chains = value.chain_files.map((name, index) => {
    if (path.basename(name) !== name || !name.endsWith('.json')) {
      throw new Error(`${CURRICULUM_REL}.chain_files[${index}] 不是明確 JSON 檔名`)
    }
    const rel = `產業地圖/data/chains/${name}`
    const chainFile = path.join(podcastDir, rel)
    const chain = readJson(chainFile, rel)
    if (chain.status !== 'reviewed') throw new Error(`${rel}.status 必須是 reviewed`)
    if (!validIsoDate(chain.as_of)) throw new Error(`${rel}.as_of 必須是 YYYY-MM-DD`)
    if (typeof chain.id !== 'string' || !chain.id) throw new Error(`${rel}.id 缺失`)
    return { id: chain.id, rel, value: chain, sha256: sha256File(chainFile) }
  })
  if (new Set(chains.map((chain) => chain.id)).size !== chains.length) {
    throw new Error('產業地圖 chain id 重複')
  }
  return {
    ref: { role: 'curriculum', path: CURRICULUM_REL, sha256: sha256File(file) },
    value,
    chains,
  }
}

function statePath(podcastDir) {
  return path.join(podcastDir, STATE_REL)
}

function emptyState(podcastDir) {
  const plan = curriculum(podcastDir)
  return {
    schema_version: SERIES_SCHEMA,
    series_id: 'industry-map-s1',
    start_episode: 'ep51',
    baseline_max_age_days: 45,
    curriculum_ref: plan.ref,
    episodes: [],
  }
}

function loadState(podcastDir, { allowMissing = false } = {}) {
  const file = statePath(podcastDir)
  if (!fs.existsSync(file)) {
    if (allowMissing) return { file, raw: null, value: null }
    throw new Error(`缺固定系列總表 ${STATE_REL}`)
  }
  const raw = fs.readFileSync(file, 'utf8')
  let value
  try {
    value = JSON.parse(raw)
  } catch (error) {
    throw new Error(`${STATE_REL} JSON 解析失敗：${error.message}`)
  }
  return { file, raw, value }
}

function validateState(podcastDir, state) {
  const issues = []
  try {
    exactKeys(
      state,
      STATE_REL,
      ['schema_version', 'series_id', 'start_episode', 'baseline_max_age_days', 'curriculum_ref', 'episodes'],
    )
    if (state.schema_version !== SERIES_SCHEMA) throw new Error(`${STATE_REL}.schema_version 必須是 ${SERIES_SCHEMA}`)
    if (state.series_id !== 'industry-map-s1') throw new Error(`${STATE_REL}.series_id 必須是 industry-map-s1`)
    if (!/^ep\d+$/u.test(String(state.start_episode ?? ''))) throw new Error(`${STATE_REL}.start_episode 必須是 ep<N>`)
    if (!Number.isInteger(state.baseline_max_age_days) || state.baseline_max_age_days < 7 || state.baseline_max_age_days > 180) {
      throw new Error(`${STATE_REL}.baseline_max_age_days 必須是 7–180 的整數`)
    }
    if (!Array.isArray(state.episodes)) throw new Error(`${STATE_REL}.episodes 必須是 array`)
  } catch (error) {
    return [error.message]
  }

  const plan = (() => {
    try { return curriculum(podcastDir) } catch (error) { issues.push(error.message); return null }
  })()
  const season = (() => {
    try { return loadCurriculum({ podcastDir }) } catch (error) { issues.push(error.message); return null }
  })()
  validateRef(podcastDir, state.curriculum_ref, 'curriculum_ref', issues)
  if (state.curriculum_ref?.role !== 'curriculum') issues.push('curriculum_ref.role 必須是 curriculum')
  if (state.curriculum_ref?.path !== CURRICULUM_REL) issues.push(`curriculum_ref.path 必須是 ${CURRICULUM_REL}`)
  if (plan && state.curriculum_ref?.sha256 !== plan.ref.sha256) {
    issues.push('curriculum_ref SHA 已變；先重跑 --prepare 明確採用新版課綱')
  }

  const episodeKeys = new Set()
  let previousNumber = 0
  let preparedCount = 0
  const coveredFirstPass = new Set()
  const progressedFirstPass = new Set()
  for (let index = 0; index < state.episodes.length; index += 1) {
    const entry = state.episodes[index]
    const label = `episodes[${index}]`
    try {
      exactKeys(entry, label, ENTRY_KEYS, [...ENTRY_KEYS, 'publication_ref'])
      if (!/^ep\d+$/u.test(String(entry.episode ?? ''))) throw new Error(`${label}.episode 必須是 ep<N>`)
      const number = Number(entry.episode.slice(2))
      if (number <= previousNumber) throw new Error(`${label}.episode 必須嚴格遞增`)
      previousNumber = number
      if (episodeKeys.has(entry.episode)) throw new Error(`${label}.episode 重複`)
      episodeKeys.add(entry.episode)
      if (!validIsoDate(entry.air_date)) throw new Error(`${label}.air_date 必須是 YYYY-MM-DD`)
      if (!PURPOSES.has(entry.purpose)) throw new Error(`${label}.purpose 不合法`)
      if (!STAGES.has(entry.stage)) throw new Error(`${label}.stage 不合法`)
      if (entry.stage === 'prepared') preparedCount += 1
      if (!Array.isArray(entry.input_refs)) throw new Error(`${label}.input_refs 必須是 array`)
      if (new Set(entry.input_refs.map((ref) => ref?.role)).size !== entry.input_refs.length) {
        throw new Error(`${label}.input_refs role 重複`)
      }
      exactKeys(entry.momentum, `${label}.momentum`, ['as_of', 'assessment', 'summary', 'strongest_counterevidence'])
      if (entry.momentum.as_of !== null && !validIsoDate(entry.momentum.as_of)) {
        throw new Error(`${label}.momentum.as_of 必須是 null 或 YYYY-MM-DD`)
      }
      if (!MOMENTUM_ASSESSMENTS.has(entry.momentum.assessment)) throw new Error(`${label}.momentum.assessment 不合法`)
      exactKeys(entry.view_update, `${label}.view_update`, [
        'decision', 'previous_episode', 'summary', 'checkpoint', 'invalidation', 'draft_anchor',
      ])
      if (!VIEW_DECISIONS.has(entry.view_update.decision)) throw new Error(`${label}.view_update.decision 不合法`)
      if (entry.view_update.previous_episode !== null && !/^ep\d+$/u.test(String(entry.view_update.previous_episode))) {
        throw new Error(`${label}.view_update.previous_episode 必須是 null 或 ep<N>`)
      }
      if (entry.stage !== 'covered' && (entry.publication_ref ?? null) !== null) {
        throw new Error(`${label} 只有 covered 可以有 publication_ref`)
      }
      if (entry.stage === 'prepared') {
        if (entry.transcript_ref !== null || entry.spoken_anchor !== null || entry.defer_reason !== null) {
          throw new Error(`${label} prepared 不得先填錄後欄位`)
        }
      }
      if (entry.stage === 'covered') {
        // R056：已播完以 RSS 上架為準（registry published 由 sync-published-registry 依 RSS 寫入，見下方
        // registry 檢查）。逐字稿與 anchor 是事後補充：要嘛兩個都填且可驗，要嘛兩個都 null，不接受只填一半。
        const rssOnly = entry.transcript_ref === null && entry.spoken_anchor === null
        if (rssOnly || (entry.publication_ref ?? null) !== null) assertPublicationRef(entry.publication_ref, entry, `${label}.publication_ref`)
        if (!rssOnly) {
          if (!isPlainObject(entry.transcript_ref) || typeof entry.spoken_anchor !== 'string' || !entry.spoken_anchor.trim()) {
            throw new Error(`${label} covered 的 transcript_ref 與 spoken_anchor 必須兩者皆有效，或兩者皆 null（R056 只以 RSS 上架為準）`)
          }
          assertActualTranscriptPath(entry.transcript_ref.path, `${label}.transcript_ref.path`)
          assertSpokenAnchor(entry.spoken_anchor, `${label}.spoken_anchor`)
        }
        if (entry.defer_reason !== null) throw new Error(`${label} covered.defer_reason 必須是 null`)
        if (entry.purpose === 'first_pass') {
          if (coveredFirstPass.has(entry.chain_id)) throw new Error(`${label} 重複完成 first_pass ${entry.chain_id}`)
          coveredFirstPass.add(entry.chain_id)
        }
      }
      if (entry.stage === 'deferred') {
        if (typeof entry.defer_reason !== 'string' || !entry.defer_reason.trim()) {
          throw new Error(`${label} deferred 必須填 defer_reason`)
        }
        if (entry.transcript_ref !== null || entry.spoken_anchor !== null) {
          throw new Error(`${label} deferred 不得冒充已口播完成`)
        }
      }
    } catch (error) {
      issues.push(error.message)
      continue
    }

    const chain = entry.chain_id === null ? null : plan?.chains.find((item) => item.id === entry.chain_id)
    if (entry.chain_id !== null && !chain) issues.push(`${label}.chain_id 不在 curriculum：${entry.chain_id}`)
    if (entry.chain_id === null && entry.chain_ref !== null) {
      issues.push(`${label}.chain_id 是 null（本週沒有 reviewed chain 檔），chain_ref 也必須是 null，不得借別條鏈的教材身分`)
    }
    try {
      const entryContract = loadEpisodeContract({ podcastDir, episodeArg: entry.episode })
      if (entryContract.slotType !== 'wed') issues.push(`${label} 對應 registry slot=${entryContract.slotType}，產業地圖只允許 Wednesday`)
      if (entryContract.registry.air_date !== entry.air_date) {
        issues.push(`${label}.air_date=${entry.air_date} 與 registry ${entryContract.registry.air_date} 不符`)
      }
      if (entry.stage === 'covered' && entryContract.registry.status !== 'published') {
        issues.push(`${label} registry status=${entryContract.registry.status}；只有已驗 published actual 才能是 covered`)
      }
    } catch (error) {
      issues.push(`${label} episode contract：${error.message}`)
    }
    if (entry.purpose === 'first_pass' && entry.stage === 'covered' && entry.chain_id !== null) {
      progressedFirstPass.add(entry.chain_id)
    }
    // 本週該講什麼由 25 週課表按 air_date 決定；state 只能忠實複述那一格，不得自行選鏈或改用途。
    if (season) {
      const week = findCurriculumWeek(season, entry.air_date)
      if (!week) {
        if (!isPreSeason(season, entry.air_date)) {
          issues.push(`${label}.air_date ${stampDate(entry.air_date)} 不在 25 週課表內；先改 data/industry-map-curriculum.json，不得臨時插一週`)
        }
      } else {
        if (entry.chain_id !== week.chain_id) {
          issues.push(`${label}.chain_id=${String(entry.chain_id)} 與課表 W${String(week.week).padStart(2, '0')} 的 ${String(week.chain_id)} 不符`)
        }
        if (entry.purpose !== week.purpose) {
          issues.push(`${label}.purpose=${entry.purpose} 與課表 W${String(week.week).padStart(2, '0')} 的 ${week.purpose} 不符`)
        }
      }
    }
    if (entry.chain_ref !== null) {
      if (entry.stage === 'prepared') validateRef(podcastDir, entry.chain_ref, `${label}.chain_ref`, issues)
      else validateRefShape(podcastDir, entry.chain_ref, `${label}.chain_ref`, issues)
    }
    if (chain) {
      if (entry.chain_ref?.role !== 'chain') issues.push(`${label}.chain_ref.role 必須是 chain`)
      if (entry.chain_ref?.path !== chain.rel) issues.push(`${label}.chain_ref.path 應為 ${chain.rel}`)
      if (entry.chain_ref?.sha256 !== chain.sha256 && entry.stage === 'prepared') {
        issues.push(`${label}.chain_ref SHA 已變；先重跑 --prepare 明確更新本週 baseline`)
      }
      if (entry.stage === 'prepared') {
        const age = calendarDaysBetween(chain.value.as_of, entry.air_date)
        if (age < 0 || age > state.baseline_max_age_days) {
          issues.push(`${label} 產業 baseline ${chain.value.as_of} 距 air date ${entry.air_date} 為 ${age} 天；超過 ${state.baseline_max_age_days} 天須重驗，不必每週全量重抓`)
        }
      }
    }
    for (const [refIndex, ref] of entry.input_refs.entries()) {
      if (entry.stage === 'prepared') validateRef(podcastDir, ref, `${label}.input_refs[${refIndex}]`, issues)
      else validateRefShape(podcastDir, ref, `${label}.input_refs[${refIndex}]`, issues)
      if (!REQUIRED_INPUT_ROLES.includes(ref?.role)) issues.push(`${label}.input_refs[${refIndex}].role 未知：${String(ref?.role)}`)
      if (ref?.path && !ref.path.startsWith(`${entry.episode}/`)) {
        issues.push(`${label}.input_refs[${refIndex}] 必須指向當集 ${entry.episode}/`)
      }
    }
    if (entry.transcript_ref !== null) {
      validateRef(podcastDir, entry.transcript_ref, `${label}.transcript_ref`, issues)
      if (entry.transcript_ref?.role !== 'transcript') issues.push(`${label}.transcript_ref.role 必須是 transcript`)
      try {
        const transcript = fs.readFileSync(safeRelativeFile(podcastDir, entry.transcript_ref.path, `${label}.transcript_ref`), 'utf8')
        if (!transcript.includes(entry.spoken_anchor)) issues.push(`${label}.spoken_anchor 在 actual transcript 找不到`)
      } catch {
        // validateRef 已回報。
      }
    }
  }
  if (preparedCount > 1) issues.push('series 同時只能有一筆 prepared')
  const firstPrepared = state.episodes.findIndex((entry) => entry.stage === 'prepared')
  if (firstPrepared !== -1 && firstPrepared !== state.episodes.length - 1) {
    issues.push('prepared 必須是 episodes 最後一筆；不得跳過未結週次')
  }
  return issues
}

function completedChainIds(state) {
  return new Set(state.episodes
    .filter((entry) => entry.stage === 'covered' && entry.purpose === 'first_pass')
    .map((entry) => entry.chain_id))
}

// 本季排課的唯一權威是 data/industry-map-curriculum.json：用 air_date 查那一格，
// 不再用「chain_files 裡第一個還沒 covered 的鏈」推導——那個推導只能表達一鏈一週。
function seasonWeekFor(podcastDir, airDate) {
  const doc = loadCurriculum({ podcastDir })
  return { doc, week: findCurriculumWeek(doc, airDate) }
}

// 課表第一週之前的集數屬前導（本季是 EP51），不在課表之內；起點由課表自己說，不另外釘一個常數。
function isPreSeason(doc, airDate) {
  const first = doc?.weeks?.[0]?.air_date
  return typeof airDate === 'string' && typeof first === 'string' && airDate < first
}

// covered 是「這一格實際播過」的進度：registry published（RSS 上架證明，R056）即成立；有逐字稿時再補
// 同集 transcript＋8 字以上 anchor 作為口播證據。不追認研究品質。
// deferred 記的是**未完成的原因**，不是完成證據；把它算進已結清，等於 25 週全部延期也能宣告整季 COMPLETE。
function coveredWeeks(state) {
  return new Set(state.episodes.filter((entry) => entry.stage === 'covered').map((entry) => entry.air_date))
}

function deferredEntries(state) {
  return new Map(state.episodes.filter((entry) => entry.stage === 'deferred').map((entry) => [entry.air_date, entry]))
}

function coveredEpisodes(state) {
  return new Set(state.episodes.filter((entry) => entry.stage === 'covered').map((entry) => entry.episode))
}

const RESCHEDULE_HINT = '要改順序請先改課表並過 check-industry-map-curriculum。'

// 準備 Wn 之前，W01…W(n-1) 每一格都要有 covered 的實錄。日期翻到了不是把課上完的證據：
// revisit_of 只綁得住「宣告有回看對象」的那幾週，first_pass 的 revisit_of 是 null，
// 只查 revisit_of 的話 W04 first_pass 可以在 W01–W03 從未建立時直接開講。
function lessonBlockers(doc, week, state) {
  const covered = coveredWeeks(state)
  const deferred = deferredEntries(state)
  const blockers = []
  for (const prior of doc.weeks) {
    if (prior.week >= week.week) continue
    if (covered.has(prior.air_date)) continue
    const label = `W${String(prior.week).padStart(2, '0')}`
    const entry = deferred.get(prior.air_date)
    blockers.push(entry
      ? `課表 ${label}（${stampDate(prior.air_date)}）是 deferred（${String(entry.defer_reason ?? '未填原因')}），`
        + `尚未 covered；延期是未完成，不是已學完，該課次的義務要 carry forward。${RESCHEDULE_HINT}`
      : `課表 ${label}（${stampDate(prior.air_date)}）尚未 covered（missing：這一週連 series entry 都沒有）；`
        + `不得跳過未結週次。${RESCHEDULE_HINT}`)
  }
  const target = String(week.revisit_of ?? '')
  if (/^W\d{2}$/u.test(target)) {
    const prior = doc.weeks.find((item) => `W${String(item.week).padStart(2, '0')}` === target)
    if (!prior) blockers.push(`課表 W${String(week.week).padStart(2, '0')}.revisit_of=${target} 不在本季 25 週內`)
    else if (!covered.has(prior.air_date)) {
      blockers.push(`本週 revisit_of=${target}（${stampDate(prior.air_date)}）尚未 covered；`
        + `不得跳過未結週次。${RESCHEDULE_HINT}`)
    }
  } else if (/^ep\d+$/u.test(target)) {
    // 回看前導集（本季是 EP51）也一樣：那一集沒有 covered 的實錄，就沒有可回看的內容。
    if (!coveredEpisodes(state).has(target)) {
      blockers.push(`本週 revisit_of=${target} 在 series state 尚未 covered；`
        + `回看對象必須先有實錄逐字稿與口播 anchor。${RESCHEDULE_HINT}`)
    }
  }
  return blockers
}

// 整季完成＝每一格都有 covered 的實錄。deferred 與從未建立的週次都留在未完成。
function seasonComplete(doc, state) {
  const covered = coveredWeeks(state)
  return doc.weeks.every((week) => covered.has(week.air_date))
}

function expectedInputPath(episodeArg, role) {
  const names = {
    recording_market_pack: 'recording-market-pack.json',
    market_pack: 'market-pack.json',
    sector_board: 'sector-board.json',
    research_codex: 'research-codex.md',
    research_claude: 'research-claude.md',
    editorial_debate: 'editorial-debate.md',
    editorial_thesis: 'editorial-thesis.md',
    rundown: 'rundown.md',
    draft: 'draft.md',
  }
  return `${episodeArg}/${names[role]}`
}

function inputRefs(podcastDir, episodeArg) {
  return REQUIRED_INPUT_ROLES
    .map((role) => fileRef(podcastDir, role, expectedInputPath(episodeArg, role)))
    .filter(Boolean)
}

function refreshPreparedEntry(podcastDir, contract, state, plan) {
  const current = state.episodes.at(-1)
  if (!current || current.stage !== 'prepared' || current.episode !== contract.episodeArg) return null
  const chain = current.chain_id === null ? null : plan.chains.find((item) => item.id === current.chain_id)
  if (current.chain_id !== null && !chain) throw new Error(`current prepared chain 不在 curriculum：${current.chain_id}`)
  const nextInputRefs = inputRefs(podcastDir, contract.episodeArg)
  const previousByRole = new Map(current.input_refs.map((ref) => [ref.role, ref.sha256]))
  const nextByRole = new Map(nextInputRefs.map((ref) => [ref.role, ref.sha256]))
  const dynamicRoles = ['recording_market_pack', 'market_pack', 'sector_board']
  const nextChainRef = chain ? { role: 'chain', path: chain.rel, sha256: chain.sha256 } : null
  const evidenceChanged = (current.chain_ref?.sha256 ?? null) !== (nextChainRef?.sha256 ?? null)
    || dynamicRoles.some((role) => (previousByRole.get(role) ?? null) !== (nextByRole.get(role) ?? null))
  return {
    ...current,
    air_date: contract.registry.air_date,
    chain_ref: nextChainRef,
    input_refs: nextInputRefs,
    ...(evidenceChanged ? {
      market_link: '',
      momentum: {
        as_of: null,
        assessment: 'pending',
        summary: '',
        strongest_counterevidence: '',
      },
      view_update: {
        decision: 'pending',
        previous_episode: null,
        summary: '',
        checkpoint: '',
        invalidation: '',
        draft_anchor: '',
      },
    } : {}),
  }
}

function prepareState(podcastDir, contract, previous) {
  if (contract.slotType !== 'wed') throw new Error(`${contract.episodeArg} slot=${contract.slotType}，產業地圖系列只在 Wednesday 準備`)
  const plan = curriculum(podcastDir)
  const state = previous ?? emptyState(podcastDir)
  if (!previous && contract.episodeArg !== state.start_episode) {
    throw new Error(`找不到既有 ${STATE_REL}；只允許從 ${state.start_episode} bootstrap，${contract.episodeArg} 必須先還原總表，不能失憶重開`)
  }
  state.curriculum_ref = plan.ref
  const refresh = refreshPreparedEntry(podcastDir, contract, state, plan)
  if (refresh) {
    state.episodes[state.episodes.length - 1] = refresh
    return { state, disposition: 'REFRESHED', entry: refresh }
  }
  const unresolved = state.episodes.find((entry) => entry.stage === 'prepared')
  if (unresolved) {
    throw new Error(`${unresolved.episode} 仍是 prepared；先依 actual transcript finalize，不能猜進度或跳到 ${contract.episodeArg}`)
  }
  if (state.episodes.some((entry) => entry.episode === contract.episodeArg)) {
    throw new Error(`${contract.episodeArg} 已有 series entry，不得覆寫或重複新增`)
  }
  const airDate = contract.registry.air_date
  const { doc: season, week } = seasonWeekFor(podcastDir, airDate)
  if (!week) {
    if (seasonComplete(season, state)) return { state, disposition: 'COMPLETE', entry: null }
    throw new Error(`${airDate ? stampDate(airDate) : String(airDate)} 不在 25 週課表內；`
      + '本季排課的唯一權威是 data/industry-map-curriculum.json，不得臨時選一條鏈補上')
  }
  const blockers = lessonBlockers(season, week, state)
  if (blockers.length) throw new Error(blockers.join('\n'))
  const chain = week.chain_id === null ? null : plan.chains.find((item) => item.id === week.chain_id)
  if (week.chain_id !== null && !chain) {
    throw new Error(`課表 W${String(week.week).padStart(2, '0')}.chain_id=${week.chain_id} 不在 data/industry-map-curriculum.json`)
  }
  const entry = {
    episode: contract.episodeArg,
    air_date: airDate,
    chain_id: week.chain_id,
    purpose: week.purpose,
    stage: 'prepared',
    chain_ref: chain ? { role: 'chain', path: chain.rel, sha256: chain.sha256 } : null,
    input_refs: inputRefs(podcastDir, contract.episodeArg),
    market_link: '',
    momentum: {
      as_of: null,
      assessment: 'pending',
      summary: '',
      strongest_counterevidence: '',
    },
    view_update: {
      decision: 'pending',
      previous_episode: null,
      summary: '',
      checkpoint: '',
      invalidation: '',
      draft_anchor: '',
    },
    transcript_ref: null,
    spoken_anchor: null,
    defer_reason: null,
  }
  state.episodes.push(entry)
  return { state, disposition: 'PREPARED', entry }
}

function verifyDynamicInputs(podcastDir, contract, entry, issues) {
  const refs = new Map(entry.input_refs.map((ref) => [ref.role, ref]))
  const missingRoles = REQUIRED_INPUT_ROLES.filter((role) => !refs.has(role))
  if (missingRoles.length) issues.push(`本週 input_refs 未齊：${missingRoles.join('、')}`)
  const expectedPaths = Object.fromEntries(REQUIRED_INPUT_ROLES.map((role) => [role, expectedInputPath(contract.episodeArg, role)]))
  for (const [role, ref] of refs) {
    if (expectedPaths[role] && ref.path !== expectedPaths[role]) {
      issues.push(`${role}.path 必須是 ${expectedPaths[role]}，不可借別集 artifact`)
    }
  }
  const parseRole = (role) => {
    const ref = refs.get(role)
    if (!ref) return null
    try { return readJson(path.join(podcastDir, ref.path), ref.path) } catch (error) { issues.push(error.message); return null }
  }
  const recordingPack = parseRole('recording_market_pack')
  const marketPack = parseRole('market_pack')
  const sectorBoard = parseRole('sector_board')
  for (const [role, pack] of [['recording_market_pack', recordingPack], ['market_pack', marketPack]]) {
    if (!pack) continue
    if (pack.schema_version !== 'market-pack/v1') issues.push(`${role}.schema_version 必須是 market-pack/v1`)
    if (pack.episode !== contract.episode) issues.push(`${role}.episode 必須是 ${contract.episode}`)
    if (entry.momentum.as_of !== null && pack.as_of !== entry.momentum.as_of) {
      issues.push(`${role}.as_of=${String(pack.as_of)}，必須等於 momentum.as_of=${entry.momentum.as_of}`)
    }
  }
  if (recordingPack && entry.momentum.as_of !== null
    && recordingPack.extensions?.recording_freshness?.price_as_of !== entry.momentum.as_of) {
    issues.push('recording_market_pack recording_freshness.price_as_of 必須等於 momentum.as_of')
  }
  if (sectorBoard) {
    if (sectorBoard.schema_version !== 'sector-board/v1') issues.push('sector_board.schema_version 必須是 sector-board/v1')
    if (sectorBoard.episode !== contract.episode) issues.push(`sector_board.episode 必須是 ${contract.episode}`)
    if (entry.momentum.as_of !== null && sectorBoard.window?.as_of !== entry.momentum.as_of) {
      issues.push(`sector_board.window.as_of=${String(sectorBoard.window?.as_of)}，必須等於 momentum.as_of=${entry.momentum.as_of}`)
    }
  }
  const runChecker = (label, toolName, args) => {
    const checker = path.join(podcastDir, 'tools', toolName)
    if (!fs.existsSync(checker)) {
      issues.push(`${label} canonical checker 不存在：tools/${toolName}`)
      return
    }
    const child = spawnSync(process.execPath, [checker, ...args], {
      cwd: podcastDir,
      encoding: 'utf8',
      timeout: 120_000,
    })
    if (child.status !== 0) {
      const detail = `${child.stdout ?? ''}\n${child.stderr ?? ''}`.trim().slice(-600)
      issues.push(`${label} canonical checker 未通過（exit ${String(child.status)}）${detail ? `：${detail}` : ''}`)
    }
  }
  const recordingRef = refs.get('recording_market_pack')
  if (recordingRef) runChecker('recording_market_pack', 'check-market-pack.mjs', [
    '--pack', path.join(podcastDir, recordingRef.path), '--profile', 'recording',
  ])
  const marketRef = refs.get('market_pack')
  if (marketRef) runChecker('market_pack', 'check-market-pack.mjs', [
    '--pack', path.join(podcastDir, marketRef.path),
  ])
  const sectorRef = refs.get('sector_board')
  if (sectorRef && marketRef) runChecker('sector_board', 'check-sector-board.mjs', [
    '--scan', path.join(podcastDir, sectorRef.path),
    '--market-pack', path.join(podcastDir, marketRef.path),
  ])
}

export function checkIndustryMapWeek({ podcastDir = DEFAULT_PODCAST_DIR, episodeArg }) {
  const root = path.resolve(podcastDir)
  let contract
  try {
    contract = loadEpisodeContract({ podcastDir: root, episodeArg })
  } catch (error) {
    return { status: 'BLOCKED', exitCode: 1, issues: [`episode contract：${error.message}`], contract: null }
  }
  if (contract.slotType !== 'wed' || contract.episode < 51) {
    return { status: 'SKIPPED', exitCode: 0, issues: [], contract, message: '非 EP51+ Wednesday，不套產業地圖系列 gate' }
  }
  let loaded
  try {
    loaded = loadState(root)
  } catch (error) {
    return { status: 'BLOCKED', exitCode: 1, issues: [error.message], contract }
  }
  const issues = validateState(root, loaded.value)
  const plan = (() => {
    try { return curriculum(root) } catch { return null }
  })()
  let season = null
  try {
    season = loadCurriculum({ podcastDir: root })
  } catch (error) {
    issues.push(error.message)
  }
  if (season && seasonComplete(season, loaded.value)) {
    return issues.length
      ? { status: 'BLOCKED', exitCode: 1, issues, contract }
      : { status: 'COMPLETE', exitCode: 0, issues: [], contract, state: loaded.value }
  }
  const entry = loaded.value.episodes.find((item) => item.episode === contract.episodeArg)
  if (!entry) {
    issues.push(`${contract.episodeArg} 缺 series entry；先跑 --prepare --episode ${contract.episodeArg} --write`)
  } else {
    if (entry.stage !== 'prepared') issues.push(`${contract.episodeArg}.stage 必須是 prepared 才能錄音，收到 ${entry.stage}`)
    const week = season ? findCurriculumWeek(season, entry.air_date) : null
    if (season && !week) {
      issues.push(`${contract.episodeArg} 的 air_date ${stampDate(entry.air_date)} 不在 25 週課表內`)
    }
    if (season && week) {
      if (entry.chain_id !== week.chain_id) {
        issues.push(`${contract.episodeArg} 應照課表 W${String(week.week).padStart(2, '0')} 走 ${String(week.chain_id)}，不可換成 ${String(entry.chain_id)}`)
      }
      if (entry.purpose !== week.purpose) {
        issues.push(`${contract.episodeArg}.purpose=${entry.purpose} 與課表 W${String(week.week).padStart(2, '0')} 的 ${week.purpose} 不符`)
      }
      for (const blocker of lessonBlockers(season, week, {
        episodes: loaded.value.episodes.filter((item) => item.episode !== entry.episode),
      })) issues.push(blocker)
    }
    verifyDynamicInputs(root, contract, entry, issues)
    if (!entry.market_link.trim()) issues.push('market_link 必須把第一段市場結構接到第二段產業問題')
    if (entry.momentum.as_of === null) issues.push('momentum.as_of 尚未更新')
    else {
      const age = calendarDaysBetween(entry.momentum.as_of, entry.air_date)
      if (age < 0 || age > 4) issues.push(`momentum.as_of 距 air date ${age} 天，必須使用本週最新完整交易日`)
    }
    if (['pending', 'not_evaluable'].includes(entry.momentum.assessment)) {
      issues.push(`momentum.assessment=${entry.momentum.assessment}；每週三必須完成動能判讀，不能沿用上週或跳過`)
    }
    if (!entry.momentum.summary.trim()) issues.push('momentum.summary 不得空白')
    if (!entry.momentum.strongest_counterevidence.trim()) issues.push('momentum.strongest_counterevidence 不得空白')
    if (entry.view_update.decision === 'pending') issues.push('view_update.decision 必須明寫維持、加強、弱化、反轉、發起或 no_call')
    if (!entry.view_update.summary.trim()) issues.push('view_update.summary 不得空白')
    if (!entry.view_update.checkpoint.trim()) issues.push('view_update.checkpoint 不得空白')
    if (!entry.view_update.invalidation.trim()) issues.push('view_update.invalidation 不得空白')
    if (!entry.view_update.draft_anchor.trim()) issues.push('view_update.draft_anchor 不得空白')
    const historyDecisions = new Set(['maintain', 'strengthen', 'weaken', 'reverse'])
    if (historyDecisions.has(entry.view_update.decision)) {
      const previous = loaded.value.episodes.find((item) => item.episode === entry.view_update.previous_episode)
      if (!previous || previous.episode === entry.episode) issues.push('觀點維持／修正必須指向 prior series episode')
      else if (previous.chain_id !== entry.chain_id) issues.push('觀點維持／修正只能指向同一條產業鏈的 prior series episode')
    }
    if (['initiate', 'no_call'].includes(entry.view_update.decision) && entry.view_update.previous_episode !== null) {
      issues.push(`${entry.view_update.decision} 的 previous_episode 應為 null`)
    }
    const draftRef = entry.input_refs.find((ref) => ref.role === 'draft')
    if (draftRef && entry.view_update.draft_anchor.trim()) {
      try {
        const draft = fs.readFileSync(path.join(root, draftRef.path), 'utf8')
        if (!draft.includes(entry.view_update.draft_anchor)) issues.push('view_update.draft_anchor 在 current draft 找不到')
      } catch {
        // ref gate 已回報。
      }
    }
  }
  return {
    status: issues.length ? 'BLOCKED' : 'PASS',
    exitCode: issues.length ? 1 : 0,
    issues,
    contract,
    state: loaded.value,
    entry,
  }
}

function writeAtomicJson(file, value, expectedRaw) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const currentRaw = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null
  if (currentRaw !== expectedRaw) throw new Error(`${path.basename(file)} 在本輪被其他程序修改；拒絕覆蓋，請重跑`)
  const temporary = `${file}.tmp-${process.pid}`
  fs.writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 })
  const fd = fs.openSync(temporary, 'r')
  fs.fsyncSync(fd)
  fs.closeSync(fd)
  const beforeRename = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null
  if (beforeRename !== expectedRaw) {
    fs.unlinkSync(temporary)
    throw new Error(`${path.basename(file)} CAS 失敗；拒絕覆蓋`)
  }
  fs.renameSync(temporary, file)
  const readback = readJson(file, path.basename(file))
  if (JSON.stringify(readback) !== JSON.stringify(value)) throw new Error(`${path.basename(file)} readback 不一致`)
}

function statusReport(podcastDir, contract, state) {
  const plan = curriculum(podcastDir)
  const season = loadCurriculum({ podcastDir })
  const completed = completedChainIds(state)
  const covered = coveredWeeks(state)
  const deferred = deferredEntries(state)
  const last = state.episodes.at(-1) ?? null
  const thisWeek = findCurriculumWeek(season, contract.registry.air_date)
  // 「下一格」是最早還沒 covered 的那一格：deferred 留在這裡等補課，不會被跳過去。
  const nextWeek = season.weeks.find((week) => !covered.has(week.air_date)) ?? null
  const label = (week) => (week ? `W${String(week.week).padStart(2, '0')}` : null)
  return {
    episode: contract.episodeArg,
    slot: contract.slotType,
    air_date: stampDate(contract.registry.air_date),
    coverage_scope: '實際已播主題進度；不等於錄前研究驗收通過',
    covered_with_pending_research: state.episodes
      .filter(entry => entry.stage === 'covered' && (entry.momentum?.assessment === 'pending' || entry.view_update?.decision === 'pending'))
      .map(entry => entry.episode),
    season_weeks_covered: `${season.weeks.filter((week) => covered.has(week.air_date)).length}/${season.weeks.length}`,
    season_weeks_deferred: season.weeks
      .filter((week) => deferred.has(week.air_date))
      .map((week) => `${label(week)} ${stampDate(week.air_date)}：${String(deferred.get(week.air_date).defer_reason ?? '未填原因')}`),
    chains_first_pass_covered: `${completed.size}/${plan.chains.length}`,
    completed_chain_ids: plan.chains.filter((chain) => completed.has(chain.id)).map((chain) => chain.id),
    last_episode: last?.episode ?? null,
    last_stage: last?.stage ?? null,
    this_week: thisWeek ? {
      week: label(thisWeek),
      chain_id: thisWeek.chain_id,
      topic_id: thisWeek.topic_id,
      topic_label: thisWeek.topic_label,
      purpose: thisWeek.purpose,
      revisit_of: thisWeek.revisit_of,
      valuation_focus: thisWeek.valuation_focus,
      valuation_scope: thisWeek.valuation_scope,
    } : null,
    next_uncovered_week: nextWeek ? { week: label(nextWeek), air_date: stampDate(nextWeek.air_date), chain_id: nextWeek.chain_id, topic_id: nextWeek.topic_id } : null,
    complete: seasonComplete(season, state),
  }
}

// R056：RSS-only covered 的證據。只接受 sync-published-registry.py --proof 產出的形狀，
// 而且綁定同一集、同一播出日；registry 的 published 字串本身不算證據。
function assertPublicationRef(ref, entry, label) {
  if (!isPlainObject(ref)) throw new Error(`${label} 必須是 RSS 上架證明（R056 只以 RSS 為準）`)
  exactKeys(ref, label, ['role', 'episode', 'title', 'guid_sha256', 'pub_date_utc', 'pub_date_taipei', 'enclosure_url_sha256', 'rss_sha256', 'checked_at'])
  if (ref.role !== 'rss_publication') throw new Error(`${label}.role 必須是 rss_publication`)
  if (ref.episode !== entry.episode) throw new Error(`${label}.episode 與 entry 不符`)
  const number = String(entry.episode).slice(2)
  if (typeof ref.title !== 'string' || !ref.title.startsWith(`EP.${number}｜`)) throw new Error(`${label}.title 必須以 EP.${number}｜ 開頭`)
  for (const key of ['guid_sha256', 'enclosure_url_sha256', 'rss_sha256']) {
    if (!HEX64.test(String(ref[key] ?? ''))) throw new Error(`${label}.${key} 必須是 64 位 hex`)
  }
  const published = new Date(ref.pub_date_utc)
  if (typeof ref.pub_date_utc !== 'string' || Number.isNaN(published.getTime())) throw new Error(`${label}.pub_date_utc 不是有效時間`)
  if (TAIPEI_DATE.format(published) < entry.air_date) throw new Error(`${label} 上架日早於 air_date ${entry.air_date}`)
  const checked = new Date(ref.checked_at)
  if (typeof ref.checked_at !== 'string' || Number.isNaN(checked.getTime())) throw new Error(`${label}.checked_at 不是有效時間`)
  // 收據的查驗時間必須落在「上架之後、現在之前」；容許 5 分鐘時鐘誤差。
  if (checked < published) throw new Error(`${label}.checked_at 早於 RSS 上架時間`)
  if (checked.getTime() > Date.now() + 5 * 60_000) throw new Error(`${label}.checked_at 晚於現在`)
}

function rssPublicationProof(podcastDir, episodeArg, rssFile) {
  const args = [path.join(path.dirname(THIS_FILE), 'sync-published-registry.py'), '--podcast-dir', podcastDir, '--proof', episodeArg]
  if (rssFile) args.push('--rss-file', rssFile)
  // 固定系統 Python：與 post-close-trigger.sh 呼叫同一支工具時一致，不隨 PATH 變成 Homebrew 版本。
  const child = spawnSync(SYSTEM_PYTHON, args, { encoding: 'utf8', timeout: 60_000 })
  if (child.status !== 0) {
    const detail = String(child.stderr || child.stdout || child.error?.message || '').trim().slice(0, 300)
    throw new Error(`${episodeArg} 沒有可驗的 RSS 上架證明（sync-published-registry --proof exit=${child.status}）：${detail}`)
  }
  let parsed
  try { parsed = JSON.parse(child.stdout) } catch { throw new Error(`${episodeArg} RSS 上架證明不是 JSON`) }
  if (parsed?.status !== 'PROVEN' || parsed.proof?.episode !== episodeArg) throw new Error(`${episodeArg} RSS 上架證明不完整`)
  return { role: 'rss_publication', ...parsed.proof, rss_sha256: parsed.rss_sha256, checked_at: new Date().toISOString() }
}

function finalizeState(podcastDir, contract, loaded, options) {
  const state = loaded.value
  const entry = state.episodes.find((item) => item.episode === contract.episodeArg)
  if (!entry || entry.stage !== 'prepared') throw new Error(`${contract.episodeArg} 沒有可 finalize 的 prepared entry`)
  if (!['covered', 'deferred'].includes(options.outcome)) throw new Error('--outcome 必須是 covered 或 deferred')
  if (options.outcome === 'deferred') {
    if (!String(options.reason ?? '').trim()) throw new Error('deferred 必須填 --reason')
    entry.stage = 'deferred'
    entry.defer_reason = options.reason.trim()
    return entry
  }
  if (contract.registry.status !== 'published') {
    throw new Error(`${contract.episodeArg} registry status=${contract.registry.status}；只有已驗 published actual 才能算 covered`)
  }
  // R056：registry published 就是 RSS 上架證明，足以算 covered；逐字稿與 anchor 要嘛一起給、要嘛都不給。
  if (Boolean(options.transcript) !== Boolean(options.anchor)) {
    throw new Error('--transcript 與 --anchor 必須一起給；兩個都不給＝只以 RSS 上架為準（R056）')
  }
  if (!options.transcript) {
    const proof = rssPublicationProof(podcastDir, contract.episodeArg, options.rssFile)
    assertPublicationRef(proof, entry, 'publication_ref')
    entry.stage = 'covered'
    entry.transcript_ref = null
    entry.spoken_anchor = null
    entry.publication_ref = proof
    return entry
  }
  const expectedPrefix = `${contract.episodeArg}/`
  if (!options.transcript.startsWith(expectedPrefix)) throw new Error(`transcript 必須在 ${expectedPrefix} 下`)
  assertActualTranscriptPath(options.transcript, 'transcript')
  assertSpokenAnchor(options.anchor, 'anchor')
  const transcriptFile = safeRelativeFile(podcastDir, options.transcript, 'transcript')
  if (!fs.existsSync(transcriptFile)) throw new Error(`找不到 transcript ${options.transcript}`)
  const transcript = fs.readFileSync(transcriptFile, 'utf8')
  if (!transcript.includes(options.anchor)) throw new Error('anchor 在 actual transcript 找不到')
  entry.stage = 'covered'
  entry.transcript_ref = { role: 'transcript', path: options.transcript, sha256: sha256File(transcriptFile) }
  entry.spoken_anchor = options.anchor
  return entry
}

export function main(argv = process.argv.slice(2)) {
  let options
  try {
    options = parseArgs(argv)
    if (options.help) {
      console.log(usage())
      return 0
    }
    const podcastDir = path.resolve(options.podcastDir)
    const contract = loadEpisodeContract({ podcastDir, episodeArg: options.episodeArg })
    if (options.action === 'check') {
      const result = checkIndustryMapWeek({ podcastDir, episodeArg: options.episodeArg })
      console.log(`${result.status} INDUSTRY-MAP ${contract.episodeArg} slot=${contract.slotType}`)
      for (const issue of result.issues) console.log(`  BLOCK: ${issue}`)
      return result.exitCode
    }
    if (options.action === 'status') {
      const loaded = loadState(podcastDir)
      const issues = validateState(podcastDir, loaded.value)
      if (issues.length) {
        console.log(`BLOCKED INDUSTRY-MAP STATUS ${contract.episodeArg}`)
        for (const issue of issues) console.log(`  BLOCK: ${issue}`)
        return 1
      }
      console.log(JSON.stringify(statusReport(podcastDir, contract, loaded.value), null, 2))
      return 0
    }
    if (options.action === 'prepare') {
      const loaded = loadState(podcastDir, { allowMissing: true })
      const previous = loaded.value
      if (previous) {
        const currentIndex = previous.episodes.length - 1
        const refreshableInputPrefix = `episodes[${currentIndex}].input_refs[`
        const refreshingCurrent = previous.episodes[currentIndex]?.stage === 'prepared'
          && previous.episodes[currentIndex]?.episode === contract.episodeArg
        const issues = validateState(podcastDir, previous).filter((issue) => {
          if (issue.includes('curriculum_ref SHA 已變') || issue.includes('chain_ref SHA 已變')) return false
          if (issue.startsWith('curriculum_ref SHA 漂移：')) return false
          if (refreshingCurrent && issue.startsWith(`episodes[${currentIndex}].chain_ref SHA 漂移：`)) return false
          if (previous.episodes[currentIndex]?.stage === 'prepared'
            && issue.startsWith(refreshableInputPrefix) && issue.includes('SHA 漂移')) return false
          return true
        })
        if (issues.length) throw new Error(`既有 series state 不合法：\n- ${issues.join('\n- ')}`)
      }
      const prepared = prepareState(podcastDir, contract, previous)
      if (options.write) writeAtomicJson(loaded.file, prepared.state, loaded.raw)
      console.log(`${options.write ? prepared.disposition : `PLAN_${prepared.disposition}`} INDUSTRY-MAP ${contract.episodeArg}${prepared.entry ? ` chain=${prepared.entry.chain_id}` : ''}`)
      return 0
    }
    const loaded = loadState(podcastDir)
    const beforeIssues = validateState(podcastDir, loaded.value)
    if (beforeIssues.length) throw new Error(`series state 不合法：\n- ${beforeIssues.join('\n- ')}`)
    // finalize 記錄「實際已播到哪」，不是追認錄前研究合格。
    // 已發布 transcript 可以證明講過主題；缺漏的研究判斷保留 pending，
    // 不為了放行下一集而回填歷史觀點。published/path/anchor/SHA 仍由下方核對。
    const finalized = finalizeState(podcastDir, contract, loaded, options)
    const afterIssues = validateState(podcastDir, loaded.value)
    if (afterIssues.length) throw new Error(`finalize 後 state 不合法：\n- ${afterIssues.join('\n- ')}`)
    if (options.write) writeAtomicJson(loaded.file, loaded.value, loaded.raw)
    console.log(`${options.write ? 'FINALIZED' : 'PLAN_FINALIZE'} INDUSTRY-MAP ${contract.episodeArg} stage=${finalized.stage}`)
    console.log('COVERAGE_SCOPE 實際已播主題進度；不代表錄前研究、數據或預測通過驗收')
    return 0
  } catch (error) {
    console.error(`BLOCKED INDUSTRY-MAP：${error.message}`)
    return 1
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === THIS_FILE) {
  process.exitCode = main()
}
