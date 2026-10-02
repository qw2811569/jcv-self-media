#!/usr/bin/env node

import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

const triggerSource = path.join(import.meta.dirname, 'post-close-trigger.sh')
const plistSource = path.join(import.meta.dirname, 'com.jiucai.podcast.postclose.plist')
const activeEpisodeCheckSource = path.join(import.meta.dirname, 'check-active-episode-date.mjs')
const episodeContractSource = path.join(import.meta.dirname, 'lib', 'episode-contract.mjs')
const episodeTypesSource = path.join(import.meta.dirname, 'episode-types.json')
const handoffReceiptWriterSource = path.join(import.meta.dirname, 'lib', 'write-cowork-handoff-receipt.py')
const marketClosureSource = path.join(import.meta.dirname, 'lib', 'market-closure.mjs')
const resolveMarketBaselineSource = path.join(import.meta.dirname, 'resolve-market-baseline.mjs')

// 建 fixture 目錄與跑 trigger 拆成兩步：週三補跑格（16:00／17:30）的整個論點就是
// 「同一棵樹、同一支腳本、不同時間再跑一次」，所以「跑」要能脫離「建」獨立呼叫。
// makeFixture 仍是原本的一次建、一次跑，既有測試零變動。
function setupFixtureDir(t, {
  today = '2026-08-26',
  conferences = [],
  postcloseCanonical = null,
  existingWitness = null,
  registryEntry = {},
  existingArtifacts = {},
  existingFiles = {},
  existingSymlinks = {},
  preclose = true,
} = {}) {
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'post-close-trigger-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  const toolsDir = path.join(podcastDir, 'tools')
  fs.mkdirSync(path.join(toolsDir, 'lib'), { recursive: true })
  fs.copyFileSync(triggerSource, path.join(toolsDir, 'post-close-trigger.sh'))
  fs.copyFileSync(activeEpisodeCheckSource, path.join(toolsDir, 'check-active-episode-date.mjs'))
  fs.copyFileSync(episodeContractSource, path.join(toolsDir, 'lib', 'episode-contract.mjs'))
  fs.copyFileSync(marketClosureSource, path.join(toolsDir, 'lib', 'market-closure.mjs'))
  fs.copyFileSync(resolveMarketBaselineSource, path.join(toolsDir, 'resolve-market-baseline.mjs'))
  fs.copyFileSync(episodeTypesSource, path.join(toolsDir, 'episode-types.json'))
  fs.copyFileSync(handoffReceiptWriterSource, path.join(toolsDir, 'lib', 'write-cowork-handoff-receipt.py'))
  for (const name of ['ensure-production-episode.mjs', 'rollover-episode-registry.mjs', 'sync-published-registry.py']) {
    fs.copyFileSync(path.join(import.meta.dirname, name), path.join(toolsDir, name))
  }
  fs.writeFileSync(path.join(toolsDir, 'run-slot.mjs'), '// fake runner path\n')
  fs.writeFileSync(path.join(toolsDir, 'strategy-evaluation-loop.mjs'), '// fake evaluator path\n')
  fs.writeFileSync(path.join(podcastDir, 'episode-registry.json'), `${JSON.stringify({
    schema_version: 1,
    active_episode: `ep${registryEntry.episode ?? 49}`,
    episodes: {
      [`ep${registryEntry.episode ?? 49}`]: {
        episode: 49,
        air_date: '2026-08-26',
        weekday: 'wed',
        slot_type: 'wed',
        previous_published_episode: 'ep48',
        status: 'in_production',
        exception: null,
        ...registryEntry,
      },
    },
  }, null, 2)}\n`)
  const episodeArg = `ep${registryEntry.episode ?? 49}`
  fs.mkdirSync(path.join(podcastDir, episodeArg), { recursive: true })
  const preclosePath = path.join(podcastDir, episodeArg, 'editorial-intake.preclose.json')
  let precloseBytesBefore = null
  if (preclose) {
    precloseBytesBefore = `${JSON.stringify({
      episode: episodeArg.toUpperCase(),
      air_date: `${today}(${registryEntry.weekday === 'fri' ? 'Fri' : 'Wed'})`,
      investor_conferences: conferences,
    }, null, 2)}\n`
    fs.writeFileSync(preclosePath, precloseBytesBefore)
  }
  for (const [name, body] of Object.entries(existingArtifacts)) {
    fs.writeFileSync(path.join(podcastDir, episodeArg, name), body)
  }
  // podcastDir-relative，含巢狀路徑（cowork/brief.research.json、cowork/staged/…）。
  for (const [relative, body] of Object.entries(existingFiles)) {
    const target = path.join(podcastDir, relative)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, body)
  }
  for (const [relative, linkTarget] of Object.entries(existingSymlinks)) {
    const target = path.join(podcastDir, relative)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.symlinkSync(linkTarget, target)
  }
  if (postcloseCanonical !== null) {
    fs.writeFileSync(
      path.join(podcastDir, episodeArg, 'editorial-intake.postclose-delta.json'),
      `${JSON.stringify(postcloseCanonical, null, 2)}\n`,
    )
  }
  const witnessPath = path.join(podcastDir, '.tmp', 'post-close', 'latest.json')
  let witnessBytesBefore = null
  if (existingWitness !== null) {
    fs.mkdirSync(path.dirname(witnessPath), { recursive: true })
    witnessBytesBefore = `${JSON.stringify(existingWitness, null, 2)}\n`
    fs.writeFileSync(witnessPath, witnessBytesBefore)
  }
  return { podcastDir, toolsDir, episodeArg, preclosePath, precloseBytesBefore, witnessPath, witnessBytesBefore }
}

function runTrigger(fixture, fakeNodeBody, {
  today = '2026-08-26',
  dow = '3',
  now = `${today}T17:30:00+08:00`,
  env = {},
} = {}) {
  const { podcastDir, toolsDir, preclosePath, witnessPath, precloseBytesBefore, witnessBytesBefore } = fixture
  const fakeNode = path.join(podcastDir, 'fake-node.sh')
  const delegatedBody = fakeNodeBody.replace(
    /^#!\/bin\/bash\n/,
    `#!/bin/bash\ncase "$1" in\n  *check-active-episode-date.mjs|*ensure-production-episode.mjs|*resolve-market-baseline.mjs) exec "${process.execPath}" "$@" ;;\nesac\n`,
  )
  fs.writeFileSync(fakeNode, delegatedBody, { mode: 0o755 })
  const child = spawnSync(
    '/bin/bash',
    [path.join(toolsDir, 'post-close-trigger.sh'), fakeNode],
    {
      cwd: podcastDir,
      encoding: 'utf8',
      env: {
        ...process.env,
        PODCAST_TEST_DOW: dow,
        PODCAST_TEST_TODAY: today,
        PODCAST_TEST_NOW: now,
        PODCAST_DISABLE_DESKTOP_ALERT: '1',
        ...env,
      },
    },
  )
  const witnessBytesAfter = fs.existsSync(witnessPath) ? fs.readFileSync(witnessPath, 'utf8') : null
  const witness = witnessBytesAfter === null ? null : JSON.parse(witnessBytesAfter)
  const alertsDir = path.join(podcastDir, '.tmp', 'post-close', 'alerts')
  const alerts = fs.existsSync(alertsDir) ? fs.readdirSync(alertsDir).filter((name) => name.endsWith('.json')) : []
  const preclosePathAfter = fs.existsSync(preclosePath) ? fs.readFileSync(preclosePath, 'utf8') : null
  const precloseReceiptPath = path.join(podcastDir, '.tmp', 'post-close', 'preclose-latest.json')
  const precloseReceipt = fs.existsSync(precloseReceiptPath)
    ? JSON.parse(fs.readFileSync(precloseReceiptPath, 'utf8'))
    : null
  const lines = (name) => {
    const file = path.join(podcastDir, name)
    return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n') : []
  }
  const read = (name) => {
    const file = path.join(podcastDir, name)
    return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null
  }
  // log 檔名用的是真實日期（STAMP），不是 PODCAST_TEST_TODAY，所以不能寫死。
  const logDir = path.join(podcastDir, '.tmp', 'post-close')
  const logText = () => (fs.existsSync(logDir) ? fs.readdirSync(logDir) : [])
    .filter((name) => name.endsWith('.log'))
    .map((name) => fs.readFileSync(path.join(logDir, name), 'utf8'))
    .join('\n')
  return {
    podcastDir, child, witness, witnessBytesBefore, witnessBytesAfter, alerts,
    preclose: { bytesBefore: precloseBytesBefore, bytesAfter: preclosePathAfter, receipt: precloseReceipt },
    lines, read, logText,
  }
}

function makeFixture(t, fakeNodeBody, options = {}) {
  return runTrigger(setupFixtureDir(t, options), fakeNodeBody, options)
}

// 當集有效 witness 的形狀。fake node 會把 check-post-close-witness 判成通過，
// 所以這裡的內容只要能被讀成 JSON、且 bytes 可比對即可。
const CURRENT_WITNESS = Object.freeze({
  schema_version: 'post-close-operational-witness/v1',
  status: 'RECORDING_DATA_READY_RELEASE_BLOCKED',
  phase: 'release-best-effort',
  run_id: 'fixture-run',
})
const DELIVERED_RECEIPT = (episode) => `${JSON.stringify({
  schema_version: 'post-close-cowork-handoff/v1',
  episode,
  status: 'RESEARCH_INPUT_READY',
  prepare_exit_code: 0,
  check_exit_code: 0,
  cowork_execution_verified: false,
}, null, 2)}\n`
const BLOCKED_RECEIPT = (episode) => `${JSON.stringify({
  schema_version: 'post-close-cowork-handoff/v1',
  episode,
  status: 'BLOCKED',
  prepare_exit_code: 9,
  check_exit_code: -1,
  cowork_execution_verified: false,
}, null, 2)}\n`

function fridayOptions() {
  return {
    today: '2026-09-04',
    dow: '5',
    now: '2026-09-04T15:30:00+08:00',
    conferences: [{
      stock_id: '2851',
      name: '中再保',
      start_date: '2026-09-04',
      end_date: '2026-09-04',
      time: '16:00',
    }],
    registryEntry: {
      episode: 52,
      air_date: '2026-09-04',
      weekday: 'fri',
      slot_type: 'fri',
      previous_published_episode: 'ep51',
    },
  }
}

const WEDNESDAY_EP53 = {
  today: '2026-09-09', dow: '3', now: '2026-09-09T15:01:00+08:00',
  registryEntry: { episode: 53, air_date: '2026-09-09', weekday: 'wed', slot_type: 'wed', previous_published_episode: 'ep52' },
}

// fake node 把每一次呼叫記進 invocations，並在交接當下把 witness 複製一份出來——
// 「交接後 witness 沒被改寫」這種動態宣稱只能從被測程序**外面**取證，
// 讀 shell 原始碼看不出來。
const RAW_FIRST_FAKE_NODE = (handoffExit, checkExit) => `#!/bin/bash
if [ "$1" = "--version" ]; then echo v24.13.1; exit 0; fi
printf '%s\\n' "$*" >> invocations
if [[ "$1" == *run-cowork-handoff.mjs ]]; then
  cp .tmp/post-close/latest.json witness-at-handoff.json
  exit ${handoffExit}
fi
if [[ "$1" == *check-cowork-brief.mjs ]]; then exit ${checkExit}; fi
exit 0
`

const digest = (value) => crypto.createHash('sha256').update(value).digest('hex')

for (const [handoffExit, checkExit] of [[0, 0], [9, -1], [0, 8]]) {
  test(`EP53 週三 raw-first：原料→witness→交接，release／出圖不跑；prepare=${handoffExit}/check=${checkExit} 不改錄音結果`, t => {
    const f = makeFixture(t, RAW_FIRST_FAKE_NODE(handoffExit, checkExit), WEDNESDAY_EP53)
    assert.equal(f.child.status, handoffExit || checkExit, f.child.stderr)

    // 順序與參數逐一釘住：只斷言「有出現某字串」抓不到把 checker 排到 producer 前面這種錯。
    assert.deepEqual(f.lines('invocations'), [
      'tools/check-editorial-intake.mjs auto --phase preclose',
      'tools/collect-editorial-intake.mjs --episode auto --phase postclose --week 2026-09-07 --baseline 2026-09-04',
      'tools/check-editorial-intake.mjs auto --phase postclose',
      'tools/collect-market-pack.mjs --episode ep53 --week 2026-09-07 --baseline 2026-09-04',
      'tools/check-market-pack.mjs --pack ep53/market-pack.draft.json',
      'tools/promote-draft.mjs ep53 market-pack',
      'tools/collect-sector-board.mjs --episode ep53 --baseline 2026-09-04 --end 2026-09-09',
      'tools/check-sector-board.mjs --scan ep53/sector-board.draft.json --market-pack ep53/market-pack.json',
      'tools/promote-draft.mjs ep53 sector-board',
      // 升格後再驗 canonical 本體一次：交接出去的是 canonical，不是 draft。
      'tools/check-market-pack.mjs --pack ep53/market-pack.json',
      'tools/check-sector-board.mjs --scan ep53/sector-board.json --market-pack ep53/market-pack.json',
      'tools/collect-weekly-scorecard.mjs --episode ep53',
      'tools/verify-weekly-scorecard.mjs --episode ep53 --data-only',
      'tools/run-slot.mjs --episode auto --lane recording --dry-run --week 2026-09-07 --baseline 2026-09-04 --end 2026-09-09',
      'tools/run-slot.mjs --episode auto --lane recording --week 2026-09-07 --baseline 2026-09-04 --end 2026-09-09',
      'tools/strategy-evaluation-loop.mjs --as-of 2026-09-09',
      'tools/run-cowork-handoff.mjs --episode ep53 --phase research --mode prepare',
      ...(handoffExit === 0 ? ['tools/check-cowork-brief.mjs --episode ep53 --phase research --check'] : []),
    ])

    assert.equal(f.witness.status, 'RECORDING_DATA_READY_RELEASE_BLOCKED')
    assert.equal(f.witness.phase, 'release-best-effort')
    assert.equal(f.witness.exit_code, 0)
    assert.equal(f.witness.recording_lane_exit_code, 0)
    assert.equal(f.witness.release_lane_exit_code, -1)
    assert.equal(f.witness.strategy_evaluation_exit_code, 0)
    assert.match(f.witness.message, /release lane 與 HTML\/JPG 出圖刻意未執行/u)
    // 交接失敗只走 emit_alert（log + 桌面通知）並記在 cowork-handoff-latest.json；
    // 盤後 alert receipt 專屬於「原料沒就緒」，不該被交接結果污染。
    assert.deepEqual(f.alerts, [])

    const receipt = JSON.parse(fs.readFileSync(path.join(f.podcastDir, '.tmp/post-close/cowork-handoff-latest.json'), 'utf8'))
    assert.equal(receipt.episode, 'ep53')
    assert.equal(receipt.status, handoffExit === 0 && checkExit === 0 ? 'RESEARCH_INPUT_READY' : 'BLOCKED')
    assert.equal(receipt.cowork_execution_verified, false)
    assert.equal(receipt.prepare_exit_code, handoffExit)
    assert.equal(receipt.check_exit_code, checkExit)
  })
}

test('EP53 週三 raw-first：renderer 一次都沒被呼叫，release lane 也沒有', t => {
  const f = makeFixture(t, RAW_FIRST_FAKE_NODE(0, 0), WEDNESDAY_EP53)
  assert.equal(f.child.status, 0, f.child.stderr)
  const calls = f.lines('invocations').join('\n')
  assert.doesNotMatch(calls, /gen-weekly-scorecard\.mjs/u)
  assert.doesNotMatch(calls, /--lane release/u)
  assert.doesNotMatch(calls, /--lane all/u)
  // 對帳單只以 --data-only 驗過，沒有任何一次是 full 模式。
  const scorecardVerifies = f.lines('invocations').filter((line) => line.includes('verify-weekly-scorecard.mjs'))
  assert.equal(scorecardVerifies.length, 1)
  assert.ok(scorecardVerifies[0].endsWith('--data-only'), scorecardVerifies[0])
})

test('EP53 週三 raw-first：交接後 witness bytes 不再變動（brief 綁的 SHA 不會當場失效）', t => {
  const f = makeFixture(t, RAW_FIRST_FAKE_NODE(0, 0), WEDNESDAY_EP53)
  assert.equal(f.child.status, 0, f.child.stderr)
  const atHandoff = fs.readFileSync(path.join(f.podcastDir, 'witness-at-handoff.json'), 'utf8')
  assert.equal(digest(atHandoff), digest(f.witnessBytesAfter))
})

test('EP53 週三 raw-first negative：原料 checker 紅就停在原地，不寫 READY、不交接', t => {
  const f = makeFixture(t, `#!/bin/bash
if [ "$1" = "--version" ]; then echo v24.13.1; exit 0; fi
printf '%s\\n' "$*" >> invocations
case "$1" in
  *verify-weekly-scorecard.mjs) exit 5 ;;
  *) exit 0 ;;
esac
`, WEDNESDAY_EP53)
  assert.equal(f.child.status, 5, `${f.child.stdout}${f.child.stderr}`)
  assert.equal(f.witness.status, 'BLOCKED')
  assert.equal(f.witness.phase, 'weekly-scorecard-data-only-verify')
  assert.equal(f.witness.exit_code, 5)
  assert.equal(f.alerts.length, 1)
  const calls = f.lines('invocations').join('\n')
  assert.match(calls, /verify-weekly-scorecard\.mjs --episode ep53 --data-only/u)
  assert.doesNotMatch(calls, /run-slot\.mjs/u)
  assert.doesNotMatch(calls, /strategy-evaluation-loop\.mjs/u)
  assert.doesNotMatch(calls, /run-cowork-handoff\.mjs/u)
  assert.equal(fs.existsSync(path.join(f.podcastDir, '.tmp/post-close/cowork-handoff-latest.json')), false)
})

test('EP53 週三 raw-first negative：沒有盤前底就 fail closed，不憑空建 postclose delta', t => {
  const f = makeFixture(t, RAW_FIRST_FAKE_NODE(0, 0), { ...WEDNESDAY_EP53, preclose: false })
  assert.equal(f.child.status, 2, `${f.child.stdout}${f.child.stderr}`)
  assert.equal(f.witness.status, 'BLOCKED')
  assert.equal(f.witness.phase, 'editorial-intake-preclose-missing')
  assert.match(f.witness.message, /缺 preclose 與 late-start 候選底/u)
  assert.equal(f.alerts.length, 1)
  assert.deepEqual(f.lines('invocations'), [])
})

test('EP59 週三 raw-first：已驗 late-start 取代 preclose/postclose，canonical market／sector／scorecard 仍照常跑', t => {
  const lateStartBytes = '{"schema_version":"editorial-intake/late-start-v1","episode":"EP59","phase":"late-start"}\n'
  const options = {
    today: '2026-09-30', dow: '3', now: '2026-09-30T16:00:00+08:00', preclose: false,
    registryEntry: { episode: 59, air_date: '2026-09-30', weekday: 'wed', slot_type: 'wed', previous_published_episode: 'ep58' },
    existingFiles: { 'ep59/editorial-intake.late-start.json': lateStartBytes },
  }
  const f = makeFixture(t, RAW_FIRST_FAKE_NODE(0, 0), options)
  assert.equal(f.child.status, 0, `${f.child.stdout}${f.child.stderr}`)

  const calls = f.lines('invocations')
  assert.ok(calls.includes('tools/check-editorial-intake.mjs auto --phase late-start'))
  assert.doesNotMatch(calls.join('\n'), /editorial-intake\.(?:preclose|postclose-delta)|--phase (?:preclose|postclose)/u)
  for (const expected of [
    'tools/collect-market-pack.mjs --episode ep59 --week 2026-09-28 --baseline 2026-09-24',
    'tools/collect-sector-board.mjs --episode ep59 --baseline 2026-09-24 --end 2026-09-30',
    'tools/collect-weekly-scorecard.mjs --episode ep59',
    'tools/verify-weekly-scorecard.mjs --episode ep59 --data-only',
  ]) assert.ok(calls.includes(expected), expected)
  assert.equal(f.read('ep59/editorial-intake.late-start.json'), lateStartBytes)
  assert.equal(f.read('ep59/editorial-intake.postclose-delta.json'), null)
  assert.match(f.witness.message, /late-start editorial intake 已就緒/u)
})

for (const [label, options] of [
  ['preclose', { preclose: true }],
  ['postclose', { preclose: false, postcloseCanonical: { schema_version: 'fixture' } }],
]) {
  test(`EP59 late-start negative：與 ${label} 同時存在時停止，不混用候選底`, t => {
    const f = makeFixture(t, RAW_FIRST_FAKE_NODE(0, 0), {
      today: '2026-09-30', dow: '3', now: '2026-09-30T16:00:00+08:00',
      registryEntry: { episode: 59, air_date: '2026-09-30', weekday: 'wed', slot_type: 'wed', previous_published_episode: 'ep58' },
      existingFiles: { 'ep59/editorial-intake.late-start.json': '{"phase":"late-start"}\n' },
      ...options,
    })
    assert.equal(f.child.status, 2, `${f.child.stdout}${f.child.stderr}`)
    assert.equal(f.witness.phase, 'editorial-intake-provenance-conflict')
    assert.doesNotMatch(f.lines('invocations').join('\n'), /check-editorial-intake|collect-market-pack|collect-sector-board|collect-weekly-scorecard/u)
  })
}

// EP59 2026-09-30：首次交付已走 late-start，但 17:00／17:30／18:00 的重試仍硬驗 preclose，
// 三格都 ENOENT；上游 W04 解除後沒有排程能接手建 brief。重試必須走同一個 provenance 分支。
const EP59_LATE_START_RETRY = {
  today: '2026-09-30', dow: '3', now: '2026-09-30T17:00:00+08:00', preclose: false,
  registryEntry: { episode: 59, air_date: '2026-09-30', weekday: 'wed', slot_type: 'wed', previous_published_episode: 'ep58' },
  existingWitness: CURRENT_WITNESS,
}
test('EP59 重試：late-start 集補跑交接只驗 late-start，不再因 preclose ENOENT 空轉；仍不重抓、不改 witness', t => {
  const f = makeFixture(t, RETRY_FAKE_NODE('if [[ "$*" == *"--phase preclose"* ]]; then echo "preclose ENOENT" >&2; exit 1; fi'), {
    ...EP59_LATE_START_RETRY,
    existingFiles: {
      '.tmp/post-close/cowork-handoff-latest.json': BLOCKED_RECEIPT('ep59'),
      'ep59/editorial-intake.late-start.json': '{"phase":"late-start"}\n',
    },
  })
  assert.equal(f.child.status, 0, `${f.child.stdout}${f.child.stderr}`)
  assert.deepEqual(f.lines('invocations'), [
    'tools/check-post-close-witness.mjs --check --episode ep59',
    'tools/check-editorial-intake.mjs auto --phase late-start',
    'tools/check-market-pack.mjs --pack ep59/market-pack.json',
    'tools/check-sector-board.mjs --scan ep59/sector-board.json --market-pack ep59/market-pack.json',
    'tools/verify-weekly-scorecard.mjs --episode ep59 --data-only',
    'tools/run-cowork-handoff.mjs --episode ep59 --phase research --mode prepare',
    'tools/check-cowork-brief.mjs --episode ep59 --phase research --check',
  ])
  assert.equal(f.witnessBytesAfter, f.witnessBytesBefore)
  assert.match(f.logText(), /RETRY_HANDOFF ep59/u)
  assert.doesNotMatch(f.logText(), /RETRY_BLOCKED/u)
})

test('EP59 重試 negative：late-start 與 preclose 並存時停下，不混用候選底、不補跑交接', t => {
  const f = makeFixture(t, RETRY_FAKE_NODE(), {
    ...EP59_LATE_START_RETRY,
    preclose: true,
    existingFiles: {
      '.tmp/post-close/cowork-handoff-latest.json': BLOCKED_RECEIPT('ep59'),
      'ep59/editorial-intake.late-start.json': '{"phase":"late-start"}\n',
    },
  })
  assert.equal(f.child.status, 2, `${f.child.stdout}${f.child.stderr}`)
  assert.equal(f.witnessBytesAfter, f.witnessBytesBefore)
  assert.doesNotMatch(f.lines('invocations').join('\n'), /check-editorial-intake|run-cowork-handoff/u)
  assert.match(f.logText(), /RETRY_BLOCKED episode=ep59 mode=handoff-retry phase=editorial-intake-provenance-conflict exit=2/u)
})

// 「不重抓」這種動態宣稱不能只讀 shell 判斷：讓每一支 collector 一旦被叫到就
// 真的把 canonical 蓋掉，bytes 相等才是它沒被叫到的外部證據。
const EXISTING_CANONICALS = {
  'market-pack.json': '{"fixture":"market-pack"}\n',
  'sector-board.json': '{"fixture":"sector-board"}\n',
  'weekly-scorecard-2026-09-09-data.json': '{"fixture":"scorecard"}\n',
}
const CLOBBERING_COLLECTORS = `
if [[ "$1" == *collect-market-pack.mjs ]]; then echo '{"clobbered":"market-pack"}' > ep53/market-pack.json; exit 0; fi
if [[ "$1" == *collect-sector-board.mjs ]]; then echo '{"clobbered":"sector-board"}' > ep53/sector-board.json; exit 0; fi
if [[ "$1" == *collect-weekly-scorecard.mjs ]]; then echo '{"clobbered":"scorecard"}' > ep53/weekly-scorecard-2026-09-09-data.json; exit 0; fi
if [[ "$1" == *promote-draft.mjs ]]; then echo '{"clobbered":"promote"}' > "ep53/$3.json"; exit 0; fi
`

test('EP53 週三 raw-first：canonical 已存在就跳過重抓，但 checker 一次都不准省', t => {
  const f = makeFixture(t, RAW_FIRST_FAKE_NODE(0, 0).replace(
    /^printf .*$/mu,
    (line) => `${line}${CLOBBERING_COLLECTORS}`,
  ), { ...WEDNESDAY_EP53, existingArtifacts: EXISTING_CANONICALS })
  assert.equal(f.child.status, 0, f.child.stderr)
  assert.deepEqual(f.lines('invocations'), [
    'tools/check-editorial-intake.mjs auto --phase preclose',
    'tools/collect-editorial-intake.mjs --episode auto --phase postclose --week 2026-09-07 --baseline 2026-09-04',
    'tools/check-editorial-intake.mjs auto --phase postclose',
    // 這兩行就是 Codex adversarial fixture 打穿的那個洞：舊寫法只要檔案在，
    // 連 checker 都不會出現在這張清單裡。
    'tools/check-market-pack.mjs --pack ep53/market-pack.json',
    'tools/check-sector-board.mjs --scan ep53/sector-board.json --market-pack ep53/market-pack.json',
    'tools/verify-weekly-scorecard.mjs --episode ep53 --data-only',
    'tools/run-slot.mjs --episode auto --lane recording --dry-run --week 2026-09-07 --baseline 2026-09-04 --end 2026-09-09',
    'tools/run-slot.mjs --episode auto --lane recording --week 2026-09-07 --baseline 2026-09-04 --end 2026-09-09',
    'tools/strategy-evaluation-loop.mjs --as-of 2026-09-09',
    'tools/run-cowork-handoff.mjs --episode ep53 --phase research --mode prepare',
    'tools/check-cowork-brief.mjs --episode ep53 --phase research --check',
  ])
  for (const [name, bytes] of Object.entries(EXISTING_CANONICALS)) {
    assert.equal(f.read(`ep53/${name}`), bytes, `${name} bytes 被動過`)
  }
})

test('EP53 週三 raw-first negative：既有 canonical 壞掉時 BLOCK，不得交接', t => {
  const f = makeFixture(t, `#!/bin/bash
if [ "$1" = "--version" ]; then echo v24.13.1; exit 0; fi
printf '%s\\n' "$*" >> invocations
if [[ "$1" == *check-market-pack.mjs ]]; then exit 7; fi
exit 0
`, { ...WEDNESDAY_EP53, existingArtifacts: EXISTING_CANONICALS })
  assert.equal(f.child.status, 7, `${f.child.stdout}${f.child.stderr}`)
  assert.equal(f.witness.status, 'BLOCKED')
  assert.equal(f.witness.phase, 'market-pack-check')
  const calls = f.lines('invocations').join('\n')
  assert.doesNotMatch(calls, /run-slot\.mjs/u)
  assert.doesNotMatch(calls, /run-cowork-handoff\.mjs/u)
  assert.equal(f.read('.tmp/post-close/cowork-handoff-latest.json'), null)
})


// ---- 已成功交付後的重試（原地重跑 trigger）----
// Codex adversarial fixture 打穿的原始破口：EP53 已有 READY witness、market-pack 與
// sector-board 被故意弄壞，再跑一次 trigger 得到 exit 0、handoffCalled=true、
// 兩個 canonical checker 一次都沒叫、witness 被整份覆寫。下面每一條都對著那個現場。

const RETRY_FAKE_NODE = (overrides = '') => `#!/bin/bash
if [ "$1" = "--version" ]; then echo v24.13.1; exit 0; fi
printf '%s\\n' "$*" >> invocations
${overrides}
exit 0
`

const DELIVERED_EP53 = {
  ...WEDNESDAY_EP53,
  existingArtifacts: EXISTING_CANONICALS,
  existingWitness: CURRENT_WITNESS,
  existingFiles: {
    '.tmp/post-close/cowork-handoff-latest.json': DELIVERED_RECEIPT('ep53'),
    'ep53/cowork/brief.research.json': '{"fixture":"brief"}\n',
  },
}

test('重試：當集已成功交付時只唯讀重驗，不重抓、不重跑 recording、不碰 witness', t => {
  const f = makeFixture(t, RETRY_FAKE_NODE(), DELIVERED_EP53)
  assert.equal(f.child.status, 0, `${f.child.stdout}${f.child.stderr}`)
  assert.deepEqual(f.lines('invocations'), [
    'tools/check-post-close-witness.mjs --check --episode ep53',
    'tools/check-editorial-intake.mjs auto --phase preclose',
    'tools/check-editorial-intake.mjs auto --phase postclose',
    'tools/check-market-pack.mjs --pack ep53/market-pack.json',
    'tools/check-sector-board.mjs --scan ep53/sector-board.json --market-pack ep53/market-pack.json',
    'tools/verify-weekly-scorecard.mjs --episode ep53 --data-only',
    'tools/check-cowork-brief.mjs --episode ep53 --phase research --check',
  ])
  // witness bytes 逐 byte 相同：連 RUNNING 過場都沒寫進去。
  assert.equal(f.witnessBytesAfter, f.witnessBytesBefore)
  assert.equal(digest(f.witnessBytesAfter), digest(f.witnessBytesBefore))
  assert.deepEqual(f.alerts, [])
  // 交接收據沒被重寫成新 run_id：prepare 一次都沒跑。
  assert.equal(f.read('.tmp/post-close/cowork-handoff-latest.json'), DELIVERED_RECEIPT('ep53'))
  assert.match(f.logText(), /RETRY_NOOP ep53/u)
})

test('重試 negative：已交接的 brief 與 current 來源漂移時 BLOCK，且保留舊 witness bytes', t => {
  const f = makeFixture(t, RETRY_FAKE_NODE(
    'if [[ "$1" == *check-cowork-brief.mjs ]]; then exit 6; fi',
  ), DELIVERED_EP53)
  assert.equal(f.child.status, 6, `${f.child.stdout}${f.child.stderr}`)
  assert.equal(f.witnessBytesAfter, f.witnessBytesBefore)
  // BLOCK 不是靜默 prepare：run-cowork-handoff 一次都沒出現。
  assert.doesNotMatch(f.lines('invocations').join('\n'), /run-cowork-handoff\.mjs/u)
  assert.equal(f.read('.tmp/post-close/cowork-handoff-latest.json'), DELIVERED_RECEIPT('ep53'))
  // 診斷寫在既有 log，不另開 witness／alert 收據家族。
  assert.deepEqual(f.alerts, [])
  const log = f.logText()
  assert.match(log, /RETRY_BLOCKED episode=ep53 mode=delivered phase=cowork-brief-recheck exit=6 witness_preserved=true/u)
})

test('重試 negative：既有 canonical 壞掉時 BLOCK，且保留舊 witness bytes', t => {
  const f = makeFixture(t, RETRY_FAKE_NODE(
    'if [[ "$1" == *check-sector-board.mjs ]]; then exit 7; fi',
  ), DELIVERED_EP53)
  assert.equal(f.child.status, 7, `${f.child.stdout}${f.child.stderr}`)
  assert.equal(f.witnessBytesAfter, f.witnessBytesBefore)
  assert.doesNotMatch(f.lines('invocations').join('\n'), /run-cowork-handoff\.mjs/u)
  assert.match(
    f.logText(),
    /RETRY_BLOCKED episode=ep53 mode=delivered phase=sector-board-check exit=7/u,
  )
})

test('重試：交接失敗過但沒人消費 staged 時，補跑交接；仍不重抓、不改 witness', t => {
  const f = makeFixture(t, RETRY_FAKE_NODE(), {
    ...WEDNESDAY_EP53,
    existingArtifacts: EXISTING_CANONICALS,
    existingWitness: CURRENT_WITNESS,
    existingFiles: { '.tmp/post-close/cowork-handoff-latest.json': BLOCKED_RECEIPT('ep53') },
  })
  assert.equal(f.child.status, 0, `${f.child.stdout}${f.child.stderr}`)
  assert.deepEqual(f.lines('invocations'), [
    'tools/check-post-close-witness.mjs --check --episode ep53',
    'tools/check-editorial-intake.mjs auto --phase preclose',
    'tools/check-editorial-intake.mjs auto --phase postclose',
    'tools/check-market-pack.mjs --pack ep53/market-pack.json',
    'tools/check-sector-board.mjs --scan ep53/sector-board.json --market-pack ep53/market-pack.json',
    'tools/verify-weekly-scorecard.mjs --episode ep53 --data-only',
    'tools/run-cowork-handoff.mjs --episode ep53 --phase research --mode prepare',
    'tools/check-cowork-brief.mjs --episode ep53 --phase research --check',
  ])
  assert.equal(f.witnessBytesAfter, f.witnessBytesBefore)
  const receipt = JSON.parse(f.read('.tmp/post-close/cowork-handoff-latest.json'))
  assert.equal(receipt.status, 'RESEARCH_INPUT_READY')
  assert.match(f.logText(), /RETRY_HANDOFF ep53/u)
})

test('重試 negative：staged 產出已存在但交接沒成功時停下，不在消費者背後重建 brief', t => {
  const f = makeFixture(t, RETRY_FAKE_NODE(), {
    ...WEDNESDAY_EP53,
    existingArtifacts: EXISTING_CANONICALS,
    existingWitness: CURRENT_WITNESS,
    existingFiles: {
      '.tmp/post-close/cowork-handoff-latest.json': BLOCKED_RECEIPT('ep53'),
      'ep53/cowork/staged/research-pack.md': '# Cowork 已經開始讀了\n',
    },
  })
  assert.equal(f.child.status, 4, `${f.child.stdout}${f.child.stderr}`)
  assert.equal(f.witnessBytesAfter, f.witnessBytesBefore)
  // 只有分類用的 witness checker 跑過，其餘一律沒動。
  assert.deepEqual(f.lines('invocations'), ['tools/check-post-close-witness.mjs --check --episode ep53'])
  assert.equal(f.read('.tmp/post-close/cowork-handoff-latest.json'), BLOCKED_RECEIPT('ep53'))
  assert.match(
    f.logText(),
    /RETRY_BLOCKED episode=ep53 mode=consumed-drift phase=cowork-staged-consumed exit=4/u,
  )
})

// ---- brief 已落地、交接收據還沒寫完（process 死在 prepare_cowork 中間）----
// prepare_cowork() 先叫 run-cowork-handoff.mjs 寫 brief.research.json，最後才寫
// cowork-handoff-latest.json。process 若剛好死在兩步之間，receipt 會是缺檔或 BLOCKED，
// 但 brief 已經是 Cowork 讀得到的位元組。舊邏輯只看 receipt 的 status==READY 判斷
// 「有沒有人可能已經在讀」，這個窗口會被判成 handoff-retry 而補跑 prepare，
// 在 Cowork 讀到一半時把來源換掉。

for (const [label, receiptFile] of [
  ['交接收據完全缺失（process 死在寫 receipt 之前）', null],
  ['交接收據是 BLOCKED（prepare 或 check 失敗，但 brief 已寫出）', BLOCKED_RECEIPT('ep53')],
]) {
  test(`重試：brief 已落地、${label}、且沒有 staged 產出時，只重驗 brief，不得重跑 prepare`, t => {
    const existingFiles = { 'ep53/cowork/brief.research.json': '{"fixture":"brief"}\n' }
    if (receiptFile !== null) {
      existingFiles['.tmp/post-close/cowork-handoff-latest.json'] = receiptFile
    }
    const f = makeFixture(t, RETRY_FAKE_NODE(), {
      ...WEDNESDAY_EP53,
      existingArtifacts: EXISTING_CANONICALS,
      existingWitness: CURRENT_WITNESS,
      existingFiles,
    })
    assert.equal(f.child.status, 0, `${f.child.stdout}${f.child.stderr}`)
    const calls = f.lines('invocations').join('\n')
    // 地面事實是 brief 已經落地：只准重驗（check-cowork-brief），不准補跑 prepare
    // 或任一 collector——那兩個動作都會在消費者背後換掉已經暴露的位元組。
    assert.doesNotMatch(calls, /run-cowork-handoff\.mjs/u)
    assert.doesNotMatch(calls, /collect-market-pack\.mjs|collect-sector-board\.mjs|collect-weekly-scorecard\.mjs/u)
    assert.match(calls, /check-cowork-brief\.mjs --episode ep53 --phase research --check/u)
    // witness bytes 逐 byte 不變：這輪是唯讀重驗，不是新交付。
    assert.equal(f.witnessBytesAfter, f.witnessBytesBefore)
    assert.equal(digest(f.witnessBytesAfter), digest(f.witnessBytesBefore))
    // brief 本體也不准被覆寫。
    assert.equal(f.read('ep53/cowork/brief.research.json'), '{"fixture":"brief"}\n')
    // receipt 沒被重寫：prepare 沒跑過，就不該有新 run_id／新 status。
    assert.equal(f.read('.tmp/post-close/cowork-handoff-latest.json'), receiptFile)
    assert.match(f.logText(), /RETRY_NOOP ep53/u)
  })
}

test('重試 negative：brief 已落地但與 current 來源漂移（receipt 缺失）時 BLOCK，不得補跑 prepare', t => {
  const f = makeFixture(t, RETRY_FAKE_NODE(
    'if [[ "$1" == *check-cowork-brief.mjs ]]; then exit 6; fi',
  ), {
    ...WEDNESDAY_EP53,
    existingArtifacts: EXISTING_CANONICALS,
    existingWitness: CURRENT_WITNESS,
    existingFiles: { 'ep53/cowork/brief.research.json': '{"fixture":"brief"}\n' },
  })
  assert.equal(f.child.status, 6, `${f.child.stdout}${f.child.stderr}`)
  assert.equal(f.witnessBytesAfter, f.witnessBytesBefore)
  assert.doesNotMatch(f.lines('invocations').join('\n'), /run-cowork-handoff\.mjs/u)
  assert.equal(f.read('ep53/cowork/brief.research.json'), '{"fixture":"brief"}\n')
  assert.equal(fs.existsSync(path.join(f.podcastDir, '.tmp/post-close/cowork-handoff-latest.json')), false)
  assert.match(
    f.logText(),
    /RETRY_BLOCKED episode=ep53 mode=delivered phase=cowork-brief-recheck exit=6 witness_preserved=true/u,
  )
})

for (const witnessState of ['current', 'missing']) {
  for (const targetState of ['present', 'dangling']) {
    test(`brief symlink ${targetState} 與 ${witnessState} witness：保留連結並擋下，不視為可補建`, t => {
      const targetBytes = '{"fixture":"outside-brief"}\n'
      const f = makeFixture(t, RETRY_FAKE_NODE(), {
        ...WEDNESDAY_EP53,
        existingWitness: witnessState === 'current' ? CURRENT_WITNESS : null,
        existingFiles: targetState === 'present' ? { 'source.json': targetBytes } : {},
        existingSymlinks: { 'ep53/cowork/brief.research.json': '../../source.json' },
      })
      assert.equal(f.child.status, 4, `${f.child.stdout}${f.child.stderr}`)
      assert.deepEqual(f.lines('invocations'), [])
      assert.equal(f.witnessBytesAfter, f.witnessBytesBefore)
      assert.equal(fs.readlinkSync(path.join(f.podcastDir, 'ep53/cowork/brief.research.json')), '../../source.json')
      assert.equal(f.read('source.json'), targetState === 'present' ? targetBytes : null)
      assert.match(f.logText(), /phase=cowork-brief-path exit=4/u)
    })
  }
}

for (const state of ['missing', 'invalid']) {
  test(`重試 ${state} witness 加既有 brief 必須保留版本，不退成首次交付`, t => {
    const f = makeFixture(t, RETRY_FAKE_NODE(
      'if [[ "$1" == *check-post-close-witness.mjs ]]; then exit 1; fi',
    ), { ...DELIVERED_EP53, existingWitness: state === 'missing' ? null : { status: 'BROKEN' } })
    assert.notEqual(f.child.status, 0)
    assert.equal(f.witnessBytesAfter, f.witnessBytesBefore)
    assert.equal(f.read('ep53/cowork/brief.research.json'), '{"fixture":"brief"}\n')
    assert.doesNotMatch(f.lines('invocations').join('\n'), /collect-|run-cowork-handoff|run-slot/u)
  })
}

test('重試：舊 witness 過不了 checker 就當首次交付，允許重建', t => {
  const f = makeFixture(t, RETRY_FAKE_NODE(
    'if [[ "$1" == *check-post-close-witness.mjs ]]; then exit 1; fi',
  ), {
    ...WEDNESDAY_EP53,
    existingArtifacts: EXISTING_CANONICALS,
    existingWitness: { schema_version: 'fixture', status: 'BLOCKED' },
  })
  assert.equal(f.child.status, 0, `${f.child.stdout}${f.child.stderr}`)
  assert.equal(f.witness.status, 'RECORDING_DATA_READY_RELEASE_BLOCKED')
  assert.notEqual(f.witnessBytesAfter, f.witnessBytesBefore)
  assert.match(f.lines('invocations').join('\n'), /run-cowork-handoff\.mjs/u)
})

test('EP52 及更早：重試分類完全不介入，舊路徑仍照原樣重跑', t => {
  const f = makeFixture(t, RETRY_FAKE_NODE(), {
    ...fridayOptions(),
    existingWitness: CURRENT_WITNESS,
    existingFiles: { '.tmp/post-close/cowork-handoff-latest.json': DELIVERED_RECEIPT('ep52') },
  })
  assert.equal(f.child.status, 0, `${f.child.stdout}${f.child.stderr}`)
  assert.doesNotMatch(f.lines('invocations').join('\n'), /check-post-close-witness\.mjs/u)
  assert.equal(f.witness.status, 'READY')
})

test('EP52 pilot 不由排程追溯重建 Cowork brief', t => {
  const f = makeFixture(t, `#!/bin/bash
if [ "$1" = "--version" ]; then echo v24.13.1; exit 0; fi
if [[ "$1" == *run-cowork-handoff.mjs || "$1" == *check-cowork-brief.mjs ]]; then
  printf '%s\\n' "$*" >> cowork-invocations
fi
exit 0
`, fridayOptions())
  assert.equal(f.child.status, 0, f.child.stderr)
  assert.equal(f.witness.status, 'READY')
  assert.equal(fs.existsSync(path.join(f.podcastDir, 'cowork-invocations')), false)
  assert.equal(fs.existsSync(path.join(f.podcastDir, '.tmp/post-close/cowork-handoff-latest.json')), false)
})

test('EP53 播出日仍 active EP52 時，在任何 producer 與 Cowork 呼叫前停止', t => {
  const f = makeFixture(t, `#!/bin/bash
if [ "$1" = "--version" ]; then echo v24.13.1; exit 0; fi
printf '%s\\n' "$*" >> invocations
exit 0
`, {
    today: '2026-09-09', dow: '3', now: '2026-09-09T15:01:00+08:00',
    registryEntry: { episode: 52, air_date: '2026-09-04', weekday: 'fri', slot_type: 'fri', previous_published_episode: 'ep51' },
  })
  assert.equal(f.child.status, 2, f.child.stderr)
  assert.equal(f.witness.status, 'BLOCKED')
  assert.equal(f.witness.phase, 'episode-registry')
  assert.equal(fs.existsSync(path.join(f.podcastDir, 'invocations')), false)
  assert.equal(fs.existsSync(path.join(f.podcastDir, '.tmp/post-close/cowork-handoff-latest.json')), false)
})

for (const [handoffExit, checkExit] of [[0, 0], [9, -1], [0, 8]]) {
  test(`EP54 週五 raw-first：intake→recording→witness→交接，release 不跑；prepare=${handoffExit}/check=${checkExit}`, t => {
    const f = makeFixture(t, RAW_FIRST_FAKE_NODE(handoffExit, checkExit), {
      ...fridayOptions(), today: '2026-09-11', now: '2026-09-11T15:30:00+08:00',
      registryEntry: { episode: 54, air_date: '2026-09-11', weekday: 'fri', slot_type: 'fri', previous_published_episode: 'ep53' },
    })
    assert.equal(f.child.status, handoffExit || checkExit, f.child.stderr)
    assert.deepEqual(f.lines('invocations'), [
      'tools/check-editorial-intake.mjs auto --phase preclose',
      'tools/collect-editorial-intake.mjs --episode auto --phase postclose --week 2026-09-07 --baseline 2026-09-04',
      'tools/check-editorial-intake.mjs auto --phase postclose',
      'tools/prepare-reveal-inputs.mjs --episode ep54 --source previous-window --price-start 2026-09-04 --write',
      'tools/check-definition-lock.mjs ep54',
      'tools/init-reveal-adjudication.mjs ep54',
      'tools/run-slot.mjs --episode auto --lane recording --dry-run --week 2026-09-07 --baseline 2026-09-04 --end 2026-09-11',
      'tools/run-slot.mjs --episode auto --lane recording --week 2026-09-07 --baseline 2026-09-04 --end 2026-09-11',
      'tools/strategy-evaluation-loop.mjs --as-of 2026-09-11',
      'tools/run-cowork-handoff.mjs --episode ep54 --phase research --mode prepare',
      ...(handoffExit === 0 ? ['tools/check-cowork-brief.mjs --episode ep54 --phase research --check'] : []),
    ])
    // 週五線的原料是 postclose delta + recording lane；週三那組 market/sector/scorecard
    // 不屬於 fri slot，這裡一次都不該出現。
    const calls = f.lines('invocations').join('\n')
    assert.doesNotMatch(calls, /collect-market-pack\.mjs/u)
    assert.doesNotMatch(calls, /collect-sector-board\.mjs/u)
    assert.doesNotMatch(calls, /weekly-scorecard/u)
    assert.equal(f.witness.status, 'RECORDING_DATA_READY_RELEASE_BLOCKED')
    assert.equal(f.witness.phase, 'release-best-effort')
    assert.equal(f.witness.release_lane_exit_code, -1)
    assert.match(f.witness.message, /postclose editorial intake 已就緒/u)
    const receipt = JSON.parse(fs.readFileSync(path.join(f.podcastDir, '.tmp/post-close/cowork-handoff-latest.json'), 'utf8'))
    assert.equal(receipt.status, handoffExit === 0 && checkExit === 0 ? 'RESEARCH_INPUT_READY' : 'BLOCKED')
    assert.equal(receipt.cowork_execution_verified, false)
    assert.equal(receipt.prepare_exit_code, handoffExit)
    assert.equal(receipt.check_exit_code, checkExit)
  })
}

test('negative：Node <22 在 producer 前 fail-closed，寫 witness＋alert', (t) => {
  const fixture = makeFixture(t, `#!/bin/bash\nif [ "$1" = "--version" ]; then echo v15.7.0; exit 0; fi\necho SHOULD_NOT_RUN >> "$(dirname "$0")/invoked"\n`)
  assert.equal(fixture.child.status, 2, `${fixture.child.stdout}${fixture.child.stderr}`)
  assert.equal(fixture.witness.status, 'BLOCKED')
  assert.equal(fixture.witness.phase, 'node-runtime')
  assert.equal(fixture.witness.node_version, 'v15.7.0')
  assert.match(fixture.witness.message, /Node >=22/)
  assert.equal(fixture.alerts.length, 1)
  assert.equal(fs.existsSync(path.join(fixture.podcastDir, 'invoked')), false)
})

test('negative：真 producer 非零會留下 argv、exit、alert，不再只躺在 launchd log', (t) => {
  const fixture = makeFixture(t, `#!/bin/bash
if [ "$1" = "--version" ]; then echo v24.13.1; exit 0; fi
printf '%s\n' "$*" >> "$(dirname "$0")/invocations"
case " $* " in
  *" --dry-run "*) exit 0 ;;
  *) exit 9 ;;
esac
`)
  assert.equal(fixture.child.status, 9, `${fixture.child.stdout}${fixture.child.stderr}`)
  assert.equal(fixture.witness.status, 'BLOCKED')
  assert.equal(fixture.witness.phase, 'recording-producer')
  assert.equal(fixture.witness.exit_code, 9)
  assert.equal(fixture.alerts.length, 1)
  const invocations = fs.readFileSync(path.join(fixture.podcastDir, 'invocations'), 'utf8')
  assert.match(invocations, /tools\/run-slot\.mjs --episode auto --lane recording --dry-run/)
  assert.match(invocations, /tools\/run-slot\.mjs --episode auto --lane recording --week/)
  assert.doesNotMatch(invocations, /--lane release/)
  assert.doesNotMatch(invocations, /strategy-evaluation-loop\.mjs/)
})

test('P0 negative：active 還是過期 EP48 時，在 producer 前 fail-closed，不得重跑舊集', (t) => {
  const fixture = makeFixture(t, `#!/bin/bash
if [ "$1" = "--version" ]; then echo v24.13.1; exit 0; fi
printf '%s\n' "$*" >> "$(dirname "$0")/invocations"
exit 0
`, {
    today: '2026-08-26',
    registryEntry: {
      episode: 48,
      air_date: '2026-08-21',
      weekday: 'fri',
      slot_type: 'fri',
      previous_published_episode: 'ep47',
    },
  })
  assert.equal(fixture.child.status, 2, `${fixture.child.stdout}${fixture.child.stderr}`)
  assert.equal(fixture.witness.status, 'BLOCKED')
  assert.equal(fixture.witness.phase, 'episode-registry')
  assert.match(fixture.witness.message, /拒絕.*重跑舊集/)
  assert.equal(fixture.alerts.length, 1)
  assert.equal(fs.existsSync(path.join(fixture.podcastDir, 'invocations')), false)
})

test('成功也有 READY witness，但不建 alert', (t) => {
  const fixture = makeFixture(t, `#!/bin/bash
if [ "$1" = "--version" ]; then echo v24.13.1; exit 0; fi
exit 0
  `)
  assert.equal(fixture.child.status, 0, `${fixture.child.stdout}${fixture.child.stderr}`)
  assert.equal(fixture.witness.status, 'READY')
  assert.equal(fixture.witness.phase, 'complete')
  assert.equal(fixture.witness.exit_code, 0)
  assert.equal(fixture.witness.recording_lane_exit_code, 0)
  assert.equal(fixture.witness.release_lane_exit_code, 0)
  assert.deepEqual(fixture.alerts, [])
})

const OK_NODE = `#!/bin/bash
if [ "$1" = "--version" ]; then echo v24.13.1; exit 0; fi
exit 0
`

// 前集 ep48 在 registry 還是 in_production；RSS fixture 證明它已上架。
function rssSyncFixture(t) {
  const fixture = setupFixtureDir(t)
  const registryFile = path.join(fixture.podcastDir, 'episode-registry.json')
  const registry = JSON.parse(fs.readFileSync(registryFile, 'utf8'))
  registry.episodes = {
    ep48: { episode: 48, air_date: '2026-08-21', weekday: 'fri', slot_type: 'fri', previous_published_episode: 'ep47', status: 'in_production', exception: null },
    ...registry.episodes,
  }
  fs.writeFileSync(registryFile, `${JSON.stringify(registry, null, 2)}\n`)
  const rssFile = path.join(fixture.podcastDir, 'rss.xml')
  fs.writeFileSync(rssFile, '<rss><channel><item><title>EP.48｜已上架</title><guid>g48</guid>'
    + '<pubDate>Fri, 21 Aug 2026 15:00:00 GMT</pubDate><enclosure url="https://cdn.example/48.mp3" /></item></channel></rss>')
  return { fixture, registryFile, registry, rssFile }
}

test('RSS 上架對帳接線：排程在接班前把 RSS 證實的前集標 published，只動 status', (t) => {
  const { fixture, registryFile, registry, rssFile } = rssSyncFixture(t)
  const run = runTrigger(fixture, OK_NODE, { env: { PODCAST_FIRSTORY_RSS_FILE: rssFile } })
  assert.equal(run.child.status, 0, `${run.child.stdout}${run.child.stderr}`)
  const expected = structuredClone(registry)
  expected.episodes.ep48.status = 'published'
  assert.equal(fs.readFileSync(registryFile, 'utf8'), `${JSON.stringify(expected, null, 2)}\n`)
  assert.match(run.logText(), /PUBLISHED_REGISTRY_SYNC rc=0 \{"status": "UPDATED"/)
  assert.doesNotMatch(run.logText(), /ALERT Firstory RSS/)
  const again = runTrigger(fixture, OK_NODE, { env: { PODCAST_FIRSTORY_RSS_FILE: rssFile } })
  assert.equal(again.child.status, 0, `${again.child.stdout}${again.child.stderr}`)
  assert.match(again.logText(), /PUBLISHED_REGISTRY_SYNC rc=0 \{"status": "NOOP"/)
})

test('RSS 對帳失敗只告警、照常收料，registry bytes 不動', (t) => {
  const { fixture, registryFile, rssFile } = rssSyncFixture(t)
  const before = fs.readFileSync(registryFile)
  fs.rmSync(rssFile)
  const run = runTrigger(fixture, OK_NODE, { env: { PODCAST_FIRSTORY_RSS_FILE: rssFile } })
  assert.equal(run.child.status, 0, `${run.child.stdout}${run.child.stderr}`)
  assert.equal(run.witness.status, 'READY')
  assert.match(run.logText(), /PUBLISHED_REGISTRY_SYNC rc=3 PUBLISHED_REGISTRY_SYNC_UNAVAILABLE/)
  assert.match(run.logText(), /ALERT Firstory RSS 上架對帳失敗（rc=3）/)
  assert.deepEqual(fs.readFileSync(registryFile), before)
})

test('strategy evaluation 非零只留 release witness，不擋錄音、不告警', (t) => {
  const fixture = makeFixture(t, `#!/bin/bash
if [ "$1" = "--version" ]; then echo v24.13.1; exit 0; fi
printf '%s\n' "$*" >> "$(dirname "$0")/invocations"
case "$1" in
  *strategy-evaluation-loop.mjs) exit 7 ;;
  *) exit 0 ;;
esac
`)
  assert.equal(fixture.child.status, 0, `${fixture.child.stdout}${fixture.child.stderr}`)
  assert.equal(fixture.witness.status, 'RECORDING_DATA_READY_RELEASE_BLOCKED')
  assert.equal(fixture.witness.phase, 'release-best-effort')
  assert.equal(fixture.witness.strategy_evaluation_exit_code, 7)
  assert.deepEqual(fixture.alerts, [])
  const invocations = fs.readFileSync(path.join(fixture.podcastDir, 'invocations'), 'utf8')
  assert.match(invocations, /strategy-evaluation-loop\.mjs --as-of 2026-08-26/)
})

test('release lane producer 紅只寫低嚴重度 witness，recording ready 仍 exit 0', (t) => {
  const fixture = makeFixture(t, `#!/bin/bash
if [ "$1" = "--version" ]; then echo v24.13.1; exit 0; fi
printf '%s\n' "$*" >> "$(dirname "$0")/invocations"
case " $* " in
  *" --dry-run "*) exit 0 ;;
  *" --lane release "*) exit 9 ;;
  *" tools/run-slot.mjs "*) exit 3 ;;
  *) exit 0 ;;
esac
`)
  assert.equal(fixture.child.status, 0, `${fixture.child.stdout}${fixture.child.stderr}`)
  assert.equal(fixture.witness.status, 'RECORDING_DATA_READY_RELEASE_BLOCKED')
  assert.equal(fixture.witness.recording_lane_exit_code, 3)
  assert.equal(fixture.witness.release_lane_exit_code, 9)
  assert.deepEqual(fixture.alerts, [])
})

test('release dry-run 紅就跳過 actual，留下明示 sentinel 且不擋錄音', (t) => {
  const fixture = makeFixture(t, `#!/bin/bash
if [ "$1" = "--version" ]; then echo v24.13.1; exit 0; fi
printf '%s\n' "$*" >> "$(dirname "$0")/invocations"
case " $* " in
  *" --lane release --dry-run "*) exit 8 ;;
  *" --lane recording --dry-run "*) exit 0 ;;
  *" --lane recording "*) exit 3 ;;
  *) exit 0 ;;
esac
`)
  assert.equal(fixture.child.status, 0, `${fixture.child.stdout}${fixture.child.stderr}`)
  assert.equal(fixture.witness.status, 'RECORDING_DATA_READY_RELEASE_BLOCKED')
  assert.equal(fixture.witness.phase, 'release-best-effort')
  assert.equal(fixture.witness.recording_lane_exit_code, 3)
  assert.equal(fixture.witness.release_lane_exit_code, -2)
  assert.match(fixture.witness.message, /release dry-run exit 8/)
  assert.match(fixture.witness.message, /release actual exit -2/)
  assert.deepEqual(fixture.alerts, [])

  const releaseInvocations = fs.readFileSync(
    path.join(fixture.podcastDir, 'invocations'),
    'utf8',
  ).trim().split('\n').filter((line) => line.includes('--lane release'))
  assert.equal(releaseInvocations.length, 1)
  assert.match(releaseInvocations[0], /--dry-run/)
})

test('P1 Friday：15:30 不等無關晚場法說，先 collect＋check postclose intake，通過才跑 recording', (t) => {
  const fixture = makeFixture(t, `#!/bin/bash
if [ "$1" = "--version" ]; then echo v24.13.1; exit 0; fi
printf '%s\n' "$*" >> "$(dirname "$0")/invocations"
exit 0
  `, fridayOptions())
  assert.equal(fixture.child.status, 0, `${fixture.child.stdout}${fixture.child.stderr}`)
  assert.equal(fixture.witness.status, 'READY')
  assert.match(fixture.witness.message, /postclose editorial intake 已就緒/u)
  const invocations = fs.readFileSync(path.join(fixture.podcastDir, 'invocations'), 'utf8').trim().split('\n')
  assert.deepEqual(invocations, [
    'tools/check-editorial-intake.mjs auto --phase preclose',
    'tools/collect-editorial-intake.mjs --episode auto --phase postclose --week 2026-08-31 --baseline 2026-08-28',
    'tools/check-editorial-intake.mjs auto --phase postclose',
    'tools/run-slot.mjs --episode auto --lane recording --dry-run --week 2026-08-31 --baseline 2026-08-28 --end 2026-09-04',
    'tools/run-slot.mjs --episode auto --lane recording --week 2026-08-31 --baseline 2026-08-28 --end 2026-09-04',
    'tools/run-slot.mjs --episode auto --lane release --dry-run --week 2026-08-31 --baseline 2026-08-28 --end 2026-09-04',
    'tools/run-slot.mjs --episode auto --lane release --week 2026-08-31 --baseline 2026-08-28 --end 2026-09-04',
    'tools/strategy-evaluation-loop.mjs --as-of 2026-09-04',
  ])
})

test('P1 Friday negative：官方資料延遲使 postclose collect 非零時 fail-closed，不宣稱 READY', (t) => {
  const fixture = makeFixture(t, `#!/bin/bash
if [ "$1" = "--version" ]; then echo v24.13.1; exit 0; fi
printf '%s\n' "$*" >> "$(dirname "$0")/invocations"
case "$1" in
  *collect-editorial-intake.mjs) exit 7 ;;
  *) exit 0 ;;
esac
`, fridayOptions())
  assert.equal(fixture.child.status, 7, `${fixture.child.stdout}${fixture.child.stderr}`)
  assert.equal(fixture.witness.status, 'BLOCKED')
  assert.equal(fixture.witness.phase, 'editorial-intake-postclose-collect')
  assert.match(fixture.witness.message, /官方盤後資料可能尚未齊全/u)
  assert.equal(fixture.alerts.length, 1)
  const invocations = fs.readFileSync(path.join(fixture.podcastDir, 'invocations'), 'utf8')
  assert.match(invocations, /collect-editorial-intake\.mjs --episode auto --phase postclose/u)
  assert.doesNotMatch(invocations, /check-editorial-intake\.mjs auto --phase postclose/u)
  assert.doesNotMatch(invocations, /run-slot\.mjs/u)
  assert.doesNotMatch(invocations, /--lane release/u)
  assert.doesNotMatch(invocations, /strategy-evaluation-loop\.mjs/u)
})

test('P1 Friday negative：postclose checker 非零時 fail-closed，release／evaluation 不得先跑', (t) => {
  const fixture = makeFixture(t, `#!/bin/bash
if [ "$1" = "--version" ]; then echo v24.13.1; exit 0; fi
printf '%s\n' "$*" >> "$(dirname "$0")/invocations"
case " $* " in
  *" tools/check-editorial-intake.mjs auto --phase postclose "*) exit 8 ;;
  *) exit 0 ;;
esac
`, fridayOptions())
  assert.equal(fixture.child.status, 8, `${fixture.child.stdout}${fixture.child.stderr}`)
  assert.equal(fixture.witness.status, 'BLOCKED')
  assert.equal(fixture.witness.phase, 'editorial-intake-postclose-check')
  assert.equal(fixture.alerts.length, 1)
  const invocations = fs.readFileSync(path.join(fixture.podcastDir, 'invocations'), 'utf8')
  assert.match(invocations, /collect-editorial-intake\.mjs/u)
  assert.match(invocations, /check-editorial-intake\.mjs auto --phase postclose/u)
  assert.doesNotMatch(invocations, /run-slot\.mjs/u)
  assert.doesNotMatch(invocations, /--lane release/u)
  assert.doesNotMatch(invocations, /strategy-evaluation-loop\.mjs/u)
})

test('P1 Friday：15:30 hard floor 未到只 DEFERRED，任何 producer 與 canonical collect 都不跑', (t) => {
  const fixture = makeFixture(t, `#!/bin/bash
if [ "$1" = "--version" ]; then echo v24.13.1; exit 0; fi
printf '%s\n' "$*" >> "$(dirname "$0")/invocations"
exit 0
`, {
    ...fridayOptions(),
    now: '2026-09-04T15:29:59+08:00',
  })
  assert.equal(fixture.child.status, 0, `${fixture.child.stdout}${fixture.child.stderr}`)
  assert.equal(fixture.witness.status, 'DEFERRED')
  assert.equal(fixture.witness.phase, 'editorial-intake-postclose-not-before')
  assert.match(fixture.witness.message, /not_before=2026-09-04T15:30:00\+08:00/u)
  assert.deepEqual(fixture.alerts, [])
  const invocations = fs.readFileSync(path.join(fixture.podcastDir, 'invocations'), 'utf8').trim().split('\n')
  assert.deepEqual(invocations, ['tools/check-editorial-intake.mjs auto --phase preclose'])
})

test('P1 Friday 17:30：canonical＋READY witness 已存在時保留 witness bytes，不重跑 collect／recording', (t) => {
  const readyWitness = { schema_version: 'fixture', status: 'READY', phase: 'complete' }
  const fixture = makeFixture(t, `#!/bin/bash
if [ "$1" = "--version" ]; then echo v24.13.1; exit 0; fi
printf '%s\n' "$*" >> "$(dirname "$0")/invocations"
exit 0
  `, {
    ...fridayOptions(),
    now: '2026-09-04T17:30:00+08:00',
    postcloseCanonical: { schema_version: 'fixture' },
    existingWitness: readyWitness,
  })
  assert.equal(fixture.child.status, 0, `${fixture.child.stdout}${fixture.child.stderr}`)
  assert.deepEqual(fixture.witness, readyWitness)
  assert.equal(digest(fixture.witnessBytesAfter), digest(fixture.witnessBytesBefore))
  const invocations = fs.readFileSync(path.join(fixture.podcastDir, 'invocations'), 'utf8').trim().split('\n')
  assert.deepEqual(invocations, [
    'tools/check-editorial-intake.mjs auto --phase preclose',
    'tools/check-editorial-intake.mjs auto --phase postclose',
    'tools/check-post-close-witness.mjs --check --episode ep52',
  ])
})

for (const [prepareExit, checkExit] of [[0, 0], [9, -1], [0, 8]]) {
  test(`EP54 Friday 17:30 補交 Cowork、保留原 witness；prepare=${prepareExit}/check=${checkExit}`, t => {
    // 真 shell 分支、stub 下游；不把接線測試稱為真 EP54 原料或 Desktop 驗收。
    const readyWitness = { schema_version: 'fixture', status: 'READY', phase: 'complete' }
    const f = makeFixture(t, `#!/bin/bash
if [ "$1" = "--version" ]; then echo v24.13.1; exit 0; fi
printf '%s\\n' "$*" >> invocations
if [[ "$1" == *run-cowork-handoff.mjs ]]; then exit ${prepareExit}; fi
if [[ "$1" == *check-cowork-brief.mjs ]]; then exit ${checkExit}; fi
exit 0
`, {
      today: '2026-09-11', dow: '5', now: '2026-09-11T17:30:00+08:00',
      registryEntry: { episode: 54, air_date: '2026-09-11', weekday: 'fri', slot_type: 'fri', previous_published_episode: 'ep53' },
      postcloseCanonical: { schema_version: 'fixture' }, existingWitness: readyWitness,
    })
    assert.equal(f.child.status, prepareExit || checkExit, f.child.stderr)
    assert.equal(f.witnessBytesAfter, f.witnessBytesBefore)
    const calls = fs.readFileSync(path.join(f.podcastDir, 'invocations'), 'utf8').trim().split('\n')
    // 重試分類先跑（witness 有效但沒有成功交接收據＝handoff-retry），
    // 所以 witness checker 排在最前面，後面只有唯讀 checker 與補跑的交接。
    assert.deepEqual(calls, [
      'tools/check-post-close-witness.mjs --check --episode ep54',
      'tools/check-editorial-intake.mjs auto --phase preclose',
      'tools/check-editorial-intake.mjs auto --phase postclose',
      'tools/run-cowork-handoff.mjs --episode ep54 --phase research --mode prepare',
      ...(prepareExit === 0 ? ['tools/check-cowork-brief.mjs --episode ep54 --phase research --check'] : []),
    ])
    // 週三那組 canonical 不屬於 fri slot，重試路徑一樣不該碰。
    assert.doesNotMatch(calls.join('\n'), /check-market-pack\.mjs|check-sector-board\.mjs|weekly-scorecard/u)
    const receipt = JSON.parse(fs.readFileSync(path.join(f.podcastDir, '.tmp/post-close/cowork-handoff-latest.json'), 'utf8'))
    assert.equal(receipt.episode, 'ep54')
    assert.equal(receipt.status, prepareExit === 0 && checkExit === 0 ? 'RESEARCH_INPUT_READY' : 'BLOCKED')
    assert.equal(receipt.cowork_execution_verified, false)
    assert.equal(receipt.prepare_exit_code, prepareExit)
    assert.equal(receipt.check_exit_code, checkExit)
  })
}

test('P1 Friday 17:30 negative：canonical 存在但 READY witness checker 紅時 fail-closed，不靜默 SKIP', (t) => {
  const fixture = makeFixture(t, `#!/bin/bash
if [ "$1" = "--version" ]; then echo v24.13.1; exit 0; fi
printf '%s\n' "$*" >> "$(dirname "$0")/invocations"
case "$1" in
  *check-post-close-witness.mjs) exit 9 ;;
  *) exit 0 ;;
esac
  `, {
    ...fridayOptions(),
    now: '2026-09-04T17:30:00+08:00',
    postcloseCanonical: { schema_version: 'fixture' },
    existingWitness: { status: 'BLOCKED' },
  })
  assert.equal(fixture.child.status, 9, `${fixture.child.stdout}${fixture.child.stderr}`)
  assert.equal(fixture.witness.status, 'BLOCKED')
  assert.equal(fixture.witness.phase, 'post-close-ready-witness')
  assert.equal(fixture.alerts.length, 1)
  const invocations = fs.readFileSync(path.join(fixture.podcastDir, 'invocations'), 'utf8')
  assert.doesNotMatch(invocations, /collect-editorial-intake\.mjs/u)
  assert.doesNotMatch(invocations, /run-slot\.mjs/u)
})

test('P1 Wednesday：不建立 Friday-only postclose delta', (t) => {
  const fixture = makeFixture(t, `#!/bin/bash
if [ "$1" = "--version" ]; then echo v24.13.1; exit 0; fi
printf '%s\n' "$*" >> "$(dirname "$0")/invocations"
exit 0
  `)
  assert.equal(fixture.child.status, 0, `${fixture.child.stdout}${fixture.child.stderr}`)
  assert.doesNotMatch(fixture.witness.message, /postclose editorial intake/u)
  const invocations = fs.readFileSync(path.join(fixture.podcastDir, 'invocations'), 'utf8')
  assert.doesNotMatch(invocations, /editorial-intake/u)
})

// ---- T-1 lane（週二／週四只收盤前底）----
// 這條擋在 same-day gate 之前，所以測試要證明兩件事：該跑的日子真的只跑 preclose，
// 不該跑的日子完全不碰它（而不是靠後面的 gate 收拾）。

// collect 被叫到就真的把盤前底覆寫掉——「沒重收」這件事要能從檔案 bytes 反證，
// 不能只靠讀 shell 說服自己。
const T_MINUS_1_FAKE_NODE = (precloseCollectExit = 0, precloseCheckExit = 0, scorecardExit = 0, q4DueExit = 0) => `#!/bin/bash
if [ "$1" = "--version" ]; then echo v24.13.1; exit 0; fi
printf '%s\\n' "$*" >> invocations
case "$1" in
  *check-industry-q4-due.mjs) exit ${q4DueExit} ;;
  *collect-editorial-intake.mjs)
    echo '{"clobbered":"preclose"}' > "$(ls -d ep*/ | head -1)editorial-intake.preclose.json"
    exit ${precloseCollectExit} ;;
  *check-editorial-intake.mjs) exit ${precloseCheckExit} ;;
  *run-weekly-scorecard.mjs) exit ${scorecardExit} ;;
esac
exit 0
`

for (const [label, options, episodeArg] of [
  ['週二對週三集', {
    today: '2026-09-08', dow: '2',
    registryEntry: { episode: 53, air_date: '2026-09-09', weekday: 'wed', slot_type: 'wed', previous_published_episode: 'ep52' },
  }, 'ep53'],
  ['週四對週五集', {
    today: '2026-09-10', dow: '4',
    registryEntry: { episode: 54, air_date: '2026-09-11', weekday: 'fri', slot_type: 'fri', previous_published_episode: 'ep53' },
  }, 'ep54'],
]) {
  test(`T-1 lane ${label}：週二先獨立出卡，preclose 不写 T 日 witness`, t => {
    const f = makeFixture(t, T_MINUS_1_FAKE_NODE(), options)
    assert.equal(f.child.status, 0, `${f.child.stdout}${f.child.stderr}`)
    // 盤前底已凍結：只重驗，collector 一次都不叫。
    assert.deepEqual(f.lines('invocations'), [
      ...(options.dow === '2' ? [`tools/run-weekly-scorecard.mjs --episode ${episodeArg} --prepare`] : []),
      'tools/check-editorial-intake.mjs auto --phase preclose',
    ])
    // T 日 witness 不得存在：它代表「播出日盤後原料就緒」，前一天寫就是冒充。
    assert.equal(f.witnessBytesAfter, null)
    assert.equal(f.witness, null)
    assert.deepEqual(f.alerts, [])
    assert.equal(f.preclose.receipt.status, 'PRECLOSE_READY')
    assert.equal(f.preclose.receipt.episode, episodeArg)
    assert.equal(f.preclose.receipt.ran_on, options.today)
    assert.equal(f.preclose.receipt.post_close_witness_written, false)
    // 沒跑過的 collector 不給它 exit code：0 只能代表「跑了而且成功」。
    assert.equal(f.preclose.receipt.collect_disposition, 'skipped-existing')
    assert.equal(f.preclose.receipt.collect_exit_code, null)
    // 凍結原件逐 byte 不變。fake node 只要被叫到 collect 就會覆寫它，所以這條有牙。
    assert.equal(f.preclose.bytesAfter, f.preclose.bytesBefore)
  })

  test(`T-1 lane ${label}：還沒有盤前底時才 collect，並在同一輪 check`, t => {
    const f = makeFixture(t, T_MINUS_1_FAKE_NODE(), { ...options, preclose: false })
    assert.equal(f.child.status, 0, `${f.child.stdout}${f.child.stderr}`)
    assert.deepEqual(f.lines('invocations'), [
      ...(options.dow === '2' ? [`tools/run-weekly-scorecard.mjs --episode ${episodeArg} --prepare`] : []),
      // 09-08(Tue) 與 09-10(Thu) 同屬 2026-09-07 那一週，窗參數本來就一樣。
      'tools/collect-editorial-intake.mjs --episode auto --phase preclose --week 2026-09-07 --baseline 2026-09-04',
      'tools/check-editorial-intake.mjs auto --phase preclose',
    ])
    assert.equal(f.witnessBytesAfter, null)
    assert.equal(f.preclose.receipt.status, 'PRECLOSE_READY')
    assert.equal(f.preclose.receipt.episode, episodeArg)
    assert.equal(f.preclose.receipt.collect_disposition, 'ran')
    assert.equal(f.preclose.receipt.collect_exit_code, 0)
  })
}

test('T-1 baseline：雙市場公告確認 2026-09-25 休市時，排程改用最後完整交易日 2026-09-24', t => {
  const f = makeFixture(t, T_MINUS_1_FAKE_NODE(), {
    today: '2026-09-29', dow: '2', preclose: false,
    registryEntry: { episode: 59, air_date: '2026-09-30', weekday: 'wed', slot_type: 'wed', previous_published_episode: 'ep58' },
  })
  assert.equal(f.child.status, 0, `${f.child.stdout}${f.child.stderr}`)
  assert.ok(f.lines('invocations').includes(
    'tools/collect-editorial-intake.mjs --episode auto --phase preclose --week 2026-09-28 --baseline 2026-09-24',
  ))
  assert.equal(f.preclose.receipt.status, 'PRECLOSE_READY')
})

test('T-1 W04 到期：TPEx collect 失敗仍先告警研究未採用，原收料錯誤也保留', t => {
  const f = makeFixture(t, T_MINUS_1_FAKE_NODE(4, 0, 0, 3), {
    today: '2026-09-29', dow: '2', preclose: false,
    registryEntry: { episode: 59, air_date: '2026-09-30', weekday: 'wed', slot_type: 'wed', previous_published_episode: 'ep58' },
  })
  assert.equal(f.child.status, 4, `${f.child.stdout}${f.child.stderr}`)
  const calls = f.lines('invocations')
  assert.equal(calls[0], 'tools/check-industry-q4-due.mjs --episode ep59 --today 2026-09-29')
  assert.ok(calls.includes('tools/collect-editorial-intake.mjs --episode auto --phase preclose --week 2026-09-28 --baseline 2026-09-24'))
  assert.match(f.logText(), /ALERT T-1 產業地圖 W04 到期未完成：ep59/u)
  assert.match(f.logText(), /ALERT T-1 preclose lane 未完成：ep59 collect=4/u)
  assert.equal(f.witnessBytesAfter, null)
})

test('T-1 W04 桌面通知正文具名到期；其他告警仍用原通用正文且 W04 只發一次', t => {
  const options = {
    today: '2026-09-29', dow: '2', preclose: false,
    registryEntry: { episode: 59, air_date: '2026-09-30', weekday: 'wed', slot_type: 'wed', previous_published_episode: 'ep58' },
  }
  const fixture = setupFixtureDir(t, options)
  const osascript = path.join(fixture.podcastDir, 'fake-osascript.sh')
  fs.writeFileSync(osascript, '#!/bin/bash\nprintf "%s\\n" "${@: -1}" >> notification-payloads\n', { mode: 0o755 })
  const f = runTrigger(fixture, T_MINUS_1_FAKE_NODE(4, 0, 7, 3), {
    ...options, env: { PODCAST_DISABLE_DESKTOP_ALERT: '0', PODCAST_OSASCRIPT_BIN: osascript },
  })
  assert.equal(f.child.status, 4, `${f.child.stdout}${f.child.stderr}`)
  const payloads = f.lines('notification-payloads')
  assert.equal(payloads.filter((item) => item.includes('W04 到期未完成')).length, 1)
  assert.ok(payloads.includes('W04 到期未完成：ep59，請看本輪盤後紀錄'))
  assert.ok(payloads.includes('盤後流程需要檢查，請看本輪執行紀錄'))
})

test('T-1 W04 已採用：到期檢查通過，收卡與盤前底照跑', t => {
  const f = makeFixture(t, T_MINUS_1_FAKE_NODE(), {
    today: '2026-09-29', dow: '2',
    registryEntry: { episode: 59, air_date: '2026-09-30', weekday: 'wed', slot_type: 'wed', previous_published_episode: 'ep58' },
  })
  assert.equal(f.child.status, 0, `${f.child.stdout}${f.child.stderr}`)
  assert.equal(f.lines('invocations')[0], 'tools/check-industry-q4-due.mjs --episode ep59 --today 2026-09-29')
  assert.doesNotMatch(f.logText(), /產業地圖 W04 到期未完成/u)
  assert.equal(f.preclose.receipt.status, 'PRECLOSE_READY')
  assert.equal(f.witnessBytesAfter, null)
})

test('T-1 非 W04：不啟動 W04 到期檢查', t => {
  const f = makeFixture(t, T_MINUS_1_FAKE_NODE(), {
    today: '2026-09-08', dow: '2',
    registryEntry: { episode: 53, air_date: '2026-09-09', weekday: 'wed', slot_type: 'wed', previous_published_episode: 'ep52' },
  })
  assert.equal(f.child.status, 0, `${f.child.stdout}${f.child.stderr}`)
  assert.doesNotMatch(f.lines('invocations').join('\n'), /check-industry-q4-due/u)
  assert.doesNotMatch(f.logText(), /產業地圖 W04 到期未完成/u)
})

test('T-1 EP61 非 W04：仍呼叫共用檢查器，NOT_APPLICABLE 不告警且盤前收料照跑', t => {
  const f = makeFixture(t, T_MINUS_1_FAKE_NODE(), {
    today: '2026-10-06', dow: '2', preclose: false,
    registryEntry: { episode: 61, air_date: '2026-10-07', weekday: 'wed', slot_type: 'wed', previous_published_episode: 'ep60' },
  })
  assert.equal(f.child.status, 0, `${f.child.stdout}${f.child.stderr}`)
  const calls = f.lines('invocations')
  assert.equal(calls[0], 'tools/check-industry-q4-due.mjs --episode ep61 --today 2026-10-06')
  assert.ok(calls.some((call) => call.startsWith('tools/collect-editorial-intake.mjs --episode auto --phase preclose')))
  assert.doesNotMatch(f.logText(), /產業地圖 W04 到期未完成/u)
  assert.equal(f.preclose.receipt.status, 'PRECLOSE_READY')
})

test('T-1 lane wrongday：active 已排在更晚日期時，初始化 gate 擋下且不碰 preclose', t => {
  const f = makeFixture(t, T_MINUS_1_FAKE_NODE(), {
    today: '2026-09-08', dow: '2',
    registryEntry: { episode: 54, air_date: '2026-09-11', weekday: 'fri', slot_type: 'fri', previous_published_episode: 'ep53' },
  })
  assert.equal(f.child.status, 2, `${f.child.stdout}${f.child.stderr}`)
  assert.equal(f.witness.status, 'BLOCKED')
  assert.equal(f.witness.phase, 'episode-initialization')
  assert.deepEqual(f.lines('invocations'), [])
  assert.equal(f.preclose.receipt, null)
})

test('T-1 lane：EP52 及更早不適用，維持舊路徑由 same-day gate 處理', t => {
  const f = makeFixture(t, T_MINUS_1_FAKE_NODE(), {
    today: '2026-09-03', dow: '4',
    registryEntry: { episode: 52, air_date: '2026-09-04', weekday: 'fri', slot_type: 'fri', previous_published_episode: 'ep51' },
  })
  assert.equal(f.child.status, 2, `${f.child.stdout}${f.child.stderr}`)
  assert.equal(f.witness.phase, 'episode-registry')
  assert.deepEqual(f.lines('invocations'), [])
  assert.equal(f.preclose.receipt, null)
})

test('T-1 lane negative：collect 紅時 fail closed，留 BLOCKED 收據但不寫 T 日 witness', t => {
  const f = makeFixture(t, T_MINUS_1_FAKE_NODE(4), {
    today: '2026-09-08', dow: '2', preclose: false,
    registryEntry: { episode: 53, air_date: '2026-09-09', weekday: 'wed', slot_type: 'wed', previous_published_episode: 'ep52' },
  })
  assert.equal(f.child.status, 4, `${f.child.stdout}${f.child.stderr}`)
  assert.equal(f.witnessBytesAfter, null)
  assert.equal(f.preclose.receipt.status, 'BLOCKED')
  assert.equal(f.preclose.receipt.collect_disposition, 'ran')
  assert.equal(f.preclose.receipt.collect_exit_code, 4)
  assert.equal(f.preclose.receipt.check_exit_code, -1)
  // collect 紅就不跑 checker——不拿「檢查也過了」掩護沒建成的盤前底。
  assert.deepEqual(f.lines('invocations'), [
    'tools/run-weekly-scorecard.mjs --episode ep53 --prepare',
    'tools/collect-editorial-intake.mjs --episode auto --phase preclose --week 2026-09-07 --baseline 2026-09-04',
  ])
})

test('週二出卡失敗仍完成 preclose；整體回非零且不冒充 T 日 witness', t => {
  const f = makeFixture(t, T_MINUS_1_FAKE_NODE(0, 0, 7), {
    today: '2026-09-08', dow: '2',
    registryEntry: { episode: 53, air_date: '2026-09-09', weekday: 'wed', slot_type: 'wed', previous_published_episode: 'ep52' },
  })
  assert.equal(f.child.status, 7)
  assert.equal(f.preclose.receipt.status, 'PRECLOSE_READY')
  assert.equal(f.witnessBytesAfter, null)
  assert.match(f.logText(), /每週對帳單.*需處理/)
  assert.deepEqual(f.lines('invocations'), [
    'tools/run-weekly-scorecard.mjs --episode ep53 --prepare',
    'tools/check-editorial-intake.mjs auto --phase preclose',
  ])
})

test('T-1 lane negative：checker 紅時一樣 fail closed，收據記下 check exit', t => {
  const f = makeFixture(t, T_MINUS_1_FAKE_NODE(0, 6), {
    today: '2026-09-08', dow: '2',
    registryEntry: { episode: 53, air_date: '2026-09-09', weekday: 'wed', slot_type: 'wed', previous_published_episode: 'ep52' },
  })
  assert.equal(f.child.status, 6, `${f.child.stdout}${f.child.stderr}`)
  assert.equal(f.witnessBytesAfter, null)
  assert.equal(f.preclose.receipt.status, 'BLOCKED')
  // 盤前底已凍結，所以這輪沒 collect；checker 紅照樣 fail closed，原件不動。
  assert.equal(f.preclose.receipt.collect_disposition, 'skipped-existing')
  assert.equal(f.preclose.receipt.collect_exit_code, null)
  assert.equal(f.preclose.receipt.check_exit_code, 6)
  assert.equal(f.preclose.bytesAfter, f.preclose.bytesBefore)
})

test('launchd plist 明帶 >=22 的絕對 Node，不依賴預設 PATH', () => {
  const plist = fs.readFileSync(plistSource, 'utf8')
  const match = plist.match(/<string>(\/Users\/[^<]+\/node)<\/string>/)
  assert.ok(match, 'ProgramArguments 必須明帶絕對 Node path')
  assert.equal(path.isAbsolute(match[1]), true)
  if (process.platform === 'darwin' && fs.existsSync(match[1])) {
    const version = spawnSync(match[1], ['--version'], { encoding: 'utf8' }).stdout.trim()
    assert.ok(Number(version.match(/^v(\d+)/)?.[1]) >= 22, `plist Node 太舊：${version}`)
  }
})

// ---- 週三補跑格（16:00／17:30）：同一個 fixture 連跑三次 ----
// 2026-09-09(Wed) 真實現場（.tmp/post-close/2026-09-09.log）：15:01 TPEx highlight 回「查無資料」，
// collect-editorial-intake 內的兩市配對失敗 → trigger BLOCKED（phase=editorial-intake-postclose-collect，
// exit 1）；16:57 用未修改的已安裝 trigger 再跑，資料已齊 → first-delivery 寫 witness、交 brief。
// plist 新增的週三 16:00／17:30 就是把那次人工重跑變成排程。這條測試把整個現場放進同一個
// podcastDir 跑三輪，從程序外面斷言：第二輪真的重收、第三輪沒重抓、沒換 witness、沒重建 brief。

const SEQUENCE_FAKE_NODE = `#!/bin/bash
if [ "$1" = "--version" ]; then echo v24.13.1; exit 0; fi
printf '%s\\n' "$*" >> invocations
mode="$(cat fake-mode)"
case "$1" in
  *check-post-close-witness.mjs)
    # 分類當下看到的 witness bytes 留一份：證明分類讀的是「上一輪留下的」，不是本輪改寫後的。
    cp .tmp/post-close/latest.json "witness-at-classify-$mode.json"
    # 規則同真 checker（status 只收 READY／RECORDING_DATA_READY_RELEASE_BLOCKED）；
    # 真 checker 對同一份 bytes 的裁決另外在測試裡用 --podcast-dir 跑一次對照。
    /usr/bin/python3 -c 'import json,sys; w=json.load(open(".tmp/post-close/latest.json")); sys.exit(0 if w.get("status") in ("READY","RECORDING_DATA_READY_RELEASE_BLOCKED") else 1)'
    exit $? ;;
  *collect-editorial-intake.mjs)
    if [ "$mode" = "1501-tpex-missing" ]; then echo '2026-09-09 上市有資料但上櫃沒有 — 兩市必須成對'; exit 1; fi
    echo "{\\"run\\":\\"$mode\\"}" > ep53/editorial-intake.postclose-delta.json; exit 0 ;;
  *collect-market-pack.mjs) echo "{\\"run\\":\\"$mode\\"}" > ep53/market-pack.draft.json; exit 0 ;;
  *collect-sector-board.mjs) echo "{\\"run\\":\\"$mode\\"}" > ep53/sector-board.draft.json; exit 0 ;;
  *promote-draft.mjs) mv "ep53/$3.draft.json" "ep53/$3.json"; exit 0 ;;
  *collect-weekly-scorecard.mjs) echo "{\\"run\\":\\"$mode\\"}" > ep53/weekly-scorecard-2026-09-09-data.json; exit 0 ;;
  *run-cowork-handoff.mjs)
    # 真 prepare 在 brief 已存在時會拒絕（run-cowork-handoff.mjs：「已交接研究來源…請用 --mode check」）。
    # 這裡反過來讓它「被叫到就覆寫」：第三輪 brief bytes 不變，才是它沒被叫到的外部證據。
    mkdir -p ep53/cowork
    cp .tmp/post-close/latest.json "witness-at-handoff-$mode.json"
    /usr/bin/python3 -c 'import hashlib,json,sys; m=sys.argv[1]; b=open(".tmp/post-close/latest.json","rb").read(); json.dump({"run":m,"witness_sha256":hashlib.sha256(b).hexdigest()}, open("ep53/cowork/brief.research.json","w"))' "$mode"
    exit 0 ;;
esac
exit 0
`

function taipeiDate(isoTimestamp) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date(isoTimestamp))
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]))
  return `${values.year}-${values.month}-${values.day}`
}

// 拿真的 check-post-close-witness.mjs 對「trigger 實際寫出的那份 bytes」裁決一次。
// fixture 裡的 fake checker 只是把規則搬進 shell；真 checker 還會驗 started_at 的台北日期
// 等於 air_date，所以這裡的 registry 用 witness 自己的日期，不受測試在哪一天跑影響。
function realWitnessVerdict(t, witnessBytes) {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'post-close-witness-verdict-'))
  t.after(() => fs.rmSync(scratch, { recursive: true, force: true }))
  const witness = JSON.parse(witnessBytes)
  fs.writeFileSync(path.join(scratch, 'episode-registry.json'), `${JSON.stringify({
    schema_version: 1,
    active_episode: 'ep53',
    episodes: { ep53: { episode: 53, air_date: taipeiDate(witness.started_at), weekday: 'wed', slot_type: 'wed', previous_published_episode: 'ep52', status: 'in_production', exception: null } },
  })}\n`)
  fs.mkdirSync(path.join(scratch, '.tmp', 'post-close'), { recursive: true })
  fs.writeFileSync(path.join(scratch, '.tmp', 'post-close', 'latest.json'), witnessBytes)
  return spawnSync(process.execPath, [
    path.join(import.meta.dirname, 'check-post-close-witness.mjs'),
    '--check', '--episode', 'ep53', '--podcast-dir', scratch,
  ], { encoding: 'utf8' })
}

const WED_RAW_FIRST_CALLS = [
  'tools/check-editorial-intake.mjs auto --phase preclose',
  'tools/collect-editorial-intake.mjs --episode auto --phase postclose --week 2026-09-07 --baseline 2026-09-04',
  'tools/check-editorial-intake.mjs auto --phase postclose',
  'tools/collect-market-pack.mjs --episode ep53 --week 2026-09-07 --baseline 2026-09-04',
  'tools/check-market-pack.mjs --pack ep53/market-pack.draft.json',
  'tools/promote-draft.mjs ep53 market-pack',
  'tools/collect-sector-board.mjs --episode ep53 --baseline 2026-09-04 --end 2026-09-09',
  'tools/check-sector-board.mjs --scan ep53/sector-board.draft.json --market-pack ep53/market-pack.json',
  'tools/promote-draft.mjs ep53 sector-board',
  'tools/check-market-pack.mjs --pack ep53/market-pack.json',
  'tools/check-sector-board.mjs --scan ep53/sector-board.json --market-pack ep53/market-pack.json',
  'tools/collect-weekly-scorecard.mjs --episode ep53',
  'tools/verify-weekly-scorecard.mjs --episode ep53 --data-only',
  'tools/run-slot.mjs --episode auto --lane recording --dry-run --week 2026-09-07 --baseline 2026-09-04 --end 2026-09-09',
  'tools/run-slot.mjs --episode auto --lane recording --week 2026-09-07 --baseline 2026-09-04 --end 2026-09-09',
  'tools/strategy-evaluation-loop.mjs --as-of 2026-09-09',
  'tools/run-cowork-handoff.mjs --episode ep53 --phase research --mode prepare',
  'tools/check-cowork-brief.mjs --episode ep53 --phase research --check',
]
const WED_DELIVERED_RETRY_CALLS = [
  'tools/check-post-close-witness.mjs --check --episode ep53',
  'tools/check-editorial-intake.mjs auto --phase preclose',
  'tools/check-editorial-intake.mjs auto --phase postclose',
  'tools/check-market-pack.mjs --pack ep53/market-pack.json',
  'tools/check-sector-board.mjs --scan ep53/sector-board.json --market-pack ep53/market-pack.json',
  'tools/verify-weekly-scorecard.mjs --episode ep53 --data-only',
  'tools/check-cowork-brief.mjs --episode ep53 --phase research --check',
]
const WED_CANONICALS = [
  'ep53/editorial-intake.postclose-delta.json',
  'ep53/market-pack.json',
  'ep53/sector-board.json',
  'ep53/weekly-scorecard-2026-09-09-data.json',
]

test('週三補跑格：15:01 BLOCKED → 16:00 補跑 first-delivery 交付 → 17:30 delivered 只重驗，不重抓、不換 witness、不重建 brief', t => {
  const fixture = setupFixtureDir(t, WEDNESDAY_EP53)
  const at = (relative) => path.join(fixture.podcastDir, relative)
  const setMode = (mode) => fs.writeFileSync(at('fake-mode'), mode)
  const takeInvocations = () => {
    const file = at('invocations')
    const calls = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n') : []
    if (fs.existsSync(file)) fs.unlinkSync(file)
    return calls
  }
  const witnessBytes = () => fs.readFileSync(at('.tmp/post-close/latest.json'), 'utf8')

  // 15:01：TPEx 缺 → collect-editorial-intake 非零 → BLOCKED。phase／exit 與真 log 同。
  setMode('1501-tpex-missing')
  const first = runTrigger(fixture, SEQUENCE_FAKE_NODE, WEDNESDAY_EP53)
  assert.equal(first.child.status, 1, `${first.child.stdout}${first.child.stderr}`)
  assert.equal(first.witness.status, 'BLOCKED')
  assert.equal(first.witness.phase, 'editorial-intake-postclose-collect')
  assert.equal(first.witness.exit_code, 1)
  assert.equal(first.alerts.length, 1)
  assert.deepEqual(takeInvocations(), WED_RAW_FIRST_CALLS.slice(0, 2))
  for (const relative of [...WED_CANONICALS, 'ep53/cowork/brief.research.json', '.tmp/post-close/cowork-handoff-latest.json']) {
    assert.equal(fs.existsSync(at(relative)), false, `${relative} 不該在 15:01 失敗後存在`)
  }
  assert.match(first.logText(), /RAW_FIRST_MODE=first-delivery reason=no-witness/u)
  const blockedWitnessBytes = witnessBytes()
  const blockedVerdict = realWitnessVerdict(t, blockedWitnessBytes)
  assert.equal(blockedVerdict.status, 1, blockedVerdict.stdout)
  assert.match(blockedVerdict.stderr, /status 只能是 READY 或 RECORDING_DATA_READY_RELEASE_BLOCKED/u)

  // 16:00：資料已齊。分類看到的是 15:01 留下的 BLOCKED bytes → first-delivery → 全套原料 → witness → brief。
  setMode('1600-retry')
  const second = runTrigger(fixture, SEQUENCE_FAKE_NODE, { ...WEDNESDAY_EP53, now: '2026-09-09T16:00:00+08:00' })
  assert.equal(second.child.status, 0, `${second.child.stdout}${second.child.stderr}`)
  assert.deepEqual(takeInvocations(), ['tools/check-post-close-witness.mjs --check --episode ep53', ...WED_RAW_FIRST_CALLS])
  assert.equal(fs.readFileSync(at('witness-at-classify-1600-retry.json'), 'utf8'), blockedWitnessBytes)
  assert.match(second.logText(), /RAW_FIRST_MODE=first-delivery reason=witness-checker-exit-1/u)
  assert.equal(second.witness.status, 'RECORDING_DATA_READY_RELEASE_BLOCKED')
  assert.equal(second.witness.phase, 'release-best-effort')
  assert.notEqual(second.witness.run_id, first.witness.run_id)
  const deliveredWitnessBytes = witnessBytes()
  assert.equal(fs.readFileSync(at('witness-at-handoff-1600-retry.json'), 'utf8'), deliveredWitnessBytes)
  const brief = JSON.parse(fs.readFileSync(at('ep53/cowork/brief.research.json'), 'utf8'))
  assert.deepEqual(brief, { run: '1600-retry', witness_sha256: digest(deliveredWitnessBytes) })
  const receiptAfterSecond = fs.readFileSync(at('.tmp/post-close/cowork-handoff-latest.json'), 'utf8')
  assert.equal(JSON.parse(receiptAfterSecond).status, 'RESEARCH_INPUT_READY')
  assert.equal(JSON.parse(receiptAfterSecond).run_id, second.witness.run_id)
  const canonicalBytes = Object.fromEntries(WED_CANONICALS.map((relative) => [relative, fs.readFileSync(at(relative), 'utf8')]))
  for (const [relative, bytes] of Object.entries(canonicalBytes)) assert.equal(JSON.parse(bytes).run, '1600-retry', relative)
  assert.equal(fs.existsSync(at('ep53/market-pack.draft.json')), false)
  assert.equal(fs.existsSync(at('ep53/sector-board.draft.json')), false)
  // alerts 目錄是累積的：16:00 成功不新增，仍只有 15:01 那一份。
  assert.deepEqual(second.alerts, first.alerts)
  const deliveredVerdict = realWitnessVerdict(t, deliveredWitnessBytes)
  assert.equal(deliveredVerdict.status, 0, deliveredVerdict.stderr)
  assert.match(deliveredVerdict.stdout, /POST_CLOSE_WITNESS_PASS ep53 .*status=RECORDING_DATA_READY_RELEASE_BLOCKED/u)

  // 17:30：合法 witness＋brief → delivered → 唯讀重驗。collector／prepare 若被叫到會把 bytes 蓋成 run=1730-retry。
  setMode('1730-retry')
  const third = runTrigger(fixture, SEQUENCE_FAKE_NODE, { ...WEDNESDAY_EP53, now: '2026-09-09T17:30:00+08:00' })
  assert.equal(third.child.status, 0, `${third.child.stdout}${third.child.stderr}`)
  assert.deepEqual(takeInvocations(), WED_DELIVERED_RETRY_CALLS)
  assert.equal(fs.readFileSync(at('witness-at-classify-1730-retry.json'), 'utf8'), deliveredWitnessBytes)
  assert.equal(witnessBytes(), deliveredWitnessBytes)
  assert.equal(digest(witnessBytes()), digest(deliveredWitnessBytes))
  for (const [relative, bytes] of Object.entries(canonicalBytes)) {
    assert.equal(fs.readFileSync(at(relative), 'utf8'), bytes, `${relative} 在 17:30 被重抓`)
  }
  assert.deepEqual(JSON.parse(fs.readFileSync(at('ep53/cowork/brief.research.json'), 'utf8')), brief)
  assert.equal(fs.readFileSync(at('.tmp/post-close/cowork-handoff-latest.json'), 'utf8'), receiptAfterSecond)
  assert.equal(fs.existsSync(at('witness-at-handoff-1730-retry.json')), false)
  assert.deepEqual(third.alerts, first.alerts)
  assert.match(third.logText(), /RETRY_NOOP ep53/u)
  assert.doesNotMatch(third.logText(), /RETRY_BLOCKED/u)
})

// 兩格補跑都失敗也不能假綠：16:00 資料仍缺 → 再 BLOCKED；17:30 才齊 → first-delivery。
// 中間每一輪的 witness 都是 BLOCKED（不是合法當日 witness），所以後一輪永遠允許重收。
test('週三補跑格：15:01、16:00 連續 BLOCKED 時 17:30 仍走 first-delivery，不會被前一輪的 BLOCKED witness 判成已交付', t => {
  const fixture = setupFixtureDir(t, WEDNESDAY_EP53)
  const at = (relative) => path.join(fixture.podcastDir, relative)
  const setMode = (mode) => fs.writeFileSync(at('fake-mode'), mode)
  setMode('1501-tpex-missing')
  const first = runTrigger(fixture, SEQUENCE_FAKE_NODE, WEDNESDAY_EP53)
  assert.equal(first.child.status, 1)
  setMode('1501-tpex-missing')
  const second = runTrigger(fixture, SEQUENCE_FAKE_NODE, { ...WEDNESDAY_EP53, now: '2026-09-09T16:00:00+08:00' })
  assert.equal(second.child.status, 1, `${second.child.stdout}${second.child.stderr}`)
  assert.equal(second.witness.status, 'BLOCKED')
  assert.notEqual(second.witness.run_id, first.witness.run_id)
  assert.equal(second.alerts.length, 2)
  assert.equal(fs.existsSync(at('ep53/cowork/brief.research.json')), false)
  setMode('1730-retry')
  const third = runTrigger(fixture, SEQUENCE_FAKE_NODE, { ...WEDNESDAY_EP53, now: '2026-09-09T17:30:00+08:00' })
  assert.equal(third.child.status, 0, `${third.child.stdout}${third.child.stderr}`)
  assert.equal(third.witness.status, 'RECORDING_DATA_READY_RELEASE_BLOCKED')
  assert.equal(JSON.parse(fs.readFileSync(at('ep53/cowork/brief.research.json'), 'utf8')).run, '1730-retry')
  for (const relative of WED_CANONICALS) assert.equal(JSON.parse(fs.readFileSync(at(relative), 'utf8')).run, '1730-retry', relative)
  assert.equal(third.alerts.length, 2)
  assert.match(third.logText(), /RAW_FIRST_MODE=first-delivery reason=witness-checker-exit-1/u)
})

// plist 用真 parser（python plistlib）解析，不靠 regex／字串 grep。週三 15:01＋16:00＋17:30，
// 週二／四／五既有格一格不動；每格只有 Weekday/Hour/Minute（多一個 Day 之類的 wildcard
// 就會變成每天都響）；補跑格都落在它要餵的 Cowork 時段（16:30／18:30）之前。
test('launchd plist 真解析：週三五各有五次機會，最後重試在 Cowork 18:30 前', () => {
  const child = spawnSync('/usr/bin/python3', ['-c', 'import json, plistlib, sys; print(json.dumps(plistlib.load(open(sys.argv[1], "rb"))))', plistSource], { encoding: 'utf8' })
  assert.equal(child.status, 0, child.stderr)
  const plist = JSON.parse(child.stdout)
  assert.equal(plist.Label, 'com.jiucai.podcast.postclose')
  assert.equal(plist.RunAtLoad, false)
  for (const entry of plist.StartCalendarInterval) {
    assert.deepEqual(Object.keys(entry).sort(), ['Hour', 'Minute', 'Weekday'], JSON.stringify(entry))
  }
  const slots = plist.StartCalendarInterval.map(({ Weekday, Hour, Minute }) => `${Weekday}@${String(Hour).padStart(2, '0')}:${String(Minute).padStart(2, '0')}`)
  assert.equal(new Set(slots).size, slots.length, '排程有重複格')
  assert.deepEqual([...slots].sort(), [
    '2@18:30', '2@20:30',
    '3@15:01', '3@16:00', '3@17:00', '3@17:30', '3@18:00',
    '4@18:30',
    '5@15:30', '5@16:00', '5@17:00', '5@17:30', '5@18:00',
  ])
  // cowork-workflow.md §Scheduled：Cowork 週三 16:30 開始、18:30 補跑（UTC cron 30 8,10 * * 3,5）。
  const minutes = (slot) => { const [hour, minute] = slot.split('@')[1].split(':').map(Number); return hour * 60 + minute }
  const wednesday = slots.filter((slot) => slot.startsWith('3@')).map(minutes).sort((a, b) => a - b)
  assert.deepEqual(wednesday, [15 * 60 + 1, 16 * 60, 17 * 60, 17 * 60 + 30, 18 * 60])
  const friday = slots.filter((slot) => slot.startsWith('5@')).map(minutes).sort((a, b) => a - b)
  assert.deepEqual(friday, [15 * 60 + 30, 16 * 60, 17 * 60, 17 * 60 + 30, 18 * 60])
  assert.ok(wednesday.at(-1) < 18 * 60 + 30 && friday.at(-1) < 18 * 60 + 30)
  assert.ok(wednesday[0] < 16 * 60 + 30 && wednesday[1] < 16 * 60 + 30, '15:01／16:00 要在 Cowork 16:30 前')
  assert.ok(wednesday[2] > 16 * 60 + 30 && wednesday[2] < 18 * 60 + 30, '17:00 要在 Cowork 16:30 後、18:30 前')
  assert.ok(wednesday[3] > 16 * 60 + 30 && wednesday[3] < 18 * 60 + 30, '17:30 要在 Cowork 16:30 後、18:30 前')
  assert.equal(plist.ProgramArguments[0], '/bin/bash')
  assert.equal(path.isAbsolute(plist.ProgramArguments[1]), true)
  assert.equal(path.basename(plist.ProgramArguments[1]), 'post-close-trigger.sh')
  if (fs.existsSync(plist.ProgramArguments[1])) {
    assert.equal(fs.realpathSync(plist.ProgramArguments[1]), fs.realpathSync(triggerSource))
  }
  if (process.platform === 'darwin') {
    const lint = spawnSync('/usr/bin/plutil', ['-lint', plistSource], { encoding: 'utf8' })
    assert.equal(lint.status, 0, lint.stdout + lint.stderr)
  }
})

// EP54 事故回歸：raw 已凍結、recording/config 中斷，不能再重收 raw，
// 也不能因 canonical 存在就省略剩下工序。真 shell／假下游；不是正式行情驗收。
const RESUME_FRIDAY_EP54 = {
  today: '2026-09-11', dow: '5', now: '2026-09-11T17:16:00+08:00',
  registryEntry: { episode: 54, air_date: '2026-09-11', weekday: 'fri', slot_type: 'fri', previous_published_episode: 'ep53' },
}
const RESUME_DELTA = { schema_version: 'fixture', frozen_at: '2026-09-11T16:57:00+08:00', source_sha256: 'fixture-original-source' }
const RESUME_SOURCE = '{"fixture":"original-postclose-source","date":"20260911"}\n'
const RESUME_BLOCKED_WITNESS = { schema_version: 'fixture', status: 'BLOCKED', phase: 'recording-dry-run', run_id: 'before-resume' }
const RESUME_FAKE_NODE = ({
  witnessExit = 9, postcloseExit = 0, dryExit = 0, recordingExit = 0,
  evaluationExit = 0, handoffExit = 0, briefCheckExit = 0,
  revealPrepareExit = 0, definitionExit = 0, adjudicationExit = 0,
} = {}) => `#!/bin/bash
if [ "$1" = "--version" ]; then echo v24.13.1; exit 0; fi
printf '%s\\n' "$*" >> invocations
case "$1" in
  *check-post-close-witness.mjs) exit ${witnessExit} ;;
  *check-editorial-intake.mjs)
    if [[ "$*" == *"--phase postclose"* ]]; then exit ${postcloseExit}; fi
    exit 0 ;;
  *collect-editorial-intake.mjs)
    printf '%s\\n' '{"clobbered":true}' > ep54/editorial-intake.preclose.json
    printf '%s\\n' '{"clobbered":true}' > ep54/editorial-intake.postclose-delta.json
    exit 97 ;;
  *prepare-reveal-inputs.mjs)
    if [ ${revealPrepareExit} -ne 0 ]; then exit ${revealPrepareExit}; fi
    if [[ "$*" == *"--write"* ]]; then printf '%s\\n' '{"fixture":"fresh-definition"}' > ep54/definition-lock.json; fi
    exit 0 ;;
  *check-definition-lock.mjs) exit ${definitionExit} ;;
  *init-reveal-adjudication.mjs)
    if [ ${adjudicationExit} -ne 0 ]; then exit ${adjudicationExit}; fi
    printf '%s\\n' '{"fixture":"fresh-adjudication"}' > ep54/reveal-adjudication.json
    exit 0 ;;
  *run-slot.mjs)
    if [[ "$*" == *"--dry-run"* ]]; then exit ${dryExit}; fi
    exit ${recordingExit} ;;
  *strategy-evaluation-loop.mjs) exit ${evaluationExit} ;;
  *run-cowork-handoff.mjs)
    cp .tmp/post-close/latest.json witness-at-resume-handoff.json
    exit ${handoffExit} ;;
  *check-cowork-brief.mjs) exit ${briefCheckExit} ;;
esac
exit 0
`

function resumeFixture(t, { now, ...options } = {}) {
  return setupFixtureDir(t, {
    ...RESUME_FRIDAY_EP54,
    postcloseCanonical: RESUME_DELTA,
    existingWitness: RESUME_BLOCKED_WITNESS,
    existingFiles: { 'ep54/editorial-intake-sources/postclose/market-pack.postclose.json': RESUME_SOURCE },
    ...options,
  })
}

function assertResumeRawPreserved(f) {
  assert.equal(f.preclose.bytesAfter, f.preclose.bytesBefore)
  assert.equal(f.read('ep54/editorial-intake.postclose-delta.json'), `${JSON.stringify(RESUME_DELTA, null, 2)}\n`)
  assert.equal(f.read('ep54/editorial-intake-sources/postclose/market-pack.postclose.json'), RESUME_SOURCE)
  assert.doesNotMatch(f.lines('invocations').join('\n'), /collect-|promote-draft|--lane release/u)
}

for (const time of ['17:16', '17:30']) {
  for (const witnessState of ['blocked', 'missing']) {
    test(`RESUME_AFTER_RAW EP54 ${time} ${witnessState} witness：重驗既有raw後續recording與交接，原preclose/delta bytes不變`, t => {
      const fixture = resumeFixture(t, { existingWitness: witnessState === 'missing' ? null : RESUME_BLOCKED_WITNESS })
      const f = runTrigger(fixture, RESUME_FAKE_NODE(), { ...RESUME_FRIDAY_EP54, now: `2026-09-11T${time}:00+08:00` })
      assert.equal(f.child.status, 0, `${f.child.stdout}${f.child.stderr}`)
      assertResumeRawPreserved(f)
      assert.deepEqual(f.lines('invocations'), [
        ...(witnessState === 'blocked' ? ['tools/check-post-close-witness.mjs --check --episode ep54'] : []),
        'tools/check-editorial-intake.mjs auto --phase preclose',
        'tools/check-editorial-intake.mjs auto --phase postclose',
        'tools/check-post-close-witness.mjs --check --episode ep54',
        'tools/prepare-reveal-inputs.mjs --episode ep54 --source previous-window --price-start 2026-09-04 --write',
        'tools/check-definition-lock.mjs ep54',
        'tools/init-reveal-adjudication.mjs ep54',
        'tools/run-slot.mjs --episode auto --lane recording --dry-run --week 2026-09-07 --baseline 2026-09-04 --end 2026-09-11',
        'tools/run-slot.mjs --episode auto --lane recording --week 2026-09-07 --baseline 2026-09-04 --end 2026-09-11',
        'tools/strategy-evaluation-loop.mjs --as-of 2026-09-11',
        'tools/run-cowork-handoff.mjs --episode ep54 --phase research --mode prepare',
        'tools/check-cowork-brief.mjs --episode ep54 --phase research --check',
      ])
      assert.match(f.logText(), /RESUME_AFTER_RAW ep54/u)
      assert.equal(f.witness.status, 'RECORDING_DATA_READY_RELEASE_BLOCKED')
      assert.equal(f.witness.recording_lane_exit_code, 0)
      assert.equal(f.witness.release_lane_exit_code, -1)
      assert.notEqual(f.witnessBytesAfter, f.witnessBytesBefore)
      assert.equal(f.read('witness-at-resume-handoff.json'), f.witnessBytesAfter, '交接後不得再換 witness bytes')
      const receipt = JSON.parse(f.read('.tmp/post-close/cowork-handoff-latest.json'))
      assert.equal(receipt.episode, 'ep54')
      assert.equal(receipt.status, 'RESEARCH_INPUT_READY')
      assert.equal(receipt.run_id, f.witness.run_id)
      assert.equal(receipt.cowork_execution_verified, false)
    })
  }

  for (const [failure, controls, exitCode, phase] of [
    ['postclose-check', { postcloseExit: 8 }, 8, 'editorial-intake-postclose-check'],
    ['recording-dry-run', { dryExit: 6 }, 6, 'recording-dry-run'],
    ['recording-producer', { recordingExit: 7 }, 7, 'recording-producer'],
  ]) {
    test(`RESUME_AFTER_RAW EP54 ${time} ${failure}失敗：保留raw、BLOCKED，evaluation/交接不先跑`, t => {
      const f = runTrigger(resumeFixture(t), RESUME_FAKE_NODE(controls), { ...RESUME_FRIDAY_EP54, now: `2026-09-11T${time}:00+08:00` })
      assert.equal(f.child.status, exitCode, `${f.child.stdout}${f.child.stderr}`)
      assertResumeRawPreserved(f)
      assert.equal(f.witness.status, 'BLOCKED')
      assert.equal(f.witness.phase, phase)
      assert.equal(f.witness.exit_code, exitCode)
      assert.doesNotMatch(f.lines('invocations').join('\n'), /strategy-evaluation-loop|run-cowork-handoff|check-cowork-brief/u)
      assert.equal(f.read('.tmp/post-close/cowork-handoff-latest.json'), null)
      if (failure === 'postclose-check') assert.doesNotMatch(f.lines('invocations').join('\n'), /run-slot/u)
    })
  }

  for (const artifact of ['brief', 'staged']) {
    for (const witnessState of ['blocked', 'missing']) {
      test(`RESUME_AFTER_RAW EP54 ${time} 已有${artifact}與${witnessState} witness：保留所有來源，不重新交接或改witness`, t => {
        const protectedFile = artifact === 'brief' ? 'ep54/cowork/brief.research.json' : 'ep54/cowork/staged/research-pack.md'
        const protectedBytes = artifact === 'brief' ? '{"fixture":"already-exposed-brief"}\n' : '# 已交付研究\n保留原版本\n'
        const fixture = resumeFixture(t, {
          existingWitness: witnessState === 'missing' ? null : RESUME_BLOCKED_WITNESS,
          existingFiles: {
            'ep54/editorial-intake-sources/postclose/market-pack.postclose.json': RESUME_SOURCE,
            [protectedFile]: protectedBytes,
          },
        })
        const f = runTrigger(fixture, RESUME_FAKE_NODE(), { ...RESUME_FRIDAY_EP54, now: `2026-09-11T${time}:00+08:00` })
        assert.notEqual(f.child.status, 0, `${f.child.stdout}${f.child.stderr}`)
        assertResumeRawPreserved(f)
        assert.equal(f.witnessBytesAfter, f.witnessBytesBefore, '已被消費的 witness bytes／缺檔狀態不得被新 BLOCKED 覆寫')
        assert.equal(f.read(protectedFile), protectedBytes)
        assert.doesNotMatch(f.lines('invocations').join('\n'), /run-slot|strategy-evaluation-loop|run-cowork-handoff/u)
        assert.equal(f.read('.tmp/post-close/cowork-handoff-latest.json'), null)
      })
    }
  }

  test(`RESUME_AFTER_RAW EP52 ${time}：既有raw但witness RED仍fail-closed，不追溯套用EP53+續跑`, t => {
    const options = { ...fridayOptions(), now: `2026-09-04T${time}:00+08:00`, postcloseCanonical: RESUME_DELTA, existingWitness: RESUME_BLOCKED_WITNESS }
    const f = makeFixture(t, RESUME_FAKE_NODE(), options)
    assert.equal(f.child.status, 9, `${f.child.stdout}${f.child.stderr}`)
    assert.equal(f.preclose.bytesAfter, f.preclose.bytesBefore)
    assert.equal(f.read('ep52/editorial-intake.postclose-delta.json'), `${JSON.stringify(RESUME_DELTA, null, 2)}\n`)
    assert.equal(f.witness.status, 'BLOCKED')
    assert.equal(f.witness.phase, 'post-close-ready-witness')
    assert.doesNotMatch(f.lines('invocations').join('\n'), /collect-|run-slot|strategy-evaluation-loop|run-cowork-handoff/u)
    assert.doesNotMatch(f.logText(), /RESUME_AFTER_RAW ep52/u)
  })
}

test('REVEAL_INPUTS EP54：prepare或definition checker失敗就BLOCKED，不進recording、初始化裁定或交Cowork', t => {
  for (const [controls, exitCode, phase] of [
    [{ revealPrepareExit: 11 }, 11, 'reveal-inputs-prepare'],
    [{ definitionExit: 12 }, 12, 'definition-lock-check'],
  ]) {
    const f = runTrigger(resumeFixture(t), RESUME_FAKE_NODE(controls), RESUME_FRIDAY_EP54)
    assert.equal(f.child.status, exitCode, `${f.child.stdout}${f.child.stderr}`)
    assertResumeRawPreserved(f)
    assert.equal(f.witness.status, 'BLOCKED')
    assert.equal(f.witness.phase, phase)
    assert.equal(f.witness.exit_code, exitCode)
    const calls = f.lines('invocations').join('\n')
    assert.match(calls, /prepare-reveal-inputs\.mjs --episode ep54 --source previous-window --price-start 2026-09-04 --write/u)
    assert.doesNotMatch(calls, /init-reveal-adjudication|run-slot|strategy-evaluation-loop|run-cowork-handoff|check-cowork-brief/u)
    if (phase === 'reveal-inputs-prepare') assert.doesNotMatch(calls, /check-definition-lock/u)
    else assert.match(calls, /check-definition-lock\.mjs ep54/u)
    assert.equal(f.read('.tmp/post-close/cowork-handoff-latest.json'), null)
  }
})

test('REVEAL_INPUTS EP54：缺裁定檔時初始化失敗就BLOCKED，不進recording或交Cowork', t => {
  const f = runTrigger(resumeFixture(t), RESUME_FAKE_NODE({ adjudicationExit: 13 }), RESUME_FRIDAY_EP54)
  assert.equal(f.child.status, 13, `${f.child.stdout}${f.child.stderr}`)
  assertResumeRawPreserved(f)
  assert.equal(f.witness.status, 'BLOCKED')
  assert.equal(f.witness.phase, 'reveal-adjudication-init')
  assert.equal(f.witness.exit_code, 13)
  const calls = f.lines('invocations')
  assert.deepEqual(calls.slice(-3), [
    'tools/prepare-reveal-inputs.mjs --episode ep54 --source previous-window --price-start 2026-09-04 --write',
    'tools/check-definition-lock.mjs ep54',
    'tools/init-reveal-adjudication.mjs ep54',
  ])
  assert.doesNotMatch(calls.join('\n'), /run-slot|strategy-evaluation-loop|run-cowork-handoff|check-cowork-brief/u)
  assert.equal(f.read('ep54/reveal-adjudication.json'), null)
  assert.equal(f.read('.tmp/post-close/cowork-handoff-latest.json'), null)
})

test('REVEAL_INPUTS EP54：既有definition-lock只check、既有裁定不init，完整保留bytes後再recording', t => {
  const definitionBytes = '{"fixture":"frozen-definition","price_start":"2026-09-04(Fri)"}\n'
  const adjudicationBytes = '{"fixture":"existing-adjudication","decisions":["preserve"]}\n'
  const fixture = resumeFixture(t, { existingFiles: {
    'ep54/editorial-intake-sources/postclose/market-pack.postclose.json': RESUME_SOURCE,
    'ep54/definition-lock.json': definitionBytes,
    'ep54/reveal-adjudication.json': adjudicationBytes,
  } })
  const f = runTrigger(fixture, RESUME_FAKE_NODE(), RESUME_FRIDAY_EP54)
  assert.equal(f.child.status, 0, `${f.child.stdout}${f.child.stderr}`)
  assertResumeRawPreserved(f)
  const calls = f.lines('invocations')
  assert.ok(calls.includes('tools/prepare-reveal-inputs.mjs --episode ep54 --source previous-window --price-start 2026-09-04 --check'))
  assert.ok(calls.includes('tools/check-definition-lock.mjs ep54'))
  assert.doesNotMatch(calls.join('\n'), /--write|init-reveal-adjudication/u)
  assert.ok(calls.indexOf('tools/check-definition-lock.mjs ep54') < calls.findIndex(value => value.includes('run-slot.mjs')))
  assert.equal(f.read('ep54/definition-lock.json'), definitionBytes)
  assert.equal(f.read('ep54/reveal-adjudication.json'), adjudicationBytes)
  assert.equal(f.witness.status, 'RECORDING_DATA_READY_RELEASE_BLOCKED')
  assert.equal(f.read('witness-at-resume-handoff.json'), f.witnessBytesAfter)
})
