#!/usr/bin/env node
/**
 * Strict owner gate for the course.  run-all-checks.mjs proves static build
 * integrity; this gate proves whether the owner's actual acceptance list is
 * closed.  External evidence must be recorded, never inferred from files.
 *
 *   node check-owner-requirements.mjs
 *   node check-owner-requirements.mjs --report-only
 */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const C = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(C, '../../../..');
const matrix = path.join(C, '完整備課網站驗收/2026-09-18-U01-U70逐項對照.md');
const finalChecklist = path.join(C, '完整備課網站驗收/2026-09-18-最終清單複核.md');
const reportOnly = process.argv.includes('--report-only');
const read = (p) => fs.readFileSync(p, 'utf8');
const checks = [
  {
    id: 'U04/U28',
    label: 'Claude 原生私人頁與 R17 本機來源同步',
    status: 'OPEN',
    evidence: '目前 live receipt 是 Version 37 的舊來源；R17 同步 brief 回報本 session 沒有 Artifact 工具，未發布、未四路回讀。',
    closeWhen: '在具備 Artifact publish/read 的 session 用同一 Artifact ID 發布一次，四路 readback 與 R17 私人頁 SHA/bytes 相等。',
  },
  {
    id: 'U23-U25',
    label: '2–3 個月、3–5 檔、每檔現股 40–50% 的同窗口研究門檻',
    status: 'OPEN',
    evidence: 'U23–U25 明列「部分完成」；同窗基準目前只有緯創跨 40%。',
    closeWhen: '同一價格日、同一獲利窗口、同一倍數與期限下，至少 3 檔完成可重算且基準情境跨 40%。',
  },
  {
    id: 'U37',
    label: '嚴格 10/10 的真人、硬體與跨裝置驗收',
    status: 'OPEN',
    evidence: 'U37 與最終清單均標真人彩排、駁二投影、iPhone Safari、跨帳號 viewer 待驗。',
    closeWhen: '留下 35 人四桌彩排、D 教室投影後排、真機 Safari 與第二帳號 Artifact 的可回讀收據。',
  },
  {
    id: 'U49/U61',
    label: '逐題挑戰回答與三條主線的投資層勝出',
    status: 'PARTIAL',
    evidence: '產業因果與問答已完成；但 40–50% 的 3–5 檔投資門檻尚未達成，不能把主線勝出寫成報酬結果。',
    closeWhen: '補足同窗口候選，或在課上明確將主線定位為研究優先序而非報酬保證。',
  },
  {
    id: 'U63',
    label: '20 個產業方向的同深度研究證明',
    status: 'OPEN',
    evidence: 'U63 與最終清單明列只有 10 家有同窗口模型；其餘仍是待補，不能說已證明落後。',
    closeWhen: '每一方向至少有同口徑需求、台灣角色、供給瓶頸、財務與失效條件；或保留明確待補狀態。',
  },
  {
    id: 'U67',
    label: '15 分鐘遊戲的真人互嗆與四桌節奏',
    status: 'OPEN',
    evidence: '腳本與投影已通過；U67 明列尚無真人四桌彩排。',
    closeWhen: '實際四桌各完成三輪快問快答，記錄每輪秒數、主持提示與學員卡住點。',
  },
];

if (!fs.existsSync(matrix) || !fs.existsSync(finalChecklist)) {
  console.error('NO-GO missing audit source:', !fs.existsSync(matrix) ? matrix : finalChecklist);
  process.exit(1);
}
const source = read(matrix) + '\n' + read(finalChecklist);
const missing = checks.filter((c) => {
  const ids = c.id.split(/[\/-]/).filter(Boolean);
  return ids.some((id) => !source.includes(id));
});
if (missing.length) {
  console.error('NO-GO audit matrix missing IDs:', missing.map((c) => c.id).join(', '));
  process.exit(1);
}
console.log('STRICT OWNER ACCEPTANCE GATE');
console.log('Result: NO-GO (static build is not owner completion)');
for (const c of checks) {
  console.log(`- ${c.id} [${c.status}] ${c.label}`);
  console.log(`  evidence: ${c.evidence}`);
  console.log(`  close: ${c.closeWhen}`);
}
console.log(`\nSources: ${path.relative(root, matrix)}; ${path.relative(root, finalChecklist)}`);
console.log('This gate intentionally fails until external/research evidence is attached.');
process.exit(reportOnly ? 0 : 1);
