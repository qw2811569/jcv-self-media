import { chromium } from 'playwright'
import { existsSync } from 'node:fs'
import { mkdir, copyFile, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { homedir } from 'node:os'

const root = dirname(fileURLToPath(import.meta.url))
const args = process.argv.slice(2)
const choice = args.includes('--set') ? args[args.indexOf('--set') + 1] : 'all'
const output = args.includes('--output-dir') ? resolve(args[args.indexOf('--output-dir') + 1]) : root
if (!['all', 'square', 'line', 'pdf', 'edm'].includes(choice)) throw Error('Unknown material set')
await mkdir(output, { recursive: true })
const fallback = join(homedir(), 'Library/Caches/ms-playwright/chromium_headless_shell-1217/chrome-headless-shell-mac-arm64/chrome-headless-shell')
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || (existsSync(chromium.executablePath()) ? undefined : fallback)
const browser = await chromium.launch({ executablePath })
const evidence = []
const expectedForm = 'https://docs.google.com/forms/d/e/1FAIpQLScFgAnpEEtazxjWVBpV85ykm35i9_ByEfmRcokYYgbqyLoeAQ/viewform?usp=dialog'
try {
  for (const set of [
    { key: 'square', html: '新手投資講座-雙海報.html', height: 1080, names: ['新手投資講座-01-股票還是公司.png', '新手投資講座-02-課後一個月練習.png'] },
    { key: 'line', html: 'LINE講座海報-直式.html', height: 1440, names: ['LINE講座海報-01-主宣傳.png', 'LINE講座海報-02-課程資訊.png'] },
  ]) {
    if (choice !== 'all' && choice !== set.key) continue
    const page = await browser.newPage({ viewport: { width: 1200, height: 1600 }, deviceScaleFactor: 2 })
    await page.goto(pathToFileURL(join(root, set.html)).href, { waitUntil: 'networkidle' })
    await page.evaluate(() => document.fonts.ready)
    const rows = await page.locator('.poster').evaluateAll((posters) => posters.map((poster) => {
      const rect = poster.getBoundingClientRect()
      const outside = [...poster.querySelectorAll('h1,h2,p,.event-block,.schedule,.signup-qr,.directions,.growth-story')].filter(el => {
        const r = el.getBoundingClientRect()
        return r.left < rect.left - 1 || r.right > rect.right + 1 || r.top < rect.top - 1 || r.bottom > rect.bottom + 1
      }).map(el => el.className || el.tagName)
      return { text: poster.innerText, width: poster.clientWidth, height: poster.clientHeight, outside,
        brokenImages: [...poster.querySelectorAll('img')].filter(img => !img.complete || !img.naturalWidth).map(img => img.src),
        formLink: poster.querySelector('.signup-qr')?.href }
    }))
    if (rows.length !== 2) throw Error(`${set.html}: expected 2 posters`)
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i]
      const required = ['2026/9/20（日）14:00–16:30', '14:00–15:35', '15:35–16:30', '駁二２號共創基地 Ｄ教室', '必信街 105 號', '150 分鐘', '95 分鐘', '含兩次休息', '55 分鐘', '理財好望角', 'maps.app.goo.gl/Bwo4sAcTm2YFM8HJ9', '漲缺轉財', '籌碼', '三把尺']
      if (i === 0) required.push('投資規模達起點 9.2 倍', '累積投報率 +820%')
      const missing = required.filter(t => !row.text.includes(t))
      if (row.width !== 1080 || row.height !== set.height || row.outside.length || row.brokenImages.length || missing.length || row.formLink !== expectedForm || /請見主辦|非投資報酬率|NT\$25|NT\$230|股價到底是誰/.test(row.text)) throw Error(JSON.stringify({ name: set.names[i], ...row, missing }))
      await page.locator('.poster').nth(i).screenshot({ path: join(output, set.names[i]) })
      evidence.push({ file: set.names[i], ...row })
    }
    await page.close()
  }
  if (choice === 'all' || choice === 'pdf') {
    const page = await browser.newPage()
    await page.goto(pathToFileURL(join(root, '新手投資講座-招生簡章-PDF版.html')).href, { waitUntil: 'networkidle' })
    await page.evaluate(() => document.fonts.ready)
    const text = await page.locator('body').innerText()
    for (const required of ['市場遊戲', 'AI 需求', '台灣產業分工', '九月底至十二月', '漲缺轉財', '籌碼', '三把尺', '理財好望角', '14:00–15:35', '15:35–16:30']) if (!text.includes(required)) throw Error(`PDF missing ${required}`)
    if (/哪一筆錢能拿來投資|先留好生活費|14:00–15:30|15:30–16:30|講座\s*90|分桌\s*60/.test(text)) throw Error('PDF contains old curriculum')
    const file = join(output, '新手投資講座-招生簡章-2026-09-20.pdf')
    await page.pdf({ path: file, printBackground: true, preferCSSPageSize: true })
    await copyFile(file, join(output, '新手投資講座-招生簡章-150分鐘-2026-09-14.pdf'))
    evidence.push({ file, text })
    await page.close()
  }
  if (choice === 'all' || choice === 'edm') {
    const page = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 })
    await page.goto(pathToFileURL(join(root, 'edm/台股下半年波段實戰分享會-EDM-1080x1920.html')).href, { waitUntil: 'networkidle' })
    await page.evaluate(() => document.fonts.ready)
    const check = await page.locator('.edm').evaluate(edm => {
      const bounds = edm.getBoundingClientRect()
      return {
        text: edm.innerText,
        width: edm.clientWidth,
        height: edm.clientHeight,
        outside: [...edm.querySelectorAll('h1,h2,h3,p,img,.fact,.qr-box')].filter(el => {
          const r = el.getBoundingClientRect()
          return r.left < bounds.left - 1 || r.right > bounds.right + 1 || r.top < bounds.top - 1 || r.bottom > bounds.bottom + 1
        }).map(el => el.className || el.tagName),
        brokenImages: [...edm.querySelectorAll('img')].filter(img => !img.complete || !img.naturalWidth).map(img => img.src),
      }
    })
    const missing = ['14:00–16:30', '14:00–15:35', '15:35–16:30', '駁二２號共創基地 Ｄ教室', '150 分鐘', '理財好望角', '95 分鐘', '含兩次休息', '55 分鐘', '市場遊戲', 'AI 需求', '九月底至十二月', '漲缺轉財', '籌碼', '三把尺'].filter(term => !check.text.includes(term))
    if (check.width !== 1080 || check.height !== 1920 || check.outside.length || check.brokenImages.length || missing.length) throw Error(JSON.stringify({ ...check, missing }))
    const file = join(output, 'edm/台股下半年波段實戰分享會-EDM-1080x1920.png')
    await mkdir(dirname(file), { recursive: true })
    await page.locator('.edm').screenshot({ path: file })
    evidence.push({ file, ...check })
    const pdf = join(output, 'edm/台股下半年波段實戰分享會-EDM-2026-09-14.pdf')
    await page.pdf({ path: pdf, printBackground: true, width: '1080px', height: '1920px', margin: { top: 0, right: 0, bottom: 0, left: 0 } })
    evidence.push({ file: pdf, text: check.text })
    await page.close()
  }
  if (args.includes('--evidence')) await writeFile(resolve(args[args.indexOf('--evidence') + 1]), JSON.stringify(evidence, null, 2))
  console.log(JSON.stringify({ ok: true, set: choice, output, rendered: evidence.map(r => r.file) }))
} finally {
  await browser.close()
}
