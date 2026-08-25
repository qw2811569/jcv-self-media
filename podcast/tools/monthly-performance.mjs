#!/usr/bin/env node
// monthly-performance.mjs — 月底績效表（三分區，不合成單一勝率）
//
// 用戶 2026-07-26：「我不是說過月底會要你們優化選股方式跟算績效嗎」
//
// 為什麼分三區而不是報一個勝率（Codex R26 §C2 與 Qwen R26 §C2 兩方一致）：
//   1. publication_verified + frozen —— 發卡當下凍結、且公開狀態可驗。這才是「公開承諾命中率」
//   2. sealed but publication_unverified —— 本機 SHA 完整，但沒有證據證明 IG 上真的有這張卡
//   3. reconstructed —— 事後從卡 HTML 重建。母體、角色、方向都是在看到結果之後才補的，
//      有 survivorship／hindsight bias，只能當描述性回測，不併入官方分子分母
//
// 為什麼「試驗」不等於「檔數」：EP32/34 是族群制，卡上的主體是族群、個股是佐證。
// 把 EP34 的「矽晶圓」拆成合晶＋中美晶兩次試驗，分母會虛胖。以 試驗單位 group-by。
//
// 為什麼只算 role=primary：counter_example 是卡上明講「別跟它混」的反例（EP34 友達 2409），
// self_holding 是自述持股（EP32 南亞 1303），reference_marker 是紅綠燈（台積 2330）。
// 這些算進去會同時污染分子與分母——反例若跌反而變成「命中」。
//
// 用法：
//   node tools/monthly-performance.mjs               # 三分區報表
//   node tools/monthly-performance.mjs --json
import { execFileSync } from 'node:child_process'
import path from 'node:path'

const podcastDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const rows = JSON.parse(
  execFileSync(process.execPath, [path.join(podcastDir, 'tools/sync-notion-calls-db.mjs'), '--json'], {
    cwd: podcastDir, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024,
  })
)

const ZONES = {
  verified: {
    label: '① 已驗證公開 + 發卡凍結',
    note: '唯一可以對外稱「公開承諾命中率」的區塊',
    test: (r) => r.資料來源?.startsWith('frozen') && r.發佈證明 === 'url_verified',
  },
  sealed: {
    label: '② 已封存但公開狀態未驗證',
    note: '本機 SHA 證明卡面完整，但沒有證據證明貼文真的存在。暫定結果，不可稱命中率',
    test: (r) => r.資料來源?.startsWith('frozen') && r.發佈證明 !== 'url_verified',
  },
  reconstructed: {
    label: '③ 事後重建（freeze 機制之前）',
    note: '母體與角色分類是看到結果之後才補的，有事後偏誤。描述性回測，不併入官方分子分母',
    test: (r) => !r.資料來源?.startsWith('frozen'),
  },
}

// 一次試驗 = 一個 試驗單位。族群制以「集｜格｜族群」計，個股制以「集｜代號」計。
const trials = new Map()
for (const r of rows) {
  if (r.角色 !== 'primary' && r.層 !== 'scored') continue
  if (r.角色 && r.角色 !== 'primary') continue
  const key = r.試驗單位
  if (!key) continue
  if (!trials.has(key)) {
    trials.set(key, {
      key, 集: r.發卡集, 單位: r.計分單位, 來源: r.資料來源, 證明: r.發佈證明, 格: r.定位,
      成員: [], 判定: r.判定 || null, 扣大盤: r.扣大盤個百分點 ?? null,
      窗: `${r.觀察窗起}~${r.觀察窗迄}`,
    })
  }
  const t = trials.get(key)
  t.成員.push(`${r.名稱}${r.代號 ? ` ${r.代號}` : ''}`)
  if (!t.判定 && r.判定) { t.判定 = r.判定; t.扣大盤 = r.扣大盤個百分點 }
}

const byZone = { verified: [], sealed: [], reconstructed: [] }
for (const t of trials.values()) {
  const probe = { 資料來源: t.來源, 發佈證明: t.證明 }
  for (const [z, def] of Object.entries(ZONES)) {
    if (def.test(probe)) { byZone[z].push(t); break }
  }
}

if (process.argv.includes('--json')) {
  console.log(JSON.stringify({ zones: byZone }, null, 2))
  process.exit(0)
}

console.log('\n=== 月底績效（三分區・不合成單一勝率）===\n')
for (const [z, def] of Object.entries(ZONES)) {
  const list = byZone[z]
  console.log(`${def.label}　${list.length} 次試驗`)
  console.log(`   ${def.note}`)
  if (!list.length) { console.log('   （無）\n'); continue }
  const judged = list.filter((t) => t.判定)
  const hit = judged.filter((t) => /命中|中$|大中/.test(String(t.判定))).length
  const miss = judged.filter((t) => /失準/.test(String(t.判定))).length
  const open = list.length - judged.length
  console.log(`   已開獎 ${judged.length}（命中 ${hit}／失準 ${miss}）｜未開獎 ${open}`)
  if (judged.length) {
    const excess = judged.map((t) => Number(t.扣大盤)).filter((x) => Number.isFinite(x))
    if (excess.length) {
      const avg = excess.reduce((a, b) => a + b, 0) / excess.length
      console.log(`   扣大盤平均 ${avg >= 0 ? '+' : ''}${avg.toFixed(2)} 個百分點（n=${excess.length}）`)
    }
    console.log(`   ⚠ n=${judged.length} 太小，勝率不具統計意義，只列不做策略調整依據`)
  }
  console.log('')
  for (const t of list.sort((a, b) => String(a.集).localeCompare(String(b.集)))) {
    const unit = t.單位 === 'group' ? '族群' : '個股'
    console.log(`   ${t.集}  [${unit}] ${t.格}｜${t.成員.join('、')}｜${t.判定 ?? '未開獎'}`)
  }
  console.log('')
}
console.log('口徑：只計 role=primary；族群制以族群為一次試驗；三區不合併計算。')
console.log('待補（依 R26 D-2 定案）：發佈證明分級 local_seal／url_claimed／url_verified，')
console.log('      目前所有 frozen 集數都還沒有 url_verified，所以①區為空、全部落在②區。')
