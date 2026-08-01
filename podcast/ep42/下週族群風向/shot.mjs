import { chromium } from 'playwright'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const DIR = dirname(fileURLToPath(import.meta.url))
const HTML = join(DIR, 'EP42-下週族群風向.html')
const names = [
  'EP42-下週族群風向-01-封面.png',
  'EP42-下週族群風向-02-上週開獎.png',
  'EP42-下週族群風向-03-籌碼矩陣.png',
  'EP42-下週族群風向-04-排行.png',
]
const expectedRoles = ['cover', 'opening', 'matrix', 'quadrants']
const expectedWatermarks = ['風向', '開獎', '籌碼', '表態']
const expectedScores = { big: 2, hit: 3, miss: 2, tbd: 0 }
const expectedTotalCalls = 7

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
  // EP42 窗內七檔皆無除權息（TWSE TWT49U 查證），所以要驗的不是「還原多少」，
  // 而是「有沒有講清楚窗內沒有除權息」＋「有沒有指名基準是哪一支指數」。
  // 沒有除權息的那一週，沉默地印 raw 跟印還原長得一模一樣——差別只在有沒有說。
  if (!openingText.includes('除權息')) {
    returnBasisErrors.push('opening 沒揭露除權息口徑（本集為「窗內七檔皆無除權息」）')
  }
  if (!openingText.includes('加權報酬指數')) {
    returnBasisErrors.push('opening 沒指名基準指數 — 扣「加權報酬指數」與扣價格指數會差一截')
  }
  if (!openingText.includes('開獎窗')) {
    returnBasisErrors.push('opening does not disclose reveal window basis (開獎窗)')
  }
  if (openingText.includes('登記日')) {
    returnBasisErrors.push('register window (登記日) leaked — register calls withdrawn from public scoring')
  }

  // EP42 卡面實際出現的個股全名（禁簡稱）。換集必須換這份清單——
  // 沿用上一集的清單會讓 gate 對本集的簡稱完全失明。
  // 2026-07-31 用戶裁定：判平手就是終局，不掛續案。
  // 所以開獎卡不得再出現 data-carryover 列——掛著的案子本身就是被廢掉的機制。
  const carryRows = [...document.querySelectorAll('[data-role="opening"] [data-carryover]')]
  if (carryRows.length) {
    returnBasisErrors.push(`開獎卡出現 ${carryRows.length} 列續案 — 平手是終局判決，不得掛續案（2026-07-31 裁定）`)
  }

  const requiredFullNames = [
    '中美晶', '環球晶', '緯穎', '緯創', '鴻海', '華南金', '第一金',
    '富邦金', '遠東銀', '東和鋼鐵', '華航', '華碩',
    '旺宏', '華邦電', '台積電', '南亞',
  ]
  const missingFullNames = requiredFullNames.filter((name) => !bodyText.includes(name))
  const forbiddenShortNames = [...bodyText.matchAll(/台積(?!電)/g)].map((match) => match[0])
  // 2026-07-31：第四判定詞由「未定」改「平手」後，裸 /手/ 會把每個「平手」都當成禁用比喻，
  // 整條 gate 變成必紅、然後被忽略。用 lookbehind 排掉判定詞，比喻本身照抓。
  const forbiddenMetaphor = (bodyText.match(/(?<!平)手/g) || [])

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
console.log(`QA opening register calls: ${scorePass ? `PASS (${qa.openingCounts.total} 檔 = 2大中／3中／2失準／0平手)` : `FAIL counts=${JSON.stringify(qa.openingCounts)} scores=${JSON.stringify(qa.renderedScores)}`}`)
console.log(`QA return basis: ${qa.returnBasisErrors.length ? qa.returnBasisErrors.join(' | ') : 'PASS (窗內無除權息已揭露 · 基準指名加權報酬指數)'}`)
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
  throw new Error('EP42 下週族群風向 card QA failed')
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
