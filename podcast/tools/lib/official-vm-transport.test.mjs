#!/usr/bin/env node
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import test from 'node:test'
import vm from 'node:vm'

import { supportsOfficialRelay, fetchViaOfficialRelay } from './official-vm-transport.mjs'

const officialUrl = 'https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes?date=2026%2F09%2F11&response=json'
const payload = { date: '20260911', fields: ['代號', '收盤'], data: [['8086', '126']] }
const body = JSON.stringify(payload, null, 2)
const fetchedAt = '2026-09-11T09:05:00.000Z'
const envelope = (overrides = {}) => ({ url: officialUrl, body, fetched_at: fetchedAt, ...overrides })
const fakeResponse = (overrides = {}) => async () => ({ stdout: JSON.stringify(envelope(overrides)) })

test('relay 僅接受固定官方 TPEx HTTPS 路徑，不接受憑證、外站、fragment 與自訂 port', async () => {
  for (const url of [
    officialUrl,
    'https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap03_O',
    'https://www.tpex.org.tw/www/zh-tw/insti/summary?date=2026/09/11',
  ]) assert.equal(supportsOfficialRelay(url), true, url)

  for (const url of [
    'http://www.tpex.org.tw/openapi/v1/x',
    'https://evil.example/openapi/v1/x',
    'https://www.tpex.org.tw.evil.example/openapi/v1/x',
    'https://u:p@www.tpex.org.tw/openapi/v1/x',
    'https://www.tpex.org.tw:444/openapi/v1/x',
    'https://www.tpex.org.tw/openapi/v1/x#fragment',
    'https://www.tpex.org.tw/admin',
    'https://www.tpex.org.tw/openapi/v1/x%2Fy',
    'https://www.tpex.org.tw/openapi/v1/../admin',
  ]) {
    let called = false
    assert.equal(supportsOfficialRelay(url), false, url)
    await assert.rejects(fetchViaOfficialRelay(url, { run: async () => { called = true } }), /allowlist/)
    assert.equal(called, false, '不合 allowlist 時不得啟動 SSH')
  }
})

test('SSH 目的地固定、非互動、連線與整體期限有界，原網址經 base64 傳遞', async () => {
  const unusualUrl = `${officialUrl}&note=${encodeURIComponent("中文 ' $(touch injected) `hostname` ; &")}`
  let command
  await fetchViaOfficialRelay(unusualUrl, { run: async (file, args, options) => {
    assert.equal(file, '/usr/bin/ssh')
    assert.deepEqual(args.slice(0, 5), ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', 'jcv-dev'])
    assert.equal(args.length, 6)
    assert.equal(options.timeout, 105000)
    assert.equal(options.maxBuffer, 32 * 1024 * 1024)
    assert.equal(options.encoding, 'utf8')
    command = args[5]
    return { stdout: JSON.stringify(envelope({ url: unusualUrl })) }
  } })
  assert.ok(command.startsWith("node -e '") && command.endsWith("'"))
  assert.ok(command.includes(Buffer.from(unusualUrl).toString('base64')))
  assert.equal(command.includes(unusualUrl), false)

  // 解開固定 shell quoting，再只在 VM 執行產生的 JS；不執行 shell、SSH 或外部 fetch。
  const code = command.slice("node -e '".length, -1).replaceAll("'\\''", "'")
  let output = '', requestedDeadline
  await vm.runInNewContext(code, {
    Buffer, Date,
    AbortSignal: { timeout: ms => { requestedDeadline = ms; return 'deadline-sentinel' } },
    fetch: async (url, options) => {
      assert.equal(url, unusualUrl)
      assert.equal(options.redirect, 'error', '官方端點不得 redirect 到 allowlist 外')
      assert.equal(options.signal, 'deadline-sentinel')
      assert.equal(options.headers['User-Agent'], 'Mozilla/5.0 (podcast-market-collector; official-data)')
      return { ok: true, text: async () => body }
    },
    process: { stdout: { write: value => { output += value } }, stderr: { write: value => { throw new Error(value) } } },
  })
  assert.equal(requestedDeadline, 90000)
  assert.equal(JSON.parse(output).url, unusualUrl)
  assert.equal(JSON.parse(output).body, body)
})

test('代取不改官方日期或 JSON 內容，transport 的 byte/hash 依原本文計算', async () => {
  const actual = await fetchViaOfficialRelay(officialUrl, { run: fakeResponse() })
  assert.deepEqual(actual.json, payload)
  assert.equal(actual.json.date, '20260911')
  assert.equal(Object.hasOwn(actual.json, 'transport'), false)
  assert.deepEqual(actual.provenance, {
    transport: 'ssh:jcv-dev', official_url: officialUrl, fetched_at: fetchedAt,
    bytes: Buffer.byteLength(body), response_sha256: crypto.createHash('sha256').update(body).digest('hex'),
  })
  assert.notEqual(actual.provenance.response_sha256, crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex'),
    'HTTP 本文 hash 不得冒充下游 canonical raw hash')
})

test('允許官方 JSON array，仍保留原陣列順序', async () => {
  const array = [{ code: '8086' }, { code: '8046' }]
  const actual = await fetchViaOfficialRelay(officialUrl, { run: fakeResponse({ body: JSON.stringify(array) }) })
  assert.deepEqual(actual.json, array)
})

test('不同 URL、無效抓取時間與非字串本文一律拒絕，不將 envelope 當成資料', async () => {
  for (const overrides of [
    { url: `${officialUrl}&different=1` }, { url: 'https://evil.example/' },
    { fetched_at: 'not-a-date' }, { fetched_at: undefined },
    { body: payload }, { body: null },
  ]) await assert.rejects(fetchViaOfficialRelay(officialUrl, { run: fakeResponse(overrides) }), /envelope mismatch/)
})

test('半截／非 JSON envelope、半截本文與 JSON primitive 不得作為成功資料', async () => {
  for (const stdout of ['not-json', '{"url":', 'null']) {
    await assert.rejects(fetchViaOfficialRelay(officialUrl, { run: async () => ({ stdout }) }))
  }
  for (const value of ['<html>bad', '{"partial":', 'null', '3', '"text"', 'true']) {
    await assert.rejects(fetchViaOfficialRelay(officialUrl, { run: fakeResponse({ body: value }) }))
  }
})

test('子程序逾時、HTTP 與 SSH 失敗向 caller 傳回，不捏造成功 envelope', async () => {
  for (const error of [
    Object.assign(new Error('SSH command timed out'), { killed: true }),
    new Error('Command failed: HTTP 404'),
    new Error('Command failed: HTTP 503'),
    new Error('Connection reset by peer'),
  ]) {
    await assert.rejects(fetchViaOfficialRelay(officialUrl, { run: async () => { throw error } }), actual => actual === error)
  }
})

test('遠端收到非 2xx 或半截 JSON 時只回錯誤，不輸出可被誤收的部分 envelope', async () => {
  let command
  await fetchViaOfficialRelay(officialUrl, { run: async (_file, args) => {
    command = args[5]
    return { stdout: JSON.stringify(envelope()) }
  } })
  const code = command.slice("node -e '".length, -1).replaceAll("'\\''", "'")
  for (const response of [
    { ok: false, status: 503, text: async () => body },
    { ok: true, text: async () => '{"partial":' },
    { ok: true, text: async () => { throw new Error('The operation was aborted due to timeout') } },
  ]) {
    let output = '', error = ''
    const fakeProcess = { stdout: { write: value => { output += value } }, stderr: { write: value => { error += value } } }
    await vm.runInNewContext(code, {
      Buffer, Date, AbortSignal: { timeout: () => 'deadline-sentinel' },
      fetch: async () => response, process: fakeProcess,
    })
    assert.equal(output, '')
    assert.ok(error.length > 0)
    assert.equal(fakeProcess.exitCode, 1)
  }
})
