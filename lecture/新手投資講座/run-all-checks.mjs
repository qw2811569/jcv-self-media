// One command instead of twelve. The 2026-09-17 rounds kept re-typing the check
// list out of a brief; a prose list of commands is a decision you pay for again
// every time you run it, and a skipped line looks exactly like a passing one.
//
//   node docs/self-media/lecture/新手投資講座/run-all-checks.mjs
//   node docs/self-media/lecture/新手投資講座/run-all-checks.mjs --strict-owner
//
// Why this is not wired into package.json / CI: .gitignore:81 excludes
// /docs/self-media/, so none of these files exist in a CI checkout. A CI job
// would be checking an empty directory and printing green. Until the course
// materials are tracked, the only honest home for this runner is here, run by
// hand before handing the materials over.
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const C=path.dirname(fileURLToPath(import.meta.url));
const strictOwner=process.argv.includes('--strict-owner');
const STEPS=[
 ['build-course-materials.mjs',['--require-figures'],'rebuild every artefact from 課堂主稿.json'],
 ['check-pen-market-game.mjs',[],'game arithmetic, schedule and deck contract'],
 ['rehearse-pen-market-game.mjs',[],'scripted 15-minute run sheet: 35 quick actions, four table windows, demo/actual separation'],
 ['check-shipped-materials.mjs',[],'string contract on the built artefacts'],
 ['check-stock-reasoning.mjs',[],'seven named stocks have a long-form explanation plus explicit failure conditions'],
 ['check-candidate-board.mjs',[],'original A/B challengers are all on the same comparison table with current candidates'],
 ['check-final-checklist.mjs',[],'final checklist rows, current VM/Artifact receipts and Podcast handoff point to the same release'],
 ['check-flow-layout.mjs',[],'flow diagrams at 1440/1280/1024 and projector sizes'],
 ['check-deck-fits.mjs',[],'every classroom slide fits the frame at 5 viewports'],
 ['check-figures-render.mjs',[],'the shipped illustrations are the reviewed bytes and actually decode'],
 ['check-doc-counts.mjs',[],'the navigation docs state the counts the master actually has'],
 ['check-valuation-units.mjs',[],'%/張/倍 arithmetic holds inside every sentence that states it'],
 ['check-episode-checkpoint-settlement.mjs',[],'public checkpoint blocks match the podcast settlement receipt'],
 ['check-research-support-claims.mjs',[],'every 已建模型 row is backed by its model contract and comparison arithmetic'],
 ['verify-pen-market-projection.cjs',[],'game projection at three viewports'],
 ['sync-current-prep-game.mjs',[],'private coach page parity'],
 ['sync-pen-projection.mjs',[],'game projection public copy'],
 ['check-prep-sync.mjs',[],'historical 90-minute coach untouched'],
 ['check-interaction-time.mjs',[],'sector interaction seconds match coach budget'],
 ['check-source-provenance.mjs',[],'research and candidate sources point to current proof anchors'],
 ['check-cross-doc-facts.mjs',[],'current numbers and release facts agree across entry, handouts and podcast'],
 ['check-current-course-sync.mjs',[],'current R17 labels, exact shipped hashes and U01-U70 matrix stay closed'],
];
const results=[];
let failed=0;
for(const [script,args,why] of STEPS){
 const started=Date.now();
 const r=spawnSync(process.execPath,[path.join(C,script),...args],{cwd:path.resolve(C,'../../../..'),encoding:'utf8'});
 const ok=r.status===0;
 if(!ok)failed++;
 results.push({script,why,ok,status:r.status,seconds:Math.round((Date.now()-started)/100)/10});
 process.stdout.write((ok?'PASS  ':'FAIL  ')+script.padEnd(34)+why+'\n');
 if(!ok){
  process.stderr.write('----- '+script+' stderr -----\n'+(r.stderr||'').trim().split('\n').slice(0,20).join('\n')+'\n');
  process.stderr.write('----- '+script+' stdout tail -----\n'+(r.stdout||'').trim().split('\n').slice(-10).join('\n')+'\n');
 }
}
if(strictOwner){
 const started=Date.now();
 const r=spawnSync(process.execPath,[path.join(C,'check-owner-requirements.mjs')],{cwd:path.resolve(C,'../../../..'),encoding:'utf8'});
 const ok=r.status===0;
 if(!ok)failed++;
 results.push({script:'check-owner-requirements.mjs',why:'owner acceptance gate: research and external evidence',ok,status:r.status,seconds:Math.round((Date.now()-started)/100)/10});
 process.stdout.write((ok?'PASS  ':'FAIL  ')+'check-owner-requirements.mjs'.padEnd(34)+'owner acceptance gate: research and external evidence\n');
 if(!ok){process.stderr.write((r.stdout||'').trim()+'\n');}
}
console.log(JSON.stringify({result:failed?'FAIL':'PASS',ran:results.length,failed,steps:results,
 claim:'arithmetic, string contracts and local Chromium layout only; not a rehearsal, not a projector, not a publication receipt'},null,1));
process.exit(failed?1:0);
