// 7 年 P/S proxy 河流：2021-22 缺貨潮帶 vs 2023-26 帶 vs 現價
import { readFileSync } from 'fs'
const requiredEnv = (name) => {
  const value = process.env[name]
  if (!value) throw new Error(`legacy fixture：需設 ${name}`)
  return value
}
const DATA = requiredEnv('WAFER_DATA_DIR')
const load = (f) => JSON.parse(readFileSync(`${DATA}/${f}`, 'utf8'))
const pct = (arr, p) => { const s = arr.filter((n) => Number.isFinite(n) && n > 0).sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) * p)] : null }
const NAMES = { 6488: '環球晶', 5483: '中美晶', 3532: '台勝科', 6182: '合晶' }
const mi = (k) => +k.slice(0, 4) * 12 + (+k.slice(5, 7) - 1)

const out = {}
for (const sid of ['6488', '5483', '3532', '6182']) {
  const prices = [...load(`${sid}_price_old.json`), ...load(`${sid}_price.json`)]
  const mrev = [...load(`${sid}_monthrev_old.json`), ...load(`${sid}_monthrev.json`)]
  const price = prices.filter((r) => r.date <= '2026-07-17').at(-1).close
  const revByM = {}, prByM = {}
  for (const r of mrev) revByM[`${r.revenue_year}-${String(r.revenue_month).padStart(2, '0')}`] = r.revenue
  for (const r of prices.sort((a, b) => a.date.localeCompare(b.date))) prByM[r.date.slice(0, 7)] = r.close
  const months = Object.keys(revByM).sort()
  const series = [] // {m, proxy}
  for (let i = 11; i < months.length; i += 1) {
    const win = months.slice(i - 11, i + 1)
    if (mi(win[11]) - mi(win[0]) !== 11) continue
    const vals = win.map((k) => Number(revByM[k]))
    if (vals.some((v) => !Number.isFinite(v))) continue
    const ttm = vals.reduce((s, v) => s + v, 0)
    const pr = Number(prByM[win[11]])
    if (Number.isFinite(pr) && ttm > 0) series.push({ m: win[11], proxy: pr / ttm, ttm })
  }
  const ttmNow = series.at(-1).ttm // 最新 12M 營收（以 2026-06 收）
  const cur = price / ttmNow
  const seg = (a, b) => series.filter((x) => x.m >= a && x.m <= b).map((x) => x.proxy)
  const boom = seg('2021-01', '2022-12')
  const down = seg('2023-01', '2026-06')
  const all = series.map((x) => x.proxy)
  const px = (mult) => mult * ttmNow
  out[sid] = {
    name: NAMES[sid], price,
    河流起точ: series[0].m, 點數: series.length,
    現在proxy_vs: {
      '21-22缺貨帶P50': +(cur / pct(boom, 0.5)).toFixed(2),
      '21-22缺貨帶P90': +(cur / pct(boom, 0.9)).toFixed(2),
      '21-22最高點': +(cur / Math.max(...boom)).toFixed(2),
      '7年最高點': +(cur / Math.max(...all)).toFixed(2),
    },
    換算價: {
      '21-22帶P50': Math.round(px(pct(boom, 0.5))),
      '21-22帶P90': Math.round(px(pct(boom, 0.9))),
      '21-22最高': Math.round(px(Math.max(...boom))),
      '7年最高': Math.round(px(Math.max(...all))),
      '23-26帶P90(舊表)': Math.round(px(pct(down, 0.9))),
    },
    '7年最高月': series.reduce((a, b) => (b.proxy > a.proxy ? b : a)).m,
  }
}
console.log(JSON.stringify(out, null, 1))
