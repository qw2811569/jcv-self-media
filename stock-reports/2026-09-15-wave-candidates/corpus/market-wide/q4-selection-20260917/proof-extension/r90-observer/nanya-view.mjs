import fs from 'node:fs';
import crypto from 'node:crypto';
const r=new URL('../r89-nanya/',import.meta.url);
const research=JSON.parse(fs.readFileSync(new URL('research.json',r),'utf8'));
for(const s of research.sources){
 if(crypto.createHash('sha256').update(fs.readFileSync(new URL(s.file,r))).digest('hex')!==s.sha256)throw Error('Nanya source changed');
}
const f=research.financials['2026H1'];
const electronic=research.segments.rows.find(x=>x.name==='電子材料').h1_external_revenue;
const toYi=n=>(n/100000).toFixed(2);
const pct=(n,d)=>(n/d*100).toFixed(1);
const bar=(label,left,right,leftName,rightName)=>`<div class="nanya-bar"><h4>${label}</h4><div style="display:flex;height:28px;border:1px solid #38554b"><span style="display:block;background:#38554b;width:${pct(left,left+right)}%"></span><span style="display:block;background:#ddd6c5;flex:1"></span></div><p><b>${leftName} ${pct(left,left+right)}%</b> · ${rightName} ${pct(right,left+right)}%</p></div>`;
export function renderNanyaResearch(){return `<section id="nanya-research"><p class="eyebrow">公司研究補充 · 南亞 1303 · 2026 年上半年財報</p><h2>南亞的兩個獲利引擎</h2><p class="lead">一邊自己賣電子材料，一邊認列轉投資公司的獲利。看懂這兩種獲利來源，才能判斷改善能走多遠。</p><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr));gap:24px">${bar('賣出去的產品：合併營收',electronic,f.revenue-electronic,'電子材料','其他產品')}${bar('賺進來的錢：合併稅前獲利',f.nonoperating_income,f.operating_profit,'業外收益','本業營業利益')}</div><p>上半年營收 <b>${toYi(f.revenue)} 億元</b>，其中電子材料 <b>${toYi(electronic)} 億元</b>。稅前獲利 <b>${toYi(f.pretax)} 億元</b>，拆成營業利益 ${toYi(f.operating_profit)} 億元，加上業外收益 ${toYi(f.nonoperating_income)} 億元。</p><p>南亞科的投資收益就占 ${toYi(research.associates.nanya_technology.h1_recognized_investment_income)} 億元，約為南亞稅前獲利的 ${pct(research.associates.nanya_technology.h1_recognized_investment_income,f.pretax)}%。因此，電子材料的量價與南亞科的記憶體獲利，要分開追蹤。</p><p><b>接下來看：</b>電子材料升級與售價、南亞科投資收益、第四季投產計畫的爬坡。<b>估值重缺：</b>尚缺四季盈利與同窗口倍數，維持未進優先名單。</p><p class="note">兩張圖分母不同：左圖是營收，右圖是稅前獲利。部門稅前損益不當作營業利益率。</p><p class="note">來源：<a href="${research.sources[0].url}">南亞上半年財報</a>第6、58、68頁；<a href="${research.sources[1].url}">上半年法說簡報</a>第8、11、12、14頁。</p></section>`;}
