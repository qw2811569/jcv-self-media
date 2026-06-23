// @ts-check
// 韭菜之聲 · 每週對帳單(真格式:1 長卡 · 按來源分組 · 持倉 badge) · 對齊 EP28 / 6-16 卡 + DESIGN LOCK
import { writeFileSync } from 'node:fs'
const O='#F0501C', INK='#23201B', CREAM='#F4EEE1', MICRO='#A99A86', GLOSS='#6F665B', LINE='#D8CDBA'
const DOWN='#9a8f7e'
const W=1080, H=1654
// 隔日開盤起算 · 緯創用最早(真重疊5/25)隔日 · 截至 6/23(週二收盤) · 已驗證對齊用戶 6/16 卡
const groups=[
  {title:'下半年 A 級', post:'貼文 5/28', src:'來源:下半年 A 級飆股', rows:[
    {n:'緯創',c:'3231',ret:6.02,hold:true,tag:'真重疊｜A級'},
    {n:'技嘉',c:'2376',ret:-5.71,hold:true},
    {n:'宏捷科',c:'8086',ret:-5.34,hold:true},
  ]},
  {title:'NVIDIA / AMD 真重疊', post:'貼文 5/25', src:'來源:來台投資供應鏈交集', rows:[
    {n:'英業達',c:'2356',ret:-4.20,hold:true},
    {n:'緯穎',c:'6669',ret:-14.10},
    {n:'營邦',c:'3693',ret:-20.39},
  ]},
  {title:'創意供應鏈 / 創意圖卡', post:'貼文 5/23', src:'來源:創意 ASIC 供應鏈', rows:[
    {n:'景碩',c:'3189',ret:9.49},
    {n:'南電',c:'8046',ret:-3.30},
    {n:'日月光',c:'3711',ret:10.70},
    {n:'欣興',c:'3037',ret:-4.51},
  ]},
]
const pct=(v)=>`<span class="ret" style="color:${v>0?O:DOWN}">${v>0?'+':'−'}${Math.abs(v).toFixed(2)}<small>%</small></span>`
const row=(r)=>`<div class="tr">
  <div class="tn">${r.n}<span class="tc">${r.c}</span>${r.tag?`<span class="ttag">${r.tag}</span>`:''}${r.hold?`<span class="thold">持倉</span>`:''}</div>
  <div class="tv">${pct(r.ret)}</div></div>`
const grp=(g)=>`<div class="grp">
  <div class="gh"><span class="gt">${g.title}</span><span class="gp">${g.post}</span></div>
  <div class="gsrc">${g.src}</div>
  ${g.rows.map(row).join('')}
</div>`

const html=`<!DOCTYPE html><html><head><meta charset="utf-8"><style>
@import url('https://fonts.googleapis.com/css2?family=Noto+Serif+TC:wght@700;900&family=Noto+Sans+TC:wght@500;700;900&display=swap');
@font-face{font-family:'Gloock';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/Gloock-Regular.ttf');}
@font-face{font-family:'PlexMono';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/IBMPlexMono-Regular.ttf');}
@font-face{font-family:'PlexMonoB';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/IBMPlexMono-Bold.ttf');}
*{margin:0;padding:0;box-sizing:border-box}
body{background:#cfc8ba;font-family:"Noto Sans TC",sans-serif;padding:40px}
.card{width:${W}px;height:${H}px;background:${CREAM};color:${INK};position:relative;overflow:hidden}
.layer{padding:60px 64px;height:100%;display:flex;flex-direction:column;position:relative;z-index:2}
.wm{position:absolute;left:0;right:0;top:46%;text-align:center;font-family:"Noto Serif TC",serif;font-weight:900;font-size:150px;letter-spacing:18px;text-indent:18px;color:rgba(35,32,27,.045);z-index:0}
.eb{font-family:'PlexMonoB';font-size:21px;color:${O};letter-spacing:1px;line-height:1.5}
.title{font-family:"Noto Serif TC",serif;font-weight:900;font-size:108px;letter-spacing:6px;line-height:1;margin-top:10px;padding-left:22px;border-left:12px solid ${O}}
.hr{height:3px;background:${O};margin:26px 0 8px}
.grp{margin-top:30px}
.gh{display:flex;align-items:baseline;gap:16px;padding-left:16px;border-left:7px solid ${O}}
.gt{font-family:"Noto Serif TC",serif;font-weight:900;font-size:42px;letter-spacing:2px}
.gp{font-family:'PlexMonoB';font-size:20px;color:${GLOSS};letter-spacing:.5px}
.gsrc{font-family:'PlexMono';font-size:19px;color:${MICRO};letter-spacing:.5px;margin:8px 0 6px 23px}
.tr{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:13px 4px;border-bottom:1px solid ${LINE}}
.tn{display:flex;align-items:center;gap:12px;font-family:"Noto Serif TC",serif;font-weight:900;font-size:40px;letter-spacing:2px}
.tc{font-family:'PlexMonoB';font-size:20px;color:${MICRO};letter-spacing:1px;font-weight:400}
.ttag{font-family:'PlexMonoB';font-size:17px;color:#fff;background:${O};border-radius:7px;padding:5px 11px;letter-spacing:.5px}
.thold{font-family:'PlexMonoB';font-size:17px;color:${GLOSS};border:1px solid ${LINE};border-radius:7px;padding:4px 11px;letter-spacing:1px}
.tv{flex:none}
.ret{font-family:'Gloock',serif;font-size:50px;line-height:.9}.ret small{font-size:24px;margin-left:1px}
.legend{margin-top:auto;padding-top:22px;border-top:1px solid ${LINE};text-align:center}
.lg1{font-family:"Noto Sans TC";font-weight:700;font-size:22px;color:${INK};line-height:1.5}
.lg1 .b{font-family:'PlexMonoB';font-size:18px;color:${GLOSS};border:1px solid ${LINE};border-radius:7px;padding:3px 10px;letter-spacing:1px}
.lg2{font-family:'PlexMono';font-size:18px;color:${MICRO};letter-spacing:1px;margin-top:12px}
</style></head><body>
<div class="card"><div class="layer">
  <div class="eb">隔日開盤起算 ｜ 重複點名只算最早那次 ｜ 截至 2026/6/23</div>
  <div class="title">每週對帳單</div>
  <div class="hr"></div>
  ${groups.map(grp).join('')}
  <div class="legend">
    <div class="lg1"><span class="b">持倉</span> ＝ 我已自行建倉的部位,利益揭露、非買賣建議,進出與停損紀律見本集 Podcast</div>
    <div class="lg2">未扣成本 · 陪跑非帶單 · 過去績效不代表未來 · 非投資建議</div>
  </div>
  <div class="wm">韭菜之聲</div>
</div></div>
</body></html>`
writeFileSync('/Users/chenkuichen/app/test/.tmp/scorecard/card-real.html', html)
console.log('wrote card-real.html ·', groups.reduce((a,g)=>a+g.rows.length,0), 'stocks /', groups.length, 'groups')
