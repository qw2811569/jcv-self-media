#!/usr/bin/env node
// 手寫／快速稿也要過同一支週五固定單元檢查（自動 lane 卡住時，人或模型直接寫的稿
// 過去完全不經任何 checker——EP60 的漏段就是從這條旁路出去的）。
//   node tools/check-friday-fixed-units.mjs ep61 --script ep61/draft.md
//   node tools/check-friday-fixed-units.mjs ep60 --script <file> --apply-anyway   # EP60 以前的回溯見證
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { loadEpisodeContract } from './lib/episode-contract.mjs'
import { FRIDAY_FIXED_UNIT_FIRST_EPISODE, inspectFridayFixedUnits } from './lib/friday-fixed-units.mjs'

const podcastDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const episodeArg = args[0]
const scriptIndex = args.indexOf('--script')
if (!/^ep\d+$/u.test(episodeArg ?? '') || scriptIndex === -1 || !args[scriptIndex + 1]) {
  console.error('用法：node tools/check-friday-fixed-units.mjs ep<N> --script <稿件路徑> [--apply-anyway]')
  process.exit(2)
}
const base = loadEpisodeContract({ podcastDir, episodeArg })
const contract = args.includes('--apply-anyway')
  ? { ...base, episode: Math.max(base.episode, FRIDAY_FIXED_UNIT_FIRST_EPISODE) }
  : base
const script = fs.readFileSync(path.resolve(args[scriptIndex + 1]), 'utf8')
const result = inspectFridayFixedUnits({ script, contract, podcastDir })
if (!result.applicable) {
  console.log(`SKIP：${episodeArg} 不是 EP${FRIDAY_FIXED_UNIT_FIRST_EPISODE}+ 週五集（回溯見證加 --apply-anyway）`)
  process.exit(0)
}
for (const issue of result.issues) console.log(`  BLOCK: ${issue}`)
console.log(`${result.issues.length ? 'BLOCKED' : 'PASS'} ${episodeArg} 週五固定單元 ${JSON.stringify(result.details)}`)
process.exit(result.issues.length ? 1 : 0)
