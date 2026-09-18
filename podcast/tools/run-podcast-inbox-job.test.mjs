import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'

import { runInboxJob, resolveInboxTransaction, mergeReviewMarkdown, INBOX_TRANSACTION_MARKER } from './run-podcast-inbox-job.mjs'
import { checkCoworkStaged, checkStagedContent } from './check-cowork-staged.mjs'
import { inspectCoworkHandoff } from './run-cowork-handoff.mjs'
import { captureForbiddenPathBaseline } from './build-cowork-brief.mjs'
import { validateCoworkSelfReview } from './lib/cowork-editorial-review.mjs'

const sha = text => crypto.createHash('sha256').update(typeof text === 'string' ? Buffer.from(text, 'utf8') : text).digest('hex')
const okBrief = () => ({ ok: true, errors: [] })
const RESEARCH = '# 資料截點\n2026-09-16(Wed) 收盤。\n\n# 主張\n載板這週先看南電。\n'
const SCRIPT = '# 第一段 大盤週報\n大家好，歡迎收聽韭菜之聲，我是奎叔。本週大盤先看量能，再看族群。\n\n# 第二段 追蹤名單\n每週對帳單先講欣興這一檔的進度。\n\n# 第三段 持倉\n這週持倉沒有動作。'
const TITLE = '## 推薦標題\nEP.55｜測試標題\n\n## 節目描述\n觀察市場。\n'
let counter = 0
const newId = () => `20260916T0${String(80000 + (counter += 1)).padStart(5, '0')}Z-req${String(counter).padStart(3, '0')}`

function fixture(t, { ep = 'ep55', slot = 'wed', withWriting = false, date: dateOverride = null } = {}) {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'inbox-job-'))
  const root = fs.realpathSync(temporary)
  t.after(() => fs.rmSync(temporary, { recursive: true, force: true }))
  const date = dateOverride ?? (slot === 'wed' ? '2026-09-16' : '2026-09-18')
  const n = Number(ep.slice(2))
  const write = (p, value) => { fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true }); fs.writeFileSync(path.join(root, p), typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value)) }
  const read = p => fs.readFileSync(path.join(root, p))
  const exists = p => { try { fs.lstatSync(path.join(root, p)); return true } catch { return false } }
  write('tools/episode-types.json', fs.readFileSync(path.join(import.meta.dirname, 'episode-types.json'), 'utf8'))
  write('episode-registry.json', { schema_version: 1, active_episode: ep, episodes: { [ep]: { episode: n, air_date: date, weekday: slot, slot_type: slot, status: 'in_production', previous_published_episode: 'ep53', exception: null } } })
  fs.mkdirSync(path.join(root, ep, 'cowork'), { recursive: true })
  const brief = phase => ({
    schema_version: 'cowork-brief/v1', episode: ep, episode_number: n, phase, slot_type: slot, air_date: date, required_inputs: [],
    guardrails: { forbidden_paths: [`${ep}/draft.md`], forbidden_path_baseline: captureForbiddenPathBaseline(root, [`${ep}/draft.md`]) },
    output_contract: phase === 'research'
      ? { staged_path: `${ep}/cowork/staged/research-pack.md`, format: 'markdown', direct_canonical_write: false, required_sections: ['資料截點', '主張'] }
      : { staged_path: `${ep}/cowork/staged/broadcast-script.md`, title_and_description_path: `${ep}/cowork/staged/title-and-description.md`, format: 'markdown', direct_canonical_write: false, required_sections: ['第 1 段', '第 2 段', '第 3 段'] },
  })
  write(`${ep}/cowork/brief.research.json`, brief('research'))
  if (withWriting) { write(`${ep}/cowork/staged/research-pack.md`, RESEARCH); write(`${ep}/cowork/brief.writing.json`, brief('writing')) }
  const activity = { prepare: 0, prepareLockedDuringCall: [], prepareCode: 0 }
  const stagedChecker = o => checkCoworkStaged({ ...o, briefChecker: okBrief })
  const options = {
    podcastDir: root, now: new Date(`${date}T17:00:00+08:00`), reconcile: () => {},
    inspect: o => inspectCoworkHandoff({ ...o, briefChecker: okBrief, stagedChecker }),
    stagedChecker,
    prepare: async ({ root: r, episode, logFile }) => {
      activity.prepare += 1
      activity.prepareLockedDuringCall.push(exists(`${episode}/cowork/.session-lock`))
      fs.appendFileSync(logFile, 'fixture prepare\n')
      if (activity.prepareCode === 0) fs.writeFileSync(path.join(r, episode, 'cowork/brief.writing.json'), JSON.stringify(brief('writing')))
      return { code: activity.prepareCode }
    },
  }
  const status = () => JSON.parse(read(`${ep}/cowork/inbox-status.json`))
  const drop = (envelope, id = newId()) => { write(`${ep}/cowork/inbox/${id}.json`, typeof envelope === 'string' ? envelope : JSON.stringify(envelope)); return id }
  const researchEnvelope = (over = {}) => ({
    schema_version: 'cowork-inbox/1', request_id: 'unused', episode: ep, air_date: date, phase: 'research',
    brief_sha256: sha(read(`${ep}/cowork/brief.research.json`)), prior_adopted: { 'research-pack.md': exists(`${ep}/cowork/staged/research-pack.md`) ? sha(read(`${ep}/cowork/staged/research-pack.md`)) : null },
    files: { 'research-pack.md': RESEARCH }, ...over,
  })
  const selfReview = ({ script = SCRIPT, title = TITLE, research = RESEARCH, extra = {} } = {}) => ({
    schema_version: 'cowork-self-review/1', episode: ep, reviewed_at: `${date}T08:00:00Z`,
    sources: { research: { sha256: sha(research) }, script: { sha256: sha(script) }, title: { sha256: sha(title) } },
    answers: Object.fromEntries(['promise', 'sequence', 'listener', 'delivery'].map(k => [k, { answer: '格式測試，非內容評分', anchor: '大家好' }])),
    lessons: { applied: [], next_check: '驗 inbox 合併不破壞自審' }, blocking_findings: [], ...extra,
  })
  const writingEnvelope = (over = {}) => ({
    schema_version: 'cowork-inbox/1', request_id: 'unused', episode: ep, air_date: date, phase: 'writing',
    brief_sha256: sha(read(`${ep}/cowork/brief.writing.json`)),
    prior_adopted: Object.fromEntries(['broadcast-script.md', 'title-and-description.md'].map(name => [name, exists(`${ep}/cowork/staged/${name}`) ? sha(read(`${ep}/cowork/staged/${name}`)) : null])),
    files: { 'broadcast-script.md': SCRIPT, 'title-and-description.md': TITLE }, self_review: selfReview(),
    review_append: '稿錄回看：上集 `EP53` 直接進盤。採用理由：無。缺件：無。', ...over,
  })
  return { root, ep, date, write, read, exists, options, activity, status, drop, researchEnvelope, writingEnvelope, selfReview, brief }
}

test('非本日／非 15–23／錄完：SKIPPED，不讀 inbox、不寫 status、不改歷史', async t => {
  const f = fixture(t)
  f.drop(f.researchEnvelope())
  for (const now of [new Date('2026-09-15T17:00:00+08:00'), new Date('2026-09-16T14:59:00+08:00'), new Date('2026-09-16T23:00:00+08:00')]) {
    const result = await runInboxJob({ ...f.options, now })
    assert.equal(result.status, 'SKIPPED'); assert.equal(result.blocks_consumers, false)
  }
  f.write(`${f.ep}/cowork/recording-completed.json`, { schema_version: 'host-recording-completed/v1', episode: f.ep, air_date: f.date, source: 'direct-user-message', owner_words: '錄完了', observed_at: `${f.date}T08:30:00Z` })
  const recorded = await runInboxJob(f.options)
  assert.equal(recorded.status, 'SKIPPED'); assert.equal(recorded.handoff_state, 'RECORDED_PROTECTED')
  assert.equal(f.exists(`${f.ep}/cowork/inbox-status.json`), false)
  assert.equal(f.exists(`${f.ep}/cowork/staged/research-pack.md`), false)
})

test('沒有 inbox 也寫 status：真 inspect 狀態、brief SHA、adopted、可直接填的 envelope_template', async t => {
  const f = fixture(t)
  const result = await runInboxJob(f.options)
  assert.equal(result.status, 'INBOX_IDLE'); assert.equal(result.blocks_consumers, false)
  const s = f.status()
  assert.equal(s.handoff_state, 'RESEARCH_REQUIRED'); assert.equal(s.next_phase, 'research')
  assert.equal(s.brief_sha256.research, sha(f.read(`${f.ep}/cowork/brief.research.json`))); assert.equal(s.brief_sha256.writing, null)
  assert.deepEqual(s.envelope_template.prior_adopted, { 'research-pack.md': null })
  assert.equal(s.envelope_template.brief_sha256, s.brief_sha256.research)
  assert.deepEqual(Object.keys(s.envelope_template.files), ['research-pack.md'])
  assert.match(s.next_action, /prior_adopted 與 brief_sha256 一律抄本檔/u)
})

test('inbox 採用明示以 Cowork actor 取鎖，避免預設 code 繞過角色 gate', async t => {
  const f = fixture(t)
  const calls = []
  const id = f.drop(f.researchEnvelope())
  const result = await runInboxJob({
    ...f.options,
    acquire: options => { calls.push(options); return { token: 'inbox-cowork-token' } },
    release: () => {},
  })
  assert.equal(result.status, 'ACCEPTED', JSON.stringify(result.requests))
  assert.equal(calls.length, 1)
  assert.equal(calls[0].actor, 'cowork')
  assert.equal(JSON.parse(f.read(f.ep + '/cowork/inbox-receipts/' + id + '/result.json')).verdict, 'ACCEPTED')
})

test('research 採用：bytes 原樣（無尾換行也不補）、收據、marker 消失、guard 內自動 writing prepare、下一階段 template', async t => {
  const f = fixture(t)
  const research = RESEARCH.replace(/\n$/u, '')
  const id = f.drop(f.researchEnvelope({ files: { 'research-pack.md': research } }))
  const result = await runInboxJob(f.options)
  assert.equal(result.status, 'ACCEPTED', JSON.stringify(result.requests))
  assert.ok(f.read(`${f.ep}/cowork/staged/research-pack.md`).equals(Buffer.from(research, 'utf8')))
  assert.equal(f.exists(`${f.ep}/cowork/${INBOX_TRANSACTION_MARKER}`), false)
  assert.equal(f.exists(`${f.ep}/cowork/.session-lock`), false)
  assert.deepEqual(f.activity.prepareLockedDuringCall, [true])
  const receipt = JSON.parse(f.read(`${f.ep}/cowork/inbox-receipts/${id}/result.json`))
  assert.equal(receipt.verdict, 'ACCEPTED'); assert.equal(receipt.targets[0].after_sha256, sha(research))
  assert.ok(f.read(receipt.targets[0].copy).equals(Buffer.from(research, 'utf8')))
  const stages = JSON.parse(f.read(`${f.ep}/cowork/inbox-receipts/${id}/journal.json`)).map(s => s.stage)
  assert.deepEqual(stages, ['RECEIVED', 'PREFLIGHT_PASS', 'GUARD_ACQUIRED', 'MARKER_WRITTEN', 'ADOPTED', 'POSTCHECK_PASS', 'WRITING_PREPARED'])
  const s = f.status()
  assert.equal(s.handoff_state, 'WRITING_REQUIRED'); assert.equal(s.next_phase, 'writing')
  assert.equal(s.writing_prepare.pending, false)
  assert.equal(s.envelope_template.brief_sha256, sha(f.read(`${f.ep}/cowork/brief.writing.json`)))
  assert.deepEqual(s.envelope_template.prior_adopted, { 'broadcast-script.md': null, 'title-and-description.md': null })
  assert.equal(s.envelope_template.self_review.sources.research.sha256, sha(research))
  // 同 ID 第二 tick 不重採；同 ID 改 bytes 是 REQUEST_ID_REUSED
  const again = await runInboxJob(f.options)
  assert.equal(again.status, 'INBOX_IDLE'); assert.equal(f.activity.prepare, 1)
  f.write(`${f.ep}/cowork/inbox/${id}.json`, JSON.stringify(f.researchEnvelope({ files: { 'research-pack.md': `${RESEARCH}\n改了` } })))
  const reused = await runInboxJob(f.options)
  assert.equal(reused.status, 'INBOX_IDLE')
  assert.equal(reused.requests[0].verdict, 'REQUEST_ID_REUSED')
  assert.ok(f.read(`${f.ep}/cowork/staged/research-pack.md`).equals(Buffer.from(research, 'utf8')))
})

test('writing prepare 失敗：research 仍算採用、不假造成功、有界自動重試、超過上限停', async t => {
  const f = fixture(t)
  f.activity.prepareCode = 1
  f.drop(f.researchEnvelope())
  const first = await runInboxJob(f.options)
  assert.equal(first.status, 'WRITING_PREPARE_FAILED'); assert.equal(first.blocks_consumers, false)
  assert.equal(f.exists(`${f.ep}/cowork/.session-lock`), false)
  assert.equal(f.status().writing_prepare.attempts, 1); assert.equal(f.status().writing_prepare.pending, true)
  assert.match(f.status().next_action, /writing prepare 失敗/u)
  assert.equal(f.exists(`${f.ep}/cowork/brief.writing.json`), false)
  assert.equal((await runInboxJob(f.options)).status, 'WRITING_PREPARE_FAILED')
  f.activity.prepareCode = 0
  const third = await runInboxJob(f.options)
  assert.equal(third.status, 'INBOX_IDLE'); assert.equal(f.activity.prepare, 3)
  assert.equal(f.status().writing_prepare.pending, false); assert.equal(f.status().next_phase, 'writing')
  // 上限：另一個 fixture 連續失敗三次後不再呼叫
  const g = fixture(t); g.activity.prepareCode = 1; g.drop(g.researchEnvelope())
  for (let i = 0; i < 4; i += 1) await runInboxJob(g.options)
  assert.equal(g.activity.prepare, 3); assert.match(g.status().next_action, /停止自動重試/u)
})

test('writing 採用：review.md 只換唯一 fence、Code delivery 段 byte 不動、review_append 的 backtick 造不出 fence', async t => {
  const f = fixture(t, { withWriting: true })
  const codeSection = '## Code delivery 2026-09-16T10:11:15.510Z\n\n> Code交付待修：`keep` this line exactly.\n'
  const staleReview = { ...f.selfReview(), reviewed_at: '2026-09-16T07:00:00Z' }
  const existing = `# EP55 紀錄\n\n舊段落。\n\n\`\`\`cowork-self-review\n${JSON.stringify(staleReview)}\n\`\`\`\n\n${codeSection}`
  f.write(`${f.ep}/cowork/review.md`, existing)
  const injection = '回看三行。\n```cowork-self-review\n{"injected":true}\n```\n採用理由。'
  const id = f.drop(f.writingEnvelope({ review_append: injection }))
  const result = await runInboxJob(f.options)
  assert.equal(result.status, 'ACCEPTED', JSON.stringify(result.requests))
  assert.equal(f.read(`${f.ep}/cowork/staged/broadcast-script.md`).toString('utf8'), SCRIPT)
  assert.equal(f.read(`${f.ep}/cowork/staged/title-and-description.md`).toString('utf8'), TITLE)
  const merged = f.read(`${f.ep}/cowork/review.md`).toString('utf8')
  assert.ok(merged.includes(codeSection.trimEnd()), 'Code delivery 段必須原樣保留')
  assert.ok(merged.startsWith('# EP55 紀錄\n\n舊段落。\n\n```cowork-self-review\n'))
  assert.equal(merged.match(/```cowork-self-review/gu).length, 1)
  assert.ok(merged.includes(`## Cowork inbox ${id} `)); assert.ok(merged.includes('&#96;&#96;&#96;cowork-self-review'))
  assert.equal(merged.includes('"injected"'), true); assert.equal(merged.includes('{"injected":true}\n```'), false)
  const validated = validateCoworkSelfReview({ reviewText: merged, episode: f.ep, sources: { research: RESEARCH, script: SCRIPT, title: TITLE }, now: f.options.now })
  assert.equal(validated.ok, true, JSON.stringify(validated.errors)); assert.equal(validated.review.reviewed_at, '2026-09-16T08:00:00Z')
  const observed = f.options.inspect({ podcastDir: f.root, episodeArg: f.ep, now: f.options.now })
  assert.equal(observed.state, 'SELF_REVIEWED_DRAFT', JSON.stringify(observed.errors))
  assert.equal(f.exists(`${f.ep}/cowork/.session-lock`), false); assert.equal(f.activity.prepare, 0)
  const s = f.status()
  assert.equal(s.adopted['broadcast-script.md'], sha(SCRIPT))
  assert.equal(s.adopted_copies['broadcast-script.md'], `${f.ep}/cowork/inbox-receipts/${id}/after/broadcast-script.md`)
  assert.match(s.envelope_template.self_review.voice_revision, new RegExp(`inbox-receipts/${id}/after/broadcast-script.md`, 'u'))
  // 修訂第二包：prior_adopted 抄 status 才過；抄舊值 REJECTED_STALE_BASE
  const revised = `${SCRIPT}\n補一句收尾。`
  const stale = f.drop(f.writingEnvelope({ prior_adopted: { 'broadcast-script.md': null, 'title-and-description.md': null }, files: { 'broadcast-script.md': revised, 'title-and-description.md': TITLE }, self_review: f.selfReview({ script: revised }) }))
  const staleResult = await runInboxJob(f.options)
  assert.equal(staleResult.requests.find(r => r.request_id === stale).verdict, 'REJECTED_STALE_BASE')
  assert.equal(f.read(`${f.ep}/cowork/staged/broadcast-script.md`).toString('utf8'), SCRIPT)
  f.drop(f.writingEnvelope({ prior_adopted: { 'broadcast-script.md': s.adopted['broadcast-script.md'], 'title-and-description.md': s.adopted['title-and-description.md'] }, files: { 'broadcast-script.md': revised, 'title-and-description.md': TITLE }, self_review: f.selfReview({ script: revised }) }))
  assert.equal((await runInboxJob(f.options)).status, 'ACCEPTED')
  assert.equal(f.read(`${f.ep}/cowork/staged/broadcast-script.md`).toString('utf8'), revised)
  assert.equal(f.read(`${f.ep}/cowork/review.md`).toString('utf8').match(/```cowork-self-review/gu).length, 1)
})

test('拒絕表：每列一個負例，全部不碰 staged、不取 guard、terminal 不重讀', async t => {
  const f = fixture(t, { withWriting: true })
  const researchSha = sha(RESEARCH)
  const cases = [
    ['REJECTED_SHAPE', f.writingEnvelope({ schema_version: 'cowork-inbox/0' })],
    ['REJECTED_SHAPE', f.writingEnvelope({ self_review: JSON.stringify(f.selfReview()) })],
    ['REJECTED_NOT_DUE', f.writingEnvelope({ air_date: '2026-09-18' })],
    ['REJECTED_NOT_DUE', f.writingEnvelope({ episode: 'ep56' })],
    ['REJECTED_STALE_BRIEF', f.writingEnvelope({ brief_sha256: 'a'.repeat(64) })],
    ['REJECTED_STALE_BASE', f.writingEnvelope({ prior_adopted: { 'broadcast-script.md': null } })],
    ['REJECTED_FILE_SET', f.writingEnvelope({ files: { 'broadcast-script.md': SCRIPT, 'title-and-description.md': TITLE, 'apple-ai-opener-sources.md': 'extra' } })],
    ['REJECTED_FILE_SET', f.writingEnvelope({ files: { 'broadcast-script.md': SCRIPT } })],
    ['REJECTED_FILE_SET', f.writingEnvelope({ files: { '../broadcast-script.md': SCRIPT, 'title-and-description.md': TITLE } })],
    ['REJECTED_CONTENT', f.writingEnvelope({ files: { 'broadcast-script.md': `﻿${SCRIPT}`, 'title-and-description.md': TITLE } })],
    ['REJECTED_CONTENT', f.writingEnvelope({ files: { 'broadcast-script.md': '   ', 'title-and-description.md': TITLE } })],
    ['REJECTED_CONTENT', f.writingEnvelope({ self_review: f.selfReview({ extra: { note: '```cowork-self-review' } }) })],
    ['REJECTED_PHASE_STATE', f.researchEnvelope({ prior_adopted: { 'research-pack.md': researchSha } })],
    ['REJECTED_PREFLIGHT', f.writingEnvelope({ files: { 'broadcast-script.md': SCRIPT.replace('# 第二段 追蹤名單', '# 第二段 別的'), 'title-and-description.md': TITLE }, self_review: f.selfReview({ script: SCRIPT.replace('# 第二段 追蹤名單', '# 第二段 別的') }) })],
    ['REJECTED_PREFLIGHT', f.writingEnvelope({ self_review: f.selfReview({ script: `${SCRIPT}x` }) })],
    ['REJECTED_PREFLIGHT', f.writingEnvelope({ files: { 'broadcast-script.md': SCRIPT.replace('本週大盤', '**本週大盤**'), 'title-and-description.md': TITLE }, self_review: f.selfReview({ script: SCRIPT.replace('本週大盤', '**本週大盤**') }) })],
  ]
  let acquisitions = 0
  const options = { ...f.options, acquire: () => { acquisitions += 1; throw Error('BUSY test') }, maxConsume: 100 }
  const ids = cases.map(([, envelope]) => f.drop(envelope))
  const result = await runInboxJob(options)
  assert.equal(result.status, 'REJECTED')
  for (const [index, [verdict]] of cases.entries()) {
    const entry = result.requests.find(r => r.request_id === ids[index])
    assert.equal(entry?.verdict, verdict, `case ${index}: ${JSON.stringify(entry)}`)
    assert.ok(entry.errors.length && entry.errors.every(e => typeof e === 'string' && e.trim()), `case ${index} errors 要能讓 Cowork 修稿`)
    assert.equal(JSON.parse(f.read(`${f.ep}/cowork/inbox-receipts/${ids[index]}/result.json`)).verdict, verdict)
  }
  assert.equal(acquisitions, 0)
  assert.equal(f.exists(`${f.ep}/cowork/staged/broadcast-script.md`), false); assert.equal(f.exists(`${f.ep}/cowork/review.md`), false)
  assert.equal(f.exists(`${f.ep}/cowork/${INBOX_TRANSACTION_MARKER}`), false)
  const preflight = result.requests.find(r => r.request_id === ids[14])
  assert.match(preflight.errors.join('\n'), /sources\.script\.sha256 過時或不符/u)
  const second = await runInboxJob(options)
  assert.equal(second.status, 'INBOX_IDLE'); assert.equal(second.requests.length, 0)
})

test('preflight == postcheck：同一份壞稿，字串判斷與寫入後的磁碟判斷錯誤陣列 deep-equal（三種壞法）', async t => {
  const f = fixture(t, { withWriting: true })
  const brief = JSON.parse(f.read(`${f.ep}/cowork/brief.writing.json`))
  const variants = [
    { script: SCRIPT.replace('# 第二段 追蹤名單', '# 第二段 別的'), title: TITLE },
    { script: SCRIPT, title: TITLE, review: f.selfReview({ script: `${SCRIPT}x` }) },
    { script: SCRIPT.replace('本週大盤', '**本週大盤**'), title: TITLE.replace('推薦標題', '推薦標') },
  ]
  for (const [index, variant] of variants.entries()) {
    const review = variant.review ?? f.selfReview({ script: variant.script, title: variant.title })
    const reviewText = mergeReviewMarkdown({ existing: '', episode: f.ep, selfReview: review, reviewAppend: '回看', requestId: `20260916T090000Z-eq${index}`, observedAt: 'now' })
    const preflight = checkStagedContent({ root: f.root, brief, phase: 'writing', research: RESEARCH, script: variant.script, title: variant.title, reviewText, now: f.options.now })
    f.write(`${f.ep}/cowork/staged/broadcast-script.md`, variant.script); f.write(`${f.ep}/cowork/staged/title-and-description.md`, variant.title); f.write(`${f.ep}/cowork/review.md`, reviewText)
    const postcheck = checkCoworkStaged({ podcastDir: f.root, episodeArg: f.ep, phase: 'writing', briefChecker: okBrief, now: f.options.now })
    assert.ok(preflight.errors.length > 0, `variant ${index} 必須紅`)
    assert.deepEqual(postcheck.errors, preflight.errors, `variant ${index}`)
    assert.equal(postcheck.ok, false)
  }
})

test('inbox 路徑防護：symlink inbox 目錄 INBOX_UNSAFE；symlink／子目錄／非 json 列 unexpected；staged 是 symlink 整支 fail closed；超大 envelope 不讀', async t => {
  const f = fixture(t)
  fs.mkdirSync(path.join(f.root, 'outside'))
  fs.symlinkSync(path.join(f.root, 'outside'), path.join(f.root, f.ep, 'cowork/inbox'))
  const unsafe = await runInboxJob(f.options)
  assert.equal(unsafe.status, 'INBOX_UNSAFE'); assert.equal(unsafe.blocks_consumers, false)
  fs.unlinkSync(path.join(f.root, f.ep, 'cowork/inbox'))
  const id = f.drop(f.researchEnvelope())
  fs.symlinkSync(path.join(f.root, f.ep, `cowork/inbox/${id}.json`), path.join(f.root, f.ep, 'cowork/inbox/20260916T090000Z-linked.json'))
  fs.mkdirSync(path.join(f.root, f.ep, 'cowork/inbox/20260916T090000Z-dirxxx.json'))
  f.write(`${f.ep}/cowork/inbox/notes.txt`, 'x')
  const big = f.drop(Buffer.alloc(2 * 1024 * 1024 + 1, 0x20))
  const result = await runInboxJob(f.options)
  assert.equal(result.status, 'ACCEPTED')
  assert.deepEqual(result.unexpected_entries.sort(), ['20260916T090000Z-dirxxx.json', '20260916T090000Z-linked.json', 'notes.txt'])
  assert.equal(result.requests.find(r => r.request_id === big).verdict, 'ENVELOPE_TOO_LARGE')
  // staged target 變成 symlink：prior_adopted 比對時 fail closed（整支 throw，tick 記 WORKER_ERROR 並擋下游）
  const g = fixture(t)
  f.write('x', 'x')
  fs.writeFileSync(path.join(g.root, 'elsewhere.md'), RESEARCH)
  fs.mkdirSync(path.join(g.root, g.ep, 'cowork/staged'))
  fs.symlinkSync(path.join(g.root, 'elsewhere.md'), path.join(g.root, g.ep, 'cowork/staged/research-pack.md'))
  g.drop(g.researchEnvelope({ prior_adopted: { 'research-pack.md': sha(RESEARCH) } }))
  await assert.rejects(runInboxJob(g.options), /INBOX_UNSAFE_PATH/u)
})

test('JSON 半份：PENDING_INCOMPLETE 兩個 tick，第三個 tick REJECTED_JSON；補完整後同 ID 已 terminal 不再讀', async t => {
  const f = fixture(t)
  const id = f.drop('{"schema_version":"cowork-inbox/1", "files": {"research-pack.md": "# 資料')
  for (const tick of [1, 2]) {
    const r = await runInboxJob(f.options)
    const entry = r.requests.find(x => x.request_id === id)
    assert.equal(entry.verdict, 'PENDING_INCOMPLETE'); assert.equal(entry.pending_ticks, tick)
    assert.equal(f.exists(`${f.ep}/cowork/inbox-receipts/${id}/result.json`), false)
  }
  const third = await runInboxJob(f.options)
  assert.equal(third.requests.find(x => x.request_id === id).verdict, 'REJECTED_JSON')
  f.write(`${f.ep}/cowork/inbox/${id}.json`, JSON.stringify(f.researchEnvelope()))
  const fourth = await runInboxJob(f.options)
  assert.equal(fourth.requests.find(x => x.request_id === id).verdict, 'REQUEST_ID_REUSED')
  assert.equal(f.exists(`${f.ep}/cowork/staged/research-pack.md`), false)
})

test('guard BUSY：preflight 過但不採用、無 marker、無 staged；釋鎖後下一 tick 採用。一次最多 consume N 包', async t => {
  const f = fixture(t)
  fs.mkdirSync(path.join(f.root, f.ep, 'cowork/.session-lock')); fs.writeFileSync(path.join(f.root, f.ep, 'cowork/.session-lock/owner'), 'someone-else')
  const id = f.drop(f.researchEnvelope())
  const waiting = await runInboxJob(f.options)
  assert.equal(waiting.status, 'WAITING_GUARD'); assert.equal(waiting.blocks_consumers, false)
  assert.equal(f.exists(`${f.ep}/cowork/staged/research-pack.md`), false); assert.equal(f.exists(`${f.ep}/cowork/${INBOX_TRANSACTION_MARKER}`), false)
  assert.equal(f.exists(`${f.ep}/cowork/inbox-receipts/${id}/result.json`), false)
  fs.rmSync(path.join(f.root, f.ep, 'cowork/.session-lock'), { recursive: true })
  assert.equal((await runInboxJob(f.options)).status, 'ACCEPTED')
  assert.equal(JSON.parse(f.read(`${f.ep}/cowork/inbox-receipts/${id}/result.json`)).verdict, 'ACCEPTED')
  const g = fixture(t)
  for (let i = 0; i < 3; i += 1) g.drop(g.researchEnvelope({ files: { 'research-pack.md': `${RESEARCH}\n${i}` } }))
  const limited = await runInboxJob({ ...g.options, maxConsume: 1 })
  assert.equal(limited.requests.filter(r => r.verdict === 'DEFERRED').length, 2)
  assert.equal(limited.requests.filter(r => r.verdict === 'ACCEPTED').length, 1)
})

test('marker：lexists 即 INBOX_TRANSACTION_BLOCKED（連 symlink 也算）；checker 只放行 exact bypass', async t => {
  const f = fixture(t, { withWriting: true })
  f.drop(f.writingEnvelope())
  const markerFile = path.join(f.root, f.ep, 'cowork', INBOX_TRANSACTION_MARKER)
  fs.writeFileSync(markerFile, JSON.stringify({ request_id: '20260916T000000Z-crashed', guard_token: 'tok', receipts_dir: `${f.ep}/cowork/inbox-receipts/20260916T000000Z-crashed`, targets: [] }))
  const blocked = await runInboxJob(f.options)
  assert.equal(blocked.status, 'INBOX_TRANSACTION_BLOCKED'); assert.equal(blocked.blocks_consumers, true)
  assert.match(f.status().next_action, /--resolve-transaction --episode ep55 --request 20260916T000000Z-crashed/u)
  assert.equal(f.exists(`${f.ep}/cowork/staged/broadcast-script.md`), false)
  const check = phase => checkCoworkStaged({ podcastDir: f.root, episodeArg: f.ep, phase, briefChecker: okBrief })
  assert.equal(check('research').ok, false); assert.match(check('research').errors[0], /inbox transaction marker 存在/u)
  assert.equal(checkCoworkStaged({ podcastDir: f.root, episodeArg: f.ep, phase: 'research', briefChecker: okBrief, inboxTransactionBypass: { request_id: '20260916T000000Z-crashed', guard_token: 'wrong' } }).ok, false)
  assert.equal(checkCoworkStaged({ podcastDir: f.root, episodeArg: f.ep, phase: 'research', briefChecker: okBrief, inboxTransactionBypass: { request_id: '20260916T000000Z-crashed', guard_token: 'tok' } }).ok, true)
  fs.unlinkSync(markerFile)
  fs.symlinkSync(path.join(f.root, 'nowhere'), markerFile)
  assert.equal((await runInboxJob(f.options)).status, 'INBOX_TRANSACTION_BLOCKED')
  assert.equal(checkCoworkStaged({ podcastDir: f.root, episodeArg: f.ep, phase: 'research', briefChecker: okBrief, inboxTransactionBypass: { request_id: 'x', guard_token: 'y' } }).ok, false)
})

test('postcheck 失敗：精確 rollback 到 before（含原本不存在→刪除、原本有→還原）、marker 移除、guard 釋放、verdict REJECTED_POSTCHECK', async t => {
  const f = fixture(t, { withWriting: true })
  const previousScript = `${SCRIPT}\n舊版。`
  f.write(`${f.ep}/cowork/staged/broadcast-script.md`, previousScript)
  f.write(`${f.ep}/cowork/review.md`, '# 舊 review\n')
  const id = f.drop(f.writingEnvelope({ prior_adopted: { 'broadcast-script.md': sha(previousScript), 'title-and-description.md': null } }))
  const result = await runInboxJob({ ...f.options, stagedChecker: () => ({ ok: false, errors: ['injected postcheck failure'] }) })
  assert.equal(result.status, 'REJECTED')
  const entry = result.requests.find(r => r.request_id === id)
  assert.equal(entry.verdict, 'REJECTED_POSTCHECK'); assert.equal(entry.preflight_postcheck_mismatch, true)
  assert.equal(f.read(`${f.ep}/cowork/staged/broadcast-script.md`).toString('utf8'), previousScript)
  assert.equal(f.exists(`${f.ep}/cowork/staged/title-and-description.md`), false)
  assert.equal(f.read(`${f.ep}/cowork/review.md`).toString('utf8'), '# 舊 review\n')
  assert.equal(f.exists(`${f.ep}/cowork/${INBOX_TRANSACTION_MARKER}`), false); assert.equal(f.exists(`${f.ep}/cowork/.session-lock`), false)
  assert.equal(f.exists(`${f.ep}/cowork/inbox-receipts/${id}/before/broadcast-script.md`), true)
  const stages = JSON.parse(f.read(`${f.ep}/cowork/inbox-receipts/${id}/journal.json`)).map(s => s.stage)
  assert.deepEqual(stages.slice(-2), ['ADOPTED', 'ROLLED_BACK'])
})

test('crash 中途（postcheck 期間程序死）：marker 與 guard 留下、下一 tick BLOCK、不自動接管；人工 --resolve-transaction 才收尾', async t => {
  const f = fixture(t, { withWriting: true })
  const id = f.drop(f.writingEnvelope())
  await assert.rejects(runInboxJob({ ...f.options, stagedChecker: () => { throw Error('simulated crash') } }), /simulated crash/u)
  assert.equal(f.exists(`${f.ep}/cowork/${INBOX_TRANSACTION_MARKER}`), true); assert.equal(f.exists(`${f.ep}/cowork/.session-lock`), true)
  const marker = JSON.parse(f.read(`${f.ep}/cowork/${INBOX_TRANSACTION_MARKER}`))
  assert.equal(marker.request_id, id); assert.equal(marker.targets.length, 3)
  const next = await runInboxJob(f.options)
  assert.equal(next.status, 'INBOX_TRANSACTION_BLOCKED'); assert.equal(next.blocks_consumers, true)
  assert.equal(f.exists(`${f.ep}/cowork/.session-lock`), true, '不接管別的 guard')
  assert.equal(f.options.inspect({ podcastDir: f.root, episodeArg: f.ep, now: f.options.now }).state, 'INBOX_TRANSACTION_BLOCKED')
  // dry-run 不動；conflict 拒絕；confirm 才完成
  const dry = resolveInboxTransaction({ podcastDir: f.root, episodeArg: f.ep, requestId: id, stagedChecker: f.options.stagedChecker, now: f.options.now })
  assert.equal(dry.status, 'DRY_RUN'); assert.equal(dry.plan, 'COMPLETE')
  const original = f.read(`${f.ep}/cowork/staged/title-and-description.md`)
  f.write(`${f.ep}/cowork/staged/title-and-description.md`, '人工改過')
  const refused = resolveInboxTransaction({ podcastDir: f.root, episodeArg: f.ep, requestId: id, confirm: true, stagedChecker: f.options.stagedChecker, now: f.options.now })
  assert.equal(refused.status, 'REFUSED_CONFLICT'); assert.equal(f.exists(`${f.ep}/cowork/${INBOX_TRANSACTION_MARKER}`), true)
  f.write(`${f.ep}/cowork/staged/title-and-description.md`, original)
  const resolved = resolveInboxTransaction({ podcastDir: f.root, episodeArg: f.ep, requestId: id, confirm: true, stagedChecker: f.options.stagedChecker, now: f.options.now })
  assert.equal(resolved.status, 'RESOLVED_ADOPTED')
  assert.equal(f.exists(`${f.ep}/cowork/${INBOX_TRANSACTION_MARKER}`), false); assert.equal(f.exists(`${f.ep}/cowork/.session-lock`), false)
  assert.equal((await runInboxJob(f.options)).status, 'INBOX_IDLE')
  assert.equal(f.status().handoff_state, 'SELF_REVIEWED_DRAFT')
})

test('Friday research：缺兩事件檔任一 REJECTED_FILE_SET；兩檔內容走真 inspectFridayEventDocuments；通過才三檔一起落 staged', async t => {
  const f = fixture(t, { ep: 'ep55', slot: 'fri', date: '2026-09-18' })
  f.options.acquire = ({ actor }) => { assert.equal(actor, 'cowork'); return { token: 'test-token', lockDir: 'test-lock' } }
  f.options.release = () => {}
  const missing = f.drop(f.researchEnvelope())
  const one = await runInboxJob(f.options)
  assert.equal(one.requests.find(r => r.request_id === missing).verdict, 'REJECTED_FILE_SET')
  const docs = { 'research-pack.md': RESEARCH, 'event-review-verdicts.json': '{"schema_version":"wrong"}', 'event-forward-register.json': '{"schema_version":"wrong"}' }
  const bad = f.drop(f.researchEnvelope({ files: docs, prior_adopted: { 'research-pack.md': null, 'event-review-verdicts.json': null, 'event-forward-register.json': null } }))
  const two = await runInboxJob(f.options)
  const badEntry = two.requests.find(r => r.request_id === bad)
  assert.equal(badEntry.verdict, 'REJECTED_FRIDAY_EVENTS'); assert.match(badEntry.errors.join(' '), /schema_version/u)
  assert.equal(f.exists(`${f.ep}/cowork/staged/research-pack.md`), false)
  const notJson = f.drop(f.researchEnvelope({ files: { ...docs, 'event-forward-register.json': '{' }, prior_adopted: { 'research-pack.md': null, 'event-review-verdicts.json': null, 'event-forward-register.json': null } }))
  assert.equal((await runInboxJob(f.options)).requests.find(r => r.request_id === notJson).verdict, 'REJECTED_CONTENT')
  let inspected = null
  f.drop(f.researchEnvelope({ files: docs, prior_adopted: { 'research-pack.md': null, 'event-review-verdicts.json': null, 'event-forward-register.json': null } }))
  const ok = await runInboxJob({ ...f.options, fridayInspector: args => { inspected = args; return [] } })
  assert.equal(ok.status, 'ACCEPTED', JSON.stringify(ok.requests))
  assert.equal(inspected.draft, null); assert.deepEqual(inspected.review, { schema_version: 'wrong' }); assert.equal(inspected.contract.episodeArg, 'ep55')
  for (const [name, text] of Object.entries(docs)) assert.equal(f.read(`${f.ep}/cowork/staged/${name}`).toString('utf8'), text)
  assert.deepEqual(Object.keys(f.status().envelope_template.prior_adopted), ['broadcast-script.md', 'title-and-description.md'])
})
