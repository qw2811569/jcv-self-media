import fs from 'node:fs';
import path from 'node:path';

/** Verify that a candidate price_source resolves to the dated proof row. */
export function candidatePriceSourceMatches(basketPath, row) {
  if (!row || typeof row.price_source !== 'string') return false;
  const hash = row.price_source.indexOf('#');
  if (hash < 1) return false;
  const rawPath = row.price_source.slice(0, hash);
  const anchor = row.price_source.slice(hash + 1);
  const relative = rawPath.replace(/^proof-extension\//, '');
  const sourcePath = path.join(path.dirname(basketPath), relative);
  if (!fs.existsSync(sourcePath)) return false;
  let data;
  try { data = JSON.parse(fs.readFileSync(sourcePath, 'utf8')); } catch { return false; }
  const date = anchor.replace(/^price_date=/, '').replace(/^TWSE-MI_INDEX-/, '').replace(/^date=/, '');
  if (Array.isArray(data.comparable_models)) {
    const match = data.comparable_models.find((candidate) => String(candidate.code) === String(row.code) && String(candidate.date ?? candidate.price_date) === date);
    return Boolean(match && Number(match.price) === Number(row.price));
  }
  if (Array.isArray(data.rows)) {
    if (!(data.price_date === date || data.requested_date === date)) return false;
    const match = data.rows.find((candidate) => String(candidate.code) === String(row.code));
    const closeIndex = Array.isArray(match?.fields) ? match.fields.indexOf('收盤價') : -1;
    const close = closeIndex >= 0 ? match.raw?.[closeIndex] : match?.raw?.[8];
    return Boolean(match && Number(String(close).replaceAll(',', '')) === Number(row.price));
  }
  if (Array.isArray(data.data)) {
    const match = data.data.find((candidate) => String(candidate.stock_id ?? candidate.code) === String(row.code) && String(candidate.date) === date);
    return Boolean(match && Number(match.close) === Number(row.price));
  }
  return false;
}
