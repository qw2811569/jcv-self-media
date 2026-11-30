import fs from 'node:fs';
import crypto from 'node:crypto';
const read = name => JSON.parse(fs.readFileSync(new URL(name, import.meta.url), 'utf8'));
const hashFile = name => crypto.createHash('sha256').update(fs.readFileSync(new URL(name, import.meta.url))).digest('hex');
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function refreshNanyaCoverage(html) {
  const old = '接著要核對支撐350元的獲利、倍數與達價期限，才判斷能否列入第四季正式名單。';
  if (html.split(old).length !== 2) throw Error('Nanya coverage anchor changed');
  return html.replace(old, '摩根大通對應的年度EPS已補到；永豐EPS、兩者定價倍數與到價期限仍待補。<a href="#nanya-annual-comparison">看年度獲利比較與第四季追蹤重點</a>。');
}
export function renderNanyaAnnualComparison() {
  const approval = read('./observer-approval.json');
  const inputHash = hashFile('./external-earnings.json');
  if (approval.status !== 'APPROVED_ANNUAL_DISPLAY_ONLY' || approval.input_sha256 !== inputHash) throw Error('Nanya annual inputs need review');
  const inputs = read('./external-earnings.json');
  if (inputs.company.code !== '1303' || inputs.price.date !== '2026-09-18(Fri)' || inputs.price.close !== 238) throw Error('Re-review Nanya comparison basis');
  const d14 = read('./observer-approval-d14.json');
  if (d14.status !== 'APPROVED_MASKED_SOURCE_D14' ||
      hashFile('./observer-approval.json') !== d14.prior_approval_sha256 ||
      hashFile('./mask-ustv-csrf.py') !== d14.mask_script_sha256 ||
      hashFile('./masked-source-d14-review.md') !== d14.review_sha256 ||
      hashFile('./observer-view.mjs') !== d14.renderer_sha256 ||
      d14.source.previous_file !== 'ustv-20260903.html' ||
      d14.source.masked_file !== 'ustv-20260903-masked.html' ||
      !/^[a-f0-9]{64}$/.test(d14.source.masked_sha256) ||
      d14.source.masked_sha256 === d14.source.previous_sha256 ||
      inputs.estimates.filter(row => row.source_file === d14.source.previous_file &&
        row.source_sha256 === d14.source.previous_sha256).length !== 1) {
    throw Error('R105 D14 approval missing or changed');
  }
  for (const row of inputs.estimates) {
    const remasked = row.source_file === d14.source.previous_file;
    const file = remasked ? d14.source.masked_file : row.source_file;
    const expected = remasked ? d14.source.masked_sha256 : row.source_sha256;
    if (hashFile(file) !== expected) throw Error(`Nanya source changed: ${file}`);
  }
  const rows = inputs.estimates.map(row => `<tr><td data-label="媒體引述對象">${esc(row.broker || '未具名法人')}<br><small>${esc(row.published)}</small></td><td data-label="2026全年EPS">${row.eps_2026.toFixed(2)}元</td><td data-label="2027全年EPS">${row.eps_2027.toFixed(2)}元</td><td data-label="外部目標">${row.target}元</td><td data-label="對238元價差">+${((row.target / inputs.price.close - 1) * 100).toFixed(2)}%</td></tr>`).join('');
  return `<section id="nanya-annual-comparison" aria-labelledby="nanya-annual-heading">
<p class="eyebrow">南亞 1303 · 轉型故事，要追到交貨與獲利</p>
<h2 id="nanya-annual-heading">今年看法接近，明年獲利預估差在哪？</h2>
<p class="lead">南亞正把生意往高階電子材料推進。客戶要做更快的AI設備，就需要能承受高速訊號的板材與材料；對南亞來說，關鍵是高階產品賣得更多之後，每筆生意能多留下多少錢。</p>
<div class="score-table-wrap"><table class="score-table"><thead><tr><th>媒體引述對象</th><th>2026全年EPS</th><th>2027全年EPS</th><th>外部目標</th><th>對238元價差</th></tr></thead><tbody>${rows}</tbody></table></div>
<p>兩組今年EPS都約13.4元，明年卻是24.18元與17.47元，前者高出38.41%。要判斷哪一組更接近實際，重點在高階材料放量、產品組合、化工本業及轉投資貢獻。表中價差以2026-09-18(Fri)收盤238元計算，報導未列到價期限；此欄呈現外部目標與現價的距離。</p>
<div class="score-card-grid">
<article class="score-card"><h3>轉：從材料升級，走到營收組合</h3><p>公司八月電子材料營收占59.8%。M7、M8板材最快第四季開始供應，是時報引述法人的展望。接著追公司實際交貨，確認升級的產品開始變成收入。</p></article>
<article class="score-card"><h3>缺、漲：滿載之後，多賺了多少？</h3><p>公司稱CCL、玻纖布絲產能趨近滿載並調漲售價。八月電子材料月增8.8億元，量差1.1億元、價差7.7億元；價差也含產品組合改善。滿載是供給訊號，仍要搭配交期與訂單判斷缺貨。</p></article>
<article class="score-card"><h3>財：收入留下來，才算轉型落地</h3><p>第四季追蹤月營收的電子材料組合、第三季營業利益及轉投資貢獻。若高階材料增加的獲利被化工抵銷，就要下修整家公司能賺多少的預估。</p></article>
</div>
<p><b>這次補齊：</b>摩根大通350元目標已有2026、2027年度EPS線索；永豐另一份350元目標仍缺對應EPS。這裡列年度外部情境；同窗四季估值仍待補，分數不變。</p>
<details><summary>查看來源與估值口徑</summary><p><a href="https://news.ustv.com.tw/newsdetail/20260903A001015?newsall=true&amp;type=103">非凡：摩根大通年度EPS與350元目標</a>；<a href="https://www.4gtv.tv/article/2026091604000010">四季線上：同一券商數字的媒體核對</a>；<a href="https://www.nstock.tw/news/article_c?id=20260917-055505560000">時報：17.47元EPS、290元目標及M7/M8展望</a>；<a href="https://www.npc.com.tw/npcfile/public/revenue/20260909160448540.pdf">公司八月營收說明</a>。</p><p>前兩篇引述同一家券商，沒有取得券商原報；時報法人未具名。350除以24.18是算術比值，報導未提供定價倍數。年度EPS、第四季營運進度、股價到價時間分別追蹤。</p></details>
</section>`;
}
