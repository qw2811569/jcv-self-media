import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { playwrightLaunchOptions } from '../../tools/lib/episode-artifacts.mjs'

const dir = path.dirname(fileURLToPath(import.meta.url))
const html = path.join(dir, 'EP56-台積電建廠下一棒.html')
const roles = ['cover', 'evidence', 'realization', 'next-leg']
const browser = await chromium.launch({ headless: true, ...playwrightLaunchOptions(chromium) })
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 1200 }, deviceScaleFactor: 1 })
  await page.goto(`file://${html}`, { waitUntil: 'networkidle' })
  await page.evaluate(async () => {
    await Promise.all([
      document.fonts.load('900 100px "Noto Serif TC"'),
      document.fonts.load('700 42px "Noto Serif TC"'),
      document.fonts.load('500 24px "Noto Sans TC"'),
      document.fonts.load('70px "Gloock"'),
      document.fonts.load('700 20px "PlexMonoB"'),
    ])
    await document.fonts.ready
  })
  for (let i = 0; i < roles.length; i++) {
    const card = page.locator('.card').nth(i)
    const check = await card.evaluate((el) => {
      const box = el.getBoundingClientRect()
      const nodes = [...el.querySelectorAll('.top,.kicker,h1,h2,.sub,.lead,.panel,.band,.foot')]
      const out = nodes.filter((node) => {
        const r = node.getBoundingClientRect()
        return r.left < box.left - 1 || r.right > box.right + 1 || r.top < box.top - 1 || r.bottom > box.bottom + 1 || node.scrollWidth > node.clientWidth + 2 || node.scrollHeight > node.clientHeight + 2
      }).map((node) => {
        const r = node.getBoundingClientRect()
        return `${node.className || node.tagName}:${node.textContent.trim().slice(0, 12)}:${Math.round(r.left-box.left)},${Math.round(r.top-box.top)},${Math.round(r.width)}x${Math.round(r.height)}:scroll${node.scrollWidth}x${node.scrollHeight}:client${node.clientWidth}x${node.clientHeight}`
      })
      return { width: box.width, height: box.height, out }
    })
    if (check.width !== 1080 || check.height !== 1080 || check.out.length) throw new Error(`card ${i+1} overflow: ${JSON.stringify(check)}`)
    const output = path.join(dir, `EP56-台積電建廠下一棒-0${i+1}-${roles[i]}.png`)
    await card.screenshot({ path: output, animations: 'disabled' })
    console.log(`${i+1}/4 ${output}`)
  }
} finally {
  await browser.close()
}
