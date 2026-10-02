// 從現行主稿與實際投影檔生成講師逐段執行表的 A4 列印版。
//
//   node docs/self-media/lecture/新手投資講座/build-runsheet-print.mjs
//   node docs/self-media/lecture/新手投資講座/build-runsheet-print.mjs --check
//
// 為什麼要有這一支：講師當天的降級路徑是紙。紙那一條必須**從現行主稿生成**，
// 不能手抄——手抄的那一刻起它就是第二份會各走各的副本。
//
// 這一版（R62）改掉了前一版的兩個真缺口：
//   (1) 前一版解析 full-90min-runbook 裡一張「11 列硬停點表」。那張表在 R61 改版後
//       已經不存在，generator 直接 throw，磁碟上的列印檔因此停在舊版還沒人發現。
//       現在改成讀 sections 的 title / stageHtml / slide，表格結構換了也不會整支死掉。
//   (2) 前一版把「R20 未發布」與「共 32 頁」寫死在輸出裡。頁數現在一律從實際的
//       分享教材/classroom.html 數出來；發布狀態不由這支宣稱。
//
// 頁碼怎麼來：主稿的 sections[].slide 決定每段幾張，實際標題以 classroom.html 的
// <h2> 為準（主稿有些投影沒有自帶 h2，標題是建置時生成的）。兩邊用「對齊偏移」互相
// 校準——偏移量不寫死，是算出來的；算不出來就 throw，不靜默輸出錯的頁碼。
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parse} from 'parse5';

const C = path.dirname(fileURLToPath(import.meta.url));
const DECK = path.join(C, '分享教材/classroom.html');
const OUT = path.join(C, '完整備課網站驗收/2026-09-20-逐段執行表-列印版.html');

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
const text = (html) => String(html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

// ── 投影檔：用 parse5 取每張 slide 的 <h2>（實際渲染出來的標題）──────────────
function deckTitles(file) {
  const doc = parse(fs.readFileSync(file, 'utf8'));
  const out = [];
  const cues = [];
  const cls = (n) => (n.attrs || []).find((a) => a.name === 'class')?.value || '';
  const inner = (n) => (n.childNodes || []).map((c) => (c.nodeName === '#text' ? c.value : inner(c))).join('');
  const walk = (n, insideSlide) => {
    // Phone specification cells are disconnected numbers without their model
    // labels; the surrounding slide paragraphs carry the useful spoken cue.
    if (/(?:^|\s)phone-spec(?:\s|$)/.test(cls(n))) return;
    const isSlide = n.tagName === 'section' && /\bslide\b/.test(cls(n));
    if (isSlide) { out.push(null); cues.push([]); }
    if (n.tagName === 'h2' && (insideSlide || isSlide) && out.length) {
      if (out[out.length - 1] === null) out[out.length - 1] = inner(n).replace(/\s+/g, ' ').trim();
    }
    if (insideSlide && n.tagName === 'p' && cues.length) {
      const value = inner(n).replace(/\s+/g, ' ').trim();
      if (value && !/^https?:/.test(value) && !/^(來源|資料來源)[：:]/.test(value)) cues[cues.length - 1].push(value);
    }
    for (const c of n.childNodes || []) walk(c, insideSlide || isSlide);
  };
  walk(doc, false);
  return {titles: out, cues};
}

// ── 主稿：每段幾張投影、各張自帶的 h2（可能沒有）、story-keys 提詞 ───────────
function masterSections(master) {
  return (master.sections || []).map((s) => {
    const slides = (s.slide || []).map((x) => {
      const html = typeof x === 'string' ? x : x.html || '';
      const h2 = /<h2[^>]*>([\s\S]*?)<\/h2>/.exec(html);
      const keys = [...html.matchAll(/<span>([\s\S]*?)<\/span>/g)]
        .map((m) => text(m[1]))
        .filter(Boolean);
      return {ownTitle: h2 ? text(h2[1]) : null, keys: /story-keys/.test(html) ? keys : []};
    });
    // The game review is a real projection page inserted by build-course-materials,
    // so it must occupy its own run-sheet row and page number.
    if (s.reviewSlide) {
      const html = s.reviewSlide.html || '';
      const h2 = /<h2[^>]*>([\s\S]*?)<\/h2>/.exec(html);
      const keys = [...html.matchAll(/<span>([\s\S]*?)<\/span>/g)]
        .map((m) => text(m[1]))
        .filter(Boolean);
      slides.push({ownTitle: h2 ? text(h2[1]) : null, keys: /story-keys/.test(html) ? keys : []});
    }
    const st = s.stageHtml || '';
    const h3 = /<h3[^>]*>([\s\S]*?)<\/h3>/.exec(st);
    let opener = h3 ? text(h3[1]) : '';
    if (!opener) opener = (text(st).split(/(?<=[。」])/)[0] || '').trim();
    opener = opener.replace(/^一句話：/, '');
    return {id: s.id, title: s.title, time: s.time || '', minutes: s.minutes, slides, opener};
  });
}

const master = JSON.parse(fs.readFileSync(path.join(C, '課堂主稿.json'), 'utf8'));
const deckData = deckTitles(DECK);
const deck = deckData.titles;
const secs = masterSections(master);
const totalSlides = secs.reduce((n, s) => n + s.slides.length, 0);
// These are built projection pages inserted after the sectors section. They
// belong to that section's run-sheet range; applying one global offset after
// them would shift every later section by two pages.
const rankingTitles = ['產業地圖後：優先研究名單', '20個方向：同一把尺的完整排行'];
const rankingDeckIndices = rankingTitles.map((title) => deck.indexOf(title));
if (rankingDeckIndices.some((i) => i < 0)) throw new Error(`投影缺少新增 ranking 頁：${rankingTitles.join('、')}`);
if (rankingDeckIndices[0] > rankingDeckIndices[1]) throw new Error('ranking 頁順序錯誤');
const rankingCount = rankingDeckIndices.length;
const sectorsEnd = secs.findIndex((s) => s.id === 'sectors') >= 0
  ? secs.slice(0, secs.findIndex((s) => s.id === 'sectors') + 1).reduce((n, s) => n + s.slides.length, 0)
  : null;

// ── 校準：偏移量用「主稿自帶標題」與 deck 對齊算出來，不寫死 ────────────────
const anchors = [];
{
  let i = 0;
  for (const s of secs) for (const sl of s.slides) { if (sl.ownTitle) anchors.push([i, sl.ownTitle]); i += 1; }
}
if (!anchors.length) throw new Error('主稿沒有任何自帶 <h2> 的投影，無法校準頁碼偏移');
// 取命中最多的偏移。不要求全中——有些投影的標題是建置時從別的來源生成的
// （例如遊戲那張來自 assets/pen-game-story.json），跟主稿 slide 裡的 h2 本來就會不同。
// 但命中率必須夠高：投影若是用另一份主稿建的，命中率會塌掉，這時就不該輸出。
let offset = null;
let best = {k: null, hit: -1};
for (let k = 0; k + totalSlides <= deck.length; k += 1) {
  const hit = anchors.filter(([i, t]) => deck[i + k + (sectorsEnd !== null && i >= sectorsEnd ? rankingCount : 0)] === t).length;
  if (hit > best.hit) best = {k, hit};
}
const rate = anchors.length ? best.hit / anchors.length : 0;
const MIN_RATE = 0.8;
const MIN_HIT = 5;
if (best.k === null || rate < MIN_RATE || best.hit < MIN_HIT) {
  const [i0, t0] = anchors[0];
  throw new Error(
    `投影標題對不上主稿，頁碼偏移不可信——投影或主稿其中一邊改了。` +
      `最佳偏移 ${best.k} 只命中 ${best.hit}/${anchors.length}（${(rate * 100).toFixed(0)}%，門檻 ${MIN_RATE * 100}% 且至少 ${MIN_HIT} 張）。` +
      `主稿第 ${i0 + 1} 張自帶標題「${t0}」，deck 前幾頁是：${deck.slice(0, 4).map((x) => `「${x}」`).join('、')}。` +
      `請先用現行主稿重建 classroom.html，再跑這支。`
  );
}
offset = best.k;
// 標題不一致的那幾張要列出來：紙上印的是 deck（實際會投出來的那個），
// 但講師要知道哪幾頁的主稿文字跟投影不同，免得對著主稿找不到。
const divergent = anchors
  .filter(([i, t]) => deck[i + offset + (sectorsEnd !== null && i >= sectorsEnd ? rankingCount : 0)] !== t)
  .map(([i, t]) => { const no = i + offset + (sectorsEnd !== null && i >= sectorsEnd ? rankingCount : 0) + 1; return {no, deck: deck[no - 1], master: t}; });
const tail = deck.length - offset - totalSlides - rankingCount;

// ── 組頁：頁碼與標題一律以 deck 為準 ──────────────────────────────────────
let cursor = offset;
const cards = secs.map((s) => {
  const from = cursor + 1;
  const pages = s.slides.map((sl, i) => {
    const keys = sl.keys.length ? sl.keys : deckData.cues[cursor + i].slice(0, 3);
    if (!keys.length) throw new Error(`第 ${cursor + i + 1} 頁沒有實際提詞，請補該頁內容`);
    return {no: cursor + i + 1, title: deck[cursor + i] || sl.ownTitle || '(投影無標題)', keys};
  });
  cursor += s.slides.length;
  if (s.id === 'sectors') {
    for (const deckIndex of rankingDeckIndices) {
      const keys = deckData.cues[deckIndex].slice(0, 3);
      if (!keys.length) throw new Error(`第 ${deckIndex + 1} 頁沒有實際提詞，請補 ranking 頁內容`);
      pages.push({no: deckIndex + 1, title: deck[deckIndex], keys});
    }
    cursor += rankingCount;
  }
  return {...s, from, to: cursor, pages};
});
const cover = deck.slice(0, offset).map((t, i) => ({no: i + 1, title: t}));
const trailing = deck.slice(offset + totalSlides).map((t, i) => ({no: offset + totalSlides + i + 1, title: t}));

const row = (p) =>
  `<tr><td class="pg">p${p.no}</td><td class="tt">${esc(p.title)}</td><td class="kk">${
    p.keys.length ? p.keys.map((k) => `<span>${esc(k)}</span>`).join('') : '<i>—</i>'
  }</td></tr>`;

const cardHtml = cards
  .map(
    (c) => `<article class="seg">
  <h2>${esc(c.title)} <span class="rng">p${c.from}${c.to > c.from ? `–p${c.to}` : ''}（${c.pages.length} 張）</span></h2>
  <p class="pace">參考節奏：${esc(c.time || '未定')}${c.minutes ? `，約 ${c.minutes} 分鐘` : ''}　<i>——這是參考，不是倒數；講開了就從備用頁補回來。</i></p>
  ${c.opener ? `<p class="first"><b>第一句：</b>${esc(c.opener)}</p>` : ''}
  <table><thead><tr><th>頁</th><th>投影標題</th><th>提詞／關鍵數字</th></tr></thead><tbody>
  ${c.pages.map(row).join('\n  ')}
  </tbody></table>
</article>`
  )
  .join('\n');

const html = `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8">
<title>2026-09-20 逐段執行表｜列印版</title>
<style>
 @page{size:A4;margin:11mm}
 body{font:11pt/1.5 "Noto Sans TC","PingFang TC","Heiti TC",sans-serif;color:#1a1713;background:#fff;margin:0}
 header{border-bottom:2px solid #7a2f22;padding-bottom:7px;margin-bottom:12px}
 h1{font-size:16pt;margin:0 0 3px}
 .meta{font-size:9pt;color:#5b524a;line-height:1.45}
 .seg{break-inside:avoid;page-break-inside:avoid;border:1px solid #cfc6b8;border-radius:4px;padding:9px 11px;margin:0 0 10px}
 .seg h2{font-size:12.5pt;margin:0 0 5px;color:#7a2f22;border-bottom:1px dashed #cfc6b8;padding-bottom:3px}
 .seg h2 .rng{float:right;font-size:9.5pt;color:#5b524a;font-weight:400}
 .pace{font-size:9pt;color:#5b524a;margin:0 0 5px}
 .pace i{color:#7a2f22;font-style:normal}
 .first{font-size:10.5pt;margin:0 0 7px;padding:5px 8px;background:#faf6ee;border-left:3px solid #7a2f22}
 table{width:100%;border-collapse:collapse;font-size:9.5pt}
 th{text-align:left;font-weight:600;color:#5b524a;border-bottom:1px solid #cfc6b8;padding:3px 6px 3px 0;font-size:8.5pt;letter-spacing:.04em}
 td{border-bottom:1px solid #ece5d8;padding:4px 6px 4px 0;vertical-align:top}
 td.pg{white-space:nowrap;color:#7a2f22;font-variant-numeric:tabular-nums;width:8%}
 td.tt{width:42%}
 td.kk span{display:inline-block;border:1px solid #cfc6b8;border-radius:2px;padding:0 5px;margin:0 4px 3px 0;font-size:9pt}
 td.kk i{color:#9a9186}
 .aux{font-size:9pt;color:#5b524a;border:1px dashed #cfc6b8;padding:6px 9px;margin:0 0 10px}
 footer{margin-top:10px;font-size:8.5pt;color:#5b524a;border-top:1px solid #cfc6b8;padding-top:5px;line-height:1.5}
</style></head><body>
<header>
 <h1>2026-09-20 逐段執行表（列印版）</h1>
 <div class="meta">由 <code>build-runsheet-print.mjs</code> 從 <code>課堂主稿.json</code> 與 <code>分享教材/classroom.html</code> 生成。<b>請勿手改這份檔</b>——改主稿、重建投影，再重新生成。<br>
 投影共 <b>${deck.length} 頁</b>（本檔的頁碼就是投影檔的頁序）；${cover.length ? `前 ${cover.length} 頁為${cover.map((c) => `「${esc(c.title)}」`).join('、')}` : '無前置頁'}${trailing.length ? `；另有 ${trailing.length} 頁收尾頁` : ''}。</div>
</header>
<div class="aux"><b>這張紙是什麼：</b>每一段的第一句、該段實際落在哪幾頁、每頁的提詞與關鍵數字。<b>不是逐字稿，也不是倒數表。</b>完整口條在私人備課頁；這裡只放上台時眼睛掃得到的東西。<br>
<b>時間欄一律是參考</b>：哪一段講開了就講，從備用頁補回來。<b>交接節點也是參考</b>——原訂 15:35 交給分桌老師，實際看現場與分桌老師當場協調，這張紙不設硬停點。</div>
${cardHtml}
${trailing.length ? `<article class="seg"><h2>收尾頁 <span class="rng">p${trailing[0].no}${trailing.length > 1 ? `–p${trailing[trailing.length - 1].no}` : ''}</span></h2><table><tbody>${trailing.map((p) => `<tr><td class="pg">p${p.no}</td><td>${esc(p.title)}</td></tr>`).join('')}</tbody></table></article>` : ''}
<footer>頁碼偏移由「主稿自帶標題 ↔ 投影標題」對齊算出（本次偏移 ${offset}，命中 ${best.hit}/${anchors.length}，尾端 ${tail} 頁），不是寫死的；命中率掉到門檻以下這支會直接失敗，不會輸出錯的頁碼。<br>
${divergent.length ? `<b>主稿與投影標題不同的頁（紙上印的是投影的版本）：</b>${divergent.map((d) => `p${d.no}　投影「${esc(d.deck)}」／主稿「${esc(d.master)}」`).join('；')}<br>` : ''}
本檔不宣稱任何發布狀態，也不從其他文件複製金融數字——提詞優先取自主稿該張投影的 <code>story-keys</code>；圖表頁等未設關鍵字的頁面，取該張實際投影內文。</footer>
</body></html>`;

const check = process.argv.includes('--check');
if (check) {
  const disk = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : null;
  if (disk !== html) {
    console.error(
      `列印版與現行主稿／投影不同步：跑 node ${path.basename(process.argv[1])} 重新生成` +
        `（磁碟 ${disk === null ? '不存在' : disk.length + ' chars'} vs 生成 ${html.length} chars）`
    );
    process.exit(1);
  }
} else {
  fs.writeFileSync(OUT, html);
}
console.log(
  JSON.stringify(
    {
      result: check ? 'IN_SYNC' : 'WRITTEN',
      file: path.relative(C, OUT),
      deckPages: deck.length,
      sections: cards.length,
      slidesMapped: totalSlides,
      pageOffset: offset,
      anchorHit: `${best.hit}/${anchors.length}`,
      divergentTitles: divergent.length,
      trailingPages: tail,
      bytes: Buffer.byteLength(html),
      claim: 'renders the current master + built deck as an A4 print run-sheet; asserts no publish state, copies no figures from other documents'
    },
    null,
    1
  )
);
