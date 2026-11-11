#!/usr/bin/env node
import { applyViscoConditional, renderViscoConditional, refreshViscoCoverage } from '../q4-selection-20260917/proof-extension/r115-visco-policy-audit/observer-policy.mjs';
import { renderLowOrbitPending } from '../q4-selection-20260917/proof-extension/r116-low-orbit-policy/observer-policy.mjs';
import { renderCandidateBasket } from '../q4-selection-20260917/proof-extension/r118-candidate-basket/observer-policy.mjs';
import { applyNanyaConditional, refreshNanyaConditionalCoverage, refreshNanyaConditionalAnnual, renderNanyaConditional } from '../q4-selection-20260917/proof-extension/r113-nanya-valuation-decision/observer-policy.mjs';
import { renderAsePriceComparison } from '../q4-selection-20260917/proof-extension/r108-ase-price-sensitivity/observer-view.mjs';
import { renderSelectionVerdict, SELECTION_VERDICT_CSS } from '../q4-selection-20260917/proof-extension/r119-selection-verdict/observer-policy.mjs';
import { renderUmtAnnualComparison } from '../q4-selection-20260917/proof-extension/r107-umt-target-comparison/observer-view.mjs';
import { renderNanyaAnnualComparison, refreshNanyaCoverage } from '../q4-selection-20260917/proof-extension/r105-nanya-forward-window/observer-view.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { SCORE_CSS } from './score-view.mjs';
import { renderNandianBridge } from '../q4-selection-20260917/proof-extension/r97-nandian-quarter-bridge/coverage-view.mjs';
import { renderOperatingComparison } from '../q4-selection-20260917/proof-extension/r94-operating-inputs/coverage-view.mjs';
import { renderCandidateComparison } from '../q4-selection-20260917/proof-extension/r93-external-target-refresh/coverage-view.mjs';
import { renderCurrentResearchCoverage as renderResearchCoverage } from '../q4-selection-20260917/proof-extension/r101-coverage-refresh/coverage-view.mjs';
import { buildReviewedScores } from '../q4-selection-20260917/proof-extension/r91-q4-audit/build-reviewed-scores.mjs';
import { scoreDirections } from './score-engine.mjs';
import { applyCurrentValuationPolicy } from '../q4-selection-20260917/proof-extension/r96-valuation-adoption/apply-current-valuations.mjs';
import { renderObserverScores } from '../q4-selection-20260917/proof-extension/r90-observer/observer-score-view.mjs';
import { renderNanyaResearch } from '../q4-selection-20260917/proof-extension/r90-observer/nanya-view.mjs';

import { applyFinancialPb, renderFinancialPb } from '../q4-selection-20260917/proof-extension/r103-financial-pb/observer-policy.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
execFileSync('python3', [path.join(root, 'q4-selection-20260917/proof-extension/check-research-coverage-status.py')], { stdio: 'inherit' });
const target = path.resolve(root, '../../../../lecture/新手投資講座/分享教材/market-observer.html');
const read = name => JSON.parse(fs.readFileSync(path.join(root, 'derived', name), 'utf8'));
const sourceStocks = read('stocks.json');
const sourceGroups = read('industries.json');
const themeCases = JSON.parse(fs.readFileSync(path.join(root, 'theme-cases.json'), 'utf8'));
const observerResearch='q4-selection-20260917/proof-extension/r90-observer/';
const adoption=JSON.parse(fs.readFileSync(path.join(root,observerResearch,'adoption.json'),'utf8'));
if(adoption.status!=='APPROVED_FOR_OBSERVER')throw new Error('Observer research has not been adopted');
for(const [relative,expected] of Object.entries(adoption.hashes)){
  const actual=crypto.createHash('sha256').update(fs.readFileSync(path.join(root,relative))).digest('hex');
  if(actual!==expected)throw new Error(`Observer reviewed source changed: ${relative}`);
}
const evidencePolicy = JSON.parse(fs.readFileSync(path.join(root, 'q4-selection-20260917/proof-extension/r91-q4-audit/evidence-policy.json'), 'utf8'));
if (evidencePolicy.status !== 'APPROVED_FOR_OBSERVER') throw new Error('R91 evidence review not adopted');
const { observer: scoreInput } = buildReviewedScores();
const factorGapStatuses = new Map(scoreInput.directions.map(row => [String(row.representative.code), Object.fromEntries(Object.entries(row.factors).filter(([,factor]) => factor.gapStatus).map(([key,factor]) => [key,factor.gapStatus]))]));
const valuationInput = structuredClone(scoreInput);
for (const row of valuationInput.directions) for (const factor of Object.values(row.factors)) delete factor.gapStatus;
const policyInput = applyViscoConditional(applyNanyaConditional(applyFinancialPb(applyCurrentValuationPolicy(valuationInput))));
for (const row of policyInput.directions) for (const [factor,status] of Object.entries(factorGapStatuses.get(String(row.representative.code)) || {})) row.factors[factor].gapStatus = status;
const scoredDirections = scoreDirections(policyInput);
const classroomScoreInput = JSON.parse(fs.readFileSync(path.join(root, 'pipeline/direction-score-inputs.json'), 'utf8'));
const classroomScores = new Map(scoreDirections(classroomScoreInput).map(row => [String(row.representative.code), row]));
const currentScores = new Map(scoredDirections.map(row => [String(row.representative.code), row]));
const escapeHtml = value => String(value).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const signed = value => `${value > 0 ? '+' : ''}${value}`;
const versionNotes = new Map([
  ['6213', '估值級距和第四季事件的獲利傳導都重新核對。'],
  ['2345', '原來源支持第三季放量，沒有具名的第四季新增事件。'],
  ['3231', '分數未變；入席仍須檢查估值空間及重大缺口。'],
  ['6442', '分數未變；入席仍須檢查估值空間及重大缺口。'],
  ['1303', '四因子補上產品與供需原件，分數提高；估值空間仍未達入席門檻。'],
]);
if (!currentScores.get('2345')?.majorGaps?.includes('缺Q4事件')) throw new Error('智邦 Q4 evidence decision changed; review the version explanation');
const versionCards = [...versionNotes].map(([code, note]) => {
  const before = classroomScores.get(code);
  const after = currentScores.get(code);
  if (!before || !after) throw new Error(`Missing classroom/observer score for ${code}`);
  const changes = Object.keys(after.breakdown).map(key => [key, after.breakdown[key] - before.breakdown[key]]).filter(([, delta]) => delta !== 0);
  const changeText = changes.length ? changes.map(([key, delta]) => `${{valuation:'估值',catalyst:'Q4 催化'}[key] || key} ${signed(delta)} 分`).join(' · ') : '計分不變';
  return `<article><h3>${escapeHtml(after.representative.name)}</h3><p class="version-score"><span>${before.total}</span><span aria-hidden="true">→</span><strong>${after.total}</strong><small>分</small></p><p>${escapeHtml(changeText)}</p><p>${escapeHtml(note)}</p></article>`;
}).join('');
const versionDeltaHtml = `<section class="version-delta" id="version-delta"><p class="eyebrow">9/20 課堂版與課後更新版</p><h2>同一把尺，名單為什麼變了？</h2><p>課堂優先名單按 ${escapeHtml(classroomScoreInput.price_date)} 收盤計分；本觀察器按 ${escapeHtml(scoreInput.price_date)} 收盤估值，並重新審核第四季事件。下列分數由兩版評分輸入計算，不是以新價格倒推舊分數。</p><div class="version-grid">${versionCards}</div><p class="note">聯茂的加分來自估值級距與事件連結；智邦的第三季放量仍是事實，但不能直接算成具名第四季催化。完整計分與缺口見下方「全市場掃描後的選擇裁決」。</p></section>`;
const manualDirections = new Map(Object.entries({
  '3211':'BBU備援電源','6781':'BBU備援電源','3491':'低軌衛星','2345':'高速交換器','1560':'半導體製程耗材'
}));
const directionMap = new Map(themeCases.flatMap(x => (x.codes||[]).map(code => [String(code), x.title])));
for (const [code, title] of manualDirections) directionMap.set(code, title);
const scoreByCode = new Map(scoredDirections.map(row => [String(row.representative?.code || ''), row]));
const scoreSummary = row => row ? {
  direction: row.direction,
  rank: row.rank,
  total: row.total,
  breakdown: row.breakdown,
  factorGaps: row.factorGaps,
  majorGaps: row.majorGaps,
  valuationSpace: row.valuation?.baseUpsidePct ?? null,
  valuationPriceDate: row.valuation?.priceDate ?? null,
  valuationComparable: row.valuation?.comparable === true && Number.isFinite(row.valuation?.baseUpsidePct),
  catalystReason: row.catalyst?.reason || '',
} : null;
const manifest = read('manifest.json');
const windows = ['5', '20', '60'];
const dated = s => {const d=s.slice(0,10); return d+'（星期'+'日一二三四五六'[new Date(d+'T00:00:00Z').getUTCDay()]+'）';};
if (sourceStocks.length !== manifest.universe_n || sourceGroups.length !== manifest.industry_groups_n) throw new Error('Derived coverage does not match manifest');
const stocks = sourceStocks.map(s => ({
  code: s.code, name: s.name, market: s.market, industry: s.industry_name, group: s.industry_key, direction: directionMap.get(String(s.code)) || '未列入20方向', close: s.close,
  windows: Object.fromEntries(windows.map(w => [w, {
    change: s.windows[w].provider_adjusted_change_pct,
    common: s.windows[w].adjusted_minus_common_total_return_pp,
    own: s.windows[w].adjusted_minus_own_total_return_pp_sensitivity,
    missing: s.windows[w].missing_reasons,
    observed: s.windows[w].actual_close_sessions, expected: s.windows[w].expected_sessions,
    absoluteSensitive: s.windows[w].absolute_direction_sensitive, relativeSensitive: s.windows[w].relative_direction_sensitive, largeAdjustment: s.windows[w].large_adjustment_effect,
  }])),
  revenue: s.revenue_aug_yoy_pct,
  margin: s.quarterly_financials.q2.operating_margin_pct,
  financial: s.financial_revenue_not_comparable,
  grossDelta: s.gross_profit_qoq_delta_twd,
  marginDelta: s.operating_margin_qoq_delta_pp,
  profitDelta: s.attributable_profit_qoq_delta_twd,
  score: scoreSummary(scoreByCode.get(String(s.code))),
}));
const groups = sourceGroups.map(g => ({ key: g.industry_key, market: g.market, name: g.industry_name, n: g.universe_n,
  windows: Object.fromEntries(windows.map(w => [w, {
    change: g.windows[w].provider_adjusted_change_pct,
    common: g.windows[w].adjusted_minus_common_total_return_pp,
  }])),
  financialN: g.quarterly_gross_and_margin_valid_n, financialImprovedN: g.quarterly_gross_and_margin_improving_n,
  mappedDirections: [...new Set(stocks.filter(s => s.group === g.industry_key && s.direction !== '未列入20方向').map(s => s.direction))],
  scoredCompanies: stocks.filter(s => s.group === g.industry_key && s.score).map(s => ({code:s.code,name:s.name,total:s.score.total})),

}));
const officialNames = [...new Set(groups.map(g => g.name))].sort((a, b) => a.localeCompare(b, 'zh-Hant')).map(name => ({
  name,
  markets: [...new Set(groups.filter(g => g.name === name).map(g => g.market))],
}));
const mappedDirectionCount = new Set(stocks.map(s => s.direction).filter(direction => direction !== '未列入20方向')).size;
const scoredCompanyCount = stocks.filter(s => s.score).length;
const valuationComparableCount = stocks.filter(s => s.score?.valuationComparable).length;
const officialNameList = officialNames.map(({name, markets}) => `<li><b>${name}</b><span>${markets.map(m => m === 'TWSE' ? '上市' : '上櫃').join('／')}</span></li>`).join('');
const payload = {asOf: manifest.as_of, researchDate: manifest.research_date, windows: manifest.benchmarks.TWSE, stocks, groups};
const json = JSON.stringify(payload).replaceAll('<', '\\u003c').replaceAll('\u2028', '\\u2028').replaceAll('\u2029', '\\u2029');
const html = `<!doctype html>
<html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>全市場觀察表｜課後產業研究室</title>
<style>
${SCORE_CSS}
${SELECTION_VERDICT_CSS}
.version-delta{border-left:5px solid var(--wine)}.version-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin:18px 0}.version-grid article{border:1px solid var(--line);border-radius:10px;padding:16px;background:#f8f3e7}.version-grid h3{margin:0;font-size:20px}.version-grid p{margin:7px 0}.version-score{display:flex;align-items:baseline;gap:10px;font-variant-numeric:tabular-nums}.version-score span{color:var(--muted)}.version-score strong{font-size:32px;color:var(--wine)}.version-score small{font-size:14px}@media(max-width:700px){.version-grid{grid-template-columns:1fr}}
:root{--bg:#f5f3eb;--paper:#fffefa;--ink:#283d39;--muted:#63716a;--line:#d5dbd0;--tint:#edf1e8;--wine:#804f43;--green:#235d50}*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;background:var(--bg);color:var(--ink);font:17px/1.75 system-ui,-apple-system,"Noto Sans TC",sans-serif}header,main,footer{max-width:1300px;margin:auto;padding:28px 24px}header{padding-top:54px}h1{font-size:clamp(32px,5vw,52px);line-height:1.3;margin:16px 0}h2{font-size:27px;line-height:1.4}p{max-width:980px}a{color:var(--green);overflow-wrap:anywhere}nav{display:flex;flex-wrap:wrap;gap:10px}nav a{border:1px solid #becbbf;border-radius:30px;padding:7px 15px;text-decoration:none}section{background:var(--paper);border:1px solid var(--line);border-radius:18px;padding:24px;margin:0 0 24px;min-width:0}.eyebrow,.note,.muted{color:var(--muted);font-size:14px}.lead{font-size:20px}.guide{border-left:4px solid #9e7851;padding:2px 18px;background:#f8f3e7}.filters{display:grid;grid-template-columns:1.4fr repeat(3,1fr);gap:14px;margin-top:22px}.filters label{display:flex;flex-direction:column;gap:6px;font-size:15px;min-width:0}.filters input,.filters select,button{font:inherit;border:1px solid #9eafa2;border-radius:8px;padding:10px;background:#fffefa;color:var(--ink);min-width:0;max-width:100%}button{cursor:pointer;background:var(--green);color:white}button:disabled{opacity:.4;cursor:default}.toolbar{display:flex;flex-wrap:wrap;gap:12px;align-items:center;margin:18px 0}.toolbar label{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.toolbar select{font:inherit;max-width:100%;padding:8px;border:1px solid #9eafa2;border-radius:7px;background:#fffefa}button:focus-visible,a:focus-visible,input:focus-visible,select:focus-visible,summary:focus-visible{outline:3px solid #bd783a;outline-offset:3px}.stats{display:flex;gap:14px;flex-wrap:wrap;margin:18px 0}.stat{background:var(--tint);padding:12px 18px;border-radius:10px;min-width:135px}.stat b{display:block;font-size:25px}.stat span{font-size:14px}.scroller{max-width:100%;overflow:auto;border:1px solid var(--line);border-radius:10px}table{border-collapse:collapse;width:100%;font-size:14px}th,td{padding:12px 10px;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}th{background:var(--tint);font-weight:650;white-space:nowrap}td.numeric{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}.stocks{min-width:1800px}.stocks .score-cell{font-variant-numeric:tabular-nums;white-space:nowrap}.stocks .score-gap{color:#852d25;max-width:190px;font-size:13px}.stocks .score-unmodeled{color:var(--muted);font-size:13px}.stocks .identity{min-width:125px}.stocks .identity strong{display:block}.stocks .reason{min-width:170px;max-width:220px;font-size:13px;color:var(--muted)}.positive{color:var(--wine)}.negative{color:var(--green)}.missing{color:#767973;font-size:13px}.stock-meta{font-size:12px;color:var(--muted)}.group-table{min-width:880px}.empty{text-align:center;padding:38px 20px;background:var(--tint);border-radius:10px}.pagination{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;margin-top:18px}.pagination .actions{display:flex;gap:10px}summary{cursor:pointer;font-weight:650}details p,details li{font-size:15px}.small{font-size:13px}.group-scroll{max-height:650px}.group-table th{position:sticky;top:0}.count{font-variant-numeric:tabular-nums}.hidden,[hidden]{display:none!important}footer{font-size:14px}
 .direction-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:20px}.direction-card{padding:22px;border:1px solid var(--line);border-top:3px solid var(--wine);border-radius:8px}.direction-card h3{font-size:26px;margin:5px 0}.story{font-size:19px}.factors{margin:20px 0}.factors>div{display:grid;grid-template-columns:34px 1fr;gap:10px;margin:12px 0}.factors dt{font-size:22px;color:var(--wine);font-weight:bold}.factors dd{margin:0}.research-details>summary{padding:22px;margin-bottom:20px;background:var(--tint);border:1px solid var(--line);border-radius:10px}.direction-card small{color:var(--muted)} .factors dd{display:grid;gap:5px}.factor-status{width:max-content;padding:2px 7px;border-radius:999px;font-size:12px;font-weight:700}.factor--positive .factor-status{background:#e5f2e8;color:#245a32}.factor--qualified .factor-status{background:#efe7d6;color:#74552e}.factor--pending .factor-status{background:#eee;color:#555}.factor--negative .factor-status{background:#f6deda;color:#852d25}.factor--na .factor-status{background:#e8e8e8;color:#666}.factor-sources{font-size:12px;color:var(--muted)}.factor-sources summary{font-weight:500}.factor-sources ul{margin:4px 0;padding-left:18px}.factor-sources code{white-space:normal;overflow-wrap:anywhere}.coverage-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin:18px 0}.coverage-stats .stat{min-width:0}.official-names{margin:16px 0 20px}.official-names summary{padding:12px 14px;background:var(--tint);border-radius:8px}.official-name-list{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px 18px;padding:0;list-style:none}.official-name-list li{display:flex;justify-content:space-between;gap:8px;border-bottom:1px solid var(--line);padding:6px 0;min-width:0}.official-name-list b{overflow-wrap:anywhere}.official-name-list span{color:var(--muted);font-size:13px;white-space:nowrap} @media(max-width:760px){.direction-grid{grid-template-columns:1fr}.direction-card{padding:16px}header,main,footer{padding:22px 14px}section{padding:17px}.filters{grid-template-columns:1fr 1fr}.lead{font-size:18px}.stocks{min-width:0}.stocks thead{display:none}.stocks,.stocks tbody,.stocks tr,.stocks td{display:block}.stocks tr{padding:12px 10px;border-bottom:2px solid var(--line)}.stocks td{border:0;display:grid;grid-template-columns:43% minmax(0,1fr);gap:12px;padding:5px 0;overflow-wrap:anywhere;min-width:0;max-width:none;white-space:normal;text-align:right}.stocks td:before{content:attr(data-label);text-align:left;color:var(--muted);font-size:13px}.stocks td.identity{display:block;text-align:left;border-bottom:1px solid var(--line);padding:4px 0 10px;margin-bottom:8px;font-size:17px}.stocks td.identity:before{display:none}.stocks td.identity strong{display:inline;margin-right:8px}.stocks td.reason{text-align:left;font-size:13px}.stocks td.reason:before{font-size:13px}.stat{flex:1;min-width:120px;padding:10px}.pagination{align-items:flex-start}.scroller.stock-scroll{overflow:visible;border:0}.toolbar label{width:100%}.toolbar select{flex:1;min-width:0}h2{font-size:25px}.coverage-stats{grid-template-columns:1fr 1fr}.official-name-list{grid-template-columns:1fr 1fr}}
@media(max-width:400px){.filters{grid-template-columns:1fr}.filters label{font-size:14px}.pagination .actions{width:100%}.pagination button{flex:1}.stats{gap:8px}.stat{min-width:100px}nav a{font-size:15px}}
</style></head><body>
<header><p class="eyebrow">全市場觀察器 · 課後更新版</p><h1>先找故事的改變，<br>再用三把尺量價格。</h1><p class="lead">${stocks.length.toLocaleString('en-US')} 檔上市、上櫃普通股，作為市場底圖，再拆成20個研究方向。先讀轉機、缺貨、漲價、財報的故事，再看哪些個股已完成估值。</p><p>全市場底稿行情截至 <b>${dated(manifest.as_of)}</b>，底稿整理於 <b>${dated(manifest.research_date)}</b>；20方向估值價採 <b>${scoreInput.price_date}</b> 收盤，第四季事件另經原件複核。這是課後更新版的固定快照，和9/20當天講義的計分名單分開看。</p></header>
<main>${versionDeltaHtml}<section id="stories"><p class="eyebrow">買在故事，賣在實現 · 十月至十二月研究地圖</p><h2>以前不好，哪裡開始變好了？</h2><p class="lead">四因子滿分依序為 <b>20／16／14／10</b>，再加估值20與Q4催化20；分數用來安排研究順序；估值空間與籌碼另外核對。</p><div class="score-slot">${renderSelectionVerdict(scoredDirections)}${renderObserverScores(scoredDirections,scoreInput.price_date)}${renderNanyaResearch()}${refreshViscoCoverage(refreshNanyaConditionalCoverage(refreshNanyaCoverage(renderResearchCoverage())))}${renderCandidateComparison()}${renderOperatingComparison()}${renderNandianBridge()}${renderFinancialPb(applyCurrentValuationPolicy(valuationInput))}${refreshNanyaConditionalAnnual(renderNanyaAnnualComparison())}${renderNanyaConditional()}${renderViscoConditional()}${renderLowOrbitPending()}${renderCandidateBasket()}${renderUmtAnnualComparison()}${renderAsePriceComparison()}</div></section><details class="research-details" id="research-detail"><summary>展開全市場 ${stocks.length.toLocaleString('en-US')} 檔與 ${groups.length} 組分類的價格、財務底稿</summary><section id="stocks" aria-labelledby="stock-heading"><h2 id="stock-heading">個股觀察表</h2><div class="guide"><p><b>涵蓋全市場，不等於每家公司都已深入研究。</b>本表的研究狀態是「尚未逐股完成業務與估值審查」。數字提供查證線索，不是買進排序，也沒有估計未來兩三個月的報酬。</p></div>
<div class="filters"><label>搜尋股票代碼或名稱<input id="search" type="search" placeholder="例如：創意、視陽、3443" autocomplete="off"></label><label>市場<select id="market"><option value="">全部市場</option><option value="TWSE">上市</option><option value="TPEx">上櫃</option></select></label><label>官方產業分類<select id="industry"><option value="">全部分類</option></select></label><label>人工方向<select id="direction"><option value="">全部20方向／未列入</option></select></label><label>觀察期間<select id="window"><option value="5">5 個交易間隔</option><option value="20" selected>20 個交易間隔</option><option value="60">60 個交易間隔</option></select></label></div>
<div class="toolbar"><label>排序<select id="sort"><option value="score-desc" selected>研究總分：高到低</option><option value="valuation-desc">估值空間：高到低</option><option value="code-asc">股票代碼：小到大</option><option value="change-desc">還原價格變動：高到低</option><option value="change-asc">還原價格變動：低到高</option><option value="common-desc">對共同基準差值：高到低</option><option value="revenue-desc">八月營收年增率：高到低</option><option value="margin-desc">第二季營益率：高到低</option></select></label><button id="reset" type="button">重設篩選</button></div>
<p id="window-caption" class="note"></p><div id="counts" class="stats" aria-live="polite"></div>
<p class="note"><b>先看研究分數：</b>下列轉、缺、漲、財、估值空間、Q4催化、待驗／反向因子與重大缺口、總分，只填在已有研究評分的代表股；同方向其他公司不共用代表股分數，未研究顯示「未建模」。收盤價與共同基準差值保留在後段，作為可展開的價格統計，不是共同基準排名。</p>
<div class="scroller stock-scroll"><table class="stocks" aria-label="股票觀察結果"><thead><tr><th>股票</th><th>人工方向／評分狀態</th><th>轉</th><th>缺</th><th>漲</th><th>財</th><th>估值空間</th><th>Q4催化</th><th>待驗／反向因子與重大缺口</th><th>總分</th><th>收盤價（元）</th><th>還原價格變動</th><th>對共同基準差值</th><th>對自身市場差值</th><th>八月營收年增</th><th>第二季營益率</th><th>第二季改善線索</th><th>資料說明</th></tr></thead><tbody id="stock-body"></tbody></table></div><div id="empty" class="empty" hidden>沒有符合條件的股票。可以縮短關鍵字，或重設市場與產業。</div>
<div class="pagination"><span id="page-label" class="count" aria-live="polite"></span><div class="actions"><button id="prev" type="button">上一頁</button><button id="next" type="button">下一頁</button></div></div></section>
<section id="industries"><h2>全市場怎麼拆成研究方向</h2><div class="coverage-stats" aria-label="全市場研究層次"><div class="stat"><b>${stocks.length.toLocaleString('en-US')}</b><span>上市、上櫃普通股</span></div><div class="stat"><b>${groups.length}</b><span>市場 × 官方分類組</span></div><div class="stat"><b>${mappedDirectionCount}</b><span>已映射研究方向</span></div><div class="stat"><b>${scoredCompanyCount}</b><span>已評分代表股</span></div><div class="stat"><b>${valuationComparableCount}</b><span>估值可比</span></div></div><p>1,975 檔先按上市、上櫃與官方產業形成 60 組；兩個市場的同名分類去重後是 34 種。目前由股票的實際 direction 映射到 ${mappedDirectionCount} 個研究方向，20 個方向中有 ${scoredCompanyCount} 家代表股完成評分，其中 ${valuationComparableCount} 家同時有可比且具可計算的估值空間。分數只代表該代表股，不是整個官方分類、同方向所有股票或全族群分數；未評分公司不以 0 分代替。</p><details class="official-names" open><summary>34 種官方產業名稱與所在市場</summary><ul class="official-name-list">${officialNameList}</ul></details><h3>全部 ${groups.length} 組官方分類</h3><p>上市與上櫃分開呈現。下表固定顯示全部分類，跟著上方的觀察期間切換。</p><p class="note">中位數與上漲比例按個股等權計算。有效數是有足夠資料可算的公司數，分母仍保留整組股票；少量成員與大族群的廣度不能視為同樣穩健。</p><div class="scroller group-scroll" tabindex="0" role="region" aria-label="全部官方產業分類，可水平或垂直捲動"><table class="group-table"><thead><tr><th>市場／產業</th><th>已映射研究方向</th><th>已評分公司</th><th>價格有效／母體</th><th>還原變動中位數</th><th>上漲／價格有效</th><th>共同差值中位數</th><th>高於共同基準／有效</th><th>毛利與營益率皆改善／財務有效／母體</th></tr></thead><tbody id="group-body"></tbody></table></div></section>
<section id="method"><h2>看完數字，下一步要查什麼？</h2><details open><summary>把資料用在正確的問題上</summary><ul><li><b>還原價格變動：</b>避免把配股、分割等造成的價格變化誤認為大漲大跌；此處沒有宣稱精確的股息再投資報酬。</li><li><b>共同基準：</b>所有股票皆對加權報酬指數，方便跨市場觀察；自身基準則是上市對加權、上櫃對櫃買報酬指數。股票跌得比市場少，也可能有正差值，並不代表股票上漲。</li><li><b>營收：</b>八月比去年八月；營益率是 2026 年第二季單季。金融業的收入定義與製造業不同，不能只按同一欄高低判斷誰的生意更好。</li><li><b>改善線索：</b>第二季毛利額與營益率是否同時高於第一季；金融另看歸屬母公司淨利變化。這只是季與季的變化，還要查季節性、匯率、一次性項目，以及預期是否已反映。</li><li><b>缺資料：</b>上市未滿觀察期、端點沒有成交價、還原價缺漏等情況，都保留在全表。財務欄沒有值也不代表公司沒有獲利。</li></ul></details><p>從這裡找到想研究的公司，再回到課後教材問：轉機、缺貨、漲價、財報，哪一項有新的證據？獲利如何變化？目前價格反映了多少？</p><p class="note">來源：交易所與櫃買中心的普通股身份、官方產業、月營收；FinMind 行情與單季財務。歷史公司行動已納入供應商還原價格。個別原始公告與深入分析請見課後研究室。本頁不包含原始資料檔，也不會自行更新。</p></section></details></main>
<footer>韭菜之聲 × 理財好望角</footer>
<script type="application/json" id="observer-data">${json}</script>
<script>
(()=>{'use strict';
const D=JSON.parse(document.getElementById('observer-data').textContent), $=id=>document.getElementById(id), state={page:1};
const e=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const valid=x=>typeof x==='number'&&Number.isFinite(x), num=x=>valid(x)?x.toLocaleString('zh-TW',{minimumFractionDigits:2,maximumFractionDigits:2}):'未能計算';
const pct=x=>valid(x)?'<span class="'+(x>0?'positive':x<0?'negative':'')+'">'+(x>0?'+':'')+num(x)+'%</span>':'<span class="missing">未能計算</span>';
const pp=x=>valid(x)?(x>0?'+':'')+num(x)+' 百分點':'<span class="missing">未能計算</span>';
const scoreValue=(score,key)=>score&&valid(score.breakdown?.[key])?num(score.breakdown[key]):'<span class="score-unmodeled">'+(score?'缺資料':'未評分')+'</span>';
const scoreSpace=score=>score?(valid(score.valuationSpace)?(score.valuationSpace>0?'+':'')+num(score.valuationSpace)+'%<small class="muted"> · '+e(score.valuationPriceDate)+'</small>':'<span class="score-unmodeled">缺估值</span>'):'<span class="score-unmodeled">未評分</span>';
const scoreGap=score=>score?([...(score.factorGaps||[]).map(x=>x.label),...(score.majorGaps||[])].map(e).join('、')||'—'):'<span class="score-unmodeled">未評分</span>';
const scoreTotal=score=>score?num(score.total)+'/100':'<span class="score-unmodeled">未評分</span>';
const m=x=>x==='TWSE'?'上市':'上櫃';
const dated=x=>x+'（星期'+'日一二三四五六'[new Date(x+'T00:00:00Z').getUTCDay()]+'）';
const reasons={listed_after_window_start:'上市未滿觀察期間',no_actual_start_close:'起點沒有實際收盤價',no_actual_end_close:'終點沒有實際收盤價',no_adjusted_start_close:'缺起點還原價',no_adjusted_end_close:'缺終點還原價'};
const td=(label,body,cls='')=>'<td data-label="'+e(label)+'" class="'+cls+'">'+body+'</td>';
function directionOptions(){const old=$('direction').value;const ds=[...new Set(D.stocks.map(s=>s.direction))].sort((a,b)=>a.localeCompare(b,'zh-Hant'));$('direction').innerHTML='<option value="">全部20方向／未列入</option>'+ds.map(x=>'<option value="'+e(x)+'">'+e(x)+'</option>').join('');if(ds.includes(old))$('direction').value=old;}
function industryOptions(){const market=$('market').value, old=$('industry').value; const gs=D.groups.filter(g=>!market||g.market===market);$('industry').innerHTML='<option value="">全部分類</option>'+gs.map(g=>'<option value="'+e(g.key)+'">'+m(g.market)+'・'+e(g.name)+'（'+g.n+'）</option>').join('');if(gs.some(g=>g.key===old))$('industry').value=old;}
function render(){const w=$('window').value,query=$('search').value.trim().toLocaleLowerCase(),market=$('market').value,industry=$('industry').value,direction=$('direction').value;
let rows=D.stocks.filter(s=>(!query||(s.code+' '+s.name).toLocaleLowerCase().includes(query))&&(!market||s.market===market)&&(!industry||s.group===industry)&&(!direction||s.direction===direction));
const sort=$('sort').value,[key,dir]=sort.split('-');rows.sort((a,b)=>{if(key==='code')return a.code.localeCompare(b.code);if(key==='score'||key==='valuation'){const av=key==='score'?a.score?.total:a.score?.valuationSpace,bv=key==='score'?b.score?.total:b.score?.valuationSpace;if(!valid(av))return !valid(bv)?a.code.localeCompare(b.code):1;if(!valid(bv))return -1;return bv-av||a.code.localeCompare(b.code);}const av=key==='revenue'?a.revenue:key==='margin'?a.margin:a.windows[w][key],bv=key==='revenue'?b.revenue:key==='margin'?b.margin:b.windows[w][key];if(!valid(av))return !valid(bv)?a.code.localeCompare(b.code):1;if(!valid(bv))return -1;return (dir==='desc'?bv-av:av-bv)||a.code.localeCompare(b.code);});
const total=rows.length,pages=Math.max(1,Math.ceil(total/50));state.page=Math.min(state.page,pages);const shown=rows.slice((state.page-1)*50,state.page*50);const v=rows.filter(s=>valid(s.windows[w].change)).length;
$('counts').innerHTML=[['符合條件',total+' 檔'],['已評分',rows.filter(s=>s.score).length+' 家'],['未評分',rows.filter(s=>!s.score).length+' 家'],['價格有效',v+' / '+total],['價格缺漏',(total-v)+' 檔']].map(([label,value])=>'<div class="stat"><b>'+value+'</b><span>'+label+'</span></div>').join('');
const b=D.windows[w];$('window-caption').textContent=w+' 個交易間隔：'+dated(b.start)+' → '+dated(b.end)+'（需要兩端及 '+(Number(w)+1)+' 個共同市場日期）。';
$('stock-body').innerHTML=shown.map(s=>{const z=s.windows[w];let improve='';if(s.financial){improve=valid(s.profitDelta)?(s.profitDelta>0?'歸母淨利增加':'歸母淨利未增加'):'歸母淨利未能計算';}else{improve=valid(s.grossDelta)&&valid(s.marginDelta)?(s.grossDelta>0&&s.marginDelta>0?'毛利額、營益率皆提高':'兩項未同時提高'):'改善線索未能計算';}
const notes=z.missing.map(r=>reasons[r]||'資料不足');if(z.observed<z.expected)notes.push('期間有收盤價 '+z.observed+'/'+z.expected+' 日');if(s.financial)notes.push('金融收入口徑另辨');if(z.absoluteSensitive)notes.push('原始／還原價格方向不同');if(z.relativeSensitive)notes.push('相對方向對調整口徑敏感');if(z.largeAdjustment)notes.push('公司行動影響較大，需查公告');
const q=s.score;return '<tr data-code="'+e(s.code)+'">'+td('股票','<strong>'+e(s.code)+' '+e(s.name)+'</strong><span class="stock-meta">'+m(s.market)+'・'+e(s.industry)+'</span>','identity')+td('人工方向／評分狀態',e(s.direction)+(q?' · 已評分代表股':' · 未評分'))+td('轉',scoreValue(q,'轉'),'score-cell numeric')+td('缺',scoreValue(q,'缺'),'score-cell numeric')+td('漲',scoreValue(q,'漲'),'score-cell numeric')+td('財',scoreValue(q,'財'),'score-cell numeric')+td('估值空間',scoreSpace(q),'score-cell numeric')+td('Q4催化',q?scoreValue(q,'catalyst'):'<span class="score-unmodeled">未評分</span>','score-cell numeric')+td('待驗／反向因子與重大缺口',scoreGap(q),'score-gap')+td('總分',scoreTotal(q),'score-cell numeric')+td('收盤價（元）',valid(s.close)?num(s.close):'<span class="missing">未能計算</span>','numeric')+td('還原價格變動',pct(z.change),'numeric change')+td('對共同基準',pp(z.common),'numeric')+td('對自身市場',pp(z.own),'numeric')+td('八月營收年增',pct(s.revenue),'numeric')+td('第二季營益率',pct(s.margin),'numeric')+td('第二季改善',e(improve))+td('資料說明',notes.length?notes.map(e).join('；'):'起訖價格可計算','reason')+'</tr>';}).join('');
$('empty').hidden=total!==0;$('page-label').textContent=total?'第 '+state.page+' / '+pages+' 頁 · 顯示 '+((state.page-1)*50+1)+'–'+Math.min(state.page*50,total)+' / '+total+' 檔':'0 檔符合條件';$('prev').disabled=state.page===1||!total;$('next').disabled=state.page===pages||!total;
$('group-body').innerHTML=D.groups.map(g=>{const v=g.windows[w],a=v.change,c=v.common;return '<tr>'+td('市場／分類',m(g.market)+'・'+e(g.name))+td('已映射研究方向',g.mappedDirections.length?g.mappedDirections.map(e).join('、'):'未映射')+td('已評分公司',g.scoredCompanies.length?g.scoredCompanies.map(s=>e(s.name)+' '+e(s.code)+'：'+s.total+'分').join('；'):'未建模')+td('價格有效／母體',a.valid_n+' / '+g.n,'numeric')+td('還原變動中位數',pct(a.median),'numeric')+td('上漲／有效',a.positive_n+' / '+a.valid_n+(a.valid_n?'（'+num(a.positive_pct)+'%）':''),'numeric')+td('共同差值中位數',pp(c.median),'numeric')+td('高於共同基準／有效',c.positive_n+' / '+c.valid_n,'numeric')+td('改善／財務有效／母體',g.financialImprovedN+' / '+g.financialN+' / '+g.n,'numeric')+'</tr>';}).join('');}
$('search').addEventListener('input',()=>{state.page=1;render();});for(const id of ['market','industry','direction','window','sort'])$(id).addEventListener('change',()=>{state.page=1;if(id==='market')industryOptions();directionOptions();render();});$('reset').addEventListener('click',()=>{$('search').value='';$('market').value='';industryOptions();$('direction').value='';directionOptions();$('industry').value='';$('window').value='20';$('sort').value='score-desc';state.page=1;render();});$('prev').addEventListener('click',()=>{state.page--;render();$('stock-heading').scrollIntoView({block:'start'});});$('next').addEventListener('click',()=>{state.page++;render();$('stock-heading').scrollIntoView({block:'start'});});industryOptions();directionOptions();render();
for(const a of document.querySelectorAll('a[href="#industries"],a[href="#method"]'))a.addEventListener('click',()=>{$('research-detail').open=true;});
})();
</script></body></html>`;
if (/claude\.ai\/|private-artifact|\/Users\/|Bearer |source_hashes|raw_sha256/.test(html)) throw new Error('Private data or raw metadata leaked');
fs.mkdirSync(path.dirname(target), {recursive:true});
fs.writeFileSync(target, html);
console.log(JSON.stringify({output:path.relative(process.cwd(),target),stocks:stocks.length,groups:groups.length,bytes:Buffer.byteLength(html),sha256:crypto.createHash('sha256').update(html).digest('hex')}));
