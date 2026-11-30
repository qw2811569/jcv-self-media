// Observer-only external valuation comparison. Frozen teaching consumers do not import this module.
import fs from 'node:fs';
import crypto from 'node:crypto';
const read = name => JSON.parse(fs.readFileSync(new URL(name, import.meta.url), 'utf8'));
const hashFile = name => crypto.createHash('sha256').update(fs.readFileSync(new URL(name, import.meta.url))).digest('hex');
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const descriptions = {
  '8046': ['ABF載板｜南電', '美林目標價較收盤高54.55%，來源列2026年EPS 19.02元。先拆ABF、BT與PCB三條生意，再看哪一條能提高獲利。', '重缺：美林目標價的獲利年度、倍數與期限。'],
  '3491': ['低軌衛星｜昇達科', '衛星增加、每顆衛星採購價值提高，是兩條成長路；客戶議價則影響公司能留下多少利潤。', '另篇工商時報報導（僅稱美系外資，未具名）：2,557元是12個月目標，約2027年61倍本益比；第四季營收預估年增90%。'],
  '3037': ['ABF載板｜欣興', '國泰目標1,200元，較收盤高22.32%。來源列2026年EPS 22.99元；獲利還要分本業與業外。', '重缺：這筆目標價採用的估值倍數與期限。'],
  '3189': ['ABF載板｜景碩', '玉山目標950元、統一900元，較收盤高14.18%／8.17%。玉山採2027年EPS 26.96元、35倍本益比。', '統一預期第四季Vera Rubin相關產品出貨。生意進展與目前價格空間，要一起比較。'],
  '1519': ['重電／電網｜華城', '同樣看2026年獲利，富邦與摩根士丹利列出的目標價卻差很多；訂單之外，市場給的評價與期限也影響空間。', '富邦919元、摩根士丹利736.36元。這兩筆為8月報告，9月更新待補。'],
  '6782': ['醫材／隱形眼鏡｜視陽', '永豐把目標從279元提高至296元，採2027年EPS 23.68元、12.5倍本益比；較9月18日收盤高23.33%。', '看訂單與新增產能如何變成獲利。這筆是8月24日新聞，9月更新待補。'],
};

export function renderCandidateComparison() {
  const d14 = read('./coverage-approval-d14.json');
  const d14File = 'r93-external-target-refresh/3037/raw/cmoney-20260917.html';
  if (d14.status !== 'APPROVED_D14_BROKER_CONTEXT' ||
      d14.source.file !== d14File ||
      hashFile('./coverage-approval-d12.json') !== d14.prior_d12_sha256 ||
      hashFile('./coverage-d14-review.md') !== d14.review_sha256) {
    throw Error('R93 D14 approval missing or changed');
  }
  const d12 = read('./coverage-approval-d12.json');
  if (d12.status !== 'PARTIALLY_REAPPROVED_D12' || hashFile('./coverage-approval.json') !== d12.prior_approval_sha256) {
    throw Error('D12 approval missing or historical R93 approval changed');
  }
  if (hashFile('./coverage-d12-review.md') !== d12.review_sha256) throw Error('D12 evidence review changed');
  const approval = read('./coverage-approval.json');
  for (const [file, expected] of Object.entries(approval.files)) {
    const effective = file === 'coverage-view.mjs' ? d14.renderer_sha256 : expected;
    if (hashFile(file) !== effective) throw Error(`Candidate review changed: ${file}`);
  }
  if (approval.status !== 'APPROVED_FOR_OBSERVER_COMPARISON') throw Error('Candidate approval missing');
  const data = read('./comparison.json');
  if (data.as_of !== '2026-09-18(Fri)' || data.rows.length !== 8) throw Error('Unexpected comparison snapshot');
  if (Object.hasOwn(d12.sources, d14File)) throw Error('Duplicate D12/D14 evidence binding');
  const receipts = {...d12.sources, [d14File]: d14.source};
  for (const [file, receipt] of Object.entries(receipts)) {
    if (!data.rows.some(({source}) => source.file === file && source.sha256 === receipt.previous_sha256) ||
        !/^[a-f0-9]{64}$/.test(receipt.masked_sha256) || receipt.masked_sha256 === receipt.previous_sha256) {
      throw Error(`Invalid masked evidence binding: ${file}`);
    }
  }
  for (const row of data.rows) {
    for (const source of [row.source, row.price_source]) {
      const receipt = source === row.source ? receipts[source.file] : undefined;
      const expected = receipt?.masked_sha256 ?? source.sha256;
      if (hashFile(`../${source.file}`) !== expected) throw Error(`Comparison source drift: ${source.file}`);
    }
    if (Math.abs((row.target / row.close - 1) * 100 - row.gap_percent) > 0.0001) throw Error('Target gap mismatch');
  }
  const cards = ['8046','3491','3037','3189','1519','6782'].map(code => {
    const [title, story, checkpoint] = descriptions[code];
    const rows = data.rows.filter(row => row.code === code);
    if (!rows.length) throw Error(`Missing company ${code}`);
    return `<article class="score-card"><p class="score-eyebrow">${esc(code)} · 外部估值比較</p><h3>${esc(title)}</h3><p><b>9月18日收盤 ${rows[0].close.toLocaleString('en-US')}元</b></p><p>${esc(story)}</p><p>${esc(checkpoint)}</p><ul>${rows.map(row => `<li>${esc(row.broker)}：${row.target.toLocaleString('en-US')}元 · 價差 ${row.gap_percent.toFixed(2)}%<br><small>目標期限：${esc(row.target_horizon)}<br>新聞 ${esc(row.news_date)}${row.report_date && row.report_date !== row.news_date ? `；報告 ${esc(row.report_date)}` : ''}</small></li>`).join('')}</ul><details><summary>數字來源</summary>${rows.map(row => `<p><a href="${esc(row.url)}">${esc(row.broker)}報導</a>${row.source.file === d14File ? `<small>（${esc(d14.source.note)}）</small>` : ''}</p>`).join('')}${code === '3491' ? '<p><a href="https://www.ctee.com.tw/news/20260914700739-430201">12個月估值與第四季展望</a>：該文僅稱美系外資，與具名高盛的彙整分開看。</p>' : ''}</details></article>`;
  }).join('');
  return `<section id="candidate-comparison" class="score-overview"><h2>同樣有故事，價格空間差在哪？</h2><p>六檔候選，統一用2026-09-18(Fri)收盤比較。價差＝外部目標價÷收盤價−1；每筆估值的獲利年度與期限分開列。</p><div class="score-card-grid">${cards}</div><p><b>接下來優先深查南電與昇達科：</b>外部目標價差較大；下一步將獲利換成相同期間，依現有評分規則比較。目前這張表是研究比較，不另加分。</p></section>`;
}
