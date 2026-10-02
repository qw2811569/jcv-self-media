import {chromium} from '../../node_modules/playwright/index.mjs';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';

const C = path.dirname(fileURLToPath(import.meta.url));
const manifest = JSON.parse(fs.readFileSync(path.join(C, 'current-materials-manifest.json'), 'utf8'));
const base = 'https://34-80-207-76.sslip.io/invest-class/materials/';
const routes = [
  ['course-hub.html', 'course_hub'],
  ['arrival.html', 'arrival'],
  ['classroom.html', 'classroom'],
  ['after-class.html', 'after_class'],
  ['market-observer.html', 'market_observer'],
  ['pen-market-game.html', 'game_projection'],
];
const outputDir = path.join(C, '完整備課網站驗收/receipts/course-mobile-20260919-r46');
fs.mkdirSync(outputDir, {recursive: true});
const browser = await chromium.launch({headless: true, channel: 'chrome'});
const result = {
  round: 'course-mobile-20260919-r46',
  release: manifest.version,
  source_release: manifest.local_content_release,
  verified_at: new Date().toISOString(),
  base,
  viewport: {width: 390, height: 844, isMobile: true, deviceScaleFactor: 2},
  routes: [],
  claim: 'live VM Chromium mobile emulation; not iPhone Safari hardware, projector, cross-account viewer or human rehearsal',
};
try {
  const context = await browser.newContext({viewport: {width: 390, height: 844}, isMobile: true, deviceScaleFactor: 2});
  for (const [route, key] of routes) {
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(String(error.message)));
    const response = await page.goto(base + route, {waitUntil: 'networkidle', timeout: 30000});
    assert.equal(response?.status(), 200, route);
    // Images are intentionally lazy in the public after-class page. Scroll the
    // live page and force eager loading before measuring; otherwise a mobile
    // viewport would report hidden, valid data-URI figures as broken.
    await page.evaluate(() => {
      for (const img of document.images) img.loading = 'eager';
      window.scrollTo(0, document.body.scrollHeight);
    });
    await page.waitForTimeout(500);
    const measured = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
      imageCount: document.images.length,
      brokenImages: [...document.images].filter((img) => !img.complete || img.naturalWidth === 0).length,
    }));
    const body = await response.body();
    const sha256 = crypto.createHash('sha256').update(body).digest('hex');
    assert.equal(sha256, manifest.canonical_sha256[key], `${route} SHA drift`);
    result.routes.push({route, key, status: response.status(), bytes: body.length, sha256, ...measured, page_errors: errors});
    await page.close();
  }
  result.all_http_200 = result.routes.every((row) => row.status === 200);
  result.all_sha_equal_manifest = result.routes.every((row) => row.sha256 === manifest.canonical_sha256[row.key]);
  result.all_images_loaded = result.routes.every((row) => row.brokenImages === 0);
  result.horizontal_overflow = result.routes.filter((row) => row.scrollWidth > row.clientWidth).map((row) => ({route: row.route, scrollWidth: row.scrollWidth, clientWidth: row.clientWidth}));
  result.result = result.all_http_200 && result.all_sha_equal_manifest && result.all_images_loaded ? 'PASS' : 'FAIL';
  fs.writeFileSync(path.join(outputDir, 'live-mobile-r46-reread.json'), JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result, null, 2));
  if (result.result !== 'PASS') process.exitCode = 1;
} finally {
  await browser.close();
}
