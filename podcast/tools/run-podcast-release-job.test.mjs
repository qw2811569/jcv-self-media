import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { inspectRelease, planRelease, runRelease } from './run-podcast-release-job.mjs'

const episode = { active_episode: 'ep58', episodes: {
  ep58: { episode: 58, air_date: '2026-09-25', slot_type: 'fri', status: 'in_production' },
} }
const due = new Date('2026-09-25T12:30:00Z') // Asia/Taipei 20:30

test('Friday 20:30 補 release；休市 Friday 仍使用已驗 air_date，不手算交易日', () => {
  const issued = { episode: 'ep58', status: 'ISSUED_VERIFIED' }
  assert.deepEqual(planRelease({ registry: episode, now: due, mainline: issued }), {
    status: 'DUE', episode: 'ep58', air_date: '2026-09-25',
    week: '2026-09-21', baseline: '2026-09-18', end: '2026-09-25',
  })
  assert.equal(planRelease({ registry: episode, now: new Date('2026-09-25T11:59:00Z') }).status, 'NOT_DUE')
  assert.equal(planRelease({ registry: episode, now: new Date('2026-09-26T12:30:00Z') }).status, 'NOT_DUE')
  assert.equal(planRelease({ registry: episode, now: new Date('2026-09-25T14:45:00Z'), mainline: issued }).status, 'DUE',
    '21:30 後主線才發行時，22:45 仍須可補跑 release')
  assert.equal(planRelease({ registry: { ...episode, episodes: { ep58: { ...episode.episodes.ep58, status: 'published' } } }, now: due,
    mainline: issued }).status, 'DUE')
})

test('週五主線未發行只等待，不重掃、不買圖卡模型；同集發行後下一個 tick 接手', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'podcast-release-waiting-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.writeFileSync(path.join(root, 'episode-registry.json'), JSON.stringify(episode))
  let calls = 0
  const runner = () => { calls++; return { status: 3, stdout: '' } }
  const pending = { episode: 'ep58', status: 'ISSUANCE_REQUIRED' }
  for (const now of [new Date('2026-09-25T12:05:00Z'), new Date('2026-09-25T13:35:00Z')]) {
    const value = runRelease({ root, now, inspectMainline: () => pending, runner })
    assert.equal(value.status, 'WAITING_MAINLINE')
    assert.equal(value.mainline_status, 'ISSUANCE_REQUIRED')
    assert.equal(calls, 0, '等待期間不得進 run-slot，避免 scanner 與 ledger 重寫')
  }
  assert.equal(runRelease({ root, now: due, inspectMainline: () => ({ episode: 'ep56', status: 'ISSUED_VERIFIED' }),
    runner }).status, 'WAITING_MAINLINE', '其他集 issuance 不可解鎖本集 release')
  assert.equal(calls, 0)
  const issued = { episode: 'ep58', status: 'ISSUED_VERIFIED' }
  assert.equal(inspectRelease({ root, now: due, inspectMainline: () => issued }).status, 'DUE')
  assert.equal(runRelease({ root, now: due, inspectMainline: () => issued,
    runner: (_bin, args) => { calls++; return { status: args.includes('--dry-run') ? 0 : 3, stdout: '' } } }).status, 'RELEASE_RAN')
  assert.equal(calls, 2)
})

test('週六 00–02 補跑只在同集研究主線正式登記並通過 checker 後開放', t => {
  const saturday = new Date('2026-09-25T16:10:00Z') // Taipei 2026-09-26(Sat) 00:10
  const terminal = { episode: 'ep58', status: 'TERMINAL_VERIFIED', settlement_status: 'MISSED_ISSUANCE' }
  assert.equal(planRelease({ registry: episode, now: saturday }).status, 'NOT_DUE')
  assert.equal(planRelease({ registry: episode, now: saturday,
    mainline: { ...terminal, episode: 'ep56' } }).status, 'NOT_DUE')
  assert.equal(planRelease({ registry: episode, now: saturday,
    mainline: { ...terminal, settlement_status: null } }).status, 'NOT_DUE')
  assert.equal(planRelease({ registry: episode, now: saturday, mainline: terminal }).recovery, 'VERIFIED_MAINLINE')
  assert.equal(planRelease({ registry: episode, now: saturday,
    mainline: { episode: 'ep58', status: 'ISSUED_VERIFIED' } }).recovery, 'VERIFIED_MAINLINE',
  '準時發行若晚到，release 週六補跑須與圖卡接續同窗')
  assert.equal(planRelease({ registry: episode, now: new Date('2026-09-25T18:00:00Z'),
    mainline: terminal }).status, 'NOT_DUE', '台北週六 02:00 後停止補跑')

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'podcast-release-recovery-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.writeFileSync(path.join(root, 'episode-registry.json'), JSON.stringify(episode))
  assert.equal(inspectRelease({ root, now: saturday, inspectMainline: () => terminal }).status, 'DUE',
    '唯讀 --check 與正式補跑必須看同一個研究主線終局')
  const calls = []
  const result = runRelease({ root, now: saturday, inspectMainline: () => terminal,
    runner: (_bin, args) => { calls.push(args); return { status: args.includes('--dry-run') ? 0 : 3, stdout: '' } } })
  assert.equal(result.status, 'RELEASE_RAN')
  assert.equal(result.recovery, 'VERIFIED_MAINLINE')
  assert.equal(calls.length, 2)
  assert.equal(runRelease({ root, now: saturday, inspectMainline: () => ({ ...terminal,
    status: 'MISSED_RECORDING_REQUIRED' }), runner: () => { throw Error('不得跑 release') } }).status, 'NOT_DUE')
})

test('release launchd 至少每五分鐘重試，不能只排 20:30／21:30 兩次', () => {
  const plist = fs.readFileSync(path.join(import.meta.dirname, 'com.jiucai.podcast.release.plist'), 'utf8')
  assert.match(plist, /<key>StartInterval<\/key><integer>300<\/integer>/u)
  assert.doesNotMatch(plist, /<key>StartCalendarInterval<\/key>/u)
})

test('先 dry-run 再正式跑；失敗停下，不冒稱來源完成', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'podcast-release-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.writeFileSync(path.join(root, 'episode-registry.json'), JSON.stringify(episode))
  const calls = []
  const runner = (_bin, args, options) => {
    calls.push({ args, cwd: options.cwd })
    return { status: args.includes('--dry-run') ? 0 : 3, stdout: 'REVIEW_REQUIRED', stderr: '' }
  }
  const issued = () => ({ episode: 'ep58', status: 'ISSUED_VERIFIED' })
  const result = runRelease({ root, now: due, runner, inspectMainline: issued })
  assert.equal(result.status, 'RELEASE_RAN')
  assert.equal(result.exit_code, 3)
  assert.equal(calls.length, 2)
  assert.deepEqual(calls[0].args.slice(1), ['--episode', 'ep58', '--lane', 'release',
    '--week', '2026-09-21', '--baseline', '2026-09-18', '--end', '2026-09-25', '--dry-run'])
  assert.deepEqual(calls[1].args.slice(1), calls[0].args.slice(1, -1))
  assert.equal(calls[0].cwd, root)

  calls.length = 0
  const blocked = runRelease({ root, now: due, inspectMainline: issued, runner: (_bin, args) => {
    calls.push(args)
    return { status: 1, stderr: 'source missing' }
  } })
  assert.equal(blocked.status, 'BLOCKED')
  assert.equal(blocked.phase, 'dry-run')
  assert.equal(calls.length, 1)

  const actualBlocked = runRelease({ root, now: due, inspectMainline: issued, runner: (_bin, args) => ({
    status: args.includes('--dry-run') ? 0 : 1, stderr: 'release source missing',
  }) })
  assert.equal(actualBlocked.status, 'BLOCKED')
  assert.equal(actualBlocked.phase, 'release')
  assert.equal(actualBlocked.exit_code, 1)

  const actualError = runRelease({ root, now: due, inspectMainline: issued, runner: (_bin, args) => ({
    status: args.includes('--dry-run') ? 0 : 2, stderr: 'RUN-SLOT ERROR',
  }) })
  assert.equal(actualError.status, 'BLOCKED')
  assert.equal(actualError.exit_code, 2)

  const unexpectedZero = runRelease({ root, now: due, inspectMainline: issued,
    runner: () => ({ status: 0, stdout: 'unexpected no-op' }) })
  assert.equal(unexpectedZero.status, 'BLOCKED', '正式 run-slot 只有 REVIEW_REQUIRED/exit 3 才是此 lane 的正常出口')
  assert.equal(unexpectedZero.phase, 'release')
})

test('上週五休市（2026-09-25 中秋）：週報酬基期改用已驗休市表的最後完整交易日，不用休市日', () => {
  // EP60 實際事故：baseline=09-25 讓 scan_biaotai ABORT「價格窗缺目標交易日」，週五 release 每五分鐘失敗。
  const registry = { active_episode: 'ep60', episodes: {
    ep60: { episode: 60, air_date: '2026-10-02', slot_type: 'fri', status: 'in_production' },
  } }
  const plan = planRelease({ registry, now: new Date('2026-10-02T12:30:00Z'),
    mainline: { episode: 'ep60', status: 'TERMINAL_VERIFIED', settlement_status: 'MISSED_ISSUANCE' } })
  assert.equal(plan.status, 'DUE')
  assert.equal(plan.baseline, '2026-09-24')
  assert.equal(plan.baseline_scheduled, '2026-09-25')
  assert.equal(plan.baseline_closure, '中秋節')
  assert.equal(plan.week, '2026-09-28', '週起點只當法人窗邊界，週一教師節休市不改')
  assert.equal(plan.end, '2026-10-02')
  // 正常週不受影響：基期就是上週五本身。
  assert.equal(planRelease({ registry: episode, now: due, mainline: { episode: 'ep58', status: 'ISSUED_VERIFIED' } }).baseline, '2026-09-18')
})
