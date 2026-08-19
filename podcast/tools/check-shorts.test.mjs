import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

const source = path.join(path.dirname(fileURLToPath(import.meta.url)), 'check-shorts.mjs')

function runCase(seconds, ultrashort = undefined) {
  const root = mkdtempSync(path.join(tmpdir(), 'check-shorts-'))
  try {
    const tools = path.join(root, 'tools')
    const ep = path.join(root, 'ep99')
    mkdirSync(tools)
    mkdirSync(ep)
    copyFileSync(source, path.join(tools, 'check-shorts.mjs'))
    const durations = [seconds, 60, 60]
    writeFileSync(path.join(ep, 'transcript-timing.json'), JSON.stringify({
      cues: durations.map((dur, i) => ({ i: i + 1, at: `0${i}:00`, start: i * 100, end: i * 100 + dur, dur, text: `測試句${i + 1}` })),
    }))
    const first = { n: 1, title: '測試一', type: '認錯', from_cue: 1, to_cue: 1, hook_cue: 1, cuts: [], evidence: ['一', '二'], final_seconds: seconds }
    if (ultrashort !== undefined) first.ultrashort = ultrashort
    writeFileSync(path.join(ep, 'shorts.json'), JSON.stringify({ clips: [
      first,
      { n: 2, title: '測試二', type: '認錯', from_cue: 2, to_cue: 2, hook_cue: 2, cuts: [], evidence: ['一', '二'], final_seconds: 60 },
      { n: 3, title: '測試三', type: '認錯', from_cue: 3, to_cue: 3, hook_cue: 3, cuts: [], evidence: ['一', '二'], final_seconds: 60 },
    ] }))
    return spawnSync(process.execPath, [path.join(tools, 'check-shorts.mjs'), 'ep99'], { encoding: 'utf8' })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

test('普通片 59 秒仍擋', () => assert.notEqual(runCase(59).status, 0))
test('普通片 27 與 31 秒仍擋', () => {
  assert.notEqual(runCase(27).status, 0)
  assert.notEqual(runCase(31).status, 0)
})
test('明示超短版 27 與 31 秒放行', () => {
  assert.equal(runCase(27, true).status, 0)
  assert.equal(runCase(31, true).status, 0)
})
test('明示超短版 19.99 秒仍擋', () => assert.notEqual(runCase(19.99, true).status, 0))
test('60 秒以上不得濫用超短版旗標', () => assert.notEqual(runCase(66, true).status, 0))
test('ultrashort 只接受 boolean true', () => assert.notEqual(runCase(27, 'true').status, 0))
