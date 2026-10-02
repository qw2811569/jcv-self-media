import fs from 'node:fs';
import {fileURLToPath} from 'node:url';

export const repriceInputPath=fileURLToPath(new URL('../../stock-reports/2026-09-15-wave-candidates/corpus/market-wide/q4-selection-20260917/proof-extension/r72-fixed-model-reprice-20260918.json',import.meta.url));
export const financialPbComparisonPath=fileURLToPath(new URL('../../stock-reports/2026-09-15-wave-candidates/corpus/market-wide/q4-selection-20260917/proof-extension/r103-financial-pb/comparison.json',import.meta.url));
const esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const number=x=>Number(x).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const pct=x=>(x>=0?'+':'')+number(x)+'%';
const labels={same_window_base:'同窗基準',same_window_cb_low:'同窗基準・含轉股',pb_comparable_base:'PB比較',r18_conditional_model:'季度條件試算',conditional_multiple_base:'倍數條件試算',conditional_sensitivity_base:'成長條件試算',external_target_bridge:'外部目標參考'};
export function repriceComparisonHTML(){
 const d=JSON.parse(fs.readFileSync(repriceInputPath,'utf8'));
 const financialPb=JSON.parse(fs.readFileSync(financialPbComparisonPath,'utf8'));
 const rows=d.models;
 if(rows.length!==33||new Set(rows.map(r=>r.code)).size!==33)throw Error('重估表必須完整涵蓋33個不重複代碼');
 for(const r of rows){if(r.new_price_date!=='2026-09-18(Fri)'||!(r.new_price>0))throw Error('重估價格日期或價格錯誤 '+r.code);if(r.target!==null&&Math.abs((r.target/r.new_price-1)*100-r.new_upside_pct)>1e-7)throw Error('重估公式不符 '+r.code);}
 const base=rows.filter(r=>['same_window_base','same_window_cb_low'].includes(r.kind)&&r.target!==null);
 const conditional=rows.filter(r=>r.target!==null&&!base.includes(r));
 const missing=rows.filter(r=>r.target===null);
 const byCode=Object.fromEntries(rows.map(r=>[r.code,r]));
 const kgi=byCode['2883'];
 const sameDatePb=financialPb.rows?.find(r=>r.code==='2882');
 if(!kgi||!sameDatePb||financialPb.price_date!=='2026-09-18(Fri)'||financialPb.subject?.code!=='2883'||Math.abs(kgi.target-sameDatePb.conditional_price)>1e-8)throw Error('2883 PB target must match R103 same-date 2882 comparison');
 const w=byCode['3231'],i=byCode['6213'],a=byCode['2345'],b=byCode['2344'];
 const qualifiers=base.filter(r=>r.new_upside_pct>=40);
 if(!(w.new_price>w.old_price&&i.new_price<i.old_price))throw Error('價格方向已改變，請重寫上課對照故事');
 const table=(group,hasTarget)=>'<div class="table-wrap"><table class="'+(hasTarget?'reprice-valued':'reprice-missing')+'"><thead><tr><th>公司</th><th>9/18收盤</th>'+(hasTarget?'<th>模型價格</th><th>價格空間</th><th>估值方式</th>':'')+'<th>下一步看什麼</th></tr></thead><tbody>'+group.map(r=>'<tr><td><b>'+esc(r.name)+'</b><br>'+r.code+'</td><td>'+number(r.new_price)+'</td>'+(hasTarget?'<td>'+number(r.target)+'</td><td><b>'+pct(r.new_upside_pct)+'</b></td><td>'+esc(labels[r.kind]||r.kind)+'</td>':'')+'<td>'+esc([...(r.q4||[]),...(r.gaps||[])].join('；')||'追蹤模型的交貨、利潤與股數假設是否實現')+'</td></tr>').join('')+'</tbody></table></div>';
 return `<p><strong>好公司，也要看你用多少錢買。</strong>緯創的模型價格仍是${number(w.target)}元；買價從${number(w.old_price)}元升到${number(w.new_price)}元，空間便從${pct(w.old_upside_pct)}縮到${pct(w.new_upside_pct)}。聯茂反過來：模型仍是${number(i.target)}元，股價從${number(i.old_price)}元降到${number(i.new_price)}元，空間由${pct(i.old_upside_pct)}擴到${pct(i.new_upside_pct)}。</p><p>聯茂這兩天為什麼跌？先查訂單、毛利或客戶進度有沒有改變；若獲利假設也變了，就要連模型價格一起重算。</p>`+
 '<div class="reading-diagram"><div class="story-chain"><div class="sc-node"><span class="sc-key">生意假設固定</span><span class="sc-val">沿用各模型的獲利與倍數</span></div><div class="sc-node"><span class="sc-key">換成週五收盤</span><span class="sc-val">2026-09-18(Fri)</span></div><div class="sc-node"><span class="sc-key">重新比較買價</span><span class="sc-val">模型價格 ÷ 收盤價 − 1</span></div></div></div>'+
 '<p>這次逐檔對照<strong>33家公司</strong>，涵蓋20個產業方向的代表股、原A／B八檔，以及既有補充模型；公司重複只算一次。'+(base.length+conditional.length)+'檔有價格試算，'+missing.length+'檔尚缺可採用的模型價格。這33檔是深入比較名單；全市場觀察器另涵蓋1,975檔，兩個數字代表不同工作範圍。</p>'+
 `<h3>先看同一獲利期間的基準模型</h3><p>獲利期間統一為${esc(d.earnings_window)}。這組目前${qualifiers.length}家達40%：${qualifiers.map(r=>esc(r.name)+' '+pct(r.new_upside_pct)).join('、')}；智邦${pct(a.new_upside_pct)}、聯茂${pct(i.new_upside_pct)}。華邦電把新可轉債全額轉股的低緣情境算進去，空間為${pct(b.new_upside_pct)}。</p>`+table(base,true)+
 '<h3>再看其他條件與外部目標</h3><p>以下把研究假設、PB比較及外部目標留在同一頁供對照；各列的算法不同，應先讀估值方式與條件，再看百分比。</p>'+table(conditional,true)+
 '<details class="operation"><summary>'+missing.length+'檔尚缺模型價格：仍保留追蹤</summary>'+table(missing,false)+'</details>'+
 '<p><b>上課怎麼講：</b>「我們挑的是故事正在變好、價格還留有空間的公司。這張表每換一次買價就得重算；股價先漲了一段，留給下一個買家的空間自然變少。」</p>'+
 '<p>這是模型價格與當日收盤的距離，股價能否在十月至十二月走到，要接著看交貨、獲利與買盤。課堂原有9月16日算例保留原日期，這張表專門呈現9月18日的新買價。</p>';
}

export const REPRICE_CSS=`#friday-reprice table{table-layout:auto;min-width:740px}#friday-reprice th,#friday-reprice td{overflow-wrap:normal;word-break:normal}#friday-reprice td:first-child,#friday-reprice th:first-child{min-width:94px;white-space:nowrap}#friday-reprice td:nth-child(2),#friday-reprice th:nth-child(2),#friday-reprice .reprice-valued td:nth-child(3),#friday-reprice .reprice-valued td:nth-child(4){white-space:nowrap;font-variant-numeric:tabular-nums}#friday-reprice .reprice-valued td:nth-child(5){min-width:90px}#friday-reprice td:last-child{min-width:260px}#friday-reprice .reprice-missing{min-width:560px}`;
