import { chromium } from 'playwright';
import { fileURLToPath } from 'url';
import path from 'path';

const dir = path.dirname(fileURLToPath(import.meta.url));
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1220, height: 1220 }, deviceScaleFactor: 2 });
await page.goto('file://' + path.join(dir, 'post.html'), { waitUntil: 'networkidle' });
await page.evaluate(async () => {
  await Promise.all([
    document.fonts.load('900 104px "Noto Serif TC"'),
    document.fonts.load('700 46px "Noto Serif TC"'),
    document.fonts.load('500 25px "Noto Sans TC"'),
    document.fonts.load('900 26px "Noto Sans TC"'),
    document.fonts.load('40px "Gloock"'),
    document.fonts.load('20px "PlexMono"'),
    document.fonts.load('700 20px "PlexMonoB"'),
  ]);
  await document.fonts.ready;
});
await page.waitForTimeout(400);

// QA：weekday 一致（E.1）+ overflow（§F）
const qa = await page.evaluate(() => {
  const errs = [];
  const wd = '日一二三四五六';
  const re = /(\d{4})-(\d{2})-(\d{2})（([一二三四五六日])）/g;
  for (const m of document.body.innerText.matchAll(re)) {
    const d = new Date(`${m[1]}-${m[2]}-${m[3]}T00:00:00`);
    if (wd[d.getDay()] !== m[4]) errs.push(`weekday: ${m[0]} 實為（${wd[d.getDay()]}）`);
  }
  document.querySelectorAll('.card').forEach((c, i) => {
    const cr = c.getBoundingClientRect();
    c.querySelectorAll('*').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.height > 0 && (r.bottom > cr.bottom + 1 || r.right > cr.right + 1)) {
        errs.push(`overflow: card${i + 1} ${el.className || el.tagName}`);
      }
    });
  });
  return errs;
});
if (qa.length) { console.error('QA FAIL:', qa); process.exit(1); }
console.log('QA PASS (weekday + overflow)');

const cards = await page.$$('.card');
console.log('cards:', cards.length);
for (let i = 0; i < cards.length; i++) {
  await cards[i].screenshot({ path: path.join(dir, `post-0${i + 1}.png`) });
}
console.log('done');
await browser.close();
