#!/usr/bin/env node
// EP39 本週族群榜卡（週三型單張代表個股榜 · 承 ep37/EP37-本週族群榜 版型 LOCK）
// 資料底：全市場週漲幅掃描 7/17→7/22（research.md §11 · fullmarket-weekly-scan.mjs）· 三個頭與口播 §1 對齊
import { writeFileSync } from 'fs'
import { resolve, dirname } from 'path'
import { fileURLToPath, pathToFileURL } from 'url'
import { chromium } from 'playwright'

const __dirname = dirname(fileURLToPath(import.meta.url))

// card-format-system §E.1：星期由日期算，禁手打
const wd = (dateStr) => {
  const names = ['日', '一', '二', '三', '四', '五', '六']
  const [y, m, d] = dateStr.split('-').map(Number)
  return `${dateStr}（${names[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]}）`
}
const D0 = '2026-07-17'
const D1 = '2026-07-22'

const strong = [
  { no: '01', nm: '樺漢', tg: '工控', pct: '24.1', w: 100 },
  { no: '02', nm: '凌華', tg: '工控', pct: '21.3', w: 88 },
  { no: '03', nm: '緯穎', tg: '組裝', pct: '19.0', w: 79 },
  { no: '04', nm: '緯創', tg: '組裝', pct: '18.0', w: 75 },
  { no: '05', nm: '景碩', tg: 'ABF', pct: '14.9', w: 62 },
  { no: '06', nm: '欣興', tg: 'ABF', pct: '14.2', w: 59 },
  { no: '07', nm: '南電', tg: 'ABF', pct: '13.5', w: 56 },
]
const weak = [
  { nm: '廣達', tg: '組裝', pct: '1.1', sign: '+', w: 28 },
  { nm: '中美晶', tg: '半導', otc: true, pct: '0.6', sign: '−', w: 15 },
  { nm: '統一', tg: '食品', pct: '4.0', sign: '−', w: 100 },
]

const rows = [
  ...strong.map((r) => `    <div class="r"><span class="no">${r.no}</span><span class="nm">${r.nm}</span><span class="tg">${r.tg}</span><span class="bar"><i style="width:${r.w}%"></i></span><span class="pct"><s>+</s>${r.pct}</span></div>`),
  ...weak.map((r) => `    <div class="r dn"><span class="no">—</span><span class="nm">${r.nm}</span><span class="tg">${r.otc ? '<b>櫃</b>' : ''}${r.tg}</span><span class="bar"><i style="width:${r.w}%"></i></span><span class="pct"><s>${r.sign}</s>${r.pct}</span></div>`),
].join('\n')

const html = `<!DOCTYPE html><html lang="zh-Hant"><head><meta charset="utf-8"><style>
@import url('https://fonts.googleapis.com/css2?family=Noto+Serif+TC:wght@700;900&family=Noto+Sans+TC:wght@500;700;900&display=swap');
@font-face{font-family:'Gloock';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/Gloock-Regular.ttf');}
@font-face{font-family:'PlexMono';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/IBMPlexMono-Regular.ttf');}
@font-face{font-family:'PlexMonoB';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/IBMPlexMono-Bold.ttf');}
:root{--cream:#F4EEE1;--ink:#23201B;--o:#F0501C;--micro:#A99A86;--line:#D8CDBA;--gloss:#6F665B;--gray:#C9BEAA;--track:#E4DACA;}
*{margin:0;padding:0;box-sizing:border-box}
body{background:#cfc8ba;font-family:"Noto Sans TC",sans-serif;padding:40px}
.card{width:1080px;height:1080px;background:var(--cream);color:var(--ink);position:relative;overflow:hidden;padding:58px 70px;display:flex;flex-direction:column}
.wm{position:absolute;left:0;right:0;top:46%;text-align:center;font-family:"Noto Serif TC",serif;font-weight:900;font-size:122px;letter-spacing:16px;text-indent:16px;color:rgba(35,32,27,.045);z-index:0}
.meta{display:flex;justify-content:space-between;align-items:baseline;font-family:'PlexMono',monospace;font-size:20px;color:var(--micro);letter-spacing:1px;z-index:3}
.meta b{font-family:"Noto Sans TC";font-weight:900;color:var(--ink);letter-spacing:2px}
.chap{font-family:"Noto Serif TC","Songti TC",serif;font-weight:900;font-size:58px;letter-spacing:6px;margin-top:26px;z-index:3;display:flex;align-items:baseline;gap:18px;white-space:nowrap}
.chap .ix{color:var(--o);font-family:'PlexMono';font-size:34px;font-weight:400;letter-spacing:0}
.sub{font-family:"Noto Serif TC",serif;font-weight:700;font-size:27px;letter-spacing:1px;color:var(--gloss);margin-top:16px;line-height:1.5;z-index:3}
.rank{margin-top:22px;z-index:3;display:flex;flex-direction:column;gap:1px}
.r{display:flex;align-items:center;height:49px}
.r .no{font-family:'PlexMono';font-size:21px;color:var(--micro);width:46px;flex:none;letter-spacing:1px}
.r .nm{font-family:"Noto Serif TC","Songti TC",serif;font-weight:900;font-size:36px;letter-spacing:3px;width:172px;flex:none;white-space:nowrap}
.r .tg{font-family:'PlexMono';font-size:18px;color:var(--micro);width:96px;flex:none}
.r .tg b{font-family:"Noto Sans TC";font-size:16px;color:var(--o);margin-right:4px}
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
.foot{margin-top:10px;padding-top:9px;border-top:1px solid var(--line);display:grid;grid-template-columns:minmax(0,1fr) auto;grid-template-rows:auto auto;align-items:center;font-family:'PlexMono';font-size:16px;color:var(--micro);letter-spacing:.3px;z-index:3;column-gap:20px;row-gap:7px}
.foot span{white-space:nowrap}.foot .legend{grid-column:1;grid-row:1}.foot .scope{grid-column:2;grid-row:1}.foot .disclaimer{grid-column:1;grid-row:2}.foot .source{grid-column:2;grid-row:2}.foot b{font-family:'PlexMonoB';color:var(--gloss)}
</style></head><body>
<div class="card" id="card"><div class="wm">韭菜之聲</div>
  <div class="meta"><span><b>韭菜之聲</b> EP.39</span><span>本週族群榜 · 截至 <b style="font-family:'PlexMonoB';color:var(--ink)">${wd(D1)}</b></span></div>
  <div class="chap"><span class="ix">①</span> 三個頭領軍，工控跑最前</div>
  <div class="sub">緯穎緯創欣興南電同一天收漲停，但這週漲最兇的另有其人：樺漢排全市場第二，凌華研華一排工控股跟在後面。錢在補漲，也在換位。</div>
  <div class="rank">
${rows}
  </div>
  <div class="quote"><div class="big">補</div><div class="qx"><div class="h">上週先噴的在休息，錢轉進還沒噴的三條線。</div><div class="p">能不能從補漲變成漲，看三件事：外資明天還買不買、台積電守不守得住 2400、量能縮不縮。</div></div></div>
  <div class="foot"><span class="legend">橘＝強勢代表 · 灰＝壓力代表 ·「櫃」＝上櫃</span><span class="scope">代表股，非完整排行</span><span class="disclaimer">觀念分享 · 非投資建議</span><span class="source">收盤價 ${wd(D0)}→${wd(D1)} · 資料 <b>TWSE / TPEx</b></span></div>
</div>
</body></html>`

async function renderCard(htmlPath, imagePath, selector = '.card') {
  const browser = await chromium.launch()
  const page = await browser.newPage({ deviceScaleFactor: 2, viewport: { width: 1280, height: 1900 } })
  await page.goto(pathToFileURL(htmlPath).href, { waitUntil: 'networkidle' })
  await page.evaluate(async () => {
    await document.fonts.load('900 58px "Noto Serif TC"')
    await document.fonts.load('900 36px "Noto Serif TC"')
    await document.fonts.ready
  })
  await page.waitForTimeout(700)
  const check = await page.evaluate((sel) => {
    const card = document.querySelector(sel)
    const rank = card?.querySelector('.rank')
    const foot = card?.querySelector('.foot')
    if (!card || !rank || !foot) return null
    // §E.1 QA 斷言：掃出所有 YYYY-MM-DD(Www)，重算星期，不一致＝render fail
    const names = ['日', '一', '二', '三', '四', '五', '六']
    const badDates = []
    for (const m of card.textContent.matchAll(/(\d{4})-(\d{2})-(\d{2})（(?:星期)?([一二三四五六日])）/g)) {
      const real = names[new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).getUTCDay()]
      if (real !== m[4]) badDates.push(`${m[0]} 實為 (${real})`)
    }
    const cr = card.getBoundingClientRect(); const fr = foot.getBoundingClientRect()
    const metaRight = card.querySelector('.meta span:last-child').getBoundingClientRect()
    const chapRect = card.querySelector('.chap').getBoundingClientRect()
    const overflow = metaRight.right > cr.right - 60 || chapRect.right > cr.right - 60
    return { cardHeight: cr.height, rows: rank.children.length, footBottomGap: cr.bottom - fr.bottom, badDates, metaOverflow: overflow }
  }, selector)
  if (!check || check.cardHeight !== 1080 || check.footBottomGap < 0 || check.badDates.length || check.metaOverflow) throw new Error(`layout check failed: ${JSON.stringify(check)}`)
  const card = await page.$(selector)
  await card.screenshot({ path: imagePath, type: 'jpeg', quality: 95 })
  await browser.close()
  return check
}

const htmlPath = resolve(__dirname, 'EP39-本週族群榜-2026-07-22.html')
const imagePath = resolve(__dirname, 'EP39-本週族群榜-2026-07-22.jpg')
writeFileSync(htmlPath, html)
const check = await renderCard(htmlPath, imagePath)
console.log(`wrote ${imagePath}`)
console.log(JSON.stringify(check))
