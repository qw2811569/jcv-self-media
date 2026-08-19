#!/usr/bin/env node
// 共用 renderer：讀 canonical card-data，產單一 HTML 與「封面 + 四事件」1080x1080 PNG。

import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import { chromium } from 'playwright'

import { episodeContext, parseValueArgs, playwrightLaunchOptions } from './lib/episode-artifacts.mjs'
import {
  buildWeeklyTaiwanWatch,
  CARD_DATA_FILE,
  loadWeeklyTaiwanWatch,
  serializeJson,
  seriesCardFilename,
  seriesHtmlFilename,
  SERIES_DIR_NAME,
  SERIES_ROLES,
  assertWeeklyTaiwanWatchEpisode,
} from './lib/weekly-taiwan-watch.mjs'
import { renderWeeklyTaiwanWatchHtml } from './lib/weekly-taiwan-watch-render.mjs'

const usage = [
  '用法：node tools/render-weekly-taiwan-watch.mjs --episode ep46 --stage review|release',
  '      [--series-dir <dir>] [--out-dir <dir>]',
].join('\n')

let cli
let episode
try {
  cli = parseValueArgs(process.argv.slice(2), ['--episode', '--stage', '--series-dir', '--out-dir'])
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
const outDir = cli['out-dir'] ? path.resolve(process.cwd(), cli['out-dir']) : seriesDir
const cardDataPath = path.join(seriesDir, CARD_DATA_FILE)

try {
  const input = loadWeeklyTaiwanWatch(seriesDir)
  assertWeeklyTaiwanWatchEpisode(input, episode.label)
  const expected = buildWeeklyTaiwanWatch(input, { requireApproval: cli.stage === 'release' })
  if (!fs.existsSync(cardDataPath)) throw new Error(`缺 ${cardDataPath}，先跑 build-weekly-taiwan-watch.mjs`)
  const actualRaw = fs.readFileSync(cardDataPath, 'utf8')
  let actual
  try { actual = JSON.parse(actualRaw) } catch (error) { throw new Error(`card-data.json 不是合法 JSON：${error.message}`) }
  assert.deepStrictEqual(actual, expected, 'card-data.json 與 feed + calendar + editorial 重算不一致')
  if (actualRaw !== serializeJson(expected)) throw new Error('card-data.json 格式或尾端換行不是 canonical 輸出')

  fs.mkdirSync(outDir, { recursive: true })
  const html = renderWeeklyTaiwanWatchHtml(expected, { reviewStatus: input.editorial.review.status })
  const htmlPath = path.join(outDir, seriesHtmlFilename(episode.label))
  fs.writeFileSync(htmlPath, html)

  const browser = await chromium.launch(playwrightLaunchOptions(chromium))
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 1200 }, deviceScaleFactor: 1 })
    await page.goto(`file://${htmlPath}`, { waitUntil: 'networkidle' })
    await page.evaluate(() => document.fonts?.ready)
    const cards = page.locator('.card')
    if (await cards.count() !== SERIES_ROLES.length) {
      throw new Error(`HTML 卡數不是 ${SERIES_ROLES.length}：${await cards.count()}`)
    }
    for (const card of [expected.cover, ...expected.cards]) {
      const locator = cards.nth(card.index - 1)
      const box = await locator.boundingBox()
      if (!box || Math.round(box.width) !== 1080 || Math.round(box.height) !== 1080) {
        throw new Error(`card ${card.index} CSS 尺寸不是 1080x1080`)
      }
      const out = path.join(outDir, seriesCardFilename(episode.label, card.index, card.role))
      await locator.screenshot({ path: out, animations: 'disabled' })
      const label = card.role === 'cover' ? `${card.date_range}｜${card.headline}` : `${card.date_label}｜${card.title}`
      console.log(`  ${card.index}/${SERIES_ROLES.length} ${label}｜${path.basename(out)}`)
    }
  } finally {
    await browser.close()
  }
  console.log(`RENDERED: ${path.relative(process.cwd(), htmlPath)}（stage=${cli.stage}）`)
} catch (error) {
  console.error(`RENDER FAIL: ${error.message}`)
  process.exit(1)
}
