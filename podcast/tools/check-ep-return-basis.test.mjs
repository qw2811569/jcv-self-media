import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

const gate = path.join(import.meta.dirname, 'check-ep-return-basis.mjs')

function runFixture(t, payload) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'return-basis-population-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const scan = path.join(dir, 'scan.json')
  fs.writeFileSync(scan, `${JSON.stringify(payload, null, 2)}\n`)
  const result = spawnSync(process.execPath, [gate, '--scan', scan], {
    encoding: 'utf8',
  })
  return { result, all: `${result.stdout}${result.stderr}` }
}

const GOOD_ROW = {
  id: '2330',
  name: '台積電',
  published_return_pct: 1.25,
  debug_raw_return_pct: 1.25,
  return_basis: 'raw_no_action',
  return_status: 'ok',
  source_trace: [],
  requested_end: '2026-08-21',
  resolved_end: '2026-08-21',
  trading_days_used: 5,
  corporate_action_flag: false,
}

test('正確 fixture：非空 return row 真的逐列驗完後為綠', (t) => {
  const { result, all } = runFixture(t, { rows: [GOOD_ROW], meta: {} })
  assert.equal(result.status, 0, all)
  assert.match(all, /PASS — 個股報酬 basis/)
})

test('mutation：明示 --scan 但 rows 是空集合時必紅', (t) => {
  const { result, all } = runFixture(t, { rows: [], meta: { claim: 'ready' } })
  assert.equal(result.status, 2, all)
  assert.match(all, /待驗 population 是 0|空集合不能自行證明/)
})

test('mutation：sector scan 非空但 eligible filter 把 population 做成 0 時必紅', (t) => {
  const { result, all } = runFixture(t, {
    schema_version: 'sector-board/v1',
    window: {
      baseline_date: '2026-08-14',
      as_of: '2026-08-21',
      session_dates: ['2026-08-17', '2026-08-18', '2026-08-19', '2026-08-20', '2026-08-21'],
    },
    source_evidence: [],
    rows: [{ security: { stock_id: '2330', name: '台積電', market: 'twse' }, measures: { eligible: false } }],
  })
  assert.equal(result.status, 2, all)
  assert.match(all, /有 1 筆 source rows.*population 是 0/)
})
