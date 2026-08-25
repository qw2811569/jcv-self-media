#!/usr/bin/env node

import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

const sourceTool = path.join(import.meta.dirname, 'check-card-source-alignment.mjs')
const sourceHelper = path.join(import.meta.dirname, 'lib/card-output-applicability.mjs')
const sha = (value) => createHash('sha256').update(value).digest('hex')

function makeFixture(t, { badAsset = false } = {}) {
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'card-reconcile-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  const toolsDir = path.join(podcastDir, 'tools')
  const libDir = path.join(toolsDir, 'lib')
  const epDir = path.join(podcastDir, 'ep44')
  const cardDir = path.join(epDir, 'cards')
  fs.mkdirSync(libDir, { recursive: true })
  fs.mkdirSync(cardDir, { recursive: true })
  fs.copyFileSync(sourceTool, path.join(toolsDir, 'check-card-source-alignment.mjs'))
  fs.copyFileSync(sourceHelper, path.join(libDir, 'card-output-applicability.mjs'))

  const html = Buffer.from('<!doctype html><html><body>published fixture</body></html>\n')
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAF/gL+Xb7WAAAAAElFTkSuQmCC',
    'base64',
  )
  fs.writeFileSync(path.join(cardDir, 'card.html'), html)
  fs.writeFileSync(path.join(cardDir, 'card.png'), png)
  fs.writeFileSync(path.join(cardDir, 'card-data.json'), '{"version":1}\n')
  fs.writeFileSync(path.join(epDir, 'published-calls.json'), `${JSON.stringify({
    card_source: 'ep44/cards/card.html',
    card_html_sha256: sha(html),
    assets: [{ file: 'card.png', sha256: badAsset ? '0'.repeat(64) : sha(png), bytes: png.length }],
  }, null, 2)}\n`)

  const tool = path.join(toolsDir, 'check-card-source-alignment.mjs')
  const run = (...args) => spawnSync(process.execPath, [tool, 'ep44', ...args], {
    cwd: podcastDir,
    encoding: 'utf8',
    env: { ...process.env, NODE_OPTIONS: '--jitless' },
    timeout: 30_000,
  })
  return { podcastDir, epDir, cardDir, run, html, png }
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

test('正確 fixture：非空 source population record 後 verify 為綠', (t) => {
  const fixture = makeFixture(t)
  const recorded = fixture.run('--record')
  assert.equal(recorded.status, 0, `${recorded.stdout}${recorded.stderr}`)
  const verified = fixture.run()
  assert.equal(verified.status, 0, `${verified.stdout}${verified.stderr}`)
  assert.match(`${verified.stdout}${verified.stderr}`, /PASS: 卡圖綁定的資料源/)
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
