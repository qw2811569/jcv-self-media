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

test('EP50 source-ready shadow state 必須等於實況，且不得事後補成 A3/A2 cohort', () => {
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
  assert.deepEqual(actualState, freeze.current_episode_state)
  assert.equal(actualState.status, 'source_ready')
  assert.equal(actualState.gate_outcome, 'SHADOW_ONLY')
  assert.equal(actualState.status_reason, 'publication_not_verified')
  assert.equal(actualState.publication_eligibility, 'shadow_only')
  assert.equal(actualState.formal_scoring_eligible, false)
  assert.equal(actualState.paired_strategy_evaluable, false)
  assert.equal(actualState.q1_kpi_status, 'shadow_only')

  const ep50Receipt = readJson(path.join(podcastDir, requiredSources.selection_preflight))
  assert.equal(ep50Receipt.selection_experiment ?? null, null)
  assert.equal(ep50Receipt.strategy_cohort ?? null, null)
  const a3A2Index = readJson(path.join(
    podcastDir,
    'data/strategy-evaluation/a3-a2-issuance-index.json',
  ))
  assert.equal(a3A2Index.experiment_id, 'q1-a3-live-vs-a2-shadow')
  assert.equal(
    a3A2Index.entries.some((entry) => entry.selection_week_end === registryEntry.air_date),
    false,
    'EP50 不得事後回填進 EP52+ A3/A2 prospective cohort',
  )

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
