// EP58 weekly_taiwan_watch 卡面數字對照：只讀 sources/ 內已存的原始檔，逐項重算並比對卡面宣稱。
// 任一項不符即 exit 1；結果寫 sources/number-checks.json（含每項引用的 source sha256）。
// 用法：node ep58/每週台股大小事/verify-numbers.mjs（cwd = podcast/）
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const dir = path.dirname(fileURLToPath(import.meta.url))
const receipts = JSON.parse(fs.readFileSync(path.join(dir, 'sources/receipts.json'), 'utf8')).receipts
const rec = (id) => {
  const r = receipts.find((x) => x.source_id === id)
  if (!r || r.retrieval_status !== 'fetched') throw new Error(`${id} 未 fetched`)
  return r
}
const raw = (id) => fs.readFileSync(path.join(dir, rec(id).file), 'utf8')
const text = (id) => raw(id).replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/giu, ' ').replace(/<[^>]+>/gu, ' ')
  .replace(/&nbsp;/gu, ' ').replace(/&amp;/gu, '&').replace(/&rsquo;|&#8217;/gu, '’').replace(/\s+/gu, ' ')
const num = (s) => Number(String(s).replace(/,/gu, ''))
const checks = []
const check = (id, claim, sources, fn) => {
  let actual; let ok
  try { ({ actual, ok } = fn()) } catch (error) { actual = `ERROR ${error.message}`; ok = false }
  checks.push({ id, claim, sources: sources.map((s) => ({ source_id: s, sha256: rec(s).sha256 })), actual, ok })
}

// 1. 美國十年期公債殖利率（財政部官方 CSV × StockQ）
const ust = Object.fromEntries(raw('ust-par-yield-2026').trim().split('\n').slice(1).map((line) => {
  const cells = line.split(',')
  return [cells[0], num(cells[12])]
}))
const header = raw('ust-par-yield-2026').split('\n')[0].split(',')
check('ust10y-series', '十年期 2026-09-22 4.96%、09-23 5.11%、09-24 5.18%', ['ust-par-yield-2026', 'stockq-treasury'], () => {
  const col = header[12].replace(/"/gu, '')
  const sq = text('stockq-treasury')
  const pick = (d) => { const m = sq.match(new RegExp(`${d}((?:\\s+\\d+\\.\\d+){12})`, 'u')); return m ? num(m[1].trim().split(/\s+/u)[9]) : null }
  const actual = { column: col, treasury: { '09/22': ust['09/22/2026'], '09/23': ust['09/23/2026'], '09/24': ust['09/24/2026'] }, stockq: { '09/22': pick('2026/09/22'), '09/23': pick('2026/09/23'), '09/24': pick('2026/09/24') } }
  const ok = col === '10 Yr' && ust['09/22/2026'] === 4.96 && ust['09/23/2026'] === 5.11 && ust['09/24/2026'] === 5.18 &&
    actual.stockq['09/22'] === 4.96 && actual.stockq['09/23'] === 5.11 && actual.stockq['09/24'] === 5.18
  return { actual, ok }
})

// 2. 2026-09-24 上市外資與投信（TWSE BFI82U 現值 × 中央社首版報導）
check('twse-flow-20260924', '九月二十四日上市外資賣超超過三百億元、投信也賣超（卡面只寫「三百多億」）', ['twse-bfi82u-20260924', 'cna-institutional-20260924'], () => {
  const j = JSON.parse(raw('twse-bfi82u-20260924'))
  const row = (name) => num(j.data.find((r) => r[0].startsWith(name))[3]) / 1e8
  const foreign = row('外資及陸資'); const trust = row('投信')
  const cna = text('cna-institutional-20260924')
  const cf = num(cna.match(/外資及陸資賣超([\d.]+)億元/u)[1]); const ct = num(cna.match(/投信賣超([\d.]+)億元/u)[1])
  const actual = { twse_current: { date: j.date, foreign_yi: Number(foreign.toFixed(2)), trust_yi: Number(trust.toFixed(2)) }, cna_first_report: { foreign_yi: -cf, trust_yi: -ct }, note: 'TWSE 現值與 2026-09-24 18:30 首版不同（首版 −338.02／−114.09，見 ep58 market-pack.provisional.json）；卡面只用兩版都成立的「三百多億」' }
  const ok = j.date === '20260924' && foreign < -300 && foreign > -400 && -cf < -300 && -cf > -400 && trust < 0 && ct > 0
  return { actual, ok }
})

// 3. 2026-09-24 載板三家外資、投信同步買超（TWSE T86 × FinMind；Yahoo 前 20 名只涵蓋景碩）
check('abf-dual-buy-20260924', '九月二十四日欣興、南電、景碩外資與投信都是買超', ['twse-t86-20260924', 'finmind-inst-abf-20260924', 'yahoo-foreign-rank-20260924', 'yahoo-trust-rank-20260924'], () => {
  const j = JSON.parse(raw('twse-t86-20260924'))
  const fi = j.fields.indexOf('外陸資買賣超股數(不含外資自營商)'); const ti = j.fields.indexOf('投信買賣超股數')
  const fm = JSON.parse(raw('finmind-inst-abf-20260924')).rows
  const actual = {}
  let ok = j.date === '20260924'
  for (const [code, name] of [['3037', '欣興'], ['8046', '南電'], ['3189', '景碩']]) {
    const r = j.data.find((x) => x[0].trim() === code)
    const f = num(r[fi]); const t = num(r[ti])
    const fmRows = fm.find((x) => x.data_id === code).data
    const fmNet = (n) => fmRows.filter((x) => x.name === n).reduce((a, x) => a + x.buy - x.sell, 0)
    actual[`${code} ${name}`] = { t86_foreign_shares: f, t86_trust_shares: t, finmind_foreign: fmNet('Foreign_Investor'), finmind_trust: fmNet('Investment_Trust') }
    ok = ok && r[1].trim() === name && f > 0 && t > 0 && fmNet('Foreign_Investor') === f && fmNet('Investment_Trust') === t
  }
  const yf = text('yahoo-foreign-rank-20260924').match(/3189 景碩 ([\d,]+) ([\d,]+) ([\d,]+)/u)
  const yt = text('yahoo-trust-rank-20260924').match(/3189 景碩 ([\d,]+) ([\d,]+) ([\d,]+)/u)
  actual.yahoo_3189 = { foreign_net_lots: yf ? num(yf[3]) : null, trust_net_lots: yt ? num(yt[3]) : null, note: 'Yahoo 首版景碩外資淨買 5,954 張、T86 現值 6,834 張；方向一致，卡面不印張數' }
  ok = ok && yf && num(yf[3]) > 0 && yt && num(yt[3]) > 0
  return { actual, ok }
})

// 4. BEA 七月 PCE 基準與 9/30 公布時間
check('pce-july-baseline', '七月整體 PCE 年增 3.7%、核心 3.3%，兩者月增都是 0.2%；九月三十日 8:30 EDT 公布八月並同日啟動年度修正', ['bea-pio-july-2026', 'bea-schedule-full', 'te-core-pce'], () => {
  const b = text('bea-pio-july-2026'); const s = text('bea-schedule-full'); const te = text('te-core-pce')
  const actual = {
    mom_headline: b.match(/PCE price index for July increased ([\d.]+) percent/u)?.[1],
    mom_core: b.match(/Excluding food and energy, the PCE price index also increased ([\d.]+) percent/u)?.[1],
    yoy_headline: b.match(/From the same month one year ago, the PCE price index for July increased ([\d.]+) percent/u)?.[1],
    yoy_core: b.match(/the PCE price index increased ([\d.]+) percent from one year ago/u)?.[1],
    next_release: b.match(/Next release: (September 30, 2026, at 8:30 a\.m\. EDT)/u)?.[1],
    annual_update_same_day: /will begin on the same day for the first time: September 30, 2026/u.test(b),
    schedule_row: /September 30 8:30 AM N ews Personal Income and Outlays, August 2026|September 30 8:30 AM\s*N?\s*ews Personal Income and Outlays, August 2026/u.test(s) || /September 30 8:30 AM[^]{0,40}Personal Income and Outlays, August 2026/u.test(s),
    te_core_jul: te.match(/2026-08-26 12:30 PM Core PCE Price Index YoY Jul ([\d.]+)%/u)?.[1],
    te_next: /2026-09-30 12:30 PM Core PCE Price Index YoY Aug/u.test(te),
  }
  const ok = actual.mom_headline === '0.2' && actual.mom_core === '0.2' && actual.yoy_headline === '3.7' && actual.yoy_core === '3.3' &&
    actual.next_release && actual.annual_update_same_day && actual.schedule_row && actual.te_core_jul === '3.3' && actual.te_next
  return { actual, ok }
})

// 4b. 聯準會 2% 通膨目標以 PCE 物價衡量（Fed 官方 FAQ × TE）
check('fed-target-pce', '聯準會的 2% 長期通膨目標以 PCE 物價年增率衡量', ['fed-faq-2pct-pce', 'te-core-pce'], () => {
  const f = text('fed-faq-2pct-pce'); const te = text('te-core-pce')
  const actual = { fed: /inflation of 2 percent over the longer run, as measured by the annual change in the price index for personal consumption expenditures/u.test(f), te: /The core PCE is the Fed.s preferred inflation measure/u.test(te) }
  return { actual, ok: actual.fed && actual.te }
})

// 5. ISM 八月基準與十月一日公布日
check('ism-aug-baseline', '八月 ISM 製造業 PMI 54.6、新訂單 53.7、物價 71.1；十月一日（第一個營業日）10:00 ET 公布九月', ['ism-manufacturing-aug-2026', 'ism-calendar-2026', 'te-ism-manufacturing'], () => {
  const a = text('ism-manufacturing-aug-2026'); const c = text('ism-calendar-2026'); const te = text('te-ism-manufacturing')
  const actual = {
    pmi: a.match(/registered ([\d.]+) percent in August/u)?.[1],
    new_orders: a.match(/New Orders Index[^.]*?registering ([\d.]+) percent/u)?.[1],
    prices: a.match(/Prices Index[^.]*?registering ([\d.]+) percent/u)?.[1],
    october_row: c.match(/October 2026 (\d+) (\d+)/u)?.slice(1),
    release_rule: /released on the first business day of the month at 10:00/u.test(c),
    te_aug: te.match(/2026-09-01 02:00 PM ISM Manufacturing PMI Aug ([\d.]+)/u)?.[1],
    te_next_utc: /2026-10-01 02:00 PM ISM Manufacturing PMI Sep/u.test(te),
  }
  const ok = actual.pmi === '54.6' && actual.new_orders === '53.7' && actual.prices === '71.1' && actual.october_row?.[0] === '1' && actual.release_rule && actual.te_aug === '54.6' && actual.te_next_utc
  return { actual, ok }
})

// 6. 標普全球九月快報綜合 PMI（兩家獨立新聞；S&P Global 不在官方 authority registry）
check('sp-flash-composite-sep', '九月二十三日標普全球快報綜合 PMI 從 56 升到 58.4', ['kitco-flash-pmi-20260923', 'fxstreet-flash-pmi-20260923'], () => {
  const k = text('kitco-flash-pmi-20260923'); const f = text('fxstreet-flash-pmi-20260923')
  const actual = { kitco: /rose to 58\.4 in September, up from August’s reading of 56/u.test(k), fxstreet: /ticked up to 58\.4 from 56\.0 in August/u.test(f) }
  return { actual, ok: actual.kitco && actual.fxstreet }
})

// 7. BLS 九月就業報告公布時間
check('bls-sep-jobs-date', '九月就業報告 2026-10-02 08:30 ET 公布（台灣 20:30）', ['bls-empsit-schedule', 'te-nonfarm-payrolls'], () => {
  const b = text('bls-empsit-schedule'); const te = text('te-nonfarm-payrolls')
  const actual = { bls_row: /September 2026 Oct\. 02, 2026 08:30 AM/u.test(b), te_utc: /2026-10-02 12:30 PM Non Farm Payrolls Sep/u.test(te) }
  return { actual, ok: actual.bls_row && actual.te_utc }
})

// 8. TWSE 休市與復市
check('twse-holidays', '2026-09-25(Fri)、2026-09-28(Mon) 休市；9/29 不在休市表；10/05 不在休市表', ['twse-holiday-2026', 'ctee-holiday-20260917'], () => {
  const t = text('twse-holiday-2026'); const c = text('ctee-holiday-20260917')
  const actual = { d0925: /2026-09-25 中秋節/u.test(t), d0928: /2026-09-28 孔子誕辰紀念日\/ 教師節/u.test(t), d0929_closed: /2026-09-29/u.test(t), d1005_closed: /2026-10-05/u.test(t), ctee: /共將休市四天/u.test(c) }
  return { actual, ok: actual.d0925 && actual.d0928 && !actual.d0929_closed && !actual.d1005_closed && actual.ctee }
})

// 9. 日期星期（程式算，不手寫）
check('weekday-labels', '9/24 Thu、9/25 Fri、9/28 Mon、9/29 Tue、9/30 Wed、10/1 Thu、10/2 Fri、10/5 Mon', [], () => {
  const wd = (d) => new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Taipei', weekday: 'short' }).format(new Date(`${d}T12:00:00+08:00`))
  const want = { '2026-09-24': 'Thu', '2026-09-25': 'Fri', '2026-09-28': 'Mon', '2026-09-29': 'Tue', '2026-09-30': 'Wed', '2026-10-01': 'Thu', '2026-10-02': 'Fri', '2026-10-05': 'Mon' }
  const actual = Object.fromEntries(Object.keys(want).map((d) => [d, wd(d)]))
  return { actual, ok: Object.entries(want).every(([d, w]) => actual[d] === w) }
})

// 10. 美東 → 台灣時間換算
check('et-to-taipei', '9/30 08:30 EDT＝20:30、10/01 10:00 EDT＝22:00、10/02 08:30 EDT＝20:30（台灣）', [], () => {
  const tp = (iso) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso))
  const actual = { pce: tp('2026-09-30T08:30:00-04:00'), ism: tp('2026-10-01T10:00:00-04:00'), jobs: tp('2026-10-02T08:30:00-04:00') }
  return { actual, ok: actual.pce === '30/09/2026, 20:30' && actual.ism === '01/10/2026, 22:00' && actual.jobs === '02/10/2026, 20:30' }
})

fs.writeFileSync(path.join(dir, 'sources/number-checks.json'), `${JSON.stringify({ schema_version: 'ep58-weekly-watch-number-checks/v1', checked_at: new Date().toISOString(), checks }, null, 2)}\n`)
for (const c of checks) console.log(`${c.ok ? 'PASS' : 'FAIL'} ${c.id}｜${c.claim}`)
const failed = checks.filter((c) => !c.ok)
console.log(failed.length ? `NUMBER CHECK FAIL: ${failed.length}/${checks.length}` : `NUMBER CHECK PASS: ${checks.length}/${checks.length}`)
process.exit(failed.length ? 1 : 0)
