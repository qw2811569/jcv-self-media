#!/usr/bin/env node
// 25 週課表的機械欄位住在 data/industry-map-curriculum.json，散文住在 industry-map-roadmap.md。
// 兩邊都可以被人手改，這支工具負責讓「改到不一致」立刻變紅：它不生成 Markdown、也不從 Markdown 抽取，
// 只逐格比對。生成會讓那張表永遠相符（等於廢掉這道檢查），抽取會把標題排版變成程式契約。

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const THIS_FILE = fileURLToPath(import.meta.url)
const DEFAULT_PODCAST_DIR = path.resolve(path.dirname(THIS_FILE), '..')

export const CURRICULUM_REL = 'data/industry-map-curriculum.json'
const ROADMAP_REL = 'industry-map-roadmap.md'
const OVERVIEW_TABLE_HEADING = '## 25 週一覽'
const OVERVIEW_REL = '產業地圖/data/overview.json'
const VALUATION_REL = '產業地圖/data/valuation.json'
const REGISTRY_REL = 'episode-registry.json'
const CHAIN_DIR_REL = '產業地圖/data/chains'

const SCHEMA_VERSION = 'industry-map-curriculum/v1'
const SEASON_WEEKS = 25
const SEASON_FIRST_AIR_DATE = '2026-09-09'
const WEEKDAY_LABELS = Object.freeze(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'])

export const CURRICULUM_PURPOSES = Object.freeze([
  'first_pass', 'deepen', 'revisit', 'cross_chain', 'review', 'practicum',
])
// chain_id 只在真的有 reviewed chain 檔時才填；跨鏈、復盤、學員動手課與兩條支線都沒有 chain 檔。
const CHAIN_REQUIRED_PURPOSES = Object.freeze(['first_pass', 'deepen', 'revisit'])
const REVISIT_REQUIRED_PURPOSES = Object.freeze(['deepen', 'revisit'])

const WEEK_KEYS = Object.freeze([
  'week', 'air_date', 'episode', 'chain_id', 'topic_id', 'topic_label', 'subtitle',
  'purpose', 'revisit_of', 'material_status', 'valuation_focus', 'valuation_scope', 'valuation_gap',
])
const DOC_KEYS = Object.freeze([
  'schema_version', 'series_id', 'season_label', 'roadmap_path', 'valuation_path', 'weeks',
])

function readJson(file, label) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (error) {
    throw new Error(`${label} 無法讀取：${error.message}`)
  }
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function exactKeys(value, label, keys) {
  if (!isPlainObject(value)) throw new Error(`${label} 必須是 object`)
  for (const key of keys) if (!Object.hasOwn(value, key)) throw new Error(`${label} 缺 ${key}`)
  const extra = Object.keys(value).filter((key) => !keys.includes(key))
  if (extra.length) throw new Error(`${label} 多出欄位：${extra.join('、')}`)
}

// 日期一律交給 Date 物件推算，禁手算 epoch；每一列都印完整西元年＋星期。
function parseIsoDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(String(value ?? ''))) return null
  const parsed = new Date(`${value}T00:00:00Z`)
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) return null
  return parsed
}

export function stampDate(value) {
  const parsed = parseIsoDate(value)
  if (!parsed) return String(value)
  return `${value}(${WEEKDAY_LABELS[parsed.getUTCDay()]})`
}

function addWeeks(isoDate, count) {
  const parsed = parseIsoDate(isoDate)
  const next = new Date(parsed.getTime() + count * 7 * 86_400_000)
  return next.toISOString().slice(0, 10)
}

function chainIdsFromOverview(podcastDir) {
  const overview = readJson(path.join(podcastDir, OVERVIEW_REL), OVERVIEW_REL)
  if (!Array.isArray(overview.chain_files) || !overview.chain_files.length) {
    throw new Error(`${OVERVIEW_REL}.chain_files 不得為空`)
  }
  return overview.chain_files.map((name) => {
    if (path.basename(name) !== name || !name.endsWith('.json')) {
      throw new Error(`${OVERVIEW_REL}.chain_files 含非法檔名：${name}`)
    }
    const rel = `${CHAIN_DIR_REL}/${name}`
    const chain = readJson(path.join(podcastDir, rel), rel)
    if (typeof chain.id !== 'string' || !chain.id) throw new Error(`${rel}.id 缺失`)
    return chain.id
  })
}

function valuationIndex(podcastDir) {
  const value = readJson(path.join(podcastDir, VALUATION_REL), VALUATION_REL)
  if (!Array.isArray(value.companies) || !value.companies.length) {
    throw new Error(`${VALUATION_REL}.companies 不得為空`)
  }
  const byScope = new Map()
  for (const company of value.companies) {
    if (typeof company.ticker !== 'string' || !company.ticker) throw new Error(`${VALUATION_REL} 有公司缺 ticker`)
    for (const scope of company.chains ?? []) {
      if (!byScope.has(scope)) byScope.set(scope, [])
      byScope.get(scope).push(company)
    }
  }
  return byScope
}

// 接棒比較保留原問題的估值原料；新增候補不能讓尚在追蹤的公司從供料消失。
// 聯集只是研究覆蓋，不是持倉、推薦名單或市場優先排序。
export function resolveCurriculumValuationScopes(season, week) {
  const scopes = new Set(week.valuation_scope ?? [])
  const visited = new Set([week.week])
  let cursor = week
  while (['cross_chain', 'review'].includes(cursor.purpose) && /^W\d{2}$/u.test(cursor.revisit_of ?? '')) {
    const prior = season.weeks.find((item) => item.week === Number(cursor.revisit_of.slice(1)))
    if (!prior || prior.week >= cursor.week || visited.has(prior.week)) {
      throw new Error('接棒比較的 revisit_of 必須指向存在的較早週次')
    }
    visited.add(prior.week)
    for (const scope of prior.valuation_scope ?? []) scopes.add(scope)
    cursor = prior
  }
  return [...scopes]
}

function wednesdayEpisodes(podcastDir) {
  const registry = readJson(path.join(podcastDir, REGISTRY_REL), REGISTRY_REL)
  const map = new Map()
  for (const [key, entry] of Object.entries(registry.episodes ?? {})) {
    map.set(key, entry)
  }
  return map
}

function expectedTableRow(week) {
  const dateCell = week.episode
    ? `${stampDate(week.air_date)} · **${week.episode.toUpperCase()}**`
    : stampDate(week.air_date)
  return `| W${String(week.week).padStart(2, '0')} | ${dateCell} | ${week.topic_label} | ${week.subtitle} | ${week.material_status} |`
}

function expectedHeading(week) {
  const suffix = week.episode ? ` · **${week.episode.toUpperCase()}**` : ''
  return `### W${String(week.week).padStart(2, '0')} · ${stampDate(week.air_date)}${suffix} ｜ ${week.topic_label}：${week.subtitle}`
}

function validateWeeks(doc, context, issues) {
  const { chainIds, valuationScopes, registry } = context
  const seenWeeks = new Set()
  const seenDates = new Set()
  const weekKeyByLabel = new Map()

  for (const [index, week] of doc.weeks.entries()) {
    const label = `weeks[${index}]`
    try {
      exactKeys(week, label, WEEK_KEYS)
    } catch (error) {
      issues.push(error.message)
      continue
    }
    const weekLabel = `W${String(week.week).padStart(2, '0')}`
    weekKeyByLabel.set(weekLabel, week)

    if (!Number.isInteger(week.week) || week.week !== index + 1) {
      issues.push(`${label}.week 必須是 ${index + 1}，收到 ${String(week.week)}`)
    }
    if (seenWeeks.has(week.week)) issues.push(`${label}.week 重複：${String(week.week)}`)
    seenWeeks.add(week.week)

    const parsed = parseIsoDate(week.air_date)
    if (!parsed) {
      issues.push(`${label}.air_date 必須是 YYYY-MM-DD：${String(week.air_date)}`)
    } else {
      if (parsed.getUTCDay() !== 3) {
        issues.push(`${label}.air_date ${stampDate(week.air_date)} 不是週三；產業地圖只排週三`)
      }
      const expectedDate = addWeeks(SEASON_FIRST_AIR_DATE, index)
      if (week.air_date !== expectedDate) {
        issues.push(`${label}.air_date 應為 ${stampDate(expectedDate)}，收到 ${stampDate(week.air_date)}；25 週必須是連續週三，不得跳週`)
      }
      if (seenDates.has(week.air_date)) issues.push(`${label}.air_date 重複：${stampDate(week.air_date)}`)
      seenDates.add(week.air_date)
    }

    for (const field of ['topic_id', 'topic_label', 'subtitle', 'material_status']) {
      if (typeof week[field] !== 'string' || !week[field].trim()) issues.push(`${label}.${field} 不得空白`)
    }

    if (!CURRICULUM_PURPOSES.includes(week.purpose)) {
      issues.push(`${label}.purpose 不合法：${String(week.purpose)}`)
    }
    if (CHAIN_REQUIRED_PURPOSES.includes(week.purpose)) {
      if (!chainIds.includes(week.chain_id)) {
        issues.push(`${label}.chain_id 必須是 ${OVERVIEW_REL} 已 reviewed 的鏈：${String(week.chain_id)}`)
      }
    } else if (week.chain_id !== null) {
      issues.push(`${label}.purpose=${week.purpose} 沒有 reviewed chain 檔，chain_id 必須是 null，不得借別條鏈的教材身分`)
    }

    if (REVISIT_REQUIRED_PURPOSES.includes(week.purpose)) {
      if (typeof week.revisit_of !== 'string' || !week.revisit_of.trim()) {
        issues.push(`${label}.purpose=${week.purpose} 必須填 revisit_of，明寫上次講到哪裡`)
      }
    } else if (week.purpose === 'first_pass' && week.revisit_of !== null) {
      issues.push(`${label}.first_pass 的 revisit_of 必須是 null`)
    }

    // episode 只認 registry 已存在的週三型集數，未來週一律 null；不虛填 EP 號。
    if (week.episode !== null) {
      const entry = registry.get(week.episode)
      if (!/^ep[1-9][0-9]*$/u.test(String(week.episode))) {
        issues.push(`${label}.episode 必須是 ep<N> 或 null：${String(week.episode)}`)
      } else if (!entry) {
        issues.push(`${label}.episode=${week.episode} 不在 ${REGISTRY_REL}；未核准集數不得虛填`)
      } else {
        if (entry.slot_type !== 'wed') issues.push(`${label}.episode=${week.episode} 的 registry slot_type=${String(entry.slot_type)}，非週三型`)
        if (entry.air_date !== week.air_date) {
          issues.push(`${label}.episode=${week.episode} registry air_date=${stampDate(entry.air_date)}，與課表 ${stampDate(week.air_date)} 不符`)
        }
      }
    }

    if (!Array.isArray(week.valuation_scope)) {
      issues.push(`${label}.valuation_scope 必須是 array`)
      continue
    }
    if (new Set(week.valuation_scope).size !== week.valuation_scope.length) {
      issues.push(`${label}.valuation_scope 不得重複`)
    }
    if (typeof week.valuation_gap !== 'string') {
      issues.push(`${label}.valuation_gap 必須是字串（沒有缺口就寫空字串）`)
      continue
    }

    try {
      resolveCurriculumValuationScopes(doc, week)
    } catch (error) {
      issues.push(`${label} ${error.message}`)
      continue
    }
    const companies = []
    for (const scope of week.valuation_scope) {
      if (!valuationScopes.has(scope)) {
        issues.push(`${label}.valuation_scope 含 ${VALUATION_REL} 沒有的標籤：${String(scope)}`)
        continue
      }
      companies.push(...valuationScopes.get(scope))
    }
    const unique = [...new Map(companies.map((company) => [company.ticker, company])).values()]
    const ready = unique.filter((company) => company.status === 'ready')
    const notReady = unique.filter((company) => company.status !== 'ready')

    if (ready.length === 0) {
      if (week.valuation_focus !== null) {
        issues.push(`${label}.valuation_scope 裡沒有任何 status=ready 的公司，valuation_focus 必須是 null，不得指向沒有數值的公司`)
      }
      if (!week.valuation_gap.trim()) {
        issues.push(`${label} 本週估值一格數值都沒有，valuation_gap 必須誠實寫出來，不得留白讓人以為有資料`)
      }
    } else if (week.valuation_focus === null) {
      // 跨多個 scope 的週次沒有單一主角；只鎖定一條鏈時就必須指名，否則「打開估值比較台」沒有預設。
      if (week.valuation_scope.length <= 1 && !['cross_chain', 'review'].includes(week.purpose)) {
        issues.push(`${label}.valuation_scope 只鎖定一條鏈且有 status=ready 的公司，valuation_focus 不得是 null；可選：${ready.map((c) => c.ticker).join('、')}`)
      }
    } else if (!ready.some((company) => company.ticker === week.valuation_focus)) {
      issues.push(`${label}.valuation_focus=${String(week.valuation_focus)} 不是本週 scope 內 status=ready 的公司；可選：${ready.map((c) => c.ticker).join('、')}`)
    }
    // 停用格不能靜靜消失：scope 內每一家非 ready 的公司都要在 gap 文字裡被點名。
    for (const company of notReady) {
      if (!week.valuation_gap.includes(company.ticker)) {
        issues.push(`${label}.valuation_gap 沒有點名 ${company.ticker} ${company.name}（status=${company.status}）；同層有資料缺口必須誠實標缺`)
      }
    }
  }

  for (const [index, week] of doc.weeks.entries()) {
    if (!week.revisit_of && !REVISIT_REQUIRED_PURPOSES.includes(week.purpose)) continue
    const target = String(week.revisit_of ?? '')
    if (!target) continue
    const label = `weeks[${index}].revisit_of`
    if (/^ep[1-9][0-9]*$/u.test(target)) {
      const entry = registry.get(target)
      if (!entry) issues.push(`${label}=${target} 不在 ${REGISTRY_REL}`)
      else if (entry.status !== 'published') issues.push(`${label}=${target} registry status=${entry.status}；只能回看已 published 的集`)
      continue
    }
    if (!/^W\d{2}$/u.test(target)) {
      issues.push(`${label}=${target} 必須是 W<nn> 或已 published 的 ep<N>`)
      continue
    }
    const prior = weekKeyByLabel.get(target)
    if (!prior) {
      issues.push(`${label}=${target} 不在本季 25 週內`)
      continue
    }
    if (prior.week >= week.week) issues.push(`${label}=${target} 必須指向更早的週次，不得指向自己或未來`)
    if (REVISIT_REQUIRED_PURPOSES.includes(week.purpose) && week.chain_id !== null && prior.chain_id !== null && prior.chain_id !== week.chain_id) {
      issues.push(`${label}=${target} 是 ${prior.chain_id}，與本週 ${week.chain_id} 不同鏈；深化／回訪只能接同一條鏈`)
    }
  }

  const firstPassChains = new Map()
  for (const [index, week] of doc.weeks.entries()) {
    if (week.purpose !== 'first_pass' || week.chain_id === null) continue
    if (firstPassChains.has(week.chain_id)) {
      issues.push(`weeks[${index}] 重複開 first_pass ${week.chain_id}；同一條鏈只能有一次首講，續講請用 deepen／revisit`)
    }
    firstPassChains.set(week.chain_id, week.week)
  }
}

function validateRoadmapEcho(podcastDir, doc, issues) {
  const file = path.join(podcastDir, ROADMAP_REL)
  let text
  try {
    text = fs.readFileSync(file, 'utf8')
  } catch (error) {
    issues.push(`${ROADMAP_REL} 無法讀取：${error.message}`)
    return
  }
  const lines = text.split('\n')
  const tableRows = new Map()
  const headings = new Map()
  // 一覽表只認 `## 25 週一覽` 這一節；節慶週備案表也用 W<nn> 當首欄，不是同一張表。
  const overviewStart = lines.findIndex((line) => line.trim() === OVERVIEW_TABLE_HEADING)
  if (overviewStart === -1) {
    issues.push(`${ROADMAP_REL} 找不到 ${OVERVIEW_TABLE_HEADING} 一節`)
    return
  }
  let overviewEnd = lines.length
  for (let index = overviewStart + 1; index < lines.length; index += 1) {
    if (/^##\s/u.test(lines[index])) { overviewEnd = index; break }
  }
  for (const [index, line] of lines.entries()) {
    const trimmed = line.trim()
    const inOverview = index > overviewStart && index < overviewEnd
    const rowMatch = inOverview ? /^\|\s*(W\d{2})\s*\|/u.exec(trimmed) : null
    if (rowMatch) {
      if (tableRows.has(rowMatch[1])) issues.push(`${ROADMAP_REL} 的 25 週一覽出現重複列：${rowMatch[1]}`)
      else tableRows.set(rowMatch[1], trimmed)
      continue
    }
    const headingMatch = /^###\s+(W\d{2})\s+·/u.exec(trimmed)
    if (headingMatch) {
      if (headings.has(headingMatch[1])) issues.push(`${ROADMAP_REL} 出現重複週次標題：${headingMatch[1]}`)
      else headings.set(headingMatch[1], trimmed)
    }
  }

  const declared = new Set()
  for (const week of doc.weeks) {
    const key = `W${String(week.week).padStart(2, '0')}`
    declared.add(key)
    const wantRow = expectedTableRow(week)
    const gotRow = tableRows.get(key)
    if (gotRow === undefined) issues.push(`${ROADMAP_REL} 的 25 週一覽缺 ${key}`)
    else if (gotRow !== wantRow) {
      issues.push(`${ROADMAP_REL} 一覽表 ${key} 與 ${CURRICULUM_REL} 不一致\n    課表：${wantRow}\n    文件：${gotRow}`)
    }
    const wantHeading = expectedHeading(week)
    const gotHeading = headings.get(key)
    if (gotHeading === undefined) issues.push(`${ROADMAP_REL} 缺 ${key} 的週次標題`)
    else if (gotHeading !== wantHeading) {
      issues.push(`${ROADMAP_REL} 週次標題 ${key} 與 ${CURRICULUM_REL} 不一致\n    課表：${wantHeading}\n    文件：${gotHeading}`)
    }
  }
  for (const key of tableRows.keys()) {
    if (!declared.has(key)) issues.push(`${ROADMAP_REL} 一覽表多出 ${key}，${CURRICULUM_REL} 沒有這一週`)
  }
  for (const key of headings.keys()) {
    if (!declared.has(key)) issues.push(`${ROADMAP_REL} 多出 ${key} 的週次標題，${CURRICULUM_REL} 沒有這一週`)
  }
}

// 消費端（prepare-industry-map-week、build-cowork-brief、prepare-cowork-materials）跑的是**同一道**
// 完整檢查，不是另一套寬鬆的形狀檢查：只驗形狀的話，「25 週、連續週三、與 roadmap 逐格相符、
// 停用格逐家點名」全部只在有人手動跑 CLI 時才會紅，課表漂掉照樣進 brief。
// 這裡沒有「寬鬆模式」旗標可以關掉正式 gate；要換課表就先讓課表自己通過。
export function loadCurriculum({ podcastDir = DEFAULT_PODCAST_DIR } = {}) {
  const result = checkIndustryMapCurriculum({ podcastDir })
  if (result.status !== 'PASS' || !result.doc) {
    const issues = result.issues.length ? result.issues : ['未知原因']
    throw new Error(`${CURRICULUM_REL} 未通過完整課表檢查（消費端不得只驗形狀就放行）：\n- ${issues.join('\n- ')}`)
  }
  return result.doc
}

export function findCurriculumWeek(doc, airDate) {
  return doc.weeks.find((week) => week.air_date === airDate) ?? null
}

export function checkIndustryMapCurriculum({ podcastDir = DEFAULT_PODCAST_DIR } = {}) {
  const root = path.resolve(podcastDir)
  const issues = []
  let doc
  try {
    doc = readJson(path.join(root, CURRICULUM_REL), CURRICULUM_REL)
    exactKeys(doc, CURRICULUM_REL, DOC_KEYS)
    if (doc.schema_version !== SCHEMA_VERSION) throw new Error(`${CURRICULUM_REL}.schema_version 必須是 ${SCHEMA_VERSION}`)
    if (doc.series_id !== 'industry-map-s1') throw new Error(`${CURRICULUM_REL}.series_id 必須是 industry-map-s1`)
    if (doc.roadmap_path !== ROADMAP_REL) throw new Error(`${CURRICULUM_REL}.roadmap_path 必須是 ${ROADMAP_REL}`)
    if (doc.valuation_path !== VALUATION_REL) throw new Error(`${CURRICULUM_REL}.valuation_path 必須是 ${VALUATION_REL}`)
    if (!Array.isArray(doc.weeks)) throw new Error(`${CURRICULUM_REL}.weeks 必須是 array`)
    if (doc.weeks.length !== SEASON_WEEKS) {
      throw new Error(`${CURRICULUM_REL}.weeks 必須是 ${SEASON_WEEKS} 週，收到 ${doc.weeks.length}`)
    }
  } catch (error) {
    return { status: 'BLOCKED', exitCode: 1, issues: [error.message] }
  }

  let context
  try {
    context = {
      chainIds: chainIdsFromOverview(root),
      valuationScopes: valuationIndex(root),
      registry: wednesdayEpisodes(root),
    }
  } catch (error) {
    return { status: 'BLOCKED', exitCode: 1, issues: [error.message] }
  }

  validateWeeks(doc, context, issues)
  validateRoadmapEcho(root, doc, issues)

  return {
    status: issues.length ? 'BLOCKED' : 'PASS',
    exitCode: issues.length ? 1 : 0,
    issues,
    doc,
  }
}

export function main(argv = process.argv.slice(2)) {
  let podcastDir = DEFAULT_PODCAST_DIR
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === '--podcast-dir') {
      const value = argv[index + 1]
      if (!value || value.startsWith('--')) {
        console.error('BLOCKED INDUSTRY-MAP-CURRICULUM：--podcast-dir 缺值')
        return 1
      }
      podcastDir = path.resolve(value)
      index += 1
      continue
    }
    if (argv[index] === '--help' || argv[index] === '-h') {
      console.log('用法：node tools/check-industry-map-curriculum.mjs [--podcast-dir path]')
      return 0
    }
    console.error(`BLOCKED INDUSTRY-MAP-CURRICULUM：未知參數 ${argv[index]}`)
    return 1
  }
  const result = checkIndustryMapCurriculum({ podcastDir })
  console.log(`${result.status} INDUSTRY-MAP-CURRICULUM ${result.doc ? `weeks=${result.doc.weeks.length}` : ''}`.trim())
  for (const issue of result.issues) console.log(`  BLOCK: ${issue}`)
  return result.exitCode
}

if (process.argv[1] && path.resolve(process.argv[1]) === THIS_FILE) {
  process.exitCode = main()
}
