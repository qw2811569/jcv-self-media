import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {verifyRunbookSlideEvidence} from './lib/runbook-slide-evidence.mjs';
const master={sections:[
  {id:'first',title:'第一段',time:'開場，依現場',slide:['<h2>第一頁</h2><div class="story-keys"><span>轉機先問改變</span></div>','<h2>第二頁</h2>']},
  {id:'second',title:'第二段',time:'休息後約十分鐘',slide:['<h2>第三頁</h2>']},
]};
const deck='<section class="slide lay-agenda"><h2>導覽</h2></section>'+['第一頁','第二頁','第三頁'].map(x=>`<section class="slide"><h2>${x}</h2></section>`).join('');
const row=(n,title,cue)=>`<tr><td class="pg">p${n}</td><td class="tt">${title}</td><td class="kk">${cue}</td></tr>`;
const card=(title,time,rows)=>`<article class="seg"><h2>${title}<span class="rng">頁碼</span></h2><p class="pace">參考節奏：${time}</p><p class="first">第一句：我們先看故事怎麼變。</p><table><tbody>${rows}</tbody></table></article>`;
const printed=card('第一段','開場，依現場',row(2,'第一頁','轉機先問改變')+row(3,'第二頁','缺貨先查交期'))+card('第二段','休息後約十分鐘',row(4,'第三頁','回到目前買價'));
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'runbook-map-fixture-'));
const result=[];
function run(name,transform,expected) {
  const html=transform(printed);
  fs.writeFileSync(path.join(dir,'print.html'),html);
  const action=()=>verifyRunbookSlideEvidence({master:JSON.parse(fs.readFileSync(path.join(dir,'master.json'),'utf8')),deckHtml:fs.readFileSync(path.join(dir,'deck.html'),'utf8'),printHtml:fs.readFileSync(path.join(dir,'print.html'),'utf8')});
  if(expected) assert.throws(action,expected);else assert.equal(action().result,'PASS');
  result.push({name,pass:true});
}
try {
 fs.writeFileSync(path.join(dir,'master.json'),JSON.stringify(master));fs.writeFileSync(path.join(dir,'deck.html'),deck);
 run('Dynamic fixture: 2 sections/4 deck pages passes',x=>x);
 run('Wrong page number fails',x=>x.replace('p3</td>','p8</td>'),/Invalid deck page/);
 run('Wrong printed title fails',x=>x.replace('class="tt">第二頁','class="tt">错標題'),/title differs/);
 run('Missing whole section fails',x=>x.slice(0,x.lastIndexOf('<article')),/expected one print section/);
 run('Missing a slide row fails',x=>x.replace(row(3,'第二頁','缺貨先查交期'),''),/missing\/extra printed slide/);
 run('Missing opener fails',x=>x.replace('<p class="first">第一句：我們先看故事怎麼變。</p>',''),/opener missing/);
 run('Wrong reference time fails',x=>x.replace('參考節奏：開場，依現場','參考節奏：其他時段'),/reference time differs/);
 run('Empty cue fails',x=>x.replace('轉機先問改變</td>','—</td>'),/empty\/placeholder cue/);
 run('Authored story key omitted fails',x=>x.replace('轉機先問改變</td>','隨便說一點</td>'),/authored cue missing/);
 console.log(JSON.stringify({result:'PASS',checks:result},null,2));
} finally {fs.rmSync(dir,{recursive:true,force:true});}
