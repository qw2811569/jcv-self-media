import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

const CHECKER = path.join(import.meta.dirname, 'check-post-close-witness.mjs')

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`)
}

function allowedWitness(overrides = {}) {
  return {
    schema_version: 'post-close-operational-witness/v1',
    run_id: '20260902T070103Z-57804',
    started_at: '2026-09-02T07:01:03Z',
    updated_at: '2026-09-02T07:03:08.485076Z',
    status: 'RECORDING_DATA_READY_RELEASE_BLOCKED',
    phase: 'release-best-effort',
    exit_code: 0,
    episode: 'auto',
    node_path: '/fixture/node',
    node_version: 'v24.13.1',
    recording_lane_exit_code: 3,
    release_lane_exit_code: 1,
    strategy_evaluation_exit_code: 0,
    message: '錄音資料已就緒；release producer 未完成',
    log_path: '/fixture/post-close.log',
    ...overrides,
  }
}

function makeFixture(t, overrides = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'post-close-witness-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  writeJson(path.join(root, 'episode-registry.json'), {
    schema_version: 1,
    active_episode: 'ep51',
    episodes: {
      ep51: {
        episode: 51,
        air_date: '2026-09-02',
        weekday: 'wed',
        slot_type: 'wed',
        previous_published_episode: 'ep50',
        status: 'in_production',
        exception: null,
      },
    },
  })
  writeJson(path.join(root, '.tmp/post-close/latest.json'), allowedWitness(overrides))
  return root
}

function check(root, episode = 'ep51') {
  return spawnSync(process.execPath, [
    CHECKER,
    '--episode', episode,
    '--check',
    '--podcast-dir', root,
  ], { encoding: 'utf8' })
}

test('current allowed blocked-release witness 代表錄音資料已就緒，可供研究 brief 使用', (t) => {
  const child = check(makeFixture(t))
  assert.equal(child.status, 0, `${child.stdout}${child.stderr}`)
  assert.match(
    child.stdout,
    /POST_CLOSE_WITNESS_PASS ep51 air_date=2026-09-02 status=RECORDING_DATA_READY_RELEASE_BLOCKED recording_lane_exit_code=3/u,
  )
})

test('negative：status 必須 exact enum，不能被含 READY 的惡意字串騙過', (t) => {
  const child = check(makeFixture(t, {
    status: 'NOT_READY_BUT_CONTAINS_READY',
    phase: 'complete',
  }))
  assert.equal(child.status, 1)
  assert.match(child.stderr, /POST_CLOSE_WITNESS_BLOCKED status 只能是 READY 或 RECORDING_DATA_READY_RELEASE_BLOCKED/u)
})

test('negative：started_at 換算 Asia\/Taipei 後必須等於 active air_date', (t) => {
  const child = check(makeFixture(t, { started_at: '2026-09-01T15:59:59Z' }))
  assert.equal(child.status, 1)
  assert.match(
    child.stderr,
    /POST_CLOSE_WITNESS_BLOCKED started_at Asia\/Taipei 日期漂移：active air_date=2026-09-02 witness=2026-09-01/u,
  )
})

test('negative：recording lane 只有 0 或 3 表示錄音資料已就緒', (t) => {
  const child = check(makeFixture(t, { recording_lane_exit_code: 9 }))
  assert.equal(child.status, 1)
  assert.match(child.stderr, /POST_CLOSE_WITNESS_BLOCKED recording_lane_exit_code 只能是 0 或 3/u)
})

test('negative：overall exit_code 非 0 即使 status 寫 READY 也 BLOCK', (t) => {
  const child = check(makeFixture(t, {
    status: 'READY',
    phase: 'complete',
    exit_code: 1,
    recording_lane_exit_code: 0,
  }))
  assert.equal(child.status, 1)
  assert.match(child.stderr, /POST_CLOSE_WITNESS_BLOCKED exit_code 必須是 0/u)
})

test('negative：schema_version、未知欄位或 status-phase 語意不合即 BLOCK', (t) => {
  let child = check(makeFixture(t, { schema_version: 'post-close-operational-witness/v0' }))
  assert.equal(child.status, 1)
  assert.match(child.stderr, /POST_CLOSE_WITNESS_BLOCKED schema_version/u)

  child = check(makeFixture(t, { ready_hint: 'READY' }))
  assert.equal(child.status, 1)
  assert.match(child.stderr, /POST_CLOSE_WITNESS_BLOCKED witness schema 有未知欄位：ready_hint/u)

  child = check(makeFixture(t, { status: 'READY', phase: 'release-best-effort' }))
  assert.equal(child.status, 1)
  assert.match(child.stderr, /POST_CLOSE_WITNESS_BLOCKED status=READY 時 phase 必須是 complete/u)
})

test('negative：CLI episode 必須等於 registry active_episode', (t) => {
  const child = check(makeFixture(t), 'ep52')
  assert.equal(child.status, 1)
  assert.match(child.stderr, /POST_CLOSE_WITNESS_BLOCKED 只允許 active_episode：requested=ep52 active=ep51/u)
})
