// render.mjs — EP46 目標價系列 · 出 1080 原尺寸 PNG + 240px 縮圖（§H 要求兩種都看）
// 結構沿用 ep42/財報開獎/render.mjs：字型明確 load 各重量再 fonts.ready，
// 色彩節奏 gate（淺→淺→深，深色只准收尾）在截圖前跑。
import { chromium } from 'playwright'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const DIR = dirname(fileURLToPath(import.meta.url))

const assertColorRhythm = async (page, prefix) => {
  const kinds = await page.$$eval('.card', (cards) =>
    cards.map((c) => (c.classList.contains('dark') ? 'dark' : c.classList.contains('cream') ? 'cream' : 'unknown')))
  const bad = []
  if (kinds.includes('unknown')) bad.push(`有卡沒有 cream／dark class：${kinds.join('→')}`)
  const darkAt = kinds.map((k, i) => (k === 'dark' ? i : -1)).filter((i) => i >= 0)
  if (darkAt.length > 1) bad.push(`深色卡有 ${darkAt.length} 張（位置 ${darkAt.map((i) => i + 1).join('、')}），只准收尾那張是深的`)
  if (darkAt.length === 1 && darkAt[0] !== kinds.length - 1) bad.push(`深色卡在第 ${darkAt[0] + 1} 張，不是最後一張`)
  if (bad.length) throw new Error(`${prefix} 色彩節奏 FAIL（§4.1 淺→淺→深）\n- ${bad.join('\n- ')}`)
  console.log(`  色彩節奏 PASS：${kinds.join(' → ')}`)
}

const JOB = {
  html: 'EP46-目標價-2026-08-18.html',
  prefix: 'EP46-目標價',
  names: ['01-封面', '02-國巨', '03-台積電', '04-四件事', '05-準確度', '06-收尾'],
}

const launch = async () => {
  for (const opt of [{}, { channel: 'chromium' }, { channel: 'chrome' }]) {
    try { return await chromium.launch(opt) } catch { /* 下一個 */ }
  }
  throw new Error('沒有可用瀏覽器：npx playwright install chromium')
}

const browser = await launch()

const page = await browser.newPage({ viewport: { width: 1200, height: 1200 }, deviceScaleFactor: 2 })
await page.goto(`file://${join(DIR, JOB.html)}`, { waitUntil: 'networkidle' })
await page.evaluate(async () => {
  await Promise.all([
    document.fonts.load('900 130px "Noto Serif TC"'),
    document.fonts.load('900 48px "Noto Serif TC"'),
    document.fonts.load('700 42px "Noto Serif TC"'),
    document.fonts.load('900 32px "Noto Sans TC"'),
    document.fonts.load('700 18px "Noto Sans TC"'),
    document.fonts.load('500 17px "Noto Sans TC"'),
    document.fonts.load('118px "Gloock"'),
    document.fonts.load('46px "Gloock"'),
    document.fonts.load('700 13px "PlexMonoB"'),
    document.fonts.load('14px "PlexMono"'),
  ])
  await document.fonts.ready
})
await page.waitForTimeout(1500)
await assertColorRhythm(page, JOB.prefix)

const cards = await page.$$('.card')
if (cards.length !== JOB.names.length) {
  throw new Error(`${JOB.html}：卡 ${cards.length} 張，names ${JOB.names.length} 個，對不上`)
}
for (let i = 0; i < cards.length; i++) {
  const out = join(DIR, `${JOB.prefix}-${JOB.names[i]}.png`)
  await cards[i].screenshot({ path: out })
  console.log(`✓ ${JOB.prefix}-${JOB.names[i]}.png`)
}
await page.close()

const thumb = await browser.newPage({ viewport: { width: 1200, height: 1200 }, deviceScaleFactor: 240 / 1080 })
await thumb.goto(`file://${join(DIR, JOB.html)}`, { waitUntil: 'networkidle' })
await thumb.evaluate(() => document.fonts.ready)
await thumb.waitForTimeout(1200)
const tcards = await thumb.$$('.card')
for (let i = 0; i < tcards.length; i++) {
  const out = join(DIR, `thumb-${JOB.prefix}-${JOB.names[i]}.png`)
  await tcards[i].screenshot({ path: out })
}
console.log(`✓ ${JOB.prefix} 縮圖 ${tcards.length} 張（240px）`)
await thumb.close()

await browser.close()
console.log('\nrender 完成')
