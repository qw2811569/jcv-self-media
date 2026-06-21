// @ts-check
// 韭菜之聲 · 估值三把尺(1:1 1080×1080) · 對齊既有 ep30-carousel.html 權威設計系統
// 重寫重點:@import 置頂 / 既有 :root 色票 / 字距(大標8-10px) / serif700 hook 中間層 / Gloock 數字 / PlexMono/B 標籤 / 浮水印水平置中
import { writeFileSync } from 'node:fs'
// 既有權威色票(ep30 :root)
const O='#F0501C', INK='#23201B', CREAM='#F4EEE1', MICRO='#A99A86', GLOSS='#6F665B', LINE='#D8CDBA', GRAYBG='#E4DACA'
const S=1080
const head=(p)=>`<div class="meta"><span><b>韭菜之聲</b> · 估值三把尺</span><span class="pg">${p} / 09</span></div>`
const foot=(l)=>`<div class="foot"><span>${l}</span><span>觀念分享 · 非投資建議</span></div>`
const wm=`<div class="wm">韭菜之聲</div>`
const cards=[]

// 01 封面
cards.push(`<div class="card"><div class="layer">
  ${head('01')}
  <div class="cv">
    <div class="lead">教你自己算估值</div>
    <div class="ch1">股價高，<br><span class="o">不一定貴。</span></div>
    <div class="hook">跌得多，也不一定便宜。<br>用三把尺，算出<span class="o">上車站、下車站、高壓站</span>。</div>
    <div class="chips"><span class="tag">P/E 本益比</span><span class="tag">P/S 股價營收比</span><span class="tag">P/B 股價淨值比</span></div>
  </div>
  ${wm}${foot('滑下去，一張一把尺')}
</div></div>`)

// 02 估值兩步
cards.push(`<div class="card"><div class="layer">
  ${head('02')}
  <div class="chap">估值，<span class="o">就兩步。</span></div>
  <div class="steps">
    <div class="step"><div class="sn">1</div><div class="sb"><div class="st">先看現在</div><div class="sx">股價是基本面的<b>幾倍</b>？倍數越高，越靠近高壓站。</div></div></div>
    <div class="step"><div class="sn">2</div><div class="sb"><div class="st">再反推</div><div class="sx"><b>合理股價 = 合理倍數 × 基本面</b><br>先算下車站，別等過站了才想跳車。</div></div></div>
  </div>
  <div class="eg"><div class="egl">舉例</div><div class="egv">股價 <span class="n">150</span>、EPS <span class="n">10</span>，現在是 <span class="n">15</span> 倍。<br>你覺得只值 <span class="n">12</span> 倍 → 下車站 = <span class="n">12</span>×<span class="n">10</span> = <b class="n">120</b>。</div></div>
  <div class="punch">看股性，挑對尺。<span class="o">賺錢穩的看 P/E，衝營收的看 P/S，拼資產的看 P/B。</span></div>
  ${wm}${foot('先挑尺，再算價')}
</div></div>`)

// 03-05 三把尺
const ruler=(p,n,what,en,when,big,mini,eg)=>`<div class="card"><div class="layer">
  ${head(p)}
  <div class="rk">第 ${n} 把尺</div>
  <div class="chap">${what}<br><span class="ren">${en}</span></div>
  <div class="row"><div class="rwl">什麼時候用</div><div class="rwv">${when}</div></div>
  <div class="row"><div class="rwl">怎麼算</div><div class="rfv">${big}</div><div class="rmini">${mini}</div></div>
  <div class="eg"><div class="egl">舉例</div><div class="egv">${eg}</div></div>
  ${wm}${foot('一把尺，量一種股性')}
</div></div>`
cards.push(ruler('03','一','看一年<span class="o">賺多少</span>','本益比 P/E','穩定賺錢、年年有獲利的公司。','合理股價 = 合理本益比 × <b>EPS</b>','P/E = 股價 ÷ EPS。EPS = 公司一年每股賺多少錢，App 基本資料直接有。','一檔 EPS <span class="n">10</span> 元，你覺得合理本益比 <span class="n">15</span> 倍，<br>合理股價就是 <span class="n">10</span>×<span class="n">15</span> = <b class="n">150</b> 元。'))
cards.push(ruler('04','二','看一年<span class="o">營收多大</span>','股價營收比 P/S','營收還在衝、獲利還沒穩的成長股或轉機股。','合理股價 = 合理 P/S × <b>每股營收</b>','P/S = 股價 ÷ 每股營收。每股營收 = 公司一年每股做多少生意，App 沒列就用 市值 ÷ 近一年營收 自己算。','每股營收 <span class="n">20</span> 元，給它合理 P/S <span class="n">3</span> 倍，<br>合理股價就是 <span class="n">20</span>×<span class="n">3</span> = <b class="n">60</b> 元。'))
cards.push(ruler('05','三','看每股<span class="o">家底多厚</span>','股價淨值比 P/B','景氣循環股、金融股、資產重的公司。','合理股價 = 合理 P/B × <b>每股淨值</b>','P/B = 股價 ÷ 每股淨值。每股淨值 = 公司還完債後、每股分到的家底，App 基本資料直接有，不用自己算。','每股淨值 <span class="n">30</span> 元，給它合理 P/B <span class="n">1.5</span> 倍，<br>合理股價就是 <span class="n">30</span>×<span class="n">1.5</span> = <b class="n">45</b> 元。'))

// 06 站牌
cards.push(`<div class="card"><div class="layer">
  ${head('06')}
  <div class="chap">算出來，<span class="o">畫成站牌。</span></div>
  <div class="lead2">把合理價分成三段。一眼看懂，現在這班車開到哪了。</div>
  <svg viewBox="0 0 940 140" class="stmap">
    <line x1="20" y1="86" x2="920" y2="86" stroke="${LINE}" stroke-width="3"/>
    <circle cx="78" cy="86" r="9" fill="none" stroke="${MICRO}" stroke-width="3"/>
    <rect x="330" y="66" width="240" height="40" rx="8" fill="${O}" fill-opacity="0.10" stroke="${O}" stroke-opacity="0.5" stroke-width="2"/>
    <rect x="700" y="66" width="200" height="40" rx="8" fill="url(#h2)" stroke="${O}" stroke-width="2.5"/>
    <text x="78" y="126" text-anchor="middle" class="smx">上車站</text>
    <text x="450" y="126" text-anchor="middle" class="smx o">下車安全帶</text>
    <text x="800" y="126" text-anchor="middle" class="smx hot">⚠ 高壓站</text>
    <defs><pattern id="h2" patternUnits="userSpaceOnUse" width="9" height="9" patternTransform="rotate(45)"><rect width="9" height="9" fill="${O}" fill-opacity="0.08"/><line x1="0" y1="0" x2="0" y2="9" stroke="${O}" stroke-opacity="0.35" stroke-width="3"/></pattern></defs>
  </svg>
  <div class="zones">
    <div class="z"><b>上車站</b>　估值低。可以排隊觀察，別急著追。</div>
    <div class="z"><b class="o">下車安全帶</b>　接近合理價。先扣安全帶，手放車門邊。</div>
    <div class="z"><b class="hot">高壓站</b>　估值偏貴的風險區。進站不是叫你追，是提醒你把手放到下車鈕旁邊。</div>
  </div>
  ${wm}${foot('高壓站是警報器，不是目標價')}
</div></div>`)

// 07 6/2 原圖存證(放在驗票前,形成 6/2 預測→6/18 驗票 證據鏈)
cards.push(`<div class="card"><div class="layer">
  ${head('07')}
  <div class="peb">6/2 原始紀錄 · THREADS</div>
  <div class="chap">這條線，<span class="o">6/2</span> 就畫了。</div>
  <div class="pwrap"><img class="pimg" src="file:///Users/chenkuichen/app/test/docs/self-media/podcast/valuation-verify-2026-06-02/6-2-threads-原圖.jpg"></div>
  <div class="pcap">6/2 發在 Threads、帳號後來被誤封，原檔搬來 IG 補存證。圖中「5月待公布」是 6/2 當下、原圖不重算。<b class="o">下一頁 6/18 驗票：到站還是翻車？</b></div>
  ${wm}${foot('沒有重算依據，就不硬畫新站')}
</div></div>`)

// 08 驗票
const ver=[
  {n:'頎邦',c:'6147',a:'6/2 過站偏貴',f:'285.5',t:'252',up:false,m:'真的回落'},
  {n:'立隆電',c:'2472',a:'6/2 已在高壓',f:'392',t:'402',up:true,m:'仍守高壓'},
  {n:'台燿',c:'6274',a:'6/2 接近高壓',f:'1705',t:'1835',up:true,m:'進高壓站'},
]
cards.push(`<div class="card"><div class="layer">
  ${head('08')}
  <div class="chap">這套尺，<span class="o">準不準？</span></div>
  <div class="lead2">6/2 我用三把尺示範算 3 檔（<b>範例，不是明牌</b>）。到 6/18 驗票：</div>
  <div class="vrows">
  ${ver.map(v=>`<div class="vrow"><div class="vn">${v.n}<span class="vc">${v.c}</span></div><div class="vmid"><div class="va">${v.a}</div><div class="vb"><span class="num">${v.f}</span><span class="arr ${v.up?'up':'dn'}">→</span><span class="num">${v.t}</span><span class="vm ${v.up?'up':'dn'}">${v.m} ${v.up?'↗':'↘'}</span></div></div></div>`).join('')}
  </div>
  <div class="punch">往上走的進高壓，原本偏貴的也回落。<span class="o">這次方向有對上。</span>尺量的是風險位置，不是漲跌保證。</div>
  ${wm}${foot('FinMind 6/18 收盤 · 過去驗證不代表未來')}
</div></div>`)

// 09 金句(深底)
cards.push(`<div class="card dark"><div class="layer">
  ${head('09')}
  <div class="qbig">魚頭不搶，<br>魚身留自己，<br><span class="o">魚尾給別人搶。</span></div>
  <div class="qsub">最高點很難賣。先算下車站，就比較不會抱到大風吹、吹到自己倒大霉。</div>
  <div class="qask"><b>存起來。</b>下次有人喊單，先拿三把尺量一下。你手上那一檔，現在開到哪一站：<span class="o">上車站、下車安全帶，還是高壓站？</span></div>
  <div class="qbrand">韭菜之聲<span class="o">.</span></div>
  ${foot('投資有風險 · 自負盈虧')}
</div></div>`)

// ===== CSS:@import 置頂(修 Codex 抓到的雷)→ @font-face → 普通 rule =====
const css=`@import url('https://fonts.googleapis.com/css2?family=Noto+Serif+TC:wght@700;900&family=Noto+Sans+TC:wght@500;700;900&display=swap');
@font-face{font-family:'Gloock';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/Gloock-Regular.ttf');}
@font-face{font-family:'PlexMono';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/IBMPlexMono-Regular.ttf');}
@font-face{font-family:'PlexMonoB';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/IBMPlexMono-Bold.ttf');}
*{margin:0;padding:0;box-sizing:border-box}
body{background:#cfc8ba;font-family:"Noto Sans TC",sans-serif;padding:40px;display:flex;flex-wrap:wrap;gap:40px}
.card{width:${S}px;height:${S}px;background:${CREAM};color:${INK};position:relative;overflow:hidden}
.card.dark{background:${INK};color:${CREAM}}
.layer{padding:62px 70px;height:100%;display:flex;flex-direction:column;position:relative;z-index:2}
/* header / footer */
.meta{display:flex;justify-content:space-between;align-items:baseline;font-family:'PlexMono',monospace;font-size:20px;color:${MICRO};letter-spacing:1px}
.meta b{font-family:"Noto Sans TC";font-weight:900;color:${INK};letter-spacing:2px}
.dark .meta{color:#8a7f70}.dark .meta b{color:${CREAM}}
.pg{letter-spacing:2px}
.foot{margin-top:auto;padding-top:18px;border-top:1px solid ${LINE};display:flex;justify-content:space-between;font-family:'PlexMono';font-size:17px;color:${MICRO};letter-spacing:.5px}
.dark .foot{border-top-color:#3a352c;color:#8a7f70}
.wm{position:absolute;left:0;right:0;top:44%;text-align:center;font-family:"Noto Serif TC",serif;font-weight:900;font-size:122px;letter-spacing:16px;text-indent:16px;color:rgba(35,32,27,.045);z-index:0}
/* 共用 display 大標 */
.chap{font-family:"Noto Serif TC",serif;font-weight:900;font-size:72px;letter-spacing:8px;line-height:1.18;margin-top:30px}.chap .o{color:${O}}
.ren{font-family:'PlexMonoB';font-size:30px;color:${GLOSS};letter-spacing:2px;display:inline-block;margin-top:14px}
.o{color:${O}}.hot{color:#C0392B}
/* 01 封面 */
.cv{margin-top:14px}
.lead{font-family:'PlexMono';font-size:21px;color:${GLOSS};letter-spacing:.5px;line-height:1.5}
.ch1{font-family:"Noto Serif TC",serif;font-weight:900;font-size:104px;letter-spacing:9px;line-height:1.12;margin-top:22px}.ch1 .o{color:${O}}
.hook{font-family:"Noto Serif TC",serif;font-weight:700;font-size:46px;letter-spacing:3px;line-height:1.4;color:${INK};margin-top:36px}.hook .o{font-weight:900;color:${O}}
.chips{display:flex;gap:12px;margin-top:44px;flex-wrap:wrap}
.tag{font-family:'PlexMono';font-size:19px;color:${MICRO};border:1px solid ${LINE};border-radius:22px;padding:7px 16px}
/* 02 steps */
.steps{margin-top:40px;display:flex;flex-direction:column;gap:30px}
.step{display:flex;gap:24px;align-items:flex-start}
.sn{font-family:'Gloock',serif;font-size:72px;line-height:.82;color:${O};flex:none;width:64px}
.sb{padding-top:6px}
.st{font-family:"Noto Serif TC",serif;font-weight:700;font-size:34px;letter-spacing:2px}
.sx{font-family:"Noto Sans TC";font-weight:500;font-size:25px;color:${GLOSS};line-height:1.5;margin-top:8px}.sx b{color:${INK};font-weight:900}
.punch{font-family:"Noto Serif TC",serif;font-weight:700;font-size:32px;line-height:1.45;letter-spacing:1px;margin-top:40px}.punch .o{color:${O}}
.dark .punch{color:${CREAM}}
/* 03-05 ruler */
.rk{margin-top:34px;font-family:'PlexMonoB';font-size:21px;color:${O};letter-spacing:3px}
.row{margin-top:34px}
.rwl{font-family:'PlexMonoB';font-size:20px;color:${GLOSS};letter-spacing:1px}
.rwv{font-family:"Noto Sans TC";font-weight:500;font-size:27px;color:${INK};line-height:1.5;margin-top:8px}
.rfv{font-family:"Noto Serif TC",serif;font-weight:700;font-size:38px;letter-spacing:1px;line-height:1.35;margin-top:8px}.rfv b{color:${O}}
.rmini{font-family:'PlexMono';font-size:18px;color:${MICRO};line-height:1.5;margin-top:12px;letter-spacing:.3px}
/* 舉例框(數字走 Gloock,與 07 一致) */
.eg{margin-top:38px;background:rgba(240,80,28,.055);border-left:3px solid ${O};padding:18px 26px;border-radius:0 8px 8px 0}
.egl{font-family:'PlexMonoB';font-size:17px;color:${O};letter-spacing:3px}
.egv{font-family:"Noto Sans TC";font-weight:500;font-size:24px;color:${INK};line-height:1.6;margin-top:8px}
.egv .n{font-family:'Gloock',serif;font-weight:400;font-size:30px;line-height:1}
.egv b.n{color:${O}}
/* 06 station */
.lead2{font-family:"Noto Sans TC";font-weight:500;font-size:25px;color:${GLOSS};line-height:1.5;margin-top:20px}.lead2 b{color:${INK};font-weight:900}
.stmap{width:100%;margin-top:52px}
.smx{font-family:'PlexMonoB';font-size:21px;fill:${GLOSS}}.smx.o{fill:${O}}.smx.hot{fill:#C0392B}
.zones{margin-top:44px;display:flex;flex-direction:column;gap:22px}
.z{font-family:"Noto Sans TC";font-weight:500;font-size:24px;color:${GLOSS};line-height:1.5}.z b{font-family:"Noto Serif TC",serif;font-weight:700;color:${INK}}.z b.o{color:${O}}.z b.hot{color:#C0392B}
/* 07 verify */
.vrows{margin-top:38px;display:flex;flex-direction:column;gap:24px}
.vrow{border-bottom:1px solid ${LINE};padding-bottom:22px}
.vn{font-family:"Noto Serif TC",serif;font-weight:900;font-size:40px;letter-spacing:3px}
.vc{font-family:'PlexMonoB';font-size:22px;color:${GLOSS};letter-spacing:1px;margin-left:14px}
.vmid{display:flex;justify-content:space-between;align-items:baseline;margin-top:10px;flex-wrap:wrap;gap:8px}
.va{font-family:'PlexMono';font-size:20px;color:${MICRO};letter-spacing:.5px}
.vb{display:flex;align-items:baseline;gap:10px}
.num{font-family:'Gloock',serif;font-size:46px;line-height:.9;color:${INK}}
.arr{font-family:'PlexMono';font-size:26px;color:${MICRO}}
.vm{font-family:'PlexMonoB';font-size:20px;letter-spacing:.5px;margin-left:6px}
.vm.up,.arr.up{color:${O}}.vm.dn,.arr.dn{color:${GLOSS}}
/* 07 6/2 原圖存證 */
.peb{margin-top:30px;font-family:'PlexMonoB';font-size:21px;color:${O};letter-spacing:3px}
.pwrap{position:relative;flex:1;display:flex;align-items:center;justify-content:center;margin-top:18px;min-height:0}
.pimg{height:100%;max-height:620px;width:auto;border:1px solid ${LINE};box-shadow:0 12px 32px rgba(35,32,27,.14);background:#fff}
.pcap{font-family:"Noto Sans TC";font-weight:500;font-size:23px;color:${GLOSS};line-height:1.55;margin-top:18px}.pcap b{font-weight:900}.pcap .o{color:${O};font-weight:900}
/* 08 dark quote */
.qbig{font-family:"Noto Serif TC",serif;font-weight:700;font-size:78px;letter-spacing:7px;line-height:1.3;margin-top:54px}.qbig .o{font-weight:900;color:${O}}
.qsub{font-family:"Noto Sans TC";font-weight:500;font-size:25px;color:#b7ab98;line-height:1.55;margin-top:36px}
.qask{font-family:"Noto Sans TC";font-weight:500;font-size:24px;color:#d9cdb8;line-height:1.6;margin-top:24px}.qask b{color:${CREAM};font-weight:900}.qask .o{color:${O};font-weight:700}
.qbrand{font-family:"Noto Serif TC",serif;font-weight:900;font-size:40px;letter-spacing:3px;margin-top:36px;color:${CREAM}}.qbrand .o{color:${O}}`

const html=`<!DOCTYPE html><html><head><meta charset="utf-8"><style>${css}</style></head><body>${cards.join('')}</body></html>`
writeFileSync('/Users/chenkuichen/app/test/.tmp/valuation-verify/cards3.html', html)
console.log('wrote cards3.html ·', cards.length, 'cards')
