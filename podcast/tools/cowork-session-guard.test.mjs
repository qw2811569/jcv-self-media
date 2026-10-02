import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { acquireGuard, releaseGuard } from './cowork-session-guard.mjs'

const GUARD = path.join(import.meta.dirname, 'cowork-session-guard.mjs')

test('2026-09-18 起週五顯式擋 Cowork CLI，Code 主筆與机械採用仍使用同一把真 guard', t => {
  const root = makeFixture()
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const registry = JSON.parse(fs.readFileSync(path.join(root, 'episode-registry.json')))
  Object.assign(registry.episodes.ep51, { slot_type: 'fri', air_date: '2026-09-18' })
  fs.writeFileSync(path.join(root, 'episode-registry.json'), JSON.stringify(registry))
  const cowork = run(['--episode', 'ep51', '--acquire', '--podcast-dir', root])
  assert.equal(cowork.status, 1)
  assert.match(cowork.stderr, /AUTHOR_ROLE_BLOCKED/u)
  assert.match(cowork.stderr, /週五主筆/u)
  assert.equal(fs.existsSync(lockDirFor(root, 'ep51')), false)
  const cli = run(['--episode', 'ep51', '--acquire', '--actor', 'claude-code', '--podcast-dir', root])
  assert.equal(cli.status, 0, cli.stderr)
  const token = cli.stdout.match(/token=(\S+)/u)[1]
  assert.throws(() => acquireGuard({ podcastDirArg: root, episodeArg: 'ep51' }), /BUSY/u)
  releaseGuard({ podcastDirArg: root, episodeArg: 'ep51', token })
})

test('2026-09-23 起週三也擋 Cowork CLI；Artifact 是後置 lane，不再讓 VM 佔寫入鎖', t => {
  const root = makeFixture()
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const registry = JSON.parse(fs.readFileSync(path.join(root, 'episode-registry.json')))
  Object.assign(registry.episodes.ep51, { slot_type: 'wed', air_date: '2026-09-23' })
  fs.writeFileSync(path.join(root, 'episode-registry.json'), JSON.stringify(registry))
  const cowork = run(['--episode', 'ep51', '--acquire', '--podcast-dir', root])
  assert.equal(cowork.status, 1)
  assert.match(cowork.stderr, /AUTHOR_ROLE_BLOCKED/u)
  assert.match(cowork.stderr, /週三主筆/u)
  assert.equal(fs.existsSync(lockDirFor(root, 'ep51')), false)
  const cli = run(['--episode', 'ep51', '--acquire', '--actor', 'claude-code', '--podcast-dir', root])
  assert.equal(cli.status, 0, cli.stderr)
  const token = cli.stdout.match(/token=(\S+)/u)[1]
  releaseGuard({ podcastDirArg: root, episodeArg: 'ep51', token })
})

function makeFixture({ status = 'in_production' } = {}) {
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'cowork-guard-'))
  fs.mkdirSync(path.join(root, 'ep51', 'cowork'), { recursive: true })
  fs.mkdirSync(path.join(root, 'ep52', 'cowork'), { recursive: true })
  fs.writeFileSync(path.join(root, 'episode-registry.json'), JSON.stringify({
    active_episode: 'ep51',
    episodes: {
      ep51: { status },
      ep52: { status },
    },
  }))
  return root
}

function run(args, opts = {}) {
  return spawnSync(process.execPath, [GUARD, ...args], { encoding: 'utf8', ...opts })
}

function lockDirFor(root, episode) {
  return path.join(root, episode, 'cowork', '.session-lock')
}

function acquireOk(root, episode = 'ep51') {
  const child = run(['--episode', episode, '--acquire', '--podcast-dir', root])
  assert.equal(child.status, 0, child.stderr)
  const match = child.stdout.match(/token=(\S+)/u)
  assert.ok(match, child.stdout)
  return match[1]
}

test('acquire 成功印出解析後集數、token 與 lock 路徑；guard 落地成目錄＋owner 檔', (t) => {
  const root = makeFixture()
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const token = acquireOk(root, 'ep51')
  const lockDir = lockDirFor(root, 'ep51')
  assert.ok(fs.lstatSync(lockDir).isDirectory())
  assert.equal(fs.readFileSync(path.join(lockDir, 'owner'), 'utf8'), token)
})

test('--episode auto 解析成 registry.active_episode', (t) => {
  const root = makeFixture()
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const child = run(['--episode', 'auto', '--acquire', '--podcast-dir', root])
  assert.equal(child.status, 0, child.stderr)
  assert.match(child.stdout, /COWORK_SESSION_GUARD_ACQUIRED ep51 /u)
})

test('真 child-process 兩次搶同一集：先到者拿到 lock，後到者 BUSY 且完全沒寫任何東西', (t) => {
  const root = makeFixture()
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const first = run(['--episode', 'ep51', '--acquire', '--podcast-dir', root])
  assert.equal(first.status, 0, first.stderr)
  const token1 = first.stdout.match(/token=(\S+)/u)[1]

  // 先到者的 process 已經結束（first 是 spawnSync，已 exit）——guard 仍留在磁碟，
  // 證明 guard 靠檔案持有，不是靠 process 存活。
  const lockDir = lockDirFor(root, 'ep51')
  const ownerPath = path.join(lockDir, 'owner')
  assert.equal(fs.readFileSync(ownerPath, 'utf8'), token1)

  const second = run(['--episode', 'ep51', '--acquire', '--podcast-dir', root])
  assert.notEqual(second.status, 0)
  assert.match(second.stderr, /COWORK_SESSION_GUARD_BLOCKED BUSY/u)
  assert.equal(second.stdout, '') // loser 沒有任何輸出寫成功訊息
  // owner 內容原封不動，代表 loser 沒有動過 guard 任何一個 byte
  assert.equal(fs.readFileSync(ownerPath, 'utf8'), token1)
})

test('錯 token 不能 release：lock 原封不動', (t) => {
  const root = makeFixture()
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const token = acquireOk(root, 'ep51')
  const lockDir = lockDirFor(root, 'ep51')
  const child = run(['--episode', 'ep51', '--release', '--token', 'not-the-real-token', '--podcast-dir', root])
  assert.notEqual(child.status, 0)
  assert.match(child.stderr, /token 不符/u)
  assert.ok(fs.lstatSync(lockDir).isDirectory())
  assert.equal(fs.readFileSync(path.join(lockDir, 'owner'), 'utf8'), token)
})

test('對的 token release 成功後才能重新 acquire', (t) => {
  const root = makeFixture()
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const token = acquireOk(root, 'ep51')
  const lockDir = lockDirFor(root, 'ep51')
  const release = run(['--episode', 'ep51', '--release', '--token', token, '--podcast-dir', root])
  assert.equal(release.status, 0, release.stderr)
  assert.equal(fs.existsSync(lockDir), false)
  const reacquire = run(['--episode', 'ep51', '--acquire', '--podcast-dir', root])
  assert.equal(reacquire.status, 0, reacquire.stderr)
})

test('guard 內有非預期內容時拒絕 release，連 owner 都保留', (t) => {
  const root = makeFixture()
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const token = acquireOk(root)
  const lockDir = lockDirFor(root, 'ep51')
  fs.writeFileSync(path.join(lockDir, 'unexpected'), 'preserve me')
  const child = run(['--episode', 'ep51', '--release', '--token', token, '--podcast-dir', root])
  assert.notEqual(child.status, 0)
  assert.match(child.stderr, /非預期內容/u)
  assert.equal(fs.readFileSync(path.join(lockDir, 'owner'), 'utf8'), token)
  assert.equal(fs.readFileSync(path.join(lockDir, 'unexpected'), 'utf8'), 'preserve me')
})

test('episode／cowork 任一段是 symlink 直接拒絕，不建立 guard', (t) => {
  const root = makeFixture()
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const realCowork = path.join(root, 'ep51', 'cowork')
  fs.rmSync(realCowork, { recursive: true, force: true })
  const elsewhere = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'cowork-guard-elsewhere-'))
  fs.symlinkSync(elsewhere, realCowork)
  t.after(() => fs.rmSync(elsewhere, { recursive: true, force: true }))
  const child = run(['--episode', 'ep51', '--acquire', '--podcast-dir', root])
  assert.notEqual(child.status, 0)
  assert.match(child.stderr, /cowork 不得為 symlink/u)
  assert.equal(fs.readdirSync(elsewhere).length, 0) // 拒絕之後沒有任何東西被寫進去
})

test('registry status 不是 planned／in_production 就拒絕 acquire', (t) => {
  const root = makeFixture({ status: 'published' })
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const child = run(['--episode', 'ep51', '--acquire', '--podcast-dir', root])
  assert.notEqual(child.status, 0)
  assert.match(child.stderr, /status=published/u)
})

test('缺 episode 目錄不自動建立，直接拒絕', (t) => {
  const root = makeFixture()
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.rmSync(path.join(root, 'ep52'), { recursive: true, force: true })
  const child = run(['--episode', 'ep52', '--acquire', '--podcast-dir', root])
  assert.notEqual(child.status, 0)
  assert.match(child.stderr, /episode 目錄不存在/u)
  assert.equal(fs.existsSync(path.join(root, 'ep52')), false)
})

test('malformed args 一律 exit 2，不接觸磁碟', (t) => {
  const root = makeFixture()
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const cases = [
    ['--podcast-dir', root], // 缺 --episode 與 --acquire/--release
    ['--episode', 'ep51', '--podcast-dir', root], // 缺 --acquire/--release
    ['--episode', 'ep51', '--acquire', '--release', '--podcast-dir', root], // 兩者都給
    ['--episode', 'ep51', '--release', '--podcast-dir', root], // release 缺 --token
    ['--episode', 'ep51', '--acquire', '--episode', 'ep52', '--podcast-dir', root], // 重複旗標
    ['--episode', 'ep51', '--acquire', '--bogus', 'x', '--podcast-dir', root], // 未知參數
    ['--episode', 'ep51', '--acquire', '--token', 'foreign', '--podcast-dir', root],
    ['--episode', 'auto', '--release', '--token', 't', '--podcast-dir', root], // release 不准 auto
  ]
  for (const args of cases) {
    const child = run(args)
    assert.equal(child.status, 2, `${JSON.stringify(args)} -> stderr=${child.stderr}`)
  }
  assert.equal(fs.existsSync(lockDirFor(root, 'ep51')), false)
  assert.equal(fs.existsSync(lockDirFor(root, 'ep52')), false)
})

test('rollover 後 release 只認明確 --episode，不受 registry.active_episode 改變影響', (t) => {
  const root = makeFixture()
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const token = acquireOk(root, 'ep51')
  // 模擬 rollover：active_episode 換成 ep52，ep51 甚至整條 entry 都拔掉。
  fs.writeFileSync(path.join(root, 'episode-registry.json'), JSON.stringify({
    active_episode: 'ep52',
    episodes: { ep52: { status: 'in_production' } },
  }))
  const release = run(['--episode', 'ep51', '--release', '--token', token, '--podcast-dir', root])
  assert.equal(release.status, 0, release.stderr)
  assert.equal(fs.existsSync(lockDirFor(root, 'ep51')), false)
})

test('podcast-dir 走 symlink alias（模擬 macOS /tmp）跟走真實路徑是同一把 guard', (t) => {
  const real = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'cowork-guard-real-'))
  t.after(() => fs.rmSync(real, { recursive: true, force: true }))
  fs.mkdirSync(path.join(real, 'ep51', 'cowork'), { recursive: true })
  fs.writeFileSync(path.join(real, 'episode-registry.json'), JSON.stringify({
    active_episode: 'ep51',
    episodes: { ep51: { status: 'in_production' } },
  }))
  const parent = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'cowork-guard-alias-'))
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }))
  const alias = path.join(parent, 'alias-to-real')
  fs.symlinkSync(real, alias)

  const first = run(['--episode', 'ep51', '--acquire', '--podcast-dir', alias])
  assert.equal(first.status, 0, first.stderr)
  // lock 實際落在真實路徑下，不是 alias 底下另開一份
  assert.ok(fs.lstatSync(lockDirFor(real, 'ep51')).isDirectory())

  const second = run(['--episode', 'ep51', '--acquire', '--podcast-dir', real])
  assert.notEqual(second.status, 0)
  assert.match(second.stderr, /BUSY/u)
})

// ── release 不刪東西（Cowork 掛載層對 unlink 一律 EPERM）─────────────────────────
// 下面這組直接 in-process 呼叫 acquire/release，因為要換掉 fs 的刪除入口與 rename
// 才驗得到「完全沒有刪除也能 release」與 rename 期間被搶的處置；child-process 進不去。

const RELEASED_DIRNAME = '.session-lock-released'

function releasedDirFor(root, episode, token) {
  return path.join(root, episode, 'cowork', RELEASED_DIRNAME, token)
}

// 把所有刪除入口換成「一律 EPERM 並記一筆」，重現 Cowork 那個掛載：它連自己剛建的
// 零位元檔都 unlink 不掉，但可以 rename。呼叫次數就是「這條路徑沒有刪任何東西」的證據。
function withDeletionsForbidden(fn) {
  const names = ['unlinkSync', 'rmdirSync', 'rmSync', 'unlink', 'rmdir', 'rm']
  const original = new Map(names.map((name) => [name, fs[name]]))
  const calls = []
  for (const name of names) {
    fs[name] = (...args) => {
      calls.push(`${name}(${String(args[0])})`)
      const error = new Error(`EPERM: operation not permitted, ${name}`)
      error.code = 'EPERM'
      throw error
    }
  }
  try {
    return fn(calls)
  } finally {
    for (const [name, impl] of original) fs[name] = impl
  }
}

function withRenamePatch(patch, fn) {
  const original = fs.renameSync
  fs.renameSync = patch(original)
  try {
    return fn()
  } finally {
    fs.renameSync = original
  }
}

test('掛載層對所有刪除回 EPERM 時，release 照樣完成：全程零刪除呼叫，舊 owner 原樣封存，新 writer 拿得到', (t) => {
  const root = makeFixture()
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const lockDir = lockDirFor(root, 'ep51')
  const first = acquireGuard({ podcastDirArg: root, episodeArg: 'ep51' })

  withDeletionsForbidden((deletionCalls) => {
    const released = releaseGuard({ podcastDirArg: root, episodeArg: 'ep51', token: first.token })
    assert.equal(released.alreadyArchived, false)
    assert.equal(released.archiveDir, releasedDirFor(root, 'ep51', first.token))
    assert.equal(fs.existsSync(lockDir), false)
    assert.equal(fs.readFileSync(path.join(released.archiveDir, 'owner'), 'utf8'), first.token)

    const second = acquireGuard({ podcastDirArg: root, episodeArg: 'ep51' })
    assert.notEqual(second.token, first.token)
    assert.equal(fs.readFileSync(path.join(lockDir, 'owner'), 'utf8'), second.token)
    // 新 writer 進來之後，舊 owner 紀錄還在原地
    assert.equal(fs.readFileSync(path.join(released.archiveDir, 'owner'), 'utf8'), first.token)
    assert.deepEqual(deletionCalls, [], 'release/acquire 全程不得呼叫任何刪除 API')
  })
})

test('舊 token 在新 writer 進場後再 release 一次：owner 比對就擋下，新 writer 的 guard 沒被動', (t) => {
  const root = makeFixture()
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const lockDir = lockDirFor(root, 'ep51')
  const first = acquireGuard({ podcastDirArg: root, episodeArg: 'ep51' })
  releaseGuard({ podcastDirArg: root, episodeArg: 'ep51', token: first.token })
  const second = acquireGuard({ podcastDirArg: root, episodeArg: 'ep51' })

  assert.throws(
    () => releaseGuard({ podcastDirArg: root, episodeArg: 'ep51', token: first.token }),
    /token 不符/u,
  )
  assert.equal(fs.readFileSync(path.join(lockDir, 'owner'), 'utf8'), second.token)
  assert.equal(fs.readFileSync(path.join(releasedDirFor(root, 'ep51', first.token), 'owner'), 'utf8'), first.token)
})

// 兩個持相同 token 的 release 併發：兩邊都通得過 owner 比對，靠的是「同 token 的封存位置
// 只能被佔一次」。下面兩支把 P1 的完整 release＋新 writer acquire 插進 P2 的兩個不同時點，
// 證明先擋在 stat、擋不住時 rename 本身也會擋。
function interleaveDuring(hookName, interleave, fn) {
  const original = fs[hookName]
  let fired = false
  fs[hookName] = (...args) => {
    if (!fired) {
      fired = true
      interleave()
    }
    return original.apply(fs, args)
  }
  try {
    return fn()
  } finally {
    fs[hookName] = original
  }
}

test('相同 token 併發 release（P1 在 P2 讀完 owner 之後才完成）：P2 停在封存已存在，不碰新 writer', (t) => {
  const root = makeFixture()
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const lockDir = lockDirFor(root, 'ep51')
  const first = acquireGuard({ podcastDirArg: root, episodeArg: 'ep51' })
  let newWriter = null

  // readdirSync 只在 release 讀 lock 內容時被呼叫，位置正好在 owner 比對之後、rename 之前
  interleaveDuring('readdirSync', () => {
    releaseGuard({ podcastDirArg: root, episodeArg: 'ep51', token: first.token })
    newWriter = acquireGuard({ podcastDirArg: root, episodeArg: 'ep51' })
  }, () => {
    assert.throws(
      () => releaseGuard({ podcastDirArg: root, episodeArg: 'ep51', token: first.token }),
      /封存已存在/u,
    )
  })

  assert.ok(newWriter)
  assert.equal(fs.readFileSync(path.join(lockDir, 'owner'), 'utf8'), newWriter.token)
  assert.equal(fs.readFileSync(path.join(releasedDirFor(root, 'ep51', first.token), 'owner'), 'utf8'), first.token)
})

test('相同 token 併發 release（P1 晚到 P2 的 stat 之後）：rename 本身就搬不動，新 writer 的 guard 完好', (t) => {
  const root = makeFixture()
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const lockDir = lockDirFor(root, 'ep51')
  const first = acquireGuard({ podcastDirArg: root, episodeArg: 'ep51' })
  let newWriter = null

  interleaveDuring('renameSync', () => {
    releaseGuard({ podcastDirArg: root, episodeArg: 'ep51', token: first.token })
    newWriter = acquireGuard({ podcastDirArg: root, episodeArg: 'ep51' })
  }, () => {
    assert.throws(
      () => releaseGuard({ podcastDirArg: root, episodeArg: 'ep51', token: first.token }),
      /rename 失敗，lock 未被搬動/u,
    )
  })

  assert.ok(newWriter)
  assert.equal(fs.readFileSync(path.join(lockDir, 'owner'), 'utf8'), newWriter.token)
  assert.equal(fs.readFileSync(path.join(releasedDirFor(root, 'ep51', first.token), 'owner'), 'utf8'), first.token)
})

test('rename 當下 owner 已被換成別人的：整包原樣搬回，回報失敗而不是成功', (t) => {
  const root = makeFixture()
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const lockDir = lockDirFor(root, 'ep51')
  const first = acquireGuard({ podcastDirArg: root, episodeArg: 'ep51' })
  const intruder = crypto.randomUUID()

  withRenamePatch((originalRename) => {
    let hijacked = false
    return (from, to) => {
      if (!hijacked) {
        hijacked = true
        // 模擬「人工刪 lock → 新 session acquire」剛好卡在 stat 與 rename 之間
        fs.writeFileSync(path.join(lockDir, 'owner'), intruder)
      }
      return originalRename(from, to)
    }
  }, () => {
    assert.throws(
      () => releaseGuard({ podcastDirArg: root, episodeArg: 'ep51', token: first.token }),
      /封存已原樣搬回/u,
    )
  })

  assert.equal(fs.readFileSync(path.join(lockDir, 'owner'), 'utf8'), intruder)
  assert.equal(fs.existsSync(releasedDirFor(root, 'ep51', first.token)), false)
})

test('被搶且搬不回去（lock 位置已被第三方佔住）：明講需人工處置，兩邊原件都還在', (t) => {
  const root = makeFixture()
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const lockDir = lockDirFor(root, 'ep51')
  const first = acquireGuard({ podcastDirArg: root, episodeArg: 'ep51' })
  const intruder = crypto.randomUUID()
  const third = crypto.randomUUID()

  withRenamePatch((originalRename) => {
    let hijacked = false
    return (from, to) => {
      if (hijacked) return originalRename(from, to)
      hijacked = true
      fs.writeFileSync(path.join(lockDir, 'owner'), intruder)
      const result = originalRename(from, to)
      // 還原之前又有人 acquire：目的地變成非空目錄，rename 還原一定失敗
      fs.mkdirSync(lockDir)
      fs.writeFileSync(path.join(lockDir, 'owner'), third)
      return result
    }
  }, () => {
    assert.throws(
      () => releaseGuard({ podcastDirArg: root, episodeArg: 'ep51', token: first.token }),
      /需人工處置/u,
    )
  })

  assert.equal(fs.readFileSync(path.join(lockDir, 'owner'), 'utf8'), third)
  assert.equal(fs.readFileSync(path.join(releasedDirFor(root, 'ep51', first.token), 'owner'), 'utf8'), intruder)
})

test('rename 本身失敗就 fail closed：不回報成功，guard 仍由原 token 持有', (t) => {
  const root = makeFixture()
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const lockDir = lockDirFor(root, 'ep51')
  const first = acquireGuard({ podcastDirArg: root, episodeArg: 'ep51' })

  withRenamePatch(() => () => {
    const error = new Error('EPERM: operation not permitted, rename')
    error.code = 'EPERM'
    throw error
  }, () => {
    assert.throws(
      () => releaseGuard({ podcastDirArg: root, episodeArg: 'ep51', token: first.token }),
      /rename 失敗，lock 未被搬動/u,
    )
  })

  assert.equal(fs.readFileSync(path.join(lockDir, 'owner'), 'utf8'), first.token)
  assert.equal(fs.existsSync(releasedDirFor(root, 'ep51', first.token)), false)
  // 失敗之後 guard 還是被持有：別人搶不到
  assert.throws(() => acquireGuard({ podcastDirArg: root, episodeArg: 'ep51' }), /BUSY/u)
})

test('封存 root 是 symlink 直接拒絕，不往連結目標寫任何東西', (t) => {
  const root = makeFixture()
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const lockDir = lockDirFor(root, 'ep51')
  const first = acquireGuard({ podcastDirArg: root, episodeArg: 'ep51' })
  const elsewhere = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'cowork-guard-released-'))
  t.after(() => fs.rmSync(elsewhere, { recursive: true, force: true }))
  fs.symlinkSync(elsewhere, path.join(root, 'ep51', 'cowork', RELEASED_DIRNAME))

  assert.throws(
    () => releaseGuard({ podcastDirArg: root, episodeArg: 'ep51', token: first.token }),
    /released 封存路徑異常/u,
  )
  assert.equal(fs.readdirSync(elsewhere).length, 0)
  assert.equal(fs.readFileSync(path.join(lockDir, 'owner'), 'utf8'), first.token)
})

test('封存位置已被非預期內容佔住：拒絕 rename，lock 與既有封存都保留', (t) => {
  const root = makeFixture()
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const lockDir = lockDirFor(root, 'ep51')
  const first = acquireGuard({ podcastDirArg: root, episodeArg: 'ep51' })
  const archiveDir = releasedDirFor(root, 'ep51', first.token)
  fs.mkdirSync(archiveDir, { recursive: true })
  fs.writeFileSync(path.join(archiveDir, 'stranger'), 'preserve me')

  assert.throws(
    () => releaseGuard({ podcastDirArg: root, episodeArg: 'ep51', token: first.token }),
    /封存已存在/u,
  )
  assert.equal(fs.readFileSync(path.join(lockDir, 'owner'), 'utf8'), first.token)
  assert.equal(fs.readFileSync(path.join(archiveDir, 'stranger'), 'utf8'), 'preserve me')
  assert.equal(fs.existsSync(path.join(archiveDir, 'owner')), false)
})

test('owner token 形狀不是 guard 產的 UUID 就不當路徑用，拒絕封存且 lock 不動', (t) => {
  const root = makeFixture()
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const lockDir = lockDirFor(root, 'ep51')
  fs.mkdirSync(lockDir)
  fs.writeFileSync(path.join(lockDir, 'owner'), '../../escape')

  const child = run(['--episode', 'ep51', '--release', '--token', '../../escape', '--podcast-dir', root])
  assert.notEqual(child.status, 0)
  assert.match(child.stderr, /不是 guard 產生的 UUID 形狀/u)
  assert.equal(fs.readFileSync(path.join(lockDir, 'owner'), 'utf8'), '../../escape')
  assert.equal(fs.existsSync(path.join(root, 'ep51', 'cowork', RELEASED_DIRNAME)), false)
})

test('CLI：release 印出封存路徑；同 token 再跑一次回報 already-archived 且成功', (t) => {
  const root = makeFixture()
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const token = acquireOk(root, 'ep51')
  const archiveDir = releasedDirFor(root, 'ep51', token)

  const first = run(['--episode', 'ep51', '--release', '--token', token, '--podcast-dir', root])
  assert.equal(first.status, 0, first.stderr)
  assert.match(first.stdout, new RegExp(`archive=${archiveDir.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}`, 'u'))
  assert.doesNotMatch(first.stdout, /already-archived/u)

  const again = run(['--episode', 'ep51', '--release', '--token', token, '--podcast-dir', root])
  assert.equal(again.status, 0, again.stderr)
  assert.match(again.stdout, /already-archived/u)
  assert.equal(fs.readFileSync(path.join(archiveDir, 'owner'), 'utf8'), token)
})

test('lock 不在且沒有本 token 的封存，仍舊照原樣拒絕，不假裝已釋放', (t) => {
  const root = makeFixture()
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const child = run(['--episode', 'ep51', '--release', '--token', crypto.randomUUID(), '--podcast-dir', root])
  assert.notEqual(child.status, 0)
  assert.match(child.stderr, /guard 不存在，無需釋放/u)
})

for (const linkLevel of ['root', 'archive']) {
  test(`already-archived 不接受 ${linkLevel} symlink 偽造成功`, (t) => {
    const root = makeFixture()
    t.after(() => fs.rmSync(root, { recursive: true, force: true }))
    const token = acquireOk(root)
    releaseGuard({ podcastDirArg: root, episodeArg: 'ep51', token })
    const target = linkLevel === 'root'
      ? path.join(root, 'ep51', 'cowork', RELEASED_DIRNAME)
      : releasedDirFor(root, 'ep51', token)
    fs.renameSync(target, `${target}.original`)
    fs.symlinkSync(`${target}.original`, target)
    assert.throws(() => releaseGuard({ podcastDirArg: root, episodeArg: 'ep51', token }), /封存路徑異常/)
  })
}
