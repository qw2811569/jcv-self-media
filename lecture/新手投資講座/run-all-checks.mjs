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
import {fileURLToPath, pathToFileURL} from 'node:url';
import {runnerRewriteLockDir, assertRunnerRewriteUnlocked} from './temp-mutation.mjs';

const C=path.dirname(fileURLToPath(import.meta.url));
const strictOwner=process.argv.includes('--strict-owner');
// --list 走**同一個迴圈**印出它會跑的每一步，不另外寫第二個列舉（兩個列舉會漂）。
// 給 check-run-all-wiring-mutation.mjs 從程序外面數步數用：讓那支 harness 直接
// 呼叫 run-all 會遞迴，而 grep 原始碼正是 R42 抓到的那個 fail-open。
const listOnly=process.argv.includes('--list');
// STEPS is exported so the landing-manifest gate reads the array this runner
// actually iterates. The old contract was a source-text search for the gate
// name, and a commented-out step still satisfies that: the step stopped
// running while the manifest stayed green. Source text is not the run list.
export const STEPS=[
 ['build-course-materials.mjs',['--require-figures','--after-class-only'],'rebuild the public after-class handout while the classroom deck and private script stay frozen'],
 ['build-course-hub.mjs',['--check'],'course hub is generated from the current local content round and all required links are current'],
 ['check-pen-market-game.mjs',[],'two-rule gesture story, exact seven-page parity, five-pen conservation and schedule contract'],
 ['rehearse-pen-market-game.mjs',[],'floating-attendance gesture simulation and negative controls; no fills, points, tables or timer'],
 ['check-runbook-slide-map.mjs',[],'the run-sheet slide numbers and titles resolve against the built deck, and every timing row has a line'],
 ['check-runbook-slide-map.test.mjs',[],'wrong printed page, title, missing section, missing slide and empty cue are rejected using isolated fixtures'],
 ['build-runsheet-print.mjs',['--check'],'the printed A4 run-sheet fallback is still generated from the current master'],
 ['check-shipped-materials.mjs',[],'string contract on the built artefacts'],
 ['check-stock-reasoning.mjs',[],'seven named stocks have a long-form explanation plus explicit failure conditions'],
 ['check-candidate-board.mjs',[],'original A/B challengers are all on the same comparison table with current candidates'],
 ['check-candidate-board-mutation.mjs',[],'candidate price and derived-space mutations must fail before publication'],
 ['check-conditional-appendix.mjs',[],'private and after-class conditional appendix rows retain canonical qualifiers'],
 ['check-conditional-appendix-mutation.mjs',[],'bare conditional appendix rows must fail before publication'],
 ['check-conditional-surface.mjs',[],'every conditional headline in private, after-class and projector semantic blocks retains its canonical anchor'],
 ['check-conditional-surface-mutation.mjs',[],'bare conditional prose mutations must fail on all three shipped surfaces'],
 ['check-temp-mutation-mutation.mjs',[],'restore verification rejects a truncated write-back'],
 ['check-rendered-tag-leak.mjs',[],'no shipped surface prints an escaped HTML tag as visible text'],
 ['check-content-seams.mjs',[],'owner language, stale research source, interaction parity and PS multiple bridge'],
 ['check-final-checklist.mjs',[],'final checklist rows, current VM/Artifact receipts and Podcast handoff point to the same release'],
 ['check-flow-layout.mjs',[],'flow diagrams at 1440/1280/1024 and projector sizes'],
 ['check-flow-locations.test.mjs',[],'missing chains, duplicate substitutions and wrong teaching locations fail in isolated DOM fixtures'],
 ['check-deck-fits.mjs',[],'every classroom slide fits the frame at 5 viewports'],
 ['verify-local-surface-emulation.mjs',[],'public course surfaces render without horizontal overflow or broken images at a local 390x844 Chrome mobile emulation viewport'],
 ['check-deck-diagram-scale.mjs',[],'valuation diagrams conserve amounts and render faithful proportions and readable labels'],
 ['check-figures-render.mjs',[],'the shipped illustrations are the reviewed bytes and actually decode'],
 ['check-figures-render.test.mjs',[],'isolated fixtures reject wrong images, truncation, missing sources and incorrect tier identities'],
 ['check-outreach-facts.mjs',[],'current outreach, registration, traffic, HTML and PDF facts agree'],
 ['check-doc-counts.mjs',[],'the navigation docs state the counts the master actually has'],
 ['check-valuation-units.mjs',[],'%/張/倍 arithmetic holds inside every sentence that states it'],
 ['recompute-candidate-space.mjs',['--check'],'the twelve-row core/conditional/watch authority is self-consistent and matches the after-class decision table row by row'],
 ['check-recompute-surface-mutation.mjs',[],'the recompute CLI must not print a conditional seat as an unconditional 40% pass'],
 ['check-episode-checkpoint-settlement.mjs',[],'public checkpoint blocks match the podcast settlement receipt'],
 ['check-research-support-claims.mjs',[],'every 已建模型 row is backed by its model contract and comparison arithmetic'],
 ['check-direction-evidence-matrix.mjs',[],'all 20 directions expose the same evidence questions and explicit pending states'],
 ['verify-pen-market-projection.cjs',[],'game projection at three viewports'],
 ['sync-current-prep-game.mjs',[],'private coach page parity'],
 ['sync-pen-projection.mjs',[],'game projection public copy'],
 ['check-prep-sync.mjs',[],'historical 90-minute coach untouched'],
 ['check-interaction-time.mjs',[],'sector interaction seconds match coach budget'],
 ['check-source-provenance.mjs',[],'research and candidate sources point to current proof anchors'],
 ['check-cross-doc-facts.mjs',[],'current numbers and release facts agree across entry, handouts and podcast'],
 ['check-current-course-sync.mjs',[],'current local/published/VM labels, exact shipped hashes and U01-U70 matrix stay closed'],
 ['check-native-receipt-evidence.mjs',[],'verify exact current Artifact version against retained raw bytes; distinguish recorded reads from independently reverified lanes'],
 ['check-owner-status-behavior.mjs',[],'owner status branches flip OPEN when their closing evidence is removed'],
 ['check-manifest-provenance.mjs',[],'the materials manifest agrees with the files on disk, with the publish receipt it pins, and with itself'],
 ['check-tracked-validation-assets.mjs',[],'validation gates and the canonical basket survive a clean checkout'],
 ['check-run-all-wiring-mutation.mjs',[],'a gate that exists but is not wired into STEPS must fail the consistency gate'],
 ['check-user-requirements-consistency.mjs',[],'U01-U70 statuses, current release, Artifact receipt and conditional-candidate boundary agree'],
];
const isEntry=Boolean(process.argv[1]) && import.meta.url===pathToFileURL(process.argv[1]).href;
if(isEntry){
// --list 是那支 mutation harness 自己在呼叫（它持有鎖，也刻意要讀被 mutate 的
// runner），所以只有真的要跑全套時才擋。單向的鎖不是鎖：改寫端 acquire、被害端
// 也要 assert，否則保護的是自己、放行的是它要保護的那個人。
if(!listOnly)assertRunnerRewriteUnlocked(runnerRewriteLockDir(path.resolve(C,'../../../..')),'run-all-checks.mjs');
const results=[];
let failed=0;
for(const [script,args,why] of STEPS){
 if(listOnly){process.stdout.write('STEP  '+script+'\n');continue;}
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
if(listOnly){process.stdout.write(JSON.stringify({result:'LIST',steps:STEPS.length})+'\n');process.exit(0);}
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
}
