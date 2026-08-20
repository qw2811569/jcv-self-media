import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const toolsDir = path.dirname(fileURLToPath(import.meta.url))
const podcastDir = path.resolve(toolsDir, '..')

// calls-stats 的輸出會被貼進 Notion 當對外命中率。
// 2026-08-21 之前它把不在四詞裡的 verdict 直接丟掉、`total` 照算全部：
// 表上「點名 8」與「0+3+4+0=7」對不起來，而百分比照印，零警告。
function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'calls-stats-'))
  fs.mkdirSync(path.join(root, 'tools'), { recursive: true })
  fs.copyFileSync(path.join(toolsDir, 'calls-stats.mjs'), path.join(root, 'tools/calls-stats.mjs'))
  for (const dir of fs.readdirSync(podcastDir).filter((d) => /^ep\d+$/.test(d))) {
    const src = path.join(podcastDir, dir, 'scoring-population.json')
    if (!fs.existsSync(src)) continue
    fs.mkdirSync(path.join(root, dir), { recursive: true })
    fs.copyFileSync(src, path.join(root, dir, 'scoring-population.json'))
  }
  return root
}

const run = (root) => spawnSync(process.execPath, [path.join(root, 'tools/calls-stats.mjs')], { encoding: 'utf8' })

test('baseline：四詞齊全時照常出表', () => {
  const root = fixture()
  try {
    const result = run(root)
    assert.equal(result.status, 0, result.stderr)
    assert.match(result.stdout, /\| \*\*累計\*\* \|/)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('verdict 不在四詞內 → 非零退出並點名那一列，不得靜默丟掉', () => {
  const root = fixture()
  try {
    const target = path.join(root, 'ep44/scoring-population.json')
    const pop = JSON.parse(fs.readFileSync(target, 'utf8'))
    const victim = pop.items.find((item) => item.verdict === '失準')
    assert.ok(victim, 'fixture 需要至少一筆失準')
    victim.verdict = 'data_pending'
    fs.writeFileSync(target, `${JSON.stringify(pop, null, 2)}\n`)

    const result = run(root)
    assert.equal(result.status, 1, result.stdout)
    assert.match(result.stderr, /verdict 不在四詞/)
    assert.match(result.stderr, /verdict="data_pending"/)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})
