#!/usr/bin/env node

import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

const triggerSource = path.join(import.meta.dirname, 'post-close-trigger.sh')
const plistSource = path.join(import.meta.dirname, 'com.jiucai.podcast.postclose.plist')

function makeFixture(t, fakeNodeBody) {
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'post-close-trigger-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  const toolsDir = path.join(podcastDir, 'tools')
  fs.mkdirSync(toolsDir)
  fs.copyFileSync(triggerSource, path.join(toolsDir, 'post-close-trigger.sh'))
  fs.writeFileSync(path.join(toolsDir, 'run-slot.mjs'), '// fake runner path\n')
  fs.writeFileSync(path.join(toolsDir, 'strategy-evaluation-loop.mjs'), '// fake evaluator path\n')
  const fakeNode = path.join(podcastDir, 'fake-node.sh')
  fs.writeFileSync(fakeNode, fakeNodeBody, { mode: 0o755 })
  const child = spawnSync(
    '/bin/bash',
    [path.join(toolsDir, 'post-close-trigger.sh'), fakeNode],
    {
      cwd: podcastDir,
      encoding: 'utf8',
      env: {
        ...process.env,
        PODCAST_TEST_DOW: '1',
        PODCAST_TEST_TODAY: '2026-08-03',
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
  assert.equal(fixture.witness.phase, 'producer')
  assert.equal(fixture.witness.exit_code, 9)
  assert.equal(fixture.alerts.length, 1)
  const invocations = fs.readFileSync(path.join(fixture.podcastDir, 'invocations'), 'utf8')
  assert.match(invocations, /tools\/run-slot\.mjs --episode auto --dry-run/)
  assert.match(invocations, /tools\/run-slot\.mjs --episode auto --week/)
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
  assert.deepEqual(fixture.alerts, [])
})

test('strategy evaluation 非零會 fail-closed 並留下獨立 phase', (t) => {
  const fixture = makeFixture(t, `#!/bin/bash
if [ "$1" = "--version" ]; then echo v24.13.1; exit 0; fi
printf '%s\n' "$*" >> "$(dirname "$0")/invocations"
case "$1" in
  *strategy-evaluation-loop.mjs) exit 7 ;;
  *) exit 0 ;;
esac
`)
  assert.equal(fixture.child.status, 7, `${fixture.child.stdout}${fixture.child.stderr}`)
  assert.equal(fixture.witness.status, 'BLOCKED')
  assert.equal(fixture.witness.phase, 'strategy-evaluation')
  assert.equal(fixture.alerts.length, 1)
  const invocations = fs.readFileSync(path.join(fixture.podcastDir, 'invocations'), 'utf8')
  assert.match(invocations, /strategy-evaluation-loop\.mjs --as-of 2026-08-03/)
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
