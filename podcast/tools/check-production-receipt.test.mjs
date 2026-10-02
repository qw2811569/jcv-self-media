#!/usr/bin/env node

import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

import { verifyProductionReceipt } from './check-production-receipt.mjs'
import { resolveArtifactFiles } from './lib/production-receipt.mjs'

const toolsDir = import.meta.dirname

function sha256(file) {
  return createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}

function copyToolTree(podcastDir) {
  const fixtureTools = path.join(podcastDir, 'tools')
  fs.mkdirSync(path.join(fixtureTools, 'lib'), { recursive: true })
  for (const relative of [
    'check-production-receipt.mjs',
    'episode-types.json',
    'run-slot.mjs',
  ]) {
    fs.copyFileSync(path.join(toolsDir, relative), path.join(fixtureTools, relative))
  }
  fs.copyFileSync(
    path.join(toolsDir, 'lib', 'episode-contract.mjs'),
    path.join(fixtureTools, 'lib', 'episode-contract.mjs'),
  )
  fs.copyFileSync(
    path.join(toolsDir, 'lib', 'production-receipt.mjs'),
    path.join(fixtureTools, 'lib', 'production-receipt.mjs'),
  )
  fs.copyFileSync(
    path.join(toolsDir, '..', 'episode-registry.json'),
    path.join(podcastDir, 'episode-registry.json'),
  )
  return fixtureTools
}

function makeFixture(t) {
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'production-receipt-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  const fixtureTools = copyToolTree(podcastDir)
  const episodeDir = path.join(podcastDir, 'ep41')
  fs.mkdirSync(episodeDir)
  const files = [
    ['recording-market-pack.json', '{"recording":true}\n'],
    ['market-pack.json', '{"market":true}\n'],
    ['sector-board.json', '{"sector":true}\n'],
    ['weekly-scorecard-2026-07-29-data.json', '{"scorecard":true}\n'],
    ['每週對帳單/EP41-每週對帳單-2026-07-29.html', '<html>scorecard</html>\n'],
    ['每週對帳單/EP41-每週對帳單-2026-07-29.jpg', 'jpeg fixture\n'],
  ]
  for (const [name, body] of files) {
    const file = path.join(episodeDir, name)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, body)
  }

  const evidence = (id, lane, patterns, names) => ({
    id,
    lane,
    state: 'canonical',
    patterns,
    files: names.map((name) => ({ path: `ep41/${name}`, sha256: sha256(path.join(episodeDir, name)) })),
  })
  const receipt = {
    schema_version: 'production-run-receipt/v2',
    episode: 'ep41',
    slot_type: 'wed',
    started_at: '2026-08-08T01:00:00.000Z',
    completed_at: '2026-08-08T01:00:01.000Z',
    node: { exec_path: process.execPath, version: process.version },
    runner: { path: 'tools/run-slot.mjs', sha256: sha256(path.join(fixtureTools, 'run-slot.mjs')) },
    contract: {
      episode_types_sha256: sha256(path.join(fixtureTools, 'episode-types.json')),
      episode_registry_sha256: sha256(path.join(podcastDir, 'episode-registry.json')),
    },
    disposition: 'REVIEW_REQUIRED',
    requested_lane: 'all',
    recording_data_status: 'READY',
    release_data_status: 'READY',
    ran: ['fixture-producer'],
    failures: [],
    artifacts: [
      evidence('recordingMarketPack', 'release', ['recording-market-pack.json'], ['recording-market-pack.json']),
      evidence('marketPack', 'release', ['market-pack.json'], ['market-pack.json']),
      evidence('sectorBoard', 'release', ['sector-board.json'], ['sector-board.json']),
      evidence(
        'weeklyScorecard',
        'release',
        ['weekly-scorecard-*-data.json', '每週對帳單/EP{episode}-每週對帳單-*.html', '每週對帳單/EP{episode}-每週對帳單-*.jpg'],
        [
          'weekly-scorecard-2026-07-29-data.json',
          '每週對帳單/EP41-每週對帳單-2026-07-29.html',
          '每週對帳單/EP41-每週對帳單-2026-07-29.jpg',
        ],
      ),
    ],
  }
  const receiptPath = path.join(episodeDir, 'production-run-receipt.json')
  fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
  const run = (...extraArgs) => spawnSync(
    process.execPath,
    [
      path.join(fixtureTools, 'check-production-receipt.mjs'),
      'ep41', '--podcast-dir', podcastDir, ...extraArgs,
    ],
    { encoding: 'utf8' },
  )
  return { podcastDir, fixtureTools, episodeDir, receiptPath, receipt, run }
}

// Friday 集型才有 recording lane artifact（reveal/verdicts）；release lane 全 absent，
// 對應 EP52 現況：recording READY、release INCOMPLETE。
function makeRecordingFixture(t) {
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'production-receipt-recording-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  const fixtureTools = copyToolTree(podcastDir)
  const registry = JSON.parse(fs.readFileSync(path.join(podcastDir, 'episode-registry.json'), 'utf8'))
  const episodeArg = 'ep52'
  const entry = registry.episodes[episodeArg]
  assert.ok(entry, `fixture 需要 episode-registry 內的 ${episodeArg}`)
  assert.equal(entry.slot_type, 'fri', `fixture 需要 ${episodeArg} 是 fri 集型`)
  const airDate = entry.air_date
  const episodeDir = path.join(podcastDir, episodeArg)
  fs.mkdirSync(episodeDir)
  const recordingFiles = [
    ['reveal-scan-contract.json', '{"revealScan":true}\n'],
    ['reveal-daily.json', '{"revealDaily":true}\n'],
    ['verdicts.computed.json', '{"verdicts":true}\n'],
  ]
  for (const [name, body] of recordingFiles) {
    fs.writeFileSync(path.join(episodeDir, name), body)
  }

  const canonical = (id, patterns, names) => ({
    id,
    lane: 'recording',
    state: 'canonical',
    patterns,
    files: names.map((name) => ({
      path: `${episodeArg}/${name}`,
      sha256: sha256(path.join(episodeDir, name)),
    })),
  })
  const absent = (id, patterns) => ({ id, lane: 'release', state: 'absent', patterns, files: [] })
  const receipt = {
    schema_version: 'production-run-receipt/v2',
    episode: episodeArg,
    slot_type: 'fri',
    started_at: `${airDate}T10:56:11.077Z`,
    completed_at: `${airDate}T10:56:11.846Z`,
    node: { exec_path: process.execPath, version: process.version },
    runner: { path: 'tools/run-slot.mjs', sha256: sha256(path.join(fixtureTools, 'run-slot.mjs')) },
    contract: {
      episode_types_sha256: sha256(path.join(fixtureTools, 'episode-types.json')),
      episode_registry_sha256: sha256(path.join(podcastDir, 'episode-registry.json')),
    },
    disposition: 'REVIEW_REQUIRED',
    requested_lane: 'recording',
    recording_data_status: 'READY',
    release_data_status: 'INCOMPLETE',
    ran: ['check-reveal-scan', 'check-reveal-daily', 'compute-verdicts'],
    failures: [],
    artifacts: [
      absent('recordingMarketPack', ['recording-market-pack.json']),
      canonical('revealScan', ['reveal-scan-contract.json'], ['reveal-scan-contract.json']),
      canonical('revealDaily', ['reveal-daily.json'], ['reveal-daily.json']),
      canonical('verdicts', ['verdicts.computed.json'], ['verdicts.computed.json']),
      absent('marketPack', ['market-pack.json']),
      absent('biaotaiScan', [
        'biaotai-scan.json', 'selection-preflight.json', 'selection-finalization.json',
      ]),
    ],
  }
  const receiptPath = path.join(episodeDir, 'production-run-receipt.json')
  const writeReceipt = () => fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
  writeReceipt()
  const run = (...extraArgs) => spawnSync(
    process.execPath,
    [
      path.join(fixtureTools, 'check-production-receipt.mjs'),
      episodeArg, '--podcast-dir', podcastDir, ...extraArgs,
    ],
    { encoding: 'utf8' },
  )
  return { podcastDir, fixtureTools, episodeDir, episodeArg, airDate, receiptPath, receipt, writeReceipt, run }
}

function output(child) {
  return `${child.stdout}${child.stderr}`
}

test('nested canonical receipt 與 runner/contract/artifact exact equality 全部一致才 PASS', (t) => {
  const fixture = makeFixture(t)
  const child = fixture.run()
  assert.equal(child.status, 0, `${child.stdout}${child.stderr}`)
  assert.match(child.stdout, /PASS production receipt ep41 slot=wed/)
})

test('negative：nested descriptor 不得把 ep root 的同名舊卡當 canonical', (t) => {
  const fixture = makeFixture(t)
  for (const extension of ['html', 'jpg']) {
    const name = `EP41-每週對帳單-2026-07-29.${extension}`
    fs.renameSync(path.join(fixture.episodeDir, '每週對帳單', name), path.join(fixture.episodeDir, name))
  }
  const child = fixture.run()
  assert.equal(child.status, 1, `${child.stdout}${child.stderr}`)
  assert.match(`${child.stdout}${child.stderr}`, /weeklyScorecard canonical pattern 沒有檔案：每週對帳單\//)
})

test('negative：canonical 檔名放在錯誤子目錄不得被廣度掃描命中', (t) => {
  const fixture = makeFixture(t)
  fs.renameSync(
    path.join(fixture.episodeDir, '每週對帳單'),
    path.join(fixture.episodeDir, '本週族群榜'),
  )
  const child = fixture.run()
  assert.equal(child.status, 1, `${child.stdout}${child.stderr}`)
  assert.match(`${child.stdout}${child.stderr}`, /weeklyScorecard canonical pattern 沒有檔案：每週對帳單\//)
})

test('negative：同一 canonical wildcard 命中多檔必須 fail closed', (t) => {
  const fixture = makeFixture(t)
  fs.copyFileSync(
    path.join(fixture.episodeDir, '每週對帳單', 'EP41-每週對帳單-2026-07-29.html'),
    path.join(fixture.episodeDir, '每週對帳單', 'EP41-每週對帳單-2026-07-30.html'),
  )
  const child = fixture.run()
  assert.equal(child.status, 1, `${child.stdout}${child.stderr}`)
  assert.match(`${child.stdout}${child.stderr}`, /weeklyScorecard canonical pattern 命中多檔/)
})

test('negative：receipt 重複檔案路徑不得被 Map 靜默去重', (t) => {
  const fixture = makeFixture(t)
  const weekly = fixture.receipt.artifacts.find((artifact) => artifact.id === 'weeklyScorecard')
  weekly.files.push({ ...weekly.files[0] })
  fs.writeFileSync(fixture.receiptPath, `${JSON.stringify(fixture.receipt, null, 2)}\n`)
  const child = fixture.run()
  assert.equal(child.status, 1, `${child.stdout}${child.stderr}`)
  assert.match(`${child.stdout}${child.stderr}`, /weeklyScorecard receipt files 路徑不得重複/)
})

test('negative：canonical artifact symlink 不得被 receipt 追蹤', (t) => {
  const fixture = makeFixture(t)
  const file = path.join(fixture.episodeDir, '每週對帳單', 'EP41-每週對帳單-2026-07-29.html')
  const outside = path.join(fixture.podcastDir, 'outside.html')
  fs.writeFileSync(outside, '<html>outside</html>\n')
  fs.unlinkSync(file)
  fs.symlinkSync(outside, file)
  const child = fixture.run()
  assert.equal(child.status, 1, `${child.stdout}${child.stderr}`)
  assert.match(`${child.stdout}${child.stderr}`, /canonical artifact 不得是 symlink/)
})

test('negative：canonical pattern 不得用 .. 逃出本集目錄', (t) => {
  const fixture = makeFixture(t)
  assert.throws(
    () => resolveArtifactFiles(
      fixture.podcastDir,
      { episodeArg: 'ep41', episode: 41 },
      { id: 'escape', canonical_files: ['../outside.html'] },
    ),
    /canonical pattern 逃出本集目錄/,
  )
})

test('legacy v1 receipt 仍可驗；v1 不得偽造 v2 lane/status 欄位', (t) => {
  const fixture = makeFixture(t)
  fixture.receipt.schema_version = 'production-run-receipt/v1'
  delete fixture.receipt.requested_lane
  delete fixture.receipt.recording_data_status
  delete fixture.receipt.release_data_status
  for (const artifact of fixture.receipt.artifacts) delete artifact.lane
  fs.writeFileSync(fixture.receiptPath, `${JSON.stringify(fixture.receipt, null, 2)}\n`)
  let child = fixture.run()
  assert.equal(child.status, 0, `${child.stdout}${child.stderr}`)

  fixture.receipt.recording_data_status = 'READY'
  fs.writeFileSync(fixture.receiptPath, `${JSON.stringify(fixture.receipt, null, 2)}\n`)
  child = fixture.run()
  assert.equal(child.status, 1)
  assert.match(child.stderr, /schema 未宣告欄位：recording_data_status/)
})

test('negative：BLOCKED producer receipt 不得被 release gate 接受', (t) => {
  const fixture = makeFixture(t)
  fixture.receipt.disposition = 'BLOCKED'
  fs.writeFileSync(fixture.receiptPath, `${JSON.stringify(fixture.receipt, null, 2)}\n`)
  const child = fixture.run()
  assert.equal(child.status, 1, `${child.stdout}${child.stderr}`)
  assert.match(`${child.stdout}${child.stderr}`, /disposition 必須是 REVIEW_REQUIRED，收到 BLOCKED/)
})

test('negative：receipt 後 artifact 被改寫，hash mismatch 必須紅', (t) => {
  const fixture = makeFixture(t)
  fs.appendFileSync(path.join(fixture.episodeDir, 'market-pack.json'), 'tampered\n')
  const child = fixture.run()
  assert.equal(child.status, 1, `${child.stdout}${child.stderr}`)
  assert.match(`${child.stdout}${child.stderr}`, /market-pack\.json sha256 不一致/)
})

test('negative：contract source 漂移，舊 receipt 不得繼續通過', (t) => {
  const fixture = makeFixture(t)
  fs.appendFileSync(path.join(fixture.podcastDir, 'episode-registry.json'), '\n')
  const child = fixture.run()
  assert.equal(child.status, 1, `${child.stdout}${child.stderr}`)
  assert.match(`${child.stdout}${child.stderr}`, /episode_registry_sha256 不一致/)
})

test('negative：receipt schema 是 closed object，未知欄位必須紅', (t) => {
  const fixture = makeFixture(t)
  fixture.receipt.release_ready = true
  fs.writeFileSync(fixture.receiptPath, `${JSON.stringify(fixture.receipt, null, 2)}\n`)
  const child = fixture.run()
  assert.equal(child.status, 1, `${child.stdout}${child.stderr}`)
  assert.match(`${child.stdout}${child.stderr}`, /schema 未宣告欄位：release_ready/)
})

test('recording lane：recording canonical＋release absent，明示 --lane recording PASS，預設全量仍 FAIL', (t) => {
  const fixture = makeRecordingFixture(t)
  const recording = fixture.run('--lane', 'recording')
  assert.equal(recording.status, 0, output(recording))
  assert.match(
    recording.stdout,
    /PASS production receipt ep52 slot=fri lane=recording verified=revealScan,revealDaily,verdicts/,
  )

  const all = fixture.run()
  assert.equal(all.status, 1, output(all))
  assert.match(output(all), /recordingMarketPack state 必須是 canonical，收到 absent/)

  const explicitAll = fixture.run('--lane', 'all')
  assert.equal(explicitAll.status, 1, output(explicitAll))
  assert.match(output(explicitAll), /recordingMarketPack state 必須是 canonical，收到 absent/)
})

test('recording lane：canonical lane=release 的 recordingMarketPack 不在 recording 驗收集合，PASS 不得宣稱它', (t) => {
  const fixture = makeRecordingFixture(t)
  const child = fixture.run('--lane', 'recording')
  assert.equal(child.status, 0, output(child))
  assert.doesNotMatch(child.stdout, /recordingMarketPack/)
})

test('recording lane：函式回傳精確驗收集合，三個 recording 檔案逐一 SHA 漂移均拒絕', (t) => {
  const fixture = makeRecordingFixture(t)
  const verify = () => verifyProductionReceipt({
    podcastDir: fixture.podcastDir,
    episodeArg: fixture.episodeArg,
    lane: 'recording',
  })
  const assertRecordingResult = () => {
    const result = verify()
    assert.equal(result.lane, 'recording')
    assert.deepEqual(result.verifiedArtifactIds, ['revealScan', 'revealDaily', 'verdicts'])
  }
  assertRecordingResult()
  for (const name of ['reveal-scan-contract.json', 'reveal-daily.json', 'verdicts.computed.json']) {
    const file = path.join(fixture.episodeDir, name)
    const original = fs.readFileSync(file)
    try {
      fs.appendFileSync(file, 'tampered\n')
      assert.throws(verify, { message: `${fixture.episodeArg}/${name} sha256 不一致` })
    } finally {
      fs.writeFileSync(file, original)
    }
    assertRecordingResult()
  }
})

test('negative：recording lane 不接受 v1 receipt', (t) => {
  const fixture = makeRecordingFixture(t)
  fixture.receipt.schema_version = 'production-run-receipt/v1'
  delete fixture.receipt.requested_lane
  delete fixture.receipt.recording_data_status
  delete fixture.receipt.release_data_status
  for (const artifact of fixture.receipt.artifacts) delete artifact.lane
  fixture.writeReceipt()
  const child = fixture.run('--lane', 'recording')
  assert.equal(child.status, 1, output(child))
  assert.match(output(child), /recording lane 驗收必須是 production-run-receipt\/v2，收到 production-run-receipt\/v1/)
})

test('negative：requested_lane=release 的 receipt 不得當 recording 驗收證據', (t) => {
  const fixture = makeRecordingFixture(t)
  fixture.receipt.requested_lane = 'release'
  fixture.writeReceipt()
  const child = fixture.run('--lane', 'recording')
  assert.equal(child.status, 1, output(child))
  assert.match(output(child), /recording lane 驗收不接受 requested_lane=release/)
})

test('recording lane：requested_lane=all 可用，但 recording_data_status 非 READY 必紅', (t) => {
  const fixture = makeRecordingFixture(t)
  fixture.receipt.requested_lane = 'all'
  fixture.writeReceipt()
  const ok = fixture.run('--lane', 'recording')
  assert.equal(ok.status, 0, output(ok))

  fixture.receipt.recording_data_status = 'INCOMPLETE'
  fixture.writeReceipt()
  const child = fixture.run('--lane', 'recording')
  assert.equal(child.status, 1, output(child))
  assert.match(output(child), /recording_data_status 必須是 READY，收到 INCOMPLETE/)
})

test('recording lane：recording failure 必紅；release lane failure 不得阻擋 recording', (t) => {
  const fixture = makeRecordingFixture(t)
  const failure = (lane, gate) => ({
    step: 'fixture-step', lane, gate, command: 'node fixture', exitCode: 1, error: 'fixture',
  })
  fixture.receipt.failures = [failure('release', 'collect-market-pack')]
  fixture.receipt.release_data_status = 'BLOCKED'
  fixture.writeReceipt()
  const releaseOnly = fixture.run('--lane', 'recording')
  assert.equal(releaseOnly.status, 0, output(releaseOnly))

  fixture.receipt.failures.push(failure('recording', 'check-reveal-daily'))
  fixture.writeReceipt()
  const child = fixture.run('--lane', 'recording')
  assert.equal(child.status, 1, output(child))
  assert.match(output(child), /recording lane 有 failure：check-reveal-daily/)
})

test('negative：recording lane 不接受 ran 為空的 receipt', (t) => {
  const fixture = makeRecordingFixture(t)
  fixture.receipt.ran = []
  fixture.writeReceipt()
  const child = fixture.run('--lane', 'recording')
  assert.equal(child.status, 1, output(child))
  assert.match(output(child), /recording lane 驗收不接受 ran 為空的 receipt/)
})

test('negative：recording lane 的 disposition 仍必須是 REVIEW_REQUIRED', (t) => {
  const fixture = makeRecordingFixture(t)
  fixture.receipt.disposition = 'BLOCKED'
  fixture.writeReceipt()
  const child = fixture.run('--lane', 'recording')
  assert.equal(child.status, 1, output(child))
  assert.match(output(child), /disposition 必須是 REVIEW_REQUIRED，收到 BLOCKED/)
})

test('negative：recording lane 的 episode／slot_type 不一致必紅', (t) => {
  const fixture = makeRecordingFixture(t)
  fixture.receipt.episode = 'ep50'
  fixture.writeReceipt()
  let child = fixture.run('--lane', 'recording')
  assert.equal(child.status, 1, output(child))
  assert.match(output(child), /episode 不一致：ep50/)

  fixture.receipt.episode = fixture.episodeArg
  fixture.receipt.slot_type = 'wed'
  fixture.writeReceipt()
  child = fixture.run('--lane', 'recording')
  assert.equal(child.status, 1, output(child))
  assert.match(output(child), /slot_type 不一致：wed/)
})

test('negative：started_at 晚於 completed_at 必紅', (t) => {
  const fixture = makeRecordingFixture(t)
  const started = fixture.receipt.started_at
  fixture.receipt.started_at = fixture.receipt.completed_at
  fixture.receipt.completed_at = started
  fixture.writeReceipt()
  const child = fixture.run('--lane', 'recording')
  assert.equal(child.status, 1, output(child))
  assert.match(output(child), /started_at .* 晚於 completed_at /)
})

test('negative：時間戳台北日期偏離 air_date 必紅，且訊息印完整 YYYY-MM-DD', (t) => {
  const fixture = makeRecordingFixture(t)
  const shifted = `${fixture.airDate}T20:00:00.000Z`
  const shiftedTaipeiDate = new Date(Date.parse(shifted) + 8 * 60 * 60 * 1000)
    .toISOString().slice(0, 10)
  assert.notEqual(shiftedTaipeiDate, fixture.airDate)
  fixture.receipt.started_at = shifted
  fixture.receipt.completed_at = shifted
  fixture.writeReceipt()
  const child = fixture.run('--lane', 'recording')
  assert.equal(child.status, 1, output(child))
  assert.match(
    output(child),
    new RegExp(`started_at 的台北日期 ${shiftedTaipeiDate} 不是本集 air_date ${fixture.airDate}`),
  )
})

test('negative：無時區或非法時間戳必紅，不得靠本機時區解讀', (t) => {
  const fixture = makeRecordingFixture(t)
  fixture.receipt.completed_at = '2026-09-04 18:56:11'
  fixture.writeReceipt()
  const child = fixture.run('--lane', 'recording')
  assert.equal(child.status, 1, output(child))
  assert.match(output(child), /completed_at 必須是帶時區的 ISO 時間戳，收到 2026-09-04 18:56:11/)
})

test('negative：recording artifact 缺檔或 bytes 漂移必紅', (t) => {
  const fixture = makeRecordingFixture(t)
  fs.rmSync(path.join(fixture.episodeDir, 'reveal-daily.json'))
  let child = fixture.run('--lane', 'recording')
  assert.equal(child.status, 1, output(child))
  assert.match(output(child), /revealDaily canonical pattern 沒有檔案：reveal-daily\.json/)

  fs.writeFileSync(path.join(fixture.episodeDir, 'reveal-daily.json'), '{"revealDaily":true}\n')
  fs.appendFileSync(path.join(fixture.episodeDir, 'verdicts.computed.json'), 'tampered\n')
  child = fixture.run('--lane', 'recording')
  assert.equal(child.status, 1, output(child))
  assert.match(output(child), /verdicts\.computed\.json sha256 不一致/)
})

test('negative：recording lane 的 recording artifact state 非 canonical 必紅', (t) => {
  const fixture = makeRecordingFixture(t)
  const revealScan = fixture.receipt.artifacts.find((artifact) => artifact.id === 'revealScan')
  revealScan.state = 'absent'
  revealScan.files = []
  fixture.writeReceipt()
  const child = fixture.run('--lane', 'recording')
  assert.equal(child.status, 1, output(child))
  assert.match(output(child), /revealScan state 必須是 canonical，收到 absent/)
})

test('negative：receipt 自報 lane 造假不得改變驗收集合', (t) => {
  const fixture = makeRecordingFixture(t)
  fixture.receipt.artifacts.find((artifact) => artifact.id === 'revealScan').lane = 'release'
  fixture.writeReceipt()
  let child = fixture.run('--lane', 'recording')
  assert.equal(child.status, 1, output(child))
  assert.match(output(child), /revealScan lane 必須是 recording，收到 release/)

  fixture.receipt.artifacts.find((artifact) => artifact.id === 'revealScan').lane = 'recording'
  fixture.receipt.artifacts.find((artifact) => artifact.id === 'recordingMarketPack').lane = 'recording'
  fixture.writeReceipt()
  child = fixture.run('--lane', 'recording')
  assert.equal(child.status, 1, output(child))
  assert.match(output(child), /recordingMarketPack lane 必須是 release，收到 recording/)
})

test('negative：artifact 順序或 patterns 造假必紅（含 recording lane 不驗 state 的 release artifact）', (t) => {
  const fixture = makeRecordingFixture(t)
  const artifacts = fixture.receipt.artifacts
  ;[artifacts[0], artifacts[1]] = [artifacts[1], artifacts[0]]
  fixture.writeReceipt()
  let child = fixture.run('--lane', 'recording')
  assert.equal(child.status, 1, output(child))
  assert.match(output(child), /artifact id\/order 必須與 canonical episode type exact equality/)

  ;[artifacts[0], artifacts[1]] = [artifacts[1], artifacts[0]]
  artifacts.find((artifact) => artifact.id === 'marketPack').patterns = ['market-pack.json', 'extra.json']
  fixture.writeReceipt()
  child = fixture.run('--lane', 'recording')
  assert.equal(child.status, 1, output(child))
  assert.match(output(child), /marketPack patterns 必須與 canonical episode type exact equality/)
})

test('negative：canonical episode type 沒有 recording artifact 時不得空集合 PASS', (t) => {
  const fixture = makeFixture(t)
  const child = fixture.run('--lane', 'recording')
  assert.equal(child.status, 1, output(child))
  assert.match(output(child), /wed 的 canonical episode type 沒有 recording lane artifact，不得空集合 PASS/)
})

test('negative：artifact id 逗號串接碰撞必須在 exact equality gate 拒絕', (t) => {
  const fixture = makeRecordingFixture(t)
  const mergedId = fixture.receipt.artifacts.map((artifact) => artifact.id).join(',')
  fixture.receipt.artifacts = [{ ...fixture.receipt.artifacts[0], id: mergedId }]
  fixture.writeReceipt()
  for (const lane of ['recording', 'all']) {
    const child = fixture.run('--lane', lane)
    assert.equal(child.status, 1, output(child))
    assert.equal(child.stdout, '')
    assert.equal(child.stderr, 'FAIL production receipt: artifact id/order 必須與 canonical episode type exact equality\n')
  }
})

for (const token of ['toString', 'constructor', '__proto__']) {
  test(`CLI：繼承屬性 ${token} 也是未知參數，不得靜默 PASS`, (t) => {
    const fixture = makeRecordingFixture(t)
    const child = fixture.run('--lane', 'recording', token, 'bogus')
    assert.equal(child.status, 1, output(child))
    assert.equal(child.stdout, '')
    assert.equal(child.stderr, `FAIL production receipt: 未知參數：${token}\n`)
  })
}

test('recording lane：registry 新增無關集仍拒絕舊 receipt，並明示當前集接續限制', (t) => {
  const fixture = makeRecordingFixture(t)
  assert.equal(fixture.run('--lane', 'recording').status, 0)
  const receiptBefore = fs.readFileSync(fixture.receiptPath)
  const registryPath = path.join(fixture.podcastDir, 'episode-registry.json')
  const registry = JSON.parse(fs.readFileSync(registryPath, 'utf8'))
  const ep52Before = structuredClone(registry.episodes.ep52)
  registry.episodes.ep53 = {
    ...ep52Before, episode: 53, air_date: '2026-09-09', weekday: 'wed', slot_type: 'wed',
    previous_published_episode: 'ep52', status: 'planned',
  }
  fs.writeFileSync(registryPath, `${JSON.stringify(registry, null, 2)}\n`)
  assert.deepEqual(registry.episodes.ep52, ep52Before)
  const child = fixture.run('--lane', 'recording')
  assert.equal(child.status, 1, output(child))
  assert.equal(child.stdout, '')
  assert.equal(child.stderr, 'FAIL production receipt: episode_registry_sha256 不一致；recording 接續只適用同一版本的當前集，請由操作者確認交接版本，不得改寫 receipt 或回填日期\n')
  assert.deepEqual(fs.readFileSync(fixture.receiptPath), receiptBefore)
  const all = fixture.run()
  assert.equal(all.status, 1, output(all))
  assert.equal(all.stderr, 'FAIL production receipt: episode_registry_sha256 不一致\n')
})

test('CLI：未知參數、重複參數、缺值、非法 lane 一律拒絕', (t) => {
  const fixture = makeRecordingFixture(t)
  const cases = [
    [['--release-ready'], /未知參數：--release-ready/],
    [['--lane', 'recording', '--lane', 'all'], /--lane 重複/],
    [['--lane'], /--lane 缺值/],
    [['--lane', '--podcast-dir'], /--lane 缺值/],
    [['--lane', 'release'], /--lane 只能是 all、recording，收到 release/],
  ]
  for (const [extraArgs, expected] of cases) {
    const child = fixture.run(...extraArgs)
    assert.equal(child.status, 1, `${extraArgs.join(' ')}：${output(child)}`)
    assert.match(output(child), expected)
  }
})

test('negative：recording artifact 的 patterns 造假必紅', (t) => {
  const fixture = makeRecordingFixture(t)
  fixture.receipt.artifacts.find((artifact) => artifact.id === 'revealScan').patterns = [
    'reveal-scan-contract.json', 'extra.json',
  ]
  fixture.writeReceipt()
  const child = fixture.run('--lane', 'recording')
  assert.equal(child.status, 1, output(child))
  assert.match(output(child), /revealScan patterns 必須與 canonical episode type exact equality/)
})

// 刻意的盲點：recording 驗收不對 release artifact 的 state/files 表態，
// 所以 release lane 自報 canonical 只有預設全量 lane 擋得住。
test('recording lane：release artifact 謊報 canonical 不影響 recording 判定，全量 lane 才擋', (t) => {
  const fixture = makeRecordingFixture(t)
  const beforeRecording = fixture.run('--lane', 'recording')
  assert.equal(beforeRecording.status, 0, output(beforeRecording))
  const beforeAll = fixture.run('--lane', 'all')
  assert.equal(beforeAll.status, 1, output(beforeAll))
  assert.equal(beforeAll.stderr, 'FAIL production receipt: recordingMarketPack state 必須是 canonical，收到 absent\n')

  for (const artifact of fixture.receipt.artifacts) {
    if (artifact.lane !== 'release' || artifact.id === 'marketPack') continue
    artifact.state = 'canonical'
    artifact.files = artifact.patterns.map((name) => {
      const file = path.join(fixture.episodeDir, name)
      fs.writeFileSync(file, '{"release":true}\n')
      return { path: `${fixture.episodeArg}/${name}`, sha256: sha256(file) }
    })
  }
  const marketPack = fixture.receipt.artifacts.find((artifact) => artifact.id === 'marketPack')
  marketPack.state = 'canonical'
  fixture.writeReceipt()
  assert.equal(fs.existsSync(path.join(fixture.episodeDir, 'market-pack.json')), false)

  const recording = fixture.run('--lane', 'recording')
  assert.equal(recording.status, 0, output(recording))

  const all = fixture.run('--lane', 'all')
  assert.equal(all.status, 1, output(all))
  assert.equal(all.stdout, '')
  assert.equal(all.stderr, 'FAIL production receipt: marketPack canonical pattern 沒有檔案：market-pack.json\n')
})
