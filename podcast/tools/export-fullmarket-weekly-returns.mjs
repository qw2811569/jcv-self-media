#!/usr/bin/env node
// export-fullmarket-weekly-returns.mjs
// 把 scan_biaotai.py 的雙市場逐檔 evidence 正規化成可直接發布/引用的週報酬名冊。
//
// 用法：
//   node tools/export-fullmarket-weekly-returns.mjs \
//     --scan ep41/biaotai-scan.json \
//     --sector-board ep41/sector-board.json \
//     --out ep41/fullmarket-weekly-returns.json
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

const podcastDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const arg = (name) => {
  const i = process.argv.indexOf(name)
  return i >= 0 ? process.argv[i + 1] : null
}
const resolveInput = (value) => path.resolve(podcastDir, value)
const scanPath = arg('--scan')
const boardPath = arg('--sector-board')
const outPath = arg('--out')
if (!scanPath || !boardPath || !outPath) {
  console.error('用法：node tools/export-fullmarket-weekly-returns.mjs --scan <biaotai-scan.json> --sector-board <sector-board.json> --out <output.json>')
  process.exit(2)
}

const scanAbs = resolveInput(scanPath)
const boardAbs = resolveInput(boardPath)
const outAbs = resolveInput(outPath)
const scanBytes = fs.readFileSync(scanAbs)
const scan = JSON.parse(scanBytes)
const board = JSON.parse(fs.readFileSync(boardAbs, 'utf8'))
if (scan.schema_version !== 1 || !String(scan.metadata?.rule_version ?? '').startsWith('v2-')) {
  throw new Error(`scan schema/rule 非 biaotai v2：schema=${scan.schema_version} rule=${scan.metadata?.rule_version}`)
}
if (scan.validation?.official_date_gate !== 'PASS' || scan.validation?.dual_market_price !== 'PASS') {
  throw new Error('biaotai scan 的日期或雙市場價格 gate 未 PASS')
}
if (board.window?.baseline_date !== scan.metadata?.price_start?.slice(0, 10)
  || board.window?.as_of !== scan.metadata?.week_end?.slice(0, 10)) {
  throw new Error('sector-board 與 biaotai scan 的 baseline/as-of 不一致')
}

const marketId = (name) => (name === '上市' ? 'twse' : name === '上櫃' ? 'tpex' : null)
const rows = (scan.evidence ?? []).map((item) => {
  const market = marketId(item.market)
  const adjusted = item.price?.adjusted_return_pct
  const raw = item.price?.raw_return_pct
  if (!market || !Number.isFinite(adjusted) || !Number.isFinite(raw)) {
    throw new Error(`逐檔 evidence 欄位不完整：${item.stock_id ?? '?'} ${item.market ?? '?'}`)
  }
  const actions = item.price?.corporate_actions ?? []
  return {
    security: {
      stock_id: item.stock_id,
      name: item.name,
      market,
      industry_code: item.industry_code ?? '',
      industry: item.industry || '其他',
    },
    published_return_pct: adjusted,
    debug_raw_return_pct: raw,
    return_basis: actions.length ? 'total_return_adjusted' : 'total_return',
    corporate_actions: actions,
  }
})

const ids = new Set()
for (const row of rows) {
  if (ids.has(row.security.stock_id)) throw new Error(`全市場名冊代號重複：${row.security.stock_id}`)
  ids.add(row.security.stock_id)
}
rows.sort((a, b) =>
  b.published_return_pct - a.published_return_pct
  || a.security.stock_id.localeCompare(b.security.stock_id))
rows.forEach((row, index) => { row.rank = index + 1 })

const counts = {
  twse_ordinary_count: board.universe?.twse?.endpoint_count,
  tpex_ordinary_count: board.universe?.tpex?.endpoint_count,
  twse_return_eligible_count: rows.filter((row) => row.security.market === 'twse').length,
  tpex_return_eligible_count: rows.filter((row) => row.security.market === 'tpex').length,
}
if (counts.twse_return_eligible_count !== board.universe?.twse?.return_eligible_count
  || counts.tpex_return_eligible_count !== board.universe?.tpex?.return_eligible_count) {
  throw new Error(`return eligible count 不一致：scan ${counts.twse_return_eligible_count}/${counts.tpex_return_eligible_count} vs board ${board.universe?.twse?.return_eligible_count}/${board.universe?.tpex?.return_eligible_count}`)
}

const output = {
  schema_version: 'fullmarket-weekly-returns/v1',
  episode: board.episode,
  window: {
    baseline_date: board.window.baseline_date,
    as_of: board.window.as_of,
    label: `${board.window.baseline_date}(Fri) close -> ${board.window.as_of}(Wed) close`,
    complete_week: false,
  },
  return_contract: {
    published_metric: 'published_return_pct',
    published_basis: 'total_return_adjusted_when_corporate_action_else_total_return',
    debug_only_metric: 'debug_raw_return_pct',
    candidate_scope: 'twse_and_tpex_four_digit_ordinary_full_market',
  },
  counts,
  source_scan: {
    path: path.relative(podcastDir, scanAbs),
    sha256: crypto.createHash('sha256').update(scanBytes).digest('hex'),
    rule_version: scan.metadata?.rule_version,
    generated_at_asia_taipei: scan.metadata?.generated_at_asia_taipei,
    official_date_gate: scan.validation?.official_date_gate,
    dual_market_price: scan.validation?.dual_market_price,
  },
  top_40: rows.slice(0, 40),
  bottom_15: rows.slice(-15),
  rows,
}

fs.mkdirSync(path.dirname(outAbs), { recursive: true })
fs.writeFileSync(outAbs, `${JSON.stringify(output, null, 2)}\n`)
console.log(`PASS: ${path.relative(podcastDir, outAbs)}`)
console.log(`  endpoint ordinary ${counts.twse_ordinary_count}/${counts.tpex_ordinary_count}`)
console.log(`  return eligible ${counts.twse_return_eligible_count}/${counts.tpex_return_eligible_count} = ${rows.length}`)
console.log(`  TOP1 ${rows[0].security.name} ${rows[0].published_return_pct.toFixed(6)}%｜BOTTOM1 ${rows.at(-1).security.name} ${rows.at(-1).published_return_pct.toFixed(6)}%`)
