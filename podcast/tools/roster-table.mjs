#!/usr/bin/env node
// roster-table.mjs — 把五集逐檔點名名冊印成可核對的表
//
// 用戶 2026-07-26：「你將五次的下週族群風向的全部個股依次列給我，我來看正不正確」
// 資料來源：data/forecast-roster.json（唯一真相，不再逐集 grep HTML）
//
// 用法：
//   node tools/roster-table.mjs              # 全部五集
//   node tools/roster-table.mjs ep36         # 單集
//   node tools/roster-table.mjs --primary    # 只看計入績效的主體點名
//   node tools/roster-table.mjs --csv        # 匯出
import fs from 'node:fs'
import path from 'node:path'

const podcastDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const roster = JSON.parse(fs.readFileSync(path.join(podcastDir, 'data/forecast-roster.json'), 'utf8'))
const args = process.argv.slice(2)
const epFilter = args.find((a) => /^ep\d+$/i.test(a))?.toUpperCase()
const primaryOnly = args.includes('--primary')

const ROLE_LABEL = {
  primary: '點名',
  evidence: '佐證',
  counter_example: '反例',
  self_holding: '自述持股',
  reference_marker: '參照指標',
}

const flat = []
for (const ep of roster.episodes) {
  if (epFilter && ep.episode !== epFilter) continue
  for (const row of ep.rows) {
    if (primaryOnly && row.role !== 'primary') continue
    flat.push({ ...row, episode: ep.episode, issued: ep.issued, window: ep.window, unit: ep.scoring_unit })
  }
}

if (args.includes('--csv')) {
  const cols = ['episode', 'issued', 'window', 'unit', 'section', 'group', 'code', 'name', 'role', 'price_note', 'claim']
  console.log(cols.join(','))
  for (const r of flat) console.log(cols.map((k) => `"${String(r[k] ?? '').replace(/"/g, '""')}"`).join(','))
  process.exit(0)
}

// 中文字寬 2、ASCII 寬 1，不然欄位會歪
const w = (s) => [...String(s ?? '')].reduce((n, c) => n + (c.charCodeAt(0) > 0x2e80 ? 2 : 1), 0)
const pad = (s, n) => String(s ?? '') + ' '.repeat(Math.max(0, n - w(s)))

for (const ep of roster.episodes) {
  if (epFilter && ep.episode !== epFilter) continue
  const rows = ep.rows.filter((r) => !primaryOnly || r.role === 'primary')
  const unitTag = ep.scoring_unit === 'group' ? '族群制（個股為佐證）' : '個股制'
  console.log(`\n━━━ ${ep.episode}　發卡 ${ep.issued}　觀察窗 ${ep.window}　${unitTag} ━━━`)
  console.log(`　　卡面標題：${ep.last_page_title}`)
  if (ep.explicit_no_ambush) console.log(`　　⚠ 卡上明講：${ep.explicit_no_ambush}`)
  if (ep.exclusion_note) console.log(`　　排除規則：${ep.exclusion_note}`)
  let sect = null
  for (const r of rows) {
    if (r.section !== sect) { sect = r.section; console.log(`\n  ${sect}`) }
    const code = r.code ?? '（族群）'
    const nm = r.name_official && r.name_official !== r.name ? `${r.name}／${r.name_official}` : r.name
    console.log(`    ${pad(code, 7)}${pad(nm, 14)}${pad(ROLE_LABEL[r.role], 10)}${pad(r.price_note, 9)}${r.claim}`)
  }
}

const byRole = {}
for (const r of flat) byRole[r.role] = (byRole[r.role] ?? 0) + 1
console.log(`\n━━━ 合計 ${flat.length} 列 ━━━`)
console.log(Object.entries(byRole).map(([k, v]) => `${ROLE_LABEL[k]} ${v}`).join('｜'))
console.log('\n角色語意：')
for (const [k, v] of Object.entries(roster._role_semantics)) console.log(`  ${ROLE_LABEL[k]}＝${v}`)
console.log(`\n${roster._scoring_unit_note}`)
