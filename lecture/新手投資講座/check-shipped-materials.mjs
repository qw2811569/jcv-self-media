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

// --- must NOT appear anywhere a human opens ------------------------------
// Each entry: [needle, why it was retired]. The `only` list names artefacts
// where the string is allowed BECAUSE they document the change.
const RETIRED=[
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
  '私人備課':['優先看緯創、智邦、奇鋐','順位判準','研究支持度','Q4可核對催化','這是研究順位','本輪標準未滿足','研究深度還沒到同一刻度','不是五個獨立風險',
    '吸籌，就是主力持倉增加','派籌，就是主力持倉減少','三輪的增減，不等於長期意圖的證明',
    '本輪課程資料沒有取得分點進出的資料','宏捷科','上詮','波若威','聯亞','巨有科技','世芯',
    'class="flow"','flow-step','台燿6274','81.33元','公開網站回查','不是全年預估',
    '早期人工16＋後續新增4',
    '48.4 億股','原分母47.2億股',
    '拆查產品組合、成本、匯率、客戶議價'],
  '課堂投影':['順位判準','class="flow"','教學先用5倍','H1營收243.55億','待補，不是淘汰',
    '本輪標準仍未滿足','40–50%的條件空間','我不把條件空間說成保證',
    '選用本益比','同業股價淨值比','H1營收243.55億',
    'Yahoo股市3231 EPS／營收／股數','Q4營收／財報回查與失效點',
    '基準空間不等於兩三個月報酬，也不是到價機率',
    // 第九輪：本人點名的三條主線要在投影上被正面回答，不是只在課後卡裡
    '大家最常問的三條：散熱、記憶體、CCL','華邦的NOR不是HBM','順位不是這三條',
    // 第十輪：學員在課堂上從來沒聽過這七家是從哪個母體挑出來的。'1,975' 在
    // classroom.html 出現 0 次、在 after-class.html 出現 2 次——全市場那一段
    // 整個只活在課後卡。第九輪判要求 3 PASS 時量的就是那張課後卡。
    '全市場1,975檔','已經不是選股範圍',
    // 第十輪：課堂沒有任何一處把一檔走完六格。緯創的客戶／產品／需求／轉缺／漲財
    // 散在兩節，籌碼那一格是用南亞與群創教的，從來沒有在同一檔上收口。
    '一檔走完六格：緯創','這一格今天是空的',
    // 第十一輪（Codex 第 3 點）：上一輪那行只有四個數字串起來，學員讀不出
    // 「20 個方向不是只看你點的三條」，也讀不出「待補＝還沒查，不是被淘汰」。
    '不只散熱／記憶體／CCL這三條','待補，不是淘汰',
    // 第十一輪（Codex 第 5 點）：先進封裝在 classroom.html 出現 0 次，
    // 只活在口條與課後卡。不新增頁，接在「記憶體」那一條的因果後面。
    '台積電的先進封裝','今天不排順位是因為現價的空間，不是它不重要'],
  '課後講義':['順位判準','asic-compare','48.4 億股','原分母47.2億股','光通訊與矽光子：先回答族群','待補不等於輸家',
    '本輪標準未滿足','拆查產品組合、成本、匯率、客戶議價',
    // 第九輪：七檔的五步推理長段落，含「本輪沒有籌碼資料」這句誠實話
    'stock-reasoning','客戶→產品→需求→價格或獲利→籌碼','本輪全部沒有資料','現場在籌碼K線上自己看'],
  '遊戲投影':['你們是股民，我是主力','吸籌＝主力持倉增加；派籌＝主力持倉減少','不是他們的成交結果',
    '我的卡和點數會用完','30 秒延伸・時間不夠可跳過','四桌各一隊 A／B／C／D','9／9／9／8人',
    // 第九輪：本人要的是「分桌老師是主力或發消息的造市商」。M11 證明少了這幾條，
    // 把代表角色整段拿掉仍然全綠——角色只活在散文裡就等於沒接電。
    '分桌老師是主力／發消息的造市商','互相吐槽或用一句話陷害對方','報的價永遠是我的價，不另外開價',
    // 第十一輪（Codex 第 2 點）：規則圖原本寫「點名一桌說『你追高／被派籌』」——
    // 兩句固定台詞。互嗆必須是雙向且可即興的。
    '點名只是起手，被點的桌立刻回一句','例句不是台詞'],
  '遊戲教案':['主力／發消息的造市商','桌間互相吐槽／陷害','報的價永遠是我的價，不另外開價','吸籌，就是主力持倉增加',
    '點名只是起手，不是台詞','分桌老師在 20 秒到點時一句話收尾',
    '第 12 幕是同一組數字的折線圖'],
  '備課新版入口':['吸籌與派籌看得見','本輪標準未滿足','待補不等於它輸了','宏捷科'],
};
for(const [name,needles] of Object.entries(REQUIRED))
  for(const n of needles)
    if(!pages[name].includes(n)) violations.push(`${name} 缺少必要內容「${n}」`);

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
 const marker='<section class="slide" data-slide';
 const last=deck.slice(deck.lastIndexOf(marker));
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
 if(figs&&lived<figs) violations.push(`${name} 有 ${figs} 張實物圖，只有 ${lived} 張圖說寫了「落到生活：」`);
}

// --- 第九輪：驗收紀錄裡的本機 SHA 必須是實檔的 SHA ------------------------
// 那三行 SHA 是手寫的，沒有任何東西把它綁回檔案。我這一輪自己就漂了一次：
// 換掉卡片來源連結之後重建，紀錄裡剛寫上去的兩個雜湊當場過期。收據會過期就
// 不是收據，所以改成由檔案當場算、doc 必須含得到。
{
 const rec=fs.readFileSync(path.join(C,'完整備課原生網站-驗收紀錄.md'),'utf8');
 for(const [name,file] of [['課堂主稿','課堂主稿.json'],['私人備課','奎叔完整備課-2026-09-15.html'],
   ['課堂投影','分享教材/classroom.html'],['課後講義','分享教材/after-class.html'],
   // 第十輪：遊戲投影的 SHA 也寫在紀錄裡，卻不在被釘住的清單上——它漂掉沒有任何東西會響。
   ['遊戲投影','一支筆市場遊戲-投影版.html']]){
  const digest=crypto.createHash('sha256').update(fs.readFileSync(path.join(C,file))).digest('hex');
  if(!rec.includes(digest)) violations.push(`驗收紀錄沒有記到 ${name}（${file}）目前的 SHA ${digest.slice(0,16)}…：那份紀錄的雜湊已經過期`);
 }
}

// --- 第十輪：結構型契約，不是「這六個字都出現過就算」 --------------------
// 六個標籤散在 28 頁上的任何地方都能讓 includes() 全部回 true，而那正是修法前
// 的狀態。要問的是「有沒有一頁自己一頁走完六格」，所以逐頁比對，並且要求那一頁
// 同時寫出空的那一格——把缺口寫成缺口，是這張投影唯一不能被別的頁補上的東西。
{
 const deck=pages['課堂投影'];
 const CHAIN=['<b>客戶</b>','<b>產品</b>','<b>需求</b>','<b>轉／缺</b>','<b>漲／財</b>','<b>籌碼</b>'];
 // 量的是投影上那六個標籤，不是頁面上任何地方出現過那兩個字：第一版把
 // 來源註腳裡的「籌碼K線」也算成籌碼那一格，於是把整段籌碼搬走之後那一頁
 // 仍然算「六格齊全」——歸因就跑到另一條規則上去了。先砍掉來源區塊。
 const slides=deck.split('<section class="slide" data-slide').slice(1)
  .map(s=>s.replace(/<details class="sources">[\s\S]*?<\/details>/g,''));
 const complete=slides.filter(s=>CHAIN.every(k=>s.includes(k)));
 if(!complete.length)
  violations.push('課堂投影沒有任何一頁把六格走完（'+CHAIN.map(k=>k.replace(/<\/?b>/g,'')).join('→')+'）：六個字分散在不同頁上，學員看不到一個完整示範');
 else if(!complete.some(s=>s.includes('這一格今天是空的')))
  violations.push('課堂投影走完六格的那一頁沒有把空的那一格寫成空的：本輪沒有分點資料，六格全滿等於用另外五格把第六格補起來');
}

// The public copy of the deck must be byte-identical to the lecture source.
if(pages['遊戲投影']!==pages['遊戲投影公開副本'])
  violations.push('遊戲投影公開副本與講座來源不一致；跑 sync-pen-projection.mjs --write');

// Three valuation flow charts must be ON the private page, not just defined.
const flows=(pages['私人備課'].match(/class="flow"/g)||[]).length;
if(flows<7) violations.push(`私人備課只有 ${flows} 張流程圖，預期 ≥7（順位判準、金流分工、籌碼兩張、PE、PB、PS）`);

assert.deepEqual(violations,[],'\n  - '+violations.join('\n  - ')+'\n');
console.log(JSON.stringify({
  result:'PASS',
  artefacts:Object.fromEntries(Object.entries(ARTEFACTS).map(([k,v])=>[k,{file:v,bytes:Buffer.byteLength(pages[k])}])),
  retired_strings_checked:RETIRED.length,
  required_strings_checked:Object.values(REQUIRED).flat().length,
  post_class_url_on_last_deck_page:true,
  deck_pages_completing_the_six_box_chain:pages['課堂投影'].split('<section class="slide" data-slide').slice(1).map(s=>s.replace(/<details class="sources">[\s\S]*?<\/details>/g,'')).filter(s=>['<b>客戶</b>','<b>產品</b>','<b>需求</b>','<b>轉／缺</b>','<b>漲／財</b>','<b>籌碼</b>'].every(k=>s.includes(k))).length,
  figures_with_lived_caption:Object.fromEntries(['私人備課','課後講義','課堂投影'].map(n=>[n,[(pages[n].match(/<figure class="ink">/g)||[]).length,(pages[n].match(/落到生活：/g)||[]).length]])),
  flow_diagrams_on_private_page:flows,
  claim:'string-level contract on the built artefacts; not a rehearsal, not a visual review, not a publication receipt',
},null,1));
