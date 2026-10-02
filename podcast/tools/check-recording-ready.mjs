#!/usr/bin/env node

import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

import { loadEpisodeContract } from './lib/episode-contract.mjs'
import { inspectScriptFocus } from './lib/script-focus.mjs'
import { inspectDeliveryEvidence } from './run-podcast-delivery-job.mjs'
import {
  WEDNESDAY_FIXED_UNIT_FIRST_EPISODE,
  inspectWednesdayFixedUnits as inspectWednesdaySpokenUnits,
} from './lib/wednesday-sector-board.mjs'
import { inspectFridayFixedUnits } from './lib/friday-fixed-units.mjs'

const THIS_FILE = fileURLToPath(import.meta.url)
const DEFAULT_PODCAST_DIR = path.resolve(path.dirname(THIS_FILE), '..')

const REQUIRED_AUTHORING_FILES = Object.freeze([
  { rel: 'audience-brief.json', kind: 'json' },
  { rel: 'research.md', kind: 'text' },
  { rel: 'rundown.md', kind: 'text' },
  { rel: 'draft.md', kind: 'text' },
])

const EDITORIAL_RESEARCH_FILES = Object.freeze([
  { rel: 'research-codex.md', kind: 'text', minChars: 600, maxChars: 1800 },
  { rel: 'research-claude.md', kind: 'text', minChars: 600, maxChars: 1800 },
  { rel: 'editorial-debate.md', kind: 'text', minChars: 200 },
  { rel: 'editorial-thesis.md', kind: 'text', minChars: 150 },
])

const FRIDAY_EVENT_FILES = Object.freeze([
  { rel: 'event-review-verdicts.json', kind: 'json' },
  { rel: 'event-forward-register.json', kind: 'json' },
])

// 這張表是 recording gate 真正有 checker 的 producer mapping。錄音 lane 的
// producer 名單仍以 episode type 為 authority；兩邊必須 exact equality，否則
// 新 producer 會在補上 checker 前 fail closed，不能被既有迴圈靜默忽略。
const RECORDING_PRODUCER_CHECKERS = Object.freeze({
  wed: Object.freeze({}),
  fri: Object.freeze({
    revealScan: Object.freeze(['reveal-scan-contract.json']),
    revealDaily: Object.freeze(['reveal-daily.json']),
    verdicts: Object.freeze(['verdicts.computed.json']),
  }),
})

function usage() {
  return '用法：node tools/check-recording-ready.mjs ep<N> [--podcast-dir path]'
}

function parseArgs(argv) {
  const args = [...argv]
  const episodeArgs = args.filter((value) => /^ep\d+$/i.test(value))
  const podcastDirIndex = args.indexOf('--podcast-dir')
  const podcastDir = podcastDirIndex === -1 ? DEFAULT_PODCAST_DIR : args[podcastDirIndex + 1]
  const allowedIndexes = new Set(episodeArgs.length === 1 ? [args.indexOf(episodeArgs[0])] : [])
  if (podcastDirIndex !== -1) {
    allowedIndexes.add(podcastDirIndex)
    allowedIndexes.add(podcastDirIndex + 1)
  }
  const unknown = args.filter((_, index) => !allowedIndexes.has(index))
  if (
    episodeArgs.length !== 1
    || !podcastDir
    || args.filter((value) => value === '--podcast-dir').length > 1
    || unknown.length
  ) {
    throw new Error(usage())
  }
  return {
    episodeArg: episodeArgs[0].toLowerCase(),
    podcastDir: path.resolve(podcastDir),
  }
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function countSubstantiveCharacters(source) {
  return Array.from(source.replace(/\s/gu, '')).length
}

function inspectRequiredFile(file, { rel, kind, minChars = 0, maxChars = 0 }) {
  if (!fs.existsSync(file)) return `缺 ${rel}`
  let stat
  try {
    stat = fs.statSync(file)
  } catch (error) {
    return `${rel} 無法讀取：${error.message}`
  }
  if (!stat.isFile()) return `${rel} 不是一般檔案`
  let source
  try {
    source = fs.readFileSync(file, 'utf8')
  } catch (error) {
    return `${rel} 無法讀取：${error.message}`
  }
  if (!source.trim()) return `${rel} 是空檔`
  if (kind !== 'json') {
    const count = countSubstantiveCharacters(source)
    if (minChars > 0 && count < minChars) {
      return `${rel} 實質內容不足：${count} 字，至少 ${minChars} 字`
    }
    if (maxChars > 0 && count > maxChars) {
      return `${rel} 過長：${count} 字，最多 ${maxChars} 字；原始表格與長引用請留在 intake／source notes`
    }
    return null
  }
  try {
    if (!isPlainObject(JSON.parse(source))) return `${rel} 根節點必須是 object`
  } catch (error) {
    return `${rel} JSON 解析失敗：${error.message}`
  }
  return null
}

// draft 的段落切點只能由 Markdown heading line 決定。舊版用 draft.indexOf(token)
// 搜裸 token，正文一提到「開獎」「持倉」就被當成下一段起點；EP48 更極端——第一個
// heading 自己就叫「## 第一段 · 大盤週報＋上週四件事開獎＋下週雷達」，第二段的切點
// 落在第一段自己的標題裡，會把市場段正文誤判為空，漏驗盤勢內容。
// fenced code、HTML 註解與 heading 之外的行都不是段落邊界。
function visibleLines(source) {
  const lines = []
  let offset = 0
  let fence = null
  let comment = false
  for (const rawLine of source.split('\n')) {
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine
    let text = line
    if (comment) {
      const end = text.indexOf('-->')
      if (end === -1) text = ''
      else {
        text = text.slice(end + 3)
        comment = false
      }
    }
    text = text.replace(/<!--[\s\S]*?-->/gu, '')
    const open = text.indexOf('<!--')
    if (open !== -1) {
      text = text.slice(0, open)
      comment = true
    }
    const marker = text.match(/^\s*(`{3,}|~{3,})/u)?.[1] ?? null
    if (fence === null && marker) {
      fence = { character: marker[0], length: marker.length }
    } else if (fence !== null) {
      const closing = text.match(/^\s*(`{3,}|~{3,})\s*$/u)?.[1] ?? null
      if (
        closing
        && closing[0] === fence.character
        && closing.length >= fence.length
      ) fence = null
    } else {
      lines.push({ text, offset })
    }
    offset += rawLine.length + 1
  }
  return lines
}

function parseDraftHeadings(source) {
  const headings = []
  for (const line of visibleLines(source)) {
    const match = line.text.match(/^(#{1,6})\s+(.*\S)\s*$/u)
    if (match) headings.push({ level: match[1].length, text: match[2], offset: line.offset })
  }
  return headings
}

function matchSegmentsAtLevel(headings, segments, level) {
  const candidates = headings.filter((heading) => heading.level === level)
  const picked = []
  let cursor = 0
  for (const segment of segments) {
    const index = candidates.findIndex(
      (heading, position) => position >= cursor
        && segment.heading_lint_any_of.some((token) => heading.text.includes(token)),
    )
    if (index === -1) return picked
    picked.push(candidates[index])
    cursor = index + 1
  }
  return picked
}

// 三段 heading 必須落在同一個 heading 層級：子標題不能結束它自己的母段。
// EP48 第一段底下就有「### 上禮拜我盯的四件事，開獎」，只 anchor `^#{1,6}` 仍會在那裡切。
function selectSegmentHeadings(headings, segments) {
  const levels = [...new Set(headings.map((heading) => heading.level))].sort((a, b) => a - b)
  let best = []
  for (const level of levels) {
    const picked = matchSegmentsAtLevel(headings, segments, level)
    if (picked.length === segments.length) return picked
    if (picked.length > best.length) best = picked
  }
  return best
}

function sortedSegments(contract) {
  return [...contract.type.segment_roles].sort((a, b) => a.n - b.n)
}

function readDraft(episodeDir) {
  try {
    return fs.readFileSync(path.join(episodeDir, 'draft.md'), 'utf8')
  } catch {
    return null
  }
}

function inspectDraftSegments(contract, episodeDir) {
  const draft = readDraft(episodeDir)
  if (draft === null) return []
  const segments = sortedSegments(contract)
  const headings = parseDraftHeadings(draft)
  const picked = selectSegmentHeadings(headings, segments)
  if (picked.length === segments.length) return []
  const missing = segments[picked.length]
  const tokens = missing.heading_lint_any_of
  const seenInHeading = headings.some((heading) => tokens.some((token) => heading.text.includes(token)))
  const hint = seenInHeading
    ? '（token 有出現在 heading，但不符「同層級且依序」的段落切分；正文裸字不算 heading）'
    : ''
  return [`draft.md 第${missing.n}段缺 canonical heading token：${tokens.join('／')}${hint}`]
}


export function firstSegmentVisibleText(contract, episodeDir) {
  return segmentVisibleText(contract, episodeDir, 1)
}

function segmentVisibleText(contract, episodeDir, segmentNumber) {
  const draft = readDraft(episodeDir)
  if (draft === null) return null
  const segments = sortedSegments(contract)
  if (segmentNumber < 1 || segments.length < segmentNumber) return null
  const picked = selectSegmentHeadings(parseDraftHeadings(draft), segments)
  if (picked.length < segmentNumber) return null
  const start = picked[segmentNumber - 1].offset
  const end = picked[segmentNumber]?.offset ?? draft.length
  return visibleLines(draft.slice(start, end))
    .map((line) => line.text)
    .join('\n')
    .replace(/\[([^\]]+)\]\([^)]+\)/gu, '$1')
}

// 使用者指定的週三固定單元不能因新增產業主題而消失。這一關只驗口播責任有
// 出現在正確段落，不把錄後族群榜／對帳單圖卡倒灌成 recording blocker。
// EP60 起改用寫稿驗收同一支正文檢查：段落標題不算內容（EP59 只有標題也能 PASS 的漏洞）。
// EP51–59 已錄，保留原判準不追溯改判。
// 週五同型檢查（EP61+）：寫稿驗收與錄前 gate 共用 lib/friday-fixed-units.mjs。
function inspectFridaySpokenUnits(contract, episodeDir) {
  const draft = readDraft(episodeDir)
  if (draft === null) return [] // required-file gate 會回報缺 draft.md。
  return inspectFridayFixedUnits({ script: draft, contract, podcastDir: path.dirname(episodeDir) })
    .issues.map((issue) => `draft.md ${issue}`)
}

function inspectWednesdayFixedUnits(contract, episodeDir) {
  if (contract.slotType !== 'wed' || contract.episode < 51) return []
  if (contract.episode >= WEDNESDAY_FIXED_UNIT_FIRST_EPISODE) {
    const draft = readDraft(episodeDir)
    if (draft === null) return [] // required-file gate 會回報缺 draft.md。
    return inspectWednesdaySpokenUnits({ script: draft, contract, podcastDir: path.dirname(episodeDir) })
      .issues.map((issue) => `draft.md ${issue}`)
  }
  const first = segmentVisibleText(contract, episodeDir, 1)
  const second = segmentVisibleText(contract, episodeDir, 2)
  const issues = []
  if (first !== null && !first.includes('本週族群榜')) {
    issues.push('draft.md 第一段缺週三固定單元「本週族群榜」；產業地圖不得取代族群榜')
  }
  if (second !== null && !second.includes('每週對帳單')) {
    issues.push('draft.md 第二段缺週三固定單元「每週對帳單」；產業地圖必須接在對帳後')
  }
  return issues
}

function numericDateSpeechForms(iso) {
  const [, month, day] = iso.split('-').map(Number)
  return [iso, `${month}月${day}日`, `${month}月${day}號`, `${month}/${day}`]
}

function compactSpeechLines(speech) {
  return speech.split('\n').map((line) => line.replace(/\s/gu, ''))
}

function speechHasMarketAsOf(speech, iso) {
  const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
  const lines = compactSpeechLines(speech)
  return numericDateSpeechForms(iso).some((form) => {
    const exact = escapeRegex(form)
    const pattern = new RegExp(`(?:截至|資料到|數據到|行情到|盤勢到)${exact}|${exact}(?:收盤)?為止`, 'u')
    return lines.some((line) => pattern.test(line))
  })
}

function speechExcludesMarketDate(speech, iso, { includeToday = false } = {}) {
  const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
  const forms = [
    ...numericDateSpeechForms(iso),
    ...(includeToday ? ['今天', '本集播出日'] : []),
  ]
  const lines = compactSpeechLines(speech)
  const marketContext = '(?:市場|盤勢|行情|數據|資料|快照|大盤|廣度)'
  return forms.some((form) => {
    const target = escapeRegex(form)
    const exclusion = `(?:不含|不包括|未含|未包含|排除)${target}`
    const pattern = new RegExp(`${marketContext}.{0,24}${exclusion}|${exclusion}.{0,24}${marketContext}`, 'u')
    return lines.some((line) => pattern.test(line))
  })
}

const AIR_DATE_BREADTH_CONTEXT = /(?:廣度|漲跌家數|(?:上漲|收紅|紅盤)(?:的)?(?:家數|檔數|比例|普通股|股票)|(?:普通股|股票).{0,4}(?:上漲|收紅))/u

function lineHasPositiveDateForm(line, form) {
  const escaped = form.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
  const withoutExcludedMentions = line.replace(
    new RegExp(`(?:不含|不包括|未含|未包含|排除)[^。！？；，,]{0,4}${escaped}`, 'gu'),
    '',
  )
  return withoutExcludedMentions.includes(form)
}

function airDateBreadthMentionLines(speech, airDate) {
  const exactForms = numericDateSpeechForms(airDate)
  const temporalForms = [...exactForms, '今天', '本集播出日']
  return compactSpeechLines(speech).filter((line) => (
    AIR_DATE_BREADTH_CONTEXT.test(line)
      && temporalForms.some((form) => lineHasPositiveDateForm(line, form))
  ))
}

function airDateBreadthClaimLines(speech, airDate) {
  const exactForms = numericDateSpeechForms(airDate)
  return airDateBreadthMentionLines(speech, airDate).filter((line) => (
    line.includes('收盤') && exactForms.some((form) => line.includes(form))
  ))
}

function firstSegmentUsesAirDateBreadth(contract, episodeDir) {
  const speech = firstSegmentVisibleText(contract, episodeDir)
  return speech !== null
    && airDateBreadthMentionLines(speech, contract.registry.air_date).length > 0
}

function breadthSpeechForms(percent) {
  const roundedWhole = Math.round(percent)
  const digits = '零一二三四五六七八九'
  const tens = Math.floor(roundedWhole / 10)
  const ones = roundedWhole % 10
  const colloquial = tens > 0 && tens < 10
    ? `${digits[tens]}成${ones === 0 ? '' : digits[ones]}`
    : null
  return [
    `${percent.toFixed(1)}%`,
    `${roundedWhole}%`,
    colloquial,
  ].filter(Boolean)
}

function inspectAirDateRecordingPack(contract, episodeDir, claimLines) {
  const rel = 'recording-market-pack.json'
  const file = path.join(episodeDir, rel)
  if (!fs.existsSync(file)) {
    return [`draft.md 第一段採 air-date 市場資料時必須有 ${rel} 並通過 market-pack checker`]
  }
  let pack
  try {
    pack = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (error) {
    return [`${rel} JSON 解析失敗：${error.message}`]
  }
  const airDate = contract.registry.air_date
  const issues = []
  if (pack.episode !== contract.episode) {
    issues.push(`${rel}.episode 必須是 ${contract.episode}，不可跨集借 pack`)
  }
  if (pack.as_of !== airDate) issues.push(`${rel}.as_of 必須是 air date ${airDate}`)
  if (pack.extensions?.recording_freshness?.price_as_of !== airDate) {
    issues.push(`${rel}.extensions.recording_freshness.price_as_of 必須是 air date ${airDate}`)
  }
  const rows = Array.isArray(pack.rows)
    ? pack.rows.filter((row) => row?.date === airDate && ['twse', 'tpex'].includes(row?.market))
    : []
  const markets = [...new Set(rows.map((row) => row.market))].sort()
  if (JSON.stringify(markets) !== JSON.stringify(['tpex', 'twse'])) {
    issues.push(`${rel} 必須有 ${airDate} 的 TWSE＋TPEx breadth rows`)
    return issues
  }
  const advancing = rows.reduce((sum, row) => sum + Number(row.breadth?.advancing ?? NaN), 0)
  const universe = rows.reduce((sum, row) => sum + Number(row.breadth?.universe_count ?? NaN), 0)
  if (!Number.isInteger(advancing) || !Number.isInteger(universe) || advancing < 0 || universe <= 0 || advancing > universe) {
    issues.push(`${rel} 的 air-date breadth 不是可重算整數`)
    return issues
  }
  const percent = (advancing / universe) * 100
  const forms = breadthSpeechForms(percent)
  const compact = claimLines.join('\n').normalize('NFKC').replace(/\s/gu, '')
  if (!forms.some((form) => compact.includes(form.normalize('NFKC')))) {
    issues.push(`draft.md 第一段同一句 air-date 廣度必須對上 ${advancing}/${universe}=${percent.toFixed(1)}%（可口播「${forms.at(-1)}」）`)
  }
  return issues
}

function inspectAirDateBreadthScope(speech, airDate, frozenDate) {
  const lines = compactSpeechLines(speech)
  const airForms = numericDateSpeechForms(airDate)
  const frozenForms = numericDateSpeechForms(frozenDate)
  const claimLines = airDateBreadthClaimLines(speech, airDate)
  const explicitOptIn = claimLines.length > 0
  const frozenScope = lines.some((line) => (
    /(?:產業|族群|籃子).{0,16}(?:截至|算到|仍到|仍算到)/u.test(line)
      && frozenForms.some((form) => line.includes(form))
  ))
  const broadClaim = lines.some((line) => (
    /(?:(?:全部|所有|整集|本集|這段|整段).{0,12}(?:市場|行情|盤勢|資料|快照)|(?:市場資料|市場快照|整體市場|盤勢|行情)).{0,12}(?:截至|更新到|到)/u.test(line)
      && airForms.some((form) => line.includes(form))
  ))
  return { explicitOptIn, frozenScope, broadClaim, claimLines }
}

// late-start 候選底永遠保留 frozen provenance；公開第一段可走兩條互斥投影：
// 1) 沒補當日資料：exact frozen price as-of＋明說不含 air date。
// 2) 收盤後只後補市場快照：第一段 exact 說 air date，且 recording-market-pack
//    必須同日並另跑 full checker。這不會把 late-start 倒填成 preclose，也不會
//    恢復已失去的候選事前性。
function inspectLateStartVisibleAsOf(contract, episodeDir) {
  if (contract.episode < 50) return []
  const intakeFile = path.join(episodeDir, 'editorial-intake.late-start.json')
  if (!fs.existsSync(intakeFile)) return []
  let intake
  try {
    intake = JSON.parse(fs.readFileSync(intakeFile, 'utf8'))
  } catch {
    return [] // intake checker 會回報 JSON 錯誤。
  }
  if (!Array.isArray(intake.gap_labels)
    || !intake.gap_labels.some((label) => label?.id === 'air_date_market_session_intentionally_excluded')) {
    return [] // intake checker 會回報 gap 缺失；這裡只驗口播投影。
  }
  const priceAsOf = String(intake.data_cutoff?.price_as_of ?? '').slice(0, 10)
  const airDate = contract.registry.air_date
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(priceAsOf)) return []
  const speech = firstSegmentVisibleText(contract, episodeDir)
  if (speech === null) return [] // heading/file gate 會回報。
  const airDateBreadth = firstSegmentUsesAirDateBreadth(contract, episodeDir)
  const excludesAirDate = speechExcludesMarketDate(speech, airDate, { includeToday: true })
  if (airDateBreadth) {
    const issues = []
    const scope = inspectAirDateBreadthScope(speech, airDate, priceAsOf)
    if (!scope.explicitOptIn) {
      issues.push(`draft.md 第一段使用 air-date 廣度時，必須可見明說 ${airDate} 收盤的廣度`)
    }
    if (!scope.frozenScope) {
      issues.push(`draft.md 第一段使用 air-date 廣度時，必須明說產業／族群籃子仍截至 frozen ${priceAsOf}`)
    }
    if (scope.broadClaim) {
      issues.push(`draft.md 不得把 breadth-only 後補擴張成全部市場資料截至 ${airDate}`)
    }
    issues.push(...inspectAirDateRecordingPack(contract, episodeDir, scope.claimLines))
    if (excludesAirDate) {
      issues.push(`draft.md 第一段不可同時使用 ${airDate} 廣度又宣稱市場資料排除 ${airDate}`)
    }
    return issues
  }
  const issues = []
  const asOfForms = numericDateSpeechForms(priceAsOf)
  const hasMarketAsOf = speechHasMarketAsOf(speech, priceAsOf)
  if (!hasMarketAsOf) {
    issues.push(`draft.md 第一段必須可見口播 frozen market exact as-of ${priceAsOf}（可用 ${asOfForms[1]}）`)
  }
  if (!excludesAirDate) {
    issues.push(`draft.md 第一段必須可見明說市場快照不含 air date ${airDate}（例：不含今天）`)
  }
  return issues
}

function authoringFilesFor(contract) {
  return [
    ...REQUIRED_AUTHORING_FILES,
    ...(contract.episode >= 50 ? EDITORIAL_RESEARCH_FILES : []),
    ...(contract.episode >= 50 && contract.slotType === 'fri' ? FRIDAY_EVENT_FILES : []),
  ]
}

function inspectEditorialOrder(contract, episodeDir) {
  if (contract.episode < 50) return []
  const thesis = path.join(episodeDir, 'editorial-thesis.md')
  if (!fs.existsSync(thesis)) return []
  let thesisMtime
  try {
    thesisMtime = fs.statSync(thesis).mtimeMs
  } catch {
    return []
  }
  const issues = []
  const baseIntake = fs.existsSync(path.join(episodeDir, 'editorial-intake.late-start.json'))
    ? path.join(episodeDir, 'editorial-intake.late-start.json')
    : path.join(episodeDir, 'editorial-intake.preclose.json')
  if (fs.existsSync(baseIntake)) {
    try {
      const intakeMtime = fs.statSync(baseIntake).mtimeMs
      for (const rel of ['research-codex.md', 'research-claude.md']) {
        const memo = path.join(episodeDir, rel)
        if (fs.existsSync(memo) && fs.statSync(memo).mtimeMs < intakeMtime) {
          issues.push(`${rel} 必須在 ${path.basename(baseIntake)} 後重新研究；目前 memo 比 current 候選底舊`)
        }
      }
    } catch {
      // intake checker 會回報不可讀；這裡不重複。
    }
  }
  const postclose = path.join(episodeDir, 'editorial-intake.postclose-delta.json')
  if (contract.slotType === 'fri' && fs.existsSync(postclose)) {
    try {
      const delta = JSON.parse(fs.readFileSync(postclose, 'utf8'))
      const candidateMembershipChanged = [
        'top_entered', 'top_exited', 'bottom_entered', 'bottom_exited',
      ].some((key) => Array.isArray(delta.candidate_delta?.[key]) && delta.candidate_delta[key].length > 0)
      const conferenceSetChanged = [
        'added_events', 'removed_events', 'presentation_added',
      ].some((key) => Array.isArray(delta.conference_delta?.[key]) && delta.conference_delta[key].length > 0)
      if ((candidateMembershipChanged || conferenceSetChanged)
        && thesisMtime < fs.statSync(postclose).mtimeMs) {
        issues.push('postclose delta 改變候選成員／法說母體；editorial-thesis.md 必須在 delta 後重審（mtime 只證明重審時序，維持／修正／撤回仍由人審）')
      }
    } catch {
      // editorial intake checker 會回報 JSON／hash 問題；這裡只做編輯新鮮度投影。
    }
  }
  const debate = path.join(episodeDir, 'editorial-debate.md')
  if (fs.existsSync(debate)) {
    try {
      const debateMtime = fs.statSync(debate).mtimeMs
      for (const rel of ['research-codex.md', 'research-claude.md']) {
        const memo = path.join(episodeDir, rel)
        if (fs.existsSync(memo) && fs.statSync(memo).mtimeMs > debateMtime) {
          issues.push(`${rel} 必須在 editorial-debate.md 前獨立完成；目前 memo 比 debate 新`)
        }
      }
      if (debateMtime > thesisMtime) {
        issues.push('editorial-debate.md 必須在 editorial-thesis.md 前完成；目前 debate 比 thesis 新')
      }
    } catch {
      // inspectRequiredFile 會回報無法讀取；這裡不重複。
    }
  }
  for (const rel of ['audience-brief.json', 'research.md', 'rundown.md', 'draft.md']) {
    const target = path.join(episodeDir, rel)
    if (!fs.existsSync(target)) continue
    try {
      if (fs.statSync(target).mtimeMs < thesisMtime) {
        issues.push(`editorial-thesis.md 必須在 ${rel} 前選定；目前 thesis 比 ${rel} 新`)
      }
    } catch {
      // inspectRequiredFile 會回報無法讀取；這裡不重複。
    }
  }
  return issues
}

function inspectEditorialIntakePresence(contract, episodeDir) {
  if (contract.episode < 50) return []
  const preclose = fs.existsSync(path.join(episodeDir, 'editorial-intake.preclose.json'))
  const lateStart = fs.existsSync(path.join(episodeDir, 'editorial-intake.late-start.json'))
  if (preclose || lateStart) return []
  return ['缺 editorial intake 候選底：需 editorial-intake.preclose.json 或 editorial-intake.late-start.json']
}

function safeArtifactPath(episodeDir, rel) {
  if (typeof rel !== 'string' || !rel || /[*?\[\]]/.test(rel)) {
    throw new Error(`canonical_files 只能是明確檔名，收到「${String(rel)}」`)
  }
  const resolved = path.resolve(episodeDir, rel)
  if (resolved !== episodeDir && !resolved.startsWith(`${episodeDir}${path.sep}`)) {
    throw new Error(`canonical_files 逃出本集目錄：「${rel}」`)
  }
  return resolved
}

function commandForProducer(id, { episodeArg, episodeDir, podcastDir }) {
  const tool = (name) => path.join(podcastDir, 'tools', name)
  switch (id) {
    case 'revealScan':
      return [[tool('collect-reveal-scan.mjs'), episodeArg, '--check']]
    case 'revealDaily':
      return [[tool('check-reveal-daily.mjs'), episodeArg]]
    case 'verdicts':
      return [
        [tool('compute-verdicts.mjs'), episodeArg, '--verify'],
        [tool('check-scoring-population.mjs'), `${episodeArg}/scoring-population.json`],
      ]
    default:
      throw new Error(`沒有錄音 producer checker：${id}`)
  }
}

function commandsForAuthoring({ contract, episodeDir, podcastDir }) {
  const tool = (name) => path.join(podcastDir, 'tools', name)
  const preclose = fs.existsSync(path.join(episodeDir, 'editorial-intake.preclose.json'))
  const lateStart = fs.existsSync(path.join(episodeDir, 'editorial-intake.late-start.json'))
  const intakeCommands = contract.episode < 50
    ? []
    : lateStart
      ? [[tool('check-editorial-intake.mjs'), contract.episodeArg, '--phase', 'late-start']]
      : preclose
        ? [
            [tool('check-editorial-intake.mjs'), contract.episodeArg, '--phase', 'preclose'],
            ...(contract.slotType === 'fri'
              ? [[tool('check-editorial-intake.mjs'), contract.episodeArg, '--phase', 'postclose']]
              : []),
          ]
        : []
  const airDateMarketCommands = lateStart && firstSegmentUsesAirDateBreadth(contract, episodeDir)
    ? [[
        tool('check-market-pack.mjs'),
        '--pack', path.join(episodeDir, 'recording-market-pack.json'),
        '--profile', 'recording',
      ]]
    : []
  const industryMapSeriesCommands = contract.episode >= 51 && contract.slotType === 'wed'
    ? [[
        tool('prepare-industry-map-week.mjs'),
        '--check',
        '--episode', contract.episodeArg,
        '--podcast-dir', podcastDir,
      ]]
    : []
  return [
    ...intakeCommands,
    ...airDateMarketCommands,
    ...industryMapSeriesCommands,
    [tool('lint-deliverable.mjs'), path.join(episodeDir, 'draft.md')],
    ...(contract.episode >= 50 && contract.slotType === 'fri'
      ? [[tool('check-friday-events.mjs'), contract.episodeArg]]
      : []),
  ]
}

function conciseDiagnostic(result) {
  const text = [result.stderr, result.stdout]
    .filter(Boolean)
    .join('\n')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  const preferred = text.find((line) => /BLOCK|❌|錯誤|失敗|缺/u.test(line)) ?? text.at(-1)
  return String(preferred ?? result.error?.message ?? 'checker 無診斷').slice(0, 500)
}

function runNodeTool(command, { podcastDir, timeoutMs = 30_000 } = {}) {
  const [script, ...args] = command
  if (!fs.existsSync(script)) {
    return { ok: false, exitCode: null, diagnostic: `缺 checker ${path.relative(podcastDir, script)}` }
  }
  const child = spawnSync(process.execPath, [script, ...args], {
    cwd: podcastDir,
    encoding: 'utf8',
    timeout: timeoutMs,
    maxBuffer: 8 * 1024 * 1024,
  })
  return {
    ok: child.status === 0,
    exitCode: child.status,
    diagnostic: conciseDiagnostic(child),
  }
}

function inspectProducerJson(file, id, episodeArg, episodeNumber) {
  const rel = path.basename(file)
  const baseProblem = inspectRequiredFile(file, { rel, kind: 'json' })
  if (baseProblem) return `${id}: ${baseProblem}`
  const value = JSON.parse(fs.readFileSync(file, 'utf8'))
  if (['revealDaily', 'verdicts'].includes(id) && value.episode !== episodeArg) {
    return `${id}: ${rel}.episode=${String(value.episode)}，應為 ${episodeArg}`
  }
  return null
}

function inspectProducer({ definition, id, episodeArg, episodeDir, episodeNumber, podcastDir }) {
  const issues = []
  for (const rel of definition.canonical_files) {
    let file
    try {
      file = safeArtifactPath(episodeDir, rel)
    } catch (error) {
      issues.push(`${id}: ${error.message}`)
      continue
    }
    const problem = inspectProducerJson(file, id, episodeArg, episodeNumber)
    if (problem) issues.push(problem)
  }

  if (issues.length) return issues

  for (const command of commandForProducer(id, { episodeArg, episodeDir, podcastDir })) {
    const result = runNodeTool(command, { podcastDir })
    if (!result.ok) {
      const label = path.basename(command[0])
      issues.push(`${id}: ${label} 未通過（exit ${String(result.exitCode)}）：${result.diagnostic}`)
    }
  }
  return issues
}

export function checkRecordingReady({ episodeArg, podcastDir = DEFAULT_PODCAST_DIR }) {
  const root = path.resolve(podcastDir)
  let contract
  try {
    contract = loadEpisodeContract({ podcastDir: root, episodeArg })
  } catch (error) {
    return {
      status: 'BLOCKED',
      exitCode: 1,
      episodeArg,
      slotType: null,
      issues: [`episode contract：${error.message}`],
      reviewReasons: [],
    }
  }

  const episodeDir = path.join(root, contract.episodeArg)
  const issues = []
  const reviewReasons = []
  // Legacy manual authoring uses its original chronology checks. The EP55+
  // Code-first consumer has a different, explicit sequence: local Claude Code
  // research and writing, then Codex cross-model review. Adoption mtimes cannot prove it.
  const deliveryEvidence = inspectDeliveryEvidence(root, contract.episodeArg)
  for (const descriptor of authoringFilesFor(contract)) {
    // 1800 字上限是寫稿前研究 memo 的內容規範。交付 lane 在寫稿後把同版 Claude
    // 審查原文 exact 採用成 research-claude.md（evidence 已驗 exact 與雙簽）；
    // 截短就不是原文，所以只對這份審查原文免上限，下限與其他檔不變。
    const reviewOriginal = descriptor.rel === 'research-claude.md' && deliveryEvidence?.ok === true && deliveryEvidence.review_memo_adopted === true
    const problem = inspectRequiredFile(path.join(episodeDir, descriptor.rel), reviewOriginal ? { ...descriptor, maxChars: 0 } : descriptor)
    if (problem) issues.push(problem)
  }
  issues.push(...inspectDraftSegments(contract, episodeDir))
  issues.push(...inspectWednesdayFixedUnits(contract, episodeDir))
  issues.push(...inspectFridaySpokenUnits(contract, episodeDir))
  issues.push(...inspectLateStartVisibleAsOf(contract, episodeDir))
  if (deliveryEvidence === null && Number(contract.episodeArg.slice(2)) >= 59) {
    issues.push('EP59+ 缺當版 Code 交付與口吻候選雙簽，不得用舊編輯路徑冒充可錄')
  } else if (deliveryEvidence === null) issues.push(...inspectEditorialOrder(contract, episodeDir))
  else if (!deliveryEvidence.ok) issues.push(...deliveryEvidence.issues)
  issues.push(...inspectEditorialIntakePresence(contract, episodeDir))
  issues.push(...inspectScriptFocus({
    episodeDir,
    episodeArg: contract.episodeArg,
  }))

  for (const command of commandsForAuthoring({
    contract,
    episodeDir,
    podcastDir: root,
  })) {
    const result = runNodeTool(command, { podcastDir: root })
    if (!result.ok) {
      issues.push(
        `authoring: ${path.basename(command[0])} 未通過（exit ${String(result.exitCode)}）：${result.diagnostic}`,
      )
    }
  }

  const checkerMapping = RECORDING_PRODUCER_CHECKERS[contract.slotType]
  if (!checkerMapping) {
    issues.push(`未知錄音集型：${contract.slotType}`)
  } else {
    const definitions = contract.type.producer_artifacts.filter((item) => item.lane === 'recording')
    const typeIds = definitions.map((item) => item.id).sort()
    const checkerIds = Object.keys(checkerMapping).sort()
    if (JSON.stringify(typeIds) !== JSON.stringify(checkerIds)) {
      const withoutChecker = typeIds.filter((id) => !checkerIds.includes(id))
      const withoutType = checkerIds.filter((id) => !typeIds.includes(id))
      const details = [
        withoutChecker.length ? `未接 checker：${withoutChecker.join('、')}` : null,
        withoutType.length ? `checker mapping 無對應 recording producer：${withoutType.join('、')}` : null,
      ].filter(Boolean).join('；')
      issues.push(
        `episode-types ${contract.slotType} 的 recording producer ids 必須與 checker mapping exact equality（${details}）`,
      )
    } else {
      for (const definition of definitions) {
        const id = definition.id
        const expectedFiles = checkerMapping[id]
        if (JSON.stringify(definition.canonical_files) !== JSON.stringify(expectedFiles)) {
          issues.push(
            `episode-types ${contract.slotType}.${id}.canonical_files 必須 exact ${JSON.stringify(expectedFiles)}，收到 ${JSON.stringify(definition.canonical_files)}`,
          )
          continue
        }
        const producerIssues = inspectProducer({
          definition,
          id,
          episodeArg: contract.episodeArg,
          episodeDir,
          episodeNumber: contract.episode,
          podcastDir: root,
        })
        issues.push(...producerIssues)
      }
    }
  }

  const status = issues.length ? 'BLOCKED' : reviewReasons.length ? 'REVIEW_REQUIRED' : 'READY'
  return {
    status,
    exitCode: status === 'READY' ? 0 : status === 'REVIEW_REQUIRED' ? 3 : 1,
    episodeArg: contract.episodeArg,
    slotType: contract.slotType,
    issues,
    reviewReasons,
    editorial_evidence: deliveryEvidence?.ok ? deliveryEvidence.mode : 'legacy-authoring-order',
  }
}

function printResult(result) {
  const label = `${String(result.episodeArg ?? 'unknown').toUpperCase()}${result.slotType ? ` slot=${result.slotType}` : ''}`
  console.log(`${result.status} ${label}`)
  for (const issue of result.issues) console.log(`  BLOCK: ${issue}`)
  for (const reason of result.reviewReasons) console.log(`  REVIEW: ${reason}`)
  if (result.status === 'READY') {
    console.log('  錄音 critical path 已齊；圖卡、shorts、錄音後逐字稿與發布簽核不在本 gate。')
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
  const result = checkRecordingReady(options)
  printResult(result)
  return result.exitCode
}

if (process.argv[1] && path.resolve(process.argv[1]) === THIS_FILE) {
  process.exitCode = main()
}
