const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require(require.resolve('playwright',{paths:[process.cwd()]}));

(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
 try {
  const target=pathToFileURL(path.resolve('docs/self-media/lecture/新手投資講座/一支筆市場遊戲-投影版.html')).href;
  const requests=[],errors=[],sizes=[];
  const headings=['title-1','rule-shares','rule-roles','rule-action','rule-payout','title-3','title-4','title-5','title-6','title-7','title-flow','title-chipchart','title-honest','title-9','title-8'];
  for(const viewport of [{width:1920,height:1080},{width:1280,height:720},{width:1024,height:768}]) {
   const context=await browser.newContext({viewport,offline:true,reducedMotion:'reduce'});
   const page=await context.newPage();
   page.on('request',r=>{if(!r.url().startsWith('file:'))requests.push(r.url());});
   page.on('pageerror',e=>errors.push(String(e)));
   await page.goto(target);
   for(let index=0;index<headings.length;index++) {
    assert.equal(await page.locator('.slide:not([hidden])').count(),1);
    const visible=page.locator('.slide:not([hidden])');
    assert.equal(await visible.locator('h1,h2').getAttribute('id'),headings[index]);
    if(headings[index]==='rule-roles') {
     const text=await visible.innerText();
     for(const phrase of ['股民','主力','四桌各一隊 A／B／C／D','9／9／9／8人','我的卡和點數會用完','分桌老師是主力／發消息的造市商','互相吐槽或用一句話陷害對方']) assert(text.includes(phrase),`missing role contract: ${phrase}`);
    }
    if(headings[index]==='title-chipchart') {
     const box=await visible.locator('svg.chart').boundingBox();
     assert(box&&box.width>=320&&box.height>=200,`chip-flow chart collapsed: ${JSON.stringify(box)}`);
     const text=await visible.innerText();
     for(const phrase of ['吸籌','派籌','示範','不是他們的成交結果','4 → 6 → 8 → 4','8 → 6 → 4 → 8']) assert(text.includes(phrase),`missing chip-chart contract: ${phrase}`);
    }
    if(headings[index]==='title-flow') {
     const text=await visible.innerText();
     for(const phrase of ['吸籌＝主力持倉增加','派籌＝主力持倉減少','三輪的增減，不等於長期意圖的證明','示範','不是他們的成交結果']) assert(text.includes(phrase),`missing chip-flow contract: ${phrase}`);
    }
    assert.equal(await page.locator('.slide[hidden][inert]').count(),headings.length-1);
    const layout=await page.evaluate(()=>{
     const main=document.querySelector('main').getBoundingClientRect();
     const nodes=[...document.querySelectorAll('.slide:not([hidden]) h1,.slide:not([hidden]) h2,.slide:not([hidden]) p,.slide:not([hidden]) dl,.slide:not([hidden]) svg,.slide:not([hidden]) .round-foot,.slide:not([hidden]) .diagram,.slide:not([hidden]) .transfer,.slide:not([hidden]) .rule-options,.slide:not([hidden]) .round-flow,.slide:not([hidden]) .chipflow,.slide:not([hidden]) .rule-grid,.slide:not([hidden]) .chart-layout')];
     const overflow=nodes.map(n=>({tag:n.tagName,text:n.textContent.slice(0,30),r:n.getBoundingClientRect()})).filter(x=>x.r.top<main.top-1||x.r.bottom>main.bottom+1||x.r.left<0||x.r.right>innerWidth+1).map(x=>({tag:x.tag,text:x.text}));
     return {overflow,width:document.documentElement.scrollWidth,height:document.documentElement.scrollHeight};
    });
    assert.equal(layout.width<=viewport.width+1,true,`horizontal overflow ${JSON.stringify(viewport)} page ${index+1}`);
    assert.equal(layout.height<=viewport.height+1,true,`vertical overflow ${JSON.stringify(viewport)} page ${index+1}`);
    assert.deepEqual(layout.overflow,[],`content beyond slide ${JSON.stringify(viewport)} page ${index+1}`);
    if(viewport.width===1280 && [2,3,5,10,11].includes(index)) await page.screenshot({path:`.tmp/pen-market-game/root-slide-${index+1}.png`});
    if(index<headings.length-1)await page.locator('#next').click();
   }
   await page.keyboard.press('ArrowRight');
   assert.equal(await page.locator('#page-number').innerText(),'15 / 15');
   await page.reload();
   assert.equal(await page.locator('#page-number').innerText(),'01 / 15');
   assert.equal((await page.locator('.slide:not([hidden])').innerText()).includes('備用筆於開場前'),false);
   sizes.push({...viewport,slides:headings.length,overflow:false});
   await context.close();
  }
  const context=await browser.newContext({viewport:{width:1280,height:720},offline:true,reducedMotion:'reduce'});
  const page=await context.newPage();
  await page.clock.install();
  await page.goto(target);
  await page.locator('#timer-toggle').click();
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.locator('#page-number').innerText(),'02 / 15','remote arrow must work after pressing timer');
  await page.locator('#next').focus();
  await page.keyboard.press('Space');
  assert.equal(await page.locator('#page-number').innerText(),'03 / 15','focused next button must advance only once');
  for(let i=0;i<3;i++) await page.locator('#next').click();
  await page.locator('#source-open').click();
  assert.equal(await page.locator('#source-dialog').isVisible(),true);
  assert((await page.locator('#source-dialog').innerText()).includes('2026-08-16(Sun)'));
  assert.equal((await page.locator('#source-dialog').innerText()).includes('12 分鐘'),false);
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.locator('#page-number').innerText(),'06 / 15','arrow key must not navigate while the modal is open');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#source-dialog').isVisible(),false);
  await page.keyboard.press('PageDown');
  assert.equal(await page.locator('#page-number').innerText(),'07 / 15');
  await page.clock.fastForward(900100);
  assert.equal(await page.locator('#clock').innerText(),'00:00');
  assert.equal(await page.locator('#page-number').innerText(),'07 / 15','timer must not reveal next slide');
  await page.locator('#timer-reset').click();
  assert.equal(await page.locator('#clock').innerText(),'15:00');
  await page.keyboard.press('f');
  const fullscreen=await page.evaluate(()=>Boolean(document.fullscreenElement));
  assert(fullscreen,'fullscreen shortcut after focused control');
  assert.deepEqual(requests,[]); assert.deepEqual(errors,[]);
  console.log(JSON.stringify({result:'PASS',sizes,offline:true,external_requests:requests.length,script_errors:errors.length,keyboard:'timer→ArrowRight; button→Space exactly once; PageDown; F',source_dialog:'old announcement only; no navigation through modal; Escape closes',timer:'mock clock expiry stays on current slide; reset 15:00',fullscreen,screenshots:['root-slide-3.png','root-slide-4.png','root-slide-6.png','root-slide-11.png','root-slide-12.png'],claim:'local Chromium viewport tests; not classroom projector or human playtest'}));
  await context.close();
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
