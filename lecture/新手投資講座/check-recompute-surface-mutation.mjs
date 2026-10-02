#!/usr/bin/env node
/**
 * `recompute-candidate-space.mjs` 的**列表輸出**是第四個出貨面。
 *
 * 前三面（私人講稿、課後包、投影）早就被 check-conditional-surface 釘住：條件席的
 * 標題數字必須自己帶條件錨。這支 CLI 是逐項落地文件裡寫的「課堂上可照做的決策
 * 工具與明確重算入口」，而 R46 之前它的十二列表把華邦 +42.84%、世芯 +43.02%、
 * 技嘉 +40.00%、勤誠 +41.13% 全部印成跟緯創一樣的「達 40% 門檻」——畫面上五列
 * 達標，而整套分層存在的理由正是「只有一檔基準假設下跨線」。
 *
 * 這支從被測程序**外面**證明新斷言有牙：真的改壞 recompute 的原始碼與主稿的
 * authority，spawn `--check`，看它是不是真的翻紅，再逐 byte 還原。
 */
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {withTemporaryEdits} from './temp-mutation.mjs';

const C = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(C, '../../../..');
const target = path.join(C, 'recompute-candidate-space.mjs');
const master = path.join(C, '課堂主稿.json');

const runCheck = () => {
  const r = spawnSync(process.execPath, [target, '--check'], {cwd: root, encoding: 'utf8'});
  return {status: r.status, output: `${r.stdout}\n${r.stderr}`};
};
const decisive = (out) => (out.split('\n').map((l) => l.trim()).filter(Boolean).find((l) => l.startsWith('- ')) || out.trim().split('\n').at(-1) || '').trim();

const baseline = runCheck();
if (baseline.status !== 0) {
  throw new Error(`baseline 已經是紅的，任何 mutant 都會看起來被殺：${decisive(baseline.output)}`);
}

const swap = (file, from, to) => () => {
  const src = fs.readFileSync(file, 'utf8');
  const hits = src.split(from).length - 1;
  if (hits !== 1) throw new Error(`mutation anchor 在 ${path.basename(file)} 命中 ${hits} 次，預期 1 次：${from.slice(0, 60)}`);
  fs.writeFileSync(file, src.replace(from, to));
};
// The authority note is prose maintained beside the numeric row.  Its wording
// changed in R76, so locate the unique 2344 note by the two sensitivity
// endpoints instead of freezing an obsolete sentence literal.
const clearWinbondAuthorityNote = () => {
  const json = JSON.parse(fs.readFileSync(master, 'utf8'));
  const row = json.candidateAuthority?.find((candidate) => candidate.code === '2344');
  if (!row || typeof row.note !== 'string' || !/39\.30.*40\.41/.test(row.note))
    throw new Error('2344 authority note with 39.30–40.41 sensitivity is absent; mutation lost its target');
  row.note = '';
  fs.writeFileSync(master, `${JSON.stringify(json, null, 2)}\n`);
};

const MUTANTS = [
  {
    name: 'tier-blind-verdict',
    why: '條件席與核心席在「對門檻」欄印出同一句話',
    file: target,
    apply: swap(target, '  return row.tier === \'core\' ? `${base}（同窗基準）` : `${base}｜條件席，見下`;', '  return base;'),
  },
  {
    name: 'dropped-qualifier-block',
    why: '表格底下那段逐列但書整段不印',
    file: target,
    apply: swap(target, "const conditionRows = () => AUTH.filter((r) => r.tier !== 'core' && r.pct >= THRESHOLD);", 'const conditionRows = () => [];'),
  },
  {
    name: 'dropped-single-core-sentence',
    why: '「基準假設下跨過門檻的只有緯創一檔」那一句從輸出消失',
    file: target,
    apply: swap(target, '  say(`同窗模型裡基準假設下跨過 ${THRESHOLD}% 的只有緯創一檔；其餘跨線的都在上面那張但書表裡。`);', '  say(``);'),
  },
  {
    name: 'emptied-authority-note',
    why: 'authority 上華邦那一列的但書被清空，畫面上只剩 +42.84%',
    file: master,
    apply: clearWinbondAuthorityNote,
  },
];

const results = [];
for (const m of MUTANTS) {
  const outcome = withTemporaryEdits({
    backupDir: path.join(root, '.tmp', `recompute-surface-mutation-${m.name}`),
    files: [m.file],
    apply: m.apply,
    run: runCheck,
  });
  const killed = outcome.status !== 0;
  results.push({mutant: m.name, why: m.why, killed, evidence: killed ? decisive(outcome.output) : 'SURVIVED'});
  if (!killed) {
    console.error(JSON.stringify({result: 'FAIL', survived: m.name, why: m.why, output: outcome.output.trim()}, null, 1));
    process.exit(1);
  }
}

const after = runCheck();
if (after.status !== 0) throw new Error(`還原後 baseline 變紅了，工作樹沒有還原乾淨：${decisive(after.output)}`);

console.log(JSON.stringify({
  result: 'PASS',
  mutants: results.length,
  killed: results.filter((r) => r.killed).length,
  results,
  claim: 'recompute 列表輸出的條件席揭露有牙；不驗這些條件會不會成立，也不驗市場結果',
}, null, 1));
