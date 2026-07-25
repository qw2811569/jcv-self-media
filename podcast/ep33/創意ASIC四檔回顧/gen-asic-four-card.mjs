// Generate EP33 創意 ASIC 四檔回顧 carousel.
// Run from repo root:
//   node docs/self-media/podcast/ep33/創意ASIC四檔回顧/gen-asic-four-card.mjs
import { writeFileSync } from 'node:fs'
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
}

const rows = [
  { name: '景碩', code: '3189', layer: 'ABF / 載板', total: 33.73, week: 11.42 },
  { name: '南電', code: '8046', layer: 'ABF / 載板', total: 25.00, week: 4.44, tag: '已下車' },
  { name: '日月光', code: '3711', layer: '封測', total: 17.56, week: 11.23 },
  { name: '欣興', code: '3037', layer: 'ABF / 載板', total: 1.96, week: 6.67 },
]

const pct = (v, digits = 2) => `${v >= 0 ? '+' : '-'}${Math.abs(v).toFixed(digits)}%`

const scoreRow = (r) => `<div class="score-row">
  <div class="stock">
    <b>${r.name}</b>
    <span>${r.code}</span>
    ${r.tag ? `<i>${r.tag}</i>` : ''}
    <em>${r.layer}</em>
  </div>
  <div class="nums">
    <div><span>追蹤後</span><b>${pct(r.total)}</b></div>
    <div><span>本週</span><b>${pct(r.week)}</b></div>
  </div>
</div>`

const coverStat = (r) => `<div><b>${pct(r.total, 1)}</b><span>${r.name}</span></div>`
const weekBar = (r) => `<div class="week-bar" style="--w:${Math.max(8, (r.week / 11.42) * 100).toFixed(1)}%">
  <span>${r.name}</span><i><em></em></i><b>${pct(r.week, 1)}</b>
</div>`

const newsItems = [
  {
    tag: 'ABF',
    title: 'Agentic AI 從 GPU / ASIC 燒到 CPU',
    note: '供給轉緊，法人開始上修 2027-28 獲利。',
  },
  {
    tag: '封測',
    title: '日月光 15 座據點同步擴產',
    note: '85 億美元還可能再上修，目標看到 2029-30。',
  },
]

const rulerItems = [
  { tag: 'P/E', value: '67.5x - 242.6x', note: '四檔都在吃未來兩年的 EPS。' },
  { tag: 'P/S', value: '97 - 100%', note: '自己跟自己比，已經是三年最貴那段。' },
  { tag: 'P/B', value: '9.1x - 15.8x', note: '帳面一塊錢，市場喊到十幾塊。' },
]

const newsItem = (item) => `<div class="news-item">
  <span>${item.tag}</span><b>${item.title}</b><em>${item.note}</em>
</div>`

const rulerItem = (item) => `<div class="ruler-item">
  <span>${item.tag}</span><b>${item.value}</b><em>${item.note}</em>
</div>`

const cards = [
  {
    file: 'EP33-創意ASIC四檔回顧-01-封面.jpg',
    html: `<section class="card cover">
      <div class="top"><span><b>韭菜之聲</b> EP33 補充圖卡</span><span>01 / 05</span></div>
      <div class="kicker">5/23 畫的 ASIC 地圖</div>
      <div class="hero">37 天後<br><b>四檔全紅</b></div>
      <div class="sub">5/25 起算到 7/1 收盤，四檔全部收紅。</div>
      <div class="cover-stats">${rows.map(coverStat).join('')}</div>
      <div class="chips"><span>5/23 圖卡</span><span>5/25 起算</span><span>7/1 驗票</span></div>
      <div class="quote">地圖比行情早了一個月。</div>
      <div class="wm">ASIC</div>
      <div class="foot">來源：2026/5/23 創意 ASIC 供應鏈圖卡 / EP33 南電補坑延伸</div>
    </section>`,
  },
  {
    file: 'EP33-創意ASIC四檔回顧-02-邏輯.jpg',
    html: `<section class="card">
      <div class="top"><span><b>韭菜之聲</b> 選股邏輯</span><span>02 / 05</span></div>
      <div class="page-title">四檔怎麼來的</div>
      <div class="page-sub">沿著 ASIC 往下拆，找到先塞車的那一段。</div>
      <div class="pick-list">
        <div><span>原點</span><b>ASIC 是客製化晶片</b><em>創意法說把題目打開</em></div>
        <div class="hot"><span>第 3 層</span><b>ABF / 載板</b><em>欣興、南電、景碩</em></div>
        <div class="hot"><span>第 4 層</span><b>封裝 / 封測</b><em>日月光投控</em></div>
      </div>
      <div class="call small-call">這週回頭看，重點在供應鏈位置，不在單日漲跌。</div>
      <div class="chain">
        <span>ASIC</span><i></i><b>ABF</b><i></i><b>封測</b><i></i><span>AI 伺服器</span>
      </div>
      <div class="wm">地圖</div>
      <div class="foot">來源：2026/5/23 創意 ASIC 供應鏈圖卡 / tracking-universe</div>
    </section>`,
  },
  {
    file: 'EP33-創意ASIC四檔回顧-03-觸發.jpg',
    html: `<section class="card">
      <div class="top"><span><b>韭菜之聲</b> 本週觸發</span><span>03 / 05</span></div>
      <div class="page-title">這週為什麼突然噴？</div>
      <div class="page-sub">6/26 到 7/1，ABF 跟封測一起表態，瓶頸從故事變報價。</div>
      <div class="reasons">
        <div><span>01</span><b>晶片變大</b><em>封裝面積、層數、訊號密度一起往上</em></div>
        <div><span>02</span><b>ABF 重估</b><em>南電、景碩先動，欣興本週補上</em></div>
        <div><span>03</span><b>封測接棒</b><em>日月光本週 +11.23%，資金沒只買載板</em></div>
      </div>
      <div class="call">五月底是地圖，這週是市場開始把地圖拿出來對價格。</div>
      <div class="week-bars">
        <div class="bar-title"><span>本週漲幅</span><b>6/26 → 7/1</b></div>
        ${rows.map(weekBar).join('')}
      </div>
      <div class="wm">重估</div>
      <div class="foot">本週＝2026/6/26→2026/7/1 收盤價變化</div>
    </section>`,
  },
  {
    file: 'EP33-創意ASIC四檔回顧-04-對帳.jpg',
    html: `<section class="card">
      <div class="top"><span><b>韭菜之聲</b> 對帳單</span><span>04 / 05</span></div>
      <div class="page-title">四檔對帳</div>
      <div class="page-sub">5/25 追蹤後看方向；6/26 到 7/1 看本週觸發。</div>
      <div class="score-list">${rows.map(scoreRow).join('')}</div>
      <div class="wm">對帳</div>
      <div class="foot">追蹤後＝2026/5/25 開盤→2026/7/1 收盤；資料：FinMind / EP33 research</div>
    </section>`,
  },
  {
    file: 'EP33-創意ASIC四檔回顧-05-驗票.jpg',
    html: `<section class="card dark final-card">
      <div class="top"><span><b>韭菜之聲</b> 反黑驗票</span><span>05 / 05</span></div>
      <div class="page-title">故事很滿，<br><b>估值更滿</b></div>
      <div class="page-sub">消息面還在發酵，價格已經先跑一段。</div>
      <div class="panel-title">最近消息面</div>
      <div class="news-list">${newsItems.map(newsItem).join('')}</div>
      <div class="panel-title ruler-title">估值三把尺</div>
      <div class="ruler-list">${rulerItems.map(rulerItem).join('')}</div>
      <div class="dark-call">南電已下車。接下來先問：這些利多，有多少已經被價格收走？</div>
      <div class="wm">驗票</div>
      <div class="foot">消息：SinoPac 7/2、經濟日報 6/24 · 估值：TWSE 2026/7/2 + FinMind P/S proxy</div>
    </section>`,
  },
]

const html = `<!DOCTYPE html><html lang="zh-Hant"><head><meta charset="utf-8"><style>
@import url('https://fonts.googleapis.com/css2?family=Noto+Serif+TC:wght@700;900&family=Noto+Sans+TC:wght@500;700;900&display=swap');
@font-face{font-family:'Gloock';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/Gloock-Regular.ttf');}
@font-face{font-family:'PlexMono';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/IBMPlexMono-Regular.ttf');}
@font-face{font-family:'PlexMonoB';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/IBMPlexMono-Bold.ttf');}
*{box-sizing:border-box;margin:0;padding:0}
body{background:#cfc8ba;font-family:"Noto Sans TC",sans-serif;padding:40px;display:flex;flex-direction:column;gap:40px}
.card{width:1080px;height:1080px;background:${C.cream};color:${C.ink};position:relative;overflow:hidden;padding:56px 70px;display:flex;flex-direction:column}
.card.dark{background:${C.ink};color:${C.cream}}
.top{display:flex;justify-content:space-between;align-items:baseline;font-family:"PlexMono";font-size:20px;letter-spacing:.8px;color:${C.micro};position:relative;z-index:2}
.top b{font-family:"Noto Sans TC";font-weight:900;color:${C.ink};letter-spacing:2px}
.dark .top{color:rgba(244,238,225,.52)}
.dark .top b{color:${C.cream}}
.kicker{font-family:"Noto Sans TC";font-weight:900;font-size:32px;letter-spacing:5px;color:${C.orange};margin-top:70px;position:relative;z-index:2}
.hero{font-family:"Noto Serif TC","Songti TC",serif;font-weight:900;font-size:104px;line-height:1.05;letter-spacing:8px;margin-top:14px;position:relative;z-index:2}
.hero b{color:${C.orange}}
.sub,.page-sub{font-family:"Noto Serif TC","Songti TC",serif;font-weight:700;font-size:32px;line-height:1.42;letter-spacing:2px;color:${C.gloss};margin-top:22px;max-width:910px;position:relative;z-index:2}
.dark .page-sub{color:rgba(244,238,225,.68)}
.cover-stats{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-top:28px;position:relative;z-index:2}
.cover-stats div{min-height:118px;border-radius:8px;box-shadow:inset 0 0 0 1px ${C.line};background:rgba(244,238,225,.72);padding:18px 14px 14px}
.cover-stats b{display:block;font-family:"Gloock",serif;font-weight:400;font-size:39px;line-height:1;color:${C.orange};letter-spacing:0}
.cover-stats span{display:block;margin-top:12px;font-family:"Noto Sans TC";font-weight:900;font-size:24px;letter-spacing:2px;color:${C.ink}}
.chips{display:flex;gap:14px;margin-top:28px;position:relative;z-index:2}
.chips span{font-family:"Noto Sans TC";font-weight:900;font-size:24px;letter-spacing:1px;color:${C.gloss};border:1.5px solid ${C.line};border-radius:999px;padding:9px 18px;background:rgba(244,238,225,.68)}
.quote{font-family:"Noto Serif TC";font-weight:900;font-size:44px;line-height:1.3;letter-spacing:4px;margin-top:34px;border-left:8px solid ${C.orange};padding-left:22px;position:relative;z-index:2}
.page-title{font-family:"Noto Serif TC","Songti TC",serif;font-weight:900;font-size:74px;line-height:1.08;letter-spacing:7px;margin-top:42px;position:relative;z-index:2}
.page-title b{color:${C.orange}}
.dark .page-title{color:${C.cream}}
.final-card .page-title{font-size:66px;line-height:1.06;margin-top:34px}
.final-card .page-sub{font-size:29px;line-height:1.34;margin-top:18px}
.stack{display:flex;flex-direction:column;gap:11px;margin-top:36px;position:relative;z-index:2}
.stack div{display:grid;grid-template-columns:54px 310px 1fr;align-items:center;gap:18px;border-radius:8px;box-shadow:inset 0 0 0 1px ${C.line};background:rgba(244,238,225,.68);padding:14px 18px}
.stack span{font-family:"PlexMonoB";font-size:22px;color:${C.orange}}
.stack b{font-family:"Noto Serif TC";font-weight:900;font-size:35px;letter-spacing:2px}
.stack em{font-style:normal;font-family:"Noto Sans TC";font-weight:900;font-size:24px;letter-spacing:.5px;color:${C.gloss}}
.stack .hot{border-left:8px solid ${C.orange}}
.pick-list{display:flex;flex-direction:column;gap:14px;margin-top:32px;position:relative;z-index:2}
.pick-list div{display:grid;grid-template-columns:124px 1fr;gap:8px 22px;border-radius:8px;box-shadow:inset 0 0 0 1px ${C.line};background:rgba(244,238,225,.72);padding:18px 24px}
.pick-list div.hot{border-left:10px solid ${C.orange}}
.pick-list span{font-family:"Noto Sans TC";font-weight:900;font-size:24px;color:${C.orange};letter-spacing:2px;align-self:center}
.pick-list b{font-family:"Noto Serif TC";font-weight:900;font-size:42px;line-height:1.08;letter-spacing:3px}
.pick-list em{grid-column:2;font-style:normal;font-family:"Noto Sans TC";font-weight:900;font-size:25px;line-height:1.25;color:${C.gloss};letter-spacing:.8px}
.reasons,.checks{display:flex;flex-direction:column;gap:12px;margin-top:30px;position:relative;z-index:2}
.reasons div,.checks div{display:grid;grid-template-columns:68px 250px 1fr;align-items:center;gap:14px;border-left:8px solid ${C.orange};border-radius:8px;background:rgba(244,238,225,.68);box-shadow:inset 0 0 0 1px ${C.line};padding:13px 18px}
.reasons span,.checks span{font-family:"PlexMonoB";font-size:22px;color:${C.orange};letter-spacing:1px}
.reasons b,.checks b{font-family:"Noto Serif TC";font-weight:900;font-size:34px;letter-spacing:2px}
.reasons em{font-style:normal;font-family:"Noto Sans TC";font-weight:900;font-size:23px;line-height:1.25;color:${C.gloss};letter-spacing:.5px}
.call{font-family:"Noto Serif TC";font-weight:900;font-size:34px;line-height:1.32;letter-spacing:3px;border-left:8px solid ${C.orange};padding-left:22px;margin-top:30px;position:relative;z-index:2}
.small-call{font-size:31px;margin-top:28px}
.chain{display:grid;grid-template-columns:1fr 34px 1fr 34px 1fr 34px 1.25fr;align-items:center;gap:10px;margin-top:28px;position:relative;z-index:2}
.chain span,.chain b{height:70px;display:flex;align-items:center;justify-content:center;border-radius:8px;box-shadow:inset 0 0 0 1px ${C.line};background:rgba(244,238,225,.72);font-family:"Noto Sans TC";font-weight:900;font-size:25px;letter-spacing:1px;color:${C.gloss}}
.chain b{background:rgba(240,80,28,.1);box-shadow:inset 0 0 0 2px rgba(240,80,28,.55);color:${C.orange}}
.chain i{height:3px;background:${C.line};position:relative}
.chain i:after{content:"";position:absolute;right:-2px;top:-6px;border-left:12px solid ${C.line};border-top:7px solid transparent;border-bottom:7px solid transparent}
.score-list{display:flex;flex-direction:column;gap:10px;margin-top:28px;position:relative;z-index:2}
.score-row{display:grid;grid-template-columns:1fr 360px;gap:14px;align-items:center;padding:12px 16px;border-radius:8px;background:rgba(244,238,225,.74);box-shadow:inset 0 0 0 1px ${C.line}}
.stock{display:grid;grid-template-columns:auto 80px auto;column-gap:12px;row-gap:5px;align-items:baseline}
.stock b{font-family:"Noto Serif TC","Songti TC",serif;font-weight:900;font-size:41px;letter-spacing:4px;line-height:1}
.stock span{font-family:"PlexMonoB";font-size:20px;color:${C.micro};letter-spacing:.5px}
.stock i{font-style:normal;font-family:"Noto Sans TC";font-weight:900;font-size:17px;color:${C.orange};border:1.6px solid ${C.orange};border-radius:7px;padding:2px 8px}
.stock em{grid-column:1 / 4;font-style:normal;font-family:"Noto Sans TC";font-weight:900;font-size:20px;letter-spacing:.6px;color:${C.gloss};margin-top:1px}
.nums{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.nums div{border-left:3px solid ${C.line};padding-left:14px}
.nums span{display:block;font-family:"PlexMonoB";font-size:16px;letter-spacing:1px;color:${C.micro}}
.nums b{display:block;font-family:"Gloock",serif;font-size:40px;line-height:1;color:${C.orange};font-weight:400;margin-top:3px}
.checks div{grid-template-columns:190px 1fr}
.checks span{font-family:"Noto Serif TC";font-weight:900;font-size:34px;letter-spacing:3px}
.checks b{font-size:36px}
.week-bars{margin-top:24px;border-radius:8px;box-shadow:inset 0 0 0 1px ${C.line};background:rgba(244,238,225,.72);padding:16px 18px;position:relative;z-index:2}
.bar-title{display:flex;justify-content:space-between;align-items:baseline;margin-bottom:10px}
.bar-title span{font-family:"Noto Sans TC";font-weight:900;font-size:22px;letter-spacing:2px;color:${C.orange}}
.bar-title b{font-family:"PlexMonoB";font-size:18px;letter-spacing:1px;color:${C.micro}}
.week-bar{display:grid;grid-template-columns:86px 1fr 84px;gap:12px;align-items:center;margin-top:8px}
.week-bar span{font-family:"Noto Sans TC";font-weight:900;font-size:21px;letter-spacing:1px;color:${C.ink}}
.week-bar i{height:16px;border-radius:999px;background:${C.track};overflow:hidden}
.week-bar em{display:block;width:var(--w);height:100%;background:${C.orange};border-radius:999px}
.week-bar b{font-family:"PlexMonoB";font-size:20px;color:${C.orange};text-align:right}
.state-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-top:24px;position:relative;z-index:2}
.state-grid div{min-height:94px;border-radius:8px;box-shadow:inset 0 0 0 1px ${C.line};background:rgba(244,238,225,.72);padding:17px 18px}
.state-grid span{display:block;font-family:"Noto Sans TC";font-weight:900;font-size:22px;letter-spacing:2px;color:${C.orange}}
.state-grid b{display:block;margin-top:8px;font-family:"Noto Serif TC";font-weight:900;font-size:29px;line-height:1.15;letter-spacing:2px;color:${C.ink}}
.panel-title{font-family:"Noto Sans TC";font-weight:900;font-size:22px;letter-spacing:3px;color:${C.orange};margin-top:22px;position:relative;z-index:2}
.news-list{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:12px;position:relative;z-index:2}
.news-item{min-height:120px;border-radius:8px;background:rgba(244,238,225,.055);box-shadow:inset 0 0 0 1px rgba(244,238,225,.17);padding:15px 18px}
.news-item span{display:inline-flex;font-family:"PlexMonoB";font-size:17px;letter-spacing:1px;color:${C.orange};border:1.5px solid rgba(240,80,28,.8);border-radius:999px;padding:4px 10px}
.news-item b{display:block;margin-top:10px;font-family:"Noto Serif TC";font-weight:900;font-size:26px;line-height:1.13;letter-spacing:1.3px;color:${C.cream}}
.news-item em{display:block;margin-top:7px;font-style:normal;font-family:"Noto Sans TC";font-weight:700;font-size:19px;line-height:1.3;letter-spacing:.5px;color:rgba(244,238,225,.68)}
.ruler-title{margin-top:20px}
.ruler-list{display:flex;flex-direction:column;gap:10px;margin-top:12px;position:relative;z-index:2}
.ruler-item{display:grid;grid-template-columns:76px 220px 1fr;align-items:center;gap:14px;min-height:68px;border-radius:8px;background:rgba(244,238,225,.055);box-shadow:inset 0 0 0 1px rgba(244,238,225,.17);padding:12px 16px}
.ruler-item span{font-family:"PlexMonoB";font-size:24px;color:${C.orange};letter-spacing:1px}
.ruler-item b{font-family:"Gloock",serif;font-weight:400;font-size:32px;line-height:1;color:${C.cream};letter-spacing:0}
.ruler-item em{font-style:normal;font-family:"Noto Sans TC";font-weight:900;font-size:20px;line-height:1.26;letter-spacing:.4px;color:rgba(244,238,225,.72)}
.dark-call{font-family:"Noto Serif TC";font-weight:900;font-size:27px;line-height:1.28;letter-spacing:2.5px;color:${C.cream};border-left:8px solid ${C.orange};padding-left:18px;margin-top:20px;position:relative;z-index:2}
.wm{position:absolute;right:36px;bottom:38px;font-family:"Noto Serif TC","Songti TC",serif;font-weight:900;font-size:132px;letter-spacing:12px;color:rgba(35,32,27,.045);z-index:0}
.dark .wm{color:rgba(244,238,225,.05)}
.foot{margin-top:auto;padding-top:14px;border-top:1px solid ${C.line};font-family:"Noto Sans TC";font-weight:700;font-size:18px;letter-spacing:.4px;color:${C.micro};position:relative;z-index:2}
.dark .foot{border-top-color:rgba(244,238,225,.2);color:rgba(244,238,225,.5)}
</style></head><body>${cards.map((card) => card.html).join('\n')}</body></html>`

async function render(htmlPath) {
  const browser = await chromium.launch()
  const page = await browser.newPage({ deviceScaleFactor: 2, viewport: { width: 1280, height: 1550 } })
  await page.goto(pathToFileURL(htmlPath).href, { waitUntil: 'networkidle' })
  await page.evaluate(async () => {
    await Promise.all([
      document.fonts.load('900 108px "Noto Serif TC"'),
      document.fonts.load('900 82px "Noto Serif TC"'),
      document.fonts.load('44px "Gloock"'),
      document.fonts.load('20px "PlexMono"'),
      document.fonts.load('700 22px "PlexMonoB"'),
    ])
    await document.fonts.ready
  })
  await page.waitForTimeout(700)
  const checks = await page.evaluate(() => [...document.querySelectorAll('.card')].map((card, index) => {
    const foot = card.querySelector('.foot')
    const cr = card.getBoundingClientRect()
    const fr = foot?.getBoundingClientRect()
    return {
      index: index + 1,
      scrollHeight: card.scrollHeight,
      clientHeight: card.clientHeight,
      overflow: card.scrollHeight - card.clientHeight,
      footerBottomGap: fr ? cr.bottom - fr.bottom : null,
    }
  }))
  const bad = checks.filter((c) => c.overflow > 0 || c.footerBottomGap === null || c.footerBottomGap < 22)
  if (bad.length) throw new Error(`layout check failed: ${JSON.stringify(bad)}`)
  const sections = await page.$$('.card')
  for (let i = 0; i < sections.length; i += 1) {
    await sections[i].screenshot({
      path: resolve(__dirname, cards[i].file),
      type: 'jpeg',
      quality: 95,
    })
  }
  await sections[0].screenshot({
    path: resolve(__dirname, 'EP33-創意ASIC四檔回顧.jpg'),
    type: 'jpeg',
    quality: 95,
  })
  await browser.close()
  return checks
}

const htmlPath = resolve(__dirname, 'EP33-創意ASIC四檔回顧.html')
writeFileSync(htmlPath, html)
const checks = await render(htmlPath)
console.log(`wrote ${htmlPath}`)
for (const card of cards) console.log(`wrote ${resolve(__dirname, card.file)}`)
console.log(`wrote ${resolve(__dirname, 'EP33-創意ASIC四檔回顧.jpg')}`)
console.log(JSON.stringify(checks, null, 2))
