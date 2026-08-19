#!/usr/bin/env node

import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

const sourceTool = path.join(import.meta.dirname, 'check-card-source-alignment.mjs')
const sha = (value) => createHash('sha256').update(value).digest('hex')

function makeFixture(t, { badAsset = false } = {}) {
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'card-reconcile-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  const toolsDir = path.join(podcastDir, 'tools')
  const epDir = path.join(podcastDir, 'ep44')
  const cardDir = path.join(epDir, 'cards')
  fs.mkdirSync(toolsDir, { recursive: true })
  fs.mkdirSync(cardDir, { recursive: true })
  fs.copyFileSync(sourceTool, path.join(toolsDir, 'check-card-source-alignment.mjs'))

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
