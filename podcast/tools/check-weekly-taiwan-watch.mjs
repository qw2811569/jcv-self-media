#!/usr/bin/env node
// 每週事件圖卡：多 scope presence + facts/judgment binding + cover/fixed-role gate。

import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { checkWeeklyTaiwanWatch } from './lib/weekly-taiwan-watch-gate.mjs'

const toolsDir = path.dirname(fileURLToPath(import.meta.url))
const podcastDir = path.resolve(toolsDir, '..')
const episodeArg = process.argv[2]
const slotIndex = process.argv.indexOf('--slot')
const slot = slotIndex === -1 ? 'fri' : process.argv[slotIndex + 1]
const stageIndex = process.argv.indexOf('--stage')
const stage = stageIndex === -1 ? 'review' : process.argv[stageIndex + 1]

if (!episodeArg || !['review', 'release'].includes(stage)) {
  console.error('用法：node tools/check-weekly-taiwan-watch.mjs ep46 --slot fri --stage review|release')
  process.exit(2)
}

const result = checkWeeklyTaiwanWatch({
  podcastDir,
  episodeArg,
  slot,
  requireApproval: stage === 'release',
  runCardLint(html) {
    const run = spawnSync(process.execPath, [path.join(toolsDir, 'lint-deliverable.mjs'), html, '--profile', 'card'], {
      cwd: podcastDir,
      encoding: 'utf8',
    })
    return {
      ok: run.status === 0,
      message: `${run.stdout}${run.stderr}`.trim().split('\n').slice(0, 2).join('｜'),
    }
  },
})

if (!result.applicable) {
  console.log(result.lines[0])
  process.exit(0)
}
if (result.errors.length) {
  console.error(`FAIL: 每週事件圖卡 ${result.errors[0]}`)
  for (const error of result.errors.slice(1)) console.error(`  ${error}`)
  process.exit(1)
}
const stageLabel = stage === 'review'
  ? 'stage=review；技術檢查，不取代 release 簽核'
  : 'stage=release；含資料覆蓋與人工簽核'
console.log(`PASS: 每週事件圖卡 ${result.seriesCount} 組／${result.lines.length} 張與資料判讀綁定（${stageLabel}）`)
for (const line of result.lines) console.log(`  ${line}`)
