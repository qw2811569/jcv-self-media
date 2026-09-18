// Figures-actually-decode gate for the three built course pages.
//
// build-course-materials.mjs proves a figure's PROVENANCE: the asset name is in
// the manifest, the file is on disk, and the emitted src matches
//   /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/
// That regex is a SHAPE check. A truncated or re-encoded-wrong JPEG -- the kind
// assets/industry-ink/build-display-tier.sh can produce -- still has that shape,
// still exists on disk, and still hashes to something the manifest records. It
// just does not decode in a browser.
//
// check-deck-fits.mjs cannot catch it either: figure.ink img carries a
// background colour and a border, so a broken image still occupies a non-zero
// box and still "fits". Every existing assertion passes while the projector
// shows a broken-image icon -- and 圖片要幫助理解 is a stated requirement, so a
// figure that does not render is a shipped defect, not a cosmetic one.
//
//   node docs/self-media/lecture/新手投資講座/check-figures-render.mjs
//
// Decoding alone is not enough either: Chrome reads a JPEG header and then
// renders whatever scan data it got, so a TRUNCATED file still reports
// naturalWidth 1100 and still resolves img.decode(). Measured, not assumed --
// truncating the payload to 50%, 10% and 2% left both this gate's browser half
// and check-deck-fits green. So the gate first pins the bytes end to end:
//   root original .png  --(display-manifest.source_sha256)-->
//   display/*.jpg       --(display-manifest.sha256)-->
//   the base64 embedded in the shipped page (byte-for-byte)
// and requires each embedded JPEG to carry its FFD8 .. FFD9 markers, which is
// what a truncated write actually loses.
//
// It asserts, per page:
//   * the figure count equals the count DERIVED from 課堂主稿.json (prose
//     figures for the two long pages, slide figures for the deck) -- a build
//     that silently drops a <figure> fails here rather than passing vacuously;
//   * zero .figure-pending placeholders shipped;
//   * every <img> decodes (img.decode() resolves) and reports
//     naturalWidth/naturalHeight at or above MIN_PX -- decoding is what the
//     shape check cannot prove;
//   * the rendered box is at least MIN_BOX_PX tall, so a decoded image that
//     collapsed to a sliver still fails.
//
// The prose figures are loading="lazy"; the attribute is removed before
// decoding, otherwise the images below the fold never load and every assertion
// above would be satisfied by an image that was never fetched.
//
// Calibration (2026-09-17): see the mutants in the fourth-round audit note --
// corrupting one base64 payload, deleting one <figure>, and collapsing the
// img box each turn this gate red; restoring returns byte-identical files.
//
// Scope: local Chrome decoding of the embedded bytes. NOT a judgement that the
// drawing is the right drawing, and NOT a projector.
import {chromium} from 'playwright';
import {pathToFileURL} from 'node:url';
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';

const C=path.dirname(fileURLToPath(import.meta.url));
const MIN_PX=800;        // display tier renders 1100x733; a thumbnail-sized swap is a regression
const MIN_BOX_PX=40;     // css px of rendered height
const d=JSON.parse(fs.readFileSync(path.join(C,'課堂主稿.json'),'utf8'));

// Derived, not typed in: prose pages render section + extension figures; the
// deck renders the per-slide figures (the game section's own figure becomes its
// slide figure -- see build-course-materials.mjs).
// Ordered asset lists, in the order build-course-materials.mjs emits them:
// the two long pages render section prose figures then extension figures; the
// deck renders per-slide figures. Order matters -- membership alone would let a
// cooling drawing sit on the memory slide and still call every check green.
const proseOrder=[...d.sections,...(d.extensions||[])].filter(x=>x&&x.figure).map(x=>x.figure.asset);
const slideOrder=[];
for(const s of d.sections){
 if(s.id==='game'){if(s.figure)slideOrder.push(s.figure.asset);continue;}
 for(const item of s.slide||[]) if(item&&typeof item==='object'&&item.figure) slideOrder.push(item.figure.asset);
}
const proseFigures=proseOrder.length, slideFigures=slideOrder.length;
const PAGES=[
 ['私人備課','奎叔完整備課-2026-09-15.html',proseFigures,proseOrder],
 ['課後講義','分享教材/after-class.html',proseFigures,proseOrder],
 ['課堂投影','分享教材/classroom.html',slideFigures,slideOrder],
];

// ---- Byte chain: original -> display tier -> the bytes inside the page ------
const INK=path.join(C,'assets','industry-ink');
const dm=JSON.parse(fs.readFileSync(path.join(INK,'display','display-manifest.json'),'utf8'));
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const problems=[];
const chain=[];
const shippedBytes=new Map();   // sha256 -> display file name
for(const e of dm.files){
 const jpg=path.join(INK,'display',e.file);
 const png=path.join(INK,e.asset);
 if(!fs.existsSync(jpg)){problems.push(`display/${e.file} 不在磁碟上，但 manifest 列了它`);continue;}
 if(!fs.existsSync(png)){problems.push(`原檔 ${e.asset} 不見了；display tier 無法重建`);continue;}
 const jb=fs.readFileSync(jpg), pb=fs.readFileSync(png);
 const js=sha(jb), ps=sha(pb);
 if(js!==e.sha256) problems.push(`display/${e.file} 的 SHA 與 display-manifest 不符（磁碟 ${js.slice(0,12)}… vs manifest ${e.sha256.slice(0,12)}…）`);
 if(ps!==e.source_sha256) problems.push(`原檔 ${e.asset} 的 SHA 與 display-manifest.source_sha256 不符：原檔說好不修改`);
 if(jb.slice(0,2).toString('hex')!=='ffd8'||jb.slice(-2).toString('hex')!=='ffd9')
  problems.push(`display/${e.file} 的 JPEG 起止標記（FFD8…FFD9）不完整：檔案被截斷或被改寫過`);
 shippedBytes.set(js,e.file);
 chain.push({asset:e.asset,file:e.file,bytes:jb.length});
}

const displayFor=new Map(dm.files.map(e=>[e.asset,e]));
for(const [name,file,,order] of PAGES){
 const html=fs.readFileSync(path.join(C,file),'utf8');
 const srcs=[...html.matchAll(/<img src="data:image\/([a-z]+);base64,([^"]+)"/g)];
 if(srcs.length!==order.length)
  problems.push(`${name}：檔案裡有 ${srcs.length} 個內嵌影像，主稿推導應為 ${order.length} 個`);
 for(const [i,m] of srcs.entries()){
  const raw=Buffer.from(m[2],'base64');
  const want=order[i];
  const at=`${name} 第${i+1}張內嵌影像`;
  if(raw.slice(0,2).toString('hex')!=='ffd8'||raw.slice(-2).toString('hex')!=='ffd9')
   problems.push(`${at} 缺少 JPEG 起止標記（FFD8…FFD9）：bytes 被截斷，但 base64 形狀仍然合法`);
  if(want===undefined){problems.push(`${at} 主稿沒有對應的 figure`);continue;}
  const e=displayFor.get(want);
  if(!e){problems.push(`${at} 對應的 ${want} 不在 display-manifest 裡`);continue;}
  const got=sha(raw);
  if(got!==e.sha256)
   problems.push(`${at} 應該是 ${want}（display/${e.file}, ${e.sha256.slice(0,12)}…），實際 bytes 是 ${got.slice(0,12)}…（${shippedBytes.get(got)??'不是任何一個已審過的檔'}）`);
 }
}

const browser=await chromium.launch({headless:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
const report=[];
for(const [name,file,expected] of PAGES){
 const ctx=await browser.newContext({viewport:{width:1440,height:900},offline:true});
 const page=await ctx.newPage();
 await page.goto(pathToFileURL(path.join(C,file)).href);
 const m=await page.evaluate(async MIN=>{
  const imgs=[...document.querySelectorAll('figure.ink img')];
  imgs.forEach(i=>i.removeAttribute('loading'));
  const out=[];
  for(const i of imgs){
   let err=null;
   try{await i.decode();}catch(e){err=String(e&&e.message||e);}
   out.push({alt:(i.alt||'').slice(0,18),err,w:i.naturalWidth,h:i.naturalHeight,
     boxH:0,scheme:i.src.slice(0,22)});
  }
  // The deck hides every slide but the current one, so a figure's box is 0 until
  // its own slide is shown. Measuring without revealing reports 0 for all of
  // them; measuring only the visible one leaves the other 25 slides unmeasured.
  const slides=[...document.querySelectorAll('[data-slide]')];
  if(slides.length){
   for(let n=0;n<slides.length;n++){
    slides.forEach((s,j)=>{s.hidden=j!==n;s.inert=j!==n;});
    for(const [k,img] of imgs.entries()){
     if(!slides[n].contains(img))continue;
     out[k].boxH=Math.round(img.getBoundingClientRect().height);
    }
   }
  }else{
   for(const [k,img] of imgs.entries()) out[k].boxH=Math.round(img.getBoundingClientRect().height);
  }
  return {imgs:out,pending:document.querySelectorAll('.figure-pending').length};
 },MIN_PX);
 if(m.imgs.length!==expected)
  problems.push(`${name}：渲染出 ${m.imgs.length} 張圖，主稿推導應為 ${expected} 張`);
 if(m.pending)
  problems.push(`${name}：仍有 ${m.pending} 個「插圖尚未產生」佔位，不能出貨`);
 for(const [i,g] of m.imgs.entries()){
  const at=`${name} 第${i+1}張「${g.alt}」`;
  if(g.err) problems.push(`${at} 解不開：${g.err}（src 形狀對，bytes 不是有效影像）`);
  else if(!g.w||!g.h) problems.push(`${at} naturalWidth/Height 為 ${g.w}×${g.h}，等於沒有影像`);
  else if(g.w<MIN_PX) problems.push(`${at} 只有 ${g.w}×${g.h}px，低於 ${MIN_PX}px 下限`);
  if(g.boxH<MIN_BOX_PX) problems.push(`${at} 實際只佔 ${g.boxH}px 高，投影上看不到`);
 }
 report.push({page:name,file,figures:m.imgs.length,expected,pending:m.pending,
  natural:[...new Set(m.imgs.map(g=>g.w+'x'+g.h))]});
 await ctx.close();
}
await browser.close();

assert.deepEqual(problems,[],'\n  - '+problems.join('\n  - ')+'\n');
console.log(JSON.stringify({
 result:'PASS',
 derived_from:'課堂主稿.json',
 prose_figures_expected:proseFigures,
 slide_figures_expected:slideFigures,
 min_natural_px:MIN_PX,
 byte_chain:chain,
 pages:report,
 claim:'the shipped bytes are the reviewed display-tier files, carry intact JPEG markers, and decode and occupy a real box in Chrome; NOT a judgement that the drawing is the right drawing, and NOT a projector',
},null,1));
