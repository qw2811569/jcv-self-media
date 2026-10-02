import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

function inspectVersion(t, episode, schema) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scorecard-version-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  fs.writeFileSync(path.join(dir, 'weekly-scorecard-2026-09-08-data.json'), JSON.stringify({
    schema_version: schema, episode: episode.toUpperCase(),
    window: { week_start: '2026-09-01', end: '2026-09-08' },
  }))
  const result = spawnSync(process.execPath, [path.join(import.meta.dirname, 'verify-weekly-scorecard.mjs'),
    '--episode', episode, '--end', '2026-09-08', '--artifact-dir', dir, '--data-only'], { encoding: 'utf8' })
  return `${result.stdout}${result.stderr}`
}

test('EP53 起不能降成 v1 繞過官方公司行動原件校驗', (t) => {
  assert.match(inspectVersion(t, 'ep53', 1), /不能降版繞過官方公司行動原件校驗/u)
})

test('歷史 EP51 的 v1 仍可通過版本門，後續資料檢查照常執行', (t) => {
  const output = inspectVersion(t, 'ep51', 1)
  assert.doesNotMatch(output, /不能降版繞過官方公司行動原件校驗/u)
  assert.match(output, /缺驗證輸入/u)
})

test('EP53 v2 通過版本門，缺其他原件仍擋下', (t) => {
  const output = inspectVersion(t, 'ep53', 2)
  assert.doesNotMatch(output, /不能降版繞過官方公司行動原件校驗/u)
  assert.match(output, /缺驗證輸入/u)
})
