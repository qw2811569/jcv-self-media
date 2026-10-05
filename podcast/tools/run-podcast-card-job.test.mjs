import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawn, spawnSync } from 'node:child_process'
import { inspectCardSets, runCardJob, runChild, cardSubject, cardSourceSnapshot, cardGatesFor, reconcileOrphanedCardRun, cardModelUsage, releaseProducerBusy, fridayFinalizationInputError, draftProjectionDigest, releaseCompleted } from './run-podcast-card-job.mjs'
import { buildManifest, loadEpisodeContract } from './lib/episode-contract.mjs'
import { classifyLaneResult, tickExitCode } from './lib/production-notify.mjs'
import { productionCost } from './report-podcast-production-cost.mjs'
import { freezeBoundMethods } from './lib/bound-method-snapshots.mjs'
import { currentCanonicalRefs, readCanonicalAudienceVersion } from './lib/audience-tone-contract.mjs'

function fixture(t, { slot = 'fri', episode = 56, nested = false } = {}) {
  const outer = fs.mkdtempSync(path.join(os.tmpdir(), 'card-worker-'))
  const root = nested ? path.join(outer, 'workspace/podcast') : outer
  fs.mkdirSync(root, { recursive: true })
  t.after(() => fs.rmSync(outer, { recursive: true, force: true }))
  fs.mkdirSync(path.join(root, 'tools'))
  fs.copyFileSync(path.join(import.meta.dirname, 'episode-types.json'), path.join(root, 'tools/episode-types.json'))
  const ep = `ep${episode}`
  const date = slot === 'fri' ? '2026-09-18' : '2026-09-16'
  fs.writeFileSync(path.join(root, 'episode-registry.json'), JSON.stringify({ schema_version: 1, active_episode: ep, episodes: {
    [ep]: { episode, air_date: date, weekday: slot, slot_type: slot, status: 'in_production', previous_published_episode: 'ep53', exception: null },
  } }))
  fs.mkdirSync(path.join(root, ep, 'cowork'), { recursive: true })
  // Tests run in /tmp, whose free space is intentionally unrelated to the
  // production volume. Inject a healthy snapshot; the dedicated low-space
  // case overrides it below.
  const options = {
    podcastDir: root,
    workspaceRoot: root,
    now: new Date(`${date}T16:00:00+08:00`),
    diskSpace: () => ({ ok: true, min_free_bytes: 5, checks: [{ path: root, free_bytes: 10 }] }),
  }
  const writeBrief = () => {
    fs.writeFileSync(path.join(root, ep, 'cowork/brief.research.json'), '{}')
    fs.mkdirSync(path.join(root, ep, 'cowork/staged'), { recursive: true })
    fs.writeFileSync(path.join(root, ep, 'cowork/staged/research-pack.md'), 'isolated research fixture')
  }
  // friday_carousel uses the episode contract's fixed paths; the dynamic
  // weekly roles keep manifest-declared paths, as in production.
  const cardPaths = role => {
    const fixed = buildManifest(loadEpisodeContract({ podcastDir: root, episodeArg: 'auto' })).artifacts[role]
    return fixed?.cover ? fixed : Object.fromEntries([1,2,3,4].map(n => [`card${n}`, `${role}/${n}.png`]))
  }
  const populate = (roles = ['friday_carousel', 'weekly_event_review', 'weekly_taiwan_watch']) => {
    const artifacts = Object.fromEntries(roles.map(role => {
      const images = cardPaths(role)
      for (const p of Object.values(images)) {
        fs.mkdirSync(path.dirname(path.join(root, ep, p)), { recursive: true })
        fs.writeFileSync(path.join(root, ep, p), 'fixture-not-real-image')
      }
      return [role, images]
    }))
    fs.writeFileSync(path.join(root, ep, 'deliverables.json'), JSON.stringify({ artifacts }))
  }
  const carouselImage = () => cardPaths('friday_carousel').cover
  return { root, ep, options, writeBrief, populate, cardPaths, carouselImage }
}
function writeFinalizedSelection(f) {
  const dir = path.join(f.root, f.ep)
  if (Number(f.ep.slice(2)) >= 58) fs.writeFileSync(path.join(dir, 'research-mainline-shadow-issuance.json'), '{"status":"FROZEN"}')
  const receipt = { gate: 'PASS' }
  fs.writeFileSync(path.join(dir, 'selection-preflight.json'), JSON.stringify(receipt))
  fs.writeFileSync(path.join(dir, 'selection-first-pass.json'), '{}')
  fs.writeFileSync(path.join(dir, 'biaotai-scan.json'), JSON.stringify({ selection_preflight: receipt }))
  const fileSha = name => crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, name))).digest('hex')
  fs.writeFileSync(path.join(dir, 'selection-finalization.json'), JSON.stringify({
    episode: f.ep,
    scan_sha256: fileSha('biaotai-scan.json'),
    receipt_sha256: fileSha('selection-preflight.json'),
    first_pass_sha256: fileSha('selection-first-pass.json'),
  }))
}
function writeMissedSettlement(f, { register = true } = {}) {
  const dir = path.join(f.root, f.ep)
  const issuance = path.join(dir, 'research-mainline-shadow-issuance.json')
  if (fs.existsSync(issuance)) fs.unlinkSync(issuance)
  const raw = `${JSON.stringify({
    contract_version: 'research-mainline-shadow-settlement-v1', strategy_id: 'research-mainline-shadow-v1',
    episode: f.ep, cohort_kind: 'WEEKLY', sequence: 4,
    settled_at: '2026-09-18T16:00:13.648Z', issuance_ref: null, price_evidence_ref: null,
    status: 'MISSED_ISSUANCE', window: null, results: [], reason: '截止後登記漏發，不追認空手', source_refs: [],
  }, null, 2)}\n`
  fs.writeFileSync(path.join(dir, 'research-mainline-shadow-settlement.json'), raw)
  const registerIndex = () => {
    const indexDir = path.join(f.root, 'data/strategy-evaluation')
    fs.mkdirSync(indexDir, { recursive: true })
    fs.writeFileSync(path.join(indexDir, 'research-mainline-shadow-index.json'), JSON.stringify({ entries: [{
      episode: f.ep, cohort_kind: 'WEEKLY', sequence: 4, selection_date: '2026-09-18',
      issuance_ref: null, settlement_ref: { path: `${f.ep}/research-mainline-shadow-settlement.json`,
        sha256: crypto.createHash('sha256').update(raw).digest('hex') },
    }] }))
  }
  if (register) registerIndex()
  return { raw, registerIndex }
}
function pass(f, file, args) {
  const jobDir = path.join(f.root, 'data/card-jobs', f.ep)
  const attempt = JSON.parse(fs.readFileSync(path.join(jobDir, 'latest.json'))).attempts
  const name = args.some(a => a.endsWith('launch-claude.sh')) ? 'claude' : args.some(a => a.endsWith('launch-codex.sh')) ? 'codex' : null
  if (name) fs.writeFileSync(path.join(jobDir, `${name}-review-${attempt}.md`), `fixture independent ${name}\nCARD_REVIEW_VERDICT: ACCEPT\nCARD_SUBJECT_SHA256: ${cardSubject(f.root, f.ep)}${Number(f.ep.slice(2)) >= 58 ? `\nCARD_SOURCE_SHA256: ${crypto.createHash('sha256').update(JSON.stringify(cardSourceSnapshot(f.root, f.ep))).digest('hex')}` : ''}`)
  return { code: 0 }
}
test('EP58 圖卡來源認當集方法快照，root 新版不重跑卡；市場原料變動仍入指紋', async t => {
  const f = fixture(t, { episode: 58 })
  const method = 'bound card format\n'
  const market = '{"close":100}\n'
  fs.writeFileSync(path.join(f.root, 'card-format-system.md'), method)
  fs.writeFileSync(path.join(f.root, f.ep, 'market-pack.json'), market)
  const receipt = (role, p, bytes) => ({ role, path: p,
    sha256: crypto.createHash('sha256').update(bytes).digest('hex'), bytes: Buffer.byteLength(bytes),
    producer_lane: role === 'card_format_system' ? 'none' : 'recording' })
  const briefPath = path.join(f.root, f.ep, 'cowork/brief.research.json')
  fs.writeFileSync(briefPath, `${JSON.stringify({ episode: f.ep, phase: 'research', required_inputs: [
    receipt('card_format_system', 'card-format-system.md', method),
    receipt('market_pack', `${f.ep}/market-pack.json`, market),
  ], optional_inputs: [] })}\n`)
  const briefSha = crypto.createHash('sha256').update(fs.readFileSync(briefPath)).digest('hex')
  freezeBoundMethods({ podcastDir: f.root, episode: f.ep, briefSha256: briefSha })
  fs.writeFileSync(path.join(f.root, f.ep, 'cowork/source-freeze.json'), JSON.stringify({
    schema_version: 'podcast-source-freeze/v1', episode: f.ep, brief_research_sha256: briefSha,
  }))
  const indexPath = path.join(f.root, 'data/strategy-evaluation/research-mainline-shadow-index.json')
  fs.mkdirSync(path.dirname(indexPath), { recursive: true })
  const index = { active_policy_ref: { path: 'policy-v2', sha256: 'a'.repeat(64) },
    entries: [{ episode: f.ep, issuance_ref: null }], reviews: [] }
  const writeIndex = value => fs.writeFileSync(indexPath, `${JSON.stringify(value, null, 2)}\n`)
  writeIndex(index)
  const before = cardSourceSnapshot(f.root, f.ep)
  assert.equal(Object.hasOwn(before, 'card-format-system.md'), false)
  assert.equal(Object.keys(before).some(p => p.includes('method-snapshots/')), true)
  fs.writeFileSync(path.join(f.root, 'card-format-system.md'), 'new edition\n')
  assert.deepEqual(cardSourceSnapshot(f.root, f.ep), before)
  const historicalReview = { start_sequence: 1, end_sequence: 4, review_ref: { path: 'historical-review' } }
  writeIndex({ ...index, reviews: [historicalReview] })
  assert.deepEqual(cardSourceSnapshot(f.root, f.ep), before,
    '四週歷史回顧只 append reviews，不改已驗圖卡的來源指紋')
  writeIndex({ ...index, active_policy_ref: { ...index.active_policy_ref, sha256: 'b'.repeat(64) },
    reviews: [historicalReview] })
  assert.notDeepEqual(cardSourceSnapshot(f.root, f.ep), before,
    '已存在 review 時，當前政策換版仍必須使圖卡重新驗收')
  writeIndex({ ...index, entries: [{ episode: f.ep, issuance_ref: { path: 'new-call' } }],
    reviews: [historicalReview] })
  assert.notDeepEqual(cardSourceSnapshot(f.root, f.ep), before,
    '研究主線發行名單變動仍必須使圖卡重新驗收')
  writeIndex(index)
  fs.writeFileSync(path.join(f.root, f.ep, 'market-pack.json'), '{"close":90}\n')
  assert.notDeepEqual(cardSourceSnapshot(f.root, f.ep), before)
  fs.mkdirSync(path.join(f.root, f.ep, 'cowork/staged'), { recursive: true })
  fs.writeFileSync(path.join(f.root, f.ep, 'cowork/staged/research-pack.md'), 'ready research\n')
  const manifest = JSON.parse(fs.readFileSync(path.join(f.root, f.ep, 'cowork/method-snapshots/manifest.json'), 'utf8'))
  fs.writeFileSync(path.join(f.root, manifest.inputs[0].snapshot_path), 'corrupt\n')
  const first = await runCardJob({ ...f.options, runner: async () => assert.fail('快照損壞不得呼叫 checker 或模型') })
  assert.equal(first.status, 'INPUT_BLOCKED')
  assert.equal(first.attempts, 0)
  assert.match(first.input_errors[0], /METHOD_SNAPSHOT_CORRUPT/u)
  const receiptPath = path.join(f.root, 'data/card-jobs', f.ep, 'latest.json')
  const blockedReceipt = fs.readFileSync(receiptPath, 'utf8')
  const second = await runCardJob({ ...f.options, runner: async () => assert.fail('同一壞快照不可重複花模型') })
  assert.equal(second.unchanged_blocker, true)
  assert.equal(fs.readFileSync(receiptPath, 'utf8'), blockedReceipt)
})
test('未來生效的研究主線政策與後續 cohort 不使已驗舊卡失效；舊 cohort 變動仍擋', t => {
  const f = fixture(t, { episode: 58 })
  f.writeBrief()
  const strategyDir = path.join(f.root, 'data/strategy-evaluation')
  fs.mkdirSync(strategyDir, { recursive: true })
  const realDir = path.join(import.meta.dirname, '..', 'data/strategy-evaluation')
  for (const name of [
    'research-mainline-shadow-policy-v1.json',
    'research-mainline-shadow-policy-v2.json',
    'research-mainline-shadow-policy-v3.json',
    'research-mainline-shadow-v2-amendment-authority-2026-09-25.json',
    'research-mainline-shadow-v3-amendment-authority-2026-09-26.json',
  ]) fs.copyFileSync(path.join(realDir, name), path.join(strategyDir, name))
  const ref = version => ({ path: `data/strategy-evaluation/research-mainline-shadow-policy-${version}.json`,
    version: `research-mainline-shadow-${version}`,
    sha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(strategyDir, `research-mainline-shadow-policy-${version}.json`))).digest('hex') })
  const indexPath = path.join(strategyDir, 'research-mainline-shadow-index.json')
  const oldEntry = { episode: 'ep58', cohort_kind: 'WEEKLY', sequence: 4,
    selection_date: '2026-09-25', issuance_ref: null, settlement_ref: null }
  const original = { active_policy_ref: ref('v2'), entries: [oldEntry], reviews: [] }
  const writeIndex = value => fs.writeFileSync(indexPath, `${JSON.stringify(value, null, 2)}\n`)
  writeIndex(original)
  const before = cardSourceSnapshot(f.root, f.ep)
  writeIndex({ active_policy_ref: ref('v3'), entries: [oldEntry,
    { ...oldEntry, episode: 'ep60', sequence: 5, selection_date: '2026-10-02' }], reviews: [] })
  assert.deepEqual(cardSourceSnapshot(f.root, f.ep), before,
    'v3 向後生效與後續一棒發行，不得撤銷 EP58 卡的來源簽名')
  const receiptDir = path.join(f.root, 'data/card-jobs', f.ep)
  fs.mkdirSync(receiptDir, { recursive: true })
  fs.writeFileSync(path.join(receiptDir, 'latest.json'), JSON.stringify({ effective_policy_ref: ref('v2') }))
  fs.appendFileSync(path.join(strategyDir, 'research-mainline-shadow-policy-v3.json'), '\n')
  fs.unlinkSync(path.join(strategyDir, 'research-mainline-shadow-v3-amendment-authority-2026-09-26.json'))
  assert.deepEqual(cardSourceSnapshot(f.root, f.ep), before,
    '已驗舊卡以本集釘住的 v2 ref 驗來源，未來 v3 損壞不撤銷舊卡')
  fs.writeFileSync(path.join(receiptDir, 'latest.json'), JSON.stringify({
    status: 'REVIEW_REQUIRED', previously_verified: true, last_verified_source_digest: 'a'.repeat(64),
  }))
  assert.throws(() => cardSourceSnapshot(f.root, f.ep), /effective_policy_ref 遺失/u,
    '曾驗收的回執若遺失舊政策 pin，不得退回現行政策重算')
  fs.writeFileSync(path.join(receiptDir, 'latest.json'), JSON.stringify({ status: 'CARDS_VERIFIED' }))
  assert.throws(() => cardSourceSnapshot(f.root, f.ep), /effective_policy_ref 遺失/u,
    '舊版成功回執即使沒有 last_verified_source_digest，也不能在 pin 遺失後退回現行政策')
  fs.writeFileSync(path.join(receiptDir, 'latest.json'), JSON.stringify({ effective_policy_ref: ref('v2') }))
  writeIndex({ active_policy_ref: ref('v3'), entries: [{ ...oldEntry,
    settlement_ref: { path: 'changed', sha256: 'a'.repeat(64) } }], reviews: [] })
  assert.notDeepEqual(cardSourceSnapshot(f.root, f.ep), before,
    'EP58 自己的結算或名單變動仍須重審')
})
test('週三圖卡只綁截至當集的研究 index；下週五發行或政策換版不得製造舊卡欠件', t => {
  const f = fixture(t, { episode: 59, slot: 'wed' })
  f.writeBrief()
  const indexPath = path.join(f.root, 'data/strategy-evaluation/research-mainline-shadow-index.json')
  fs.mkdirSync(path.dirname(indexPath), { recursive: true })
  const previous = { episode: 'ep58', cohort_kind: 'WEEKLY', sequence: 4,
    selection_date: '2026-09-25', issuance_ref: null, settlement_ref: { path: 'old', sha256: 'a'.repeat(64) } }
  const index = { active_policy_ref: { path: 'data/strategy-evaluation/research-mainline-shadow-policy-v3.json',
    version: 'research-mainline-shadow-v3', sha256: 'b'.repeat(64) }, entries: [previous], reviews: [] }
  const saveIndex = () => fs.writeFileSync(indexPath, `${JSON.stringify(index, null, 2)}\n`)
  saveIndex()
  const before = cardSourceSnapshot(f.root, f.ep)['data/strategy-evaluation/research-mainline-shadow-index.json']
  index.entries.push({ episode: 'ep60', cohort_kind: 'WEEKLY', sequence: 5,
    selection_date: '2026-10-02', issuance_ref: { path: 'new', sha256: 'c'.repeat(64) }, settlement_ref: null })
  index.active_policy_ref.path = 'data/strategy-evaluation/research-mainline-shadow-policy-v4.json'
  saveIndex()
  assert.equal(cardSourceSnapshot(f.root, f.ep)['data/strategy-evaluation/research-mainline-shadow-index.json'], before)
  index.entries[0].settlement_ref.sha256 = 'd'.repeat(64)
  saveIndex()
  assert.notEqual(cardSourceSnapshot(f.root, f.ep)['data/strategy-evaluation/research-mainline-shadow-index.json'], before,
    '既有 cohort 的結算真變動仍撤銷舊卡來源簽名')
})
test('EP60 已發行卡只綁當期決策，不因一週後結算而撤銷；發行檔改動仍擋', t => {
  const f = fixture(t, { episode: 60 })
  f.writeBrief()
  const strategyDir = path.join(f.root, 'data/strategy-evaluation')
  fs.mkdirSync(strategyDir, { recursive: true })
  const realDir = path.join(import.meta.dirname, '..', 'data/strategy-evaluation')
  for (const name of ['research-mainline-shadow-policy-v1.json', 'research-mainline-shadow-policy-v2.json',
    'research-mainline-shadow-policy-v3.json', 'research-mainline-shadow-v2-amendment-authority-2026-09-25.json',
    'research-mainline-shadow-v3-amendment-authority-2026-09-26.json']) {
    fs.copyFileSync(path.join(realDir, name), path.join(strategyDir, name))
  }
  const policyBytes = fs.readFileSync(path.join(strategyDir, 'research-mainline-shadow-policy-v3.json'))
  const indexPath = path.join(strategyDir, 'research-mainline-shadow-index.json')
  const issued = path.join(f.root, f.ep, 'research-mainline-shadow-issuance.json')
  fs.writeFileSync(issued, '{"episode":"ep60","decision":"STOCK"}\n')
  const issuanceSha = crypto.createHash('sha256').update(fs.readFileSync(issued)).digest('hex')
  const index = { active_policy_ref: { path: 'data/strategy-evaluation/research-mainline-shadow-policy-v3.json',
    version: 'research-mainline-shadow-v3', sha256: crypto.createHash('sha256').update(policyBytes).digest('hex') },
  entries: [{ episode: 'ep60', cohort_kind: 'WEEKLY', sequence: 5, selection_date: '2026-10-02',
    issuance_ref: { path: 'ep60/research-mainline-shadow-issuance.json', sha256: issuanceSha }, settlement_ref: null }], reviews: [] }
  const saveIndex = () => fs.writeFileSync(indexPath, `${JSON.stringify(index, null, 2)}\n`)
  saveIndex()
  const before = cardSourceSnapshot(f.root, f.ep)
  const settlement = path.join(f.root, f.ep, 'research-mainline-shadow-settlement.json')
  fs.writeFileSync(settlement, '{"episode":"ep60","status":"SETTLED"}\n')
  index.entries[0].settlement_ref = { path: 'ep60/research-mainline-shadow-settlement.json',
    sha256: crypto.createHash('sha256').update(fs.readFileSync(settlement)).digest('hex') }
  saveIndex()
  assert.deepEqual(cardSourceSnapshot(f.root, f.ep), before)
  fs.appendFileSync(issued, 'changed\n')
  assert.notDeepEqual(cardSourceSnapshot(f.root, f.ep), before,
    '預測本身的發行檔變動仍須撤銷簽章')
})
test('新週五卡把開獎契約納入 gate、名單原料納入來源、卡片資料納入成品簽名；不回改 EP58', t => {
  const f = fixture(t, { episode: 60 })
  f.writeBrief(); f.populate()
  assert.equal(cardGatesFor('fri', 60).at(-1), 'check-forecast-contracts')
  assert.equal(cardGatesFor('fri', 58).includes('check-forecast-contracts'), false)
  const before = cardSourceSnapshot(f.root, f.ep)
  for (const name of ['selection-preflight.json', 'selection-first-pass.json',
    'forecast-contracts.json', 'published-calls.json']) {
    assert.equal(before[`${f.ep}/${name}`], null)
    fs.writeFileSync(path.join(f.root, f.ep, name), '{}')
  }
  assert.notDeepEqual(cardSourceSnapshot(f.root, f.ep), before)
  const manifestPath = path.join(f.root, f.ep, 'deliverables.json')
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  manifest.artifacts.weekly_event_review.card_data = 'weekly_event_review/card-data.json'
  fs.writeFileSync(manifestPath, JSON.stringify(manifest))
  const data = path.join(f.root, f.ep, 'weekly_event_review/card-data.json')
  fs.writeFileSync(data, '{"claim":"old"}')
  fs.writeFileSync(path.join(f.root, f.ep, 'card-qa.config.json'), '{}')
  const signed = cardSubject(f.root, f.ep, ['weekly_event_review'])
  fs.writeFileSync(data, '{"claim":"changed"}')
  assert.notEqual(cardSubject(f.root, f.ep, ['weekly_event_review']), signed)
  const signedAfterData = cardSubject(f.root, f.ep, ['weekly_event_review'])
  fs.writeFileSync(path.join(f.root, f.ep, 'card-qa.config.json'), '{"scopes":{}}')
  assert.notEqual(cardSubject(f.root, f.ep, ['weekly_event_review']), signedAfterData)
})
test('圖卡模型用量只讀本次 log 區段，跨退件輪保留；缺回執不是零成本', async t => {
  const f = fixture(t); f.writeBrief(); f.populate()
  assert.equal(cardModelUsage('tokens used\n1,234\n', 'codex-card-review').total_tokens, 1234)
  assert.equal(cardModelUsage('tokens used\n1,234\n', 'codex-manual-draft-confirm').total_tokens, 1234)
  assert.equal(cardModelUsage(JSON.stringify({ type: 'result', usage: { input_tokens: 11, output_tokens: 7 }, total_cost_usd: 0.02 }),
    'claude-manual-draft-confirm').prompt_tokens_including_cache, 11)
  assert.equal(cardModelUsage('tokens used\n1,234\n', 'check-card-qa'), null)
  let firstRound = true
  const runner = async (file, args, options) => {
    const isClaude = args.some(arg => arg.endsWith('launch-claude.sh'))
    const isCodex = args.some(arg => arg.endsWith('launch-codex.sh'))
    if (isClaude) {
      assert.equal(options.env.CLAUDE_LOCAL_OUTPUT_FORMAT, 'json')
      fs.appendFileSync(options.log, JSON.stringify({ type: 'result', usage: { input_tokens: 11, output_tokens: 7 }, total_cost_usd: 0.02 }) + '\n')
    }
    if (isCodex) fs.appendFileSync(options.log, 'tokens used\n2,222\n')
    const response = pass(f, file, args)
    if (isCodex && firstRound) fs.unlinkSync(path.join(f.root, 'data/card-jobs', f.ep, 'codex-review-1.md'))
    return response
  }
  const first = await runCardJob({ ...f.options, runner })
  assert.equal(first.status, 'REVIEW_REQUIRED')
  assert.deepEqual(first.model_usage_history.map(x => x.label), ['claude-card-production', 'codex-card-review'])
  assert.deepEqual(first.model_usage_history.map(x => x.usage?.prompt_tokens_including_cache ?? x.usage?.total_tokens), [11, 2222])
  assert.deepEqual(first.model_usage_history.map(x => x.usage_status), ['recorded', 'recorded'])
  assert.ok(first.model_usage_history.every(x => Number.isInteger(x.duration_ms) && x.log_offset_end > x.log_offset_start))
  const cost = productionCost(f.root, f.ep)
  assert.equal(cost.lanes.cards.calls.length, 2, 'report must consume the real card receipt')
  assert.equal(cost.known_tokens.codex_total, 2222)
  assert.equal(cost.known_cost_usd, 0.02)
  firstRound = false
  const second = await runCardJob({ ...f.options, runner })
  assert.equal(second.status, 'CARDS_VERIFIED')
  assert.deepEqual(second.model_usage_history.map(x => x.attempt), [1, 1, 2, 2])
  assert.equal(second.model_usage_history[2].usage.prompt_tokens_including_cache, 11)
  assert.equal(second.model_usage_history[3].usage.total_tokens, 2222)
  assert.equal((await runCardJob({ ...f.options, runner })).model_usage_history.length, 4)
})
test('圖卡模型逾時且無 CLI 回執時記未知，不冒充零 token', async t => {
  const f = fixture(t); f.writeBrief(); f.populate()
  const runner = async (file, args, options) => {
    if (args.some(arg => arg.endsWith('launch-claude.sh'))) return { code: 124 }
    return pass(f, file, args)
  }
  const result = await runCardJob({ ...f.options, runner })
  assert.equal(result.model_usage_history[0].usage, null)
  assert.equal(result.model_usage_history[0].usage_status, 'missing_killed')
  assert.ok(result.model_usage_history[0].duration_ms >= 0)
})
test('圖卡主程序在模型啟動後死亡，下一輪保留未知用量收據', async t => {
  const f = fixture(t); f.writeBrief(); f.populate()
  const jobDir = path.join(f.root, 'data/card-jobs', f.ep)
  fs.mkdirSync(jobDir, { recursive: true })
  fs.writeFileSync(path.join(jobDir, 'latest.json'), JSON.stringify({
    episode: f.ep, attempts: 1, status: 'PROCESS_WAITING', model_usage_history: [],
    active_child: { pid: 73001, pgid: 73001, label: 'claude-card-production' },
  }))
  const result = await runCardJob({ ...f.options, groupAlive: () => false,
    runner: (file, args) => pass(f, file, args) })
  assert.equal(result.status, 'CARDS_VERIFIED', result.error)
  assert.equal(result.model_usage_history[0].usage_status, 'missing_parent_died')
  assert.equal(productionCost(f.root, f.ep).lanes.cards.calls.filter(call => call.usage_status === 'MISSING_PARENT_DIED').length, 1)
})
test('card source snapshot binds selection authority and prior published original, including missing-to-present changes', t => {
  const f = fixture(t); f.writeBrief()
  fs.mkdirSync(path.join(f.root, 'ep54'))
  fs.writeFileSync(path.join(f.root, 'ep54/published-calls.json'), '{"calls":[]}')
  fs.writeFileSync(path.join(f.root, f.ep, 'definition-lock.json'), JSON.stringify({
    scoring_population: { source_published_snapshot: { path: 'ep54/published-calls.json' } },
  }))
  const before = cardSourceSnapshot(f.root, f.ep)
  assert.equal(before[`${f.ep}/research-mainline-shadow-issuance.json`], null)
  assert.match(before['ep54/published-calls.json'], /^[a-f0-9]{64}$/)
  fs.writeFileSync(path.join(f.root, f.ep, 'research-mainline-shadow-issuance.json'), '{"calls":[]}')
  fs.writeFileSync(path.join(f.root, 'ep54/published-calls.json'), '{"calls":["changed"]}')
  const after = cardSourceSnapshot(f.root, f.ep)
  assert.notEqual(after[`${f.ep}/research-mainline-shadow-issuance.json`], before[`${f.ep}/research-mainline-shadow-issuance.json`])
  assert.notEqual(after['ep54/published-calls.json'], before['ep54/published-calls.json'])
  assert.ok(Object.hasOwn(after, 'card-format-system.md'))
  assert.ok(Object.hasOwn(after, `${f.ep}/selection-finalization.json`))
  assert.equal(after[`${f.ep}/selection-source-correction.json`], null)
  fs.writeFileSync(path.join(f.root, f.ep, 'selection-source-correction.json'), '{"status":"VOID_SOURCE"}')
  const correctionBound = cardSourceSnapshot(f.root, f.ep)
  assert.match(correctionBound[`${f.ep}/selection-source-correction.json`], /^[a-f0-9]{64}$/)
  assert.notDeepEqual(correctionBound, after, '更正來源出現後，舊卡審查必須失效')
  fs.mkdirSync(path.join(f.root, f.ep, 'publication-confirmations'))
  fs.writeFileSync(path.join(f.root, f.ep, 'publication-confirmations/owner.json'), '{"published":true}')
  const confirmed = cardSourceSnapshot(f.root, f.ep)
  assert.match(confirmed[`${f.ep}/publication-confirmations/owner.json`], /^[a-f0-9]{64}$/)
  assert.notDeepEqual(confirmed, after)
  // The reveal card may cite the source episode's own confirmation (EP58 card② → ep56/...).
  fs.mkdirSync(path.join(f.root, 'ep54/publication-confirmations'))
  fs.writeFileSync(path.join(f.root, 'ep54/publication-confirmations/ep54-owner.json'), '{"published":true}')
  const sourceConfirmed = cardSourceSnapshot(f.root, f.ep)
  assert.match(sourceConfirmed['ep54/publication-confirmations/ep54-owner.json'], /^[a-f0-9]{64}$/)
  fs.writeFileSync(path.join(f.root, 'ep54/publication-confirmations/ep54-owner.json'), '{"published":false}')
  assert.notEqual(cardSourceSnapshot(f.root, f.ep)['ep54/publication-confirmations/ep54-owner.json'], sourceConfirmed['ep54/publication-confirmations/ep54-owner.json'])
})
test('card renderer cannot rewrite frozen selection; selection contract reaches both models', async t => {
  const f = fixture(t); f.writeBrief(); f.populate()
  fs.writeFileSync(path.join(f.root, f.ep, 'frozen-calls.json'), '{"calls":[]}')
  let reviewedPrompts = 0
  const claudeEnvs = []
  const runner = (file, args, options) => {
    if (args.some(a => /launch-(claude|codex)\.sh$/.test(a))) {
      const prompt = fs.readFileSync(args.at(-1), 'utf8')
      assert.match(prompt, /禁止回退 scanner\.main_ranking/)
      assert.match(prompt, /渲染不得寫 frozen-calls\.json/)
      reviewedPrompts++
    }
    if (args.some(a => a.endsWith('launch-claude.sh'))) {
      claudeEnvs.push(options.env)
      fs.writeFileSync(path.join(f.root, f.ep, 'frozen-calls.json'), '{"calls":["unauthorized"]}')
    }
    return pass(f, file, args)
  }
  const result = await runCardJob({ ...f.options, runner })
  assert.equal(result.status, 'PROTECTED_SOURCE_CHANGED')
  assert.ok(result.changed.includes('frozen-calls.json'))
  assert.ok(reviewedPrompts >= 2)
  assert.deepEqual(claudeEnvs.map(env => [env.CLAUDE_MODEL, env.CLAUDE_CODE_EFFORT_LEVEL]), [['claude-opus-5-5', 'medium']])
})
test('週五沒 manifest 也列出三組；週三是兩組，不以已存在檔案決定母體', (t) => {
  for (const [slot, expected] of [['fri', 3], ['wed', 2]]) {
    const f = fixture(t, { slot })
    const contract = loadEpisodeContract({ podcastDir: f.root, episodeArg: 'auto' })
    const sets = inspectCardSets(f.root, contract)
    assert.equal(sets.length, expected)
    assert.ok(sets.every(s => s.status === 'MISSING'))
  }
})
test('EP59+ 受眾簡報換版使圖卡來源改變、delivery 後補 thesis 不改；EP58 舊收據不追溯', t => {
  for (const episode of [58, 59]) {
    const f = fixture(t, { episode })
    f.writeBrief()
    fs.writeFileSync(path.join(f.root, f.ep, 'editorial-thesis.md'), '具名主張與失效條件\n')
    const before = cardSourceSnapshot(f.root, f.ep)
    fs.writeFileSync(path.join(f.root, f.ep, 'audience-brief.json'), '{"episode":"EP59"}\n')
    const after = cardSourceSnapshot(f.root, f.ep)
    if (episode === 58) assert.deepEqual(after, before, 'EP58 已驗收來源不追溯加欄')
    else {
      assert.notDeepEqual(after, before)
      assert.equal(after[`${f.ep}/editorial-thesis.md`], undefined)
      assert.match(after[`${f.ep}/audience-brief.json`], /^[a-f0-9]{64}$/u)
      assert.equal(after[`${f.ep}/cowork/audience-brief-promotion.json`], null)
      fs.writeFileSync(path.join(f.root, f.ep, 'cowork/audience-brief-promotion.json'), '{"schema_version":"audience-brief-promotion/v1"}\n')
      const promoted = cardSourceSnapshot(f.root, f.ep)
      assert.match(promoted[`${f.ep}/cowork/audience-brief-promotion.json`], /^[a-f0-9]{64}$/u)
      fs.writeFileSync(path.join(f.root, f.ep, 'editorial-thesis.md'), '更新後的具名主張\n')
      assert.deepEqual(cardSourceSnapshot(f.root, f.ep), promoted,
        'delivery 合法補上 thesis 不得讓已驗卡來源漂移')
    }
  }
})
test('EP60+ 週五圖卡來源釘住當集官方日曆 bytes', t => {
  const f = fixture(t, { episode: 60 })
  f.writeBrief()
  const rel = `${f.ep}/research-mainline-trading-calendar-2026-09-18.json`
  const before = cardSourceSnapshot(f.root, f.ep)
  assert.equal(before[rel], null)
  fs.writeFileSync(path.join(f.root, rel), '{"calendar":"official"}\n')
  const after = cardSourceSnapshot(f.root, f.ep)
  assert.equal(after[rel], crypto.createHash('sha256').update('{"calendar":"official"}\n').digest('hex'))
  assert.notDeepEqual(after, before)
})
test('EP59+ 週三週五缺當集受眾簡報時，圖卡不叫模型且通知上游；空白範本不能充數', async t => {
  for (const slot of ['wed', 'fri']) {
    const f = fixture(t, { episode: 59, slot })
    f.writeBrief()
    const noModel = () => assert.fail('當集主張／受眾簡報缺件不得叫圖卡模型')
    const missing = await runCardJob({ ...f.options, runner: noModel })
    assert.equal(missing.status, 'WAITING_CARD_INPUT')
    assert.equal(missing.model_calls, 0)
    assert.ok(missing.waiting_inputs[0].missing.includes(`${f.ep}/audience-brief.json`))
    assert.ok(missing.waiting_inputs[0].missing.includes(`${f.ep}/cowork/audience-brief-promotion.json`))
    assert.equal(classifyLaneResult('cards', missing).owner, '上游企劃（Codex＋Claude）')
    assert.equal((await runCardJob({ ...f.options, check: true })).status, 'WAITING_CARD_INPUT')
    fs.writeFileSync(path.join(f.root, f.ep, 'editorial-thesis.md'), '本集主張與下一個驗證點\n')
    fs.writeFileSync(path.join(f.root, f.ep, 'audience-brief.json'), JSON.stringify({
      schema_version: 'audience-brief/v1', episode: 'EP59', planned_outputs: ['podcast', 'carousel'],
      carousel_scopes: [{ scope: '下週族群風向', audience_binding: 'episode' }],
      named_subject: '__FILL__',
    }))
    assert.ok((await runCardJob({ ...f.options, check: true })).waiting_inputs[0].missing
      .includes(`${f.ep}/audience-brief.json`))
    fs.writeFileSync(path.join(f.root, 'audience-and-tone.md'), '# Audience\n> **CANONICAL · v1.2 · fixture**\n')
    fs.writeFileSync(path.join(f.root, 'voice-profile-奎叔.md'), '# Voice\n')
    fs.writeFileSync(path.join(f.root, 'card-format-system.md'), '# Cards\n')
    const valid = {
      schema_version: 'audience-brief/v1', episode: 'EP59',
      audience_version: readCanonicalAudienceVersion(f.root, 59), canonical_refs: currentCanonicalRefs(f.root, 59),
      primary_entry_state: 'newcomer', secondary_entry_state: 'loyal', planned_outputs: ['podcast', 'carousel'],
      carousel_scopes: [{ scope: '下週族群風向', audience_binding: 'episode' }],
      content_job_primary: '交付判讀', content_job_secondary: ['定位'],
      named_subject: '當期具名主角', current_conflict: '兩項已驗事實方向相反',
      one_sentence_answer: '先比較當期證據，再選下一個驗證點。',
      minimum_context_for_newcomer: '這是當集正式追蹤的產業。',
      evidence: [{ claim: '當期觀察一', source: `${f.ep}/cowork/staged/research-pack.md` },
        { claim: '當期觀察二', source: `${f.ep}/cowork/staged/research-pack.md` }],
      stock_or_financial_payoff: '把強弱差異接回可核對的財務結果。',
      next_public_checkpoint: '下次公司公告後檢查判斷。',
      conditional_topics: {
        performance: { applies: false, not_applicable_reason: '沒有公開績效主張。', denominator: null,
          basis: null, tracking_vs_holdings_boundary: null },
        valuation: { applies: false, not_applicable_reason: '本集不作估值判斷。', as_of: null,
          method_by_subject: null, financial_quality_check: null, post_snapshot_evidence: null },
      },
      audience_evidence: { observed_facts: ['有當期正式研究包。'], inferences: ['新觀眾需要比較脈絡。'],
        unknowns: ['後續財務結果未知。'], forbidden_inferences: ['不能把觀察當保證。'] },
      measurement: { hypothesis: '當期比較能使判斷較易理解。', primary_metric: '讀者能否指出下一個驗證點。' },
    }
    fs.writeFileSync(path.join(f.root, f.ep, 'audience-brief.json'), JSON.stringify(valid))
    assert.equal((await runCardJob({ ...f.options, check: true })).status, 'WAITING_CARD_INPUT',
      '只有手動寫的 canonical brief，沒有主筆升格證明，不得開卡')
    const canonical = path.join(f.root, f.ep, 'audience-brief.json')
    const staged = path.join(f.root, f.ep, 'cowork/staged/audience-brief.json')
    const canonicalBytes = fs.readFileSync(canonical)
    fs.writeFileSync(staged, canonicalBytes)
    const briefSha = crypto.createHash('sha256').update(canonicalBytes).digest('hex')
    fs.writeFileSync(path.join(f.root, f.ep, 'cowork/audience-brief-promotion.json'), JSON.stringify({
      schema_version: 'audience-brief-promotion/v1', episode: f.ep,
      promoted_at: '2026-09-16T07:00:00Z',
      staged: { path: `${f.ep}/cowork/staged/audience-brief.json`, sha256: briefSha, bytes: canonicalBytes.length },
      canonical: { path: `${f.ep}/audience-brief.json`, sha256: briefSha, bytes: canonicalBytes.length },
      producer: { lane: 'run-podcast-author-job', phase: 'research', attempt: 1 },
      gates: { recording_markers: 'absent', research_brief_check: { before: 'PASS', after: 'PASS' } },
    }))
    const ready = await runCardJob({ ...f.options, check: true })
    assert.notEqual(ready.waiting_inputs?.[0]?.role, 'episode_editorial')
    fs.writeFileSync(staged, Buffer.concat([canonicalBytes, Buffer.from(' ')]))
    const afterStagedEdit = await runCardJob({ ...f.options, check: true })
    assert.notEqual(afterStagedEdit.waiting_inputs?.[0]?.role, 'episode_editorial',
      '升格後只認 immutable canonical 與當版收據；主筆工作檔變動不得卡住圖卡')
    // A financial-unit correction must preserve the original promotion receipt
    // and prove both the old digest and the corrected source-bound bytes.
    const promotion = path.join(f.root, f.ep, 'cowork/audience-brief-promotion.json')
    const promotionSha = crypto.createHash('sha256').update(fs.readFileSync(promotion)).digest('hex')
    const correctedBrief = { ...valid, one_sentence_answer: '原模型為 370 TWD billion，換算後是 3,700 億。' }
    const correctedBytes = Buffer.from(JSON.stringify(correctedBrief))
    fs.writeFileSync(canonical, correctedBytes)
    fs.writeFileSync(staged, correctedBytes)
    const correctedSha = crypto.createHash('sha256').update(correctedBytes).digest('hex')
    const unproven = await runCardJob({ ...f.options, check: true })
    assert.equal(unproven.waiting_inputs?.[0]?.role, 'episode_editorial', '不能直接改 canonical 來洗掉原收據')
    const modelRelative = 'data/challenger-models/unit-fixture.json'
    const modelFile = path.join(f.root, modelRelative)
    fs.mkdirSync(path.dirname(modelFile), { recursive: true })
    fs.writeFileSync(modelFile, JSON.stringify({ units: { money: 'TWD billion' }, assumptions: {
      bear: { september_revenue_bn: 330 }, base: { september_revenue_bn: 370 }, bull: { september_revenue_bn: 410 },
    } }))
    const modelSha = crypto.createHash('sha256').update(fs.readFileSync(modelFile)).digest('hex')
    const correction = path.join(f.root, f.ep, 'cowork/audience-brief-correction.json')
    fs.writeFileSync(correction, JSON.stringify({ schema_version: 'audience-brief-correction/v1', episode: f.ep,
      corrected_at: '2026-09-16T07:01:00Z', corrected_by: 'codex', reason_code: 'SOURCE_UNIT_CONVERSION_ERROR',
      original_promotion_sha256: promotionSha, original_canonical_sha256: briefSha,
      corrected_canonical_sha256: correctedSha, corrected_bytes: correctedBytes.length,
      source: { path: modelRelative, sha256: modelSha, unit: 'TWD billion',
        september_revenue_billion: [330, 370, 410], september_revenue_yi: [3300, 3700, 4100] },
    }))
    const proven = await runCardJob({ ...f.options, check: true })
    assert.notEqual(proven.waiting_inputs?.[0]?.role, 'episode_editorial')
    assert.match(cardSourceSnapshot(f.root, f.ep)[`${f.ep}/cowork/audience-brief-correction.json`], /^[a-f0-9]{64}$/u)
    fs.writeFileSync(modelFile, JSON.stringify({ units: { money: 'TWD billion' }, assumptions: {} }))
    const drifted = await runCardJob({ ...f.options, check: true })
    assert.equal(drifted.waiting_inputs?.[0]?.role, 'episode_editorial', '來源模型漂移後更正收據失效')
  }
})
test('EP59+ 已錄才發現受眾簡報缺件，要明確待修而非永遠等待主筆', async t => {
  const f = fixture(t, { episode: 59, slot: 'wed' })
  f.writeBrief()
  fs.writeFileSync(path.join(f.root, f.ep, 'cowork/recording-completed.json'), '{"observed_at":"2026-09-16T08:00:00Z"}\n')
  const runner = () => assert.fail('錄後缺錄前企劃，不得叫圖卡模型')
  for (const check of [true, false]) {
    const result = await runCardJob({ ...f.options, check, runner })
    assert.equal(result.status, 'REPAIR_REQUIRED')
    assert.equal(result.reason, 'recorded_without_prewrite_audience_brief')
    assert.equal(result.model_calls, 0)
    assert.match(result.next_action, /不得事後補寫冒充錄前企劃/u)
  }
})
test('EP59+ 已錄才發現當集研究包缺件，也不能無限等待或叫圖卡模型', async t => {
  const f = fixture(t, { episode: 59, slot: 'wed' })
  f.writeBrief()
  fs.unlinkSync(path.join(f.root, f.ep, 'cowork/staged/research-pack.md'))
  fs.writeFileSync(path.join(f.root, f.ep, 'cowork/recording-completed.json'), '{"observed_at":"2026-09-16T08:00:00Z"}\n')
  for (const check of [true, false]) {
    const result = await runCardJob({ ...f.options, check, runner: () => assert.fail('已錄缺研究，不得叫圖卡模型') })
    assert.equal(result.status, 'REPAIR_REQUIRED')
    assert.equal(result.reason, 'recorded_without_current_research_pack')
    assert.equal(result.model_calls, 0)
  }
})
test('週三族群榜也要等當集研究包，不拿 15:00 預製圖取代主筆判斷', async t => {
  const f = fixture(t, { slot: 'wed', episode: 59 })
  f.writeBrief()
  fs.unlinkSync(path.join(f.root, f.ep, 'cowork/staged/research-pack.md'))
  const result = await runCardJob({ ...f.options, runner: () => assert.fail('研究未交不得叫圖卡模型') })
  assert.equal(result.status, 'WAITING_RESEARCH')
  assert.equal(result.model_calls ?? 0, 0)
})
test('未有原料、歷史 EP54 不啟動模型；播出日後未完成會回報缺件', async t => {
  const f = fixture(t)
  const runner = () => assert.fail('不得叫模型')
  assert.equal((await runCardJob({ ...f.options, runner })).status, 'WAITING_RAW_DATA')
  f.writeBrief()
  const expired = await runCardJob({ ...f.options, runner, now: new Date('2026-09-19T16:00:00+08:00') })
  assert.equal(expired.status, 'REPAIR_REQUIRED')
  assert.equal(expired.reason, 'card_deadline_passed_unverified')
  assert.equal(classifyLaneResult('cards', expired).kind, 'blocked')
  assert.match(classifyLaneResult('cards', expired).next, /下週族群表態/u)
  assert.equal(tickExitCode({ cards: expired }, { cards: false }), 3)
  const old = fixture(t, { episode: 54 })
  old.writeBrief()
  assert.equal((await runCardJob({ ...old.options, runner })).status, 'NOT_DUE')
})
test('已發布 EP58+ 缺圖卡回執仍回 REPAIR_REQUIRED，不因 registry 狀態變 NOT_DUE', async t => {
  const f = fixture(t, { episode: 58 })
  const registryPath = path.join(f.root, 'episode-registry.json')
  const registry = JSON.parse(fs.readFileSync(registryPath, 'utf8'))
  registry.episodes.ep58.status = 'published'
  fs.writeFileSync(registryPath, JSON.stringify(registry))
  const liveWindow = await runCardJob({ ...f.options, now: new Date('2026-09-18T20:40:00+08:00') })
  assert.equal(liveWindow.status, 'WAITING_RAW_DATA', '上架狀態不得讓播出日剩餘的出卡窗口靜默 NOT_DUE')
  const result = await runCardJob({ ...f.options, check: true, now: new Date('2026-09-26T10:00:00+08:00') })
  assert.equal(result.status, 'REPAIR_REQUIRED')
  assert.equal(result.reason, 'published_episode_cards_unverified')
})
test('EP58+ 週五漏發登記後 D+1 凌晨仍保留圖卡輪次；沒有正式定案不偷買模型', async t => {
  const f = fixture(t, { episode: 58 }); f.writeBrief()
  fs.writeFileSync(path.join(f.root, f.ep, 'research-mainline-shadow-settlement.json'),
    '{"status":"MISSED_ISSUANCE"}')
  const runner = (_file, args) => {
    if (args.some(arg => /launch-(claude|codex)\.sh$/u.test(arg))) {
      assert.fail('缺選股定案時不得呼叫模型')
    }
    return { code: 0 }
  }
  const grace = await runCardJob({ ...f.options, now: new Date('2026-09-19T00:10:00+08:00'), runner })
  assert.notEqual(grace.reason, 'card_deadline_passed_unverified')
  assert.equal(grace.attempts ?? 0, 0)
  const afterGrace = await runCardJob({ ...f.options, now: new Date('2026-09-19T02:10:00+08:00'), runner })
  assert.equal(afterGrace.reason, 'card_deadline_passed_unverified')
})

test('EP60 正式發行在週五 23 點後仍可接卡，週六凌晨同樣可續；未驗發行與 02 點後不得買輪次', async t => {
  const f = fixture(t, { episode: 60 }); f.writeBrief(); writeFinalizedSelection(f)
  const checked = { episode: f.ep, status: 'ISSUED_VERIFIED' }
  let inspected = 0
  const inspectMainline = () => { inspected++; return checked }
  const runner = async (_file, args) => {
    if (args.some(arg => /launch-(claude|codex)\.sh$/u.test(arg))) assert.fail('缺完整研究原料時不得叫付費模型')
    return { code: 0 }
  }
  for (const now of [new Date('2026-09-18T23:10:00+08:00'), new Date('2026-09-19T00:10:00+08:00')]) {
    const result = await runCardJob({ ...f.options, now, inspectMainline, runner })
    assert.equal(result.status, 'WAITING_CARD_INPUT', '合法逾時接續仍須等正式圖卡原料，不得偷畫')
  }
  assert.ok(inspected >= 2)
  const unverified = await runCardJob({ ...f.options, now: new Date('2026-09-19T00:20:00+08:00'),
    inspectMainline: () => ({ episode: f.ep, status: 'INPUT_BLOCKED', error: 'index 未登記' }), runner })
  assert.equal(unverified.status, 'REPAIR_REQUIRED')
  assert.match(unverified.input_errors[0], /index 未登記/u)
  const expired = await runCardJob({ ...f.options, now: new Date('2026-09-19T02:10:00+08:00'), inspectMainline, runner })
  assert.equal(expired.reason, 'card_deadline_passed_unverified')
})

test('逾時接卡不能只看 issuance 檔案存在，實際 preflight 未登記就擋住', async t => {
  const f = fixture(t, { episode: 60 }); f.writeBrief(); writeFinalizedSelection(f)
  const result = await runCardJob({ ...f.options, now: new Date('2026-09-18T23:20:00+08:00'),
    runner: async (_file, args) => {
      if (args.some(arg => /launch-(claude|codex)\.sh$/u.test(arg))) assert.fail('未登記 issuance 不得叫模型')
      return { code: 0 }
    } })
  assert.equal(result.status, 'REPAIR_REQUIRED')
  assert.match(result.input_errors[0], /index/u)
})

test('漏發檔與 index 已發行互相矛盾，D+1 不得呼叫圖卡模型', async t => {
  const f = fixture(t, { episode: 58 }); f.writeBrief(); writeFinalizedSelection(f)
  writeMissedSettlement(f)
  const indexPath = path.join(f.root, 'data/strategy-evaluation/research-mainline-shadow-index.json')
  const index = JSON.parse(fs.readFileSync(indexPath, 'utf8'))
  index.entries[0].issuance_ref = { path: `${f.ep}/research-mainline-shadow-issuance.json`, sha256: 'a'.repeat(64) }
  index.entries[0].settlement_ref = null
  fs.writeFileSync(indexPath, JSON.stringify(index))
  const result = await runCardJob({ ...f.options, now: new Date('2026-09-19T00:10:00+08:00'),
    runner: async (_file, args) => {
      if (args.some(arg => /launch-(claude|codex)\.sh$/u.test(arg))) assert.fail('授權矛盾不得花模型額度')
      return { code: 0 }
    } })
  assert.equal(result.status, 'INPUT_BLOCKED')
  assert.match(result.input_errors[0], /已登記 issuance/u)
  assert.equal(result.attempts, 0)
})

test('播出日後只對帳當版雙簽三組卡：少下週族群表態不綠，補齊後不呼叫模型', async t => {
  const f = fixture(t, { episode: 58 }); f.writeBrief(); writeFinalizedSelection(f)
  const missed = writeMissedSettlement(f, { register: false })
  const briefPath = path.join(f.root, f.ep, 'cowork/brief.research.json')
  const witnessPath = '.tmp/post-close/latest.json'
  const marketPath = `${f.ep}/market-pack.json`
  const validationPath = `${f.ep}/selection-validation-report.json`
  fs.mkdirSync(path.join(f.root, '.tmp/post-close'), { recursive: true })
  fs.writeFileSync(path.join(f.root, witnessPath), '{"episode":"ep58"}\n')
  fs.writeFileSync(path.join(f.root, marketPath), '{"as_of":"2026-09-18"}\n')
  fs.writeFileSync(path.join(f.root, validationPath), '{"schema_version":"selection-validation-report/v1","episode":"ep58"}\n')
  const witnessBytes = fs.readFileSync(path.join(f.root, witnessPath))
  const validationBytes = fs.readFileSync(path.join(f.root, validationPath))
  fs.writeFileSync(briefPath, JSON.stringify({ episode: f.ep, phase: 'research', required_inputs: [{
    role: 'post_close_witness', path: witnessPath, bytes: witnessBytes.length,
    sha256: crypto.createHash('sha256').update(witnessBytes).digest('hex'), producer_lane: 'recording',
  }, {
    role: 'selection_validation_report', path: validationPath, bytes: validationBytes.length,
    sha256: crypto.createHash('sha256').update(validationBytes).digest('hex'), producer_lane: 'none',
  }] }))
  const briefSha = crypto.createHash('sha256').update(fs.readFileSync(briefPath)).digest('hex')
  freezeBoundMethods({ podcastDir: f.root, episode: f.ep, briefSha256: briefSha })
  fs.writeFileSync(path.join(f.root, f.ep, 'cowork/source-freeze.json'), JSON.stringify({
    schema_version: 'podcast-source-freeze/v1', episode: f.ep, brief_research_sha256: briefSha,
  }))
  const jobDir = path.join(f.root, 'data/card-jobs', f.ep)
  fs.mkdirSync(jobDir, { recursive: true })
  const firstSources = cardSourceSnapshot(f.root, f.ep)
  fs.writeFileSync(path.join(jobDir, 'latest.json'), JSON.stringify({ status: 'WAITING_CARD_INPUT', attempts: 1,
    source_sha256: firstSources }))
  const sign = (ack = []) => {
    const subject = cardSubject(f.root, f.ep)
    const source = crypto.createHash('sha256').update(JSON.stringify(cardSourceSnapshot(f.root, f.ep))).digest('hex')
    for (const who of ['codex', 'claude']) fs.writeFileSync(path.join(jobDir, `manual-${who}-review.md`),
      `CARD_REVIEW_VERDICT: ACCEPT\nCARD_SUBJECT_SHA256: ${subject}\nCARD_SOURCE_SHA256: ${source}\n${ack.map(p => `CARD_SOURCE_CHANGE_ACK: ${p} ${cardSourceSnapshot(f.root, f.ep)[p] ?? 'DELETED'}\n`).join('')}`)
  }
  f.populate(['weekly_event_review', 'weekly_taiwan_watch']); sign()
  let modelCalls = 0
  const runner = async (_file, args) => {
    if (args.some(a => /launch-(claude|codex)\.sh$/u.test(a))) modelCalls++
    return { code: 0 }
  }
  let replayCount = 0
  const late = { ...f.options, now: new Date('2026-09-19T16:00:00+08:00'), verifyReviewedOnly: true,
    episodeArg: f.ep, runner, verifySelectionReport: ({ episodeArg }) => {
      assert.equal(episodeArg, f.ep)
      assert.equal(JSON.parse(fs.readFileSync(path.join(f.root, validationPath))).decision, 'recomputed')
      replayCount++
    } }
  assert.equal((await runCardJob({ ...late, now: f.options.now })).status, 'NOT_DUE', '錄製日不得繞過正式 research checker')
  assert.equal((await runCardJob(late)).status, 'INPUT_BLOCKED', '散裝 settlement 未登記不能算 Q1 授權')
  missed.registerIndex()
  const strayIssuance = path.join(f.root, f.ep, 'research-mainline-shadow-issuance.json')
  fs.writeFileSync(strayIssuance, '{"status":"STRAY_NOT_INDEXED"}\n')
  sign()
  assert.equal((await runCardJob(late)).status, 'INPUT_BLOCKED', '散裝 issuance 與正式漏發 settlement 衝突，不能跳過')
  fs.unlinkSync(strayIssuance)
  sign()
  const missing = await runCardJob(late)
  assert.equal(missing.status, 'REPAIR_REQUIRED')
  assert.equal(missing.sets.find(s => s.role === 'friday_carousel').status, 'MISSING')
  assert.equal(modelCalls, 0)
  f.populate(); sign()
  fs.writeFileSync(path.join(f.root, validationPath), '{"schema_version":"selection-validation-report/v1","episode":"ep58","decision":"forged"}\n')
  sign()
  assert.equal((await runCardJob({ ...late, verifySelectionReport: () => { throw Error('source replay failed') } })).status,
    'INPUT_BLOCKED', '結算報告雖同集且雙簽，不能跳過其原料重算')
  fs.writeFileSync(path.join(f.root, validationPath), '{"schema_version":"selection-validation-report/v1","episode":"ep58","decision":"recomputed"}\n')
  fs.writeFileSync(path.join(f.root, marketPath), '{"as_of":"2026-09-19"}\n')
  sign()
  const needsAck = await runCardJob(late)
  assert.equal(needsAck.status, 'REPAIR_REQUIRED', 'brief 未綁的 market-pack 改版，不得只靠總 SHA 雙簽放行')
  assert.match(needsAck.next_action, /market-pack\.json.*CARD_SOURCE_CHANGE_ACK/u)
  const changed = JSON.parse(fs.readFileSync(path.join(jobDir, 'latest.json'))).post_deadline_source_changes
  assert.ok(changed.some(x => x.path === marketPath))
  fs.appendFileSync(path.join(jobDir, 'manual-codex-review.md'),
    `CARD_SOURCE_CHANGE_ACK: ${marketPath} ${cardSourceSnapshot(f.root, f.ep)[marketPath]}\n`)
  assert.equal((await runCardJob(late)).status, 'REPAIR_REQUIRED', '只有一方逐檔認列來源改版不得通過')
  sign([marketPath, 'data/strategy-evaluation/research-mainline-shadow-index.json'])
  const complete = await runCardJob(late)
  assert.equal(complete.status, 'ALREADY_VERIFIED')
  assert.equal(complete.process_settlement, 'MISSED_ISSUANCE')
  assert.ok(replayCount >= 2, '合法後續報告的來源重算路徑，驗收前後都要真的呼叫')
  assert.equal(complete.bound_research_verification.postrelease_mutable_inputs[0].current_source_replay, 'PASS')
  assert.equal(JSON.parse(fs.readFileSync(path.join(jobDir, 'latest.json'))).status, 'CARDS_VERIFIED')
  assert.equal(complete.attempts, 1, '未來漏發週不必湊到兩輪才准唯驗收')
  assert.equal(modelCalls, 0)
  assert.equal(complete.last_verified_source_digest,
    crypto.createHash('sha256').update(JSON.stringify(cardSourceSnapshot(f.root, f.ep))).digest('hex'))
  const checked = await runCardJob({ ...late, check: true, verifyReviewedOnly: false })
  assert.equal(checked.status, 'ALREADY_VERIFIED',
    '唯讀檢查應讀出已驗收回執，不可退回 PRESENT_UNVERIFIED')
  assert.equal(checked.process_settlement, 'MISSED_ISSUANCE', '唯讀快路徑不可把研究漏發藏成單純圖卡完成')
  const resumed = await runCardJob({ ...late, verifyReviewedOnly: false })
  assert.equal(resumed.status, 'ALREADY_VERIFIED')
  assert.equal(resumed.process_settlement, 'MISSED_ISSUANCE', '播出後快路徑也須保留漏發狀態')
  const beforeBusy = fs.readFileSync(path.join(jobDir, 'latest.json'), 'utf8')
  assert.equal((await runCardJob({ ...late, producerBusy: () => true })).status, 'WAITING_CARD_INPUT')
  assert.equal(fs.readFileSync(path.join(jobDir, 'latest.json'), 'utf8'), beforeBusy, 'producer busy 不得沖掉已驗收回執')
  const paidReceipt = { ...JSON.parse(beforeBusy), attempts: 2, model_usage_history: [
    { attempt: 1, label: 'claude-card-production', usage_status: 'missing_receipt', duration_ms: 10, usage: null },
    { attempt: 2, label: 'claude-card-production', usage_status: 'missing_receipt', duration_ms: 10, usage: null },
  ] }
  fs.writeFileSync(path.join(jobDir, 'latest.json'), `${JSON.stringify(paidReceipt)}\n`)
  const sameDay = { ...late, now: f.options.now, verifyReviewedOnly: false }
  let resumedModelCalls = 0
  const sameDayInterrupted = await runCardJob({ ...sameDay, runner: async (_file, args) => {
    if (args.some(a => a.endsWith('check-card-qa.mjs'))) throw Error('ENOSPC simulated gate interruption')
    if (args.some(a => a.endsWith('launch-claude.sh') || a.endsWith('launch-codex.sh'))) resumedModelCalls++
    return { code: 0 }
  } })
  assert.equal(sameDayInterrupted.status, 'REVIEW_REQUIRED')
  assert.equal(sameDayInterrupted.attempts, 2, '已用完的額度不可因重驗中斷歸零')
  assert.equal(sameDayInterrupted.model_usage_history.length, 2, '已付費呼叫紀錄不得被中斷回執洗掉')
  const sameDayResumed = await runCardJob({ ...sameDay, runner: async (_file, args) => {
    if (args.some(a => a.endsWith('launch-claude.sh') || a.endsWith('launch-codex.sh'))) resumedModelCalls++
    return { code: 0 }
  } })
  assert.equal(sameDayResumed.status, 'ALREADY_VERIFIED', '同日只重跑四 gate 恢復驗收')
  assert.equal(sameDayResumed.attempts, 2)
  assert.equal(resumedModelCalls, 0, '重驗中斷不能重新購買模型輪次')
  fs.writeFileSync(path.join(jobDir, 'latest.json'), beforeBusy)
  const interrupted = await runCardJob({ ...late, runner: async (_file, args) => {
    if (args.some(a => a.endsWith('check-card-qa.mjs'))) throw Error('ENOSPC simulated gate interruption')
    return { code: 0 }
  } })
  assert.equal(interrupted.status, 'REVIEW_REQUIRED')
  assert.equal(interrupted.previously_verified, true, '重驗中斷不可說成從未驗收')
  assert.deepEqual(interrupted.effective_policy_ref, complete.effective_policy_ref,
    '已驗收回執重驗中斷仍須保留當集政策 pin')
  assert.deepEqual(interrupted.review_paths, complete.review_paths, '中斷仍保留原雙簽路徑')
  assert.equal(JSON.parse(fs.readFileSync(path.join(jobDir, 'latest.json'))).last_verified_source_digest,
    complete.last_verified_source_digest)
  assert.equal((await runCardJob({ ...late, check: true, verifyReviewedOnly: false })).status, 'REVIEW_REQUIRED')
  assert.equal((await runCardJob({ ...late, verifyReviewedOnly: false })).status, 'REVIEW_REQUIRED',
    '播出日後不得把重驗中斷通知成從未驗收')
  const halfWritten = { ...JSON.parse(beforeBusy), status: 'CHECKING_INPUT' }
  fs.writeFileSync(path.join(jobDir, 'latest.json'), `${JSON.stringify(halfWritten)}\n`)
  assert.equal((await runCardJob({ ...late, check: true, verifyReviewedOnly: false })).status, 'REVIEW_REQUIRED',
    '程序或磁碟中斷遺留 CHECKING_INPUT 時也要辨識已驗收基準')
  fs.writeFileSync(path.join(jobDir, 'latest.json'), beforeBusy)
  const failedGate = await runCardJob({ ...late, runner: async (_file, args) => ({
    code: args.some(a => a.endsWith('check-card-qa.mjs')) ? 1 : 0,
  }) })
  assert.equal(failedGate.status, 'OUTPUT_CHANGED_REVIEW_REQUIRED')
  assert.equal(JSON.parse(fs.readFileSync(path.join(jobDir, 'latest.json'))).last_verified_source_digest,
    complete.last_verified_source_digest, 'gate 失敗仍保留已驗收來源基準')
  const brokenDefinition = path.join(f.root, f.ep, 'definition-lock.json')
  fs.writeFileSync(brokenDefinition, '{')
  assert.equal((await runCardJob(late)).status, 'INPUT_BLOCKED', '快照半寫入須停止驗收')
  assert.equal(JSON.parse(fs.readFileSync(path.join(jobDir, 'latest.json'))).last_verified_source_digest,
    complete.last_verified_source_digest, '快照錯誤的 blocked 回執也不得洗掉已驗收基準')
  fs.unlinkSync(brokenDefinition)
  fs.writeFileSync(path.join(f.root, f.ep, 'editorial-thesis.md'), 'changed after verification\n')
  sign()
  assert.equal((await runCardJob({ ...late, check: true, verifyReviewedOnly: false })).status,
    'INPUT_CHANGED_REVIEW_REQUIRED', '唯讀檢查也不能掩蓋已驗收來源漂移')
  assert.equal((await runCardJob(late)).status, 'INPUT_CHANGED_REVIEW_REQUIRED', '改來源後不能靠重簽重新解鎖')
  assert.equal((await runCardJob({ ...late, verifyReviewedOnly: false })).status,
    'INPUT_CHANGED_REVIEW_REQUIRED', '正常逾時輪也要指出已驗收來源漂移，不得誤稱從未驗收')
  fs.writeFileSync(path.join(f.root, witnessPath), '{"episode":"ep59"}\n')
  sign()
  assert.equal((await runCardJob(late)).status, 'INPUT_BLOCKED', '跨集 witness 被覆寫後不能靠重簽重新解鎖')
  await assert.rejects(runCardJob({ ...late, episodeArg: 'auto' }), /明確 ep<N>/u)
})

test('standalone 圖卡 consumer 遇到 inbox 半採用 marker 不啟動 checker 或模型', async t => {
  const f = fixture(t); f.writeBrief()
  const marker = path.join(f.root, f.ep, 'cowork/inbox-transaction.json')
  for (const kind of ['regular', 'broken', 'dangling']) {
    if (kind === 'dangling') fs.symlinkSync(path.join(f.root, 'absent'), marker)
    else fs.writeFileSync(marker, kind === 'regular' ? '{}' : '{broken')
    const result = await runCardJob({ ...f.options, runner: () => assert.fail('不得消費半採用研究') })
    assert.equal(result.status, 'INBOX_TRANSACTION_BLOCKED')
    fs.unlinkSync(marker)
  }
})
test('只做一組，即使所有 stub gates exit0，總交付仍 REVIEW_REQUIRED', async t => {
  const f = fixture(t); f.writeBrief(); f.populate(['friday_carousel'])
  const commands = []
  const result = await runCardJob({ ...f.options, runner: async (file, args) => { commands.push([file, ...args]); return pass(f, file, args) } })
  assert.equal(result.status, 'REVIEW_REQUIRED')
  assert.equal(result.sets.filter(s => s.status === 'MISSING').length, 2)
  assert.ok(commands.some(c => c.some(v => v.endsWith('launch-claude.sh'))))
  assert.ok(commands.some(c => c.some(v => v.endsWith('launch-codex.sh'))))
})

test('上游 checker 延遲多個tick不耗付費額度，之後恢復仍會呼叫兩模型', async t => {
  const f = fixture(t); f.writeBrief(); f.populate()
  let blockedChecks = 0
  let firstReceipt = null
  for (let n = 0; n < 3; n++) {
    const result = await runCardJob({ ...f.options, runner: async (file, args) => {
      blockedChecks += 1
      assert.ok(args.some(a => a.includes('check-cowork-brief')))
      return { code: 1 }
    } })
    assert.equal(result.status, 'INPUT_BLOCKED')
    assert.equal(result.attempts, 0)
    assert.equal(result.unchanged_blocker, n > 0 ? true : undefined)
    assert.ok(result.input_errors.some(error => error.startsWith('schema ')))
    assert.match(result.next_action, /Code 查看 research-input-check/u)
    const checked = await runCardJob({ ...f.options, check: true })
    assert.deepEqual(checked.input_errors, result.input_errors)
    assert.equal(checked.next_action, result.next_action)
    const receipt = fs.readFileSync(path.join(f.root, 'data/card-jobs', f.ep, 'latest.json'), 'utf8')
    if (firstReceipt === null) firstReceipt = receipt
    else assert.equal(receipt, firstReceipt, 'same blocker must not rewrite receipt every tick')
  }
  assert.equal(blockedChecks, 1, 'same verified blocker must not spawn the checker again')
  // A changed brief must leave the unchanged-blocker fast path, even when the
  // test runner later reports recovery without a real production brief.
  fs.writeFileSync(path.join(f.root, f.ep, 'cowork/brief.research.json'), '{ }\n')
  const result = await runCardJob({ ...f.options, runner: async (file, args) => pass(f, file, args) })
  assert.equal(result.attempts, 1)
  assert.equal(result.status, 'CARDS_VERIFIED')
})
test('相同 brief 但綁定來源修復後，舊 INPUT_BLOCKED 不得掩蓋恢復', async t => {
  const f = fixture(t); f.writeBrief(); f.populate()
  const blocked = await runCardJob({ ...f.options, runner: async () => ({ code: 1 }) })
  assert.equal(blocked.status, 'INPUT_BLOCKED')
  fs.writeFileSync(path.join(f.root, 'card-format-system.md'), 'restored current source')
  const calls = []
  const resumed = await runCardJob({ ...f.options, runner: async (file, args) => {
    calls.push(args.join(' '))
    return pass(f, file, args)
  } })
  assert.equal(resumed.status, 'CARDS_VERIFIED')
  assert.equal(resumed.unchanged_blocker, undefined)
  assert.ok(calls.some(command => command.includes('check-cowork-brief')))
})
test('磁碟不足時不叫模型、不消耗圖卡嘗試次數', async t => {
  const f = fixture(t); f.writeBrief(); f.populate()
  const result = await runCardJob({
    ...f.options,
    diskSpace: () => ({ ok: false, min_free_bytes: 5, checks: [{ path: f.root, free_bytes: 1 }] }),
    runner: (_file, args) => args.some(a => /launch-(claude|codex)\.sh$/.test(a))
      ? assert.fail('磁碟不足不得叫模型')
      : { code: 0 },
  })
  assert.equal(result.status, 'WAITING_DISK_SPACE')
  assert.equal(result.attempts, 0)
  assert.equal(result.model_calls, 0)
  assert.equal(fs.existsSync(path.join(f.root, 'data/card-jobs', f.ep, '.worker-lock')), false)
})
test('兩個 launcher spawn 均失敗不耗模型額度，wrapper 自身非零則仍計次', async t => {
  const f = fixture(t); f.writeBrief()
  const runner = async (file, args) => args.some(a => /launch-(claude|codex)\.sh$/.test(a))
    ? { code: 127, error: 'spawn ENOENT' } : { code: 0 }
  const result = await runCardJob({ ...f.options, runner })
  assert.equal(result.status, 'LAUNCHER_UNAVAILABLE')
  assert.equal(result.attempts, 0)
})
test('同一集同時觸發時只允許一個 worker，另一個明確回報 WORKER_BUSY', async t => {
  const f = fixture(t); f.writeBrief(); f.populate()
  let release
  const barrier = new Promise(resolve => { release = resolve })
  let modelCalls = 0
  const runner = async (file, args) => {
    if (args.some(a => a.endsWith('launch-claude.sh'))) {
      modelCalls += 1
      await barrier
    }
    return pass(f, file, args)
  }
  const first = runCardJob({ ...f.options, runner })
  await new Promise(resolve => setImmediate(resolve))
  const second = await runCardJob({ ...f.options, runner: async () => assert.fail('第二個 worker 不得啟動') })
  assert.equal(second.status, 'WORKER_BUSY')
  release()
  assert.equal((await first).status, 'CARDS_VERIFIED')
  assert.equal(modelCalls, 1)
  assert.equal(fs.existsSync(path.join(f.root, 'data/card-jobs', f.ep, '.worker-lock')), false)
})
test('死掉的 worker 不會永久留下 RUNNING／WORKER_BUSY；活著的 owner 仍 fail-closed', async t => {
  const f = fixture(t); f.writeBrief(); f.populate()
  const jobDir = path.join(f.root, 'data/card-jobs', f.ep)
  fs.mkdirSync(path.join(jobDir, '.worker-lock'), { recursive: true })
  fs.writeFileSync(path.join(jobDir, '.worker-lock/owner.json'), JSON.stringify({ pid: 999999, started_at: '2026-09-18T14:43:43.007Z' }))
  fs.writeFileSync(path.join(jobDir, 'latest.json'), JSON.stringify({ episode: f.ep, status: 'RUNNING', attempts: 4 }))
  const recovered = reconcileOrphanedCardRun({ podcastDir: f.root, episode: f.ep, isAlive: () => false, now: new Date('2026-09-19T13:00:00Z') })
  assert.equal(recovered.status, 'RECOVERED')
  assert.equal(JSON.parse(fs.readFileSync(path.join(jobDir, 'latest.json'))).status, 'REVIEW_REQUIRED')
  assert.equal(fs.existsSync(path.join(jobDir, '.worker-lock')), false)

  fs.mkdirSync(path.join(jobDir, '.worker-lock'))
  fs.writeFileSync(path.join(jobDir, '.worker-lock/owner.json'), JSON.stringify({ pid: 123, started_at: '2026-09-19T13:00:00Z' }))
  assert.equal(reconcileOrphanedCardRun({ podcastDir: f.root, episode: f.ep, isAlive: () => true }).status, 'WORKER_BUSY')
  assert.equal(fs.existsSync(path.join(jobDir, '.worker-lock')), true)
})
test('--check 不會把既有 REJECT 或死掉的 RUNNING 隱藏成 PRESENT_UNVERIFIED', async t => {
  const f = fixture(t); f.writeBrief(); f.populate()
  const jobDir = path.join(f.root, 'data/card-jobs', f.ep)
  fs.mkdirSync(jobDir, { recursive: true })
  fs.writeFileSync(path.join(jobDir, 'latest.json'), JSON.stringify({ episode: f.ep, status: 'REVIEW_REQUIRED' }))
  assert.equal((await runCardJob({ ...f.options, check: true })).status, 'REVIEW_REQUIRED')
  fs.writeFileSync(path.join(jobDir, 'latest.json'), JSON.stringify({ episode: f.ep, status: 'RUNNING' }))
  assert.equal((await runCardJob({ ...f.options, check: true })).status, 'REVIEW_REQUIRED')
})
test('未知新卡role與空交付不可讓every空集合報綠', t => {
  const f = fixture(t)
  const current = loadEpisodeContract({ podcastDir: f.root, episodeArg: 'auto' })
  current.type.required_artifact_roles = ['draft', 'new_card_series']
  assert.throws(() => inspectCardSets(f.root, current), /UNKNOWN_OR_EMPTY/)
  current.type.required_artifact_roles = ['draft']
  assert.throws(() => inspectCardSets(f.root, current), /UNKNOWN_OR_EMPTY/)
})
test('原先不存在的recording binding被新建會偵測到，不能捏造錄音綁定', async t => {
  const f = fixture(t); f.writeBrief()
  const result = await runCardJob({ ...f.options, runner: async (file, args) => {
    if (args.some(a => a.endsWith('launch-claude.sh'))) fs.writeFileSync(path.join(f.root, f.ep, 'recording-binding.json'), '{}')
    return { code: 0 }
  } })
  assert.equal(result.status, 'PROTECTED_SOURCE_CHANGED')
  assert.ok(result.changed.includes('recording-binding.json'))
})
test('成功後不重呼付費模型；刪一張圖會被識別為輸出改動', async t => {
  const f = fixture(t); f.writeBrief(); f.populate()
  const result = await runCardJob({ ...f.options, runner: async (file, args) => pass(f, file, args) })
  assert.equal(result.status, 'CARDS_VERIFIED')
  const runner = async (file, args) => { assert.ok(!args.some(a => /launch-(claude|codex)\.sh$/.test(a))); return { code: 0 } }
  assert.equal((await runCardJob({ ...f.options, runner })).status, 'ALREADY_VERIFIED')
  fs.unlinkSync(path.join(f.root, f.ep, 'weekly_event_review/1.png'))
  assert.equal((await runCardJob({ ...f.options, runner })).status, 'OUTPUT_CHANGED_REVIEW_REQUIRED')
})
test('圖已存在但一個真 gate失敗，不能宣稱可用；兩輪上限不無限燒 token', async t => {
  const f = fixture(t); f.writeBrief(); f.populate()
  const runner = async (file, args) => ({ code: args.some(v => v.includes('check-card-qa')) ? 1 : 0 })
  assert.equal((await runCardJob({ ...f.options, runner })).status, 'REVIEW_REQUIRED')
  assert.equal((await runCardJob({ ...f.options, runner })).status, 'REVIEW_REQUIRED')
  assert.equal((await runCardJob({ ...f.options, runner: async (file, args) => { assert.ok(!args.some(a => /launch-/.test(a))); return { code: 0 } } })).status, 'REPAIR_REQUIRED')
})
test('兩輪模型額度耗盡後即使研究或圖卡變動也不自動買第三輪', async t => {
  const f = fixture(t); f.writeBrief(); f.populate()
  const failing = async (file, args) => ({ code: args.some(a => a.includes('check-card-qa')) ? 1 : 0 })
  assert.equal((await runCardJob({ ...f.options, runner: failing })).status, 'REVIEW_REQUIRED')
  assert.equal((await runCardJob({ ...f.options, runner: failing })).status, 'REVIEW_REQUIRED')
  fs.writeFileSync(path.join(f.root, f.ep, 'cowork/staged/research-pack.md'), 'new research after repair')
  const calls = []
  const blocked = await runCardJob({ ...f.options, runner: async (file, args) => {
    calls.push(args)
    assert.ok(!args.some(a => /launch-(claude|codex)\.sh$/.test(a)), '來源改版不得自動買第三輪')
    return { code: 0 }
  } })
  assert.equal(blocked.status, 'REPAIR_REQUIRED')
  assert.equal(blocked.attempts, 2)
  assert.match(blocked.next_action, /不自動購買第三輪/)
  assert.ok(calls.some(args => args.some(name => name.endsWith('check-cowork-brief.mjs'))))
  fs.writeFileSync(path.join(f.root, f.ep, f.carouselImage()), 'manual output revision')
  const stillBlocked = await runCardJob({ ...f.options, runner: async (file, args) => {
    assert.ok(!args.some(a => /launch-(claude|codex)\.sh$/.test(a)), '成品改版也不得自動買第三輪')
    return { code: 0 }
  } })
  assert.equal(stillBlocked.status, 'REPAIR_REQUIRED')
  assert.equal(stillBlocked.attempts, 2)
})
test('EP58 兩輪後只接受當版雙簽與四個 gate，不買第三輪；舊來源簽名無效', async t => {
  const f = fixture(t, { episode: 58 }); f.writeBrief(); f.populate()
  writeFinalizedSelection(f)
  const failing = async (file, args) => {
    const response = pass(f, file, args)
    return args.some(a => a.includes('check-card-qa')) ? { code: 1 } : response
  }
  assert.equal((await runCardJob({ ...f.options, runner: failing })).status, 'REVIEW_REQUIRED')
  assert.equal((await runCardJob({ ...f.options, runner: failing })).status, 'REVIEW_REQUIRED')
  fs.writeFileSync(path.join(f.root, f.ep, 'cowork/staged/research-pack.md'), 'changed source')
  const noModel = async (_file, args) => {
    assert.ok(!args.some(a => /launch-(claude|codex)\.sh$/.test(a)))
    return { code: 0 }
  }
  assert.equal((await runCardJob({ ...f.options, runner: noModel })).status, 'REPAIR_REQUIRED')
  const jobDir = path.join(f.root, 'data/card-jobs', f.ep)
  const subject = cardSubject(f.root, f.ep)
  const source = crypto.createHash('sha256').update(JSON.stringify(cardSourceSnapshot(f.root, f.ep))).digest('hex')
  for (const who of ['claude', 'codex']) fs.writeFileSync(path.join(jobDir, `manual-${who}-review.md`),
    `actual reviewer ${who}\nCARD_REVIEW_VERDICT: ACCEPT\nCARD_SUBJECT_SHA256: ${subject}\nCARD_SOURCE_SHA256: ${source}\n`)
  const recovered = await runCardJob({ ...f.options, runner: noModel })
  assert.equal(recovered.status, 'ALREADY_VERIFIED')
  assert.equal(recovered.attempts, 2)
  assert.ok(!recovered.steps.some(s => /claude|codex/.test(s.label)))
  fs.writeFileSync(path.join(f.root, f.ep, 'editorial-intake.preclose.json'), '{"changed":true}')
  assert.equal((await runCardJob({ ...f.options, runner: noModel })).status, 'REPAIR_REQUIRED')
})
test('成功後research改而brief不改，不能走舊NOOP；兩方需審當版', async t => {
  const f = fixture(t); f.writeBrief(); f.populate()
  const runner = async (file, args) => pass(f, file, args)
  assert.equal((await runCardJob({ ...f.options, runner })).status, 'CARDS_VERIFIED')
  fs.writeFileSync(path.join(f.root, f.ep, 'cowork/staged/research-pack.md'), 'new research')
  const changed = await runCardJob({ ...f.options, runner })
  assert.equal(changed.status, 'CARDS_VERIFIED')
  assert.equal(changed.attempts, 2)
  assert.ok(changed.steps.some(s => s.label === 'claude-card-production'))
  const sourceB = crypto.createHash('sha256').update(JSON.stringify(cardSourceSnapshot(f.root, f.ep))).digest('hex')
  assert.equal(changed.last_verified_source_digest, sourceB, '第二輪通過後已驗收來源基準須更新到 B')
  let extraModelCalls = 0
  const interrupted = await runCardJob({ ...f.options, runner: async (_file, args) => {
    if (args.some(a => a.endsWith('check-card-qa.mjs'))) throw Error('gate interrupted after source B')
    if (args.some(a => /launch-(claude|codex)\.sh$/.test(a))) extraModelCalls++
    return { code: 0 }
  } })
  assert.equal(interrupted.status, 'REVIEW_REQUIRED')
  const resumed = await runCardJob({ ...f.options, runner: async (_file, args) => {
    if (args.some(a => /launch-(claude|codex)\.sh$/.test(a))) extraModelCalls++
    return { code: 0 }
  } })
  assert.equal(resumed.status, 'ALREADY_VERIFIED', 'B 版已驗收後的中斷，不可被舊 A 基準永久卡住')
  assert.equal(resumed.attempts, 2)
  assert.equal(extraModelCalls, 0)

  const g = fixture(t); g.writeBrief(); g.populate()
  const first = await runCardJob({ ...g.options, runner: async (file, args) => pass(g, file, args) })
  assert.equal(first.status, 'CARDS_VERIFIED')
  const firstHistory = first.model_usage_history.length
  fs.writeFileSync(path.join(g.root, g.ep, 'cowork/staged/research-pack.md'), 'source B before second paid round')
  const interruptedB = await runCardJob({ ...g.options, runner: async (file, args) => {
    if (args.some(a => a.endsWith('check-card-qa.mjs'))) throw Error('gate interrupted after second paid round')
    return pass(g, file, args)
  } })
  assert.equal(interruptedB.status, 'REVIEW_REQUIRED')
  assert.equal(interruptedB.attempts, 2, 'B 輪已花的額度不能退回 A 輪的一次')
  assert.equal(interruptedB.model_usage_history.length, firstHistory + 2,
    'B 輪兩次模型呼叫不得從費用紀錄消失')
  assert.equal(productionCost(g.root, g.ep).lanes.cards.started_model_calls, firstHistory + 2)
  let afterFailureModelCalls = 0
  const blockedB = await runCardJob({ ...g.options, runner: async (_file, args) => {
    if (args.some(a => /launch-(claude|codex)\.sh$/.test(a))) afterFailureModelCalls++
    return { code: 0 }
  } })
  assert.equal(blockedB.status, 'INPUT_CHANGED_REVIEW_REQUIRED', '未驗收的 B 不能冒稱已驗收')
  assert.equal(afterFailureModelCalls, 0)
})
test('口吻稿變更不失效卡，但NOOP仍跑來源與四個gate', async t => {
  const f = fixture(t); f.writeBrief(); f.populate()
  await runCardJob({ ...f.options, runner: async (file, args) => pass(f, file, args) })
  fs.writeFileSync(path.join(f.root, f.ep, 'cowork/staged/broadcast-script.md'), 'a voice edit')
  fs.writeFileSync(path.join(f.root, f.ep, 'draft.md'), 'canonical adoption by delivery')
  const calls = []
  const result = await runCardJob({ ...f.options, runner: async (file, args) => { calls.push(args.join(' ')); return { code: 0 } } })
  assert.equal(result.status, 'ALREADY_VERIFIED')
  assert.equal(calls.length, 6)
  assert.ok(calls.every(c => !c.includes('launch-')))
})
test('舊成功後required原件改動；即使brief未改也重驗且拒絕，不耗模型', async t => {
  const f = fixture(t); f.writeBrief(); f.populate()
  fs.writeFileSync(path.join(f.root, 'raw.json'), 'original')
  fs.writeFileSync(path.join(f.root, f.ep, 'cowork/brief.research.json'), JSON.stringify({ required_inputs: [{ path: 'raw.json' }] }))
  await runCardJob({ ...f.options, runner: async (file, args) => pass(f, file, args) })
  fs.writeFileSync(path.join(f.root, 'raw.json'), 'tampered')
  const result = await runCardJob({ ...f.options, runner: async (file, args) => {
    assert.ok(args.some(a => a.includes('check-cowork-brief'))); return { code: 1 }
  } })
  assert.equal(result.status, 'INPUT_BLOCKED'); assert.equal(result.attempts, 1)
})
test('NOOP不能忽略失效gate', async t => {
  const f = fixture(t); f.writeBrief(); f.populate()
  await runCardJob({ ...f.options, runner: async (file, args) => pass(f, file, args) })
  const result = await runCardJob({ ...f.options, runner: async (file, args) => ({ code: args.some(a => a.includes('check-card-qa')) ? 1 : 0 }) })
  assert.equal(result.status, 'OUTPUT_CHANGED_REVIEW_REQUIRED')
})
test('最後Codex改圖必須Claude再確認，沒簽新版本不得交付', async t => {
  const f = fixture(t); f.writeBrief(); f.populate()
  const calls = []
  const claudeEnvs = []
  const result = await runCardJob({ ...f.options, runner: async (file, args, options) => {
    calls.push(args.join(' '))
    if (args.some(a => a.endsWith('launch-claude.sh'))) claudeEnvs.push(options.env)
    if (args.some(a => a.endsWith('launch-codex.sh'))) fs.writeFileSync(path.join(f.root, f.ep, 'weekly_event_review/1.png'), 'reviewer changed')
    if (args.some(a => a.endsWith('confirm-1.md'))) return { code: 0 } // no final signature
    return pass(f, file, args)
  } })
  assert.ok(calls.some(c => c.includes('confirm-1.md')))
  assert.deepEqual(claudeEnvs.map(env => [env.CLAUDE_MODEL, env.CLAUDE_CODE_EFFORT_LEVEL]), [
    ['claude-opus-5-5', 'medium'], ['claude-opus-5-5', 'medium'],
  ])
  assert.equal(result.status, 'REVIEW_REQUIRED')
})
test('只有stub gates綠、沒有模型原文簽核，不能CARDS_VERIFIED', async t => {
  const f = fixture(t); f.writeBrief(); f.populate()
  assert.equal((await runCardJob({ ...f.options, runner: async () => ({ code: 0 }) })).status, 'REVIEW_REQUIRED')
})
test('模型期間變更凍結來源，停止交付，不把影響歸零', async t => {
  const f = fixture(t); f.writeBrief()
  fs.writeFileSync(path.join(f.root, f.ep, 'market-pack.json'), 'original')
  const result = await runCardJob({ ...f.options, runner: async (file, args) => {
    if (args.some(a => a.endsWith('launch-claude.sh'))) fs.writeFileSync(path.join(f.root, f.ep, 'market-pack.json'), 'changed')
    return { code: 0 }
  } })
  assert.equal(result.status, 'PROTECTED_SOURCE_CHANGED')
  assert.deepEqual(result.changed, ['market-pack.json'])
})
test('審稿文字提及hash但判REJECT，不能冒充最終簽核', async t => {
  const f = fixture(t); f.writeBrief(); f.populate()
  const result = await runCardJob({ ...f.options, runner: async (file, args) => {
    const response = pass(f, file, args)
    if (args.some(a => a.endsWith('launch-codex.sh'))) {
      const p = path.join(f.root, 'data/card-jobs', f.ep, 'codex-review-1.md')
      fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace('CARD_REVIEW_VERDICT: ACCEPT', 'CARD_REVIEW_VERDICT: REJECT'))
    }
    return response
  } })
  assert.equal(result.status, 'REVIEW_REQUIRED')
})
test('gate執行期間改圖，在初驗及NOOP皆不得綠燈', async t => {
  for (const initial of [true, false]) {
    const f = fixture(t); f.writeBrief(); f.populate()
    if (!initial) assert.equal((await runCardJob({ ...f.options, runner: async (file,args) => pass(f,file,args) })).status, 'CARDS_VERIFIED')
    const result = await runCardJob({ ...f.options, runner: async (file,args) => {
      const response = pass(f,file,args)
      if (args.some(a => a.endsWith('check-card-qa.mjs'))) fs.appendFileSync(path.join(f.root, f.ep, f.carouselImage()), 'changed after signature')
      return response
    } })
    assert.equal(result.status, initial ? 'REVIEW_REQUIRED' : 'OUTPUT_CHANGED_REVIEW_REQUIRED')
  }
})
test('盤前研究跨tick變動會重審；錄音綁定出現不把卡片當作市場來源改版', async t => {
  const f = fixture(t); f.writeBrief(); f.populate()
  let models = 0
  const runner = async (file, args) => { if (file === '/bin/bash') models++; return pass(f,file,args) }
  assert.equal((await runCardJob({ ...f.options, runner })).status, 'CARDS_VERIFIED')
  const before = models
  fs.writeFileSync(path.join(f.root, f.ep, 'recording-binding.json'), '{}')
  assert.equal((await runCardJob({ ...f.options, runner })).status, 'ALREADY_VERIFIED')
  assert.equal(models, before)
  fs.writeFileSync(path.join(f.root, f.ep, 'editorial-intake.preclose.json'), '{"changed":true}')
  assert.equal((await runCardJob({ ...f.options, runner })).status, 'CARDS_VERIFIED')
  assert.ok(models > before)
})
test('本機主筆交易尚未完成，圖卡不得讀取半份研究或啟動模型', async t => {
  const f = fixture(t); f.writeBrief(); f.populate()
  fs.writeFileSync(path.join(f.root, f.ep, 'cowork/author-transaction.json'), '{}')
  const result = await runCardJob({ ...f.options, runner: async () => assert.fail('主筆期間不得出卡') })
  assert.equal(result.status, 'AUTHOR_TRANSACTION_BLOCKED')
})
test('真 OS 子程序：非零碼與逾時回傳，不把 wrapper exit冒稱成功', async t => {
  const f = fixture(t)
  const options = { cwd: f.root, log: path.join(f.root, 'child.log') }
  const failed = await runChild(process.execPath, ['-e', 'process.exit(7)'], options)
  assert.equal(failed.code, 7); assert.equal(failed.group_gone, true)
  const timedOut = await runChild(process.execPath, ['-e', 'setInterval(()=>{}, 1000)'], { ...options, timeoutMs: 50 })
  assert.equal(timedOut.code, 124); assert.equal(timedOut.group_gone, true)
})
test('直接子程序退出、孫程序仍在同一 group：不能宣稱整輪已停', async t => {
  const f = fixture(t)
  const options = { cwd: f.root, log: path.join(f.root, 'child.log'), timeoutMs: 3000, groupGraceMs: 250 }
  const code = "const {spawn}=require('node:child_process');spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'}).unref()"
  let pgid
  t.after(() => { if (pgid) try { process.kill(-pgid, 'SIGKILL') } catch {} })
  const result = await runChild(process.execPath, ['-e', code], { ...options, onSpawn: child => { pgid = child.pgid } })
  assert.equal(result.code, 0)
  assert.equal(result.pgid, pgid)
  assert.equal(result.group_gone, false)
})
test('圖卡前輪子程序尚存活時不啟動新 checker 或模型；消失後才續接', async t => {
  const f = fixture(t); f.writeBrief(); f.populate()
  let alive = true, calls = 0
  const runner = async (file, args, options) => {
    calls++
    if (calls === 1) {
      options.onSpawn({ pid: 73001, pgid: 73001 })
      return { code: 0, pid: 73001, pgid: 73001, group_gone: false }
    }
    return pass(f, file, args)
  }
  const options = { ...f.options, runner, groupAlive: () => alive }
  const first = await runCardJob(options)
  assert.equal(first.status, 'PROCESS_WAITING')
  assert.deepEqual([...first.expected_roles].sort(), [...FRIDAY_ROLES].sort())
  assert.deepEqual([...JSON.parse(fs.readFileSync(path.join(f.root, 'data/card-jobs', f.ep, 'latest.json'), 'utf8')).expected_roles].sort(),
    [...FRIDAY_ROLES].sort(), '子程序仍活時回傳的 durable receipt 也要保留完整交付母體')
  assert.deepEqual(first.active_child, { pid: 73001, pgid: 73001, label: 'research-input-check' })
  assert.equal(fs.existsSync(path.join(f.root, 'data/card-jobs', f.ep, '.worker-lock')), false)
  const before = calls
  assert.equal((await runCardJob(options)).status, 'PROCESS_WAITING')
  assert.equal(calls, before)
  alive = false
  assert.equal((await runCardJob(options)).status, 'CARDS_VERIFIED')
  assert.ok(calls > before)
})
const FRIDAY_ROLES = ['friday_carousel', 'weekly_event_review', 'weekly_taiwan_watch']
const DONE = new Set(['CARDS_VERIFIED', 'ALREADY_VERIFIED'])
test('同一組四個欄位重複引用一張圖，不得算成四張完成', async t => {
  const f = fixture(t); f.writeBrief(); f.populate()
  const manifestPath = path.join(f.root, f.ep, 'deliverables.json')
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  const oneImage = manifest.artifacts.weekly_taiwan_watch.card1
  manifest.artifacts.weekly_taiwan_watch = Object.fromEntries([1, 2, 3, 4].map(n => [`card${n}`, oneImage]))
  fs.writeFileSync(manifestPath, JSON.stringify(manifest))
  const set = inspectCardSets(f.root, loadEpisodeContract({ podcastDir: f.root, episodeArg: f.ep }))
    .find(item => item.role === 'weekly_taiwan_watch')
  assert.equal(set.images, 1)
  assert.equal(set.status, 'MISSING')
  assert.ok(set.missing.some(item => item.includes('重複宣告')))
})
test('契約漏角色或把固定卡改成動態路徑時，圖卡 consumer 不得跟著縮小交付母體', async t => {
  const variants = [
    { slot: 'fri', role: 'friday_carousel', change: 'remove' },
    { slot: 'wed', role: 'sector_board', change: 'remove' },
    { slot: 'fri', role: 'friday_carousel', change: 'dynamic' },
  ]
  for (const { slot, role, change } of variants) {
    const f = fixture(t, { slot, episode: 55 }); f.writeBrief()
    const typesPath = path.join(f.root, 'tools/episode-types.json')
    const types = JSON.parse(fs.readFileSync(typesPath, 'utf8'))
    if (change === 'remove') types.types[slot].required_artifact_roles = types.types[slot].required_artifact_roles.filter(r => r !== role)
    delete types.types[slot].manifest_artifacts[role]
    if (change === 'dynamic') types.types[slot].dynamic_manifest_artifacts[role] = { since_episode: 55 }
    fs.writeFileSync(typesPath, JSON.stringify(types))
    const contract = loadEpisodeContract({ podcastDir: f.root, episodeArg: f.ep })
    assert.throws(() => inspectCardSets(f.root, contract), new RegExp(`CARD_ROLE_CONTRACT_DRIFT.*${role}`, 'u'))
    await assert.rejects(runCardJob({ ...f.options, runner: async () => assert.fail('契約漂移前不得執行子程序') }),
      new RegExp(`CARD_ROLE_CONTRACT_DRIFT.*${role}`, 'u'))
  }
})
test('缺任一必需 role（沒做、manifest 改指別組、只宣告未落檔）都不得回報整集圖卡完成；三組齊全才完成', async t => {
  const variants = FRIDAY_ROLES.flatMap(role => [{ role, kind: 'absent' }, { role, kind: 'declared-only' }])
    .concat([{ role: 'friday_carousel', kind: 'redirect-to-other-set' }, { role: 'friday_carousel', kind: 'manifest-drift' },
      { role: 'weekly_taiwan_watch', kind: 'shared-with-other-set' }])
  for (const { role, kind } of variants) {
    const f = fixture(t); f.writeBrief()
    f.populate(FRIDAY_ROLES.filter(r => kind === 'absent' ? r !== role : true))
    const manifestPath = path.join(f.root, f.ep, 'deliverables.json')
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
    if (kind === 'declared-only') for (const p of Object.values(manifest.artifacts[role])) fs.unlinkSync(path.join(f.root, f.ep, p))
    if (kind === 'redirect-to-other-set' || kind === 'manifest-drift') {
      // manifest-drift keeps the real carousel files: the signed subject would still bind the other set.
      if (kind === 'redirect-to-other-set') for (const p of Object.values(manifest.artifacts.friday_carousel)) fs.unlinkSync(path.join(f.root, f.ep, p))
      const other = Object.values(manifest.artifacts.weekly_event_review)
      manifest.artifacts.friday_carousel = { cover: other[0], reveal: other[1], matrix: other[2], ranking: other[3] }
      fs.writeFileSync(manifestPath, JSON.stringify(manifest))
    }
    if (kind === 'shared-with-other-set') {
      manifest.artifacts.weekly_taiwan_watch = { ...manifest.artifacts.weekly_event_review }
      fs.writeFileSync(manifestPath, JSON.stringify(manifest))
    }
    const filesGone = ['absent', 'declared-only', 'redirect-to-other-set'].includes(kind)
    const label = `${role}/${kind}`
    const set = inspectCardSets(f.root, loadEpisodeContract({ podcastDir: f.root, episodeArg: 'auto' })).find(s => s.role === role)
    assert.equal(set.status, 'MISSING', label)
    if (filesGone) assert.equal(set.images, 0, `${label}：images 只數實際存在的圖`)
    assert.ok(set.missing.length > 0, `${label}：缺件清單不得為空`)
    const run = await runCardJob({ ...f.options, runner: async (file, args) => pass(f, file, args) })
    assert.ok(!DONE.has(run.status), `${label}：主路徑不得完成，實得 ${run.status}`)
    const checked = await runCardJob({ ...f.options, check: true })
    assert.notEqual(checked.status, 'PRESENT_UNVERIFIED', label)
    const notice = classifyLaneResult('cards', run)
    assert.equal(notice.kind, 'blocked', label)
    assert.ok(notice.missing.some(m => m.startsWith(`${set.label} ${filesGone ? 0 : 4}/4`)), `${label}：通知要點名缺的那組`)
    // A stale success receipt must not be announced as done while a set is missing.
    assert.equal(classifyLaneResult('cards', { ...run, status: 'CARDS_VERIFIED' }).kind, 'blocked', label)
    // Budget exhausted + both manual signatures on current bytes: still not done.
    const failing = async (file, args) => (args.some(a => a.includes('check-card-qa')) ? { code: 1 } : pass(f, file, args))
    await runCardJob({ ...f.options, runner: failing })
    const jobDir = path.join(f.root, 'data/card-jobs', f.ep)
    for (const who of ['claude', 'codex']) fs.writeFileSync(path.join(jobDir, `manual-${who}-review.md`),
      `actual reviewer ${who}\nCARD_REVIEW_VERDICT: ACCEPT\nCARD_SUBJECT_SHA256: ${cardSubject(f.root, f.ep)}\n`)
    const manual = await runCardJob({ ...f.options, runner: async (file, args) => {
      assert.ok(!args.some(a => /launch-(claude|codex)\.sh$/.test(a)), `${label}：不得買第三輪`)
      return { code: 0 }
    } })
    assert.ok(!DONE.has(manual.status), `${label}：人工雙簽路徑不得完成，實得 ${manual.status}`)
  }
  const ok = fixture(t); ok.writeBrief(); ok.populate()
  const complete = await runCardJob({ ...ok.options, runner: async (file, args) => pass(ok, file, args) })
  assert.equal(complete.status, 'CARDS_VERIFIED')
  assert.deepEqual(complete.sets.map(s => [s.role, s.status, s.images]).sort(), FRIDAY_ROLES.map(r => [r, 'PRESENT_UNVERIFIED', 4]).sort())
  assert.equal(classifyLaneResult('cards', complete).kind, 'done')
  assert.equal((await runCardJob({ ...ok.options, check: true })).status, 'ALREADY_VERIFIED')
  fs.unlinkSync(path.join(ok.root, ok.ep, ok.carouselImage()))
  const noop = await runCardJob({ ...ok.options, runner: async (file, args) => pass(ok, file, args) })
  assert.ok(!DONE.has(noop.status), '完成後少一張下週族群圖，不得沿用舊完成')
})
test('週五掃描未定案時，第一輪只做其他缺件，最後一輪不花掉；定案後接續', async t => {
  const f = fixture(t); f.writeBrief(); f.populate(['weekly_event_review'])
  const models = []
  const counting = async (file, args) => {
    if (args.some(a => /launch-(claude|codex)\.sh$/.test(a))) models.push(args.at(-1))
    return pass(f, file, args)
  }
  const first = await runCardJob({ ...f.options, runner: counting })
  assert.equal(first.status, 'REVIEW_REQUIRED')
  assert.equal(first.attempts, 1)
  assert.equal(models.length, 2)
  const prompt = fs.readFileSync(path.join(f.root, 'data/card-jobs', f.ep, 'producer-1.md'), 'utf8')
  assert.match(prompt, /第一輪只做有資料的缺件：weekly_taiwan_watch/u)
  assert.match(prompt, /friday_carousel 缺 biaotai-scan\.json、selection-finalization\.json，這輪不得繪製/u)
  assert.match(prompt, /事件公布時間若晚於卡面要做決策的截止時間，不得寫成該決策的原因/u)
  assert.match(prompt, /大盤外資總額只代表總體風險，不替單一產業的買盤和獲利下結論/u)
  assert.match(prompt, /封面先找出當期兩項已驗事實的矛盾/u)
  assert.doesNotMatch(prompt, /完成所有 scope|三組全部列入 manifest/u)
  fs.writeFileSync(path.join(f.root, f.ep, 'biaotai-scan.json'), '{"first_pass_only":true}')
  for (let tick = 0; tick < 2; tick++) {
    const waiting = await runCardJob({ ...f.options, runner: counting })
    assert.equal(waiting.status, 'WAITING_CARD_INPUT')
    assert.equal(waiting.attempts, 1, '等待不消耗額度')
    assert.equal(waiting.model_calls, 0)
    assert.deepEqual(waiting.waiting_inputs, [{ role: 'friday_carousel', label: '下週族群表態', missing: [`${f.ep}/selection-finalization.json`] }])
    assert.match(waiting.next_action, /\/bin\/bash tools\/podcast-release-trigger\.sh（同一把 producer lock）/u)
  }
  assert.equal(models.length, 2, '等待期間沒有模型呼叫')
  const checked = await runCardJob({ ...f.options, check: true })
  assert.equal(checked.status, 'WAITING_CARD_INPUT')
  const latest = JSON.parse(fs.readFileSync(path.join(f.root, 'data/card-jobs', f.ep, 'latest.json'), 'utf8'))
  const notice = classifyLaneResult('cards', latest)
  assert.equal(notice.kind, 'blocked')
  assert.ok(notice.missing.includes('下週族群表態 0/4 張'))
  assert.ok(notice.missing.includes(`${f.ep}/selection-finalization.json`))
  assert.equal(tickExitCode({ cards: latest }, { cards: true }), 4)
  assert.equal(tickExitCode({ cards: latest }, { cards: false }), 3)
  fs.writeFileSync(path.join(f.root, f.ep, 'selection-finalization.json'), '{"finalized":true}')
  f.populate()
  const second = await runCardJob({ ...f.options, runner: counting })
  assert.equal(second.attempts, 2)
  assert.equal(models.length, 4)
  assert.equal(second.status, 'CARDS_VERIFIED')
})
test('第一輪只剩缺掃描的族群圖時，不呼叫模型也不扣額度', async t => {
  const f = fixture(t); f.writeBrief(); f.populate(['weekly_event_review', 'weekly_taiwan_watch'])
  const waiting = await runCardJob({ ...f.options, runner: async (file, args) => {
    if (args.some(a => /launch-(claude|codex)\.sh$/.test(a))) assert.fail('缺正式掃描不得呼叫模型')
    return { code: 0 }
  } })
  assert.equal(waiting.status, 'WAITING_CARD_INPUT')
  assert.equal(waiting.attempts, 0)
  assert.equal(waiting.model_calls, 0)
})
test('EP58+ finalization 檔案都在但 SHA 漂移，圖卡不得買模型輪次', async t => {
  const f = fixture(t, { episode: 58 }); f.writeBrief(); f.populate(['weekly_event_review', 'weekly_taiwan_watch'])
  const dir = path.join(f.root, f.ep)
  writeFinalizedSelection(f)
  assert.equal(fridayFinalizationInputError(f.root, f.ep), null, '同一組 exact bytes 應可供圖卡使用')
  fs.writeFileSync(path.join(dir, 'biaotai-scan.json'), JSON.stringify({ selection_preflight: { gate: 'PASS' }, corrected: true }))
  assert.match(fridayFinalizationInputError(f.root, f.ep), /scan_sha256.*實際 bytes 不同/u)
  const result = await runCardJob({ ...f.options, runner: async (_file, args) => {
    if (args.some(arg => /launch-(claude|codex)\.sh$/.test(arg))) assert.fail('SHA 漂移不得叫模型')
    return { code: 0 }
  } })
  assert.equal(result.status, 'WAITING_CARD_INPUT')
  assert.equal(result.attempts, 0)
  assert.equal(result.model_calls, 0)
  assert.match(result.next_action, /scan_sha256/u)
})
test('EP58+ 四張草稿已在但 Q1 正式 issuance／漏發處置皆缺，不能算完整也不能買模型', async t => {
  const f = fixture(t, { episode: 58 }); f.writeBrief(); f.populate()
  writeFinalizedSelection(f)
  fs.unlinkSync(path.join(f.root, f.ep, 'research-mainline-shadow-issuance.json'))
  const set = inspectCardSets(f.root, loadEpisodeContract({ podcastDir: f.root, episodeArg: f.ep }))
    .find(item => item.role === 'friday_carousel')
  assert.equal(set.images, 4)
  assert.equal(set.status, 'MISSING')
  assert.match(set.input_missing.join(' '), /research-mainline-shadow-issuance/u)
  const result = await runCardJob({ ...f.options, runner: async (_file, args) => {
    if (args.some(arg => /launch-(claude|codex)\.sh$/.test(arg))) assert.fail('Q1 權威未發行不得叫模型')
    return { code: 0 }
  } })
  assert.equal(result.status, 'WAITING_CARD_INPUT')
  assert.equal(result.model_calls, 0)
  assert.equal(result.attempts, 0)
  const jobDir = path.join(f.root, 'data/card-jobs', f.ep)
  fs.writeFileSync(path.join(jobDir, 'latest.json'), JSON.stringify({ status: 'REPAIR_REQUIRED', next_action: '舊退件仍在', attempts: 2 }))
  const checked = await runCardJob({ ...f.options, check: true })
  assert.equal(checked.status, 'WAITING_CARD_INPUT')
  assert.equal(checked.prior_status, 'REPAIR_REQUIRED')
  assert.equal(checked.sets.find(item => item.role === 'friday_carousel').images, 4)
})
test('--check：已登記漏發不能繼續報等來源，也不能把四張草稿當已驗收', async t => {
  const f = fixture(t, { episode: 58 }); f.writeBrief(); f.populate()
  writeFinalizedSelection(f)
  const { raw } = writeMissedSettlement(f)
  const settlementFile = path.join(f.root, f.ep, 'research-mainline-shadow-settlement.json')
  const jobDir = path.join(f.root, 'data/card-jobs', f.ep)
  fs.mkdirSync(jobDir, { recursive: true })
  fs.writeFileSync(path.join(jobDir, 'latest.json'), JSON.stringify({ status: 'WAITING_CARD_INPUT',
    next_action: '舊訊息：來源仍缺', attempts: 2 }))
  const readyToReview = await runCardJob({ ...f.options, check: true })
  assert.equal(readyToReview.status, 'REVIEW_REQUIRED')
  assert.equal(readyToReview.process_settlement, 'MISSED_ISSUANCE')
  const strayIssuance = path.join(f.root, f.ep, 'research-mainline-shadow-issuance.json')
  fs.writeFileSync(strayIssuance, '{"status":"STRAY_NOT_INDEXED"}\n')
  assert.equal((await runCardJob({ ...f.options, check: true })).status, 'INPUT_BLOCKED',
    'stray issuance 與漏發互斥，不能只看 settlement 在不在')
  fs.unlinkSync(strayIssuance)
  assert.match(readyToReview.next_action, /不是事前 CASH.*不得宣稱已可發布/u)
  assert.equal(classifyLaneResult('cards', readyToReview).kind, 'blocked')
  fs.appendFileSync(settlementFile, '\n')
  const drift = await runCardJob({ ...f.options, check: true })
  assert.equal(drift.status, 'INPUT_BLOCKED')
  assert.match(drift.input_errors.join(' '), /sha256 與 current bytes 不一致/u)
  fs.writeFileSync(settlementFile, raw)
  fs.unlinkSync(path.join(f.root, f.ep, f.carouselImage()))
  const unfinished = await runCardJob({ ...f.options, check: true })
  assert.equal(unfinished.status, 'REPAIR_REQUIRED')
  assert.match(unfinished.next_action, /補齊各組卡面/u)
  const normal = fixture(t, { episode: 58 }); normal.writeBrief(); normal.populate()
  writeFinalizedSelection(normal)
  writeMissedSettlement(normal)
  const scheduled = await runCardJob({ ...normal.options, runner: async (file, args) => pass(normal, file, args) })
  assert.equal(scheduled.status, 'CARDS_VERIFIED')
  assert.equal(scheduled.process_settlement, 'MISSED_ISSUANCE', '正常 worker 也要帶正式結算，不限人工補驗')
  assert.equal(classifyLaneResult('cards', scheduled).status, 'CARDS_VERIFIED_MAINLINE_MISSED')
})
test('EP58 只因 Firstory 發布對帳與後續建號，不把已簽圖卡誤報來源漂移', async t => {
  const f = fixture(t, { episode: 58 }); f.writeBrief(); f.populate()
  writeFinalizedSelection(f)
  writeMissedSettlement(f)
  const registryPath = path.join(f.root, 'episode-registry.json')
  const registry = JSON.parse(fs.readFileSync(registryPath, 'utf8'))
  fs.writeFileSync(registryPath, `${JSON.stringify(registry, null, 2)}\n`)
  const registryBytes = fs.readFileSync(registryPath)
  fs.writeFileSync(path.join(f.root, f.ep, 'cowork/brief.research.json'), JSON.stringify({
    required_inputs: [{ role: 'episode_registry', path: 'episode-registry.json',
      sha256: crypto.createHash('sha256').update(registryBytes).digest('hex'), bytes: registryBytes.length }],
  }))
  const verified = await runCardJob({ ...f.options, runner: async (file, args) => pass(f, file, args) })
  assert.equal(verified.status, 'CARDS_VERIFIED')
  registry.episodes.ep58.status = 'published'
  registry.active_episode = 'ep59'
  registry.episodes.ep59 = { episode: 59, air_date: '2026-09-30', weekday: 'wed', slot_type: 'wed',
    status: 'in_production', previous_published_episode: 'ep58', exception: null }
  fs.writeFileSync(registryPath, `${JSON.stringify(registry, null, 2)}\n`)
  const later = { ...f.options, episodeArg: 'ep58', now: new Date('2026-09-26T10:00:00+08:00') }
  assert.equal((await runCardJob({ ...later, check: true })).status, 'ALREADY_VERIFIED')
  assert.equal((await runCardJob(later)).status, 'ALREADY_VERIFIED')
  registry.episodes.ep58.previous_published_episode = 'ep56'
  fs.writeFileSync(registryPath, `${JSON.stringify(registry, null, 2)}\n`)
  assert.equal((await runCardJob({ ...later, check: true })).status, 'INPUT_CHANGED_REVIEW_REQUIRED',
    '已綁前集被改不得冒充只做發布對帳')
})
test('EP59 起卡片來源只綁當集以前的 registry，不因下集建號或本集上架失效', t => {
  const f = fixture(t, { episode: 59, slot: 'wed' }); f.writeBrief()
  const registryPath = path.join(f.root, 'episode-registry.json')
  const registry = JSON.parse(fs.readFileSync(registryPath, 'utf8'))
  fs.writeFileSync(path.join(f.root, f.ep, 'cowork/brief.research.json'), JSON.stringify({
    required_inputs: [{ role: 'episode_registry', path: 'episode-registry.json' }],
  }))
  const before = cardSourceSnapshot(f.root, f.ep)['episode-registry.json']
  registry.episodes.ep59.status = 'published'
  registry.active_episode = 'ep60'
  registry.episodes.ep60 = { episode: 60, air_date: '2026-10-02', weekday: 'fri', slot_type: 'fri',
    status: 'in_production', previous_published_episode: 'ep59', exception: null }
  fs.writeFileSync(registryPath, JSON.stringify(registry))
  assert.equal(cardSourceSnapshot(f.root, f.ep)['episode-registry.json'], before)
  registry.episodes.ep59.previous_published_episode = 'ep56'
  fs.writeFileSync(registryPath, JSON.stringify(registry))
  assert.notEqual(cardSourceSnapshot(f.root, f.ep)['episode-registry.json'], before)
})
test('EP58+ 缺 finalization 時仍先做獨立兩組卡，不把整輪卡住', async t => {
  const f = fixture(t, { episode: 58 }); f.writeBrief(); f.populate(['weekly_event_review'])
  const called = []
  const result = await runCardJob({ ...f.options, runner: async (file, args) => {
    if (args.some(arg => /launch-(claude|codex)\.sh$/.test(arg))) called.push(args.at(-1))
    return pass(f, file, args)
  } })
  assert.equal(result.status, 'REVIEW_REQUIRED')
  assert.equal(result.attempts, 1)
  assert.equal(called.length, 2, '已有來源的其他兩組仍可作業')
  assert.match(fs.readFileSync(path.join(f.root, 'data/card-jobs', f.ep, 'producer-1.md'), 'utf8'), /只做有資料的缺件/u)
})
test('通知不能在交付清單缺失時把 CARDS_VERIFIED 當完成', () => {
  const notice = classifyLaneResult('cards', { episode: 'ep58', status: 'CARDS_VERIFIED' })
  assert.equal(notice.kind, 'blocked')
  assert.ok(notice.missing.includes('圖卡交付清單缺失'))
  const missingExpectedRoles = classifyLaneResult('cards', { episode: 'ep60', status: 'CARDS_VERIFIED',
    sets: [{ role: 'weekly_taiwan_watch', status: 'PRESENT_UNVERIFIED', images: 4, required_images: 4 }] })
  assert.equal(missingExpectedRoles.kind, 'blocked', '少 expected_roles 時不能靠部分卡面冒稱全組完成')
  assert.ok(missingExpectedRoles.missing.includes('圖卡預期交付清單缺失'))
  const truncated = classifyLaneResult('cards', { episode: 'ep58', status: 'CARDS_VERIFIED',
    expected_roles: ['friday_carousel', 'weekly_taiwan_watch', 'weekly_event_review'],
    sets: [{ role: 'weekly_taiwan_watch', status: 'PRESENT_UNVERIFIED', images: 4, required_images: 4 },
      { role: 'weekly_event_review', status: 'PRESENT_UNVERIFIED', images: 4, required_images: 4 }] })
  assert.equal(truncated.kind, 'blocked')
  assert.ok(truncated.missing.includes('下週族群表態 未列入圖卡交付清單'))
  const truncatedClaim = classifyLaneResult('cards', { episode: 'ep60', air_date: '2026-10-02', status: 'CARDS_VERIFIED',
    expected_roles: ['weekly_taiwan_watch', 'weekly_event_review'],
    sets: [{ role: 'weekly_taiwan_watch', status: 'PRESENT_UNVERIFIED', images: 4, required_images: 4 },
      { role: 'weekly_event_review', status: 'PRESENT_UNVERIFIED', images: 4, required_images: 4 }] })
  assert.equal(truncatedClaim.kind, 'blocked', 'worker 與 inventory 同時漏下週族群表態仍須由日期契約攔下')
  assert.ok(truncatedClaim.missing.includes('下週族群表態 未列入預期交付清單'))
  const noDate = classifyLaneResult('cards', { episode: 'ep60', status: 'CARDS_VERIFIED',
    expected_roles: ['weekly_taiwan_watch', 'weekly_event_review'],
    sets: [{ role: 'weekly_taiwan_watch', status: 'PRESENT_UNVERIFIED', images: 4, required_images: 4 },
      { role: 'weekly_event_review', status: 'PRESENT_UNVERIFIED', images: 4, required_images: 4 }] })
  assert.equal(noDate.kind, 'blocked', '缺播出日就不能略過獨立的固定圖卡清單')
  assert.ok(noDate.missing.includes('圖卡播出日缺失'))
  const duplicate = classifyLaneResult('cards', { episode: 'ep60', status: 'CARDS_VERIFIED',
    expected_roles: ['friday_carousel'], sets: [
      { role: 'friday_carousel', status: 'PRESENT_UNVERIFIED', images: 4, required_images: 4 },
      { role: 'friday_carousel', status: 'PRESENT_UNVERIFIED', images: 4, required_images: 4 },
    ] })
  assert.equal(duplicate.kind, 'blocked')
  assert.ok(duplicate.missing.includes('圖卡交付清單有重複角色'))
})
test('有登記例外的週五集在週四播出，通知仍要求週五三組固定卡', () => {
  const roles = ['friday_carousel', 'weekly_taiwan_watch', 'weekly_event_review']
  const base = { episode: 'ep60', air_date: '2026-10-01', slot_type: 'fri', exception: { reason: '改期' },
    status: 'CARDS_VERIFIED', expected_roles: roles,
    sets: roles.map(role => ({ role, status: 'PRESENT_UNVERIFIED', images: 4, required_images: 4 })) }
  assert.equal(classifyLaneResult('cards', base).kind, 'done')
  const missing = classifyLaneResult('cards', { ...base, expected_roles: roles.slice(1), sets: base.sets.slice(1) })
  assert.equal(missing.kind, 'blocked')
  assert.ok(missing.missing.includes('下週族群表態 未列入預期交付清單'))
  assert.equal(classifyLaneResult('cards', { ...base, exception: null }).kind, 'blocked', '無例外裁決不得跨星期')
})
test('通知不接受角色齊全卻少圖、少來源的假 CARDS_VERIFIED', () => {
  const roles = ['friday_carousel', 'weekly_taiwan_watch', 'weekly_event_review']
  const base = { episode: 'ep60', air_date: '2026-10-02', slot_type: 'fri', status: 'CARDS_VERIFIED',
    expected_roles: roles,
    sets: roles.map(role => ({ role, status: 'PRESENT_UNVERIFIED', images: 4, required_images: 4, missing: [] })) }
  assert.equal(classifyLaneResult('cards', base).kind, 'done')
  const short = classifyLaneResult('cards', { ...base, sets: base.sets.map(set => set.role === 'friday_carousel'
    ? { ...set, images: 0 } : set) })
  assert.equal(short.kind, 'blocked')
  assert.match(short.missing.join(' '), /下週族群表態.*0\/4/u)
  const disguised = classifyLaneResult('cards', { ...base, sets: base.sets.map(set => set.role === 'friday_carousel'
    ? { ...set, required_images: 0, input_missing: ['正式發行'] } : set) })
  assert.equal(disguised.kind, 'blocked')
  assert.match(disguised.missing.join(' '), /下週族群表態/u)
})
test('release 持有 producer lock 時不呼叫圖卡模型、不卡住下輪額度', async t => {
  const f = fixture(t); f.writeBrief(); f.populate(['weekly_event_review', 'weekly_taiwan_watch'])
  fs.writeFileSync(path.join(f.root, f.ep, 'biaotai-scan.json'), '{}')
  fs.writeFileSync(path.join(f.root, f.ep, 'selection-finalization.json'), '{}')
  const result = await runCardJob({ ...f.options, producerBusy: () => true, runner: async (file, args) => {
    if (args.some(a => /launch-(claude|codex)\.sh$/.test(a))) assert.fail('release 未提交不得叫模型')
    return { code: 0 }
  } })
  assert.equal(result.status, 'WAITING_CARD_INPUT')
  assert.equal(result.attempts, 0)
  assert.equal(result.model_calls, 0)
  assert.match(result.next_action, /producer lock/u)
})
test('release lock probe 使用 -k 保存同一鎖檔；非零碼 fail closed', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'card-lock-probe-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.mkdirSync(path.join(root, '.tmp/post-close'), { recursive: true })
  fs.writeFileSync(path.join(root, '.tmp/post-close/producer.lock'), '')
  if (process.platform !== 'darwin') return
  const calls = []
  const probe = (_bin, args) => { calls.push(args); return { status: 75 } }
  assert.equal(releaseProducerBusy(root, probe), true)
  assert.deepEqual(calls[0].slice(0, 5), ['-s', '-n', '-k', '-t', '0'])
  assert.equal(releaseProducerBusy(root, () => ({ status: 0 })), false)
})
test('release 在來源檢查期間回滾 finalization：不花最後一輪付費額度', async t => {
  const f = fixture(t); f.writeBrief(); f.populate(['weekly_event_review', 'weekly_taiwan_watch'])
  fs.writeFileSync(path.join(f.root, f.ep, 'biaotai-scan.json'), '{}')
  const marker = path.join(f.root, f.ep, 'selection-finalization.json')
  fs.writeFileSync(marker, '{}')
  const jobDir = path.join(f.root, 'data/card-jobs', f.ep)
  fs.mkdirSync(jobDir, { recursive: true })
  fs.writeFileSync(path.join(jobDir, 'latest.json'), JSON.stringify({ episode: f.ep, status: 'REVIEW_REQUIRED', attempts: 1 }))
  let removed = false
  const result = await runCardJob({ ...f.options, producerBusy: () => false, runner: async (_file, args) => {
    if (args.some(a => /launch-(claude|codex)\.sh$/.test(a))) assert.fail('來源回滾不得呼叫模型')
    if (!removed && args.some(a => a.includes('check-cowork-brief.mjs'))) { fs.unlinkSync(marker); removed = true }
    return { code: 0 }
  } })
  assert.equal(removed, true)
  assert.equal(result.status, 'WAITING_CARD_INPUT')
  assert.equal(result.attempts, 1)
  assert.equal(result.model_calls, 0)
  assert.match(result.next_action, /上游原料在來源檢查與圖卡啟動之間改版或回滾/u)
})
test('真 macOS lockf 持有 producer lock 時圖卡探針回 busy，放開後回 free', async t => {
  if (process.platform !== 'darwin') return
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'card-lock-real-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const dir = path.join(root, '.tmp/post-close')
  fs.mkdirSync(dir, { recursive: true })
  const lock = path.join(dir, 'producer.lock')
  fs.writeFileSync(lock, '')
  const holder = spawn('/usr/bin/lockf', ['-s', '-k', '-t', '0', lock, '/bin/sleep', '1'], { stdio: 'ignore' })
  await new Promise(resolve => setTimeout(resolve, 100))
  assert.equal(releaseProducerBusy(root), true)
  await new Promise((resolve, reject) => { holder.once('exit', resolve); holder.once('error', reject) })
  assert.equal(releaseProducerBusy(root), false)
  assert.equal(fs.existsSync(lock), true, '-k 不得刪鎖檔')
})
test('第一輪不因週五掃描未定案而停；已做完的下週族群圖不等上游檔', async t => {
  const f = fixture(t); f.writeBrief(); f.populate()
  let models = 0
  const runner = async (file, args) => {
    if (args.some(a => /launch-(claude|codex)\.sh$/.test(a))) models += 1
    return args.some(a => a.includes('check-card-qa')) ? { code: 1 } : pass(f, file, args)
  }
  assert.equal((await runCardJob({ ...f.options, runner })).attempts, 1)
  const second = await runCardJob({ ...f.options, runner })
  assert.equal(second.attempts, 2, '整組已存在時照常用第二輪修卡')
  assert.equal(models, 4)
})
test('週三固定路徑含 {window_end}：合法實例算齊，改名或指向別處不算', async t => {
  const f = fixture(t, { slot: 'wed', episode: 57 }); f.writeBrief()
  const write = (artifacts) => {
    for (const p of Object.values(artifacts)) {
      fs.mkdirSync(path.dirname(path.join(f.root, f.ep, p)), { recursive: true })
      fs.writeFileSync(path.join(f.root, f.ep, p), 'fixture-not-real-image')
    }
    fs.writeFileSync(path.join(f.root, f.ep, 'deliverables.json'), JSON.stringify({ artifacts }))
  }
  const legal = { weekly_scorecard: '每週對帳單/EP57-每週對帳單-2026-09-15.jpg', sector_board: '本週族群榜/EP57-本週族群榜-2026-09-16.jpg' }
  write(legal)
  const sets = () => inspectCardSets(f.root, loadEpisodeContract({ podcastDir: f.root, episodeArg: 'auto' }))
  assert.deepEqual(sets().map(s => [s.role, s.status, s.images]), [['weekly_scorecard', 'PRESENT_UNVERIFIED', 1], ['sector_board', 'PRESENT_UNVERIFIED', 1]])
  const complete = await runCardJob({ ...f.options, runner: async (file, args) => pass(f, file, args) })
  assert.equal(complete.status, 'CARDS_VERIFIED')
  const wedProducerBrief = fs.readFileSync(path.join(f.root, 'data/card-jobs', f.ep, 'producer-1.md'), 'utf8')
  assert.match(wedProducerBrief, /本集 2 組全部列入 manifest/u)
  assert.doesNotMatch(wedProducerBrief, /週五卡先完整讀|Q1 只能投影正式 research-mainline issuance/u)
  write({ ...legal, weekly_scorecard: '每週對帳單/EP57-每週對帳單-latest.jpg' })
  const renamed = sets().find(s => s.role === 'weekly_scorecard')
  assert.equal(renamed.status, 'MISSING')
  assert.ok(renamed.missing.some(m => m.includes('與 episode contract 固定路徑不符')))
  write({ ...legal, sector_board: legal.weekly_scorecard })
  assert.equal(sets().find(s => s.role === 'sector_board').status, 'MISSING')
})
// EP60+ Friday release producer wiring. The producer itself is exercised for
// real against an EP60 fixture outside this unit file; here the runner order,
// the fail-closed branches and the re-baselined signatures are pinned.
function writePromotedAudienceBrief(f) {
  const n = Number(f.ep.slice(2))
  fs.writeFileSync(path.join(f.root, 'audience-and-tone.md'), '# Audience\n> **CANONICAL · v1.2 · fixture**\n')
  fs.writeFileSync(path.join(f.root, 'voice-profile-奎叔.md'), '# Voice\n')
  fs.writeFileSync(path.join(f.root, 'card-format-system.md'), '# Cards\n')
  const brief = {
    schema_version: 'audience-brief/v1', episode: `EP${n}`,
    audience_version: readCanonicalAudienceVersion(f.root, n), canonical_refs: currentCanonicalRefs(f.root, n),
    primary_entry_state: 'newcomer', secondary_entry_state: 'loyal', planned_outputs: ['podcast', 'carousel'],
    carousel_scopes: [{ scope: '下週族群風向', audience_binding: 'episode' }],
    content_job_primary: '交付判讀', content_job_secondary: ['定位'],
    named_subject: '當期具名主角', current_conflict: '兩項已驗事實方向相反',
    one_sentence_answer: '先比較當期證據，再選下一個驗證點。',
    minimum_context_for_newcomer: '這是當集正式追蹤的產業。',
    evidence: [{ claim: '當期觀察一', source: `${f.ep}/cowork/staged/research-pack.md` },
      { claim: '當期觀察二', source: `${f.ep}/cowork/staged/research-pack.md` }],
    stock_or_financial_payoff: '把強弱差異接回可核對的財務結果。',
    next_public_checkpoint: '下次公司公告後檢查判斷。',
    conditional_topics: {
      performance: { applies: false, not_applicable_reason: '沒有公開績效主張。', denominator: null,
        basis: null, tracking_vs_holdings_boundary: null },
      valuation: { applies: false, not_applicable_reason: '本集不作估值判斷。', as_of: null,
        method_by_subject: null, financial_quality_check: null, post_snapshot_evidence: null },
    },
    audience_evidence: { observed_facts: ['有當期正式研究包。'], inferences: ['新觀眾需要比較脈絡。'],
      unknowns: ['後續財務結果未知。'], forbidden_inferences: ['不能把觀察當保證。'] },
    measurement: { hypothesis: '當期比較能使判斷較易理解。', primary_metric: '讀者能否指出下一個驗證點。' },
  }
  const bytes = Buffer.from(JSON.stringify(brief))
  fs.writeFileSync(path.join(f.root, f.ep, 'audience-brief.json'), bytes)
  fs.mkdirSync(path.join(f.root, f.ep, 'cowork/staged'), { recursive: true })
  fs.writeFileSync(path.join(f.root, f.ep, 'cowork/staged/audience-brief.json'), bytes)
  const digest = crypto.createHash('sha256').update(bytes).digest('hex')
  fs.writeFileSync(path.join(f.root, f.ep, 'cowork/audience-brief-promotion.json'), JSON.stringify({
    schema_version: 'audience-brief-promotion/v1', episode: f.ep, promoted_at: '2026-09-16T07:00:00Z',
    staged: { path: `${f.ep}/cowork/staged/audience-brief.json`, sha256: digest, bytes: bytes.length },
    canonical: { path: `${f.ep}/audience-brief.json`, sha256: digest, bytes: bytes.length },
    producer: { lane: 'run-podcast-author-job', phase: 'research', attempt: 1 },
    gates: { recording_markers: 'absent', research_brief_check: { before: 'PASS', after: 'PASS' } },
  }))
}
function ep60Round(t) {
  const f = fixture(t, { episode: 60 }); f.writeBrief(); f.populate(); writeFinalizedSelection(f); writePromotedAudienceBrief(f)
  const jobDir = path.join(f.root, 'data/card-jobs', f.ep)
  const labels = []
  const source = () => crypto.createHash('sha256').update(JSON.stringify(cardSourceSnapshot(f.root, f.ep))).digest('hex')
  const signDraft = (file, verdict = 'ACCEPT') => fs.writeFileSync(file, `fixture draft signer\nCARD_REVIEW_VERDICT: ${verdict}\nCARD_SUBJECT_SHA256: ${cardSubject(f.root, f.ep)}\nCARD_SOURCE_SHA256: ${source()}\nCARD_DRAFT_PROJECTION_SHA256: ${draftProjectionDigest(f.root, f.ep)}`)
  // Post-promotion re-attestation stand-ins: the rebind stages the Friday process
  // scope, the preview prints the named transition subject, the record appends
  // the reviewed scope_extension. The attestation signs all three bindings.
  const SCOPE_SUBJECT = 'a'.repeat(64)
  const processReceipt = path.join(f.root, f.ep, 'card-process-receipt.json')
  const canonicalValue = v => Array.isArray(v) ? v.map(canonicalValue)
    : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canonicalValue(v[k])])) : v
  const processDigest = () => crypto.createHash('sha256').update(JSON.stringify(canonicalValue(
    JSON.parse(fs.readFileSync(processReceipt, 'utf8')).reviews.find(r => r.scope === '下週族群風向')))).digest('hex')
  const signAttest = (file, verdict = 'ACCEPT', override = {}) => {
    const who = /claude-/u.test(path.basename(file)) ? 'Claude' : 'Codex'
    const lines = { CARD_REVIEW_VERDICT: verdict, CARD_SUBJECT_SHA256: cardSubject(f.root, f.ep), CARD_SOURCE_SHA256: source(),
      CARD_PROCESS_RELEASE_SHA256: processDigest(), SCOPE_EXTENSION_REVIEW: 'v1', REVIEWER: who,
      REVIEW_SUBJECT_SHA256: SCOPE_SUBJECT, DECISION: 'PASS', ...override }
    fs.writeFileSync(file, `fixture attestation\n${Object.entries(lines).map(([k, v]) => `${k}: ${v}`).join('\n')}\n`)
  }
  const receipt = path.join(jobDir, 'friday-release.jsonl')
  // Idempotent like the real producer: an already FROZEN release is only
  // re-verified, never rewritten (the receipt is part of the signed source).
  const writeCanonical = () => {
    if (fs.existsSync(receipt) && fs.readFileSync(receipt, 'utf8').trim().split('\n').at(-1) === '{"stage":"FROZEN"}') return
    for (const name of ['frozen-calls.json', 'forecast-contracts.json', 'published-calls.json']) {
      fs.writeFileSync(path.join(f.root, f.ep, name), `{"episode":"EP60","file":"${name}"}\n`)
    }
    fs.appendFileSync(receipt, '{"stage":"FROZEN"}\n')
  }
  const canonicalAbsent = () => ['frozen-calls.json', 'forecast-contracts.json', 'published-calls.json']
    .every(name => !fs.existsSync(path.join(f.root, f.ep, name)))
  const runner = ({ producer = () => {}, codex = file => signDraft(file), release = () => { writeCanonical(); return 0 },
    attest = {}, manualConfirmBehavior = {}, rebind = () => 0, preview = () => 3, previewPrints = code => code === 3, record = () => 0 } = {}) => async (file, args, options = {}) => {
    const attempt = JSON.parse(fs.readFileSync(path.join(jobDir, 'latest.json'))).attempts
    const script = path.basename(args[0] ?? '')
    const brief = args.at(-1) ?? ''
    if (script === 'launch-claude.sh' && /producer-\d+\.md$/u.test(brief)) {
      labels.push('producer'); producer(attempt); signDraft(path.join(jobDir, `claude-review-${attempt}.md`)); return { code: 0 }
    }
    if (script === 'prepare-friday-release.mjs') { labels.push(`release:${args.slice(1).join(' ')}`); return { code: release() } }
    if (args.includes('--release-rebind')) {
      labels.push('process-rebind')
      const code = rebind()
      if (code === 0 && !fs.existsSync(processReceipt)) fs.writeFileSync(processReceipt, `${JSON.stringify({ reviews: [{ scope: args[args.indexOf('--scope') + 1],
        cards: [{ rel: 'x.html', sha256: 'b'.repeat(64) }], release_transition: { review_evidence: args.filter((_, i) => args[i - 1] === '--evidence') } }] })}\n`)
      return { code }
    }
    if (args.includes('--subject-preview')) {
      labels.push('scope-preview')
      const code = preview()
      if (previewPrints(code)) fs.appendFileSync(options.log, `SCOPE_EXTENSION_SUBJECT_SHA256=${SCOPE_SUBJECT}\nPREVIEW_ONLY：fixture\n`)
      return { code }
    }
    if (args.includes('--scope-extend')) {
      labels.push('scope-record')
      const code = record()
      if (code === 0) fs.writeFileSync(path.join(f.root, f.ep, 'card-render-receipt.json'), `${JSON.stringify({ audit_history: [{ action: 'scope_extension',
        review_evidence: args.filter((_, i) => args[i - 1] === '--review-evidence').map(rel => ({ rel })) }] })}\n`)
      return { code }
    }
    const attestation = /(claude|codex)-release-attestation-(\d+)\.md$/u.exec(brief)
    if (attestation) {
      const who = attestation[1]
      labels.push(`${who}-attest`)
      const behave = attest[who] ?? 'sign'
      if (behave === 'spawn-fail') return { code: 127, error: 'spawn /bin/bash ENOENT' }
      if (behave === 'timeout') return { code: 124 }
      if (behave === 'no-write') return { code: 0 }
      const exitCode = typeof behave === 'object' ? behave.exit_code ?? 0 : 0
      const nonce = /CARD_REVIEW_RUN_NONCE: ([a-f0-9]{32})/u.exec(fs.readFileSync(brief, 'utf8'))?.[1]
      signAttest(path.join(f.root, f.ep, 'reviews', `${who}-release-attest-${attestation[2]}.md`), behave === 'reject' ? 'REJECT' : 'ACCEPT',
        { CARD_REVIEW_RUN_NONCE: nonce, ...(typeof behave === 'object' ? behave : {}) })
      return { code: exitCode }
    }
    const manualConfirmMatch = /(claude|codex)-manual-draft-confirm-(\d+)\.md$/u.exec(brief)
    if (manualConfirmMatch) {
      const who = manualConfirmMatch[1]
      labels.push(`${who}-manual-confirm`)
      const behavior = manualConfirmBehavior[who] ?? 'sign'
      if (behavior === 'spawn-fail') return { code: 127, error: 'spawn /bin/bash ENOENT' }
      if (behavior === 'no-write') return { code: 0 }
      const text = fs.readFileSync(brief, 'utf8')
      const nonce = /CARD_REVIEW_RUN_NONCE: ([a-f0-9]{32})/u.exec(text)?.[1]
      const file = /若不同意請在 (.+?\.md) 寫 REJECT/u.exec(text)?.[1]
      signDraft(file, behavior === 'reject' ? 'REJECT' : 'ACCEPT')
      fs.appendFileSync(file, `\nREVIEWER: ${who === 'claude' ? 'Claude' : 'Codex'}\nCARD_REVIEW_RUN_NONCE: ${nonce}\n`)
      return { code: 0 }
    }
    if (script === 'launch-codex.sh') { labels.push('codex'); codex(path.join(jobDir, `codex-review-${attempt}.md`), attempt); return { code: 0 } }
    if (script === 'launch-claude.sh' && /confirm-\d+\.md$/u.test(brief)) {
      labels.push('claude-final'); signDraft(path.join(jobDir, `claude-final-review-${attempt}.md`)); return { code: 0 }
    }
    labels.push(script.replace(/\.mjs$/u, ''))
    return { code: 0 }
  }
  return { f, jobDir, labels, runner, writeCanonical, canonicalAbsent, signDraft, signAttest, receipt, processReceipt }
}
const GATE_LABELS = ['check-card-source-alignment', 'check-card-process', 'check-visual-signoff', 'check-card-qa', 'check-forecast-contracts']
const RELEASE_REATTEST_LABELS = ['process-rebind', 'scope-preview', 'claude-attest', 'codex-attest', 'scope-record']
test('EP60 週五：草稿先雙審，接受後才升格，再由兩方唯讀 attestation 簽升格後版本', async t => {
  const { f, jobDir, labels, runner } = ep60Round(t)
  const result = await runCardJob({ ...f.options, runner: runner() })
  assert.equal(result.status, 'CARDS_VERIFIED')
  assert.deepEqual(labels, ['check-cowork-brief', 'check-cowork-staged', 'producer', 'codex',
    `release:${f.ep} --promote --accepted data/card-jobs/${f.ep}/draft-acceptance-1.json`, ...RELEASE_REATTEST_LABELS, ...GATE_LABELS])
  assert.deepEqual(result.review_paths, [`${f.ep}/reviews/claude-release-attest-1.md`, `${f.ep}/reviews/codex-release-attest-1.md`])
  assert.deepEqual(result.draft_review_paths, [`data/card-jobs/${f.ep}/claude-review-1.md`, `data/card-jobs/${f.ep}/codex-review-1.md`])
  const acceptance = JSON.parse(fs.readFileSync(path.join(jobDir, 'draft-acceptance-1.json')))
  const reviewerBrief = fs.readFileSync(path.join(jobDir, 'reviewer-1.md'), 'utf8')
  const producerBrief = fs.readFileSync(path.join(jobDir, 'producer-1.md'), 'utf8')
  assert.ok(reviewerBrief.length < producerBrief.length, '複查 brief 應比產製 brief 短')
  assert.match(reviewerBrief, /四項分開下判斷/u)
  assert.match(reviewerBrief, /有 source-map 的系列讀當版 source-map/u)
  assert.match(reviewerBrief, /週五族群風向沒有該檔時依 card-data\.generated_from/u)
  assert.match(reviewerBrief, /Q1 只認正式 research-mainline issuance/u)
  assert.match(reviewerBrief, /v3 以次週首個交易日開盤到同週最後交易日收盤/u)
  assert.doesNotMatch(reviewerBrief, /第一組完成後繼續其他組/u, '複查不應收到產製者的全量工作單')
  assert.match(reviewerBrief, /這輪只審不改圖片、HTML、card-data 或 projection/u)
  assert.match(reviewerBrief, /check-card-process\.mjs ep60 --scope <scope> --init/u)
  assert.match(reviewerBrief, /check-visual-signoff\.mjs ep60 --sign Codex --scope <scope>/u)
  assert.match(reviewerBrief, /check-card-source-alignment\.mjs ep60 --record/u)
  assert.match(reviewerBrief, /不得用舊集收據複製/u)
  assert.equal(acceptance.source_sha256[`${f.ep}/forecast-contracts.json`], null, '草稿簽時 canonical 必須不存在')
  assert.deepEqual(acceptance.source_sha256, result.pre_release_source_sha256)
  assert.match(result.source_sha256[`${f.ep}/forecast-contracts.json`], /^[a-f0-9]{64}$/u)
  assert.equal(result.attempts, 1)
  assert.deepEqual(result.model_usage_history.map(x => x.label), ['claude-card-production', 'codex-card-review', 'claude-release-attestation', 'codex-release-attestation'])
  const check = await runCardJob({ ...f.options, check: true })
  assert.equal(check.status, 'ALREADY_VERIFIED')
})
test('EP60 --check：升格後審核原文或製程回執被改，不能沿用綠燈', async t => {
  for (const relative of ['reviews/claude-release-attest-1.md', 'card-process-receipt.json']) {
    const { f, runner } = ep60Round(t)
    assert.equal((await runCardJob({ ...f.options, runner: runner() })).status, 'CARDS_VERIFIED')
    const file = path.join(f.root, f.ep, relative)
    fs.appendFileSync(file, '\nchanged after signoff\n')
    const checked = await runCardJob({ ...f.options, check: true })
    assert.equal(checked.status, 'OUTPUT_CHANGED_REVIEW_REQUIRED', relative)
  }
})
test('EP60 週五：第一輪草稿被退，canonical 不存在，第二輪重畫後照樣出卡，不買第三輪', async t => {
  const { f, labels, runner, canonicalAbsent, signDraft } = ep60Round(t)
  const codex = (file, attempt) => signDraft(file, attempt === 1 ? 'REJECT' : 'ACCEPT')
  const first = await runCardJob({ ...f.options, runner: runner({ codex }) })
  assert.equal(first.status, 'REVIEW_REQUIRED')
  assert.equal(labels.some(label => label.startsWith('release:')), false)
  assert.ok(canonicalAbsent(), '退件輪不得留下任何 canonical')
  assert.match(first.next_action, /canonical 未寫入/u)
  labels.length = 0
  const second = await runCardJob({ ...f.options, runner: runner({ codex }) })
  assert.equal(second.status, 'CARDS_VERIFIED')
  assert.equal(second.attempts, 2)
  assert.deepEqual(labels.slice(2, 5), ['producer', 'codex', `release:${f.ep} --promote --accepted data/card-jobs/${f.ep}/draft-acceptance-2.json`])
})
test('EP60 週五：草稿簽漏 draft projection 行，不升格', async t => {
  const { f, labels, runner, canonicalAbsent } = ep60Round(t)
  const codex = file => fs.writeFileSync(file, `x\nCARD_REVIEW_VERDICT: ACCEPT\nCARD_SUBJECT_SHA256: ${cardSubject(f.root, f.ep)}\nCARD_SOURCE_SHA256: ${crypto.createHash('sha256').update(JSON.stringify(cardSourceSnapshot(f.root, f.ep))).digest('hex')}`)
  const result = await runCardJob({ ...f.options, runner: runner({ codex }) })
  assert.equal(result.status, 'REVIEW_REQUIRED')
  assert.equal(labels.some(label => label.startsWith('release:')), false)
  assert.ok(canonicalAbsent())
})
test('EP60 週五：producer 擋下就停，不叫 attestation、不跑 gate；未寫 canonical 時下一輪可重畫', async t => {
  const { f, labels, runner, canonicalAbsent } = ep60Round(t)
  const result = await runCardJob({ ...f.options, runner: runner({ release: () => 1 }) })
  assert.equal(result.status, 'RELEASE_BLOCKED')
  assert.equal(labels.some(label => label.endsWith('-attest')), false)
  assert.equal(labels.some(label => label.startsWith('check-card')), false)
  assert.match(result.next_action, /prepare-friday-release\.mjs ep60 --check/u)
  assert.match(result.next_action, /canonical 未寫入/u)
  assert.ok(canonicalAbsent())
  const check = await runCardJob({ ...f.options, check: true })
  assert.equal(check.status, 'RELEASE_BLOCKED', '--check 不得把被擋的發行當成可交付')
  assert.equal(classifyLaneResult('cards', result)?.kind, 'blocked', '被擋的發行必須發通知，不能靜默')
  labels.length = 0
  const next = await runCardJob({ ...f.options, runner: runner() })
  assert.equal(next.status, 'CARDS_VERIFIED')
  assert.equal(next.attempts, 2)
  assert.ok(labels.includes('producer'), '零 canonical 的擋下可以重畫')
})
test('EP60 週五：升格中途崩潰，下一個 tick 只續跑 producer 與 attestation，不重叫 renderer、不扣輪次', async t => {
  const { f, labels, runner, writeCanonical, receipt } = ep60Round(t)
  const crash = () => { fs.appendFileSync(receipt, '{"stage":"PREPARING"}\n'); return 1 }
  const first = await runCardJob({ ...f.options, runner: runner({ release: crash }) })
  assert.equal(first.status, 'RELEASE_BLOCKED')
  assert.match(first.next_action, /只續跑 producer/u)
  labels.length = 0
  const resumed = await runCardJob({ ...f.options, runner: runner({ release: () => { writeCanonical(); return 0 } }) })
  assert.equal(resumed.status, 'CARDS_VERIFIED')
  assert.equal(resumed.attempts, 1)
  assert.deepEqual(labels, [`release:${f.ep} --promote --accepted data/card-jobs/${f.ep}/draft-acceptance-1.json`,
    ...RELEASE_REATTEST_LABELS, ...GATE_LABELS])
})
test('EP60 週五：attestation launcher 起不來不扣輪次，下一個 tick 只補沒簽的那份', async t => {
  const { f, labels, runner } = ep60Round(t)
  const first = await runCardJob({ ...f.options, runner: runner({ attest: { claude: 'spawn-fail' } }) })
  assert.equal(first.status, 'RELEASE_FROZEN_AWAITING_ATTESTATION')
  assert.deepEqual(first.awaiting_attestation, ['claude-release-attestation'])
  assert.equal(first.attempts, 1)
  assert.equal(labels.some(label => label.startsWith('check-card') || label === 'scope-record'), false)
  assert.equal(classifyLaneResult('cards', first)?.kind, 'blocked')
  assert.equal((await runCardJob({ ...f.options, check: true })).status, 'RELEASE_FROZEN_AWAITING_ATTESTATION')
  labels.length = 0
  const second = await runCardJob({ ...f.options, runner: runner() })
  assert.equal(second.status, 'CARDS_VERIFIED')
  assert.equal(second.attempts, 1, '補 attestation 不扣圖卡輪次')
  assert.deepEqual(labels, [`release:${f.ep} --promote --accepted data/card-jobs/${f.ep}/draft-acceptance-1.json`,
    'process-rebind', 'scope-preview', 'claude-attest', 'scope-record', ...GATE_LABELS])
})
test('EP60 週五：預放兩份看似正確的覆核檔，沒有 launcher 成功回執就不能跳過模型', async t => {
  const { f, labels, runner, signAttest } = ep60Round(t)
  const unavailable = { attest: { claude: 'spawn-fail', codex: 'spawn-fail' } }
  const first = await runCardJob({ ...f.options, runner: runner(unavailable) })
  assert.equal(first.status, 'RELEASE_FROZEN_AWAITING_ATTESTATION')
  for (const who of ['claude', 'codex']) {
    signAttest(path.join(f.root, f.ep, 'reviews', `${who}-release-attest-1.md`), 'ACCEPT', {
      CARD_REVIEW_RUN_NONCE: 'f'.repeat(32),
    })
  }
  labels.length = 0
  const second = await runCardJob({ ...f.options, runner: runner(unavailable) })
  assert.equal(second.status, 'RELEASE_FROZEN_AWAITING_ATTESTATION')
  assert.deepEqual(labels.filter(label => label.endsWith('-attest')), ['claude-attest', 'codex-attest'])
  assert.equal(labels.includes('scope-record'), false)
  labels.length = 0
  const capped = await runCardJob({ ...f.options, runner: runner() })
  assert.equal(capped.status, 'RELEASE_ATTESTATION_ATTENTION_REQUIRED')
  assert.equal(classifyLaneResult('cards', capped)?.kind, 'blocked')
  assert.deepEqual(labels.filter(label => label.endsWith('-attest')), [], '到上限後不再花模型費用')
})
test('EP60 週五：launcher exit 0 卻沒有寫入本輪 nonce，不得冒充獨立覆核', async t => {
  const { f, labels, runner } = ep60Round(t)
  const noWrite = await runCardJob({ ...f.options, runner: runner({ attest: { claude: 'no-write', codex: 'no-write' } }) })
  assert.equal(noWrite.status, 'RELEASE_FROZEN_AWAITING_ATTESTATION')
  assert.deepEqual(labels.filter(label => label.endsWith('-attest')), ['claude-attest', 'codex-attest'])
  assert.equal(labels.includes('scope-record'), false)
})
test('EP60 週五：唯讀覆核 launcher 暫時逾時不算內容分歧，下一個 tick 補跑', async t => {
  const { f, labels, runner } = ep60Round(t)
  const first = await runCardJob({ ...f.options, runner: runner({ attest: { claude: 'timeout' } }) })
  assert.equal(first.status, 'RELEASE_FROZEN_AWAITING_ATTESTATION')
  assert.deepEqual(first.awaiting_attestation, ['claude-release-attestation'])
  labels.length = 0
  const second = await runCardJob({ ...f.options, runner: runner() })
  assert.equal(second.status, 'CARDS_VERIFIED')
  assert.equal(second.attempts, 1)
  assert.deepEqual(labels.filter(label => label.endsWith('-attest')), ['claude-attest'])
})
test('EP60 週五：launcher 寫了合法 ACCEPT 卻回非零碼，仍是執行故障不是內容退件', async t => {
  const { f, labels, runner } = ep60Round(t)
  const first = await runCardJob({ ...f.options, runner: runner({ attest: { claude: { exit_code: 1 } } }) })
  assert.equal(first.status, 'RELEASE_FROZEN_AWAITING_ATTESTATION')
  assert.deepEqual(first.awaiting_attestation, ['claude-release-attestation'])
  labels.length = 0
  const second = await runCardJob({ ...f.options, runner: runner() })
  assert.equal(second.status, 'CARDS_VERIFIED')
  assert.deepEqual(labels.filter(label => label.endsWith('-attest')), ['claude-attest'])
})
test('EP60 週五：具名退件後來源暫時讀不到，不得沖掉 FINAL_DISPUTED 再自動放行', async t => {
  const { f, jobDir, labels, runner } = ep60Round(t)
  const first = await runCardJob({ ...f.options, runner: runner({ attest: { codex: 'reject' } }) })
  assert.equal(first.status, 'FINAL_DISPUTED')
  const index = path.join(f.root, 'data/strategy-evaluation/research-mainline-shadow-index.json')
  fs.mkdirSync(path.dirname(index), { recursive: true })
  fs.writeFileSync(index, '{invalid-json')
  labels.length = 0
  assert.equal((await runCardJob({ ...f.options, runner: runner() })).status, 'FINAL_DISPUTED')
  assert.equal(JSON.parse(fs.readFileSync(path.join(jobDir, 'latest.json'))).status, 'FINAL_DISPUTED')
  fs.rmSync(index)
  assert.equal((await runCardJob({ ...f.options, runner: runner() })).status, 'FINAL_DISPUTED')
  assert.deepEqual(labels, [])
})
test('EP60 週五：來源快照暫時讀不到，保留凍結續跑憑證；恢復後不重畫', async t => {
  const { f, jobDir, labels, runner } = ep60Round(t)
  const first = await runCardJob({ ...f.options, runner: runner({ attest: { claude: 'spawn-fail' } }) })
  assert.equal(first.status, 'RELEASE_FROZEN_AWAITING_ATTESTATION')
  const index = path.join(f.root, 'data/strategy-evaluation/research-mainline-shadow-index.json')
  fs.mkdirSync(path.dirname(index), { recursive: true })
  fs.writeFileSync(index, '{invalid-json')
  const blocked = await runCardJob({ ...f.options, runner: runner() })
  assert.equal(blocked.status, 'INPUT_BLOCKED')
  const saved = JSON.parse(fs.readFileSync(path.join(jobDir, 'latest.json')))
  assert.equal(saved.draft_acceptance, first.draft_acceptance)
  assert.deepEqual(saved.release_attestation_provenance, first.release_attestation_provenance)
  fs.rmSync(index)
  labels.length = 0
  const resumed = await runCardJob({ ...f.options, runner: runner() })
  assert.equal(resumed.status, 'CARDS_VERIFIED')
  assert.equal(labels.includes('producer'), false)
})
test('EP60 週五：canonical 已開始寫入卻遺失接受收據，不得重畫', async t => {
  const { f, jobDir, labels, runner } = ep60Round(t)
  const first = await runCardJob({ ...f.options, runner: runner({ attest: { claude: 'spawn-fail' } }) })
  assert.equal(first.status, 'RELEASE_FROZEN_AWAITING_ATTESTATION')
  const statePath = path.join(jobDir, 'latest.json')
  const state = JSON.parse(fs.readFileSync(statePath, 'utf8'))
  delete state.draft_acceptance
  fs.writeFileSync(statePath, JSON.stringify(state))
  labels.length = 0
  const blocked = await runCardJob({ ...f.options, runner: runner() })
  assert.equal(blocked.status, 'RELEASE_BLOCKED')
  assert.deepEqual(labels, [])
})
test('EP60 週五：23:00 後只續同版已凍結發行，不重畫也不扣輪次', async t => {
  const { f, labels, runner } = ep60Round(t)
  const first = await runCardJob({ ...f.options, runner: runner({ attest: { claude: 'spawn-fail' } }) })
  assert.equal(first.status, 'RELEASE_FROZEN_AWAITING_ATTESTATION')
  labels.length = 0
  const afterDeadline = await runCardJob({ ...f.options, now: new Date('2026-09-18T23:10:00+08:00'), runner: runner() })
  assert.equal(afterDeadline.status, 'CARDS_VERIFIED')
  assert.equal(afterDeadline.attempts, 1)
  assert.equal(labels.includes('producer'), false)
  assert.deepEqual(labels, [`release:${f.ep} --promote --accepted data/card-jobs/${f.ep}/draft-acceptance-1.json`,
    'process-rebind', 'scope-preview', 'claude-attest', 'scope-record', ...GATE_LABELS])
})
test('EP60 週五：隔日凌晨升格中斷只續 producer，不重叫 renderer', async t => {
  const { f, labels, runner, writeCanonical, receipt } = ep60Round(t)
  const first = await runCardJob({ ...f.options, runner: runner({ release: () => {
    fs.appendFileSync(receipt, '{"stage":"PREPARING"}\n'); return 1
  } }) })
  assert.equal(first.status, 'RELEASE_BLOCKED')
  labels.length = 0
  const resumed = await runCardJob({ ...f.options, now: new Date('2026-09-19T00:10:00+08:00'),
    runner: runner({ release: () => { writeCanonical(); return 0 } }) })
  assert.equal(resumed.status, 'CARDS_VERIFIED')
  assert.equal(resumed.attempts, 1)
  assert.deepEqual(labels, [`release:${f.ep} --promote --accepted data/card-jobs/${f.ep}/draft-acceptance-1.json`,
    ...RELEASE_REATTEST_LABELS, ...GATE_LABELS])
})
test('EP60 週五：23:00 後無已接受發行收據，不得新開圖卡輪次', async t => {
  const { f, labels, runner } = ep60Round(t)
  const afterDeadline = await runCardJob({ ...f.options, now: new Date('2026-09-18T23:10:00+08:00'), runner: runner() })
  assert.equal(afterDeadline.status, 'REPAIR_REQUIRED')
  assert.deepEqual(labels, [])
})
test('EP60 週五：attestation 退件＝FINAL_DISPUTED，不自動撤回、不再叫模型', async t => {
  const { f, labels, runner } = ep60Round(t)
  const first = await runCardJob({ ...f.options, runner: runner({ attest: { codex: 'reject' } }) })
  assert.equal(first.status, 'FINAL_DISPUTED')
  assert.deepEqual(first.disputed_by, ['codex-release-attestation'])
  const frozen = fs.readFileSync(path.join(f.root, f.ep, 'frozen-calls.json'), 'utf8')
  labels.length = 0
  const again = await runCardJob({ ...f.options, runner: runner() })
  assert.equal(again.status, 'FINAL_DISPUTED')
  assert.deepEqual(labels, [], '爭議不得自動重買模型或重跑 producer')
  assert.equal(fs.readFileSync(path.join(f.root, f.ep, 'frozen-calls.json'), 'utf8'), frozen)
  assert.equal((await runCardJob({ ...f.options, check: true })).status, 'FINAL_DISPUTED')
})
test('EP60 週五：升格後的當版復核漏簽任一綁定（製程 scope／scope subject／provider family）＝FINAL_DISPUTED，不記錄來源 transition', async t => {
  for (const [who, override, why] of [
    ['codex', { CARD_PROCESS_RELEASE_SHA256: '0'.repeat(64) }, '製程 scope digest'],
    ['claude', { REVIEW_SUBJECT_SHA256: 'f'.repeat(64) }, 'scope transition subject'],
    ['codex', { REVIEWER: 'Claude' }, 'provider family'],
    ['claude', { DECISION: 'FAIL' }, 'scope review decision'],
  ]) {
    const { f, labels, runner } = ep60Round(t)
    const result = await runCardJob({ ...f.options, runner: runner({ attest: { [who]: override } }) })
    assert.equal(result.status, 'FINAL_DISPUTED', why)
    assert.deepEqual(result.disputed_by, [`${who}-release-attestation`], why)
    assert.equal(labels.includes('scope-record'), false, `${why}：不得記錄來源 transition`)
    assert.equal(labels.some(label => label.startsWith('check-card')), false, why)
  }
})
test('EP60 週五：製程收據改綁或 scope subject 預覽失敗就停在 REVIEW_REQUIRED，不叫 attestation', async t => {
  let processReceipt
  for (const [options, step] of [[{ rebind: () => 1 }, 'process-rebind'], [{ preview: () => 0 }, 'scope-preview'],
    [{ preview: () => 1 }, 'scope-preview'],
    // Rebind refused (non-zero) even though a transition is on disk from before: the exit code decides.
    [{ rebind: () => { fs.writeFileSync(processReceipt, `${JSON.stringify({ reviews: [{ scope: '下週族群風向', release_transition: {} }] })}\n`); return 1 } }, 'process-rebind'],
    // Rebind exits 0 but wrote no release_transition (e.g. a stubbed tool): fail closed, not a crash.
    [{ rebind: () => { fs.writeFileSync(processReceipt, '{"reviews":[]}\n'); return 0 } }, 'process-rebind'],
    // Subject printed but the process did not stop at preview (exit 0 ⇒ it went on): not a preview.
    [{ preview: () => 0, previewPrints: () => true }, 'scope-preview']]) {
    const round = ep60Round(t)
    const { f, labels, runner } = round
    processReceipt = round.processReceipt
    const result = await runCardJob({ ...f.options, runner: runner(options) })
    assert.equal(result.status, 'REVIEW_REQUIRED', step)
    assert.equal(labels.at(-1), step)
    assert.equal(labels.some(label => label.endsWith('-attest')), false, `${step} 失敗不得買 attestation`)
    assert.match(result.next_action, /卡面收據 transition 未通過/u)
  }
})
test('EP60 週五：來源 transition 記錄失敗，下一個 tick 只重跑確定性步驟，不重叫 attestation', async t => {
  const { f, labels, runner } = ep60Round(t)
  const first = await runCardJob({ ...f.options, runner: runner({ record: () => 1 }) })
  assert.equal(first.status, 'REVIEW_REQUIRED')
  assert.equal(labels.at(-1), 'scope-record')
  labels.length = 0
  const second = await runCardJob({ ...f.options, runner: runner() })
  assert.equal(second.status, 'CARDS_VERIFIED')
  assert.deepEqual(labels, [`release:${f.ep} --promote --accepted data/card-jobs/${f.ep}/draft-acceptance-1.json`,
    'process-rebind', 'scope-record', ...GATE_LABELS])
  labels.length = 0
  // Transition already recorded: no preview, no attestation, no second record.
  const third = await runCardJob({ ...f.options, runner: runner({ attest: { claude: 'spawn-fail', codex: 'spawn-fail' } }), verifyReviewedOnly: false })
  assert.equal(third.status, 'ALREADY_VERIFIED')
})
test('EP60 週五：已記錄的來源 transition 在 gate 紅後重跑，不再預覽、不再買 attestation、不重記', async t => {
  const { f, labels, runner } = ep60Round(t)
  let gateRed = true
  const base = runner()
  const first = await runCardJob({ ...f.options, runner: async (file, args, options) => {
    if (path.basename(args[0] ?? '') === 'check-card-qa.mjs' && gateRed) { labels.push('check-card-qa'); return { code: 1 } }
    return base(file, args, options)
  } })
  assert.equal(first.status, 'REVIEW_REQUIRED')
  assert.ok(labels.includes('scope-record'))
  labels.length = 0; gateRed = false
  const second = await runCardJob({ ...f.options, runner: runner() })
  assert.equal(second.status, 'CARDS_VERIFIED')
  assert.deepEqual(labels, [`release:${f.ep} --promote --accepted data/card-jobs/${f.ep}/draft-acceptance-1.json`,
    'process-rebind', ...GATE_LABELS])
})
test('EP60 週五：launcher 已簽的 scope subject 被換版，不覆寫、不記錄來源 transition', async t => {
  const { f, labels, runner } = ep60Round(t)
  await runCardJob({ ...f.options, runner: runner({ record: () => 1 }) })
  const codexFile = path.join(f.root, f.ep, 'reviews/codex-release-attest-1.md')
  fs.writeFileSync(codexFile, fs.readFileSync(codexFile, 'utf8').replace(/^REVIEW_SUBJECT_SHA256: .*$/mu, `REVIEW_SUBJECT_SHA256: ${'c'.repeat(64)}`))
  labels.length = 0
  const second = await runCardJob({ ...f.options, runner: runner() })
  assert.equal(second.status, 'REVIEW_REQUIRED')
  assert.match(second.next_action, /已由 launcher 簽過的當版覆核原文或來源換版/u)
  assert.equal(labels.includes('scope-record'), false)
})
test('EP60 週五：畫草稿可改 card-data／projection；Codex 改了 card-data 必須由 Claude 對新草稿複簽', async t => {
  const { f, labels, runner } = ep60Round(t)
  const dir = path.join(f.root, f.ep, '下週族群風向')
  const draw = note => { fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'card-data.json'), `{"draft":true,"note":"${note}"}\n`)
    fs.writeFileSync(path.join(dir, 'draft-roster-projection.json'), `{"note":"${note}"}\n`) }
  let codexCalls = 0
  const result = await runCardJob({ ...f.options, runner: runner({ producer: () => draw('claude'),
    codex: file => { codexCalls++; draw('codex'); fs.writeFileSync(file, 'placeholder') } }) })
  // Codex redrew but did not sign; Claude's draft signature binds the old projection.
  assert.equal(result.status, 'REVIEW_REQUIRED')
  assert.equal(codexCalls, 1)
  assert.equal(labels.some(label => label.startsWith('release:')), false)
  assert.match(result.source_sha256[`${f.ep}/下週族群風向/card-data.json`], /^[a-f0-9]{64}$/u)
  labels.length = 0
  const { signDraft } = { signDraft: file => fs.writeFileSync(file, `x\nCARD_REVIEW_VERDICT: ACCEPT\nCARD_SUBJECT_SHA256: ${cardSubject(f.root, f.ep)}\nCARD_SOURCE_SHA256: ${crypto.createHash('sha256').update(JSON.stringify(cardSourceSnapshot(f.root, f.ep))).digest('hex')}\nCARD_DRAFT_PROJECTION_SHA256: ${draftProjectionDigest(f.root, f.ep)}`) }
  const second = await runCardJob({ ...f.options, runner: runner({ producer: () => draw('claude-2'),
    codex: file => { draw('codex-2'); signDraft(file) } }) })
  assert.equal(second.status, 'CARDS_VERIFIED')
  assert.deepEqual(labels.slice(2, 5), ['producer', 'codex', 'claude-final'], 'Codex 改草稿後必須 Claude 複簽才升格')
  assert.deepEqual(second.draft_review_paths, [`data/card-jobs/${f.ep}/claude-final-review-2.md`, `data/card-jobs/${f.ep}/codex-review-2.md`])
})
test('EP60 週五：畫草稿時動到 renderer 產物以外的來源，照樣擋', async t => {
  const { f, labels, runner } = ep60Round(t)
  const result = await runCardJob({ ...f.options, runner: runner({ producer: () => fs.appendFileSync(path.join(f.root, f.ep, 'selection-first-pass.json'), ' ') }) })
  assert.equal(result.status, 'PROTECTED_SOURCE_CHANGED')
  assert.deepEqual(result.changed, [`${f.ep}/selection-first-pass.json`])
  assert.equal(labels.includes('codex'), false)
})
test('EP60 週五：出卡模型自寫 canonical 名單或契約，不交 producer 洗白', async t => {
  for (const name of ['frozen-calls.json', 'forecast-contracts.json', 'published-calls.json']) {
    const { f, labels, runner } = ep60Round(t)
    const result = await runCardJob({ ...f.options, runner: runner({
      producer: () => fs.writeFileSync(path.join(f.root, f.ep, name), '{"model":"wrote"}\n') }) })
    assert.equal(result.status, 'PROTECTED_SOURCE_CHANGED', name)
    assert.deepEqual(result.changed, [name])
    assert.equal(labels.some(label => label.startsWith('release:')), false, `${name} 不得進 producer`)
    assert.equal(labels.includes('codex'), false)
  }
})
test('EP58／週三不跑通用 producer（EP58 已簽回執不追溯）', async t => {
  const f = fixture(t, { episode: 58 }); f.writeBrief(); f.populate(); writeFinalizedSelection(f)
  const seen = []
  await runCardJob({ ...f.options, runner: async (file, args) => { seen.push(path.basename(args[0] ?? '')); return pass(f, file, args) } })
  assert.equal(seen.includes('prepare-friday-release.mjs'), false)
})
// Natural Friday timing (EP60+). At 15:00 the scanner may not run yet, so the
// first paid round draws only the two independent sets; the formal scan,
// finalization and issuance land at 20:00 and the second round is the only
// automatic draft of 下週族群表態. A rejected second draft leaves the budget
// exhausted with nothing canonical; the manual path below must then accept the
// exact draft through the same producer and attestations, never a third round.
function ep60Natural(t, { freeze = false } = {}) {
  const h = ep60Round(t)
  const { f, runner, signDraft } = h
  const dir = path.join(f.root, f.ep)
  const cardDir = path.dirname(path.join(dir, f.carouselImage()))
  if (freeze) {
    // --verify-reviewed only accepts an episode with a bound source freeze.
    const market = '{"close":100}\n'
    fs.writeFileSync(path.join(dir, 'market-pack.json'), market)
    const briefPath = path.join(dir, 'cowork/brief.research.json')
    const receipt = (role, rel, producer_lane = 'none') => {
      const bytes = fs.readFileSync(path.join(f.root, rel))
      return { role, path: rel, bytes: bytes.length, producer_lane, sha256: crypto.createHash('sha256').update(bytes).digest('hex') }
    }
    fs.writeFileSync(briefPath, JSON.stringify({ episode: f.ep, phase: 'research', required_inputs: [
      receipt('market_pack', `${f.ep}/market-pack.json`, 'recording'), receipt('audience_and_tone', 'audience-and-tone.md'),
      receipt('voice_profile', 'voice-profile-奎叔.md'), receipt('card_format_system', 'card-format-system.md')] }))
    const briefSha = crypto.createHash('sha256').update(fs.readFileSync(briefPath)).digest('hex')
    freezeBoundMethods({ podcastDir: f.root, episode: f.ep, briefSha256: briefSha })
    fs.writeFileSync(path.join(dir, 'cowork/source-freeze.json'), JSON.stringify({
      schema_version: 'podcast-source-freeze/v1', episode: f.ep, brief_research_sha256: briefSha }))
  }
  // 15:00: no formal scan, finalization or issuance; no set drawn yet.
  for (const name of ['biaotai-scan.json', 'selection-preflight.json', 'selection-first-pass.json',
    'selection-finalization.json', 'research-mainline-shadow-issuance.json']) fs.rmSync(path.join(dir, name), { force: true })
  for (const role of ['weekly_event_review', 'weekly_taiwan_watch']) fs.rmSync(path.join(dir, role), { recursive: true, force: true })
  fs.rmSync(cardDir, { recursive: true, force: true })
  f.populate([])
  const draw = () => {
    f.populate()
    fs.writeFileSync(path.join(cardDir, 'card-data.json'), '{"draft":true,"episode":"EP60"}\n')
    fs.writeFileSync(path.join(cardDir, 'draft-roster-projection.json'), '{"schema_version":"friday-draft-roster-projection-v1"}\n')
  }
  // The producer really draws: round 1 only the sets with inputs, round 2 all three.
  const producer = attempt => attempt === 1 ? f.populate(['weekly_event_review', 'weekly_taiwan_watch']) : draw()
  let round2 = 'REJECT'
  const codex = (file, attempt) => signDraft(file, attempt === 2 ? round2 : 'ACCEPT')
  const at = hhmm => new Date(`${hhmm.length === 5 ? `2026-09-18T${hhmm}` : hhmm}:00+08:00`)
  const run = (hhmm, options = {}, extra = {}) => runCardJob({ ...f.options, now: at(hhmm), runner: runner({ codex, producer, ...options }), ...extra })
  const finalize = () => {
    writeFinalizedSelection(f)
    if (!freeze) return
    const issuance = fs.readFileSync(path.join(dir, 'research-mainline-shadow-issuance.json'))
    const indexDir = path.join(f.root, 'data/strategy-evaluation')
    fs.mkdirSync(indexDir, { recursive: true })
    fs.writeFileSync(path.join(indexDir, 'research-mainline-shadow-index.json'), JSON.stringify({ entries: [{
      episode: f.ep, cohort_kind: 'WEEKLY', sequence: 6, selection_date: '2026-09-18',
      issuance_ref: { path: `${f.ep}/research-mainline-shadow-issuance.json`, sha256: crypto.createHash('sha256').update(issuance).digest('hex') },
      settlement_ref: null }] }))
  }
  const source = () => crypto.createHash('sha256').update(JSON.stringify(cardSourceSnapshot(f.root, f.ep))).digest('hex')
  const manual = who => path.join(h.jobDir, `manual-${who}-review.md`)
  const signManual = (who, { verdict = 'ACCEPT', projection = true, ack = [] } = {}) => fs.writeFileSync(manual(who),
    `Code 定點修草稿後 ${who} 人工覆核\nCARD_REVIEW_VERDICT: ${verdict}\nCARD_SUBJECT_SHA256: ${cardSubject(f.root, f.ep)}\nCARD_SOURCE_SHA256: ${source()}\n`
    + (projection ? `CARD_DRAFT_PROJECTION_SHA256: ${draftProjectionDigest(f.root, f.ep)}\n` : '')
    + ack.map(p => `CARD_SOURCE_CHANGE_ACK: ${p} ${cardSourceSnapshot(f.root, f.ep)[p] ?? 'DELETED'}\n`).join(''))
  // Code's targeted repair of the rejected draft: one pixel file, no source.
  const repairDraft = () => fs.appendFileSync(path.join(dir, f.carouselImage()), 'code-repair')
  // 15:10 → 17:10 → 20:00 finalize → 20:20 rejected draft → 20:30 budget exhausted.
  const exhaust = async ({ fourth = true } = {}) => {
    const r1 = await run('15:10'); const wait = await run('17:10'); finalize()
    const r2 = await run('20:20'); const r3 = fourth ? await run('20:30') : null
    return { r1, wait, r2, r3 }
  }
  return { ...h, cardDir, run, finalize, exhaust, signManual, manual, repairDraft, source,
    acceptRound2: () => { round2 = 'ACCEPT' } }
}
const releaseLabel = ep => new RegExp(`^release:${ep} --promote --accepted data/card-jobs/${ep}/draft-acceptance-manual-[a-f0-9]{16}\\.json$`, 'u')
test('EP60 自然時序：15:00 缺掃描只畫兩組、20:00 第二輪被退；人工補救經模型雙確認才升格，不買第三輪繪圖', async t => {
  const h = ep60Natural(t)
  const { f, labels, jobDir } = h
  const { r1, wait, r2, r3 } = await h.exhaust()
  assert.equal(r1.status, 'REVIEW_REQUIRED')
  assert.equal(r1.attempts, 1)
  assert.match(fs.readFileSync(path.join(jobDir, 'producer-1.md'), 'utf8'), /EP58\/下週族群風向\/shot\.mjs 是已發舊集的歷史 renderer/u)
  assert.match(fs.readFileSync(path.join(jobDir, 'producer-1.md'), 'utf8'), /週五「下週族群表態」先依本集正式 policy_ref、官方交易日曆與研究發行紀錄/u)
  const producerBrief = fs.readFileSync(path.join(jobDir, 'producer-1.md'), 'utf8')
  assert.match(producerBrief, /node tools\/render-friday-carousel-draft\.mjs --episode ep60/u)
  assert.match(producerBrief, /render-options\.json/u)
  assert.match(producerBrief, /DRAFT_VISUAL_QA_PASS 冒充整組圖卡完成/u)
  assert.doesNotMatch(fs.readFileSync(path.join(jobDir, 'producer-1.md'), 'utf8'), /用既有 renderer。/u)
  assert.match(fs.readFileSync(path.join(jobDir, 'producer-1.md'), 'utf8'), /v3 進場為次週首個交易日開盤，出場為同週最後交易日收盤/u)
  const independentReviewBrief = fs.readFileSync(path.join(jobDir, 'reviewer-1.md'), 'utf8')
  assert.ok(independentReviewBrief.indexOf('先寫自己的暫定結論與具名反證')
    < independentReviewBrief.indexOf('然後才讀'), 'Codex 先獨立形成反證，再看 Claude 結論')
  assert.match(independentReviewBrief, /不得直接照抄 Claude 的結論/u)
  assert.deepEqual(r1.sets.map(s => [s.role, s.status]), [['friday_carousel', 'MISSING'], ['weekly_taiwan_watch', 'PRESENT_UNVERIFIED'], ['weekly_event_review', 'PRESENT_UNVERIFIED']])
  assert.match(fs.readFileSync(path.join(jobDir, 'producer-1.md'), 'utf8'), /第一輪只做有資料的缺件/u)
  assert.equal(wait.status, 'WAITING_CARD_INPUT')
  assert.equal(wait.attempts, 1)
  assert.equal(r2.status, 'REVIEW_REQUIRED')
  assert.equal(r2.attempts, 2)
  assert.equal(r3.status, 'REPAIR_REQUIRED')
  assert.equal(r3.reason, 'automatic_review_budget_exhausted')
  assert.match(r3.next_action, /CARD_DRAFT_PROJECTION_SHA256/u)
  assert.equal(labels.filter(label => label === 'producer').length, 2)
  assert.equal(labels.some(label => label.startsWith('release:')), false)
  assert.ok(h.canonicalAbsent(), '被退的草稿不得留下 canonical')
  h.repairDraft(); h.signManual('claude'); h.signManual('codex')
  labels.length = 0
  const done = await h.run('20:40')
  assert.equal(done.status, 'CARDS_VERIFIED')
  assert.equal(done.attempts, 2, '人工補救不扣也不加圖卡輪次')
  assert.equal(labels.includes('producer') || labels.includes('codex') || labels.includes('claude-final'), false, '不得買第三輪繪圖或草稿審')
  assert.deepEqual(labels.slice(2, 4), ['claude-manual-confirm', 'codex-manual-confirm'])
  assert.match(labels[4], releaseLabel(f.ep))
  assert.deepEqual(labels.slice(5), [...RELEASE_REATTEST_LABELS, ...GATE_LABELS])
  const acceptance = JSON.parse(fs.readFileSync(path.join(f.root, done.draft_acceptance)))
  const manualId = crypto.createHash('sha256').update(JSON.stringify([
    acceptance.subject, acceptance.source_digest, acceptance.draft_projection_digest,
  ])).digest('hex').slice(0, 16)
  assert.deepEqual(acceptance.reviews, ['claude', 'codex'].map(who =>
    `data/card-jobs/${f.ep}/manual-${who}-attested-${manualId}.md`))
  assert.equal(acceptance.origin, 'manual_after_automatic_rounds')
  assert.equal(acceptance.source_sha256[`${f.ep}/forecast-contracts.json`], null)
  assert.deepEqual(done.draft_review_paths, acceptance.reviews)
  assert.deepEqual(done.review_paths, [`${f.ep}/reviews/claude-release-attest-2.md`, `${f.ep}/reviews/codex-release-attest-2.md`])
  assert.deepEqual(done.model_usage_history.slice(-4).map(x => x.label),
    ['claude-manual-draft-confirm', 'codex-manual-draft-confirm', 'claude-release-attestation', 'codex-release-attestation'])
  assert.equal((await runCardJob({ ...f.options, now: new Date('2026-09-18T20:50:00+08:00'), check: true })).status, 'ALREADY_VERIFIED')
})
test('EP60 人工草稿雙簽不能自行凍結 canonical；升格前任一模型未確認就停下', async t => {
  const h = ep60Natural(t)
  const { labels } = h
  await h.exhaust()
  h.repairDraft()
  h.signManual('claude')
  fs.copyFileSync(h.manual('claude'), h.manual('codex'))
  labels.length = 0
  const blocked = await h.run('20:40', { manualConfirmBehavior: { claude: 'spawn-fail' } })
  assert.equal(blocked.status, 'REPAIR_REQUIRED')
  assert.equal(blocked.reason, 'manual_draft_confirmation_missing')
  assert.ok(h.canonicalAbsent())
  assert.equal(labels.some(label => label.startsWith('release:')), false)
  labels.length = 0
  const resumed = await h.run('20:45')
  assert.equal(resumed.status, 'CARDS_VERIFIED')
  assert.deepEqual(labels.filter(label => label.endsWith('-manual-confirm')),
    ['claude-manual-confirm', 'codex-manual-confirm'])
})
test('EP60 人工草稿模型確認連續失敗至上限後停止付費重試，canonical 仍不存在', async t => {
  const h = ep60Natural(t)
  const { labels } = h
  await h.exhaust()
  h.repairDraft(); h.signManual('claude'); h.signManual('codex')
  assert.equal((await h.run('20:40', { manualConfirmBehavior: { claude: 'spawn-fail' } })).reason,
    'manual_draft_confirmation_missing')
  assert.equal((await h.run('20:45', { manualConfirmBehavior: { claude: 'spawn-fail' } })).reason,
    'manual_draft_confirmation_missing')
  labels.length = 0
  const capped = await h.run('20:50')
  assert.equal(capped.status, 'MANUAL_DRAFT_ATTENTION_REQUIRED')
  assert.equal(classifyLaneResult('cards', capped)?.kind, 'blocked')
  assert.equal(capped.reason, 'manual_draft_confirmation_launch_cap')
  assert.deepEqual(labels.filter(label => label.endsWith('-manual-confirm')), [])
  assert.ok(h.canonicalAbsent())
})
test('EP60 人工草稿模型明確退件後同版不重問，修成新版才重啟確認', async t => {
  const h = ep60Natural(t)
  const { labels } = h
  await h.exhaust()
  h.repairDraft(); h.signManual('claude'); h.signManual('codex')
  const rejected = await h.run('20:40', { manualConfirmBehavior: { claude: 'reject' } })
  assert.equal(rejected.reason, 'manual_draft_confirmation_rejected')
  assert.ok(h.canonicalAbsent())
  labels.length = 0
  const same = await h.run('20:45')
  assert.equal(same.reason, 'manual_draft_confirmation_rejected')
  assert.deepEqual(labels.filter(label => label.endsWith('-manual-confirm')), [])
  h.repairDraft(); h.signManual('claude'); h.signManual('codex')
  labels.length = 0
  const revised = await h.run('20:50')
  assert.equal(revised.status, 'CARDS_VERIFIED')
  assert.deepEqual(labels.filter(label => label.endsWith('-manual-confirm')),
    ['claude-manual-confirm', 'codex-manual-confirm'])
})
test('EP60 自然時序人工補救：缺 projection 簽、雙方不同版、簽後來源漂移、REJECT、非草稿，一律不升格也不買模型', async t => {
  const cases = [
    ['Claude 漏 CARD_DRAFT_PROJECTION_SHA256', h => { h.signManual('claude', { projection: false }); h.signManual('codex') }, /manual-claude-review\.md 未對當版草稿/u],
    ['雙方不同版：Claude 簽後 Codex 改圖再簽', h => { h.signManual('claude'); h.repairDraft(); h.signManual('codex') }, /manual-claude-review\.md 未對當版草稿/u],
    ['雙方簽後上游來源換版', h => { h.signManual('claude'); h.signManual('codex')
      fs.writeFileSync(path.join(h.f.root, h.f.ep, 'market-pack.json'), '{"close":101}\n') }, /manual-(claude|codex)-review\.md 未對當版草稿/u],
    ['人工簽 REJECT 不能當接受', h => { h.signManual('claude'); h.signManual('codex', { verdict: 'REJECT' }) }, /manual-codex-review\.md 未對當版草稿/u],
    ['card-data 已不是草稿', h => { fs.writeFileSync(path.join(h.cardDir, 'card-data.json'), '{"draft":false}\n'); h.signManual('claude'); h.signManual('codex') }, /不是 draft=true/u],
    ['canonical 已被手寫（非 producer）', h => { fs.writeFileSync(path.join(h.f.root, h.f.ep, 'frozen-calls.json'), '{"hand":"made"}\n'); h.signManual('claude'); h.signManual('codex') }, /frozen-calls\.json 在人工接受草稿前已存在/u],
  ]
  for (const [name, sign, reason] of cases) {
    const h = ep60Natural(t)
    await h.exhaust()
    h.repairDraft(); sign(h)
    h.labels.length = 0
    const result = await h.run('20:40')
    assert.equal(result.status, 'REPAIR_REQUIRED', name)
    assert.equal(result.reason, 'manual_draft_acceptance_invalid', name)
    assert.match(result.manual_draft_issues.join('\n'), reason, name)
    assert.equal(result.attempts, 2, name)
    assert.deepEqual(h.labels, ['check-cowork-brief', 'check-cowork-staged'], `${name}：不得叫 producer、模型或 gate`)
    if (!/canonical 已被手寫/u.test(name)) assert.ok(h.canonicalAbsent(), `${name}：canonical 不得寫`)
    assert.equal(fs.readdirSync(h.jobDir).some(n => n.startsWith('draft-acceptance-manual-')), false, `${name}：不得寫接受收據`)
    assert.equal(classifyLaneResult('cards', result)?.kind, 'blocked', name)
    assert.notEqual((await runCardJob({ ...h.f.options, now: new Date('2026-09-18T20:50:00+08:00'), check: true })).status, 'ALREADY_VERIFIED', name)
  }
})
test('EP60 自然時序人工補救：升格中途中斷，下一個 tick（含 23:00 後）只續 producer 與復核，不重讀人工簽、不扣輪次', async t => {
  const h = ep60Natural(t)
  const { f, labels, receipt, writeCanonical } = h
  await h.exhaust()
  h.repairDraft(); h.signManual('claude'); h.signManual('codex')
  const crashed = await h.run('20:40', { release: () => { fs.appendFileSync(receipt, '{"stage":"PREPARING"}\n'); return 1 } })
  assert.equal(crashed.status, 'RELEASE_BLOCKED')
  assert.match(crashed.next_action, /只續跑 producer/u)
  assert.equal((await runCardJob({ ...f.options, now: new Date('2026-09-18T20:50:00+08:00'), check: true })).status, 'RELEASE_BLOCKED')
  // A later edit to a manual signature cannot reopen drawing or a new acceptance.
  fs.appendFileSync(h.manual('codex'), 'later note\n')
  labels.length = 0
  const resumed = await h.run('23:10', { release: () => { writeCanonical(); return 0 } })
  assert.equal(resumed.status, 'CARDS_VERIFIED')
  assert.equal(resumed.attempts, 2)
  assert.equal(resumed.draft_acceptance, crashed.draft_acceptance)
  assert.match(labels[0], releaseLabel(f.ep))
  assert.deepEqual(labels.slice(1), [...RELEASE_REATTEST_LABELS, ...GATE_LABELS])
  assert.equal(fs.readdirSync(h.jobDir).filter(n => n.startsWith('draft-acceptance-manual-')).length, 1)
})
test('EP60 人工接受並升格後任一 QA gate 紅：canonical 已凍結但 --check、下一個 tick、23:00 後都不冒稱完成', async t => {
  const h = ep60Natural(t)
  const { f, labels } = h
  await h.exhaust()
  h.repairDraft(); h.signManual('claude'); h.signManual('codex')
  let red = 'check-card-qa'
  const base = h.run
  const withRedGate = (hhmm, extra) => runCardJob({ ...f.options, now: new Date(`2026-09-18T${hhmm}:00+08:00`), ...extra,
    runner: async (file, args, options) => {
      const script = path.basename(args[0] ?? '').replace(/\.mjs$/u, '')
      if (script === red && !args.includes('--release-rebind') && !args.includes('--scope-extend')) { labels.push(script); return { code: 1 } }
      return (await h.runner({}))(file, args, options)
    } })
  for (const gate of ['check-card-qa', 'check-forecast-contracts']) {
    red = gate
    const promoted = await withRedGate(gate === 'check-card-qa' ? '20:40' : '20:45')
    assert.equal(promoted.status, 'REVIEW_REQUIRED', gate)
    assert.equal(h.canonicalAbsent(), false, '已升格：canonical 存在')
    assert.equal(classifyLaneResult('cards', promoted)?.kind, 'blocked', gate)
    assert.equal((await runCardJob({ ...f.options, now: new Date('2026-09-18T20:50:00+08:00'), check: true })).status, 'REVIEW_REQUIRED', `${gate}：--check 不得綠`)
  }
  labels.length = 0
  const late = await withRedGate('23:10')
  assert.equal(late.status, 'REVIEW_REQUIRED', '23:00 後續跑仍紅')
  assert.equal(labels.some(label => label === 'producer' || label.endsWith('-attest')), false, '不重畫、不重買 attestation')
  assert.equal(late.attempts, 2)
  labels.length = 0
  const green = await base('23:20')
  assert.equal(green.status, 'CARDS_VERIFIED')
  assert.deepEqual(labels.slice(1), ['process-rebind', ...GATE_LABELS])
})
test('EP60 release completion 必須一份 Claude 與一份 Codex；兩份同模型即使在 transition 收據裡也不算完成', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'release-completed-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const ep = 'ep60'
  const claudeA = `${ep}/reviews/claude-release-attest-1.md`
  const claudeB = `${ep}/reviews/claude-release-attest-2.md`
  const codex = `${ep}/reviews/codex-release-attest-1.md`
  const jobDir = path.join(root, 'data/card-jobs', ep)
  fs.mkdirSync(jobDir, { recursive: true })
  fs.mkdirSync(path.join(root, ep), { recursive: true })
  fs.writeFileSync(path.join(jobDir, 'friday-release.jsonl'), '{"stage":"FROZEN"}\n')
  const render = paths => fs.writeFileSync(path.join(root, ep, 'card-render-receipt.json'), JSON.stringify({
    audit_history: [{ action: 'scope_extension', review_evidence: paths.map(rel => ({ rel: rel.replace(`${ep}/`, '') })) }],
  }))
  render([claudeA, claudeB])
  assert.equal(releaseCompleted(root, ep, [claudeA, claudeB]), false)
  render([claudeA, codex])
  assert.equal(releaseCompleted(root, ep, [claudeA, codex]), true)
})
test('EP60 G3：驗收回執的 review_paths 若不是升格後兩份當版復核（例如舊版人工補簽），--check 與任何 tick 都不得沿用綠燈', async t => {
  const h = ep60Natural(t)
  const { f } = h
  await h.exhaust()
  h.repairDraft(); h.signManual('claude'); h.signManual('codex')
  assert.equal((await h.run('20:40')).status, 'CARDS_VERIFIED')
  // The shape pre-fix code wrote after a manual verify: manual signatures on
  // the current subject/source, evidence map re-bound to them.
  h.signManual('claude', { projection: false }); h.signManual('codex', { projection: false })
  const statePath = path.join(h.jobDir, 'latest.json')
  const state = JSON.parse(fs.readFileSync(statePath))
  const manualPaths = ['claude', 'codex'].map(who => `data/card-jobs/${f.ep}/manual-${who}-review.md`)
  const fileSha = rel => crypto.createHash('sha256').update(fs.readFileSync(path.join(f.root, rel))).digest('hex')
  state.review_paths = manualPaths
  delete state.draft_acceptance // pre-fix manual verify never promoted, so it had no acceptance
  state.verified_evidence_sha256 = Object.fromEntries([`${f.ep}/card-render-receipt.json`, `${f.ep}/card-process-receipt.json`,
    `${f.ep}/visual-signoff.json`, ...manualPaths].sort().map(rel => [rel, fs.existsSync(path.join(f.root, rel)) ? fileSha(rel) : null]))
  fs.writeFileSync(statePath, JSON.stringify(state))
  const check = await runCardJob({ ...f.options, now: new Date('2026-09-18T20:50:00+08:00'), check: true })
  assert.notEqual(check.status, 'ALREADY_VERIFIED', '--check')
  const tick = await h.run('20:55')
  assert.notEqual(tick.status, 'ALREADY_VERIFIED', 'in-window tick')
  assert.notEqual(tick.status, 'CARDS_VERIFIED', 'in-window tick')
  fs.writeFileSync(statePath, JSON.stringify(state))
  const late = await h.run('23:10')
  assert.notEqual(late.status, 'ALREADY_VERIFIED', '23:00 後')
})
test('EP60 --verify-reviewed：播出日 23:00 後走同一條人工草稿升格；缺 projection 簽不升格，之後的 tick 認得完成', async t => {
  const h = ep60Natural(t, { freeze: true })
  const { f, labels } = h
  await h.exhaust({ fourth: false })
  const deadline = await h.run('23:10')
  assert.equal(deadline.status, 'REPAIR_REQUIRED')
  assert.equal(deadline.reason, 'card_deadline_passed_unverified')
  // Code's post-deadline repair re-renders the draft card-data too: a bound
  // source changed after the last automatic round, so each signer must ACK it.
  h.repairDraft()
  const cardData = `${f.ep}/${path.basename(h.cardDir)}/card-data.json`
  fs.writeFileSync(path.join(f.root, cardData), '{"draft":true,"episode":"EP60","repaired":1}\n')
  h.signManual('claude', { ack: [cardData] }); h.signManual('codex', { projection: false, ack: [cardData] })
  labels.length = 0
  const verify = { episodeArg: f.ep, verifyReviewedOnly: true }
  const refused = await h.run('23:30', {}, verify)
  assert.equal(refused.status, 'REPAIR_REQUIRED')
  assert.equal(refused.reason, 'manual_draft_acceptance_invalid')
  assert.match(refused.manual_draft_issues.join('\n'), /manual-codex-review\.md 未對當版草稿/u)
  assert.deepEqual(labels, [])
  assert.ok(h.canonicalAbsent())
  h.signManual('codex')
  const unacknowledged = await h.run('23:32', {}, verify)
  assert.equal(unacknowledged.reason, 'manual_draft_acceptance_invalid')
  assert.match(unacknowledged.manual_draft_issues.join('\n'), /manual-codex-review\.md 缺 CARD_SOURCE_CHANGE_ACK/u)
  assert.ok(h.canonicalAbsent())
  h.signManual('codex', { ack: [cardData] })
  const crashed = await h.run('23:35', { release: () => { fs.appendFileSync(h.receipt, '{"stage":"PREPARING"}\n'); return 1 } }, verify)
  assert.equal(crashed.status, 'RELEASE_BLOCKED')
  labels.length = 0
  const verified = await h.run('23:40', { release: () => { h.writeCanonical(); return 0 } }, verify)
  assert.equal(verified.status, 'CARDS_VERIFIED', '--verify-reviewed 續跑同一份接受收據，不重讀人工簽')
  assert.equal(verified.verification_mode, 'reviewed_postdeadline')
  assert.equal(verified.attempts, 2)
  assert.equal(verified.draft_acceptance, crashed.draft_acceptance)
  assert.match(labels[0], releaseLabel(f.ep))
  assert.deepEqual(labels.slice(1), [...RELEASE_REATTEST_LABELS, ...GATE_LABELS])
  assert.equal((await h.run('23:50')).status, 'ALREADY_VERIFIED')
})
test('EP60 G3：producer 回 0 但發行收據最後不是 FROZEN（違反 producer 契約），不得 CARDS_VERIFIED', async t => {
  const { f, labels, runner, receipt } = ep60Round(t)
  const release = () => {
    for (const name of ['frozen-calls.json', 'forecast-contracts.json', 'published-calls.json']) {
      fs.writeFileSync(path.join(f.root, f.ep, name), `{"episode":"EP60","file":"${name}"}\n`)
    }
    fs.appendFileSync(receipt, '{"stage":"PROMOTED"}\n')
    return 0
  }
  const result = await runCardJob({ ...f.options, runner: runner({ release }) })
  assert.equal(result.status, 'REVIEW_REQUIRED')
  assert.ok(labels.includes('check-card-qa'), '外部 gate 全綠也不夠')
  assert.notEqual((await runCardJob({ ...f.options, check: true })).status, 'ALREADY_VERIFIED')
})
test('EP60 人工草稿簽收：驗簽後、寫接受收據前來源被換版（TOCTOU），不升格', async t => {
  const h = ep60Natural(t)
  await h.exhaust()
  h.repairDraft(); h.signManual('claude'); h.signManual('codex')
  h.labels.length = 0
  const result = await h.run('20:40', {}, { producerBusy: () => {
    fs.writeFileSync(path.join(h.f.root, h.f.ep, 'market-pack.json'), '{"close":102}\n'); return false } })
  assert.equal(result.status, 'REPAIR_REQUIRED')
  assert.match(result.next_action, /人工簽收後來源、卡面或草稿投影又變動/u)
  assert.equal(h.labels.some(label => label.startsWith('release:')), false)
  assert.ok(h.canonicalAbsent())
})

function ep62TrialRound(t, { sourceFreeze=false }={}) {
  const f=fixture(t,{episode:62,nested:true});f.writeBrief();f.populate()
  const file=path.join(f.root,'case.json');fs.writeFileSync(file,JSON.stringify({stocks:[{code:'9991'}]}))
  // The actual Python scanner main writes the trial lane, raw CAS and policy.
  const scanRun=spawnSync('python3',[path.join(import.meta.dirname,'testlib/q1-trial-fixture.py'),'--root',f.root,'--case',file],{encoding:'utf8'})
  assert.equal(scanRun.status,0,scanRun.stderr)
  writePromotedAudienceBrief(f)
  const dir=path.join(f.root,f.ep)
  const scanFile=path.join(dir,'biaotai-scan.json');const scan=JSON.parse(fs.readFileSync(scanFile));scan.selection_preflight={gate:'PASS'}
  fs.writeFileSync(scanFile,JSON.stringify(scan))
  fs.writeFileSync(path.join(dir,'selection-preflight.json'),'{"gate":"PASS"}')
  fs.writeFileSync(path.join(dir,'selection-first-pass.json'),'{}')
  const shaFile=name=>crypto.createHash('sha256').update(fs.readFileSync(path.join(dir,name))).digest('hex')
  fs.writeFileSync(path.join(dir,'selection-finalization.json'),JSON.stringify({episode:f.ep,scan_sha256:shaFile('biaotai-scan.json'),receipt_sha256:shaFile('selection-preflight.json'),first_pass_sha256:shaFile('selection-first-pass.json')}))
  fs.writeFileSync(path.join(f.root,'data/strategy-evaluation/research-mainline-shadow-index.json'),'broken research index')
  fs.writeFileSync(path.join(dir,'research-mainline-shadow-settlement.json'),'broken shadow settlement')
  if(sourceFreeze){
    const briefPath=path.join(dir,'cowork/brief.research.json')
    const receipt=(role,rel)=>{const bytes=fs.readFileSync(path.join(f.root,rel));return {role,path:rel,bytes:bytes.length,producer_lane:'none',sha256:crypto.createHash('sha256').update(bytes).digest('hex')}}
    fs.writeFileSync(briefPath,JSON.stringify({episode:f.ep,phase:'research',required_inputs:[receipt('audience_and_tone','audience-and-tone.md'),receipt('voice_profile','voice-profile-奎叔.md'),receipt('card_format_system','card-format-system.md')],optional_inputs:[]}))
    const briefSha=crypto.createHash('sha256').update(fs.readFileSync(briefPath)).digest('hex')
    freezeBoundMethods({podcastDir:f.root,episode:f.ep,briefSha256:briefSha})
    fs.writeFileSync(path.join(dir,'cowork/source-freeze.json'),JSON.stringify({schema_version:'podcast-source-freeze/v1',episode:f.ep,brief_research_sha256:briefSha}))
  }
  f.options.now=new Date('2026-10-09T20:00:00+08:00')
  return f
}

test('EP62 card job broken research index does not block; concurrent shadow writes are unprotected; trial draft failure is notified, nonzero and sticky',async t=>{
  const f=ep62TrialRound(t);const labels=[]
  const runner=async (_file,args)=>{
    const script=path.basename(args[0]??'');labels.push(script)
    if(script==='launch-claude.sh'){
      fs.writeFileSync(path.join(f.root,f.ep,'research-mainline-shadow-issuance.json'),'shadow writer committed during production')
    }
    if(script==='prepare-q1-rule-trial-draft.mjs')return {code:2}
    return {code:0}
  }
  const result=await runCardJob({...f.options,producerBusy:()=>false,runner})
  assert.equal(result.status,'RELEASE_BLOCKED',JSON.stringify(result))
  assert.equal(result.error_code,'Q1_TRIAL_DRAFT_BLOCKED')
  assert.equal(result.effective_policy_ref,undefined)
  assert.equal(result.process_settlement,undefined)
  assert.ok(labels.includes('prepare-q1-rule-trial-draft.mjs'))
  assert.equal(classifyLaneResult('cards',result).kind,'blocked')
  assert.equal(tickExitCode({cards:result},{cards:true}),4)
  const checked=await runCardJob({...f.options,check:true,runner:()=>assert.fail('check must be read-only')})
  assert.equal(checked.status,'RELEASE_BLOCKED')
  // This assertion executes snapshot() after a *successful* deterministic
  // draft/render stage, so keeping the old protection list fails this test.
  fs.rmSync(path.join(f.root,'data/card-jobs',f.ep),{recursive:true,force:true})
  let reviewed=false
  const concurrent=await runCardJob({...f.options,producerBusy:()=>false,runner:async (_file,args)=>{
    const script=path.basename(args[0]??'')
    if(script==='launch-claude.sh')fs.writeFileSync(path.join(f.root,f.ep,'research-mainline-shadow-issuance.json'),'another shadow revision')
    if(script==='launch-codex.sh') {reviewed=true;return {code:1}}
    return {code:0}
  }})
  assert.equal(reviewed,true,JSON.stringify(concurrent))
  assert.equal(concurrent.status,'REVIEW_REQUIRED')
})

test('EP62 --verify-reviewed bypasses missing/malformed research entry without launching a model',async t=>{
  const f=ep62TrialRound(t,{sourceFreeze:true});let models=0
  const result=await runCardJob({...f.options,episodeArg:'ep62',verifyReviewedOnly:true,now:new Date('2026-10-10T12:00:00+08:00'),producerBusy:()=>false,
    runner:async (_file,args)=>{if(args.some(a=>/launch-(claude|codex)\.sh$/.test(a)))models++;return {code:0}}})
  assert.equal(result.status,'REPAIR_REQUIRED',JSON.stringify(result)) // no signatures yet
  assert.equal(result.process_settlement,undefined);assert.equal(result.effective_policy_ref,undefined)
  assert.equal(models,0)
})

test('EP62 replay failure at card source boundary returns INPUT_BLOCKED and persists it without buying models',async t=>{
  const f=ep62TrialRound(t);const scan=JSON.parse(fs.readFileSync(path.join(f.root,f.ep,'biaotai-scan.json')))
  const raw=path.join(f.root,path.dirname(scan.q1_rule_trial.snapshot_ref.path),scan.q1_rule_trial.snapshot.sources[0].path)
  fs.appendFileSync(raw,' ')
  const result=await runCardJob({...f.options,producerBusy:()=>false,runner:()=>assert.fail('invalid replay must precede a paid round')})
  assert.equal(result.status,'INPUT_BLOCKED');assert.match(result.input_errors.join(' '),/revenue raw SHA drift/)
  assert.equal(JSON.parse(fs.readFileSync(path.join(f.root,'data/card-jobs',f.ep,'latest.json'))).status,'INPUT_BLOCKED')
  // Also corrupt the source *after* initial validation: this reaches the
  // unguarded post-render snapshot boundary, rather than the early guard.
  const later=ep62TrialRound(t);const laterScan=JSON.parse(fs.readFileSync(path.join(later.root,later.ep,'biaotai-scan.json')))
  const laterRaw=path.join(later.root,path.dirname(laterScan.q1_rule_trial.snapshot_ref.path),laterScan.q1_rule_trial.snapshot.sources[0].path)
  let corrupted=false
  const afterRender=await runCardJob({...later.options,producerBusy:()=>false,runner:async (_file,args)=>{
    if(path.basename(args[0]??'')==='prepare-q1-rule-trial-draft.mjs'){fs.appendFileSync(laterRaw,' ');corrupted=true}
    return {code:0}
  }})
  assert.equal(corrupted,true)
  assert.equal(afterRender.status,'INPUT_BLOCKED');assert.match(afterRender.input_errors.join(' '),/revenue raw SHA drift/)
})
