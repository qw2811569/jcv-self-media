// @ts-check
// 韭菜之聲 · 匯率×台股「慢指針不是先知」教學卡（IG 7 卡 · 1:1 1080×1080）
// 數據：FinMind 2019-2026 · 日報酬相關 −0.44 · 波動台股/台幣=4.6x · 門檻 2021-2026
// 雜誌式編輯版面（workflow 收斂：Swiss 齊左底盤 + 不對稱脊線翻頁 + 印刷側欄）
import { writeFileSync } from 'node:fs'
const O='#F0501C', INK='#23201B', CREAM='#F4EEE1', MICRO='#A99A86', GLOSS='#6F665B', LINE='#D8CDBA'
const HOT='#C0392B', GREEN='#5B7B5B'
const S=1080
const N=7
const head=()=>{const p=String(cards.length+1).padStart(2,'0');return `<div class="meta"><span><b>韭菜之聲</b> · 匯率 × 台股</span><span class="pg">${p} / ${N}</span></div>`}
const foot=(l,r='')=>`<div class="foot"><span>${l}</span><span>${r}</span></div>`
const wm=(t)=>`<div class="wm">${t}</div>`
const cards=[]
const card=(inner,cls='')=>`<div class="card ${cls}"><div class="layer">${inner}</div></div>`

// 01 封面（§4.5G LOCK：kicker 橘 / 主標大字 / 頂錨左對齊）· 不動
cards.push(card(`${head()}
  <div class="cover">
    <div class="kicker">台幣 × 台股 · 7 年連動實測</div>
    <div class="ch1">台幣，<br><span class="o">是台股的先知嗎？</span></div>
    <div class="hook">很多人盯著匯率想提前知道台股。<br>我用 7 年數據算了一次，<span class="o">看到最後有驚喜。</span></div>
    <div class="chips"><span class="tag">關聯多高</span><span class="tag">會不會提前</span><span class="tag">32.5 警戒線</span><span class="tag">怎麼判斷</span></div>
  </div>
  ${wm('韭菜之聲')}${foot('滑下去，看數據講話','觀念分享 · 非投資建議')}`))

// 02 關聯是真的（文左 · 資料表 + pull-quote，手圖右側出血）
cards.push(card(`${head()}
  <div class="stage c02">
    <div class="ghost">02</div>
    <div class="kick"><span class="idx">02</span><span class="tick"></span><span class="sect">關聯</span><span class="en">CORRELATION</span></div>
    <div class="h1">先講關聯，<br><span class="o">是真的。</span></div>
    <img class="illoabs" src="illo-card2.png" alt="">
    <div class="figcap"><span class="k">FIG.1</span>同一批錢 · USD/TWD ↔ 加權指數</div>
    <div class="stats">
      <div class="stat"><span class="v">−0.44</span><span class="l">日報酬相關<span class="u">7年 1823 交易日</span></span></div>
      <div class="stat"><span class="v">−0.55</span><span class="l">近一年更緊<span class="u">RECENT 1Y</span></span></div>
      <div class="stat"><span class="v">93%</span><span class="l">同一個方向<span class="u">SAME DIRECTION</span></span></div>
    </div>
    <div class="pull">同一批錢：外資買台股要換<span class="o">台幣</span>，撤退再換回美元。同一隻手，兩個市場各留一個腳印。</div>
  </div>
  ${foot('FinMind · USD/TWD vs 加權指數 · 2019-2026')}`))

// 03 同一座爐子（翻脊：爐火左下出血 · 文右）
cards.push(card(`${head()}
  <div class="stage c03">
    <div class="ghost">03</div>
    <img class="illoabs" src="illo-card4.png" alt="">
    <div class="kick" style="left:360px"><span class="idx">03</span><span class="tick"></span><span class="sect">機制</span><span class="en">MECHANISM</span></div>
    <div class="h1 mid">因為它們是<br><span class="o">同一座爐子。</span></div>
    <div class="txt"><b>台股是火，匯率是煙。</b>外資加柴，火旺煙高一起漲；抽柴則一起冷。</div>
    <div class="pull">有沒有人在加柴，<span class="o">看那道煙就知道。</span></div>
    <div class="side mech"><div class="lbl">散戶最省事的觀察角度</div><div class="bd">不用追外資買賣超、利差、美元一堆數字。台幣今天偏升還偏貶，就先幫你抓到資金冷熱、台股的大方向。</div></div>
  </div>
  ${foot('機制：外資換匯 ↔ 買賣台股')}`))

// 04 慢指針（題左 · 4.6× callout + 波動比橫條 · 掛鐘右上小 figure）
cards.push(card(`${head()}
  <div class="stage c04">
    <div class="ghost">04</div>
    <div class="kick"><span class="idx">04</span><span class="tick"></span><span class="sect">波動</span><span class="en">VOLATILITY</span></div>
    <div class="h1">匯率是<span class="o">慢指針。</span></div>
    <img class="illoabs" src="illo-card5.png" alt="">
    <div class="gnum" style="font-size:88px">4.6×<span class="cap">台股波動 ÷ 台幣波動</span></div>
    <div class="vsbar">
      <div class="vsrow"><span class="vsk">台股 年化波動</span><span class="vsbarline"><span class="vsfill" style="width:100%;background:${HOT}"></span></span><span class="vsv">20.5%</span></div>
      <div class="vsrow"><span class="vsk">台幣 年化波動</span><span class="vsbarline"><span class="vsfill" style="width:21%;background:${GREEN}"></span></span><span class="vsv">4.4%</span></div>
    </div>
    <div class="txt">台幣動得慢、也動得穩，不像台股天天上沖下洗。</div>
    <div class="pull">波動小，<span class="o">一波短期趨勢反而好抓</span>；下一張看它站在哪一區。</div>
  </div>
  ${foot('年化波動度 · 2021-2026')}`))

// 05 區間（整組核心 · 價位軸圖 hero · 右上 NOW data-tab · 底部警示 + 但書雙欄）
const p2x=(p)=>60+(p-30)/3.6*790   // USD/TWD 30~33.6 → x 60~850
const zY=120,zH=50
const mark=p2x(32.03)
cards.push(card(`${head()}
  <div class="stage c05">
    <div class="ghost">05</div>
    <div class="kick"><span class="idx">05</span><span class="tick"></span><span class="sect">區間</span><span class="en">THE MAP</span></div>
    <div class="h1 sm">台幣站在<span class="o">哪一區？</span></div>
    <div class="nowtab"><div class="k">現在 NOW</div><div class="v">32.0</div><div class="u">USD / TWD</div></div>
    <div class="sub">USD/TWD 價位分區 · <span class="o">近年統計，不是喊點位</span></div>
    <svg viewBox="0 0 900 250" class="riv">
      <defs><pattern id="hz" patternUnits="userSpaceOnUse" width="9" height="9" patternTransform="rotate(45)"><rect width="9" height="9" fill="${HOT}" fill-opacity="0.08"/><line x1="0" y1="0" x2="0" y2="9" stroke="${HOT}" stroke-opacity="0.45" stroke-width="3"/></pattern></defs>
      <line x1="60" y1="${zY+zH/2}" x2="855" y2="${zY+zH/2}" stroke="${LINE}" stroke-width="2"/>
      <rect x="${p2x(30)}" y="${zY}" width="${p2x(31.5)-p2x(30)}" height="${zH}" rx="6" fill="${GREEN}" fill-opacity="0.16"/>
      <rect x="${p2x(31.5)}" y="${zY}" width="${p2x(32.5)-p2x(31.5)}" height="${zH}" rx="6" fill="${O}" fill-opacity="0.12" stroke="${O}" stroke-opacity="0.4" stroke-width="1.5"/>
      <rect x="${p2x(32.5)}" y="${zY}" width="${p2x(33.6)-p2x(32.5)}" height="${zH}" rx="6" fill="url(#hz)" stroke="${HOT}" stroke-width="2"/>
      <circle cx="${mark}" cy="${zY+zH/2}" r="12" fill="${INK}"/>
      <text x="${p2x(30.75)}" y="${zY+zH+30}" text-anchor="middle" class="rcz g">順風區</text>
      <text x="${p2x(30.75)}" y="${zY+zH+55}" text-anchor="middle" class="rcp">&lt; 31.5</text>
      <text x="${p2x(30.75)}" y="${zY+zH+79}" text-anchor="middle" class="rcx">7 成時間多頭</text>
      <text x="${p2x(32)}" y="${zY+zH+30}" text-anchor="middle" class="rcz o">拉鋸帶</text>
      <text x="${p2x(32)}" y="${zY+zH+55}" text-anchor="middle" class="rcp">31.5 ~ 32.5</text>
      <text x="${p2x(32)}" y="${zY+zH+79}" text-anchor="middle" class="rcx">方向不明</text>
      <text x="${p2x(33.05)}" y="${zY+zH+30}" text-anchor="middle" class="rcz h">警戒區</text>
      <text x="${p2x(33.05)}" y="${zY+zH+55}" text-anchor="middle" class="rcp h">&gt; 32.5</text>
      <text x="${p2x(33.05)}" y="${zY+zH+79}" text-anchor="middle" class="rcx h">未來20日翻負</text>
    </svg>
    <div class="side warn"><div class="bd">台幣貶破 <b>32.5</b>：往後 20 日台股平均報酬翻負、翻紅機率跌破五成。強於 <b>31.5</b>：七成時間站在多頭。</div></div>
    <div class="note"><span class="nl">註 NOTE</span>近年這輪貶值週期畫的線，環境變了它會移；是同步的區間狀態，不是破了就先知。</div>
  </div>
  ${foot('2021-2026 · 未來20日 vs 60日均線')}`))

// 06 背離（文左 WHY · 分岔圖右出血 · 底部兩欄對照 + pull）
cards.push(card(`${head()}
  <div class="stage c06">
    <div class="ghost">06</div>
    <div class="kick"><span class="idx">06</span><span class="tick"></span><span class="sect">訊號</span><span class="en">SIGNAL</span></div>
    <div class="h1">最值錢的，<br><span class="o">是背離。</span></div>
    <img class="illoabs" src="illo-card7.png" alt="">
    <div class="figcap"><span class="k">FIG.3</span>同向→重複 · 背離→新資訊</div>
    <div class="txt">同向時，匯率和台股只是<b>重複同一句話</b>，看哪個都一樣，沒有新資訊。背離代表有一股<b>單看匯率看不到的力量</b>在動。</div>
    <div class="two">
      <div><div class="ch o">台幣貶，台股卻不跌</div><div class="ct">有買盤硬吸收賣壓，錢還沒離場。</div></div>
      <div class="div"></div>
      <div><div class="ch g">台幣升，台股卻不漲</div><div class="ct">回流美元沒進股市，可能是出口商拋匯，不是外資回頭。</div></div>
    </div>
    <div class="pull">那股<span class="o">逆著匯率壓力的手</span>，才是還沒被人看到的訊號。</div>
  </div>
  ${foot('看變動與背離，不看絕對價位')}`))

// 07 誠實但書 + 金句（深墨底 · grid flow 保證零溢出）
cards.push(card(`${head()}
  <div class="stage c07">
    <div class="ghost">07</div>
    <div class="honest">
      <div class="hrow"><span class="hn">①</span><span class="ht"><b>同步不是預言</b>　領先力幾乎是零，別拿昨天匯率猜今天漲跌。</span></div>
      <div class="hrow"><span class="hn">②</span><span class="ht"><b>32.5 是這一輪的線</b>　大環境變了會移，不是永久關卡。</span></div>
      <div class="hrow"><span class="hn">③</span><span class="ht"><b>價位不是命運</b>　2021 台幣超強，台股一樣從高點摔下來。</span></div>
    </div>
    <div class="quote">匯率是慢指針，<br><span class="o">不是先知。</span></div>
    <div class="tail">
      <div class="cta">看它站在哪一區，再跟外資、指數對得上，比盯著它今天抖幾下有用得多。<b>想要這張區間圖，私訊我，PDF 給你。</b></div>
      <div class="brand">韭菜之聲<span class="o">.</span></div>
    </div>
  </div>
  ${foot('投資有風險 · 自負盈虧')}`,'dark'))

// ===== CSS =====
const css=`@import url('https://fonts.googleapis.com/css2?family=Noto+Serif+TC:wght@700;900&family=Noto+Sans+TC:wght@500;700;900&display=swap');
@font-face{font-family:'Gloock';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/Gloock-Regular.ttf');}
@font-face{font-family:'PlexMono';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/IBMPlexMono-Regular.ttf');}
@font-face{font-family:'PlexMonoB';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/IBMPlexMono-Bold.ttf');}
*{margin:0;padding:0;box-sizing:border-box}
body{background:#cfc8ba;font-family:"Noto Sans TC",sans-serif;padding:40px;display:flex;flex-wrap:wrap;gap:40px}
.card{width:${S}px;height:${S}px;background:${CREAM};color:${INK};position:relative;overflow:hidden}
.card.dark{background:${INK};color:${CREAM}}
.layer{padding:58px 66px;height:100%;display:flex;flex-direction:column;position:relative;z-index:2}
.meta{display:flex;justify-content:space-between;align-items:baseline;font-family:'PlexMono',monospace;font-size:20px;color:${MICRO};letter-spacing:1px}
.meta b{font-family:"Noto Sans TC";font-weight:900;color:${INK};letter-spacing:2px}
.dark .meta{color:#8a7f70}.dark .meta b{color:${CREAM}}
.pg{letter-spacing:2px}
.foot{margin-top:auto;padding-top:18px;border-top:1px solid ${LINE};display:flex;justify-content:space-between;font-family:'PlexMono';font-size:17px;color:${MICRO};letter-spacing:.5px}
.dark .foot{border-top-color:#3a352c;color:#8a7f70}
.wm{position:absolute;left:0;right:0;top:45%;text-align:center;font-family:"Noto Serif TC",serif;font-weight:900;font-size:104px;letter-spacing:10px;text-indent:10px;color:rgba(35,32,27,.06);z-index:0}
.o{color:${O}}
/* 封面（不動）*/
.cover{text-align:left;margin-top:88px;align-self:stretch}
.kicker{font-family:"Noto Sans TC";font-weight:900;font-size:34px;letter-spacing:5px;color:${O}}
.ch1{font-family:"Noto Serif TC",serif;font-weight:900;font-size:120px;letter-spacing:6px;line-height:1.08;margin-top:40px}.ch1 .o{color:${O}}
.hook{font-family:"Noto Serif TC",serif;font-weight:700;font-size:44px;letter-spacing:3px;line-height:1.55;margin-top:48px}.hook .o{font-weight:900;color:${O}}
.chips{display:flex;gap:12px;margin-top:52px;flex-wrap:wrap}
.tag{font-family:'PlexMono';font-size:19px;color:${MICRO};border:1px solid ${LINE};border-radius:22px;padding:7px 16px}

/* ===== 雜誌系統 · 共用骨架 ===== */
.stage{flex:1;position:relative}
.stage>*{z-index:1}
.illoabs{position:absolute;z-index:0}
.ghost{position:absolute;font-family:'Gloock',serif;font-size:520px;line-height:.7;color:rgba(35,32,27,.05);z-index:0;pointer-events:none;letter-spacing:-8px}
.dark .ghost{color:rgba(244,238,225,.05)}
.kick{position:absolute;top:0;left:0;display:flex;align-items:center;gap:14px}
.kick .idx{font-family:'PlexMono';font-size:20px;letter-spacing:2px;color:${MICRO}}
.kick .tick{width:50px;height:4px;background:${O}}
.kick .sect{font-family:"Noto Sans TC";font-weight:900;font-size:21px;letter-spacing:4px;color:${O}}
.kick .en{font-family:'PlexMono';font-size:15px;letter-spacing:3px;color:${MICRO}}
.h1{position:absolute;left:0;font-family:"Noto Serif TC",serif;font-weight:900;font-size:76px;line-height:1.16;letter-spacing:4px;color:${INK}}
.h1 .o{color:${O}}.h1.sm{font-size:62px}.h1.mid{font-size:66px}
.sub{position:absolute;left:0;font-family:"Noto Sans TC";font-weight:700;font-size:23px;letter-spacing:1px;color:${GLOSS}}.sub .o{color:${O};font-weight:900}
.txt{position:absolute;font-family:"Noto Sans TC";font-weight:500;font-size:25px;line-height:1.6;color:${GLOSS}}.txt b{color:${INK};font-weight:900}
.stats{position:absolute;display:flex;flex-direction:column}
.stat{display:flex;align-items:baseline;justify-content:space-between;gap:20px;padding:15px 0;border-bottom:1px solid ${LINE}}
.stat .v{font-family:'Gloock',serif;font-size:56px;line-height:.9;color:${O}}
.stat .l{font-family:"Noto Sans TC";font-weight:700;font-size:20px;color:${GLOSS};text-align:right;line-height:1.35}
.stat .l .u{display:block;font-family:'PlexMono';font-size:14px;letter-spacing:1px;color:${MICRO};font-weight:400}
.pull{position:absolute;left:0;border-left:4px solid ${O};padding-left:24px;font-family:"Noto Serif TC",serif;font-weight:700;font-size:33px;line-height:1.45;letter-spacing:1px;color:${INK}}.pull .o{color:${O}}.dark .pull{color:${CREAM}}
.side{position:absolute;padding:4px 0 4px 22px}
.side .lbl{font-family:"Noto Sans TC";font-weight:900;font-size:19px;letter-spacing:2px}
.side .bd{font-family:"Noto Sans TC";font-weight:500;font-size:24px;line-height:1.55;color:${INK};margin-top:9px}
.side.warn{border-left:4px solid ${HOT}}.side.warn .lbl,.side.warn .bd b{color:${HOT}}.side.warn .bd{font-weight:700}
.side.mech{border-left:4px solid ${O}}.side.mech .lbl{color:${O}}
.note{position:absolute;border-top:1px solid ${LINE};padding-top:14px;font-family:"Noto Sans TC";font-weight:500;font-size:22px;line-height:1.55;color:${MICRO}}
.note .nl{display:block;font-family:'PlexMono';font-size:14px;letter-spacing:3px;color:${O};margin-bottom:8px}
.note b{color:${INK};font-weight:900}
.figcap{position:absolute;font-family:"Noto Sans TC";font-weight:500;font-size:20px;color:${MICRO}}
.figcap .k{font-family:'PlexMono';font-size:14px;letter-spacing:2px;margin-right:8px}
.gnum{position:absolute;left:0;font-family:'Gloock',serif;color:${O};line-height:.86}
.gnum .cap{display:block;font-family:'PlexMono';font-size:15px;letter-spacing:2px;color:${GLOSS};margin-top:8px}
.nowtab{position:absolute;right:0;border:1.5px solid ${O};background:rgba(240,80,28,.05);padding:12px 18px;text-align:right}
.nowtab .k{font-family:'PlexMono';font-size:15px;letter-spacing:2px;color:${GLOSS}}
.nowtab .v{font-family:'Gloock',serif;font-size:52px;line-height:1.05;color:${O}}
.nowtab .u{font-family:'PlexMono';font-size:14px;color:${MICRO}}
.two{position:absolute;display:grid;grid-template-columns:1fr 1px 1fr;column-gap:36px;align-items:center}
.two .div{background:${LINE};align-self:center;height:112px}
.two .ch{font-family:"Noto Serif TC",serif;font-weight:900;font-size:26px;line-height:1.3}
.two .ch.o{color:${O}}.two .ch.g{color:${GREEN}}
.two .ct{font-family:"Noto Sans TC";font-weight:500;font-size:23px;line-height:1.5;color:${GLOSS};margin-top:12px}
/* 波動比橫條（沿用，04 覆寫成 absolute）*/
.vsbar{display:flex;flex-direction:column;gap:22px}
.vsrow{display:flex;align-items:center;gap:20px}
.vsk{font-family:"Noto Sans TC";font-weight:700;font-size:24px;color:${INK};min-width:190px;text-align:left}
.vsbarline{flex:1;height:26px;background:rgba(35,32,27,.06);border-radius:13px;overflow:hidden}
.vsfill{display:block;height:100%;border-radius:13px}
.vsv{font-family:'Gloock',serif;font-size:34px;min-width:100px;text-align:right}
/* 價位軸 SVG（沿用）*/
.riv{width:100%;max-width:900px}
.rcsnap{font-family:'PlexMono';font-size:15px;fill:${INK};letter-spacing:.5px}
.rcz{font-family:"Noto Sans TC";font-weight:900;font-size:21px;fill:${GLOSS}}.rcz.g{fill:${GREEN}}.rcz.o{fill:${O}}.rcz.h{fill:${HOT}}
.rcp{font-family:'Gloock',serif;font-size:26px;fill:${INK}}.rcp.h{fill:${HOT}}
.rcx{font-family:'PlexMono';font-size:16px;fill:${GLOSS}}.rcx.h{font-family:'PlexMonoB';fill:${HOT}}
/* 07 深底金句（grid flow）*/
.dark .stage{display:grid;grid-template-rows:auto auto 1fr;gap:30px}
.honest{display:flex;flex-direction:column;gap:18px;margin-top:32px}
.hrow{display:grid;grid-template-columns:46px 1fr;column-gap:18px;align-items:baseline}
.hrow .hn{font-family:'Gloock',serif;font-size:36px;color:${O};line-height:1}
.hrow .ht{font-family:"Noto Sans TC";font-weight:500;font-size:25px;line-height:1.5;color:#c9bda8}
.hrow .ht b{color:${CREAM};font-weight:900}
.quote{align-self:start;font-family:"Noto Serif TC",serif;font-weight:900;font-size:80px;letter-spacing:4px;line-height:1.22;color:${CREAM}}.quote .o{color:${O}}
.tail{display:flex;justify-content:space-between;align-items:flex-end;gap:30px}
.cta{max-width:640px;font-family:"Noto Sans TC";font-weight:500;font-size:24px;line-height:1.6;color:#d9cdb8}.cta b{color:${CREAM};font-weight:900}
.brand{flex-shrink:0;font-family:"Noto Serif TC",serif;font-weight:900;font-size:40px;letter-spacing:3px;color:${CREAM}}.brand .o{color:${O}}

/* ===== 逐卡定位 ===== */
.c02 .ghost{right:-40px;bottom:-140px}
.c02 .h1{top:60px;width:560px}
.c02 .illoabs{top:250px;right:-40px;width:560px;transform:rotate(-3deg)}
.c02 .figcap{right:70px;top:602px;text-align:right}
.c02 .stats{top:330px;left:0;width:380px}
.c02 .pull{bottom:0;width:760px}

.c03 .ghost{right:-40px;top:-150px}
.c03 .illoabs{left:-40px;bottom:20px;height:560px;width:auto}
.c03 .h1{top:90px;left:360px;width:588px}
.c03 .txt{top:300px;left:360px;width:588px}
.c03 .pull{top:470px;left:360px;width:588px}
.c03 .side{top:630px;left:360px;width:588px}

.c04 .ghost{left:-60px;bottom:-150px}
.c04 .h1{top:60px;width:620px}
.c04 .illoabs{top:110px;right:-20px;width:320px}
.c04 .gnum{top:250px}
.c04 .vsbar{position:absolute;top:460px;left:0;width:760px;margin:0}
.c04 .txt{top:634px;left:0;width:600px}
.c04 .pull{bottom:0;width:720px}

.c05 .ghost{right:-50px;bottom:-140px}
.c05 .h1{top:56px;width:600px}
.c05 .nowtab{top:40px;width:190px}
.c05 .sub{top:130px}
.c05 .riv{position:absolute;top:248px;left:0;width:948px;max-width:none;margin:0}
.c05 .side.warn{top:600px;left:0;width:560px}
.c05 .note{top:600px;left:600px;width:348px}

.c06 .ghost{left:-50px;top:-150px}
.c06 .h1{top:60px;width:400px}
.c06 .illoabs{top:150px;right:-40px;width:480px}
.c06 .figcap{right:60px;top:470px;text-align:right}
.c06 .txt{top:255px;left:0;width:470px}
.c06 .two{top:560px;left:0;width:948px}
.c06 .pull{bottom:0;width:840px}

.c07 .ghost{right:-40px;bottom:-160px}`

const html=`<!DOCTYPE html><html><head><meta charset="utf-8"><style>${css}</style></head><body>${cards.join('')}</body></html>`
writeFileSync('/Users/chenkuichen/app/test/docs/self-media/podcast/匯率與台股/cards.html', html)
console.log('wrote cards.html ·', cards.length, 'cards')
