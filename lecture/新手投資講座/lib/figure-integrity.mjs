// 圖片完整性驗證：純函式，不碰檔案系統、不開瀏覽器。
//
// 為什麼要拆出來：舊版 check-figures-render.mjs 把三件事寫死成同一個假設——
// 「每張圖都走 display tier、每張圖都是 JPEG、每一頁的圖只來自 section.figure」。
// 這三件事現在都不成立：
//
//   1. builder（build-course-materials.mjs 的 figureTier）是 display → web → original
//      三層擇一，display-manifest 只涵蓋 7 張，另外 8 張落在 original。
//   2. 落在 original 的 8 張是 PNG，拿 FFD8…FFD9 去驗它們必然失敗——那不是圖壞了，
//      是驗的人拿錯了格式的標記。
//   3. 長版頁面渲染 section.figure **以及** section.figures 畫廊，再加上
//      extensions；extensions 還會依 audience 分私人／公開。舊版只數 section.figure，
//      於是「應為 8 個」對上「檔案裡有 16 個」。
//
// 這支把「主稿推導」「tier 解析」「格式完整性」「位元組權威」四件事分開表述，
// 每一件都能被 fixture 單獨打，不需要動到 production 的圖或產物。
//
// 覆蓋邊界（誠實條款，不要在報告裡被寫成比這更強）：
//   * 本檔只證明「頁面裡的位元組 == 磁碟上那一層 tier 的位元組 == 某份獨立
//     manifest 記的雜湊」。它不證明那張圖畫的是對的東西。
//   * 只有當該 asset 在 builder 以外的 manifest 裡留有雜湊時，第三個等號才成立。
//     沒有的話 authority 是 null，必須 FAIL——因為此時「磁碟」與「頁面」會被同一次
//     重建一起換掉，比對兩個同時移動的東西不構成證據。

const FIGURE_NAME = /^[a-z0-9][a-z0-9-]*\.(png|jpe?g|webp)$/;
const MIME_OF = {png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp'};

// ---- 1. 主稿推導：每一頁該有哪些圖，照 builder 實際發出的順序 ----------------
// 順序是斷言的一部分。只比「集合相同」的話，把 cooling 的圖掛到 memory 那一頁，
// 每一條檢查都還是綠的。
// build-course-materials.mjs expands the authored phone-lineup figure into
// three independent <img> payloads.  The gate must model the emitted payload
// sequence, rather than count the authored wrapper as one image.
const PHONE_FIGURES = [
  ['iphone-original-apple.jpg', 'original'],
  ['iphone15.jpg', 'fifteen'],
  ['iphone-16-pro-support.png', 'sixteen'],
];
function figureAssets(spec, where) {
  if (spec?.asset === 'phone-lineup.jpg')
    return PHONE_FIGURES.map(([asset, kind]) => ({asset, where: `${where} ${kind}`}));
  return spec ? [{asset: spec.asset, where}] : [];
}
function figureAssetsOfSection(section, out) {
  out.push(...figureAssets(section.figure, `section ${section.id}`));
  for (const f of section.figures || []) out.push(...figureAssets(f, `section gallery ${section.id}`));
}

export function deriveFigureOrders(master) {
  const sections = master.sections || [];
  const extensions = master.extensions || [];
  const prose = (privatePage) => {
    const out = [];
    for (const s of sections) figureAssetsOfSection(s, out);
    // build-course-materials.mjs 的 extensions()：audience==='private' 的只進私人頁。
    // 兩頁今天剛好一樣多，是因為目前帶圖的 extension 都是 public——那是巧合，
    // 不是規則，所以兩頁各推各的。
    for (const x of extensions) {
      if (x.audience === 'private' && !privatePage) continue;
      if (x.figure) out.push({asset: x.figure.asset, where: `extension ${x.id}`});
    }
    return out;
  };
  const slide = [];
  for (const s of sections) {
    // 遊戲那一段在投影上是一張整頁，用 section 自己的圖；其餘用每張投影自己的圖。
    if (s.id === 'game') {
      slide.push(...figureAssets(s.figure, `slide game`));
      if (s.reviewSlide?.figure)
        slide.push(...figureAssets(s.reviewSlide.figure, `slide game review`));
      continue;
    }
    for (const [n, item] of (s.slide || []).entries()) {
      if (item && typeof item === 'object' && item.figure)
        slide.push(...figureAssets(item.figure, `slide ${s.id}#${n + 1}`));
    }
  }
  return {prosePrivate: prose(true), prosePublic: prose(false), slide};
}

// ---- 2. 格式完整性：照「實際是什麼格式」驗，不照「我以為是什麼格式」驗 --------
// 截斷是這裡真正要抓的東西：base64 形狀合法、Chrome 也照樣把半份 JPEG 畫出來，
// 但尾標記會不見。PNG 的對應物是 IEND chunk，WebP 是 RIFF 的長度欄。
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PNG_IEND = Buffer.from([0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);

export function sniffFormat(buf) {
  if (buf.length >= 8 && buf.subarray(0, 8).equals(PNG_SIG)) return 'png';
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xd8) return 'jpeg';
  if (buf.length >= 12 && buf.subarray(0, 4).toString('latin1') === 'RIFF'
      && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp';
  return null;
}

export function formatIntegrity(buf) {
  const format = sniffFormat(buf);
  if (!format) return {format: null, ok: false, reason: '認不出任何影像檔頭（PNG／JPEG／WebP 都不是）'};
  if (format === 'png') {
    if (buf.length < PNG_IEND.length + PNG_SIG.length) return {format, ok: false, reason: 'PNG 短到放不下 IEND'};
    if (!buf.subarray(buf.length - PNG_IEND.length).equals(PNG_IEND))
      return {format, ok: false, reason: 'PNG 結尾不是 IEND chunk：檔案被截斷或被改寫過'};
    return {format, ok: true};
  }
  if (format === 'jpeg') {
    if (buf[buf.length - 2] !== 0xff || buf[buf.length - 1] !== 0xd9)
      return {format, ok: false, reason: 'JPEG 結尾不是 FFD9：檔案被截斷或被改寫過'};
    return {format, ok: true};
  }
  const declared = buf.readUInt32LE(4);
  if (declared !== buf.length - 8)
    return {format, ok: false, reason: `WebP 的 RIFF 長度欄說 ${declared}，實際只有 ${buf.length - 8}：檔案被截斷`};
  return {format, ok: true};
}

export const mimeForName = (name) => MIME_OF[String(name).split('.').pop().toLowerCase()] ?? null;

// ---- 3. tier 解析：複製 builder 的擇一規則，不讀 builder 自己的產出 ----------
// 不能拿 分享教材/source-manifest.json 來對帳：那是 builder 自己宣告它做了什麼。
// 用它當 oracle 的話，builder 挑錯 tier 時兩邊會一起錯，比對永遠成立。
export function resolveTier(asset, {displayIndex = new Map(), imageIndex = new Map(), exists}) {
  if (!FIGURE_NAME.test(asset)) return {error: `figure asset 名稱不合法：${JSON.stringify(asset)}`};
  const display = displayIndex.get(asset);
  if (display && FIGURE_NAME.test(display) && exists(`display/${display}`))
    return {tier: 'display', name: display, path: `display/${display}`};
  const web = imageIndex.get(asset)?.web_asset;
  if (web && FIGURE_NAME.test(web) && exists(web))
    return {tier: 'web', name: web, path: web};
  if (exists(asset)) return {tier: 'original', name: asset, path: asset};
  return {error: `${asset} 三層 tier 都不在磁碟上`};
}

// ---- 3b. 事件圖的再生證據 ------------------------------------------------------
// 這四張不是 imagegen 產的圖，是 render-event-charts.py 從 event-study-results.json
// 畫出來的。所以它們的出處不是「某人替這份 bytes 背書」，而是「同一支程式＋同一份
// 資料＋同一組環境，重跑會得到同一份 bytes」。
//
// 關鍵在於這份 manifest **不能只是把當下磁碟上的 PNG 雜湊一次再寫下來**——那樣寫出來
// 的東西跟沒有是一樣的，它仍然會跟著圖一起被換掉。所以要當權威用，三件事都得成立：
//   * manifest 自己說 byte_reproducible === true（真的跑過 --check 並相符）
//   * manifest 記的 renderer 雜湊 == 磁碟上那支 renderer
//   * manifest 記的資料雜湊 == 磁碟上那份資料
// 任何一項不成立，這份 manifest 就退回「沒有出處」，不是降級成警告。
export const HEX64 = /^[0-9a-f]{64}$/;

// 兩側都必須是有效的 64 hex 且相等。**缺任何一側都是 FAIL，不是跳過。**
// 舊版寫成 `sources.rendererSha && manifest.renderer?.sha256 && a !== b`：
// 刪掉磁碟上的 renderer（loader 回 null）或刪掉 manifest 裡的 renderer.sha256，
// 整條比對就被短路掉，索引照建、權威照發。等於「要不要被檢查」由被檢查的那一方
// 自己決定。這正是我自己記過的那個失效模式，卻又寫了一次。
// reason 由呼叫端給：訊息要說出「這根釘子鬆掉代表發生了什麼事」，不能退化成
// 一句通用的「輸入改過」。泛用化不該把具體性洗掉。
function pinMismatch(manifestName, {name, declared, actual, reason}) {
  if (!HEX64.test(String(declared ?? '')))
    return `${manifestName} 沒有記下 ${name} 的 sha256（讀到 ${JSON.stringify(declared ?? null)}）：`
      + '少了這一欄，再生宣稱就沒有可反證的錨點';
  if (!HEX64.test(String(actual ?? '')))
    return `讀不到磁碟上的 ${name} 來算 sha256（讀到 ${JSON.stringify(actual ?? null)}）：`
      + '檔案不在、讀不動或不是雜湊，都不能當成「沒問題」';
  if (declared !== actual)
    return `${manifestName} 記的 ${name} 是 ${String(declared).slice(0, 12)}…，`
      + `磁碟上那份是 ${String(actual).slice(0, 12)}…：${reason || '輸入改過但圖沒重畫'}，manifest 的再生宣稱已經過期`;
  return null;
}

// 「由程式從已知輸入畫出來」的圖，出處不是誰替 bytes 背書，而是「同一支程式＋同一組
// 輸入重跑會得到同一份 bytes」。事件研究圖與手機合照都是這一類，所以共用這支。
//
// 要當權威用，三件事都得成立：manifest 自己說 byte_reproducible === true（真的跑過
// --check 並相符）、每一根釘子（renderer、資料／來源檔、每個輸入素材）宣告值與磁碟
// 相符。任一項不成立，**整份索引清空**，不是只拿掉那一根、更不是降級成警告。
export function derivedImageAuthorityIndex(manifest, pins = [], label = 'manifest') {
  const problems = [];
  const index = new Map();
  if (!manifest) return {index, problems};
  if (manifest.byte_reproducible !== true) {
    problems.push(`${label} 的 byte_reproducible 不是 true：`
      + '沒有「重跑會得到同一份 bytes」的證據時，裡面的雜湊只是把當下的 PNG 抄了一次，不能當出處');
    return {index, problems};
  }
  for (const pin of pins) {
    const problem = pinMismatch(label, pin);
    // 任一根釘子鬆掉，整份索引就不能用——不是只拿掉那一根。
    if (problem) {problems.push(problem); return {index, problems};}
  }
  const files = Array.isArray(manifest.files) ? manifest.files : [];
  if (!files.length) {
    problems.push(`${label} 的 files 是空的：沒有任何 asset 被釘住`);
    return {index, problems};
  }
  for (const f of files) {
    if (!f || !f.asset) {problems.push(`${label} 有一筆沒有 asset 名稱：${JSON.stringify(f)}`); continue;}
    // 雜湊欄位長得不像雜湊（缺值、'TBD'、截斷）要自己喊出來。靜靜跳過的話，
    // 下游只會說「這個 asset 沒有出處」，而真正的問題是 manifest 有記但記壞了。
    if (!HEX64.test(String(f.sha256 ?? '')))
      {problems.push(`${label} 裡 ${f.asset} 的 sha256 不是 64 hex（讀到 ${JSON.stringify(f.sha256 ?? null)}）`); continue;}
    index.set(f.asset, f.sha256);
  }
  return {index, problems};
}

export function eventChartAuthorityIndex(manifest, sources = {}) {
  return derivedImageAuthorityIndex(manifest, [
    {name: 'renderer', declared: manifest?.renderer?.sha256, actual: sources.rendererSha,
     reason: '繪圖程式改過但沒重跑'},
    {name: 'data', declared: manifest?.data?.sha256, actual: sources.dataSha,
     reason: '研究結果改過但圖沒重畫'},
  ], 'event-chart-manifest');
}

// 手機合照：釘 renderer、來源清單檔，以及每一張輸入照片。少釘輸入的話，換掉一張
// 照片再重建會兩邊一起變，跟沒釘一樣。
export function phonePhotoAuthorityIndex(manifest, sources = {}) {
  const pins = [
    {name: 'renderer', declared: manifest?.renderer?.sha256, actual: sources.rendererSha,
     reason: '合成程式改過但圖沒重做'},
    {name: 'photo-sources.json', declared: manifest?.sources_file?.sha256, actual: sources.sourcesSha,
     reason: '來源／授權清單改過但圖沒重做'},
  ];
  for (const input of (Array.isArray(manifest?.inputs) ? manifest.inputs : []))
    pins.push({name: `輸入照片 ${input?.file}`, declared: input?.sha256,
      actual: (sources.inputShas || {})[input?.file], reason: '輸入照片換過但合成圖沒重做'});
  return derivedImageAuthorityIndex(manifest, pins, 'phone-photo-manifest');
}

// ---- 4. 位元組權威：這一層是「誰說這份 bytes 是對的」---------------------------
// display-manifest 同時釘住產出的 .jpg 與來源 .png，是最強的一份。
// image-manifest 釘住原圖與 web 版。chart-manifest 釘住 K 線圖，並記了它是從哪一份
// OHLC 資料產的，所以是可重算的。三份都沒有記到的 asset，authority 是 null。
export function authorityFor(asset, resolved, {displayManifest = [], imageManifest = [], chartManifest = [], eventChartIndex = new Map(), phonePhotoIndex = new Map()}) {
  const display = displayManifest.find((e) => e.asset === asset);
  const image = imageManifest.find((e) => e.asset === asset);
  const chart = chartManifest.find((e) => e.asset === asset);
  const event = eventChartIndex.get(asset);
  const phone = phonePhotoIndex.get(asset);
  if (resolved.tier === 'display') {
    if (display?.sha256) return {source: 'display-manifest.sha256', sha256: display.sha256};
    return null;
  }
  if (resolved.tier === 'web') {
    if (image?.web_sha256) return {source: 'image-manifest.web_sha256', sha256: image.web_sha256};
    return null;
  }
  // original
  if (image?.sha256) return {source: 'image-manifest.sha256', sha256: image.sha256};
  if (chart?.sha256) return {source: 'chart-manifest.sha256', sha256: chart.sha256, regenerable_from: chart.ohlc_source ?? null};
  if (event) return {source: 'event-chart-manifest.sha256', sha256: event, regenerable: true};
  if (phone) return {source: 'phone-photo-manifest.sha256', sha256: phone, regenerable: true};
  if (display?.source_sha256) return {source: 'display-manifest.source_sha256', sha256: display.source_sha256};
  return null;
}

// ---- 5. 頁面內嵌影像 -----------------------------------------------------------
export function embeddedFigures(html) {
  return [...String(html).matchAll(/<img src="data:([a-z]+\/[a-z]+);base64,([^"]*)"/g)]
    .map((m) => ({mime: m[1], base64: m[2]}));
}
export const countPlaceholders = (html) => (String(html).match(/class="ink figure-pending"/g) || []).length;

// ---- 主驗證 --------------------------------------------------------------------
// input 全部是已經materialise好的資料，所以 fixture 測試不需要碰任何 production 檔。
//   master, displayManifest[], imageManifest[], chartManifest[],
//   diskFiles: {relPathFromInkDir: Buffer}, sha(buf)->hex,
//   pages: [{name, kind:'prose-private'|'prose-public'|'slide', html}]
export function verifyFigureIntegrity(input) {
  const {master, displayManifest = [], imageManifest = [], chartManifest = [], eventChartManifest = null,
    eventChartSources = {}, phonePhotoManifest = null, phonePhotoSources = {}, diskFiles = {}, sha, pages = []} = input;
  if (typeof sha !== 'function') throw Error('verifyFigureIntegrity 需要 sha(buffer) -> hex');
  const problems = [];
  const {index: eventChartIndex, problems: eventProblems} = eventChartAuthorityIndex(eventChartManifest, eventChartSources);
  problems.push(...eventProblems);
  const {index: phonePhotoIndex, problems: phoneProblems} = phonePhotoAuthorityIndex(phonePhotoManifest, phonePhotoSources);
  problems.push(...phoneProblems);
  const orders = deriveFigureOrders(master);
  const ORDER_OF = {'prose-private': orders.prosePrivate, 'prose-public': orders.prosePublic, slide: orders.slide};

  const displayIndex = new Map(displayManifest.filter((e) => e && e.asset && e.file).map((e) => [e.asset, e.file]));
  const imageIndex = new Map(imageManifest.filter((e) => e && e.asset).map((e) => [e.asset, e]));
  const exists = (rel) => Object.prototype.hasOwnProperty.call(diskFiles, rel);

  // 5a 每一個「被用到的」asset 各解析一次：tier、磁碟格式、位元組權威。
  const used = new Set();
  for (const list of Object.values(ORDER_OF)) for (const f of list) used.add(f.asset);
  const assets = new Map();
  for (const asset of [...used].sort()) {
    const resolved = resolveTier(asset, {displayIndex, imageIndex, exists});
    if (resolved.error) {problems.push(`資產 ${asset}：${resolved.error}`); continue;}
    const bytes = diskFiles[resolved.path];
    const integrity = formatIntegrity(bytes);
    if (!integrity.ok) problems.push(`資產 ${asset}（${resolved.tier}／${resolved.path}）：${integrity.reason}`);
    const authority = authorityFor(asset, resolved, {displayManifest, imageManifest, chartManifest, eventChartIndex, phonePhotoIndex});
    const onDisk = sha(bytes);
    if (!authority) {
      // 這一條就是這支 gate 的重點。沒有獨立雜湊時，「頁面 == 磁碟」是兩個會被同一次
      // 重建一起換掉的東西在互相對帳，證不出任何事；不能靜靜放行。
      problems.push(`資產 ${asset}（${resolved.tier}／${resolved.path}）在 display-manifest／image-manifest／chart-manifest／event-chart-manifest／phone-photo-manifest 裡都沒有雜湊：`
        + `沒有 builder 以外的出處可以比對，換掉圖再重建會兩邊一起變，這支 gate 對它零鑑別力`);
    } else if (authority.sha256 !== onDisk) {
      problems.push(`資產 ${asset}（${resolved.tier}／${resolved.path}）磁碟上的 SHA 是 ${onDisk.slice(0, 12)}…，`
        + `但 ${authority.source} 記的是 ${authority.sha256.slice(0, 12)}…`);
    }
    assets.set(asset, {asset, tier: resolved.tier, file: resolved.path, bytes: bytes.length,
      format: integrity.format, sha256: onDisk, authority: authority ? authority.source : null});
  }

  // 5b 每一頁：張數、順序、位元組、宣告的 MIME、格式完整性、佔位圖。
  const pageReport = [];
  for (const page of pages) {
    const order = ORDER_OF[page.kind];
    if (!order) {problems.push(`${page.name}：不認得的頁面種類 ${page.kind}`); continue;}
    const embedded = embeddedFigures(page.html);
    const placeholders = countPlaceholders(page.html);
    if (placeholders) problems.push(`${page.name}：仍有 ${placeholders} 個「插圖尚未產生」佔位，不能出貨`);
    if (embedded.length !== order.length)
      problems.push(`${page.name}：檔案裡有 ${embedded.length} 個內嵌影像，主稿推導應為 ${order.length} 個`
        + `（推導＝每段的 figure ＋ figures 畫廊${page.kind === 'slide' ? '' : ' ＋ 依 audience 篩選後的 extensions'}）`);
    for (const [i, got] of embedded.entries()) {
      const at = `${page.name} 第${i + 1}張內嵌影像`;
      const want = order[i];
      const raw = Buffer.from(got.base64, 'base64');
      const integrity = formatIntegrity(raw);
      if (!integrity.ok) problems.push(`${at}：${integrity.reason}（base64 形狀仍然合法，所以只驗形狀看不出來）`);
      if (!want) {problems.push(`${at}：主稿沒有對應的 figure，這一張是多出來的`); continue;}
      const meta = assets.get(want.asset);
      if (!meta) continue;                              // 該 asset 的問題已在 5a 記過
      if (integrity.format && got.mime !== MIME_OF[integrity.format === 'jpeg' ? 'jpeg' : integrity.format])
        problems.push(`${at}：src 宣告 ${got.mime}，實際位元組是 ${integrity.format}`);
      if (meta.format && got.mime !== mimeForName(meta.file))
        problems.push(`${at}（${want.where}）：src 宣告 ${got.mime}，但 builder 該挑的是 ${meta.file}（${mimeForName(meta.file)}）`);
      const gotSha = sha(raw);
      if (gotSha !== meta.sha256)
        problems.push(`${at}（${want.where}）應該是 ${want.asset} 的 ${meta.tier} 版 ${meta.file}（${meta.sha256.slice(0, 12)}…），`
          + `實際位元組是 ${gotSha.slice(0, 12)}…`);
    }
    pageReport.push({page: page.name, kind: page.kind, embedded: embedded.length, expected: order.length,
      placeholders, assets: order.map((f) => f.asset)});
  }

  if (problems.length) throw Error('圖片完整性 FAIL：\n  - ' + problems.join('\n  - ') + '\n');
  return {result: 'PASS', assets: [...assets.values()], pages: pageReport};
}
