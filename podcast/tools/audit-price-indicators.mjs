#!/usr/bin/env node
// audit-price-indicators.mjs — 價格衍生指標的公司行動覆蓋稽核（Codex/Qwen R22 §C）
//
// EP40 教訓：專案有「除權息一律還原」鐵律，但那條只寫在報酬計算章節，
// MA20 漏掉 → 遠東新假跌破被 exit_4 誤殺。
// 通則：**任何回看窗 > 觀察窗的價格衍生指標，公司行動掃描範圍必須覆蓋整個回看窗。**
//
// 用法：node tools/audit-price-indicators.mjs
// 掃 scan_biaotai.py，列出所有用到歷史價格的指標，標示是否已做除權息還原。
import fs from 'node:fs'
import path from 'node:path'

const podcastDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const src = fs.readFileSync(path.join(podcastDir, 'tools/scan_biaotai.py'), 'utf8')

// 已知的價格衍生指標與它們的回看窗
const INDICATORS = [
  { name: 'ma20（月線）', pattern: /ma20\s*=/, lookback: '20 交易日', adjusted: /ma20_dividends|ma20_basis/ },
  { name: 'week_high（週高）', pattern: /week_high\s*=/, lookback: '本週（＝觀察窗）', adjusted: null },
  { name: 'raw_return_pct', pattern: /raw_return\s*=/, lookback: '本週', adjusted: null },
  { name: 'adjusted_return_pct', pattern: /adjusted_return|cash_total/, lookback: '本週', adjusted: /cash_total/ },
  { name: 'avg_daily_volume', pattern: /avg_daily_volume_lots\s*=/, lookback: '本週', adjusted: null },
]

// 未來若新增這些指標，一律需要還原（回看窗 > 觀察窗）
const FUTURE_RISK = [
  'ma60／季線', 'ma5／週線MA', '布林通道（20MA±2σ）', 'RSI（14 日）',
  'KD（9 日）', 'N 日高低點', '年線 ma240', '波動度／Beta（需長期序列）',
]

console.log('=== 價格衍生指標 × 除權息還原稽核（ADVISORY，不是 gate）===\n')
console.log('⚠ 這支只 grep 原始碼有沒有出現變數名，對任何含該字串的程式都回 PASS，')
console.log('  抓不到「變數存在但取數窗太短」這種邏輯錯（2026-07-26 就是這樣讓 178 檔漏還原）。')
console.log('  真正的 gate 是 tools/check-ma20-coverage.mjs（驗輸出，不驗原始碼）。\n')
let risk = 0
for (const ind of INDICATORS) {
  const exists = ind.pattern.test(src)
  if (!exists) continue
  const isAdj = ind.adjusted ? ind.adjusted.test(src) : null
  const needsAdj = ind.lookback.includes('交易日')
  let status
  if (!needsAdj) status = '➖ 回看窗＝觀察窗，除權息已由本週 corporate_actions 覆蓋'
  else if (isAdj) status = '✅ 已還原'
  else { status = '❌ 未還原（回看窗跨越觀察窗，會有假跌破風險）'; risk += 1 }
  console.log(`${ind.name}`)
  console.log(`   回看窗：${ind.lookback}`)
  console.log(`   ${status}\n`)
}

console.log('=== 未來新增這些指標時必須同步做還原（回看窗 > 觀察窗）===\n')
for (const f of FUTURE_RISK) console.log(`   ⚠ ${f}`)

console.log('\n通則：公司行動的掃描範圍必須覆蓋「整個回看窗」，不是只覆蓋當期觀察窗。')
console.log('     EP40 的 MA20 就是掃描範圍只到觀察窗（5 天），但指標回看 20 天而漏掉。')
console.log('     上櫃另需注意：exdiv_marker 恆 False，必須改用 tpex_exright_prepost 的日期比對。')

if (risk) {
  console.error(`\nFAIL: ${risk} 個指標的回看窗未做除權息還原`)
  process.exit(1)
}
console.log('\nPASS: 現有跨窗指標皆已還原')
