import {createRequire} from 'node:module';
import fs from 'node:fs';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
const local=name=>new URL(name,import.meta.url);
// Use the workspace verifier installation, not nested self-media dependencies.
const require=createRequire(new URL('../../../../../../../../../package.json',import.meta.url));
const {chromium}=require('playwright');
const html=fs.readFileSync(local('observer-preview.html'));
const browser=await chromium.launch({headless:true});
const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
const checks=[];
try{
 await page.goto(local('observer-preview.html').href);
 for(const width of [1280,390]){
  await page.setViewportSize({width,height:900});
  const result=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,cards:[...document.querySelectorAll('.score-card')].map(el=>{const r=el.getBoundingClientRect();return {width:r.width,height:r.height,textLength:el.innerText.trim().length}}),nanya:document.querySelector('#nanya-research').innerText.includes('南亞科')}));
  if(result.scroll>width||result.cards.length!==20||!result.nanya||result.cards.some(c=>c.width<250||c.height<180||c.textLength<80))throw Error('Preview layout/content failed');
  checks.push(result);
  await page.screenshot({path:fileURLToPath(local(`preview-${width}.png`)),fullPage:true});
 }
 if(errors.length)throw Error(errors.join('\n'));
 fs.writeFileSync(local('preview-browser.json'),JSON.stringify({html_sha256:crypto.createHash('sha256').update(html).digest('hex'),checks,errors,published:false},null,2)+'\n');
 console.log(JSON.stringify({widths:checks.map(x=>x.width),cards:20,errors,html_sha256:crypto.createHash('sha256').update(html).digest('hex')}));
}finally{await browser.close();}
