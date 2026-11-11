import fs from 'node:fs';
import crypto from 'node:crypto';
const read = name => JSON.parse(fs.readFileSync(new URL(name, import.meta.url), 'utf8'));
function data() {
  const approval = read('./observer-approval.json');
  if (approval.status !== 'APPROVED_OBSERVER_PENDING_DISCLOSURE') throw Error('Low-orbit disclosure not approved');
  for (const [name, expected] of Object.entries(approval.files)) {
    if (crypto.createHash('sha256').update(fs.readFileSync(new URL(name, import.meta.url))).digest('hex') !== expected) throw Error(`Low-orbit evidence changed: ${name}`);
  }
  return read('./disclosure.json');
}
export function renderLowOrbitPending() {
  const d = data();
  const rows = d.checks.map(x => `<tr><td data-label="要補的數字">${x.item}</td><td data-label="目前證據">${x.evidence}</td><td data-label="目前判定">${x.status}</td></tr>`).join('');
  return `<section id="low-orbit-pending"><p class="eyebrow">昇達科 3491 · 低軌衛星／高速互連</p><h2>營收先放大，歸屬獲利還要拆清楚</h2><p class="lead">8月營收年增93.19%，但併購後合併營收不等於昇達科股東拿到的獲利。這檔先把缺口攤開，避免把故事直接當成每股獲利。</p><div class="score-table-wrap"><table class="score-table"><thead><tr><th>要補的數字</th><th>目前證據</th><th>目前判定</th></tr></thead><tbody>${rows}</tbody></table></div><p><b>結論：保留為研究席，不進同窗估值排名。</b>既有Q3/Q4情境只能說明營收、毛利與合併稅後利潤的範圍，不能直接改寫成歸母EPS。</p><details><summary>為什麼不能直接乘51.32%</summary><p>51.32%是持股比例，不是所有未來合併獲利都可直接乘上的快捷鍵；還要知道巨頻實際併入期間、非控制權益、內部交易與可轉債稀釋。可轉債原始面額12億元、轉換價1778.5元的67.47萬股只是機械敏感度，不能假定全部轉換。</p></details></section>`;
}
