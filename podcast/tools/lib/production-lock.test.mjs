import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { isHolderCommand, lockHolderAlive } from './production-lock.mjs'
import { busyLockReport } from '../run-podcast-production-tick.mjs'
import { classifyLaneResult, notifyLaneResult, renderNotification, settleSecondaries } from './production-notify.mjs'

const fakePs = (status, stdout = '') => {
  const calls = []
  const run = (cmd, args, options) => { calls.push([cmd, ...args, options?.env?.LC_ALL]); return { status, stdout } }
  return { calls, run }
}

test('lockHolderAlive：鎖檔內容不是 PID 一律當殘鎖，而且不去叫 ps', () => {
  for (const holder of [null, undefined, '', 'abc', '12a', ' 12', '-1']) {
    const ps = fakePs(0, 'Thu Oct  1 18:06:10 2026 node /x/run-podcast-production-tick.mjs\n')
    assert.equal(lockHolderAlive(holder, { run: ps.run }), false, JSON.stringify(holder))
    assert.equal(ps.calls.length, 0)
  }
})

test('lockHolderAlive：ps 找不到、命令列不是 node 在跑 tick／delivery、或格式看不懂，都算殘鎖', () => {
  const L = 'Thu Oct  1 18:06:10 2026'
  const cases = [
    [1, '', false],
    [1, `${L} node /Users/x/podcast/tools/run-podcast-production-tick.mjs\n`, false],
    [0, '', false],
    [0, `${L} /usr/bin/python3 something.py\n`, false],
    [0, `${L} node /Users/x/podcast/tools/run-podcast-card-job.mjs\n`, false],
    [0, `${L} /bin/zsh -c echo run-podcast-production-tick.mjs\n`, false],
    [0, `garbage node /Users/x/podcast/tools/run-podcast-production-tick.mjs\n`, false],
    [0, `${L} /Users/x/.nvm/versions/node/v24.13.1/bin/node /Users/x/podcast/tools/run-podcast-production-tick.mjs\n`, true],
    [0, `${L} node tools/run-podcast-delivery-job.mjs --repair\n`, true],
    [0, `${L} node /tmp/x/deploy/deploy-staged.mjs --root /p --manifest /m.json\n`, true],
  ]
  for (const [status, stdout, expected] of cases) {
    const ps = fakePs(status, stdout)
    assert.equal(lockHolderAlive('4242', { run: ps.run }), expected, `${status} ${stdout}`)
    assert.deepEqual(ps.calls, [['/bin/ps', '-p', '4242', '-o', 'lstart=,command=', 'C']], 'lstart 與命令列一起取，語系固定 C')
  }
})

test('isHolderCommand：只認 node 執行 tick／delivery／上線工具；只是提到檔名的程序不算', () => {
  assert.equal(isHolderCommand('node /x/run-podcast-production-tick.mjs'), true)
  assert.equal(isHolderCommand('node /x/deploy/deploy-staged.mjs --root /p --manifest /m.json'), true, '上線工具換檔期間持有正式鎖')
  assert.equal(isHolderCommand('node /x/deploy/deploy-staged.mjs.v1'), false)
  assert.equal(isHolderCommand('/bin/zsh -c node /x/deploy-staged.mjs'), false)
  assert.equal(isHolderCommand('/bin/zsh -c run /x/run-podcast-production-tick.mjs'), false)
  assert.equal(isHolderCommand('node /x/run-podcast-production-tick.mjs.bak'), false)
})

test('lockHolderAlive：持有者必須比鎖檔早啟動；晚於鎖檔＋1 秒才啟動的同名程序是 PID 重用，算殘鎖', () => {
  const lockMtimeMs = Date.parse('Thu Oct  1 18:06:30 2026')
  const at = clock => fakePs(0, `${clock} node /x/run-podcast-production-tick.mjs\n`).run
  assert.equal(lockHolderAlive('4242', { run: at('Thu Oct  1 18:06:10 2026'), lockMtimeMs }), true, '20 秒前啟動')
  assert.equal(lockHolderAlive('4242', { run: at('Thu Oct  1 18:06:31 2026'), lockMtimeMs }), true, 'lstart 只到秒：晚 1 秒內視為同一個')
  assert.equal(lockHolderAlive('4242', { run: at('Thu Oct  1 18:06:32 2026'), lockMtimeMs }), false, '鎖檔之後 2 秒才啟動：不是當初拿鎖的程序')
  assert.equal(lockHolderAlive('4242', { run: at('Thu Oct  1 18:09:00 2026'), lockMtimeMs: null }), true, '讀不到鎖檔時間：退回只比對程式')
})

test('lockHolderAlive 程序外見證：真的開程序，名字對就算活著，名字不對（PID 重用）或結束後就算殘鎖', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lock-holder-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const sleeper = name => {
    const file = path.join(dir, name)
    fs.writeFileSync(file, 'setTimeout(() => {}, 30_000)\n')
    const child = spawn(process.execPath, [file], { stdio: 'ignore' })
    t.after(() => { try { child.kill('SIGKILL') } catch {} })
    return child
  }
  const tick = sleeper('run-podcast-production-tick.mjs')
  const other = sleeper('unrelated-sleeper.mjs')
  await new Promise(resolve => setTimeout(resolve, 200))
  assert.equal(lockHolderAlive(String(tick.pid)), true)
  assert.equal(lockHolderAlive(String(other.pid)), false)
  const exited = new Promise(resolve => tick.once('exit', resolve))
  tick.kill('SIGKILL')
  await exited
  assert.equal(lockHolderAlive(String(tick.pid)), false)
})

test('busyLockReport：活著的持有者照舊印 TICK_ALREADY_RUNNING、結束碼 0；殘鎖印 TICK_LOCK_HOLDER_DEAD、結束碼 3 並寫下一步', () => {
  const locked = { busy: true, lock: '/p/data/.production-tick.lock', holder: '4242' }
  const stat = () => ({ mtimeMs: Date.parse('2026-09-30T12:11:47.000Z') })
  assert.deepEqual(busyLockReport(locked, { alive: () => true, stat }),
    { exitCode: 0, line: { status: 'TICK_ALREADY_RUNNING', lock: locked.lock, holder_pid: '4242', lock_since: '2026-09-30T12:11:47.000Z' } })
  const dead = busyLockReport(locked, { alive: () => false, stat })
  assert.equal(dead.exitCode, 3)
  assert.equal(dead.line.status, 'TICK_LOCK_HOLDER_DEAD')
  assert.equal(dead.line.holder_pid, '4242')
  assert.match(dead.line.next_action, /Code 先確認/u)
  const seen = []
  busyLockReport(locked, { alive: (holder, options) => { seen.push([holder, options.lockMtimeMs]); return true }, stat })
  assert.deepEqual(seen, [['4242', Date.parse('2026-09-30T12:11:47.000Z')]], '用鎖檔裡的 holder 與鎖檔時間判斷')
  const vanished = busyLockReport(locked, { alive: (holder, options) => options.lockMtimeMs === null, stat: () => { throw Object.assign(Error('gone'), { code: 'ENOENT' }) } })
  assert.deepEqual([vanished.exitCode, vanished.line.lock_since], [0, null], '鎖剛被放掉時退回只比對程式名')
})

// 入口真的把殘鎖變成結束碼 3：把 tools 整包複製到暫存的 podcast 目錄再執行，入口算出的資料夾就是暫存目錄，
// 不會碰正式 data/。鎖檔先放好，tick 撞鎖就退出，不會跑任何 lane。
test('程序外見證：tick 入口遇到殘鎖回 3、印 TICK_LOCK_HOLDER_DEAD、不清鎖；活的持有者照舊回 0', (t) => {
  // 用真實路徑：macOS 的 /var 是 symlink，入口的「是否被直接執行」比對會因此不成立而靜默結束。
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'tick-stale-lock-')))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.cpSync(path.resolve(import.meta.dirname, '..'), path.join(root, 'tools'), { recursive: true, dereference: true })
  const lock = path.join(root, 'data', '.production-tick.lock')
  fs.mkdirSync(path.dirname(lock), { recursive: true })
  const runTick = holder => {
    fs.writeFileSync(lock, `${holder}\n`)
    const r = spawnSync(process.execPath, [path.join(root, 'tools', 'run-podcast-production-tick.mjs')], {
      encoding: 'utf8', timeout: 60_000, env: { HOME: os.homedir(), PATH: '/usr/bin:/bin', PODCAST_DISABLE_DESKTOP_ALERT: '1', PODCAST_DISABLE_TELEGRAM_ALERT: '1' } })
    assert.ok(r.stdout.trim(), `tick 沒有任何輸出（status=${r.status}）：${String(r.stderr).slice(0, 300)}`)
    const lines = r.stdout.trim().split('\n').map(text => JSON.parse(text))
    return { status: r.status, line: lines.find(item => /^TICK_/u.test(item.status ?? '')), notify: lines.find(item => item.lane === 'ops-notify'),
      lockKept: fs.existsSync(lock) }
  }
  const dead = runTick('99999')
  assert.deepEqual([dead.status, dead.line.status, dead.line.holder_pid, dead.lockKept], [3, 'TICK_LOCK_HOLDER_DEAD', '99999', true])
  assert.deepEqual([dead.notify?.action, dead.notify?.key, dead.notify?.outcome], ['notified', 'ops:unresolved', 'disabled'],
    '殘鎖走正式通知流程（測試環境關掉桌面與 Telegram，所以是 disabled）')
  const holderFile = path.join(root, 'run-podcast-delivery-job.mjs')
  fs.writeFileSync(holderFile, 'setTimeout(() => {}, 60_000)\n')
  const live = spawn(process.execPath, [holderFile], { stdio: 'ignore' })
  t.after(() => { try { live.kill('SIGKILL') } catch {} })
  const wait = spawnSync('/bin/sleep', ['0.3'])
  assert.equal(wait.status, 0)
  const alive = runTick(String(live.pid))
  assert.deepEqual([alive.status, alive.line.status, alive.lockKept, alive.notify], [0, 'TICK_ALREADY_RUNNING', true, undefined])
  // 上線工具換檔期間持有正式鎖：直接執行的 tick 撞到它是「有人在用」，不是殘鎖。
  const deployFile = path.join(root, 'deploy-staged.mjs')
  fs.writeFileSync(deployFile, 'setTimeout(() => {}, 60_000)\n')
  const deploying = spawn(process.execPath, [deployFile, '--root', root, '--manifest', path.join(root, 'manifest.json')], { stdio: 'ignore' })
  t.after(() => { try { deploying.kill('SIGKILL') } catch {} })
  assert.equal(spawnSync('/bin/sleep', ['1.2']).status, 0, '持有者先啟動、之後才寫鎖檔：與上線工具的真實順序相同')
  const duringDeploy = runTick(String(deploying.pid))
  assert.deepEqual([duringDeploy.status, duringDeploy.line.status, duringDeploy.lockKept, duringDeploy.notify], [0, 'TICK_ALREADY_RUNNING', true, undefined])
  assert.deepEqual(fs.readdirSync(path.join(root, 'data')).sort(), ['.production-tick.lock', 'production-notify'], '撞鎖後只多了通知紀錄，沒有跑任何 lane')
  const notifyState = JSON.parse(fs.readFileSync(path.join(root, 'data', 'production-notify', 'state.json'), 'utf8'))
  assert.deepEqual(Object.keys(notifyState), ['ops:unresolved'])
})

test('lockHolderAlive 程序外負對照：鎖檔之後才啟動的同名程序算殘鎖；先啟動、後建鎖檔的算活著', async (t) => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lock-identity-')))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const lock = path.join(dir, '.production-tick.lock')
  const sleeper = () => {
    const file = path.join(dir, 'run-podcast-delivery-job.mjs')
    fs.writeFileSync(file, 'setTimeout(() => {}, 30_000)\n')
    const child = spawn(process.execPath, [file], { stdio: 'ignore' })
    t.after(() => { try { child.kill('SIGKILL') } catch {} })
    return child
  }
  fs.writeFileSync(lock, 'old\n')
  const past = new Date(Date.now() - 60_000)
  fs.utimesSync(lock, past, past)
  const reuse = sleeper()
  await new Promise(resolve => setTimeout(resolve, 300))
  assert.equal(lockHolderAlive(String(reuse.pid), { lockMtimeMs: fs.statSync(lock).mtimeMs }), false, '同名、PID 活著，但比鎖檔晚 60 秒啟動')
  const holder = sleeper()
  await new Promise(resolve => setTimeout(resolve, 1300))
  fs.writeFileSync(lock, `${holder.pid}\n`)
  assert.equal(lockHolderAlive(String(holder.pid), { lockMtimeMs: fs.statSync(lock).mtimeMs }), true, '先啟動、後拿鎖')
})

test('ops lane：只認殘鎖；標題固定；持有 PID 與鎖檔時間不同就是新事件，各通知一次，同一次只通知一次', async (t) => {
  assert.equal(classifyLaneResult('ops', { status: 'TICK_ALREADY_RUNNING' }), null)
  const event = classifyLaneResult('ops', { status: 'TICK_LOCK_HOLDER_DEAD', holder_pid: '46160', lock_since: '2026-09-30T12:11:47.000Z', next_action: '清殘鎖' })
  assert.deepEqual([event.kind, event.episode, event.missing, event.next], ['blocked', null, ['持有 PID 46160', '鎖檔時間 2026-09-30T12:11:47.000Z'], '清殘鎖'])
  assert.equal(renderNotification(event).title, '韭菜之聲｜製作排程停擺（殘鎖）')
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ops-notify-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const sent = []
  const transport = async message => { sent.push(message.body); return { outcome: 'sent', channel: 'macos-notification-center' } }
  const notify = async result => { const r = await notifyLaneResult({ podcastDir: root, lane: 'ops', result, transport, secondaries: [] }); await settleSecondaries(); return r.action }
  const first = { status: 'TICK_LOCK_HOLDER_DEAD', holder_pid: '46160', lock_since: '2026-09-30T12:11:47.000Z' }
  assert.deepEqual([await notify(first), await notify(first)], ['notified', 'deduped'])
  assert.equal(await notify({ ...first, holder_pid: '51234', lock_since: '2026-10-08T01:00:00.000Z' }), 'notified', '下一次殘鎖是新事件')
  assert.equal(sent.length, 2)
})
