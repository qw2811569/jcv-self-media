// @ts-check
// 韭菜之聲 · 每週對帳單(真格式) · 字型=黑體 Noto Sans TC(對帳單自有系統,非個股卡的重宋體+Gloock)
import { writeFileSync } from 'node:fs'
const O='#F0501C', INK='#23201B', CREAM='#F4EEE1', MICRO='#A99A86', GLOSS='#6F665B', LINE='#D8CDBA'
const DOWN='#9a8f7e'
const W=1080, H=1654
const groups=[
  {title:'下半年 A 級', post:'貼文 5/28', src:'來源：下半年 A 級飆股', rows:[
    {n:'緯創',c:'3231',ret:6.02,hold:true,tag:'真重疊｜A級'},
    {n:'技嘉',c:'2376',ret:-5.71,hold:true},
    {n:'宏捷科',c:'8086',ret:-5.34,hold:true},
  ]},
  {title:'NVIDIA / AMD 真重疊', post:'貼文 5/25', src:'來源：來台投資供應鏈交集', rows:[
    {n:'英業達',c:'2356',ret:-4.20,hold:true},
    {n:'緯穎',c:'6669',ret:-14.10},
    {n:'營邦',c:'3693',ret:-20.39},
  ]},
  {title:'創意供應鏈 / 創意圖卡', post:'貼文 5/23', src:'來源：創意 ASIC 供應鏈', rows:[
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
@import url('https://fonts.googleapis.com/css2?family=Noto+Sans+TC:wght@400;500;700;900&display=swap');
*{margin:0;padding:0;box-sizing:border-box}
body{background:#cfc8ba;font-family:"Noto Sans TC",sans-serif;padding:40px}
.card{width:${W}px;height:${H}px;background:${CREAM};color:${INK};position:relative;overflow:hidden}
.layer{padding:60px 64px;height:100%;display:flex;flex-direction:column;position:relative;z-index:2}
.wm{position:absolute;left:0;right:0;top:46%;text-align:center;font-family:"Noto Sans TC";font-weight:900;font-size:150px;letter-spacing:14px;text-indent:14px;color:rgba(35,32,27,.05);z-index:0}
.eb{font-family:"Noto Sans TC";font-weight:900;font-size:24px;color:${O};letter-spacing:.5px;line-height:1.5}
.title{font-family:"Noto Sans TC";font-weight:900;font-size:104px;letter-spacing:2px;line-height:1;margin-top:8px;padding-left:22px;border-left:13px solid ${O}}
.hr{height:4px;background:${O};margin:22px 0 6px}
.grp{margin-top:22px}
.gh{display:flex;align-items:baseline;gap:16px;padding-left:16px;border-left:8px solid ${O}}
.gt{font-family:"Noto Sans TC";font-weight:900;font-size:44px;letter-spacing:1px}
.gp{font-family:"Noto Sans TC";font-weight:700;font-size:22px;color:${GLOSS};letter-spacing:.5px}
.gsrc{font-family:"Noto Sans TC";font-weight:500;font-size:21px;color:${MICRO};letter-spacing:.5px;margin:8px 0 6px 24px}
.tr{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:10px 4px;border-bottom:1px solid ${LINE}}
.tn{display:flex;align-items:center;gap:13px;font-family:"Noto Sans TC";font-weight:900;font-size:46px;letter-spacing:1px}
.tc{font-family:"Noto Sans TC";font-weight:500;font-size:22px;color:${MICRO};letter-spacing:.5px}
.ttag{font-family:"Noto Sans TC";font-weight:900;font-size:18px;color:#fff;background:${O};border-radius:7px;padding:6px 12px;letter-spacing:.5px}
.thold{font-family:"Noto Sans TC";font-weight:700;font-size:18px;color:${GLOSS};border:1.5px solid ${LINE};border-radius:7px;padding:4px 12px;letter-spacing:1px}
.tv{flex:none}
.ret{font-family:"Noto Sans TC";font-weight:900;font-size:52px;line-height:.95;letter-spacing:0}.ret small{font-size:30px}
.legend{margin-top:auto;padding-top:20px;border-top:1px solid ${LINE};text-align:center}
.lgpill{margin-bottom:10px}
.lgpill .b{font-family:"Noto Sans TC";font-weight:700;font-size:18px;color:${GLOSS};border:1.5px solid ${LINE};border-radius:7px;padding:4px 13px;letter-spacing:1px}
.lg1{font-family:"Noto Sans TC";font-weight:700;font-size:22px;color:${INK};line-height:1.5}
.lg2{font-family:"Noto Sans TC";font-weight:500;font-size:19px;color:${MICRO};letter-spacing:1px;margin-top:12px}
</style></head><body>
<div class="card"><div class="layer">
  <div class="eb">隔日開盤起算 ｜ 重複點名只算最早那次 ｜ 截至 2026/6/23</div>
  <div class="title">每週對帳單</div>
  <div class="hr"></div>
  ${groups.map(grp).join('')}
  <div class="legend">
    <div class="lgpill"><span class="b">持倉</span></div>
    <div class="lg1">＝ 我已自行建倉的部位，利益揭露、非買賣建議，進出與停損紀律見本集 Podcast</div>
    <div class="lg2">未扣成本 · 陪跑非帶單 · 過去績效不代表未來 · 非投資建議</div>
  </div>
  <div class="wm">韭菜之聲</div>
</div></div>
</body></html>`
writeFileSync('/Users/chenkuichen/app/test/.tmp/scorecard/card-real.html', html)
console.log('wrote card-real.html (黑體版) ·', groups.reduce((a,g)=>a+g.rows.length,0), 'stocks')
