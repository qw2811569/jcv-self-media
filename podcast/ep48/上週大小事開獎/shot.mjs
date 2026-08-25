#!/usr/bin/env node
// Episode-local 入口只轉交共用 builder／renderer，系列路徑明寫避免靠人記參數。
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const stage = process.argv.includes('--release') ? 'release' : 'review'
const podcastDir = path.resolve(here, '../..')
const seriesDir = path.relative(podcastDir, here)
const steps = [
  ['collect-weekly-taiwan-watch-calendar.mjs', ['--episode', 'ep48', '--series-dir', seriesDir]],
  ['build-weekly-taiwan-watch.mjs', ['--episode', 'ep48', '--stage', stage, '--series-dir', seriesDir]],
  ['render-weekly-taiwan-watch.mjs', ['--episode', 'ep48', '--stage', stage, '--series-dir', seriesDir]],
]
for (const [name, args] of steps) {
  const run = spawnSync(process.execPath, [path.resolve(podcastDir, 'tools', name), ...args], {
    cwd: podcastDir,
    stdio: 'inherit',
  })
  if (run.status !== 0) process.exit(run.status ?? 1)
}
