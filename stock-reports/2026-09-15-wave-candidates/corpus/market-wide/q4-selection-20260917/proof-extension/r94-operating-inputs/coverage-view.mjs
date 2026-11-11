// Historical operating bridge for the observer only; no teaching or scoring mutation.
import fs from 'node:fs';
import crypto from 'node:crypto';
const read = file => JSON.parse(fs.readFileSync(new URL(file, import.meta.url), 'utf8'));
const esc = text => String(text).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money = value => (value / 100000).toFixed(2);

export function renderOperatingComparison() {
  const approval = read('./coverage-approval.json');
  if (approval.status !== 'APPROVED_FOR_OBSERVER_OPERATING_COMPARISON') throw Error('R94 approval missing');
  for (const [file, expected] of Object.entries(approval.files)) {
    const bytes = fs.readFileSync(new URL(file, import.meta.url));
    if (crypto.createHash('sha256').update(bytes).digest('hex') !== expected) throw Error(`R94 reviewed file changed: ${file}`);
  }
  const receipt = read('./verification.json');
  if (receipt.status !== 'HISTORICAL_INPUTS_REVIEWED_AND_CORRECTED_NOT_PUBLISHED') throw Error('R94 input verification missing');
  const companies = ['8046', '3491'].map(code => {
    const file = `${code}/inputs.json`;
    const bytes = fs.readFileSync(new URL(file, import.meta.url));
    if (crypto.createHash('sha256').update(bytes).digest('hex') !== receipt.files[file]) throw Error(`R94 inputs changed: ${code}`);
    const data = JSON.parse(bytes);
    const raw = fs.readFileSync(new URL(`${code}/${data.source.local_file}`, import.meta.url));
    if (crypto.createHash('sha256').update(raw).digest('hex') !== data.source.sha256) throw Error(`R94 raw changed: ${code}`);
    const first = data.periods['2026Q1_calculated_as_H1_minus_Q2'];
    const second = data.periods['2026Q2'];
    for (const p of [first, second]) {
      if (p.operating_profit + p.nonoperating !== p.pretax || p.pretax - p.tax !== p.net_income) throw Error(`R94 bridge does not balance: ${code}`);
    }
    if ([first, second].some(p => p.nonoperating < 0 || p.operating_profit < 0 || p.pretax <= 0)) throw Error('R94 stacked chart requires positive components; use a diverging chart for losses');
    const growth = ((second.operating_profit / first.operating_profit - 1) * 100).toFixed(1);
    const title = code === '8046' ? '南電：本業多賺，業外反而減少' : '昇達科：EPS 上升，要看錢從哪裡來';
    const story = code === '8046'
      ? `毛利率從 ${first.gross_margin_pct.toFixed(2)}% 升到 ${second.gross_margin_pct.toFixed(2)}%，本業獲利季增 ${growth}%。同時業外收益減少，所以這一季賺更多，主要靠生意本身改善。`
      : `本業獲利季減 ${Math.abs(Number(growth)).toFixed(1)}%，基本 EPS 卻升到 ${second.eps.toFixed(2)} 元。第二季處分投資利益 ${money(second.investment_disposal_gain)} 億元，是業外增加的重要來源。`;
    const checkpoint = code === '8046'
      ? '本業改善已反映在財報。下一步看 ABF、BT、PCB 的訂單組合，能否把較高毛利接到後續季度。'
      : '衛星成長故事要靠後續交貨接棒。下一步看新訂單的毛利、併購後費用與歸母獲利，再加入股數變化的影響。';
    const max = Math.max(first.pretax, second.pretax);
    const bars = [['Q1', first], ['Q2', second]].map(([label, p]) => `<div class="operating-bar-row"><b>${label}</b><div class="operating-bar-track"><span class="operating-core" style="width:${p.operating_profit / max * 100}%" title="本業 ${money(p.operating_profit)} 億元"></span><span class="operating-other" style="width:${p.nonoperating / max * 100}%" title="業外 ${money(p.nonoperating)} 億元"></span></div><strong>${money(p.pretax)} 億</strong></div>`).join('');
    return `<article class="score-card"><p class="score-eyebrow">${code} · 官方財報拆解</p><h3>${title}</h3><p>${story}</p><div class="operating-chart" role="img" aria-label="${esc(`${title}。Q1本業${money(first.operating_profit)}億、業外${money(first.nonoperating)}億；Q2本業${money(second.operating_profit)}億、業外${money(second.nonoperating)}億。`)}"><p class="operating-legend"><span>■ 本業</span><span>■ 業外</span>　合計＝稅前獲利</p>${bars}</div><table><caption>2026 年 Q1 → Q2；金額為新台幣億元</caption><thead><tr><th scope="col">拆開看</th><th scope="col">Q1</th><th scope="col">Q2</th></tr></thead><tbody>${[['本業獲利', 'operating_profit'], ['業外淨收益', 'nonoperating'], ['歸母淨利', 'parent_net_income']].map(([name, key]) => `<tr><th scope="row">${name}</th><td>${money(first[key])}</td><td>${money(second[key])}</td></tr>`).join('')}<tr><th scope="row">基本 EPS（元）</th><td>約 ${first.eps.toFixed(2)}</td><td>${second.eps.toFixed(2)}</td></tr></tbody></table><p><b>${checkpoint}</b></p><details><summary>財報口徑與原件</summary><p>Q2 為官方單季數字；Q1 金額為 H1 減 Q2，Q1 EPS 為已四捨五入數字的算術差。圖中業外為稅前數字，不能直接由稅後 EPS 扣除。兩家公司圖表各自使用刻度。</p><p><a href="${esc(data.source.url)}">公開資訊觀測站：${code} 2026 年第二季合併財報</a></p></details></article>`;
  }).join('');
  return `<section id="operating-comparison" class="score-overview"><style>#operating-comparison .operating-bar-row{display:grid;grid-template-columns:2em minmax(0,1fr) 5.5em;align-items:center;gap:.5em;margin:.8em 0}#operating-comparison .operating-bar-track{display:flex;height:24px;background:#eee9dc}#operating-comparison .operating-core{background:#315e54}#operating-comparison .operating-other{background:#bc6946}#operating-comparison .operating-legend{font-size:.85em}#operating-comparison .operating-legend span{margin-right:.6em}#operating-comparison .operating-legend span:first-child{color:#315e54}#operating-comparison .operating-legend span:nth-child(2){color:#a64e30}#operating-comparison table{width:100%;border-collapse:collapse;font-size:.92em}#operating-comparison th,#operating-comparison td{padding:.55em .25em;border-bottom:1px solid #ded8cb;text-align:right}#operating-comparison th:first-child{text-align:left}#operating-comparison caption{text-align:left;font-size:.85em;margin:.8em 0}</style><h2>EPS 都增加，賺錢的原因卻不同</h2><p class="score-eyebrow">財報期間截至 2026-06-30(Tue) · 2026-09-20(Sun)完成核對</p><p>接著看兩家公司的官方財報：把本業與業外拆開，才知道哪一段獲利適合拿來估未來。這裡補的是已實現獲利，未來四季估值與排名沿用前面的研究狀態。</p><div class="score-card-grid">${companies}</div></section>`;
}
