#!/usr/bin/env node
import assert from 'node:assert/strict'
import test from 'node:test'

import { sourceMemberships, sourceTag, validateSourceMemberships } from './scorecard-sources.mjs'

test('緯創的雙來源不能被 A 級顯示組吃掉', () => {
  const memberships = sourceMemberships('真重疊 + 5-28 A 級')
  assert.deepEqual(memberships, ['overlap', 'a-grade'])
  assert.equal(sourceTag(memberships), '真重疊｜A級')
})

test('單一來源不印多來源 tag', () => {
  assert.deepEqual(sourceMemberships('真重疊'), ['overlap'])
  assert.deepEqual(sourceMemberships('5-28 A 級'), ['a-grade'])
  assert.deepEqual(sourceMemberships('創意圖卡 ABF 第3層'), ['guc-chain'])
  assert.equal(sourceTag(['overlap']), '')
})

test('未知來源與未定義的多來源組合要 fail closed', () => {
  assert.throws(() => sourceMemberships('朋友口袋名單'), /未知對帳單來源/)
  assert.throws(() => validateSourceMemberships(['overlap', 'overlap']), /不得重複/)
  assert.throws(() => sourceTag(['overlap', 'guc-chain']), /沒有公開 tag/)
})
