#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { scoreDirections, topWithTies } from './score-engine.mjs';
import { buildReviewedScores } from '../q4-selection-20260917/proof-extension/r91-q4-audit/build-reviewed-scores.mjs';
import { applyCurrentValuationPolicy } from '../q4-selection-20260917/proof-extension/r96-valuation-adoption/apply-current-valuations.mjs';
import { applyFinancialPb } from '../q4-selection-20260917/proof-extension/r103-financial-pb/observer-policy.mjs';
import { applyNanyaConditional } from '../q4-selection-20260917/proof-extension/r113-nanya-valuation-decision/observer-policy.mjs';
import { applyViscoConditional } from '../q4-selection-20260917/proof-extension/r115-visco-policy-audit/observer-policy.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../../../../../../../');
const INPUT = path.join(HERE, 'direction-score-inputs.json');
const RECEIPT = path.resolve(REPO, '.tmp/course-r68-score/consumers-final.json');
const consumers = [
  ['private', path.resolve(REPO, 'docs/self-media/lecture/新手投資講座/奎叔完整備課-2026-09-15.html')],
  ['after-class', path.resolve(REPO, 'docs/self-media/lecture/新手投資講座/分享教材/after-class.html')],
  ['observer', path.resolve(REPO, 'docs/self-media/lecture/新手投資講座/分享教材/market-observer.html')],
];

const input = JSON.parse(fs.readFileSync(INPUT, 'utf8'));
const observerInput = buildReviewedScores().observer;
const factorGapStatuses = new Map(observerInput.directions.map(row => [String(row.representative.code), Object.fromEntries(Object.entries(row.factors).filter(([, factor]) => factor.gapStatus).map(([key, factor]) => [key, factor.gapStatus]))]));
const valuationInput = structuredClone(observerInput);
for (const row of valuationInput.directions) for (const factor of Object.values(row.factors)) delete factor.gapStatus;
const observerPolicyInput = applyViscoConditional(applyNanyaConditional(applyFinancialPb(applyCurrentValuationPolicy(valuationInput))));
for (const row of observerPolicyInput.directions) for (const [factor, status] of Object.entries(factorGapStatuses.get(String(row.representative.code)) || {})) row.factors[factor].gapStatus = status;
const observerRows = scoreDirections(observerPolicyInput);
const rows = scoreDirections(input);
const localSources = [];
for (const direction of input.directions) {
  for (const factor of Object.values(direction.factors || {})) localSources.push(...(factor.sources || []));
  localSources.push(...(direction.valuation?.sources || []));
  localSources.push(...(direction.catalyst?.sources || []));
}
const missingSources = localSources.filter((source) => !/^https?:\/\//.test(source) && !fs.existsSync(path.resolve(REPO, source)));
if (missingSources.length) throw new Error(`missing local score sources: ${missingSources.join(', ')}`);
if (rows.length !== 20) throw new Error(`expected 20 scored directions, got ${rows.length}`);
if (rows.some((row) => row.total + row.deductions.reduce((sum, item) => sum + item.points, 0) !== 100)) throw new Error('score + deductions is not 100');
for (let i = 1; i < rows.length; i += 1) if (rows[i].total === rows[i - 1].total && rows[i].rank !== rows[i - 1].rank) throw new Error(`tie rank mismatch at ${rows[i].id}`);

const cardShape = row => ({ rank: row.rank, total: row.total, representative: `${row.representative.code} ${row.representative.name}`, headline: row.headline });
const expectedByConsumer = {
  private: rows.map(cardShape),
  'after-class': rows.map(cardShape),
  observer: observerRows.map(cardShape),
};
const errors = [];
const browserCache = path.join(os.homedir(), 'Library/Caches/ms-playwright');
const shellDirs = fs.existsSync(browserCache) ? fs.readdirSync(browserCache).filter((name) => name.startsWith('chromium_headless_shell-')).sort().reverse() : [];
const executablePath = shellDirs.map((name) => path.join(browserCache, name, 'chrome-headless-shell-mac-arm64/chrome-headless-shell')).find((file) => fs.existsSync(file));
const browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
const receipt = { input: path.relative(REPO, INPUT), scored: rows.map(cardShape), observerScored: observerRows.map(cardShape), consumers: {}, viewports: {} };
for (const [name, file] of consumers) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await page.goto(pathToFileURL(file).href);
  const result = await page.evaluate(() => {
    const grid = document.querySelector('.score-card-grid');
    const children = grid ? [...grid.children] : [];
    const starts = children.map((node, index) => node.matches('.score-card, .score-card__top') ? index : -1).filter((index) => index >= 0);
    const cards = starts.map((start, index) => {
      const nodes = children.slice(start, starts[index + 1] ?? children.length);
      const find = (selector) => nodes.find((node) => node.matches(selector) || node.querySelector(selector))?.matches(selector) ? nodes.find((node) => node.matches(selector)) : nodes.find((node) => node.querySelector(selector))?.querySelector(selector);
      return { rank: find('.score-rank')?.textContent.trim(), total: find('.score-total')?.textContent.trim(), representative: find('h3')?.textContent.trim(), headline: find('.score-headline')?.textContent.trim() };
    });
    for (const detail of document.querySelectorAll('.score-detail, .score-sources')) detail.open = true;
    return { cards, body: document.body.textContent, html: document.documentElement.innerHTML, scoreTables: document.querySelectorAll('.score-table tbody tr').length };
  });
  const normalized = result.cards.map((card) => ({ rank: Number(card.rank?.replace('#', '')), total: Number(card.total?.split('/')[0]), representative: card.representative, headline: card.headline }));
  if (normalized.length !== 20) errors.push(`${name}: expected 20 cards, got ${normalized.length}`);
  if (JSON.stringify(normalized) !== JSON.stringify(expectedByConsumer[name])) errors.push(`${name}: card score/rank/reason mismatch`);
  if (result.html.includes('[object Object]')) errors.push(`${name}: object Object leaked`);
  if (!result.body.includes('估值驗算') || !result.body.includes('Q4催化驗算') || !result.body.includes('詳細來源')) errors.push(`${name}: expanded valuation/catalyst/source details missing`);
  receipt.consumers[name] = { file: path.relative(REPO, file), cards: normalized.length, scoreTableRows: result.scoreTables, details: 'expanded', noObjectObject: true, input: name === 'observer' ? 'R121 reviewed observer input' : 'R88 frozen classroom input' };
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    const viewport = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
    if (viewport.scrollWidth > viewport.clientWidth) errors.push(`${name}@${width}: horizontal overflow ${JSON.stringify(viewport)}`);
    receipt.viewports[`${name}@${width}`] = viewport;
  }
  await page.close();
}
await browser.close();
fs.mkdirSync(path.dirname(RECEIPT), { recursive: true });
receipt.result = errors.length ? 'FAIL' : 'PASS';
receipt.errors = errors;
fs.writeFileSync(RECEIPT, JSON.stringify(receipt, null, 2));
console.log(JSON.stringify({ result: receipt.result, receipt: path.relative(REPO, RECEIPT), priority: topWithTies(rows.filter((row) => !row.majorGaps.length && row.breakdown.valuation > 0)).map((row) => row.representative.name), errors }, null, 2));
if (errors.length) process.exitCode = 1;
