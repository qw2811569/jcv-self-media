import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import test from 'node:test'

import { notifyLaneResult, SECONDARY_DEADLINE_MS, secondaryStateFile, secondaryTransports, settleSecondaries } from './production-notify.mjs'
import https from 'node:https'
import net from 'node:net'
import { EventEmitter } from 'node:events'
import { Readable } from 'node:stream'
import { CONNECT_ATTEMPT_TIMEOUT_MS, httpsPostJson, MAX_RESPONSE_BYTES, readTelegramCredentials, telegramTransport } from './telegram-transport.mjs'

const TOKEN = '123456:SECRET-TOKEN-VALUE'
const CARDS_DONE = { episode: 'ep56', status: 'CARDS_VERIFIED' }

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'notify-telegram-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  return root
}

const recorder = (outcome = 'sent') => {
  const calls = []
  const transport = async message => { calls.push(message); return { outcome, channel: 'macos-notification-center' } }
  return { calls, transport }
}

function fakeSecondary(sequence) {
  const calls = []
  let i = 0
  const transport = async message => {
    calls.push(message)
    const next = sequence[Math.min(i++, sequence.length - 1)]
    if (next === 'throw') throw Error(`boom ${TOKEN}`)
    return { outcome: next, channel: 'telegram', ...(next === 'failed' ? { error: 'HTTP_502_OK_false' } : {}) }
  }
  return { calls, secondaries: [{ channel: 'telegram', transport }] }
}

// 攔截 https.request：記下 url、選項與送出的 body，回一個假的回應串流；不連網。
function fakeHttpsRequest(seen, status, json) {
  return (url, options, onResponse) => {
    const req = new EventEmitter()
    req.end = body => {
      seen.push({ url: String(url), options, body: JSON.parse(body) })
      setImmediate(() => { const res = Readable.from([Buffer.from(JSON.stringify(json))]); res.statusCode = status; onResponse(res) })
    }
    return req
  }
}

const state = root => JSON.parse(fs.readFileSync(path.join(root, 'data/production-notify/state.json'), 'utf8'))
// 次要通道紀錄每個 key 一個檔；讀回成 { key: record }。
const secondaryState = root => {
  const dir = path.join(root, 'data/production-notify/secondary-state')
  return Object.fromEntries(fs.readdirSync(dir).filter(name => name.endsWith('.json'))
    .map(name => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'))).map(record => [record.key, record]))
}
// 次要通道在背景送；需要「一則一則依序」語意的測試，用這個等背景送完再往下。
const notify = async args => { const result = await notifyLaneResult(args); await settleSecondaries(); return result }

test('secondaryTransports：沒旗標、旗標未啟用、停用環境變數都回空；啟用才有 telegram', (t) => {
  const root = fixture(t)
  assert.deepEqual(secondaryTransports(root, { env: {} }), [])
  const flag = path.join(root, 'data/production-notify/telegram-channel.json')
  fs.mkdirSync(path.dirname(flag), { recursive: true })
  fs.writeFileSync(flag, JSON.stringify({ enabled: false }))
  assert.deepEqual(secondaryTransports(root, { env: {} }), [])
  fs.writeFileSync(flag, JSON.stringify({ enabled: true, env_file: path.join(root, '.env.local') }))
  assert.equal(secondaryTransports(root, { env: {} })[0].channel, 'telegram')
  assert.deepEqual(secondaryTransports(root, { env: { PODCAST_DISABLE_TELEGRAM_ALERT: '1' } }), [])
  fs.writeFileSync(flag, '{not json')
  assert.deepEqual(secondaryTransports(root, { env: {} }), [], '旗標壞掉就當沒有次要通道')
})

test('次要通道：同狀態只送一次；主通道結果與既有 key 不受影響', async (t) => {
  const root = fixture(t)
  const primary = recorder()
  const tg = fakeSecondary(['sent'])
  const first = await notify({ podcastDir: root, lane: 'cards', result: CARDS_DONE, transport: primary.transport, secondaries: tg.secondaries })
  assert.equal(first.action, 'notified')
  const second = await notify({ podcastDir: root, lane: 'cards', result: CARDS_DONE, transport: primary.transport, secondaries: tg.secondaries })
  assert.equal(second.action, 'deduped')
  assert.equal(primary.calls.length, 1)
  assert.equal(tg.calls.length, 1, 'telegram 也去重')
  const s = state(root)
  assert.equal(s['cards:ep56'].outcome, 'sent')
  assert.equal(secondaryState(root)['cards:ep56#telegram'].outcome, 'sent')
  assert.deepEqual(Object.keys(s), ['cards:ep56'], '主通道 state.json 不含次要通道 key')
  assert.equal(s['cards:ep56'].channel, 'macos-notification-center', '主通道紀錄不被次要通道覆寫')
})

test('次要通道失敗：下一次重送、主通道照常去重；連續失敗到上限就停', async (t) => {
  const root = fixture(t)
  const primary = recorder()
  const tg = fakeSecondary(['failed', 'sent'])
  await notify({ podcastDir: root, lane: 'cards', result: CARDS_DONE, transport: primary.transport, secondaries: tg.secondaries })
  assert.equal(secondaryState(root)['cards:ep56#telegram'].outcome, 'failed')
  const again = await notify({ podcastDir: root, lane: 'cards', result: CARDS_DONE, transport: primary.transport, secondaries: tg.secondaries })
  assert.equal(again.action, 'deduped', '主通道不因次要通道失敗而重送')
  assert.equal(tg.calls.length, 2, 'telegram 失敗後下一次重送')
  assert.equal(secondaryState(root)['cards:ep56#telegram'].outcome, 'sent')

  const root2 = fixture(t)
  const always = fakeSecondary(['failed'])
  for (let i = 0; i < 9; i++) {
    await notify({ podcastDir: root2, lane: 'cards', result: CARDS_DONE, transport: primary.transport, secondaries: always.secondaries })
  }
  assert.equal(always.calls.length, 6, '同一狀態最多重試 6 次')
  assert.equal(secondaryState(root2)['cards:ep56#telegram'].failed_sends, 6)
})

test('次要通道丟例外：主通道仍回 notified，紀錄不含 token', async (t) => {
  const root = fixture(t)
  const primary = recorder()
  const tg = fakeSecondary(['throw'])
  const result = await notify({ podcastDir: root, lane: 'cards', result: CARDS_DONE, transport: primary.transport, secondaries: tg.secondaries })
  assert.equal(result.action, 'notified')
  const log = fs.readFileSync(path.join(root, 'data/production-notify/log.jsonl'), 'utf8')
  assert.equal(log.includes(TOKEN), false)
  assert.equal(secondaryState(root)['cards:ep56#telegram'].error, 'TRANSPORT_THREW')
})

test('telegramTransport：只有 HTTP 200 且 ok:true 才算送出；錯誤訊息不帶 token', async () => {
  const credentials = { token: TOKEN, chat: '42' }
  const seen = []
  const reply = (status, json) => async (url, init) => {
    seen.push({ url, body: JSON.parse(init.body) })
    return { status, json: async () => { if (json === undefined) throw Error('no json'); return json } }
  }
  assert.equal((await telegramTransport({ credentials, fetchImpl: reply(200, { ok: true }) })({ title: 'T', body: 'B' })).outcome, 'sent')
  assert.equal(seen[0].body.chat_id, '42')
  assert.equal(seen[0].body.text, 'T\nB')
  for (const [status, json] of [[200, { ok: false }], [401, { ok: false }], [200, undefined], [500, { ok: true }]]) {
    const r = await telegramTransport({ credentials, fetchImpl: reply(status, json) })({ title: 'T', body: 'B' })
    assert.equal(r.outcome, 'failed', `${status} ${JSON.stringify(json)}`)
    assert.equal(r.error.includes(TOKEN), false)
  }
  const thrown = await telegramTransport({ credentials, fetchImpl: async () => { throw Error(`fail https://api.telegram.org/bot${TOKEN}/x`) } })({ title: 'T', body: 'B' })
  assert.deepEqual([thrown.outcome, thrown.error], ['failed', 'NETWORK_ERROR'])
  const slow = await telegramTransport({ credentials, timeoutMs: 20, fetchImpl: (url, init) => new Promise((_, reject) => {
    init.signal.addEventListener('abort', () => reject(Object.assign(Error('aborted'), { name: 'AbortError' })))
  }) })({ title: 'T', body: 'B' })
  assert.deepEqual([slow.outcome, slow.error], ['failed', 'TIMEOUT'])
  assert.equal((await telegramTransport({ credentials: null })({ title: 'T', body: 'B' })).error, 'TELEGRAM_CREDENTIALS_MISSING')
})

test('readTelegramCredentials：env 優先、缺的才從 env 檔補、引號會拿掉、缺任一就 null', (t) => {
  const root = fixture(t)
  const envFile = path.join(root, '.env.local')
  fs.writeFileSync(envFile, `OTHER=1\nTELEGRAM_BOT_TOKEN='file-token'\nexport TELEGRAM_CHAT_ID="99"\n`)
  assert.deepEqual(readTelegramCredentials({ env: {}, envFile }), { token: 'file-token', chat: '99' })
  assert.deepEqual(readTelegramCredentials({ env: { TELEGRAM_BOT_TOKEN: 'env-token' }, envFile }), { token: 'env-token', chat: '99' })
  assert.equal(readTelegramCredentials({ env: {}, envFile: null }), null)
  assert.equal(readTelegramCredentials({ env: { TELEGRAM_BOT_TOKEN: 'x' } }), null)
})

test('啟用旗標缺少絕對 env_file 時不得建立次要通道', (t) => {
  const root = fixture(t)
  const flag = path.join(root, 'data/production-notify/telegram-channel.json')
  fs.mkdirSync(path.dirname(flag), { recursive: true })
  const counts = []
  for (const config of [{ enabled: true }, { enabled: true, env_file: '.env.local' }]) {
    fs.writeFileSync(flag, JSON.stringify(config))
    counts.push(secondaryTransports(root, { env: { TELEGRAM_BOT_TOKEN: 'env-token', TELEGRAM_CHAT_ID: '42' } }).length)
  }
  assert.deepEqual(counts, [0, 0], '缺欄位與相對路徑均不得啟用')
})

test('次要通道回傳的錯誤文字不得把憑證寫入 log 或 state', async (t) => {
  const root = fixture(t)
  await notify({ podcastDir: root, lane: 'cards', result: CARDS_DONE,
    transport: recorder().transport,
    secondaries: [{ channel: 'telegram', transport: async () => ({ outcome: 'failed', error: `network https://api.telegram.org/bot${TOKEN}/sendMessage` }) }] })
  const log = fs.readFileSync(path.join(root, 'data/production-notify/log.jsonl'), 'utf8')
  const persisted = fs.readFileSync(path.join(root, 'data/production-notify/state.json'), 'utf8')
  const secondary = fs.readFileSync(secondaryStateFile(root, 'cards:ep56#telegram'), 'utf8')
  assert.equal(log.includes(TOKEN), false)
  assert.equal(persisted.includes(TOKEN), false)
  assert.equal(secondary.includes(TOKEN), false)
  assert.equal(JSON.parse(secondary).error, 'TRANSPORT_ERROR_UNLISTED', '次要紀錄必須存在，否則上面三條是空轉')
})

test('次要通道等待期間，另一 lane 可完成；交錯寫入保留四個 state key', async (t) => {
  const root = fixture(t)
  let release
  const gate = new Promise(resolve => { release = resolve })
  let entered
  const started = new Promise(resolve => { entered = resolve })
  const cards = notifyLaneResult({ podcastDir: root, lane: 'cards', result: CARDS_DONE,
    transport: recorder().transport,
    secondaries: [{ channel: 'telegram', transport: async () => { entered(); await gate; return { outcome: 'sent' } } }] })
  await started
  // 這一則不能等背景（cards 的 Telegram 正被刻意卡住），所以用原呼叫，不用 notify()。
  const delivery = await notifyLaneResult({ podcastDir: root, lane: 'delivery', result: { episode: 'ep56', status: 'DELIVERED' },
    transport: recorder().transport,
    secondaries: [{ channel: 'telegram', transport: async () => ({ outcome: 'sent' }) }] })
  assert.equal(delivery.action, 'notified')
  release()
  assert.equal((await cards).action, 'notified')
  await settleSecondaries()
  assert.deepEqual(Object.keys(state(root)).sort(), ['cards:ep56', 'delivery:ep56'])
  assert.deepEqual(Object.keys(secondaryState(root)).sort(), ['cards:ep56#telegram', 'delivery:ep56#telegram'])
})

test('次要通道等待時，主通道仍應開始送出', async (t) => {
  const root = fixture(t)
  let release
  const gate = new Promise(resolve => { release = resolve })
  let entered
  const started = new Promise(resolve => { entered = resolve })
  const primary = recorder()
  const pending = notifyLaneResult({ podcastDir: root, lane: 'cards', result: CARDS_DONE,
    transport: primary.transport,
    secondaries: [{ channel: 'telegram', transport: async () => { entered(); await gate; return { outcome: 'sent' } } }] })
  await started
  try {
    assert.equal(primary.calls.length, 1, 'Telegram 等待不得延後桌面通知')
  } finally {
    release()
    await pending
  }
})

test('次要通道永不回來：最多等 secondaryDeadlineMs；逾時後才回來的結果不寫入；同 key 下一則不被卡住', async (t) => {
  const root = fixture(t)
  assert.equal(SECONDARY_DEADLINE_MS, 12_000)
  let late
  const hanging = [{ channel: 'telegram', transport: () => new Promise(resolve => { late = resolve }) }]
  const first = await notifyLaneResult({ podcastDir: root, lane: 'cards', result: CARDS_DONE, transport: recorder().transport,
    secondaries: hanging, secondaryDeadlineMs: 30 })
  assert.equal(first.action, 'notified')
  let guard
  const settled = await Promise.race([settleSecondaries().then(() => 'SETTLED'), new Promise(resolve => { guard = setTimeout(resolve, 2000, 'STILL_WAITING') })])
  clearTimeout(guard)
  assert.equal(settled, 'SETTLED', '背景送出最多佔用 secondaryDeadlineMs，不得等到 transport 自己回來')
  assert.deepEqual([secondaryState(root)['cards:ep56#telegram'].outcome, secondaryState(root)['cards:ep56#telegram'].error], ['failed', 'SECONDARY_DEADLINE'])
  late({ outcome: 'sent', channel: 'telegram' })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(secondaryState(root)['cards:ep56#telegram'].outcome, 'failed', '逾時後回來的 sent 不可覆寫紀錄')
  const second = await notify({ podcastDir: root, lane: 'cards', result: CARDS_DONE, transport: recorder().transport,
    secondaries: hanging, secondaryDeadlineMs: 30 })
  assert.equal(second.action, 'deduped', '同 key 下一則照常處理')
  assert.equal(secondaryState(root)['cards:ep56#telegram'].failed_sends, 2)
})

test('六次失敗後改每小時重送：59 分不送、61 分送，送成就停', async (t) => {
  const root = fixture(t)
  const tg = fakeSecondary(['failed', 'failed', 'failed', 'failed', 'failed', 'failed', 'sent'])
  const at = minutes => new Date(Date.parse('2026-10-02T08:00:00.000Z') + minutes * 60_000)
  const call = minutes => notify({ podcastDir: root, lane: 'cards', result: CARDS_DONE, now: at(minutes),
    transport: recorder().transport, secondaries: tg.secondaries })
  for (let i = 0; i < 6; i++) await call(i * 10)
  assert.equal(tg.calls.length, 6)
  await call(50 + 59)
  assert.equal(tg.calls.length, 6, '最後一次失敗後未滿一小時不送')
  await call(50 + 61)
  assert.equal(tg.calls.length, 7, '滿一小時再試一次')
  assert.equal(secondaryState(root)['cards:ep56#telegram'].outcome, 'sent')
  await call(50 + 200)
  assert.equal(tg.calls.length, 7, '送成之後同狀態不再送')
})

test('反證：有無次要通道，主通道 state.json 逐位元組相同（次要通道不增加 state.json 的讀改寫）', async (t) => {
  const now = new Date('2026-10-02T08:00:00.000Z')
  const withTg = fixture(t); const without = fixture(t)
  for (const [root, secondaries] of [[withTg, fakeSecondary(['sent']).secondaries], [without, []]]) {
    await notify({ podcastDir: root, lane: 'cards', result: CARDS_DONE, now, transport: recorder().transport, secondaries })
    await notify({ podcastDir: root, lane: 'delivery', result: { episode: 'ep56', status: 'DELIVERED' }, now, transport: recorder().transport, secondaries })
  }
  const bytes = root => fs.readFileSync(path.join(root, 'data/production-notify/state.json'))
  assert.ok(bytes(withTg).equals(bytes(without)))
  assert.equal(fs.existsSync(path.join(without, 'data/production-notify/secondary-state')), false)
  assert.deepEqual(Object.keys(secondaryState(withTg)).sort(), ['cards:ep56#telegram', 'delivery:ep56#telegram'])
})

test('錯誤白名單：已知種類照存；outcome 不是 sent 一律記 failed', async (t) => {
  const root = fixture(t)
  const seen = []
  for (const [lane, reply] of [['cards', { outcome: 'failed', error: 'HTTP_502_OK_false' }], ['delivery', { outcome: 'disabled' }]]) {
    await notify({ podcastDir: root, lane, result: lane === 'cards' ? CARDS_DONE : { episode: 'ep56', status: 'DELIVERED' },
      transport: recorder().transport, secondaries: [{ channel: 'telegram', transport: async () => reply }] })
    const record = secondaryState(root)[`${lane}:ep56#telegram`]
    seen.push([record.outcome, record.error])
  }
  assert.deepEqual(seen, [['failed', 'HTTP_502_OK_false'], ['failed', 'TRANSPORT_ERROR_UNLISTED']])
})

test('同 key 跨 process 重疊：較晚寫入的舊結果蓋掉 sent 時，只會再推一次就重新去重', async (t) => {
  const root = fixture(t)
  const tg = fakeSecondary(['sent'])
  const send = () => notify({ podcastDir: root, lane: 'cards', result: CARDS_DONE, transport: recorder().transport, secondaries: tg.secondaries })
  await send()
  // 模擬另一個 process 同時處理同一 key、送失敗、較晚寫入：它的 failed 紀錄蓋掉這邊的 sent。
  const file = secondaryStateFile(root, 'cards:ep56#telegram')
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), outcome: 'failed', error: 'NETWORK_ERROR', failed_sends: 1 }))
  await send(); await send()
  assert.equal(tg.calls.length, 2, '被蓋掉後只重推一次')
  assert.equal(state(root)['cards:ep56'].outcome, 'sent', '主通道紀錄不受影響')
})

// 程序外見證：真的開多個 node process 同時寫，再由本 process 讀回判斷（不靠單 process 的模擬覆寫）。
function runChildren(root, jobs) {
  const driver = path.join(root, 'notify-driver.mjs')
  fs.writeFileSync(driver, `import { notifyLaneResult, settleSecondaries } from ${JSON.stringify(new URL('./production-notify.mjs', import.meta.url).href)}
const [root, first, count, delayMs, mode] = process.argv.slice(2)
let sends = 0
const secondaries = [{ channel: 'telegram', transport: async () => { sends += 1; await new Promise(r => setTimeout(r, Number(delayMs))); return { outcome: 'sent', channel: 'telegram' } } }]
const transport = async () => ({ outcome: 'sent', channel: 'macos-notification-center' })
await Promise.all(Array.from({ length: Number(count) }, (_, i) => notifyLaneResult({ podcastDir: root, lane: 'cards',
  result: { episode: 'ep' + (Number(first) + i), status: 'CARDS_VERIFIED' }, transport, secondaries })))
if (mode !== 'nosettle') await settleSecondaries()
console.log(JSON.stringify({ sends }))
`)
  return Promise.all(jobs.map(([first, count, delayMs, mode = 'settle']) => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [driver, root, String(first), String(count), String(delayMs), mode], { stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''; let err = ''
    child.stdout.on('data', chunk => { out += chunk }); child.stderr.on('data', chunk => { err += chunk })
    child.on('close', code => (code === 0 ? resolve(JSON.parse(out.trim().split('\n').at(-1)).sends) : reject(Error(`child ${code}: ${err}`))))
  })))
}

test('程序外見證：8 個 process 同時寫 40 個不同 key，紀錄一筆不少，第二輪零重送', async (t) => {
  const root = fixture(t)
  const sends = await runChildren(root, Array.from({ length: 8 }, (_, i) => [1 + i * 5, 5, 5]))
  assert.equal(sends.reduce((a, b) => a + b, 0), 40)
  const records = secondaryState(root)
  assert.equal(Object.keys(records).length, 40)
  assert.ok(Object.values(records).every(record => record.outcome === 'sent'))
  const tg = fakeSecondary(['sent'])
  for (let n = 1; n <= 40; n++) {
    await notify({ podcastDir: root, lane: 'cards', result: { episode: `ep${n}`, status: 'CARDS_VERIFIED' }, transport: recorder().transport, secondaries: tg.secondaries })
  }
  assert.equal(tg.calls.length, 0, '沒有任何 key 的紀錄被別的 process 蓋掉')
})

test('程序外見證：呼叫端不等也不 settle，process 自然結束前背景送出已完成並落紀錄', async (t) => {
  const root = fixture(t)
  await runChildren(root, [[70, 3, 300, 'nosettle']])
  const records = secondaryState(root)
  assert.deepEqual(Object.keys(records).sort(), ['cards:ep70#telegram', 'cards:ep71#telegram', 'cards:ep72#telegram'])
  assert.ok(Object.values(records).every(record => record.outcome === 'sent'))
})

test('程序外見證：兩個 process 同時處理同一 key，最多各送一次，之後去重', async (t) => {
  const root = fixture(t)
  const sends = await runChildren(root, [[90, 1, 200], [90, 1, 200]])
  const total = sends.reduce((a, b) => a + b, 0)
  assert.ok(total >= 1 && total <= 2, `同 key 重疊最多重複一次，實際 ${total}`)
  const tg = fakeSecondary(['sent'])
  await notify({ podcastDir: root, lane: 'cards', result: { episode: 'ep90', status: 'CARDS_VERIFIED' }, transport: recorder().transport, secondaries: tg.secondaries })
  assert.equal(tg.calls.length, 0)
})

test('六次失敗後時鐘倒退：不能讓慢速重試再延後超過一小時', async (t) => {
  const root = fixture(t)
  const tg = fakeSecondary(['failed'])
  const at = minutes => new Date(Date.parse('2026-10-02T08:00:00.000Z') + minutes * 60_000)
  const send = minutes => notify({ podcastDir: root, lane: 'cards', result: CARDS_DONE, now: at(minutes),
    transport: recorder().transport, secondaries: tg.secondaries })
  for (let i = 0; i < 6; i++) await send(i * 10)
  await send(-120) // wall clock 校回兩小時；六次失敗的最後紀錄仍在 50 分。
  await send(-59) // 倒退後經過 61 分，仍未追上舊紀錄的時間。
  assert.equal(tg.calls.length, 7, '倒退後已過一小時，應再試一次；不能等時鐘追上舊紀錄')
})

test('次要紀錄檔毀損：主通道照常，log 留 SECONDARY_FAULT', async (t) => {
  const root = fixture(t)
  const dir = path.join(root, 'data/production-notify')
  const file = secondaryStateFile(root, 'cards:ep56#telegram')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, '{broken')
  const tg = fakeSecondary(['sent'])
  const result = await notify({ podcastDir: root, lane: 'cards', result: CARDS_DONE, transport: recorder().transport, secondaries: tg.secondaries })
  assert.equal(result.action, 'notified')
  assert.equal(tg.calls.length, 0, '讀不到自己的紀錄就不送，避免重複推播')
  const log = fs.readFileSync(path.join(dir, 'log.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line))
  assert.deepEqual(log.filter(row => row.error === 'SECONDARY_FAULT').map(row => row.key), ['cards:ep56#telegram'])
})

test('正式接線：沒傳 secondaries 時讀旗標與 env_file，經真 telegramTransport 送出（https.request 換成假的，不連網）', async (t) => {
  const root = fixture(t)
  const dir = path.join(root, 'data/production-notify')
  fs.mkdirSync(dir, { recursive: true })
  const envFile = path.join(root, '.env.local')
  fs.writeFileSync(envFile, `TELEGRAM_BOT_TOKEN=${TOKEN}\nTELEGRAM_CHAT_ID=42\n`)
  fs.writeFileSync(path.join(dir, 'telegram-channel.json'), JSON.stringify({ enabled: true, env_file: envFile }))
  const saved = { request: https.request, token: process.env.TELEGRAM_BOT_TOKEN, chat: process.env.TELEGRAM_CHAT_ID,
    off: process.env.PODCAST_DISABLE_TELEGRAM_ALERT }
  const seen = []
  https.request = fakeHttpsRequest(seen, 200, { ok: true })
  delete process.env.TELEGRAM_BOT_TOKEN; delete process.env.TELEGRAM_CHAT_ID; delete process.env.PODCAST_DISABLE_TELEGRAM_ALERT
  t.after(() => {
    https.request = saved.request
    for (const [name, value] of [['TELEGRAM_BOT_TOKEN', saved.token], ['TELEGRAM_CHAT_ID', saved.chat], ['PODCAST_DISABLE_TELEGRAM_ALERT', saved.off]]) {
      if (value === undefined) delete process.env[name]; else process.env[name] = value
    }
  })
  const result = await notify({ podcastDir: root, lane: 'cards', result: CARDS_DONE, transport: recorder().transport })
  assert.equal(result.action, 'notified')
  assert.equal(seen.length, 1)
  assert.equal(seen[0].url, `https://api.telegram.org/bot${TOKEN}/sendMessage`)
  assert.equal(seen[0].options.autoSelectFamilyAttemptTimeout, CONNECT_ATTEMPT_TIMEOUT_MS, '正式路徑每次請求自帶連線選項')
  assert.equal(seen[0].body.chat_id, '42')
  assert.equal(secondaryState(root)['cards:ep56#telegram'].outcome, 'sent')
  for (const file of [path.join(dir, 'log.jsonl'), path.join(dir, 'state.json'), secondaryStateFile(root, 'cards:ep56#telegram')]) {
    assert.equal(fs.readFileSync(file, 'utf8').includes(TOKEN), false, `${path.basename(file)} 不含 token`)
  }
})

test('tick 不等 Telegram：次要通道卡住時 notifyLaneResult 照樣回來；同 key 正在送時不重複開送', async (t) => {
  const root = fixture(t)
  let release
  const gate = new Promise(resolve => { release = resolve })
  const calls = []
  const stuck = [{ channel: 'telegram', transport: async () => { calls.push(1); await gate; return { outcome: 'sent' } } }]
  try {
    const within = async promise => {
      let guard
      const value = await Promise.race([promise, new Promise(resolve => { guard = setTimeout(resolve, 2000, 'STILL_WAITING') })])
      clearTimeout(guard)
      return value
    }
    const first = await within(notifyLaneResult({ podcastDir: root, lane: 'cards', result: CARDS_DONE, transport: recorder().transport, secondaries: stuck }))
    const second = await within(notifyLaneResult({ podcastDir: root, lane: 'cards', result: CARDS_DONE, transport: recorder().transport, secondaries: stuck }))
    assert.deepEqual([first?.action ?? first, second?.action ?? second], ['notified', 'deduped'], '兩則都在 Telegram 卡住時回來')
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(calls.length, 1, '同 key 正在送，第二則不另開一次')
  } finally {
    release()
    await settleSecondaries()
  }
  assert.equal(secondaryState(root)['cards:ep56#telegram'].outcome, 'sent')
})

test('同 key 送出期間狀態改變且只通知一次：新狀態須在前一則完成後送出', async (t) => {
  const root = fixture(t)
  let release
  let entered
  const gate = new Promise(resolve => { release = resolve })
  const started = new Promise(resolve => { entered = resolve })
  const titles = []
  const secondaries = [{ channel: 'telegram', transport: async message => {
    titles.push(message.title)
    if (titles.length === 1) { entered(); await gate }
    return { outcome: 'sent', channel: 'telegram' }
  } }]
  try {
    const first = await notifyLaneResult({ podcastDir: root, lane: 'cards', result: CARDS_DONE,
      transport: recorder().transport, secondaries })
    assert.equal(first.action, 'notified')
    await started
    const changed = await notifyLaneResult({ podcastDir: root, lane: 'cards',
      result: { episode: 'ep56', status: 'WORKER_ERROR', error: 'card worker stopped' },
      transport: recorder().transport, secondaries })
    assert.equal(changed.action, 'notified', '主通道已經辨識並送出新狀態')
  } finally {
    release()
    await settleSecondaries()
  }
  assert.equal(titles.length, 2, '新狀態只有這一次呼叫，不可因舊狀態正在送而永久漏報')
  assert.equal(secondaryState(root)['cards:ep56#telegram'].status, 'WORKER_ERROR')
})

test('紀錄檔裡的 key 不是自己的：不送、log 留 SECONDARY_FAULT', async (t) => {
  const root = fixture(t)
  const file = secondaryStateFile(root, 'cards:ep56#telegram')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify({ key: 'delivery:ep56#telegram', outcome: 'sent' }))
  const tg = fakeSecondary(['sent'])
  await notify({ podcastDir: root, lane: 'cards', result: CARDS_DONE, transport: recorder().transport, secondaries: tg.secondaries })
  assert.equal(tg.calls.length, 0)
  const log = fs.readFileSync(path.join(root, 'data/production-notify/log.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line))
  assert.deepEqual(log.filter(row => row.error === 'SECONDARY_FAULT').map(row => row.key), ['cards:ep56#telegram'])
})

test('同 key 在途期間連變兩次：只接續送最新那一則，中間的舊待送被取代', async (t) => {
  const root = fixture(t)
  let release
  let entered
  const gate = new Promise(resolve => { release = resolve })
  const started = new Promise(resolve => { entered = resolve })
  const bodies = []
  const secondaries = [{ channel: 'telegram', transport: async message => {
    bodies.push(message.body)
    if (bodies.length === 1) { entered(); await gate }
    return { outcome: 'sent', channel: 'telegram' }
  } }]
  const send = result => notifyLaneResult({ podcastDir: root, lane: 'cards', result, transport: recorder().transport, secondaries })
  try {
    await send(CARDS_DONE)
    await started
    await send({ episode: 'ep56', status: 'WORKER_ERROR', error: 'card worker stopped' })
    await send({ episode: 'ep56', status: 'REPAIR_REQUIRED' })
  } finally {
    release()
    await settleSecondaries()
  }
  assert.equal(bodies.length, 2)
  assert.match(bodies[1], /狀態 REPAIR_REQUIRED/u)
  assert.equal(secondaryState(root)['cards:ep56#telegram'].status, 'REPAIR_REQUIRED')
})

test('同 key 接續的兩則各自有 deadline，第一則逾時不吃掉第二則預算', async (t) => {
  const root = fixture(t)
  let entered
  const started = new Promise(resolve => { entered = resolve })
  let calls = 0
  const secondaries = [{ channel: 'telegram', transport: () => {
    if (++calls === 1) entered()
    return new Promise(() => {})
  } }]
  const send = result => notifyLaneResult({ podcastDir: root, lane: 'cards', result,
    transport: recorder().transport, secondaries, secondaryDeadlineMs: 30 })
  await send(CARDS_DONE)
  await started
  await send({ episode: 'ep56', status: 'WORKER_ERROR', error: 'card worker stopped' })
  await settleSecondaries()
  const rows = fs.readFileSync(path.join(root, 'data/production-notify/log.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line))
    .filter(row => row.channel === 'telegram')
  assert.equal(calls, 2)
  assert.deepEqual(rows.map(row => [row.status, row.error]), [
    ['SETS_INCOMPLETE', 'SECONDARY_DEADLINE'],
    ['WORKER_ERROR', 'SECONDARY_DEADLINE'],
  ])
  assert.equal(secondaryState(root)['cards:ep56#telegram'].status, 'WORKER_ERROR')
})

test('httpsPostJson：每次請求自帶「每個位址等 2 秒」、POST 與 body；解析回應；不動全域預設；中止時丟 AbortError', async (t) => {
  const saved = https.request
  t.after(() => { https.request = saved })
  const before = net.getDefaultAutoSelectFamilyAttemptTimeout()
  const seen = []
  https.request = fakeHttpsRequest(seen, 200, { ok: true, result: 1 })
  const controller = new AbortController()
  const reply = await httpsPostJson('https://example.invalid/x', { headers: { 'content-type': 'application/json' }, body: JSON.stringify({ a: 1 }), signal: controller.signal })
  assert.deepEqual([reply.status, await reply.json()], [200, { ok: true, result: 1 }])
  assert.equal(CONNECT_ATTEMPT_TIMEOUT_MS, 2000)
  assert.deepEqual([seen[0].options.method, seen[0].options.autoSelectFamily, seen[0].options.autoSelectFamilyAttemptTimeout, seen[0].options.signal, seen[0].body],
    ['POST', true, 2000, controller.signal, { a: 1 }])
  assert.equal(net.getDefaultAutoSelectFamilyAttemptTimeout(), before, '不改 process 全域預設')
  https.request = fakeHttpsRequest(seen, 502, { ok: false })
  const bad = await httpsPostJson('https://example.invalid/x', { body: '{}' })
  assert.deepEqual([bad.status, await bad.json()], [502, { ok: false }], '狀態碼照實回傳')
  https.request = saved
  const aborted = new AbortController(); aborted.abort()
  const error = await httpsPostJson('https://127.0.0.1:9/x', { body: '{}', signal: aborted.signal }).then(() => null, e => e)
  assert.equal(error?.name, 'AbortError', '中止時的錯誤名稱讓 transport 記成 TIMEOUT')
})

test('httpsPostJson：回應已開始但不送 end，原生 request signal 仍在期限內中止', async (t) => {
  const server = http.createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.write('{"ok":')
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const saved = https.request
  https.request = (_url, options, callback) => http.request(`http://127.0.0.1:${server.address().port}/`, options, callback)
  t.after(async () => {
    https.request = saved
    server.closeAllConnections()
    await new Promise(resolve => server.close(resolve))
  })
  // 重複 8 次：中止時必須記成 TIMEOUT，不能被記成 NETWORK_ERROR。
  for (let i = 0; i < 8; i++) {
    const started = Date.now()
    const result = await within(telegramTransport({ credentials: { token: TOKEN, chat: '42' }, timeoutMs: 60 })({ title: 'T', body: 'B' }), 1_000, '中止')
    assert.equal(result.error, 'TIMEOUT', `第 ${i + 1} 次`)
    assert.ok(Date.now() - started < 1_000, '不等待 response end')
  }
})

// 卡住就直接判失敗，不等測試逾時被記成 cancelled。
async function within(promise, ms, label) {
  let timer
  const value = await Promise.race([promise, new Promise(resolve => { timer = setTimeout(resolve, ms, 'STILL_WAITING') })])
  clearTimeout(timer)
  assert.notEqual(value, 'STILL_WAITING', `${label}：${ms}ms 內沒有結束`)
  return value
}

// 本機 HTTP 伺服器＋把 https.request 換成 http.request：測真正的串流行為（大小上限、送一半斷線）。
async function localServer(t, handler) {
  const server = http.createServer(handler)
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const saved = https.request
  https.request = (_url, options, callback) => http.request(`http://127.0.0.1:${server.address().port}/`, options, callback)
  t.after(async () => {
    https.request = saved
    server.closeAllConnections()
    await new Promise(resolve => server.close(resolve))
  })
}

test('httpsPostJson：回應超過上限就中斷，transport 很快記 NETWORK_ERROR、不寫 token', async (t) => {
  assert.equal(MAX_RESPONSE_BYTES, 64 * 1024)
  let written = 0
  await localServer(t, (_req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' })
    const chunk = Buffer.alloc(16 * 1024, 'a')
    const pump = () => { while (written < 10 * MAX_RESPONSE_BYTES && res.write(chunk)) written += chunk.length; if (written < 10 * MAX_RESPONSE_BYTES) res.once('drain', () => { written += chunk.length; pump() }) }
    pump()
  })
  // 重複 8 次，每次呼叫前歸零伺服器端計數（之前沒歸零，第二次呼叫只收到標頭而等滿逾時，曾被誤判成產品碼的問題）。
  for (let i = 0; i < 8; i++) {
    written = 0
    const started = Date.now()
    const direct = await within(httpsPostJson('https://x.invalid/', { body: '{}' }).then(() => null, e => e), 2_000, '超限直接呼叫')
    assert.equal(direct?.code, 'RESPONSE_TOO_LARGE')
    written = 0
    const result = await within(telegramTransport({ credentials: { token: TOKEN, chat: '42' }, timeoutMs: 5_000 })({ title: 'T', body: 'B' }), 2_000, 'transport')
    assert.deepEqual([result.outcome, result.error], ['failed', 'NETWORK_ERROR'])
    assert.ok(Date.now() - started < 2_000, `第 ${i + 1} 次：超限後立刻結束，不等逾時`)
  }
})

test('httpsPostJson：伺服器送一半就斷線，transport 很快記 NETWORK_ERROR，不懸住也不記成 TIMEOUT', async (t) => {
  await localServer(t, (_req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.write('{"ok":')
    setTimeout(() => res.socket.destroy(), 20)
  })
  for (let i = 0; i < 8; i++) {
    const started = Date.now()
    const result = await within(telegramTransport({ credentials: { token: TOKEN, chat: '42' }, timeoutMs: 5_000 })({ title: 'T', body: 'B' }), 2_000, 'transport')
    assert.deepEqual([result.outcome, result.error], ['failed', 'NETWORK_ERROR'])
    assert.ok(Date.now() - started < 2_000, `第 ${i + 1} 次`)
  }
})
