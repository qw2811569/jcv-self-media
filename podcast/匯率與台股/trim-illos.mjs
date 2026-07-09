// 去背 + 自動裁切插畫：AI 生成的奶油底 → 透明，裁到主體邊界
// 透明底直接疊卡片奶油底 = 零接縫，只留墨黑+橘線條
import { chromium } from 'playwright'
import { readFileSync, writeFileSync } from 'node:fs'
const DIR='/Users/chenkuichen/app/test/docs/self-media/podcast/匯率與台股'
const SRC='/Users/chenkuichen/app/test/.tmp/fx-illos'
// 對應：卡號 → 原始檔
const MAP={
  2:'2026-07-09T13-06-25-074Z-beige-cream-burnt-orangeflat-minimal-editorial-v-1.png',
  3:'2026-07-09T13-06-37-770Z-beige-cream-burnt-orangeflat-minimal-editorial-v-1.png',
  4:'2026-07-09T13-04-49-132Z-beige-cream-burnt-orangeflat-minimal-editorial-v-1.png',
  5:'2026-07-09T13-24-54-107Z-beige-cream-burnt-orangeflat-minimal-editorial-v-1.png',
  7:'2026-07-09T13-25-07-603Z-beige-cream-burnt-orangeflat-minimal-editorial-v-1.png',
}
const b=await chromium.launch()
const p=await b.newPage()
for(const [card,fn] of Object.entries(MAP)){
  const dataUrl='data:image/png;base64,'+readFileSync(`${SRC}/${fn}`).toString('base64')
  const out=await p.evaluate(async (durl)=>{
    const img=new Image(); img.src=durl; await img.decode()
    const w=img.naturalWidth,h=img.naturalHeight
    const cv=document.createElement('canvas'); cv.width=w; cv.height=h
    const ctx=cv.getContext('2d'); ctx.drawImage(img,0,0)
    const im=ctx.getImageData(0,0,w,h); const d=im.data
    // 背景色 = 四角平均
    const corners=[[0,0],[w-1,0],[0,h-1],[w-1,h-1]]
    let br=0,bg=0,bb=0
    for(const [x,y] of corners){const i=(y*w+x)*4; br+=d[i]; bg+=d[i+1]; bb+=d[i+2]}
    br/=4; bg/=4; bb/=4
    const t0=30, t1=62  // 距背景 <30 全透明，>62 全不透明，中間羽化
    let minx=w,miny=h,maxx=0,maxy=0
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const i=(y*w+x)*4
      const dist=Math.sqrt((d[i]-br)**2+(d[i+1]-bg)**2+(d[i+2]-bb)**2)
      let a=(dist-t0)/(t1-t0); a=a<0?0:a>1?1:a
      d[i+3]=Math.round(a*255)
      if(a>0.1){ if(x<minx)minx=x; if(x>maxx)maxx=x; if(y<miny)miny=y; if(y>maxy)maxy=y }
    }
    ctx.putImageData(im,0,0)
    // 裁切 + 少量留白
    const pad=Math.round(Math.max(w,h)*0.02)
    minx=Math.max(0,minx-pad); miny=Math.max(0,miny-pad)
    maxx=Math.min(w-1,maxx+pad); maxy=Math.min(h-1,maxy+pad)
    const cw=maxx-minx+1, ch=maxy-miny+1
    const cv2=document.createElement('canvas'); cv2.width=cw; cv2.height=ch
    cv2.getContext('2d').putImageData(im,-minx,-miny)
    return {dataUrl:cv2.toDataURL('image/png'), cw, ch}
  }, dataUrl)
  const buf=Buffer.from(out.dataUrl.split(',')[1],'base64')
  writeFileSync(`${DIR}/illo-card${card}.png`, buf)
  console.log(`卡${card}: 去背裁切 → ${out.cw}×${out.ch}`)
}
await b.close(); console.log('done')
