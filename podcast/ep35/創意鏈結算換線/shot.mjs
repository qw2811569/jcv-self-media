import { chromium } from 'playwright'

const DIR = '/Users/chenkuichen/app/test/docs/self-media/podcast/ep35/創意鏈結算換線'
const browser = await chromium.launch()
const page = await browser.newPage({ deviceScaleFactor: 2, viewport: { width: 1200, height: 1200 } })

await page.goto(`file://${DIR}/EP35-創意鏈結算換線.html`, { waitUntil: 'networkidle' })
await page.evaluate(async () => {
  await Promise.all([
    document.fonts.load('900 106px "Noto Serif TC"'),
    document.fonts.load('900 72px "Noto Serif TC"'),
    document.fonts.load('700 35px "Noto Serif TC"'),
    document.fonts.load('900 32px "Noto Sans TC"'),
    document.fonts.load('500 22px "Noto Sans TC"'),
    document.fonts.load('156px "Gloock"'),
    document.fonts.load('700 20px "PlexMonoB"'),
  ])
  await document.fonts.ready
})
await page.waitForTimeout(900)

const cards = await page.$$('.card')
const names = [
  '01-封面',
  '02-創意鏈結算',
  '03-工程端回測',
  '04-排除名單',
  '05-雷達降級',
  '06-三把尺結果',
]

let index = 0
for (const card of cards) {
  await card.screenshot({ path: `${DIR}/EP35-創意鏈結算換線-${names[index]}.png` })
  index += 1
}

const overflow = await page.$$eval('.card', cards => cards.map((card, i) => {
  const foot = card.querySelector('.foot')
  const rect = foot?.getBoundingClientRect()
  const cardRect = card.getBoundingClientRect()
  return {
    page: i + 1,
    scrollHeight: card.scrollHeight,
    clientHeight: card.clientHeight,
    overflow: card.scrollHeight - card.clientHeight,
    footBottomGap: rect ? Math.round(cardRect.bottom - rect.bottom) : null,
  }
}))

console.table(overflow)
await browser.close()
console.log('shot', index)
