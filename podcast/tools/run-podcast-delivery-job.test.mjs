import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { runDeliveryJob, deliverySubject, deliveryInputs, adoptDelivery, deliveryProposal, inspectDeliveryEvidence, reviewerContext, reviewModelUsage } from './run-podcast-delivery-job.mjs'
import { validateCoworkSelfReview } from './lib/cowork-editorial-review.mjs'
import { checkRecordingReady } from './check-recording-ready.mjs'
import { withProductionLock, productionLockPath } from './lib/production-lock.mjs'
import { classifyLaneResult, renderNotification } from './lib/production-notify.mjs'
import { productionCost } from './report-podcast-production-cost.mjs'
import { freezeBoundMethods } from './lib/bound-method-snapshots.mjs'
import { recordingProjection, syncRecordingNotion, readbackDigest } from './lib/notion-recording-delivery.mjs'
import { inspectCoworkHandoff } from './run-cowork-handoff.mjs'

function fixture(t, ep = 'ep55', slot = 'wed') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'delivery-worker-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const date = slot === 'wed' ? '2026-09-16' : '2026-09-18'
  const write = (p, value) => { fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true }); fs.writeFileSync(path.join(root, p), typeof value === 'string' ? value : JSON.stringify(value)) }
  write('tools/episode-types.json', fs.readFileSync(path.join(import.meta.dirname, 'episode-types.json'), 'utf8'))
  write('episode-registry.json', { schema_version: 1, active_episode: ep, episodes: { [ep]: { episode: Number(ep.slice(2)), air_date: date, weekday: slot, slot_type: slot, status: 'in_production', previous_published_episode: 'ep53', exception: null } } })
  for (const phase of ['research', 'writing']) write(`${ep}/cowork/brief.${phase}.json`, { required_inputs: [] })
  write(`${ep}/cowork/staged/research-pack.md`, 'isolated research')
  write(`${ep}/cowork/staged/broadcast-script.md`, '# 第一段\n大家好，市場觀察。\n# 第二段\n每週對帳單。\n# 第三段\n持倉。')
  write(`${ep}/cowork/staged/title-and-description.md`, `## 推薦標題\nEP.${ep.slice(2)}｜隔離測試\n## 節目描述\n觀察市場。\n非投資建議。`)
  write(`${ep}/cowork/review.md`, 'fixture self review; inspector is injected')
  const activity = { models: 0, claudeEnvs: [], gates: 0, remoteWrites: 0, pagesCreated: 0, acquisitions: 0, releases: 0, failNotion: false, reject: false, claudeReject: false, claudeAccept: false, mutateInput: false, notices: [], order: [] }
  const job = `data/delivery-jobs/${ep}`
  const sign = (subject, n) => {
    const candidateFile = path.join(root, job, `round-${n}/voice-candidates.json`)
    return { verdict: 'ACCEPT', subject_sha256: subject, issues: [], reason: 'fixture only; does not assert any real editorial or financial quality. '.repeat(2),
      ...(Number(ep.slice(2)) >= 59 ? { voice_defense_audit: {
        script_sha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(root, job, `round-${n}/snapshot/broadcast-script.md`))).digest('hex'),
        candidates_sha256: crypto.createHash('sha256').update(fs.readFileSync(candidateFile)).digest('hex'),
        dispositions: Object.fromEntries(JSON.parse(fs.readFileSync(candidateFile, 'utf8')).candidates.map(row => [row.id, 'KEEP'])),
      } } : {}) }
  }
  const runner = async (file, args, options) => {
    if (file !== '/bin/bash') { activity.gates++; return { code: 0 } }
    assert.equal(activity.acquisitions, activity.releases, 'read-only model review must not hold Cowork writer guard')
    activity.models++
    if (args.some(a => a.endsWith('launch-claude.sh'))) activity.claudeEnvs.push(options?.env)
    const brief = path.basename(args.at(-1)), n = JSON.parse(fs.readFileSync(path.join(root, job, 'latest.json'))).attempts
    activity.order.push(brief)
    if (brief === `claude-${n}.md`) {
      write(`${job}/claude-review-${n}.md`, 'independent Claude fixture review')
      if (activity.claudeAccept && !activity.claudeReject) {
        const state = JSON.parse(fs.readFileSync(path.join(root, job, 'latest.json'), 'utf8'))
        const round = state.rounds.at(-1)
        write(`${job}/claude-initial-${n}.json`, { round: round.round, input_sha256: state.input_sha256,
          review_context_sha256: round.reviewer_context.sha256, verdict: 'ACCEPT', issues: [] })
      }
      if (activity.claudeReject) {
        const state = JSON.parse(fs.readFileSync(path.join(root, job, 'latest.json'), 'utf8'))
        const round = state.rounds.at(-1)
        write(`${job}/claude-initial-${n}.json`, { round: round.round, input_sha256: state.input_sha256,
          review_context_sha256: round.reviewer_context.sha256, verdict: 'REJECT', issues: ['同版資料口徑錯誤，必須先修稿'],
          ...(activity.claudeQuestion ? { owner_question: activity.claudeQuestion } : {}) })
      }
    }
    if (brief === `codex-${n}.md`) {
      for (const name of ['research-claude.md', 'research-codex.md', 'editorial-debate.md', 'editorial-thesis.md', 'audience-brief.json', 'rundown.md', 'script-focus-contract.json']) write(`${job}/proposal-${n}/${name}`, name === 'research-claude.md' ? 'independent Claude fixture review' : `isolated ${name}`)
      const review = sign(deliverySubject(root, ep, n), n)
      if (activity.reject) { review.verdict = 'REJECT'; review.issues = activity.rejectIssues ?? ['factual contradiction']; if (activity.codexQuestion) review.owner_question = activity.codexQuestion }
      write(`${job}/codex-review-${n}.json`, review)
    }
    if (brief === `confirm-${n}.md`) {
      const decision = sign(deliverySubject(root, ep, n), n)
      if (activity.finalReject) { decision.verdict = 'REJECT'; decision.issues = activity.rejectIssues ?? ['final unresolved finding'] }
      write(`${job}/claude-final-${n}.json`, decision)
      if (activity.mutateInput) write(`${ep}/cowork/staged/research-pack.md`, 'changed during review')
    }
    return { code: 0 }
  }
  let page, blocks = []
  const client = { close() {}, async call(name, a) {
    if (name === 'API_post_search') return { results: [], has_more: false }
    if (name === 'API_retrieve_a_database') return { properties: { 名稱: { type: 'title' } } }
    if (name === 'API_post_page') { activity.remoteWrites++; activity.pagesCreated++; activity.order.push('notion-page'); page = { id: 'p1', url: 'https://notion.so/p1', parent: a.parent, properties: { 名稱: { type: 'title', ...a.properties.名稱 } } }; return page }
    if (name === 'API_retrieve_a_page') return page
    if (name === 'API_get_block_children') return { results: structuredClone(blocks), has_more: false }
    if (name === 'API_patch_block_children') { activity.remoteWrites++; blocks.push(...a.children.map((b,i) => ({ ...b, id: `b${blocks.length+i}` }))); return { results: [] } }
    assert.fail(name)
  } }
  const options = { podcastDir: root, workspaceRoot: root, now: new Date(`${date}T17:00:00+08:00`), runner,
    inspect: () => ({ state: 'SELF_REVIEWED_DRAFT' }),
    acquire: () => { activity.acquisitions++; return { token: 'test-token' } },
    release: ({ token }) => { assert.equal(token, 'test-token'); activity.releases++ },
    reconcile: () => {},
    notionClient: async () => { if (activity.failNotion) throw Error('NOTION_MCP_TIMEOUT'); return client },
    notifyRecordable: async result => { activity.notices.push(structuredClone(result)); activity.order.push(`notice:${result.status}`) },
  }
  return { root, ep, write, options, activity, job, notion: () => ({ page, blocks }) }
}
test('交付互審只計本次模型輸出：Claude 快取與 Codex tokens 分開記，機械 gate 不冒充模型', async t => {
  assert.deepEqual(reviewModelUsage('tokens used\n1,234\n', 'codex-review'), { source: 'codex-cli-trailer', total_tokens: 1234 })
  assert.equal(reviewModelUsage('tokens used\n1,234\n', 'recording-ready'), null)
  assert.equal(reviewModelUsage('not a model receipt', 'claude-review'), null)
  const f = fixture(t, 'ep58', 'fri')
  const original = f.options.runner
  f.options.runner = async (file, args, options) => {
    const result = await original(file, args, options)
    if (file === '/bin/bash') {
      const name = path.basename(args.at(-1))
      if (name.startsWith('codex-')) fs.appendFileSync(options.log, '\ntokens used\n4,567\n')
      else fs.appendFileSync(options.log, `${JSON.stringify({ type: 'result', usage: { input_tokens: 10, cache_read_input_tokens: 20, cache_creation_input_tokens: 30, output_tokens: 40 }, total_cost_usd: 0.5 })}\n`)
    }
    return result
  }
  const state = await runDeliveryJob(f.options)
  assert.equal(state.status, 'DELIVERED', state.error)
  assert.deepEqual(state.steps.filter(step => step.usage).map(step => [step.label, step.usage.source]), [
    ['claude-review', 'claude-cli-result'], ['codex-review', 'codex-cli-trailer'], ['claude-final-review', 'claude-cli-result'],
  ])
  assert.equal(state.steps.find(step => step.label === 'codex-review').usage.total_tokens, 4567)
  assert.equal(state.steps.find(step => step.label === 'claude-review').usage.prompt_tokens_including_cache, 60)
  assert.equal(state.steps.find(step => step.label === 'claude-final-review').usage.total_cost_usd, 0.5)
  assert.ok(state.steps.every(step => Number.isInteger(step.duration_ms) && step.duration_ms >= 0))
  assert.equal(state.model_usage_history.length, 3)
  assert.deepEqual(state.model_usage_history.map(step => step.label), ['claude-review', 'codex-review', 'claude-final-review'])
  assert.ok(state.model_usage_history.every(step => step.usage_status === 'recorded'))
  assert.ok(state.model_usage_history.every(step => step.log_offset_end >= step.log_offset_start))
  const cost = productionCost(f.root, f.ep)
  assert.equal(cost.lanes.delivery.calls.length, 3, 'report must consume the real delivery receipt')
  assert.equal(cost.missing_usage_calls, 0)
  assert.equal(cost.known_tokens.codex_total, 4567)
  assert.equal(cost.known_cost_usd, 1)
  assert.equal((await runDeliveryJob(f.options)).model_usage_history.length, 3, 'unchanged polling must not charge a model again')
  assert.deepEqual(f.activity.claudeEnvs.map(env => env.CLAUDE_LOCAL_OUTPUT_FORMAT), ['json', 'json'])
})
test('主筆逾時留下 marker，即使 staged 可過自審也不得先付費互審或同步', async t => {
  for (const duringAcquire of [false, true]) {
    const f = fixture(t, 'ep56', 'fri')
    const mark = () => f.write(`${f.ep}/cowork/author-transaction.json`, '{}')
    if (!duringAcquire) mark()
    const result = await runDeliveryJob({ ...f.options, acquire: () => {
      f.activity.acquisitions++; mark(); return {token:'test-token'}
    } })
    assert.equal(result.status, 'AUTHOR_TRANSACTION_BLOCKED')
    assert.equal(f.activity.models, 0); assert.equal(f.activity.remoteWrites, 0)
    assert.equal(f.activity.acquisitions, f.activity.releases)
  }
})
test('Wednesday and Friday: three separate model calls, exact adoption, recording gate then Notion; retry no paid models', async t => {
  for (const [ep, slot] of [['ep55', 'wed'], ['ep56', 'fri']]) {
    const f = fixture(t, ep, slot)
    const first = await runDeliveryJob(f.options)
    assert.equal(first.status, 'DELIVERED', first.error)
    assert.equal(f.activity.models, 3); assert.equal(f.activity.gates, 1)
    assert.ok(first.model_usage_history.every(step => step.usage_status === 'missing_receipt'))
    const context = JSON.parse(fs.readFileSync(path.join(f.root, first.accepted.reviewer_context.path), 'utf8'))
    assert.equal(context.briefs.length, 2)
    assert.equal(crypto.createHash('sha256').update(JSON.stringify(context)).digest('hex'), first.accepted.reviewer_context.sha256)
    for (const file of ['claude-1.md', 'codex-1.md', 'confirm-1.md']) {
      const prompt = fs.readFileSync(path.join(f.root, f.job, file), 'utf8')
      assert.match(prompt, /round-1\/review-context\.json/u)
      assert.match(prompt, /brief\.research\.json/u)
      assert.match(prompt, /brief\.writing\.json/u)
      assert.match(prompt, /round-1\/snapshot\/.*三份當輪快照/u)
      assert.match(prompt, /勿改讀可能在互審期間變動的staged檔/u)
      assert.match(prompt, /執行器每次模型呼叫最多\d+分鐘/u)
      assert.doesNotMatch(prompt, /20分鐘內交出/u)
      assert.match(prompt, /第二段必查產業傳導、具名同層公司比較/u)
      assert.match(prompt, /現價隱含期待，以及反證或留現金選項/u)
      assert.match(prompt, /來源不清或矛盾才開brief的role→path原件/u)
      assert.match(prompt, /voice_profile §13B.*作者自保旁白/u)
    }
    const finalPrompt = fs.readFileSync(path.join(f.root, f.job, 'confirm-1.md'), 'utf8')
    assert.match(finalPrompt, /先讀.*claude-review-1\.md與.*codex-review-1\.json兩方原文/u)
    assert.match(finalPrompt, /本輪只在具體規範分歧時定點讀相應章節/u)
    assert.doesNotMatch(finalPrompt, /先讀cowork-workflow\.md、editorial-method\.md/u)
    assert.match(fs.readFileSync(path.join(f.root, f.job, 'codex-1.md'), 'utf8'), /獨立於Claude memo提出自己的最強反例/u)
    assert.deepEqual(f.activity.claudeEnvs.map(env => [env.CLAUDE_MODEL, env.CLAUDE_CODE_EFFORT_LEVEL]), [
      ['claude-opus-5-5', 'medium'], ['claude-opus-5-5', 'medium'],
    ])
    if (slot === 'fri') {
      for (const file of ['claude-1.md', 'codex-1.md', 'confirm-1.md']) {
        assert.match(fs.readFileSync(path.join(f.root, f.job, file), 'utf8'), /parent_published_calls 與 input_dispositions\.parent_friday_transcript 所在的上一個週五；prior_actual_transcript 是播出日前最近一集已發布實錄（週五集時通常是週三），只對照口條，不是上週五/u)
        assert.match(fs.readFileSync(path.join(f.root, f.job, file), 'utf8'), /價格有漲跌不等於升級／降級/u)
        assert.match(fs.readFileSync(path.join(f.root, f.job, file), 'utf8'), /大盤外資總額與殖利率可管總曝險，不得單憑它們把不同產業一起降級/u)
        assert.match(fs.readFileSync(path.join(f.root, f.job, file), 'utf8'), /即使末段已有「現金第一」，前面若還逐檔重播上週的查核表也要 REJECT/u)
        assert.match(fs.readFileSync(path.join(f.root, f.job, file), 'utf8'), /只開上週的獎、只逐檔觀察.*下週產業相對優先序，必須 REJECT/u)
        assert.match(fs.readFileSync(path.join(f.root, f.job, file), 'utf8'), /沒有族群勝出、現金優先，不算缺漏/u)
        assert.match(fs.readFileSync(path.join(f.root, f.job, file), 'utf8'), /不要求預填晚間四象限個股名單/u)
        assert.match(fs.readFileSync(path.join(f.root, f.job, file), 'utf8'), /這是內容 REJECT 條件/u)
      }
      assert.deepEqual(first.accepted.review_roles, { author: 'claude-code', claude: 'same-model-second-read', codex: 'cross-model-independent-review' })
      const memo = fs.readFileSync(path.join(f.root, f.job, 'claude-1.md'), 'utf8')
      const codex = fs.readFileSync(path.join(f.root, f.job, 'codex-1.md'), 'utf8')
      assert.match(memo, /同模型第二讀者/u)
      assert.doesNotMatch(memo, /Claude Code獨立反證者|已由Cowork主筆/u)
      assert.match(codex, /由本機 Claude Code整合/u)
    } else {
      for (const file of ['claude-1.md', 'codex-1.md', 'confirm-1.md']) {
        assert.doesNotMatch(fs.readFileSync(path.join(f.root, f.job, file), 'utf8'), /週五第二段若只開上週的獎/u)
      }
    }
    assert.equal(fs.readFileSync(path.join(f.root, ep, 'draft.md'), 'utf8'), fs.readFileSync(path.join(f.root, ep, 'cowork/staged/broadcast-script.md'), 'utf8'))
    const writes = f.activity.remoteWrites
    assert.equal((await runDeliveryJob(f.options)).status, 'DELIVERED')
    assert.equal(f.activity.models, 3); assert.equal(f.activity.remoteWrites, writes)
    assert.equal(f.activity.acquisitions, f.activity.releases)
  }
})
test('EP59+ 口吻候選雙簽缺件、錯版或漏判一個 id 都不得交付', async t => {
  for (const [target, damage] of [
    ['codex-1.md', decision => { delete decision.voice_defense_audit }],
    ['codex-1.md', decision => { decision.voice_defense_audit.script_sha256 = '0'.repeat(64) }],
    ['codex-1.md', decision => { decision.voice_defense_audit.candidates_sha256 = '0'.repeat(64) }],
    ['codex-1.md', decision => { delete decision.voice_defense_audit.dispositions.c001 }],
    ['codex-1.md', decision => { decision.voice_defense_audit.dispositions.c001 = 'CUT' }],
    ['confirm-1.md', decision => { delete decision.voice_defense_audit }],
  ]) {
    const f = fixture(t, 'ep60', 'fri')
    f.write(`${f.ep}/cowork/staged/broadcast-script.md`, '# 第一段\n大家好，市場觀察。\n# 第二段\n這不是估值預測。\n# 第三段\n持倉。')
    const original = f.options.runner
    f.options.runner = async (...args) => {
      const result = await original(...args)
      if (args[0] === '/bin/bash' && path.basename(args[1].at(-1)) === target) {
        const name = target === 'codex-1.md' ? 'codex-review-1.json' : 'claude-final-1.json'
        const relative = `${f.job}/${name}`
        const decision = JSON.parse(fs.readFileSync(path.join(f.root, relative), 'utf8'))
        damage(decision)
        f.write(relative, decision)
      }
      return result
    }
    const state = await runDeliveryJob(f.options)
    assert.notEqual(state.status, 'DELIVERED')
    assert.equal(f.activity.remoteWrites, 0)
    assert.match(state.error, /DELIVERY_CODEX_REVIEW_INVALID|DELIVERY_FINAL_REVIEW_INVALID/u)
  }
})
test('EP55–57 舊收據沒有 snapshot 仍可讀，不追套 EP59 口吻候選', async t => {
  const f = fixture(t, 'ep56', 'fri')
  const state = await runDeliveryJob(f.options)
  assert.equal(state.status, 'DELIVERED', state.error)
  const receiptPath = path.join(f.root, f.job, 'latest.json')
  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
  delete receipt.accepted.snapshot
  receipt.accepted_sha256 = crypto.createHash('sha256').update(JSON.stringify(receipt.accepted)).digest('hex')
  fs.writeFileSync(receiptPath, JSON.stringify(receipt))
  assert.equal(inspectDeliveryEvidence(f.root, f.ep).ok, true)
})
test('EP59+ 第二輪 diff 仍須逐一簽全稿候選，不把差分審查冒充全文', async t => {
  const f = fixture(t, 'ep60', 'fri')
  f.activity.reject = true
  assert.equal((await runDeliveryJob(f.options)).status, 'WRITING_REVIEW_REQUIRED')
  f.write(`${f.ep}/cowork/staged/broadcast-script.md`, '# 第一段\n大家好，市場觀察。\n# 第二段\n這不是估值預測。\n# 第三段\n持倉。')
  f.activity.reject = false
  const revised = await runDeliveryJob(f.options)
  assert.equal(revised.status, 'DELIVERED', revised.error)
  const prompt = fs.readFileSync(path.join(f.root, f.job, 'codex-2.md'), 'utf8')
  assert.match(prompt, /diff 模式也必讀全份候選/u)
  const candidates = JSON.parse(fs.readFileSync(path.join(f.root, f.job, 'round-2/voice-candidates.json'), 'utf8')).candidates
  assert.ok(candidates.some(row => row.text.includes('不是估值預測')))
  const audit = JSON.parse(fs.readFileSync(path.join(f.root, f.job, 'codex-review-2.json'), 'utf8')).voice_defense_audit
  assert.deepEqual(Object.keys(audit.dispositions).sort(), candidates.map(row => row.id).sort())
})
test('EP59+ 候選帳在互審期間被改，不能採用或同步 Notion', async t => {
  const f = fixture(t, 'ep60', 'fri')
  const original = f.options.runner
  f.options.runner = async (...args) => {
    const result = await original(...args)
    if (args[0] === '/bin/bash' && path.basename(args[1].at(-1)) === 'claude-1.md') {
      fs.appendFileSync(path.join(f.root, f.job, 'round-1/voice-candidates.json'), ' ')
    }
    return result
  }
  const state = await runDeliveryJob(f.options)
  assert.notEqual(state.status, 'DELIVERED')
  assert.equal(f.activity.remoteWrites, 0)
  assert.match(state.error, /DELIVERY_CODEX_REVIEW_INVALID/u)
})

test('EP59+ 候選帳少一句即使同步改收據與兩份簽核 SHA 仍不得判有效', async t => {
  const f = fixture(t, 'ep60', 'fri')
  f.write(`${f.ep}/cowork/staged/broadcast-script.md`, '# 第一段\n大家好。\n# 第二段\n這不是估值預測。\n# 第三段\n持倉。')
  const state = await runDeliveryJob(f.options)
  assert.equal(state.status, 'DELIVERED', state.error)
  const receiptFile = path.join(f.root, f.job, 'latest.json')
  const receipt = JSON.parse(fs.readFileSync(receiptFile, 'utf8'))
  const candidateFile = path.join(f.root, receipt.accepted.voice_candidates.path)
  const ledger = JSON.parse(fs.readFileSync(candidateFile, 'utf8'))
  assert.ok(ledger.candidates.length > 0)
  ledger.candidates = []
  fs.writeFileSync(candidateFile, JSON.stringify(ledger))
  const candidateSha = crypto.createHash('sha256').update(fs.readFileSync(candidateFile)).digest('hex')
  receipt.accepted.voice_candidates.sha256 = candidateSha
  for (const relative of receipt.accepted.reviews) {
    const reviewFile = path.join(f.root, relative)
    const review = JSON.parse(fs.readFileSync(reviewFile, 'utf8'))
    review.voice_defense_audit.candidates_sha256 = candidateSha
    review.voice_defense_audit.dispositions = {}
    fs.writeFileSync(reviewFile, JSON.stringify(review))
  }
  receipt.accepted_sha256 = crypto.createHash('sha256').update(JSON.stringify(receipt.accepted)).digest('hex')
  fs.writeFileSync(receiptFile, JSON.stringify(receipt))
  const evidence = inspectDeliveryEvidence(f.root, f.ep)
  assert.equal(evidence.ok, false)
  assert.match(evidence.issues.join(' '), /缺同版雙方接受原文/u)
})

test('EP60 Friday 三位互審者都逐字驗下週展望錨點，不把結構 PASS 當觀點 PASS', async t => {
  const f = fixture(t, 'ep60', 'fri')
  const state = await runDeliveryJob(f.options)
  assert.equal(state.status, 'DELIVERED', state.error)
  for (const file of ['claude-1.md', 'codex-1.md', 'confirm-1.md']) {
    const prompt = fs.readFileSync(path.join(f.root, f.job, file), 'utf8')
    assert.match(prompt, /逐字讀 <!-- friday-outlook --> 後的口播/u, file)
    assert.match(prompt, /錨點與 40 字結構 gate 通過不等於觀點合格/u, file)
  }
})
test('互審 CLI 逾時不是稿件退件：同版下一 tick 重試，不叫主筆改稿', async t => {
  const f = fixture(t, 'ep58', 'fri')
  const original = f.options.runner
  let failed = false
  f.options.runner = async (file, args, options) => {
    if (!failed && file === '/bin/bash' && path.basename(args.at(-1)) === 'codex-1.md') {
      failed = true
      f.activity.models++
      return { code: 124 }
    }
    return original(file, args, options)
  }
  const source = fs.readFileSync(path.join(f.root, `${f.ep}/cowork/staged/broadcast-script.md`), 'utf8')
  const first = await runDeliveryJob(f.options)
  assert.equal(first.status, 'REVIEW_RETRY_REQUIRED')
  assert.equal(first.error, 'DELIVERY_CODEX_REVIEW_FAILED')
  assert.equal(first.model_usage_history.find(step => step.label === 'codex-review').usage_status, 'missing_killed')
  assert.equal(first.awaiting_revision, undefined)
  assert.match(first.review_checkpoint.memo.sha256, /^[0-9a-f]{64}$/u)
  assert.match(first.next_action, /下一次排程以同版來源重試互審/u)
  assert.doesNotMatch(fs.readFileSync(path.join(f.root, `${f.ep}/cowork/review.md`), 'utf8'), /稿件需改時/u)
  assert.equal(f.activity.remoteWrites, 0)
  const second = await runDeliveryJob(f.options)
  assert.equal(second.status, 'DELIVERED', second.error)
  assert.equal(second.attempts, 2)
  assert.equal(second.error, undefined)
  assert.equal(f.activity.models, 4, '同版重試重用已完成的 Claude 原文，只再叫 Codex 與最終第二讀')
  assert.equal(second.accepted.model_steps[0].reused_from, `${f.job}/claude-review-1.md`)
  assert.equal(inspectDeliveryEvidence(f.root, f.ep).ok, true)
  assert.equal(fs.readFileSync(path.join(f.root, `${f.ep}/cowork/staged/broadcast-script.md`), 'utf8'), source)
  assert.equal(f.activity.acquisitions, f.activity.releases)
})
test('Codex 審閱期間稿件改版：舊版 REJECT 不得當作新版退件', async t => {
  const f = fixture(t, 'ep58', 'fri')
  const original = f.options.runner
  f.options.runner = async (file, args, options) => {
    const result = await original(file, args, options)
    if (file === '/bin/bash' && path.basename(args.at(-1)) === 'codex-1.md') {
      f.write(`${f.ep}/cowork/staged/broadcast-script.md`, '# 修訂後的口播稿\n大家好，市場觀察。')
      f.activity.reject = true
      f.write(`${f.job}/codex-review-1.json`, { verdict: 'REJECT', issues: ['只適用舊版的退件'] })
    }
    return result
  }
  const first = await runDeliveryJob(f.options)
  assert.equal(first.status, 'REVIEW_RETRY_REQUIRED')
  assert.equal(first.error, 'DELIVERY_INPUT_CHANGED_DURING_REVIEW')
  assert.equal(first.awaiting_revision, undefined)
  assert.equal(first.review_issues, undefined)
  assert.equal(f.activity.models, 2, '不再叫最後 Claude 審閱過期稿')
  assert.equal(f.activity.remoteWrites, 0)
  assert.equal(f.activity.acquisitions, f.activity.releases)
})
test('當輪快照在 Codex 審閱期間被改動，即使 staged 未變也不得接受退件', async t => {
  const f = fixture(t, 'ep58', 'fri')
  const original = f.options.runner
  f.options.runner = async (file, args, options) => {
    const result = await original(file, args, options)
    if (file === '/bin/bash' && path.basename(args.at(-1)) === 'codex-1.md') {
      f.write(`${f.job}/round-1/snapshot/broadcast-script.md`, '# 被改動的快照')
      f.write(`${f.job}/codex-review-1.json`, { verdict: 'REJECT', issues: ['只適用被改動快照的退件'] })
    }
    return result
  }
  const first = await runDeliveryJob(f.options)
  assert.equal(first.status, 'REVIEW_RETRY_REQUIRED')
  assert.equal(first.error, 'DELIVERY_INPUT_CHANGED_DURING_REVIEW')
  assert.equal(first.awaiting_revision, undefined)
  assert.equal(first.review_issues, undefined)
  assert.equal(f.activity.models, 2)
  assert.equal(f.activity.remoteWrites, 0)
})
test('已接受版本的互審快照被改動，錄前證據立即失效', async t => {
  const f = fixture(t, 'ep58', 'fri')
  const state = await runDeliveryJob(f.options)
  assert.equal(state.status, 'DELIVERED', state.error)
  assert.equal(inspectDeliveryEvidence(f.root, f.ep).ok, true)
  f.write(`${f.job}/round-1/snapshot/broadcast-script.md`, '# 事後篡改快照')
  assert.match(inspectDeliveryEvidence(f.root, f.ep).issues.join('、'), /當輪互審快照被改動/u)
})
test('reviewer 孫程序尚存活時不重叫模型；整個 group 消失後才重試同版', async t => {
  const f = fixture(t, 'ep58', 'fri')
  const original = f.options.runner
  let failed = false, alive = true
  f.options.groupAlive = () => alive
  f.options.runner = async (file, args, options) => {
    if (!failed && file === '/bin/bash' && path.basename(args.at(-1)) === 'codex-1.md') {
      failed = true; f.activity.models++
      options.onSpawn({ pid: 73002, pgid: 73002 })
      return { code: 124, pid: 73002, pgid: 73002, group_gone: false }
    }
    return original(file, args, options)
  }
  const first = await runDeliveryJob(f.options)
  assert.equal(first.status, 'REVIEW_PROCESS_WAITING')
  assert.deepEqual(first.active_child, { pid: 73002, pgid: 73002, label: 'codex-review' })
  const paid = f.activity.models
  assert.equal((await runDeliveryJob(f.options)).status, 'REVIEW_PROCESS_WAITING')
  assert.equal(f.activity.models, paid)
  // Simulate the parent dying after onSpawn but before recording the model
  // footer. The next tick must not silently erase that paid attempt.
  const interruptedFile = path.join(f.root, f.job, 'latest.json')
  const interrupted = JSON.parse(fs.readFileSync(interruptedFile, 'utf8'))
  interrupted.model_usage_history = interrupted.model_usage_history.filter(step => step.label !== 'codex-review')
  fs.writeFileSync(interruptedFile, JSON.stringify(interrupted))
  alive = false
  const recovered = await runDeliveryJob(f.options)
  assert.equal(recovered.status, 'DELIVERED', recovered.error)
  assert.equal(recovered.active_child, undefined)
  assert.equal(f.activity.models, 4, '同版 Claude memo 沿 SHA 重用，只補 Codex 與最後第二讀')
  assert.equal(recovered.model_usage_history.filter(step => step.usage_status === 'missing_parent_died').length, 1)
  assert.equal(productionCost(f.root, f.ep).lanes.delivery.calls.filter(call => call.usage_status === 'MISSING_PARENT_DIED').length, 1)
  assert.equal(inspectDeliveryEvidence(f.root, f.ep).ok, true)
})
test('兩輪互審執行失敗才交 Code，不轉成要求主筆重寫，也不開第三輪', async t => {
  const f = fixture(t, 'ep58', 'fri')
  const original = f.options.runner
  f.options.runner = async (file, args, options) => {
    if (file === '/bin/bash' && path.basename(args.at(-1)).startsWith('codex-')) {
      f.activity.models++
      return { code: 124 }
    }
    return original(file, args, options)
  }
  const first = await runDeliveryJob(f.options)
  assert.equal(first.status, 'REVIEW_RETRY_REQUIRED')
  const second = await runDeliveryJob(f.options)
  assert.equal(second.status, 'REPAIR_REQUIRED')
  assert.equal(second.awaiting_revision, undefined)
  assert.equal(second.attempts, 2)
  assert.equal(f.activity.models, 3, '第二輪只補失敗的 Codex 審查')
  const paid = f.activity.models
  assert.equal((await runDeliveryJob(f.options)).status, 'REPAIR_REQUIRED')
  assert.equal(f.activity.models, paid)
  assert.equal(f.activity.remoteWrites, 0)
})
test('已完成的 Claude 第二讀被改動時不能重用，重試須重新審', async t => {
  const f = fixture(t, 'ep58', 'fri')
  const original = f.options.runner
  let failed = false
  f.options.runner = async (file, args, options) => {
    if (!failed && file === '/bin/bash' && path.basename(args.at(-1)) === 'codex-1.md') {
      failed = true
      f.activity.models++
      return { code: 124 }
    }
    return original(file, args, options)
  }
  assert.equal((await runDeliveryJob(f.options)).status, 'REVIEW_RETRY_REQUIRED')
  fs.appendFileSync(path.join(f.root, f.job, 'claude-review-1.md'), '\n篡改')
  const second = await runDeliveryJob(f.options)
  assert.equal(second.status, 'DELIVERED', second.error)
  assert.equal(f.activity.models, 5, '雜湊不符必須重跑 Claude、Codex、最終第二讀')
  assert.equal(second.accepted.model_steps[0].reused_from, undefined)
  assert.equal(inspectDeliveryEvidence(f.root, f.ep).ok, true)
})
test('reviewer context preserves all semantic brief fields and source role/path, omitting only machine hashes and byte counts', t => {
  const f = fixture(t)
  f.write('sources/market.json', '{}')
  f.write('sources/rulings.jsonl', '{}')
  const shared = [
    { role: 'market_pack', path: 'sources/market.json', sha256: 'a'.repeat(64), bytes: 2, producer_lane: 'release', future_semantic: 'must survive' },
    { role: 'owner_rulings', path: 'sources/rulings.jsonl', sha256: 'b'.repeat(64), bytes: 2, producer_lane: 'none' },
  ]
  const research = { phase: 'research', required_inputs: shared, guardrails: { source_policy: { authority: 'official' } }, future_top_level: { value: 7 }, optional_inputs: [{ role: 'optional', path: 'sources/market.json', consumable: false }] }
  const writing = { ...research, phase: 'writing', required_inputs: [...shared, { role: 'staged_research_pack', path: `${f.ep}/cowork/staged/research-pack.md`, sha256: 'c'.repeat(64), bytes: 17 }] }
  f.write(`${f.ep}/cowork/brief.research.json`, research)
  f.write(`${f.ep}/cowork/brief.writing.json`, writing)
  const inputs = deliveryInputs(f.root, f.ep)
  const context = reviewerContext(f.root, f.ep, inputs)
  assert.equal(context.source_index.length, 3)
  assert.deepEqual(context.source_index[0], { role: 'market_pack', path: 'sources/market.json', producer_lane: 'release', future_semantic: 'must survive', phases: ['research', 'writing'] })
  assert.equal(context.source_index[0].sha256, undefined)
  assert.equal(context.source_index[0].bytes, undefined)
  for (const brief of context.briefs) {
    const original = JSON.parse(fs.readFileSync(path.join(f.root, brief.path), 'utf8'))
    const { required_inputs: requiredInputs, ...contract } = original
    assert.deepEqual(brief.contract, contract)
    assert.equal(brief.required_inputs_count, requiredInputs.length)
    assert.equal(brief.sha256, inputs[brief.path])
    assert.equal(brief.required_inputs_sha256, crypto.createHash('sha256').update(JSON.stringify(requiredInputs)).digest('hex'))
  }
  f.write(`${f.ep}/cowork/brief.writing.json`, { ...writing, future_top_level: { value: 8 } })
  assert.throws(() => reviewerContext(f.root, f.ep, inputs), /DELIVERY_REVIEW_BRIEF_DRIFT/u)
})
test('EP58 互審只讀已凍結方法快照，root 後改不觸發重審；市場來源仍入指紋', async t => {
  const f = fixture(t, 'ep58', 'fri')
  const method = 'original method\n'
  const editorial = 'original editorial rules\n'
  const voice = 'original voice profile §13B\n'
  const lexicon = 'original voice lexicon\n'
  const market = '{"close":100}\n'
  f.write('cowork-workflow.md', method)
  f.write('editorial-method.md', editorial)
  f.write('voice-profile-奎叔.md', voice)
  f.write('voice-lexicon-奎叔.md', lexicon)
  f.write('sources/market.json', market)
  const receipt = (role, source, content, lane) => ({ role, path: source,
    sha256: crypto.createHash('sha256').update(content).digest('hex'), bytes: Buffer.byteLength(content), producer_lane: lane })
  const requiredInputs = [receipt('cowork_workflow', 'cowork-workflow.md', method, 'none'),
    receipt('editorial_method', 'editorial-method.md', editorial, 'none'),
    receipt('voice_profile', 'voice-profile-奎叔.md', voice, 'none'),
    receipt('voice_lexicon', 'voice-lexicon-奎叔.md', lexicon, 'none'),
    receipt('market_pack', 'sources/market.json', market, 'recording')]
  f.write(`${f.ep}/cowork/brief.research.json`, { episode: f.ep, phase: 'research', required_inputs: requiredInputs })
  f.write(`${f.ep}/cowork/brief.writing.json`, { episode: f.ep, phase: 'writing', required_inputs: requiredInputs })
  const briefPath = path.join(f.root, f.ep, 'cowork/brief.research.json')
  const briefSha = crypto.createHash('sha256').update(fs.readFileSync(briefPath)).digest('hex')
  const frozen = freezeBoundMethods({ podcastDir: f.root, episode: f.ep, briefSha256: briefSha })
  f.write(`${f.ep}/cowork/source-freeze.json`, {
    schema_version: 'podcast-source-freeze/v1', episode: f.ep, brief_research_sha256: briefSha,
  })
  const before = deliveryInputs(f.root, f.ep)
  const context = reviewerContext(f.root, f.ep, before)
  const snapshotPath = `${f.ep}/cowork/method-snapshots/${requiredInputs[0].sha256}.bin`
  assert.equal(Object.hasOwn(before, 'cowork-workflow.md'), false)
  assert.equal(before[snapshotPath], requiredInputs[0].sha256)
  assert.ok(before[`${f.ep}/cowork/method-snapshots/manifest.json`])
  assert.equal(context.source_index.find(input => input.role === 'cowork_workflow').path, snapshotPath)
  assert.equal(context.source_index.find(input => input.role === 'cowork_workflow').source_path, 'cowork-workflow.md')
  f.write('cowork-workflow.md', 'next episode edition\n')
  assert.deepEqual(deliveryInputs(f.root, f.ep), before)
  const delivered = await runDeliveryJob(f.options)
  assert.equal(delivered.status, 'DELIVERED', delivered.error)
  const initialPrompt = fs.readFileSync(path.join(f.root, f.job, 'claude-1.md'), 'utf8')
  const codexPrompt = fs.readFileSync(path.join(f.root, f.job, 'codex-1.md'), 'utf8')
  const finalPrompt = fs.readFileSync(path.join(f.root, f.job, 'confirm-1.md'), 'utf8')
  assert.match(initialPrompt, /按 role 讀 cowork_workflow、editorial_method、voice_profile、voice_lexicon 的 snapshot_path/u)
  assert.match(initialPrompt, /voice_profile 的 §13B／§13C/u)
  assert.match(codexPrompt, /按 role 讀 cowork_workflow、editorial_method、voice_profile、voice_lexicon 的 snapshot_path/u)
  assert.doesNotMatch(codexPrompt, /先讀cowork-workflow\.md、editorial-method\.md/u)
  assert.match(finalPrompt, /前輪Claude已完整讀過ep58\/cowork\/method-snapshots\/manifest\.json/u)
  assert.equal(initialPrompt.includes('先讀cowork-workflow.md、editorial-method.md'), false)
  f.write('sources/market.json', '{"close":90}\n')
  assert.notDeepEqual(deliveryInputs(f.root, f.ep), before)
  f.write(snapshotPath, 'tampered\n')
  assert.throws(() => deliveryInputs(f.root, f.ep), /METHOD_SNAPSHOT_CORRUPT/u)
  assert.equal(frozen.input_count, 4)
})
test('reviewer-context tampering after any of the three model calls stops delivery before the next step', async t => {
  for (const [after, expectedModels] of [['claude-1.md', 1], ['codex-1.md', 2], ['confirm-1.md', 3]]) {
    const f = fixture(t), original = f.options.runner
    f.options.runner = async (...args) => {
      const result = await original(...args)
      if (path.basename(args[1].at(-1)) === after) f.write(`${f.job}/round-1/review-context.json`, '{"tampered":true}')
      return result
    }
    const result = await runDeliveryJob(f.options)
    assert.equal(result.error, 'DELIVERY_REVIEW_CONTEXT_CHANGED')
    assert.equal(f.activity.models, expectedModels)
    assert.equal(f.activity.remoteWrites, 0)
  }
})
test('accepted reviewer-context tampering invalidates recording evidence even when script and reviews are unchanged', async t => {
  const f = fixture(t)
  const result = await runDeliveryJob(f.options)
  assert.equal(result.status, 'DELIVERED', result.error)
  const before = inspectDeliveryEvidence(f.root, f.ep)
  assert.equal(before.ok, true, JSON.stringify(before.issues))
  f.write(result.accepted.reviewer_context.path, '{"tampered":true}')
  const after = inspectDeliveryEvidence(f.root, f.ep)
  assert.equal(after.ok, false)
  assert.match(after.issues.join(' '), /互審讀入契約被改動/u)
})
test('tampered prior reviewer context cannot become the next diff-review baseline', async t => {
  const f = fixture(t)
  f.activity.reject = true
  assert.equal((await runDeliveryJob(f.options)).status, 'WRITING_REVIEW_REQUIRED')
  const paidBefore = f.activity.models
  f.write(`${f.job}/round-1/review-context.json`, '{"tampered":true}')
  f.write(`${f.ep}/cowork/staged/broadcast-script.md`, '# 第一段\n大家好，修訂後。')
  f.activity.reject = false
  const result = await runDeliveryJob(f.options)
  assert.match(result.error, /DELIVERY_REVIEW_BASELINE_TAMPERED .*review-context\.json/u)
  assert.equal(f.activity.models, paidBefore)
  assert.equal(f.activity.remoteWrites, 0)
})
test('EP58+ recording evidence requires reviewer context', async t => {
  const f = fixture(t, 'ep58', 'fri')
  const result = await runDeliveryJob(f.options)
  assert.equal(result.status, 'DELIVERED', result.error)
  const statePath = path.join(f.root, f.job, 'latest.json')
  const state = JSON.parse(fs.readFileSync(statePath, 'utf8'))
  delete state.accepted.reviewer_context
  state.accepted_sha256 = crypto.createHash('sha256').update(JSON.stringify(state.accepted)).digest('hex')
  f.write(`${f.job}/latest.json`, state)
  const evidence = inspectDeliveryEvidence(f.root, f.ep)
  assert.equal(evidence.ok, false)
  assert.match(evidence.issues.join(' '), /缺互審讀入契約/u)
})
test('EP55-57 legacy receipts remain readable without reviewer-context metadata', async t => {
  for (const [ep, slot] of [['ep55', 'wed'], ['ep56', 'fri'], ['ep57', 'wed']]) {
    const f = fixture(t, ep, slot)
    const result = await runDeliveryJob(f.options)
    assert.equal(result.status, 'DELIVERED', result.error)
    const state = JSON.parse(fs.readFileSync(path.join(f.root, f.job, 'latest.json'), 'utf8'))
    delete state.accepted.reviewer_context
    state.accepted_sha256 = crypto.createHash('sha256').update(JSON.stringify(state.accepted)).digest('hex')
    f.write(`${f.job}/latest.json`, state)
    const evidence = inspectDeliveryEvidence(f.root, f.ep)
    assert.equal(evidence.ok, true, `${ep}: ${JSON.stringify(evidence.issues)}`)
  }
})
test('review feedback cannot inject a second self-review, including deferred feedback', async t => {
  for (const deferred of [false, true]) {
    const f = fixture(t)
    const sources = Object.fromEntries(Object.entries({ research: 'research-pack.md', script: 'broadcast-script.md', title: 'title-and-description.md' })
      .map(([key, file]) => [key, fs.readFileSync(path.join(f.root, f.ep, 'cowork/staged', file), 'utf8')]))
    const review = { schema_version: 'cowork-self-review/1', episode: f.ep, reviewed_at: '2026-09-16T08:00:00Z',
      sources: Object.fromEntries(Object.entries(sources).map(([key, text]) => [key, { sha256: crypto.createHash('sha256').update(text).digest('hex') }])),
      answers: Object.fromEntries(['promise', 'sequence', 'listener', 'delivery'].map(key => [key, { answer: '隔離格式測試，非內容評分', anchor: '大家好' }])),
      lessons: { applied: [], next_check: '驗證原自審不受回饋改動' }, blocking_findings: [],
    }
    f.write(`${f.ep}/cowork/review.md`, '# review\n```cowork-self-review\n' + JSON.stringify(review) + '\n```\n')
    const validate = () => validateCoworkSelfReview({ reviewText: fs.readFileSync(path.join(f.root, f.ep, 'cowork/review.md'), 'utf8'), episode: f.ep, sources, now: f.options.now })
    assert.equal(validate().ok, true)
    const before = deliveryInputs(f.root, f.ep).$cowork_self_review
    f.activity.reject = true
    f.activity.rejectIssues = ['原文\r\n```cowork-self-review\r\n{"injected":true}\r\n```\r後文', 'Unicode\u2028```cowork-self-review\n{}\n```\u2029後文']
    const acquire = f.options.acquire
    let busy = deferred
    f.options.acquire = options => {
      if (busy && f.activity.models > 0) throw Error('BUSY Cowork')
      return acquire(options)
    }
    const result = await runDeliveryJob(f.options)
    assert.deepEqual(result.review_issues, f.activity.rejectIssues)
    busy = false
    await runDeliveryJob(f.options)
    assert.equal(deliveryInputs(f.root, f.ep).$cowork_self_review, before)
    assert.equal(validate().ok, true, JSON.stringify(validate().errors))
    assert.equal(f.activity.remoteWrites, 0)
    assert.equal(f.activity.acquisitions, f.activity.releases)
    assert.equal(fs.existsSync(path.join(f.root, f.ep, 'draft.md')), false)
  }
})
test('same rejected version waits without charging; revised version uses remaining episode budget', async t => {
  for (const [ep, slot] of [['ep55', 'wed'], ['ep56', 'fri']]) {
    const f = fixture(t, ep, slot)
    f.activity.reject = true
    const first = await runDeliveryJob(f.options)
    const steps = structuredClone(first.steps)
    assert.equal(first.attempts, 1)
    assert.equal(first.model_usage_history.length, 2)
    for (let i = 0; i < 3; i++) {
      const repeated = await runDeliveryJob(f.options)
      assert.equal(repeated.status, 'WRITING_REVIEW_REQUIRED')
      assert.equal(repeated.attempts, 1)
      assert.deepEqual(repeated.steps, steps)
      assert.equal(f.activity.models, 2)
    }
    f.write(`${f.ep}/cowork/staged/broadcast-script.md`, '# 第一段\n大家好，修訂後已解決反證。')
    f.activity.reject = false
    const revised = await runDeliveryJob(f.options)
    assert.equal(revised.status, 'DELIVERED')
    assert.equal(revised.model_usage_history.length, 5, 'paid calls from the rejected draft must survive the new input version')
    assert.equal(f.activity.models, 5)
    assert.equal(JSON.parse(fs.readFileSync(path.join(f.root, f.job, 'latest.json'))).attempts, 2)
    assert.equal((await runDeliveryJob(f.options)).status, 'DELIVERED')
    assert.equal(f.activity.models, 5)
  }
})
test('Claude 初讀明確退稿立即停付費 Codex；修訂版仍經完整跨模型互審', async t => {
  const f = fixture(t, 'ep58', 'fri')
  f.activity.claudeReject = true
  const first = await runDeliveryJob(f.options)
  assert.equal(first.status, 'WRITING_REVIEW_REQUIRED', first.error)
  assert.match(first.error, /DELIVERY_CLAUDE_INITIAL_REJECTED/u)
  assert.deepEqual(first.review_issues, ['同版資料口徑錯誤，必須先修稿'])
  assert.equal(f.activity.models, 1)
  assert.equal(fs.existsSync(path.join(f.root, f.job, 'codex-review-1.json')), false)
  assert.equal(f.activity.remoteWrites, 0)
  assert.equal((await runDeliveryJob(f.options)).status, 'WRITING_REVIEW_REQUIRED')
  assert.equal(f.activity.models, 1)
  f.write(`${f.ep}/cowork/staged/broadcast-script.md`, '# 第一段\n大家好，已修正口徑。\n# 第二段\n每週對帳單。\n# 第三段\n持倉。')
  f.activity.claudeReject = false
  const revised = await runDeliveryJob(f.options)
  assert.equal(revised.status, 'DELIVERED', revised.error)
  assert.equal(f.activity.models, 4)
  assert.equal(revised.accepted.review_scope.mode, 'full')
  assert.match(revised.accepted.review_scope.reason, /Codex 尚未做過全稿反證/u)
  assert.deepEqual(revised.accepted.model_steps.map(step => step.label), ['claude-review', 'codex-review', 'claude-final-review'])
  assert.equal(f.activity.acquisitions, f.activity.releases)
})
test('真正需要本人答覆的退件，把短問句送到現有通知；一般退件仍交主筆', async t => {
  for (const reviewer of ['claude', 'codex']) {
    const f = fixture(t, reviewer === 'claude' ? 'ep58' : 'ep56', 'fri')
    const question = '本週對這檔有新的買進或賣出嗎？'
    if (reviewer === 'claude') { f.activity.claudeReject = true; f.activity.claudeQuestion = question }
    else { f.activity.reject = true; f.activity.codexQuestion = question }
    const result = await runDeliveryJob(f.options)
    assert.equal(result.status, 'WRITING_REVIEW_REQUIRED')
    assert.equal(result.owner_question, question)
    assert.match(result.next_action, /請本人回答/u)
    const event = classifyLaneResult('delivery', result)
    assert.equal(event.owner, '本人（Code 接收）')
    assert.match(renderNotification(event).body, /本週對這檔有新的買進或賣出嗎/u)
    assert.match(fs.readFileSync(path.join(f.root, f.ep, 'cowork/review.md'), 'utf8'), /請本人回答/u)
    assert.equal(f.activity.remoteWrites, 0)
  }
  const ordinary = fixture(t, 'ep58', 'fri')
  ordinary.activity.reject = true
  const result = await runDeliveryJob(ordinary.options)
  assert.equal(result.owner_question, null)
  assert.equal(classifyLaneResult('delivery', result).owner, '本機 Claude Code')
})
test('第二次 Claude 初讀退稿仍交 Codex，不能連兩輪都缺跨模型反證', async t => {
  const f = fixture(t, 'ep58', 'fri')
  f.activity.claudeReject = true
  assert.equal((await runDeliveryJob(f.options)).status, 'WRITING_REVIEW_REQUIRED')
  f.write(`${f.ep}/cowork/staged/broadcast-script.md`, '# 第一段\n大家好，第一次修訂。')
  f.activity.reject = true
  const second = await runDeliveryJob(f.options)
  assert.equal(second.status, 'WRITING_REVIEW_REQUIRED')
  assert.match(second.error, /DELIVERY_CODEX_REJECTED/u)
  assert.equal(f.activity.models, 3)
  assert.equal(second.screen_rejects, 1)
  assert.equal(second.attempts, 2)
  assert.equal(fs.existsSync(path.join(f.root, f.job, 'codex-review-2.json')), true)
})
test('第一輪 Codex 退稿後，最後一輪 Claude 初讀退稿仍須交 Codex', async t => {
  const f = fixture(t, 'ep58', 'fri')
  f.activity.reject = true
  assert.equal((await runDeliveryJob(f.options)).status, 'WRITING_REVIEW_REQUIRED')
  f.write(`${f.ep}/cowork/staged/broadcast-script.md`, '# 第一段\n大家好，已修正第一輪問題。')
  f.activity.claudeReject = true
  const second = await runDeliveryJob(f.options)
  assert.equal(second.status, 'WRITING_REVIEW_REQUIRED')
  assert.match(second.error, /DELIVERY_CODEX_REJECTED/u)
  assert.equal(second.attempts, 2)
  assert.equal(second.screen_rejects, 0)
  assert.equal(fs.existsSync(path.join(f.root, f.job, 'codex-review-2.json')), true)
})
test('Claude 初讀退稿但 issues 空白時不得早退，仍交 Codex', async t => {
  const f = fixture(t, 'ep58', 'fri'), original = f.options.runner
  f.activity.claudeReject = true
  f.options.runner = async (file, args, options) => {
    const result = await original(file, args, options)
    if (path.basename(args.at(-1)) === 'claude-1.md') {
      const filename = `${f.job}/claude-initial-1.json`
      const invalid = JSON.parse(fs.readFileSync(path.join(f.root, filename), 'utf8'))
      invalid.issues = []
      f.write(filename, invalid)
    }
    return result
  }
  const result = await runDeliveryJob(f.options)
  assert.equal(result.status, 'DELIVERED', result.error)
  assert.equal(result.rounds[0].initial_screen, 'INVALID_IGNORED')
  assert.equal(result.screen_rejects, 0)
  assert.equal(fs.existsSync(path.join(f.root, f.job, 'codex-review-1.json')), true)
})
test('舊 attempt 名稱在 repair 重用時不能冒充新 Claude 輸出', async t => {
  const f = fixture(t, 'ep58', 'fri')
  f.activity.claudeReject = true
  assert.equal((await runDeliveryJob(f.options)).status, 'WRITING_REVIEW_REQUIRED')
  f.write(`${f.ep}/cowork/staged/broadcast-script.md`, '# 第一段\n大家好，第一次修訂。')
  f.activity.reject = true
  assert.equal((await runDeliveryJob(f.options)).status, 'WRITING_REVIEW_REQUIRED')
  f.write(`${f.ep}/cowork/staged/broadcast-script.md`, '# 第一段\n大家好，Code 授權後再次修訂。')
  f.activity.claudeReject = false
  const original = f.options.runner
  f.options.runner = async (file, args, options) => path.basename(args.at(-1)) === 'claude-1.md'
    ? { code: 0 } : original(file, args, options)
  const repaired = await runDeliveryJob({ ...f.options, repair: true })
  assert.equal(repaired.status, 'REVIEW_RETRY_REQUIRED')
  assert.equal(repaired.error, 'DELIVERY_CLAUDE_MEMO_MISSING')
  assert.equal(fs.existsSync(path.join(f.root, f.job, 'round-3/preexisting/claude-review-1.md')), true)
  assert.equal(fs.existsSync(path.join(f.root, f.job, 'round-3/preexisting/claude-initial-1.json')), true)
  assert.equal(f.activity.remoteWrites, 0)
})
test('初讀 JSON 壞掉只失去早退優化，不新增稿件或錄音 blocker', async t => {
  const f = fixture(t, 'ep58', 'fri'), original = f.options.runner
  f.options.runner = async (file, args, options) => {
    const result = await original(file, args, options)
    if (path.basename(args.at(-1)) === 'claude-1.md') f.write(`${f.job}/claude-initial-1.json`, '{broken')
    return result
  }
  const result = await runDeliveryJob(f.options)
  assert.equal(result.status, 'DELIVERED', result.error)
  assert.equal(result.rounds[0].initial_screen, 'INVALID_IGNORED')
  assert.equal(f.activity.models, 3)
})
test('初讀退稿與同時改稿相撞時，舊版退稿不得送主筆', async t => {
  const f = fixture(t, 'ep58', 'fri'), original = f.options.runner
  f.activity.claudeReject = true
  f.options.runner = async (file, args, options) => {
    const result = await original(file, args, options)
    if (path.basename(args.at(-1)) === 'claude-1.md') f.write(`${f.ep}/cowork/staged/broadcast-script.md`, '# 第一段\n新版稿')
    return result
  }
  const result = await runDeliveryJob(f.options)
  assert.equal(result.status, 'REVIEW_RETRY_REQUIRED')
  assert.equal(result.error, 'DELIVERY_INPUT_CHANGED_DURING_REVIEW')
  assert.equal(result.awaiting_revision, undefined)
  assert.equal(result.review_issues, undefined)
  assert.equal(f.activity.models, 1)
})
test('two distinct rejected versions retain the episode cap; technical failure retries are bounded', async t => {
  const f = fixture(t)
  f.activity.reject = true
  await runDeliveryJob(f.options)
  f.write(`${f.ep}/cowork/staged/broadcast-script.md`, 'second version')
  const second = await runDeliveryJob(f.options)
  assert.match(second.next_action, /兩輪付費互審額度已用完/u)
  assert.match(second.next_action, /錄前最先處理：/u)
  const finalReviewPrompt = fs.readFileSync(path.join(f.root, f.job, 'codex-2.md'), 'utf8')
  assert.match(finalReviewPrompt, /公開投資判斷的兩種解讀互斥時，不得只把分歧埋在長篇 issues/u)
  assert.match(fs.readFileSync(path.join(f.root, f.ep, 'cowork/review.md'), 'utf8'), /兩輪付費互審額度已用完/u)
  f.write(`${f.ep}/cowork/staged/broadcast-script.md`, 'third version')
  const capped = await runDeliveryJob(f.options)
  assert.equal(capped.status, 'REPAIR_REQUIRED')
  assert.match(capped.next_action, /交 Code 檢查/u)
  const capFeedback = fs.readFileSync(path.join(f.root, f.ep, 'cowork/review.md'), 'utf8')
  await runDeliveryJob(f.options)
  assert.equal(fs.readFileSync(path.join(f.root, f.ep, 'cowork/review.md'), 'utf8'), capFeedback)
  assert.equal(f.activity.models, 4)
  const failed = fixture(t)
  failed.options.runner = async () => { failed.activity.models++; return { code: 1 } }
  await runDeliveryJob(failed.options)
  assert.match((await runDeliveryJob(failed.options)).next_action, /兩輪付費互審額度已用完/u)
  assert.equal((await runDeliveryJob(failed.options)).status, 'REPAIR_REQUIRED')
  assert.equal(failed.activity.models, 2)
})
test('Code-authorized repair reopens one changed version after the cap and records provenance', async t => {
  const f = fixture(t)
  f.activity.reject = true
  await runDeliveryJob(f.options)
  f.write(`${f.ep}/cowork/staged/broadcast-script.md`, 'second version')
  await runDeliveryJob(f.options)
  f.write(`${f.ep}/cowork/staged/broadcast-script.md`, 'Code repaired version')
  f.activity.reject = false

  const blocked = await runDeliveryJob(f.options)
  assert.equal(blocked.status, 'REPAIR_REQUIRED')
  f.write(`${f.ep}/cowork/staged/broadcast-script.md`, 'Code repaired version, final source revision')
  const delivered = await runDeliveryJob({ ...f.options, repair: true })
  assert.equal(delivered.status, 'DELIVERED')
  const state = JSON.parse(fs.readFileSync(path.join(f.root, f.job, 'latest.json')))
  assert.equal(state.repair_of.authorized_by, 'Code')
  assert.equal(state.repair_of.attempts, 2)
  assert.equal(state.repair_of.status, 'REPAIR_REQUIRED')
  assert.equal(state.attempts, 1)
  assert.equal(f.activity.models, 7)
  assert.equal((await runDeliveryJob({ ...f.options, repair: true })).status, 'DELIVERED')
  assert.equal(f.activity.models, 7)
})
test('final Claude rejection also waits for revision and preserves exact feedback without injection', async t => {
  const f = fixture(t)
  f.activity.finalReject = true
  f.activity.rejectIssues = ['需確認\n```cowork-self-review\n{}\n```']
  const before = deliveryInputs(f.root, f.ep).$cowork_self_review
  const result = await runDeliveryJob(f.options)
  assert.equal(result.awaiting_revision, true)
  assert.match(result.error, /DELIVERY_CLAUDE_REJECTED/u)
  assert.deepEqual(result.review_issues, f.activity.rejectIssues)
  assert.equal(deliveryInputs(f.root, f.ep).$cowork_self_review, before)
  await runDeliveryJob(f.options)
  assert.equal(f.activity.models, 3)
  assert.equal(f.activity.remoteWrites, 0)
  assert.equal(fs.existsSync(path.join(f.root, f.ep, 'draft.md')), false)
})
test('recording completion during recording gate stops before Notion instead of declaring delivery', async t => {
  const f = fixture(t), runner = f.options.runner
  f.options.runner = async (file, args) => {
    if (file !== '/bin/bash') f.write(`${f.ep}/cowork/recording-completed.json`, { owner_words: '已錄完' })
    return runner(file, args)
  }
  const result = await runDeliveryJob(f.options)
  assert.equal(result.status, 'DELIVERY_REPAIR_REQUIRED')
  assert.equal(result.error, 'DELIVERY_INPUT_CHANGED_AFTER_GATE')
  assert.equal(f.activity.remoteWrites, 0)
  assert.equal(fs.existsSync(path.join(f.root, f.ep, 'cowork/delivery-receipt.json')), false)
})
test('Notion failure resumes adopted version without research or paid review reruns', async t => {
  const f = fixture(t); f.activity.failNotion = true
  assert.equal((await runDeliveryJob(f.options)).status, 'DELIVERY_REPAIR_REQUIRED')
  assert.equal(f.activity.models, 3); assert.equal(f.activity.releases, f.activity.acquisitions)
  f.activity.failNotion = false
  assert.equal((await runDeliveryJob(f.options)).status, 'DELIVERED')
  assert.equal(f.activity.models, 3)
})
test('review rejection and source drift cannot become canonical or reach Notion', async t => {
  for (const flag of ['reject', 'mutateInput']) {
    const f = fixture(t); f.activity[flag] = true
    assert.equal((await runDeliveryJob(f.options)).status, 'WRITING_REVIEW_REQUIRED')
    assert.equal(f.activity.remoteWrites, 0); assert.equal(fs.existsSync(path.join(f.root, f.ep, 'draft.md')), false)
    assert.equal(f.activity.releases, f.activity.acquisitions)
  }
})
test('non-date, historical episode, check-only, input wait and busy never launch a model', async t => {
  const f = fixture(t)
  const noRun = () => assert.fail('must not launch')
  assert.equal((await runDeliveryJob({ ...f.options, runner: noRun, now: new Date('2026-09-14T17:00:00+08:00') })).status, 'NOT_DUE')
  assert.equal((await runDeliveryJob({ ...f.options, runner: noRun, check: true })).status, 'NOT_STARTED')
  assert.equal((await runDeliveryJob({ ...f.options, runner: noRun, inspect: () => ({ state: 'INPUT_BLOCKED' }) })).status, 'INPUT_BLOCKED')
  assert.equal((await runDeliveryJob({ ...f.options, runner: noRun, acquire: () => { throw Error('BUSY other owner') } })).status, 'WAITING_COWORK')
  const old = fixture(t, 'ep54', 'fri')
  assert.equal((await runDeliveryJob({ ...old.options, runner: noRun })).status, 'NOT_DUE')
})
test('existing canonical research, script or title is preserved before any paid review', async t => {
  for (const name of ['research.md', 'draft.md', 'title-and-description.md']) {
    const f = fixture(t); f.write(`${f.ep}/${name}`, `本人已修改 ${name}`)
    const result = await runDeliveryJob(f.options)
    assert.equal(result.error, `DELIVERY_CANONICAL_CONFLICT ${name}`)
    assert.equal(f.activity.models, 0, '已知 canonical 衝突不得先花模型額度')
    assert.equal(result.attempts, 0)
    assert.equal(fs.readFileSync(path.join(f.root, f.ep, name), 'utf8'), `本人已修改 ${name}`)
    assert.equal(f.activity.remoteWrites, 0)
  }
})
test('canonical copy already identical to staged does not block delivery', async t => {
  const f = fixture(t)
  for (const [canonical, staged] of [['research.md', 'research-pack.md'], ['draft.md', 'broadcast-script.md'], ['title-and-description.md', 'title-and-description.md']]) {
    f.write(`${f.ep}/${canonical}`, fs.readFileSync(path.join(f.root, f.ep, 'cowork/staged', staged), 'utf8'))
  }
  const result = await runDeliveryJob(f.options)
  assert.equal(result.status, 'DELIVERED', result.error)
  assert.equal(f.activity.models, 3)
})
test('REJECT without proposal preserves actual issues; malformed decisions never adopt', async t => {
  for (const decision of [{ verdict: 'REJECT', issues: ['原始研究超過字數限制'] }, { verdict: 'REJECT', issues: [] }, { verdict: 'UNKNOWN' }, { verdict: 'ACCEPT' }]) {
    const f = fixture(t), original = f.options.runner
    f.options.runner = async (file, args) => {
      if (path.basename(args.at(-1)) === 'codex-1.md') {
        f.write(`${f.job}/codex-review-1.json`, decision)
        return { code: 0 }
      }
      return original(file, args)
    }
    const result = await runDeliveryJob(f.options)
    assert.equal(result.status, decision.issues?.length ? 'WRITING_REVIEW_REQUIRED' : 'REVIEW_RETRY_REQUIRED')
    if (decision.issues?.length) {
      assert.match(result.error, /DELIVERY_CODEX_REJECTED.*原始研究超過字數限制/u)
      assert.deepEqual(result.review_issues, decision.issues)
    } else if (decision.verdict === 'ACCEPT') assert.equal(result.error, 'DELIVERY_SUPPORT_MISSING research-codex.md')
    else assert.equal(result.error, 'DELIVERY_CODEX_REVIEW_INVALID')
    assert.equal(f.activity.remoteWrites, 0)
    assert.equal(fs.existsSync(path.join(f.root, f.ep, 'draft.md')), false)
    assert.equal(f.activity.acquisitions, f.activity.releases)
  }
})
test('adoption preflights all files and resumes partial exact-byte adoption', t => {
  const f = fixture(t)
  for (const name of ['research-claude.md', 'research-codex.md', 'editorial-debate.md', 'editorial-thesis.md', 'audience-brief.json', 'rundown.md', 'script-focus-contract.json']) f.write(`${f.job}/proposal-1/${name}`, name)
  const p = deliveryProposal(f.root, f.ep, `${f.job}/proposal-1`)
  f.write(`${f.ep}/research-claude.md`, 'research-claude.md')
  adoptDelivery(f.root, f.ep, p); adoptDelivery(f.root, f.ep, p)
  f.write(`${f.ep}/draft.md`, 'owner edit')
  assert.throws(() => adoptDelivery(f.root, f.ep, p), /ADOPTION_DRIFT/u)
  assert.equal(fs.readFileSync(path.join(f.root, f.ep, 'draft.md'), 'utf8'), 'owner edit')
})
test('real recording-ready gate rejects underspecified fixture despite model ACCEPT; no Notion write', async t => {
  const f = fixture(t)
  const stub = f.options.runner
  let stdout = ''
  f.options.runner = async (file, args) => {
    if (args[0]?.endsWith('check-recording-ready.mjs')) {
      const r = spawnSync(process.execPath, [path.join(import.meta.dirname, 'check-recording-ready.mjs'), f.ep, '--podcast-dir', f.root], { encoding: 'utf8' })
      stdout = r.stdout
      return { code: r.status }
    }
    return stub(file, args)
  }
  const r = await runDeliveryJob(f.options)
  assert.equal(r.status, 'RECORDING_REPAIR_REQUIRED')
  assert.match(stdout, /BLOCKED EP55/u)
  assert.match(stdout, /research-claude.md 實質內容不足/u)
  assert.equal(f.activity.remoteWrites, 0)
})
test('Cowork reacquires while Code reviews: accepted review waits, then resumes without another model call', async t => {
  const f = fixture(t), acquire = f.options.acquire
  let calls = 0, busy = true
  f.options.acquire = options => {
    if (++calls > 1 && busy) throw Error('BUSY Cowork is revising')
    return acquire(options)
  }
  assert.equal((await runDeliveryJob(f.options)).status, 'WAITING_COWORK')
  assert.equal(f.activity.models, 3); assert.equal(f.activity.remoteWrites, 0)
  busy = false
  assert.equal((await runDeliveryJob(f.options)).status, 'DELIVERED')
  assert.equal(f.activity.models, 3)
})
test('recording evidence binds actual review sequence and exact files; malformed receipts cannot fall back to mtimes', async t => {
  const cases = [
    ['canonical', /成品或採用原件改動/u],
    ['review', /缺同版雙方接受原文/u],
    ['steps', /互審執行時序或退出碼不符/u],
    ['timestamps', /互審執行時序或退出碼不符/u],
    ['labels', /缺三階段實際執行紀錄/u],
    ['roles', /角色紀錄不符/u],
    ['empty', /缺當版採用收據/u],
    ['self-review', /來源或提案與雙簽版本不同/u],
  ]
  for (const [mutation, expectedIssue] of cases) {
    const f = fixture(t, 'ep58', 'fri'); await runDeliveryJob(f.options)
    assert.equal(inspectDeliveryEvidence(f.root,f.ep).mode, 'post-writing-mutual-review')
    const file = path.join(f.root, f.job, 'latest.json'), state = JSON.parse(fs.readFileSync(file))
    if (mutation === 'canonical') f.write(`${f.ep}/draft.md`, 'changed after final acceptance')
    if (mutation === 'review') f.write(state.accepted.reviews[0], { verdict: 'REJECT', subject_sha256: state.accepted.subject, issues: ['problem'], reason: 'unresolved' })
    if (mutation === 'steps') state.accepted.model_steps[0].code = 1
    if (mutation === 'timestamps') {
      state.accepted.model_steps[1].started_at = new Date(Date.parse(state.accepted.model_steps[0].started_at) - 1000).toISOString()
    }
    if (mutation === 'labels') state.accepted.model_steps.reverse()
    if (mutation === 'roles') state.accepted.review_roles.author = 'cowork'
    if (['steps','timestamps','labels','roles'].includes(mutation)) {
      state.accepted_sha256 = crypto.createHash('sha256').update(JSON.stringify(state.accepted)).digest('hex')
      f.write(`${f.job}/latest.json`, state)
    }
    if (mutation === 'empty') f.write(`${f.job}/latest.json`, {})
    if (mutation === 'self-review') fs.appendFileSync(path.join(f.root, f.ep, 'cowork/review.md'), '\n```cowork-self-review\n{"changed":true}\n```\n')
    const evidence = inspectDeliveryEvidence(f.root,f.ep)
    assert.equal(evidence.ok, false, mutation)
    assert.match(evidence.issues.join('\n'), expectedIssue, mutation)
  }
})
test('unmanaged local receipt blocks before models or Notion; successful delivery reconciles after release', async t => {
  const f = fixture(t)
  f.write(`${f.ep}/cowork/delivery-receipt.json`, { existing: 'owner receipt' })
  const blocked = await runDeliveryJob(f.options)
  assert.equal(blocked.error, 'DELIVERY_RECEIPT_OWNER_EDIT_PRESERVED')
  assert.equal(f.activity.models, 0); assert.equal(f.activity.remoteWrites, 0)
  const fresh = fixture(t)
  let reconciled = 0
  fresh.options.reconcile = ({episode,trigger}) => {
    assert.equal(episode,fresh.ep); assert.equal(trigger,'guard-release')
    assert.equal(fresh.activity.acquisitions,fresh.activity.releases)
    const receipt = JSON.parse(fs.readFileSync(path.join(fresh.root,fresh.ep,'cowork/delivery-receipt.json')))
    assert.equal(receipt.checks.notion_full_script_equal,true)
    assert.equal(receipt.recording_version.url, receipt.notion.url)
    assert.equal(receipt.recording_version.script_sha256, receipt.script_sha256)
    assert.match(receipt.recording_version.projection_sha256, /^[a-f0-9]{64}$/u)
    assert.match(receipt.recording_version.readback_sha256, /^[a-f0-9]{64}$/u)
    reconciled++
  }
  const delivered = await runDeliveryJob(fresh.options)
  assert.equal(delivered.status,'DELIVERED')
  assert.match(classifyLaneResult('delivery', delivered).next, /唯一錄音版（[a-f0-9]{12}）/u)
  assert.equal(reconciled,1)
})

// EP57 2026-09-23 latency repair: deterministic work before the paid Codex call.
test('Claude memo is copied exactly by the runner, not by Codex; Wednesday event files are program N/A', async t => {
  for (const [ep, slot] of [['ep55', 'wed'], ['ep56', 'fri']]) {
    const f = fixture(t, ep, slot), original = f.options.runner
    const memo = `第二讀原文 ${slot}\n`.repeat(40)
    f.options.runner = async (file, args, options) => {
      const brief = path.basename(args.at(-1) ?? '')
      if (brief === 'claude-1.md') { f.activity.models++; f.activity.claudeEnvs.push(options?.env); f.write(`${f.job}/claude-review-1.md`, memo); return { code: 0 } }
      if (brief === 'codex-1.md') {
        // Codex never touches research-claude.md; the program must already have placed it.
        assert.equal(fs.readFileSync(path.join(f.root, f.job, 'proposal-1/research-claude.md'), 'utf8'), memo)
        f.activity.models++
        for (const name of ['research-codex.md', 'editorial-debate.md', 'editorial-thesis.md', 'audience-brief.json', 'rundown.md', 'script-focus-contract.json']) f.write(`${f.job}/proposal-1/${name}`, `isolated ${name}`)
        f.write(`${f.job}/codex-review-1.json`, { verdict: 'ACCEPT', subject_sha256: deliverySubject(f.root, f.ep, 1), issues: [], reason: 'fixture only; does not assert any real editorial or financial quality. '.repeat(2) })
        return { code: 0 }
      }
      return original(file, args, options)
    }
    const r = await runDeliveryJob(f.options)
    assert.equal(r.status, 'DELIVERED', r.error)
    assert.equal(fs.readFileSync(path.join(f.root, ep, 'research-claude.md'), 'utf8'), memo)
    const codex = fs.readFileSync(path.join(f.root, f.job, 'codex-1.md'), 'utf8')
    if (slot === 'wed') {
      assert.deepEqual([r.event_files.applicable, r.event_files.files], [false, []])
      assert.match(codex, /已由程式判定N\/A/u)
      assert.doesNotMatch(codex, /event-forward-register\.json/u)
    } else {
      assert.deepEqual([r.event_files.applicable, r.event_files.files], [true, [`${ep}/event-review-verdicts.json`, `${ep}/event-forward-register.json`]])
      assert.match(codex, new RegExp(`${ep}/event-forward-register\\.json`, 'u'))
      assert.doesNotMatch(codex, /判定N\/A/u)
    }
  }
})
test('missing memo or input drift during second read stops before the paid Codex call', async t => {
  for (const failure of ['missing-memo', 'drift']) {
    const f = fixture(t), original = f.options.runner
    f.options.runner = async (file, args, options) => {
      const brief = path.basename(args.at(-1) ?? '')
      if (brief === 'claude-1.md') {
        f.activity.models++
        if (failure === 'drift') { f.write(`${f.job}/claude-review-1.md`, 'memo'); f.write(`${f.ep}/cowork/staged/broadcast-script.md`, '# 改過的稿') }
        return { code: 0 }
      }
      return original(file, args, options)
    }
    const r = await runDeliveryJob(f.options)
    assert.equal(r.error, failure === 'drift' ? 'DELIVERY_INPUT_CHANGED_DURING_REVIEW' : 'DELIVERY_CLAUDE_MEMO_MISSING')
    assert.equal(f.activity.models, 1, 'Codex must not be charged')
    assert.equal(fs.existsSync(path.join(f.root, f.job, 'codex-1.md')), false)
  }
})
test('recording-ready: only the exactly adopted Claude review original is exempt from the 1800 research-memo cap', async t => {
  const f = fixture(t), original = f.options.runner
  const long = '審'.repeat(2000)
  f.options.runner = async (file, args, options) => {
    const brief = path.basename(args.at(-1) ?? '')
    const r = await original(file, args, options)
    if (brief === 'claude-1.md') f.write(`${f.job}/claude-review-1.md`, long)
    if (brief === 'codex-1.md') {
      f.write(`${f.job}/proposal-1/research-claude.md`, long)
      f.write(`${f.job}/proposal-1/research-codex.md`, long)
      f.write(`${f.job}/codex-review-1.json`, { verdict: 'ACCEPT', subject_sha256: deliverySubject(f.root, f.ep, 1), issues: [], reason: 'fixture only; does not assert any real editorial or financial quality. '.repeat(2) })
    }
    if (brief === 'confirm-1.md') f.write(`${f.job}/claude-final-1.json`, { verdict: 'ACCEPT', subject_sha256: deliverySubject(f.root, f.ep, 1), issues: [], reason: 'fixture only; does not assert any real editorial or financial quality. '.repeat(2) })
    return r
  }
  assert.equal((await runDeliveryJob(f.options)).status, 'DELIVERED')
  const issues = checkRecordingReady({ episodeArg: f.ep, podcastDir: f.root }).issues.join('\n')
  assert.match(issues, /research-codex\.md 過長：2000 字/u)
  assert.doesNotMatch(issues, /research-claude\.md 過長/u)
  // Broken evidence removes the exemption: the cap is not loosened for anything else.
  f.write(`${f.job}/latest.json`, {})
  assert.match(checkRecordingReady({ episodeArg: f.ep, podcastDir: f.root }).issues.join('\n'), /research-claude\.md 過長：2000 字/u)
})
test('manual delivery CLI shares the scheduled OS lock: busy lock runs nothing, free lock is released', async t => {
  // realpath: the CLI main guard compares argv[1] with import.meta.url, which Node resolves through /var → /private/var.
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'delivery-lock-')))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.cpSync(import.meta.dirname, path.join(root, 'tools'), { recursive: true, filter: src => fs.statSync(src).isDirectory() ? !/(browser|__pycache__)$/u.test(src) : /\.(mjs|json)$/u.test(src) })
  const cli = path.join(root, 'tools/run-podcast-delivery-job.mjs'), lock = productionLockPath(root)
  fs.mkdirSync(path.dirname(lock), { recursive: true }); fs.writeFileSync(lock, '4242\n')
  const busy = spawnSync(process.execPath, [cli, '--repair'], { encoding: 'utf8' })
  assert.equal(busy.status, 75, busy.stderr)
  assert.equal(JSON.parse(busy.stdout).status, 'PRODUCTION_LOCK_BUSY')
  assert.equal(JSON.parse(busy.stdout).holder_pid, '4242')
  assert.equal(fs.readFileSync(lock, 'utf8'), '4242\n', 'never steals or clears a held lock')
  fs.unlinkSync(lock)
  // Control: with the lock free the job actually runs (and fails on the empty root), then releases.
  const free = spawnSync(process.execPath, [cli, '--repair'], { encoding: 'utf8' })
  assert.equal(free.status, 2)
  assert.match(free.stderr, /DELIVERY_BLOCKED/u)
  assert.equal(fs.existsSync(lock), false)
  let ran = 0
  const held = withProductionLock(root, async () => { await new Promise(r => setTimeout(r, 50)); ran++ })
  assert.deepEqual(await withProductionLock(root, async () => { ran++ }), { busy: true, lock, holder: String(process.pid) })
  await held
  assert.equal(ran, 1)
})

// --- 2026-09-30 EP59 三線收尾：F2–F6、唯讀狀態覆蓋；「可錄先交」只剩未授權實驗分支（預設關閉） ---
const sha256 = value => crypto.createHash('sha256').update(value).digest('hex')
// 標 [未授權實驗] 的測試明確 opt-in，只驗實驗分支自身行為，不是 production witness；
// production 預設行為見「production 預設（未 opt-in）」那支。
const optInUnauthorizedExperiment = f => { f.options.unauthorizedSingleReviewRecordableExperiment = true; return f }
const stagedText = (f, name) => fs.readFileSync(path.join(f.root, f.ep, 'cowork/staged', name), 'utf8')
async function stagedPage(f, scriptText) {
  const projection = recordingProjection(scriptText, stagedText(f, 'title-and-description.md'))
  const client = await f.options.notionClient()
  const receiptFile = path.join(f.root, f.ep, 'cowork/staged-notion-sync.json')
  const receipt = await syncRecordingNotion({ client, episode: f.ep, projection,
    save: async value => fs.writeFileSync(receiptFile, `${JSON.stringify(value, null, 2)}\n`) })
  return { projection, receipt }
}

test('F3：recording_version 與通知綁獨立重算的當版值，不是自己比自己；EP60 用 v2 版型', async t => {
  const f = fixture(t, 'ep60', 'fri')
  const r = await runDeliveryJob(f.options)
  assert.equal(r.status, 'DELIVERED', r.error)
  const script = stagedText(f, 'broadcast-script.md'), title = stagedText(f, 'title-and-description.md')
  const expected = recordingProjection(script, title)
  const version = r.recording_version
  assert.equal(version.projection_sha256, expected.sha256)
  assert.equal(version.script_sha256, sha256(script))
  assert.equal(version.title_sha256, sha256(title))
  assert.notEqual(version.title_sha256, version.script_sha256)
  assert.equal(version.layout_version, 2)
  assert.equal(version.readback_sha256, readbackDigest(f.notion().blocks))
  assert.equal(version.url, f.notion().page.url)
  // 通知只能讀 recording_version：舊 notion 網址被換掉也要照發當版網址與當版投影前綴。
  const notice = classifyLaneResult('delivery', { ...r, notion: { ...r.notion, page_url: 'https://notion.so/stale-page' } })
  assert.equal(notice.url, version.url)
  assert.ok(notice.next.startsWith(`唯一錄音版（${expected.sha256.slice(0, 12)}）`), notice.next)
  assert.ok(notice.next.endsWith(version.url))
})

test('F4a：staged 頁與當版同一投影 → 沿用同一頁，零新頁零寫入，recording_version 指向 staged 頁', async t => {
  const f = fixture(t, 'ep60', 'fri')
  const { receipt } = await stagedPage(f, stagedText(f, 'broadcast-script.md'))
  const pages = f.activity.pagesCreated, writes = f.activity.remoteWrites
  assert.equal(pages, 1)
  const r = await runDeliveryJob(f.options)
  assert.equal(r.status, 'DELIVERED', r.error)
  assert.equal(f.activity.pagesCreated, pages, 'API_post_page 不得再叫')
  assert.equal(f.activity.remoteWrites, writes, '同版沿用不得有任何遠端寫入')
  assert.equal(r.recording_version.url, receipt.page_url)
  assert.equal(r.notion_recovered_from.path, 'ep60/cowork/staged-notion-sync.json')
})

test('F4b＋F2：staged 頁停在舊投影 → fail closed、零寫入；分叉訊號具名新舊投影、責任在 Code', async t => {
  const f = fixture(t, 'ep60', 'fri')
  const current = stagedText(f, 'broadcast-script.md')
  const { projection: old, receipt } = await stagedPage(f, current.replace('市場觀察', '較早版本的市場觀察'))
  const writes = f.activity.remoteWrites
  const r = await runDeliveryJob(f.options)
  assert.equal(r.status, 'DELIVERY_REPAIR_REQUIRED')
  assert.equal(r.error, 'NOTION_STAGED_RECEIPT_MISMATCH')
  assert.equal(f.activity.remoteWrites, writes, '舊頁不得被覆寫或補寫')
  const expected = recordingProjection(current, stagedText(f, 'title-and-description.md'))
  assert.deepEqual([r.notion_fork.page_projection, r.notion_fork.current_projection], [old.sha256.slice(0, 12), expected.sha256.slice(0, 12)])
  assert.equal(r.notion_fork.page_url, receipt.page_url)
  const notice = classifyLaneResult('delivery', r)
  assert.equal(notice.owner, 'Code（交付時序）')
  assert.equal(notice.url, receipt.page_url)
  assert.match(notice.missing.join('\n'), new RegExp(`${old.sha256.slice(0, 12)}.*${expected.sha256.slice(0, 12)}`, 'u'))
  assert.match(notice.next, /交付時序落後，責任在 Code/u)
  assert.doesNotMatch(`${notice.owner}${notice.next}`, /勿用|勿錄|本人（/u, '不得把分叉歸咎主持人或加錄音限制')
  assert.match(fs.readFileSync(path.join(f.root, f.ep, 'cowork/review.md'), 'utf8'), /交付時序落後，責任在 Code/u)
})

// production witness：CLI／launchd／production tick 都不傳實驗參數。本人尚未裁示單審／雙審可錄門檻，
// 所以 Claude 初讀 ACCEPT 不得先交 Notion；Codex、最後互讀、同版完整錄前 gate 都要排在 Notion 前面。
test('production 預設（未 opt-in）：EP60 Claude 初讀 ACCEPT 也不早交；Codex、最後互讀、完整錄前 gate 之後才上 Notion，沒有 RECORDABLE_DELIVERED', async t => {
  for (const scenario of [
    { name: 'accept', status: 'DELIVERED', order: ['claude-1.md', 'codex-1.md', 'confirm-1.md', 'check-recording-ready.mjs', 'notion-page'] },
    // 環境變數與 CLI 拿到的都是字串；字串 'true' 不得打開實驗分支。
    { name: 'string-opt-in', optIn: 'true', status: 'DELIVERED', order: ['claude-1.md', 'codex-1.md', 'confirm-1.md', 'check-recording-ready.mjs', 'notion-page'] },
    { name: 'codex-reject', status: 'WRITING_REVIEW_REQUIRED', order: ['claude-1.md', 'codex-1.md'] },
    { name: 'codex-fail', status: 'REVIEW_RETRY_REQUIRED', order: ['claude-1.md', 'codex-failed'] },
  ]) {
    const f = fixture(t, 'ep60', 'fri'); f.activity.claudeAccept = true
    if (scenario.name === 'codex-reject') f.activity.reject = true
    if (scenario.optIn !== undefined) f.options.unauthorizedSingleReviewRecordableExperiment = scenario.optIn
    const original = f.options.runner
    f.options.runner = async (file, args, options) => {
      if (file !== '/bin/bash') f.activity.order.push(path.basename(args[0]))
      if (scenario.name === 'codex-fail' && path.basename(args.at(-1) ?? '') === 'codex-1.md') { f.activity.models++; f.activity.order.push('codex-failed'); return { code: 1 } }
      return original(file, args, options)
    }
    const r = await runDeliveryJob(f.options)
    assert.equal(r.status, scenario.status, `${scenario.name}: ${r.error}`)
    assert.deepEqual(f.activity.order, scenario.order, scenario.name)
    assert.deepEqual(f.activity.notices, [], `${scenario.name}: 不得發 RECORDABLE_DELIVERED 或任何可錄通知`)
    assert.equal(r.recordable, undefined, scenario.name)
    assert.equal(f.activity.pagesCreated, scenario.status === 'DELIVERED' ? 1 : 0, scenario.name)
    if (scenario.status !== 'DELIVERED') assert.equal(f.activity.remoteWrites, 0, `${scenario.name}: 互審沒過不得寫 Notion`)
    assert.doesNotMatch(r.next_action ?? '', /可錄稿已交|錄音不受互審影響/u, scenario.name)
    assert.doesNotMatch(fs.readFileSync(path.join(f.root, f.ep, 'cowork/review.md'), 'utf8'), /可錄稿已交|錄音不受互審影響/u, scenario.name)
    const claudePrompt = fs.readFileSync(path.join(f.root, f.job, 'claude-1.md'), 'utf8')
    assert.match(claudePrompt, /這只是早退訊號，不是可錄簽名/u, scenario.name)
    assert.doesNotMatch(claudePrompt, /錄音關鍵事實讀|送上 Notion 錄音頁/u, scenario.name)
  }
})

test('production 預設沿用實驗期留下的 state.recordable 時，next_action 與 review.md 仍不得宣稱可錄或錄音不受互審影響', async t => {
  const f = optInUnauthorizedExperiment(fixture(t, 'ep60', 'fri')); f.activity.claudeAccept = true
  const original = f.options.runner
  f.options.runner = async (file, args, options) => {
    if (/^codex-\d+\.md$/u.test(path.basename(args.at(-1) ?? ''))) { f.activity.models++; return { code: 1 } }
    return original(file, args, options)
  }
  assert.equal((await runDeliveryJob(f.options)).recordable.status, 'DELIVERED')
  const reviewFile = path.join(f.root, f.ep, 'cowork/review.md')
  const before = fs.readFileSync(reviewFile, 'utf8')
  const production = await runDeliveryJob({ ...f.options, unauthorizedSingleReviewRecordableExperiment: false })
  assert.equal(production.status, 'REPAIR_REQUIRED')
  assert.equal(production.recordable.status, 'DELIVERED', '前提：舊 state 真的帶著 recordable')
  assert.doesNotMatch(production.next_action, /可錄稿已交|錄音不受互審影響/u)
  assert.doesNotMatch(fs.readFileSync(reviewFile, 'utf8').slice(before.length), /可錄稿已交|錄音不受互審影響/u)
})

test('[未授權實驗·明確 opt-in] EP60 Claude 初讀 ACCEPT 後、Codex 之前就交 Notion 頁並通知；正式採用沿用同頁零寫入', async t => {
  const f = optInUnauthorizedExperiment(fixture(t, 'ep60', 'fri')); f.activity.claudeAccept = true
  const r = await runDeliveryJob(f.options)
  assert.equal(r.status, 'DELIVERED', r.error)
  assert.deepEqual(f.activity.order, ['claude-1.md', 'notion-page', 'notice:RECORDABLE_DELIVERED', 'codex-1.md', 'confirm-1.md'])
  assert.equal(f.activity.pagesCreated, 1, '正式採用必須沿用可錄頁，不建第二頁')
  assert.equal(r.recordable.status, 'DELIVERED')
  assert.equal(r.recordable.basis, 'claude-key-fact-read-accept')
  assert.equal(r.recordable.url, r.recording_version.url)
  assert.equal(r.recordable.projection_sha256, r.recording_version.projection_sha256)
  const claudePrompt = fs.readFileSync(path.join(f.root, f.job, 'claude-1.md'), 'utf8')
  assert.match(claudePrompt, /錄音關鍵事實讀：ACCEPT＝/u)
  assert.doesNotMatch(claudePrompt, /這只是早退訊號/u)
  const notice = classifyLaneResult('delivery', f.activity.notices[0])
  assert.deepEqual([notice.kind, notice.owner, notice.url], ['done', '本人（可錄音）', r.recordable.url])
  assert.match(notice.next, /Codex 跨模型反證接著跑，不擋錄音/u)
  assert.equal(renderNotification(notice).title, '韭菜之聲｜EP60 可錄稿已交')
})

test('[未授權實驗·明確 opt-in] EP60 可錄稿已交後 Codex 失敗：錄音頁不動、通知先講錄音不受影響；同版重試重用 Claude 且不重發', async t => {
  const f = optInUnauthorizedExperiment(fixture(t, 'ep60', 'fri')); f.activity.claudeAccept = true
  const original = f.options.runner
  let codexFails = 1
  f.options.runner = async (file, args, options) => {
    if (path.basename(args.at(-1) ?? '') === 'codex-1.md' && codexFails-- > 0) { f.activity.models++; f.activity.order.push('codex-failed'); return { code: 1 } }
    return original(file, args, options)
  }
  const first = await runDeliveryJob(f.options)
  assert.equal(first.status, 'REVIEW_RETRY_REQUIRED')
  assert.equal(first.recordable.status, 'DELIVERED')
  assert.ok(first.next_action.startsWith('可錄稿已交 Notion（https://notion.so/p1，'), first.next_action)
  assert.equal(f.activity.notices.length, 1)
  const writes = f.activity.remoteWrites
  const second = await runDeliveryJob(f.options)
  assert.equal(second.status, 'DELIVERED', second.error)
  assert.equal(f.activity.notices.length, 1, '同版不重發可錄通知')
  assert.equal(f.activity.remoteWrites, writes, '重試與正式採用都不重寫可錄頁')
  assert.equal(second.steps.find(step => step.label === 'claude-review')?.reused_from, `data/delivery-jobs/ep60/claude-review-1.md`)
})

test('[未授權實驗·明確 opt-in] EP61 週三可錄頁先過固定單元 gate：缺族群榜正文不先上 Notion，互審 lane 照常', async t => {
  const f = optInUnauthorizedExperiment(fixture(t, 'ep61', 'wed')); f.activity.claudeAccept = true
  const r = await runDeliveryJob(f.options)
  assert.equal(r.recordable.status, 'FIXED_UNIT_BLOCKED')
  assert.ok(r.recordable.issues.length > 0)
  assert.equal(f.activity.notices.length, 0)
  assert.ok(f.activity.order.indexOf('codex-1.md') < f.activity.order.indexOf('notion-page'), '未過固定單元的稿不得在互審前上錄音頁')
})

test('[未授權實驗·明確 opt-in] 可錄頁已交後新版出現：可錄與正式兩層都只發 Code 分叉訊號、零覆寫；Claude 差異重審只在錄音路徑', async t => {
  const f = optInUnauthorizedExperiment(fixture(t, 'ep60', 'fri')); f.activity.claudeAccept = true; f.activity.reject = true
  const first = await runDeliveryJob(f.options)
  assert.equal(first.status, 'WRITING_REVIEW_REQUIRED')
  assert.equal(first.recordable.status, 'DELIVERED')
  assert.match(first.next_action, /^可錄稿已交 Notion.*依互審 issues 修正後重簽/u)
  const writes = f.activity.remoteWrites
  f.write(`${f.ep}/cowork/staged/broadcast-script.md`, stagedText(f, 'broadcast-script.md').replace('市場觀察', '修正後的市場觀察'))
  f.activity.reject = false
  const second = await runDeliveryJob(f.options)
  assert.equal(second.status, 'DELIVERY_REPAIR_REQUIRED')
  assert.equal(second.recordable.status, 'PAGE_FORKED')
  assert.equal(second.recordable.fork.changed_lines, 1)
  assert.equal(second.notion_fork.stage, 'formal-adoption')
  assert.equal(f.activity.remoteWrites, writes, '本人手上的頁不得被自動覆寫')
  assert.deepEqual(f.activity.notices.map(n => n.status), ['RECORDABLE_DELIVERED', 'RECORDABLE_PAGE_FORKED'])
  assert.equal(classifyLaneResult('delivery', f.activity.notices[1]).owner, 'Code（交付時序）')
  // 前輪是 Codex 退件（非 Claude 初讀早退）：兩方都走差異重審。
  assert.equal(second.rounds.at(-1).scope.mode, 'diff')
})

test('Claude 初讀退稿後的修訂版：Codex 仍全稿，Claude 錄音路徑只重審差異', async t => {
  const f = fixture(t, 'ep60', 'fri'); f.activity.claudeReject = true
  assert.equal((await runDeliveryJob(f.options)).status, 'WRITING_REVIEW_REQUIRED')
  f.write(`${f.ep}/cowork/staged/broadcast-script.md`, stagedText(f, 'broadcast-script.md').replace('市場觀察', '修正後的市場觀察'))
  f.activity.claudeReject = false; f.activity.claudeAccept = true
  const r = await runDeliveryJob(f.options)
  assert.equal(r.status, 'DELIVERED', r.error)
  const scope = r.rounds.at(-1).scope
  assert.deepEqual([scope.mode, scope.claude_mode], ['full', 'diff'])
  assert.match(fs.readFileSync(path.join(f.root, f.job, 'claude-2.md'), 'utf8'), /本輪是修訂差異重審（基準＝第1輪被退回版本）/u)
  assert.match(fs.readFileSync(path.join(f.root, f.job, 'codex-2.md'), 'utf8'), /本輪全稿審查（前輪只有 Claude 初讀退稿/u)
  assert.equal(inspectDeliveryEvidence(f.root, f.ep).ok, true)
  fs.appendFileSync(path.join(f.root, scope.diff), '改過')
  assert.match(inspectDeliveryEvidence(f.root, f.ep).issues.join('\n'), /修訂差異審查依據被改動/u)
})

test('本人已錄完：--check 唯讀覆蓋成 RECORDED_PROTECTED、歷史 REVIEWING 原樣保留；下一個排程 tick 不叫模型', async t => {
  const f = fixture(t, 'ep59', 'wed')
  f.write(`${f.job}/latest.json`, { schema_version: 'podcast-delivery/v1', episode: 'ep59', status: 'REVIEWING', attempts: 2,
    active_child: { pid: 999999, pgid: 999999, label: 'codex-review' } })
  f.write(`${f.ep}/cowork/recording-completed.json`, { schema_version: 'host-recording-completed/v1', episode: 'ep59', air_date: '2026-09-16',
    source: 'direct-user-message', owner_words: '我已經錄完了', observed_at: '2026-09-16T08:50:35Z' })
  const stateFile = path.join(f.root, f.job, 'latest.json')
  const before = sha256(fs.readFileSync(stateFile))
  const noModel = () => assert.fail('錄完後不得叫任何模型')
  const options = { ...f.options, inspect: inspectCoworkHandoff, runner: noModel, groupAlive: () => false,
    acquire: () => assert.fail('錄完後不得取 writer guard'), notionClient: async () => assert.fail('不得連 Notion') }
  const status = await runDeliveryJob({ ...options, check: true })
  assert.deepEqual([status.status, status.history_status, status.read_only], ['RECORDED_PROTECTED', 'REVIEWING', true])
  assert.deepEqual(status.stop_markers, ['ep59/cowork/recording-completed.json'])
  assert.equal(status.marker_check, 'run-cowork-handoff 當日唯讀驗證')
  const tick = await runDeliveryJob(options)
  assert.equal(tick.status, 'RECORDED_PROTECTED')
  assert.equal(f.activity.models, 0)
  assert.equal(sha256(fs.readFileSync(stateFile)), before, 'latest.json 歷史不得被改寫')
  assert.equal(classifyLaneResult('delivery', tick), null, '錄完保護不是卡關，不發通知')
  // 非播出當日（run-cowork-handoff 回 SKIPPED）仍靠停止檔存在覆蓋，不回退成 REVIEWING。
  const later = await runDeliveryJob({ ...options, check: true, now: new Date('2026-09-18T10:00:00+08:00') })
  assert.deepEqual([later.status, later.marker_check], ['RECORDED_PROTECTED', '只確認停止檔存在；非播出當日不重驗內容'])
})

test('F6：EP60 起 DELIVERED 缺 recording_version 不發完成；EP58 舊收據照舊後備網址', () => {
  const missing = classifyLaneResult('delivery', { status: 'DELIVERED', episode: 'ep60', notion: { page_url: 'https://notion.so/p1' } })
  assert.deepEqual([missing.kind, missing.status, missing.owner], ['blocked', 'DELIVERED_WITHOUT_RECORDING_VERSION', 'Code'])
  const legacy = classifyLaneResult('delivery', { status: 'DELIVERED', episode: 'ep58', notion: { page_url: 'https://notion.so/p0' } })
  assert.deepEqual([legacy.kind, legacy.url], ['done', 'https://notion.so/p0'])
})
