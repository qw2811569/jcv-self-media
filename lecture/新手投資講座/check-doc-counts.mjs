// Navigation-doc count gate.
//
// 課堂主稿.json is the single source for the materials, but the three documents
// the lecturer actually navigates by -- the entry page, the data index and the
// acceptance record -- restate its shape in prose: how many sections, deck
// pages, after-class cards, Q&A items, illustrations, game scenes. Nothing bound
// those sentences to the master, so they drift silently.
//
// Found on 2026-09-17 (fourth round): 9月20日-奎叔備課新版入口.md said
// 「23張課後延伸卡」 in its summary and 「22張課後卡」 twelve lines later. The
// master has 23 extensions. Both sentences are in the same file, both are read
// by the same person, and every gate was green.
//
//   node docs/self-media/lecture/新手投資講座/check-doc-counts.mjs
//
// The EXPECTED values are computed here, never typed in: sections/extensions/qa
// from the master, deck pages from the built classroom.html, illustrations from
// the distinct figure assets, game scenes from the game deck. Editing the master
// moves the expectation automatically; only the prose has to catch up.
//
// It is not a list of allowed sentences. For each tracked noun it finds EVERY
// digit bound to that noun by any of the listed phrasings, and then separately
// checks that no digit sits next to the noun WITHOUT having been matched -- so a
// new way of writing the same claim shows up as an unclassified count instead of
// slipping past. Numbers inside a retirement sentence (25頁變26頁) are allowed
// only when that sentence says it changed.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';

const C=path.dirname(fileURLToPath(import.meta.url));
const read=p=>fs.readFileSync(path.join(C,p),'utf8');
const d=JSON.parse(read('課堂主稿.json'));
const deck=read('分享教材/classroom.html');
const hub=read('分享教材/course-hub.html');
const game=read('一支筆市場遊戲-投影版.html');
const runAll=read('run-all-checks.mjs');
const finalChecklist=read('完整備課網站驗收/2026-09-18-最終清單複核.md');

const figureAssets=new Set();
(function walk(n){if(n&&typeof n==='object'){if(!Array.isArray(n)&&n.figure&&n.figure.asset)figureAssets.add(n.figure.asset);
 for(const k of Object.keys(n))walk(n[k]);}})(d);

const TRUTH={
 節主講:{value:d.sections.length,from:'課堂主稿.json sections.length'},
 課堂投影頁:{value:(deck.match(/<section class="slide" data-slide/g)||[]).length,from:'classroom.html 的 slide section 數'},
 課後卡:{value:(d.extensions||[]).length,from:'課堂主稿.json extensions.length'},
 公開課後卡:{value:(d.extensions||[]).filter(x=>x.audience!=='private').length,from:'課堂主稿.json extensions.filter(audience !== private).length'},
 課堂問答:{value:(d.qa||[]).length,from:'課堂主稿.json qa.length'},
 產業實物圖:{value:figureAssets.size,from:'主稿裡用到的相異 figure.asset 數'},
 遊戲幕:{value:(game.match(/class="slide/g)||[]).length,from:'一支筆市場遊戲-投影版.html 的 slide 數'},
};
const hubClaims=hub.match(/([0-9]+)\s*頁投影版/g)||[];
assert.equal(hubClaims.length,1,'course-hub.html 必須有且只有一個投影頁數宣稱');
assert.equal(Number(hubClaims[0].match(/\d+/)[0]),TRUTH.課堂投影頁.value,'course-hub.html 投影頁數必須與 classroom.html 相同');
const expectedRunAll=(runAll.match(/^ \['/gm)||[]).length;
const runAllClaim=/`run-all-checks\.mjs` (\d+)\/(\d+)/.exec(finalChecklist);
assert.ok(runAllClaim, '最終清單必須寫出 run-all 的實際通過數／步驟數');
const runAllPassed=Number(runAllClaim[1]);
const runAllSteps=Number(runAllClaim[2]);
assert.equal(runAllSteps,expectedRunAll,'最終清單 run-all 分母必須跟 runner 步驟數一致');
assert.ok(runAllPassed>=0 && runAllPassed<=runAllSteps,'最終清單 run-all 分子必須是有效的通過數');
const figureClaims=[...finalChecklist.matchAll(/私人(\d+)張、課後(\d+)張、投影(\d+)張/g)];
const figureClaim=figureClaims.at(-1);
assert.ok(figureClaim,'最終清單必須寫出三種教材的圖片數');
const renderedFigureCount=file=> (file.match(/<figure class=\"ink\">/g)||[]).length;
assert.deepEqual(figureClaim.slice(1).map(Number),[renderedFigureCount(read('奎叔完整備課-2026-09-15.html')),renderedFigureCount(read('分享教材/after-class.html')),renderedFigureCount(deck)],'最終清單圖片數必須跟目前成品一致');

// phrasing -> which truth it states. Each regex must capture the number.
const PHRASES=[
 [/公開課後包(?:實際渲染)?(\d+)\s*張/g,'公開課後卡'],
 [/(\d+)\s*節主講/g,'節主講'],
 [/(\d+)\s*頁課堂投影/g,'課堂投影頁'],
 [/課堂投影\s*(\d+)\s*頁/g,'課堂投影頁'],
 [/第三輪\s*(\d+)\s*頁/g,'課堂投影頁'],
 [/投影\s*(\d+)\s*頁/g,'課堂投影頁'],
 [/([0-9]+)\s*頁投影版/g,'課堂投影頁'],
 [/投影從\s*\d+\s*頁變\s*(\d+)\s*頁/g,'課堂投影頁'],
 [/(\d+)\s*張課後延伸卡/g,'課後卡'],
 [/(\d+)\s*張課後卡/g,'課後卡'],
 [/(\d+)\s*張延伸卡/g,'課後卡'],
 [/(\d+)\s*題課堂問答/g,'課堂問答'],
 [/(\d+)\s*題問答/g,'課堂問答'],
 [/(\d+)\s*張手繪產業實物圖/g,'產業實物圖'],
 [/(\d+)\s*張產業實物圖/g,'產業實物圖'],
 [/(\d+)\s*張圖逐張/g,'產業實物圖'],
 [/(\d+)\s*幕/g,'遊戲幕'],
];
// A digit next to one of these nouns that no phrase above claimed is an
// unclassified count: a new wording, not a pass.
// [noun, truth key, the quantifier that noun's count must carry]. The quantifier
// is not decoration: 「投影14幕」 and 「投影26頁」 sit next to the same noun and
// mean different things, so a scan that ignores it invents false alarms, and a
// false alarm kills a gate as surely as a miss.
const NOUNS=[['節主講','節主講','節'],['課堂投影','課堂投影頁','頁'],['投影','課堂投影頁','頁'],
 ['課後延伸卡','課後卡','張'],
 ['公開課後包','公開課後卡','張'],['課後卡','課後卡','張'],['延伸卡','課後卡','張'],
 ['題問答','課堂問答','題'],['課堂問答','課堂問答','題'],['產業實物圖','產業實物圖','張'],['幕','遊戲幕','幕']];
// A stale number is tolerated only when the SAME phrase also states the current
// one and that one is right: 「投影從25頁變26頁」. Not "the line mentions 變" --
// 「固定網址不變」 contains 變 and would have excused a whole paragraph. Measured:
// the loose version let three mutants live.
function retiredInPlace(text,at,truth){
 const w=text.slice(at,at+26);
 for(const m of w.matchAll(/(?:變|改成|→|升到|增為)\s*(\d+)/g)) if(Number(m[1])===truth) return true;
 return false;
}
// Scope boundary, stated rather than implied: this excuses the OLD number only
// because the same phrase states the CURRENT one and that one is checked. It
// does NOT verify the old number was ever true -- there is no oracle for what
// the deck contained two rounds ago, and inventing one would pin history to
// today's build. A mutant that edits only the old value survives on purpose.

const DOCS=['9月20日-奎叔備課新版入口.md','9月20日資料使用索引.md','完整備課原生網站-驗收紀錄.md','完整備課網站驗收/2026-09-18-最終清單複核.md'];
// Current navigation prose is authoritative; explicitly marked historical sections
// keep their old counts as audit evidence and must not be compared with today's build.
const CURRENT_BOUNDARY={
 '9月20日資料使用索引.md':'## 歷史互審紀錄（發布前）',
 '完整備課原生網站-驗收紀錄.md':'## 歷史互審與發布前收據（不代表目前線上狀態）',
};
const problems=[];
const seen=[];
for(const doc of DOCS){
 let raw=read(doc).replace(/\*\*/g,'');
 const boundary=CURRENT_BOUNDARY[doc];
 if(boundary){ const cut=raw.indexOf(boundary); if(cut>=0) raw=raw.slice(0,cut); }
 const claimed=new Set();
 for(const [re,key] of PHRASES){
  re.lastIndex=0;
  for(const m of raw.matchAll(re)){
   const n=Number(m[1]);
   claimed.add(m.index);
   const t=TRUTH[key];
   const retired=n!==t.value&&retiredInPlace(raw,m.index,t.value);
   seen.push({doc,key,text:m[0].trim(),n,ok:n===t.value||retired,retired});
   if(n!==t.value&&!retired)
    problems.push(`${doc} 寫「${m[0].trim()}」，但 ${key} 實際是 ${t.value}（來源：${t.from}）`);
  }
 }
 for(const [noun,key,unit] of NOUNS){
  let i=-1;
  while((i=raw.indexOf(noun,i+1))>=0){
   // look BOTH ways: 「22張課後卡」 and 「課後卡共22張」 are the same claim, and a
   // backwards-only scan let the second one through.
   const back=raw.slice(Math.max(0,i-8),i);
   const fwd=raw.slice(i+noun.length,i+noun.length+8);
   const bm=new RegExp('(\\d+)\\s*'+unit+'?\\s*$').exec(back);
   const fm=new RegExp('^[^0-9\\n]{0,4}(\\d+)\\s*'+unit).exec(fwd);
   for(const [dm,start] of [[bm,bm?i-(back.length-bm.index):0],[fm,fm?i+noun.length+fwd.indexOf(fm[1]):0]]){
    if(!dm)continue;
    if(Number(dm[1])===TRUTH[key].value)continue;          // states the right number, any wording
    if([...claimed].some(c=>Math.abs(c-start)<=10))continue;
    if(retiredInPlace(raw,start,TRUTH[key].value))continue;
    problems.push(`${doc} 有一個沒被任何句式認出來的數字「${dm[1]}…${noun}」（${key}，實際 ${TRUTH[key].value}）：句式換了 gate 就量不到——把句式加進 PHRASES，或改回既有寫法`);
   }
  }
 }
}

assert.deepEqual(problems,[],'\n  - '+problems.join('\n  - ')+'\n');
console.log(JSON.stringify({
 result:'PASS',
 truth:Object.fromEntries(Object.entries(TRUTH).map(([k,v])=>[k,v.value])),
 docs:DOCS,
 statements_checked:seen.length,
 statements:seen,
 claim:'the counts these three navigation docs state match what the master and the built deck actually contain; says nothing about whether the content is right',
},null,1));
