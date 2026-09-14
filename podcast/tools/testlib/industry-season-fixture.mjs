// 25 週課表的測試 fixture。這裡刻意**重寫**一次 roadmap 一覽表列與週次標題的格式，
// 沒有 import production 的 expectedTableRow／expectedHeading：
// 若 fixture 直接用待測物的格式化函式，roadmap echo 就會永遠相符，那道 gate 在測試裡等於不存在。
// 格式改了要兩邊一起改，這是刻意的成本。
import fs from 'node:fs'
import path from 'node:path'

export const SEASON_FIRST_AIR_DATE = '2026-09-09'
export const SEASON_WEEKS = 25
const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export function stampDate(value) {
  const parsed = new Date(`${value}T00:00:00Z`)
  return `${value}(${WEEKDAY_LABELS[parsed.getUTCDay()]})`
}

export function seasonAirDate(weekNumber) {
  const first = new Date(`${SEASON_FIRST_AIR_DATE}T00:00:00Z`)
  return new Date(first.getTime() + (weekNumber - 1) * 7 * 86_400_000).toISOString().slice(0, 10)
}

// 預設 25 週都是沒有 chain 檔的 practicum：估值範圍空、缺口寫清楚，本身就是合法課表。
// 測試只覆寫真正要驗的那幾格，其餘維持「合法但無關」。
export function seasonWeeks(overridesByWeek = {}) {
  return Array.from({ length: SEASON_WEEKS }, (_, index) => {
    const week = index + 1
    return {
      week,
      air_date: seasonAirDate(week),
      episode: null,
      chain_id: null,
      topic_id: `topic-${String(week).padStart(2, '0')}`,
      topic_label: `題目${String(week).padStart(2, '0')}`,
      subtitle: `子題${String(week).padStart(2, '0')}`,
      purpose: 'practicum',
      revisit_of: null,
      material_status: '教學底稿完整',
      valuation_focus: null,
      valuation_scope: [],
      valuation_gap: '本 fixture 這一週不接估值資料。',
      ...(overridesByWeek[week] ?? {}),
    }
  })
}

function tableRow(week) {
  const dateCell = week.episode
    ? `${stampDate(week.air_date)} · **${week.episode.toUpperCase()}**`
    : stampDate(week.air_date)
  return `| W${String(week.week).padStart(2, '0')} | ${dateCell} | ${week.topic_label} | ${week.subtitle} | ${week.material_status} |`
}

function heading(week) {
  const suffix = week.episode ? ` · **${week.episode.toUpperCase()}**` : ''
  return `### W${String(week.week).padStart(2, '0')} · ${stampDate(week.air_date)}${suffix} ｜ ${week.topic_label}：${week.subtitle}`
}

export function roadmapMarkdown(weeks) {
  return [
    '# 產業地圖課綱 fixture',
    '',
    '## 25 週一覽',
    '',
    '| 週次 | 日期 | 題目 | 子題 | 材料狀態 |',
    '| --- | --- | --- | --- | --- |',
    ...weeks.map(tableRow),
    '',
    '## 各週詳解',
    '',
    ...weeks.flatMap((week) => [heading(week), '', `${week.topic_label} 的教學底稿。`, '']),
  ].join('\n')
}

export const DEFAULT_VALUATION_COMPANIES = [
  { ticker: '2317', name: '鴻海', chains: ['ai-server'], status: 'ready', pending_reason: null, metrics: { PE: { status: 'ready' }, PB: { status: 'ready' }, PS: { status: 'ready' } } },
  { ticker: '6669', name: '緯穎', chains: ['ai-server'], status: 'corporate-action-basis-unverified', pending_reason: '減資基準待查', metrics: {} },
  { ticker: '3081', name: '聯亞', chains: ['optical-interconnect'], status: 'ready', pending_reason: null, metrics: { PE: { status: 'ready' }, PB: { status: 'ready' }, PS: { status: 'ready' } } },
]

export function writeSeason(root, { weeks = seasonWeeks(), companies = DEFAULT_VALUATION_COMPANIES } = {}) {
  const writeJson = (relative, value) => {
    const file = path.join(root, relative)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`)
  }
  writeJson('產業地圖/data/valuation.json', { schema_version: 1, as_of: '2026-09-07', companies })
  writeJson('data/industry-map-curriculum.json', {
    schema_version: 'industry-map-curriculum/v1',
    series_id: 'industry-map-s1',
    season_label: 'fixture 25 週',
    roadmap_path: 'industry-map-roadmap.md',
    valuation_path: '產業地圖/data/valuation.json',
    weeks,
  })
  fs.writeFileSync(path.join(root, 'industry-map-roadmap.md'), `${roadmapMarkdown(weeks)}\n`)
  return weeks
}
