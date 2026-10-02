import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import Ajv from 'ajv'

import { assertIsoDate, cardDateLabel } from './episode-artifacts.mjs'

export const SERIES_NAME = '每週台股大小事'
export const SERIES_DIR_NAME = '每週台股大小事'
export const FAMILY_ID = 'weekly_taiwan_watch'
export const DEFAULT_SCOPE_ID = 'weekly_taiwan_watch'
export const SERIES_PROFILES = Object.freeze({
  weekly_taiwan_watch: Object.freeze({
    scopeId: 'weekly_taiwan_watch',
    artifactRole: 'weekly_taiwan_watch',
    seriesName: '每週台股大小事',
    artifactName: '每週台股大小事',
    seriesDirName: '每週台股大小事',
    htmlDataSeries: 'weekly-taiwan-watch',
    sectionLabel: '本週焦點',
    coverHeadlineMode: 'series',
    reviewBoxLabel: '消息之後',
    previewBoxLabel: '重點看什麼',
  }),
  weekly_event_review: Object.freeze({
    scopeId: 'weekly_event_review',
    artifactRole: 'weekly_event_review',
    seriesName: '大小事後來呢',
    // 舊 artifact slug 只為維持 EP48 manifest／receipt 路徑；不得當公開文案。
    artifactName: '上週大小事開獎',
    seriesDirName: '上週大小事開獎',
    htmlDataSeries: 'weekly-event-review',
    sectionLabel: '後來呢',
    coverHeadlineMode: 'episode',
    reviewBoxLabel: '消息之後',
    previewBoxLabel: '待驗收',
  }),
})
export const COVER_ROLE = 'cover'
const EVENT_REVIEW_STANCE_LABEL = '目前判斷'
const EVENT_REVIEW_CHECKPOINT_CUE = /(?:先等|先看|下週|下一期|再看|等到)/u
const DIRECT_JUDGMENT_CAROUSEL_SCOPES = new Set(['weekly_taiwan_watch', 'weekly_event_review'])
const CAROUSEL_SELF_REFERENCE = /我(?:們)?/u
const WEEKLY_RECORDING_PERSPECTIVE = /下週/u
const EVENT_REVIEW_SCORE_NUMBER = String.raw`(?:\d+|[零〇一二三四五六七八九十兩]+)`
const EVENT_REVIEW_GAMBLING_FRAME = new RegExp(String.raw`(?:開獎|對答案|命中|失準|勝率|說對|說錯|猜對|全中|戰績|分數|分母|勝敗|押(?:中|對)?|賭|幾勝幾敗|${EVENT_REVIEW_SCORE_NUMBER}\s*(?:中|勝|敗)|${EVENT_REVIEW_SCORE_NUMBER}\s*(?:\/|比)\s*${EVENT_REVIEW_SCORE_NUMBER}|${EVENT_REVIEW_SCORE_NUMBER}\s*分\s*之\s*${EVENT_REVIEW_SCORE_NUMBER})`, 'u')
const EVENT_REVIEW_RETURN_INDEX_CUE = /(?:加權(?:股價)?報酬指數|含息大盤|大盤[^\n。；]*(?:百分點|pp))/iu
const TAIWAN_RETURN_INDEX_SOURCE_CUE = /(?:TaiwanStockTotalReturnIndex|TAIEX[^\n]*報酬指數|加權[^\n]*報酬指數)/iu
const EVENT_REVIEW_BARE_RATING = /^(?:(?:整體|短線|中長線|目前|暫時)[：，、 ]*)?(?:偏多|偏空|中性|偏保守|中性偏保守)[。；]?$/u
const EVENT_REVIEW_PENDING_CUE = /(?:待公布|尚未公布|尚待公布|稍後公布|今晚公布|待驗收)/u
export const FEED_FILE = 'calendar-feed.json'
export const CALENDAR_FILE = 'calendar.json'
export const EDITORIAL_FILE = 'editorial.json'
export const CARD_DATA_FILE = 'card-data.json'

export function seriesProfile(scopeId = DEFAULT_SCOPE_ID) {
  const profile = SERIES_PROFILES[scopeId]
  if (!profile) throw new Error(`不支援的 weekly scope_id：${scopeId}`)
  return profile
}

export function requiresDirectJudgmentCarouselCopy(scopeId) {
  return DIRECT_JUDGMENT_CAROUSEL_SCOPES.has(scopeId)
}

export function seriesProfileFromEditorial(editorial) {
  return seriesProfile(editorial?.scope_id ?? DEFAULT_SCOPE_ID)
}

export function seriesProfileFromName(seriesName = SERIES_NAME) {
  const profile = Object.values(SERIES_PROFILES).find((candidate) => candidate.seriesName === seriesName)
  if (!profile) throw new Error(`不支援的 weekly series：${seriesName}`)
  return profile
}

export function seriesHtmlFilename(episodeLabel, profile = seriesProfile()) {
  return `${episodeLabel}-${profile.artifactName}.html`
}

export function seriesCardFilename(episodeLabel, index, role, profile = seriesProfile()) {
  return `${episodeLabel}-${profile.artifactName}-${String(index).padStart(2, '0')}-${role}.png`
}

const here = path.dirname(fileURLToPath(import.meta.url))
const toolsDir = path.resolve(here, '..')
const schemas = {
  feed: JSON.parse(fs.readFileSync(path.join(toolsDir, 'weekly-taiwan-watch.feed.schema.json'), 'utf8')),
  calendar: JSON.parse(fs.readFileSync(path.join(toolsDir, 'weekly-taiwan-watch.calendar.schema.json'), 'utf8')),
  editorial: JSON.parse(fs.readFileSync(path.join(toolsDir, 'weekly-taiwan-watch.editorial.schema.json'), 'utf8')),
  cardData: JSON.parse(fs.readFileSync(path.join(toolsDir, 'weekly-taiwan-watch.card-data.schema.json'), 'utf8')),
}
const authorityRegistry = JSON.parse(fs.readFileSync(
  path.join(toolsDir, '..', 'data', 'weekly-taiwan-watch-authorities.json'),
  'utf8',
))
const authorityMap = new Map(authorityRegistry.authorities.map((authority) => [authority.authority_id, authority]))
if (authorityRegistry.schema_version !== 'weekly-taiwan-watch-authorities/v1') {
  throw new Error('weekly-taiwan-watch authority registry 版本不支援')
}
if (authorityMap.size !== authorityRegistry.authorities.length) {
  throw new Error('weekly-taiwan-watch authority registry authority_id 重複')
}

const ajv = new Ajv({ allErrors: true, strict: false })
const validators = Object.fromEntries(Object.entries(schemas).map(([name, schema]) => [name, ajv.compile(schema)]))
const FORBIDDEN_DASH = /[\u2012\u2013\u2014\u2015]/u
const PROCESS_DECLARATION = /的精神就[一二三四五六七八九十\d]|精神就一條|我先把[^。\n]{0,12}(?:擺出來|講清楚|列出來)|免得(?:大家)?傳錯|口徑先講|先把話講清楚|接下來[^。\n]{0,10}(?:先)?(?:說|講)[^。\n]{0,8}(?:怎麼|如何)?判讀|(?:這一格|這張|這頁)[^。\n]{0,12}(?:判讀|閱讀)(?:方式|順序)|只守[一二三四五六七八九十\d]+個原則/u
const MACHINE_COPY_REDUNDANCY = /(?:已|已經)?確認[^。\n]{0,18}(?:發布|公布)(?:日|日期|時間)/u

export function seriesRolesFromCards(cards) {
  return [COVER_ROLE, ...cards.map((card) => card.role)]
}

function hasForbiddenDash(value) {
  const withoutNumericRanges = String(value).replace(/(\d(?:\.\d+)?%?)[\u2012\u2013\u2014\u2015](?=\d)/gu, '$1')
  return FORBIDDEN_DASH.test(withoutNumericRanges)
}

function assertEmbeddedDateLabels(value, label) {
  for (const match of String(value).matchAll(/(20\d{2}-\d{2}-\d{2})\((Sun|Mon|Tue|Wed|Thu|Fri|Sat)\)/gu)) {
    const expected = cardDateLabel(match[1])
    if (match[0] !== expected) {
      throw new Error(`${label} 日期星期錯誤：${match[0]}，應為 ${expected}`)
    }
  }
}

export function hashText(text) {
  return crypto.createHash('sha256').update(text).digest('hex')
}

export function serializeJson(value) {
  return `${JSON.stringify(value, null, 2)}\n`
}

function schemaError(label, validator) {
  const detail = (validator.errors ?? [])
    .slice(0, 4)
    .map((error) => `${error.instancePath || '/'} ${error.message}`)
    .join('；')
  throw new Error(`${label} schema 不合格：${detail}`)
}

function validateSchema(label, value, validator) {
  if (!validator(value)) schemaError(label, validator)
}

function assertTimestamp(value, label) {
  const match = String(value ?? '').match(
    /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})(Z|([+-])(\d{2}):(\d{2}))$/u,
  )
  if (!match) throw new Error(`${label} 必須是含 offset 的完整 ISO timestamp`)
  assertIsoDate(match[1], `${label} 日期`)
  const [, , hour, minute, second, zone, , offsetHour, offsetMinute] = match
  if (Number(hour) > 23 || Number(minute) > 59 || Number(second) > 59) {
    throw new Error(`${label} 時分秒不合法：${value}`)
  }
  if (zone !== 'Z' && (Number(offsetHour) > 14 || Number(offsetMinute) > 59)) {
    throw new Error(`${label} offset 不合法：${value}`)
  }
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) throw new Error(`${label} 不是有效 timestamp：${value}`)
  return parsed
}

function datePartsInTaipei(date) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Taipei',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date)
  const get = (type) => parts.find((part) => part.type === type)?.value
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    time: `${get('hour')}:${get('minute')}`,
  }
}

function unique(values) {
  return [...new Set(values)]
}

function normalizeCopy(value) {
  return String(value).normalize('NFKC').replace(/\p{Cf}/gu, '').toLowerCase().replace(/[\p{P}\p{S}\s]/gu, '')
}

function normalizePolicyCopy(value) {
  return String(value).normalize('NFKC').replace(/\p{Cf}/gu, '')
}

function hasEventReviewGamblingFrame(value) {
  return EVENT_REVIEW_GAMBLING_FRAME.test(normalizePolicyCopy(value))
}

function assertDetailAddsJudgment(detailText, normalizedWatch, label) {
  const normalizedDetail = normalizeCopy(detailText)
  if (
    normalizedWatch.includes(normalizedDetail) ||
    normalizedDetail.includes(normalizedWatch)
  ) {
    throw new Error(`${label} 完整複製或包含同卡 watch，沒有新增判讀`)
  }
}

function assertEditorialCopy(value, label) {
  const copy = value.trim()
  if (!copy) throw new Error(`${label} 不得空白`)
  if (/TODO|TBD|待補|待確認/i.test(copy)) throw new Error(`${label} 還有 TODO/TBD`)
  if (hasForbiddenDash(copy)) throw new Error(`${label} 含禁用破折號`)
  assertEmbeddedDateLabels(copy, label)
  const process = normalizePolicyCopy(copy).match(PROCESS_DECLARATION)
  if (process) throw new Error(`${label} 含過程宣告「${process[0]}」`)
  return copy
}

function parseHttpsSource(source) {
  let parsed
  try { parsed = new URL(source.url) } catch { throw new Error(`source ${source.source_id} URL 不合法`) }
  if (parsed.protocol !== 'https:') throw new Error(`source ${source.source_id} URL 必須 https`)
  if (parsed.username || parsed.password) throw new Error(`source ${source.source_id} URL 不得含登入資訊`)
  return parsed
}

function shiftIsoDate(isoDate, days) {
  assertIsoDate(isoDate, 'shiftIsoDate input')
  const date = new Date(`${isoDate}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

function semanticSources(sources, { observedAt, window, retrospectiveCorrection = false }) {
  const sourceIds = sources.map((source) => source.source_id)
  if (unique(sourceIds).length !== sourceIds.length) throw new Error('calendar source_id 重複')
  const hasReceiptProfile = sources.some((source) => Object.hasOwn(source, 'raw_sha256'))
  if (hasReceiptProfile && sources.some((source) => !Object.hasOwn(source, 'raw_sha256'))) {
    throw new Error('raw receipt profile 啟用後，每個 source 都必須附 raw_sha256／status／note')
  }
  for (const source of sources) {
    const receiptFields = ['raw_sha256', 'retrieval_status', 'retrieval_note']
    const receiptFieldCount = receiptFields.filter((field) => Object.hasOwn(source, field)).length
    if (receiptFieldCount !== 0 && receiptFieldCount !== receiptFields.length) {
      throw new Error(`source ${source.source_id} raw receipt 欄位必須整組提供`)
    }
    if (receiptFieldCount === receiptFields.length) {
      if (source.retrieval_status === 'fetched') {
        if (!/^[a-f0-9]{64}$/u.test(source.raw_sha256 ?? '')) {
          throw new Error(`source ${source.source_id} fetched 卻沒有合法 raw_sha256`)
        }
        if (source.retrieval_note !== null) {
          throw new Error(`source ${source.source_id} fetched 的 retrieval_note 必須 null`)
        }
      } else {
        if (source.raw_sha256 !== null) {
          throw new Error(`source ${source.source_id} fetch_failed 的 raw_sha256 必須 null`)
        }
        if (!String(source.retrieval_note ?? '').trim()) {
          throw new Error(`source ${source.source_id} fetch_failed 必須明寫 retrieval_note`)
        }
      }
    }
    if (source.published_or_updated_at !== null) {
      assertIsoDate(source.published_or_updated_at, `source ${source.source_id} published_or_updated_at`)
    }
    const retrievedAt = assertTimestamp(source.retrieved_at, `source ${source.source_id} retrieved_at`)
    if (retrievedAt.getTime() > observedAt.getTime()) {
      throw new Error(`source ${source.source_id} retrieved_at 晚於 calendar export/generation`)
    }
    const retrievedLocalDate = datePartsInTaipei(retrievedAt).date
    if (retrievedLocalDate < shiftIsoDate(window.start, -14) || (!retrospectiveCorrection && retrievedLocalDate > window.end)) {
      throw new Error(`source ${source.source_id} retrieved_at 與目標週年份或交易窗不相容`)
    }
    const parsed = parseHttpsSource(source)
    if (source.kind === 'official') {
      const authority = authorityMap.get(source.authority_id)
      if (!authority) throw new Error(`source ${source.source_id} official authority_id 不在受控 registry`)
      if (source.publisher !== authority.publisher) {
        throw new Error(`source ${source.source_id} publisher 與 authority registry 不一致`)
      }
      if (!authority.hosts.includes(parsed.hostname.toLowerCase())) {
        throw new Error(`source ${source.source_id} official host ${parsed.hostname} 不在 authority registry`)
      }
    } else if (source.authority_id !== null) {
      throw new Error(`source ${source.source_id} 非官方來源的 authority_id 必須是 null`)
    }
  }
}

function semanticEvents({ window, sources, events, observedAt, retrospectiveCorrection = false }) {
  assertIsoDate(window.start, 'calendar window.start')
  assertIsoDate(window.end, 'calendar window.end')
  if (window.start > window.end) {
    throw new Error(`calendar window 順序錯誤：${window.start} > ${window.end}`)
  }
  semanticSources(sources, { observedAt, window, retrospectiveCorrection })
  const sourceMap = new Map(sources.map((source) => [source.source_id, source]))
  const eventIds = events.map((event) => event.event_id)
  if (unique(eventIds).length !== eventIds.length) throw new Error('calendar event_id 重複')

  for (const event of events) {
    assertIsoDate(event.local_date, `event ${event.event_id} local_date`)
    const localDateEnd = event.local_date_end ?? event.local_date
    assertIsoDate(localDateEnd, `event ${event.event_id} local_date_end`)
    if (localDateEnd < event.local_date) {
      throw new Error(`event ${event.event_id} local_date_end 早於 local_date`)
    }
    if (event.local_date < window.start || localDateEnd > window.end) {
      throw new Error(`event ${event.event_id} 不在週區間 ${window.start} 至 ${window.end}`)
    }
    const machineCopy = `${event.title}${event.fact}${event.uncertainty ?? ''}`
    if (hasForbiddenDash(machineCopy)) {
      throw new Error(`event ${event.event_id} 含禁用破折號`)
    }
    assertEmbeddedDateLabels(machineCopy, `event ${event.event_id}`)
    const normalizedMachineCopy = normalizePolicyCopy(machineCopy)
    const process = normalizedMachineCopy.match(PROCESS_DECLARATION)
    if (process) throw new Error(`event ${event.event_id} machine fact 含過程宣告「${process[0]}」`)
    const redundantStatus = normalizedMachineCopy.match(MACHINE_COPY_REDUNDANCY)
    if (redundantStatus) {
      throw new Error(`event ${event.event_id} machine fact 只描述來源確認狀態「${redundantStatus[0]}」`)
    }
    if (!/[A-Za-z]/u.test(event.title) && [...normalizeCopy(event.title)].length > 18) {
      throw new Error(`event ${event.event_id} 全 CJK title 超過 18 字，collector 必須先精簡`)
    }
    const normalizedMachineText = normalizeCopy(`${event.title}${event.fact}`)
    const normalizedEntities = event.entity_names.map((name) => normalizeCopy(name))
    if (normalizedEntities.some((name) => [...name].length < 2)) {
      throw new Error(`event ${event.event_id} entity_names 正規化後不得少於 2 字`)
    }
    if (unique(normalizedEntities).length !== normalizedEntities.length) {
      throw new Error(`event ${event.event_id} entity_names 正規化後重複`)
    }
    for (const [index, entity] of normalizedEntities.entries()) {
      if (!normalizedMachineText.includes(entity)) {
        throw new Error(`event ${event.event_id} entity_names[${index}] 未出現在 title 或 fact`)
      }
    }
    if (event.event_type === 'linked_cluster' && event.evidence_groups.length < 2) {
      throw new Error(`event ${event.event_id} linked_cluster 至少要兩個 claim evidence group`)
    }
    if (event.event_type === 'single' && event.evidence_groups.length !== 1) {
      throw new Error(`event ${event.event_id} single 必須恰好一個 claim evidence group`)
    }
    const claimIds = event.evidence_groups.map((group) => group.claim_id)
    if (unique(claimIds).length !== claimIds.length) throw new Error(`event ${event.event_id} claim_id 重複`)
    for (const group of event.evidence_groups) {
      const groupSources = group.source_ids.map((id) => {
        const source = sourceMap.get(id)
        if (!source) throw new Error(`event ${event.event_id} 引用不存在的 source_id ${id}`)
        return source
      })
      const failed = groupSources.find((source) => source.retrieval_status === 'fetch_failed')
      if (failed) {
        throw new Error(`event ${event.event_id} claim ${group.claim_id} 引用抓取失敗的 source ${failed.source_id}`)
      }
      if (!groupSources.some((source) => source.kind === 'official')) {
        throw new Error(`event ${event.event_id} claim ${group.claim_id} 缺官方來源`)
      }
      if (!groupSources.some((source) => source.kind !== 'official')) {
        throw new Error(`event ${event.event_id} claim ${group.claim_id} 缺第二來源或當日新聞`)
      }
      const hosts = unique(groupSources.map((source) => parseHttpsSource(source).hostname.toLowerCase()))
      if (hosts.length < 2) {
        throw new Error(`event ${event.event_id} claim ${group.claim_id} 交叉來源不是獨立 host`)
      }
    }

    if (event.time_precision === 'exact') {
      if (event.milestones.length === 0) throw new Error(`event ${event.event_id} exact 卻沒有 milestones`)
      let previous = -Infinity
      const labels = []
      for (const milestone of event.milestones) {
        const parsed = assertTimestamp(milestone.starts_at, `event ${event.event_id} milestone ${milestone.label}`)
        const local = datePartsInTaipei(parsed)
        if (local.date !== event.local_date) {
          throw new Error(`event ${event.event_id} milestone 換算台灣日期 ${local.date}，不等於宣告 ${event.local_date}`)
        }
        if (parsed.getTime() < previous) throw new Error(`event ${event.event_id} milestones 沒按時間排序`)
        previous = parsed.getTime()
        labels.push(milestone.label)
      }
      if (unique(labels).length !== labels.length) throw new Error(`event ${event.event_id} milestone label 重複`)
      if (event.uncertainty !== null) throw new Error(`event ${event.event_id} exact 不得填 uncertainty`)
    } else {
      if (event.milestones.length !== 0) {
        throw new Error(`event ${event.event_id} ${event.time_precision} 不得填 milestones`)
      }
      if (event.time_precision === 'unannounced' && !String(event.uncertainty ?? '').trim()) {
        throw new Error(`event ${event.event_id} unannounced 必須明寫目前未知狀態`)
      }
      if (event.time_precision === 'date_only' && event.uncertainty !== null) {
        throw new Error(`event ${event.event_id} date_only 的 uncertainty 必須是 null`)
      }
    }
  }
}

function semanticFeed(feed) {
  const exportedAt = assertTimestamp(feed.export.exported_at, 'feed export.exported_at')
  const exportedLocalDate = datePartsInTaipei(exportedAt).date
  const retrospectiveCorrection = feed.export.mode === 'retrospective_correction'
  if (retrospectiveCorrection ? exportedLocalDate <= feed.window.end : (exportedLocalDate < shiftIsoDate(feed.window.start, -14) || exportedLocalDate > feed.window.end)) {
    throw new Error('feed export.exported_at 與目標週年份或交易窗不相容')
  }
  semanticEvents({
    window: feed.window,
    sources: feed.sources,
    events: feed.candidates,
    observedAt: exportedAt,
    retrospectiveCorrection,
  })
  const usesRawReceipts = feed.sources.some((source) => Object.hasOwn(source, 'raw_sha256'))
  if (
    usesRawReceipts &&
    feed.export.coverage === 'configured' &&
    feed.sources.some((source) => source.retrieval_status !== 'fetched')
  ) {
    throw new Error('calendar-feed coverage configured 不得含 fetch_failed source')
  }
}

function calendarFromValidatedFeed(feed, feedRaw) {
  return {
    schema_version: 'weekly-taiwan-watch-calendar/v2',
    episode: feed.episode,
    series: feed.series,
    window: structuredClone(feed.window),
    generation: {
      adapter_id: 'weekly-taiwan-watch-feed',
      adapter_version: 1,
      ...(feed.export.mode === 'retrospective_correction' ? { mode: feed.export.mode } : {}),
      input_file: FEED_FILE,
      input_sha256: hashText(feedRaw),
      generated_at: feed.export.exported_at,
      coverage: feed.export.coverage,
      candidate_count: feed.candidates.length,
      emitted_count: feed.candidates.length,
    },
    sources: structuredClone(feed.sources),
    events: structuredClone(feed.candidates),
  }
}

export function generateWeeklyTaiwanWatchCalendar(feed, feedRaw) {
  validateSchema('calendar-feed', feed, validators.feed)
  semanticFeed(feed)
  return calendarFromValidatedFeed(feed, feedRaw)
}

function semanticCalendar(calendar) {
  const generatedAt = assertTimestamp(calendar.generation.generated_at, 'calendar generation.generated_at')
  if (calendar.generation.candidate_count !== calendar.events.length) {
    throw new Error('calendar candidate_count 與 events 數量不一致')
  }
  if (calendar.generation.emitted_count !== calendar.events.length) {
    throw new Error('calendar emitted_count 與 events 數量不一致')
  }
  semanticEvents({
    window: calendar.window,
    sources: calendar.sources,
    events: calendar.events,
    observedAt: generatedAt,
    retrospectiveCorrection: calendar.generation.mode === 'retrospective_correction',
  })
}

export function assertWeeklyTaiwanWatchEpisode(input, expectedEpisode) {
  const labels = [input.feed?.episode, input.calendar?.episode, input.editorial?.episode]
  if (!labels.every((label) => label === expectedEpisode)) {
    throw new Error(`series 目錄 episode 必須 ${expectedEpisode}，目前 ${labels.join('、')}`)
  }
}

function assertNotMachineFact(value, label, calendar) {
  const normalized = normalizeCopy(value)
  for (const event of calendar.events) {
    for (const fact of [event.title, event.fact]) {
      const machine = normalizeCopy(fact)
      if (machine.length >= 6 && (normalized.includes(machine) || machine === normalized)) {
        throw new Error(`${label} 不得重貼 machine fact`)
      }
    }
  }
}

function assertEventReviewHeadlineSubject(editorial, selectedIds, eventMap) {
  const subject = editorial.cover.headline_subject
  if (!subject) {
    throw new Error('大小事後來呢 cover.headline_subject 必填，封面大標必須綁定本期已選台股個股')
  }
  if (!selectedIds.includes(subject.event_id)) {
    throw new Error(`cover.headline_subject event_id=${subject.event_id} 必須是本期 selected event`)
  }
  const event = eventMap.get(subject.event_id)
  if (!event || event.market !== 'taiwan') {
    throw new Error(`cover.headline_subject event_id=${subject.event_id} 必須是台灣事件`)
  }
  if (!event.entity_names.includes(subject.stock_name)) {
    throw new Error(`cover.headline_subject stock_name=${subject.stock_name} 不在 event.entity_names`)
  }
  const normalizedFact = normalizePolicyCopy(event.fact)
  if (!normalizedFact.includes(normalizePolicyCopy(subject.stock_name)) || !normalizedFact.includes(subject.stock_code)) {
    throw new Error(`cover.headline_subject ${subject.stock_name} ${subject.stock_code} 必須同時出現在 event fact`)
  }
  if (!normalizePolicyCopy(editorial.cover.headline).includes(normalizePolicyCopy(subject.stock_name))) {
    throw new Error(`大小事後來呢 cover.headline 必須點名台股個股「${subject.stock_name}」`)
  }
  const eventClaimIds = new Set(event.evidence_groups.map((group) => group.claim_id))
  const subjectSlot = editorial.slots.find((slot) => slot.event_id === subject.event_id)
  for (const claimId of subject.evidence_claim_ids) {
    if (!eventClaimIds.has(claimId)) {
      throw new Error(`cover.headline_subject evidence claim ${claimId} 不屬於 event ${subject.event_id}`)
    }
    if (!subjectSlot?.evidence_claim_ids?.includes(claimId)) {
      throw new Error(`cover.headline_subject evidence claim ${claimId} 未綁進對應 editorial slot`)
    }
  }
}

function semanticEditorial(calendar, calendarRaw, editorial, { requireApproval }) {
  const profile = seriesProfileFromEditorial(editorial)
  if (calendar.episode !== editorial.episode) {
    throw new Error(`episode 不一致：calendar=${calendar.episode} editorial=${editorial.episode}`)
  }
  const calendarHash = hashText(calendarRaw)
  if (editorial.calendar_sha256 !== calendarHash) {
    throw new Error(`editorial calendar_sha256 已過期：宣告 ${editorial.calendar_sha256}，目前 ${calendarHash}`)
  }
  if (editorial.window) {
    try { assert.deepStrictEqual(editorial.window, calendar.window) } catch {
      throw new Error('editorial window 必須與 calendar window exact equality')
    }
  }
  const actualRoles = editorial.slots.map((slot) => slot.role)
  if (unique(actualRoles).length !== actualRoles.length) {
    throw new Error('editorial event role 不得重複')
  }
  for (const [label, value] of [
    ['cover.kicker', editorial.cover.kicker],
    ['cover.headline', editorial.cover.headline],
    ['cover.question', editorial.cover.question],
  ]) {
    const copy = assertEditorialCopy(value, label)
    assertNotMachineFact(copy, label, calendar)
  }
  if (profile.coverHeadlineMode === 'series' && editorial.cover.headline !== profile.seriesName) {
    throw new Error(`scope_id=${profile.scopeId} 的 cover.headline 必須固定為「${profile.seriesName}」`)
  }
  if (profile.coverHeadlineMode === 'episode' && normalizeCopy(editorial.cover.headline) === normalizeCopy(profile.seriesName)) {
    throw new Error(`scope_id=${profile.scopeId} 的 cover.headline 必須寫本期具體衝突，不能重複系列名「${profile.seriesName}」`)
  }
  if (editorial.cover.date_range) {
    const expectedRange = `${cardDateLabel(calendar.window.start)} 至 ${cardDateLabel(calendar.window.end)}`
    if (editorial.cover.date_range !== expectedRange) {
      throw new Error(`cover.date_range 應為 ${expectedRange}`)
    }
  }
  for (const [label, value] of [
    ['cover.scope', editorial.cover.scope],
    ['cover.box_label', editorial.cover.box_label],
    ['cover.footer_left', editorial.cover.footer_left],
    ['cover.footer_right', editorial.cover.footer_right],
  ]) {
    if (value !== undefined) assertEditorialCopy(value, label)
  }
  if (requiresDirectJudgmentCarouselCopy(profile.scopeId)) {
    const publicCoverCopy = [
      editorial.cover.kicker,
      editorial.cover.headline,
      editorial.cover.question,
      editorial.cover.scope,
      editorial.cover.date_range,
      editorial.cover.box_label,
      editorial.cover.footer_left,
      editorial.cover.footer_right,
    ]
    const selfReferentialCoverCopy = publicCoverCopy
      .find((text) => CAROUSEL_SELF_REFERENCE.test(String(text ?? '')))
    if (selfReferentialCoverCopy) {
      throw new Error(`${profile.seriesName} carousel 圖卡封面要直接寫判斷，不要重複自稱「我／我們」`)
    }
    if (profile.scopeId === 'weekly_taiwan_watch' && publicCoverCopy
      .some((text) => WEEKLY_RECORDING_PERSPECTIVE.test(String(text ?? '')))) {
      throw new Error(`${profile.seriesName} 圖卡以週一發文日為時間視角，公開文案必須寫「本週」，不得沿用週五錄音的「下週」`)
    }
    if (profile.scopeId === 'weekly_event_review' && publicCoverCopy
      .some((text) => hasEventReviewGamblingFrame(text ?? ''))) {
      throw new Error(`${profile.seriesName} 公開圖卡不得用開獎、命中、勝率或其他輸贏框架`)
    }
  }

  const selectedIds = editorial.slots.map((slot) => slot.event_id)
  if (unique(selectedIds).length !== selectedIds.length) throw new Error('editorial event_id 重複')
  const eventMap = new Map(calendar.events.map((event) => [event.event_id, event]))
  if (profile.scopeId === 'weekly_event_review') {
    assertEventReviewHeadlineSubject(editorial, selectedIds, eventMap)
  }
  const sourceMap = new Map(calendar.sources.map((source) => [source.source_id, source]))
  if (profile.scopeId === 'weekly_event_review') assertEventReviewSourcesWithinWindow(editorial, eventMap, sourceMap)
  const claimOwnerIds = new Map()
  for (const event of calendar.events) {
    for (const group of event.evidence_groups) {
      const owners = claimOwnerIds.get(group.claim_id) ?? []
      owners.push(event.event_id)
      claimOwnerIds.set(group.claim_id, owners)
    }
  }
  const assignedSlotByEventId = new Map()
  for (const [slotIndex, slot] of editorial.slots.entries()) {
    for (const eventId of [slot.event_id, ...(slot.supporting_event_ids ?? [])]) {
      const previousSlotIndex = assignedSlotByEventId.get(eventId)
      if (previousSlotIndex !== undefined && previousSlotIndex !== slotIndex) {
        throw new Error(`event ${eventId} 不得跨 slot 重複使用`)
      }
      assignedSlotByEventId.set(eventId, slotIndex)
    }
  }
  const normalizedWatches = []
  const normalizedDetails = []
  editorial.slots.forEach((slot) => {
    const event = eventMap.get(slot.event_id)
    if (!event) throw new Error(`editorial event_id ${slot.event_id} 不在 calendar`)
    for (const supportingEventId of slot.supporting_event_ids ?? []) {
      if (supportingEventId === slot.event_id) {
        throw new Error(`event ${slot.event_id} 不得同時是 primary 與 supporting event`)
      }
      if (!eventMap.has(supportingEventId)) {
        throw new Error(`event ${slot.event_id} supporting_event_ids ${supportingEventId} 不在 calendar`)
      }
    }
    if (slot.evidence_claim_ids) {
      const selectedEventIds = new Set([slot.event_id, ...(slot.supporting_event_ids ?? [])])
      for (const claimId of slot.evidence_claim_ids) {
        const ownerIds = claimOwnerIds.get(claimId)
        if (!ownerIds) {
          throw new Error(`event ${slot.event_id} evidence_claim_ids ${claimId} 不在 calendar 任一 evidence group`)
        }
        if (!ownerIds.some((eventId) => selectedEventIds.has(eventId))) {
          throw new Error(`event ${slot.event_id} evidence_claim_ids ${claimId} 不屬於本 slot 選用事件`)
        }
      }
    }
    for (const [field, value] of [
      ['headline', slot.headline],
      ['chapter', slot.chapter],
    ]) {
      if (value === undefined) continue
      const copy = assertEditorialCopy(value, `event ${slot.event_id} ${field}`)
      assertNotMachineFact(copy, `event ${slot.event_id} ${field}`, calendar)
    }
    const watch = assertEditorialCopy(slot.watch, `event ${slot.event_id} watch`)
    assertNotMachineFact(watch, `event ${slot.event_id} watch`, calendar)
    const normalizedWatch = normalizeCopy(watch)
    const normalizedTitle = normalizeCopy(event.title)
    const normalizedFact = normalizeCopy(event.fact)
    const normalizedHeadline = slot.headline ? normalizeCopy(slot.headline) : null
    if (
      normalizedWatch === normalizedTitle ||
      normalizedWatch === normalizedFact ||
      normalizedWatch.includes(normalizedTitle) ||
      normalizedWatch.includes(normalizedFact)
    ) {
      throw new Error(`event ${slot.event_id} watch 只是重述事件事實`)
    }
    if (normalizedHeadline && (
      normalizedWatch === normalizedHeadline ||
      normalizedWatch.includes(normalizedHeadline) ||
      normalizedHeadline.includes(normalizedWatch)
    )) {
      throw new Error(`event ${slot.event_id} watch 只是重述同卡 headline，沒有新增判讀`)
    }
    const normalizedDetailLabels = []
    const normalizedSlotDetails = []
    if (slot.section && slot.box_label) {
      const expectedBoxLabel = slot.section === 'review' ? profile.reviewBoxLabel : profile.previewBoxLabel
      if (slot.box_label !== expectedBoxLabel) {
        throw new Error(`event ${slot.event_id} ${slot.section} 的 box_label 必須 ${expectedBoxLabel}`)
      }
    }
    if (slot.date_label) {
      assertEmbeddedDateLabels(slot.date_label, `event ${slot.event_id} date_label`)
      const expectedStart = cardDateLabel(event.local_date)
      const expectedEnd = cardDateLabel(event.local_date_end ?? event.local_date)
      const expectedDateLabel = event.local_date_end && event.local_date_end !== event.local_date
        ? `${expectedStart} 至 ${expectedEnd}`
        : expectedStart
      if (slot.date_label !== expectedDateLabel) {
        throw new Error(`event ${slot.event_id} date_label 應為 ${expectedDateLabel}`)
      }
    }
    if (slot.time_label) assertEmbeddedDateLabels(slot.time_label, `event ${slot.event_id} time_label`)
    if (slot.details.filter((detail) => detail.hero === true).length > 1) {
      throw new Error(`event ${slot.event_id} 最多只能有一列 hero detail`)
    }
    for (const [index, detail] of slot.details.entries()) {
      const label = assertEditorialCopy(detail.label, `event ${slot.event_id} details[${index}].label`)
      const text = assertEditorialCopy(detail.text, `event ${slot.event_id} details[${index}].text`)
      assertNotMachineFact(label, `event ${slot.event_id} details[${index}].label`, calendar)
      assertNotMachineFact(text, `event ${slot.event_id} details[${index}].text`, calendar)
      assertDetailAddsJudgment(text, normalizedWatch, `event ${slot.event_id} details[${index}].text`)
      normalizedDetailLabels.push(normalizeCopy(label))
      normalizedSlotDetails.push(normalizeCopy(text))
    }
    if (unique(normalizedDetailLabels).length !== normalizedDetailLabels.length) {
      throw new Error(`event ${slot.event_id} detail label 不得重複`)
    }
    if (unique(normalizedSlotDetails).length !== normalizedSlotDetails.length) {
      throw new Error(`event ${slot.event_id} 同卡 detail text 不得重複`)
    }
    if (profile.scopeId === 'weekly_event_review') {
      const pendingCopy = [event.title, event.fact, slot.headline, slot.chapter, slot.time_label]
        .filter(Boolean)
        .join('\n')
      const isPendingEvent = EVENT_REVIEW_PENDING_CUE.test(pendingCopy)
      if (isPendingEvent && slot.section !== 'preview') {
        throw new Error(`event ${slot.event_id} 公開文字寫待公布，weekly_event_review section 必須 preview，不得混入消息之後`)
      }
      if (!isPendingEvent && slot.section === 'preview') {
        throw new Error(`event ${slot.event_id} section=preview 必須在事件或卡面明文寫待公布，不得用分組隱藏已發生事件`)
      }
      if (slot.details.some((detail) => detail.hero === true)) {
        throw new Error(`event ${slot.event_id} 的事件後續 detail 必須使用同一字級，不得單獨設 hero`)
      }
      const stanceIndexes = slot.details
        .map((detail, index) => detail.label.trim() === EVENT_REVIEW_STANCE_LABEL ? index : -1)
        .filter((index) => index !== -1)
      if (stanceIndexes.length !== 1) {
        throw new Error(`event ${slot.event_id} 必須恰有一列「${EVENT_REVIEW_STANCE_LABEL}」，避免主持人判斷從版面靜默消失`)
      }
      const stanceIndex = stanceIndexes[0]
      const stanceText = slot.details[stanceIndex].text.trim()
      if (EVENT_REVIEW_BARE_RATING.test(stanceText)) {
        throw new Error(`event ${slot.event_id} 的「${EVENT_REVIEW_STANCE_LABEL}」不得只寫多空評級，必須交代對象與依據或條件`)
      }
      const hasFollowingCheckpoint = slot.details
        .slice(stanceIndex + 1)
        .some((detail) => detail.label.trim().startsWith('下一個'))
      if (!hasFollowingCheckpoint && !EVENT_REVIEW_CHECKPOINT_CUE.test(stanceText)) {
        throw new Error(`event ${slot.event_id} 的主持人判斷後必須有下一個公開檢查點`)
      }
    }
    if (requiresDirectJudgmentCarouselCopy(profile.scopeId)) {
      const publicSlotCopy = [
        slot.box_label,
        slot.headline,
        slot.chapter,
        slot.date_label,
        slot.time_label,
        slot.watch,
        slot.footer_note,
        ...slot.details.flatMap((detail) => [detail.label, detail.text]),
      ]
      const selfReferentialCopy = publicSlotCopy
        .find((text) => CAROUSEL_SELF_REFERENCE.test(String(text ?? '')))
      if (selfReferentialCopy) {
        throw new Error(`event ${slot.event_id} 要直接寫判斷，${profile.seriesName} carousel 圖卡不要重複自稱「我／我們」`)
      }
      if (profile.scopeId === 'weekly_taiwan_watch' && publicSlotCopy
        .some((text) => WEEKLY_RECORDING_PERSPECTIVE.test(String(text ?? '')))) {
        throw new Error(`event ${slot.event_id} 的${profile.seriesName}圖卡以週一發文日為時間視角，不得沿用週五錄音的「下週」`)
      }
      if (profile.scopeId === 'weekly_event_review' && publicSlotCopy
        .some((text) => hasEventReviewGamblingFrame(text ?? ''))) {
        throw new Error(`event ${slot.event_id} 的${profile.seriesName}公開圖卡不得用開獎、命中、勝率或其他輸贏框架`)
      }
      if (profile.scopeId === 'weekly_event_review' && publicSlotCopy
        .some((text) => EVENT_REVIEW_RETURN_INDEX_CUE.test(String(text ?? '')))) {
        const selectedClaimIds = new Set(slot.evidence_claim_ids ?? [])
        const selectedEvents = [event, ...(slot.supporting_event_ids ?? []).map((eventId) => eventMap.get(eventId))]
        const selectedSources = selectedEvents.flatMap((selectedEvent) => selectedEvent.evidence_groups
          .filter((group) => selectedClaimIds.has(group.claim_id))
          .flatMap((group) => group.source_ids)
          .map((sourceId) => sourceMap.get(sourceId)))
        const hasTaiwanReturnIndexSource = selectedSources.some((source) => source && TAIWAN_RETURN_INDEX_SOURCE_CUE.test([
          source.source_id,
          source.title,
          source.url,
        ].join('\n')))
        if (!selectedClaimIds.size || !hasTaiwanReturnIndexSource) {
          throw new Error(`event ${slot.event_id} 公開文案引用含息大盤／報酬指數，evidence_claim_ids 必須綁定對應的台股報酬指數來源`)
        }
      }
    }
    normalizedDetails.push(...normalizedSlotDetails.map((text) => ({ eventId: slot.event_id, text })))
    normalizedWatches.push(normalizedWatch)
  })
  if (unique(normalizedWatches).length !== normalizedWatches.length) {
    throw new Error('事件 watch 不得重複同一句判讀')
  }
  const detailTexts = normalizedDetails.map((detail) => detail.text)
  if (unique(detailTexts).length !== detailTexts.length) {
    throw new Error('事件 detail text 不得跨卡重複')
  }
  for (const detail of normalizedDetails) {
    if (normalizedWatches.includes(detail.text)) {
      throw new Error(`event ${detail.eventId} detail text 不得複製任一張 watch`)
    }
  }
  const primaryEvents = editorial.slots.map((slot) => eventMap.get(slot.event_id))
  const taiwanCount = primaryEvents.filter((event) => event.market === 'taiwan').length
  const globalCount = primaryEvents.length - taiwanCount
  if (editorial.cover.footer_left && editorial.cover.footer_left !== `台灣事件 × ${taiwanCount}`) {
    throw new Error(`cover.footer_left 事件數應為 台灣事件 × ${taiwanCount}`)
  }
  if (editorial.cover.footer_right && !editorial.cover.footer_right.startsWith(`全球事件 × ${globalCount}`)) {
    throw new Error(`cover.footer_right 事件數應以 全球事件 × ${globalCount} 開頭`)
  }
  const effectiveTone = (slot) => slot.tone ?? (slot.role.endsWith('-close') ? 'dark' : 'light')
  const darkSlots = editorial.slots.filter((slot) => effectiveTone(slot) === 'dark')
  if (darkSlots.length !== 1 || effectiveTone(editorial.slots.at(-1)) !== 'dark') {
    throw new Error('深底必須恰好一張，且只能用在最後一張事件卡')
  }

  const review = editorial.review
  if (review.status === 'pending') {
    if (review.reviewers.length !== 0 || review.approved_at !== null) {
      throw new Error('pending review 不得預填 reviewers 或 approved_at')
    }
  } else {
    if (review.reviewers.length < 2) throw new Error('approved review 至少要兩位 reviewer')
    assertTimestamp(review.approved_at, 'editorial review.approved_at')
  }
  if (requireApproval && review.status !== 'approved') {
    throw new Error('editorial review.status 必須 approved 才能 release')
  }
}

export function validateWeeklyTaiwanWatchInputs(input, { requireApproval = false } = {}) {
  const { feed, feedRaw, calendar, calendarRaw, editorial } = input
  validateSchema('calendar-feed', feed, validators.feed)
  validateSchema('calendar', calendar, validators.calendar)
  validateSchema('editorial', editorial, validators.editorial)
  semanticFeed(feed)
  semanticCalendar(calendar)
  const expectedCalendar = calendarFromValidatedFeed(feed, feedRaw)
  try { assert.deepStrictEqual(calendar, expectedCalendar) } catch {
    throw new Error('calendar.json 不是目前 calendar-feed.json 經受控 collector 的 exact 產物')
  }
  if (calendarRaw !== serializeJson(expectedCalendar)) {
    throw new Error('calendar.json 不是 collector 的 canonical 序列化')
  }
  if (requireApproval && feed.export.coverage !== 'configured') {
    throw new Error('calendar-feed coverage 必須 configured 才能 release')
  }
  semanticEditorial(calendar, calendarRaw, editorial, { requireApproval })
  return true
}

function timeLabel(event) {
  if (event.time_precision !== 'exact') return null
  const labels = event.milestones.map((milestone) => {
    const local = datePartsInTaipei(assertTimestamp(milestone.starts_at, `milestone ${milestone.label}`))
    return `${local.time} ${milestone.label}`
  })
  return `台灣時間 ${labels.join(' · ')}`
}

function sourceLabels(events, sourceMap, evidenceClaimIds) {
  const selectedClaimIds = evidenceClaimIds ? new Set(evidenceClaimIds) : null
  const sourceIds = unique(events.flatMap((event) => (
    event.evidence_groups
      .filter((group) => selectedClaimIds === null || selectedClaimIds.has(group.claim_id))
      .flatMap((group) => group.source_ids)
  )))
  const sources = sourceIds.map((id) => sourceMap.get(id))
  const label = (source) => source.citation_label ?? source.publisher
  const official = unique(sources.filter((source) => source.kind === 'official').map(label))
  const cross = unique(sources.filter((source) => source.kind !== 'official').map(label))
  return [`官方：${official.join('／')}`, `交叉：${cross.join('／')}`]
}

function eventDateLabel(event) {
  const start = cardDateLabel(event.local_date)
  if (!event.local_date_end || event.local_date_end === event.local_date) return start
  return `${start} 至 ${cardDateLabel(event.local_date_end)}`
}

// 「大小事後來呢」只結算事件窗內已經公布的事。EP56 的開獎卡（窗 2026-09-14 至 09-18）事後補進 09-24 收盤，
// 讓它和 EP58 開獎卡講成同一個「奇鋐、雙鴻漲幅差 7→20 個百分點」故事；窗外的新資料要留給下一集。
function assertEventReviewSourcesWithinWindow(editorial, eventMap, sourceMap) {
  const end = editorial.window?.end
  if (typeof end !== 'string') return
  for (const slot of editorial.slots) {
    for (const eventId of [slot.event_id, ...(slot.supporting_event_ids ?? [])]) {
      for (const group of eventMap.get(eventId)?.evidence_groups ?? []) {
        for (const sourceId of group.source_ids) {
          const source = sourceMap.get(sourceId)
          // 發布日未填（null）不能當成「窗內已公布」：改用取得時間當上界，取得時間也晚於窗末就無法證明，擋。
          const published = source?.published_or_updated_at ?? null
          const bound = published ?? source?.retrieved_at ?? null
          if (typeof bound !== 'string') {
            throw new Error(`大小事後來呢 source ${sourceId} 沒有發布日也沒有取得時間，無法證明是窗內資料`)
          }
          if (bound.slice(0, 10) > end) {
            throw new Error(published
              ? `大小事後來呢只結算事件窗內已公布的資料：source ${sourceId} 發布於 ${published}，晚於事件窗 ${end}；窗外新資料留給下一集`
              : `大小事後來呢 source ${sourceId} 未填發布日，取得時間 ${bound} 又晚於事件窗 ${end}，無法證明是窗內資料`)
          }
        }
      }
    }
  }
}

export function buildWeeklyTaiwanWatch(input, { requireApproval = false } = {}) {
  validateWeeklyTaiwanWatchInputs(input, { requireApproval })
  const { feedRaw, calendar, calendarRaw, editorial, editorialRaw } = input
  const profile = seriesProfileFromEditorial(editorial)
  const eventMap = new Map(calendar.events.map((event) => [event.event_id, event]))
  const sourceMap = new Map(calendar.sources.map((source) => [source.source_id, source]))
  const selectedEvents = editorial.slots.map((slot) => eventMap.get(slot.event_id))
  const selectedDates = unique(selectedEvents.flatMap((event) => [event.local_date, event.local_date_end ?? event.local_date])).sort()
  const data = {
    schema_version: 'weekly-taiwan-watch-card-data/v3',
    episode: calendar.episode,
    series: profile.seriesName,
    window: { ...calendar.window },
    built_from: {
      feed_sha256: hashText(feedRaw),
      calendar_sha256: hashText(calendarRaw),
      editorial_sha256: hashText(editorialRaw),
    },
    cover: {
      index: 1,
      role: COVER_ROLE,
      kicker: editorial.cover.kicker.trim(),
      scope: editorial.cover.scope?.trim() ?? `${selectedDates.length} 個交易日 · ${selectedEvents.length} 件事`,
      date_range: editorial.cover.date_range?.trim() ?? `${cardDateLabel(calendar.window.start)} 至 ${cardDateLabel(calendar.window.end)}`,
      headline: editorial.cover.headline.trim(),
      box_label: editorial.cover.box_label?.trim() ?? '判讀主軸',
      question: editorial.cover.question.trim(),
      footer_left: editorial.cover.footer_left?.trim() ?? `台灣事件 × ${selectedEvents.filter((event) => event.market === 'taiwan').length}`,
      footer_right: editorial.cover.footer_right?.trim() ?? `全球事件 × ${selectedEvents.filter((event) => event.market === 'global').length}`,
      events: editorial.slots.map((slot) => {
        const event = eventMap.get(slot.event_id)
        return {
          date_label: slot.date_label?.trim() ?? eventDateLabel(event),
          market_label: event.market === 'taiwan' ? '台灣' : '全球',
          title: event.title,
          lens_label: slot.details[0].label.trim(),
          lens_text: slot.details[0].text.trim(),
        }
      }),
    },
    cards: editorial.slots.map((slot, index) => {
      const event = eventMap.get(slot.event_id)
      const supportingEvents = (slot.supporting_event_ids ?? []).map((eventId) => eventMap.get(eventId))
      return {
        index: index + 2,
        role: slot.role,
        event_id: event.event_id,
        ...(slot.supporting_event_ids ? { supporting_event_ids: [...slot.supporting_event_ids] } : {}),
        ...(slot.evidence_claim_ids ? { evidence_claim_ids: [...slot.evidence_claim_ids] } : {}),
        market: event.market,
        section: slot.section ?? 'preview',
        date_label: slot.date_label?.trim() ?? eventDateLabel(event),
        time_label: Object.hasOwn(slot, 'time_label') ? slot.time_label?.trim() ?? null : timeLabel(event),
        title: event.title,
        ...(slot.headline ? { headline: slot.headline.trim() } : {}),
        ...(slot.chapter ? { chapter: slot.chapter.trim() } : {}),
        fact: event.fact,
        box_label: slot.box_label?.trim() ?? profile.previewBoxLabel,
        watch: slot.watch.trim(),
        details: slot.details.map((detail) => ({
          label: detail.label.trim(),
          text: detail.text.trim(),
          ...(detail.hero === true ? { hero: true } : {}),
        })),
        uncertainty: event.uncertainty,
        source_labels: sourceLabels([event, ...supportingEvents], sourceMap, slot.evidence_claim_ids),
        footer_note: slot.footer_note?.trim() ?? null,
        tone: slot.tone ?? (slot.role.endsWith('-close') ? 'dark' : 'light'),
      }
    }),
  }
  validateSchema('card-data', data, validators.cardData)
  return data
}

function readJson(file, label) {
  if (!fs.existsSync(file)) throw new Error(`缺 ${file}`)
  const raw = fs.readFileSync(file, 'utf8')
  try { return { value: JSON.parse(raw), raw } } catch (error) {
    throw new Error(`${label} 不是合法 JSON：${error.message}`)
  }
}

export function loadWeeklyTaiwanWatchFeed(seriesDir) {
  const feedPath = path.join(seriesDir, FEED_FILE)
  const { value: feed, raw: feedRaw } = readJson(feedPath, FEED_FILE)
  return { feed, feedRaw, feedPath }
}

export function loadWeeklyTaiwanWatch(seriesDir) {
  const { feed, feedRaw, feedPath } = loadWeeklyTaiwanWatchFeed(seriesDir)
  const calendarPath = path.join(seriesDir, CALENDAR_FILE)
  const editorialPath = path.join(seriesDir, EDITORIAL_FILE)
  const { value: calendar, raw: calendarRaw } = readJson(calendarPath, CALENDAR_FILE)
  const { value: editorial, raw: editorialRaw } = readJson(editorialPath, EDITORIAL_FILE)
  return {
    feed,
    feedRaw,
    feedPath,
    calendar,
    calendarRaw,
    calendarPath,
    editorial,
    editorialRaw,
    editorialPath,
  }
}
