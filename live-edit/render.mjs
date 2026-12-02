// 自媒體正式內容的受信任 renderer（RS-73）。
//
// 只由 live-edit/adapter.py 呼叫：stdin 一個 job JSON（adapter 已驗過路徑），
// stdout 一個結果 JSON。本檔不讀內容根裡的任何程式；內容根只當「資料」讀：
//   - 所有請求一律走 http://jcv-live.invalid/ 這個假網域，由 page.route 自己回應，
//     只回 job.case_root 底下的檔（realpath 再核一次，擋 symlink 跳出）。
//   - 受信任字型走 /__jcv_fonts__/<id>，對應 adapter 給的絕對路徑（內容根外）。
//   - fonts.googleapis.com 的 css2 請求，回 adapter 產生的本機字型 CSS。
//   - 其他請求一律 abort；Chromium 另外指向不存在的 proxy，漏網請求也連不出去。
//   - 頁面 JavaScript 關閉（報告與圖卡 HTML 都不含 <script>）。
// 產物寫到 job.out_dir（內容根外的暫存資料夾），由 adapter 驗完再搬進內容根。

import { realpathSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'

const HOST = 'jcv-live.invalid'
const ORIGIN = `http://${HOST}`

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.ttc': 'font/collection',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
}

function finish(result) {
  process.stdout.write(JSON.stringify(result) + '\n')
}

class JobError extends Error {
  constructor(code, detail) {
    super(detail || code)
    this.code = code
  }
}

function readStdin() {
  return readFileSync(0, 'utf8')
}

function inside(child, parent) {
  const rel = path.relative(parent, child)
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
}

function pad(n, scheme) {
  if (scheme === 'pad2') return String(n).padStart(2, '0')
  if (scheme === 'zero-prefix') return `0${n}` // 7/19 原 render.mjs 的命名：page-01…page-09、page-010…
  throw new JobError('render_failed', `bad naming scheme ${scheme}`)
}

async function main() {
  const job = JSON.parse(readStdin())
  const caseRoot = realpathSync(job.case_root)
  const fontMap = job.font_files || {}
  const rewrites = (job.html_rewrites || []).map(([pattern, repl]) => [new RegExp(pattern, 'g'), repl])
  const googleCss = job.google_css || null
  const blocked = []
  const assertNoBlocked = () => {
    const real = blocked.filter((b) => !/favicon\.ico$/.test(b))
    if (real.length) throw new JobError('resource_missing', [...new Set(real)].slice(0, 5).join(' | '))
  }

  const browser = await chromium.launch({
    args: ['--proxy-server=http://127.0.0.1:9', '--proxy-bypass-list=<-loopback>', '--disable-background-networking'],
  })
  try {
    const context = await browser.newContext({
      viewport: { width: job.viewport.width, height: job.viewport.height },
      deviceScaleFactor: job.device_scale_factor,
      javaScriptEnabled: false,
      serviceWorkers: 'block',
      acceptDownloads: false,
    })
    await context.route('**/*', async (route) => {
      const req = route.request()
      let url
      try {
        url = new URL(req.url())
      } catch {
        blocked.push('bad-url')
        return route.abort()
      }
      if (url.protocol === 'http:' && url.host === HOST) {
        const rel = decodeURIComponent(url.pathname).replace(/^\/+/, '')
        if (rel.startsWith('__jcv_out__/')) {
          const name = rel.slice('__jcv_out__/'.length)
          if (!/^[^/\\]+\.png$/.test(name)) return route.abort()
          return route.fulfill({ status: 200, contentType: 'image/png', body: readFileSync(path.join(job.out_dir, name)) })
        }
        if (rel.startsWith('__jcv_fonts__/')) {
          const id = rel.slice('__jcv_fonts__/'.length)
          const file = fontMap[id]
          if (!file) {
            blocked.push(`font:${id}`)
            return route.abort()
          }
          return route.fulfill({ status: 200, contentType: MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', body: readFileSync(file) })
        }
        let file
        try {
          file = realpathSync(path.join(caseRoot, rel))
        } catch {
          blocked.push(`missing:${rel}`)
          return route.fulfill({ status: 404, body: '' })
        }
        if (!inside(file, caseRoot) || !statSync(file).isFile()) {
          blocked.push(`outside:${rel}`)
          return route.abort()
        }
        const ext = path.extname(file).toLowerCase()
        const type = MIME[ext]
        if (!type) {
          blocked.push(`type:${rel}`)
          return route.abort()
        }
        let body = readFileSync(file)
        if (type.startsWith('text/html') && rewrites.length) {
          let text = body.toString('utf8')
          for (const [re, repl] of rewrites) text = text.replace(re, repl)
          body = Buffer.from(text, 'utf8')
        }
        return route.fulfill({ status: 200, contentType: type, body })
      }
      if (googleCss && url.protocol === 'https:' && url.host === 'fonts.googleapis.com' && url.pathname === '/css2') {
        return route.fulfill({ status: 200, contentType: 'text/css; charset=utf-8', body: googleCss })
      }
      blocked.push(`external:${url.protocol}//${url.host}${url.pathname}`)
      return route.abort()
    })

    const page = await context.newPage()
    const resp = await page.goto(`${ORIGIN}/${job.html.split('/').map(encodeURIComponent).join('/')}`, { waitUntil: 'load', timeout: 60000 })
    if (!resp || resp.status() !== 200) throw new JobError('missing_input', `html status ${resp && resp.status()}`)

    await page.evaluate(async (faces) => {
      await Promise.all(faces.map((f) => document.fonts.load(f).catch(() => null)))
      await document.fonts.ready
    }, job.font_loads || [])
    await page.waitForTimeout(job.settle_ms || 400)

    // 必要資源：同案資料夾內找不到、被擋的外部請求、未知字型 id，一律算失敗，不出缺圖成品。
    assertNoBlocked()

    // 圖片要真的解碼得出來：<img> 與 CSS 背景圖（含 ::before／::after）。
    const badImages = await page.evaluate(async () => {
      const bad = []
      for (const img of document.images) {
        try {
          await img.decode()
        } catch {
          bad.push(img.getAttribute('src') || '(img)')
          continue
        }
        if (!img.naturalWidth) bad.push(img.getAttribute('src') || '(img)')
      }
      const urls = new Set()
      for (const el of document.querySelectorAll('*')) {
        for (const pseudo of [null, '::before', '::after']) {
          const bg = getComputedStyle(el, pseudo).backgroundImage
          for (const m of bg.matchAll(/url\(["']?([^"')]+)["']?\)/g)) urls.add(m[1])
        }
      }
      for (const u of urls) {
        const im = new Image()
        im.src = u
        try {
          await im.decode()
          if (!im.naturalWidth) bad.push(u)
        } catch {
          bad.push(u)
        }
      }
      return bad
    })
    if (badImages.length) throw new JobError('resource_missing', `image ${badImages.slice(0, 5).join(' | ')}`)

    // 字型：family 相符、狀態 loaded，而且字重範圍涵蓋需要的字重（不是同 family 有任一 face 就算）。
    const missingFonts = await page.evaluate((faces) => {
      const toW = (v) => (v === 'normal' ? 400 : v === 'bold' ? 700 : Number(v))
      const missing = []
      for (const f of faces) {
        const m = f.match(/^(?:(\d{3}|bold|normal)\s+)?\S+\s+(["'])(.+)\2$/)
        if (!m) {
          missing.push(f)
          continue
        }
        const want = toW(m[1] || 'normal')
        const fam = m[3]
        const ok = [...document.fonts].some((ff) => {
          if (ff.family.replace(/["']/g, '') !== fam || ff.status !== 'loaded') return false
          const [lo, hi = lo] = String(ff.weight).trim().split(/\s+/).map(toW)
          return lo <= want && want <= hi
        })
        if (!ok) missing.push(f)
      }
      return missing
    }, job.font_required || [])
    if (missingFonts.length) throw new JobError('font_missing', missingFonts.join(' | '))

    // 實際用到的字型：掃每個有文字的元素，取 font-family 第一順位＋實際字重。
    // 該 family 由受信任清單（job.font_faces）決定有哪些 face：多字重的 family 必須有「涵蓋這個字重」
    // 且已載入的 face，不能拿同族另一字重或 fallback 充數；只有單一 face 的 family（設計上就靠它）要該 face 已載入。
    // 用到清單外的網頁字型也算失敗。
    const usedFonts = await page.evaluate(async (spec) => {
      const toW = (v) => (v === 'normal' ? 400 : v === 'bold' ? 700 : Number(v))
      const strip = (f) => f.trim().replace(/^["']|["']$/g, '')
      const used = new Map()
      for (const el of document.querySelectorAll('body, body *')) {
        const hasText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())
        if (!hasText) continue
        const cs = getComputedStyle(el)
        if (cs.display === 'none' || cs.visibility === 'hidden') continue
        const fam = strip(cs.fontFamily.split(',')[0])
        const w = toW(cs.fontWeight)
        used.set(`${fam}|${w}|${cs.fontStyle}`, { fam, w, style: cs.fontStyle })
      }
      const webFamilies = new Set([...document.fonts].map((ff) => strip(ff.family)))
      const problems = []
      const checked = []
      for (const { fam, w, style } of used.values()) {
        const rule = spec[fam]
        if (!rule) {
          if (webFamilies.has(fam)) problems.push(`${fam} ${w}: 清單外的網頁字型`)
          continue // 系統字型（Songti TC、PingFang TC…），build 限 mac-mini
        }
        await document.fonts.load(`${style} ${w} 16px "${fam}"`).catch(() => null)
        const faces = [...document.fonts].filter((ff) => strip(ff.family) === fam && ff.status === 'loaded')
        const covers = (ff) => {
          const [lo, hi = lo] = String(ff.weight).trim().split(/\s+/).map(toW)
          return lo <= w && w <= hi
        }
        let ok
        if (rule.single) ok = faces.length > 0
        else if (rule.weights) ok = rule.weights.includes(w) && faces.some(covers)
        else if (rule.range) ok = rule.range[0] <= w && w <= rule.range[1] && faces.some(covers)
        if (!ok) problems.push(`${fam} ${w}`)
        checked.push(`${fam} ${w}`)
      }
      return { problems, checked: checked.sort() }
    }, job.font_faces || {})
    if (usedFonts.problems.length) throw new JobError('font_missing', usedFonts.problems.slice(0, 6).join(' | '))

    const qa = await page.evaluate(({ checks, selector, height }) => {
      const errs = []
      if (checks.includes('weekday')) {
        const wd = '日一二三四五六'
        const re = /(\d{4})-(\d{2})-(\d{2})（([一二三四五六日])）/g
        for (const m of document.body.innerText.matchAll(re)) {
          const d = new Date(`${m[1]}-${m[2]}-${m[3]}T00:00:00`)
          if (wd[d.getDay()] !== m[4]) errs.push(`weekday ${m[0]}`)
        }
      }
      if (checks.includes('card_overflow')) {
        document.querySelectorAll(selector).forEach((c, i) => {
          const cr = c.getBoundingClientRect()
          c.querySelectorAll('*').forEach((el) => {
            const r = el.getBoundingClientRect()
            if (r.height > 0 && (r.bottom > cr.bottom + 1 || r.right > cr.right + 1)) errs.push(`overflow card${i + 1}`)
          })
        })
      }
      if (checks.includes('page_overflow')) {
        document.querySelectorAll(selector).forEach((node, i) => {
          if (node.scrollHeight > height + 1) errs.push(`overflow page${i + 1}`)
          const inner = node.querySelector('.inner')
          if (inner && inner.scrollHeight > inner.clientHeight + 1) errs.push(`overflow page${i + 1} inner`)
        })
      }
      return errs
    }, { checks: job.checks || [], selector: job.selector, height: job.viewport.height })
    if (qa.length) throw new JobError('qa_failed', [...new Set(qa)].slice(0, 8).join('; '))

    if (job.pdf_name && job.pdf_mode !== 'raster') {
      // 向量 PDF（截圖前先核，失敗就不出任何檔）：在列印版面上核「稿件第 i 頁正好落在第 i 張列印頁」——每個 .page 的頂端在 i×頁高、
      // 高度等於頁高，且 .page 以外沒有內容把版面撐長。總頁數之後再由 adapter 對完整 PDF 核一次。
      await page.emulateMedia({ media: 'print' })
      const mapping = await page.evaluate(({ selector, height }) => {
        const errs = []
        const nodes = [...document.querySelectorAll(selector)]
        nodes.forEach((n, i) => {
          const r = n.getBoundingClientRect()
          const top = r.top + window.scrollY
          if (Math.abs(top - i * height) > 1 || Math.abs(r.height - height) > 1) {
            errs.push(`page${i + 1} top=${Math.round(top)} h=${Math.round(r.height)}`)
          }
        })
        const docH = Math.max(document.documentElement.scrollHeight, document.body.scrollHeight)
        if (docH > nodes.length * height + 1) errs.push(`doc height ${docH} > ${nodes.length * height}`)
        return errs
      }, { selector: job.selector, height: job.viewport.height })
      if (mapping.length) throw new JobError('page_mapping_mismatch', mapping.slice(0, 4).join('; '))
      await page.emulateMedia({ media: 'screen' })
    }

    const nodes = await page.$$(job.selector)
    if (nodes.length !== job.expected_count) {
      throw new JobError('page_count_mismatch', `expected ${job.expected_count}, got ${nodes.length}`)
    }
    const pngs = []
    for (let i = 0; i < nodes.length; i += 1) {
      const name = `${job.png_prefix}${pad(i + 1, job.png_naming)}.png`
      await nodes[i].screenshot({ path: path.join(job.out_dir, name) })
      pngs.push(name)
    }
    let pdf = null
    if (job.pdf_name && job.pdf_mode === 'raster') {
      // 7/20、7/22 原 render.mjs 用 pdfkit 把逐頁 PNG 疊成 PDF（點陣）。pdfkit 不在相依裡，
      // 這裡改用同一顆 Chromium 把剛截好的 PNG 排成 PDF，輸出性質相同。
      const imgs = pngs.map((n) => `<img src="${ORIGIN}/__jcv_out__/${n}">`).join('')
      const w = job.viewport.width
      const h = job.viewport.height
      const sheet = await context.newPage()
      await sheet.setContent(
        `<!doctype html><html><head><style>@page{size:${w}px ${h}px;margin:0}html,body{margin:0;padding:0}` +
          `img{display:block;width:${w}px;height:${h}px;break-after:page}</style></head><body>${imgs}</body></html>`,
        { waitUntil: 'load' },
      )
      await sheet.pdf({
        path: path.join(job.out_dir, job.pdf_name),
        width: `${w}px`,
        height: `${h}px`,
        printBackground: true,
        margin: { top: '0', right: '0', bottom: '0', left: '0' },
      })
      await sheet.close()
      pdf = job.pdf_name
    } else if (job.pdf_name) {
      await page.pdf({
        path: path.join(job.out_dir, job.pdf_name),
        width: `${job.viewport.width}px`,
        height: `${job.viewport.height}px`,
        printBackground: true,
        margin: { top: '0', right: '0', bottom: '0', left: '0' },
      })
      pdf = job.pdf_name
    }
    // 列印時才載入的資源也要齊。
    assertNoBlocked()
    finish({ ok: true, pngs, pdf, count: nodes.length, fonts_checked: usedFonts.checked })
  } finally {
    await browser.close()
  }
}

main().catch((err) => {
  const code = err instanceof JobError ? err.code : 'render_failed'
  process.stderr.write(`render: ${code}: ${String(err && err.message).split('\n')[0].slice(0, 300)}\n`)
  finish({ ok: false, error: code })
  process.exitCode = 1
})
