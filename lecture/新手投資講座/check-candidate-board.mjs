import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {validateQualifierTerms, deriveSurfaceAnchors, anchorPresent, describeAnchors} from './qualifier-terms.mjs';

// 這兩個 env 只給 mutation harness 用。留成無條件覆寫，等於在出貨 gate 上開一個
// 「執行讀 A、gate 讀 B」的洞：誰設了它，這支 gate 就去驗一份不是 build 用的檔，
// 而且全綠。所以只接受指向暫存目錄的覆寫，其他一律 fail closed。
const mutationOverride=(name)=>{
 const value=process.env[name];
 if(!value) return null;
 const real=fs.realpathSync(value);
 const tmp=fs.realpathSync(os.tmpdir());
 if(!real.startsWith(tmp+path.sep)) throw new Error(`${name} may only point inside ${tmp} (mutation harness only); got ${real}`);
 return real;
};

const C=path.dirname(fileURLToPath(import.meta.url));
const lesson=JSON.parse(fs.readFileSync(mutationOverride('LESSON_MASTER_PATH') || path.join(C,'課堂主稿.json'),'utf8'));
const conditionPath=path.resolve(C,'../../stock-reports/2026-09-15-wave-candidates/corpus/market-wide/q4-selection-20260917/proof-extension/conditional-candidate-basket-20260918.json');
const condition=JSON.parse(fs.readFileSync(mutationOverride('CANDIDATE_BASKET_PATH') || conditionPath,'utf8'));
const proofDir=path.dirname(conditionPath);
const pecModelPath=path.join(proofDir,'pec-common-window.json');
const pecModel=JSON.parse(fs.readFileSync(pecModelPath,'utf8'));
const priceVerification=JSON.parse(fs.readFileSync(path.join(proofDir,'price-verification.json'),'utf8'));
const originalPrices=JSON.parse(fs.readFileSync(path.join(proofDir,'original-candidates-price-20260916.json'),'utf8'));
const r18Directions=JSON.parse(fs.readFileSync(path.join(proofDir,'r18-unmodeled-directions-20260918.json'),'utf8'));
const board=lesson.extensions?.find(x=>x.id==='candidate-board');
if(!board) throw new Error('candidate-board extension missing');
const strip=s=>String(s).replace(/<[^>]*>/g,' ').replace(/&[^;]+;/g,' ').replace(/\s+/g,' ').trim();
const html=String(board.html);
const text=strip(html);
const round2=value=>Math.round((Number(value)+Number.EPSILON)*100)/100;
const required=['緯創3231','技嘉2376','英業達2356','勤誠8210','創見2451','雙鴻3324','藥華藥6446','宏捷科8086'];
for(const name of required) if(!text.includes(name)) throw new Error(`candidate-board missing ${name}`);
for(const phrase of ['+47.05%','+23.97%','+64.21%','+15.38%','外部75／60.5','不能因營收大直接升級']) {
 if(!text.includes(phrase)) throw new Error(`candidate-board missing comparison evidence: ${phrase}`);
}
// 6446 is now backed by the canonical R77 common-window adapter. Bind the
// shipped row to that adapter's current base arithmetic, rather than retaining
// the superseded external +24.72% literal. This checks the model, price date,
// EPS×PE value, value/price return, and the nearby rendered board evidence.
const pecBase=pecModel.results?.base;
if(!pecBase || pecModel.price_date!=='2026-09-16(Wed)' || Number(pecModel.price)!==1205)
 throw new Error('6446 canonical adapter missing 2026-09-16 price basis');
if(Math.abs(Number(pecBase.value)-Number(pecBase.forward_eps)*Number(pecBase.pe))>1e-8)
 throw new Error('6446 canonical adapter value != EPS × PE');
const pecReturn=round2((Number(pecBase.value)/Number(pecModel.price)-1)*100);
if(Math.abs(pecReturn-round2(pecBase.upside_pct))>0.01)
 throw new Error(`6446 canonical adapter upside ${pecBase.upside_pct} != recomputed ${pecReturn}`);
const pecBoardStart=text.indexOf('藥華藥6446');
if(pecBoardStart<0) throw new Error('candidate-board missing 6446 canonical row');
const pecBoardWindow=text.slice(pecBoardStart,pecBoardStart+420);
const pecTarget=Number(pecBase.value).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g,',');
const pecReturnLabel=`${pecReturn<0?'−':'+'}${Math.abs(pecReturn).toFixed(2)}%`;
if(!pecBoardWindow.includes(pecTarget) || !pecBoardWindow.includes(pecReturnLabel))
 throw new Error(`candidate-board 6446 does not match canonical base ${pecTarget}/${pecReturnLabel}`);
for(const phrase of ['世芯-KY 3661','條件跨40%（倍數待對決）','+43.02%','不能只因它跨線就忽略倍數']) {
 if(!text.includes(phrase)) throw new Error(`candidate-board missing conditional ASIC challenger evidence: ${phrase}`);
}
if(condition.price_date!=='2026-09-16(Wed)' || condition.candidates?.length!==5) throw new Error('conditional candidate basket must contain five 2026-09-16 candidates');

// Prefer the strongest frozen receipt when the same ticker appears in more
// than one historical table.  The previous last-writer-wins merge allowed the
// R18 table to overwrite a FinMind-verified close and silently bypass the
// strongest source check.
const sourcePrices=new Map();
const sourcePriority={'r18-unmodeled-directions-20260918.json':1,'original-candidates-price-20260916.json':2,'price-verification.json':3};
const putSource=(code,value)=>{
 const key=String(code);
 const previous=sourcePrices.get(key);
 if(!previous || sourcePriority[value.source] > sourcePriority[previous.source]) sourcePrices.set(key,value);
};
for(const row of r18Directions.models || []) {
 const close=Number(row.close);
 if(row.ticker && Number.isFinite(close)) putSource(row.ticker,{close,source:'r18-unmodeled-directions-20260918.json',finmind_match:null});
}
for(const row of originalPrices.rows || []) {
 const close=Number(String(row.raw?.[8] ?? '').replaceAll(',',''));
 if(row.code && Number.isFinite(close)) putSource(row.code,{close,source:'original-candidates-price-20260916.json',finmind_match:null});
}
for(const row of priceVerification.rows || []) {
 if(row.code && Number.isFinite(Number(row.close))) putSource(row.code,{close:Number(row.close),source:'price-verification.json',finmind_match:row.finmind_match===true});
}
const PCT_TOKEN=/(\d+(?:\.\d+)?)(?:\s*[–—~～-]\s*(\d+(?:\.\d+)?))?\s*%/g;
const MULTIPLE_TOKEN=/(\d+(?:\.\d+)?)\s*倍/g;
const pctValues=s=>[...String(s).matchAll(PCT_TOKEN)].flatMap(m=>[m[1],m[2]]).filter(Boolean).map(v=>round2(parseFloat(v)));
const multipleTokens=s=>[...new Set([...String(s).matchAll(MULTIPLE_TOKEN)].map(m=>m[1]))];
const QUALIFIER_WINDOW=110;
// R42 試過把這條規則擴到整份主稿（估值附錄與 CB 敏感度表也印同一批數字）。要讓
// 那兩張表過關必須把視窗放到 160 並允許從 condition 取限定詞字，而那樣一放寬，
// bare-summary-sentence 那支 mutation 就活了——附近剛好有別的限定詞可以借。
// 所以規則只綁候選板這一面。附錄那兩張表本輪是逐一量過的（34/34 occurrences 都
// 帶限定詞，收據在 R42 報告），但它們**沒有 gate 綁**，這是誠實邊界不是已覆蓋。
const numberOrNull=value=>Number.isFinite(Number(value))?Number(value):null;
for(const row of condition.candidates) {
 const code=String(row.code);
 const source=sourcePrices.get(code);
 if(!source) throw new Error(`conditional basket price ${code} is not bound to a frozen price receipt`);
 if(Math.abs(Number(row.price)-source.close)>0.001) throw new Error(`conditional basket price ${code} ${row.price} != ${source.source} ${source.close}`);
 if(source.source==='price-verification.json' && source.finmind_match!==true) throw new Error(`conditional basket price ${code} lacks FinMind match`);
 const conditionPrice=numberOrNull(row.condition_price);
 const declaredSpace=numberOrNull(row.space_pct);
 if(conditionPrice===null || declaredSpace===null) throw new Error(`conditional basket ${code} needs numeric condition_price and space_pct`);
 const recomputed=round2((conditionPrice/Number(row.price)-1)*100);
 if(Math.abs(recomputed-round2(declaredSpace))>0.01) throw new Error(`conditional basket space_pct ${code} ${declaredSpace} != recomputed ${recomputed}`);
 const basePrice=numberOrNull(row.base_condition_price);
 const baseSpace=numberOrNull(row.base_space_pct);
 if(basePrice===null || baseSpace===null || !String(row.space_basis||'').trim())
  throw new Error(`conditional basket ${code} needs an explicit base_condition_price/base_space_pct/space_basis contract`);
 const recomputedBase=round2((basePrice/Number(row.price)-1)*100);
 if(Math.abs(recomputedBase-round2(baseSpace))>0.01) throw new Error(`conditional basket base_space_pct ${code} ${baseSpace} != recomputed ${recomputedBase}`);
 if(row.tier!=='core_base' && baseSpace>declaredSpace+0.01)
  throw new Error(`conditional basket base space ${code} ${baseSpace} must not exceed headline ${declaredSpace}`);
 const highPrice=numberOrNull(row.condition_price_high);
 const highSpace=numberOrNull(row.space_pct_high);
 if(highPrice!==null || highSpace!==null) {
  if(highPrice===null || highSpace===null) throw new Error(`conditional basket ${code} has incomplete high-range fields`);
  const recomputedHigh=round2((highPrice/Number(row.price)-1)*100);
  if(Math.abs(recomputedHigh-round2(highSpace))>0.01) throw new Error(`conditional basket high space_pct ${code} ${highSpace} != recomputed ${recomputedHigh}`);
 }
 const preCbPrice=numberOrNull(row.pre_cb_condition_price);
 const preCbSpace=numberOrNull(row.pre_cb_space_pct);
 if(preCbPrice!==null || preCbSpace!==null) {
  if(preCbPrice===null || preCbSpace===null) throw new Error(`conditional basket pre-CB fields incomplete ${code}`);
  const recomputedPreCb=round2((preCbPrice/Number(row.price)-1)*100);
  if(Math.abs(recomputedPreCb-round2(preCbSpace))>0.01) throw new Error(`conditional basket pre_cb_space_pct ${code} ${preCbSpace} != recomputed ${recomputedPreCb}`);
 }
 // 出貨措辭可以為了白話改寫，所以不再要求 HTML 逐字抄 space_label。但把逐字
 // 綁定整條拿掉之後，HTML 這一面的誠實度就一個 gate 都沒有了：R42 實測把條件表
 // 那一格改成裸的 <b>+41.13%</b>，本 gate 照樣 PASS，只有三支雜湊 gate 因為 bytes
 // 變了才紅——而那三支在正常改版重算雜湊之後就不會再紅。改成綁語義：
 //   a) 非 core 席的 headline 百分比至少要出現一次（否則下面的迴圈是空轉）；
 //   b) 它**每一次**出現，附近都必須有這一列 canonical space_label 自己帶的
 //      限定詞——另一個百分比、倍數假設或基準／上行／只在之類的字。
 // 限定詞只從 space_label 取，不從較寬的 condition 散文取：canonical 用來限定這
 // 個數字的那句話才算數。
 const renderedNumeric=`${declaredSpace >= 0 ? '+' : ''}${round2(declaredSpace).toFixed(2)}%`;
 if(!text.includes(String(row.code)) || (!text.includes(renderedNumeric) && !text.includes(String(conditionPrice))))
   throw new Error(`candidate-board missing conditional basket evidence for ${row.code} (${renderedNumeric})`);
 if(row.tier!=='core_base'){
  const headValue=round2(declaredSpace);
  const spaceLabel=String(row.space_label||'');
  // R43：qualifier_terms 是宣告，而印裸數字的是同一個作者。沒有反向對照時，宣告
  // ["41.13"]／["%"]／["1"] 三種都能讓下面那個視窗迴圈永遠命中（實測出貨板改成裸
  // 的 +41.13% 仍然 PASS）。validateQualifierTerms 會用「代碼＋headline」的裸
  // sentinel 反證每一個 term 是否真有鑑別力。下面那條「三種來源加起來不得為零」
  // 在 terms 至少一個的前提下永遠成立，是死碼，已移除。
  validateQualifierTerms({
   label:'conditional basket',
   code,
   spacePct:declaredSpace,
   spaceLabel,
   terms:Array.isArray(row.qualifier_terms)?row.qualifier_terms.map(term=>String(term)).filter(Boolean):[],
  });
  // R43：出貨面只認**推導出來的**數字與倍數 anchor。原本自由文字也能單獨滿足，
  // 實測把 3661 的 canonical 改成「條件+43.02%」／terms=["條件"]（真正的 25 倍
  // 假設整個消失），gate 仍然全綠——因為候選板上每個 43.02% 附近都有「條件」。
  // 文字是作者當場挑的，數字與倍數不是。
  const anchors=deriveSurfaceAnchors({label:'conditional basket',code,spacePct:declaredSpace,spacePctHigh:highSpace,spaceLabel});
  const headPattern=new RegExp(`(?<![\\d.])${headValue.toFixed(2).replace('.','\\.')}\\s*%`,'g');
  const occurrences=[...text.matchAll(headPattern)];
  if(occurrences.length===0)
   throw new Error(`candidate-board never prints ${code} headline space ${headValue.toFixed(2)}%; the qualifier rule would be vacuous`);
  for(const occurrence of occurrences){
   const window=text.slice(Math.max(0,occurrence.index-QUALIFIER_WINDOW),occurrence.index+QUALIFIER_WINDOW);
   if(!anchorPresent(window,anchors))
    throw new Error(`candidate-board prints ${code} ${headValue.toFixed(2)}% with no canonical anchor (${describeAnchors(anchors)}) nearby: …${window.trim()}…`);
  }
 }
 if(!row.condition || !row.next_check) throw new Error(`conditional basket missing auditable row ${code}`);
 if(!row.downside || !row.downside.trigger || !row.downside.impact || !row.downside.check) throw new Error(`conditional basket missing downside scenario ${code}`);
 if(code==='2376' && row.derivation!=='back_solved_from_external_target') throw new Error('技嘉外部目標的隱含倍數必須標示為回推，不得當成本輪選定倍數');
 if(Number(declaredSpace)<40 && !/未達|邊界|低於/.test(String(row.condition))) throw new Error(`conditional basket below-40% row ${code} lacks an explicit boundary label`);
 // ≥40% 的那一支以前完全沒被問過「這 40% 是基準還是上行情境」。勤誠的 41.13%
 // 要 H2 EPS 達 H1 的 1.5 倍才成立，基準只有 29.39%；技嘉的 40.00% 是外部目標
 // 回推。space_pct 只是 condition_price 的衍生值，單看它會把上行讀成基準——
}
for(const code of ['3231','2344','3661','2376','8210']) {
 const row=condition.candidates.find(x=>x.code===code);
 if(!row) throw new Error(`conditional basket missing auditable row ${code}`);
}
const firstTable=html.match(/<table>[\s\S]*?<\/table>/)?.[0]||'';
const rows=(firstTable.match(/<tr>/g)||[]).length-1;
if(rows!==8) throw new Error(`candidate-board expected 8 comparison rows in the first table, got ${rows}`);
console.log(JSON.stringify({result:'PASS',rows,conditional_rows:condition.candidates.length,required_companies:required.length,contract:'candidate prices and displayed spaces are recomputed from frozen receipts; conditional seats remain explicit and tiered'}));
