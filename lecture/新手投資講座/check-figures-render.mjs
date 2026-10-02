// Figures-actually-decode gate for the three built course pages.
//
// build-course-materials.mjs proves a figure's PROVENANCE only in the weakest
// sense: the asset name is a plain local filename, the file is on disk, and the
// emitted src matches
//   /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/
// That regex is a SHAPE check. A truncated or re-encoded-wrong image still has
// that shape, still exists on disk, and still hashes to something. It just does
// not decode in a browser — and decoding alone is not enough either, because
// Chrome reads a header and then renders whatever scan data it got, so a
// TRUNCATED file still reports naturalWidth 1100 and still resolves
// img.decode(). Measured, not assumed.
//
//   node docs/self-media/lecture/新手投資講座/check-figures-render.mjs
//
// R65: three assumptions in the previous version were wrong, and each one made
// the gate measure something other than what it claimed.
//
//   1. It derived the expected figure list from section.figure alone. The long
//      pages also render section.figures (the gallery) and then extensions,
//      so "檔案裡有 16 個內嵌影像，主稿推導應為 8 個" was the gate being wrong
//      about the page, not the page being wrong. It also used ONE list for both
//      long pages, but extensions are filtered by audience — private-only
//      extensions reach the private page only. Today no figure-bearing
//      extension is private, so the two lists coincide; that is a coincidence,
//      not a rule, so they are derived separately.
//   2. It assumed every shipped byte was a display-tier JPEG and checked every
//      payload for FFD8…FFD9. builder picks display → web → original, and
//      display-manifest covers 7 of the 15 assets in use; the other 8 ship as
//      PNG originals. Checking a PNG for JPEG markers fails for a reason that
//      has nothing to do with the file being bad.
//   3. It treated display-manifest as THE authority. It is the authority for
//      the 7 assets it lists. The four K-line charts are pinned by
//      assets/market-charts/chart-manifest.json. The four events-*.png were
//      pinned by nothing outside the builder's own output; R65 closed that by
//      moving their renderer next to its data
//      (assets/factor-event-study/render-event-charts.py) and pinning them by
//      REGENERATION rather than by signature: same script + same data file
//      reproduces the shipped bytes exactly, and event-chart-manifest.json
//      records the renderer/data/font/Pillow hashes that make that claim
//      falsifiable. A manifest that merely hashed today's PNG would be worth
//      nothing — it would move with the file it is supposed to pin — so the
//      manifest only counts as authority while byte_reproducible is true AND
//      its recorded renderer/data hashes still match what is on disk.
//
// The byte chain this asserts, per asset, per tier:
//   an independent manifest's sha256  -->  the file on disk (that tier)
//                                     -->  the base64 embedded in each page
// plus format integrity at both ends, checked against the format the bytes
// ACTUALLY are (PNG IEND / JPEG FFD9 / WebP RIFF length), and the declared MIME
// in the data: URI matching those bytes.
//
// Then, per page, from a real browser:
//   * every <img> decodes and reports naturalWidth >= MIN_PX;
//   * the rendered box is at least MIN_BOX_PX tall, so a decoded image that
//     collapsed to a sliver still fails;
//   * zero .figure-pending placeholders.
// The prose figures are loading="lazy"; the attribute is removed before
// decoding, otherwise the images below the fold never load and every assertion
// above would be satisfied by an image that was never fetched.
//
// Calibration: check-figures-render.test.mjs drives verifyFigureIntegrity with
// isolated in-memory fixtures — wrong image, truncated payload, deleted figure,
// duplicated figure, placeholder shipped, missing authority, wrong declared
// MIME, gallery figure dropped, private/public extension split. No production
// file is ever mutated to calibrate this gate.
//
// Scope: local Chrome decoding of the embedded bytes plus pure byte accounting.
// NOT a judgement that the drawing is the right drawing, and NOT a projector.
import {chromium} from 'playwright';
import {pathToFileURL} from 'node:url';
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {verifyFigureIntegrity, deriveFigureOrders} from './lib/figure-integrity.mjs';

const C = path.dirname(fileURLToPath(import.meta.url));
const MIN_PX = 800;      // ordinary display tier renders 1100x733; a thumbnail-sized swap is a regression
const MIN_BOX_PX = 40;   // css px of rendered height
const INK = path.join(C, 'assets', 'industry-ink');
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const readJSON = (p, fallback) => {try {return JSON.parse(fs.readFileSync(p, 'utf8'));} catch {return fallback;}};

const master = readJSON(path.join(C, '課堂主稿.json'), null);
assert.ok(master, '讀不到 課堂主稿.json');

// Every candidate file the tier resolver may look at, read once. Anything the
// resolver asks for that is not here simply does not exist, which is exactly
// what builder's existsSync would have concluded.
const diskFiles = {};
for (const name of fs.readdirSync(INK)) {
  const full = path.join(INK, name);
  if (fs.statSync(full).isFile()) diskFiles[name] = fs.readFileSync(full);
}
const displayDir = path.join(INK, 'display');
if (fs.existsSync(displayDir)) for (const name of fs.readdirSync(displayDir)) {
  const full = path.join(displayDir, name);
  if (fs.statSync(full).isFile()) diskFiles[`display/${name}`] = fs.readFileSync(full);
}

const PAGES = [
  {name: '私人備課', kind: 'prose-private', file: '奎叔完整備課-2026-09-15.html'},
  {name: '課後講義', kind: 'prose-public', file: '分享教材/after-class.html'},
  {name: '課堂投影', kind: 'slide', file: '分享教材/classroom.html'},
];
for (const p of PAGES) p.html = fs.readFileSync(path.join(C, p.file), 'utf8');

// 事件圖的出處：不是誰替 bytes 背書，是「同一支程式＋同一份資料重跑會得到同一份
// bytes」。所以除了讀 manifest，還要把它記的 renderer 與資料雜湊拿去跟磁碟比——
// 程式或資料改過而圖沒重畫的話，那份再生宣稱就過期了。
const FES = path.join(C, 'assets', 'factor-event-study');
const shaOfFile = (p) => (fs.existsSync(p) ? sha(fs.readFileSync(p)) : null);
const eventChartManifest = readJSON(path.join(FES, 'event-chart-manifest.json'), null);
const eventChartSources = {
  rendererSha: shaOfFile(path.join(FES, eventChartManifest?.renderer?.path === 'render-event-candles.py' ? 'render-event-candles.py' : 'render-event-charts.py')),
  dataSha: shaOfFile(path.join(FES, eventChartManifest?.renderer?.path === 'render-event-candles.py' ? 'event-candles-data.json' : 'event-study-results.json')),
};
const eventPairs = new Map([
  ['render-event-charts.py', 'event-study-results.json'],
  ['render-event-candles.py', 'event-candles-data.json'],
]);
if (!eventChartManifest || eventPairs.get(eventChartManifest.renderer?.path) !== eventChartManifest.data?.path) {
  eventChartSources.rendererSha = null;
  eventChartSources.dataSha = null;
}
if (eventChartManifest?.data?.path === 'event-candles-data.json') {
  const inputs = readJSON(path.join(FES, 'event-candles-data.json'), null)?.sources;
  const valid = Array.isArray(inputs) && inputs.length > 0 && inputs.every(s => {
    if (typeof s.path !== 'string' || !/^[a-f0-9]{64}$/.test(s.sha256 || '')) return false;
    const input = path.resolve(C, s.path);
    return input.startsWith(C + path.sep) && shaOfFile(input) === s.sha256;
  });
  if (!valid) eventChartSources.dataSha = null;
}

// 手機合照：同一個「可重跑再生」模型。釘 renderer、來源／授權清單，以及每一張
// 輸入照片——少釘輸入的話，換掉一張照片再重建會兩邊一起變，等於沒釘。
// 尚未整合時 manifest 不存在，index 為空，也沒有 asset 指向它，所以不影響現況。
const ICP = path.join(C, 'assets', 'iphone-comparison');
const phonePhotoManifest = readJSON(path.join(ICP, 'phone-photo-manifest.json'), null);
const phonePhotoSources = {
  rendererSha: shaOfFile(path.join(ICP, 'build-phone-lineup.py')),
  sourcesSha: shaOfFile(path.join(ICP, 'photo-sources.json')),
  inputShas: Object.fromEntries((phonePhotoManifest?.inputs || [])
    .map((i) => [i.file, shaOfFile(path.join(ICP, 'photos', String(i.file)))])),
};

let integrity = null, integrityError = null;
try {
  integrity = verifyFigureIntegrity({
    master,
    displayManifest: readJSON(path.join(INK, 'display', 'display-manifest.json'), {}).files || [],
    imageManifest: readJSON(path.join(INK, 'image-manifest.json'), []),
    chartManifest: readJSON(path.join(C, 'assets', 'market-charts', 'chart-manifest.json'), []),
    eventChartManifest, eventChartSources,
    phonePhotoManifest, phonePhotoSources,
    diskFiles, sha,
    pages: PAGES.map(({name, kind, html}) => ({name, kind, html})),
  });
} catch (error) {integrityError = error;}

// ---- The browser half ---------------------------------------------------------
// Runs even when the byte accounting failed: "the bytes are wrong" and "the page
// does not render" are different defects and the report should name both.
const orders = deriveFigureOrders(master);
const EXPECTED = {'prose-private': orders.prosePrivate.length, 'prose-public': orders.prosePublic.length, slide: orders.slide.length};
const EXPECTED_ORDERS = {'prose-private': orders.prosePrivate, 'prose-public': orders.prosePublic, slide: orders.slide};
const problems = [];
const browser = await chromium.launch({headless: true, executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
const report = [];
for (const {name, kind, file} of PAGES) {
  const ctx = await browser.newContext({viewport: {width: 1440, height: 900}, offline: true});
  const page = await ctx.newPage();
  await page.goto(pathToFileURL(path.join(C, file)).href);
  const m = await page.evaluate(async () => {
    const imgs = [...document.querySelectorAll('figure.ink img')];
    imgs.forEach((i) => i.removeAttribute('loading'));
    const out = [];
    for (const i of imgs) {
      let err = null;
      try {await i.decode();} catch (e) {err = String((e && e.message) || e);}
      out.push({alt: (i.alt || '').slice(0, 18), err, w: i.naturalWidth, h: i.naturalHeight, boxW: 0, boxH: 0});
    }
    // The deck hides every slide but the current one, so a figure's box is 0
    // until its own slide is shown. Measuring without revealing reports 0 for
    // all of them; measuring only the visible one leaves the rest unmeasured.
    const slides = [...document.querySelectorAll('[data-slide]')];
    if (slides.length) {
      for (let n = 0; n < slides.length; n++) {
        slides.forEach((s, j) => {s.hidden = j !== n; s.inert = j !== n;});
        for (const [k, img] of imgs.entries()) {
          if (!slides[n].contains(img)) continue;
          out[k].boxW = Math.round(img.getBoundingClientRect().width);
          out[k].boxH = Math.round(img.getBoundingClientRect().height);
        }
      }
    } else {
      for (const [k, img] of imgs.entries()) {
        out[k].boxW = Math.round(img.getBoundingClientRect().width);
        out[k].boxH = Math.round(img.getBoundingClientRect().height);
      }
    }
    return {imgs: out, pending: document.querySelectorAll('.figure-pending').length};
  });
  const expected = EXPECTED[kind];
  if (m.imgs.length !== expected) problems.push(`${name}：渲染出 ${m.imgs.length} 張圖，主稿推導應為 ${expected} 張`);
  if (m.pending) problems.push(`${name}：仍有 ${m.pending} 個「插圖尚未產生」佔位，不能出貨`);
  for (const [i, g] of m.imgs.entries()) {
    const at = `${name} 第${i + 1}張「${g.alt}」`;
    if (g.err) problems.push(`${at} 解不開：${g.err}（src 形狀對，bytes 不是有效影像）`);
    else if (!g.w || !g.h) problems.push(`${at} naturalWidth/Height 為 ${g.w}×${g.h}，等於沒有影像`);
    else {
      const asset = EXPECTED_ORDERS[kind]?.[i]?.asset;
      // phone-lineup is expanded by the builder into three source photos. Their
      // native widths are intentionally 571/653/…px; rejecting them against the
      // ordinary 800px display-tier floor would either demand fabricated pixels
      // or silently encourage upscaling. Check the actual projected box instead.
      if (/^iphone(?:15|[-])/.test(asset || '')) {
        if (g.w < Math.max(1, g.boxW))
          problems.push(`${at} 原始寬度 ${g.w}px 小於實際投影寬度 ${g.boxW}px，疑似被放大`);
      } else if (g.w < MIN_PX) problems.push(`${at} 只有 ${g.w}×${g.h}px，低於 ${MIN_PX}px 下限`);
    }
    if (g.boxH < MIN_BOX_PX) problems.push(`${at} 實際只佔 ${g.boxH}px 高，投影上看不到`);
  }
  report.push({page: name, kind, figures: m.imgs.length, expected, pending: m.pending,
    natural: [...new Set(m.imgs.map((g) => g.w + 'x' + g.h))]});
  await ctx.close();
}
await browser.close();

if (integrityError) problems.unshift(...String(integrityError.message).split('\n  - ').slice(1).map((s) => s.trim()).filter(Boolean));
assert.deepEqual(problems, [], '\n  - ' + problems.join('\n  - ') + '\n');
console.log(JSON.stringify({
  result: 'PASS',
  derived_from: '課堂主稿.json',
  expected_figures: EXPECTED,
  min_natural_px: MIN_PX,
  min_box_px: MIN_BOX_PX,
  assets: integrity.assets,
  event_charts: eventChartManifest ? {
    reproduce: eventChartManifest.reproduce,
    byte_reproducible: eventChartManifest.byte_reproducible,
    renderer_sha256: eventChartManifest.renderer?.sha256,
    data_sha256: eventChartManifest.data?.sha256,
    upstream_input_sha256: eventChartManifest.data?.input_sha256,
  } : null,
  phone_photos: phonePhotoManifest ? {
    byte_reproducible: phonePhotoManifest.byte_reproducible,
    renderer_sha256: phonePhotoManifest.renderer?.sha256,
    inputs: (phonePhotoManifest.inputs || []).map((i) => i.file),
    integrated: (integrity?.assets || []).some((a) => a.authority === 'phone-photo-manifest.sha256'),
  } : null,
  pages: report,
  claim: 'each shipped payload equals the tier file builder must have picked, that file equals a hash recorded outside the builder, '
    + 'the bytes carry the end-of-file marker of the format they actually are, and every image decodes and occupies a real box in Chrome; '
    + 'NOT a judgement that the drawing is the right drawing, and NOT a projector',
}, null, 1));
