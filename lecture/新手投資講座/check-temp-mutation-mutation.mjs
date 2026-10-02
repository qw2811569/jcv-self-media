#!/usr/bin/env node
/**
 * 還原驗收的 mutation：把 writer 變成只寫回一半，確認 temp-mutation 會
 * 在 gate 結束前報錯；再走一次正常 writer，確認基準線可以完整還原。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {restoreFiles} from './temp-mutation.mjs';
import {withTemporaryEdits} from './temp-mutation.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'temp-mutation-witness-'));
const file = path.join(dir, 'target.txt');
const backup = path.join(dir, 'backup.bin');
const original = Buffer.from('restore-witness-original-bytes');
fs.writeFileSync(file, Buffer.from('mutated')); 
fs.writeFileSync(backup, original);
const originals = [{file, bytes: original}];
const backupOf = () => backup;

let truncatedCaught = false;
try {
  restoreFiles(originals, backupOf, (target, bytes) => fs.writeFileSync(target, bytes.subarray(0, Math.max(1, Math.floor(bytes.length / 2)))));
} catch (error) {
  truncatedCaught = /restore did not reproduce the original bytes/.test(String(error));
}
if (!truncatedCaught) throw new Error('truncated restore writer survived; byte-level restore witness is not active');

restoreFiles(originals, backupOf);
if (!fs.readFileSync(file).equals(original)) throw new Error('normal restore baseline did not reproduce original bytes');

// stale-backup mutation: a previous interrupted probe must refuse to stack a
// second edit on an unknown tree, and must refuse before apply() runs.
const staleDir = path.join(dir, 'stale-backup');
fs.mkdirSync(staleDir);
fs.writeFileSync(path.join(staleDir, 'leftover'), 'stale');
let staleApplyRan = false;
let staleCaught = false;
try {
  withTemporaryEdits({
    backupDir: staleDir,
    files: [file],
    apply: () => { staleApplyRan = true; },
    run: () => {},
  });
} catch (error) {
  staleCaught = /previous run of this probe left backups/.test(String(error));
}
if (!staleCaught || staleApplyRan) throw new Error('stale backup did not fail closed before apply');
fs.rmSync(staleDir, {recursive: true, force: true});

// signal mutation: run the actual helper in a child, mutate a real temporary
// file, then terminate it. The signal handler must restore bytes and remove
// the durable backup before exiting with the conventional SIGTERM code.
const signalTarget = path.join(dir, 'signal-target.txt');
const signalBackup = path.join(dir, 'signal-backup');
fs.writeFileSync(signalTarget, original);
const helperUrl = pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), 'temp-mutation.mjs')).href;
const childSource = `import fs from 'node:fs'; import {withTemporaryEdits} from ${JSON.stringify(helperUrl)};
const file=${JSON.stringify(signalTarget)}, backupDir=${JSON.stringify(signalBackup)};
withTemporaryEdits({backupDir, files:[file], apply:()=>fs.writeFileSync(file,'signal-mutated'), run:()=>setInterval(()=>{},1000)});`;
const child = spawn(process.execPath, ['--input-type=module', '-e', childSource], {stdio: 'ignore'});
await new Promise((resolve, reject) => {
  const timer = setTimeout(() => child.kill('SIGTERM'), 250);
  child.once('error', reject);
  child.once('exit', (code, signal) => { clearTimeout(timer); resolve({code, signal}); });
});
if (!fs.readFileSync(signalTarget).equals(original)) throw new Error('SIGTERM probe left the target mutated');
if (fs.existsSync(signalBackup) && fs.readdirSync(signalBackup).length) throw new Error('SIGTERM probe left durable backups');

fs.rmSync(dir, {recursive: true, force: true});
console.log(JSON.stringify({result: 'PASS', mutations: ['truncated-writer-killed', 'stale-backup-killed', 'sigterm-restore-killed'], baseline: 'normal-writer-restored'}));
