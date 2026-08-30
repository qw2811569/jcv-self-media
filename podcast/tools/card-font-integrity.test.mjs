import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'

import {
  installCardFontResourceTracker,
  readCardFontIntegrity,
  validateCardFontIntegrity,
} from './lib/card-font-integrity.mjs'

const GLOOCK = '/Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/Gloock-Regular.ttf'
const PLEX = '/Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/IBMPlexMono-Regular.ttf'
const GATE = path.join(import.meta.dirname, 'check-card-qa.mjs')
const hash = (value) => crypto.createHash('sha256').update(value).digest('hex')

async function inspect(browser, htmlPath) {
  const page = await browser.newPage({ viewport: { width: 1080, height: 1080 } })
  const tracker = await installCardFontResourceTracker(page)
  try {
    await page.goto(pathToFileURL(htmlPath).href, { waitUntil: 'networkidle' })
    await page.evaluate(() => document.fonts.ready)
    return await readCardFontIntegrity(page, tracker)
  } finally {
    await page.close()
  }
}

test('font resource tracker disposer：成功或失敗 cleanup 可重複且不殘留 response listener', async (t) => {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage()
  const before = page.listenerCount('response')
  const tracker = await installCardFontResourceTracker(page)
  assert.equal(page.listenerCount('response'), before + 1)
  tracker.dispose()
  tracker.dispose()
  assert.equal(page.listenerCount('response'), before)
  await page.close()
})

test('font integrity：同 URL 換字型 bytes 與換 @font-face 宣告都必紅', {
  skip: !fs.existsSync(GLOOCK) || !fs.existsSync(PLEX),
}, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'card-font-integrity-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const fontPath = path.join(dir, 'card-font.ttf')
  const secondFontPath = path.join(dir, 'other-font.ttf')
  const htmlPath = path.join(dir, 'card.html')
  fs.copyFileSync(GLOOCK, fontPath)
  fs.copyFileSync(PLEX, secondFontPath)
  const writeHtml = (url, copy = '6223') => fs.writeFileSync(htmlPath, `<!doctype html>
<meta charset="utf-8"><style>
@font-face { font-family: AuditFont; src: url("${url}"); }
.card { width:1080px; height:1080px; font:64px AuditFont; }
</style><section class="card" data-role="cover">${copy}</section>`)

  const browser = await chromium.launch()
  t.after(() => browser.close())

  writeHtml(pathToFileURL(fontPath).href)
  const baseline = await inspect(browser, htmlPath)
  const expected = { ...baseline.hashes, systemFontFiles: [] }
  assert.deepEqual(validateCardFontIntegrity(baseline, expected), [])

  writeHtml(pathToFileURL(fontPath).href, '622362236223')
  const copyOnlyChange = await inspect(browser, htmlPath)
  assert.equal(copyOnlyChange.hashes.platformFonts, baseline.hashes.platformFonts)
  assert.deepEqual(validateCardFontIntegrity(copyOnlyChange, expected), [])

  fs.copyFileSync(PLEX, fontPath)
  writeHtml(pathToFileURL(fontPath).href)
  const sameUrlNewBytes = await inspect(browser, htmlPath)
  assert.match(
    validateCardFontIntegrity(sameUrlNewBytes, expected).join('\n'),
    /字型完整性不符：localFonts/u,
  )

  writeHtml(pathToFileURL(secondFontPath).href)
  const changedDeclaration = await inspect(browser, htmlPath)
  const declarationErrors = validateCardFontIntegrity(changedDeclaration, expected).join('\n')
  assert.match(declarationErrors, /字型完整性不符：declarations/u)
  assert.match(declarationErrors, /字型完整性不符：localFonts/u)
})

test('font integrity：remote font 同 URL 換 bytes 必由 remoteResources 判紅', {
  skip: !fs.existsSync(GLOOCK) || !fs.existsSync(PLEX),
}, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'card-font-remote-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const htmlPath = path.join(dir, 'card.html')
  let remoteFontBody = fs.readFileSync(GLOOCK)
  const server = http.createServer((request, response) => {
    if (request.url !== '/font.ttf') {
      response.writeHead(404).end()
      return
    }
    response.writeHead(200, {
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'no-store',
      'Content-Type': 'font/ttf',
    })
    response.end(remoteFontBody)
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  t.after(() => new Promise((resolve) => server.close(resolve)))
  const address = server.address()
  const fontUrl = `http://127.0.0.1:${address.port}/font.ttf`
  fs.writeFileSync(htmlPath, `<!doctype html>
<meta charset="utf-8"><style>
@font-face { font-family: AuditRemote; src: url("${fontUrl}"); }
.card { width:1080px; height:1080px; font:64px AuditRemote; }
</style><section class="card" data-role="cover">6223</section>`)

  const browser = await chromium.launch()
  t.after(() => browser.close())
  const baseline = await inspect(browser, htmlPath)
  const expected = { ...baseline.hashes, systemFontFiles: [] }
  assert.deepEqual(validateCardFontIntegrity(baseline, expected), [])

  remoteFontBody = fs.readFileSync(PLEX)
  const changed = await inspect(browser, htmlPath)
  assert.match(
    validateCardFontIntegrity(changed, expected).join('\n'),
    /字型完整性不符：remoteResources/u,
  )
})

test('font integrity：JS FontFace constructor／document.fonts.add 不得繞過 CSS 宣告稽核', {
  skip: !fs.existsSync(GLOOCK),
}, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'card-dynamic-font-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const htmlPath = path.join(dir, 'card.html')
  fs.writeFileSync(htmlPath, `<!doctype html>
<meta charset="utf-8"><style>
@font-face { font-family: AuditFont; src: url("${pathToFileURL(GLOOCK).href}"); }
.card { width:1080px; height:1080px; font:64px AuditFont; }
</style><section class="card" data-role="cover">6223</section>
<script>
const injected = new FontFace('Injected', 'local("Arial")')
document.fonts.add(injected)
</script>`)

  const browser = await chromium.launch()
  t.after(() => browser.close())
  const actual = await inspect(browser, htmlPath)
  assert.deepEqual(
    actual.dynamicFontFaces.map(({ operation }) => operation),
    ['new FontFace', 'document.fonts.add'],
  )
  const expected = { ...actual.hashes, systemFontFiles: [] }
  assert.match(
    validateCardFontIntegrity(actual, expected).join('\n'),
    /動態 FontFace API 不允許：new FontFace:Injected,document\.fonts\.add:Injected/u,
  )
})

test('font integrity：page-side 清 evidence、prototype constructor/add 與 child frame 都不得繞過', {
  skip: !fs.existsSync(GLOOCK),
}, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'card-font-hostile-api-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const htmlPath = path.join(dir, 'card.html')
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const common = `<!doctype html><meta charset="utf-8"><style>
@font-face { font-family: AuditFont; src: url("${pathToFileURL(GLOOCK).href}"); }
.card { width:1080px; height:1080px; font:64px AuditFont; }
</style><section class="card" data-role="cover">6223</section>`
  const attacks = [
    {
      label: 'page-side evidence clear',
      suffix: `<script>
const cleared = new FontFace('Cleared', 'local("Arial")')
document.fonts.add(cleared)
if (Array.isArray(globalThis.__cardFontIntegrityDynamicEvents)) globalThis.__cardFontIntegrityDynamicEvents.length = 0
</script>`,
      families: ['Cleared', 'Cleared'],
    },
    {
      label: 'prototype constructor/add bypass',
      suffix: `<script>
const NativeViaPrototype = FontFace.prototype.constructor
const addViaPrototype = Object.getPrototypeOf(document.fonts).add
const bypassed = new NativeViaPrototype('PrototypeBypass', 'local("Arial")')
addViaPrototype.call(document.fonts, bypassed)
</script>`,
      families: ['PrototypeBypass', 'PrototypeBypass'],
    },
    {
      label: 'same-origin child frame',
      suffix: `<iframe srcdoc='<script>const childFont = new FontFace("ChildFrame", "local(Arial)"); document.fonts.add(childFont)<\/script>'></iframe>`,
      families: ['ChildFrame', 'ChildFrame'],
    },
  ]
  for (const attack of attacks) {
    fs.writeFileSync(htmlPath, `${common}${attack.suffix}`)
    const actual = await inspect(browser, htmlPath)
    assert.deepEqual(
      actual.dynamicFontFaces.map(({ family }) => family),
      attack.families,
      attack.label,
    )
    assert.match(
      validateCardFontIntegrity(actual, { ...actual.hashes, systemFontFiles: [] }).join('\n'),
      /動態 FontFace API 不允許/u,
      attack.label,
    )
  }
})

test('font integrity：systemFontFiles 必與 actual PostScriptName、真 binary metadata、realpath exact 對帳', {
  skip: !fs.existsSync(GLOOCK) || !fs.existsSync(PLEX),
}, (t) => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'card-system-font-')))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const systemFontPath = path.join(dir, 'Gloock-Regular.ttf')
  fs.copyFileSync(GLOOCK, systemFontPath)
  const digest = '0'.repeat(64)
  const actual = {
    hashes: {
      declarations: digest,
      localFonts: digest,
      platformFonts: digest,
      remoteResources: digest,
    },
    localFonts: [],
    remoteResources: [],
    platformFonts: [
      { familyName: 'Gloock', postScriptName: 'Gloock-Regular', isCustomFont: false, glyphCount: 4 },
      { familyName: 'Custom', postScriptName: 'Custom-Regular', isCustomFont: true, glyphCount: 8 },
    ],
  }
  const expected = {
    ...actual.hashes,
    systemFontFiles: [{
      postScriptNames: ['Gloock-Regular'],
      path: systemFontPath,
      sha256: hash(fs.readFileSync(systemFontPath)),
    }],
  }
  assert.deepEqual(validateCardFontIntegrity(actual, expected), [])

  const emptyMappingErrors = validateCardFontIntegrity(actual, {
    ...expected,
    systemFontFiles: [],
  }).join('\n')
  assert.match(emptyMappingErrors, /系統字型 PostScriptName 對帳不符/u)
  assert.match(emptyMappingErrors, /actual Gloock-Regular/u)

  const wrongMappingErrors = validateCardFontIntegrity(actual, {
    ...expected,
    systemFontFiles: [{
      ...expected.systemFontFiles[0],
      postScriptNames: ['Gloock-Regular', 'Invented-Bold'],
    }],
  }).join('\n')
  assert.match(wrongMappingErrors, /系統字型 PostScriptName 對帳不符/u)
  assert.match(wrongMappingErrors, /binary 不含宣告的 PostScriptName/u)

  const fakePath = path.join(dir, 'not-a-font.bin')
  fs.writeFileSync(fakePath, 'not a font')
  const fakeBinaryErrors = validateCardFontIntegrity(actual, {
    ...actual.hashes,
    systemFontFiles: [{
      postScriptNames: ['Gloock-Regular'],
      path: fakePath,
      sha256: hash(fs.readFileSync(fakePath)),
    }],
  }).join('\n')
  assert.match(fakeBinaryErrors, /binary metadata 沒有 PostScriptName|binary／metadata 無法驗證/u)

  const symlinkPath = path.join(dir, 'font-link.ttf')
  fs.symlinkSync(systemFontPath, symlinkPath)
  const symlinkErrors = validateCardFontIntegrity(actual, {
    ...actual.hashes,
    systemFontFiles: [{
      postScriptNames: ['Gloock-Regular'],
      path: symlinkPath,
      sha256: hash(fs.readFileSync(symlinkPath)),
    }],
  }).join('\n')
  assert.match(symlinkErrors, /必須是 canonical realpath，不得使用 symlink/u)

  fs.copyFileSync(PLEX, systemFontPath)
  assert.match(
    validateCardFontIntegrity(actual, expected).join('\n'),
    /系統字型 binary 不符/u,
  )
})

test('EP50+ scoped public card 缺 font_integrity 必 fail closed', (t) => {
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'card-font-scope-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  const epDir = path.join(podcastDir, 'ep50')
  fs.mkdirSync(epDir, { recursive: true })
  fs.writeFileSync(path.join(epDir, 'card.html'), `<!doctype html>
<meta charset="utf-8"><style>
.card { width:1080px; height:1080px; overflow:hidden; background:#f4eee1; }
</style><section class="card" data-role="cover">公開卡</section>`)
  fs.writeFileSync(path.join(epDir, 'card-qa.config.json'), `${JSON.stringify({
    schema_version: 2,
    scopes: { weekly_taiwan_watch: { allowed_canvas: [[1080, 1080]] } },
    rhythm_groups: [],
    standalone_html: ['card.html'],
  }, null, 2)}\n`)
  fs.writeFileSync(path.join(epDir, 'deliverables.json'), `${JSON.stringify({
    artifacts: { weekly_taiwan_watch: { html: 'card.html' } },
  }, null, 2)}\n`)

  const result = spawnSync(process.execPath, [GATE, 'ep50', '--podcast-dir', podcastDir], {
    cwd: path.dirname(podcastDir),
    encoding: 'utf8',
    timeout: 30_000,
  })
  const output = `${result.stdout}${result.stderr}`
  assert.equal(result.status, 1, output)
  assert.match(output, /公開 card scope「weekly_taiwan_watch」必須明列 font_integrity/u)

  fs.writeFileSync(path.join(epDir, 'card-qa.config.json'), `${JSON.stringify({
    allowed_canvas: [[1080, 1080]],
    rhythm_groups: [],
    standalone_html: ['card.html'],
  }, null, 2)}\n`)
  const downgraded = spawnSync(process.execPath, [GATE, 'ep50', '--podcast-dir', podcastDir], {
    cwd: path.dirname(podcastDir),
    encoding: 'utf8',
    timeout: 30_000,
  })
  const downgradedOutput = `${downgraded.stdout}${downgraded.stderr}`
  assert.equal(downgraded.status, 1, downgradedOutput)
  assert.match(downgradedOutput, /不得降級成 legacy episode-wide config/u)

  fs.rmSync(path.join(epDir, 'deliverables.json'))
  const doubleDowngrade = spawnSync(process.execPath, [GATE, 'ep50', '--podcast-dir', podcastDir], {
    cwd: path.dirname(podcastDir),
    encoding: 'utf8',
    timeout: 30_000,
  })
  const doubleDowngradeOutput = `${doubleDowngrade.stdout}${doubleDowngrade.stderr}`
  assert.equal(doubleDowngrade.status, 1, doubleDowngradeOutput)
  assert.match(doubleDowngradeOutput, /只要有公開卡 HTML就必須使用 scopes|只要有公開卡 HTML 就必須使用 scopes/u)
})

test('EP50+ 每個 scoped public card 都禁 iframe/canvas/svg/object/embed 等 opaque surface', {
  skip: !fs.existsSync(GLOOCK),
}, async (t) => {
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'card-opaque-surface-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  const epDir = path.join(podcastDir, 'ep50')
  const htmlPath = path.join(epDir, 'card.html')
  fs.mkdirSync(epDir, { recursive: true })
  const baselineHtml = `<!doctype html><meta charset="utf-8"><style>
@font-face { font-family: AuditFont; src: url("${pathToFileURL(GLOOCK).href}"); }
.card { width:1080px; height:1080px; overflow:hidden; background:#f4eee1; font:64px AuditFont; }
</style><section class="card" data-role="cover">6223</section>`
  fs.writeFileSync(htmlPath, baselineHtml)
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const baselineFont = await inspect(browser, htmlPath)
  fs.writeFileSync(path.join(epDir, 'card-qa.config.json'), `${JSON.stringify({
    schema_version: 2,
    scopes: {
      weekly_taiwan_watch: {
        allowed_canvas: [[1080, 1080]],
        font_integrity: { ...baselineFont.hashes, systemFontFiles: [] },
      },
    },
    rhythm_groups: [],
    standalone_html: ['card.html'],
  }, null, 2)}\n`)
  fs.writeFileSync(path.join(epDir, 'deliverables.json'), `${JSON.stringify({
    artifacts: { weekly_taiwan_watch: { html: 'card.html' } },
  }, null, 2)}\n`)
  for (const surface of [
    '<iframe style="width:100px;height:100px" srcdoc="paint"></iframe>',
    '<canvas width="100" height="100"></canvas>',
    '<svg width="100" height="100"><text x="1" y="20">paint</text></svg>',
    '<object style="width:100px;height:100px" data="data:text/plain,paint"></object>',
    '<embed style="width:100px;height:100px" src="data:text/plain,paint">',
    '<img style="width:100px;height:100px" src="data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22/%3E" alt="painted text">',
  ]) {
    fs.writeFileSync(htmlPath, baselineHtml.replace('</section>', `${surface}</section>`))
    const result = spawnSync(process.execPath, [GATE, 'ep50', '--podcast-dir', podcastDir], {
      cwd: path.dirname(podcastDir),
      encoding: 'utf8',
      timeout: 30_000,
    })
    const output = `${result.stdout}${result.stderr}`
    assert.equal(result.status, 1, `${surface}\n${output}`)
    assert.match(output, /不得含不透明繪製表面/u)
  }

  const fontBase64 = fs.readFileSync(GLOOCK).toString('base64')
  for (const [label, script] of [
    [
      'data adopted font',
      `<script>
const sheet = new CSSStyleSheet()
sheet.replaceSync('@font-face{font-family:AdoptedData;src:url("data:font/ttf;base64,${fontBase64}")} .card{font-family:AdoptedData}')
document.adoptedStyleSheets = [sheet]
</script>`,
    ],
    [
      'blob adopted font',
      `<script>
const raw = atob('${fontBase64}')
const bytes = Uint8Array.from(raw, c => c.charCodeAt(0))
const blobUrl = URL.createObjectURL(new Blob([bytes], {type:'font/ttf'}))
const sheet = new CSSStyleSheet()
sheet.replaceSync('@font-face{font-family:AdoptedBlob;src:url("' + blobUrl + '")} .card{font-family:AdoptedBlob}')
document.adoptedStyleSheets = [sheet]
</script>`,
    ],
  ]) {
    fs.writeFileSync(htmlPath, `${baselineHtml}${script}`)
    const result = spawnSync(process.execPath, [GATE, 'ep50', '--podcast-dir', podcastDir], {
      cwd: path.dirname(podcastDir),
      encoding: 'utf8',
      timeout: 30_000,
    })
    const output = `${result.stdout}${result.stderr}`
    assert.equal(result.status, 1, `${label}\n${output}`)
    assert.match(output, /不得使用 adoptedStyleSheets/u)
  }

  for (const [label, mutation, expected] of [
    [
      'weekly generated text',
      baselineHtml.replace('</style>', '.card::before{content:"秘密文案";position:absolute;left:10px;top:10px}</style>'),
      /不得用 CSS generated text 承載文案/u,
    ],
    [
      'weekly out-of-role text',
      `${baselineHtml}<div style="position:absolute;left:10px;top:10px">秘密文案</div>`,
      /不得從 data-role 卡片外疊入可見 DOM 文案/u,
    ],
  ]) {
    fs.writeFileSync(htmlPath, mutation)
    const result = spawnSync(process.execPath, [GATE, 'ep50', '--podcast-dir', podcastDir], {
      cwd: path.dirname(podcastDir),
      encoding: 'utf8',
      timeout: 30_000,
    })
    const output = `${result.stdout}${result.stderr}`
    assert.equal(result.status, 1, `${label}\n${output}`)
    assert.match(output, expected)
  }

  fs.writeFileSync(htmlPath, `${baselineHtml}<script>
setTimeout(() => {
  const late = new FontFace('LateFont', 'local("Arial")')
  document.fonts.add(late)
  document.querySelector('.card').style.fontFamily = 'LateFont'
}, 60000)
</script>`)
  const lateTimer = spawnSync(process.execPath, [GATE, 'ep50', '--podcast-dir', podcastDir], {
    cwd: path.dirname(podcastDir),
    encoding: 'utf8',
    timeout: 30_000,
  })
  const lateTimerOutput = `${lateTimer.stdout}${lateTimer.stderr}`
  assert.equal(lateTimer.status, 1, lateTimerOutput)
  assert.match(lateTimerOutput, /60(?:000|s)|pending|timer|非同步|async/iu)
})
