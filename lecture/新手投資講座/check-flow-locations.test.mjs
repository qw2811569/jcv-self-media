import assert from 'node:assert/strict';
import fs from 'node:fs';
import {chromium} from 'playwright';
import {FLOW_LOCATIONS,coverageErrors} from './lib/flow-locations.mjs';
const reading=['ai','sectors','val-pe','val-pb','val-ps'].map(id=>`<section id="${id}"><div class="flow">chain</div></section>`).join('')+'<section id="valuation-diagrams"><div class="quarter-sum">sum</div></section>';
const deck='<section data-slide="1"><p class="profit-context">quarter</p><div class="flow">chain</div></section><section data-slide="2"><h2 id="pe-four-quarter-title">four quarters</h2><div class="quarter-sum">sum</div></section>';
const browser=await chromium.launch({headless:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
const results=[];
try{
 const page=await browser.newPage();
 // Before testing isolated mutations, prove these selectors exist in the actual
 // builder output. Handwritten fixtures must not bless an impossible DOM.
 for(const [file,selectors] of Object.entries(FLOW_LOCATIONS)){
  await page.setContent(fs.readFileSync(new URL(file,import.meta.url),'utf8'));
  const s=await page.evaluate(ss=>({counts:ss.map(selector=>({selector,count:document.querySelectorAll(selector).length})),total:document.querySelectorAll('.flow,.quarter-sum').length}),selectors);
  assert.deepEqual(coverageErrors(s.counts,s.total,selectors),[],`actual builder output: ${file}`);
  results.push({name:`actual builder output: ${file}`,pass:true});
 }

 async function check(name,file,baseline,edit,expected){
  const selectors=FLOW_LOCATIONS[file];
  const state=()=>page.evaluate(ss=>({counts:ss.map(selector=>({selector,count:document.querySelectorAll(selector).length})),total:document.querySelectorAll('.flow,.quarter-sum').length}),selectors);
  await page.setContent(baseline);
  let s=await state();assert.deepEqual(coverageErrors(s.counts,s.total,selectors),[],`${name}: baseline must pass`);
  const before=await page.content();await page.evaluate(edit);
  assert.notEqual(await page.content(),before,`${name}: mutation must change the DOM`);
  s=await state();const errors=coverageErrors(s.counts,s.total,selectors);
  assert.ok(errors.some(e=>e.includes(expected)),`${name}: expected ${expected}; got ${errors.join('; ')}`);
  results.push({name,pass:true,errors});
 }
 for(const file of ['分享教材/after-class.html','奎叔完整備課-2026-09-15.html']){
  const html=reading+(file.startsWith('奎叔')?'<section id="lecturer-self-check"><div class="flow">self check</div></section>':'');
  await check('missing quarter: '+file,file,html,()=>document.querySelector('.quarter-sum').remove(),'#valuation-diagrams .quarter-sum 應有1張，實際0張');
  await check('duplicate substitution: '+file,file,html,()=>{document.querySelector('#val-pb .flow').remove();document.querySelector('#ai').append(document.querySelector('#ai .flow').cloneNode(true));},'#val-pb .flow 應有1張，實際0張');
  await check('wrong lesson: '+file,file,html,()=>document.querySelector('#val-pb').id='unrelated','#val-pb .flow 應有1張，實際0張');
  await check('extra chain: '+file,file,html,()=>document.body.append(document.querySelector('.flow').cloneNode(true)),`實際${FLOW_LOCATIONS[file].length+1}張`);
  if(file.startsWith('奎叔'))await check('missing private self-check',file,html,()=>document.querySelector('#lecturer-self-check .flow').remove(),'#lecturer-self-check .flow 應有1張，實際0張');
 }
 const file='分享教材/classroom.html';
 await check('deck quarter moved to previous slide',file,deck,()=>document.querySelector('[data-slide="1"]').append(document.querySelector('.quarter-sum')),'#pe-four-quarter-title) .quarter-sum 應有1張，實際0張');
 await check('deck fifth slide removed with both charts on fourth',file,deck,()=>{document.querySelector('[data-slide="1"]').append(document.querySelector('.quarter-sum'));document.querySelector('[data-slide="2"]').remove();},'#pe-four-quarter-title) .quarter-sum 應有1張，實際0張');
 await check('deck profit context missing',file,deck,()=>document.querySelector('.profit-context').remove(),':has(.profit-context) .flow 應有1張，實際0張');
 await check('deck missing quarter',file,deck,()=>document.querySelector('.quarter-sum').remove(),'#pe-four-quarter-title) .quarter-sum 應有1張，實際0張');
}finally{await browser.close();}
console.log(JSON.stringify({result:'PASS',scope:'all three surface selectors, isolated DOM mutations; real geometry checked by check-flow-layout',checks:results},null,2));
