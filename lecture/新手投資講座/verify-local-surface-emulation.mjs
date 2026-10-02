// Local responsive-layout evidence for the public course surfaces.
// This deliberately claims only Chromium viewport emulation. It is not an
// iPhone Safari, room projector, cross-account viewer, or human rehearsal.
import assert from 'node:assert/strict';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {chromium} from 'playwright';

const C = path.dirname(fileURLToPath(import.meta.url));
const routes = [
  'course-hub.html',
  'arrival.html',
  'classroom.html',
  'after-class.html',
  'market-observer.html',
  'valuation-ai-ccl.html',
];
const viewport = {width: 390, height: 844};
const browser = await chromium.launch({headless: true, channel: 'chrome'});
const report = [];

try {
  const context = await browser.newContext({viewport, isMobile: true, deviceScaleFactor: 2, reducedMotion: 'reduce'});
  for (const route of routes) {
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(String(error.message)));
    await page.goto(pathToFileURL(path.join(C, '分享教材', route)).href, {waitUntil: 'load'});
    await page.evaluate(async () => {
      for (const image of document.images) image.loading = 'eager';
      const step = Math.max(400, innerHeight - 100);
      for (let y = 0; y < document.documentElement.scrollHeight; y += step) {
        scrollTo(0, y);
        await new Promise((resolve) => setTimeout(resolve, 4));
      }
      scrollTo(0, 0);
    });
    await page.waitForTimeout(100);
    const measured = await page.evaluate(() => ({
      clientWidth: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
      imageCount: document.images.length,
      brokenImages: [...document.images].filter((image) => !image.complete || image.naturalWidth === 0).length,
      visibleText: document.body.innerText.trim().length,
    }));
    assert.ok(measured.visibleText > 20, `${route} rendered no meaningful text`);
    assert.ok(measured.scrollWidth <= measured.clientWidth + 1, `${route} has horizontal overflow: ${measured.scrollWidth} > ${measured.clientWidth}`);
    assert.equal(measured.brokenImages, 0, `${route} has broken images`);
    assert.deepEqual(errors, [], `${route} raised page errors`);
    report.push({route, ...measured, pageErrors: errors});
    await page.close();
  }
  console.log(JSON.stringify({
    result: 'PASS',
    viewport: {...viewport, isMobile: true, deviceScaleFactor: 2},
    routes: report,
    claim: 'local Chrome mobile emulation only; not iPhone Safari hardware, room projector, cross-account viewer, or human rehearsal',
  }, null, 2));
} finally {
  await browser.close();
}
