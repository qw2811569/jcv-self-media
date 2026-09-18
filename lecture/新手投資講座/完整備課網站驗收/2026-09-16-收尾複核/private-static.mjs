import fs from 'node:fs';import crypto from 'node:crypto';import {parse} from '../../../docs/self-media/node_modules/parse5/dist/index.js';
const dir='.tmp/course-finish-20260916/private-verification';const file='docs/self-media/lecture/新手投資講座/奎叔完整備課-2026-09-15.html';
const source=fs.readFileSync(file,'utf8'),baseline=fs.readFileSync('.tmp/course-market-wide-20260916/private-v15-baseline.html','utf8');
const walk=n=>[n,...(n.childNodes||[]).flatMap(walk)], attr=(n,k)=>n.attrs?.find(x=>x.name===k)?.value;const nodes=walk(parse(source,{sourceCodeLocationInfo:true})), old=walk(parse(baseline,{sourceCodeLocationInfo:true}));
const text=n=>(n?.nodeName==='#text'?n.value:(n?.childNodes||[]).map(text).join(' ')).replace(/\s+/g,' ').trim();
const id=(k,all=nodes)=>all.find(n=>attr(n,'id')===k);const raw=(k,s=source,all=nodes)=>{const l=id(k,all)?.sourceCodeLocation;return l?s.slice(l.startOffset,l.endOffset):null};
const checks=[];function check(name,ok,detail){checks.push({name,ok,detail});}
for(const k of ['archive-raw-html','archive-card-labels','archive-checklist-labels','locked-data','seg-game'])check(k+' original bytes',raw(k)!==null&&raw(k)===raw(k,baseline,old));
const rows=walk(id('overview')).filter(n=>n.tagName==='tr'&&!(attr(n,'class')||'').split(' ').includes('tot')).map(r=>walk(r).filter(n=>n.tagName==='td')).filter(c=>c.length===6&&/^\d+\s*[–－-]\s*\d+$/.test(text(c[1])));check('75 speaking minutes',rows.reduce((a,c)=>a+Number(text(c[3])),0)===75,rows.map(c=>c.map(text)));
check('overview current three lines',text(id('overview')).includes('ASIC')&&!text(id('overview')).includes('當期強勢的散熱與ODM'));
const front=id('seg-front40');const cards=(front.childNodes||[]).filter(n=>n.tagName==='article');check('actual game first',cards.length===4&&attr(cards[0],'id')==='seg-game');
for(const term of ['ASIC','CCL','散熱','漲','缺','轉','財'])check('new route '+term,text(front).includes(term));
for(const code of ['3443','3324','6274','6782','3029'])check('new comparisons '+code,text(id('seg-handoff')).includes(code));
const ids=nodes.map(n=>attr(n,'id')).filter(Boolean);check('unique IDs',new Set(ids).size===ids.length,ids.filter((x,i)=>ids.indexOf(x)!==i));
const patterns=['兩個明標假設的虛構','下面兩個範例都是虛構','PB 純練習','PB｜虛構','緒論銜接當期觀察','最新市場快照','五個具名觀察案例','V15','v15','原預設比較基準'];const findings=[];
for(const n of nodes.filter(n=>n.nodeName==='#text'&&!['script','style'].includes(n.parentNode?.tagName))){for(const p of patterns)if(n.value.includes(p)){let a=n.parentNode,parents=[];while(a){if(attr(a,'id'))parents.push(attr(a,'id'));a=a.parentNode;}findings.push({pattern:p,text:n.value.trim().slice(0,1000),parents,line:n.sourceCodeLocation?.startLine});}}
const result={sha256:crypto.createHash('sha256').update(source).digest('hex'),checks,findings};fs.writeFileSync(dir+'/static-receipt.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));
