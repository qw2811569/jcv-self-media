// render.mjs — EP42 財報開獎系列 · 出 1080 原尺寸 PNG + 240px 縮圖（§H 要求兩種都看）
// 字型必須明確 load 各重量再 fonts.ready，否則 CJK 大字會截到 fallback 黑體（§E）
import { chromium } from 'playwright'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const DIR = dirname(fileURLToPath(import.meta.url))

const JOBS = [
  {
    html: 'EP42-財報開獎-2026-07-30.html',
    prefix: 'EP42-財報開獎',
    names: ['01-封面', '02-財報亮點', '03-加權櫃買'],
  },
  {
    html: 'EP42-外面在算的帳-2026-07-30.html',
    prefix: 'EP42-外面在算的帳',
    names: ['01-封面', '02-利率', '03-利率反應', '04-誰付錢', '05-擔保機制', '06-花錢'],
  },
  {
    html: 'EP42-訊號對帳-2026-07-30.html',
    prefix: 'EP42-訊號對帳',
    names: ['01-封面', '02-日月光投控', '03-欣興', '04-位置'],
  },
]

const launch = async () => {
  for (const opt of [{}, { channel: 'chromium' }, { channel: 'chrome' }]) {
    try { return await chromium.launch(opt) } catch { /* 下一個 */ }
  }
  throw new Error('沒有可用瀏覽器：npx playwright install chromium')
}

const browser = await launch()

for (const job of JOBS) {
  const page = await browser.newPage({ viewport: { width: 1200, height: 1200 }, deviceScaleFactor: 2 })
  await page.goto(`file://${join(DIR, job.html)}`, { waitUntil: 'networkidle' })
  await page.evaluate(async () => {
    await Promise.all([
      document.fonts.load('900 130px "Noto Serif TC"'),
      document.fonts.load('900 48px "Noto Serif TC"'),
      document.fonts.load('700 42px "Noto Serif TC"'),
      document.fonts.load('900 32px "Noto Sans TC"'),
      document.fonts.load('700 18px "Noto Sans TC"'),
      document.fonts.load('500 17px "Noto Sans TC"'),
      document.fonts.load('88px "Gloock"'),
      document.fonts.load('36px "Gloock"'),
      document.fonts.load('700 13px "PlexMonoB"'),
      document.fonts.load('14px "PlexMono"'),
    ])
    await document.fonts.ready
  })
  await page.waitForTimeout(1500)

  const cards = await page.$$('.card')
  if (cards.length !== job.names.length) {
    throw new Error(`${job.html}：卡 ${cards.length} 張，names ${job.names.length} 個，對不上`)
  }
  for (let i = 0; i < cards.length; i++) {
    const out = join(DIR, `${job.prefix}-${job.names[i]}.png`)
    await cards[i].screenshot({ path: out })
    console.log(`✓ ${job.prefix}-${job.names[i]}.png`)
  }
  await page.close()

  // 縮圖：240px 寬，模擬 IG feed 第一眼
  const thumb = await browser.newPage({ viewport: { width: 1200, height: 1200 }, deviceScaleFactor: 240 / 1080 })
  await thumb.goto(`file://${join(DIR, job.html)}`, { waitUntil: 'networkidle' })
  await thumb.evaluate(() => document.fonts.ready)
  await thumb.waitForTimeout(1200)
  const tcards = await thumb.$$('.card')
  for (let i = 0; i < tcards.length; i++) {
    const out = join(DIR, `thumb-${job.prefix}-${job.names[i]}.png`)
    await tcards[i].screenshot({ path: out })
  }
  console.log(`✓ ${job.prefix} 縮圖 ${tcards.length} 張（240px）`)
  await thumb.close()
}

await browser.close()
console.log('\nrender 完成')
