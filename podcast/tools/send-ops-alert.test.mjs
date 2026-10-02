import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { spawnSync } from 'node:child_process'

import { spawn } from 'node:child_process'
import { OPS_RESEND_MS, OPS_STATE_REL, sendOpsAlert } from './send-ops-alert.mjs'

const TOKEN = '123456:SECRET-TOKEN-VALUE'
function fixture(t, flag = { enabled: true, env_file: '/abs/.env.local' }) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ops-alert-')))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const dir = path.join(root, 'data/production-notify')
  fs.mkdirSync(dir, { recursive: true })
  if (flag) fs.writeFileSync(path.join(dir, 'telegram-channel.json'), JSON.stringify(flag))
  return root
}
const recorder = (outcome = 'sent', error) => {
  const calls = []
  return { calls, transport: async message => { calls.push(message); return { outcome, channel: 'telegram', ...(error ? { error } : {}) } } }
}
const at = minutes => new Date(Date.parse('2026-10-02T08:00:00.000Z') + minutes * 60_000)

test('sendOpsAlert：停用、沒旗標、enabled:false 安靜不送；旗標存在卻壞掉（env_file 相對、JSON 壞、enabled 不是布林）回 config_invalid 帶種類', async (t) => {
  const tg = recorder()
  const args = { title: 'T', body: 'B', transport: tg.transport }
  assert.equal((await sendOpsAlert({ podcastDir: fixture(t), env: { PODCAST_DISABLE_TELEGRAM_ALERT: '1' }, ...args })).action, 'disabled')
  assert.equal((await sendOpsAlert({ podcastDir: fixture(t, null), env: {}, ...args })).action, 'no_channel')
  assert.equal((await sendOpsAlert({ podcastDir: fixture(t, { enabled: false, env_file: '/abs' }), env: {}, ...args })).action, 'no_channel')
  const invalid = async flag => { const r = await sendOpsAlert({ podcastDir: fixture(t, flag), env: {}, ...args }); return [r.action, r.reason] }
  assert.deepEqual(await invalid({ enabled: true, env_file: '.env.local' }), ['config_invalid', 'env_file'])
  assert.deepEqual(await invalid({ enabled: 'yes', env_file: '/abs' }), ['config_invalid', 'enabled'])
  const broken = fixture(t, null)
  fs.writeFileSync(path.join(broken, 'data/production-notify/telegram-channel.json'), '{bad-json')
  assert.deepEqual(await sendOpsAlert({ podcastDir: broken, env: {}, ...args }).then(r => [r.action, r.reason]), ['config_invalid', 'json'])
  assert.equal(tg.calls.length, 0)
})

test('sendOpsAlert：同一則送成後一小時內不重送，滿一小時再提醒；不同內文是不同則', async (t) => {
  const root = fixture(t)
  const tg = recorder()
  const send = (minutes, body = 'production tick 結束碼 3') => sendOpsAlert({ podcastDir: root, env: {}, title: '韭菜之聲｜製作待修', body, now: at(minutes), transport: tg.transport })
  assert.equal(OPS_RESEND_MS, 60 * 60_000)
  assert.deepEqual([(await send(0)).action, (await send(10)).action, (await send(59)).action], ['notified', 'deduped', 'deduped'])
  assert.equal((await send(60)).action, 'notified', '問題持續就每小時提醒一次')
  assert.equal((await send(61, 'production tick 結束碼 1')).action, 'notified')
  assert.equal(tg.calls.length, 3)
})

test('sendOpsAlert：送失敗只記白名單錯誤、不寫 token，下一輪重試；傳輸丟例外也接住', async (t) => {
  const root = fixture(t)
  const leaky = recorder('failed', `boom https://api.telegram.org/bot${TOKEN}/x`)
  const first = await sendOpsAlert({ podcastDir: root, env: {}, title: 'T', body: 'B', now: at(0), transport: leaky.transport })
  assert.deepEqual([first.action, first.error], ['send_failed', 'TRANSPORT_ERROR_UNLISTED'])
  const known = await sendOpsAlert({ podcastDir: root, env: {}, title: 'T', body: 'B', now: at(1), transport: recorder('failed', 'NETWORK_ERROR').transport })
  assert.deepEqual([known.action, known.error], ['send_failed', 'NETWORK_ERROR'], '失敗不算送過，下一輪照送')
  const thrown = await sendOpsAlert({ podcastDir: root, env: {}, title: 'T', body: 'B', now: at(2), transport: async () => { throw Error(TOKEN) } })
  assert.equal(thrown.error, 'TRANSPORT_THREW')
  const dir = path.join(root, 'data/production-notify')
  const files = [path.join(dir, 'log.jsonl'), ...fs.readdirSync(path.join(root, OPS_STATE_REL)).filter(n => n.endsWith('.json')).map(n => path.join(root, OPS_STATE_REL, n))]
  assert.ok(files.length >= 2)
  for (const file of files) assert.equal(fs.readFileSync(file, 'utf8').includes(TOKEN), false, file)
})

test('sendOpsAlert：狀態檔壞掉就當沒送過（寧可多提醒一次）', async (t) => {
  const root = fixture(t)
  const tg = recorder()
  await sendOpsAlert({ podcastDir: root, env: {}, title: 'T', body: 'B', now: at(0), transport: recorder('failed', 'NETWORK_ERROR').transport })
  const [stateName] = fs.readdirSync(path.join(root, OPS_STATE_REL)).filter(n => n.endsWith('.json'))
  fs.writeFileSync(path.join(root, OPS_STATE_REL, stateName), '{broken')
  assert.equal((await sendOpsAlert({ podcastDir: root, env: {}, title: 'T', body: 'B', now: at(0), transport: tg.transport })).action, 'notified')
  assert.equal(tg.calls.length, 1)
})

// 程序外見證：真的 trigger 腳本＋真的 send-ops-alert.mjs，只把 lib/telegram-transport.mjs 換成寫檔的假模組（不連網）。
test('程序外見證：trigger 遇到 tick 回 3／預檢回 1 會把警示送到 Telegram，一小時內不重送；tick 回 4 不送', (t) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'trigger-ops-alert-')))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const tools = path.join(root, 'tools')
  fs.mkdirSync(path.join(tools, 'lib'), { recursive: true })
  fs.copyFileSync(path.join(import.meta.dirname, 'podcast-card-trigger.sh'), path.join(tools, 'podcast-card-trigger.sh'))
  fs.copyFileSync(path.join(import.meta.dirname, 'send-ops-alert.mjs'), path.join(tools, 'send-ops-alert.mjs'))
  fs.copyFileSync(path.join(import.meta.dirname, 'lib', 'telegram-channel-config.mjs'), path.join(tools, 'lib', 'telegram-channel-config.mjs'))
  const sentFile = path.join(root, 'sent.jsonl')
  fs.writeFileSync(path.join(tools, 'lib', 'telegram-transport.mjs'), `import fs from 'node:fs'
export function readTelegramCredentials() { return { token: 'x', chat: 'y' } }
export function telegramTransport() { return async message => {
  if (process.env.FAKE_TG_FAIL === '1') return { outcome: 'failed', error: 'NETWORK_ERROR' }
  fs.appendFileSync(${JSON.stringify(sentFile)}, JSON.stringify(message) + '\\n'); return { outcome: 'sent' } } }
`)
  const flagDir = path.join(root, 'data', 'production-notify')
  fs.mkdirSync(flagDir, { recursive: true })
  fs.writeFileSync(path.join(flagDir, 'telegram-channel.json'), JSON.stringify({ enabled: true, env_file: path.join(root, '.env.local') }))
  const setExits = (preflight, tick) => {
    fs.writeFileSync(path.join(tools, 'run-research-mainline-preflight.mjs'), `process.exit(${preflight})\n`)
    fs.writeFileSync(path.join(tools, 'run-podcast-production-tick.mjs'), `process.exit(${tick})\n`)
  }
  let lastStderr = ''
  const runTrigger = (extra = {}) => { const r = spawnSync('/bin/bash', [path.join(tools, 'podcast-card-trigger.sh'), process.execPath],
    { cwd: root, encoding: 'utf8', timeout: 60_000, env: { HOME: os.homedir(), PATH: '/usr/bin:/bin', PODCAST_DISABLE_DESKTOP_ALERT: '1', ...extra } }); lastStderr = r.stderr; return r.status }
  const sent = () => fs.existsSync(sentFile) ? fs.readFileSync(sentFile, 'utf8').trim().split('\n').map(line => JSON.parse(line)) : []
  setExits(0, 4)
  assert.equal(runTrigger(), 4)
  assert.deepEqual(sent(), [], 'tick 回 4（lane 卡關已逐則通知）不另發通用警示')
  setExits(0, 3)
  assert.equal(runTrigger(), 3)
  assert.equal(runTrigger(), 3)
  assert.deepEqual(sent().map(m => [m.title, /結束碼 3/u.test(m.body)]), [['韭菜之聲｜製作待修', true]], '兩輪只送一次')
  setExits(1, 0)
  assert.equal(runTrigger(), 0)
  assert.deepEqual(sent().slice(1).map(m => [m.title, /結束碼 1/u.test(m.body)]), [['韭菜之聲｜研究待修', true]])
  setExits(0, 1)
  assert.equal(runTrigger({ FAKE_TG_FAIL: '1' }), 1, '送不出去不改變 trigger 結束碼')
  assert.match(lastStderr, /OPS_ALERT_SEND_FAILED NETWORK_ERROR/u, 'trigger 保留警示腳本的 stderr（進 launchd 錯誤日誌）')
  // 旗標存在卻壞掉：不送、trigger 結束碼不變，stderr 留種類但不印旗標內容（Codex AC3 反例）。
  fs.writeFileSync(path.join(flagDir, 'telegram-channel.json'), '{bad-json')
  const before = sent().length
  setExits(0, 3)
  assert.equal(runTrigger(), 3, '旗標壞掉不改變 trigger 結束碼')
  assert.equal(sent().length, before, '旗標壞掉不送')
  assert.match(lastStderr, /OPS_ALERT_CONFIG_INVALID json/u)
  assert.doesNotMatch(lastStderr, /bad-json/u, '不印旗標內容')
})

// 兩個獨立 node 程序同時呼叫 sendOpsAlert（假 transport 慢 400ms），由本程序讀結果。
function racers(root, jobs) {
  const driver = path.join(root, 'race-driver.mjs')
  fs.writeFileSync(driver, `import fs from 'node:fs'
import { sendOpsAlert } from ${JSON.stringify(new URL('./send-ops-alert.mjs', import.meta.url).href)}
const [root, body, out] = process.argv.slice(2)
const result = await sendOpsAlert({ podcastDir: root, env: {}, title: 'T', body, transport: async message => {
  fs.appendFileSync(out, JSON.stringify(message) + '\\n'); await new Promise(r => setTimeout(r, 400)); return { outcome: 'sent' } } })
console.log(JSON.stringify(result))
`)
  const out = path.join(root, 'sent.jsonl')
  return Promise.all(jobs.map(body => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [driver, root, body, out], { stdio: ['ignore', 'pipe', 'pipe'] })
    let text = ''; child.stdout.on('data', c => { text += c })
    child.on('close', code => code === 0 ? resolve(JSON.parse(text.trim()).action) : reject(Error(`child ${code}`)))
  }))).then(actions => ({ actions, sent: fs.existsSync(out) ? fs.readFileSync(out, 'utf8').trim().split('\n').length : 0 }))
}

test('兩個獨立程序同時送同一則：只送一次，另一個回 claimed_elsewhere', async (t) => {
  const root = fixture(t)
  const { actions, sent } = await racers(root, ['same', 'same'])
  assert.equal(sent, 1)
  assert.deepEqual(actions.sort(), ['claimed_elsewhere', 'notified'])
})

test('兩個獨立程序同時送不同則：兩則都送、兩個狀態檔都在（不互相覆蓋）', async (t) => {
  const root = fixture(t)
  const { actions, sent } = await racers(root, ['one', 'two'])
  assert.deepEqual([actions, sent], [['notified', 'notified'], 2])
  assert.equal(fs.readdirSync(path.join(root, OPS_STATE_REL)).filter(n => n.endsWith('.json')).length, 2)
  const again = await Promise.all(['one', 'two'].map(body => sendOpsAlert({ podcastDir: root, env: {}, title: 'T', body, transport: recorder().transport })))
  assert.deepEqual(again.map(r => r.action), ['deduped', 'deduped'], '鎖都有放掉：之後同則照常去重，不是 claimed_elsewhere')
})

test('認領：別的程序送到一半時跳過；那個程序被 kill -9 後立刻可以接手（核心放鎖，不必等過期）', async (t) => {
  const root = fixture(t)
  const driver = path.join(root, 'hang-driver.mjs')
  const marker = path.join(root, 'sending.txt')
  fs.writeFileSync(driver, `import fs from 'node:fs'
import { sendOpsAlert } from ${JSON.stringify(new URL('./send-ops-alert.mjs', import.meta.url).href)}
await sendOpsAlert({ podcastDir: process.argv[2], env: {}, title: 'T', body: 'B', transport: async () => { fs.writeFileSync(process.argv[3], 'x'); await new Promise(resolve => setTimeout(resolve, 60_000)) } })
`)
  // 送到一半要靠計時器卡住：只等一個永不 resolve 的 promise，node 沒有待辦事項會直接結束、鎖也跟著放掉。
  const child = spawn(process.execPath, [driver, root, marker], { stdio: 'ignore' })
  t.after(() => { try { child.kill('SIGKILL') } catch {} })
  const deadline = Date.now() + 5000
  while (!fs.existsSync(marker)) { assert.ok(Date.now() < deadline, '另一個程序已拿到鎖、送到一半'); await new Promise(r => setTimeout(r, 20)) }
  const tg = recorder()
  const send = () => sendOpsAlert({ podcastDir: root, env: {}, title: 'T', body: 'B', transport: tg.transport })
  assert.equal((await send()).action, 'claimed_elsewhere')
  const exited = new Promise(resolve => child.once('exit', resolve))
  child.kill('SIGKILL')
  await exited
  assert.equal((await send()).action, 'notified', '持有者死了，鎖立刻放掉')
  assert.equal(tg.calls.length, 1)
})

test('認領：只有忙碌碼算別人在送；鎖拿不到的其他情況一律丟錯（CLI 會在 stderr 留錯誤種類），不默默吞掉警示', async (t) => {
  const root = fixture(t)
  const dir = path.join(root, OPS_STATE_REL)
  fs.mkdirSync(dir, { recursive: true })
  const { createHash } = await import('node:crypto')
  const key = createHash('sha256').update('T\nB').digest('hex').slice(0, 16)
  const tg = recorder()
  const send = lockRun => sendOpsAlert({ podcastDir: root, env: {}, title: 'T', body: 'B', transport: tg.transport, lockRun })
  const busy = process.platform === 'darwin' ? 75 : 1
  assert.equal((await send(() => ({ status: busy }))).action, 'claimed_elsewhere', '只有忙碌碼算別人在送')
  await assert.rejects(send(() => ({ status: 64 })), error => error.message === 'OPS_ALERT_LOCK_FAILED' && error.code === 'EXIT_64')
  await assert.rejects(send(() => ({ status: null, error: Object.assign(Error('spawn'), { code: 'ENOENT' }) })), error => error.code === 'ENOENT')
  assert.equal(tg.calls.length, 0, '拿不到鎖就不送，也不寫狀態')
  fs.rmSync(path.join(dir, `${key}.lock`), { force: true })
  fs.mkdirSync(path.join(dir, `${key}.lock`))
  await assert.rejects(send(undefined), /EISDIR/u, '鎖檔路徑被佔成目錄：開檔就失敗')
})

test('程序外見證：送不出去、狀態目錄不可寫，stderr 留安全錯誤種類，CLI 結束碼仍是 0', (t) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ops-alert-cli-')))
  t.after(() => { try { fs.chmodSync(path.join(root, OPS_STATE_REL), 0o755) } catch {} fs.rmSync(root, { recursive: true, force: true }) })
  const tools = path.join(root, 'tools'); fs.mkdirSync(path.join(tools, 'lib'), { recursive: true })
  fs.copyFileSync(path.join(import.meta.dirname, 'send-ops-alert.mjs'), path.join(tools, 'send-ops-alert.mjs'))
  fs.copyFileSync(path.join(import.meta.dirname, 'lib', 'telegram-channel-config.mjs'), path.join(tools, 'lib', 'telegram-channel-config.mjs'))
  fs.copyFileSync(path.join(import.meta.dirname, 'lib', 'telegram-transport.mjs'), path.join(tools, 'lib', 'telegram-transport.mjs'))
  const dir = path.join(root, 'data/production-notify'); fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'telegram-channel.json'), JSON.stringify({ enabled: true, env_file: path.join(root, 'missing.env') }))
  const cli = () => spawnSync(process.execPath, [path.join(tools, 'send-ops-alert.mjs'), 'T', 'B'], { encoding: 'utf8', env: { HOME: os.homedir(), PATH: '/usr/bin:/bin' } })
  const noCreds = cli()
  assert.deepEqual([noCreds.status, noCreds.stderr.trim()], [0, 'OPS_ALERT_SEND_FAILED TELEGRAM_CREDENTIALS_MISSING'], '憑證讀不到：不連網、記失敗')
  fs.mkdirSync(path.join(root, OPS_STATE_REL), { recursive: true })
  fs.chmodSync(path.join(root, OPS_STATE_REL), 0o555)
  const readOnly = cli()
  assert.equal(readOnly.status, 0)
  assert.match(readOnly.stderr.trim(), /^OPS_ALERT_FAILED Error:EACCES$/u)
})

// 程序外見證（雙通道則數）：整包 tools 複製到暫存 podcast 目錄，放殘鎖；預檢換成直接成功的空殼；
// lib/telegram-transport.mjs 換成寫檔的假模組（具名 ops 通知與 shell 通用警示共用）；跑真的 trigger 兩輪。
test('CLI 經 symlink 路徑呼叫照樣執行（macOS 的 /var、/tmp 都是 symlink）：旗標壞掉照樣在 stderr 留種類', (t) => {
  const root = fixture(t, null)
  fs.writeFileSync(path.join(root, 'data/production-notify/telegram-channel.json'), '{bad-json')
  const tools = path.join(root, 'tools')
  fs.mkdirSync(path.join(tools, 'lib'), { recursive: true })
  for (const file of ['send-ops-alert.mjs', 'lib/telegram-transport.mjs', 'lib/telegram-channel-config.mjs']) fs.copyFileSync(path.join(import.meta.dirname, file), path.join(tools, file))
  const link = `${root}-link`
  fs.symlinkSync(root, link)
  t.after(() => fs.rmSync(link, { force: true }))
  const r = spawnSync(process.execPath, [path.join(link, 'tools', 'send-ops-alert.mjs'), 'T', 'B'], { encoding: 'utf8', env: { HOME: os.homedir(), PATH: '/usr/bin:/bin' } })
  assert.deepEqual([r.status, JSON.parse(r.stdout.trim()).action, r.stderr.trim()], [0, 'config_invalid', 'OPS_ALERT_CONFIG_INVALID json'])
})

test('同一次殘鎖的手機則數：第一輪 2 則（具名殘鎖＋通用製作待修，刻意的雙保險），同一小時第二輪 0 則', (t) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stale-lock-phone-')))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const tools = path.join(root, 'tools')
  fs.cpSync(import.meta.dirname, tools, { recursive: true, dereference: true })
  fs.writeFileSync(path.join(tools, 'run-research-mainline-preflight.mjs'), 'process.exit(0)\n')
  const sentFile = path.join(root, 'sent.jsonl')
  fs.writeFileSync(path.join(tools, 'lib', 'telegram-transport.mjs'), `import fs from 'node:fs'
export const TELEGRAM_CHANNEL = 'telegram'
export function readTelegramCredentials() { return { token: 'x', chat: 'y' } }
export function telegramTransport() { return async message => { fs.appendFileSync(${JSON.stringify(sentFile)}, JSON.stringify({ title: message.title }) + '\\n'); return { outcome: 'sent', channel: 'telegram' } } }
`)
  const dir = path.join(root, 'data', 'production-notify'); fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'telegram-channel.json'), JSON.stringify({ enabled: true, env_file: path.join(root, '.env.local') }))
  fs.writeFileSync(path.join(root, 'data', '.production-tick.lock'), '99999\n')
  const trigger = () => spawnSync('/bin/bash', [path.join(tools, 'podcast-card-trigger.sh'), process.execPath],
    { encoding: 'utf8', timeout: 120_000, env: { HOME: os.homedir(), PATH: '/usr/bin:/bin', PODCAST_DISABLE_DESKTOP_ALERT: '1' } })
  const titles = () => fs.existsSync(sentFile) ? fs.readFileSync(sentFile, 'utf8').trim().split('\n').map(line => JSON.parse(line).title) : []
  const first = trigger()
  assert.equal(first.status, 3, first.stderr.slice(0, 300))
  assert.deepEqual(titles().sort(), ['韭菜之聲｜製作待修', '韭菜之聲｜製作排程停擺（殘鎖）'])
  assert.equal(trigger().status, 3)
  assert.equal(titles().length, 2, '同一次殘鎖、同一小時內：具名通知依 signature 去重、通用警示依小時去重')
  assert.equal(fs.existsSync(path.join(root, 'data', '.production-tick.lock')), true, '仍不自動清鎖')
})
