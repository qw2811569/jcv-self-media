// 估值三把尺 · 四檔天地板 — 直接用 podcast-valuation.mjs 引擎口徑（零漂移）
import { readFileSync } from 'fs'
import { pathToFileURL } from 'node:url'

const requiredEnv = (name) => {
  const value = process.env[name]
  if (!value) throw new Error(`legacy fixture：需設 ${name}`)
  return value
}

const engineUrl = pathToFileURL(requiredEnv('PODCAST_VALUATION_MJS')).href
const { classifyValuationMetric, computeBand, computePsProxy, percentileRank, robustLatest } =
  await import(engineUrl).catch((cause) => {
    throw new Error(`legacy fixture：載不到估值引擎 ${engineUrl}；請修正 PODCAST_VALUATION_MJS`, { cause })
  })

const DATA = requiredEnv('WAFER_DATA_DIR')
const load = (f) => JSON.parse(readFileSync(`${DATA}/${f}`, 'utf8'))

const pct = (arr, p) => { // 引擎 floor selector 語義（podcast-valuation.mjs:30-32）
  const s = arr.filter((n) => Number.isFinite(n) && n > 0).sort((a, b) => a - b)
  return s.length ? s[Math.floor((s.length - 1) * p)] : null
}

const NAMES = { 6488: '環球晶', 5483: '中美晶', 3532: '台勝科', 6182: '合晶' }
const out = {}
for (const sid of ['6488', '5483', '3532', '6182']) {
  const per3y = load(`${sid}_per3y.json`)
  const prices = load(`${sid}_price.json`)
  const mrev = load(`${sid}_monthrev.json`)
  const inc = load(`${sid}_income.json`)

  const price = prices.filter((r) => r.date <= '2026-07-17').at(-1).close
  const perHist = per3y.map((r) => r.PER)
  const pbrHist = per3y.map((r) => r.PBR)
  const perCur = robustLatest(perHist)
  const pbrCur = robustLatest(pbrHist)
  const epsHist = inc.filter((r) => r.type === 'EPS').sort((a, b) => a.date.localeCompare(b.date)).slice(-12).map((r) => r.value)

  const metric = classifyValuationMetric({ perCurrent: perCur, perHistory: perHist, epsHistory: epsHist, hasRevenue: true })

  // P/S proxy 需要 月營收 + 月末價（近 3 年）
  const revByM = {}, prByM = {}
  for (const r of mrev) {
    const k = `${r.revenue_year}-${String(r.revenue_month).padStart(2, '0')}`
    revByM[k] = r.revenue
  }
  for (const r of prices) {
    const k = r.date.slice(0, 7)
    prByM[k] = r.close // 逐日覆蓋 → 月末價
  }
  const months = Object.keys(revByM).filter((k) => k >= '2022-08').sort() // 首個完整 12M 窗落在 2023-07 → 36 點河流
  const ps = computePsProxy({ months, revenueByMonth: revByM, priceByMonth: prByM, currentPrice: price })

  // 天地：自身 3 年分布 p10（地）/ p90（天）；合理帶 p25-p75（引擎紅綠燈口徑）
  let hist, cur
  if (metric === 'PE') { hist = perHist; cur = perCur }
  else if (metric === 'PB') { hist = pbrHist; cur = pbrCur }
  else { // PS proxy：重建 proxies 序列（同 computePsProxy 語義）
    const sorted = months.slice().sort()
    const proxies = []
    const mi = (k) => +k.slice(0, 4) * 12 + (+k.slice(5, 7) - 1)
    for (let i = 11; i < sorted.length; i += 1) {
      const win = sorted.slice(i - 11, i + 1)
      if (mi(win[11]) - mi(win[0]) !== 11) continue
      const vals = win.map((k) => Number(revByM[k]))
      if (vals.some((v) => !Number.isFinite(v))) continue
      const ttm = vals.reduce((s, v) => s + v, 0)
      const pr = Number(prByM[win[11]])
      if (Number.isFinite(pr) && ttm > 0) proxies.push(pr / ttm)
    }
    hist = proxies; cur = ps.current
  }
  const band = { p10: pct(hist, 0.10), p25: pct(hist, 0.25), p75: pct(hist, 0.75), p90: pct(hist, 0.90) }
  const px = (m) => (m && cur ? computeBand({ price, currentMultiple: cur, lowMultiple: m, highMultiple: m }).low : null)
  out[sid] = {
    name: NAMES[sid], price, metric,
    perCur, pbrCur, psCur: ps.current,
    perPct: percentileRank(perCur, perHist), pbrPct: percentileRank(pbrCur, pbrHist), psPct: ps.percentile,
    curMult: cur, mult: band,
    地板: px(band.p10), 低標: px(band.p25), 高標: px(band.p75), 天花板: px(band.p90),
    epsTail: epsHist.slice(-6),
  }
}
console.log(JSON.stringify(out, null, 1))
