#!/usr/bin/env node
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import {
  assertLegacySegmentProjection,
  assertManifestMatchesContract,
  buildManifest,
  loadEpisodeContract,
} from './episode-contract.mjs'

const productionTypesPath = path.resolve(import.meta.dirname, '..', 'episode-types.json')

function fixtureType(overrides = {}) {
  return {
    id: 'fri',
    expected_weekday: 'fri',
    segment_roles: [
      {
        n: 1,
        role_id: 'market_weekly',
        heading_lint_any_of: ['大盤週報'],
        note: '大盤週報＋下週行事曆',
      },
      {
        n: 2,
        role_id: 'reveal_and_outlook',
        heading_lint_any_of: ['開獎'],
        note: '上週開獎＋下週趨勢',
      },
      {
        n: 3,
        role_id: 'holdings',
        heading_lint_any_of: ['持倉'],
        note: '持倉',
      },
    ],
    required_artifact_roles: ['draft', 'title_and_description', 'research', 'rundown'],
    prohibited_artifact_roles: ['weekly_scorecard'],
    producer_artifacts: [
      { id: 'recordingMarketPack', lane: 'recording', canonical_files: ['recording-market-pack.json'] },
      { id: 'marketPack', lane: 'release', canonical_files: ['market-pack.json'] },
    ],
    manifest_artifacts: {
      draft: 'draft.md',
      title_and_description: 'title-and-description.md',
      research: 'research.md',
      rundown: 'rundown.md',
    },
    dynamic_manifest_artifacts: {},
    ...overrides,
  }
}

function makeRoot(t, { type = fixtureType(), registryEpisode = {} } = {}) {
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'episode-contract-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  fs.mkdirSync(path.join(podcastDir, 'tools'))
  fs.writeFileSync(
    path.join(podcastDir, 'tools', 'episode-types.json'),
    `${JSON.stringify({ schema_version: 1, types: { fri: type } }, null, 2)}\n`,
  )
  fs.writeFileSync(
    path.join(podcastDir, 'episode-registry.json'),
    `${JSON.stringify({
      schema_version: 1,
      active_episode: 'ep44',
      episodes: {
        ep44: {
          episode: 44,
          air_date: '2026-08-08',
          weekday: 'sat',
          slot_type: 'fri',
          previous_published_episode: 'ep43',
          status: 'in_production',
          exception: {
            reason: '原定週五時段改於週六錄製',
            original_slot: '2026-08-07(Fri)',
            replaces: '2026-08-07(Fri) 週五型時段',
            counts_as_episode: true,
            next_normal_slot: '2026-08-12(Wed)',
          },
          ...registryEpisode,
        },
      },
    }, null, 2)}\n`,
  )
  return podcastDir
}

test('auto 只讀 registry active_episode，producer 明列 recording/release lane', (t) => {
  const podcastDir = makeRoot(t)
  const contract = loadEpisodeContract({ podcastDir, episodeArg: 'auto' })

  assert.equal(contract.episodeArg, 'ep44')
  assert.equal(contract.slotType, 'fri')
  assert.deepEqual(contract.type.segment_roles.map((role) => role.role_id), [
    'market_weekly',
    'reveal_and_outlook',
    'holdings',
  ])
  assert.deepEqual(contract.type.producer_artifacts.map((artifact) => artifact.id), [
    'recordingMarketPack',
    'marketPack',
  ])
  assert.deepEqual(contract.type.producer_artifacts.map((artifact) => artifact.lane), [
    'recording',
    'release',
  ])
})

test('current wed 對帳單 producer 與 manifest 都鎖同一個系列子目錄', () => {
  const types = JSON.parse(fs.readFileSync(productionTypesPath, 'utf8'))
  const wed = types.types.wed
  const producer = wed.producer_artifacts.find((artifact) => artifact.id === 'weeklyScorecard')
  assert.deepEqual(producer.canonical_files, [
    'weekly-scorecard-*-data.json',
    '每週對帳單/EP{episode}-每週對帳單-*.html',
    '每週對帳單/EP{episode}-每週對帳單-*.jpg',
  ])
  assert.equal(
    wed.manifest_artifacts.weekly_scorecard,
    '每週對帳單/EP{episode}-每週對帳單-{window_end}.jpg',
  )
})

test('無 consumer 的 work/check 政策欄位不得回塞成假 authority', (t) => {
  for (const field of ['allowed_work_kinds', 'prohibited_work_kinds', 'required_check_ids']) {
    const type = fixtureType({ [field]: ['looks-required-but-is-not-wired'] })
    const podcastDir = makeRoot(t, { type })
    assert.throws(
      () => loadEpisodeContract({ podcastDir, episodeArg: 'ep44' }),
      new RegExp(`schema 未宣告欄位：${field}`),
    )
  }
})

test('negative：producer lane 缺漏或未知值都 fail closed', (t) => {
  const missing = fixtureType()
  delete missing.producer_artifacts[0].lane
  let podcastDir = makeRoot(t, { type: missing })
  assert.throws(() => loadEpisodeContract({ podcastDir, episodeArg: 'ep44' }), /缺必要欄位 lane/)

  const invalid = fixtureType()
  invalid.producer_artifacts[0].lane = 'cards'
  podcastDir = makeRoot(t, { type: invalid })
  assert.throws(() => loadEpisodeContract({ podcastDir, episodeArg: 'ep44' }), /lane 只能是 recording 或 release/)
})

test('recording lane 可為空，release lane 仍為必要', (t) => {
  const noRecording = fixtureType()
  noRecording.producer_artifacts[0].lane = 'release'
  let podcastDir = makeRoot(t, { type: noRecording })
  assert.doesNotThrow(() => loadEpisodeContract({ podcastDir, episodeArg: 'ep44' }))

  const noRelease = fixtureType()
  noRelease.producer_artifacts[1].lane = 'recording'
  podcastDir = makeRoot(t, { type: noRelease })
  assert.throws(
    () => loadEpisodeContract({ podcastDir, episodeArg: 'ep44' }),
    /必須至少有一個 release lane artifact/,
  )
})

test('release preflight exception 是 optional；合法 waiver 原樣投影', (t) => {
  const waiver = {
    waiver_id: 'EP44-MANUAL-PRODUCTION-TEST',
    kind: 'manual_production',
    scope: 'mark_published_only',
    expected_failure_id: 'production_receipt',
    owner: '主持人',
    expires_on: '2099-12-31',
    reason: 'fixture 實際為手動產製，不補造 runner receipt。',
  }
  const podcastDir = makeRoot(t, { registryEpisode: { release_preflight_exception: waiver } })
  const contract = loadEpisodeContract({ podcastDir, episodeArg: 'ep44' })
  assert.deepEqual(contract.registry.release_preflight_exception, waiver)
})

test('release preflight exception closed schema／enum／日期都 fail closed', (t) => {
  const valid = {
    waiver_id: 'EP44-MANUAL-PRODUCTION-TEST',
    kind: 'manual_production',
    scope: 'mark_published_only',
    expected_failure_id: 'production_receipt',
    owner: '主持人',
    expires_on: '2099-12-31',
    reason: 'fixture reason',
  }
  const invalids = [
    { ...valid, unknown: true },
    { ...valid, kind: 'missing_receipt' },
    { ...valid, scope: 'all_checks' },
    { ...valid, expected_failure_id: 'anything' },
    { ...valid, owner: '' },
    { ...valid, reason: '' },
    { ...valid, expires_on: '2099-02-31' },
  ]
  for (const release_preflight_exception of invalids) {
    const podcastDir = makeRoot(t, { registryEpisode: { release_preflight_exception } })
    assert.throws(
      () => loadEpisodeContract({ podcastDir, episodeArg: 'ep44' }),
      /release_preflight_exception|schema 未宣告|只能是|非空字串|有效日期/,
    )
  }
})

test('negative：segment_roles 空陣列不得形成 vacuous green', (t) => {
  const podcastDir = makeRoot(t, { type: fixtureType({ segment_roles: [] }) })
  assert.throws(
    () => loadEpisodeContract({ podcastDir, episodeArg: 'ep44' }),
    /segment_roles.*恰 3|恰有 3 段/,
  )
})

test('negative：段號重複或 heading_lint_any_of 空白都屬 config error', (t) => {
  const duplicate = fixtureType()
  duplicate.segment_roles[1].n = 1
  let podcastDir = makeRoot(t, { type: duplicate })
  assert.throws(
    () => loadEpisodeContract({ podcastDir, episodeArg: 'ep44' }),
    /段號.*1.*2.*3|n.*1.*2.*3/,
  )

  const emptyLint = fixtureType()
  emptyLint.segment_roles[0].heading_lint_any_of = []
  podcastDir = makeRoot(t, { type: emptyLint })
  assert.throws(
    () => loadEpisodeContract({ podcastDir, episodeArg: 'ep44' }),
    /heading_lint_any_of.*非空/,
  )
})

test('negative：registry 缺集不得 fallback 奇偶或目錄名', (t) => {
  const podcastDir = makeRoot(t)
  assert.throws(
    () => loadEpisodeContract({ podcastDir, episodeArg: 'ep46' }),
    /registry.*ep46.*不存在|ep46.*registry/,
  )
})

test('legacy manifest 的 segment_contract 只能是 canonical type 的 exact projection', (t) => {
  const podcastDir = makeRoot(t)
  const contract = loadEpisodeContract({ podcastDir, episodeArg: 'ep44' })
  const exact = contract.legacySegmentProjection

  assert.doesNotThrow(() => assertLegacySegmentProjection({ segment_contract: exact }, contract))
  const drifted = structuredClone(exact)
  drifted[0].must_include = ['開獎']
  assert.throws(
    () => assertLegacySegmentProjection({ segment_contract: drifted }, contract),
    /segment_contract.*canonical.*不一致|exact projection/,
  )
})

test('新 manifest 由 type 產生且不再複製 segment_contract', (t) => {
  const podcastDir = makeRoot(t)
  const contract = loadEpisodeContract({ podcastDir, episodeArg: 'ep44' })
  const manifest = buildManifest(contract)

  assert.equal(manifest.episode, 44)
  assert.equal(manifest.slot, 'fri')
  assert.equal(Object.hasOwn(manifest, 'segment_contract'), false)
  assert.equal(manifest.contract_ref.episode, 'ep44')
  assert.match(manifest.contract_ref.type_sha256, /^[a-f0-9]{64}$/)
})

test('dynamic manifest role 到 since_episode 必須產 planned placeholder', (t) => {
  const type = fixtureType({
    required_artifact_roles: [
      'draft', 'title_and_description', 'research', 'rundown', 'weekly_taiwan_watch',
    ],
    dynamic_manifest_artifacts: {
      weekly_taiwan_watch: { since_episode: 44 },
    },
  })
  const podcastDir = makeRoot(t, { type })
  const manifest = buildManifest(loadEpisodeContract({ podcastDir, episodeArg: 'ep44' }))

  assert.deepEqual(manifest.artifacts.weekly_taiwan_watch, {
    status: 'planned',
    scope_id: 'weekly_taiwan_watch',
    since_episode: 44,
  })
})

test('required_artifact_roles 不得再與 static＋dynamic manifest consumer 漂移', (t) => {
  const type = fixtureType({
    required_artifact_roles: ['draft'],
  })
  const podcastDir = makeRoot(t, { type })
  assert.throws(
    () => loadEpisodeContract({ podcastDir, episodeArg: 'ep44' }),
    /static＋dynamic manifest roles exact equality/u,
  )
})

test('manifest contract_ref 的 type／registry SHA 漂移都 fail closed', (t) => {
  const podcastDir = makeRoot(t)
  const contract = loadEpisodeContract({ podcastDir, episodeArg: 'ep44' })

  for (const field of ['type_sha256', 'registry_sha256']) {
    const manifest = buildManifest(contract)
    manifest.contract_ref[field] = '0'.repeat(64)
    assert.throws(
      () => assertManifestMatchesContract(manifest, contract),
      new RegExp(`contract_ref\\.${field}.*漂移`),
    )
  }
})

test('manifest role 不得缺少、多出或漂移 static descriptor', (t) => {
  const podcastDir = makeRoot(t)
  const contract = loadEpisodeContract({ podcastDir, episodeArg: 'ep44' })

  const missing = buildManifest(contract)
  delete missing.artifacts.research
  assert.throws(
    () => assertManifestMatchesContract(missing, contract),
    /role keys.*exact equality/,
  )

  const extra = buildManifest(contract)
  extra.artifacts.shadow_role = 'shadow.md'
  assert.throws(
    () => assertManifestMatchesContract(extra, contract),
    /role keys.*exact equality/,
  )

  const drifted = buildManifest(contract)
  drifted.artifacts.draft = 'copy/draft.md'
  assert.throws(
    () => assertManifestMatchesContract(drifted, contract),
    /artifacts\.draft.*static descriptor 漂移/,
  )
})

test('window_end descriptor 接受合法 materialized 日期，但不接受改名或任意路徑', (t) => {
  const base = fixtureType()
  const type = fixtureType({
    required_artifact_roles: [...base.required_artifact_roles, 'weekly_scorecard'],
    prohibited_artifact_roles: [],
    manifest_artifacts: {
      ...base.manifest_artifacts,
      weekly_scorecard: 'EP{episode}-每週對帳單-{window_end}.jpg',
    },
  })
  const podcastDir = makeRoot(t, { type })
  const contract = loadEpisodeContract({ podcastDir, episodeArg: 'ep44' })
  const manifest = buildManifest(contract)

  assert.equal(manifest.artifacts.weekly_scorecard, 'EP44-每週對帳單-{window_end}.jpg')
  manifest.artifacts.weekly_scorecard = 'EP44-每週對帳單-2026-08-07.jpg'
  assert.doesNotThrow(() => assertManifestMatchesContract(manifest, contract))

  for (const invalid of [
    'EP44-每週對帳單.jpg',
    'EP44-每週對帳單-2026-02-31.jpg',
    'cards/EP44-每週對帳單-2026-08-07.jpg',
    'EP44-本週族群榜-2026-08-07.jpg',
  ]) {
    manifest.artifacts.weekly_scorecard = invalid
    assert.throws(
      () => assertManifestMatchesContract(manifest, contract),
      /weekly_scorecard.*static descriptor 漂移/,
    )
  }
})

test('manifest descriptor 的未知 placeholder 要 fail closed', (t) => {
  const type = fixtureType()
  type.manifest_artifacts.draft = '{guessed_date}-draft.md'
  const podcastDir = makeRoot(t, { type })
  assert.throws(
    () => loadEpisodeContract({ podcastDir, episodeArg: 'ep44' }),
    /不支援的 placeholder：guessed_date/,
  )
})

test('dynamic planned placeholder 必須 exact；materialized object 留給 downstream gate', (t) => {
  const type = fixtureType({
    required_artifact_roles: [
      'draft', 'title_and_description', 'research', 'rundown', 'weekly_taiwan_watch',
    ],
    dynamic_manifest_artifacts: {
      weekly_taiwan_watch: { since_episode: 44 },
    },
  })
  const podcastDir = makeRoot(t, { type })
  const contract = loadEpisodeContract({ podcastDir, episodeArg: 'ep44' })

  const driftedPlanned = buildManifest(contract)
  driftedPlanned.artifacts.weekly_taiwan_watch.since_episode = 45
  assert.throws(
    () => assertManifestMatchesContract(driftedPlanned, contract),
    /weekly_taiwan_watch planned placeholder.*漂移/,
  )

  const materialized = buildManifest(contract)
  materialized.artifacts.weekly_taiwan_watch = {
    status: 'ready',
    scope_id: 'weekly_taiwan_watch',
    cards: { cover: 'cards/cover.png' },
  }
  assert.doesNotThrow(() => assertManifestMatchesContract(materialized, contract))
})
