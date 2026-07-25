import { chromium } from 'playwright'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const DIR = dirname(fileURLToPath(import.meta.url))
const HTML = join(DIR, 'EP40-下週族群風向.html')
const names = [
  'EP40-下週族群風向-01-封面.png',
  'EP40-下週族群風向-02-上週開獎.png',
  'EP40-下週族群風向-03-籌碼矩陣.png',
  'EP40-下週族群風向-04-排行.png',
]
const expectedRoles = ['cover', 'opening', 'matrix', 'quadrants']
const expectedWatermarks = ['風向', '開獎', '籌碼', '表態']
const expectedScores = { big: 5, hit: 3, miss: 1, tbd: 2 }
const expectedTotalCalls = 11

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1200, height: 1200 }, deviceScaleFactor: 2 })
await page.goto(`file://${HTML}`, { waitUntil: 'networkidle' })
await page.evaluate(async () => {
  await Promise.all([
    document.fonts.load('900 140px "Noto Serif TC"'),
    document.fonts.load('900 48px "Noto Serif TC"'),
    document.fonts.load('700 43px "Noto Serif TC"'),
    document.fonts.load('900 32px "Noto Sans TC"'),
    document.fonts.load('500 18px "Noto Sans TC"'),
    document.fonts.load('48px "Gloock"'),
    document.fonts.load('700 20px "PlexMonoB"'),
    document.fonts.load('18px "PlexMono"'),
  ])
  await document.fonts.ready
})
await page.waitForTimeout(900)

const qa = await page.evaluate(({ expectedRoles, expectedWatermarks }) => {
  const cards = [...document.querySelectorAll('.card')]
  const textSelectors = [
    '.top', '.cover-kicker', '.cover-title', '.cover-week', '.cover-sub',
    '.inner-title', '.inner-note', '.score', '.open-table', '.lesson',
    '.market-score', '.matrix', '.matrix-why', '.register-note', '.quad-list',
    '.quad-take', '.foot',
  ].join(',')
  const overflow = []
  const clipping = []
  const safeAreaErrors = []
  cards.forEach((card, cardIndex) => {
    const cardRect = card.getBoundingClientRect()
    card.querySelectorAll(textSelectors).forEach((element) => {
      const rect = element.getBoundingClientRect()
      const tolerance = 2
      const out = []
      if (rect.left < cardRect.left - tolerance) out.push(`left ${Math.round(cardRect.left - rect.left)}px`)
      if (rect.right > cardRect.right + tolerance) out.push(`right ${Math.round(rect.right - cardRect.right)}px`)
      if (rect.top < cardRect.top - tolerance) out.push(`top ${Math.round(cardRect.top - rect.top)}px`)
      if (rect.bottom > cardRect.bottom + tolerance) out.push(`bottom ${Math.round(rect.bottom - cardRect.bottom)}px`)
      if (out.length) overflow.push(`card ${cardIndex + 1} ${element.className}: ${out.join(', ')}`)
    })
    const topRect = card.querySelector('.top').getBoundingClientRect()
    const footRect = card.querySelector('.foot').getBoundingClientRect()
    const topY = topRect.top - cardRect.top
    const footBottom = footRect.bottom - cardRect.top
    if (topY < 60 || topY > 68) safeAreaErrors.push(`card ${cardIndex + 1} top=${Math.round(topY)}px`)
    if (footBottom > 1018) safeAreaErrors.push(`card ${cardIndex + 1} footer-bottom=${Math.round(footBottom)}px`)
  })
  const watermarks = [...document.querySelectorAll('.wm')]
  const watermarkDisplays = watermarks.map((element) => element.style.display)
  watermarks.forEach((element) => { element.style.display = 'none' })
  cards.forEach((card, cardIndex) => {
    if (card.scrollWidth > card.clientWidth || card.scrollHeight > card.clientHeight) {
      clipping.push(`card ${cardIndex + 1}: scroll ${card.scrollWidth}x${card.scrollHeight}`)
    }
  })
  watermarks.forEach((element, index) => { element.style.display = watermarkDisplays[index] })

  const bodyText = document.body.innerText
  const weekdayMatches = []
  const weekdayErrors = []
  const weekdayPattern = /\b(\d{4}-\d{2}-\d{2})\(([A-Za-z]{3})\)/g
  let weekdayMatch
  while ((weekdayMatch = weekdayPattern.exec(bodyText)) !== null) {
    const [, dateStr, renderedWeekday] = weekdayMatch
    const expectedWeekday = new Date(`${dateStr}T00:00:00Z`).toLocaleDateString('en', {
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

  const openingRows = [...document.querySelectorAll('[data-role="opening"] [data-call-count]')]
  const openingCounts = openingRows.reduce((result, row) => {
    const count = Number(row.dataset.callCount)
    result.total += count
    result[row.dataset.verdict] += count
    return result
  }, { total: 0, big: 0, hit: 0, miss: 0, tbd: 0, keep: 0, obs: 0 })
  const renderedScores = Object.fromEntries(
    [...document.querySelectorAll('[data-score]')].map((node) => [node.dataset.score, Number(node.textContent.trim())]),
  )
  const openingText = document.querySelector('[data-role="opening"]')?.innerText ?? ''
  const groupedRows = openingRows.filter((row) => row.dataset.callCount !== '1').length
  const returnBasisErrors = []
  if (groupedRows > 0) returnBasisErrors.push(`開獎表有 ${groupedRows} 列合併列 — LOCK：一列一檔個股（data-call-count 恆=1）`)
  if (!openingText.includes('中美晶 5483') || !openingText.includes('12.5%') || !openingText.includes('除息還原')) {
    returnBasisErrors.push('中美晶 還原口徑句 missing')
  }
  if (openingText.includes('13.59')) returnBasisErrors.push('中美晶 raw −13.59% leaked into card')
  if (!openingText.includes('開獎窗')) {
    returnBasisErrors.push('opening does not disclose reveal window basis (開獎窗)')
  }
  if (openingText.includes('登記日')) {
    returnBasisErrors.push('register window (登記日) leaked — register calls withdrawn from public scoring')
  }

  const requiredFullNames = [
    '玉山金', '第一金', '統一超', '東和鋼鐵', '聯電', '台玻', '國巨',
    '南亞', '長榮航', '遠傳', '中美晶',
    '中華電', '緯創', '緯穎', '鴻海', '華南金', '環球晶',
  ]
  const missingFullNames = requiredFullNames.filter((name) => !bodyText.includes(name))
  const forbiddenShortNames = [...bodyText.matchAll(/台積(?!電)/g)].map((match) => match[0])
  const forbiddenMetaphor = (bodyText.match(/手/g) || [])

  const coverTitle = document.querySelector('[data-role="cover"] .cover-title')?.innerText.replace(/\s+/g, '')
  const kicker = document.querySelector('.cover-kicker')?.innerText.trim() ?? ''
  const roles = cards.map((card) => card.dataset.role)
  const watermarkTexts = cards.map((card) => card.querySelector('.wm')?.textContent.trim())
  const backgrounds = cards.map((card) => getComputedStyle(card).backgroundColor)
  const expectedCream = 'rgb(244, 238, 225)'
  const expectedInk = 'rgb(35, 32, 27)'
  const sequenceErrors = []
  if (JSON.stringify(roles) !== JSON.stringify(expectedRoles)) sequenceErrors.push(`roles ${roles.join(' > ')}`)
  if (JSON.stringify(watermarkTexts) !== JSON.stringify(expectedWatermarks)) sequenceErrors.push(`watermarks ${watermarkTexts.join(' > ')}`)
  if (backgrounds.slice(0, 3).some((color) => color !== expectedCream) || backgrounds[3] !== expectedInk) {
    sequenceErrors.push(`backgrounds ${backgrounds.join(' > ')}`)
  }
  if (coverTitle !== '下週誰先表態？') sequenceErrors.push(`cover title ${coverTitle}`)
  if (!/\d/.test(kicker) || !kicker.endsWith('之後') || [...kicker.replace(/[\s,]/g, '')].length > 14) {
    sequenceErrors.push(`kicker ${kicker}`)
  }
  if (document.querySelectorAll('[data-role="quadrants"] [data-quadrant]').length !== 4) {
    sequenceErrors.push('quadrant count is not 4')
  }

  const expectedOrange = 'rgb(240, 80, 28)'
  const expectedGreyOptions = ['rgb(140, 132, 120)', 'rgb(183, 174, 159)']
  const colorErrors = []
  document.querySelectorAll('.q-price.up').forEach((element) => {
    const color = getComputedStyle(element).color
    if (!element.textContent.trim().startsWith('+')) colorErrors.push(`up sign: ${element.textContent.trim()}`)
    if (color !== expectedOrange) colorErrors.push(`up color: ${element.textContent.trim()} = ${color}`)
  })
  document.querySelectorAll('.q-price.down').forEach((element) => {
    const color = getComputedStyle(element).color
    if (!element.textContent.trim().startsWith('−')) colorErrors.push(`down sign: ${element.textContent.trim()}`)
    if (!expectedGreyOptions.includes(color)) colorErrors.push(`down color: ${element.textContent.trim()} = ${color}`)
  })

  return {
    cardCount: cards.length,
    sizes: cards.map((card) => ({ width: card.clientWidth, height: card.clientHeight })),
    overflow,
    clipping,
    safeAreaErrors,
    emDash: (bodyText.match(/—/g) || []).length,
    weekdayMatches,
    weekdayErrors,
    unpairedDates,
    openingCounts,
    renderedScores,
    returnBasisErrors,
    missingFullNames,
    forbiddenShortNames,
    forbiddenMetaphor,
    sequenceErrors,
    colorErrors,
    fonts: {
      notoSerif: document.fonts.check('900 140px "Noto Serif TC"'),
      notoSans: document.fonts.check('500 18px "Noto Sans TC"'),
      gloock: document.fonts.check('48px "Gloock"'),
      plexMonoB: document.fonts.check('700 20px "PlexMonoB"'),
    },
  }
}, { expectedRoles, expectedWatermarks })

const scorePass = Object.entries(expectedScores).every(([key, value]) => (
  qa.openingCounts[key] === value && qa.renderedScores[key] === value
)) && qa.openingCounts.total === expectedTotalCalls

console.log(`FONTS ${JSON.stringify(qa.fonts)}`)
console.log(`QA canvas: ${qa.sizes.map((size) => `${size.width}x${size.height}`).join(', ')}`)
console.log(`QA sequence: ${qa.sequenceErrors.length ? qa.sequenceErrors.join(' | ') : 'PASS (封面 → 上週開獎 → 籌碼矩陣 → 法人買賣×價 四象限；淺→淺→淺→深)'}`)
console.log(`QA overflow: ${qa.overflow.length ? qa.overflow.join(' | ') : '0'}`)
console.log(`QA clipping: ${qa.clipping.length ? qa.clipping.join(' | ') : '0'}`)
console.log(`QA safe area: ${qa.safeAreaErrors.length ? qa.safeAreaErrors.join(' | ') : 'PASS (top 64px；footer ≤ 1018px)'}`)
console.log(`QA em dash: ${qa.emDash}`)
console.log(`QA full names: ${qa.missingFullNames.length || qa.forbiddenShortNames.length ? `FAIL missing=[${qa.missingFullNames.join(', ')}] short=[${qa.forbiddenShortNames.join(', ')}]` : 'PASS'}`)
console.log(`QA no-手 metaphor: ${qa.forbiddenMetaphor.length ? `FAIL (卡面出現 ${qa.forbiddenMetaphor.length} 個「手」)` : 'PASS'}`)
console.log(`QA opening register calls: ${scorePass ? `PASS (${qa.openingCounts.total} 檔 = 5大中／3中／1失準／2未定)` : `FAIL counts=${JSON.stringify(qa.openingCounts)} scores=${JSON.stringify(qa.renderedScores)}`}`)
console.log(`QA return basis: ${qa.returnBasisErrors.length ? qa.returnBasisErrors.join(' | ') : 'PASS (中美晶 −12.53% 還原 · raw 未洩)'}`)
console.log(`QA colors: ${qa.colorErrors.length ? qa.colorErrors.join(' | ') : 'PASS'}`)
console.log(`QA weekdays: ${qa.weekdayErrors.length ? qa.weekdayErrors.join(' | ') : `PASS (${qa.weekdayMatches.length} stamps)`}`)
console.log(`QA date format: ${qa.unpairedDates.length ? qa.unpairedDates.join(' | ') : 'PASS'}`)

if (
  qa.cardCount !== names.length ||
  qa.sizes.some((size) => size.width !== 1080 || size.height !== 1080) ||
  qa.overflow.length ||
  qa.clipping.length ||
  qa.safeAreaErrors.length ||
  qa.emDash ||
  qa.weekdayErrors.length ||
  qa.unpairedDates.length ||
  qa.missingFullNames.length ||
  qa.forbiddenShortNames.length ||
  qa.forbiddenMetaphor.length ||
  qa.sequenceErrors.length ||
  qa.colorErrors.length ||
  qa.returnBasisErrors.length ||
  !scorePass ||
  Object.values(qa.fonts).some((loaded) => !loaded)
) {
  await browser.close()
  process.exitCode = 1
  throw new Error('EP40 下週族群風向 card QA failed')
}

for (let index = 0; index < names.length; index += 1) {
  await page.evaluate((activeIndex) => {
    document.body.style.padding = '0'
    document.body.style.display = 'block'
    document.body.style.minWidth = '1080px'
    document.querySelectorAll('.card').forEach((card, cardIndex) => {
      card.style.display = cardIndex === activeIndex ? 'block' : 'none'
    })
    window.scrollTo(0, 0)
  }, index)
  await page.screenshot({
    path: join(DIR, names[index]),
    clip: { x: 0, y: 0, width: 1080, height: 1080 },
  })
}
await browser.close()
console.log(`SHOT ${names.length} PNG files`)
