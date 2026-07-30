#!/usr/bin/env node
// 真的開一次 Chromium。
//
// 為什麼跟 `npm test` 分開：playwright 的 npm 套件**不含**瀏覽器 binary，
// 要另外 `npm run install:browsers`。混進 npm test 的話，沒裝瀏覽器的人連跑單元測試
// 都會紅，很快就會學會忽略。但也不能不驗——`check-card-qa.mjs` 靠真的 render 抓
// 破版、裁字、字型沒載入，套件裝好不等於瀏覽器開得起來。
//
// 跑法：npm run install:browsers && npm run test:browser
import assert from 'node:assert/strict'
import test from 'node:test'

test('chromium 真的啟動得起來並開得了頁面', async () => {
  const { chromium } = await import('playwright')
  // check-card-qa.mjs 依序試 {} → channel:chromium → channel:chrome，
  // 因為 ms-playwright 的 binary 版本會跟模組版本脫鉤。這裡照同樣順序，
  // 否則本測試綠但 check-card-qa 紅，等於沒驗到真正在用的路徑。
  const attempts = [{}, { channel: 'chromium' }, { channel: 'chrome' }]
  const errors = []
  let browser = null
  for (const opt of attempts) {
    try {
      browser = await chromium.launch(opt)
      break
    } catch (e) {
      errors.push(`${JSON.stringify(opt)}: ${String(e.message).split('\n')[0].slice(0, 90)}`)
    }
  }
  assert.ok(
    browser,
    `三種啟動方式都失敗，跑過 npm run install:browsers 了嗎？\n      ${errors.join('\n      ')}`,
  )

  try {
    const page = await browser.newPage()
    await page.setContent('<div id="probe" style="width:120px">x</div>')
    const width = await page.$eval('#probe', (el) => el.getBoundingClientRect().width)
    // 量得到寬度才代表真的有 layout engine 在跑，不只是 process 起得來
    assert.equal(width, 120)
    await page.close()
  } finally {
    await browser.close()
  }
})
