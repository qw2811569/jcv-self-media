// 6862 報告 render：12 頁 PNG ＋ 一份 PDF。
//
// 與 ASE／群創兩案的差異：那兩支用 pdfkit 把 PNG 疊成 PDF，而 pdfkit 不在本 repo 的
// dependencies 裡（package.json 只有 ajv 與 playwright），所以那條路在乾淨 checkout 上
// 跑不起來。本檔改用 Playwright 自己的 page.pdf()——同一顆 Chromium、同一份 CSS，
// 少一個裝不起來的相依。
//
// 頁數是硬檢查：`.page` 不等於 12 就直接失敗，不容許少頁悄悄出版。

import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const dir = path.dirname(fileURLToPath(import.meta.url))
const outputDir = path.join(dir, 'exports')
mkdirSync(outputDir, { recursive: true })

const EXPECTED_PAGES = 12
const WIDTH = 1080
const HEIGHT = 1527

const browser = await chromium.launch()
const page = await browser.newPage({
  viewport: { width: WIDTH, height: HEIGHT },
  deviceScaleFactor: 2,
})
await page.goto('file://' + path.join(dir, 'report.html'))
await page.evaluate(() => document.fonts.ready)
await page.waitForTimeout(900)

const sections = await page.$$('.page')
if (sections.length !== EXPECTED_PAGES) {
  throw new Error(`expected ${EXPECTED_PAGES} pages, received ${sections.length}`)
}

// 跑版偵測：任何一頁的內容高度超過頁面高度就是裁字，直接失敗。
const overflow = await page.evaluate((limit) => {
  const problems = []
  document.querySelectorAll('.page').forEach((node, index) => {
    if (node.scrollHeight > limit + 1) {
      problems.push({ page: index + 1, scrollHeight: node.scrollHeight })
    }
    const inner = node.querySelector('.inner')
    if (inner && inner.scrollHeight > inner.clientHeight + 1) {
      problems.push({ page: index + 1, innerScroll: inner.scrollHeight, innerClient: inner.clientHeight })
    }
  })
  return problems
}, HEIGHT)
if (overflow.length > 0) {
  throw new Error(`content overflow detected: ${JSON.stringify(overflow)}`)
}

for (let index = 0; index < sections.length; index += 1) {
  const pageNumber = String(index + 1).padStart(2, '0')
  await sections[index].screenshot({ path: path.join(outputDir, `page-${pageNumber}.png`) })
}
console.log(`png  : ${sections.length} pages`)

const pdfPath = path.join(outputDir, '三集瑞-KY-6862-高功率電感族群完整研究.pdf')
await page.pdf({
  path: pdfPath,
  width: `${WIDTH}px`,
  height: `${HEIGHT}px`,
  printBackground: true,
  margin: { top: '0', right: '0', bottom: '0', left: '0' },
  pageRanges: `1-${EXPECTED_PAGES}`,
})
console.log(`pdf  : ${pdfPath}`)

await browser.close()
