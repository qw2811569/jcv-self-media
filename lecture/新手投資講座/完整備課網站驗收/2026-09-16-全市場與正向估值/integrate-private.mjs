import fs from 'node:fs';import {parse} from '../../docs/self-media/node_modules/parse5/dist/index.js';
const c='docs/self-media/lecture/新手投資講座/',m='docs/self-media/stock-reports/2026-09-15-wave-candidates/corpus/market-wide/';
const file=c+'奎叔完整備課-2026-09-15.html',backup='.tmp/course-market-wide-20260916/private-v15-baseline.html';
if(!fs.existsSync(backup))fs.copyFileSync(file,backup);let s=fs.readFileSync(backup,'utf8');const f=JSON.parse(fs.readFileSync(m+'lesson-fragments.json','utf8'));
const base='https://34-80-207-76.sslip.io/invest-class/materials/';
function walk(n){return[n,...(n.childNodes||[]).flatMap(walk)]}function find(id){const n=walk(parse(s,{sourceCodeLocationInfo:true})).find(n=>n.attrs?.some(a=>a.name==='id'&&a.value===id));if(!n)throw Error(id);return n;}
function inner(id,h){const l=find(id).sourceCodeLocation;s=s.slice(0,l.startTag.endOffset)+h+s.slice(l.endTag.startOffset)}
function original(id){const l=find(id).sourceCodeLocation;return s.slice(l.startTag.endOffset,l.endTag.startOffset)}
function append(id,h){inner(id,original(id)+h)}
const card=(title,time,body)=>`<div class="card-head"><h4>${title}</h4><span class="dur">${time}</span></div><div class="card-body">${body}</div>`;
inner('seg-framework',card('2 · AI需求緒論＋漲、缺、轉、財','7 分鐘 · 14:15–14:22',`<div class="script">${f.demand}</div><p class="note">需求→付款者→產品→台灣分工→毛利。漲價、缺貨、轉機、財報不用四項全有；同規格漲價和改賣高階產品分開講。</p>`));
inner('seg-wave',card('3 · 九月底至十二月：三條主線與挑戰者','13 分鐘 · 14:22–14:35',`<p class="lead">資料基準2026-09-15（星期二）。全市場1,975股、60個官方分類先觀察，再挑教學案例；主線不是市場前三名。散熱4分鐘、ASIC4分鐘、CCL3分鐘、挑戰者2分鐘。</p><div class="script">${f.lines}<h3>最後2分鐘：誰可能改變這個選擇？</h3><p>光聖、聯亞已有財報改善，光通訊不能再說只有故事；記憶體的漲價要拆到NOR、一般DRAM與HBM。全市場還看見金融與資訊服務的近期廣度；視陽有獲利成長，但外部估值價差不到40%。台積電和先進封裝仍是關鍵，ODM的緯穎也保留；課堂名額不是投資資格。</p><p>四大因素裡，這三條主要在「轉」與「財」，漲、缺逐項核，不為了湊滿四格添證據。</p></div><details class="qa"><summary>課後完整比較：16組案例與期內檢查</summary><div class="qa-body">${f.html.match(/<section id="wave-factor-matrix">[\s\S]*?<\/section>/)[0]}${f.why}</div></details>`));
inner('seg-handoff',`<h2>分桌交接：把研究假設變成可查的問題</h2>${f.selections}<p>每桌先說產品與付款者、最有依據的一個因素、正向價格或缺少的輸入、九月底至十二月檢查點，以及什麼結果會改判。老師協助核對同日期籌碼；前三檔仍有共同AI支出曝險。</p><p class="note">私人排練14:00開始，40＋10＋35＋10＝95分鐘，15:35交接；原公告14:00–16:30與90／60分工差5分鐘，現場可用兩次休息合計15分鐘接15:30，不能把95說成90。</p>`);
for(const [id,title] of [['seg-candidates','歷史估值卡與舊樣本：保留原假設供對照'],['seg-evidence','歷史30股與籌碼快照：不再作全市場選股範圍']]){const old=original(id);inner(id,`<h2>${title}</h2><p>當期研究以<a href="#seg-wave">三主線</a>、<a href="#seg-handoff">五張比較題</a>及<a href="${base}market-observer.html" target="_blank" rel="noopener">1,975股觀察器</a>為準。下面保留旧版日期、價格及原結論，便於對照，不是另一份現行名單。</p><details class="qa"><summary>展開歷史版本與當時的驗證界線</summary><div class="qa-body">${old}</div></details>`)}
append('seg-valuation',f.valuation);
append('seg-qa',`<details class="qa"><summary>這次新增：你提出的七個尖銳問題</summary><div class="qa-body">${f.qa}</div></details>`);
s=s.replace('當期強勢的散熱與ODM、分化的CCL、候補的記憶體NOR／一般DRAM與光通訊','散熱、ASIC、CCL三種獲利機制，並與光通訊、記憶體、金融及健康案例比較');
s=s.replace(/<p class="lead">十個領域已補齊角色[\s\S]*?台上不會逐區都講。<\/p>/,`<p class="lead">下面十張卡保留基本產業分工，不代表研究只涵蓋十領域。最新<a href="#wave-factor-matrix">16組具名案例</a>與<a href="${base}market-observer.html" target="_blank" rel="noopener">1,975檔全市场表</a>已加入ASIC、醫材、藥品、金融及資訊服務；舊卡的當期選股標籤撤下，按公司公告重新判斷。</p>`);
// Retain all original card content and archive bytes; remove superseded presentation labels.
s=s.replace(/<span class="mapstatus[^\"]*">[^<]*<\/span>/g,'');
s=s.replace("multiple:ENTRIES['tuc.pe.2027'],current:ENTRIES['6274.close']","multiple:ENTRIES['tuc.pe.2027'],current:1370");
s=s.replace('財測期間：2027年；原預設比較基準：2026-09-14(Mon)收盤','財測期間：2027年；原預設比較基準：2026-09-15(Tue)收盤1,370');
s=s.replace("pe=ENTRIES['tuc.pe.2027'], close=ENTRIES['6274.close']","pe=ENTRIES['tuc.pe.2027'], close=1370");
s=s.replace("pb:{kind:'PB',base:80,multiple:2,current:150,shares:5,","pb:{kind:'PB',base:25.28,multiple:1.59,current:38.15,shares:5,");
s=s.replace('全為虛構算術練習：BVPS 80元、PB 2倍、比較價150元。不是任何候選股的合理估值。','凱基2026-09-15交易所參考每股淨值25.28元，乘國泰同口徑PB1.59＝40.1952元；對38.15價差5.36%。這是同業條件比較，不是已核定合理價。');
s=s.replace('倍數與淨值只供計算練習，沒有公司或財報依據。可自行改成台燿實查BVPS 80.69元試算。','凱基財報普通股淨值26.71和交易所參考25.28口徑不同，不能混用。利潤、ROE、保險及資產品質不同，不保證同業倍數適用。');
s=s.replace("edited ? '自行修改的假設' : '虛構計算練習'","edited ? '自行修改的假設' : (p.kind==='PB'?'同業條件比較':'虛構計算練習')");
append('seg-sources',`<details class="qa" open><summary>全市場版新增來源與正算情境</summary><div class="qa-body">${f.html.match(/<section id="new-primary-sources">[\s\S]*?<\/section>/)[0]}</div></details>`);
s=s.replaceAll('全市场','全市場').replaceAll('旧版','舊版');
s=s.replaceAll('兩個明標假設的虛構例子','PB同業条件比較與PS明標假設的虛構例子').replaceAll('下面兩個範例都是虛構','PB已換成凱基同業條件比較；PS範例是虛構').replaceAll('PB｜虛構算術練習','PB｜凱基同業條件比較').replaceAll('當期強勢散熱與ODM','散熱、ASIC與CCL三條教學主線');
for(const id of ['outlook-source-intro','outlook-source-catalyst']){let h=original(id);h=h.replaceAll('緒論銜接當期觀察','原來源所用的歷史案例').replaceAll('最新市場快照','原30股歷史快照').replaceAll('五個具名觀察案例','舊版五個具名案例').replaceAll('當期主線','舊版教學主線');inner(id,h.replace('</summary>','</summary><p class="note">歷史來源判讀：以下保留原30股範圍與當時日期，最新全市場比較以本頁三主線及五張分桌比較題為準。</p>'));}
s=s.replace(/<p>PB 純練習：[\s\S]*?<\/p>/,'<p>PB這次用凱基當例子：交易所參考每股淨值25.28元，先用同日國泰同口徑PB1.59作條件比較，25.28×1.59＝40.1952元；對38.15元價差5.36%。凱基自己的獲利、ROE、保險及資產風險不一樣，因此這個倍數是待檢驗的同業條件，不是直接認定合理價。財報普通股淨值26.71與交易所參考25.28也不能混用。</p>');
s=s.replace('跟 1,410 元差很多','與2026-09-15收盤1,370元差很多');
s=s.replace(/<span class="badge maptag-[^\"]*">[\s\S]*?<\/span>/g,'<span class="badge">技術分工備查</span>');
s=s.replaceAll('条件','條件').replaceAll('外部模型重現','外部摘要重算');
let val=original('seg-valuation');
val=val.replace('首頁報價 1,410 元與顯示 PE 69.32','2026-09-14操作截圖的歷史首頁報價1,410元與顯示PE69.32');
val=val.replace('對 1,410 元收盤，空間 53.90%。','對2026-09-15收盤1,370元，精算2,168.10元空間58.26%；報導取整2,170元則是58.39%。');
val=val.replace('對1,410空間','對9/15的1,370空間').replaceAll('預期报酬','預期報酬');
val=val.replace('再看台燿：永豐研究的公開新聞摘要給','再看台燿：官方2026上半年EPS是12.40元；以下2027預估要另外驗成長怎麼發生，不能把半年的實績直接乘二當明年。永豐研究的公開新聞摘要給').replace('下面直接改數字試試看——','台燿20日／60日還原價變動是−11.33%／−27.89%，營運改善而價格尚未確認；30倍也未獨立證成同業或歷史依據。下面直接改數字試試看——');
inner('seg-valuation',val);
inner('overview',original('overview').replace('當期強勢的散熱與ODM、分化的CCL、候補的記憶體NOR／一般DRAM與光通訊','散熱、ASIC、CCL三條教學主線，加光通訊、記憶體及跨產業挑戰者'));
s=s.replaceAll('估值示例保留 2026-09-14(Mon) 原基準','當期比較2026-09-15(Tue)；歷史案例明標2026-09-14(Mon)').replaceAll('估值仍按9/14基準，兩份表不要混用','此歷史表保留原卡日期；當期比較另用2026-09-15，引用看各卡日期').replaceAll('原估值案例保留 2026-09-14(Mon) 基準','當期比較2026-09-15(Tue)；歷史案例明標2026-09-14(Mon)');
s=s.replace(/35分鐘三把尺與研究候選卡[^<]*?仍按[^<]*?2026-09-14[^<]*?基準[^<]*/g,'當期新比較（台燿、五張桌）用2026-09-15收盤；奇鋐元大歷史原稿與舊研究卡維持各自標示日期，不能互換');
s=s.replace('<a href="#seg-valuation">35分鐘三把尺</a>與<a href="#seg-candidates">研究候選卡</a>的目標價、EPS、估值空間仍按2026-09-14(Mon)收盤基準，原示例維持原始基準','當期<a href="#seg-valuation">三把尺</a>的台燿與五张比較題使用2026-09-15；奇鋐歷史重現與<a href="#seg-candidates">舊研究卡</a>維持各自明標的2026-09-14基準').replaceAll('五张','五張');
// Native Artifact must use hosted URLs, not local sibling assumptions.
s=s.replaceAll('href="market-observer.html"',`href="${base}market-observer.html"`);
fs.writeFileSync(file,s);console.log('Integrated private source, baseline preserved:',backup);
