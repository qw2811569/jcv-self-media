// R69 valuation-step deck treatment. Import VALUATION_R69_CSS in the deck shell.
export const VALUATION_R69_CSS = String.raw`
body.deck .slide-copy:has(.profit-walk),body.deck .slide-copy:has(.flow),body.deck .slide-copy:has(.quarter-sum),body.deck .slide-copy:has(.price-ruler){max-width:none;display:flex;flex-direction:column;justify-content:flex-start;gap:clamp(8px,1.1vh,16px)}
body.deck .slide-copy:has(.profit-walk)>.story-keys,body.deck .slide-copy:has(.flow)>.story-keys,body.deck .slide-copy:has(.quarter-sum)>.story-keys,body.deck .slide-copy:has(.price-ruler)>.story-keys{display:none}
body.deck .profit-walk,body.deck .flow,body.deck .quarter-sum,body.deck .price-ruler{width:100%;margin:0 auto}
body.deck .profit-walk .walk-head,body.deck .quarter-sum .qs-head,body.deck .price-ruler .ruler-head{font-size:clamp(22px,2vw,31px);line-height:1.25;margin:0 0 10px;font-weight:700}
body.deck .profit-walk .walk-no,body.deck .quarter-sum .qs-no{font-size:clamp(28px,2.5vw,40px);font-weight:800;color:var(--brick);margin-right:.25em}
body.deck .profit-walk .walk-bar{min-height:clamp(100px,17vh,150px);width:100%}
body.deck .profit-walk .seg-num,body.deck .profit-walk .profit-amount strong,body.deck .quarter-sum .qs-num,body.deck .price-ruler .mark-num{font-size:clamp(27px,2.7vw,43px);font-weight:800;line-height:1.05}
body.deck .profit-walk .seg-name,body.deck .quarter-sum .qs-label{font-size:clamp(17px,1.45vw,24px);font-weight:700}
body.deck .profit-walk .walk-overview .seg-rest .seg-key{width:max-content;align-self:flex-end}
body.deck .profit-walk .walk-last{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(220px,.9fr);gap:clamp(14px,2vw,30px);align-items:center}
body.deck .profit-walk .walk-hero{padding:clamp(12px,2vh,24px);border:2px solid var(--brick);background:rgba(129,62,70,.08)}
body.deck .profit-walk .profit-amount{font-size:clamp(26px,2.5vw,40px);margin:0 0 8px}
body.deck .profit-walk .walk-out,body.deck .profit-context,body.deck .profit-assumptions{font-size:clamp(18px,1.4vw,23px);line-height:1.45}
body.deck .flow{gap:clamp(10px,1.3vw,20px);align-items:stretch}
body.deck .flow .flow-step{font-size:clamp(22px,1.9vw,31px);line-height:1.25;padding:clamp(14px,2vh,24px);display:flex;align-items:center;justify-content:center;min-width:0}
body.deck .flow .flow-op{font-size:clamp(28px,2.4vw,40px);align-self:center;font-weight:800}
body.deck .quarter-sum .qs-terms,body.deck .quarter-sum .qs-total{display:flex;align-items:stretch;gap:clamp(8px,1.2vw,18px);width:100%}
body.deck .quarter-sum .qs-term{flex:1;min-width:0;padding:clamp(12px,1.8vh,22px);border:2px solid var(--line);background:#fffdf7;display:grid;align-content:center}
body.deck .quarter-sum .qs-term.out{border-color:var(--brick);background:var(--ink);color:var(--paper)}
body.deck .quarter-sum .qs-why{font-size:clamp(16px,1.2vw,20px);line-height:1.35;margin-top:8px;color:var(--muted)}
body.deck .quarter-sum .qs-op{font-size:clamp(27px,2.3vw,37px);font-weight:800;align-self:center}
body.deck .price-ruler .ruler-track{min-height:clamp(185px,29vh,270px);margin:clamp(12px,2vh,22px) 0}
body.deck .price-ruler .mark-why,body.deck .price-ruler .ruler-note{font-size:clamp(17px,1.3vw,22px);line-height:1.4}
@media(max-width:600px){body.deck .profit-walk .walk-last{grid-template-columns:1fr}body.deck .quarter-sum .qs-terms,body.deck .quarter-sum .qs-total{flex-wrap:wrap}body.deck .quarter-sum .qs-term{flex-basis:42%}body.deck .flow{flex-wrap:wrap}body.deck .flow .flow-step{flex:1 1 40%}}

body.deck .slide-copy:has(.ps-multiple-bridge){max-width:none;columns:auto;display:block}
body.deck .ps-multiple-bridge{width:100%;margin-top:20px}
body.deck .ps-equation{display:flex;align-items:center;justify-content:space-between;gap:14px;font-size:clamp(22px,2.1vw,34px);line-height:1.5}
body.deck .ps-equation>span{flex:1;min-width:0;padding:20px 14px;border-top:2px solid var(--ink);font-size:clamp(20px,1.8vw,29px)}
body.deck .ps-equation b{display:block;font-size:clamp(34px,3.5vw,52px);line-height:1.25}
body.deck .ps-equation .ps-result{background:var(--ink);color:var(--paper);border-color:var(--brick)}
body.deck .ps-calculation{margin-top:24px;padding:16px 0;border-block:1px solid var(--line)}
body.deck .ps-calculation>p{font-size:clamp(17px,1.5vw,23px);margin-bottom:12px}
body.deck .ps-price{display:grid;grid-template-columns:1.35fr auto 1fr 1fr;gap:20px;align-items:center;font-size:clamp(18px,1.5vw,24px);line-height:1.6}
body.deck .ps-price strong{display:block;font-size:clamp(31px,3vw,45px);line-height:1.4;color:var(--brick)}
body.deck .ps-arrow{font-size:38px}
body.deck .ps-explain{font-size:clamp(17px,1.5vw,23px);margin-top:18px}
@media(max-width:650px){body.deck .ps-equation{gap:5px;flex-wrap:wrap}body.deck .ps-equation>span{padding:10px 7px}body.deck .ps-equation b{font-size:29px}body.deck .ps-price{grid-template-columns:1fr 1fr;gap:12px}body.deck .ps-arrow{display:none}}
`;
