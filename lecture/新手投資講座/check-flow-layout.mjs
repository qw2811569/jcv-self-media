// Flow-diagram layout gate for the 2026-09-20 course materials.
//
// Round 1 rendered the valuation chains as .flow / .flow-step boxes but only
// ever measured them at one viewport (1440x900, in the throwaway smoke script).
// A flex-wrap diagram does not overflow the page, so "it looks fine" at one
// width says nothing about 1024 or about the projector. This gate measures the
// real boxes at every width the diagrams are actually shown at.
//
//   node docs/self-media/lecture/新手投資講座/check-flow-layout.mjs
//
// It asserts, per .flow element:
//   * it actually rendered (non-zero box) -- an absent element would otherwise
//     satisfy every geometry assertion below for free;
//   * no horizontal overflow of the rail itself;
//   * every .flow-step inside it holds its own text (scrollWidth fits), so a
//     step never clips;
//   * computed font-size stays at or above FONT_FLOOR, so "it fits" can never
//     be bought by shrinking the type below readable size.
//
// Scope: local Chromium layout at fixed viewports. NOT a real projector, not a
// rehearsal, and not a judgement about whether the slide reads well.
import {chromium} from 'playwright';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {FLOW_LOCATIONS,coverageErrors} from './lib/flow-locations.mjs';

const C=path.dirname(fileURLToPath(import.meta.url));
const FONT_FLOOR=13;      // px; below this the diagram stops being readable from a seat
// A flex row that stops wrapping does NOT overflow: the steps shrink instead and
// the text reflows into tall narrow slivers, which is the actual "文字擠壓" failure
// and is invisible to both the overflow and the font-size checks (measured:
// baseline max 2.7 lines per step, flex-wrap:nowrap pushes it to 4.6).
const MAX_STEP_LINES=3.5;
// Each required chain has a teaching location. A duplicate in another section
// cannot stand in for a missing chain. Quarter addition has its own geometry.
const EXPECT=FLOW_LOCATIONS;
const READING=[[1440,900],[1280,800],[1024,768]];
const DECK=[[1920,1080],[1280,800],[1024,768]];
const PAGES=[
 ['奎叔完整備課-2026-09-15.html',READING,false],
 ['分享教材/after-class.html',READING,false],
 ['分享教材/classroom.html',DECK,true],
];

const browser=await chromium.launch({headless:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
const problems=[];
const report=[];
for(const [file,sizes,isDeck] of PAGES){
 for(const [width,height] of sizes){
  const ctx=await browser.newContext({viewport:{width,height},offline:true});
  const page=await ctx.newPage();
  const errs=[];
  page.on('pageerror',e=>errs.push(String(e)));
  await page.goto(pathToFileURL(path.join(C,file)).href,{waitUntil:'load'});
  if(isDeck){
   // Slides ship hidden+inert; a hidden element measures 0 and would pass every
   // check without ever having been laid out. Reveal them all before measuring.
   await page.evaluate(()=>document.querySelectorAll('[data-slide]').forEach(s=>{s.hidden=false;s.inert=false;}));
  }
  // Supplementary reading is collapsed by design; expand it to test the same
  // diagrams a reader sees after opening the section.
  if(!isDeck)await page.evaluate(()=>document.querySelectorAll('details').forEach(d=>d.open=true));
  const coverage=await page.evaluate(selectors=>selectors.map(selector=>({selector,count:document.querySelectorAll(selector).length})),EXPECT[file]);
  const data=await page.evaluate(FLOOR=>{
   const out=[];
   document.querySelectorAll('.flow,.quarter-sum').forEach((flow,i)=>{
    const rail=flow.getBoundingClientRect();
    const steps=[...flow.querySelectorAll('.flow-step,.flow-op,.qs-label,.qs-num,.qs-unit,.qs-why,.qs-op')].map(el=>{
     const r=el.getBoundingClientRect();
     const cs=getComputedStyle(el);
     const lineHeight=parseFloat(cs.lineHeight)||parseFloat(cs.fontSize)*1.45;
     return {text:el.textContent.trim().slice(0,18),w:Math.round(r.width),h:Math.round(r.height),
             sw:el.scrollWidth,cw:el.clientWidth,
             lines:Math.round(el.scrollHeight/lineHeight*10)/10,
             font:parseFloat(cs.fontSize)};
    });
    out.push({index:i,railW:Math.round(rail.width),railH:Math.round(rail.height),
              railSW:flow.scrollWidth,railCW:flow.clientWidth,
              label:steps.map(s=>s.text).join(' ').slice(0,60),steps});
   });
   return out;
  },FONT_FLOOR);
  const tag=`${file} @${width}x${height}`;
  if(errs.length)problems.push(`${tag}: page error ${errs[0]}`);
  for(const error of coverageErrors(coverage,data.length,EXPECT[file]))problems.push(`${tag}: ${error}`);
  for(const f of data){
   if(f.railW<=0||f.railH<=0)problems.push(`${tag}: .flow[${f.index}] 沒有渲染（${f.railW}x${f.railH}）「${f.label}」`);
   if(f.railSW>f.railCW+1)problems.push(`${tag}: .flow[${f.index}] 橫向溢出 ${f.railSW}>${f.railCW}「${f.label}」`);
   if(!f.steps.length)problems.push(`${tag}: .flow[${f.index}] 沒有任何 step`);
   for(const s of f.steps){
    if(s.w<=0||s.h<=0)problems.push(`${tag}: step「${s.text}」沒有渲染`);
    if(s.sw>s.cw+1)problems.push(`${tag}: step「${s.text}」文字被擠壓 scrollWidth ${s.sw}>clientWidth ${s.cw}`);
    if(!(s.font>=FONT_FLOOR))problems.push(`${tag}: step「${s.text}」字級 ${s.font}px 低於下限 ${FONT_FLOOR}px`);
    if(s.lines>MAX_STEP_LINES)problems.push(`${tag}: step「${s.text}」被擠成 ${s.lines} 行（上限 ${MAX_STEP_LINES}），格子寬 ${s.w}px`);
   }
  }
  report.push({page:file,viewport:`${width}x${height}`,flows:data.length,
               coverage,
               max_step_lines:data.length?Math.max(...data.flatMap(f=>f.steps.map(s=>s.lines))):null,
               min_font:data.length?Math.min(...data.flatMap(f=>f.steps.map(s=>s.font))):null,
               widest_rail:data.length?Math.max(...data.map(f=>f.railW)):null,
               tallest_rail:data.length?Math.max(...data.map(f=>f.railH)):null});
 }
}
await browser.close();
if(problems.length){console.error(problems.join('\n'));process.exit(1);}
assert.ok(report.length===PAGES.reduce((a,[,s])=>a+s.length,0));
console.log(JSON.stringify({result:'PASS',font_floor_px:FONT_FLOOR,max_step_lines:MAX_STEP_LINES,measurements:report,
 claim:'local Chromium layout at fixed viewports; not a real projector and not a rehearsal'},null,1));
