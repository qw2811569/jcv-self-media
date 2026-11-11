import fs from 'node:fs';
import crypto from 'node:crypto';
const read = name => JSON.parse(fs.readFileSync(new URL(name, import.meta.url), 'utf8'));
function data() {
  const approval = read('./observer-approval.json');
  if (approval.status !== 'APPROVED_CONDITIONAL_OBSERVER') throw Error('Visco method not approved');
  for (const [name, expected] of Object.entries(approval.files)) {
    if (crypto.createHash('sha256').update(fs.readFileSync(new URL(name, import.meta.url))).digest('hex') !== expected) throw Error(`Visco input changed: ${name}`);
  }
  return read('./verified-inputs.json');
}
export function applyViscoConditional(input) {
  const d=data(), out=structuredClone(input);
  if (input.price_date !== d.reference_date || out.directions.length !== 20) throw Error('Visco comparison basis changed');
  const rows=out.directions.filter(r=>r.representative.code==='6782');
  if(rows.length!==1 || rows[0].valuation.comparable!==false) throw Error('Visco baseline changed');
  rows[0].valuation={...rows[0].valuation,comparable:true,baseUpsidePct:d.upside_pct,multipleQuality:'research',priceDate:d.reference_date,
    basis:'條件比較：2026H2＋2027H1 EPS20.9847×研究12.5倍＝262.31元，對240元+9.30%；2027H1比例沿用2026H1占年度預估比例。',
    multipleSourceTier:'永豐2027年度12.5倍移用至四季研究窗口',
    source:'docs/self-media/stock-reports/2026-09-15-wave-candidates/corpus/market-wide/q4-selection-20260917/proof-extension/r115-visco-policy-audit/verified-inputs.json',
    sources:['https://finance.ftvnews.com.tw/news/detail/2026824W0499']};
  delete rows[0].valuation.originalBasis;
  return out;
}
export function refreshViscoCoverage(html) {
  const before='視陽將兩家券商年度預估各自換成同一期間，仍要補季度營運拆解。';
  if(html.split(before).length!==2) throw Error('Visco coverage anchor changed');
  return html.replace(before,'已接入同窗條件估值：較新的永豐橋262.31元（+9.30%），較早元大橋242.47元（+1.03%）；季節比例與12.5倍均明列為研究假設。');
}
export function renderViscoConditional() {
  data();
  const rows=read('./seasonality-sensitivity.json').rows.map(r=>`<tr><td data-label="2027上半年占全年">${(r.assumed_2027_h1_share*100).toFixed(1)}%</td><td data-label="四季EPS">${r.four_quarter_eps.toFixed(2)}元</td><td data-label="研究12.5倍價格">${r.price_at_research_12_5.toFixed(2)}元</td><td data-label="對240元價差">+${r.upside_pct.toFixed(2)}%</td></tr>`).join('');
  return `<section id="visco-conditional-valuation"><p class="eyebrow">視陽 6782 · 2026-09-18(Fri)收盤240元</p><h2>訂單帶動擴產，獲利要接到同一段時間</h2><p class="lead">隱形眼鏡訂單增加，新產能陸續開出，市場期待多做、多賣。估值要再問：這些獲利會在哪半年進帳？</p><div class="score-card-grid"><article class="score-card"><h3>先算今年剩下半年</h3><p>永豐2026全年EPS預估18.78元，扣上半年實際8.45元，得到下半年預估10.33元。</p></article><article class="score-card"><h3>再接明年上半年</h3><p>研究假設上半年占全年約45%，沿用8.45÷18.78的比例；乘2027全年預估23.68元，得到約10.65元。</p></article></div><p><b>條件比較：兩段合計20.9847元×研究12.5倍＝262.31元，對240元+9.30%。</b>永豐是R73兩組年度來源中較新、較樂觀的一組；較早元大橋19.3973元配同一研究12.5倍為242.47元（+1.03%）。240元相對永豐四季估計約11.44倍。價差不足10%，估值分為0。這是半年合成的四季估算，沒有宣稱每一季都已預測。</p><div class="score-table-wrap"><table class="score-table"><thead><tr><th>2027上半年占全年</th><th>四季EPS</th><th>研究12.5倍價格</th><th>對240元價差</th></tr></thead><tbody>${rows}</tbody></table></div><details><summary>季節假設與來源</summary><p>40%、約45%、50%是研究敏感度，沒有設定機率。若新增產能獲利較晚出現，上半年占比會較低。12.5倍來自永豐對2027全年定價，移用至2026Q3–2027Q2屬研究選擇。原報導全年目標296元另列，與本表窗口不同。</p><p><a href="https://finance.ftvnews.com.tw/news/detail/2026824W0499">2026-08-24(Mon)民視轉述永豐年度預估</a>；上半年EPS取視陽2026半年報。全年預估與季節比例改變時，兩段一起重算。</p></details></section>`;
}
