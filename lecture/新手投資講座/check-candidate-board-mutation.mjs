import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const C=path.dirname(fileURLToPath(import.meta.url));
// 收據記「哪一條斷言紅的」，而不是堆疊裡的第五行——後者對讀的人是零資訊。
const decisiveLine=output=>(output.split('\n').find(line=>/Error:|AssertionError/.test(line))||output.trim().split('\n').at(-1)||'').trim();
const basketPath=path.resolve(C,'../../stock-reports/2026-09-15-wave-candidates/corpus/market-wide/q4-selection-20260917/proof-extension/conditional-candidate-basket-20260918.json');
const basket=JSON.parse(fs.readFileSync(basketPath,'utf8'));
const mutant=structuredClone(basket);
const row=mutant.candidates.find(candidate=>candidate.code==='3661');
if(!row) throw new Error('mutation fixture missing 3661');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'candidate-board-mutant-'));
const runMutation=(name, mutate, pattern)=>{
 const copy=structuredClone(basket);
 const target=copy.candidates.find(candidate=>candidate.code==='3661');
 mutate(target);
 const mutantPath=path.join(dir,`${name}.json`);
 fs.writeFileSync(mutantPath,JSON.stringify(copy));
 const result=spawnSync(process.execPath,[path.join(C,'check-candidate-board.mjs')],{
  cwd:C,
  env:{...process.env,CANDIDATE_BASKET_PATH:mutantPath},
  encoding:'utf8',
 });
 if(result.status===0) throw new Error(`candidate-board mutation survived: ${name}`);
 const output=`${result.stdout}\n${result.stderr}`;
 if(!pattern.test(output)) throw new Error(`mutation ${name} failed for an unrelated reason: ${output}`);
 return {name,exit_code:result.status,error:decisiveLine(output)};
};
// Keep the displayed space fixed while changing only the target price so the
// arithmetic check, rather than a copied literal, is the failing assertion.
const derivedCheck=runMutation('derived-space',target=>{target.condition_price=99999;},/recomputed|space_pct/);
const receiptCheck=runMutation('frozen-price',target=>{target.price=1;},/conditional basket price|frozen price receipt/);
const preCbCheck=(()=>{
 const copy=structuredClone(basket);
 const target=copy.candidates.find(candidate=>candidate.code==='2344');
 if(!target) throw new Error('mutation fixture missing 2344');
 target.pre_cb_condition_price=99999;
 const mutantPath=path.join(dir,'pre-cb-derived-space.json');
 fs.writeFileSync(mutantPath,JSON.stringify(copy));
 const result=spawnSync(process.execPath,[path.join(C,'check-candidate-board.mjs')],{cwd:C,env:{...process.env,CANDIDATE_BASKET_PATH:mutantPath},encoding:'utf8'});
 if(result.status===0) throw new Error('candidate-board mutation survived: pre-cb-derived-space');
 const output=`${result.stdout}\n${result.stderr}`;
 if(!/pre_cb_space_pct|pre-CB fields incomplete/.test(output)) throw new Error(`pre-CB mutation failed for an unrelated reason: ${output}`);
 return {name:'pre-cb-derived-space',exit_code:result.status,error:decisiveLine(output)};
})();
const labelCheck=runMutation('plain-conditional-label',target=>{target.space_label='+43.02%';},/space_label|plain point estimate|conditional basket evidence/);
// R42：把逐字 label 綁定拿掉之後，出貨 HTML 那一面沒有任何 gate。下面三支
// mutation 打的是同一個 class 的三個不同 surface：canonical label 失去限定詞、
// 條件表那一格只剩裸數字、以及摘要句只剩裸數字。
const masterPath=path.join(C,'課堂主稿.json');
const masterRaw=fs.readFileSync(masterPath,'utf8');
const runMasterMutation=(name, oldText, newText, pattern)=>{
 const hits=masterRaw.split(oldText).length-1;
 if(hits!==1) throw new Error(`master mutation anchor ${name} hit ${hits} times, expected 1`);
 const mutantPath=path.join(dir,`${name}.json`);
 fs.writeFileSync(mutantPath,masterRaw.split(oldText).join(newText));
 const result=spawnSync(process.execPath,[path.join(C,'check-candidate-board.mjs')],{
  cwd:C,
  env:{...process.env,LESSON_MASTER_PATH:mutantPath},
  encoding:'utf8',
 });
 if(result.status===0) throw new Error(`candidate-board master mutation survived: ${name}`);
 const output=`${result.stdout}\n${result.stderr}`;
 if(!pattern.test(output)) throw new Error(`master mutation ${name} failed for an unrelated reason: ${output}`);
 return {name,exit_code:result.status,error:decisiveLine(output)};
};
// R43：這支原本只把 space_label 改成「條件+43.02%」，terms 沒跟著改，於是死在
// 上一條「terms 必須出現在 space_label」——跟 plain-conditional-label 同一條斷言、
// 同一句訊息，兩支 mutant 只量到一件事。改成 canonical 自洽但**只剩自由文字**，
// 打的才是 deriveSurfaceAnchors 那條（自由文字不能當出貨面 anchor）。
const qualifierlessLabelCheck=runMutation('free-text-only-label',target=>{target.space_label='條件+43.02%';target.qualifier_terms=['條件'];},/yields no numeric or multiple anchor/);
const bareCellCheck=runMasterMutation('bare-conditional-cell',
 '<td>基準 1,142.52／<b>+29.39%</b>；上行 1,246.21／<b>+41.13%</b></td><td>19倍下：基準為2026H2 EPS達H1的1.25倍（7、8月月均營收僅為H1的0.99倍，基準也待後續加速支持）；+41.13%須達1.5倍，現有資料不支持把它當基準；1.0倍只有+17.65%</td>',
 '<td><b>+41.13%</b></td><td>19倍敏感度</td>',
 /prints 8210 41\.13% with no canonical anchor/);
const bareSummaryCheck=runMasterMutation('bare-summary-sentence',
 '勤誠基準+29.39%；+41.13%只是H2 EPS達H1的1.5倍上行情境，現有資料不支持把它當基準',
 '勤誠+41.13%',
 /prints 8210 41\.13% with no canonical anchor/);
// R43 ①：qualifier_terms 是作者宣告，宣告本身必須可反證。宣告 headline 自己
// （"41.13"）在 R43 修法前會讓視窗規則永遠命中，出貨板印裸數字照樣 PASS。
const toothlessTermCheck=runMutation('toothless-qualifier-term',target=>{target.qualifier_terms=['43.02'];},/already satisfied by a bare/);
// R43 ②：視窗規則本來只有 8210 有 mutation（另外兩支 label mutant 都死在上游的
// 「terms 必須出現在 space_label」那一條，訊息一模一樣＝同一條斷言重複計次）。
// 這支打 3661，證明規則對第二個席次也有牙。
const bare3661Check=runMasterMutation('bare-r18-row-3661',
 '<td>+43.02%<br>研究倍數：25倍</td>',
 '<td>+43.02%</td>',
 /prints 3661 43\.02% with no canonical anchor/);
fs.rmSync(dir,{recursive:true,force:true});
console.log(JSON.stringify({result:'PASS',mutations:[derivedCheck,receiptCheck,preCbCheck,labelCheck,qualifierlessLabelCheck,bareCellCheck,bareSummaryCheck,toothlessTermCheck,bare3661Check],contract:'derived candidate space, pre-CB sensitivity, frozen price binding, canonical-label honesty, declaration teeth and shipped-board qualifier binding have mutation evidence'}));
