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

// 歷史集數（EP32/34/36）在 freeze 機制存在之前就發卡了，沒有 issuance snapshot。
// 它們的逐檔點名從卡 HTML 事後重建，存在 data/forecast-roster.json。
// provenance 欄位必須把兩者分開：frozen＝發卡當下凍結、reconstructed＝事後重建。
// 混在一起而不標，等於宣稱歷史集也有發卡時證據（Codex R24 抓的「發佈證明」問題）。
const rosterPath = path.join(podcastDir, 'data/forecast-roster.json')
const roster = fs.existsSync(rosterPath) ? JSON.parse(fs.readFileSync(rosterPath, 'utf8')) : { episodes: [] }
const rosterByEp = Object.fromEntries(roster.episodes.map((e) => [e.episode, e]))

const rows = []
for (const ep of eps) {
  const pubPath = path.join(podcastDir, ep, 'published-calls.json')
  if (!fs.existsSync(pubPath)) {
    const r = rosterByEp[ep.toUpperCase()]
    if (!r) continue
    for (const row of r.rows) {
      // 不能因為沒有代號就丟掉：EP32 的「鋼鐵類股／記憶體類股／金融類股」是 role=primary
      // 的族群主 call，卡上根本沒有代號可寫。丟掉它們等於把該集真正的預測抹掉。
      if (!row.code && row.role !== 'primary') continue
      // 試驗單位：族群制集數以「族群」為一次試驗，個股制以「個股」為一次試驗。
      // 不分開的話 EP34 的「矽晶圓」會膨成合晶＋中美晶兩次試驗，分母虛胖。
      const trialUnit = r.scoring_unit === 'group'
        ? `${r.episode}｜${row.section.replace(/^[①②③④]\s*/, '')}｜${row.group ?? '—'}`
        : `${r.episode}｜${row.code}`
      rows.push({
        試驗單位: trialUnit,
        層: row.role === 'primary' ? 'scored' : 'context',
        發卡集: r.episode, 發卡日: r.issued, 代號: row.code,
        名稱: row.name_official ?? row.name,
        象限: (row.section.match(/^[①②③④]/) ?? [''])[0],
        定位: row.section.replace(/^[①②③④]\s*/, ''),
        發卡時訊號: (row.claim ?? '').slice(0, 60),
        發卡時價格: '', 契約: '',
        觀察窗起: r.window.split('~')[0], 觀察窗迄: r.window.split('~')[1],
        開獎集: '', 判定: '', 扣大盤個百分點: '', 結案狀態: '',
        已發佈: '', q值: '', 外資張數: '', 投信張數: '',
        最後兩日外資: '', 最後兩日投信: '',
        價格狀態: row.price_note ?? '', 發卡週漲跌: '', 日均量張: '',
        產業: row.group ?? '',
        角色: row.role,
        代號可用: row.code ? 'yes' : 'no（卡上只寫族群名）',
        計分單位: r.scoring_unit,
        資料來源: 'reconstructed（事後從卡 HTML 重建，無發卡時凍結）',
        發佈證明: 'none（重建，無發布紀錄）',
      })
    }
    continue
  }
  const pub = JSON.parse(fs.readFileSync(pubPath, 'utf8'))
  // 發布證明等級（R26 D-2 三級）。取所有已公開版本裡最高的一級——
  // 只要有任一版本被 readback 驗證過，這集就有公開證據。
  const RANK = { local_seal: 0, url_claimed: 1, url_verified: 2 }
  const proofLevel = (pub.published_versions ?? []).reduce((best, v) => {
    const t = v.proof?.type ?? (v.url ? 'url_claimed' : 'local_seal')
    return RANK[t] > RANK[best] ? t : best
  }, 'local_seal')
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
      試驗單位: `${pub.episode}｜${c.code}`,
      層: 'scored',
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
      // 發卡當下的量化特徵（R24 A：月底歸因用）
      q值: c.attribution?.q ?? '',
      外資張數: c.attribution?.foreign_lots ?? '',
      投信張數: c.attribution?.trust_lots ?? '',
      最後兩日外資: c.attribution?.recent2_foreign ?? '',
      最後兩日投信: c.attribution?.recent2_trust ?? '',
      價格狀態: c.attribution?.price_state ?? '',
      發卡週漲跌: c.attribution?.raw_return_pct ?? '',
      日均量張: c.attribution?.avg_daily_volume_lots ?? '',
      產業: c.attribution?.industry ?? '',
      角色: 'primary',
      計分單位: 'stock',
      資料來源: 'frozen（發卡當下凍結＋SHA-256 指紋）',
      發佈證明: proofLevel,
    })
  }
  // 揭露層也收（月底分析要看「沒放進來的後來怎樣」）
  // 但同集已在計分層的代號不重複收，否則 group-by 會 double-count（R24 Qwen 抓）
  const scoredCodes = new Set((pub.calls ?? []).map((c) => c.code))
  for (const d of pub.disclosure ?? []) {
    if (!d.code || !d.name) continue
    if (scoredCodes.has(d.code)) continue
    rows.push({
      試驗單位: `${pub.episode}｜${d.code}`,
      層: 'disclosure',
      發卡集: pub.episode, 發卡日: pub.issued_at, 代號: d.code, 名稱: d.name,
      象限: '', 定位: '（卡③回顧層·不計分）', 發卡時訊號: (d.nature ?? '').slice(0, 60),
      發卡時價格: '', 契約: '', 觀察窗起: pub.window?.start ?? '', 觀察窗迄: pub.window?.end ?? '',
      開獎集: '', 判定: '', 扣大盤個百分點: '', 結案狀態: '', 已發佈: pub.published_at ?? '',
      角色: 'disclosure', 計分單位: 'stock',
      資料來源: 'frozen（發卡當下凍結＋SHA-256 指紋）',
      發佈證明: proofLevel,
    })
  }
}

if (args.includes('--json')) {
  console.log(JSON.stringify(rows, null, 2))
} else if (args.includes('--csv')) {
  if (!rows.length) process.exit(0)
  // 欄位取所有列的聯集：不同來源（frozen／reconstructed／disclosure）欄位數不同，
  // 只看第一列會依排序結果隨機漏欄。
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))]
  console.log(cols.join(','))
  for (const r of rows) {
    console.log(cols.map((k) => `"${String(r[k] ?? '').replace(/"/g, '""')}"`).join(','))
  }
} else {
  const epsWithData = new Set(rows.map((r) => r.發卡集))
  console.log(`\n=== 逐檔點名資料表（${rows.length} 列，涵蓋 ${epsWithData.size} 集：${[...epsWithData].join('、')}）===\n`)
  const scored = rows.filter((r) => r.判定)
  const pending = rows.filter((r) => r.象限 && !r.判定 && r.資料來源?.startsWith('frozen'))
  const unscored = rows.filter((r) => r.象限 && !r.判定 && !r.資料來源?.startsWith('frozen'))
  console.log(`已開獎 ${scored.length} 列｜待開獎 ${pending.length} 列｜歷史未開獎 ${unscored.length} 列（freeze 機制之前發卡，母體事後重建）｜回顧層 ${rows.length - scored.length - pending.length - unscored.length} 列\n`)
  console.log(`${'發卡集'.padEnd(7)}${'代號'.padEnd(7)}${'名稱'.padEnd(9)}${'定位'.padEnd(18)}${'判定'.padEnd(6)}${'扣大盤'.padStart(8)}`)
  for (const r of rows.filter((x) => x.象限)) {
    console.log(
      `${r.發卡集.padEnd(7)}${r.代號.padEnd(7)}${r.名稱.padEnd(9)}${String(r.定位).slice(0, 16).padEnd(18)}${String(r.判定 || (r.資料來源?.startsWith('frozen') ? '待開' : '未開')).padEnd(6)}${String(r.扣大盤個百分點 ?? '').padStart(8)}`
    )
  }
  console.log('\n匯出：--csv 直接匯入 Notion database｜--json 給 API')
}
