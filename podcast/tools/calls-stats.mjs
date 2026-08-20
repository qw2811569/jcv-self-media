#!/usr/bin/env node
// calls-stats.mjs — 點名命中率統計（月度／逐集／累計），輸出可貼 Notion 的 markdown
//
// 單一真相：直接掃 ep*/scoring-population.json（開獎判決的 source of truth）。
// 刻意不另存 ledger 檔——多一份可獨立編輯的紀錄就是多一份真相（R15 Qwen 反駁成立）。
//
// 用法：
//   node tools/calls-stats.mjs                 # 月度＋逐集＋累計
//   node tools/calls-stats.mjs --month 2026-07 # 只看某月
//   node tools/calls-stats.mjs --md            # 純 markdown（貼 Notion）
//
// 命中率分母紀律（防灌水）：
//   分母＝已判定（大中＋中＋失準）；平手不進分母也不算命中，另列平手率。（2026-07-31 前的卡記「未定」，統計時等義收進平手）
//   平手超過 4 週未 resolve → 自動計入失準（防止無限稀釋分母·R15 C）；
//   但只針對 case_status=open；closed 的平手是終局判決，不隨時間改寫。
import fs from 'node:fs'
import path from 'node:path'

const podcastDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const args = process.argv.slice(2)
const mdOnly = args.includes('--md')
const monthFilter = (() => {
  const i = args.indexOf('--month')
  if (i !== -1 && args[i + 1]) return args[i + 1]
  return args.find((a) => /^\d{4}-\d{2}$/.test(a)) ?? null
})()
const STALE_WEEKS = 4

const rows = []
for (const dir of fs.readdirSync(podcastDir).filter((d) => /^ep\d+$/.test(d)).sort()) {
  const p = path.join(podcastDir, dir, 'scoring-population.json')
  if (!fs.existsSync(p)) continue
  const pop = JSON.parse(fs.readFileSync(p, 'utf8'))
  const revealEp = pop.episode ?? dir.toUpperCase()
  const revealDate = pop.reveal_date ?? null
  const callEp = pop.call_episode ?? null
  for (const item of pop.items ?? []) {
    const raw = String(item.stock ?? '')
    rows.push({
      reveal_ep: revealEp,
      reveal_date: revealDate,
      call_ep: callEp,
      code: (raw.match(/\d{4,6}[A-Z]?/) ?? [null])[0],
      name: raw.replace(/\s*\d{4,6}[A-Z]?\s*/g, '').trim(),
      verdict: item.verdict ?? null,
      excess_pp: item.excess_pp ?? null,
      note: item.note ?? null,
      case_status: item.case_status ?? null,
      resolve_by: item.resolve_by ?? null,
      pending_reason: item.pending_reason ?? null,
    })
  }
}

const filtered = monthFilter ? rows.filter((r) => String(r.reveal_date).startsWith(monthFilter)) : rows

// **在組表之前就驗**，不是印完才 exit。
// 第一版把檢查放在 `console.log(out.join('\n'))` 之後：exit code 是 1 沒錯，
// 但 stdout 已經吐出一份長得完全正常的 Markdown 報表——
// `node tools/calls-stats.mjs > report.md` 會留下一份可以直接貼進 Notion 的錯表。
// 非零退出擋不住已經寫出去的檔案（Codex Round 2 實跑：EXIT 1，stdout 仍有累計 67.9%）。
{
  const VERDICT_WORDS = ['大中', '中', '失準', '平手']
  // 這裡刻意重寫一次 legacy alias 而不呼叫下面的 `norm`：
  // `norm` 宣告在這一段之後，直接用會撞 TDZ（實跑過，ReferenceError）。
  const normHere = (v) => (v === '未定' ? '平手' : v)
  const bad = filtered.filter((r) => !VERDICT_WORDS.includes(normHere(r.verdict)))
  if (bad.length) {
    console.error(`❌ ${bad.length} 筆 verdict 不在四詞（大中／中／失準／平手）內：`)
    for (const r of bad) console.error(`   ${r.reveal_ep ?? '?'} ${r.code ?? '?'} ${r.name ?? ''}：verdict=${JSON.stringify(r.verdict)}`)
    console.error('   這些列不進四詞計數，但「點名」欄照算——命中率的分子分母會對不起來。')
    console.error('   先把 verdict 補成四詞之一（或把該列移出計分母體），再產這份報表。')
    console.error('   （本工具在組表之前就停，stdout 不會留下一份看起來正常的錯表。）')
    process.exit(1)
  }
}
if (!filtered.length) {
  console.error(monthFilter ? `找不到 ${monthFilter} 的開獎資料` : '找不到任何 ep*/scoring-population.json')
  process.exit(2)
}

// 2026-07-31 起第四詞由「未定」改「平手」。歷史卡已公開、不追改，
// 統計層把「未定」當 legacy alias 收進「平手」，否則月報表會從中間斷掉。
const norm = (v) => (v === '未定' ? '平手' : v)

// 2026-07-31 用戶裁定「判平手不用續案」：平手是終局判決，不掛著、不逾期、不自動改記失準。
// 舊版的 STALE_WEEKS 老化邏輯與 --as-of 時鐘一併廢除——沒有掛著的平手，就沒有逾期可言。
// 平手仍然不進分母、不算命中（那條沒變），另列平手率。
const asOfArg = (() => {
  const i = args.indexOf('--as-of')
  return i !== -1 && args[i + 1] ? args[i + 1] : null
})()
const asOf =
  asOfArg ??
  process.env.STATS_TODAY ??
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(new Date())
const stale = []

// 不認識的 verdict **不得靜默丟掉**。舊版 `if (v in t) t[v] += 1` 會把
// 缺欄／null／`data_pending`／尾隨空白的「中 」直接扔掉，而 `total: list.length` 照計全部——
// 分子縮了、分母也縮了，但兩邊縮的量不一樣，表上「點名 8」與「0+3+4+0=7」就對不起來，零警告。
// 實測：把 ep44 一筆「失準」改成 data_pending，EP44 命中率 37.5%→42.9%；
// 改成把一筆「中」丟掉則是 37.5%→28.6%。方向取決於丟到誰，但兩邊都是在說謊。
const unknownVerdicts = []
function tally(list) {
  const t = { 大中: 0, 中: 0, 失準: 0, 平手: 0 }
  let unknown = 0
  for (const r of list) {
    const v = norm(r.verdict)
    if (v in t) { t[v] += 1; continue }
    unknown += 1
    unknownVerdicts.push(`${r.reveal_ep ?? '?'} ${r.code ?? '?'} ${r.name ?? ''}：verdict=${JSON.stringify(r.verdict)}`)
  }
  if (t.大中 + t.中 + t.失準 + t.平手 + unknown !== list.length) {
    throw new Error(`tally 對不起來：四詞 ${t.大中 + t.中 + t.失準 + t.平手} ＋ unknown ${unknown} ≠ ${list.length}`)
  }
  const decided = t.大中 + t.中 + t.失準
  const hit = t.大中 + t.中
  return {
    ...t,
    total: list.length,
    decided,
    hit,
    hitRate: decided ? (hit * 100) / decided : null,
    bigRate: decided ? (t.大中 * 100) / decided : null,
    tbdRate: list.length ? (t.平手 * 100) / list.length : null,
    unknown,
  }
}
const pct = (v) => (v === null ? '—' : `${v.toFixed(1)}%`)

const byMonth = new Map()
for (const r of filtered) {
  const m = String(r.reveal_date).slice(0, 7)
  if (!byMonth.has(m)) byMonth.set(m, [])
  byMonth.get(m).push(r)
}
const byEp = new Map()
for (const r of filtered) {
  if (!byEp.has(r.reveal_ep)) byEp.set(r.reveal_ep, [])
  byEp.get(r.reveal_ep).push(r)
}

const out = []
out.push('# 韭菜之聲 · 點名命中率')
out.push('')
out.push('> 分母＝已判定（大中＋中＋失準）。平手不進分母也不算命中，另列平手率。')
out.push('> 平手是終局判決，不掛續案、不逾期改記（2026-07-31 裁定）。失準不回頭改寫。')
out.push(`> 統計基準日 as-of ${asOf}（可用 --as-of YYYY-MM-DD 覆寫）`)
out.push('> 口徑為 as-published：每一集的判定就是當集卡面印的那個，不因後續集數而改寫。')
out.push('')
out.push('## 月度')
out.push('')
out.push('| 月份 | 點名 | 大中 | 中 | 失準 | 平手 | 命中率 | 大中率 | 平手率 |')
out.push('|---|---:|---:|---:|---:|---:|---:|---:|---:|')
for (const [month, list] of [...byMonth.entries()].sort()) {
  const t = tally(list)
  out.push(
    `| ${month} | ${t.total} | ${t.大中} | ${t.中} | ${t.失準} | ${t.平手} | **${pct(t.hitRate)}** | ${pct(t.bigRate)} | ${pct(t.tbdRate)} |`
  )
}
const all = tally(filtered)
out.push(
  `| **累計** | **${all.total}** | ${all.大中} | ${all.中} | ${all.失準} | ${all.平手} | **${pct(all.hitRate)}** | ${pct(all.bigRate)} | ${pct(all.tbdRate)} |`
)
out.push('')
out.push('## 逐集')
out.push('')
out.push('| 開獎集 | 開獎日 | 點名來源 | 母體 | 大中 | 中 | 失準 | 平手 | 命中率 |')
out.push('|---|---|---|---:|---:|---:|---:|---:|---:|')
for (const [ep, list] of [...byEp.entries()].sort()) {
  const t = tally(list)
  out.push(
    `| ${ep} | ${list[0].reveal_date ?? '—'} | ${list[0].call_ep ?? '—'} | ${t.total} | ${t.大中} | ${t.中} | ${t.失準} | ${t.平手} | ${pct(t.hitRate)} |`
  )
}
out.push('')

const misses = filtered
  .filter((r) => norm(r.verdict) === '失準')
  .sort((a, b) => (a.excess_pp ?? 0) - (b.excess_pp ?? 0))
if (misses.length) {
  out.push('## 失準清單（不回頭改寫）')
  out.push('')
  for (const r of misses) {
    const tag = ''
    out.push(`- **${r.reveal_ep}**｜${r.name} ${r.code}｜扣大盤 ${r.excess_pp ?? '—'} 個百分點${tag}`)
  }
  out.push('')
}
const pending = []
if (pending.length) {
  out.push('## 平手待結案')
  out.push('')
  for (const r of pending) {
    const dl = r.resolve_by ? `　結案期限 ${r.resolve_by}` : ''
    const rs = r.pending_reason ? `（${r.pending_reason}）` : ''
    out.push(`- ${r.reveal_ep}｜${r.name} ${r.code}${rs}${dl}｜${r.note ?? ''}`)
  }
  out.push('')
}

console.log(out.join('\n'))
if (!mdOnly) {
  console.error(
    `\n[基礎] 掃 ${byEp.size} 集 · ${filtered.length} 檔 · 已判定 ${all.decided} · 命中 ${all.hit} · 平手 ${all.平手} 不進分母`
  )
}
// 走到這裡代表前置驗證漏了東西（前面已經在組表之前擋過一次）。
// 留著當 assertion：真的漏了就大聲，而不是靜靜印一份錯表。
const uniqueUnknown = [...new Set(unknownVerdicts)]
if (uniqueUnknown.length) {
  console.error(`\n❌ 前置驗證漏了 ${uniqueUnknown.length} 筆未知 verdict（這是 bug，不是資料問題）：`)
  for (const line of uniqueUnknown) console.error(`   ${line}`)
  process.exit(1)
}
