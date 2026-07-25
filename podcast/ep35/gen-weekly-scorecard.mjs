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
  down: '#9a8f7e',
}

const pct = (v, digits = 2) =>
  `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(digits)}`

const scoreGroups = [
  {
    title: '下半年 A 級',
    post: '貼文 5/28',
    src: '來源：下半年 A 級飆股',
    rows: [
      { n: '緯創', c: '3231', ret: -2.0067, hold: true, tag: '真重疊｜A級' },
      { n: '技嘉', c: '2376', ret: -4.4223, hold: true },
      { n: '宏捷科', c: '8086', ret: -17.5074, hold: true },
    ],
  },
  {
    title: 'NVIDIA / AMD 真重疊',
    post: '貼文 5/25',
    src: '來源：來台投資供應鏈交集',
    rows: [
      { n: '英業達', c: '2356', ret: -4.0580, hold: true },
      { n: '緯穎', c: '6669', ret: -7.2097 },
      { n: '營邦', c: '3693', ret: -16.5329 },
    ],
  },
  {
    title: '創意供應鏈 / 創意圖卡',
    post: '貼文 5/23',
    src: '來源：創意 ASIC 供應鏈',
    rows: [
      { n: '景碩', c: '3189', ret: 13.8998 },
      { n: '南電', c: '8046', ret: 17.7999, exited: true },
      { n: '日月光', c: '3711', ret: 5.4696 },
      { n: '欣興', c: '3037', ret: -15.2189 },
    ],
  },
]

const sourceRows = [
  ['code', 'name', 'post_date', 'start_date', 'start_open_adj', 'end_date', 'end_close_adj', 'ret_pct', 'note'],
  ['3231', '緯創', '2026-05-25', '2026-05-26', '149.5000', '2026-07-08', '146.5000', '-2.0067', '真重疊｜A級；TWSE STOCK_DAY close 146.50'],
  ['2376', '技嘉', '2026-05-28', '2026-05-29', '350.5000', '2026-07-08', '335.0000', '-4.4223', 'TWSE STOCK_DAY close 335.00'],
  ['8086', '宏捷科', '2026-05-28', '2026-05-29', '168.5000', '2026-07-08', '139.0000', '-17.5074', 'TWSE MIS close snapshot 139.00; TPEx tradingStock monthly table not yet updated at render time'],
  ['2356', '英業達', '2026-05-25', '2026-05-26', '69.0000', '2026-07-08', '66.2000', '-4.0580', 'TWSE STOCK_DAY close 66.20'],
  ['6669', '緯穎', '2026-05-25', '2026-05-26', '5442.3813', '2026-07-08', '5050.0000', '-7.2097', 'TWSE STOCK_DAY close 5050.00'],
  ['3693', '營邦', '2026-05-25', '2026-05-26', '623.0000', '2026-07-08', '520.0000', '-16.5329', 'TWSE MIS close snapshot 520.00; TPEx tradingStock monthly table not yet updated at render time'],
  ['3189', '景碩', '2026-05-23', '2026-05-25', '662.8634', '2026-07-08', '755.0000', '13.8998', 'TWSE STOCK_DAY close 755.00'],
  ['8046', '南電', '2026-05-23', '2026-05-25', '938.0314', '2026-07-08', '1105.0000', '17.7999', '已下車；TWSE STOCK_DAY close 1105.00'],
  ['3711', '日月光', '2026-05-23', '2026-05-25', '592.5876', '2026-07-08', '625.0000', '5.4696', 'TWSE STOCK_DAY close 625.00'],
  ['3037', '欣興', '2026-05-23', '2026-05-25', '1017.9158', '2026-07-08', '863.0000', '-15.2189', 'TWSE STOCK_DAY close 863.00; MIS cross-check 863.00'],
]

const allRows = scoreGroups.flatMap((group) => group.rows)
const redCount = allRows.filter((row) => row.ret > 0).length
const greenCount = allRows.length - redCount
const best = [...allRows].sort((a, b) => b.ret - a.ret)[0]
const worst = [...allRows].sort((a, b) => a.ret - b.ret)[0]

const scoreRet = (v) =>
  `<span class="ret ${v >= 0 ? 'up' : 'down'}">${pct(v)}<small>%</small></span>`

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
.grp{margin-top:18px}
.gh{display:flex;align-items:baseline;gap:16px;padding-left:16px;border-left:8px solid ${C.orange}}
.gt{font-weight:900;font-size:44px;letter-spacing:1px}
.gp{font-weight:700;font-size:22px;color:${C.gloss};letter-spacing:.5px}
.gsrc{font-weight:500;font-size:21px;color:${C.micro};letter-spacing:.5px;margin:8px 0 4px 24px}
.tr{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:8px 4px;border-bottom:1px solid ${C.line}}
.tn{display:flex;align-items:center;gap:13px;font-weight:900;font-size:46px;letter-spacing:1px}
.tc{font-weight:500;font-size:22px;color:${C.micro};letter-spacing:.5px}
.ttag{font-weight:900;font-size:18px;color:#fff;background:${C.orange};border-radius:7px;padding:6px 12px;letter-spacing:.5px}
.thold{font-weight:700;font-size:18px;color:${C.gloss};border:1.5px solid ${C.line};border-radius:7px;padding:4px 12px;letter-spacing:1px}
.texit{font-weight:900;font-size:18px;color:${C.orange};border:1.8px solid ${C.orange};border-radius:7px;padding:4px 12px;letter-spacing:1px}
.ret{font-weight:900;font-size:52px;line-height:.95;letter-spacing:0}.ret small{font-size:30px}
.ret.up{color:${C.orange}}.ret.down{color:${C.down}}
.legend{margin-top:auto;padding-top:14px;border-top:1px solid ${C.line};text-align:center}
.lgpill{margin-bottom:7px;display:flex;justify-content:center;gap:10px}.lgpill .b{font-weight:700;font-size:17px;color:${C.gloss};border:1.5px solid ${C.line};border-radius:7px;padding:3px 12px;letter-spacing:1px}.lgpill .x{font-weight:900;color:${C.orange};border-color:${C.orange}}
.lg1{font-weight:700;font-size:21px;color:${C.ink};line-height:1.36}
.lg2{font-weight:500;font-size:18px;color:${C.micro};letter-spacing:1px;margin-top:6px}
</style></head><body>
<div class="card"><div class="layer">
  <div class="eb">隔日開盤起算 ｜ 重複點名只算最早那次 ｜ 截至 2026/7/8</div>
  <div class="title">每週對帳單</div>
  <div class="summary"><b>${redCount} 紅 ${greenCount} 綠</b> · 最強 ${best.n} ${pct(best.ret)} / 最弱 ${worst.n} ${pct(worst.ret)}</div>
  <div class="hr"></div>
  ${scoreGroups.map(scoreGroup).join('')}
  <div class="legend">
    <div class="lgpill"><span class="b">持倉</span><span class="b x">已下車</span></div>
    <div class="lg1">持倉＝我已自行建倉的部位；已下車＝已揭露出場，利益揭露、非買賣建議</div>
    <div class="lg2">未扣成本 · 陪跑非帶單 · 過去績效不代表未來 · 非投資建議</div>
  </div>
  <div class="wm">韭菜之聲</div>
</div></div>
</body></html>`

async function renderCard(htmlPath, imagePath, selector = '.card') {
  const browser = await chromium.launch()
  const page = await browser.newPage({ deviceScaleFactor: 2, viewport: { width: 1280, height: 1900 } })
  await page.goto(pathToFileURL(htmlPath).href, { waitUntil: 'networkidle' })
  await page.evaluate(async () => {
    await document.fonts.load('900 104px "Noto Sans TC"')
    await document.fonts.load('900 52px "Noto Sans TC"')
    await document.fonts.ready
  })
  await page.waitForTimeout(700)
  const check = await page.evaluate((sel) => {
    const card = document.querySelector(sel)
    const layer = card?.querySelector('.layer')
    const legend = card?.querySelector('.legend')
    if (!card || !layer || !legend) return null
    const cr = card.getBoundingClientRect()
    const lr = layer.getBoundingClientRect()
    const gr = legend.getBoundingClientRect()
    return {
      cardHeight: cr.height,
      layerScrollHeight: layer.scrollHeight,
      layerClientHeight: layer.clientHeight,
      layerOverflow: layer.scrollHeight - layer.clientHeight,
      legendBottomGap: cr.bottom - gr.bottom,
      layerBottomGap: cr.bottom - lr.bottom,
    }
  }, selector)
  if (!check || check.layerOverflow > 0 || check.legendBottomGap < 25) {
    throw new Error(`layout check failed: ${JSON.stringify(check)}`)
  }
  const card = await page.$(selector)
  if (!card) throw new Error(`missing selector ${selector}`)
  await card.screenshot({ path: imagePath, type: 'jpeg', quality: 95 })
  await browser.close()
  return check
}

mkdirSync(outDir, { recursive: true })

const scoreHtmlPath = resolve(outDir, 'EP35-每週對帳單-2026-07-08.html')
const scoreImagePath = resolve(outDir, 'EP35-每週對帳單-2026-07-08.jpg')
const dataPath = resolve(outDir, 'weekly-scorecard-2026-07-08-data.csv')

writeFileSync(scoreHtmlPath, scoreHtml)
writeFileSync(dataPath, `${sourceRows.map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(',')).join('\n')}\n`)

const check = await renderCard(scoreHtmlPath, scoreImagePath)

console.log(`wrote ${scoreHtmlPath}`)
console.log(`wrote ${scoreImagePath}`)
console.log(`wrote ${dataPath}`)
console.log(JSON.stringify({ redCount, greenCount, best, worst, check }, null, 2))
