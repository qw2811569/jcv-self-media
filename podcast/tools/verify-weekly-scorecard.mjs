#!/usr/bin/env node
// 每週對帳單獨立 verifier：只讀該集釘住的 JSON / CSV / HTML，再把三者逐列對帳。
// live tracking-universe 只提供 drift 資訊，不得追溯性推翻歷史快照。

import fs from 'node:fs'
import path from 'node:path'

import {
  addCalendarDays,
  cardDateLabel,
  dateLabel,
  episodeContext,
  loadScorecardData,
  parseValueArgs,
  podcastDir,
  weeklyScorecardOutputDirectory,
} from './lib/episode-artifacts.mjs'
import {
  assertNoInternalTrackingStatusCopy,
  assertWeeklyEventPublicDisplay,
} from './lib/scorecard-render.mjs'
import { sourceTag } from './lib/scorecard-sources.mjs'
import {
  assertEventDateInWindow,
  assertExactEventDateSet,
  normalizeDividendPolicy,
  officialEventDatesInWindow,
  officialEventKey,
  parseCompanyParValues,
  parseTpexExRights,
  parseTwseExRights,
  reconstructRightsValue,
  resolveOfficialCapitalEvent,
  restoreOfficialDocument,
} from './lib/official-capital-events.mjs'
import {
  correctionSuppressionNotice,
  resolveCorrectionDisplay,
} from './lib/correction-display-decisions.mjs'

const usage = [
  '用法：node tools/verify-weekly-scorecard.mjs --episode ep41',
  '      [--end YYYY-MM-DD] [--artifact-dir <dir>] [--data-only]',
  '      --data-only：只驗 JSON／CSV 原始資料與重算，跳過 HTML／出圖檢查，印 DATA_READY。',
].join('\n')

let cli
let episode
let artifactDir
let artifact
// `--data-only` 是 boolean flag，而 `parseValueArgs` 只認 `--flag value`（缺值就 throw），
// 所以先把它從 argv 摘掉再交給既有 parser。重複給一樣報錯，不靜靜吃掉。
let dataOnly = false
try {
  const rawArgv = process.argv.slice(2)
  const dataOnlyCount = rawArgv.filter((token) => token === '--data-only').length
  if (dataOnlyCount > 1) throw new Error('參數不可重複：--data-only')
  dataOnly = dataOnlyCount === 1
  cli = parseValueArgs(
    rawArgv.filter((token) => token !== '--data-only'),
    ['--episode', '--end', '--artifact-dir'],
  )
  if (!cli.episode) throw new Error('缺 --episode')
  episode = episodeContext(cli.episode)
  artifactDir = cli['artifact-dir'] ? path.resolve(process.cwd(), cli['artifact-dir']) : episode.dir
  if (!fs.existsSync(artifactDir)) throw new Error(`找不到 artifact dir：${artifactDir}`)
  artifact = loadScorecardData({ ...episode, dir: artifactDir }, cli.end)
} catch (error) {
  console.error(`${error.message}\n${usage}`)
  process.exit(2)
}

const data = artifact.data

// schema_version 決定「要驗到哪一層」，不讓欄位在不在決定。
// v2 起每個事件都必須帶官方除權息計算結果表的原始欄位，verify 才有辦法重算配股率；
// v1 是 EP50 以前釘住的歷史快照，只驗得到端點重算那一層。
// 未知版本一律 fail closed——不認得的 schema 不准當成「大概跟 v1 一樣」。
const schemaVersion = Number(data.schema_version)
if (![1, 2].includes(schemaVersion)) {
  throw new Error(`不認得的 schema_version=${data.schema_version}；verify 不對未知 schema 放行`)
}
// **被驗的那份資料不准自己決定要被驗到哪一層。**
// 只看 `schema_version` 的話，producer 寫個 1 再把 official_source_documents 刪掉，
// 官方原件那整層 gate 就整組跳過——實測同一份 EP53 真資料改成 v1、清空 weekly 配股、
// CSV 同步重算成 −70%，舊版仍回 DATA_READY。所以版本下限綁 episode 編號（外生）。
// 下限取 52 不取 53：實查 `ls ep*/weekly-scorecard-*-data.json`，最後一份 v1 是 EP51，
// EP52 根本沒有對帳單產出物，留著它等於留一格誰都能自報 v1 的空窗。
const SCHEMA_V2_FROM_EPISODE = 52
if (episode.number >= SCHEMA_V2_FROM_EPISODE && schemaVersion !== 2) {
  throw new Error(
    `${episode.label} 宣告 schema_version=${schemaVersion}，但 EP${SCHEMA_V2_FROM_EPISODE} 起一律要 schema v2` +
    '（官方原件封存 + verify 自行重解析）——不能降版繞過官方公司行動原件校驗'
  )
}
const requiresOfficialEventEvidence = schemaVersion >= 2
const endDate = data.window.end
const csvPath = path.join(artifactDir, `weekly-scorecard-${endDate}-data.csv`)
const htmlName = `${episode.label}-每週對帳單-${endDate}.html`
const canonicalHtmlPath = path.join(weeklyScorecardOutputDirectory(null, episode), htmlName)
const legacyHtmlPath = path.join(artifactDir, htmlName)
const htmlPath = cli['artifact-dir']
  ? legacyHtmlPath
  : episode.number < 48 && !fs.existsSync(canonicalHtmlPath)
    ? legacyHtmlPath
    : canonicalHtmlPath
const universePath = path.join(podcastDir, '../../podcast/tracking-universe.md')

// data-only 不讀 HTML，所以 HTML 不算必要輸入——也正因為沒讀，結論不得印成 full-card PASS。
for (const required of dataOnly ? [csvPath, universePath] : [csvPath, htmlPath, universePath]) {
  if (!fs.existsSync(required)) throw new Error(`缺驗證輸入：${required}`)
}

function parseCsv(text) {
  const rows = []
  let row = []
  let cell = ''
  let quoted = false
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') {
        cell += '"'
        index += 1
      } else if (char === '"') quoted = false
      else cell += char
    } else if (char === '"') quoted = true
    else if (char === ',') {
      row.push(cell)
      cell = ''
    } else if (char === '\n') {
      row.push(cell)
      if (row.some((value) => value !== '')) rows.push(row)
      row = []
      cell = ''
    } else if (char !== '\r') cell += char
  }
  if (quoted) throw new Error('CSV quote 未閉合')
  if (cell !== '' || row.length) {
    row.push(cell)
    if (row.some((value) => value !== '')) rows.push(row)
  }
  return rows
}

function parseLiveUniverse(text) {
  const version = text.match(/^universe_version:\s*(\S+)\s*$/m)?.[1]
  if (!version) throw new Error('live tracking-universe 缺 universe_version')
  const rows = [...text.matchAll(/^\|\s*\d+\s*\|\s*(\d{4})\s*\|\s*([^|]+?)\s*\|/gm)]
    .map((match) => ({ code: match[1], name: match[2].trim() }))
  if (rows.length === 0) throw new Error('live tracking-universe 解析到 0 檔')
  if (new Set(rows.map((row) => row.code)).size !== rows.length) {
    throw new Error('live tracking-universe 代碼重複')
  }
  return { version, rows }
}

function exactSequence(left, right) {
  return left.length === right.length && left.every((value, index) => value === right[index])
}

function decodeHtmlText(value) {
  return String(value)
    .replaceAll('&quot;', '"')
    .replaceAll('&#039;', "'")
    .replaceAll('&gt;', '>')
    .replaceAll('&lt;', '<')
    .replaceAll('&amp;', '&')
}

function visibleDisclosureCorrectionText(correction) {
  const text = correction.display_text ?? correction.text
  return text.replace(/\b20\d{2}-\d{2}-\d{2}\b/g, (date) => dateLabel(date))
}

// data-only 時是 null 而不是空字串：空字串會讓下面每個 regex 靜靜地比對到 0 筆，
// null 則會在任何漏掉的守衛上直接 TypeError，錯就要吵。
const html = dataOnly ? null : fs.readFileSync(htmlPath, 'utf8')
const csvText = fs.readFileSync(csvPath, 'utf8')
const jsonText = fs.readFileSync(artifact.path, 'utf8')
const csvMatrix = parseCsv(csvText)
const [headers, ...csvBody] = csvMatrix
if (!headers?.length) throw new Error('CSV 缺 header')
if (new Set(headers).size !== headers.length) throw new Error('CSV header 重複')
const requiredHeaders = [
  'code',
  'name',
  'cumulative_published_return_pct',
  'weekly_published_return_pct',
  'status',
  'status_label',
]
for (const header of requiredHeaders) {
  if (!headers.includes(header)) throw new Error(`CSV 缺必要欄位 ${header}`)
}
const csvRows = csvBody.map((values, rowIndex) => {
  if (values.length !== headers.length) {
    throw new Error(`CSV 第 ${rowIndex + 2} 列欄位數 ${values.length} != header ${headers.length}`)
  }
  return Object.fromEntries(headers.map((header, index) => [header, values[index]]))
})

const pinnedCount = data.universe?.count
const pinnedVersion = data.universe?.version
if (!Number.isInteger(pinnedCount) || pinnedCount <= 0) {
  throw new Error(`資料沒有釘住 universe.count（實際 ${JSON.stringify(data.universe)}）——無法驗證，不得當通過`)
}
if (typeof pinnedVersion !== 'string' || pinnedVersion.trim() === '') {
  throw new Error(`資料沒有釘住 universe.version（實際 ${JSON.stringify(data.universe)}）——無法驗證，不得當通過`)
}
if (!Array.isArray(data.rows) || data.rows.length !== pinnedCount || csvRows.length !== pinnedCount) {
  throw new Error(
    `row count JSON/CSV = ${data.rows?.length ?? 'missing'}/${csvRows.length}，` +
    `與該集釘住的 universe.count=${pinnedCount} 不符`
  )
}

const jsonCodes = data.rows.map((row) => row.code)
const csvCodes = csvRows.map((row) => row.code)
if (new Set(jsonCodes).size !== jsonCodes.length || new Set(csvCodes).size !== csvCodes.length) {
  throw new Error('JSON/CSV 代碼有重複')
}
if (!exactSequence(csvCodes, jsonCodes)) {
  throw new Error(`JSON/CSV 代碼或順序不一致：JSON=${jsonCodes.join(',')}／CSV=${csvCodes.join(',')}`)
}
if (data.universe.codes != null) {
  if (!Array.isArray(data.universe.codes) || !exactSequence(data.universe.codes, jsonCodes)) {
    throw new Error(`universe.codes 與 data.rows 不一致：${JSON.stringify(data.universe.codes)}`)
  }
}

const live = parseLiveUniverse(fs.readFileSync(universePath, 'utf8'))
const liveCodes = live.rows.map((row) => row.code)
const universeDrifted = live.version !== pinnedVersion || !exactSequence(liveCodes, jsonCodes)
if (universeDrifted) {
  console.log(
    `ℹ 追蹤池已變動：本集釘住 ${pinnedVersion}（${pinnedCount} 檔），` +
    `live 為 ${live.version}（${live.rows.length} 檔）。\n` +
    '  本集仍對釘住的快照驗證——過去的對帳單不因之後換股而失效。'
  )
}

const jsonMap = new Map(data.rows.map((row) => [row.code, row]))
const csvMap = new Map(csvRows.map((row) => [row.code, row]))
const liveMap = new Map(live.rows.map((row) => [row.code, row.name]))
const htmlMap = new Map()
if (!dataOnly) {
  const htmlMatches = [...html.matchAll(/<div class="tr[^"]*" data-code="(\d{4})" data-cum="([^"]+)" data-week="([^"]+)"(?: data-source-tag="([^"]*)")?/g)]
  for (const [index, match] of htmlMatches.entries()) {
    if (htmlMap.has(match[1])) throw new Error(`HTML 代碼重複：${match[1]}`)
    const rowEnd = htmlMatches[index + 1]?.index ?? html.length
    const rowHtml = html.slice(match.index, rowEnd)
    const visibleSourceTag = rowHtml.match(/<span class="source-tag">([^<]*)<\/span>/)?.[1] ?? ''
    const visibleMarker = rowHtml.match(/<span class="marker (?:hold|exit)">([^<]*)<\/span>/)?.[1] ?? ''
    if ((match[4] ?? '') !== visibleSourceTag) {
      throw new Error(
        `${match[1]} 來源 tag 的 data attribute 與可見文字不一致：` +
        `data=${match[4] || '無'}／visible=${visibleSourceTag || '無'}`
      )
    }
    htmlMap.set(match[1], {
      cumulative: match[2], weekly: match[3], sourceTag: visibleSourceTag, marker: visibleMarker,
    })
  }
  const htmlCodes = [...htmlMap.keys()]
  const missingHtmlCodes = jsonCodes.filter((code) => !htmlMap.has(code))
  const extraHtmlCodes = htmlCodes.filter((code) => !jsonMap.has(code))
  if (htmlCodes.length !== jsonCodes.length || missingHtmlCodes.length || extraHtmlCodes.length) {
    throw new Error(
      `HTML row code-set 與 JSON 不一致：缺=${missingHtmlCodes.join(',') || '無'}／` +
      `多=${extraHtmlCodes.join(',') || '無'}`
    )
  }
}

// ── 官方原件重新解析（schema v2 起的獨立地面）──────────────────────────────
//
// 舊版 verifier 只讀 payload 自己的 `event.official_*` 與 `official_capital_event_scan`，
// 兩份都是同一個 producer 萃取出來的，所以 producer 同時漏掉兩處就一起假綠
// （CA-03 實測：6669 09-02 兩處一起漏，本週 −70% 判 DATA_READY；
//  ratio 改 2 並同步把 payload 官方權值改 5200，也照樣 DATA_READY）。
//
// 現在改成：collector 把官方回應的**精確 bytes** 連 SHA 一起封存進 data JSON，
// verifier 核 SHA 後自己重新 parse、自己算期望事件集合與配股率。
// **verify 不重打任何 API**——結論不得隨當下網路狀態漂移。
let officialGround = null
if (requiresOfficialEventEvidence) {
  const documents = data.official_source_documents
  if (!Array.isArray(documents) || documents.length === 0) {
    throw new Error('schema v2 缺 official_source_documents——沒有官方原件就沒有獨立地面，不得當通過')
  }
  const byId = new Map()
  for (const doc of documents) {
    if (byId.has(doc?.id)) throw new Error(`official_source_documents 有重複 id：${doc.id}`)
    byId.set(doc.id, { doc, text: restoreOfficialDocument(doc) })
  }
  const required = ['twse_twt49u', 'tpex_exdailyq', 'twse_t187ap45_L', 'twse_t187ap03_L']
  const missingDocs = required.filter((id) => !byId.has(id))
  if (missingDocs.length) {
    throw new Error(`official_source_documents 缺原件：${missingDocs.join('、')}`)
  }
  const parsed = (id) => {
    const entry = byId.get(id)
    try {
      return JSON.parse(entry.text)
    } catch (error) {
      throw new Error(`${id} 還原後不是合法 JSON：${error.message}`)
    }
  }
  const twseDoc = byId.get('twse_twt49u').doc
  const tpexDoc = byId.get('tpex_exdailyq').doc
  const scanMeta = data.official_capital_event_scan
  if (!scanMeta || scanMeta.twse_url !== twseDoc.url || scanMeta.tpex_url !== tpexDoc.url) {
    throw new Error(
      '官方掃描宣告的 URL 與封存原件的 URL 不一致——' +
      `scan=${scanMeta?.twse_url}／${scanMeta?.tpex_url}，封存=${twseDoc.url}／${tpexDoc.url}`
    )
  }
  const events = [
    ...parseTwseExRights(parsed('twse_twt49u'), { sourceUrl: twseDoc.url }),
    ...parseTpexExRights(parsed('tpex_exdailyq'), { sourceUrl: tpexDoc.url }),
  ]
  if (events.length === 0) {
    throw new Error('封存的官方除權息原件解析出 0 筆——空集合不得當成「沒有事件」')
  }
  // 封存原件的查詢窗必須蓋住每一列的累計窗。蓋不住時「官方沒有這一天」只代表沒查到，
  // 期望集合會靜靜變空而放行——這是 fail-open，必須擋。
  const earliestStart = data.rows.map((row) => row.start_date).sort()[0]
  if (!(String(scanMeta.scanned_from) <= String(earliestStart))) {
    throw new Error(
      `官方原件只掃到 ${scanMeta.scanned_from}，但最早的累計起日是 ${earliestStart}——` +
      '查詢窗蓋不住的期間，「官方沒有事件」只是沒查，不能當證據'
    )
  }
  officialGround = {
    events,
    byKey: new Map(events.map((event) => [officialEventKey(event.code, event.event_date), event])),
    policies: parsed('twse_t187ap45_L').map(normalizeDividendPolicy),
    parValues: parseCompanyParValues(parsed('twse_t187ap03_L'), { sourceUrl: byId.get('twse_t187ap03_L').doc.url }),
    scannedFrom: String(scanMeta.scanned_from),
  }
}

for (const code of jsonCodes) {
  const jsonRow = jsonMap.get(code)
  const csvRow = csvMap.get(code)
  const htmlRow = dataOnly ? null : htmlMap.get(code)
  if (!csvRow) throw new Error(`${code} 未同時出現在 JSON/CSV`)
  if (!dataOnly && !htmlRow) throw new Error(`${code} 未同時出現在 JSON/CSV/HTML`)
  if (csvRow.name !== jsonRow.name) throw new Error(`${code} JSON/CSV 名稱不一致`)
  if (!universeDrifted && liveMap.get(code) !== jsonRow.name) {
    throw new Error(`${code} 釘住 JSON 與未漂移 live universe 名稱不一致`)
  }
  if (
    Number(csvRow.cumulative_published_return_pct).toFixed(2) !==
    jsonRow.cumulative.display_return_pct.toFixed(2)
  ) {
    throw new Error(`${code} 累計報酬 JSON/CSV 不一致`)
  }
  if (
    Number(csvRow.weekly_published_return_pct).toFixed(2) !==
    jsonRow.weekly.display_return_pct.toFixed(2)
  ) {
    throw new Error(`${code} 本週報酬 JSON/CSV 不一致`)
  }
  if (csvRow.status !== jsonRow.status || csvRow.status_label !== jsonRow.status_label) {
    throw new Error(`${code} status JSON/CSV 不一致`)
  }
  const expectedMarker = jsonRow.discipline_marker === '追蹤' ? '' : jsonRow.discipline_marker
  if (csvRow.discipline_marker !== jsonRow.discipline_marker) {
    throw new Error(
      `${code} 揭露 marker JSON/CSV 不一致：` +
      `${jsonRow.discipline_marker}／${csvRow.discipline_marker}`
    )
  }
  if (!dataOnly && htmlRow.marker !== expectedMarker) {
    throw new Error(
      `${code} 揭露 marker JSON/HTML 不一致：` +
      `${jsonRow.discipline_marker}／${htmlRow.marker || '無'}`
    )
  }
  if (jsonRow.source_memberships != null) {
    const memberships = jsonRow.source_memberships
    if (csvRow.source_memberships !== memberships.join('|')) {
      throw new Error(`${code} source_memberships JSON/CSV 不一致`)
    }
    const expectedSourceTag = sourceTag(memberships)
    if (!dataOnly && htmlRow.sourceTag !== expectedSourceTag) {
      throw new Error(
        `${code} 來源 tag JSON/HTML 不一致：HTML=${htmlRow.sourceTag || '無'}／JSON=${expectedSourceTag || '無'}`
      )
    }
  }
  if (
    !dataOnly && (
      htmlRow.cumulative !== jsonRow.cumulative.display_return_pct.toFixed(2) ||
      htmlRow.weekly !== jsonRow.weekly.display_return_pct.toFixed(2)
    )
  ) {
    throw new Error(`${code} HTML data attribute 與 JSON 不一致`)
  }
  if (jsonRow.official_crosscheck?.status !== 'match') {
    throw new Error(`${code} 官方抽核不是 match`)
  }
  // 稽核 #17：舊版只迴圈 `weekly`，**cumulative 完全沒驗**——
  // 而卡面主打的「自加入日以來 +X%」正是 cumulative，是全鏈唯一沒有還原正確性檢查的公開數字。
  // Qwen 實測：把 ep47 的 3037 累計 12.45 改成 22.45（JSON／CSV／HTML 三處一致改），verify 照樣 PASS。
  // 兩個視窗用同一組守衛，差別只在缺 events 時的處置（累計視窗可能真的沒有公司行動）。
  for (const [window, required] of [['weekly', true], ['cumulative', false]]) {
    const section = jsonRow[window]
    if (!section) {
      if (required) throw new Error(`${code} 缺 ${window} 區塊`)
      continue
    }
    if (!Array.isArray(section.events)) throw new Error(`${code} ${window}.events 缺 array`)

    // 逐窗的真實日曆日與界線。CA-05 實測：把 9/2 事件改成 9/10（截止日之後）、
    // 連 scan 一起改，舊 verifier 只核星期、scan 迴圈遇到界外事件直接 continue，
    // 於是未來事件被算進 9/8 截止的報酬而 DATA_READY。
    const windowStart = window === 'weekly' ? data.window.week_start : jsonRow.start_date
    if (!windowStart) throw new Error(`${code} ${window} 沒有視窗起日，無法驗事件界線`)
    for (const event of section.events) {
      assertEventDateInWindow({
        label: `${code} ${window}`, date: event.date, windowStart, windowEnd: data.window.end,
      })
    }
    // 兩個窗**各自**與官方原件重解出的事件集合逐筆相等（不是「累計包含」）。
    // CA-01：只清空 weekly.events 而累計與 scan 保留 → 舊鏈本週印 −70%（正確 −10.516162%）全綠。
    // CA-02：同日事件重複兩筆而彙總自洽 → 舊鏈本週印 +166.911909% 全綠。
    if (officialGround) {
      assertExactEventDateSet({
        label: `${code} ${window} (${windowStart}, ${data.window.end}]`,
        expected: officialEventDatesInWindow({
          officialEvents: officialGround.events,
          code,
          windowStart,
          windowEnd: data.window.end,
        }),
        actual: section.events.map((event) => event.date),
      })
    }
    for (const event of section.events) {
      if (event.date_label !== dateLabel(event.date)) throw new Error(`${code} ${window} 事件星期錯誤：${event.date_label}`)
      if (!Number.isFinite(event.cash_dividend_per_share) || !String(event.amount_source ?? '').includes('官方')) {
        throw new Error(`${code} ${window} ${event.date_label} 事件缺官方金額抽核`)
      }
      if (
        event.cash_dividend_per_share > 0 &&
        section.published_return_pct === section.debug_raw_return_pct
      ) {
        throw new Error(`${code} ${window} 有現金股利，但 published return 與 raw 完全相同`)
      }
    }
    // 沒有公司行動時，還原值必須等於 raw；有事件時必須不等於——兩個方向都要驗，
    // 否則「事件被吃掉」與「還原沒生效」兩種錯都看不出來。
    const hasEvent = section.events.some((e) => Number(e.cash_dividend_per_share) > 0 || Number(e.stock_dividend_ratio) > 0)
    if (!hasEvent && Number.isFinite(section.published_return_pct) && Number.isFinite(section.debug_raw_return_pct)
        && section.published_return_pct !== section.debug_raw_return_pct) {
      throw new Error(
        `${code} ${window} 沒有公司行動，但 published ${section.published_return_pct} ≠ raw ${section.debug_raw_return_pct}`
        + '——要嘛事件被吃掉了，要嘛還原算錯',
      )
    }
    // 端點重算只吃 section 級的 `cash_dividend_per_share` / `stock_dividend_ratio` 這兩個彙總值，
    // 所以 producer 只要把彙總值寫成跟 published 自洽，事件層要怎麼編都無所謂。
    // 這裡先把彙總值本身從事件重算回來，堵掉「事件是假的但彙總是對的」。
    let replayShares = 1
    let replayCash = 0
    for (const event of [...section.events].sort((left, right) => String(left.date).localeCompare(String(right.date)))) {
      const eventCash = Number(event.cash_dividend_per_share)
      const eventRatio = Number(event.stock_dividend_ratio)
      if (!Number.isFinite(eventCash) || eventCash < 0) {
        throw new Error(`${code} ${window} ${event.date_label} cash_dividend_per_share 不是非負有限數：${event.cash_dividend_per_share}`)
      }
      if (!Number.isFinite(eventRatio) || eventRatio < 0) {
        throw new Error(`${code} ${window} ${event.date_label} stock_dividend_ratio 不是非負有限數：${event.stock_dividend_ratio}`)
      }
      if (eventCash === 0 && eventRatio === 0) {
        throw new Error(`${code} ${window} ${event.date_label} 事件既沒現金也沒配股，等於沒發生`)
      }
      replayCash += replayShares * eventCash
      replayShares *= 1 + eventRatio
    }
    const aggregateChecks = [
      ['cash_dividend_per_share', replayCash, Number(section.cash_dividend_per_share)],
      ['stock_dividend_ratio', replayShares - 1, Number(section.stock_dividend_ratio)],
    ]
    for (const [field, replayed, declared] of aggregateChecks) {
      if (!Number.isFinite(declared) || Math.abs(replayed - declared) > 1e-6) {
        throw new Error(
          `${code} ${window} ${field}=${declared}，但依事件逐日重放得到 ${replayed}` +
          '——彙總值與事件清單對不上'
        )
      }
    }

    // 配股率的重算：拿事件記的官方前收盤 + 現金 + 配股率，用交易所公式重建「權值+息值」，
    // 跟官方原值比。producer 說 match 不算數，這一條是 verify 自己算出來的。
    if (requiresOfficialEventEvidence) {
      for (const event of section.events) {
        const required = ['official_prior_close', 'official_rights_and_dividend_value', 'official_event_kind']
        for (const field of required) {
          if (event[field] === undefined || event[field] === null) {
            throw new Error(`${code} ${window} ${event.date_label} 缺官方事件欄位 ${field}（schema v2 起必填）`)
          }
        }
        const kind = String(event.official_event_kind)
        const hasStock = kind.includes('權')
        const hasCash = kind.includes('息')
        if (hasStock && !(Number(event.stock_dividend_ratio) > 0)) {
          throw new Error(`${code} ${window} ${event.date_label} 官方標示「${kind}」卻記成配股率 ${event.stock_dividend_ratio}`)
        }
        if (!hasStock && Number(event.stock_dividend_ratio) !== 0) {
          throw new Error(`${code} ${window} ${event.date_label} 官方標示「${kind}」沒有權，卻記了配股率 ${event.stock_dividend_ratio}`)
        }
        if (!hasCash && Number(event.cash_dividend_per_share) !== 0) {
          throw new Error(`${code} ${window} ${event.date_label} 官方標示「${kind}」沒有息，卻記了現金 ${event.cash_dividend_per_share}`)
        }
        const rebuilt = reconstructRightsValue({
          priorClose: Number(event.official_prior_close),
          cash: Number(event.cash_dividend_per_share),
          stockRatio: Number(event.stock_dividend_ratio),
        })
        const delta = Math.abs(rebuilt.rights_and_dividend_value - Number(event.official_rights_and_dividend_value))
        if (!(delta <= 0.01)) {
          throw new Error(
            `${code} ${window} ${event.date_label} 用現金 ${event.cash_dividend_per_share}／配股率 ` +
            `${event.stock_dividend_ratio} 重建權值+息值 ${rebuilt.rights_and_dividend_value.toFixed(6)}，` +
            `與官方 ${event.official_rights_and_dividend_value} 差 ${delta.toFixed(6)}`
          )
        }
        if (!String(event.amount_source ?? '').includes('除權除息計算結果')) {
          throw new Error(
            `${code} ${window} ${event.date_label} amount_source=${event.amount_source}` +
            '——schema v2 起金額只能來自官方除權除息計算結果表'
          )
        }
        // **從封存原件自己重解一次**，再跟 payload 記的比。
        // CA-03b 實測：ratio 改 2 並同步把 payload 的官方權值改成 5200，
        // 舊 verifier 只拿 payload 的兩個欄位互相重建，內部自洽所以 DATA_READY；
        // 原件裡寫的其實是 5185.002642。
        if (officialGround) {
          const official = officialGround.byKey.get(officialEventKey(code, event.date))
          if (!official) {
            throw new Error(`${code} ${window} ${event.date_label} 在封存的官方除權息原件裡找不到這一天`)
          }
          const officialFields = [
            ['official_event_kind', official.kind],
            ['official_prior_close', official.prior_close],
            ['official_reference_price', official.reference_price],
            ['official_rights_and_dividend_value', official.rights_and_dividend_value],
          ]
          for (const [field, expectedValue] of officialFields) {
            const actual = event[field]
            const same = typeof expectedValue === 'number'
              ? Number.isFinite(Number(actual)) && Math.abs(Number(actual) - expectedValue) <= 1e-9
              : String(actual) === String(expectedValue)
            if (!same) {
              throw new Error(
                `${code} ${window} ${event.date_label} ${field}=${JSON.stringify(actual)}，` +
                `但封存官方原件寫的是 ${JSON.stringify(expectedValue)}`
              )
            }
          }
          const reresolved = resolveOfficialCapitalEvent({
            official,
            policies: officialGround.policies,
            parValues: officialGround.parValues,
          })
          const amountChecks = [
            ['cash_dividend_per_share', reresolved.cash_dividend_per_share],
            ['stock_dividend_ratio', reresolved.stock_dividend_ratio],
          ]
          for (const [field, expectedValue] of amountChecks) {
            if (!(Math.abs(Number(event[field]) - expectedValue) <= 1e-9)) {
              throw new Error(
                `${code} ${window} ${event.date_label} ${field}=${event[field]}，` +
                `但 verify 從官方原件自己重解得到 ${expectedValue}`
              )
            }
          }
        }
      }
      const stockEvents = section.events.filter((event) => Number(event.stock_dividend_ratio) > 0)
      if (stockEvents.length && section.published_return_pct === section.debug_raw_return_pct) {
        throw new Error(`${code} ${window} 有配股事件，但 published return 與 raw 完全相同`)
      }
    }

    // **真正的還原正確性檢查：從端點與事件重算**。
    // 上面那幾條都只在比欄位之間的關係，沒有一條回去算那個數字；
    // Qwen 實測把 cumulative published +10（JSON/CSV/HTML 一致改）仍 PASS，就是因為沒人重算。
    // 這裡用與 check-ep-return-basis §(3) 同一條公式：((P1×(1+配股) + 現金) / P0 − 1) × 100。
    const p0 = Number(section.close_start)
    const p1 = Number(section.close_end)
    const cash = Number(section.cash_dividend_per_share) || 0
    const stock = Number(section.stock_dividend_ratio) || 0
    if (!(p0 > 0) || !Number.isFinite(p1)) {
      throw new Error(`${code} ${window} close_start/close_end 不是有效價格（${section.close_start} → ${section.close_end}）`)
    }
    const expected = ((p1 * (1 + stock) + cash) / p0 - 1) * 100
    if (Math.abs(expected - Number(section.published_return_pct)) > 0.01) {
      throw new Error(
        `${code} ${window} published_return_pct=${section.published_return_pct} 與端點重算 ${expected.toFixed(6)} 差 `
        + `${Math.abs(expected - Number(section.published_return_pct)).toFixed(4)}pp`
        + `（P0=${p0}／P1=${p1}／現金 ${cash}／配股 ${stock}）`,
      )
    }
  }
}

// 官方掃描結果 vs 逐列事件的內部對帳。
// **誠實邊界**：verify 只讀釘住的 artifact、不重打官方 API，所以這一條抓得到的是
// 「producer 掃到了官方事件卻沒把它放進那一列」，抓不到「producer 連掃描紀錄一起漏掉」。
// 後者由 collect 端 `reconcileEventCoverage()` 在抓資料當下擋（那裡才有官方回應可比）。
if (requiresOfficialEventEvidence) {
  const scan = data.official_capital_event_scan
  if (!scan || !Array.isArray(scan.universe_events)) {
    throw new Error('schema v2 缺 official_capital_event_scan.universe_events——公司行動掃描不得是空宣稱')
  }
  if (!scan.twse_url || !scan.tpex_url || !scan.scanned_from || !scan.scanned_to) {
    throw new Error('official_capital_event_scan 缺來源 URL 或掃描區間，無法重跑驗證')
  }
  if (scan.scanned_to !== data.window.end) {
    throw new Error(`官方掃描截止 ${scan.scanned_to} 與視窗截止 ${data.window.end} 不一致`)
  }
  const rowByCode = new Map(data.rows.map((row) => [row.code, row]))
  for (const event of scan.universe_events) {
    if (!rowByCode.has(event.code)) throw new Error(`官方掃描列出 ${event.code}，但 rows 沒有這一檔`)
  }
  // 掃描摘要本身也要跟原件逐筆相等。舊版只單向檢查「scan 有的、cumulative 也要有」，
  // 而且遇到界外事件直接 `continue`——所以 scan 與 events 一起漏掉同一筆時沒有人吵
  // （CA-03a），把未來事件塞進來也不吵（CA-05）。
  const scanKeys = scan.universe_events.map((event) => `${event.code}@${event.event_date}`)
  const expectedScanKeys = officialGround.events
    .filter((event) => rowByCode.has(event.code))
    .filter((event) => event.event_date > officialGround.scannedFrom && event.event_date <= data.window.end)
    .map((event) => `${event.code}@${event.event_date}`)
  assertExactEventDateSet({
    label: `official_capital_event_scan.universe_events (${officialGround.scannedFrom}, ${data.window.end}]`,
    expected: expectedScanKeys,
    actual: scanKeys,
  })
  for (const event of scan.universe_events) {
    const official = officialGround.byKey.get(officialEventKey(event.code, event.event_date))
    if (String(event.kind) !== String(official.kind)) {
      throw new Error(
        `官方掃描把 ${event.code} ${event.event_date} 記成「${event.kind}」，` +
        `但封存原件寫的是「${official.kind}」`
      )
    }
  }
  // 舊版還有一條「scan 列出但該列 cumulative.events 沒有＝事件被吃掉」。
  // 現在 scan 與每一列都各自與**同一份封存原件**精確對帳，那條變成被支配的推論
  // （scan ∩ (start_date, end] 必然等於該列的事件集合），留著會是一條沒有輸入能點亮的檢查。
}

if (!dataOnly && episode.number >= 51) {
  assertNoInternalTrackingStatusCopy(html)
  if (!/<div class="card"[^>]*data-role="weekly_scorecard"/.test(html)) {
    throw new Error('HTML 根卡缺 data-role="weekly_scorecard"')
  }
  const expectedCheckpoint = `下一次對帳：${cardDateLabel(addCalendarDays(data.window.end, 7))} 收盤後`
  if (!decodeHtmlText(html).includes(expectedCheckpoint)) {
    throw new Error(`HTML 缺下一次對帳 checkpoint：${expectedCheckpoint}`)
  }
  const decodedHtml = decodeHtmlText(html)
  const hasWeeklyCapitalAction = data.rows.some((row) => row.weekly.events.length > 0)
  assertWeeklyEventPublicDisplay({ html: decodedHtml, hasWeeklyCapitalAction })
}

const exitedRows = data.exited_this_week == null ? [] : data.exited_this_week
if (!Array.isArray(exitedRows)) throw new Error('exited_this_week 必須是 array')
if (data.universe.exited_count != null && data.universe.exited_count !== exitedRows.length) {
  throw new Error(`universe.exited_count=${data.universe.exited_count}，但 exited_this_week=${exitedRows.length}`)
}
let emptyExitStates = null
let omitsEmptyExit = null
if (!dataOnly) {
  const htmlExited = [...html.matchAll(/data-exited-code="(\d{4,5})" data-final-return="([^"]+)"/g)]
  if (exitedRows.length > 0) {
    const expectedExited = exitedRows.map((row) => `${row.code}:${row.final_return_pct.toFixed(2)}`)
    const actualExited = htmlExited.map((match) => `${match[1]}:${match[2]}`)
    if (!exactSequence(actualExited, expectedExited)) {
      throw new Error(`HTML exited rows 與 JSON 不一致：HTML=${actualExited.join(',')}／JSON=${expectedExited.join(',')}`)
    }
  } else if (htmlExited.length > 0) {
    throw new Error('JSON 沒有 exited_this_week，但 HTML 出現結算退出列')
  }
  emptyExitStates = (html.match(/class="se"/g) ?? []).length
  omitsEmptyExit = /data-empty-exit-policy="omit"/.test(html)
  if (omitsEmptyExit) {
    if (emptyExitStates !== 0) throw new Error(`omit policy 不得出現 empty exit state，實際 ${emptyExitStates}`)
    if (exitedRows.length === 0 && /<section class="settled">/.test(html)) {
      throw new Error('沒有結算退出項目時，不得顯示結算退出區塊')
    }
  } else if (emptyExitStates !== (exitedRows.length === 0 ? 1 : 0)) {
    throw new Error(`legacy empty exit state=${emptyExitStates}，應為 ${exitedRows.length === 0 ? 1 : 0}`)
  }
}
const disclosureCorrections = data.disclosure?.corrections ?? []
const correctionDisplay = resolveCorrectionDisplay({
  artifactDir,
  episodeLabel: episode.label,
  corrections: disclosureCorrections,
})
const expectedDisclosureCorrections = correctionDisplay.visibleCorrections.map((correction) => ({
  event_id: correction.event_id,
  text: visibleDisclosureCorrectionText(correction),
}))
const htmlDisclosureCorrections = dataOnly ? null : [...html.matchAll(
  /<div class="correction" data-disclosure-correction="([^"]+)">([^<]*)<\/div>/g
)].map((match) => ({ event_id: decodeHtmlText(match[1]), text: decodeHtmlText(match[2]) }))
if (!dataOnly && JSON.stringify(htmlDisclosureCorrections) !== JSON.stringify(expectedDisclosureCorrections)) {
  throw new Error(
    `揭露更正 JSON/HTML 不一致：JSON=${JSON.stringify(expectedDisclosureCorrections)}／` +
    `HTML=${JSON.stringify(htmlDisclosureCorrections)}`
  )
}

let dateLabelsChecked = 0
if (!dataOnly) {
  for (const match of html.matchAll(/(20\d{2}-\d{2}-\d{2})(?:\(([A-Za-z]{3})\)|（(星期[日一二三四五六])）)/g)) {
    dateLabelsChecked += 1
    const expected = match[2] ? cardDateLabel(match[1]) : dateLabel(match[1])
    if (match[0] !== expected) throw new Error(`星期錯誤：${match[0]}，應為 ${expected}`)
  }
  if (dateLabelsChecked === 0) throw new Error('HTML 沒有完整西元年＋星期標籤')
}
if (data.window.week_start_label !== dateLabel(data.window.week_start)) {
  throw new Error('JSON week_start_label 與日期重算不一致')
}
if (data.window.end_label !== dateLabel(data.window.end)) {
  throw new Error('JSON end_label 與日期重算不一致')
}
if (!csvText.includes(data.window.week_start)) throw new Error('CSV 缺週起點')
if (!dataOnly && !html.includes(data.window.end_label) && !html.includes(cardDateLabel(data.window.end))) {
  throw new Error('HTML 缺完整截止日與星期')
}

const forbiddenTerms = [
  ['Co', 'dex'].join(''),
  ['Q', 'wen'].join(''),
  ['G', 'LM'].join(''),
  ['L', 'LM'].join(''),
  ['三', '方'].join(''),
  ['雙', '簽'].join(''),
]
const forbidden = new RegExp(forbiddenTerms.join('|'))
// 禁詞管的是**我們自己寫出來的字**，不是逐字封存的第三方 bytes。
// 官方原件封存進 JSON 之後，兩種掃法都會誤報，而誤報會直接把這關廢掉：
//   ·掃 base64：4 MB 編碼字串隨機撞出三字母 token（實測這一集 GLM×6、LLM×2）
//   ·掃還原後的原文：`t187ap45_L` 本文就有「三方」×2（公司名），是官方資料不是我們的措辭
// 所以只把「封存原件的 base64 本體」換成它自己的 SHA 佔位符——用的是各份文件**實際的**
// base64 字串去 replaceAll，不是猜一條 regex，換掉哪些是可枚舉的。
// URL、dataset 名、fetched_at 這些我們寫的欄位照掃；HTML／CSV 兩個公開面完全不受影響。
let scannableJsonText = jsonText
for (const doc of data.official_source_documents ?? []) {
  if (typeof doc?.body_gzip_base64 === 'string' && doc.body_gzip_base64 !== '') {
    scannableJsonText = scannableJsonText.replaceAll(doc.body_gzip_base64, `<archived:${doc.sha256}>`)
  }
}
for (const [name, text] of [...(dataOnly ? [] : [['HTML', html]]), ['CSV', csvText], ['JSON', scannableJsonText]]) {
  if (forbidden.test(text)) throw new Error(`${name} 命中禁詞`)
}

// 純除權事件的現金是 0，只印「除權 0.00 元」等於在摘要裡宣稱那天沒事發生。
const eventSummary = data.rows.flatMap((row) => row.weekly.events.map((event) => {
  const parts = []
  if (Number(event.cash_dividend_per_share) > 0) parts.push(`現金 ${Number(event.cash_dividend_per_share).toFixed(2)} 元`)
  if (Number(event.stock_dividend_ratio) > 0) {
    parts.push(`配股 ${(Number(event.stock_dividend_ratio) * 1000).toFixed(4)} 股/千股`)
  }
  return `${row.code} ${row.name} ${event.date_label}${event.type_label} ${parts.join('＋')}`
}))

// **partial 窗不得靜靜地說 PASS**（Qwen R40b C3／A1 的 P2 假綠）。
// collect 會在窗未走滿時標 `completeness: 'partial'`，但 gen 與 verify 原本都不讀它——
// 結果是一張只涵蓋 3-4 個交易日的卡面，長得跟 full 一模一樣，verify 還說 PASS。
// 資料本身沒錯（那幾天的數字是對的），錯在「看起來像走滿了」。
// 所以：資料檢查全過但窗未滿 → `PASS_PARTIAL_WINDOW`，並把缺幾個交易日講出來。
// 舊 artifact（ep39 及更早）沒有 `completeness` 欄位——那是 R40 才加的。
// **欄位不存在 ≠ 未走滿**。ep39 的窗是 07-14→07-21 整整 7 天，本來就是 full；
// 若把 absent 當 partial，就是對一份完整的資料叫狼，而誤報讓 gate 失效跟漏報一樣快。
// 所以 absent 時**自己從窗算**：end − week_start === 7 個日曆日就是 full。
const addSevenDays = (iso) => {
  if (typeof iso !== 'string') return null
  const t = Date.parse(`${iso}T00:00:00Z`)
  return Number.isFinite(t) ? new Date(t + 7 * 86400000).toISOString().slice(0, 10) : null
}
const declaredCompleteness = data.window?.completeness ?? null
const derivedIsFull = (() => {
  const ws = data.window?.week_start
  const end = data.window?.end
  if (typeof ws !== 'string' || typeof end !== 'string') return null
  const days = Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${ws}T00:00:00Z`)) / 86400000)
  return Number.isFinite(days) ? days === 7 : null
})()
const windowCompleteness =
  declaredCompleteness ?? (derivedIsFull === null ? 'unknown' : derivedIsFull ? 'full(derived)' : 'partial(derived)')
// 只有「明確知道沒走滿」才降級。`unknown`（連窗都讀不到）另外 throw，不靜靜放行。
if (windowCompleteness === 'unknown') {
  throw new Error(`資料的 window 缺 week_start／end，無法判斷視窗是否走滿——不得當通過（實際 ${JSON.stringify(data.window)}）`)
}
const windowIsFull = windowCompleteness === 'full' || windowCompleteness === 'full(derived)'
if (!windowIsFull) {
  console.log(
    `⚠ 本集視窗未走滿（completeness=${windowCompleteness}）：` +
      `截至 ${data.window?.end_label ?? data.window?.end ?? '?'}，` +
      `完整截止應為 ${data.window?.expected_full_end ?? addSevenDays(data.window?.week_start) ?? '?'}。` +
      `\n  ${dataOnly ? '資料' : '卡面'}數字正確，但涵蓋的交易日比一週少——出稿前確認這是不是你要的。`
  )
}

const suppressionNotice = correctionSuppressionNotice(correctionDisplay.suppressedCorrections)
if (suppressionNotice) console.log(suppressionNotice)
// data-only 不是「比較弱的 PASS」，是**另一種結論**：原始資料就緒，卡面完全沒驗。
// 所以 status 換字串，而且沒驗到的欄位直接不印——印 null 一樣會被下游讀成「檢查過」。
console.log(JSON.stringify({
  status: dataOnly
    ? (windowIsFull ? 'DATA_READY' : 'DATA_READY_PARTIAL_WINDOW')
    : (windowIsFull ? 'PASS' : 'PASS_PARTIAL_WINDOW'),
  mode: dataOnly ? 'data-only' : 'full',
  render_checks: dataOnly ? 'skipped' : 'verified',
  window_completeness: windowCompleteness,
  window_end: data.window?.end ?? null,
  window_expected_full_end: data.window?.expected_full_end ?? null,
  episode: episode.label,
  pinned_universe: `${pinnedVersion} (${pinnedCount}/${pinnedCount})`,
  live_universe: `${live.version} (${live.rows.length})`,
  live_drift_is_informational: universeDrifted,
  official_price_crosscheck: `${pinnedCount}/${pinnedCount} match`,
  ...(dataOnly
    ? { json_csv_return_consistency: `${pinnedCount}/${pinnedCount}` }
    : { json_csv_html_return_consistency: `${pinnedCount}/${pinnedCount}` }),
  weekly_events: eventSummary,
  exited_this_week: exitedRows.map((row) => `${row.code} ${row.name} ${row.final_return_pct.toFixed(2)}%`),
  source_tags: data.rows.flatMap((row) => {
    if (row.source_memberships == null) return []
    const tag = sourceTag(row.source_memberships)
    return tag ? [`${row.code} ${tag}`] : []
  }),
  ...(dataOnly ? {} : {
    empty_exit_state: emptyExitStates === 1,
    empty_exit_policy: omitsEmptyExit ? 'omit' : 'legacy',
    disclosure_corrections: htmlDisclosureCorrections,
  }),
  suppressed_disclosure_corrections: correctionDisplay.suppressedCorrections.map((item) => item.event_id),
  forbidden_words: 0,
  ...(dataOnly ? {} : { complete_date_weekday_labels: `${dateLabelsChecked} PASS` }),
}, null, 2))
