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
