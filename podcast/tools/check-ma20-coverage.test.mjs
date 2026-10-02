#!/usr/bin/env node
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import test, { after } from 'node:test'

const toolsDir = path.dirname(fileURLToPath(import.meta.url))
const checker = path.join(toolsDir, 'check-ma20-coverage.mjs')
const workDir = await mkdtemp(path.join(os.tmpdir(), 'check-ma20-coverage-'))

after(async () => rm(workDir, { recursive: true, force: true }))

const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')

async function writeJson(name, value) {
  const file = path.join(workDir, name)
  await writeFile(file, `${JSON.stringify(value, null, 2)}\n`)
  return file
}

function node(stockId, market, extra = {}) {
  return {
    stock_id: stockId,
    name: stockId === '2330' ? '台積電' : '環球晶',
    market,
    price: {
      ma20: 100,
      end_close: 101,
      ma20_adjust_verified: true,
      ma20_dates: ['2026-07-27(Mon)', '2026-07-28(Tue)'],
      ma20_dividends_in_window: [],
      ...extra,
    },
  }
}

const rocToIso = (value) => {
  const text = String(value ?? '')
  return /^\d{7}$/u.test(text)
    ? `${Number(text.slice(0, 3)) + 1911}-${text.slice(3, 5)}-${text.slice(5, 7)}`
    : null
}

async function fixture({ twseBody, ledger, tpexBody = [], nodes = [node('2330', '上市'), node('6488', '上櫃')] }) {
  const twsePath = await writeJson(`twse-${crypto.randomUUID()}.json`, twseBody)
  const tpexPath = await writeJson(`tpex-${crypto.randomUUID()}.json`, tpexBody)
  const ledgerPath = await writeJson(`ledger-${crypto.randomUUID()}.json`, ledger)
  const tpexDates = tpexBody.map((row) => rocToIso(row?.ExRrightsExDividendDate)).filter(Boolean).sort()
  const scanPath = await writeJson(`scan-${crypto.randomUUID()}.json`, {
    metadata: {
      corporate_action_coverage: {
        requested_from: '2026-07-27',
        requested_to: '2026-07-28',
        tpex_live_from: tpexDates.at(0) ?? null,
        tpex_live_to: tpexDates.at(-1) ?? null,
        tpex_ledger_from: ledger?.covered_from ?? null,
        tpex_ledger_to: ledger?.covered_to ?? null,
      },
    },
    sources: [
      {
        source: 'TWSE historical ex-right/ex-dividend',
        url: 'https://www.twse.com.tw/rwd/zh/exRight/TWT49U?startDate=20260727&endDate=20260728&response=json',
        cache: twsePath,
        sha256: sha256(twsePath),
      },
      {
        source: 'TPEx ex-right/ex-dividend',
        url: 'https://www.tpex.org.tw/openapi/v1/tpex_exright_prepost',
        cache: tpexPath,
        sha256: sha256(tpexPath),
      },
    ],
    rows: nodes,
  })
  return { scanPath, ledgerPath }
}

function run({ scanPath, ledgerPath }) {
  return spawnSync(process.execPath, [
    checker,
    'ep99',
    '--scan', scanPath,
    '--calendar', ledgerPath,
  ], { encoding: 'utf8' })
}

const TWSE_FIELDS = [
  '資料日期',
  '股票代號',
  '除權息前收盤價',
  '除權息參考價',
  '權值+息值',
  '權/息',
]

const EMPTY_TWSE_SUCCESS = {
  stat: '很抱歉，沒有符合條件的資料!',
  strDate: '20260727',
  endDate: '20260728',
  data: [],
}

const EMPTY_LEDGER_SUCCESS = {
  covered_from: '2026-07-27',
  covered_to: '2026-07-28',
  gaps: [],
  windows: [{ from: '2026-07-27', to: '2026-07-28', source: 'fixture-success-window' }],
  events: {},
}

test('官方來源失敗必須從 checker 外部觀察到非零 exit', async () => {
  const files = await fixture({
    twseBody: { ...EMPTY_TWSE_SUCCESS, stat: 'ERROR', data: [] },
    ledger: EMPTY_LEDGER_SUCCESS,
  })
  const result = run(files)
  const output = `${result.stdout}${result.stderr}`
  assert.notEqual(result.status, 0, output)
  assert.match(output, /官方除權息日曆取數失敗|TWSE.*(?:stat|ERROR)/u, output)
})

test('官方來源成功且完整覆蓋的空集合可以通過', async () => {
  const files = await fixture({ twseBody: EMPTY_TWSE_SUCCESS, ledger: EMPTY_LEDGER_SUCCESS })
  const result = run(files)
  const output = `${result.stdout}${result.stderr}`
  assert.equal(result.status, 0, output)
  assert.match(output, /TWSE .*（NO_DATA、0 列、SHA 已驗）/u, output)
  assert.match(output, /PASS: 回看窗內所有除權息事件皆已還原/u, output)
})

test('官方 TWSE top-level fields/data 有事件而 scan 漏掉時必須失敗', async () => {
  const files = await fixture({
    twseBody: {
      stat: 'OK',
      strDate: '20260727',
      endDate: '20260728',
      fields: TWSE_FIELDS,
      data: [['115年07月28日', '2330', '100', '95', '5', '息']],
    },
    ledger: EMPTY_LEDGER_SUCCESS,
  })
  const result = run(files)
  const output = `${result.stdout}${result.stderr}`
  assert.notEqual(result.status, 0, output)
  assert.match(output, /2330.*2026-07-28\(Tue\)/su, output)
})

test('--calendar 指向 TPEx nested ledger 時必須真正讀 events，不得把 metadata key 當日曆', async () => {
  const files = await fixture({
    twseBody: EMPTY_TWSE_SUCCESS,
    ledger: {
      ...EMPTY_LEDGER_SUCCESS,
      events: {
        6488: [{
          date: '2026-07-28',
          cash: 5.7,
          stock_ratio: 0,
          sub_ratio: 0,
          sub_price: 0,
          kind: '除息',
          source: 'fixture',
        }],
      },
    },
  })
  const result = run(files)
  const output = `${result.stdout}${result.stderr}`
  assert.notEqual(result.status, 0, output)
  assert.match(output, /漏還原.*6488|6488.*2026-07-28\(Tue\)/su, output)
})

test('--calendar 的錯 schema 不得再把 metadata key 當成成功零事件', async () => {
  const files = await fixture({ twseBody: EMPTY_TWSE_SUCCESS, ledger: {} })
  const result = run(files)
  const output = `${result.stdout}${result.stderr}`
  assert.notEqual(result.status, 0, output)
  assert.match(output, /TPEx ledger schema|官方除權息日曆取數失敗/u, output)
})

test('TPEx ledger 尾端不足但 scan-pinned live raw 接上時，聯集完整才可通過', async () => {
  const files = await fixture({
    twseBody: EMPTY_TWSE_SUCCESS,
    ledger: {
      covered_from: '2026-07-27',
      covered_to: '2026-07-27',
      gaps: [],
      windows: [{ from: '2026-07-27', to: '2026-07-27', source: 'fixture-ledger' }],
      events: {},
    },
    tpexBody: [{
      ExRrightsExDividendDate: '1150728',
      SecuritiesCompanyCode: '9999',
      CashDividend: '0',
      StockDividendRatio: '0',
      SubscriptionRatioToNewSharesIssued: '0',
      SubscriptionPricePerShare: '0',
    }],
  })
  const result = run(files)
  const output = `${result.stdout}${result.stderr}`
  assert.equal(result.status, 0, output)
  assert.match(output, /聯集覆蓋 2026-07-27\(Mon\) ~ 2026-07-28\(Tue\)/u, output)
})
