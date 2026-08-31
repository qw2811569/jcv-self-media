import assert from 'node:assert/strict'
import test from 'node:test'

import {
  artifactPaths,
  cardRoleProjectionFromArtifacts,
  normalizeArtifactRel,
} from './card-role-projection.mjs'

test('artifactPaths 遞迴攤平 deliverables role 的字串路徑', () => {
  assert.deepEqual(
    artifactPaths({ html: './cards/card.html', cards: { cover: 'cards/cover.png' }, ignored: null }),
    ['./cards/card.html', 'cards/cover.png'],
  )
})

test('normalizeArtifactRel 只接受 episode-relative POSIX 路徑', () => {
  assert.equal(normalizeArtifactRel('./cards/card.html'), 'cards/card.html')
  assert.equal(normalizeArtifactRel('cards/../cards/card.html'), 'cards/card.html')
  for (const invalid of ['', '/abs/card.html', '../escape.html', 'cards\\card.html', null]) {
    assert.equal(normalizeArtifactRel(invalid), null)
  }
})

test('role projection 先正規化路徑再建立唯一 role mapping', () => {
  const result = cardRoleProjectionFromArtifacts(
    ['cards/card.html'],
    { weekly_taiwan_watch: { html: './cards/card.html', cover: 'cards/cover.png' } },
  )
  assert.deepEqual(result, {
    mapping: { 'cards/card.html': 'weekly_taiwan_watch' },
    errors: [],
  })
})

test('role projection 對缺 role fail closed', () => {
  const result = cardRoleProjectionFromArtifacts(['cards/card.html'], {})
  assert.deepEqual(result.mapping, {})
  assert.deepEqual(result.errors, [
    'cards/card.html 必須恰好對應一個 deliverables role，實際 0 個',
  ])
})

test('role projection 對同一 artifact 的多重 role fail closed', () => {
  const result = cardRoleProjectionFromArtifacts(
    ['cards/card.html'],
    {
      weekly_taiwan_watch: './cards/card.html',
      weekly_event_review: 'cards/card.html',
    },
  )
  assert.deepEqual(result.mapping, {})
  assert.deepEqual(result.errors, [
    'cards/card.html 必須恰好對應一個 deliverables role，實際 2 個：weekly_event_review、weekly_taiwan_watch',
  ])
})

test('role projection 不得忽略其他 role 的非法 artifact path', () => {
  const result = cardRoleProjectionFromArtifacts(
    ['cards/card.html'],
    {
      weekly_taiwan_watch: './cards/card.html',
      weekly_event_review: '/tmp/not-an-episode-artifact.html',
    },
  )
  assert.deepEqual(result.mapping, { 'cards/card.html': 'weekly_taiwan_watch' })
  assert.deepEqual(result.errors, [
    'deliverables.weekly_event_review 含不合法 artifact path："/tmp/not-an-episode-artifact.html"',
  ])
})

test('role projection 不得把 number 或 boolean leaf 當成不存在', () => {
  const result = cardRoleProjectionFromArtifacts(
    ['cards/card.html'],
    {
      weekly_taiwan_watch: './cards/card.html',
      weekly_event_review: { count: 123, enabled: false, optional: null },
    },
  )
  assert.deepEqual(result.mapping, { 'cards/card.html': 'weekly_taiwan_watch' })
  assert.deepEqual(result.errors, [
    'deliverables.weekly_event_review 含非路徑 artifact value：123',
    'deliverables.weekly_event_review 含非路徑 artifact value：false',
  ])
})
