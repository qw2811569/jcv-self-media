#!/usr/bin/env node
/**
 * Behaviour calibration for owner statuses.  The consistency gate used to grep
 * the owner gate's source for `status: ... ? 'CLOSED' : 'OPEN'`; a comment could
 * satisfy that check while the status was hard-coded.  This probe removes the
 * evidence that should close each branch and checks the real report flips open.
 *
 * R43：原版用 `fs.unlinkSync` 刪真檔、直接覆寫出貨 HTML，只靠 `finally` 還原。
 * `finally` 在 SIGINT／SIGTERM 下不執行，而這支就掛在 run-all 第 33 步——按一次
 * Ctrl-C 就少兩個研究原文、classroom.html 停在被改壞的狀態，而且沒有事後斷言會
 * 發現。改用 withTemporaryEdits：先落地備份、掛訊號、還原後逐 byte 驗。
 */
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {withTemporaryEdits} from './temp-mutation.mjs';

const C = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(C, '../../../..');
const ownerGate = path.join(C, 'check-owner-requirements.mjs');
const nativeOnly = process.argv.includes('--native-only');
const report = () => {
  const result = spawnSync(process.execPath, [ownerGate, '--report-only'], {
    cwd: root,
    encoding: 'utf8',
  });
  return `${result.stdout}\n${result.stderr}`;
};
const assertOpen = (output, id, label) => {
  if (!new RegExp(`^- ${id.replace('/', '\\/')} \\[OPEN\\]`, 'm').test(output)) {
    throw new Error(`${label}: removing its evidence did not make ${id} OPEN`);
  }
};
const assertClosed = (id, label) => {
  if (!new RegExp(`^- ${id.replace('/', '\\/')} \\[CLOSED\\]`, 'm').test(report())) {
    throw new Error(`${label}: ${id} is not CLOSED before the probe; a baseline that is already open makes every mutant look killed`);
  }
};
const assertPartial = (id, label) => {
  if (!new RegExp(`^- ${id.replace('/', '\\/')} \\[PARTIAL\\]`, 'm').test(report())) {
    throw new Error(`${label}: ${id} is not PARTIAL`);
  }
};

if (!nativeOnly) {
  const master = path.join(C, '課堂主稿.json');
  const masterRaw = fs.readFileSync(master, 'utf8');
  const u49Anchor = 'AI跟我有什麼關係？大健康不是更大的需求嗎？';
  if (!masterRaw.includes(u49Anchor)) throw new Error('U49 direct-answer evidence is missing');
  assertClosed('U49', 'U49 behaviour calibration');
  assertPartial('U61', 'U61 scope calibration');
  withTemporaryEdits({
    backupDir: path.join(root, '.tmp', 'owner-status-behaviour-probe', 'u49'),
    files: [master],
    apply: () => {
      const mutant = masterRaw.replace(u49Anchor, '（已移除的挑戰題）');
      if (mutant.includes(u49Anchor)) throw new Error('U49 mutation left matching evidence behind');
      fs.writeFileSync(master, mutant);
    },
    run: () => assertOpen(report(), 'U49', 'U49 behaviour calibration'),
  });
  assertClosed('U49', 'U49 restored');
  assertPartial('U61', 'U61 remains partial after U49 restore');

  const proofDir = path.resolve(C, '../../stock-reports/2026-09-15-wave-candidates/corpus/market-wide/q4-selection-20260917/proof-extension');
  const claudeNames = ['claude-response-to-root-r2.md', 'method-independent-proof-review.md'];
  const claudeFiles = claudeNames.map((name) => {
    const file = path.join(proofDir, name);
    if (!fs.existsSync(file)) throw new Error(`Claude original is missing: ${name}`);
    return file;
  });
  assertClosed('U27', 'U27 mutual-review behaviour calibration');
  withTemporaryEdits({
    backupDir: path.join(root, '.tmp', 'owner-status-behaviour-probe', 'u27'),
    files: claudeFiles,
    // owner gate 用 existsSync 判斷，所以「不存在」才是這條分支的反例。備份已經先
    // 落地在 .tmp，程序中途死掉也還在，不是只活在記憶體裡。
    apply: () => { for (const file of claudeFiles) fs.unlinkSync(file); },
    run: () => assertOpen(report(), 'U27', 'U27 mutual-review behaviour calibration'),
  });

  const r45ReceiptDir = path.join(C, '完整備課網站驗收/receipts/course-gap-audit-20260919-r45');
  const r45CodexReceipt = path.join(r45ReceiptDir, 'codex-review-r45.md');
  const r45CodexRaw = fs.readFileSync(r45CodexReceipt, 'utf8');
  if (!/correctness:\s*\*\*10\.0\/10\*\*/.test(r45CodexRaw)) {
    throw new Error('R45 Codex receipt is missing the baseline correctness score');
  }
  // U41 deliberately remains OPEN until the current content-layer Claude and
  // Codex 10/10 receipts exist.  The historical R45 program gate is not a
  // closing proof, so a mutation that only removes its score cannot be used as
  // a baseline-closed calibration.  Assert the intended fail-closed state here.
  assertOpen(report(), 'U41', 'U41 current content-layer score is still OPEN');
}

// 封存後即使暫存仍在，判定也必須依 manifest 指定的收據與 retained raw；
// 不要求舊四路 schema，也不能用 receipt 裡的 PASS 布林遮掉位元、版本或來源錯誤。
const manifest = JSON.parse(fs.readFileSync(path.join(C, 'current-materials-manifest.json'), 'utf8'));
const archivedReceipt = path.resolve(C, manifest.private_artifact.native_receipt);
const nativeArchive = path.dirname(archivedReceipt);
const archivedReceiptBytes = fs.readFileSync(archivedReceipt);
const nativeReceipt = JSON.parse(archivedReceiptBytes);
const retainedLane = (nativeReceipt.readback || []).find((lane) => lane.executed !== false && (lane.file_kept === true || (lane.file_kept === undefined && typeof lane.saved_as === 'string')));
if (!retainedLane) throw new Error('current native receipt has no retained raw lane');
const rawName = retainedLane.file || retainedLane.path || retainedLane.saved_as || (retainedLane.lane === 'A' ? 'readback.html' : '');
const rawCandidates = [path.resolve(nativeArchive, rawName), path.resolve(nativeArchive, '..', rawName)];
const rawLane = rawCandidates.find((candidate) => fs.existsSync(candidate));
if (!rawLane) throw new Error(`retained raw is missing: ${rawCandidates.join(' / ')}`);
if (!fs.existsSync(rawLane)) throw new Error(`retained raw is missing: ${rawLane}`);
assertClosed('U04/U28', 'native archive baseline');
withTemporaryEdits({
  backupDir: path.join(root, '.tmp', 'owner-status-behaviour-probe', 'native-archive'),
  files: [rawLane],
  apply: () => fs.appendFileSync(rawLane, '\nCORRUPTED_ARCHIVE_PROBE'),
  run: () => assertOpen(report(), 'U04/U28', 'corrupt archived raw readback must not fall back to temp'),
});
assertClosed('U04/U28', 'native archive restored');
withTemporaryEdits({
  backupDir: path.join(root, '.tmp', 'owner-status-behaviour-probe', 'native-raw-missing'),
  files: [rawLane],
  apply: () => fs.unlinkSync(rawLane),
  run: () => assertOpen(report(), 'U04/U28', 'missing retained raw must fail closed'),
});
assertClosed('U04/U28', 'missing raw restored');
withTemporaryEdits({
  backupDir: path.join(root, '.tmp', 'owner-status-behaviour-probe', 'native-version-pin'),
  files: [archivedReceipt],
  apply: () => {
    const receipt = JSON.parse(archivedReceiptBytes);
    receipt.artifact.version_id = 'wrong-version-id';
    fs.writeFileSync(archivedReceipt, JSON.stringify(receipt));
  },
  run: () => assertOpen(report(), 'U04/U28', 'wrong native version must fail closed'),
});
assertClosed('U04/U28', 'native version restored');
withTemporaryEdits({
  backupDir: path.join(root, '.tmp', 'owner-status-behaviour-probe', 'native-source-pin'),
  files: [archivedReceipt],
  apply: () => {
    const receipt = JSON.parse(archivedReceiptBytes);
    receipt.source.sha256 = `${receipt.source.sha256[0] === '0' ? '1' : '0'}${receipt.source.sha256.slice(1)}`;
    fs.writeFileSync(archivedReceipt, JSON.stringify(receipt));
  },
  run: () => assertOpen(report(), 'U04/U28', 'wrong source SHA pin must fail closed'),
});
assertClosed('U04/U28', 'native source pin restored');

console.log(JSON.stringify({
  result: 'PASS',
  mode: nativeOnly ? 'native-only' : 'full',
  cases: [
    ...(!nativeOnly ? ['U49 direct-answer removal -> OPEN; U61 remains PARTIAL', 'U27 Claude-original removal -> OPEN', 'U41 current content-layer score remains OPEN until two-party receipts exist'] : []),
    'U04/U28 corrupted retained raw -> OPEN; restored -> CLOSED',
    'U04/U28 missing retained raw -> OPEN; restored -> CLOSED',
    'U04/U28 wrong version -> OPEN; restored -> CLOSED',
    'U04/U28 wrong source SHA pin -> OPEN; restored -> CLOSED',
  ],
  baseline: 'closed branches asserted CLOSED; U61 asserted PARTIAL; intentionally open U41 asserted OPEN',
  contract: 'owner status is derived from evidence at runtime; source comments cannot make a hard-coded CLOSED pass; every temporary edit is backed up on disk, signal-safe and byte-verified on restore',
}));
