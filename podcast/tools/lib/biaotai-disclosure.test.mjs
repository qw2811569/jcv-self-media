import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import {
  deriveQ4Disclosure,
  q4DisclosureCoverageError,
} from './biaotai-disclosure.mjs'

const toolsDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const podcastDir = path.resolve(toolsDir, '..')
const policyPath = path.join(podcastDir, 'data', 'biaotai-policy-q34-r6-2026-08-09.json')

test('第一手發布帳推導出 ④ 的 6 發布／2 開獎／4 未開獎與 EP40 pair', () => {
  const payload = deriveQ4Disclosure(podcastDir)
  assert.deepEqual(payload.historical_record, {
    published_count: 6,
    opened_count: 2,
    pending_count: 4,
    tie_count: 0,
    effective_denominator: 2,
    hit_count: 0,
    miss_count: 2,
  })
  assert.deepEqual(payload.opened_pairs, [{
    episode: 'EP40',
    calls: [
      { call_id: 'EP40-2880', stock_id: '2880', name: '華南金', excess_pp: 8.5332, verdict: '失準' },
      { call_id: 'EP40-2892', stock_id: '2892', name: '第一金', excess_pp: 8.3051, verdict: '失準' },
    ],
  }])
  assert.equal(Object.hasOwn(payload, 'selection_limit_evidence'), false)
  assert.match(payload.card_copy, /發布 6 筆，其中 4 筆尚未開獎；已開獎 2 筆/)
})

test('舊 4/1/3/1/2 + 致茂／健策 payload 會被 CLI gate 擋下', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'biaotai-disclosure-'))
  const mutatedPolicy = path.join(tempDir, 'policy.json')
  const policy = JSON.parse(fs.readFileSync(policyPath, 'utf8'))
  policy.q4_disclosure_payload = {
    requirement: 'required',
    historical_record: {
      published_count: 4,
      tie_count: 1,
      effective_denominator: 3,
      hit_count: 1,
      miss_count: 2,
    },
    selection_limit_evidence: {
      contrasting_outcomes: [
        { stock_id: '2360', name: '致茂', verdict: '中' },
        { stock_id: '3653', name: '健策', verdict: '失準' },
      ],
    },
  }
  fs.writeFileSync(mutatedPolicy, `${JSON.stringify(policy, null, 2)}\n`)
  try {
    assert.throws(
      () => execFileSync(process.execPath, [
        path.join(toolsDir, 'check-biaotai-disclosure.mjs'),
        '--podcast-dir', podcastDir,
        '--policy', mutatedPolicy,
      ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }),
      (error) => {
        assert.equal(error.status, 1)
        assert.match(`${error.stdout ?? ''}${error.stderr ?? ''}`, /第一手發布帳不一致/)
        return true
      },
    )
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true })
  }
})

test('④ 有入席但卡面缺 disclosure 會紅，放入同一句才綠', () => {
  const payload = deriveQ4Disclosure(podcastDir)
  const scan = { divergence_ranking: [{ stock_id: '5434' }], q4_disclosure: payload }
  assert.match(q4DisclosureCoverageError(scan, ['只有排行，沒有揭露']), /④ 有入席.*缺 disclosure/)
  assert.equal(q4DisclosureCoverageError(scan, [`前文 ${payload.card_copy} 後文`]), null)
  assert.equal(q4DisclosureCoverageError({ divergence_ranking: [], q4_disclosure: payload }, []), null)
})

test('卡面 consumer CLI 對缺句 RED、補句 GREEN', () => {
  const tempPodcast = fs.mkdtempSync(path.join(os.tmpdir(), 'biaotai-card-disclosure-'))
  const epDir = path.join(tempPodcast, 'ep44')
  fs.mkdirSync(epDir)
  const payload = deriveQ4Disclosure(podcastDir)
  fs.writeFileSync(path.join(epDir, 'biaotai-scan.json'), JSON.stringify({
    divergence_ranking: [{ stock_id: '5434' }],
    q4_disclosure: payload,
  }))
  const htmlPath = path.join(epDir, 'card.html')
  fs.writeFileSync(htmlPath, '<div class="card">④ 看戲別當佈局</div>')
  const cli = path.join(toolsDir, 'check-biaotai-card-disclosure.mjs')
  try {
    assert.throws(
      () => execFileSync(process.execPath, [cli, 'ep44', '--podcast-dir', tempPodcast], {
        encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
      }),
      (error) => {
        assert.equal(error.status, 1)
        assert.match(`${error.stdout ?? ''}${error.stderr ?? ''}`, /④ 有入席.*缺 disclosure/)
        return true
      },
    )
    fs.writeFileSync(htmlPath, `<div class="card"><p>${payload.card_copy}</p></div>`)
    const output = execFileSync(process.execPath, [cli, 'ep44', '--podcast-dir', tempPodcast], { encoding: 'utf8' })
    assert.match(output, /PASS: ④ 有入席/)
  } finally {
    fs.rmSync(tempPodcast, { recursive: true, force: true })
  }
})
