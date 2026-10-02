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

function plist({
  schedules = [
    { weekday: 2, hour: 18, minute: 30 },
    { weekday: 2, hour: 20, minute: 30 },
    { weekday: 3, hour: 15, minute: 1 },
    { weekday: 3, hour: 16, minute: 0 },
    { weekday: 3, hour: 17, minute: 0 },
    { weekday: 3, hour: 17, minute: 30 },
    { weekday: 3, hour: 18, minute: 0 },
    { weekday: 4, hour: 18, minute: 30 },
    { weekday: 5, hour: 15, minute: 30 },
    { weekday: 5, hour: 16, minute: 0 },
    { weekday: 5, hour: 17, minute: 0 },
    { weekday: 5, hour: 17, minute: 30 },
    { weekday: 5, hour: 18, minute: 0 },
  ],
  node = '/opt/node/bin/node',
} = {}) {
  const scheduleXml = schedules.map(({ weekday, hour, minute }) => `<dict><key>Weekday</key><integer>${weekday}</integer><key>Hour</key><integer>${hour}</integer><key>Minute</key><integer>${minute}</integer></dict>`).join('\n')
  return `<?xml version="1.0"?><plist version="1.0"><dict>
<key>ProgramArguments</key><array>
<string>/bin/bash</string><string>/srv/podcast/tools/post-close-trigger.sh</string><string>${node}</string>
</array>
<key>StandardOutPath</key><string>/Users/fixture/Library/Logs/jiucai-podcast/postclose.out.log</string>
<key>StandardErrorPath</key><string>/Users/fixture/Library/Logs/jiucai-podcast/postclose.err.log</string>
<key>StartCalendarInterval</key><array>${scheduleXml}</array></dict></plist>\n`
}

test('postclose 真 checker 拒絕 log 移回暫存或缺路徑，stdout/stderr 分開反證', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'scheduler-logs-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const file = path.join(root, 'mutated.plist')
  for (const key of ['StandardOutPath', 'StandardErrorPath']) {
    for (const value of ['/srv/podcast/.tmp/log.txt', '/tmp/log.txt', '', '/Users/fixture/Library/Logs/jiucai-podcast/../.tmp/log.txt']) {
      fs.writeFileSync(file, plist().replace(new RegExp(`(<key>${key}</key><string>)[^<]*(</string>)`), `$1${value}$2`))
      assert.throws(() => checkSchedulerPlist(file), new RegExp(`${key}.*持久`))
    }
  }
})

test('repo plist 在兩次 Cowork 寫稿前均有週三補料，且 Node 是絕對 argv', () => {
  const result = checkSchedulerPlist(canonical)
  assert.deepEqual(result.schedules, [
    { weekday: 2, hour: 18, minute: 30 },
    { weekday: 2, hour: 20, minute: 30 },
    { weekday: 3, hour: 15, minute: 1 },
    { weekday: 3, hour: 16, minute: 0 },
    { weekday: 3, hour: 17, minute: 0 },
    { weekday: 3, hour: 17, minute: 30 },
    { weekday: 3, hour: 18, minute: 0 },
    { weekday: 4, hour: 18, minute: 30 },
    { weekday: 5, hour: 15, minute: 30 },
    { weekday: 5, hour: 16, minute: 0 },
    { weekday: 5, hour: 17, minute: 0 },
    { weekday: 5, hour: 17, minute: 30 },
    { weekday: 5, hour: 18, minute: 0 },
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

test('少 Friday retry／仍停在 Fri 15:01／相對 Node 都會紅', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'scheduler-negative-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const wrongDay = path.join(root, 'wrong-day.plist')
  const wrongTime = path.join(root, 'wrong-time.plist')
  const relativeNode = path.join(root, 'relative-node.plist')
  fs.writeFileSync(wrongDay, plist({ schedules: [
    { weekday: 3, hour: 15, minute: 1 },
    { weekday: 5, hour: 15, minute: 30 },
  ] }))
  fs.writeFileSync(wrongTime, plist({ schedules: [
    { weekday: 3, hour: 15, minute: 1 },
    { weekday: 5, hour: 15, minute: 1 },
    { weekday: 5, hour: 17, minute: 30 },
  ] }))
  fs.writeFileSync(relativeNode, plist({ node: 'node' }))
  assert.throws(() => checkSchedulerPlist(wrongDay), /缺少必要排程格.*3@16:0.*5@16:0/su)
  assert.throws(() => checkSchedulerPlist(wrongTime), /缺少必要排程格.*5@15:30/u)
  assert.throws(() => checkSchedulerPlist(relativeNode), /Node 絕對路徑/)
})

test('週三少任一補跑、仍是舊六格或挪到 Cowork 之後都拒絕', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'scheduler-wed-retry-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const original = [
    { weekday: 2, hour: 18, minute: 30 }, { weekday: 2, hour: 20, minute: 30 },
    { weekday: 3, hour: 15, minute: 1 }, { weekday: 3, hour: 16, minute: 0 },
    { weekday: 3, hour: 17, minute: 0 }, { weekday: 3, hour: 17, minute: 30 },
    { weekday: 3, hour: 18, minute: 0 },
    { weekday: 4, hour: 18, minute: 30 },
    { weekday: 5, hour: 15, minute: 30 }, { weekday: 5, hour: 16, minute: 0 },
    { weekday: 5, hour: 17, minute: 0 }, { weekday: 5, hour: 17, minute: 30 },
    { weekday: 5, hour: 18, minute: 0 },
  ]
  for (const schedules of [
    original.filter((s) => !(s.weekday === 3 && s.hour === 16)),
    original.filter((s) => !(s.weekday === 3 && s.hour === 17 && s.minute === 30)),
    original.filter((s) => !(s.weekday === 3 && s.hour === 18)),
    // 17:00 補的是 T86 個股法人約 16:4x–17:1x 才發布的空窗；只拿掉它也要紅。
    original.filter((s) => !(s.weekday === 3 && s.hour === 17 && s.minute === 0)),
    original.filter((s) => !(s.weekday === 3 && s.hour > 15)),
    original.map((s) => s.weekday === 3 && s.hour === 16 ? { ...s, minute: 40 } : s),
    original.map((s) => s.weekday === 3 && s.hour === 17 && s.minute === 30 ? { ...s, hour: 19, minute: 40 } : s),
  ]) {
    const file = path.join(root, 'mutated.plist')
    fs.writeFileSync(file, plist({ schedules }))
    assert.throws(() => checkSchedulerPlist(file), /缺少必要排程格.*3@1[678]/su)
  }
})

test('週五少任一補跑格（16:00／18:00 新格）都拒絕，不能只靠 15:30／17:30 兩格湊過', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'scheduler-fri-retry-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const original = [
    { weekday: 2, hour: 18, minute: 30 }, { weekday: 2, hour: 20, minute: 30 },
    { weekday: 3, hour: 15, minute: 1 }, { weekday: 3, hour: 16, minute: 0 },
    { weekday: 3, hour: 17, minute: 0 }, { weekday: 3, hour: 17, minute: 30 },
    { weekday: 3, hour: 18, minute: 0 },
    { weekday: 4, hour: 18, minute: 30 },
    { weekday: 5, hour: 15, minute: 30 }, { weekday: 5, hour: 16, minute: 0 },
    { weekday: 5, hour: 17, minute: 0 }, { weekday: 5, hour: 17, minute: 30 },
    { weekday: 5, hour: 18, minute: 0 },
  ]
  for (const schedules of [
    original.filter((s) => !(s.weekday === 5 && s.hour === 16)),
    original.filter((s) => !(s.weekday === 5 && s.hour === 18)),
    original.filter((s) => !(s.weekday === 5 && s.hour === 17 && s.minute === 0)),
    original.filter((s) => !(s.weekday === 5 && s.hour > 15 && s.hour < 17)),
    original.filter((s) => !(s.weekday === 5 && s.hour === 17)),
    // 舊六格：把 16:00／18:00 兩個新補跑格整個拿掉，只剩歷史上的 15:30／17:30。
    original.filter((s) => !(s.weekday === 5 && (s.hour === 16 || s.hour === 18))),
  ]) {
    const file = path.join(root, 'mutated.plist')
    fs.writeFileSync(file, plist({ schedules }))
    assert.throws(() => checkSchedulerPlist(file), /缺少必要排程格.*5@1[678]/su)
  }
})
