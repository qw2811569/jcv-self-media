#!/usr/bin/env node
// 週三／週五共用的正文固定單元 CLI（備援稿、手寫快速稿用）：週三走 wednesday-sector-board，週五走 friday-fixed-units。
// 兩支 inspector 都要求 canonical 三段 heading；零段落的亂稿一律 BLOCK。
//   node tools/check-fixed-units.mjs ep61 --script <file> [--apply-anyway]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { loadEpisodeContract } from './lib/episode-contract.mjs'
import { FRIDAY_FIXED_UNIT_FIRST_EPISODE, inspectFridayFixedUnits } from './lib/friday-fixed-units.mjs'
import { WEDNESDAY_FIXED_UNIT_FIRST_EPISODE, inspectWednesdayFixedUnits } from './lib/wednesday-sector-board.mjs'

const podcastDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const episodeArg = args[0]
const scriptIndex = args.indexOf('--script')
if (!/^ep\d+$/u.test(episodeArg ?? '') || scriptIndex === -1 || !args[scriptIndex + 1]) {
  console.error('用法：node tools/check-fixed-units.mjs ep<N> --script <稿件路徑> [--apply-anyway]')
  process.exit(2)
}
const base = loadEpisodeContract({ podcastDir, episodeArg })
const floor = base.slotType === 'fri' ? FRIDAY_FIXED_UNIT_FIRST_EPISODE : WEDNESDAY_FIXED_UNIT_FIRST_EPISODE
const contract = args.includes('--apply-anyway') ? { ...base, episode: Math.max(base.episode, floor) } : base
const script = fs.readFileSync(path.resolve(args[scriptIndex + 1]), 'utf8')
const inspect = base.slotType === 'fri' ? inspectFridayFixedUnits : inspectWednesdayFixedUnits
const result = inspect({ script, contract, podcastDir })
if (!result.applicable) {
  console.log(`BLOCKED ${episodeArg}：不是適用的週三／週五集（${base.slotType}），無正文檢查可跑`)
  process.exit(1)
}
for (const issue of result.issues) console.log(`  BLOCK: ${issue}`)
console.log(`${result.issues.length ? 'BLOCKED' : 'PASS'} ${episodeArg} ${base.slotType} 固定單元`)
process.exit(result.issues.length ? 1 : 0)
