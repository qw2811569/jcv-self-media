// Deck-fits gate for 分享教材/classroom.html.
//
// check-flow-layout.mjs measures .flow diagrams. Most deck slides have no .flow
// at all, so nothing measured whether a slide of plain copy still fits on the
// screen it is projected on. A slide that runs past the bottom does not break
// the build, does not throw, and looks fine while you author it -- you only
// find out in the room, when the last line is below the projector's frame and
// the presenter has to scroll mid-sentence.
//
// The 2026-09-17 third round added a 26th slide (你的標準，和本輪的結果), which
// is the longest copy-only slide in the deck. That is exactly the edit this gate
// exists to catch the next time.
//
//   node docs/self-media/lecture/新手投資講座/check-deck-fits.mjs
//
// It asserts, per slide, at every viewport:
//   * the slide actually rendered with a non-zero box -- an absent slide would
//     otherwise satisfy "it fits" for free;
//   * the document does not scroll (scrollHeight === clientHeight), i.e. the
//     whole slide is inside the frame with the sticky controls;
//   * the copy's computed font-size stays at or above FONT_FLOOR, so "it fits"
//     can never be bought by shrinking the type below readable size.
//
// Calibration (2026-09-17, 1024x768): baseline slide 6 measures
// scrollHeight 768 === clientHeight 768; appending 40 paragraphs to it pushes
// scrollHeight to 2224 and the assertion below fails. The measurement
// discriminates; it is not 0 === 0 for free.
//
// Scope: local Chrome layout at fixed viewports. NOT a real projector (brightness,
// colour, back-row legibility still need the room) and NOT a rehearsal.
import {chromium} from 'playwright';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';

const C=path.dirname(fileURLToPath(import.meta.url));
const DECK='分享教材/classroom.html';
const MIN_SLIDES=26;          // a build that silently drops slides fails here
const FONT_FLOOR=18;          // px; deck copy is clamp(20px,...) at desktop, 19px at <=600
const VIEWPORTS=[[1024,768],[1280,800],[1440,900],[1280,720],[1920,1080]];

const browser=await chromium.launch({headless:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
const problems=[];
const report=[];
for(const [width,height] of VIEWPORTS){
 const ctx=await browser.newContext({viewport:{width,height},offline:true});
 const page=await ctx.newPage();
 await page.goto(pathToFileURL(path.join(C,DECK)).href);
 const count=await page.evaluate(()=>document.querySelectorAll('[data-slide]').length);
 if(count<MIN_SLIDES) problems.push(`${width}x${height}: 只有 ${count} 頁投影，預期 >= ${MIN_SLIDES}`);
 let tightest={slack:Infinity};
 for(let i=0;i<count;i++){
  const m=await page.evaluate(i=>{
   const slides=[...document.querySelectorAll('[data-slide]')];
   slides.forEach((s,j)=>{s.hidden=j!==i;s.inert=j!==i;});
   window.scrollTo(0,0);
   const slide=slides[i];
   const box=slide.getBoundingClientRect();
   const copy=slide.querySelector('.slide-copy');
   const doc=document.documentElement;
   return {
    rendered:box.width>0&&box.height>0,
    slack:doc.clientHeight-doc.scrollHeight,
    font:copy?parseFloat(getComputedStyle(copy).fontSize):0,
    title:(slide.querySelector('h2')?.textContent||'').trim().slice(0,20),
   };
  },i);
  if(!m.rendered) problems.push(`${width}x${height} 第${i+1}頁「${m.title}」沒有渲染（box 為 0），幾何斷言不算數`);
  if(m.slack<0) problems.push(`${width}x${height} 第${i+1}頁「${m.title}」超出畫面 ${-m.slack}px，現場要捲動才看得到結尾`);
  if(m.font<FONT_FLOOR) problems.push(`${width}x${height} 第${i+1}頁「${m.title}」內文只有 ${m.font}px，低於 ${FONT_FLOOR}px`);
  if(m.slack<tightest.slack) tightest={slack:m.slack,page:i+1,title:m.title,font:m.font};
 }
 report.push({viewport:`${width}x${height}`,slides:count,tightest});
 await ctx.close();
}
await browser.close();

assert.deepEqual(problems,[],'\n  - '+problems.join('\n  - ')+'\n');
console.log(JSON.stringify({
 result:'PASS',
 deck:DECK,
 viewports:report,
 font_floor_px:FONT_FLOOR,
 claim:'local Chrome layout at fixed viewports; not a real projector and not a rehearsal',
},null,1));
