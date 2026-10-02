#!/usr/bin/env node
/**
 * R43：「gate 存在但沒接在 STEPS 裡」這個 class 在 R42 已經被抓過一次並修掉，
 * 這一輪又在四支新 gate 身上全部復發——因為那條 wiredGates 斷言只看**manifest
 * 具名的**gate，新加的四支一列都沒具名。實測把 check-owner-status-behavior /
 * check-conditional-appendix / 兩支 mutation gate 各自從 STEPS 註解掉，run-all 真
 * 的從 34 步掉到 33 步，而 check-user-requirements-consistency.mjs 仍然 exit 0。
 *
 * 鐵律 16：同一 semantic class 連續兩次穿過修法＝停下重審模型，不是再加一條窄
 * gate。所以改成 normalize（磁碟上每一支 check-*.mjs 都必須在 STEPS 裡，故意不接
 * 的寫在 manifest 的 _gates_not_in_run_all 並附理由），而這支 harness 就是那條
 * normalize 規則的牙——它從**被測程序外**觀察：真的改 run-all、真的重跑 runner
 * 數步數、真的重跑 consistency gate 看它翻紅。
 *
 * ⚠ 這支會暫時改寫 run-all-checks.mjs（withTemporaryEdits：先落地備份、掛訊號、
 *   還原後逐 byte 驗）。**不要在同一棵工作樹上同時跑別的驗證**——別人看到的會是
 *   被 mutate 過的 runner，紅得像真 regression。要平行驗就給它獨立 worktree。
 *
 * 文件裡的「34/34」同理：它跟 STEPS 是兩個來源，R42 寫 31、加三步之後靠人手改五
 * 處。下面第二組 mutation 證明那個數字現在被 STEPS.length 綁住了。
 */
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {withTemporaryEdits, runnerRewriteLockDir, acquireRunnerRewriteLock} from './temp-mutation.mjs';
import {STEPS} from './run-all-checks.mjs';

const C = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(C, '../../../..');
const runAll = path.join(C, 'run-all-checks.mjs');
const consistency = path.join(C, 'check-user-requirements-consistency.mjs');
const finalChecklist = path.join(C, '完整備課網站驗收/2026-09-18-最終清單複核.md');
const decisive = (output) => (output.split('\n').find((line) => /Error:/.test(line)) || output.trim().split('\n').at(-1) || '').trim();

// 這支會改寫 runner；用跨程序 lock 把警告升級成機制。正常退出、例外與
// temp-mutation 的訊號退出都會經過 exit hook；SIGKILL 留下的 lock 會依 PID
// 判斷是否為已死程序，避免把未知髒樹當成可安全重跑。
const lockDir = runnerRewriteLockDir(root);
acquireRunnerRewriteLock(lockDir);

const runConsistency = () => {
  const result = spawnSync(process.execPath, [consistency], {cwd: C, encoding: 'utf8'});
  return {status: result.status, output: `${result.stdout}\n${result.stderr}`};
};
// 真正的被害端 witness：在本程序持有 lock 時，從外面啟動普通 run-all
// 必須立即拒絕；只有 harness 專用的 --list 可以讀同一個 STEPS 陣列。
const blockedRunner = spawnSync(process.execPath, [runAll], {cwd: root, encoding: 'utf8'});
const blockedOutput = `${blockedRunner.stdout}\n${blockedRunner.stderr}`;
if (blockedRunner.status === 0 || !/is rewriting run-all-checks\.mjs right now/.test(blockedOutput)) {
  throw new Error(`runner did not fail closed while the rewrite lock was held: ${blockedOutput}`);
}
// 直接呼叫 run-all 會遞迴（這支自己就掛在 STEPS 裡），所以用 --list：它走的是
// runner 真正迭代的那個迴圈，只是不 spawn 子程序。仍然是從被測程序**外面**數。
const countRunAllSteps = () => {
  const result = spawnSync(process.execPath, [runAll, '--list'], {cwd: root, encoding: 'utf8'});
  if (result.status !== 0) throw new Error(`run-all --list failed: ${result.stderr}`);
  return (result.stdout.match(/^STEP\s/gm) || []).length;
};

const baseline = runConsistency();
if (baseline.status !== 0) throw new Error(`baseline is already red, so every mutant would look killed: ${decisive(baseline.output)}`);

const results = [];
const runAllRaw = fs.readFileSync(runAll, 'utf8');
// 四支本輪新增／改動、而且沒有被任何 manifest row 具名的 gate。
const unnamedGates = [
  'check-owner-status-behavior.mjs',
  'check-conditional-appendix.mjs',
  'check-conditional-appendix-mutation.mjs',
  'check-candidate-board-mutation.mjs',
  'check-conditional-surface.mjs',
  'check-conditional-surface-mutation.mjs',
  'check-temp-mutation-mutation.mjs',
];
for (const gate of unnamedGates) {
  const anchor = `['${gate}',[],`;
  const hits = runAllRaw.split(anchor).length - 1;
  if (hits !== 1) throw new Error(`STEPS anchor for ${gate} hit ${hits} times, expected 1`);
  const outcome = withTemporaryEdits({
    backupDir: path.join(root, '.tmp', 'run-all-wiring-mutation', gate),
    files: [runAll],
    apply: () => fs.writeFileSync(runAll, runAllRaw.replace(anchor, `// ${anchor}`)),
    run: () => {
      // 先從外面確認這一步真的不跑了，不然「gate 翻紅」可能只是巧合。
      const steps = countRunAllSteps();
      if (steps !== STEPS.length - 1) throw new Error(`commenting out ${gate} should drop run-all to ${STEPS.length - 1} steps, observed ${steps}`);
      const probe = runConsistency();
      if (probe.status === 0) throw new Error(`unwired-gate mutation survived: ${gate} is no longer executed and no gate noticed`);
      if (!/is not in run-all-checks.mjs STEPS|not wired/.test(probe.output)) throw new Error(`${gate} mutation failed for an unrelated reason: ${probe.output}`);
      return {steps, error: decisive(probe.output)};
    },
  });
  results.push({name: `unwired-${gate}`, run_all_steps: outcome.steps, error: outcome.error});
}

// 文件的步數宣稱必須跟 STEPS.length 綁死。
const checklistRaw = fs.readFileSync(finalChecklist, 'utf8');
const stale = `本輪檢查項數：**${STEPS.length}**`;
if (!checklistRaw.includes(stale)) throw new Error(`final checklist does not carry "${stale}"; the doc-count anchor is stale`);
const countOutcome = withTemporaryEdits({
  backupDir: path.join(root, '.tmp', 'run-all-wiring-mutation', 'doc-count'),
  files: [finalChecklist],
  apply: () => fs.writeFileSync(finalChecklist, checklistRaw.split(stale).join(`本輪檢查項數：**${STEPS.length - 1}**`)),
  run: () => {
    const probe = runConsistency();
    if (probe.status === 0) throw new Error('stale run-all step count in the final checklist survived');
    if (!/does not state the current run-all step count/.test(probe.output)) throw new Error(`doc-count mutation failed for an unrelated reason: ${probe.output}`);
    return decisive(probe.output);
  },
});
results.push({name: 'stale-doc-step-count', error: countOutcome});

// ── 第三組：版控耐久性（R45 新增）────────────────────────────────────────
// R44 的 check-tracked-validation-assets.mjs 用一份手寫的 16 個檔名清單，跑出
// {"result":"PASS","tracked":17}。同一時間把 index 重建成一棵乾淨的樹
// （git checkout-index -a --prefix=…）再跑 run-all，第 2 步就死在
//   Error: Cannot find module '.../build-course-hub.mjs'
// 列舉只回答得了「這個名字有沒有被 stage」，回答不了「乾淨 checkout 跑不跑得起
// 來」：沒人想到要列的檔案自動豁免。下面的 mutant 從 index 側觀察——把 runner
// 真的會讀到的檔案從 index 拿掉，gate 必須指名它翻紅——最後一支再證明「是新的
// 推導讓它翻紅」，不是別條斷言順便抓到（舊的列舉形狀在同一個輸入上仍然綠）。
const trackedGate = path.join(C, 'check-tracked-validation-assets.mjs');
// root 是外層專案根（run-all 用它當 spawn 的 cwd），**不是**這些檔案所屬的那個
// repo：docs/self-media 是巢狀 repo。拿外層 root 去問 git ls-files 會回空字串，
// 而空字串跟「這個檔沒被追蹤」長得一模一樣——問錯 repo 的 oracle 會安靜地給出
// 看起來合理的答案。所以 index 的每一個問題都問 self-media 自己的 toplevel。
const nestedRoot = spawnSync('git', ['-C', C, 'rev-parse', '--show-toplevel'], {encoding: 'utf8'}).stdout.trim();
if (!nestedRoot || nestedRoot === root) throw new Error(`expected a nested repository under ${root}, resolved ${nestedRoot || '(nothing)'}`);
const git = (...args) => spawnSync('git', ['-C', nestedRoot, ...args], {encoding: 'utf8'});
const indexLine = (rel) => {
  const r = git('ls-files', '-s', '--', rel);
  if (r.status !== 0) throw new Error(`git ls-files -s failed for ${rel}: ${r.stderr}`);
  return r.stdout.trim();
};
// index 是這一組唯一被改動的東西；SIGKILL 以外的每一條離開路徑都要把它放回去，
// 而且是按 blob sha 放回去（用 `git add` 會把當下的工作樹內容重新算一次 hash，
// 那是「看起來還原了」，不是還原）。
const stagedBackup = new Map();
const restoreIndex = () => {
  for (const [rel, line] of [...stagedBackup]) {
    const [mode, sha] = line.split(/\s+/);
    git('update-index', '--add', '--cacheinfo', `${mode},${sha},${rel}`);
    stagedBackup.delete(rel);
  }
};
process.on('exit', restoreIndex);
const unstage = (rel) => {
  const line = indexLine(rel);
  if (!line) throw new Error(`${rel} is not in the index, so this mutant cannot run`);
  stagedBackup.set(rel, line);
  const r = git('update-index', '--force-remove', '--', rel);
  if (r.status !== 0) throw new Error(`could not unstage ${rel}: ${r.stderr}`);
  if (indexLine(rel)) throw new Error(`${rel} is still in the index; the mutation never applied`);
  return line;
};
const restage = (rel) => {
  const line = stagedBackup.get(rel);
  const [mode, sha] = line.split(/\s+/);
  const r = git('update-index', '--add', '--cacheinfo', `${mode},${sha},${rel}`);
  if (r.status !== 0) throw new Error(`could not restore ${rel} to the index: ${r.stderr}`);
  stagedBackup.delete(rel);
  const after = indexLine(rel);
  if (after !== line) throw new Error(`index entry for ${rel} did not come back identical:\n  before ${line}\n  after  ${after}`);
};
const runTrackedGate = () => {
  const r = spawnSync(process.execPath, [trackedGate], {cwd: root, encoding: 'utf8'});
  return {status: r.status, output: `${r.stdout}\n${r.stderr}`};
};

const trackedBaseline = runTrackedGate();
if (trackedBaseline.status !== 0) {
  throw new Error(`tracked-assets baseline is already red, so every mutant would look killed: ${decisive(trackedBaseline.output)}`);
}
// 三個不同的到達路徑：STEPS 直接執行的、只被 import 進來的、以及被當資料讀的。
// 三支都必須各自被指名，而不是撞同一條斷言。
const durabilityTargets = [
  ['steps-script', 'lecture/新手投資講座/build-course-hub.mjs'],
  ['imported-module', 'lecture/新手投資講座/verify-candidate-price-source.mjs'],
  ['canonical-data', 'lecture/新手投資講座/current-materials-manifest.json'],
];
for (const [kind, rel] of durabilityTargets) {
  const before = unstage(rel);
  let probe;
  try {
    probe = runTrackedGate();
  } finally {
    restage(rel);
  }
  if (probe.status === 0) {
    throw new Error(`untracked-validation-asset mutation survived: ${rel} left the index and the durability gate still passed`);
  }
  if (!probe.output.includes(rel)) {
    throw new Error(`the durability gate failed without naming ${rel}, so it was killed for an unrelated reason:\n${probe.output}`);
  }
  const after = indexLine(rel);
  if (after !== before) throw new Error(`index entry for ${rel} drifted across the mutation:\n  before ${before}\n  after  ${after}`);
  results.push({name: `untracked-validation-asset:${kind}`, path: rel, error: decisive(probe.output)});
}

// 歸因：同一個輸入（build-course-hub.mjs 不在 index），R44 的列舉形狀仍然綠。
// 這一支的方向是刻意相反的——它斷言舊形狀 SURVIVED。如果哪天有人把推導改回列
// 舉，新 gate 會跟著變綠，這條就翻紅。
const legacyDir = path.join(root, '.tmp', 'run-all-wiring-mutation', 'legacy-allowlist');
fs.mkdirSync(legacyDir, {recursive: true});
const legacyGate = path.join(legacyDir, 'r44-allowlist-shape.mjs');
fs.writeFileSync(legacyGate, [
  "import fs from 'node:fs';",
  "import path from 'node:path';",
  "import {execFileSync} from 'node:child_process';",
  `const repoRoot = ${JSON.stringify(nestedRoot)};`,
  `const lecturePrefix = ${JSON.stringify(path.relative(nestedRoot, C))};`,
  'const required = [',
  "  'check-user-requirements-consistency.mjs','check-conditional-surface.mjs','check-conditional-surface-mutation.mjs',",
  "  'check-conditional-appendix.mjs','check-conditional-appendix-mutation.mjs','check-candidate-board-mutation.mjs',",
  "  'check-owner-status-behavior.mjs','check-run-all-wiring-mutation.mjs','check-temp-mutation-mutation.mjs',",
  "  'check-content-seams.mjs','check-direction-evidence-matrix.mjs','check-outreach-facts.mjs',",
  "  'check-runbook-slide-map.mjs','qualifier-terms.mjs','temp-mutation.mjs','check-tracked-validation-assets.mjs',",
  '].map((name) => path.join(lecturePrefix, name));',
  "required.push('stock-reports/2026-09-15-wave-candidates/corpus/market-wide/q4-selection-20260917/proof-extension/conditional-candidate-basket-20260918.json');",
  'const missing = required.filter((rel) => {',
  '  if (!fs.existsSync(path.join(repoRoot, rel))) return true;',
  "  try { execFileSync('git', ['-C', repoRoot, 'ls-files', '--error-unmatch', '--', rel], {stdio: 'ignore'}); return false; } catch { return true; }",
  '});',
  'if (missing.length) throw new Error(`validation assets are not tracked:\\n${missing.join(String.fromCharCode(10))}`);',
  "console.log(JSON.stringify({result: 'PASS', tracked: required.length}));",
].join('\n'));
const attributionTarget = 'lecture/新手投資講座/build-course-hub.mjs';
const attributionBefore = unstage(attributionTarget);
let legacyProbe;
let derivedProbe;
try {
  legacyProbe = spawnSync(process.execPath, [legacyGate], {cwd: root, encoding: 'utf8'});
  derivedProbe = runTrackedGate();
} finally {
  restage(attributionTarget);
}
fs.rmSync(legacyDir, {recursive: true, force: true});
if (legacyProbe.status !== 0) {
  throw new Error(`the R44 allowlist shape was expected to survive this input; it failed instead, so the attribution claim is wrong: ${legacyProbe.stderr}`);
}
if (derivedProbe.status === 0) {
  throw new Error('the derived closure passed on the same input as the allowlist; the durability gate has gone back to enumerating');
}
if (indexLine(attributionTarget) !== attributionBefore) {
  throw new Error(`index entry for ${attributionTarget} drifted across the attribution probe`);
}
results.push({
  name: 'attribution:allowlist-shape-is-blind',
  path: attributionTarget,
  legacy_allowlist: `SURVIVED exit 0 ${legacyProbe.stdout.trim()}`,
  derived_closure: `KILLED ${decisive(derivedProbe.output)}`,
});

// 覆寫維度：名字在 index 裡，但 stage 的是舊的那一份。R45 在收工前量到 53 個檔
// 有 19 個是這個狀態（其中一個是 課堂主稿.json，整套教材的來源），用 index 重建
// 的樹跑 run-all 是 23/39 紅。新增與刪除看得見，覆寫看不見，所以這一支只動
// index 的 blob 指標、完全不碰工作樹：gate 必須指名它，理由必須是「staged 的不是
// 這一輪跑的那份」，而不是「沒追蹤」。
const staleTarget = 'lecture/新手投資講座/qualifier-terms.mjs';
const staleBefore = indexLine(staleTarget);
if (!staleBefore) throw new Error(`${staleTarget} is not in the index, so the stale-blob mutant cannot run`);
const staleMode = staleBefore.split(/\s+/)[0];
const mutantBlob = spawnSync('git', ['-C', nestedRoot, 'hash-object', '-w', '--stdin'], {
  encoding: 'utf8',
  input: `${fs.readFileSync(path.join(nestedRoot, staleTarget), 'utf8')}\n// r45 stale-blob mutant\n`,
}).stdout.trim();
if (!/^[0-9a-f]{40}$/.test(mutantBlob)) throw new Error(`could not write a mutant blob: ${mutantBlob}`);
if (mutantBlob === staleBefore.split(/\s+/)[1]) throw new Error('the mutant blob equals the staged blob; this mutant would be a no-op');
stagedBackup.set(staleTarget, staleBefore);
let staleProbe;
try {
  const applied = git('update-index', '--cacheinfo', `${staleMode},${mutantBlob},${staleTarget}`);
  if (applied.status !== 0) throw new Error(`could not point the index at the mutant blob: ${applied.stderr}`);
  if (indexLine(staleTarget) === staleBefore) throw new Error('the stale-blob mutation never applied');
  staleProbe = runTrackedGate();
} finally {
  restage(staleTarget);
}
if (staleProbe.status === 0) {
  throw new Error(`stale-blob mutation survived: ${staleTarget} is staged at a different revision and the durability gate still passed`);
}
if (!staleProbe.output.includes(staleTarget) || !/staged blob is not the file this round ran/.test(staleProbe.output)) {
  throw new Error(`the durability gate went red for the wrong reason on the stale-blob mutant:\n${staleProbe.output}`);
}
if (indexLine(staleTarget) !== staleBefore) throw new Error(`index entry for ${staleTarget} drifted across the stale-blob mutant`);
results.push({name: 'stale-staged-blob', path: staleTarget, error: decisive(staleProbe.output)});

// R44 §2E 記了一條誠實邊界：鎖的修法沒有永久 mutation，因為要從程序外觀察就得
// spawn run-all，而 run-all 的 STEPS 裡就有這支 gate——會遞迴。繞開遞迴不需要新
// 的 env seam：把 runner 複製到 .tmp、只拿掉入口那一行 assert，再從外面啟動那份
// 複本。複本的 STEPS 會去 .tmp 找同名檔案、每一步立刻 MODULE_NOT_FOUND，所以不會
//回頭跑到這支 gate；而我們要觀察的只有一件事——它有沒有在入口被鎖擋下來。
const unlockedDir = path.join(root, '.tmp', 'run-all-wiring-mutation', 'unlocked-runner');
fs.mkdirSync(unlockedDir, {recursive: true});
const unlockedRunner = path.join(unlockedDir, 'run-all-checks.mjs');
const assertCall = "if(!listOnly)assertRunnerRewriteUnlocked(runnerRewriteLockDir(path.resolve(C,'../../../..')),'run-all-checks.mjs');";
if (runAllRaw.split(assertCall).length - 1 !== 1) throw new Error('the lock assert anchor in run-all-checks.mjs did not hit exactly once');
fs.writeFileSync(
  unlockedRunner,
  runAllRaw
    .split("from './temp-mutation.mjs'")
    .join(`from ${JSON.stringify(path.join(C, 'temp-mutation.mjs'))}`)
    .split(assertCall)
    .join('// lock assert removed by the r45 mutant'),
);
const unlockedProbe = spawnSync(process.execPath, [unlockedRunner], {cwd: root, encoding: 'utf8'});
const unlockedOutput = `${unlockedProbe.stdout}\n${unlockedProbe.stderr}`;
fs.rmSync(unlockedDir, {recursive: true, force: true});
if (/is rewriting run-all-checks\.mjs right now/.test(unlockedOutput)) {
  throw new Error('the runner without the entry assert still refused to start; the earlier refusal was not caused by that line');
}
if (!/^(PASS|FAIL)\s/m.test(unlockedOutput)) {
  throw new Error(`the unlocked runner neither refused nor started iterating, so this mutant observed nothing:\n${unlockedOutput.slice(0, 600)}`);
}
results.push({
  name: 'attribution:entry-assert-is-what-refuses',
  removed: 'assertRunnerRewriteUnlocked at the run-all entry point',
  with_assert: 'refused: is rewriting run-all-checks.mjs right now',
  without_assert: 'started iterating while the lock was held',
});

// R44 §6 coverage-1 的另一半：wiring normalize 現在涵蓋 verify-*，但沒有任何
// mutant 走過 verify-* 那條分支。把 manifest 裡 verify-private-coach.mjs 的理由
// 拿掉，consistency gate 必須指名它——否則「涵蓋 verify-*」只是宣稱。
const landingPath = path.join(C, 'u01-u70-landing-manifest.json');
const landingRaw = fs.readFileSync(landingPath, 'utf8');
const verifyPin = 'verify-private-coach.mjs';
if (!landingRaw.includes(`"${verifyPin}"`)) throw new Error(`${verifyPin} is not pinned in _gates_not_in_run_all; this mutant has no anchor`);
const verifyOutcome = withTemporaryEdits({
  backupDir: path.join(root, '.tmp', 'run-all-wiring-mutation', 'verify-pin'),
  files: [landingPath],
  apply: () => {
    const parsed = JSON.parse(landingRaw);
    delete parsed._gates_not_in_run_all[verifyPin];
    fs.writeFileSync(landingPath, `${JSON.stringify(parsed, null, 1)}\n`);
  },
  run: () => {
    const probe = runConsistency();
    if (probe.status === 0) throw new Error(`unpinned ${verifyPin} survived: the wiring normalize does not actually reach verify-* entries`);
    if (!probe.output.includes(verifyPin)) throw new Error(`the consistency gate went red without naming ${verifyPin}:\n${probe.output}`);
    return decisive(probe.output);
  },
});
results.push({name: `unpinned-${verifyPin}`, error: verifyOutcome});

console.log(JSON.stringify({
  result: 'PASS',
  mutations: results,
  run_all_steps: STEPS.length,
  contract: 'a gate that exists but is not wired into run-all STEPS fails the consistency gate, the navigation docs cannot keep a stale step count, and every file the runner reaches must survive a clean checkout of the nested repository',
}));
