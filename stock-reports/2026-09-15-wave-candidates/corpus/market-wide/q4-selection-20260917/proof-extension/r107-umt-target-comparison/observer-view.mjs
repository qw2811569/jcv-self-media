import fs from 'node:fs';
import crypto from 'node:crypto';
const read = name => JSON.parse(fs.readFileSync(new URL(name, import.meta.url), 'utf8'));
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const percent = n => `${n >= 0 ? '+' : ''}${n.toFixed(2)}%`;
export function renderUmtAnnualComparison() {
  const data = read('./comparison.json');
  const approval = read('./observer-approval.json');
  const hash = crypto.createHash('sha256').update(fs.readFileSync(new URL('./comparison.json', import.meta.url))).digest('hex');
  if (approval.status !== 'APPROVED_ANNUAL_DISPLAY_ONLY' || approval.input_sha256 !== hash) throw Error('UMT comparison needs review');
  if (data.price.company !== '3491' || data.price.date !== '2026-09-18(Fri)' || data.price.price !== 1565 || data.target_gap_is_q4_forecast !== false) throw Error('UMT comparison basis changed');
  const rows = data.scenarios.map(row => `<tr><td data-label="媒體引述情境">${esc(row.broker)}<br><small>${esc(row.published)}</small></td><td data-label="2027全年EPS／倍數">${row.reported_eps_2027 === null ? 'EPS未列' : row.reported_eps_2027.toFixed(2)+'元'}／${row.reported_pe === 61 ? '約' : ''}${row.reported_pe}倍</td><td data-label="報導目標／期限">${row.reported_target.toLocaleString('en-US')}元／${row.horizon_months === null ? '未列期限' : row.horizon_months+'個月'}</td><td data-label="報導前收盤／當時價差">${row.publication_reference_close.toLocaleString('en-US')}元／${percent(row.gap_at_publication_reference_pct)}<br><small>${esc(row.publication_reference_date)}</small></td><td data-label="對9月18日價差">${percent(row.target_gap_pct)}</td></tr>`).join('');
  return `<section id="umt-annual-comparison" aria-labelledby="umt-annual-heading">
<p class="eyebrow">昇達科 3491 · 低軌衛星挑戰方向</p>
<h2 id="umt-annual-heading">故事繼續長大，股價已先走了多遠？</h2>
<p class="lead">衛星改版後恢復交貨，昇達科的生意跟著回升；新一代衛星要更強的通訊能力，也帶動零件與模組升級。八月營收已到3.21億元，公司看第三季優於第二季、第四季為全年高點。接著要比的是：訂單能多賺多少，以及這段成長股價已反映多少。</p>
<div class="score-table-wrap"><table class="score-table"><thead><tr><th>媒體引述情境</th><th>2027全年EPS／倍數</th><th>報導目標／期限</th><th>報導前收盤／當時價差</th><th>對9月18日價差</th></tr></thead><tbody>${rows}</tbody></table></div>
<p>八月兩組目標公布前，股價是1,235元；到2026-09-18(Fri)已到1,565元，上漲${data.historical_price_change_pct.toFixed(2)}%。原先約四到六成的目標價差，縮到約一到兩成。九月2,557元則使用更高的約61倍、看12個月，與八月50倍情境分開比較。</p>
<div class="score-card-grid">
<article class="score-card"><h3>轉：改版完成，重新交貨</h3><p>先看交貨恢復，再看產品升級。公司八月營收3.2118億元，管理層預期第四季為全年高點；巨頻整合則增加高速連接布局。接下來的月營收，能看見新生意進來的速度。</p></article>
<article class="score-card"><h3>缺、漲：升級有價值，缺貨尚缺證據</h3><p>目前缺貨因子不加分。新一代產品供貨價值提高，屬規格與組合升級；客戶大量採購也會議價。九月外資上調獲利約1%，同時下修毛利假設，這兩股力量要一起算。</p></article>
<article class="score-card"><h3>財：營收進來，股東留下多少？</h3><p>上半年基本EPS為8.15元，包含投資處分損益。接著追本業毛利、併購後歸母獲利與轉債稀釋。營收增加、合併範圍擴大之後，每股能多賺多少，才接得上估值。</p></article>
</div>
<p><b>地圖判斷：</b>低軌衛星保留為挑戰方向。年度情境已補齊；同窗歸母獲利模型待補，估值分維持原值。表中是外部目標與現價的距離，12個月目標另列期限。</p>
<details><summary>情境差異與來源</summary><p>甲乙為本研究編號；三組均為媒體引述，未取得券商原報。38.76×50為1,938元，表內保留報導的1,940元。美系外資由2,513調到2,557元，約上調1.75%；報導以歷史平均加一標準差約42倍對照61倍，但未列樣本期及EPS口徑。</p><p>八月Q3營收預估10.6億元，扣除官方七、八月5.51319億元，九月需5.08681億元，月增約58.4%；這與另一篇採17–19%月增讀法的條件情境不同，該報導未界定月增或年增。九月實績尚未公布，兩組假設分開追蹤。</p><p><a href="https://www.mirrormedia.mg/external/setn_1886275">三立／鏡週刊：兩組2027年度估值</a>；<a href="https://ww2.money-link.com.tw/realtimenews/NewsContent.aspx?PU=0031&amp;SN=6301822001">時報：12個月目標與倍數</a>；<a href="https://www.cna.com.tw/news/afe/202608060341.aspx">中央社：公司法說展望</a>。年度EPS與2026Q3至2027Q2模型分列；交叉倍數敏感度保留在研究附錄。</p></details>
</section>`;
}
