import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'

import { runResearchMainlineJob, inspectResearchMainlineJob, commitIssuance,
  parseDecisionSignatures } from './lib/research-mainline-job.mjs'
import { checkResearchMainlineStrategyState } from './check-research-mainline-strategy.mjs'
import { main, launcherModelRunner } from './run-research-mainline-job.mjs'
import { inspectResearchMainlinePreflight } from './lib/research-mainline-preflight.mjs'
import { reconcileResearchMainlineDeadline } from './lib/research-mainline-deadline.mjs'
import { prepareResearchMainlineCalendar } from './prepare-research-mainline-calendar.mjs'

// Fixtures copy real bytes (real files, not symlinks: Node would realpath back
// into the production tree) and run the real validators and checker.
const REAL = path.resolve(import.meta.dirname, '..')
const EVAL = 'data/strategy-evaluation'
const INDEX = `${EVAL}/research-mainline-shadow-index.json`
const HOLIDAYS_2026 = 'ep58/下週族群風向/twse-holiday-schedule.json'
const sha = raw => createHash('sha256').update(raw).digest('hex')

test('選股 writer 不載入圖卡 producer；圖卡改壞不得讓研究主線在 import 階段死掉', () => {
  const source = fs.readFileSync(path.join(import.meta.dirname, 'run-research-mainline-job.mjs'), 'utf8')
  assert.match(source, /from '\.\/lib\/run-child\.mjs'/u)
  assert.doesNotMatch(source, /from '\.\/run-podcast-card-job\.mjs'/u)
})

function tree(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mainline-job-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  return {
    root,
    copy(rel, to = rel) {
      fs.mkdirSync(path.dirname(path.join(root, to)), { recursive: true })
      fs.copyFileSync(path.join(REAL, rel), path.join(root, to))
    },
    write(rel, value) {
      fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true })
      fs.writeFileSync(path.join(root, rel), typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value, null, 2))
    },
    read: rel => fs.readFileSync(path.join(root, rel)),
    exists: rel => fs.existsSync(path.join(root, rel)),
  }
}

function snapshot(root) {
  const out = {}
  const walk = dir => {
    for (const name of fs.readdirSync(dir)) {
      const full = path.join(dir, name)
      if (fs.statSync(full).isDirectory()) walk(full)
      else out[path.relative(root, full)] = sha(fs.readFileSync(full))
    }
  }
  walk(root)
  return out
}

function countingRunner(impl = () => ({ code: 0 })) {
  const calls = []
  const runner = async args => { calls.push(args.stage); return impl(args) }
  return { calls, runner }
}

// seq 5 on 2026-10-02(Fri): real v1/v2/v3 lineage and seq 1–4 entries,
// with an explicit no-review fixture. The canonical index may later acquire
// the genuine four-week receipt; these tests must still exercise its absence.
function week5(t, { calendar = 'real' } = {}) {
  const f = tree(t)
  for (const name of ['research-mainline-shadow-policy-v1.json', 'research-mainline-shadow-policy-v2.json',
    'research-mainline-shadow-policy-v3.json',
    'research-mainline-shadow-v2-amendment-authority-2026-09-25.json',
    'research-mainline-shadow-v3-amendment-authority-2026-09-26.json',
    'research-mainline-shadow-index.json']) {
    f.copy(`${EVAL}/${name}`)
  }
  const index = JSON.parse(f.read(INDEX))
  // 截到 seq 5 做決定前（2026-10-02 選股日之前）的狀態：正式 index 之後會結算出 seq 5 以後的 entry，
  // 測試要的是「這一週還沒有自己的結果」，不能隨正式資料長大而變紅（Codex R8 G 類）。
  index.entries = index.entries.filter(entry => entry.cohort_kind !== 'WEEKLY' || entry.sequence <= 4)
  assert.deepEqual(index.entries.filter(entry => entry.cohort_kind === 'WEEKLY').map(entry => entry.sequence), [1, 2, 3, 4])
  index.reviews = []
  f.write(INDEX, index)
  f.write('episode-registry.json', { active_episode: 'ep60', episodes: { ep60: { slot_type: 'fri', air_date: '2026-10-02' } } })
  const calendarRel = 'ep60/research-mainline-trading-calendar-2026-10-02.json'
  if (calendar === 'real') f.copy(HOLIDAYS_2026, calendarRel)
  if (calendar === 'no-national-day') {
    const rows = JSON.parse(fs.readFileSync(path.join(REAL, HOLIDAYS_2026)))
    const kept = rows.filter(row => row.Date !== '1151009')
    assert.equal(kept.length, rows.length - 1)
    f.write(calendarRel, JSON.stringify(kept))
  }
  return f
}

const FRI_1002_1700 = () => new Date('2026-10-02T17:00:00+08:00')

test('10/02 選股遇 10/09(Fri) 休市：v3 用 10/08 收盤，不能因休市取消選股；未交四週 review 仍擋', async t => {
  const f = week5(t)
  const before = snapshot(f.root)
  const { calls, runner } = countingRunner()
  const result = await runResearchMainlineJob({ podcastDir: f.root, episode: 'ep60', now: FRI_1002_1700,
    modelRunner: runner, workspaceRoot: f.root })
  assert.equal(result.status, 'FOUR_WEEK_REVIEW_REQUIRED')
  assert.deepEqual(result.window, { entry_date: '2026-10-05', exit_date: '2026-10-08', skipped_closed_dates: ['2026-10-09'] })
  assert.deepEqual(result.blockers.map(item => item.code), ['FOUR_WEEK_REVIEW_REQUIRED'])
  assert.deepEqual(calls, [])
  assert.deepEqual(snapshot(f.root), before)
  // 週一唯讀檢查就看得到，不必等週五 16:30。
  const monday = inspectResearchMainlineJob({ podcastDir: f.root, episode: 'ep60', now: new Date('2026-09-28T09:00:00+08:00') })
  assert.equal(monday.status, 'FOUR_WEEK_REVIEW_REQUIRED')
})

test('缺當週日曆 bytes：不推定交易日、不叫模型', async t => {
  const f = week5(t, { calendar: 'none' })
  const { calls, runner } = countingRunner()
  const result = await runResearchMainlineJob({ podcastDir: f.root, episode: 'ep60', now: FRI_1002_1700,
    modelRunner: runner, workspaceRoot: f.root })
  assert.equal(result.status, 'CALENDAR_EVIDENCE_REQUIRED')
  assert.deepEqual(calls, [])
  assert.equal(f.exists('data/mainline-jobs'), false)
})

test('官方日曆 producer 週四盤後可為 exact 週五預抓原始 bytes；只讀驗證、不覆寫壞檔', async t => {
  const raw = fs.readFileSync(path.join(REAL, HOLIDAYS_2026))
  const calendarRel = 'ep60/research-mainline-trading-calendar-2026-10-02.json'
  const f = week5(t, { calendar: 'none' })
  let calls = 0
  const request = async () => { calls++; return new Response(raw, { status: 200, headers: { 'content-type': 'application/json;charset=UTF-8' } }) }
  const opts = { podcastDir: f.root, episode: 'ep60', now: FRI_1002_1700(), request }
  assert.equal((await prepareResearchMainlineCalendar({ ...opts, write: false })).status, 'MISSING')
  assert.equal(calls, 0)
  assert.equal((await prepareResearchMainlineCalendar({ ...opts, now: new Date('2026-09-28T17:00:00+08:00'), write: true })).status, 'NOT_DUE')
  assert.equal(calls, 0)
  assert.equal((await prepareResearchMainlineCalendar({ ...opts, now: new Date('2026-10-01T18:59:00+08:00'), write: true })).status, 'NOT_DUE')
  assert.equal(calls, 0)
  const written = await prepareResearchMainlineCalendar({ ...opts, now: new Date('2026-10-01T19:00:00+08:00'), write: true })
  assert.equal(written.status, 'WRITTEN')
  assert.equal(written.selection_date, '2026-10-02')
  assert.equal(written.sha256, sha(raw))
  assert.deepEqual(f.read(calendarRel), raw)
  assert.equal(calls, 1)
  const { calls: modelCalls, runner } = countingRunner()
  const thursdayWriter = await main(['--scheduled'], { podcastDir: f.root,
    now: new Date('2026-10-01T19:01:00+08:00'), modelRunner: runner, workspaceRoot: f.root })
  assert.equal(thursdayWriter.result.status, 'NOT_DUE', '備好原料仍不能週四提前發行')
  assert.deepEqual(modelCalls, [])
  assert.equal((await prepareResearchMainlineCalendar({ ...opts, write: true })).status, 'READY')
  assert.equal(calls, 1, '同一集既有官方 bytes 只驗證，不再次抓取或覆寫')
  f.write(calendarRel, '{broken')
  assert.equal((await prepareResearchMainlineCalendar({ ...opts, write: true })).status, 'SOURCE_INVALID')
  assert.equal(calls, 1, '既有檔案壞掉也不能用新抓的 bytes 靜默修復')
  const failed = week5(t, { calendar: 'none' })
  const unavailable = await prepareResearchMainlineCalendar({ podcastDir: failed.root, episode: 'ep60', now: FRI_1002_1700(), write: true,
    request: async () => new Response('redirect', { status: 307, headers: { 'content-type': 'application/json' } }) })
  assert.equal(unavailable.status, 'SOURCE_UNAVAILABLE')
  assert.equal(failed.exists(calendarRel), false)

  const changed = week5(t, { calendar: 'none' })
  const changedResult = await prepareResearchMainlineCalendar({ podcastDir: changed.root, episode: 'ep60', now: FRI_1002_1700(), write: true,
    request: async () => {
      changed.write('episode-registry.json', { active_episode: 'ep61', episodes: {
        ep60: { slot_type: 'fri', air_date: '2026-10-02' },
        ep61: { slot_type: 'fri', air_date: '2026-10-09' },
      } })
      return new Response(raw, { status: 200, headers: { 'content-type': 'application/json' } })
    } })
  assert.equal(changedResult.status, 'SOURCE_RACE_BLOCKED', '下載期間 active episode 換掉，不寫舊集')
  assert.equal(changed.exists(calendarRel), false)
})

test('日曆可算但前四週 review 缺件：唯一 blocker 是 review，零呼叫', async t => {
  const f = week5(t, { calendar: 'no-national-day' })
  const { calls, runner } = countingRunner()
  const result = await runResearchMainlineJob({ podcastDir: f.root, episode: 'ep60', now: FRI_1002_1700,
    modelRunner: runner, workspaceRoot: f.root })
  assert.deepEqual(result.blockers.map(item => item.code), ['FOUR_WEEK_REVIEW_REQUIRED'])
  assert.equal(result.status, 'FOUR_WEEK_REVIEW_REQUIRED')
  assert.deepEqual(calls, [])
})

// seq 1 on 2026-09-04(Fri) under v1, rebuilt from EP52's real CASH decision.
const EP52 = 'ep52'
const D52 = '2026-09-04'
const FRI_0904_1700 = () => new Date('2026-09-04T17:00:00+08:00')
function week1(t) {
  const f = tree(t)
  const policyRel = `${EVAL}/research-mainline-shadow-policy-v1.json`
  f.copy(policyRel)
  const policyRaw = f.read(policyRel)
  f.write(INDEX, { contract_version: 'research-mainline-shadow-index-v1', strategy_id: 'research-mainline-shadow-v1',
    active_policy_ref: { path: policyRel, version: JSON.parse(policyRaw).policy_version, sha256: sha(policyRaw) },
    entries: [], reviews: [] })
  f.write('episode-registry.json', { active_episode: EP52, episodes: { [EP52]: { slot_type: 'fri', air_date: D52 } } })
  const real = JSON.parse(fs.readFileSync(path.join(REAL, EP52, 'research-mainline-shadow-issuance.json')))
  const refs = real.source_refs.filter(ref => ['MAINLINE', 'UNIVERSE'].includes(ref.role))
  for (const ref of refs) f.copy(ref.path)
  const proposal = { contract_version: 'research-mainline-decision-proposal-v0', strategy_id: real.strategy_id,
    episode: EP52, selection_date: D52, evidence_as_of: real.evidence_as_of, calls: real.calls,
    source_refs: refs.map(ref => ({ role: ref.role, path: ref.path, sha256: sha(f.read(ref.path)) })) }
  f.write(`${EP52}/research-mainline-decision-${D52}.json`, proposal)
  const proposalSha = sha(f.read(`${EP52}/research-mainline-decision-${D52}.json`))
  return { f, proposal, proposalSha }
}

// Stand-in models: write the real EP52 memo/mutual bytes plus a sign line.
function ep52Models(f, { codexSha = null, failCodexMutualOnce = false } = {}) {
  let failed = false
  return countingRunner(({ stage }) => {
    const realText = name => fs.readFileSync(path.join(REAL, EP52, `research-mainline-${name}-${D52}.md`))
    const mutual = `${EP52}/research-mainline-mutual-review-${D52}.md`
    const proposalSha = stage.endsWith('_mutual') ? sha(f.read(`${EP52}/research-mainline-decision-${D52}.json`)) : null
    if (stage === 'codex_memo') f.write(`${EP52}/research-mainline-codex-${D52}.md`, realText('codex'))
    if (stage === 'claude_memo') f.write(`${EP52}/research-mainline-claude-${D52}.md`, realText('claude'))
    if (stage === 'claude_mutual') {
      f.write(mutual, Buffer.concat([realText('mutual-review'), Buffer.from(`\nMAINLINE_DECISION_SHA256[claude]: ${proposalSha}\n`)]))
    }
    if (stage === 'codex_mutual') {
      if (failCodexMutualOnce && !failed) { failed = true; return { code: 1 } }
      fs.appendFileSync(path.join(f.root, mutual), `\n## Codex\n同意。\nMAINLINE_DECISION_SHA256[codex]: ${codexSha ?? proposalSha}\n`)
    }
    return { code: 0 }
  })
}

test('memo 逾時、再遇容量錯誤，第三次成功仍可發行（memo 三次）', async t => {
  const { f } = week1(t)
  const models = ep52Models(f)
  const failures = [124, 1]
  const runner = async args => {
    if (args.stage === 'codex_memo' && failures.length) return { code: failures.shift() }
    return models.runner(args)
  }
  const run = () => runResearchMainlineJob({ podcastDir: f.root, episode: EP52, now: FRI_0904_1700,
    modelRunner: runner, workspaceRoot: f.root })
  assert.equal((await run()).status, 'MODEL_STAGE_FAILED')
  assert.equal((await run()).status, 'MODEL_STAGE_FAILED')
  const third = await run()
  assert.equal(third.status, 'ISSUED', third.next_action)
  const state = JSON.parse(f.read(`data/mainline-jobs/${EP52}/state.json`))
  assert.deepEqual(state.stages.codex_memo.attempts.map(attempt => attempt.code), [124, 1, 0])
})

test('memo 三次都失敗才耗盡；互審只有兩次；state 與截止後的漏發原因都記到 stage', async t => {
  const { f } = week1(t)
  const models = ep52Models(f)
  let failMutual = false
  const runner = async args => {
    if (args.stage === 'codex_memo') return { code: 124 }
    if (failMutual && args.stage === 'claude_mutual') return { code: 1 }
    return models.runner(args)
  }
  const run = () => runResearchMainlineJob({ podcastDir: f.root, episode: EP52, now: FRI_0904_1700,
    modelRunner: runner, workspaceRoot: f.root })
  for (let i = 0; i < 3; i += 1) assert.equal((await run()).status, 'MODEL_STAGE_FAILED')
  const exhausted = await run()
  assert.equal(exhausted.status, 'MODEL_ATTEMPTS_EXHAUSTED')
  const stateRel = `data/mainline-jobs/${EP52}/state.json`
  let state = JSON.parse(f.read(stateRel))
  assert.equal(state.stages.codex_memo.attempts.length, 3)
  assert.equal(state.last_stage, 'codex_memo')

  // 截止後（週六）漏發原因要帶真 writer 寫下的停點，不是測試手填的。
  const reasons = []
  await reconcileResearchMainlineDeadline({ podcastDir: f.root, now: new Date('2026-09-05T00:05:00+08:00'),
    inspect: args => inspectResearchMainlinePreflight({ ...args, verify: () => ({}),
      inspectCalendar: () => ({ status: 'READY', blockers: [] }) }),
    record: ({ reason }) => { reasons.push(reason); return { settlement_ref: null } } })
  assert.ok(reasons.length >= 1, '截止後應進入漏發登記')
  assert.match(reasons[0], /writer 停在 MODEL_ATTEMPTS_EXHAUSTED\/codex_memo/u)

  // 互審 stage 維持兩次上限。
  const second = week1(t)
  const models2 = ep52Models(second.f)
  const runner2 = async args => args.stage === 'claude_mutual' ? { code: 1 } : models2.runner(args)
  const run2 = () => runResearchMainlineJob({ podcastDir: second.f.root, episode: EP52, now: FRI_0904_1700,
    modelRunner: runner2, workspaceRoot: second.f.root })
  assert.equal((await run2()).status, 'MODEL_STAGE_FAILED')
  assert.equal((await run2()).status, 'MODEL_STAGE_FAILED')
  assert.equal((await run2()).status, 'MODEL_ATTEMPTS_EXHAUSTED')
  state = JSON.parse(second.f.read(stateRel))
  assert.equal(state.stages.claude_mutual.attempts.length, 2)
  assert.equal(state.last_stage, 'claude_mutual')
})

test('提案 producer 失敗、r2 互審跨過 23:00：state 都記下停在哪一步', async t => {
  const { f } = week1(t)
  fs.unlinkSync(path.join(f.root, `${EP52}/research-mainline-decision-${D52}.json`))
  fs.unlinkSync(path.join(f.root, `${EP52}/research-mainline-candidate-universe-${D52}.json`))
  const models = ep52Models(f)
  const runProposal = () => runResearchMainlineJob({ podcastDir: f.root, episode: EP52, now: FRI_0904_1700,
    workspaceRoot: f.root, modelRunner: async args => args.stage === 'claude_proposal' ? { code: 1 } : models.runner(args) })
  assert.equal((await runProposal()).status, 'MODEL_STAGE_FAILED')
  assert.equal((await runProposal()).status, 'MODEL_STAGE_FAILED')
  // 第三次是耗盡：runStage 的這個回傳本身不帶 stage，要靠呼叫端標上。
  assert.equal((await runProposal()).status, 'MODEL_ATTEMPTS_EXHAUSTED')
  assert.equal(JSON.parse(f.read(`data/mainline-jobs/${EP52}/state.json`)).last_stage, 'claude_proposal')

  const late = week1(t)
  const revision = revisionModels(late.f)
  let instant = FRI_0904_1700()
  const result = await runResearchMainlineJob({ podcastDir: late.f.root, episode: EP52, now: () => instant,
    workspaceRoot: late.f.root, modelRunner: async args => {
      const output = await revision.runner(args)
      if (args.stage === 'claude_proposal_r2') instant = new Date('2026-09-04T23:05:00+08:00')
      return output
    } })
  assert.equal(result.status, 'DECISION_DISPUTED')
  assert.equal(JSON.parse(late.f.read(`data/mainline-jobs/${EP52}/state.json`)).last_stage, 'claude_mutual_r2')
})

test('state 檔不見時，漏發原因不能推定 writer 沒啟動', async t => {
  const { f } = week1(t)
  const models = ep52Models(f)
  const runner = async args => args.stage.endsWith('_memo') ? { code: 124 } : models.runner(args)
  assert.equal((await runResearchMainlineJob({ podcastDir: f.root, episode: EP52, now: FRI_0904_1700,
    modelRunner: runner, workspaceRoot: f.root })).status, 'MODEL_STAGE_FAILED')
  // writer 真的跑過；只把 state 檔移走，模擬證據檔缺失。
  const stateFile = path.join(f.root, `data/mainline-jobs/${EP52}/state.json`)
  fs.renameSync(stateFile, `${stateFile}.archived`)
  const reasons = []
  await reconcileResearchMainlineDeadline({ podcastDir: f.root, now: new Date('2026-09-05T00:05:00+08:00'),
    inspect: args => inspectResearchMainlinePreflight({ ...args, verify: () => ({}),
      inspectCalendar: () => ({ status: 'READY', blockers: [] }) }),
    record: ({ reason }) => { reasons.push(reason); return { settlement_ref: null } } })
  assert.ok(reasons.length >= 1)
  assert.match(reasons[0], /沒有研究主線 writer state；是否曾啟動與實際停點無法由此確認/u)
  assert.doesNotMatch(reasons[0], /未啟動/u)
})

test('八個 stage 的 brief 都寫明選股日 23:00 截點，盤後資料可用', async t => {
  const briefs = {}
  const capture = runner => async args => {
    briefs[args.stage] = fs.readFileSync(args.briefPath, 'utf8')
    return runner(args)
  }
  // v1：memo、提案 producer、兩方互審。
  const { f, proposal } = week1(t)
  const proposalRel = `${EP52}/research-mainline-decision-${D52}.json`
  const universeRel = `${EP52}/research-mainline-candidate-universe-${D52}.json`
  const universe = f.read(universeRel)
  fs.unlinkSync(path.join(f.root, proposalRel))
  fs.unlinkSync(path.join(f.root, universeRel))
  const models = ep52Models(f)
  const v1 = await runResearchMainlineJob({ podcastDir: f.root, episode: EP52, now: FRI_0904_1700,
    workspaceRoot: f.root, modelRunner: capture(async args => {
      if (args.stage !== 'claude_proposal') return models.runner(args)
      f.write(universeRel, universe)
      f.write(proposalRel, proposal)
      return { code: 0 }
    }) })
  assert.equal(v1.status, 'ISSUED', v1.next_action)
  // r2：拒簽後的修訂提案與兩方 r2 互審。
  const second = week1(t)
  const revision = revisionModels(second.f)
  const r2 = await runResearchMainlineJob({ podcastDir: second.f.root, episode: EP52, now: FRI_0904_1700,
    workspaceRoot: second.f.root, modelRunner: capture(revision.runner) })
  assert.equal(r2.status, 'ISSUED', r2.next_action)
  assert.deepEqual(Object.keys(briefs).sort(), ['claude_memo', 'claude_mutual', 'claude_mutual_r2',
    'claude_proposal', 'claude_proposal_r2', 'codex_memo', 'codex_mutual', 'codex_mutual_r2'])
  for (const [stage, brief] of Object.entries(briefs)) {
    assert.match(brief, new RegExp(`資料截點是 ${D52} 23:00（台北）`, 'u'), stage)
    assert.match(brief, /包含 \S+ 當天收盤價、盤後法人買賣超與盤後看板/u, stage)
    assert.match(brief, /23:00 之後才公開的資料與下週行情一律不得引用/u, stage)
    assert.match(brief, /23:00 是可引用資料的最晚上限，不是提案的凍結時刻：雙簽只認提案 source_refs 釘住的版本/u, stage)
    assert.match(brief, /提案產生後才公開或改版的資料，只能用來質疑、拒簽或揭露缺口，不能當成已簽提案的肯定依據，r2 也不得把它補成來源/u, stage)
    assert.doesNotMatch(brief, /收盤前可得/u, stage)
  }
})

test('launcher 逾時：memo 40 分鐘、其他 stage 20 分鐘，到期回 124 並收掉程序群', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mainline-timeout-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.mkdirSync(path.join(root, 'scripts'))
  // 假 launcher：不叫模型、不讀憑證，只睡一秒。
  for (const party of ['codex', 'claude']) {
    fs.writeFileSync(path.join(root, `scripts/launch-${party}.sh`), '#!/bin/bash\nexec /bin/sleep 1\n')
  }
  const briefPath = path.join(root, 'brief.md')
  fs.writeFileSync(briefPath, 'timeout witness only\n')
  const nativeTimer = globalThis.setTimeout
  const requested = []
  // 記下 runner 要求的 watchdog 時間，只把這個 timer 加速到 80ms，不真的等 40 分鐘。
  globalThis.setTimeout = (callback, delay, ...args) => {
    if (delay >= 10 * 60_000) requested.push(delay)
    return nativeTimer(callback, delay >= 10 * 60_000 ? 80 : delay, ...args)
  }
  try {
    for (const [stage, party, expected] of [['codex_memo', 'codex', 40], ['claude_memo', 'claude', 40],
      ['claude_mutual', 'claude', 20], ['codex_mutual_r2', 'codex', 20]]) {
      let pgid = null
      const result = await launcherModelRunner({ workspaceRoot: root })({ stage, party, briefPath,
        logPath: path.join(root, `${stage}.log`), onSpawn: spawned => { pgid = spawned.pgid } })
      assert.equal(requested.at(-1), expected * 60_000, stage)
      assert.equal(result.code, 124, stage)
      assert.equal(result.group_gone, true, stage)
      assert.equal(result.pgid, pgid, stage)
    }
  } finally { globalThis.setTimeout = nativeTimer }
})

test('index 宣稱已發行也須驗真檔與 commit journal，不把中斷寫入報成完成', async t => {
  const { f } = week1(t)
  const index = JSON.parse(f.read(INDEX))
  index.entries.push({ episode: EP52, cohort_kind: 'WEEKLY', sequence: 1, selection_date: D52,
    issuance_ref: { path: `${EP52}/research-mainline-shadow-issuance.json`, sha256: 'a'.repeat(64) },
    settlement_ref: null })
  f.write(INDEX, index)
  const missing = inspectResearchMainlineJob({ podcastDir: f.root, episode: EP52, now: FRI_0904_1700() })
  assert.equal(missing.status, 'RECOVERY_REQUIRED')
  assert.match(missing.next_action, /完整 checker 未過/u)

  // Even when the final files happen to be valid, a crash before COMMITTED
  // leaves an open journal that requires explicit reconciliation.
  index.entries.pop()
  f.write(INDEX, index)
  const models = ep52Models(f)
  const issued = await runResearchMainlineJob({ podcastDir: f.root, episode: EP52,
    now: FRI_0904_1700, modelRunner: models.runner, workspaceRoot: f.root })
  assert.equal(issued.status, 'ISSUED')
  const journalRel = `data/mainline-jobs/${EP52}/commit-journal.json`
  const journal = JSON.parse(f.read(journalRel))
  f.write(journalRel, { ...journal, phase: 'WRITTEN' })
  const interrupted = inspectResearchMainlineJob({ podcastDir: f.root, episode: EP52, now: FRI_0904_1700() })
  assert.equal(interrupted.status, 'RECOVERY_REQUIRED')
  assert.match(interrupted.next_action, /phase=WRITTEN/u)
})

test('雙方簽同一 SHA：寫出 issuance＋index，真 checker 通過，讀回 exact bytes；重跑不重買', async t => {
  const { f, proposal } = week1(t)
  const indexBefore = f.read(INDEX)
  const models = ep52Models(f)
  const result = await runResearchMainlineJob({ podcastDir: f.root, episode: EP52, now: FRI_0904_1700,
    modelRunner: models.runner, workspaceRoot: f.root })
  assert.equal(result.status, 'ISSUED', result.next_action)
  assert.deepEqual(models.calls.sort(), ['claude_memo', 'claude_mutual', 'codex_memo', 'codex_mutual'])
  const issuanceRaw = f.read(`${EP52}/research-mainline-shadow-issuance.json`)
  const index = JSON.parse(f.read(INDEX))
  assert.equal(sha(issuanceRaw), result.issuance_ref.sha256)
  assert.deepEqual(index.entries.at(-1), { episode: EP52, cohort_kind: 'WEEKLY', sequence: 1, selection_date: D52,
    issuance_ref: result.issuance_ref, settlement_ref: null })
  assert.equal(sha(f.read(INDEX)), result.index_sha256)
  assert.notEqual(sha(f.read(INDEX)), sha(indexBefore))
  const issuance = JSON.parse(issuanceRaw)
  assert.deepEqual(issuance.calls, proposal.calls)
  assert.equal(issuance.calls[0].kind, 'CASH')
  assert.match(issuance.issued_at, /^2026-09-04T17:00:00\+08:00$/u)
  assert.doesNotThrow(() => checkResearchMainlineStrategyState(f.root, EP52))
  assert.equal(JSON.parse(f.read(`data/mainline-jobs/${EP52}/commit-journal.json`)).phase, 'COMMITTED')
  assert.equal(f.exists(`data/mainline-jobs/${EP52}/.lock`), false)
  assert.equal(f.exists(`${EVAL}/.process-settlement-lock`), false)

  const after = snapshot(f.root)
  const again = ep52Models(f)
  const rerun = await runResearchMainlineJob({ podcastDir: f.root, episode: EP52, now: FRI_0904_1700,
    modelRunner: again.runner, workspaceRoot: f.root })
  assert.equal(rerun.status, 'ALREADY_ISSUED')
  assert.deepEqual(again.calls, [])
  assert.deepEqual(snapshot(f.root), after)
})

test('排程入口從 registry 核對當日 exact 週五集，交同一 writer；active 漂移時零模型', async t => {
  const { f } = week1(t)
  const models = ep52Models(f)
  const scheduled = await main(['--scheduled'], { podcastDir: f.root, workspaceRoot: f.root,
    now: FRI_0904_1700(), modelRunner: models.runner })
  assert.equal(scheduled.result.status, 'ISSUED', scheduled.result.next_action)
  assert.equal(scheduled.code, 0)

  const other = week1(t)
  const registry = JSON.parse(other.f.read('episode-registry.json'))
  registry.active_episode = 'ep53'
  other.f.write('episode-registry.json', registry)
  const blockedModels = ep52Models(other.f)
  const blocked = await main(['--scheduled'], { podcastDir: other.f.root, workspaceRoot: other.f.root,
    now: FRI_0904_1700(), modelRunner: blockedModels.runner })
  assert.equal(blocked.result.status, 'REGISTRY_BLOCKED')
  assert.deepEqual(blockedModels.calls, [])

  const weekend = await main(['--scheduled'], { podcastDir: other.f.root, workspaceRoot: other.f.root,
    now: new Date('2026-09-05T10:00:00+08:00'), modelRunner: blockedModels.runner })
  assert.equal(weekend.result.status, 'NOT_DUE')
  assert.equal(weekend.code, 0)
  assert.deepEqual(blockedModels.calls, [])

  const nextWeek = week5(t)
  const unresolved = await main(['--scheduled'], { podcastDir: nextWeek.root, workspaceRoot: nextWeek.root,
    now: FRI_1002_1700(), modelRunner: blockedModels.runner })
  assert.equal(unresolved.result.status, 'FOUR_WEEK_REVIEW_REQUIRED')
  assert.deepEqual(unresolved.result.blockers.map(item => item.code), ['FOUR_WEEK_REVIEW_REQUIRED'])
  assert.deepEqual(blockedModels.calls, [])
})

test('中途失敗後重跑：已完成的 memo／互審沿用，只補失敗的 stage', async t => {
  const { f } = week1(t)
  const models = ep52Models(f, { failCodexMutualOnce: true })
  const first = await runResearchMainlineJob({ podcastDir: f.root, episode: EP52, now: FRI_0904_1700,
    modelRunner: models.runner, workspaceRoot: f.root })
  assert.equal(first.status, 'MODEL_STAGE_FAILED')
  assert.equal(f.exists(`${EP52}/research-mainline-shadow-issuance.json`), false)
  models.calls.length = 0
  const second = await runResearchMainlineJob({ podcastDir: f.root, episode: EP52, now: FRI_0904_1700,
    modelRunner: models.runner, workspaceRoot: f.root })
  assert.equal(second.status, 'ISSUED', second.next_action)
  assert.deepEqual(models.calls, ['codex_mutual'])
})

test('前集 RSS 上架對帳改 registry，不得讓本集研究 stage 假性漂移並永久停住', async t => {
  const { f } = week1(t)
  const registry = JSON.parse(f.read('episode-registry.json'))
  registry.episodes.ep51 = { slot_type: 'wed', air_date: '2026-09-02', status: 'in_production' }
  f.write('episode-registry.json', registry)
  const models = ep52Models(f)
  const result = await runResearchMainlineJob({ podcastDir: f.root, episode: EP52, now: FRI_0904_1700,
    workspaceRoot: f.root, modelRunner: async args => {
      const run = await models.runner(args)
      if (args.stage === 'codex_memo') {
        const current = JSON.parse(f.read('episode-registry.json'))
        current.episodes.ep51.status = 'published'
        f.write('episode-registry.json', current)
      }
      return run
    } })
  assert.equal(result.status, 'ISSUED', result.next_action)
  assert.doesNotThrow(() => checkResearchMainlineStrategyState(f.root, EP52))
})

test('本集 registry 身分或日期在模型執行中改動，仍必須擋住發行', async t => {
  for (const change of ['active_episode', 'air_date']) {
    const { f } = week1(t)
    const models = ep52Models(f)
    const result = await runResearchMainlineJob({ podcastDir: f.root, episode: EP52, now: FRI_0904_1700,
      workspaceRoot: f.root, modelRunner: async args => {
        const run = await models.runner(args)
        if (args.stage === 'codex_memo') {
          const registry = JSON.parse(f.read('episode-registry.json'))
          if (change === 'active_episode') registry.active_episode = 'ep53'
          else registry.episodes.ep52.air_date = '2026-09-11'
          f.write('episode-registry.json', registry)
        }
        return run
      } })
    assert.equal(result.status, 'PROTECTED_SOURCE_CHANGED', change)
    assert.deepEqual(result.changed, ['episode-registry.json'])
    assert.equal(f.exists(`${EP52}/research-mainline-shadow-issuance.json`), false)
  }
})

test('雙方簽的 SHA 不一致：不寫 issuance／index，重跑也不再花錢', async t => {
  const { f } = week1(t)
  const indexBefore = f.read(INDEX)
  const models = ep52Models(f, { codexSha: 'f'.repeat(64) })
  const result = await runResearchMainlineJob({ podcastDir: f.root, episode: EP52, now: FRI_0904_1700,
    modelRunner: models.runner, workspaceRoot: f.root })
  assert.equal(result.status, 'DECISION_SHA_MISMATCH')
  assert.equal(f.exists(`${EP52}/research-mainline-shadow-issuance.json`), false)
  assert.ok(f.read(INDEX).equals(indexBefore))
  models.calls.length = 0
  const rerun = await runResearchMainlineJob({ podcastDir: f.root, episode: EP52, now: FRI_0904_1700,
    modelRunner: models.runner, workspaceRoot: f.root })
  assert.equal(rerun.status, 'DECISION_SHA_MISMATCH')
  assert.deepEqual(models.calls, [])
})

test('缺提案：模型前停在 DECISION_INPUT_REQUIRED，零呼叫、不寫 CASH', async t => {
  const { f } = week1(t)
  fs.unlinkSync(path.join(f.root, `${EP52}/research-mainline-decision-${D52}.json`))
  const models = ep52Models(f)
  const result = await runResearchMainlineJob({ podcastDir: f.root, episode: EP52, now: FRI_0904_1700,
    modelRunner: models.runner, workspaceRoot: f.root })
  assert.equal(result.status, 'DECISION_INPUT_REQUIRED')
  assert.deepEqual(models.calls, [])
  assert.equal(f.exists(`${EP52}/research-mainline-shadow-issuance.json`), false)
})

test('兩份 memo 先獨立完成，缺提案與候選池時由同一 producer stage 產雙檔再雙簽', async t => {
  const { f, proposal } = week1(t)
  const proposalRel = `${EP52}/research-mainline-decision-${D52}.json`
  const universeRel = `${EP52}/research-mainline-candidate-universe-${D52}.json`
  const universe = f.read(universeRel)
  fs.unlinkSync(path.join(f.root, proposalRel))
  fs.unlinkSync(path.join(f.root, universeRel))
  const models = ep52Models(f)
  const runner = async args => {
    if (args.stage === 'claude_proposal') {
      assert.equal(f.exists(`${EP52}/research-mainline-codex-${D52}.md`), true)
      assert.equal(f.exists(`${EP52}/research-mainline-claude-${D52}.md`), true)
      f.write(universeRel, universe)
      f.write(proposalRel, proposal)
      const checked = await main(['--check-inputs', '--episode', EP52], { podcastDir: f.root,
        workspaceRoot: f.root, now: FRI_0904_1700() })
      assert.equal(checked.result.status, 'DECISION_INPUT_READY', checked.result.next_action)
      assert.equal(checked.code, 0)
      models.calls.push(args.stage)
      return { code: 0 }
    }
    return models.runner(args)
  }
  const result = await runResearchMainlineJob({ podcastDir: f.root, episode: EP52, now: FRI_0904_1700,
    modelRunner: runner, workspaceRoot: f.root })
  assert.equal(result.status, 'ISSUED', result.next_action)
  assert.deepEqual(models.calls.sort(), ['claude_memo', 'claude_mutual', 'claude_proposal', 'codex_memo', 'codex_mutual'])
  assert.equal(JSON.parse(f.read(`${EP52}/research-mainline-shadow-issuance.json`)).calls[0].kind, 'CASH')
  assert.doesNotThrow(() => checkResearchMainlineStrategyState(f.root, EP52))

  const changed = week1(t)
  const existing = changed.f.read(universeRel)
  fs.unlinkSync(path.join(changed.f.root, proposalRel))
  fs.unlinkSync(path.join(changed.f.root, universeRel))
  const changedModels = ep52Models(changed.f)
  const tampering = await runResearchMainlineJob({ podcastDir: changed.f.root, episode: EP52, now: FRI_0904_1700,
    workspaceRoot: changed.f.root, modelRunner: async args => {
      if (args.stage !== 'claude_proposal') return changedModels.runner(args)
      changed.f.write(universeRel, existing)
      changed.f.write(proposalRel, proposal)
      fs.appendFileSync(path.join(changed.f.root, `${EP52}/research-mainline-codex-${D52}.md`), '\nchanged')
      return { code: 0 }
    } })
  assert.equal(tampering.status, 'PROTECTED_SOURCE_CHANGED')
  assert.deepEqual(tampering.changed, [`${EP52}/research-mainline-codex-${D52}.md`])
  assert.equal(changed.f.exists(`${EP52}/research-mainline-shadow-issuance.json`), false)
})

test('寫入後 checker 拒絕：只還原自己寫的 bytes，journal 留 ROLLED_BACK 證據', async t => {
  const { f } = week1(t)
  const indexBefore = f.read(INDEX)
  const models = ep52Models(f)
  const result = await runResearchMainlineJob({ podcastDir: f.root, episode: EP52, now: FRI_0904_1700,
    modelRunner: models.runner, workspaceRoot: f.root, checker: () => { throw new Error('fixture checker refusal') } })
  assert.equal(result.status, 'CHECKER_REJECTED_ROLLED_BACK')
  assert.ok(f.read(INDEX).equals(indexBefore))
  assert.equal(f.exists(`${EP52}/research-mainline-shadow-issuance.json`), false)
  const journal = JSON.parse(f.read(`data/mainline-jobs/${EP52}/commit-journal.json`))
  assert.equal(journal.phase, 'ROLLED_BACK')
  assert.match(journal.error, /fixture checker refusal/u)
  assert.equal(f.exists(`${EVAL}/.process-settlement-lock`), false)
})

test('別人持有 job 鎖或結算鎖：不搶、不叫模型', async t => {
  const { f } = week1(t)
  f.write(`data/mainline-jobs/${EP52}/.lock/owner.json`, '{"owner":"someone"}')
  const models = ep52Models(f)
  const result = await runResearchMainlineJob({ podcastDir: f.root, episode: EP52, now: FRI_0904_1700,
    modelRunner: models.runner, workspaceRoot: f.root })
  assert.equal(result.status, 'LOCKED')
  assert.deepEqual(models.calls, [])
  assert.equal(f.exists(`data/mainline-jobs/${EP52}/.lock/owner.json`), true)

  fs.rmSync(path.join(f.root, `data/mainline-jobs/${EP52}/.lock`), { recursive: true })
  fs.mkdirSync(path.join(f.root, `${EVAL}/.process-settlement-lock`))
  const blocked = await runResearchMainlineJob({ podcastDir: f.root, episode: EP52, now: FRI_0904_1700,
    modelRunner: models.runner, workspaceRoot: f.root })
  assert.equal(blocked.status, 'LOCKED')
  assert.equal(f.exists(`${EP52}/research-mainline-shadow-issuance.json`), false)
  assert.equal(f.exists(`${EVAL}/.process-settlement-lock`), true)
})

test('截止後：不發 STOCK／CASH、不代記 MISSED、零呼叫；CLI --check 非零', async t => {
  const { f } = week1(t)
  const before = snapshot(f.root)
  const models = ep52Models(f)
  const result = await runResearchMainlineJob({ podcastDir: f.root, episode: EP52,
    now: () => new Date('2026-09-05T00:05:00+08:00'), modelRunner: models.runner, workspaceRoot: f.root })
  assert.equal(result.status, 'DEADLINE_PASSED')
  assert.deepEqual(models.calls, [])
  assert.deepEqual(snapshot(f.root), before)
  const cli = await main(['--check', '--episode', EP52, '--now', '2026-09-05T00:05:00+08:00'], { podcastDir: f.root, workspaceRoot: f.root })
  assert.equal(cli.result.status, 'DEADLINE_PASSED')
  assert.equal(cli.code, 1)
  await assert.rejects(main(['--episode', EP52, '--now', '2026-09-04T17:00:00+08:00'], { podcastDir: f.root }), /--now is only accepted/u)
})

test('組裝在截止前但拿到 commit 鎖時已跨午夜，不得用舊 issued_at 補發', t => {
  const f = tree(t)
  f.write(INDEX, '{}\n')
  fs.mkdirSync(path.join(f.root, 'ep60'), { recursive: true })
  fs.mkdirSync(path.join(f.root, 'data/mainline-jobs/ep60'), { recursive: true })
  let calls = 0
  const result = commitIssuance({
    ctx: { root: f.root, row: { air_date: '2026-10-02' }, indexRaw: f.read(INDEX),
      paths: { issuance: 'ep60/research-mainline-shadow-issuance.json',
        journal: 'data/mainline-jobs/ep60/commit-journal.json' } },
    issuanceRaw: Buffer.from('{}\n'), updatedIndexRaw: Buffer.from('{"entries":[]}\n'),
    checker: () => assert.fail('逾時不得寫後跑 checker'),
    clock: () => ++calls === 1
      ? new Date('2026-10-02T23:59:59.900+08:00')
      : new Date('2026-10-03T00:00:00.010+08:00'),
  })
  assert.equal(result.status, 'DEADLINE_PASSED')
  assert.equal(calls, 2)
  assert.equal(f.exists('ep60/research-mainline-shadow-issuance.json'), false)
  assert.equal(f.exists('data/mainline-jobs/ep60/commit-journal.json'), false)
  assert.equal(f.read(INDEX).toString(), '{}\n')
  assert.equal(f.exists(`${EVAL}/.process-settlement-lock`), false)
})

test('互審簽名要來自各自的 stage：代簽、竄改對方原文都不發行', async t => {
  for (const variant of ['claude-forges-codex', 'codex-forges-claude', 'codex-tampers-claude']) {
    const { f, proposalSha } = week1(t)
    const mutual = `${EP52}/research-mainline-mutual-review-${D52}.md`
    const models = ep52Models(f)
    const runner = async args => {
      if (args.stage === 'claude_mutual') {
        const forged = variant === 'claude-forges-codex' ? `MAINLINE_DECISION_SHA256[codex]: ${proposalSha}\n` : ''
        const own = variant === 'codex-forges-claude' ? '不簽。\n' : `MAINLINE_DECISION_SHA256[claude]: ${proposalSha}\n`
        f.write(mutual, `Claude：保留意見 A。\n${own}${forged}`)
        return { code: 0 }
      }
      if (args.stage === 'codex_mutual') {
        const file = path.join(f.root, mutual)
        if (variant === 'codex-tampers-claude') fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('保留意見 A', '完全同意啊'))
        const extra = variant === 'codex-forges-claude' ? `MAINLINE_DECISION_SHA256[claude]: ${proposalSha}\n` : ''
        fs.appendFileSync(file, `Codex：同意。\nMAINLINE_DECISION_SHA256[codex]: ${proposalSha}\n${extra}`)
        return { code: 0 }
      }
      return models.runner(args)
    }
    const result = await runResearchMainlineJob({ podcastDir: f.root, episode: EP52, now: FRI_0904_1700,
      modelRunner: runner, workspaceRoot: f.root })
    assert.equal(result.status, 'DECISION_NOT_SIGNED', variant)
    assert.equal(f.exists(`${EP52}/research-mainline-shadow-issuance.json`), false, variant)
  }
})

test('Codex 回應引用 Claude 簽名原句，不誤算為第二次 Claude 簽署', async t => {
  const { f, proposalSha } = week1(t)
  const mutual = `${EP52}/research-mainline-mutual-review-${D52}.md`
  const models = ep52Models(f)
  const result = await runResearchMainlineJob({ podcastDir: f.root, episode: EP52, now: FRI_0904_1700,
    workspaceRoot: f.root, modelRunner: async args => {
      if (args.stage === 'codex_mutual') {
        fs.appendFileSync(path.join(f.root, mutual),
          `\n引用 Claude 的簽名原句：\nMAINLINE_DECISION_SHA256[claude]: ${proposalSha}\n`
          + `Codex 對其反證後同意。\nMAINLINE_DECISION_SHA256[codex]: ${proposalSha}\n`)
        return { code: 0 }
      }
      return models.runner(args)
    } })
  assert.equal(result.status, 'ISSUED', result.next_action)
  assert.doesNotThrow(() => checkResearchMainlineStrategyState(f.root, EP52))
})

function revisionModels(f, { firstRefuser = 'codex', refuseAgain = false, alterUniverse = false,
  alterPriorSource = false, addSource = false, reviewMention = '', revise = null,
  quoteOldSignInFence = false } = {}) {
  const base = ep52Models(f)
  const firstMutual = `${EP52}/research-mainline-mutual-review-${D52}.md`
  const secondMutual = `${EP52}/research-mainline-mutual-review-r2-${D52}.md`
  const secondProposal = `${EP52}/research-mainline-decision-r2-${D52}.json`
  const calls = []
  const runner = async args => {
    calls.push(args.stage)
    if (args.stage === 'claude_mutual' && firstRefuser === 'claude') {
      f.write(firstMutual, '## Claude 拒簽\n現有理由不足，請保留原文並修訂。\n')
      return { code: 0 }
    }
    if (args.stage === 'codex_mutual') {
      fs.appendFileSync(path.join(f.root, firstMutual), firstRefuser === 'codex'
        ? `\n## Codex 拒簽\n現有催化不足以讓我簽這個理由，請保留原文後修訂。${reviewMention}\n`
        : `\n## Codex\n同意既有提案。\nMAINLINE_DECISION_SHA256[codex]: ${sha(f.read(`${EP52}/research-mainline-decision-${D52}.json`))}\n`)
      return { code: 0 }
    }
    if (args.stage === 'claude_proposal_r2') {
      const proposal = JSON.parse(f.read(`${EP52}/research-mainline-decision-${D52}.json`))
      proposal.calls[0].reason = `${proposal.calls[0].reason} Codex 異議已逐條回應，條件改為先驗同業價格。`
      if (addSource) {
        const rel = `${EP52}/unmentioned-extra.md`
        f.write(rel, '新增但 v1 沒列的資料')
        proposal.source_refs.push({ role: 'MARKET', path: rel, sha256: sha(f.read(rel)) })
      }
      if (revise) revise(proposal)
      f.write(secondProposal, proposal)
      if (alterUniverse) fs.appendFileSync(path.join(f.root, `${EP52}/research-mainline-candidate-universe-${D52}.json`), ' ')
      if (alterPriorSource) fs.appendFileSync(path.join(f.root, proposal.source_refs[0].path), ' ')
      return { code: 0 }
    }
    if (args.stage === 'claude_mutual_r2') {
      const digest = sha(f.read(secondProposal))
      const oldSign = quoteOldSignInFence
        ? `\n\`\`\`text\nMAINLINE_DECISION_SHA256[claude]: ${sha(f.read(`${EP52}/research-mainline-decision-${D52}.json`))}\n\`\`\`\n`
        : ''
      fs.appendFileSync(path.join(f.root, secondMutual), `\n## Claude r2${oldSign}\n接受修訂。\nMAINLINE_DECISION_SHA256[claude]: ${digest}\n`)
      return { code: 0 }
    }
    if (args.stage === 'codex_mutual_r2') {
      const digest = sha(f.read(secondProposal))
      fs.appendFileSync(path.join(f.root, secondMutual), refuseAgain
        ? '\n## Codex r2\n仍不同意新增的條件；不簽。\n'
        : `\n## Codex r2\n同意修訂。\nMAINLINE_DECISION_SHA256[codex]: ${digest}\n`)
      return { code: 0 }
    }
    return base.runner(args)
  }
  return { calls, runner, firstMutual, secondMutual, secondProposal }
}

test('真拒簽後只有一輪 r2：保留 v1 原文、雙方簽新版 SHA、issuance 釘 r2 互審', async t => {
  const { f } = week1(t)
  const models = revisionModels(f)
  const firstProposal = `${EP52}/research-mainline-decision-${D52}.json`
  const initial = sha(f.read(firstProposal))
  const result = await runResearchMainlineJob({ podcastDir: f.root, episode: EP52,
    now: FRI_0904_1700, modelRunner: models.runner, workspaceRoot: f.root })
  assert.equal(result.status, 'ISSUED', result.next_action)
  assert.equal(sha(f.read(firstProposal)), initial)
  assert.match(f.read(models.firstMutual).toString(), /Codex 拒簽/u)
  const second = JSON.parse(f.read(models.secondProposal))
  assert.match(second.calls[0].reason, /異議已逐條回應/u)
  assert.match(f.read(models.secondMutual).toString(), new RegExp(`REVISES_DECISION_SHA256: ${initial}`))
  assert.match(f.read(models.secondMutual).toString(), new RegExp(`PRIOR_REVIEW_SHA256: ${sha(f.read(models.firstMutual))}`))
  const issuance = JSON.parse(f.read(`${EP52}/research-mainline-shadow-issuance.json`))
  assert.equal(issuance.source_refs.find(ref => ref.role === 'MUTUAL_REVIEW').path, models.secondMutual)
  assert.doesNotThrow(() => checkResearchMainlineStrategyState(f.root, EP52))
  const again = await runResearchMainlineJob({ podcastDir: f.root, episode: EP52,
    now: FRI_0904_1700, modelRunner: models.runner, workspaceRoot: f.root })
  assert.equal(again.status, 'ALREADY_ISSUED')
  assert.equal(models.calls.filter(stage => stage === 'claude_proposal_r2').length, 1)
})

test('Claude 先拒簽、Codex 仍簽時也只進一輪 r2；不得由 Codex 代補 Claude 的 v1 簽名', async t => {
  const { f } = week1(t)
  const models = revisionModels(f, { firstRefuser: 'claude' })
  const result = await runResearchMainlineJob({ podcastDir: f.root, episode: EP52,
    now: FRI_0904_1700, modelRunner: models.runner, workspaceRoot: f.root })
  assert.equal(result.status, 'ISSUED', result.next_action)
  assert.match(f.read(models.firstMutual).toString(), /Claude 拒簽/u)
  assert.equal(f.read(models.firstMutual).toString().includes('MAINLINE_DECISION_SHA256[claude]'), false)
  assert.equal(models.calls.filter(stage => stage === 'claude_proposal_r2').length, 1)
})

test('r2 producer 在交稿前可用唯讀 --check-inputs --revision 驗 closed schema 與來源', async t => {
  const { f } = week1(t)
  const models = revisionModels(f)
  const result = await runResearchMainlineJob({ podcastDir: f.root, episode: EP52,
    now: FRI_0904_1700, workspaceRoot: f.root, modelRunner: async args => {
      if (args.stage === 'claude_proposal_r2') {
        const brief = fs.readFileSync(args.briefPath, 'utf8')
        assert.match(brief, new RegExp(`research-mainline-codex-${D52}\\.md`))
        assert.match(brief, new RegExp(`research-mainline-claude-${D52}\\.md`))
        assert.match(brief, new RegExp(`SHA ${sha(f.read(models.firstMutual))}`))
        assert.doesNotMatch(brief, /SHA undefined/u)
        assert.match(brief, /--check-inputs --revision/u)
      }
      if (args.stage === 'codex_mutual_r2') {
        const brief = fs.readFileSync(args.briefPath, 'utf8')
        assert.match(brief, new RegExp(`research-mainline-mutual-review-${D52}\\.md`))
        assert.match(brief, new RegExp(`research-mainline-decision-${D52}\\.json`))
      }
      const output = await models.runner(args)
      if (args.stage === 'claude_proposal_r2') {
        const checked = await main(['--check-inputs', '--revision', '--episode', EP52],
          { podcastDir: f.root, now: FRI_0904_1700() })
        assert.equal(checked.result.status, 'DECISION_INPUT_READY', checked.result.next_action)
        assert.equal(checked.code, 0)
      }
      return output
    } })
  assert.equal(result.status, 'ISSUED', result.next_action)
})

test('r2 仍拒簽：具名 DECISION_DISPUTED，重跑不叫模型、不發行、不變成 CASH', async t => {
  const { f } = week1(t)
  const models = revisionModels(f, { refuseAgain: true })
  const first = await runResearchMainlineJob({ podcastDir: f.root, episode: EP52,
    now: FRI_0904_1700, modelRunner: models.runner, workspaceRoot: f.root })
  assert.equal(first.status, 'DECISION_DISPUTED')
  assert.equal(JSON.parse(f.read(`data/mainline-jobs/${EP52}/state.json`)).last_stage, 'decision_r2')
  assert.equal(f.exists(`${EP52}/research-mainline-shadow-issuance.json`), false)
  const before = [models.firstMutual, models.secondMutual, models.secondProposal].map(rel => sha(f.read(rel)))
  const callCount = models.calls.length
  const again = await runResearchMainlineJob({ podcastDir: f.root, episode: EP52,
    now: FRI_0904_1700, modelRunner: models.runner, workspaceRoot: f.root })
  assert.equal(again.status, 'DECISION_DISPUTED')
  assert.equal(again.model_calls, 0)
  assert.equal(models.calls.length, callCount)
  assert.deepEqual([models.firstMutual, models.secondMutual, models.secondProposal].map(rel => sha(f.read(rel))), before)
})

test('v1 拒簽時已過 23:00：不再買 r2 模型，具名保留分歧', async t => {
  const { f } = week1(t)
  const models = revisionModels(f)
  let instant = FRI_0904_1700()
  const runner = async args => {
    const output = await models.runner(args)
    if (args.stage === 'codex_mutual') instant = new Date('2026-09-04T23:05:00+08:00')
    return output
  }
  const result = await runResearchMainlineJob({ podcastDir: f.root, episode: EP52,
    now: () => instant, modelRunner: runner, workspaceRoot: f.root })
  assert.equal(result.status, 'DECISION_DISPUTED')
  assert.equal(JSON.parse(f.read(`data/mainline-jobs/${EP52}/state.json`)).last_stage, 'decision_v1')
  assert.equal(models.calls.includes('claude_proposal_r2'), false)
  assert.equal(f.exists(`${EP52}/research-mainline-shadow-issuance.json`), false)
})

test('r2 不能換候選池、動 v1 來源或加 v1 未提及的新來源；違反時不買第二輪互審', async t => {
  for (const variant of ['universe', 'prior-source', 'source']) {
    const { f } = week1(t)
    const models = revisionModels(f, { alterUniverse: variant === 'universe',
      alterPriorSource: variant === 'prior-source', addSource: variant === 'source' })
    const result = await runResearchMainlineJob({ podcastDir: f.root, episode: EP52,
      now: FRI_0904_1700, modelRunner: models.runner, workspaceRoot: f.root })
    assert.equal(result.status, variant === 'source' ? 'DECISION_INPUT_INVALID' : 'PROTECTED_SOURCE_CHANGED', variant)
    assert.equal(models.calls.includes('claude_mutual_r2'), false, variant)
    assert.equal(f.exists(`${EP52}/research-mainline-shadow-issuance.json`), false, variant)
  }
})

test('拒簽點名新來源：當時不存在不得由 r2 當場造檔；當時已存在的絕對路徑可釘 SHA 後引用', async t => {
  for (const existedAtRefusal of [false, true]) {
    const { f } = week1(t)
    const rel = `${EP52}/peer-check-${D52}.md`
    if (existedAtRefusal) f.write(rel, '拒簽前已存在的同業資料')
    const models = revisionModels(f, {
      reviewMention: `見 ${path.join(f.root, rel)}:3`,
      revise: proposal => {
        if (!existedAtRefusal) f.write(rel, '拒簽後才現場造的資料')
        proposal.source_refs.push({ role: 'PEER', path: rel, sha256: sha(f.read(rel)) })
      },
    })
    const result = await runResearchMainlineJob({ podcastDir: f.root, episode: EP52,
      now: FRI_0904_1700, modelRunner: models.runner, workspaceRoot: f.root })
    assert.equal(result.status, existedAtRefusal ? 'ISSUED' : 'DECISION_INPUT_INVALID', result.next_action)
    assert.equal(f.exists(`${EP52}/research-mainline-shadow-issuance.json`), existedAtRefusal)
  }
})

test('拒簽點名後來補上的檔或 lane 自己的 state：r2 沒引用就不假報 SOURCE_DRIFT', async t => {
  for (const variant of ['later-file', 'writer-state']) {
    const { f } = week1(t)
    const rel = variant === 'later-file'
      ? `${EP52}/peer-later-${D52}.md` : `data/mainline-jobs/${EP52}/state.json`
    const models = revisionModels(f, {
      reviewMention: `見 ${rel}`,
      revise: () => { if (variant === 'later-file') f.write(rel, '稍晚補進，但 r2 不引用') },
    })
    const result = await runResearchMainlineJob({ podcastDir: f.root, episode: EP52,
      now: FRI_0904_1700, modelRunner: models.runner, workspaceRoot: f.root })
    assert.equal(result.status, 'ISSUED', `${variant}: ${result.next_action}`)
  }
})

test('拒簽只點名既存編輯檔：r2 未引用時，同 stage 與跨 run 的正常編修不構成來源漂移', async t => {
  const rel = `${EP52}/editorial-debate.md`
  for (const variant of ['during-stage', 'between-runs']) {
    const { f } = week1(t)
    f.copy(rel)
    const models = revisionModels(f, { reviewMention: `見 ${rel}` })
    let failedOnce = false
    const runner = async args => {
      if (variant === 'between-runs' && args.stage === 'claude_mutual_r2' && !failedOnce) {
        failedOnce = true
        return { code: 1 }
      }
      const result = await models.runner(args)
      if (variant === 'during-stage' && args.stage === 'claude_proposal_r2') {
        fs.appendFileSync(path.join(f.root, rel), '\n節目編輯追加的內容。')
      }
      return result
    }
    const first = await runResearchMainlineJob({ podcastDir: f.root, episode: EP52,
      now: FRI_0904_1700, modelRunner: runner, workspaceRoot: f.root })
    if (variant === 'between-runs') {
      assert.equal(first.status, 'MODEL_STAGE_FAILED')
      fs.appendFileSync(path.join(f.root, rel), '\n節目編輯隔輪追加的內容。')
      const second = await runResearchMainlineJob({ podcastDir: f.root, episode: EP52,
        now: FRI_0904_1700, modelRunner: runner, workspaceRoot: f.root })
      assert.equal(second.status, 'ISSUED', second.next_action)
    } else assert.equal(first.status, 'ISSUED', first.next_action)
    assert.doesNotThrow(() => checkResearchMainlineStrategyState(f.root, EP52))
  }
})

test('r2 實際引用拒簽點名檔：編輯後即使改釘新版 SHA 也不得發行', async t => {
  const { f } = week1(t)
  const rel = `${EP52}/editorial-debate.md`
  f.copy(rel)
  const models = revisionModels(f, { reviewMention: `見 ${rel}`,
    revise: proposal => {
      fs.appendFileSync(path.join(f.root, rel), '\n拒簽後新版內容。')
      proposal.source_refs.push({ role: 'PEER', path: rel, sha256: sha(f.read(rel)) })
    } })
  const result = await runResearchMainlineJob({ podcastDir: f.root, episode: EP52,
    now: FRI_0904_1700, modelRunner: models.runner, workspaceRoot: f.root })
  assert.equal(result.status, 'DECISION_INPUT_INVALID', result.next_action)
  assert.equal(models.calls.includes('claude_mutual_r2'), false)
  assert.equal(f.exists(`${EP52}/research-mainline-shadow-issuance.json`), false)
})

test('拒簽 stage 自己新造的來源，即使在拒簽文點名也不是 r2 合格證據', async t => {
  for (const party of ['claude', 'codex']) {
    const { f } = week1(t)
    const rel = `${EP52}/${party}-refusal-evidence.md`
    const models = revisionModels(f, { firstRefuser: party, reviewMention: `見 ${rel}`,
      revise: proposal => proposal.source_refs.push({ role: 'PEER', path: rel, sha256: sha(f.read(rel)) }) })
    const runner = async args => {
      if (args.stage === `${party}_mutual`) {
        f.write(rel, '拒簽者在互審 stage 才寫的資料')
        if (party === 'claude') {
          f.write(models.firstMutual, `## Claude 拒簽\n見 ${rel}，但我不簽。\n`)
          return { code: 0 }
        }
      }
      return models.runner(args)
    }
    const result = await runResearchMainlineJob({ podcastDir: f.root, episode: EP52,
      now: FRI_0904_1700, modelRunner: runner, workspaceRoot: f.root })
    assert.equal(result.status, 'DECISION_INPUT_INVALID', `${party}: ${result.next_action}`)
    assert.equal(models.calls.includes('claude_mutual_r2'), false)
    assert.equal(f.exists(`${EP52}/research-mainline-shadow-issuance.json`), false)
  }
})

test('拒簽後 r2 才造來源：第一次擋下後重跑不可重建 pin 並偷渡發行', async t => {
  const { f } = week1(t)
  const rel = `${EP52}/peer-late-${D52}.md`
  const models = revisionModels(f, { reviewMention: `見 ${rel}`,
    revise: proposal => {
      f.write(rel, 'r2 producer 才現場造的資料')
      proposal.source_refs.push({ role: 'PEER', path: rel, sha256: sha(f.read(rel)) })
    } })
  const first = await runResearchMainlineJob({ podcastDir: f.root, episode: EP52,
    now: FRI_0904_1700, modelRunner: models.runner, workspaceRoot: f.root })
  assert.equal(first.status, 'DECISION_INPUT_INVALID')
  const calls = models.calls.length
  const second = await runResearchMainlineJob({ podcastDir: f.root, episode: EP52,
    now: FRI_0904_1700, modelRunner: models.runner, workspaceRoot: f.root })
  assert.equal(second.status, 'DECISION_INPUT_INVALID', second.next_action)
  assert.equal(second.model_calls, 0)
  assert.equal(models.calls.length, calls)
  assert.equal(f.exists(`${EP52}/research-mainline-shadow-issuance.json`), false)
})

test('互審 stage 先造檔、Codex stage 中斷後重跑：盤點不可重建並使新檔變合格', async t => {
  const { f } = week1(t)
  const rel = `${EP52}/claude-mutual-made.md`
  const models = revisionModels(f, { firstRefuser: 'claude',
    revise: proposal => proposal.source_refs.push({ role: 'PEER', path: rel, sha256: sha(f.read(rel)) }) })
  let interrupted = false
  const runner = async args => {
    if (args.stage === 'claude_mutual') {
      f.write(rel, 'Claude 在拒簽 stage 新造的資料')
      f.write(models.firstMutual, `## Claude 拒簽\n見 ${rel}；不簽。\n`)
      return { code: 0 }
    }
    if (args.stage === 'codex_mutual' && !interrupted) {
      interrupted = true
      return { code: 1 }
    }
    return models.runner(args)
  }
  const first = await runResearchMainlineJob({ podcastDir: f.root, episode: EP52,
    now: FRI_0904_1700, modelRunner: runner, workspaceRoot: f.root })
  assert.equal(first.status, 'MODEL_STAGE_FAILED')
  const second = await runResearchMainlineJob({ podcastDir: f.root, episode: EP52,
    now: FRI_0904_1700, modelRunner: runner, workspaceRoot: f.root })
  assert.equal(second.status, 'DECISION_INPUT_INVALID', second.next_action)
  assert.equal(models.calls.includes('claude_mutual_r2'), false)
  assert.equal(f.exists(`${EP52}/research-mainline-shadow-issuance.json`), false)
})

test('盤點單檔不可讀不擋 v1 雙簽；之後恢復可讀也不能藉拒簽取得 r2 資格', async t => {
  const rel = 'data/unreadable-side-file.md'
  {
    const { f } = week1(t)
    f.write(rel, '與提案無關的資料')
    fs.chmodSync(path.join(f.root, rel), 0)
    const models = ep52Models(f)
    const result = await runResearchMainlineJob({ podcastDir: f.root, episode: EP52,
      now: FRI_0904_1700, modelRunner: models.runner, workspaceRoot: f.root })
    fs.chmodSync(path.join(f.root, rel), 0o600)
    assert.equal(result.status, 'ISSUED', result.next_action)
  }
  {
    const { f } = week1(t)
    f.write(rel, '互審前不可讀的資料')
    fs.chmodSync(path.join(f.root, rel), 0)
    const models = revisionModels(f, { reviewMention: `見 ${rel}`,
      revise: proposal => proposal.source_refs.push({ role: 'PEER', path: rel, sha256: sha(f.read(rel)) }) })
    const runner = async args => {
      if (args.stage === 'claude_mutual') fs.chmodSync(path.join(f.root, rel), 0o600)
      return models.runner(args)
    }
    const result = await runResearchMainlineJob({ podcastDir: f.root, episode: EP52,
      now: FRI_0904_1700, modelRunner: runner, workspaceRoot: f.root })
    assert.equal(result.status, 'DECISION_INPUT_INVALID', result.next_action)
    assert.equal(models.calls.includes('claude_mutual_r2'), false)
  }
})

test('r2 已引用來源在互審 stage 被改，當場停止且不花 Codex r2 互審額度', async t => {
  const { f } = week1(t)
  const rel = `${EP52}/editorial-debate.md`
  f.copy(rel)
  const models = revisionModels(f, { reviewMention: `見 ${rel}`,
    revise: proposal => proposal.source_refs.push({ role: 'PEER', path: rel, sha256: sha(f.read(rel)) }) })
  const runner = async args => {
    const result = await models.runner(args)
    if (args.stage === 'claude_mutual_r2') fs.appendFileSync(path.join(f.root, rel), '\n互審期間另一 lane 修改')
    return result
  }
  const result = await runResearchMainlineJob({ podcastDir: f.root, episode: EP52,
    now: FRI_0904_1700, modelRunner: runner, workspaceRoot: f.root })
  assert.equal(result.status, 'PROTECTED_SOURCE_CHANGED', result.next_action)
  assert.deepEqual(result.changed, [rel])
  assert.equal(models.calls.includes('codex_mutual_r2'), false)
  assert.equal(f.exists(`${EP52}/research-mainline-shadow-issuance.json`), false)
})

test('fenced 或引述的 v1 簽名行不是本人簽名，只有獨立行才有效', () => {
  const digest = 'a'.repeat(64)
  const line = `MAINLINE_DECISION_SHA256[claude]: ${digest}`
  assert.deepEqual(parseDecisionSignatures(`\`\`\`text\n${line}\n\`\`\`\n> ${line}\n`),
    { codex: [], claude: [] })
  assert.deepEqual(parseDecisionSignatures(`${line}\n`), { codex: [], claude: [digest] })
})

test('r2 引用 fenced v1 簽名行不算第二次簽署；兩方簽 r2 仍可發行', async t => {
  const { f } = week1(t)
  const models = revisionModels(f, { quoteOldSignInFence: true })
  const result = await runResearchMainlineJob({ podcastDir: f.root, episode: EP52,
    now: FRI_0904_1700, modelRunner: models.runner, workspaceRoot: f.root })
  assert.equal(result.status, 'ISSUED', result.next_action)
  assert.match(f.read(models.secondMutual).toString(), /```text/u)
})

test('模型在 stage 中改到提案／index：PROTECTED_SOURCE_CHANGED，不發行', async t => {
  const { f } = week1(t)
  const models = ep52Models(f)
  const runner = async args => {
    const out = await models.runner(args)
    if (args.stage === 'claude_mutual') fs.appendFileSync(path.join(f.root, `${EP52}/research-mainline-decision-${D52}.json`), ' ')
    return out
  }
  const result = await runResearchMainlineJob({ podcastDir: f.root, episode: EP52, now: FRI_0904_1700,
    modelRunner: runner, workspaceRoot: f.root })
  assert.equal(result.status, 'PROTECTED_SOURCE_CHANGED')
  assert.deepEqual(result.changed, [`${EP52}/research-mainline-decision-${D52}.json`])
  assert.equal(f.exists(`${EP52}/research-mainline-shadow-issuance.json`), false)
})

test('提案過不了既有 issuance validator（CASH 混 STOCK）：模型前就停，不花錢', async t => {
  const { f, proposal } = week1(t)
  const stock = JSON.parse(fs.readFileSync(path.join(REAL, 'ep54/research-mainline-shadow-issuance.json'))).calls[0]
  f.write(`${EP52}/research-mainline-decision-${D52}.json`, { ...proposal, calls: [...proposal.calls, stock] })
  const models = ep52Models(f)
  const result = await runResearchMainlineJob({ podcastDir: f.root, episode: EP52, now: FRI_0904_1700,
    modelRunner: models.runner, workspaceRoot: f.root })
  assert.equal(result.status, 'DECISION_INPUT_INVALID')
  assert.match(result.next_action, /CASH 必須單獨一筆/u)
  assert.deepEqual(models.calls, [])
})

test('23:00 後只組裝不叫模型：缺 memo 就停在 SPAWN_WINDOW_CLOSED', async t => {
  const { f } = week1(t)
  const models = ep52Models(f)
  const result = await runResearchMainlineJob({ podcastDir: f.root, episode: EP52,
    now: () => new Date('2026-09-04T23:10:00+08:00'), modelRunner: models.runner, workspaceRoot: f.root })
  assert.equal(result.status, 'SPAWN_WINDOW_CLOSED')
  assert.deepEqual(models.calls, [])
})
