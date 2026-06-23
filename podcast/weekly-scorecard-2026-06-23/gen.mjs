// @ts-check
// 韭菜之聲 · 本週對帳單(追蹤池 10 檔 · 截至 6/23) · 沿用 DESIGN LOCK
import { writeFileSync, mkdirSync } from 'node:fs'
mkdirSync('/Users/chenkuichen/app/test/.tmp/scorecard', { recursive: true })
const O='#F0501C', INK='#23201B', CREAM='#F4EEE1', MICRO='#A99A86', GLOSS='#6F665B', LINE='#D8CDBA'
const DOWN='#9a8f7e' // 跌=灰(漲橘跌灰)
const S=1080
const head=(p)=>`<div class="meta"><span><b>韭菜之聲</b> · 本週對帳單</span><span class="pg">${p} / 03</span></div>`
const foot=(l)=>`<div class="foot"><span>${l}</span><span>觀念分享 · 非投資建議</span></div>`
const wm=`<div class="wm">韭菜之聲</div>`
// 已驗證資料(adj 還原 · 截至 6/23 · 起算=加入日後首交易日開盤)
const rows=[
  ["日月光投控","3711","PER","主攻",10.7],
  ["景碩","3189","P/S","主攻",9.5],
  ["緯創","3231","P/S","主攻",6.7],
  ["英業達","2356","PER","Radar",1.1],
  ["技嘉","2376","PER","主攻",-1.6],
  ["南電","8046","P/S","Watch",-3.3],
  ["欣興","3037","P/S","主攻",-4.5],
  ["宏捷科","8086","PER","Watch",-8.6],
  ["緯穎","6669","PER","Watch",-16.4],
  ["營邦","3693","P/S","Radar",-23.3],
]
const sign=(v)=>`<span class="ret" style="color:${v>0?O:DOWN}">${v>0?'+':''}${v.toFixed(1)}<small>%</small></span>`
const cards=[]

// 01 封面
cards.push(`<div class="card"><div class="layer">
  ${head('01')}
  <div class="eb">追蹤池對帳 · 截至 6/23</div>
  <div class="chap">攤開帳本，<span class="o">4 紅 6 綠</span>。</div>
  <div class="hook">不挑好看的講。10 檔追蹤股，<b>4 紅 6 綠、勝率 40%</b>，平均 <b class="dn">−3.0%</b>。</div>
  <div class="kpis">
    <div class="kpi"><div class="kl">平均報酬</div><div class="kv dn">−3.0<small>%</small></div></div>
    <div class="kpi"><div class="kl">最佳 · 日月光</div><div class="kv up">+10.7<small>%</small></div></div>
    <div class="kpi"><div class="kl">最差 · 營邦</div><div class="kv dn">−23.3<small>%</small></div></div>
  </div>
  <div class="punch">真實勝率才有參考價值。<span class="o">敢攤的帳,才看得出選股有沒有料。</span></div>
  ${wm}${foot('固定 10 檔 · 各加入日起算之簡單平均 · 還原息值')}
</div></div>`)

// 02 明細
cards.push(`<div class="card"><div class="layer">
  ${head('02')}
  <div class="chap2">10 檔，<span class="o">逐隻交代。</span></div>
  <div class="sub2">加入日(5/23~5/28)→ 本週收盤 · 漲橘跌灰</div>
  <div class="tbl">
  ${rows.map(r=>`<div class="tr"><div class="tn">${r[0]}<span class="tc">${r[1]}</span></div><div class="tg">${r[2]} · ${r[3]}</div><div class="tv">${sign(r[4])}</div></div>`).join('')}
  </div>
  ${wm}${foot('FinMind 6/23 收盤 · 還原息值 · 過去不代表未來')}
</div></div>`)

// 03 紀律回顧
cards.push(`<div class="card"><div class="layer">
  ${head('03')}
  <div class="chap2">分級，<span class="o">有沒有用？</span></div>
  <div class="sub2">把 10 檔按我們當初的標籤拆兩堆,平均報酬:</div>
  <div class="cmp">
    <div class="cbox up"><div class="ct">標「主攻」5 檔</div><div class="cv" style="color:${O}">+4.2<small>%</small></div><div class="cn">日月光 · 景碩 · 緯創撐住</div></div>
    <div class="cbox"><div class="ct">標「Watch / Radar」5 檔</div><div class="cv" style="color:${DOWN}">−10.1<small>%</small></div><div class="cn">營邦 · 緯穎拖最多</div></div>
  </div>
  <div class="punch">桶平均有差，但<span class="o">別急著喊分級神</span>：差距很吃兩隻極端（月光、營邦）、樣本各才 5 檔，桶裡也有標反（欣興主攻 −4.5%、英業達 Watch +1.1%）。一週快照不算數，長期勝率才算。對帳是讓紀律被檢查，不是擦脂抹粉。</div>
  ${wm}${foot('下車訊號到了就走 · 不戀棧')}
</div></div>`)

const css=`@import url('https://fonts.googleapis.com/css2?family=Noto+Serif+TC:wght@700;900&family=Noto+Sans+TC:wght@500;700;900&display=swap');
@font-face{font-family:'Gloock';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/Gloock-Regular.ttf');}
@font-face{font-family:'PlexMono';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/IBMPlexMono-Regular.ttf');}
@font-face{font-family:'PlexMonoB';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/IBMPlexMono-Bold.ttf');}
*{margin:0;padding:0;box-sizing:border-box}
body{background:#cfc8ba;font-family:"Noto Sans TC",sans-serif;padding:40px;display:flex;flex-wrap:wrap;gap:40px}
.card{width:${S}px;height:${S}px;background:${CREAM};color:${INK};position:relative;overflow:hidden}
.layer{padding:62px 70px;height:100%;display:flex;flex-direction:column;position:relative;z-index:2}
.meta{display:flex;justify-content:space-between;align-items:baseline;font-family:'PlexMono',monospace;font-size:20px;color:${MICRO};letter-spacing:1px}
.meta b{font-family:"Noto Sans TC";font-weight:900;color:${INK};letter-spacing:2px}.pg{letter-spacing:2px}
.foot{margin-top:auto;padding-top:18px;border-top:1px solid ${LINE};display:flex;justify-content:space-between;font-family:'PlexMono';font-size:17px;color:${MICRO};letter-spacing:.5px}
.wm{position:absolute;left:0;right:0;top:44%;text-align:center;font-family:"Noto Serif TC",serif;font-weight:900;font-size:122px;letter-spacing:16px;text-indent:16px;color:rgba(35,32,27,.045);z-index:0}
.o{color:${O}}.up{color:${O}}.dn{color:${DOWN}}
.eb{margin-top:30px;font-family:'PlexMonoB';font-size:21px;color:${O};letter-spacing:3px}
.chap{font-family:"Noto Serif TC",serif;font-weight:900;font-size:96px;letter-spacing:8px;line-height:1.12;margin-top:18px}.chap .o{color:${O}}
.chap2{font-family:"Noto Serif TC",serif;font-weight:900;font-size:72px;letter-spacing:8px;line-height:1.18;margin-top:30px}.chap2 .o{color:${O}}
.sub2{font-family:"Noto Sans TC";font-weight:500;font-size:23px;color:${GLOSS};letter-spacing:.5px;margin-top:14px}
.hook{font-family:"Noto Serif TC",serif;font-weight:700;font-size:38px;letter-spacing:2px;line-height:1.45;margin-top:30px}.hook b{font-weight:900}
/* 封面 KPI */
.kpis{display:flex;gap:18px;margin-top:46px}
.kpi{flex:1;border:1px solid ${LINE};border-radius:12px;padding:22px 20px;background:rgba(255,255,255,.35)}
.kl{font-family:'PlexMonoB';font-size:17px;color:${GLOSS};letter-spacing:1px}
.kv{font-family:'Gloock',serif;font-size:62px;line-height:1;margin-top:12px}.kv small{font-size:28px}
.punch{font-family:"Noto Serif TC",serif;font-weight:700;font-size:31px;line-height:1.5;letter-spacing:1px;margin-top:auto;margin-bottom:8px}.punch .o{color:${O}}
/* 明細表 */
.tbl{margin-top:30px;display:flex;flex-direction:column}
.tr{display:flex;align-items:baseline;gap:16px;padding:15px 4px;border-bottom:1px solid ${LINE}}
.tn{flex:1;font-family:"Noto Serif TC",serif;font-weight:900;font-size:34px;letter-spacing:2px}
.tc{font-family:'PlexMonoB';font-size:18px;color:${MICRO};margin-left:12px;letter-spacing:1px}
.tg{font-family:'PlexMono';font-size:19px;color:${GLOSS};letter-spacing:.5px;width:150px;text-align:right}
.tv{width:170px;text-align:right}
.ret{font-family:'Gloock',serif;font-size:42px;line-height:.9}.ret small{font-size:20px;margin-left:1px}
/* 紀律比較 */
.cmp{display:flex;gap:22px;margin-top:44px}
.cbox{flex:1;border:1px solid ${LINE};border-radius:14px;padding:28px 24px;background:rgba(255,255,255,.35)}
.cbox.up{border-color:${O};border-width:2px}
.ct{font-family:'PlexMonoB';font-size:19px;color:${GLOSS};letter-spacing:1px}
.cv{font-family:'Gloock',serif;font-size:92px;line-height:1;margin-top:16px}.cv small{font-size:40px}
.cn{font-family:"Noto Sans TC";font-weight:500;font-size:21px;color:${GLOSS};margin-top:14px;line-height:1.4}`

const html=`<!DOCTYPE html><html><head><meta charset="utf-8"><style>${css}</style></head><body>${cards.join('')}</body></html>`
writeFileSync('/Users/chenkuichen/app/test/.tmp/scorecard/cards.html', html)
console.log('wrote scorecard cards.html ·', cards.length, 'cards')
