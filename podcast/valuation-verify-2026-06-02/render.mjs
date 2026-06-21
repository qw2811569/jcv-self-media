import { chromium } from 'playwright'
const b = await chromium.launch()
const p = await b.newPage({ deviceScaleFactor: 2 })
await p.goto('file:///Users/chenkuichen/app/test/.tmp/valuation-verify/cards3.html',{waitUntil:'networkidle'})
await p.evaluate(async () => {
  await Promise.all([
    document.fonts.load('900 104px "Noto Serif TC"'),
    document.fonts.load('700 46px "Noto Serif TC"'),
    document.fonts.load('500 25px "Noto Sans TC"'),
    document.fonts.load('900 40px "Noto Sans TC"'),
    document.fonts.load('40px "Gloock"'),
    document.fonts.load('700 20px "PlexMonoB"'),
    document.fonts.load('20px "PlexMono"'),
  ]); await document.fonts.ready
})
await p.waitForTimeout(800)
const chk=await p.evaluate(()=>({serif:document.fonts.check('900 104px "Noto Serif TC"'),gloock:document.fonts.check('40px "Gloock"'),plexb:document.fonts.check('700 20px "PlexMonoB"')}))
console.log('FONTS', JSON.stringify(chk))
const cs=await p.$$('.card'); let i=1
for(const c of cs){ await c.screenshot({path:`/Users/chenkuichen/app/test/.tmp/valuation-verify/w${i}.png`}); i++ }
await b.close(); console.log('shot', i-1)
