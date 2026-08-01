#!/usr/bin/env node
// build-corporate-action-ledger.mjs — 累積式公司行動帳本（解 TPEx 滾動視窗問題）
//
// 問題：`tpex_exright_prepost` 是「即將／剛除權息」的滾動視窗，只回溯約 4-6 週。
// MA20 回看 20 個交易日（約 4 週），加上取數當天的位置，單次抓取常常蓋不滿。
// 2026-07-26 實測：當天抓到的最早事件是 2026-07-15，但回看窗從 2026-06-26 起 —— 差 13 個交易日。
//
// 解法不是換來源（官方沒有等價的歷史 openapi），是**累積**：每次抓取都併進帳本，
// 覆蓋範圍隨時間長大。只要每週跑一次，滾動視窗彼此重疊，就永遠有 ≥4 週連續歷史。
//
// 覆蓋範圍的誠實計算：不是「帳本裡最早的事件日」（那只代表剛好有一檔在那天除息），
// 而是「所有抓取窗聯集後的最大連續區間」。中間如果斷過（例如三個月沒跑），
// 帳本會誠實回報那個洞，下游必須據此輸出 unknown。
//
// 用法：
//   node tools/build-corporate-action-ledger.mjs --seed <cache.json> [<cache.json> ...]
//   node tools/build-corporate-action-ledger.mjs --status
import fs from 'node:fs'
import path from 'node:path'

const podcastDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const LEDGER = path.join(podcastDir, 'data/tpex-corporate-actions.json')
const args = process.argv.slice(2)

const rocToIso = (s) => {
  const t = String(s ?? '').trim()
  if (!/^\d{7}$/.test(t)) return null
  const y = Number(t.slice(0, 3)) + 1911
  return `${y}-${t.slice(3, 5)}-${t.slice(5, 7)}`
}

const load = () =>
  fs.existsSync(LEDGER)
    ? JSON.parse(fs.readFileSync(LEDGER, 'utf8'))
    : {
        _purpose: 'TPEx 上櫃除權息累積帳本。單次 openapi 抓取只有滾動視窗，這裡累積成連續歷史。',
        _coverage_semantics:
          'windows 記錄每次抓取自身的事件日期範圍。covered_from/covered_to 是這些窗聯集後的最大連續區間；gaps 是斷掉的地方。下游用 covered_from 判斷回看窗有沒有被完整覆蓋，不可用 events 的最小日期（那只是剛好有股票在那天除息）。',
        windows: [],
        events: {},
      }

const save = (l) => fs.writeFileSync(LEDGER, `${JSON.stringify(l, null, 2)}\n`)

// 把每次抓取的事件日期範圍當一個窗；聯集後算最大連續區間與缺口
const computeCoverage = (windows) => {
  if (!windows.length) return { covered_from: null, covered_to: null, gaps: [] }
  const sorted = [...windows].sort((a, b) => a.from.localeCompare(b.from))
  const merged = [{ ...sorted[0] }]
  const gaps = []
  const dayAfter = (d) => {
    const x = new Date(`${d}T00:00:00Z`)
    x.setUTCDate(x.getUTCDate() + 1)
    return x.toISOString().slice(0, 10)
  }
  for (const w of sorted.slice(1)) {
    const last = merged[merged.length - 1]
    // 相鄰或重疊就合併；中間空一天以上就是缺口
    if (w.from <= dayAfter(last.to)) {
      if (w.to > last.to) last.to = w.to
    } else {
      gaps.push({ from: dayAfter(last.to), to: w.from })
      merged.push({ ...w })
    }
  }
  // 最大連續區間取「含最新資料」那一段：下游關心的是近期回看窗
  const latest = merged[merged.length - 1]
  return { covered_from: latest.from, covered_to: latest.to, gaps, segments: merged.length }
}

const ingest = (ledger, rows, sourceLabel) => {
  const days = []
  let added = 0
  for (const row of rows) {
    const iso = rocToIso(row.ExRrightsExDividendDate)
    if (!iso) continue
    days.push(iso)
    const sid = String(row.SecuritiesCompanyCode ?? '').trim()
    if (!sid) continue
    const cash = Number(row.CashDividend ?? 0) || 0
    const ratio = Number(row.StockDividendRatio ?? 0) || 0
    // 現金增資也會壓低參考價。原本只收現金股利與配股率，把純現增的列整個丟掉，
    // 實測漏掉進泰電子 3465（認購率 0.198／認購價 30）與典範 3372（0.342／16.8）。
    const subRatio = Number(row.SubscriptionRatioToNewSharesIssued ?? 0) || 0
    const subPrice = Number(row.SubscriptionPricePerShare ?? 0) || 0
    if (cash <= 0 && ratio <= 0 && subRatio <= 0) continue
    const list = (ledger.events[sid] ??= [])
    if (list.some((e) => e.date === iso)) continue
    list.push({ date: iso, cash, stock_ratio: ratio, sub_ratio: subRatio, sub_price: subPrice, kind: row.ExRrightsExDividend ?? '', source: sourceLabel })
    added += 1
  }
  if (!days.length) return { added, window: null }
  const window = { from: days.reduce((a, b) => (a < b ? a : b)), to: days.reduce((a, b) => (a > b ? a : b)), source: sourceLabel }
  if (!ledger.windows.some((w) => w.from === window.from && w.to === window.to)) ledger.windows.push(window)
  return { added, window }
}

if (args.includes('--status')) {
  const l = load()
  const cov = computeCoverage(l.windows)
  console.log('=== TPEx 公司行動累積帳本 ===\n')
  console.log(`抓取窗 ${l.windows.length} 個｜個股 ${Object.keys(l.events).length} 檔｜事件 ${Object.values(l.events).flat().length} 筆`)
  console.log(`連續覆蓋：${cov.covered_from} ~ ${cov.covered_to}（${cov.segments} 段）`)
  if (cov.gaps.length) {
    console.log('⚠ 缺口（這些期間沒有任何抓取覆蓋，回看窗跨到就必須輸出 unknown）：')
    for (const g of cov.gaps) console.log(`   ${g.from} ~ ${g.to}`)
  } else console.log('無缺口')
  process.exit(0)
}

const seedIdx = args.indexOf('--seed')
if (seedIdx === -1) {
  console.error('用法：node tools/build-corporate-action-ledger.mjs --seed <cache.json> [...]｜--status')
  process.exit(2)
}
const ledger = load()
let total = 0
for (const f of args.slice(seedIdx + 1)) {
  if (!fs.existsSync(f)) { console.error(`跳過（不存在）：${f}`); continue }
  const rows = JSON.parse(fs.readFileSync(f, 'utf8'))
  const { added, window } = ingest(ledger, rows, path.basename(path.dirname(f)))
  total += added
  console.log(`${f}：${rows.length} 列 → 新增 ${added} 筆｜窗 ${window ? `${window.from}~${window.to}` : '—'}`)
}
const cov = computeCoverage(ledger.windows)
Object.assign(ledger, { covered_from: cov.covered_from, covered_to: cov.covered_to, gaps: cov.gaps })
save(ledger)
console.log(`\n帳本：${Object.keys(ledger.events).length} 檔 / ${Object.values(ledger.events).flat().length} 筆，新增 ${total}`)
console.log(`連續覆蓋 ${cov.covered_from} ~ ${cov.covered_to}${cov.gaps.length ? `（${cov.gaps.length} 個缺口）` : '，無缺口'}`)
