import { chromium } from 'playwright'
const b = await chromium.launch()
const p = await b.newPage({ deviceScaleFactor: 2 })
await p.goto('file:///Users/chenkuichen/app/test/.tmp/scorecard/card-real.html',{waitUntil:'networkidle'})
await p.evaluate(async () => {
  await Promise.all([
    document.fonts.load('900 108px "Noto Serif TC"'),document.fonts.load('900 42px "Noto Serif TC"'),
    document.fonts.load('500 22px "Noto Sans TC"'),document.fonts.load('50px "Gloock"'),
    document.fonts.load('700 20px "PlexMonoB"'),document.fonts.load('19px "PlexMono"'),
  ]); await document.fonts.ready
})
await p.waitForTimeout(800)
const c=await p.$('.card'); await c.screenshot({path:'/Users/chenkuichen/app/test/.tmp/scorecard/real.png'})
await b.close(); console.log('ok')
