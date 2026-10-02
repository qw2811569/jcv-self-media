#!/usr/bin/env node
/**
 * The candidate board is not the only place where conditional upside is shown.
 * This gate checks the row-level tables that are copied into the private coach
 * page and the after-class handout.  A percentage in a table row must retain
 * at least one qualifier declared by the canonical basket row; a bare number
 * must fail before the build receipt is refreshed.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {validateQualifierTerms, deriveSurfaceAnchors, anchorPresent, fixedScenarioPresent, describeAnchors, round2} from './qualifier-terms.mjs';

const C = path.dirname(fileURLToPath(import.meta.url));
const mutationOverride = (name) => {
  const value = process.env[name];
  if (!value) return null;
  const real = fs.realpathSync(value);
  const tmp = fs.realpathSync(os.tmpdir());
  if (!real.startsWith(tmp + path.sep)) {
    throw new Error(`${name} may only point inside ${tmp} (mutation harness only); got ${real}`);
  }
  return real;
};
const masterPath = mutationOverride('LESSON_MASTER_PATH') || path.join(C, '課堂主稿.json');
const lesson = JSON.parse(fs.readFileSync(masterPath, 'utf8'));
const basketPath = mutationOverride('CANDIDATE_BASKET_PATH')
  || path.resolve(C, '../../stock-reports/2026-09-15-wave-candidates/corpus/market-wide/q4-selection-20260917/proof-extension/conditional-candidate-basket-20260918.json');
const basket = JSON.parse(fs.readFileSync(basketPath, 'utf8'));
const latestComparisonPath = path.resolve(C, '../../stock-reports/2026-09-15-wave-candidates/corpus/market-wide/q4-selection-20260917/proof-extension/latest-comparison.json');
const latestComparison = JSON.parse(fs.readFileSync(latestComparisonPath, 'utf8'));
// R43：出貨面那兩份 HTML 以前只能靠直接改真檔來 calibrate，所以 checked-in 的
// mutation 一支都沒有——三個 surface 裡只有主稿被證明過有牙。加一個限定在暫存
// 目錄的來源覆寫，讓 harness 拿副本做 mutation，不必動工作樹裡的出貨檔。
const shippedDir = mutationOverride('SHIPPED_HTML_DIR') || C;
const strip = (html) => String(html)
  .replace(/<[^>]*>/g, ' ')
  .replace(/&[^;]+;/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();
const escapeRegExp = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const pct = (value) => `${Number(value) >= 0 ? '+' : ''}${Number(value).toFixed(2)}%`;
const tableRows = (html) => [...String(html).matchAll(/<tr>[\s\S]*?<\/tr>/gi)].map((match) => match[0]);

// 固定情境只在 canonical latest-comparison 有 current_base 且能對回 CB 敏感度
// 列時啟用。range candidate 仍由 deriveSurfaceAnchors 要求 40.41% 等上緣，
// 這個替代 anchor 不會把一個裸 39.30% 變成合格列。
const fixedScenarioAnchors = (candidate) => {
  const model = (latestComparison.comparable_models || []).find((entry) => String(entry.code) === String(candidate.code));
  const base = model?.current_base;
  if (!model || !base) return null;
  const cbRow = (latestComparison.winbond_new_cb?.rows || []).find((entry) => Math.abs(Number(entry.assumed_conversion_price) - Number(base.conversion_price)) <= 0.005);
  if (!cbRow) return null;
  if (Math.abs(Number(candidate.space_pct) - Number(base.gap_pct)) > 0.01
    || Math.abs(Number(candidate.base_condition_price ?? candidate.condition_price) - Number(base.value)) > 0.01
    || Math.abs(Number(base.forward_eps) - Number(cbRow.eps)) > 0.005
    || Math.abs(Number(base.value) - Number(cbRow.value_at_8x)) > 0.01
    || Math.abs(Number(base.gap_pct) - Number(cbRow.gap_pct)) > 0.01
    || Math.abs(Number(model.price) - Number(candidate.price)) > 0.01) return null;
  return {
    phrases: ['低緣全轉', `${Number(base.conversion_price).toFixed(0)}元`],
    numbers: [round2(base.forward_eps), round2(base.value), round2(model.price)],
    multiples: [String(model.pe)],
  };
};

const conditionalRows = basket.candidates.filter((row) => row.tier !== 'core_base');
if (conditionalRows.length !== 4) throw new Error(`expected four conditional rows, got ${conditionalRows.length}`);

const verifyHtml = (label, html) => {
  const rows = tableRows(html);
  for (const candidate of conditionalRows) {
    const code = String(candidate.code);
    const head = pct(candidate.space_pct);
    const headPattern = new RegExp(`(?<![\\d.])${escapeRegExp(head)}(?![\\d])`);
    const candidateRows = rows.filter((row) => {
      const text = strip(row);
      return text.includes(code) && headPattern.test(text);
    });
    if (!candidateRows.length) {
      throw new Error(`${label}: conditional appendix has no row for ${code} carrying ${head}`);
    }
    validateQualifierTerms({
      label,
      code,
      spacePct: candidate.space_pct,
      spaceLabel: String(candidate.space_label || ''),
      terms: Array.isArray(candidate.qualifier_terms) ? candidate.qualifier_terms.map(String).filter(Boolean) : [],
    });
    // 出貨面只認推導出來的數字／倍數 anchor，理由與候選板 gate 相同（見
    // qualifier-terms.mjs 檔頭的兩個 fail-open 收據）。
    const anchors = deriveSurfaceAnchors({
      label,
      code,
      spacePct: candidate.space_pct,
      spacePctHigh: candidate.space_pct_high ?? null,
      spaceLabel: String(candidate.space_label || ''),
    });
    const fixedAnchors = fixedScenarioAnchors(candidate);
    for (const row of candidateRows) {
      const text = strip(row);
      if (!anchorPresent(text, anchors) && !(fixedAnchors && fixedScenarioPresent(text, fixedAnchors))) {
        throw new Error(`${label}: ${code} prints ${head} without a canonical anchor (${describeAnchors(anchors)}) in the same table row: ${text}`);
      }
    }
  }
};

const sourceTable = lesson.extensions?.find((extension) => extension.id === 'tiered-decision-table')?.html;
if (!sourceTable) throw new Error('tiered-decision-table extension is missing');
verifyHtml('課堂主稿 tiered-decision-table', sourceTable);

// 主稿 mutation 只換 LESSON_MASTER_PATH，出貨 HTML 不會跟著變，所以那一輪只驗
// 主稿這一面，錯誤歸因才乾淨；出貨面由 SHIPPED_HTML_DIR 的副本自己有 mutation。
const shippedNames = ['奎叔完整備課-2026-09-15.html', '分享教材/after-class.html'];
const shippedChecked = !process.env.LESSON_MASTER_PATH || Boolean(process.env.SHIPPED_HTML_DIR);
if (shippedChecked) {
  for (const name of shippedNames) {
    const file = path.join(shippedDir, name);
    verifyHtml(name, fs.readFileSync(file, 'utf8'));
  }
}

console.log(JSON.stringify({
  result: 'PASS',
  conditional_rows: conditionalRows.length,
  surfaces: shippedChecked ? 3 : 1,
  contract: 'every shipped conditional appendix table row keeps a canonical qualifier beside its headline space',
}));
