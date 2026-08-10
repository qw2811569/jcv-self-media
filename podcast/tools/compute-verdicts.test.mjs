import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

const toolsDir = path.dirname(fileURLToPath(import.meta.url))
const podcastDir = path.resolve(toolsDir, '..')
const runner = path.join(toolsDir, 'compute-verdicts.mjs')

const run = (episode) => spawnSync(process.execPath, [runner, episode], {
  cwd: path.dirname(podcastDir),
  encoding: 'utf8',
})

const round4 = (value) => Number(value.toFixed(4))

test('EP38 legacy 缺契約三件套時明確 ABORT，不假報 data_pending', () => {
  const result = run('ep38')
  const output = `${result.stdout}${result.stderr}`
  assert.equal(result.status, 1)
  assert.match(output, /LEGACY_CONTRACT_GAP/)
  assert.match(output, /definition-lock\.json/)
  assert.match(output, /forecast-contracts\.json/)
  assert.match(output, /reveal-scan-contract\.json/)
  assert.doesNotMatch(output, /verdict["']?\s*:\s*["']data_pending/i)
  assert.doesNotMatch(output, /strip:/)
})

test('EP40 舊 reveal schema 的 11 筆 ok 明確 ABORT，不假報 data_pending', () => {
  const result = run('ep40')
  const output = `${result.stdout}${result.stderr}`
  assert.equal(result.status, 1)
  assert.match(output, /RETURN_SCHEMA_GAP/)
  assert.match(output, /11 筆 return_status=ok/)
  assert.match(output, /published_return_pct/)
  assert.match(output, /拒絕假報 data_pending/)
})

test('EP42 runner 依 2026-08-08 現行尺判鴻海失準，與凍結帳分開', () => {
  const result = run('ep42')
  assert.equal(result.status, 0)
  assert.match(result.stdout, /2317 鴻海\s+q2\s+失準\s+\+0\.37pp/)
  assert.match(result.stdout, /strip: 2 大中 \/ 2 中 \/ 3 失準 \/ 0 平手 ＝ 命中率 57\.1%/)
})

test('EP38 凍結檔由收盤、股利與報酬指數機械重算為九筆，matrix 另列排除', () => {
  const payload = JSON.parse(fs.readFileSync(path.join(podcastDir, 'ep38', 'verdicts.computed.json'), 'utf8'))
  const benchmarkExact = (100574.58 / 98228.75 - 1) * 100
  const benchmark = round4(benchmarkExact)
  assert.equal(benchmark, 2.3881)
  assert.equal(payload.benchmark.primary.return_pct, benchmark)
  assert.equal(payload.benchmark.declared_at_issue_sensitivity.verdict_flip_count, 0)

  const inputs = [
    ['EP38-2884', '2884', '玉山金', 1, 35.10, 35.95, 0],
    ['EP38-2006', '2006', '東和鋼鐵', 1, 70.20, 71.80, 0],
    ['EP38-2912', '2912', '統一超', 1, 243.00, 241.00, 0],
    ['EP38-5483', '5483', '中美晶', 2, 235.50, 203.50, 2.5],
    ['EP38-4904', '4904', '遠傳', 2, 103.00, 105.50, 0],
    ['EP38-2303', '2303', '聯電', 3, 144.00, 128.00, 0],
    ['EP38-1802', '1802', '台玻', 3, 56.60, 51.00, 0],
    ['EP38-1303', '1303', '南亞', 4, 199.00, 177.50, 0],
    ['EP38-2618', '2618', '長榮航', 4, 41.20, 40.70, 0],
  ]
  const expected = inputs.map(([callId, code, name, quadrant, start, end, dividend]) => {
    const stockReturn = ((end + dividend) / start - 1) * 100
    const excess = round4(stockReturn - benchmarkExact)
    let verdict
    if (quadrant === 1) verdict = excess > 2 ? '中' : excess >= -2 ? '平手' : '失準'
    else if (quadrant === 2) verdict = excess <= 0 ? '中' : '失準'
    else verdict = excess < -2 ? '中' : excess <= 2 ? '平手' : '失準'
    if (verdict === '中' && Math.abs(excess) >= 10) verdict = '大中'
    return { call_id: callId, code, name, quadrant, excess_pp: excess, verdict }
  })

  assert.deepEqual(
    payload.results.map(({ call_id, code, name, quadrant, excess_pp, verdict }) => ({
      call_id, code, name, quadrant, excess_pp, verdict,
    })),
    expected,
  )
  assert.deepEqual(payload.strip, { 大中: 4, 中: 1, 失準: 2, 平手: 2 })
  assert.deepEqual(
    payload.excluded_records.map(({ call_id, code, card_role, quadrant }) => ({
      call_id, code, card_role, quadrant,
    })),
    [
      { call_id: 'EP38-2892', code: '2892', card_role: 'matrix', quadrant: null },
      { call_id: 'EP38-2327', code: '2327', card_role: 'matrix', quadrant: null },
    ],
  )
})
