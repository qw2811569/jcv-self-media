#!/usr/bin/env node
// 開獎窗內逐日 OHLC（②格 stage_a 紅天數 guard 的唯一輸入）。
//
// 為什麼需要：`reveal-scan-contract.json` 只有 close_start / close_end，沒有逐日。
// ②「已發動·追高別上」的 stage_a 要算窗內「對前日收漲天數」與「紅K天數」，兩者都要逐日 OHLC。
// 缺這份，`compute-verdicts.mjs` 對 ②格只能回 data_pending——契約 evaluation_order 第 0 步的
// 正確行為，但等於開獎開不完。
//
// ⚠ 2026-08-21 修兩件事（同一個根因：這份逐日是 invalidation 的唯一輸入，vintage 不能漂）：
//   1. cacheKey 原本寫成 `mi_${ymd}.json`，而 fetchOfficial 自己會接 `.json`，
//      於是這支寫的是 `mi_20260814.json.json`，跟 collect-market-pack／collect-sector-board 的
//      `mi_20260814.json` 是**兩套命名空間**（實查 .cache/official 有 28 份 `.json.json`）。
//      配上 market-fetch 的「日期型 key 永不過期」，兩套 cache 可以永久停在同一交易日的兩個版本。
//   2. 改用 forceRefresh：官方同一交易日盤後會修訂（market-fetch 檔頭自己講的），
//      而 invalidation 是 kill-switch，讀到未定稿版就是拿錯的價格判「論述有沒有失效」。
//      一集只跑一次、約 12 個請求，重抓的成本遠低於判錯一檔。
//
// 抓法：**逐日雙市場**（TWSE MI_INDEX ALLBUT0999 ＋ TPEx dailyQuotes），一天兩個請求
// 就拿到全市場，再挑母體那幾檔——比逐檔逐月省一個數量級，也跟 `scan_biaotai.py` 同源。
// 欄位一律**用欄名定位**（`market-fetch.mjs` 檔頭鐵則：EP36 事故就是 `row[2]` 位置取值）。
//
// 用法：
//   node tools/collect-reveal-daily.mjs ep42 [--write]

import fs from 'node:fs'
import path from 'node:path'
import { fetchOfficial, colIndex, num, podcastDir } from './lib/market-fetch.mjs'
import {
  parseTpexDay,
  parseTwseDay,
  resolveRevealScanWindows,
  validateRevealScanContract,
} from './collect-reveal-scan.mjs'
import { strictPositive } from './lib/strict-number.mjs'
import { validateRevealDailyContract } from './lib/reveal-daily-contract.mjs'

const argv = process.argv.slice(2)
const ep = argv.find((a) => /^ep\d+$/.test(a))
const doWrite = argv.includes('--write')
if (!ep) { console.error('用法：node tools/collect-reveal-daily.mjs ep42 [--write]'); process.exit(2) }

const readJson = (rel) => {
  const p = path.join(podcastDir, rel)
  if (!fs.existsSync(p)) { console.error(`❌ 缺 ${rel}`); process.exit(1) }
  return JSON.parse(fs.readFileSync(p, 'utf8'))
}

const atomicWriteJson = (file, value) => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const temporary = `${file}.tmp-${process.pid}`
  try {
    fs.writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 })
    fs.renameSync(temporary, file)
  } finally {
    if (fs.existsSync(temporary)) fs.unlinkSync(temporary)
  }
}

const lock = readJson(`${ep}/definition-lock.json`)
const scan = readJson(`${ep}/reveal-scan-contract.json`)
const codes = (lock.scoring_population?.codes || []).map(String)
const isV3 = Number(ep.slice(2)) >= 48
  || Boolean(lock.price_window)
  || scan?.meta?.contract_version === 'v3-typed-windows'
let windows
try {
  windows = resolveRevealScanWindows({ lock, scan })
  if (isV3) validateRevealScanContract(scan, lock, { podcastDir })
} catch (error) {
  console.error(`❌ reveal-scan 雙窗契約 BLOCK：${error.message}`)
  process.exit(1)
}
const baseDay = windows.priceWindow.start
const obsStart = windows.observationWindow.start
const obsEnd = windows.observationWindow.end

// stage_a 要算「對前日收漲」，第一個觀察日的前一個官方交易日就是計價基準日，
// 所以必須連它一起抓。新契約直接讀 typed price_window；歷史相容路徑也只從
// definition-lock 母體八列的一致 window 導出，register 物種排第 1 列不再能漂移基準日。

const marketOf = new Map(scan.rows.map((r) => [String(r.id), r.market]))
const ymd = (iso) => iso.replace(/-/g, '')
const slash = (iso) => iso.replace(/-/g, '/')
const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const dateLabel = (iso) => !iso ? '缺值' : `${iso}(${weekdays[new Date(`${iso}T00:00:00Z`).getUTCDay()]})`

const findTable = (body, keyword) =>
  (body?.tables || []).find((t) => String(t?.title || '').includes(keyword)) || null

async function twseDay(iso) {
  const url = `https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=${ymd(iso)}&type=ALLBUT0999&response=json`
  const { json, raw_sha256 } = await fetchOfficial(url, `mi_${ymd(iso)}`, { forceRefresh: true })
  const parsed = parseTwseDay(json, iso)
  if (parsed.status === 'CLOSED') return { status: 'CLOSED', quotes: {}, raw_sha256 }
  const t = findTable(json, '每日收盤行情')
  if (!t) throw new Error(`TWSE ${iso} COMPLETE 卻缺行情表`)
  const iCode = colIndex(t.fields, '證券代號')
  const iOpen = colIndex(t.fields, '開盤價')
  const iClose = colIndex(t.fields, '收盤價')
  const out = {}
  for (const row of t.data || []) {
    const code = String(row[iCode]).trim()
    if (!Object.hasOwn(parsed.quotes, code)) continue
    out[code] = { open: num(row[iOpen]), close: parsed.quotes[code].close }
  }
  return { status: 'COMPLETE', quotes: out, raw_sha256 }
}

async function tpexDay(iso) {
  const url = `https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes?date=${encodeURIComponent(slash(iso))}&response=json`
  const { json, raw_sha256 } = await fetchOfficial(url, `tpexq_${ymd(iso)}`, { forceRefresh: true })
  const parsed = parseTpexDay(json, iso)
  if (parsed.status === 'CLOSED') return { status: 'CLOSED', quotes: {}, raw_sha256 }
  const t = findTable(json, '上櫃股票行情')
  if (!t) throw new Error(`TPEx ${iso} COMPLETE 卻缺行情表`)
  const iCode = colIndex(t.fields, '代號', '股票代號')
  const iOpen = colIndex(t.fields, '開盤')
  const iClose = colIndex(t.fields, '收盤')
  const out = {}
  for (const row of t.data || []) {
    const code = String(row[iCode]).trim()
    if (!Object.hasOwn(parsed.quotes, code)) continue
    out[code] = { open: num(row[iOpen]), close: parsed.quotes[code].close }
  }
  return { status: 'COMPLETE', quotes: out, raw_sha256 }
}

// 交易日 = 官方當天真的有收盤行情。用日曆掃過去，抓得到就算一天。
const dayList = []
if (isV3) {
  dayList.push(...scan.meta.trading_calendar.observations
    .filter((row) => row.date >= baseDay && row.date <= obsEnd)
    .map((row) => row.date))
} else {
  const d = new Date(`${baseDay}T00:00:00Z`)
  const last = new Date(`${obsEnd}T00:00:00Z`)
  while (d <= last) {
    const iso = d.toISOString().slice(0, 10)
    const dow = d.getUTCDay()
    if (dow !== 0 && dow !== 6) dayList.push(iso)
    d.setUTCDate(d.getUTCDate() + 1)
  }
}

const needTpex = codes.some((c) => marketOf.get(c) === '上櫃')
const perDay = []
const errors = []
const calendarByDate = new Map((scan.meta?.trading_calendar?.observations ?? []).map((row) => [row.date, row]))

for (const iso of dayList) {
  let tw = null; let tp = null
  try { tw = await twseDay(iso) } catch (e) { errors.push(`TWSE ${iso}: ${e.message}`) }
  if (isV3 || needTpex) { try { tp = await tpexDay(iso) } catch (e) { errors.push(`TPEx ${iso}: ${e.message}`) } }
  if (!tw || ((isV3 || needTpex) && !tp)) continue
  if (isV3) {
    const pinned = calendarByDate.get(iso)
    if (!pinned) { errors.push(`${iso}: pinned calendar 缺列`); continue }
    if (tw.status !== tp.status || tw.status !== pinned.status) {
      errors.push(`${iso}: fresh status TWSE=${tw.status} TPEx=${tp.status} ≠ pinned ${pinned.status}`)
      continue
    }
    if (tw.raw_sha256 !== pinned.twse_source_sha256 || tp.raw_sha256 !== pinned.tpex_source_sha256) {
      errors.push(`${iso}: fresh raw SHA 與 reveal-scan pinned calendar 不一致；必須重跑 reveal-scan`)
      continue
    }
    if (pinned.status === 'CLOSED') continue
  } else {
    if (needTpex && tw.status !== tp.status) {
      errors.push(`${iso}: legacy 雙市場狀態分歧 TWSE=${tw.status} TPEx=${tp.status}`)
      continue
    }
    if (tw.status === 'CLOSED') continue
  }
  perDay.push({
    iso,
    tw: tw.quotes,
    tp: tp?.quotes ?? {},
    source_sha256: { twse: tw.raw_sha256, tpex: tp?.raw_sha256 ?? null },
  })
}

const series = {}
for (const code of codes) {
  const mk = marketOf.get(code)
  const rows = []
  for (const d of perDay) {
    const src = mk === '上櫃' ? d.tp : d.tw
    const q = src[code]
    if (!q) {
      if (isV3) errors.push(`${code} ${d.iso}: pinned COMPLETE session 缺官方行情`)
      continue
    }
    if (strictPositive(q.open) === null || strictPositive(q.close) === null) {
      errors.push(`${code} ${d.iso}: open/close 有 null／非正數`)
      continue
    }
    rows.push({ date: d.iso, open: q.open, close: q.close })
  }
  if (!rows.length) { errors.push(`${code}: 窗內抓不到任何收盤`); continue }
  if (isV3) {
    const expectedDates = [baseDay, ...windows.priceWindow.session_dates]
    if (JSON.stringify(rows.map((row) => row.date)) !== JSON.stringify(expectedDates)) {
      errors.push(`${code}: 日線日期與 pinned sessions 不一致`)
    }
  }
  series[code] = rows
  const obs = rows.filter((r) => r.date > baseDay)
  console.log(`  ${code} ${String(mk).padEnd(3)} 基準 ${dateLabel(rows[0].date)} ＋ 觀察 ${obs.length} 天（${dateLabel(obs[0]?.date)} → ${dateLabel(obs[obs.length - 1]?.date)}）`)
}

// 官方交易日數＝觀察窗內真的開市的天數（個股停牌不縮小分母，契約 stage_a.denominator）
const officialDays = isV3
  ? windows.observationWindow.session_dates.length
  : perDay.filter((d) => d.iso > baseDay).length
for (const [code, s] of Object.entries(series)) {
  const obs = s.filter((r) => r.date > baseDay).length
  if (obs < officialDays) console.log(`  ⚠ ${code} 只有 ${obs}/${officialDays} 個觀察日（停牌或缺價）— 分母不縮小`)
}

const out = {
  _purpose: '開獎窗內逐日 OHLC。②格 stage_a 紅天數 guard 的唯一輸入。',
  _denominator: `官方交易日數 ${officialDays}；個股停牌不縮小分母（contract stage_a.denominator）`,
  _series_note: 'series[code][0] 是報酬基準日（close_start），stage_a 只算它之後的交易日；留著是為了算第一個觀察日的「對前日收漲」。',
  episode: ep,
  base_day: baseDay,
  price_window: { start: baseDay, end: windows.priceWindow.end },
  observation_window: { start: obsStart, end: obsEnd },
  official_trading_days: officialDays,
  ...(isV3 ? {
    official_source_sha256: Object.fromEntries(perDay.map((day) => [day.iso, day.source_sha256])),
  } : {}),
  series,
}

try {
  validateRevealDailyContract({ lock, scan, daily: out, episodeArg: ep, podcastDir })
} catch (error) {
  errors.push(`stored contract validation: ${error.message}`)
}

console.log(`\n${Object.keys(series).length}/${codes.length} 檔有日線 · 官方交易日數 ${officialDays}`)
if (errors.length) {
  console.error(`\n❌ ${errors.length} 項問題：`)
  errors.forEach((e) => console.error(`   ${e}`))
}
if (doWrite && Object.keys(series).length === codes.length && !errors.length) {
  atomicWriteJson(path.join(podcastDir, ep, 'reveal-daily.json'), out)
  console.log(`寫出 ${ep}/reveal-daily.json`)
}
process.exit(errors.length ? 1 : 0)
