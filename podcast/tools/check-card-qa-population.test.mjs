import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

const gate = path.join(import.meta.dirname, 'check-card-qa.mjs')

function makeFixture(t, { fileName, body }) {
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'card-qa-population-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  const epDir = path.join(podcastDir, 'ep45')
  fs.mkdirSync(epDir, { recursive: true })
  fs.writeFileSync(path.join(epDir, fileName), body)
  const result = spawnSync(process.execPath, [gate, 'ep45', '--podcast-dir', podcastDir], {
    cwd: path.dirname(podcastDir),
    encoding: 'utf8',
    timeout: 30_000,
  })
  return { result, all: `${result.stdout}${result.stderr}` }
}

function makeProseLineBreakFixture(t) {
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'card-qa-prose-line-break-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  const epDir = path.join(podcastDir, 'ep50')
  fs.mkdirSync(epDir, { recursive: true })
  const htmlPath = path.join(epDir, 'card.html')
  fs.writeFileSync(path.join(epDir, 'card-qa.config.json'), `${JSON.stringify({
    prose_line_breaks: {
      selectors: ['.copy'],
      protected_phrases: ['哪條線', '仍在'],
      quantity_units: ['件'],
      check_single_glyph_lines: true,
    },
    rhythm_groups: [],
    standalone_html: ['card.html'],
  }, null, 2)}\n`)
  const writeAndRun = (copy) => {
    fs.writeFileSync(htmlPath, `<!doctype html>
<meta charset="utf-8">
<style>
html, body { margin: 0; padding: 0; }
.card { width: 1080px; height: 1080px; overflow: hidden; position: relative; background: #f4eee1; }
.copy { position: absolute; left: 100px; top: 100px; font: 64px/1.4 sans-serif; color: #111; }
</style>
<div class="card" data-role="hostile"><div class="copy">${copy}</div></div>
`)
    const result = spawnSync(process.execPath, [gate, 'ep50', '--podcast-dir', podcastDir], {
      cwd: path.dirname(podcastDir),
      encoding: 'utf8',
      timeout: 30_000,
    })
    return { result, all: `${result.stdout}${result.stderr}` }
  }
  return { writeAndRun }
}

const GOOD_HTML = `<!doctype html>
<meta charset="utf-8">
<style>
html, body { margin: 0; padding: 0; }
.card { width: 1080px; height: 1080px; overflow: hidden; position: relative; background: #f4eee1; }
.copy { position: absolute; left: 100px; top: 100px; font-size: 64px; color: #111; }
</style>
<div class="card"><div class="copy">合法 fixture</div></div>
`

test('正確 fixture：大寫／HTM canonical artifact 會真的跑 QA 並為綠', (t) => {
  const { result, all } = makeFixture(t, { fileName: 'card.HtM', body: GOOD_HTML })
  assert.equal(result.status, 0, all)
  assert.match(all, /PASS: 所有卡面通過視覺 QA/)
  assert.doesNotMatch(all, /視覺 QA 不適用/)
})

test('mutation：大寫 HTML 非空但沒有 .card 時必紅，不得變成空母體 N/A', (t) => {
  const { result, all } = makeFixture(t, {
    fileName: 'broken.HTML',
    body: '<!doctype html><p>這是非空但壞掉的卡面來源</p>\n',
  })
  assert.equal(result.status, 1, all)
  assert.match(all, /找不到任何 \.card 元素/)
  assert.doesNotMatch(all, /視覺 QA 不適用/)
})

test('editorial intake 原始 HTML 不得混進卡面 QA 母體', (t) => {
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'card-qa-source-exclusion-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  const epDir = path.join(podcastDir, 'ep45')
  fs.mkdirSync(path.join(epDir, 'editorial-intake-sources', 'late-start'), { recursive: true })
  fs.writeFileSync(path.join(epDir, 'card.html'), GOOD_HTML)
  fs.writeFileSync(
    path.join(epDir, 'editorial-intake-sources', 'late-start', 'mops.html'),
    '<!doctype html><p>官方原始頁面，不是卡片</p>\n',
  )

  const result = spawnSync(process.execPath, [gate, 'ep45', '--podcast-dir', podcastDir], {
    cwd: path.dirname(podcastDir),
    encoding: 'utf8',
    timeout: 30_000,
  })
  const all = `${result.stdout}${result.stderr}`
  assert.equal(result.status, 0, all)
  assert.match(all, /卡 HTML 1 份/)
  assert.doesNotMatch(all, /mops\.html/)
})

test('EP50 opt-in browser gate：不可拆短語與數詞量詞跨實際行框時 FAIL，正常同列 PASS', (t) => {
  const { writeAndRun } = makeProseLineBreakFixture(t)

  const question = writeAndRun('真正留下哪<br>條線？')
  assert.equal(question.result.status, 1, question.all)
  assert.match(question.all, /不可拆短語換行[^\n]*哪／條線/u)

  const quantity = writeAndRun('本週共有四<br>件事')
  assert.equal(quantity.result.status, 1, quantity.all)
  assert.match(quantity.all, /數詞量詞拆行[^\n]*四／件/u)

  const adverb = writeAndRun('真正風險仍<br>在')
  assert.equal(adverb.result.status, 1, adverb.all)
  assert.match(adverb.all, /不可拆短語換行[^\n]*仍／在/u)

  const normal = writeAndRun('真正留下哪條線？本週共有四件事，風險仍在。')
  assert.equal(normal.result.status, 0, normal.all)
  assert.match(normal.all, /壞斷行 gate 實測 prose 1 塊/u)
  assert.match(normal.all, /PASS: 所有卡面通過視覺 QA/u)
})
