import { chromium } from 'playwright'
const b = await chromium.launch()
const p = await b.newPage({ deviceScaleFactor: 2 })
await p.goto('file:///Users/chenkuichen/app/test/.tmp/scorecard/card-real.html',{waitUntil:'networkidle'})
await p.evaluate(async () => {
  await Promise.all([
    document.fonts.load('900 116px "Noto Sans TC"'),document.fonts.load('900 52px "Noto Sans TC"'),
    document.fonts.load('700 22px "Noto Sans TC"'),document.fonts.load('500 21px "Noto Sans TC"'),
  ]); await document.fonts.ready
})
await p.waitForTimeout(700)
const c=await p.$('.card'); await c.screenshot({path:'/Users/chenkuichen/app/test/.tmp/scorecard/real.png'})
await b.close(); console.log('ok')
