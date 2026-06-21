// @ts-check
// 韭菜之聲 · 教估值三把尺(1:1 · 1080×1080 · 主旨=教大家怎麼算估值)
// 每卡單一概念,不塞爆。驗票只當證明(1 卡),不是主角。
import { writeFileSync } from 'node:fs'
const O='#F4541E', INK='#1C1916', GRAY='#857C70', CREAM='#F6F1E7', PAPER='#FBF8F1', LINE='#E2D9C8'
const S=1080
const head=(p)=>`<div class="rh"><span><span class="s">韭菜之聲</span> · 估值三把尺</span><span class="pg">${p} / 08</span></div>`
const foot=(l)=>`<div class="rf"><span>${l}</span><span>觀念分享 · 非投資建議</span></div>`
const wm=`<div class="wm">韭菜之聲</div>`
const cards=[]

// 1 封面
cards.push(`<div class="card cover"><div class="pad">
  ${head('01')}
  <div class="ckick">教你自己算估值</div>
  <div class="ch1">股價高，<br><span class="o">不一定貴。</span></div>
  <div class="csub">跌得多，也不一定便宜。<br>用三把尺，算出<b>上車站、下車站、高壓站</b>。</div>
  <div class="chips"><span class="chip">P/E 本益比</span><span class="chip">P/S 股價營收比</span><span class="chip">P/B 股價淨值比</span></div>
  ${wm}${foot('滑下去 → 一張一把尺')}
</div></div>`)

// 2 心法兩步
cards.push(`<div class="card"><div class="pad">
  ${head('02')}
  <div class="h1">估值，<span class="o">就兩步。</span></div>
  <div class="steps">
    <div class="step"><div class="sn">①</div><div class="sb"><div class="st">先看現在</div><div class="sx">股價是基本面的<b>幾倍</b>？倍數越高，越靠「高壓站」。</div></div></div>
    <div class="step"><div class="sn">②</div><div class="sb"><div class="st">再反推</div><div class="sx"><b>合理股價 = 合理倍數 × 基本面</b><br>先算下車站，別等過站了才想跳車。</div></div></div>
  </div>
  <div class="kbox">看股性，挑對尺。賺錢穩的看 P/E，衝營收的看 P/S，拼資產的看 P/B。</div>
  ${wm}${foot('先挑尺，再算價')}
</div></div>`)

// 3-5 三把尺
const ruler=(p,n,en,what,when,formula)=>`<div class="card"><div class="pad">
  ${head(p)}
  <div class="rk">第 ${n} 把尺</div>
  <div class="h1">${what}<br><span class="ren">${en}</span></div>
  <div class="rwhen"><div class="rwl">什麼時候用</div><div class="rwv">${when}</div></div>
  <div class="rform"><div class="rwl">怎麼算</div><div class="rfv">${formula}</div></div>
  ${wm}${foot('一把尺，量一種股性')}
</div></div>`
cards.push(ruler('03','一','本益比','看一年<span class="o">賺多少</span>','穩定賺錢、年年有獲利的公司。','合理股價 = 合理本益比 × <b>EPS</b><br><span class="rmini">P/E = 股價 ÷ EPS。EPS = 每股盈餘，公司每股賺多少。</span>'))
cards.push(ruler('04','二','股價營收比','看一年<span class="o">營收多大</span>','營收還在衝、獲利還沒穩的成長股或轉機股。','合理股價 = 合理 P/S × <b>每股營收</b><br><span class="rmini">P/S = 股價 ÷ 每股營收 = 市值 ÷ 近 12 月營收。App 沒顯示就自己按。</span>'))
cards.push(ruler('05','三','股價淨值比','看每股<span class="o">家底多厚</span>','景氣循環股、金融股、資產重的公司。','合理股價 = 合理 P/B × <b>每股淨值</b><br><span class="rmini">P/B = 股價 ÷ 每股淨值。每股淨值 = 股東權益 ÷ 股數。</span>'))

// 6 畫成站牌
cards.push(`<div class="card"><div class="pad">
  ${head('06')}
  <div class="h1">算出來，<span class="o">畫成站牌。</span></div>
  <div class="lead">把合理價分成三段。一眼看懂，現在這班車開到哪了。</div>
  <svg viewBox="0 0 960 150" class="stmap">
    <line x1="20" y1="95" x2="940" y2="95" stroke="${LINE}" stroke-width="3"/>
    <circle cx="80" cy="95" r="9" fill="none" stroke="${GRAY}" stroke-width="3"/>
    <rect x="340" y="74" width="240" height="42" rx="8" fill="#F4541E" fill-opacity="0.10" stroke="#F4541E" stroke-opacity="0.5" stroke-width="2"/>
    <rect x="720" y="74" width="200" height="42" rx="8" fill="url(#h2)" stroke="#F4541E" stroke-width="2.5"/>
    <text x="80" y="135" text-anchor="middle" class="smx">上車站</text>
    <text x="460" y="135" text-anchor="middle" class="smx" style="fill:#F4541E">下車安全帶</text>
    <text x="820" y="135" text-anchor="middle" class="smx" style="fill:#C0392B">⚠ 高壓站</text>
    <defs><pattern id="h2" patternUnits="userSpaceOnUse" width="9" height="9" patternTransform="rotate(45)"><rect width="9" height="9" fill="#F4541E" fill-opacity="0.08"/><line x1="0" y1="0" x2="0" y2="9" stroke="#F4541E" stroke-opacity="0.35" stroke-width="3"/></pattern></defs>
  </svg>
  <div class="zones">
    <div class="z"><b>上車站</b>＝估值低。可以排隊觀察，別急著追。</div>
    <div class="z"><b class="o">下車安全帶</b>＝接近合理價。先扣安全帶，手放車門邊。</div>
    <div class="z"><b style="color:#C0392B">高壓站</b>＝估值偏貴的<b>風險區</b>。進站不是叫你追，是提醒你把手放到下車鈕旁邊。</div>
  </div>
  ${wm}${foot('高壓站是警報器，不是目標價')}
</div></div>`)

// 7 驗票(證明這套尺有用,範例非明牌)
const ver=[
  {n:'台燿',c:'6274',a:'6/2 說接近高壓',b:'1705 → 1835 進高壓站',up:true},
  {n:'立隆電',c:'2472',a:'6/2 說已在高壓',b:'392 → 402 守在高壓',up:true},
  {n:'頎邦',c:'6147',a:'6/2 說過站、偏貴',b:'285.5 → 252 真的回落',up:false},
]
cards.push(`<div class="card"><div class="pad">
  ${head('07')}
  <div class="h1">這套尺，<span class="o">準不準？</span></div>
  <div class="lead">6/2 我用三把尺示範算 3 檔（<b>範例，不是明牌</b>）。到 6/18 驗票：</div>
  <div class="vrows">
  ${ver.map(v=>`<div class="vrow"><div class="vn">${v.n}<small>${v.c}</small></div><div class="vmid"><div class="va">${v.a}</div><div class="vb ${v.up?'up':'dn'}">${v.b} ${v.up?'↗':'↘'}</div></div><div class="vck ${v.up?'up':'dn'}">✓</div></div>`).join('')}
  </div>
  <div class="honest">往上走的，進高壓。原本偏貴的，也回落。<b>這次方向有對上</b>。尺量的是風險位置，不是漲跌保證。</div>
  ${wm}${foot('FinMind 6/18 收盤 · 過去驗證不代表未來')}
</div></div>`)

// 8 金句(黑底)
cards.push(`<div class="card dark"><div class="pad">
  ${head('08')}
  <div class="qbig">魚頭不搶，<br>魚身留自己，<br><span class="o">魚尾給別人搶。</span></div>
  <div class="qsub">最高點很難賣。先算下車站，<br>就比較不會抱到大風吹、吹到自己倒大霉。</div>
  <div class="qask"><b>存起來</b>。下次有人喊單，先拿三把尺量一下。<br>你手上那一檔，現在開到哪一站：<b class="o">上車站、下車安全帶，還是高壓站？</b></div>
  <div class="qbrand">韭菜之聲<span class="o">.</span></div>
  ${foot('投資有風險 · 自負盈虧')}
</div></div>`)

const css=`*{margin:0;padding:0;box-sizing:border-box}
@import url('https://fonts.googleapis.com/css2?family=Noto+Serif+TC:wght@700;900&family=Noto+Sans+TC:wght@400;500;700;900&display=swap');
@font-face{font-family:'Gloock';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/Gloock-Regular.ttf');}
@font-face{font-family:'PlexMono';font-weight:400;src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/IBMPlexMono-Regular.ttf');}
@font-face{font-family:'PlexMono';font-weight:700;src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/IBMPlexMono-Bold.ttf');}
body{background:#b8b1a4;font-family:"Noto Sans TC";padding:30px;display:flex;flex-wrap:wrap;gap:30px}
.card{width:${S}px;height:${S}px;background:${PAPER};color:${INK};position:relative;overflow:hidden;border:1px solid ${LINE}}
.card.cover{background:${CREAM}}.card.dark{background:#1C1916;color:${CREAM}}
.pad{padding:60px 64px;height:100%;display:flex;flex-direction:column;position:relative;z-index:2}
.rh{display:flex;justify-content:space-between;align-items:baseline;font-family:'PlexMono';font-size:19px;color:${GRAY}}
.rh .s{font-family:"Noto Serif TC","Songti TC",serif;font-weight:900;color:${O}}
.dark .rh{color:#9a8e7c}
.rf{margin-top:auto;padding-top:22px;border-top:1px solid ${LINE};display:flex;justify-content:space-between;font-family:'PlexMono';font-size:17px;color:${GRAY}}
.dark .rf{border-top-color:#3a322a;color:#9a8e7c}
.wm{position:absolute;right:-16px;bottom:36px;font-family:"Noto Serif TC","Songti TC",serif;font-weight:900;font-size:150px;color:rgba(28,25,22,.045);letter-spacing:12px;writing-mode:vertical-rl;z-index:1}
.h1{font-family:"Noto Serif TC","Songti TC",serif;font-weight:900;font-size:78px;line-height:1.1;margin-top:30px;letter-spacing:1px}.h1 .o{color:${O}}
.lead{font-family:"Noto Sans TC";font-weight:500;font-size:27px;color:${GRAY};line-height:1.6;margin-top:24px}.lead b{color:${INK};font-weight:900}
/* cover */
.ckick{margin-top:40px;font-family:'PlexMono';font-weight:700;font-size:24px;color:${O};letter-spacing:3px}
.ch1{font-family:"Noto Serif TC","Songti TC",serif;font-weight:900;font-size:130px;line-height:1.02;margin-top:26px;letter-spacing:2px}.ch1 .o{color:${O}}
.csub{font-family:"Noto Sans TC";font-weight:500;font-size:34px;color:${GRAY};line-height:1.6;margin-top:40px}.csub b{color:${INK};font-weight:900}
.chips{display:flex;gap:14px;margin-top:48px;flex-wrap:wrap}
.chip{font-family:'PlexMono';font-weight:600;font-size:24px;color:${O};border:1.5px solid ${O};border-radius:30px;padding:12px 26px}
/* steps */
.steps{margin-top:46px;display:flex;flex-direction:column;gap:30px}
.step{display:flex;gap:28px;align-items:flex-start}
.sn{font-family:"Noto Serif TC","Songti TC",serif;font-weight:900;font-size:80px;color:${O};line-height:1}
.st{font-family:"Noto Sans TC";font-weight:900;font-size:40px}
.sx{font-family:"Noto Sans TC";font-weight:500;font-size:28px;color:${GRAY};margin-top:8px;line-height:1.5}.sx b{color:${INK};font-weight:900}
.kbox{margin-top:auto;margin-bottom:8px;background:${PAPER};border:1px solid ${LINE};border-left:5px solid ${O};border-radius:8px;padding:26px 30px;font-family:"Noto Sans TC";font-weight:700;font-size:27px;line-height:1.55}
/* ruler */
.rk{margin-top:36px;font-family:'PlexMono';font-weight:700;font-size:26px;color:${O};letter-spacing:2px}
.ren{font-family:'PlexMono';font-weight:700;font-size:60px;color:${GRAY}}
.rwhen,.rform{margin-top:44px}
.rwl{font-family:'PlexMono';font-weight:700;font-size:22px;color:${O};letter-spacing:1px}
.rwv{font-family:"Noto Sans TC";font-weight:700;font-size:36px;margin-top:12px}
.rfv{font-family:"Noto Sans TC";font-weight:700;font-size:34px;margin-top:12px;line-height:1.5}.rfv b{color:${O}}
.rmini{font-family:"Noto Sans TC";font-weight:500;font-size:24px;color:${GRAY}}
/* station map */
.stmap{width:100%;height:auto;margin-top:36px}
.smx{font-family:"Noto Sans TC";font-weight:900;font-size:26px;fill:${INK}}
.zones{margin-top:30px;display:flex;flex-direction:column;gap:18px}
.z{font-family:"Noto Sans TC";font-weight:500;font-size:27px;line-height:1.5;color:${INK}}.z b{font-weight:900}
/* verify */
.vrows{margin-top:38px;display:flex;flex-direction:column;gap:20px}
.vrow{display:flex;align-items:center;gap:24px;border:1px solid ${LINE};border-radius:10px;padding:24px 30px;background:${PAPER}}
.vn{font-family:"Noto Serif TC","Songti TC",serif;font-weight:900;font-size:42px;width:200px;flex:none}.vn small{font-family:'PlexMono';font-size:20px;color:${GRAY};margin-left:8px}
.vmid{flex:1}.va{font-family:"Noto Sans TC";font-weight:500;font-size:23px;color:${GRAY}}
.vb{font-family:'PlexMono';font-weight:700;font-size:30px;margin-top:4px}.vb.up{color:${O}}.vb.dn{color:${GRAY}}
.vck{font-family:"Noto Sans TC";font-weight:900;font-size:44px;flex:none}.vck.up{color:${O}}.vck.dn{color:${GRAY}}
.honest{margin-top:32px;background:${PAPER};border:1px solid ${LINE};border-left:5px solid ${O};border-radius:8px;padding:24px 30px;font-family:"Noto Sans TC";font-weight:500;font-size:25px;line-height:1.6}.honest b{font-weight:900}
/* dark quote */
.qbig{font-family:"Noto Serif TC","Songti TC",serif;font-weight:900;font-size:90px;line-height:1.28;margin-top:60px;letter-spacing:2px}.qbig .o{color:${O}}
.qsub{font-family:"Noto Sans TC";font-weight:500;font-size:30px;color:#C9BCA8;line-height:1.65;margin-top:46px}
.qask{margin-top:42px;font-family:"Noto Sans TC";font-weight:500;font-size:27px;color:#C9BCA8;line-height:1.6}.qask b{color:${CREAM};font-weight:900}.qask b.o{color:${O}}
.qbrand{margin-top:auto;font-family:"Noto Serif TC","Songti TC",serif;font-weight:900;font-size:60px}.qbrand .o{color:${O}}`
writeFileSync('/Users/chenkuichen/app/test/.tmp/valuation-verify/cards11.html',`<!DOCTYPE html><html lang="zh-Hant"><head><meta charset="utf-8"><style>${css}</style></head><body>${cards.join('\n')}</body></html>`,'utf8')
console.log('written cards11.html ·', cards.length, 'cards · 1080x1080')
