#!/usr/bin/env node
// sync-notion-calls-db.mjs — 把逐檔點名紀錄攤平成可查詢的資料表
//
// 用戶 R24 指正：不該拿 IG 網址當證明，要的是「能查詢能統計」的資料庫，
// 月底要用它優化選股方式與算績效。各集 JSON 散落無法跨集分析，這支攤平成一張表。
//
// 用法：
//   node tools/sync-notion-calls-db.mjs            # 印出表格（人看）
//   node tools/sync-notion-calls-db.mjs --json     # 輸出 JSON（給 Notion API／試算表）
//   node tools/sync-notion-calls-db.mjs --csv      # 輸出 CSV（直接匯入 Notion database）
//
// 每一列＝一檔一集的完整生命週期：發卡時的訊號 → 開獎時的結果。
import fs from 'node:fs'
import path from 'node:path'

const podcastDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const args = process.argv.slice(2)
const eps = fs.readdirSync(podcastDir).filter((d) => /^ep\d+$/.test(d)).sort()

const rows = []
for (const ep of eps) {
  const pubPath = path.join(podcastDir, ep, 'published-calls.json')
  if (!fs.existsSync(pubPath)) continue
  const pub = JSON.parse(fs.readFileSync(pubPath, 'utf8'))
  const contractPath = path.join(podcastDir, ep, 'forecast-contracts.json')
  const contracts = fs.existsSync(contractPath)
    ? Object.fromEntries(JSON.parse(fs.readFileSync(contractPath, 'utf8')).contracts.map((c) => [c.call_id, c]))
    : {}

  // 找開獎集（下一個有 scoring-population 且 call_episode 指向本集的）
  let reveal = null
  for (const e2 of eps) {
    const sp = path.join(podcastDir, e2, 'scoring-population.json')
    if (!fs.existsSync(sp)) continue
    const pop = JSON.parse(fs.readFileSync(sp, 'utf8'))
    if (String(pop.call_episode).toUpperCase() === pub.episode) { reveal = pop; break }
  }
  const verdictByCode = {}
  if (reveal) {
    for (const it of reveal.items ?? []) {
      const code = (String(it.stock).match(/\d{4,6}/) ?? [null])[0]
      if (code) verdictByCode[code] = it
    }
  }

  for (const c of pub.calls ?? []) {
    const ct = contracts[`${pub.episode}-${c.code}`]
    const v = verdictByCode[c.code]
    rows.push({
      發卡集: pub.episode,
      發卡日: pub.issued_at,
      代號: c.code,
      名稱: c.name,
      象限: c.quadrant ?? '',
      定位: c.slot ?? '',
      發卡時訊號: (c.signal ?? '').slice(0, 60),
      發卡時價格: c.price_at_issue ?? '',
      契約: ct?.contract_profile ?? '',
      觀察窗起: pub.window?.start ?? '',
      觀察窗迄: pub.window?.end ?? '',
      開獎集: reveal?.episode ?? '（未開獎）',
      判定: v?.verdict ?? '',
      扣大盤個百分點: v?.excess_pp ?? '',
      結案狀態: v?.case_status ?? '',
      已發佈: pub.published_at ?? '',
    })
  }
  // 揭露層也收（月底分析要看「沒放進來的後來怎樣」）
  for (const d of pub.disclosure ?? []) {
    if (!d.code || !d.name) continue
    rows.push({
      發卡集: pub.episode, 發卡日: pub.issued_at, 代號: d.code, 名稱: d.name,
      象限: '', 定位: '（卡③回顧層·不計分）', 發卡時訊號: (d.nature ?? '').slice(0, 60),
      發卡時價格: '', 契約: '', 觀察窗起: pub.window?.start ?? '', 觀察窗迄: pub.window?.end ?? '',
      開獎集: '', 判定: '', 扣大盤個百分點: '', 結案狀態: '', 已發佈: pub.published_at ?? '',
    })
  }
}

if (args.includes('--json')) {
  console.log(JSON.stringify(rows, null, 2))
} else if (args.includes('--csv')) {
  if (!rows.length) process.exit(0)
  const cols = Object.keys(rows[0])
  console.log(cols.join(','))
  for (const r of rows) {
    console.log(cols.map((k) => `"${String(r[k] ?? '').replace(/"/g, '""')}"`).join(','))
  }
} else {
  console.log(`\n=== 逐檔點名資料表（${rows.length} 列，涵蓋 ${eps.length} 集）===\n`)
  const scored = rows.filter((r) => r.判定)
  const pending = rows.filter((r) => r.象限 && !r.判定)
  console.log(`已開獎 ${scored.length} 列｜待開獎 ${pending.length} 列｜回顧層 ${rows.length - scored.length - pending.length} 列\n`)
  console.log(`${'發卡集'.padEnd(7)}${'代號'.padEnd(7)}${'名稱'.padEnd(9)}${'定位'.padEnd(18)}${'判定'.padEnd(6)}${'扣大盤'.padStart(8)}`)
  for (const r of rows.filter((x) => x.象限)) {
    console.log(
      `${r.發卡集.padEnd(7)}${r.代號.padEnd(7)}${r.名稱.padEnd(9)}${String(r.定位).slice(0, 16).padEnd(18)}${String(r.判定 || '待開').padEnd(6)}${String(r.扣大盤個百分點 ?? '').padStart(8)}`
    )
  }
  console.log('\n匯出：--csv 直接匯入 Notion database｜--json 給 API')
}
