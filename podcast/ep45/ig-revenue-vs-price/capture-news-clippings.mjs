// @ts-check
// 只擷取公開新聞頁的原始標題元素；不下載內文、照片、廣告或股價圖。
import fs from 'node:fs'
import { chromium } from 'playwright'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const DIR = dirname(fileURLToPath(import.meta.url))
// Source crops live outside ep45/ so episode deliverable scanners do not mistake
// research inputs for additional carousel slides.
const OUTPUT_DIR = join(DIR, '..', '..', 'source-assets', 'ep45-news-clippings')
const targets = [
  {
    filename: 'moneydj-nan-capex-2026-08-06.png',
    url: 'https://m.moneydj.com/f1a.aspx?a=DD649771-13B9-413A-AB72-F02D106E15D1',
    selector: 'h1.newsTitle',
    expected: '南電董事會通過新增資本支出，預計投資468億元',
  },
  {
    filename: 'ettoday-abf-three-2026-08-10.png',
    url: 'https://finance.ettoday.net/news/3216379',
    selector: 'h1.title',
    expected: '處置新制來了！南電明提前出關今漲逾半根　景碩、欣興紅盤同慶',
  },
  {
    filename: 'udn-wistron-wiwynn-2026-08-05.png',
    url: 'https://money.udn.com/money/story/11162/9671180',
    selector: '#story_art_title',
    expected: '緯創搶進 CSP、Neocloud、AI 模型客戶 與緯穎不再徑渭分明',
  },
  {
    filename: 'cnyes-inventec-q2-2026-08-11.png',
    url: 'https://news.cnyes.com/news/id/6571326',
    selector: 'h1',
    expected: '英業達Q2每股大賺1.09元創高 看好伺服器營收年增3成惟需觀察缺料狀況',
  },
  {
    filename: 'cnyes-mactech-capex-2026-08-06.png',
    url: 'https://news.cnyes.com/news/id/6562581',
    selector: 'h1',
    expected: '宏捷科(8086-TW)砸28億元擴建無塵室提前布局下一波成長，為2027年後擴產預留空間',
  },
]

const normalize = (value) => value.replace(/\s+/g, ' ').trim()
const browser = await chromium.launch({ headless: true })
fs.mkdirSync(OUTPUT_DIR, { recursive: true })

for (const target of targets) {
  const page = await browser.newPage({ viewport: { width: 430, height: 1100 }, deviceScaleFactor: 2 })
  await page.goto(target.url, { waitUntil: 'domcontentloaded', timeout: 60_000 })
  const headline = page.locator(target.selector).first()
  await headline.waitFor({ state: 'visible', timeout: 30_000 })
  const actual = normalize(await headline.innerText())
  if (actual !== normalize(target.expected)) {
    throw new Error(`${target.filename} 標題 drift\nexpected: ${target.expected}\nactual: ${actual}`)
  }
  await headline.screenshot({ path: join(OUTPUT_DIR, target.filename) })
  await page.close()
  console.log(`CAPTURED ${target.filename}`)
}

await browser.close()
console.log(`NEWS CLIPPINGS PASS | ${targets.length} exact headline crops`)
