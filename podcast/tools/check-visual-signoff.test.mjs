import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

const sourceTool = path.join(import.meta.dirname, 'check-visual-signoff.mjs')
const sourceHelper = path.join(import.meta.dirname, 'lib/card-output-applicability.mjs')

function makeFixture(t, { html = false, images = 0, planned = false, declared = false } = {}) {
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'visual-population-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  const toolsDir = path.join(podcastDir, 'tools')
  const libDir = path.join(toolsDir, 'lib')
  const epDir = path.join(podcastDir, 'ep99')
  const cardDir = path.join(epDir, 'cards')
  fs.mkdirSync(libDir, { recursive: true })
  fs.mkdirSync(cardDir, { recursive: true })
  fs.copyFileSync(sourceTool, path.join(toolsDir, 'check-visual-signoff.mjs'))
  fs.copyFileSync(sourceHelper, path.join(libDir, 'card-output-applicability.mjs'))
  if (html) fs.writeFileSync(path.join(cardDir, 'card.html'), '<div class="card">fixture</div>\n')
  for (let index = 1; index <= images; index += 1) {
    fs.writeFileSync(path.join(cardDir, `card-${index}.png`), Buffer.from(`fixture-${index}`))
  }
  if (planned) {
    fs.writeFileSync(path.join(epDir, 'audience-brief.json'), `${JSON.stringify({
      planned_outputs: ['podcast', 'carousel'],
      carousel_scopes: [{ scope: 'cards', audience_binding: 'episode' }],
    }, null, 2)}\n`)
  }
  if (declared) {
    fs.writeFileSync(path.join(epDir, 'deliverables.json'), `${JSON.stringify({
      artifacts: { carousel: { source: 'cards/card.html', output: 'cards/card-1.jpg' } },
    }, null, 2)}\n`)
  }
  const tool = path.join(toolsDir, 'check-visual-signoff.mjs')
  const run = (...args) => spawnSync(process.execPath, [tool, 'ep99', ...args], {
    cwd: podcastDir,
    encoding: 'utf8',
  })
  return { epDir, cardDir, run }
}

const output = (result) => `${result.stdout}${result.stderr}`

test('正確 fixture：current images 經具名 scope 簽核後為綠', (t) => {
  const fixture = makeFixture(t, { html: true, images: 2 })
  const signed = fixture.run('--sign', 'reviewer', '--scope', 'cards')
  assert.equal(signed.status, 0, output(signed))
  const verified = fixture.run()
  assert.equal(verified.status, 0, output(verified))
  assert.match(output(verified), /PASS: 視覺簽核有效/)
})

test('mutation：HTML 非空但 image population 被清空時必紅', (t) => {
  const fixture = makeFixture(t, { html: true })
  const result = fixture.run()
  assert.equal(result.status, 1, output(result))
  assert.match(output(result), /rendered card population 是 0|應存在的卡圖已缺失/)
})

test('mutation：簽核後刪掉全部 image，不得退回 N/A', (t) => {
  const fixture = makeFixture(t, { html: true, images: 1 })
  assert.equal(fixture.run('--sign', 'reviewer', '--scope', 'cards').status, 0)
  fs.unlinkSync(path.join(fixture.cardDir, 'card-1.png'))
  const result = fixture.run()
  assert.equal(result.status, 1, output(result))
  assert.doesNotMatch(output(result), /沒有卡圖 — 視覺簽核不適用/)
})

test('mutation：只刪部分已簽 image 也必紅', (t) => {
  const fixture = makeFixture(t, { html: true, images: 2 })
  assert.equal(fixture.run('--sign', 'reviewer', '--scope', 'cards').status, 0)
  fs.unlinkSync(path.join(fixture.cardDir, 'card-2.png'))
  const result = fixture.run()
  assert.equal(result.status, 1, output(result))
  assert.match(output(result), /簽核裡有 1 張圖已不存在/)
})

test('planned carousel 或 manifest image role 任一存在，零 image 都必紅', (t) => {
  const planned = makeFixture(t, { planned: true })
  const plannedResult = planned.run()
  assert.equal(plannedResult.status, 1, output(plannedResult))
  assert.match(output(plannedResult), /planned_outputs=carousel/)

  const declared = makeFixture(t, { declared: true })
  const declaredResult = declared.run()
  assert.equal(declaredResult.status, 1, output(declaredResult))
  assert.match(output(declaredResult), /deliverables 宣告 card artifact/)
})

test('真正沒有任何 applicability signal 才可明列 N/A', (t) => {
  const fixture = makeFixture(t)
  const result = fixture.run()
  assert.equal(result.status, 0, output(result))
  assert.match(output(result), /視覺簽核不適用/)
})
