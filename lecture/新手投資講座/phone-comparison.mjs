// Layout 9 inner phone comparison. The caller supplies verified figure HTML.
export function renderPhoneComparison({ figureHTML = '' } = {}) {
  return `<div class="phone-comparison" data-animate="directional">
  <div class="phone-comparison__lead" data-anim="left"><div class="phone-comparison__kicker">產品演進 · 記憶體與用途</div><p class="phone-comparison__dek">電話 → 網頁 → 導航影音 → 本機 AI；RAM 從 128MB 走到 8GB，約 <b>64 倍</b>。</p></div>
  <div class="phone-comparison__figures" data-anim="line">${figureHTML}</div>
  <div class="phone-comparison__meta" data-anim="right"><div><strong>2007 · iPhone</strong><span>RAM <b>128MB</b> · 電池 <b>1400mAh</b></span><small>電話與早期行動功能</small></div><div><strong>2023 · iPhone 15</strong><span>RAM <b>6GB</b> · 電池 <b>3349mAh</b></span><small>網頁、導航、影音；不支援 Apple Intelligence</small></div><div><strong>2024 · iPhone 16 Pro</strong><span>RAM <b>8GB</b> · 電池 <b>3582mAh</b></span><small>本機 AI 與更重的影像／運算工作</small></div></div>
  <div class="phone-comparison__scale" data-anim="line"><span>128MB</span><i aria-hidden="true"></i><span>8GB</span><b>≈ 64× RAM</b></div><p class="phone-comparison__note" data-anim>補充：A18 Pro 記憶體頻寬較 A17 Pro <b>+17%</b>；這是記憶體頻寬，不是整片電路板。</p>
</div>`;
}

export const PHONE_COMPARISON_CSS = String.raw`/* Layout 9 inner comparison; parent slide supplies title/chrome. */
.phone-comparison{color:#211d19;min-width:0;max-width:100%;font-family:var(--sans-zh,system-ui,-apple-system,"Noto Sans TC",sans-serif)}.phone-comparison__lead{display:grid;gap:1vh;margin-bottom:2.2vh}.phone-comparison__kicker{font-size:clamp(14px,1.1vw,20px);letter-spacing:.08em;color:#9a382d}.phone-comparison__dek{font-size:clamp(20px,1.65vw,30px);line-height:1.35;margin:0;max-width:86vw}.phone-comparison__dek b,.phone-comparison__scale b,.phone-comparison__note b{color:#9a382d}.phone-comparison__figures{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:2.5vw;align-items:stretch;height:180px;min-width:0}.phone-comparison__figures>div{height:100%;min-height:0;overflow:hidden;background:#e7dfd2;border:0;border-radius:2px}.phone-comparison__figures>div figure{height:100%;margin:0}.phone-comparison__figures>div img{display:block;width:100%;height:100%;object-fit:contain;object-position:center}.phone-comparison__meta{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:2.5vw;border-top:2px solid #211d19;margin-top:1.1vh}.phone-comparison__meta>div{display:grid;gap:.3vh;padding:1vh .8vw 0;border-left:3px solid #9a382d;min-width:0}.phone-comparison__meta strong{font-size:clamp(17px,1.35vw,24px);line-height:1.2}.phone-comparison__meta span{font-size:clamp(16px,1.12vw,21px);line-height:1.25}.phone-comparison__meta span b{color:#9a382d}.phone-comparison__meta small{font-size:clamp(12px,.82vw,15px);line-height:1.3;opacity:.75}.phone-comparison__scale{display:grid;grid-template-columns:auto 1fr auto auto;align-items:center;gap:1vw;margin-top:1.4vh;font-size:clamp(15px,1.1vw,20px);font-variant-numeric:tabular-nums}.phone-comparison__scale i{height:3px;background:#9a382d;position:relative}.phone-comparison__scale i:after{content:'›';position:absolute;right:-.45em;top:-.65em;color:#9a382d;font-size:1.5em;font-style:normal}.phone-comparison__scale b{white-space:nowrap}.phone-comparison__note{font-size:clamp(12px,.88vw,16px);line-height:1.35;margin:1vh 0 0;opacity:.72}@media(max-width:760px){.phone-comparison__figures{gap:1.5vw;height:180px}.phone-comparison__meta{gap:1.5vw}.phone-comparison__meta>div{padding-left:1.5vw}.phone-comparison__scale{grid-template-columns:auto 1fr auto;gap:2vw}.phone-comparison__scale b{grid-column:1/-1}.phone-comparison__note{font-size:12px}}
`;
export const PHONE_FRAME_CSS=String.raw`
body.deck main>header{display:none}
body .phone-comparison .phone-photo{background:transparent}

body.deck .slide-body.has-figure:has(.phone-comparison){display:block;width:100%}
body.deck .slide-body:has(.phone-comparison)>.slide-copy{display:none}
body .phone-comparison .phone-photo{height:230px!important;display:flex;justify-content:center;align-items:center;overflow:hidden}
body .phone-comparison .phone-photo figure.ink{position:relative;height:230px!important;min-height:0;margin:0;padding:0;border:0;overflow:hidden;background:transparent}
body .phone-comparison .phone-photo figure.ink img{position:absolute;max-width:none!important;max-height:none!important;min-height:0;object-fit:fill!important;border:0;margin:0}
body .phone-comparison .original figure.ink{width:130px!important}
body .phone-comparison .original figure.ink img{width:349px!important;height:358px!important;left:-33px!important;top:-82px!important}
body .phone-comparison .fifteen figure.ink{width:85px!important}
body .phone-comparison .fifteen figure.ink img{width:212px!important;height:297px!important;left:-94px!important;top:-49px!important}
body .phone-comparison .sixteen figure.ink{width:85px!important}
body .phone-comparison .sixteen figure.ink img{width:341px!important;height:341px!important;left:-249px!important;top:-50px!important}
body .phone-comparison .phone-photo figcaption{display:none}
body .phone-comparison__meta strong{font-size:22px}body .phone-comparison__meta span{font-size:21px}body .phone-comparison__meta small{font-size:16px}body .phone-comparison__note{font-size:16px}body .phone-comparison__figures{height:230px}body .phone-comparison__scale{font-size:20px}
`;
