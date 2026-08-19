#!/usr/bin/env node
import assert from 'node:assert/strict'
import test from 'node:test'

import { parseEpisodeArg } from './slot-params.mjs'

// 集數命名一律 ep 開頭（用戶 2026-07-29 定）。裸數字要擋下並指回規範，
// 不是默默接受——默默接受就是讓兩種寫法並存，runner spawn 時遲早混用。
test('集號參數一律 ep 開頭；裸數字要擋並指回規範', () => {
  assert.equal(parseEpisodeArg('ep42'), 42)
  assert.throws(() => parseEpisodeArg('42'), /ep42/)
})
