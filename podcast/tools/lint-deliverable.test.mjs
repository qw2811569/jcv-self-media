#!/usr/bin/env node
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import test, { after } from 'node:test'

const toolsDir = path.dirname(fileURLToPath(import.meta.url))
const linter = path.join(toolsDir, 'lint-deliverable.mjs')
const workDir = mkdtempSync(path.join(tmpdir(), 'lint-deliverable-'))
after(() => rmSync(workDir, { recursive: true, force: true }))

function lint(name, body, profile = 'card') {
  const file = path.join(workDir, name)
  writeFileSync(file, body)
  const run = spawnSync('node', [linter, file, '--profile', profile], { encoding: 'utf8' })
  return { status: run.status, out: `${run.stdout}${run.stderr}` }
}

// 規則 6（日期必帶星期）只該掃顯示文字。兩側都要有 witness：
// 拿掉 tag 豁免 → 第一支變紅；把豁免寫太寬（整行跳過）→ 第二支變綠。
test('HTML 屬性裡的日期不算日期標籤', () => {
  const r = lint(
    'attr-only.html',
    '<div data-source="weekly-scorecard-2026-07-28-data.json">\n<div>截至 2026-07-28（星期二）</div>\n<div>非投資建議</div>\n',
  )
  assert.equal(r.status, 0, r.out)
  assert.ok(!r.out.includes('[日期]'), r.out)
})

test('顯示文字缺星期仍然要擋', () => {
  const r = lint(
    'shown-missing.html',
    '<div data-source="weekly-scorecard-2026-07-28-data.json">\n<div>截至 2026-07-28</div>\n',
  )
  assert.notEqual(r.status, 0, r.out)
  assert.match(r.out, /2026-07-28 缺（星期X）/)
})

test('顯示文字星期算錯要擋', () => {
  const r = lint('shown-wrong.html', '<div>截至 2026-07-28（星期三）</div>\n')
  assert.notEqual(r.status, 0, r.out)
  assert.match(r.out, /2026-07-28 標（三）實為（二）/)
})
