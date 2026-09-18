import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseFragment} from '../../node_modules/parse5/dist/index.js';

// Usage: node build-course-materials.mjs [--out /absolute/output] [--input /absolute/lesson.json]
const C=path.dirname(fileURLToPath(import.meta.url));
let lessonPath=path.join(C,'課堂主稿.json');let out=null;let requireFigures=false;let figureMode='inline';
const args=process.argv.slice(2);for(let i=0;i<args.length;i++){if(args[i]==='--out'&&args[i+1])out=path.resolve(args[++i]);else if(args[i]==='--input'&&args[i+1])lessonPath=path.resolve(args[++i]);else if(args[i]==='--require-figures')requireFigures=true;else if(args[i]==='--figures'&&args[i+1]){figureMode=args[++i];if(!['inline','link'].includes(figureMode))throw Error('--figures must be inline or link');}else throw Error('Usage: node build-course-materials.mjs [--out directory] [--input lesson.json] [--figures inline|link] [--require-figures]');}
const d=JSON.parse(fs.readFileSync(lessonPath,'utf8'));
// Refuse to overwrite a newer game handout with stale embedded resources.
await import('./sync-current-prep-game.mjs');
const game=JSON.parse(fs.readFileSync(path.join(C,'assets/pen-game-resources.json'),'utf8'));
const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
const validId=s=>/^[a-z][a-z0-9-]*$/.test(s);
const href=s=>/^(https?:\/\/|#[a-z][a-z0-9-]*$)/.test(String(s))?esc(s):null;
const allowed=new Set('p h2 h3 h4 h5 strong b em i ul ol li blockquote table thead tbody tr th td caption br hr a span div section aside details summary figure figcaption'.split(' '));
function clean(html){
 const fragment=parseFragment(String(html??''));
 function node(n){if(n.nodeName==='#text')return esc(n.value);if(!n.tagName)return (n.childNodes||[]).map(node).join('');if(['script','style','iframe','object','embed','form','input','textarea','button'].includes(n.tagName))return '';const content=(n.childNodes||[]).map(node).join('');if(!allowed.has(n.tagName))return content;let attrs='';for(const a of n.attrs||[]){if(a.name==='href'&&n.tagName==='a'){const link=href(a.value);if(link)attrs+=' href="'+link+'"'+(a.value.startsWith('http')?' target="_blank" rel="noopener noreferrer"':'');}else if(a.name==='class'&&/^[a-zA-Z0-9 _-]+$/.test(a.value))attrs+=' class="'+esc(a.value)+'"';else if(a.name==='id'&&validId(a.value))attrs+=' id="'+esc(a.value)+'"';else if(['colspan','rowspan'].includes(a.name)&&/^\d+$/.test(a.value))attrs+=' '+a.name+'="'+a.value+'"';}return '<'+n.tagName+attrs+'>'+content+(['br','hr'].includes(n.tagName)?'':'</'+n.tagName+'>');}
 return node(fragment);
}
const paragraph=s=>/<[a-z][^>]*>/i.test(String(s))?clean(s):String(s??'').split('\n').filter(Boolean).map(s=>'<p>'+esc(s)+'</p>').join('');

// ---- Controlled figures -------------------------------------------------
// Illustrations never travel through clean(): <img> stays off the sanitizer
// allowlist, so the only way a picture reaches a page is this closed set of
// structured fields. Anything that is not a plain local filename under
// FIGURE_DIR throws, which rejects traversal, absolute paths, remote URLs,
// data: and javascript: in one predicate instead of a blocklist.
const FIGURE_DIR=path.join(C,'assets/industry-ink');
const FIGURE_MAX_BYTES=700_000;
// The lesson JSON names root's canonical asset (e.g. cooling.png). Root also
// ships a same-image web JPEG, and this build keeps a smaller display copy in
// display/. Resolve smallest-usable-first so a page never carries a 3 MB
// original, and record which tier was actually used.
const FIGURE_TIERS=['display','web','original'];
let figureIndex=new Map();
try{
 const m=JSON.parse(fs.readFileSync(path.join(FIGURE_DIR,'image-manifest.json'),'utf8'));
 for(const e of Array.isArray(m)?m:[])if(e&&e.asset)figureIndex.set(e.asset,e);
}catch{/* the manifest is root's; its absence just means no web tier is declared */}
let displayIndex=new Map();
try{
 const m=JSON.parse(fs.readFileSync(path.join(FIGURE_DIR,'display/display-manifest.json'),'utf8'));
 for(const e of m.files||[])displayIndex.set(e.asset,e.file);
}catch{/* no display tier built yet */}
const FIGURE_NAME=/^[a-z0-9][a-z0-9-]*\.(png|jpe?g|webp)$/;
const FIGURE_MIME={png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp'};
const figureCache=new Map();const pendingFigures=new Map();const usedFigures=new Map();
function figureFile(asset){
 if(typeof asset!=='string'||!FIGURE_NAME.test(asset))throw Error('Figure asset must be a plain local file name under assets/industry-ink: '+JSON.stringify(asset));
 const resolved=path.resolve(FIGURE_DIR,asset);
 // Second, physical check: even a name that passes the pattern must still land
 // inside FIGURE_DIR after resolution (symlinked directory, odd normalisation).
 if(path.dirname(resolved)!==path.resolve(FIGURE_DIR))throw Error('Figure asset escapes assets/industry-ink: '+asset);
 return resolved;
}
function figureTier(asset){
 // Every candidate goes back through figureFile(), so a manifest entry cannot
 // smuggle in a path the declared-name rules would have rejected.
 const display=displayIndex.get(asset);
 if(display){const f=figureFile(path.posix.join('display',display).split('/').pop());const d=path.join(FIGURE_DIR,'display',path.basename(f));if(FIGURE_NAME.test(display)&&fs.existsSync(d))return {tier:'display',file:d,name:display};}
 const web=figureIndex.get(asset)?.web_asset;
 if(web&&FIGURE_NAME.test(web)&&fs.existsSync(figureFile(web)))return {tier:'web',file:figureFile(web),name:web};
 const original=figureFile(asset);
 if(fs.existsSync(original))return {tier:'original',file:original,name:asset};
 return null;
}
function figureData(asset){
 if(figureCache.has(asset))return figureCache.get(asset);
 figureFile(asset); // validate the declared name even when nothing is on disk
 const picked=figureTier(asset);
 let entry;
 if(!picked)entry={present:false,bytes:0,tier:null,file:null};
 else{
  const real=fs.realpathSync(picked.file);
  const dir=path.dirname(real);
  if(dir!==fs.realpathSync(FIGURE_DIR)&&dir!==path.join(fs.realpathSync(FIGURE_DIR),'display'))throw Error('Figure asset resolves outside assets/industry-ink: '+asset);
  const buffer=fs.readFileSync(real);
  if(!buffer.length)throw Error('Figure asset is empty: '+picked.name);
  if(buffer.length>FIGURE_MAX_BYTES)throw Error('Figure asset '+picked.name+' is '+buffer.length+' bytes, over the '+FIGURE_MAX_BYTES+' byte budget. Build a smaller display tier or lower the source size; the page must not carry a print-resolution original.');
  entry={present:true,bytes:buffer.length,tier:picked.tier,name:picked.name,file:picked.file,
   dataURI:'data:'+FIGURE_MIME[picked.name.split('.').pop()]+';base64,'+buffer.toString('base64'),
   linkPath:'assets/industry-ink/'+(picked.tier==='display'?'display/':'')+picked.name};
 }
 figureCache.set(asset,entry);return entry;
}
function figureHTML(spec,where,eager){
 if(!spec)return '';
 if(typeof spec!=='object'||Array.isArray(spec))throw Error('figure must be an object at '+where);
 const {asset,alt,caption}=spec;
 for(const key of Object.keys(spec))if(!['asset','alt','caption'].includes(key))throw Error('Unknown figure field '+key+' at '+where);
 if(typeof alt!=='string'||!alt.trim())throw Error('figure.alt is required and must describe the drawing at '+where);
 const entry=figureData(asset);
 usedFigures.set(asset,(usedFigures.get(asset)||0)+1);
 const figcaption=caption?'<figcaption>'+esc(caption)+'</figcaption>':'';
 if(!entry.present){
  // Do not pretend the illustration shipped. The page says so out loud and the
  // manifest records it; --require-figures turns this into a build failure.
  if(!pendingFigures.has(asset))pendingFigures.set(asset,[]);
  pendingFigures.get(asset).push(where);
  return '<figure class="ink figure-pending"><div class="figure-slot" role="img" aria-label="'+esc(alt)+'"><strong>插圖尚未產生：'+esc(asset)+'</strong><span>'+esc(alt)+'</span></div>'+figcaption+'</figure>';
 }
 const src=figureMode==='link'?esc(entry.linkPath):entry.dataURI;
 return '<figure class="ink"><img src="'+src+'" alt="'+esc(alt)+'"'+(eager?' decoding="sync"':' loading="lazy" decoding="async"')+'>'+figcaption+'</figure>';
}
if(!Array.isArray(d.sections)||!d.sections.length)throw Error('sections must not be empty');
const sectionIds=new Set();for(const s of d.sections){if(!validId(s.id)||sectionIds.has(s.id))throw Error('Invalid or repeated section id '+s.id);sectionIds.add(s.id);}
const observer='https://34-80-207-76.sslip.io/invest-class/materials/market-observer.html';
function refs(items,title='這一段的資料來源'){const valid=(items||[]).filter(x=>href(x.url));return valid.length?'<details class="sources"><summary>'+esc(title)+'</summary><ul>'+valid.map(s=>'<li><a href="'+href(s.url)+'" target="_blank" rel="noopener noreferrer">'+esc(s.label)+'</a></li>').join('')+'</ul></details>':'';}
const css=`
:root{--ink:#243d36;--green:#274b41;--wine:#813e46;--paper:#f7f5ef;--soft:#eceee5;--line:#d8d9ce;--muted:#616b62;--choc:#274b41;--sub:#616b62;--clay:#813e46}*{box-sizing:border-box}html{scroll-behavior:smooth;scroll-padding-top:24px}body{margin:0;background:var(--paper);color:var(--ink);font:18px/1.85 -apple-system,BlinkMacSystemFont,"Noto Sans TC","PingFang TC",sans-serif}a{color:var(--wine);text-underline-offset:4px;overflow-wrap:anywhere}button,input,textarea,select{font:inherit}button{border:1px solid var(--green);border-radius:6px;background:var(--green);color:white;padding:9px 16px;cursor:pointer}button.secondary{background:white;color:var(--green)}button:disabled{opacity:.4;cursor:default}button:focus-visible,a:focus-visible,summary:focus-visible,input:focus-visible,textarea:focus-visible,select:focus-visible{outline:3px solid #b87930;outline-offset:3px}main{max-width:1020px;margin:auto;padding:28px 36px 80px}header{border-bottom:2px solid var(--green);padding:0 0 24px;margin-bottom:24px}.eyebrow,.meta{font-size:14px;color:var(--muted);letter-spacing:.03em}h1{font-size:clamp(28px,4.3vw,44px);line-height:1.35;margin:8px 0 12px}h2{font-size:29px;line-height:1.45;margin:8px 0 18px}h3{font-size:23px;line-height:1.55;margin:28px 0 12px}h4,h5{font-size:20px;line-height:1.6;margin:22px 0 10px}p{margin:0 0 17px}strong{font-weight:750}nav{display:flex;gap:8px;flex-wrap:wrap;margin:18px 0}nav a{display:block;padding:6px 12px;border:1px solid var(--line);border-radius:4px;text-decoration:none;font-size:15px;background:white}article.lesson{border-top:1px solid var(--line);padding:28px 0 22px;scroll-margin-top:18px}.lead{font-size:21px;line-height:1.8;color:var(--green);margin-bottom:22px}.bodycopy{max-width:860px}.bodycopy p,.bodycopy li{overflow-wrap:anywhere}.bodycopy h2{font-size:25px}blockquote,.question,.bridge{border-left:4px solid var(--wine);background:#f0eae6;margin:22px 0;padding:16px 20px}blockquote p:last-child,.question p:last-child{margin-bottom:0}.question summary{font-weight:700}ul,ol{padding-left:1.4em}li{margin-bottom:8px}table{border-collapse:collapse;width:100%;font-size:16px;line-height:1.7}th,td{border-bottom:1px solid var(--line);padding:11px 12px;text-align:left;vertical-align:top;overflow-wrap:anywhere}th{background:var(--soft)}.table-wrap,.tblscroll{overflow-x:auto;max-width:100%;margin:16px 0}.table-wrap table{min-width:560px}.sources{font-size:14px;color:var(--muted);margin:20px 0}.sources summary{cursor:pointer}.sources ul{margin:10px 0}.sources li{overflow-wrap:anywhere}.operation{margin:22px 0;border:1px solid var(--line);padding:14px 18px;background:#fffdf7}.operation>summary{cursor:pointer;font-weight:650}.operation .card-head{display:flex;gap:12px;flex-wrap:wrap;align-items:center}.operation .dur,.note{font-size:14px;color:var(--muted)}.qa{border-top:1px solid var(--line);padding:14px 0}.qa summary{cursor:pointer;font-weight:650}.qa-body{padding-top:14px}.blk{padding:12px 15px;background:var(--soft);margin:18px 0}.lab{border:1px solid var(--line)}.pen-handout-line:empty{display:none}.tools{padding:24px;background:var(--soft);border-radius:8px}.calculator{background:white;border:1px solid var(--line);border-radius:6px;padding:20px;margin:16px 0}.calculator h3{margin:0 0 8px}.tag{font-size:13px;background:#ede6dc;padding:3px 8px;border-radius:3px;margin-left:8px;display:inline-block}.inputs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin:16px 0}.inputs label{font-size:14px;min-width:0}.inputs input{display:block;width:100%;min-width:0;margin-top:4px;padding:7px 8px;border:1px solid #9ba59b;border-radius:4px;color:var(--ink)}output{display:block;font-size:21px;line-height:1.65;margin:14px 0;min-height:2em}.notes textarea{display:block;width:100%;min-height:110px;padding:12px;border:1px solid #9ba59b;border-radius:6px;margin:12px 0}.notes select{max-width:100%;padding:8px}.saved-note{border-top:1px solid var(--line);padding:14px 0}.saved-note p{white-space:pre-wrap;overflow-wrap:anywhere}.saved-note small{color:var(--muted)}.status{font-size:14px;color:var(--muted)}footer{margin-top:36px;border-top:1px solid var(--line);padding-top:18px;font-size:14px;color:var(--muted)}[hidden]{display:none!important}.slide{min-height:0;padding:10px 0 4px;overflow-wrap:anywhere}.slide-body{display:grid;gap:0}.slide-body.has-figure{grid-template-columns:minmax(0,1.08fr) minmax(0,0.92fr);gap:clamp(18px,2.2vw,34px);align-items:start}.slide-body.has-figure .slide-copy{max-width:none}.slide-body.has-figure figure.ink{margin:0}.slide h2[tabindex="-1"]:focus{outline:none}.slide h2{font-size:clamp(26px,2.9vw,42px);margin:2px 0 12px}.slide .slide-copy{font-size:clamp(20px,1.95vw,29px);line-height:1.6;max-width:1040px}.slide .slide-copy p{margin:0 0 12px}.slide-copy h3{font-size:1em}.slide-controls{display:flex;align-items:center;justify-content:space-between;gap:14px;border-top:1px solid var(--line);padding-top:15px;position:sticky;bottom:0;background:var(--paper)}body.deck main{max-width:1280px;padding:14px 32px 8px}body.deck header{margin-bottom:10px;padding-bottom:8px}body.deck header h1{font-size:19px;margin:0}body.deck .meta{font-size:12px}.deck .sources{font-size:14px}.qa-list details{border-top:1px solid var(--line);padding:16px 0}.qa-list summary{cursor:pointer;font-weight:650}.qa-list .answer{padding-top:15px}.break{padding:17px 20px;background:var(--soft);margin:16px 0}.flow{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:18px 0;padding:14px 16px;background:#fffdf7;border:1px solid var(--line);border-radius:6px}.flow-step{border:1.5px solid var(--green);border-radius:5px;padding:7px 11px;font-size:15px;line-height:1.45;background:white}.flow-step.out{background:var(--green);color:white;font-weight:650}.flow-step.watch{border-color:var(--wine);border-style:dashed}.flow-op{color:var(--wine);font-weight:750;font-size:17px;padding:0 2px}.flow-cap{font-size:14px;line-height:1.7;color:var(--muted);margin:-6px 0 18px}.slide .flow{margin:10px 0;padding:10px 12px;gap:6px}.slide .flow-step{font-size:clamp(14px,1.25vw,19px);padding:5px 9px}.slide .flow-op{font-size:clamp(14px,1.25vw,19px)}@media(max-width:600px){.flow{gap:6px;padding:11px}.flow-step{font-size:14px;padding:6px 9px}}
figure.ink{margin:24px 0;padding:0}figure.ink img{display:block;width:100%;height:auto;max-width:760px;margin:0 auto;background:#f4edde;border:1px solid var(--line);border-radius:3px}figure.ink figcaption{margin:10px auto 0;max-width:760px;font-size:15px;line-height:1.7;color:var(--muted)}.stage-only{border-left:4px solid var(--green);background:#fffdf7;padding:16px 20px;margin:18px 0}.stage-only>strong{display:block;color:var(--green);margin-bottom:8px}.extension-summary{border:2px solid var(--green);background:#fffdf7;padding:16px 20px;margin:20px 0;font-size:1.05em}.after-class-detail{margin:18px 0;border:1px solid var(--line);background:#fffdf7}.after-class-detail>summary{cursor:pointer;padding:12px 16px;font-weight:650;color:var(--green)}.after-class-only{padding:0 18px 12px}.after-class-detail[open]>summary{border-bottom:1px solid var(--line)}.figure-pending .figure-slot{display:flex;flex-direction:column;gap:8px;justify-content:center;align-items:center;text-align:center;max-width:760px;min-height:180px;margin:0 auto;padding:24px;background:repeating-linear-gradient(135deg,#f4edde,#f4edde 9px,#ece3cf 9px,#ece3cf 18px);border:1px dashed #b64f39;border-radius:3px;color:#26241f}.figure-pending .figure-slot span{font-size:15px;line-height:1.7;color:var(--muted);max-width:52ch}.slide figure.ink img{max-width:100%;max-height:45vh;object-fit:contain}@media(min-width:601px) and (max-height:820px){.slide figure.ink img{max-height:41vh}.slide .slide-copy{font-size:clamp(20px,1.95vw,29px)}.slide .slide-copy p{margin:0 0 9px}.slide h2{font-size:clamp(24px,2.5vw,34px);margin:0 0 8px}.slide{padding:4px 0 2px}body.deck main{padding-top:6px}body.deck header{margin-bottom:5px;padding-bottom:4px}.slide-controls{padding-top:10px}}.slide figure.ink figcaption{max-width:none;font-size:clamp(14px,1.15vw,17px);line-height:1.55;margin-top:8px}
@media(max-width:600px){body{font-size:17px;line-height:1.8}main{padding:20px 18px 48px}h2{font-size:25px}h3{font-size:21px}.lead{font-size:19px}.inputs{grid-template-columns:1fr}.tools{padding:14px}.calculator{padding:16px}th,td{padding:9px 10px}.operation{padding:12px}.operation table{font-size:14px}.slide{min-height:0;padding:12px 0}.slide-body.has-figure{grid-template-columns:1fr;gap:14px}.slide .slide-copy{font-size:19px;line-height:1.7}.slide figure.ink img{max-height:40vh}.slide-controls{gap:8px}.slide-controls button{padding:7px 12px;font-size:15px}.slide-controls span{font-size:14px}blockquote,.question,.bridge{padding:13px 15px}nav{gap:6px}nav a{padding:5px 9px}}@media print{body{background:white;color:black}main{padding:0;max-width:none}nav,button,.notes,.slide-controls{display:none}article.lesson{break-inside:auto}.sources{font-size:11px}.slide{min-height:0;break-after:page}.slide[hidden]{display:block!important}details:not([open])>*:not(summary){display:none}}
`;
const calculators=d.calculators;
if(!Array.isArray(calculators)||calculators.length!==3||['pe','pb','ps'].some(id=>calculators.filter(c=>c.id===id).length!==1))throw Error('Three canonical calculators required');
for(const c of calculators)if(!['value','multiple','price'].every(k=>typeof c[k]==='number'&&Number.isFinite(c[k]))||c.value<0||c.multiple<0||c.price<=0)throw Error('Invalid calculator '+c.id);

function toolsHTML(){return '<section id="valuation-tools" class="tools"><h2>三把尺，自己動手算</h2><p>改一個數字，就看得到價格空間怎麼變。先選資料期間與比較依據，再輸入你接受的假設。</p>'+calculators.map(c=>'<section class="calculator" data-calculator="'+c.id+'"><h3>'+esc(c.title)+'<span class="tag">'+c.tag+'</span></h3><p class="meta">'+esc(c.caption)+'</p><div class="inputs"><label>'+esc(c.label)+'<input type="number" data-field="value" min="0" step="0.01" value="'+c.value+'"></label><label>'+c.unit+'（倍）<input type="number" data-field="multiple" min="0" step="0.01" value="'+c.multiple+'"></label><label>比較股價（元）<input type="number" data-field="price" min="0.01" step="0.01" value="'+c.price+'"></label></div><output aria-live="polite"></output><button class="secondary" data-reset type="button">恢復範例</button></section>').join('')+'</section>';}
const calcJS=`(()=>{document.querySelectorAll('[data-calculator]').forEach(card=>{const inputs=[...card.querySelectorAll('input')];const initial=inputs.map(i=>i.value);const output=card.querySelector('output');const format=n=>n.toLocaleString('zh-TW',{maximumFractionDigits:2,minimumFractionDigits:2});function update(){const values=inputs.map(i=>i.value.trim()===''?NaN:Number(i.value));const [value,multiple,price]=values;if(values.some(n=>!Number.isFinite(n))||value<0||multiple<0||price<=0){output.textContent='請填入完整數字；比較股價需大於 0。';return;}const target=value*multiple;const change=(target/price-1)*100;if(!Number.isFinite(target)||!Number.isFinite(change)){output.textContent='數字超出計算範圍，請調整輸入。';return;}output.textContent='依這組假設：'+format(target)+' 元｜相對股價 '+(change>=0?'+':'')+format(change)+'%';}inputs.forEach(i=>i.addEventListener('input',update));card.querySelector('[data-reset]').addEventListener('click',()=>{inputs.forEach((i,n)=>i.value=initial[n]);update();});update();});})();`;
function header(kind,privatePage=false){const update=privatePage?d.updated:String(d.updated??'').split('｜')[0];return '<header><div class="eyebrow">9 月 20 日・'+kind+'</div><h1>'+esc(d.title)+'</h1><div class="meta">候選比較價 '+esc(d.asOf)+' · 研究與講稿更新 '+esc(update)+'</div>'+(d.asOfNote?'<div class="meta">'+esc(d.asOfNote)+'</div>':'')+'</header>';}
function timing(){return '<section id="overview"><h2>今天怎麼走</h2><div class="table-wrap"><table><thead><tr><th>時間</th><th>分鐘</th><th>段落</th><th>帶走什麼</th></tr></thead><tbody>'+(d.timing||[]).map(t=>'<tr><td>'+esc(t.time)+'</td><td>'+esc(t.minutes)+'</td><td>'+esc(t.title)+'</td><td>'+esc(t.outcome)+'</td></tr>').join('')+'</tbody></table></div></section>';}
function section(s,privatePage){const isGame=s.id==='game';const id=isGame?'game':s.id;let body=clean(s.html||'');if(!privatePage)body=body.replace(/<aside class=\"speaker-cue\">[\s\S]*?<\/aside>/g,'');if(s.stageHtml){const spoken=clean(s.stageHtml);const cueTitles={sectors:'台上口條（先講這五個畫面）',chips:'台上口條（先講這三件事）','val-ps':'台上口條（先講這一個判斷）'};const spokenTitle=privatePage?(cueTitles[s.id]||'台上口條（先講這一段）'):'這一段的重點';const detailTitle=privatePage?'完整研究細節（課後／私人備課）':'完整研究細節（想深入再看）';body='<div class="stage-only"><strong>'+spokenTitle+'</strong>'+spoken+'</div><details class="after-class-detail"><summary>'+detailTitle+'</summary><div class="after-class-only">'+body+'</div></details>';}if(isGame){body+=(privatePage?'<p><button id="game-launch" type="button">開啟遊戲投影</button></p><details class="operation"><summary>遊戲完整操作與印件</summary>'+game.game+'</details>':'<p><a href="pen-market-game.html">重看一支筆市場遊戲</a></p>');}if(!privatePage)body=body.replace(/<aside class=\"speaker-cue\">[\s\S]*?<\/aside>/g,'');
return '<article class="lesson" id="'+id+'"><div class="meta">'+esc(s.time)+' · '+esc(s.minutes)+' 分鐘</div><h2>'+esc(s.title)+'</h2>'+(s.lead?'<p class="lead">'+esc(s.lead)+'</p>':'')+figureHTML(s.figure,'section '+s.id)+'<div class="bodycopy">'+body+'</div>'+(privatePage&&s.coach?'<details class="operation"><summary>講師控時備忘</summary><p>'+esc(s.coach)+'</p></details>':'')+(s.question?'<details class="question"><summary>'+esc(s.question)+'</summary><div class="answer">'+paragraph(s.answer||'')+'</div></details>':'')+(s.id.startsWith('val-')?'<p><a href="#valuation-tools">前往三把尺試算器，試改一個數字</a></p>':'')+refs(s.sources)+'</article>';}
function qa(){return (d.qa||[]).length?'<section id="questions" class="qa-list"><h2>課堂上可能接著問</h2>'+d.qa.map(x=>'<details><summary>'+esc(x.q)+'</summary><div class="answer">'+paragraph(x.a)+'</div></details>').join('')+'</section>':'';}
function extensions(privatePage){const items=(d.extensions||[]).filter(x=>x.audience!=='private'||privatePage);return items.length?'<section id="extensions"><h2>課後慢慢讀</h2>'+items.map(x=>(!privatePage&&x.publicSummary?'<div class="extension-summary">'+clean(x.publicSummary)+'</div>':'')+'<details class="operation" id="'+(validId(x.id)?x.id:'extension')+'"><summary>'+esc(x.title)+'</summary>'+figureHTML(x.figure,'extension '+x.id)+'<div class="bodycopy">'+clean(x.html)+'</div>'+(privatePage&&x.coach?'<details class="operation"><summary>講師補充說法</summary>'+paragraph(x.coach)+'</details>':'')+refs(x.sources)+'</details>').join('')+'</section>':'';}
function notes(){return '<section id="notes" class="notes"><h2>我的備課筆記</h2><label for="note-tag">記在哪一段</label> <select id="note-tag">'+d.sections.map(s=>'<option>'+esc(s.title)+'</option>').join('')+'</select><label for="note-text" class="meta">寫下要用自己的方式說的那一句</label><textarea id="note-text" placeholder="例如：先問大家上一次拍照翻譯，是在什麼地方。"></textarea><button id="note-add" type="button">存下筆記</button><p id="note-status" role="status" class="status"></p><div id="note-list"></div></section>';}
const noteJS=`(()=>{const key='kuishu-notes-20260915-v1';let notes=[];let storageOK=true;const status=document.getElementById('note-status');try{const old=JSON.parse(localStorage.getItem(key)||'[]');notes=Array.isArray(old)?old.filter(n=>n&&typeof n.text==='string'):[];}catch{storageOK=false;}function render(){const list=document.getElementById('note-list');list.replaceChildren();if(!notes.length){const p=document.createElement('p');p.className='meta';p.textContent='還沒有筆記。';list.append(p);}notes.slice().reverse().forEach(n=>{const row=document.createElement('article');row.className='saved-note';const small=document.createElement('small');small.textContent=String(n.tag||'筆記')+' · '+String(n.time||'');const p=document.createElement('p');p.textContent=n.text;row.append(small,p);list.append(row);});}render();status.textContent=storageOK?'筆記存在這台瀏覽器。':'目前讀不到瀏覽器儲存空間，筆記可先在本次頁面保留。';document.getElementById('note-add').addEventListener('click',()=>{const input=document.getElementById('note-text');const text=input.value.trim();if(!text){status.textContent='先寫一段筆記再儲存。';return;}notes.push({text,tag:document.getElementById('note-tag').value,time:new Date().toLocaleString('zh-TW',{hour12:false})});try{localStorage.setItem(key,JSON.stringify(notes));status.textContent='已存下筆記。';}catch{status.textContent='目前無法存入瀏覽器；這則筆記保留在本次頁面，請先複製。';}input.value='';render();});})();`;
function shell(title,body,js,cls=''){return '<!doctype html>\n<html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+esc(title)+'</title><style>'+css+'</style></head><body class="'+cls+'">'+body+(js?'<script>'+js+'</script>':'')+'</body></html>\n';}
function breakHTML(time,title,body){return '<aside class="break"><div class="meta">'+esc(time)+'</div><strong>'+esc(title)+'</strong><p>'+esc(body)+'</p></aside>';}
function reading(privatePage){const nav='<nav aria-label="閱讀段落">'+d.sections.map(s=>'<a href="#'+s.id+'">'+esc(s.title)+'</a>').join('')+'<a href="#valuation-tools">三把尺試算</a><a href="#questions">課堂問答</a><a href="#extensions">課後延伸</a>'+(privatePage?'<a href="#notes">筆記</a>':'')+'</nav>';const content='<main>'+header(privatePage?'奎叔備課':'課後講義',privatePage)+timing()+nav+d.sections.map(s=>(s.id==='val-start'?breakHTML('14:40–14:50','休息 10 分鐘','回來一起算公司現在的價格。'):'')+section(s,privatePage)).join('')+breakHTML('15:25–15:35','休息與分桌交接','帶著產業、估值與籌碼三個問題，15:35 接著跟分桌老師練習。')+toolsHTML()+qa()+extensions(privatePage)+'<section id="handoff"><h2>交給分桌老師，開始練習</h2>'+paragraph(d.handoff)+'</section>'+refs(d.sources,'完整資料來源')+'<p><a href="'+observer+'">查看全市場產業觀察表</a></p>'+(privatePage?notes():'')+'<footer>韭菜之聲 × 理財好望角 · 台股波段實戰課</footer></main>'+(privatePage?game.projection+game.projectionJS:'');return shell(d.title+(privatePage?'｜私人備課':'｜課後講義'),content,calcJS+(privatePage?noteJS+`document.getElementById('game-launch').addEventListener('click',()=>document.getElementById('pen-projection-btn').click());`:''));}
function deck(){
const ranges=[[0,3,'遊戲 → AI與生活 → 產業 → 籌碼'],[4,4,'休息10分鐘'],[5,9,'三把尺：查資料、算價格、改假設'],[10,10,'休息與交接']];
const overview=ranges.map(([a,b,label])=>'<p>'+esc(d.timing[a].time.split('–')[0]+'–'+d.timing[b].time.split('–')[1])+'｜'+esc(label)+'</p>').join('');
const slides=[{title:'今天怎麼走',time:d.timing[0].time.split('–')[0]+'–16:30 · 全程150分鐘',html:overview+'<p>'+esc(d.timing.at(-1).time.split('–')[1])+'–16:30｜理財好望角帶分桌實作</p>',figure:'',sources:[]}];for(const s of d.sections){if(s.id==='game'){slides.push({title:s.title,time:s.time,html:'<p>'+esc(s.lead||'用一支筆，體驗消息、價格與買賣。')+'</p><p><a href="pen-market-game.html" target="_blank" rel="noopener">開啟 15 分鐘市場遊戲</a></p>',figure:figureHTML(s.figure,'slide game',true),sources:[]});continue;}for(const [n,slide] of (s.slide||[]).entries()){const item=typeof slide==='string'?{html:slide}:slide;slides.push({title:item.title||s.title,time:item.time||s.time,html:paragraph(item.html),figure:figureHTML(item.figure,'slide '+s.id+'#'+(n+1),true),sources:item.time?[]:s.sources});}}
if(!slides.length)throw Error('No classroom slides');const content='<main>'+header('課堂投影')+slides.map((s,i)=>{const lead=/^\s*<h2[^>]*>[\s\S]*?<\/h2>/i.exec(s.html);const heading=lead?lead[0].replace(/^\s*<h2[^>]*>/i,'<h2 tabindex="-1">'):'<h2 tabindex="-1">'+esc(s.title)+'</h2>';const copy=lead?s.html.slice(lead[0].length):s.html;return '<section class="slide" data-slide '+(i?'hidden inert':'')+'><div class="meta">'+esc(s.time)+(lead?' · '+esc(s.title):'')+'</div>'+heading+'<div class="slide-body'+(s.figure?' has-figure':'')+'">'+'<div class="slide-copy">'+copy+'</div>'+(s.figure||'')+'</div>'+refs(s.sources)+'</section>';}).join('')+'<div class="slide-controls"><button id="previous" type="button">上一頁</button><span id="page-number" aria-live="polite"></span><button id="next" type="button">下一頁</button></div></main>';return shell(d.title+'｜課堂投影',content,`(()=>{const slides=[...document.querySelectorAll('[data-slide]')];let current=0;const prev=document.getElementById('previous');const next=document.getElementById('next');function show(n,focus=true){current=Math.max(0,Math.min(slides.length-1,n));slides.forEach((s,i)=>{s.hidden=i!==current;s.inert=i!==current;});prev.disabled=current===0;next.disabled=current===slides.length-1;document.getElementById('page-number').textContent=(current+1)+' / '+slides.length;if(focus){const heading=slides[current].querySelector('h2');if(heading){heading.tabIndex=-1;heading.focus({preventScroll:true});}window.scrollTo(0,0);}}prev.addEventListener('click',()=>show(current-1));next.addEventListener('click',()=>show(current+1));document.addEventListener('keydown',e=>{if(e.altKey||e.ctrlKey||e.metaKey||e.repeat||e.defaultPrevented||e.target.closest('input,textarea,select,summary,[contenteditable=true]'))return;if(e.target.closest('a,button')&&[' ','Enter'].includes(e.key))return;if(['ArrowRight','PageDown'].includes(e.key)){e.preventDefault();show(current+1);}if(['ArrowLeft','PageUp'].includes(e.key)){e.preventDefault();show(current-1);}});show(0,false);})();`,'deck');}
const outputs={'private.html':reading(true),'classroom.html':deck(),'after-class.html':reading(false)};
for(const [name,html] of Object.entries(outputs)){if(html.includes('**'))throw Error('Markdown emphasis leaked into generated HTML '+name);if(name!=='private.html'&&(/pen-game-ops|kuishu-notes|localStorage|pen-projection-html|秘密消息卡|講師控時備忘|speaker-cue/.test(html)))throw Error('Private material in public output '+name);
 // Every <img> must have come from figureHTML: a local asset path in link mode,
 // or an inline data: URI. Anything else means a picture reached the page
 // through free-text HTML, which is exactly what the sanitizer must prevent.
 for(const tag of html.match(/<img\b[^>]*>/gi)||[]){
  if(/\son[a-z]+\s*=/i.test(tag))throw Error('Inline event handler on an image in '+name+': '+tag.slice(0,120));
  const src=tag.match(/\ssrc="([^"]*)"/i)?.[1]||'';
  const ok=figureMode==='link'?/^assets\/industry-ink\/(display\/)?[a-z0-9][a-z0-9-]*\.(png|jpe?g|webp)$/.test(src):/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(src);
  if(!ok)throw Error('Unapproved image source in '+name+': '+src.slice(0,120));
 }const destination=out?path.join(out,name):name==='private.html'?path.join(C,'奎叔完整備課-2026-09-15.html'):path.join(C,'分享教材',name);fs.mkdirSync(path.dirname(destination),{recursive:true});fs.writeFileSync(destination,html);console.log(destination,Buffer.byteLength(html));}

// Keep the linked projection available for both temporary previews and real course exports.
const publicDir=out||path.join(C,'分享教材');
fs.copyFileSync(path.join(C,'一支筆市場遊戲-投影版.html'),path.join(publicDir,'pen-market-game.html'));
const digest=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const publicNames=['classroom.html','after-class.html','pen-market-game.html','market-observer.html'].filter(n=>fs.existsSync(path.join(publicDir,n)));
// In link mode the pictures are separate deploy artefacts, so they have to
// travel with the HTML and be hashed like any other public file.
const linkedFigures=[];
if(figureMode==='link'){
 for(const asset of usedFigures.keys()){
  if(pendingFigures.has(asset))continue;
  const entry=figureData(asset);
  const target=path.join(publicDir,entry.linkPath);
  fs.mkdirSync(path.dirname(target),{recursive:true});
  fs.copyFileSync(entry.file,target);
  linkedFigures.push(entry.linkPath);
 }
}
const figureReport=[...usedFigures.entries()].sort().map(([asset,uses])=>{const e=figureData(asset);return {asset,uses,present:e.present,tier:e.tier,rendered_file:e.present?path.relative(C,e.file):null,bytes:e.bytes,sha256:e.present?digest(e.file):null};});
const pending=[...pendingFigures.entries()].sort().map(([asset,places])=>({asset,places}));
fs.writeFileSync(path.join(publicDir,'source-manifest.json'),JSON.stringify({built_from:'課堂主稿.json',master_sha256:digest(lessonPath),market_as_of:d.asOf,market_as_of_note:d.asOfNote??null,figure_mode:figureMode,figures:figureReport,pending_figures:pending,files:Object.fromEntries(publicNames.concat(linkedFigures).filter(n=>fs.existsSync(path.join(publicDir,n))).map(n=>[n,{sha256:digest(path.join(publicDir,n))}])),audience:'Public sections explicitly rendered from named fields; private game operations and browser notes are separately rendered only in the private page'},null,2)+'\n');

for(const f of figureReport)console.log('figure',f.asset,f.present?'['+f.tier+'] '+f.rendered_file+' '+f.bytes+' bytes ×'+f.uses:'PENDING ×'+f.uses);
console.log('figure payload total',figureReport.reduce((a,f)=>a+f.bytes,0),'bytes across',figureReport.length,'illustrations; mode='+figureMode);
if(pending.length){
 console.log('PENDING FIGURES: '+pending.length+' of '+figureReport.length+' illustrations are not on disk yet; the pages render a visible placeholder and source-manifest.json lists them.');
 for(const f of pending)console.log('  '+f.asset+' ← '+f.places.join(', '));
 if(requireFigures){console.error('--require-figures: refusing to call this build complete while '+pending.length+' illustration(s) are missing.');process.exit(1);}
}
