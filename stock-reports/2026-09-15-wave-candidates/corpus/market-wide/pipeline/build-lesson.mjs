import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const course=path.resolve(root,'../../../../lecture/新手投資講座');
const read=n=>JSON.parse(fs.readFileSync(path.join(root,n),'utf8'));
const stocks=read('derived/stocks.json'), byCode=Object.fromEntries(stocks.map(r=>[r.code,r]));
const sourceCards=JSON.parse(fs.readFileSync(path.join(course,'課後延伸-產業來源.json'),'utf8'));
const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const pct=n=>n==null?'缺資料':`${n>=0?'+':''}${n.toFixed(2)}%`;
const link=(url,title)=>`<a href="${esc(url)}" target="_blank" rel="noopener">${esc(title)}</a>`;
const refs={
 asic:[{url:'https://www.guc-asic.com/upload/2026_07_30/8_20260730150613pzdzkmEKs3.pdf',label:'創意官方Q2法說'},{url:'https://mopsov.twse.com.tw/nas/STR/822720260820M001.pdf',label:'巨有官方法說'}],
 health:[{url:'https://www.viscovision.com.tw/tw/pdf/report/%E8%A6%96%E9%99%BD115Q2%E8%B2%A1%E5%A0%B1.pdf',label:'視陽官方H1財報'}],
 drugs:[{url:'https://handapharma.com/handa-oncology-receives-fda-final-approval-for-omcazio-cabozantinib-capsules/',label:'漢達產品核准公司公告'}],
 finance:[{url:'https://www.kgi.com/zh-tw/press/news-detail-content?dtlsrc=ce44e7f6813e4e76a4eacf65ef9388d8&id=dcd6f149394d4b54861f7014b2f6b02b',label:'凱基金控財務資訊'}],
 it:[{url:'https://www.zerone.com.tw/assets/upload/financial_statement/2295e088e65f7e428e062e0813a29dfe.pdf?45b5eb54580ca9081924e4eb',label:'零壹官方H1法說'}],
 plastic:[{url:'https://www.gppc.com.tw/gppc/Accounting_PDF/202602_1312_AI1_20260818_085921.pdf',label:'國喬H1官方財報'}],
 memory:[{url:'https://www.trendforce.com/presscenter/news/20260914-13235.html',label:'TrendForce NOR價格研究：下半年展望'}, {url:'https://www.nanya.com/tw/IR/16/%E6%96%B0%E8%81%9E%E7%A8%BF?IRId=13157',label:'南亞科合約公告'}]
};
const ledger=fs.readFileSync(path.join(root,'industry-claims.jsonl'),'utf8').trim().split('\n').map(JSON.parse);
for(const id of ['health-pei-fda-official','health-lotus-1h26-official','health-bora-2q26-official']){const r=ledger.find(x=>x.claim_id===id);if(!r?.url)throw Error(id);refs.drugs.push({url:r.url,label:r.entity+'官方公告／法說'});}
const aSources=read('asic-valuation-inputs.json').sources;
const cSources=read('cooling-ccl-valuation-inputs.json').sources;
const hSources=read('independent-challenger-inputs.json').sources;
const nSources=read('new-sector-inputs.json').sources;
const valuationRefs=[
 [aSources.guc_president.url,'創意：統一2027財測與8,600目標的媒體摘要'],
 [aSources.guc_ubs.url,'創意：瑞銀6,700目標的較低外部情境'],
 [aSources.pgc_broker.url,'巨有：8.13×28的未具名官股投顧摘要'],
 ...cSources.filter(x=>['3324-sellside-media','3324-consensus','6274-sinopac','6274-consensus'].includes(x.id)).map(x=>[x.url,x.support]),
 ...hSources.filter(x=>['6782-SELLSIDE-SECONDARY','6782-CONSENSUS-SECONDARY'].includes(x.id)).map(x=>[x.url,x.id==='6782-SELLSIDE-SECONDARY'?'視陽：永豐23.68×12.5公開摘要':'視陽：FactSet 249.5目標公開摘要'])
];
const valuationSources=`<details id="valuation-source-register"><summary>這些外部估值的原文、日期與不同看法</summary><p>媒體摘要不冒稱已取得完整券商模型；價格均改以2026-09-15（星期二）重算。來源日期、預估年度與到價期限是三件事。</p><ul>${valuationRefs.map(([u,l])=>`<li>${link(u,l)}</li>`).join('')}</ul><p>創意較低的瑞銀6,700目標，對6,035為+11.02%；不能只展示8,600。雙鴻摘要的2026 EPS25.2與已公告H1 EPS23.01、七月自結6.47之間存在待釐清處，不能自行改成年份或下半年數字；因此1,850只是低信心高情境。</p></details>`;
const groups=[
 ['散熱','3017 3324 3653','轉＋財','新平台增加每櫃散熱內容；交貨後能否多留毛利。','新平台認證、Q3營益；11–12月出貨高峰為管理階層展望。','map-cooling'],
 ['ASIC','3443 3661 8227','轉＋財','客製晶片設計案轉量產，各家案子與收入組合不同。','創意10月29日業績；量產服務毛利及費用；巨有業外拆分。','asic'],
 ['CCL','2383 6274 6213','轉＋財；部分漲缺','高速材料升級、部分一般料供給重分配；成本轉嫁後能否留下利潤。','Q3毛利、泰國既有產線爬坡；價格與成本差。','map-pcb-ccl'],
 ['光通訊／矽光子','6442 3163 3081 3363','轉＋財；公司分開','光互連解決距離與功耗問題，CPO只是其中一條路徑。','各家驗證、出貨和毛利；上詮Q4小量商轉為媒體轉述公司進度。','map-optical'],
 ['NOR／一般DRAM','2344 2337 2408','漲＋缺；財各自驗','規格需求與供給變化影響價格，不是HBM在台灣的替身。','Q4各規格合約價、位元出貨、庫存與毛利。','memory'],
 ['先進封裝','2330 3711 3583','缺＋轉；財拆部門','把晶粒與記憶體連成可工作的封裝，交付能力具有價值。','Q3製程及封裝展望；2027 LEAP成長不能提前算今年Q4。','map-packaging'],
 ['ODM','2382 3231 6669','轉＋財','整機整櫃交付增長，零件代採購也會改變營收口徑。','新平台驗收、毛利額及營益；緯穎必用配股調整後價格比較。','map-ai-server'],
 ['醫材／隱形眼鏡','6782','財；產品升級','日常視力與配戴需求，品牌與通路向製造商下單。','出貨、組合、產能消化；Q4和2027Q1擴產時程分開。','health'],
 ['藥品／CDMO','6446 1795 6472 6620','轉＋財各自不同','新適應症、學名藥通路、委託製造及授權是不同生意。','核准後商業供應與處方、廠房歲修及驗證、融資費用。','drugs'],
 ['金融','2883 2884','財；資產負債變化','利差、手續費、保險及投資收益各自影響獲利。','月獲利、OCI及淨值、保險契約、授信品質。','finance'],
 ['資訊服務','3029 6214 6148','轉＋財；事件另列','企業軟硬體採購、維運及資安，導入服務也有需求。','服务毛利與現金；專案驗收；精誠收購條件及換股對價。','it'],
 ['塑化','1303 1312 1326','轉；財拆期間','復工和產品利差可能帶來轉機，低基期不等於缺貨。','產品利差、稼動率及縮虧；國喬增資後股數。','plastic'],
 ['ABF載板','3037 8046 3189','轉；財個別驗','更複雜的晶片需要載板互連，技術開發與收入時點分開。','稼動及產品組合；2027、2028新廠不作2026Q4產能。','map-abf'],
 ['重電／電網','1519 1513 1514','需求與財','電網新增、汰換、韌性建設，接單與驗收有時差。','具名訂單、交付驗收、原料及工程成本。','map-heavy-electrical'],
 ['先進製程廠務','2404 6196 5536','轉＋財','廠房配套讓製程能運作，廠務收入依工程認列。','業主建廠、驗收及收款，不直接套台積電製程收入。','map-2nm'],
 ['被動元件','2472 2327 2492','轉＋財；漲缺分規格','不同電容等零件維持電路穩定，價格與需求分品種。','新產線認證、產品組合及毛利，不把名目產能當出貨。','map-passive']
].map(([title,codes,factors,mechanism,event,key])=>({title,codes:codes.split(' '),factors,mechanism,event:event.replaceAll('服务','服務'),sources:sourceCards[key]||refs[key],scope:'下列具名業務案例，非完整細族群成分股'}));
for(const g of groups){for(const code of g.codes)if(!byCode[code])throw Error('Missing company '+code);if(!g.sources?.length)throw Error('Missing sources '+g.title);}
fs.writeFileSync(path.join(root,'theme-cases.json'),JSON.stringify(groups,null,2)+'\n');

// Only the controlled prose sections become student material. Private timing stays private.
const narrative=fs.readFileSync(path.join(root,'course-narrative.md'),'utf8');
function chapter(start,end){const a=narrative.indexOf('## '+start);if(a<0)throw Error('Missing chapter '+start);const b=end?narrative.indexOf('## '+end,a+1):narrative.length;if(b<0)throw Error('Missing boundary');return narrative.slice(a,b);}
function inline(s){return esc(s).replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g,(_,t,u)=>`<a href="${u}" target="_blank" rel="noopener">${t}</a>`).replace(/\*\*([^*]+)\*\*/g,'<b>$1</b>');}
function prose(s){return s.trim().split(/\n\s*\n/).map(p=>{const m=p.match(/^(#{2,3}) (.*)$/s);return m?`<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`:`<p>${inline(p).replaceAll('\n','<br>')}</p>`;}).join('\n');}
const demand=prose(chapter('緒論：','三條主線：'));
const lines=prose(chapter('三條主線：','為何不是只講'));
const why=prose(chapter('為何不是只講','上台可用的'));
const qa=prose(chapter('上台可用的','五張分桌')).replace('上台可用的七個回答','你可能也想問的七件事');
const sources=prose(chapter('來源配對與課後追蹤'));

const catalog=groups.map(g=>`<details><summary>${esc(g.title)}｜${esc(g.factors)}</summary><p>${esc(g.mechanism)}</p><p><b>九月底至十二月：</b>${esc(g.event)}</p><div class="tblscroll"><table><thead><tr><th>公司</th><th>9月15日收盤</th><th>20日還原價變動</th><th>60日還原價變動</th><th>8月營收年增</th></tr></thead><tbody>${g.codes.map(c=>{const r=byCode[c];return `<tr><td>${esc(r.name)} ${c}</td><td>${r.close??'無有效成交價'}</td><td>${pct(r.windows['20'].provider_adjusted_change_pct)}</td><td>${pct(r.windows['60'].provider_adjusted_change_pct)}</td><td>${pct(r.revenue_aug_yoy_pct)}</td></tr>`;}).join('')}</tbody></table></div><p>${g.sources.map(x=>link(x.url,x.label)).join(' · ')}</p><p class="note">${esc(g.scope)}。角色相近不等於收入、客戶或風險相同；金融營收不與製造業直接比。</p></details>`).join('\n');

const comparison=[
 ['3443','ASIC','量產服務規模擴大；看毛利額能否蓋過費用。','統一轉述目標8,600元（+42.50%，預估2027 EPS214.5）；另有瑞銀2026-09-15目標6,700元（+11.02%）。兩份來源分開比較，不能拼接EPS與目標；倍數模型及到價期限未完整取得。','10月29日Q3報告，檢查交貨、毛利、費用與後續案子。'],
 ['3324','散熱','新平台液冷部件，Q2獲利曾季減，等待交付轉成毛利。','2027 EPS92.5×20＝1,850，+46.83%；同稿年度EPS25.2疑點未解，高情境信心低。凱基目標1,410（+11.90%）、FactSet1,353（+7.38%）並列。','Q3獲利及11–12月出貨高峰展望是否實現。'],
 ['6274','CCL','高階材料出貨、泰國既有產線效率與成本。','2027 EPS72.27×30＝2,168.10，對1,370為+58.26%；是外部假設，期限未證成兩三個月；FactSet另列2,032.5（+48.36%）。','Q3獲利、泰國產線爬坡與Q4交付；價格弱勢是否改變。'],
 ['6782','醫材','鏡片需求和產品組合，H1獲利已有成長。','2027 EPS23.68×12.5＝296，對231為+28.14%；不能沿用舊新聞的46%；FactSet另列249.5（+8.01%）。','新增產能是否被訂單消化，出貨與毛利是否延續。'],
 ['3029','資訊服務','企業IT採購與服務毛利增加，收入轉成多少利潤。','找到的舊外部目標116，已低於118.5；需要更新假設，不因產業較強就提高倍數。','專案驗收、服務毛利及現金收款；非精誠公開收購題材。']
];
const selections=`<section id="selection-followup"><h2>五張比較題：不同生意，用同一套問題查</h2><p>創意、雙鴻、台燿、視陽、零壹，是這次分桌比較的五個案例。它們不是全市場前五名；本輪尚無一檔充分證成兩三個月現股預期報酬40–50%。下表是外部目標對2026-09-15收盤的價差，不含到價機率與期限。前三家仍受共同AI設備支出影響。雙鴻用來對照價格已強與Q2獲利季減；零壹通路及服務的獲利率，不能直接跟醫材相比。</p><div class="tblscroll"><table><thead><tr><th>公司／角色</th><th>獲利理由</th><th>正向估值與價差</th><th>期內檢查</th></tr></thead><tbody>${comparison.map(([code,role,reason,value,event])=>`<tr><td>${esc(byCode[code].name)} ${code}<br>${role}</td><td>${reason}</td><td>${value}</td><td>${event}</td></tr>`).join('')}</tbody></table></div><p>金融、記憶體、聯茂、光通訊、漢達等仍在比較表。課堂名額不等於市場只有五個機會；看到更好的新證據，名單就應改。</p></section>`;

const valuation=`<section id="forward-examples"><h2>把來源的假設，正向算成價格</h2><p>先決定預估年度、獲利來源與倍數的理由，再乘出股價。下列同份報導裡的EPS與倍數可重算；外部假設不等於市場共同認定的合理價。台燿官方2026上半年EPS12.40元與下列2027全年72.27，是不同期間，還要查成長怎麼發生；30倍未獨立證成，20／60日還原價−11.33%／−27.89%也提醒我們價格尚未確認。</p><div class="tblscroll"><table><thead><tr><th>同來源情境</th><th>先算價格</th><th>9月15日收盤</th><th>價差</th><th>來源與限制</th></tr></thead><tbody><tr><td>台燿／永豐轉述，2027</td><td>72.27 × 30＝2,168.10</td><td>1,370</td><td>+58.26%</td><td>${link('https://health.ftvnews.com.tw/news/detail/2026804W0188','2026年8月4日公開摘要')}；目標期限未核</td></tr><tr><td>視陽／永豐轉述，2027</td><td>23.68 × 12.5＝296</td><td>231</td><td>+28.14%</td><td>${link('https://finance.ftvnews.com.tw/news/detail/2026824W0499','2026年8月24日公開摘要')}；當時46%非今日空間</td></tr><tr><td>巨有／未具名官股投顧轉述，2027</td><td>8.13 × 28＝227.64（報導取整230）</td><td>249.5</td><td>−8.76%</td><td>作者及期限未完整，僅作算式參考；獲利須拆業外</td></tr></tbody></table></div><p>創意外部8,600目標對6,035有42.50%價差；另有瑞銀6,700目標、價差11.02%，兩份來源分開讀。目前尚不能重現完整倍數模型；因此與上面能重算的情境分開。若只有最高情境超過40%，就把它叫最高情境，不把它改稱預期报酬。</p><p>也要看較低的外部估值：雙鴻1,353／1,410元只比現價高7.38%／11.90%，與1,850高情境差距很大；視陽另有249.5元目標，價差8.01%。台燿另有2,032.5元目標，價差48.36%。這些不同作者、日期及假設分開讀，不挑最高的當共識。</p><p>下一步是問：今年Q4哪個交付、報價或獲利變化，會讓市場更願意接受這份明年預估？第三季成績剛好符合既有預期，也可能不夠。相同EPS不變，估值倍數下降，價差仍會縮小。</p><p><b>壓力練習：</b>台燿同一外部情境若EPS及PE各少20%，價格為1,387.584元，對1,370只剩1.28%。20%是教學衝擊幅度，沒有宣稱是估出的下跌機率或最壞情境。</p></section>`;

const html=`<section id="challengers"><h2>這次從全市場看，再選講得清楚的公司</h2><p>研究製作於2026-09-16（星期三），價格統一截至2026-09-15（星期二）。上市櫃普通股母體1,975檔，包含缺價與新掛牌者；按兩市場官方分類分列60組。5／20／60日有效價格比較分別為1,924／1,917／1,927檔。</p><p>全量表觀察價格、成交活動、八月營收與Q1／Q2獲利；有線索不代表公司已完成深查。<a href="market-observer.html">開啟全市場觀察器：搜尋任何一檔、查看缺漏與同類比較 →</a></p><p>上市金融保險31檔，20日還原價中位數+10.34%、28檔上漲；上市資訊服務11檔，中位數+5.62%、9檔上漲。這些是原本30檔案例看不見的方向，已加入研究；不把近期強度當年底報酬保證。</p></section><section id="demand-chain">${demand}</section><section id="current-thesis">${lines}</section><section id="wave-factor-matrix"><h2>漲、缺、轉、財：16組具名案例與年底檢查點</h2><p>先看獲利機制，再看股價是否已反映。下表是有界的公司業務案例，不能相加成全市場細族群覆蓋率，也不是按強弱排列。全市場官方分類在觀察器內完整保留。</p>${catalog}</section><section id="competitive-case">${why}</section>${selections}${valuation}${valuationSources}<section id="seven-questions">${qa}</section><section id="market-evidence"><h2>這些數字能回答什麼</h2><p>主表為FinMind還原價格變動，不宣稱精確股利再投資總報酬；觀察器另列共同大盤與自身市場報酬指數的參考差、原始價敏感度與缺漏。兩端沒有實際成交價就不補零，拆股也不能當暴跌。營收快照在9月16日取得，沒有假裝全部數字在9月15日當下已知。</p><p>股價、法人買賣超、集保持股及券商分點是不同資料。這次沒有讀取付費籌碼K線帳號，不宣稱已驗每一檔的籌碼集中度；下半場用同一日期與資料定義，再查籌碼是否支持研究假設。</p></section><section id="new-primary-sources">${sources}</section>`;
fs.writeFileSync(path.join(course,'課後延伸-主線與挑戰者.html'),html.replaceAll('报酬','報酬'));
fs.writeFileSync(path.join(root,'lesson-fragments.json'),JSON.stringify({demand,lines,why,qa,selections,valuation:valuation+valuationSources,html},null,2)+'\n');
console.log(JSON.stringify({theme_case_groups:groups.length,unique_case_stocks:new Set(groups.flatMap(x=>x.codes)).size,teaching_comparisons:comparison.length,output:path.join(course,'課後延伸-主線與挑戰者.html')}));
