import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
const dataFile=path.resolve(import.meta.dirname,'../q4-selection-20260917/proof-extension/research-coverage-status.json');
const repo=path.resolve(import.meta.dirname,'../../../../..');
const asePath='lecture/新手投資講座/完整備課網站驗收/2026-09-20-R82/research/ase/ase-model-output.json';
function readCoverageSource(source) {
 if (source !== asePath) return fs.readFileSync(path.join(repo,source));
 const p4=process.env.JCV_COURSES_REPO || '/Volumes/JCV-Projects/app/jcv-courses';
 const commit='334e73dae8b903722361da59bd8a52220c180a40';
 try {
  return execFileSync('git',['--no-lazy-fetch','-C',p4,'show',`${commit}:${source}`],{stdio:['ignore','pipe','pipe']});
 } catch (error) {
  throw new Error(`Missing pinned P4 source ${commit}:${source}; set JCV_COURSES_REPO to a local checkout with that commit`,{cause:error});
 }
}
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const labels={operating_model:'已建營運模型',conditional_bridge:'條件試算',annual_estimate_bridge:'年度預估換算',alternate_valuation:'淨值估價',unmodeled:'待建盈利模型'};
const notes={先進封裝:'台積電已有條件試算；日月光另有四季盈利模型，兩家公司分開看。',ABF載板:'欣興先扣掉一次性業外，再用營收與利潤假設試算；南電、景碩另查。','重電／電網':'華城按增資後股數計算；訂單何時出貨、驗收，決定何時變成獲利。',金融:'凱基金以淨值、ROE與獲利品質比較，採用金融業適合的估價方式。','醫材／隱形眼鏡':'視陽將兩家券商年度預估各自換成同一期間，仍要補季度營運拆解。',塑化:'南亞目前保留轉機觀察，還要拆電子材料、塑化與權益法獲利。',低軌衛星:'昇達科已有試算，併購收入、少數股權與一次性補償需要分開確認。'};
function verifySources(value){
 if(!value||typeof value!=='object')return;
 if(value.path&&value.sha256){const bytes=readCoverageSource(value.path);if(crypto.createHash('sha256').update(bytes).digest('hex')!==value.sha256)throw Error(`coverage source changed: ${value.path}`);}
 for(const child of Object.values(value))verifySources(child);
}
export function renderResearchCoverage(){
 const data=JSON.parse(fs.readFileSync(dataFile,'utf8'));
 if(data.directions.length!==7||new Set(data.directions.map(x=>x.direction)).size!==7)throw Error('Expected seven distinct supplemental research directions');
 verifySources(data.directions);
 return `<section id="research-coverage" class="score-overview"><h2>這七個方向，研究做到哪一步？</h2><p>已登記的14家公司之外，這裡還有條件試算、淨值估價與額外公司研究。把進度攤開看，就知道下一步該補哪個數字。</p><div class="score-card-grid">${data.directions.map(row=>{if(!labels[row.category]||!notes[row.direction])throw Error('Unknown coverage category or direction');return `<article class="score-card" data-coverage-direction="${esc(row.direction)}"><p class="score-eyebrow">${esc(labels[row.category])}</p><h3>${esc(row.direction)}｜${esc(row.representative)}</h3><p>${esc(notes[row.direction])}</p>${(row.additional_company_models||[]).map(x=>`<p><b>${esc(x.company)}：</b>四季基準EPS ${Number(x.eps.value).toFixed(2)}元，前瞻倍數仍待選定；獨立列為課後加讀，不加到台積電評分。</p>`).join('')}</article>`}).join('')}</div></section>`;
}
