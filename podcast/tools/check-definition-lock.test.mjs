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
  fs.mkdirSync(path.join(root, 'podcast/tools/lib'), { recursive: true })
  fs.copyFileSync(
    path.join(toolsDir, 'lib/episode-contract.mjs'),
    path.join(root, 'podcast/tools/lib/episode-contract.mjs'),
  )
  fs.copyFileSync(
    path.join(toolsDir, 'episode-types.json'),
    path.join(root, 'podcast/tools/episode-types.json'),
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

test('EP48 price_window 與 registry authority 同時被刪／改也必須 fail-closed', () => {
  const attacks = [{
    name: 'slot_type 改成 wed',
    mutateRegistry: (registry) => { registry.episodes.ep48.slot_type = 'wed' },
  }, {
    name: '刪 registry entry',
    mutateRegistry: (registry) => { delete registry.episodes.ep48 },
  }, {
    name: '刪整份 registry',
    removeRegistry: true,
  }]
  for (const attack of attacks) {
    const fx = fixture('ep48', ['ep46'])
    try {
      const lockPath = path.join(fx.podcastDir, 'ep48/definition-lock.json')
      const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'))
      delete lock.price_window
      fs.writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`)

      const registryPath = path.join(fx.podcastDir, 'episode-registry.json')
      if (attack.removeRegistry) {
        fs.unlinkSync(registryPath)
      } else {
        const registry = JSON.parse(fs.readFileSync(registryPath, 'utf8'))
        attack.mutateRegistry(registry)
        fs.writeFileSync(registryPath, `${JSON.stringify(registry, null, 2)}\n`)
      }

      const result = run(fx)
      assert.equal(result.status, 1, `${attack.name}\n${result.stdout}\n${result.stderr}`)
      assert.match(result.stderr, /episode registry contract 不合法/)
    } finally {
      fs.rmSync(fx.root, { recursive: true, force: true })
    }
  }
})

test('EP48 registry 改 slot 並補合法 exception 仍不能關掉 typed price_window', () => {
  const fx = fixture('ep48', ['ep46'])
  try {
    const lockPath = path.join(fx.podcastDir, 'ep48/definition-lock.json')
    const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'))
    delete lock.price_window
    fs.writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`)

    const registryPath = path.join(fx.podcastDir, 'episode-registry.json')
    const registry = JSON.parse(fs.readFileSync(registryPath, 'utf8'))
    registry.episodes.ep48.slot_type = 'wed'
    registry.episodes.ep48.exception = {
      reason: 'hostile fixture：驗證 slot 自述不能關掉 EP48 typed reveal hard wall',
      original_slot: 'fri-2026-08-21',
      replaces: 'wed-2026-08-21',
      counts_as_episode: true,
      next_normal_slot: 'fri-2026-08-28',
    }
    fs.writeFileSync(registryPath, `${JSON.stringify(registry, null, 2)}\n`)

    const result = run(fx)
    assert.equal(result.status, 1, result.stdout)
    assert.match(result.stderr, /price_window 缺.*不得刪宣告降級/)
  } finally {
    fs.rmSync(fx.root, { recursive: true, force: true })
  }
})
