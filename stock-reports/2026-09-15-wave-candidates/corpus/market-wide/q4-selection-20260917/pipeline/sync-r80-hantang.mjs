import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const pipelineDir=path.dirname(fileURLToPath(import.meta.url));
const selectionDir=path.dirname(pipelineDir);
const marketWideDir=path.dirname(selectionDir);

function findRepo(start){
  let dir=start;
  while(path.dirname(dir)!==dir){
    if(fs.existsSync(path.join(dir,'docs/self-media')))return dir;
    dir=path.dirname(dir);
  }
  throw new Error(`repo root not found from ${start}`);
}

const repo=findRepo(pipelineDir);
const proofDir=path.join(selectionDir,'proof-extension');

export const defaultPaths={
  model:path.join(proofDir,'r80-hantang-model.json'),
  adapter:path.join(proofDir,'r80-hantang-contract.json'),
  comparison:path.join(proofDir,'latest-comparison.json'),
  pecModel:path.join(proofDir,'pec-common-window.json'),
  reprice:path.join(proofDir,'r72-fixed-model-reprice-20260918.json'),
  repriceMarkdown:path.join(proofDir,'r72-fixed-model-reprice-20260918.md'),
  scoreInput:path.join(marketWideDir,'pipeline/direction-score-inputs.json'),
  manifest:path.join(repo,'docs/self-media/lecture/新手投資講座/research-model-manifest.json'),
};

const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
const readJson=file=>JSON.parse(fs.readFileSync(file,'utf8'));
const writeJson=(file,value)=>fs.writeFileSync(file,`${JSON.stringify(value,null,2)}\n`);
const finite=(value,label)=>{
  const n=Number(value);
  if(!Number.isFinite(n))throw new Error(`${label} must be finite`);
  return n;
};
const close=(a,b,tolerance=1e-9)=>Math.abs(a-b)<=Math.max(tolerance,Math.abs(b)*1e-9);
const pct=value=>`${value>=0?'+':''}${value.toFixed(2)}%`;

function syncRepriceMarkdown(source,rows){
  const byCode=new Map(rows.map(row=>[String(row.code),row]));
  const seen=new Set();
  const output=source.split('\n').map(line=>{
    const match=line.match(/^\|(\d{4})\s/);
    if(!match||!byCode.has(match[1]))return line;
    const row=byCode.get(match[1]);
    const cells=line.split('|');
    if(cells.length!==10)throw new Error(`unexpected reprice markdown row shape for ${row.code}`);
    const roles=(row.coverage_roles??[]).join('、');
    const gaps=[...(row.q4??[]),...(row.gaps??[])];
    cells[2]=`${roles}<br>${row.target_class} · ${row.kind}`;
    cells[3]=row.old_price.toFixed(2);
    cells[4]=row.target.toFixed(4);
    cells[5]=row.new_price.toFixed(2);
    cells[6]=pct(row.new_upside_pct);
    cells[7]=gaps.length?gaps.join('；'):'無重大缺口';
    cells[8]=`\`${row.source}\``;
    seen.add(String(row.code));
    return cells.join('|');
  }).join('\n');
  const missing=[...byCode.keys()].filter(code=>!seen.has(code));
  if(missing.length)throw new Error(`reprice markdown rows missing: ${missing.join(', ')}`);
  return output;
}

function upsertInventory(inventory,file){
  const rel=path.relative(repo,file);
  const resolved=path.resolve(file);
  const matches=inventory.filter(item=>path.resolve(repo,item.path)===resolved);
  let row=matches[0];
  if(!row){row={path:rel};inventory.push(row);}
  else row.path=rel;
  for(const duplicate of matches.slice(1))inventory.splice(inventory.indexOf(duplicate),1);
  const bytes=fs.readFileSync(file);
  row.exists=true;
  row.sha256=sha256(bytes);
}

export function syncR80Hantang(paths=defaultPaths){
  const modelBytes=fs.readFileSync(paths.model);
  const model=JSON.parse(modelBytes);
  if(String(model.code)!=='2404')throw new Error(`expected model code 2404, got ${model.code}`);
  if(model.status!=='research_scenario_model_not_company_guidance')throw new Error(`unexpected model status ${model.status}`);
  if(model.price?.date!=='2026-09-16(Wed)')throw new Error(`unexpected price date ${model.price?.date}`);
  if(model.earnings_window?.label!=='2026H2–2027H1')throw new Error(`unexpected earnings window ${model.earnings_window?.label}`);
  if(model.PE?.quality!=='research')throw new Error(`Hantang multiple must remain research, got ${model.PE?.quality}`);

  const price=finite(model.price?.value,'price');
  const eps=finite(model.EPS?.base_unrounded,'EPS.base_unrounded');
  const pe=finite(model.PE?.value,'PE.value');
  const exactValue=eps*pe;
  const exactGap=(exactValue/price-1)*100;
  if(!close(Number(exactValue.toFixed(2)),finite(model.target?.value,'target.value'),0.005))throw new Error('target does not reproduce');
  if(!close(Number(exactGap.toFixed(2)),finite(model.upside?.pct,'upside.pct'),0.005))throw new Error('upside does not reproduce');
  const sourceGaps=model.major_gaps?.canonical_now;
  if(!Array.isArray(sourceGaps)||!sourceGaps.includes('缺Q4事件'))throw new Error('source model no longer preserves the Q4-event gap');
  const unexpectedGaps=sourceGaps.filter(gap=>!['缺同窗估值','缺Q4事件'].includes(gap));
  if(unexpectedGaps.length)throw new Error(`unexpected source-model gaps: ${unexpectedGaps.join(', ')}`);
  if(!String(model.major_gaps?.what_this_model_closes??'').includes('缺同窗估值'))throw new Error('source model no longer identifies the valuation gap this model closes');

  const modelHash=sha256(modelBytes);
  const adapter={
    schema:'r80-hantang-contract/1',
    code:'2404',
    company:'漢唐',
    source_model:'proof-extension/r80-hantang-model.json',
    source_model_sha256:modelHash,
    earnings_window:model.earnings_window.label,
    price,
    price_date:model.price.date,
    cases:{base:{forward_eps:eps,pe}},
  };
  writeJson(paths.adapter,adapter);
  const adapterHash=sha256(fs.readFileSync(paths.adapter));

  const comparison=readJson(paths.comparison);
  const comparisonRow={
    code:'2404',
    name:'漢唐',
    price,
    forward_eps:eps,
    pe,
    value:exactValue,
    gap_pct:exactGap,
    multiple_basis:'2026-09-16(Wed)官方同日PE；七家同業集合與中位數18.49倍為研究選擇',
    multiple_quality:'research',
    earnings_window:model.earnings_window.label,
  };
  const priorRows=comparison.comparable_models.filter(row=>String(row.code)!=='2404');
  const insertAt=priorRows.findIndex(row=>String(row.code)==='6446');
  priorRows.splice(insertAt<0?priorRows.length:insertAt,0,comparisonRow);
  comparison.comparable_models=priorRows;
  comparison.research_date=model.as_of;
  comparison.input_hashes['proof-extension/r80-hantang-model.json']=modelHash;
  comparison.input_hashes['proof-extension/r80-hantang-contract.json']=adapterHash;
  writeJson(paths.comparison,comparison);

  const scoreInput=readJson(paths.scoreInput);
  const scoreRow=scoreInput.directions.find(row=>String(row.representative?.code)==='2404');
  if(!scoreRow)throw new Error('direction-score-inputs has no 2404 row');
  scoreRow.valuation={
    baseUpsidePct:Number(exactGap.toFixed(2)),
    basis:`2026H2–2027H1情境EPS ${eps} × 18.49倍＝${exactValue.toFixed(2)}元；對2026-09-16(Wed)收盤${price}元為${exactGap.toFixed(2)}%`,
    source:'docs/self-media/stock-reports/2026-09-15-wave-candidates/corpus/market-wide/q4-selection-20260917/proof-extension/r80-hantang-model.json',
    comparable:true,
    multipleQuality:'research',
    multipleSourceTier:'2026-09-16(Wed)官方PE；同業集合與中位數為研究選擇',
    sources:[
      'docs/self-media/stock-reports/2026-09-15-wave-candidates/corpus/market-wide/q4-selection-20260917/proof-extension/r80-hantang-model.json',
      'docs/self-media/lecture/新手投資講座/完整備課網站驗收/2026-09-20-R79/research/hantang/raw/twse-stockday-2404-202609.json',
      'docs/self-media/lecture/新手投資講座/完整備課網站驗收/2026-09-20-R79/research/hantang/raw/twse-bwibbu-2404-202609.json',
      'docs/self-media/lecture/新手投資講座/完整備課網站驗收/2026-09-20-R79/research/hantang/raw/twse-bwibbu-6139-202609.json',
      'docs/self-media/lecture/新手投資講座/完整備課網站驗收/2026-09-20-R79/research/hantang/raw/twse-bwibbu-6196-202609.json',
      'docs/self-media/lecture/新手投資講座/完整備課網站驗收/2026-09-20-R79/research/hantang/raw/twse-bwibbu-6691-202609.json',
      'docs/self-media/lecture/新手投資講座/完整備課網站驗收/2026-09-20-R79/research/hantang/raw/tpex-pe-20260916.json'
    ],
    priceDate:model.price.date,
  };
  scoreRow.headline='漢唐本業改善、同窗情境空間11.31%，仍缺Q4具名事件。';
  writeJson(paths.scoreInput,scoreInput);

  const manifest=readJson(paths.manifest);
  const entry={
    direction:'先進製程廠務',
    company:'漢唐 2404',
    printed_label:'漢唐',
    model:'proof-extension/r80-hantang-contract.json',
    contract:{
      price_key:'price',
      price_asof_key:'price_date',
      cases_key:'cases',
      required_cases:['base'],
      quoted_case:'base',
      eps_key:'forward_eps',
      pe_key:'pe',
    },
  };
  const modeled=manifest.modeled.filter(row=>!(/\b2404\b/.test(row.company)||row.direction==='先進製程廠務'));
  const manifestInsert=modeled.findIndex(row=>row.direction==='藥品／CDMO');
  modeled.splice(manifestInsert<0?modeled.length:manifestInsert,0,entry);
  manifest.modeled=modeled;
  manifest.unmodeled_directions=manifest.unmodeled_directions.filter(direction=>direction!=='先進製程廠務');
  const comparableCount=modeled.filter(row=>row.contract?.printed_return!==false).length;
  manifest.model_count_note=`${modeled.length}家建立同窗口營運模型；其中${comparableCount}家有可比倍數，創意3443僅有盈利模型且前瞻倍數待補，不列情境目標價。`;
  manifest.comparable_multiple_count=comparableCount;
  writeJson(paths.manifest,manifest);

  // R72 freezes the 9/18 close. Completed models may arrive later, so bind them
  // by code from latest-comparison while preserving each row's frozen 9/18 price.
  const reprice=readJson(paths.reprice);
  const repriceMarkdownSource=fs.readFileSync(paths.repriceMarkdown,'utf8');
  const comparisonByCode=new Map(comparison.comparable_models.map(row=>[String(row.code),row]));
  const scoreByCode=new Map(scoreInput.directions.map(row=>[String(row.representative?.code),row]));
  const pecBytes=fs.readFileSync(paths.pecModel);
  const pecModel=JSON.parse(pecBytes);
  const pecShares=Number((pecModel.assumptions?.shares?.match(/\d+/)??[])[0]);
  if(!Number.isFinite(pecShares))throw new Error('PEC issued shares missing');
  const upgraded=[];
  const synced=[];
  for(const row of reprice.models){
    const code=String(row.code);
    const cmp=comparisonByCode.get(code);
    if(!cmp)continue;
    const wasMissing=row.target===null;
    const rowEps=finite(cmp.forward_eps,`${code}.forward_eps`);
    const rowPe=finite(cmp.pe,`${code}.pe`);
    const rowTarget=rowEps*rowPe;
    if(!close(rowTarget,finite(cmp.value,`${code}.value`)))throw new Error(`${code} comparison target does not reproduce`);
    if(!close(finite(cmp.price,`${code}.price`),finite(row.old_price,`${code}.old_price`)))throw new Error(`${code} 9/16 price conflicts with frozen R72 price`);
    row.target=rowTarget;
    row.eps=rowEps;
    row.multiple=rowPe;
    row.earnings_window=cmp.earnings_window;
    row.old_upside_pct=(rowTarget/finite(row.old_price,`${code}.old_price`)-1)*100;
    row.new_upside_pct=(rowTarget/finite(row.new_price,`${code}.new_price`)-1)*100;
    row.candidate_ge_40=row.new_upside_pct>=40;
    row.comparison_source_sha256=sha256(fs.readFileSync(paths.comparison));
    if(wasMissing){
      const scored=scoreByCode.get(code);
      row.kind='same_window_base';
      row.target_class='adopted_same_window_base';
      row.source=`proof-extension/latest-comparison.json#comparable_models[${code}]`;
      row.q4=scored?.catalyst?.event
        ? (scored.catalyst.profitLink?[]:['Q4事件已具名定日，獲利連結未量化'])
        : ['缺具名Q4事件'];
      row.gaps=[cmp.multiple_basis];
      if(row.new_upside_pct<0)row.gaps.push('基準target低於9/18現價');
      if(code==='2404'){
        row.shares=finite(model.shares?.count,'2404.shares.count')/1_000_000_000;
        row.model_source_sha256=modelHash;
      }else if(code==='6446'){
        row.shares=pecShares/1_000_000_000;
        row.model_source_sha256=sha256(pecBytes);
      }
      upgraded.push(row);
    }
    synced.push(row);
  }
  for(const required of ['2404','6446']){
    if(!upgraded.some(row=>String(row.code)===required)&&!reprice.models.some(row=>String(row.code)===required&&row.target!==null)){
      throw new Error(`required completed model ${required} was not upgraded in R72`);
    }
  }
  reprice.coverage.adopted_target_rows=reprice.models.filter(row=>row.target!==null).length;
  reprice.coverage.missing_target_rows=reprice.models.filter(row=>row.target===null).length;
  reprice.candidates_ge_40=reprice.models
    .filter(row=>row.target!==null&&row.new_upside_pct>=40)
    .map(row=>({code:row.code,name:row.name,new_upside_pct:row.new_upside_pct,q4_gaps:row.q4??[],model_gaps:row.gaps??[]}));
  upsertInventory(reprice.source_inventory,paths.comparison);
  upsertInventory(reprice.source_inventory,paths.scoreInput);
  upsertInventory(reprice.source_inventory,paths.model);
  upsertInventory(reprice.source_inventory,paths.pecModel);
  writeJson(paths.reprice,reprice);
  fs.writeFileSync(paths.repriceMarkdown,syncRepriceMarkdown(repriceMarkdownSource,synced));

  return {modelHash,adapterHash,price,eps,pe,value:exactValue,gapPct:exactGap,modeledCount:modeled.length,comparableCount,
    repriceSynced:synced.map(row=>String(row.code)),repriceUpgraded:upgraded.map(row=>String(row.code))};
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const result=syncR80Hantang();
  console.log(JSON.stringify(result,null,2));
}
