#!/usr/bin/env node
// Whole-body retry regression. All fetch/sleep calls are injected; no official traffic or raw writes.
import assert from 'node:assert/strict'
import http from 'node:http'
import test from 'node:test'

import { fetchMopsIncome, SOURCES, parseMopsIncomeStatement } from './collect-candidate-financials.mjs'

const URL = SOURCES.mops_income_statement.url
const HTML = '<html><body><h2>合併綜合損益表</h2><p>單位：新台幣仟元</p>'
  + '<table><tr><th>會計項目</th><th>115年第2季</th></tr>'
  + '<tr><td>營業收入合計</td><td>100</td><td>100</td></tr></table></body></html>'
const base = { stockId: '3026', rocYear: 115, season: 2, timeoutMs: 100, sleep: async () => {}, onAttempt: () => {} }
const response = ({ status = 200, html = HTML, location = null } = {}) => ({
  ok: status >= 200 && status < 300,
  status,
  headers: new Headers({ 'content-type': 'text/html; charset=UTF-8', ...(location ? { location } : {}) }),
  text: async () => html,
})

test('MOPS 307→200只重試原官方POST，location不追蹤，表單與成功本文不改', async () => {
  const requests = [], events = [], sleeps = []
  const location = 'https://challenge.invalid/verify?return=mops'
  const actual = await fetchMopsIncome(async (url, options) => {
    requests.push({ url, options })
    return requests.length === 1 ? response({ status: 307, location }) : response()
  }, { ...base, onAttempt: value => events.push(value), sleep: async ms => { sleeps.push(ms) } })
  assert.equal(requests.length, 2)
  assert.deepEqual(requests.map(request => request.url), [URL, URL])
  for (const { options } of requests) {
    assert.equal(options.method, 'POST')
    assert.equal(options.redirect, 'manual')
    assert.equal(options.headers.Referer, SOURCES.mops_income_statement.referer)
    const form = new URLSearchParams(options.body)
    assert.equal(form.get('co_id'), '3026')
    assert.equal(form.get('year'), '115')
    assert.equal(form.get('season'), '02')
    assert.equal(form.get('TYPEK'), 'all')
    assert.equal(form.get('isnew'), 'false')
  }
  assert.equal(requests[0].options.body, requests[1].options.body)
  assert.notEqual(requests[0].options.signal, requests[1].options.signal)
  assert.equal(actual.html, HTML)
  assert.equal(actual.bytes, Buffer.byteLength(HTML))
  assert.equal(actual.form.year, '115')
  assert.equal(actual.form.season, '02')
  assert.deepEqual(sleeps, [1000])
  assert.ok(events.some(event => event.status === 307 && event.location === 'https://challenge.invalid/verify'), '307及不含query的Location必須可觀測')
  assert.doesNotMatch(JSON.stringify(events), /return=mops/u)
  assert.equal(parseMopsIncomeStatement(actual.html, { stockId: '3026' }).ok, true)
})

test('MOPS連續307最多三次，保留最後status/location/attempt，不無限follow或retry', async () => {
  let calls = 0
  const sleeps = [], location = '/mops/web/redirect-check'
  await assert.rejects(fetchMopsIncome(async url => {
    assert.equal(url, URL)
    calls++
    return response({ status: 307, location })
  }, { ...base, sleep: async ms => { sleeps.push(ms) } }), error => {
    assert.equal(error.status, 307)
    assert.equal(error.location, 'https://mopsov.twse.com.tw/mops/web/redirect-check')
    assert.equal(error.attempt, 3)
    assert.equal(error.retriable, true)
    return true
  })
  assert.equal(calls, 3)
  assert.deepEqual(sleeps, [1000, 3000])
})

test('MOPS永久400只一次，不讀錯誤本文、不sleep、不冒充成功', async () => {
  let calls = 0, bodyCalls = 0, sleepCalls = 0
  await assert.rejects(fetchMopsIncome(async () => {
    calls++
    return { ...response({ status: 400 }), text: async () => { bodyCalls++; return HTML } }
  }, { ...base, sleep: async () => { sleepCalls++ } }), error => {
    assert.equal(error.status, 400)
    assert.equal(error.retriable, false)
    assert.equal(error.attempt, 1)
    return true
  })
  assert.equal(calls, 1)
  assert.equal(bodyCalls, 0)
  assert.equal(sleepCalls, 0)
})

for (const phase of ['fetch', 'body']) {
  test(`MOPS ${phase}永不resolve且忽略signal，whole-body deadline仍有界，三次後拒絕`, { timeout: 4000 }, async () => {
    const signals = [], events = [], sleeps = []
    let calls = 0, bodyCalls = 0
    const started = performance.now()
    await assert.rejects(fetchMopsIncome(async (_url, options) => {
      calls++
      signals.push(options.signal)
      if (phase === 'fetch') return new Promise(() => {})
      return { ...response(), text: () => { bodyCalls++; return new Promise(() => {}) } }
    }, { ...base, timeoutMs: 20, onAttempt: value => events.push(value), sleep: async ms => { sleeps.push(ms) } }), error => {
      assert.match(error.message, /timeout|timed out|逾時|超時|aborted/i)
      assert.equal(error.retriable, true)
      assert.equal(error.attempt, 3)
      assert.equal(error.status, phase === 'body' ? 200 : null)
      return true
    })
    assert.ok(performance.now() - started < 3000, '忽略AbortSignal的pending promise不可讓collector永久掛住')
    assert.equal(calls, 3)
    assert.equal(bodyCalls, phase === 'body' ? 3 : 0)
    assert.equal(new Set(signals).size, 3)
    assert.ok(signals.every(signal => signal.aborted))
    assert.deepEqual(sleeps, [1000, 3000])
    assert.ok(events.length >= 3)
    assert.ok(events.every(event => event.stage === (phase === 'body' ? 'body' : 'headers')))
  })
}

test('MOPS前兩次body timeout、第三次成功可恢復，成功不繼承已abort signal', { timeout: 4000 }, async () => {
  const signals = []
  let calls = 0
  const actual = await fetchMopsIncome(async (_url, options) => {
    calls++
    signals.push(options.signal)
    return { ...response(), text: calls < 3 ? () => new Promise(() => {}) : async () => HTML }
  }, { ...base, timeoutMs: 20 })
  assert.equal(calls, 3)
  assert.equal(actual.html, HTML)
  assert.equal(signals[0].aborted, true)
  assert.equal(signals[1].aborted, true)
  assert.equal(signals[2].aborted, false)
  await new Promise(resolve => setTimeout(resolve, 35))
  assert.equal(signals[2].aborted, false, '成功後必須clear deadline，不能遲到才abort')
})

test('MOPS網路失敗與503可有限重試，attempts注入限制總次數', async () => {
  for (const fail of [() => { throw new TypeError('fetch failed') }, () => response({ status: 503 })]) {
    let calls = 0
    await assert.rejects(fetchMopsIncome(async () => { calls++; return fail() }, { ...base, attempts: 2 }))
    assert.equal(calls, 2)
  }
})

test('MOPS HTTP200的captcha/access-denied頁拒絕，不回成功財報HTML', async () => {
  for (const html of [
    '<html><title>Access Denied</title><body>Your request was blocked.</body></html>',
    '<html><title>Verify you are human</title><body><div class="g-recaptcha">captcha</div></body></html>',
  ]) {
    let calls = 0
    await assert.rejects(fetchMopsIncome(async () => { calls++; return response({ html }) }, { ...base, attempts: 2 }),
      /challenge|captcha|access denied|驗證|阻擋|擋/i)
    assert.ok(calls >= 1 && calls <= 2)
    assert.equal(parseMopsIncomeStatement(html, { stockId: '3026' }).ok, false)
  }
})

test('正常查無資料仍交由既有parser記gap，不能假稱已取得損益指標', async () => {
  const html = '<html><body>查無資料</body></html>'
  const actual = await fetchMopsIncome(async () => response({ html }), base)
  assert.equal(actual.html, html)
  const parsed = parseMopsIncomeStatement(actual.html, { stockId: '3026' })
  assert.equal(parsed.ok, false)
  assert.equal(parsed.reason, 'NO_INCOME_STATEMENT_TABLE')
  assert.deepEqual(parsed.lines, {})
})

test('MOPS不合法retry設定在fetch前拒絕，避免無限重試或失效deadline', async () => {
  for (const controls of [
    { attempts: 0 }, { attempts: 6 }, { attempts: 1.5 },
    { timeoutMs: 0 }, { timeoutMs: Infinity }, { backoffMs: [] }, { backoffMs: [-1] },
  ]) {
    let calls = 0
    await assert.rejects(fetchMopsIncome(async () => { calls++; return response() }, { ...base, ...controls }))
    assert.equal(calls, 0)
  }
})

test('MOPS location診斷移除userinfo/query/fragment，不外洩redirect上的暫態參數', async () => {
  const events = []
  await assert.rejects(fetchMopsIncome(async () => response({
    status: 307, location: 'https://fixture_user:fixture_secret@challenge.invalid/verify?token=fixture_token#fixture_fragment',
  }), { ...base, attempts: 1, onAttempt: value => events.push(value) }), error => {
    assert.equal(error.location, 'https://challenge.invalid/verify')
    assert.doesNotMatch(error.message, /fixture_user|fixture_secret|fixture_token|fixture_fragment/u)
    return true
  })
  assert.doesNotMatch(JSON.stringify(events), /fixture_user|fixture_secret|fixture_token|fixture_fragment/u)
})

test('MOPS原生POST已到200但本文停住：loopback實驗可abort前兩次並由第三次完整HTML恢復', { timeout: 5000 }, async t => {
  let requests = 0
  const events = []
  const server = http.createServer((request, res) => {
    requests++
    assert.equal(request.method, 'POST')
    request.resume()
    res.writeHead(200, { 'content-type': 'text/html; charset=UTF-8' })
    res.flushHeaders()
    if (requests === 3) res.end(HTML)
    else res.write('<html><body>partial')
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => {
    server.closeAllConnections()
    server.close(resolve)
  }))
  const actual = await fetchMopsIncome((url, options) => {
    assert.equal(url, URL)
    assert.equal(options.redirect, 'manual')
    return fetch(`http://127.0.0.1:${server.address().port}/mops-fixture`, options)
  }, { ...base, timeoutMs: 250, onAttempt: value => events.push(value) })
  assert.equal(requests, 3)
  assert.equal(actual.html, HTML)
  assert.equal(actual.bytes, Buffer.byteLength(HTML))
  assert.equal(events.length, 2)
  assert.ok(events.every(event => event.stage === 'body' && event.status === 200 && event.retriable))
})
