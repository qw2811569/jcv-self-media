import { chromium } from 'playwright';
import { fileURLToPath } from 'url';
import path from 'path';

const dir = path.dirname(fileURLToPath(import.meta.url));
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1080, height: 1527 }, deviceScaleFactor: 2 });
await page.goto('file://' + path.join(dir, 'report.html'));
await page.waitForTimeout(1200); // fonts

const pages = await page.$$('.page');
console.log('pages:', pages.length);
for (let i = 0; i < pages.length; i++) {
  await pages[i].screenshot({ path: path.join(dir, 'exports', `page-0${i + 1}.png`) });
  console.log('png', i + 1);
}
await page.pdf({
  path: path.join(dir, 'exports', '矽晶圓四雄-族群完整研究.pdf'),
  width: '1080px', height: '1527px', printBackground: true,
  margin: { top: 0, bottom: 0, left: 0, right: 0 },
});
console.log('pdf done');
await browser.close();
