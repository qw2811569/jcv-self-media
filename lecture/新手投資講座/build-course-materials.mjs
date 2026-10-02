import {writeR82YageoZerone} from '../../stock-reports/2026-09-15-wave-candidates/corpus/market-wide/q4-selection-20260917/pipeline/sync-r82-yageo-zerone.mjs';
import {syncR80Hantang} from '../../stock-reports/2026-09-15-wave-candidates/corpus/market-wide/q4-selection-20260917/pipeline/sync-r80-hantang.mjs';
import {syncR18Reprice} from '../../stock-reports/2026-09-15-wave-candidates/corpus/market-wide/q4-selection-20260917/pipeline/sync-r18-reprice.mjs';
import {INDUSTRY_R79_CSS} from './deck-industry-r79.mjs';
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import crypto from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseFragment} from '../../node_modules/parse5/dist/index.js';
// The projector's design system. It is a separate module because every rule in
// it is scoped to body.deck, and assertDeckScoped() below makes that a checked
// property of the build rather than a habit.
import {DECK_CSS,assertDeckScoped,classifySlide,annotateCopy} from './deck-design.mjs';
import {VALUATION_R69_CSS} from './deck-valuation-r69.mjs';
import {LAYOUT_R74_CSS,R74_POSITION_CSS} from './deck-layout-r74.mjs';
import {EDITORIAL_R69_CSS} from './deck-editorial-r69.mjs';
import {renderPhoneComparison,PHONE_COMPARISON_CSS,PHONE_FRAME_CSS} from './phone-comparison.mjs';
import {SELECTION_CSS} from './deck-selection-layout.mjs';
import {READING_DIAGRAM_CSS, readingDiagrams} from './reading-diagrams.mjs';
import {repriceComparisonHTML,repriceInputPath,REPRICE_CSS} from './reprice-comparison.mjs';
import {factorStatusHTML, scoreInputPath} from './factor-status-view.mjs';
import {scoreDirections,topWithTies} from '../../stock-reports/2026-09-15-wave-candidates/corpus/market-wide/pipeline/score-engine.mjs';
import {SCORE_CSS} from '../../stock-reports/2026-09-15-wave-candidates/corpus/market-wide/pipeline/score-view.mjs';

// Usage: node build-course-materials.mjs [--out /absolute/output] [--input /absolute/lesson.json] [--after-class-only] [--include-frozen]
const C=path.dirname(fileURLToPath(import.meta.url));
syncR18Reprice();
syncR80Hantang();
writeR82YageoZerone();
let lessonPath=path.join(C,'課堂主稿.json');let out=null;let requireFigures=false;let figureMode='inline';let afterClassOnly=false;let includeFrozen=false;
const args=process.argv.slice(2);for(let i=0;i<args.length;i++){if(args[i]==='--out'&&args[i+1])out=path.resolve(args[++i]);else if(args[i]==='--input'&&args[i+1])lessonPath=path.resolve(args[++i]);else if(args[i]==='--require-figures')requireFigures=true;else if(args[i]==='--after-class-only')afterClassOnly=true;else if(args[i]==='--include-frozen')includeFrozen=true;else if(args[i]==='--figures'&&args[i+1]){figureMode=args[++i];if(!['inline','link'].includes(figureMode))throw Error('--figures must be inline or link');}else throw Error('Usage: node build-course-materials.mjs [--out directory] [--input lesson.json] [--figures inline|link] [--require-figures] [--after-class-only] [--include-frozen]');}
if(afterClassOnly&&includeFrozen)throw Error('--after-class-only and --include-frozen are mutually exclusive');
if(!out&&!includeFrozen)afterClassOnly=true;
const d=JSON.parse(fs.readFileSync(lessonPath,'utf8'));
// Refuse to overwrite a newer game handout with stale embedded resources.
await import('./sync-current-prep-game.mjs');
const game=JSON.parse(fs.readFileSync(path.join(C,'assets/pen-game-resources.json'),'utf8'));
const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
const validId=s=>/^[a-z][a-z0-9-]*$/.test(s);
const href=s=>/^(https?:\/\/|#[a-z][a-z0-9-]*$)/.test(String(s))?esc(s):null;
const allowed=new Set('p h2 h3 h4 h5 strong b em i ul ol li blockquote table thead tbody tr th td caption br hr a span div section article aside details summary figure figcaption'.split(' '));
function clean(html){
 const fragment=parseFragment(String(html??''));
 function node(n){if(n.nodeName==='#text')return esc(n.value);if(!n.tagName)return (n.childNodes||[]).map(node).join('');if(['script','style','iframe','object','embed','form','input','textarea','button'].includes(n.tagName))return '';const content=(n.childNodes||[]).map(node).join('');if(!allowed.has(n.tagName))return content;let attrs='';for(const a of n.attrs||[]){if(a.name==='href'&&n.tagName==='a'){const link=href(a.value);if(link)attrs+=' href="'+link+'"'+(a.value.startsWith('http')?' target="_blank" rel="noopener noreferrer"':'');}else if(a.name==='class'&&/^[a-zA-Z0-9 _-]+$/.test(a.value))attrs+=' class="'+esc(a.value)+'"';else if(a.name==='data-score-id'&&/^\d+$/.test(a.value))attrs+=' data-score-id="'+esc(a.value)+'"';else if(a.name==='id'&&validId(a.value))attrs+=' id="'+esc(a.value)+'"';else if(a.name==='style'&&/^margin-bottom:5px$/.test(a.value.trim()))attrs+=' style="margin-bottom:5px"';else if(['colspan','rowspan'].includes(a.name)&&/^\d+$/.test(a.value))attrs+=' '+a.name+'="'+a.value+'"';}return '<'+n.tagName+attrs+'>'+content+(['br','hr'].includes(n.tagName)?'':'</'+n.tagName+'>');}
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
 if(asset==='phone-lineup.jpg'){
  const phones=[['iphone-original-apple.jpg','初代 iPhone，Apple 官方圖左側產品','original'],['iphone15.jpg','iPhone 15，Apple 官方產品圖','fifteen'],['iphone-16-pro-support.png','iPhone 16 Pro，Apple 官方產品圖右側正面','sixteen']];
  return renderPhoneComparison({figureHTML:phones.map(([asset,alt,kind])=>'<div class="phone-photo '+kind+'">'+figureHTML({asset,alt},where+' '+kind,eager)+'</div>').join('')});
 }
 const entry=figureData(asset);
 usedFigures.set(asset,(usedFigures.get(asset)||0)+1);
 // Caption text goes through the same clean() every other authored field uses.
 // It used to be esc()'d wholesale, which is a second, inconsistent policy: the
 // master writes <b>落到生活：</b> in 18 of 21 captions and the projector rendered
 // the literal characters &lt;b&gt; to the room. esc() is not the security boundary
 // here — <img> is off clean()'s allowlist, so a caption still cannot smuggle a
 // picture, and script/style/iframe are dropped outright.
 const figcaption=caption?'<figcaption>'+clean(caption)+'</figcaption>':'';
 if(!entry.present){
  // Do not pretend the illustration shipped. The page says so out loud and the
  // manifest records it; --require-figures turns this into a build failure.
  if(!pendingFigures.has(asset))pendingFigures.set(asset,[]);
  pendingFigures.get(asset).push(where);
  return '<figure class="ink figure-pending"><div class="figure-slot" role="img" aria-label="'+esc(alt)+'"><strong>插圖尚未產生：'+esc(asset)+'</strong><span>'+esc(alt)+'</span></div>'+figcaption+'</figure>';
 }
 const src=figureMode==='link'?esc(entry.linkPath):entry.dataURI;
 const deckWide=/^(?:human-ai|memory|materials|cooling|power|server|network)-r\d+\.png$/.test(asset)?' figure-deck-wide':'';
 const deckHuman=/^human-ai-r\d+\.png$/.test(asset)?' figure-human-ai':'';
 const deckMemory=/^memory-r\d+\.png$/.test(asset)?' figure-memory':'';
 const deckCooling=/^cooling-r\d+\.png$/.test(asset)?' figure-cooling':'';
 return '<figure data-figure-asset="'+esc(asset)+'" class="ink'+deckWide+deckHuman+deckMemory+deckCooling+'"><img src="'+src+'" alt="'+esc(alt)+'"'+(eager?' decoding="sync"':' loading="lazy" decoding="async"')+'>'+figcaption+'</figure>';
}
if(!Array.isArray(d.sections)||!d.sections.length)throw Error('sections must not be empty');
const sectionIds=new Set();for(const s of d.sections){if(!validId(s.id)||sectionIds.has(s.id))throw Error('Invalid or repeated section id '+s.id);sectionIds.add(s.id);}
const observer='https://34-80-207-76.sslip.io/invest-class/materials/market-observer.html';
function refs(items,title='這一段的資料來源'){const valid=(items||[]).filter(x=>href(x.url));return valid.length?'<details class="sources"><summary>'+esc(title)+'</summary><ul>'+valid.map(s=>'<li><a href="'+href(s.url)+'" target="_blank" rel="noopener noreferrer">'+esc(s.label||s.title||s.url)+'</a></li>').join('')+'</ul></details>':'';}
const css=SCORE_CSS+`body.deck .score-two-col td,body.deck .score-two-col th{padding:4px 6px!important;font-size:21px!important;line-height:1.3!important}body.deck .score-two-col table{min-width:0!important}.score-two-col{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:18px}.score-two-col table{font-size:15px}.phone-specs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:18px;margin:14px 0 20px}.phone-spec{text-align:center;min-width:0}.phone-outline{border:2px solid currentColor;border-radius:15px;width:165px;height:138px;max-width:100%;margin:0 auto 10px;padding:25px 5px 5px;position:relative;display:flex;flex-direction:column;justify-content:center;font-size:21px}.phone-outline:before{content:"";position:absolute;width:36px;height:6px;border-radius:8px;background:currentColor;top:9px;left:calc(50% - 18px)}.phone-outline.first-phone{border-radius:20px;padding-bottom:24px}.first-phone i{position:absolute;bottom:7px;left:calc(50% - 7px);width:14px;height:14px;border:1px solid currentColor;border-radius:50%}.phone-spec p{font-size:22px!important;margin:5px 0!important}.phone-reading{margin:24px 0}.phone-reading>.note{font-size:14px}@media(max-width:600px){.score-two-col{grid-template-columns:1fr}.phone-specs{gap:7px}.phone-outline{font-size:14px;height:110px}.phone-spec p{font-size:14px!important}}
table.historical-returns td:not(:last-child){white-space:nowrap;overflow-wrap:normal}table.historical-returns th{min-width:70px}:root{--ink:#243d36;--green:#274b41;--wine:#813e46;--paper:#f7f5ef;--soft:#eceee5;--line:#d8d9ce;--muted:#616b62;--choc:#274b41;--sub:#616b62;--clay:#813e46}*{box-sizing:border-box}html{scroll-behavior:smooth;scroll-padding-top:24px}body{margin:0;background:var(--paper);color:var(--ink);font:18px/1.85 -apple-system,BlinkMacSystemFont,"Noto Sans TC","PingFang TC",sans-serif}a{color:var(--wine);text-underline-offset:4px;overflow-wrap:anywhere}button,input,textarea,select{font:inherit}button{border:1px solid var(--green);border-radius:6px;background:var(--green);color:white;padding:9px 16px;cursor:pointer}button.secondary{background:white;color:var(--green)}button:disabled{opacity:.4;cursor:default}button:focus-visible,a:focus-visible,summary:focus-visible,input:focus-visible,textarea:focus-visible,select:focus-visible{outline:3px solid #b87930;outline-offset:3px}main{max-width:1020px;margin:auto;padding:28px 36px 80px}header{border-bottom:2px solid var(--green);padding:0 0 24px;margin-bottom:24px}.eyebrow,.meta{font-size:14px;color:var(--muted);letter-spacing:.03em}h1{font-size:clamp(28px,4.3vw,44px);line-height:1.35;margin:8px 0 12px}h2{font-size:29px;line-height:1.45;margin:8px 0 18px}h3{font-size:23px;line-height:1.55;margin:28px 0 12px}h4,h5{font-size:20px;line-height:1.6;margin:22px 0 10px}p{margin:0 0 17px}strong{font-weight:750}nav{display:flex;gap:8px;flex-wrap:wrap;margin:18px 0}nav a{display:block;padding:6px 12px;border:1px solid var(--line);border-radius:4px;text-decoration:none;font-size:15px;background:white}article.lesson{border-top:1px solid var(--line);padding:28px 0 22px;scroll-margin-top:18px}.lead{font-size:21px;line-height:1.8;color:var(--green);margin-bottom:22px}.bodycopy{max-width:860px}.bodycopy p,.bodycopy li{overflow-wrap:anywhere}.bodycopy h2{font-size:25px}blockquote,.question,.bridge{border-left:4px solid var(--wine);background:#f0eae6;margin:22px 0;padding:16px 20px}blockquote p:last-child,.question p:last-child{margin-bottom:0}.question summary{font-weight:700}ul,ol{padding-left:1.4em}li{margin-bottom:8px}table{border-collapse:collapse;width:100%;font-size:16px;line-height:1.7}th,td{border-bottom:1px solid var(--line);padding:11px 12px;text-align:left;vertical-align:top;overflow-wrap:anywhere}th{background:var(--soft)}.table-wrap,.tblscroll{overflow-x:auto;max-width:100%;margin:16px 0}.table-wrap table{min-width:560px}.sources{font-size:14px;color:var(--muted);margin:20px 0}.sources summary{cursor:pointer}.sources ul{margin:10px 0}.sources li{overflow-wrap:anywhere}.operation{margin:22px 0;border:1px solid var(--line);padding:14px 18px;background:#fffdf7}.operation>summary{cursor:pointer;font-weight:650}.operation .card-head{display:flex;gap:12px;flex-wrap:wrap;align-items:center}.operation .dur,.note{font-size:14px;color:var(--muted)}.qa{border-top:1px solid var(--line);padding:14px 0}.qa summary{cursor:pointer;font-weight:650}.qa-body{padding-top:14px}.blk{padding:12px 15px;background:var(--soft);margin:18px 0}.lab{border:1px solid var(--line)}.pen-handout-line:empty{display:none}.tools{padding:24px;background:var(--soft);border-radius:8px}.calculator{background:white;border:1px solid var(--line);border-radius:6px;padding:20px;margin:16px 0}.calculator h3{margin:0 0 8px}.tag{font-size:13px;background:#ede6dc;padding:3px 8px;border-radius:3px;margin-left:8px;display:inline-block}.inputs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin:16px 0}.inputs label{font-size:14px;min-width:0}.inputs input{display:block;width:100%;min-width:0;margin-top:4px;padding:7px 8px;border:1px solid #9ba59b;border-radius:4px;color:var(--ink)}output{display:block;font-size:21px;line-height:1.65;margin:14px 0;min-height:2em}.notes textarea{display:block;width:100%;min-height:110px;padding:12px;border:1px solid #9ba59b;border-radius:6px;margin:12px 0}.notes select{max-width:100%;padding:8px}.saved-note{border-top:1px solid var(--line);padding:14px 0}.saved-note p{white-space:pre-wrap;overflow-wrap:anywhere}.saved-note small{color:var(--muted)}.status{font-size:14px;color:var(--muted)}footer{margin-top:36px;border-top:1px solid var(--line);padding-top:18px;font-size:14px;color:var(--muted)}[hidden]{display:none!important}.slide{min-height:0;padding:10px 0 4px;overflow-wrap:anywhere}.slide-body{display:grid;gap:0}.slide-body.has-figure{grid-template-columns:minmax(0,1.08fr) minmax(0,0.92fr);gap:clamp(18px,2.2vw,34px);align-items:start}.slide-body.has-figure .slide-copy{max-width:none}.slide-body.has-figure figure.ink{margin:0}.slide h2[tabindex="-1"]:focus{outline:none}.slide h2{font-size:clamp(26px,2.9vw,42px);margin:2px 0 12px}.slide .slide-copy{font-size:clamp(20px,1.95vw,29px);line-height:1.6;max-width:1040px}.slide .slide-copy p{margin:0 0 12px}.slide-copy h3{font-size:1em}.slide-controls{display:flex;align-items:center;justify-content:space-between;gap:14px;border-top:1px solid var(--line);padding-top:15px;position:sticky;bottom:0;background:var(--paper)}body.deck main{max-width:1280px;padding:14px 32px 8px}body.deck header{margin-bottom:10px;padding-bottom:8px}body.deck header h1{font-size:19px;margin:0}body.deck .meta{font-size:12px}.deck .sources{font-size:14px}.qa-list details{border-top:1px solid var(--line);padding:16px 0}.qa-list summary{cursor:pointer;font-weight:650}.qa-list .answer{padding-top:15px}.break{padding:17px 20px;background:var(--soft);margin:16px 0}.flow{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:18px 0;padding:14px 16px;background:#fffdf7;border:1px solid var(--line);border-radius:6px}.flow-step{border:1.5px solid var(--green);border-radius:5px;padding:7px 11px;font-size:15px;line-height:1.45;background:white}.flow-step.out{background:var(--green);color:white;font-weight:650}.flow-step.watch{border-color:var(--wine);border-style:dashed}.flow-op{color:var(--wine);font-weight:750;font-size:17px;padding:0 2px}.flow-cap{font-size:14px;line-height:1.7;color:var(--muted);margin:-6px 0 18px}.slide .flow{margin:10px 0;padding:10px 12px;gap:6px}.slide .flow-step{font-size:clamp(14px,1.25vw,19px);padding:5px 9px}.slide .flow-op{font-size:clamp(14px,1.25vw,19px)}@media(max-width:600px){.flow{gap:6px;padding:11px}.flow-step{font-size:14px;padding:6px 9px}}
figure.ink{margin:24px 0;padding:0}figure.ink img{display:block;width:100%;height:auto;max-width:760px;margin:0 auto;background:#f4edde;border:1px solid var(--line);border-radius:3px}figure.ink figcaption{margin:10px auto 0;max-width:760px;font-size:15px;line-height:1.7;color:var(--muted)}.stage-only{border-left:4px solid var(--green);background:#fffdf7;padding:16px 20px;margin:18px 0}.stage-only>strong{display:block;color:var(--green);margin-bottom:8px}.extension-summary{border:2px solid var(--green);background:#fffdf7;padding:16px 20px;margin:20px 0;font-size:1.05em}.after-class-detail{margin:18px 0;border:1px solid var(--line);background:#fffdf7}.after-class-detail>summary{cursor:pointer;padding:12px 16px;font-weight:650;color:var(--green)}.after-class-only{padding:0 18px 12px}.after-class-detail[open]>summary{border-bottom:1px solid var(--line)}.figure-pending .figure-slot{display:flex;flex-direction:column;gap:8px;justify-content:center;align-items:center;text-align:center;max-width:760px;min-height:180px;margin:0 auto;padding:24px;background:repeating-linear-gradient(135deg,#f4edde,#f4edde 9px,#ece3cf 9px,#ece3cf 18px);border:1px dashed #b64f39;border-radius:3px;color:#26241f}.figure-pending .figure-slot span{font-size:15px;line-height:1.7;color:var(--muted);max-width:52ch}.slide figure.ink img{max-width:100%;max-height:45vh;object-fit:contain}@media(min-width:601px) and (max-height:820px){.slide figure.ink img{max-height:41vh}.slide .slide-copy{font-size:clamp(20px,1.95vw,29px)}.slide .slide-copy p{margin:0 0 9px}.slide h2{font-size:clamp(24px,2.5vw,34px);margin:0 0 8px}.slide{padding:4px 0 2px}body.deck main{padding-top:6px}body.deck header{margin-bottom:5px;padding-bottom:4px}.slide-controls{padding-top:10px}}.slide figure.ink figcaption{max-width:none;font-size:clamp(14px,1.15vw,17px);line-height:1.55;margin-top:8px}
@media(max-width:600px){body{font-size:17px;line-height:1.8}main{padding:20px 18px 48px}h2{font-size:25px}h3{font-size:21px}.lead{font-size:19px}.inputs{grid-template-columns:1fr}.tools{padding:14px}.calculator{padding:16px}th,td{padding:9px 10px}.operation{padding:12px}.operation table{font-size:14px}.slide{min-height:0;padding:12px 0}.slide-body.has-figure{grid-template-columns:1fr;gap:14px}.slide .slide-copy{font-size:19px;line-height:1.7}.slide figure.ink img{max-height:40vh}.slide-controls{gap:8px}.slide-controls button{padding:7px 12px;font-size:15px}.slide-controls span{font-size:14px}blockquote,.question,.bridge{padding:13px 15px}nav{gap:6px}nav a{padding:5px 9px}}.slide.chart-slide .slide-body.has-figure{display:flex;flex-direction:column;gap:4px}.slide.chart-slide .slide-copy{font-size:19px;line-height:1.3}.slide.chart-slide figure.ink{width:100%;margin:0}.slide.chart-slide figure.ink img{width:100%;height:auto;max-height:60vh;object-fit:contain}.slide.chart-slide figure.ink figcaption{font-size:12px;line-height:1.3}.slide.chart-slide h2{font-size:28px;margin:0 0 4px}@media print{body{background:white;color:black}main{padding:0;max-width:none}nav,button,.notes,.slide-controls{display:none}article.lesson{break-inside:auto}.sources{font-size:11px}.slide{min-height:0;break-after:page}.slide[hidden]{display:block!important}details:not([open])>*:not(summary){display:none}}
`+(assertDeckScoped()&&assertDeckScoped(SELECTION_CSS)?DECK_CSS+SELECTION_CSS:'')+`body.deck .slide.chart-slide .slide-body.has-figure{display:flex;flex-direction:column;gap:4px;justify-content:flex-start}body.deck .slide.chart-slide .slide-body.has-figure figure.ink{height:auto;min-height:0;flex:0 1 auto}body.deck .slide.chart-slide .slide-body.has-figure figure.ink img{height:auto;min-height:0;max-height:calc(100dvh - 240px);object-fit:contain}body.deck .slide.chart-slide .slide-body.has-figure figure.ink figcaption{margin:0;padding:4px 0 0;font-size:12px}body.deck .slide.chart-slide .slide-copy{font-size:19px;line-height:1.3}body.deck .slide.chart-slide .slide-copy p{margin:0}body.deck .slide.chart-slide h2{font-size:28px;line-height:1.25;margin:0 0 4px}body.deck .slide.chart-slide .sources{margin:4px 0}body.deck .slide .slide-copy .note{font-size:clamp(17px,1.25vw,20px);line-height:1.5}body.deck .slide .candidate-checkpoints{font-size:clamp(18px,1.4vw,23px);line-height:1.45}body.deck .slide .candidate-checkpoints td{padding:8px 10px}body.deck:has(.slide.chart-slide:not([hidden])) main>header{display:none}@media(min-width:601px) and (max-height:820px){body.deck .slide.chart-slide .slide-body.has-figure figure.ink img{max-height:calc(100dvh - 311px)}}@media(min-width:601px) and (min-height:821px) and (max-height:950px){body.deck .slide.chart-slide .slide-body.has-figure figure.ink img{max-height:493px}}@media(min-width:601px) and (min-height:951px){body.deck .slide.chart-slide .slide-body.has-figure figure.ink img{max-height:calc(100dvh - 494px)}}`;
const calculators=d.calculators;
if(!Array.isArray(calculators)||calculators.length!==3||['pe','pb','ps'].some(id=>calculators.filter(c=>c.id===id).length!==1))throw Error('Three canonical calculators required');
for(const c of calculators)if(!['value','multiple','price'].every(k=>typeof c[k]==='number'&&Number.isFinite(c[k]))||c.value<0||c.multiple<0||c.price<=0)throw Error('Invalid calculator '+c.id);

function toolsHTML(){return '<section id="valuation-tools" class="tools"><h2>三把尺，自己動手算</h2><p>改一個數字，就看得到價格空間怎麼變。先選資料期間與比較依據，再輸入你接受的假設。</p>'+calculators.map(c=>'<section class="calculator" data-calculator="'+c.id+'"><h3>'+esc(c.title)+'<span class="tag">'+c.tag+'</span></h3><p class="meta">'+esc(c.caption)+'</p><div class="inputs"><label>'+esc(c.label)+'<input type="number" data-field="value" min="0" step="0.01" value="'+c.value+'"></label><label>'+c.unit+'（倍）<input type="number" data-field="multiple" min="0" step="0.01" value="'+c.multiple+'"></label><label>比較股價（元）<input type="number" data-field="price" min="0.01" step="0.01" value="'+c.price+'"></label></div><output aria-live="polite"></output><button class="secondary" data-reset type="button">恢復範例</button></section>').join('')+'</section>';}
const calcJS=`(()=>{document.querySelectorAll('[data-calculator]').forEach(card=>{const inputs=[...card.querySelectorAll('input')];const initial=inputs.map(i=>i.value);const output=card.querySelector('output');const format=n=>n.toLocaleString('zh-TW',{maximumFractionDigits:2,minimumFractionDigits:2});function update(){const values=inputs.map(i=>i.value.trim()===''?NaN:Number(i.value));const [value,multiple,price]=values;if(values.some(n=>!Number.isFinite(n))||value<0||multiple<0||price<=0){output.textContent='請填入完整數字；比較股價需大於 0。';return;}const target=value*multiple;const change=(target/price-1)*100;if(!Number.isFinite(target)||!Number.isFinite(change)){output.textContent='數字超出計算範圍，請調整輸入。';return;}output.textContent='依這組假設：'+format(target)+' 元｜相對股價 '+(change>=0?'+':'')+format(change)+'%';}inputs.forEach(i=>i.addEventListener('input',update));card.querySelector('[data-reset]').addEventListener('click',()=>{inputs.forEach((i,n)=>i.value=initial[n]);update();});update();});})();`;
function header(kind,privatePage=false){const update=privatePage?d.updated:String(d.updated??'').split('｜')[0];return '<header><div class="eyebrow">9 月 20 日・'+kind+'</div><h1>'+esc(d.title)+'</h1><div class="meta">候選比較價 '+esc(d.asOf)+' · 研究與講稿更新 '+esc(update)+'</div>'+(d.asOfNote?'<div class="meta">'+esc(d.asOfNote)+'</div>':'')+'</header>';}
function timing(){return '<section id="overview"><h2>今天怎麼走</h2><div class="table-wrap"><table><thead><tr><th>時間</th><th>分鐘</th><th>段落</th><th>帶走什麼</th></tr></thead><tbody>'+(d.timing||[]).map(t=>'<tr><td>'+esc(t.time)+'</td><td>'+esc(t.minutes)+'</td><td>'+esc(t.title)+'</td><td>'+esc(t.outcome)+'</td></tr>').join('')+'</tbody></table></div></section>';}
function section(s,privatePage){const isGame=s.id==='game';const id=isGame?'game':s.id;let body=clean(s.html||'');if(!privatePage)body=body.replace(/<aside class=\"speaker-cue\">[\s\S]*?<\/aside>/g,'');if(s.stageHtml){if(!privatePage&&!String(s.publicStageHtml||'').trim())throw Error('Missing student summary for '+s.id);if(!privatePage&&(s.publicStageHtml===s.stageHtml||/開場照念|逐格照念|必翻|超時先砍|翻到投影|投影\s*#\s*\d/.test(s.publicStageHtml)))throw Error('Stage directions in student summary for '+s.id);const spoken=clean(privatePage?s.stageHtml:s.publicStageHtml);const cueTitles={sectors:'故事提詞',chips:'台上口條（先講這三件事）','val-ps':'台上口條（先講這一個判斷）'};const spokenTitle=privatePage?(cueTitles[s.id]||'台上口條（先講這一段）'):'這一段的重點';const detailTitle=privatePage?'完整研究細節（課後／私人備課）':'完整研究細節（想深入再看）';body='<div class="stage-only"><strong>'+spokenTitle+'</strong>'+spoken+'</div>'+readingDiagrams(s,clean)+'<details class="after-class-detail"><summary>'+detailTitle+'</summary><div class="after-class-only">'+body+'</div></details>';}if(isGame){body+=(privatePage?'<p><button id="game-launch" type="button">開啟遊戲投影</button></p><details class="operation"><summary>遊戲完整操作與印件</summary>'+game.game+'</details>':'<p><a href="pen-market-game.html">重看一支筆市場遊戲</a></p>');}if(!privatePage)body=body.replace(/<aside class=\"speaker-cue\">[\s\S]*?<\/aside>/g,'');
return '<article class="lesson" id="'+id+'"><div class="meta">'+esc(s.time)+' · '+esc(s.minutes)+' 分鐘</div><h2>'+esc(s.title)+'</h2>'+(s.lead?'<p class="lead">'+esc(s.lead)+'</p>':'')+figureHTML(s.figure,'section '+s.id)+(s.figures||[]).map(f=>figureHTML(f,'section gallery '+s.id)).join('')+'<div class="bodycopy">'+body+'</div>'+(privatePage&&s.coach?'<details class="operation"><summary>講師控時備忘</summary><p>'+esc(s.coach)+'</p></details>':'')+(s.question?'<details class="question"><summary>'+esc(s.question)+'</summary><div class="answer">'+paragraph(s.answer||'')+'</div></details>':'')+(s.id.startsWith('val-')?'<p><a href="#valuation-tools">前往三把尺試算器，試改一個數字</a></p>':'')+refs(s.sources)+'</article>';}
function qa(){return (d.qa||[]).length?'<section id="questions" class="qa-list"><h2>課堂上可能接著問</h2>'+d.qa.map(x=>'<details><summary>'+esc(x.q)+'</summary><div class="answer">'+paragraph(x.a)+'</div></details>').join('')+'</section>':'';}
function extensions(privatePage){const items=(d.extensions||[]).filter(x=>x.audience!=='private'||privatePage);return items.length?'<section id="extensions"><h2>課後慢慢讀</h2>'+items.map(x=>(!privatePage&&x.publicSummary?'<div class="extension-summary">'+clean(x.publicSummary)+'</div>':'')+'<details class="operation" id="'+(validId(x.id)?x.id:'extension')+'"><summary>'+esc(x.title)+'</summary>'+figureHTML(x.figure,'extension '+x.id)+'<div class="bodycopy">'+(x.id==='all-sector-decisions'?clean(factorStatusHTML()):'')+clean(x.id==='friday-reprice'?repriceComparisonHTML():x.html)+'</div>'+(privatePage&&x.coach?'<details class="operation"><summary>講師補充說法</summary>'+paragraph(x.coach)+'</details>':'')+refs(x.sources)+'</details>').join('')+'</section>':'';}
function notes(){return '<section id="notes" class="notes"><h2>我的備課筆記</h2><label for="note-tag">記在哪一段</label> <select id="note-tag">'+d.sections.map(s=>'<option>'+esc(s.title)+'</option>').join('')+'</select><label for="note-text" class="meta">寫下要用自己的方式說的那一句</label><textarea id="note-text" placeholder="例如：先問大家上一次拍照翻譯，是在什麼地方。"></textarea><button id="note-add" type="button">存下筆記</button><p id="note-status" role="status" class="status"></p><div id="note-list"></div></section>';}
const noteJS=`(()=>{const key='kuishu-notes-20260915-v1';let notes=[];let storageOK=true;const status=document.getElementById('note-status');try{const old=JSON.parse(localStorage.getItem(key)||'[]');notes=Array.isArray(old)?old.filter(n=>n&&typeof n.text==='string'):[];}catch{storageOK=false;}function render(){const list=document.getElementById('note-list');list.replaceChildren();if(!notes.length){const p=document.createElement('p');p.className='meta';p.textContent='還沒有筆記。';list.append(p);}notes.slice().reverse().forEach(n=>{const row=document.createElement('article');row.className='saved-note';const small=document.createElement('small');small.textContent=String(n.tag||'筆記')+' · '+String(n.time||'');const p=document.createElement('p');p.textContent=n.text;row.append(small,p);list.append(row);});}render();status.textContent=storageOK?'筆記存在這台瀏覽器。':'目前讀不到瀏覽器儲存空間，筆記可先在本次頁面保留。';document.getElementById('note-add').addEventListener('click',()=>{const input=document.getElementById('note-text');const text=input.value.trim();if(!text){status.textContent='先寫一段筆記再儲存。';return;}notes.push({text,tag:document.getElementById('note-tag').value,time:new Date().toLocaleString('zh-TW',{hour12:false})});try{localStorage.setItem(key,JSON.stringify(notes));status.textContent='已存下筆記。';}catch{status.textContent='目前無法存入瀏覽器；這則筆記保留在本次頁面，請先複製。';}input.value='';render();});})();`;
const VALUATION_INTRO_CSS=`body.deck .valuation-intro-kicker{font-size:24px;margin:20px 0 30px}body.deck .valuation-intro-equation{display:grid;grid-template-columns:1fr 36px 1fr 36px 1fr;align-items:center;gap:12px;margin:30px 0}body.deck .vi-term{border:1px solid #bdb39f;padding:28px 20px;min-height:205px;display:flex;flex-direction:column;justify-content:center;gap:16px}body.deck .vi-term p{font-size:22px;margin:0}body.deck .vi-term strong{font-size:48px;color:#aa482b;line-height:1.2}body.deck .vi-term span{font-size:18px}body.deck .vi-op{font-size:36px;text-align:center}body.deck .vi-result{background:#191813;color:#f5efdf}body.deck .vi-result strong{color:#f5efdf}body.deck .valuation-intro-next{font-size:25px;margin-top:28px}body.deck .valuation-intro-next b{color:#aa482b}@media(max-width:600px){body.deck .valuation-intro-equation{gap:4px;grid-template-columns:1fr 16px 1fr 16px 1fr}body.deck .vi-term{padding:10px 6px;min-height:150px}body.deck .vi-term p,body.deck .vi-term span{font-size:12px}body.deck .vi-term strong{font-size:22px}body.deck .vi-op{font-size:18px}}`;
function shell(title,body,js,cls=''){return '<!doctype html>\n<html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+esc(title)+'</title><style>'+css+EDITORIAL_R69_CSS+LAYOUT_R74_CSS+R74_POSITION_CSS+PHONE_COMPARISON_CSS+PHONE_FRAME_CSS+VALUATION_R69_CSS+(cls==='deck'?'body.deck .slide-body,body.deck .slide-copy{min-width:0}body.deck .lay-spec .slide-body.figure-deck-wide-layout,body.deck .lay-brief .slide-body.figure-deck-wide-layout{grid-template-columns:minmax(0,.78fr) minmax(0,1.22fr);gap:clamp(18px,2vw,28px)}body.deck .slide-body.has-figure figure.figure-deck-wide img{max-width:none;width:100%;max-height:min(calc(100dvh - 250px),430px);object-fit:contain}body.deck .lay-spec .slide-body.figure-deck-wide-layout figure.figure-deck-wide img,body.deck .lay-brief .slide-body.figure-deck-wide-layout figure.figure-deck-wide img{max-height:min(calc(100dvh - 250px),430px)}body.deck .slide-body.has-figure figure.figure-human-ai img{max-height:min(calc(100dvh - 420px),320px)}body.deck .lay-spec .slide-body.figure-human-ai-layout,body.deck .lay-brief .slide-body.figure-human-ai-layout{grid-template-columns:minmax(0,1.08fr) minmax(0,.92fr);gap:clamp(18px,2.2vw,34px)}body.deck .slide-body.figure-human-ai-layout .slide-copy{font-size:clamp(18px,1.7vw,24px);line-height:1.4}body.deck .slide-body.figure-human-ai-layout .slide-copy p{margin-bottom:8px}body.deck .lay-spec .slide-body.figure-memory-layout,body.deck .lay-spec .slide-body.figure-cooling-layout{grid-template-columns:minmax(0,.78fr) minmax(0,1.22fr);gap:clamp(18px,2vw,28px)}body.deck .lay-spec .slide-body.figure-memory-layout .slide-copy{font-size:clamp(18px,1.55vw,22px);line-height:1.35}body.deck .lay-spec .slide-body.figure-memory-layout figure.figure-memory img{max-height:min(calc(100dvh - 370px),370px)}body.deck .lay-spec .slide-body.figure-memory-layout figure.figure-memory figcaption{font-size:14px;line-height:1.4}body.deck .lay-spec .slide-body.figure-cooling-layout .slide-copy{font-size:clamp(18px,1.5vw,21px);line-height:1.35}body.deck .lay-spec .slide-body.figure-cooling-layout figure.figure-cooling img{max-height:min(calc(100dvh - 370px),370px)}body.deck .lay-spec .slide-body.figure-cooling-layout figure.figure-cooling figcaption{font-size:14px;line-height:1.4}body.deck .slide .table-wrap{min-width:0;width:100%}@media(max-width:600px){body.deck .slide .table-wrap table{min-width:0;font-size:15px}body.deck .slide .table-wrap th,body.deck .slide .table-wrap td{padding:6px}}':READING_DIAGRAM_CSS+REPRICE_CSS)+(cls==='deck'?INDUSTRY_R79_CSS+VALUATION_INTRO_CSS:'')+'</style></head><body class="'+cls+'">'+body+(js?'<script>'+js+'</script>':'')+'</body></html>\n';}
function breakHTML(time,title,body){return '<aside class="break"><div class="meta">'+esc(time)+'</div><strong>'+esc(title)+'</strong><p>'+esc(body)+'</p></aside>';}
// Deep links should reveal their destination, including nested disclosures.
const readingAnchorJS=`(()=>{function reveal(){let id;try{id=decodeURIComponent(location.hash.slice(1));}catch{return;}const target=document.getElementById(id);if(!target)return;for(let node=target;node;node=node.parentElement){if(node.tagName==='DETAILS')node.open=true;}requestAnimationFrame(()=>requestAnimationFrame(()=>target.scrollIntoView({block:'start',behavior:'instant'})));}addEventListener('hashchange',reveal);addEventListener('load',()=>{if(location.hash)reveal();},{once:true});document.fonts?.ready?.then(()=>{if(location.hash)reveal();});document.addEventListener('click',event=>{const link=event.target.closest('a[href]');if(!link)return;const url=new URL(link.href,location.href);if(url.origin===location.origin&&url.pathname===location.pathname&&url.hash===location.hash)reveal();});reveal();})();`;
const versionNote='<section id="version-note"><p><b>資料版次：</b>這份講義保留 9/20 上課版本，優先名單依 9/16 收盤計分；頁內另有 9/18 估值試算。<a href="https://34-80-207-76.sslip.io/invest-class/materials/market-observer.html">全市場觀察器</a>是課後更新版，同樣採 9/18 估值價，分數差異要分三件事看：9/16→9/18 的估值價格級距、南亞補進轉機與缺貨及漲價的原件、第四季事件重新審核。智邦的第三季放量不再算作具名第四季催化。請看各頁的計分條件。</p></section>';
function reading(privatePage){const nav='<nav aria-label="閱讀段落">'+d.sections.map(s=>'<a href="#'+s.id+'">'+esc(s.title)+'</a>').join('')+'<a href="#all-sector-decisions">20方向評分與Q4查證</a><a href="https://34-80-207-76.sslip.io/invest-class/materials/valuation-ai-ccl.html">三把尺小教室</a><a href="#valuation-diagrams">看圖理解估值</a><a href="#valuation-tools">三把尺試算</a><a href="#questions">課堂問答</a><a href="#extensions">課後延伸</a>'+(privatePage?'<a href="#notes">筆記</a>':'')+'</nav>';const observerNote='<p class="note"><b>日期不要混用：</b>本講義的課堂估值固定用 <b>2026-09-16（三）收盤</b>，方便同窗比較；全市場觀察器目前更新到 <b>2026-09-18（五）</b>，之後仍會隨研究更新。兩頁分數或順位不同時，除了估值價格日，也要對照第四季事件的審核口徑；本場名單依9/16收盤計分，觀察器顯示課後更新版。</p>';const content='<main>'+header(privatePage?'奎叔備課':'課後講義',privatePage)+(privatePage?'':versionNote)+timing()+nav+d.sections.map(s=>(s.id==='val-start'?breakHTML('14:40–14:50','休息 10 分鐘','回來一起算公司現在的價格。'):'')+section(s,privatePage)).join('')+breakHTML('15:25–15:35','休息與分桌交接','帶著產業、估值與籌碼三個問題，15:35 接著跟分桌老師練習。')+toolsHTML()+qa()+extensions(privatePage)+'<section id="handoff"><h2>交給分桌老師，開始練習</h2>'+paragraph(d.handoff)+'</section>'+refs(d.sources,'完整資料來源')+observerNote+'<p><a href="'+observer+'">查看全市場產業觀察表</a></p>'+(privatePage?notes():'')+'<footer>韭菜之聲 × 理財好望角 · 台股波段實戰課</footer></main>'+(privatePage?game.projection+game.projectionJS:'');return shell(d.title+(privatePage?'｜私人備課':'｜課後講義'),content,readingAnchorJS+calcJS+(privatePage?noteJS+`document.getElementById('game-launch').addEventListener('click',()=>document.getElementById('pen-projection-btn').click());`:''));}
function scorePrioritySlides(){
 const rows=scoreDirections(JSON.parse(fs.readFileSync(scoreInputPath,'utf8')));
 const label=r=>esc(typeof r.representative==='string'?r.representative:(r.representative?.name||''));
 const modelCompanies=JSON.parse(fs.readFileSync(path.join(C,'research-model-manifest.json'),'utf8')).modeled;
 const modelBasis=r=>{const code=r.representative?.code||String(r.representative).match(/\d{4}/)?.[0];return modelCompanies.some(m=>String(m.company).includes(code))?'營運模型':Number.isFinite(r.valuation?.baseUpsidePct)?'條件試算':'估值待補';};
 const top=topWithTies(rows.filter(r=>r.majorGaps.length===0&&r.breakdown.valuation>0)).map(r=>'<tr><td>'+r.rank+'</td><td>'+esc(r.direction)+'</td><td>'+label(r)+'</td><td>'+r.total+'/100</td><td>'+esc(r.headline)+'</td></tr>').join('');
 const row=r=>'<tr><td>'+r.rank+'</td><td>'+esc(r.direction)+'</td><td style="white-space:nowrap">'+label(r)+' <sup title="'+modelBasis(r)+'">'+({'營運模型':'模','條件試算':'條','估值待補':'缺'}[modelBasis(r)])+'</sup></td><td>'+r.total+'/100</td></tr>'; const head='<thead><tr><th>順位</th><th>方向</th><th>代表公司</th><th>分數</th></tr></thead>'; const full='<div class="score-two-col"><table>'+head+'<tbody>'+rows.slice(0,10).map(row).join('')+'</tbody></table><table>'+head+'<tbody>'+rows.slice(10).map(row).join('')+'</tbody></table></div>';
 const intro='<p><b>轉20</b>＝以前不好、現在變好；<b>缺16</b>＝客戶想買但合格供給不夠；<b>漲14</b>＝同規格真的賣更貴；<b>財10</b>＝前面改變已進獲利與現金流。</p><p><b>估值20＋Q4催化20</b>：再看現價還有多少空間，以及年底前有沒有一件能驗對錯的事。重大缺口不清掉，就不進優先名單。</p>';
 return [{title:'產業地圖後：優先研究名單',time:d.sections.find(s=>s.id==='sectors').time,html:intro+'<div class="table-wrap"><table><thead><tr><th>順位</th><th>方向</th><th>代表公司</th><th>分數</th><th>一句理由</th></tr></thead><tbody>'+top+'</tbody></table></div>',figure:'',sources:[]},{title:'20個方向：同一把尺的完整排行',time:d.sections.find(s=>s.id==='sectors').time,html:'<p>20個方向同尺比較。模＝營運模型；條＝條件試算；缺＝估值待補。</p><div class="table-wrap">'+full+'</div>',figure:'',sources:[]}];
}
function deck(){
const firstBreak=d.timing.findIndex(t=>t.title==='休息');
const handoffBreak=d.timing.findIndex(t=>t.title==='休息與分桌交接');
if(firstBreak<1||handoffBreak<=firstBreak+1)throw Error('課堂時間表缺少休息或交接分界');
const ranges=[[0,firstBreak-1,'遊戲 → AI與生活 → 產業 → 事件K線 → 本人交易'],[firstBreak,firstBreak,'休息10分鐘'],[firstBreak+1,handoffBreak-1,'三把尺：查資料、算價格、改假設'],[handoffBreak,handoffBreak,'休息與交接']];
// Same words, same separator, same reading order -- the time and the label are
// just addressable now, so the run sheet can be a rail instead of five sentences.
const agendaRow=(time,label)=>'<p class="agenda-row"><span class="agenda-time">'+esc(time)+'</span><span class="agenda-sep">｜</span><span class="agenda-label">'+esc(label)+'</span></p>';
const overview=ranges.map(([a,b,label])=>agendaRow(d.timing[a].time.split('–')[0]+'–'+d.timing[b].time.split('–')[1],label)).join('');
const slides=[{title:'今天怎麼走',time:d.timing[0].time.split('–')[0]+'–16:30 · 全程150分鐘',html:overview+agendaRow(d.timing.at(-1).time.split('–')[1]+'–16:30','理財好望角帶分桌實作'),figure:'',sources:[]}];for(const s of d.sections){if(s.id==='game'){slides.push({title:s.title,time:s.time,html:'<iframe title="股市小劇場：五輪即時遊戲" src="pen-market-game.html" style="width:100%;height:68vh;border:0"></iframe><p style="font-size:18px"><a href="pen-market-game.html" target="_blank" rel="noopener">全螢幕開啟股市小劇場</a> · 每人四次買賣動作</p>',figure:figureHTML(s.figure,'slide game',true),sources:[]});if(s.reviewSlide){const item=s.reviewSlide;slides.push({title:s.title,time:s.time,html:paragraph(item.html),chart:true,figure:figureHTML(item.figure,'slide game review',true),sources:[]});}continue;}for(const [n,slide] of (s.slide||[]).entries()){const item=typeof slide==='string'?{html:slide}:slide;slides.push({title:item.title||s.title,time:item.time||s.time,html:item.figure?.asset==='phone-lineup.jpg'?'':paragraph(item.html),chart:Boolean(item.chart),figure:figureHTML(item.figure,'slide '+s.id+'#'+(n+1),true),sources:item.time?[]:s.sources});}if(s.id==='sectors'){slides.push(...scorePrioritySlides());}}
if(!slides.length)throw Error('No classroom slides');const content='<main>'+header('課堂投影')+slides.map((s,i)=>{const lead=/^\s*<h2[^>]*>[\s\S]*?<\/h2>/i.exec(s.html);const heading=lead?lead[0].replace(/^(\s*<h2)([^>]*>)/i,'$1 tabindex="-1"$2'):'<h2 tabindex="-1">'+esc(s.title)+'</h2>';// The run sheet is renderer-owned markup with its own grammar; annotation is
// for the master's authored prose.
const copy=i===0?(lead?s.html.slice(lead[0].length):s.html):annotateCopy(lead?s.html.slice(lead[0].length):s.html);
// The layout comes from the shape of the slide, not from a per-page decision in
// the master: a drawing plus a short argument, a causal chain, a worked
// valuation and a table of percentages each need a different frame, and the
// master is Codex's file.
const layout=classifySlide({copyHTML:copy,hasFigure:Boolean(s.figure),index:i})+(s.chart?' chart-slide':'');
const figureLayout=s.figure.includes('figure-human-ai')?' figure-human-ai-layout':(s.figure.includes('figure-memory')?' figure-memory-layout':(s.figure.includes('figure-cooling')?' figure-cooling-layout':(s.figure.includes('figure-deck-wide')?' figure-deck-wide-layout':'')));
return '<section class="slide '+layout+'" data-slide '+(i?'hidden inert':'')+'><div class="meta">'+esc(s.time)+(lead?' · '+esc(s.title):'')+'</div>'+heading+'<div class="slide-body'+(s.figure?' has-figure':'')+figureLayout+'">'+'<div class="slide-copy">'+copy+'</div>'+(s.figure||'')+'</div></section>';}).join('')+'<div class="slide-controls"><button id="previous" type="button">上一頁</button><span id="page-number" aria-live="polite"></span><button id="next" type="button">下一頁</button></div></main>';return shell(d.title+'｜課堂投影',content,`(()=>{const slides=[...document.querySelectorAll('[data-slide]')];let current=0;const prev=document.getElementById('previous');const next=document.getElementById('next');function show(n,focus=true){current=Math.max(0,Math.min(slides.length-1,n));slides.forEach((s,i)=>{s.hidden=i!==current;s.inert=i!==current;});prev.disabled=current===0;next.disabled=current===slides.length-1;document.getElementById('page-number').textContent=(current+1)+' / '+slides.length;if(focus){const heading=slides[current].querySelector('h2');if(heading){heading.tabIndex=-1;heading.focus({preventScroll:true});}window.scrollTo(0,0);}}prev.addEventListener('click',()=>show(current-1));next.addEventListener('click',()=>show(current+1));document.addEventListener('keydown',e=>{if(e.altKey||e.ctrlKey||e.metaKey||e.repeat||e.defaultPrevented||e.target.closest('input,textarea,select,summary,[contenteditable=true]'))return;if(e.target.closest('a,button')&&[' ','Enter'].includes(e.key))return;if(['ArrowRight','PageDown'].includes(e.key)){e.preventDefault();show(current+1);}if(['ArrowLeft','PageUp'].includes(e.key)){e.preventDefault();show(current-1);}});show(0,false);})();`,'deck');}
const outputs=afterClassOnly?{'after-class.html':reading(false).replace(/^[ \t]+$/gm,'')}:{'private.html':reading(true),'classroom.html':deck(),'after-class.html':reading(false).replace(/^[ \t]+$/gm,'')};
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

if(afterClassOnly){
 if(pendingFigures.size&&requireFigures)throw Error('--require-figures: after-class has pending illustrations');
 if(!out){
  const manifestPath=path.join(C,'分享教材/source-manifest.json');
  const manifest=JSON.parse(fs.readFileSync(manifestPath,'utf8'));
  const digest=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
  manifest.master_sha256=digest(lessonPath);
  manifest.reprice_input_source.sha256=digest(repriceInputPath);
  manifest.score_input_source.sha256=digest(scoreInputPath);
  manifest.files['after-class.html'].sha256=digest(path.join(C,'分享教材/after-class.html'));
  fs.writeFileSync(manifestPath,JSON.stringify(manifest,null,2)+'\n');
 }
 process.exit(0);
}

// Keep the linked projection available for both temporary previews and real course exports.
const publicDir=out||path.join(C,'分享教材');
fs.copyFileSync(path.join(C,'game-live/projection.html'),path.join(publicDir,'pen-market-game.html'));
fs.copyFileSync(path.join(C,'game-live/controller.html'),path.join(publicDir,'pen-game-control.html'));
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
fs.writeFileSync(path.join(publicDir,'source-manifest.json'),JSON.stringify({built_from:'課堂主稿.json',score_input_source:{path:path.relative(C,scoreInputPath),sha256:digest(scoreInputPath)},reprice_input_source:{path:path.relative(C,repriceInputPath),sha256:digest(repriceInputPath)},research_sensitivity_sources:['r73-visco-bridge.json','r73-yageo-zerone-models.json'].map(name=>{const p=path.resolve(C,'../../stock-reports/2026-09-15-wave-candidates/corpus/market-wide/q4-selection-20260917/proof-extension',name);return {path:path.relative(C,p),sha256:digest(p),mode:'reviewed values integrated into master'};}),master_sha256:digest(lessonPath),market_as_of:d.asOf,market_as_of_note:d.asOfNote??null,figure_mode:figureMode,figures:figureReport,pending_figures:pending,files:Object.fromEntries(publicNames.concat(linkedFigures).filter(n=>fs.existsSync(path.join(publicDir,n))).map(n=>[n,{sha256:digest(path.join(publicDir,n))}])),audience:'Public sections explicitly rendered from named fields; private game operations and browser notes are separately rendered only in the private page'},null,2)+'\n');

for(const f of figureReport)console.log('figure',f.asset,f.present?'['+f.tier+'] '+f.rendered_file+' '+f.bytes+' bytes ×'+f.uses:'PENDING ×'+f.uses);
console.log('figure payload total',figureReport.reduce((a,f)=>a+f.bytes,0),'bytes across',figureReport.length,'illustrations; mode='+figureMode);
if(pending.length){
 console.log('PENDING FIGURES: '+pending.length+' of '+figureReport.length+' illustrations are not on disk yet; the pages render a visible placeholder and source-manifest.json lists them.');
 for(const f of pending)console.log('  '+f.asset+' ← '+f.places.join(', '));
 if(requireFigures){console.error('--require-figures: refusing to call this build complete while '+pending.length+' illustration(s) are missing.');process.exit(1);}
}

// The lecturer's paper fallback is a consumer of the actual deck: regenerate
// and verify it on every canonical build. Fixture/preview builds stay isolated.
if (!out && path.resolve(lessonPath) === path.join(C,'課堂主稿.json')) {
 for (const script of ['build-runsheet-print.mjs','check-runbook-slide-map.mjs']) {
  execFileSync(process.execPath,[path.join(C,script)],{stdio:'inherit'});
 }
}
