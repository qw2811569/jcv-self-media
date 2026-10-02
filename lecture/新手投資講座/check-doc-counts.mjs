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
import {STEPS as RUN_ALL_STEPS} from './run-all-checks.mjs';

const C=path.dirname(fileURLToPath(import.meta.url));
const read=p=>fs.readFileSync(path.join(C,p),'utf8');
const d=JSON.parse(read('課堂主稿.json'));
assert.ok((d.extensions||[]).every(x => x.audience === 'public' || x.audience === 'private'), '每張課後卡必須明確標示 audience=public 或 private');
const deck=read('分享教材/classroom.html');
const hub=read('分享教材/course-hub.html');
const game=read('一支筆市場遊戲-投影版.html');
const runAll=read('run-all-checks.mjs');
const finalChecklist=read('完整備課網站驗收/2026-09-18-最終清單複核.md');

const researchManifest=JSON.parse(read('research-model-manifest.json'));

// Model coverage is a separate semantic count from the 20-direction table.
// Keep its oracle in the research manifest so a copied QA sentence cannot drift
// while the ordinary slide/card counts still pass.
const modelCoverage={
  modeledCompanies: researchManifest.modeled.length,
  modeledDirections: new Set(researchManifest.modeled.map(x=>x.direction)).size,
  comparableCompanies: researchManifest.comparable_multiple_count,
  unmodeledDirections: researchManifest.unmodeled_directions.length,
};
const modelCoveragePattern=/([0-9]+)\s*個方向完成\s*([0-9]+)\s*家(?:同一獲利窗口|同一獲利期間|同窗口)模型\s*（其中\s*([0-9]+)\s*家有可比倍數）；其餘\s*([0-9]+)\s*個方向/g;
const modelCoverageShortPattern=/其中\s*([0-9]+)\s*家(?:建立同一獲利期間的營運模型|建立同一獲利窗口模型|建立同窗口模型)，\s*([0-9]+)\s*家有可比倍數/g;
// The classroom funnel uses a natural reading order: companies first, then
// modeled directions, followed by comparable companies and unmodeled
// directions. Keep this as a semantic form instead of forcing the prose into
// the older direction-first sentence.
const modelCoverageNaturalPattern=/([0-9]+)\s*家公司、\s*([0-9]+)\s*個方向完成同窗(?:獲利)?模型；其中\s*([0-9]+)\s*家公司有可比倍數，另\s*([0-9]+)\s*個方向待補/g;
const modelCoverageExpected=[modelCoverage.modeledDirections,modelCoverage.modeledCompanies,modelCoverage.comparableCompanies,modelCoverage.unmodeledDirections];
function modelCoverageMismatches(text){
  const bad=new Set();
  for(const m of text.matchAll(modelCoveragePattern)) if(JSON.stringify(m.slice(1).map(Number))!==JSON.stringify(modelCoverageExpected)) bad.add(m[0]);
  for(const m of text.matchAll(modelCoverageShortPattern)) if(JSON.stringify(m.slice(1).map(Number))!==JSON.stringify(modelCoverageExpected.slice(1,3))) bad.add(m[0]);
  for(const m of text.matchAll(modelCoverageNaturalPattern)) if(JSON.stringify([Number(m[2]),Number(m[1]),Number(m[3]),Number(m[4])])!==JSON.stringify(modelCoverageExpected)) bad.add(m[0]);
  return [...bad];
}
function checkModelCoverage(text,label,{full=false}={}){
  const fullClaims=[...text.matchAll(modelCoveragePattern)];
  const shortClaims=[...text.matchAll(modelCoverageShortPattern)];
  const naturalClaims=[...text.matchAll(modelCoverageNaturalPattern)];
  assert.ok(fullClaims.length || shortClaims.length || naturalClaims.length,`${label} 必須宣稱目前模型覆蓋數`);
  for(const m of fullClaims){
    assert.deepEqual(m.slice(1).map(Number),modelCoverageExpected,`${label} 模型覆蓋四項數字與 research-model-manifest 不一致`);
  }
  for(const m of shortClaims){
    assert.deepEqual(m.slice(1).map(Number),[modelCoverage.modeledCompanies,modelCoverage.comparableCompanies],`${label} 模型公司／可比倍數與 research-model-manifest 不一致`);
  }
  for(const m of naturalClaims){
    assert.deepEqual([Number(m[2]),Number(m[1]),Number(m[3]),Number(m[4])],modelCoverageExpected,`${label} 自然語序模型覆蓋四項數字與 research-model-manifest 不一致`);
  }
  if(full) assert.equal(fullClaims.length,1,`${label} QA[5] 必須只有一個模型覆蓋宣稱`);
}
const directionModelPattern=/(?:只有這|只有)\s*([0-9]+)\s*(?:個方向)?(?:做了同窗口估值|進到同窗口模型)/g;
function checkDirectionModelClaims(text,label){
  for(const m of text.matchAll(directionModelPattern))
    assert.equal(Number(m[1]),modelCoverage.modeledDirections,`${label} 同窗口方向數與 research-model-manifest 不一致`);
}

// The model coverage statement is consumed in four different places. Check
// the source QA[5] separately, then check the generated private/classroom/
// after-class consumers as well. A stale sentence in one generated consumer
// must fail even when all ordinary page and figure counts still pass.
assert.ok(Array.isArray(d.qa) && d.qa[5], '課堂主稿必須保留 QA[5] 模型覆蓋問答');
checkModelCoverage(String(d.qa[5].a || ''),'課堂主稿 QA[5]',{full:true});
checkDirectionModelClaims(String(d.qa[5].a || ''),'課堂主稿 QA[5]');
checkModelCoverage(JSON.stringify(d),'課堂主稿全域');
checkDirectionModelClaims(JSON.stringify(d),'課堂主稿全域');
for(const [label,file] of [['私人備課','奎叔完整備課-2026-09-15.html'],['課後頁','分享教材/after-class.html'],['投影','分享教材/classroom.html']]){
  const text=read(file);
  checkModelCoverage(text,label);
  checkDirectionModelClaims(text,label);
}
// Regression fixtures: the former published wording and a one-number edit
// must be rejected by the same parser used above. This keeps a future regex
// broadening from silently accepting a stale or partially edited sentence.
const coverageFixture='目前 10 個方向完成 11 家同一獲利窗口模型（其中 10 家有可比倍數）；其餘 10 個方向仍待補。';
assert.ok(modelCoverageMismatches(coverageFixture).length===1,'舊模型覆蓋句必須被拒絕');
for(const i of [0,1,2,3]){
  const values=[...modelCoverageExpected]; values[i]+=1;
  const mutant=`目前 ${values[0]} 個方向完成 ${values[1]} 家同一獲利窗口模型（其中 ${values[2]} 家有可比倍數）；其餘 ${values[3]} 個方向仍待補。`;
  assert.ok(modelCoverageMismatches(mutant).length===1,`模型覆蓋第 ${i+1} 個數字突變必須被拒絕`);
}
const naturalFixture=`目前 ${modelCoverage.modeledCompanies}家公司、${modelCoverage.modeledDirections}個方向完成同窗獲利模型；其中${modelCoverage.comparableCompanies}家公司有可比倍數，另${modelCoverage.unmodeledDirections}個方向待補。`;
assert.equal(modelCoverageMismatches(naturalFixture).length,0,'投影漏斗自然語序應被接受');
for(const i of [0,1,2,3]){
  const values=[modelCoverage.modeledCompanies,modelCoverage.modeledDirections,modelCoverage.comparableCompanies,modelCoverage.unmodeledDirections]; values[i]+=1;
  const mutant=`目前 ${values[0]}家公司、${values[1]}個方向完成同窗獲利模型；其中${values[2]}家公司有可比倍數，另${values[3]}個方向待補。`;
  assert.equal(modelCoverageMismatches(mutant).length,1,`自然語序模型覆蓋第 ${i+1} 個數字突變必須被拒絕`);
}

// R79 figures may carry additional classes (for example `ink industry-figure`).
// Count the semantic `ink` token in the class attribute instead of requiring
// the attribute to be exactly `class="ink"`; figures without that token remain
// excluded.
const renderedFigureCount = (html) => [...html.matchAll(/<figure\b[^>]*\bclass\s*=\s*["']([^"']*)["'][^>]*>/gi)]
  .filter(([, classes]) => classes.split(/\s+/).includes('ink')).length;

const figureAssets=new Set();
(function walk(n){if(n&&typeof n==='object'){if(!Array.isArray(n)&&n.figure&&n.figure.asset)figureAssets.add(n.figure.asset);
 for(const k of Object.keys(n))walk(n[k]);}})(d);

const TRUTH={
 節主講:{value:d.sections.length,from:'課堂主稿.json sections.length'},
 課堂投影頁:{value:(deck.match(/<section class="slide(?: [^"]*)?" data-slide/g)||[]).length,from:'classroom.html 的 slide section 數'},
 課後卡:{value:(d.extensions||[]).length,from:'課堂主稿.json extensions.length'},
 公開課後卡:{value:(d.extensions||[]).filter(x=>x.audience==='public').length,from:'課堂主稿.json extensions.filter(audience === public).length'},
 課堂問答:{value:(d.qa||[]).length,from:'課堂主稿.json qa.length'},
 產業實物圖:{value:figureAssets.size,from:'主稿裡用到的相異 figure.asset 數'},
 遊戲幕:{value:(game.match(/class="slide/g)||[]).length,from:'一支筆市場遊戲-投影版.html 的 slide 數'},
};
const renderedFigureCounts={
 私人:renderedFigureCount(read('奎叔完整備課-2026-09-15.html')),
 課後:renderedFigureCount(read('分享教材/after-class.html')),
 投影:renderedFigureCount(deck),
};
const hubClaims=hub.match(/([0-9]+)\s*頁投影版/g)||[];
assert.equal(hubClaims.length,1,'course-hub.html 必須有且只有一個投影頁數宣稱');
assert.equal(Number(hubClaims[0].match(/\d+/)[0]),TRUTH.課堂投影頁.value,'course-hub.html 投影頁數必須與 classroom.html 相同');
// 本輪只 pin「幾項」，不 pin「過了沒」：期望值來自 runner 匯出的 STEPS，宣告值是
// 文件裡人手寫的數字，兩個獨立來源對帳。逐處比對而不是取第一處——舊版的 exec()
// 只讀得到全檔第一筆，結果讀到的是一筆歷史紀錄。
const expectedRunAll=RUN_ALL_STEPS.length;
assert.equal(expectedRunAll,(runAll.match(/^ \['/gm)||[]).length,`runner 匯出的 STEPS (${expectedRunAll}) 與 run-all-checks.mjs 原始碼列數不一致`);
const stepClaims=[...finalChecklist.matchAll(/本輪檢查項數：\*\*(\d+)\*\*/g)].map(m=>Number(m[1]));
assert.ok(stepClaims.length>0,'最終清單必須宣告本輪檢查項數');
for(const n of stepClaims) assert.equal(n,expectedRunAll,`最終清單宣告本輪 ${n} 項，runner 的 STEPS 是 ${expectedRunAll} 項`);
for(const m of finalChecklist.matchAll(/`run-all-checks\.mjs`[^\n]{0,40}?(\d+)\/(\d+)/g)){
 const passed=Number(m[1]),steps=Number(m[2]);
 assert.ok(steps>0&&passed>=0&&passed<=steps,`run-all 宣稱 ${passed}/${steps} 不是有效的通過數／步驟數`);
}
const figureClaims=[...finalChecklist.matchAll(/私人(\d+)張、課後(\d+)張、投影(\d+)張/g)];
const figureClaim=figureClaims.at(-1);
assert.ok(figureClaim,'最終清單必須寫出三種教材的圖片數');
assert.deepEqual(figureClaim.slice(1).map(Number),[renderedFigureCount(read('奎叔完整備課-2026-09-15.html')),renderedFigureCount(read('分享教材/after-class.html')),renderedFigureCount(deck)],'最終清單圖片數必須跟目前成品一致');

// phrasing -> which truth it states. Each regex must capture the number.
const PHRASES=[
 [/公開課後包(?:實際渲染)?(\d+)\s*張/g,'公開課後卡'],
 // 「公開 27 張」這種寫法沒有帶「課後包」三個字，所以上一條抓不到。它只出現在
 // 拆公開／私人張數的那種句子裡，不會跟「R20 公開包」這種版本標籤撞到——
 // 版本標籤的數字後面接的是「公開」，不是「公開 N 張」。
 [/公開\s*(\d+)\s*張/g,'公開課後卡'],
 [/(\d+)\s*節主講/g,'節主講'],
 [/(\d+)\s*頁課堂投影/g,'課堂投影頁'],
 [/課堂投影\s*(\d+)\s*頁/g,'課堂投影頁'],
 [/第三輪\s*(\d+)\s*頁/g,'課堂投影頁'],
 [/投影\s*(\d+)\s*頁/g,'課堂投影頁'],
 [/([0-9]+)\s*頁投影版/g,'課堂投影頁'],
 [/投影從\s*\d+\s*頁變\s*(\d+)\s*頁/g,'課堂投影頁'],
 // 用原始碼欄位名 `extensions` 寫張數的句子。名詞掃描雖然也看得到它，但只要同一句
 // 十個字內還有別的被認領的數字（「公開 27 張」就是），proximity 會把它當成已認領
 // 而跳過——所以這個宣稱必須有自己的句式，不能靠鄰居。
 [/extensions\s*(?:現為|共|為)?\s*(\d+)\s*張/g,'課後卡'],
 [/(\d+)\s*張\s*extensions/g,'課後卡'],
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
// 2026-09-19 發現的漏法：「主稿 extensions 現為 30 張：公開 27 張、私人 3 張」。
// 它同時錯了兩個數（實際 32／29），而且句尾還寫著「已由 check-doc-counts.mjs 重新
// 逐句核對」。這支 gate 一個字都沒看到它——因為掃描是以**中文名詞**為錨點，而這句
// 用的是原始碼裡的英文欄位名 `extensions`。名詞表少一個別名，整句就從偵測面消失。
const NOUNS=[['節主講','節主講','節'],['課堂投影','課堂投影頁','頁'],['投影','課堂投影頁','頁'],
 ['課後延伸卡','課後卡','張'],['extensions','課後卡','張'],
 ['公開課後包','公開課後卡','張'],['課後卡','課後卡','張'],['延伸卡','課後卡','張'],
 ['題問答','課堂問答','題'],['課堂問答','課堂問答','題'],['題','課堂問答','題'],['產業實物圖','產業實物圖','張'],['幕','遊戲幕','幕']];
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

const DOCS=['9月20日-奎叔備課新版入口.md','9月20日資料使用索引.md','完整備課原生網站-驗收紀錄.md','完整備課網站驗收/2026-09-18-最終清單複核.md','完整備課網站驗收/2026-09-18-U01-U70逐項對照.md','完整備課網站驗收/完整問題清單逐項落地.md'];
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
 // Figure counts are a three-value tuple, not a single last-match claim. Every
 // current tuple must agree with the rendered artefacts so an older tuple cannot
 // hide behind a newer one.
 for(const m of raw.matchAll(/私人\s*(\d+)\s*張、課後\s*(\d+)\s*張、投影\s*(\d+)\s*張/g)) {
  const values=m.slice(1).map(Number);
  const expected=[renderedFigureCounts.私人,renderedFigureCounts.課後,renderedFigureCounts.投影];
  if(values.some((n,i)=>n!==expected[i])) problems.push(`${doc} 圖片三元組 ${values.join('/')} 與目前渲染 ${expected.join('/')} 不一致`);
 }
 // 舊版要求每一筆宣稱都等於 ${expectedRunAll}/${expectedRunAll}，等於文件得先寫
 // 「全部通過」這支 gate 才會綠——綠的理由是文件自己的宣稱。改成只驗有效範圍；
 // 本輪該宣告的是項數，實際通過數由 runner log 承載。
 for(const m of raw.matchAll(/(?:run-all-checks(?:\.mjs)?[^\n]{0,80}?|本機[^\n]{0,20}?)(\d+)\s*\/\s*(\d+)\s*(?:PASS|全 PASS)|(?:run-all-checks(?:\.mjs)?[^\n]{0,80}?|本機[^\n]{0,20}?)(\d+)\s*步[^\n]{0,20}?PASS/g)) {
  const n=Number(m[1]||m[3]);
  const denominator=Number(m[2]||n);
  if(!(denominator>0&&n>=0&&n<=denominator)) problems.push(`${doc} 的 run-all 宣稱 ${n}/${denominator} 不是有效的通過數／步驟數`);
 }
}

assert.deepEqual(problems,[],'\n  - '+problems.join('\n  - ')+'\n');
console.log(JSON.stringify({
 result:'PASS',
 truth:Object.fromEntries(Object.entries(TRUTH).map(([k,v])=>[k,v.value])),
 docs:DOCS,
 statements_checked:seen.length,
 statements:seen,
  claim:'the counts these six navigation and acceptance docs state match what the master and the built deck actually contain; says nothing about whether the content is right',
},null,1));
