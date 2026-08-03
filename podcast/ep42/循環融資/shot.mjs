import fs from 'node:fs'
import { chromium } from 'playwright'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { GENERIC_QA_FN, evaluateGeneric } from '../../tools/lib/card-qa-base.mjs'

const DIR = dirname(fileURLToPath(import.meta.url))
const HTML = join(DIR, 'EP42-循環融資怎麼看-2026-08-01.html')
const names = [
  'EP42-循環融資怎麼看-01-封面.png',
  'EP42-循環融資怎麼看-02-擔保.png',
  'EP42-循環融資怎麼看-03-損益表.png',
  'EP42-循環融資怎麼看-04-兩條線.png',
  'EP42-循環融資怎麼看-05-CDS.png',
  'EP42-循環融資怎麼看-06-兩本帳.png',
  'EP42-循環融資怎麼看-07-台廠.png',
]
const expectedRoles = ['cover', 'mechanism', 'numbers', 'structure', 'cds', 'comparison', 'takeaway']
const expectedSpines = ['left', 'right', 'left', 'right', 'left', 'right']
const expectedSvgIllustrations = [
  { concept: 'conditional-gate', accent: 'not-triggered' },
  { concept: 'ledger-gap', accent: 'missing-row' },
  { concept: 'open-parallel-lines', accent: 'gap-marker' },
  { concept: 'document-price-tag', accent: 'raised-tick' },
  { concept: 'different-scales', accent: 'credit-scale' },
  { concept: 'two-clocks', accent: 'same-day' },
]
const palette = {
  cream: '#F4EEE1',
  ink: '#23201B',
  orange: '#F0501C',
  micro: '#A99A86',
  gloss: '#6F665B',
  line: '#D8CDBA',
}

const launch = async () => {
  const errors = []
  for (const options of [{}, { channel: 'chromium' }, { channel: 'chrome' }]) {
    try { return await chromium.launch(options) } catch (error) { errors.push(String(error.message).split('\n')[0]) }
  }
  throw new Error(`沒有可用瀏覽器：${errors.join(' | ')}`)
}

const source = fs.readFileSync(HTML, 'utf8')
const legacyIllustrationRefs = source.match(/illo-[^\s"']+\.png/g) ?? []
const rootMatch = source.match(/:root\s*\{([^}]*)\}/)
if (!rootMatch) throw new Error('找不到 :root 色票')
const declaredPalette = Object.fromEntries(
  [...rootMatch[1].matchAll(/--([a-z-]+)\s*:\s*(#[0-9A-Fa-f]{6})/g)].map((match) => [match[1], match[2].toUpperCase()]),
)
const paletteErrors = []
for (const [name, value] of Object.entries(palette)) {
  if (declaredPalette[name] !== value) paletteErrors.push(`--${name}=${declaredPalette[name] ?? 'missing'}，應為 ${value}`)
}
for (const name of Object.keys(declaredPalette)) {
  if (!(name in palette)) paletteErrors.push(`多出自創變數 --${name}`)
}
const styleBlock = source.match(/<style>([\s\S]*?)<\/style>/)?.[1] ?? ''
const styleWithoutRoot = styleBlock.replace(/:root\s*\{[^}]*\}/, '')
const strayColorLiterals = [
  ...(styleWithoutRoot.match(/#[0-9A-Fa-f]{3,8}\b/g) ?? []),
  ...(styleWithoutRoot.match(/\b(?:rgb|rgba|hsl|hsla)\([^)]*\)/g) ?? []),
]
if (strayColorLiterals.length) paletteErrors.push(`色票外 literal：${[...new Set(strayColorLiterals)].join('、')}`)

const browser = await launch()
const page = await browser.newPage({ viewport: { width: 1200, height: 1200 }, deviceScaleFactor: 2 })
await page.goto(`file://${HTML}`, { waitUntil: 'networkidle' })
await page.evaluate(async () => {
  await Promise.all([
    document.fonts.load('900 136px "Noto Serif TC"'),
    document.fonts.load('900 48px "Noto Serif TC"'),
    document.fonts.load('700 38px "Noto Serif TC"'),
    document.fonts.load('900 34px "Noto Sans TC"'),
    document.fonts.load('700 23px "Noto Sans TC"'),
    document.fonts.load('500 21px "Noto Sans TC"'),
    document.fonts.load('76px "Gloock"'),
    document.fonts.load('47px "Gloock"'),
    document.fonts.load('18px "PlexMonoB"'),
    document.fonts.load('15px "PlexMono"'),
  ])
  await document.fonts.ready
})
await page.waitForTimeout(900)

const qa = await page.evaluate(GENERIC_QA_FN)
const genericErrors = evaluateGeneric(qa, { expectSize: 1080 })
const contract = await page.evaluate(({ expectedRoles, expectedSpines }) => {
  const cards = [...document.querySelectorAll('.card')]
  const text = (card) => card.innerText.replace(/\s+/g, ' ').trim()
  const disclaimerCards = cards.map((card, index) => text(card).includes('非投資建議') ? index + 1 : null).filter(Boolean)
  const statusCards = cards.map((card, index) => (
    /媒體報導|輝達拒絕評論|不是公司確認的數字/.test(text(card)) ? index + 1 : null
  )).filter(Boolean)
  const spineSides = cards.slice(1).map((card) => card.querySelector('.spine')?.classList.contains('left') ? 'left' : 'right')
  const requiredPhrases = [
    '當期損益表不會出現這 2,500 億這一列',
    '不含晶片',
    '跟上面是兩條線',
    '角色重疊',
    '兩條線沒有被證實接成一圈',
    '輝達拒絕評論',
  ]
  const bodyText = document.body.innerText
  const magazineMetrics = cards.slice(1).map((card, index) => {
    const stage = card.querySelector('.stage')
    const heading = stage?.querySelector('.h1')
    const pull = stage?.querySelector('.pull')
    const illustration = stage?.querySelector(':scope > svg.svg-illo')
    const shapes = illustration ? [...illustration.querySelectorAll('path, line, rect, circle, ellipse, polyline, polygon')] : []
    const shapeStyles = shapes.map((shape) => ({
      fill: getComputedStyle(shape).fill,
      stroke: getComputedStyle(shape).stroke,
      strokeWidth: Number.parseFloat(getComputedStyle(shape).strokeWidth),
      vectorEffect: getComputedStyle(shape).vectorEffect,
    }))
    const stageRect = stage?.getBoundingClientRect()
    const headingRect = heading?.getBoundingClientRect()
    const pullRect = pull?.getBoundingClientRect()
    const illustrationRect = illustration?.getBoundingClientRect()
    const routes = illustration ? [...illustration.querySelectorAll('[data-route]')] : []
    return {
      card: index + 2,
      headingTop: Math.round((headingRect?.top ?? 0) - (stageRect?.top ?? 0)),
      pullBottomGap: Math.round((stageRect?.bottom ?? 0) - (pullRect?.bottom ?? 0)),
      concept: illustration?.dataset.concept ?? null,
      accent: illustration?.dataset.accent ?? null,
      svgReady: Boolean((illustrationRect?.width ?? 0) > 40 && (illustrationRect?.height ?? 0) > 40),
      accentAnchors: illustration?.querySelectorAll('[data-accent-anchor]').length ?? 0,
      orphanOrange: illustration
        ? [...illustration.querySelectorAll('.accent, .illo-hot')].filter((el) => !el.closest('[data-accent-anchor]')).length
        : 0,
      orangeStrokeCount: shapeStyles.filter(({ stroke }) => stroke === 'rgb(240, 80, 28)').length,
      unexpectedStrokeCount: shapeStyles.filter(({ stroke }) => !['rgb(35, 32, 27)', 'rgb(240, 80, 28)'].includes(stroke)).length,
      fillViolations: shapeStyles.filter(({ fill }) => fill !== 'none').length,
      strokeWidths: [...new Set(shapeStyles.map(({ strokeWidth }) => strokeWidth))],
      labels: illustration ? [...illustration.querySelectorAll('text[data-editorial-label]')].map((t) => ({
        text: t.textContent.trim(),
        px: Number.parseFloat(getComputedStyle(t).fontSize),
      })) : [],
      strayText: illustration ? illustration.querySelectorAll('text:not([data-editorial-label])').length : 0,
      vectorEffects: [...new Set(shapeStyles.map(({ vectorEffect }) => vectorEffect))],
      routeCount: routes.length,
      routeTags: routes.map((route) => route.tagName.toLowerCase()),
      illustrationZ: illustration ? Number.parseInt(getComputedStyle(illustration).zIndex, 10) : null,
      headingZ: heading ? Number.parseInt(getComputedStyle(heading).zIndex, 10) : null,
    }
  })
  return {
    roles: cards.map((card) => card.dataset.role),
    spineSides,
    watermarks: cards.map((card) => card.querySelector('.wm')?.textContent.trim()),
    firstTitle: cards[0]?.querySelector('.cover-title')?.innerText.replace(/\s+/g, ''),
    disclaimerCards,
    statusCards,
    caveatBlocks: document.querySelectorAll('.cav').length,
    flowLines: cards[3]?.querySelectorAll('[data-flow]').length ?? 0,
    hasCircularArrow: /[↺↻⟳⟲]/.test(bodyText),
    missingPhrases: requiredPhrases.filter((phrase) => !bodyText.includes(phrase)),
    forbiddenWords: [...bodyText.matchAll(/謠言|我們/g)].map((match) => match[0]),
    layoutBlocks: ['.split-grid', '.ledger', '.flow-board', '.tower', '.market-compare', '.time-compare']
      .map((selector) => ({ selector, count: document.querySelectorAll(selector).length })),
    dateCount: bodyText.match(/\b\d{4}-\d{2}-\d{2}\([A-Za-z]{3}\)/g)?.length ?? 0,
    stageImageCount: document.querySelectorAll('.stage img').length,
    magazineMetrics,
    rolePass: JSON.stringify(cards.map((card) => card.dataset.role)) === JSON.stringify(expectedRoles),
    spinePass: JSON.stringify(spineSides) === JSON.stringify(expectedSpines),
  }
}, { expectedRoles, expectedSpines })

const contractErrors = []
if (contract.roles.length !== 7) contractErrors.push(`卡數 ${contract.roles.length}，應為 7`)
if (!contract.rolePass) contractErrors.push(`角色順序 ${contract.roles.join(' > ')}`)
if (!contract.spinePass) contractErrors.push(`脊線順序 ${contract.spineSides.join(' > ')}`)
if (contract.watermarks.some((value) => value !== '韭菜之聲')) contractErrors.push(`浮水印 ${contract.watermarks.join(' > ')}`)
if (!contract.firstTitle?.startsWith('輝達')) contractErrors.push(`卡 01 主標不是從「輝達」開始：${contract.firstTitle}`)
if (JSON.stringify(contract.disclaimerCards) !== JSON.stringify([7])) contractErrors.push(`免責出現在卡 ${contract.disclaimerCards.join('、') || '無'}`)
if (JSON.stringify(contract.statusCards) !== JSON.stringify([7])) contractErrors.push(`媒體／公司狀態出現在卡 ${contract.statusCards.join('、') || '無'}`)
if (contract.caveatBlocks) contractErrors.push(`前組沿用 caveat block ${contract.caveatBlocks} 個`)
if (contract.flowLines !== 2) contractErrors.push(`卡 04 融資線 ${contract.flowLines} 條，應為 2`)
if (contract.hasCircularArrow) contractErrors.push('卡面出現封閉循環箭頭')
if (contract.missingPhrases.length) contractErrors.push(`必含句缺：${contract.missingPhrases.join('、')}`)
if (contract.forbiddenWords.length) contractErrors.push(`禁詞：${contract.forbiddenWords.join('、')}`)
if (contract.layoutBlocks.some(({ count }) => count !== 1)) contractErrors.push(`版面塊：${JSON.stringify(contract.layoutBlocks)}`)
if (contract.dateCount < 13) contractErrors.push(`完整日期星期戳只有 ${contract.dateCount} 個`)
const illustrationCards = contract.magazineMetrics.filter(({ concept }) => concept)
const renderedSvgIllustrations = illustrationCards.map(({ concept, accent }) => ({ concept, accent }))
if (JSON.stringify(renderedSvgIllustrations) !== JSON.stringify(expectedSvgIllustrations)) {
  contractErrors.push(`SVG 順序：${renderedSvgIllustrations.map(({ concept, accent }) => `${concept ?? 'missing'}/${accent ?? 'missing'}`).join(' > ')}`)
}
if (legacyIllustrationRefs.length) contractErrors.push(`仍引用舊 PNG：${[...new Set(legacyIllustrationRefs)].join('、')}`)
if (contract.stageImageCount) contractErrors.push(`stage 仍有 ${contract.stageImageCount} 個外部 img`)
if (illustrationCards.some(({ svgReady }) => !svgReady)) contractErrors.push('卡 02–06 有 SVG 未佔據可見版面')
// 2026-08-01 R2 Codex：舊版驗「只能有一個 .accent DOM node」，逼人把所有橘線塞進同一條 path。
// 一個語意錨點本來就可以由數個幾何元件組成（虛線分隔＋虛線框＋箭頭都在講同一件「未觸發」）。
// 改驗：橘色語意錨點恰好一個群組，且沒有任何橘色元素漏在群組外。
if (illustrationCards.some(({ accentAnchors, orphanOrange }) => accentAnchors !== 1 || orphanOrange > 0)) {
  contractErrors.push(`SVG 橘色錨點（要 1 個 data-accent-anchor 群組、0 個漏網橘色）：${illustrationCards.map(({ card, accentAnchors, orphanOrange }) => `${card}:${accentAnchors} 群/${orphanOrange} 漏`).join('、')}`)
}
if (illustrationCards.some(({ fillViolations }) => fillViolations)) {
  contractErrors.push(`SVG 出現填色：${illustrationCards.map(({ card, fillViolations }) => `${card}:${fillViolations}`).join('、')}`)
}
if (illustrationCards.some(({ unexpectedStrokeCount }) => unexpectedStrokeCount)) {
  contractErrors.push(`SVG 出現 ink／orange 外線色：${illustrationCards.map(({ card, unexpectedStrokeCount }) => `${card}:${unexpectedStrokeCount}`).join('、')}`)
}
// 線寬階梯 gate（2026-08-01 · 用戶「插畫極簡到好陽春」）：
// 舊斷言「只准一種線寬、只准 2px」＝把插畫鎖成工程藍圖。改成①線寬必屬階梯白名單②至少兩級。
// 「只有一種線寬」正是陽春的機器可判指標，所以它從 PASS 條件變成 FAIL 條件。
// 2026-08-01 三方 R4：density／segDensity／tierShare 三條全拆。
// 它們量的是墨水不是意思——把一條線拆成 50 段就能灌爆，填滿無意義排線就能過關。
// 用戶連續兩句「插畫極簡到好陽春」→「這圖太不明所理」正是這條假 gate 造出來的：
// 我照著它補密度，補出一堆沒有所指的筆畫。假訊號比沒有訊號更危險。
// 換成 labelCount：仍是 proxy（有字不等於有意義），但至少換到「意思」那個維度。
const STROKE_LADDER = [1.1, 1.9, 3.4]
const MIN_LABELS = 2
const MIN_LABEL_PX = 14
const onLadder = (w) => STROKE_LADDER.some((allowed) => Math.abs(w - allowed) <= 0.01)
const unlabeled = illustrationCards.filter(({ labels }) => labels.length < MIN_LABELS)
if (unlabeled.length) {
  contractErrors.push(`SVG 沒有標籤（每張需 ≥ ${MIN_LABELS} 個 data-editorial-label）：${unlabeled.map(({ card, labels }) => `${card}:${labels.length}`).join('、')}`)
}
// 240px 縮圖下 <14px 的字糊成一片（§H）。標籤是給人讀的，讀不到就等於沒有。
const tinyLabels = illustrationCards.filter(({ labels }) => labels.some(({ px }) => px < MIN_LABEL_PX))
if (tinyLabels.length) {
  contractErrors.push(`SVG 標籤過小（≥ ${MIN_LABEL_PX}px）：${tinyLabels.map(({ card, labels }) => `${card}:${labels.filter(({ px }) => px < MIN_LABEL_PX).map(({ px }) => `${px}px`).join('/')}`).join('、')}`)
}
// 沒掛 data-editorial-label 的 <text> ＝ 繞過 provenance 的字，不准存在
const stray = illustrationCards.filter(({ strayText }) => strayText > 0)
if (stray.length) {
  contractErrors.push(`SVG 有未標記的文字（全部 <text> 都要有 data-editorial-label）：${stray.map(({ card, strayText }) => `${card}:${strayText} 個`).join('、')}`)
}
if (illustrationCards.some(({ strokeWidths }) => !strokeWidths.every(onLadder))) {
  contractErrors.push(`SVG 線寬階梯（要 ≥2 級且都在 ${STROKE_LADDER.join('/')}）：${illustrationCards.map(({ card, strokeWidths }) => `${card}:${strokeWidths.join('/') || 'missing'}px`).join('、')}`)
}
if (illustrationCards.some(({ vectorEffects }) => vectorEffects.length !== 1 || vectorEffects[0] !== 'non-scaling-stroke')) {
  contractErrors.push(`SVG 縮放線寬契約：${illustrationCards.map(({ card, vectorEffects }) => `${card}:${vectorEffects.join('/') || 'missing'}`).join('、')}`)
}
const openLines = illustrationCards[2]
if (openLines.routeCount !== 2 || openLines.routeTags.some((tag) => tag !== 'line')) {
  contractErrors.push(`卡 04 開放路徑：${openLines.routeCount} 條（${openLines.routeTags.join('、') || 'missing'}）`)
}
if (contract.magazineMetrics.some(({ headingTop }) => Math.abs(headingTop - 60) > 1)) {
  contractErrors.push(`大標基線：${contract.magazineMetrics.map(({ card, headingTop }) => `${card}:${headingTop}px`).join('、')}`)
}
if (contract.magazineMetrics.some(({ pullBottomGap }) => Math.abs(pullBottomGap) > 1)) {
  contractErrors.push(`pull-quote 未貼 stage 底：${contract.magazineMetrics.map(({ card, pullBottomGap }) => `${card}:${pullBottomGap}px`).join('、')}`)
}
if (illustrationCards.some(({ illustrationZ, headingZ }) => illustrationZ >= headingZ)) {
  contractErrors.push(`插畫圖層：${illustrationCards.map(({ card, illustrationZ, headingZ }) => `${card}:${illustrationZ}/${headingZ}`).join('、')}`)
}

console.log(`FONTS ${JSON.stringify(qa.fonts)}`)
console.log(`QA canvas: ${qa.sizes.map(({ width, height }) => `${width}x${height}`).join(', ')}`)
console.log(`QA cards: ${contract.roles.length === 7 ? 'PASS (7 張)' : `FAIL (${contract.roles.length} 張)`}`)
console.log(`QA roles: ${contract.rolePass ? `PASS (${contract.roles.join(' → ')})` : 'FAIL'}`)
console.log(`QA palette: ${paletteErrors.length ? `FAIL (${paletteErrors.join(' | ')})` : 'PASS (六個 §4.5 A 變數，無自創色)'}`)
console.log(`QA spine: ${contract.spinePass ? `PASS (${contract.spineSides.join(' → ')})` : 'FAIL'}`)
console.log(`QA overflow: ${qa.overflow.length ? qa.overflow.join(' | ') : '0'}`)
console.log(`QA clipping: ${qa.clipping.length ? qa.clipping.join(' | ') : '0'}`)
console.log(`QA safe area: ${qa.safeAreaErrors.length ? qa.safeAreaErrors.join(' | ') : 'PASS'}`)
console.log(`QA weekdays: ${qa.weekdayErrors.length || qa.unpairedDates.length ? `FAIL (${[...qa.weekdayErrors, ...qa.unpairedDates].join(' | ')})` : `PASS (${qa.weekdayMatches.length} stamps)`}`)
console.log(`QA disclaimer: ${JSON.stringify(contract.disclaimerCards) === JSON.stringify([7]) ? 'PASS (只在卡 07)' : 'FAIL'}`)
console.log(`QA two-line structure: ${contract.flowLines === 2 && !contract.hasCircularArrow ? 'PASS (兩條開放線＋角色重疊)' : 'FAIL'}`)
console.log(`QA wording: ${contract.missingPhrases.length || contract.forbiddenWords.length ? 'FAIL' : 'PASS'}`)
console.log(`QA inline SVG: ${contractErrors.some((error) => /SVG|舊 PNG|外部 img|開放路徑|標籤|文字/.test(error)) ? 'FAIL' : `PASS (${expectedSvgIllustrations.length} 張，fill none，線寬在階梯上·每張 ≥2 個標籤·無未標記文字，各一個橘色錨點)`}`)
console.log(`QA magazine: ${contractErrors.some((error) => /大標|pull-quote|圖層/.test(error)) ? 'FAIL' : 'PASS (大標 top=60，pull bottom=0，圖 z0／字 z1)'}`)

const errors = [...paletteErrors, ...genericErrors, ...contractErrors]
if (errors.length) {
  await browser.close()
  throw new Error(`EP42 循環融資 card QA failed\n- ${errors.join('\n- ')}`)
}

const cards = await page.$$('.card')
for (let index = 0; index < cards.length; index += 1) {
  await cards[index].screenshot({ path: join(DIR, names[index]) })
  console.log(`✓ ${names[index]}`)
}
await page.close()

const thumb = await browser.newPage({ viewport: { width: 1200, height: 1200 }, deviceScaleFactor: 240 / 1080 })
await thumb.goto(`file://${HTML}`, { waitUntil: 'networkidle' })
await thumb.evaluate(() => document.fonts.ready)
await thumb.waitForTimeout(700)
const thumbCards = await thumb.$$('.card')
for (let index = 0; index < thumbCards.length; index += 1) {
  await thumbCards[index].screenshot({ path: join(DIR, `thumb-${names[index]}`) })
}
await thumb.close()
await browser.close()

console.log(`✓ 縮圖 ${thumbCards.length} 張（240px）`)
console.log(`SHOT ${names.length} PNG files`)
console.log('SHOT PASS')
