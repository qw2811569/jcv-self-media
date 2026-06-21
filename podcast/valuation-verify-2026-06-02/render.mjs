import { chromium } from 'playwright'
const b = await chromium.launch()
const p = await b.newPage({ deviceScaleFactor: 2 })
await p.goto('file:///Users/chenkuichen/app/test/.tmp/valuation-verify/cards11.html',{waitUntil:'networkidle'})
await p.evaluate(async()=>{ try{await document.fonts.load('900 130px "Noto Serif TC"')}catch(e){}; await document.fonts.ready })
await p.waitForTimeout(1500)
const chk = await p.evaluate(()=>({
  notoSerif900: document.fonts.check('900 130px "Noto Serif TC"'),
  notoSans900: document.fonts.check('900 40px "Noto Sans TC"'),
  plexmono: document.fonts.check('700 24px "PlexMono"'),
  gloock: document.fonts.check('400 40px "Gloock"'),
}))
console.log('FONT CHECK:', JSON.stringify(chk))
const cs=await p.$$('.card'); let i=1
for(const c of cs){ await c.screenshot({path:`/Users/chenkuichen/app/test/.tmp/valuation-verify/v${i}.png`}); i++ }
await b.close()
