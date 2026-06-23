import { chromium } from 'playwright'
const b = await chromium.launch()
const p = await b.newPage({ deviceScaleFactor: 2 })
await p.goto('file:///Users/chenkuichen/app/test/.tmp/scorecard/cards.html',{waitUntil:'networkidle'})
await p.evaluate(async () => {
  await Promise.all([
    document.fonts.load('900 96px "Noto Serif TC"'),document.fonts.load('700 38px "Noto Serif TC"'),
    document.fonts.load('500 23px "Noto Sans TC"'),document.fonts.load('40px "Gloock"'),
    document.fonts.load('700 20px "PlexMonoB"'),document.fonts.load('20px "PlexMono"'),
  ]); await document.fonts.ready
})
await p.waitForTimeout(800)
const cs=await p.$$('.card'); let i=1
for(const c of cs){ await c.screenshot({path:`/Users/chenkuichen/app/test/.tmp/scorecard/s${i}.png`}); i++ }
await b.close(); console.log('shot',i-1)
