// 圖片完整性 gate 的校準：全部用合成 fixture，不改任何 production 圖或產物。
//
//   node docs/self-media/lecture/新手投資講座/check-figures-render.test.mjs
//
// 為什麼可以用合成 bytes：verifyFigureIntegrity 只做位元組記帳（檔頭／檔尾標記、
// SHA、順序、張數、宣告的 MIME），它不解碼。用真圖跑不會多驗到任何一條斷言，
// 卻會讓 fixture 依賴 production 檔案。**這條界線要記住**：真正的「畫得出來嗎」
// 由 check-figures-render.mjs 的瀏覽器那半段負責，那一段不在本檔覆蓋範圍內，
// 本檔不能被寫成「圖片會渲染已驗」。
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {verifyFigureIntegrity, deriveFigureOrders, resolveTier, formatIntegrity, sniffFormat,
  eventChartAuthorityIndex, phonePhotoAuthorityIndex} from './lib/figure-integrity.mjs';

const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PNG_IEND = Buffer.from([0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);
const png = (seed) => Buffer.concat([PNG_SIG, Buffer.from(`payload-${seed}`.repeat(4)), PNG_IEND]);
const jpeg = (seed) => Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.from(`payload-${seed}`.repeat(4)), Buffer.from([0xff, 0xd9])]);
const webp = (seed) => {
  const body = Buffer.concat([Buffer.from('WEBP'), Buffer.from(`payload-${seed}`.repeat(4))]);
  const head = Buffer.alloc(8); head.write('RIFF', 0, 'latin1'); head.writeUInt32LE(body.length, 4);
  return Buffer.concat([head, body]);
};

// a.png 走 display（產出是 JPEG）；b.png 由 chart-manifest 釘住；c.png 由 image-manifest 釘住。
// 三個 asset 剛好蓋掉三種權威來源與兩種格式，缺一種就有一類 mutant 打不到。
const FILES = {'a.png': png('a-original'), 'display/a.jpg': jpeg('a-display'), 'b.png': png('b'), 'c.png': png('c'),
  'events-x.png': png('events-x')};
// events-x.png 代表第四種出處：不是誰替 bytes 背書，而是「同一支程式＋同一份資料
// 重跑會得到同一份 bytes」。它的漂移模式跟前三種不一樣，所以要有自己的 mutant。
// 兩個都必須是合法的 64 hex：sha 欄位現在會被驗格式，拿 'r'.repeat(64) 當假雜湊
// 會以「manifest 沒記」的理由紅掉，而不是以測試想測的理由。
const RENDERER_SHA = 'ab'.repeat(32), DATA_SHA = 'cd'.repeat(32);
const master = {
  sections: [
    {id: 'ai', figure: {asset: 'a.png', alt: 'a'}, figures: [{asset: 'b.png', alt: 'b'}],
     slide: [{figure: {asset: 'a.png', alt: 'a'}}, {html: '<p>沒有圖的一頁</p>'}]},
    {id: 'game', figure: {asset: 'c.png', alt: 'c'}},
    {id: 'ev', figure: {asset: 'events-x.png', alt: 'ev'}},
  ],
  extensions: [
    {id: 'pub', audience: 'public', figure: {asset: 'b.png', alt: 'b'}},
    {id: 'priv', audience: 'private', figure: {asset: 'c.png', alt: 'c'}},
  ],
};
const MANIFESTS = {
  displayManifest: [{asset: 'a.png', file: 'a.jpg', sha256: sha(FILES['display/a.jpg']), source_sha256: sha(FILES['a.png'])}],
  imageManifest: [{asset: 'c.png', sha256: sha(FILES['c.png'])}],
  chartManifest: [{asset: 'b.png', sha256: sha(FILES['b.png']), ohlc_source: '../market-charts/daily-ohlc.json'}],
  eventChartManifest: {byte_reproducible: true, renderer: {sha256: RENDERER_SHA}, data: {sha256: DATA_SHA},
    files: [{asset: 'events-x.png', factor: '轉', sha256: sha(FILES['events-x.png'])}]},
  eventChartSources: {rendererSha: RENDERER_SHA, dataSha: DATA_SHA},
};
// builder 會挑哪一層：a.png 有 display 就用 display/a.jpg，其餘用原圖。
const TIER_FILE = {'a.png': 'display/a.jpg', 'b.png': 'b.png', 'c.png': 'c.png', 'events-x.png': 'events-x.png'};
const MIME = {png: 'image/png', jpg: 'image/jpeg'};
const imgTag = (rel, files, mimeOverride) =>
  `<figure class="ink"><img src="data:${mimeOverride || MIME[rel.split('.').pop()]};base64,${files[rel].toString('base64')}" alt=""></figure>`;

function build(order, files) {return order.map((f) => imgTag(TIER_FILE[f.asset], files)).join('');}
function fresh() {
  const files = Object.fromEntries(Object.entries(FILES).map(([k, v]) => [k, Buffer.from(v)]));
  const orders = deriveFigureOrders(master);
  return {
    master, ...MANIFESTS, diskFiles: files, sha,
    pages: [
      {name: '私人備課', kind: 'prose-private', html: build(orders.prosePrivate, files)},
      {name: '課後講義', kind: 'prose-public', html: build(orders.prosePublic, files)},
      {name: '課堂投影', kind: 'slide', html: build(orders.slide, files)},
    ],
  };
}

const results = [];
// mutant 是不是真的落地，用「被測輸入的完整序列化」比，不能用頁面長度比：
// 把兩張圖對調不會改變任何長度，第一版就是這樣把一支真 mutant 判成「沒改到」。
// 這裡每加一個被測輸入欄位就要同步加進來，否則改那個欄位的 mutant 會被判成
// 「沒改到 fixture」。加 event-chart manifest 的時候就是這樣被自己擋下來的。
const snapshot = (x) => JSON.stringify({
  master: x.master, dm: x.displayManifest, im: x.imageManifest, cm: x.chartManifest,
  ecm: x.eventChartManifest, ecs: x.eventChartSources,
  pages: x.pages.map((p) => [p.name, p.kind, p.html]),
  disk: Object.entries(x.diskFiles).sort().map(([k, v]) => [k, v.toString('base64')]),
});
function run(name, mutate, expected) {
  // 每一支 mutant 之前先確認基準線是綠的。基準線一旦是紅的，每支 mutant 都會
  // 「看起來被殺掉」，而那個紅跟 mutant 一點關係都沒有。
  assert.equal(verifyFigureIntegrity(fresh()).result, 'PASS', '基準線必須先是 PASS');
  const fixture = fresh();
  if (!mutate) {assert.equal(verifyFigureIntegrity(fixture).result, 'PASS'); results.push({name, pass: true}); return;}
  const before = snapshot(fixture);
  mutate(fixture);
  assert.notEqual(snapshot(fixture), before, `mutant「${name}」沒有真的改到 fixture`);
  assert.throws(() => verifyFigureIntegrity(fixture), expected, `mutant「${name}」沒有被擋下來`);
  results.push({name, pass: true});
}
const runDeep = run;

// ---- 推導本身（舊版就是在這裡錯的，所以它要有自己的斷言）--------------------
const orders = deriveFigureOrders(master);
// 長版頁面對「每一段」都會發 section.figure，包含 game 那一段；投影才是 game 走
// 自己的整頁。這兩件事不一樣，推導必須分開寫。
assert.deepEqual(orders.prosePrivate.map((f) => f.asset), ['a.png', 'b.png', 'c.png', 'events-x.png', 'b.png', 'c.png'],
  '長版順序＝每段的 figure ＋ figures 畫廊（含 game 段），再接 extensions');
assert.deepEqual(orders.prosePublic.map((f) => f.asset), ['a.png', 'b.png', 'c.png', 'events-x.png', 'b.png'],
  'audience=private 的 extension 不能出現在公開頁');
assert.deepEqual(orders.slide.map((f) => f.asset), ['a.png', 'c.png'],
  '投影用每張投影自己的 figure；game 那一段用 section 的');
assert.notDeepEqual(orders.prosePrivate.map((f) => f.asset), orders.prosePublic.map((f) => f.asset),
  '兩份長版清單必須各推各的，不能共用一份');
results.push({name: '推導：figures 畫廊與 extensions 都算進去，私公依 audience 分開', pass: true});

// Production 的 phone-lineup 是 authored wrapper，但 builder 會展開成三張
// 真實照片；遊戲 reviewSlide 也會在投影上另出一張。這兩個差異若不在
// deriveFigureOrders 明確覆蓋，頁面會正確渲染而 gate 反報「多圖」。
{
  const expanded = structuredClone(master);
  expanded.sections[0].slide = [
    {figure: {asset: 'phone-lineup.jpg', alt: '手機合照'}},
  ];
  expanded.sections[0].reviewSlide = {
    figure: {asset: 'phone-lineup.jpg', alt: '手機合照'},
  };
  expanded.sections[0].id = 'game';
  const got = deriveFigureOrders(expanded).slide.map((f) => f.asset);
  assert.deepEqual(got, [
    'a.png', 'iphone-original-apple.jpg', 'iphone15.jpg', 'iphone-16-pro-support.png', 'c.png',
  ], '遊戲段使用 section.figure，並把 reviewSlide 展開成三張實際圖');
  expanded.sections[0].id = 'ai';
  expanded.sections[0].reviewSlide = undefined;
  expanded.sections[0].figure = undefined;
  const ai = deriveFigureOrders(expanded).slide.map((f) => f.asset);
  assert.deepEqual(ai, ['iphone-original-apple.jpg', 'iphone15.jpg', 'iphone-16-pro-support.png', 'c.png'],
    'phone-lineup 必須展開成實際三個輸入資產');
  results.push({name: '推導：手機合照三張實際 payload 與遊戲 reviewSlide 規則', pass: true});
}

// ---- 格式判讀 -----------------------------------------------------------------
assert.equal(sniffFormat(png('x')), 'png');
assert.equal(sniffFormat(jpeg('x')), 'jpeg');
assert.equal(sniffFormat(webp('x')), 'webp');
assert.equal(formatIntegrity(png('x')).ok, true);
assert.equal(formatIntegrity(jpeg('x')).ok, true);
assert.equal(formatIntegrity(webp('x')).ok, true);
assert.match(formatIntegrity(png('x').subarray(0, -1)).reason, /IEND/);
assert.match(formatIntegrity(jpeg('x').subarray(0, -1)).reason, /FFD9/);
assert.match(formatIntegrity(Buffer.concat([webp('x'), Buffer.from('tail')])).reason, /RIFF 長度欄/);
// 這一條是舊版的實際失效模式：拿 JPEG 的標記去驗 PNG。
assert.equal(formatIntegrity(png('x')).format, 'png', 'PNG 不能被當成 JPEG 來驗');
results.push({name: '格式：PNG 用 IEND、JPEG 用 FFD9、WebP 用 RIFF 長度欄，各驗各的', pass: true});

// ---- tier 解析 ----------------------------------------------------------------
{
  const displayIndex = new Map([['a.png', 'a.jpg']]);
  const has = (set) => (rel) => set.has(rel);
  assert.deepEqual(resolveTier('a.png', {displayIndex, exists: has(new Set(['a.png', 'display/a.jpg']))}),
    {tier: 'display', name: 'a.jpg', path: 'display/a.jpg'});
  // display 宣告了但檔案不在 → builder 會退回原圖，gate 也必須退回，否則會去
  // 比一個根本沒被嵌進頁面的檔案。
  assert.deepEqual(resolveTier('a.png', {displayIndex, exists: has(new Set(['a.png']))}),
    {tier: 'original', name: 'a.png', path: 'a.png'});
  assert.deepEqual(resolveTier('a.png', {displayIndex: new Map(), imageIndex: new Map([['a.png', {web_asset: 'a-web.jpg'}]]),
    exists: has(new Set(['a.png', 'a-web.jpg']))}), {tier: 'web', name: 'a-web.jpg', path: 'a-web.jpg'});
  assert.match(resolveTier('../escape.png', {exists: () => true}).error, /名稱不合法/);
  results.push({name: 'tier：display → web → original，宣告了但不在磁碟就要退回下一層', pass: true});
}

// ---- mutants ------------------------------------------------------------------
run('基準線：三頁都對得上', null);

run('錯圖：兩張互換位置', (x) => {
  const [p] = x.pages;                                  // 私人頁 a,b,c,events-x,b,c → 把第 1 與第 4 張對調
  const figs = p.html.split('</figure>').filter(Boolean).map((s) => s + '</figure>');
  [figs[0], figs[3]] = [figs[3], figs[0]];
  p.html = figs.join('');
}, /應該是 a\.png .*實際位元組是/s);

run('截斷：PNG 被砍掉 IEND', (x) => {
  x.diskFiles['b.png'] = x.diskFiles['b.png'].subarray(0, -1);
}, /PNG 結尾不是 IEND chunk/);

run('截斷：頁面裡的 JPEG 少了 FFD9（磁碟仍完好）', (x) => {
  const bad = x.diskFiles['display/a.jpg'].subarray(0, -1).toString('base64');
  x.pages[0].html = x.pages[0].html.replace(/base64,[^"]*/, 'base64,' + bad);
}, /JPEG 結尾不是 FFD9/);

run('刪圖：頁面少一張', (x) => {
  x.pages[1].html = x.pages[1].html.replace(/<figure class="ink">[\s\S]*?<\/figure>/, '');
}, /檔案裡有 4 個內嵌影像，主稿推導應為 5 個/);

run('額外圖：頁面多一張', (x) => {
  x.pages[2].html += imgTag('c.png', x.diskFiles);
}, /檔案裡有 3 個內嵌影像，主稿推導應為 2 個/);

run('重複：第二張被換成第一張的 bytes', (x) => {
  const figs = x.pages[0].html.split('</figure>').filter(Boolean).map((s) => s + '</figure>');
  figs[1] = figs[0];
  x.pages[0].html = figs.join('');
}, /應該是 b\.png .*實際位元組是/s);

run('佔位圖：figure-pending 出貨', (x) => {
  x.pages[0].html += '<figure class="ink figure-pending"><div class="figure-slot"></div></figure>';
}, /仍有 1 個「插圖尚未產生」佔位/);

run('宣告的 MIME 與實際位元組不符', (x) => {
  x.pages[1].html = x.pages[1].html.replace('data:image/png;base64,', 'data:image/jpeg;base64,');
}, /src 宣告 image\/jpeg，實際位元組是 png/);

run('空 base64：形狀合法但不是影像', (x) => {
  x.pages[2].html = x.pages[2].html.replace(/base64,[^"]*/, 'base64,');
}, /認不出任何影像檔頭/);

runDeep('沒有出處：asset 不在任何 manifest 裡', (x) => {
  x.chartManifest = [];                                  // b.png 失去唯一的獨立雜湊
}, /都沒有雜湊/);

runDeep('磁碟與 manifest 不符：原圖被換過', (x) => {
  x.imageManifest = [{asset: 'c.png', sha256: '0'.repeat(64)}];
}, /但 image-manifest\.sha256 記的是 000000000000…/);

runDeep('display 產出物被換過（source_sha256 仍相符也不放行）', (x) => {
  x.displayManifest = [{...x.displayManifest[0], sha256: '1'.repeat(64)}];
}, /但 display-manifest\.sha256 記的是 111111111111…/);

runDeep('主稿新增 figure 但頁面沒跟著重建', (x) => {
  x.master = structuredClone(master);
  x.master.sections[0].figures.push({asset: 'c.png', alt: 'c'});
}, /主稿推導應為/);

// ---- 事件圖：以「可重跑再生」當出處，它自己的漂移模式 ------------------------
runDeep('事件圖 manifest 沒有再生證據（byte_reproducible 不是 true）', (x) => {
  x.eventChartManifest = {...x.eventChartManifest, byte_reproducible: null};
}, /byte_reproducible 不是 true/);

runDeep('事件圖 manifest 宣稱再生但其實只抄了當下的 PNG（false）', (x) => {
  x.eventChartManifest = {...x.eventChartManifest, byte_reproducible: false};
}, /只是把當下的 PNG 抄了一次/);

runDeep('繪圖程式改過但圖沒重畫', (x) => {
  x.eventChartSources = {...x.eventChartSources, rendererSha: '9'.repeat(64)};
}, /繪圖程式改過但沒重跑/);

runDeep('研究資料改過但圖沒重畫', (x) => {
  x.eventChartSources = {...x.eventChartSources, dataSha: '8'.repeat(64)};
}, /研究結果改過但圖沒重畫/);

runDeep('事件圖被換掉：磁碟與 event-chart-manifest 不符', (x) => {
  x.eventChartManifest = {...x.eventChartManifest,
    files: [{asset: 'events-x.png', sha256: '7'.repeat(64)}]};
}, /但 event-chart-manifest\.sha256 記的是 777777777777…/);

runDeep('事件圖完全沒有被 manifest 收錄', (x) => {
  x.eventChartManifest = {...x.eventChartManifest, files: []};
}, /資產 events-x\.png[\s\S]*都沒有雜湊/);

runDeep('整份 event-chart-manifest 不存在（回到 R65 之前的狀態）', (x) => {
  x.eventChartManifest = null;
}, /資產 events-x\.png[\s\S]*都沒有雜湊/);

// ---- fail-open 回歸：缺檔／缺欄位一律 FAIL，不准跳過 ------------------------
// 舊版寫成 `sources.rendererSha && manifest.renderer?.sha256 && a !== b`，
// 任一側缺席就短路掉整條比對、索引照建。等於被驗的那一方自己決定要不要被驗。
runDeep('磁碟上的 renderer 不見了（loader 回 null）', (x) => {
  x.eventChartSources = {...x.eventChartSources, rendererSha: null};
}, /讀不到磁碟上的 renderer/);

runDeep('磁碟上的資料檔不見了（loader 回 null）', (x) => {
  x.eventChartSources = {...x.eventChartSources, dataSha: null};
}, /讀不到磁碟上的 data/);

runDeep('manifest 裡的 renderer.sha256 被拿掉', (x) => {
  x.eventChartManifest = {...x.eventChartManifest, renderer: {}};
}, /沒有記下 renderer 的 sha256/);

runDeep('manifest 裡的 data 整個被拿掉', (x) => {
  x.eventChartManifest = {...x.eventChartManifest, data: undefined};
}, /沒有記下 data 的 sha256/);

runDeep('manifest 的 renderer sha 不是 64 hex（寫成 TBD）', (x) => {
  x.eventChartManifest = {...x.eventChartManifest, renderer: {sha256: 'TBD'}};
}, /沒有記下 renderer 的 sha256（讀到 "TBD"）/);

runDeep('manifest 的 files 是空陣列', (x) => {
  x.eventChartManifest = {...x.eventChartManifest, files: []};
}, /files 是空的/);

runDeep('files 裡的 sha256 不是 64 hex', (x) => {
  x.eventChartManifest = {...x.eventChartManifest, files: [{asset: 'events-x.png', sha256: 'deadbeef'}]};
}, /events-x\.png 的 sha256 不是 64 hex/);

// eventChartAuthorityIndex 的直接斷言：新鮮時才給索引，不新鮮時回空。
{
  const fresh_ = {byte_reproducible: true, renderer: {sha256: RENDERER_SHA}, data: {sha256: DATA_SHA},
    files: [{asset: 'events-x.png', sha256: 'e'.repeat(64)}]};
  const ok = eventChartAuthorityIndex(fresh_, {rendererSha: RENDERER_SHA, dataSha: DATA_SHA});
  assert.equal(ok.index.get('events-x.png'), 'e'.repeat(64));
  assert.deepEqual(ok.problems, []);
  const stale = eventChartAuthorityIndex(fresh_, {rendererSha: '0'.repeat(64), dataSha: DATA_SHA});
  assert.equal(stale.index.size, 0, '過期的 manifest 不能提供任何索引，不是降級成警告');
  assert.equal(eventChartAuthorityIndex(null, {}).index.size, 0);
  // fail-closed 的四個角：兩側各自缺席都要空索引＋有話說，不能安靜通過。
  for (const [label, sources] of [['缺 rendererSha', {dataSha: DATA_SHA}], ['缺 dataSha', {rendererSha: RENDERER_SHA}],
                                  ['兩側都缺', {}]]) {
    const out = eventChartAuthorityIndex(fresh_, sources);
    assert.equal(out.index.size, 0, `${label}：索引必須是空的`);
    assert.ok(out.problems.length > 0, `${label}：必須留下問題訊息，不能安靜跳過`);
  }
  const noDeclared = eventChartAuthorityIndex({byte_reproducible: true, files: [{asset: 'a', sha256: 'f'.repeat(64)}]},
    {rendererSha: RENDERER_SHA, dataSha: DATA_SHA});
  assert.equal(noDeclared.index.size, 0, 'manifest 完全沒宣告 renderer/data 時也必須空索引');
  results.push({name: '事件圖：manifest 過期時索引必須整個清空，不能部分放行', pass: true});
}

// ---- 手機合照：同一個再生模型，但多釘了「每一張輸入照片」---------------------
// 少釘輸入的話，換掉一張照片再重建，manifest 與圖會一起變，比對永遠成立＝零鑑別力。
{
  const R = 'ab'.repeat(32), S = 'cd'.repeat(32), P1 = '11'.repeat(32), P2 = '22'.repeat(32);
  const man = {byte_reproducible: true, renderer: {sha256: R}, sources_file: {sha256: S},
    inputs: [{file: 'a.jpg', sha256: P1}, {file: 'b.jpg', sha256: P2}],
    files: [{asset: 'phone-lineup.jpg', sha256: 'ee'.repeat(32)}]};
  const good = {rendererSha: R, sourcesSha: S, inputShas: {'a.jpg': P1, 'b.jpg': P2}};
  const ok = phonePhotoAuthorityIndex(man, good);
  assert.equal(ok.index.get('phone-lineup.jpg'), 'ee'.repeat(32));
  assert.deepEqual(ok.problems, []);

  const cases = [
    ['換掉一張輸入照片但沒重做合成圖', {...good, inputShas: {'a.jpg': P1, 'b.jpg': '99'.repeat(32)}}, /輸入照片 b\.jpg/],
    ['輸入照片不見了', {...good, inputShas: {'a.jpg': P1}}, /讀不到磁碟上的 輸入照片 b\.jpg/],
    ['合成程式改過', {...good, rendererSha: '99'.repeat(32)}, /合成程式改過但圖沒重做/],
    ['來源授權清單改過', {...good, sourcesSha: '99'.repeat(32)}, /來源／授權清單改過但圖沒重做/],
  ];
  for (const [name, src, re] of cases) {
    const out = phonePhotoAuthorityIndex(man, src);
    assert.equal(out.index.size, 0, `${name}：索引必須整個清空`);
    assert.ok(out.problems.some((x) => re.test(x)), `${name}：訊息不符，得到 ${out.problems.join('; ')}`);
    results.push({name: '手機合照：' + name, pass: true});
  }
  // manifest 少記 inputs 時，那幾根釘子就不存在——不能因此變成「沒問題」
  const noInputs = phonePhotoAuthorityIndex({...man, inputs: []}, good);
  assert.equal(noInputs.index.size, 1, 'inputs 為空時其餘釘子仍成立，索引可用');
  const noRepro = phonePhotoAuthorityIndex({...man, byte_reproducible: null}, good);
  assert.equal(noRepro.index.size, 0, '沒有再生證據一律空索引');
  results.push({name: '手機合照：沒有再生證據時空索引', pass: true});
}

// 反向校準：權威存在就不該紅。少了這一支，上面「沒有出處」那條有可能是因為
// 別的理由紅的，而不是因為它要抓的那件事。
{
  const fixture = fresh();
  fixture.chartManifest = [];
  fixture.displayManifest = [...fixture.displayManifest, {asset: 'b.png', file: 'b.jpg', sha256: 'x', source_sha256: sha(FILES['b.png'])}];
  // b.jpg 不在磁碟上，所以 tier 仍是 original，權威改由 display-manifest.source_sha256 提供。
  assert.equal(verifyFigureIntegrity(fixture).result, 'PASS', '換一份等價的權威來源應該照樣通過');
  results.push({name: '反向校準：改由 display-manifest.source_sha256 提供權威時要放行', pass: true});
}

console.log(JSON.stringify({
  result: 'PASS', checks: results.length, cases: results,
  fixtures: 'in-memory only; no production figure, manifest or built page is read or written by this file',
  covers: '主稿推導（含 figures 畫廊與 audience 分流）、tier 擇一、PNG/JPEG/WebP 各自的格式完整性、'
    + '位元組權威（display / image / chart manifest）、順序、張數、重複、佔位、宣告 MIME',
  does_not_cover: '影像是否真的能在瀏覽器解碼、渲染出來的尺寸與盒高——那一半在 check-figures-render.mjs，需要真圖與真 Chrome',
}, null, 1));
