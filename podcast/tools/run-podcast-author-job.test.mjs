import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawn } from 'node:child_process'

import {
  runAuthorJob, runAuthorChild, resolveAuthorWindow, pendingCodeRejection,
  AUTHOR_SCHEMA_VERSION, DEFAULT_TRANSACTION_MARKER,
} from './run-podcast-author-job.mjs'
import { inspectCoworkHandoff } from './run-cowork-handoff.mjs'
import { acquireGuard, releaseGuard } from './cowork-session-guard.mjs'
import { deliveryInputs } from './run-podcast-delivery-job.mjs'
import { FRIDAY_EVENT_FILES } from './promote-friday-events.mjs'

const FRI = '2026-09-18'
const WED = '2026-09-16'
const WED_NEXT = '2026-09-23'
const at = iso => new Date(iso)
const digest = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex')
const SELF_REVIEW_FENCE = '```cowork-self-review\n{"schema_version":"cowork-self-review/1"}\n```'

// 小 fixture：只鋪 job 真的會讀寫的路徑，不複製 repo。
function fixture(t, { ep = 'ep56', slot = 'fri', date = FRI } = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'author-job-')))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const write = (p, value) => {
    fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true })
    fs.writeFileSync(path.join(root, p), typeof value === 'string' ? value : `${JSON.stringify(value, null, 2)}\n`)
  }
  write('tools/episode-types.json', fs.readFileSync(path.join(import.meta.dirname, 'episode-types.json'), 'utf8'))
  write('episode-registry.json', {
    schema_version: 1, active_episode: ep,
    episodes: { [ep]: { episode: Number(ep.slice(2)), air_date: date, weekday: slot, slot_type: slot, status: 'in_production', previous_published_episode: 'ep54', exception: null } },
  })
  fs.mkdirSync(path.join(root, ep, 'cowork/staged'), { recursive: true })
  fs.mkdirSync(path.join(root, 'scripts'), { recursive: true })
  write('scripts/launch-claude.sh', '#!/bin/bash\nexit 0\n')

  const rel = name => `${ep}/cowork/staged/${name}`
  const stage = {
    raw: () => { for (const phase of ['research']) write(`${ep}/cowork/brief.${phase}.json`, { required_inputs: [], optional_inputs: [] }) },
    research: () => {
      write(rel('research-pack.md'), 'research body\n')
      if (slot !== 'wed') for (const name of FRIDAY_EVENT_FILES) write(rel(name), { events: [] })
    },
    writingBrief: () => write(`${ep}/cowork/brief.writing.json`, { required_inputs: [], optional_inputs: [] }),
    script: () => { write(rel('broadcast-script.md'), 'script body\n'); write(rel('title-and-description.md'), 'title body\n') },
    selfReview: () => write(`${ep}/cowork/review.md`, `# review\n\n${SELF_REVIEW_FENCE}\n`),
  }
  const has = p => fs.existsSync(path.join(root, p))

  // 狀態從真實檔案推導（與 inspectCoworkHandoff 同一階梯），所以「child 沒寫兩事件檔」
  // 在測試裡真的會走不過研究關，不是靠回傳值擺出來的。
  const inspect = () => {
    if (has(`${ep}/cowork/recording-completed.json`)) return { state: 'RECORDED_PROTECTED', next_action: 'recorded' }
    if (!has(`${ep}/cowork/brief.research.json`)) return { state: 'INPUT_BLOCKED', errors: ['no raw'], next_action: 'wait raw' }
    if (!has(rel('research-pack.md')) || (slot !== 'wed' && FRIDAY_EVENT_FILES.some(n => !has(rel(n))))) {
      return { state: 'RESEARCH_REQUIRED' }
    }
    if (!has(`${ep}/cowork/brief.writing.json`)) return { state: 'WRITING_PREPARE_REQUIRED' }
    if (!has(rel('broadcast-script.md')) || !has(rel('title-and-description.md'))) return { state: 'WRITING_REQUIRED' }
    const review = has(`${ep}/cowork/review.md`) ? fs.readFileSync(path.join(root, ep, 'cowork/review.md'), 'utf8') : ''
    if (!review.includes('```cowork-self-review')) return { state: 'WRITING_REVIEW_REQUIRED', errors: ['缺當版自審'] }
    return { state: 'SELF_REVIEWED_DRAFT' }
  }

  const activity = { models: [], handoffs: 0, lockHeldDuringModel: [], groupGone: true, childCode: 0, skipEvents: false, skipSelfReview: false }
  const runner = async (file, args, options) => {
    assert.equal(file, '/bin/bash')
    activity.models.push(path.basename(args.at(-1)))
    activity.lockHeldDuringModel.push(fs.existsSync(path.join(root, ep, 'cowork/.session-lock/owner')))
    const brief = fs.readFileSync(args.at(-1), 'utf8')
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
  const handoff = async () => { activity.handoffs++; stage.writingBrief(); return { code: activity.handoffCode ?? 0 } }

  const options = {
    podcastDir: root, workspaceRoot: root, now: at(`${date}T16:30:00+08:00`),
    inspect, runner, handoff, reconcile: () => {}, cardsProtected: false,
  }
  return { root, ep, write, has, rel, stage, inspect, activity, options }
}

const stateOf = f => JSON.parse(fs.readFileSync(path.join(f.root, `data/author-jobs/${f.ep}/latest.json`), 'utf8'))
const marker = f => path.join(f.root, f.ep, DEFAULT_TRANSACTION_MARKER)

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
  const result = await runAuthorJob({ ...f.options, now: at(`${WED_NEXT}T16:30:00+08:00`) })
  assert.equal(result.status, 'SELF_REVIEWED_DRAFT', result.error)
  assert.deepEqual(f.activity.models.map(name => name.includes('research')), [true, false])
  assert.equal(f.has(f.rel(FRIDAY_EVENT_FILES[0])), false)
  assert.equal(f.has(f.rel(FRIDAY_EVENT_FILES[1])), false)
  assert.equal(result.output.staged['research-pack.md'] !== null, true)
  assert.equal(Object.hasOwn(result.output.staged, FRIDAY_EVENT_FILES[0]), false)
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
  assert.deepEqual(fs.readFileSync(path.join(f.root, 'episode-registry.json')), registryBefore)
})

test('兩事件檔缺：研究輪不過真階梯，回 RESEARCH_REPAIR_REQUIRED，不宣稱成功、marker 留著', async t => {
  const f = fixture(t)
  f.stage.raw()
  f.activity.skipEvents = true
  const result = await runAuthorJob(f.options)
  assert.equal(result.status, 'RESEARCH_REPAIR_REQUIRED')
  assert.equal(f.activity.models.length, 1)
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
    schema_version: AUTHOR_SCHEMA_VERSION, episode: f.ep, window: '16:30', status: 'AUTHORING',
    attempt: 1, model_calls: 1, child: { pid: deadPgid, pgid: deadPgid },
  }))
  const result = await runAuthorJob({ ...f.options, now: at(`${FRI}T16:50:00+08:00`) })
  assert.equal(result.status, 'AUTHOR_INTERRUPTED')
  assert.equal(f.activity.models.length, 0)
  assert.match(result.next_action, /不自動接管/u)
  // 下一個 window 才重新開一輪。
  const next = await runAuthorJob({ ...f.options, now: at(`${FRI}T18:30:00+08:00`) })
  assert.equal(next.status, 'SELF_REVIEWED_DRAFT', next.error)
  assert.equal(f.activity.models.length, 2)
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
