#!/usr/bin/env node
// 每週對帳單獨立 verifier：只讀該集釘住的 JSON / CSV / HTML，再把三者逐列對帳。
// live tracking-universe 只提供 drift 資訊，不得追溯性推翻歷史快照。

import fs from 'node:fs'
import path from 'node:path'

import {
  cardDateLabel,
  dateLabel,
  episodeContext,
  loadScorecardData,
  parseValueArgs,
  podcastDir,
} from './lib/episode-artifacts.mjs'
import { sourceTag } from './lib/scorecard-sources.mjs'
import {
  correctionSuppressionNotice,
  resolveCorrectionDisplay,
} from './lib/correction-display-decisions.mjs'

const usage = [
  '用法：node tools/verify-weekly-scorecard.mjs --episode ep41',
  '      [--end YYYY-MM-DD] [--artifact-dir <dir>]',
].join('\n')

let cli
let episode
let artifactDir
let artifact
try {
  cli = parseValueArgs(process.argv.slice(2), ['--episode', '--end', '--artifact-dir'])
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
const endDate = data.window.end
const csvPath = path.join(artifactDir, `weekly-scorecard-${endDate}-data.csv`)
const htmlPath = path.join(artifactDir, `${episode.label}-每週對帳單-${endDate}.html`)
const universePath = path.join(podcastDir, '../../podcast/tracking-universe.md')

for (const required of [csvPath, htmlPath, universePath]) {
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

const html = fs.readFileSync(htmlPath, 'utf8')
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
const htmlMatches = [...html.matchAll(/<div class="tr[^"]*" data-code="(\d{4})" data-cum="([^"]+)" data-week="([^"]+)"(?: data-source-tag="([^"]*)")?/g)]
const htmlMap = new Map()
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

for (const code of jsonCodes) {
  const jsonRow = jsonMap.get(code)
  const csvRow = csvMap.get(code)
  const htmlRow = htmlMap.get(code)
  if (!csvRow || !htmlRow) throw new Error(`${code} 未同時出現在 JSON/CSV/HTML`)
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
  if (htmlRow.marker !== expectedMarker || csvRow.discipline_marker !== jsonRow.discipline_marker) {
    throw new Error(
      `${code} 揭露 marker JSON/CSV/HTML 不一致：` +
      `${jsonRow.discipline_marker}／${csvRow.discipline_marker}／${htmlRow.marker || '無'}`
    )
  }
  if (jsonRow.source_memberships != null) {
    const memberships = jsonRow.source_memberships
    if (csvRow.source_memberships !== memberships.join('|')) {
      throw new Error(`${code} source_memberships JSON/CSV 不一致`)
    }
    const expectedSourceTag = sourceTag(memberships)
    if (htmlRow.sourceTag !== expectedSourceTag) {
      throw new Error(
        `${code} 來源 tag JSON/HTML 不一致：HTML=${htmlRow.sourceTag || '無'}／JSON=${expectedSourceTag || '無'}`
      )
    }
  }
  if (
    htmlRow.cumulative !== jsonRow.cumulative.display_return_pct.toFixed(2) ||
    htmlRow.weekly !== jsonRow.weekly.display_return_pct.toFixed(2)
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

const exitedRows = data.exited_this_week == null ? [] : data.exited_this_week
if (!Array.isArray(exitedRows)) throw new Error('exited_this_week 必須是 array')
if (data.universe.exited_count != null && data.universe.exited_count !== exitedRows.length) {
  throw new Error(`universe.exited_count=${data.universe.exited_count}，但 exited_this_week=${exitedRows.length}`)
}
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
const emptyExitStates = (html.match(/class="se"/g) ?? []).length
const omitsEmptyExit = /data-empty-exit-policy="omit"/.test(html)
if (omitsEmptyExit) {
  if (emptyExitStates !== 0) throw new Error(`omit policy 不得出現 empty exit state，實際 ${emptyExitStates}`)
  if (exitedRows.length === 0 && /<section class="settled">/.test(html)) {
    throw new Error('沒有結算退出項目時，不得顯示結算退出區塊')
  }
} else if (emptyExitStates !== (exitedRows.length === 0 ? 1 : 0)) {
  throw new Error(`legacy empty exit state=${emptyExitStates}，應為 ${exitedRows.length === 0 ? 1 : 0}`)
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
const htmlDisclosureCorrections = [...html.matchAll(
  /<div class="correction" data-disclosure-correction="([^"]+)">([^<]*)<\/div>/g
)].map((match) => ({ event_id: decodeHtmlText(match[1]), text: decodeHtmlText(match[2]) }))
if (JSON.stringify(htmlDisclosureCorrections) !== JSON.stringify(expectedDisclosureCorrections)) {
  throw new Error(
    `揭露更正 JSON/HTML 不一致：JSON=${JSON.stringify(expectedDisclosureCorrections)}／` +
    `HTML=${JSON.stringify(htmlDisclosureCorrections)}`
  )
}

let dateLabelsChecked = 0
for (const match of html.matchAll(/(20\d{2}-\d{2}-\d{2})(?:\(([A-Za-z]{3})\)|（(星期[日一二三四五六])）)/g)) {
  dateLabelsChecked += 1
  const expected = match[2] ? cardDateLabel(match[1]) : dateLabel(match[1])
  if (match[0] !== expected) throw new Error(`星期錯誤：${match[0]}，應為 ${expected}`)
}
if (dateLabelsChecked === 0) throw new Error('HTML 沒有完整西元年＋星期標籤')
if (data.window.week_start_label !== dateLabel(data.window.week_start)) {
  throw new Error('JSON week_start_label 與日期重算不一致')
}
if (data.window.end_label !== dateLabel(data.window.end)) {
  throw new Error('JSON end_label 與日期重算不一致')
}
if (!csvText.includes(data.window.week_start)) throw new Error('CSV 缺週起點')
if (!html.includes(data.window.end_label) && !html.includes(cardDateLabel(data.window.end))) {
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
for (const [name, text] of [['HTML', html], ['CSV', csvText], ['JSON', jsonText]]) {
  if (forbidden.test(text)) throw new Error(`${name} 命中禁詞`)
}

const eventSummary = data.rows.flatMap((row) => row.weekly.events.map((event) => (
  `${row.code} ${row.name} ${event.date_label}${event.type_label} ` +
  `${event.cash_dividend_per_share.toFixed(2)} 元`
)))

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
      `\n  卡面數字正確，但涵蓋的交易日比一週少——出稿前確認這是不是你要的。`
  )
}

const suppressionNotice = correctionSuppressionNotice(correctionDisplay.suppressedCorrections)
if (suppressionNotice) console.log(suppressionNotice)
console.log(JSON.stringify({
  status: windowIsFull ? 'PASS' : 'PASS_PARTIAL_WINDOW',
  window_completeness: windowCompleteness,
  window_end: data.window?.end ?? null,
  window_expected_full_end: data.window?.expected_full_end ?? null,
  episode: episode.label,
  pinned_universe: `${pinnedVersion} (${pinnedCount}/${pinnedCount})`,
  live_universe: `${live.version} (${live.rows.length})`,
  live_drift_is_informational: universeDrifted,
  official_price_crosscheck: `${pinnedCount}/${pinnedCount} match`,
  json_csv_html_return_consistency: `${pinnedCount}/${pinnedCount}`,
  weekly_events: eventSummary,
  exited_this_week: exitedRows.map((row) => `${row.code} ${row.name} ${row.final_return_pct.toFixed(2)}%`),
  source_tags: data.rows.flatMap((row) => {
    if (row.source_memberships == null) return []
    const tag = sourceTag(row.source_memberships)
    return tag ? [`${row.code} ${tag}`] : []
  }),
  empty_exit_state: emptyExitStates === 1,
  empty_exit_policy: omitsEmptyExit ? 'omit' : 'legacy',
  disclosure_corrections: htmlDisclosureCorrections,
  suppressed_disclosure_corrections: correctionDisplay.suppressedCorrections.map((item) => item.event_id),
  forbidden_words: 0,
  complete_date_weekday_labels: `${dateLabelsChecked} PASS`,
}, null, 2))
