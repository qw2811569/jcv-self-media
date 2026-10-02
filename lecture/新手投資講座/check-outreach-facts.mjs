#!/usr/bin/env node
// Keep the current outward-facing course materials tied to the same venue and
// clock.  This is a content gate: it does not prove a previously printed flyer
// was recalled, and it does not inspect archived drafts.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const C = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(C, '../../../..');
const normalise = (s) => s.normalize('NFKC').replaceAll('‒', '–').replaceAll('－', '-').replaceAll('—', '–').replace(/\s+/g, ' ');
const hasFact = (text, token) => {
  const t = normalise(text);
  const q = normalise(token);
  return t.includes(q) || t.replace(/\s+/g, '').includes(q.replace(/\s+/g, ''));
};
const read = (relative) => fs.readFileSync(path.join(C, relative), 'utf8');
const sha256 = (absolute) => crypto.createHash('sha256').update(fs.readFileSync(absolute)).digest('hex');
const master = JSON.parse(read('課堂主稿.json'));
const timing = master.timing;
assert.ok(Array.isArray(timing) && timing.length > 0, '主稿 timing 不存在，不能產生對外時間真值');
const [lectureStart, firstEnd] = timing[0].time.split('–');
const [, handoff] = timing.at(-1).time.split('–');
const lectureMinutes = timing.reduce((sum, row) => sum + Number(row.minutes), 0);
assert.equal(lectureStart, '14:00', '主稿起始時間不是現行14:00');
assert.equal(firstEnd, '14:15', '主稿第一段時間不連續');
assert.equal(handoff, '15:35', '主稿交接時間不是現行15:35');
assert.equal(lectureMinutes, 95, '主稿上半場分鐘不是95');
const eventEnd = '16:30';
const tableMinutes = 55;

const expected = {
  venue: '駁二２號共創基地',
  room: 'Ｄ教室',
  address: '必信街 105 號',
  start: lectureStart,
  fullWindow: `${lectureStart}–${eventEnd}`,
  fullMinutes: '150 分鐘',
  lectureWindow: `${lectureStart}–${handoff}`,
  lectureMinutes: `${lectureMinutes} 分鐘`,
  tableWindow: `${handoff}–${eventEnd}`,
  tableMinutes: `${tableMinutes} 分鐘`,
  map: 'maps.app.goo.gl/Bwo4sAcTm2YFM8HJ9',
  fee: 'NT$500',
  capacity: '35',
};

const htmlAndText = [
  '9月20日場地交通通知-150分鐘.md',
  '9月20日新手投資講座-報名表設計.md',
  'Lily轉傳文案.md',
  '新手投資講座-報名資訊.html',
  '新手投資講座-對外招生版.html',
  '新手投資講座-招生簡章-PDF版.html',
  '新手投資講座-課程內容.html',
  '新手投資講座-講師介紹.html',
  '新手投資講座-持倉看板.html',
  '新手投資講座-雙海報.html',
  'LINE講座海報-直式.html',
  'edm/台股下半年波段實戰分享會-EDM-1080x1920.html',
];
const pdfs = [
  '新手投資講座-招生簡章-2026-09-20.pdf',
  'edm/台股下半年波段實戰分享會-EDM-2026-09-14.pdf',
];

for (const relative of [...htmlAndText, ...pdfs]) {
  assert.ok(fs.existsSync(path.join(C, relative)), `對外素材不存在：${relative}`);
}

const texts = new Map(htmlAndText.map((relative) => [relative, normalise(read(relative))]));
if (pdfs.length) {
  const script = [
    'from pypdf import PdfReader',
    'import sys',
    'p = sys.argv[1]',
    'print("\\n".join((page.extract_text() or "") for page in PdfReader(p).pages))',
  ].join('\n');
  // macOS can have a Homebrew Python ahead of the system Python.  The latter
  // may carry the already-installed pypdf package while the former does not;
  // choose a working interpreter instead of making the whole course gate
  // depend on PATH order.
  const pythonCandidates = process.platform === 'darwin'
    ? ['/usr/bin/python3', 'python3']
    : ['python3'];
  const pythonBin = pythonCandidates.find((candidate) => (
    spawnSync(candidate, ['-c', 'import pypdf'], { encoding: 'utf8' }).status === 0
  )) || 'python3';
  for (const relative of pdfs) {
    const result = spawnSync(pythonBin, ['-c', script, path.join(C, relative)], { cwd: root, encoding: 'utf8' });
    assert.equal(result.status, 0, `PDF 文字抽取失敗（${relative}）：${(result.stderr || '').trim()}`);
    texts.set(relative, normalise(result.stdout));
  }
}

const required = [expected.venue, expected.room, expected.address, expected.start, expected.fullWindow, expected.fullMinutes, expected.lectureWindow, expected.lectureMinutes, expected.tableWindow, expected.tableMinutes, expected.capacity];
const feeAssets = new Set(['9月20日新手投資講座-報名表設計.md', 'Lily轉傳文案.md', '新手投資講座-報名資訊.html', '新手投資講座-對外招生版.html', '新手投資講座-招生簡章-PDF版.html', '新手投資講座-雙海報.html', 'LINE講座海報-直式.html', 'edm/台股下半年波段實戰分享會-EDM-1080x1920.html']);
// 對外只保留「規模」口徑；這三個目前真的放了個人經驗的素材必須同口徑，
// 舊的 9.2 倍／+820% 不能在現行素材殘留。這條不掃 archive，避免把歷史草稿當成現行宣傳。
const scaleClaimAssets = new Set(['新手投資講座-講師介紹.html', '新手投資講座-雙海報.html', 'LINE講座海報-直式.html']);
const scaleClaim = '投資規模曾達起點約 11 倍';
const failures = [];
for (const [relative, text] of texts) {
  for (const token of required) if (!hasFact(text, token)) failures.push(`${relative} 缺少「${token}」`);
  if (feeAssets.has(relative) && !hasFact(text, expected.fee)) failures.push(`${relative} 缺少「${expected.fee}」`);
  if (!hasFact(text, expected.lectureWindow)) failures.push(`${relative} 缺少上半場時段「${expected.lectureWindow}」`);
  if (!hasFact(text, expected.tableWindow)) failures.push(`${relative} 缺少分桌時段「${expected.tableWindow}」`);
  if (relative.includes('交通') && !hasFact(text, expected.map)) failures.push(`${relative} 缺少 Google 地圖短網址`);
  if (relative.includes('交通') && !hasFact(text, 'Google Maps')) failures.push(`${relative} 缺少 Google Maps 標示`);
  if (scaleClaimAssets.has(relative) && !hasFact(text, scaleClaim)) failures.push(`${relative} 缺少現行規模口徑「${scaleClaim}」`);
  if (scaleClaimAssets.has(relative) && (text.includes('9.2') || text.includes('820%'))) failures.push(`${relative} 殘留舊的 9.2 倍或 +820% 口徑`);
}
assert.deepEqual(failures, [], failures.join('\n'));
const manifest = JSON.parse(read('current-materials-manifest.json'));
const manifestFiles = manifest.outreach_facts_gate?.files || [];
const actualFiles = [...texts.keys()];
assert.deepEqual(actualFiles, manifestFiles, '對外物料實際清單與 manifest 不一致');
const renderedAssets = manifest.rendered_outreach_assets || [];
assert.equal(renderedAssets.length, 7, 'manifest 必須固定 7 個由 HTML/PDF 來源產出的對外檔');
for (const item of renderedAssets) {
  const sourcePath = path.join(C, item.source);
  const outputPath = path.join(C, item.output);
  assert.ok(fs.existsSync(sourcePath) && fs.existsSync(outputPath), `rendered asset 不存在：${item.source} → ${item.output}`);
  assert.equal(sha256(sourcePath), item.source_sha256, `來源 HTML SHA 改變但沒有重建 manifest：${item.source}`);
  assert.equal(sha256(outputPath), item.output_sha256, `輸出檔 SHA 與 manifest 不符：${item.output}`);
  assert.ok(fs.statSync(outputPath).mtimeMs >= fs.statSync(sourcePath).mtimeMs, `輸出檔時間早於來源，疑似未重建：${item.output}`);
}
const receiptPath = path.resolve(root, '.tmp/outreach-facts-20260919.json');
fs.mkdirSync(path.dirname(receiptPath), { recursive: true });
fs.writeFileSync(receiptPath, JSON.stringify({
  checked: actualFiles.length,
  files: actualFiles,
  rendered_assets: renderedAssets.map(({source, output, source_sha256, output_sha256}) => ({source, output, source_sha256, output_sha256})),
  facts: expected,
  checked_at: new Date().toISOString(),
}, null, 2) + '\n');
console.log(JSON.stringify({
  result: 'PASS',
  checked: texts.size,
  files: [...texts.keys()],
  facts: expected,
  claim: 'current outward-facing text and PDFs contain the same venue, start, duration, upper-half and table handoff facts; rendered PNG/PDF hashes are pinned to their current HTML sources; it does not prove printed material was recalled',
}, null, 2));
