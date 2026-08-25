#!/usr/bin/env node

import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

import { checkSchedulerPlist } from './check-post-close-scheduler.mjs'

const cli = path.join(import.meta.dirname, 'check-post-close-scheduler.mjs')
const canonical = path.join(import.meta.dirname, 'com.jiucai.podcast.postclose.plist')

function plist({ weekdays = [3, 5], hour = 15, minute = 1, node = '/opt/node/bin/node' } = {}) {
  const schedules = weekdays.map((weekday) => `<dict><key>Weekday</key><integer>${weekday}</integer><key>Hour</key><integer>${hour}</integer><key>Minute</key><integer>${minute}</integer></dict>`).join('\n')
  return `<?xml version="1.0"?><plist version="1.0"><dict>
<key>ProgramArguments</key><array>
<string>/bin/bash</string><string>/srv/podcast/tools/post-close-trigger.sh</string><string>${node}</string>
</array>
<key>StartCalendarInterval</key><array>${schedules}</array></dict></plist>\n`
}

test('repo plist 固定 Wed/Fri 15:01 且 Node 是絕對 argv', () => {
  const result = checkSchedulerPlist(canonical)
  assert.deepEqual(result.schedules, [
    { weekday: 3, hour: 15, minute: 1 },
    { weekday: 5, hour: 15, minute: 1 },
  ])
  assert.equal(path.isAbsolute(result.program_arguments[2]), true)
})

test('未要求 --installed 時，不因本機沒有 installed plist 讓跨平台檢查失敗', () => {
  const child = spawnSync(process.execPath, [cli, '--repo', canonical], { encoding: 'utf8' })
  assert.equal(child.status, 0, `${child.stdout}${child.stderr}`)
  assert.match(child.stdout, /PASS post-close scheduler repo/)
})

test('fixture 可同時驗 repo 與 installed shape；明帶 installed 缺檔則 fail closed', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'scheduler-plist-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const repo = path.join(root, 'repo.plist')
  const installed = path.join(root, 'installed.plist')
  fs.writeFileSync(repo, plist())
  fs.writeFileSync(installed, plist())
  let child = spawnSync(process.execPath, [cli, '--repo', repo, '--installed', installed], { encoding: 'utf8' })
  assert.equal(child.status, 0, `${child.stdout}${child.stderr}`)

  child = spawnSync(process.execPath, [cli, '--repo', repo, '--installed', path.join(root, 'missing.plist')], { encoding: 'utf8' })
  assert.equal(child.status, 1)
  assert.match(child.stderr, /installed plist 不存在/)
})

test('少 Wednesday／Friday 仍停在 20:10／相對 Node 都會紅', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'scheduler-negative-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const wrongDay = path.join(root, 'wrong-day.plist')
  const wrongTime = path.join(root, 'wrong-time.plist')
  const relativeNode = path.join(root, 'relative-node.plist')
  fs.writeFileSync(wrongDay, plist({ weekdays: [5] }))
  fs.writeFileSync(wrongTime, plist({ hour: 20, minute: 10 }))
  fs.writeFileSync(relativeNode, plist({ node: 'node' }))
  assert.throws(() => checkSchedulerPlist(wrongDay), /Wed\/Fri 15:01/)
  assert.throws(() => checkSchedulerPlist(wrongTime), /Wed\/Fri 15:01/)
  assert.throws(() => checkSchedulerPlist(relativeNode), /Node 絕對路徑/)
})
