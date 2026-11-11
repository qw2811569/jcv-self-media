import fs from 'node:fs';
import crypto from 'node:crypto';
const read = name => JSON.parse(fs.readFileSync(new URL(name, import.meta.url), 'utf8'));
function data() {
  const approval = read('./observer-approval.json');
  if (approval.status !== 'APPROVED_CONDITIONAL_BASKET') throw Error('Candidate basket not approved');
  for (const [name, expected] of Object.entries(approval.files)) {
    if (crypto.createHash('sha256').update(fs.readFileSync(new URL(name, import.meta.url))).digest('hex') !== expected) throw Error(`Candidate basket source changed: ${name}`);
  }
  return read('./basket.json');
}
const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
export function renderCandidateBasket() {
  const d = data();
  const rows = d.candidates.map(x => `<tr><td data-label="個股"><b>${esc(x.code)} ${esc(x.name)}</b></td><td data-label="9/16 條件價差"><b>${esc(x.space_label)}</b></td><td data-label="層級">${esc(x.tier)}</td><td data-label="成立條件">${esc(x.condition)}</td><td data-label="下一個查證">${esc(x.next_check)}</td></tr>`).join('');
  return `<section id="conditional-candidate-basket"><p class="eyebrow">2026-09-16(Wed) 研究籃子 · 歷史估值快照</p><h2>哪些條件曾算出約 40% 價差？</h2><p class="lead"><b>9/24 收盤重算：33 檔底冊中 24 檔有既有基準價，只有緯創的價差超過 40%（+45.86%）；獲利傳導與兩三個月到價尚待驗證，目前沒有三至五檔合格名單。</b>下表保留 9/16 的五檔研究假設，供對照條件怎麼變，不是 9/29 波段名單。</p><div class="score-table-wrap"><table class="score-table"><thead><tr><th>個股</th><th>9/16 條件價差</th><th>層級</th><th>成立條件</th><th>下一個查證</th></tr></thead><tbody>${rows}</tbody></table></div><p><b>怎麼讀：</b>世芯的+43.02%只在研究25倍成立；華邦低緣39.30%、上緣40.41%；技嘉與勤誠是外部年度或H2情境橋，不能改寫成2–3個月核心。權證只能在現股故事與條件成立後再談。</p><details><summary>篩選邊界</summary><p>條件價格來自既有同窗／敏感度研究，沒有分配機率，也不保證報酬。下一個查證點未通過，就撤下該條件空間；不以提高倍數湊足3–5檔。</p></details></section>`;
}
