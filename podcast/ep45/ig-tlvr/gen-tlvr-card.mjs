// @ts-check
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { coverCard, documentHtml, innerCard, sourceCard } from '../gen-ig-card.mjs'

const DIR = dirname(fileURLToPath(import.meta.url))
const DATA = JSON.parse(readFileSync(join(DIR, 'card-data.json'), 'utf8'))
const OUTPUT = join(DIR, 'EP45-TLVR供電白話-2026-08-13.html')
const example = DATA.ti_eight_phase_example
const progress = DATA.company_progress
const validation = DATA.next_validation
const reduction = ((example.output_capacitance_before_mf - example.output_capacitance_after_mf) / example.output_capacitance_before_mf) * 100

if (Math.abs(reduction - example.reduction_pct) > 0.05) throw new Error(`TI 電容減幅重算不符：${reduction}`)
if (DATA.commercialization_gates.join('>') !== '送測>認證>訂單>量產>營收認列') {
  throw new Error('商業化關卡必須保留五道可中斷關卡')
}

const topic = '供應鏈拆解'
const cards = []

cards.push(coverCard({
  topic,
  ariaLabel: '三集瑞-KY 與臺慶科 TLVR 公開進度封面',
  title: '三集瑞-KY、臺慶科<br><span class="o">TLVR 走到哪了？</span>',
  subtitle: '三集瑞-KY 已走到量產、送測<br>臺慶科目前先看到產品能力',
  footer: '先看 AI 晶片到底把供電難在哪裡。',
  visual: `<div class="cover-visual">
    <svg class="svg-illo" data-concept="chip-and-power-blocks" data-accent="inductor-location" viewBox="0 0 948 270" role="img" aria-label="AI 晶片周圍有一排供電元件，其中電感位置被橘色標示">
      <title>AI 晶片周圍有一排供電元件，其中電感位置被橘色標示</title>
      <path class="ink w-contour" d="M348 42H600V228H348Z"></path>
      <path class="ink w-hair" d="M380 74H568V196H380Z M416 42V20 M474 42V20 M532 42V20 M416 228V250 M474 228V250 M532 228V250 M348 86H326 M348 135H326 M348 184H326 M600 86H622 M600 135H622 M600 184H622"></path>
      <text class="label" data-editorial-label="component" x="474" y="124">AI 晶片</text>
      <text class="note" data-editorial-label="component-detail" x="474" y="162">低電壓 · 大電流</text>
      <path class="ink w-contour" d="M54 64H258V138H54Z M54 158H258V232H54Z M690 64H894V138H690Z M690 158H894V232H690Z"></path>
      <text class="note" data-editorial-label="company" x="156" y="93">三集瑞-KY</text><text class="mono" data-editorial-label="status" x="156" y="122">CPU 量產</text>
      <text class="note" data-editorial-label="company" x="156" y="187">三集瑞-KY</text><text class="mono" data-editorial-label="status" x="156" y="216">GPU 送測</text>
      <text class="note" data-editorial-label="company" x="792" y="93">臺慶科</text><text class="mono" data-editorial-label="status" x="792" y="122">產品能力</text>
      <text class="note" data-editorial-label="company" x="792" y="187">臺慶科</text><text class="mono" data-editorial-label="status" x="792" y="216">營收未拆</text>
      <path class="ink w-hair" d="M238 104H326 M238 196H326 M622 104H710 M622 196H710"></path>
      <g data-accent-anchor="inductor-location">
        <path class="accent w-contour" d="M326 54H622V218H326Z"></path>
        <text class="mono hot" data-editorial-label="focus" x="474" y="252">同一題材，進度不同</text>
      </g>
    </svg>
  </div>`,
}))

cards.push(innerCard({
  topic,
  page: 2,
  role: 'transient',
  title: '晶片一下待機，<br>一下又<span class="o">全速</span>',
  lead: '這種用電突然跳高、又突然掉下來，就叫負載瞬變。供電慢一拍，輸出電壓就可能偏離目標。',
  bridge: '這份電要先經過一整套 VRM。',
  label: '負載',
  pull: '麻煩不只在用電多，而是需求會突然跳上去、又突然掉下來。',
  visual: `<svg class="svg-illo" data-concept="load-transient" data-accent="voltage-deviation" viewBox="0 0 948 385" role="img" aria-label="電流需求呈階梯式跳升，輸出電壓短暫偏離目標後回穩">
    <title>電流需求呈階梯式跳升，輸出電壓短暫偏離目標後回穩</title>
    <text class="label" data-editorial-label="chart" x="150" y="52">電流需求</text>
    <path class="ink w-contour" d="M70 178H330V82H500V178H650V102H870"></path>
    <path class="ink w-hair" d="M70 210H870"></path>
    <text class="mono" data-editorial-label="state" x="190" y="154">待機</text>
    <text class="mono" data-editorial-label="state" x="415" y="66">全速</text>
    <text class="mono" data-editorial-label="state" x="760" y="86">再拉高</text>
    <text class="label" data-editorial-label="chart" x="150" y="270">輸出電壓</text>
    <path class="ink w-hair" d="M70 326H870"></path>
    <path class="ink w-contour" d="M70 326H340 C380 326 390 370 430 370 C470 370 480 326 530 326 H660 C700 326 710 286 750 286 C790 286 800 326 870 326"></path>
    <g data-accent-anchor="voltage-deviation">
      <path class="accent w-hair" d="M430 326V370 M750 286V326"></path>
      <text class="note hot" data-editorial-label="effect" x="430" y="300">凹陷</text>
      <text class="note hot" data-editorial-label="effect" x="750" y="362">突升</text>
    </g>
  </svg>`,
}))

cards.push(innerCard({
  topic,
  page: 3,
  role: 'vrm',
  title: 'VRM 是<span class="o">一整套供電系統</span>',
  lead: 'VRM 把輸入電壓轉成晶片可用的低電壓大電流；電感控制電流變化，電容協助維持輸出電壓。',
  bridge: 'TLVR 改的，是相與相怎麼連。',
  label: 'VRM',
  pull: '一顆電感不是整套 VRM；電感與電容要一起工作。',
  visual: `<svg class="svg-illo" data-concept="vrm-system" data-accent="cooperation" viewBox="0 0 948 385" role="img" aria-label="輸入電壓進入 VRM，經電感與電容共同調節後送到 AI 晶片">
    <title>輸入電壓進入 VRM，經電感與電容共同調節後送到 AI 晶片</title>
    <path class="ink w-contour" d="M40 135H210V255H40Z M365 70H735V320H365Z M790 135H920V255H790Z"></path>
    <text class="label" data-editorial-label="stage" x="125" y="180">輸入電壓</text>
    <text class="note" data-editorial-label="stage-detail" x="125" y="218">較高電壓</text>
    <text class="label" data-editorial-label="stage" x="550" y="112">VRM</text>
    <text class="note" data-editorial-label="stage-detail" x="550" y="145">降壓＋穩定供電</text>
    <path class="ink w-contour" d="M410 186H535V262H410Z M565 186H690V262H565Z"></path>
    <text class="label" data-editorial-label="component" x="472" y="222">電感</text>
    <text class="note" data-editorial-label="component-detail" x="472" y="250">控制電流變化</text>
    <text class="label" data-editorial-label="component" x="628" y="222">電容</text>
    <text class="note" data-editorial-label="component-detail" x="628" y="250">維持輸出電壓</text>
    <text class="label" data-editorial-label="stage" x="855" y="180">AI 晶片</text>
    <text class="note" data-editorial-label="stage-detail" x="855" y="218">低壓大電流</text>
    <path class="ink w-contour" d="M210 195H365 M735 195H790"></path>
    <path class="ink" d="M353 186l13 9-13 9 M778 186l13 9-13 9"></path>
    <g data-accent-anchor="cooperation">
      <path class="accent w-hair" d="M472 286C510 332 590 332 628 286"></path>
      <text class="mono hot" data-editorial-label="relationship" x="550" y="354">一起抑制波動</text>
    </g>
  </svg>`,
}))

cards.push(innerCard({
  topic,
  page: 4,
  role: 'architecture',
  title: 'TLVR 改的是<span class="o">耦合方式</span>',
  lead: '傳統每相使用單繞組電感；TLVR 每相改用雙繞組耦合電感，次級繞組串進共同迴路。',
  bridge: '結構不同，在特定設計例能少多少電容？',
  label: '架構',
  pull: '共同次級迴路讓其他相能一起回應負載瞬變；改善幅度仍要看實際設計。',
  visual: `<svg class="svg-illo" data-concept="single-vs-coupled" data-accent="secondary-loop" viewBox="0 0 948 385" role="img" aria-label="傳統每相單繞組電感與 TLVR 每相雙繞組耦合、次級串共同迴路的比較">
    <title>傳統每相單繞組電感與 TLVR 每相雙繞組耦合、次級串共同迴路的比較</title>
    <path class="ink w-contour" d="M470 36V350"></path>
    <text class="label" data-editorial-label="architecture" x="230" y="56">傳統多相</text>
    <text class="note" data-editorial-label="architecture-detail" x="230" y="92">每相單繞組，各自工作</text>
    <path class="ink w-contour" d="M78 170H160 C175 132 190 208 205 170 C220 132 235 208 250 170 C265 132 280 208 295 170 H382"></path>
    <path class="ink w-hair" d="M78 240H160 C175 202 190 278 205 240 C220 202 235 278 250 240 C265 202 280 278 295 240 H382"></path>
    <text class="mono" data-editorial-label="phase" x="230" y="144">第 1 相</text>
    <text class="mono" data-editorial-label="phase" x="230" y="296">第 2 相</text>
    <text class="label" data-editorial-label="architecture" x="710" y="56">TLVR</text>
    <text class="note" data-editorial-label="architecture-detail" x="710" y="92">主繞組各相供電 · 次級共用迴路</text>
    <text class="mono" data-editorial-label="output" x="900" y="88">共同輸出</text>
    <text class="mono" data-editorial-label="phase" x="575" y="132">第 1 相</text>
    <text class="mono" data-editorial-label="phase" x="755" y="132">第 2 相</text>
    <path class="ink w-contour" d="M505 165H545 C555 135 565 195 575 165 C585 135 595 195 605 165 H640V105H900"></path>
    <path class="ink w-contour" d="M685 165H725 C735 135 745 195 755 165 C765 135 775 195 785 165 H820V105"></path>
    <path class="ink w-hair" stroke-dasharray="7 7" d="M575 185V225 M755 185V225"></path>
    <path class="ink w-hair" d="M545 250 C555 220 565 280 575 250 C585 220 595 280 605 250"></path>
    <path class="ink w-hair" d="M725 250 C735 220 745 280 755 250 C765 220 775 280 785 250"></path>
    <g data-accent-anchor="secondary-loop">
      <path class="accent w-contour" d="M545 250H515V320H815V250H785 M605 250H725"></path>
      <text class="note hot" data-editorial-label="loop" x="665" y="294">次級繞組串成共同迴路</text>
    </g>
  </svg>`,
}))

cards.push(innerCard({
  topic,
  page: 5,
  role: 'ti-example',
  title: '特定八相設計例，<span class="o">電容少 42.9%</span>',
  lead: 'TI 的特定八相設計例，在同規格、效率近似下，輸出電容由 7.7mF 降至 4.4mF。',
  bridge: '工程結果看完，接著看兩家公開進度。',
  label: 'TI 案例',
  pull: '這是特定設計例，不是所有 TLVR 系統的通用保證。',
  visual: `<svg class="svg-illo" data-concept="capacitance-comparison" data-accent="reduction" viewBox="0 0 948 385" role="img" aria-label="TI 特定八相設計例的總輸出電容由 7.7mF 降到 4.4mF，減少 42.9%">
    <title>TI 特定八相設計例的總輸出電容由 7.7mF 降到 4.4mF，減少 42.9%</title>
    <path class="ink w-contour" d="M110 326H838"></path>
    <path class="ink w-contour" d="M180 72H390V326H180Z M560 180H770V326H560Z"></path>
    <text class="number" data-editorial-label="value" x="285" y="150">7.7mF</text>
    <text class="note" data-editorial-label="design" x="285" y="360">對照設計</text>
    <text class="number" data-editorial-label="value" x="665" y="245">4.4mF</text>
    <text class="note" data-editorial-label="design" x="665" y="360">TLVR 設計</text>
    <path class="ink w-hair" d="M400 86H548"></path>
    <path class="ink" d="M536 77l13 9-13 9"></path>
    <text class="mono" data-editorial-label="basis" x="474" y="66">同規格 · 效率近似</text>
    <g data-accent-anchor="reduction">
      <path class="accent w-contour" d="M438 128H510V310H438Z"></path>
      <text class="number hot" data-editorial-label="reduction" x="474" y="212">42.9%</text>
      <text class="label hot" data-editorial-label="reduction-detail" x="474" y="258">減少</text>
    </g>
  </svg>`,
}))

cards.push(innerCard({
  topic,
  page: 6,
  role: 'company-progress',
  title: '三集瑞-KY 有量產，<br>臺慶科<span class="o">還沒拆出 TLVR 營收</span>',
  lead: '三集瑞-KY 已把 CPU 量產與 GPU 送測分開揭露；臺慶科目前確認產品能力，TLVR 營收尚未單獨公布。',
  bridge: '最後回到價格與財報，看各自先要交哪個答案。',
  label: '公開進度',
  pull: '三集瑞-KY 接著看送測有沒有往前；臺慶科則要等公開資料出現出貨或營收。',
  visual: `<div class="company-progress" aria-label="三集瑞-KY 與臺慶科 TLVR 公開進度對照">
    <section class="progress-company">
      <h3>三集瑞-KY <small>6862</small></h3>
      <div class="progress-row"><b>Intel／AMD</b><span class="status hot-status">TLVR 已量產</span></div>
      <div class="progress-row"><b>NVIDIA 下一代</b><span class="status">低高度 TLVR 送測</span></div>
      <p>送測 ≠ 認證／訂單。AI／伺服器 35.56% 與 BBU 6.42% 分開看。</p>
    </section>
    <section class="progress-company">
      <h3>臺慶科 <small>3357</small></h3>
      <div class="progress-row"><b>AI Server 產品頁</b><span class="status hot-status">可確認 TLVR 產品</span></div>
      <div class="progress-row"><b>客戶／出貨／營收</b><span class="status">未單獨揭露</span></div>
      <p>2025 年電源電感 62.1%；2026Q1 AI Related 12%。</p>
    </section>
  </div>`,
}))

cards.push(sourceCard({
  topic,
  title: 'Q2 歸母淨利<br><span class="o">情境門檻</span>',
  lead: `以 ${validation.basis.price_date} 收盤價反推，這是 Q2 歸母淨利要碰到各自歷史 P/E 上緣的情境門檻。`,
  visual: `<div class="valuation-compare" aria-label="三集瑞-KY 與臺慶科 Q2 歸母淨利情境門檻">
    <div class="valuation-side">
      <h3>三集瑞-KY</h3><div class="valuation-price">148 元</div>
      <div class="valuation-threshold">Q2 歸母淨利 <b>0.95 億元</b></div>
      <p>財報拆本業／業外<br>低高度 TLVR 看送測是否往前</p>
    </div>
    <div class="valuation-divider"></div>
    <div class="valuation-side">
      <h3>臺慶科</h3><div class="valuation-price">219 元</div>
      <div class="valuation-threshold">Q2 歸母淨利 <b>3.98 億元</b></div>
      <p>財報看毛利／營業利益／業外<br>TLVR 看是否開始單獨揭露</p>
    </div>
  </div>`,
  cta: '財報開出來，我會把這兩條、本業與業外一起對。',
  source: `<b>資料</b>｜TI SLUP413；三集瑞-KY、臺慶科公司公開資料；價格基準 ${validation.basis.price_date}。數字是情境門檻，不是獲利預測或目標價；股價改變必須重算。`,
  label: '財報驗證',
}))

const extraCss = `
.card-cover .cover-title{font-size:78px;width:940px;line-height:1.1;top:112px}
.card-cover .cover-sub{top:330px;font-size:30px}
.card-04 .h1{font-size:56px}
.card-04 .lead{top:194px}
.card-04 .visual-zone{top:310px;height:400px}
.card-05 .h1{font-size:53px}
.card-05 .visual-zone{top:312px;height:390px}
.card-06 .h1{font-size:48px;line-height:1.18}
.card-06 .lead{top:195px;font-size:24px}
.card-06 .visual-zone{top:300px;height:410px}
.company-progress{height:100%;display:grid;grid-template-columns:1fr 1fr;gap:24px;border-top:4px solid var(--orange);padding-top:18px}
.progress-company{border:1px solid var(--line);padding:18px 22px}
.progress-company h3{font-family:'Noto Serif TC','Songti TC',serif;font-size:30px;font-weight:900;padding-bottom:14px;border-bottom:1px solid var(--line)}
.progress-company h3 small{font-family:'PlexMono',monospace;font-size:24px;color:var(--micro)}
.progress-row{padding:15px 0;border-bottom:1px solid var(--line)}
.progress-row b{display:block;font-size:24px;font-weight:900;margin-bottom:7px}
.status{display:inline-block;font-size:24px;font-weight:800;color:var(--gloss)}
.hot-status{color:var(--orange)}
.progress-company p{padding-top:12px;font-size:24px;font-weight:700;line-height:1.38;color:var(--gloss)}
.card-07 .h1{font-size:52px}
.card-07 .lead{top:200px;font-size:24px}
.card-07 .visual-zone{top:318px;height:340px}
.card-07 .pull{bottom:0}
.valuation-compare{height:100%;display:grid;grid-template-columns:1fr 1px 1fr;gap:26px;align-items:stretch;border-top:4px solid var(--orange);padding-top:18px}
.valuation-divider{background:#6F665B}
.valuation-side{padding:14px 18px}
.valuation-side h3{font-family:'Noto Serif TC','Songti TC',serif;font-size:30px;font-weight:900;color:var(--cream)}
.valuation-price{font-family:'Gloock',serif;font-size:58px;color:var(--orange);margin:10px 0}
.valuation-threshold{font-size:24px;font-weight:800;color:#D8CDBA;padding-bottom:14px;border-bottom:1px solid #6F665B}
.valuation-threshold b{display:block;font-family:'Noto Serif TC','Songti TC',serif;font-size:29px;color:var(--cream);margin-top:4px}
.valuation-side p{font-size:24px;font-weight:700;line-height:1.42;color:#D8CDBA;padding-top:14px}
`

writeFileSync(OUTPUT, documentHtml({
  title: '韭菜之聲 EP45｜AI 伺服器供電與 TLVR',
  cards,
  extraCss,
}))

console.log(`GENERATED ${OUTPUT}`)
console.log(`ASSERT TI example ${example.output_capacitance_before_mf}mF -> ${example.output_capacitance_after_mf}mF | ${reduction.toFixed(1)}% reduction`)
