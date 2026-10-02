#!/usr/bin/env node

import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import zlib from 'node:zlib'

const sourceTool = path.join(import.meta.dirname, 'check-card-source-alignment.mjs')
const sourceHelper = path.join(import.meta.dirname, 'lib/card-output-applicability.mjs')
const sourceRoleHelper = path.join(import.meta.dirname, 'lib/card-role-projection.mjs')
const sha = (value) => createHash('sha256').update(value).digest('hex')

// ── 真正可解碼的最小 RGBA PNG ─────────────────────────────────────────────
// 事故形狀（review 抓到）：舊 fixture 是手打的 69-byte base64，zlib stream 是壞的——
// ffmpeg 對它會 `inflate returned error -3`、exit 69，Pillow 環境不存在，於是每一條
// 「像素比對」測試全部靜默退化成 file_bytes_fallback（純比檔案 bytes），從來沒有真的
// 測過 decoded 像素路徑。這裡改成手刻最小合法 PNG（IHDR/IDAT/IEND + CRC32），
// 讓 ffmpeg／Pillow 真的能解出 RGBA，同一支像素改一個 channel 才會讓 hash 變。
function crc32(buf) {
  let table = crc32.table
  if (!table) {
    table = crc32.table = new Uint32Array(256)
    for (let n = 0; n < 256; n++) {
      let c = n
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1)
      table[n] = c >>> 0
    }
  }
  let crc = 0xFFFFFFFF
  for (const byte of buf) crc = table[(crc ^ byte) & 0xFF] ^ (crc >>> 8)
  return (crc ^ 0xFFFFFFFF) >>> 0
}
function pngChunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length, 0)
  const typeBuf = Buffer.from(type, 'ascii')
  const crcBuf = Buffer.alloc(4)
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0)
  return Buffer.concat([len, typeBuf, data, crcBuf])
}
// pixels：長度必須是 width*height 的 [r,g,b,a] 陣列，逐列填。
function makeRealPng(width, height, pixels, { level = 9 } = {}) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // color type：truecolor + alpha
  const raw = Buffer.alloc(height * (1 + width * 4))
  let offset = 0
  for (let y = 0; y < height; y++) {
    raw[offset++] = 0 // filter type：none
    for (let x = 0; x < width; x++) {
      const [r, g, b, a] = pixels[y * width + x]
      raw[offset++] = r; raw[offset++] = g; raw[offset++] = b; raw[offset++] = a
    }
  }
  const idat = zlib.deflateSync(raw, { level })
  return Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))])
}
const BASE_PIXELS = [[40, 90, 140, 255], [200, 60, 20, 255], [30, 160, 70, 255], [220, 200, 30, 255]]
const CHANGED_PIXELS = [[41, 90, 140, 255], [200, 60, 20, 255], [30, 160, 70, 255], [220, 200, 30, 255]]
const makeDefaultPng = () => makeRealPng(2, 2, BASE_PIXELS)
// 同一份像素、不同壓縮等級＋多一個 tEXt metadata chunk：檔案 bytes 不同，解碼出的
// RGBA 完全相同——用來證明 gate 比對的是「像素」不是「檔案」，不會被無害的重壓縮/加註解誤判。
const makeSamePixelDifferentEncodingPng = (comment = 'same pixels, different bytes') => {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(2, 0); ihdr.writeUInt32BE(2, 4)
  ihdr[8] = 8; ihdr[9] = 6
  const raw = Buffer.alloc(2 * (1 + 2 * 4))
  let offset = 0
  for (let y = 0; y < 2; y++) {
    raw[offset++] = 0
    for (let x = 0; x < 2; x++) {
      const [r, g, b, a] = BASE_PIXELS[y * 2 + x]
      raw[offset++] = r; raw[offset++] = g; raw[offset++] = b; raw[offset++] = a
    }
  }
  const idat = zlib.deflateSync(raw, { level: 1 })
  const text = pngChunk('tEXt', Buffer.from(`Comment\0${comment}`, 'latin1'))
  return Buffer.concat([sig, pngChunk('IHDR', ihdr), text, pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))])
}
const makeChangedPixelPng = () => makeRealPng(2, 2, CHANGED_PIXELS)

function makeFixture(t, { badAsset = false, episode = 'ep44' } = {}) {
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'card-reconcile-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  const toolsDir = path.join(podcastDir, 'tools')
  const libDir = path.join(toolsDir, 'lib')
  const epDir = path.join(podcastDir, episode)
  const cardDir = path.join(epDir, 'cards')
  fs.mkdirSync(libDir, { recursive: true })
  fs.mkdirSync(cardDir, { recursive: true })
  fs.copyFileSync(sourceTool, path.join(toolsDir, 'check-card-source-alignment.mjs'))
  fs.copyFileSync(sourceHelper, path.join(libDir, 'card-output-applicability.mjs'))
  fs.copyFileSync(sourceRoleHelper, path.join(libDir, 'card-role-projection.mjs'))

  const html = Buffer.from('<!doctype html><html><body>published fixture</body></html>\n')
  const png = makeDefaultPng()
  fs.writeFileSync(path.join(cardDir, 'card.html'), html)
  fs.writeFileSync(path.join(cardDir, 'card.png'), png)
  fs.writeFileSync(path.join(cardDir, 'card-data.json'), '{"version":1}\n')
  fs.writeFileSync(path.join(epDir, 'published-calls.json'), `${JSON.stringify({
    card_source: `${episode}/cards/card.html`,
    card_html_sha256: sha(html),
    assets: [{ file: 'card.png', sha256: badAsset ? '0'.repeat(64) : sha(png), bytes: png.length }],
  }, null, 2)}\n`)

  const tool = path.join(toolsDir, 'check-card-source-alignment.mjs')
  const run = (...args) => spawnSync(process.execPath, [tool, episode, ...args], {
    cwd: podcastDir,
    encoding: 'utf8',
    env: { ...process.env, NODE_OPTIONS: '--jitless' },
    timeout: 30_000,
  })
  const runEpisode = (episodeArg, ...args) => spawnSync(process.execPath, [tool, episodeArg, ...args], {
    cwd: podcastDir,
    encoding: 'utf8',
    env: { ...process.env, NODE_OPTIONS: '--jitless' },
    timeout: 30_000,
  })
  return { podcastDir, epDir, cardDir, run, runEpisode, html, png }
}

function installLocalFontFixture(fixture, bytes = 'font-binary-v1') {
  const fontPath = path.join(fixture.cardDir, 'fixture-font.ttf')
  fs.writeFileSync(fontPath, Buffer.from(bytes))
  writeLocalFontDeclarations(fixture, [{ family: 'Fixture', fontPath }])
  return { fontPath, htmlPath: path.join(fixture.cardDir, 'card.html') }
}

function writeLocalFontDeclarations(fixture, fonts) {
  const htmlPath = path.join(fixture.cardDir, 'card.html')
  fs.writeFileSync(htmlPath, [
    '<!doctype html><html><head><style>',
    ...fonts.map(({ family, fontPath, suffix = '' }) => (
      `@font-face{font-family:"${family}";src:url("${pathToFileURL(fontPath).href}${suffix}") format("truetype")}`
    )),
    '</style></head><body>published fixture</body></html>\n',
  ].join(''))
}

function writeStrictDeliverables(fixture, artifacts = {
  friday_carousel: { cover: 'cards/card.png' },
}) {
  fs.writeFileSync(path.join(fixture.epDir, 'deliverables.json'), `${JSON.stringify({
    schema_version: 1,
    episode: 50,
    slot: 'fri',
    artifacts,
  }, null, 2)}\n`)
}

function installRendererApprovalGates(fixture, { visualStatus = 0, processStatus = 0 } = {}) {
  const toolsDir = path.join(fixture.podcastDir, 'tools')
  fs.writeFileSync(
    path.join(toolsDir, 'check-visual-signoff.mjs'),
    `process.exit(${visualStatus})\n`,
  )
  fs.writeFileSync(
    path.join(toolsDir, 'check-card-process.mjs'),
    `process.exit(${processStatus})\n`,
  )
  fs.writeFileSync(path.join(fixture.epDir, 'visual-signoff.json'), '{"episode":"EP50","status":"PASS"}\n')
  fs.writeFileSync(path.join(fixture.epDir, 'card-process-receipt.json'), '{"episode":"EP50","status":"PASS"}\n')
}

function rendererSubjectSha(result) {
  const all = `${result.stdout}${result.stderr}`
  return all.match(/RENDERER_REBASELINE_SUBJECT_SHA256=([a-f0-9]{64})/u)?.[1] ?? null
}

function writeRendererReview(fixture, filename, { reviewer, subjectSha, decision = 'PASS' }) {
  const reviewsDir = path.join(fixture.epDir, 'reviews')
  fs.mkdirSync(reviewsDir, { recursive: true })
  const rel = `reviews/${filename}`
  fs.writeFileSync(path.join(fixture.epDir, rel), [
    'RENDERER_REBASELINE_REVIEW: v1',
    `REVIEWER: ${reviewer}`,
    `REVIEW_SUBJECT_SHA256: ${subjectSha}`,
    `DECISION: ${decision}`,
    '',
  ].join('\n'))
  return rel
}

function makeRendererDriftFixture(t, { visualStatus = 0, processStatus = 0, withFont = false } = {}) {
  const fixture = makeFixture(t, { episode: 'ep50' })
  writeStrictDeliverables(fixture)
  const renderer = path.join(fixture.cardDir, 'shot.mjs')
  fs.writeFileSync(renderer, 'export const rendererVersion = 1\n')
  const font = withFont ? installLocalFontFixture(fixture, 'font-v1') : null
  assert.equal(fixture.run('--record').status, 0)
  fs.writeFileSync(renderer, 'export const rendererVersion = 2\n')
  installRendererApprovalGates(fixture, { visualStatus, processStatus })
  const receiptPath = path.join(fixture.epDir, 'card-render-receipt.json')
  return { fixture, renderer, font, receiptPath, beforeReceipt: fs.readFileSync(receiptPath) }
}

function probeRendererReviewSubject(fixture, receiptPath, reason = 'approved renderer correction') {
  const before = fs.readFileSync(receiptPath)
  const probe = fixture.run('--record', '--renderer-rebaseline', '--reason', reason)
  const subjectSha = rendererSubjectSha(probe)
  assert.equal(probe.status, 2, `${probe.stdout}${probe.stderr}`)
  assert.ok(subjectSha, `${probe.stdout}${probe.stderr}`)
  assert.deepEqual(fs.readFileSync(receiptPath), before)
  return subjectSha
}

function commitReceiptOracle(fixture) {
  for (const args of [
    ['init', '-q'],
    ['add', `${path.basename(fixture.epDir)}/card-render-receipt.json`],
    ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'receipt oracle'],
  ]) {
    const result = spawnSync('git', args, { cwd: fixture.podcastDir, encoding: 'utf8' })
    assert.equal(result.status, 0, `${result.stdout}${result.stderr}`)
  }
}

function makeStrictFontHistoryFixture(t) {
  const fixture = makeFixture(t, { episode: 'ep50' })
  writeStrictDeliverables(fixture)
  const { fontPath } = installLocalFontFixture(fixture, 'font-v1')
  assert.equal(fixture.run('--record').status, 0)
  for (const version of [2, 3]) {
    fs.writeFileSync(fontPath, Buffer.from(`font-v${version}`))
    const result = fixture.run(
      '--record', '--font-rebaseline',
      '--reason', `approved font v${version}`, '--reviewed-by', 'Claude R10',
    )
    assert.equal(result.status, 0, `${result.stdout}${result.stderr}`)
  }
  return { fixture, fontPath, receiptPath: path.join(fixture.epDir, 'card-render-receipt.json') }
}

const reconcileArgs = [
  '--reconcile-published',
  '--url', 'https://www.instagram.com/p/fixture/',
  '--reviewed-by', 'Codex agent fixture reviewers',
  '--confirmed-by', 'host user-stated',
  '--reason', 'published artifact metadata reconciliation fixture',
]

test('published reconciliation 先 exact 驗 snapshot，再留下 no-rerender/no-provenance receipt', (t) => {
  const fixture = makeFixture(t)
  const beforeHtml = fs.readFileSync(path.join(fixture.cardDir, 'card.html'))
  const beforePng = fs.readFileSync(path.join(fixture.cardDir, 'card.png'))
  const result = fixture.run(...reconcileArgs)
  const all = `${result.stdout}${result.stderr}`

  assert.equal(result.status, 0, all)
  assert.match(all, /RECONCILED: EP44 1 張已公開卡（未 rerender）/)
  const receipt = JSON.parse(fs.readFileSync(path.join(fixture.epDir, 'card-render-receipt.json'), 'utf8'))
  assert.equal(receipt.binding_mode, 'retrospective_public_artifact_reconciliation')
  assert.equal(receipt.reconciliation.no_rerender, true)
  assert.match(receipt.reconciliation.provenance_claim, /does not claim they produced/)
  assert.deepEqual(fs.readFileSync(path.join(fixture.cardDir, 'card.html')), beforeHtml)
  assert.deepEqual(fs.readFileSync(path.join(fixture.cardDir, 'card.png')), beforePng)

  const verify = fixture.run()
  assert.equal(verify.status, 0, `${verify.stdout}${verify.stderr}`)
  assert.match(`${verify.stdout}${verify.stderr}`, /不提供 source→PNG provenance/)
})

test('reconciliation 後 source 漂移仍要紅，不能因為是追認模式就放行', (t) => {
  const fixture = makeFixture(t)
  assert.equal(fixture.run(...reconcileArgs).status, 0)
  fs.writeFileSync(path.join(fixture.cardDir, 'card-data.json'), '{"version":2}\n')

  const verify = fixture.run()
  const all = `${verify.stdout}${verify.stderr}`
  assert.equal(verify.status, 1, all)
  assert.match(all, /資料源.*追認時|資料源在出圖後變過/)
})

test('issuance snapshot 的 PNG hash 不相符時不得寫追認 receipt', (t) => {
  const fixture = makeFixture(t, { badAsset: true })
  const result = fixture.run(...reconcileArgs)
  const all = `${result.stdout}${result.stderr}`

  assert.equal(result.status, 1, all)
  assert.match(all, /RECONCILE 中止.*sha256／bytes 不一致/)
  assert.equal(fs.existsSync(path.join(fixture.epDir, 'card-render-receipt.json')), false)
})

test('追認參數缺任一欄都 fail closed', (t) => {
  const fixture = makeFixture(t)
  const result = fixture.run('--reconcile-published', '--url', 'https://example.invalid')
  assert.equal(result.status, 2, `${result.stdout}${result.stderr}`)
  assert.match(`${result.stdout}${result.stderr}`, /缺必要參數/)
})

test('追認 reviewer／confirmed-by／reason 不接受 invisible-only audit identity', (t) => {
  const invisibleValues = ['\uFE0F', '\u0301', '\u034F']
  for (const [flag, value] of [
    ['--reviewed-by', invisibleValues[0]],
    ['--confirmed-by', invisibleValues[1]],
    ['--reason', invisibleValues[2]],
  ]) {
    const fixture = makeFixture(t)
    const args = [...reconcileArgs]
    args[args.indexOf(flag) + 1] = value
    const result = fixture.run(...args)
    const all = `${result.stdout}${result.stderr}`
    assert.equal(result.status, 2, all)
    assert.match(all, /--reconcile-published 缺必要參數/)
    assert.equal(fs.existsSync(path.join(fixture.epDir, 'card-render-receipt.json')), false)
  }
})

test('正確 fixture：非空 source population record 後 verify 為綠', (t) => {
  const fixture = makeFixture(t)
  const recorded = fixture.run('--record')
  assert.equal(recorded.status, 0, `${recorded.stdout}${recorded.stderr}`)
  const verified = fixture.run()
  assert.equal(verified.status, 0, `${verified.stdout}${verified.stderr}`)
  assert.match(`${verified.stdout}${verified.stderr}`, /PASS: 卡圖綁定的資料源/)
})

test('EP50+ 首次 record 寫入 schema、空 audit、exact card role 與 shared path set', (t) => {
  const fixture = makeFixture(t, { episode: 'ep50' })
  writeStrictDeliverables(fixture)
  const recorded = fixture.run('--record')
  assert.equal(recorded.status, 0, `${recorded.stdout}${recorded.stderr}`)
  const receipt = JSON.parse(fs.readFileSync(path.join(fixture.epDir, 'card-render-receipt.json'), 'utf8'))
  assert.equal(receipt.schema_version, 2)
  assert.deepEqual(receipt.audit_history, [])
  assert.deepEqual(receipt.card_roles, { 'cards/card.png': 'friday_carousel' })
  assert.deepEqual(
    receipt.render_fingerprint.shared_dependency_paths,
    receipt.render_fingerprint.shared.map((item) => item.split(':')[0]).sort(),
  )
  const verified = fixture.run()
  assert.equal(verified.status, 0, `${verified.stdout}${verified.stderr}`)
})

test('EP49-like legacy receipt 只缺 gate-owned deliverables.json 時 verify 綠且不改 receipt', (t) => {
  const fixture = makeFixture(t, { episode: 'ep49' })
  writeStrictDeliverables(fixture)
  assert.equal(fixture.run('--record').status, 0)
  const receiptPath = path.join(fixture.epDir, 'card-render-receipt.json')
  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
  receipt.schema_version = 1
  delete receipt.source_hashes['deliverables.json']
  fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
  const before = fs.readFileSync(receiptPath)
  const verify = fixture.run()
  assert.equal(verify.status, 0, `${verify.stdout}${verify.stderr}`)
  assert.match(`${verify.stdout}${verify.stderr}`, /gate-owned 欄位缺口/)
  assert.deepEqual(fs.readFileSync(receiptPath), before)
})

for (const [label, setup, mutate] of [
  ['receipt 缺 market-pack',
    (fixture) => fs.writeFileSync(path.join(fixture.epDir, 'market-pack.json'), '{"version":1}\n'),
    (fixture, receipt) => { delete receipt.source_hashes['market-pack.json'] }],
  ['record 後真正新增其他 source',
    () => {},
    (fixture) => fs.writeFileSync(path.join(fixture.epDir, 'market-pack.json'), '{"version":1}\n')],
]) {
  test(`legacy ${label} 仍必須紅`, (t) => {
    const fixture = makeFixture(t, { episode: 'ep49' })
    writeStrictDeliverables(fixture)
    setup(fixture)
    assert.equal(fixture.run('--record').status, 0)
    const receiptPath = path.join(fixture.epDir, 'card-render-receipt.json')
    const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
    receipt.schema_version = 1
    mutate(fixture, receipt)
    if (label.includes('receipt 缺')) fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
    const before = fs.readFileSync(receiptPath)
    const verify = fixture.run()
    assert.equal(verify.status, 1, `${verify.stdout}${verify.stderr}`)
    assert.match(`${verify.stdout}${verify.stderr}`, /新增了 market-pack\.json/)
    assert.deepEqual(fs.readFileSync(receiptPath), before)
  })
}

test('schema2 receipt 缺 deliverables.json 必須紅', (t) => {
  const fixture = makeFixture(t, { episode: 'ep50' })
  writeStrictDeliverables(fixture)
  assert.equal(fixture.run('--record').status, 0)
  const receiptPath = path.join(fixture.epDir, 'card-render-receipt.json')
  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
  delete receipt.source_hashes['deliverables.json']
  fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
  const verify = fixture.run()
  assert.equal(verify.status, 1, `${verify.stdout}${verify.stderr}`)
  assert.match(`${verify.stdout}${verify.stderr}`, /新增了 deliverables\.json/)
})

test('episode 入口拒絕 path/absolute/uppercase/leading-zero/dot/symlink aliases 且不改 receipt', (t) => {
  const fixture = makeFixture(t, { episode: 'ep50' })
  writeStrictDeliverables(fixture)
  assert.equal(fixture.run('--record').status, 0)
  const receiptPath = path.join(fixture.epDir, 'card-render-receipt.json')
  const before = fs.readFileSync(receiptPath)
  const symlink = path.join(fixture.podcastDir, 'ep51')
  fs.symlinkSync(fixture.epDir, symlink)
  const aliases = ['ep49/../ep50', fixture.epDir, 'EP50', 'ep050', './ep50', 'ep50/.', 'ep51']
  for (const alias of aliases) {
    for (const args of [[], ['--record']]) {
      const result = fixture.runEpisode(alias, ...args)
      assert.equal(result.status, 2, `${alias}: ${result.stdout}${result.stderr}`)
      assert.deepEqual(fs.readFileSync(receiptPath), before)
    }
  }
})

test('mutation：同一個 @font-face file URL 的 binary bytes 被替換時 verify 必紅', (t) => {
  const fixture = makeFixture(t)
  const { fontPath } = installLocalFontFixture(fixture)

  const recorded = fixture.run('--record')
  assert.equal(recorded.status, 0, `${recorded.stdout}${recorded.stderr}`)
  const receipt = JSON.parse(fs.readFileSync(path.join(fixture.epDir, 'card-render-receipt.json'), 'utf8'))
  assert.equal(receipt.render_fingerprint.font_files.length, 1)
  assert.equal(receipt.render_fingerprint.font_files[0].url, pathToFileURL(fontPath).href)
  assert.equal(receipt.render_fingerprint.font_files[0].path, fs.realpathSync(fontPath))
  assert.equal(receipt.render_fingerprint.font_files[0].sha256, sha(Buffer.from('font-binary-v1')))

  fs.writeFileSync(fontPath, Buffer.from('font-binary-v2'))
  const verify = fixture.run()
  const all = `${verify.stdout}${verify.stderr}`
  assert.equal(verify.status, 1, all)
  assert.match(all, /@font-face file:\/\/ binary 被改過/)

  const receiptPath = path.join(fixture.epDir, 'card-render-receipt.json')
  const beforeRejectedRecord = fs.readFileSync(receiptPath)
  const rejectedRecord = fixture.run('--record')
  const rejectedAll = `${rejectedRecord.stdout}${rejectedRecord.stderr}`
  assert.equal(rejectedRecord.status, 1, rejectedAll)
  assert.match(rejectedAll, /普通 --record 不得把.*洗成新基準/)
  assert.match(rejectedAll, /--font-rebaseline --reason <原因> --reviewed-by <複核者>/)
  assert.deepEqual(fs.readFileSync(receiptPath), beforeRejectedRecord)
})

test('font rebaseline 缺 reason 或 reviewer 時 fail closed，不能寫 receipt', (t) => {
  const fixture = makeFixture(t)
  const { fontPath } = installLocalFontFixture(fixture)
  assert.equal(fixture.run('--record').status, 0)
  fs.writeFileSync(fontPath, Buffer.from('font-binary-v2'))
  const receiptPath = path.join(fixture.epDir, 'card-render-receipt.json')
  const before = fs.readFileSync(receiptPath)

  for (const args of [
    ['--record', '--font-rebaseline', '--reviewed-by', 'Claude R8'],
    ['--record', '--font-rebaseline', '--reason', 'approved glyph update'],
    ['--font-rebaseline', '--reason', 'approved glyph update', '--reviewed-by', 'Claude R8'],
    ['--record', '--font-rebaseline', '--reason', '\u200B', '--reviewed-by', '\u200B'],
  ]) {
    const result = fixture.run(...args)
    const all = `${result.stdout}${result.stderr}`
    assert.equal(result.status, 2, all)
    assert.match(all, /--font-rebaseline|缺必要參數/)
    assert.deepEqual(fs.readFileSync(receiptPath), before)
  }
})

test('顯式 font rebaseline 會留下 before／after audit，後續相同基準 record 為 idempotent', (t) => {
  const fixture = makeFixture(t)
  const { fontPath } = installLocalFontFixture(fixture)
  assert.equal(fixture.run('--record').status, 0)
  fs.writeFileSync(fontPath, Buffer.from('font-binary-v2'))

  const rebaseline = fixture.run(
    '--record',
    '--font-rebaseline',
    '--reason', 'approved glyph update',
    '--reviewed-by', 'Claude R8',
  )
  const rebaselineAll = `${rebaseline.stdout}${rebaseline.stderr}`
  assert.equal(rebaseline.status, 0, rebaselineAll)

  const receiptPath = path.join(fixture.epDir, 'card-render-receipt.json')
  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
  assert.equal(receipt.audit_history.length, 1)
  const audit = receipt.audit_history[0]
  assert.equal(audit.action, 'font_files_rebaseline')
  assert.match(audit.recorded_at, /^\d{4}-\d{2}-\d{2}/)
  assert.equal(audit.reason, 'approved glyph update')
  assert.equal(audit.reviewed_by, 'Claude R8')
  assert.equal(audit.before[0].sha256, sha(Buffer.from('font-binary-v1')))
  assert.equal(audit.after[0].sha256, sha(Buffer.from('font-binary-v2')))
  assert.deepEqual(
    audit.before.map(({ sha256: _sha, ...entry }) => entry),
    audit.after.map(({ sha256: _sha, ...entry }) => entry),
  )

  const verified = fixture.run()
  assert.equal(verified.status, 0, `${verified.stdout}${verified.stderr}`)

  const idempotent = fixture.run('--record')
  assert.equal(idempotent.status, 0, `${idempotent.stdout}${idempotent.stderr}`)
  const afterIdempotent = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
  assert.deepEqual(afterIdempotent.audit_history, receipt.audit_history)
})

test('無 font SHA 漂移時拒絕假的 --font-rebaseline，首次普通 record 不受影響', (t) => {
  const fixture = makeFixture(t)
  installLocalFontFixture(fixture)
  const first = fixture.run('--record')
  assert.equal(first.status, 0, `${first.stdout}${first.stderr}`)

  const fake = fixture.run(
    '--record',
    '--font-rebaseline',
    '--reason', 'nothing changed',
    '--reviewed-by', 'Claude R8',
  )
  const all = `${fake.stdout}${fake.stderr}`
  assert.equal(fake.status, 2, all)
  assert.match(all, /file set 沒有變更|假的 rebaseline audit/)
})

for (const [label, invisible] of [
  ['variation selector U+FE0F', '\uFE0F'],
  ['combining acute U+0301', '\u0301'],
  ['combining grapheme joiner U+034F', '\u034F'],
]) {
  test(`font rebaseline audit 不接受 ${label} 冒充可見 reason／reviewer`, (t) => {
    const fixture = makeFixture(t)
    const { fontPath } = installLocalFontFixture(fixture)
    assert.equal(fixture.run('--record').status, 0)
    fs.writeFileSync(fontPath, Buffer.from('font-binary-v2'))
    const receiptPath = path.join(fixture.epDir, 'card-render-receipt.json')
    const before = fs.readFileSync(receiptPath)

    const result = fixture.run(
      '--record',
      '--font-rebaseline',
      '--reason', invisible,
      '--reviewed-by', invisible,
    )
    const all = `${result.stdout}${result.stderr}`
    assert.equal(result.status, 2, all)
    assert.match(all, /缺必要參數/)
    assert.deepEqual(fs.readFileSync(receiptPath), before)
  })
}

for (const [label, invisible] of [
  ['zero width space U+200B', '\u200B'],
  ['variation selector U+FE0F', '\uFE0F'],
  ['combining acute U+0301', '\u0301'],
  ['combining grapheme joiner U+034F', '\u034F'],
  ['Hangul choseong filler U+115F', '\u115F'],
  ['Hangul jungseong filler U+1160', '\u1160'],
  ['Hangul filler U+3164', '\u3164'],
  ['halfwidth Hangul filler U+FFA0', '\uFFA0'],
]) {
  test(`EP50 writer/verify 共用 visible identity，拒絕 ${label}`, (t) => {
    const fixture = makeFixture(t, { episode: 'ep50' })
    writeStrictDeliverables(fixture)
    const { fontPath } = installLocalFontFixture(fixture)
    assert.equal(fixture.run('--record').status, 0)
    fs.writeFileSync(fontPath, Buffer.from('font-binary-v2'))
    const receiptPath = path.join(fixture.epDir, 'card-render-receipt.json')
    const before = fs.readFileSync(receiptPath)

    const rejected = fixture.run(
      '--record', '--font-rebaseline',
      '--reason', invisible, '--reviewed-by', invisible,
    )
    assert.equal(rejected.status, 2, `${rejected.stdout}${rejected.stderr}`)
    assert.deepEqual(fs.readFileSync(receiptPath), before)

    const accepted = fixture.run(
      '--record', '--font-rebaseline',
      '--reason', 'approved visible identity', '--reviewed-by', 'Claude R10',
    )
    assert.equal(accepted.status, 0, `${accepted.stdout}${accepted.stderr}`)
    const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
    receipt.audit_history.at(-1).reason = invisible
    receipt.audit_history.at(-1).reviewed_by = invisible
    fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
    const verify = fixture.run()
    const all = `${verify.stdout}${verify.stderr}`
    assert.equal(verify.status, 1, all)
    assert.match(all, /canonical visible Letter\/Number text/)
  })
}

for (const [label, suffix] of [['query', '?rev=2'], ['fragment', '#rev2']]) {
  test(`font URL ${label} 改寫仍是同一實體 path，普通 record 不得洗 SHA`, (t) => {
    const fixture = makeFixture(t)
    const { fontPath } = installLocalFontFixture(fixture)
    assert.equal(fixture.run('--record').status, 0)
    const receiptPath = path.join(fixture.epDir, 'card-render-receipt.json')
    const beforeRejectedRecord = fs.readFileSync(receiptPath)

    fs.writeFileSync(fontPath, Buffer.from('font-binary-v2'))
    writeLocalFontDeclarations(fixture, [{ family: 'Fixture', fontPath, suffix }])
    const rejected = fixture.run('--record')
    const rejectedAll = `${rejected.stdout}${rejected.stderr}`
    assert.equal(rejected.status, 1, rejectedAll)
    assert.match(rejectedAll, /canonical @font-face file set 已改變/)
    assert.deepEqual(fs.readFileSync(receiptPath), beforeRejectedRecord)

    const accepted = fixture.run(
      '--record',
      '--font-rebaseline',
      '--reason', `approved\u200B ${label} glyph update`,
      '--reviewed-by', 'Claude\u200B R8',
    )
    assert.equal(accepted.status, 0, `${accepted.stdout}${accepted.stderr}`)
    const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
    const audit = receipt.audit_history.at(-1)
    assert.equal(audit.reason, `approved ${label} glyph update`)
    assert.equal(audit.reviewed_by, 'Claude R8')
    assert.equal(audit.before.length, 1)
    assert.equal(audit.after.length, 1)
    assert.equal(audit.before[0].path, fs.realpathSync(fontPath))
    assert.equal(audit.after[0].path, fs.realpathSync(fontPath))
    assert.equal(audit.before[0].sha256, sha(Buffer.from('font-binary-v1')))
    assert.equal(audit.after[0].sha256, sha(Buffer.from('font-binary-v2')))
    assert.match(audit.after[0].url, new RegExp(`${suffix.replace(/[?]/gu, '\\?')}$`))
  })
}

test('同一實體 font 漂移時同步增減另一 font，仍須授權且 audit 保留完整集合', (t) => {
  const fixture = makeFixture(t)
  const primaryPath = path.join(fixture.cardDir, 'primary.ttf')
  const retiringPath = path.join(fixture.cardDir, 'retiring.ttf')
  const addedPath = path.join(fixture.cardDir, 'added.ttf')
  fs.writeFileSync(primaryPath, Buffer.from('primary-v1'))
  fs.writeFileSync(retiringPath, Buffer.from('retiring-v1'))
  writeLocalFontDeclarations(fixture, [
    { family: 'Primary', fontPath: primaryPath },
    { family: 'Retiring', fontPath: retiringPath },
  ])
  assert.equal(fixture.run('--record').status, 0)
  const receiptPath = path.join(fixture.epDir, 'card-render-receipt.json')
  const beforeRejectedRecord = fs.readFileSync(receiptPath)

  fs.writeFileSync(primaryPath, Buffer.from('primary-v2'))
  fs.writeFileSync(addedPath, Buffer.from('added-v1'))
  writeLocalFontDeclarations(fixture, [
    { family: 'Primary', fontPath: primaryPath, suffix: '?rev=2' },
    { family: 'Added', fontPath: addedPath },
  ])
  const rejected = fixture.run('--record')
  assert.equal(rejected.status, 1, `${rejected.stdout}${rejected.stderr}`)
  assert.deepEqual(fs.readFileSync(receiptPath), beforeRejectedRecord)

  const accepted = fixture.run(
    '--record',
    '--font-rebaseline',
    '--reason', 'approved primary replacement',
    '--reviewed-by', 'Claude R8',
  )
  assert.equal(accepted.status, 0, `${accepted.stdout}${accepted.stderr}`)
  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
  const audit = receipt.audit_history.at(-1)
  assert.equal(audit.before.length, 2)
  assert.equal(audit.after.length, 2)
  assert.deepEqual(
    audit.before.map((entry) => path.basename(entry.path)).sort(),
    ['primary.ttf', 'retiring.ttf'],
  )
  assert.deepEqual(
    audit.after.map((entry) => path.basename(entry.path)).sort(),
    ['added.ttf', 'primary.ttf'],
  )
  assert.equal(
    audit.before.find((entry) => path.basename(entry.path) === 'primary.ttf').sha256,
    sha(Buffer.from('primary-v1')),
  )
  assert.equal(
    audit.after.find((entry) => path.basename(entry.path) === 'primary.ttf').sha256,
    sha(Buffer.from('primary-v2')),
  )
})

test('完整換成全新 font path 也不得用普通 record 洗 baseline', (t) => {
  const fixture = makeFixture(t)
  const oldPath = path.join(fixture.cardDir, 'old.ttf')
  const replacementPath = path.join(fixture.cardDir, 'replacement.ttf')
  fs.writeFileSync(oldPath, Buffer.from('old-v1'))
  writeLocalFontDeclarations(fixture, [{ family: 'Old', fontPath: oldPath }])
  assert.equal(fixture.run('--record').status, 0)
  const receiptPath = path.join(fixture.epDir, 'card-render-receipt.json')
  const before = fs.readFileSync(receiptPath)

  fs.writeFileSync(replacementPath, Buffer.from('replacement-v1'))
  writeLocalFontDeclarations(fixture, [{ family: 'Replacement', fontPath: replacementPath }])
  const rejected = fixture.run('--record')
  assert.equal(rejected.status, 1, `${rejected.stdout}${rejected.stderr}`)
  assert.deepEqual(fs.readFileSync(receiptPath), before)

  const accepted = fixture.run(
    '--record', '--font-rebaseline',
    '--reason', 'approved full replacement', '--reviewed-by', 'Claude R8',
  )
  assert.equal(accepted.status, 0, `${accepted.stdout}${accepted.stderr}`)
  const audit = JSON.parse(fs.readFileSync(receiptPath, 'utf8')).audit_history.at(-1)
  assert.deepEqual(audit.before.map((entry) => path.basename(entry.path)), ['old.ttf'])
  assert.deepEqual(audit.after.map((entry) => path.basename(entry.path)), ['replacement.ttf'])
})

test('只新增一個 font 也必須 font rebaseline', (t) => {
  const fixture = makeFixture(t)
  const primaryPath = path.join(fixture.cardDir, 'primary.ttf')
  const addedPath = path.join(fixture.cardDir, 'added.ttf')
  fs.writeFileSync(primaryPath, Buffer.from('primary-v1'))
  writeLocalFontDeclarations(fixture, [{ family: 'Primary', fontPath: primaryPath }])
  assert.equal(fixture.run('--record').status, 0)
  const receiptPath = path.join(fixture.epDir, 'card-render-receipt.json')
  const before = fs.readFileSync(receiptPath)

  fs.writeFileSync(addedPath, Buffer.from('added-v1'))
  writeLocalFontDeclarations(fixture, [
    { family: 'Primary', fontPath: primaryPath },
    { family: 'Added', fontPath: addedPath },
  ])
  const rejected = fixture.run('--record')
  assert.equal(rejected.status, 1, `${rejected.stdout}${rejected.stderr}`)
  assert.deepEqual(fs.readFileSync(receiptPath), before)

  const accepted = fixture.run(
    '--record', '--font-rebaseline',
    '--reason', 'approved added font', '--reviewed-by', 'Claude R8',
  )
  assert.equal(accepted.status, 0, `${accepted.stdout}${accepted.stderr}`)
  const audit = JSON.parse(fs.readFileSync(receiptPath, 'utf8')).audit_history.at(-1)
  assert.equal(audit.before.length, 1)
  assert.equal(audit.after.length, 2)
})

test('只移除一個 font 也必須 font rebaseline', (t) => {
  const fixture = makeFixture(t)
  const primaryPath = path.join(fixture.cardDir, 'primary.ttf')
  const removedPath = path.join(fixture.cardDir, 'removed.ttf')
  fs.writeFileSync(primaryPath, Buffer.from('primary-v1'))
  fs.writeFileSync(removedPath, Buffer.from('removed-v1'))
  writeLocalFontDeclarations(fixture, [
    { family: 'Primary', fontPath: primaryPath },
    { family: 'Removed', fontPath: removedPath },
  ])
  assert.equal(fixture.run('--record').status, 0)
  const receiptPath = path.join(fixture.epDir, 'card-render-receipt.json')
  const before = fs.readFileSync(receiptPath)

  writeLocalFontDeclarations(fixture, [{ family: 'Primary', fontPath: primaryPath }])
  const rejected = fixture.run('--record')
  assert.equal(rejected.status, 1, `${rejected.stdout}${rejected.stderr}`)
  assert.deepEqual(fs.readFileSync(receiptPath), before)

  const accepted = fixture.run(
    '--record', '--font-rebaseline',
    '--reason', 'approved removed font', '--reviewed-by', 'Claude R8',
  )
  assert.equal(accepted.status, 0, `${accepted.stdout}${accepted.stderr}`)
  const audit = JSON.parse(fs.readFileSync(receiptPath, 'utf8')).audit_history.at(-1)
  assert.equal(audit.before.length, 2)
  assert.equal(audit.after.length, 1)
})

test('reconcile-published 也不能繞過 font replacement，授權後保留既有 audit history', (t) => {
  const fixture = makeFixture(t)
  const firstPath = path.join(fixture.cardDir, 'first.ttf')
  const replacementPath = path.join(fixture.cardDir, 'replacement.ttf')
  fs.writeFileSync(firstPath, Buffer.from('first-v1'))
  writeLocalFontDeclarations(fixture, [{ family: 'First', fontPath: firstPath }])
  assert.equal(fixture.run('--record').status, 0)

  fs.writeFileSync(firstPath, Buffer.from('first-v2'))
  const firstRebaseline = fixture.run(
    '--record', '--font-rebaseline',
    '--reason', 'approved first binary', '--reviewed-by', 'Claude R8',
  )
  assert.equal(firstRebaseline.status, 0, `${firstRebaseline.stdout}${firstRebaseline.stderr}`)

  fs.writeFileSync(replacementPath, Buffer.from('replacement-v1'))
  writeLocalFontDeclarations(fixture, [{ family: 'Replacement', fontPath: replacementPath }])
  const htmlBytes = fs.readFileSync(path.join(fixture.cardDir, 'card.html'))
  const snapshotPath = path.join(fixture.epDir, 'published-calls.json')
  const snapshot = JSON.parse(fs.readFileSync(snapshotPath, 'utf8'))
  snapshot.card_html_sha256 = sha(htmlBytes)
  fs.writeFileSync(snapshotPath, `${JSON.stringify(snapshot, null, 2)}\n`)

  const receiptPath = path.join(fixture.epDir, 'card-render-receipt.json')
  const beforeRejected = fs.readFileSync(receiptPath)
  const rejected = fixture.run(...reconcileArgs)
  const rejectedAll = `${rejected.stdout}${rejected.stderr}`
  assert.equal(rejected.status, 1, rejectedAll)
  assert.match(rejectedAll, /RECONCILE 中止.*canonical @font-face file set 已改變/)
  assert.deepEqual(fs.readFileSync(receiptPath), beforeRejected)

  const invisibleConfirmed = [...reconcileArgs]
  invisibleConfirmed[invisibleConfirmed.indexOf('--confirmed-by') + 1] = '\uFE0F'
  invisibleConfirmed.push('--font-rebaseline')
  const invalidAudit = fixture.run(...invisibleConfirmed)
  assert.equal(invalidAudit.status, 2, `${invalidAudit.stdout}${invalidAudit.stderr}`)
  assert.deepEqual(fs.readFileSync(receiptPath), beforeRejected)

  const accepted = fixture.run(...reconcileArgs, '--font-rebaseline')
  assert.equal(accepted.status, 0, `${accepted.stdout}${accepted.stderr}`)
  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
  assert.equal(receipt.binding_mode, 'retrospective_public_artifact_reconciliation')
  assert.equal(receipt.audit_history.length, 2)
  assert.equal(receipt.audit_history[0].reason, 'approved first binary')
  const latestAudit = receipt.audit_history[1]
  assert.equal(latestAudit.action, 'font_files_rebaseline')
  assert.deepEqual(latestAudit.before.map((entry) => path.basename(entry.path)), ['first.ttf'])
  assert.deepEqual(latestAudit.after.map((entry) => path.basename(entry.path)), ['replacement.ttf'])
  assert.equal(latestAudit.reason, 'published artifact metadata reconciliation fixture')
  assert.equal(latestAudit.reviewed_by, 'Codex agent fixture reviewers')
})

test('recorded shared renderer 項目從 current expected set 消失時必紅', (t) => {
  const fixture = makeFixture(t)
  fs.writeFileSync(path.join(fixture.epDir, 'deliverables.json'), `${JSON.stringify({
    artifacts: {
      weekly_taiwan_watch: { cards: { cover: 'cards/card.png' } },
    },
  }, null, 2)}\n`)
  assert.equal(fixture.run('--record').status, 0)

  const fixtureTool = path.join(fixture.podcastDir, 'tools', 'check-card-source-alignment.mjs')
  const beforeTool = fs.readFileSync(fixtureTool, 'utf8')
  const removedLine = "  'tools/lib/weekly-taiwan-watch-render.mjs',\n"
  assert.match(beforeTool, /tools\/lib\/weekly-taiwan-watch-render\.mjs/)
  fs.writeFileSync(fixtureTool, beforeTool.replace(removedLine, ''))

  const verify = fixture.run()
  const all = `${verify.stdout}${verify.stderr}`
  assert.equal(verify.status, 1, all)
  assert.match(all, /renderer 指紋變了/)
})

test('deliverables cards 路徑改變必視為 source drift', (t) => {
  const fixture = makeFixture(t)
  const deliverablesPath = path.join(fixture.epDir, 'deliverables.json')
  fs.writeFileSync(deliverablesPath, `${JSON.stringify({
    artifacts: {
      weekly_taiwan_watch: { cards: { cover: 'cards/card.png' } },
    },
  }, null, 2)}\n`)
  assert.equal(fixture.run('--record').status, 0)

  fs.writeFileSync(deliverablesPath, `${JSON.stringify({
    artifacts: {
      weekly_taiwan_watch: { cards: { cover: 'cards/renamed.png' } },
    },
  }, null, 2)}\n`)
  const verify = fixture.run()
  const all = `${verify.stdout}${verify.stderr}`
  assert.equal(verify.status, 1, all)
  assert.match(all, /deliverables\.json/)
  assert.match(all, /資料源在出圖後變過/)
})

for (const [label, artifacts, expected] of [
  ['unmapped', { friday_carousel: { source_html: 'cards/card.html' } }, /恰好對應一個 deliverables role，實際 0 個/],
  ['duplicate', {
    friday_carousel: { cover: 'cards/card.png' },
    weekly_taiwan_watch: { cover: 'cards/card.png' },
  }, /恰好對應一個 deliverables role，實際 2 個/],
  ['role remap', { weekly_taiwan_watch: { cover: 'cards/card.png' } }, /card→role exact mapping 不一致/],
]) {
  test(`EP50 card role ${label} 必須 fail closed`, (t) => {
    const fixture = makeFixture(t, { episode: 'ep50' })
    writeStrictDeliverables(fixture)
    assert.equal(fixture.run('--record').status, 0)
    writeStrictDeliverables(fixture, artifacts)
    const verify = fixture.run()
    const all = `${verify.stdout}${verify.stderr}`
    assert.equal(verify.status, 1, all)
    assert.match(all, expected)
    const rerecord = fixture.run('--record')
    assert.equal(rerecord.status, 1, `${rerecord.stdout}${rerecord.stderr}`)
    assert.match(`${rerecord.stdout}${rerecord.stderr}`, /prior control-plane drift|不得用 writer 洗掉 role remap|恰好對應一個|card→role exact mapping/)
  })
}

test('EP50 current 新增 shared dependency path 也必須紅', (t) => {
  const fixture = makeFixture(t, { episode: 'ep50' })
  writeStrictDeliverables(fixture)
  assert.equal(fixture.run('--record').status, 0)
  const fixtureTool = path.join(fixture.podcastDir, 'tools', 'check-card-source-alignment.mjs')
  const beforeTool = fs.readFileSync(fixtureTool, 'utf8')
  const anchor = 'const COMMON_RENDER_FILES = Object.freeze([\n'
  assert.ok(beforeTool.includes(anchor))
  fs.writeFileSync(fixtureTool, beforeTool.replace(anchor, `${anchor}  'tools/new-shared-renderer.mjs',\n`))
  const verify = fixture.run()
  const all = `${verify.stdout}${verify.stderr}`
  assert.equal(verify.status, 1, all)
  assert.match(all, /shared_dependency_paths.*exact shared dependency path set/)
  const receiptPath = path.join(fixture.epDir, 'card-render-receipt.json')
  const beforeReceipt = fs.readFileSync(receiptPath)
  const rerecord = fixture.run('--record')
  assert.equal(rerecord.status, 1, `${rerecord.stdout}${rerecord.stderr}`)
  assert.deepEqual(fs.readFileSync(receiptPath), beforeReceipt)
})

for (const [label, mutate, expected] of [
  ['刪除 hash entry', (receipt) => { receipt.render_fingerprint.shared.shift() }, /衍生 paths|expected\/current map/],
  ['duplicate path', (receipt) => { receipt.render_fingerprint.shared.push(receipt.render_fingerprint.shared[0]) }, /不得缺漏或重複/],
]) {
  test(`EP50 schema2 shared ${label} 必須 verify/record fail closed`, (t) => {
    const fixture = makeFixture(t, { episode: 'ep50' })
    writeStrictDeliverables(fixture)
    assert.equal(fixture.run('--record').status, 0)
    const receiptPath = path.join(fixture.epDir, 'card-render-receipt.json')
    const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
    mutate(receipt)
    fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
    const before = fs.readFileSync(receiptPath)
    const verify = fixture.run()
    assert.equal(verify.status, 1, `${verify.stdout}${verify.stderr}`)
    assert.match(`${verify.stdout}${verify.stderr}`, expected)
    const rerecord = fixture.run('--record')
    assert.equal(rerecord.status, 1, `${rerecord.stdout}${rerecord.stderr}`)
    assert.deepEqual(fs.readFileSync(receiptPath), before)
  })
}

test('EP50 receipt card 重複列入時不得用 Map collapse 冒充一對一', (t) => {
  const fixture = makeFixture(t, { episode: 'ep50' })
  writeStrictDeliverables(fixture)
  assert.equal(fixture.run('--record').status, 0)
  const receiptPath = path.join(fixture.epDir, 'card-render-receipt.json')
  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
  receipt.cards.push({ ...receipt.cards[0] })
  fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
  const verify = fixture.run()
  const all = `${verify.stdout}${verify.stderr}`
  assert.equal(verify.status, 1, all)
  assert.match(all, /rendered card population exact 一對一且不得重複/)
})

for (const [label, mutate, expected] of [
  ['刪除', (receipt) => { receipt.audit_history.shift() }, /git HEAD→working audit_history 不是 prior history 的完整 prefix 延伸/],
  ['重排', (receipt) => { receipt.audit_history.reverse() }, /before 沒接上前一筆 after|git HEAD→working audit_history/],
  ['斷鏈', (receipt) => { receipt.audit_history[1].before = receipt.audit_history[0].before }, /before 沒接上前一筆 after/],
]) {
  test(`EP50 audit history ${label}必須紅`, (t) => {
    const { fixture, receiptPath } = makeStrictFontHistoryFixture(t)
    commitReceiptOracle(fixture)
    const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
    mutate(receipt)
    fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
    const verify = fixture.run()
    const all = `${verify.stdout}${verify.stderr}`
    assert.equal(verify.status, 1, all)
    assert.match(all, expected)
    const rerecord = fixture.run('--record')
    assert.equal(rerecord.status, 1, `${rerecord.stdout}${rerecord.stderr}`)
    assert.match(`${rerecord.stdout}${rerecord.stderr}`, /malformed prior|git HEAD→working prior/)
  })
}

test('working receipt 被 rm 時以 git HEAD 為 oracle，普通 record 不能洗 font transition', (t) => {
  const fixture = makeFixture(t, { episode: 'ep50' })
  writeStrictDeliverables(fixture)
  const { fontPath } = installLocalFontFixture(fixture, 'font-v1')
  assert.equal(fixture.run('--record').status, 0)
  commitReceiptOracle(fixture)
  const receiptPath = path.join(fixture.epDir, 'card-render-receipt.json')
  fs.writeFileSync(fontPath, Buffer.from('font-v2'))
  fs.unlinkSync(receiptPath)

  const rejected = fixture.run('--record')
  assert.equal(rejected.status, 1, `${rejected.stdout}${rejected.stderr}`)
  assert.equal(fs.existsSync(receiptPath), false)

  const accepted = fixture.run(
    '--record', '--font-rebaseline',
    '--reason', 'approved HEAD transition', '--reviewed-by', 'Claude R10',
  )
  assert.equal(accepted.status, 0, `${accepted.stdout}${accepted.stderr}`)
  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
  assert.equal(receipt.audit_history.length, 1)
  assert.equal(receipt.audit_history[0].before[0].sha256, sha(Buffer.from('font-v1')))
  assert.equal(receipt.audit_history[0].after[0].sha256, sha(Buffer.from('font-v2')))
  const verify = fixture.run()
  assert.equal(verify.status, 0, `${verify.stdout}${verify.stderr}`)
})

test('legacy HEAD/working 無 font_files 時合法 rebaseline 明列 before=[] 且可 verify', (t) => {
  const fixture = makeFixture(t, { episode: 'ep50' })
  writeStrictDeliverables(fixture)
  assert.equal(fixture.run('--record').status, 0)
  const receiptPath = path.join(fixture.epDir, 'card-render-receipt.json')
  const legacy = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
  legacy.schema_version = 1
  delete legacy.audit_history
  delete legacy.card_roles
  delete legacy.render_fingerprint.font_files
  delete legacy.render_fingerprint.shared_dependency_paths
  fs.writeFileSync(receiptPath, `${JSON.stringify(legacy, null, 2)}\n`)
  commitReceiptOracle(fixture)

  installLocalFontFixture(fixture, 'font-v1')
  const recorded = fixture.run(
    '--record', '--font-rebaseline',
    '--reason', 'approved legacy bootstrap', '--reviewed-by', 'Claude R10',
  )
  assert.equal(recorded.status, 0, `${recorded.stdout}${recorded.stderr}`)
  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
  assert.equal(receipt.schema_version, 2)
  assert.deepEqual(receipt.audit_history[0].before, [])
  assert.deepEqual(receipt.audit_history[0].after, receipt.render_fingerprint.font_files)
  const verify = fixture.run()
  assert.equal(verify.status, 0, `${verify.stdout}${verify.stderr}`)
})

test('--recover-legacy-font-bootstrap 永遠拒絕且 receipt bytes 不變', (t) => {
  const fixture = makeFixture(t, { episode: 'ep50' })
  writeStrictDeliverables(fixture)
  assert.equal(fixture.run('--record').status, 0)
  const receiptPath = path.join(fixture.epDir, 'card-render-receipt.json')
  const legacy = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
  legacy.schema_version = 1
  delete legacy.audit_history
  delete legacy.card_roles
  delete legacy.render_fingerprint.font_files
  delete legacy.render_fingerprint.shared_dependency_paths
  fs.writeFileSync(receiptPath, `${JSON.stringify(legacy, null, 2)}\n`)
  commitReceiptOracle(fixture)
  installLocalFontFixture(fixture, 'font-v1')
  assert.equal(fixture.run(
    '--record', '--font-rebaseline',
    '--reason', 'approved legacy bootstrap', '--reviewed-by', 'Claude R10',
  ).status, 0)

  const before = fs.readFileSync(receiptPath)
  const rejected = fixture.run(
    '--record', '--font-rebaseline', '--recover-legacy-font-bootstrap',
    '--reason', 'obsolete escape must fail', '--reviewed-by', 'Codex R11',
  )
  assert.equal(rejected.status, 2, `${rejected.stdout}${rejected.stderr}`)
  assert.match(`${rejected.stdout}${rejected.stderr}`, /已永久停用/)
  assert.deepEqual(fs.readFileSync(receiptPath), before)
})

test('retrospective receipt 不得被 plain --record 降級', (t) => {
  const fixture = makeFixture(t, { episode: 'ep50' })
  writeStrictDeliverables(fixture)
  const reconciled = fixture.run(...reconcileArgs)
  assert.equal(reconciled.status, 0, `${reconciled.stdout}${reconciled.stderr}`)
  const verified = fixture.run()
  assert.equal(verified.status, 0, `${verified.stdout}${verified.stderr}`)
  const receiptPath = path.join(fixture.epDir, 'card-render-receipt.json')
  const before = fs.readFileSync(receiptPath)
  const record = fixture.run('--record')
  const all = `${record.stdout}${record.stderr}`
  assert.equal(record.status, 1, all)
  assert.match(all, /retrospective reconciliation/)
  assert.deepEqual(fs.readFileSync(receiptPath), before)
})

test('git HEAD 與 working 都是 retrospective 時 verify 必須綠，不得誤報 provenance downgrade', (t) => {
  const fixture = makeFixture(t, { episode: 'ep50' })
  writeStrictDeliverables(fixture)
  const reconciled = fixture.run(...reconcileArgs)
  assert.equal(reconciled.status, 0, `${reconciled.stdout}${reconciled.stderr}`)
  const receiptPath = path.join(fixture.epDir, 'card-render-receipt.json')
  commitReceiptOracle(fixture)

  const shown = spawnSync('git', ['show', 'HEAD:ep50/card-render-receipt.json'], {
    cwd: fixture.podcastDir,
    encoding: 'utf8',
  })
  assert.equal(shown.status, 0, `${shown.stdout}${shown.stderr}`)
  assert.equal(JSON.parse(shown.stdout).binding_mode, 'retrospective_public_artifact_reconciliation')
  assert.equal(
    JSON.parse(fs.readFileSync(receiptPath, 'utf8')).binding_mode,
    'retrospective_public_artifact_reconciliation',
  )

  const before = fs.readFileSync(receiptPath)
  const verify = fixture.run()
  const all = `${verify.stdout}${verify.stderr}`
  assert.equal(verify.status, 0, all)
  assert.doesNotMatch(all, /provenance downgrade/)
  assert.deepEqual(fs.readFileSync(receiptPath), before)
})

test('git HEAD retrospective 即使 working 換回普通 receipt，plain record 仍拒絕', (t) => {
  const fixture = makeFixture(t, { episode: 'ep50' })
  writeStrictDeliverables(fixture)
  assert.equal(fixture.run('--record').status, 0)
  const receiptPath = path.join(fixture.epDir, 'card-render-receipt.json')
  const ordinary = fs.readFileSync(receiptPath)
  assert.equal(fixture.run(...reconcileArgs).status, 0)
  commitReceiptOracle(fixture)
  fs.writeFileSync(receiptPath, ordinary)
  const before = fs.readFileSync(receiptPath)
  const verify = fixture.run()
  assert.equal(verify.status, 1, `${verify.stdout}${verify.stderr}`)
  assert.match(`${verify.stdout}${verify.stderr}`, /provenance downgrade/)
  assert.deepEqual(fs.readFileSync(receiptPath), before)
  const result = fixture.run('--record')
  assert.equal(result.status, 1, `${result.stdout}${result.stderr}`)
  assert.match(`${result.stdout}${result.stderr}`, /retrospective reconciliation/)
  assert.deepEqual(fs.readFileSync(receiptPath), before)
})

test('git HEAD schema2 而 working receipt 降級時 record/reconcile 都拒絕', (t) => {
  const fixture = makeFixture(t, { episode: 'ep50' })
  writeStrictDeliverables(fixture)
  assert.equal(fixture.run('--record').status, 0)
  commitReceiptOracle(fixture)
  const receiptPath = path.join(fixture.epDir, 'card-render-receipt.json')
  const downgraded = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
  downgraded.schema_version = 1
  fs.writeFileSync(receiptPath, `${JSON.stringify(downgraded, null, 2)}\n`)
  const before = fs.readFileSync(receiptPath)
  for (const args of [['--record'], reconcileArgs]) {
    const result = fixture.run(...args)
    assert.equal(result.status, 1, `${result.stdout}${result.stderr}`)
    assert.match(`${result.stdout}${result.stderr}`, /HEAD 是 schema2.*working receipt 被降級/)
    assert.deepEqual(fs.readFileSync(receiptPath), before)
  }
})

test('retrospective superseded immediate prior 必須保留 history prefix 與 font handoff', (t) => {
  const fixture = makeFixture(t, { episode: 'ep50' })
  writeStrictDeliverables(fixture)
  const firstPath = path.join(fixture.cardDir, 'first.ttf')
  const replacementPath = path.join(fixture.cardDir, 'replacement.ttf')
  fs.writeFileSync(firstPath, Buffer.from('first-v1'))
  writeLocalFontDeclarations(fixture, [{ family: 'First', fontPath: firstPath }])
  assert.equal(fixture.run('--record').status, 0)
  fs.writeFileSync(firstPath, Buffer.from('first-v2'))
  assert.equal(fixture.run(
    '--record', '--font-rebaseline',
    '--reason', 'approved first v2', '--reviewed-by', 'Claude R10',
  ).status, 0)

  fs.writeFileSync(replacementPath, Buffer.from('replacement-v1'))
  writeLocalFontDeclarations(fixture, [{ family: 'Replacement', fontPath: replacementPath }])
  const snapshotPath = path.join(fixture.epDir, 'published-calls.json')
  const snapshot = JSON.parse(fs.readFileSync(snapshotPath, 'utf8'))
  snapshot.card_html_sha256 = sha(fs.readFileSync(path.join(fixture.cardDir, 'card.html')))
  fs.writeFileSync(snapshotPath, `${JSON.stringify(snapshot, null, 2)}\n`)
  const reconciled = fixture.run(...reconcileArgs, '--font-rebaseline')
  assert.equal(reconciled.status, 0, `${reconciled.stdout}${reconciled.stderr}`)
  const receiptPath = path.join(fixture.epDir, 'card-render-receipt.json')
  assert.equal(fixture.run().status, 0)

  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
  receipt.superseded_receipts.at(-1).receipt.audit_history = []
  fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
  const verify = fixture.run()
  const all = `${verify.stdout}${verify.stderr}`
  assert.equal(verify.status, 1, all)
  assert.match(all, /superseded immediate prior→current.*audit|第一筆新增 audit\.before/)
  const rereconcile = fixture.run(...reconcileArgs)
  assert.equal(rereconcile.status, 1, `${rereconcile.stdout}${rereconcile.stderr}`)
  assert.match(`${rereconcile.stdout}${rereconcile.stderr}`, /malformed prior|superseded immediate prior→working prior/)
})

test('malformed working prior 對 record 與 reconcile 都 fail closed', (t) => {
  for (const mode of ['record', 'reconcile']) {
    const fixture = makeFixture(t, { episode: 'ep50' })
    writeStrictDeliverables(fixture)
    assert.equal(fixture.run('--record').status, 0)
    const receiptPath = path.join(fixture.epDir, 'card-render-receipt.json')
    fs.writeFileSync(receiptPath, '{broken')
    const result = mode === 'record' ? fixture.run('--record') : fixture.run(...reconcileArgs)
    const all = `${result.stdout}${result.stderr}`
    assert.equal(result.status, 1, all)
    assert.match(all, /malformed prior|無法讀取/)
    assert.equal(fs.readFileSync(receiptPath, 'utf8'), '{broken')
  }
})

for (const role of ['weekly_taiwan_watch', 'weekly_event_review']) {
  test(`${role} 的 shared renderer 內容漂移必須讓 receipt 失效`, (t) => {
    const fixture = makeFixture(t)
    fs.writeFileSync(path.join(fixture.epDir, 'deliverables.json'), `${JSON.stringify({
      artifacts: {
        [role]: {
          cards: { cover: 'cards/card.png' },
        },
      },
    }, null, 2)}\n`)
    const renderer = path.join(fixture.podcastDir, 'tools', 'lib', 'weekly-taiwan-watch-render.mjs')
    fs.writeFileSync(renderer, 'export const rendererVersion = 1\n')
    assert.equal(fixture.run('--record').status, 0)

    fs.writeFileSync(renderer, 'export const rendererVersion = 2\n')
    const verify = fixture.run()
    const all = `${verify.stdout}${verify.stderr}`
    assert.equal(verify.status, 1, all)
    assert.match(all, /renderer 指紋變了/)
  })
}

test('EP50 普通 record 不得洗掉 episode-local renderer 漂移', (t) => {
  const fixture = makeFixture(t, { episode: 'ep50' })
  writeStrictDeliverables(fixture)
  const renderer = path.join(fixture.cardDir, 'shot.mjs')
  fs.writeFileSync(renderer, 'export const rendererVersion = 1\n')
  assert.equal(fixture.run('--record').status, 0)
  const receiptPath = path.join(fixture.epDir, 'card-render-receipt.json')
  const beforeReceipt = fs.readFileSync(receiptPath)

  fs.writeFileSync(renderer, 'export const rendererVersion = 2\n')
  const rerecord = fixture.run('--record')
  const all = `${rerecord.stdout}${rerecord.stderr}`
  assert.equal(rerecord.status, 1, all)
  assert.match(all, /episode_local|renderer.*drift|renderer.*漂移/i)
  assert.deepEqual(fs.readFileSync(receiptPath), beforeReceipt)
})

test('EP50 顯式 renderer rebaseline 以兩份 review 與 current gates append audit 後 verify 通過', (t) => {
  const fixture = makeFixture(t, { episode: 'ep50' })
  writeStrictDeliverables(fixture)
  const renderer = path.join(fixture.cardDir, 'shot.mjs')
  fs.writeFileSync(renderer, 'export const rendererVersion = 1\n')
  assert.equal(fixture.run('--record').status, 0)
  fs.writeFileSync(renderer, 'export const rendererVersion = 2\n')
  installRendererApprovalGates(fixture)

  const probe = fixture.run(
    '--record', '--renderer-rebaseline', '--reason', 'approved renderer correction',
  )
  const subjectSha = rendererSubjectSha(probe)
  assert.equal(probe.status, 2, `${probe.stdout}${probe.stderr}`)
  assert.ok(subjectSha, `${probe.stdout}${probe.stderr}`)
  const codexReview = writeRendererReview(fixture, 'codex-renderer.md', {
    reviewer: 'Codex', subjectSha,
  })
  const claudeReview = writeRendererReview(fixture, 'claude-renderer.md', {
    reviewer: 'Claude CLI', subjectSha,
  })

  const accepted = fixture.run(
    '--record', '--renderer-rebaseline', '--reason', 'approved renderer correction',
    '--review-evidence', codexReview, '--review-evidence', claudeReview,
  )
  assert.equal(accepted.status, 0, `${accepted.stdout}${accepted.stderr}`)
  assert.equal(rendererSubjectSha(accepted), subjectSha)
  const receipt = JSON.parse(fs.readFileSync(path.join(fixture.epDir, 'card-render-receipt.json'), 'utf8'))
  assert.equal(receipt.audit_history.length, 1)
  const audit = receipt.audit_history[0]
  assert.equal(audit.action, 'renderer_fingerprint_rebaseline')
  assert.equal(audit.reason, 'approved renderer correction')
  assert.equal(audit.subject_sha256, subjectSha)
  assert.notDeepEqual(audit.subject.before, audit.subject.after)
  assert.deepEqual(audit.subject.affected_roles, ['friday_carousel'])
  assert.deepEqual(audit.review_evidence.map((entry) => entry.family).sort(), [
    'anthropic/claude',
    'openai/codex',
  ])

  const verify = fixture.run()
  assert.equal(verify.status, 0, `${verify.stdout}${verify.stderr}`)
})

test('EP50 合法 renderer audit 的 subject 或 subject_sha256 被手改後 verify 必紅', (t) => {
  const { fixture, receiptPath } = makeRendererDriftFixture(t)
  const reason = 'approved renderer correction'
  const subjectSha = probeRendererReviewSubject(fixture, receiptPath, reason)
  const codexReview = writeRendererReview(fixture, 'codex-audit-tamper.md', {
    reviewer: 'Codex', subjectSha,
  })
  const claudeReview = writeRendererReview(fixture, 'claude-audit-tamper.md', {
    reviewer: 'Claude CLI', subjectSha,
  })
  const accepted = fixture.run(
    '--record', '--renderer-rebaseline', '--reason', reason,
    '--review-evidence', codexReview, '--review-evidence', claudeReview,
  )
  assert.equal(accepted.status, 0, `${accepted.stdout}${accepted.stderr}`)
  const acceptedBytes = fs.readFileSync(receiptPath)

  for (const [label, mutate] of [
    ['direct subject SHA mismatch', (audit) => { audit.subject_sha256 = '0'.repeat(64) }],
    ['subject.after transition tamper', (audit) => {
      audit.subject.after.episode_local[0] = audit.subject.after.episode_local[0]
        .replace(/:[a-f0-9]{16}$/u, ':ffffffffffffffff')
    }],
  ]) {
    const receipt = JSON.parse(acceptedBytes.toString('utf8'))
    mutate(receipt.audit_history.at(-1))
    fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
    const tamperedBytes = fs.readFileSync(receiptPath)
    const verify = fixture.run()
    const all = `${verify.stdout}${verify.stderr}`
    assert.equal(verify.status, 1, `${label}: ${all}`)
    assert.match(all, /subject_sha256 沒有 exact bind subject/)
    assert.deepEqual(fs.readFileSync(receiptPath), tamperedBytes, `${label}: verify 不得改寫 receipt`)
  }
  fs.writeFileSync(receiptPath, acceptedBytes)
})

test('EP50 renderer rebaseline 不得把 shared renderer 檔案刪除洗成 absent baseline', (t) => {
  const fixture = makeFixture(t, { episode: 'ep50' })
  writeStrictDeliverables(fixture)
  const renderer = path.join(fixture.podcastDir, 'tools', 'lib', 'episode-artifacts.mjs')
  fs.writeFileSync(renderer, 'export const rendererVersion = 1\n')
  assert.equal(fixture.run('--record').status, 0)
  const receiptPath = path.join(fixture.epDir, 'card-render-receipt.json')
  const before = fs.readFileSync(receiptPath)
  fs.unlinkSync(renderer)
  installRendererApprovalGates(fixture)

  const rejected = fixture.run(
    '--record', '--renderer-rebaseline', '--reason', 'must not accept deleted renderer',
  )
  const all = `${rejected.stdout}${rejected.stderr}`
  assert.equal(rejected.status, 1, all)
  assert.match(all, /absent|renderer.*(?:新增|刪除|path)/iu)
  assert.deepEqual(fs.readFileSync(receiptPath), before)
})

test('EP50 renderer rebaseline no-op 必須拒絕且 receipt bytes 不變', (t) => {
  const fixture = makeFixture(t, { episode: 'ep50' })
  writeStrictDeliverables(fixture)
  fs.writeFileSync(path.join(fixture.cardDir, 'shot.mjs'), 'export const rendererVersion = 1\n')
  assert.equal(fixture.run('--record').status, 0)
  installRendererApprovalGates(fixture)
  const receiptPath = path.join(fixture.epDir, 'card-render-receipt.json')
  const before = fs.readFileSync(receiptPath)

  const rejected = fixture.run('--record', '--renderer-rebaseline', '--reason', 'nothing changed')
  assert.equal(rejected.status, 2, `${rejected.stdout}${rejected.stderr}`)
  assert.match(`${rejected.stdout}${rejected.stderr}`, /沒有變更|no.?op/iu)
  assert.deepEqual(fs.readFileSync(receiptPath), before)
})

test('EP50 renderer rebaseline 缺 reason 必須拒絕且 receipt bytes 不變', (t) => {
  const { fixture, receiptPath, beforeReceipt } = makeRendererDriftFixture(t)
  const rejected = fixture.run('--record', '--renderer-rebaseline')
  assert.equal(rejected.status, 2, `${rejected.stdout}${rejected.stderr}`)
  assert.match(`${rejected.stdout}${rejected.stderr}`, /缺必要參數.*--reason/)
  assert.deepEqual(fs.readFileSync(receiptPath), beforeReceipt)
})

test('EP50 renderer rebaseline 只有一份 evidence 必須拒絕且 receipt bytes 不變', (t) => {
  const { fixture, receiptPath, beforeReceipt } = makeRendererDriftFixture(t)
  const subjectSha = probeRendererReviewSubject(fixture, receiptPath)
  const codexReview = writeRendererReview(fixture, 'codex-only.md', { reviewer: 'Codex', subjectSha })
  const rejected = fixture.run(
    '--record', '--renderer-rebaseline', '--reason', 'approved renderer correction',
    '--review-evidence', codexReview,
  )
  assert.equal(rejected.status, 2, `${rejected.stdout}${rejected.stderr}`)
  assert.match(`${rejected.stdout}${rejected.stderr}`, /恰好兩份/)
  assert.deepEqual(fs.readFileSync(receiptPath), beforeReceipt)
})

for (const [label, makeEvidence, expected] of [
  ['兩份同 family', (fixture, subjectSha) => [
    writeRendererReview(fixture, 'codex-a.md', { reviewer: 'Codex', subjectSha }),
    writeRendererReview(fixture, 'codex-b.md', { reviewer: 'Codex Agent', subjectSha }),
  ], /Codex 與 Claude provider family 各一份/],
  ['同檔重複', (fixture, subjectSha) => {
    const rel = writeRendererReview(fixture, 'codex-duplicate.md', { reviewer: 'Codex', subjectSha })
    return [rel, rel]
  }, /不同檔案|provider family/],
  ['subject SHA 竄改', (fixture, subjectSha) => [
    writeRendererReview(fixture, 'codex-stale-subject.md', { reviewer: 'Codex', subjectSha: '0'.repeat(64) }),
    writeRendererReview(fixture, 'claude-current-subject.md', { reviewer: 'Claude CLI', subjectSha }),
  ], /REVIEW_SUBJECT_SHA256 沒有 exact bind/],
  ['DECISION BLOCK', (fixture, subjectSha) => [
    writeRendererReview(fixture, 'codex-block.md', { reviewer: 'Codex', subjectSha, decision: 'BLOCK' }),
    writeRendererReview(fixture, 'claude-pass.md', { reviewer: 'Claude CLI', subjectSha }),
  ], /DECISION 必須是 PASS/],
]) {
  test(`EP50 renderer rebaseline ${label} 必須拒絕且 receipt bytes 不變`, (t) => {
    const { fixture, receiptPath, beforeReceipt } = makeRendererDriftFixture(t)
    const subjectSha = probeRendererReviewSubject(fixture, receiptPath)
    const evidence = makeEvidence(fixture, subjectSha)
    const rejected = fixture.run(
      '--record', '--renderer-rebaseline', '--reason', 'approved renderer correction',
      ...evidence.flatMap((rel) => ['--review-evidence', rel]),
    )
    assert.equal(rejected.status, 1, `${rejected.stdout}${rejected.stderr}`)
    assert.match(`${rejected.stdout}${rejected.stderr}`, expected)
    assert.deepEqual(fs.readFileSync(receiptPath), beforeReceipt)
  })
}

for (const [label, gateStatuses] of [
  ['visual-signoff gate exit 1', { visualStatus: 1, processStatus: 0 }],
  ['card-process gate exit 1', { visualStatus: 0, processStatus: 1 }],
]) {
  test(`EP50 renderer rebaseline ${label} 必須拒絕且 receipt bytes 不變`, (t) => {
    const { fixture, receiptPath, beforeReceipt } = makeRendererDriftFixture(t, gateStatuses)
    const rejected = fixture.run(
      '--record', '--renderer-rebaseline', '--reason', 'approved renderer correction',
    )
    assert.equal(rejected.status, 1, `${rejected.stdout}${rejected.stderr}`)
    assert.match(`${rejected.stdout}${rejected.stderr}`, /visual-signoff\/card-process 未同時 PASS/)
    assert.deepEqual(fs.readFileSync(receiptPath), beforeReceipt)
  })
}

test('EP50 renderer rebaseline 同時新增 shared dependency path 必須拒絕且 receipt bytes 不變', (t) => {
  const { fixture, receiptPath, beforeReceipt } = makeRendererDriftFixture(t)
  const fixtureTool = path.join(fixture.podcastDir, 'tools', 'check-card-source-alignment.mjs')
  const beforeTool = fs.readFileSync(fixtureTool, 'utf8')
  const anchor = 'const COMMON_RENDER_FILES = Object.freeze([\n'
  assert.ok(beforeTool.includes(anchor))
  fs.writeFileSync(fixtureTool, beforeTool.replace(anchor, `${anchor}  'tools/new-shared-renderer.mjs',\n`))

  const rejected = fixture.run(
    '--record', '--renderer-rebaseline', '--reason', 'must not accept dependency addition',
  )
  assert.equal(rejected.status, 1, `${rejected.stdout}${rejected.stderr}`)
  assert.match(`${rejected.stdout}${rejected.stderr}`, /shared_dependency_paths|map size、key/)
  assert.deepEqual(fs.readFileSync(receiptPath), beforeReceipt)
})

test('EP50 renderer rebaseline 不得豁免 role remap', (t) => {
  const { fixture, receiptPath, beforeReceipt } = makeRendererDriftFixture(t)
  writeStrictDeliverables(fixture, { weekly_taiwan_watch: { cover: 'cards/card.png' } })
  const rejected = fixture.run(
    '--record', '--renderer-rebaseline', '--reason', 'must not accept role remap',
  )
  assert.equal(rejected.status, 1, `${rejected.stdout}${rejected.stderr}`)
  assert.match(`${rejected.stdout}${rejected.stderr}`, /card→role exact mapping|role remap/)
  assert.deepEqual(fs.readFileSync(receiptPath), beforeReceipt)
})

test('EP50 renderer review subject 後發生 unrelated source drift 必須拒絕且 receipt bytes 不變', (t) => {
  const { fixture, receiptPath, beforeReceipt } = makeRendererDriftFixture(t)
  const subjectSha = probeRendererReviewSubject(fixture, receiptPath)
  const codexReview = writeRendererReview(fixture, 'codex-before-source-drift.md', { reviewer: 'Codex', subjectSha })
  const claudeReview = writeRendererReview(fixture, 'claude-before-source-drift.md', { reviewer: 'Claude CLI', subjectSha })
  fs.writeFileSync(path.join(fixture.cardDir, 'card-data.json'), '{"version":2}\n')

  const rejected = fixture.run(
    '--record', '--renderer-rebaseline', '--reason', 'approved renderer correction',
    '--review-evidence', codexReview, '--review-evidence', claudeReview,
  )
  assert.equal(rejected.status, 1, `${rejected.stdout}${rejected.stderr}`)
  assert.match(`${rejected.stdout}${rejected.stderr}`, /REVIEW_SUBJECT_SHA256 沒有 exact bind/)
  assert.deepEqual(fs.readFileSync(receiptPath), beforeReceipt)
})

test('EP50 renderer rebaseline 不得豁免 font drift', (t) => {
  const { fixture, font, receiptPath, beforeReceipt } = makeRendererDriftFixture(t, { withFont: true })
  fs.writeFileSync(font.fontPath, Buffer.from('font-v2'))
  const rejected = fixture.run(
    '--record', '--renderer-rebaseline', '--reason', 'must not accept font drift',
  )
  assert.equal(rejected.status, 1, `${rejected.stdout}${rejected.stderr}`)
  assert.match(`${rejected.stdout}${rejected.stderr}`, /font-rebaseline|font set 已改變/)
  assert.deepEqual(fs.readFileSync(receiptPath), beforeReceipt)
})

test('mutation：非空 cards + current/receipt source population 都是 0 時必紅', (t) => {
  const fixture = makeFixture(t)
  assert.equal(fixture.run('--record').status, 0)
  const receiptPath = path.join(fixture.epDir, 'card-render-receipt.json')
  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
  receipt.source_hashes = {}
  fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
  fs.unlinkSync(path.join(fixture.cardDir, 'card-data.json'))
  fs.unlinkSync(path.join(fixture.epDir, 'published-calls.json'))

  const result = fixture.run()
  const all = `${result.stdout}${result.stderr}`
  assert.equal(result.status, 1, all)
  assert.match(all, /可辨識資料源是 0|source_hashes 是空/)
})

test('mutation：HTML/receipt 仍在但 rendered cards 全刪，不得退回 N/A', (t) => {
  const fixture = makeFixture(t)
  assert.equal(fixture.run('--record').status, 0)
  fs.unlinkSync(path.join(fixture.cardDir, 'card.png'))

  const result = fixture.run()
  const all = `${result.stdout}${result.stderr}`
  assert.equal(result.status, 1, all)
  assert.match(all, /rendered card population 是 0|應存在的卡圖已缺失/)
  assert.doesNotMatch(all, /沒有卡圖 — 資料綁定不適用/)
})

// ── append-only scope 擴充（--scope-extend）─────────────────────────────
// 事故形狀：EP52 一集三組卡，第一組四張已有合法 schema2 receipt，另兩組後產出。
// 普通 --record 會把「prior 只記四張」判成 prior drift，於是唯一走得通的都是造假。

function writeScopeCards(dir, names, png) {
  for (const name of names) fs.writeFileSync(path.join(dir, `${name}.png`), png)
}

function addScopeDir(fixture, dir, { names, localRenderer = false, fonts = null } = {}) {
  const scopeDir = path.join(fixture.epDir, dir)
  fs.mkdirSync(scopeDir, { recursive: true })
  fs.writeFileSync(path.join(scopeDir, 'card-data.json'), `{"scope":"${dir}"}\n`)
  const htmlBody = fonts
    ? `<head><style>${fonts.map(({ family, fontPath }) => (
        `@font-face{font-family:"${family}";src:url("${pathToFileURL(fontPath).href}") format("truetype")}`
      )).join('')}</style></head><body>${dir}</body>`
    : `<body>${dir}</body>`
  fs.writeFileSync(path.join(scopeDir, `${dir}.html`), `<!doctype html><html>${htmlBody}</html>\n`)
  writeScopeCards(scopeDir, names, fixture.png)
  if (localRenderer) fs.writeFileSync(path.join(scopeDir, 'shot.mjs'), 'export const scopeRenderer = 1\n')
  return {
    scopeDir,
    descriptor: Object.fromEntries([
      ['source_html', `${dir}/${dir}.html`],
      ...names.map((name) => [name, `${dir}/${name}.png`]),
    ]),
  }
}

const FIRST_SCOPE_ROLE = {
  weekly_taiwan_watch: {
    source_html: 'cards/card.html',
    card: 'cards/card.png',
    cover: 'cards/cover.png',
    reveal: 'cards/reveal.png',
    matrix: 'cards/matrix.png',
  },
}

function makeScopeExtensionFixture(t, { gitOracle = false, localRenderer = false, dropPublishedCalls = false, episode = 'ep52' } = {}) {
  const fixture = makeFixture(t, { episode })
  writeScopeCards(fixture.cardDir, ['cover', 'reveal', 'matrix'], fixture.png)
  if (localRenderer) fs.writeFileSync(path.join(fixture.cardDir, 'shot.mjs'), 'export const rendererVersion = 1\n')
  writeStrictDeliverables(fixture, FIRST_SCOPE_ROLE)
  // 真 EP52 的 prior 從沒錄過 published-calls.json（它是 freeze 之後才產生的成品快照，
  // 不是這集第一次 --record 時就存在的東西）；預設 fixture 為了另一批測試方便才起手
  // 就塞了一份佔位檔。要重放「published-calls.json 之後才第一次落地」這個真實形狀，
  // 得先把它拿掉，不然它會被算進 prior source_hashes，跟真 EP52 的起點不一致。
  if (dropPublishedCalls) fs.unlinkSync(path.join(fixture.epDir, 'published-calls.json'))
  const first = fixture.run('--record')
  assert.equal(first.status, 0, `${first.stdout}${first.stderr}`)
  if (gitOracle) commitReceiptOracle(fixture)
  installRendererApprovalGates(fixture)
  const receiptPath = path.join(fixture.epDir, 'card-render-receipt.json')
  return { fixture, receiptPath, beforeReceipt: fs.readFileSync(receiptPath) }
}

function scopeSubjectSha(result) {
  return `${result.stdout}${result.stderr}`.match(/SCOPE_EXTENSION_SUBJECT_SHA256=([a-f0-9]{64})/u)?.[1] ?? null
}

function writeScopeReview(fixture, filename, {
  reviewer, subjectSha, decision = 'PASS', marker = 'SCOPE_EXTENSION_REVIEW',
}) {
  const reviewsDir = path.join(fixture.epDir, 'reviews')
  fs.mkdirSync(reviewsDir, { recursive: true })
  const rel = `reviews/${filename}`
  fs.writeFileSync(path.join(fixture.epDir, rel), [
    `${marker}: v1`,
    `REVIEWER: ${reviewer}`,
    `REVIEW_SUBJECT_SHA256: ${subjectSha}`,
    `DECISION: ${decision}`,
    '',
  ].join('\n'))
  return rel
}

function probeScopeSubject(fixture, receiptPath, reason = 'EP52 第二組卡合法擴充', extraArgs = []) {
  const before = fs.readFileSync(receiptPath)
  // probe 必須帶跟正式那次一模一樣的旗標，否則 font gate 會在印出 subject 之前就擋下來。
  const probe = fixture.run('--record', '--scope-extend', '--reason', reason, ...extraArgs)
  const subjectSha = scopeSubjectSha(probe)
  assert.equal(probe.status, 2, `${probe.stdout}${probe.stderr}`)
  assert.ok(subjectSha, `${probe.stdout}${probe.stderr}`)
  assert.deepEqual(fs.readFileSync(receiptPath), before)
  return subjectSha
}

// 結構層反例在印出 subject 之前就會被擋，所以不需要（也拿不到）review 證據。
function runScopeExtendDirect(fixture, { reason = 'EP52 第二組卡合法擴充', extraArgs = [] } = {}) {
  return fixture.run('--record', '--scope-extend', '--reason', reason, ...extraArgs)
}

function runScopeExtend(fixture, receiptPath, {
  reason = 'EP52 第二組卡合法擴充',
  reviewerNames = ['Codex', 'Claude CLI'],
  extraArgs = [],
  filePrefix = 'scope',
} = {}) {
  const subjectSha = probeScopeSubject(fixture, receiptPath, reason, extraArgs)
  const evidence = reviewerNames.map((reviewer, index) => writeScopeReview(
    fixture,
    `${filePrefix}-${index}-${reviewer.replace(/[^A-Za-z0-9]/gu, '')}.md`,
    { reviewer, subjectSha },
  ))
  return fixture.run(
    '--record', '--scope-extend', '--reason', reason,
    ...evidence.flatMap((rel) => ['--review-evidence', rel]),
    ...extraArgs,
  )
}

test('EP52 合法新增第二、三組卡：普通 record 被當 prior drift，--scope-extend 是唯一 append-only 出口', (t) => {
  const { fixture, receiptPath } = makeScopeExtensionFixture(t, { gitOracle: true })
  const second = addScopeDir(fixture, '大小事後來呢', { names: ['cover', 'reveal', 'matrix', 'ranking'] })
  writeStrictDeliverables(fixture, { ...FIRST_SCOPE_ROLE, weekly_event_review: second.descriptor })

  // 1. 這就是缺口：合法新增整組，普通 record 仍被判成 prior drift。
  const beforeReceipt = fs.readFileSync(receiptPath)
  const plain = fixture.run('--record')
  const plainAll = `${plain.stdout}${plain.stderr}`
  assert.equal(plain.status, 1, plainAll)
  assert.match(plainAll, /rendered card population exact 一對一|effective prior 未通過完整 schema2 validation/)
  assert.deepEqual(fs.readFileSync(receiptPath), beforeReceipt)

  // 2. 既有的兩條授權路徑都救不了：renderer rebaseline 一樣先驗 prior population。
  const rendererAttempt = fixture.run('--record', '--renderer-rebaseline', '--reason', '想拿 renderer 路徑擴組')
  assert.equal(rendererAttempt.status, 1, `${rendererAttempt.stdout}${rendererAttempt.stderr}`)
  assert.deepEqual(fs.readFileSync(receiptPath), beforeReceipt)

  // 3. --scope-extend 走得通，且 4 → 8。
  const extended = runScopeExtend(fixture, receiptPath)
  const extendedAll = `${extended.stdout}${extended.stderr}`
  assert.equal(extended.status, 0, extendedAll)
  assert.match(extendedAll, /scope 擴充：新增 role weekly_event_review，新增 4 張卡/)

  const afterSecond = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
  assert.equal(afterSecond.cards.length, 8)
  assert.equal(afterSecond.audit_history.length, 1)
  assert.equal(afterSecond.audit_history[0].action, 'scope_extension')
  assert.deepEqual(afterSecond.audit_history[0].subject.added_roles, ['weekly_event_review'])
  assert.deepEqual(afterSecond.audit_history[0].subject.before.cards.length, 4)
  assert.deepEqual(
    afterSecond.audit_history[0].review_evidence.map((item) => item.family).sort(),
    ['anthropic/claude', 'openai/codex'],
  )
  const verifySecond = fixture.run()
  assert.equal(verifySecond.status, 0, `${verifySecond.stdout}${verifySecond.stderr}`)

  // 4. 第三組帶 episode-local shot.mjs 與新的 role-owned shared dependency，8 → 12。
  const third = addScopeDir(fixture, '下週族群風向', {
    names: ['cover', 'reveal', 'matrix', 'ranking'],
    localRenderer: true,
  })
  fs.writeFileSync(path.join(fixture.podcastDir, 'tools', 'lib', 'stock-display-name.mjs'), 'export const displayStockName = (n) => n\n')
  writeStrictDeliverables(fixture, {
    ...FIRST_SCOPE_ROLE,
    weekly_event_review: second.descriptor,
    friday_carousel: third.descriptor,
  })
  const thirdRun = runScopeExtend(fixture, receiptPath, {
    reason: 'EP52 第三組卡合法擴充',
    filePrefix: 'scope3',
  })
  assert.equal(thirdRun.status, 0, `${thirdRun.stdout}${thirdRun.stderr}`)
  const afterThird = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
  assert.equal(afterThird.cards.length, 12)
  assert.equal(afterThird.audit_history.length, 2)
  assert.deepEqual(afterThird.audit_history[1].subject.added_roles, ['friday_carousel'])
  assert.ok(afterThird.render_fingerprint.shared_dependency_paths.includes('tools/lib/stock-display-name.mjs'))
  assert.ok(afterThird.render_fingerprint.episode_local.some((entry) => entry.startsWith('下週族群風向/shot.mjs:')))
  const verifyThird = fixture.run()
  assert.equal(verifyThird.status, 0, `${verifyThird.stdout}${verifyThird.stderr}`)
})

test('EP52 scope 擴充後把新增卡手填進 prior 洗掉 transition，verify 必紅', (t) => {
  const { fixture, receiptPath } = makeScopeExtensionFixture(t, { gitOracle: true })
  const second = addScopeDir(fixture, '大小事後來呢', { names: ['cover', 'reveal'] })
  writeStrictDeliverables(fixture, { ...FIRST_SCOPE_ROLE, weekly_event_review: second.descriptor })
  assert.equal(runScopeExtend(fixture, receiptPath).status, 0)

  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
  receipt.audit_history = []
  fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
  const verify = fixture.run()
  const all = `${verify.stdout}${verify.stderr}`
  assert.equal(verify.status, 1, all)
  assert.match(all, /cards／card_roles 改變但沒有 append scope_extension audit|audit_history 不是 prior history/)
})

test('EP52 scope 擴充的 subject 被手改後 verify 必紅', (t) => {
  const { fixture, receiptPath } = makeScopeExtensionFixture(t)
  const second = addScopeDir(fixture, '大小事後來呢', { names: ['cover', 'reveal'] })
  writeStrictDeliverables(fixture, { ...FIRST_SCOPE_ROLE, weekly_event_review: second.descriptor })
  assert.equal(runScopeExtend(fixture, receiptPath).status, 0)

  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
  receipt.audit_history[0].subject.added_roles = ['weekly_taiwan_watch']
  fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
  const verify = fixture.run()
  const all = `${verify.stdout}${verify.stderr}`
  assert.equal(verify.status, 1, all)
  assert.match(all, /added_roles 必須 exact 等於新增卡的 role 集合|subject_sha256 沒有 exact bind subject/)
})

for (const [label, mutate, expected] of [
  ['刪掉一張 prior 卡', (fixture) => {
    fs.unlinkSync(path.join(fixture.cardDir, 'matrix.png'))
    writeStrictDeliverables(fixture, {
      weekly_taiwan_watch: { ...FIRST_SCOPE_ROLE.weekly_taiwan_watch, matrix: undefined },
      weekly_event_review: fixture._secondDescriptor,
    })
  }, /不得刪除 prior 卡圖/],
  ['把 prior 卡換 role', (fixture) => {
    writeStrictDeliverables(fixture, {
      friday_carousel: FIRST_SCOPE_ROLE.weekly_taiwan_watch,
      weekly_event_review: fixture._secondDescriptor,
    })
  }, /不得改變既有卡的 role/],
  ['往既有 scope 塞雜圖', (fixture) => {
    fs.writeFileSync(path.join(fixture.cardDir, 'bonus.png'), fixture.png)
    writeStrictDeliverables(fixture, {
      weekly_taiwan_watch: { ...FIRST_SCOPE_ROLE.weekly_taiwan_watch, bonus: 'cards/bonus.png' },
      weekly_event_review: fixture._secondDescriptor,
    })
  }, /只接受全新系列子夾|不得往既有 role/],
  ['既有資料源漂移', (fixture) => {
    fs.writeFileSync(path.join(fixture.cardDir, 'card-data.json'), '{"version":2}\n')
  }, /不得夾帶既有資料源漂移/],
  ['既有卡 HTML 漂移', (fixture) => {
    fs.writeFileSync(path.join(fixture.cardDir, 'card.html'), '<!doctype html><html><body>tampered</body></html>\n')
  }, /不得夾帶既有卡 HTML 漂移/],
  ['既有 episode-local renderer 漂移', (fixture) => {
    fs.writeFileSync(path.join(fixture.cardDir, 'shot.mjs'), 'export const rendererVersion = 2\n')
  }, /不得夾帶既有 episode-local renderer 漂移/],
  ['新 scope 少產一張已宣告的卡', (fixture) => {
    fs.unlinkSync(path.join(fixture.epDir, '大小事後來呢', 'reveal.png'))
  }, /宣告的卡圖輸出與 current 成品不 exact 相等/],
  ['新 scope 多出未宣告的雜圖', (fixture) => {
    fs.writeFileSync(path.join(fixture.epDir, '大小事後來呢', 'stray.png'), fixture.png)
  }, /恰好對應一個 deliverables role|宣告的卡圖輸出與 current 成品不 exact 相等/],
  ['新增資料源落在既有 scope', (fixture) => {
    fs.mkdirSync(path.join(fixture.cardDir, 'extra'), { recursive: true })
    fs.writeFileSync(path.join(fixture.cardDir, 'extra', 'card-data.json'), '{"stray":1}\n')
  }, /新增資料源必須位於新 scope 子夾/],
]) {
  test(`EP52 scope 擴充拒絕：${label}`, (t) => {
    const { fixture, receiptPath } = makeScopeExtensionFixture(t, { localRenderer: true })
    const second = addScopeDir(fixture, '大小事後來呢', { names: ['cover', 'reveal'] })
    fixture._secondDescriptor = second.descriptor
    writeStrictDeliverables(fixture, { ...FIRST_SCOPE_ROLE, weekly_event_review: second.descriptor })
    const legal = fs.readFileSync(receiptPath)
    mutate(fixture)

    const rejected = runScopeExtendDirect(fixture)
    const all = `${rejected.stdout}${rejected.stderr}`
    assert.notEqual(rejected.status, 0, all)
    assert.match(all, expected)
    assert.deepEqual(fs.readFileSync(receiptPath), legal)
  })
}

// decode 必須是真的像素方法之一，不是退化的 file_bytes_fallback——不然這幾條測試
// 量到的只是「檔案 bytes 比對」，跟工具自稱的「像素比對」是兩回事（Codex F2）。
const REAL_PIXEL_METHOD = /^(?:ffmpeg_rgba_pixels|rgba_pixels)$/u

test('EP52 scope 擴充不得夾帶 prior 卡圖像素改變（真實 RGBA 改一個 pixel）', (t) => {
  const { fixture, receiptPath, beforeReceipt } = makeScopeExtensionFixture(t)
  const priorReceipt = JSON.parse(beforeReceipt.toString('utf8'))
  assert.match(priorReceipt.cards[0]?.method ?? '', REAL_PIXEL_METHOD, beforeReceipt.toString('utf8'))

  const second = addScopeDir(fixture, '大小事後來呢', { names: ['cover', 'reveal'] })
  writeStrictDeliverables(fixture, { ...FIRST_SCOPE_ROLE, weekly_event_review: second.descriptor })
  fs.writeFileSync(path.join(fixture.cardDir, 'cover.png'), makeChangedPixelPng())

  const rejected = runScopeExtendDirect(fixture)
  const all = `${rejected.stdout}${rejected.stderr}`
  assert.equal(rejected.status, 1, all)
  assert.match(all, /prior 卡圖 cards\/cover\.png 的像素已改變/)
  assert.deepEqual(fs.readFileSync(receiptPath), beforeReceipt)
})

test('EP52 scope 擴充：prior 卡圖只是重新壓縮／多一個 metadata chunk（像素相同）必須放行', (t) => {
  const { fixture, receiptPath } = makeScopeExtensionFixture(t)
  const second = addScopeDir(fixture, '大小事後來呢', { names: ['cover', 'reveal'] })
  writeStrictDeliverables(fixture, { ...FIRST_SCOPE_ROLE, weekly_event_review: second.descriptor })
  // 換壓縮等級＋多一個 tEXt chunk：檔案 bytes 換了，解碼出的 RGBA 沒換。
  fs.writeFileSync(path.join(fixture.cardDir, 'cover.png'), makeSamePixelDifferentEncodingPng())

  const extended = runScopeExtend(fixture, receiptPath)
  assert.equal(extended.status, 0, `${extended.stdout}${extended.stderr}`)
  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
  const coverCard = receipt.cards.find((card) => card.rel === 'cards/cover.png')
  assert.match(coverCard?.method ?? '', REAL_PIXEL_METHOD, JSON.stringify(receipt.cards))
  assert.equal(fixture.run().status, 0)
})

test('EP52 scope 擴充拒絕：prior 卡圖尺寸改變必紅', (t) => {
  const { fixture, receiptPath, beforeReceipt } = makeScopeExtensionFixture(t)
  const second = addScopeDir(fixture, '大小事後來呢', { names: ['cover', 'reveal'] })
  writeStrictDeliverables(fixture, { ...FIRST_SCOPE_ROLE, weekly_event_review: second.descriptor })
  const resized = makeRealPng(3, 2, [...BASE_PIXELS, [10, 20, 30, 255], [40, 50, 60, 255]])
  fs.writeFileSync(path.join(fixture.cardDir, 'cover.png'), resized)

  const rejected = runScopeExtendDirect(fixture)
  const all = `${rejected.stdout}${rejected.stderr}`
  assert.equal(rejected.status, 1, all)
  assert.match(all, /prior 卡圖 cards\/cover\.png 的尺寸已改變/)
  assert.deepEqual(fs.readFileSync(receiptPath), beforeReceipt)
})

// 拿掉 ffmpeg：PATH 最前面放必失敗的 ffmpeg／ffprobe 替身。只限縮成 /usr/bin:/bin 不夠——Linux 的 apt
// ffmpeg 就裝在 /usr/bin，hosted CI 上方法根本沒變。兩種退路各自是必跑的一條（Codex R9 I1）：
// 真解碼對真解碼（ffmpeg_rgba_pixels 對 PIL 的 rgba_pixels）不能因環境沒 PIL 就改測另一件事。
function rejectAfterDecoderChange(t, { shimPython3 }) {
  const { fixture, receiptPath, beforeReceipt } = makeScopeExtensionFixture(t)
  const priorReceipt = JSON.parse(beforeReceipt.toString('utf8'))
  assert.equal(priorReceipt.cards[0]?.method, 'ffmpeg_rgba_pixels', beforeReceipt.toString('utf8'))
  const second = addScopeDir(fixture, '大小事後來呢', { names: ['cover', 'reveal'] })
  writeStrictDeliverables(fixture, { ...FIRST_SCOPE_ROLE, weekly_event_review: second.descriptor })
  const shims = fs.mkdtempSync(path.join(os.tmpdir(), 'no-ffmpeg-'))
  t.after(() => fs.rmSync(shims, { recursive: true, force: true }))
  for (const name of ['ffmpeg', 'ffprobe', ...(shimPython3 ? ['python3'] : [])]) {
    fs.writeFileSync(path.join(shims, name), '#!/bin/sh\nexit 127\n', { mode: 0o755 })
  }
  const env = { ...process.env, PATH: `${shims}:/usr/bin:/bin`, NODE_OPTIONS: '--jitless' }
  const tool = path.join(fixture.podcastDir, 'tools', 'check-card-source-alignment.mjs')
  const rejected = spawnSync(process.execPath, [
    tool, 'ep52', '--record', '--scope-extend', '--reason', '測試解碼方式不同',
  ], { cwd: fixture.podcastDir, encoding: 'utf8', env, timeout: 30_000 })
  return { env, rejected, all: `${rejected.stdout}${rejected.stderr}`, receiptPath, beforeReceipt }
}

test('EP52 scope 擴充拒絕：prior 卡圖改用 PIL 真解碼（rgba_pixels）也不能跨方法宣稱未變', (t) => {
  const pilCheck = spawnSync('/usr/bin/python3', ['-c', 'import PIL'], { stdio: 'ignore' })
  assert.equal(pilCheck.status, 0, '這條必跑：需要 /usr/bin/python3 裝 Pillow（hosted CI 由「Install ffmpeg and Pillow」步驟提供），不得退成 fallback 版本')
  const { rejected, all, receiptPath, beforeReceipt } = rejectAfterDecoderChange(t, { shimPython3: false })
  assert.equal(rejected.status, 1, all)
  assert.ok(all.includes('prior 卡圖 cards/cover.png 的解碼方式與 receipt 不同（ffmpeg_rgba_pixels／rgba_pixels），無法證明未變'), all)
  assert.deepEqual(fs.readFileSync(receiptPath), beforeReceipt)
})

test('EP52 scope 擴充拒絕：prior 卡圖退化成檔案 bytes（file_bytes_fallback）時無法宣稱未變', (t) => {
  const { rejected, all, receiptPath, beforeReceipt } = rejectAfterDecoderChange(t, { shimPython3: true })
  assert.equal(rejected.status, 1, all)
  assert.ok(all.includes('prior 卡圖 cards/cover.png 的解碼方式與 receipt 不同（ffmpeg_rgba_pixels／file_bytes_fallback），無法證明未變'), all)
  assert.deepEqual(fs.readFileSync(receiptPath), beforeReceipt)
})

test('EP52 scope 擴充沒有新增任何卡時 fail closed 且 receipt bytes 不變', (t) => {
  const { fixture, receiptPath, beforeReceipt } = makeScopeExtensionFixture(t)
  const rejected = fixture.run('--record', '--scope-extend', '--reason', '沒有東西可擴充')
  assert.equal(rejected.status, 2, `${rejected.stdout}${rejected.stderr}`)
  assert.match(`${rejected.stdout}${rejected.stderr}`, /沒有新增任何卡圖/)
  assert.deepEqual(fs.readFileSync(receiptPath), beforeReceipt)
})

test('EP52 scope 擴充缺 reason／缺 record／只有一份 evidence 都 fail closed', (t) => {
  const { fixture, receiptPath, beforeReceipt } = makeScopeExtensionFixture(t)
  const second = addScopeDir(fixture, '大小事後來呢', { names: ['cover', 'reveal'] })
  writeStrictDeliverables(fixture, { ...FIRST_SCOPE_ROLE, weekly_event_review: second.descriptor })

  const noReason = fixture.run('--record', '--scope-extend')
  assert.equal(noReason.status, 2, `${noReason.stdout}${noReason.stderr}`)
  assert.match(`${noReason.stdout}${noReason.stderr}`, /--scope-extend 缺必要參數：--reason/)

  const noRecord = fixture.run('--scope-extend', '--reason', 'x')
  assert.equal(noRecord.status, 2, `${noRecord.stdout}${noRecord.stderr}`)
  assert.match(`${noRecord.stdout}${noRecord.stderr}`, /只能搭配 --record/)

  const subjectSha = probeScopeSubject(fixture, receiptPath)
  const single = writeScopeReview(fixture, 'codex-only.md', { reviewer: 'Codex', subjectSha })
  const oneEvidence = fixture.run(
    '--record', '--scope-extend', '--reason', 'EP52 第二組卡合法擴充',
    '--review-evidence', single,
  )
  assert.equal(oneEvidence.status, 2, `${oneEvidence.stdout}${oneEvidence.stderr}`)
  assert.match(`${oneEvidence.stdout}${oneEvidence.stderr}`, /恰好兩份/)
  assert.deepEqual(fs.readFileSync(receiptPath), beforeReceipt)
})

for (const [label, reviewerNames, marker, expected] of [
  ['兩份同 family', ['Codex', 'Codex Agent'], 'SCOPE_EXTENSION_REVIEW', /Codex 與 Claude provider family 各一份/],
  ['拿 renderer rebaseline 的收據冒充', ['Codex', 'Claude CLI'], 'RENDERER_REBASELINE_REVIEW', /SCOPE_EXTENSION_REVIEW 必須恰好一筆/],
]) {
  test(`EP52 scope 擴充 review 證據拒絕：${label}`, (t) => {
    const { fixture, receiptPath, beforeReceipt } = makeScopeExtensionFixture(t)
    const second = addScopeDir(fixture, '大小事後來呢', { names: ['cover', 'reveal'] })
    writeStrictDeliverables(fixture, { ...FIRST_SCOPE_ROLE, weekly_event_review: second.descriptor })
    const subjectSha = probeScopeSubject(fixture, receiptPath)
    const evidence = reviewerNames.map((reviewer, index) => writeScopeReview(
      fixture, `bad-${index}.md`, { reviewer, subjectSha, marker },
    ))
    const rejected = fixture.run(
      '--record', '--scope-extend', '--reason', 'EP52 第二組卡合法擴充',
      ...evidence.flatMap((rel) => ['--review-evidence', rel]),
    )
    assert.equal(rejected.status, 1, `${rejected.stdout}${rejected.stderr}`)
    assert.match(`${rejected.stdout}${rejected.stderr}`, expected)
    assert.deepEqual(fs.readFileSync(receiptPath), beforeReceipt)
  })
}

test('EP52 scope 擴充時 visual-signoff／card-process 沒 PASS 就 fail closed', (t) => {
  const { fixture, receiptPath, beforeReceipt } = makeScopeExtensionFixture(t)
  installRendererApprovalGates(fixture, { visualStatus: 1 })
  const second = addScopeDir(fixture, '大小事後來呢', { names: ['cover', 'reveal'] })
  writeStrictDeliverables(fixture, { ...FIRST_SCOPE_ROLE, weekly_event_review: second.descriptor })

  const rejected = fixture.run('--record', '--scope-extend', '--reason', 'gate 未過')
  assert.equal(rejected.status, 1, `${rejected.stdout}${rejected.stderr}`)
  assert.match(`${rejected.stdout}${rejected.stderr}`, /visual-signoff\/card-process 未同時 PASS/)
  assert.deepEqual(fs.readFileSync(receiptPath), beforeReceipt)
})

test('EP52 新 scope HTML 沿用同一支字型：仍要 --font-rebaseline，且字型 binary 同時被換必紅', (t) => {
  const fixture = makeFixture(t, { episode: 'ep52' })
  writeScopeCards(fixture.cardDir, ['cover', 'reveal', 'matrix'], fixture.png)
  const { fontPath } = installLocalFontFixture(fixture, 'font-v1')
  writeStrictDeliverables(fixture, FIRST_SCOPE_ROLE)
  assert.equal(fixture.run('--record').status, 0)
  installRendererApprovalGates(fixture)
  const receiptPath = path.join(fixture.epDir, 'card-render-receipt.json')

  const second = addScopeDir(fixture, '大小事後來呢', {
    names: ['cover', 'reveal'],
    fonts: [{ family: 'Fixture', fontPath }],
  })
  writeStrictDeliverables(fixture, { ...FIRST_SCOPE_ROLE, weekly_event_review: second.descriptor })

  // 宣告來源變多就是 font set 變了，普通 scope-extend 不得把它洗成新基準。
  const beforeReceipt = fs.readFileSync(receiptPath)
  const noFontFlag = runScopeExtendDirect(fixture)
  assert.equal(noFontFlag.status, 1, `${noFontFlag.stdout}${noFontFlag.stderr}`)
  assert.match(`${noFontFlag.stdout}${noFontFlag.stderr}`, /canonical @font-face file set 已改變/)
  assert.deepEqual(fs.readFileSync(receiptPath), beforeReceipt)

  // 同一輪偷換字型 binary：宣告來源是新 scope 的，但 sha 漂移必須擋下。
  fs.writeFileSync(fontPath, Buffer.from('font-v2'))
  const swapped = runScopeExtendDirect(fixture, {
    extraArgs: ['--font-rebaseline', '--reviewed-by', 'Claude'],
  })
  assert.equal(swapped.status, 1, `${swapped.stdout}${swapped.stderr}`)
  assert.match(`${swapped.stdout}${swapped.stderr}`, /不得夾帶既有字型 path／binary 漂移/)
  assert.deepEqual(fs.readFileSync(receiptPath), beforeReceipt)

  // 還原 binary 後，具名複核的 font rebaseline 才允許宣告來源擴充。
  fs.writeFileSync(fontPath, Buffer.from('font-v1'))
  const approved = runScopeExtend(fixture, receiptPath, {
    filePrefix: 'approved',
    extraArgs: ['--font-rebaseline', '--reviewed-by', 'Claude'],
  })
  assert.equal(approved.status, 0, `${approved.stdout}${approved.stderr}`)
  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
  assert.deepEqual(
    receipt.audit_history.map((entry) => entry.action),
    ['font_files_rebaseline', 'scope_extension'],
  )
  assert.equal(fixture.run().status, 0)
})

test('EP52 --scope-extend 與 --renderer-rebaseline 不得同時使用', (t) => {
  const { fixture, receiptPath, beforeReceipt } = makeScopeExtensionFixture(t)
  const rejected = fixture.run('--record', '--scope-extend', '--renderer-rebaseline', '--reason', 'x')
  assert.equal(rejected.status, 2, `${rejected.stdout}${rejected.stderr}`)
  assert.match(`${rejected.stdout}${rejected.stderr}`, /不得同時使用/)
  assert.deepEqual(fs.readFileSync(receiptPath), beforeReceipt)
})

test('EP52 一次擴充兩組新 scope 也合法，audit 記錄兩個 added_roles', (t) => {
  const { fixture, receiptPath } = makeScopeExtensionFixture(t)
  const second = addScopeDir(fixture, '大小事後來呢', { names: ['cover', 'reveal'] })
  const third = addScopeDir(fixture, '下週族群風向', { names: ['cover', 'reveal'], localRenderer: true })
  fs.writeFileSync(
    path.join(fixture.podcastDir, 'tools', 'lib', 'stock-display-name.mjs'),
    'export const displayStockName = (n) => n\n',
  )
  writeStrictDeliverables(fixture, {
    ...FIRST_SCOPE_ROLE,
    weekly_event_review: second.descriptor,
    friday_carousel: third.descriptor,
  })

  const extended = runScopeExtend(fixture, receiptPath, { reason: 'EP52 兩組一次擴充' })
  assert.equal(extended.status, 0, `${extended.stdout}${extended.stderr}`)
  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
  assert.equal(receipt.cards.length, 8)
  assert.deepEqual(receipt.audit_history[0].subject.added_roles, ['friday_carousel', 'weekly_event_review'])
  assert.equal(fixture.run().status, 0)
})

// ── role／scope 一對一、與 HTML 覆蓋率（code review 抓到的落地缺口）─────────────
// 事故形狀：一個新 role 的宣告卡圖被人（或 manifest 誤植）拆進兩個全新子夾，
// 或一個新子夾裡多出一份沒被任何角色宣告的 HTML——images 已有 exact 比對擋著，
// HTML 只驗「宣告的存在」沒驗「反方向」，兩者都曾經在 probe 階段直接放行到印出
// SCOPE_EXTENSION_SUBJECT_SHA256（只差 review evidence），不是結構上被擋。

test('EP52 scope 擴充拒絕：同一個新 role 的卡圖橫跨兩個系列子夾', (t) => {
  const { fixture, receiptPath, beforeReceipt } = makeScopeExtensionFixture(t)
  const second = addScopeDir(fixture, '大小事後來呢', { names: ['cover'] })
  const third = addScopeDir(fixture, '下週族群風向', { names: ['cover'] })
  writeStrictDeliverables(fixture, {
    ...FIRST_SCOPE_ROLE,
    weekly_event_review: {
      source_html_a: second.descriptor.source_html,
      cover_a: second.descriptor.cover,
      source_html_b: third.descriptor.source_html,
      cover_b: third.descriptor.cover,
    },
  })

  const rejected = runScopeExtendDirect(fixture)
  const all = `${rejected.stdout}${rejected.stderr}`
  assert.notEqual(rejected.status, 0, all)
  assert.match(all, /新 role weekly_event_review 的卡圖橫跨超過一個系列子夾/)
  assert.deepEqual(fs.readFileSync(receiptPath), beforeReceipt)
})

test('EP52 scope 擴充拒絕：同一個新系列子夾被兩個不同新 role 瓜分', (t) => {
  const { fixture, receiptPath, beforeReceipt } = makeScopeExtensionFixture(t)
  const second = addScopeDir(fixture, '大小事後來呢', { names: ['cover', 'reveal'] })
  fs.writeFileSync(
    path.join(fixture.podcastDir, 'tools', 'lib', 'stock-display-name.mjs'),
    'export const displayStockName = (n) => n\n',
  )
  writeStrictDeliverables(fixture, {
    ...FIRST_SCOPE_ROLE,
    weekly_event_review: { source_html: second.descriptor.source_html, cover: second.descriptor.cover },
    friday_carousel: { source_html: second.descriptor.source_html, reveal: second.descriptor.reveal },
  })

  const rejected = runScopeExtendDirect(fixture)
  const all = `${rejected.stdout}${rejected.stderr}`
  assert.notEqual(rejected.status, 0, all)
  assert.match(all, /新系列子夾 大小事後來呢 被超過一個新 role 認領：friday_carousel、weekly_event_review/)
  assert.deepEqual(fs.readFileSync(receiptPath), beforeReceipt)
})

test('EP52 scope 擴充拒絕：新 scope 出現未被任何 role 宣告的卡 HTML', (t) => {
  const { fixture, receiptPath, beforeReceipt } = makeScopeExtensionFixture(t)
  const second = addScopeDir(fixture, '大小事後來呢', { names: ['cover', 'reveal'] })
  writeStrictDeliverables(fixture, { ...FIRST_SCOPE_ROLE, weekly_event_review: second.descriptor })
  fs.writeFileSync(
    path.join(second.scopeDir, 'junk.html'),
    '<!doctype html><html><body>junk not declared anywhere</body></html>\n',
  )

  const rejected = runScopeExtendDirect(fixture)
  const all = `${rejected.stdout}${rejected.stderr}`
  assert.notEqual(rejected.status, 0, all)
  assert.match(all, /新 scope 出現未被任何 role 宣告的卡 HTML/)
  assert.deepEqual(fs.readFileSync(receiptPath), beforeReceipt)
})

// ── 具名 root 級資料源 closed allow-list（code review 抓到的落地缺口）───────────
// 事故形狀：EP52 真實形狀是 market-pack.json 已存在、biaotai-scan.json 在
// scope-extend 之前才第一次落地到 root——「新增資料源必須位於新 scope 子夾」
// 的舊規則會把這個真實情境當雜訊擋下。修法是具名 role→root 檔案 closed 表，
// 不是打開任意 root json 的通道。

test('EP52 scope 擴充：friday_carousel 新增 root 級 biaotai-scan.json 合法（具名 allow-list 命中）', (t) => {
  const { fixture, receiptPath } = makeScopeExtensionFixture(t)
  const third = addScopeDir(fixture, '下週族群風向', { names: ['cover'], localRenderer: true })
  fs.writeFileSync(
    path.join(fixture.podcastDir, 'tools', 'lib', 'stock-display-name.mjs'),
    'export const displayStockName = (n) => n\n',
  )
  fs.writeFileSync(path.join(fixture.epDir, 'biaotai-scan.json'), '{"scanned":true}\n')
  writeStrictDeliverables(fixture, {
    ...FIRST_SCOPE_ROLE,
    friday_carousel: third.descriptor,
    biaotai_scan: 'biaotai-scan.json',
  })

  const extended = runScopeExtend(fixture, receiptPath, { reason: 'EP52 新增族群表態卡並帶入 biaotai-scan.json' })
  assert.equal(extended.status, 0, `${extended.stdout}${extended.stderr}`)
  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
  assert.ok(Object.hasOwn(receipt.source_hashes, 'biaotai-scan.json'), JSON.stringify(Object.keys(receipt.source_hashes)))
  // 這次帶進來的 root 資料源要綁進 reviewed subject 本身，不只是印在 stdout（Codex F1）。
  assert.deepEqual(receipt.audit_history[0].subject.added_root_sources, ['biaotai-scan.json'])
  assert.equal(fixture.run().status, 0)
})

// canonicalValueSha 的測試端複本（跟 source 的 canonicalJsonValue／canonicalJson／canonicalValueSha
// 演算法逐字一致）：只為了下面這條測試能在竄改 subject 後重新算出「合法但被塞了假來源」的
// subject_sha256，單獨隔離出 added_root_sources 這一項驗證，不跟 subject_sha256 mismatch 混在一起。
function canonicalJsonValueForTest(value) {
  if (Array.isArray(value)) return value.map(canonicalJsonValueForTest)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonicalJsonValueForTest(value[key])]))
  }
  return value
}
const canonicalValueShaForTest = (value) => sha(Buffer.from(JSON.stringify(canonicalJsonValueForTest(value))))

test('EP52 scope 擴充拒絕：added_root_sources 被塞進未登記的來源（subject_sha256 同步竄改也要紅）', (t) => {
  const { fixture, receiptPath } = makeScopeExtensionFixture(t)
  const third = addScopeDir(fixture, '下週族群風向', { names: ['cover'], localRenderer: true })
  fs.writeFileSync(
    path.join(fixture.podcastDir, 'tools', 'lib', 'stock-display-name.mjs'),
    'export const displayStockName = (n) => n\n',
  )
  fs.writeFileSync(path.join(fixture.epDir, 'biaotai-scan.json'), '{"scanned":true}\n')
  writeStrictDeliverables(fixture, {
    ...FIRST_SCOPE_ROLE,
    friday_carousel: third.descriptor,
    biaotai_scan: 'biaotai-scan.json',
  })
  assert.equal(runScopeExtend(fixture, receiptPath).status, 0)

  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
  const entry = receipt.audit_history[0]
  const oldSha = entry.subject_sha256
  entry.subject.added_root_sources = ['not-a-real-source.json']
  const newSha = canonicalValueShaForTest(entry.subject)
  entry.subject_sha256 = newSha
  // review evidence 的 REVIEW_SUBJECT_SHA256 與各檔 sha256 都同步改到新 sha，這樣 verify
  // 唯一會紅的理由就是 added_root_sources 本身不合法，不是被「subject 換了 evidence
  // 沒跟上」這個完全不同的失敗原因蓋過去。
  for (const evidence of entry.review_evidence) {
    const reviewPath = path.join(fixture.epDir, ...evidence.rel.split('/'))
    fs.writeFileSync(reviewPath, fs.readFileSync(reviewPath, 'utf8').replace(oldSha, newSha))
    evidence.sha256 = sha(fs.readFileSync(reviewPath))
  }
  fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)

  const verify = fixture.run()
  const all = `${verify.stdout}${verify.stderr}`
  assert.equal(verify.status, 1, all)
  assert.match(all, /added_root_sources 含未登記於 ROOT_SOURCE_KEYS_BY_ROLE 的來源/)
  assert.doesNotMatch(all, /REVIEW_SUBJECT_SHA256 沒有 exact bind/)
})

test('EP52 scope 擴充拒絕：新增 root json 沒被具名 allow-list 認領（不是任意 root json 都能過）', (t) => {
  const { fixture, receiptPath, beforeReceipt } = makeScopeExtensionFixture(t)
  const second = addScopeDir(fixture, '大小事後來呢', { names: ['cover', 'reveal'] })
  writeStrictDeliverables(fixture, { ...FIRST_SCOPE_ROLE, weekly_event_review: second.descriptor })
  fs.writeFileSync(path.join(fixture.epDir, 'sector-board.json'), '{"x":1}\n')

  const rejected = runScopeExtendDirect(fixture)
  const all = `${rejected.stdout}${rejected.stderr}`
  assert.notEqual(rejected.status, 0, all)
  assert.match(all, /新增資料源必須位於新 scope 子夾：sector-board\.json/)
  assert.deepEqual(fs.readFileSync(receiptPath), beforeReceipt)
})

test('EP52 scope 擴充拒絕：root 資料源被 manifest 宣告但新增角色不在允許清單內', (t) => {
  const { fixture, receiptPath, beforeReceipt } = makeScopeExtensionFixture(t)
  const second = addScopeDir(fixture, '大小事後來呢', { names: ['cover', 'reveal'] })
  fs.writeFileSync(path.join(fixture.epDir, 'biaotai-scan.json'), '{"scanned":true}\n')
  writeStrictDeliverables(fixture, {
    ...FIRST_SCOPE_ROLE,
    weekly_event_review: second.descriptor,
    biaotai_scan: 'biaotai-scan.json',
  })

  const rejected = runScopeExtendDirect(fixture)
  const all = `${rejected.stdout}${rejected.stderr}`
  assert.notEqual(rejected.status, 0, all)
  assert.match(all, /新增資料源必須位於新 scope 子夾：biaotai-scan\.json/)
  assert.deepEqual(fs.readFileSync(receiptPath), beforeReceipt)
})

// 真 EP52 差集（root 補充 C）：prior 只有 weekly_taiwan_watch 兩份 source（deliverables.json
// ＋ card-data.json）；friday_carousel 首次 scope-extend 時，市場面兩份 root 級輸入
// （biaotai-scan.json、market-pack.json）同時第一次落地，不是只有其中一份。兩者都要
// 在同一次 subject 裡具名綁定，不能只驗過其中一份就當這集形狀測完。
test('EP52 scope 擴充：friday_carousel 同時新增兩份 root 級輸入（biaotai-scan.json＋market-pack.json）合法', (t) => {
  const { fixture, receiptPath } = makeScopeExtensionFixture(t)
  const third = addScopeDir(fixture, '下週族群風向', { names: ['cover'], localRenderer: true })
  fs.writeFileSync(
    path.join(fixture.podcastDir, 'tools', 'lib', 'stock-display-name.mjs'),
    'export const displayStockName = (n) => n\n',
  )
  fs.writeFileSync(path.join(fixture.epDir, 'biaotai-scan.json'), '{"scanned":true}\n')
  fs.writeFileSync(path.join(fixture.epDir, 'market-pack.json'), '{"schema_version":"market-pack/v1"}\n')
  writeStrictDeliverables(fixture, {
    ...FIRST_SCOPE_ROLE,
    friday_carousel: third.descriptor,
    biaotai_scan: 'biaotai-scan.json',
    market_pack: 'market-pack.json',
  })

  const extended = runScopeExtend(fixture, receiptPath, { reason: 'EP52 新增族群風向卡並帶入 biaotai-scan.json 與 market-pack.json' })
  assert.equal(extended.status, 0, `${extended.stdout}${extended.stderr}`)
  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
  assert.ok(Object.hasOwn(receipt.source_hashes, 'biaotai-scan.json'), JSON.stringify(Object.keys(receipt.source_hashes)))
  assert.ok(Object.hasOwn(receipt.source_hashes, 'market-pack.json'), JSON.stringify(Object.keys(receipt.source_hashes)))
  assert.deepEqual(receipt.audit_history[0].subject.added_root_sources, ['biaotai-scan.json', 'market-pack.json'])
  assert.equal(fixture.run().status, 0)
})

test('EP52 scope 擴充拒絕：market-pack.json 被 manifest 宣告但新增角色不是 friday_carousel', (t) => {
  const { fixture, receiptPath, beforeReceipt } = makeScopeExtensionFixture(t)
  const second = addScopeDir(fixture, '大小事後來呢', { names: ['cover', 'reveal'] })
  fs.writeFileSync(path.join(fixture.epDir, 'market-pack.json'), '{"schema_version":"market-pack/v1"}\n')
  writeStrictDeliverables(fixture, {
    ...FIRST_SCOPE_ROLE,
    weekly_event_review: second.descriptor,
    market_pack: 'market-pack.json',
  })

  const rejected = runScopeExtendDirect(fixture)
  const all = `${rejected.stdout}${rejected.stderr}`
  assert.notEqual(rejected.status, 0, all)
  assert.match(all, /新增資料源必須位於新 scope 子夾：market-pack\.json/)
  assert.deepEqual(fs.readFileSync(receiptPath), beforeReceipt)
})

// published-calls.json 刻意不上 ROOT_SOURCE_KEYS_BY_ROLE：它是 freeze-published-calls.mjs
// 在卡圖 render 完之後才寫出的成品快照，不是 shot.mjs 會讀來產生像素的輸入。它改走具名
// derived-snapshot 路徑（見下面「三份 root 已在 current、prior 都沒有」正例），不是塞進
// allow-list——這條測試改釘「未綁定／缺欄位的 snapshot 一樣要擋，不是只要檔名對就過」。
test('EP52 scope 擴充拒絕：published-calls.json 缺 published_urls／published_versions 時視為未綁定，即使跟 friday_carousel 新卡同時出現也要擋', (t) => {
  const { fixture, receiptPath, beforeReceipt } = makeScopeExtensionFixture(t, { dropPublishedCalls: true })
  const third = addScopeDir(fixture, '下週族群風向', { names: ['cover'], localRenderer: true })
  fs.writeFileSync(
    path.join(fixture.podcastDir, 'tools', 'lib', 'stock-display-name.mjs'),
    'export const displayStockName = (n) => n\n',
  )
  fs.writeFileSync(path.join(fixture.epDir, 'biaotai-scan.json'), '{"scanned":true}\n')
  fs.writeFileSync(path.join(fixture.epDir, 'market-pack.json'), '{"schema_version":"market-pack/v1"}\n')
  fs.writeFileSync(path.join(fixture.epDir, 'published-calls.json'), '{"episode":"EP52","published_at":null}\n')
  writeStrictDeliverables(fixture, {
    ...FIRST_SCOPE_ROLE,
    friday_carousel: third.descriptor,
    biaotai_scan: 'biaotai-scan.json',
    market_pack: 'market-pack.json',
  })

  const rejected = runScopeExtendDirect(fixture)
  const all = `${rejected.stdout}${rejected.stderr}`
  assert.notEqual(rejected.status, 0, all)
  assert.match(all, /published-calls\.json 缺 published_urls／published_versions 陣列/)
  assert.deepEqual(fs.readFileSync(receiptPath), beforeReceipt)
})

// ── derived-snapshot：published-calls.json 在 render 完之後、scope-extend 之前先 freeze ──
// 事故形狀：真 EP52 的操作順序是 render → freeze-published-calls.mjs 先跑 → scope-extend
// 才收尾，所以 published-calls.json 落地時 prior 從沒錄過它，跟 biaotai-scan.json／
// market-pack.json 這兩份「render 前輸入」一起是本次唯一新增 root 級檔案。它不進
// ROOT_SOURCE_KEYS_BY_ROLE（不是 render 輸入），改用具名 derived-snapshot 路徑逐項
// exact 綁定 friday_carousel 的 canonical HTML 與四張卡，才放行。

function writeFridayPublishedSnapshot(fixture, third, {
  episode = 'ep52',
  dir = '下週族群風向',
  cardSourceOverride,
  htmlBytesOverride,
  assetsOverride,
  publishedAt = null,
  publishedUrls = [],
  publishedVersions = [],
} = {}) {
  const htmlAbs = path.join(fixture.epDir, dir, `${dir}.html`)
  const htmlBytes = htmlBytesOverride ?? fs.readFileSync(htmlAbs)
  const imageRels = Object.entries(third.descriptor)
    .filter(([key]) => key !== 'source_html')
    .map(([, rel]) => rel)
    .sort()
  const assets = assetsOverride ?? imageRels.map((rel) => {
    const abs = path.join(fixture.epDir, rel)
    const buf = fs.readFileSync(abs)
    return { file: path.basename(rel), sha256: sha(buf), bytes: buf.length }
  })
  const snap = {
    episode: episode.toUpperCase(),
    card_source: cardSourceOverride ?? `${episode}/${dir}/${dir}.html`,
    card_html_sha256: sha(htmlBytes),
    published_at: publishedAt,
    published_urls: publishedUrls,
    published_versions: publishedVersions,
    assets,
  }
  fs.writeFileSync(path.join(fixture.epDir, 'published-calls.json'), `${JSON.stringify(snap, null, 2)}\n`)
  return snap
}

function makeFridayThirdScope(fixture, { names = ['cover', 'reveal', 'matrix', 'ranking'] } = {}) {
  const third = addScopeDir(fixture, '下週族群風向', { names, localRenderer: true })
  fs.writeFileSync(
    path.join(fixture.podcastDir, 'tools', 'lib', 'stock-display-name.mjs'),
    'export const displayStockName = (n) => n\n',
  )
  fs.writeFileSync(path.join(fixture.epDir, 'biaotai-scan.json'), '{"scanned":true}\n')
  fs.writeFileSync(path.join(fixture.epDir, 'market-pack.json'), '{"schema_version":"market-pack/v1"}\n')
  return third
}

test('EP52 scope 擴充：真 EP52 形狀——biaotai-scan.json＋market-pack.json＋未發布 published-calls.json 三份 root 同時新增合法', (t) => {
  const { fixture, receiptPath } = makeScopeExtensionFixture(t, { dropPublishedCalls: true })
  const third = makeFridayThirdScope(fixture)
  writeStrictDeliverables(fixture, {
    ...FIRST_SCOPE_ROLE,
    friday_carousel: third.descriptor,
    biaotai_scan: 'biaotai-scan.json',
    market_pack: 'market-pack.json',
  })
  writeFridayPublishedSnapshot(fixture, third)

  const extended = runScopeExtend(fixture, receiptPath, { reason: 'EP52 三份 root 同時新增：scanner／market-pack／未發布 snapshot' })
  const all = `${extended.stdout}${extended.stderr}`
  assert.equal(extended.status, 0, all)

  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
  assert.ok(Object.hasOwn(receipt.source_hashes, 'published-calls.json'), JSON.stringify(Object.keys(receipt.source_hashes)))
  assert.deepEqual(receipt.audit_history[0].subject.added_root_sources, ['biaotai-scan.json', 'market-pack.json'])
  assert.equal(receipt.audit_history[0].subject.derived_snapshots.length, 1)
  const derived = receipt.audit_history[0].subject.derived_snapshots[0]
  assert.equal(derived.source_key, 'published-calls.json')
  assert.equal(derived.role, 'friday_carousel')
  assert.equal(derived.assets.length, 4)

  const verify = fixture.run()
  assert.equal(verify.status, 0, `${verify.stdout}${verify.stderr}`)
})

test('EP52 scope 擴充拒絕：published-calls.json 新增角色不是 friday_carousel 時仍照一般 root-source 規則擋', (t) => {
  const { fixture, receiptPath, beforeReceipt } = makeScopeExtensionFixture(t, { dropPublishedCalls: true })
  const second = addScopeDir(fixture, '大小事後來呢', { names: ['cover', 'reveal', 'matrix', 'ranking'] })
  writeStrictDeliverables(fixture, { ...FIRST_SCOPE_ROLE, weekly_event_review: second.descriptor })
  writeFridayPublishedSnapshot(fixture, { descriptor: second.descriptor }, { dir: '大小事後來呢' })

  const rejected = runScopeExtendDirect(fixture)
  const all = `${rejected.stdout}${rejected.stderr}`
  assert.notEqual(rejected.status, 0, all)
  assert.match(all, /新增資料源必須位於新 scope 子夾：published-calls\.json/)
  assert.deepEqual(fs.readFileSync(receiptPath), beforeReceipt)
})

test('EP52 scope 擴充拒絕：published-calls.card_source 指到別的 scope 的 HTML（跨 scope 綁定）', (t) => {
  const { fixture, receiptPath, beforeReceipt } = makeScopeExtensionFixture(t, { dropPublishedCalls: true })
  const third = makeFridayThirdScope(fixture)
  writeStrictDeliverables(fixture, {
    ...FIRST_SCOPE_ROLE,
    friday_carousel: third.descriptor,
    biaotai_scan: 'biaotai-scan.json',
    market_pack: 'market-pack.json',
  })
  writeFridayPublishedSnapshot(fixture, third, { cardSourceOverride: 'ep52/cards/card.html' })

  const rejected = runScopeExtendDirect(fixture)
  const all = `${rejected.stdout}${rejected.stderr}`
  assert.notEqual(rejected.status, 0, all)
  assert.match(all, /published-calls\.card_source 必須 exact 指向 friday_carousel 的 canonical HTML/)
  assert.deepEqual(fs.readFileSync(receiptPath), beforeReceipt)
})

test('EP52 scope 擴充拒絕：published-calls.assets 少一張 friday_carousel 的卡', (t) => {
  const { fixture, receiptPath, beforeReceipt } = makeScopeExtensionFixture(t, { dropPublishedCalls: true })
  const third = makeFridayThirdScope(fixture)
  writeStrictDeliverables(fixture, {
    ...FIRST_SCOPE_ROLE,
    friday_carousel: third.descriptor,
    biaotai_scan: 'biaotai-scan.json',
    market_pack: 'market-pack.json',
  })
  const full = writeFridayPublishedSnapshot(fixture, third)
  writeFridayPublishedSnapshot(fixture, third, { assetsOverride: full.assets.slice(0, 3) })

  const rejected = runScopeExtendDirect(fixture)
  const all = `${rejected.stdout}${rejected.stderr}`
  assert.notEqual(rejected.status, 0, all)
  assert.match(all, /published-calls\.assets=3，friday_carousel 應有 4 張/)
  assert.deepEqual(fs.readFileSync(receiptPath), beforeReceipt)
})

test('EP52 scope 擴充拒絕：published-calls.assets 多帶 friday_carousel 以外的卡', (t) => {
  const { fixture, receiptPath, beforeReceipt } = makeScopeExtensionFixture(t, { dropPublishedCalls: true })
  const third = makeFridayThirdScope(fixture)
  writeStrictDeliverables(fixture, {
    ...FIRST_SCOPE_ROLE,
    friday_carousel: third.descriptor,
    biaotai_scan: 'biaotai-scan.json',
    market_pack: 'market-pack.json',
  })
  const full = writeFridayPublishedSnapshot(fixture, third)
  const extraAbs = path.join(fixture.cardDir, 'cover.png')
  const extraBuf = fs.readFileSync(extraAbs)
  writeFridayPublishedSnapshot(fixture, third, {
    assetsOverride: [...full.assets, { file: 'cover.png', sha256: sha(extraBuf), bytes: extraBuf.length }],
  })

  const rejected = runScopeExtendDirect(fixture)
  const all = `${rejected.stdout}${rejected.stderr}`
  assert.notEqual(rejected.status, 0, all)
  assert.match(all, /published-calls\.assets=5，friday_carousel 應有 4 張/)
  assert.deepEqual(fs.readFileSync(receiptPath), beforeReceipt)
})

test('EP52 scope 擴充拒絕：published-calls.assets 的 sha256 與實際卡圖不一致', (t) => {
  const { fixture, receiptPath, beforeReceipt } = makeScopeExtensionFixture(t, { dropPublishedCalls: true })
  const third = makeFridayThirdScope(fixture)
  writeStrictDeliverables(fixture, {
    ...FIRST_SCOPE_ROLE,
    friday_carousel: third.descriptor,
    biaotai_scan: 'biaotai-scan.json',
    market_pack: 'market-pack.json',
  })
  const full = writeFridayPublishedSnapshot(fixture, third)
  const tampered = full.assets.map((asset, index) => (index === 0 ? { ...asset, sha256: '0'.repeat(64) } : asset))
  writeFridayPublishedSnapshot(fixture, third, { assetsOverride: tampered })

  const rejected = runScopeExtendDirect(fixture)
  const all = `${rejected.stdout}${rejected.stderr}`
  assert.notEqual(rejected.status, 0, all)
  assert.match(all, /與 published-calls\.assets 的 sha256／bytes 不一致/)
  assert.deepEqual(fs.readFileSync(receiptPath), beforeReceipt)
})

test('EP52 scope 擴充拒絕：任意 root JSON 不會被誤判成 derived-snapshot', (t) => {
  const { fixture, receiptPath, beforeReceipt } = makeScopeExtensionFixture(t, { dropPublishedCalls: true })
  const third = makeFridayThirdScope(fixture)
  fs.writeFileSync(path.join(fixture.epDir, 'tdcc-large-holder-evidence.json'), '{"unrelated":true}\n')
  writeStrictDeliverables(fixture, {
    ...FIRST_SCOPE_ROLE,
    friday_carousel: third.descriptor,
    biaotai_scan: 'biaotai-scan.json',
    market_pack: 'market-pack.json',
  })
  writeFridayPublishedSnapshot(fixture, third)

  const rejected = runScopeExtendDirect(fixture)
  const all = `${rejected.stdout}${rejected.stderr}`
  assert.notEqual(rejected.status, 0, all)
  assert.match(all, /新增資料源必須位於新 scope 子夾：tdcc-large-holder-evidence\.json/)
  assert.deepEqual(fs.readFileSync(receiptPath), beforeReceipt)
})

// 真 EP52：既有 weekly4 更新，同批增加 event4 與 Friday4；snapshot 只認 Friday4。
test('EP52 三組十二張同批擴充：derived snapshot 僅綁新增 Friday，其他新角色不改其歸屬', (t) => {
  const { fixture, receiptPath } = makeScopeExtensionFixture(t, { dropPublishedCalls: true })
  const second = addScopeDir(fixture, '大小事後來呢', { names: ['cover', 'reveal', 'review', 'close'] })
  const third = makeFridayThirdScope(fixture)
  writeStrictDeliverables(fixture, {
    ...FIRST_SCOPE_ROLE,
    weekly_event_review: second.descriptor,
    friday_carousel: third.descriptor,
    biaotai_scan: 'biaotai-scan.json',
    market_pack: 'market-pack.json',
  })
  writeFridayPublishedSnapshot(fixture, third)

  fs.writeFileSync(path.join(fixture.cardDir, 'card-data.json'), '{"version":2,"highlight":"高力驗證"}\n')
  const extended = runScopeExtend(fixture, receiptPath, { extraArgs: ['--refresh-scope', 'cards'] })
  assert.equal(extended.status, 0, `${extended.stdout}${extended.stderr}`)
  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
  const subject = receipt.audit_history[0].subject
  assert.equal(receipt.cards.length, 12)
  assert.deepEqual(subject.added_roles, ['friday_carousel', 'weekly_event_review'])
  assert.equal(subject.refreshed_scopes[0].scope, 'cards')
  assert.deepEqual(subject.added_root_sources, ['biaotai-scan.json', 'market-pack.json'])
  assert.equal(subject.derived_snapshots.length, 1)
  assert.equal(subject.derived_snapshots[0].role, 'friday_carousel')
  assert.equal(subject.derived_snapshots[0].assets.length, 4)
  const verified = fixture.run()
  assert.equal(verified.status, 0, `${verified.stdout}${verified.stderr}`)
})

for (const episode of ['EP51', undefined]) {
  test(`EP52 derived snapshot 拒絕錯集或缺集號：${String(episode)}`, (t) => {
    const { fixture, receiptPath, beforeReceipt } = makeScopeExtensionFixture(t, { dropPublishedCalls: true })
    const third = makeFridayThirdScope(fixture)
    writeStrictDeliverables(fixture, {
      ...FIRST_SCOPE_ROLE,
      friday_carousel: third.descriptor,
      biaotai_scan: 'biaotai-scan.json',
      market_pack: 'market-pack.json',
    })
    const snapshot = writeFridayPublishedSnapshot(fixture, third)
    snapshot.episode = episode
    fs.writeFileSync(path.join(fixture.epDir, 'published-calls.json'), `${JSON.stringify(snapshot)}\n`)
    const rejected = runScopeExtendDirect(fixture)
    assert.equal(rejected.status, 1, `${rejected.stdout}${rejected.stderr}`)
    assert.match(`${rejected.stdout}${rejected.stderr}`, /published-calls\.episode 必須 exact 為 EP52/)
    assert.deepEqual(fs.readFileSync(receiptPath), beforeReceipt)
  })
}

test('EP52 scope 擴充拒絕：published-calls.json 已發布（published_at／urls 非空）不得當 derived-snapshot 收', (t) => {
  const { fixture, receiptPath, beforeReceipt } = makeScopeExtensionFixture(t, { dropPublishedCalls: true })
  const third = makeFridayThirdScope(fixture)
  writeStrictDeliverables(fixture, {
    ...FIRST_SCOPE_ROLE,
    friday_carousel: third.descriptor,
    biaotai_scan: 'biaotai-scan.json',
    market_pack: 'market-pack.json',
  })
  writeFridayPublishedSnapshot(fixture, third, {
    publishedAt: '2026-09-06 12:00:00',
    publishedUrls: ['https://instagram.com/p/example'],
  })

  const rejected = runScopeExtendDirect(fixture)
  const all = `${rejected.stdout}${rejected.stderr}`
  assert.notEqual(rejected.status, 0, all)
  assert.match(all, /published-calls\.json 已發布/)
  assert.deepEqual(fs.readFileSync(receiptPath), beforeReceipt)
})

// ── EP60 週五發行升格：Friday 草稿時就在 prior，升格後 HTML／card-data 變、published-calls 首次出現 ──
// 唯一入口是具名 --refresh-scope <friday 子夾>，published-calls 走同一條 derived-snapshot
// 驗證；--subject-preview 只把同一個 subject 印給當版復核者簽，不寫任何東西。

function makePromotedFridayFixture(t, { episode = 'ep60' } = {}) {
  const { fixture, receiptPath } = makeScopeExtensionFixture(t, { dropPublishedCalls: true, episode })
  const third = makeFridayThirdScope(fixture)
  writeStrictDeliverables(fixture, {
    ...FIRST_SCOPE_ROLE,
    friday_carousel: third.descriptor,
    biaotai_scan: 'biaotai-scan.json',
    market_pack: 'market-pack.json',
  })
  // 草稿：Friday 整組經兩方簽的 scope_extension 進 prior，此時還沒有 published-calls。
  const drafted = runScopeExtend(fixture, receiptPath, { reason: '草稿 Friday 入 prior', filePrefix: 'draft' })
  assert.equal(drafted.status, 0, `${drafted.stdout}${drafted.stderr}`)
  // 升格：HTML 根節點 marker、card-data 升格欄位，然後 freeze 出未發布快照。像素不變。
  const htmlPath = path.join(fixture.epDir, '下週族群風向', '下週族群風向.html')
  fs.writeFileSync(htmlPath, fs.readFileSync(htmlPath, 'utf8').replace('<html>', '<html data-draft="false" data-release-ready="true">'))
  fs.writeFileSync(path.join(fixture.epDir, '下週族群風向', 'card-data.json'), '{"scope":"下週族群風向","draft":false}\n')
  writeFridayPublishedSnapshot(fixture, third, { episode })
  return { fixture, receiptPath, third, beforeReceipt: fs.readFileSync(receiptPath) }
}

test('EP60 升格 transition：--refresh-scope 下週族群風向 收進 published-calls derived snapshot；preview 與正式 subject 相同且不寫檔', (t) => {
  const { fixture, receiptPath, beforeReceipt } = makePromotedFridayFixture(t)
  const reason = 'EP60 週五發行升格'
  const extraArgs = ['--refresh-scope', '下週族群風向']
  const preview = fixture.run('--record', '--scope-extend', '--reason', reason, ...extraArgs, '--subject-preview')
  assert.equal(preview.status, 3, `${preview.stdout}${preview.stderr}`)
  assert.match(preview.stdout, /PREVIEW_ONLY/u)
  assert.deepEqual(fs.readFileSync(receiptPath), beforeReceipt, 'preview 不得寫 receipt')
  assert.equal(scopeSubjectSha(preview), probeScopeSubject(fixture, receiptPath, reason, extraArgs), 'preview 與正式 record 算的是同一個 subject')

  const promoted = runScopeExtend(fixture, receiptPath, { reason, extraArgs, filePrefix: 'release' })
  assert.equal(promoted.status, 0, `${promoted.stdout}${promoted.stderr}`)
  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
  const audit = receipt.audit_history.at(-1)
  assert.deepEqual(audit.subject.added_roles, [])
  assert.deepEqual(audit.subject.refreshed_scopes.map((item) => item.scope), ['下週族群風向'])
  assert.deepEqual(Object.keys(audit.subject.refreshed_scopes[0].changed_cards), [], '升格不改像素')
  assert.deepEqual(audit.subject.derived_snapshots.map((item) => `${item.source_key}:${item.role}`), ['published-calls.json:friday_carousel'])
  assert.equal(receipt.source_hashes['published-calls.json'], audit.subject.derived_snapshots[0].snapshot_sha256)
  const verify = fixture.run()
  assert.equal(verify.status, 0, `${verify.stdout}${verify.stderr}`)
})

test('EP60 升格 transition 拒絕：沒具名 refresh Friday 子夾時，published-calls 仍照一般 root-source 規則擋', (t) => {
  const { fixture, receiptPath, beforeReceipt } = makePromotedFridayFixture(t)
  fs.writeFileSync(path.join(fixture.cardDir, 'card-data.json'), '{"version":9}\n')
  const rejected = runScopeExtendDirect(fixture, { extraArgs: ['--refresh-scope', 'cards'] })
  const all = `${rejected.stdout}${rejected.stderr}`
  assert.equal(rejected.status, 1, all)
  assert.match(all, /新增資料源必須位於新 scope 子夾：published-calls\.json/u)
  assert.match(all, /不得夾帶既有卡 HTML 漂移：下週族群風向\/下週族群風向\.html/u)
  assert.deepEqual(fs.readFileSync(receiptPath), beforeReceipt)
})

test('EP60 升格 transition 拒絕：published-calls 綁的 HTML 不是當版（升格後又改 HTML）', (t) => {
  const { fixture, receiptPath, beforeReceipt } = makePromotedFridayFixture(t)
  fs.appendFileSync(path.join(fixture.epDir, '下週族群風向', '下週族群風向.html'), '<!-- after freeze -->')
  const rejected = runScopeExtendDirect(fixture, { extraArgs: ['--refresh-scope', '下週族群風向'] })
  assert.equal(rejected.status, 1, `${rejected.stdout}${rejected.stderr}`)
  assert.match(`${rejected.stdout}${rejected.stderr}`, /published-calls\.card_html_sha256 與 current HTML 不一致/u)
  assert.deepEqual(fs.readFileSync(receiptPath), beforeReceipt)
})

test('EP60 週五發行開始後，普通 --record 不得洗掉已簽收據', (t) => {
  const { fixture, receiptPath, beforeReceipt } = makePromotedFridayFixture(t)
  const releaseReceipt = path.join(fixture.podcastDir, 'data', 'card-jobs', 'ep60', 'friday-release.jsonl')
  fs.mkdirSync(path.dirname(releaseReceipt), { recursive: true })
  fs.writeFileSync(releaseReceipt, '{"stage":"FROZEN"}\n')
  const plain = fixture.run('--record')
  assert.equal(plain.status, 1, `${plain.stdout}${plain.stderr}`)
  assert.match(plain.stderr, /friday-release\.jsonl 已存在，週五卡已進入升格/u)
  assert.deepEqual(fs.readFileSync(receiptPath), beforeReceipt)
  // 具名 transition 不受這道擋。
  const promoted = runScopeExtend(fixture, receiptPath, { reason: 'EP60 週五發行升格', extraArgs: ['--refresh-scope', '下週族群風向'], filePrefix: 'release' })
  assert.equal(promoted.status, 0, `${promoted.stdout}${promoted.stderr}`)
})

test('EP60 verify：published-calls 進了 receipt 卻沒有兩方復核的 derived snapshot 綁它＝紅；EP52 不追溯', (t) => {
  for (const [episode, expected] of [['ep60', 1], ['ep52', 0]]) {
    const { fixture } = makePromotedFridayFixture(t, { episode })
    // 升格前還沒有 release 收據時做的普通 record（例如 release 收據被刪）就把 published-calls 帶進來了。
    const plain = fixture.run('--record')
    const verify = fixture.run()
    if (episode === 'ep52') { assert.equal(plain.status, 0, `${plain.stdout}${plain.stderr}`); assert.equal(verify.status, expected); continue }
    assert.equal(plain.status, 0, `${plain.stdout}${plain.stderr}`)
    assert.equal(verify.status, expected, `${verify.stdout}${verify.stderr}`)
    assert.match(verify.stderr, /published-calls\.json 在 receipt 裡，但沒有任何兩方復核的 scope_extension derived snapshot/u)
  }
})

test('EP60 --subject-preview 在製程收據等當版復核（gate 紅）時仍印 subject；正式 record 同一狀態照樣擋', (t) => {
  const { fixture, receiptPath, beforeReceipt } = makePromotedFridayFixture(t)
  // 升格後、兩份當版復核簽之前：製程收據已預寫但缺簽，card-process gate 必紅。
  fs.writeFileSync(path.join(fixture.podcastDir, 'tools', 'check-card-process.mjs'), 'process.exit(1)\n')
  const args = ['--record', '--scope-extend', '--reason', 'EP60 週五發行升格', '--refresh-scope', '下週族群風向']
  const preview = fixture.run(...args, '--subject-preview')
  assert.equal(preview.status, 3, `${preview.stdout}${preview.stderr}`)
  assert.match(scopeSubjectSha(preview) ?? '', /^[a-f0-9]{64}$/u)
  const record = fixture.run(...args)
  assert.equal(record.status, 1, `${record.stdout}${record.stderr}`)
  assert.match(record.stderr, /current visual-signoff\/card-process 未同時 PASS/u)
  assert.deepEqual(fs.readFileSync(receiptPath), beforeReceipt)
})

test('--subject-preview 參數驗證：只能搭配 --record --scope-extend、不得帶 --review-evidence', (t) => {
  const { fixture } = makePromotedFridayFixture(t)
  assert.equal(fixture.run('--subject-preview').status, 2)
  assert.equal(fixture.run('--record', '--subject-preview').status, 2)
  const withEvidence = fixture.run('--record', '--scope-extend', '--reason', 'x', '--refresh-scope', '下週族群風向',
    '--subject-preview', '--review-evidence', 'reviews/a.md')
  assert.equal(withEvidence.status, 2, `${withEvidence.stdout}${withEvidence.stderr}`)
})

// ── --refresh-scope：具名既有 scope 的內容更新，跟 --scope-extend 同一個原子 transition ──
// 用戶當次明確授權的新需求：既有「每週台股大小事」這集要多補一段驗證亮點文案／圖卡，
// 不是偷改、不用假裝這是「新 scope」也不用手改 prior 或搞 post-publication reconciliation。

test('EP52 --refresh-scope 允許具名既有 scope 的內容更新（不需要新增 scope）', (t) => {
  const { fixture, receiptPath, beforeReceipt } = makeScopeExtensionFixture(t)
  fs.writeFileSync(path.join(fixture.cardDir, 'card-data.json'), '{"version":1,"highlight":"高力上週驗證亮點"}\n')

  const rejectedPlain = runScopeExtendDirect(fixture)
  assert.notEqual(rejectedPlain.status, 0, `${rejectedPlain.stdout}${rejectedPlain.stderr}`)
  assert.deepEqual(fs.readFileSync(receiptPath), beforeReceipt)

  const extended = runScopeExtend(fixture, receiptPath, { extraArgs: ['--refresh-scope', 'cards'] })
  assert.equal(extended.status, 0, `${extended.stdout}${extended.stderr}`)
  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
  assert.equal(
    receipt.source_hashes['cards/card-data.json'],
    sha(fs.readFileSync(path.join(fixture.cardDir, 'card-data.json'))),
  )
  assert.equal(receipt.cards.length, 4)
  assert.equal(receipt.audit_history.length, 1)
  assert.equal(receipt.audit_history[0].action, 'scope_extension')
  assert.deepEqual(receipt.audit_history[0].subject.added_cards, [])
  assert.equal(receipt.audit_history[0].subject.refreshed_scopes.length, 1)
  assert.equal(receipt.audit_history[0].subject.refreshed_scopes[0].scope, 'cards')
  assert.ok(Object.hasOwn(receipt.audit_history[0].subject.refreshed_scopes[0].changed_sources, 'cards/card-data.json'))
  assert.equal(fixture.run().status, 0)
})

test('EP52 --scope-extend 與 --refresh-scope 是同一個原子 transition：新增第二組同時更新既有第一組內容', (t) => {
  const { fixture, receiptPath } = makeScopeExtensionFixture(t)
  const second = addScopeDir(fixture, '大小事後來呢', { names: ['cover', 'reveal'] })
  writeStrictDeliverables(fixture, { ...FIRST_SCOPE_ROLE, weekly_event_review: second.descriptor })
  fs.writeFileSync(path.join(fixture.cardDir, 'card-data.json'), '{"version":2,"highlight":"高力上週驗證亮點"}\n')

  const extended = runScopeExtend(fixture, receiptPath, { extraArgs: ['--refresh-scope', 'cards'] })
  assert.equal(extended.status, 0, `${extended.stdout}${extended.stderr}`)
  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
  assert.equal(receipt.cards.length, 6)
  assert.deepEqual(receipt.audit_history[0].subject.added_roles, ['weekly_event_review'])
  assert.equal(receipt.audit_history[0].subject.refreshed_scopes.length, 1)
  assert.equal(receipt.audit_history[0].subject.refreshed_scopes[0].scope, 'cards')
  assert.equal(fixture.run().status, 0)
})

test('EP52 --refresh-scope 只放行具名 scope，其他既有 scope 漂移仍然紅', (t) => {
  const { fixture, receiptPath } = makeScopeExtensionFixture(t)
  const second = addScopeDir(fixture, '大小事後來呢', { names: ['cover', 'reveal'] })
  writeStrictDeliverables(fixture, { ...FIRST_SCOPE_ROLE, weekly_event_review: second.descriptor })
  const extended = runScopeExtend(fixture, receiptPath)
  assert.equal(extended.status, 0, `${extended.stdout}${extended.stderr}`)
  const afterFirstExtend = fs.readFileSync(receiptPath)

  fs.writeFileSync(path.join(fixture.cardDir, 'card-data.json'), '{"version":2,"highlight":"高力上週驗證亮點"}\n')
  fs.writeFileSync(path.join(second.scopeDir, 'card-data.json'), '{"scope":"大小事後來呢","tampered":true}\n')

  const rejected = fixture.run(
    '--record', '--scope-extend', '--refresh-scope', 'cards', '--reason', '只想更新 cards',
  )
  const all = `${rejected.stdout}${rejected.stderr}`
  assert.notEqual(rejected.status, 0, all)
  assert.match(all, /不得夾帶既有資料源漂移：大小事後來呢\/card-data\.json/)
  assert.deepEqual(fs.readFileSync(receiptPath), afterFirstExtend)
})

test('EP52 --refresh-scope 參數驗證：只能搭配 --scope-extend、不得重複、必須是既有 scope、必須有真實變動', (t) => {
  const { fixture, receiptPath, beforeReceipt } = makeScopeExtensionFixture(t)

  const withoutExtend = fixture.run('--record', '--refresh-scope', 'cards', '--reason', 'x')
  assert.equal(withoutExtend.status, 2, `${withoutExtend.stdout}${withoutExtend.stderr}`)
  assert.match(`${withoutExtend.stdout}${withoutExtend.stderr}`, /--refresh-scope 只能搭配 --scope-extend 使用/)

  const duplicated = fixture.run(
    '--record', '--scope-extend', '--refresh-scope', 'cards', '--refresh-scope', 'cards', '--reason', 'x',
  )
  assert.equal(duplicated.status, 2, `${duplicated.stdout}${duplicated.stderr}`)
  assert.match(`${duplicated.stdout}${duplicated.stderr}`, /--refresh-scope 不得重複指定同一個 scope/)

  const nonExistent = fixture.run(
    '--record', '--scope-extend', '--refresh-scope', '不存在的資料夾', '--reason', 'x',
  )
  assert.notEqual(nonExistent.status, 0, `${nonExistent.stdout}${nonExistent.stderr}`)
  assert.match(`${nonExistent.stdout}${nonExistent.stderr}`, /--refresh-scope 指定的 scope 不存在於 prior：不存在的資料夾/)

  const noop = fixture.run('--record', '--scope-extend', '--refresh-scope', 'cards', '--reason', 'x')
  assert.notEqual(noop.status, 0, `${noop.stdout}${noop.stderr}`)
  assert.match(`${noop.stdout}${noop.stderr}`, /--refresh-scope cards 沒有偵測到任何實際內容變動/)

  assert.deepEqual(fs.readFileSync(receiptPath), beforeReceipt)
})

test('EP52 refreshed_scopes 的 before/after 被改成相同值後 verify 必紅（假裝有變動）', (t) => {
  const { fixture, receiptPath } = makeScopeExtensionFixture(t)
  fs.writeFileSync(path.join(fixture.cardDir, 'card-data.json'), '{"version":2}\n')
  assert.equal(runScopeExtend(fixture, receiptPath, { extraArgs: ['--refresh-scope', 'cards'] }).status, 0)

  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
  const entry = receipt.audit_history[0].subject.refreshed_scopes[0].changed_sources['cards/card-data.json']
  entry.after_sha256 = entry.before_sha256
  fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
  const verify = fixture.run()
  const all = `${verify.stdout}${verify.stderr}`
  assert.equal(verify.status, 1, all)
  assert.match(all, /before\/after 相同，不是真實變動|subject_sha256 沒有 exact bind subject/)
})
