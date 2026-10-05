import assert from 'node:assert/strict'
import { invalidationPayloadSha256 } from './lib/threshold-grammar.mjs'
import { sha256File } from './lib/biaotai-public-issuance.mjs'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const toolsDir = path.dirname(fileURLToPath(import.meta.url))
const DECAY_QUALIFIER = 'buy_flow_decay_below_50pct'

function makeFixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'forecast-qualifier-'))
  const podcastDir = path.join(root, 'podcast')
  fs.symlinkSync(path.resolve(toolsDir, '..', '..', 'node_modules'), path.join(root, 'node_modules'), 'dir')
  fs.mkdirSync(path.join(podcastDir, 'tools'), { recursive: true })
  fs.mkdirSync(path.join(podcastDir, 'ep99/下週族群風向'), { recursive: true })
  // These tests isolate forecast-contract validation; the EP54+ selection
  // producer has its own suite. Do not bypass the production freeze code.
  fs.writeFileSync(path.join(podcastDir, 'tools/selection-validation.mjs'),
    'export function freezeSelectionValidation() { return { status: "FROZEN" } }\n')
  fs.writeFileSync(path.join(podcastDir, 'ep99/card-qa.config.json'), `${JSON.stringify({
    schema_version: 2,
    scopes: { friday_carousel: { font_integrity: {
      declarations: '68e66afdecfc8b2168773767036c3cccec67ffb2ada09544def3e5d48984ea7f',
      localFonts: '4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945',
      platformFonts: '0000000000000000000000000000000000000000000000000000000000000000',
      remoteResources: '4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945',
      systemFontFiles: [],
    } } },
  })}\n`)
  // 門檻／原子文法的唯一定義，check-forecast-contracts 匯入它——少了它整支跑不起來
  fs.mkdirSync(path.join(podcastDir, 'tools/lib'), { recursive: true })
  for (const libFile of [
    'threshold-grammar.mjs',
    'strict-number.mjs',
    'evaluation-plan.mjs',
    'q4-return-band.mjs',
    'biaotai-public-issuance.mjs',
    'hybrid-quadrant-selection.mjs',
    'q1-rule-trial.mjs',
    'research-mainline-strategy.mjs',
    'research-mainline-lineage.mjs',
    'market-closure.mjs',
    'forecast-role-stock-codes.mjs',
    'forecast-role-rendered-text.mjs',
    'card-font-integrity.mjs',
    'research-mainline-settlement-profile.mjs',
  ]) {
    fs.copyFileSync(path.join(toolsDir, 'lib', libFile), path.join(podcastDir, 'tools/lib', libFile))
  }
  for (const script of ['freeze-published-calls.mjs', 'check-forecast-contracts.mjs']) {
    fs.copyFileSync(path.join(toolsDir, script), path.join(podcastDir, 'tools', script))
  }
  return { root, podcastDir }
}

function run(podcastDir, script, args) {
  return spawnSync(process.execPath, [path.join(podcastDir, 'tools', script), ...args], {
    cwd: podcastDir,
    encoding: 'utf8',
  })
}

function mirrorFrozenCalls(podcastDir) {
  const episodeDir = path.join(podcastDir, 'ep99')
  const published = JSON.parse(fs.readFileSync(path.join(episodeDir, 'published-calls.json'), 'utf8'))
  fs.writeFileSync(path.join(episodeDir, 'frozen-calls.json'), `${JSON.stringify({
    episode: 'EP99',
    calls: published.calls.filter((call) => call.scored !== false).map((call) => ({ call_id: call.call_id })),
  })}\n`)
}

test('freeze preserves decay status and checker blocks a pure q1 profile', (t) => {
  const fixture = makeFixture()
  t.after(() => fs.rmSync(fixture.root, { recursive: true, force: true }))

  const html = `<!doctype html>
<html data-issued-at="2026-08-14"><body>
<section data-role="quadrants">
  <p>觀察週 <span data-date="2026-08-17"></span>–<span data-date="2026-08-21"></span></p>
  <article class="quad" data-quadrant="1">
    <h3>偷偷埋伏 · 最值錢</h3>
    <div class="q-stock" data-stock-code="2610" data-source-status="續訊號・衰退"><div class="q-head"><span><span class="q-name">華航</span> <span class="q-code">2610</span><span class="q-tag">衰退</span></span><span class="q-price up">+0.4%</span></div><div class="q-sig">外資 +35,915 張、投信 +6,151 張</div></div>
  </article>
</section>
</body></html>`
  fs.writeFileSync(path.join(fixture.podcastDir, 'ep99/下週族群風向/EP99-下週族群風向.html'), html)

  const frozen = run(fixture.podcastDir, 'freeze-published-calls.mjs', ['ep99'])
  assert.equal(frozen.status, 0, frozen.stderr || frozen.stdout)
  const publishedPath = path.join(fixture.podcastDir, 'ep99/published-calls.json')
  const published = JSON.parse(fs.readFileSync(publishedPath, 'utf8'))
  mirrorFrozenCalls(fixture.podcastDir)
  assert.equal(published.calls[0].source_status, '續訊號・衰退')
  assert.deepEqual(published.calls[0].issuance_qualifiers, [DECAY_QUALIFIER])

  const pureQ1 = {
    schema_version: 'forecast-contracts-v2',
    episode: 'EP99',
    issued_at: '2026-08-14',
    parent_population: 'published-calls.json',
    window: { start: '2026-08-17', end: '2026-08-21' },
    benchmark: 'individual_total_return_minus_TAIEX_total_return_index_pp',
    // 四步是 runner 實際執行的計畫（lib/evaluation-plan.mjs）；發卡端現在也驗這一串，
    // 舊 fixture 的三步版會被正確擋下。
    evaluation_order: ['data_pending', 'invalidation', 'threshold', 'large_hit_upgrade'],
    profile_snapshots: {
      'quadrants-v2.q1-latent@1': {
        direction: 'outperform',
        threshold: { hit: 'excess > +2', partial: '-2 <= excess <= +2', miss: 'excess < -2' },
      },
    },
    contracts: [
      { call_id: 'EP99-2610', contract_profile: 'quadrants-v2.q1-latent@1' },
    ],
  }
  const contractPath = path.join(fixture.podcastDir, 'ep99/forecast-contracts.json')
  fs.writeFileSync(contractPath, `${JSON.stringify(pureQ1, null, 2)}\n`)

  const blocked = run(fixture.podcastDir, 'check-forecast-contracts.mjs', ['ep99'])
  assert.notEqual(blocked.status, 0)
  assert.match(blocked.stderr, /EP99-2610: 衰退 call 的逐檔 contract 缺 typed issuance qualifier/)
  assert.match(blocked.stderr, /EP99-2610: 衰退 call 不得沿用純 quadrants-v2\.q1-latent@1/)

  const dedicatedProfile = 'quadrants-v2.q1-latent-decay@1'
  pureQ1.profile_snapshots[dedicatedProfile] = {
    direction: 'outperform',
    issuance_qualifiers: [DECAY_QUALIFIER],
    threshold: { hit: 'excess > +2', partial: '-2 <= excess <= +2', miss: 'excess < -2' },
  }
  pureQ1.contracts[0] = {
    call_id: 'EP99-2610',
    contract_profile: dedicatedProfile,
    issuance_qualifiers: [DECAY_QUALIFIER],
  }
  fs.writeFileSync(contractPath, `${JSON.stringify(pureQ1, null, 2)}\n`)

  const accepted = run(fixture.podcastDir, 'check-forecast-contracts.mjs', ['ep99'])
  assert.equal(accepted.status, 0, accepted.stderr || accepted.stdout)
})

test('scan 已是 decay 但卡面漏掉 status 時 freeze fail-closed', (t) => {
  const fixture = makeFixture()
  t.after(() => fs.rmSync(fixture.root, { recursive: true, force: true }))

  const html = `<!doctype html>
<html data-issued-at="2026-08-14"><body>
<section data-role="quadrants">
  <p>觀察週 <span data-date="2026-08-17"></span>–<span data-date="2026-08-21"></span></p>
  <article class="quad" data-quadrant="1">
    <h3>偷偷埋伏 · 最值錢</h3>
    <div class="q-stock" data-stock-code="2610"><div class="q-head"><span><span class="q-name">華航</span> <span class="q-code">2610</span></span><span class="q-price up">+0.4%</span></div><div class="q-sig">外資 +35,915 張、投信 +6,151 張</div></div>
  </article>
</section>
</body></html>`
  fs.writeFileSync(path.join(fixture.podcastDir, 'ep99/下週族群風向/EP99-下週族群風向.html'), html)
  fs.writeFileSync(path.join(fixture.podcastDir, 'ep99/biaotai-scan.json'), `${JSON.stringify({
    evidence: [{ stock_id: '2610', status: { label: '續訊號・衰退' }, metrics: {} }],
  })}\n`)

  const frozen = run(fixture.podcastDir, 'freeze-published-calls.mjs', ['ep99'])
  assert.notEqual(frozen.status, 0)
  assert.match(frozen.stderr, /scan status=「續訊號・衰退」，但卡面沒有可對齊的 typed status/)
})

test('checker 仍用 scan decay 做第二防線，不信同時漏欄的 snapshots', (t) => {
  const fixture = makeFixture()
  t.after(() => fs.rmSync(fixture.root, { recursive: true, force: true }))

  const published = {
    episode: 'EP99',
    window: { start: '2026-08-17', end: '2026-08-21' },
    calls: [{ call_id: 'EP99-2610', code: '2610', name: '華航', scored: true }],
  }
  fs.writeFileSync(path.join(fixture.podcastDir, 'ep99/published-calls.json'), `${JSON.stringify(published)}\n`)
  fs.writeFileSync(path.join(fixture.podcastDir, 'ep99/biaotai-scan.json'), `${JSON.stringify({
    evidence: [{ stock_id: '2610', status: { label: '續訊號・衰退' } }],
  })}\n`)
  const contract = {
    schema_version: 'forecast-contracts-v2',
    episode: 'EP99',
    window: published.window,
    benchmark: 'x',
    evaluation_order: ['data_pending', 'threshold'],
    profile_snapshots: {
      'quadrants-v2.q1-latent@1': {
        direction: 'outperform',
        threshold: { hit: 'excess > +2', partial: '-2 <= excess <= +2', miss: 'excess < -2' },
      },
    },
    contracts: [{ call_id: 'EP99-2610', contract_profile: 'quadrants-v2.q1-latent@1' }],
  }
  fs.writeFileSync(path.join(fixture.podcastDir, 'ep99/forecast-contracts.json'), `${JSON.stringify(contract)}\n`)

  const checked = run(fixture.podcastDir, 'check-forecast-contracts.mjs', ['ep99'])
  assert.notEqual(checked.status, 0)
  assert.match(checked.stderr, /scan status=「續訊號・衰退」，但 issuance snapshot 沒有 typed continuation_decay/)
  assert.match(checked.stderr, /衰退 call 的逐檔 contract 缺 typed issuance qualifier/)
})

// ── 2026-08-21：發卡端也要驗門檻文法與原子 schema ────────────────────────
// 舊版這支**完全不驗門檻字串長什麼樣**，開獎 runner 的 regex 是唯一文法，
// 於是寫錯一個字元要等到下一集開獎才會知道，而且知道的方式是開獎跑不動。
// `tools/frozen-calls.template.json` 一度還在教 `-3..+3`、`>=+3` 這種 runner 永遠拒收的方言。
function issuanceFixture(t, { threshold, invalidation } = {}) {
  const fixture = makeFixture()
  t.after(() => fs.rmSync(fixture.root, { recursive: true, force: true }))

  const html = `<!doctype html>
<html data-issued-at="2026-08-14"><body>
<section data-role="quadrants">
  <p>觀察週 <span data-date="2026-08-17"></span>–<span data-date="2026-08-21"></span></p>
  <article class="quad" data-quadrant="1">
    <h3>偷偷埋伏 · 最值錢</h3>
    <div class="q-stock" data-stock-code="2347"><div class="q-head"><span><span class="q-name">聯強</span> <span class="q-code">2347</span></span><span class="q-price up">+0.4%</span></div><div class="q-sig">外資 +1,000 張</div></div>
  </article>
</section>
</body></html>`
  fs.writeFileSync(path.join(fixture.podcastDir, 'ep99/下週族群風向/EP99-下週族群風向.html'), html)
  const frozen = run(fixture.podcastDir, 'freeze-published-calls.mjs', ['ep99'])
  assert.equal(frozen.status, 0, frozen.stderr || frozen.stdout)
  mirrorFrozenCalls(fixture.podcastDir)

  const contract = {
    schema_version: 'forecast-contracts-v2',
    episode: 'EP99',
    issued_at: '2026-08-14',
    parent_population: 'published-calls.json',
    window: { start: '2026-08-17', end: '2026-08-21' },
    benchmark: 'individual_total_return_minus_TAIEX_total_return_index_pp',
    evaluation_order: ['data_pending', 'invalidation', 'threshold', 'large_hit_upgrade'],
    profile_snapshots: {
      'quadrants-v2.q1-latent@1': {
        direction: 'outperform',
        threshold: threshold ?? { hit: 'excess > +2', partial: '-2 <= excess <= +2', miss: 'excess < -2' },
      },
    },
    contracts: [
      { call_id: 'EP99-2347', contract_profile: 'quadrants-v2.q1-latent@1', ...(invalidation ? { overrides: { invalidation } } : {}) },
    ],
  }
  fs.writeFileSync(path.join(fixture.podcastDir, 'ep99/forecast-contracts.json'), `${JSON.stringify(contract, null, 2)}\n`)
  return fixture
}

function attachPublicIssuance(fixture) {
  const episodeDir = path.join(fixture.podcastDir, 'ep99')
  const cardDir = path.join(episodeDir, '下週族群風向')
  fs.writeFileSync(path.join(episodeDir, 'editorial-thesis.md'), '# fixture thesis\n')
  fs.writeFileSync(path.join(episodeDir, 'biaotai-scan.json'), `${JSON.stringify({ evidence: [] })}\n`)
  fs.writeFileSync(path.join(episodeDir, 'tdcc-large-holder-evidence.json'), `${JSON.stringify({
    episode: 'EP99',
    stocks: [{
      stock_id: '2347',
      observations: [
        { date: '2026-08-07', computed_large_holder_pct: 50 },
        { date: '2026-08-14', computed_large_holder_pct: 51 },
      ],
    }],
  }, null, 2)}\n`)
  const source = (rel) => ({ path: rel, sha256: sha256File(path.join(episodeDir, rel)) })
  const projection = [{ kind: 'comparison', id: '2347' }]
  const issuance = {
    episode: 'EP99',
    status: 'finalized',
    issued_at: '2026-08-14',
    evidence_as_of: '2026-08-14',
    window: {
      evidence_start: '2026-08-07',
      evidence_end: '2026-08-14',
      entry_date: '2026-08-14',
      evaluation_start: '2026-08-17',
      evaluation_end: '2026-08-21',
      timezone: 'Asia/Taipei',
    },
    policy: {
      id: 'thesis-led-public-issuance',
      version: 'v1',
      frozen_at: '2026-08-14',
      peer_set: ['2347'],
      lane: 'thesis_led_editorial',
      formal_scanner_role: 'evidence_only',
      formal_scanner_alpha_included: false,
    },
    source_hashes: {
      research: source('editorial-thesis.md'),
      scan: source('biaotai-scan.json'),
      tdcc: source('tdcc-large-holder-evidence.json'),
    },
    thesis: { id: 'ep99-fixture', sector: 'fixture', claim: '驗證 optional integration' },
    roles: {
      ambush_candidates: [],
      comparisons: [{
        stock_id: '2347',
        name: '聯強',
        scored: false,
        is_recommendation: false,
        public_role: 'formal_scanner_comparison',
        public_status: '只作比較',
        card_signal: '不計分、不推薦',
        display_quadrant: 2,
        evidence: {
          weekly_return_pct: 0.4,
          week_high_return_pct: 2.1,
          tdcc_start_pct: 50,
          tdcc_end_pct: 51,
          card_signal_number_fields: [],
        },
      }],
    },
    card_projection: projection,
  }
  const issuancePath = path.join(episodeDir, 'public-issuance.json')
  fs.writeFileSync(issuancePath, `${JSON.stringify(issuance, null, 2)}\n`)
  const finalization = {
    episode: 'EP99',
    issuance_sha256: sha256File(issuancePath),
    source_hashes: issuance.source_hashes,
    exact_call_ids: [],
    exact_comparison_stock_ids: ['2347'],
    exact_projection_order: projection,
  }
  fs.writeFileSync(
    path.join(episodeDir, 'public-issuance-finalization.json'),
    `${JSON.stringify(finalization, null, 2)}\n`,
  )
  const contractPath = path.join(episodeDir, 'forecast-contracts.json')
  const contract = JSON.parse(fs.readFileSync(contractPath, 'utf8'))
  contract.selection_policy = {
    lane: 'thesis_led_editorial',
    public_issuance: {
      path: 'ep99/public-issuance.json',
      sha256: sha256File(issuancePath),
    },
    public_issuance_finalization: {
      path: 'ep99/public-issuance-finalization.json',
      sha256: sha256File(path.join(episodeDir, 'public-issuance-finalization.json')),
    },
  }
  fs.writeFileSync(contractPath, `${JSON.stringify(contract, null, 2)}\n`)
  const cardDataPath = path.join(cardDir, 'card-data.json')
  fs.writeFileSync(cardDataPath, `${JSON.stringify({
    episode: 'EP99',
    public_issuance_sha256: finalization.issuance_sha256,
    public_issuance_projection: projection,
  }, null, 2)}\n`)
  return { cardDataPath }
}

test('發卡端 baseline：合法契約通過', (t) => {
  const fixture = issuanceFixture(t)
  const result = run(fixture.podcastDir, 'check-forecast-contracts.mjs', ['ep99'])
  assert.equal(result.status, 0, result.stderr || result.stdout)
})

test('formal 契約不因同集殘留成對 public-issuance 研究檔而改 lane', (t) => {
  const fixture = issuanceFixture(t)
  fs.writeFileSync(path.join(fixture.podcastDir, 'ep99/public-issuance.json'), '{"research_only":true}\n')
  fs.writeFileSync(path.join(fixture.podcastDir, 'ep99/public-issuance-finalization.json'), '{"research_only":true}\n')
  const result = run(fixture.podcastDir, 'check-forecast-contracts.mjs', ['ep99'])
  assert.equal(result.status, 0, result.stderr || result.stdout)
})

test('forecast gate：public issuance optional-if-present，card-data 必須 exact bind', (t) => {
  const fixture = issuanceFixture(t)
  const { cardDataPath } = attachPublicIssuance(fixture)

  const accepted = run(fixture.podcastDir, 'check-forecast-contracts.mjs', ['ep99'])
  assert.equal(accepted.status, 0, accepted.stderr || accepted.stdout)

  const cardData = JSON.parse(fs.readFileSync(cardDataPath, 'utf8'))
  cardData.public_issuance_projection = []
  fs.writeFileSync(cardDataPath, `${JSON.stringify(cardData, null, 2)}\n`)
  const blocked = run(fixture.podcastDir, 'check-forecast-contracts.mjs', ['ep99'])
  assert.notEqual(blocked.status, 0, blocked.stdout)
  assert.match(blocked.stderr, /public issuance: renderer\/card-data projection 有增刪或換序/)
})

test('forecast gate：契約 lane 與 issuance lane 不一致即 BLOCK', (t) => {
  const fixture = issuanceFixture(t)
  attachPublicIssuance(fixture)
  const contractPath = path.join(fixture.podcastDir, 'ep99/forecast-contracts.json')
  const contract = JSON.parse(fs.readFileSync(contractPath, 'utf8'))
  contract.selection_policy.lane = 'thesis_led_public_issuance'
  fs.writeFileSync(contractPath, `${JSON.stringify(contract, null, 2)}\n`)

  const blocked = run(fixture.podcastDir, 'check-forecast-contracts.mjs', ['ep99'])
  assert.notEqual(blocked.status, 0, blocked.stdout)
  assert.match(blocked.stderr, /selection_policy\.lane 必須 exact 等於 public issuance lane/)
})

test('forecast gate：契約綁到舊 issuance hash 即 BLOCK', (t) => {
  const fixture = issuanceFixture(t)
  attachPublicIssuance(fixture)
  const contractPath = path.join(fixture.podcastDir, 'ep99/forecast-contracts.json')
  const contract = JSON.parse(fs.readFileSync(contractPath, 'utf8'))
  contract.selection_policy.public_issuance.sha256 = '0'.repeat(64)
  fs.writeFileSync(contractPath, `${JSON.stringify(contract, null, 2)}\n`)

  const blocked = run(fixture.podcastDir, 'check-forecast-contracts.mjs', ['ep99'])
  assert.notEqual(blocked.status, 0, blocked.stdout)
  assert.match(blocked.stderr, /selection_policy\.public_issuance\.sha256 漂移/)
})

test('forecast gate：public issuance/finalization 只出現一份即 BLOCK', (t) => {
  const fixture = issuanceFixture(t)
  const cardDataPath = path.join(fixture.podcastDir, 'ep99/下週族群風向/card-data.json')
  fs.writeFileSync(cardDataPath, `${JSON.stringify({
    episode: 'EP99',
    public_issuance_projection: [],
  }, null, 2)}\n`)
  fs.writeFileSync(path.join(fixture.podcastDir, 'ep99/public-issuance.json'), '{}\n')
  const blocked = run(fixture.podcastDir, 'check-forecast-contracts.mjs', ['ep99'])
  assert.notEqual(blocked.status, 0, blocked.stdout)
  assert.match(blocked.stderr, /public-issuance\.json 與 public-issuance-finalization\.json 不得只存在其中一份/)
})

test('發卡端擋下 runner 解析不了的門檻字串', (t) => {
  const fixture = issuanceFixture(t, {
    threshold: {
      hit: 'excess > +2 且 法人 confirmation 成立',   // ep40 現役寫法
      partial: '-2 <= excess <= +2',
      miss: 'excess < -2',
    },
  })
  const result = run(fixture.podcastDir, 'check-forecast-contracts.mjs', ['ep99'])
  assert.notEqual(result.status, 0, result.stdout)
  assert.match(result.stderr, /開獎 runner 解析不了/)
})

test('發卡端擋下 -3..+3 這種 runner 拒收的方言', (t) => {
  const fixture = issuanceFixture(t, {
    threshold: { hit: '>=+3', partial: '-3..+3', miss: 'excess <= -3' },
  })
  const result = run(fixture.podcastDir, 'check-forecast-contracts.mjs', ['ep99'])
  assert.notEqual(result.status, 0, result.stdout)
  assert.match(result.stderr, /開獎 runner 解析不了/)
})

test('發卡端擋下缺 verdict_if_fired 的 invalidation', (t) => {
  const fixture = issuanceFixture(t, {
    invalidation: {
      connector: 'AND',
      authored_by: 'owner',
      atoms: [{ metric: 'close', reducer: 'any_window', op: '<', value: 90.065, direction: 'breakdown' }],
    },
  })
  const result = run(fixture.podcastDir, 'check-forecast-contracts.mjs', ['ep99'])
  assert.notEqual(result.status, 0, result.stdout)
  assert.match(result.stderr, /有 invalidation 原子卻沒寫 verdict_if_fired/)
  assert.match(result.stderr, /開獎後才補就是事後改尺/)
})

test('發卡端擋下缺 value 的 invalidation 原子', (t) => {
  const fixture = issuanceFixture(t, {
    invalidation: {
      connector: 'AND',
      authored_by: 'owner',
      verdict_if_fired: '失準',
      atoms: [{ metric: 'close', reducer: 'any_window', op: '<', direction: 'breakdown' }],
    },
  })
  const result = run(fixture.podcastDir, 'check-forecast-contracts.mjs', ['ep99'])
  assert.notEqual(result.status, 0, result.stdout)
  assert.match(result.stderr, /invalidation\.atoms\[0\] value=.*不是有限數/)
})

test('發卡端也驗 evaluation_order 內容，不是只驗有沒有這個欄位', (t) => {
  // Qwen R3 V5：第一版 exact-equality 只寫在開獎 runner 裡，發卡端只看 truthy，
  // 換序照樣 EXIT 0 PASS——「宣告與執行兩套」在 issuer 側還活著，回饋環又落回開獎時。
  const fixture = issuanceFixture(t)
  const contractPath = path.join(fixture.podcastDir, 'ep99/forecast-contracts.json')
  const contract = JSON.parse(fs.readFileSync(contractPath, 'utf8'))
  contract.evaluation_order = ['data_pending', 'threshold', 'invalidation', 'large_hit_upgrade']
  fs.writeFileSync(contractPath, `${JSON.stringify(contract, null, 2)}\n`)

  const result = run(fixture.podcastDir, 'check-forecast-contracts.mjs', ['ep99'])
  assert.notEqual(result.status, 0, result.stdout)
  assert.match(result.stderr, /evaluation_order .*與 runner 實際執行的計畫不一致/)
})

test('發卡端擋下 evaluation_order 少一步', (t) => {
  const fixture = issuanceFixture(t)
  const contractPath = path.join(fixture.podcastDir, 'ep99/forecast-contracts.json')
  const contract = JSON.parse(fs.readFileSync(contractPath, 'utf8'))
  contract.evaluation_order = ['data_pending', 'invalidation', 'large_hit_upgrade']
  fs.writeFileSync(contractPath, `${JSON.stringify(contract, null, 2)}\n`)

  const result = run(fixture.podcastDir, 'check-forecast-contracts.mjs', ['ep99'])
  assert.notEqual(result.status, 0, result.stdout)
  assert.match(result.stderr, /契約少了 threshold/)
})

// ── 2026-08-21：誰定的失效線？誰簽的？ ──────────────────────────────────
// EPISODE-PLAYBOOK.md:442 明寫 invalidation 的「誰產：Claude⋯裁決權在主持人側」，
// 但契約 schema 沒有任何一格記這件事，也沒有 gate 在驗。
// 結果：EP46 八條失效線全是 agent 寫的措辭，而主持人本人說「我每檔沒有寫一條線」——
// 一批他沒寫過的東西正在被當成他的公開承諾計分。
test('agent 起草的失效線沒有主持人簽核 → BLOCK', (t) => {
  const fixture = issuanceFixture(t, {
    invalidation: {
      connector: 'AND',
      authored_by: 'agent_draft',
      verdict_if_fired: '失準',
      atoms: [{ metric: 'close', reducer: 'any_window', op: '<', value: 90.065, direction: 'breakdown' }],
    },
  })
  const result = run(fixture.podcastDir, 'check-forecast-contracts.mjs', ['ep99'])
  assert.notEqual(result.status, 0, result.stdout)
  assert.match(result.stderr, /未經主持人簽核，不得當成公開承諾計分/)
})

test('沒寫 authored_by → BLOCK（契約要記得住這條線是誰定的）', (t) => {
  const fixture = issuanceFixture(t, {
    invalidation: {
      connector: 'AND',
      verdict_if_fired: '失準',
      atoms: [{ metric: 'close', reducer: 'any_window', op: '<', value: 90.065, direction: 'breakdown' }],
    },
  })
  const result = run(fixture.podcastDir, 'check-forecast-contracts.mjs', ['ep99'])
  assert.notEqual(result.status, 0, result.stdout)
  assert.match(result.stderr, /缺 authored_by/)
})

test('agent 起草 ＋ 完整簽核 → 通過', (t) => {
  const fixture = issuanceFixture(t, {
    invalidation: {
      connector: 'AND',
      authored_by: 'agent_draft',
      owner_signoff: {
        by: '主持人',
        at: '2026-08-21',
        reviewed_text: '觀察窗任一收盤跌破 90.065，埋伏論述失效',
        signed_payload_sha256: invalidationPayloadSha256({
          connector: 'AND',
          verdict_if_fired: '失準',
          atoms: [{ metric: 'close', reducer: 'any_window', op: '<', value: 90.065, direction: 'breakdown' }],
        }),
      },
      verdict_if_fired: '失準',
      atoms: [{ metric: 'close', reducer: 'any_window', op: '<', value: 90.065, direction: 'breakdown' }],
    },
  })
  const result = run(fixture.podcastDir, 'check-forecast-contracts.mjs', ['ep99'])
  assert.equal(result.status, 0, result.stderr || result.stdout)
})

test('簽核缺 reviewed_text → BLOCK（措辭改了要看得出來）', (t) => {
  const fixture = issuanceFixture(t, {
    invalidation: {
      connector: 'AND',
      authored_by: 'agent_draft',
      owner_signoff: { by: '主持人', at: '2026-08-21' },
      verdict_if_fired: '失準',
      atoms: [{ metric: 'close', reducer: 'any_window', op: '<', value: 90.065, direction: 'breakdown' }],
    },
  })
  const result = run(fixture.podcastDir, 'check-forecast-contracts.mjs', ['ep99'])
  assert.notEqual(result.status, 0, result.stdout)
  assert.match(result.stderr, /reviewed_text 缺/)
})

test('簽核後改 atom 的 value → BLOCK（簽核要綁住當下的內容）', (t) => {
  // Codex R4 §4.3 實測：reviewed_text 只驗非空，先簽舊文再改 atom 仍可 PASS。
  const atoms = [{ metric: 'close', reducer: 'any_window', op: '<', value: 90.065, direction: 'breakdown' }]
  const fixture = issuanceFixture(t, {
    invalidation: {
      connector: 'AND',
      authored_by: 'agent_draft',
      verdict_if_fired: '失準',
      owner_signoff: {
        by: '主持人', at: '2026-08-21', reviewed_text: '跌破 90.065 失效',
        signed_payload_sha256: invalidationPayloadSha256({ connector: 'AND', verdict_if_fired: '失準', atoms }),
      },
      atoms: [{ ...atoms[0], value: 1 }],   // 簽完之後被改
    },
  })
  const result = run(fixture.podcastDir, 'check-forecast-contracts.mjs', ['ep99'])
  assert.notEqual(result.status, 0, result.stdout)
  assert.match(result.stderr, /簽核之後有人改過 atom／verdict_if_fired/)
})

test('簽核日期是未來日 → BLOCK', (t) => {
  const atoms = [{ metric: 'close', reducer: 'any_window', op: '<', value: 90.065, direction: 'breakdown' }]
  const fixture = issuanceFixture(t, {
    invalidation: {
      connector: 'AND', authored_by: 'agent_draft', verdict_if_fired: '失準', atoms,
      owner_signoff: {
        by: '主持人', at: '2030-01-01', reviewed_text: 'x',
        signed_payload_sha256: invalidationPayloadSha256({ connector: 'AND', verdict_if_fired: '失準', atoms }),
      },
    },
  })
  const result = run(fixture.podcastDir, 'check-forecast-contracts.mjs', ['ep99'])
  assert.notEqual(result.status, 0, result.stdout)
  assert.match(result.stderr, /是未來日期/)
})
