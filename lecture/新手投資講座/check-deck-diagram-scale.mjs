// 圖解比例 gate：第24頁的兩段式長條、第26頁的價格標尺。
//
//   node docs/self-media/lecture/新手投資講座/check-deck-diagram-scale.mjs
//   node .../check-deck-diagram-scale.mjs --deck /abs/path/classroom.html
//
// 為什麼要有這一支：這兩張圖的「數字」住在 課堂主稿.json，「長度」住在
// deck-selection-layout.mjs 的 grid-template-columns 與 left:%。sanitizer 不放行
// style 屬性（build-course-materials.mjs 的 clean() 只留 href/class/id/colspan），
// 所以幾何沒辦法跟著資料一起寫在主稿裡——兩邊必然是兩份宣告。兩份宣告就會漂：
// 改了主稿的 −1.90 而 CSS 還是 1.9fr，圖會靜靜地畫錯，而現有每一支 gate 都全綠
// （check-deck-fits 只量「有沒有溢出」與 .slide-copy 的字級，字變小、塊畫錯比例
// 它反而更容易過）。這支就是專門守那條縫。
//
// 它斷言四類事：
//   A 守恆    100 − 成本 − 費用 − 業外 = 稅前；稅前 × 稅後% × 歸母% = 主稿印的淨利率
//   B 比例綁定 CSS 的 fr 與 left:% 必須由主稿的數字算出來，不是另外編的
//   C 不截斷  價格標尺的 floor 必須是 0、ceil 必須蓋過最大值（dumbbell 誠實條款）
//   D 真的畫得出來 每個色塊與圓點在 1280x720 都要有非零且不小於下限的實際尺寸，
//                標籤字級不得低於 15px——「沒渲染」與「塌成 2px」會讓上面三類
//                斷言自動成立，所以必須從瀏覽器量。
//
// scope：本機 Chrome 版面 + 純算術。不驗研究假設對不對、不驗真投影機、不驗彩排。
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {checkReadingDiagrams} from './check-reading-diagrams.mjs';

const C = path.dirname(fileURLToPath(import.meta.url));
let deckPath = path.join(C, '分享教材/classroom.html');
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--deck' && argv[i + 1]) deckPath = path.resolve(argv[++i]);
  else throw Error('Usage: check-deck-diagram-scale.mjs [--deck /abs/path/classroom.html]');
}

const fail = [];
const bad = (id, msg) => fail.push(`${id}: ${msg}`);
const num = (s) => Number(String(s).replace(/[−–]/g, '-').replace(/[^0-9.\-]/g, ''));
const close = (a, b, tol) => Math.abs(a - b) <= tol;

// ---- 主稿：兩張圖的數字 -----------------------------------------------------
const master = JSON.parse(fs.readFileSync(path.join(C, '課堂主稿.json'), 'utf8'));
const pe = master.sections.find((s) => s.id === 'val-pe');
// R64：不再用 pe.slide[0] / pe.slide[2] 這種固定索引。
// 步驟頁一改順序，舊寫法就會去讀錯的一張、或讀到 undefined 然後在瀏覽器那段才炸。
// 改成按語義元素找：誰身上有那個 class，誰就是那一頁。
const peSlides = pe.slide.map((x) => String(x.html ?? x));
const slideWith = (cls) => peSlides.find((h) => h.includes(`class="${cls}"`) || h.includes(` ${cls}"`) || h.includes(`${cls} `));
const walkHTML = peSlides.join('\n');          // 兩段長條現在分屬不同頁，數字仍在同一節內
const rulerHTML = slideWith('price-ruler') ?? '';
if (!slideWith('walk-overview')) bad('P-src', 'val-pe 沒有任何一頁帶 walk-overview：第一段比例圖不在投影上');
if (!slideWith('walk-detail')) bad('P-src', 'val-pe 沒有任何一頁帶 walk-detail：放大後的拆解圖不在投影上');
if (!rulerHTML) bad('P-src', 'val-pe 沒有任何一頁帶 price-ruler：價格標尺不在投影上');

// R64 圖解清單：這一節是「六步算出一個價格」，每一步該有什麼圖是語義決定的，
// 不是頁碼決定的。少一張就 FAIL——這支 gate 的存在意義是擋「成品缺圖」，
// 不是擋「gate 自己讀不到」。標題用關鍵詞比對，頁序可以重排。
const FIGURE_MANIFEST = [
  {key: '第一步', need: 'walk-overview', why: '100 比 5.50 的懸殊只有畫出來才看得到'},
  {key: '第二步', need: 'walk-detail', why: '換尺拆解，沒有圖就會拿 1.90 去跟 100 比'},
  {key: '第二步', need: 'walk-wedge', why: '放大這件事要畫出來，否則換尺是偷偷換的'},
  {key: '第三步', need: 'walk-ratio', why: '兩次比例相乘要用算式列，不能混進長條'},
  {key: '第四步', need: 'flow', why: '比例放回營收是一串運算，要有流程軌'},
  {key: '第五步', need: 'quarter-sum', why: '一季接四季是三段相加，串成一條 flow 會被唸成相乘'},
  {key: '第六步', need: 'price-ruler', why: '四個價格要放在同一把尺上才比得出來'},
];
// class 要用字界比對，不能用 includes：校準時把 flow 改名成 flowX，
// includes('flow') 仍然為真，那一支 mutant 就這樣活了下來。
const hasClass = (html, cls) => {
  const re = new RegExp(`class="[^"]*(?:^|\\s|")${cls}(?:\\s|"|$)[^"]*"`);
  return [...String(html).matchAll(/class="([^"]*)"/g)].some((m) => m[1].split(/\s+/).includes(cls)) || re.test(html);
};
for (const f of FIGURE_MANIFEST) {
  const slide = peSlides.find((h) => h.includes(f.key));
  if (!slide) { bad('F0', `找不到標題含「${f.key}」的投影；圖解清單對不上這一節的結構`); continue; }
  if (!hasClass(slide, f.need)) bad('F1', `「${f.key}」那一頁沒有 ${f.need}：${f.why}`);
}

const segsOf = (html, barClass) => {
  const bar = new RegExp(`<div class="walk-bar ${barClass}">([\\s\\S]*?)</div>`).exec(html);
  if (!bar) return null;
  return [...bar[1].matchAll(/<span class="seg ([a-z-]+)">[\s\S]*?<span class="seg-name">([^<]*)<\/span><span class="seg-num">([^<]*)<\/span>/g)]
    .map((m) => ({cls: m[1], name: m[2], raw: m[3], value: num(m[3])}));
};
const overview = segsOf(walkHTML, 'walk-overview');
const detail = segsOf(walkHTML, 'walk-detail');
if (!overview || overview.length !== 2) bad('P24-parse', `walk-overview 應該有兩段，讀到 ${overview ? overview.length : 'null'}`);
if (!detail || detail.length !== 3) bad('P24-parse', `walk-detail 應該有三段，讀到 ${detail ? detail.length : 'null'}`);

// ---- A 守恆 -----------------------------------------------------------------
let REVENUE = null, cost = null, rest = null, pretax = null;
if (overview && detail && overview.length === 2 && detail.length === 3) {
  const rev = /每 ([\d.]+) 元營收/.exec(walkHTML);
  if (!rev) bad('P24-parse', '讀不到「每 X 元營收」的起始總額');
  else REVENUE = Number(rev[1]);
  cost = Math.abs(overview[0].value);
  rest = Math.abs(overview[1].value);
  const [opex, nonop, pre] = detail.map((d) => Math.abs(d.value));
  pretax = pre;
  if (REVENUE !== null && !close(REVENUE - cost, rest, 1e-9))
    bad('A1', `${REVENUE} − ${cost} = ${REVENUE - cost}，但第一條寫「剩下 ${rest}」`);
  if (!close(opex + nonop + pre, rest, 1e-9))
    bad('A2', `第二條 ${opex} + ${nonop} + ${pre} = ${opex + nonop + pre}，不等於它宣稱攤開的 ${rest}`);
  if (REVENUE !== null && !close(REVENUE - cost - opex - nonop, pre, 1e-9))
    bad('A3', `走一遍不守恆：${REVENUE} − ${cost} − ${opex} − ${nonop} = ${REVENUE - cost - opex - nonop}，印的稅前是 ${pre}`);

  // 稅前 → 稅後 → 歸母：兩次比例，期望值由主稿自己的兩個百分比推導。
  const ratios = [...walkHTML.matchAll(/<span class="ratio-op">× [^<]*?([\d.]+)%<\/span>≈ ([\d.]+)</g)]
    .map((m) => ({pct: Number(m[1]) / 100, shown: Number(m[2])}));
  if (ratios.length !== 2) bad('A4', `第三段應該是兩次比例，讀到 ${ratios.length} 次`);
  else {
    let running = pre;
    ratios.forEach((r, i) => {
      running *= r.pct;
      if (!close(running, r.shown, 0.005))
        bad('A5', `第 ${i + 1} 次比例：${(running / r.pct).toFixed(6)} × ${r.pct} = ${running.toFixed(6)}，印的是 ${r.shown}`);
      running = r.shown; // 下一列從紙上那個數字接著算，讀者看到的就是這樣
    });
    const exact = pre * ratios[0].pct * ratios[1].pct;
    const stated = /未四捨五入的([\d.]+)%/.exec(walkHTML);
    if (!stated) bad('A6', '讀不到 profit-context 裡「未四捨五入的 X%」');
    else if (!close(exact, Number(stated[1]), 1e-6))
      bad('A6', `${pre} × ${ratios[0].pct} × ${ratios[1].pct} = ${exact}，但下面寫未四捨五入的 ${stated[1]}%`);
  }

  const zoom = /放大約(\d+)倍/.exec(walkHTML);
  if (!zoom) bad('A7', '第二條沒有宣告放大倍率，換尺就變成偷偷換');
  else if (Math.round(REVENUE / rest) !== Number(zoom[1]))
    bad('A7', `宣告放大 ${zoom[1]} 倍，實際 ${REVENUE}/${rest} = ${(REVENUE / rest).toFixed(2)} 倍`);
}

// ---- B 比例綁定：CSS 的 fr / left% 必須由主稿算出來 --------------------------
const css = fs.readFileSync(path.join(C, 'deck-selection-layout.mjs'), 'utf8');
const frOf = (sel) => {
  const m = new RegExp(`body\\.deck \\.${sel}\\{grid-template-columns:([^}]+)\\}`).exec(css);
  if (!m) return null;
  const parts = m[1].trim().split(/\s+/);
  if (!parts.every((p) => /^[\d.]+fr$/.test(p))) return null;
  return parts.map(parseFloat);
};
const frOverview = frOf('walk-overview');
const frDetail = frOf('walk-detail');
if (!frOverview) bad('B0', '.walk-overview 的 grid-template-columns 不是純 fr，比例不再由資料決定');
if (!frDetail) bad('B0', '.walk-detail 的 grid-template-columns 不是純 fr');
if (frOverview && overview && overview.length === 2)
  overview.forEach((s, i) => {
    if (!close(frOverview[i], Math.abs(s.value), 1e-9))
      bad('B1', `第一條第 ${i + 1} 段：CSS 是 ${frOverview[i]}fr，主稿是 ${s.raw}`);
  });
if (frDetail && detail && detail.length === 3)
  detail.forEach((s, i) => {
    if (!close(frDetail[i], Math.abs(s.value), 1e-9))
      bad('B2', `第二條第 ${i + 1} 段：CSS 是 ${frDetail[i]}fr，主稿是 ${s.raw}`);
  });
const wedge = /\.walk-wedge\{[^}]*clip-path:polygon\(([\d.]+)% 0/.exec(css);
if (!wedge) bad('B3', '讀不到 .walk-wedge 的 clip-path 起點');
else if (frOverview && !close(Number(wedge[1]), (frOverview[0] / (frOverview[0] + frOverview[1])) * 100, 0.01))
  bad('B3', `楔形上緣從 ${wedge[1]}% 起，第一條的分界在 ${(frOverview[0] / (frOverview[0] + frOverview[1]) * 100).toFixed(3)}%`);

// ---- 價格標尺 ---------------------------------------------------------------
const marks = [...rulerHTML.matchAll(/<span class="ruler-mark (mark-[a-z]+)"><span class="mark-dot"><\/span><span class="mark-label"><span class="mark-num">([^<]*)<\/span><span class="mark-why">([^<]*)<\/span>/g)]
  .map((m) => ({cls: m[1], raw: m[2], value: num(m[2]), why: m[3]}));
if (marks.length < 3) bad('P26-parse', `價格標尺應該有三個以上的點，讀到 ${marks.length}`);
const tickMin = /class="ruler-tick tick-min">([^<]*)</.exec(rulerHTML);
const tickMax = /class="ruler-tick tick-max">([^<]*)</.exec(rulerHTML);
if (!tickMin || !tickMax) bad('P26-parse', '標尺沒有印出兩端的刻度，讀者無從判斷有沒有截斷');
const floor = tickMin ? num(tickMin[1]) : NaN;
const ceil = tickMax ? num(tickMax[1]) : NaN;
const hi = Math.max(...marks.map((m) => m.value));
// C 不截斷：四個值皆 > 0，所以 floor 必須錨在 0，ceil 必須蓋過最大值。
if (floor !== 0) bad('C1', `標尺左端是 ${floor}，值都大於 0 時 floor 必須是 0，否則每一段距離都被放大`);
if (!(ceil >= hi)) bad('C2', `標尺右端 ${ceil} 沒有蓋過最大值 ${hi}`);
if (ceil > hi * 1.5) bad('C3', `標尺右端 ${ceil} 是最大值 ${hi} 的 ${(ceil / hi).toFixed(2)} 倍，四個點會擠成一團`);
// B4 位置綁定
const leftOf = (cls) => {
  const m = new RegExp(`body\\.deck \\.${cls}\\{left:([\\d.]+)%\\}`).exec(css);
  return m ? Number(m[1]) : null;
};
for (const m of marks) {
  const l = leftOf(m.cls);
  if (l === null) { bad('B4', `.${m.cls} 在 CSS 裡沒有 left:%`); continue; }
  const want = ((m.value - floor) / (ceil - floor)) * 100;
  if (!close(l, want, 0.01)) bad('B4', `.${m.cls}（${m.raw}）CSS 放在 ${l}%，照 ${floor}–${ceil} 這把尺應該在 ${want.toFixed(3)}%`);
}
// B5 每個假設點的算式要自己成立
for (const m of marks) {
  const calc = /([\d.]+)元EPS × ([\d.]+)倍/.exec(m.why);
  if (!calc) continue;
  const want = Number(calc[1]) * Number(calc[2]);
  if (!close(want, m.value, 0.16))
    bad('B5', `${m.raw} 標「${m.why}」，但 ${calc[1]} × ${calc[2]} = ${want.toFixed(2)}`);
}

// ---- Q 四季加總：三段相加、除股數、運算符都要自己成立 ----------------------
// R64e：舊版第五步是一條 .flow，這支 gate 只確認「那一頁有 flow」。於是把 ＋ 寫成 →、
// 少畫一段、或把合計從 659.83 改成 600，class 全都還在，gate 照樣全綠——獨立複核是用
// 眼睛在截圖上抓到 H1 只有 327.68 卻接著寫 ＝659.83 的。圖義必須自己對帳，不能只驗存在。
const qsHTML = slideWith('quarter-sum') ?? '';
let quarterSum = null;
if (!qsHTML) bad('P-src', 'val-pe 沒有任何一頁帶 quarter-sum：四季加總圖不在投影上');
else {
  const blockOf = (cls) => {
    const m = new RegExp(`<div class="${cls}">([\\s\\S]*?)</div>`).exec(qsHTML);
    return m ? m[1] : null;
  };
  const termsHTML = blockOf('qs-terms');
  const totalHTML = blockOf('qs-total');
  if (!termsHTML || !totalHTML) bad('Q0', '讀不到 .qs-terms / .qs-total：加總圖沒有分「先估三段」與「三段加總」兩層');
  else {
    const numsIn = (h) => [...h.matchAll(/<span class="qs-num">([^<]*)<\/span>/g)].map((m) => num(m[1]));
    const opsIn = (h) => [...h.matchAll(/<span class="qs-op">([^<]*)<\/span>/g)].map((m) => m[1].trim());
    const termCount = (h) => (h.match(/class="qs-term(?:[ "])/g) || []).length;
    const parts = numsIn(termsHTML);
    const termOps = opsIn(termsHTML);
    const totalOps = opsIn(totalHTML);
    const pick1 = (cls) => {
      const m = new RegExp(`<span class="qs-term [^"]*${cls}"[\\s\\S]*?<span class="qs-num">([^<]*)</span>`).exec(totalHTML)
        || new RegExp(`<span class="qs-term ${cls}">[\\s\\S]*?<span class="qs-num">([^<]*)</span>`).exec(totalHTML);
      return m ? num(m[1]) : null;
    };
    const sum = pick1('qs-sum'), shares = pick1('qs-shares'), eps = pick1('qs-eps');
    if (termCount(termsHTML) !== parts.length)
      bad('Q1', `上層有 ${termCount(termsHTML)} 個 .qs-term 卻只讀到 ${parts.length} 個 .qs-num，有一段沒印數字`);
    if (parts.length < 3)
      bad('Q1', `四季要由三段接起來，上層只讀到 ${parts.length} 段`);
    if (termOps.length !== Math.max(parts.length - 1, 0))
      bad('Q2', `${parts.length} 段之間應該有 ${parts.length - 1} 個運算符，讀到 ${termOps.length} 個`);
    const notPlus = termOps.filter((o) => o !== '＋');
    if (notPlus.length)
      bad('Q2', `三段之間的運算符必須是「＋」，讀到「${notPlus.join('」「')}」——箭頭會讓讀者唸成一路相承或相乘`);
    if (sum === null || shares === null || eps === null)
      bad('Q3', `下層讀不到合計/股數/每股（sum=${sum} shares=${shares} eps=${eps}）`);
    else {
      const added = parts.reduce((a, b) => a + b, 0);
      if (!close(added, sum, 0.01))
        bad('Q3', `三段相加 ${parts.join(' ＋ ')} = ${added.toFixed(2)}，但下層印的合計是 ${sum}`);
      if (!close(sum / shares, eps, 0.01))
        bad('Q4', `${sum} ÷ ${shares} = ${(sum / shares).toFixed(4)}，但印出來的每股是 ${eps}`);
      if (!totalOps.includes('÷')) bad('Q5', '下層沒有「÷」：合計到每股這一步被省掉了');
      if (!totalOps.some((o) => o === '≈' || o === '＝')) bad('Q5', '下層沒有等號或約等號，除完之後接不到每股');
      if (totalOps.includes('÷') && !totalOps.includes('≈'))
        bad('Q5', '合計是捨入值，除完只能寫「≈」不能寫「＝」');
      quarterSum = {parts, sum, shares, eps, added: Number(added.toFixed(4))};
    }
    // 成長假設要跟印出來的三段對得上，否則「再多 8%」只是旁邊一句沒人查的字
    const growth = /再多\s*([\d.]+)%/.exec(termsHTML);
    const discount = /×\s*2\s*再打\s*([\d.]+)\s*折/.exec(termsHTML);
    if (parts.length >= 3) {
      if (!growth) bad('Q6', '第二段沒有寫成長假設，讀者無從查 172.46 怎麼來的');
      else if (!close(parts[0] * (1 + Number(growth[1]) / 100), parts[1], 0.02))
        bad('Q6', `${parts[0]} × (1+${growth[1]}%) = ${(parts[0] * (1 + Number(growth[1]) / 100)).toFixed(4)}，印的第二段是 ${parts[1]}`);
      if (!discount) bad('Q6', '第三段沒有寫折數假設');
      else if (!close(parts[1] * 2 * (Number(discount[1]) / 100), parts[2], 0.02))
        bad('Q6', `${parts[1]} × 2 × ${discount[1]}折 = ${(parts[1] * 2 * Number(discount[1]) / 100).toFixed(4)}，印的第三段是 ${parts[2]}`);
    }
  }
}

// ---- D 真的畫得出來 ---------------------------------------------------------
// 高度要有絕對下限，不能只寫 > 0：seg-fill 有 1px 邊框，height:0 的塌陷仍然量到
// 2px，而 2px 的長條看起來跟沒有一樣。校準時 M5 原本就是這樣存活下來的。
const MIN_SEG_H_PX = 16;    // 實測 25–48px
const MIN_WEDGE_H_PX = 8;
const MIN_SEG_PX = 24;      // 最窄的塊（0.45/5.50）在 1024 寬量到 78px；24 是塌掉才會破的地板
const MIN_DOT_PX = 10;
const FONT_FLOOR = 15;
if (!fs.existsSync(deckPath)) bad('D0', `讀不到投影產物 ${deckPath}`);
else {
  const html = fs.readFileSync(deckPath, 'utf8');
  // R64：不能用 html.includes('profit-walk') 判斷。那個字串在 deck 的 CSS 裡本來就有
  // （body.deck .profit-walk{...}），所以「一張圖都沒有」的產物也照樣通過 D0，
  // 然後 pick() 回 −1、slides[-1] 是 undefined，在 page.evaluate 裡才炸成堆疊。
  // 這正是「偵測視窗把定義它的東西也算成證據」那一類。改成數真正的元素。
  const elCount = (cls) => (html.match(new RegExp(`class="[^"]*\\b${cls}\\b[^"]*"`, 'g')) || []).length;
  const missing = ['walk-overview', 'walk-detail', 'walk-wedge', 'quarter-sum', 'price-ruler'].filter((c) => elCount(c) === 0);
  if (missing.length)
    bad('D0', `${deckPath} 裡沒有這些圖的元素：${missing.join('、')}（CSS 有同名規則不算數）。產物還沒重建，或成品真的缺圖`);
  else {
    const {chromium} = await import('playwright');
    const {pathToFileURL} = await import('node:url');
    const browser = await chromium.launch({headless: true, executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
    for (const [w, h] of [[1280, 720], [1920, 1080]]) {
      const ctx = await browser.newContext({viewport: {width: w, height: h}, offline: true});
      const page = await ctx.newPage();
      await page.goto(pathToFileURL(deckPath).href);
      const m = await page.evaluate(() => {
        const slides = [...document.querySelectorAll('[data-slide]')];
        // R64：pick 找不到要回報，不能回 −1 讓 slides[-1] 變 undefined。
        // 舊版就是這樣把「成品缺圖」變成一個看起來像工具壞掉的堆疊。
        const pick = (sel) => {
          const i = slides.findIndex((s) => s.querySelector(sel));
          if (i < 0) throw new Error(`投影裡找不到任何一頁帶 ${sel}；這是成品缺圖，不是量測失敗`);
          return i;
        };
        const read = (i, sels) => {
          slides.forEach((s, j) => { s.hidden = j !== i; s.inert = j !== i; });
          window.scrollTo(0, 0);
          const out = {};
          for (const sel of sels) out[sel] = [...slides[i].querySelectorAll(sel)].map((e) => {
            const r = e.getBoundingClientRect();
            return {w: r.width, h: r.height, l: r.left, cls: e.className, font: parseFloat(getComputedStyle(e).fontSize)};
          });
          out.slideWidth = slides[i].querySelector('.slide-copy').getBoundingClientRect().width;
          out.trackLeft = (slides[i].querySelector('.ruler-track') || {getBoundingClientRect: () => ({left: 0, width: 0})}).getBoundingClientRect().left;
          out.trackWidth = (slides[i].querySelector('.ruler-track') || {getBoundingClientRect: () => ({width: 0})}).getBoundingClientRect().width;
          return out;
        };
        // R64：兩段長條現在分屬不同投影頁（第一步／第二步），各自量各自的那一頁，
        // 再照「先 overview 後 detail」的順序併回同一個陣列，讓下游的 fr 比對不必改。
        const ov = read(pick('.walk-overview'), ['.seg-fill', '.seg-key']);
        const de = read(pick('.walk-detail'), ['.seg-fill', '.seg-key', '.walk-wedge']);
        return {
          walk: {
            '.seg-fill': [...ov['.seg-fill'], ...de['.seg-fill']],
            '.seg-key': [...ov['.seg-key'], ...de['.seg-key']],
            '.walk-wedge': de['.walk-wedge'],
          },
          ruler: read(pick('.price-ruler'), ['.mark-dot', '.mark-label', '.mark-why']),
          qs: read(pick('.quarter-sum'), ['.qs-num', '.qs-op', '.qs-term']),
        };
      });
      const tag = `${w}x${h}`;
      m.walk['.seg-fill'].forEach((s, i) => {
        if (s.w <= 0 || s.h <= 0) bad('D1', `${tag} 第24頁第 ${i + 1} 塊沒有實際尺寸（${s.w}x${s.h}），幾何斷言不算數`);
        else if (s.w < MIN_SEG_PX) bad('D1', `${tag} 第24頁第 ${i + 1} 塊只有 ${s.w.toFixed(1)}px 寬，小於 ${MIN_SEG_PX}px，投影上讀不出來`);
        else if (s.h < MIN_SEG_H_PX) bad('D1', `${tag} 第24頁第 ${i + 1} 塊只有 ${s.h.toFixed(1)}px 高，小於 ${MIN_SEG_H_PX}px（塌成只剩邊框也會量到 2px）`);
      });
      if (frOverview && frDetail) {
        const want = [...frOverview, ...frDetail];
        const got = m.walk['.seg-fill'].map((s) => s.w);
        const sums = [frOverview[0] + frOverview[1], frDetail[0] + frDetail[1] + frDetail[2]];
        const totals = [got.slice(0, 2).reduce((a, b) => a + b, 0), got.slice(2).reduce((a, b) => a + b, 0)];
        got.forEach((px, i) => {
          const g = i < 2 ? 0 : 1;
          const ratio = px / totals[g];
          const wantRatio = want[i] / sums[g];
          if (!close(ratio, wantRatio, 0.01))
            bad('D2', `${tag} 第24頁第 ${i + 1} 塊畫出來佔 ${(ratio * 100).toFixed(2)}%，宣告是 ${(wantRatio * 100).toFixed(2)}%`);
        });
      }
      if (!m.walk['.walk-wedge'].length || m.walk['.walk-wedge'][0].h < MIN_WEDGE_H_PX)
        bad('D3', `${tag} 換尺的楔形沒有畫出來，放大這件事就只剩文字`);
      m.walk['.seg-key'].forEach((s, i) => {
        if (s.font < FONT_FLOOR) bad('D4', `${tag} 第24頁第 ${i + 1} 個標籤只有 ${s.font}px，低於 ${FONT_FLOOR}px`);
      });
      // 加總圖：數字與加號都要真的畫出來。加號塌成 0 寬時，圖上就只剩三個並排的數字，
      // 讀者一樣看不出那是相加——這正是這一輪要修掉的那個誤讀。
      m.qs['.qs-num'].forEach((n, i) => {
        if (n.w <= 0 || n.h <= 0) bad('D8', `${tag} 第五步第 ${i + 1} 個數字沒有實際尺寸（${n.w}x${n.h}）`);
        else if (n.font < FONT_FLOOR) bad('D8', `${tag} 第五步第 ${i + 1} 個數字只有 ${n.font}px，低於 ${FONT_FLOOR}px`);
      });
      if (m.qs['.qs-op'].length < 4) bad('D8', `${tag} 第五步只畫出 ${m.qs['.qs-op'].length} 個運算符，加總與除法至少要 4 個`);
      m.qs['.qs-op'].forEach((o, i) => {
        if (o.w <= 0 || o.h <= 0) bad('D8', `${tag} 第五步第 ${i + 1} 個運算符沒有畫出來，相加就變成三個並排的數字`);
      });
      if (quarterSum && m.qs['.qs-term'].length !== quarterSum.parts.length + 3)
        bad('D8', `${tag} 第五步畫出 ${m.qs['.qs-term'].length} 個格子，主稿宣告 ${quarterSum.parts.length + 3} 個`);
      m.ruler['.mark-dot'].forEach((d, i) => {
        if (d.w < MIN_DOT_PX) bad('D5', `${tag} 第26頁第 ${i + 1} 個點只有 ${d.w.toFixed(1)}px`);
      });
      m.ruler['.mark-why'].forEach((s, i) => {
        if (s.font < FONT_FLOOR) bad('D4', `${tag} 第26頁第 ${i + 1} 個註記只有 ${s.font}px，低於 ${FONT_FLOOR}px`);
      });
      // 點畫在哪裡，要跟 CSS 宣告的 left% 對得起來
      marks.forEach((mk, i) => {
        const l = leftOf(mk.cls);
        const dot = m.ruler['.mark-dot'][i];
        if (l === null || !dot || !m.ruler.trackWidth) return;
        const wantX = m.ruler.trackLeft + m.ruler.trackWidth * (l / 100);
        const gotX = dot.l + dot.w / 2;
        if (Math.abs(gotX - wantX) > 2)
          bad('D6', `${tag} ${mk.raw} 的點畫在 x=${gotX.toFixed(1)}，照 left:${l}% 應該在 ${wantX.toFixed(1)}`);
      });
      await ctx.close();
    }
    try { await checkReadingDiagrams(browser,[path.join(C,'奎叔完整備課-2026-09-15.html'),path.join(C,'分享教材/after-class.html')]); } catch(error) { bad('D7',error.message); }
    await browser.close();
  }
}

if (fail.length) {
  console.error('check-deck-diagram-scale FAIL (deck=' + deckPath + ')\n  - ' + fail.join('\n  - '));
  process.exit(1);
}
console.log(JSON.stringify({
  result: 'PASS',
  deck: deckPath,
  master_sha_note: '數字 authority = 課堂主稿.json；長度 authority = deck-selection-layout.mjs；本 gate 只負責兩者相等',
  walk: {revenue: REVENUE, cost, rest, pretax, fr_overview: frOverview, fr_detail: frDetail},
  quarter: quarterSum,
  ruler: {floor, ceil, marks: marks.map((m) => ({cls: m.cls, value: m.value, left: leftOf(m.cls)}))},
  scope: '本機 Chrome 1280x720 / 1920x1080 版面 + 純算術；不驗研究假設、不驗真投影機、不驗彩排',
}, null, 1));
