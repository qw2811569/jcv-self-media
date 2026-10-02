/**
 * 有幾支 gate 必須「暫時把真檔改壞、看被測程序有沒有翻臉、再還原」——這是唯一能
 * 從被測程序**外面**觀察行為的方法（鐵律 16），不能用讀原始碼取代。
 *
 * 但 R43 發現 `check-owner-status-behavior.mjs` 是用 `fs.unlinkSync` 刪掉兩份出貨
 * 研究原文、直接覆寫 `分享教材/classroom.html`，只靠 `finally` 還原。`finally`
 * **不會**在 SIGINT／SIGTERM 時執行，而這支 gate 就掛在 run-all 的第 33 步——使用
 * 者按一次 Ctrl-C，工作樹就少兩個檔、出貨 HTML 停在被改壞的狀態，而且沒有任何
 * 事後斷言會發現。
 *
 * 這個 helper 把那個形狀收成一件事：
 *   1. 動手**之前**先把原檔複製到 repo 的 .tmp/<tag>/（不是記憶體，程序死了還在）；
 *   2. 有殘留備份就拒絕開跑，先還原再要求人看一眼——不要在壞掉的樹上疊第二次；
 *   3. SIGINT／SIGTERM／SIGHUP／uncaughtException 都掛還原；
 *   4. finally 還原後**逐 byte 驗**，不相等就 throw（還原本身也要有 witness）；
 *   5. 全部成功才刪備份。
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');

/**
 * 還原不是「寫回去就算成功」。這個函式是唯一的還原路徑，寫入後逐 byte
 * 比對；測試可以注入一個會截斷內容的 writer，確認損壞還原會立即失敗。
 */
export const restoreFiles = (originals, backupOf, writeFile = fs.writeFileSync) => {
  for (const {file} of originals) writeFile(file, fs.readFileSync(backupOf(file)));
  const drift = originals.filter(({file, bytes}) => {
    const actual = fs.readFileSync(file);
    return !Buffer.from(actual).equals(Buffer.from(bytes));
  });
  if (drift.length) {
    throw new Error(`restore did not reproduce the original bytes: ${drift.map(({file}) => file).join(', ')}`);
  }
};

/**
 * R43 要求把「這支會改寫 run-all-checks.mjs」的併發危害從註解升級成機制，R44 的
 * lockfile 只擋了**這支 gate 自己**的第二份——它想保護的那個對象（另一個人在同
 * 一棵樹上跑 run-all）根本不讀這個鎖，所以照樣會看到被 mutate 過的 runner。
 * 鎖要成立，兩邊都要讀它：改寫端 acquire，被害端 assert。
 */
export const runnerRewriteLockDir = (root) => path.join(root, '.tmp', 'run-all-wiring-mutation.lock');

/** 回傳還活著的持有者，或 null（不存在／持有者已死；已死的鎖順手清掉）。 */
export const liveRunnerRewriteLockOwner = (lockDir) => {
  if (!fs.existsSync(lockDir)) return null;
  let owner = null;
  try { owner = JSON.parse(fs.readFileSync(path.join(lockDir, 'owner.json'), 'utf8')); } catch {}
  if (owner?.pid) {
    try { process.kill(Number(owner.pid), 0); return owner; } catch (error) { if (error.code !== 'ESRCH') return owner; }
  }
  fs.rmSync(lockDir, {recursive: true, force: true});
  return null;
};

export const acquireRunnerRewriteLock = (lockDir) => {
  const owner = liveRunnerRewriteLockOwner(lockDir);
  if (owner) throw new Error(`run-all wiring mutation is already running (pid ${owner.pid}); refusing concurrent runner rewrite`);
  fs.mkdirSync(path.dirname(lockDir), {recursive: true});
  fs.mkdirSync(lockDir);
  fs.writeFileSync(path.join(lockDir, 'owner.json'), JSON.stringify({pid: process.pid, started: new Date().toISOString()}));
  process.on('exit', () => fs.rmSync(lockDir, {recursive: true, force: true}));
};

/** 被害端：run-all 在鎖被持有時不得開跑，否則它讀到的是被 mutate 過的自己。 */
export const assertRunnerRewriteUnlocked = (lockDir, who) => {
  const owner = liveRunnerRewriteLockOwner(lockDir);
  if (owner) {
    throw new Error(`${who}: check-run-all-wiring-mutation.mjs is rewriting run-all-checks.mjs right now (pid ${owner.pid}, since ${owner.started}); a run started here would read a mutated runner and fail like a real regression. Wait for it, or use a separate worktree.`);
  }
};

export const withTemporaryEdits = ({backupDir, files, apply, run}) => {
  const originals = files.map((file) => ({file, bytes: fs.readFileSync(file)}));
  if (fs.existsSync(backupDir) && fs.readdirSync(backupDir).length) {
    throw new Error(`a previous run of this probe left backups in ${backupDir}; restore those files first (they are the pre-probe originals) and then delete the directory — refusing to mutate a tree that is already in an unknown state`);
  }
  fs.mkdirSync(backupDir, {recursive: true});
  const backupOf = (file) => path.join(backupDir, sha256(Buffer.from(file)).slice(0, 16));
  for (const {file, bytes} of originals) fs.writeFileSync(backupOf(file), bytes);

  let restored = false;
  const restore = () => {
    if (restored) return;
    restored = true;
    restoreFiles(originals, backupOf);
  };
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'];
  const onSignal = (signal) => () => { restore(); process.exit(signal === 'SIGINT' ? 130 : 143); };
  const handlers = signals.map((signal) => { const h = onSignal(signal); process.on(signal, h); return [signal, h]; });
  const onUncaught = (error) => { restore(); throw error; };
  process.on('uncaughtException', onUncaught);

  try {
    apply();
    return run();
  } finally {
    restore();
    for (const [signal, handler] of handlers) process.off(signal, handler);
    process.off('uncaughtException', onUncaught);
    fs.rmSync(backupDir, {recursive: true, force: true});
  }
};
