#!/usr/bin/env node
// 把上游 machine feed 轉成 canonical calendar。calendar.json 不接受人工維護。

import fs from 'node:fs'
import path from 'node:path'

import { episodeContext, parseValueArgs } from './lib/episode-artifacts.mjs'
import {
  CALENDAR_FILE,
  generateWeeklyTaiwanWatchCalendar,
  loadWeeklyTaiwanWatchFeed,
  serializeJson,
  SERIES_DIR_NAME,
} from './lib/weekly-taiwan-watch.mjs'

const usage = [
  '用法：node tools/collect-weekly-taiwan-watch-calendar.mjs --episode ep46',
  '      [--series-dir <dir>] [--out <calendar.json>]',
].join('\n')

let cli
let episode
try {
  cli = parseValueArgs(process.argv.slice(2), ['--episode', '--series-dir', '--out'])
  if (!cli.episode) throw new Error('缺 --episode')
  episode = episodeContext(cli.episode)
} catch (error) {
  console.error(`${error.message}\n${usage}`)
  process.exit(2)
}

const seriesDir = cli['series-dir']
  ? path.resolve(process.cwd(), cli['series-dir'])
  : path.join(episode.dir, SERIES_DIR_NAME)
const outPath = cli.out ? path.resolve(process.cwd(), cli.out) : path.join(seriesDir, CALENDAR_FILE)

try {
  const { feed, feedRaw } = loadWeeklyTaiwanWatchFeed(seriesDir)
  if (feed.episode !== episode.label) {
    throw new Error(`calendar-feed episode 必須 ${episode.label}，目前 ${feed.episode}`)
  }
  const calendar = generateWeeklyTaiwanWatchCalendar(feed, feedRaw)
  fs.writeFileSync(outPath, serializeJson(calendar))
  console.log(`COLLECTED: ${path.relative(process.cwd(), outPath)}`)
  console.log(`  coverage=${calendar.generation.coverage}｜candidates=${calendar.generation.candidate_count}｜emitted=${calendar.generation.emitted_count}`)
} catch (error) {
  console.error(`COLLECT FAIL: ${error.message}`)
  process.exit(1)
}
