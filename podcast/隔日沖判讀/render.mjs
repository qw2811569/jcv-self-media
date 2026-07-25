// @ts-check
// render cards.html → 隔日沖判讀-0N-名稱.jpg + §E.1 QA(日期星期斷言/溢出)
import { chromium } from 'playwright'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'

const here = path.dirname(fileURLToPath(import.meta.url))
const names = ['01-封面', '02-第一二題', '03-第三題', '04-回測開獎', '05-中美晶四天', '06-開盤價對答案', '07-金句']

const browser = await chromium.launch()
const page = await browser.newPage({ deviceScaleFactor: 2, viewport: { width: 1200, height: 1200 } })
await page.goto(pathToFileURL(path.join(here, 'cards.html')).href, { waitUntil: 'networkidle' })
await page.evaluate(async () => {
  await document.fonts.load('900 104px "Noto Serif TC"')
  await document.fonts.load('900 64px "Noto Serif TC"')
  await document.fonts.ready
})
await page.waitForTimeout(900)

// QA：日期↔星期重算 + 每卡 layer 溢出
const check = await page.evaluate(() => {
  const wnames = ['日', '一', '二', '三', '四', '五', '六']
  const badDates = []
  for (const m of document.body.textContent.matchAll(/(\d{4})-(\d{2})-(\d{2})（([一二三四五六日])）/g)) {
    const real = wnames[new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).getUTCDay()]
    if (real !== m[4]) badDates.push(`${m[0]} 實為（${real}）`)
  }
  // 短式日期不再允許：卡面出現 M/D（X）樣式即 FAIL（完整年份硬 gate）
  for (const m of document.body.textContent.matchAll(/(?<!\d-)(\d{1,2})\/(\d{1,2})（[一二三四五六日]）/g)) {
    badDates.push(`短式日期違規：${m[0]}`)
  }
  const overflows = []
  document.querySelectorAll('.card').forEach((c, i) => {
    const layer = c.querySelector('.layer')
    if (layer && (layer.scrollHeight > layer.clientHeight + 2 || layer.scrollWidth > layer.clientWidth + 2)) {
      overflows.push(`card ${i + 1}: ${layer.scrollHeight}h>${layer.clientHeight}`)
    }
  })
  return { badDates, overflows, cards: document.querySelectorAll('.card').length }
})
if (check.badDates.length || check.overflows.length) {
  console.error('QA FAIL:', JSON.stringify(check, null, 1))
  await browser.close()
  process.exit(1)
}

const cs = await page.$$('.card')
let i = 0
for (const c of cs) {
  await c.screenshot({ path: path.join(here, `隔日沖判讀-${names[i]}.jpg`), type: 'jpeg', quality: 95 })
  i += 1
}
await browser.close()
console.log(`QA PASS ${JSON.stringify(check)} · wrote ${i} jpg`)
