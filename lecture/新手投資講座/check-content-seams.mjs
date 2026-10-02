// Cross-check seams that previously let stale sources and owner-facing prose
// pass the broad string gates. This is source + generated-page parity, not a
// claim that the linked research is public or that a human rehearsal happened.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {parseFragment} from '../../node_modules/parse5/dist/index.js';
const C=path.dirname(fileURLToPath(import.meta.url));
const read=p=>fs.readFileSync(path.join(C,p),'utf8');
const master=JSON.parse(read('課堂主稿.json'));
const manifest=JSON.parse(read('current-materials-manifest.json'));
const entry=read('9月20日-奎叔備課新版入口.md');
const receipt=read('完整備課原生網站-驗收紀錄.md');
const privatePage=read('奎叔完整備課-2026-09-15.html');
// A historical external target cannot inherit the freshness of a later close.
// Inspect its actual paragraph/cell, not a disclaimer elsewhere on the page.
function checkHistoricalTarget(html, name) {
 const text=n=>n.nodeName==='#text'?n.value:(n.childNodes||[]).map(text).join('');
 function visit(n) {
  if(['p','td','li'].includes(n.tagName)) {
   const t=text(n);
   if(t.includes('64.21%')) {
    assert.match(t,/舊/,`${name}: historical target lacks its historical label`);
    assert.match(t,/不作本輪基準|來源沿革/,`${name}: historical target presented as current baseline`);
   }
  }
  for(const c of n.childNodes||[]) visit(c);
 }
 visit(parseFragment(html));
}
for(const [name,body] of [['private',privatePage],['after-class',read('分享教材/after-class.html')],['classroom',read('分享教材/classroom.html')]]) checkHistoricalTarget(body,name);
// One-time investment gains must not silently recur in every forecast quarter.
const proof=path.resolve(C,'../../stock-reports/2026-09-15-wave-candidates/corpus/market-wide/q4-selection-20260917/proof-extension');
const bridges=JSON.parse(fs.readFileSync(path.join(proof,'r18-unmodeled-directions-20260918.json'),'utf8'));
const tsmc=bridges.models.find(x=>x.ticker==='2330');
const tsmcRaw=JSON.parse(fs.readFileSync(path.join(proof,'raw/2330-financials-frozen.json'),'utf8'));
const q2=Object.fromEntries(tsmcRaw.data.filter(x=>x.date==='2026-06-30').map(x=>[x.type,x.value]));
const shares=25932370100;
const retained=(q2.EquityAttributableToOwnersOfParent-2.24*shares)/(q2.PreTaxIncome-63000000000);
const recurring=q2.TotalNonoperatingIncomeAndExpense-63000000000;
const quarterlyOI=45.2e9*32*.57;
const expectedEPS=[quarterlyOI,...Array(3).fill(quarterlyOI*1.05)].reduce((sum,oi)=>sum+(oi+recurring)*retained/shares,0);
assert.equal(tsmc.eps,Number(expectedEPS.toFixed(2)),'TSMC recurring earnings must exclude Vanguard one-time gain');
assert.equal(tsmc.target,Number((expectedEPS*25).toFixed(2)),'TSMC price must use unrounded normalized EPS');
for(const [name,body] of [['master',JSON.stringify(master)],['private',privatePage],['after-class',read('分享教材/after-class.html')]]) {
 assert.doesNotMatch(body,/27\.74%|3040\.11元|3,040\.11元/,`${name}: stale TSMC unnormalized valuation`);
 assert.ok(body.includes('+16.73%'),`${name}: corrected TSMC bridge absent`);
}
// A model's actual quarterly structure must agree with its teaching description.
// This caught an old review note that survived after the model was completed.
const challengerModels=JSON.parse(fs.readFileSync(path.resolve(C,'../../stock-reports/2026-09-15-wave-candidates/corpus/market-wide/q4-selection-20260917/proof-extension/challengers-models.json'),'utf8'));
const acctonQuarters=challengerModels.companies['2345'].base.quarters;
assert.ok(Array.isArray(acctonQuarters),'accton model quarters must be an array');
assert.deepEqual(acctonQuarters.map(q=>q.quarter),['2026Q3','2026Q4','2027Q1','2027Q2'],'accton teaching description requires all four model quarters');
for (const [name,body] of [['master',JSON.stringify(master)],['private',privatePage],['after-class',read('分享教材/after-class.html')]]) {
 assert.doesNotMatch(body,/尚未把2027H1拆成Q1／Q2/,`${name}: description says quarters missing but the model has both`);
}
const archiveReadme=read('archive/README.md');
const finalChecklist=read('完整備課網站驗收/2026-09-18-最終清單複核.md');
const sectors=master.sections.find(x=>x.id==='sectors');
const ps=master.sections.find(x=>x.id==='val-ps');
const accton=master.extensions.find(x=>x.id==='accton-switch');
const quarter=master.extensions.find(x=>x.id==='quarter-tracking');
assert.ok(sectors && ps && accton && quarter,'required sections/extensions missing');
assert.equal((sectors.html.match(/你點的/g)||[]).length,0,'owner-facing 你點的 leaked into sectors source');
assert.match(sectors.html,/大家最常問的三條/,'learner-facing sectors heading missing');
// Locate this issuer within the sector section, then check the same slide's
// supply constraint. A renamed heading must not erase the actual teaching test.
const plain=html=>{const text=n=>n.nodeName==='#text'?n.value:(n.childNodes||[]).map(text).join('');return text(parseFragment(html));};
const issuerHeading=html=>{const tree=parseFragment(html);const headings=[];const walk=n=>{if(/^h[1-3]$/.test(n.tagName||''))headings.push((function text(x){return x.nodeName==='#text'?x.value:(x.childNodes||[]).map(text).join('');})(n));for(const c of n.childNodes||[])walk(c);};walk(tree);return headings.some(t=>t.includes('光聖'));};
const opticalSlides=sectors.slide.filter(x=>typeof x==='object' && issuerHeading(x.html||''));
assert.equal(opticalSlides.length,1,'one optical issuer slide must exist in sectors');
const opticalSlide=opticalSlides[0];
function checkOptical(html){
 const t=plain(html);
 assert.match(t,/光纖原料(?:沒到|分配不到)/,'optical source constraint missing');
 assert.match(t,/缺[」\s]*是阻力不是助力/,'optical supply constraint must explain the adverse consequence');
}
checkOptical(opticalSlide.html);
assert.match(sectors.html,/請一位學員說選哪個、下一個要等的證據是什麼/,'sector interaction must give the lecturer an executable question');
assert.match(sectors.coach,/問一位學員/,'coach must retain interaction guidance');
assert.ok(sectors.stageHtml?.trim(),'sector speaker script missing');
const privateTree=parseFragment(privatePage);
function findNode(node,predicate){if(predicate(node))return node;for(const child of node.childNodes||[]){const found=findNode(child,predicate);if(found)return found;}return null;}
const privateSector=findNode(privateTree,n=>n.attrs?.some(a=>a.name==='id'&&a.value==='sectors'));
assert.ok(privateSector,'private sector lesson missing');
const speaker=findNode(privateSector,n=>n.attrs?.some(a=>a.name==='class'&&a.value.split(/\s+/).includes('stage-only')));
const nodeText=n=>n.nodeName==='#text'?n.value:(n.childNodes||[]).map(nodeText).join('');
assert.ok(speaker && nodeText(speaker).replace(/\s+/g,' ').includes(plain(sectors.stageHtml).replace(/\s+/g,' ')),'actual sector speaker script must reach its private lesson');
for(const [id,e] of [['accton-switch',accton],['quarter-tracking',quarter]]) {
 assert.ok(e.sources.some(s=>String(s.url).includes('challengers-research.md')),`${id} must point to research corpus, not stale observer`);
 assert.ok(!e.sources.some(s=>String(s.url).includes('market-observer.html#proof-extension')),`${id} still points to stale observer`);
}
assert.match(ps.html,/5\.34 ÷ 20\.73% ≈ <b>PE 25\.76倍<\/b>/,'PS-to-PE multiple bridge missing');
assert.match(ps.html,/決選表採25倍，換回約<b>PS 5\.18倍<\/b>/,'PS decision multiple anchor missing');
// 本機輪次與線上承載的輪次分開之後，這兩個標籤都從 manifest 取；
// 另外加一條正向的牙：本機真的走在線上前面時，入口頁必須把這件事講出來，
// 不能只有 manifest 裡有一個沒人讀的欄位。
assert.ok(entry.includes(manifest.local_content_release), 'entry must identify current local content');
assert.ok(entry.includes(manifest.vm_release) && entry.includes(manifest.published_content_release), 'entry must identify the published VM content');
assert.ok(entry.includes(manifest.private_artifact.version), 'entry must identify the published private Artifact');
if (manifest.publish_drift) {
 assert.ok(entry.includes('發布漂移'), 'manifest declares publish drift but the entry page never warns the lecturer');
 assert.ok(/本機檔|列印版/.test(entry), 'entry declares drift without naming the local/printed fallback');
}
assert.ok(!entry.includes('本機最新公開教材已同步到 VM'),'entry still claims local latest is synced to VM');
assert.ok(!entry.includes('`run-all` 共22步'),'entry still carries stale 22-step count');
// Only the current top section is authoritative. Historical sections intentionally
// retain old release labels and must not satisfy the current-release contract.
const currentReceipt = receipt.split('\n# 現行教材')[0];
assert.ok(currentReceipt.includes(manifest.local_content_release) && currentReceipt.includes(manifest.vm_release), 'receipt must identify current local and VM release');
assert.ok(new RegExp(`Artifact[^\\n]*${manifest.private_artifact.version.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\$&')}`).test(currentReceipt), 'receipt must identify the published Artifact version');
// 步數期望值從 runner 推導。硬編 28 的版本每加一支 gate 就要人手改一次文件，
// 而忘記改的那次會紅在「文件」上而不是紅在「少跑了一支 gate」上。
const runAllSteps=(read('run-all-checks.mjs').match(/^ \['/gm)||[]).length;
assert(finalChecklist.includes(`本輪檢查項數：**${runAllSteps}**`),`final checklist must declare ${runAllSteps} checks independently of their execution result`);
assert.ok(!archiveReadme.includes('R16'),'archive README still points to stale R16 receipt');
const pages={classroom:read('分享教材/classroom.html'),after:read('分享教材/after-class.html')};
for(const [name,html] of Object.entries(pages)) {
 assert.equal((html.match(/你點的/g)||[]).length,0,`${name} generated page still has owner-facing 你點的`);
 // R53 keeps the market-implied 25.76x comparison in the reading material;
 // the projector teaches the same-assumption PS 5.18 / PE 25 bridge directly.
 if(name==='classroom') {
  const psTree=parseFragment(html);
  const bridge=findNode(psTree,n=>n.attrs?.some(a=>a.name==='class'&&a.value.split(/\s+/).includes('ps-multiple-bridge')));
  assert.ok(bridge,'classroom PS bridge missing');
  const cue=nodeText(bridge);
  assert.match(cue,/25倍 PE × 20\.73% 歸母淨利率 ≈ 5\.18倍 PS/,'PS bridge must show the same-period multiple conversion');
  assert.match(cue,/同一組獲利假設/,'PS bridge must retain shared assumptions');
  assert.match(cue,/不是第二份證據/,'PS bridge must not count the same model twice');
 }
 else assert.match(html,/25\.76倍/,'reading-page PS multiple bridge missing');
 if(name==='classroom') {
  const renderedOptical=findNode(parseFragment(html),n=>n.attrs?.some(a=>a.name==='data-slide') && /光聖：銅線太遠/.test(nodeText(n)));
  assert.ok(renderedOptical,'optical issuer slide absent from generated deck');
  checkOptical(nodeText(renderedOptical));
 }
}
// A model may cross a threshold only under its earnings and multiple assumptions.
for (const [name, text] of Object.entries({master: JSON.stringify(master), privatePage, ...pages,
  recompute: read('recompute-candidate-space.mjs')})) {
 assert.doesNotMatch(text, /無條件(?:跨|達標)/, `${name}: valuation threshold cannot be described as unconditional`);
}
const hub=read('分享教材/course-hub.html');
assert.match(hub,new RegExp(`當天教材 ${manifest.local_content_release}`),'course hub must identify the classroom content release');
assert.match(hub,/claude\.ai\/code\/artifact\/145917dc-6c65-412d-a76b-b6b77d9a988a/,'course hub must expose the private native lecture link');
assert.doesNotMatch(hub,/你的私人講稿網址|R17 教材|秘密卡分隊發放/,'course hub contains stale placeholder or game copy');
console.log(JSON.stringify({result:'PASS',contracts:['owner-language','source-seam','interaction-parity','ps-multiple-bridge','course-hub-link-parity'],claim:'stale-source and owner-language seams are mechanically covered; no publication or live rehearsal claim'},null,2));
