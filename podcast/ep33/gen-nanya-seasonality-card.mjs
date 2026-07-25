// Generate EP33 南亞季節性圖卡.
// Run from repo root: node docs/self-media/podcast/ep33/gen-nanya-seasonality-card.mjs
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { chromium } from 'playwright'

const __dirname = dirname(fileURLToPath(import.meta.url))
const outDir = __dirname

const C = {
  cream: '#F4EEE1',
  ink: '#23201B',
  orange: '#F0501C',
  micro: '#A99A86',
  gloss: '#6F665B',
  line: '#D8CDBA',
  track: '#E4DACA',
  gray: '#B9AC98',
}

const nanyaAnnual = [
  { y: 2016, r: 1.50 },
  { y: 2017, r: 0.67 },
  { y: 2018, r: 2.11 },
  { y: 2019, r: 0.25 },
  { y: 2020, r: 1.88 },
  { y: 2021, r: 0.72 },
  { y: 2022, r: -2.36 },
  { y: 2023, r: -7.05 },
  { y: 2024, r: -0.30 },
  { y: 2025, r: -3.33 },
  { y: 2026, r: 23.65, now: true },
]

const miniRows = [
  { name: '南亞', value: '+0.46%', label: '歷史中位' },
  { name: '四寶等權', value: '3/10', label: '歷史勝率' },
  { name: '7/10 續航', value: '-1.86%', label: '南亞中位' },
]

const max = Math.max(...nanyaAnnual.map((row) => Math.abs(row.r)))
const pct = (v) => `${v >= 0 ? '+' : '-'}${Math.abs(v).toFixed(2)}%`
const bar = (row) => `<div class="yr ${row.now ? 'now' : ''}">
  <div class="y">${row.y}</div>
  <div class="track"><i style="height:${Math.max(8, Math.abs(row.r) / max * 100).toFixed(0)}%"></i></div>
  <div class="rv">${pct(row.r)}</div>
</div>`

const html = `<!DOCTYPE html><html lang="zh-Hant"><head><meta charset="utf-8"><style>
@import url('https://fonts.googleapis.com/css2?family=Noto+Serif+TC:wght@700;900&family=Noto+Sans+TC:wght@500;700;900&display=swap');
@font-face{font-family:'Gloock';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/Gloock-Regular.ttf');}
@font-face{font-family:'PlexMono';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/IBMPlexMono-Regular.ttf');}
@font-face{font-family:'PlexMonoB';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/IBMPlexMono-Bold.ttf');}
*{margin:0;padding:0;box-sizing:border-box}
body{background:#cfc8ba;font-family:"Noto Sans TC",sans-serif;padding:40px}
.card{width:1080px;height:1080px;background:${C.cream};color:${C.ink};position:relative;overflow:hidden;padding:46px 58px;display:flex;flex-direction:column}
.wm{position:absolute;left:0;right:0;top:43%;text-align:center;font-family:"Noto Serif TC",serif;font-weight:900;font-size:126px;letter-spacing:16px;text-indent:16px;color:rgba(35,32,27,.045);z-index:0}
.meta{display:flex;justify-content:space-between;align-items:baseline;font-family:'PlexMono',monospace;font-size:18px;color:${C.micro};letter-spacing:1px;z-index:2}
.meta b{font-family:"Noto Sans TC";font-weight:900;color:${C.ink};letter-spacing:2px}
.title{font-family:"Noto Serif TC","Songti TC",serif;font-weight:900;font-size:62px;line-height:1.05;letter-spacing:7px;margin-top:22px;z-index:2}
.title .o{color:${C.orange}}
.sub{font-family:"Noto Serif TC",serif;font-weight:700;font-size:24px;line-height:1.5;color:${C.gloss};letter-spacing:2px;margin-top:12px;z-index:2;max-width:900px}
.hero{display:grid;grid-template-columns:1.06fr .94fr;gap:34px;margin-top:24px;z-index:2;align-items:end}
.big .k{font-family:'PlexMonoB';font-size:18px;letter-spacing:2px;color:${C.micro};margin-bottom:4px}
.big .v{font-family:'Gloock',serif;font-size:132px;line-height:.9;color:${C.orange};letter-spacing:0}
.big .v s{font-size:46px;text-decoration:none;vertical-align:38px}
.big .cap{font-weight:900;font-size:22px;color:${C.gloss};letter-spacing:1.5px;margin-top:12px}
.facts{display:flex;flex-direction:column;gap:10px;padding-bottom:5px}
.fact{display:grid;grid-template-columns:140px 1fr;align-items:baseline;border-bottom:1px solid ${C.line};padding-bottom:10px}
.fact .n{font-family:"Noto Serif TC",serif;font-weight:900;font-size:25px;letter-spacing:3px}
.fact .r{text-align:right}
.fact .r b{font-family:'Gloock',serif;font-size:44px;font-weight:400;color:${C.ink};letter-spacing:0}
.fact .r span{display:block;font-family:'PlexMono';font-size:14px;color:${C.micro};letter-spacing:.8px;margin-top:1px}
.bars{display:flex;gap:10px;align-items:end;height:166px;margin-top:22px;z-index:2;border-bottom:3px solid ${C.ink};padding:0 2px 0}
.yr{width:74px;display:flex;flex-direction:column;align-items:center;gap:8px;height:100%}
.yr .track{height:94px;width:20px;background:${C.track};border-radius:12px;position:relative;display:flex;align-items:flex-end;overflow:hidden}
.yr .track i{display:block;width:100%;background:${C.gray};border-radius:12px 12px 0 0}
.yr.now .track{width:30px}
.yr.now .track i{background:${C.orange}}
.yr .y{font-family:'PlexMono';font-size:14px;color:${C.micro};letter-spacing:-.2px}
.yr .rv{font-family:'PlexMonoB';font-size:12px;color:${C.gloss};white-space:nowrap}
.yr.now .y,.yr.now .rv{color:${C.orange}}
.yr.now .rv{font-size:13px}
.callout{margin-top:20px;z-index:2;display:grid;grid-template-columns:64px 1fr;gap:16px;align-items:center;border-top:1px solid ${C.line};padding-top:16px}
.callout .mark{font-family:"Noto Serif TC",serif;font-size:64px;line-height:.9;color:${C.orange};font-weight:900}
.callout .txt{font-family:"Noto Serif TC",serif;font-weight:700;font-size:25px;letter-spacing:2px;line-height:1.42;color:${C.ink}}
.callout .txt b{color:${C.orange}}
.foot{margin-top:auto;padding-top:12px;border-top:1px solid ${C.line};display:flex;justify-content:space-between;gap:22px;font-family:'PlexMono';font-size:13px;color:${C.micro};letter-spacing:.5px;z-index:2}
.foot span:last-child{text-align:right}
</style></head><body>
<div class="card"><div class="wm">韭菜之聲</div>
  <div class="meta"><span><b>韭菜之聲</b> EP.33</span><span>南亞 1303 · 季底帳本 · 6/26→7/1</span></div>
  <div class="title">南亞 <span class="o">+23%</span><br>不是季節魔法</div>
  <div class="sub">今年很兇，但歷史沒有支持「六月底必拉」。這波更像 AI 材料重估，剛好撞上塑膠主線和半年底帳本。</div>
  <div class="hero">
    <div class="big"><div class="k">2026 · 6/26→7/1</div><div class="v">23.65<s>%</s></div><div class="cap">南亞從 148 到 183，三個交易日漲停收尾</div></div>
    <div class="facts">${miniRows.map((row) => `<div class="fact"><div class="n">${row.name}</div><div class="r"><b>${row.value}</b><span>${row.label}</span></div></div>`).join('')}</div>
  </div>
  <div class="bars">${nanyaAnnual.map(bar).join('')}</div>
  <div class="callout"><div class="mark">帳</div><div class="txt">「集團作帳」只能當市場語言。<b>主角不是季底</b>，是 AI 材料重估把南亞重新拿出來算。</div></div>
  <div class="foot"><span>歷史樣本 2016-2025 · 未還原收盤價 · 已剔除 cache isolated spike</span><span>非投資建議 · 2026 南亞數字已於 EP33 核對</span></div>
</div>
</body></html>`

async function renderCard(htmlPath, imagePath) {
  const browser = await chromium.launch()
  const page = await browser.newPage({ deviceScaleFactor: 2, viewport: { width: 1280, height: 1280 } })
  await page.goto(pathToFileURL(htmlPath).href, { waitUntil: 'networkidle' })
  await page.evaluate(async () => {
    await Promise.all([
      document.fonts.load('900 72px "Noto Serif TC"'),
      document.fonts.load('700 30px "Noto Serif TC"'),
      document.fonts.load('166px "Gloock"'),
      document.fonts.load('700 16px "PlexMonoB"'),
    ])
    await document.fonts.ready
  })
  await page.waitForTimeout(700)
  const card = await page.$('.card')
  if (!card) throw new Error('missing .card')
  await card.screenshot({ path: imagePath, type: 'jpeg', quality: 95 })
  await browser.close()
}

mkdirSync(outDir, { recursive: true })

const htmlPath = resolve(outDir, 'EP33-南亞季底帳本.html')
const imagePath = resolve(outDir, 'EP33-南亞季底帳本.jpg')

writeFileSync(htmlPath, html)
await renderCard(htmlPath, imagePath)

console.log(`wrote ${htmlPath}`)
console.log(`wrote ${imagePath}`)
