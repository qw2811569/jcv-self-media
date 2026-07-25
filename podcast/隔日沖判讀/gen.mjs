// @ts-check
// 韭菜之聲 · 如何判斷隔日沖(1:1 1080×1080) · 承估值三把尺 part1 權威設計系統
// 資料底:EP39 research §6/§11 + .tmp/ep39-overnight-dump/consensus.md 官方回測(81,027 股票日)
import { writeFileSync } from 'node:fs'
const O='#F0501C', INK='#23201B', CREAM='#F4EEE1', MICRO='#A99A86', GLOSS='#6F665B', LINE='#D8CDBA', GRAYBG='#E4DACA'
const S=1080
const N=7
const head=(p)=>`<div class="meta"><span><b>韭菜之聲</b> · 隔日沖判讀</span><span class="pg">${p} / 0${N}</span></div>`
const foot=(l)=>`<div class="foot"><span>${l}</span><span>觀念分享 · 非投資建議</span></div>`
const wm=`<div class="wm">韭菜之聲</div>`
// §E.1 星期由程式算，禁手打
const wd=(iso)=>['日','一','二','三','四','五','六'][new Date(`${iso}T00:00:00Z`).getUTCDay()]
const dchip=(iso)=>`${iso}（${wd(iso)}）`
const cards=[]

// 01 封面
cards.push(`<div class="card"><div class="layer">
  ${head('01')}
  <div class="cv">
    <div class="lead">教你自己判斷</div>
    <div class="ch1"><span class="o">隔日沖</span><br><span class="ch1b">判讀：漲停鎖死之後</span></div>
    <div class="hook">三個免費數字、收盤後五分鐘，<br><span class="o">把明天的賣壓風險圈出來</span>。</div>
    <div class="chips"><span class="tag">漲停了嗎</span><span class="tag">量大嗎</span><span class="tag">今天有多短</span></div>
  </div>
  ${wm}${foot('滑下去，一題一張')}
</div></div>`)

// 03 第一題+第二題
cards.push(`<div class="card"><div class="layer">
  ${head('02')}
  <div class="rk">第一題 · 第二題 · 圈的是賣壓風險，不是抓主力</div>
  <div class="chap">漲停了嗎？<span class="o">量大嗎？</span></div>
  <div class="row"><div class="rwl">第一題 · 漲停了嗎</div><div class="rfv">今天漲 <b>7%</b> 以上，或漲停</div><div class="rmini">大漲是母體篩選條件。沒大漲，隔日沖題目不成立。</div></div>
  <div class="row"><div class="rwl">第二題 · 量大嗎</div><div class="rfv">量比 = 今天量 ÷ 近20日均量 ≥ <b>3 倍</b></div><div class="rmini">跟它自己比，不是跟別檔比。券商 App 個股頁看均量就有。</div></div>
  <div class="eg"><div class="egl">注意</div><div class="egv">量大單獨看幾乎沒有預測力：回測裡大漲隔天本來就約 <span class="n">4</span> 成收黑，量大只讓這個數字多 <span class="n">3</span> 個百分點。<b>它要跟第三題一起看。</b></div></div>
  ${wm}${foot('量大不大，跟自己比')}
</div></div>`)

// 04 第三題
cards.push(`<div class="card"><div class="layer">
  ${head('03')}
  <div class="rk">第三題</div>
  <div class="chap">今天<span class="o">有多短？</span></div>
  <div class="row"><div class="rwl">看什麼</div><div class="rfv">當沖率 ≥ <b>4 成</b></div><div class="rmini">當沖率 = 當沖量 ÷ 總成交量。官方每天盤後公布。</div></div>
  <div class="eg"><div class="egl">陷阱</div><div class="egv">40% 聽起來很高，其實大漲的股票裡<b>三分之一都超過 40%</b>，一點都不稀奇。</div></div>
  <div class="eg"><div class="egl">極端值</div><div class="egv">當沖率超過 <span class="n">5</span> 成，大漲股裡只有 <span class="n">14%</span> 會出現，那才是真的短。</div></div>
  <div class="punch">量比跟當沖率，<span class="o">兩道旗標同時亮，風險就圈起來了。</span></div>
  ${wm}${foot('當沖率看短，官方盤後公布')}
</div></div>`)

// 05 回測開獎
cards.push(`<div class="card"><div class="layer">
  ${head('04')}
  <div class="chap">圈起來的股票，<span class="o">隔天怎麼了？</span></div>
  <div class="lead2">官方收盤資料回測：2026 年 2 到 7 月，81,027 個股票日、6,142 次單日大漲，全部跑一遍。</div>
  <div class="vs">
    <div class="vcol hot2"><div class="vt">兩旗標同亮組</div><div class="vd">量比 ≥3 倍 ＋ 當沖率 ≥4 成</div><div class="vnum">50<span class="pct">%</span></div><div class="vx">隔天收黑機率</div><div class="vavg">平均只剩 <b>+0.7%</b></div></div>
    <div class="vcol"><div class="vt">乾淨組</div><div class="vd">量不大、當沖也不高</div><div class="vnum g">38<span class="pct">%</span></div><div class="vx">隔天收黑機率</div><div class="vavg">平均還有 <b>+2.3%</b></div></div>
  </div>
  <div class="punch">五成收黑就是丟銅板，這套條件幫你圈出哪裡風險高，<span class="o">但不能告訴你明天一定怎樣。</span></div>
  ${wm}${foot('TWSE / TPEx 官方收盤 · 2026/2–7 回測')}
</div></div>`)

// 06 中美晶四天
cards.push(`<div class="card"><div class="layer">
  ${head('05')}
  <div class="rk">實例復盤 · ${dchip('2026-07-13')} → ${dchip('2026-07-16')}</div>
  <div class="chap">中美晶四天，<span class="o">完整走一遍。</span></div>
  <div class="days">
    <div class="day"><div class="dd">${dchip('2026-07-13')}</div><div class="dv">漲停鎖死 · 量只有平常一半 · 當沖率 22%</div><div class="dr up">隔天再漲 +9.3%</div></div>
    <div class="day"><div class="dd">${dchip('2026-07-14')}</div><div class="dv">又大漲 · 量上來了 · 當沖率 64%</div><div class="dr up">隔天再漲 +9.9%</div></div>
    <div class="day"><div class="dd">${dchip('2026-07-15')}</div><div class="dv">第三根大漲 · 量比 2.2 倍 · 當沖率 61%</div><div class="dr dn">${dchip('2026-07-16')} 跳空一路走低 −6.8%</div></div>
  </div>
  <div class="punch">當沖率 64% 那天隔天還是漲，61% 那天隔天跌 6.8%。<span class="o">先驗只是起點，隔天開盤見真章。</span></div>
  ${wm}${foot('低量鎖停＝惜售，風險不是消失，是往後推')}
</div></div>`)

// 06 圈完之後：開盤價風險梯度
cards.push(`<div class="card"><div class="layer">
  ${head('06')}
  <div class="rk">圈完之後</div>
  <div class="chap">隔天早上，<span class="o">先看開盤價。</span></div>
  <div class="lead2">賣壓有沒有兌現，開盤第一分鐘就有線索（樣本外驗證）：</div>
  <div class="days">
    <div class="day"><div class="dd">平盤開，或開低</div><div class="drow"><span class="dnum o2">63%</span><span class="dlab">收黑機率</span></div><div class="dnote">賣壓兌現最常見的一型</div></div>
    <div class="day"><div class="dd">小開高（3% 內）</div><div class="drow"><span class="dnum">43%</span><span class="dlab">收黑機率</span></div><div class="dnote">丟銅板，這種最難</div></div>
    <div class="day"><div class="dd">跳空 3% 以上</div><div class="drow"><span class="dnum g2">25%↓</span><span class="dlab">收黑機率</span></div><div class="dnote">賣壓通常沒兌現</div></div>
  </div>
  <div class="punch">這個梯度拿來看風險兌不兌現，剛剛好。手上有的照自己的規則走；<span class="o">想追的，這筆錢統計上省下來。</span></div>
  ${wm}${foot('TWSE / TPEx 官方 · 2026/2–7 · 樣本外驗證')}
</div></div>`)

cards.push(`<div class="card dark"><div class="layer">
  ${head('07')}
  <div class="qbig">籌碼乾不乾淨，<br><span class="o">量縮會說話。</span></div>
  <div class="qsub">量縮加低當沖＝大戶沒走。這類漲停隔天收黑僅 38%，平均還漲 2.3%，中美晶那四天的第一根就是這型。兩道旗標同亮就相反：收黑五成、只剩 +0.7%。足跡騙不了人。</div>
  <div class="qask"><b>量比、當沖率，兩道旗標。</b>我們手上的持股，<span class="o">亮了幾道？</span></div>
  <div class="qbrand">韭菜之聲<span class="o">.</span></div>
  ${foot('投資有風險 · 自負盈虧')}
</div></div>`)

const css=`@import url('https://fonts.googleapis.com/css2?family=Noto+Serif+TC:wght@700;900&family=Noto+Sans+TC:wght@500;700;900&display=swap');
@font-face{font-family:'Gloock';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/Gloock-Regular.ttf');}
@font-face{font-family:'PlexMono';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/IBMPlexMono-Regular.ttf');}
@font-face{font-family:'PlexMonoB';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/IBMPlexMono-Bold.ttf');}
*{margin:0;padding:0;box-sizing:border-box}
body{background:#cfc8ba;font-family:"Noto Sans TC",sans-serif;padding:40px;display:flex;flex-wrap:wrap;gap:40px}
.card{width:${S}px;height:${S}px;background:${CREAM};color:${INK};position:relative;overflow:hidden}
.card.dark{background:${INK};color:${CREAM}}
.layer{position:absolute;inset:0;padding:64px 76px;display:flex;flex-direction:column;z-index:2}
.meta{display:flex;justify-content:space-between;font-family:"Noto Sans TC",sans-serif;font-weight:700;font-size:20px;color:${MICRO};letter-spacing:1.5px;margin-bottom:8px}
.meta b{font-family:"Noto Sans TC";font-weight:700;color:${INK};letter-spacing:2px}
.card.dark .meta b{color:${CREAM}}
.foot{margin-top:auto;padding-top:16px;border-top:1px solid ${LINE};display:flex;justify-content:space-between;font-family:"Noto Sans TC",sans-serif;font-weight:500;font-size:18px;color:${MICRO};letter-spacing:.5px}
.card.dark .foot{border-top-color:rgba(244,238,225,.2)}
.wm{position:absolute;left:0;right:0;top:47%;text-align:center;font-family:"Noto Serif TC","Songti TC",serif;font-weight:900;font-size:150px;letter-spacing:16px;text-indent:16px;color:rgba(35,32,27,.045);z-index:0}
.o{color:${O}}
.n{font-family:'Gloock',serif;font-size:1.12em}
.cv{margin-top:54px;display:flex;flex-direction:column;gap:34px}
.lead{font-family:'PlexMonoB';font-size:25px;color:${GLOSS};letter-spacing:5px}
.ch1{font-family:"Noto Serif TC","Songti TC",serif;font-weight:900;font-size:104px;line-height:1.22;letter-spacing:8px}
.ch1b{font-size:86px}
.hook{font-family:"Noto Serif TC",serif;font-weight:700;font-size:37px;line-height:1.55;color:${GLOSS}}
.hook .o{font-weight:900}
.chips{display:flex;gap:14px;margin-top:6px}
.tag{font-family:"Noto Sans TC";font-weight:700;font-size:25px;padding:12px 24px;border:2px solid ${INK};border-radius:999px;letter-spacing:2px}
.chap{font-family:"Noto Serif TC","Songti TC",serif;font-weight:900;font-size:64px;letter-spacing:5px;line-height:1.28;margin:14px 0 8px}
.rk{font-family:'PlexMonoB';font-size:22px;color:${O};letter-spacing:4px;margin-top:10px}
.lead2{font-family:"Noto Sans TC";font-weight:500;font-size:28px;line-height:1.6;color:${GLOSS};margin:10px 0 6px}
.steps{display:flex;flex-direction:column;gap:24px;margin:26px 0 10px}
.step{display:flex;gap:26px;align-items:flex-start}
.sn{font-family:'Gloock',serif;font-size:52px;color:${O};width:64px;flex:none;text-align:center;line-height:1}
.st{font-family:"Noto Serif TC",serif;font-weight:900;font-size:36px;letter-spacing:2px;margin-bottom:8px}
.sx{font-family:"Noto Sans TC";font-weight:500;font-size:27px;line-height:1.62;color:${GLOSS}}
.sx b{color:${INK};font-weight:900}
.row{margin:16px 0;padding:22px 26px;background:rgba(35,32,27,.035);border-left:5px solid ${O};border-radius:0 12px 12px 0}
.rwl{font-family:'PlexMonoB';font-size:20px;color:${GLOSS};letter-spacing:3px;margin-bottom:10px}
.rfv{font-family:"Noto Serif TC",serif;font-weight:900;font-size:40px;letter-spacing:1px;margin-bottom:8px}
.rfv b{color:${O}}
.rmini{font-family:"Noto Sans TC";font-weight:500;font-size:24px;line-height:1.55;color:${GLOSS}}
.eg{margin:14px 0;padding:20px 26px;background:${GRAYBG};border-radius:14px}
.egl{font-family:'PlexMonoB';font-size:19px;color:${O};letter-spacing:3px;margin-bottom:8px}
.egv{font-family:"Noto Sans TC";font-weight:500;font-size:26px;line-height:1.6}
.egv b{font-weight:900}
.punch{margin-top:auto;padding:20px 0 14px;font-family:"Noto Serif TC",serif;font-weight:700;font-size:31px;line-height:1.5}
.punch .o{font-weight:900}
.vs{display:flex;gap:26px;margin:22px 0 6px}
.vcol{flex:1;padding:30px 28px;border:2.5px solid ${LINE};border-radius:18px;display:flex;flex-direction:column;gap:10px}
.vcol.hot2{border-color:${O};background:rgba(240,80,28,.05)}
.vt{font-family:"Noto Serif TC",serif;font-weight:900;font-size:31px;letter-spacing:2px}
.vd{font-family:"Noto Sans TC";font-weight:500;font-size:22px;color:${GLOSS};min-height:60px}
.vnum{font-family:'Gloock',serif;font-size:120px;line-height:1;color:${O};margin-top:6px}
.vnum.g{color:${GLOSS}}
.vnum .pct{font-size:52px}
.vx{font-family:'PlexMonoB';font-size:19px;color:${MICRO};letter-spacing:2px}
.vavg{font-family:"Noto Sans TC";font-weight:500;font-size:24px;color:${GLOSS};margin-top:4px}
.vavg b{font-weight:900;color:${INK}}
.days{display:flex;flex-direction:column;gap:14px;margin:18px 0 6px}
.day{padding:16px 26px;background:rgba(35,32,27,.035);border-radius:14px;display:flex;flex-direction:column;gap:8px}
.dd{font-family:'PlexMonoB';font-size:20px;color:${GLOSS};letter-spacing:2px}
.dv{font-family:"Noto Sans TC";font-weight:700;font-size:27px;letter-spacing:.5px}
.dr{font-family:"Noto Serif TC",serif;font-weight:900;font-size:29px}
.dr.up{color:${O}}
.dr.dn{color:${GLOSS}}
.drow{display:flex;align-items:baseline;gap:16px;margin:4px 0 2px}
.dnum{font-family:'Gloock',serif;font-size:56px;line-height:1;color:${INK}}
.dnum.o2{color:${O}}
.dnum.g2{color:${GLOSS}}
.dlab{font-family:'PlexMonoB';font-size:17px;color:${MICRO};letter-spacing:2px}
.dnote{font-family:"Noto Sans TC";font-weight:500;font-size:23px;color:${GLOSS}}
.qbig{font-family:"Noto Serif TC","Songti TC",serif;font-weight:900;font-size:88px;line-height:1.3;letter-spacing:6px;margin-top:70px}
.qsub{font-family:"Noto Sans TC";font-weight:500;font-size:29px;line-height:1.7;color:rgba(244,238,225,.75);margin-top:44px}
.qask{font-family:"Noto Sans TC";font-weight:500;font-size:29px;line-height:1.7;margin-top:34px}
.qask b{font-weight:900}
.qbrand{font-family:"Noto Serif TC",serif;font-weight:900;font-size:34px;letter-spacing:4px;margin-top:auto;padding-bottom:14px}
`
const html=`<!DOCTYPE html><html lang="zh-Hant"><head><meta charset="utf-8"><style>${css}</style></head><body>${cards.join('\n')}</body></html>`
writeFileSync(new URL('./cards.html', import.meta.url), html)
console.log(`wrote cards.html (${cards.length} cards)`)
