// 「大小事後來呢」窗外資料規則的見證：用真實 EP56／EP58／EP60 開獎卡輸入重建。
// EP56（窗 2026-09-14 至 09-18）事後補進 09-24 收盤，與 EP58 開獎卡講成同一個奇鋐故事；新規則必須擋它，
// 而 EP58、EP60 只用窗內資料，照常可建。
import assert from 'node:assert/strict'
import path from 'node:path'
import test from 'node:test'

import { buildWeeklyTaiwanWatch, loadWeeklyTaiwanWatch } from './lib/weekly-taiwan-watch.mjs'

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
