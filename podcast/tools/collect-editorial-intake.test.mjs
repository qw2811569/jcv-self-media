import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import {
  commitPreparedSnapshot,
  marketPackReceiptValidation,
  prepareSnapshotCommit,
  publishPreparedCommit,
  recoverPreparedCommit,
} from './collect-editorial-intake.mjs'
import { lateStartRecordingSessionCandidates } from './lib/editorial-intake.mjs'

test('postclose／late-start 的分層 as-of receipt 必須讀 pack payload，不得依賴 checker exit code', () => {
  const full = { extensions: { recording_freshness: { price_as_of: '2026-08-27', is_fallback: false } } }
  const layered = { extensions: { recording_freshness: { price_as_of: '2026-08-28', is_fallback: true } } }
  assert.equal(marketPackReceiptValidation(full, { passLabel: 'PASS' }), 'PASS')
  assert.equal(
    marketPackReceiptValidation(layered, { passLabel: 'PASS' }),
    'REVIEW_REQUIRED_LAYERED_AS_OF',
  )
  assert.equal(
    marketPackReceiptValidation(layered, { passLabel: 'PASS_FULL_SESSION' }),
    'REVIEW_REQUIRED_LAYERED_AS_OF',
  )
  assert.equal(
    marketPackReceiptValidation(full, { passLabel: 'PASS_FULL_SESSION', airDate: '2026-08-28' }),
    'REVIEW_REQUIRED_FROZEN_AS_OF',
  )
})

test('late-start session 候選來自同週日曆範圍，明示排除 air date 而非天真減一天', () => {
  assert.deepEqual(
    lateStartRecordingSessionCandidates('2026-08-26', '2026-08-28'),
    ['2026-08-24', '2026-08-25', '2026-08-26', '2026-08-27'],
  )
  assert.deepEqual(
    lateStartRecordingSessionCandidates('2026-08-24', '2026-08-26'),
    ['2026-08-24', '2026-08-25'],
  )
})

function fixture(t, phase = 'preclose') {
  const episodeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'editorial-intake-commit-'))
  t.after(() => fs.rmSync(episodeDir, { recursive: true, force: true }))
  const stagingRoot = path.join(episodeDir, '.editorial-intake-staging')
  fs.mkdirSync(stagingRoot)
  const stageDir = fs.mkdtempSync(path.join(stagingRoot, `${phase}-`))
  fs.writeFileSync(path.join(stageDir, 'source.json'), '{"source":true}\n')
  const outputName = {
    'preclose': 'editorial-intake.preclose.json',
    'postclose': 'editorial-intake.postclose-delta.json',
    'late-start': 'editorial-intake.late-start.json',
  }[phase]
  assert.ok(outputName, `unknown phase ${phase}`)
  return {
    episodeDir,
    phase,
    stageDir,
    output: path.join(episodeDir, outputName),
    finalSources: path.join(episodeDir, 'editorial-intake-sources', phase),
    payload: { schema_version: `test/${phase}`, phase },
  }
}

test('prepared commit 正常完成時 canonical JSON 與 source snapshot 一起可見', (t) => {
  const fx = fixture(t)
  commitPreparedSnapshot(fx)

  assert.deepEqual(JSON.parse(fs.readFileSync(fx.output, 'utf8')), fx.payload)
  assert.equal(fs.existsSync(path.join(fx.finalSources, 'source.json')), true)
  assert.equal(fs.existsSync(fx.stageDir), false)
  assert.deepEqual(
    fs.readdirSync(fx.episodeDir).filter((name) => name.includes('.prepared-')),
    [],
  )
})

test('crash 發生在 prepared JSON 後、move 前時可精確恢復', (t) => {
  const fx = fixture(t)
  prepareSnapshotCommit(fx)

  assert.equal(recoverPreparedCommit(fx), 'recovered')
  assert.deepEqual(JSON.parse(fs.readFileSync(fx.output, 'utf8')), fx.payload)
  assert.equal(fs.existsSync(path.join(fx.finalSources, 'source.json')), true)
})

test('crash 發生在 move 後、canonical rename 前時可精確恢復', (t) => {
  const fx = fixture(t, 'postclose')
  prepareSnapshotCommit(fx)
  fs.mkdirSync(path.dirname(fx.finalSources), { recursive: true })
  fs.renameSync(fx.stageDir, fx.finalSources)

  assert.equal(recoverPreparedCommit(fx), 'recovered')
  assert.deepEqual(JSON.parse(fs.readFileSync(fx.output, 'utf8')), fx.payload)
  assert.equal(fs.existsSync(path.join(fx.finalSources, 'source.json')), true)
})

test('crash 發生在 canonical hard-link 後、prepared 清理前時可精確收尾', (t) => {
  const fx = fixture(t)
  const prepared = prepareSnapshotCommit(fx)
  fs.mkdirSync(path.dirname(fx.finalSources), { recursive: true })
  fs.renameSync(fx.stageDir, fx.finalSources)
  fs.linkSync(prepared, fx.output)

  assert.equal(recoverPreparedCommit(fx), 'recovered')
  assert.deepEqual(JSON.parse(fs.readFileSync(fx.output, 'utf8')), fx.payload)
  assert.equal(fs.existsSync(prepared), false)
})

test('canonical 與 prepared 不是同一筆 transaction 時不得覆寫 winner', (t) => {
  const fx = fixture(t)
  const prepared = prepareSnapshotCommit(fx)
  fs.mkdirSync(path.dirname(fx.finalSources), { recursive: true })
  fs.renameSync(fx.stageDir, fx.finalSources)
  fs.writeFileSync(fx.output, '{"winner":true}\n')

  assert.throws(
    () => recoverPreparedCommit(fx),
    /不是同一筆 transaction/u,
  )
  assert.deepEqual(JSON.parse(fs.readFileSync(fx.output, 'utf8')), { winner: true })
  assert.equal(fs.existsSync(prepared), true)
})

test('no-clobber publish 不得換掉已存在的 canonical bytes', (t) => {
  const fx = fixture(t)
  const prepared = prepareSnapshotCommit(fx)
  fs.writeFileSync(fx.output, '{"winner":true}\n')

  assert.throws(
    () => publishPreparedCommit({ prepared, output: fx.output }),
    /EEXIST/u,
  )
  assert.deepEqual(JSON.parse(fs.readFileSync(fx.output, 'utf8')), { winner: true })
})

test('final sources 孤兒且沒有 prepared JSON 時 fail closed', (t) => {
  const fx = fixture(t)
  fs.mkdirSync(path.dirname(fx.finalSources), { recursive: true })
  fs.renameSync(fx.stageDir, fx.finalSources)

  assert.throws(
    () => recoverPreparedCommit(fx),
    /source snapshot 已存在，但 canonical artifact／prepared commit 缺失/u,
  )
})

test('canonical JSON 孤兒且沒有 final sources 時 fail closed', (t) => {
  const fx = fixture(t)
  fs.writeFileSync(fx.output, `${JSON.stringify(fx.payload)}\n`)

  assert.throws(
    () => recoverPreparedCommit(fx),
    /canonical artifact 已存在，但 source snapshot 缺失/u,
  )
})

test('late-start 沿用同一套 prepared-commit transaction，不另開 move→JSON seam', (t) => {
  const fx = fixture(t, 'late-start')
  commitPreparedSnapshot(fx)

  assert.equal(path.basename(fx.output), 'editorial-intake.late-start.json')
  assert.deepEqual(JSON.parse(fs.readFileSync(fx.output, 'utf8')), fx.payload)
  assert.equal(fs.existsSync(path.join(fx.finalSources, 'source.json')), true)
  assert.equal(fs.existsSync(fx.stageDir), false)
  assert.deepEqual(fs.readdirSync(fx.episodeDir).filter((name) => name.includes('.prepared-')), [])
})

test('late-start 在 move 前 crash 也可精確恢復（與 preclose 同一條 recovery 路徑）', (t) => {
  const fx = fixture(t, 'late-start')
  prepareSnapshotCommit(fx)

  assert.equal(recoverPreparedCommit(fx), 'recovered')
  assert.deepEqual(JSON.parse(fs.readFileSync(fx.output, 'utf8')), fx.payload)
  assert.equal(fs.existsSync(path.join(fx.finalSources, 'source.json')), true)
})

test('late-start 的 canonical 孤兒同樣 fail closed，不得靜默重建', (t) => {
  const fx = fixture(t, 'late-start')
  fs.writeFileSync(fx.output, `${JSON.stringify(fx.payload)}\n`)

  assert.throws(
    () => recoverPreparedCommit(fx),
    /canonical artifact 已存在，但 source snapshot 缺失/u,
  )
})
