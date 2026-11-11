import {topWithTies} from './score-engine.mjs';
const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const text = value => Array.isArray(value) ? value.join('、') : String(value ?? '');
const num = value => Number.isFinite(Number(value)) ? Number(value).toLocaleString('zh-TW', { maximumFractionDigits: 1 }) : '—';

const FACTORS = [
  ['轉', '轉'], ['缺', '缺'], ['漲', '漲'], ['財', '財'],
  ['估值', '估值'], ['催化', 'Q4催化'],
];
const BASIC_FACTORS = FACTORS.slice(0, 4);
const SCORE_KEYS = { 估值: 'valuation', 催化: 'catalyst', 籌碼: 'chips' };

function itemScore(item) {
  if (typeof item === 'number') return item;
  return item?.score ?? item?.points ?? item?.value ?? item?.total ?? null;
}

function itemText(item) {
  if (!item || typeof item === 'number') return '';
  return item.short ?? item.headline ?? item.claim ?? item.reason ?? item.status ?? '';
}

function factorRows(row, definitions = FACTORS) {
  const breakdown = row.breakdown || {};
  const factors = row.factors || {};
  return definitions.map(([key, label]) => {
    const breakdownItem = breakdown[SCORE_KEYS[key] || key] ?? breakdown[key] ?? breakdown[label];
    const factorItem = factors[key] ?? factors[label] ?? {};
    return { key, label, score: itemScore(breakdownItem) ?? itemScore(factorItem), headline: itemText(factorItem) };
  });
}

function scoreNumber(row, key) {
  const breakdown = row.breakdown || {};
  const factors = row.factors || {};
  const canonical = SCORE_KEYS[key] || key;
  const item = breakdown[canonical] ?? breakdown[key] ?? factors[key] ?? factors[key === '催化' ? 'Q4催化' : key] ?? 0;
  return itemScore(item) ?? 0;
}

function deductionRows(row) {
  const values = row.deductions || [];
  return values.map(item => typeof item === 'string' ? { amount: null, reason: item } : {
    amount: item.amount ?? item.points ?? item.score,
    reason: item.reason ?? item.headline ?? item.label ?? '',
  }).filter(item => item.reason || item.amount !== null);
}

function gapRows(row) {
  const values = row.majorGaps || row.major_gaps || [];
  return (Array.isArray(values) ? values : [values]).filter(Boolean);
}

function factorGapRows(row) {
  return Array.isArray(row.factorGaps) ? row.factorGaps : [];
}

function representativeText(value) {
  if (!value) return '代表股待補';
  if (typeof value === 'object') return [value.code, value.name].filter(Boolean).join(' ') || '代表股待補';
  return value;
}

function sourceDetails(row) {
  const list = [];
  const add = (value, scope) => {
    for (const item of (Array.isArray(value) ? value : [value])) if (item) list.push({ item, scope });
  };
  add(row.sources || row.source, '方向');
  for (const [key, factor] of Object.entries(row.factors || {})) add(factor?.sources || factor?.source, key);
  add(row.valuation?.sources || row.valuation?.source, '估值');
  add(row.catalyst?.sources || row.catalyst?.source, 'Q4催化');
  const seenExternal = new Set();
  const localByScope = new Map();
  const entries = [];
  for (const entry of list) {
    const { item, scope } = entry;
    const href = typeof item === 'object' && /^https?:\/\//.test(item.url || '') ? item.url : (/^https?:\/\//.test(String(item)) ? String(item) : '');
    if (href) { if (!seenExternal.has(href)) { seenExternal.add(href); entries.push(entry); } }
    else if (!localByScope.has(scope)) { localByScope.set(scope, entry); entries.push(entry); }
  }
  if (!entries.length) return '';
  return `<details class="score-sources"><summary>詳細來源</summary><ul>${entries.map(({ item, scope }) => {
    const href = typeof item === 'object' && /^https?:\/\//.test(item.url || '') ? item.url : (/^https?:\/\//.test(String(item)) ? String(item) : '');
    const date = typeof item === 'object' && (item.date || item.asOf) ? ` · ${item.date || item.asOf}` : '';
    const raw = typeof item === 'object' ? (item.label || item.title || item.path || item.file) : item;
    const label = href ? (typeof item === 'object' ? (item.label || item.title || '外部原文') : '外部原文') : (String(raw || '').split(/[\\/]/).pop() || '課後研究原件');
    return `<li><span>${esc(scope)}${esc(date)}：</span>${href ? `<a href="${esc(href)}" target="_blank" rel="noopener">${esc(label)}</a>` : esc(label)}</li>`;
  }).join('')}</ul></details>`;
}

function valuationMarkup(row) {
  const v = row.valuation || {};
  if (!Object.keys(v).length) return '';
  const upside = v.baseUpsidePct ?? v.upsidePct;
  const basis = String(v.basis || v.multipleBasis || '同窗估值基準待補').replace(/\d+\.\d{3,}/g, value => Number(value).toFixed(2)).replace(/[=＝]/g, '≈');
  const quality = v.multipleQuality || v.quality || '未標示倍數性質';
  return `<div class="score-verification"><b>估值驗算</b><span>基準：${esc(basis)}</span><span>空間：${esc(upside == null ? '—' : `${num(upside)}%`)}</span><span>倍數性質：${esc(quality)}</span></div>`;
}

function catalystMarkup(row) {
  const c = row.catalyst || {};
  if (!Object.keys(c).length) return '';
  return `<div class="score-verification"><b>Q4催化驗算</b><span>${esc(c.reason || c.claim || '事件／時點／傳導明細收折於來源')}</span></div>`;
}

function factorMarkup(row, compact = false, definitions = BASIC_FACTORS) {
  return factorRows(row, definitions).map(item => `<li class="score-factor score-factor--${esc(item.key)}"><span class="score-factor__label">${esc(item.label)}</span><b>${esc(num(item.score))}</b>${compact ? `<span class="score-factor__short">${esc(item.headline)}</span>` : `<span>${esc(item.headline)}</span>`}</li>`).join('');
}

export function renderScoreCard(scoreRow) {
  const row = scoreRow || {};
  const deductions = deductionRows(row).sort((a, b) => (Number(b.amount) || 0) - (Number(a.amount) || 0)).slice(0, 3);
  const gaps = gapRows(row);
  const factorGaps = factorGapRows(row);
  const rank = row.rank ?? '—';
  return `<article class="score-card${gaps.length ? ' score-card--gap' : ''}" data-score-id="${esc(row.id ?? row.direction)}">
    <div class="score-card__top"><span class="score-rank">#${esc(rank)}</span><strong class="score-total">${esc(num(row.total))}<small>/100</small></strong></div>
    <p class="score-eyebrow">${esc(row.direction)}</p>
    <h3>${esc(representativeText(row.representative))}</h3>
    <p class="score-headline">${esc(row.headline || '研究摘要待補')}</p>
    <ul class="score-factors">${factorMarkup(row, true)}</ul>
    ${deductions.length ? `<div class="score-deductions"><b>前三項扣分</b><ul>${deductions.map(item => `<li>${item.amount !== null ? `−${esc(num(item.amount))}：` : ''}${esc(item.reason)}</li>`).join('')}</ul></div>` : ''}
    ${factorGaps.length ? `<div class="score-factor-gaps"><b>因子缺口</b>${factorGaps.map(item => `<span>${esc(item.label)}${item.reason ? ` · ${esc(item.reason)}` : ''}</span>`).join('')}</div>` : ''}
    ${gaps.length ? `<div class="score-gaps"><b>重大缺口</b>${gaps.map(item => `<span>${esc(typeof item === 'object' ? (item.label || item.reason) : item)}</span>`).join('')}</div>` : ''}
    <details class="score-detail"><summary>看因子與明細</summary><ul class="score-factor-detail">${factorMarkup(row, false, FACTORS)}</ul>${valuationMarkup(row)}${catalystMarkup(row)}${sourceDetails(row)}</details>
  </article>`;
}

export function renderScoreOverview(scoredDirections = []) {
  const rows = [...scoredDirections].map((row, index) => ({ row, index })).sort((a, b) => (a.row.rank ?? 999) - (b.row.rank ?? 999) || (b.row.total ?? -1) - (a.row.total ?? -1) || a.index - b.index).map(({ row }, index) => ({ ...row, rank: row.rank ?? index + 1 }));
  const priority = topWithTies(rows.filter(row => !gapRows(row).length && scoreNumber(row, '估值') > 0));
  return `<section class="score-overview" id="score-overview"><div class="score-overview__header"><p class="eyebrow">同一套評分</p><h2>20 個方向，先看分數與缺口</h2><p class="score-lead">四因子滿分依序為 20／16／14／10；估值 20、Q4 催化 20。0分待驗與半分展望會扣分並標示，反向證據另列；估值與Q4重大缺口另作優先席門檻。</p><details class="score-rules"><summary>統一計分規則</summary><p>因子已發生全分、具名展望半分、待驗0；估值低於10%為0，之後按10／20／30／40%級距為8／12／16／20分。<b>外部錨定倍數</b>只限具名機構在同一獲利窗口明列的定價倍數；自行挑同業倍數、研究假設，或由目標價倒推的倍數，都算<b>研究倍數</b>並扣4分。Q4事件／時點／傳導為8／6／6分。價格基準：2026-09-16（Wed）。本輪分數是研究優先序，權重依轉、缺、漲、財偏好。優先名單另要求沒有重大缺口且估值得分大於0；同分並列，依原id順序。</p></details>${priority.length ? `<div class="score-priority"><b>優先名單</b>${priority.map(row => `<span>#${esc(row.rank)} ${esc(representativeText(row.representative))} · ${esc(num(row.total))}分</span>`).join('')}</div>` : ''}</div><div class="score-table-wrap"><table class="score-table"><thead><tr><th>排名／方向</th><th>代表股</th><th>總分</th><th>轉</th><th>缺</th><th>漲</th><th>財</th><th>估值</th><th>催化</th><th>因子待驗／重大缺口</th></tr></thead><tbody>${rows.map(row => `<tr class="${gapRows(row).length ? 'has-major-gap' : ''}"><td data-label="排名／方向"><b>#${esc(row.rank)}</b> ${esc(row.direction)}</td><td data-label="代表股">${esc(representativeText(row.representative))}</td><td data-label="總分" class="score-table__total"><b>${esc(num(row.total))}</b>/100</td>${['轉','缺','漲','財','估值','催化'].map(key => `<td data-label="${esc(key)}">${esc(num(scoreNumber(row, key)))}</td>`).join('')}<td data-label="因子待驗／重大缺口">${factorGapRows(row).map(item => `<span class="score-gap-tag">${esc(item.label)}</span>`).join('')}${gapRows(row).map(gap => `<span class="score-gap-tag">${esc(typeof gap === 'object' ? (gap.label || gap.reason) : gap)}</span>`).join('') || (!factorGapRows(row).length ? '—' : '')}</td></tr>`).join('')}</tbody></table></div><div class="score-card-grid">${rows.map(renderScoreCard).join('')}</div></section>`;
}

export const SCORE_CSS = String.raw`/* R68 score view: cream / ink / brick-red; cards collapse cleanly on mobile. */
.score-rules{margin-top:12px}.score-rules p{font-size:14px;max-width:900px}.score-priority{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:14px;color:#804f43}.score-priority span{background:#f6deda;border-radius:999px;padding:3px 9px;font-size:14px}.score-verification{display:grid;gap:3px;margin:12px 0;padding:9px 11px;background:#f8f3e7;border-left:3px solid #9e7851;font-size:13px}.score-factor__short{font-size:12px;line-height:1.35;overflow-wrap:anywhere}
.score-overview{background:#fffefa;border:1px solid #d5dbd0;border-radius:18px;padding:24px;margin:24px 0;color:#283d39;min-width:0}.score-overview__header h2{font-size:28px;line-height:1.35;margin:6px 0}.score-lead{font-size:18px;max-width:760px}.score-table-wrap{max-width:100%;overflow:auto;border:1px solid #d5dbd0;border-radius:10px;margin:18px 0}.score-table{border-collapse:collapse;width:100%;min-width:980px;font-size:14px}.score-table th,.score-table td{padding:10px 9px;border-bottom:1px solid #d5dbd0;text-align:left;vertical-align:top}.score-table th{background:#edf1e8;white-space:nowrap}.score-table__total{font-size:18px;color:#804f43;white-space:nowrap}.score-table .has-major-gap{background:#fff8f5}.score-gap-tag,.score-gaps span{display:inline-block;background:#f6deda;color:#852d25;border-radius:999px;padding:2px 7px;font-size:12px;margin:2px}.score-card-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}.score-card{border:1px solid #d5dbd0;border-top:3px solid #804f43;border-radius:10px;padding:17px;min-width:0}.score-card--gap{border-top-color:#852d25}.score-card__top{display:flex;align-items:baseline;justify-content:space-between;gap:10px}.score-rank{color:#63716a;font-weight:700}.score-total{font-size:40px;line-height:1;color:#804f43}.score-total small{font-size:14px;color:#63716a}.score-eyebrow{color:#63716a;font-size:13px;margin:12px 0 2px}.score-card h3{font-size:23px;line-height:1.3;margin:0}.score-headline{font-size:16px;margin:8px 0 12px}.score-factors,.score-factor-detail,.score-deductions ul{list-style:none;padding:0;margin:0}.score-factors{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:5px}.score-factor{background:#edf1e8;border-radius:7px;padding:6px;display:grid;gap:1px;min-width:0}.score-factor__label{font-size:12px;color:#63716a}.score-factor b{font-size:17px;color:#804f43}.score-factor-detail{display:grid;gap:8px;margin-top:10px}.score-factor-detail .score-factor{grid-template-columns:34px 34px 1fr;align-items:baseline;background:transparent;border-bottom:1px solid #d5dbd0;border-radius:0}.score-factor-detail .score-factor span:last-child{font-size:14px}.score-deductions{margin-top:12px;font-size:14px}.score-deductions ul{margin-top:4px;color:#852d25}.score-factor-gaps{display:grid;gap:4px;margin-top:10px;color:#852d25;font-size:13px}.score-factor-gaps span{background:#fff3ef;border-left:3px solid #a64e30;padding:4px 7px}.score-gaps{margin-top:10px;color:#852d25;font-size:14px}.score-detail{margin-top:12px;border-top:1px solid #d5dbd0;padding-top:8px}.score-detail summary,.score-sources summary{cursor:pointer;font-weight:650}.score-sources{font-size:13px;color:#63716a;margin-top:10px}.score-sources ul{margin:4px 0;padding-left:18px;overflow-wrap:anywhere}@media(max-width:760px){.score-overview{padding:16px}.score-card-grid{grid-template-columns:1fr}.score-card{padding:14px}.score-total{font-size:36px}.score-factors{grid-template-columns:repeat(4,minmax(0,1fr))}.score-factor{padding:5px 3px}.score-table{min-width:0}.score-table thead{display:none}.score-table,.score-table tbody,.score-table tr,.score-table td{display:block}.score-table tr{padding:10px;border-bottom:2px solid #d5dbd0}.score-table td{border:0;display:grid;grid-template-columns:42% minmax(0,1fr);gap:8px;padding:4px 0;text-align:right;overflow-wrap:anywhere;min-width:0}.score-table td:before{content:attr(data-label);text-align:left;color:#63716a}.score-table td:first-child{display:block;text-align:left;font-size:16px;border-bottom:1px solid #d5dbd0;padding-bottom:8px;margin-bottom:4px}.score-table td:first-child:before{display:none}}
@media(max-width:380px){.score-factor__label{font-size:11px}.score-factor b{font-size:15px}.score-card{padding:12px}}
`;
