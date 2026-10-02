import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { readTpexQuoteRawFromMarketPack, resolveTpexQuote } from './market-pack-quote-raw.mjs'

function fixture(t, quoteDate = '20260929') {
  const rawDir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-pack-quote-'))
  t.after(() => fs.rmSync(rawDir, { recursive: true, force: true }))
  const write = (value) => {
    const bytes = Buffer.from(JSON.stringify(value))
    const sha = crypto.createHash('sha256').update(bytes).digest('hex')
    fs.writeFileSync(path.join(rawDir, `${sha}.json`), bytes)
    return sha
  }
  const quote = {
    date: quoteDate,
    stat: 'ok',
    tables: [{ fields: ['代號', '收盤', '成交金額(元)'], data: [['1234', '55', '100000000']] }],
  }
  const quoteSha = write(quote)
  const witness = {
    date: '2026-09-29', market: 'tpex', method: 'detail_shares_x_daily_security_vwap',
    input_raw_sha256: { quotes: quoteSha },
  }
  const witnessSha = write(witness)
  const evidence = {
    source_id: 'tpex_flow_cross_2026-09-29', market: 'tpex', role: 'flow_cross',
    returned_date: '2026-09-29', raw_sha256: witnessSha,
    selector: { method: witness.method, input_raw_sha256: { quotes: quoteSha } },
  }
  return { rawDir, quote, quoteSha, witnessSha, pack: { episode: 60, source_evidence: [evidence] } }
}

test('從同日同市場已凍結 evidence 讀回 TPEx 行情，不碰網路', (t) => {
  const f = fixture(t)
  assert.deepEqual(readTpexQuoteRawFromMarketPack({ pack: f.pack, episode: 60, date: '2026-09-29', rawDir: f.rawDir }), {
    json: f.quote, raw_sha256: f.quoteSha,
  })
})

test('缺 flow_cross 時回傳 null，由 caller 決定是否抓官方', (t) => {
  const f = fixture(t)
  f.pack.source_evidence = []
  assert.equal(readTpexQuoteRawFromMarketPack({ pack: f.pack, episode: 60, date: '2026-09-29', rawDir: f.rawDir }), null)
})

test('宣告日期與行情回傳日期不同時判錯', (t) => {
  const f = fixture(t, '20260928')
  assert.throws(() => readTpexQuoteRawFromMarketPack({ pack: f.pack, episode: 60, date: '2026-09-29', rawDir: f.rawDir }), /回傳日期或狀態不符/u)
})

test('宣告的行情 raw 缺檔或內容損壞時判錯，不當成缺 evidence', (t) => {
  const f = fixture(t)
  const rawPath = path.join(f.rawDir, `${f.quoteSha}.json`)
  fs.writeFileSync(rawPath, '{"date":"20260929"}')
  assert.throws(() => readTpexQuoteRawFromMarketPack({ pack: f.pack, episode: 60, date: '2026-09-29', rawDir: f.rawDir }), /SHA-256 不符/u)
  fs.unlinkSync(rawPath)
  assert.throws(() => readTpexQuoteRawFromMarketPack({ pack: f.pack, episode: 60, date: '2026-09-29', rawDir: f.rawDir }), /找不到凍結 raw/u)
})

test('pack selector 與凍結 witness 指向不同行情時判錯', (t) => {
  const f = fixture(t)
  f.pack.source_evidence[0].selector.input_raw_sha256.quotes = f.witnessSha
  assert.throws(() => readTpexQuoteRawFromMarketPack({ pack: f.pack, episode: 60, date: '2026-09-29', rawDir: f.rawDir }), /見證與 pack 不符/u)
})

test('同日 TPEx 見證重複時判錯', (t) => {
  const f = fixture(t)
  f.pack.source_evidence.push({ ...f.pack.source_evidence[0] })
  assert.throws(() => readTpexQuoteRawFromMarketPack({ pack: f.pack, episode: 60, date: '2026-09-29', rawDir: f.rawDir }), /不唯一/u)
})

test('同集見證命中時不呼叫官方抓取', async (t) => {
  const f = fixture(t)
  const got = await resolveTpexQuote({
    pack: f.pack, episode: 60, date: '2026-09-29', rawDir: f.rawDir,
    fetchOfficialQuote: () => { throw new Error('不應抓官方') },
  })
  assert.equal(got.raw_sha256, f.quoteSha)
})

test('缺見證才降級抓官方，且不沿用不同集的 pack', async (t) => {
  const f = fixture(t)
  f.pack.source_evidence = []
  let called = 0
  const args = {
    pack: f.pack, episode: 60, date: '2026-09-29', rawDir: f.rawDir,
    fetchOfficialQuote: () => { called += 1; return { json: f.quote, raw_sha256: f.quoteSha } },
  }
  assert.equal((await resolveTpexQuote(args)).raw_sha256, f.quoteSha)
  assert.equal(called, 1)
  await assert.rejects(() => resolveTpexQuote({ ...args, episode: 61 }), /集號/u)
  assert.equal(called, 1)
})

test('見證原檔 SHA 錯誤時阻擋，不偷偷降級官方抓取', async (t) => {
  const f = fixture(t)
  fs.writeFileSync(path.join(f.rawDir, `${f.quoteSha}.json`), '{}')
  let called = 0
  await assert.rejects(() => resolveTpexQuote({
    pack: f.pack, episode: 60, date: '2026-09-29', rawDir: f.rawDir,
    fetchOfficialQuote: () => { called += 1; return null },
  }), /SHA-256 不符/u)
  assert.equal(called, 0)
})
