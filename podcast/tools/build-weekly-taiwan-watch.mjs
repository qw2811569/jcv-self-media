#!/usr/bin/env node
// 把機器 calendar facts 與人工 watch 判讀合併成唯一 card-data。
// review 階段允許 pending，release 階段必須有兩位 reviewer 核准。

import fs from 'node:fs'
import path from 'node:path'

import { episodeContext, parseValueArgs } from './lib/episode-artifacts.mjs'
import {
  buildWeeklyTaiwanWatch,
  CARD_DATA_FILE,
  loadWeeklyTaiwanWatch,
  serializeJson,
  seriesRolesFromCards,
  SERIES_DIR_NAME,
  assertWeeklyTaiwanWatchEpisode,
} from './lib/weekly-taiwan-watch.mjs'

const usage = [
  '用法：node tools/build-weekly-taiwan-watch.mjs --episode ep46 --stage review|release',
  '      [--series-dir <dir>] [--out <card-data.json>]',
].join('\n')

let cli
let episode
try {
  cli = parseValueArgs(process.argv.slice(2), ['--episode', '--stage', '--series-dir', '--out'])
  if (!cli.episode) throw new Error('缺 --episode')
  if (!['review', 'release'].includes(cli.stage)) throw new Error('--stage 必須 review 或 release')
  episode = episodeContext(cli.episode)
} catch (error) {
  console.error(`${error.message}\n${usage}`)
  process.exit(2)
}

const seriesDir = cli['series-dir']
  ? path.resolve(process.cwd(), cli['series-dir'])
  : path.join(episode.dir, SERIES_DIR_NAME)
const outPath = cli.out ? path.resolve(process.cwd(), cli.out) : path.join(seriesDir, CARD_DATA_FILE)

try {
  const input = loadWeeklyTaiwanWatch(seriesDir)
  assertWeeklyTaiwanWatchEpisode(input, episode.label)
  const data = buildWeeklyTaiwanWatch(input, { requireApproval: cli.stage === 'release' })
  const seriesRoles = seriesRolesFromCards(data.cards)
  fs.writeFileSync(outPath, serializeJson(data))
  console.log(`BUILT: ${path.relative(process.cwd(), outPath)}（stage=${cli.stage}）`)
  console.log(`  1/${seriesRoles.length} ${data.cover.date_range}｜${data.cover.headline}`)
  for (const card of data.cards) {
    console.log(`  ${card.index}/${seriesRoles.length} ${card.date_label}｜${card.time_label ?? card.uncertainty ?? '日期事件'}｜${card.title}`)
  }
} catch (error) {
  console.error(`BUILD FAIL: ${error.message}`)
  process.exit(1)
}
