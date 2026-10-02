const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require(require.resolve('playwright', { paths: [process.cwd()] }));

const course = path.resolve('docs/self-media/lecture/新手投資講座');
const source = fs.readFileSync(path.join(course, 'game-live/projection.html'), 'utf8');
for (const marker of ['/api/pen-game/state', "phase==='revealed'", '五輪消息', 'currentPrice', '1000 元']) {
  assert.ok(source.includes(marker), `projection missing current live-game marker: ${marker}`);
}
for (const file of ['一支筆市場遊戲-投影版.html', '分享教材/pen-market-game.html']) {
  assert.equal(fs.readFileSync(path.join(course, file), 'utf8'), source, `${file} drifted from live projection`);
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  const checks = [];
  try {
    for (const viewport of [{ width: 1920, height: 1080 }, { width: 1280, height: 720 }, { width: 375, height: 812 }]) {
      const context = await browser.newContext({ viewport, offline: true, reducedMotion: 'reduce' });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(String(error)));
      await page.goto(pathToFileURL(path.join(course, 'game-live/projection.html')).href);
      assert.equal(await page.locator('#price').innerText(), '1000 元');
      const layout = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, scrollHeight: document.documentElement.scrollHeight }));
      assert.ok(layout.scrollWidth <= viewport.width + 1);
      if (viewport.width > 600) assert.ok(layout.scrollHeight <= viewport.height + 1);
      assert.deepEqual(errors, []);
      checks.push({ ...viewport, overflow: false, staticOpeningPrice: 1000 });
      await context.close();
    }
    console.log(JSON.stringify({ result: 'PASS', checks, contract: 'five-round live API projection', claim: 'local projection parity and responsive check; live classroom play still requires a human rehearsal' }, null, 2));
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
