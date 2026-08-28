import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import {
  deriveEpisodeSourceState,
  validateFreezeConfig,
  validateIssuanceFinalization,
  validatePolicyPins,
  weekdayLabel,
} from './lib/strategy-governance.mjs'

const podcastDir = path.resolve(import.meta.dirname, '..')
const freezePath = path.join(
  podcastDir,
  'data',
  'strategy-evaluation',
  'q1-live-strategy-freeze.json',
)

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}

function sha256File(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}

function actualPolicy(pin) {
  const file = path.join(podcastDir, pin.path)
  assert.equal(fs.existsSync(file), true, `frozen policy 不存在：${pin.path}`)
  const policy = readJson(file)
  return {
    path: pin.path,
    version: policy.policy_version,
    sha256: sha256File(file),
  }
}

test('EP50 live strategy state is frozen and honestly blocked by missing issuance sources', () => {
  const freeze = readJson(freezePath)
  validateFreezeConfig(freeze)
  validatePolicyPins(freeze, {
    live_policy: actualPolicy(freeze.live_policy),
    shadow_policy: actualPolicy(freeze.shadow_policy),
  })

  const livePolicy = readJson(path.join(podcastDir, freeze.live_policy.path))
  assert.equal(
    livePolicy.q1_shadow?.policy_version,
    freeze.shadow_policy.version,
    'A3 frozen live policy 必須明文指向同一份 A2 shadow policy version',
  )

  const registry = readJson(path.join(podcastDir, 'episode-registry.json'))
  const registryEntry = registry.episodes?.[freeze.effective_episode]
  assert.ok(registryEntry, `${freeze.effective_episode} 不在 episode registry`)
  assert.equal(registryEntry.slot_type, 'fri')
  assert.equal(registryEntry.air_date, freeze.current_episode_state.selection_slot_date)
  assert.equal(weekdayLabel(registryEntry.air_date), freeze.effective_slot)

  const requiredSources = freeze.current_episode_state.required_sources
  const sourceExists = Object.fromEntries(
    Object.entries(requiredSources).map(([key, rel]) => [key, fs.existsSync(path.join(podcastDir, rel))]),
  )
  const actualState = deriveEpisodeSourceState({
    episode: freeze.effective_episode,
    selectionSlotDate: registryEntry.air_date,
    requiredSources,
    sourceExists,
  })
  assert.deepEqual(
    actualState,
    freeze.current_episode_state,
    'EP50 source state 漂移：正式 issuance 出現後必須重新驗證，不能沿用 blocked 或假裝 formal',
  )

  assert.equal(actualState.status, 'blocked_by_source')
  assert.equal(actualState.gate_outcome, 'BLOCKED_BY_SOURCE')
  assert.equal(actualState.status_reason, 'issuance_not_finalized')
  assert.equal(actualState.publication_eligibility, 'shadow_only')
  assert.equal(actualState.formal_scoring_eligible, false)
  assert.equal(actualState.paired_strategy_evaluable, false)
  assert.equal(actualState.q1_kpi_status, 'not_computable')

  const issuanceKeys = [
    'biaotai_scan',
    'selection_first_pass',
    'selection_preflight',
    'selection_finalization',
  ]
  if (issuanceKeys.every((key) => sourceExists[key])) {
    const finalization = readJson(path.join(podcastDir, requiredSources.selection_finalization))
    validateIssuanceFinalization({
      episode: freeze.effective_episode,
      selectionSlotDate: registryEntry.air_date,
      finalization,
      sourceSha256: {
        biaotai_scan: sha256File(path.join(podcastDir, requiredSources.biaotai_scan)),
        selection_first_pass: sha256File(path.join(podcastDir, requiredSources.selection_first_pass)),
        selection_preflight: sha256File(path.join(podcastDir, requiredSources.selection_preflight)),
      },
    })
  }

  const revealVerdicts = readJson(path.join(podcastDir, 'ep50', 'verdicts.computed.json'))
  assert.equal(
    revealVerdicts.parent_population,
    'ep48/published-calls.json',
    'current EP50 verdict artifact 是 EP48 開獎，不得接成 EP50 新策略績效',
  )
  assert.notEqual(revealVerdicts.parent_population, requiredSources.published_calls)
})
