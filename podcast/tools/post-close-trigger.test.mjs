#!/usr/bin/env node

import assert from 'node:assert/strict'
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

function makeFixture(t, fakeNodeBody, {
  today = '2026-08-26',
  registryEntry = {},
} = {}) {
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'post-close-trigger-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  const toolsDir = path.join(podcastDir, 'tools')
  fs.mkdirSync(path.join(toolsDir, 'lib'), { recursive: true })
  fs.copyFileSync(triggerSource, path.join(toolsDir, 'post-close-trigger.sh'))
  fs.copyFileSync(activeEpisodeCheckSource, path.join(toolsDir, 'check-active-episode-date.mjs'))
  fs.copyFileSync(episodeContractSource, path.join(toolsDir, 'lib', 'episode-contract.mjs'))
  fs.copyFileSync(episodeTypesSource, path.join(toolsDir, 'episode-types.json'))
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
  const fakeNode = path.join(podcastDir, 'fake-node.sh')
  const delegatedBody = fakeNodeBody.replace(
    /^#!\/bin\/bash\n/,
    `#!/bin/bash\ncase "$1" in\n  *check-active-episode-date.mjs) exec "${process.execPath}" "$@" ;;\nesac\n`,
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
        PODCAST_TEST_DOW: '3',
        PODCAST_TEST_TODAY: today,
        PODCAST_DISABLE_DESKTOP_ALERT: '1',
      },
    },
  )
  const witnessPath = path.join(podcastDir, '.tmp', 'post-close', 'latest.json')
  const witness = fs.existsSync(witnessPath) ? JSON.parse(fs.readFileSync(witnessPath, 'utf8')) : null
  const alertsDir = path.join(podcastDir, '.tmp', 'post-close', 'alerts')
  const alerts = fs.existsSync(alertsDir) ? fs.readdirSync(alertsDir).filter((name) => name.endsWith('.json')) : []
  return { podcastDir, child, witness, alerts }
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
