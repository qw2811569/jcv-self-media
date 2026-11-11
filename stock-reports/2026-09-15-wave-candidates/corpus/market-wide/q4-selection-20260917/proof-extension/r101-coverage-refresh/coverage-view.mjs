// Observer-only progress summary; frozen teaching keeps its original consumer.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { renderR92ResearchCoverage } from '../r92-nanya-forward/coverage-refresh.mjs';
const esc = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function renderCurrentResearchCoverage({ preview = false } = {}) {
  if (!preview) {
    const approval = JSON.parse(fs.readFileSync(new URL('./approval.json', import.meta.url), 'utf8'));
    if (approval.status !== 'APPROVED_OBSERVER_PROGRESS_ONLY') throw Error('Coverage display not approved');
    for (const [name, expected] of Object.entries(approval.files)) {
      if (crypto.createHash('sha256').update(fs.readFileSync(new URL(name, import.meta.url))).digest('hex') !== expected) throw Error(`Coverage approval stale: ${name}`);
    }
  }
  const data = JSON.parse(fs.readFileSync(new URL('./copy.json', import.meta.url), 'utf8'));
  for (const source of data.sources) {
    const actual = crypto.createHash('sha256').update(fs.readFileSync(new URL(source.path, import.meta.url))).digest('hex');
    if (actual !== source.sha256) throw Error(`Coverage evidence changed: ${source.path}`);
  }
  let html = renderR92ResearchCoverage();
  for (const row of data.updates) {
    const start = `<article class="score-card" data-coverage-direction="${esc(row.direction)}">`;
    if (html.split(start).length !== 2) throw Error(`Coverage direction missing or duplicated: ${row.direction}`);
    const from = html.indexOf(start), to = html.indexOf('</article>', from);
    if (to < 0) throw Error('Unclosed coverage article');
    const old = html.slice(from, to + 10);
    const heading = old.match(/<h3>[\s\S]*?<\/h3>/)?.[0];
    if (!heading) throw Error('Missing coverage heading');
    const paragraphs = row.paragraphs.map(text => `<p>${esc(text)}</p>`).join('');
    const link = row.href ? `<p><a href="${esc(row.href)}">${esc(row.link_label)}</a></p>` : '';
    let retained = row.append ? old.slice(old.indexOf('</h3>') + 5, -10) : '';
    if (row.replace_retained) {
      const {before, after} = row.replace_retained;
      if (retained.split(before).length !== 2) throw Error('Coverage retained anchor changed');
      retained = retained.replace(before, () => esc(after));
    }
    const replacement = `${start}<p class="score-eyebrow">${esc(row.label)}</p>${heading}${retained}${paragraphs}${link}</article>`;
    html = html.slice(0, from) + replacement + html.slice(to + 10);
  }
  return html;
}
