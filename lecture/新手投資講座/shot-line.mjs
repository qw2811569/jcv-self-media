import { chromium } from 'playwright'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const DIR = dirname(fileURLToPath(import.meta.url))
const HTML = join(DIR, 'LINE講座海報-直式.html')
const PHOTO = join(DIR, 'assets', 'speaker-stage-v1.png')
const ART = join(DIR, 'assets', 'voice-art-bg-v1.png')
const outputs = ['LINE講座海報-01-主宣傳.png', 'LINE講座海報-02-課程資訊.png']

if (!existsSync(PHOTO)) throw new Error(`Missing generated speaker photo: ${PHOTO}`)
if (!existsSync(ART)) throw new Error(`Missing voice artwork background: ${ART}`)

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1200, height: 1500 }, deviceScaleFactor: 2 })
await page.goto(`file://${HTML}`, { waitUntil: 'networkidle' })
await page.evaluate(async () => {
  await Promise.all([
    document.fonts.load('900 82px "Noto Serif TC"'),
    document.fonts.load('700 29px "Noto Serif TC"'),
    document.fonts.load('900 24px "Noto Sans TC"'),
    document.fonts.load('500 18px "Noto Sans TC"'),
    document.fonts.load('55px "Gloock"'),
    document.fonts.load('700 19px "PlexMonoB"'),
  ])
  await document.fonts.ready
})
await page.waitForTimeout(700)

const qa = await page.evaluate(() => {
  const posters = [...document.querySelectorAll('.poster')]
  const overflow = []
  const selectors = '.brandbar,.copy-panel,.eyebrow,.audience,h1,.sub,.speaker-proof,.speaker-name,.offer,.event-info,.content,.qa-list,.detail-bottom,.foot'
  posters.forEach((poster, index) => {
    const pr = poster.getBoundingClientRect()
    poster.querySelectorAll(selectors).forEach((el) => {
      const r = el.getBoundingClientRect(); const out = []; const t = 2
      if (r.left < pr.left - t) out.push('left')
      if (r.right > pr.right + t) out.push('right')
      if (r.top < pr.top - t) out.push('top')
      if (r.bottom > pr.bottom + t) out.push('bottom')
      if (out.length) overflow.push(`poster ${index + 1} ${el.className || el.tagName}: ${out.join(',')}`)
    })
  })
  const text = document.body.innerText
  const required = ['股票到底', 'NT$25K', 'NT$230K', 'NT$799', '1 個月使用資格', '股價到底是誰定的？']
  return {
    count: posters.length,
    sizes: posters.map((p) => `${p.clientWidth}x${p.clientHeight}`),
    overflow,
    requiredMissing: required.filter((s) => !text.includes(s)),
    emDash: (text.match(/—/g) || []).length,
    photoReady: posters.every((p) => getComputedStyle(p.querySelector('.photo,.art-bg')).backgroundImage !== 'none'),
    logos: posters.every((p) => p.querySelector('.brand-jcv') && p.querySelector('.brandbar img')),
  }
})

console.log(`QA canvas: ${qa.sizes.join(', ')}`)
console.log(`QA overflow: ${qa.overflow.length ? qa.overflow.join(' | ') : '0'}`)
console.log(`QA required copy: ${qa.requiredMissing.length ? qa.requiredMissing.join(', ') : 'PASS'}`)
console.log(`QA photo: ${qa.photoReady ? 'PASS' : 'FAIL'}`)
console.log(`QA logos: ${qa.logos ? 'PASS' : 'FAIL'}`)
console.log(`QA em dash: ${qa.emDash}`)
if (qa.count !== 2 || qa.sizes.some((size) => size !== '1080x1440') || qa.overflow.length || qa.requiredMissing.length || qa.emDash || !qa.photoReady || !qa.logos) {
  await browser.close()
  throw new Error('LINE poster QA failed')
}

const posters = await page.$$('.poster')
for (let i = 0; i < outputs.length; i += 1) await posters[i].screenshot({ path: join(DIR, outputs[i]) })
await browser.close()
console.log(`SHOT ${outputs.length} PNG files`)
