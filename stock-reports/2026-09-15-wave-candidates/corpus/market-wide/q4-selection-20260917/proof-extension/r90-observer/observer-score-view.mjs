import {renderScoreOverview} from '../../../pipeline/score-view.mjs';
const labels={deep:'本輪原件覆核',sweep:'既有證據',blocked:'原件待補'};
const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function renderObserverScores(rows,priceDate){
 const counts={deep:0,sweep:0,blocked:0};
 for(const row of rows){if(row.evidence_depth?.scope!=='Q4催化'||!labels[row.evidence_depth.status])throw Error('Missing Q4 evidence coverage');counts[row.evidence_depth.status]++;}
 let html=renderScoreOverview(rows)
 .replace('價格基準：2026-09-16（Wed）',`價格基準：${esc(priceDate)}`)
 .replace('同分並列，依原id順序。','取符合條件的前3名，同分並列，依原id順序。')
 .replaceAll('產業先評分，進場再看籌碼。','分數用來安排研究順序；估值空間與籌碼另外核對。')
 .replaceAll('<b>優先名單</b>','<b>研究順序</b>');
 const coverage=`<p class="score-coverage"><b>Q4催化證據覆蓋：</b>${labels.deep} ${counts.deep} 個方向 · ${labels.sweep} ${counts.sweep} 個方向 · ${labels.blocked} ${counts.blocked} 個方向。缺證扣分並列重大缺口；分數未作勝率校準。</p>`;
 const anchor='<div class="score-table-wrap">';
 if(!html.includes(anchor))throw Error('Score table anchor changed');
 html=html.replace(anchor,coverage+anchor);
 for(const row of rows){
  const needle=`<p class="score-eyebrow">${esc(row.direction)}</p>`;
  if(!html.includes(needle))throw Error('Score card anchor changed');
  html=html.replace(needle,`<p class="score-eyebrow">${esc(row.direction)} · Q4${labels[row.evidence_depth.status]}</p>`);
 }
 return html;
}
