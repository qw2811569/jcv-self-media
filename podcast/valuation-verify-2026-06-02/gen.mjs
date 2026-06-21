// @ts-check
// 韭菜之聲 · 估值三把尺驗票 IG 卡(7 張 4:5 · cream/橘 · 資料驅動站牌)
// 重構:這是「估值算法示範→驗票」非選股明牌(用戶 6/2 只是範例,沒上車)
import { writeFileSync } from 'node:fs'

const O = '#F4541E', INK = '#1C1916', GRAY = '#857C70', CREAM = '#F6F1E7', PAPER = '#FBF8F1', LINE = '#E2D9C8'

// 站牌資料(6/2 原始算 + 6/18 驗票)
const stocks = [
  {
    name: '台燿', code: '6274', tag: '尺說接近高壓 → 真的進高壓',
    min: 480, max: 2200, ride: 540,
    safe: [1201, 1394], high: [1801, 2091],
    p0602: 1705, p0618: 1835, chg: '+7.6%', up: true,
    rev: '5月 47.94億 · 續創高 ↑',
    pos: '高壓站外 → 坐進高壓站', verdict: '6/2 說接近高壓，6/18 真的坐進 1801–2091。',
  },
  {
    name: '立隆電', code: '2472', tag: '尺說已在高壓 → 守在高壓',
    min: 100, max: 460, ride: 119,
    safe: [243, 285], high: [364, 427],
    p0602: 392, p0618: 402, chg: '+2.6%', up: true,
    rev: '5月 12.1億 · 小升 ↑',
    pos: '高壓站內 · 往上緣靠', verdict: '6/2 已在高壓，6/18 還在高壓，而且更靠上緣。',
  },
  {
    name: '頎邦', code: '6147', tag: '尺說估值偏高/過站 → 真的回落',
    min: 40, max: 300, ride: 54.8,
    safe: [190, 210], high: null, // 無高壓站；210 以上=過下車站風險延伸
    overStation: 210,
    p0602: 285.5, p0618: 252.0, chg: '−11.7%', up: false,
    rev: '5月 21.58億 · 持平略降 →',
    pos: '過下車站 → 仍過站但動能轉弱', verdict: '不是續噴，是回落；但 6/2 說已過下車站，風險警報有效。',
  },
]

const W = 1080, H = 1350
const head = (kicker, page) => `<div class="rh"><span class="s">韭菜之聲</span> · 估值三把尺驗票 · 2026/6/2→6/18</span><span class="pg">${page} / 07</span></div>`
const foot = (left) => `<div class="rf"><span>${left}</span><span>觀念分享 · 過去驗證不代表未來 · 非投資建議</span></div>`
const wm = `<div class="wm">韭菜之聲</div>`

// 站牌 SVG（資料驅動 priceToX，每檔獨立 scale）
function stationSVG(s) {
  const L = 70, R = 1010, w = R - L, axisY = 150
  const x = (p) => L + ((p - s.min) / (s.max - s.min)) * w
  let bands = ''
  // 下車安全帶（淡橘框）
  bands += `<rect x="${x(s.safe[0]).toFixed(1)}" y="${axisY-34}" width="${(x(s.safe[1])-x(s.safe[0])).toFixed(1)}" height="68" rx="8" fill="#F4541E" fill-opacity="0.10" stroke="#F4541E" stroke-opacity="0.5" stroke-width="2"/>`
  bands += `<text x="${((x(s.safe[0])+x(s.safe[1]))/2).toFixed(1)}" y="${axisY-46}" text-anchor="middle" class="bl">下車安全帶 ${s.safe[0]}–${s.safe[1]}</text>`
  // 高壓站（橘 hatch = 風險區）或過站延伸
  if (s.high) {
    bands += `<rect x="${x(s.high[0]).toFixed(1)}" y="${axisY-34}" width="${(x(s.high[1])-x(s.high[0])).toFixed(1)}" height="68" rx="8" fill="url(#hatch)" stroke="#F4541E" stroke-width="2.5"/>`
    bands += `<text x="${((x(s.high[0])+x(s.high[1]))/2).toFixed(1)}" y="${axisY-46}" text-anchor="middle" class="bl" style="fill:#C0392B;font-weight:700">⚠ 高壓站 ${s.high[0]}–${s.high[1]}（風險區）</text>`
  } else {
    bands += `<rect x="${x(s.overStation).toFixed(1)}" y="${axisY-34}" width="${(R-x(s.overStation)).toFixed(1)}" height="68" rx="8" fill="url(#hatch)" stroke="#C9BCA8" stroke-width="2" stroke-dasharray="5 4"/>`
    bands += `<text x="${((x(s.overStation)+R)/2).toFixed(1)}" y="${axisY-46}" text-anchor="middle" class="bl" style="fill:#857C70;font-weight:700">⚠ 過下車站（估值偏高）</text>`
  }
  // 軸
  let svg = `<line x1="${L}" y1="${axisY}" x2="${R}" y2="${axisY}" stroke="${LINE}" stroke-width="3"/>`
  // 上車站
  const xr = x(s.ride)
  svg += `<circle cx="${xr.toFixed(1)}" cy="${axisY}" r="7" fill="none" stroke="${GRAY}" stroke-width="3"/>`
  svg += `<text x="${xr.toFixed(1)}" y="${axisY+44}" text-anchor="middle" class="sx">3/2 上車 ${s.ride}</text>`
  // 6/2（空心）→ 6/18（實心）+ 箭頭
  const x0 = x(s.p0602), x1 = x(s.p0618)
  const arrowColor = s.up ? O : GRAY
  svg += `<line x1="${x0.toFixed(1)}" y1="${axisY}" x2="${x1.toFixed(1)}" y2="${axisY}" stroke="${arrowColor}" stroke-width="5"/>`
  // 箭頭頭
  const dir = x1 >= x0 ? 1 : -1
  svg += `<path d="M ${x1.toFixed(1)} ${axisY} l ${(-dir*16)} -9 l 0 18 z" fill="${arrowColor}"/>`
  svg += `<circle cx="${x0.toFixed(1)}" cy="${axisY}" r="10" fill="${PAPER}" stroke="${INK}" stroke-width="3"/>`
  svg += `<circle cx="${x1.toFixed(1)}" cy="${axisY}" r="11" fill="${arrowColor}" stroke="${PAPER}" stroke-width="3"/>`
  svg += `<text x="${x0.toFixed(1)}" y="${axisY-58}" text-anchor="middle" class="sd" style="fill:${INK}">6/2 ${s.p0602}</text>`
  svg += `<text x="${x1.toFixed(1)}" y="${axisY+44}" text-anchor="middle" class="sd" style="fill:${arrowColor}">6/18 ${s.p0618}</text>`
  return `<svg viewBox="0 0 1080 230" class="stsvg"><defs><pattern id="hatch" patternUnits="userSpaceOnUse" width="9" height="9" patternTransform="rotate(45)"><rect width="9" height="9" fill="#F4541E" fill-opacity="0.07"/><line x1="0" y1="0" x2="0" y2="9" stroke="#F4541E" stroke-opacity="0.35" stroke-width="3"/></pattern></defs>${bands}${svg}</svg>`
}

// ===== 7 張卡 =====
const cards = []

// 1 封面
cards.push(`<div class="card cover"><div class="pad">
  ${head('封面', '01')}
  <div class="ckick">估值三把尺 · 6/2 → 6/18 驗票</div>
  <div class="ch1">魚尾留給別人搶！</div>
  <div class="ch2">3 檔<span class="o">驗票</span>，這檔<span class="o">坐進高壓站</span> ⚡</div>
  <div class="csub">6/2 我用三把尺示範怎麼算「下車站」，這三檔只是<b>範例不是明牌</b>。<br>3 週後回來驗票：這把尺到底準不準？</div>
  <div class="ckpi"><div class="k"><div class="kv o">台燿</div><div class="kl">進高壓</div></div><div class="k"><div class="kv o">立隆電</div><div class="kl">守高壓</div></div><div class="k"><div class="kv" style="color:#857C70">頎邦</div><div class="kl">回落</div></div></div>
  <div class="cnote">三把尺，三檔都量對了方向。</div>
  ${wm}${foot('事前畫的線 · 事後不偷改')}
</div></div>`)

// 2 三把尺(白話)
cards.push(`<div class="card"><div class="pad">
  ${head('三把尺', '02')}
  <div class="h1">股價高，<span class="o">不一定貴。</span></div>
  <div class="lead">先看現在：股價是基本面的<b>幾倍</b>；再反推：合理股價 = 合理倍數 × 基本面。</div>
  <div class="rulers">
    <div class="ru"><div class="rt">本益比 <span class="re">P/E</span></div><div class="rd">看一年<b>賺多少</b></div><div class="rx">穩定賺錢的公司用這把 · 合理股價 = 合理本益比 × EPS</div></div>
    <div class="ru"><div class="rt">股價營收比 <span class="re">P/S</span></div><div class="rd">看一年<b>營收多大</b></div><div class="rx">成長/轉機股用 · App 找不到：市值 ÷ 近 12 月營收</div></div>
    <div class="ru"><div class="rt">股價淨值比 <span class="re">P/B</span></div><div class="rd">看每股<b>家底多厚</b></div><div class="rx">景氣循環、資產重的公司用這把</div></div>
  </div>
  <div class="tip">把三把尺代進真股票，畫出「上車站 → 下車安全帶 → 高壓站」→</div>
  ${wm}${foot('機構的邏輯 · 散戶的語言')}
</div></div>`)

// 3 6/2 凍結票根
cards.push(`<div class="card"><div class="pad">
  ${head('6/2 凍結票根', '03')}
  <div class="h1">6/2 畫的站牌，<span class="o">釘住不改。</span></div>
  <div class="lead">這是 6/2 當天用三把尺算出來的站牌。<b>以下數字不回頭改</b>，6/18 直接拿來對。</div>
  <div class="tickets">
  ${stocks.map(s=>`<div class="ticket"><div class="tk-h"><span class="tk-n">${s.name}</span><span class="tk-c">${s.code}</span></div>
    <div class="tk-r"><span>3/2 上車</span><b>${s.ride}</b></div>
    <div class="tk-r"><span>下車安全帶</span><b>${s.safe[0]}–${s.safe[1]}</b></div>
    <div class="tk-r"><span>${s.high?'高壓站':'過站區'}</span><b>${s.high?s.high[0]+'–'+s.high[1]:'> '+s.overStation}</b></div>
    <div class="tk-r o"><span>6/2 當時</span><b>${s.p0602}</b></div>
  </div>`).join('')}
  </div>
  ${wm}${foot('6/2 原始計算 · 不偷換尺')}
</div></div>`)

// 4 主驗票頁(站牌位移)
cards.push(`<div class="card"><div class="pad">
  ${head('驗票', '04')}
  <div class="h1">6/2 的線，<span class="o">6/18 走到哪？</span></div>
  <div class="lead"><span class="dot-o">●</span> 6/18 實心　<span class="dot-h">○</span> 6/2 空心　橘=往上 灰=回落　<b style="color:#C0392B">斜線=高壓風險區，不是目標價</b></div>
  <div class="stations">
  ${stocks.map(s=>`<div class="st"><div class="st-h"><span class="st-n">${s.name} <small>${s.code}</small></span><span class="st-tag ${s.up?'up':'dn'}">${s.tag}</span></div>${stationSVG(s)}</div>`).join('')}
  </div>
  ${wm}${foot('站牌帶＝真價格區間，非等距裝飾')}
</div></div>`)

// 5 數字對帳 + 誠實復盤
cards.push(`<div class="card"><div class="pad">
  ${head('對帳 + 復盤', '05')}
  <div class="h1">準的不是神預測，<span class="o">是風險位置。</span></div>
  <table class="vtab"><colgroup><col style="width:22%"><col style="width:30%"><col style="width:24%"><col style="width:24%"></colgroup>
    <tr><th class="l">個股</th><th>6/2 → 6/18</th><th>站位變化</th><th>5月營收</th></tr>
    ${stocks.map(s=>`<tr><td class="nm">${s.name}<small>${s.code}</small></td><td class="px">${s.p0602} → ${s.p0618} <b class="${s.up?'o':'gr'}">${s.chg}</b></td><td class="ps">${s.pos}</td><td class="rv">${s.rev}</td></tr>`).join('')}
  </table>
  <div class="recap">
    <div class="rc"><b class="o">台燿</b>　${stocks[0].verdict}</div>
    <div class="rc"><b class="o">立隆電</b>　${stocks[1].verdict}</div>
    <div class="rc"><b style="color:#857C70">頎邦</b>　${stocks[2].verdict}</div>
  </div>
  <div class="honest">三檔方向都被尺量對：往上的進高壓、往下的真回落。<b>尺量的是風險位置，不是漲跌保證。</b></div>
  ${wm}${foot('FinMind 6/18 收盤 · 5月營收與4月比較')}
</div></div>`)

// 6 三把尺小抄(Save 鉤)
cards.push(`<div class="card"><div class="pad">
  ${head('小抄', '06')}
  <div class="h1">存起來，<span class="o">下次自己量。</span></div>
  <div class="lead">下次主力喊單、新聞喊目標價，先別追 —— 自己拿這三把尺量看看「現在貴不貴」。</div>
  <div class="cheat">
    <div class="cs"><div class="cs-t">① 看股性，挑尺</div><div class="cs-b">穩定賺錢→本益比(P/E)｜成長/轉機→股價營收比(P/S)｜景氣循環/資產重→股價淨值比(P/B)</div></div>
    <div class="cs"><div class="cs-t">② 算現在</div><div class="cs-b">股價是基本面的幾倍？倍數越高，越靠「高壓站」。</div></div>
    <div class="cs"><div class="cs-t">③ 反推合理價</div><div class="cs-b">合理股價 = 合理倍數 × 基本面 → 畫出下車安全帶。</div></div>
    <div class="cs"><div class="cs-t">④ 高壓站 = 警報</div><div class="cs-b">進高壓站不是叫你追，是把手放在「下車鈕」上。魚尾留給別人搶。</div></div>
  </div>
  ${wm}${foot('把這張存起來，當你的防身尺')}
</div></div>`)

// 7 金句卡(黑底 Share 鉤) + 留言
cards.push(`<div class="card dark"><div class="pad">
  ${head('金句', '07')}
  <div class="qbig">魚頭不搶，<br>魚身留給自己，<br><span class="o">魚尾給別人搶。</span></div>
  <div class="qsub">在最高點賣出很難。留個魚尾給別人搶，比死抱到大風吹、吹到自己倒大霉好。</div>
  <div class="qcta">收藏這張，下一次照<b>同一張站牌</b>驗 —— 不偷換尺。</div>
  <div class="qask">你手上哪一檔最讓你焦慮？<b class="o">留言代號</b>，奎叔下次用三把尺幫你量。</div>
  <div class="qbrand">韭菜之聲<span class="o">.</span></div>
  ${foot('觀念分享 · 非投資建議')}
</div></div>`)

const css = `
*{margin:0;padding:0;box-sizing:border-box}
@import url('https://fonts.googleapis.com/css2?family=Noto+Serif+TC:wght@700;900&family=Noto+Sans+TC:wght@400;500;700;900&family=IBM+Plex+Mono:wght@500;600;700&display=swap');
body{background:#b8b1a4;font-family:"Noto Sans TC",sans-serif;padding:30px;display:flex;flex-wrap:wrap;gap:30px}
.card{width:${W}px;height:${H}px;background:${PAPER};color:${INK};position:relative;overflow:hidden;border:1px solid ${LINE}}
.card.cover{background:${CREAM}}
.card.dark{background:#1C1916;color:${CREAM}}
.pad{padding:64px 70px;height:100%;display:flex;flex-direction:column;position:relative;z-index:2}
.rh{display:flex;justify-content:space-between;align-items:baseline;font-family:'IBM Plex Mono';font-size:19px;color:${GRAY};letter-spacing:.5px}
.rh .s{font-family:"Noto Serif TC";font-weight:900;color:${O}}
.dark .rh{color:#9a8e7c}.dark .rh .s{color:${O}}
.rf{margin-top:auto;padding-top:24px;border-top:1px solid ${LINE};display:flex;justify-content:space-between;font-family:'IBM Plex Mono';font-size:16.5px;color:${GRAY};letter-spacing:.3px}
.dark .rf{border-top-color:#3a322a;color:#9a8e7c}
.wm{position:absolute;right:-20px;bottom:40px;font-family:"Noto Serif TC";font-weight:900;font-size:160px;color:rgba(28,25,22,.045);letter-spacing:14px;writing-mode:vertical-rl;z-index:1}
.h1{font-family:"Noto Serif TC";font-weight:900;font-size:80px;line-height:1.08;margin-top:34px;letter-spacing:1px}.h1 .o{color:${O}}
.lead{font-family:"Noto Sans TC";font-weight:500;font-size:25px;color:${GRAY};line-height:1.6;margin-top:22px}.lead b{color:${INK};font-weight:700}
.dot-o{color:${O}}.dot-h{color:${INK}}
/* cover */
.ckick{margin-top:30px;font-family:'IBM Plex Mono';font-weight:700;font-size:23px;color:${O};letter-spacing:3px}
.ch1{font-family:"Noto Serif TC";font-weight:900;font-size:108px;line-height:1.0;margin-top:24px;letter-spacing:2px}
.ch2{font-family:"Noto Serif TC";font-weight:900;font-size:66px;line-height:1.15;margin-top:14px}.ch2 .o{color:${O}}
.csub{font-family:"Noto Sans TC";font-weight:500;font-size:26px;color:${GRAY};line-height:1.65;margin-top:34px}.csub b{color:${INK};font-weight:900}
.ckpi{display:flex;gap:20px;margin-top:48px}
.ckpi .k{flex:1;border:1px solid ${LINE};border-radius:10px;padding:26px 0;text-align:center;background:${PAPER}}
.ckpi .kv{font-family:"Noto Serif TC";font-weight:900;font-size:44px}.ckpi .kv.o{color:${O}}
.ckpi .kl{font-family:'IBM Plex Mono';font-weight:600;font-size:21px;color:${GRAY};margin-top:8px}
.cnote{margin-top:30px;font-family:"Noto Serif TC";font-weight:700;font-size:30px;color:${INK}}
/* rulers */
.rulers{margin-top:38px;display:flex;flex-direction:column;gap:20px}
.ru{border:1px solid ${LINE};border-left:6px solid ${O};border-radius:8px;padding:24px 30px;background:${PAPER}}
.ru .rt{font-family:"Noto Sans TC";font-weight:900;font-size:32px}.ru .rt .re{font-family:'IBM Plex Mono';font-weight:700;color:${O};font-size:24px;margin-left:8px}
.ru .rd{font-family:"Noto Sans TC";font-weight:700;font-size:25px;color:${INK};margin-top:8px}.ru .rd b{color:${O}}
.ru .rx{font-family:"Noto Sans TC";font-weight:500;font-size:20px;color:${GRAY};margin-top:8px;line-height:1.5}
.tip{margin-top:auto;padding-top:20px;font-family:"Noto Serif TC";font-weight:700;font-size:27px;color:${O}}
/* tickets */
.ticTickets{}.tic002{}
.ticTickets{}
.ticTickets{}
.ticTickets{}
.ticketsX{}
.ticTickets{}
.tickets{margin-top:40px;display:flex;flex-direction:column;gap:22px}
.ticket{border:2px dashed ${LINE};border-radius:12px;padding:26px 34px;background:${PAPER};display:grid;grid-template-columns:1.4fr 1fr 1fr 1fr;gap:18px;align-items:center}
.ticket .tk-h{grid-row:1;grid-column:1}
.tk-n{font-family:"Noto Serif TC";font-weight:900;font-size:46px}.tk-c{font-family:'IBM Plex Mono';font-weight:600;font-size:22px;color:${GRAY};margin-left:10px}
.tk-r{display:flex;flex-direction:column;gap:4px}
.tk-r span{font-family:'IBM Plex Mono';font-size:18px;color:${GRAY}}.tk-r b{font-family:'IBM Plex Mono';font-weight:700;font-size:30px;color:${INK}}
.tk-r.o b{color:${O}}
/* stations */
.stations{margin-top:30px;display:flex;flex-direction:column;gap:18px}
.st{border:1px solid ${LINE};border-radius:12px;padding:20px 24px 6px;background:${PAPER}}
.st-h{display:flex;justify-content:space-between;align-items:baseline}
.st-n{font-family:"Noto Serif TC";font-weight:900;font-size:38px}.st-n small{font-family:'IBM Plex Mono';font-weight:600;font-size:20px;color:${GRAY};margin-left:8px}
.st-tag{font-family:"Noto Sans TC";font-weight:700;font-size:21px}.st-tag.up{color:${O}}.st-tag.dn{color:${GRAY}}
.stsvg{width:100%;height:auto;display:block;margin-top:4px}
.bl{font-family:'IBM Plex Mono';font-weight:600;font-size:19px;fill:${GRAY}}
.sx{font-family:'IBM Plex Mono';font-weight:600;font-size:20px;fill:${GRAY}}
.sd{font-family:'IBM Plex Mono';font-weight:700;font-size:26px}
/* vtab */
.vtab{width:100%;border-collapse:collapse;table-layout:fixed;margin-top:34px}
.vtab th{font-family:'IBM Plex Mono';font-weight:700;font-size:19px;color:${GRAY};text-align:center;padding:0 8px 16px;border-bottom:2px solid ${INK}}
.vtab th.l{text-align:left}
.vtab td{padding:22px 8px;border-bottom:1px solid ${LINE};vertical-align:middle;text-align:center}
.vtab td.nm{font-family:"Noto Serif TC";font-weight:900;font-size:34px;text-align:left}.vtab td.nm small{font-family:'IBM Plex Mono';font-size:18px;color:${GRAY};margin-left:6px}
.vtab td.px{font-family:'IBM Plex Mono';font-weight:600;font-size:24px}.vtab td.px b{font-size:30px;margin-left:6px}.vtab b.o{color:${O}}.vtab b.gr{color:${GRAY}}
.vtab td.ps{font-family:"Noto Sans TC";font-weight:500;font-size:20px;color:${INK};line-height:1.4}
.vtab td.rv{font-family:"Noto Sans TC";font-weight:500;font-size:20px;color:${GRAY}}
.recap{margin-top:32px;display:flex;flex-direction:column;gap:16px}
.rc{font-family:"Noto Sans TC";font-weight:500;font-size:24px;line-height:1.5;color:${INK}}.rc b{font-weight:900}
.honest{margin-top:28px;background:${PAPER};border:1px solid ${LINE};border-left:5px solid ${O};border-radius:8px;padding:22px 28px;font-family:"Noto Sans TC";font-weight:500;font-size:23px;line-height:1.6}.honest b{font-weight:900}
/* cheat */
.cheat{margin-top:36px;display:flex;flex-direction:column;gap:18px}
.cs{border:1px solid ${LINE};border-radius:8px;padding:24px 30px;background:${PAPER}}
.cs-t{font-family:"Noto Sans TC";font-weight:900;font-size:30px;color:${O}}
.cs-b{font-family:"Noto Sans TC";font-weight:500;font-size:23px;color:${INK};margin-top:8px;line-height:1.55}
/* dark quote */
.qbig{font-family:"Noto Serif TC";font-weight:900;font-size:88px;line-height:1.25;margin-top:80px;letter-spacing:2px}.qbig .o{color:${O}}
.qsub{font-family:"Noto Sans TC";font-weight:500;font-size:27px;color:#C9BCA8;line-height:1.7;margin-top:44px}
.qcta{margin-top:50px;font-family:"Noto Sans TC";font-weight:700;font-size:26px;color:${CREAM}}.qcta b{color:${O}}
.qask{margin-top:24px;font-family:"Noto Sans TC";font-weight:500;font-size:25px;color:#C9BCA8;line-height:1.6}.qask b{font-weight:900}
.qbrand{margin-top:auto;font-family:"Noto Serif TC";font-weight:900;font-size:64px}.qbrand .o{color:${O}}
`
const html = `<!DOCTYPE html><html lang="zh-Hant"><head><meta charset="utf-8"><style>${css}</style></head><body>${cards.join('\n')}</body></html>`
writeFileSync('/Users/chenkuichen/app/test/.tmp/valuation-verify/cards.html', html, 'utf8')
console.log('written cards.html', html.length, 'bytes ·', cards.length, 'cards')
