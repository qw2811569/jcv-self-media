import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import { startupNoticeDue } from './notify-research-mainline-startup.mjs'

test('研究 writer 載入故障只在同集週四預警或週五發行窗通知', () => {
  const registry = { active_episode: 'ep60', episodes: { ep60: {
    slot_type: 'fri', air_date: '2026-10-02' } } }
  const due = timestamp => startupNoticeDue({ registry, now: new Date(timestamp) })
  assert.equal(due('2026-10-01T18:59:00+08:00'), false)
  assert.equal(due('2026-10-01T19:00:00+08:00'), true)
  assert.equal(due('2026-10-02T16:29:00+08:00'), false)
  assert.equal(due('2026-10-02T16:30:00+08:00'), true)
  assert.equal(due('2026-10-03T00:10:00+08:00'), false)
})

test('真 shell＋Mac OS lock：兩次tick只有一位卡面writer，退出後下次可再取鎖', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'card-trigger-lock-'))
  fs.mkdirSync(path.join(root, 'tools'))
  fs.copyFileSync(path.join(import.meta.dirname, 'podcast-card-trigger.sh'), path.join(root, 'tools/podcast-card-trigger.sh'))
  const worker = path.join(root, 'worker.mjs')
  fs.writeFileSync(worker, `#!${process.execPath}
import fs from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
fs.appendFileSync('calls.txt','run\\n'); fs.writeFileSync('entered','1');
while(!fs.existsSync('release')) await delay(10);
`, { mode: 0o755 })
  const children = []
  const start = () => {
    const child = spawn('/bin/bash', [path.join(root, 'tools/podcast-card-trigger.sh'), worker], { cwd: root, env: { ...process.env, PODCAST_DISABLE_DESKTOP_ALERT: '1' }, detached: true, stdio: 'ignore' })
    const done = new Promise(resolve => child.on('close', code => resolve(code)))
    children.push({ child, done }); return { child, done }
  }
  t.after(async () => {
    fs.writeFileSync(path.join(root, 'release'), '1')
    for (const {child,done} of children) { if (child.exitCode === null) try { process.kill(-child.pid, 'SIGKILL') } catch {} await done }
    fs.rmSync(root, { recursive: true, force: true })
  })
  const first = start()
  const deadline = Date.now() + 4000
  while (!fs.existsSync(path.join(root, 'entered'))) { if (Date.now() > deadline) assert.fail('first writer 未進入'); await delay(20) }
  assert.ok([1,75].includes(await start().done))
  assert.equal(fs.readFileSync(path.join(root, 'calls.txt'), 'utf8'), 'run\n')
  fs.writeFileSync(path.join(root, 'release'), '1')
  assert.equal(await first.done, 0)
  assert.equal(await start().done, 0)
  assert.equal(fs.readFileSync(path.join(root, 'calls.txt'), 'utf8'), 'run\nrun\n')
})
test('卡片 writer 長時間持鎖時，下一個十分鐘觸發仍能先跑研究主線預檢', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mainline-before-card-lock-'))
  fs.mkdirSync(path.join(root, 'tools'))
  fs.copyFileSync(path.join(import.meta.dirname, 'podcast-card-trigger.sh'), path.join(root, 'tools/podcast-card-trigger.sh'))
  fs.writeFileSync(path.join(root, 'tools/run-research-mainline-preflight.mjs'), '// marker\n')
  const worker = path.join(root, 'worker.mjs')
  fs.writeFileSync(worker, `#!${process.execPath}
import fs from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
if(process.argv[2]?.includes('run-research-mainline-preflight')) { fs.appendFileSync('preflight.txt','run\\n'); process.exit(0); }
fs.appendFileSync('cards.txt','run\\n'); fs.writeFileSync('entered','1');
while(!fs.existsSync('release')) await delay(10);
`, { mode: 0o755 })
  const children = []
  const start = () => {
    const child = spawn('/bin/bash', [path.join(root, 'tools/podcast-card-trigger.sh'), worker],
      { cwd: root, env: { ...process.env, PODCAST_DISABLE_DESKTOP_ALERT: '1' }, detached: true, stdio: 'ignore' })
    const done = new Promise(resolve => child.on('close', code => resolve(code)))
    children.push({ child, done }); return { child, done }
  }
  t.after(async () => {
    fs.writeFileSync(path.join(root, 'release'), '1')
    for (const { child, done } of children) { if (child.exitCode === null) try { process.kill(-child.pid, 'SIGKILL') } catch {} await done }
    fs.rmSync(root, { recursive: true, force: true })
  })
  const first = start()
  const deadline = Date.now() + 4000
  while (!fs.existsSync(path.join(root, 'entered'))) {
    if (Date.now() > deadline) assert.fail('第一位 card writer 未開始')
    await delay(20)
  }
  assert.ok([1, 75].includes(await start().done))
  assert.equal(fs.readFileSync(path.join(root, 'preflight.txt'), 'utf8'), 'run\nrun\n')
  assert.equal(fs.readFileSync(path.join(root, 'cards.txt'), 'utf8'), 'run\n')
  fs.writeFileSync(path.join(root, 'release'), '1')
  assert.equal(await first.done, 0)
})
test('研究主線已通知的 blocked exit 4 不記成程式故障；真錯誤仍回報且卡片照跑', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mainline-card-exit-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.mkdirSync(path.join(root, 'tools'))
  fs.copyFileSync(path.join(import.meta.dirname, 'podcast-card-trigger.sh'), path.join(root, 'tools/podcast-card-trigger.sh'))
  fs.writeFileSync(path.join(root, 'tools/run-research-mainline-preflight.mjs'), '// fixture\n')
  fs.writeFileSync(path.join(root, 'tools/run-podcast-production-tick.mjs'), '// fixture\n')
  const worker = path.join(root, 'worker.mjs')
  fs.writeFileSync(worker, `#!${process.execPath}\nconst preflight=process.argv[2]?.endsWith('run-research-mainline-preflight.mjs');\nif(preflight) process.exit(Number(process.env.FAKE_PREFLIGHT_RC));\nconsole.log('CARD_TICK_RAN');\n`, { mode: 0o755 })
  const run = code => spawnSync('/bin/bash', [path.join(root, 'tools/podcast-card-trigger.sh'), worker],
    { cwd: root, encoding: 'utf8', env: { ...process.env, FAKE_PREFLIGHT_RC: String(code), PODCAST_DISABLE_DESKTOP_ALERT: '1' } })
  const reportedBlock = run(4)
  assert.equal(reportedBlock.status, 0)
  assert.match(reportedBlock.stdout, /CARD_TICK_RAN/u)
  assert.doesNotMatch(reportedBlock.stderr, /MAINLINE_PREFLIGHT_FAILED/u)
  const broken = run(3)
  assert.equal(broken.status, 0)
  assert.match(broken.stdout, /CARD_TICK_RAN/u)
  assert.match(broken.stderr, /MAINLINE_PREFLIGHT_FAILED rc=3/u)
})
test('真 plist parser：固定600秒、無run-at-load，絕對node與正確卡線，不指向研究觸發器', () => {
  const file = path.join(import.meta.dirname, 'com.jiucai.podcast.cards.plist')
  const child = spawnSync('/usr/bin/python3', ['-c', 'import json,plistlib,sys; print(json.dumps(plistlib.load(open(sys.argv[1],"rb"))))', file], { encoding: 'utf8' })
  assert.equal(child.status, 0, child.stderr)
  const plist = JSON.parse(child.stdout)
  assert.equal(plist.Label, 'com.jiucai.podcast.cards')
  assert.equal(plist.StartInterval, 600)
  assert.equal(plist.RunAtLoad, false)
  assert.equal(plist.ProgramArguments[0], '/bin/bash')
  assert.equal(path.basename(plist.ProgramArguments[1]), 'podcast-card-trigger.sh')
  assert.ok(path.isAbsolute(plist.ProgramArguments[2]))
  assert.equal(path.basename(plist.ProgramArguments[2]), 'node')
  assert.ok(plist.StandardOutPath.includes('/Library/Logs/jiucai-podcast/'))
  assert.ok(!plist.StandardOutPath.includes('/.tmp/'))
  assert.ok(!plist.StandardErrorPath.includes('/.tmp/'))
})
test('研究主線預檢有獨立 launchd 時鐘，不依賴卡片 job 是否結束', () => {
  const file = path.join(import.meta.dirname, 'com.jiucai.podcast.mainline-preflight.plist')
  const child = spawnSync('/usr/bin/python3', ['-c', 'import json,plistlib,sys; print(json.dumps(plistlib.load(open(sys.argv[1],"rb"))))', file], { encoding: 'utf8' })
  assert.equal(child.status, 0, child.stderr)
  const plist = JSON.parse(child.stdout)
  assert.equal(plist.Label, 'com.jiucai.podcast.mainline-preflight')
  assert.equal(plist.StartInterval, 600)
  assert.equal(plist.RunAtLoad, false)
  assert.equal(plist.ProgramArguments[0], '/bin/bash')
  assert.equal(path.basename(plist.ProgramArguments[1]), 'podcast-mainline-preflight-trigger.sh')
  assert.equal(path.basename(plist.ProgramArguments[2]), 'node')
  assert.deepEqual(plist.StartCalendarInterval.map(row => [row.Weekday, row.Hour, row.Minute]),
    [[5, 16, 30], [5, 18, 30]])
})
test('獨立主線 trigger 先準備官方日曆，再跑預檢；日曆失敗也不能略過預檢', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mainline-calendar-trigger-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.mkdirSync(path.join(root, 'tools'))
  for (const name of ['podcast-mainline-preflight-trigger.sh', 'prepare-research-mainline-calendar.mjs',
    'run-research-mainline-preflight.mjs']) fs.copyFileSync(path.join(import.meta.dirname, name), path.join(root, 'tools', name))
  const fakeNode = path.join(root, 'fake-node.mjs')
  fs.writeFileSync(fakeNode, `#!${process.execPath}\nimport fs from 'node:fs';\nconst name=process.argv[2]==='--input-type=module'?'import-check':process.argv[2].split('/').at(-1);\nfs.appendFileSync('order.txt',name+'\\n');\nif(name==='prepare-research-mainline-calendar.mjs')process.exit(Number(process.env.FAKE_CALENDAR_RC||0));\nif(name==='import-check')process.exit(Number(process.env.FAKE_STARTUP_RC||0));\n`, { mode: 0o755 })
  const run = (code, startup = 0) => spawnSync('/bin/bash', [path.join(root, 'tools/podcast-mainline-preflight-trigger.sh'), fakeNode],
    { cwd: root, encoding: 'utf8', env: { ...process.env, FAKE_CALENDAR_RC: String(code), FAKE_STARTUP_RC: String(startup) } })
  assert.equal(run(0).status, 0)
  assert.equal(run(1).status, 3)
  assert.equal(run(0, 1).status, 1)
  assert.equal(fs.readFileSync(path.join(root, 'order.txt'), 'utf8').trim().split('\n').length, 12)
  assert.deepEqual(fs.readFileSync(path.join(root, 'order.txt'), 'utf8').trim().split('\n').map(x => x.replace('prepare-research-mainline-calendar.mjs', 'calendar').replace('run-research-mainline-preflight.mjs', 'preflight')),
    ['calendar', 'import-check', 'run-research-mainline-job.mjs', 'preflight',
      'calendar', 'import-check', 'run-research-mainline-job.mjs', 'preflight',
      'calendar', 'import-check', 'notify-research-mainline-startup.mjs', 'preflight'])
})

test('真 Node 啟動檢查只載入 writer，不得誤觸 writer CLI', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mainline-import-only-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const toolsDir = path.join(root, 'tools')
  fs.mkdirSync(toolsDir)
  fs.copyFileSync(path.join(import.meta.dirname, 'podcast-mainline-preflight-trigger.sh'),
    path.join(toolsDir, 'podcast-mainline-preflight-trigger.sh'))
  for (const name of ['prepare-research-mainline-calendar.mjs', 'run-research-mainline-preflight.mjs']) {
    fs.writeFileSync(path.join(toolsDir, name), '// no-op test producer\n')
  }
  fs.writeFileSync(path.join(toolsDir, 'run-research-mainline-job.mjs'), `
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
if (process.argv.includes('--scheduled')) {
  fs.writeFileSync('writer-scheduled', 'ok')
} else {
  fs.writeFileSync('writer-import-argv', JSON.stringify(process.argv))
}
if (!process.argv.includes('--scheduled') && process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  fs.writeFileSync('writer-cli-invoked', 'wrong')
  process.exitCode = 2
}
`)
  const result = spawnSync('/bin/bash', [path.join(toolsDir, 'podcast-mainline-preflight-trigger.sh'), process.execPath],
    { cwd: root, encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
  assert.ok(fs.existsSync(path.join(root, 'writer-import-argv')), 'must actually import writer')
  assert.notEqual(JSON.parse(fs.readFileSync(path.join(root, 'writer-import-argv'), 'utf8'))[1],
    path.join(toolsDir, 'run-research-mainline-job.mjs'), 'import check must not masquerade as writer CLI')
  assert.equal(fs.existsSync(path.join(root, 'writer-cli-invoked')), false)
  assert.equal(fs.readFileSync(path.join(root, 'writer-scheduled'), 'utf8'), 'ok')

  fs.rmSync(path.join(root, 'writer-scheduled'))
  fs.writeFileSync(path.join(toolsDir, 'run-research-mainline-job.mjs'), 'export const = 1\n')
  fs.writeFileSync(path.join(toolsDir, 'notify-research-mainline-startup.mjs'),
    "import fs from 'node:fs'; fs.writeFileSync('startup-notified', 'ok')\n")
  const broken = spawnSync('/bin/bash', [path.join(toolsDir, 'podcast-mainline-preflight-trigger.sh'), process.execPath],
    { cwd: root, encoding: 'utf8' })
  assert.equal(broken.status, 1)
  assert.match(broken.stderr, /MAINLINE_WRITER_STARTUP_FAILED rc=1/u)
  assert.equal(fs.existsSync(path.join(root, 'writer-scheduled')), false, 'broken import must not invoke scheduled writer')
  assert.equal(fs.readFileSync(path.join(root, 'startup-notified'), 'utf8'), 'ok')
})
