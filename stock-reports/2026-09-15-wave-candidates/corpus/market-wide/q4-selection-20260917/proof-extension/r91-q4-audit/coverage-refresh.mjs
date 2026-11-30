// Observer-only wording refresh. Frozen classroom consumers keep their source.
import { renderResearchCoverage } from '../../../pipeline/research-coverage-view.mjs';
import fs from 'node:fs';
import crypto from 'node:crypto';

export function renderUpdatedResearchCoverage() {
  const evidence = JSON.parse(fs.readFileSync(new URL('./coverage-refresh-evidence.json', import.meta.url), 'utf8'));
  for (const source of evidence.sources) {
    let bytes = fs.readFileSync(new URL(`../${source.path}`, import.meta.url));
    if (source.path === 'research-coverage-status.json') {
      // Undo only the P5 path migration before comparing with the historical approval.
      // Everything else, including JSON layout and pinned values, must still match.
      bytes = Buffer.from(bytes.toString('latin1').replace(
        /^( +"path": ")((?:stock-reports|lecture)\/)/gm,
        '$1docs/self-media/$2',
      ), 'latin1');
    }
    if (crypto.createHash('sha256').update(bytes).digest('hex') !== source.sha256) {
      throw new Error(`Coverage refresh source changed: ${source.path}`);
    }
  }
  let html = renderResearchCoverage();
  const replacements = [
    ['欣興先扣掉一次性業外，再用營收與利潤假設試算；南電、景碩另查。',
      '欣興第二季業外收益約89.25億元，占稅前獲利57.3%。條件試算將未來每季業外設為3億元，再搭配營收、毛利率假設；這3億元是研究假設。官方財報與法說已核對，業外各項能否持續仍要拆解。南電、景碩另查。'],
    ['南亞目前保留轉機觀察，還要拆電子材料、塑化與權益法獲利。',
      '南亞上半年已拆出兩條獲利來源：電子材料帶動本業，南亞科投資收益帶動業外。下一步要估未來四季的產品量價、利潤率與南亞科獲利，才算得出合理股價。'],
  ];
  for (const [before, after] of replacements) {
    if (html.split(before).length !== 2) throw new Error(`Coverage wording anchor changed: ${before}`);
    html = html.replace(before, () => after);
  }
  return html;
}
