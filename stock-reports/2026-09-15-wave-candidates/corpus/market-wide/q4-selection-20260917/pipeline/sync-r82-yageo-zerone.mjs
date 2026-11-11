import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const pipelineDir=path.dirname(fileURLToPath(import.meta.url));
const selectionDir=path.dirname(pipelineDir);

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
const marketWideDir=path.dirname(selectionDir);

export const defaultPaths={
  contract:path.join(proofDir,'r82-yageo-zerone-contract.json'),
  comparison:path.join(proofDir,'latest-comparison.json'),
  scoreInput:path.join(marketWideDir,'pipeline/direction-score-inputs.json'),
  manifest:path.join(repo,'docs/self-media/lecture/新手投資講座/research-model-manifest.json'),
  reprice:path.join(proofDir,'r72-fixed-model-reprice-20260918.json'),
  repriceMarkdown:path.join(proofDir,'r72-fixed-model-reprice-20260918.md'),
};

const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
const readJson=file=>JSON.parse(fs.readFileSync(file,'utf8'));
const writeJson=(file,value)=>fs.writeFileSync(file,`${JSON.stringify(value,null,2)}\n`);
const clone=value=>JSON.parse(JSON.stringify(value));
const finite=(value,label)=>{
  const n=Number(value);
  if(!Number.isFinite(n))throw new Error(`${label} must be finite`);
  return n;
};
const close=(a,b,tolerance=1e-9)=>Math.abs(a-b)<=Math.max(tolerance,Math.abs(b)*1e-9);
const pct=value=>`${value>=0?'+':''}${value.toFixed(2)}%`;
const requireEqual=(actual,expected,label)=>{
  if(String(actual)!==String(expected))throw new Error(`${label}: expected ${expected}, got ${actual}`);
};
const sourcePath=pin=>path.resolve(repo,pin.path);

function earningsWindow(contract){
  const value=typeof contract.earnings_window==='string'?contract.earnings_window:contract.earnings_window?.label;
  if(!value)throw new Error('contract earnings window missing');
  return value;
}

function syncRepriceMarkdown(source,rows){
  const byCode=new Map(rows.map(row=>[String(row.code),row]));
  const seen=new Set();
  const output=source.split('\n').map(line=>{
    const match=line.match(/^\|(\d{4})\s/);
    if(!match||!byCode.has(match[1]))return line;
    const row=byCode.get(match[1]);
    const cells=line.split('|');
    if(cells.length!==10)throw new Error(`unexpected reprice markdown row shape for ${row.code}`);
    const gaps=[...(row.q4??[]),...(row.gaps??[])];
    cells[2]=`${(row.coverage_roles??[]).join('、')}<br>${row.target_class} · ${row.kind}`;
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
  const resolved=path.resolve(file);
  const matches=inventory.filter(item=>path.resolve(repo,item.path)===resolved);
  let row=matches[0];
  if(!row){row={path:path.relative(repo,file)};inventory.push(row);}
  else row.path=path.relative(repo,file);
  for(const duplicate of matches.slice(1))inventory.splice(inventory.indexOf(duplicate),1);
  const bytes=fs.readFileSync(file);
  row.exists=true;
  row.sha256=sha256(bytes);
}

function validateHash(pin,bytes){
  const actual=sha256(bytes);
  if(actual!==pin.sha256)throw new Error(`${pin.id} source hash mismatch: ${actual}`);
}

function validateNestedOfficialManifest(pin){
  const manifest=readJson(sourcePath(pin));
  if(!Array.isArray(manifest.files)||!manifest.files.length)throw new Error('R73 official manifest has no files');
  for(const item of manifest.files){
    const file=path.resolve(repo,item.path);
    if(!fs.existsSync(file))throw new Error(`R73 official source missing: ${item.path}`);
    const bytes=fs.readFileSync(file);
    if(bytes.length!==Number(item.bytes))throw new Error(`R73 official source byte mismatch: ${item.path}`);
    if(sha256(bytes)!==item.sha256)throw new Error(`R73 official source hash mismatch: ${item.path}`);
  }
}

function validateMonthlySource(pin,raw,companies){
  if(!Array.isArray(raw))throw new Error('monthly revenue raw must be an array');
  for(const company of companies){
    const rows=raw.filter(row=>String(row[pin.code_field])===company.code);
    if(rows.length!==1)throw new Error(`monthly revenue code ${company.code}: expected one row, got ${rows.length}`);
    const row=rows[0];
    requireEqual(row[pin.date_field],pin.date_value,`${company.code} monthly date`);
    requireEqual(row[pin.published_field],pin.published_value,`${company.code} monthly published date`);
    requireEqual(Number(row['營業收入-上月營收']),company.monthly_revenue_check.official_jul,`${company.code} July revenue`);
    requireEqual(Number(row['營業收入-當月營收']),company.monthly_revenue_check.official_aug,`${company.code} August revenue`);
    requireEqual(Number(row['累計營業收入-當月累計營收']),company.monthly_revenue_check.official_jan_aug,`${company.code} Jan-Aug revenue`);
  }
}

function validateBwibbuSource(pin,raw){
  const names={2327:'國巨',2375:'凱美',3029:'零壹',6112:'邁達特'};
  requireEqual(raw.stat,'OK',`${pin.id} stat`);
  requireEqual(raw.date,'20260916',`${pin.id} response date`);
  if(!pin.source_url.includes(`stockNo=${pin.code}`))throw new Error(`${pin.id} source URL/code mismatch`);
  if(!String(raw.title).includes(names[pin.code]))throw new Error(`${pin.id} title/code mismatch`);
  const dateIndex=raw.fields.indexOf(pin.date_field);
  const valueIndex=raw.fields.indexOf(pin.value_field);
  if(dateIndex<0||valueIndex<0)throw new Error(`${pin.id} required field missing`);
  const rows=raw.data.filter(row=>row[dateIndex]===pin.date_value);
  if(rows.length!==1)throw new Error(`${pin.id} 9/15 row missing or duplicated`);
  if(!close(finite(rows[0][valueIndex],`${pin.id}.${pin.value_field}`),pin.value,1e-12))throw new Error(`${pin.id} PE mismatch`);
}

function extractPrices(pin,raw,companies){
  requireEqual(raw.stat,'OK','price stat');
  requireEqual(raw[pin.date_field],pin.date_value,'price date');
  const result=new Map();
  for(const table of raw.tables??[]){
    const codeIndex=(table.fields??[]).indexOf(pin.code_field);
    const priceIndex=(table.fields??[]).indexOf(pin.value_field);
    if(codeIndex<0||priceIndex<0)continue;
    for(const row of table.data??[]){
      const code=String(row[codeIndex]);
      if(companies.some(company=>company.code===code))result.set(code,finite(String(row[priceIndex]).replaceAll(',',''),`${code} price`));
    }
  }
  for(const company of companies){
    if(!result.has(company.code))throw new Error(`price code ${company.code} missing`);
    if(!close(result.get(company.code),company.price,1e-12))throw new Error(`${company.code} price mismatch`);
  }
  return result;
}

function validateFrozenTwsePrice(raw,evidence,code,expectedPrice){
  requireEqual(raw.stat,'OK',`${code} 9/18 price stat`);
  requireEqual(raw.date,'20260918',`${code} 9/18 raw date`);
  requireEqual(evidence.returned_date,'20260918',`${code} 9/18 evidence date`);
  const matches=[];
  for(const table of raw.tables??[]){
    const fields=table.fields??[];
    const ci=fields.indexOf('證券代號'),pi=fields.indexOf('收盤價');
    if(ci<0||pi<0)continue;
    for(const row of table.data??[])if(String(row[ci])===code)matches.push(finite(String(row[pi]).replaceAll(',',''),`${code} 9/18 raw price`));
  }
  if(matches.length!==1)throw new Error(`${code} 9/18 raw code: expected one row, got ${matches.length}`);
  if(!close(matches[0],expectedPrice,1e-12))throw new Error(`${code} 9/18 raw price mismatch`);
}

function validateAllRepricePriceEvidence(reprice){
  const pins=Object.values(reprice.price_sources_20260918??{});
  const rawByPath=new Map();
  for(const row of reprice.models??[]){
    const code=String(row.code),evidence=row.price_evidence?.new_primary;
    if(!evidence?.path||!evidence.raw_sha256)throw new Error(`${code} 9/18 primary evidence missing`);
    const pin=pins.find(item=>item.path===evidence.path);
    if(!pin)throw new Error(`${code} 9/18 primary evidence is outside pinned sources`);
    requireEqual(evidence.raw_sha256,pin.raw_sha256,`${code} 9/18 evidence hash pin`);
    requireEqual(evidence.returned_date,pin.returned_date,`${code} 9/18 evidence date pin`);
    let raw=rawByPath.get(evidence.path);
    if(!raw){
      const bytes=fs.readFileSync(path.resolve(repo,evidence.path));
      if(sha256(bytes)!==evidence.raw_sha256)throw new Error(`${code} 9/18 raw hash mismatch`);
      raw=JSON.parse(bytes);rawByPath.set(evidence.path,raw);
    }
    const tpex=evidence.path===reprice.price_sources_20260918.TPEx.path;
    requireEqual(String(raw.stat).toUpperCase(),'OK',`${code} 9/18 price stat`);
    requireEqual(raw.date,'20260918',`${code} 9/18 raw date`);
    const matches=[];
    for(const table of raw.tables??[]){
      const fields=table.fields??[],ci=fields.indexOf(tpex?'代號':'證券代號'),pi=fields.indexOf(tpex?'收盤':'收盤價');
      if(ci<0||pi<0)continue;
      for(const item of table.data??[])if(String(item[ci])===code)matches.push(finite(String(item[pi]).replaceAll(',',''),`${code} 9/18 raw price`));
    }
    if(matches.length!==1)throw new Error(`${code} 9/18 raw code: expected one row, got ${matches.length}`);
    if(!close(matches[0],finite(row.new_price,`${code}.new_price`),1e-12))throw new Error(`${code} 9/18 raw price mismatch`);
  }
}

function validateRepricePriceEvidence(reprice,contract,{selfTest=true}={}){
  const expected={2327:550,3029:125};
  const byCode=new Map(reprice.models.map(row=>[String(row.code),row]));
  const model=readJson(sourcePath(contract.source_pins.find(pin=>pin.id==='r73_model')));
  const sourceModels=new Map(model.models.map(row=>[String(row.code),row]));
  const negative=[];
  for(const company of contract.companies){
    const row=byCode.get(company.code);
    if(!row)throw new Error(`R72 reprice code ${company.code} missing`);
    requireEqual(row.old_price_date,company.price_date,`${company.code} old price date`);
    if(!close(finite(row.old_price,`${company.code}.old_price`),company.price,1e-12))throw new Error(`${company.code} frozen 9/16 price mismatch`);
    requireEqual(row.new_price_date,'2026-09-18(Fri)',`${company.code} new price date`);
    if(!close(finite(row.new_price,`${company.code}.new_price`),expected[company.code],1e-12))throw new Error(`${company.code} frozen 9/18 expected price mismatch`);
    const sourceModel=sourceModels.get(company.code);
    if(!sourceModel||!close(finite(sourceModel.price_2026_09_18,`${company.code}.source_model_price_2026_09_18`),row.new_price,1e-12))throw new Error(`${company.code} R73 model/9/18 price mismatch`);
    const oldPin=contract.source_pins.find(pin=>pin.id==='price_20260916');
    requireEqual(row.price_evidence?.old_primary?.raw_sha256,oldPin.sha256,`${company.code} old evidence hash`);
    requireEqual(row.price_evidence?.old_primary?.returned_date,oldPin.date_value,`${company.code} old evidence date`);
    const evidence=row.price_evidence?.new_primary;
    if(!evidence?.path||!evidence.raw_sha256)throw new Error(`${company.code} 9/18 primary evidence missing`);
    const rawBytes=fs.readFileSync(path.resolve(repo,evidence.path));
    const raw=JSON.parse(rawBytes);
    validateFrozenTwsePrice(raw,evidence,company.code,row.new_price);
    if(sha256(rawBytes)!==evidence.raw_sha256)throw new Error(`${company.code} 9/18 raw hash mismatch`);
    if(selfTest&&negative.length===0){
      const badDate=clone(raw);badDate.date='20260917';
      negative.push(mutationMustFail('reprice_wrong_date',()=>validateFrozenTwsePrice(badDate,evidence,company.code,row.new_price)));
      const badCode=clone(raw);
      for(const table of badCode.tables??[]){const ci=(table.fields??[]).indexOf('證券代號');if(ci>=0)for(const item of table.data??[])if(String(item[ci])===company.code)item[ci]='9999';}
      negative.push(mutationMustFail('reprice_wrong_code',()=>validateFrozenTwsePrice(badCode,evidence,company.code,row.new_price)));
      const badPrice=clone(raw);
      for(const table of badPrice.tables??[]){const f=table.fields??[],ci=f.indexOf('證券代號'),pi=f.indexOf('收盤價');if(ci>=0&&pi>=0)for(const item of table.data??[])if(String(item[ci])===company.code)item[pi]='999.00';}
      negative.push(mutationMustFail('reprice_wrong_price',()=>validateFrozenTwsePrice(badPrice,evidence,company.code,row.new_price)));
    }
  }
  return negative;
}

function validateFormula(contract,model){
  requireEqual(model.earnings_window,contract.earnings_window,'earnings window');
  const byCode=new Map(model.models.map(row=>[String(row.code),row]));
  for(const company of contract.companies){
    const source=byCode.get(company.code);
    if(!source)throw new Error(`R73 model code ${company.code} missing`);
    requireEqual(source.name,company.company,`${company.code} company`);
    const base=company.cases.base;
    const actual=source.actuals;
    let eps;
    if(company.code==='2327'){
      const h1=actual.H1_2026;
      const two=actual.monthly_2026.jul_twd+actual.monthly_2026.aug_twd;
      const revenue=two+4*(two/2)+h1.revenue_twd;
      const margin=h1.operating_profit_twd/h1.revenue_twd;
      const conversion=h1.net_income_attributable_twd/h1.operating_profit_twd;
      eps=revenue*margin*conversion/actual.basic_weighted_average_shares;
    }else if(company.code==='3029'){
      const h1=actual.H1_2026;
      const revenue=(actual.H2_2025_revenue_twd+h1.revenue_twd)*(1+0.094);
      const grossMargin=h1.gross_profit_twd/h1.revenue_twd;
      const opexRatio=h1.opex_twd/h1.revenue_twd;
      const conversion=h1.net_income_attributable_twd/h1.operating_profit_twd;
      eps=revenue*(grossMargin-opexRatio)*conversion/actual.basic_weighted_average_shares;
    }else throw new Error(`unexpected company code ${company.code}`);
    if(!close(eps,base.forward_eps))throw new Error(`${company.code} base EPS formula mismatch`);
    const sourceBase=source.research_valuation.cases.find(row=>row.case==='base');
    if(!sourceBase||!close(sourceBase.eps_unrounded,base.forward_eps)||!close(sourceBase.multiple,base.pe))throw new Error(`${company.code} R73 base case changed`);
    const value=base.forward_eps*base.pe;
    const upside=(value/company.price-1)*100;
    if(!close(value,base.value)||!close(upside,base.upside_pct))throw new Error(`${company.code} valuation formula mismatch`);
    if(company.multiple_quality!=='research'||company.valuation_score!==0)throw new Error(`${company.code} research weight/score changed`);
    if(company.q4_gap!=='缺具名Q4事件')throw new Error(`${company.code} Q4 gap changed`);
  }
}

function mutationMustFail(name,fn){
  try{fn();}catch(error){return {name,status:'PASS',caught:error.message};}
  throw new Error(`${name} mutation was not rejected`);
}

export function validateR82YageoZerone(paths=defaultPaths,{selfTest=true}={}){
  const contractBytes=fs.readFileSync(paths.contract);
  const contract=JSON.parse(contractBytes);
  requireEqual(contract.schema,'r82-yageo-zerone-contract/1','contract schema');
  const pins=new Map(contract.source_pins.map(pin=>[pin.id,pin]));
  for(const pin of contract.source_pins){
    const bytes=fs.readFileSync(sourcePath(pin));
    validateHash(pin,bytes);
  }
  validateNestedOfficialManifest(pins.get('r73_official_manifest'));
  const monthly=readJson(sourcePath(pins.get('monthly_revenue')));
  validateMonthlySource(pins.get('monthly_revenue'),monthly,contract.companies);
  for(const id of ['bwibbu_2327','bwibbu_2375','bwibbu_3029','bwibbu_6112'])validateBwibbuSource(pins.get(id),readJson(sourcePath(pins.get(id))));
  extractPrices(pins.get('price_20260916'),readJson(sourcePath(pins.get('price_20260916'))),contract.companies);
  const model=readJson(sourcePath(pins.get('r73_model')));
  validateFormula(contract,model);

  const negativeTests=[];
  if(selfTest){
    const modelPin=pins.get('r73_model');
    const modelBytes=fs.readFileSync(sourcePath(modelPin));
    negativeTests.push(mutationMustFail('source_corruption',()=>validateHash(modelPin,Buffer.concat([modelBytes,Buffer.from('\ncorrupt')]))));
    const badDate=clone(monthly);badDate.find(row=>row['公司代號']==='2327')['資料年月']='11507';
    negativeTests.push(mutationMustFail('wrong_date',()=>validateMonthlySource(pins.get('monthly_revenue'),badDate,contract.companies)));
    const badCode=clone(monthly);badCode.find(row=>row['公司代號']==='3029')['公司代號']='9999';
    negativeTests.push(mutationMustFail('wrong_code',()=>validateMonthlySource(pins.get('monthly_revenue'),badCode,contract.companies)));
    const badFormula=clone(contract);badFormula.companies.find(row=>row.code==='2327').cases.base.forward_eps+=1;
    negativeTests.push(mutationMustFail('wrong_formula',()=>validateFormula(badFormula,model)));
  }
  return {contract,contractSha256:sha256(contractBytes),negativeTests};
}

export function dryRunR82YageoZerone(paths=defaultPaths){
  const {contract,contractSha256,negativeTests}=validateR82YageoZerone(paths,{selfTest:true});
  const comparison=readJson(paths.comparison);
  const scoreInput=readJson(paths.scoreInput);
  const manifest=readJson(paths.manifest);
  const reprice=readJson(paths.reprice);
  validateAllRepricePriceEvidence(reprice);
  negativeTests.push(...validateRepricePriceEvidence(reprice,contract,{selfTest:true}));
  const rows=contract.companies.map(company=>{
    const base=company.cases.base;
    const currentScore=scoreInput.directions.find(row=>String(row.representative?.code)===company.code);
    const repriceRow=reprice.models.find(row=>String(row.code)===company.code);
    if(!currentScore)throw new Error(`score input code ${company.code} missing`);
    if(!repriceRow)throw new Error(`R72 reprice code ${company.code} missing`);
    return {
      code:company.code,
      company:company.company,
      latest_comparison:{action:comparison.comparable_models.some(row=>String(row.code)===company.code)?'replace':'insert',price:company.price,forward_eps:base.forward_eps,pe:base.pe,value:base.value,gap_pct:base.upside_pct,multiple_quality:'research'},
      direction_score_input:{direction_id:company.direction_id,valuation_score:0,baseUpsidePct:Number(base.upside_pct.toFixed(2)),comparable:true,multipleQuality:'research',catalyst:currentScore.catalyst},
      research_manifest:{action:manifest.modeled.some(row=>new RegExp(`\\b${company.code}\\b`).test(row.company))?'replace':'insert',direction:company.direction,model:'proof-extension/r82-yageo-zerone-contract.json',quoted_case:'base'},
      r72_reprice:{frozen_price_20260918:repriceRow.new_price,target:base.value,new_upside_pct:(base.value/repriceRow.new_price-1)*100,q4_gap:company.q4_gap},
      ranking_effect:'估值未達10%，估值分仍為0；Q4缺口不變',
    };
  });
  const newDirections=new Set(rows.filter(row=>row.research_manifest.action==='insert').map(row=>row.research_manifest.direction));
  return {
    status:'DRY_RUN_ONLY_NO_FILES_MUTATED',
    contract_sha256:contractSha256,
    source_pin_count:contract.source_pins.length,
    nested_official_source_count:readJson(sourcePath(contract.source_pins.find(pin=>pin.id==='r73_official_manifest'))).files.length,
    negative_tests:negativeTests,
    what_would_change:{
      latest_comparison_rows:{before:comparison.comparable_models.length,after:comparison.comparable_models.length+rows.filter(row=>row.latest_comparison.action==='insert').length},
      research_manifest:{modeled_companies_before:manifest.modeled.length,modeled_companies_after:manifest.modeled.length+rows.filter(row=>row.research_manifest.action==='insert').length,modeled_directions_added:[...newDirections]},
      rows,
    },
  };
}

// The contract is a container for two companies.  The manifest deliberately
// registers each company with company_key + a local `cases` view so the
// existing per-model checker can bind the printed row to that company's
// arithmetic instead of guessing at `companies[].cases`.
export function writeR82YageoZerone(paths=defaultPaths){
  const {contract,contractSha256,negativeTests}=validateR82YageoZerone(paths,{selfTest:true});
  const comparison=readJson(paths.comparison);
  const scoreInput=readJson(paths.scoreInput);
  const manifest=readJson(paths.manifest);
  const reprice=readJson(paths.reprice);
  validateAllRepricePriceEvidence(reprice);
  const repriceMarkdownSource=fs.readFileSync(paths.repriceMarkdown,'utf8');
  negativeTests.push(...validateRepricePriceEvidence(reprice,contract,{selfTest:true}));
  const contractRel='proof-extension/r82-yageo-zerone-contract.json';
  const contractRepoRel=path.relative(repo,paths.contract);
  const window=earningsWindow(contract);
  const adapterDir=paths.adapterDir ?? path.dirname(paths.contract);
  const comparisonByCode=new Map(comparison.comparable_models.map(row=>[String(row.code),row]));
  const scoreByCode=new Map(scoreInput.directions.map(row=>[String(row.representative?.code),row]));
  for(const company of contract.companies){
    const base=company.cases.base;
    const row={code:company.code,name:company.company,price:company.price,
      forward_eps:base.forward_eps,model_forward_eps:base.forward_eps,pe:base.pe,
      value:base.value,gap_pct:base.upside_pct,multiple_basis:company.multiple_basis,
      earnings_window:window};
    comparisonByCode.set(company.code,row);
    const score=scoreByCode.get(company.code);
    if(!score)throw new Error(`direction-score-inputs has no representative ${company.code}`);
    score.valuation={baseUpsidePct:Number(base.upside_pct.toFixed(2)),
      basis:`${window}情境EPS ${base.forward_eps} × ${base.pe}倍＝${base.value.toFixed(2)}元；對${company.price_date}收盤${company.price}元為${base.upside_pct.toFixed(2)}%`,
      source:contractRepoRel,comparable:true,multipleQuality:'research',
      multipleSourceTier:company.multiple_basis,sources:[contractRepoRel],priceDate:company.price_date};
    score.headline=`${company.company}同窗情境估值空間${base.upside_pct.toFixed(2)}%，仍${company.q4_gap}。`;
  }
  comparison.comparable_models=[...comparisonByCode.values()];
  comparison.research_date=contract.as_of;
  comparison.input_hashes[contractRel]=contractSha256;
  writeJson(paths.comparison,comparison);
  writeJson(paths.scoreInput,scoreInput);

  const entries=manifest.modeled.filter(row=>!contract.companies.some(c=>String(row.company).includes(c.code)));
  for(const company of contract.companies){
    const viewFile=path.join(adapterDir,`r82-${company.code}-contract-view.json`);
    writeJson(viewFile,{schema:'r82-yageo-zerone-contract-view/1',source_contract:contractRel,
      source_contract_sha256:contractSha256,code:company.code,company:company.company,
      direction:company.direction,price:company.price,price_date:company.price_date,
      cases:company.cases,multiple_quality:company.multiple_quality,multiple_basis:company.multiple_basis});
    entries.push({direction:company.direction,company:`${company.company} ${company.code}`,
      printed_label:company.company,model:`proof-extension/r82-${company.code}-contract-view.json`,
      contract:{price_key:'price',price_asof_key:'price_date',cases_key:'cases',
        required_cases:['base'],quoted_case:'base',eps_key:'forward_eps',pe_key:'pe'}});
  }
  manifest.modeled=entries;
  manifest.unmodeled_directions=(manifest.unmodeled_directions??[])
    .filter(direction=>!contract.companies.some(c=>c.direction===direction));
  const comparableCount=entries.filter(row=>row.contract?.printed_return!==false && row.contract?.pe_key).length;
  manifest.comparable_multiple_count=comparableCount;
  manifest.model_count_note=`${entries.length}家建立同窗口營運模型；其中${comparableCount}家有可比倍數；未建模方向維持現行清單。`;
  writeJson(paths.manifest,manifest);

  const comparisonHash=sha256(fs.readFileSync(paths.comparison));
  const model=readJson(sourcePath(contract.source_pins.find(pin=>pin.id==='r73_model')));
  const sourceModels=new Map(model.models.map(row=>[String(row.code),row]));
  const repriceByCode=new Map(reprice.models.map(row=>[String(row.code),row]));
  const repriceRows=[];
  for(const company of contract.companies){
    const row=repriceByCode.get(company.code);
    const base=company.cases.base;
    const target=finite(base.forward_eps,`${company.code}.forward_eps`)*finite(base.pe,`${company.code}.pe`);
    if(!close(target,finite(base.value,`${company.code}.base.value`)))throw new Error(`${company.code} contract target does not reproduce`);
    const sourceModel=sourceModels.get(company.code);
    const shares=finite(sourceModel?.actuals?.basic_weighted_average_shares,`${company.code}.basic_weighted_average_shares`);
    row.target=target;
    row.eps=base.forward_eps;
    row.shares=shares/1_000_000_000;
    row.multiple=base.pe;
    row.kind='same_window_base';
    row.target_class='adopted_same_window_base';
    row.source=`proof-extension/r82-yageo-zerone-contract.json#companies[${company.code}]`;
    row.earnings_window=window;
    row.old_upside_pct=(target/finite(row.old_price,`${company.code}.old_price`)-1)*100;
    row.new_upside_pct=(target/finite(row.new_price,`${company.code}.new_price`)-1)*100;
    row.candidate_ge_40=row.new_upside_pct>=40;
    row.q4=[company.q4_gap];
    row.gaps=[company.multiple_basis];
    if(row.new_upside_pct<0)row.gaps.push('基準target低於9/18現價');
    row.model_source_sha256=contractSha256;
    row.comparison_source_sha256=comparisonHash;
    repriceRows.push(row);
  }
  reprice.coverage.adopted_target_rows=reprice.models.filter(row=>row.target!==null).length;
  reprice.coverage.missing_target_rows=reprice.models.filter(row=>row.target===null).length;
  reprice.candidates_ge_40=reprice.models
    .filter(row=>row.target!==null&&row.new_upside_pct>=40)
    .map(row=>({code:row.code,name:row.name,new_upside_pct:row.new_upside_pct,q4_gaps:row.q4??[],model_gaps:row.gaps??[]}));
  upsertInventory(reprice.source_inventory,paths.contract);
  upsertInventory(reprice.source_inventory,paths.comparison);
  upsertInventory(reprice.source_inventory,paths.scoreInput);
  writeJson(paths.reprice,reprice);
  fs.writeFileSync(paths.repriceMarkdown,syncRepriceMarkdown(repriceMarkdownSource,repriceRows));
  return {status:'WROTE_R82_YAGEO_ZERONE',contract_sha256:contractSha256,
    rows:contract.companies.map(c=>({code:c.code,comparison:true,score:true,manifest_company_key:c.code})),
    comparable_multiple_count:comparableCount,
    reprice:{updated:repriceRows.map(row=>String(row.code)),adopted_target_rows:reprice.coverage.adopted_target_rows,missing_target_rows:reprice.coverage.missing_target_rows},
    negative_tests:negativeTests};
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const result=process.argv.includes('--write') ? writeR82YageoZerone() : dryRunR82YageoZerone();
  console.log(JSON.stringify(result,null,2));
}
