import { chromium } from 'playwright'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const DIR = dirname(fileURLToPath(import.meta.url))
const HTML = join(DIR, '新手投資講座-雙海報.html')
const outputNames = [
  '新手投資講座-01-股票還是公司.png',
  '新手投資講座-02-課後一個月練習.png',
]

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1200, height: 1200 }, deviceScaleFactor: 2 })
await page.goto(`file://${HTML}`, { waitUntil: 'networkidle' })
await page.evaluate(async () => {
  await Promise.all([
    document.fonts.load('900 93px "Noto Serif TC"'),
    document.fonts.load('700 31px "Noto Serif TC"'),
    document.fonts.load('900 27px "Noto Sans TC"'),
    document.fonts.load('500 17px "Noto Sans TC"'),
    document.fonts.load('88px "Gloock"'),
    document.fonts.load('700 18px "PlexMonoB"'),
    document.fonts.load('15px "PlexMono"'),
  ])
  await document.fonts.ready
})
await page.waitForTimeout(900)

const qa = await page.evaluate(() => {
  const posters = [...document.querySelectorAll('.poster')]
  const selectors = [
    '.brands', '.event-tag', '.audience', '.hero', '.question-row', '.proof', '.course-route',
    '.practice', '.takeaways', '.product-column', '.dashboard', '.gift-ribbon', '.foot',
  ].join(',')
  const overflow = []
  const clipping = []
  posters.forEach((poster, posterIndex) => {
    const pr = poster.getBoundingClientRect()
    poster.querySelectorAll(selectors).forEach((element) => {
      const r = element.getBoundingClientRect()
      const tolerance = 2
      const out = []
      if (r.left < pr.left - tolerance) out.push(`left ${Math.round(pr.left - r.left)}px`)
      if (r.right > pr.right + tolerance) out.push(`right ${Math.round(r.right - pr.right)}px`)
      if (r.top < pr.top - tolerance) out.push(`top ${Math.round(pr.top - r.top)}px`)
      if (r.bottom > pr.bottom + tolerance) out.push(`bottom ${Math.round(r.bottom - pr.bottom)}px`)
      if (out.length) overflow.push(`poster ${posterIndex + 1} ${element.className}: ${out.join(', ')}`)
    })
  })
  const watermarks = [...document.querySelectorAll('.wm')]
  watermarks.forEach((element) => { element.style.display = 'none' })
  posters.forEach((poster, posterIndex) => {
    if (poster.scrollWidth > poster.clientWidth || poster.scrollHeight > poster.clientHeight) {
      clipping.push(`poster ${posterIndex + 1}: scroll ${poster.scrollWidth}x${poster.scrollHeight}`)
    }
  })
  const text = document.body.innerText
  const roles = posters.map((poster) => poster.dataset.role)
  const logoErrors = posters.flatMap((poster, posterIndex) => {
    const errors = []
    if (!poster.querySelector('.brand-jcv')) errors.push(`poster ${posterIndex + 1}: missing 韭菜之聲 lockup`)
    if (!poster.querySelector('.legend-logo')) errors.push(`poster ${posterIndex + 1}: missing legendflow logo`)
    return errors
  })
  const requiredCopy = ['NT$25K', 'NT$230K', '799', '1 個月使用資格', '股票，還是公司？', '先別急著買。']
  const missingCopy = requiredCopy.filter((copy) => !text.includes(copy))
  return {
    count: posters.length,
    roles,
    sizes: posters.map((poster) => ({ width: poster.clientWidth, height: poster.clientHeight })),
    overflow,
    clipping,
    logoErrors,
    missingCopy,
    emDash: (text.match(/—/g) || []).length,
    fonts: {
      notoSerif: document.fonts.check('900 93px "Noto Serif TC"'),
      notoSans: document.fonts.check('500 17px "Noto Sans TC"'),
      gloock: document.fonts.check('88px "Gloock"'),
      plexMonoB: document.fonts.check('700 18px "PlexMonoB"'),
    },
  }
})

console.log(`FONTS ${JSON.stringify(qa.fonts)}`)
console.log(`QA canvas: ${qa.sizes.map(({ width, height }) => `${width}x${height}`).join(', ')}`)
console.log(`QA roles: ${qa.roles.join(' > ')}`)
console.log(`QA overflow: ${qa.overflow.length ? qa.overflow.join(' | ') : '0'}`)
console.log(`QA clipping: ${qa.clipping.length ? qa.clipping.join(' | ') : '0'}`)
console.log(`QA logos: ${qa.logoErrors.length ? qa.logoErrors.join(' | ') : 'PASS'}`)
console.log(`QA required copy: ${qa.missingCopy.length ? `FAIL missing=[${qa.missingCopy.join(', ')}]` : 'PASS'}`)
console.log(`QA em dash: ${qa.emDash}`)

if (
  qa.count !== 2 ||
  JSON.stringify(qa.roles) !== JSON.stringify(['concept', 'practice']) ||
  qa.sizes.some(({ width, height }) => width !== 1080 || height !== 1080) ||
  qa.overflow.length ||
  qa.clipping.length ||
  qa.logoErrors.length ||
  qa.missingCopy.length ||
  qa.emDash ||
  Object.values(qa.fonts).some((loaded) => !loaded)
) {
  await browser.close()
  process.exitCode = 1
  throw new Error('新手投資講座雙海報 QA failed')
}

const posters = await page.$$('.poster')
for (let index = 0; index < outputNames.length; index += 1) {
  await posters[index].screenshot({ path: join(DIR, outputNames[index]) })
}

await browser.close()
console.log(`SHOT ${outputNames.length} PNG files`)
