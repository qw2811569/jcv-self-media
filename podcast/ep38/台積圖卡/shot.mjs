import { chromium } from 'playwright'
import { existsSync, mkdirSync, unlinkSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const DIR = dirname(fileURLToPath(import.meta.url))
const HTML = join(DIR, 'EP38-台積兩份圖卡.html')
const names = [
  'EP38-台積電為什麼崩-01封面.png',
  'EP38-台積電為什麼崩-02利多出盡.png',
  'EP38-台積電為什麼崩-03Q3毛利率成本帳.png',
  'EP38-台積電為什麼崩-04全球觸發台股放大.png',
  'EP38-台積電展望籌碼-01封面.png',
  'EP38-台積電展望籌碼-02法說給的未來.png',
  'EP38-台積電展望籌碼-03誰在賣誰在撐.png',
  'EP38-台積電展望籌碼-04觀察框架.png',
]
const expectedCardCount = 8
const legacyNames = [
  'EP38-台積電為什麼崩-02成績單vs帳單.png',
  'EP38-台積電為什麼崩-03那晚美股也在跌.png',
  'EP38-台積電為什麼崩-04台股放大3.1倍.png',
  'EP38-台積利多出盡-01封面.png',
  'EP38-台積利多出盡-02成績vs崩盤.png',
  'EP38-台積利多出盡-03野台戲金句.png',
  'EP38-台積因果-01封面.png',
  'EP38-台積因果-02美股對照.png',
  'EP38-台積因果-03台股放大3倍.png',
]

mkdirSync(DIR, { recursive: true })
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1200, height: 1200 }, deviceScaleFactor: 2 })
await page.goto(`file://${HTML}`, { waitUntil: 'networkidle' })
await page.evaluate(async () => {
  await Promise.all([
    document.fonts.load('900 104px "Noto Serif TC"'),
    document.fonts.load('700 46px "Noto Serif TC"'),
    document.fonts.load('500 25px "Noto Sans TC"'),
    document.fonts.load('900 34px "Noto Sans TC"'),
    document.fonts.load('40px "Gloock"'),
    document.fonts.load('700 20px "PlexMonoB"'),
    document.fonts.load('20px "PlexMono"'),
  ])
  await document.fonts.ready
})
await page.waitForTimeout(900)

const qa = await page.evaluate(() => {
  const textSelectors = [
    '.cover-kicker', '.cover-title', '.cover-number', '.cover-sub', '.chips',
    '.meta', '.h1', '.kick', '.reason-line', '.price-run', '.gear-list',
    '.pull', '.bridge', '.data-tab', '.margin-hero', '.cost-ledger',
    '.trigger-grid', '.index-boundary', '.conclusion', '.outlook-grid',
    '.chip-grid', '.framework-grid', '.close-note', '.foot',
  ].join(',')
  const cards = [...document.querySelectorAll('.card')]
  const overflow = []
  const clipping = []
  cards.forEach((card, cardIndex) => {
    const cr = card.getBoundingClientRect()
    card.querySelectorAll(textSelectors).forEach((element) => {
      const r = element.getBoundingClientRect()
      const tolerance = 2
      const out = []
      if (r.left < cr.left - tolerance) out.push(`left ${Math.round(cr.left - r.left)}px`)
      if (r.right > cr.right + tolerance) out.push(`right ${Math.round(r.right - cr.right)}px`)
      if (r.top < cr.top - tolerance) out.push(`top ${Math.round(cr.top - r.top)}px`)
      if (r.bottom > cr.bottom + tolerance) out.push(`bottom ${Math.round(r.bottom - cr.bottom)}px`)
      if (out.length) overflow.push(`card ${cardIndex + 1} ${element.className}: ${out.join(', ')}`)
    })
  })
  // Ghost chapter numerals deliberately bleed beyond their stage and are clipped by
  // the card. Hide only those known background elements to verify actual layout.
  const ghosts = [...document.querySelectorAll('.ghost')]
  const ghostDisplay = ghosts.map((ghost) => ghost.style.display)
  ghosts.forEach((ghost) => { ghost.style.display = 'none' })
  cards.forEach((card, cardIndex) => {
    if (card.scrollWidth > card.clientWidth || card.scrollHeight > card.clientHeight) {
      clipping.push(`card ${cardIndex + 1}: scroll ${card.scrollWidth}x${card.scrollHeight}`)
    }
  })
  ghosts.forEach((ghost, index) => { ghost.style.display = ghostDisplay[index] })
  const bodyText = document.body.innerText
  const weekdayErrors = []
  const weekdayMatches = []
  const weekdayPattern = /\b(\d{4}-\d{2}-\d{2})\(([A-Za-z]{3})\)/g
  let weekdayMatch
  while ((weekdayMatch = weekdayPattern.exec(bodyText)) !== null) {
    const [, dateStr, renderedWeekday] = weekdayMatch
    const expectedWeekday = new Date(dateStr).toLocaleDateString('en', {
      weekday: 'short',
      timeZone: 'UTC',
    })
    weekdayMatches.push(`${dateStr}(${renderedWeekday})`)
    if (renderedWeekday !== expectedWeekday) {
      weekdayErrors.push(`${dateStr}: rendered ${renderedWeekday}, expected ${expectedWeekday}`)
    }
  }
  const unpairedDates = []
  const rawDatePattern = /\b\d{4}-\d{2}-\d{2}\b/g
  let rawDateMatch
  while ((rawDateMatch = rawDatePattern.exec(bodyText)) !== null) {
    const suffix = bodyText.slice(rawDateMatch.index + rawDateMatch[0].length)
    if (!/^\([A-Za-z]{3}\)/.test(suffix)) unpairedDates.push(rawDateMatch[0])
  }
  const dateNodes = [...document.querySelectorAll('[data-date]')]
  const emptyDateNodes = dateNodes.filter((node) => !node.textContent.trim()).length
  const cardWeekdays = cards.map((card, cardIndex) => ({
    card: cardIndex + 1,
    stamps: [...new Set([...card.innerText.matchAll(/\b\d{4}-\d{2}-\d{2}\([A-Za-z]{3}\)/g)].map((match) => match[0]))],
  }))
  return {
    cardCount: cards.length,
    sizes: cards.map((card) => ({ width: card.clientWidth, height: card.clientHeight })),
    overflow,
    clipping,
    emDash: (bodyText.match(/—/g) || []).length,
    shortTsmc: (bodyText.match(/台積(?!電)/g) || []).length,
    weekdayMatches,
    weekdayErrors,
    unpairedDates,
    dateNodeCount: dateNodes.length,
    emptyDateNodes,
    cardWeekdays,
    fonts: {
      notoSerif: document.fonts.check('900 104px "Noto Serif TC"'),
      notoSans: document.fonts.check('500 25px "Noto Sans TC"'),
      gloock: document.fonts.check('40px "Gloock"'),
      plexMonoB: document.fonts.check('700 20px "PlexMonoB"'),
    },
  }
})

console.log(`FONTS ${JSON.stringify(qa.fonts)}`)
console.log(`QA canvas: ${qa.sizes.map((size) => `${size.width}x${size.height}`).join(', ')}`)
console.log(`QA overflow: ${qa.overflow.length ? qa.overflow.join(' | ') : '0'}`)
console.log(`QA clipping: ${qa.clipping.length ? qa.clipping.join(' | ') : '0'}`)
console.log(`QA em dash: ${qa.emDash}`)
console.log(`QA 台積電全名: ${qa.shortTsmc ? `FAIL (${qa.shortTsmc} short forms)` : 'PASS'}`)
console.log(`QA weekdays: ${qa.weekdayErrors.length ? qa.weekdayErrors.join(' | ') : `PASS (${qa.weekdayMatches.length} stamps)`}`)
console.log(`QA card weekdays: ${qa.cardWeekdays.map(({ card, stamps }) => `${card}[${stamps.join(', ')}]`).join(' | ')}`)
console.log(`QA date format: ${qa.unpairedDates.length ? qa.unpairedDates.join(' | ') : `PASS (${qa.dateNodeCount} generated nodes)`}`)
if (qa.cardCount !== expectedCardCount || qa.sizes.some((size) => size.width !== 1080 || size.height !== 1080) || qa.overflow.length || qa.clipping.length || qa.emDash || qa.shortTsmc || qa.weekdayErrors.length || qa.unpairedDates.length || qa.emptyDateNodes) {
  await browser.close()
  process.exitCode = 1
  throw new Error('EP38 card QA failed')
}

legacyNames.forEach((name) => {
  const path = join(DIR, name)
  if (existsSync(path)) unlinkSync(path)
})
const cards = await page.$$('.card')
for (let index = 0; index < names.length; index += 1) {
  await cards[index].screenshot({ path: join(DIR, names[index]) })
}
await browser.close()
console.log(`SHOT ${names.length} PNG files (圖卡① only)`)
