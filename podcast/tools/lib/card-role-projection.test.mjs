import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import {
  artifactPaths,
  cardRoleProjectionFromArtifacts,
  normalizeArtifactRel,
} from './card-role-projection.mjs'
import { buildManifest } from './episode-contract.mjs'
import { checkWeeklyTaiwanWatch } from './weekly-taiwan-watch-gate.mjs'

const productionTypesRaw = fs.readFileSync(new URL('../episode-types.json', import.meta.url), 'utf8')

function generatedPlannedManifest() {
  // Use the real contract producer and canonical type; only the episode registry is synthetic.
  const registry = { air_date: '2026-09-04' }
  const hash = (text) => createHash('sha256').update(text).digest('hex')
  return buildManifest({
    episode: 52,
    episodeArg: 'ep52',
    slotType: 'fri',
    registry,
    type: JSON.parse(productionTypesRaw).types.fri,
    sources: {
      episodeTypes: { sha256: hash(productionTypesRaw) },
      episodeRegistry: { sha256: hash(JSON.stringify(registry)) },
    },
  })
}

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

test('role projection 接受真 contract producer 的 planned metadata，但只映射已具體化的角色', () => {
  const manifest = generatedPlannedManifest()
  assert.deepEqual(manifest.artifacts.weekly_event_review, {
    status: 'planned', scope_id: 'weekly_event_review', since_episode: 48,
  })
  manifest.artifacts.weekly_taiwan_watch = {
    html: 'cards/card.html', cards: { cover: 'cards/cover.png' },
  }
  const before = structuredClone(manifest)
  assert.deepEqual(cardRoleProjectionFromArtifacts(
    ['cards/card.html', 'cards/cover.png'], manifest.artifacts,
  ), {
    mapping: {
      'cards/card.html': 'weekly_taiwan_watch',
      'cards/cover.png': 'weekly_taiwan_watch',
    },
    errors: [],
  })
  assert.deepEqual(manifest, before)
})

test('planned 是零 paths：真卡與 metadata 字串都不能取得角色', () => {
  const { artifacts } = generatedPlannedManifest()
  const cards = ['cards/card.html', 'planned', 'weekly_taiwan_watch']
  const result = cardRoleProjectionFromArtifacts(cards, artifacts)
  assert.deepEqual(result.mapping, {})
  assert.deepEqual(result.errors, [...cards].sort().map((rel) => (
    `${rel} 必須恰好對應一個 deliverables role，實際 0 個`
  )))
})

const planned = { status: 'planned', scope_id: 'weekly_event_review', since_episode: 48 }
for (const [name, value] of [
  ['多出 HTML', { ...planned, html: 'cards/unowned.html' }],
  ['多出 number', { ...planned, count: 1 }],
  ['scope_id 不等於 role', { ...planned, scope_id: 'cards/unowned.html' }],
  ['缺 scope_id', { status: 'planned', since_episode: 48 }],
  ['缺 since_episode', { status: 'planned', scope_id: 'weekly_event_review' }],
  ['since_episode 字串', { ...planned, since_episode: '48' }],
  ['since_episode 負數', { ...planned, since_episode: -48 }],
  ['since_episode 零', { ...planned, since_episode: 0 }],
  ['since_episode 小數', { ...planned, since_episode: 48.5 }],
  ['since_episode null', { ...planned, since_episode: null }],
  ['since_episode boolean', { ...planned, since_episode: true }],
  ['array planned', [planned, 'cards/unowned.html']],
  ['巢狀 planned', { nested: planned, html: 'cards/unowned.html' }],
  ['巢狀全字串偽裝 paths', { nested: { ...planned, scope_id: 'cards/unowned.html', since_episode: '48' } }],
  ['合併 key 與繼承欄位偽裝 exact keys', Object.assign(Object.create(planned), { 'scope_id,since_episode,status': 'none' })],
]) {
  test(`role projection 拒絕 malformed planned：${name}，不得授予本 role`, () => {
    const result = cardRoleProjectionFromArtifacts(
      ['cards/card.html', 'cards/unowned.html'],
      { weekly_taiwan_watch: 'cards/card.html', weekly_event_review: value },
    )
    assert.deepEqual(result.mapping, { 'cards/card.html': 'weekly_taiwan_watch' })
    assert.deepEqual(result.errors, [
      'deliverables.weekly_event_review planned placeholder 必須是頂層 exact status/scope_id/since_episode metadata，且 scope_id 等於 role、since_episode 為正整數',
      'cards/unowned.html 必須恰好對應一個 deliverables role，實際 0 個',
    ])
  })
}

test('planned metadata 相容性不把週更事件 release 缺件洗成 PASS', (t) => {
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'card-role-planned-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  fs.mkdirSync(path.join(podcastDir, 'tools'))
  fs.mkdirSync(path.join(podcastDir, 'ep52'))
  fs.writeFileSync(path.join(podcastDir, 'tools', 'episode-types.json'), productionTypesRaw)
  fs.writeFileSync(path.join(podcastDir, 'ep52', 'deliverables.json'), JSON.stringify(generatedPlannedManifest()))
  const result = checkWeeklyTaiwanWatch({
    podcastDir,
    episodeArg: 'ep52',
    slot: 'fri',
    requireApproval: true,
    runCardLint() { assert.fail('planned release 必須在讀取卡片或 lint 前拒絕') },
  })
  assert.deepEqual(result.errors, [
    'weekly_taiwan_watch 仍是 planned；錄前合法，但 final release 必須換成完整 descriptor',
    'weekly_event_review 仍是 planned；錄前合法，但 final release 必須換成完整 descriptor',
  ])
})
