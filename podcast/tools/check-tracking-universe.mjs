#!/usr/bin/env node
// check-tracking-universe.mjs — 十檔追蹤股池的新鮮度（R30 定案 P1＋gate）
//
// Calibrate 實測（2026-07-26）：`docs/podcast/tracking-universe.md` 的
// `last_updated` 距今 57 天、`content_hash` 仍是 `pending`、檔內 5 個日期全部已過期。
// 三項全紅且都是**真陽性**——這正是 Codex R25 說的「人工旁路在救，不是 canonical 健康」。
//
// 爆炸鏈：週三對帳單讀這份當唯一權威 → 拿到兩個月前的十檔與 status →
// 若其中一檔已下市／併購／換主攻，聽眾聽到的是「表面精準、實際不是本週真實狀態」的對帳單。
//
// `--as-of` 可注入：寫死「今天」的話這支 gate 的測試會隨時間自己變紅（date-boundary flake）。
//
// 用法：
//   node tools/check-tracking-universe.mjs
//   node tools/check-tracking-universe.mjs --file <path> --as-of 2026-07-26
import fs from 'node:fs'
import path from 'node:path'

const arg = (n, d = null) => { const i = process.argv.indexOf(n); return i !== -1 ? process.argv[i + 1] : d }
const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../../..')
const file = arg('--file', path.join(repoRoot, 'docs/podcast/tracking-universe.md'))
const asOf = arg('--as-of', new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei', dateStyle: 'short' }).format(new Date()))
const MAX_AGE_DAYS = Number(arg('--max-age-days', '30'))

if (!fs.existsSync(file)) {
  console.error(`找不到 ${file}`)
  console.error('  十檔股池是週三對帳單的唯一權威來源，缺檔不得繼續。')
  process.exit(2)
}
const text = fs.readFileSync(file, 'utf8')
const errors = []

const field = (name) => (text.match(new RegExp(`^${name}:\\s*(\\S+)`, 'm')) ?? [])[1] ?? null
const lastUpdated = field('last_updated')
const contentHash = field('content_hash')
// **檢視 ≠ 更新。**
// 用戶 2026-07-26：「十檔沒變，但我本來設計要讓你們每個月更新這十檔，但你們都沒有更新，我就算了」。
// 名單不變是合法結果——但如果 freshness 只看 last_updated，名單一年不變就永遠是紅的，
// 而真正該問的是「這個月有沒有人重新看過這十檔還該不該在」。
// 所以：last_updated 只記「內容何時變過」，freshness 看 last_reviewed。
const lastReviewed = field('last_reviewed')
const reviewedHash = field('reviewed_roster_hash')
const reviewedBy = field('reviewed_by')

console.log(`=== 十檔股池新鮮度（${path.relative(repoRoot, file)}）===\n`)
console.log(`as-of ${asOf}｜門檻 ${MAX_AGE_DAYS} 天`)

const daysSince = (iso) => {
  const d = new Date(iso.length === 10 ? `${iso}T23:59:59+08:00` : iso)
  if (Number.isNaN(+d)) return null
  return Math.floor((new Date(`${asOf}T23:59:59+08:00`) - d) / 86_400_000)
}

if (!lastUpdated) errors.push('缺 last_updated 欄 — 無從判斷內容何時變過')
else console.log(`last_updated ${lastUpdated}（內容上次變動；不是 freshness 依據）`)

// freshness 看 last_reviewed
if (!lastReviewed) {
  const d = lastUpdated ? daysSince(lastUpdated) : null
  errors.push('缺 last_reviewed 欄 — 沒有月度檢視紀錄。' +
    (d !== null ? `last_updated 距今 ${d} 天，但那只代表「沒改過」不代表「看過」` : ''))
} else {
  const days = daysSince(lastReviewed)
  console.log(`last_reviewed ${lastReviewed}（${days} 天前）`)
  if (days === null) errors.push(`last_reviewed「${lastReviewed}」不是合法日期`)
  else if (days > MAX_AGE_DAYS) {
    errors.push(`stale：距今 ${days} 天，超過 ${MAX_AGE_DAYS} 天門檻 — ` +
      `這個月沒人重新檢視這十檔還該不該在。名單不變是合法結果，但要有人看過才算數`)
  }
  if (!reviewedBy) {
    errors.push('有 last_reviewed 但缺 reviewed_by — 沒具名就不是檢視，是改時間戳')
  }
  if (reviewedHash && contentHash && reviewedHash !== contentHash) {
    errors.push(`reviewed_roster_hash「${String(reviewedHash).slice(0, 12)}…」` +
      `與現在的 content_hash「${String(contentHash).slice(0, 12)}…」對不上 — ` +
      `檢視的是舊名單，名單在檢視後又改過`)
  }
  if (!reviewedHash) errors.push('缺 reviewed_roster_hash — 無從證明檢視的是這一版名單')
}

if (!contentHash) errors.push('缺 content_hash 欄')
else {
  console.log(`content_hash ${contentHash}`)
  if (contentHash === 'pending') {
    errors.push('content_hash 仍是 pending — 從沒算過，等於這份沒有版本身分，' +
      '改了也沒人知道（sync-tracking-universe.mjs 沒跑過）')
  }
}

// event horizon：逐檔讀 roster 表的 `event_horizon` 欄。
//
// 舊版是「掃全文，所有日期都過期才報」。那條有兩個洞，2026-07-28 crossexam U1 都點過：
//   ① 檔案任何角落塞一個未來日期（變更紀錄、候選表、退場表都有日期）就恆綠 —
//      這比沒有 gate 更危險，因為它印出一個「我檢查過了」的假訊號。
//   ② 就算報紅也說不出「哪一檔到期」，人還是得自己用眼睛找（營邦 3693 就是這樣被人眼撿到的）。
// 所以改成 typed loader：逐列拿 code + event_horizon，具名報到期。
const bodyOnly = text.replace(/^---[\s\S]*?^---/m, '')
const MAX_HORIZON_DAYS = Number(arg('--max-horizon-days', '45'))

/** roster 表的資料列：| # | 代碼 | 名稱 | 來源 | 主導 label | 估值法 | status | event_horizon | 下車訊號 | 加入日 | */
const rosterRows = bodyOnly
  .split('\n')
  .filter((line) => /^\|\s*\d+\s*\|\s*\d{4,5}\s*\|/.test(line))
  .map((line) => {
    const cells = line.split('|').slice(1, -1).map((c) => c.trim())
    return { code: cells[1], name: cells[2], horizon: cells[7] ?? '' }
  })

if (!rosterRows.length) {
  errors.push('讀不到 roster 表的任何資料列 — 表格結構變了，這支 gate 等於沒在看名單')
} else {
  console.log(`roster ${rosterRows.length} 檔，逐檔讀 event_horizon`)
  const overdue = []
  for (const row of rosterRows) {
    const label = `${row.code} ${row.name}`
    if (!/^\d{4}-\d{2}-\d{2}$/.test(row.horizon)) {
      // 一次性事件錨（「2026-06-01 NVIDIA keynote」）與 n/a 都算沒有檢查點：
      // 事件過了就永久過期，n/a 則是沒有任何機制會叫人回頭看它。
      errors.push(`${label}：event_horizon「${row.horizon || '(空)'}」不是檢查點日期 — ` +
        `這一欄要填下一個檢查點（YYYY-MM-DD，每月營收日），不是一次性事件也不是 n/a`)
      continue
    }
    const days = daysSince(row.horizon)
    if (days !== null && days > 0) overdue.push(`${label}（${row.horizon}，逾期 ${days} 天）`)
    else if (days !== null && -days > MAX_HORIZON_DAYS) {
      errors.push(`${label}：檢查點 ${row.horizon} 在 ${-days} 天後，超過 ${MAX_HORIZON_DAYS} 天上限 — ` +
        `把日期推到很遠等於關掉這支 gate`)
    }
  }
  if (overdue.length) {
    errors.push(`檢查點已到期 ${overdue.length} 檔，該重看：${overdue.join('、')}。` +
      `（到期＝該重看，不等於該下車；判定吃該檔「警戒 / 下車訊號」欄）`)
  }
}

if (errors.length) {
  console.error(`\n❌ ${errors.length} 項：`)
  for (const e of errors) console.error(`   ${e}`)
  console.error('\nFAIL: 十檔股池不新鮮，不得當本週對帳單的權威來源')
  process.exit(1)
}
// Qwen F5（2026-07-29 hostile audit）：reviewed_by 是純字串、無簽章驗證，agent 改完檔自己重蓋 hash
// 也會 PASS。gate 擋不住這件事就至少要講出來——不然「本集股池已過月度檢視」聽起來像人核准過。
console.log('\n⚠ reviewed_by 無簽章驗證：本 PASS 只證明「有人填了檢視紀錄且 hash 對得上」，' +
  '不證明人類真的重新看過名單。真簽章見 docs/decisions/2026-07-27-podcast-asset-architecture.md 決策 D。')
console.log('\nPASS: 十檔股池在門檻內且有版本身分')
