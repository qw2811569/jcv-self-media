#!/usr/bin/env node

import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { scanBareNodeCallsites } from './check-node-runtime-callsites.mjs'

test('掃描 production .mjs 的裸 node child runtime，忽略 test 並接受 process.execPath', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bare-node-scan-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.writeFileSync(path.join(root, 'bad.mjs'), "import { spawnSync } from 'node:child_process'\nspawnSync('node', ['x.mjs'])\n")
  fs.writeFileSync(path.join(root, 'safe.mjs'), "import { spawnSync } from 'node:child_process'\nspawnSync(process.execPath, ['x.mjs'])\n")
  fs.writeFileSync(path.join(root, 'fixture.test.mjs'), "spawnSync('node', ['fixture'])\n")
  assert.deepEqual(
    scanBareNodeCallsites(root).map((finding) => [path.basename(finding.file), finding.line]),
    [['bad.mjs', 2]],
  )
})
