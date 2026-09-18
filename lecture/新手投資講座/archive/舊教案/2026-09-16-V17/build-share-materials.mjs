// Student exports use an explicit allowlist. Never publish the private source page.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { parse, parseFragment, serializeOuter } from '../../node_modules/parse5/dist/index.js';

const dir=path.dirname(fileURLToPath(import.meta.url));
const out=path.join(dir,'分享教材');fs.mkdirSync(out,{recursive:true});
const source=fs.readFileSync(path.join(dir,'奎叔完整備課-2026-09-15.html'),'utf8');
const dom=parse(source);
function find(n,id){if(n.attrs?.some(a=>a.name==='id'&&a.value===id))return n;for(const c of n.childNodes||[]){const v=find(c,id);if(v)return v;}}
function visit(n,fn){fn(n);for(const c of [...n.childNodes||[]])visit(c,fn);}
function remove(n){if(n.parentNode)n.parentNode.childNodes=n.parentNode.childNodes.filter(x=>x!==n);}
function pick(id){const n=find(dom,id);if(!n)throw Error(`missing source ${id}`);return structuredClone(n);}
const maps=['ai-server','packaging','hbm','pcb-ccl','abf','optical','heavy-electrical','2nm','cooling','passive'].map(x=>pick('map-'+x));
const links=JSON.parse(fs.readFileSync(path.join(dir,'課後延伸-產業來源.json'),'utf8'));
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
for(const n of maps){
 const id=n.attrs.find(a=>a.name==='id').value;
 if(!links[id]?.length)throw Error('No traceable sources for '+id);
 const more=parseFragment(`<details class="card-sources"><summary>這張卡的依據：點開原件核對</summary><ul>${links[id].map(x=>`<li><a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.label)}</a>：${esc(x.supports)}</li>`).join('')}</ul></details>`);
 for(const node of more.childNodes){node.parentNode=n;n.childNodes.push(node);}
}
for(const n of maps)visit(n,x=>{
 const cls=x.attrs?.find(a=>a.name==='class')?.value||'';
 if(cls.split(' ').includes('mapstatus'))remove(x);
});
const comparison=pick('selection-followup');
visit(comparison,n=>{if(n.nodeName==='#text')n.value=n.value.replaceAll('待釐清筆記','自己的研究筆記').replaceAll('老師備課與分桌比較底稿，不另加上半場時間','課後比較練習');});
const current=pick('ev-current');
visit(current,n=>{if(n.nodeName==='#text')n.value=n.value.replace('這是上面兩張表的隔日刷新版','這是本課採用的市場快照').replace('原示例維持原始基準','歷史示例維持原始基準');});
const matrix=pick('wave-factor-matrix');
let sources=pick('seg-sources');
visit(sources,n=>{
 if(n.attrs?.some(a=>a.name==='id'&&['srclist','new-primary-sources'].includes(a.value)))remove(n);
 if(n.nodeName==='#text')n.value=n.value.replaceAll('給主筆的精簡來源稿','延伸閱讀來源說明');
});
sources=parseFragment(`<section id="seg-sources"><h2>來源：先分清用途，再看適用日期</h2><div id="outlook-source-intro"><h3>人的需求、付款與供應鏈</h3><p><a href="https://www.microsoft.com/en-us/Investor/earnings/FY-2026-Q4/press-release-webcast" target="_blank" rel="noopener">微軟正式財報：付費席次</a>、<a href="https://www.microsoft.com/en-us/investor/events/fy-2026/earnings-fy-2026-q4" target="_blank" rel="noopener">同季法說：醫療應用與企業需求</a>。同公司兩份資料不是兩個獨立付款者；雲端整體收入不等於AI收入。十張分工卡各附自己的原件。</p></div><div id="outlook-source-catalyst"><h3>報價與近期事件</h3><p><a href="https://www.trendforce.com/presscenter/news/20260914-13235.html" target="_blank" rel="noopener">NOR各規格2026下半年展望</a>、<a href="https://www.nanya.com/tw/IR/16/%E6%96%B0%E8%81%9E%E7%A8%BF?IRId=13157" target="_blank" rel="noopener">南亞科公司合約公告</a>、<a href="https://money.udn.com/money/amp/story/11074/9741702" target="_blank" rel="noopener">雙鴻11–12月管理階層展望</a>。已發生的實績、公司的預期、媒體轉述分開讀；原報導全年或下半年漲幅不能改成從今天起再漲同樣幅度。</p></div><p><a href="#new-primary-sources">新主線與挑戰者的原件</a> · <a href="#valuation-source-register">每份外部估值來源與限制</a> · <a href="market-observer.html">全市場價格與財報快照</a></p></section>`).childNodes[0];
const exported=[...maps,sources];
for(const n of exported)visit(n,x=>{
 if(x.tagName==='script'||x.tagName==='input'||x.tagName==='textarea')remove(x);
 if(x.attrs)x.attrs=x.attrs.filter(a=>!a.name.startsWith('on'));
});
let extracted=exported.map(serializeOuter).join('\n');
// Links into non-exported private teaching blocks point to the public equivalent.
const redirects={'seg-wave':'outlook','seg-front40':'intro','seg-valuation':'valuation','seg-candidates':'valuation','seg-checklist':'practice','seg-reference':'industry-map','seg-memory':'memory-branch','seg-ccl':'map-pcb-ccl','seg-nanya':'chips','seg-eten':'chips','seg-map':'industry-map','seg-evidence':'ev-current'};
for(const [from,to] of Object.entries(redirects))extracted=extracted.replaceAll(`href="#${from}"`,`href="#${to}"`);
const challengePath=path.join(dir,'課後延伸-主線與挑戰者.html');
if(!fs.existsSync(challengePath))throw Error('Missing reviewed challenger section');
const challenge=fs.readFileSync(challengePath,'utf8');
const style=`:root{--ink:#283d39;--wine:#6b443a;--choc:#66503c;--muted:#63716a;--bg:#f5f3eb}*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:18px/1.85 system-ui,-apple-system,"Noto Sans TC",sans-serif}header,main,footer{max-width:1120px;margin:auto;padding:32px 24px}header{padding-top:60px}h1{font-size:clamp(32px,5vw,56px);line-height:1.35;max-width:850px}h2{font-size:29px;line-height:1.5}h3,h4{font-size:23px;line-height:1.5}a{color:#225f56;overflow-wrap:anywhere}nav{display:flex;flex-wrap:wrap;gap:10px}nav a,.pill{border:1px solid #c0cfc5;border-radius:30px;padding:7px 15px;text-decoration:none}section,.mapcard{background:#fffefa;border:1px solid #dddcca;border-radius:18px;padding:25px;margin:24px 0;scroll-margin-top:20px}.mapcard .mapblk{margin:14px 0}.mapblk>b{display:block;color:var(--wine)}summary{cursor:pointer;font-weight:700;line-height:1.65;padding:12px 0}details{margin:20px 0;border-top:1px solid #d9ddd6}details>div{padding:12px 0}.note,.badge{font-size:15px;color:var(--muted)}.tblscroll{overflow-x:auto;max-width:100%}table{border-collapse:collapse;width:100%;min-width:660px;font-size:16px}td,th{padding:12px;text-align:left;border-bottom:1px solid #d9ddd6;vertical-align:top}th{background:#edf1e8}.mapgrid{display:grid;grid-template-columns:1fr;gap:0}.flow{display:flex;gap:10px;flex-wrap:wrap}.flow b{padding:12px;background:#e8eee5;border-radius:10px}.lab{background:#edf1e8;padding:24px;border-radius:12px}.fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:16px}label{display:block}input,select,button{font:inherit;padding:10px;border:1px solid #9daea4;border-radius:7px;max-width:100%}input{width:100%}button{cursor:pointer;background:#234e43;color:white}output{display:block;font-size:24px;margin-top:20px}.warning{border-left:5px solid #a67338;padding-left:18px}.qa-body{font-size:inherit!important}.src-list{font-size:16px}footer{font-size:15px}@media(max-width:600px){header,main,footer{padding:22px 14px}section,.mapcard{padding:18px}body{font-size:17px}h2{font-size:25px}}@media print{nav,button{display:none}body{background:white}section,.mapcard{break-inside:avoid}}`;
const intro=`<section id="intro"><h2>先知道錢為什麼花出去</h2><p>人想把會議整理得更快、把程式錯誤找出來，或讓客服更快理解問題，才會願意付錢使用AI服務。服務背後要有運算、資料、連線、電力和冷卻。台灣的機會，是既有製造與整合能力，能否接住這些設備的新規格。</p><div class="flow"><b>人的工作需求</b><b>付費軟體／雲端</b><b>晶片與系統設備</b><b>台灣供貨與交付</b><b>售價扣成本後的獲利</b></div><p>這是用途與供應關係，不是每一家的付款路徑。雲端商買整櫃，不能把整櫃價格再加上裡面的每一個零件，當成第二筆新需求。</p><p>收入增加有三種不同原因：同樣東西賣更多、改賣更高規格、相同規格真的漲價。再看材料、良率、折舊及費用，才知道股東多賺多少。<a href="#outlook-source-intro">用途與價格屬性的原始依據</a></p></section>`;
const outlook=`<section id="outlook"><h2>九月底到十二月，哪個變化值得追？</h2><p>課堂用散熱、ASIC、CCL示範三種獲利機制，再與光通訊、記憶體、金融、資訊服務及醫療案例比較。近期價格已強、營運改善而價格未確認，都保留研究；這三條是教學主線，不是全市場前三名。</p><p>先問漲的是哪種價格、缺的是哪項產品、原本的生意在哪裡轉好、財報留下什麼證據，再問年底前哪一份新資料可能讓市場改判。</p></section>`;
const chips=`<section id="chips"><h2>籌碼讓你多問一個問題，不替你讀懂每個人的心</h2><p>分點集中買進、法人淨買與大額持股比例是不同資料。券商分點不是單一主力；小額戶不等於散戶，大額戶也不等於同一個人。把流量、持股存量、總股數變化和股價一起看，再回頭問產業理由是否成立。</p><p>南亞的本人案例是先看分點再研究塑化轉機；不能和做DRAM的南亞科混在一起。群創反彈是當時判斷與結果，不證明每次下跌都是主力洗盤。<a href="https://www.cmoney.tw/notes/note-detail.aspx?nid=178342" target="_blank" rel="noopener">CMoney集中度說明</a></p></section>`;
const valuation=`<section id="valuation"><h2>三把尺，要算出價格才有用</h2><p>先選適合公司的尺，再給假設範圍。以下全為<b>教學假設</b>，不是任何公司的財測或目標價；倍數越高不會讓公司自動更值得買。</p><div class="tblscroll"><table><tr><th>方法</th><th>正向計算</th><th>不能省的判斷</th></tr><tr><td>PE 本益比</td><td>相容期間EPS × PE</td><td>EPS是否正常化？同業成長與風險能否支持這個倍數？虧損時不硬套。</td></tr><tr><td>PB 股價淨值比</td><td>每股淨值 × PB</td><td>資產是否可回收？ROE與景氣能否改善？淨值不是清算保證價。</td></tr><tr><td>PS 股價營收比</td><td>年度營收 ÷ 相容股數 × PS</td><td>營收多不等於利潤多；主理人／代理人認列不同不能硬比。</td></tr></table></div><p>例如在<a href="https://tw.stock.yahoo.com/quote/6274.TWO/eps" target="_blank" rel="noopener">Yahoo台燿EPS</a>查歷史每股盈餘、<a href="https://tw.stock.yahoo.com/quote/6274.TWO/profile" target="_blank" rel="noopener">基本資料</a>核對股數／淨值、<a href="https://tw.stock.yahoo.com/quote/6274.TWO/revenue" target="_blank" rel="noopener">營收</a>查年度或月資料。歷史數字不是明年預估；未提供欄位回公司財報確認，股本換股數要先查面額與拆股，不能一律除以10。</p><div class="lab"><h3>把自己的假設放進去</h3><div class="fields"><label>尺<select id="measure"><option value="PE">PE</option><option value="PB">PB</option><option value="PS">PS</option></select></label><label><span id="base-label">預估EPS（元／股）</span><input id="base" type="number" min="0" step="any" value="10"></label><label>估值倍數<input id="multiple" type="number" min="0" step="any" value="20"></label><label>比較股價（元）<input id="price" type="number" min="0" step="any" value="180"></label></div><output id="value-result" aria-live="polite"></output><p id="value-stress"></p><p class="note">PS請先把「同年度營收÷相容股數」換成每股營收（元／股）再輸入，不能把億元直接填入。結果是條件式價格，不是預測必達；差距也不是保證報酬。</p></div></section>`;
const practice=`<section id="practice"><h2>課後只做一張能追蹤的研究卡</h2><ol><li>產品、付款者、供應鏈角色是什麼？</li><li>漲價／缺貨／轉機／財報，哪個有原件？哪個仍是推論？</li><li>下一份資料何時公布？可能改變哪個EPS或倍數假設？</li><li>用相同期間與口徑，比較原持股、候補與保留現金。</li><li>先記下何時降低信心，不等股價跌了才補理由。</li></ol><p>公司未公告法說日期時，就寫「待公告」，不要把申報期限當成法說日。12月完整營收與Q4獲利要到2027年後續公告，年底不能宣稱已驗完全年。</p></section>`;
const mapNames={'ai-server':'AI伺服器／ODM',packaging:'先進封裝',hbm:'HBM','pcb-ccl':'PCB／CCL',abf:'ABF載板',optical:'光通訊','heavy-electrical':'重電／電網','2nm':'2nm／廠務',cooling:'散熱',passive:'被動元件'};
const mapHtml=maps.map(serializeOuter).join('\n');
let html=`<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>課後產業研究室｜韭菜之聲 × 理財好望角</title><style>${style}</style></head><body><header><p>9月20日課後延伸 · 資料更新2026-09-16（星期三）</p><h1>把一個好故事，<br>查成能追蹤的投資判斷。</h1><p>課堂先懂脈絡，課後再看完整產業分工、原始依據與反例。行情快照截至2026-09-15（星期二）；每次要做新判斷，都要重新確認價格、公司進度和市場預期。</p><nav><a href="classroom.html">主講簡報</a><a href="market-observer.html">全市場觀察器</a><a href="#intro">需求怎麼來</a><a href="#outlook">年底觀察</a><a href="#challengers">誰可能超越</a><a href="#industry-map">十張產業卡</a><a href="#valuation">三把尺試算</a><a href="#seg-sources">查原件</a><button id="expand-all" type="button">展開全部依據與反例</button></nav></header><main>${intro}${outlook}${challenge}${chips}${valuation}<section id="industry-map"><h2>十張功能卡，按需要深入</h2><p>以下保留十張技術分工卡；當期16組比較與全市場觀察器在上方，這裡不是另一份選股名單。每張卡的事件和反例都要配合原件的日期閱讀。</p><nav>${maps.map(n=>{const id=n.attrs.find(a=>a.name==='id').value;return `<a href="#${id}">${mapNames[id.slice(4)]}</a>`}).join('')}</nav></section>${mapHtml}<section id="memory-branch"><h2>記憶體旁支：NOR與一般DRAM</h2><p>華邦的本課案例聚焦NOR，南亞科是一般DRAM；HBM也是DRAM架構但產品與市場不同。不能用HBM缺貨直接證明NOR漲價。要分別看規格、合約價、位元量、產品組合與毛利；報價上升還可能被量縮抵銷。</p><p><a href="#outlook-source-catalyst">NOR、DRAM價格與新約原件</a>。高容量NOR的2026下半年價格預估，不是從9月底再往後同幅上漲。</p></section><section id="ev-current"><h2>共同日期的全市場數據</h2><p><a href="market-observer.html">查1,975股、60個官方分類、5／20／60日價格與季度財報</a>。券商分點、法人流量與集保持股是另外的資料，不能用價格表代替。</p></section>${practice}${serializeOuter(sources)}</main><footer>韭菜之聲 × 理財好望角 · 課後研究教材。教學案例與有條件的估值，需配合自己的資金、期間及承受能力判斷。<a href="classroom.html">回主講簡報</a></footer><script>
document.getElementById('expand-all').addEventListener('click',e=>{const open=e.currentTarget.dataset.expanded!=='true';document.querySelectorAll('details').forEach(d=>d.open=open);e.currentTarget.dataset.expanded=String(open);e.currentTarget.textContent=open?'收合全部依據與反例':'展開全部依據與反例';});
const measure=document.getElementById('measure'),base=document.getElementById('base'),multiple=document.getElementById('multiple'),price=document.getElementById('price');
function calc(){document.getElementById('base-label').textContent={PE:'預估EPS（元／股）',PB:'每股淨值（元／股）',PS:'年度每股營收（元／股）'}[measure.value];const raw=[base.value,multiple.value,price.value],v=raw.map(Number),o=document.getElementById('value-result'),s=document.getElementById('value-stress');if(raw.some(x=>!x.trim())||v.some(x=>!Number.isFinite(x)||x<=0)||!Number.isFinite(v[0]*v[1])||!Number.isFinite(v[0]*v[1]/v[2])){o.textContent='請輸入三個大於零的有限數值；此算式不適用負值。';s.textContent='';return;}const target=v[0]*v[1];o.textContent='假設價格 '+target.toFixed(2)+' 元；相對比較股價 '+((target/v[2]-1)*100).toFixed(2)+'%';s.textContent='若每股基礎與倍數同時各下修20%，假設價格為 '+(target*.64).toFixed(2)+' 元，較原估值低36%。';} [measure,base,multiple,price].forEach(x=>x.addEventListener('input',calc));calc();
document.querySelectorAll('a[href^="#"]').forEach(a=>a.addEventListener('click',()=>{let n=document.getElementById(a.hash.slice(1));while(n){if(n.tagName==='DETAILS')n.open=true;n=n.parentElement;}}));
</script></body></html>`;
for(const [from,to] of Object.entries(redirects))html=html.replaceAll(`href="#${from}"`,`href="#${to}"`);
html=html.replaceAll('原估值卡','歷史算例').replaceAll('候選卡立隆電','立隆電案例');
html=html.replaceAll('产品','產品').replaceAll('两三','兩三');
html=html.replaceAll('這張表供備課與追問，包含在13分鐘段落內，不另外加時。','可用這張表對照公司下一次公告。')
 .replace(/這是本課採用的市場快照，只給[\s\S]*?歷史示例維持原始基準；/,'這是2026-09-15（星期二）的市場與籌碼快照；本頁另列的奇鋐歷史估值例子使用9月14日股價，兩者分開。')
 .replaceAll('可直接改寫進口條的四段','四条觀察線的需求與驗證').replaceAll('四条','四條')
 .replaceAll('若要講煤礦／工業革命的具體年份、統計或原書論點，回到Podcast已驗原研究逐項引用；本輪沒有重新驗那段歷史，不能加造數字。','歷史類比不提供任何個股的未來報酬證明。')
 .replaceAll('編輯注意：','來源判讀：')
 .replace(/<p>證據底稿：[\s\S]*?<\/p>/,'<p>上述來源逐項區分實績、公司展望與媒體引述；未取得原件的部分保留缺口。</p>');
html=html.replaceAll('光聖 3 月舊目標僅 19.50% 空間，未過 40% 門檻，但不能推論整個光通訊產業沒機會。','光聖的舊估值模型未更新，不能拿它判定今天的空間，更不能推論整個光通訊產業沒機會。')
 .replaceAll('9/14→9/15單日對照與失效點見<a href="#outlook">觀察主線段</a>展開的「完整數字與界線」。','後續改判條件見<a href="#challengers">主線與挑戰者</a>。')
 .replace(/表中 asOf 是該筆資料／報告本身的發布日期，不是本輪取用日；不同 asOf 代表不同日期、不同作者的估值，不是同日一致共識。/,'下列來源各有自己的發布日與適用期間；不能把不同日期的報告視為同日共識。');
html=html.replaceAll('本輪','這次研究').replaceAll('本稿','本頁').replaceAll('口條只需說','這裡要區分');
// Unknown private anchors never become broken public links.
const publicDom=parse(html);const ids=new Set();visit(publicDom,n=>{const a=n.attrs?.find(a=>a.name==='id');if(a)ids.add(a.value);});
visit(publicDom,n=>{const a=n.attrs?.find(a=>a.name==='href');if(a?.value.startsWith('#')&&!ids.has(a.value.slice(1)))throw Error('unmapped anchor '+a.value);});
const forbiddenTokens=['145917dc-6c65','archive-raw-html','pen-game-ops','初始持有量','localStorage','促成交','訂閱績效','file:///Users/','PRIVATE-SPEAKER-NOTES','DO-NOT-DEPLOY'];
const files={'after-class.html':html,'pen-market-game.html':fs.readFileSync(path.join(dir,'一支筆市場遊戲-投影版.html'),'utf8'),'classroom.html':fs.readFileSync(path.join(out,'classroom.html'),'utf8'),'market-observer.html':fs.readFileSync(path.join(out,'market-observer.html'),'utf8')};
const scans=Object.fromEntries(Object.entries(files).map(([name,body])=>{
 const hits=forbiddenTokens.filter(token=>body.includes(token));
 if(hits.length)throw Error('Private marker in '+name+': '+hits.join(', '));
 return [name,{sha256:crypto.createHash('sha256').update(body).digest('hex'),marker_scan:'PASS'}];
}));
fs.writeFileSync(path.join(out,'after-class.html'),html);
fs.writeFileSync(path.join(out,'pen-market-game.html'),files['pen-market-game.html']);
fs.writeFileSync(path.join(out,'source-manifest.json'),JSON.stringify({built_from:'奎叔完整備課-2026-09-15.html',private_source_sha256:crypto.createHash('sha256').update(source).digest('hex'),market_as_of:'2026-09-15',allowlisted_sections:exported.map(n=>n.attrs.find(a=>a.name==='id').value),files:scans,scan_scope:'All four public HTML files; marker scan supplements manual audience review and is not proof of absence of every possible private fact',public_files:Object.keys(files)},null,2)+'\n');
console.log('Built student materials; all four public files passed the declared marker scan.');
