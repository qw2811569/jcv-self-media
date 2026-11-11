// Draft consumer only. Not imported by the live observer builder.
import fs from 'node:fs';
import { renderUpdatedResearchCoverage } from '../r91-q4-audit/coverage-refresh.mjs';
const esc = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

export function renderNanyaCoverageDraft() {
  const results = JSON.parse(fs.readFileSync(new URL('./scenario-results.json', import.meta.url)));
  const old = '南亞上半年已拆出兩條獲利來源：電子材料帶動本業，南亞科投資收益帶動業外。下一步要估未來四季的產品量價、利潤率與南亞科獲利，才算得出合理股價。';
  const story = '南亞有三個獲利來源：自己賣電子材料、分享南亞科的記憶體獲利，以及台塑石化的煉油石化獲利。八月電子材料營收占59.8%，增加的8.8億元卻被化工減少8.5億元大致抵銷。總營收看似沒動，裡面的生意已在換方向。';
  const conditions = {
    stress: '營收連季下滑，南亞科淨利率降至20%。',
    cooling: '營收回落，南亞科淨利率降至40%。',
    flat: 'Q3營收延續，南亞科淨利率維持55%。',
    expansion: '營收持續成長，南亞科淨利率維持60%。',
  };
  const detail = `<details><summary>看四季獲利如何拆算</summary><p>期間：2026-07-01(Wed)至2027-06-30(Wed)，資料截至2026-09-18(Fri)。以下為研究條件試算；「持平」指Q3營收水準，不代表最可能情境。</p><table><thead><tr><th>營運條件</th><th>四季EPS</th></tr></thead><tbody>${results.scenarios.map(x => `<tr><td>${esc(x.label)}<br><small>${esc(conditions[x.id])}</small></td><td style="white-space:nowrap">${x.four_quarter_eps.toFixed(2)}元</td></tr>`).join('')}</tbody></table><p>南亞科的獲利變化影響最大；南電少數股權、台塑石化存貨損益與稅負分開計算。合理倍數尚未選定，這裡先看生意變化對每股獲利的影響。</p><p>已公布數據：<a href="https://www.npc.com.tw/npcfile/public/report/finreport/20260814172944001.pdf">南亞上半年財報</a>、<a href="https://www.npc.com.tw/npcfile/public/revenue/20260909160448540.pdf">八月營收說明</a>。表內未來條件為研究假設。</p></details>`;
  const html = renderUpdatedResearchCoverage();
  if (html.split(old).length !== 2) throw Error('Nanya coverage anchor changed');
  return html.replace(`<p>${old}</p>`, `<p>${story}</p>${detail}`);
}
