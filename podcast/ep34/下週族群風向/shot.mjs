import { chromium } from 'playwright'
const DIR='/Users/chenkuichen/app/test/docs/self-media/podcast/ep34/下週族群風向'
const b = await chromium.launch()
const p = await b.newPage({ deviceScaleFactor: 2 })
await p.goto(`file://${DIR}/下週族群風向.html`,{waitUntil:'networkidle'})
await p.evaluate(async () => {
  await Promise.all([
    document.fonts.load('900 140px "Noto Serif TC"'),
    document.fonts.load('900 48px "Noto Serif TC"'),
    document.fonts.load('700 46px "Noto Serif TC"'),
    document.fonts.load('900 28px "Noto Sans TC"'),
    document.fonts.load('500 21px "Noto Sans TC"'),
  ]); await document.fonts.ready
})
await p.waitForTimeout(800)
const names=['01-封面','02-開獎','03-籌碼矩陣','04-三種盤']
const cs=await p.$$('.card'); let i=0
for(const c of cs){ await c.screenshot({path:`${DIR}/EP34-下週族群風向-${names[i]}.png`}); i++ }
await b.close(); console.log('shot', i)
