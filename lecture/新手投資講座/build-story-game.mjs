import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
const C=path.dirname(fileURLToPath(import.meta.url));
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const holdingMarkup=s=>s.holding?`<div class="holding-diagram"><b>${esc(s.holding.title)}</b><span>初始：甲 ${s.holding.initial.甲} 筆＋乙 ${s.holding.initial.乙} 筆＝${s.holding.total} 筆</span><div class="holding-steps">${s.holding.steps.map(x=>`<div><b>${esc(x.label)}</b><div class="pen-pictures" aria-label="甲${x.甲}筆，乙${x.乙}筆">${Array.from({length:s.holding.total},(_,i)=>`<i class="pen-icon ${i<x.甲?'held':''}" aria-hidden="true"></i>`).join('')}</div><span>甲 ${x.甲} ／乙 ${x.乙}</span></div>`).join('')}</div></div>`:'';
export function buildStoryGame(write=false){
 const live=JSON.parse(fs.readFileSync(path.join(C,'game-live/rounds.json'),'utf8'));
 assert.equal(live.schema,'pen-market-rounds/1','game-live rounds schema');
 const d={
  version:'2026-09-20-five-rounds', title:live.title,
  premise:live.disclaimer,
  rules:[
   {id:'rule-roles',title:'你就是股民，只做一個選擇',lines:['買 👍　賣 👎　觀望 ✋','每人最多持一單位；先買，之後才能賣。買或賣扣一格，觀望不扣。','五輪最多四次動作；每人用紙卡記錄。']},
   {id:'rule-play',title:'老師選消息，最後才結算',lines:['老師甲是主力，老師乙發新聞；主持人帶流程，小幫手只切頁。','每輪從同一家公司的兩面消息選一面，先顯示上一輪價與消息。','學員記下當前價並做手勢；老師甲依買賣手勢決定報價，現場人員在平板填入成交價，確認後同步投影。']}
  ],
  rounds:live.rounds.map(r=>({id:`round-${r.round}`,title:`第${r.round}輪：同一家公司的兩面消息`,price:`以平板顯示的現場交易價為準`,lines:[`利多：${r.good}`,`利空：${r.bad}`],teacher:`老師選一面消息，學員先記當前價再做手勢；由現場人員填入本輪成交價，再確認公布。`})),
  reveal:{id:'reveal',title:'第五輪後，翻開全部消息',lines:['逐輪翻開已選與未選的消息。','沒賣的股票按末價計算帳面損益；觀望不扣動作格。']},
  closing:{id:'closing',title:'接回真實市場',lines:['劇本價格不是新聞必然造成的走勢。','接著回到群創真實日K與成交量，核對價格、量和公告時間。']},
  teacherNotes:[
   '本場不到20人、人數浮動：全場直接玩，不分組、不設最低人數。每人拿紙卡，不用手機。',
   '老師甲主力、老師乙發新聞；主持人控節奏，小幫手只切頁。每輪可邀1–2位自願者說一句，沒有固定倒數。',
   '每人最多持一單位，先買才能賣；五輪最多四格動作，買或賣扣一格，觀望不扣。',
   '每輪順序：老師選一面消息→投影新聞與上一輪價格→學員記錄與做手勢→老師結算→填寫並公開現場成交價。'
  ]
 };
 assert.equal(d.rules.length,2,'The audience learns the game in two pages');
 const slides=[...d.rules,...d.rounds,d.reveal,d.closing];
 const body=slides.map((s,i)=>`<section class="slide" ${i?'hidden inert':''} id="${esc(s.id||'news-'+i)}" data-kind="${i<2?'rule':'story'}"><div class="eyebrow">${i<2?'玩法 '+(i+1)+' / 2':'股市小劇場'}</div><h1 tabindex="-1">${esc(s.title)}</h1>${s.price?'<div class="price">'+esc(s.price)+'</div>':''}${s.lines.map(x=>'<p>'+esc(x)+'</p>').join('')}${holdingMarkup(s)}</section>`).join('');
 const projection=`<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(d.title)}</title><style>
:root{--paper:#f5f0e6;--ink:#292721;--red:#ac4934}*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font-family:-apple-system,BlinkMacSystemFont,"PingFang TC",sans-serif}main{max-width:1200px;margin:auto;padding:4vh 5vw}.eyebrow{color:var(--red);font-size:17px;letter-spacing:.15em}h1{font-size:clamp(30px,4.4vw,60px);line-height:1.25;margin:24px 0 38px;max-width:1000px}p{font-size:clamp(21px,2.6vw,36px);line-height:1.6;margin:22px 0;max-width:1020px}.price{font-size:30px;color:var(--red);font-weight:700}.slide{min-height:72vh}.holding-diagram{border-top:2px solid var(--red);border-bottom:1px solid #b8aa96;padding:14px 0;display:grid;gap:8px;font-size:clamp(16px,1.8vw,25px);max-width:1050px}.holding-diagram>b{color:var(--red)}.holding-steps{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}.pen-pictures{display:flex;gap:10px;padding:12px 0}.pen-icon{display:block;width:12px;height:42px;border:2px solid var(--ink);border-radius:3px 3px 7px 7px}.pen-icon.held{background:var(--red);border-color:var(--red)}.holding-steps span{border-left:3px solid var(--red);padding-left:10px;font-size:.78em}footer{display:flex;align-items:center;justify-content:space-between;border-top:1px solid #b8aa96;padding-top:15px;gap:15px}button{font:inherit;font-size:18px;color:var(--ink);background:transparent;border:1px solid #a29583;padding:12px 18px;cursor:pointer}button:disabled{opacity:.35}button:focus-visible{outline:3px solid var(--red)}[hidden]{display:none!important}.note{font-size:13px;color:#766e60;margin-top:20px}@media(max-width:600px){main{padding:24px}.slide{min-height:75vh}h1{margin-bottom:25px}p{font-size:22px}.holding-steps{grid-template-columns:1fr}footer{position:sticky;bottom:0;background:var(--paper);padding-bottom:12px}}
</style></head><body><main>${body}<footer><button id="previous">上一頁</button><span id="page-number"></span><button id="next">下一頁</button></footer><div class="note">${esc(d.premise)}</div></main><script>(()=>{const s=[...document.querySelectorAll('.slide')];let n=0;const prev=document.getElementById('previous'),next=document.getElementById('next');function show(i){n=Math.max(0,Math.min(s.length-1,i));s.forEach((x,j)=>{x.hidden=j!==n;x.inert=j!==n});prev.disabled=n===0;next.disabled=n===s.length-1;document.getElementById('page-number').textContent=(n+1)+' / '+s.length;s[n].querySelector('h1').focus({preventScroll:true});scrollTo(0,0)}prev.onclick=()=>show(n-1);next.onclick=()=>show(n+1);document.addEventListener('keydown',e=>{if(e.altKey||e.ctrlKey||e.metaKey||e.target.closest('button,a,input'))return;if(['ArrowRight','PageDown',' '].includes(e.key)){e.preventDefault();show(n+1)}if(['ArrowLeft','PageUp'].includes(e.key)){e.preventDefault();show(n-1)}});show(0)})();</script></body></html>`;
 const md='# '+d.title+'\n\n現行版本：'+d.version+'。消息讀自 game-live/rounds.json；成交價由現場人員輸入；此檔保留舊檔名以免既有連結失效。\n\n## 觀眾只看兩頁規則\n\n'+d.rules.map((s,i)=>'### 第'+(i+1)+'頁：'+s.title+'\n\n'+s.lines.map(x=>'- '+x).join('\n')).join('\n\n')+'\n\n## 五輪消息，跟現場反應走\n\n'+d.rounds.map((s,i)=>{const r=live.rounds[i];return '### '+s.title+'\n\n'+s.price+'。'+s.lines.join(' ')+'\n\n因子標籤：利多 '+r.goodFactors.join('、')+'；利空 '+r.badFactors.join('、')+'。\n\n主持與老師：'+s.teacher}).join('\n\n')+'\n\n## 揭曉與接課\n\n'+d.reveal.lines.concat(d.closing.lines).join('\n\n')+'\n\n## 講師操作\n\n'+d.teacherNotes.map(x=>'- '+x).join('\n')+'\n';
 const game='<article id="seg-game"><h4>'+esc(d.title)+'</h4><p>兩頁規則、五輪消息，全場個人表態。</p><p><a href="https://34-80-207-76.sslip.io/invest-class/materials/pen-market-game.html" target="_blank" rel="noopener noreferrer">開啟現場互動投影</a>　<a href="https://34-80-207-76.sslip.io/invest-class/materials/pen-game-control.html" target="_blank" rel="noopener noreferrer">開啟老師控制台</a></p><details id="pen-game-ops"><summary>主持與兩位老師怎麼配合</summary>'+d.rounds.map(x=>'<h4>'+esc(x.title)+'</h4><p>'+esc(x.teacher)+'</p>').join('')+d.teacherNotes.map(x=>'<p>'+esc(x)+'</p>').join('')+'</details></article>';
 const island='<script type="application/json" id="pen-projection-html">'+JSON.stringify(projection).replaceAll('<','\\u003c')+'</script>';
 const js='<script>document.getElementById("game-launch")?.addEventListener("click",()=>window.open("https://34-80-207-76.sslip.io/invest-class/materials/pen-market-game.html","_blank","noopener"));</script>'
 const resources={source:'assets/pen-game-story.json',version:d.version,game,projection:island,projectionJS:js};
 // The public projection is a live frontend owned by game-live/projection.html.
 // This builder only refreshes private guide resources; sync-pen-projection.mjs
 // copies the live source to the canonical/podcast public locations.
 resources.projection='';
 for(const [f,b] of [['一支筆市場遊戲-15分鐘教案.md',md],['assets/pen-game-resources.json',JSON.stringify(resources,null,2)+'\n']]){
  const p=path.join(C,f);if(write)fs.writeFileSync(p,b);else assert.equal(fs.readFileSync(p,'utf8'),b,'Story game drift: '+f);
 }
 return {ok:true,version:d.version,rulePages:d.rules.length,frontend:'game-live/projection.html',projectionSha:crypto.createHash('sha256').update(fs.readFileSync(path.join(C,'game-live/projection.html'))).digest('hex')};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))console.log(JSON.stringify(buildStoryGame(process.argv.includes('--write'))));
