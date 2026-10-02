#!/usr/bin/env node
/**
 * 條件席不只出現在決選表。這支 gate 逐一掃描三份真正會被閱讀的 HTML，
 * 以語意區塊（p/li/td/figcaption 等）為邊界；每個印出條件 headline 的
 * 區塊都必須同時保留 canonical 推導出的基準、區間端點或倍數 anchor。
 * 不用字元視窗，避免相鄰個股借到別人的條件。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {validateQualifierTerms, validateSurfaceAnchorTerms, deriveSurfaceAnchors, anchorPresent, describeAnchors, pctValues, normalizeText, renderPct} from './qualifier-terms.mjs';

const C = path.dirname(fileURLToPath(import.meta.url));
const mutationOverride = (name) => {
  const value = process.env[name];
  if (!value) return null;
  const real = fs.realpathSync(value);
  const tmp = fs.realpathSync(os.tmpdir());
  if (!real.startsWith(tmp + path.sep)) throw new Error(`${name} may only point inside ${tmp} (mutation harness only); got ${real}`);
  return real;
};
const shippedDir = mutationOverride('SHIPPED_HTML_DIR') || C;
const basketPath = path.resolve(C, '../../stock-reports/2026-09-15-wave-candidates/corpus/market-wide/q4-selection-20260917/proof-extension/conditional-candidate-basket-20260918.json');
const basket = JSON.parse(fs.readFileSync(basketPath, 'utf8'));
const candidates = basket.candidates.filter((row) => row.tier !== 'core_base');
if (candidates.length !== 4) throw new Error(`expected four conditional rows, got ${candidates.length}`);

const strip = (html) => String(html)
  .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
  .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
  .replace(/<[^>]*>/g, ' ')
  .replace(/&nbsp;/gi, ' ')
  .replace(/&amp;/gi, '&')
  .replace(/&lt;/gi, '<')
  .replace(/&gt;/gi, '>')
  .replace(/&#39;/gi, "'")
  .replace(/&quot;/gi, '"')
  .replace(/\s+/g, ' ')
  .trim();
const TAGS = 'p|li|tr|figcaption|summary|h[1-6]|blockquote|pre';
// 列舉標籤會讓未知形狀（裸 <div>、<section> 裡用 <br><br> 分段的散文）預設放行。
// 實測：奎叔完整備課有兩段 2376 的條件 headline 就長在這種地方，9 次印出只有 7
// 次被掃到。所以改成「先照標籤切，沒被任何區塊蓋到的殘料再按 <br>／區塊標籤
// 切成自己的段落」——每一個字都會落在某一段裡，沒有東西能從列舉的縫隙掉出去。
const SPLIT_BOUNDARY = new RegExp(`<br\\b[^>]*>|<\\/?(?:${TAGS}|div|section|article|main|aside|header|footer|td|th|dd|dt|ul|ol|dl|table|tbody|thead|figure)\\b[^>]*>`, 'gi');
const blocks = (html) => {
  const clean = String(html).replace(/<script\b[\s\S]*?<\/script>/gi, ' ').replace(/<style\b[\s\S]*?<\/style>/gi, ' ');
  const tagged = [...clean.matchAll(new RegExp(`<(${TAGS})\\b[^>]*>[\\s\\S]*?<\\/\\1>`, 'gi'))];
  let cursor = 0;
  const remainder = [];
  for (const match of tagged) {
    remainder.push(clean.slice(cursor, match.index));
    cursor = match.index + match[0].length;
  }
  remainder.push(clean.slice(cursor));
  return [
    ...tagged.map((match) => strip(match[0])),
    ...remainder.flatMap((chunk) => chunk.split(SPLIT_BOUNDARY).map(strip)),
  ].filter(Boolean);
};
const escaped = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const targetVariants = (row) => {
  const values = pctValues(String(row.space_label || ''));
  const ranges = [...String(row.space_label || '').matchAll(/(\d+(?:\.\d+)?)\s*[–—~～-]\s*(\d+(?:\.\d+)?)\s*%/g)]
    .filter((match) => values.some((value) => Math.abs(value - Number(row.space_pct)) <= 0.005 || Math.abs(value - Number(row.space_pct_high ?? NaN)) <= 0.005))
    // R44：舊寫法是 `${renderPct(low)}–${high}%`，而 renderPct 自己就帶一個 %，
    // 所以產出的是 "+39.30%–40.41%"——出貨面寫的是 "+39.30–40.41%"，這條 pattern
    // 從寫下來到現在一次都沒命中過。實測：投影的「華邦+39.30–40.41%要等CB轉換價」
    // 就在眼前，2344 在那一面的命中數是 0。
    .map((match) => `${renderPct(Number(match[1])).replace(/%$/, '')}–${Number(match[2]).toFixed(2)}%`);
  // R44：出貨面不是每一次都帶「+」。實測 2344 在私人備課與課後包各有 8 個語意區塊
  // 只印「39.30%–40.41%」「39.30%到40.41%」，2376 在投影兩處都只印「+39.14–40.00%」，
  // 全部落在偵測之外——只認帶正號的寫法等於讓作者用排版決定要不要被稽核。
  const signed = [...new Set([renderPct(row.space_pct), ...ranges])];
  const variants = [...new Set([...signed, ...signed.map((value) => value.replace(/^\+/, ""))])];
  return variants.map((value) => new RegExp(`(?<![\\d.])${escaped(value)}(?![\\d])`));
};

const countIn = (text, patterns) => patterns.reduce((total, pattern) => total + (String(text).match(new RegExp(pattern.source, "g")) || []).length, 0);

const verifySurface = (label, html) => {
  const textBlocks = blocks(html);
  // R44：區塊標籤集合是列舉，未知形狀（裸 <div>／<span>／<dd>）預設放行；而
  // 「這一面一個都沒掃到」的守門是**整檔加總**，所以單一列掉到零覆蓋叫不出來。
  // 改成 normalize：整份純文字裡每一次 headline 印出，都必須被某個掃描到的
  // 語意區塊涵蓋，而且逐列各自守門。
  const wholeText = normalizeText(strip(html));
  let occurrences = 0;
  for (const row of candidates) {
    const terms = Array.isArray(row.qualifier_terms) ? row.qualifier_terms.map(String).filter(Boolean) : [];
    validateQualifierTerms({label, code: row.code, spacePct: row.space_pct, spaceLabel: String(row.space_label || ''), terms});
    // R44：surface_anchor_terms 沒有任何反向對照時，宣告 ["39.30"]／["%"] 就能讓整支 gate 全綠（實測 exit 0）。
    validateSurfaceAnchorTerms({label, code: row.code, spacePct: row.space_pct, spaceLabel: String(row.space_label || ''), condition: String(row.condition || ''), terms: (row.surface_anchor_terms || []).map(String)});
    const anchors = deriveSurfaceAnchors({label, code: row.code, spacePct: row.space_pct, spacePctHigh: row.space_pct_high ?? null, spaceLabel: String(row.space_label || ''), surfaceAnchorTerms: row.surface_anchor_terms || []});
    for (const text of textBlocks) {
      if (!targetVariants(row).some((pattern) => pattern.test(normalizeText(text)))) continue;
      occurrences += 1;
      if (!anchorPresent(text, anchors)) {
        throw new Error(`${label}: ${row.code} prints a conditional headline without a canonical anchor (${describeAnchors(anchors)}) in one semantic block: ${text.slice(0, 320)}`);
      }
    }
    const patterns = targetVariants(row);
    const whole = countIn(wholeText, patterns);
    const covered = textBlocks.reduce((total, text) => total + countIn(text, patterns), 0);
    if (whole === 0) {
      throw new Error(`${label}: ${row.code} conditional headline ${renderPct(row.space_pct)} does not appear on this shipped surface at all; the row-level rule would pass vacuously`);
    }
    if (covered < whole) {
      throw new Error(`${label}: ${row.code} prints its conditional headline ${whole} times but only ${covered} of them sit inside a scanned semantic block (${TAGS}); a headline outside every scanned block is never audited`);
    }
  }
  return occurrences;
};

const files = ['奎叔完整備課-2026-09-15.html', '分享教材/after-class.html', '分享教材/classroom.html'];
const counts = Object.fromEntries(files.map((name) => [name, verifySurface(name, fs.readFileSync(path.join(shippedDir, name), 'utf8'))]));
if (Object.values(counts).some((count) => count === 0)) throw new Error(`no conditional headline was observed on one or more shipped surfaces: ${JSON.stringify(counts)}`);
console.log(JSON.stringify({result: 'PASS', surfaces: files.length, semantic_blocks: counts, contract: 'every shipped semantic block carrying a conditional headline keeps a canonical anchor'}));
