// 375px uses a labeled list: bars are intentionally hidden.
// Above 650px verify proportions; every width verifies labels and price dots.
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import {parseFragment} from '../../node_modules/parse5/dist/index.js';
import {pathToFileURL} from 'node:url';

export async function checkReadingDiagrams(browser, files) {
  const master=JSON.parse(fs.readFileSync(new URL('./課堂主稿.json',import.meta.url),'utf8'));
  // R64：期望數量要從「閱讀頁那兩張圖的實際來源」推，也就是 readingDiagramSlides，
  // 不是 val-pe.slide。投影步驟頁現在自己也帶 price-ruler 與 seg-num，
  // 沿用舊寫法會把兩邊加總成一個沒有任何頁面符合的期望值。
  const pe=master.sections.find(s=>s.id==='val-pe');
  const reading=pe.readingDiagramSlides;
  // R64e：閱讀版加入第五步的四季加總圖後是三張。張數期望值仍由來源推，不寫死語意。
  assert.ok(Array.isArray(reading)&&reading.length>=2,'val-pe.readingDiagramSlides must hold the reading diagrams');
  const expectedCards=reading.length;
  const source=parseFragment(reading.map(s=>typeof s==='string'?s:s.html).join(''));
  const all=[]; const walk=n=>{all.push(n);for(const c of n.childNodes||[])walk(c)};walk(source);
  const has=(n,cls)=>(n.attrs||[]).some(a=>a.name==='class'&&a.value.split(/\s+/).includes(cls));
  const count=cls=>all.filter(n=>has(n,cls)).length;
  const expected={marks:count('ruler-mark'),labels:count('seg-num')+count('mark-num')+count('mark-why')};
  assert.ok(expected.marks>0&&expected.labels>0,'source diagram elements missing');
  const results=[];
  for (const file of files) for (const width of [1280,768,375]) {
    const page=await browser.newPage({viewport:{width,height:900}});
    try {
      await page.goto(pathToFileURL(path.resolve(file)).href,{waitUntil:'domcontentloaded'});
      const data=await page.locator('#valuation-diagrams').evaluate(root=>{
        const box=root.getBoundingClientRect();
        const rect=n=>{if(!n)return null;const r=n.getBoundingClientRect();return {left:r.left,right:r.right,width:r.width,height:r.height,visible:n.checkVisibility({checkVisibilityCSS:true,checkOpacity:true}),font:parseFloat(getComputedStyle(n).fontSize)}};
        return {visible:root.checkVisibility({checkVisibilityCSS:true,checkOpacity:true}),cards:root.querySelectorAll('[data-reading-diagram]').length, hidden:!!root.closest('details:not([open])'),
          box:{left:box.left,right:box.right},
          bars:[...root.querySelectorAll('.walk-overview .seg-fill')].map(rect),
          labels:[...root.querySelectorAll('.seg-num,.mark-num,.mark-why')].map(n=>({...rect(n),text:n.textContent})),
          marks:[...root.querySelectorAll('.ruler-mark')].map(n=>({dot:rect(n.querySelector('.mark-dot')),value:Number(n.querySelector('.mark-num').textContent.replace('元',''))})),
          track:rect(root.querySelector('.ruler-track')),
          toolLinks:[...root.querySelectorAll('a')].map(n=>n.getAttribute('href'))};
      });
      const tag=`${file} ${width}px`;
      assert.equal(data.cards,expectedCards,tag+' must contain every reading diagram');assert.equal(data.hidden,false,tag+' must not hide figures inside research details');
      assert.equal(data.visible,true,tag+' diagrams must be visible');
      assert.equal(data.marks.length,expected.marks,tag+' price marks missing');
      assert.equal(data.labels.length,expected.labels,tag+' diagram labels missing');
      assert.equal(data.bars.length,2,tag+' overview bars missing');
      assert.ok(data.track,tag+' price track missing');
      assert.ok(data.labels.every(n=>n.visible&&n.height>0&&n.font>=15),tag+' labels must be readable');
      for(const mark of data.marks)assert.ok(mark.dot?.visible&&mark.dot.width>=10&&mark.dot.height>=10,tag+' price dot not visible');
      assert.ok(data.labels.every(n=>n.left>=data.box.left-1&&n.right<=data.box.right+1),tag+' labels exceed reading area');
      assert.ok(data.toolLinks.includes('#valuation-tools'),tag+' must reach the local calculator');
      if(width>650){
        const total=data.bars.reduce((s,n)=>s+n.width,0);
        assert.ok(data.bars.every(n=>n.visible&&n.height>=16),tag+' bars not visible');
        assert.ok(Math.abs(data.bars[0].width/total-.945)<.001,tag+' overview proportions drifted');
        for(const mark of data.marks){
          assert.ok(mark.dot.width>=10,tag+' price dot not visible');
          const actual=mark.dot.left+mark.dot.width/2;
          const expected=data.track.left+data.track.width*mark.value/300;
          assert.ok(Math.abs(actual-expected)<2,tag+' price dot position changed');
        }
      }
      results.push({file,width,diagrams:expectedCards,visible:true});
    } finally {await page.close();}
  }
  return results;
}
