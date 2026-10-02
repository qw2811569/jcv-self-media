// 「大小事後來呢」窗外資料規則的見證：用真實 EP56／EP58／EP60 開獎卡輸入重建。
// EP56（窗 2026-09-14 至 09-18）事後補進 09-24 收盤，與 EP58 開獎卡講成同一個奇鋐故事；新規則必須擋它，
// 而 EP58、EP60 只用窗內資料，照常可建。
import assert from 'node:assert/strict'
import path from 'node:path'
import test from 'node:test'

import crypto from 'node:crypto'
import { buildWeeklyTaiwanWatch, generateWeeklyTaiwanWatchCalendar, loadWeeklyTaiwanWatch, serializeJson } from './lib/weekly-taiwan-watch.mjs'

const podcastDir = path.resolve(import.meta.dirname, '..')
const scope = (ep) => path.join(podcastDir, ep, '上週大小事開獎')

test('EP56 開獎卡引用窗外 2026-09-24 資料：擋下', () => {
  assert.throws(() => buildWeeklyTaiwanWatch(loadWeeklyTaiwanWatch(scope('ep56'))), /只結算事件窗內已公布的資料：source twse-avc-20260924 發布於 2026-09-24/u)
})

test('EP58、EP60 開獎卡只用窗內資料：照常可建', () => {
  for (const ep of ['ep58', 'ep60']) {
    assert.doesNotThrow(() => buildWeeklyTaiwanWatch(loadWeeklyTaiwanWatch(scope(ep))), ep)
  }
})

// Codex R4 F3：把窗外來源的發布日改成 null、照 canonical 重生 calendar 與 hash，不能因此變成「窗內」。
test('EP56 窗外來源把發布日改成 null：改用取得時間當上界，仍擋下', () => {
  const input = loadWeeklyTaiwanWatch(scope('ep56'))
  const feed = structuredClone(input.feed)
  const end = input.editorial.window.end
  let nulled = 0
  for (const source of feed.sources) {
    if (typeof source.published_or_updated_at === 'string' && source.published_or_updated_at.slice(0, 10) > end) {
      source.published_or_updated_at = null
      nulled += 1
    }
  }
  assert.ok(nulled > 0, '原件至少有一份窗外來源')
  const feedRaw = serializeJson(feed)
  const calendar = generateWeeklyTaiwanWatchCalendar(feed, feedRaw)
  const calendarRaw = serializeJson(calendar)
  const editorial = { ...structuredClone(input.editorial), calendar_sha256: crypto.createHash('sha256').update(calendarRaw).digest('hex') }
  const forged = { ...input, feed, feedRaw, calendar, calendarRaw, editorial, editorialRaw: serializeJson(editorial) }
  assert.throws(() => buildWeeklyTaiwanWatch(forged), /未填發布日，取得時間 .* 又晚於事件窗 2026-09-18/u)
})
