// R69 敘事版式：把「三個關鍵字 chip ＋ 大片留白」換成可以照著講的因果鏈。
//
// 為什麼要有這支檔：R68 現場回報的缺陷是**關鍵字與證據被拆開**——.story-keys 把
// 三個詞排成一列孤立的框，數字留在 note 裡或根本沒上頁，講者看著頁面說不出因果，
// 聽眾看到的是三個名詞加半頁空白。R69 的作法是讓關鍵字**長在節點上**：每一節點
// 自帶「這一步是什麼（sc-key）」與「憑什麼（sc-val）」，鏈末是結論。
//
// 兩條紀律，違反其中任何一條就是退回 R68 的樣子：
//  1. **磚紅只給一到兩個節點**。.out 是結論、.watch 是風險或反作用；其餘一律墨色
//     描邊。五個節點都紅 = 沒有重點。
//  2. **數字不准離開它的節點**。sc-val 就是那一步的證據；把數字搬到 note 會讓
//     講者又要在兩個地方之間跳。
//
// 所有選擇器都掛 body.deck（投影）或 body:not(.deck) .reading-diagram（閱讀頁），
// 與 deck-design.mjs 的 assertDeckScoped 同一個約定：這支檔不能洩到私人備課頁的
// 一般段落。
const CHAIN = `
 /* 佔滿版面是設計要求，不是美觀偏好：R68 的缺陷就是「一個小元件 ＋ 半頁空白」。
    slide-copy 的 62ch 上限會把鏈卡在左半邊，所以這兩個版式各自解除。 */
 /* height:100% 在 auto-height 的 grid row 上解不出定值，量到的是內容高度——    版面照樣留 330px 空白，而 overflow 斷言兩側都是 0，完全看不出來。    改成整條 flex 鏈：slide-body 也要變成 flex container，flex:1 才有東西可分。 */
 /* :not(.has-figure) 是必要的，不是保險：lay-spec 的雙欄靠 .slide-body 的 grid，    這裡一旦無條件改成 flex column，圖就被擠到文字下面、左半頁整片空白。    有插圖的頁不需要這條——它的高度由 grid row 給。 */
 .slide-body:not(.has-figure):has(.story-chain),.slide-body:not(.has-figure):has(.funnel-rail){display:flex;flex-direction:column;min-height:0}
 .slide-copy:has(.story-chain),.slide-copy:has(.funnel-rail){max-width:none;columns:auto;display:flex;flex-direction:column;flex:1 1 auto;min-height:0}
 /* 直式階梯，不用橫排換行：六個節點橫排必然折行，折行處會留下一個指向頁緣的箭頭。
    直式同時把高度用掉，從八公尺外也是由上往下讀。 */
 .story-chain{flex:1 1 auto;display:flex;flex-direction:column;justify-content:space-evenly;gap:0;margin:2px 0 10px;padding:0;border:0}
 .story-chain .sc-node{display:grid;grid-template-columns:minmax(0,13.5em) minmax(0,1fr);align-items:baseline;gap:0 clamp(14px,1.6vw,30px);padding:clamp(7px,1.1vh,13px) 0 clamp(7px,1.1vh,13px) clamp(14px,1.4vw,24px);border:0;border-left:2px solid rgba(25,23,18,.3);border-bottom:1px solid var(--rule-soft);border-radius:0}
 .story-chain .sc-key{font-size:clamp(15px,1.15vw,20px);font-weight:500;line-height:1.3;color:var(--muted);opacity:1}
 .story-chain .sc-val{font-size:clamp(21px,1.85vw,32px);line-height:1.2;font-variant-numeric:tabular-nums}
 /* 結論：實心墨塊，一頁最多一個。 */
 .story-chain .sc-node.out{background:var(--ink);border-left-color:var(--ink);border-bottom-color:transparent;color:var(--paper);padding-right:clamp(14px,1.4vw,24px)}
 .story-chain .sc-node.out .sc-key{color:rgba(244,238,225,.75)}
 /* 反作用／風險：磚紅。它不是更重要，是方向相反。 */
 .story-chain .sc-node.watch{border-left-color:var(--brick);border-left-style:dashed;color:var(--brick)}
 .story-chain .sc-node.watch .sc-key{color:var(--brick);opacity:.8}
 /* 箭頭在直式階梯裡由左側導軌代表，留著會變成一排孤立符號。 */
 .story-chain .sc-op{display:none}
 /* 兩兩對照：橫向等寬，這裡才需要並排。 */
 .story-chain.compare{flex-direction:row;flex-wrap:wrap;gap:clamp(14px,1.6vw,26px);justify-content:stretch;align-items:stretch}
 .story-chain.compare .sc-node{flex:1 1 300px;grid-template-columns:minmax(0,1fr);align-content:center;border:1px solid var(--brick);border-radius:2px;padding:clamp(14px,2vh,26px) clamp(16px,1.6vw,26px)}
 .story-chain.compare .sc-key{font-size:clamp(18px,1.4vw,25px);color:var(--ink)}
 .story-chain.compare .sc-val{font-size:clamp(19px,1.5vw,26px);color:var(--brick)}
 /* 推理句是講者的台詞，不是註腳，所以比 note 大。 */
 .sc-foot{flex:0 0 auto;font-size:clamp(17px,1.35vw,23px);line-height:1.55;margin:0 0 8px;max-width:min(1250px,66ch)}
 .sc-foot b{color:var(--brick);font-weight:650}
 .slide-copy:has(.story-chain) .note,.slide-copy:has(.funnel-rail) .note{flex:0 0 auto;margin-top:auto}
`;
// 漏斗：寬度由 --w 決定，--w 就是主稿寫的相對量。CSS 不得自己編寬度——寬度是資料。
// 1,975 -> 60/34 -> 20 -> 100分 -> 3家，磚紅只給最後一層（轉換層）。
const FUNNEL = `
 /* 寬度是資料：--w 由主稿寫，CSS 不得自己編。1,975 -> 60/34 -> 20 -> 100分 -> 3家。
    磚紅（這裡是實心墨）只給最後的轉換層，中間層一律描邊。 */
 .funnel-rail{flex:1 1 auto;display:flex;flex-direction:column;justify-content:space-evenly;gap:clamp(5px,.9vh,10px);margin:2px 0 10px}
 /* 原本用整列寬度編碼數量，但 min-width 的下限把 38%/24%/14% 三列全部撐成同寬——    漏斗看起來在收斂，實際四列一樣寬，正是 type-pyramid 明令禁止的 dishonest widths。    改成：列一律滿版（文字才讀得完），比例改由列底那條尺表示，寬度仍等於主稿的 --w。 */
 .funnel-rail .fn-row{position:relative;display:grid;grid-template-columns:minmax(0,auto) minmax(0,1fr);align-items:baseline;gap:2px clamp(12px,1.4vw,24px);width:100%;padding:clamp(8px,1.2vh,15px) clamp(14px,1.4vw,22px) clamp(22px,3vh,30px);border:1px solid rgba(25,23,18,.5);border-radius:2px}
 .funnel-rail .fn-row::after{display:none}
 .funnel-rail .fn-row.out::after{background:var(--brick)}
 .funnel-rail .fn-num{font-size:clamp(22px,1.9vw,33px);line-height:1.15;font-variant-numeric:tabular-nums;white-space:nowrap}
 .funnel-rail .fn-name{font-size:clamp(17px,1.3vw,23px);line-height:1.3}
 /* 說明自己占一整列，不要擠進第三欄——擠進去會在 --w 較小的列逐字斷行。 */
 .funnel-rail .fn-note{grid-column:1/-1;font-size:clamp(14px,1.05vw,19px);line-height:1.45;color:var(--muted)}
 .funnel-rail .fn-row.out{background:var(--ink);border-color:var(--ink);color:var(--paper)}
 .funnel-rail .fn-row.out .fn-note{color:rgba(244,238,225,.82)}
 /* 被淘汰的例子另立一塊：它講的是「為什麼有人掉出去」，不是漏斗的一層。 */
 .fn-cut{flex:0 0 auto;border-left:3px solid var(--brick);padding-left:.75em;margin:0 0 8px;font-size:clamp(16px,1.3vw,22px);line-height:1.55;max-width:min(1250px,66ch)}
 .fn-cut b{color:var(--brick)}
`;
// 短幀（1280x720 / 1024x768）：先收間距，再收字級，地板守在 14px。
// 有插圖的頁（lay-spec / lay-brief）鏈只分到一半寬、而且圖片自己有高度下限，
// 所以同一組字級在單欄合身、在雙欄會溢出 13–133px。單欄預覽看不到這件事——
// 版式沒對就等於在驗一個不存在的頁面。這一段是雙欄專用的收縮。
const WITHFIG = `
 /* lay-spec 預設把 slide-copy 垂直置中（一段短文字時是對的）。階梯是滿欄的，    置中會在上下各留 200px，而且與插圖的上緣對不齊。 */
 .slide-body.has-figure .slide-copy:has(.story-chain){align-self:stretch}
 /* 欄高撐滿後 space-evenly 會把五列拉開到 95px 間距，讀起來變成五個獨立條目而不是    一條鏈。鏈要保持緊湊並與插圖上緣對齊，多出來的高度留在下方讓圖說去平衡。 */
 .slide-body.has-figure .story-chain{margin-bottom:6px;flex:0 0 auto;justify-content:flex-start}
 .slide-body.has-figure .story-chain .sc-node{grid-template-columns:minmax(0,7.5em) minmax(0,1fr);gap:0 clamp(8px,.9vw,14px);padding:clamp(3px,.5vh,6px) 0 clamp(3px,.5vh,6px) clamp(9px,.9vw,14px)}
 .slide-body.has-figure .story-chain .sc-key{font-size:clamp(14px,1.05vw,18px)}
 .slide-body.has-figure .story-chain .sc-val{font-size:clamp(18px,1.4vw,25px)}
 .slide-body.has-figure .story-chain .sc-node.out{padding-right:clamp(9px,.9vw,14px)}
 .slide-body.has-figure .sc-foot{font-size:clamp(15px,1.2vw,20px);line-height:1.5;margin-bottom:4px}
 .slide-body.has-figure .note{font-size:clamp(12px,.95vw,15px)}
`;
const SHORT = `
 .story-chain .sc-val{font-size:clamp(19px,1.6vw,27px)}
 .story-chain .sc-node{padding-top:clamp(5px,.9vh,10px);padding-bottom:clamp(5px,.9vh,10px)}
 .sc-foot{font-size:clamp(16px,1.25vw,21px);margin-bottom:6px}
 .funnel-rail .fn-num{font-size:clamp(20px,1.7vw,29px)}
 .funnel-rail .fn-row{padding:clamp(6px,1vh,11px) clamp(12px,1.2vw,18px)}
 .fn-cut{font-size:clamp(15px,1.2vw,20px)}
`;
// 手機：鏈改成直式，箭頭轉向；等寬節點在 375px 放不下自己的數字，所以不再並排。
const NARROW = `
 .slide-copy:has(.story-chain),.slide-copy:has(.funnel-rail){display:block;height:auto}
 .story-chain{display:block}
 .story-chain .sc-node{grid-template-columns:minmax(0,1fr);gap:2px;padding-left:12px}
 .story-chain .sc-val{font-size:19px}
 .story-chain.compare .sc-node{flex:1 1 auto}
 .funnel-rail{display:block}
 .funnel-rail .fn-row{width:100%;min-width:0;margin-bottom:6px;grid-template-columns:minmax(0,1fr)}
 .funnel-rail .fn-num,.funnel-rail .fn-name{white-space:normal}
`;
// 逗號清單裡的**每一個**選擇器都要加前綴。只加第一個的話，`a,b{}` 會留下一個裸的
// `b`，它既洩到別的頁面，特異性又輸給 body.deck 的既有規則——實測 lay-note 的
// max-width 因此蓋掉漏斗頁的 max-width:none，版面只用了一半寬。
const scope = (prefix, css) =>
  css.replace(/^([^\n{}]+)\{/gm, (line, sels) =>
    sels.split(',').map((sel) => `${prefix} ${sel.trim()}`).join(',') + '{');

const DECK = 'body.deck';
const READ = 'body:not(.deck) .reading-diagram';

export const EDITORIAL_R69_CSS = [
  scope(DECK, CHAIN), scope(DECK, FUNNEL), scope(DECK, WITHFIG),
  `@media(min-width:601px) and (max-height:820px){${scope(DECK, SHORT)}}`,
  `@media(max-width:650px){${scope(DECK, NARROW)}}`,
  scope(READ, CHAIN), scope(READ, FUNNEL), scope(READ, WITHFIG),
  `@media(max-width:650px){${scope(READ, NARROW)}}`,
].join('\n');

export const R69_CLASSES = ['story-chain', 'sc-node', 'sc-key', 'sc-val', 'sc-op',
  'sc-foot', 'funnel-rail', 'fn-row', 'fn-num', 'fn-name', 'fn-note', 'fn-cut'];
