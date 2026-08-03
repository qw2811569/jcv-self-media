// 去背 + 自動裁切 EP42 循環融資插畫。
// 結構照抄「匯率與台股/trim-illos.mjs」：四角取樣背景色 → 距離羽化 alpha → 裁 bbox。
// 多一步 palette snap，將生成圖的主體收斂成 §4.5A 精確墨黑／燒橙兩色。
import { chromium } from 'playwright'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const DIR = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(DIR, '../../../../..')
const MAP = {
  'illo-02-擔保.png': '.tmp/ep42-funding-illos/card02/2026-08-01T04-33-15-444Z-F4EEE1-23201B-F0501C-1.png',
  'illo-03-損益表.png': '.tmp/ep42-funding-illos/card03-v2/2026-08-01T04-37-20-039Z-F4EEE1-23201B-F0501C-1.png',
  'illo-04-兩條線.png': '.tmp/ep42-funding-illos/card04/2026-08-01T04-35-45-780Z-F4EEE1-23201B-F0501C-1.png',
  'illo-05-CDS.png': '.tmp/ep42-funding-illos/card05/2026-08-01T04-36-14-055Z-F4EEE1-23201B-F0501C-logo-1.png',
  'illo-06-兩本帳.png': '.tmp/ep42-funding-illos/card06-v2/2026-08-01T04-37-47-640Z-F4EEE1-23201B-F0501C-logo-1.png',
}

const browser = await chromium.launch()
const page = await browser.newPage()

for (const [outputName, sourceName] of Object.entries(MAP)) {
  const source = resolve(ROOT, sourceName)
  const dataUrl = `data:image/png;base64,${readFileSync(source).toString('base64')}`
  const output = await page.evaluate(async (inputUrl) => {
    const image = new Image()
    image.src = inputUrl
    await image.decode()

    const width = image.naturalWidth
    const height = image.naturalHeight
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    context.drawImage(image, 0, 0)
    const imageData = context.getImageData(0, 0, width, height)
    const pixels = imageData.data

    const corners = [[0, 0], [width - 1, 0], [0, height - 1], [width - 1, height - 1]]
    let backgroundRed = 0
    let backgroundGreen = 0
    let backgroundBlue = 0
    for (const [x, y] of corners) {
      const offset = (y * width + x) * 4
      backgroundRed += pixels[offset]
      backgroundGreen += pixels[offset + 1]
      backgroundBlue += pixels[offset + 2]
    }
    backgroundRed /= corners.length
    backgroundGreen /= corners.length
    backgroundBlue /= corners.length

    const ink = [35, 32, 27]
    const orange = [240, 80, 28]
    // Qwen 原圖中央有極淡的奶油 vignette；門檻要高於該色階，否則裁完仍會看到矩形接縫。
    const transparentDistance = 64
    const opaqueDistance = 132
    let minX = width
    let minY = height
    let maxX = 0
    let maxY = 0
    let opaquePixels = 0

    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const offset = (y * width + x) * 4
        const red = pixels[offset]
        const green = pixels[offset + 1]
        const blue = pixels[offset + 2]
        const backgroundDistance = Math.sqrt(
          (red - backgroundRed) ** 2
          + (green - backgroundGreen) ** 2
          + (blue - backgroundBlue) ** 2,
        )
        const alphaRatio = Math.max(0, Math.min(1,
          (backgroundDistance - transparentDistance) / (opaqueDistance - transparentDistance),
        ))
        pixels[offset + 3] = Math.round(alphaRatio * 255)

        if (alphaRatio > 0) {
          // 背景與黑線混色時 R/G 差很小；橘線即使在羽化邊緣，R 仍明顯高於 G。
          // 用色相方向判斷可避免黑線外圍被最近色距誤判成橘色光暈。
          const palette = red - green > 25 ? orange : ink
          pixels[offset] = palette[0]
          pixels[offset + 1] = palette[1]
          pixels[offset + 2] = palette[2]
        }

        if (alphaRatio > 0.1) {
          minX = Math.min(minX, x)
          minY = Math.min(minY, y)
          maxX = Math.max(maxX, x)
          maxY = Math.max(maxY, y)
        }
        if (alphaRatio > 0.95) opaquePixels += 1
      }
    }

    if (minX > maxX || minY > maxY) throw new Error('找不到可裁切主體')
    context.putImageData(imageData, 0, 0)

    const pad = Math.round(Math.max(width, height) * 0.02)
    minX = Math.max(0, minX - pad)
    minY = Math.max(0, minY - pad)
    maxX = Math.min(width - 1, maxX + pad)
    maxY = Math.min(height - 1, maxY + pad)
    const cropWidth = maxX - minX + 1
    const cropHeight = maxY - minY + 1
    const cropped = document.createElement('canvas')
    cropped.width = cropWidth
    cropped.height = cropHeight
    cropped.getContext('2d').drawImage(canvas, minX, minY, cropWidth, cropHeight, 0, 0, cropWidth, cropHeight)

    const cornerAlpha = [...corners].map(([x, y]) => imageData.data[(y * width + x) * 4 + 3])
    return {
      dataUrl: cropped.toDataURL('image/png'),
      cropWidth,
      cropHeight,
      cornerAlpha,
      opaquePixels,
    }
  }, dataUrl)

  writeFileSync(resolve(DIR, outputName), Buffer.from(output.dataUrl.split(',')[1], 'base64'))
  console.log(`${outputName}: 去背裁切 ${output.cropWidth}x${output.cropHeight} · corners alpha ${output.cornerAlpha.join('/')} · opaque ${output.opaquePixels}`)
}

await browser.close()
console.log(`TRIM PASS (${Object.keys(MAP).length} 張)`)
