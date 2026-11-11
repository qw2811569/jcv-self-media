import fs from 'node:fs';
import crypto from 'node:crypto';
import { scoreDirections } from '../../../pipeline/score-engine.mjs';
const data = () => JSON.parse(fs.readFileSync(new URL('./comparison.json', import.meta.url), 'utf8'));
export function applyFinancialPb(input) {
  const d = data();
  const approval = JSON.parse(fs.readFileSync(new URL('./observer-approval.json', import.meta.url), 'utf8'));
  if (approval.status !== 'APPROVED_FOR_OBSERVER') throw Error('Financial PB not approved');
  for (const [name, sha] of Object.entries(approval.files)) {
    if (crypto.createHash('sha256').update(fs.readFileSync(new URL(name, import.meta.url))).digest('hex') !== sha) throw Error(`Financial PB reviewed source changed: ${name}`);
  }
  if (input.price_date !== d.price_date) throw Error('Financial PB price date mismatch');
  const out = structuredClone(input), rows = out.directions.filter(r => String(r.representative.code) === '2883');
  if (rows.length !== 1) throw Error('Financial PB representative missing or duplicated');
  const r = rows[0], peer = d.rows.find(x => x.code === '2882');
  if (r.valuation.baseUpsidePct !== 4.319464053251343) throw Error('Financial PB old baseline drift');
  r.valuation = {...r.valuation, baseUpsidePct: peer.upside_pct,
    basis: `同日PB條件比較：凱基金Q2參考淨值${d.subject.reference_bps.toFixed(2)} × 國泰金股價${peer.peer_close.toFixed(2)} ÷ 國泰金Q2參考淨值${peer.peer_reference_bps.toFixed(2)} ≈ ${peer.conditional_price.toFixed(2)}元，對${d.price_date}凱基收盤${d.subject.close.toFixed(2)}為+${peer.upside_pct.toFixed(2)}%。`,
    source: 'docs/self-media/stock-reports/2026-09-15-wave-candidates/corpus/market-wide/q4-selection-20260917/proof-extension/r103-financial-pb/comparison.json', sources: d.sources.map(x => 'docs/self-media/stock-reports/2026-09-15-wave-candidates/corpus/market-wide/' + x.path),
    multipleSourceTier: '研究選用2026-09-18(Fri)國泰金PB作條件比較', priceDate: d.price_date};
  delete r.valuation.originalBasis;
  return out;
}
const esc = v => String(v).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function renderFinancialPb(input) {
  const d = data();
  const adopted = applyFinancialPb(input);
  const sensitivities = d.rows.map(peer => {
    const scenario = structuredClone(adopted);
    scenario.directions.find(r => r.representative.code === '2883').valuation.baseUpsidePct = peer.upside_pct;
    const result = scoreDirections(scenario).find(r => r.representative.code === '2883');
    return `${esc(peer.name)}：${result.total}分／第${result.rank}名`;
  }).join('；');
  const table = rows => `<div class="score-table-wrap"><table class="score-table"><thead><tr><th>同業</th><th>當日PB</th><th>凱基條件價格</th><th>對39.30元價差</th></tr></thead><tbody>${rows.map(r => `<tr><td data-label="同業">${esc(r.name)} ${r.code}</td><td data-label="當日PB">${r.derived_pb.toFixed(4)}倍</td><td data-label="凱基條件價格">${r.conditional_price.toFixed(2)}元</td><td data-label="對39.30元價差">${r.upside_pct >= 0 ? '+' : ''}${r.upside_pct.toFixed(2)}%</td></tr>`).join('')}</tbody></table></div>`;
  return `<section id="financial-pb-comparison"><p class="eyebrow">金融 · 同日比較 · ${esc(d.price_date)}</p><h2>凱基金要漲40%，市場得多給多少評價？</h2><p>凱基金收盤<b>39.30元</b>，Q2每股參考淨值<b>25.28元</b>。先看三家保險型金控當日的PB，算出凱基金若有相同評價的價格。</p>${table(d.rows)}<p><b>漲40%須到55.02元；淨值維持25.28元時，需要2.1764倍PB。</b>三組比較還不到這裡，接著要找的是淨值成長，或值得更高評價的獲利改善。</p><p><b>評分採國泰金作固定比較</b>，沿用前版的比較對象，也是這三家中較低的PB；其他19個方向與四因子證據固定時，改採同業會得到：${sensitivities}。這是比較假設造成的分數差異，不能據單一名次斷言金融落後。</p><details><summary>展開全部12家金控（含上表三家）</summary><p>這份官方金控原件涵蓋凱基金與另12家金控。元大等公司的PB高於2.1764倍，市場確實有更高評價；但銀行、保險、證券的ROE與資本需求不同，不能直接搬來當凱基金目標價。</p>${table(d.other_holding_comparisons)}</details><p>計算：凱基參考淨值 × 同業當日股價 ÷ 同業參考淨值。全部用2026Q2交易所reference口徑，與公司普通股淨值口徑分開。這些是同業條件價，未估年底達價機率。</p><p><a href="https://www.twse.com.tw/rwd/zh/afterTrading/BWIBBU_d?date=20260918&amp;selectType=ALL&amp;response=json">9月18日官方PB與價格</a> · <a href="https://openapi.twse.com.tw/v1/opendata/t187ap07_L_fh">交易所金控財務資料（動態資料）</a></p></section>`;
}
