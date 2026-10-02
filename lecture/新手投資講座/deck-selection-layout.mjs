export const INDUSTRY_ROLES_CSS=`body.deck .industry-roles{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 24px;margin:10px 0;border-top:1px solid var(--ink)}
body.deck .industry-roles .role-item{display:block;padding:8px 0;border-bottom:1px solid var(--line);font-size:clamp(18px,1.4vw,25px);font-weight:500}
`;

// A deliberately composed page: coverage counts are different populations,
// not a quantitative funnel. The two classification counts share one stage.
export const SELECTION_CSS=`
body.deck .slide-copy:has(.selection-map){columns:auto;max-width:none}
body.deck .selection-map{width:100%;font-size:clamp(20px,1.55vw,27px);line-height:1.6}
body.deck .coverage-rail{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));border-block:1px solid var(--line);gap:16px;padding:14px 0;margin:0 0 20px}
body.deck .coverage-rail p{margin:0;padding-left:14px;border-left:2px solid var(--ink);font-size:clamp(18px,1.45vw,25px)}
body.deck .coverage-rail p:first-child{border-color:var(--brick)}
body.deck .coverage-rail b,body.deck .coverage-rail span{display:block}
body.deck .coverage-rail span{font-size:clamp(14px,1.03vw,18px);color:var(--muted);margin-top:4px}
body.deck .selection-columns{display:grid;grid-template-columns:minmax(0,.95fr) minmax(0,1.05fr);gap:40px}
body.deck .selection-columns h3{margin:0 0 10px;font-size:1.06em}
body.deck .selection-columns p{margin:0 0 12px}
body.deck .candidate-compare{font-size:clamp(18px,1.4vw,24px);line-height:1.5}
body.deck .candidate-compare th{font-size:.8em;background:transparent;color:var(--muted);font-weight:500;border-bottom:1px solid var(--ink)}
body.deck .candidate-compare th,body.deck .candidate-compare td{padding:8px 6px;white-space:nowrap}
body.deck .candidate-compare td:nth-child(2){font-variant-numeric:tabular-nums}
body.deck .candidate-compare b{color:var(--brick)}
body.deck .selection-map .selection-footnote{font-size:clamp(14px,1.05vw,18px);color:var(--muted);border-top:1px solid var(--line);padding-top:10px;margin:16px 0 0}
@media(max-width:1100px){body.deck .selection-columns{gap:22px}body.deck .coverage-rail{gap:8px}body.deck .coverage-rail p{padding-left:8px}}
@media(max-width:650px){body.deck .coverage-rail{grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}body.deck .selection-columns{grid-template-columns:1fr;gap:12px}body.deck .candidate-compare{font-size:16px}body.deck .candidate-compare th,body.deck .candidate-compare td{white-space:normal}}

/* Role hierarchy, without deleting any valuation conditions. */
body.deck .candidate-compare tbody tr:first-child td{padding-top:10px;padding-bottom:10px;border-bottom:2px solid var(--ink)}
body.deck .candidate-compare tbody tr:first-child td:nth-child(2){font-size:1.3em;font-weight:600}
body.deck .candidate-compare td:nth-child(2){text-align:right;padding-right:20px}
body.deck .candidate-compare td:last-child{white-space:normal;line-height:1.45}
${INDUSTRY_ROLES_CSS}

/* ---- .story-keys ---- 故事版投影的提詞列。
   R62 現場抓到的缺陷：主稿一直在產 <div class="story-keys"><span>…</span>… ，
   但 deck 從來沒有為它寫過樣式，於是四個提詞在投影上黏成一整句
   （「…5.18 倍模型未捨入值…1,372.32 元對 1,415 元 −3.02%價格已經付掉這組假設」）。
   46 頁裡有 31 頁用到它，所以這不是單頁問題。
   分層用「填色輕重」不用色相，跟本 deck 其他圖表同一套：
   第一項是這一頁的主旨（實心墨塊），其餘是佐證（描邊）。 */
body.deck .slide-copy:has(.story-keys){columns:auto;max-width:none}
body.deck .story-keys{display:flex;flex-wrap:wrap;align-items:flex-start;
 gap:clamp(9px,1vw,16px);margin:4px 0 0;padding:0}
body.deck .story-keys span{display:inline-block;
 border:1px solid rgba(25,23,18,.5);border-radius:3px;
 padding:clamp(5px,.45vw,9px) clamp(11px,.95vw,17px);
 font-size:clamp(18px,1.45vw,26px);line-height:1.35;
 font-variant-numeric:tabular-nums}
body.deck .story-keys span:first-child{background:var(--ink);color:var(--paper);
 border-color:var(--ink);font-weight:600}
@media(max-width:650px){
 body.deck .story-keys{flex-direction:column;gap:7px}
 body.deck .story-keys span{display:block;width:100%;font-size:17px;padding:7px 11px}
}

body.deck .slide-copy:has(.backup-brief){columns:auto;max-width:none}
body.deck .backup-brief{display:grid;grid-template-columns:1fr 1fr;gap:24px 36px;margin:8px 0}
body.deck .backup-brief>section{padding-top:12px;border-top:1px solid var(--ink)}
body.deck .backup-brief>section:first-child{grid-column:1/-1;border-top:2px solid var(--brick)}
body.deck .backup-brief>section>strong{display:block;font-size:18px;font-weight:500;color:var(--brick);margin-bottom:10px}
body.deck .backup-brief p{margin:0 0 10px;font-size:clamp(20px,1.7vw,28px);line-height:1.55}
@media(max-width:650px){body.deck .candidate-compare tbody tr:first-child td:nth-child(2){font-size:1.12em}body.deck .candidate-compare td:nth-child(2){padding-right:8px}body.deck .backup-brief{grid-template-columns:1fr;gap:16px}body.deck .backup-brief>section:first-child{grid-column:auto}body.deck .industry-roles{gap:0 14px}}

/* Editorial diagrams follow the explanation: demand sequence and profit ledger.
   Values remain authored in the master; CSS never invents or rewrites data. */
body.deck .demand-sequence{margin-top:8px}
body.deck .selection-map .coverage-heading{font-size:16px;font-weight:500;color:var(--muted);margin:24px 0 8px}
body.deck .selection-map:has(.demand-sequence) .coverage-rail p{font-size:clamp(20px,1.2vw,24px);border-color:var(--ink)}
body.deck .selection-map:has(.demand-sequence) .coverage-rail b{font-size:inherit}
body.deck .selection-map:has(.demand-sequence) .coverage-rail span{font-size:clamp(18px,1vw,20px)}
body.deck .selection-map:has(.demand-sequence) .coverage-rail{margin-bottom:8px;padding-block:10px}
body.deck .demand-origin{display:flex;align-items:baseline;gap:24px;border-bottom:1px solid var(--ink);padding:0 0 16px}
body.deck .demand-origin span{font-size:.88em}
body.deck .demand-bottlenecks{margin:18px 0;display:grid;grid-template-columns:1fr 1.15fr 1.15fr;gap:24px}
body.deck .demand-bottlenecks div{padding:0 0 12px;border-bottom:1px solid var(--line)}
body.deck .demand-bottlenecks .ledger-label{display:block;font-size:1.18em;font-weight:600}
body.deck .demand-bottlenecks .ledger-value{display:block;margin:8px 0 0;font-size:.88em}
body.deck .demand-decision{max-width:43em}
/* ---- 第24頁：每100元營收 → 稅前3.15 → 稅後歸母1.40 -----------------------
   為什麼這裡不是一支標準瀑布（推翻上一輪的建議）：type-waterfall.md 自己的
   誠實條款把它擋掉了，而不是我改變口味。
   (1) 在 0–100 的共用尺上，−1.90 佔 1.9%、−0.45 佔 0.45%；而 skill 明文禁止
       「為了好讀把某一段拉長」（Stretching one bridge "for legibility" moves
       money that doesn't exist），也禁止把值軸截斷來放大（A truncated value
       axis ... inflates every bridge）。兩條出路都被堵死，等於「合法」與
       「看得見」在這組數字上不能並存。
   (2) 更根本的：這條路走到 3.15 之後就換了文法。×76%、×58.6% 是比例，不是帶號
       加項；塞進同一條瀑布就得把它們改寫成主稿沒有授權的減項（−0.76、−0.99）。
       skill 自己說 "Mixing units mid-walk ... the reconciliation is fiction"。
   所以走 skill 給的那條出路："split the walk into two charts"：
     第一段 = 真實比例（94.5 : 5.5），小塊就是該小，不畫成同寬；
     第二段 = 把那 5.50 攤開成整條，並在頁面上明寫放大倍率（約18倍）與
              「金額一毛沒變」，讓換尺是宣告的，不是偷偷的；
     第三段 = 兩次比例改用算式列，不再假裝是長度。
   兩條 bar 的比例寫在 grid-template-columns 的 fr 上，fr 的數字就是主稿的數字；
   check-deck-diagram-scale.mjs 逐一對帳，CSS 單方面改寬度會紅。 */
body.deck .slide-copy:has(.profit-walk){columns:auto;max-width:none;font-size:clamp(20px,1.6vw,28px)}
body.deck .profit-walk{margin:4px 0 8px}
body.deck .profit-walk .walk-head{display:flex;align-items:baseline;gap:.5em;margin:0 0 7px;font-size:.84em;line-height:1.45;color:var(--muted)}
body.deck .profit-walk .walk-no{flex:0 0 auto;width:1.65em;text-align:center;border:1px solid var(--brick);border-radius:999px;color:var(--brick);font-variant-numeric:tabular-nums}
body.deck .walk-bar{display:grid;align-items:end;margin:0}
/* fr 值 = 主稿的金額。94.5 : 5.5 是 100.00 − 94.50 的真實比例。 */
body.deck .walk-overview{grid-template-columns:94.5fr 5.5fr}
/* 第二條的分母是 5.50，不是 100：1.90 + 0.45 + 3.15 = 5.50。 */
body.deck .walk-detail{grid-template-columns:1.9fr 0.45fr 3.15fr}
body.deck .walk-bar .seg{display:flex;flex-direction:column;min-width:0}
body.deck .walk-bar .seg-fill{display:block;height:clamp(30px,4.6vh,48px);border:1px solid var(--ink);background:transparent}
/* 號誌用「填色輕重」不用色相：留下來的是實心，被扣掉的是空心。 */
body.deck .walk-bar .seg-rest .seg-fill,body.deck .walk-bar .seg-pretax .seg-fill{background:var(--ink)}
body.deck .walk-bar .seg+.seg .seg-fill{border-left:0}
/* 5.5% 的欄寬放不下自己的標籤，所以標籤一律掛在下面、允許溢出欄外，
   而不是把那一欄畫寬。第一欄靠左、最後一欄靠右、中間靠中，互不相撞。 */
body.deck .walk-bar .seg-key{display:block;margin-top:7px;white-space:nowrap;overflow:visible;font-size:.82em;line-height:1.3;font-variant-numeric:tabular-nums}
body.deck .walk-bar .seg-key .seg-name{color:var(--muted);margin-right:.45em}
body.deck .walk-bar .seg:first-child .seg-key{text-align:left}
body.deck .walk-bar .seg:last-child .seg-key{text-align:right}
body.deck .walk-detail .seg-nonop .seg-key{text-align:center}
/* 換尺的宣告：上緣對齊 5.5% 那一小條，下緣是整條寬。 */
body.deck .profit-walk .walk-wedge{height:22px;margin:7px 0;background:rgba(168,68,36,.55);clip-path:polygon(94.5% 0,100% 0,100% 100%,0 100%)}
body.deck .profit-walk .walk-last{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:clamp(20px,3vw,56px);align-items:center;border-top:1px solid var(--ink);margin:10px 0 0;padding-top:10px}
body.deck .profit-walk .walk-ratio .walk-head{margin-bottom:7px}
body.deck .profit-walk .ratio-line{margin:0 0 6px;font-size:.92em;line-height:1.4;font-variant-numeric:tabular-nums}
body.deck .profit-walk .ratio-op{color:var(--muted);font-size:.86em;margin:0 .5em}
body.deck .profit-walk .walk-hero{text-align:right}
body.deck .profit-walk .profit-amount{margin:0;font-size:1.05em;line-height:1.05}
body.deck .profit-walk .walk-out{margin:8px 0 0;font-size:.8em;line-height:1.45;color:var(--muted)}
body.deck .profit-amount strong{font-size:clamp(56px,6.2vw,96px);font-weight:400;color:var(--brick)}
body.deck .profit-context{border-top:1px solid var(--ink);padding-top:12px;font-size:.9em;line-height:1.6}
body.deck .profit-assumptions{font-size:clamp(16px,1.1vw,20px);color:var(--muted);line-height:1.6}

/* ---- 第26頁：價格標尺（0–300元，四點同一把尺）---------------------------
   type-bar.md 的 dumbbell 段自己說：三個點以上就不是 dumbbell 而是 dot plot，
   而且值軸「never truncate ... taking min and max as the bounds *is* the
   truncation」。四個值都 > 0，所以 floor = 0、ceil 取過 269 的 300。
   代價是四個點擠在右側三分之一——那正好就是這一頁要講的事：四個價格的差距
   全部來自「用哪一年的 EPS、給幾倍」，公司沒有變。
   172.20 與 183 只差 3.6% 的尺長，會撞在一起；照 skill 的處置（"Do not widen
   the separation ... Keep the true positions"），撞的是標籤就把標籤上下錯開，
   點一律不動。left% = 值 ÷ 300，由 check-deck-diagram-scale.mjs 對帳。 */
body.deck .slide-copy:has(.price-ruler){columns:auto;max-width:none}
body.deck .price-ruler{margin:14px 0 10px;font-size:clamp(20px,1.55vw,26px)}
body.deck .price-ruler .ruler-head{margin:0 0 6px;font-size:.84em;line-height:1.45;color:var(--muted)}
body.deck .ruler-track{position:relative;height:clamp(126px,17vh,166px)}
body.deck .ruler-track::after{content:"";position:absolute;left:0;right:0;top:50%;border-top:1px solid var(--ink)}
body.deck .ruler-track::before{content:"";position:absolute;left:0;right:0;top:calc(50% - 7px);height:14px;border-left:1px solid var(--ink);border-right:1px solid var(--ink)}
body.deck .ruler-mark{position:absolute;top:50%;width:0}
body.deck .mark-low{left:57.4%}
body.deck .mark-real{left:61%}
body.deck .mark-mid{left:71.763%}
body.deck .mark-high{left:89.667%}
/* 實際成交價是實心墨點，假設價是空心；同樣是填色輕重，不是色相。 */
body.deck .ruler-mark .mark-dot{position:absolute;top:-7px;left:-7px;width:14px;height:14px;border-radius:50%;border:1.5px solid var(--brick);background:var(--paper)}
body.deck .mark-real .mark-dot{border-color:var(--ink);background:var(--ink)}
body.deck .ruler-mark .mark-label{position:absolute;left:0;transform:translateX(-50%);white-space:nowrap;text-align:center;line-height:1.3}
body.deck .mark-real .mark-label,body.deck .mark-high .mark-label{bottom:15px}
body.deck .mark-low .mark-label,body.deck .mark-mid .mark-label{top:15px}
body.deck .mark-low .mark-label{transform:translateX(-100%);text-align:right;padding-right:10px}
body.deck .ruler-mark::before{content:"";position:absolute;left:-.5px;height:17px;border-left:1px solid rgba(25,23,18,.42)}
body.deck .mark-low::before,body.deck .mark-mid::before{top:0}
body.deck .mark-real::before,body.deck .mark-high::before{bottom:0}
body.deck .ruler-mark .mark-num{display:block;font-variant-numeric:tabular-nums}
body.deck .mark-real .mark-num{font-weight:600}
body.deck .ruler-mark .mark-why{display:block;margin-top:3px;font-size:.8em;color:var(--muted)}
body.deck .ruler-tick{position:absolute;top:50%;margin-top:12px;font-size:.72em;color:var(--muted);font-variant-numeric:tabular-nums}
body.deck .tick-min{left:0}
body.deck .tick-max{right:0}
body.deck .price-ruler .ruler-note{margin:6px 0 0;font-size:.82em;line-height:1.55;color:var(--muted)}

/* 短幀（1280x720 / 1024x768 / 1440x900 這三個 check-deck-fits 會量的尺寸）。
   實測未加這段時第24頁溢出 63/17/4 px、第26頁溢出 59 px。照 guizang 的修正
   階梯先收間距與圖高，最後才動字級；字級下限守在 19px（deck-fits 的地板是 18）。 */
@media(min-width:601px) and (max-height:820px){
 body.deck .slide-copy:has(.profit-walk){font-size:clamp(19px,1.45vw,26px)}
 body.deck .walk-bar .seg-fill{height:clamp(24px,3.4vh,40px)}
 body.deck .profit-walk .walk-head{margin-bottom:6px;line-height:1.35}
 body.deck .walk-bar .seg-key{margin-top:6px}
 body.deck .profit-walk .walk-wedge{height:19px;margin:5px 0}
 body.deck .profit-walk .walk-last{margin-top:9px;padding-top:9px}
 body.deck .profit-amount strong{font-size:clamp(46px,5vw,86px)}
 body.deck .profit-walk .walk-out{margin-top:5px}
 body.deck .profit-context{padding-top:10px}
 body.deck .slide-copy:has(.price-ruler){font-size:clamp(20px,1.9vw,30px)}
 body.deck .price-ruler{margin:12px 0 10px}
 body.deck .price-ruler .ruler-head{margin-bottom:4px}
 body.deck .ruler-track{height:clamp(120px,16vh,150px)}
}

/* 手機：投影尺寸以外的備援。等比長條在 375px 上放不下自己的標籤，與其畫成
   假比例，不如明白地換成清單——數字一個都不少，只是不再用長度編碼。 */
@media(max-width:650px){body.deck .demand-origin{display:block}body.deck .demand-origin span{display:block;margin-top:8px}body.deck .demand-bottlenecks{grid-template-columns:1fr;gap:8px}
 body.deck .walk-bar{display:block;border-left:2px solid var(--ink);padding-left:12px}
 body.deck .walk-bar .seg{display:block;padding:6px 0;border-bottom:1px solid var(--line)}
 body.deck .walk-bar .seg-fill{display:none}
 body.deck .walk-bar .seg-key{display:flex;justify-content:space-between;gap:12px;margin:0}
 body.deck .walk-bar .seg:first-child .seg-key,body.deck .walk-bar .seg:last-child .seg-key,body.deck .walk-detail .seg-nonop .seg-key{text-align:left}
 body.deck .profit-walk .walk-wedge{display:none}
 body.deck .profit-walk .walk-last{grid-template-columns:minmax(0,1fr);gap:10px}
 body.deck .profit-walk .walk-hero{text-align:left}
 body.deck .ruler-track{height:auto}
 body.deck .ruler-track::after,body.deck .ruler-track::before{display:none}
 body.deck .ruler-mark{position:static;width:auto;display:flex;align-items:baseline;gap:12px;padding:8px 0;border-bottom:1px solid var(--line)}
 body.deck .ruler-mark .mark-dot{position:static;flex:0 0 auto;align-self:center}
 body.deck .ruler-mark .mark-label{position:static;transform:none;text-align:left;display:flex;flex-wrap:wrap;gap:4px 12px}
 body.deck .ruler-mark .mark-why{margin-top:0}
 body.deck .ruler-tick,body.deck .walk-zoomnote,body.deck .ruler-scalenote{display:none}
 body.deck .ruler-mark::before{display:none}}

/* ---- .quarter-sum ---- 第五步「一季接成四季」的三段加總。
   R64e 獨立複核抓到的缺陷：舊版把 Q3 → Q4 → 2027H1 ＝ 659.83 串在同一條 .flow 上，
   運算符是「→」，但 659.83 是三段「相加」，H1 自己只有 327.68。讀者照圖唸會唸成
   一路相承或相乘。所以版面必須分兩層（5a 先估三段 / 5b 三段加總再除股數），
   加號要跟數字一樣顯眼，而不是一個連接箭頭。
   數字一律住在 .qs-num，check-deck-diagram-scale.mjs 的 Q 段直接讀它對帳：
   三段相加要等於 .qs-sum，.qs-sum ÷ .qs-shares 要等於 .qs-eps，
   .qs-terms 裡的運算符必須全是「＋」。把＋改成→、刪掉一段、或把 659.83 改成 600，
   都會在那裡 FAIL——這一格的正確性不能只靠「class 還在」。 */
body.deck .slide-copy:has(.quarter-sum){columns:auto;max-width:none}
body.deck .quarter-sum{margin:0 0 10px}
body.deck .quarter-sum .qs-head{display:flex;align-items:center;gap:8px;margin:0 0 6px;font-size:clamp(16px,1.1vw,19px);color:var(--muted)}
body.deck .quarter-sum .qs-no{display:inline-flex;align-items:center;justify-content:center;width:1.7em;height:1.7em;flex:0 0 auto;border:1px solid var(--brick);border-radius:50%;color:var(--brick);font-size:.85em}
body.deck .quarter-sum .qs-terms,body.deck .quarter-sum .qs-total{display:flex;flex-wrap:wrap;gap:10px 12px}
body.deck .quarter-sum .qs-terms{align-items:stretch;margin:0 0 12px;padding-bottom:10px;border-bottom:1px solid rgba(25,23,18,.22)}
body.deck .quarter-sum .qs-total{align-items:center;margin:0 0 8px}
body.deck .quarter-sum .qs-term{display:flex;flex-direction:column;justify-content:center;gap:1px;padding:7px 11px;border:1px solid rgba(25,23,18,.55);border-radius:2px;color:var(--ink)}
body.deck .quarter-sum .qs-term.watch{border-color:var(--brick);border-style:dashed;color:var(--brick)}
body.deck .quarter-sum .qs-term.out{background:var(--ink);border-color:var(--ink);color:var(--paper)}
body.deck .quarter-sum .qs-label{font-size:clamp(15px,1.05vw,18px);opacity:.85}
body.deck .quarter-sum .qs-num{font-size:clamp(23px,1.9vw,32px);line-height:1.05;font-variant-numeric:tabular-nums}
body.deck .quarter-sum .qs-unit{font-size:clamp(14px,1vw,17px);opacity:.8}
body.deck .quarter-sum .qs-why{margin-top:3px;font-size:clamp(14px,1vw,17px);line-height:1.4;opacity:.9}
body.deck .quarter-sum .qs-op{align-self:center;color:var(--brick);font-size:clamp(21px,1.7vw,29px);font-weight:600;line-height:1}
body.deck .ruler-roundnote{display:block;margin-top:5px}
@media(max-width:650px){
 body.deck .quarter-sum .qs-terms,body.deck .quarter-sum .qs-total{flex-direction:column;align-items:stretch;gap:7px}
 body.deck .quarter-sum .qs-op{align-self:flex-start}
 body.deck .quarter-sum .qs-num{font-size:26px}}
`;
