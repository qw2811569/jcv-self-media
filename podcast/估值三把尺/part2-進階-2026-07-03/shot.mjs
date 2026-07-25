import { chromium } from 'playwright'
const DIR='/Users/chenkuichen/app/test/docs/self-media/podcast/估值三把尺/part2-進階-2026-07-03'
const b = await chromium.launch()
const p = await b.newPage({ deviceScaleFactor: 2 })
await p.goto(`file://${DIR}/cards.html`,{waitUntil:'networkidle'})
await p.evaluate(async () => {
  await Promise.all([
    document.fonts.load('900 104px "Noto Serif TC"'),
    document.fonts.load('700 42px "Noto Serif TC"'),
    document.fonts.load('500 24px "Noto Sans TC"'),
    document.fonts.load('900 44px "Noto Sans TC"'),
    document.fonts.load('70px "Gloock"'),
    document.fonts.load('700 20px "PlexMonoB"'),
    document.fonts.load('20px "PlexMono"'),
  ]); await document.fonts.ready
})
await p.waitForTimeout(800)
const chk=await p.evaluate(()=>({serif:document.fonts.check('900 104px "Noto Serif TC"'),gloock:document.fonts.check('70px "Gloock"'),plexb:document.fonts.check('700 20px "PlexMonoB"')}))
console.log('FONTS', JSON.stringify(chk))
const cs=await p.$$('.card'); let i=1
for(const c of cs){ await c.screenshot({path:`${DIR}/卡${i}.png`}); i++ }
await b.close(); console.log('shot', i-1)
