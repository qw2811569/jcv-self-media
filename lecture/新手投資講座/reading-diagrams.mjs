import {assertDeckScoped} from './deck-design.mjs';
import {SELECTION_CSS,INDUSTRY_ROLES_CSS} from './deck-selection-layout.mjs';

assertDeckScoped(SELECTION_CSS);

// Reuse the projector's geometry so amounts cannot acquire a second scale.
export const READING_DIAGRAM_CSS = SELECTION_CSS.replace(/\/\*[\s\S]*?\*\//g, '')
  .replaceAll('body.deck', 'body:not(.deck) .reading-diagram') + INDUSTRY_ROLES_CSS.replaceAll('body.deck','body:not(.deck) .bodycopy') + `
body:not(.deck) .reading-diagram{--ink:#191712;--brick:#a84424;--paper:#f4edde;--muted:#676051;--line:#ccc5b6;background:var(--paper);color:var(--ink);padding:24px;margin:24px 0;border-block:1px solid var(--line);font-size:20px;line-height:1.7}
body:not(.deck) .reading-diagram h3{margin:0 0 20px;font-size:25px;color:var(--ink)}
body:not(.deck) .reading-diagram .ruler-track{height:190px}
body:not(.deck) .reading-diagram .profit-walk .walk-last{grid-template-columns:minmax(0,1fr);gap:20px}
body:not(.deck) .reading-diagram .profit-walk .walk-hero{text-align:left}
body:not(.deck) .reading-diagram .profit-walk .walk-head{flex-wrap:wrap;font-size:18px}
body:not(.deck) .reading-diagram .walk-bar .seg-key{width:max-content;align-self:flex-start}
body:not(.deck) .reading-diagram .walk-bar .seg:last-child .seg-key{align-self:flex-end}
body:not(.deck) .reading-diagram .seg-num{font-size:18px}
body:not(.deck) .reading-diagram .ruler-tick,body:not(.deck) .reading-diagram .profit-walk .ratio-op,body:not(.deck) .reading-diagram .profit-walk .walk-out{font-size:16px}
body:not(.deck) .reading-diagram .seg-key,body:not(.deck) .reading-diagram .mark-why,body:not(.deck) .reading-diagram .ruler-note{font-size:16px}
@media(max-width:650px){body:not(.deck) .reading-diagram{padding:18px 14px;font-size:18px}body:not(.deck) .reading-diagram .ruler-track{height:auto}body:not(.deck) .reading-diagram .ratio-op{display:block;margin:4px 0}body:not(.deck) .reading-diagram .walk-bar .seg-key{white-space:normal;width:100%}}
`;

export function readingDiagrams(section, clean) {
  if(section.id==='ai'){const s=section.slide.find(x=>String(typeof x==='string'?x:x.html).includes('class="phone-specs"'));return s?'<div class="phone-reading">'+clean(typeof s==='string'?s:s.html)+'</div>':'';}
  if (section.id !== 'val-pe') return '';
  const slides = (section.readingDiagramSlides || section.slide).map(s => typeof s === 'string' ? s : s.html);
  // R64e：閱讀版原本只有成本橋與價格尺，缺第五步那張四季加總圖，
  // 所以私人備課與課後閱讀都接不起「單季 4.34」到「四季 17.94」，只能靠台上口說。
  const cards = ['profit-walk', 'quarter-sum', 'price-ruler'].map(kind => {
    const matches = slides.filter(html => html.includes(`class="${kind}"`));
    if (matches.length !== 1) throw Error(`Expected one ${kind} diagram in val-pe slides`);
    const html = clean(matches[0])
      .replace(/<h2(\s[^>]*)?>/g, '<h3$1>').replace(/<\/h2>/g, '</h3>')
      .replaceAll('https://34-80-207-76.sslip.io/invest-class/materials/after-class.html#valuation-tools', '#valuation-tools')
      .replaceAll('開啟學員版試算器，完成後回本投影片', '往下開啟試算器，試改一個假設');
    return `<div class="reading-diagram" data-reading-diagram="${kind}">${html}</div>`;
  });
  return '<section id="valuation-diagrams" aria-label="估值圖解">' + cards.join('') + '</section>';
}
