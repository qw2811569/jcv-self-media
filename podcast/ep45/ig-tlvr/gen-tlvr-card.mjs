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
const trio = progress['三集瑞-KY']
const taiTech = progress['臺慶科']
const trioValidation = validation['三集瑞-KY']
const taiTechValidation = validation['臺慶科']
const reduction = ((example.output_capacitance_before_mf - example.output_capacitance_after_mf) / example.output_capacitance_before_mf) * 100
const TOTAL = 6

if (Math.abs(reduction - example.reduction_pct) > 0.05) throw new Error(`TI 電容減幅重算不符：${reduction}`)
if (DATA.commercialization_gates.join('>') !== '送測>認證>訂單>量產>營收認列') {
  throw new Error('商業化關卡必須保留五道可中斷關卡')
}

const topic = '供應鏈拆解'
const cards = []

cards.push(coverCard({
  topic,
  total: TOTAL,
  ariaLabel: '三集瑞-KY 與臺慶科 2026 年第二季獲利能否接住 148 元與 219 元股價的封面問題',
  kicker: '三集瑞-KY、臺慶科｜TLVR',
  title: '<span class="o">148 元、219 元</span><br>Q2 獲利接得住嗎？',
  subtitle: '三集瑞-KY：CPU 平台已量產，GPU 送測中<br>臺慶科：AI Server TLVR 產品能力已確認',
  footer: '價格基準 2026-08-11（星期二）收盤',
  visual: `<div class="cover-visual">
    <svg class="svg-illo" data-concept="company-progress-around-chip" data-accent="different-progress" viewBox="0 0 948 270" role="img" aria-label="AI 晶片供電題材中，三集瑞-KY 與臺慶科的公開進度不同">
      <title>AI 晶片供電題材中，三集瑞-KY 與臺慶科的公開進度不同</title>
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
      <g data-accent-anchor="different-progress">
        <path class="accent w-contour" d="M326 54H622V218H326Z"></path>
        <text class="mono hot" data-editorial-label="focus" x="474" y="252">同一題材，進度不同</text>
      </g>
    </svg>
  </div>`,
}))

cards.push(innerCard({
  topic,
  total: TOTAL,
  page: 2,
  role: 'company-progress',
  title: '同樣是 TLVR，<br><span class="o">三集瑞-KY 已量產</span>',
  lead: '三集瑞-KY 的 CPU 平台已量產；臺慶科目前看到產品能力。',
  bridge: '三集瑞｜量產、送測 · 臺慶科｜產品能力',
  label: '公司進度',
  visual: `<div class="company-progress" aria-label="三集瑞-KY 與臺慶科 TLVR 公開進度對照">
    <section class="progress-company">
      <h3>三集瑞-KY <small>6862</small></h3>
      <div class="progress-row"><b>Intel／AMD CPU 平台</b><span class="status hot-status">TLVR 已量產</span></div>
      <div class="progress-row"><b>NVIDIA 低高度款</b><span class="status">TLVR 送測中</span></div>
      <p><b>下一個公開訊號</b>｜認證或訂單</p>
    </section>
    <section class="progress-company">
      <h3>臺慶科 <small>3357</small></h3>
      <div class="progress-row"><b>AI Server 產品頁</b><span class="status hot-status">確認 TLVR 產品能力</span></div>
      <div class="progress-row"><b>出貨／客戶／TLVR 營收</b><span class="status">未單獨揭露</span></div>
      <p><b>下一個公開訊號</b>｜客戶、出貨或營收</p>
    </section>
  </div>`,
}))

cards.push(innerCard({
  topic,
  total: TOTAL,
  page: 3,
  role: 'transient-vrm',
  title: '晶片一下待機，<br>一下又<span class="o">全速</span>',
  lead: '用電突然跳高，電壓會先掉。VRM 用電感和電容把它拉回來。',
  bridge: '負載瞬變｜電壓下掉後拉回目標',
  label: '供電問題',
  visual: `<svg class="svg-illo" data-concept="load-transient-to-vrm" data-accent="voltage-recovery" viewBox="0 0 948 385" role="img" aria-label="AI 晶片用電需求突然跳動，VRM 用電感與電容讓輸出電壓回到目標">
    <title>AI 晶片用電需求突然跳動，VRM 用電感與電容讓輸出電壓回到目標</title>
    <path class="ink w-contour" d="M38 96H240V288H38Z M342 54H662V330H342Z M760 96H910V288H760Z"></path>
    <text class="label" data-editorial-label="stage" x="139" y="142">AI 晶片</text>
    <text class="note" data-editorial-label="stage-detail" x="139" y="178">一下待機 · 一下全速</text>
    <path class="ink w-contour" d="M76 246H126V210H174V246H212"></path>
    <text class="mono" data-editorial-label="signal" x="139" y="276">負載瞬變</text>
    <text class="label" data-editorial-label="stage" x="502" y="101">VRM</text>
    <text class="note" data-editorial-label="stage-detail" x="502" y="135">晶片的供電系統</text>
    <path class="ink w-contour" d="M382 182H485V258H382Z M519 182H622V258H519Z"></path>
    <text class="label" data-editorial-label="component" x="433" y="217">電感</text>
    <text class="note" data-editorial-label="component-detail" x="433" y="246">管電流</text>
    <text class="label" data-editorial-label="component" x="570" y="217">電容</text>
    <text class="note" data-editorial-label="component-detail" x="570" y="246">穩電壓</text>
    <text class="label" data-editorial-label="stage" x="835" y="142">輸出電壓</text>
    <path class="ink w-hair" d="M785 224H885"></path>
    <path class="ink w-contour" d="M785 224H810 C825 224 827 256 842 256 C857 256 860 224 885 224"></path>
    <text class="mono" data-editorial-label="result" x="835" y="282">拉回目標</text>
    <path class="ink w-contour" d="M240 192H342 M662 192H760"></path>
    <path class="ink" d="M330 183l13 9-13 9 M748 183l13 9-13 9"></path>
    <g data-accent-anchor="voltage-recovery">
      <path class="accent w-contour" d="M812 222C826 222 829 256 842 256 C857 256 860 224 885 224"></path>
      <text class="mono hot" data-editorial-label="effect" x="835" y="332">凹陷後回穩</text>
    </g>
  </svg>`,
}))

cards.push(innerCard({
  topic,
  total: TOTAL,
  page: 4,
  role: 'architecture-evidence',
  title: '共同迴路，<br><span class="o">TI 八相案例少 42.9%</span>',
  lead: 'TLVR 每相改用雙繞組耦合電感，次級繞組串成共同迴路。',
  bridge: 'TI 八相案例｜7.7mF → 4.4mF',
  label: '架構與案例',
  visual: `<div class="science-proof" aria-label="TLVR 共同次級迴路與 TI 八相設計電容減少 42.9%">
    <svg class="svg-illo" data-concept="coupled-inductor-loop" data-accent="secondary-loop" viewBox="0 0 520 380" role="img" aria-label="TLVR 每相雙繞組耦合電感，次級繞組串成共同迴路">
      <title>TLVR 每相雙繞組耦合電感，次級繞組串成共同迴路</title>
      <text class="label" data-editorial-label="architecture" x="260" y="42">每相雙繞組耦合電感</text>
      <text class="mono" data-editorial-label="phase" x="150" y="98">第 1 相</text>
      <text class="mono" data-editorial-label="phase" x="370" y="98">第 2 相</text>
      <path class="ink w-contour" d="M48 150H105 C118 112 132 188 145 150 C158 112 172 188 185 150 H235V78H472"></path>
      <path class="ink w-contour" d="M268 150H325 C338 112 352 188 365 150 C378 112 392 188 405 150 H455V78"></path>
      <path class="ink w-hair" stroke-dasharray="7 7" d="M145 173V218 M365 173V218"></path>
      <path class="ink w-hair" d="M105 250 C118 212 132 288 145 250 C158 212 172 288 185 250"></path>
      <path class="ink w-hair" d="M325 250 C338 212 352 288 365 250 C378 212 392 288 405 250"></path>
      <g data-accent-anchor="secondary-loop">
        <path class="accent w-contour" d="M105 250H70V334H440V250H405 M185 250H325"></path>
        <text class="note hot" data-editorial-label="loop" x="255" y="316">次級共同迴路</text>
      </g>
    </svg>
    <section class="ti-proof">
      <div class="case-tag">TI 八相｜單一設計案例</div>
      <div class="cap-row"><b>7.7mF</b><span>→</span><b>4.4mF</b></div>
      <div class="reduction"><b>42.9%</b><span>電容減少</span></div>
      <div class="basis">同規格 · 效率近似</div>
    </section>
  </div>`,
}))

cards.push(innerCard({
  topic,
  total: TOTAL,
  page: 5,
  role: 'valuation-answer',
  title: '這個價錢，<span class="o">財報要交多少？</span>',
  lead: `照 ${validation.basis.price_date} 收盤價，Q2 歸母淨利要做到下面的數字，才回到歷史 P/E 上緣。`,
  bridge: 'Q2 歸母淨利｜0.95 億／3.98 億',
  label: '價格答案',
  pull: '現在的價格，還在等獲利追上來。',
  visual: `<div class="valuation-compare" aria-label="三集瑞-KY 與臺慶科 Q2 歸母淨利情境門檻">
    <div class="valuation-side">
      <h3>三集瑞-KY</h3>
      <div class="valuation-basis">收盤 ${trioValidation.close_price_twd} 元</div>
      <div class="valuation-threshold"><b>${trioValidation.q2_parent_net_income_threshold_twd_100m} 億元</b><span>Q2 歸母淨利</span></div>
      <p>對應歷史 P/E 上緣 ${trioValidation.historical_pe_upper} 倍</p>
    </div>
    <div class="valuation-divider"></div>
    <div class="valuation-side">
      <h3>臺慶科</h3>
      <div class="valuation-basis">收盤 ${taiTechValidation.close_price_twd} 元</div>
      <div class="valuation-threshold"><b>${taiTechValidation.q2_parent_net_income_threshold_twd_100m} 億元</b><span>Q2 歸母淨利</span></div>
      <p>對應歷史 P/E 上緣 ${taiTechValidation.historical_pe_upper} 倍</p>
    </div>
  </div>`,
}))

cards.push(sourceCard({
  topic,
  page: 6,
  total: TOTAL,
  title: '三集瑞-KY 看送測，<br><span class="o">臺慶科等出貨</span>',
  lead: '財報一起驗：本業獲利、毛利率和營業利益。',
  visual: `<div class="next-checks" aria-label="三集瑞-KY 與臺慶科下一個公開驗證點">
    <section class="next-company">
      <h3>三集瑞-KY</h3>
      <div class="next-row"><b>財報</b><span>本業獲利回升</span></div>
      <div class="next-row"><b>NVIDIA 低高度款</b><span>認證或訂單</span></div>
    </section>
    <section class="next-company">
      <h3>臺慶科</h3>
      <div class="next-row"><b>財報</b><span>毛利率、營業利益回升</span></div>
      <div class="next-row"><b>TLVR</b><span>首次揭露出貨或營收</span></div>
    </section>
  </div>`,
  cta: '公開資料一到，我就回來對帳。',
  source: `<b>資料</b>｜TI SLUP413；三集瑞-KY、臺慶科公司公開資料；價格基準 ${validation.basis.price_date}。`,
  label: '下一步',
}))

const extraCss = `
.card-cover .cover-kicker{font-size:34px;letter-spacing:3px}
.card-cover .cover-title{font-size:96px;width:940px;line-height:1.1;top:112px}
.card-cover .cover-sub{top:352px;font-size:29px}
.card-02 .h1{font-size:55px}
.card-02 .lead{top:193px}
.card-02 .visual-zone{top:326px;height:420px}
.company-progress{height:100%;display:grid;grid-template-columns:1fr 1fr;gap:24px;border-top:4px solid var(--orange);padding-top:18px}
.progress-company{border:1px solid var(--line);padding:18px 22px}
.progress-company h3{font-family:'Noto Serif TC','Songti TC',serif;font-size:30px;font-weight:900;padding-bottom:14px;border-bottom:1px solid var(--line)}
.progress-company h3 small{font-family:'PlexMono',monospace;font-size:24px;color:var(--micro)}
.progress-row{padding:16px 0;border-bottom:1px solid var(--line)}
.progress-row b{display:block;font-size:24px;font-weight:900;margin-bottom:7px}
.status{display:inline-block;font-size:24px;font-weight:800;color:var(--gloss)}
.hot-status{color:var(--orange)}
.progress-company p{padding-top:14px;font-size:24px;font-weight:700;line-height:1.4;color:var(--gloss)}
.card-03 .h1{font-size:55px}
.card-03 .lead{top:194px;font-size:25px}
.card-03 .visual-zone{top:286px;height:440px}
.card-04 .h1{font-size:55px}
.card-04 .lead{top:194px}
.card-04 .visual-zone{top:286px;height:454px}
.science-proof{height:100%;display:grid;grid-template-columns:1.12fr .88fr;gap:28px;border-top:4px solid var(--orange);padding-top:18px}
.science-proof .svg-illo{width:100%;height:100%}
.ti-proof{height:100%;border-left:1px solid var(--line);padding:18px 0 8px 28px;display:flex;flex-direction:column;justify-content:center}
.case-tag{font-family:'PlexMonoB',monospace;font-size:24px;color:var(--gloss);margin-bottom:25px}
.cap-row{display:flex;align-items:baseline;gap:12px;font-family:'Gloock',serif;color:var(--ink);white-space:nowrap}
.cap-row b{font-size:44px;font-weight:400}.cap-row span{font-size:32px;color:var(--orange)}
.reduction{margin-top:25px;padding-top:20px;border-top:1px solid var(--line)}
.reduction b{display:block;font-family:'Gloock',serif;font-size:78px;line-height:.95;font-weight:400;color:var(--orange)}
.reduction span{display:block;margin-top:10px;font-family:'Noto Serif TC','Songti TC',serif;font-size:27px;font-weight:900;color:var(--ink)}
.basis{margin-top:24px;font-size:24px;font-weight:800;color:var(--gloss)}
.card-05 .h1{font-size:54px}
.card-05 .lead{top:190px;font-size:25px}
.card-05 .visual-zone{top:306px;height:370px}
.card-05 .pull{bottom:28px;font-size:27px}
.card-06 .h1{font-size:54px}
.card-06 .lead{top:200px;font-size:25px}
.card-06 .visual-zone{top:305px;height:355px}
.card-06 .pull{bottom:0;font-size:25px}
.valuation-compare{height:100%;display:grid;grid-template-columns:1fr 1px 1fr;gap:26px;align-items:stretch;border-top:4px solid var(--orange);padding-top:18px}
.valuation-divider{background:var(--line)}
.valuation-side{padding:14px 18px}
.valuation-side h3{font-family:'Noto Serif TC','Songti TC',serif;font-size:31px;font-weight:900;color:var(--ink)}
.valuation-basis{font-family:'PlexMono',monospace;font-size:24px;color:var(--micro);margin:8px 0 18px;white-space:nowrap}
.valuation-threshold{padding-bottom:16px;border-bottom:1px solid var(--line)}
.valuation-threshold b{display:block;font-family:'Gloock',serif;font-size:58px;line-height:1;color:var(--orange)}
.valuation-threshold span{display:block;font-size:24px;font-weight:900;color:var(--ink);margin-top:8px}
.valuation-side p{font-size:24px;font-weight:700;line-height:1.42;color:var(--gloss);padding-top:16px}
.next-checks{height:100%;display:grid;grid-template-columns:1fr 1fr;gap:24px;border-top:4px solid var(--orange);padding-top:18px}
.next-company{border:1px solid #6F665B;padding:18px 22px}
.next-company h3{font-family:'Noto Serif TC','Songti TC',serif;font-size:31px;font-weight:900;color:var(--cream);padding-bottom:13px;border-bottom:1px solid #6F665B}
.next-row{padding:15px 0;border-bottom:1px solid #6F665B}
.next-row:last-child{border-bottom:0}
.next-row b{display:block;font-family:'PlexMonoB',monospace;font-size:24px;color:var(--orange);margin-bottom:7px}
.next-row span{display:block;font-size:24px;font-weight:800;line-height:1.4;color:#D8CDBA}
`

const html = documentHtml({
  title: '韭菜之聲 EP45｜AI 伺服器供電與 TLVR',
  cards,
  extraCss,
}).replace(/[ \t]+$/gm, '')

writeFileSync(OUTPUT, html)

console.log(`GENERATED ${OUTPUT}`)
console.log(`ASSERT TI example ${example.output_capacitance_before_mf}mF -> ${example.output_capacitance_after_mf}mF | ${reduction.toFixed(1)}% reduction`)
