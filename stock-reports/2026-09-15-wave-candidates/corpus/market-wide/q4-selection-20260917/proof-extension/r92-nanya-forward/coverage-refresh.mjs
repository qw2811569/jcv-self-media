// Observer-only factual update. Classroom and scenario valuation consumers stay unchanged.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { renderUpdatedResearchCoverage } from '../r91-q4-audit/coverage-refresh.mjs';
const read = name => JSON.parse(fs.readFileSync(new URL(name, import.meta.url), 'utf8'));
const hash = name => crypto.createHash('sha256').update(fs.readFileSync(new URL(name, import.meta.url))).digest('hex');
const esc = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

export function renderR92ResearchCoverage({ preview = false } = {}) {
  const copy = read('./coverage-copy.json');
  if (!preview) {
    const approval = read('./coverage-approval.json');
    if (approval.status !== 'APPROVED_FOR_OBSERVER' || approval.scope !== 'FACTUAL_COVERAGE_ONLY' ||
        approval.copy_sha256 !== hash('./coverage-copy.json') ||
        approval.renderer_sha256 !== hash('./coverage-refresh.mjs') ||
        approval.review_sha256 !== hash('./valuation-reference/claude-review-correction.md')) {
      throw Error('R92 observer coverage approval missing or stale');
    }
  }
  for (const source of copy.sources) {
    if (hash(source.path) !== source.sha256) throw Error(`R92 coverage source changed: ${source.path}`);
  }
  const old = '南亞上半年已拆出兩條獲利來源：電子材料帶動本業，南亞科投資收益帶動業外。下一步要估未來四季的產品量價、利潤率與南亞科獲利，才算得出合理股價。';
  const html = renderUpdatedResearchCoverage();
  if (html.split(old).length !== 2) throw Error('Nanya coverage anchor changed');
  const paragraphs = copy.paragraphs.map(p => `<p>${esc(p)}</p>`).join('');
  const sources = `<p>${copy.links.map(x => `<a href="${esc(x.url)}">${esc(x.label)}</a>`).join(' · ')}</p>`;
  return html.replace(`<p>${old}</p>`, paragraphs + sources);
}
