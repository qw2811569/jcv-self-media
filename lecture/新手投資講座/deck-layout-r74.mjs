// R74 版面：三頁「大框空白」改成高資訊密度圖解。
//
// 使用者的偏好高於 skill 的留白建議：他指名喜歡第 45／46 頁（quarter-sum 三段相加、
// price-ruler 價格尺）——那兩頁的共同點是每一格都是一個可以唸出來的數字，
// 而不是三個名詞加半頁紙。本檔照同一個密度標準做另外三頁。
//
// 色彩與字型沿用既有 deck token（--paper 米白／--ink 墨黑／--brick 陶土紅），不新增顏色。
// 所有選擇器掛 body.deck 或 body:not(.deck) .reading-diagram，與 deck-editorial-r69.mjs 同約定。

// ---- 1. .price-compare：兩家並排的「生意 → 數字 → 模型價 vs 買價」---------------
// 為什麼是並排而不是上下：這一頁的論點是「兩家生意都在變好，但價格不同」，
// 比較的軸是公司，所以公司要並排、同一列的意義要對齊。
const COMPARE = `
 .slide-copy:has(.price-compare){max-width:none;columns:auto}
 .price-compare{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 clamp(20px,2.4vw,44px);margin:2px 0 10px}
 .price-compare>.pc-col{display:flex;flex-direction:column;min-width:0;border-top:2px solid var(--ink);padding-top:9px}
 .price-compare .pc-name{font-size:clamp(20px,1.7vw,29px);font-weight:650;line-height:1.2;margin:0 0 2px}
 .price-compare .pc-name small{font-size:.62em;font-weight:400;color:var(--muted);margin-left:.4em}
 .price-compare .pc-biz{font-size:clamp(15px,1.15vw,19px);line-height:1.45;color:var(--muted);margin:0 0 9px}
 /* 已實現的數字與模型的數字要分開：實績用墨色，模型用陶土紅。 */
 .price-compare .pc-row{display:grid;grid-template-columns:minmax(0,7.2em) minmax(0,1fr);align-items:baseline;gap:0 clamp(8px,.9vw,14px);padding:clamp(6px,1.1vh,12px) 0;border-bottom:1px solid var(--rule-soft)}
 .price-compare .pc-k{font-size:clamp(14px,1.02vw,17px);color:var(--muted);line-height:1.3}
 .price-compare .pc-v{font-size:clamp(17px,1.35vw,23px);line-height:1.25;font-variant-numeric:tabular-nums}
 .price-compare .pc-row.model .pc-v{color:var(--brick);font-weight:600}
 /* ⚠ 兩條「模型價 vs 買價」的長度條在實測截圖裡失敗了兩次，已移除：
    台燿的模型價 1,372.32 與買價 1,370 相差 0.17%，畫成長度是看不出來的；
    中砂的買價是模型價的 166.5%，條會衝出軌道，標籤還跟基準線標籤疊在一起。
    絕對價格跨公司本來就不可比，硬畫只是佔版面。
    改成下方一條共用的空間百分比軸——空間% 才是跨公司可比的量。 */
 .price-compare .pc-gap{font-size:clamp(18px,1.5vw,26px);font-weight:650;font-variant-numeric:tabular-nums;margin:4px 0 0}
 .price-compare .pc-gap.neg{color:var(--brick)}
 .price-compare .pc-note{font-size:clamp(13px,.98vw,16px);line-height:1.45;color:var(--muted);margin:5px 0 0}
`;

// ---- 2. .demand-stack：需求從生活走到台灣供應環節的四層 ------------------------
// 分層而不是單一條鏈，因為中間那一層是同時存在的三個瓶頸，不是先後順序；
// 畫成一條鏈會暗示它們有次序。
const STACK = `
 .slide-copy:has(.demand-stack){max-width:none;columns:auto}
 .slide-body.has-figure .slide-copy:has(.demand-stack){align-self:stretch}
 .slide-copy:has(.demand-stack){display:flex;flex-direction:column}
 .demand-stack{display:flex;flex-direction:column;justify-content:flex-start;gap:clamp(8px,1.4vh,16px);margin:2px 0 8px}
 .demand-stack .ds-band{display:grid;grid-template-columns:minmax(0,8.4em) minmax(0,1fr);align-items:center;gap:0 clamp(10px,1.2vw,20px);border-left:3px solid var(--ink);padding:clamp(8px,1.5vh,18px) 0 clamp(8px,1.5vh,18px) clamp(10px,1.1vw,16px)}
 .demand-stack .ds-band.bottleneck{border-left-color:var(--brick)}
 .demand-stack .ds-label{font-size:clamp(14px,1.05vw,18px);color:var(--muted);line-height:1.3}
 .demand-stack .ds-band.bottleneck .ds-label{color:var(--brick)}
 .demand-stack .ds-items{display:flex;flex-wrap:wrap;gap:6px clamp(7px,.7vw,11px);min-width:0}
 .demand-stack .ds-item{display:flex;flex-direction:column;gap:1px;min-width:0;padding:5px clamp(9px,.8vw,13px);border:1px solid rgba(25,23,18,.42);border-radius:2px}
 .demand-stack .ds-band.bottleneck .ds-item{border-color:var(--brick);border-style:dashed}
 .demand-stack .ds-t{font-size:clamp(16px,1.15vw,20px);line-height:1.25}
 .demand-stack .ds-s{font-size:clamp(13px,.95vw,16px);line-height:1.35;color:var(--muted)}
 .demand-stack .ds-band.taiwan .ds-item{background:var(--ink);border-color:var(--ink)}
 .demand-stack .ds-band.taiwan .ds-t{color:var(--paper)}
 .demand-stack .ds-band.taiwan .ds-s{color:rgba(244,238,225,.78)}
`;

// ---- 3. .watch-rhythm：月營收 / 季報兩層監測節奏 -------------------------------
// 兩層的差別是頻率與能回答的問題，所以左欄固定放頻率，右欄放「能看到什麼」。
const RHYTHM = `
 .slide-copy:has(.watch-rhythm){max-width:none;columns:auto}
 .watch-rhythm{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:clamp(10px,1.2vw,20px);margin:2px 0 clamp(14px,2.2vh,24px)}
 .watch-rhythm .wr-card{display:flex;flex-direction:column;border-top:2px solid var(--ink);padding-top:8px}
 .watch-rhythm .wr-when{font-size:clamp(17px,1.35vw,23px);font-weight:650;line-height:1.2}
 .watch-rhythm .wr-when em{font-style:normal;color:var(--brick);font-variant-numeric:tabular-nums}
 .watch-rhythm .wr-ask{font-size:clamp(14px,1.08vw,18px);line-height:1.45;color:var(--muted);margin:3px 0 0}
 .watch-rhythm .wr-can{font-size:clamp(15px,1.15vw,19px);line-height:1.45;margin:6px 0 0}
 .watch-rhythm .wr-can b{color:var(--brick)}
 /* 表格：保留原五列，但把「為什麼影響合理價」壓成可掃讀的一行。 */
 .slide-copy:has(.watch-table) table.watch-table{width:100%;border-collapse:collapse;font-size:clamp(14px,1.08vw,18px);line-height:1.4;font-variant-numeric:tabular-nums}
 /* 既有 deck CSS 有一條 .slide-copy tr 第二欄靠右對齊的規則，會把這張表的第二欄
    拉成右對齊、看起來像數字欄。這裡明確蓋掉。表頭也要跟 td 一樣不折行。
    （註解裡不放反引號——這個檔是 JS template literal，反引號會把字串切斷。） */
 .watch-table tr>*:nth-child(2){text-align:left;padding-right:clamp(10px,1.2vw,22px)}
 .watch-table th:first-child{white-space:nowrap;width:1%}
 .watch-table th{font-size:.88em;font-weight:600;letter-spacing:.06em;color:var(--muted);border-bottom:1px solid var(--rule);text-align:left;padding:6px 10px 8px 0}
 .watch-table td{border-bottom:1px solid var(--rule-soft);padding:clamp(9px,1.5vh,16px) 10px clamp(9px,1.5vh,16px) 0;vertical-align:baseline}
 .watch-table td:first-child{white-space:nowrap;font-weight:600;width:1%}
 .watch-table td:last-child{color:var(--muted)}
 .wr-flow{display:flex;flex-wrap:wrap;align-items:center;gap:8px clamp(7px,.8vw,12px);margin:clamp(12px,2vh,22px) 0 0;padding-top:clamp(10px,1.6vh,18px);border-top:1px solid var(--rule)}
 .wr-flow span{font-size:clamp(15px,1.2vw,20px);line-height:1.3;padding:6px 12px;border:1px solid rgba(25,23,18,.5);border-radius:2px}
 .wr-flow span.out{background:var(--ink);color:var(--paper);border-color:var(--ink)}
 .wr-flow i{font-style:normal;color:var(--brick);font-weight:600}
`;

const WIDE = `
 .watch-table td{padding-top:9px;padding-bottom:9px}
 .watch-rhythm .wr-card{padding-top:11px}
 .price-compare .pc-row{padding:7px 0}
`;

// ---- .gap-axis：兩家、兩個日期，畫在同一條「空間%」軸上 -------------------------
// 為什麼用空間%而不是價格：價格的量級差 2.5 倍（1,372 vs 538），放同一條軸沒有意義；
// 空間% 是無量綱的，才可以跨公司直接比。箭頭方向就是兩天之間的移動方向。
const GAPAXIS = `
 .gap-axis{margin:10px 0 6px}
 .gap-axis .ga-head{font-size:clamp(14px,1.05vw,18px);color:var(--muted);margin:0 0 7px}
 .slide-copy:has(.gap-axis){max-width:none;columns:auto}
 .gap-axis .ga-track{position:relative;height:clamp(104px,14vh,150px);border-bottom:1px solid var(--ink)}
 .gap-axis .ga-zero{position:absolute;top:0;bottom:0;border-left:1px solid rgba(25,23,18,.45)}
 .gap-axis .ga-zero span{position:absolute;bottom:2px;left:5px;font-size:clamp(12px,.9vw,15px);color:var(--muted)}
 .gap-axis .ga-move{position:absolute;height:2px;background:rgba(25,23,18,.28)}
 .gap-axis .ga-mark{position:absolute;width:0}
 .gap-axis .ga-dot{position:absolute;left:-6px;width:12px;height:12px;border-radius:50%;border:2px solid var(--ink);background:var(--paper)}
 .gap-axis .ga-mark.now .ga-dot{background:var(--ink)}
 .gap-axis .ga-mark.bad .ga-dot{border-color:var(--brick)}
 .gap-axis .ga-mark.bad.now .ga-dot{background:var(--brick)}
 /* 標籤的垂直位置由每個點自己帶 style 指定：台燿兩個日期在軸上只差 6.4%，
    標籤比那個間距寬，不錯開就會疊在一起（第一版實測如此）。 */
 .gap-axis .ga-lab{position:absolute;left:0;transform:translateX(-50%);white-space:nowrap;text-align:center;
   font-size:clamp(13px,.98vw,17px);line-height:1.3;font-variant-numeric:tabular-nums}
 .gap-axis .ga-mark.bad .ga-lab{color:var(--brick)}
 .gap-axis .ga-foot{display:flex;justify-content:space-between;font-size:clamp(12px,.9vw,15px);color:var(--muted);margin:4px 0 0;font-variant-numeric:tabular-nums}
`;
const SHORT = `
 .price-compare .pc-row{padding:4px 0}
 .demand-stack{gap:clamp(5px,.8vh,9px)}
 .demand-stack .ds-band{padding-top:clamp(4px,.7vh,8px);padding-bottom:clamp(4px,.7vh,8px)}
 .watch-table td{padding-top:5px;padding-bottom:5px}
`;
const NARROW = `
 .price-compare{grid-template-columns:minmax(0,1fr);gap:16px}
 .demand-stack .ds-band{grid-template-columns:minmax(0,1fr);gap:4px}
 .watch-rhythm{grid-template-columns:minmax(0,1fr)}
 .watch-table td:first-child{white-space:normal}
`;

const scope = (prefix, css) =>
  css.replace(/^([^\n{}]+)\{/gm, (_, sels) =>
    sels.split(',').map((s) => `${prefix} ${s.trim()}`).join(',') + '{');

const DECK = 'body.deck';
const READ = 'body:not(.deck) .reading-diagram';

export const LAYOUT_R74_CSS = [
  scope(DECK, COMPARE), scope(DECK, GAPAXIS), scope(DECK, STACK), scope(DECK, RHYTHM),
  `@media(min-height:900px){${scope(DECK, WIDE)}}`,
  `@media(min-width:601px) and (max-height:820px){${scope(DECK, SHORT)}}`,
  `@media(max-width:650px){${scope(DECK, NARROW)}}`,
  scope(READ, COMPARE), scope(READ, GAPAXIS), scope(READ, STACK), scope(READ, RHYTHM),
  `@media(max-width:650px){${scope(READ, NARROW)}}`,
].join('\n');

export const R74_CLASSES = ['price-compare', 'pc-col', 'pc-name', 'pc-biz', 'pc-row', 'pc-k', 'pc-v',
  'pc-gap', 'pc-note', 'gap-axis', 'ga-track', 'ga-zero', 'ga-mark', 'ga-move', 'ga-dot', 'ga-lab',
  'demand-stack', 'ds-band', 'ds-label', 'ds-items', 'ds-item', 'ds-t', 'ds-s',
  'watch-rhythm', 'wr-card', 'wr-when', 'wr-ask', 'wr-can', 'watch-table', 'wr-flow'];

export const R74_POSITION_CSS = `body.deck .r74-pos-0,body:not(.deck) .reading-diagram .r74-pos-0{left:90.0%}body.deck .r74-pos-1,body:not(.deck) .reading-diagram .r74-pos-1{left:83.96%;width:6.38000000000001%;top:18%}body.deck .r74-pos-2,body:not(.deck) .reading-diagram .r74-pos-2{left:83.96%;top:18%}body.deck .r74-pos-3,body:not(.deck) .reading-diagram .r74-pos-3{top:-36px}body.deck .r74-pos-4,body:not(.deck) .reading-diagram .r74-pos-4{left:90.34%;top:18%}body.deck .r74-pos-5,body:not(.deck) .reading-diagram .r74-pos-5{top:14px}body.deck .r74-pos-6,body:not(.deck) .reading-diagram .r74-pos-6{left:10.1%;width:25.119999999999997%;top:62%}body.deck .r74-pos-7,body:not(.deck) .reading-diagram .r74-pos-7{left:35.22%;top:62%}body.deck .r74-pos-8,body:not(.deck) .reading-diagram .r74-pos-8{top:-36px}body.deck .r74-pos-9,body:not(.deck) .reading-diagram .r74-pos-9{left:10.1%;top:62%}body.deck .r74-pos-10,body:not(.deck) .reading-diagram .r74-pos-10{top:-36px}`;
