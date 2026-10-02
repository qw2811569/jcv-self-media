import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

import {
  buildCoworkHandoffPlan,
  CoworkHandoffError,
  executeCoworkHandoffPlan,
  inspectCoworkHandoff,
} from './run-cowork-handoff.mjs'
import { REPLAY_RECEIPT_SCHEMA_VERSION } from './check-replay-isolation.mjs'

const registry = {
  active_episode: 'ep51',
  episodes: {
    ep51: { slot_type: 'wed' },
    ep52: { slot_type: 'fri' },
  },
}

test('未完成 inbox 採用會擋住獨立 consumer，損毀或 dangling marker 也不放行', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cowork-inbox-barrier-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.mkdirSync(path.join(root, 'ep56/cowork'), { recursive: true })
  fs.writeFileSync(path.join(root, 'episode-registry.json'), JSON.stringify({ active_episode: 'ep56', episodes: {
    ep56: { status: 'in_production', slot_type: 'fri', air_date: '2026-09-18' },
  } }))
  const marker = path.join(root, 'ep56/cowork/inbox-transaction.json')
  for (const kind of ['valid', 'broken', 'dangling']) {
    if (kind === 'dangling') fs.symlinkSync(path.join(root, 'absent'), marker)
    else fs.writeFileSync(marker, kind === 'valid' ? '{"status":"ADOPTING"}' : '{broken')
    const result = inspectCoworkHandoff({ podcastDir: root, now: new Date('2026-09-18T08:00:00Z'),
      briefChecker: () => assert.fail('半採用版本不得進入來源或 staged 檢查'),
    })
    assert.equal(result.state, 'INBOX_TRANSACTION_BLOCKED')
    fs.unlinkSync(marker)
  }
})

test('錄完後 research／writing prepare 零 child 寫入，check 仍可讀；壞檔與 dangling link 同樣停止', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cowork-recorded-producer-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.mkdirSync(path.join(root, 'ep55/cowork'), { recursive: true })
  let calls = 0
  const runner = () => { calls++; return { status: 0 } }
  for (const relative of ['recording-binding.json', 'cowork/recording-completed.json']) {
    const file = path.join(root, 'ep55', relative)
    for (const kind of ['json', 'broken', 'symlink']) {
      if (kind === 'symlink') fs.symlinkSync(path.join(root, 'missing'), file)
      else fs.writeFileSync(file, kind === 'json' ? '{}' : '{broken')
      for (const tool of ['prepare-cowork-materials.mjs', 'build-cowork-brief.mjs', 'promote-friday-events.mjs']) {
        const before = calls
        assert.throws(() => executeCoworkHandoffPlan({ podcastDir: root, runner,
          plan: { episode: 'ep55', steps: [{ tool, args: tool === 'build-cowork-brief.mjs' ? ['--write'] : [] }] },
        }), /RECORDED_PROTECTED/u)
        assert.equal(calls, before)
      }
      executeCoworkHandoffPlan({ podcastDir: root, runner,
        plan: { episode: 'ep55', steps: [{ tool: 'check-cowork-brief.mjs', args: ['--check'] }] },
      })
      fs.unlinkSync(file)
    }
  }
})

test('錄完聲明在 prepare 步驟間出現，下個 writer 不執行', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cowork-recorded-between-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.mkdirSync(path.join(root, 'ep55/cowork'), { recursive: true })
  let calls = 0
  assert.throws(() => executeCoworkHandoffPlan({ podcastDir: root,
    plan: { episode: 'ep55', steps: [
      { tool: 'check-cowork-staged.mjs', args: ['--check'] },
      { tool: 'build-cowork-brief.mjs', args: ['--write'] },
    ] },
    runner: () => {
      calls++
      fs.writeFileSync(path.join(root, 'ep55/cowork/recording-completed.json'), '{}')
      return { status: 0 }
    },
  }), /RECORDED_PROTECTED/u)
  assert.equal(calls, 1)
})

test('本人先確認錄完但尚無音檔：狀態不再進入寫稿，錯集／損毀／未來聲明保守阻擋', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cowork-recorded-status-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.mkdirSync(path.join(root, 'ep55/cowork'), { recursive: true })
  fs.writeFileSync(path.join(root, 'episode-registry.json'), JSON.stringify({ active_episode: 'ep55', episodes: { ep55: { status: 'in_production', slot_type: 'wed', air_date: '2026-09-16' } } }))
  const file = path.join(root, 'ep55/cowork/recording-completed.json')
  const receipt = { schema_version: 'host-recording-completed/v1', episode: 'ep55', air_date: '2026-09-16', source: 'direct-user-message', owner_words: '我已經錄完了', observed_at: '2026-09-16T10:00:00Z' }
  const options = { podcastDir: root, now: new Date('2026-09-16T12:00:00Z'), briefChecker: () => assert.fail('must not read writing inputs') }
  fs.writeFileSync(file, JSON.stringify(receipt))
  assert.equal(inspectCoworkHandoff(options).state, 'RECORDED_PROTECTED')
  assert.equal(fs.existsSync(path.join(root, 'ep55/recording-binding.json')), false)
  for (const change of [{ episode: 'ep54' }, { observed_at: '2026-09-17T00:00:00Z' }, { air_date: '2026-09-15' }, { owner_words: '' }]) {
    fs.writeFileSync(file, JSON.stringify({ ...receipt, ...change }))
    assert.equal(inspectCoworkHandoff(options).state, 'RECORDING_STATE_BLOCKED')
  }
  fs.writeFileSync(file, '{broken')
  assert.equal(inspectCoworkHandoff(options).state, 'RECORDING_STATE_BLOCKED')
  fs.unlinkSync(file)
  fs.symlinkSync(path.join(root, 'episode-registry.json'), file)
  assert.equal(inspectCoworkHandoff(options).state, 'RECORDING_STATE_BLOCKED')
})

test('consumer status 在同一隔離目錄從缺件走到當版自審；查詢永不叫 producer', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cowork-consumer-status-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const now = new Date('2026-09-11T08:30:00Z')
  const r = { active_episode: 'ep54', episodes: { ep54: { status: 'in_production', slot_type: 'fri', air_date: '2026-09-11' } } }
  fs.writeFileSync(path.join(root, 'episode-registry.json'), JSON.stringify(r))
  const base = path.join(root, 'ep54/cowork')
  fs.mkdirSync(path.join(base, 'staged'), { recursive: true })
  const write = name => fs.writeFileSync(path.join(base, name), name)
  const calls = []
  let selfReview = false
  const options = {
    podcastDir: root, now,
    briefChecker: ({ phase }) => { calls.push(`brief:${phase}`); return { ok: true, errors: [] } },
    stagedChecker: ({ phase }) => { calls.push(`staged:${phase}`); return { ok: phase === 'research' || selfReview, errors: ['當版自審缺件'] } },
  }
  assert.equal(inspectCoworkHandoff(options).state, 'INPUT_BLOCKED')
  assert.deepEqual(calls, [])
  write('brief.research.json')
  assert.equal(inspectCoworkHandoff(options).state, 'RESEARCH_REQUIRED')
  write('staged/research-pack.md')
  const prepared = inspectCoworkHandoff(options)
  assert.equal(prepared.state, 'WRITING_PREPARE_REQUIRED')
  assert.match(prepared.next_action, /--phase writing --mode prepare/u)
  write('brief.writing.json')
  assert.equal(inspectCoworkHandoff(options).state, 'WRITING_REQUIRED')
  write('staged/broadcast-script.md'); write('staged/title-and-description.md')
  assert.equal(inspectCoworkHandoff(options).state, 'WRITING_REVIEW_REQUIRED')
  selfReview = true
  const before = fs.readFileSync(path.join(base, 'staged/broadcast-script.md'))
  for (let i = 0; i < 2; i++) assert.equal(inspectCoworkHandoff(options).state, 'SELF_REVIEWED_DRAFT')
  assert.deepEqual(fs.readFileSync(path.join(base, 'staged/broadcast-script.md')), before)
  assert.equal(fs.readdirSync(base).length, 3)
  assert.ok(calls.every(call => /^(brief|staged):(research|writing)$/u.test(call)))
})

test('consumer status 真 CLI 在非錄音日、published 與 raw 缺件零寫入，不能拿狀態當已交稿', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cowork-consumer-cli-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const file = path.join(root, 'episode-registry.json')
  const tool = path.join(import.meta.dirname, 'run-cowork-handoff.mjs')
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
  const weekday = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Taipei', weekday: 'short' }).format(new Date()).toLowerCase()
  for (const [air_date, status, expected] of [['2000-01-07', 'in_production', 'SKIPPED'], [today, 'published', 'SKIPPED'], [today, 'in_production', ['wed', 'fri'].includes(weekday) ? 'INPUT_BLOCKED' : 'SKIPPED']]) {
    const contents = JSON.stringify({ active_episode: 'ep54', episodes: { ep54: { air_date, status, slot_type: weekday } } })
    fs.writeFileSync(file, contents)
    const child = spawnSync(process.execPath, [tool, '--episode', 'auto', '--phase', 'writing', '--mode', 'status', '--podcast-dir', root], { encoding: 'utf8' })
    assert.equal(child.status, 0, child.stderr)
    const output = JSON.parse(child.stdout)
    assert.equal(output.state, expected)
    assert.equal(output.read_only, true)
    assert.match(output.scope, /not recording-ready/u)
    assert.equal(fs.readFileSync(file, 'utf8'), contents)
    assert.deepEqual(fs.readdirSync(root), ['episode-registry.json'])
  }
})

test('research prepare 將週三 snapshot、witness 與 brief 收成單一入口', () => {
  const plan = buildCoworkHandoffPlan({
    registry,
    episodeArg: 'auto',
    phase: 'research',
    mode: 'prepare',
    dailyAnalysis: 'data/cowork-daily/2026-09-02.md',
  })
  assert.equal(plan.episode, 'ep51')
  assert.deepEqual(plan.steps.map((step) => step.tool), [
    'sync-tracking-universe.mjs',
    'sync-tracking-universe.mjs',
    'check-post-close-witness.mjs',
    'prepare-cowork-materials.mjs',
    'build-cowork-brief.mjs',
  ])
  assert.deepEqual(plan.steps[0].args, ['--write'])
  assert.deepEqual(plan.steps[1].args, ['--check'])
  assert.ok(plan.steps.at(-1).args.includes('data/cowork-daily/2026-09-02.md'))
})

test('research prepare 不需要 caller 提供 daily path，builder 由 registry air_date 自動定位', () => {
  const plan = buildCoworkHandoffPlan({
    registry,
    episodeArg: 'ep52',
    phase: 'research',
    mode: 'prepare',
  })
  const builder = plan.steps.at(-1)
  assert.equal(builder.tool, 'build-cowork-brief.mjs')
  assert.equal(builder.args.includes('--daily-analysis'), false)
})

test('writing prepare 先驗 research staged，再建立 writing brief', () => {
  const plan = buildCoworkHandoffPlan({
    registry,
    episodeArg: 'ep51',
    phase: 'writing',
    mode: 'prepare',
    dailyAnalysis: 'data/cowork-daily/2026-09-02.md',
  })
  assert.deepEqual(plan.steps.map((step) => step.tool), [
    'check-cowork-staged.mjs',
    'build-cowork-brief.mjs',
  ])
  assert.deepEqual(plan.steps[0].args, ['--episode', 'ep51', '--phase', 'research', '--check'])
})

test('EP55+ 週三週五 writing prepare 真入口有稿錄回看，缺件仍接 writing builder', () => {
  for (const [episode, slot_type] of [['ep55', 'wed'], ['ep56', 'fri']]) {
    const plan = buildCoworkHandoffPlan({ registry: { episodes: { [episode]: { slot_type } } }, episodeArg: episode, phase: 'writing', mode: 'prepare' })
    const step = plan.steps.find(s => s.tool === 'script-vs-delivery.py')
    assert.deepEqual(step, { tool: 'script-vs-delivery.py', args: ['--latest-before', episode], advisory: true })
    assert.equal(plan.steps[0].tool, 'check-cowork-staged.mjs')
    for (const failure of [{ status: 1 }, { status: null, error: new Error('timeout') }]) {
      const invoked = []
      executeCoworkHandoffPlan({ podcastDir: '/tmp/voice-readonly-plan', plan, runner: (bin, args, options) => {
        invoked.push(args[0])
        if (args[0].endsWith('script-vs-delivery.py')) {
          assert.equal(bin, 'python3')
          assert.equal(options.timeout, 30000)
          assert.ok(args.includes('--podcast-dir'))
          return failure
        }
        return { status: 0 }
      } })
      assert.ok(invoked.at(-1).endsWith('build-cowork-brief.mjs'))
    }
  }
})

test('check mode 只驗當期 staged，不會重建任何檔案', () => {
  const plan = buildCoworkHandoffPlan({
    registry,
    episodeArg: 'auto',
    phase: 'research',
    mode: 'check',
  })
  assert.deepEqual(plan.steps, [{
    tool: 'check-cowork-staged.mjs',
    args: ['--episode', 'ep51', '--phase', 'research', '--check'],
  }])
})

test('child 非零原樣 fail closed，後續步驟不執行', () => {
  const calls = []
  const plan = {
    episode: 'ep51',
    steps: [
      { tool: 'first.mjs', args: ['--check'] },
      { tool: 'must-not-run.mjs', args: ['--write'] },
    ],
  }
  assert.throws(() => executeCoworkHandoffPlan({
    podcastDir: '/fixture/podcast',
    plan,
    runner: (_command, args) => {
      calls.push(args)
      return { status: 7, stdout: '', stderr: '' }
    },
  }), (error) => error instanceof CoworkHandoffError && error.exitCode === 7)
  assert.equal(calls.length, 1)
})

test('非法 phase 直接 usage BLOCK', () => {
  assert.throws(() => buildCoworkHandoffPlan({
    registry,
    episodeArg: 'auto',
    phase: 'draft',
    mode: 'prepare',
    dailyAnalysis: 'daily.md',
  }), /phase 必須是 research 或 writing/u)
})

test('明示 recording 接續先驗 canonical receipt，再把模式傳給 builder', () => {
  const plan = buildCoworkHandoffPlan({
    registry, episodeArg: 'ep52', phase: 'research', mode: 'prepare', resumeRecording: true,
  })
  assert.deepEqual(plan.steps, [
    { tool: 'check-production-receipt.mjs', args: ['ep52', '--lane', 'recording'] },
    { tool: 'prepare-cowork-materials.mjs', args: ['--episode', 'ep52', '--write'] },
    { tool: 'build-cowork-brief.mjs', args: ['--episode', 'ep52', '--phase', 'research', '--resume-recording', '--write'] },
  ])
})

test('週三接續只重驗 snapshot，不同步改寫已存在的研究來源', () => {
  const plan = buildCoworkHandoffPlan({
    registry, episodeArg: 'ep51', phase: 'research', mode: 'prepare', resumeRecording: true,
  })
  assert.deepEqual(plan.steps[0], { tool: 'sync-tracking-universe.mjs', args: ['--check'] })
  assert.equal(plan.steps.filter((step) => step.tool === 'sync-tracking-universe.mjs').length, 1)
  assert.equal(plan.steps.some((step) => step.tool === 'check-post-close-witness.mjs'), false)
})

test('writing 接續仍須先通過 research staged 驗收', () => {
  const plan = buildCoworkHandoffPlan({
    registry, episodeArg: 'ep52', phase: 'writing', mode: 'prepare', resumeRecording: true,
  })
  assert.deepEqual(plan.steps[0], {
    tool: 'check-cowork-staged.mjs', args: ['--episode', 'ep52', '--phase', 'research', '--check'],
  })
  assert.ok(plan.steps[1].args.includes('--resume-recording'))
})

test('receipt 驗收失敗時接續入口不執行 builder、不自動切回其他 authority', () => {
  const plan = buildCoworkHandoffPlan({
    registry, episodeArg: 'ep52', phase: 'research', mode: 'prepare', resumeRecording: true,
  })
  const calls = []
  assert.throws(() => executeCoworkHandoffPlan({
    podcastDir: '/fixture/podcast', plan,
    runner: (_command, args) => {
      calls.push(args)
      return { status: 1, stdout: '', stderr: '' }
    },
  }), /check-production-receipt.mjs 失敗/u)
  assert.equal(calls.length, 1)
})

test('接續旗標只能用於 prepare，不能以字串冒充 boolean', () => {
  for (const resumeRecording of ['true', 1, null]) {
    assert.throws(() => buildCoworkHandoffPlan({
      registry, episodeArg: 'ep52', phase: 'research', mode: 'prepare', resumeRecording,
    }), /resumeRecording 必須是 boolean/u)
  }
  assert.throws(() => buildCoworkHandoffPlan({
    registry, episodeArg: 'ep52', phase: 'research', mode: 'check', resumeRecording: true,
  }), /--resume-recording 只用於 prepare/u)
})

test('CLI 拒絕重複接續／日期回填旗標，尚未讀 registry 就停止', () => {
  for (const args of [
    ['--resume-recording', '--resume-recording'],
    ['--episode', 'ep51', '--episode', 'ep52'],
    ['--validated-at', '2026-09-04T00:00:00Z'],
  ]) {
    const child = spawnSync(process.execPath, [
      path.join(import.meta.dirname, 'run-cowork-handoff.mjs'), ...args,
    ], { encoding: 'utf8' })
    assert.equal(child.status, 2)
    assert.match(child.stderr, /COWORK_HANDOFF_BLOCKED (?:.*重複|未知參數)/u)
  }
})

for (const scenario of [
  { name: 'resume', resume: true, gateExit: 0 },
  { name: 'receipt failure', resume: true, gateExit: 7 },
  { name: 'ordinary', resume: false, gateExit: 0 },
]) {
  test(`真 CLI＋stub child 接線：${scenario.name}（只驗參數與順序）`, (t) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cowork-handoff-wiring-'))
    t.after(() => fs.rmSync(root, { recursive: true, force: true }))
    fs.mkdirSync(path.join(root, 'tools'))
    fs.mkdirSync(path.join(root, '.tmp/post-close'), { recursive: true })
    const oldWitness = '{"status":"BLOCKED","run_id":"old-run"}\n'
    const witnessPath = path.join(root, '.tmp/post-close/latest.json')
    fs.writeFileSync(witnessPath, oldWitness)
    fs.writeFileSync(path.join(root, 'episode-registry.json'), JSON.stringify(registry))
    for (const tool of ['check-production-receipt.mjs', 'check-post-close-witness.mjs', 'prepare-cowork-materials.mjs', 'build-cowork-brief.mjs']) {
      fs.writeFileSync(path.join(root, 'tools', tool),
        `console.log(JSON.stringify({tool:${JSON.stringify(tool)},args:process.argv.slice(2)}));\n` +
        `process.exit(${tool === 'build-cowork-brief.mjs' ? 0 : scenario.gateExit});\n`)
    }
    const child = spawnSync(process.execPath, [
      path.join(import.meta.dirname, 'run-cowork-handoff.mjs'),
      '--episode', 'ep52', '--phase', 'research', '--mode', 'prepare',
      ...(scenario.resume ? ['--resume-recording'] : []), '--podcast-dir', root,
    ], { encoding: 'utf8' })
    assert.equal(child.status, scenario.gateExit, child.stderr)
    const calls = child.stdout.split('\n').filter((line) => line.startsWith('{')).map((line) => JSON.parse(line))
    assert.deepEqual(calls[0], scenario.resume ? {
      tool: 'check-production-receipt.mjs', args: ['ep52', '--lane', 'recording', '--podcast-dir', root],
    } : {
      tool: 'check-post-close-witness.mjs', args: ['--episode', 'ep52', '--check', '--podcast-dir', root],
    })
    assert.equal(calls.length, scenario.gateExit ? 1 : 3)
    if (!scenario.gateExit) assert.deepEqual(calls[1], {
      tool: 'prepare-cowork-materials.mjs', args: ['--episode', 'ep52', '--write', '--podcast-dir', root],
    })
    if (!scenario.gateExit) assert.deepEqual(calls[2], {
      tool: 'build-cowork-brief.mjs', args: [
        '--episode', 'ep52', '--phase', 'research', ...(scenario.resume ? ['--resume-recording'] : []),
        '--write', '--podcast-dir', root,
      ],
    })
    assert.equal(fs.readFileSync(witnessPath, 'utf8'), oldWitness)
  })
}

test('經 symlink script path 啟動仍會執行 main，錯誤必須非零且有輸出', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cowork-handoff-symlink-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const link = path.join(root, 'run-cowork-handoff.mjs')
  fs.symlinkSync(path.join(import.meta.dirname, 'run-cowork-handoff.mjs'), link)
  const child = spawnSync(process.execPath, [link, '--definitely-unknown'], { encoding: 'utf8' })
  assert.notEqual(child.status, 0)
  assert.ok(`${child.stdout}${child.stderr}`.trim(), 'symlink invocation 不得靜默 exit')
  assert.match(child.stderr, /COWORK_HANDOFF_BLOCKED 未知參數/u)
})

// selection validation 的觸發條件是「Friday + research prepare + EP54 起」。
// 這裡逐條釘住四個邊界，因為每一條放寬都會讓 gate 變成別的東西：
// 放寬 slot_type → 週三也跑一份沒有母體的 report；放寬 mode → check 變成 writer；
// 放寬 phase → writing 重跑覆蓋已綁的 report；放寬集數 → 追溯 EP52 以前，違反 pilot 邊界。
const validationRegistry = {
  active_episode: 'ep54',
  episodes: {
    ep51: { slot_type: 'wed' },
    ep52: { slot_type: 'fri' },
    ep53: { slot_type: 'wed' },
    ep54: { slot_type: 'fri' },
    ep55: { slot_type: 'wed' },
    ep56: { slot_type: 'fri' },
  },
}

const planTools = (overrides) => buildCoworkHandoffPlan({
  registry: validationRegistry,
  episodeArg: 'ep54',
  phase: 'research',
  mode: 'prepare',
  ...overrides,
}).steps.map((step) => step.tool)

test('EP53 起週三正式供料先驗當日證據，再按整季課表準備本週進度', () => {
  const plan = buildCoworkHandoffPlan({
    registry: validationRegistry, episodeArg: 'ep53', phase: 'research', mode: 'prepare',
  })
  assert.deepEqual(plan.steps.map(step => step.tool), [
    'sync-tracking-universe.mjs', 'sync-tracking-universe.mjs',
    'check-post-close-witness.mjs', 'prepare-industry-map-week.mjs',
    'prepare-cowork-materials.mjs', 'build-cowork-brief.mjs',
  ])
  assert.deepEqual(plan.steps[3].args, ['--episode', 'ep53', '--prepare', '--write'])
  assert.ok(planTools({ episodeArg: 'ep55' }).includes('prepare-industry-map-week.mjs'))
})

test('課表自動準備不回填 pilot、週五、writing、check、recording 接續或 replay', () => {
  for (const overrides of [
    { episodeArg: 'ep51' }, { episodeArg: 'ep54' },
    { episodeArg: 'ep53', phase: 'writing' }, { episodeArg: 'ep53', mode: 'check' },
    { episodeArg: 'ep53', resumeRecording: true }, { episodeArg: 'ep53', replay: true },
  ]) assert.equal(planTools(overrides).includes('prepare-industry-map-week.mjs'), false)
})

for (const failure of ['check-post-close-witness.mjs', 'prepare-industry-map-week.mjs']) {
  test(`${failure} 不通過就停止供料，不能越過本週證據或課程進度`, () => {
    const plan = buildCoworkHandoffPlan({
      registry: validationRegistry, episodeArg: 'ep53', phase: 'research', mode: 'prepare',
    })
    const calls = []
    assert.throws(() => executeCoworkHandoffPlan({
      podcastDir: '/fixture/industry-handoff', plan,
      runner: (_bin, args) => {
        calls.push(args)
        return { status: path.basename(args[0]) === failure ? 7 : 0 }
      },
    }), error => error instanceof CoworkHandoffError && error.exitCode === 7)
    assert.equal(path.basename(calls.at(-1)[0]), failure)
    assert.equal(calls.some(args => path.basename(args[0]) === 'prepare-cowork-materials.mjs'), false)
    assert.ok(calls.at(-1).includes('--podcast-dir'))
  })
}

for (const existing of ['brief.research.json', 'staged/research-pack.md']) {
  test(`正式週三 prepare 遇到既有 ${existing}，任何 writer 前就保留已交接來源`, t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cowork-industry-consumed-'))
    t.after(() => fs.rmSync(root, { recursive: true, force: true }))
    const file = path.join(root, 'ep53/cowork', existing)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, 'existing bytes\n')
    const plan = buildCoworkHandoffPlan({
      registry: validationRegistry, episodeArg: 'ep53', phase: 'research', mode: 'prepare',
    })
    let calls = 0
    assert.throws(() => executeCoworkHandoffPlan({
      podcastDir: root, plan, runner: () => { calls++; return { status: 0 } },
    }), /已交接研究來源/u)
    assert.equal(calls, 0)
    assert.equal(fs.readFileSync(file, 'utf8'), 'existing bytes\n')
  })
}

for (const appearsAfter of ['check-post-close-witness.mjs', 'prepare-industry-map-week.mjs', 'prepare-cowork-materials.mjs']) {
test(`研究來源在 ${appearsAfter} 後出現，下一步 writer 前再次停止`, t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cowork-industry-recheck-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const plan = buildCoworkHandoffPlan({
    registry: validationRegistry, episodeArg: 'ep53', phase: 'research', mode: 'prepare',
  })
  const calls = []
  assert.throws(() => executeCoworkHandoffPlan({
    podcastDir: root, plan, runner: (_bin, args) => {
      calls.push(path.basename(args[0]))
      if (calls.at(-1) === appearsAfter) {
        fs.mkdirSync(path.join(root, 'ep53/cowork'), { recursive: true })
        fs.writeFileSync(path.join(root, 'ep53/cowork/brief.research.json'), 'consumed')
      }
      return { status: 0 }
    },
  }), /已交接研究來源/u)
  assert.equal(calls.at(-1), appearsAfter)
})
}

test('EP55 真 CLI＋stub children 確認未來週三七步接線與 podcast-dir（不抓未來資料）', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cowork-next-week-wiring-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.mkdirSync(path.join(root, 'tools'))
  fs.writeFileSync(path.join(root, 'episode-registry.json'), JSON.stringify(validationRegistry))
  const expected = ['sync-tracking-universe.mjs', 'sync-tracking-universe.mjs',
    'check-post-close-witness.mjs', 'prepare-industry-map-week.mjs',
    'prepare-cowork-materials.mjs', 'prepare-shared-research.mjs', 'build-cowork-brief.mjs']
  for (const tool of new Set(expected)) fs.writeFileSync(path.join(root, 'tools', tool),
    `console.log(JSON.stringify({tool:${JSON.stringify(tool)},args:process.argv.slice(2)}))\n`)
  const child = spawnSync(process.execPath, [path.join(import.meta.dirname, 'run-cowork-handoff.mjs'),
    '--episode', 'ep55', '--phase', 'research', '--mode', 'prepare', '--podcast-dir', root], { encoding: 'utf8' })
  assert.equal(child.status, 0, child.stderr)
  const calls = child.stdout.split('\n').filter(line => line.startsWith('{')).map(line => JSON.parse(line))
  assert.deepEqual(calls.map(call => call.tool), expected)
  assert.deepEqual(calls[3].args, ['--episode', 'ep55', '--prepare', '--write', '--podcast-dir', root])
  assert.deepEqual(calls[5].args, ['--episode', 'ep55', '--write', '--publish', '--podcast-dir', root])
  assert.match(child.stdout, /COWORK_HANDOFF_PREPARE_PASS ep55 phase=research steps=7/u)
})

test('EP54 Friday research prepare 在 build-cowork-brief 之前跑 selection-validation', () => {
  const plan = buildCoworkHandoffPlan({
    registry: validationRegistry,
    episodeArg: 'ep54',
    phase: 'research',
    mode: 'prepare',
  })
  assert.deepEqual(plan.steps.map((step) => step.tool), [
    'check-post-close-witness.mjs',
    'selection-validation.mjs',
    'prepare-cowork-materials.mjs',
    'build-cowork-brief.mjs',
  ])
  const validation = plan.steps[1]
  assert.deepEqual(validation.args, ['--episode', 'ep54', '--write'])
  // 順序不是裝飾：builder 會 BLOCK 在缺 report 上，report 必須先產出。
  assert.ok(
    plan.steps.findIndex((step) => step.tool === 'selection-validation.mjs') <
    plan.steps.findIndex((step) => step.tool === 'build-cowork-brief.mjs'),
  )
})

test('selection-validation 只掛 Friday research prepare，且 EP52 及更早不追溯', () => {
  assert.equal(planTools({ episodeArg: 'ep52' }).includes('selection-validation.mjs'), false)
  assert.equal(planTools({ episodeArg: 'ep53' }).includes('selection-validation.mjs'), false)
  assert.equal(planTools({ episodeArg: 'ep55' }).includes('selection-validation.mjs'), false)
  assert.equal(planTools({ phase: 'writing' }).includes('selection-validation.mjs'), false)
  assert.equal(planTools({ episodeArg: 'ep56' }).includes('selection-validation.mjs'), true)
  const check = buildCoworkHandoffPlan({
    registry: validationRegistry,
    episodeArg: 'ep54',
    phase: 'research',
    mode: 'check',
  })
  assert.equal(check.steps.some((step) => step.tool === 'selection-validation.mjs'), false)
})

test('resume-recording 的 Friday prepare 仍然重跑 selection-validation，不吃上次結果', () => {
  const plan = buildCoworkHandoffPlan({
    registry: validationRegistry,
    episodeArg: 'ep54',
    phase: 'research',
    mode: 'prepare',
    resumeRecording: true,
  })
  assert.deepEqual(plan.steps.map((step) => step.tool), [
    'check-production-receipt.mjs',
    'selection-validation.mjs',
    'prepare-cowork-materials.mjs',
    'build-cowork-brief.mjs',
  ])
})

test('executor 對 selection-validation 補 --podcast-dir，且它失敗時 builder 不執行', () => {
  const invoked = []
  const plan = buildCoworkHandoffPlan({
    registry: validationRegistry,
    episodeArg: 'ep54',
    phase: 'research',
    mode: 'prepare',
  })
  assert.throws(() => executeCoworkHandoffPlan({
    podcastDir: '/tmp/selection-validation-executor',
    plan,
    runner: (_bin, args) => {
      invoked.push(args)
      return { status: args.some((arg) => String(arg).endsWith('selection-validation.mjs')) ? 1 : 0 }
    },
  }), CoworkHandoffError)
  const last = invoked.at(-1)
  assert.ok(String(last[0]).endsWith('selection-validation.mjs'))
  assert.deepEqual(last.slice(1), [
    '--episode', 'ep54', '--write',
    '--podcast-dir', path.resolve('/tmp/selection-validation-executor'),
  ])
  assert.equal(invoked.some((args) => String(args[0]).endsWith('build-cowork-brief.mjs')), false)
})

// Friday writing prepare 的事件檔 producer：Cowork staged → Code promote → builder 綁 canonical。
// 順序是硬需求：builder 對缺 event_review_verdicts／event_forward_register 是 BLOCK，
// promote 排在後面就變成「先 BLOCK 再產出」。
test('EP54 Friday writing prepare 在 research staged 驗過後、build-cowork-brief 之前升格事件檔', () => {
  const plan = buildCoworkHandoffPlan({
    registry: validationRegistry, episodeArg: 'ep54', phase: 'writing', mode: 'prepare',
  })
  assert.deepEqual(plan.steps.map((step) => step.tool), [
    'check-cowork-staged.mjs',
    'promote-friday-events.mjs',
    'build-cowork-brief.mjs',
  ])
  assert.deepEqual(plan.steps[0].args, ['--episode', 'ep54', '--phase', 'research', '--check'])
  assert.deepEqual(plan.steps[1].args, ['--episode', 'ep54', '--write'])
  assert.ok(
    plan.steps.findIndex((step) => step.tool === 'promote-friday-events.mjs') <
    plan.steps.findIndex((step) => step.tool === 'build-cowork-brief.mjs'),
  )
})

test('promote-friday-events 只掛 Friday writing prepare，EP52 pilot 與週三不追溯，check／research 不掛', () => {
  const tools = (overrides) => planTools({ phase: 'writing', mode: 'prepare', ...overrides })
  assert.equal(tools({}).includes('promote-friday-events.mjs'), true)
  assert.equal(tools({ episodeArg: 'ep56' }).includes('promote-friday-events.mjs'), true)
  assert.equal(tools({ episodeArg: 'ep52' }).includes('promote-friday-events.mjs'), false)
  assert.equal(tools({ episodeArg: 'ep53' }).includes('promote-friday-events.mjs'), false)
  assert.equal(tools({ episodeArg: 'ep55' }).includes('promote-friday-events.mjs'), false)
  assert.equal(tools({ mode: 'check' }).includes('promote-friday-events.mjs'), false)
  assert.equal(planTools({ phase: 'research' }).includes('promote-friday-events.mjs'), false)
  assert.equal(tools({ resumeRecording: true }).includes('promote-friday-events.mjs'), true)
  assert.equal(tools({ replay: true }).includes('promote-friday-events.mjs'), true)
})

test('executor 對 promote-friday-events 補 --podcast-dir，且它失敗時 builder 不執行', () => {
  const invoked = []
  const plan = buildCoworkHandoffPlan({
    registry: validationRegistry, episodeArg: 'ep54', phase: 'writing', mode: 'prepare',
  })
  assert.throws(() => executeCoworkHandoffPlan({
    podcastDir: '/tmp/promote-friday-events-executor',
    plan,
    runner: (_bin, args) => {
      invoked.push(args)
      return { status: args.some((arg) => String(arg).endsWith('promote-friday-events.mjs')) ? 1 : 0 }
    },
  }), CoworkHandoffError)
  assert.equal(invoked.length, 2)
  const last = invoked.at(-1)
  assert.ok(String(last[0]).endsWith('promote-friday-events.mjs'))
  assert.deepEqual(last.slice(1), [
    '--episode', 'ep54', '--write',
    '--podcast-dir', path.resolve('/tmp/promote-friday-events-executor'),
  ])
  assert.equal(invoked.some((args) => String(args[0]).endsWith('build-cowork-brief.mjs')), false)
})

// Replay planning uses explicit mode; real isolated CLI, source receipts and
// guard contention are exercised in check-replay-isolation.test.mjs.
test('replay research plan replaces witness and propagates flag to material + brief writers', () => {
  const plan = buildCoworkHandoffPlan({ registry, episodeArg: 'ep52', phase: 'research', mode: 'prepare', replay: true })
  assert.deepEqual(plan.steps.map(s => s.tool), ['check-replay-isolation.mjs', 'prepare-cowork-materials.mjs', 'build-cowork-brief.mjs'])
  for (const step of plan.steps.slice(1)) assert.ok(step.args.includes('--replay'))
})
test('replay writing rechecks research before building writing contract', () => {
  const plan = buildCoworkHandoffPlan({ registry, episodeArg: 'ep52', phase: 'writing', mode: 'prepare', replay: true })
  assert.deepEqual(plan.steps.map(s => s.tool), ['check-cowork-staged.mjs', 'build-cowork-brief.mjs'])
  assert.ok(plan.steps.at(-1).args.includes('--replay'))
})
test('replay cannot combine recording resume authority', () => {
  assert.throws(() => buildCoworkHandoffPlan({ registry, episodeArg: 'ep52', phase: 'research', mode: 'prepare', replay: true, resumeRecording: true }), /不得混用/)
})
test('real production CLI rejects replay before running steps', () => {
  const child = spawnSync(process.execPath, [
    path.join(import.meta.dirname, 'run-cowork-handoff.mjs'), '--episode', 'ep53',
    '--phase', 'research', '--mode', 'check', '--podcast-dir', path.resolve(import.meta.dirname, '..'), '--replay',
  ], { encoding: 'utf8' })
  assert.equal(child.status, 2, child.stderr)
  assert.match(child.stderr, /REPLAY_ROOT_OUTSIDE_DEDICATED_LAYOUT/)
})
test('dedicated root without replay flag refuses before opening registry or spawning child', t => {
  const base = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'replay-runner-'))
  t.after(() => fs.rmSync(base, { recursive: true, force: true }))
  const root = path.join(base, '.tmp/friday-replay-test/docs/self-media/podcast')
  fs.mkdirSync(root, { recursive: true })
  const child = spawnSync(process.execPath, [
    path.join(import.meta.dirname, 'run-cowork-handoff.mjs'), '--episode', 'ep52',
    '--phase', 'research', '--mode', 'prepare', '--podcast-dir', root,
  ], { encoding: 'utf8' })
  assert.equal(child.status, 2)
  assert.match(child.stderr, /REPLAY_FLAG_REQUIRED/)
})

test('consumer 入口（research check、writing prepare／check）不排 sync-tracking-universe：canonical 同步只屬 Mac 的 research prepare', () => {
  // Cowork VM 只掛 podcast 資料夾，sync 讀的 ../../podcast/ 不在掛載內；consumer plan 若排進 sync 就是把 VM 推去讀掛載外。
  for (const [phase, mode] of [['research', 'check'], ['writing', 'prepare'], ['writing', 'check']]) {
    const plan = buildCoworkHandoffPlan({ registry, episodeArg: 'ep51', phase, mode })
    assert.equal(plan.steps.some((step) => step.tool === 'sync-tracking-universe.mjs'), false, `${phase}/${mode}`)
  }
  const producer = buildCoworkHandoffPlan({ registry, episodeArg: 'ep51', phase: 'research', mode: 'prepare' })
  assert.deepEqual(
    producer.steps.filter((step) => step.tool === 'sync-tracking-universe.mjs').map((step) => step.args),
    [['--write'], ['--check']],
  )
})
