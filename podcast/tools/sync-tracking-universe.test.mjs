import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

const TOOL = path.join(import.meta.dirname, 'sync-tracking-universe.mjs')

function fixture(t) {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'tracking-snapshot-'))
  t.after(() => fs.rmSync(workspace, { recursive: true, force: true }))
  const podcastDir = path.join(workspace, 'docs/self-media/podcast')
  const source = path.join(workspace, 'docs/podcast/tracking-universe.md')
  fs.mkdirSync(path.dirname(source), { recursive: true })
  fs.mkdirSync(podcastDir, { recursive: true })
  fs.writeFileSync(source, `---
universe_version: 2026-07-27.002
last_updated: 2026-09-02T15:00:00+08:00
content_hash: ${'a'.repeat(64)}
---

# Tracking Universe
`)
  return { podcastDir, source }
}

function run(podcastDir, mode) {
  return spawnSync(process.execPath, [
    TOOL,
    mode,
    '--podcast-dir', podcastDir,
  ], { encoding: 'utf8' })
}

test('folder-local snapshot 保存外層 canonical provenance 且 current check PASS', (t) => {
  const fx = fixture(t)
  const written = run(fx.podcastDir, '--write')
  assert.equal(written.status, 0, `${written.stdout}${written.stderr}`)
  const snapshot = JSON.parse(fs.readFileSync(
    path.join(fx.podcastDir, 'data/cowork/tracking-universe.snapshot.json'),
    'utf8',
  ))
  assert.equal(snapshot.source.path, '../../podcast/tracking-universe.md')
  assert.match(snapshot.source.sha256, /^[a-f0-9]{64}$/u)
  assert.ok(snapshot.source.bytes > 0)
  assert.match(snapshot.markdown, /# Tracking Universe/u)

  const checked = run(fx.podcastDir, '--check')
  assert.equal(checked.status, 0, `${checked.stdout}${checked.stderr}`)
  assert.match(checked.stdout, /TRACKING_UNIVERSE_SNAPSHOT_PASS/u)
})

test('canonical source 漂移後舊 snapshot BLOCK', (t) => {
  const fx = fixture(t)
  assert.equal(run(fx.podcastDir, '--write').status, 0)
  fs.appendFileSync(fx.source, '\nDRIFT\n')
  const checked = run(fx.podcastDir, '--check')
  assert.equal(checked.status, 1)
  assert.match(checked.stderr, /snapshot 已漂移/u)
})

// ---- consumer（Cowork VM）讀法：只驗 folder-local snapshot，不讀掛載外 ----
// 2026-09-09 EP53 真 Cowork：VM 只掛 podcast 一個資料夾，`../../podcast/tracking-universe.md` ENOENT。
// producer 的 --check／--write 在那個形狀必須維持紅；consumer 的 --check-bound 必須綠，且不改寫 snapshot。

const SNAPSHOT_RELATIVE = 'data/cowork/tracking-universe.snapshot.json'

function snapshotFile(fx) {
  return path.join(fx.podcastDir, SNAPSHOT_RELATIVE)
}

function fileState(file) {
  const stats = fs.statSync(file, { bigint: true })
  return {
    size: stats.size,
    mtimeNs: stats.mtimeNs,
    sha256: crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'),
  }
}

function removeCanonical(fx) {
  fs.rmSync(path.dirname(fx.source), { recursive: true, force: true })
  assert.equal(fs.existsSync(fx.source), false)
}

function rewriteSnapshot(fx, mutate) {
  const snapshot = JSON.parse(fs.readFileSync(snapshotFile(fx), 'utf8'))
  mutate(snapshot)
  fs.writeFileSync(snapshotFile(fx), `${JSON.stringify(snapshot, null, 2)}\n`)
}

// 只重算 bytes／sha256、不碰頂層 metadata：證明 frontmatter gate 獨立於 sha gate，不是同一道檢查的兩個名字。
function resign(snapshot) {
  const bytes = Buffer.from(snapshot.markdown, 'utf8')
  snapshot.source.bytes = bytes.length
  snapshot.source.sha256 = crypto.createHash('sha256').update(bytes).digest('hex')
}

test('consumer：外層 canonical 移除後 --check-bound PASS，--check（producer）仍 BLOCK，snapshot 不被改寫', (t) => {
  const fx = fixture(t)
  assert.equal(run(fx.podcastDir, '--write').status, 0)
  const before = fileState(snapshotFile(fx))
  removeCanonical(fx)
  const bound = run(fx.podcastDir, '--check-bound')
  assert.equal(bound.status, 0, `${bound.stdout}${bound.stderr}`)
  assert.match(bound.stdout, /^TRACKING_UNIVERSE_SNAPSHOT_BOUND_PASS version=2026-07-27\.002 source_sha256=[a-f0-9]{64} path=data\/cowork\/tracking-universe\.snapshot\.json$/mu)
  const producer = run(fx.podcastDir, '--check')
  assert.equal(producer.status, 1)
  assert.match(producer.stderr, /TRACKING_UNIVERSE_SNAPSHOT_BLOCKED tracking universe canonical source 缺檔/u)
  const producerWrite = run(fx.podcastDir, '--write')
  assert.equal(producerWrite.status, 1)
  assert.match(producerWrite.stderr, /canonical source 缺檔/u)
  assert.deepEqual(fileState(snapshotFile(fx)), before)
})

test('consumer：Cowork VM 掛載形狀（<vm>/mnt/podcast，無 docs 上層）下 --check-bound PASS、--check BLOCK 指到掛載外路徑', (t) => {
  const fx = fixture(t)
  assert.equal(run(fx.podcastDir, '--write').status, 0)
  const vm = fs.mkdtempSync(path.join(os.tmpdir(), 'tracking-vm-'))
  t.after(() => fs.rmSync(vm, { recursive: true, force: true }))
  const mounted = path.join(vm, 'mnt', 'podcast')
  fs.mkdirSync(path.dirname(mounted), { recursive: true })
  fs.renameSync(fx.podcastDir, mounted)
  fs.rmSync(path.resolve(fx.podcastDir, '../../..'), { recursive: true, force: true })
  const outside = path.resolve(mounted, '../../podcast/tracking-universe.md')
  assert.equal(outside, path.join(vm, 'podcast', 'tracking-universe.md'))
  assert.equal(fs.existsSync(outside), false)
  const bound = run(mounted, '--check-bound')
  assert.equal(bound.status, 0, `${bound.stdout}${bound.stderr}`)
  const producer = run(mounted, '--check')
  assert.equal(producer.status, 1)
  assert.ok(producer.stderr.includes(`canonical source 缺檔：${outside}`), producer.stderr)
})

const SNAPSHOT_MUTATIONS = [
  ['markdown 尾端追加內容', (s) => { s.markdown += '\nDRIFT\n' }, /source\.bytes 與 markdown 不符/u],
  ['markdown 同長度改字', (s) => { s.markdown = s.markdown.replace('Tracking', 'Trucking') }, /source\.sha256 與 markdown 不符/u],
  ['source.bytes 改值', (s) => { s.source.bytes += 1 }, /source\.bytes 與 markdown 不符/u],
  ['source.sha256 改值', (s) => { s.source.sha256 = 'b'.repeat(64) }, /source\.sha256 與 markdown 不符/u],
  ['source.path 指向掛載內別的檔', (s) => { s.source.path = 'tracking-universe.md' }, /source\.path 不是 canonical 相對路徑/u],
  ['頂層 universe_version 與 frontmatter 不符', (s) => { s.universe_version = '2026-09-09.001' }, /universe_version 與 markdown frontmatter 不符/u],
  ['頂層 last_updated 與 frontmatter 不符', (s) => { s.last_updated = '2026-09-09T15:00:00+08:00' }, /last_updated 與 markdown frontmatter 不符/u],
  ['頂層 content_hash 與 frontmatter 不符', (s) => { s.content_hash = 'c'.repeat(64) }, /content_hash 與 markdown frontmatter 不符/u],
  ['frontmatter 改版本並重簽 sha／bytes，頂層未跟', (s) => {
    s.markdown = s.markdown.replace('universe_version: 2026-07-27.002', 'universe_version: 2026-09-09.001')
    resign(s)
  }, /universe_version 與 markdown frontmatter 不符/u],
  ['frontmatter 整段拿掉並重簽', (s) => { s.markdown = '# Tracking Universe\n'; resign(s) }, /缺 YAML frontmatter/u],
  ['多一個頂層欄位', (s) => { s.note = 'hand edited' }, /欄位集合不符/u],
  ['少一個頂層欄位', (s) => { delete s.last_updated }, /欄位集合不符/u],
  ['source 多一個欄位', (s) => { s.source.mtime = 1 }, /source 欄位集合不符/u],
  ['schema_version 改值', (s) => { s.schema_version = 'cowork-tracking-universe-snapshot/v0' }, /schema_version 不符/u],
  ['markdown 清空並重簽', (s) => { s.markdown = ''; resign(s) }, /markdown 不得為空/u],
]

for (const [label, mutate, expected] of SNAPSHOT_MUTATIONS) {
  test(`consumer negative：${label} → --check-bound BLOCK`, (t) => {
    const fx = fixture(t)
    assert.equal(run(fx.podcastDir, '--write').status, 0)
    removeCanonical(fx)
    assert.equal(run(fx.podcastDir, '--check-bound').status, 0)
    rewriteSnapshot(fx, mutate)
    const checked = run(fx.podcastDir, '--check-bound')
    assert.equal(checked.status, 1, `${checked.stdout}${checked.stderr}`)
    assert.match(checked.stderr, /^TRACKING_UNIVERSE_SNAPSHOT_BLOCKED /u)
    assert.match(checked.stderr, expected)
  })
}

test('consumer negative：snapshot 是 symlink、realpath 越出 podcast root、缺檔或非 JSON 都 BLOCK；還原原 bytes 才回綠', (t) => {
  const fx = fixture(t)
  assert.equal(run(fx.podcastDir, '--write').status, 0)
  removeCanonical(fx)
  const target = snapshotFile(fx)
  const original = fs.readFileSync(target)
  const outside = path.join(path.dirname(fx.podcastDir), 'outside')
  fs.mkdirSync(outside, { recursive: true })
  const outsideCopy = path.join(outside, 'tracking-universe.snapshot.json')
  fs.writeFileSync(outsideCopy, original)

  fs.unlinkSync(target)
  fs.symlinkSync(outsideCopy, target)
  let checked = run(fx.podcastDir, '--check-bound')
  assert.equal(checked.status, 1)
  assert.match(checked.stderr, /folder-local snapshot 必須是 regular file 且不得為 symlink/u)

  // 目錄是 symlink：檔本身是 regular file，但 realpath 落在 root 外——內容完全相同也不收
  fs.unlinkSync(target)
  fs.rmdirSync(path.dirname(target))
  fs.symlinkSync(outside, path.dirname(target))
  checked = run(fx.podcastDir, '--check-bound')
  assert.equal(checked.status, 1)
  assert.match(checked.stderr, /realpath 越出 podcast root/u)
  fs.unlinkSync(path.dirname(target))
  fs.mkdirSync(path.dirname(target), { recursive: true })

  checked = run(fx.podcastDir, '--check-bound')
  assert.equal(checked.status, 1)
  assert.match(checked.stderr, /folder-local snapshot 缺檔/u)

  fs.writeFileSync(target, '{not json')
  checked = run(fx.podcastDir, '--check-bound')
  assert.equal(checked.status, 1)
  assert.match(checked.stderr, /JSON 解析失敗/u)

  fs.writeFileSync(target, original)
  assert.equal(run(fx.podcastDir, '--check-bound').status, 0)
})

test('CLI：--check-bound 與 --check／--write 互斥；沒有模式就 BLOCK', (t) => {
  const fx = fixture(t)
  const both = spawnSync(process.execPath, [TOOL, '--check', '--check-bound', '--podcast-dir', fx.podcastDir], { encoding: 'utf8' })
  assert.equal(both.status, 1)
  assert.match(both.stderr, /只能擇一/u)
  const none = spawnSync(process.execPath, [TOOL, '--podcast-dir', fx.podcastDir], { encoding: 'utf8' })
  assert.equal(none.status, 1)
  assert.match(none.stderr, /必須指定 --write、--check 或 --check-bound/u)
})
