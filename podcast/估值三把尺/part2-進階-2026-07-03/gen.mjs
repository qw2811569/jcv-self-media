// @ts-check
// 韭菜之聲 · 估值三把尺 Part 2「合理倍數怎麼抓」v2(1:1 1080×1080)
// v2 改動：垂直置中(.body wrapper)+文字置中 / 加 P/B 河流圖 SVG / 加南亞 1303 實戰卡(FinMind 真數據)
// 沿用 part1-基礎-2026-06-02 權威色票/字型
import { writeFileSync } from 'node:fs'
const O='#F0501C', INK='#23201B', CREAM='#F4EEE1', MICRO='#A99A86', GLOSS='#6F665B', LINE='#D8CDBA'
const HOT='#C0392B', GREEN='#5B7B5B'
const S=1080
const head=(p)=>`<div class="meta"><span><b>韭菜之聲</b> · 三把尺 Part 2</span><span class="pg">${p} / 11</span></div>`
const foot=(l,r='')=>`<div class="foot"><span>${l}</span><span>${r}</span></div>`
const wm=`<div class="wm">韭菜之聲</div>`
const cards=[]
const card=(inner,cls='')=>`<div class="card ${cls}"><div class="layer">${inner}</div></div>`

// 01 封面 — 對齊 card-format-system §4.5G 封面版型 LOCK（kicker 橘 / 主標大字 / 頂錨左對齊，與內頁置中刻意不同）
cards.push(card(`${head('01')}
  <div class="cover">
    <div class="kicker">估值三把尺 · 進階篇</div>
    <div class="ch1">合理的 15 倍，<br><span class="o">哪來的？</span></div>
    <div class="hook">上次我提到「合理股價 = 合理倍數 × 基本面」。<br>這次我們來講精華：<span class="o">合理倍數，到底怎麼抓。</span></div>
    <div class="chips"><span class="tag">未來本益比</span><span class="tag">合理 P/S</span><span class="tag">合理 P/B</span><span class="tag">熱門股實戰</span></div>
  </div>
  ${wm}${foot('滑下去，把倍數量出來','觀念分享 · 非投資建議')}`))

// 02 破迷思
cards.push(card(`${head('02')}
  <div class="body">
    <div class="chap">先破<span class="o">一個迷思。</span></div>
    <div class="cmp">
      <div class="cx"><span class="cmk bad">✕</span><div class="ct"><b>以為</b>：合理本益比有一個標準數字，查得到、背得起來。</div></div>
      <div class="cx"><span class="cmk good">✓</span><div class="ct"><b>其實</b>：合理倍數是「比」出來的，答案只有相對便宜、還是相對貴。</div></div>
    </div>
    <div class="punch">「幾倍才合理」這個問法，其實一開始就歪了。<br>真正要問的是：<span class="o">它現在跟誰比，這個價算便宜還是算貴。</span></div>
  </div>
  ${wm}${foot('合理倍數，是比出來的')}`))

// 03 三種比法(核心) — 置中堆疊
cards.push(card(`${head('03')}
  <div class="body">
    <div class="chap">合理倍數，<span class="o">這樣比。</span></div>
    <div class="ways">
      <div class="way"><div class="wn">1</div><div class="wt">跟它自己的過去比</div><div class="wx">拉過去 3 到 5 年的倍數區間，看現在落在便宜段還是貴段。這就是估值河流圖。</div></div>
      <div class="way"><div class="wn">2</div><div class="wt">跟同業比</div><div class="wx">同族群，龍頭幾倍、老二幾倍。你手上這檔該溢價還是打折。</div></div>
      <div class="way"><div class="wn">3</div><div class="wt">跟成長和品質比</div><div class="wx">成長越快、賺錢效率越高，市場願意給越高倍。倍數要對得起本事。</div></div>
    </div>
    <div class="tree">先挑哪把尺：獲利穩 → <b>本益比</b>；營收衝、獲利還沒穩 → <b>P/S</b>；資產／金融／景氣循環 → <b>P/B</b></div>
    <div class="punch sm">三把尺一起量才準。只挑順眼的那一把，很容易看走眼。</div>
    <div class="nsm">利率、一次性損益、景氣循環，比之前先調整。</div>
  </div>
  ${wm}${foot('河流圖 + 同業 + 成長')}`))

// 04-06 三把尺·進階
const ruler=(p,n,title,en,rfv,mini,eg,trap,ft)=>card(`${head(p)}
  <div class="body">
    <div class="rk">第 ${n} 把尺 · 進階</div>
    <div class="chap sm">${title}</div><div class="ren">${en}</div>
    <div class="rlab">合理倍數怎麼抓</div>
    <div class="rfv">${rfv}</div>
    <div class="rmini">${mini}</div>
    ${eg?`<div class="eg"><div class="egl">舉例</div><div class="egv">${eg}</div></div>`:''}
    <div class="trap"><div class="tl">⚠ 小心</div><div class="tv">${trap}</div></div>
  </div>
  ${wm}${foot(ft)}`)
cards.push(ruler('04','一','未來本益比','FORWARD P/E',
  '用<b>明年的預估 EPS</b>，再配成長率看。',
  '「未來」的重點在分母：看明年賺多少，去年是過去式。預估 EPS 哪裡來？法人預估、公司財測，或自己用月營收年增率粗抓。',
  '本益成長比（PEG）＝ 本益比 ÷ 成長率。EPS 成長 <span class="n">30%</span>、給 <span class="n">25</span> 倍，PEG ≈ <b class="n">0.8</b> 不算貴；只成長 <span class="n">5%</span> 卻給 <span class="n">25</span> 倍，PEG ＝ <b class="n">5</b>，就危險。',
  '景氣循環股要反著看：獲利爆衝時本益比假低，常常是最貴的位置。PEG 也一樣：EPS 忽高忽低或剛轉正，成長率失真，PEG 就會騙你。',
  '用明年的獲利來抓'))
cards.push(ruler('05','二','合理 P/S','PRICE / SALES',
  '跟自己歷史、同業比，再看<b>毛利率</b>。',
  'P/S 用在營收在衝、獲利還沒穩的成長股。先跟歷史和同業比，再看毛利率。同樣每股營收，毛利高的那家更能把營收變成獲利，就該給更高倍。但毛利只是第一關，最後要回到營益率和現金流。',
  '',
  'P/S 是三把尺裡最寬鬆的一把，最容易把夢做太大。每次用都回頭問：這些營收，未來真的變得出獲利嗎？',
  '毛利，只是第一關'))
cards.push(ruler('06','三','合理 P/B','PRICE / BOOK',
  '跟歷史、同業比，再配<b>ROE</b> 看。',
  'P/B 用在景氣循環股、金融股、資產重的公司。合理倍數除了比歷史和同業，關鍵是配股東權益報酬率 ROE。這條關係在穩定賺錢時才好用，EPS 接近零或忽正忽負，直接看 P/B 就好。',
  '看關係 <b class="n">P/B = 本益比 × ROE</b>：家底一樣厚，滾得出 <span class="n">20%</span> 報酬的，就該比只滾 <span class="n">5%</span> 的享受更高 P/B。',
  'P/B 跌破 1，先問公司是不是在虧錢。淨值會愈縮愈小，那種便宜是假的。',
  'P/B 要配著 ROE 看'))

// 07 實戰·南亞 挑尺
cards.push(card(`${head('07')}
  <div class="body">
    <div class="rk">實戰示範 · 南亞 1303</div>
    <div class="chap sm">熱門股，用哪把尺量？</div>
    <div class="rmini top">南亞最近很紅，塑化的底子加上 AI 材料被重估，一路噴到 197。我不會急著把本益比套下去，它骨子裡還是景氣循環、資產重的股，量之前得先挑對尺：</div>
    <div class="pick">
      <div class="pk bad"><span class="pkm">✕</span><div class="pkt"><b>本益比</b>　PER <span class="n">85</span> 倍，看起來嚇死人。但景氣循環股 EPS 忽高忽低，本益比會失真，先別單獨用。</div></div>
      <div class="pk good"><span class="pkm">✓</span><div class="pkt"><b>P/B 第三把尺</b>　資產股就用這把。每股淨值約 <span class="n">48</span> 元（2026Q1 季報），接著用 P/B 河流圖量。</div></div>
    </div>
    <div class="brake">換尺，是為了量得準一點。可別以為換把尺、貴的就變便宜；量完，我們可能反而買不下去。</div>
    <div class="seed">但如果它的股性，正在變呢？往下看。</div>
  </div>
  ${wm}${foot('截至 2026/7/3 · FinMind')}`))

// 08 實戰·南亞 P/B 河流圖(圖表)
const bvps=48
const p2x=(p)=>50+(p-30)/180*800  // 價格 30~210 → x 50~850
const zoneY=110,zoneH=48
const dot=p2x(197)
cards.push(card(`${head('08')}
  <div class="body">
    <div class="rk">實戰示範 · 南亞 1303 · P/B 河流圖</div>
    <div class="chap sm">現價，站在哪一站？</div>
    <div class="chartsub">南亞自己的 P/B 歷史帶 · <b class="o">舊尺，只是參考刻度</b></div>
    <svg viewBox="0 0 900 248" class="riv">
      <defs><pattern id="hz" patternUnits="userSpaceOnUse" width="9" height="9" patternTransform="rotate(45)"><rect width="9" height="9" fill="${O}" fill-opacity="0.08"/><line x1="0" y1="0" x2="0" y2="9" stroke="${O}" stroke-opacity="0.4" stroke-width="3"/></pattern></defs>
      <line x1="50" y1="${zoneY+zoneH/2}" x2="855" y2="${zoneY+zoneH/2}" stroke="${LINE}" stroke-width="2"/>
      <rect x="${p2x(35)}" y="${zoneY}" width="${p2x(50)-p2x(35)}" height="${zoneH}" rx="6" fill="${GREEN}" fill-opacity="0.14"/>
      <rect x="${p2x(58)}" y="${zoneY}" width="${p2x(78)-p2x(58)}" height="${zoneH}" rx="6" fill="${O}" fill-opacity="0.12" stroke="${O}" stroke-opacity="0.4" stroke-width="1.5"/>
      <rect x="${p2x(78)}" y="${zoneY}" width="${p2x(95)-p2x(78)}" height="${zoneH}" rx="6" fill="url(#hz)" stroke="${O}" stroke-width="2"/>
      <circle cx="${dot}" cy="${zoneY+zoneH/2}" r="12" fill="${HOT}"/>
      <text x="${dot}" y="${zoneY-16}" text-anchor="middle" class="rcsnap">7/3 快照 · 會變動</text>
      <text x="${p2x(43)}" y="${zoneY+zoneH+28}" text-anchor="middle" class="rcz g">便宜</text>
      <text x="${p2x(43)}" y="${zoneY+zoneH+53}" text-anchor="middle" class="rcp">~43 元</text>
      <text x="${p2x(43)}" y="${zoneY+zoneH+77}" text-anchor="middle" class="rcx">P/B 0.9x</text>
      <text x="${p2x(68)}" y="${zoneY+zoneH+28}" text-anchor="middle" class="rcz o">合理帶</text>
      <text x="${p2x(68)}" y="${zoneY+zoneH+53}" text-anchor="middle" class="rcp">~71 元</text>
      <text x="${p2x(68)}" y="${zoneY+zoneH+77}" text-anchor="middle" class="rcx">P/B 1.5x</text>
      <text x="${p2x(86.5)}" y="${zoneY+zoneH+28}" text-anchor="middle" class="rcz h">高壓</text>
      <text x="${p2x(86.5)}" y="${zoneY+zoneH+53}" text-anchor="middle" class="rcp">~87 元</text>
      <text x="${p2x(86.5)}" y="${zoneY+zoneH+77}" text-anchor="middle" class="rcx">P/B 1.8x</text>
      <text x="${dot}" y="${zoneY+zoneH+28}" text-anchor="middle" class="rcz h">現在</text>
      <text x="${dot}" y="${zoneY+zoneH+53}" text-anchor="middle" class="rcp h">197 元</text>
      <text x="${dot}" y="${zoneY+zoneH+77}" text-anchor="middle" class="rcx h">P/B 4.1x</text>
    </svg>
    <div class="brake">現價 ≈ 歷史區間的 <b>4 倍</b>。舊尺已經量到<b>頂</b>，這裡是天花板價位。</div>
    <div class="eg"><div class="egl">為什麼衝得出去</div><div class="egv">電子材料營收占比過半 <span class="n">52.8%</span>（2026Q1 法說），EPS 從去年同期 <span class="n">0.06</span> 跳到 <b class="n">1.80</b>。底子是真的在變，難怪衝得過舊天花板。</div></div>
    <div class="rmini top">這 5 年 P/B 多數壓在 <b>1.8 倍</b>以下，現在 <b>4.1 倍</b>，早就衝出所有舊區間。問題來了：基本面變好，市場憑什麼把整把尺的倍數往上搬？<b>這一跳叫重估，我們來看下一張。</b></div>
  </div>
  ${wm}${foot('現價 2026/7/3 收 197 · 電材占比 2026Q1 法說')}`))

// 09 為什麼換身分，倍數就升級（重估機制）
cards.push(card(`${head('09')}
  <div class="body">
    <div class="rk">實戰示範 · 南亞 1303 · 為什麼會被重估</div>
    <div class="chap sm">換身分，<br>倍數跟著升級</div>
    <div class="rmini top">同樣賺一塊錢，市場不是每家都出一樣的價。塑化是景氣財，賺得忽高忽低，一塊錢盈餘只肯用低倍算；AI 材料是成長財，需求結構性往上，同一塊錢肯給到二三十倍。南亞被從「塑化」那一格，改放進「AI 材料」那一格，<b>整把尺的刻度整個往上搬</b>，這就叫重估。（也就是卡 3 第③點搬到南亞身上：本事變大，市場給的尺跟著換。）</div>
    <div class="eg"><div class="egl">為什麼是噴不是漲</div><div class="egv">南亞是兩顆引擎一起推：一顆是它自己的 EPS，從 <span class="n">0.06</span> 爬到 <b class="n">1.80</b>，賺得變多；另一顆是市場給的倍數，從塑化的低倍被拉到成長股的高倍。<b>變多的盈餘，再乘上被拉高的倍數</b>，股價才走得這麼兇。</div></div>
    <div class="trap"><div class="tl">⚠ 這是押注，還沒蓋章</div><div class="tv">倍數會升級，是市場先賭「那塊高毛利的盈餘會一直在」。賭對了刻度往上，賭錯了縮回去一樣快。而且 EPS 這一跳，得先分清楚哪一塊是真的長出來、哪一塊只是去年基期太低；混在一起算，樂觀很容易被灌兩次。</div></div>
    <div class="seed">倍數升級可以喊，新尺到底畫在哪？下一張，實際量一次。</div>
  </div>
  ${wm}${foot('觀念：重估 re-rating')}`))

// 10 加尺：舊尺當地板，新尺量天花板（南亞題材轉換 → forward P/E）
cards.push(card(`${head('10')}
  <div class="body">
    <div class="rk">實戰示範 · 南亞 1303 · 加一把尺</div>
    <div class="chap sm">舊尺當地板，<br>新尺量天花板</div>
    <div class="rmini top">重估這道理一懂，動手其實就一句話：舊尺留著當<b>地板</b>，新尺加上來量天花板。P/B 這把舊尺，就算成長故事破了，它跌回 1~1.5 倍（約 48~72 元）還有個底；想抓成長的上限，就加一把 <b>未來本益比</b>。</div>
    <div class="eg"><div class="egl">關鍵數字</div><div class="egv">trailing 本益比 <span class="n">85</span> 倍，是用過去四季算的。2026Q1 EPS 跳到 <span class="n">1.8</span> 元（毛利改善，不是塑化反彈），先用今年 run-rate 粗抓 ≈ <span class="n">25~30</span> 倍，真正的 forward 要等明年預估。<b>85 倍和 25~30 倍，是兩個問題。</b></div></div>
    <div class="trap"><div class="tl">⚠ 但別急</div><div class="tv">這正是卡 4 說的陷阱：剛轉正、單季年化，最容易高估。新尺的「E」是市場<b>猜</b>的，Q2 財報出來前，run-rate 只能當天花板參考，<b>不等於便宜</b>。數字沒到，先觀察，不定價。</div></div>
  </div>
  ${wm}${foot('EPS 2026Q1 · FinMind')}`))

// 11 換尺門檻 + 金句(深底)
cards.push(card(`${head('11')}
  <div class="body">
    <div class="reest">要把舊尺換成新尺，先過三關：<b class="o">①營收結構真的換</b>（電子材料占比上來，不是只靠塑化反彈）<b class="o">②利潤率真的換</b>（營收要變毛利、變營益）<b class="o">③EPS 真的接住</b>（不只一季漂亮）。至少兩項站得住才算數；一項都撐不住，P/B 爆表就是實打實的貴。</div>
    <div class="qbig">換尺可以，<br><span class="o">不能換故事。</span></div>
    <div class="qask">下次再聽到有人喊「便宜」或「太貴」，先回一句：用哪把尺量的？這檔的股性，最近有沒有在變？<br>現在，你會算估值了嗎？<br>想要這 11 張整理成一份，私訊我，PDF 給你。</div>
    <div class="qbrand">韭菜之聲<span class="o">.</span></div>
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
/* 垂直置中的中段 */
.body{flex:1;display:flex;flex-direction:column;justify-content:center;align-items:center;text-align:center}
.meta{display:flex;justify-content:space-between;align-items:baseline;font-family:'PlexMono',monospace;font-size:20px;color:${MICRO};letter-spacing:1px}
.meta b{font-family:"Noto Sans TC";font-weight:900;color:${INK};letter-spacing:2px}
.dark .meta{color:#8a7f70}.dark .meta b{color:${CREAM}}
.pg{letter-spacing:2px}
.foot{margin-top:auto;padding-top:18px;border-top:1px solid ${LINE};display:flex;justify-content:space-between;font-family:'PlexMono';font-size:17px;color:${MICRO};letter-spacing:.5px}
.dark .foot{border-top-color:#3a352c;color:#8a7f70}
.wm{position:absolute;left:0;right:0;top:44%;text-align:center;font-family:"Noto Serif TC",serif;font-weight:900;font-size:122px;letter-spacing:16px;text-indent:16px;color:rgba(35,32,27,.045);z-index:0}
.o{color:${O}}.hot{color:${HOT}}
.chap{font-family:"Noto Serif TC",serif;font-weight:900;font-size:78px;letter-spacing:8px;line-height:1.18}.chap .o{color:${O}}
.chap.sm{font-size:66px}
.ren{font-family:'PlexMonoB';font-size:28px;color:${GLOSS};letter-spacing:3px;margin-top:12px}
/* 01 封面 · §4.5G LOCK：kicker 34px 橘 Noto Sans 900 / 主標 120px / 副標 44px / 頂錨左對齊 */
.cover{text-align:left;margin-top:88px;align-self:stretch}
.kicker{font-family:"Noto Sans TC";font-weight:900;font-size:34px;letter-spacing:5px;color:${O}}
.ch1{font-family:"Noto Serif TC",serif;font-weight:900;font-size:120px;letter-spacing:6px;line-height:1.08;margin-top:40px}.ch1 .o{color:${O}}
.hook{font-family:"Noto Serif TC",serif;font-weight:700;font-size:44px;letter-spacing:3px;line-height:1.55;margin-top:48px}.hook .o{font-weight:900;color:${O}}
.chips{display:flex;gap:12px;margin-top:52px;flex-wrap:wrap}
.tag{font-family:'PlexMono';font-size:19px;color:${MICRO};border:1px solid ${LINE};border-radius:22px;padding:7px 16px}
/* 02 對照 */
.cmp{margin-top:46px;display:flex;flex-direction:column;gap:28px;max-width:840px}
.cx{display:flex;gap:20px;align-items:flex-start;text-align:left}
.cmk{font-family:"Noto Sans TC";font-weight:900;font-size:40px;line-height:1.1;flex:none;width:48px;text-align:center}
.cmk.bad{color:${MICRO}}.cmk.good{color:${O}}
.ct{font-family:"Noto Sans TC";font-weight:500;font-size:29px;color:${GLOSS};line-height:1.5}.ct b{font-family:"Noto Serif TC",serif;font-weight:900;color:${INK}}
.punch{font-family:"Noto Serif TC",serif;font-weight:700;font-size:36px;line-height:1.45;letter-spacing:1px;margin-top:48px}.punch .o{color:${O}}.punch.sm{font-size:32px;margin-top:40px}
.dark .punch{color:${CREAM}}
/* 03 三種比法 */
.ways{margin-top:38px;display:flex;flex-direction:column;gap:26px;max-width:860px}
.way{}
.wn{font-family:'Gloock',serif;font-size:52px;color:${O};line-height:1}
.wt{font-family:"Noto Serif TC",serif;font-weight:900;font-size:36px;letter-spacing:2px;margin-top:2px}
.wx{font-family:"Noto Sans TC";font-weight:500;font-size:24px;color:${GLOSS};line-height:1.5;margin-top:8px}
.tree{margin-top:34px;font-family:"Noto Sans TC";font-weight:500;font-size:25px;color:${INK};line-height:1.65;max-width:900px;background:rgba(240,80,28,.06);padding:16px 28px;border-radius:12px;text-align:left}.tree b{font-family:"Noto Serif TC",serif;font-weight:900;color:${O}}
.nsm{font-family:"Noto Sans TC";font-weight:500;font-size:21px;color:${MICRO};line-height:1.5;margin-top:14px}
.brake{margin-top:24px;font-family:"Noto Sans TC";font-weight:700;font-size:24px;color:${HOT};line-height:1.55;max-width:840px;background:rgba(192,57,43,.07);padding:14px 28px;border-radius:12px;text-align:left}.brake b{font-weight:900}
/* 04-06 ruler */
.rk{font-family:'PlexMonoB';font-size:21px;color:${O};letter-spacing:3px}
.rlab{font-family:'PlexMonoB';font-size:19px;color:${GLOSS};letter-spacing:1px;margin-top:34px}
.rfv{font-family:"Noto Serif TC",serif;font-weight:700;font-size:42px;letter-spacing:1px;line-height:1.35;margin-top:10px}.rfv b{color:${O}}
.rmini{font-family:"Noto Sans TC";font-weight:500;font-size:22px;color:${MICRO};line-height:1.55;margin-top:12px;max-width:840px;text-align:left}.rmini.top{color:${GLOSS};margin-top:26px}.rmini b{color:${INK};font-weight:900}
.eg{margin-top:28px;background:rgba(240,80,28,.06);padding:18px 30px;border-radius:14px;max-width:860px}
.egl{font-family:'PlexMonoB';font-size:17px;color:${O};letter-spacing:3px}
.egv{font-family:"Noto Sans TC";font-weight:500;font-size:24px;color:${INK};line-height:1.6;margin-top:6px;text-align:left}
.egv .n{font-family:'Gloock',serif;font-weight:400;font-size:30px}.egv b.n{color:${O}}
.trap{margin-top:20px;background:rgba(192,57,43,.06);padding:18px 30px;border-radius:14px;max-width:860px}
.tl{font-family:'PlexMonoB';font-size:17px;color:${HOT};letter-spacing:3px}
.tv{font-family:"Noto Sans TC";font-weight:500;font-size:23px;color:${INK};line-height:1.55;margin-top:6px;text-align:left}
/* 07 挑尺 */
.pick{margin-top:34px;display:flex;flex-direction:column;gap:22px;max-width:880px}
.pk{display:flex;gap:18px;align-items:flex-start;text-align:left;padding:20px 26px;border-radius:14px}
.pk.bad{background:rgba(35,32,27,.045)}.pk.good{background:rgba(240,80,28,.08)}
.pkm{font-family:"Noto Sans TC";font-weight:900;font-size:34px;line-height:1.1;flex:none}.pk.bad .pkm{color:${MICRO}}.pk.good .pkm{color:${O}}
.pkt{font-family:"Noto Sans TC";font-weight:500;font-size:25px;color:${INK};line-height:1.5}.pkt b{font-family:"Noto Serif TC",serif;font-weight:900}.pk.good .pkt b{color:${O}}
.pkt .n{font-family:'Gloock',serif;font-weight:400;font-size:30px}
.seed{font-family:"Noto Serif TC",serif;font-weight:700;font-size:27px;color:${O};letter-spacing:1px;margin-top:32px}
/* 08 河流圖 */
.riv{width:100%;max-width:900px;margin-top:20px}
.chartsub{font-family:"Noto Sans TC";font-weight:500;font-size:22px;color:${GLOSS};margin-top:14px}.chartsub b{font-weight:900}.chartsub b.o{color:${O}}
.rct{font-family:'PlexMonoB';font-size:16px;fill:${HOT};letter-spacing:1px}
.rcnow{font-family:'PlexMonoB';font-size:22px;fill:${HOT};letter-spacing:1px}
.rcz{font-family:"Noto Sans TC";font-weight:900;font-size:20px;fill:${GLOSS}}.rcz.g{fill:${GREEN}}.rcz.o{fill:${O}}.rcz.h{fill:${HOT}}
.rcp{font-family:'Gloock',serif;font-size:24px;fill:${INK}}.rcp.h{fill:${HOT}}
.rcx{font-family:'PlexMono';font-size:15px;fill:${GLOSS};letter-spacing:.5px}.rcx.h{font-family:'PlexMonoB';fill:${HOT}}
.rcsnap{font-family:'PlexMono';font-size:14px;fill:${HOT};letter-spacing:.5px}
/* 09 dark */
.reest{font-family:"Noto Sans TC";font-weight:500;font-size:25px;color:#c9bda8;line-height:1.6;max-width:860px}.reest b{font-weight:900}.reest .o{color:${O}}
.qbig{font-family:"Noto Serif TC",serif;font-weight:700;font-size:76px;letter-spacing:6px;line-height:1.28;margin-top:40px}.qbig .o{font-weight:900;color:${O}}
.qask{font-family:"Noto Sans TC";font-weight:500;font-size:24px;color:#d9cdb8;line-height:1.6;margin-top:34px;max-width:820px}.qask b{color:${CREAM};font-weight:900}
.qbrand{font-family:"Noto Serif TC",serif;font-weight:900;font-size:40px;letter-spacing:3px;margin-top:34px;color:${CREAM}}.qbrand .o{color:${O}}`

const html=`<!DOCTYPE html><html><head><meta charset="utf-8"><style>${css}</style></head><body>${cards.join('')}</body></html>`
writeFileSync('/Users/chenkuichen/app/test/docs/self-media/podcast/估值三把尺/part2-進階-2026-07-03/cards.html', html)
console.log('wrote cards.html ·', cards.length, 'cards')
