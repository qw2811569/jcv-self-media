import fs from 'node:fs';
import crypto from 'node:crypto';
import {scoreDirections,topWithTies} from '../../../pipeline/score-engine.mjs';
const base=new URL('../r89-observer/observer-score-inputs.json',import.meta.url);
const source=new URL('../r89-nanya/factor-evidence-review.json',import.meta.url);
const data=JSON.parse(fs.readFileSync(base,'utf8'));
const evidence=JSON.parse(fs.readFileSync(source,'utf8'));
const row=data.directions.find(x=>x.representative.code==='1303');
if(evidence.factor_subtotal!==52)throw Error('Unreviewed Nanya factor revision');
for(const item of evidence.factors){
 row.factors[item.factor]={level:item.level,reason:item.paraphrase,sources:[`https://www.npc.com.tw/npcfile/public/report/${item.source==='2026h1.pdf'?'finreport/20260814172944001.pdf':'premat/20260910134353986.pdf'}#page=${item.pdf_pages[0]}`],evidencePeriod:item.period,note:item.boundary};
}
row.catalyst={event:true,dated:true,profitLink:false,reason:'公司列2026年10月離型膜兩套、軟質膠布預計投產；有事件與月份，新增獲利仍待量化。',sources:['https://www.npc.com.tw/npcfile/public/report/premat/20260910134353986.pdf#page=14']};
row.headline='電子材料升級、Q2獲利改善；10月離型膜與軟質膠布計畫投產。';
row.valuation={...row.valuation,baseUpsidePct:null,comparable:false,basis:'同窗估值待補：電子材料四季量價、南亞科與其他轉投資收益、稅負及股數。'};
const kgiSource=new URL('../r90-q4-audit/group-c/research.json',import.meta.url);
const kgiResearch=JSON.parse(fs.readFileSync(kgiSource,'utf8')).companies.find(x=>x.ticker==='2883');
if(kgiResearch?.q4_assessment?.event!==true||kgiResearch.q4_assessment.dated!==true||kgiResearch.q4_assessment.profitLink!==false)throw Error('KGI research verdict changed; review before adopting');
const kgi=data.directions.find(x=>x.representative.code==='2883');
kgi.catalyst={event:true,dated:true,profitLink:false,reason:'中華開發資本的參號大健康基金與NexGen Fund II列2026 Q4籌資窗口；管理費與獲利貢獻未揭露。',sources:['https://www.irpro.co/2883/events/231/CH/20260831140317-1.pdf#page=35']};
kgi.headline='兩項基金籌資計畫落在Q4窗口；先看募資進度，再看管理費與收益貢獻。';
// Scope is Q4 catalyst evidence, not a claim of complete company research.
const reviewed=new Set(['3037','1303','2883','2344','3661','2330','2404','2327','3491','3029','6782']);
const sourceGaps=new Set(['6781','1519']);
for(const direction of data.directions){
 const code=direction.representative.code;
 direction.evidence_depth={scope:'Q4催化',status:sourceGaps.has(code)?'blocked':reviewed.has(code)?'deep':'sweep'};
}
data.status='PROPOSED_PENDING_Q4_REVIEW';
const scores=scoreDirections(data),n=scores.find(x=>x.representative.code==='1303');
const k=scores.find(x=>x.representative.code==='2883');
const priority=topWithTies(scores.filter(x=>!x.majorGaps.length&&x.breakdown.valuation>0));
// Regression guards for this reviewed proposal, not independent proof of the rubric.
// Independent recalculation is recorded in r90-q4-audit/claude-review.md (Group B).
// Updating these expected values requires a fresh evidence/rubric review.
if(n.total!==66||!n.majorGaps.includes('缺同窗估值')||priority.some(x=>x.representative.code==='1303'))throw Error('Proposal breaks valuation priority gate');
if(k.total!==24||priority.some(x=>x.representative.code==='2883'))throw Error('KGI proposal breaks low-upside priority gate');
const hash=url=>crypto.createHash('sha256').update(fs.readFileSync(url)).digest('hex');
fs.writeFileSync(new URL('proposed-score-inputs.json',import.meta.url),JSON.stringify(data,null,2)+'\n');
fs.writeFileSync(new URL('proposal.json',import.meta.url),JSON.stringify({status:data.status,hashes:{base:hash(base),evidence:hash(source),kgiEvidence:hash(kgiSource)},nanya:n,kgi:k,priority:priority.map(x=>x.representative),teachingFilesModified:false},null,2)+'\n');
console.log(JSON.stringify({nanya:{score:n.total,majorGaps:n.majorGaps},kgi:{score:k.total,majorGaps:k.majorGaps},bothPriorityEligible:false}));
