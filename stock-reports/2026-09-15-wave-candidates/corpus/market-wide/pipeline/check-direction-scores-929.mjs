#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { scoreDirections } from './score-engine.mjs';
import { buildReviewedScores } from '../q4-selection-20260917/proof-extension/r91-q4-audit/build-reviewed-scores.mjs';
import { applyCurrentValuationPolicy } from '../q4-selection-20260917/proof-extension/r96-valuation-adoption/apply-current-valuations.mjs';
import { applyFinancialPb } from '../q4-selection-20260917/proof-extension/r103-financial-pb/observer-policy.mjs';
import { applyNanyaConditional } from '../q4-selection-20260917/proof-extension/r113-nanya-valuation-decision/observer-policy.mjs';
import { applyViscoConditional } from '../q4-selection-20260917/proof-extension/r115-visco-policy-audit/observer-policy.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../../../../..');
const RECEIPT = path.resolve(REPO, '.tmp/turn-rubric-929/consumers-929.json');
const consumers = [
  ['observer', path.resolve(REPO, 'lecture/新手投資講座/分享教材/market-observer-929-rebuild.html')],
];

const observerInput = buildReviewedScores().observer;
const factorGapStatuses = new Map(observerInput.directions.map(row => [String(row.representative.code), Object.fromEntries(Object.entries(row.factors).filter(([, factor]) => factor.gapStatus).map(([key, factor]) => [key, factor.gapStatus]))]));
const valuationInput = structuredClone(observerInput);
for (const row of valuationInput.directions) for (const factor of Object.values(row.factors)) delete factor.gapStatus;
const observerPolicyInput = applyViscoConditional(applyNanyaConditional(applyFinancialPb(applyCurrentValuationPolicy(valuationInput))));
for (const row of observerPolicyInput.directions) for (const [factor, status] of Object.entries(factorGapStatuses.get(String(row.representative.code)) || {})) row.factors[factor].gapStatus = status;
const turnReview = JSON.parse(fs.readFileSync(path.join(HERE, 'turn-factor-overlay-20260927.json'), 'utf8'));
if (observerInput.price_date !== turnReview.price_date) throw new Error('observer valuation price date differs from the 9/29 turn review');
const turnByCode = new Map(turnReview.cases.map(item => [item.code, item]));
if (turnByCode.size !== turnReview.cases.length || turnByCode.size !== observerPolicyInput.directions.length) throw new Error('20 directions must all have a unique turn review');
for (const row of observerPolicyInput.directions) {
  const review=turnByCode.get(String(row.representative.code));
  if (!review || ![0,0.5,1].includes(review.level) || !review.reason || !review.basis) throw new Error(`missing turn review for ${row.representative.code}`);
  const previous=row.factors['轉'];
  if (!Array.isArray(previous.sources) || !previous.sources.length) throw new Error(`missing original turn sources for ${row.representative.code}`);
  const additions=review.source_additions||[];
  if(!Array.isArray(additions)||additions.some(source=>typeof source!=='string'||!source.trim()))throw new Error(`invalid added turn sources for ${row.representative.code}`);
  const factor={...previous,level:review.level,reason:review.reason,sources:[...new Set([...previous.sources,...additions])]};
  if(review.level===1)delete factor.gapStatus;
  else if(review.level<previous.level)factor.gapStatus=review.level===0?'not_applicable':'pending';
  else if(!factor.gapStatus)factor.gapStatus='pending';
  row.factors['轉']=factor;
}
const priceReview = JSON.parse(fs.readFileSync(path.join(HERE, 'price-factor-overlay-20260929.json'), 'utf8'));
if (priceReview.price_date !== observerInput.price_date || priceReview.cases.length !== 3) throw new Error('price review date or case count mismatch');
const priceByCode = new Map(priceReview.cases.map(item => [item.code, item]));
if (priceByCode.size !== 3) throw new Error('duplicate price review code');
for (const row of observerPolicyInput.directions) {
  const review = priceByCode.get(String(row.representative.code));
  if (!review) continue;
  const previous = row.factors['漲'];
  if (previous.level !== 1 || review.level !== 0.5 || !review.reason || !Array.isArray(review.sources) || !review.sources.length) throw new Error(`invalid price review for ${review.code}`);
  row.factors['漲'] = {...previous, level:review.level, reason:review.reason, sources:[...new Set([...previous.sources, ...review.sources])], gapStatus:'pending'};
}
const observerRows = scoreDirections(observerPolicyInput);
const localSources = observerRows.flatMap(row => [
  ...Object.values(row.factors).flatMap(factor => factor.sources || []),
  ...(row.valuation?.sources || []),
  ...(row.catalyst?.sources || []),
]);
const canonicalSources = [...new Set(localSources.filter(source => !/^https?:\/\//.test(source))
  .map(source => source.replace(/^docs\/self-media\//, '')))];
// Course sources stayed in P4 after the split. Check the pinned tree, not the checkout.
const p4Sources = new Set();
if (canonicalSources.some(source => source.startsWith('lecture/'))) {
  const p4 = process.env.JCV_COURSES_REPO || '/Volumes/JCV-Projects/app/jcv-courses';
  const commit = '334e73dae8b903722361da59bd8a52220c180a40';
  let tree;
  try {
    tree = execFileSync('git', ['--no-lazy-fetch', '-C', p4, 'ls-tree', '-rz', commit, '--', 'lecture/'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch {
    throw new Error(`Cannot read pinned P4 lecture sources at ${commit}; set JCV_COURSES_REPO to a local checkout with that commit`);
  }
  for (const entry of tree.split('\0')) {
    const tab = entry.indexOf('\t');
    if (/^100(?:644|755) blob /.test(entry.slice(0, tab))) p4Sources.add(entry.slice(tab + 1));
  }
}
const missingSources = canonicalSources.filter(source => source.startsWith('lecture/')
  ? !p4Sources.has(source)
  : !fs.existsSync(path.resolve(REPO, source)));
if (missingSources.length) throw new Error(`missing observer score sources: ${missingSources.join(', ')}`);
if (observerRows.length !== 20) throw new Error(`expected 20 scored directions, got ${observerRows.length}`);
if (observerRows.some((row) => row.total + row.deductions.reduce((sum, item) => sum + item.points, 0) !== 100)) throw new Error('score + deductions is not 100');
for (let i = 1; i < observerRows.length; i += 1) if (observerRows[i].total === observerRows[i - 1].total && observerRows[i].rank !== observerRows[i - 1].rank) throw new Error(`tie rank mismatch at ${observerRows[i].id}`);

const cardShape = row => ({ rank: row.rank, total: row.total, representative: `${row.representative.code} ${row.representative.name}`, headline: row.headline });
const expectedByConsumer = { observer: observerRows.map(cardShape) };
const errors = [];
for (const [name, file] of consumers) {
  if (!fs.existsSync(file)) throw new Error(`Missing generated ${name} HTML: ${file}; run build-observer-929.mjs first`);
}
const browser = await chromium.launch({ headless: true });
const receipt = { input: [path.relative(REPO, path.join(HERE, 'turn-factor-overlay-20260927.json')), path.relative(REPO, path.join(HERE, 'price-factor-overlay-20260929.json'))], observerScored: observerRows.map(cardShape), consumers: {}, viewports: {} };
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
    const embedded = JSON.parse(document.getElementById('observer-data').textContent);
    const scoredStocks = embedded.stocks.filter(stock => stock.score).map(stock => ({ code: stock.code, rank: stock.score.rank, total: stock.score.total, turn: stock.score.breakdown['轉'] }));
    return { cards, body: document.body.textContent, html: document.documentElement.innerHTML, scoreTables: document.querySelectorAll('#score-overview .score-table tbody tr').length, scoredStocks };
  });
  const normalized = result.cards.map((card) => ({ rank: Number(card.rank?.match(/#(\d+)/)?.[1]), total: Number(card.total?.split('/')[0]), representative: card.representative, headline: card.headline }));
  if (normalized.length !== 20) errors.push(`${name}: expected 20 cards, got ${normalized.length}`);
  if (JSON.stringify(normalized) !== JSON.stringify(expectedByConsumer[name])) errors.push(`${name}: card score/rank/reason mismatch`);
  if (result.scoreTables !== 20) errors.push(`${name}: expected 20 score table rows, got ${result.scoreTables}`);
  const expectedStocks = observerRows.map(row => ({ code: String(row.representative.code), rank: row.rank, total: row.total, turn: row.breakdown['轉'] })).sort((a,b) => a.code.localeCompare(b.code));
  if (JSON.stringify(result.scoredStocks.sort((a,b) => a.code.localeCompare(b.code))) !== JSON.stringify(expectedStocks)) errors.push(`${name}: embedded stock scores differ from the 20 direction scores`);
  if (!result.body.includes(turnReview.price_date) || !result.body.includes('並非9/29當日報價')) errors.push(`${name}: historical price date disclosure missing`);
  if (!result.body.includes('新引擎已改變營收與本業獲利結構才給20分')) errors.push(`${name}: new turn factor rule missing`);
  if (result.html.includes('[object Object]')) errors.push(`${name}: object Object leaked`);
  if (!result.body.includes('估值驗算') || !result.body.includes('Q4催化驗算') || !result.body.includes('詳細來源')) errors.push(`${name}: expanded valuation/catalyst/source details missing`);
  receipt.consumers[name] = { file: path.relative(REPO, file), cards: normalized.length, scoreTableRows: result.scoreTables, scoredStocks: result.scoredStocks.length, details: 'expanded', noObjectObject: true, input: 'R121 observer input + 2026-09-27 turn review + 2026-09-29 price review' };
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
console.log(JSON.stringify({ result: receipt.result, receipt: path.relative(REPO, RECEIPT), ranked: observerRows.map(row => `${row.rank}:${row.representative.code}:${row.total}`), errors }, null, 2));
if (errors.length) process.exitCode = 1;
