import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { spawnSync } from 'node:child_process'
import { readTelegramChannelConfig, safeErrorKind, TELEGRAM_CHANNEL_FLAG_REL } from './telegram-channel-config.mjs'

function root(t, content) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'tg-flag-')))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  if (content !== undefined) {
    fs.mkdirSync(path.join(dir, path.dirname(TELEGRAM_CHANNEL_FLAG_REL)), { recursive: true })
    fs.writeFileSync(path.join(dir, TELEGRAM_CHANNEL_FLAG_REL), typeof content === 'string' ? content : JSON.stringify(content))
  }
  return dir
}

test('readTelegramChannelConfig：不存在＝absent；enabled:false＝disabled；其他壞掉的情況各回 invalid 與種類；正常回 envFile', (t) => {
  assert.deepEqual(readTelegramChannelConfig(root(t)), { state: 'absent' })
  assert.deepEqual(readTelegramChannelConfig(root(t, { enabled: false })), { state: 'disabled' })
  assert.deepEqual(readTelegramChannelConfig(root(t, { enabled: true, env_file: '/abs/.env.local' })), { state: 'enabled', envFile: '/abs/.env.local' })
  assert.deepEqual(readTelegramChannelConfig(root(t, '{bad-json')), { state: 'invalid', reason: 'json' })
  assert.deepEqual(readTelegramChannelConfig(root(t, { enabled: 'yes', env_file: '/abs' })), { state: 'invalid', reason: 'enabled' })
  assert.deepEqual(readTelegramChannelConfig(root(t, { enabled: true, env_file: '.env.local' })), { state: 'invalid', reason: 'env_file' })
  assert.deepEqual(readTelegramChannelConfig(root(t, { enabled: true })), { state: 'invalid', reason: 'env_file' })
  const unreadable = root(t, { enabled: true, env_file: '/abs' })
  const flag = path.join(unreadable, TELEGRAM_CHANNEL_FLAG_REL)
  fs.chmodSync(flag, 0o000)
  try { assert.deepEqual(readTelegramChannelConfig(unreadable), { state: 'invalid', reason: 'unreadable:EACCES' }) } finally { fs.chmodSync(flag, 0o600) }
  const dangling = root(t)
  fs.mkdirSync(path.join(dangling, path.dirname(TELEGRAM_CHANNEL_FLAG_REL)), { recursive: true })
  fs.symlinkSync(path.join(dangling, 'gone.json'), path.join(dangling, TELEGRAM_CHANNEL_FLAG_REL))
  assert.deepEqual(readTelegramChannelConfig(dangling), { state: 'invalid', reason: 'dangling' }, '路徑在、目標不在：設定故障，不是沒設定')
  const linked = root(t)
  fs.mkdirSync(path.join(linked, path.dirname(TELEGRAM_CHANNEL_FLAG_REL)), { recursive: true })
  fs.writeFileSync(path.join(linked, 'real.json'), JSON.stringify({ enabled: true, env_file: '/abs/.env.local' }))
  fs.symlinkSync(path.join(linked, 'real.json'), path.join(linked, TELEGRAM_CHANNEL_FLAG_REL))
  assert.equal(readTelegramChannelConfig(linked).state, 'enabled', '指向有效檔的 symlink 照常')
  // 「沒設定」要逐層證明：任何一層父目錄是失效 symlink 或不是目錄，都是故障；父目錄是解得開的 symlink、裡面沒旗標，才是 absent。
  const layered = (setup) => { const dir = root(t); setup(dir); return readTelegramChannelConfig(dir) }
  assert.deepEqual(layered(dir => { fs.mkdirSync(path.join(dir, 'data')); fs.symlinkSync(path.join(dir, 'gone'), path.join(dir, 'data', 'production-notify')) }), { state: 'invalid', reason: 'dangling' })
  assert.deepEqual(layered(dir => fs.symlinkSync(path.join(dir, 'gone'), path.join(dir, 'data'))), { state: 'invalid', reason: 'dangling' })
  assert.deepEqual(layered(dir => { fs.mkdirSync(path.join(dir, 'data')); fs.writeFileSync(path.join(dir, 'data', 'production-notify'), '') }), { state: 'invalid', reason: 'unreadable:ENOTDIR' })
  assert.deepEqual(layered(dir => { fs.mkdirSync(path.join(dir, 'real-notify')); fs.mkdirSync(path.join(dir, 'data')); fs.symlinkSync(path.join(dir, 'real-notify'), path.join(dir, 'data', 'production-notify')) }), { state: 'absent' })
  assert.deepEqual(layered(dir => fs.mkdirSync(path.join(dir, 'data'))), { state: 'absent' }, 'data 在、production-notify 不在')
  assert.deepEqual(layered(() => {}), { state: 'absent' }, '連 data 都不在')
})

test('safeErrorKind：只放白名單形狀；名稱或代碼長得不像就換成固定字串，不插值任意內容', () => {
  assert.equal(safeErrorKind(Object.assign(new Error('x'), { code: 'EACCES' })), 'Error:EACCES')
  assert.equal(safeErrorKind(new TypeError('x')), 'TypeError')
  assert.equal(safeErrorKind({ name: 'token=abc', code: 'secret value' }), 'Error')
  assert.equal(safeErrorKind({ name: 'RangeError', code: 'abc/def' }), 'RangeError')
  assert.equal(safeErrorKind(null), 'Error')
  const throwingString = { toString() { throw Error('no') } }
  assert.equal(safeErrorKind({ name: throwingString, code: throwingString }), 'Error', '轉字串丟錯也退回固定種類，分類器自己不丟錯')
})

// production-notify（C1）用同一份解讀：旗標壞掉回空、在 stderr 留種類、不印內容；沒設定或刻意停用則安靜。
test('production-notify 的 secondaryTransports：旗標壞掉回空並在 stderr 留種類；沒旗標、enabled:false 安靜', (t) => {
  const run = dir => spawnSync(process.execPath, ['--input-type=module', '-e',
    `import { secondaryTransports } from ${JSON.stringify(path.join(import.meta.dirname, 'production-notify.mjs'))}; console.log(secondaryTransports(${JSON.stringify(dir)}, { env: {} }).length)`],
    { encoding: 'utf8' })
  const broken = run(root(t, '{bad-json'))
  assert.deepEqual([broken.stdout.trim(), /TELEGRAM_CHANNEL_CONFIG_INVALID json/u.test(broken.stderr), broken.stderr.includes('bad-json')], ['0', true, false])
  for (const dir of [root(t), root(t, { enabled: false })]) {
    const quiet = run(dir)
    assert.deepEqual([quiet.stdout.trim(), quiet.stderr], ['0', ''])
  }
  // 旗標有效、憑證檔在但讀不了：回空、stderr 留種類，不印 token。
  const credsDir = root(t)
  const envFile = path.join(credsDir, '.env.local')
  fs.writeFileSync(envFile, 'TELEGRAM_BOT_TOKEN=secret-token-value\nTELEGRAM_CHAT_ID=42\n', { mode: 0o000 })
  t.after(() => { try { fs.chmodSync(envFile, 0o600) } catch {} })
  fs.mkdirSync(path.join(credsDir, path.dirname(TELEGRAM_CHANNEL_FLAG_REL)), { recursive: true })
  fs.writeFileSync(path.join(credsDir, TELEGRAM_CHANNEL_FLAG_REL), JSON.stringify({ enabled: true, env_file: envFile }))
  const creds = run(credsDir)
  assert.deepEqual([creds.stdout.trim(), creds.stderr.trim(), creds.stderr.includes('secret-token-value')], ['0', 'TELEGRAM_CHANNEL_CREDENTIALS_READ_FAILED Error:EACCES', false])
})

test('production-notify 的 secondaryTransports：transport 建不起來另記一類，不和讀憑證失敗混在一起', async (t) => {
  const { secondaryTransports } = await import('./production-notify.mjs')
  const dir = root(t, { enabled: true, env_file: '/abs/.env.local' })
  let stderr = ''
  const original = process.stderr.write
  process.stderr.write = function (chunk) { stderr += chunk; return true }
  let result
  try {
    result = secondaryTransports(dir, { env: {}, readCredentials: () => ({ token: 't', chat: 'c' }), makeTransport: () => { throw Object.assign(new RangeError('bad'), { code: 'E_INIT' }) } })
  } finally { process.stderr.write = original }
  assert.deepEqual([result, stderr], [[], 'TELEGRAM_CHANNEL_TRANSPORT_INIT_FAILED RangeError:E_INIT\n'])
})
