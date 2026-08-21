import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const toolsDir = path.dirname(fileURLToPath(import.meta.url))
const podcastDir = path.resolve(toolsDir, '..')

// `scoring_population.source_episode` 決定「本集要不要正式開獎」。
// 舊版只有 `if (src)`：欄位一消失，底下整段交叉驗全部跳過而仍印 PASS，
// 而 ep-deliverables.check-all 把兩個開獎關卡掛在這個欄位上——
// 於是刪掉它會讓那兩關一起變「不適用＝通過」（Qwen R3 Q-R3-2 實跑 FAIL 13/23 → 12/23）。
function fixture(ep = 'ep46', alsoCopy = ['ep44']) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'check-definition-lock-'))
  fs.mkdirSync(path.join(root, 'podcast/tools'), { recursive: true })
  fs.copyFileSync(
    path.join(toolsDir, 'check-definition-lock.mjs'),
    path.join(root, 'podcast/tools/check-definition-lock.mjs'),
  )
  fs.copyFileSync(
    path.join(podcastDir, 'episode-registry.json'),
    path.join(root, 'podcast/episode-registry.json'),
  )
  for (const dir of [ep, ...alsoCopy]) {
    fs.cpSync(path.join(podcastDir, dir), path.join(root, 'podcast', dir), { recursive: true })
  }
  return { root, podcastDir: path.join(root, 'podcast'), ep }
}

const run = (fx) => spawnSync(
  process.execPath,
  [path.join(fx.podcastDir, 'tools/check-definition-lock.mjs'), fx.ep],
  { encoding: 'utf8' },
)

test('baseline：EP46 定義鎖通過', () => {
  const fx = fixture()
  try {
    const result = run(fx)
    assert.equal(result.status, 0, result.stderr || result.stdout)
    assert.match(result.stdout, /PASS: EP46 定義已鎖/)
  } finally {
    fs.rmSync(fx.root, { recursive: true, force: true })
  }
})

test('刪掉 scoring_population.source_episode → BLOCK，不得靜默跳過整段交叉驗', () => {
  const fx = fixture()
  try {
    const lockPath = path.join(fx.podcastDir, 'ep46/definition-lock.json')
    const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'))
    delete lock.scoring_population.source_episode
    fs.writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`)

    const result = run(fx)
    assert.equal(result.status, 1, result.stdout)
    assert.match(result.stderr, /source_episode 缺/)
    assert.match(result.stderr, /不是「不適用」，是沒驗/)
    assert.doesNotMatch(result.stdout, /PASS: EP46 定義已鎖/)
  } finally {
    fs.rmSync(fx.root, { recursive: true, force: true })
  }
})

test('EP48 Friday 刪掉 price_window → BLOCK，不得把 v3 整鏈降級成 legacy', () => {
  const fx = fixture('ep48', ['ep46'])
  try {
    const lockPath = path.join(fx.podcastDir, 'ep48/definition-lock.json')
    const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'))
    delete lock.price_window
    fs.writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`)

    const result = run(fx)
    assert.equal(result.status, 1, result.stdout)
    assert.match(result.stderr, /price_window 缺.*不得刪宣告降級/)
    assert.doesNotMatch(result.stdout, /PASS: EP48 定義已鎖/)
  } finally {
    fs.rmSync(fx.root, { recursive: true, force: true })
  }
})

test('EP48 Friday 的 price_window.start_expected 必須是真實西元日期', () => {
  const fx = fixture('ep48', ['ep46'])
  try {
    const lockPath = path.join(fx.podcastDir, 'ep48/definition-lock.json')
    const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'))
    lock.price_window.start_expected = '2026-99-99'
    fs.writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`)

    const result = run(fx)
    assert.equal(result.status, 1, result.stdout)
    assert.match(result.stderr, /start_expected 必須是有效 YYYY-MM-DD/)
  } finally {
    fs.rmSync(fx.root, { recursive: true, force: true })
  }
})
