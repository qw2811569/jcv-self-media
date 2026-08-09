#!/usr/bin/env node
// check-card-qa.mjs — 視覺 QA gate（P0-4 §B／C1／C2 · R33 三方簽字）
//
// **不依賴 episode-local shot.mjs 存在。** 這是重點：
// 每集自己寫一支的結果是 EP40 有 15 類斷言、另一支只有 22 行純截圖零 QA，
// 而且 EP40 修出來的東西 EP42 從零寫就全沒了。
//
// 通用斷言在 tools/lib/card-qa-base.mjs；該集特有的走
// `<ep>/card-qa.config.json` 走資料不走程式碼（否則又變成每集複製貼上）。
//
// 用法：node tools/check-card-qa.mjs ep42 [--html <path>]
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'
import { GENERIC_QA_FN, evaluateGeneric } from './lib/card-qa-base.mjs'
import { q4DisclosureCoverageError } from './lib/biaotai-disclosure.mjs'

const podcastDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const epArg = process.argv[2]
if (!epArg) { console.error('用法：node tools/check-card-qa.mjs ep42 [--html <path>]'); process.exit(2) }
const epDir = path.join(podcastDir, epArg)
if (!fs.existsSync(epDir)) { console.error(`找不到 ${epArg}/`); process.exit(2) }

const htmlArg = (() => { const i = process.argv.indexOf('--html'); return i !== -1 ? process.argv[i + 1] : null })()
const findHtml = () => {
  const out = []
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name)
      if (e.isDirectory()) walk(p)
      else if (e.name.endsWith('.html')) out.push(p)
    }
  }
  walk(epDir)
  return out
}
const htmls = htmlArg ? [path.resolve(htmlArg)] : findHtml()
if (!htmls.length) { console.log(`${epArg} 沒有卡 HTML — 視覺 QA 不適用`); process.exit(0) }

// 該集特有的斷言走 config（必列全名、禁詞、必含句）
const cfgPath = path.join(epDir, 'card-qa.config.json')
const cfg = fs.existsSync(cfgPath) ? JSON.parse(fs.readFileSync(cfgPath, 'utf8')) : {}

console.log(`=== 卡面視覺 QA（${epArg.toUpperCase()}）===\n`)
console.log(`卡 HTML ${htmls.length} 份${fs.existsSync(cfgPath) ? '｜有該集 config' : '｜無該集 config（只跑通用斷言）'}`)

// 依序試可用的瀏覽器：playwright 內建 binary 版本會跟模組版本脫鉤
// （實測 ms-playwright 有 chromium-1217 但模組要別的版本），系統 Chrome 是可靠退路。
// EP40 那支 shot.mjs 用裸 chromium.launch()，現在其實跑不起來——
// 共用 base 的價值之一就是這種環境問題修一次全部受惠。
const launchBrowser = async () => {
  const attempts = [{}, { channel: 'chromium' }, { channel: 'chrome' }]
  const errs = []
  for (const opt of attempts) {
    try { return await chromium.launch(opt) } catch (e) { errs.push(`${JSON.stringify(opt)}: ${String(e.message).split('\n')[0].slice(0, 70)}`) }
  }
  console.error('❌ 找不到可用的瀏覽器：')
  for (const e of errs) console.error(`   ${e}`)
  console.error('   裝一個：npx playwright install chromium')
  process.exit(2)
}
const browser = await launchBrowser()
let fail = 0
const visibleCardTexts = []
for (const html of htmls) {
  const rel = path.relative(podcastDir, html)
  const page = await browser.newPage({ viewport: { width: 1200, height: 1400 }, deviceScaleFactor: 1 })
  try {
    await page.goto(`file://${html}`, { waitUntil: 'networkidle' })
    // 字型沒載完就量測會得到 fallback 字的尺寸，溢出判定全錯
    await page.evaluate(() => document.fonts?.ready)
    const qa = await page.evaluate(GENERIC_QA_FN)
    // 畫布尺寸不是只有 1080 一種：每週對帳單是 1080x1654 的直式版型，那是刻意的。
    // 寫死 1080 會把合法版型判成缺陷——誤報跟漏報一樣讓人忽略 gate。
    // 允許的尺寸由 config 宣告，沒宣告就用 1:1 與常見直式。
    const allowed = cfg.allowed_canvas ?? [[1080, 1080], [1080, 1350], [1080, 1654], [1080, 1920]]
    const sizeErrors = qa.sizes
      .map((sz, i) => (allowed.some(([w, h]) => sz.width === w && sz.height === h)
        ? null : `card ${i + 1} 尺寸 ${sz.width}x${sz.height} 不在允許清單（${allowed.map(([w, h]) => `${w}x${h}`).join('、')}）`))
      .filter(Boolean)
    const errors = [...sizeErrors, ...evaluateGeneric(qa, {
      expectSize: null,
      // 教學型輪播才吃 §I 垂直重心。舊卡與非教學型不吃——回溯判紅會讓人忽略 gate。
      checkBalance: cfg.check_balance === true,
    })]

    // 該集特有：必列全名／禁詞／必含句
    const body = await page.evaluate(() => document.body.innerText)
    visibleCardTexts.push(...await page.evaluate(() =>
      [...document.querySelectorAll('.card')].map((card) => card.innerText)))
    for (const name of cfg.required_full_names ?? []) {
      if (!body.includes(name)) errors.push(`必列全名缺「${name}」`)
    }
    for (const word of cfg.forbidden_words ?? []) {
      const n = (body.match(new RegExp(word, 'g')) ?? []).length
      if (n) errors.push(`禁詞「${word}」出現 ${n} 次`)
    }
    for (const phrase of cfg.required_phrases ?? []) {
      if (!body.includes(phrase)) errors.push(`必含句缺「${phrase}」`)
    }

    console.log(`\n${rel}`)
    console.log(`   卡 ${qa.cardCount} 張｜尺寸 ${[...new Set(qa.sizes.map((s) => `${s.width}x${s.height}`))].join('、')}｜星期戳 ${qa.weekdayMatches.length} 個`)
    if (errors.length) {
      for (const e of errors) console.error(`   ❌ ${e}`)
      fail += errors.length
    } else console.log('   ✅ 通用斷言與該集斷言全過')
    for (const n of qa.scrollNoCut ?? []) console.log(`   ℹ ${n}`)
  } catch (e) {
    console.error(`\n${rel}\n   ❌ 跑不起來：${String(e.message).slice(0, 160)}`)
    fail += 1
  } finally {
    await page.close()
  }
}
await browser.close()

const scanPath = path.join(epDir, 'biaotai-scan.json')
if (fs.existsSync(scanPath)) {
  const disclosureError = q4DisclosureCoverageError(
    JSON.parse(fs.readFileSync(scanPath, 'utf8')),
    visibleCardTexts,
  )
  if (disclosureError) {
    console.error(`\n   ❌ ${disclosureError}`)
    fail += 1
  }
}

if (fail) {
  console.error(`\nFAIL: ${fail} 項視覺 QA 不合格`)
  process.exit(1)
}
console.log('\nPASS: 所有卡面通過視覺 QA')
