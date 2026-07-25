import { chromium } from 'playwright';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const html = `file://${path.join(__dirname, 'EP35-本週族群榜.html')}`;

const browser = await chromium.launch();
const page = await browser.newPage({
  viewport: { width: 1180, height: 1180 },
  deviceScaleFactor: 1,
});

await page.goto(html, { waitUntil: 'networkidle' });
await page.locator('#card').screenshot({
  path: path.join(__dirname, 'EP35-本週族群榜.jpg'),
  type: 'jpeg',
  quality: 96,
});

const audit = await page.evaluate(() => {
  const card = document.querySelector('#card');
  const cardRect = card.getBoundingClientRect();
  const overflow = [...card.querySelectorAll('*')]
    .map((node) => {
      const rect = node.getBoundingClientRect();
      return {
        tag: node.tagName,
        text: (node.textContent || '').trim().slice(0, 40),
        left: Math.round(rect.left - cardRect.left),
        top: Math.round(rect.top - cardRect.top),
        right: Math.round(rect.right - cardRect.left),
        bottom: Math.round(rect.bottom - cardRect.top),
      };
    })
    .filter((rect) => rect.left < -2 || rect.top < -2 || rect.right > 1082 || rect.bottom > 1082);
  return {
    id: card.id,
    width: Math.round(cardRect.width),
    height: Math.round(cardRect.height),
    overflow,
  };
});

console.log(JSON.stringify(audit, null, 2));
await browser.close();
