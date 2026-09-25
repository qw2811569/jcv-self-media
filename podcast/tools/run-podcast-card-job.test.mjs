import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawn } from 'node:child_process'
import { inspectCardSets, runCardJob, runChild, cardSubject, cardSourceSnapshot, reconcileOrphanedCardRun, cardModelUsage, releaseProducerBusy, fridayFinalizationInputError } from './run-podcast-card-job.mjs'
import { buildManifest, loadEpisodeContract } from './lib/episode-contract.mjs'
import { classifyLaneResult, tickExitCode } from './lib/production-notify.mjs'
import { productionCost } from './report-podcast-production-cost.mjs'
import { freezeBoundMethods } from './lib/bound-method-snapshots.mjs'

function fixture(t, { slot = 'fri', episode = 56 } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'card-worker-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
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
  const before = cardSourceSnapshot(f.root, f.ep)
  assert.equal(Object.hasOwn(before, 'card-format-system.md'), false)
  assert.equal(Object.keys(before).some(p => p.includes('method-snapshots/')), true)
  fs.writeFileSync(path.join(f.root, 'card-format-system.md'), 'new edition\n')
  assert.deepEqual(cardSourceSnapshot(f.root, f.ep), before)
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
test('圖卡模型用量只讀本次 log 區段，跨退件輪保留；缺回執不是零成本', async t => {
  const f = fixture(t); f.writeBrief(); f.populate()
  assert.equal(cardModelUsage('tokens used\n1,234\n', 'codex-card-review').total_tokens, 1234)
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
test('未有原料、歷史 EP54、非錄製日不會啟動付費模型', async t => {
  const f = fixture(t)
  const runner = () => assert.fail('不得叫模型')
  assert.equal((await runCardJob({ ...f.options, runner })).status, 'WAITING_RAW_DATA')
  f.writeBrief()
  assert.equal((await runCardJob({ ...f.options, runner, now: new Date('2026-09-19T16:00:00+08:00') })).status, 'NOT_DUE')
  const old = fixture(t, { episode: 54 })
  old.writeBrief()
  assert.equal((await runCardJob({ ...old.options, runner })).status, 'NOT_DUE')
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
  assert.equal((await runCardJob({ ...ok.options, check: true })).status, 'PRESENT_UNVERIFIED')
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
  write({ ...legal, weekly_scorecard: '每週對帳單/EP57-每週對帳單-latest.jpg' })
  const renamed = sets().find(s => s.role === 'weekly_scorecard')
  assert.equal(renamed.status, 'MISSING')
  assert.ok(renamed.missing.some(m => m.includes('與 episode contract 固定路徑不符')))
  write({ ...legal, sector_board: legal.weekly_scorecard })
  assert.equal(sets().find(s => s.role === 'sector_board').status, 'MISSING')
})
