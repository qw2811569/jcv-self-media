import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { productionCost } from './report-podcast-production-cost.mjs'

test('reports known calls without calling missing historical usage zero', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'podcast-cost-'))
  try {
    const write = (lane, state) => {
      const dir = path.join(root, 'data', lane, 'ep58')
      fs.mkdirSync(dir, { recursive: true })
      fs.writeFileSync(path.join(dir, 'latest.json'), JSON.stringify(state))
    }
    write('author-jobs', { status: 'DONE', attempt: 1, model_usage_history: [
      { attempt: 1, phase: 'research', usage: { status: 'RECORDED', duration_ms: 1200, total_cost_usd: 0.3, prompt_tokens_including_cache: 100, output_tokens: 20 } },
    ] })
    write('delivery-jobs', { status: 'REVIEWED', attempts: 2, model_usage_history: [
      { attempt: 1, label: 'codex-review', duration_ms: 1000, usage: { source: 'codex-cli-trailer', total_tokens: 75 } },
      { attempt: 2, label: 'claude-final-review', duration_ms: 2000 },
    ] })
    write('card-jobs', { status: 'DONE', attempts: 1, model_usage_history: [
      { attempt: 1, label: 'claude-card-review', duration_ms: 500, usage_status: 'recorded',
        usage: { source: 'claude-cli-result', total_cost_usd: 0.1, prompt_tokens_including_cache: 60, output_tokens: 10 } },
    ] })
    const result = productionCost(root, 'ep58')
    assert.equal(result.measured_model_calls, 4)
    assert.equal(result.known_cost_usd, 0.4)
    assert.equal(result.total_cost_usd, null)
    assert.equal(result.known_model_duration_ms, 4700)
    assert.deepEqual(Object.fromEntries(Object.entries(result.lanes).map(([lane, value]) => [lane, [value.started_model_calls, value.known_model_duration_ms, value.missing_usage_calls, value.known_cost_usd]])), {
      author: [1, 1200, 0, 0.3], delivery: [2, 3000, 1, null], cards: [1, 500, 0, 0.1],
    })
    assert.deepEqual(result.legacy_unmeasured_lanes, [])
    assert.equal(result.missing_usage_calls, 1)
    assert.equal(result.known_tokens.claude_prompt_including_cache, 160)
    assert.equal(result.known_tokens.codex_total, 75)
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})

test('missing episode and malformed episode fail honestly', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'podcast-cost-'))
  try {
    assert.equal(productionCost(root, 'ep58').measured_model_calls, 0)
    assert.equal(productionCost(root, 'ep58').lanes.author.status, 'NO_RECEIPT')
    assert.equal(productionCost(root, 'ep58').lanes.author.started_model_calls, 0)
    assert.equal(productionCost(root, 'ep58').total_cost_usd, null)
    assert.throws(() => productionCost(root, '../ep58'), /EPISODE_INVALID/u)
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})

test('pre-telemetry attempts stay explicitly unmeasured', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'podcast-cost-'))
  try {
    const dir = path.join(root, 'data', 'delivery-jobs', 'ep57')
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'latest.json'), JSON.stringify({ status: 'REPAIR_REQUIRED', attempts: 2 }))
    const result = productionCost(root, 'ep57')
    assert.deepEqual(result.legacy_unmeasured_lanes, ['delivery'])
    assert.equal(result.total_cost_usd, null)
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})

test('a migrated history containing only attempt two cannot erase attempt one', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'podcast-cost-'))
  try {
    const dir = path.join(root, 'data', 'delivery-jobs', 'ep58')
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'latest.json'), JSON.stringify({ status: 'REVIEWED', attempts: 2,
      model_usage_history: [{ attempt: 2, label: 'claude-review', usage_status: 'recorded',
        usage: { source: 'claude-cli-result', total_cost_usd: 0.2 } }] }))
    assert.deepEqual(productionCost(root, 'ep58').legacy_unmeasured_lanes, ['delivery'])
    assert.equal(productionCost(root, 'ep58').total_cost_usd, null)
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})

test('in-flight children and launch failures are not charged as completed calls', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'podcast-cost-'))
  try {
    const dir = path.join(root, 'data', 'delivery-jobs', 'ep58')
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'latest.json'), JSON.stringify({ status: 'REVIEW_PROCESS_WAITING', attempts: 1,
      active_child: { pid: 123 }, model_usage_history: [
        { attempt: 1, label: 'claude-review', usage_status: 'not_started', duration_ms: 5 },
      ] }))
    const result = productionCost(root, 'ep58')
    assert.deepEqual(result.in_flight_unmeasured_lanes, ['delivery'])
    assert.equal(result.not_started_calls, 1)
    assert.equal(result.measured_model_calls, 0)
    assert.equal(result.missing_usage_calls, 0)
    assert.equal(result.total_cost_usd, null)
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})
