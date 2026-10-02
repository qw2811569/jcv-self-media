#!/usr/bin/env node
// 週三／週五共用的正文固定單元 CLI（備援稿、手寫快速稿用）：週三走 wednesday-sector-board，週五走 friday-fixed-units。
// 兩支 inspector 都要求 canonical 三段 heading；零段落的亂稿一律 BLOCK。
//   node tools/check-fixed-units.mjs ep61 --script <file> [--apply-anyway] [--verdict <out.json>]
// --verdict：檢查「正常跑完」才寫結構化結果（PASS／CONTENT_BLOCK＋稿件 SHA）。檢查器自己崩潰、語法錯、
// 逾時都不會留下這個檔，呼叫端據此分辨「稿不合格」與「檢查器壞了」，不靠 stdout 有沒有 BLOCK 字樣。
import crypto from 'node:crypto'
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
const verdictIndex = args.indexOf('--verdict')
const verdictPath = verdictIndex === -1 ? null : args[verdictIndex + 1]
if (!/^ep\d+$/u.test(episodeArg ?? '') || scriptIndex === -1 || !args[scriptIndex + 1]) {
  console.error('用法：node tools/check-fixed-units.mjs ep<N> --script <稿件路徑> [--apply-anyway] [--verdict <out.json>]')
  process.exit(2)
}
if (verdictIndex !== -1 && !verdictPath) {
  console.error('--verdict 需要輸出路徑')
  process.exit(2)
}
const writeVerdict = (status, issues) => {
  if (!verdictPath) return
  const tmp = `${verdictPath}.${process.pid}.tmp`
  fs.writeFileSync(tmp, `${JSON.stringify({ protocol: 'fixed-units-verdict/v1', episode: episodeArg, slot_type: base.slotType,
    script_sha256: crypto.createHash('sha256').update(scriptBytes).digest('hex'), status, issues }, null, 2)}\n`)
  fs.renameSync(tmp, verdictPath)
}
const base = loadEpisodeContract({ podcastDir, episodeArg })
const floor = base.slotType === 'fri' ? FRIDAY_FIXED_UNIT_FIRST_EPISODE : WEDNESDAY_FIXED_UNIT_FIRST_EPISODE
const contract = args.includes('--apply-anyway') ? { ...base, episode: Math.max(base.episode, floor) } : base
const scriptBytes = fs.readFileSync(path.resolve(args[scriptIndex + 1]))
const script = scriptBytes.toString('utf8')
const inspect = base.slotType === 'fri' ? inspectFridayFixedUnits : inspectWednesdayFixedUnits
const result = inspect({ script, contract, podcastDir })
if (!result.applicable) {
  // 集型不適用是設定問題，重寫稿不會變好：記 NOT_APPLICABLE，呼叫端當檢查器問題處理。
  writeVerdict('NOT_APPLICABLE', [])
  console.log(`BLOCKED ${episodeArg}：不是適用的週三／週五集（${base.slotType}），無正文檢查可跑`)
  process.exit(1)
}
for (const issue of result.issues) console.log(`  BLOCK: ${issue}`)
console.log(`${result.issues.length ? 'BLOCKED' : 'PASS'} ${episodeArg} ${base.slotType} 固定單元`)
writeVerdict(result.issues.length ? 'CONTENT_BLOCK' : 'PASS', result.issues)
process.exit(result.issues.length ? 1 : 0)
