#!/usr/bin/env node
// calibrate-flow-tolerance.mjs — 用真實交易日校準 BFI82U vs T86 的 gross-leg 容忍
//
// 為什麼需要校準（R29 三方定案 D-3）：
//   BFI82U 是 NTD 元的買進／賣出／差額總計；T86 是逐證券**股數**。
//   直接比是 type error（Qwen R28 的 ±3 億就是踩這個，數值上永遠不觸發＝等於沒有 gate）。
//   正解：用 MI_INDEX 逐檔 `成交金額 / 成交股數` 算 vwap，把 T86 股數換成元，
//   再比 **buy leg 與 sell leg 各自**——不拿近零的 net 算百分比
//   （2026-07-24 自營避險 −114.3 億在 net 裡被自行買賣抵銷，只有 gross leg 看得到）。
//
// 容忍值不能拍腦袋。Codex 用 5 日算出 max 18.8 億就提 20 億 floor，Qwen 指出
//   5 日不涵蓋季度事件。裁定取 **60 個交易日**（涵蓋 ≥3 次月結算、季底、除權息季、量能極端），
//   按 actor × leg 取 **P99 + 安全邊際**，不是取 max（max 會被單一離群日綁架）。
//
// 用法：
//   node tools/calibrate-flow-tolerance.mjs --days 60 [--end 2026-07-24]
//   node tools/calibrate-flow-tolerance.mjs --report      # 只讀既有校準結果
//
// 產出：data/flow-tolerance-calibration.json
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const podcastDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const OUT = path.join(podcastDir, 'data/flow-tolerance-calibration.json')
const arg = (n, d = null) => { const i = process.argv.indexOf(n); return i !== -1 ? process.argv[i + 1] : d }

if (process.argv.includes('--report')) {
  if (!fs.existsSync(OUT)) { console.error('還沒校準過'); process.exit(2) }
  const c = JSON.parse(fs.readFileSync(OUT, 'utf8'))
  console.log(`=== BFI82U vs T86 gross-leg 容忍校準 ===\n`)
  console.log(`樣本 ${c.sample_days} 個交易日（${c.window.from} ~ ${c.window.to}）`)
  console.log(`校準於 ${c.calibrated_at}\n`)
  for (const [k, v] of Object.entries(c.per_actor_leg)) {
    console.log(`${k}`)
    console.log(`   n=${v.n}｜中位 ${(v.p50 / 1e8).toFixed(2)} 億｜P99 ${(v.p99 / 1e8).toFixed(2)} 億｜max ${(v.max / 1e8).toFixed(2)} 億`)
    console.log(`   建議 floor（P99 × ${c.safety_margin}）＝ ${(v.floor / 1e8).toFixed(2)} 億`)
  }
  console.log(`\n全體建議 floor：${(c.recommended_floor_ntd / 1e8).toFixed(2)} 億元`)
  console.log(`公式：abs(BFI_leg − T86_VWAP_leg) <= max(floor, 1% × max(abs 兩邊))`)
  console.log(`\n${c._recalibration_policy}`)
  process.exit(0)
}

const days = Number(arg('--days', '60'))
const endDate = arg('--end', null)

// TWSE 三支表逐日抓。cache 在 .cache/ 下，重跑不重抓（歷史交易日的資料不會變）。
const py = `
import json,urllib.request,urllib.parse,os,sys,time
from datetime import date,timedelta
CACHE=os.path.join(${JSON.stringify(podcastDir)},'.cache','twse')
os.makedirs(CACHE,exist_ok=True)
def get(url,key):
    p=os.path.join(CACHE,key)
    if os.path.exists(p):
        try: return json.load(open(p))
        except Exception: pass
    req=urllib.request.Request(url,headers={'User-Agent':'Mozilla/5.0 (market-pack-calibration)'})
    try:
        d=json.load(urllib.request.urlopen(req,timeout=60))
    except Exception as e:
        return {'_error':str(e)[:120]}
    json.dump(d,open(p,'w'))
    time.sleep(1.2)   # 官方站禮貌間隔
    return d

end = date.fromisoformat(${JSON.stringify(endDate)}) if ${endDate ? 'True' : 'False'} else date(2026,7,24)
out=[]
probe=end
scanned=0
while len(out) < ${days} and scanned < ${days * 3}:
    scanned+=1
    ymd=probe.strftime('%Y%m%d')
    if probe.weekday() < 5:
        bfi=get(f'https://www.twse.com.tw/rwd/zh/fund/BFI82U?dayDate={ymd}&type=day&response=json',f'bfi_{ymd}.json')
        if bfi.get('stat')=='OK' and bfi.get('data'):
            t86=get(f'https://www.twse.com.tw/rwd/zh/fund/T86?date={ymd}&selectType=ALLBUT0999&response=json',f't86_{ymd}.json')
            mi=get(f'https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date={ymd}&type=ALL&response=json',f'mi_{ymd}.json')
            out.append({'date':probe.isoformat(),'bfi':bfi,'t86':t86,'mi':mi})
    probe -= timedelta(days=1)
print(json.dumps({'days':[{'date':d['date']} for d in out],'count':len(out)}))
json.dump(out,open(os.path.join(CACHE,'calib_raw.json'),'w'))
`

console.log(`抓取 ${days} 個交易日的 BFI82U／T86／MI_INDEX（有 cache 就不重抓）…`)
let meta
try {
  meta = JSON.parse(execFileSync('python3', ['-c', py], { encoding: 'utf8', timeout: 3_600_000, maxBuffer: 512 * 1024 * 1024 }))
} catch (e) {
  console.error('抓取失敗：', String(e.message).slice(0, 300))
  process.exit(1)
}
console.log(`取得 ${meta.count} 個交易日：${meta.days[meta.days.length - 1]?.date} ~ ${meta.days[0]?.date}\n`)

const raw = JSON.parse(fs.readFileSync(path.join(podcastDir, '.cache/twse/calib_raw.json'), 'utf8'))
const num = (s) => Number(String(s ?? '').replace(/[^0-9.-]/g, '')) || 0

// BFI82U actor 名稱 → 內部 actor id。官方名稱含全形括號與空白，寬鬆比對。
const ACTOR = [
  [/自營商.*自行/, 'dealer_proprietary'],
  [/自營商.*避險/, 'dealer_hedge'],
  [/投信/, 'investment_trust'],
  [/外資及陸資.*不含外資自營商|外資及陸資\(不含/, 'foreign_ex_dealer'],
  [/外資自營商/, 'foreign_dealer'],
]
const actorOf = (name) => (ACTOR.find(([re]) => re.test(String(name)))?.[1]) ?? null

const samples = {}
const skipped = []
for (const day of raw) {
  const bfiRows = day.bfi?.data ?? []
  const t86Rows = day.t86?.data ?? []
  const miTables = day.mi?.tables ?? []
  // MI_INDEX 每日收盤行情表：欄含 證券代號/證券名稱/成交股數/成交筆數/成交金額/…
  const quote = miTables.find((t) => Array.isArray(t.fields) && t.fields.includes('成交股數') && t.fields.includes('成交金額') && t.fields.includes('證券代號'))
  if (!bfiRows.length || !t86Rows.length || !quote) { skipped.push({ date: day.date, why: !quote ? '缺 MI_INDEX 每日收盤行情表' : '缺 BFI 或 T86' }); continue }
  const fi = (name) => quote.fields.indexOf(name)
  const iCode = fi('證券代號'), iShares = fi('成交股數'), iValue = fi('成交金額')
  const vwap = new Map()
  for (const r of quote.data) {
    const code = String(r[iCode]).trim()
    const sh = num(r[iShares]), val = num(r[iValue])
    if (sh > 0 && val > 0) vwap.set(code, val / sh)
  }

  // BFI：官方欄 = 單位名稱 / 買進金額 / 賣出金額 / 買賣差額
  const bfi = {}
  for (const r of bfiRows) {
    const a = actorOf(r[0])
    if (!a) continue
    bfi[a] = { buy: num(r[1]), sell: num(r[2]), net: num(r[3]) }
  }

  // T86 欄位用欄名定位（禁位置 fallback——EP36 就是位置取值出的事）
  const tf = day.t86?.fields ?? []
  const tIdx = (kw) => tf.findIndex((f) => String(f).replace(/\s/g, '').includes(kw))
  const iT86Code = tIdx('證券代號')
  const LEGS = {
    foreign_ex_dealer: [tIdx('外陸資買進股數(不含外資自營商)'), tIdx('外陸資賣出股數(不含外資自營商)')],
    foreign_dealer: [tIdx('外資自營商買進股數'), tIdx('外資自營商賣出股數')],
    investment_trust: [tIdx('投信買進股數'), tIdx('投信賣出股數')],
    dealer_proprietary: [tIdx('自營商買進股數(自行買賣)'), tIdx('自營商賣出股數(自行買賣)')],
    dealer_hedge: [tIdx('自營商買進股數(避險)'), tIdx('自營商賣出股數(避險)')],
  }
  const missingCols = Object.entries(LEGS).filter(([, [b, s]]) => b < 0 || s < 0).map(([a]) => a)
  if (iT86Code < 0 || missingCols.length) { skipped.push({ date: day.date, why: `T86 欄名找不到：${missingCols.join('、') || '證券代號'}` }); continue }

  const est = {}
  let noVwap = 0
  for (const r of day.t86.data ?? []) {
    const code = String(r[iT86Code]).trim()
    const v = vwap.get(code)
    if (v === undefined) { noVwap += 1; continue }
    for (const [a, [bi, si]] of Object.entries(LEGS)) {
      const e = (est[a] ??= { buy: 0, sell: 0 })
      e.buy += num(r[bi]) * v
      e.sell += num(r[si]) * v
    }
  }
  for (const [a, e] of Object.entries(est)) {
    const b = bfi[a]
    if (!b) continue
    for (const leg of ['buy', 'sell']) {
      const key = `${a}.${leg}`
      ;(samples[key] ??= []).push({ date: day.date, diff: Math.abs(b[leg] - e[leg]), bfi: b[leg], est: e[leg], no_vwap_rows: noVwap })
    }
  }
}

// n=60 時 floor(60×0.99)=59＝最後一筆，所以「P99」會恆等於 max，那不是分位數估計。
// 改用線性內插，並同時報 P95 與 max 讓人看得出估計品質。
const pct = (arr, p) => {
  const s = [...arr].sort((a, b) => a - b)
  if (!s.length) return 0
  const idx = (s.length - 1) * p
  const lo = Math.floor(idx), hi = Math.ceil(idx)
  return lo === hi ? s[lo] : s[lo] + (s[hi] - s[lo]) * (idx - lo)
}
const SAFETY = 1.5
const perActorLeg = {}
for (const [key, list] of Object.entries(samples)) {
  const diffs = list.map((x) => x.diff)
  const p95 = pct(diffs, 0.95)
  const p99 = pct(diffs, 0.99)
  const max = Math.max(...diffs)
  perActorLeg[key] = {
    n: diffs.length,
    p50: Math.round(pct(diffs, 0.5)),
    p95: Math.round(p95),
    p99: Math.round(p99),
    max: Math.round(max),
    // 用 max × 安全邊際當 floor：n=60 的尾端分位數估計不可靠，
    // 而這個 gate 的代價不對稱——誤擋只是多跑一次人工裁決，誤放是錯數字進口播。
    floor: Math.round(max * SAFETY),
    p99_equals_max: Math.abs(p99 - max) < 1,
    worst_day: list.reduce((a, b) => (b.diff > a.diff ? b : a), list[0])?.date ?? null,
  }
}
// **不取全域 max**：自營避險的差距比其他法人大兩個數量級
// （中位 19 億 vs 外資 2-5 億、投信 1 億、自營自行 0.1 億）。
// 用單一全域 floor 會被自營避險綁架，外資差 100 億照樣放行＝gate 變裝飾品。
const recommended = Math.max(0, ...Object.values(perActorLeg).map((v) => v.floor))

const result = {
  _purpose: 'BFI82U(元) vs T86(股數→VWAP 元化) 的 gross-leg 差異校準。容忍值來自實測分佈，不是拍腦袋。',
  _formula: 'abs(BFI_leg − T86_VWAP_leg) <= max(recommended_floor_ntd, 0.01 × max(abs(BFI_leg), abs(T86_VWAP_leg)))',
  _recalibration_policy: '重校準時機：每季一次；或任一交易日成交量 > 60 日均值 1.5 倍後；或官方改表結構後。（Qwen R29 保留意見）',
  calibrated_at: new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei', dateStyle: 'short', timeStyle: 'medium' }).format(new Date()),
  sample_days: raw.length - skipped.length,
  requested_days: days,
  window: { from: raw[raw.length - 1]?.date ?? null, to: raw[0]?.date ?? null },
  safety_margin: SAFETY,
  per_actor_leg: perActorLeg,
  // checker 必須用 per_actor_leg[key].floor，不是這個。保留它只為了報表可讀性。
  _global_floor_warning: '全域 floor 會被自營避險綁架（它的差距比其他法人大兩個數量級）。checker 一律用 per_actor_leg 的個別 floor。',
  recommended_floor_ntd: recommended,
  skipped_days: skipped,
}
fs.mkdirSync(path.dirname(OUT), { recursive: true })
fs.writeFileSync(OUT, `${JSON.stringify(result, null, 2)}\n`)

console.log('=== 校準結果 ===\n')
for (const [k, v] of Object.entries(perActorLeg)) {
  console.log(`${k.padEnd(28)} n=${String(v.n).padStart(3)}  中位 ${(v.p50 / 1e8).toFixed(2).padStart(7)}  P95 ${(v.p95 / 1e8).toFixed(2).padStart(7)}  max ${(v.max / 1e8).toFixed(2).padStart(7)} 億（${v.worst_day}）  → floor ${(v.floor / 1e8).toFixed(2)} 億`)
}
console.log(`\n樣本 ${result.sample_days} 個交易日｜每個 actor×leg 各自 floor（max × ${SAFETY}）`)
console.log(`⚠ 不要用單一全域 floor（最大者 ${(recommended / 1e8).toFixed(2)} 億）——那是自營避險的值，`)
console.log(`  套到外資身上等於放行 100 億級的錯誤。checker 用 per_actor_leg。`)
if (skipped.length) {
  console.log(`\n跳過 ${skipped.length} 天：`)
  for (const s of skipped.slice(0, 8)) console.log(`   ${s.date} — ${s.why}`)
}
console.log(`\n→ ${path.relative(podcastDir, OUT)}`)
