// @ts-check
// EP45 兩組 IG carousel 共用 renderer + series contract QA；檔名固定為 render.mjs 供來源指紋納管。
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { GENERIC_QA_FN, evaluateGeneric } from '../tools/lib/card-qa-base.mjs'

const EP_DIR = dirname(fileURLToPath(import.meta.url))
const TMP_THUMBS = path.resolve(EP_DIR, '../../.tmp/ep45-ig-thumbs')
const series = [
  {
    key: 'revenue',
    dir: join(EP_DIR, 'ig-revenue-vs-price'),
    html: 'EP45-營收年增股價分化-2026-08-13.html',
    prefix: 'EP45-營收年增股價分化',
    roles: ['cover', 'cumulative-score', 'valuation-map', 'leaders-valuation', 'low-zone-fundamentals', 'news-clippings', 'takeaway'],
    required: ['固定追蹤', '6 家還在正報酬', '另 3 家為負報酬', '技嘉 +3.42%（含息）', '31.44%', '27.07%', '22.55%', '累積', '7 月營收 9 家全增', '現在還能追嗎', '估值還能談', '先等答案', '價格先跑', 'P/S 相對河道', '2026-08-13（星期四）收盤', '欣興', '日月光投控', '南電', '景碩', '緯創', '緯穎', '英業達', '技嘉', '宏捷科', '四則代表性事件', '2026-09-10（星期四）', '固定追蹤清單報酬，不等於實際持股損益', '非投資建議'],
    forbidden: ['10.5%', '80.43', '站上入選價', '勝率 67%', '我這 9 檔賺了', 'ASR', '錄音口誤', 'FIRST QUESTION', '只回答第一題', '先問四題', '收藏這四題', '市場早已知道', '市場早就猜到', '建議買', '目標價'],
  },
  {
    key: 'tlvr',
    dir: join(EP_DIR, 'ig-tlvr'),
    html: 'EP45-TLVR供電白話-2026-08-13.html',
    prefix: 'EP45-TLVR供電白話',
    roles: ['cover', 'company-progress', 'transient-vrm', 'architecture-evidence', 'valuation-answer', 'takeaway'],
    required: ['三集瑞-KY', '臺慶科', '148 元、219 元', 'Q2 獲利接得住嗎？', 'CPU 平台已量產', 'GPU 送測中', '產品能力已確認', '營收未拆', '下一個公開訊號', '負載瞬變', '晶片的供電系統', '雙繞組耦合電感', '共同迴路', '7.7mF', '4.4mF', '42.9%', '單一設計案例', 'Intel／AMD', 'TLVR 已量產', 'TLVR 送測中', '未單獨揭露', '這個價錢', '2026-08-11（星期二）', '0.95 億元', '3.98 億元', '歷史 P/E 上緣', '還在等獲利追上來', '三集瑞-KY 看送測', '公開資料一到，我就回來對帳', '非投資建議'],
    forbidden: ['TLVR 走到哪了？', '收藏這五道關', '五道可中斷關卡', '全球前三', '全球前3', '全球前 N', '全球龍頭', '全球市占第一', '電流分配更均勻', '所有系統都有同樣結果', '先看兩家公司公開進度', '知道公司進度後', '問題不只在', '工程價值看完', '最後留兩條', '這是情境門檻', '不是便宜、買點或目標價', '送測 ≠ 認證／訂單', '更不能算營收', '還不能叫便宜', '不是所有 TLVR', '建議買', '目標價為', '合理價是'],
  },
]

const launch = async () => {
  const errors = []
  for (const options of [{}, { channel: 'chromium' }, { channel: 'chrome' }]) {
    try { return await chromium.launch(options) } catch (error) { errors.push(String(error.message).split('\n')[0]) }
  }
  throw new Error(`沒有可用瀏覽器：${errors.join(' | ')}`)
}

const inspectContract = async (page, item) => page.evaluate(({ roles, required, forbidden }) => {
  const cards = [...document.querySelectorAll('.card')]
  const text = document.body.innerText
  const illustrations = cards.map((card, index) => {
    const svg = card.querySelector('svg.svg-illo')
    if (!svg) return { card: index + 1, hasSvg: false }
    const labels = [...svg.querySelectorAll('text[data-editorial-label]')]
    const strayText = svg.querySelectorAll('text:not([data-editorial-label])').length
    const orange = [...svg.querySelectorAll('.accent, .hot')]
    const orphanOrange = orange.filter((el) => !el.closest('[data-accent-anchor]')).length
    return {
      card: index + 1,
      hasSvg: true,
      concept: svg.dataset.concept,
      accent: svg.dataset.accent,
      labelCount: labels.length,
      strayText,
      accentAnchors: svg.querySelectorAll('[data-accent-anchor]').length,
      orphanOrange,
      externalImages: card.querySelectorAll('img').length,
    }
  })
  return {
    roles: cards.map((card) => card.dataset.role),
    spines: cards.slice(1).map((card) => card.querySelector('.spine')?.classList.contains('left') ? 'left' : 'right'),
    watermarks: cards.map((card) => card.querySelector('.wm')?.textContent.trim()),
    darkCards: cards.map((card, index) => card.classList.contains('dark') ? index + 1 : null).filter(Boolean),
    requiredMissing: required.filter((phrase) => !text.includes(phrase)),
    forbiddenFound: forbidden.filter((phrase) => text.includes(phrase)),
    illustrations,
    newsClippings: [...document.querySelectorAll('.news-collage img')].map((img) => ({
      src: img.getAttribute('src') ?? '',
      alt: img.getAttribute('alt') ?? '',
    })),
    newsCompanies: [...document.querySelectorAll('.news-company')].map((node) => node.textContent.trim()),
    emDash: (text.match(/—/g) ?? []).length,
    dateShortcuts: [...text.matchAll(/(?<!\d)(?:8\/4|8\/11)(?!\d)/g)].map((match) => match[0]),
    rolePass: JSON.stringify(cards.map((card) => card.dataset.role)) === JSON.stringify(roles),
  }
}, item)

const browser = await launch()
fs.mkdirSync(TMP_THUMBS, { recursive: true })

for (const item of series) {
  const htmlPath = join(item.dir, item.html)
  if (!fs.existsSync(htmlPath)) throw new Error(`缺 HTML：${htmlPath}`)
  const page = await browser.newPage({ viewport: { width: 1200, height: 1200 }, deviceScaleFactor: 1 })
  await page.goto(`file://${htmlPath}`, { waitUntil: 'networkidle' })
  await page.evaluate(async () => { await document.fonts.ready })
  await page.waitForTimeout(600)

  const qa = await page.evaluate(GENERIC_QA_FN)
  const errors = evaluateGeneric(qa, { expectSize: 1080, checkBalance: true })
  const contract = await inspectContract(page, item)
  if (!contract.rolePass) errors.push(`角色順序：${contract.roles.join(' > ')}`)
  const expectedSpines = item.roles.slice(1).map((_, index) => (index + 2) % 2 === 0 ? 'left' : 'right')
  if (JSON.stringify(contract.spines) !== JSON.stringify(expectedSpines)) errors.push(`脊線順序：${contract.spines.join(' > ')}`)
  if (contract.watermarks.some((value) => value !== '韭菜之聲')) errors.push(`浮水印：${contract.watermarks.join(' > ')}`)
  if (JSON.stringify(contract.darkCards) !== JSON.stringify([item.roles.length])) errors.push(`色彩節奏：深色卡在 ${contract.darkCards.join('、') || '無'}，預期只有第 ${item.roles.length} 張`)
  if (contract.requiredMissing.length) errors.push(`必含句缺：${contract.requiredMissing.join('、')}`)
  if (contract.forbiddenFound.length) errors.push(`禁詞：${contract.forbiddenFound.join('、')}`)
  if (contract.emDash) errors.push(`破折號 ${contract.emDash} 個`)
  if (contract.dateShortcuts.length) errors.push(`日期縮寫：${contract.dateShortcuts.join('、')}`)
  if (item.key === 'revenue') {
    if (contract.newsClippings.length !== 4) errors.push(`新聞標題截圖數：${contract.newsClippings.length}，預期 4`)
    if (contract.newsClippings.some(({ src, alt }) => !src.startsWith('data:image/png;base64,') || !alt.includes('原始標題截圖'))) {
      errors.push('新聞標題截圖必須內嵌 PNG 並保留來源 alt')
    }
    if (contract.newsCompanies.length !== 4 || contract.newsCompanies.some((value) => !value)) {
      errors.push(`新聞公司標籤：${contract.newsCompanies.join('、')}`)
    }
  }
  for (const illustration of contract.illustrations.filter(({ hasSvg }) => hasSvg)) {
    if (!illustration.concept || !illustration.accent) errors.push(`card ${illustration.card} SVG 缺 concept/accent`)
    if (illustration.labelCount < 2) errors.push(`card ${illustration.card} SVG label 少於 2`)
    if (illustration.strayText) errors.push(`card ${illustration.card} SVG 有 ${illustration.strayText} 個未標記文字`)
    if (illustration.accentAnchors !== 1 || illustration.orphanOrange) {
      errors.push(`card ${illustration.card} SVG 橘色錨點 ${illustration.accentAnchors} 群／${illustration.orphanOrange} 漏網`)
    }
    if (illustration.externalImages) errors.push(`card ${illustration.card} 有外部 img`)
  }
  if (errors.length) {
    await page.close()
    await browser.close()
    throw new Error(`${item.key} renderer QA failed\n- ${errors.join('\n- ')}`)
  }

  const cards = await page.$$('.card')
  const expectedOutputs = new Set()
  for (let index = 0; index < cards.length; index += 1) {
    const filename = `${item.prefix}-${String(index + 1).padStart(2, '0')}.png`
    expectedOutputs.add(filename)
    await cards[index].screenshot({ path: join(item.dir, filename) })
    console.log(`✓ ${path.relative(EP_DIR, join(item.dir, filename))}`)
  }
  for (const filename of fs.readdirSync(item.dir)) {
    if (!filename.startsWith(`${item.prefix}-`) || !/-\d{2}\.png$/.test(filename) || expectedOutputs.has(filename)) continue
    fs.rmSync(join(item.dir, filename))
    console.log(`✓ removed stale ${path.relative(EP_DIR, join(item.dir, filename))}`)
  }
  await page.close()

  const thumb = await browser.newPage({ viewport: { width: 1200, height: 1200 }, deviceScaleFactor: 240 / 1080 })
  await thumb.goto(`file://${htmlPath}`, { waitUntil: 'networkidle' })
  await thumb.evaluate(async () => { await document.fonts.ready })
  await thumb.waitForTimeout(400)
  const thumbCards = await thumb.$$('.card')
  const thumbDir = join(TMP_THUMBS, item.key)
  fs.mkdirSync(thumbDir, { recursive: true })
  const expectedThumbs = new Set()
  for (let index = 0; index < thumbCards.length; index += 1) {
    const filename = `${String(index + 1).padStart(2, '0')}.png`
    expectedThumbs.add(filename)
    await thumbCards[index].screenshot({ path: join(thumbDir, filename) })
  }
  for (const filename of fs.readdirSync(thumbDir)) {
    if (!/^\d{2}\.png$/.test(filename) || expectedThumbs.has(filename)) continue
    fs.rmSync(join(thumbDir, filename))
  }
  await thumb.close()
  console.log(`QA ${item.key}: PASS | ${cards.length} cards | 1080x1080 + 240px review thumbnails`)
}

await browser.close()
console.log('RENDER PASS')
