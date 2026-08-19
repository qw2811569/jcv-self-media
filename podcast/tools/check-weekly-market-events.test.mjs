import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import {
  claimPayload,
  computeClaimIntegritySha256,
  computeSourceSetSha256,
  sha256File,
  validateWeeklyMarketEvents,
} from './check-weekly-market-events.mjs'

const hash = (value) => crypto.createHash('sha256').update(value).digest('hex')

function write(file, body) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, body)
}

function date(date_, weekday) {
  return { date: date_, label: `${date_}(${weekday})` }
}

function createFixture({ withEvent = true, companion = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'weekly-market-events-test-'))
  const artifactPath = path.join(dir, 'weekly-market-events.json')
  const wedPath = path.join(dir, 'wednesday-actual.json')
  const friPath = path.join(dir, 'friday-forward.json')
  const podcastPath = path.join(dir, 'podcast-draft.md')
  write(wedPath, '{"role":"sector_board.actual"}\n')
  write(friPath, '{"role":"friday_forward"}\n')
  write(podcastPath, '# Podcast companion\n同一筆已確認事件。\n')

  const sources = withEvent ? [
    {
      source_id: 'primary-1',
      source_type: 'official',
      publisher: '官方機關',
      domain: 'official.example',
      url: 'https://official.example/release/1',
      published_at: '2026-08-13T10:00:00+08:00',
      published_on: date('2026-08-13', 'Thu'),
      raw_sha256: hash('primary raw bytes'),
    },
    {
      source_id: 'second-1',
      source_type: 'independent_media',
      publisher: '獨立媒體',
      domain: 'news.example',
      url: 'https://news.example/report/1',
      published_at: '2026-08-13T11:00:00+08:00',
      published_on: date('2026-08-13', 'Thu'),
      raw_sha256: hash('independent report bytes'),
    },
  ] : []

  const event = withEvent ? {
    event_id: 'policy-change-20260813',
    claim_id: 'CLAIM-20260813-01',
    status: 'confirmed',
    category: 'policy',
    event_date: date('2026-08-13', 'Thu'),
    confirmed_at: '2026-08-13T11:00:00+08:00',
    headline: '新規則正式通過並公告生效日',
    new_fact: '主管機關正式通過新規則，並公告明確生效日期。',
    investor_recalc: {
      dimension: 'rule',
      summary: '散戶要重算交易規則與生效時程。',
    },
    unknown: '市場實際採用速度仍待後續資料確認。',
    primary_number: {
      display: '3 家公司',
      value: 3,
      unit: '家公司',
      as_of: date('2026-08-13', 'Thu'),
    },
    scope: {
      kind: 'multi_issuer',
      affected_issuer_keys: ['issuer-a', 'issuer-b', 'issuer-c'],
      evidence: '正式公告直接列出三家上市櫃公司。',
      major_issuer_rank: null,
    },
    novelty: {
      state_version: 1,
      prior_state_version: null,
      transition_from: 'proposal',
      transition_to: 'approved',
    },
    evidence: {
      primary_source_id: 'primary-1',
      independent_second_source_id: 'second-1',
      supporting_source_ids: [],
      source_set_sha256: '0'.repeat(64),
    },
    claim_integrity_sha256: '0'.repeat(64),
    selection_rank: 1,
    selection_reason: '規則已正式通過，且直接影響三家公司。',
    role_boundary: {
      mode: companion ? 'podcast_companion' : 'new_market_event',
      wednesday_actual_copy: false,
      friday_forward_copy: false,
      wednesday_actual_ref: { path: path.basename(wedPath), sha256: sha256File(wedPath) },
      friday_forward_ref: { path: path.basename(friPath), sha256: sha256File(friPath) },
      finding: '內容是已確認事件，不複製行情榜或下週名單。',
      podcast_companion: null,
    },
  } : null

  if (event) {
    const sourceById = new Map(sources.map((source) => [source.source_id, source]))
    event.evidence.source_set_sha256 = computeSourceSetSha256(event, sourceById)
    event.claim_integrity_sha256 = computeClaimIntegritySha256(event, event.evidence.source_set_sha256)
    if (companion) {
      event.role_boundary.podcast_companion = {
        badge: '本集重點',
        artifact: { path: path.basename(podcastPath), sha256: sha256File(podcastPath) },
        claim_manifest: {
          ...claimPayload(event, event.evidence.source_set_sha256),
          claim_integrity_sha256: event.claim_integrity_sha256,
        },
      }
    }
  }

  const artifact = {
    $schema: '../tools/weekly-market-events.schema.json',
    schema_version: 'weekly-market-events/v1',
    artifact_stage: 'canonical',
    episode: 'EP48',
    pilot: {
      pilot_id: 'weekly-market-events-four-week-pilot-2026-08-14',
      week_index: 1,
      total_weeks: 4,
      timezone: 'Asia/Taipei',
      cadence: { weekday: 'Sunday', local_time: '12:00' },
      external_scheduler_installed: false,
    },
    window: {
      start: date('2026-08-10', 'Mon'),
      end: date('2026-08-14', 'Fri'),
      start_after_previous_week_close: true,
      end_at_current_week_close: true,
      close_at: '2026-08-14T13:30:00+08:00',
      as_of: '2026-08-14T20:00:00+08:00',
      late_confirmation_policy: 'roll_to_next_week',
    },
    completeness: 'full',
    planned_release_at: '2026-08-16T12:00:00+08:00',
    release_action: withEvent ? 'render' : 'skip',
    selection_policy: {
      max_events: 3,
      zero_event_action: 'skip',
      status_policy: 'confirmed_only',
      source_policy: 'primary_plus_independent_secondary',
      same_issuer_cap: 1,
      same_category_cap: 2,
      forbid_wednesday_actual_copy: true,
      forbid_friday_forward_copy: true,
      podcast_companion_policy: 'same_claim_date_number_source_hash',
      history_path: 'weekly-market-events-history.jsonl',
    },
    sources,
    selected_events: event ? [event] : [],
    excluded_candidates: [],
  }
  write(artifactPath, `${JSON.stringify(artifact, null, 2)}\n`)
  return {
    dir,
    artifact,
    artifactPath,
    historyPath: path.join(dir, 'weekly-market-events-history.jsonl'),
    save() { write(artifactPath, `${JSON.stringify(artifact, null, 2)}\n`) },
    cleanup() { fs.rmSync(dir, { recursive: true, force: true }) },
  }
}

function errorsFor(fixture, options = {}) {
  fixture.save()
  return validateWeeklyMarketEvents({ artifactPath: fixture.artifactPath, ...options }).errors.join('\n')
}

test('positive：0 件是合法 SKIP，不為固定出卡硬湊', (t) => {
  const fixture = createFixture({ withEvent: false })
  t.after(() => fixture.cleanup())
  assert.equal(errorsFor(fixture), '')
})

test('positive：confirmed 事件通過雙證、完整日期、scope/payoff/novelty 與 role boundary', (t) => {
  const fixture = createFixture()
  t.after(() => fixture.cleanup())
  assert.equal(errorsFor(fixture, { expectStage: 'canonical' }), '')
})

test('positive：CLI 入口對 canonical artifact 回 PASS', (t) => {
  const fixture = createFixture()
  t.after(() => fixture.cleanup())
  const cli = spawnSync(process.execPath, [
    path.join(path.dirname(new URL(import.meta.url).pathname), 'check-weekly-market-events.mjs'),
    fixture.artifactPath,
    '--expect-stage',
    'canonical',
  ], { encoding: 'utf8' })
  assert.equal(cli.status, 0, `${cli.stdout}\n${cli.stderr}`)
  assert.match(cli.stdout, /^PASS weekly-market-events：EP48｜pilot 1\/4｜1 件/m)
})

test('positive：podcast_companion 只有 claim/date/number/source hash 完全同源才通過', (t) => {
  const fixture = createFixture({ companion: true })
  t.after(() => fixture.cleanup())
  assert.equal(errorsFor(fixture), '')
})

test('negative：容量、confirmed-only、雙源獨立性、完整日期與週日節奏 fail closed', (t) => {
  const cases = [
    {
      name: '超過 3 件',
      mutate: (artifact) => {
        artifact.selected_events = [0, 1, 2, 3].map((index) => ({
          ...structuredClone(artifact.selected_events[0]),
          event_id: `event-${index}`,
          claim_id: `CLAIM-${index}`,
          selection_rank: index + 1,
        }))
      },
      match: /must NOT have more than 3 items|maxItems|超過/,
    },
    {
      name: 'selected 不是 confirmed',
      mutate: (artifact) => { artifact.selected_events[0].status = 'developing' },
      match: /confirmed|constant|allowed value/,
    },
    {
      name: 'second source 與 primary 同 domain',
      mutate: (artifact) => {
        artifact.sources[1].domain = 'official.example'
        artifact.sources[1].url = 'https://official.example/second'
      },
      match: /independent second source 不得與 primary 同 domain/,
    },
    {
      name: '日期星期錯',
      mutate: (artifact) => { artifact.selected_events[0].event_date.label = '2026-08-13(Wed)' },
      match: /event_date.label 應為 2026-08-13\(Thu\)/,
    },
    {
      name: '不是週日 12 點',
      mutate: (artifact) => { artifact.planned_release_at = '2026-08-15T12:00:00+08:00' },
      match: /必須是週日 12:00/,
    },
    {
      name: '單一大公司事件不是公司正式揭露',
      mutate: (artifact) => {
        artifact.selected_events[0].scope = {
          kind: 'major_single_issuer',
          affected_issuer_keys: ['issuer-a'],
          evidence: '單一公司位列加權權重前十名。',
          major_issuer_rank: {
            metric: 'taiex_weight',
            rank: 5,
            as_of: date('2026-08-13', 'Thu'),
            source_id: 'primary-1',
          },
        }
      },
      match: /major_single_issuer 必須以公司正式揭露作 primary source/,
    },
  ]
  for (const item of cases) {
    const fixture = createFixture()
    item.mutate(fixture.artifact)
    const errors = errorsFor(fixture)
    fixture.cleanup()
    assert.match(errors, item.match, item.name)
  }
})

test('negative：0 件不跳過、partial、收盤後才確認、缺 payoff 都不得 promote', (t) => {
  const cases = [
    {
      name: '0 件卻 render',
      make: () => createFixture({ withEvent: false }),
      mutate: (artifact) => { artifact.release_action = 'render' },
      match: /0 件必須 release_action=skip/,
    },
    {
      name: 'partial',
      make: () => createFixture(),
      mutate: (artifact) => { artifact.completeness = 'partial' },
      match: /partial 不得 promote 或 render/,
    },
    {
      name: '確認時間晚於本週收盤',
      make: () => createFixture(),
      mutate: (artifact) => { artifact.selected_events[0].confirmed_at = '2026-08-14T16:00:00+08:00' },
      match: /必須滾到下一期/,
    },
    {
      name: 'primary source 收盤後才發布',
      make: () => createFixture(),
      mutate: (artifact) => {
        artifact.sources[0].published_at = '2026-08-14T15:00:00+08:00'
        artifact.sources[0].published_on = date('2026-08-14', 'Fri')
      },
      match: /primary source 在本週收盤後才發布/,
    },
    {
      name: '缺 payoff',
      make: () => createFixture(),
      mutate: (artifact) => { delete artifact.selected_events[0].investor_recalc },
      match: /investor_recalc|required property/,
    },
  ]
  for (const item of cases) {
    const fixture = item.make()
    item.mutate(fixture.artifact)
    const errors = errorsFor(fixture)
    fixture.cleanup()
    assert.match(errors, item.match, item.name)
  }
})

test('negative：不得複製 Wednesday 榜或 Friday roster；companion hash 漂移也會紅', (t) => {
  const overlap = createFixture()
  overlap.artifact.selected_events[0].new_fact = '本週領漲排行已經出爐。'
  assert.match(errorsFor(overlap), /疑似複製\s+週三行情榜語意/)
  overlap.cleanup()

  const companion = createFixture({ companion: true })
  companion.artifact.selected_events[0].role_boundary.podcast_companion.claim_manifest.claim_text = '這是另一個完全不同的結論。'
  assert.match(errorsFor(companion), /claim\/date\/number\/source hash 未與事件同源/)
  companion.cleanup()
})

test('negative：history 同 event_id＋state_version 不得重複發布', (t) => {
  const fixture = createFixture()
  t.after(() => fixture.cleanup())
  const event = fixture.artifact.selected_events[0]
  write(fixture.historyPath, `${JSON.stringify({
    schema_version: 'weekly-market-events-history/v1',
    event_id: event.event_id,
    state_version: event.novelty.state_version,
    transition_to: event.novelty.transition_to,
    first_seen_week: date('2026-08-14', 'Fri'),
    published_at: '2026-08-16T12:00:00+08:00',
    artifact_sha256: hash('prior canonical artifact'),
  })}\n`)
  const errors = errorsFor(fixture, { historyPath: fixture.historyPath })
  assert.match(errors, /已在 history，NOVELTY gate 失敗/)
})

test('negative：pilot 第 2–4 週不得省略 append-only history', (t) => {
  const fixture = createFixture()
  t.after(() => fixture.cleanup())
  fixture.artifact.pilot.week_index = 2
  assert.match(errorsFor(fixture), /pilot week 2\/4 必須帶 --history/)
})

test('命名不會撞到 weekly-scorecard-*-weekly-events.json', () => {
  const names = [
    'weekly-market-events.schema.json',
    'weekly-market-events.template.json',
    'weekly-market-events.draft.json',
    'weekly-market-events.json',
    'weekly-market-events-history.jsonl',
  ]
  for (const name of names) assert.doesNotMatch(name, /^weekly-scorecard-.*-weekly-events\.json$/)
})
