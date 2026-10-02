#!/usr/bin/env node
/**
 * Make the validation layer durable across a clean checkout.
 * A file existing on disk is not enough: the nested self-media repository
 * must track every script the runner executes and every canonical input it reads.
 *
 * R44 shipped this gate with a hand-written list of 16 names plus the basket.
 * R45 measured that list from outside: a tree rebuilt from the index
 * (`git checkout-index -a --prefix=...`) died on step 2 with
 *   Error: Cannot find module '.../build-course-hub.mjs'
 * while this gate printed {"result":"PASS","tracked":17}. An allowlist answers
 * "is this name staged?", never "does the runner survive a clean checkout?" —
 * a file nobody thought to list is silently exempt. So the required set is now
 * derived from the same STEPS array the runner iterates, from the same
 * check-/verify- disk convention check-user-requirements-consistency.mjs
 * converges on, and from the transitive local import graph of both.
 *
 * Consequence to expect, not a bug: edit any file in this closure and the gate
 * goes red until you `git add` it. That is the whole point — the round that was
 * verified and the tree a clean checkout produces have to be the same bytes.
 *
 * Honest boundary: path literals are read statically, so a path assembled by
 * interpolation at runtime is outside this closure. node_modules is out of
 * scope by design — it is frozen in the round's verifier-environment.json
 * (鐵律 18), not in this repository.
 */
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {STEPS} from './run-all-checks.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = execFileSync('git', ['-C', here, 'rev-parse', '--show-toplevel'], {encoding: 'utf8'}).trim();
const landing = JSON.parse(fs.readFileSync(path.join(here, 'u01-u70-landing-manifest.json'), 'utf8'));

// Entry points: what run-all actually iterates, the --strict-owner tail, every
// validation entry the wiring gate converges on, and every gate deliberately
// pinned out of the runner. All four are the sources that already decide
// whether a gate runs; none of them is a list maintained for this gate alone.
const entryNames = new Set([
  ...STEPS.map(([script]) => script),
  'check-owner-requirements.mjs',
  ...fs.readdirSync(here).filter((f) => /^(check|verify)-.*\.(mjs|cjs)$/.test(f)),
  ...Object.keys(landing._gates_not_in_run_all || {}),
]);

const scripts = new Set();
const data = new Set();
const queue = [...entryNames].map((f) => path.join(here, f)).filter((p) => fs.existsSync(p));
while (queue.length) {
  const file = queue.pop();
  if (scripts.has(file)) continue;
  scripts.add(file);
  const src = fs.readFileSync(file, 'utf8');
  for (const match of src.matchAll(/['"`]([^'"`\n]*\.(?:mjs|cjs|js|json|md|html|txt|csv))['"`]/g)) {
    const raw = match[1];
    if (/^(node:|https?:)/.test(raw)) continue;
    const target = path.resolve(path.dirname(file), raw);
    if (!target.startsWith(repoRoot + path.sep)) continue;
    if (target.includes(`${path.sep}node_modules${path.sep}`)) continue;
    if (target.includes(`${path.sep}.tmp${path.sep}`)) continue;
    if (!fs.existsSync(target) || !fs.statSync(target).isFile()) continue;
    if (/\.(mjs|cjs|js)$/.test(target)) queue.push(target);
    else data.add(target);
  }
}

const rel = (p) => path.relative(repoRoot, p);
const required = [...new Set([...scripts, ...data].map(rel))].sort();

// Vacuous guard: a closure that collapses (bad cwd, renamed runner, a regex that
// stops matching) would report PASS over an empty set, which reads exactly like
// a clean bill of health. The floor is well below today's 53 and well above
// anything a collapsed walk would produce.
if (scripts.size < 30) throw new Error(`script closure collapsed to ${scripts.size} entries; the oracle itself is broken, not the repository`);
if (data.size < 5) throw new Error(`canonical data closure collapsed to ${data.size} entries; the oracle itself is broken, not the repository`);
for (const name of ['run-all-checks.mjs', 'check-user-requirements-consistency.mjs', 'temp-mutation.mjs', 'qualifier-terms.mjs']) {
  if (!required.includes(rel(path.join(here, name)))) throw new Error(`closure lost ${name}; the derivation is broken`);
}

if (process.argv.includes('--print-closure')) {
  process.stdout.write(required.join('\n') + '\n');
  process.exit(0);
}

const missing = required.filter((relPath) => {
  try {
    execFileSync('git', ['-C', repoRoot, 'ls-files', '--error-unmatch', '--', relPath], {stdio: 'ignore'});
    return false;
  } catch {
    return true;
  }
});
// 名字被 stage 過，不代表 stage 的是這一輪真的跑過的那份。R45 量到 53 個檔裡有
// 19 個 index 版本跟工作樹不同——其中一個是 課堂主稿.json，整套教材的來源。
// 用 index 重建一棵樹再跑 run-all 是 39 步裡 23 步紅：新增／刪除看得見，**覆寫
// 完全看不見**，而覆寫跟刪除一樣會讓乾淨 checkout 跑的不是這一輪驗過的東西。
// 所以 oracle 從「這個名字在不在 index」升級成「index 的 blob 是不是這一份」。
const stale = required.filter((relPath) => {
  if (missing.includes(relPath)) return false;
  const staged = execFileSync('git', ['-C', repoRoot, 'ls-files', '-s', '--', relPath], {encoding: 'utf8'}).trim().split(/\s+/)[1];
  const worktree = execFileSync('git', ['-C', repoRoot, 'hash-object', '--', relPath], {encoding: 'utf8'}).trim();
  return !staged || !worktree || staged !== worktree;
});
if (missing.length || stale.length) {
  const lines = [];
  if (missing.length) lines.push(`not tracked at all:\n${missing.join('\n')}`);
  if (stale.length) lines.push(`tracked, but the staged blob is not the file this round ran:\n${stale.join('\n')}`);
  throw new Error(
    `validation assets are reachable from the runner but a clean checkout of ${repoRoot} would not reproduce them:\n${lines.join('\n')}`,
  );
}
console.log(JSON.stringify({result: 'PASS', tracked: required.length, scripts: scripts.size, data: data.size, oracle: 'git ls-files + staged blob equals the file this round ran', repoRoot}));
