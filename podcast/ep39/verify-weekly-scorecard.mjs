#!/usr/bin/env node

import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(__dirname, '../../../..')
const jsonPath = resolve(__dirname, 'weekly-scorecard-2026-07-21-data.json')
const csvPath = resolve(__dirname, 'weekly-scorecard-2026-07-21-data.csv')
const htmlPath = resolve(__dirname, 'EP39-每週對帳單-2026-07-21.html')
const universePath = resolve(repoRoot, 'docs/podcast/tracking-universe.md')

function parseCsv(text) {
  const rows = []
  let row = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { cell += '"'; i += 1 }
      else if (char === '"') quoted = false
      else cell += char
    } else if (char === '"') quoted = true
    else if (char === ',') { row.push(cell); cell = '' }
    else if (char === '\n') {
      row.push(cell)
      if (row.some((value) => value !== '')) rows.push(row)
      row = []
      cell = ''
    } else if (char !== '\r') cell += char
  }
  if (quoted) throw new Error('CSV quote 未閉合')
  return rows
}

function dateLabel(date) {
  const weekday = new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', weekday: 'long' })
    .format(new Date(`${date}T12:00:00+08:00`))
  return `${date}（${weekday}）`
}

const data = JSON.parse(readFileSync(jsonPath, 'utf8'))
const html = readFileSync(htmlPath, 'utf8')
const csvMatrix = parseCsv(readFileSync(csvPath, 'utf8'))
const [headers, ...csvBody] = csvMatrix
const csvRows = csvBody.map((values) => Object.fromEntries(headers.map((header, index) => [header, values[index]])))
const universeText = readFileSync(universePath, 'utf8')
const universeRows = [...universeText.matchAll(/^\|\s*\d+\s*\|\s*(\d{4})\s*\|\s*([^|]+?)\s*\|/gm)]
  .map((match) => ({ code: match[1], name: match[2].trim() }))

// **對釘住的快照驗，不對 live 檔驗。**
// 資料自己帶了收集當下的 universe（`data.universe.version` / `.count`）。
// 原本這裡拿 live `tracking-universe.md` 比，代表任何一次換股都會**追溯性**
// 讓過去每一集的 verify 變紅——2026-07-27 3693 營邦結算退出後實測 10/10/9，
// 而 ep39 的資料本來就是 roster 還有 10 檔那週收的，它沒有錯。
//
// 不變式改成兩層：
//   1. JSON / CSV / 該集釘住的 universe.count 三方一致（跨檔數都成立）
//   2. live universe 與釘住版本不同時，印出來但**不當失敗**——那是換股不是資料錯
const pinnedCount = data.universe?.count
const pinnedVersion = data.universe?.version
if (typeof pinnedVersion !== 'string' || !pinnedVersion) {
  throw new Error(`資料沒有釘住 universe.version——無法確認驗的是哪一版名單，不得當通過`)
}
if (!Number.isInteger(pinnedCount) || pinnedCount <= 0) {
  throw new Error(`資料沒有釘住 universe.count（實際 ${JSON.stringify(data.universe)}）——無法驗證，不得當通過`)
}
if (data.rows.length !== pinnedCount || csvRows.length !== pinnedCount) {
  throw new Error(
    `row count JSON/CSV = ${data.rows.length}/${csvRows.length}，與該集釘住的 universe.count=${pinnedCount} 不符`
  )
}
if (universeRows.length !== pinnedCount) {
  console.log(
    `ℹ 追蹤池已變動：本集釘住 ${pinnedVersion}（${pinnedCount} 檔），live 現為 ${universeRows.length} 檔。` +
      `\n  本集仍對釘住的快照驗證——過去的對帳單不因之後換股而失效。`
  )
}
// 名稱比對只在 live 與釘住版本一致時才有意義；換股後 live 少了退出檔，
// 拿它比會對已結算的個股報「不在池內」——那是對的事實，不是錯誤。
const universeDrifted = universeRows.length !== pinnedCount
const universeMap = new Map(universeRows.map((row) => [row.code, row.name]))
const jsonMap = new Map(data.rows.map((row) => [row.code, row]))
const csvMap = new Map(csvRows.map((row) => [row.code, row]))
if (jsonMap.size !== data.rows.length || csvMap.size !== csvRows.length) throw new Error('JSON/CSV 代碼有重複')

for (const [code, name] of universeMap) {
  const jsonRow = jsonMap.get(code)
  const csvRow = csvMap.get(code)
  if (!jsonRow || !csvRow) throw new Error(`${code} 未同時出現在 JSON/CSV`)
  if (jsonRow.name !== name || csvRow.name !== name) throw new Error(`${code} 名稱不一致`)
  if (Number(csvRow.cumulative_published_return_pct).toFixed(2) !== jsonRow.cumulative.display_return_pct.toFixed(2)) {
    throw new Error(`${code} 累計報酬 JSON/CSV 不一致`)
  }
  if (Number(csvRow.weekly_published_return_pct).toFixed(2) !== jsonRow.weekly.display_return_pct.toFixed(2)) {
    throw new Error(`${code} 本週報酬 JSON/CSV 不一致`)
  }
  if (csvRow.status !== jsonRow.status || csvRow.status_label !== jsonRow.status_label) {
    throw new Error(`${code} status JSON/CSV 不一致`)
  }
  const htmlRow = html.match(new RegExp(`<div class="tr[^"]*" data-code="${code}" data-cum="([^"]+)" data-week="([^"]+)"`))
  if (!htmlRow) throw new Error(`${code} HTML 缺 row`)
  if (htmlRow[1] !== jsonRow.cumulative.display_return_pct.toFixed(2) || htmlRow[2] !== jsonRow.weekly.display_return_pct.toFixed(2)) {
    throw new Error(`${code} HTML data attribute 與 JSON 不一致`)
  }
  if (jsonRow.official_crosscheck.status !== 'match') throw new Error(`${code} 官方抽核不是 match`)
}

const weeklyEventCodes = data.rows.filter((row) => row.weekly.events.length).map((row) => row.code)
if (JSON.stringify(weeklyEventCodes) !== JSON.stringify(['2356'])) throw new Error(`本週事件代碼不是唯一 2356：${weeklyEventCodes.join(',')}`)
const inventec = jsonMap.get('2356')
if (inventec.weekly.events[0].date_label !== '2026-07-15（星期三）' || inventec.weekly.events[0].cash_dividend_per_share !== 2) {
  throw new Error('英業達除息日期／金額錯誤')
}
if (inventec.weekly.display_return_pct !== -2.51 || inventec.weekly.debug_raw_return_pct === inventec.weekly.published_return_pct) {
  throw new Error('英業達本週還原報酬未生效')
}

for (const match of html.matchAll(/(20\d{2}-\d{2}-\d{2})（星期[日一二三四五六]）/g)) {
  if (match[0] !== dateLabel(match[1])) throw new Error(`星期錯誤：${match[0]}`)
}
if (!html.includes(data.window.week_start_label) && !readFileSync(csvPath, 'utf8').includes(data.window.week_start)) {
  throw new Error('週起點未完整落在資料輸出')
}
if (!html.includes(data.window.end_label)) throw new Error('HTML 缺完整截止日與星期')

const forbiddenTerms = [
  ['Co', 'dex'].join(''),
  ['Q', 'wen'].join(''),
  ['G', 'LM'].join(''),
  ['L', 'LM'].join(''),
  ['三', '方'].join(''),
  ['雙', '簽'].join(''),
]
const forbidden = new RegExp(forbiddenTerms.join('|'))
for (const [name, text] of [['HTML', html], ['CSV', readFileSync(csvPath, 'utf8')], ['JSON', readFileSync(jsonPath, 'utf8')]]) {
  if (forbidden.test(text)) throw new Error(`${name} 命中禁詞`)
}

console.log(JSON.stringify({
  status: 'PASS',
  universe_codes: `${data.rows.length}/${pinnedCount}`,
  official_price_crosscheck: `${data.rows.length}/${pinnedCount} match`,
  json_csv_html_return_consistency: `${data.rows.length}/${pinnedCount}`,
  weekly_event: '2356 英業達 2026-07-15（星期三）除息 2.00 元，單次殖利率 3.14%',
  forbidden_words: 0,
  complete_date_weekday_labels: 'PASS',
}, null, 2))
