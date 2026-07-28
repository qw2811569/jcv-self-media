#!/usr/bin/env node
import assert from 'node:assert/strict'
import test from 'node:test'

import { assertHeaderFits, statusLabel, weekWindowLabel } from './scorecard-render.mjs'

test('本週窗口固定補零成 MM/DD，寬度才不隨月份跳動', () => {
  assert.equal(weekWindowLabel({ week_start: '2026-07-21', end: '2026-07-28' }), '07/21–07/28')
})

test('主攻是池子的預設狀態，卡面不印（每檔都掛等於沒說話）', () => {
  assert.equal(statusLabel('主攻'), '')
})

test('偏離預設的兩種要印出中文標籤', () => {
  assert.equal(statusLabel('Watch'), '觀察中')
  assert.equal(statusLabel('Radar'), '候補區')
})

test('未知 status_label 要 throw，不得靜默當成不印', () => {
  assert.throws(() => statusLabel('主力'), /未知 status_label：主力/)
  assert.throws(() => statusLabel(undefined), /未知 status_label/)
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
