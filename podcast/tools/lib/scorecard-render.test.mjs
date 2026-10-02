#!/usr/bin/env node
import assert from 'node:assert/strict'
import path from 'node:path'
import test from 'node:test'

import { addCalendarDays, cardDateLabel, weeklyScorecardOutputDirectory } from './episode-artifacts.mjs'
import {
  assertHeaderFits,
  assertNoInternalTrackingStatusCopy,
  assertWeeklyEventPublicDisplay,
  layoutHeadroom,
  statusLabel,
  weekWindowLabel,
} from './scorecard-render.mjs'

test('本週窗口固定補零成 MM/DD，寬度才不隨月份跳動', () => {
  assert.equal(weekWindowLabel({ week_start: '2026-07-21', end: '2026-07-28' }), '07/21–07/28')
})

test('內部 status 可留在資料層，但三種狀態在公開卡一律不印', () => {
  const row = { status_label: 'Watch' }
  assert.equal(statusLabel('主攻'), '')
  assert.equal(statusLabel('Watch'), '')
  assert.equal(statusLabel('Radar'), '')
  const renderedRowHtml = `<div class="tr">${statusLabel(row.status_label)}</div>`
  assert.doesNotMatch(renderedRowHtml, /主攻|Watch|Radar|觀察中|候補區/)
  assert.equal(row.status_label, 'Watch')
})

test('未知 status_label 要 throw，不得靜默當成不印', () => {
  assert.throws(() => statusLabel('主力'), /未知 status_label：主力/)
  assert.throws(() => statusLabel(undefined), /未知 status_label/)
})

test('公開卡面只保留持倉揭露，不得洩漏任何內部分級文案', () => {
  assert.equal(assertNoInternalTrackingStatusCopy('<span class="marker hold">持倉</span>'), true)
  for (const leaked of [
    '主攻',
    'Watch',
    'Radar',
    '觀察中',
    '候補區',
    '主力追蹤中',
    '分級直讀權威池',
    '等訊號',
    '還沒到進場條件',
  ]) {
    assert.throws(
      () => assertNoInternalTrackingStatusCopy(`<div>${leaked}</div>`),
      new RegExp(leaked),
    )
  }
})

test('每週對帳單預設歸到系列子目錄，顯式 out-dir 仍照 caller 指定', () => {
  const context = { dir: path.join('/tmp', 'podcast', 'ep51') }
  assert.equal(
    weeklyScorecardOutputDirectory(null, context),
    path.join(context.dir, '每週對帳單'),
  )
  assert.equal(
    weeklyScorecardOutputDirectory('/tmp/scorecard-preview', context),
    '/tmp/scorecard-preview',
  )
})

test('下一次對帳 checkpoint 由截止日推七天並重算完整星期', () => {
  assert.equal(cardDateLabel(addCalendarDays('2026-09-01', 7)), '2026-09-08(Tue)')
})

test('公司行動只在抬頭交代還原口徑，個股列不得再塞小字', () => {
  assert.equal(assertWeeklyEventPublicDisplay({
    html: '<div>除權息還原</div><div class="tr">宏捷科</div>',
    hasWeeklyCapitalAction: true,
  }), true)
  assert.throws(() => assertWeeklyEventPublicDisplay({
    html: '<div>除權息還原</div><div class="tr"><div class="event">本週報酬已含息</div></div>',
    hasWeeklyCapitalAction: true,
  }), /不得在個股列重複顯示公司行動小字/)
  assert.throws(() => assertWeeklyEventPublicDisplay({
    html: '<div class="tr">宏捷科</div>',
    hasWeeklyCapitalAction: true,
  }), /抬頭缺「除權息還原」/)
})

test('抬頭餘裕不足一個字寬就要擋，不能等到真的被裁才叫', () => {
  assert.throws(
    () => assertHeaderFits({ textWidth: 950, availableWidth: 960, text: '抬頭' }),
    /餘裕只剩 10px/
  )
})

test('真的溢出時訊息要講溢出幾 px，不是講餘裕', () => {
  assert.throws(
    () => assertHeaderFits({ textWidth: 1000, availableWidth: 960, text: '抬頭' }),
    /抬頭橫向溢出 40px（會被裁掉）/
  )
})

test('餘裕剛好到門檻就放行，並回傳餘裕值（現況 937/960 = 23px）', () => {
  assert.equal(assertHeaderFits({ textWidth: 945, availableWidth: 960 }), 15)
  assert.equal(assertHeaderFits({ textWidth: 937, availableWidth: 960 }), 23)
})

// 實測 EP41：legend 的 auto margin 只吸得掉 18.34px，而一列 88px。
// 也就是追蹤池再加一檔，卡就產不出來（legend 被推出卡外，gen throw）。
// 這個數字現在沒有任何地方印出來，換股當天才會發現。
test('版面剩餘容量要算得出來：餘裕 18.34px、列高 88px = 再也吃不下一檔', () => {
  assert.equal(layoutHeadroom({ slackPx: 18.34, rowHeightPx: 88 }), 0)
})

test('餘裕夠時算得出還吃得下幾檔（向下取整，不要樂觀進位）', () => {
  assert.equal(layoutHeadroom({ slackPx: 200, rowHeightPx: 88 }), 2)
  assert.equal(layoutHeadroom({ slackPx: 175.9, rowHeightPx: 88 }), 1)
})
