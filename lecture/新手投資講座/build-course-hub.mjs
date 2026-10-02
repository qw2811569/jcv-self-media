// Build the single VM entry point. Keep this separate from the generated
// classroom pages so a stale hand-maintained hub cannot silently ship.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';

const C = import.meta.dirname;
const out = path.join(C, '分享教材', 'course-hub.html');
const valuationSource = path.resolve(C, '../../podcast/估值三把尺/三把尺小教室_AI個股與CCL.html');
const valuationAsset = path.join(C, '分享教材', 'valuation-ai-ccl.html');
const afterClassAsset = path.join(C, '分享教材', 'after-class.html');
const artifact = 'https://claude.ai/code/artifact/145917dc-6c65-412d-a76b-b6b77d9a988a';
const publicBase = 'https://34-80-207-76.sslip.io/invest-class/';
const materialsManifest = JSON.parse(fs.readFileSync(path.join(C, 'current-materials-manifest.json'), 'utf8'));
// The hub is a local generated asset.  It must advertise the local content
// round while publish_drift is open; otherwise a rebuilt local page can still
// claim that it is the older published round.
const release = materialsManifest.local_content_release || materialsManifest.version;
const updated = materialsManifest.updated;
const classroomHTML = fs.readFileSync(path.join(C, '分享教材/classroom.html'), 'utf8');
const slideCount = (classroomHTML.match(/<section class="slide(?: [^"]*)?" data-slide/g) || []).length;
assert.ok(slideCount > 0, 'course hub requires a built classroom with slides');
const localLinks = [
  'classroom.html', 'after-class.html', 'pen-market-game.html',
  'market-observer.html', 'arrival.html', 'valuation-ai-ccl.html', 'pen-game-control.html'
];
assert.ok(fs.existsSync(valuationSource), `podcast valuation lesson missing: ${valuationSource}`);
assert.ok(fs.existsSync(afterClassAsset), `course after-class page missing: ${afterClassAsset}`);
if (process.argv.includes('--write')) fs.copyFileSync(valuationSource, valuationAsset);
for (const href of localLinks) {
  assert.ok(fs.existsSync(path.resolve(path.dirname(out), href)), `course hub local link missing: ${href}`);
}
// The service pages are published by the VM as canonical routes.  They are
// not copied into 分享教材/, so a relative link to the local lecture source
// would pass the local build but 404 from the public VM release.
const publicLinks = {
  course: `${publicBase}course/`,
  signup: `${publicBase}signup/`,
  host: `${publicBase}host/`,
  dashboard: `${publicBase}dashboard/`,
  pdf: `${publicBase}materials/招生簡章-2026-09-20.pdf`
};

const esc = s => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const card = ({href, tag, title, desc, kind=''}) => `<article class="card ${kind}"><a href="${esc(href)}"><div class="tag">${esc(tag)}</div><h2>${esc(title)}</h2><div class="desc">${esc(desc)}</div></a></article>`;

const html = `<!doctype html>
<html lang="zh-Hant">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>9/20 台股波段實戰分享會｜課程入口</title>
<style>
:root{--paper:#f5f0e6;--ink:#24231f;--muted:#6f6a60;--red:#b64b35;--line:#d8cdbb;--card:#fffdf7;--blue:#285f77}
*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font-family:-apple-system,BlinkMacSystemFont,"Noto Sans TC","PingFang TC",sans-serif;line-height:1.7}
main{max-width:980px;margin:0 auto;padding:clamp(24px,5vw,64px) clamp(18px,4vw,42px) 70px}.eyebrow{font-size:.78rem;letter-spacing:.16em;color:var(--red);font-weight:700}.rule{height:3px;width:54px;background:var(--red);margin:16px 0 22px}h1{font-size:clamp(2rem,5vw,3.6rem);line-height:1.15;letter-spacing:.02em;margin:0 0 12px}h2{font-size:1.25rem;margin:0 0 10px}p{margin:7px 0}.lead{font-size:1.05rem;max-width:720px}.meta{display:flex;flex-wrap:wrap;gap:8px;margin:24px 0 32px}.pill{border:1px solid var(--line);background:#fbf7ed;padding:6px 12px;border-radius:999px;font-size:.9rem}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:14px;margin-top:18px}.card{background:var(--card);border:1px solid var(--line);padding:20px 20px 18px;min-height:158px;box-shadow:0 2px 0 rgba(53,39,24,.04)}.card.primary{border-top:5px solid var(--red)}.card.public{border-top:5px solid var(--blue)}.card.private{border-top:5px solid #8b7654;background:#fbf5e9}.card a{color:inherit;text-decoration:none;display:block;height:100%}.card a:hover h2{text-decoration:underline;text-decoration-thickness:2px;text-underline-offset:4px}.tag{font-size:.75rem;letter-spacing:.1em;color:var(--muted);font-weight:700}.desc{color:#57534b;font-size:.92rem;line-height:1.55;margin-top:8px}.small{font-size:.84rem;color:var(--muted)}footer{border-top:1px solid var(--line);margin-top:40px;padding-top:18px;color:var(--muted);font-size:.85rem}footer a{color:var(--blue)}
@media(max-width:560px){main{padding-top:32px}.card{min-height:0}.meta{margin-bottom:24px}}
</style>
</head>
<body>
<main>
  <div class="eyebrow">2026.09.20 SUN · 14:00–16:30</div><div class="rule"></div>
  <h1>台股下半年波段實戰分享會<br>課程入口</h1>
  <p class="lead">這一頁是當天所有課程網址的總入口。上半場先用遊戲建立共同語言，再進入 AI 與生活、產業分工、籌碼和估值；下半場由分桌老師帶大家用持倉看板實作。</p>
  <div class="meta"><span class="pill">駁二２號共創基地 D 教室</span><span class="pill">上半場 95 分鐘（含兩次休息）</span><span class="pill">下半場 55 分鐘</span><span class="pill">課後分享連結免帳密</span><span class="pill">當天教材 ${release}；課後研究另更新</span></div>
  <h2>當天先開</h2><section class="grid">
    ${card({href:'classroom.html',tag:'01 · 現場投影',title:'當天簡報',desc:slideCount+'頁投影版：兩頁規則遊戲、AI 與生活、產業選股、四因子8事件真實K線、本人交易與估值互動。',kind:'primary'})}
    ${card({href:artifact,tag:'02 · 講師專用',title:'奎叔完整講稿',desc:'Claude 原生私人備課網站，含逐段口條、場控、追問、估值示範與遊戲備忘。需講師 Claude 帳號權限，請勿轉傳。',kind:'private'})}
    ${card({href:'after-class.html',tag:'03 · 課後分享 · 免帳密',title:'學員課後分享包',desc:'產業分工、20 個方向評分、關鍵個股推理、估值試算、問答與延伸資料，開啟即可閱讀。',kind:'primary'})}
  </section>
  <h2 style="margin-top:34px">互動與研究工具</h2><section class="grid">
    ${card({href:'pen-game-control.html',tag:'老師平板 · 五輪同步',title:'股市小劇場控制台',desc:'選消息、公布價格，五輪後揭曉選過與沒選的新聞。用老師平板開啟即可操作。',kind:'private'})}
    ${card({href:'after-class.html#friday-reprice',tag:'週五收盤重估 · 2026-09-18',title:'33檔候選，價格空間還剩多少？',desc:'20檔價格試算、13檔待補模型；同窗基準、條件試算與外部目標分開比較。',kind:'public'})}
    ${card({href:'pen-market-game.html',tag:'04 · 開場互動',title:'一支筆市場遊戲',desc:'學員都是股民，兩位老师演主力與消息發布者；奎叔主持，小幫手切畫面。兩頁規則，不分組、不計點，邊吐槽邊觀察。',kind:'public'})}
    ${card({href:'market-observer.html',tag:'05 · 課後工具 · 免帳密',title:'全市場觀察器',desc:'20 個方向的轉、缺、漲、財與估值觀察；開啟即可查閱。',kind:'public'})}
    ${card({href:'arrival.html',tag:'06 · 報到前',title:'場地與交通',desc:'地址、輕軌／捷運走法、Google 地圖與抵達後找 D 教室的說明。',kind:'public'})}
    ${card({href:'valuation-ai-ccl.html',tag:'07 · 課後小教室 · 免帳密',title:'三把尺小教室：AI 個股與 CCL',desc:'用早餐店與互動試算，把 PB、PE、PS 接到奇鋐、華邦電與 CCL 個股；開啟即可閱讀，教材數字標明資料日期。',kind:'public'})}
    ${card({href:'after-class.html#ai',tag:'10 · 生活中的硬體需求',title:'從初代 iPhone 到 AI 手機',desc:'比較三代手機的記憶體與電池，接回煤炭與效率的歷史：更省，為什麼總需求仍可能增加？',kind:'public'})}
    ${card({href:'after-class.html#factor-history',tag:'09 · 本次新增',title:'四因子：上半年8則新聞實證',desc:'新聞日期、三個月期末、期間最高最低與真實走勢；附完整價格表及原始來源。',kind:'public'})}
    ${card({href:'market-observer.html',tag:'08 · 全市場產業地圖',title:'20 個方向與評分',desc:'課後更新版：先看 9/20 課堂與新評分的差異，再看各方向的分數、證據與缺口。',kind:'public'})}
  </section>
  <h2 style="margin-top:34px">課程與服務頁</h2><section class="grid">
    ${card({href:publicLinks.course,tag:'課程說明',title:'課程內容',desc:'完整課綱、學習目標與 150 分鐘流程。'})}
    ${card({href:publicLinks.signup,tag:'報名資訊',title:'活動報名',desc:'活動資訊與報名入口。'})}
    ${card({href:publicLinks.host,tag:'講師介紹',title:'講師與分桌老師',desc:'認識當天的教學分工。'})}
    ${card({href:publicLinks.dashboard,tag:'下半場實作',title:'持倉看板',desc:'分桌實作使用的產品說明頁。'})}
    ${card({href:'https://34-80-207-76.sslip.io/podcast-cron/industry-map/#lecture',tag:'研究延伸 · 需登入',title:'產業地圖',desc:'Podcast 產業地圖的課程延伸與研究脈絡，沿用既有登入保護。'})}
    ${card({href:publicLinks.pdf,tag:'課程文件',title:'招生簡章 PDF',desc:'可下載、列印的正式課程簡章。'})}
  </section>
  <footer>當天教材基準：${updated}（${release}）；課後觀察器與分享包依頁內資料版次更新。Claude 講稿內容仍由 Artifact 權限控管。<br><a href="${publicLinks.course}">回到課程首頁</a></footer>
</main>
</body>
</html>
`;

const check = () => {
  assert.match(html, new RegExp(`當天教材 ${release}`));
  assert.match(html, /上半場 95 分鐘/);
  assert.match(html, /下半場 55 分鐘/);
  assert.match(html, /課後分享連結免帳密/);
  assert.match(html, /課後分享 · 免帳密/);
  assert.match(html, /課後工具 · 免帳密/);
  assert.match(html, /課後小教室 · 免帳密/);
  assert.match(html, new RegExp(artifact.replaceAll('/', '\\/')));
  assert.doesNotMatch(html, /你的私人講稿網址|R18 教材|R17 教材|秘密卡分隊發放/);
  for (const href of localLinks) assert.match(html, new RegExp(`href="${href.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`));
  for (const href of Object.values(publicLinks)) assert.match(html, new RegExp(`href="${href.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`));
};
check();
if (process.argv.includes('--check')) {
  assert.ok(fs.existsSync(valuationAsset), `course hub valuation asset missing: ${valuationAsset}`);
  assert.equal(fs.readFileSync(valuationAsset, 'utf8'), fs.readFileSync(valuationSource, 'utf8'), 'valuation asset differs from podcast source');
}
assert.match(fs.readFileSync(afterClassAsset, 'utf8'), /id=["']all-sector-decisions["']/i, 'after-class page lacks the 20-direction score anchor');
if (process.argv.includes('--write')) fs.writeFileSync(out, html);
if (process.argv.includes('--check')) assert.equal(fs.readFileSync(out, 'utf8'), html, 'course-hub.html differs; run build-course-hub.mjs --write');
console.log(JSON.stringify({ok:true,mode:process.argv.includes('--write')?'write':'check',file:path.relative(C,out),sha256:crypto.createHash('sha256').update(html).digest('hex'),release,artifact}, null, 2));
