import { chromium } from 'playwright'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const DIR = dirname(fileURLToPath(import.meta.url))
const HTML = join(DIR, 'EP44-下週族群風向.html')
const PREFIX = 'EP44-下週族群風向'
const expectedOutputs = ['01-封面', '03-籌碼矩陣', '04-排行']
const expectedNames = ['長榮', '華航', '奇鋐', '聯亞', '百和', '昇陽半導體', '崇越', '智伸科']
const disclosure = '④ 歷史發布 6 筆，其中 4 筆尚未開獎；已開獎 2 筆為 0 中、0 平手、2 失準。'

const browser = await chromium.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
})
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

const qa = await page.evaluate(({ expectedOutputs, expectedNames, disclosure }) => {
  const cards = [...document.querySelectorAll('.card')]
  const overflow = []
  const clipping = []
  const safeAreaErrors = []
  const textSelector = [
    '.top', '.cover-kicker', '.cover-title', '.cover-week', '.cover-sub',
    '.inner-title', '.inner-note', '.register-note', '.quad-list', '.quad',
    '.q-stock', '.q4-disclosure', '.quad-take', '.rank-table', '.rank-note', '.foot',
  ].join(',')

  cards.forEach((card) => {
    const label = card.dataset.output
    const cardRect = card.getBoundingClientRect()
    card.querySelectorAll(textSelector).forEach((element) => {
      const rect = element.getBoundingClientRect()
      const out = []
      const tolerance = 2
      if (rect.left < cardRect.left - tolerance) out.push(`left ${Math.round(cardRect.left - rect.left)}px`)
      if (rect.right > cardRect.right + tolerance) out.push(`right ${Math.round(rect.right - cardRect.right)}px`)
      if (rect.top < cardRect.top - tolerance) out.push(`top ${Math.round(cardRect.top - rect.top)}px`)
      if (rect.bottom > cardRect.bottom + tolerance) out.push(`bottom ${Math.round(rect.bottom - cardRect.bottom)}px`)
      if (out.length) overflow.push(`${label} ${element.className}: ${out.join(', ')}`)
    })
    const topRect = card.querySelector('.top').getBoundingClientRect()
    const footRect = card.querySelector('.foot').getBoundingClientRect()
    const topY = topRect.top - cardRect.top
    const footBottom = footRect.bottom - cardRect.top
    if (topY < 60 || topY > 68) safeAreaErrors.push(`${label} top=${Math.round(topY)}px`)
    if (footBottom > 1018) safeAreaErrors.push(`${label} footer-bottom=${Math.round(footBottom)}px`)
  })

  const watermarks = [...document.querySelectorAll('.wm')]
  const watermarkDisplays = watermarks.map((element) => element.style.display)
  watermarks.forEach((element) => { element.style.display = 'none' })
  cards.forEach((card) => {
    if (card.scrollWidth > card.clientWidth || card.scrollHeight > card.clientHeight) {
      clipping.push(`${card.dataset.output}: scroll ${card.scrollWidth}x${card.scrollHeight}`)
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

  const outputs = cards.map((card) => card.dataset.output)
  const quadrants = [...document.querySelectorAll('[data-role="quadrants"] [data-quadrant]')]
  const quadrantCounts = Object.fromEntries(quadrants.map((quadrant) => [
    quadrant.dataset.quadrant,
    quadrant.querySelectorAll('.q-stock').length,
  ]))
  const q4Text = document.querySelector('[data-quadrant="4"]')?.innerText ?? ''
  const missingNames = expectedNames.filter((name) => !bodyText.includes(name))
  const disclosureCount = [...document.querySelectorAll('.q4-disclosure')]
    .filter((node) => node.textContent.trim() === disclosure).length
  const dateWindows = {
    institutional: bodyText.includes('2026-08-03(Mon)–2026-08-07(Fri)'),
    price: bodyText.includes('2026-07-31(Fri)→2026-08-07(Fri)'),
  }

  const expectedOrange = 'rgb(240, 80, 28)'
  const expectedGrey = 'rgb(140, 132, 120)'
  const colorErrors = []
  document.querySelectorAll('.q-price.up').forEach((element) => {
    if (!element.textContent.trim().startsWith('+')) colorErrors.push(`up sign ${element.textContent.trim()}`)
    if (getComputedStyle(element).color !== expectedOrange) colorErrors.push(`up color ${element.textContent.trim()}`)
  })
  document.querySelectorAll('.q-price.down').forEach((element) => {
    if (!element.textContent.trim().startsWith('−')) colorErrors.push(`down sign ${element.textContent.trim()}`)
    if (getComputedStyle(element).color !== expectedGrey) colorErrors.push(`down color ${element.textContent.trim()}`)
  })

  return {
    cardCount: cards.length,
    sizes: cards.map((card) => ({ width: card.clientWidth, height: card.clientHeight })),
    outputs,
    overflow,
    clipping,
    safeAreaErrors,
    emDash: (bodyText.match(/—/g) || []).length,
    weekdayMatches,
    weekdayErrors,
    unpairedDates,
    missingNames,
    quadrantCount: quadrants.length,
    quadrantCounts,
    q3Text: document.querySelector('[data-quadrant="3"]')?.innerText ?? '',
    q4Text,
    disclosureCount,
    dateWindows,
    colorErrors,
    fonts: {
      notoSerif: document.fonts.check('900 140px "Noto Serif TC"'),
      notoSans: document.fonts.check('500 18px "Noto Sans TC"'),
      gloock: document.fonts.check('48px "Gloock"'),
      plexMonoB: document.fonts.check('700 20px "PlexMonoB"'),
    },
  }
}, { expectedOutputs, expectedNames, disclosure })

const outputPass = JSON.stringify(qa.outputs) === JSON.stringify(expectedOutputs)
const quadrantPass = qa.quadrantCount === 4 &&
  ['1', '2', '3', '4'].every((key) => qa.quadrantCounts[key] === 2)
const requiredTextPass = qa.q3Text.includes('百和') && qa.q3Text.includes('昇陽半導體') &&
  qa.q4Text.includes('崇越') && qa.q4Text.includes('智伸科') && qa.q4Text.includes(disclosure)
const windowsPass = Object.values(qa.dateWindows).every(Boolean)

console.log(`FONTS ${JSON.stringify(qa.fonts)}`)
console.log(`QA canvas: ${qa.sizes.map((size) => `${size.width}x${size.height}`).join(', ')}`)
console.log(`QA outputs: ${outputPass ? qa.outputs.join(', ') : `FAIL ${qa.outputs.join(', ')}`}`)
console.log(`QA overflow: ${qa.overflow.length ? qa.overflow.join(' | ') : '0'}`)
console.log(`QA clipping: ${qa.clipping.length ? qa.clipping.join(' | ') : '0'}`)
console.log(`QA safe area: ${qa.safeAreaErrors.length ? qa.safeAreaErrors.join(' | ') : 'PASS (top 64px；footer ≤ 1018px)'}`)
console.log(`QA quadrants: ${quadrantPass ? 'PASS (4 格，各 2 檔)' : `FAIL count=${qa.quadrantCount} stocks=${JSON.stringify(qa.quadrantCounts)}`}`)
console.log(`QA ③④ content: ${requiredTextPass ? 'PASS' : 'FAIL'}`)
console.log(`QA ④ disclosure: ${qa.disclosureCount === 1 ? 'PASS (exact copy, once)' : `FAIL count=${qa.disclosureCount}`}`)
console.log(`QA source windows: ${windowsPass ? 'PASS' : `FAIL ${JSON.stringify(qa.dateWindows)}`}`)
console.log(`QA full names: ${qa.missingNames.length ? `FAIL [${qa.missingNames.join(', ')}]` : 'PASS'}`)
console.log(`QA weekdays: ${qa.weekdayErrors.length ? qa.weekdayErrors.join(' | ') : `PASS (${qa.weekdayMatches.length} stamps)`}`)
console.log(`QA date format: ${qa.unpairedDates.length ? qa.unpairedDates.join(' | ') : 'PASS'}`)
console.log(`QA em dash: ${qa.emDash}`)
console.log(`QA colors: ${qa.colorErrors.length ? qa.colorErrors.join(' | ') : 'PASS'}`)

if (
  qa.cardCount !== expectedOutputs.length ||
  qa.sizes.some((size) => size.width !== 1080 || size.height !== 1080) ||
  !outputPass ||
  qa.overflow.length ||
  qa.clipping.length ||
  qa.safeAreaErrors.length ||
  !quadrantPass ||
  !requiredTextPass ||
  qa.disclosureCount !== 1 ||
  !windowsPass ||
  qa.missingNames.length ||
  qa.weekdayErrors.length ||
  qa.unpairedDates.length ||
  qa.emDash ||
  qa.colorErrors.length ||
  Object.values(qa.fonts).some((loaded) => !loaded)
) {
  await browser.close()
  process.exitCode = 1
  throw new Error('EP44 下週族群風向 card QA failed')
}

for (const output of expectedOutputs) {
  await page.evaluate((activeOutput) => {
    document.body.style.padding = '0'
    document.body.style.display = 'block'
    document.body.style.minWidth = '1080px'
    document.querySelectorAll('.card').forEach((card) => {
      card.style.display = card.dataset.output === activeOutput ? 'block' : 'none'
    })
    window.scrollTo(0, 0)
  }, output)
  await page.screenshot({
    path: join(DIR, `${PREFIX}-${output}.png`),
    clip: { x: 0, y: 0, width: 1080, height: 1080 },
  })
}

await browser.close()
console.log(`SHOT ${expectedOutputs.length} PNG files · deviceScaleFactor=2 → 2160x2160`)
