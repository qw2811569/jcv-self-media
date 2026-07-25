// Generate EP33 南亞季底帳本 carousel.
// Run from repo root:
//   node docs/self-media/podcast/ep33/南亞季底帳本/gen-nanya-ledger-carousel.mjs
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { chromium } from 'playwright'

const __dirname = dirname(fileURLToPath(import.meta.url))

const C = {
  cream: '#F4EEE1',
  ink: '#23201B',
  orange: '#F0501C',
  micro: '#A99A86',
  gloss: '#6F665B',
  line: '#D8CDBA',
  track: '#E4DACA',
  gray: '#B9AC98',
  down: '#8C8478',
}

const rows = [
  { name: '南亞', code: '1303', ret: 42.31, flow: 87193 },
  { name: '南電', code: '8046', ret: 37.79, flow: 27263 },
  { name: '台塑', code: '1301', ret: 15.34, flow: 119928 },
  { name: '南亞科', code: '2408', ret: 14.41, flow: 47180 },
  { name: '台化', code: '1326', ret: 5.81, flow: 38319 },
  { name: '台塑化', code: '6505', ret: 3.38, flow: 8778 },
]

const maxRet = Math.max(...rows.map((r) => r.ret))
const fmt = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })

const pct = (v, d = 2) => `${v >= 0 ? '+' : '-'}${Math.abs(v).toFixed(d)}%`
const lots = (v) => `${v >= 0 ? '+' : '-'}${fmt.format(Math.abs(v))}`

const miniStat = (k, v, s = '') => `<div class="mini"><div class="mk">${k}</div><div class="mv">${v}</div>${s ? `<div class="ms">${s}</div>` : ''}</div>`

const barRow = (r) => `<div class="barrow">
  <div class="bn">${r.name}<span>${r.code}</span></div>
  <div class="bt"><i style="width:${Math.max(10, r.ret / maxRet * 100).toFixed(0)}%"></i></div>
  <div class="br">${pct(r.ret)}</div>
</div>`

const flowRow = (label, value, cls = '') => `<div class="flow ${cls}">
  <span>${label}</span>
  <b>${value}</b>
</div>`

const cards = [
  {
    file: 'EP33-南亞季底帳本-01-封面.jpg',
    html: `<section class="card cover">
      <div class="top"><span>韭菜之聲 EP.33</span><span>南亞復盤 · 01 / 05</span></div>
      <div class="kicker">南亞復盤</div>
      <div class="headline small">權證最後一成 <span class="num">+475<s>%</s></span><br>南亞早就表態？</div>
      <div class="cover-sub">不是 7/1 漲停才有戲，六月底籌碼已經先出聲。</div>
      <div class="chips"><span>標的 110→183</span><span>九成 +157%</span><span>尾巴 +475%</span></div>
      <div class="wm">南亞</div>
      <div class="foot">觀念分享 · 非投資建議 · 這張講操作復盤，不是帶單</div>
    </section>`,
  },
  {
    file: 'EP33-南亞季底帳本-02-窗口.jpg',
    html: `<section class="card">
      <div class="top"><span>韭菜之聲 EP.33</span><span>材料重估 · 02 / 05</span></div>
      <div class="page-title">老塑化，多了一條 AI 線</div>
      <div class="page-sub">電子材料、銅箔基板、樹脂、玻纖布，再接到南電 ABF，市場開始重算南亞。</div>
      <div class="statline compact">
        ${miniStat('塑膠類', '+27.48%', '6/15→6/30')}
        ${miniStat('南亞', '+42.31%', '117 → 166.5')}
        ${miniStat('南電', '+37.79%', '860 → 1185')}
      </div>
      <div class="insights">
        <div><span>01</span><b>材料有料</b><em>玻纖布 / 樹脂 / 銅箔 / CCL</em></div>
        <div><span>02</span><b>南電同步</b><em>ABF 載板拉上來，科技鏈被重估</em></div>
        <div><span>03</span><b>接下來看</b><em>材料營收能不能接住故事</em></div>
      </div>
      <div class="call">市場買的，是老塑化突然接上 AI 材料跟載板鏈。</div>
      <div class="wm">材料</div>
      <div class="foot">資料：南亞塑膠產品資訊；TWSE MI_INDEX 2026/6/15-6/30</div>
    </section>`,
  },
  {
    file: 'EP33-南亞季底帳本-03-資金.jpg',
    html: `<section class="card">
      <div class="top"><span>韭菜之聲 EP.33</span><span>誰先買 · 03 / 05</span></div>
      <div class="page-title">投信兩週掃了 88,644 張</div>
      <div class="page-sub">7/1 漲停前，資金已經把南亞從 117 推到 166.5。</div>
      <div class="money">
        <div class="money-main"><span>三大法人</span><b>+87,193</b><em>張</em></div>
        <div class="money-sub">
          ${flowRow('投信', '+88,644 張', 'hot')}
          ${flowRow('外資', '+2,073 張')}
          ${flowRow('自營', '-3,524 張', 'muted')}
        </div>
      </div>
      <div class="call">外資只是小買，真正用力的是投信。這是我會留尾巴看的原因。</div>
      <div class="wm">資金</div>
      <div class="foot">資料：TWSE T86 2026/6/15-6/30 · 6/24 已修正 API 重複列污染</div>
    </section>`,
  },
  {
    file: 'EP33-南亞季底帳本-04-誰噴.jpg',
    html: `<section class="card">
      <div class="top"><span>韭菜之聲 EP.33</span><span>台塑集團 · 04 / 05</span></div>
      <div class="page-title">台塑也漲，南亞更像主角</div>
      <div class="page-sub">台塑 +15%，南亞 +42%，南電 +38%。同集團都亮，但科技連結的斜率最大。</div>
      <div class="bars">${rows.map(barRow).join('')}</div>
      <div class="call">這張要看排行：誰只是補漲，誰被市場重新定價。</div>
      <div class="wm">重估</div>
      <div class="foot">資料：TWSE MI_INDEX · 報酬為 2026/6/15→6/30 收盤價變化</div>
    </section>`,
  },
  {
    file: 'EP33-南亞季底帳本-05-操作.jpg',
    html: `<section class="card">
      <div class="top"><span>韭菜之聲 EP.33</span><span>操作復盤 · 05 / 05</span></div>
      <div class="page-title">南亞權證獲利復盤</div>
      <div class="page-sub">6/2 進場，6/22 先收九成，7/1 尾巴出清。</div>
      <div class="timeline">
        <div><span>6/2</span><b>買南亞權證</b><em>標的約 110，短天期不到 90 天，槓桿近 4 倍</em></div>
        <div><span>6/22</span><b>九成先收</b><em>已實現獲利約 +157%</em></div>
        <div><span>7/1</span><b>尾巴出清</b><em>最後一成做到約 +475%</em></div>
      </div>
      <div class="quote">九成先收 <b>+157%</b>，尾巴出清 <b>+475%</b>。</div>
      <div class="wm">獲利</div>
      <div class="foot">操作復盤 · 非投資建議 · 權證有時間價值耗損與流動性風險</div>
    </section>`,
  },
]

const html = `<!DOCTYPE html><html lang="zh-Hant"><head><meta charset="utf-8"><style>
@import url('https://fonts.googleapis.com/css2?family=Noto+Serif+TC:wght@700;900&family=Noto+Sans+TC:wght@500;700;900&display=swap');
@font-face{font-family:'Gloock';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/Gloock-Regular.ttf');}
@font-face{font-family:'PlexMono';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/IBMPlexMono-Regular.ttf');}
@font-face{font-family:'PlexMonoB';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/IBMPlexMono-Bold.ttf');}
*{margin:0;padding:0;box-sizing:border-box}
:root{--cream:${C.cream};--ink:${C.ink};--orange:${C.orange};--micro:${C.micro};--gloss:${C.gloss};--line:${C.line};--track:${C.track};--gray:${C.gray};--down:${C.down}}
body{background:#cfc8ba;font-family:"Noto Sans TC",sans-serif;padding:40px;display:flex;flex-direction:column;gap:40px}
.card{width:1080px;height:1080px;background:var(--cream);color:var(--ink);position:relative;overflow:hidden;padding:64px 76px;display:flex;flex-direction:column}
.top{display:flex;justify-content:space-between;align-items:baseline;font-family:"Noto Sans TC";font-weight:700;font-size:20px;letter-spacing:1.5px;color:var(--gloss);position:relative;z-index:2}
.top span:first-child{font-weight:900;color:var(--ink)}
.wm{position:absolute;right:42px;bottom:20px;font-family:"Noto Serif TC","Songti TC",serif;font-weight:900;font-size:156px;letter-spacing:14px;color:rgba(35,32,27,.045);z-index:0}
.foot{margin-top:auto;font-family:"Noto Sans TC";font-weight:500;font-size:18px;letter-spacing:.6px;color:var(--micro);padding-top:15px;border-top:1px solid var(--line);position:relative;z-index:2}
.kicker{font-family:"Noto Sans TC";font-weight:900;font-size:34px;letter-spacing:5px;color:var(--orange);margin-top:112px;position:relative;z-index:2}
.headline{font-family:"Noto Serif TC","Songti TC",serif;font-weight:900;font-size:104px;line-height:1.12;letter-spacing:8px;margin-top:18px;position:relative;z-index:2}
.headline .num{font-family:"Gloock",serif;font-size:164px;letter-spacing:0;color:var(--orange);font-weight:400}
.headline .num s{font-size:52px;text-decoration:none;vertical-align:46px}
.cover-sub{font-family:"Noto Serif TC","Songti TC",serif;font-weight:700;font-size:44px;line-height:1.55;letter-spacing:3px;margin-top:34px;max-width:900px;position:relative;z-index:2}
.cover-sub b{color:var(--orange)}
.chips{display:flex;gap:12px;margin-top:32px;position:relative;z-index:2}
.chips span{font-family:"Noto Sans TC";font-weight:700;font-size:20px;letter-spacing:1px;color:var(--gloss);border:1.5px solid var(--line);border-radius:999px;padding:8px 16px;background:rgba(244,238,225,.6)}
.page-title{font-family:"Noto Serif TC","Songti TC",serif;font-weight:900;font-size:70px;line-height:1.14;letter-spacing:8px;margin-top:48px;position:relative;z-index:2}
.page-sub{font-family:"Noto Serif TC","Songti TC",serif;font-weight:700;font-size:31px;line-height:1.55;letter-spacing:2px;color:var(--gloss);margin-top:18px;max-width:900px;position:relative;z-index:2}
.statline{display:grid;grid-template-columns:1fr 1fr;gap:18px;margin-top:34px;position:relative;z-index:2}
.statline.compact{grid-template-columns:1fr 1fr 1fr;margin-top:18px}
.mini{border:1.5px solid var(--line);border-radius:8px;padding:18px 20px;background:rgba(244,238,225,.72)}
.mk{font-family:"PlexMonoB";font-size:18px;letter-spacing:1px;color:var(--micro)}
.mv{font-family:"Gloock",serif;font-size:58px;line-height:1.05;color:var(--orange);margin-top:7px}
.ms{font-family:"Noto Sans TC";font-weight:700;font-size:18px;color:var(--gloss);letter-spacing:.8px;margin-top:6px}
.compare{display:grid;grid-template-columns:1fr 1fr 1fr;gap:14px;margin-top:28px;position:relative;z-index:2}
.compare div{border-top:4px solid var(--ink);padding-top:14px}
.compare span{font-family:"Noto Sans TC";font-weight:900;font-size:22px;color:var(--gloss);letter-spacing:1px}
.compare b{display:block;font-family:"Gloock",serif;font-size:60px;line-height:1.05;color:var(--ink);font-weight:400;margin-top:4px}
.compare em{display:block;font-style:normal;font-family:"PlexMono";font-size:15px;color:var(--micro);letter-spacing:.5px;margin-top:8px}
.call{font-family:"Noto Serif TC","Songti TC",serif;font-weight:700;font-size:32px;line-height:1.55;letter-spacing:2px;color:var(--ink);border-left:8px solid var(--orange);padding-left:22px;margin-top:34px;position:relative;z-index:2}
.insights{display:flex;flex-direction:column;gap:12px;margin-top:24px;position:relative;z-index:2}
.insights div{display:grid;grid-template-columns:62px 190px 1fr;gap:14px;align-items:center;border-left:7px solid var(--orange);border-radius:8px;background:rgba(244,238,225,.66);padding:12px 18px;box-shadow:inset 0 0 0 1px var(--line)}
.insights span{font-family:"PlexMonoB";font-size:22px;letter-spacing:1px;color:var(--orange)}
.insights b{font-family:"Noto Serif TC";font-weight:900;font-size:34px;line-height:1.1;letter-spacing:1.5px;color:var(--ink)}
.insights em{font-style:normal;font-family:"Noto Sans TC";font-weight:900;font-size:25px;line-height:1.25;letter-spacing:.5px;color:var(--gloss)}
.money{display:grid;grid-template-columns:1.05fr .95fr;gap:28px;align-items:end;margin-top:48px;position:relative;z-index:2}
.money-main span{font-family:"PlexMonoB";font-size:20px;letter-spacing:2px;color:var(--micro)}
.money-main b{display:block;font-family:"Gloock",serif;font-size:132px;line-height:.95;color:var(--orange);font-weight:400;letter-spacing:0;margin-top:8px}
.money-main em{font-style:normal;font-family:"Noto Sans TC";font-weight:900;font-size:32px;color:var(--gloss)}
.money-sub{display:flex;flex-direction:column;gap:13px}
.flow{display:flex;justify-content:space-between;align-items:baseline;border-bottom:1px solid var(--line);padding-bottom:13px}
.flow span{font-family:"Noto Serif TC";font-weight:900;font-size:30px;letter-spacing:3px}
.flow b{font-family:"Gloock";font-size:50px;font-weight:400;color:var(--ink)}
.flow.hot b{color:var(--orange)}
.flow.muted{color:var(--gloss)}
.bars{display:flex;flex-direction:column;gap:10px;margin-top:28px;position:relative;z-index:2}
.barrow{display:grid;grid-template-columns:170px 1fr 132px;align-items:center;gap:16px}
.bn{font-family:"Noto Serif TC";font-weight:900;font-size:34px;letter-spacing:3px}
.bn span{display:block;font-family:"PlexMono";font-size:16px;color:var(--micro);letter-spacing:.5px;margin-top:1px}
.bt{height:16px;background:var(--track);border-radius:999px;overflow:hidden}
.bt i{display:block;height:100%;background:var(--orange);border-radius:999px}
.br{font-family:"Gloock";font-size:43px;color:var(--orange);text-align:right}
.timeline{display:flex;flex-direction:column;gap:16px;margin-top:40px;position:relative;z-index:2}
.timeline div{display:grid;grid-template-columns:116px 310px 1fr;gap:18px;align-items:baseline;border-bottom:1px solid var(--line);padding-bottom:17px}
.timeline span{font-family:"Gloock";font-size:46px;color:var(--orange)}
.timeline b{font-family:"Noto Serif TC";font-weight:900;font-size:34px;letter-spacing:3px}
.timeline em{font-style:normal;font-family:"Noto Sans TC";font-weight:700;font-size:22px;line-height:1.45;color:var(--gloss)}
.quote{font-family:"Noto Serif TC";font-weight:900;font-size:48px;line-height:1.35;letter-spacing:4px;margin-top:38px;position:relative;z-index:2}
.quote b{color:var(--orange)}
</style></head><body>${cards.map((card) => card.html).join('\n')}</body></html>`

async function render(htmlPath) {
  const browser = await chromium.launch()
  const page = await browser.newPage({ deviceScaleFactor: 2, viewport: { width: 1280, height: 1280 } })
  await page.goto(pathToFileURL(htmlPath).href, { waitUntil: 'networkidle' })
  await page.evaluate(async () => {
    await Promise.all([
      document.fonts.load('900 104px "Noto Serif TC"'),
      document.fonts.load('700 46px "Noto Serif TC"'),
      document.fonts.load('500 25px "Noto Sans TC"'),
      document.fonts.load('164px "Gloock"'),
      document.fonts.load('20px "PlexMono"'),
      document.fonts.load('700 20px "PlexMonoB"'),
    ])
    await document.fonts.ready
  })
  await page.waitForTimeout(800)

  const checks = await page.evaluate(() => [...document.querySelectorAll('.card')].map((card, index) => {
    const rect = card.getBoundingClientRect()
    const bad = [...card.querySelectorAll('*')].filter((el) => {
      const r = el.getBoundingClientRect()
      return r.right > rect.right + 1 || r.bottom > rect.bottom + 1 || r.left < rect.left - 1 || r.top < rect.top - 1
    }).map((el) => el.className || el.tagName)
    return {
      index: index + 1,
      scrollHeight: card.scrollHeight,
      clientHeight: card.clientHeight,
      overflow: card.scrollHeight - card.clientHeight,
      bad,
    }
  }))

  for (const check of checks) {
    if (check.overflow > 0 || check.bad.length) {
      throw new Error(`layout overflow card ${check.index}: ${JSON.stringify(check)}`)
    }
  }

  const sections = await page.$$('.card')
  for (let i = 0; i < sections.length; i += 1) {
    await sections[i].screenshot({
      path: resolve(__dirname, cards[i].file),
      type: 'jpeg',
      quality: 95,
    })
  }
  await browser.close()
  return checks
}

mkdirSync(__dirname, { recursive: true })
const htmlPath = resolve(__dirname, 'EP33-南亞季底帳本.html')
writeFileSync(htmlPath, html)
const checks = await render(htmlPath)

console.log(`wrote ${htmlPath}`)
for (const card of cards) console.log(`wrote ${resolve(__dirname, card.file)}`)
console.log(JSON.stringify(checks, null, 2))
