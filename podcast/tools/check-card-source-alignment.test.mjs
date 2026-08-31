#!/usr/bin/env node

import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

const sourceTool = path.join(import.meta.dirname, 'check-card-source-alignment.mjs')
const sourceHelper = path.join(import.meta.dirname, 'lib/card-output-applicability.mjs')
const sourceRoleHelper = path.join(import.meta.dirname, 'lib/card-role-projection.mjs')
const sha = (value) => createHash('sha256').update(value).digest('hex')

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
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAF/gL+Xb7WAAAAAElFTkSuQmCC',
    'base64',
  )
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
