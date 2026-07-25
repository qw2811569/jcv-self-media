import { chromium } from 'playwright'
const DIR='/Users/chenkuichen/app/test/docs/self-media/podcast/ep36/下週族群風向'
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
// 品質檢查：溢出 + 破折號
const qa = await p.evaluate(()=>{
  const cards=[...document.querySelectorAll('.card')]
  const over=[]
  cards.forEach((c,i)=>{ if(c.scrollHeight>c.clientHeight+1) over.push(`卡${i+1} 溢出 ${c.scrollHeight-c.clientHeight}px`) })
  const dash=(document.body.innerText.match(/—/g)||[]).length
  return {over,dash}
})
console.log('溢出:', qa.over.length? qa.over.join(' · ') : '0 ✓', '| 破折號:', qa.dash)
const names=['01-封面','02-開獎','03-籌碼矩陣','04-手價四象限']
const cs=await p.$$('.card'); let i=0
for(const c of cs){ await c.screenshot({path:`${DIR}/EP36-下週族群風向-${names[i]}.png`}); i++ }
await b.close(); console.log('shot', i)
