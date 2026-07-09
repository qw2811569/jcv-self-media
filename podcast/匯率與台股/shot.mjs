import { chromium } from 'playwright'
const DIR='/Users/chenkuichen/app/test/docs/self-media/podcast/匯率與台股'
const b = await chromium.launch()
const p = await b.newPage({ deviceScaleFactor: 2 })
await p.goto(`file://${DIR}/cards.html`,{waitUntil:'networkidle'})
await p.evaluate(async () => {
  await Promise.all([
    document.fonts.load('900 120px "Noto Serif TC"'),
    document.fonts.load('900 78px "Noto Serif TC"'),
    document.fonts.load('400 34px Gloock'),
    document.fonts.load('700 24px PlexMonoB'),
    document.fonts.load('500 26px "Noto Sans TC"'),
  ]); await document.fonts.ready
})
await p.waitForTimeout(800)
// 品質檢查：文字塊出界（絕對定位不觸發 scroll，改用 bounding rect）+ 破折號
const qa = await p.evaluate(()=>{
  const cards=[...document.querySelectorAll('.card')]
  const over=[]
  const TXT='.h1,.txt,.stats,.pull,.side,.note,.figcap,.two,.nowtab,.gnum,.sub,.kick,.honest,.quote,.tail,.vsbar,.riv,.cover'
  cards.forEach((c,i)=>{
    const cr=c.getBoundingClientRect()
    c.querySelectorAll(TXT).forEach(el=>{
      const r=el.getBoundingClientRect(); const tol=2
      const out=[]
      if(r.left<cr.left-tol) out.push('左'+Math.round(cr.left-r.left))
      if(r.right>cr.right+tol) out.push('右'+Math.round(r.right-cr.right))
      if(r.top<cr.top-tol) out.push('上'+Math.round(cr.top-r.top))
      if(r.bottom>cr.bottom+tol) out.push('下'+Math.round(r.bottom-cr.bottom))
      if(out.length) over.push(`卡${i+1} ${el.className.split(' ')[0]} 出界[${out.join(',')}]`)
    })
  })
  const dash=(document.body.innerText.match(/—/g)||[]).length
  return {over, dash}
})
console.log('文字出界:', qa.over.length? qa.over.join(' · ') : '0 ✓', '| 破折號:', qa.dash)
const cs = await p.$$('.card'); let i=0
for (const c of cs){ await c.screenshot({path:`${DIR}/卡${i+1}.png`}); i++ }
await b.close(); console.log('shot', i)
