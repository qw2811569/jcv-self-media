// 前瞻修正：三個分母（TTM / run-rate / 2027情境）× 同一舊河道刻度（P25/P90）
// 目的：把「現價 vs 天花板 2.5x」拆成「分母會自己補的」與「要靠重估的」
import { readFileSync } from 'fs'
const requiredEnv = (name) => {
  const value = process.env[name]
  if (!value) throw new Error(`legacy fixture：需設 ${name}`)
  return value
}
const DATA = requiredEnv('WAFER_DATA_DIR')
const load = (f) => JSON.parse(readFileSync(`${DATA}/${f}`, 'utf8'))
const pct = (arr, p) => { const s = arr.filter((n) => Number.isFinite(n) && n > 0).sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) * p)] : null }

// DCF Base 營收路徑（build_models.mjs CFG Base g 前兩年）
const G = { 6488: [-0.06, 0.08], 5483: [0.02, 0.07], 3532: [0.14, 0.10], 6182: [0.09, 0.08] }
const NAMES = { 6488: '環球晶', 5483: '中美晶', 3532: '台勝科', 6182: '合晶' }
const A = JSON.parse(readFileSync(requiredEnv('WAFER_ANALYSIS_JSON'), 'utf8'))

const out = {}
for (const sid of ['6488', '5483', '3532', '6182']) {
  const prices = load(`${sid}_price.json`)
  const mrev = load(`${sid}_monthrev.json`)
  const price = prices.filter((r) => r.date <= '2026-07-17').at(-1).close
  const d = A.stocks[sid]
  const shares = d.shares_mm * 1e6

  const revByM = {}, prByM = {}
  for (const r of mrev) revByM[`${r.revenue_year}-${String(r.revenue_month).padStart(2, '0')}`] = r.revenue
  for (const r of prices) prByM[r.date.slice(0, 7)] = r.close
  const months = Object.keys(revByM).filter((k) => k >= '2022-08').sort()
  const mi = (k) => +k.slice(0, 4) * 12 + (+k.slice(5, 7) - 1)
  const proxies = []
  for (let i = 11; i < months.length; i += 1) {
    const win = months.slice(i - 11, i + 1)
    if (mi(win[11]) - mi(win[0]) !== 11) continue
    const vals = win.map((k) => Number(revByM[k]))
    if (vals.some((v) => !Number.isFinite(v))) continue
    const ttm = vals.reduce((s, v) => s + v, 0)
    const pr = Number(prByM[win[11]])
    if (Number.isFinite(pr) && ttm > 0) proxies.push(pr / ttm)
  }
  const p25 = pct(proxies, 0.25), p90 = pct(proxies, 0.90)

  // 三個分母（總營收，元）
  const last12 = months.slice(-12)
  const ttmRev = last12.map((k) => revByM[k]).reduce((s, v) => s + v, 0)
  const last3 = months.slice(-3)
  const runrate = last3.map((k) => revByM[k]).reduce((s, v) => s + v, 0) * 4
  const rev2025 = Math.round(A.stocks[sid].income_mm.Revenue['2025']) * 1e6
  const rev2027 = rev2025 * (1 + G[sid][0]) * (1 + G[sid][1])

  const row = { name: NAMES[sid], price, p25_mult: p25, p90_mult: p90 }
  for (const [tag, rev] of [['TTM', ttmRev], ['runrate', runrate], ['y2027', rev2027]]) {
    row[tag] = {
      rev_b: +(rev / 1e9).toFixed(1),
      地板P25: +(p25 * rev).toFixed(1),
      天花板P90: +(p90 * rev).toFixed(1),
      現價vs天: +(price / (p90 * rev)).toFixed(2),
    }
  }
  // 拆解：破表倍數 = 分母缺口 × 倍數重估
  row.拆解 = {
    總破表_TTM: row.TTM.現價vs天,
    分母修正_2027: +(rev2027 / ttmRev).toFixed(2),
    殘餘重估_2027尺: row.y2027.現價vs天,
  }
  out[sid] = row
}
console.log(JSON.stringify(out, null, 1))
