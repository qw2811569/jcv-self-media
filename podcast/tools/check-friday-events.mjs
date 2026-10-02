#!/usr/bin/env node

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { loadEpisodeContract } from './lib/episode-contract.mjs'

const THIS_FILE = fileURLToPath(import.meta.url)
const DEFAULT_PODCAST_DIR = path.resolve(path.dirname(THIS_FILE), '..')
const REVIEW_SCHEMA = 'friday-event-review/v3'
const FORWARD_SCHEMA = 'friday-event-forward/v1'
const VIEWPOINT_FIELDS = Object.freeze([
  'prior_view', 'observed_result', 'taiwan_market_implication', 'updated_view',
])
const REVIEW_KEYS = Object.freeze([
  'broadcast', 'checkpoint', 'date', 'event_id', 'linked_call_id',
  'observed_result', 'outcome', 'prior_view', 'source', 'source_event_id', 'stance',
  'taiwan_market_implication', 'updated_view',
].sort())
const FORWARD_KEYS = Object.freeze([
  'broadcast', 'checkpoint', 'date', 'event_id', 'linked_call_id', 'source', 'stance',
].sort())
const OUTCOMES = new Set(['兌現', '未兌現', '延後', '不成案'])
const REVIEW_STANCES = new Set(['維持', '修正', '撤回', '待公布'])
const PUBLIC_STANCE_LABEL = /^(?:維持|修正|撤回|待公布)\s*[:：]/u
const GENERIC_VIEWPOINT_PATTERNS = Object.freeze([
  /(?:結果|影響|立場).*(?:已|都).*(?:交代|說明|寫清楚)/u,
  /上週公開的(?:是|為).*可(?:以)?事後驗收的具體條件/u,
  /本週已用.*(?:來源|資料).*確認實際結果/u,
  /對台股的影響落在(?:估值|資金|排序)/u,
  /下一個驗證點(?:也)?已(?:經)?鎖定/u,
])
const READY_STATUS = 'recording_ready'
const LEGACY_EP48_PATH = 'ep48/每週台股大小事/calendar.json'
const COMPOUND_PUBLIC_SUFFIXES = new Set([
  'co.jp', 'co.uk', 'com.au', 'com.cn', 'com.tw', 'edu.tw', 'gov.cn', 'gov.tw',
  'net.tw', 'org.tw',
])

function usage() {
  return '用法：node tools/check-friday-events.mjs ep<N> [--podcast-dir path]'
}

function parseArgs(argv) {
  const args = [...argv]
  const episodeArgs = args.filter((value) => /^ep\d+$/iu.test(value))
  const podcastIndex = args.indexOf('--podcast-dir')
  const allowed = new Set(episodeArgs.length === 1 ? [args.indexOf(episodeArgs[0])] : [])
  if (podcastIndex >= 0) {
    allowed.add(podcastIndex)
    allowed.add(podcastIndex + 1)
  }
  if (
    episodeArgs.length !== 1
    || (podcastIndex >= 0 && !args[podcastIndex + 1])
    || args.some((_, index) => !allowed.has(index))
  ) throw new Error(usage())
  return {
    episodeArg: episodeArgs[0].toLowerCase(),
    podcastDir: path.resolve(podcastIndex >= 0 ? args[podcastIndex + 1] : DEFAULT_PODCAST_DIR),
  }
}

function readJson(file, label, issues) {
  if (!fs.existsSync(file)) {
    issues.push(`缺 ${label}`)
    return null
  }
  try {
    const value = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      issues.push(`${label} 根節點必須是 object`)
      return null
    }
    return value
  } catch (error) {
    issues.push(`${label} JSON 解析失敗：${error.message}`)
    return null
  }
}

function safeSourcePath(podcastDir, relative, issues) {
  if (typeof relative !== 'string' || !relative || path.isAbsolute(relative)) {
    issues.push('source_register.path 必須是 podcast repo 內的相對路徑')
    return null
  }
  const lexicalRoot = path.resolve(podcastDir)
  const resolved = path.resolve(lexicalRoot, relative)
  if (resolved !== lexicalRoot && !resolved.startsWith(`${lexicalRoot}${path.sep}`)) {
    issues.push(`source_register.path 跳出 podcast repo：${relative}`)
    return null
  }
  if (!fs.existsSync(resolved)) {
    issues.push(`source_register.path 不存在：${relative}`)
    return null
  }
  if (!fs.lstatSync(resolved).isFile()) {
    issues.push(`source_register.path 必須是 canonical 一般檔案，不接受 symlink：${relative}`)
    return null
  }
  const root = fs.realpathSync(lexicalRoot)
  const real = fs.realpathSync(resolved)
  if (real !== root && !real.startsWith(`${root}${path.sep}`)) {
    issues.push(`source_register.path 經 symlink 跳出 podcast repo：${relative}`)
    return null
  }
  return real
}

function isIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/u.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year
    && date.getUTCMonth() === month - 1
    && date.getUTCDate() === day
}

function exactKeys(row, expected) {
  return JSON.stringify(Object.keys(row).sort()) === JSON.stringify(expected)
}

function registrableDomain(hostname) {
  const host = hostname.toLowerCase().replace(/\.$/u, '')
  if (!host.includes('.') || /^\d{1,3}(?:\.\d{1,3}){3}$/u.test(host) || host.includes(':')) return host
  const labels = host.split('.')
  const suffix = labels.slice(-2).join('.')
  return COMPOUND_PUBLIC_SUFFIXES.has(suffix) && labels.length >= 3
    ? labels.slice(-3).join('.')
    : suffix
}

function inspectSources(sources, label, airDate, issues, { minAsOf = null } = {}) {
  if (!Array.isArray(sources) || sources.length < 2) {
    issues.push(`${label}.source 至少要有官方／第二源兩筆 current evidence`)
    return
  }
  let official = false
  let corroborating = false
  const urls = new Set()
  const domains = new Set()
  for (const [index, source] of sources.entries()) {
    const at = `${label}.source[${index}]`
    if (source === null || typeof source !== 'object' || Array.isArray(source)) {
      issues.push(`${at} 必須是 object`)
      continue
    }
    if (!['official', 'secondary', 'news'].includes(source.kind)) issues.push(`${at}.kind 不合法`)
    if (source.kind === 'official') official = true
    if (['secondary', 'news'].includes(source.kind)) corroborating = true
    if (typeof source.title !== 'string' || source.title.trim().length < 2) issues.push(`${at}.title 不可空白`)
    if (typeof source.url !== 'string') issues.push(`${at}.url 必須是 http(s)`)
    else {
      try {
        const parsed = new URL(source.url)
        if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname) throw new Error('invalid URL')
        const normalizedUrl = parsed.href
        const domain = registrableDomain(parsed.hostname)
        if (urls.has(normalizedUrl)) issues.push(`${at}.url 重複，不能拿同一來源充雙證`)
        else urls.add(normalizedUrl)
        if (domains.has(domain)) issues.push(`${at}.url 與另一證據同 registrable domain（${domain}），不能充雙證`)
        else domains.add(domain)
      } catch {
        issues.push(`${at}.url 必須是含 host 的 http(s) URL`)
      }
    }
    if (!isIsoDate(source.as_of) || source.as_of > airDate) {
      issues.push(`${at}.as_of 必須是 <= ${airDate} 的完整日期`)
    } else if (minAsOf !== null && source.as_of < minAsOf) {
      issues.push(`${at}.as_of 不得早於 source event evidence floor ${minAsOf}`)
    }
  }
  if (!official || !corroborating) issues.push(`${label}.source 必須同時含 official 與 secondary/news`)
}

function fenceRun(line) {
  const match = line.match(/^\s*(`{3,}|~{3,})(.*)$/u)
  if (!match) return null
  return { char: match[1][0], length: match[1].length, tail: match[2] }
}

function closesFence(line, fence) {
  const candidate = fenceRun(line)
  return candidate !== null
    && candidate.char === fence.char
    && candidate.length >= fence.length
    && /^\s*$/u.test(candidate.tail)
}

function markdownScan(source) {
  const headings = []
  const markers = []
  let offset = 0
  let fence = null
  let inComment = false
  for (const rawLine of source.split('\n')) {
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine
    if (fence !== null) {
      if (closesFence(line, fence)) fence = null
      offset += rawLine.length + 1
      continue
    }
    let visible = ''
    const lineMarkers = []
    let cursor = 0
    while (cursor < line.length) {
      if (inComment) {
        const end = line.indexOf('-->', cursor)
        if (end === -1) {
          cursor = line.length
          continue
        }
        cursor = end + 3
        inComment = false
        continue
      }
      const open = line.indexOf('<!--', cursor)
      if (open === -1) {
        visible += line.slice(cursor)
        break
      }
      visible += line.slice(cursor, open)
      const end = line.indexOf('-->', open + 4)
      if (end === -1) {
        inComment = true
        break
      }
      const comment = line.slice(open, end + 3)
      if (/^<!-- (?:event-(?:review|forward):[a-z0-9][a-z0-9-]*|friday-outlook) -->$/u.test(comment)) {
        lineMarkers.push({ marker: comment, offset: offset + open, end: offset + end + 3, standalone: line.trim() === comment })
      }
      cursor = end + 3
    }

    const opener = fenceRun(visible)
    if (opener) {
      fence = { char: opener.char, length: opener.length }
    } else {
      markers.push(...lineMarkers)
      const heading = visible.match(/^(#{1,6})\s+(.*\S)\s*$/u)
      if (heading) headings.push({
        level: heading[1].length,
        text: heading[2],
        offset,
        end: offset + rawLine.length,
      })
    }
    offset += rawLine.length + 1
  }
  return { headings, markers }
}

function selectSegmentHeadings(headings, segments) {
  const levels = [...new Set(headings.map((heading) => heading.level))].sort((a, b) => a - b)
  for (const level of levels) {
    const candidates = headings.filter((heading) => heading.level === level)
    const picked = []
    let cursor = 0
    for (const segment of [...segments].sort((a, b) => a.n - b.n)) {
      const index = candidates.findIndex(
        (heading, position) => position >= cursor
          && segment.heading_lint_any_of.some((token) => heading.text.includes(token)),
      )
      if (index === -1) break
      picked.push(candidates[index])
      cursor = index + 1
    }
    if (picked.length === segments.length) return picked
  }
  return []
}

function normalizedViewText(value) {
  if (typeof value !== 'string') return ''
  return value
    .normalize('NFKC')
    .replace(/[\s#>*_~`(){}|\\-]/gu, '')
}

function spokenMarkdown(source) {
  let fence = null
  let inComment = false
  const spoken = []
  const withoutRawHtmlBlocks = source.replace(
    /<([a-z][\w:-]*)(?:\s[^>]*)?>[\s\S]*?<\/\1\s*>/giu,
    '',
  )
  for (const rawLine of withoutRawHtmlBlocks.split('\n')) {
    if (fence !== null) {
      if (closesFence(rawLine, fence)) fence = null
      continue
    }
    let line = rawLine
    let visible = ''
    let cursor = 0
    while (cursor < line.length) {
      if (inComment) {
        const end = line.indexOf('-->', cursor)
        if (end === -1) {
          cursor = line.length
          continue
        }
        cursor = end + 3
        inComment = false
        continue
      }
      const open = line.indexOf('<!--', cursor)
      if (open === -1) {
        visible += line.slice(cursor)
        break
      }
      visible += line.slice(cursor, open)
      const end = line.indexOf('-->', open + 4)
      if (end === -1) {
        inComment = true
        break
      }
      cursor = end + 3
    }
    const opener = fenceRun(visible)
    if (opener) {
      fence = { char: opener.char, length: opener.length }
      continue
    }
    if (/^\s*#{1,6}\s+/u.test(visible) || /^\s*!\[/u.test(visible)) continue
    line = visible
      .replace(/!\[[^\]]*\](?:\([^)]*\)|\[[^\]]*\])/gu, '')
      .replace(/!\[[^\]]*\]/gu, '')
      .replace(/<[^>\n]+>/gu, '')
      .replace(/`[^`]*`/gu, '')
      .replace(/https?:\/\/\S+/gu, '')
      .replace(/\[([^\]]+)\]\([^)]*\)/gu, '$1')
      .replace(/[\s#>*_~`(){}|\\-]/gu, '')
    spoken.push(line)
  }
  return normalizedViewText(spoken.join(''))
}

function inspectMarker(draft, contract, kind, eventId, issues, requiredCopy = {}) {
  const marker = `<!-- event-${kind}:${eventId} -->`
  const rawOccurrences = draft.split(marker).length - 1
  const scan = markdownScan(draft)
  const validOccurrences = scan.markers.filter((candidate) => candidate.marker === marker)
  if (rawOccurrences !== 1 || validOccurrences.length !== 1) {
    issues.push(`draft.md 必須在可見 Markdown exact 一個 ${marker}，不得藏在 code fence／HTML comment；raw=${rawOccurrences} visible=${validOccurrences.length}`)
    return
  }
  const segmentHeadings = selectSegmentHeadings(scan.headings, contract.type.segment_roles)
  if (segmentHeadings.length !== 3) {
    issues.push('draft.md 無法依 canonical 同層級 heading 定位第二段')
    return
  }
  const occurrence = validOccurrences[0]
  const segmentStart = segmentHeadings[1].end
  const segmentEnd = segmentHeadings[2].offset
  if (occurrence.offset <= segmentStart || occurrence.offset >= segmentEnd) {
    issues.push(`${marker} 必須位於 draft.md 第二段，不接受第一／第三段`)
    return
  }
  const nextMarker = scan.markers.find((candidate) => candidate.offset > occurrence.offset && candidate.offset < segmentEnd)
  const end = nextMarker?.offset ?? segmentEnd
  const markerBlock = draft.slice(occurrence.end, end)
  const spoken = spokenMarkdown(markerBlock)
  if (Array.from(spoken).length < 12) {
    issues.push(`${marker} 後缺第二段可見的實質口播（至少 12 字）`)
  }
  let orderedCursor = 0
  for (const [field, value] of Object.entries(requiredCopy)) {
    const expected = normalizedViewText(value)
    if (Array.from(expected).length < 12) continue
    const orderedIndex = spoken.indexOf(expected, orderedCursor)
    if (orderedIndex >= 0) {
      orderedCursor = orderedIndex + expected.length
    } else if (spoken.includes(expected)) {
      issues.push(`${marker} 的 ${field} 口播順序錯誤；必須先講實際結果再講現在判斷`)
    } else {
      issues.push(`${marker} 口播缺 ${field} 的 exact 內容，不接受只填 JSON／別件事件／code fence／HTML comment`)
    }
  }
}

// EP60+ 只驗第二段有一塊真正可口播的下週展望，不靠「下週／族群」字串猜語意。
// 同一個檢查供 staged writing 與最終 recording-ready 使用；展望好壞仍須互審。
export function inspectFridayOutlookBlock(draft, contract) {
  if (contract.slotType !== 'fri' || contract.episode < 60) return []
  const issues = []
  const marker = '<!-- friday-outlook -->'
  const rawOccurrences = draft.split(marker).length - 1
  const scan = markdownScan(draft)
  const validOccurrences = scan.markers.filter((candidate) => candidate.marker === marker && candidate.standalone)
  if (rawOccurrences !== 1 || validOccurrences.length !== 1) {
    return [`下週展望須有 exact 一個獨立成行的 ${marker}，不得只寫在標題、code fence 或 HTML comment；raw=${rawOccurrences} visible=${validOccurrences.length}`]
  }
  const segmentHeadings = selectSegmentHeadings(scan.headings, contract.type.segment_roles)
  if (segmentHeadings.length !== 3) return ['下週展望無法依 canonical 同層級 heading 定位第二段']
  const occurrence = validOccurrences[0]
  if (occurrence.offset <= segmentHeadings[1].end || occurrence.offset >= segmentHeadings[2].offset) {
    return [`${marker} 必須位於第二段口播，不接受第一／第三段`]
  }
  const nextMarker = scan.markers.find((candidate) => candidate.offset > occurrence.offset && candidate.offset < segmentHeadings[2].offset)
  const block = draft.slice(occurrence.end, nextMarker?.offset ?? segmentHeadings[2].offset)
  if (Array.from(spokenMarkdown(block)).length < 40) issues.push(`${marker} 後缺可見的實質口播（至少 40 字）；不能只寫「見圖卡」`)
  return issues
}

// previous_published_episode 是建立當下的快照；前集晚一點才上架時，沿這條鏈會跳過它的公開主張
// （2026-09-24 實查：EP54／EP56 已在 Firstory 上架但 registry 仍 in_production，EP56 因此開獎 EP52）。
// EP58 起改認「registry 中 air_date 早於本集、最近且非 cancelled 的 Friday」；它若還不是 published
// 就 BLOCK 並點名，不退回更早的 Friday。EP57 以前維持製作當時的鏈，已錄集不追溯改判。
const NEAREST_FRIDAY_FROM_EPISODE = 58

function nearestPriorFriday(contract, registry, issues) {
  const nearest = Object.entries(registry?.episodes ?? {})
    .filter(([, entry]) => entry?.slot_type === 'fri'
      && entry.status !== 'cancelled'
      && Number.isInteger(entry.episode)
      && entry.episode < Number(contract.episode)
      && isIsoDate(entry.air_date)
      && entry.air_date < contract.registry.air_date)
    .sort((a, b) => b[1].air_date.localeCompare(a[1].air_date) || b[1].episode - a[1].episode)[0]
  if (!nearest) {
    issues.push('找不到本集之前的 Friday')
    return null
  }
  const [episodeArg, entry] = nearest
  if (entry.status !== 'published') {
    issues.push(`上一個 Friday ${episodeArg}（${entry.air_date}）status=${entry.status}，尚未證明已上架；`
      + '先跑 python3 tools/sync-published-registry.py --write 以 Firstory RSS 對帳，不得退回更早的 Friday')
    return null
  }
  return nearest
}

function creationChainFriday(contract, registry, issues) {
  const seen = new Set([contract.episodeArg])
  let cursor = contract.registry.previous_published_episode
  while (cursor) {
    if (seen.has(cursor)) {
      issues.push(`previous_published_episode 形成循環：${cursor}`)
      return null
    }
    seen.add(cursor)
    const entry = registry?.episodes?.[cursor]
    if (!entry) {
      issues.push(`previous_published_episode 找不到 registry entry：${cursor}`)
      return null
    }
    if (!Number.isInteger(entry.episode) || entry.episode >= contract.episode) {
      issues.push(`previous_published_episode ${cursor} 不是本集之前的集數`)
      return null
    }
    if (entry.status !== 'published') {
      issues.push(`previous_published_episode ${cursor} 尚非 published`)
      return null
    }
    if (entry.slot_type === 'fri') return [cursor, entry]
    cursor = entry.previous_published_episode
  }
  issues.push('找不到上一個 published Friday')
  return null
}

// run-podcast-author-job 研究 prompt 用：同一條規則解出上一個 Friday register，主筆不必自己回溯。
// 叫模型前就走 inspectReview 同一段讀檔／SHA／身份／roster；缺檔或損壞回 source=null，
// 不然研究模型照付費、事後才在升格被擋。prompt 裡的 SHA 與升格比對的是同一個函式算的。
export function resolvePreviousFridaySource({ contract, podcastDir = DEFAULT_PODCAST_DIR }) {
  const issues = []
  const source = previousFridaySource(contract, podcastDir, issues)
  const loaded = source ? loadSourceRegister(podcastDir, source, issues) : null
  if (loaded?.register) inspectSourceRegister(loaded.register, source, issues)
  if (!loaded?.register || issues.length) return { source: null, issues }
  return { source: { ...source, sha256: loaded.sha256 }, issues }
}

// 同一份 bytes 算 SHA 與解析；register=null 代表檔案在但不可用（issue 已記）。
function loadSourceRegister(podcastDir, expectedSource, issues) {
  const sourceFile = safeSourcePath(podcastDir, expectedSource.relativePath, issues)
  if (!sourceFile) return null
  const bytes = fs.readFileSync(sourceFile)
  const sha256 = crypto.createHash('sha256').update(bytes).digest('hex')
  let register = null
  try {
    register = JSON.parse(bytes.toString('utf8'))
  } catch (error) {
    issues.push(`source register JSON 解析失敗：${error.message}`)
    return { sha256, register: null }
  }
  if (register === null || typeof register !== 'object' || Array.isArray(register)) {
    issues.push('source register 根節點必須是 object')
    return { sha256, register: null }
  }
  return { sha256, register }
}

function inspectSourceRegister(sourceRegister, expectedSource, issues) {
  inspectSourceRegisterIdentity(sourceRegister, expectedSource, issues)
  const sourceEvents = Array.isArray(sourceRegister.events) ? sourceRegister.events : []
  const sourceIds = sourceEvents.map((event) => event?.event_id).filter((id) => typeof id === 'string')
  if (sourceIds.length !== sourceEvents.length
    || sourceIds.some((id) => !/^[a-z0-9][a-z0-9-]*$/u.test(id))) {
    issues.push('source register 每筆 event_id 都必須是非空 kebab-case')
  }
  if (new Set(sourceIds).size !== sourceIds.length) issues.push('source register event_id 不唯一')
  return { sourceEvents, sourceIds }
}

function previousFridaySource(contract, podcastDir, issues) {
  let registry
  try {
    registry = JSON.parse(fs.readFileSync(contract.sources.episodeRegistry.path, 'utf8'))
  } catch (error) {
    issues.push(`無法讀 episode registry 以解析上一個 Friday：${error.message}`)
    return null
  }
  const previous = Number(contract.episode) >= NEAREST_FRIDAY_FROM_EPISODE
    ? nearestPriorFriday(contract, registry, issues)
    : creationChainFriday(contract, registry, issues)
  if (!previous) return null
  const [episodeArg, entry] = previous
  const legacy = episodeArg === 'ep48'
  return {
    episodeArg,
    airDate: entry.air_date,
    relativePath: legacy ? LEGACY_EP48_PATH : `${episodeArg}/event-forward-register.json`,
    legacy,
  }
}

function inspectSourceRegisterIdentity(sourceRegister, expected, issues) {
  if (expected.legacy) {
    if (!Array.isArray(sourceRegister.events) || sourceRegister.events.length === 0) {
      issues.push('EP48 legacy canonical register.events 必須非空')
    }
    if (sourceRegister.schema_version !== 'weekly-taiwan-watch-calendar/v2') {
      issues.push('EP48 legacy source schema_version 必須是 weekly-taiwan-watch-calendar/v2')
    }
    if (sourceRegister.episode !== 'EP48') issues.push('EP48 legacy source episode 必須是 EP48')
    const hasExactAirDate = sourceRegister.air_date === expected.airDate
    const windowStart = sourceRegister.window?.start
    const windowEnd = sourceRegister.window?.end
    const hasLegacyWindowBinding = isIsoDate(windowStart)
      && isIsoDate(windowEnd)
      && windowStart <= expected.airDate
      && windowEnd >= expected.airDate
    // EP48 的 frozen legacy calendar 尚無 air_date 欄；只對 exact canonical path
    // 接受 registry air_date 落在其有效 window 內，其他來源一律要求 air_date exact。
    if (!isIsoDate(expected.airDate) || (!hasExactAirDate && !hasLegacyWindowBinding)) {
      issues.push(`EP48 legacy source air_date／window 必須綁定 registry ${expected.airDate}`)
    }
    return
  }
  if (sourceRegister.schema_version !== FORWARD_SCHEMA) {
    issues.push(`previous Friday source schema_version 必須是 ${FORWARD_SCHEMA}`)
  }
  if (sourceRegister.episode !== expected.episodeArg) {
    issues.push(`previous Friday source episode 必須是 ${expected.episodeArg}`)
  }
  if (sourceRegister.air_date !== expected.airDate || !isIsoDate(sourceRegister.air_date)) {
    issues.push(`previous Friday source air_date 必須是 ${expected.airDate}`)
  }
  if (sourceRegister.status !== READY_STATUS) {
    issues.push(`previous Friday source status 必須是 ${READY_STATUS}`)
  }
}

function sourceEventIdentity(sourceEvent, expectedSource, airDate, label, issues) {
  if (sourceEvent === null || typeof sourceEvent !== 'object' || Array.isArray(sourceEvent)) {
    issues.push(`${label} source event 必須是 object`)
    return null
  }
  if (expectedSource.legacy) {
    const date = sourceEvent.local_date
    if (!isIsoDate(date)) {
      issues.push(`${label} legacy source event.local_date 必須是真實完整日期`)
      return null
    }
    const declaredEnd = sourceEvent.local_date_end
    const end = declaredEnd === null || declaredEnd === undefined ? date : declaredEnd
    if (!isIsoDate(end) || end < date) {
      issues.push(`${label} legacy source event.local_date_end 必須不早於 ${date}`)
      return null
    }
    return {
      date,
      evidenceFloor: end > airDate ? airDate : end,
      pending: false,
      linkedCallId: null,
      priorView: null,
    }
  }

  const date = sourceEvent.date
  if (!isIsoDate(date)) {
    issues.push(`${label} source event.date 必須是真實完整日期`)
    return null
  }
  const linkedCallId = sourceEvent.linked_call_id
  if (!(linkedCallId === null || (typeof linkedCallId === 'string' && linkedCallId.trim()))) {
    issues.push(`${label} source event.linked_call_id 必須是非空字串或 null`)
    return null
  }
  const priorView = sourceEvent.stance
  if (Array.from(normalizedViewText(priorView)).length < 10) {
    issues.push(`${label} source event.stance 必須是至少 10 字的事前可反駁立場`)
    return null
  }
  // 事件日還沒到（上週預告的事件排在本集之後，例如十月十日的九月營收）：
  // 沒有結果可以結算，只能登記「延後／待公布」。這時「review.date 沿用事件日」
  // 與「review.date <= air_date」、「證據不早於事件日」與「證據不晚於 air_date」
  // 兩組條件互斥，舊版只要上週預告了一件下週以後的事就必定 BLOCK（EP60 實際卡住）。
  const pending = date > airDate
  return { date, evidenceFloor: pending ? null : date, pending, linkedCallId, priorView }
}

function inspectReview({ review, contract, podcastDir, draft, issues }) {
  if (!review) return
  if (review.schema_version !== REVIEW_SCHEMA) issues.push(`event-review-verdicts.json.schema_version 必須是 ${REVIEW_SCHEMA}`)
  if (review.episode !== contract.episodeArg) issues.push(`event-review-verdicts.json.episode 必須是 ${contract.episodeArg}`)
  if (review.air_date !== contract.registry.air_date) issues.push(`event-review-verdicts.json.air_date 必須是 ${contract.registry.air_date}`)
  if (review.status !== READY_STATUS) issues.push(`event-review-verdicts.json.status 必須是 ${READY_STATUS}`)
  if (review.source_register === null || typeof review.source_register !== 'object' || Array.isArray(review.source_register)) {
    issues.push('event-review-verdicts.json.source_register 必須是 object')
    return
  }
  const expectedSource = previousFridaySource(contract, podcastDir, issues)
  if (!expectedSource) return
  if (review.source_register.path !== expectedSource.relativePath) {
    issues.push(`source_register.path 必須綁定上一個 Friday canonical register：${expectedSource.relativePath}`)
  }
  const loaded = loadSourceRegister(podcastDir, expectedSource, issues)
  if (!loaded) return
  if (review.source_register.sha256 !== loaded.sha256) issues.push(`source_register.sha256 drift：actual=${loaded.sha256}`)
  const sourceRegister = loaded.register
  if (!sourceRegister) return
  const { sourceEvents, sourceIds } = inspectSourceRegister(sourceRegister, expectedSource, issues)
  const sourceEventsById = new Map(
    sourceEvents
      .filter((event) => typeof event?.event_id === 'string')
      .map((event) => [event.event_id, event]),
  )
  if (sourceRegister.schema_version === 'weekly-taiwan-watch-calendar/v2'
      && review.legacy_stance_basis !== 'reconstructed_from_published_episode') {
    issues.push('legacy calendar review 必須標 legacy_stance_basis=reconstructed_from_published_episode')
  }
  if (!Array.isArray(review.events)) {
    issues.push('event-review-verdicts.json.events 必須是 array')
    return
  }
  const reviewIds = review.events.map((event) => event?.source_event_id).filter((id) => typeof id === 'string')
  if (reviewIds.length !== review.events.length
    || reviewIds.some((id) => !/^[a-z0-9][a-z0-9-]*$/u.test(id))) {
    issues.push('review 每筆 source_event_id 都必須是非空 kebab-case')
  }
  if (new Set(reviewIds).size !== reviewIds.length) issues.push('review source_event_id 不唯一')
  const expected = [...sourceIds].sort()
  const actual = [...reviewIds].sort()
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    issues.push(`prior event roster 不相等：expected=${expected.join(',')} actual=${actual.join(',')}`)
  }
  for (const [index, event] of review.events.entries()) {
    const label = `review.events[${index}]`
    if (event === null || typeof event !== 'object' || Array.isArray(event)) {
      issues.push(`${label} 必須是 object`)
      continue
    }
    if (!exactKeys(event, REVIEW_KEYS)) issues.push(`${label} 必須固定十三欄：${REVIEW_KEYS.join(',')}`)
    if (event.event_id !== event.source_event_id) issues.push(`${label}.event_id 必須沿用 source_event_id，不得另取 slug`)
    if (!OUTCOMES.has(event.outcome)) issues.push(`${label}.outcome 不合法`)
    if (!REVIEW_STANCES.has(event.stance)) issues.push(`${label}.stance 不合法`)
    const validViewpoints = []
    for (const field of VIEWPOINT_FIELDS) {
      const normalized = normalizedViewText(event[field])
      if (Array.from(normalized).length < 12) {
        issues.push(`${label}.${field} 必須是至少 12 字的可口播觀點，不接受欄名式空話`)
      } else {
        validViewpoints.push([field, event[field], normalized])
        if (GENERIC_VIEWPOINT_PATTERNS.some((pattern) => pattern.test(normalized))) {
          issues.push(`${label}.${field} 是製程式空話，必須填具體條件、結果、台股傳導或更新判斷`)
        }
      }
    }
    if (validViewpoints.length === VIEWPOINT_FIELDS.length
      && new Set(validViewpoints.map(([, , normalized]) => normalized)).size !== VIEWPOINT_FIELDS.length) {
      issues.push(`${label} 四個觀點欄不得拿同一句重複充數`)
    }
    if (PUBLIC_STANCE_LABEL.test(String(event.updated_view ?? '').trim())) {
      issues.push(`${label}.updated_view 不得用「維持：／修正：／撤回：／待公布：」審核標籤開頭；stance 留在 JSON，口播改成自然句`)
    }
    const sourceIdentity = sourceEventIdentity(
      sourceEventsById.get(event.source_event_id),
      expectedSource,
      contract.registry.air_date,
      label,
      issues,
    )
    const pendingSource = sourceIdentity?.pending === true
    if (!isIsoDate(event.date) || (event.date > contract.registry.air_date && !pendingSource)) {
      issues.push(`${label}.date 必須是 <= ${contract.registry.air_date} 的真實完整日期`)
    }
    if (pendingSource && (event.outcome !== '延後' || event.stance !== '待公布')) {
      issues.push(`${label} 事件日 ${sourceIdentity.date} 晚於 ${contract.registry.air_date}，還沒有結果；outcome 只能是「延後」、stance 只能是「待公布」`)
    }
    if (sourceIdentity && event.date !== sourceIdentity.date) {
      issues.push(`${label}.date 必須沿用 source event date ${sourceIdentity.date}`)
    }
    if (!isIsoDate(event.checkpoint)) issues.push(`${label}.checkpoint 必須是完整日期`)
    if ((event.outcome === '延後' || event.stance === '待公布')
      && isIsoDate(event.checkpoint)
      && event.checkpoint <= contract.registry.air_date) {
      issues.push(`${label} 延後／待公布的 checkpoint 必須晚於 ${contract.registry.air_date}`)
    }
    if (!(event.linked_call_id === null || (typeof event.linked_call_id === 'string' && event.linked_call_id.trim()))) {
      issues.push(`${label}.linked_call_id 必須是非空字串或 null`)
    }
    if (sourceIdentity && event.linked_call_id !== sourceIdentity.linkedCallId) {
      const expectedLinked = sourceIdentity.linkedCallId === null ? 'null' : sourceIdentity.linkedCallId
      issues.push(`${label}.linked_call_id 必須沿用 source event 的 ${expectedLinked}`)
    }
    if (sourceIdentity && sourceIdentity.priorView !== null && event.prior_view !== sourceIdentity.priorView) {
      issues.push(`${label}.prior_view 必須 exact carry source event.stance`)
    }
    if (typeof event.broadcast !== 'boolean') issues.push(`${label}.broadcast 必須是 boolean`)
    inspectSources(event.source, label, contract.registry.air_date, issues, {
      minAsOf: sourceIdentity?.evidenceFloor ?? null,
    })
    // 每件先在 JSON 完整對帳；只把主筆選中的事件送入口播。沒有新結果的事件
    // 可以留在研究帳，不因此逼主持人逐件唸四欄資料。
    if (draft !== null && event.broadcast === true && typeof event.event_id === 'string') {
      inspectMarker(
        draft,
        contract,
        'review',
        event.event_id,
        issues,
        Object.fromEntries(validViewpoints
          .filter(([field]) => field === 'observed_result' || field === 'updated_view')
          .map(([field, value]) => [field, value])),
      )
    } else if (draft !== null && event.broadcast === false && typeof event.event_id === 'string'
      && draft.includes(`<!-- event-review:${event.event_id} -->`)) {
      issues.push(`${label}.broadcast=false 卻有口播 marker，請先核對是否真的要播`)
    }
  }
}

function inspectForward({ forward, contract, draft, issues }) {
  if (!forward) return
  if (forward.schema_version !== FORWARD_SCHEMA) issues.push(`event-forward-register.json.schema_version 必須是 ${FORWARD_SCHEMA}`)
  if (forward.episode !== contract.episodeArg) issues.push(`event-forward-register.json.episode 必須是 ${contract.episodeArg}`)
  if (forward.air_date !== contract.registry.air_date) issues.push(`event-forward-register.json.air_date 必須是 ${contract.registry.air_date}`)
  if (forward.status !== READY_STATUS) issues.push(`event-forward-register.json.status 必須是 ${READY_STATUS}`)
  if (!Array.isArray(forward.events)) {
    issues.push('event-forward-register.json.events 必須是 array')
    return
  }
  if (forward.events.length > 3) issues.push('event-forward-register.json.events 最多 3 件')
  const ids = forward.events.map((event) => event?.event_id).filter((id) => typeof id === 'string')
  if (new Set(ids).size !== ids.length) issues.push('forward event_id 不唯一')
  for (const [index, event] of forward.events.entries()) {
    const label = `forward.events[${index}]`
    if (event === null || typeof event !== 'object' || Array.isArray(event)) {
      issues.push(`${label} 必須是 object`)
      continue
    }
    if (!exactKeys(event, FORWARD_KEYS)) issues.push(`${label} 欄位必須固定：${FORWARD_KEYS.join(',')}`)
    if (typeof event.event_id !== 'string' || !/^[a-z0-9][a-z0-9-]*$/u.test(event.event_id)) issues.push(`${label}.event_id 必須是穩定 kebab-case`)
    if (typeof event.stance !== 'string' || Array.from(event.stance.replace(/\s/gu, '')).length < 10) issues.push(`${label}.stance 必須是至少 10 字的事前可反駁立場`)
    if (!isIsoDate(event.date) || event.date <= contract.registry.air_date) issues.push(`${label}.date 必須晚於 ${contract.registry.air_date}`)
    if (!isIsoDate(event.checkpoint) || (isIsoDate(event.date) && event.checkpoint < event.date)) issues.push(`${label}.checkpoint 不得早於事件日期`)
    if (!(event.linked_call_id === null || (typeof event.linked_call_id === 'string' && event.linked_call_id.trim()))) issues.push(`${label}.linked_call_id 必須是非空字串或 null`)
    if (event.broadcast !== true) issues.push(`${label}.broadcast 必須是 true`)
    inspectSources(event.source, label, contract.registry.air_date, issues)
    if (draft !== null && typeof event.event_id === 'string') inspectMarker(draft, contract, 'forward', event.event_id, issues)
  }
}

// 共用內容驗證：schema、上一個 Friday register 的 path／SHA／roster、日期、雙證來源。
// draft 是 string 時同時驗第二段口播 marker（最終 recording-ready 用）；draft === null
// 只驗內容，給 writing prepare 的 staged → canonical 升格用——寫稿之前 draft.md 本來就不存在。
// 只有這一份規則；升格器不得另抄一套。
export function inspectFridayEventDocuments({ review, forward, contract, podcastDir, draft }) {
  // 不給預設值：漏傳 draft（undefined）不能靜默變成「跳過口播檢查」，要 caller 明示 null。
  if (draft !== null && typeof draft !== 'string') throw new TypeError('draft 必須是 string 或 null')
  const issues = []
  if (contract.slotType !== 'fri') return [`${contract.episodeArg} 不是 Friday 集型`]
  inspectReview({ review, contract, podcastDir, draft, issues })
  inspectForward({ forward, contract, draft, issues })
  if (draft !== null) issues.push(...inspectFridayOutlookBlock(draft, contract))
  return issues
}

export function checkFridayEvents({ episodeArg, podcastDir = DEFAULT_PODCAST_DIR }) {
  const issues = []
  let contract
  try {
    contract = loadEpisodeContract({ podcastDir, episodeArg })
  } catch (error) {
    return { status: 'BLOCKED', issues: [`episode contract：${error.message}`] }
  }
  if (contract.slotType !== 'fri') return { status: 'BLOCKED', issues: [`${contract.episodeArg} 不是 Friday 集型`] }
  const episodeDir = path.join(podcastDir, contract.episodeArg)
  const review = readJson(path.join(episodeDir, 'event-review-verdicts.json'), 'event-review-verdicts.json', issues)
  const forward = readJson(path.join(episodeDir, 'event-forward-register.json'), 'event-forward-register.json', issues)
  // 最終 checker 永遠帶 draft：缺 draft.md 是 BLOCK，不是跳過口播對齊。
  let draft = ''
  try {
    draft = fs.readFileSync(path.join(episodeDir, 'draft.md'), 'utf8')
  } catch {
    issues.push('缺 draft.md，無法驗 event broadcast marker')
  }
  issues.push(...inspectFridayEventDocuments({ review, forward, contract, podcastDir, draft }))
  return { status: issues.length ? 'BLOCKED' : 'PASS', issues }
}

if (process.argv[1] === THIS_FILE) {
  try {
    const options = parseArgs(process.argv.slice(2))
    const result = checkFridayEvents(options)
    if (result.status === 'PASS') {
      console.log(`PASS ${options.episodeArg.toUpperCase()} Friday events review＋forward register`)
    } else {
      console.error(`BLOCK ${options.episodeArg.toUpperCase()} Friday events`)
      for (const issue of result.issues) console.error(`- ${issue}`)
      process.exitCode = 1
    }
  } catch (error) {
    console.error(`BLOCK ${error.message}`)
    process.exitCode = 1
  }
}
