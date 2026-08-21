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
import { resolveRevealScanWindows } from './collect-reveal-scan.mjs'

const argv = process.argv.slice(2)
const ep = argv.find((a) => /^ep\d+$/.test(a))
const doWrite = argv.includes('--write')
if (!ep) { console.error('用法：node tools/collect-reveal-daily.mjs ep42 [--write]'); process.exit(2) }

const readJson = (rel) => {
  const p = path.join(podcastDir, rel)
  if (!fs.existsSync(p)) { console.error(`❌ 缺 ${rel}`); process.exit(1) }
  return JSON.parse(fs.readFileSync(p, 'utf8'))
}

const lock = readJson(`${ep}/definition-lock.json`)
const scan = readJson(`${ep}/reveal-scan-contract.json`)
const codes = (lock.scoring_population?.codes || []).map(String)
let windows
try {
  windows = resolveRevealScanWindows({ lock, scan })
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

const findTable = (body, keyword) =>
  (body?.tables || []).find((t) => String(t?.title || '').includes(keyword)) || null

async function twseDay(iso) {
  const url = `https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=${ymd(iso)}&type=ALLBUT0999&response=json`
  const { json } = await fetchOfficial(url, `mi_${ymd(iso)}`, { forceRefresh: true })
  const t = findTable(json, '每日收盤行情')
  if (!t) return null
  const iCode = colIndex(t.fields, '證券代號')
  const iOpen = colIndex(t.fields, '開盤價')
  const iClose = colIndex(t.fields, '收盤價')
  const out = {}
  for (const row of t.data || []) {
    const code = String(row[iCode]).trim()
    const close = num(row[iClose])
    if (close === null) continue
    out[code] = { open: num(row[iOpen]), close }
  }
  return out
}

async function tpexDay(iso) {
  const url = `https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes?date=${encodeURIComponent(slash(iso))}&response=json`
  const { json } = await fetchOfficial(url, `tpexq_${ymd(iso)}`, { forceRefresh: true })
  const t = findTable(json, '上櫃股票行情')
  if (!t) return null
  const iCode = colIndex(t.fields, '代號', '股票代號')
  const iOpen = colIndex(t.fields, '開盤')
  const iClose = colIndex(t.fields, '收盤')
  const out = {}
  for (const row of t.data || []) {
    const code = String(row[iCode]).trim()
    const close = num(row[iClose])
    if (close === null) continue
    out[code] = { open: num(row[iOpen]), close }
  }
  return out
}

// 交易日 = 官方當天真的有收盤行情。用日曆掃過去，抓得到就算一天。
const dayList = []
{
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

for (const iso of dayList) {
  let tw = null; let tp = null
  try { tw = await twseDay(iso) } catch (e) { errors.push(`TWSE ${iso}: ${e.message}`) }
  if (needTpex) { try { tp = await tpexDay(iso) } catch (e) { errors.push(`TPEx ${iso}: ${e.message}`) } }
  if (!tw && !tp) continue          // 非交易日（休市）
  perDay.push({ iso, tw: tw || {}, tp: tp || {} })
}

const series = {}
for (const code of codes) {
  const mk = marketOf.get(code)
  const rows = []
  for (const d of perDay) {
    const src = mk === '上櫃' ? d.tp : d.tw
    const q = src[code]
    if (q && Number.isFinite(q.close)) rows.push({ date: d.iso, open: q.open, close: q.close })
  }
  if (!rows.length) { errors.push(`${code}: 窗內抓不到任何收盤`); continue }
  series[code] = rows
  const obs = rows.filter((r) => r.date > baseDay)
  console.log(`  ${code} ${String(mk).padEnd(3)} 基準 ${rows[0].date} ＋ 觀察 ${obs.length} 天（${obs[0]?.date} → ${obs[obs.length - 1]?.date}）`)
}

// 官方交易日數＝觀察窗內真的開市的天數（個股停牌不縮小分母，契約 stage_a.denominator）
const officialDays = perDay.filter((d) => d.iso > baseDay).length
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
  series,
}

console.log(`\n${Object.keys(series).length}/${codes.length} 檔有日線 · 官方交易日數 ${officialDays}`)
if (errors.length) {
  console.error(`\n❌ ${errors.length} 項問題：`)
  errors.forEach((e) => console.error(`   ${e}`))
}
if (doWrite && Object.keys(series).length === codes.length && !errors.length) {
  fs.writeFileSync(path.join(podcastDir, ep, 'reveal-daily.json'), `${JSON.stringify(out, null, 2)}\n`)
  console.log(`寫出 ${ep}/reveal-daily.json`)
}
process.exit(errors.length ? 1 : 0)
