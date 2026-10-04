import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawn, spawnSync } from 'node:child_process'

import {
  runAuthorJob, runAuthorChild, resolveAuthorWindow, pendingCodeRejection,
  AUTHOR_SCHEMA_VERSION, DEFAULT_TRANSACTION_MARKER, modelUsageFromLog, PREPARE_RECOVERY_LIMIT,
} from './run-podcast-author-job.mjs'
import { authorPrepareDigest } from './lib/author-prepare-digest.mjs'
import { inspectCoworkHandoff } from './run-cowork-handoff.mjs'
import { acquireGuard, releaseGuard } from './cowork-session-guard.mjs'
import { deliveryInputs } from './run-podcast-delivery-job.mjs'
import { FRIDAY_EVENT_FILES } from './promote-friday-events.mjs'
import { authorContext, AUTHOR_CONTEXT_SCHEMA } from './lib/podcast-author-context.mjs'
import { productionCost } from './report-podcast-production-cost.mjs'
import { BOUND_METHOD_ROLES, METHOD_CANONICAL_INPUTS, VOICE_CALIBRATION_INPUTS } from './lib/bound-method-roles.mjs'
import { AUDIENCE_BRIEF_PROMOTION_RECEIPT, promoteAudienceBrief } from './promote-audience-brief.mjs'
import { CANONICAL_METHOD_DOCS, audienceBriefFromValues, audienceValuesFromPrompt, briefBytes } from './testlib/audience-brief-fixture.mjs'

const FRI = '2026-09-18'
const WED = '2026-09-16'
const WED_NEXT = '2026-09-23'
const at = iso => new Date(iso)
const digest = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex')
const forwardRegister = (episode, airDate) => ({
  schema_version: 'friday-event-forward/v1', episode, air_date: airDate, status: 'recording_ready', events: [],
})
const SELF_REVIEW_FENCE = '```cowork-self-review\n{"schema_version":"cowork-self-review/1"}\n```'

test('主筆當版自審完成即啟動交付；缺稿或失敗不啟動，既有 production lock 忙碌交輪詢續接', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'author-trigger-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const tools = path.join(root, 'tools')
  fs.mkdirSync(tools)
  const trigger = path.join(tools, 'podcast-friday-author-trigger.sh')
  fs.copyFileSync(path.join(import.meta.dirname, 'podcast-friday-author-trigger.sh'), trigger)
  const fakeNode = path.join(root, 'fake-node.sh')
  fs.writeFileSync(fakeNode, `#!/bin/sh
case "$1" in
  -e) exec ${JSON.stringify(process.execPath)} "$@" ;;
  *run-podcast-author-job.mjs) printf '{"status":"%s"}\\n' "$AUTHOR_FIXTURE_STATUS"; exit "\${AUTHOR_FIXTURE_RC:-0}" ;;
  *run-podcast-delivery-job.mjs) printf 'delivery\\n' >> "$AUTHOR_FIXTURE_CALLS"; exit "\${AUTHOR_FIXTURE_DELIVERY_RC:-0}" ;;
esac
exit 99
`)
  fs.chmodSync(fakeNode, 0o755)
  const calls = path.join(root, 'calls.log')
  const run = (status, authorRc = '0', deliveryRc = '0') => {
    fs.writeFileSync(calls, '')
    const result = spawnSync('/bin/bash', [trigger, fakeNode], { encoding: 'utf8', env: {
      ...process.env, AUTHOR_FIXTURE_STATUS: status, AUTHOR_FIXTURE_RC: authorRc,
      AUTHOR_FIXTURE_DELIVERY_RC: deliveryRc, AUTHOR_FIXTURE_CALLS: calls,
    } })
    return { result, calls: fs.readFileSync(calls, 'utf8') }
  }
  for (const status of ['SELF_REVIEWED_DRAFT', 'NOOP_SELF_REVIEWED_DRAFT']) {
    const done = run(status)
    assert.equal(done.result.status, 0, done.result.stderr)
    assert.equal(done.calls, 'delivery\n')
  }
  const waiting = run('WAITING_SOURCE')
  assert.equal(waiting.result.status, 0, waiting.result.stderr)
  assert.equal(waiting.calls, '')
  const failed = run('SELF_REVIEWED_DRAFT', '1')
  assert.equal(failed.result.status, 1)
  assert.equal(failed.calls, '')
  const busy = run('SELF_REVIEWED_DRAFT', '0', '75')
  assert.equal(busy.result.status, 0)
  assert.match(busy.result.stdout, /AUTHOR_HANDOFF_PRODUCTION_BUSY/u)
  assert.equal(busy.calls, 'delivery\n')
})

// 小 fixture：只鋪 job 真的會讀寫的路徑，不複製 repo。
function fixture(t, { ep = 'ep56', slot = 'fri', date = FRI, priorFridayStatus = 'published' } = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'author-job-')))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const write = (p, value) => {
    fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true })
    fs.writeFileSync(path.join(root, p), typeof value === 'string' ? value : `${JSON.stringify(value, null, 2)}\n`)
  }
  write('tools/episode-types.json', fs.readFileSync(path.join(import.meta.dirname, 'episode-types.json'), 'utf8'))
  // 週五研究前要解出上一個 Friday register；給一個真的 prior Friday，讓主流程走得到模型。
  write('episode-registry.json', {
    schema_version: 1, active_episode: ep,
    episodes: {
      ep54: { episode: 54, air_date: '2026-09-11', weekday: 'fri', slot_type: 'fri', status: priorFridayStatus, previous_published_episode: 'ep53', exception: null },
      [ep]: { episode: Number(ep.slice(2)), air_date: date, weekday: slot, slot_type: slot, status: 'in_production', previous_published_episode: 'ep54', exception: null },
    },
  })
  // 研究前也會驗上一個 Friday 的 canonical register 可讀且身份相符。
  write('ep54/event-forward-register.json', forwardRegister('ep54', '2026-09-11'))
  fs.mkdirSync(path.join(root, ep, 'cowork/staged'), { recursive: true })
  fs.mkdirSync(path.join(root, 'scripts'), { recursive: true })
  write('scripts/launch-claude.sh', '#!/bin/bash\nexit 0\n')

  const rel = name => `${ep}/cowork/staged/${name}`
  const stage = {
    raw: () => { for (const phase of ['research']) write(`${ep}/cowork/brief.${phase}.json`, { episode: ep, phase, required_inputs: [], optional_inputs: [] }) },
    research: () => {
      write(rel('research-pack.md'), 'research body\n')
      if (slot !== 'wed') for (const name of FRIDAY_EVENT_FILES) write(rel(name), { events: [] })
    },
    writingBrief: () => write(`${ep}/cowork/brief.writing.json`, { episode: ep, phase: 'writing', required_inputs: [], optional_inputs: [] }),
    script: () => { write(rel('broadcast-script.md'), 'script body\n'); write(rel('title-and-description.md'), 'title body\n') },
    selfReview: () => write(`${ep}/cowork/review.md`, `# review\n\n${SELF_REVIEW_FENCE}\n`),
  }
  const has = p => fs.existsSync(path.join(root, p))

  // 研究檢查只看 research-pack；週五兩份事件檔要到 writing prepare 才升格及驗證。
  // 這是隔離 fixture 的最小模擬，不冒充真實 inspectCoworkHandoff 整合測試。
  const inspect = () => {
    if (has(`${ep}/cowork/recording-completed.json`)) return { state: 'RECORDED_PROTECTED', next_action: 'recorded' }
    if (!has(`${ep}/cowork/brief.research.json`)) return { state: 'INPUT_BLOCKED', errors: ['no raw'], next_action: 'wait raw' }
    if (!has(rel('research-pack.md'))) {
      return { state: 'RESEARCH_REQUIRED' }
    }
    if (!has(`${ep}/cowork/brief.writing.json`)) return { state: 'WRITING_PREPARE_REQUIRED' }
    if (!has(rel('broadcast-script.md')) || !has(rel('title-and-description.md'))) return { state: 'WRITING_REQUIRED' }
    const review = has(`${ep}/cowork/review.md`) ? fs.readFileSync(path.join(root, ep, 'cowork/review.md'), 'utf8') : ''
    if (!review.includes('```cowork-self-review')) return { state: 'WRITING_REVIEW_REQUIRED', errors: ['缺當版自審'] }
    return { state: 'SELF_REVIEWED_DRAFT' }
  }

  const activity = { models: [], modelBriefs: [], modelEnvs: [], handoffs: 0, lockHeldDuringModel: [], groupGone: true, childCode: 0, skipEvents: false, skipSelfReview: false }
  const runner = async (file, args, options) => {
    assert.equal(file, '/bin/bash')
    activity.models.push(path.basename(args.at(-1)))
    activity.modelEnvs.push(options?.env)
    activity.lockHeldDuringModel.push(fs.existsSync(path.join(root, ep, 'cowork/.session-lock/owner')))
    const brief = fs.readFileSync(args.at(-1), 'utf8')
    activity.modelBriefs.push(brief)
    if (activity.emitUsage) fs.writeFileSync(options.log, `${JSON.stringify({
      type: 'result', result: '口播全文不得進用量收據', duration_ms: 1234, total_cost_usd: 0.42,
      usage: { input_tokens: 5, output_tokens: 6 },
      modelUsage: { 'claude-opus-5-5': { inputTokens: 10, cacheReadInputTokens: 20, cacheCreationInputTokens: 30, outputTokens: 40, thinkingTokens: 4 } },
    })}\n`)
    if (options?.onSpawn) options.onSpawn({ pid: 4242, pgid: 4242 })
    if (activity.childCode === 0) {
      if (brief.includes('本輪只交研究階段')) {
        write(rel('research-pack.md'), 'research body\n')
        if (!activity.skipEvents && slot !== 'wed') for (const name of FRIDAY_EVENT_FILES) write(rel(name), { events: [] })
      } else {
        write(rel('broadcast-script.md'), `script body ${activity.models.length}\n`)
        write(rel('title-and-description.md'), 'title body\n')
        if (!activity.skipSelfReview) write(`${ep}/cowork/review.md`, `# review\n\n${SELF_REVIEW_FENCE}\n`)
      }
    }
    return { code: activity.childCode, pid: 4242, pgid: 4242, group_gone: activity.groupGone }
  }
  const handoff = async () => {
    activity.handoffs++
    if (slot !== 'wed' && FRIDAY_EVENT_FILES.some(n => !has(rel(n)))) return { code: 9, error: 'PROMOTE_FRIDAY_EVENTS_BLOCKED' }
    stage.writingBrief()
    return { code: activity.handoffCode ?? 0 }
  }

  const options = {
    podcastDir: root, workspaceRoot: root, now: at(`${date}T16:30:00+08:00`),
    inspect, runner, handoff, reconcile: () => {}, cardsProtected: false,
    publicContext: () => ({ episode: ep, podcast: { status: 'read', recent_items: [] }, instagram: { status: 'profile_read', known_posts: [] } }),
    // 測試不應依賴執行機器的剩餘空間；低磁碟行為另有專測注入 false。
    diskSpace: () => ({ ok: true, min_free_bytes: 5 * 1024 * 1024 * 1024, checks: [{ path: root, free_bytes: 8 * 1024 * 1024 * 1024 }] }),
  }
  return { root, ep, write, has, rel, stage, inspect, activity, options }
}

const repairPrepare = f => fs.appendFileSync(path.join(f.root, f.rel('research-pack.md')), '修復研究來源\n')

const stateOf = f => JSON.parse(fs.readFileSync(path.join(f.root, `data/author-jobs/${f.ep}/latest.json`), 'utf8'))
const marker = f => path.join(f.root, f.ep, DEFAULT_TRANSACTION_MARKER)

test('主筆語意視圖保留未來規則與逐筆來源，明列共用 PDF 且不暴露 withheld 文件', t => {
  const f = fixture(t)
  f.write('data/raw/shared.pdf', '%PDF shared\n')
  f.write('data/raw/withheld.pdf', '%PDF withheld\n')
  const manifestPath = `${f.ep}/editorial-intake-sources/research/research-documents.json`
  f.write(manifestPath, {
    complete: false, retro_collected: true,
    gaps: [{ stock_id: '2356', reason: 'PPTX 原件尚未取得' }],
    selection_context: { coverage: '只涵蓋當輪已列名公司' },
    documents: [
      { stock_id: '2356', mops_filename: 'M006.pdf', pdf_path: 'data/raw/shared.pdf', publication_time_verified: false, extraction_status: 'not_extracted', page_count: 8, warning: '頁碼待核' },
      { stock_id: '2356', mops_filename: 'M007.pdf', pdf_path: 'data/raw/shared.pdf', publication_time_verified: false },
      { stock_id: '9999', mops_filename: 'secret.pdf', pdf_path: 'data/raw/withheld.pdf', publication_time_verified: true },
    ],
  })
  const bound = (role, p, extra = {}) => {
    const bytes = fs.readFileSync(path.join(f.root, p))
    return { role, path: p, sha256: crypto.createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length, ...extra }
  }
  const inputs = [
    bound('research_documents', manifestPath),
    bound('candidate_financial_source_3', 'data/raw/shared.pdf', { producer_lane: 'official' }),
    bound('research_document_source_2', 'data/raw/withheld.pdf', { consumable: false }),
  ]
  const future = { source_policy: { exact_rule: '保留完整未來規則' }, nested: { value: 7 } }
  f.write(`${f.ep}/cowork/brief.research.json`, {
    episode: f.ep, phase: 'research', guardrails: future, required_inputs: inputs, optional_inputs: [{ role: 'optional', consumable: false }],
  })
  const briefPath = path.join(f.root, `${f.ep}/cowork/brief.research.json`)
  const briefSha = crypto.createHash('sha256').update(fs.readFileSync(briefPath)).digest('hex')
  const context = authorContext(f.root, f.ep, 'research', briefSha)
  assert.equal(context.schema_version, AUTHOR_CONTEXT_SCHEMA)
  assert.equal(context.sector_board_index, null)
  assert.deepEqual(context.contract.guardrails, future)
  assert.deepEqual(context.contract.optional_inputs, [{ role: 'optional', consumable: false }])
  assert.deepEqual(context.contract.required_inputs.map(x => [x.role, x.path]), inputs.map(x => [x.role, x.path]))
  assert.equal(context.contract.required_inputs.some(x => 'sha256' in x || 'bytes' in x), false)
  assert.equal(context.contract.required_inputs[2].consumable, false)
  assert.equal(context.document_index.documents[0].shared_pdf_document_count, 2)
  assert.equal(context.document_index.documents[1].shared_pdf_document_count, 2)
  assert.equal(context.document_index.documents[0].publication_time_verified, false)
  assert.equal(context.document_index.documents[0].pdf_role, 'candidate_financial_source_3')
  assert.equal(context.document_index.documents[0].extraction_status, 'not_extracted')
  assert.equal(context.document_index.documents[0].page_count, 8)
  assert.equal(context.document_index.documents[0].warning, '頁碼待核')
  assert.equal(context.document_index.complete, false)
  assert.equal(context.document_index.retro_collected, true)
  assert.deepEqual(context.document_index.gaps, [{ stock_id: '2356', reason: 'PPTX 原件尚未取得' }])
  assert.deepEqual(context.document_index.selection_context, { coverage: '只涵蓋當輪已列名公司' })
  assert.equal(context.document_index.documents[2].pdf_path, null)
  assert.equal(context.document_index.documents[2].reading_status, 'NOT_BOUND_OR_WITHHELD')
  assert.equal(JSON.stringify(context.document_index).includes('data/raw/withheld.pdf'), false)

  f.write(`${f.ep}/cowork/brief.research.json`, { episode: f.ep, phase: 'research', required_inputs: inputs, guardrails: { changed: true } })
  assert.throws(() => authorContext(f.root, f.ep, 'research', briefSha), /AUTHOR_CONTEXT_BRIEF_DRIFT/u)
  f.write(`${f.ep}/cowork/brief.research.json`, { episode: f.ep, phase: 'research', guardrails: future, required_inputs: inputs })
  assert.throws(() => authorContext(f.root, f.ep, 'research', briefSha), /AUTHOR_CONTEXT_BRIEF_DRIFT/u)
})

test('週三族群榜提供已綁原件的精簡導覽，不吞雙市場覆蓋、反證或來源漂移', t => {
  const f = fixture(t, { ep: 'ep57', slot: 'wed', date: WED_NEXT })
  const boardPath = `${f.ep}/sector-board.json`
  const row = (stock_id, name, market) => ({
    security: { stock_id, name, market, security_type: 'ordinary', official_industry_name: '電子零組件' },
    memberships: { leader_topic_id: 'industry:28', leader_topic_label: '載板' },
    measures: { published_return_pct: stock_id === '3016' ? 12.3 : -3.2, return_basis: 'total_return', return_status: 'ok', corporate_actions: [], turnover_ntd: 90000000, eligible: true },
  })
  const board = {
    window: { as_of: WED_NEXT },
    scan_contract: { claim_scope: 'all_market_ordinary', rank_metric: 'published_return_pct', return_basis: 'total_return', min_turnover_ntd: 50000000, turnover_window: 'end_day', top_n: 40, leader_profile: 'top40ge3', grouping_precedence: ['official_industry_fallback'] },
    universe: {
      twse: { endpoint_count: 1000, scanned_count: 1000, return_eligible_count: 990, liquidity_eligible_count: 400, excluded: Array(500).fill({ reason: 'not_ordinary' }) },
      tpex: { endpoint_count: 800, scanned_count: 800, return_eligible_count: 790, liquidity_eligible_count: 300, excluded: Array(400).fill({ reason: 'not_ordinary' }) },
    },
    board: { view_kind: 'representative', claims: [{ text: '須核對的主張' }], leader_topic_ids: ['industry:28'], leader_topic_labels: ['載板'], display_precision: 1, strong_row_ids: ['3016'], weak_row_ids: ['6620'] },
    rows: [row('3016', '代表強股', 'twse'), row('6620', '代表弱股', 'tpex'), row('3333', '未選代表股', 'tpex')],
  }
  f.write(boardPath, board)
  const preclosePath = `${f.ep}/editorial-intake-sources/preclose/sector-board.preclose.json`
  f.write(preclosePath, { ...board, board: { ...board.board, strong_row_ids: ['3333'] } })
  const bound = (relative = boardPath, role = 'sector_board') => {
    const bytes = fs.readFileSync(path.join(f.root, relative))
    return { role, path: relative, sha256: crypto.createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length }
  }
  const writeBrief = input => f.write(`${f.ep}/cowork/brief.research.json`, {
    episode: f.ep, phase: 'research',
    required_inputs: [bound(preclosePath, 'intake_preclose_sector_board'), input],
  })
  writeBrief(bound())
  const context = authorContext(f.root, f.ep, 'research')
  assert.equal(context.sector_board_index.source_path, boardPath, '盤前 board 排在正式板前面，仍只能取正式收盤板')
  assert.equal(context.sector_board_index.source_sha256, bound().sha256)
  assert.equal(context.sector_board_index.universe.twse.scanned_count, 1000)
  assert.equal(context.sector_board_index.universe.tpex.scanned_count, 800)
  assert.deepEqual(context.sector_board_index.board.strong.map(x => x.stock_id), ['3016'])
  assert.deepEqual(context.sector_board_index.board.weak.map(x => x.stock_id), ['6620'])
  assert.equal(context.sector_board_index.board.strong[0].published_return_pct, 12.3)
  assert.equal(context.sector_board_index.scan_contract.turnover_window, 'end_day')
  assert.equal(context.sector_board_index.scan_contract.top_n, 40)
  assert.equal(context.sector_board_index.scan_contract.leader_profile, 'top40ge3')
  assert.deepEqual(context.sector_board_index.scan_contract.grouping_precedence, ['official_industry_fallback'])
  assert.equal(context.sector_board_index.board.display_precision, 1)
  assert.equal(context.sector_board_index.board.producer_claims_to_challenge[0].status, 'NOT_A_CONCLUSION')
  assert.deepEqual(context.sector_board_index.breadth_diagnostic.all_market, {
    window_observed_count: 3, window_advancing_count: 1, window_declining_count: 2,
    window_unchanged_count: 0, window_median_return_pct: -3.2,
  })
  assert.match(context.sector_board_index.breadth_diagnostic.basis, /不是單日漲跌/u)
  assert.equal(context.sector_board_index.breadth_diagnostic.leader_topics[0].top40_liquid_return_count, 3)
  assert.equal(context.sector_board_index.breadth_diagnostic.leader_topics[0].strongest_five[0].stock_id, '3016')
  assert.equal(context.sector_board_index.breadth_diagnostic.by_market.twse.strongest_five[0].stock_id, '3016')
  assert.equal(context.sector_board_index.breadth_diagnostic.by_market.tpex.weakest_five[0].stock_id, '3333')
  assert.equal(JSON.stringify(context.sector_board_index).includes('not_ordinary'), false)
  assert.ok(Buffer.byteLength(JSON.stringify(context.sector_board_index)) < fs.statSync(path.join(f.root, boardPath)).size / 4)

  f.write(boardPath, { ...board, rows: [] })
  assert.throws(() => authorContext(f.root, f.ep, 'research'), /AUTHOR_CONTEXT_SOURCE_DRIFT/u)
  writeBrief(bound())
  assert.match(authorContext(f.root, f.ep, 'research').sector_board_index.reason, /AUTHOR_CONTEXT_SECTOR_ROW_MISSING/u)
  f.write(boardPath, { ...board, board: { ...board.board, weak_row_ids: ['3016'] } })
  writeBrief(bound())
  assert.match(authorContext(f.root, f.ep, 'research').sector_board_index.reason, /AUTHOR_CONTEXT_SECTOR_ROW_OVERLAP/u)
  f.write(boardPath, { ...board, universe: { twse: board.universe.twse } })
  writeBrief(bound())
  assert.match(authorContext(f.root, f.ep, 'research').sector_board_index.reason, /AUTHOR_CONTEXT_SECTOR_UNIVERSE_MISSING tpex/u)
  f.write(boardPath, null)
  writeBrief(bound())
  assert.match(authorContext(f.root, f.ep, 'research').sector_board_index.reason, /TypeError/u)
  writeBrief({ ...bound(), consumable: false })
  assert.equal(authorContext(f.root, f.ep, 'research').sector_board_index, null)
})

function bindSectorBoard(f, board) {
  const relative = `${f.ep}/sector-board.json`
  f.write(relative, board)
  const bytes = fs.readFileSync(path.join(f.root, relative))
  f.write(`${f.ep}/cowork/brief.research.json`, {
    episode: f.ep, phase: 'research', required_inputs: [{
      role: 'sector_board', path: relative, bytes: bytes.length,
      sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
    }],
  })
  return relative
}

test('族群摘要的 Top20/40、雙市場前後十名與廣度分母按原件計算', t => {
  const f = fixture(t, { ep: 'ep57', slot: 'wed', date: WED_NEXT })
  const topic = 'industry:28'
  const rows = Array.from({ length: 45 }, (_, i) => ({
    security: { stock_id: String(1000 + i), name: `股${i}`, market: i < 2 || i >= 38 ? 'tpex' : 'twse', security_type: 'ordinary' },
    memberships: { leader_topic_id: [0, 25, 35, 44].includes(i) ? topic : 'other', leader_topic_label: '載板' },
    measures: { published_return_pct: 100 - i, return_status: 'ok', eligible: true },
  }))
  rows.push({
    security: { stock_id: '9999', name: '低流動性反證', market: 'tpex', security_type: 'ordinary' },
    memberships: { leader_topic_id: topic, leader_topic_label: '載板' },
    measures: { published_return_pct: -20, return_status: 'ok', eligible: false },
  })
  bindSectorBoard(f, {
    window: { start: '2026-09-18', end: WED_NEXT },
    scan_contract: { grouping_precedence: ['leader_topic', 'official_industry_fallback'], top_n: 40, turnover_window: 'end_day' },
    universe: { twse: { scanned_count: 36 }, tpex: { scanned_count: 10 } },
    board: { strong_row_ids: ['1000'], weak_row_ids: ['1044'], leader_topic_ids: [topic], leader_topic_labels: ['載板'] },
    rows,
  })
  const index = authorContext(f.root, f.ep, 'research').sector_board_index
  assert.deepEqual(index.scan_contract.grouping_precedence, ['leader_topic', 'official_industry_fallback'])
  assert.equal(index.breadth_diagnostic.leader_topics[0].top20_liquid_return_count, 1)
  assert.equal(index.breadth_diagnostic.leader_topics[0].top40_liquid_return_count, 3)
  assert.equal(index.breadth_diagnostic.all_market_top10_tpex_count, 2)
  assert.equal(index.breadth_diagnostic.all_market_bottom10_tpex_count, 7)
  assert.equal(index.breadth_diagnostic.by_market.tpex.window_observed_count, 10)
  assert.equal(index.breadth_diagnostic.by_market.tpex.liquidity_eligible_count, 9)
  assert.equal(index.breadth_diagnostic.by_market.tpex.window_advancing_count, 9)
  assert.equal(index.breadth_diagnostic.by_market.tpex.window_declining_count, 1)
  assert.equal(index.breadth_diagnostic.all_market.window_observed_count, 46)
  assert.equal(index.breadth_diagnostic.all_market.window_declining_count, 1)
  assert.equal(index.breadth_diagnostic.leader_topics[0].window_observed_count, 5)
  assert.equal(index.breadth_diagnostic.leader_topics[0].window_declining_count, 1)
  assert.equal('advancing_count' in index.breadth_diagnostic.by_market.tpex, false)
})

test('偶數家數的族群窗口中位數取中間兩檔平均', t => {
  const f = fixture(t, { ep: 'ep57', slot: 'wed', date: WED_NEXT })
  const returns = [-1, -0.37, -0.36, 1]
  bindSectorBoard(f, {
    window: { start: '2026-09-18', end: WED_NEXT },
    scan_contract: { turnover_window: 'end_day' },
    universe: { twse: { scanned_count: 2 }, tpex: { scanned_count: 2 } },
    board: { strong_row_ids: ['1003'], weak_row_ids: ['1000'], leader_topic_ids: ['industry:28'], leader_topic_labels: ['載板'] },
    rows: returns.map((value, i) => ({
      security: { stock_id: String(1000 + i), name: `股${i}`, market: i % 2 ? 'tpex' : 'twse', security_type: 'ordinary' },
      memberships: { leader_topic_id: 'industry:28' },
      measures: { published_return_pct: value, return_status: 'ok', eligible: true },
    })),
  })
  const index = authorContext(f.root, f.ep, 'research').sector_board_index
  assert.equal(index.breadth_diagnostic.leader_topics[0].window_median_return_pct, -0.365)
  assert.equal(index.breadth_diagnostic.all_market.window_median_return_pct, -0.365)
})

test('週三主筆外層真流程留下族群導覽成功／降級收據，兩者都繼續叫模型', async t => {
  for (const [kind, selectedId, expected] of [
    ['normal', '1000', 'PRESENT'], ['broken_projection', 'missing', 'UNAVAILABLE'],
  ]) {
    const f = fixture(t, { ep: 'ep57', slot: 'wed', date: WED_NEXT })
    f.stage.raw()
    bindSectorBoard(f, {
      window: { start: '2026-09-18', end: WED_NEXT },
      scan_contract: { turnover_window: 'end_day' },
      universe: { twse: { scanned_count: 1 }, tpex: { scanned_count: 1 } },
      board: { strong_row_ids: [selectedId], weak_row_ids: ['2000'], leader_topic_ids: [], leader_topic_labels: [] },
      rows: [
        { security: { stock_id: '1000', name: '上市', market: 'twse', security_type: 'ordinary' }, measures: { published_return_pct: 2, return_status: 'ok', eligible: true } },
        { security: { stock_id: '2000', name: '上櫃', market: 'tpex', security_type: 'ordinary' }, measures: { published_return_pct: -1, return_status: 'ok', eligible: true } },
      ],
    })
    const result = await runAuthorJob(f.options)
    assert.equal(result.status, 'SELF_REVIEWED_DRAFT', `${kind}: ${result.error}`)
    assert.equal(result.model_calls, 2, kind)
    assert.equal(f.activity.models.length, 2, kind)
    const receipt = result.contexts.research.sector_board_index
    assert.equal(receipt.status, expected, kind)
    assert.ok(receipt.bytes > 0, kind)
    assert.equal(result.steps.find(step => step.label === 'author-research').sector_board_index.status, expected, kind)
    const context = JSON.parse(fs.readFileSync(path.join(f.root, result.contexts.research.path), 'utf8'))
    assert.equal(context.sector_board_index?.status ?? 'PRESENT', expected, kind)
    if (expected === 'UNAVAILABLE') assert.match(receipt.reason, /AUTHOR_CONTEXT_SECTOR_ROW_MISSING/u)
  }
})

test('Claude JSON 回執只抽用量、費用與耗時，忽略正文與雜訊；缺回執不擋稿', t => {
  const f = fixture(t)
  f.write('usage.log', `stderr warning\n${JSON.stringify({
    type: 'result', result: '機密口播', duration_ms: 456, total_cost_usd: 0.12,
    usage: { input_tokens: 2, output_tokens: 3 },
    modelUsage: { 'claude-opus-5-5': { inputTokens: 4, cacheReadInputTokens: 5, cacheCreationInputTokens: 6, outputTokens: 7, thinkingTokens: 1 } },
  })}\n`)
  const usage = modelUsageFromLog(path.join(f.root, 'usage.log'))
  assert.deepEqual(usage, {
    status: 'RECORDED', duration_ms: 456, total_cost_usd: 0.12,
    input_tokens: 4, cache_read_input_tokens: 5, cache_creation_input_tokens: 6,
    prompt_tokens_including_cache: 15, output_tokens: 7, thinking_tokens: 1,
    models: ['claude-opus-5-5'],
  })
  assert.equal(JSON.stringify(usage).includes('機密口播'), false)
  assert.deepEqual(modelUsageFromLog(path.join(f.root, 'missing.log')), { status: 'UNAVAILABLE' })
  f.write('bad.log', 'warning\n{broken json}\n')
  assert.deepEqual(modelUsageFromLog(path.join(f.root, 'bad.log')), { status: 'UNAVAILABLE' })
})

test('本機 Claude launcher 的 opt-in JSON 模式真的傳給 CLI，既有預設不變', t => {
  const f = fixture(t)
  const home = path.join(f.root, 'fake-home')
  const bin = path.join(home, '.local/bin')
  fs.mkdirSync(bin, { recursive: true })
  const fake = path.join(bin, 'claude')
  fs.writeFileSync(fake, `#!/bin/bash
case " $* " in
  *" --output-format json "*) reply='{"type":"result","usage":{"input_tokens":1},"result":"OK"}' ;;
  *) reply='TEXT' ;;
esac
cat >/dev/null
printf '%s\\n' "$reply"
`)
  fs.chmodSync(fake, 0o755)
  f.write('brief.md', '只回 OK。\n')
  // 主 repo #1245（S2a）起，只要設了 MODEL_HANDOFF_IDENTITY_FD（連空字串）就是要求身分 handoff，設定不全就拒絕啟動；
  // 舊版「adapter 讀不到就默默走一般執行」已移除。要走一般路徑就把身分變數從 env 刪掉（外層有設也一樣），不是設成假值。
  const plainLauncherEnv = extra => {
    const env = { ...process.env, HOME: home, ...extra }
    for (const key of Object.keys(env)) if (key.startsWith('MODEL_HANDOFF_')) delete env[key]
    return env
  }
  const workspaceRoot = path.resolve(import.meta.dirname, '../../../..')
  const launched = spawnSync('/bin/bash', [path.join(workspaceRoot, 'scripts/launch-claude.sh'), '--local', path.join(f.root, 'brief.md')], {
    cwd: workspaceRoot, encoding: 'utf8', timeout: 10_000,
    env: plainLauncherEnv({ CLAUDE_LOCAL_OUTPUT_FORMAT: 'json' }),
  })
  assert.equal(launched.status, 0, launched.stderr)
  assert.equal(JSON.parse(launched.stdout.trim().split('\n').at(-1)).result, 'OK')
  const plainEnv = plainLauncherEnv({})
  delete plainEnv.CLAUDE_LOCAL_OUTPUT_FORMAT
  const plain = spawnSync('/bin/bash', [path.join(workspaceRoot, 'scripts/launch-claude.sh'), '--local', path.join(f.root, 'brief.md')], {
    cwd: workspaceRoot, encoding: 'utf8', timeout: 10_000, env: plainEnv,
  })
  assert.equal(plain.status, 0, plain.stderr)
  assert.equal(plain.stdout.trim(), 'TEXT')
})

test('主筆語意視圖遇文件清單 SHA 漂移即停止，writing 保留研究包 SHA', t => {
  const f = fixture(t)
  f.write('data/raw/shared.pdf', '%PDF shared\n')
  const manifestPath = `${f.ep}/editorial-intake-sources/research/research-documents.json`
  f.write(manifestPath, { documents: [{ pdf_path: 'data/raw/shared.pdf', publication_time_verified: true }] })
  const bytes = fs.readFileSync(path.join(f.root, manifestPath))
  const input = { role: 'research_documents', path: manifestPath, sha256: crypto.createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length }
  f.write(`${f.ep}/cowork/brief.research.json`, { episode: f.ep, phase: 'research', required_inputs: [input] })
  f.write(manifestPath, { documents: [] })
  assert.throws(() => authorContext(f.root, f.ep, 'research'), /AUTHOR_CONTEXT_SOURCE_DRIFT/u)

  f.stage.research()
  const pack = `${f.ep}/cowork/staged/research-pack.md`
  const packBytes = fs.readFileSync(path.join(f.root, pack))
  const packSha = crypto.createHash('sha256').update(packBytes).digest('hex')
  f.write(`${f.ep}/cowork/brief.writing.json`, { episode: f.ep, phase: 'writing', required_inputs: [
    { role: 'staged_research_pack', path: pack, sha256: packSha, bytes: packBytes.length },
  ] })
  const context = authorContext(f.root, f.ep, 'writing')
  assert.equal(context.contract.required_inputs[0].sha256, packSha)
  assert.equal('bytes' in context.contract.required_inputs[0], false)
})

test('文件清單缺件在叫模型前停止，不凍結無法消費的來源；同窗補回可接續', async t => {
  const f = fixture(t); f.stage.raw()
  const manifest = `${f.ep}/editorial-intake-sources/research/research-documents.json`
  f.write(manifest, { documents: [] })
  const bytes = fs.readFileSync(path.join(f.root, manifest))
  f.write(`${f.ep}/cowork/brief.research.json`, { episode: f.ep, phase: 'research', required_inputs: [
    { role: 'research_documents', path: manifest, sha256: crypto.createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length },
  ] })
  fs.rmSync(path.join(f.root, manifest))
  const first = await runAuthorJob(f.options)
  assert.equal(first.status, 'AUTHOR_REPAIR_REQUIRED')
  assert.equal(first.model_calls, 0)
  assert.equal(f.activity.models.length, 0)
  assert.equal(f.has(`${f.ep}/cowork/source-freeze.json`), false)
  assert.equal(fs.existsSync(marker(f)), false)
  f.write(manifest, { documents: [] })
  const second = await runAuthorJob({ ...f.options, now: at(`${FRI}T16:40:00+08:00`) })
  assert.equal(second.status, 'SELF_REVIEWED_DRAFT', second.error)
  assert.equal(f.activity.modelBriefs[0].includes('週三族群榜先看'), false)
  assert.equal(second.attempt, first.attempt)
  assert.equal(second.model_calls, 2)
  assert.equal(f.has(`${f.ep}/cowork/source-freeze.json`), true)
})

test('語意視圖寫不出時不先凍結來源，零模型同窗修好可重試且不殘留舊錯誤', async t => {
  const f = fixture(t); f.stage.raw()
  const blockedPath = path.join(f.root, `data/author-jobs/${f.ep}/context-1-1630-research.json`)
  fs.mkdirSync(blockedPath, { recursive: true })
  const first = await runAuthorJob(f.options)
  assert.equal(first.status, 'AUTHOR_REPAIR_REQUIRED')
  assert.equal(first.model_calls, 0)
  assert.equal(f.activity.models.length, 0)
  assert.equal(f.has(`${f.ep}/cowork/source-freeze.json`), false)
  assert.equal(fs.existsSync(marker(f)), false)
  assert.match(first.next_action, /同一 window 重試/u)
  fs.rmdirSync(blockedPath)
  const second = await runAuthorJob({ ...f.options, now: at(`${FRI}T16:40:00+08:00`) })
  assert.equal(second.status, 'SELF_REVIEWED_DRAFT', second.error)
  assert.equal(second.attempt, first.attempt)
  assert.equal('error' in second, false)
})

test('凍結瞬間 research brief 漂移須撤銷本次 freeze，不使兩個 window 永久卡住', async t => {
  const f = fixture(t); f.stage.raw()
  const originalRename = fs.renameSync
  let changed = false
  fs.renameSync = (from, to) => {
    originalRename(from, to)
    if (!changed && String(to).endsWith('source-freeze.json')) {
      changed = true
      fs.appendFileSync(path.join(f.root, `${f.ep}/cowork/brief.research.json`), ' ')
    }
  }
  let first
  try { first = await runAuthorJob(f.options) } finally { fs.renameSync = originalRename }
  assert.equal(changed, true)
  assert.equal(first.status, 'AUTHOR_REPAIR_REQUIRED')
  assert.equal(first.model_calls, 0)
  assert.match(first.error, /AUTHOR_CONTEXT_PRESPAWN_DRIFT/u)
  assert.equal(f.has(`${f.ep}/cowork/source-freeze.json`), false)
  const second = await runAuthorJob({ ...f.options, now: at(`${FRI}T16:40:00+08:00`) })
  assert.equal(second.status, 'SELF_REVIEWED_DRAFT', second.error)
  assert.equal(second.attempt, first.attempt)
})

test('真 OS 子程序：等待群組消失才回傳，錯誤與逾時皆不冒充成功', async t => {
  const f = fixture(t)
  const options = { cwd: f.root, log: path.join(f.root, 'process.log'), timeoutMs: 5000 }
  const failed = await runAuthorChild(process.execPath, ['-e', 'process.exit(7)'], options)
  assert.equal(failed.code, 7); assert.equal(failed.group_gone, true)
  const expired = await runAuthorChild(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { ...options, timeoutMs: 100 })
  assert.equal(expired.code, 124); assert.equal(expired.group_gone, true)
})

test('壞掉的 durable state 不當作空窗重付費', async t => {
  const f = fixture(t); f.stage.raw()
  f.write(`data/author-jobs/${f.ep}/latest.json`, '{bad json')
  await assert.rejects(() => runAuthorJob(f.options), /AUTHOR_STATE_INVALID/u)
  assert.equal(f.activity.models.length, 0)
})

test('marker 不可改到 consumer 看不到的另一條路徑', async t => {
  const f = fixture(t)
  await assert.rejects(() => runAuthorJob({...f.options, transactionMarker:'cowork/other.json'}), /AUTHOR_MARKER_CONTRACT_MISMATCH/u)
  assert.equal(f.activity.models.length, 0)
})

test('真來源 checker 拒絕未驗 brief，零模型', async t => {
  const f = fixture(t); f.stage.raw()
  const result = await runAuthorJob({ ...f.options, inspect: inspectCoworkHandoff })
  assert.equal(result.status, 'WAITING_SOURCE')
  assert.equal(f.activity.models.length, 0)
})

test('上游尚未建立 cowork 目錄時先回 WAITING_SOURCE，不讓 guard 缺目錄變成 exit 2', async t => {
  const f = fixture(t)
  fs.rmSync(path.join(f.root, f.ep, 'cowork'), { recursive: true, force: true })
  const result = await runAuthorJob({ ...f.options, inspect: inspectCoworkHandoff })
  assert.equal(result.status, 'WAITING_SOURCE')
  assert.equal(result.observed_state, 'INPUT_BLOCKED')
  assert.equal(f.activity.models.length, 0)
  assert.equal(fs.existsSync(path.join(f.root, 'data/author-jobs')), false)
  assert.equal(fs.existsSync(path.join(f.root, f.ep, 'cowork/.session-lock')), false)
})

test('writer state 目錄建立失敗時先於 acquire fail closed，不留下殘鎖', async t => {
  const f = fixture(t)
  f.stage.raw()
  f.write('data/author-jobs', 'occupied\n')
  let acquired = false
  await assert.rejects(() => runAuthorJob({
    ...f.options,
    acquire: () => { acquired = true; throw Error('不應取得 guard') },
  }), /ENOTDIR|EEXIST/u)
  assert.equal(acquired, false)
  assert.equal(fs.existsSync(path.join(f.root, f.ep, 'cowork/.session-lock')), false)
})

test('外部 transaction marker 優先於缺料等待，必須交 Code 而非靜音成 WAITING_SOURCE', async t => {
  const f = fixture(t)
  f.write(`${f.ep}/cowork/author-transaction.json`, { schema_version: 'foreign', episode: f.ep })
  const result = await runAuthorJob({
    ...f.options,
    inspect: () => ({ state: 'INPUT_BLOCKED', errors: ['no raw'], next_action: 'wait raw' }),
  })
  assert.equal(result.status, 'AUTHOR_TRANSACTION_PRESENT')
  assert.equal(f.activity.models.length, 0)
  assert.equal(fs.existsSync(path.join(f.root, 'data/author-jobs')), false)
})

test('同 window AUTHORING 優先於 brief 漂移等待，保留中斷／存活警報', async t => {
  const f = fixture(t)
  f.write(`data/author-jobs/${f.ep}/latest.json`, {
    schema_version: AUTHOR_SCHEMA_VERSION, episode: f.ep, air_date: FRI, slot_type: 'fri',
    author_role: 'claude-code', window: '16:30', status: 'AUTHORING', attempt: 1,
    model_calls: 1, child: { pgid: 999999 },
  })
  const result = await runAuthorJob({
    ...f.options,
    inspect: () => ({ state: 'WRITING_BINDING_BLOCKED', errors: ['brief drift'], next_action: 'repair' }),
  })
  assert.equal(result.status, 'AUTHOR_INTERRUPTED')
  assert.equal(result.model_calls, 1)
  assert.equal(f.activity.models.length, 0)
})

test('WRITING_BINDING_BLOCKED 仍走 guard 內收據，不被缺料早退吞掉', async t => {
  const f = fixture(t)
  const result = await runAuthorJob({
    ...f.options,
    inspect: () => ({ state: 'WRITING_BINDING_BLOCKED', errors: ['brief drift'], next_action: 'repair' }),
  })
  assert.equal(result.status, 'WAITING_SOURCE')
  assert.equal(f.activity.models.length, 0)
  assert.ok(fs.existsSync(path.join(f.root, 'data/author-jobs', f.ep, 'latest.json')))
  assert.equal(fs.existsSync(path.join(f.root, f.ep, 'cowork/.session-lock')), false)
})

test('跨 window 仍在跑的 AUTHORING 優先於缺料等待，回報 AUTHOR_GROUP_ALIVE', async t => {
  const f = fixture(t)
  const child = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { detached: true, stdio: 'ignore' })
  const pgid = child.pid
  assert.ok(Number.isInteger(pgid) && pgid > 0)
  child.unref()
  t.after(() => {
    try { process.kill(-pgid, 'SIGTERM') } catch {}
  })
  await new Promise(resolve => setTimeout(resolve, 25))
  f.write(`data/author-jobs/${f.ep}/latest.json`, {
    schema_version: AUTHOR_SCHEMA_VERSION, episode: f.ep, air_date: FRI, slot_type: 'fri',
    author_role: 'claude-code', window: '16:30', status: 'AUTHORING', attempt: 1,
    model_calls: 1, child: { pid: pgid, pgid },
  })
  const result = await runAuthorJob({
    ...f.options, now: at(`${FRI}T18:30:00+08:00`),
    inspect: () => ({ state: 'WRITING_BINDING_BLOCKED', errors: ['brief drift'], next_action: 'repair' }),
  })
  assert.equal(result.status, 'AUTHOR_GROUP_ALIVE')
  assert.equal(result.model_calls, 1)
  assert.equal(f.activity.models.length, 0)
})

test('既有 AUTHOR_GROUP_ALIVE 仍活著時，釋鎖後也不得重叫模型', async t => {
  const f = fixture(t)
  const child = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { detached: true, stdio: 'ignore' })
  const pgid = child.pid
  assert.ok(Number.isInteger(pgid) && pgid > 0)
  child.unref()
  t.after(() => {
    try { process.kill(-pgid, 'SIGTERM') } catch {}
  })
  await new Promise(resolve => setTimeout(resolve, 25))
  f.write(`data/author-jobs/${f.ep}/latest.json`, {
    schema_version: AUTHOR_SCHEMA_VERSION, episode: f.ep, air_date: FRI, slot_type: 'fri',
    author_role: 'claude-code', window: '16:30', status: 'AUTHOR_GROUP_ALIVE', attempt: 1,
    model_calls: 1, child: { pid: pgid, pgid },
  })
  const result = await runAuthorJob({
    ...f.options, now: at(`${FRI}T18:30:00+08:00`),
    inspect: () => ({ state: 'WRITING_REQUIRED', errors: [], next_action: 'write' }),
  })
  assert.equal(result.status, 'AUTHOR_GROUP_ALIVE')
  assert.equal(result.model_calls, 1)
  assert.equal(f.activity.models.length, 0)
})

test('PREPARING 的子程序群仍活著時，跨 window 不得重跑 prepare', async t => {
  const f = fixture(t)
  const child = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { detached: true, stdio: 'ignore' })
  const pgid = child.pid
  assert.ok(Number.isInteger(pgid) && pgid > 0)
  child.unref()
  t.after(() => {
    try { process.kill(-pgid, 'SIGTERM') } catch {}
  })
  await new Promise(resolve => setTimeout(resolve, 25))
  f.write(`data/author-jobs/${f.ep}/latest.json`, {
    schema_version: AUTHOR_SCHEMA_VERSION, episode: f.ep, air_date: FRI, slot_type: 'fri',
    author_role: 'claude-code', window: '16:30', status: 'PREPARING', phase: 'writing-prepare',
    attempt: 1, model_calls: 0, child: { pid: pgid, pgid, phase: 'writing-prepare' },
  })
  const result = await runAuthorJob({
    ...f.options, now: at(`${FRI}T18:30:00+08:00`),
    inspect: () => ({ state: 'WRITING_REQUIRED', errors: [], next_action: 'write' }),
  })
  assert.equal(result.status, 'AUTHOR_GROUP_ALIVE')
  assert.equal(result.model_calls, 0)
  assert.equal(f.activity.models.length, 0)
})

test('inbox transaction 優先於缺料等待，不先取 writer guard', async t => {
  const f = fixture(t)
  f.write(`${f.ep}/cowork/inbox-transaction.json`, { schema_version: 'inbox/v1' })
  const result = await runAuthorJob({
    ...f.options,
    inspect: () => ({ state: 'INBOX_TRANSACTION_BLOCKED', errors: ['inbox pending'], next_action: 'wait adoption' }),
  })
  assert.equal(result.status, 'INBOX_TRANSACTION_BLOCKED')
  assert.equal(f.activity.models.length, 0)
  assert.equal(fs.existsSync(path.join(f.root, f.ep, 'cowork/.session-lock')), false)
})

test('prepare 子程序群仍存活即保留 guard，不可啟動 writing', async t => {
  const f = fixture(t); f.stage.raw(); f.stage.research()
  const result = await runAuthorJob({ ...f.options, handoff: async () => ({code: 0, group_gone: false}) })
  assert.equal(result.status, 'AUTHOR_GROUP_ALIVE')
  assert.ok(f.has(`${f.ep}/cowork/.session-lock/owner`))
  assert.equal(f.activity.models.length, 0)
})

test('window 邊界：16:29 不跑、16:30 起算、18:30 是第二窗、23:00 收工', () => {
  const minutes = iso => resolveAuthorWindow(at(`${FRI}T${iso}+08:00`))
  assert.equal(minutes('16:29:59'), null)
  assert.equal(minutes('16:30:00').id, '16:30')
  assert.equal(minutes('18:29:59').id, '16:30')
  assert.equal(minutes('18:30:00').id, '18:30')
  assert.equal(minutes('22:59:59').id, '18:30')
  assert.equal(minutes('23:00:00'), null)
})

test('尚未切換的舊週三／非當日／16:29：NOT_DUE、零模型、不寫 state', async t => {
  const cases = [
    ['wed 集', { slot: 'wed', date: WED }, `${WED}T16:30:00+08:00`],
    ['非當日', {}, '2026-09-17T16:30:00+08:00'],
    ['16:29', {}, `${FRI}T16:29:00+08:00`],
  ]
  for (const [label, override, iso] of cases) {
    const f = fixture(t, override)
    f.stage.raw()
    const result = await runAuthorJob({ ...f.options, now: at(iso) })
    assert.equal(result.status, 'NOT_DUE', label)
    assert.equal(f.activity.models.length, 0, label)
    assert.equal(fs.existsSync(path.join(f.root, 'data/author-jobs')), false, label)
    assert.equal(fs.existsSync(marker(f)), false, label)
  }
})

test('下一個週三起本機 Claude Code 主筆：研究不產 Friday 事件檔，仍完成整稿', async t => {
  const f = fixture(t, { slot: 'wed', date: WED_NEXT })
  f.stage.raw()
  f.activity.emitUsage = true
  const result = await runAuthorJob({ ...f.options, now: at(`${WED_NEXT}T16:30:00+08:00`) })
  assert.equal(result.status, 'SELF_REVIEWED_DRAFT', result.error)
  assert.deepEqual(f.activity.models.map(name => name.includes('research')), [true, false])
  assert.deepEqual(f.activity.modelEnvs.map(env => [env.CLAUDE_MODEL, env.CLAUDE_CODE_EFFORT_LEVEL]), [
    ['claude-opus-5-5', 'medium'], ['claude-opus-5-5', 'medium'],
  ])
  assert.deepEqual(f.activity.modelEnvs.map(env => env.CLAUDE_LOCAL_OUTPUT_FORMAT), ['json', 'json'])
  assert.equal(result.model_usage.research.prompt_tokens_including_cache, 60)
  assert.equal(result.model_usage.writing.total_cost_usd, 0.42)
  assert.equal(fs.readFileSync(path.join(f.root, `data/author-jobs/${f.ep}/latest.json`), 'utf8').includes('口播全文不得進用量收據'), false)
  assert.equal(result.public_release_context.podcast, 'read')
  assert.equal(result.public_release_context.sha256,
    crypto.createHash('sha256').update(fs.readFileSync(path.join(f.root, result.public_release_context.path))).digest('hex'))
  assert.equal(f.has(f.rel(FRIDAY_EVENT_FILES[0])), false)
  assert.equal(f.has(f.rel(FRIDAY_EVENT_FILES[1])), false)
  assert.equal(result.output.staged['research-pack.md'] !== null, true)
  assert.equal(Object.hasOwn(result.output.staged, FRIDAY_EVENT_FILES[0]), false)
  for (const phase of ['research', 'writing']) {
    const bound = result.contexts[phase]
    assert.ok(bound?.path, `${phase} 的語意視圖必須落檔`)
    const bytes = fs.readFileSync(path.join(f.root, bound.path))
    assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'), bound.sha256)
    const context = JSON.parse(bytes.toString('utf8'))
    assert.equal(context.schema_version, AUTHOR_CONTEXT_SCHEMA)
    assert.equal(context.derived_from.sha256, bound.source_sha256)
    assert.ok(f.activity.modelBriefs.some(prompt => prompt.includes(bound.path)))
  }
  assert.ok(f.activity.modelBriefs.every(prompt => prompt.includes('check-cowork-brief.mjs')))
  assert.match(f.activity.modelBriefs[0], /python3 tools\/public-release-context\.py --episode ep\d+/u)
  assert.match(f.activity.modelBriefs[0], /"podcast":\{"status":"read"/u)
  assert.match(f.activity.modelBriefs[1], /公開延續核對/u)
  assert.match(f.activity.modelBriefs[0], /實際讀過的 PDF 標 READ、頁碼及支撐／反證/u)
  assert.match(f.activity.modelBriefs[0], /未讀者按主題分組列數量與 SKIPPED 理由，不逐筆抄整份清單/u)
  assert.match(f.activity.modelBriefs[0], /未讀的原件不得宣稱已核查/u)
  assert.match(f.activity.modelBriefs[0], /sector_board_index 的兩市覆蓋、分市場強弱榜、族群窗口中位報酬/u)
  assert.match(f.activity.modelBriefs[0], /不拿 intake_preclose_sector_board 冒充/u)
  assert.match(f.activity.modelBriefs[0], /若導覽為 null／UNAVAILABLE，僅在 brief 中 sector_board 可消費時回查其原件；被標 consumable:false 就不得開/u)
  assert.deepEqual(result.contexts.research.sector_board_index, { status: 'NULL', bytes: 0 })
  assert.match(f.activity.modelBriefs[1], /先核對閱讀帳與 PDF 頁碼錨/u)
  assert.match(f.activity.modelBriefs[1], /具名同層比較、證據差分、目前價格反映多少/u)
  assert.equal(result.model_usage_history.length, 2)
  const cost = productionCost(f.root, f.ep)
  assert.equal(cost.lanes.author.calls.length, 2, 'report must consume the real author receipt')
  assert.equal(cost.known_tokens.claude_prompt_including_cache, 120)
  assert.equal(cost.known_cost_usd, Number((result.model_usage.research.total_cost_usd + result.model_usage.writing.total_cost_usd).toFixed(6)))
  const noop = await runAuthorJob({ ...f.options, now: at(`${WED_NEXT}T18:30:00+08:00`) })
  assert.equal(noop.status, 'NOOP_SELF_REVIEWED_DRAFT')
  assert.equal(noop.model_calls, 0)
  assert.equal(noop.model_usage_history.length, 2)
  assert.equal(noop.model_usage.research.prompt_tokens_including_cache, 60)
  assert.equal(noop.model_usage.writing.total_cost_usd, 0.42)
  assert.equal(f.activity.models.length, 2)
})

test('模型返回後來源或語意視圖漂移，保留 transaction 並停止寫稿', async t => {
  for (const tamper of ['context', 'source']) {
    const f = fixture(t); f.stage.raw()
    const runner = async (...args) => {
      const result = await f.options.runner(...args)
      const relative = tamper === 'context'
        ? `data/author-jobs/${f.ep}/context-1-1630-research.json`
        : `${f.ep}/cowork/brief.research.json`
      fs.appendFileSync(path.join(f.root, relative), 'tamper')
      return result
    }
    const result = await runAuthorJob({ ...f.options, runner })
    assert.equal(result.status, 'AUTHOR_REPAIR_REQUIRED', `${tamper}: ${result.error}`)
    assert.match(result.error, /AUTHOR_CONTEXT_POSTMODEL_DRIFT research/u)
    assert.equal(result.model_calls, 1)
    assert.equal(f.activity.models.length, 1)
    assert.equal(fs.existsSync(marker(f)), true)
  }
})

test('錄完保護走真 inspectCoworkHandoff：零模型、不寫 state、不留 marker', async t => {
  const f = fixture(t)
  f.stage.raw()
  f.write(`${f.ep}/cowork/recording-completed.json`, {
    schema_version: 'host-recording-completed/v1', episode: f.ep, air_date: FRI,
    source: 'direct-user-message', owner_words: '錄完了', observed_at: `${FRI}T08:00:00.000Z`,
  })
  const result = await runAuthorJob({ ...f.options, inspect: inspectCoworkHandoff })
  assert.equal(result.status, 'RECORDED_PROTECTED')
  assert.equal(f.activity.models.length, 0)
  assert.equal(fs.existsSync(path.join(f.root, 'data/author-jobs')), false)
  assert.equal(fs.existsSync(marker(f)), false)
})

test('raw 缺：WAITING_SOURCE 不耗 window；同 window 下一 tick 補上 raw 仍可叫模型', async t => {
  const f = fixture(t)
  const first = await runAuthorJob(f.options)
  assert.equal(first.status, 'WAITING_SOURCE')
  assert.equal(first.model_calls, 0)
  assert.equal(f.activity.models.length, 0)
  f.stage.raw()
  const second = await runAuthorJob({ ...f.options, now: at(`${FRI}T16:40:00+08:00`) })
  assert.equal(second.status, 'SELF_REVIEWED_DRAFT', second.error)
  assert.equal(f.activity.models.length, 2)
})

test('磁碟低於門檻先等待，不取 guard、不叫模型、不消耗 window', async t => {
  const f = fixture(t)
  f.stage.raw()
  let acquired = false
  const result = await runAuthorJob({
    ...f.options,
    acquire: () => { acquired = true; throw new Error('不應取得 guard') },
    diskSpace: () => ({ ok: false, min_free_bytes: 1000, checks: [{ path: '/private/tmp', free_bytes: 12 }] }),
  })
  assert.equal(result.status, 'WAITING_DISK_SPACE')
  assert.equal(result.model_calls, 0)
  assert.equal(acquired, false)
  assert.equal(f.activity.models.length, 0)
})

test('主筆第一次消費 brief 前留下 durable source freeze，成功後仍保留', async t => {
  const f = fixture(t)
  f.stage.raw()
  const result = await runAuthorJob(f.options)
  assert.equal(result.status, 'SELF_REVIEWED_DRAFT', result.error)
  const freezePath = path.join(f.root, f.ep, 'cowork/source-freeze.json')
  assert.equal(fs.existsSync(freezePath), true)
  const freeze = JSON.parse(fs.readFileSync(freezePath, 'utf8'))
  assert.equal(freeze.schema_version, 'podcast-source-freeze/v1')
  assert.equal(freeze.episode, f.ep)
  assert.match(freeze.brief_research_sha256, /^[0-9a-f]{64}$/u)
})

test('EP58 主筆啟動前凍結方法原件，留下可重驗的當集版本', async t => {
  const f = fixture(t, { ep: 'ep58', slot: 'fri', date: '2026-09-25' })
  f.stage.raw()
  const content = 'Friday method version\n'
  f.write('cowork-workflow.md', content)
  f.write('ep58/cowork/brief.research.json', {
    episode: 'ep58', phase: 'research', required_inputs: [{
      role: 'cowork_workflow', path: 'cowork-workflow.md',
      sha256: crypto.createHash('sha256').update(content).digest('hex'), bytes: Buffer.byteLength(content), producer_lane: 'none',
    }], optional_inputs: [],
  })
  const result = await runAuthorJob(f.options)
  assert.equal(result.status, 'SELF_REVIEWED_DRAFT', result.error)
  const manifest = JSON.parse(fs.readFileSync(path.join(f.root, 'ep58/cowork/method-snapshots/manifest.json'), 'utf8'))
  assert.equal(manifest.inputs.length, 1)
  assert.equal(manifest.inputs[0].role, 'cowork_workflow')
  assert.equal(fs.readFileSync(path.join(f.root, manifest.inputs[0].snapshot_path), 'utf8'), content)
  assert.equal(result.steps.some(step => step.label === 'method-snapshots'), true)
  assert.equal(f.activity.models.length, 2)
  assert.ok(f.activity.modelBriefs.every(brief => brief.includes('method-snapshots/manifest.json')))
  assert.ok(f.activity.modelBriefs.every(brief => brief.includes('不要改讀 root 當下的新版本')))
})

test('EP58+ 方法原件按階段讀：主幹全文、其餘照 source_policy 定點，不再泛指讀全部；EP57 以前提示不變', async t => {
  const roleTokens = prompt => prompt.match(/\b[a-z]+(?:_[a-z]+)+\b/gu) ?? []
  const methodLine = prompt => prompt.split('\n').find(line => line.includes('method-snapshots/manifest.json')) ?? ''
  const f = fixture(t, { ep: 'ep58', slot: 'fri', date: '2026-09-25' })
  f.stage.raw()
  const content = 'Friday method version\n'
  f.write('cowork-workflow.md', content)
  f.write('ep58/cowork/brief.research.json', {
    episode: 'ep58', phase: 'research', required_inputs: [{
      role: 'cowork_workflow', path: 'cowork-workflow.md',
      sha256: crypto.createHash('sha256').update(content).digest('hex'), bytes: Buffer.byteLength(content), producer_lane: 'none',
    }], optional_inputs: [],
  })
  const result = await runAuthorJob(f.options)
  assert.equal(result.status, 'SELF_REVIEWED_DRAFT', result.error)
  const [research, writing] = f.activity.modelBriefs.map(methodLine)
  for (const [phase, line] of [['research', research], ['writing', writing]]) {
    assert.ok(line, `${phase} 必須有 snapshot 讀取行`)
    assert.match(line, /按 snapshot_path 讀，不要改讀 root 當下的新版本/u, phase)
    assert.match(line, new RegExp(`cowork_workflow〈每階段讀序〉的 ${phase} 順序`, 'u'), phase)
    assert.match(line, /source_policy 中點名該 role 的條文所指章節與用途/u, phase)
    assert.match(line, new RegExp(`「方法規範讀序（${phase}）」`, 'u'), phase)
    assert.match(line, /不整批通讀/u, phase)
    assert.match(line, /定點回查同一份 snapshot/u, phase)
    // 舊泛指＝把 16 份已綁原件整批讀一遍；不得回來。
    assert.doesNotMatch(line, /其餘已綁方法原件。|等已綁方法原件|讀全部已綁方法原件/u, phase)
    // 提示點名的 role 必須是真的已綁 role，改名或打錯字就紅。
    for (const token of roleTokens(line)) {
      if (['snapshot_path', 'source_policy'].includes(token)) continue
      assert.ok(BOUND_METHOD_ROLES.includes(token), `${phase} 提示提到不存在的 role：${token}`)
    }
  }
  assert.match(research, /完整讀 cowork_workflow、editorial_method、owner_rulings（裁決先於詞庫）/u)
  assert.match(research, /card_format_system、short_video_tagging、handoff_gate 是 source_policy 所列下游協作參照，研究階段不預讀/u)
  for (const role of ['cowork_workflow', 'owner_rulings', 'voice_lexicon', 'pre_write_transcript_review',
    'voice_profile', 'audience_and_tone', 'production_guideline', 'editorial_method']) {
    assert.match(writing, new RegExp(`完整讀[^；]*${role}`, 'u'), `writing 口吻／寫法來源 ${role} 必須全文讀`)
  }
  assert.match(writing, /card_format_system、short_video_tagging 依 source_policy 下游協作參照條，只為段落切點與數字口徑定點查/u)
  assert.match(writing, /handoff_gate 管錄後交付，寫稿不預讀/u)
  // 整份 EP58+ prompt（不只開頭那行）都不得用 root 方法檔名指路，否則模型可能改讀 root 新版。
  const rootMethodNames = [...METHOD_CANONICAL_INPUTS, ...VOICE_CALIBRATION_INPUTS].map(([, file]) => file)
    .concat(['episode-workflow.md', 'editorial-method.md', 'voice-profile-奎叔.md', 'audience-and-tone.md', 'owner-rulings.jsonl'])
    .map(file => file.replace(/\.(md|jsonl)$/u, ''))
  for (const [index, prompt] of f.activity.modelBriefs.entries()) {
    for (const name of rootMethodNames) assert.equal(prompt.includes(name), false, `EP58+ prompt #${index} 用 root 檔名指路：${name}`)
  }
  const writingPrompt = f.activity.modelBriefs[1]
  assert.match(writingPrompt, /依 snapshot 內 cowork_workflow 的 writing 讀序讀完已驗研究包全文/u)
  assert.match(writingPrompt, /週三第二段照 snapshot 內 editorial_method〈每週三固定次序〉/u)
  assert.match(writingPrompt, /依 snapshot 內 editorial_method 四問通讀全稿/u)
  // 提示引用的 source_policy 條名必須真的由 builder 產出，否則是指向不存在的錨點。
  const builder = fs.readFileSync(path.join(import.meta.dirname, 'build-cowork-brief.mjs'), 'utf8')
  for (const anchor of ['方法規範讀序（research）', '方法規範讀序（writing）', '口吻校準讀序（research）', '完整裁決讀序',
    'card_format_system、short_video_tagging、handoff_gate 是下游協作參照']) {
    assert.ok(builder.includes(anchor), `builder source_policy 缺錨點：${anchor}`)
  }
  assert.ok(fs.readFileSync(path.join(import.meta.dirname, '..', 'cowork-workflow.md'), 'utf8').includes('每階段讀序：'), 'cowork_workflow 缺〈每階段讀序〉錨點')

  const legacy = fixture(t)
  legacy.stage.raw()
  const old = await runAuthorJob(legacy.options)
  assert.equal(old.status, 'SELF_REVIEWED_DRAFT', old.error)
  assert.equal(legacy.activity.modelBriefs.some(prompt => prompt.includes('method-snapshots')), false)
  assert.match(legacy.activity.modelBriefs[0], /先完整讀 .*cowork-workflow\.md、.*editorial-method\.md，依現行讀序先讀裁決再讀詞庫。/u)
  assert.match(legacy.activity.modelBriefs[1], /按現行讀序讀全部已綁方法原件（裁決先於詞庫）。/u)
  for (const sentence of ['依 cowork-workflow.md 的 writing 讀序讀完已驗研究包全文', '週三第二段照 editorial-method.md〈每週三固定次序〉',
    '依 editorial-method 四問通讀全稿']) {
    assert.ok(legacy.activity.modelBriefs[1].includes(sentence), `legacy writing 原句不得改：${sentence}`)
  }
  assert.doesNotMatch(legacy.activity.modelBriefs[1], /週五第二段不能只開上週的獎/u)
})

test('週五研究 prompt 帶 check-friday-events 解出的上一個 Friday register，不叫主筆自行回溯', async t => {
  const f = fixture(t, { ep: 'ep58', slot: 'fri', date: '2026-09-25' })
  // 建立時快照仍指 ep54；EP56 事後才對帳成 published。沿鏈會得到 ep54，EP58 規則要 ep56。
  const registryFile = path.join(f.root, 'episode-registry.json')
  const registry = JSON.parse(fs.readFileSync(registryFile, 'utf8'))
  registry.episodes.ep56 = { episode: 56, air_date: FRI, weekday: 'fri', slot_type: 'fri', status: 'published', previous_published_episode: 'ep54', exception: null }
  fs.writeFileSync(registryFile, `${JSON.stringify(registry, null, 2)}\n`)
  f.write('ep56/event-forward-register.json', forwardRegister('ep56', FRI))
  f.stage.raw()
  const result = await runAuthorJob(f.options)
  assert.equal(result.status, 'SELF_REVIEWED_DRAFT', result.error)
  const research = f.activity.modelBriefs.find(brief => brief.includes('本輪只交研究階段'))
  assert.match(research, /上一個 Friday 已由同一套規則解出：ep56（2026-09-18）/u)
  assert.match(research, /source_register\.path 填 ep56\/event-forward-register\.json/u)
  assert.match(research, /上週事件在 JSON 逐件對帳；broadcast 只標真正會改變本集判斷/u)
  const writing = f.activity.modelBriefs.find(brief => brief.includes('本輪交寫稿階段三件事'))
  assert.match(writing, /多家公司都沒有會改判的新資訊時，合併一句交代/u)
  // Codex R18：上週五的實錄與最近一集實錄是兩個身分；後者不准被當成上週五。
  assert.match(writing, /開獎母體只認 brief 的 parent_published_calls；那一集實際怎麼講只認 input_dispositions\.parent_friday_transcript/u)
  assert.match(writing, /不存在或 consumable:false 就照 reason 照實說上週五實錄缺件/u)
  assert.match(writing, /prior_actual_transcript 是播出日前最近一集已發布的實錄（週五集時通常是週三那集），只用來對照講稿與口條、校準語氣，不是上週五/u)
  assert.doesNotMatch(writing, /prior_actual_transcript 與 parent_published_calls（上一個週五）/u)
  assert.doesNotMatch(research, /只認 brief 的 prior_actual_transcript／parent_published_calls/u)
  assert.match(research, /週五開獎比較基準仍只認上一個週五：brief 的 parent_published_calls 與 input_dispositions\.parent_friday_transcript/u)
  assert.match(writing, /逐段回答「這段提供哪個上一個週五沒有的判斷」/u)
  assert.match(writing, /voice_profile §13B.*作者自保旁白/u)
  assert.match(writing, /仍是觀察／追蹤／等待／先不動作，不得改名冒充升級/u)
  assert.match(writing, /即使結尾已說「現金第一」，也不能先用多段篇幅逐檔重播上週條件/u)
  assert.match(writing, /週五第二段不能只開上週的獎：用已凍結的最新完整交易日證據/u)
  assert.match(writing, /證據分不出先後就直說沒有族群勝出、現金優先/u)
  assert.match(writing, /不預填晚間四象限個股名單/u)
  // expected 從檔案 bytes 獨立算，不從 resolver 取。
  const sourceSha = crypto.createHash('sha256').update(fs.readFileSync(path.join(f.root, 'ep56/event-forward-register.json'))).digest('hex')
  assert.ok(research.includes(`sha256 填 ${sourceSha}`), 'prompt 的 SHA 必須是 canonical register 實算值')
})

test('EP60 Friday 主筆收到唯一不口播的下週展望錨點，不倒打 EP58', async t => {
  const f = fixture(t, { ep: 'ep60', slot: 'fri', date: '2026-10-02' })
  f.stage.raw()
  const result = await runAuthorJob(f.options)
  assert.equal(result.status, 'SELF_REVIEWED_DRAFT', result.error)
  const writing = f.activity.modelBriefs.find(brief => brief.includes('本輪交寫稿階段三件事'))
  assert.match(writing, /單獨放一行 <!-- friday-outlook -->/u)
  assert.match(writing, /writing check 與錄音 gate 共用這一條結構檢查/u)
})

test('上一個 Friday 已 published 但 canonical register 缺檔／損壞：零模型、不動 register，修好後同 window 可重試', async t => {
  const f = fixture(t, { ep: 'ep58', slot: 'fri', date: '2026-09-25' })
  const registryFile = path.join(f.root, 'episode-registry.json')
  const registry = JSON.parse(fs.readFileSync(registryFile, 'utf8'))
  registry.episodes.ep56 = { episode: 56, air_date: FRI, weekday: 'fri', slot_type: 'fri', status: 'published', previous_published_episode: 'ep54', exception: null }
  fs.writeFileSync(registryFile, `${JSON.stringify(registry, null, 2)}\n`)
  f.stage.raw()
  const sourcePath = path.join(f.root, 'ep56/event-forward-register.json')
  const cases = [
    ['missing', null, /source_register\.path 不存在：ep56\/event-forward-register\.json/u],
    ['bad-json', '{"schema_version":', /source register JSON 解析失敗/u],
    ['null-root', 'null\n', /source register 根節點必須是 object/u],
    ['wrong-air-date', `${JSON.stringify(forwardRegister('ep56', '2026-09-11'))}\n`, /previous Friday source air_date 必須是 2026-09-18/u],
    ['bad-roster', `${JSON.stringify({ ...forwardRegister('ep56', FRI), events: [{ event_id: 'Not Kebab' }] })}\n`, /event_id 都必須是非空 kebab-case/u],
  ]
  let minute = 30
  for (const [label, content, issue] of cases) {
    if (content === null) fs.rmSync(sourcePath, { force: true })
    else f.write('ep56/event-forward-register.json', content)
    const waiting = await runAuthorJob({ ...f.options, now: at(`2026-09-25T16:${minute++}:00+08:00`) })
    assert.equal(waiting.status, 'WAITING_SOURCE', label)
    assert.match(waiting.errors.join('\n'), issue, label)
    assert.equal(f.activity.models.length, 0, label)
    assert.equal(f.has('ep58/cowork/source-freeze.json'), false, label)
    assert.equal(fs.existsSync(marker(f)), false, label)
    assert.equal(content === null ? fs.existsSync(sourcePath) : fs.readFileSync(sourcePath, 'utf8'), content ?? false, label)
  }
  f.write('ep56/event-forward-register.json', forwardRegister('ep56', FRI))
  const retried = await runAuthorJob({ ...f.options, now: at(`2026-09-25T16:${minute}:00+08:00`) })
  assert.equal(retried.status, 'SELF_REVIEWED_DRAFT', retried.error)
  assert.equal(f.activity.models.length, 2)
})

test('上一個 Friday 尚未證明 published：零模型、不凍結、不留 marker，對帳後同 window 可重試', async t => {
  const f = fixture(t, { ep: 'ep58', slot: 'fri', date: '2026-09-25', priorFridayStatus: 'in_production' })
  f.stage.raw()
  const waiting = await runAuthorJob(f.options)
  assert.equal(waiting.status, 'WAITING_SOURCE')
  assert.match(waiting.errors.join('\n'), /上一個 Friday ep54（2026-09-11）status=in_production，尚未證明已上架/u)
  assert.equal(f.activity.models.length, 0)
  assert.equal(waiting.model_calls ?? 0, 0)
  assert.equal(f.has('ep58/cowork/source-freeze.json'), false)
  assert.equal(fs.existsSync(marker(f)), false)
  assert.equal(fs.existsSync(path.join(f.root, 'ep58/cowork/.session-lock/owner')), false)
  const registryFile = path.join(f.root, 'episode-registry.json')
  const registry = JSON.parse(fs.readFileSync(registryFile, 'utf8'))
  registry.episodes.ep54.status = 'published'
  fs.writeFileSync(registryFile, `${JSON.stringify(registry, null, 2)}\n`)
  const retried = await runAuthorJob({ ...f.options, now: at('2026-09-25T16:40:00+08:00') })
  assert.equal(retried.status, 'SELF_REVIEWED_DRAFT', retried.error)
  assert.equal(f.activity.models.length, 2)
})

test('週三不解上一個 Friday：Friday 未上架不擋週三研究', async t => {
  const f = fixture(t, { ep: 'ep57', slot: 'wed', date: WED_NEXT, priorFridayStatus: 'in_production' })
  f.stage.raw()
  const result = await runAuthorJob(f.options)
  assert.equal(result.status, 'SELF_REVIEWED_DRAFT', result.error)
  assert.ok(f.activity.modelBriefs.every(brief => !brief.includes('上一個 Friday 已由同一套規則解出')))
})

test('真 guard 競爭：BUSY 不耗 window、不寫 state；鎖放掉之後同 window 仍可跑', async t => {
  const f = fixture(t)
  f.stage.raw()
  const options = { ...f.options, acquire: acquireGuard, release: releaseGuard }
  // 週五 policy 擋的是 Cowork；真正會跟主筆搶鎖的是 Code 的 delivery lane。
  assert.throws(() => acquireGuard({ podcastDirArg: f.root, episodeArg: f.ep, actor: 'cowork' }), /AUTHOR_ROLE_BLOCKED/u)
  const other = acquireGuard({ podcastDirArg: f.root, episodeArg: f.ep, actor: 'code' })
  const busy = await runAuthorJob(options)
  assert.equal(busy.status, 'GUARD_BUSY')
  assert.match(busy.next_action, /不搶鎖/u)
  assert.equal(f.activity.models.length, 0)
  assert.equal(fs.existsSync(path.join(f.root, `data/author-jobs/${f.ep}/latest.json`)), false)
  releaseGuard({ podcastDirArg: f.root, episodeArg: f.ep, token: other.token })
  const releasedDir = path.join(f.root, f.ep, 'cowork/.session-lock-released')
  const archivedBefore = new Set(fs.readdirSync(releasedDir))
  const done = await runAuthorJob({ ...options, now: at(`${FRI}T16:50:00+08:00`) })
  assert.equal(done.status, 'SELF_REVIEWED_DRAFT', done.error)
  // 全程持鎖：每一次模型呼叫發生時 owner 檔都在。
  assert.deepEqual(f.activity.lockHeldDuringModel, [true, true])
  // 收工釋鎖：lock 不在，封存目錄在。
  assert.equal(fs.existsSync(path.join(f.root, f.ep, 'cowork/.session-lock')), false)
  // 主筆這一輪恰好多封存一把自己的 token，不是沿用別人那把。
  const added = fs.readdirSync(releasedDir).filter(name => !archivedBefore.has(name))
  assert.equal(added.length, 1)
  assert.equal(fs.existsSync(marker(f)), false)
})

test('同 window 不重叫：第二次 tick 是 WINDOW_ATTEMPT_USED，模型呼叫數不變', async t => {
  const f = fixture(t)
  f.stage.raw()
  f.activity.skipSelfReview = true
  const first = await runAuthorJob(f.options)
  assert.equal(first.status, 'SELF_REVIEW_INCOMPLETE')
  const calls = f.activity.models.length
  assert.ok(calls > 0)
  const again = await runAuthorJob({ ...f.options, now: at(`${FRI}T16:50:00+08:00`) })
  assert.equal(again.status, 'WINDOW_ATTEMPT_USED')
  assert.equal(f.activity.models.length, calls)
})

test('18:30 補跑同集：attempt 遞增、只跑寫稿輪、registry bytes 不變', async t => {
  const f = fixture(t)
  f.stage.raw()
  f.activity.skipSelfReview = true
  const registryBefore = fs.readFileSync(path.join(f.root, 'episode-registry.json'))
  await runAuthorJob(f.options)
  assert.deepEqual(f.activity.models.map(n => n.includes('research')), [true, false])
  f.activity.skipSelfReview = false
  const second = await runAuthorJob({ ...f.options, now: at(`${FRI}T18:30:00+08:00`) })
  assert.equal(second.status, 'SELF_REVIEWED_DRAFT', second.error)
  assert.equal(second.attempt, 2)
  assert.equal(second.window, '18:30')
  // 研究已在，第二輪只叫寫稿模型一次。
  assert.equal(f.activity.models.length, 3)
  assert.equal(f.activity.models.at(-1).includes('writing'), true)
  assert.match(f.activity.modelBriefs.at(-1), /"audio_transcribed_this_run":false|"podcast":\{"status":"read"/u)
  assert.equal(second.public_release_context.sha256,
    crypto.createHash('sha256').update(fs.readFileSync(path.join(f.root, second.public_release_context.path))).digest('hex'))
  assert.deepEqual(fs.readFileSync(path.join(f.root, 'episode-registry.json')), registryBefore)
})

test('研究已由別輪完成：直接寫稿仍自行讀公開內容；公開站失敗不阻稿', async t => {
  const f = fixture(t)
  f.stage.raw()
  f.stage.research()
  f.stage.writingBrief()
  let reads = 0
  const result = await runAuthorJob({ ...f.options,
    publicContext: () => { reads++; throw new Error('public site timeout') },
  })
  assert.equal(result.status, 'SELF_REVIEWED_DRAFT', result.error)
  assert.equal(reads, 1)
  assert.deepEqual(f.activity.models.map(name => name.includes('research')), [false])
  assert.match(f.activity.modelBriefs[0], /public site timeout/u)
  assert.equal(result.public_release_context.podcast, 'unavailable')
})

test('兩事件檔缺：研究模型只跑一次，writing prepare 擋下、不進寫稿輪、marker 留著', async t => {
  const f = fixture(t)
  f.stage.raw()
  f.activity.skipEvents = true
  const result = await runAuthorJob(f.options)
  assert.equal(result.status, 'PREPARE_FAILED')
  assert.equal(f.activity.models.length, 1)
  assert.equal(f.activity.handoffs, 1)
  assert.match(result.error ?? '', /PROMOTE_FRIDAY_EVENTS_BLOCKED/u)
  assert.equal(f.has(f.rel(FRIDAY_EVENT_FILES[0])), false)
  assert.equal(fs.existsSync(marker(f)), true)
  assert.equal(JSON.parse(fs.readFileSync(marker(f), 'utf8')).schema_version, AUTHOR_SCHEMA_VERSION)
})

test('child 非零離開：AUTHOR_CHILD_FAILED、marker 留著、guard 已釋放、不寫成功狀態', async t => {
  const f = fixture(t)
  f.stage.raw()
  f.activity.childCode = 1
  const result = await runAuthorJob({ ...f.options, acquire: acquireGuard, release: releaseGuard })
  assert.equal(result.status, 'AUTHOR_CHILD_FAILED')
  assert.equal(stateOf(f).status, 'AUTHOR_CHILD_FAILED')
  assert.equal(fs.existsSync(marker(f)), true)
  assert.equal(fs.existsSync(path.join(f.root, f.ep, 'cowork/.session-lock')), false)
})

test('process group 未消失：AUTHOR_GROUP_ALIVE 且不釋鎖', async t => {
  const f = fixture(t)
  f.stage.raw()
  f.activity.groupGone = false
  const result = await runAuthorJob({ ...f.options, acquire: acquireGuard, release: releaseGuard })
  assert.equal(result.status, 'AUTHOR_GROUP_ALIVE')
  assert.equal(fs.existsSync(path.join(f.root, f.ep, 'cowork/.session-lock/owner')), true)
  assert.equal(fs.existsSync(path.join(f.root, f.ep, 'cowork/.session-lock-released')), false)
})

test('AUTHORING 中斷且 group 已消失：AUTHOR_INTERRUPTED，不叫模型、不自動接管', async t => {
  const f = fixture(t)
  f.stage.raw()
  const stateFile = path.join(f.root, `data/author-jobs/${f.ep}/latest.json`)
  fs.mkdirSync(path.dirname(stateFile), { recursive: true })
  // pid 1 一定存在但不是我們的 group：用一個保證不存在的 pgid 表示已消失。
  const deadPgid = 2 ** 22 - 1
  fs.writeFileSync(stateFile, JSON.stringify({
    schema_version: AUTHOR_SCHEMA_VERSION, episode: f.ep, window: '16:30', status: 'AUTHORING', phase: 'research',
    attempt: 1, model_calls: 1, child: { pid: deadPgid, pgid: deadPgid, phase: 'research' },
  }))
  const result = await runAuthorJob({ ...f.options, now: at(`${FRI}T16:50:00+08:00`) })
  assert.equal(result.status, 'AUTHOR_INTERRUPTED')
  assert.equal(f.activity.models.length, 0)
  assert.match(result.next_action, /不自動接管/u)
  // 下一個 window 才重新開一輪。
  const next = await runAuthorJob({ ...f.options, now: at(`${FRI}T18:30:00+08:00`) })
  assert.equal(next.status, 'SELF_REVIEWED_DRAFT', next.error)
  assert.equal(f.activity.models.length, 2)
  assert.equal(next.model_usage_history[0].usage_status, 'missing_parent_died')
  assert.equal(next.model_usage_history.length, 3, '中斷模型加上新窗口兩次呼叫都應保留')
  const cost = productionCost(f.root, f.ep)
  assert.equal(cost.lanes.author.calls.length, 3)
  assert.equal(cost.missing_usage_calls >= 1, true)
})

test('writing prepare 失敗：PREPARE_FAILED、不進寫稿輪、marker 留著', async t => {
  const f = fixture(t)
  f.stage.raw()
  f.activity.handoffCode = 9
  const result = await runAuthorJob(f.options)
  assert.equal(result.status, 'PREPARE_FAILED')
  assert.equal(f.activity.models.length, 1)
  assert.equal(f.activity.handoffs, 1)
  assert.equal(fs.existsSync(marker(f)), true)
})

test('writing prepare 輸入修復後：同窗只補跑程式，不重叫研究模型，成功後接寫稿', async t => {
  const f = fixture(t)
  f.stage.raw()
  f.activity.handoffCode = 9
  const first = await runAuthorJob(f.options)
  assert.equal(first.status, 'PREPARE_FAILED')
  assert.equal(first.prepare_retries, 1)
  assert.equal(f.activity.models.length, 1)
  f.activity.handoffCode = 0
  repairPrepare(f)
  const recovered = await runAuthorJob({ ...f.options, now: at(`${FRI}T16:40:00+08:00`) })
  assert.equal(recovered.status, 'SELF_REVIEWED_DRAFT', recovered.error)
  assert.equal(recovered.prepare_retries, 2)
  assert.equal(f.activity.handoffs, 2)
  assert.equal(f.activity.models.length, 2, '研究模型只跑第一次，恢復後只叫寫稿模型')
  assert.equal(f.activity.models.at(-1).includes('writing'), true)
  assert.equal(fs.existsSync(marker(f)), false)
})

test('writing prepare 同 digest 跨窗不重撞，換 input 才可續接', async t => {
  const f = fixture(t)
  f.stage.raw(); f.activity.handoffCode = 9
  assert.equal((await runAuthorJob(f.options)).status, 'PREPARE_FAILED')
  for (const hour of ['16:40', '18:30', '18:40']) {
    const same = await runAuthorJob({ ...f.options, now: at(`${FRI}T${hour}:00+08:00`) })
    assert.equal(same.reason, 'PREPARE_DIGEST_UNCHANGED')
  }
  assert.equal(f.activity.handoffs, 1)
  assert.equal(f.activity.models.length, 1)
  f.activity.handoffCode = 0; repairPrepare(f)
  const recovered = await runAuthorJob({ ...f.options, now: at(`${FRI}T18:50:00+08:00`) })
  assert.equal(recovered.status, 'SELF_REVIEWED_DRAFT', recovered.error)
  assert.equal(f.activity.handoffs, 2)
  assert.equal(f.activity.models.filter(m => m.includes('research')).length, 1)
})

test('writing prepare 重試時拿鎖後研究狀態漂移：不重叫研究模型', async t => {
  const f = fixture(t)
  f.stage.raw()
  f.activity.handoffCode = 9
  assert.equal((await runAuthorJob(f.options)).status, 'PREPARE_FAILED')
  repairPrepare(f)
  let inspections = 0
  const inspect = () => {
    inspections++
    return inspections === 2 ? { state: 'RESEARCH_REPAIR_REQUIRED' } : f.inspect()
  }
  const second = await runAuthorJob({ ...f.options, inspect, now: at(`${FRI}T16:40:00+08:00`) })
  assert.equal(second.status, 'PREPARE_RECOVERY_BLOCKED')
  assert.equal(f.activity.models.length, 1)
  assert.equal(f.activity.handoffs, 1)
  assert.equal(fs.existsSync(marker(f)), true)
})

test('writing prepare 失敗留下無效 brief：綁定受阻時仍先補 prepare', async t => {
  const f = fixture(t)
  f.stage.raw()
  f.activity.handoffCode = 9
  assert.equal((await runAuthorJob(f.options)).status, 'PREPARE_FAILED')
  f.activity.handoffCode = 0
  repairPrepare(f)
  const inspect = () => f.activity.handoffs === 1
    ? { state: 'WRITING_BINDING_BLOCKED', errors: ['partial writing brief'] }
    : f.inspect()
  const second = await runAuthorJob({ ...f.options, inspect, now: at(`${FRI}T16:40:00+08:00`) })
  assert.equal(second.status, 'SELF_REVIEWED_DRAFT', second.error)
  assert.equal(f.activity.handoffs, 2)
  assert.equal(f.activity.models.length, 2)
  assert.equal(f.activity.models.at(-1).includes('writing'), true)
})

test('writing prepare 跨窗來源漂移且真對帳寫 state：下一 tick 不消費失敗 brief', async t => {
  const f = fixture(t)
  f.stage.raw()
  f.activity.handoffCode = 9
  assert.equal((await runAuthorJob(f.options)).status, 'PREPARE_FAILED')
  repairPrepare(f)
  let inspections = 0
  const inspect = () => ++inspections === 2
    ? { state: 'INPUT_BLOCKED', errors: ['producer rewriting'] }
    : f.inspect()
  const drifted = await runAuthorJob({ ...f.options, inspect, reconcile: undefined, now: at(`${FRI}T18:30:00+08:00`) })
  assert.equal(drifted.status, 'WAITING_SOURCE')
  assert.equal(stateOf(f).writing_prepare_pending, true, '對帳追加不得抹除未完成 prepare')
  const next = await runAuthorJob({ ...f.options, now: at(`${FRI}T18:40:00+08:00`) })
  assert.equal(next.status, 'PREPARE_FAILED')
  assert.equal(f.activity.handoffs, 2)
  assert.equal(f.activity.models.filter(m => m.includes('writing')).length, 0)
})

test('writing prepare 跨窗研究漂移且真對帳寫 state：下一 tick 不重叫研究模型', async t => {
  const f = fixture(t)
  f.stage.raw()
  f.activity.handoffCode = 9
  assert.equal((await runAuthorJob(f.options)).status, 'PREPARE_FAILED')
  repairPrepare(f)
  let inspections = 0
  const inspect = () => ++inspections >= 2 ? { state: 'RESEARCH_REPAIR_REQUIRED' } : f.inspect()
  const drifted = await runAuthorJob({ ...f.options, inspect, reconcile: undefined, now: at(`${FRI}T18:30:00+08:00`) })
  assert.equal(drifted.status, 'PREPARE_RECOVERY_BLOCKED')
  assert.equal(stateOf(f).writing_prepare_pending, true)
  const next = await runAuthorJob({ ...f.options, inspect: () => ({ state: 'RESEARCH_REPAIR_REQUIRED' }), reconcile: undefined, now: at(`${FRI}T18:40:00+08:00`) })
  assert.equal(next.status, 'PREPARE_RECOVERY_BLOCKED')
  assert.equal(f.activity.models.filter(m => m.includes('research')).length, 1)
})

test('writing prepare 補跑時 handoff 拋錯：後一窗仍先重跑 prepare', async t => {
  const f = fixture(t)
  f.stage.raw()
  f.activity.handoffCode = 9
  assert.equal((await runAuthorJob(f.options)).status, 'PREPARE_FAILED')
  repairPrepare(f)
  const throwing = async () => { f.activity.handoffs++; throw new Error('EMFILE: prepare.log') }
  assert.equal((await runAuthorJob({ ...f.options, handoff: throwing, now: at(`${FRI}T16:40:00+08:00`) })).status, 'AUTHOR_REPAIR_REQUIRED')
  assert.equal(stateOf(f).writing_prepare_pending, true)
  repairPrepare(f)
  const next = await runAuthorJob({ ...f.options, now: at(`${FRI}T18:30:00+08:00`) })
  assert.equal(next.status, 'PREPARE_FAILED')
  assert.equal(f.activity.models.filter(m => m.includes('writing')).length, 0)
})

test('writing prepare 中途被殺：舊 PREPARING 收據在後一窗仍須補 prepare', async t => {
  const f = fixture(t)
  f.stage.raw()
  const stateFile = path.join(f.root, `data/author-jobs/${f.ep}/latest.json`)
  let snapshot = null
  const interrupted = async ({ onSpawn }) => {
    f.activity.handoffs++
    f.stage.writingBrief()
    onSpawn({ pid: 2 ** 22 - 1, pgid: 2 ** 22 - 1 })
    snapshot = fs.readFileSync(stateFile)
    return { code: 137 }
  }
  await runAuthorJob({ ...f.options, handoff: interrupted })
  fs.writeFileSync(stateFile, snapshot)
  assert.equal(stateOf(f).status, 'PREPARING')
  assert.equal(fs.existsSync(marker(f)), true)
  f.activity.handoffCode = 9
  repairPrepare(f)
  const next = await runAuthorJob({ ...f.options, now: at(`${FRI}T18:30:00+08:00`) })
  assert.equal(next.status, 'PREPARE_FAILED')
  assert.equal(f.activity.handoffs, 2)
  assert.equal(f.activity.models.filter(m => m.includes('writing')).length, 0)
  assert.equal(next.model_usage_history.length, 1, '已跑的研究模型保留，純程式 prepare 不冒充模型')
  assert.equal(next.model_usage_history.some(call => call.phase === 'writing-prepare'), false)
})

test('writing prepare 內容持續改變仍有跨窗四次續接上限', async t => {
  const f = fixture(t)
  f.stage.raw(); f.activity.handoffCode = 9
  await runAuthorJob(f.options)
  for (let i = 0; i < PREPARE_RECOVERY_LIMIT; i++) {
    repairPrepare(f)
    assert.equal((await runAuthorJob({ ...f.options, now: at(`${FRI}T18:30:00+08:00`) })).status, 'PREPARE_FAILED')
  }
  repairPrepare(f)
  assert.equal((await runAuthorJob({ ...f.options, now: at(`${FRI}T18:40:00+08:00`) })).reason, 'PREPARE_RECOVERY_LIMIT')
  assert.equal(f.activity.handoffs, 1 + PREPARE_RECOVERY_LIMIT)
  assert.equal(f.activity.models.length, 1)
})

// Codex R19／R20：寫稿 prepare 沿用研究凍結的那一筆上週五實錄，不重挑資料夾。上一個週五資料夾的製作備註、
// 已有高層實錄時的低層 ASR、新冒出的同層候選都修不好失敗的 prepare，不能重進 handoff 或耗掉每集有限的續接額度；
// 研究綁定的那份實錄 bytes 被改才算輸入改變；真正的修復到來時仍要能續跑。
test('上一個週五資料夾的備註／低層 ASR／新候選都不算修復、不耗續接額度；綁定實錄改了才算；真正修復仍可續跑', async t => {
  const f = fixture(t, { ep: 'ep62' })
  f.stage.raw(); f.stage.research(); f.activity.handoffCode = 9
  f.write('ep54/EP54.txt', 'Frozen Friday transcript\n')
  f.write('ep54/production-notes.md', 'ASR punctuation QA v0\n')
  const briefPath = path.join(f.root, f.ep, 'cowork/brief.research.json')
  const brief = JSON.parse(fs.readFileSync(briefPath, 'utf8'))
  const bytes = fs.readFileSync(path.join(f.root, 'ep54/EP54.txt'))
  brief.input_dispositions = { ...brief.input_dispositions, parent_friday_transcript: {
    role: 'parent_friday_transcript', episode: 'ep54', path: 'ep54/EP54.txt', requirement: 'optional', state: 'present',
    producer_lane: 'none', consumable: true, sha256: crypto.createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length,
  } }
  f.write(`${f.ep}/cowork/brief.research.json`, brief)
  assert.equal((await runAuthorJob(f.options)).status, 'PREPARE_FAILED')
  const unrelated = [
    () => f.write('ep54/production-notes.md', 'ASR punctuation QA v1\n'),
    () => f.write('ep54/ep54-sidecar.txt', 'Lower priority ASR v1\n'),
    () => f.write('ep54/ep54-sidecar.txt', 'Lower priority ASR v2\n'),
    () => f.write('ep54/ep54.mlx-turbo.txt', 'Same-tier candidate that appeared later\n'),
  ]
  assert.equal(unrelated.length, PREPARE_RECOVERY_LIMIT)
  for (const [i, change] of unrelated.entries()) {
    change()
    const result = await runAuthorJob({ ...f.options, now: at(`${FRI}T18:30:00+08:00`) })
    assert.equal(result.reason, 'PREPARE_DIGEST_UNCHANGED', `第 ${i + 1} 次無關改動`)
  }
  assert.equal(f.activity.handoffs, 1, '無關改動沒有重進 handoff')
  assert.equal(stateOf(f).prepare_recovery_calls ?? 0, 0, '沒有耗掉續接額度')
  // 對照組：研究綁定的那份實錄 bytes 真的改了，指紋要變、要重進 handoff（證明指紋不是被凍住）。
  f.write('ep54/EP54.txt', 'Frozen Friday transcript (changed after freeze)\n')
  assert.equal((await runAuthorJob({ ...f.options, now: at(`${FRI}T18:31:00+08:00`) })).status, 'PREPARE_FAILED')
  assert.equal(f.activity.handoffs, 2)
  assert.equal(stateOf(f).prepare_recovery_calls, 1)
  f.activity.handoffCode = 0; repairPrepare(f)
  assert.equal((await runAuthorJob({ ...f.options, now: at(`${FRI}T18:40:00+08:00`) })).status, 'SELF_REVIEWED_DRAFT')
})

test('writing prepare 成功補跑後清掉待補旗標與舊錯誤', async t => {
  const f = fixture(t)
  f.stage.raw()
  f.activity.handoffCode = 9
  await runAuthorJob(f.options)
  f.activity.handoffCode = 0
  repairPrepare(f)
  const recovered = await runAuthorJob({ ...f.options, now: at(`${FRI}T16:40:00+08:00`) })
  assert.equal(recovered.status, 'SELF_REVIEWED_DRAFT')
  assert.equal(recovered.error, undefined)
  assert.equal(stateOf(f).writing_prepare_pending, undefined)
  repairPrepare(f)
  const next = await runAuthorJob({ ...f.options, now: at(`${FRI}T18:30:00+08:00`) })
  assert.equal(next.status, 'NOOP_SELF_REVIEWED_DRAFT')
  assert.equal(f.activity.handoffs, 2)
})

test('SELF_REVIEWED_DRAFT 無新退稿就 NOOP；退稿要綁本版 input_sha256 才在 18:30 續叫模型一次', async t => {
  const f = fixture(t)
  f.stage.raw(); f.stage.research(); f.stage.writingBrief(); f.stage.script(); f.stage.selfReview()
  const noop = await runAuthorJob(f.options)
  assert.equal(noop.status, 'NOOP_SELF_REVIEWED_DRAFT')
  assert.equal(f.activity.models.length, 0)

  const writeDelivery = inputSha => f.write(`data/delivery-jobs/${f.ep}/latest.json`, {
    schema_version: 'podcast-delivery/v1', episode: f.ep, input_sha256: inputSha,
    awaiting_revision: true, review_issues: ['第二段數據與來源不符'], attempts: 1, status: 'WRITING_REVIEW_REQUIRED',
  })
  // 舊版退稿（sha 不符當前 staged）不得觸發改寫。
  writeDelivery('0'.repeat(64))
  const stale = await runAuthorJob({ ...f.options, now: at(`${FRI}T18:30:00+08:00`) })
  assert.equal(stale.status, 'NOOP_SELF_REVIEWED_DRAFT')
  assert.equal(f.activity.models.length, 0)

  const current = () => { const i = deliveryInputs(f.root, f.ep); delete i[`${f.ep}/cowork/review.md`]; return digest(i) }
  const rejectedVersion = current()
  writeDelivery(rejectedVersion)
  const revised = await runAuthorJob({ ...f.options, now: at(`${FRI}T18:40:00+08:00`) })
  assert.equal(revised.status, 'SELF_REVIEWED_DRAFT', revised.error)
  assert.equal(f.activity.models.length, 1)
  assert.equal(f.activity.models[0].includes('writing'), true)
  // 已處理的退稿版本被記下來，而且稿真的換了版（新 input sha 不等於被退的那一版）。
  assert.equal(revised.handled_rejection_sha256, rejectedVersion)
  assert.notEqual(revised.output.delivery_input_sha256, rejectedVersion)
  // 同 window 不重叫；且同一筆退稿不會第二次觸發。
  const again = await runAuthorJob({ ...f.options, now: at(`${FRI}T18:50:00+08:00`) })
  assert.equal(again.status, 'WINDOW_ATTEMPT_USED')
  assert.equal(f.activity.models.length, 1)
})

test('同窗有限重試：18:30 寫稿後當版被具體退稿，同窗補一次修訂；新版再被退才交 Code', async t => {
  const f = fixture(t)
  f.stage.raw(); f.stage.research(); f.stage.writingBrief()
  const rejectCurrent = issue => {
    const inputs = deliveryInputs(f.root, f.ep); delete inputs[`${f.ep}/cowork/review.md`]
    f.write(`data/delivery-jobs/${f.ep}/latest.json`, { schema_version: 'podcast-delivery/v1', episode: f.ep, input_sha256: digest(inputs),
      awaiting_revision: true, review_issues: [issue], attempts: 1, status: 'WRITING_REVIEW_REQUIRED' })
    return digest(inputs)
  }
  const drafted = await runAuthorJob({ ...f.options, now: at(`${FRI}T18:31:00+08:00`) })
  assert.equal(drafted.status, 'SELF_REVIEWED_DRAFT', drafted.error)
  assert.equal(f.activity.models.length, 1)
  // 舊版退稿（sha 不是當版）不動用同窗額度。
  f.write(`data/delivery-jobs/${f.ep}/latest.json`, { schema_version: 'podcast-delivery/v1', episode: f.ep, input_sha256: '0'.repeat(64),
    awaiting_revision: true, review_issues: ['舊版問題'], attempts: 1, status: 'WRITING_REVIEW_REQUIRED' })
  assert.equal((await runAuthorJob({ ...f.options, now: at(`${FRI}T18:50:00+08:00`) })).status, 'WINDOW_ATTEMPT_USED')
  assert.equal(f.activity.models.length, 1)
  const rejected = rejectCurrent('第二段驗證句與研究包數字不符')
  const revised = await runAuthorJob({ ...f.options, now: at(`${FRI}T19:00:00+08:00`) })
  assert.equal(revised.status, 'SELF_REVIEWED_DRAFT', revised.error)
  assert.equal(f.activity.models.length, 2, '同窗補一次修訂，不等人工')
  assert.match(f.activity.modelBriefs.at(-1), /本輪是修訂輪[\s\S]*第二段驗證句與研究包數字不符/u)
  assert.equal(revised.handled_rejection_sha256, rejected)
  assert.equal(revised.window_revision_calls, 1)
  rejectCurrent('修訂版仍有未解問題')
  const exhausted = await runAuthorJob({ ...f.options, now: at(`${FRI}T19:10:00+08:00`) })
  assert.equal(exhausted.status, 'WINDOW_ATTEMPT_USED')
  assert.equal(f.activity.models.length, 2, '同窗只補一次，第二筆退稿交 Code')
})

test('錄前驗收類的 review.md 追加不是退稿訊號（pendingCodeRejection 只認 delivery state）', async t => {
  const f = fixture(t)
  f.stage.raw(); f.stage.research(); f.stage.writingBrief(); f.stage.script(); f.stage.selfReview()
  const inputs = deliveryInputs(f.root, f.ep); delete inputs[`${f.ep}/cowork/review.md`]
  const sha = digest(inputs)
  // delivery 因為錄前驗收失敗 append 了一段 note，但沒有 awaiting_revision。
  f.write(`data/delivery-jobs/${f.ep}/latest.json`, {
    schema_version: 'podcast-delivery/v1', episode: f.ep, input_sha256: sha,
    status: 'RECORDING_REPAIR_REQUIRED', attempts: 1, accepted: null,
  })
  fs.appendFileSync(path.join(f.root, f.ep, 'cowork/review.md'), '\n\n## Code delivery 2026-09-18T10:00:00Z\n\n> 錄前驗收未過\n')
  assert.equal(pendingCodeRejection({ root: f.root, episode: f.ep, state: null }), null)
  const result = await runAuthorJob({ ...f.options, now: at(`${FRI}T18:30:00+08:00`) })
  assert.equal(result.status, 'NOOP_SELF_REVIEWED_DRAFT')
  assert.equal(f.activity.models.length, 0)
})

test('退稿訊號四個條件各自 fail closed：少任何一條都不叫模型', async t => {
  const f = fixture(t)
  f.stage.raw(); f.stage.research(); f.stage.writingBrief(); f.stage.script(); f.stage.selfReview()
  const inputs = deliveryInputs(f.root, f.ep); delete inputs[`${f.ep}/cowork/review.md`]
  const sha = digest(inputs)
  const complete = {
    schema_version: 'podcast-delivery/v1', episode: f.ep, input_sha256: sha,
    awaiting_revision: true, review_issues: ['第二段數據與來源不符'], status: 'WRITING_REVIEW_REQUIRED', attempts: 1,
  }
  // 完整訊號先確定它真的會觸發，否則下面每個缺項都會因為別的理由通過。
  f.write(`data/delivery-jobs/${f.ep}/latest.json`, complete)
  assert.notEqual(pendingCodeRejection({ root: f.root, episode: f.ep, state: null }), null,
    'baseline: 完整退稿訊號必須被認出來，否則本測試零鑑別力')
  const drops = {
    '缺 awaiting_revision（只有 review_issues）': { ...complete, awaiting_revision: undefined },
    'awaiting_revision 是字串不是 true': { ...complete, awaiting_revision: 'true' },
    '已被 Code 採用（accepted 有值）': { ...complete, accepted: { subject: 'x' } },
    '不是本集': { ...complete, episode: 'ep99' },
    'schema_version 不符': { ...complete, schema_version: 'podcast-delivery/v2' },
    'review_issues 空陣列': { ...complete, review_issues: [] },
  }
  for (const [label, record] of Object.entries(drops)) {
    f.write(`data/delivery-jobs/${f.ep}/latest.json`, record)
    assert.equal(pendingCodeRejection({ root: f.root, episode: f.ep, state: null }), null, label)
    const result = await runAuthorJob({ ...f.options, now: at(`${FRI}T18:30:00+08:00`) })
    assert.equal(result.status, 'NOOP_SELF_REVIEWED_DRAFT', label)
    assert.equal(f.activity.models.length, 0, label)
    fs.rmSync(path.join(f.root, `data/author-jobs/${f.ep}/latest.json`), { force: true })
  }
})

test('非本 job 寫的 marker：停下交 Code，不自動清除、不叫模型', async t => {
  const f = fixture(t)
  f.stage.raw()
  f.write(`${f.ep}/${DEFAULT_TRANSACTION_MARKER}`, { schema_version: 'someone-else/v1' })
  const result = await runAuthorJob(f.options)
  assert.equal(result.status, 'AUTHOR_TRANSACTION_PRESENT')
  assert.equal(f.activity.models.length, 0)
  assert.equal(fs.existsSync(marker(f)), true)
})

test('--check 唯讀：不取鎖、不寫檔，印出當日時段與 state 現況', async t => {
  const f = fixture(t)
  f.stage.raw()
  const result = await runAuthorJob({ ...f.options, check: true, acquire: () => assert.fail('check 不得取鎖') })
  assert.equal(result.read_only, true)
  assert.equal(result.due, true)
  assert.equal(result.window, '16:30')
  assert.equal(result.state_status, 'NOT_STARTED')
  assert.equal(result.cards_protected, false)
  assert.equal(fs.existsSync(path.join(f.root, 'data/author-jobs')), false)
  assert.equal(fs.existsSync(path.join(f.root, f.ep, 'cowork/.session-lock')), false)
})

test('staged 祖先目錄是 symlink：逐層拒絕，零寫入', async t => {
  const f = fixture(t)
  f.stage.raw()
  const outside = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'author-escape-')))
  t.after(() => fs.rmSync(outside, { recursive: true, force: true }))
  fs.rmSync(path.join(f.root, 'data'), { recursive: true, force: true })
  fs.mkdirSync(path.join(f.root, 'data'))
  fs.symlinkSync(outside, path.join(f.root, 'data/author-jobs'))
  await assert.rejects(() => runAuthorJob(f.options), /AUTHOR_SYMLINK/u)
  assert.equal(fs.readdirSync(outside).length, 0)
  assert.equal(f.activity.models.length, 0)
})

// ── EP59+ 受眾 brief：既有主筆呼叫順手交 staged，author job 在自己的 guard＋marker 內升格 ──────────
// 這組用隔離 fixture 的假 inspect／handoff；真 inspectCoworkHandoff＋真 writing prepare＋真 research
// checker 那條在 promote-audience-brief.test.mjs 的「真 consumer」兩支。這裡的 research checker 換成
// 恆綠，是因為 fixture brief 不是 builder 產物；要驗的是 author job 的呼叫時機、來源紀錄與不阻稿。
const EP59_DATES = { wed: '2026-09-30', fri: '2026-10-02' }
const sha = value => crypto.createHash('sha256').update(value).digest('hex')
const promotionSteps = result => result.steps.filter(step => step.label === 'audience-brief-promotion').map(step => [step.trigger, step.status])

function audienceFixture(t, { slot = 'fri' } = {}) {
  const date = EP59_DATES[slot]
  const f = fixture(t, { ep: 'ep59', slot, date })
  for (const [relative, text] of Object.entries(CANONICAL_METHOD_DOCS)) f.write(relative, text)
  // 讓 freeze 真的把三份 canonical 收進當集方法快照；validator 之後讀快照而不是 root。
  const bind = () => f.write('ep59/cowork/brief.research.json', {
    episode: 'ep59', phase: 'research', optional_inputs: [],
    required_inputs: [['audience_and_tone', 'audience-and-tone.md'], ['voice_profile', 'voice-profile-奎叔.md'], ['card_format_system', 'card-format-system.md']]
      .map(([role, relative]) => ({ role, path: relative, sha256: sha(CANONICAL_METHOD_DOCS[relative]), bytes: Buffer.byteLength(CANONICAL_METHOD_DOCS[relative]), producer_lane: 'none' })),
  })
  const audience = { research: 'valid', writing: null, prompts: [], checkerCalls: 0 }
  const inner = f.options.runner
  const runner = async (file, args, options) => {
    const prompt = fs.readFileSync(args.at(-1), 'utf8')
    audience.prompts.push(prompt)
    const result = await inner(file, args, options)
    const mode = audience[prompt.includes('本輪只交研究階段') ? 'research' : 'writing']
    const target = path.join(f.root, 'ep59/cowork/staged/audience-brief.json')
    if (mode === 'template') fs.copyFileSync(path.join(import.meta.dirname, 'audience-brief.template.json'), target)
    // 模型不理 prompt 硬寫一份：用來證明擋下它的是程式條件，不是 prompt 措辭。
    if (mode === 'ignore-prompt') fs.writeFileSync(target, '{"written":"despite prompt"}\n')
    if (mode === 'valid') {
      const values = audienceValuesFromPrompt(prompt, { root: f.root, episode: 'ep59' })
      assert.ok(values, 'prompt 必須帶程式算值，假主筆才寫得出合格 brief')
      fs.writeFileSync(target, briefBytes(audienceBriefFromValues(values, { episode: 'ep59' })))
    }
    return result
  }
  const options = {
    ...f.options, runner, now: at(`${date}T16:30:00+08:00`),
    promoteAudienceBrief: opts => promoteAudienceBrief({ ...opts, briefChecker: () => { audience.checkerCalls++; return { ok: true, errors: [] } } }),
  }
  return { ...f, date, bind, audience, options, staged: 'ep59/cowork/staged/audience-brief.json', canonical: 'ep59/audience-brief.json' }
}

test('EP59 週五：研究同一輪交 brief，writing prepare 時在 guard＋marker 內原位元組升格；仍只兩次模型', async t => {
  const f = audienceFixture(t)
  f.stage.raw(); f.bind()
  const result = await runAuthorJob(f.options)
  assert.equal(result.status, 'SELF_REVIEWED_DRAFT', result.error)
  assert.equal(f.activity.models.length, 2)
  assert.deepEqual(promotionSteps(result), [['writing-prepare', 'PROMOTED'], ['writing-model', 'ALREADY_PROMOTED']])
  const research = f.audience.prompts[0]
  assert.match(research, /另交受眾 brief ep59\/cowork\/staged\/audience-brief\.json/u)
  assert.match(research, /carousel_scopes 恰好宣告 「下週族群風向」、「每週台股大小事」、「上週大小事開獎」 各一筆/u)
  assert.match(research, /不預寫卡片的具體族群或個股名單；口播的錄前產業優先序不在此限/u)
  assert.match(research, /只寫上面列出的 3 個 staged 路徑與 ep59\/cowork\/staged\/audience-brief\.json/u)
  assert.match(research, /「下週族群風向」的卡片名單由播出日晚間掃描定案：研究時 carousel 欄位只寫系列層級四欄/u)
  assert.doesNotMatch(research, /「本週族群榜」用 override/u)
  assert.match(f.audience.prompts[1], /ep59\/audience-brief\.json 已存在；本輪不得改/u)
  const staged = fs.readFileSync(path.join(f.root, f.staged))
  assert.ok(fs.readFileSync(path.join(f.root, f.canonical)).equals(staged))
  const receipt = JSON.parse(fs.readFileSync(path.join(f.root, 'ep59', AUDIENCE_BRIEF_PROMOTION_RECEIPT), 'utf8'))
  assert.deepEqual([receipt.producer.phase, receipt.producer.attempt, receipt.producer.window, receipt.producer.model_call], ['research', 1, '16:30', 1])
  assert.equal(receipt.producer.log, 'data/author-jobs/ep59/attempt-1-1630-research.log')
  assert.equal(result.output.staged['audience-brief.json'], sha(staged))
  assert.equal(result.output.audience_brief.canonical, sha(staged))
  assert.equal(result.output.audience_brief.promotion_receipt, sha(fs.readFileSync(path.join(f.root, 'ep59', AUDIENCE_BRIEF_PROMOTION_RECEIPT))))
  assert.equal(fs.existsSync(marker(f)), false, '交易正常收尾')
  assert.equal(f.has('ep59/editorial-thesis.md'), false)
  // EP58+ 規則延伸到新增的 brief 指示：prompt 只給 role＋SHA，不印 root 方法檔名。
  const rootMethodNames = [...METHOD_CANONICAL_INPUTS, ...VOICE_CALIBRATION_INPUTS].map(([, file]) => file)
    .concat(['episode-workflow.md', 'editorial-method.md', 'voice-profile-奎叔.md', 'audience-and-tone.md', 'owner-rulings.jsonl'])
    .map(file => file.replace(/\.(md|jsonl)$/u, ''))
  for (const [index, prompt] of f.audience.prompts.entries()) {
    for (const name of rootMethodNames) assert.equal(prompt.includes(name), false, `EP59 prompt #${index} 用 root 檔名指路：${name}`)
  }
  assert.match(research, /canonical_refs 依序 3 筆 \{rel, sha256\}：audience_and_tone sha256=[0-9a-f]{64}、voice_profile sha256=[0-9a-f]{64}、card_format_system sha256=[0-9a-f]{64}，rel 填 ep59\/cowork\/method-snapshots\/manifest\.json 同 role 的 source_path/u)
})

test('EP59 缺 brief 不阻稿：升格兩次都 MISSING、仍 SELF_REVIEWED_DRAFT、模型次數不變，寫稿 prompt 允許同一次補交', async t => {
  const f = audienceFixture(t, { slot: 'wed' })
  f.audience.research = null
  f.stage.raw(); f.bind()
  const result = await runAuthorJob(f.options)
  assert.equal(result.status, 'SELF_REVIEWED_DRAFT', result.error)
  assert.equal(f.activity.models.length, 2)
  assert.deepEqual(promotionSteps(result), [['writing-prepare', 'MISSING'], ['writing-model', 'MISSING']])
  assert.match(f.audience.prompts[1], /受眾 brief 尚未升格（上次升格結果 MISSING/u)
  assert.match(f.audience.prompts[1], /「本週族群榜」用 override/u)
  assert.equal(f.has(f.canonical), false)
  assert.equal(result.output.staged['audience-brief.json'], null)
  assert.equal(result.output.audience_brief.last_result, 'MISSING')
})

test('EP59 研究交 template 殘值：INVALID 不擋稿；寫稿那一次既有呼叫補交後升格，producer 記 writing', async t => {
  const f = audienceFixture(t, { slot: 'wed' })
  f.audience.research = 'template'
  f.audience.writing = 'valid'
  f.stage.raw(); f.bind()
  const result = await runAuthorJob(f.options)
  assert.equal(result.status, 'SELF_REVIEWED_DRAFT', result.error)
  assert.equal(f.activity.models.length, 2, '補交不另開模型')
  assert.deepEqual(promotionSteps(result), [['writing-prepare', 'INVALID'], ['writing-model', 'PROMOTED']])
  assert.match(f.audience.prompts[1], /上次升格結果 INVALID；.*placeholder/u)
  const receipt = JSON.parse(fs.readFileSync(path.join(f.root, 'ep59', AUDIENCE_BRIEF_PROMOTION_RECEIPT), 'utf8'))
  assert.deepEqual([receipt.producer.phase, receipt.producer.model_call, receipt.trigger], ['writing', 2, 'writing-model'])
  assert.deepEqual(result.audience_brief.producers.map(entry => entry.phase), ['research', 'writing'])
})

test('EP59 跨 window：16:30 研究交 brief 但 prepare 失敗，18:30 補跑 prepare 仍認得 16:30 那次呼叫', async t => {
  const f = audienceFixture(t)
  f.stage.raw(); f.bind()
  f.activity.handoffCode = 1
  assert.equal((await runAuthorJob(f.options)).status, 'PREPARE_FAILED')
  assert.equal((await runAuthorJob({ ...f.options, now: at(`${f.date}T16:40:00+08:00`) })).reason, 'PREPARE_DIGEST_UNCHANGED')
  f.activity.handoffCode = 0
  repairPrepare(f)
  const late = await runAuthorJob({ ...f.options, now: at(`${f.date}T18:30:00+08:00`) })
  assert.equal(late.status, 'SELF_REVIEWED_DRAFT', late.error)
  assert.equal(late.attempt, 2)
  assert.deepEqual(promotionSteps(late), [['writing-prepare', 'PROMOTED'], ['writing-model', 'ALREADY_PROMOTED']])
  const receipt = JSON.parse(fs.readFileSync(path.join(f.root, 'ep59', AUDIENCE_BRIEF_PROMOTION_RECEIPT), 'utf8'))
  assert.deepEqual([receipt.producer.window, receipt.producer.attempt, receipt.producer.phase], ['16:30', 1, 'research'])
  assert.equal(f.activity.models.length, 2)
})

test('EP59 staged brief 在研究呼叫之後被別人改：來源不明，不升格也不阻稿', async t => {
  const f = audienceFixture(t)
  f.stage.raw(); f.bind()
  const inner = f.options.handoff
  const options = { ...f.options, handoff: async args => {
    const target = path.join(f.root, f.staged)
    const brief = JSON.parse(fs.readFileSync(target, 'utf8'))
    fs.writeFileSync(target, briefBytes({ ...brief, one_sentence_answer: '研究呼叫之外改過的一句話。' }))
    return inner(args)
  } }
  const result = await runAuthorJob(options)
  assert.equal(result.status, 'SELF_REVIEWED_DRAFT', result.error)
  assert.deepEqual(promotionSteps(result), [['writing-prepare', 'REFUSED'], ['writing-model', 'REFUSED']])
  assert.match(result.audience_brief.last_result.reason, /不是任何一次 author 模型呼叫的產出/u)
  assert.equal(f.has(f.canonical), false)
})

test('EP59 canonical 已存在：不覆寫、寫稿 prompt 標已存在，不阻稿', async t => {
  const f = audienceFixture(t)
  f.stage.raw(); f.bind()
  const existing = '{"kept":true}\n'
  f.write(f.canonical, existing)
  const result = await runAuthorJob(f.options)
  assert.equal(result.status, 'SELF_REVIEWED_DRAFT', result.error)
  assert.deepEqual(promotionSteps(result), [['writing-prepare', 'CANONICAL_KEPT'], ['writing-model', 'CANONICAL_KEPT']])
  assert.equal(fs.readFileSync(path.join(f.root, f.canonical), 'utf8'), existing)
  assert.equal(f.has(`ep59/${AUDIENCE_BRIEF_PROMOTION_RECEIPT}`), false)
  assert.match(f.audience.prompts[1], /ep59\/audience-brief\.json 已存在；本輪不得改/u)
})

test('EP59 錄前互審已開始的修訂輪：寫稿 prompt 不邀補交，就算模型寫了也不升格、不動 delivery state', async t => {
  const f = audienceFixture(t)
  f.audience.research = null
  f.audience.writing = 'ignore-prompt'
  f.stage.raw(); f.bind(); f.stage.research(); f.stage.writingBrief(); f.stage.script(); f.stage.selfReview()
  const current = () => { const i = deliveryInputs(f.root, f.ep); delete i[`${f.ep}/cowork/review.md`]; return digest(i) }
  f.write(`data/delivery-jobs/${f.ep}/latest.json`, {
    schema_version: 'podcast-delivery/v1', episode: f.ep, input_sha256: current(),
    awaiting_revision: true, review_issues: ['第二段數據與來源不符'], attempts: 1, status: 'WRITING_REVIEW_REQUIRED',
  })
  const deliveryBefore = fs.readFileSync(path.join(f.root, `data/delivery-jobs/${f.ep}/latest.json`))
  const result = await runAuthorJob(f.options)
  assert.equal(result.status, 'SELF_REVIEWED_DRAFT', result.error)
  assert.equal(f.activity.models.length, 1)
  assert.match(f.audience.prompts[0], /錄前互審已開始：本輪不得新增或修改 ep59\/cowork\/staged\/audience-brief\.json/u)
  assert.deepEqual(promotionSteps(result), [['writing-model', 'REFUSED']])
  assert.match(result.audience_brief.last_result.reason, /錄前互審已開始/u)
  assert.equal(f.has(f.canonical), false)
  assert.ok(fs.readFileSync(path.join(f.root, `data/delivery-jobs/${f.ep}/latest.json`)).equals(deliveryBefore))
})

test('EP58 不追溯：prompt 不提受眾 brief、不呼叫升格、output 不多欄位', async t => {
  const f = fixture(t, { ep: 'ep58', slot: 'fri', date: '2026-09-25' })
  f.stage.raw()
  let promoterCalls = 0
  const result = await runAuthorJob({ ...f.options, promoteAudienceBrief: () => { promoterCalls++; return { status: 'PROMOTED' } } })
  assert.equal(result.status, 'SELF_REVIEWED_DRAFT', result.error)
  assert.equal(promoterCalls, 0)
  assert.equal(f.activity.modelBriefs.some(prompt => prompt.includes('audience-brief')), false)
  assert.equal(result.steps.some(step => step.label.startsWith('audience-brief')), false)
  assert.equal(Object.hasOwn(result.output.staged, 'audience-brief.json'), false)
  assert.equal(Object.hasOwn(result, 'audience_brief'), false)
})


test('tools 修復：兩次額度用完的 legacy 收據先建基準，再改 checker 即同入口續接', async t => {
  const f = fixture(t)
  f.stage.raw(); f.activity.handoffCode = 9
  await runAuthorJob(f.options)
  const stateFile = path.join(f.root, `data/author-jobs/${f.ep}/latest.json`)
  const legacy = stateOf(f)
  legacy.prepare_retries = 2
  delete legacy.prepare_digests; delete legacy.prepare_digest
  f.write(`data/author-jobs/${f.ep}/latest.json`, legacy)
  assert.equal((await runAuthorJob(f.options)).reason, 'PREPARE_BASELINE_REQUIRED')
  assert.equal(f.activity.handoffs, 1, 'legacy 不猜測失敗 digest')
  f.write('tools/check-friday-events.mjs', '// repaired checker\n')
  f.activity.handoffCode = 0
  const resumed = await runAuthorJob(f.options)
  assert.equal(resumed.status, 'SELF_REVIEWED_DRAFT', resumed.error)
  assert.equal(resumed.prepare_retries, 3)
  assert.equal(f.activity.models.filter(m => m.includes('research')).length, 1)
  assert.equal(JSON.parse(fs.readFileSync(stateFile)).writing_prepare_pending, undefined)
})

test('回到已嘗試 digest 不重撞；log／review／tests 改動不算修復', async t => {
  const f = fixture(t)
  f.stage.raw(); f.activity.handoffCode = 9
  await runAuthorJob(f.options)
  const research = fs.readFileSync(path.join(f.root, f.rel('research-pack.md')))
  repairPrepare(f)
  assert.equal((await runAuthorJob(f.options)).status, 'PREPARE_FAILED')
  fs.writeFileSync(path.join(f.root, f.rel('research-pack.md')), research)
  f.write(`${f.ep}/cowork/review.md`, 'new reconcile appendix\n')
  f.write('tools/check-friday-events.test.mjs', '// changed test\n')
  f.write(`data/author-jobs/${f.ep}/another.log`, 'changed telemetry')
  assert.equal((await runAuthorJob(f.options)).reason, 'PREPARE_DIGEST_UNCHANGED')
  assert.equal(f.activity.handoffs, 2)
})

test('prepare 自己產生部分 canonical 後失敗不算外部修復', async t => {
  const f = fixture(t)
  f.stage.raw()
  const handoff = async () => {
    f.activity.handoffs++
    f.write(`${f.ep}/event-forward-register.json`, { partial: true })
    return { code: 1 }
  }
  assert.equal((await runAuthorJob({ ...f.options, handoff })).status, 'PREPARE_FAILED')
  assert.equal((await runAuthorJob({ ...f.options, handoff })).reason, 'PREPARE_DIGEST_UNCHANGED')
  assert.equal(f.activity.handoffs, 1)
})

test('prepare digest 追蹤 declared missing input 與 frozen snapshot；拒絕 symlink', t => {
  const f = fixture(t)
  f.stage.raw()
  f.write(`${f.ep}/cowork/brief.research.json`, { required_inputs: [{ role: 'raw', path: 'data/raw/missing.json' }] })
  const before = authorPrepareDigest({ podcastDir: f.root, episode: f.ep })
  assert.equal(before.inputs['data/raw/missing.json'], null)
  f.write('data/raw/missing.json', { fixed: true })
  const after = authorPrepareDigest({ podcastDir: f.root, episode: f.ep })
  assert.notEqual(before.input_sha256, after.input_sha256)
  fs.unlinkSync(path.join(f.root, 'data/raw/missing.json'))
  fs.symlinkSync('/dev/null', path.join(f.root, 'data/raw/missing.json'))
  assert.throws(() => authorPrepareDigest({ podcastDir: f.root, episode: f.ep }), /SYMLINK/u)
})

test('digest 綁 source freeze／可消費 optional／禁止寫入路徑，方法 root 更新不冒充凍結輸入修復', t => {
  const f = fixture(t)
  f.stage.raw()
  f.write(`${f.ep}/cowork/brief.research.json`, {
    required_inputs: [{ role: 'editorial_method', path: 'editorial-method.md' }],
    input_dispositions: { optional: { consumable: true, path: 'optional.md' } },
    guardrails: { forbidden_path_baseline: [{ path: `${f.ep}/draft.md`, state: 'absent' }] },
  })
  f.write(`${f.ep}/cowork/method-snapshots/manifest.json`, { inputs: [{ role: 'editorial_method', source_path: 'editorial-method.md', snapshot_path: `${f.ep}/cowork/method-snapshots/method.bin` }] })
  f.write(`${f.ep}/cowork/method-snapshots/method.bin`, 'frozen method')
  f.write('editorial-method.md', 'live method')
  const snapshot = () => authorPrepareDigest({ podcastDir: f.root, episode: f.ep })
  const before = snapshot()
  f.write('editorial-method.md', 'later method')
  assert.equal(snapshot().input_sha256, before.input_sha256)
  assert.equal(before.inputs['optional.md'], null)
  f.write('optional.md', 'new optional input')
  assert.notEqual(snapshot().input_sha256, before.input_sha256)
  const optional = snapshot()
  f.write(`${f.ep}/cowork/source-freeze.json`, { repaired: true })
  assert.notEqual(snapshot().input_sha256, optional.input_sha256)
  const frozen = snapshot()
  f.write(`${f.ep}/draft.md`, 'unexpected external write')
  assert.notEqual(snapshot().input_sha256, frozen.input_sha256)
})
