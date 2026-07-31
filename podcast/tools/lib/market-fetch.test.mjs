#!/usr/bin/env node
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { adjustedTotalReturnPct, fetchOfficial, podcastDir } from './market-fetch.mjs'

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

test('forceRefresh 不把同日期舊 cache 當成最新官方 payload', async (t) => {
  const cacheKey = 'fixture_force_refresh_20991231'
  const cachePath = path.join(podcastDir, '.cache/official', `${cacheKey}.json`)
  const originalFetch = globalThis.fetch
  const createdRaw = []
  let revision = 1
  globalThis.fetch = async () => ({
    ok: true,
    json: async () => ({ date: '20991231', fixture_revision: revision }),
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
