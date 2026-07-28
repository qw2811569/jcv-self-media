#!/usr/bin/env node
import assert from 'node:assert/strict'
import {
  copyFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import test, { after } from 'node:test'

const toolsDir = path.dirname(fileURLToPath(import.meta.url))
const podcastDir = path.dirname(toolsDir)
const repoRoot = path.resolve(toolsDir, '../../../..')
const scratch = mkdtempSync(path.join(tmpdir(), 'ep-check-all-cli-'))
after(() => rmSync(scratch, { recursive: true, force: true }))

function link(source, target, type) {
  mkdirSync(path.dirname(target), { recursive: true })
  symlinkSync(source, target, type)
}

function createCase(name, { includeMarketPack, includeSectorBoard }) {
  const caseRoot = path.join(scratch, name)
  const isolatedPodcastDir = path.join(caseRoot, 'docs/self-media/podcast')
  const isolatedToolsDir = path.join(isolatedPodcastDir, 'tools')
  const isolatedEpisodeDir = path.join(isolatedPodcastDir, 'ep39')

  mkdirSync(isolatedPodcastDir, { recursive: true })
  cpSync(toolsDir, isolatedToolsDir, { recursive: true })
  link(path.join(repoRoot, 'node_modules'), path.join(caseRoot, 'node_modules'), 'dir')
  link(path.join(repoRoot, '.tmp'), path.join(caseRoot, '.tmp'), 'dir')
  link(path.join(podcastDir, 'data'), path.join(isolatedPodcastDir, 'data'), 'dir')
  link(
    path.join(podcastDir, 'voice-profile-奎叔.md'),
    path.join(isolatedPodcastDir, 'voice-profile-奎叔.md'),
    'file',
  )
  mkdirSync(path.join(isolatedPodcastDir, '.cache'))

  for (const episode of ['ep32', 'ep34', 'ep36', 'ep38', 'ep40']) {
    link(path.join(podcastDir, episode), path.join(isolatedPodcastDir, episode), 'dir')
  }

  mkdirSync(isolatedEpisodeDir)
  for (const entry of readdirSync(path.join(podcastDir, 'ep39'), { withFileTypes: true })) {
    if (entry.name.endsWith('.mp3')) continue
    const source = path.join(podcastDir, 'ep39', entry.name)
    const target = path.join(isolatedEpisodeDir, entry.name)
    if (entry.isDirectory()) cpSync(source, target, { recursive: true })
    else copyFileSync(source, target)
  }

  if (includeMarketPack) {
    link(
      path.join(podcastDir, 'ep41/market-pack.json'),
      path.join(isolatedEpisodeDir, 'market-pack.json'),
      'file',
    )
  }
  if (includeSectorBoard) {
    link(
      path.join(podcastDir, 'ep41/sector-board.json'),
      path.join(isolatedEpisodeDir, 'sector-board.json'),
      'file',
    )
  }

  const asOf = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Taipei',
    dateStyle: 'short',
  }).format(new Date())
  const trackingDir = path.join(caseRoot, 'docs/podcast')
  mkdirSync(trackingDir, { recursive: true })
  writeFileSync(
    path.join(trackingDir, 'tracking-universe.md'),
    `---
last_updated: ${asOf}
last_reviewed: ${asOf}
reviewed_by: cli-fixture
content_hash: cli-fixture-v1
reviewed_roster_hash: cli-fixture-v1
---

# CLI fixture

event_horizon: 2099-12-31
`,
  )

  return { isolatedPodcastDir, isolatedToolsDir }
}

function runMissingWedArtifact(name, options) {
  const { isolatedPodcastDir, isolatedToolsDir } = createCase(name, options)
  const checker = path.join(isolatedToolsDir, 'ep-deliverables.check-all.mjs')
  const result = spawnSync(process.execPath, [checker, 'ep39', '--slot', 'wed'], {
    cwd: isolatedPodcastDir,
    encoding: 'utf8',
    timeout: 30_000,
  })
  return { ...result, all: `${result.stdout}${result.stderr}` }
}

test('missing required market-pack is explicitly BLOCKED by the CLI', () => {
  const result = runMissingWedArtifact('market-pack-missing', {
    includeMarketPack: false,
    includeSectorBoard: true,
  })

  assert.equal(result.status, 1, result.all)
  assert.match(result.all, /❌ 大盤 pack（尚未接上）/)
  assert.match(result.all, /✅ 族群榜（候選源／母體 code-set／領軍證據／斷言 parity）/)
  assert.match(result.all, /FAIL: 1\/\d+ 關未過 — 大盤 pack（尚未接上）/)
})

test('missing required sector-board is explicitly BLOCKED by the CLI', () => {
  const result = runMissingWedArtifact('sector-board-missing', {
    includeMarketPack: true,
    includeSectorBoard: false,
  })

  assert.equal(result.status, 1, result.all)
  assert.match(result.all, /❌ 族群榜（尚未接上）/)
  assert.match(result.all, /✅ 大盤 pack（廣度對帳／法人 identity／交叉驗）/)
  assert.match(result.all, /FAIL: 1\/\d+ 關未過 — 族群榜（尚未接上）/)
})
