// 測試專用：直接列印一份 HTML 成 PDF（不做任何對應檢查），用來證明合成稿的總頁數。
import { chromium } from 'playwright'
const [html, out] = process.argv.slice(2)
const b = await chromium.launch()
const p = await b.newPage({ viewport: { width: 1080, height: 1527 } })
await p.goto('file://' + html)
await p.waitForTimeout(500)
await p.pdf({ path: out, width: '1080px', height: '1527px', printBackground: true, margin: { top: '0', bottom: '0', left: '0', right: '0' } })
await b.close()
