#!/usr/bin/env node

// EP45 第二段法人週向資料。
// 固定窗口：2026-08-05（星期三）至 2026-08-11（星期二）。
// 上市走 TWSE T86；上櫃走 TPEx dailyTrade。輸出只保留九檔所需列，避免把全市場原檔塞進 repo。

import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const outputPath = path.join(here, 'segment2-institutional-2026-08-11.json')
const dates = ['2026-08-05', '2026-08-06', '2026-08-07', '2026-08-10', '2026-08-11']
const listedCodes = ['3037', '3711', '8046', '3189', '3231', '6669', '2356', '2376']
const otcCodes = ['8086']
const toNumber = (value) => Number(String(value).replaceAll(',', ''))
const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'Asia/Taipei' })
const label = (date) => `${date}(${weekday.format(new Date(`${date}T12:00:00+08:00`))})`
const generatedAt = new Intl.DateTimeFormat('sv-SE', {
  dateStyle: 'short',
  timeStyle: 'medium',
  timeZone: 'Asia/Taipei',
}).format(new Date())

const rows = Object.fromEntries(
  [...listedCodes, ...otcCodes].map((code) => [code, { code, market: listedCodes.includes(code) ? 'TWSE' : 'TPEx', daily: [] }])
)

for (const date of dates) {
  const compact = date.replaceAll('-', '')
  const url = `https://www.twse.com.tw/rwd/zh/fund/T86?date=${compact}&selectType=ALLBUT0999&response=json`
  const response = await fetch(url)
  const json = await response.json()
  if (response.status !== 200 || json.stat !== 'OK' || !Array.isArray(json.data)) {
    throw new Error(`TWSE T86 ${label(date)} fetch failed: HTTP ${response.status}, stat=${json.stat}`)
  }
  const foreignIndex = json.fields.indexOf('外陸資買賣超股數(不含外資自營商)')
  const trustIndex = json.fields.indexOf('投信買賣超股數')
  if (foreignIndex < 0 || trustIndex < 0) throw new Error(`TWSE T86 ${label(date)} schema changed`)
  for (const code of listedCodes) {
    const source = json.data.find((entry) => entry[0] === code)
    if (!source) throw new Error(`TWSE T86 ${label(date)} missing ${code}`)
    rows[code].daily.push({
      date,
      date_label: label(date),
      foreign_shares: toNumber(source[foreignIndex]),
      trust_shares: toNumber(source[trustIndex]),
      source_url: url,
    })
  }
}

for (const date of dates) {
  const encoded = encodeURIComponent(date.replaceAll('-', '/'))
  const url = `https://www.tpex.org.tw/www/zh-tw/insti/dailyTrade?date=${encoded}&type=Daily&response=json`
  const response = await fetch(url, { headers: { Referer: 'https://www.tpex.org.tw/www/zh-tw/insti/dailyTrade' } })
  const json = await response.json()
  const table = json.tables?.[0]
  if (response.status !== 200 || !Array.isArray(table?.data)) {
    throw new Error(`TPEx dailyTrade ${label(date)} fetch failed: HTTP ${response.status}`)
  }
  // TPEx 欄群：2–4 外資(不含外資自營商)、5–7 外資自營商、8–10 外資合計、11–13 投信。
  // 本稿使用外資合計買賣超 index 10、投信買賣超 index 13。
  for (const code of otcCodes) {
    const source = table.data.find((entry) => entry[0] === code)
    if (!source || source.length < 14) throw new Error(`TPEx dailyTrade ${label(date)} missing ${code} or schema changed`)
    rows[code].daily.push({
      date,
      date_label: label(date),
      foreign_shares: toNumber(source[10]),
      trust_shares: toNumber(source[13]),
      source_url: url,
    })
  }
}

for (const row of Object.values(rows)) {
  if (row.daily.length !== dates.length) throw new Error(`${row.code} only has ${row.daily.length}/${dates.length} days`)
  row.foreign_shares = row.daily.reduce((sum, day) => sum + day.foreign_shares, 0)
  row.trust_shares = row.daily.reduce((sum, day) => sum + day.trust_shares, 0)
  row.foreign_lots = Number((row.foreign_shares / 1000).toFixed(3))
  row.trust_lots = Number((row.trust_shares / 1000).toFixed(3))
  row.foreign_all_five_days_same_direction = row.daily.every((day) => day.foreign_shares > 0)
    ? 'buy'
    : row.daily.every((day) => day.foreign_shares < 0)
      ? 'sell'
      : null
}

const output = {
  schema_version: 1,
  episode: 'EP45',
  generated_at_asia_taipei: generatedAt,
  window: {
    start: dates[0],
    start_label: label(dates[0]),
    end: dates.at(-1),
    end_label: label(dates.at(-1)),
    trading_days: dates.length,
  },
  units: { raw: 'shares', published: 'lots (shares / 1000)' },
  source_roles: {
    TWSE: 'T86 official daily institutional trading',
    TPEx: 'dailyTrade official daily institutional trading',
  },
  rows: Object.values(rows),
}

await writeFile(outputPath, `${JSON.stringify(output, null, 2)}\n`, 'utf8')
console.log(`wrote ${outputPath}`)
for (const row of output.rows) {
  console.log(`${row.code} foreign ${row.foreign_lots} lots, trust ${row.trust_lots} lots, five-day=${row.foreign_all_five_days_same_direction ?? 'mixed'}`)
}
