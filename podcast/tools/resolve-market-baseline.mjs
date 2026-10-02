#!/usr/bin/env node

import { confirmedDualMarketClosure } from './lib/market-closure.mjs'

const candidate = process.argv[2]
if (!/^\d{4}-\d{2}-\d{2}$/u.test(String(candidate ?? ''))) {
  console.error('用法：node tools/resolve-market-baseline.mjs <日曆候選基期 YYYY-MM-DD>')
  process.exit(2)
}

const parsed = new Date(`${candidate}T00:00:00Z`)
if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== candidate) {
  console.error(`日期無效：${candidate}`)
  process.exit(2)
}

const closure = confirmedDualMarketClosure(candidate)
const baseline = closure?.last_complete_session ?? candidate
if (closure && (!/^\d{4}-\d{2}-\d{2}$/u.test(baseline) || baseline >= candidate)) {
  console.error(`休市對照沒有較早的最後完整交易日：${candidate} → ${baseline}`)
  process.exit(2)
}
console.log(baseline)
