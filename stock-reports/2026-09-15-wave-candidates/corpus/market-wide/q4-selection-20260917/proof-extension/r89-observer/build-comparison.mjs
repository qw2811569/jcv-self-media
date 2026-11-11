import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {renderScoreOverview,SCORE_CSS} from '../../../pipeline/score-view.mjs';
import {scoreDirections} from '../../../pipeline/score-engine.mjs';
const out=path.dirname(fileURLToPath(import.meta.url));
const root=path.resolve(out,'../../..');
const inputPath=path.join(root,'pipeline/direction-score-inputs.json');
const pricePath=path.join(out,'../r72-fixed-model-reprice-20260918.json');
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const input=read(inputPath),prices=read(pricePath),next=structuredClone(input);
const financialPbPath=path.join(out,'../r103-financial-pb/comparison.json');
const financialPb=read(financialPbPath);
if(financialPb.price_date!=='2026-09-18(Fri)'||financialPb.subject?.code!=='2883')throw Error('financial PB comparison must be the 2026-09-18 2883 subject');
const sameDatePb=financialPb.rows.find(row=>row.code==='2882');
if(!sameDatePb||!Number.isFinite(sameDatePb.conditional_price))throw Error('missing same-date 2882 PB comparison');
const verifiedPrices=new Map();
for(const source of Object.values(prices.price_sources_20260918)){
 const raw=fs.readFileSync(source.path);
 if(crypto.createHash('sha256').update(raw).digest('hex')!==source.raw_sha256)throw Error('official raw hash mismatch');
 const data=JSON.parse(raw);
 if(data.date!=='20260918')throw Error('official date mismatch');
 for(const table of data.tables||[]){
  const fields=table.fields||[];
  const codeIndex=fields.findIndex(x=>x==='證券代號'||x==='代號');
  const closeIndex=fields.findIndex(x=>x==='收盤價'||x==='收盤');
  if(codeIndex<0||closeIndex<0)continue;
  for(const row of table.data||[])verifiedPrices.set(String(row[codeIndex]),Number(String(row[closeIndex]).replaceAll(',','')));
 }
}
const byCode=new Map(prices.models.map(r=>[r.code,r]));
const labels={adopted_same_window_base:'同窗模型基準價',conditional_model:'條件模型價',adopted_comparable_base:'PB比較價',external_target_reference:'外部目標價參考',target_missing:'估值待補'};
const evidence=[];
for(const row of next.directions){
 const code=String(row.representative.code),p=byCode.get(code);
 if(!p||p.new_price_date!=='2026-09-18(Fri)'||!p.price_evidence?.matched)throw Error('missing verified price '+code);
 if(verifiedPrices.get(code)!==p.new_price)throw Error('official close mismatch '+code);
 if(!Object.hasOwn(labels,p.target_class))throw Error('unknown target class '+p.target_class);
 const v=row.valuation;
 v.originalBasis=v.basis;
 v.priceDate=p.new_price_date;
 if(p.target==null){v.baseUpsidePct=null;v.comparable=false;v.basis='同窗估值待補';}
 else {
  if(!(p.new_price>0)||!Number.isFinite(p.target))throw Error('invalid valuation '+code);
  const space=(p.target/p.new_price-1)*100;
  if(Math.abs(space-p.new_upside_pct)>1e-8)throw Error('reprice mismatch '+code);
  v.baseUpsidePct=space;
  let numerator;
  if(p.kind==='pb_comparable_base'&&Math.abs(sameDatePb.conditional_price-p.target)>1e-8)throw Error('PB numerator mismatch');
  if(p.kind==='pb_comparable_base')numerator=`同日國泰金PB：${sameDatePb.peer_close.toFixed(2)} ÷ ${sameDatePb.peer_reference_bps.toFixed(2)} ≈ ${p.multiple.toFixed(4)}倍；凱基金每股參考淨值25.28 × ${p.multiple.toFixed(4)} ≈ ${p.target.toFixed(2)}元`;
  else if(Number.isFinite(p.eps)&&Number.isFinite(p.multiple))numerator=`同窗EPS ${p.eps.toFixed(2)} × ${p.multiple.toFixed(2)}倍 ≈ ${p.target.toFixed(2)}元`;
  else if(p.target_class==='external_target_reference')numerator=`外部來源：${p.source}`;
  else throw Error('missing numerator '+code);
  v.basis=`${labels[p.target_class]}：${numerator}；${p.target.toFixed(2)} ÷ 2026-09-18(Fri)收盤 ${p.new_price.toFixed(2)} − 1 ≈ ${space.toFixed(2)}%`;
 }
 row.headline=row.headline.replace(/(基準估值空間|同窗情境估值空間|同窗情境空間)[+-]?\d+(?:\.\d+)?%/g,(_,label)=>`${label}${v.baseUpsidePct.toFixed(2)}%（9/18）`).replace('9/16現價','9/18收盤價');
 evidence.push({code,target:p.target,close:p.new_price,targetClass:p.target_class,priorComparable:input.directions.find(r=>r.id===row.id).valuation.comparable,source:p.source,priceEvidence:p.price_evidence});
}
next.price_date='2026-09-18(Fri)';
next.status='RESEARCH_ONLY_PENDING_REVIEW';
next.rubric_price_policy='沿用9/16版評分門檻與因子證據，僅將估值價格基準改成2026-09-18(Fri)；原始basis保存於originalBasis。';
const modelDifferences=next.directions.flatMap(row=>{
 const before=input.directions.find(r=>r.id===row.id),p=byCode.get(String(row.representative.code));
 if(p.target==null||before.valuation.baseUpsidePct==null)return [];
 const sameOldPriceSpace=(p.target/p.old_price-1)*100;
 return Math.abs(sameOldPriceSpace-before.valuation.baseUpsidePct)>0.005000001?[{code:p.code,company:p.name,scoreInputSpace:before.valuation.baseUpsidePct,comparisonModelSpaceAtOldPrice:sameOldPriceSpace,source:p.source,reason:'模型版本或價格基準不同，需逐項核對；本輪不能描述成只換收盤價'}]:[];
});
const old=scoreDirections(input),current=scoreDirections(next);
const changes=current.map(r=>{const a=old.find(o=>o.id===r.id);return {direction:r.direction,company:r.representative,totalBefore:a.total,totalAfter:r.total,rankBefore:a.rank,rankAfter:r.rank,valuationBefore:a.valuation.baseUpsidePct,valuationAfter:r.valuation.baseUpsidePct,valuationScoreBefore:a.breakdown.valuation,valuationScoreAfter:r.breakdown.valuation};});
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
fs.writeFileSync(path.join(out,'observer-score-inputs.json'),JSON.stringify(next,null,2)+'\n');
fs.writeFileSync(path.join(out,'comparison.json'),JSON.stringify({status:next.status,sourceHashes:{input:sha(inputPath),prices:sha(pricePath)},priceDate:next.price_date,method:'固定因子、催化與估值資格，採用R72比較表模型價與9/18官方收盤重算空間；模型差異獨立列出待互審。缺目標價取消估值可比資格；不修改課程來源與發布教材。',changes,modelDifferences,evidence},null,2)+'\n');
console.log(JSON.stringify(changes.filter(r=>r.totalBefore!==r.totalAfter||r.rankBefore!==r.rankAfter),null,2));

fs.writeFileSync(path.join(out,'observer-preview.html'),`<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>全市場產業地圖｜9月18日同日重算研究</title><style>body{background:#f6f2e8;color:#203b35;font-family:system-ui,sans-serif;margin:0;padding:clamp(16px,4vw,52px);max-width:1280px;margin:auto}h1{font-size:clamp(28px,4vw,44px)}${SCORE_CSS}</style><h1>20 個產業方向，同一天重新比較</h1><p>價格基準：2026-09-18(Fri)。本頁為互審中的獨立研究，課堂講稿與簡報維持 R88。</p>${renderScoreOverview(current).replace('價格基準：2026-09-16（Wed）',`價格基準：${next.price_date}`).replace('同分並列，依原id順序。','取符合條件的前3名，同分並列，依原id順序。')}</html>`);
