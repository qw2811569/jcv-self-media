#!/usr/bin/env node
// 依賴契約：這個 repo 的工具必須用**自己宣告的**依賴，不是撿上層目錄的。
//
// 為什麼需要這支：`check-market-pack.mjs` 用 ajv、`check-card-qa.mjs` 用 playwright，
// 但這個 repo 一度沒有 package.json——兩者都靠 Node 往上走撿到外層 repo 的 node_modules，
// 而 ajv 在外層還只是 eslint 的 transitive dep。加了 package.json 只是「宣告」；
// 沒有這支測試的話，宣告錯了（版本不對、根本沒裝、又被上層撿走）沒有人會知道。
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { realpathSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

const toolsDir = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = realpathSync(path.resolve(toolsDir, '../..'))
const require_ = createRequire(import.meta.url)

const resolvedInsideRepo = (name) => {
  const p = realpathSync(require_.resolve(name))
  return p.startsWith(repoRoot + path.sep)
}

test('ajv 從本 repo 的 node_modules 解出來，不是上層目錄', () => {
  assert.ok(
    resolvedInsideRepo('ajv'),
    `ajv 解到 ${require_.resolve('ajv')}，不在 ${repoRoot} 底下——` +
      '代表又是撿上層 repo 的，獨立 clone／CI 上會 MODULE_NOT_FOUND',
  )
})

test('playwright 從本 repo 的 node_modules 解出來，不是上層目錄', () => {
  assert.ok(
    resolvedInsideRepo('playwright'),
    `playwright 解到 ${require_.resolve('playwright')}，不在 ${repoRoot} 底下`,
  )
})

test('ajv 是 v8 API：require 直接給 constructor，錯誤欄位是 instancePath', () => {
  // check-market-pack.mjs 讀的是 error 的路徑欄位。ajv 6 叫 dataPath、8 叫 instancePath；
  // 版本與程式對不上的話 schema 錯誤會變成沒有位置的訊息，查不出是哪個欄位壞了。
  const Ajv = require_('ajv')
  assert.equal(typeof Ajv, 'function', 'require(ajv) 應該直接是 constructor（v8 起不需要 .default）')

  const ajv = new Ajv({ allErrors: true })
  const validate = ajv.compile({
    $schema: 'http://json-schema.org/draft-07/schema#',
    type: 'object',
    additionalProperties: false,
    properties: { a: { type: 'number' } },
  })

  assert.equal(validate({ a: 1 }), true)
  assert.equal(validate({ a: 'x' }), false)
  assert.equal(validate.errors[0].instancePath, '/a')

  // additionalProperties 要真的擋——market-pack schema 靠它抓「契約外多長出來的欄位」
  assert.equal(validate({ a: 1, b: 2 }), false)
  assert.equal(validate.errors[0].params.additionalProperty, 'b')
})

test('playwright 匯出 chromium，且 launch 是函式', async () => {
  // 這裡只驗 export 形狀，不 launch——瀏覽器 binary 是 `npm run install:browsers`
  // 另外裝的，不該讓沒裝瀏覽器的人連 npm test 都跑不了。真的開瀏覽器在 test:browser。
  const { chromium } = await import('playwright')
  assert.equal(typeof chromium?.launch, 'function')
})

test('本 repo 宣告的依賴版本與實裝一致', () => {
  const declared = require_(path.join(repoRoot, 'package.json')).dependencies
  for (const name of Object.keys(declared)) {
    const installed = require_(`${name}/package.json`).version
    const major = installed.split('.')[0]
    const wantMajor = declared[name].replace(/^[^0-9]*/, '').split('.')[0]
    assert.equal(major, wantMajor, `${name} 宣告 ${declared[name]}，實裝 ${installed}`)
  }
})
