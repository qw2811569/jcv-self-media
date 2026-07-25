import { createWriteStream, mkdirSync } from 'fs';
import { chromium } from 'playwright';
import PDFDocument from 'pdfkit';
import { fileURLToPath } from 'url';
import path from 'path';

const dir = path.dirname(fileURLToPath(import.meta.url));
const outputDir = path.join(dir, 'exports');
mkdirSync(outputDir, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1080, height: 1527 }, deviceScaleFactor: 2 });
await page.goto('file://' + path.join(dir, 'report.html'));
await page.evaluate(() => document.fonts.ready);
await page.waitForTimeout(800);

const pages = await page.$$('.page');
if (pages.length !== 12) {
  throw new Error(`Expected 12 pages, received ${pages.length}`);
}

console.log('pages:', pages.length);
for (let i = 0; i < pages.length; i += 1) {
  const pageNumber = String(i + 1).padStart(2, '0');
  await pages[i].screenshot({ path: path.join(outputDir, `page-${pageNumber}.png`) });
  console.log('png', pageNumber);
}

const pdfPath = path.join(outputDir, '日月光投控-3711-個股完整研究.pdf');
const pdf = new PDFDocument({ autoFirstPage: false, margin: 0, compress: true });
const pdfStream = createWriteStream(pdfPath);
pdf.pipe(pdfStream);
for (let i = 0; i < pages.length; i += 1) {
  const pageNumber = String(i + 1).padStart(2, '0');
  pdf.addPage({ size: [1080, 1527], margin: 0 });
  pdf.image(path.join(outputDir, `page-${pageNumber}.png`), 0, 0, { width: 1080, height: 1527 });
}
pdf.end();
await new Promise((resolve, reject) => {
  pdfStream.on('finish', resolve);
  pdfStream.on('error', reject);
});
console.log('pdf done');
await browser.close();
