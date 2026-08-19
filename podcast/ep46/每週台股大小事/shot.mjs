#!/usr/bin/env node
// Episode-local 入口只轉交共用 renderer，版型與 QA 不在每集重寫。
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const stage = process.argv.includes('--release') ? 'release' : 'review'
const podcastDir = path.resolve(here, '../..')
const steps = [
  ['collect-weekly-taiwan-watch-calendar.mjs', ['--episode', 'ep46']],
  ['build-weekly-taiwan-watch.mjs', ['--episode', 'ep46', '--stage', stage]],
  ['render-weekly-taiwan-watch.mjs', ['--episode', 'ep46', '--stage', stage]],
]
for (const [name, args] of steps) {
  const run = spawnSync(process.execPath, [path.resolve(podcastDir, 'tools', name), ...args], {
    cwd: podcastDir,
    stdio: 'inherit',
  })
  if (run.status !== 0) process.exit(run.status ?? 1)
}
