// @ts-check
// 韭菜之聲 EP42 · 循環融資怎麼看（IG 7 卡 · 1:1 1080x1080）
// 版面骨架照抄「匯率與台股/gen.mjs」：58/66 版心 + stage 絕對定位 + 雜誌元素。
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const DIR = dirname(fileURLToPath(import.meta.url))
const OUTPUT = join(DIR, 'EP42-循環融資怎麼看-2026-08-01.html')
const cards = []
const card = (inner, className = '', attributes = '') => `<section class="card cream ${className}" ${attributes}>${inner}</section>`
const meta = (topic, page) => `<div class="meta"><span><b>韭菜之聲 EP.42 · ${topic}</b></span><span class="pg">截至 <span data-date="2026-08-01"></span> · ${page}/7</span></div>`
const foot = (left, right) => `<div class="foot"><span class="next">${left}</span><span>${right}</span></div>`
const watermark = () => '<div class="wm" data-decor>韭菜之聲</div>'
const spine = (side) => `<div class="spine ${side}" data-decor></div>`
const kick = (side) => `<div class="kick ${side}" data-decor><span class="tick"></span></div>`

cards.push(card(`<div class="layer">
  ${meta('輝達循環融資', 1)}
  <div class="cover">
    <div class="cover-kicker">2,500 億美元，市場正在算什麼？</div>
    <h1 class="cover-title"><span class="o">輝達</span><span class="support">替客戶擔保</span><span class="question">風險怎麼繞回來？</span></h1>
    <p class="cover-sub">2,500 億美元是租賃與建設債務的擔保上限；<br>晶片採購，另外一條帳。</p>
    <div class="chips"><span class="chip">擔保</span><span class="chip">循環融資</span><span class="chip">CDS</span></div>
    <div class="nowtab cover-data">
      <div class="label">現有租賃擔保 → 新聞中的上限</div>
      <div class="value">35 億 → 2,500 億</div>
      <div class="unit">約 70 倍</div>
    </div>
  </div>
  ${watermark()}
  ${foot('下一張先分清楚：擔保跟給錢差在哪。', '01 / 封面')}
</div>`, 'card-01', 'data-role="cover" aria-label="輝達替客戶擔保封面"'))

cards.push(`<section class="card cream card-02" data-role="mechanism" aria-label="擔保跟給錢的差別"><div class="layer">
  ${meta('循環融資', 2)}
  <div class="stage c02">
    ${spine('left')}${kick('left')}
    <h2 class="h1"><span class="o">擔保</span>，是先替別人的債站在後面</h2>
    <p class="sub">資金方先做租賃與建設融資；OpenAI 付不出來，責任才會找上輝達。</p>
    <svg class="svg-illo illo-02" data-concept="conditional-gate" data-accent="not-triggered" data-decor viewBox="0 0 360 420" fill="none" role="img" aria-label="資金方出款給 OpenAI 的債務；OpenAI 付不出來，輝達的擔保責任才落地">
      <title>資金方出款給 OpenAI 的債務；OpenAI 付不出來，輝達的擔保責任才落地</title>
      <path class="ink w-contour" d="M8 44H150V116H8Z"></path>
      <text class="illo-name" data-editorial-label="role" x="79" y="78">資金方</text>
      <text class="illo-note" data-editorial-label="role-detail" x="79" y="102">租賃・建設融資</text>
      <path class="ink w-contour" d="M210 44H352V116H210Z"></path>
      <text class="illo-name" data-editorial-label="role" x="281" y="78">OpenAI</text>
      <text class="illo-note" data-editorial-label="role-detail" x="281" y="102">俄亥俄 10GW 債務</text>
      <path class="ink w-contour" d="M150 80H196"></path>
      <path class="ink" d="M186 72l12 8-12 8"></path>
      <text class="illo-note" data-editorial-label="edge" x="173" y="34">出款</text>
      <path class="ink w-hair" d="M281 116V158 M281 158H79 M79 158v30"></path>
      <path class="ink" d="M72 180l7 10 7-10"></path>
      <text class="illo-note" data-editorial-label="edge" x="180" y="148">付不出來</text>
      <text class="illo-note" data-editorial-label="edge" x="278" y="282">責任才變成</text>
      <text class="illo-note" data-editorial-label="edge" x="278" y="304">實際要扛的錢</text>
      <g data-accent-anchor="not-triggered">
        <path class="accent w-hair" d="M8 216H352" stroke-dasharray="13 10"></path>
        <text class="illo-tag" data-editorial-label="condition" x="180" y="206">條件成立才發生</text>
        <path class="accent w-contour" d="M8 250H150V322H8Z" stroke-dasharray="13 10"></path>
        <text class="illo-name illo-hot" data-editorial-label="role" x="79" y="284">輝達</text>
        <text class="illo-note illo-hot" data-editorial-label="role-detail" x="79" y="308">擔保責任落地</text>
        <path class="accent w-hair" d="M150 286H206" stroke-dasharray="10 8"></path>
        <path class="accent" d="M196 278l12 8-12 8"></path>
      </g>
    </svg>
    <div class="split-grid two">
      <div class="now-panel" data-seq="1">
        <div class="section-tag">NOW</div>
        <h3 class="panel-title">現在發生的事</h3>
        <ol class="step-list">
          <li><span class="step-code">A</span><span class="body-copy">資金方提供<b>租賃與建設融資</b>。</span></li>
          <li><span class="step-code">B</span><span class="body-copy">標的是 OpenAI 俄亥俄 <b>10GW 園區</b>的相關債務。</span></li>
          <li><span class="step-code">C</span><span class="body-copy">輝達提供擔保，<b>沒有當場匯出 2,500 億美元</b>。</span></li>
        </ol>
      </div>
      <div class="trigger-panel" data-seq="2">
        <div class="section-tag">IF TRIGGERED</div>
        <h3 class="panel-title">條件成立之後</h3>
        <ol class="step-list">
          <li><span class="step-code">A</span><span class="body-copy">OpenAI 若無法履行債務，<b>擔保責任才會變成實際責任</b>。</span></li>
          <li><span class="step-code">B</span><span class="body-copy">這就是「或有」：現在還沒付，<b>條件發生才要扛</b>。</span></li>
        </ol>
      </div>
    </div>
    <blockquote class="pull pull-quote">借錢給你，看的是你現在有多少現金；替你擔保，看的是你以後可能要扛多少。</blockquote>
    <aside class="side side-role" data-seq="3"><div class="label">ROLE</div><div class="text">擔保人先站在債務後面，條件成立才接責任。</div></aside>
  </div>
  ${watermark()}
  ${foot('既然錢還沒付，市場為什麼已經緊張？下一張看或有負債。', '02 / 機制')}
</div></section>`)

cards.push(`<section class="card cream card-03" data-role="numbers" aria-label="損益表與擔保上限"><div class="layer">
  ${meta('循環融資', 3)}
  <div class="stage c03">
    ${spine('right')}${kick('right')}
    <h2 class="h1"><span>損益表為什麼沒有 </span><span class="o">2,500 億</span><span>這一列？</span></h2>
    <p class="sub">它是條件式擔保上限；擔保被觸發，責任才會落地。</p>
    <svg class="svg-illo illo-03" data-concept="ledger-gap" data-accent="missing-row" data-decor viewBox="0 0 360 420" fill="none" role="img" aria-label="當期損益表的科目一列一列都有金額，唯獨擔保上限那一列不存在">
      <title>當期損益表的科目一列一列都有金額，唯獨擔保上限那一列不存在</title>
      <text class="illo-tag" data-editorial-label="figure-title" x="150" y="26">當期損益表</text>
      <path class="ink w-hair" d="M38 52H286V368"></path>
      <path class="ink w-contour" d="M24 44H272V360H24Z"></path>
      <path class="ink w-hair" d="M212 44V360"></path>
      <path class="ink" d="M42 92H150 M226 92H258"></path>
      <path class="ink w-hair" d="M24 116H272"></path>
      <path class="ink" d="M42 148H172 M232 148H258"></path>
      <path class="ink w-hair" d="M24 172H272"></path>
      <path class="ink w-hair" d="M24 250H272"></path>
      <path class="ink" d="M42 282H138 M238 282H258"></path>
      <path class="ink w-hair" d="M24 306H272"></path>
      <path class="ink" d="M42 336H160 M228 336H258"></path>
      <path class="ink w-hair" d="M24 68H272"></path>
      <g data-accent-anchor="missing-row">
        <path class="accent" d="M32 190H264V240H32Z" stroke-dasharray="12 9"></path>
        <text class="illo-tag" data-editorial-label="gap" x="148" y="220">這一列不存在</text>
        <path class="accent w-hair" d="M264 214H316"></path>
        <text class="illo-note illo-hot" data-editorial-label="gap-detail" x="318" y="196">擔保</text>
        <text class="illo-note illo-hot" data-editorial-label="gap-detail" x="318" y="218">上限</text>
      </g>
    </svg>
    <div class="ledger" data-seq="1">
      <div class="section-tag">三個位置</div>
      <h3 class="panel-title">同一個數字，位置不同</h3>
      <div class="ledger-row"><div class="ledger-key">WSJ 首報</div><div class="ledger-value">2,500 億美元是擬提供的擔保上限。</div></div>
      <div class="ledger-row"><div class="ledger-key">當期損益</div><div class="ledger-value">沒有一筆同額的 2,500 億美元費用。</div></div>
      <div class="ledger-row"><div class="ledger-key">條件成立</div><div class="ledger-value">擔保責任可能變成實際責任。</div></div>
    </div>
    <div class="stats number-stack" data-seq="2">
      <div class="stat number-row"><span class="v num">35 億</span><span class="l desc">最新一季財報揭露的租賃擔保總額</span></div>
      <div class="stat number-row focus"><span class="v num">2,500 億</span><span class="l desc">新聞中的擬提供擔保上限</span></div>
      <div class="stat number-row"><span class="v num">70 倍</span><span class="l desc">新聞說的上限，是財報已揭露金額的 70 倍</span></div>
    </div>
    <blockquote class="pull pull-quote">當期損益表不會出現這 2,500 億這一列。<br>CDS 會先把「可能要扛」算進價格。</blockquote>
  </div>
  ${watermark()}
  ${foot('下一張把 2,500、3,500、7,500 三個數字分開。', '03 / 數字')}
</div></section>`)

cards.push(`<section class="card cream card-04" data-role="structure" aria-label="兩條融資線與角色重疊"><div class="layer">
  ${meta('循環融資', 4)}
  <div class="stage c04">
    ${spine('left')}${kick('left')}
    <h2 class="h1"><span class="o">三個數字</span>，各自算一筆帳</h2>
    <p class="sub">2,500 億是擔保，3,500 億是另一條晶片融資，7,500 億是彙整規模。</p>
    <svg class="svg-illo illo-04" data-concept="open-parallel-lines" data-accent="gap-marker" data-decor viewBox="0 0 220 360" fill="none" role="img" aria-label="租賃建設線與晶片採購線各自獨立，兩條線沒有接成一圈">
      <title>租賃建設線與晶片採購線各自獨立，兩條線沒有接成一圈</title>
      <text class="illo-note" data-editorial-label="track" x="46" y="20">租賃</text>
      <text class="illo-note" data-editorial-label="track" x="46" y="40">建設線</text>
      <text class="illo-note" data-editorial-label="track" x="174" y="20">晶片</text>
      <text class="illo-note" data-editorial-label="track" x="174" y="40">採購線</text>
      <line class="ink w-contour" data-route="lease-build" x1="46" y1="64" x2="46" y2="300"></line>
      <line class="ink w-contour" data-route="chip-purchase" x1="174" y1="64" x2="174" y2="300"></line>
      <path class="ink w-hair" d="M32 100h28 M32 140h28 M32 180h28 M32 220h28 M32 260h28"></path>
      <path class="ink w-hair" d="M160 100h28 M160 140h28 M160 180h28 M160 220h28 M160 260h28"></path>
      <circle class="ink" cx="46" cy="64" r="8"></circle>
      <circle class="ink" cx="46" cy="300" r="8"></circle>
      <circle class="ink" cx="174" cy="64" r="8"></circle>
      <circle class="ink" cx="174" cy="300" r="8"></circle>
      <text class="illo-note" data-editorial-label="terminus" x="110" y="332">各自有起點與終點</text>
      <g data-accent-anchor="gap-marker">
        <path class="accent" d="M72 172V196 M72 184H148 M148 172V196"></path>
        <text class="illo-tag" data-editorial-label="gap" x="110" y="162">沒有接起來</text>
      </g>
    </svg>
    <div class="stats number-strip" data-seq="1">
      <div class="stat"><span class="v">2,500 億</span><span class="l">租賃／建設擔保上限<span class="u">WSJ · <span data-date="2026-07-26"></span></span></span></div>
      <div class="stat"><span class="v">3,500 億</span><span class="l">另一條晶片採購融資<span class="u">最高上限</span></span></div>
      <div class="stat"><span class="v">7,500 億</span><span class="l">多筆安排的潛在規模<span class="u">Bloomberg · <span data-date="2026-07-27"></span></span></span></div>
    </div>
    <div class="flow-board two" data-seq="2">
      <div class="flow-track" data-flow="lease-build">
        <div class="flow-name">租賃／建設線</div>
        <div class="flow-nodes"><span class="flow-node">資金方</span><span class="flow-arrow">→</span><span class="flow-node">OpenAI 租賃與建設債務</span></div>
        <div class="flow-detail">輝達提供信用擔保 · 俄亥俄 10GW 園區 · <b>這條線不含晶片採購</b></div>
      </div>
      <div class="flow-track" data-flow="chip-purchase">
        <div class="flow-name">晶片採購線</div>
        <div class="flow-nodes"><span class="flow-node">另一筆融資</span><span class="flow-arrow">→</span><span class="flow-node">晶片採購</span></div>
        <div class="flow-detail">最高 3,500 億美元 · 跟上面是兩條線</div>
      </div>
    </div>
    <aside class="side role-overlap" data-seq="3">
      <div class="section-tag">角色重疊</div>
      <h3 class="panel-title">輝達站在兩個位置</h3>
      <div class="role-item"><div class="who">SUPPLIER</div><div class="does">受惠於 AI 晶片需求</div></div>
      <div class="role-item"><div class="who">GUARANTOR</div><div class="does">可能替客戶融資提供信用擔保</div></div>
    </aside>
    <div class="pull market-desc">「繞回來」是市場對角色重疊的描述；兩條線沒有被證實接成一圈。</div>
  </div>
  ${watermark()}
  ${foot('信用市場怎麼替這層風險開價？下一張看 CDS。', '04 / 結構')}
</div></section>`)

cards.push(`<section class="card cream card-05" data-role="cds" aria-label="CDS 信用保險價格"><div class="layer">
  ${meta('循環融資', 5)}
  <div class="stage c05">
    ${spine('right')}${kick('right')}
    <h2 class="h1"><span class="o">CDS</span>，就是替一家公司的債買保險</h2>
    <p class="sub">保費變貴，同一筆債就要花更多錢才保得到。</p>
    <svg class="svg-illo illo-05" data-concept="document-price-tag" data-accent="raised-tick" data-decor viewBox="0 0 400 380" fill="none" role="img" aria-label="同一批債務掛著一張保險報價牌，報價往上跳">
      <title>同一批債務掛著一張保險報價牌，報價往上跳</title>
      <path class="ink w-hair" d="M42 26H236L288 78V300"></path>
      <path class="ink w-contour" d="M34 34H228L280 86V308H34Z"></path>
      <path class="ink" d="M228 34V86H280"></path>
      <path class="ink" d="M62 126H214 M62 156H198 M62 186H208 M62 216H186 M62 246H202 M62 276H180"></path>
      <path class="ink w-hair" d="M50 124h8 M50 154h8 M50 184h8 M50 214h8 M50 244h8 M50 274h8"></path>
      <text class="illo-note" data-editorial-label="figure" x="150" y="102">同一批債</text>
      <path class="ink w-hair" d="M280 150C312 150 330 168 340 186"></path>
      <circle class="ink w-hair" cx="352" cy="188" r="7"></circle>
      <g data-accent-anchor="raised-tick">
        <path class="accent w-contour" d="M312 196H392V286H312Z"></path>
        <text class="illo-tag" data-editorial-label="instrument" x="352" y="228">CDS</text>
        <text class="illo-note illo-hot" data-editorial-label="instrument-detail" x="352" y="252">違約保險</text>
        <text class="illo-note illo-hot" data-editorial-label="instrument-detail" x="352" y="274">的報價</text>
        <path class="accent" d="M352 178V142 M340 154l12-14 12 14"></path>
        <text class="illo-tag" data-editorial-label="direction" x="352" y="126">往上跳</text>
      </g>
    </svg>
    <div class="step-reading" data-seq="1">
      <div class="section-tag">三步讀法</div>
      <h3 class="panel-title">保費往上，信用風險價格也往上</h3>
      <div class="read-row"><div class="k">看的是什麼</div><div class="v">替輝達的債買保險，一年要付多少保費。</div></div>
      <div class="read-row"><div class="k">報價往上</div><div class="v">保險變貴，代表市場要的補償變高了。</div></div>
      <div class="read-row"><div class="k">這次怎麼動</div><div class="v">五年期 CDS 在 <span data-date="2026-07-27"></span> 盤中明顯上升。</div></div>
    </div>
    <div class="stats tower" data-seq="2" aria-label="CDS 數字塔">
      <div class="stat tower-row"><span class="v value">0.82%</span><span class="l"><span class="unit">約／年</span><span class="u caption">盤中一度到達</span></span></div>
      <div class="stat tower-row"><span class="v value">+0.14</span><span class="l"><span class="unit">個百分點</span><span class="u caption">同日盤中升幅</span></span></div>
      <div class="stat tower-row"><span class="v value">最大</span><span class="l"><span class="unit">盤中升幅</span><span class="u caption">2025 年 11 月活躍交易以來</span></span></div>
    </div>
    <blockquote class="pull pull-quote">保費會動，代表市場對「還得出來」的信心變了。</blockquote>
  </div>
  ${watermark()}
  ${foot('CDS 動了，股價也動了。下一張看兩邊各自在算什麼。', '05 / CDS')}
</div></section>`)

cards.push(`<section class="card cream card-06" data-role="comparison" aria-label="股價與信用市場對照"><div class="layer">
  ${meta('循環融資', 6)}
  <div class="stage c06">
    ${spine('left')}${kick('left')}
    <h2 class="h1">同一則消息，兩邊在算<span class="o">兩本帳</span></h2>
    <p class="sub"><span data-date="2026-07-27"></span>，輝達股價跌 4.99%，五年期 CDS 盤中也上升。</p>
    <svg class="svg-illo illo-06" data-concept="different-scales" data-accent="credit-scale" data-decor viewBox="0 0 560 260" fill="none" role="img" aria-label="同一則消息，股價往下、信用市場的保費往上，兩邊算的不是同一本帳">
      <title>同一則消息，股價往下、信用市場的保費往上，兩邊算的不是同一本帳</title>
      <path class="ink w-hair" d="M280 40V220"></path>
      <path class="ink w-contour" d="M40 62H236V212H40Z"></path>
      <text class="illo-name" data-editorial-label="book" x="138" y="104">股價</text>
      <text class="illo-note" data-editorial-label="book-detail" x="138" y="130">問它往後能賺多少</text>
      <path class="ink w-contour" d="M108 150V190 M92 174l16 18 16-18"></path>
      <text class="illo-note" data-editorial-label="direction" x="168" y="184">往下</text>
      <text class="illo-note" data-editorial-label="conclusion" x="280" y="244">兩本帳，不是同一個問題</text>
      <g data-accent-anchor="credit-scale">
        <text class="illo-tag" data-editorial-label="event" x="280" y="26">同一則消息</text>
        <path class="accent w-contour" d="M324 62H520V212H324Z"></path>
        <text class="illo-name illo-hot" data-editorial-label="book" x="422" y="104">信用市場</text>
        <text class="illo-note illo-hot" data-editorial-label="book-detail" x="422" y="130">問它還不還得出來</text>
        <path class="accent w-contour" d="M392 190V150 M376 166l16-18 16 18"></path>
        <text class="illo-note illo-hot" data-editorial-label="direction" x="452" y="184">往上</text>
      </g>
    </svg>
    <div class="market-compare two">
      <div class="market-col">
        <div class="market-name">股價</div>
        <div class="metric"><div class="big">196.51</div><div class="label">美元 · 收盤</div></div>
        <div class="metric"><div class="big negative">−4.99%</div><div class="label">當日漲跌</div></div>
        <div class="market-question">輝達往後能賺多少？</div>
        <div class="market-answer">股價先把未來獲利與評價放進價格。</div>
      </div>
      <div class="hairline"></div>
      <div class="market-col">
        <div class="market-name">信用市場</div>
        <div class="metric"><div class="big">0.82%</div><div class="label">約／年 · 五年期 CDS 盤中</div></div>
        <div class="metric"><div class="big o">+0.14</div><div class="label">個百分點 · 盤中升幅</div></div>
        <div class="market-question">擔保加進來，債還不還得出來？</div>
        <div class="market-answer">信用市場先把可能接到的責任算進價格。</div>
      </div>
    </div>
    <blockquote class="pull pull-quote">兩邊都在定價，只是問的不是同一個問題。</blockquote>
  </div>
  ${watermark()}
  ${foot('最後一張，把這件事放回台廠的訂單與評價。', '06 / 對照')}
</div></section>`)

cards.push(`<section class="card cream card-07" data-role="takeaway" aria-label="台廠訂單與評價分開看"><div class="layer">
  ${meta('循環融資', 7)}
  <div class="stage c07">
    ${spine('right')}${kick('right')}
    <h2 class="h1">對<span class="o">台廠</span>，訂單跟評價要分開看</h2>
    <p class="sub">融資消息當天就能改變市場評價；訂單有沒有落地，要等月營收。</p>
    <div class="time-compare two">
      <div class="time-col" data-seq="1">
        <div class="time">消息當天</div>
        <div class="what">先動的是評價</div>
        <ul><li>投資人立刻重估客戶的融資與擔保風險。</li><li>台廠的評價當天就可能改。</li></ul>
      </div>
      <div class="hairline"></div>
      <div class="time-col" data-seq="2">
        <div class="time">每月 10 日</div>
        <div class="what">再看營收</div>
        <ul><li>月營收回答需求有沒有真的落進數字。</li><li>訂單與市場評價可以不同步。</li></ul>
      </div>
    </div>
    <svg class="svg-illo illo-07" data-concept="two-clocks" data-accent="same-day" data-decor viewBox="0 0 900 150" fill="none" role="img" aria-label="時間軸：消息當天評價就先動，要等每月十日的營收才驗得到訂單">
      <title>時間軸：消息當天評價就先動，要等每月十日的營收才驗得到訂單</title>
      <path class="ink w-contour" d="M60 86H840"></path>
      <path class="ink" d="M826 78l14 8-14 8"></path>
      <circle class="ink w-contour" cx="140" cy="86" r="13"></circle>
      <circle class="ink w-contour" cx="700" cy="86" r="13"></circle>
      <path class="ink w-hair" d="M260 78v16 M380 78v16 M500 78v16 M620 78v16"></path>
      <text class="illo-note" data-editorial-label="milestone" x="140" y="48">消息當天</text>
      <text class="illo-note" data-editorial-label="milestone" x="700" y="48">每月 10 日</text>
      <text class="illo-note" data-editorial-label="milestone-detail" x="700" y="130">營收才驗得到訂單</text>
      <g data-accent-anchor="same-day">
        <path class="accent w-contour" d="M140 86H360"></path>
        <text class="illo-tag" data-editorial-label="immediate" x="250" y="130">評價當天就改</text>
      </g>
    </svg>
    <blockquote class="pull pull-quote">當天先記下「評價變了」；月營收出來，再回答「訂單變了沒」。</blockquote>
    <div class="closing-question">下一次看到融資新聞，先問：<br>它動的是訂單，還是市場願意給的價格？</div>
  </div>
    <div class="source-note"><b>資料口徑：</b>2,500 億美元由 WSJ <span data-date="2026-07-26"></span> 首報；3,500 億、7,500 億美元與 CDS 由 Bloomberg <span data-date="2026-07-27"></span> 報導，CDS 報價來自 ICE Data Services。這些是媒體報導，輝達拒絕評論，不是公司確認的數字。「循環融資」也是市場／分析師對角色重疊的描述，不代表兩條線已接成一圈。</div>
  ${watermark()}
  ${foot('消息先動評價 · 月營收再驗訂單', '觀念分享 · 非投資建議')}
</div></section>`)

const css = `@import url('https://fonts.googleapis.com/css2?family=Noto+Serif+TC:wght@700;900&family=Noto+Sans+TC:wght@500;700;900&display=swap');
@font-face{font-family:'Gloock';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/Gloock-Regular.ttf');}
@font-face{font-family:'PlexMono';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/IBMPlexMono-Regular.ttf');}
@font-face{font-family:'PlexMonoB';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/IBMPlexMono-Bold.ttf');}
:root{--cream:#F4EEE1;--ink:#23201B;--orange:#F0501C;--micro:#A99A86;--gloss:#6F665B;--line:#D8CDBA;}
*{margin:0;padding:0;box-sizing:border-box}
html,body{min-width:1080px;background:var(--line)}
body{font-family:"Noto Sans TC",sans-serif;padding:40px;display:flex;flex-wrap:wrap;gap:40px}
.card{width:1080px;height:1080px;background:var(--cream);color:var(--ink);position:relative;overflow:hidden}
.layer{height:100%;padding:58px 66px;display:flex;flex-direction:column;position:relative;z-index:2}
.meta{height:28px;flex:none;display:flex;justify-content:space-between;align-items:baseline;gap:18px;position:relative;z-index:4;font-family:'PlexMono',monospace;font-size:20px;color:var(--micro);letter-spacing:1px;white-space:nowrap}
.meta b{font-family:"Noto Sans TC",sans-serif;font-weight:900;color:var(--ink);letter-spacing:2px}
.pg{font-family:'PlexMonoB',monospace;font-size:17px;color:var(--orange);letter-spacing:.5px}
.foot{height:46px;flex:none;padding-top:17px;border-top:1px solid var(--line);display:flex;justify-content:space-between;align-items:flex-start;gap:16px;position:relative;z-index:4;font-family:'PlexMono',monospace;font-size:15px;color:var(--micro);letter-spacing:.35px;white-space:nowrap}
.foot .next{font-family:"Noto Sans TC",sans-serif;font-weight:700;color:var(--gloss);letter-spacing:.4px}
.wm{position:absolute;z-index:0;right:-4px;bottom:34px;font-family:"Noto Serif TC","Songti TC",serif;font-size:180px;font-weight:900;letter-spacing:16px;color:var(--ink);opacity:.04;pointer-events:none;white-space:nowrap}
.o{color:var(--orange)}

/* 封面沿用 §G 層級，改成權威 generator 的絕對定位節奏。 */
.cover{flex:1;min-height:0;position:relative;z-index:2}
.cover-kicker{position:absolute;top:72px;left:0;font-size:34px;font-weight:900;letter-spacing:5px;color:var(--gloss)}
.cover-title{position:absolute;top:135px;left:0;font-family:"Noto Serif TC","Songti TC",serif;font-size:120px;font-weight:900;line-height:1.02;letter-spacing:8px;color:var(--ink)}
.cover-title span{display:block}.cover-title .support{font-size:104px;line-height:1.08}.cover-title .question{font-size:78px;line-height:1.14}
.cover-sub{position:absolute;top:500px;left:0;font-family:"Noto Serif TC","Songti TC",serif;font-size:38px;font-weight:700;line-height:1.5;letter-spacing:3px;color:var(--ink)}
.chips{position:absolute;top:642px;left:0;display:flex;gap:12px}
.chip{padding:7px 18px;border:2px solid var(--line);border-radius:16px;font-family:'PlexMonoB',monospace;font-size:18px;color:var(--gloss);letter-spacing:.7px}
.nowtab{position:absolute;border-top:2px solid var(--orange);border-bottom:1px solid var(--line);text-align:right}
.cover-data{right:0;bottom:18px;width:380px;padding:13px 0}
.cover-data .label{font-family:'PlexMonoB',monospace;font-size:15px;color:var(--gloss);letter-spacing:1px}.cover-data .value{margin-top:6px;font-family:'Gloock',serif;font-size:42px;line-height:1;color:var(--ink)}.cover-data .unit{margin-top:6px;font-size:17px;font-weight:700;color:var(--gloss)}

/* ===== 權威雜誌 stage 骨架 ===== */
.stage{flex:1;min-height:0;position:relative;z-index:2}
.stage>*{z-index:1}

.kick{position:absolute;top:13px;width:76px;height:4px;z-index:1}.kick.left{left:0}.kick.right{right:0}.kick .tick{display:block;width:76px;height:4px;background:var(--orange)}
.spine{position:absolute;top:236px;bottom:18px;width:4px;background:var(--orange);z-index:0}.spine.left{left:-28px}.spine.right{right:-28px}
.h1{position:absolute;top:60px;left:0;font-family:"Noto Serif TC","Songti TC",serif;font-weight:900;font-size:64px;line-height:1.16;letter-spacing:5px;color:var(--ink)}
.sub{position:absolute;left:0;font-family:"Noto Serif TC","Songti TC",serif;font-weight:700;font-size:22px;line-height:1.5;letter-spacing:2px;color:var(--gloss)}
.svg-illo{position:absolute;z-index:0;display:block;overflow:visible;shape-rendering:geometricPrecision}
/* 線寬階梯（用戶「插畫極簡到好陽春」那輪立的）：單一 2px＋方頭尖角＝工程藍圖，不是插畫。
   contour 撐輪廓／body 走內容／hair 做表面資訊，圓頭圓角給手繪溫度。三級是硬規格，gate 會驗。 */
.svg-illo .ink,.svg-illo .accent{fill:none;stroke-width:1.9px;vector-effect:non-scaling-stroke;stroke-linecap:round;stroke-linejoin:round}
.svg-illo .w-contour{stroke-width:3.4px}
.svg-illo .w-hair{stroke-width:1.1px}
.svg-illo text{stroke:none;fill:var(--ink)}
.illo-name{font-family:"Noto Serif TC","Songti TC",serif;font-weight:900;font-size:26px;text-anchor:middle;letter-spacing:2px}
.illo-note{font-family:"Noto Sans TC",sans-serif;font-weight:700;font-size:16px;text-anchor:middle;fill:var(--gloss)}
.illo-tag{font-family:'PlexMonoB',monospace;font-size:17px;fill:var(--orange);letter-spacing:1px;text-anchor:middle}
.illo-hot{fill:var(--orange)}
.svg-illo .ink{stroke:var(--ink)}.svg-illo .accent{stroke:var(--orange)}
.stage [data-seq]::before{content:attr(data-seq);position:absolute;top:-34px;left:0;font-family:'Gloock',serif;font-size:30px;line-height:1;color:var(--orange);letter-spacing:1px}
.stage [data-seq]::after{content:'';position:absolute;top:-12px;left:36px;right:0;height:1px;background:var(--line)}
.section-tag{font-family:'PlexMonoB',monospace;font-size:16px;letter-spacing:1.2px;color:var(--orange)}
.panel-title{margin-top:7px;font-family:"Noto Serif TC","Songti TC",serif;font-size:27px;font-weight:900;line-height:1.28;letter-spacing:2px;color:var(--ink)}
.body-copy{font-size:19px;font-weight:500;line-height:1.45;color:var(--gloss)}.body-copy b{font-weight:900;color:var(--ink)}
.pull{position:absolute;left:0;bottom:0;border-left:4px solid var(--orange);padding:7px 0 7px 22px;font-family:"Noto Serif TC","Songti TC",serif;font-size:28px;font-weight:700;line-height:1.42;letter-spacing:1.5px;color:var(--ink)}
.side{position:absolute;padding:6px 0 6px 20px;border-left:4px solid var(--orange)}
.stats{position:absolute}.stat{border-bottom:1px solid var(--line)}.stat .v{font-family:'Gloock',serif;color:var(--ink)}.stat .l{font-weight:700;color:var(--gloss)}.stat .u{display:block;font-family:'PlexMono',monospace;color:var(--micro);font-weight:400}
.two{position:absolute}.hairline{background:var(--line)}
.step-list{margin-top:10px;list-style:none}.step-list li{display:grid;grid-template-columns:32px 1fr;gap:10px;padding:10px 0;border-top:1px solid var(--line)}.step-code{font-family:'PlexMonoB',monospace;font-size:17px;color:var(--orange)}
.ledger-row{display:grid;grid-template-columns:108px 1fr;gap:16px;padding:10px 0;border-top:1px solid var(--line)}.ledger-row:first-of-type{margin-top:10px}.ledger-key{font-family:'PlexMonoB',monospace;font-size:15px;color:var(--orange);letter-spacing:.7px}.ledger-value{font-size:19px;font-weight:700;line-height:1.42;color:var(--ink)}

/* 02 文左圖右：兩段文字沿左脊向下，承接方塊在右側，pull/side 同底。 */
.c02 .h1{width:900px;font-size:56px}.c02 .sub{top:205px;width:650px}.c02 .illo-02{top:198px;right:-4px;width:340px;height:397px}.c02 .split-grid{top:318px;left:0;width:525px;bottom:112px}.c02 .now-panel{position:absolute;top:0;left:0;width:525px}.c02 .trigger-panel{position:absolute;top:280px;left:0;width:525px}.c02 .pull{width:620px}.c02 .side-role{right:0;bottom:0;width:286px}.c02 .side-role .label{font-family:'PlexMonoB',monospace;font-size:15px;color:var(--orange);letter-spacing:1px}.c02 .side-role .text{margin-top:7px;font-family:"Noto Serif TC","Songti TC",serif;font-size:23px;font-weight:700;line-height:1.4;letter-spacing:1px;color:var(--ink)}

/* 03 圖左文右：等距帳列與虛線空格在左，解釋在右，數字資料帶落到中下段。 */
.c03 .h1{top:60px;left:320px;width:628px;font-size:51px;line-height:1.18;letter-spacing:4px}.c03 .h1 .o{white-space:nowrap}.c03 .sub{top:190px;left:320px;width:628px}.c03 .illo-03{top:184px;left:-34px;width:334px;height:390px}.c03 .ledger{position:absolute;top:270px;left:352px;width:596px}.c03 .number-stack{top:575px;left:0;width:948px;display:grid;grid-template-columns:1fr 1.15fr .8fr;border-top:4px solid var(--orange)}.c03 .number-row{min-height:130px;padding:14px 18px;display:flex;flex-direction:column;justify-content:space-between;gap:8px}.c03 .number-row+.number-row{border-left:1px solid var(--line)}.c03 .number-row .num{font-size:53px;line-height:1;white-space:nowrap}.c03 .number-row.focus .num{color:var(--orange)}.c03 .number-row .desc{font-size:17px;line-height:1.4}.c03 .pull{width:880px;font-size:27px}

/* 04 題左圖右：三個數字塔在左，兩條開放路徑直向撐右，流程與角色壓到下段。 */
.c04 .h1{width:820px;font-size:63px}.c04 .sub{top:148px;width:820px}.c04 .illo-04{top:192px;right:-8px;width:226px;height:371px}.c04 .number-strip{top:245px;left:0;width:540px;display:flex;flex-direction:column;border-top:4px solid var(--orange)}.c04 .number-strip .stat{display:flex;align-items:baseline;justify-content:space-between;gap:18px;padding:10px 0}.c04 .number-strip .v{font-size:43px;line-height:1;white-space:nowrap}.c04 .number-strip .l{font-size:17px;text-align:right;line-height:1.35}.c04 .number-strip .u{font-size:12px;letter-spacing:.4px;margin-top:3px}.c04 .flow-board{top:580px;left:0;width:610px}.c04 .flow-track{padding:10px 0 12px;border-top:1px solid var(--line)}.c04 .flow-track+.flow-track{margin-top:12px}.c04 .flow-name{font-family:'PlexMonoB',monospace;font-size:15px;color:var(--orange);letter-spacing:1px}.c04 .flow-nodes{margin-top:8px;display:grid;grid-template-columns:118px 28px 1fr;align-items:center;gap:4px}.c04 .flow-node{font-family:"Noto Serif TC","Songti TC",serif;font-size:20px;font-weight:900;line-height:1.25;color:var(--ink)}.c04 .flow-arrow{font-family:'Gloock',serif;font-size:26px;color:var(--orange);text-align:center}.c04 .flow-detail{margin-top:6px;font-size:15px;font-weight:700;line-height:1.38;color:var(--gloss)}.c04 .flow-detail b{color:var(--ink)}.c04 .role-overlap{top:565px;right:0;width:292px}.c04 .role-overlap .role-item{padding:9px 0;border-top:1px solid var(--line)}.c04 .role-overlap .role-item:first-of-type{margin-top:10px}.c04 .role-overlap .who{font-family:'PlexMonoB',monospace;font-size:14px;color:var(--orange)}.c04 .role-overlap .does{margin-top:4px;font-size:18px;font-weight:700;line-height:1.35;color:var(--ink)}.c04 .market-desc{width:900px;font-size:24px}

/* 05 圖左文右：文件與價格吊牌在左，三步讀法在右，數字資料帶落到中下段。 */
.c05 .h1{top:60px;left:326px;width:622px;font-size:51px;line-height:1.18;letter-spacing:4px}.c05 .sub{top:190px;left:326px;width:622px}.c05 .illo-05{top:205px;left:-38px;width:370px;height:352px}.c05 .step-reading{position:absolute;top:270px;left:378px;width:570px}.c05 .read-row{padding:9px 0;border-top:1px solid var(--line)}.c05 .read-row:first-of-type{margin-top:10px}.c05 .read-row .k{font-family:'PlexMonoB',monospace;font-size:14px;color:var(--orange);letter-spacing:.7px}.c05 .read-row .v{margin-top:4px;font-size:18px;font-weight:700;line-height:1.4;color:var(--ink)}.c05 .tower{top:580px;left:0;width:948px;display:grid;grid-template-columns:1fr 1fr 1fr;border-top:4px solid var(--orange)}.c05 .tower-row{min-height:125px;padding:12px 18px;display:flex;align-items:flex-end;justify-content:space-between;gap:12px}.c05 .tower-row+.tower-row{border-left:1px solid var(--line)}.c05 .tower-row .value{font-size:49px;line-height:1}.c05 .tower-row:first-child .value{color:var(--orange)}.c05 .tower-row .l{text-align:right;font-size:16px;line-height:1.3}.c05 .tower-row .caption{font-size:12px;line-height:1.3;margin-top:4px}.c05 .pull{width:820px}

/* 06 文左圖右：兩把不同刻度的量尺在右上，兩個市場的數字與問題落在中下段。 */
.c06 .h1{width:930px;font-size:58px;letter-spacing:4px}.c06 .sub{top:142px;width:800px}.c06 .illo-06{top:198px;right:-4px;width:530px;height:246px}.c06 .market-compare{top:468px;left:0;width:948px;display:grid;grid-template-columns:1fr 1px 1fr;column-gap:32px}.c06 .market-compare>.hairline{height:260px;align-self:start}.c06 .market-col{display:grid;grid-template-columns:1fr 1fr;column-gap:20px;align-content:start}.c06 .market-name{grid-column:1/-1;font-family:'PlexMonoB',monospace;font-size:17px;color:var(--orange);letter-spacing:1px}.c06 .metric{margin-top:13px}.c06 .metric .big{font-family:'Gloock',serif;font-size:50px;line-height:1;color:var(--ink);white-space:nowrap}.c06 .metric .big.negative{color:var(--gloss)}.c06 .metric .label{margin-top:6px;font-size:15px;font-weight:900;line-height:1.3;color:var(--gloss)}.c06 .market-question{grid-column:1/-1;margin-top:16px;padding-top:12px;border-top:1px solid var(--line);font-family:"Noto Serif TC","Songti TC",serif;font-size:21px;font-weight:900;line-height:1.35;letter-spacing:1px;color:var(--ink)}.c06 .market-answer{grid-column:1/-1;margin-top:6px;font-size:17px;font-weight:500;line-height:1.4;color:var(--gloss)}.c06 .pull{width:880px}

/* 07 不加插畫：雙欄、資料口徑、收束問題鋪滿，pull 固定貼 stage 底。 */
.c07 .h1{width:930px;font-size:60px;letter-spacing:4px}.c07 .sub{top:142px;width:850px}.c07 .time-compare{top:225px;left:0;width:948px;display:grid;grid-template-columns:1fr 1px 1fr;column-gap:34px}.c07 .time-compare>.hairline{height:172px}.c07 .time{font-family:'PlexMonoB',monospace;font-size:17px;color:var(--orange);letter-spacing:1px}.c07 .what{margin-top:7px;font-family:"Noto Serif TC","Songti TC",serif;font-size:26px;font-weight:900;line-height:1.3;letter-spacing:2px;color:var(--ink)}.c07 .time-col{position:relative}.c07 .time-col ul{margin-top:9px;padding-left:21px}.c07 .time-col li{margin-top:5px;font-size:17px;font-weight:500;line-height:1.4;color:var(--gloss)}.c07 .source-note{flex:none;position:relative;z-index:4;margin-top:14px;padding-top:11px;border-top:1px solid var(--line);font-size:13px;font-weight:500;line-height:1.45;color:var(--micro)}.c07 .source-note b{font-weight:900;color:var(--gloss)}.c07 .source-note b{font-weight:900;color:var(--ink)}.c07 .illo-07{top:452px;left:0;width:948px;height:158px}
.c07 .closing-question{position:absolute;top:640px;left:0;right:0;font-family:"Noto Serif TC","Songti TC",serif;font-size:27px;font-weight:900;line-height:1.42;letter-spacing:2px;color:var(--ink)}.c07 .pull{width:870px;font-size:25px}
`

const html = `<!doctype html>
<html lang="zh-Hant">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>韭菜之聲 EP.42 · 循環融資怎麼看</title>
  <style>${css}</style>
</head>
<body>
${cards.join('\n')}
<script>
  const weekday = (dateStr) => new Date(\`${'${dateStr}'}T00:00:00Z\`).toLocaleDateString('en', { weekday: 'short', timeZone: 'UTC' })
  const stamp = (dateStr) => \`${'${dateStr}'}(${'${weekday(dateStr)}'})\`
  document.querySelectorAll('[data-date]').forEach((node) => { node.textContent = stamp(node.dataset.date) })
</script>
</body>
</html>
`

writeFileSync(OUTPUT, html)
console.log(`wrote ${OUTPUT} · ${cards.length} cards`)
