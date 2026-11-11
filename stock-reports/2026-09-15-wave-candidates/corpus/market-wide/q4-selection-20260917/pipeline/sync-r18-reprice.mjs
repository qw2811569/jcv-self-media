import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const pipelineDir=path.dirname(fileURLToPath(import.meta.url));
const selectionDir=path.dirname(pipelineDir);
const proofDir=path.join(selectionDir,'proof-extension');

export const defaultPaths={
  r18:path.join(proofDir,'r18-unmodeled-directions-20260918.json'),
  reprice:path.join(proofDir,'r72-fixed-model-reprice-20260918.json'),
  markdown:path.join(proofDir,'r72-fixed-model-reprice-20260918.md'),
};

const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
const json=bytes=>JSON.parse(bytes.toString('utf8'));
const finite=(value,label)=>{
  if(!Number.isFinite(value))throw new Error(`${label} must be a finite number`);
  return value;
};
const pct=value=>`${value>=0?'+':''}${value.toFixed(2)}%`;

function syncMarkdown(source,rows){
  const byCode=new Map(rows.map(row=>[String(row.code),row]));
  const seen=new Set();
  const output=source.split('\n').map(line=>{
    const match=line.match(/^\|(\d{4})\s/);
    if(!match||!byCode.has(match[1]))return line;
    const row=byCode.get(match[1]);
    const cells=line.split('|');
    if(cells.length!==10)throw new Error(`unexpected markdown row shape for ${row.code}`);
    cells[3]=row.old_price.toFixed(2);
    cells[4]=row.target.toFixed(4);
    cells[5]=row.new_price.toFixed(2);
    cells[6]=pct(row.new_upside_pct);
    seen.add(String(row.code));
    return cells.join('|');
  }).join('\n');
  const missing=[...byCode.keys()].filter(code=>!seen.has(code));
  if(missing.length)throw new Error(`markdown rows missing: ${missing.join(', ')}`);
  return output;
}

export function syncR18Reprice(paths=defaultPaths){
  const r18Bytes=fs.readFileSync(paths.r18);
  const repriceBytes=fs.readFileSync(paths.reprice);
  const markdownSource=fs.readFileSync(paths.markdown,'utf8');
  const r18=json(r18Bytes);
  const reprice=json(repriceBytes);
  const sourceHash=sha256(r18Bytes);
  const canonicalByCode=new Map(r18.models.map(model=>[String(model.ticker),model]));
  const rows=reprice.models.filter(row=>row.kind==='r18_conditional_model');
  if(!rows.length)throw new Error('no r18_conditional_model rows found');

  for(const row of rows){
    const code=String(row.code);
    const model=canonicalByCode.get(code);
    if(!model)throw new Error(`canonical R18 model missing for ${code}`);
    const oldPrice=finite(row.old_price,`${code}.old_price`);
    const newPrice=finite(row.new_price,`${code}.new_price`);
    row.target=finite(model.target,`${code}.target`);
    row.eps=finite(model.eps,`${code}.eps`);
    row.shares=finite(model.issued_shares,`${code}.issued_shares`)/1_000_000_000;
    row.multiple=finite(model.multiple,`${code}.multiple`);
    row.old_upside_pct=(row.target/oldPrice-1)*100;
    row.new_upside_pct=(row.target/newPrice-1)*100;
    row.candidate_ge_40=row.new_upside_pct>=40;
    row.model_source_sha256=sourceHash;
  }

  const inventory=reprice.source_inventory.filter(item=>
    item.path.endsWith('/proof-extension/r18-unmodeled-directions-20260918.json')||
    item.path==='proof-extension/r18-unmodeled-directions-20260918.json'
  );
  if(inventory.length!==1)throw new Error(`expected one R18 source_inventory row, found ${inventory.length}`);
  inventory[0].exists=true;
  inventory[0].sha256=sourceHash;

  reprice.candidates_ge_40=reprice.models
    .filter(row=>row.target!==null&&row.new_upside_pct>=40)
    .map(row=>({
      code:row.code,
      name:row.name,
      new_upside_pct:row.new_upside_pct,
      q4_gaps:row.q4??[],
      model_gaps:row.gaps??[],
    }));

  const markdown=syncMarkdown(markdownSource,rows);
  fs.writeFileSync(paths.reprice,`${JSON.stringify(reprice,null,2)}\n`);
  fs.writeFileSync(paths.markdown,markdown);
  return {codes:rows.map(row=>String(row.code)),sourceHash};
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const result=syncR18Reprice();
  console.log(`synced ${result.codes.length} R18 reprice rows: ${result.codes.join(', ')}`);
  console.log(`R18 sha256 ${result.sourceHash}`);
}
