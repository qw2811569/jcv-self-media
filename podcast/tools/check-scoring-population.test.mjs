import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const toolsDir = path.dirname(fileURLToPath(import.meta.url))
const podcastDir = path.resolve(toolsDir, '..')

// 這支 gate 在 2026-08-21 之前只驗 items 與 expected_strip 的計數，
// **對外真正印出去的 hit_rate_pct 沒有任何人讀**（實測改成 99.9 仍 PASS）。
// 下面兩支測試就是那顆補上的牙：先確認 baseline 綠，再變異一處讓它紅。
function fixtureFor(ep, alsoCopy = []) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'check-scoring-population-'))
  fs.mkdirSync(path.join(root, 'podcast/tools'), { recursive: true })
  fs.copyFileSync(path.join(toolsDir, 'check-scoring-population.mjs'), path.join(root, 'podcast/tools/check-scoring-population.mjs'))
  // 嚴格數值解析的共用 lib（`Number(null)===0` 那族的唯一定義），checker 匯入它
  fs.mkdirSync(path.join(root, 'podcast/tools/lib'), { recursive: true })
  fs.copyFileSync(path.join(toolsDir, 'lib/strict-number.mjs'), path.join(root, 'podcast/tools/lib/strict-number.mjs'))
  // card_evidence 指向上一集的實體卡檔、母體要反向核對上一集 published-calls，
  // 所以來源集也要整個抄過來——少抄就會量到「卡檔不存在」而不是我們要量的那條規則。
  for (const dirName of [ep, ...alsoCopy]) {
    fs.cpSync(path.join(podcastDir, dirName), path.join(root, 'podcast', dirName), { recursive: true })
  }
  return { root, target: path.join(root, 'podcast', ep, 'scoring-population.json') }
}

function run(target) {
  return spawnSync(process.execPath, [
    path.join(path.dirname(path.dirname(target)), 'tools/check-scoring-population.mjs'),
    target,
  ], { encoding: 'utf8' })
}

test('EP46 母體 baseline 通過', (t) => {
  const fixture = fixtureFor('ep46', ['ep44'])
  t.after(() => fs.rmSync(fixture.root, { recursive: true, force: true }))
  const result = run(fixture.target)
  assert.equal(result.status, 0, result.stderr || result.stdout)
  assert.match(result.stdout, /PASS: 8 items verified/)
})

test('hit_rate_pct 與 items 重算不一致 → BLOCK', (t) => {
  const fixture = fixtureFor('ep46', ['ep44'])
  t.after(() => fs.rmSync(fixture.root, { recursive: true, force: true }))

  const pop = JSON.parse(fs.readFileSync(fixture.target, 'utf8'))
  assert.equal(pop.hit_rate_pct, 60)
  pop.hit_rate_pct = 99.9   // items 一個字都不動
  fs.writeFileSync(fixture.target, `${JSON.stringify(pop, null, 2)}\n`)

  const result = run(fixture.target)
  assert.equal(result.status, 1, result.stdout)
  assert.match(result.stderr, /hit_rate_pct 宣告 99\.9，由 items 重算是 60/)
})
