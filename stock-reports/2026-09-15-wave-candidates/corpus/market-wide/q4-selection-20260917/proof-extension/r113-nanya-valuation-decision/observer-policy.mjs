import fs from 'node:fs';
import crypto from 'node:crypto';
const read = name => JSON.parse(fs.readFileSync(new URL(name, import.meta.url), 'utf8'));
function data() {
  const approval = read('./observer-approval.json');
  if (approval.status !== 'APPROVED_CONDITIONAL_OBSERVER') throw Error('Nanya conditional policy not approved');
  for (const [name, expected] of Object.entries(approval.files)) {
    const actual = crypto.createHash('sha256').update(fs.readFileSync(new URL(name, import.meta.url))).digest('hex');
    if (actual !== expected) throw Error(`Nanya conditional source changed: ${name}`);
  }
  const d = read('./proposal.json');
  if (d.price !== 238 || d.price_date !== '2026-09-18(Fri)' || d.proposed_research_multiple !== 15 || d.proposed_reference_scenario !== 'flat') throw Error('Nanya comparison assumptions changed');
  return d;
}
export function applyNanyaConditional(input) {
  const d = data(), out = structuredClone(input);
  if (input.price_date !== d.price_date || out.directions.length !== 20) throw Error('Nanya observer basis changed');
  const rows = out.directions.filter(r => r.representative.code === '1303');
  if (rows.length !== 1 || rows[0].valuation.comparable !== false || rows[0].valuation.baseUpsidePct !== null) throw Error('Nanya baseline changed');
  const scenario = d.scenarios.find(r => r.id === 'flat');
  rows[0].valuation = {...rows[0].valuation,
    comparable: true, baseUpsidePct: scenario.gap_at_238_pct, multipleQuality: 'research',
    basis: `條件比較：Q3營收持平情境四季EPS ${scenario.eps.toFixed(4)} × 研究採用15倍 ≈ ${scenario.price_at_research_15x.toFixed(2)}元，對${d.price_date}238元為+${scenario.gap_at_238_pct.toFixed(2)}%；中性比較起點，未分配機率。`,
    multipleSourceTier: '早期永豐2027年度15X報導；跨窗口研究採用，不代表350元方法',
    source: 'docs/self-media/stock-reports/2026-09-15-wave-candidates/corpus/market-wide/q4-selection-20260917/proof-extension/r113-nanya-valuation-decision/proposal.json',
    sources: ['https://tw.stock.yahoo.com/news/%E5%8D%97%E4%BA%9E-ai-etf-%E8%A8%98%E6%86%B6%E9%AB%94-%E8%BC%89%E6%9D%BF-020650069.html',
      'docs/self-media/stock-reports/2026-09-15-wave-candidates/corpus/market-wide/q4-selection-20260917/proof-extension/r92-nanya-forward/scenario-results.json'], priceDate: d.price_date};
  delete rows[0].valuation.originalBasis;
  return out;
}
const replaceOnce = (text, before, after) => {
  if (text.split(before).length !== 2) throw Error('Nanya summary anchor changed');
  return text.replace(before, after);
};
export function refreshNanyaConditionalCoverage(html) {
  data();
  html = replaceOnce(html, '南亞：敏感度已算・估值待補', '南亞：四季條件估值已接入');
  return replaceOnce(html, '已另完成四種內部盈利敏感度；合理倍數與正式採用仍待核對，外部350元目標和這套試算分開看。', '四種營運情境配研究採用15倍，條件價格約128至295元；評分以持平情境240.26元、對238元價差0.95%為比較起點。外部350元年度目標分開看，早期15倍不代表後來350元的定價方法。');
}
export function refreshNanyaConditionalAnnual(html) {
  data();
  return replaceOnce(html, '這裡列年度外部情境；同窗四季估值仍待補，分數不變。', '這裡列年度外部情境；同窗四季另採持平情境與研究15倍作條件比較，約240.26元。價差不足10%，估值分仍為0。');
}
export function renderNanyaConditional() {
  const d = data();
  const rows = d.scenarios.map(r => `<tr><td data-label="營運條件">${r.label}</td><td data-label="四季EPS">${r.eps.toFixed(2)}元</td><td data-label="假設15倍價格">${r.price_at_research_15x.toFixed(2)}元</td><td data-label="對238元價差">${r.gap_at_238_pct >= 0 ? '+' : ''}${r.gap_at_238_pct.toFixed(2)}%</td></tr>`).join('');
  return `<section id="nanya-conditional-valuation" aria-labelledby="nanya-conditional-heading"><p class="eyebrow">南亞 1303 · ${d.price_date}收盤238元</p><h2 id="nanya-conditional-heading">南亞賺多少，要把轉投資一起算</h2><p class="lead">電子材料升級帶動本業，南亞科與台塑石化的獲利也會進到南亞帳上。三部分景氣走法不同，先分開估，再合成每股獲利。下面用四種營運條件，看看同樣付15倍時，價格差多少。</p><div class="score-table-wrap"><table class="score-table"><thead><tr><th>營運條件</th><th>四季EPS</th><th>假設15倍價格</th><th>對238元價差</th></tr></thead><tbody>${rows}</tbody></table></div><p><b>評分採持平情境作中性比較起點：</b>約240.26元，對238元價差0.95%；估值空間不足10%，估值分仍為0。四個情境沒有分配機率，價格涵蓋2026Q3至2027Q2的獲利估算。</p><div class="score-card-grid"><article class="score-card"><h3>獲利很大一部分來自轉投資</h3><p>持平情境四季EPS16.02元，南亞科收益貢獻約9.72元、台塑石化約2.42元，合計約占76%。這是額外稅負等調整前的貢獻比例；剩餘3.87元含本業、其他收益及稅等調整，不是純本業EPS。</p></article><article class="score-card"><h3>15倍有早期參照，350元另看</h3><p>早期報導引述永豐以2027全年EPS20.03元、15倍給300元目標。這裡將15倍移用到較早四季，是研究假設；後來350元目標不能假定仍用同一組EPS與倍數。</p></article></div><details><summary>營運假設與來源</summary><p>持平情境設9月營收等於8月、後續季度持平；南亞本業利益率13%、南亞科歸母淨利率55%，均低於各自Q2實績，仍是未來假設。南電已納入合併本業與非控制權益，不再重複加投資收益。同一15倍套在本業與週期性轉投資收益上，需隨獲利結構檢查。</p><p><a href="https://www.npc.com.tw/npcfile/public/report/finreport/20260814172944001.pdf">南亞上半年財報</a>；<a href="https://tw.stock.yahoo.com/news/%E5%8D%97%E4%BA%9E-ai-etf-%E8%A8%98%E6%86%B6%E9%AB%94-%E8%BC%89%E6%9D%BF-020650069.html">早期15倍報導</a>。15倍未被視為估值上限，以上條件比較不取消年度外部350元的獨立觀察。</p></details></section>`;
}
