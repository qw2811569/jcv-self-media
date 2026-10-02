import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

const tool = new URL('./sync-published-registry.py', import.meta.url).pathname
// post-close-trigger 用 /usr/bin/python3（本機 3.9）；測同一支直譯器，才測得到 3.9 的 parsedate 行為。
const python = fs.existsSync('/usr/bin/python3') ? '/usr/bin/python3' : 'python3'

function fixture(t, items) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'podcast-rss-sync-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const registry = {
    schema_version: 1,
    active_episode: 'ep56',
    episodes: {
      ep54: { episode: 54, air_date: '2026-09-11', weekday: 'fri', slot_type: 'fri', previous_published_episode: 'ep53', status: 'in_production', exception: null },
      ep55: { episode: 55, air_date: '2026-09-16', weekday: 'wed', slot_type: 'wed', previous_published_episode: 'ep53', status: 'published', exception: null },
      ep56: { episode: 56, air_date: '2026-09-18', weekday: 'fri', slot_type: 'fri', previous_published_episode: 'ep53', status: 'in_production', exception: null },
    },
  }
  fs.writeFileSync(path.join(dir, 'episode-registry.json'), JSON.stringify(registry, null, 2) + '\n')
  fs.writeFileSync(path.join(dir, 'rss.xml'), `<rss><channel>${items.join('')}</channel></rss>`)
  return { dir, registry, registryFile: path.join(dir, 'episode-registry.json'), rssFile: path.join(dir, 'rss.xml') }
}

function item(number, pubDate = 'Fri, 18 Sep 2026 16:00:00 GMT', enclosure = 'https://cdn.firstory.me/audio.mp3', title = `EP.${number}｜實際已上架`) {
  return `<item><title>${title}</title><guid>guid-${number}</guid><pubDate>${pubDate}</pubDate><enclosure url="${enclosure}" /></item>`
}

function run(fx, action, rssFile = fx.rssFile) {
  return spawnSync(python, [tool, '--podcast-dir', fx.dir, '--rss-file', rssFile, action], { encoding: 'utf8' })
}

test('唯讀 check 與 write：只改 RSS 證實上架那集的 status，其餘 bytes 不動，重跑 NOOP', (t) => {
  const fx = fixture(t, [item(56)])
  const before = fs.readFileSync(fx.registryFile)
  const check = run(fx, '--check')
  assert.equal(check.status, 0, check.stderr)
  assert.equal(JSON.parse(check.stdout).status, 'WOULD_UPDATE')
  assert.deepEqual(fs.readFileSync(fx.registryFile), before)
  const written = run(fx, '--write')
  assert.equal(written.status, 0, written.stderr)
  assert.deepEqual(JSON.parse(written.stdout).marked.map((proof) => proof.episode), ['ep56'])
  // expected 從 fixture 原物件推導，不從工具輸出取：只有 ep56.status 變，格式與 JS 寫出的一致。
  const expected = structuredClone(fx.registry)
  expected.episodes.ep56.status = 'published'
  assert.equal(fs.readFileSync(fx.registryFile, 'utf8'), JSON.stringify(expected, null, 2) + '\n')
  const afterFirst = fs.readFileSync(fx.registryFile)
  const again = run(fx, '--write')
  assert.equal(again.status, 0, again.stderr)
  assert.equal(JSON.parse(again.stdout).status, 'NOOP')
  assert.deepEqual(fs.readFileSync(fx.registryFile), afterFirst)
})

test('台北隔日凌晨上架，UTC 日期仍是 air_date 前一天，不能誤擋', (t) => {
  const fx = fixture(t, [item(56, 'Thu, 17 Sep 2026 16:30:00 GMT')])
  const result = run(fx, '--write')
  assert.equal(result.status, 0, result.stderr)
  assert.equal(JSON.parse(fs.readFileSync(fx.registryFile, 'utf8')).episodes.ep56.status, 'published')
})

test('標題格式不符（EP56 少點）不猜，保持 in_production', (t) => {
  const fx = fixture(t, [item(56, undefined, undefined, 'EP56｜格式不同')])
  const before = fs.readFileSync(fx.registryFile)
  const result = run(fx, '--write')
  assert.equal(result.status, 0, result.stderr)
  assert.equal(JSON.parse(result.stdout).status, 'NOOP')
  assert.deepEqual(fs.readFileSync(fx.registryFile), before)
})

test('內容衝突 exit 2：重複、無 guid、非 URL 音檔、早於播出日、壞日期、未來日期，registry 原樣保留', (t) => {
  const cases = [
    [item(56), item(56)],
    [item(56).replace('<guid>guid-56</guid>', '')],
    [item(56, undefined, 'https:')],
    [item(56, 'Wed, 16 Sep 2026 10:00:00 GMT')],
    [item(56, 'not a date')],
    [item(56, 'Fri, 18 Sep 2099 16:00:00 GMT')],
  ]
  for (const entries of cases) {
    const fx = fixture(t, entries)
    const before = fs.readFileSync(fx.registryFile)
    const result = run(fx, '--write')
    assert.equal(result.status, 2, `${entries.join('')}\n${result.stdout}${result.stderr}`)
    assert.match(result.stderr, /^PUBLISHED_REGISTRY_SYNC_BLOCKED /)
    assert.deepEqual(fs.readFileSync(fx.registryFile), before)
  }
})

test('RSS 讀不到或不是 XML exit 3（UNAVAILABLE），registry 原樣保留', (t) => {
  const fx = fixture(t, [item(56)])
  const before = fs.readFileSync(fx.registryFile)
  const missing = run(fx, '--write', path.join(fx.dir, 'absent.xml'))
  assert.equal(missing.status, 3, missing.stderr)
  assert.match(missing.stderr, /^PUBLISHED_REGISTRY_SYNC_UNAVAILABLE /)
  fs.writeFileSync(fx.rssFile, '<html>502 Bad Gateway')
  const broken = run(fx, '--write')
  assert.equal(broken.status, 3, broken.stderr)
  fs.writeFileSync(fx.rssFile, '<rss><channel></channel></rss>')
  const empty = run(fx, '--write')
  assert.equal(empty.status, 3, empty.stderr)
  assert.deepEqual(fs.readFileSync(fx.registryFile), before)
})

test('--proof 用 /usr/bin/python3 3.9 唯讀驗已 published 的同集，不受 registry status 篩選', (t) => {
  const fx = fixture(t, [item(56)])
  const published = structuredClone(fx.registry)
  published.episodes.ep56.status = 'published'
  fs.writeFileSync(fx.registryFile, JSON.stringify(published, null, 2) + '\n')
  const before = fs.readFileSync(fx.registryFile)
  const result = spawnSync(python, [tool, '--podcast-dir', fx.dir, '--rss-file', fx.rssFile, '--proof', 'ep56'], { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
  const proof = JSON.parse(result.stdout)
  assert.equal(proof.status, 'PROVEN')
  assert.equal(proof.proof.episode, 'ep56')
  assert.equal(proof.proof.pub_date_taipei, '2026-09-19(Sat) 00:00')
  assert.deepEqual(fs.readFileSync(fx.registryFile), before)
})

test('hostile：RSS pubDate 在一小時後，--proof 不得把排程時間當成已上架時間', (t) => {
  const future = new Date()
  future.setUTCHours(future.getUTCHours() + 1)
  const fx = fixture(t, [item(56, future.toUTCString())])
  const before = fs.readFileSync(fx.registryFile)
  const result = spawnSync(python, [tool, '--podcast-dir', fx.dir, '--rss-file', fx.rssFile, '--proof', 'ep56'], { encoding: 'utf8' })
  assert.equal(result.status, 2, `未來 pubDate 被證為已上架：${result.stdout}\n${result.stderr}`)
  assert.deepEqual(fs.readFileSync(fx.registryFile), before)
})

test('reconcile 保留容許晚一天語義，但同一未來 item 不能通過 --proof', (t) => {
  const future = new Date()
  future.setUTCHours(future.getUTCHours() + 1)
  const fx = fixture(t, [item(56, future.toUTCString())])
  const written = run(fx, '--write')
  assert.equal(written.status, 0, written.stderr)
  assert.equal(JSON.parse(written.stdout).status, 'UPDATED')
  assert.equal(JSON.parse(fs.readFileSync(fx.registryFile, 'utf8')).episodes.ep56.status, 'published')
  const beforeProof = fs.readFileSync(fx.registryFile)
  const proof = spawnSync(python, [tool, '--podcast-dir', fx.dir, '--rss-file', fx.rssFile, '--proof', 'ep56'], { encoding: 'utf8' })
  assert.equal(proof.status, 2, `未來 item 竟被證為已上架：${proof.stdout}\n${proof.stderr}`)
  assert.match(proof.stderr, /還沒到，不能證明已上架/u)
  assert.deepEqual(fs.readFileSync(fx.registryFile), beforeProof)
})
