import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

import {
  sha256File,
  validatePublicIssuance,
} from './lib/biaotai-public-issuance.mjs'

const gate = path.join(import.meta.dirname, 'check-biaotai-public-issuance.mjs')

function writeJson(file, value) {
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`)
}

function sourceDescriptor(episodeDir, rel) {
  return { path: rel, sha256: sha256File(path.join(episodeDir, rel)) }
}

function makeTdcc(peerSet) {
  return {
    schema_version: 'tdcc-large-holder-evidence-v1',
    episode: 'EP50',
    stocks: peerSet.map((stockId) => ({
      stock_id: stockId,
      observations: [
        { date: '2026-08-21', computed_large_holder_pct: 50 },
        { date: '2026-08-28', computed_large_holder_pct: 51 },
      ],
    })),
  }
}

function ambush(stockId = '3037') {
  return {
    call_id: `EP50-${stockId}`,
    stock_id: stockId,
    name: '欣興',
    scored: true,
    is_recommendation: true,
    selection_lane: 'thesis_led_editorial',
    model_eligibility: {
      formal_model_eligible: false,
      contributes_to_formal_model_alpha: false,
      exclusion_reason: '本檔來自 thesis-led 編輯裁決，不是正式 scanner policy 的 prospective output。',
    },
    public_role: 'conditional_ambush',
    public_status: '可埋伏但要等催化驗證',
    card_signal: '大戶 50.00%→51.00%',
    display_quadrant: 1,
    evidence: {
      weekly_return_pct: 2.3,
      week_high_return_pct: 13.4,
      tdcc_start_pct: 50,
      tdcc_end_pct: 51,
      card_signal_number_fields: ['tdcc_start_pct', 'tdcc_end_pct'],
    },
    why_now: 'ABF 同時承接 GPU、ASIC 與高速交換器載板需求。',
    why_this: '同業裡價格尚未完全反映、法人籌碼仍有承接。',
    catalyst: { date: '2026-09-03', event: 'Broadcom 財測' },
    invalidation: 'ABF 等權組合在 2026-09-04 收盤未勝過伺服器組裝與加權指數。',
    counter_evidence: ['本週盤中曾漲逾一成，收盤回落不能直接當成完全沒發動。'],
  }
}

function comparison(stockId, name) {
  return {
    stock_id: stockId,
    name,
    scored: false,
    is_recommendation: false,
    role: 'same_thesis_comparison',
    public_role: 'same_thesis_comparison',
    public_status: '已發動，只作強弱比較',
    card_signal: '本週 +9.2%',
    display_quadrant: 2,
    evidence: {
      weekly_return_pct: 9.2,
      week_high_return_pct: 12.8,
      tdcc_start_pct: 50,
      tdcc_end_pct: 51,
      card_signal_number_fields: ['weekly_return_pct'],
    },
  }
}

function makeFixture(t, { zeroAmbush = false } = {}) {
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'biaotai-public-issuance-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  const episodeDir = path.join(podcastDir, 'ep50')
  const cardDir = path.join(episodeDir, '下週族群風向')
  fs.mkdirSync(cardDir, { recursive: true })
  const peerSet = zeroAmbush ? ['8046', '3189'] : ['3037', '8046', '3189']
  fs.writeFileSync(path.join(episodeDir, 'editorial-thesis.md'), '# ABF thesis\n')
  writeJson(path.join(episodeDir, 'biaotai-scan.json'), { episode: 'EP50', scan: [] })
  writeJson(path.join(episodeDir, 'tdcc-large-holder-evidence.json'), makeTdcc(peerSet))
  const roles = {
    ambush_candidates: zeroAmbush ? [] : [ambush()],
    comparisons: [comparison('8046', '南電'), comparison('3189', '景碩')],
  }
  const cardProjection = [
    ...roles.ambush_candidates.map((row) => ({ kind: 'ambush', id: row.call_id })),
    ...roles.comparisons.map((row) => ({ kind: 'comparison', id: row.stock_id })),
  ]
  const issuance = {
    episode: 'EP50',
    status: 'finalized',
    issued_at: '2026-08-29',
    evidence_as_of: '2026-08-28',
    window: {
      evidence_start: '2026-08-21',
      evidence_end: '2026-08-28',
      entry_date: '2026-08-28',
      evaluation_start: '2026-08-31',
      evaluation_end: '2026-09-04',
      timezone: 'Asia/Taipei',
    },
    policy: {
      id: 'thesis-led-public-issuance',
      version: 'v1',
      frozen_at: '2026-08-29',
      peer_set: peerSet,
      lane: 'thesis_led_editorial',
      formal_scanner_role: 'evidence_only',
      formal_scanner_alpha_included: false,
    },
    source_hashes: {
      research: sourceDescriptor(episodeDir, 'editorial-thesis.md'),
      scan: sourceDescriptor(episodeDir, 'biaotai-scan.json'),
      tdcc: sourceDescriptor(episodeDir, 'tdcc-large-holder-evidence.json'),
    },
    thesis: {
      id: 'ep50-abf',
      sector: 'ABF 載板',
      claim: '下週先看 ABF 能否跑贏伺服器組裝與加權指數。',
    },
    roles,
    card_projection: cardProjection,
  }
  const finalization = {
    episode: 'EP50',
    issuance_sha256: null,
    source_hashes: issuance.source_hashes,
    exact_call_ids: roles.ambush_candidates.map((row) => row.call_id),
    exact_comparison_stock_ids: roles.comparisons.map((row) => row.stock_id),
    exact_projection_order: cardProjection,
  }
  const cardData = {
    episode: 'EP50',
    public_issuance_projection: cardProjection,
  }

  function seal() {
    issuance.source_hashes = {
      research: sourceDescriptor(episodeDir, 'editorial-thesis.md'),
      scan: sourceDescriptor(episodeDir, 'biaotai-scan.json'),
      tdcc: sourceDescriptor(episodeDir, 'tdcc-large-holder-evidence.json'),
    }
    finalization.source_hashes = structuredClone(issuance.source_hashes)
    writeJson(path.join(episodeDir, 'public-issuance.json'), issuance)
    finalization.issuance_sha256 = sha256File(path.join(episodeDir, 'public-issuance.json'))
    finalization.exact_call_ids = issuance.roles.ambush_candidates.map((row) => row.call_id)
    finalization.exact_comparison_stock_ids = issuance.roles.comparisons.map((row) => row.stock_id)
    finalization.exact_projection_order = structuredClone(issuance.card_projection)
    writeJson(path.join(episodeDir, 'public-issuance-finalization.json'), finalization)
    cardData.public_issuance_projection = structuredClone(issuance.card_projection)
    cardData.public_issuance_sha256 = finalization.issuance_sha256
    writeJson(path.join(cardDir, 'card-data.json'), cardData)
  }
  seal()
  return { podcastDir, episodeDir, issuance, finalization, cardData, seal }
}

function validate(fixture, cardData = fixture.cardData) {
  return validatePublicIssuance({
    episodeDir: fixture.episodeDir,
    issuance: fixture.issuance,
    finalization: fixture.finalization,
    cardData,
  })
}

test('完整 issuance -> finalization -> card-data chain PASS，CLI 也可執行', (t) => {
  const fixture = makeFixture(t)
  const result = validate(fixture)
  assert.equal(result.ok, true, result.errors.join('\n'))
  assert.deepEqual(result.summary, {
    episode: 'EP50',
    ambush_count: 1,
    comparison_count: 2,
    projection_count: 3,
    policy_peer_count: 3,
    evaluation_start: '2026-08-31',
    evaluation_end: '2026-09-04',
    issuance_sha256: fixture.finalization.issuance_sha256,
  })

  const cli = spawnSync(process.execPath, [gate, 'ep50', '--podcast-dir', fixture.podcastDir], {
    encoding: 'utf8',
    timeout: 30_000,
  })
  assert.equal(cli.status, 0, `${cli.stdout}${cli.stderr}`)
  assert.match(cli.stdout, /PASS: EP50 public issuance 已 exact bind/)
})

test('renderer/card-data 刪除、增加、換序都 BLOCK，不得二次選股', async (t) => {
  await t.test('deletion', () => {
    const fixture = makeFixture(t)
    const cardData = structuredClone(fixture.cardData)
    cardData.public_issuance_projection.pop()
    const result = validate(fixture, cardData)
    assert.equal(result.ok, false)
    assert.match(result.errors.join('\n'), /renderer\/card-data projection 有增刪或換序/)
  })
  await t.test('addition', () => {
    const fixture = makeFixture(t)
    const cardData = structuredClone(fixture.cardData)
    cardData.public_issuance_projection.push({ kind: 'comparison', id: '9999' })
    const result = validate(fixture, cardData)
    assert.equal(result.ok, false)
    assert.match(result.errors.join('\n'), /renderer\/card-data projection 有增刪或換序/)
  })
  await t.test('reorder', () => {
    const fixture = makeFixture(t)
    const cardData = structuredClone(fixture.cardData)
    cardData.public_issuance_projection.reverse()
    const result = validate(fixture, cardData)
    assert.equal(result.ok, false)
    assert.match(result.errors.join('\n'), /renderer\/card-data projection 有增刪或換序/)
  })
})

test('TDCC 缺 policy.peer_set 任一同層 peer 即 BLOCK，即使來源 hash 已重封', (t) => {
  const fixture = makeFixture(t)
  const tdccPath = path.join(fixture.episodeDir, 'tdcc-large-holder-evidence.json')
  const tdcc = JSON.parse(fs.readFileSync(tdccPath, 'utf8'))
  tdcc.stocks = tdcc.stocks.filter((row) => row.stock_id !== '3189')
  writeJson(tdccPath, tdcc)
  fixture.seal()
  const result = validate(fixture)
  assert.equal(result.ok, false)
  assert.match(result.errors.join('\n'), /TDCC peer coverage 缺檔[^\n]*3189/)
})

test('公開角色 TDCC 起訖值與官方 evidence 任一不一致即 BLOCK', (t) => {
  const fixture = makeFixture(t)
  fixture.issuance.roles.ambush_candidates[0].evidence.tdcc_end_pct = 51.01
  fixture.seal()
  const result = validate(fixture)
  assert.equal(result.ok, false)
  assert.match(result.errors.join('\n'), /TDCC 公開值漂移：3037\.evidence\.tdcc_end_pct=51\.01/)
})

test('card_signal 百分比改值、換序或未宣告都必須 BLOCK', async (t) => {
  const cases = [
    {
      name: '改值',
      signal: '大戶 49.99%→51.00%',
      error: /card_signal 第 1 個百分比=49\.99%.*tdcc_start_pct=50/,
    },
    {
      name: '換序',
      signal: '大戶 51.00%→50.00%',
      error: /card_signal 第 1 個百分比=51\.00%.*tdcc_start_pct=50/,
    },
    {
      name: '多一個未宣告百分比',
      signal: '大戶 50.00%→51.00% · 額外 1.0%',
      error: /card_signal 百分比數量=3.*card_signal_number_fields 宣告=2/,
    },
  ]
  for (const item of cases) {
    await t.test(item.name, () => {
      const fixture = makeFixture(t)
      fixture.issuance.roles.ambush_candidates[0].card_signal = item.signal
      fixture.seal()
      const result = validate(fixture)
      assert.equal(result.ok, false)
      assert.match(result.errors.join('\n'), item.error)
    })
  }
})

test('0 檔 ambush 是合法 no-padding 狀態，comparison 仍完整投影', (t) => {
  const fixture = makeFixture(t, { zeroAmbush: true })
  const result = validate(fixture)
  assert.equal(result.ok, true, result.errors.join('\n'))
  assert.equal(result.summary.ambush_count, 0)
  assert.equal(result.summary.comparison_count, 2)
  assert.deepEqual(fixture.finalization.exact_call_ids, [])
})

test('comparison 設為 recommendation=true 必須 BLOCK', (t) => {
  const fixture = makeFixture(t)
  fixture.issuance.roles.comparisons[0].is_recommendation = true
  fixture.seal()
  const result = validate(fixture)
  assert.equal(result.ok, false)
  assert.match(result.errors.join('\n'), /is_recommendation 必須明寫 false/)
})

test('editorial lane 與 formal-model exclusion 任一錯值都 BLOCK', async (t) => {
  const cases = [
    {
      name: 'policy lane',
      mutate: (fixture) => { fixture.issuance.policy.lane = 'formal_scanner' },
      error: /policy\.lane 必須明寫 thesis_led_editorial/,
    },
    {
      name: 'scanner role',
      mutate: (fixture) => { fixture.issuance.policy.formal_scanner_role = 'selector' },
      error: /formal_scanner_role 必須明寫 evidence_only/,
    },
    {
      name: 'scanner alpha inclusion',
      mutate: (fixture) => { fixture.issuance.policy.formal_scanner_alpha_included = true },
      error: /formal_scanner_alpha_included 必須明寫 false/,
    },
    {
      name: 'call selection lane',
      mutate: (fixture) => { fixture.issuance.roles.ambush_candidates[0].selection_lane = 'formal_scanner' },
      error: /selection_lane 必須明寫 thesis_led_editorial/,
    },
    {
      name: 'formal model eligible',
      mutate: (fixture) => { fixture.issuance.roles.ambush_candidates[0].model_eligibility.formal_model_eligible = true },
      error: /formal_model_eligible 必須明寫 false/,
    },
    {
      name: 'formal model alpha',
      mutate: (fixture) => { fixture.issuance.roles.ambush_candidates[0].model_eligibility.contributes_to_formal_model_alpha = true },
      error: /contributes_to_formal_model_alpha 必須明寫 false/,
    },
    {
      name: 'exclusion reason',
      mutate: (fixture) => { fixture.issuance.roles.ambush_candidates[0].model_eligibility.exclusion_reason = '' },
      error: /exclusion_reason 不得為空/,
    },
  ]
  for (const item of cases) {
    await t.test(item.name, () => {
      const fixture = makeFixture(t)
      item.mutate(fixture)
      fixture.seal()
      const result = validate(fixture)
      assert.equal(result.ok, false)
      assert.match(result.errors.join('\n'), item.error)
    })
  }
})

test('正式 call 與 comparison 的公開角色及盤中/週報酬 evidence 必須完整', async (t) => {
  const cases = [
    {
      name: 'formal public role',
      mutate: (fixture) => { fixture.issuance.roles.ambush_candidates[0].public_role = '' },
      error: /ambush_candidates\[0\]\.public_role 不得為空/,
    },
    {
      name: 'formal weekly return',
      mutate: (fixture) => { fixture.issuance.roles.ambush_candidates[0].evidence.weekly_return_pct = '2.3' },
      error: /evidence\.weekly_return_pct 必須是 finite number/,
    },
    {
      name: 'comparison status',
      mutate: (fixture) => { fixture.issuance.roles.comparisons[0].public_status = '' },
      error: /comparisons\[0\]\.public_status 不得為空/,
    },
    {
      name: 'comparison week high',
      mutate: (fixture) => { fixture.issuance.roles.comparisons[0].evidence.week_high_return_pct = null },
      error: /evidence\.week_high_return_pct 必須是 finite number/,
    },
    {
      name: 'comparison quadrant',
      mutate: (fixture) => { fixture.issuance.roles.comparisons[0].display_quadrant = 5 },
      error: /display_quadrant 必須是 1–4/,
    },
  ]
  for (const item of cases) {
    await t.test(item.name, () => {
      const fixture = makeFixture(t)
      item.mutate(fixture)
      fixture.seal()
      const result = validate(fixture)
      assert.equal(result.ok, false)
      assert.match(result.errors.join('\n'), item.error)
    })
  }
})

test('source hash drift 必須 BLOCK，不能拿舊研究 hash 渲染新卡', (t) => {
  const fixture = makeFixture(t)
  fs.appendFileSync(path.join(fixture.episodeDir, 'editorial-thesis.md'), 'mutated after finalization\n')
  const result = validate(fixture)
  assert.equal(result.ok, false)
  assert.match(result.errors.join('\n'), /source_hashes\.research hash drift/)
})

test('finalization exact role/order binding 有差異即 BLOCK', (t) => {
  const fixture = makeFixture(t)
  fixture.finalization.exact_comparison_stock_ids.reverse()
  fixture.finalization.exact_projection_order.reverse()
  const result = validate(fixture)
  assert.equal(result.ok, false)
  const all = result.errors.join('\n')
  assert.match(all, /exact_comparison_stock_ids 未 exact bind/)
  assert.match(all, /exact_projection_order 未 exact bind/)
})

test('正式 call 缺洞察欄、policy 到 evaluation day 才凍結都 BLOCK', (t) => {
  const fixture = makeFixture(t)
  fixture.issuance.roles.ambush_candidates[0].counter_evidence = []
  fixture.issuance.policy.frozen_at = '2026-08-31'
  fixture.issuance.issued_at = '2026-08-31'
  fixture.seal()
  const result = validate(fixture)
  assert.equal(result.ok, false)
  const all = result.errors.join('\n')
  assert.match(all, /counter_evidence 是正式 call 必填/)
  assert.match(all, /policy\.frozen_at=.*必須早於 evaluation_start/)
  assert.match(all, /issued_at=.*必須早於 evaluation_start/)
})

test('測試 fixture hash helper 本身使用 raw bytes，不是物件重排 hash', (t) => {
  const fixture = makeFixture(t)
  const bytes = fs.readFileSync(path.join(fixture.episodeDir, 'public-issuance.json'))
  const expected = createHash('sha256').update(bytes).digest('hex')
  assert.equal(fixture.finalization.issuance_sha256, expected)
})
