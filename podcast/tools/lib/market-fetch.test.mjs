#!/usr/bin/env node
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { adjustedTotalReturnPct, fetchOfficial, freezeRaw, podcastDir, isHistoricalCacheKey, isOfficialNoDataResponse, isWeekendCacheKey } from './market-fetch.mjs'

test('純現金股利退化為 (P1 + cash) / P0 - 1', () => {
  const actual = adjustedTotalReturnPct(100, 98, [{
    date: '2026-07-27',
    cash_dividend: 5,
  }])
  assert.ok(Math.abs(actual - 3) < 1e-12)
})

test('現金加配股以期末持股與現金流計總報酬', () => {
  const actual = adjustedTotalReturnPct(100, 92, [{
    date: '2026-07-27',
    cash_dividend: 2,
    stock_dividend_ratio: 0.1,
  }])
  assert.ok(Math.abs(actual - 3.2) < 1e-12)
})

test('多事件按日期序，第二次股利依第一次配股後持股數計', () => {
  const actual = adjustedTotalReturnPct(100, 90, [{
    date: '2026-07-29',
    cash_dividend: 5,
  }, {
    date: '2026-07-27',
    stock_dividend_ratio: 0.1,
  }])
  // 7/27 後持有 1.1 股，7/29 現金流為 1.1 * 5；期末市值為 1.1 * 90。
  assert.ok(Math.abs(actual - 4.5) < 1e-12)
})

test('現增認購款列負現金流、認購股列期末持股', () => {
  const actual = adjustedTotalReturnPct(100, 95, [{
    date: '2026-07-28',
    subscription_ratio: 0.2,
    subscription_price: 50,
  }])
  assert.ok(Math.abs(actual - 4) < 1e-12)
})

test('content-addressed raw 原子寫入，已存在的半截檔不得靠檔名被信任', (t) => {
  const payload = { fixture: 'freezeRaw-repair', process: process.pid }
  const hash = freezeRaw(payload)
  const rawPath = path.join(podcastDir, 'data/raw', `${hash}.json`)
  t.after(() => fs.rmSync(rawPath, { force: true }))

  fs.writeFileSync(rawPath, '{"partial":')
  assert.equal(freezeRaw(payload), hash)
  assert.deepEqual(JSON.parse(fs.readFileSync(rawPath, 'utf8')), payload)
})

test('forceRefresh 不把同日期舊 cache 當成最新官方 payload', async (t) => {
  const cacheKey = 'fixture_force_refresh_20991231'
  const cachePath = path.join(podcastDir, '.cache/official', `${cacheKey}.json`)
  const originalFetch = globalThis.fetch
  const createdRaw = []
  let revision = 1
  globalThis.fetch = async () => ({
    ok: true,
    headers: { get: () => 'application/json' },
    // fetchOfficial 走 text() 再自己 parse（半截 body 與非 JSON 回應要分得開），
    // stub 必須跟著給 text，否則測試會撞 `res.text is not a function`。
    text: async () => JSON.stringify({ date: '20991231', fixture_revision: revision }),
  })
  t.after(() => {
    globalThis.fetch = originalFetch
    if (fs.existsSync(cachePath)) fs.rmSync(cachePath)
    for (const rawPath of createdRaw) if (fs.existsSync(rawPath)) fs.rmSync(rawPath)
  })

  const first = await fetchOfficial('https://fixture.invalid/official', cacheKey, { forceRefresh: true })
  createdRaw.push(path.join(podcastDir, 'data/raw', `${first.raw_sha256}.json`))
  revision = 2
  const cached = await fetchOfficial('https://fixture.invalid/official', cacheKey)
  assert.equal(cached.json.fixture_revision, 1)
  assert.equal(cached.fromCache, true)

  const refreshed = await fetchOfficial('https://fixture.invalid/official', cacheKey, { forceRefresh: true })
  createdRaw.push(path.join(podcastDir, 'data/raw', `${refreshed.raw_sha256}.json`))
  assert.equal(refreshed.json.fixture_revision, 2)
  assert.equal(refreshed.fromCache, false)
  assert.notEqual(refreshed.raw_sha256, first.raw_sha256)
})

test('連線層失敗會重試，永久性錯誤不重試', async (t) => {
  const originalFetch = globalThis.fetch
  t.after(() => { globalThis.fetch = originalFetch })

  // 連線被重置：retriable，應該重試到成功
  let connCalls = 0
  globalThis.fetch = async () => {
    connCalls += 1
    if (connCalls < 3) throw new TypeError('fetch failed')
    return {
      ok: true,
      headers: { get: () => 'application/json' },
      text: async () => JSON.stringify({ ok: true }),
    }
  }
  const cacheKey = `fixture_retry_${process.pid}`
  const cachePath = path.join(podcastDir, '.cache/official', `${cacheKey}.json`)
  const recovered = await fetchOfficial('https://fixture.invalid/x', cacheKey, { forceRefresh: true })
  assert.equal(connCalls, 3)
  assert.equal(recovered.json.ok, true)
  fs.rmSync(cachePath, { force: true })
  fs.rmSync(path.join(podcastDir, 'data/raw', `${recovered.raw_sha256}.json`), { force: true })

  // HTTP 200 後讀 body 到一半 terminated 仍是連線層短暫錯誤，
  // 不得因為發生在 res.text() 就失去 retriable 標記。
  let bodyCalls = 0
  globalThis.fetch = async () => ({
    ok: true,
    headers: { get: () => 'application/json' },
    text: async () => {
      bodyCalls += 1
      if (bodyCalls < 3) throw new TypeError('terminated')
      return JSON.stringify({ recovered: true })
    },
  })
  const bodyKey = `fixture_body_retry_${process.pid}`
  const bodyCachePath = path.join(podcastDir, '.cache/official', `${bodyKey}.json`)
  const bodyRecovered = await fetchOfficial('https://fixture.invalid/body', bodyKey, { forceRefresh: true })
  assert.equal(bodyCalls, 3)
  assert.equal(bodyRecovered.json.recovered, true)
  fs.rmSync(bodyCachePath, { force: true })
  fs.rmSync(path.join(podcastDir, 'data/raw', `${bodyRecovered.raw_sha256}.json`), { force: true })

  // 4xx：永久性，只能打一次
  let clientCalls = 0
  globalThis.fetch = async () => {
    clientCalls += 1
    return { ok: false, status: 404, headers: { get: () => 'text/html' } }
  }
  await assert.rejects(
    () => fetchOfficial('https://fixture.invalid/y', `fixture_404_${process.pid}`, { forceRefresh: true }),
    /HTTP 404/,
  )
  assert.equal(clientCalls, 1, '4xx 不得重試')

  // stub 缺方法（程式錯誤）：opt-in 之下不得重試
  let brokenCalls = 0
  globalThis.fetch = async () => {
    brokenCalls += 1
    return { ok: true, headers: { get: () => 'application/json' } } // 故意沒有 text
  }
  await assert.rejects(
    () => fetchOfficial('https://fixture.invalid/z', `fixture_broken_${process.pid}`, { forceRefresh: true }),
  )
  assert.equal(brokenCalls, 1, '程式錯誤不得換來三次真實網路重抓')
})

test('半截 body 的錯誤訊息要說得出 byte 數與 content-type', async (t) => {
  const originalFetch = globalThis.fetch
  t.after(() => { globalThis.fetch = originalFetch })
  globalThis.fetch = async () => ({
    ok: true,
    headers: { get: () => 'text/html' },
    text: async () => '<html>擋你的頁面',
  })
  await assert.rejects(
    () => fetchOfficial('https://fixture.invalid/w', `fixture_trunc_${process.pid}`, { forceRefresh: true }),
    (error) => {
      assert.match(error.message, /不是完整 JSON/)
      assert.match(error.message, /content-type text\/html/)
      // 中文要用 byte 數，不是 UTF-16 code unit
      assert.match(error.message, /\d+ bytes/)
      return true
    },
  )
})

test('cacheKey 的「今天」用 Asia/Taipei 判，不是 UTC', () => {
  // 台北 2026-08-19 01:00 ＝ UTC 2026-08-18 17:00。
  // 用 UTC 判的話，20260819 這個 key 會被誤判成「過去的交易日」而直接吃舊 cache。
  const taipeiEarlyMorning = new Date('2026-08-18T17:00:00Z')
  assert.equal(
    isHistoricalCacheKey('t86_20260819', taipeiEarlyMorning),
    false,
    '台北凌晨時，當天的 key 不得被判成 historical',
  )
  assert.equal(
    isHistoricalCacheKey('t86_20260818', taipeiEarlyMorning),
    true,
    '真正的昨天仍要判成 historical',
  )

  // 同一時刻若誤用 UTC，UTC 日期是 20260818 —— 這行就是上面第一個斷言會紅的原因
  const utcCompact = taipeiEarlyMorning.toISOString().slice(0, 10).replace(/-/g, '')
  assert.equal(utcCompact, '20260818', 'fixture 前提：該時刻的 UTC 日期確實落在前一天')

  // 非日期型 key 不套這條規則
  assert.equal(isHistoricalCacheKey('tpex_master', taipeiEarlyMorning), false)
})

test('官方查無資料（盤後提早抓）不寫 cache，下一輪重抓拿到正式資料', async (t) => {
  const cacheKey = 'fixture_no_data_20991231'
  const cachePath = path.join(podcastDir, '.cache/official', `${cacheKey}.json`)
  const originalFetch = globalThis.fetch
  const createdRaw = []
  let published = false
  let calls = 0
  globalThis.fetch = async () => {
    calls += 1
    const body = published
      ? { stat: 'OK', date: '20991231', data: [['2330', '台積電', '1000']] }
      : { stat: '很抱歉，沒有符合條件的資料!', total: 0 }
    return { ok: true, headers: { get: () => 'application/json' }, text: async () => JSON.stringify(body) }
  }
  t.after(() => {
    globalThis.fetch = originalFetch
    if (fs.existsSync(cachePath)) fs.rmSync(cachePath)
    for (const rawPath of createdRaw) if (fs.existsSync(rawPath)) fs.rmSync(rawPath)
  })

  const early = await fetchOfficial('https://fixture.invalid/t86', cacheKey)
  createdRaw.push(path.join(podcastDir, 'data/raw', `${early.raw_sha256}.json`))
  assert.equal(early.json.total, 0)
  assert.equal(fs.existsSync(cachePath), false, '空回應不得寫進 cache')

  published = true
  const later = await fetchOfficial('https://fixture.invalid/t86', cacheKey)
  createdRaw.push(path.join(podcastDir, 'data/raw', `${later.raw_sha256}.json`))
  assert.equal(calls, 2, '第二輪必須真的重抓')
  assert.equal(later.fromCache, false)
  assert.equal(later.json.data.length, 1)
  assert.equal(fs.existsSync(cachePath), true, '正式資料照常寫 cache')
})

test('空 cache：當天與平日歷史 key 都重抓；週末 key 照用；離線模式照用且不打網路', async (t) => {
  // 固定「現在」是 2026-10-02（五）：用真實日期的話，週末跑測試時「今天」同時是週末 key，會改套週末規則（Codex R8 K 類）。
  const now = new Date('2026-10-02T10:00:00+08:00')
  const today = '20261002'
  const keys = {
    today: `fixture_poisoned_${today}`,
    weekday: 'fixture_poisoned_20000103', // 2000-01-03 星期一
    weekend: 'fixture_holiday_20000101', // 2000-01-01 星期六
  }
  const files = Object.fromEntries(Object.entries({ ...keys, absent: 'fixture_absent_20000104' })
    .map(([k, key]) => [k, path.join(podcastDir, '.cache/official', `${key}.json`)]))
  // 先清殘檔：上一輪若中途失敗（或 mutation 拿掉離線保護）會留下 absent key 的 cache，讓「離線必拒絕」誤過。
  if (fs.existsSync(files.absent)) fs.rmSync(files.absent)
  fs.mkdirSync(path.dirname(files.today), { recursive: true })
  const empty = JSON.stringify({ stat: '很抱歉，沒有符合條件的資料!', total: 0 })
  for (const [k, file] of Object.entries(files)) if (k !== 'absent') fs.writeFileSync(file, empty)
  const originalFetch = globalThis.fetch
  const originalOffline = process.env.PODCAST_OFFICIAL_OFFLINE
  const createdRaw = []
  let calls = 0
  globalThis.fetch = async () => {
    calls += 1
    return {
      ok: true,
      headers: { get: () => 'application/json' },
      text: async () => JSON.stringify({ stat: 'OK', data: [['2330', '台積電', '1000']] }),
    }
  }
  t.after(() => {
    globalThis.fetch = originalFetch
    if (originalOffline === undefined) delete process.env.PODCAST_OFFICIAL_OFFLINE
    else process.env.PODCAST_OFFICIAL_OFFLINE = originalOffline
    for (const file of Object.values(files)) if (fs.existsSync(file)) fs.rmSync(file)
    for (const rawPath of createdRaw) if (fs.existsSync(rawPath)) fs.rmSync(rawPath)
  })
  const get = async (key) => {
    const result = await fetchOfficial('https://fixture.invalid/t86', key, { now })
    createdRaw.push(path.join(podcastDir, 'data/raw', `${result.raw_sha256}.json`))
    return result
  }
  const fresh = await get(keys.today)
  assert.equal(calls, 1, '當天空 cache 必須重抓')
  assert.equal(fresh.json.data.length, 1)

  const weekday = await get(keys.weekday)
  assert.equal(calls, 2, '平日歷史空 cache 也要重抓，不能永久信任')
  assert.equal(weekday.fromCache, false)

  const weekend = await get(keys.weekend)
  assert.equal(calls, 2, '週末空 cache 照用，不重抓')
  assert.equal(weekend.fromCache, true)

  fs.writeFileSync(files.weekday, empty)
  process.env.PODCAST_OFFICIAL_OFFLINE = '1'
  const offline = await get(keys.weekday)
  assert.equal(calls, 2, '離線模式不打網路')
  assert.equal(offline.fromCache, true)
  await assert.rejects(() => fetchOfficial('https://fixture.invalid/t86', 'fixture_absent_20000104'), /離線模式/u)
  assert.equal(calls, 2)
})

test('查無資料判定：TWSE stat、total 0、空資料表；有資料的回應不誤判', () => {
  assert.equal(isOfficialNoDataResponse({ stat: '很抱歉，沒有符合條件的資料!', total: 0 }), true)
  assert.equal(isOfficialNoDataResponse({ stat: 'OK', data: [] }), true)
  assert.equal(isOfficialNoDataResponse({ stat: 'ok', tables: [{ data: [] }, { data: [] }] }), true)
  assert.equal(isOfficialNoDataResponse([]), true)
  assert.equal(isOfficialNoDataResponse({ stat: 'OK', data: [['2330']] }), false)
  assert.equal(isOfficialNoDataResponse({ stat: 'ok', tables: [{ data: [] }, { data: [['x']] }] }), false)
  assert.equal(isOfficialNoDataResponse([{ Code: '2330' }]), false)
  assert.equal(isOfficialNoDataResponse({ date: '20991231', fixture_revision: 1 }), false)
})

test('週末判斷用 cacheKey 裡的日期', () => {
  assert.equal(isWeekendCacheKey('t86_20261003'), true) // 星期六
  assert.equal(isWeekendCacheKey('t86_20261004'), true) // 星期日
  assert.equal(isWeekendCacheKey('t86_20261002'), false) // 星期五
  assert.equal(isWeekendCacheKey('tpex_master'), false)
})
