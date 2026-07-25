// @ts-check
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
  gray: '#8C8478',
  down: '#9a8f7e',
}

const pct = (v, digits = 1) =>
  `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(digits)}`

const scoreGroups = [
  {
    title: '下半年 A 級',
    post: '貼文 5/28',
    src: '來源：下半年 A 級飆股',
    rows: [
      { n: '緯創', c: '3231', ret: 6.02, hold: true, tag: '真重疊｜A級' },
      { n: '技嘉', c: '2376', ret: -1.85, hold: true },
      { n: '宏捷科', c: '8086', ret: -11.28, hold: true },
    ],
  },
  {
    title: 'NVIDIA / AMD 真重疊',
    post: '貼文 5/25',
    src: '來源：來台投資供應鏈交集',
    rows: [
      { n: '英業達', c: '2356', ret: -3.48, hold: true },
      { n: '緯穎', c: '6669', ret: -17.23 },
      { n: '營邦', c: '3693', ret: -19.58 },
    ],
  },
  {
    title: '創意供應鏈 / 創意圖卡',
    post: '貼文 5/23',
    src: '來源：創意 ASIC 供應鏈',
    rows: [
      { n: '景碩', c: '3189', ret: 34.19 },
      { n: '南電', c: '8046', ret: 26.06, exited: true },
      { n: '日月光', c: '3711', ret: 13.71 },
      { n: '欣興', c: '3037', ret: 4.90 },
    ],
  },
]

const scoreRet = (v) =>
  `<span class="ret ${v >= 0 ? 'up' : 'down'}">${pct(v, 2)}<small>%</small></span>`

const scoreRow = (r) => `<div class="tr">
  <div class="tn">${r.n}<span class="tc">${r.c}</span>${r.tag ? `<span class="ttag">${r.tag}</span>` : ''}${r.hold ? '<span class="thold">持倉</span>' : ''}${r.exited ? '<span class="texit">已下車</span>' : ''}</div>
  <div class="tv">${scoreRet(r.ret)}</div>
</div>`

const scoreGroup = (g) => `<div class="grp">
  <div class="gh"><span class="gt">${g.title}</span><span class="gp">${g.post}</span></div>
  <div class="gsrc">${g.src}</div>
  ${g.rows.map(scoreRow).join('')}
</div>`

const scoreHtml = `<!DOCTYPE html><html lang="zh-Hant"><head><meta charset="utf-8"><style>
@import url('https://fonts.googleapis.com/css2?family=Noto+Sans+TC:wght@400;500;700;900&display=swap');
*{margin:0;padding:0;box-sizing:border-box}
body{background:#cfc8ba;font-family:"Noto Sans TC","PingFang TC",sans-serif;padding:40px}
.card{width:1080px;height:1654px;background:${C.cream};color:${C.ink};position:relative;overflow:hidden}
.layer{padding:60px 64px;height:100%;display:flex;flex-direction:column;position:relative;z-index:2}
.wm{position:absolute;left:0;right:0;top:46%;text-align:center;font-weight:900;font-size:150px;letter-spacing:14px;text-indent:14px;color:rgba(35,32,27,.05);z-index:0}
.eb{font-weight:900;font-size:24px;color:${C.orange};letter-spacing:.5px;line-height:1.5}
.title{font-weight:900;font-size:104px;letter-spacing:2px;line-height:1;margin-top:8px;padding-left:22px;border-left:13px solid ${C.orange}}
.summary{font-weight:900;font-size:28px;color:${C.gloss};letter-spacing:1px;margin-top:18px}
.summary b{color:${C.orange}}
.hr{height:4px;background:${C.orange};margin:18px 0 6px}
.grp{margin-top:19px}
.gh{display:flex;align-items:baseline;gap:16px;padding-left:16px;border-left:8px solid ${C.orange}}
.gt{font-weight:900;font-size:44px;letter-spacing:1px}
.gp{font-weight:700;font-size:22px;color:${C.gloss};letter-spacing:.5px}
.gsrc{font-weight:500;font-size:21px;color:${C.micro};letter-spacing:.5px;margin:8px 0 4px 24px}
.tr{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:9px 4px;border-bottom:1px solid ${C.line}}
.tn{display:flex;align-items:center;gap:13px;font-weight:900;font-size:46px;letter-spacing:1px}
.tc{font-weight:500;font-size:22px;color:${C.micro};letter-spacing:.5px}
.ttag{font-weight:900;font-size:18px;color:#fff;background:${C.orange};border-radius:7px;padding:6px 12px;letter-spacing:.5px}
.thold{font-weight:700;font-size:18px;color:${C.gloss};border:1.5px solid ${C.line};border-radius:7px;padding:4px 12px;letter-spacing:1px}
.texit{font-weight:900;font-size:18px;color:${C.orange};border:1.8px solid ${C.orange};border-radius:7px;padding:4px 12px;letter-spacing:1px}
.ret{font-weight:900;font-size:52px;line-height:.95;letter-spacing:0}.ret small{font-size:30px}
.ret.up{color:${C.orange}}.ret.down{color:${C.down}}
.legend{margin-top:auto;padding-top:14px;border-top:1px solid ${C.line};text-align:center}
.lgpill{margin-bottom:7px}.lgpill .b{font-weight:700;font-size:17px;color:${C.gloss};border:1.5px solid ${C.line};border-radius:7px;padding:3px 12px;letter-spacing:1px}
.lg1{font-weight:700;font-size:21px;color:${C.ink};line-height:1.36}
.lg2{font-weight:500;font-size:18px;color:${C.micro};letter-spacing:1px;margin-top:8px}
</style></head><body>
<div class="card"><div class="layer">
  <div class="eb">隔日開盤起算 ｜ 重複點名只算最早那次 ｜ 截至 2026/6/30</div>
  <div class="title">每週對帳單</div>
  <div class="summary"><b>5 紅 5 綠</b> · 最強 景碩 +34.19 / 最弱 營邦 −19.58</div>
  <div class="hr"></div>
  ${scoreGroups.map(scoreGroup).join('')}
  <div class="legend">
    <div class="lgpill"><span class="b">持倉</span></div>
    <div class="lg1">＝ 我已自行建倉的部位，利益揭露、非買賣建議，進出與停損紀律見本集 Podcast</div>
    <div class="lg2">未扣成本 · 陪跑非帶單 · 過去績效不代表未來 · 非投資建議</div>
  </div>
  <div class="wm">韭菜之聲</div>
</div></div>
</body></html>`

const sectorRows = [
  { n: '南亞', tag: '塑膠', ret: 23.6 },
  { n: '緯穎', tag: 'AI server', ret: 17.6 },
  { n: '聯發科', tag: '半導體', ret: 11.7 },
  { n: '日月光', tag: '封測', ret: 11.2 },
  { n: '台積電', tag: '半導體', ret: 7.1 },
  { n: '技嘉', tag: 'AI server', ret: 5.6 },
  { n: '旺宏', tag: '記憶體', ret: -11.7 },
  { n: '華邦電', tag: '記憶體', ret: -8.0 },
  { n: '南亞科', tag: '記憶體', ret: -6.2 },
]

const maxAbs = Math.max(...sectorRows.map((r) => Math.abs(r.ret)))
const sectorRow = (r, i) => `<div class="r ${r.ret < 0 ? 'dn' : ''}">
  <span class="no">${r.ret < 0 ? '—' : String(i + 1).padStart(2, '0')}</span>
  <span class="nm">${r.n}</span>
  <span class="tg">${r.tag}</span>
  <span class="bar"><i style="width:${Math.max(18, Math.abs(r.ret) / maxAbs * 100).toFixed(0)}%"></i></span>
  <span class="pct"><s>${r.ret >= 0 ? '+' : '−'}</s>${Math.abs(r.ret).toFixed(1)}</span>
</div>`

const sectorHtml = `<!DOCTYPE html><html lang="zh-Hant"><head><meta charset="utf-8"><style>
@import url('https://fonts.googleapis.com/css2?family=Noto+Serif+TC:wght@700;900&family=Noto+Sans+TC:wght@500;700;900&display=swap');
@font-face{font-family:'Gloock';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/Gloock-Regular.ttf');}
@font-face{font-family:'PlexMono';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/IBMPlexMono-Regular.ttf');}
@font-face{font-family:'PlexMonoB';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/IBMPlexMono-Bold.ttf');}
:root{--cream:${C.cream};--ink:${C.ink};--o:${C.orange};--micro:${C.micro};--line:${C.line};--gloss:${C.gloss};--gray:#C9BEAA;--track:${C.track};}
*{margin:0;padding:0;box-sizing:border-box}
body{background:#cfc8ba;font-family:"Noto Sans TC",sans-serif;padding:40px}
.card{width:1080px;height:1080px;background:var(--cream);color:var(--ink);position:relative;overflow:hidden;padding:58px 70px;display:flex;flex-direction:column}
.wm{position:absolute;left:0;right:0;top:46%;text-align:center;font-family:"Noto Serif TC",serif;font-weight:900;font-size:122px;letter-spacing:16px;text-indent:16px;color:rgba(35,32,27,.045);z-index:0}
.meta{display:flex;justify-content:space-between;align-items:baseline;font-family:'PlexMono',monospace;font-size:20px;color:var(--micro);letter-spacing:1px;z-index:3}
.meta b{font-family:"Noto Sans TC";font-weight:900;color:var(--ink);letter-spacing:2px}
.chap{font-family:"Noto Serif TC","Songti TC",serif;font-weight:900;font-size:62px;letter-spacing:9px;margin-top:26px;z-index:3;display:flex;align-items:baseline;gap:18px}
.chap .ix{color:var(--o);font-family:'PlexMono';font-size:34px;font-weight:400}
.sub{font-family:"Noto Serif TC",serif;font-weight:700;font-size:27px;letter-spacing:1px;color:var(--gloss);margin-top:16px;line-height:1.5;z-index:3}
.rank{margin-top:22px;z-index:3;display:flex;flex-direction:column;gap:1px}
.r{display:flex;align-items:center;height:55px}
.r .no{font-family:'PlexMono';font-size:21px;color:var(--micro);width:46px;flex:none;letter-spacing:1px}
.r .nm{font-family:"Noto Serif TC","Songti TC",serif;font-weight:900;font-size:38px;letter-spacing:3px;width:172px;flex:none;white-space:nowrap}
.r .tg{font-family:'PlexMono';font-size:18px;color:var(--micro);width:96px;flex:none}
.r .bar{flex:1;height:13px;background:var(--track);border-radius:7px;position:relative;margin:0 22px}
.r .bar i{position:absolute;left:0;top:0;bottom:0;border-radius:7px;background:var(--o)}
.r.dn .bar i{background:var(--gray)}
.r .pct{font-family:'Gloock',serif;font-size:46px;color:var(--o);width:128px;flex:none;text-align:right;white-space:nowrap}
.r .pct s{font-size:26px;text-decoration:none;vertical-align:2px}
.r.dn .nm{color:var(--gloss)}.r.dn .pct{color:var(--gloss)}
.quote{margin-top:auto;display:flex;align-items:flex-start;gap:24px;z-index:3;padding-top:14px}
.quote .big{font-family:"Noto Serif TC","Songti TC",serif;font-weight:900;font-size:108px;line-height:.82;color:var(--o);flex:none}
.quote .qx .h{font-family:"Noto Serif TC",serif;font-weight:700;font-size:34px;letter-spacing:2px}
.quote .qx .p{font-family:'PlexMono';font-size:20px;color:var(--gloss);line-height:1.55;margin-top:10px;letter-spacing:.3px}
.foot{margin-top:20px;padding-top:16px;border-top:1px solid var(--line);display:flex;justify-content:space-between;font-family:'PlexMono';font-size:17px;color:var(--micro);letter-spacing:.5px;z-index:3}
.foot b{font-family:'PlexMonoB';color:var(--gloss)}
</style></head><body>
<div class="card"><div class="wm">韭菜之聲</div>
  <div class="meta"><span><b>韭菜之聲</b> EP.33</span><span>本週族群榜 · 6/26→7/1 · 截至 <b style="font-family:'PlexMonoB';color:var(--ink)">7/1</b></span></div>
  <div class="chap"><span class="ix">①</span> 本週領軍，是塑膠</div>
  <div class="sub">外資手翻了，但錢沒有平均回來。塑膠先噴，ABF 和半導體修復半邊，記憶體被打回去。</div>
  <div class="rank">${sectorRows.map(sectorRow).join('')}</div>
  <div class="quote"><div class="big">轉</div><div class="qx"><div class="h">線，不是普漲。</div><div class="p">續航看三件事：南亞明天不能開低殺、ABF 拉回不破、台積續穩外資續買。記憶體上週像卡位，今天法人一起倒。</div></div></div>
  <div class="foot"><span>橘＝本週接棒（塑膠／ABF／AI修復）· 灰＝掉隊（記憶體）</span><span>收盤價 6/26→7/1 · 資料 <b>TWSE / FinMind</b></span></div>
</div>
</body></html>`

async function renderCard(htmlPath, imagePath, selector = '.card') {
  const browser = await chromium.launch()
  const page = await browser.newPage({ deviceScaleFactor: 2, viewport: { width: 1280, height: 1900 } })
  await page.goto(pathToFileURL(htmlPath).href, { waitUntil: 'networkidle' })
  await page.evaluate(async () => {
    await document.fonts.ready
  })
  await page.waitForTimeout(700)
  const card = await page.$(selector)
  if (!card) throw new Error(`missing selector ${selector}`)
  await card.screenshot({ path: imagePath, type: 'jpeg', quality: 95 })
  await browser.close()
}

mkdirSync(outDir, { recursive: true })

const scoreHtmlPath = resolve(outDir, 'EP33-每週對帳單-2026-06-30.html')
const scoreImagePath = resolve(outDir, 'EP33-每週對帳單-2026-06-30.jpg')
const sectorHtmlPath = resolve(outDir, 'EP33-本週族群榜.html')
const sectorImagePath = resolve(outDir, 'EP33-本週族群榜.jpg')

writeFileSync(scoreHtmlPath, scoreHtml)
writeFileSync(sectorHtmlPath, sectorHtml)

await renderCard(scoreHtmlPath, scoreImagePath)
await renderCard(sectorHtmlPath, sectorImagePath)

console.log(`wrote ${scoreImagePath}`)
console.log(`wrote ${sectorImagePath}`)
