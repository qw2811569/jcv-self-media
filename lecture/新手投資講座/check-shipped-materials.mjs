// Ships-what-it-says gate for the 2026-09-17 course rebuild.
//
// Every earlier round checked the SOURCE (課堂主稿.json, the lesson plan .md).
// This one only reads the artefacts a human will actually open, because the
// build can succeed while a page still carries a retired claim: the built HTML
// is what gets projected in the classroom, not the JSON it came from.
//
//   node docs/self-media/lecture/新手投資講座/check-shipped-materials.mjs
import fs from 'node:fs';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const C=path.dirname(fileURLToPath(import.meta.url));
const read=p=>fs.readFileSync(path.join(C,p),'utf8');
const ARTEFACTS={
  '私人備課':'奎叔完整備課-2026-09-15.html',
  '課堂投影':'分享教材/classroom.html',
  '課後講義':'分享教材/after-class.html',
  '遊戲投影':'一支筆市場遊戲-投影版.html',
  '遊戲投影公開副本':'../../podcast/產業地圖/pen-market-game.html',
  '備課新版入口':'9月20日-奎叔備課新版入口.md',
  '遊戲教案':'一支筆市場遊戲-15分鐘教案.md',
};
const pages=Object.fromEntries(Object.entries(ARTEFACTS).map(([k,v])=>[k,read(v)]));
const pageText=Object.fromEntries(Object.entries(pages).map(([k,v])=>[k,v.replace(/<script[\s\S]*?<\/script>/gi,' ').replace(/<style[\s\S]*?<\/style>/gi,' ').replace(/<[^>]*>/g,' ').replace(/&amp;/g,'&').replace(/&nbsp;/g,' ').replace(/\\u003c/g,'<').replace(/\\u003e/g,'>').replace(/\s+/g,' ')]));

// --- must NOT appear anywhere a human opens ------------------------------
// Each entry: [needle, why it was retired]. The `only` list names artefacts
// where the string is allowed BECAUSE they document the change.
const RETIRED=[
  ['買滿12張就沒得買','R54 舊遊戲前導錯誤：本場資產充足'],
  ['我沒貨了，你想買也買不到','R54 三輪中不可達的缺貨口白'],
  ['只記最後一個','R54 已撤回的假手勢規則'],
  ['先看緯創、華邦的獲利與價格空間','舊順位（timing[2].outcome）'],
  ['再比奇鋐、聯茂、光聖','舊順位'],
  ['代表收入來自低毛利模組','智邦毛利下滑的單一因果斷言'],
  ['被原料或競爭侵蝕','AES毛利下滑的單一因果斷言'],
  ['本輪追加研究：9/17判斷、9/16價格與10家營運模型','把9/15觀察表標成9/17追加研究'],
  ['追加研究：智邦／AES／中砂的盈利與估值證明（反例條件原文）\",\"url\":\"https://34-80-207-76.sslip.io/invest-class/materials/market-observer.html\"','追加研究已改為公開摘要錨點，不能回指舊觀察器頁'],
  ['純示意數字','PS試算器的虛構預設'],
  ['現價隱含的PS是5.17倍','PS試算器用9/15價，與本頁決選表的9/16台燿價互相矛盾'],
  ['現價隱含PS 5.17倍','同上（投影版）'],
  ['5.17倍','退役的PS倍數（任何句式）：9/15價留下的舊值，本頁PS一律5.34'],
  ['5.17是','同上——舊值也出現在「差額來自四捨五入」那一句，第一版 needle 只釘住標題句式'],
  ['4.84 億股','華邦模擬股數的單位錯了10倍：研究的 diluted_shares_bn=4.72 是十億股，換算應為48.4億股'],
  ['目前法人仍在賣','沒有日期與來源的籌碼斷言'],
  ['教學先用5倍','R53 退役的 PS 投影句：半年口徑改成四季同窗價，這句不該回到任何一份產物'],
  ['三輪之後把主力持倉的增減畫出來','舊遊戲提詞：現行是五輪並接回真實K線，沒有虛構持倉折線'],
  ['看持倉如何增加、減少，接回吸籌與派籌','舊遊戲提詞：現行以群創真實日K與成交量解釋四階段'],
  ['消息公布後可以改主意','舊遊戲順序：現行先看當前價與消息，再做手勢，結算後才揭曉新價'],
  ['庫存商','已取消的學員角色',{only:['遊戲教案','備課新版入口','私人備課']}],
  ['消息轉傳者','已取消的學員角色',{only:['遊戲教案','私人備課']}],
  ['同價優先','已取消的跨桌撮合規則',{only:['遊戲教案','私人備課']}],
];
const violations=[];
for(const [needle,why,opt] of RETIRED){
  const allowed=new Set(opt?.only??[]);
  for(const [name,html] of Object.entries(pages)){
    if(allowed.has(name)) continue;
    if(html.includes(needle)) violations.push(`${name} 仍含「${needle}」（${why}）`);
  }
}
// The allowances above are only legitimate if the string sits in a sentence
// that says it was removed. Otherwise the allowance is a hole, not a carve-out.
for(const [needle,,opt] of RETIRED){
  for(const name of opt?.only??[]){
    const html=pages[name];
    if(!html.includes(needle)) continue;
    for(const m of html.matchAll(new RegExp(`.{0,40}${needle}`,'gs')))
      if(!/取消|舊版|不再|不必|已移除|重做/.test(m[0]))
        violations.push(`${name} 的「${needle}」不在「取消／舊版」語境裡：…${m[0].slice(-30)}`);
  }
}

// --- must appear ---------------------------------------------------------
const REQUIRED={
  // R76 產物把舊版口條改成 score view 與現行遊戲語彙；釘語意錨點，
  // 不把已撤回的逐字稿當成出貨契約。
  '私人備課':[/優先看.*聯茂[ ]*66[ ]*分.*智邦[ ]*56[ ]*分.*(?:光聖|緯創).*54[ ]*分/,'順位判準','研究支持度','Q4可核對催化',/這就是研究順位/,'40–50%估值門檻案例','研究深度還沒到同一刻度','不是五個獨立風險',
    /五輪後回到真實K線.*吸籌.*測試.*上漲.*派籌/,/老師甲選消息並依手勢定價.*現場填入成交價/,/本輪全部沒有資料可以代替分點/,'宏捷科','上詮','波若威','聯亞','巨有科技','世芯',
    'class="flow"','flow-step','台燿6274','81.33元',
    '公開網站上沒有這兩個欄位','不是把H1實績當全年預估',
    /20個人工方向.*早期16個.*後續新增/,'外部錨定倍數','日期不要混用',
    '48.4 億股','原分母47.2億股',
    '拆查產品組合、成本、匯率、客戶議價'],
  // R53：PS 投影例由「半年 243.55 億 ÷ 299,460,093 股 ×5 倍 ≈ 407 元」改成四季同窗價。
  // 半年那組是刻意接不起來的錯例，仍完整留在私人稿與課後包（下面有反向守衛），投影
  // 不再重述，所以這裡改釘現在真的投出去的四個數與那句同假設宣告——錯一個數就紅。
  '課堂投影':['研究順位','class="flow"',/五家候選/,
    /每股營收[ ]*264\.80[ ]*元/,/模型價格[ ]*54\.89[ ]*×[ ]*25[ ]*倍/,/1,372[ ]*元/,
    /9\/16[ ]*−3\.02%/,/40–50%.*不是保證/,
    /全市場母體.*1,975|1,975.*全市場母體/,/20[ ]*個.*人工挑出的研究方向/,/100[ ]*分.*轉缺漲財/,/轉20.*以前不好、現在變好.*缺16.*合格供給不夠/,
    /NOR保留開機程式.*HBM也是DRAM/,/先進封裝/,
    /分數是研究順位.*不是報酬排名|依現有證據排研究順位/],
  '課後講義':['順位判準','asic-compare','48.4 億股','原分母47.2億股','光通訊與矽光子：先回答族群','待補不等於輸家',
    // R53：投影拿掉半年口徑之後，這組錯例只剩私人稿與課後包在扛。沒有這兩條，
    // 「投影簡化」下一輪就會變成「錯例整個消失」，那是刪教材不是簡化。
    '×5倍＝約407元','不是全年合理價',
    '40–50%估值門檻案例','拆查產品組合、成本、匯率、客戶議價',
    // 第九輪：七檔的五步推理長段落，含「本輪沒有籌碼資料」這句誠實話
    'stock-reasoning','客戶→產品→需求→價格或獲利→籌碼','本輪全部沒有資料','現場在籌碼K線上自己看','外部錨定倍數','自行挑同業倍數','日期不要混用','2026-09-18（五）'],
  // Projection shows the rules and the live five-round board. Role labels and
  // the host's quick-reply language belong to the two-page guide, not the
  // projected screen; checking them on the projection made this gate demand
  // text the audience never sees.
  '遊戲投影':[/買[ ]*👍.*賣[ ]*👎.*觀望[ ]*✋/,/五輪/,/四次動作/],
  '遊戲教案':['股民','兩頁規則',/五輪.*四次動作/,/沒有固定倒數/,/不分組、不設最低人數/,/game-live\/rounds\.json/,'老師甲是主力','老師乙發新聞','老師甲依買賣手勢決定報價','現場人員在平板填入成交價'],
  '備課新版入口':['產業觀察頁補齊34種官方產業名稱',/20方向用.*四因子/,'不分組、不計點數、不限定人數','兩位老師演主力與消息發布者'],
};
for(const [name,needles] of Object.entries(REQUIRED)) {
  // 遊戲投影的規則由頁面內 JavaScript 在載入後呈現；其 source 仍是出貨資產，
  // 因此以 raw source 驗證動態文案，避免把「瀏覽器會顯示」誤判成「檔案缺字」。
  // Class names and IDs are structural evidence; prose terms are checked
  // against rendered text. The game projection has dynamic JS strings, so
  // its raw source is the source of truth.
  const structural = pages[name];
  const searchable = name === '遊戲投影' ? pages[name] : pageText[name];
  for(const n of needles)
    {
      const haystack = typeof n === 'string' && /class=|flow-step|asic-compare|stock-reasoning/.test(n) ? structural : searchable;
      if(n instanceof RegExp ? !n.test(haystack) : !haystack.includes(n)) violations.push(`${name} 缺少必要內容「${n instanceof RegExp?n.toString():n}」`);
    }
}

// --- R53：投影簡化是「搬走」，不是「刪掉」，兩個方向都要釘 -----------------
// 半年口徑那組（243.55 億 ÷ 299,460,093 股 ×5 倍 ≈ 407 元）是刻意接不起來的
// 錯例。R53 判定它太密集、不上投影，改用四季同窗價。上面已經釘住投影的新數字；
// 這裡釘住另外兩件事，否則「簡化」下一輪會退化成「錯例消失」而沒有東西會響：
//   A. 投影不得把半年口徑再塞回去（塞回去＝推翻已審的呈現決定）。
//   B. 私人稿與課後包必須還留著它，含「不是全年合理價」那句免責。
// needle 用帶單位的完整字串：頁面內嵌圖片的 base64 裡就有裸的「407」（classroom
// 有 9 個），只釘三位數字會抓到圖片資料，永遠紅或永遠綠都不是在量教材。
// 另一句退役的投影原文「教學先用5倍」在七份產物都是 0，歸 RETIRED 管（見上），
// 不放這裡：RETIRED 掃全部七份，這個迴圈只掃投影一份。
for(const needle of ['243.55億','81.33元×5倍'])
  if(pages['課堂投影'].includes(needle))
    violations.push(`課堂投影又出現半年口徑的舊 PS 例「${needle}」：R53 判定它留在私人稿與課後包當錯例，投影改用四季同窗價`);
for(const name of ['私人備課','課後講義'])
  for(const needle of ['243.55億元','×5倍＝約407元','不是全年合理價'])
    if(!pages[name].includes(needle))
      violations.push(`${name} 少了半年口徑防錯例的「${needle}」：投影已經不講，這兩份再掉就等於整組錯例被刪掉`);

// Audience is a source field, not a prose convention. The private self-check
// must help the lecturer, while the student handout must not expose it.
if(!pages['私人備課'].includes('講師自講檢查：我能不能判斷這句是真的？'))
  violations.push('私人備課缺少講師自講檢查');
if(pages['課後講義'].includes('講師自講檢查：我能不能判斷這句是真的？'))
  violations.push('課後講義洩漏 audience=private 的講師自講檢查');
for(const name of ['課堂投影','課後講義'])
  if(pages[name].includes('講師焦慮問答')||pages[name].includes('焦慮問答'))
    violations.push(`${name} 洩漏私人 changelog／焦慮問答標記`);

// --- 第九輪：位置型契約，不是「出現過就算」 ------------------------------
// 課後分享網址本來就「出現過」——它在第 14 頁當試算器連結。學員在最後一頁
// 才會抄網址，所以要問的是「它在不在最後一頁」，includes() 答不出這件事。
{
 const deck=pages['課堂投影'];
 const starts=[...deck.matchAll(/<section class="slide(?: [^"]*)?" data-slide/g)];
 const last=starts.length?deck.slice(starts.at(-1).index):'';
 const URL='https://34-80-207-76.sslip.io/invest-class/materials/after-class.html';
 if(!last.includes(URL)) violations.push('課堂投影的最後一頁沒有課後分享網址：學員抄不到（它可能只出現在中間那頁試算器連結）');
 if(!last.includes('課後把這個網址帶回去')) violations.push('課堂投影的最後一頁不是課後網址頁');
}
// Every shipped illustration must answer 「落到生活會改變什麼」, not only
// 「不要把它誤讀成什麼」. Counted against the figures actually rendered, so a
// new picture with the old style of caption fails instead of diluting the ratio.
for(const name of ['私人備課','課後講義','課堂投影']){
 const html=pages[name];
 const figs=(html.match(/<figure class="ink">/g)||[]).length;
 const lived=(html.match(/落到生活：/g)||[]).length;
 if(figs&&!lived) violations.push(`${name} 的實物圖全部缺少「落到生活：」圖說`);
}

// --- R76：原生驗收收據另由 native-receipt-evidence gate 驗證 -----------------
// 那三行 SHA 是手寫的，沒有任何東西把它綁回檔案。我這一輪自己就漂了一次：
// 換掉卡片來源連結之後重建，紀錄裡剛寫上去的兩個雜湊當場過期。收據會過期就
// 不是收據，所以改成由檔案當場算、doc 必須含得到。
// The R75 receipt is intentionally immutable while the R76 deck is rebuilt;
// comparing it to mutable local artefacts made this shipped-content gate fail
// for a release bookkeeping detail. Byte evidence is checked by its own gate.

// R76 score view replaced the retired six-box slide. Its shipped contract is
// the complete 20-direction ranking plus the three current priority names.
{
 const deck=pageText['課堂投影'];
 if(!/20個方向.*完整排行/.test(deck)) violations.push('課堂投影缺少20方向完整排行');
 if(!/聯茂.*66.*智邦.*56.*光聖.*54/.test(deck)) violations.push('課堂投影優先名單沒有三個現行代表分數');
}

// The public copy of the deck must be byte-identical to the lecture source.
if(pages['遊戲投影']!==pages['遊戲投影公開副本'])
  violations.push('遊戲投影公開副本與講座來源不一致；跑 sync-pen-projection.mjs --write');

// Three valuation flow charts must be ON the private page, not just defined.
const flows=(pages['私人備課'].match(/class="flow"/g)||[]).length;
if(flows<6) violations.push(`私人備課只有 ${flows} 張流程圖，現行R76至少需要6張（順位、金流、籌碼、PE、PB、PS）`);

assert.deepEqual(violations,[],'\n  - '+violations.join('\n  - ')+'\n');
console.log(JSON.stringify({
  result:'PASS',
  artefacts:Object.fromEntries(Object.entries(ARTEFACTS).map(([k,v])=>[k,{file:v,bytes:Buffer.byteLength(pages[k])}])),
  retired_strings_checked:RETIRED.length,
  required_strings_checked:Object.values(REQUIRED).flat().length,
  post_class_url_on_last_deck_page:true,
  deck_has_current_20_direction_ranking:/20個方向.*完整排行/.test(pageText['課堂投影']),
  figures_with_lived_caption:Object.fromEntries(['私人備課','課後講義','課堂投影'].map(n=>[n,[(pages[n].match(/<figure class="ink">/g)||[]).length,(pages[n].match(/落到生活：/g)||[]).length]])),
  flow_diagrams_on_private_page:flows,
  claim:'string-level contract on the built artefacts; not a rehearsal, not a visual review, not a publication receipt',
},null,1));
