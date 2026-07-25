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
//   分母＝已判定（大中＋中＋失準）；未定不進分母也不算命中，另列未定率。
//   未定超過 4 週未 resolve → 自動計入失準（防止用「未定」無限稀釋分母·R15 C）。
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
if (!filtered.length) {
  console.error(monthFilter ? `找不到 ${monthFilter} 的開獎資料` : '找不到任何 ep*/scoring-population.json')
  process.exit(2)
}

// 未定放太久＝視同失準（不准無限稀釋分母）
// 時鐘預設「今天」，不是最新 reveal_date（Codex R16：否則沒新集時時間永遠停住、加 --month 還會隨查詢範圍漂）
const asOfArg = (() => {
  const i = args.indexOf('--as-of')
  return i !== -1 && args[i + 1] ? args[i + 1] : null
})()
// 用 Asia/Taipei 當日，不用 UTC——台灣凌晨跑會少算一天
const asOf =
  asOfArg ??
  process.env.STATS_TODAY ??
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(new Date())
const today = new Date(asOf)
const stale = []
for (const r of filtered) {
  if (r.verdict !== '未定' || !r.reveal_date) continue
  // 優先用 item 自己的 resolve_by；沒有才退回 reveal_date + 28 日
  const deadline = r.resolve_by ? new Date(r.resolve_by) : new Date(new Date(r.reveal_date).getTime() + STALE_WEEKS * 7 * 864e5)
  if (today > deadline) {
    r.stale_tbd = true
    stale.push(r)
  }
}

function tally(list) {
  const t = { 大中: 0, 中: 0, 失準: 0, 未定: 0 }
  for (const r of list) {
    const v = r.stale_tbd ? '失準' : r.verdict
    if (v in t) t[v] += 1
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
    tbdRate: list.length ? (t.未定 * 100) / list.length : null,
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
out.push('> 分母＝已判定（大中＋中＋失準）。未定不進分母也不算命中，另列未定率。')
out.push(`> 未定超過 ${STALE_WEEKS} 週（滿 ${STALE_WEEKS * 7} 日）未結案自動計入失準。失準不回頭改寫。`)
out.push(`> 統計基準日 as-of ${asOf}（可用 --as-of YYYY-MM-DD 覆寫）`)
out.push('')
out.push('## 月度')
out.push('')
out.push('| 月份 | 點名 | 大中 | 中 | 失準 | 未定 | 命中率 | 大中率 | 未定率 |')
out.push('|---|---:|---:|---:|---:|---:|---:|---:|---:|')
for (const [month, list] of [...byMonth.entries()].sort()) {
  const t = tally(list)
  out.push(
    `| ${month} | ${t.total} | ${t.大中} | ${t.中} | ${t.失準} | ${t.未定} | **${pct(t.hitRate)}** | ${pct(t.bigRate)} | ${pct(t.tbdRate)} |`
  )
}
const all = tally(filtered)
out.push(
  `| **累計** | **${all.total}** | ${all.大中} | ${all.中} | ${all.失準} | ${all.未定} | **${pct(all.hitRate)}** | ${pct(all.bigRate)} | ${pct(all.tbdRate)} |`
)
out.push('')
out.push('## 逐集')
out.push('')
out.push('| 開獎集 | 開獎日 | 點名來源 | 母體 | 大中 | 中 | 失準 | 未定 | 命中率 |')
out.push('|---|---|---|---:|---:|---:|---:|---:|---:|')
for (const [ep, list] of [...byEp.entries()].sort()) {
  const t = tally(list)
  out.push(
    `| ${ep} | ${list[0].reveal_date ?? '—'} | ${list[0].call_ep ?? '—'} | ${t.total} | ${t.大中} | ${t.中} | ${t.失準} | ${t.未定} | ${pct(t.hitRate)} |`
  )
}
out.push('')

const misses = filtered
  .filter((r) => r.verdict === '失準' || r.stale_tbd)
  .sort((a, b) => (a.excess_pp ?? 0) - (b.excess_pp ?? 0))
if (misses.length) {
  out.push('## 失準清單（不回頭改寫）')
  out.push('')
  for (const r of misses) {
    const tag = r.stale_tbd ? `（未定逾 ${STALE_WEEKS} 週自動結案）` : ''
    out.push(`- **${r.reveal_ep}**｜${r.name} ${r.code}｜扣大盤 ${r.excess_pp ?? '—'} 個百分點${tag}`)
  }
  out.push('')
}
const pending = filtered.filter((r) => r.verdict === '未定' && !r.stale_tbd)
if (pending.length) {
  out.push('## 未定待結案')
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
    `\n[基礎] 掃 ${byEp.size} 集 · ${filtered.length} 檔 · 已判定 ${all.decided} · 命中 ${all.hit} · 未定 ${all.未定} 不進分母${stale.length ? ` · ${stale.length} 檔逾期未定計入失準` : ''}`
  )
}
