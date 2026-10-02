// 單位一致性 gate：%／張／倍。
//
//   node docs/self-media/lecture/新手投資講座/check-valuation-units.mjs
//
// 為什麼要有這一支：前四輪的 gate 全部是「字串契約」——釘住某一句話長什麼樣。
// 字串契約擋不住「句子寫得很正常、但裡面的數字互相不成立」。第五輪的普查找到
// 兩個這樣的錯（AES 的 28 倍情境價、PS 段的「差十倍」），兩個都在四份成品裡、
// 十一支 gate 全綠。
//
// 這支 gate 的期望值一律是**推導出來的**，不是把現值抄成另一個硬編數字：
//   · 每一檔的 EPS／倍數／現價，authority 是主稿決選表那一列；
//   · 情境價的期望值 = 那一列的 EPS × 句子裡自己寫的倍數；
//   · 空間% 的期望值 = 目標價 ÷ 那一列的現價 − 1；
//   · 「差 K 倍」的期望值 = 同一段自己舉的兩個數相除；
//   · pp 的期望值 = 同一列兩個 % 相減。
// 所以主稿的數字改了，期望值自己跟著動；只有「句子裡的數字彼此不成立」才會紅。
//
// V9_DUMP=1 會把 exempt（gate 自己承認放行）的每一筆印到 stderr，供逐筆稽核。
// scope：本機純算術與文字。不驗資料對不對得上外部來源（那是研究層），
// 不驗版面，不驗發布。
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const C = path.dirname(fileURLToPath(import.meta.url));
const P = (...a) => path.join(C, ...a);
const fail = [];
const notes = [];
let checks = 0;

const bad = (id, msg) => fail.push(`${id}: ${msg}`);
const num = (s) => Number(String(s).replace(/[,，]/g, '').replace(/[−–]/g, '-'));

// ---- 受測文件：目前講師或學員真的會讀到的當前檔案 ----------------------------
// 排除 archive/（舊教案）與 完整備課網站驗收/（歷史驗收封存）：那些是留存證據，
// 依定義會帶著當時的值，拿今天的主稿去釘它們等於竄改歷史。
const DOCS = [
 '課堂主稿.json',
 '奎叔完整備課-2026-09-15.html',
 '分享教材/classroom.html',
 '分享教材/after-class.html',
 '9月20日-奎叔備課新版入口.md',
 '9月20日資料使用索引.md',
 '一支筆市場遊戲-15分鐘教案.md',
 '一支筆市場遊戲-投影版.html',
 '分享教材/pen-market-game.html',
 'assets/pen-game-resources.json',
 '新手投資講座-對外招生版.html',
 '新手投資講座-課程內容.html',
 '新手投資講座-報名資訊.html',
 '新手投資講座-招生簡章-PDF版.html',
 '課後延伸-主線與挑戰者.html',
 'edm/台股下半年波段實戰分享會-EDM-1080x1920.html',
 'research/2026-08-31-2026-H1-H2TD-資料收據.md',
 'research/2026-08-31-H1-H2-回檔資料收據.md',
];
for (const d of DOCS) {
 if (!fs.existsSync(P(d))) bad('SCOPE', `受測文件不存在：${d}（普查範圍不得靜默縮小）`);
}

// CSS 的 100% 與 base64 影像不是敘述，先拿掉；其餘標籤換成分隔符而不是刪掉，
// 免得 </td><td> 兩邊的數字被黏成一個 token。
function plain(rel) {
 let s = fs.readFileSync(P(rel), 'utf8');
 s = s.replace(/data:image\/[a-z]+;base64,[A-Za-z0-9+/=]+/g, ' [IMG] ');
 s = s.replace(/<style[\s\S]*?<\/style>/gi, ' ');
 s = s.replace(/\\n/g, ' ').replace(/\\"/g, '"').replace(/\\u003c/g, '<').replace(/\\u003e/g, '>');
 // Preserve the actual table-header boundary before flattening markup.
 // Prose such as a company's "30倍條件價117.96元" is not a table header.
 s = s.replace(/(<th\b[^>]*>)\s*([0-9]+(?:\.[0-9]+)?)\s*倍條件價/g,'$1V10HEADER$2倍條件價');
 s = s.replace(/\{[^{}]*\b(?:width|height|padding|margin|flex|font-size)\s*:[^{}]*\}/g, ' ');
 s = s.replace(/<br\s*\/?>/gi, '|').replace(/<[^>]+>/g, '|');
 s = s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ');
 return s.replace(/[ \t\r\n]+/g, ' ');
}
const TEXT = Object.fromEntries(DOCS.filter((d) => fs.existsSync(P(d))).map((d) => [d, plain(d)]));

// ---- authority：主稿決選表 --------------------------------------------------
const MASTER = TEXT['課堂主稿.json'];
const ROW = /([一-鿿A-Za-z]{2,6}(?:-KY)?)\s*([0-9]{4})\s*\|+\s*([0-9][0-9,]*(?:\.[0-9]+)?)\s*\|+\s*([0-9]+\.[0-9]+)\s*×\s*([0-9]+)\s*\|+\s*([0-9][0-9,]*\.[0-9]+)\s*\|+\s*([+\-−][0-9]+\.[0-9]+)%/g;
const TABLE = new Map();
for (const m of MASTER.matchAll(ROW)) {
 TABLE.set(m[1], {name: m[1], code: m[2], price: num(m[3]), eps: num(m[4]), mult: num(m[5]), target: num(m[6]), upside: num(m[7])});
}
if (TABLE.size < 9) bad('V1', `決選表只解析到 ${TABLE.size} 列；主稿的表格結構變了，後面每一條檢查都會靜默失去覆蓋`);

// ---- authority 之二：五檔條件候選（主稿 candidateAuthority） -------------------
// 決選表只收「已建同窗模型」那九家，所以世芯／技嘉／勤誠的算術在 V9 一路走 exempt——
// 那是**看得見的零覆蓋**，不是通過。它們印給學員的條件價與空間%，先前沒有任何一支
// gate 驗過。這份結構化 authority 讓它們跟決選表同刻度：自己要自洽，而且現行頁面
// 必須逐列說出同一組數字。
const AUTH = JSON.parse(fs.readFileSync(P('課堂主稿.json'), 'utf8')).candidateAuthority;
if (!Array.isArray(AUTH) || AUTH.length < 5) bad('V12', `主稿缺少 candidateAuthority（或少於 5 列）；五檔條件候選的算術會失去覆蓋`);
const EXTRA = new Map();
for (const r of AUTH || []) {
 EXTRA.set(r.name, {name: r.name, code: r.code, price: r.comparePrice, eps: r.eps, mult: r.multiple, target: r.conditionPrice, upside: r.pct});
}
// 查表用的聯集。TABLE 本身保持純淨（V1 與 size gate 只認決選表），
// 只有「這個數字是誰的」這種查詢才吃聯集。
const LOOKUP = () => [...TABLE.values(), ...[...EXTRA.values()].filter((r) => !TABLE.has(r.name))];

// EPS 只印到小數兩位，所以 EPS×倍數 與印出來的目標價本來就會差；
// 容許誤差 = 倍數 × 0.005（那正是四捨五入能造成的最大偏移），不是隨手放寬。
const epsTol = (mult) => mult * 0.005 + 1e-9;

// V1｜決選表每一列自洽
for (const r of TABLE.values()) {
 checks += 2;
 const prod = r.eps * r.mult;
 if (Math.abs(prod - r.target) > epsTol(r.mult))
  bad('V1', `${r.name} ${r.eps}×${r.mult}=${prod.toFixed(2)}，表上寫 ${r.target}（超出 EPS 四捨五入可解釋的 ±${epsTol(r.mult).toFixed(3)}）`);
 const up = (r.target / r.price - 1) * 100;
 if (Math.abs(up - r.upside) > 0.011)
  bad('V1', `${r.name} ${r.target}÷${r.price}−1=${up.toFixed(2)}%，表上寫 ${r.upside}%`);
}

// V2｜敘述裡的「每股 X 元 × N 倍 ≈ P 元，對 C 元 約 R%」
// 最後那個 % 的正負號要進 capture。舊版的 pct group 不含符號，所以「條件價低於現價」
// 的句子（台燿 −3.02%）永遠被讀成 +3.02%：期望 −3.02、拿到 +3.02，差兩倍而紅；
// 反過來把 −3.02% 竄改成 +3.02% 也一樣抓不到。負空間是本課的主要教材，量不到它
// 等於這條規則在它最該發揮的地方失效。
const TRIPLE = /([0-9][0-9,]*\.?[0-9]*)\s*元?\s*×\s*([0-9][0-9,]*\.?[0-9]*)\s*倍\s*[≈＝=]\s*([0-9][0-9,]*\.?[0-9]*)\s*元[^0-9]{0,14}?([0-9][0-9,]*\.?[0-9]*)\s*元[^0-9%]{0,8}?([+\-−]?[0-9][0-9,]*\.?[0-9]*)\s*%/g;
let tripleSeen = 0;
for (const [doc, t] of Object.entries(TEXT)) {
 for (const m of t.matchAll(TRIPLE)) {
  const [eps, mult, price, base] = m.slice(1, 5).map(num);
  const signed = /^[+\-−]/.test(m[5]);
  const pct = signed ? num(m[5]) : Math.abs(num(m[5]));
  checks += 2; tripleSeen++;
  if (Math.abs(eps * mult - price) > epsTol(mult) + 0.5)
   bad('V2', `${doc}｜${m[0].slice(0, 46)}…：${eps}×${mult}=${(eps * mult).toFixed(2)}，句子寫 ${price}`);
  const up0 = (eps * mult / base - 1) * 100;
  const up = signed ? up0 : Math.abs(up0);
  if (Math.abs(up - pct) > 0.05)
   bad('V2', `${doc}｜${m[0].slice(0, 46)}…：對 ${base} 應為 ${up0.toFixed(2)}%，句子寫 ${m[5]}%`);
 }
}
if (tripleSeen === 0) bad('V2', '一個「EPS × 倍數 ≈ 價格，對現價 約 %」的句子都沒抓到；不是教材沒有，是這條檢查掉了');

// V3｜情境句「給/配/退到 N 倍 … P 元 …（±R%）」
// 期望值不從句子取：P/N 必須對得上某一列的 EPS，P/(1+R) 必須對得上同一列的現價。
// AES 的「給28倍會得到1,958元左右（+58.24%）」就是被這一條抓到的——
// 它的 R 是對的、倍數是對的，只有印出去的價格不是任何一檔的 EPS 乘出來的。
const SCEN = /[給配退回]\s*(?:到\s*)?([0-9]+(?:\.[0-9]+)?)\s*倍(?![^。；]{0,10}?對)[^。；]{0,8}?(?:是|＝|=|得到|約|≈|、)\s*([0-9][0-9,]*(?:\.[0-9]+)?)\s*元[^。；]{0,16}?[（(]?\s*([+\-−]?[0-9]+\.[0-9]+)\s*%/g;
let scenSeen = 0;
for (const [doc, t] of Object.entries(TEXT)) {
 for (const m of t.matchAll(SCEN)) {
  const mult = num(m[1]), price = num(m[2]), pct = num(m[3]);
  // 印出來的價格自己也有捨入空間（「4,071元」可能是 4071.49）。把那半個顯示單位
  // 攤進容許誤差，捨入才不會被誤判成缺陷；真的算錯的差距遠大於這個量級。
  const dec = (m[2].split('.')[1] || '').length;
  const half = 0.5 * Math.pow(10, -dec);
  const epsSlack = half / mult + 0.005;
  const impliedEps = price / mult;
  const impliedBase = price / (1 + pct / 100);
  // 找出哪一列的 EPS 與現價同時對得上；兩個獨立錨點都中才算這句話自洽。
  let hit = null;
  for (const r of TABLE.values()) {
   if (Math.abs(impliedEps - r.eps) <= epsSlack && Math.abs(impliedBase - r.price) <= Math.max(0.6, half + r.price * 0.0006)) {hit = r; break;}
  }
  if (hit) {checks += 1; scenSeen++; continue;}
  // 沒中：指出是哪一個錨點歪掉，才有歸因價值。
  const byEps = [...TABLE.values()].find((r) => Math.abs(impliedEps - r.eps) <= epsSlack);
  const byBase = [...TABLE.values()].find((r) => Math.abs(impliedBase - r.price) <= Math.max(0.6, half + r.price * 0.0006));
  checks += 1; scenSeen++;
  if (byBase && !byEps)
   bad('V3', `${doc}｜${m[0].slice(0, 44)}…：%數對得上 ${byBase.name}（現價 ${byBase.price}），但 ${price}÷${mult}=${impliedEps.toFixed(2)} 不是它的 EPS ${byBase.eps}；正解應為 ${(byBase.eps * mult).toFixed(2)} 元`);
  else if (byEps && !byBase)
   bad('V3', `${doc}｜${m[0].slice(0, 44)}…：EPS 對得上 ${byEps.name}，但 ${price}÷(1${pct >= 0 ? '+' : ''}${pct}%)=${impliedBase.toFixed(2)} 不是它的現價 ${byEps.price}`);
  else
   bad('V3', `${doc}｜${m[0].slice(0, 44)}…：推得 EPS ${impliedEps.toFixed(2)}／基準價 ${impliedBase.toFixed(2)}，決選表沒有任何一列同時對得上`);
 }
}
if (scenSeen === 0) bad('V3', '一個情境倍數句都沒抓到；這條檢查失去覆蓋');

// V4｜PS 與 PE 的換算：PE = PS ÷ 淨利率
// 一個 PS 倍數後面可以帶好幾組「淨利率 m% → N 倍 PE」，所以先錨住 PS 值，
// 再把同一句裡**每一組**換算都算一次。只算第一組會讓第二組完全沒有覆蓋
// （校準時 M6 就是靠這個活下來的）。
const PS_ANCHOR = /([0-9]+(?:\.[0-9]+)?)\s*倍\s*PS/g;
const PAIR = /淨利率\s*([0-9]+(?:\.[0-9]+)?)\s*%[^。]{0,20}?([0-9]+(?:\.[0-9]+)?)\s*倍\s*PE/g;
let pspeSeen = 0;
for (const [doc, t] of Object.entries(TEXT)) {
 for (const anchor of t.matchAll(PS_ANCHOR)) {
  const ps = num(anchor[1]);
  const span = t.slice(anchor.index, anchor.index + 140).split('。')[0];
  for (const m of span.matchAll(PAIR)) {
   const margin = num(m[1]), pe = num(m[2]);
   checks++; pspeSeen++;
   const want = ps / (margin / 100);
   if (Math.abs(want - pe) > Math.max(0.05, want * 0.02))
    bad('V4', `${doc}｜${ps}倍PS ÷ 淨利率${margin}% = ${want.toFixed(2)}倍PE，句子寫 ${pe}倍`);
  }
 }
}
if (pspeSeen === 0) notes.push('V4：本輪教材沒有 PS→PE 換算句（若之後補回來，這條會自動生效）');

// V5｜「差 K 倍」必須等於同一段自己舉的兩個數相除
// 「營收一樣大，留得下來的錢可以差十倍。同樣做100元生意，有的公司留下20元，
//   有的只留下3元。」——20÷3＝6.67，不是 10。這一條就是為了這種句子。
const CN = {一: 1, 二: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10};
const GAP = /差\s*([0-9]+(?:\.[0-9]+)?|[一二兩三四五六七八九十])\s*(?:[、～~]\s*([0-9]+(?:\.[0-9]+)?|[一二兩三四五六七八九十]))?\s*倍/g;
let gapSeen = 0;
let gapNoExample = 0;
for (const [doc, t] of Object.entries(TEXT)) {
 for (const m of t.matchAll(GAP)) {
  // 「差六、七倍」是區間宣稱：實測比值必須落在區間內；
  // 「差十倍」是單點宣稱：必須等於實測比值。兩種都可反證。
  const lo = CN[m[1]] ?? num(m[1]);
  const hi = m[2] ? (CN[m[2]] ?? num(m[2])) : lo;
  const after = t.slice(m.index, m.index + 130);
  // 同一段緊接著的兩個「N元」就是這句話自己提供的操作數
  const ops = [...after.matchAll(/([0-9]+(?:\.[0-9]+)?)\s*元/g)].map((x) => num(x[1]));
  // 舊寫法是 `const [, a, b] = ops` —— 固定取第 2、3 個操作數，同段再多一組對照就完全沒有
  // 覆蓋（第六輪 mutant N6 靠這個活下來）。個數不是 3 就代表「哪一組是這句話的對照」無法
  // 判定，判不出來要紅，不是挑第一組蒙混過去。
  if (ops.length === 0) {gapNoExample++; continue;} // 只引用主張、沒舉例（導覽文件會這樣寫）
  checks++; gapSeen++;
  if (ops.length !== 3) {
   bad('V5', `${doc}｜「${m[0]}」同段有 ${ops.length} 個「N元」操作數（${ops.join('／')}），無法判定哪一組是這句話的對照`);
   continue;
  }
  const [, a, b] = ops;
  if (!a || !b) {bad('V5', `${doc}｜「${m[0]}」同段操作數有 0，無法相除`); continue;}
  const ratio = Math.max(a, b) / Math.min(a, b);
  const slack = m[2] ? 0.05 : Math.max(0.5, lo * 0.1);
  if (ratio < lo - slack || ratio > hi + slack)
   bad('V5', `${doc}｜「${m[0]}」但同段自己舉的例子是 ${a} 對 ${b}＝${ratio.toFixed(2)} 倍`);
 }
}
if (gapSeen === 0) notes.push('V5：本輪教材沒有帶自帶例子的「差 N 倍」句');

// V6｜「N / M（P%）」
for (const [doc, t] of Object.entries(TEXT)) {
 for (const m of t.matchAll(/([0-9]+)\s*\/\s*([0-9]+)\s*[（(]\s*([0-9]+(?:\.[0-9]+)?)\s*%\s*[）)]/g)) {
  const a = num(m[1]), b = num(m[2]), p = num(m[3]);
  checks++;
  if (Math.abs(a / b * 100 - p) > 0.6) bad('V6', `${doc}｜${m[0]}：${a}/${b}=${(a / b * 100).toFixed(2)}%`);
 }
}

// V7｜張：本教材的「張」一律是紙張／卡片／圖，不是股票的交易單位（1張＝1000股）。
// 只要有人把籌碼張數寫進來而沒有換算，這一條就紅。
for (const [doc, t] of Object.entries(TEXT)) {
 for (const m of t.matchAll(/([0-9一二兩三四五六七八九十百千萬,]+)\s*張/g)) {
  const w = t.slice(Math.max(0, m.index - 12), m.index + m[0].length + 12);
  checks++;
  if (/買超|賣超|千股|成交量|成交張|委買|委賣|張數|持股張/.test(w))
   bad('V7', `${doc}｜「${m[0]}」出現在籌碼語境（${w.trim()}）：股票的張是 1,000 股，不能跟紙張／卡片的張混用`);
 }
}

// V8｜研究收據表的 pp 欄必須等於同一列兩個 % 欄相減
for (const doc of DOCS.filter((d) => d.startsWith('research/'))) {
 if (!TEXT[doc]) continue;
 for (const line of fs.readFileSync(P(doc), 'utf8').split('\n')) {
  if (!/pp\s*\|/.test(line)) continue;
  const cells = line.split('|').map((c) => c.trim());
  const ppIdx = cells.findIndex((c) => /^[+\-−]?[0-9]+(\.[0-9]+)?pp$/.test(c));
  if (ppIdx < 0) continue;
  // 往左找最近的兩個百分比欄（收據表的 pp 一律是「左邊那兩欄相減」）
  const pcts = [];
  for (let i = ppIdx - 1; i >= 0 && pcts.length < 2; i--) {
   const c = cells[i];
   let v = null;
   const pure = c.match(/^([+\-−]?[0-9][0-9,]*(?:\.[0-9]+)?)%$/);
   const frac = c.match(/[（(]\s*([0-9]+(?:\.[0-9]+)?)\s*%\s*[）)]/);
   if (pure) v = num(pure[1]); else if (frac) v = num(frac[1]);
   if (v !== null) pcts.unshift(v);
  }
  if (pcts.length < 2) continue;
  checks++;
  const want = pcts[0] - pcts[1];
  const got = num(cells[ppIdx].replace('pp', ''));
  if (Math.abs(want - got) > 0.02)
   bad('V8', `${doc}｜「${line.trim().slice(0, 70)}」：${pcts[0]} − ${pcts[1]} = ${want.toFixed(2)}pp，欄位寫 ${got}pp`);
 }
}

// V9｜倍數×每股×價格×空間% 的「normalized」全掃
// 為什麼要有這一條：V2／V3 各自釘住一種句型（「A元 × N倍 ≈ P元，對 C元 約 R%」與
// 「給 N 倍是 P 元（R%）」）。第六輪用 mutation 證明，只要句子換個講法，兩條都完全
// 不執行——checks 連一次都不會加：
//   · 「給20倍只有2,051.82元（+11.51%）」（連接詞是「只有」，不在 V3 的列舉裡）
//   · 「17.94 × 12倍 ≈ 215.29元，空間約17.6%」（後面沒有第二個「元」，V2 對不上）
//   · 「每股約17.94 × 15倍 ≈ 269元。</p><p>對9月16日的183元約47.05%」（中間的「9月16日」
//      有數字，卡住 V2 的 [^0-9] 視窗）
//   · 「52.69元EPS×35倍，對9/16的1,575元只剩17.08%」（沒有「≈ P元」）
// 列舉句型的 gate，對沒列到的形狀一律預設放行。V9 改成 normalize：不管句子怎麼寫，
// 先把「最靠近某個『P元』的那個『N倍』」配成一對，再問這一對能不能被解釋：
//   1) P÷N 等於**這句話自己寫出來的**某個數（自帶操作數）→ 期望值就是那個數 × N；
//   2) P÷N 等於決選表某一列的 EPS → 這是那一列的目標價；
//   3) P 等於決選表某一列的現價 → 這是那一列的基準價，期望目標 = 該列 EPS × N；
//   4) 都不是，而且句子帶情境詞（同獲利／同窗／熊情境／壓測…）→ 紅，指名推不出來；
//   5) 都不是、也沒有情境詞（外部券商目標、試算器示範、非個股的倍數）→ 記進 v9.exempt。
// exempt 是**看得見的放行**（印在 matched.V9 裡），不是靜默零覆蓋。
const YUAN = /([0-9][0-9,]*(?:\.[0-9]+)?)\s*元/g;
const ANYNUM = /[0-9][0-9,]*(?:\.[0-9]+)?/g;
// 「同一個獲利期間」講的是估值窗口、不是「同一份獲利換個倍數」，所以不算情境詞
// （它會把「轉述美銀…15倍、目標265元」這種外部目標誤判成內部情境句）。
const SCEN_MARK = /同獲利|同一份獲利|同樣一份獲利|同窗|熊情境|牛情境|壓測|這份獲利/;
// 表格的「同窗 EPS」也以「元」結尾，但它不是價格。若下一個 cell 立刻
// 是倍數，這個元值就是 EPS；不能拿它去向前尋找上一列的倍數，否則會把
// 7.35／8.07 解析成「9 倍 × EPS」，而 9 其實來自前一段文字。
const looksLikeTableEpsCell = (sent, yuanEnd) =>
  /\|{2,}\s*[0-9][0-9,]*(?:\.[0-9]+)?\s*倍/.test(sent.slice(yuanEnd, yuanEnd + 48));
const tableEpsRow = (sent, yuanEnd) => {
  const m = sent.slice(yuanEnd).match(/^\|{2,}\s*([0-9][0-9,]*(?:\.[0-9]+)?)\s*倍\s*\|{3,}\s*([0-9][0-9,]*(?:\.[0-9]+)?)\s*元/);
  return m ? {multiple: num(m[1]), price: num(m[2])} : null;
};

// 區間句沒有把 EPS 另寫出來，但兩個端點各自有明確的倍數：
// 「11–14 倍的價格區間是 213.37–293.79 元，對收盤 240 元是 …」。
// 端點本身就是目標價，必須用同一端的倍數配對；不能拿最近的 14 倍
// 套到低端 213.37，也不能因為 EPS 沒另列就把這個自洽句判成情境錯誤。
const rangeEndpoint = (sent, yuanIndex, price) => {
  const re = /([0-9]+(?:\.[0-9]+)?)\s*[–-]\s*([0-9]+(?:\.[0-9]+)?)\s*倍[^。；]{0,24}?價格區間是\s*([0-9][0-9,]*(?:\.[0-9]+)?)\s*[–-]\s*([0-9][0-9,]*(?:\.[0-9]+)?)\s*元/g;
  for (const m of sent.matchAll(re)) {
    const low = num(m[3]);
    const high = num(m[4]);
    if (Math.abs(price - low) <= 0.005 || Math.abs(price - high) <= 0.005) {
      const isLow = Math.abs(price - low) <= 0.005;
      const n = isLow ? num(m[1]) : num(m[2]);
      return {multiple: n, price, index: m.index, endpoint: isLow ? 0 : 1};
    }
  }
  return null;
};
// 句子已把 EPS 寫在倍數前時，這個局部宣告比全頁決選表更直接。
// 只看倍數前的短視窗，避免 JSON/HTML 攤平後同一個「句子」裡較早公司的 EPS 串進來。
const localDeclaredEps = (sent, multipleIndex) => {
  const lead = sent.slice(Math.max(0, multipleIndex - 48), multipleIndex);
  const m = lead.match(/(?:每股|EPS)\s*([0-9][0-9,]*(?:\.[0-9]+)?)\s*元?\s*(?:配|給|乘|×|x|X|\*)?\s*$/i);
  return m ? num(m[1]) : null;
};

// 百分比可能是營收年增、毛利率或估值空間。V9 只驗後者，不能把同表較早欄位的
// 15% 成長率拿來當「條件價÷收盤價−1」。正負號本身是估值表的強錨點；沒有符號時
// 必須在百分比附近明寫空間／報酬或「對…是／約／剩」。
const valuationPercentMatches = (tail) => [...tail.matchAll(/([+\-−]?[0-9]+(?:\.[0-9]+)?)\s*%/g)].filter((m) => {
  if (/^[+\-−]/.test(m[1])) return true;
  const lead = tail.slice(Math.max(0, m.index - 48), m.index);
  if (/(?:營收|獲利|EPS|毛利|營益|淨利).{0,12}(?:年增|成長|率)\s*$/.test(lead)) return false;
  return /(?:空間|報酬|上檔|下檔|剩|對.{0,18}(?:是|約))[^|]{0,12}$/.test(lead);
});

// 敏感度表的 owner 必須由表頭之前最近的公司名／代號決定，不能用表內待驗的空間%
// 去反推。公司簡稱（例如「華邦」）也接受，但仍以最近位置勝出。
const sensitivityOwner = (pre, rows = LOOKUP()) => {
  let hit = null;
  for (const r of rows) {
    const aliases = [r.name, r.code];
    if (r.name.endsWith('電') && r.name.length > 2) aliases.push(r.name.slice(0, -1));
    for (const token of aliases) {
      const at = pre.lastIndexOf(String(token));
      if (at >= 0 && (!hit || at > hit.at || (at === hit.at && String(token).length > hit.token.length)))
        hit = {row: r, at, token: String(token)};
    }
  }
  return hit?.row || null;
};

const sensitivityRowValid = ({eps, multiple, price, pct, base}) =>
  Math.abs(eps * multiple - price) <= multiple * 0.005 + 0.005 + 1e-9 &&
  Math.abs((price / base - 1) * 100 - pct) <= 0.065;
// 小型 parser fixtures：一組驗證視陽區間兩端各自配對，另一組驗證表格 EPS
// 不會被誤當價格；錯的端點與真正的試算價格則必須維持原本語義。
const FIXTURES = JSON.parse(fs.readFileSync(P('check-valuation-units.fixtures.json'), 'utf8'));
for (const f of FIXTURES) {
  checks++;
  if (f.kind === 'range') {
    const got = rangeEndpoint(f.sent, 0, f.price);
    const ok = f.expectNull ? got === null : got && got.multiple === f.multiple;
    if (!ok) bad('V9_FIXTURE', `${f.id}：range parser 結果不符預期`);
  } else if (f.kind === 'table-eps') {
    const at = f.sent.indexOf(f.token);
    const got = at >= 0 && looksLikeTableEpsCell(f.sent, at + f.token.length);
    if (got !== f.isEps) bad('V9_FIXTURE', `${f.id}：table cell parser 結果不符預期`);
    if (f.expected) {
      const row = at >= 0 && tableEpsRow(f.sent, at + f.token.length);
      const valid = row && Math.abs(num(f.token.replace('元', '')) * row.multiple - row.price) <= row.multiple * 0.005 + 0.005;
      if (valid !== f.expected.valid) bad('V9_FIXTURE', `${f.id}：table arithmetic parser 結果不符預期`);
    }
  } else if (f.kind === 'self-contained') {
    const multAt = f.sent.indexOf(`${f.multiple}倍`);
    const eps = localDeclaredEps(f.sent, multAt);
    const valid = eps !== null && Math.abs((eps * f.multiple / f.base - 1) * 100 - f.pct) <= 0.065;
    if (valid !== f.valid) bad('V9_FIXTURE', `${f.id}：句內算式驗算結果不符預期`);
  } else if (f.kind === 'percent-role') {
    const got = valuationPercentMatches(f.tail).map((m) => num(m[1]));
    if (JSON.stringify(got) !== JSON.stringify(f.expected)) bad('V9_FIXTURE', `${f.id}：百分比語意分類不符預期（${JSON.stringify(got)}）`);
  } else if (f.kind === 'sensitivity-owner') {
    const owner = sensitivityOwner(f.pre);
    if (owner?.code !== f.code) bad('V10_FIXTURE', `${f.id}：敏感度表 owner 應為 ${f.code}，實為 ${owner?.code || 'null'}`);
  } else if (f.kind === 'sensitivity-row') {
    const valid = sensitivityRowValid(f);
    if (valid !== f.valid) bad('V10_FIXTURE', `${f.id}：敏感度列驗算結果不符預期`);
  } else {
    bad('V9_FIXTURE', `${f.id}：未知 fixture 類型`);
  }
}
const v9 = {pairs: 0, self: 0, by_table_eps: 0, by_table_price: 0, pct_checked: 0, exempt: 0};
for (const [doc, t] of Object.entries(TEXT)) {
 for (const sent of t.split(/[。；]/)) {
  // 視陽年度橋接表把 11／12.5／14 倍放在表頭，資料列再列三個價格；
  // 展平 HTML 後，單一價格前最近的倍數會誤抓成表頭最後一欄的 14 倍。
  // 這張表另由 map-visco 的逐列數值與百分比檢查負責，這裡跳過其展平歧義，
  // 不把正確的 19.3973×11=213.37 誤報成算式錯誤。
  if (/元大年度預估橋\|{2,}[0-9][0-9,.]*\|{2,}[0-9][0-9,.]*元/.test(sent) || /永豐年度預估橋\|{2,}[0-9][0-9,.]*\|{2,}[0-9][0-9,.]*元/.test(sent)) continue;
  const internal = SCEN_MARK.test(sent);
  const sentNums = [...sent.matchAll(ANYNUM)].map((x) => num(x[0]));
  for (const y of sent.matchAll(YUAN)) {
   const Pv = num(y[1]);
   if (!Pv) continue;
   // 外部券商目標價只作對帳，不能拿「目標價 ÷ 外部倍數」倒推教材自己的 EPS。
   // 這裡只略過「外部轉述／12個月目標」中的目標數字；同一句的本課內部基準仍照常驗算。
   const targetLead = sent.slice(Math.max(0, y.index - 20), y.index);
   const targetTail = sent.slice(y.index, y.index + y[0].length + 12);
   if ((/目標(?:價)?\s*$/.test(targetLead) || /元\s*目標/.test(targetTail)) && /外部轉述|外部報告|12個月目標/.test(sent)) continue;
   if (/[億萬]\s*$/.test(sent.slice(0, y.index))) continue; // 「803.45億元」不是股價
   const tableRow = tableEpsRow(sent, y.index + y[0].length);
   if (tableRow) {
    checks++;
    if (Math.abs(Pv * tableRow.multiple - tableRow.price) > tableRow.multiple * 0.005 + 0.005 + 1e-9)
     bad('V9', `${doc}｜表格 EPS ${Pv}×${tableRow.multiple}=${(Pv * tableRow.multiple).toFixed(2)}，但試算價格寫 ${tableRow.price}`);
    continue;
   }
   const lead = sent.slice(Math.max(0, y.index - 30), y.index);
   const bm = [...lead.matchAll(/([0-9][0-9,]*(?:\.[0-9]+)?)\s*倍/g)].pop(); // 最靠近的那個倍數
   const range = rangeEndpoint(sent, y.index, Pv);
   if (!bm && !range) continue;
   // 「40倍試算價｜對9/16收盤1,205元」中的 1,205 是欄名寫出的比較價，
   // 不是 40 倍目標價；真正目標在各資料列，交由其自己的數值／百分比檢查。
   if (!range && /倍[^|]{0,12}試算價\|+對[^|]{0,24}收盤[^|]*$/.test(lead)) continue;
   const N = range ? range.multiple : num(bm[1]);
   if (!N || N > 200 || N < 2) continue;
   const bAbs = range ? range.index : y.index - lead.length + bm.index;
   v9.pairs++;
   const dP = (y[1].split('.')[1] || '').length;
   const halfP = 0.5 * Math.pow(10, -dP);
   const impEps = Pv / N;
   const slack = 0.005 + halfP / N + 1e-9; // EPS 印到小數兩位 + 價格顯示捨入
   const selfEps = sentNums.find((v) => Math.abs(v - impEps) <= slack);
   const byEps = LOOKUP().find((r) => r.eps != null && Math.abs(impEps - r.eps) <= slack);
   const byPx = LOOKUP().find((r) => Math.abs(Pv - r.price) <= Math.max(0.6, r.price * 0.0006));
   // 句子自己用乘號宣告了被乘數（「17.94 × 12倍」「52.69元EPS×35倍」）。宣告過的算式
   // 不能走 exempt：那是文件自己承諾的乘法，算錯就是錯。後面那個「P元」可能是乘積，
   // 也可能是拿來比的現價（「52.69元EPS×35倍，對1,575元只剩17.08%」），兩種都接受，
   // 兩種都不是才紅。
   const decl = sent.slice(Math.max(0, bAbs - 20), bAbs)
    .match(/([0-9][0-9,]*(?:\.[0-9]+)?)\s*(?:元)?\s*(?:EPS)?\s*[×xX*]\s*$/);
   const declEps = decl ? num(decl[1]) : null;
   const localEps = range ? null : localDeclaredEps(sent, bAbs);
   let row = null, target = null, base = null;
   const ctx = () => sent.slice(Math.max(0, bAbs - 28), y.index + y[0].length + 10).trim();
   if (range) {
    // 這是價格端點本身，不需要再找一列 EPS；百分比仍會在下方由
    // `target / base - 1` 驗證，base 必須是句子裡的收盤價。
    v9.self++; target = Pv;
   }
   else if (localEps !== null || declEps !== null) {
    const statedEps = localEps ?? declEps;
    if (Math.abs(statedEps * N - Pv) <= N * 0.005 + halfP + 1e-9) {v9.self++; target = statedEps * N;}
    else if (byPx) {v9.by_table_price++; row = byPx; base = Pv; target = statedEps * N;}
    else {
     checks++;
     bad('V9', `${doc}｜${ctx()}：句子宣告 ${statedEps}×${N}=${(statedEps * N).toFixed(2)}，但印出 ${Pv}（${Pv} 也不是任何一列現價）`);
     continue;
    }
   }
   else if (selfEps !== undefined) {v9.self++; target = selfEps * N;}
   else if (byEps) {v9.by_table_eps++; row = byEps; target = impEps * N; base = byEps.price;}
   // eps 為 null 的 authority 列（勤誠：條件價不是單純 EPS×倍數，是情境橋接）用它
   // 自己宣告的條件價當期望值。若改用 null×N，期望值會靜默變成 0 而每一句都紅。
   else if (byPx) {v9.by_table_price++; row = byPx; base = Pv; target = byPx.eps == null ? byPx.target : byPx.eps * N;}
   else if (internal) {
    checks++;
    bad('V9', `${doc}｜${ctx()}：情境句 ${Pv}÷${N}=${impEps.toFixed(2)} 既不是這句話裡寫出來的每股，也不是決選表任何一列的 EPS；${Pv} 也不是任何一列現價`);
    continue;
   } else {v9.exempt++; if (process.env.V9_DUMP) console.error(`EXEMPT ${doc}｜${ctx()}｜${Pv}÷${N}=${impEps.toFixed(2)}`); continue;}
   checks++;
   const tail = sent.slice(y.index + y[0].length, y.index + y[0].length + (range ? 120 : 30));
   const pms = valuationPercentMatches(tail);
   const pm = range ? (pms[range.endpoint] || pms[0]) : pms[0];
   if (!pm) continue;
   if (base === null) {
    const nb = tail.slice(0, pm.index).match(/([0-9][0-9,]*(?:\.[0-9]+)?)\s*元/);
    if (nb) base = num(nb[1]); else if (row) base = row.price; else continue;
   }
   // 帶正負號的 % 要照號比。舊版一律取絕對值，所以「條件價低於現價」這種句子
   // （台燿 −3.02%、中砂 −27.39%）期望 −3.02 卻拿 +3.02 去比，永遠差兩倍而紅——
   // 反過來說，把 −3.02% 竄改成 +3.02% 也一樣看不出來。負空間是這堂課的主要教材
   // （「四因子全齊也可能已經反映在股價裡」），量不到它的 gate 是量錯東西。
   const signed = /^[+\-−]/.test(pm[1]);
   const R = signed ? num(pm[1]) : Math.abs(num(pm[1]));
   const want0 = (target / base - 1) * 100;
   const want = signed ? want0 : Math.abs(want0);
   const dR = (pm[1].split('.')[1] || '').length;
   checks++; v9.pct_checked++;
   if (Math.abs(want - R) > 0.5 * Math.pow(10, -dR) + 0.06)
    bad('V9', `${doc}｜${sent.slice(Math.max(0, bAbs - 28), y.index + y[0].length + pm.index + 8).trim()}：${target.toFixed(2)}÷${base}−1=${want0.toFixed(2)}%，印出 ${pm[1]}%`);
  }
 }
}
if (v9.pairs < 100) bad('V9', `只配出 ${v9.pairs} 組「倍數 × 價格」；教材裡有上百組，這條檢查失去覆蓋`);

// V10｜「N倍條件價」敏感度表：每一列的 EPS × 倍數 ＝ 條件價，條件價 ÷ 該檔現價 −1 ＝ 空間%
// 第六輪掃 V9 的 exempt 清單時挖出來的：華邦電那張可轉債稀釋敏感度表（四列 假設轉換價／
// 模擬股數／四季EPS／8倍條件價／空間%）**沒有任何一支 gate 碰過**——條件價那格沒有寫
// 「元」，V9 配不到；V1 只管決選表。表格算術照樣印給學員看。
//
// 這一條的第一版是 fail-open，要記下來：它拿「條件價 ÷ (1+空間%) 對不對得上某一列現價」
// 當**選列條件**，而那正是被測的值——mutant 一改，這一列就直接被 `continue` 掉，印出來
// 還是 PASS（N8／N9 就是這樣活下來的）。選列的錨點不能是被測的值。
//
// 改成兩個 mutation 碰不到的錨點來定位：
//   · 倍數 N 來自表頭的「N倍條件價」；
//   · 這張表掛在哪一檔，看表頭前最近的公司名／代號／明確簡稱。
// 兩個錨點定位完，這張表的每一列就是 fail-closed：算不出來要紅，不是跳過。
let v10Rows = 0;
for (const [doc, t] of Object.entries(TEXT)) {
 for (const hm of t.matchAll(/V10HEADER([0-9]+(?:\.[0-9]+)?)\s*倍條件價/g)) {
  const N = num(hm[1]);
  const pre = t.slice(Math.max(0, hm.index - 700), hm.index);
  const owner = sensitivityOwner(pre);
  if (!owner) {
   checks++;
   bad('V10', `${doc}｜「${N}倍條件價」敏感度表定位不到公司：表頭前沒有可辨認的公司名、代號或明確簡稱`);
   continue;
  }
  let rowsHere = 0;
  // 視窗要在表格結束時停，不能一路吃到後面的散文（第一版吃進了智邦那段的
  // 3,077.72／+67.27%，六條全是誤報）。表格列很短，而且是連續的：開始收列之後
  // 碰到第一個不是列的東西就 break。
  for (const seg of t.slice(hm.index, hm.index + 1600).split(/\|{3,}/)) {
   const pm = seg.trim().length <= 140 ? seg.match(/([+\-−][0-9]+\.[0-9]+)\s*%/) : null;
   if (!pm) {if (rowsHere) break; continue;}
   // 條件價 = % 前面**位置上**最後一個數字，EPS = 再前一個。用位置定位，改值不會讓它消失。
   const head = [...seg.slice(0, pm.index).matchAll(/[0-9][0-9,]*(?:\.[0-9]+)?/g)].map((x) => num(x[0]));
   if (head.length < 2) {if (rowsHere) break; continue;}
   const b = head[head.length - 1], eps = head[head.length - 2];
   const R = num(pm[1]);
   rowsHere++; v10Rows++; checks += 2;
   if (Math.abs(eps * N - b) > N * 0.005 + 0.005 + 1e-9)
    bad('V10', `${doc}｜${owner.name} ${N}倍條件價表「${seg.trim().slice(0, 60)}」：${eps}×${N}=${(eps * N).toFixed(2)}，印出 ${b}`);
   const want = (b / owner.price - 1) * 100;
   const dR = (pm[1].split('.')[1] || '').length;
   if (Math.abs(want - R) > 0.5 * Math.pow(10, -dR) + 0.06)
    bad('V10', `${doc}｜${owner.name} ${N}倍條件價表「${seg.trim().slice(0, 60)}」：${b}÷${owner.price}−1=${want.toFixed(2)}%，印出 ${R}%`);
  }
  if (!rowsHere) {checks++; bad('V10', `${doc}｜「${N}倍條件價」表頭在，但一列都沒解析到；表格結構變了，這條檢查會靜默失去覆蓋`);}
 }
}

if(v10Rows<12) bad('V10',`only ${v10Rows} sensitivity rows found; expected at least four rows on master/private/after-class`);
// V11｜三把尺課後操作卡的公開基準數字。這些數字故意由主稿的
// rulerAuthority 結構化欄位提供 authority；只檢查散文字串會讓 62.38、297.15、407
// 被改掉後仍然綠燈。authority 本身也驗算，然後要求當前可讀頁面逐一說出同一組數字。
const masterData=JSON.parse(fs.readFileSync(P('課堂主稿.json'),'utf8'));
const ruler=masterData.extensions?.find(x=>x.id==='three-rulers-walkthrough')?.rulerAuthority;
if(!ruler) bad('V11','three-rulers-walkthrough 缺少 rulerAuthority；估值操作卡沒有可追溯的數字權威');
else {
  const pe=ruler.pe, ps=ruler.ps;
  const peWant=(pe.eps_ttm*pe.multiple).toFixed(2);
  const pePct=((pe.condition_price/pe.comparison_price-1)*100).toFixed(2);
  const psWant=(ps.revenue_per_share*ps.multiple).toFixed(0);
  const peExpr=`${pe.eps_ttm.toFixed(2)}×${pe.multiple}＝${pe.condition_price.toFixed(2)}元`;
  const pePctExpr=`${pe.comparison_price}元約+${pe.change_pct.toFixed(2)}%`;
  const psExpr=`${ps.condition_price.toFixed(0)}元`;
  checks += 5;
  if(Math.abs(pe.condition_price-pe.eps_ttm*pe.multiple)>0.005) bad('V11',`PE authority ${peExpr} 不自洽`);
  if(Math.abs(pe.change_pct-(pe.condition_price/pe.comparison_price-1)*100)>0.01) bad('V11',`PE authority ${pePctExpr} 不自洽，應為 +${pePct}%`);
  if(Math.abs(ps.revenue_per_share-(ps.revenue_100m*100000000/ps.shares))>0.02) bad('V11',`PS authority 每股營收 ${ps.revenue_per_share} 不自洽`);
  if(Math.abs(ps.condition_price-ps.revenue_per_share*ps.multiple)>0.6) bad('V11',`PS authority ${psExpr} 不自洽，應約 ${psWant}元`);
  if(!Object.values(TEXT).some(t=>t.includes(peExpr)&&t.includes(pePctExpr))) bad('V11',`公開估值卡缺少凍結PE算式：${peExpr}、${pePctExpr}`);
  if(!Object.values(TEXT).some(t=>t.includes(psExpr)&&t.includes(`${ps.comparison_price.toLocaleString('en-US')}元現價`))) bad('V11',`公開估值卡缺少PS現價對照：${psExpr}、${ps.comparison_price.toLocaleString('en-US')}元現價`);
}

// V12｜候選 authority 自洽，而且現行可讀頁面逐列說出同一組數字。
// 沒有這一條，「+43.02%」這種數字只要在散文裡被改掉，V9 會把它歸進 exempt 然後印 PASS。
// 期望值一律由 candidateAuthority 推導，不是第二份硬編副本。
let v12Rows = 0;
for (const r of AUTH || []) {
 checks += 3; v12Rows++;
 // 情境列可以沒有 EPS，但不能沒有明寫的「基準空間」。否則 headline pct
 // 會被讀成基準預期；先前 eps=null 只跳過算術而仍增加 checks，形成 fail-open。
 if (!Number.isFinite(Number(r.baseSpacePct)) || !Number.isFinite(Number(r.baseConditionPrice)))
  bad('V12', `${r.name} 缺少 baseSpacePct/baseConditionPrice；headline pct 不能單獨充當基準空間`);
 if (r.eps == null && !/情境|上行|基準|外部|條件/.test(String(r.note || '')))
  bad('V12', `${r.name} 沒有 EPS，卻沒有在 note 宣告情境／條件口徑`);
 if (r.eps != null && Math.abs(r.eps * r.multiple - r.conditionPrice) > r.multiple * 0.005 + 0.005 + 1e-9)
  bad('V12', `candidateAuthority ${r.name} ${r.eps}×${r.multiple}=${(r.eps * r.multiple).toFixed(2)}，但 conditionPrice 寫 ${r.conditionPrice}`);
 const up = (r.conditionPrice / r.comparePrice - 1) * 100;
 if (Math.abs(up - r.pct) > 0.065)
  bad('V12', `candidateAuthority ${r.name} ${r.conditionPrice}÷${r.comparePrice}−1=${up.toFixed(2)}%，但 pct 寫 ${r.pct}%`);
 const baseUp = (Number(r.baseConditionPrice) / r.comparePrice - 1) * 100;
 if (Math.abs(baseUp - Number(r.baseSpacePct)) > 0.065)
  bad('V12', `candidateAuthority ${r.name} 基準 ${r.baseConditionPrice}÷${r.comparePrice}−1=${baseUp.toFixed(2)}%，但 baseSpacePct 寫 ${r.baseSpacePct}%`);
 if (r.tier !== 'core' && Number(r.baseSpacePct) > Number(r.pct) + 0.065)
  bad('V12', `candidateAuthority ${r.name} 的基準空間 ${r.baseSpacePct}% 不應高於 headline ${r.pct}%`);
 // 頁面上必須同時出現條件價與空間%，否則 authority 與學員看到的東西可以各走各的。
 const priceStr = r.conditionPrice.toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2});
 const priceAlt = String(r.conditionPrice);
 const pctStr = `${r.pct.toFixed(2)}%`;
 const shipped = ['分享教材/after-class.html', '奎叔完整備課-2026-09-15.html'];
 for (const doc of shipped) {
  const t = TEXT[doc] || '';
  if (!(t.includes(priceStr) || t.includes(priceAlt)) || !t.includes(pctStr))
   bad('V12', `${doc} 少了 ${r.name} 的條件價 ${priceStr} 或空間 ${pctStr}；五檔候選的數字沒有全部印到學員讀得到的頁面`);
 }
}
if (v12Rows < 5) bad('V12', `candidateAuthority 只驗到 ${v12Rows} 列；覆蓋縮小了`);

// ---- 結果 -------------------------------------------------------------------
const out = {
 result: fail.length ? 'FAIL' : 'PASS',
 checks,
 docs: Object.keys(TEXT).length,
 table_rows: TABLE.size,
 // 每條規則各自命中幾次。任何一條掉到 0，代表它的覆蓋沒了而不是「沒問題」，
 // 所以下面的 V2/V3 有各自的「一個都沒抓到就紅」。
 matched: {V2_triples: tripleSeen, V3_scenarios: scenSeen, V4_ps_pe: pspeSeen, V5_gap_claims: gapSeen, V5_no_example: gapNoExample, V9: v9, V10_table_rows: v10Rows, V12_authority_rows: v12Rows},
 failures: fail,
 notes,
 claim: '只驗「同一句話裡的數字彼此成立」與「敘述對得上主稿決選表」；不驗數字對不對得上外部來源、不驗版面、不驗發布',
};
console.log(JSON.stringify(out, null, 1));
if (fail.length) {
 console.error(`check-valuation-units FAIL：${fail.length} 條`);
 for (const f of fail) console.error('  - ' + f);
 process.exit(1);
}
