#!/usr/bin/env node

import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

import { checkRecordingRefreshPlist } from './check-recording-refresh-scheduler.mjs'

const cli = path.join(import.meta.dirname, 'check-recording-refresh-scheduler.mjs')
const canonical = path.join(import.meta.dirname, 'com.jiucai.podcast.recording-refresh.plist')

function plist({
  weekdays = [3, 5],
  hour = 17,
  minute = 15,
  node = '/opt/node/bin/node',
  script = '/srv/podcast/tools/refresh-recording-market-pack.mjs',
  runAtLoad = false,
} = {}) {
  const schedules = weekdays.map((day) => `<dict><key>Weekday</key><integer>${day}</integer><key>Hour</key><integer>${hour}</integer><key>Minute</key><integer>${minute}</integer></dict>`).join('\n')
  return `<?xml version="1.0"?><plist version="1.0"><dict>
<key>Label</key><string>com.jiucai.podcast.recording-refresh</string>
<key>ProgramArguments</key><array><string>${node}</string><string>${script}</string><string>--episode</string><string>auto</string></array>
<key>WorkingDirectory</key><string>/srv/podcast</string>
<key>StartCalendarInterval</key><array>${schedules}</array>
<key>RunAtLoad</key><${runAtLoad ? 'true' : 'false'}/>
</dict></plist>\n`
}

test('repo refresh plist 固定 Wed/Fri 17:15、絕對 Node/script、RunAtLoad=false', () => {
  const result = checkRecordingRefreshPlist(canonical)
  assert.equal(result.label, 'com.jiucai.podcast.recording-refresh')
  assert.deepEqual(result.schedules, [
    { weekday: 3, hour: 17, minute: 15 },
    { weekday: 5, hour: 17, minute: 15 },
  ])
  assert.equal(path.isAbsolute(result.program_arguments[0]), true)
  assert.equal(path.isAbsolute(result.program_arguments[1]), true)
})

test('checker 提供明示 --installed 介面；未安裝時 fail closed，未要求時跨平台可跑', (t) => {
  let child = spawnSync(process.execPath, [cli, '--repo', canonical], { encoding: 'utf8' })
  assert.equal(child.status, 0, `${child.stdout}${child.stderr}`)
  assert.match(child.stdout, /PASS recording refresh scheduler repo/)

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'refresh-plist-installed-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const installed = path.join(root, 'installed.plist')
  fs.writeFileSync(installed, plist())
  child = spawnSync(process.execPath, [cli, '--repo', canonical, '--installed', installed], { encoding: 'utf8' })
  assert.equal(child.status, 0, `${child.stdout}${child.stderr}`)
  assert.match(child.stdout, /repo \+ installed/)

  child = spawnSync(process.execPath, [cli, '--repo', canonical, '--installed', path.join(root, 'missing.plist')], { encoding: 'utf8' })
  assert.equal(child.status, 1)
  assert.match(child.stderr, /installed refresh plist 不存在/)
})

test('錯日期、錯時間、相對 runtime/script、RunAtLoad=true 都會紅', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'refresh-plist-negative-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const cases = [
    ['wrong-day', plist({ weekdays: [5] }), /Wed\/Fri 17:15/],
    ['wrong-time', plist({ hour: 15, minute: 1 }), /Wed\/Fri 17:15/],
    ['relative-node', plist({ node: 'node' }), /Node 絕對路徑/],
    ['relative-script', plist({ script: 'refresh-recording-market-pack.mjs' }), /refresh-recording-market-pack.mjs 絕對路徑/],
    ['run-at-load', plist({ runAtLoad: true }), /RunAtLoad 必須是 false/],
  ]
  for (const [name, source, expected] of cases) {
    const file = path.join(root, `${name}.plist`)
    fs.writeFileSync(file, source)
    assert.throws(() => checkRecordingRefreshPlist(file), expected)
  }
})
