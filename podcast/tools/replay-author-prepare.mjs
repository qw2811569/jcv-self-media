#!/usr/bin/env node
// EP60's historical prepare failure, replayed from physical copies. No model,
// notification, Notion, launchd or production-state mutation is permitted.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { pathToFileURL, fileURLToPath } from 'node:url'

const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex')
const SOURCE = path.resolve(import.meta.dirname, '..')
const WORKSPACE = path.resolve(SOURCE, '../../..')

export async function replayAuthorPrepare({ destination }) {
  const root = path.resolve(destination)
  const allowed = path.join(WORKSPACE, '.tmp/podcast-5h-rootcause')
  if (!root.startsWith(`${allowed}/`) || fs.existsSync(root)) throw Error('REPLAY_REQUIRES_NEW_TOPIC_ROOT')
  if (fs.realpathSync(allowed) !== allowed) throw Error('REPLAY_PARENT_SYMLINK')
  const copies = {}
  const copy = relative => {
    if (path.isAbsolute(relative) || relative.split('/').some(p => !p || p === '..' || p === '.')) throw Error('REPLAY_UNSAFE_SOURCE')
    let source = SOURCE
    for (const part of relative.split('/')) {
      source = path.join(source, part)
      if (!fs.existsSync(source)) return
      if (fs.lstatSync(source).isSymbolicLink()) throw Error(`REPLAY_SOURCE_SYMLINK ${relative}`)
    }
    if (!fs.statSync(source).isFile() || copies[relative]) return
    const bytes = fs.readFileSync(source)
    const target = path.join(root, relative)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, bytes)
    copies[relative] = { sha256: hash(bytes), bytes: bytes.length }
  }
  const refs = value => {
    if (!value || typeof value !== 'object') return
    if (Array.isArray(value)) { value.forEach(refs); return }
    for (const [key, entry] of Object.entries(value)) {
      if (['path', 'snapshot_path', 'source_path'].includes(key) && typeof entry === 'string' && !entry.includes('://') &&
          !path.isAbsolute(entry) && !entry.split('/').some(p => !p || p === '..' || p === '.')) {
        copy(entry)
      } else if (typeof entry === 'object') refs(entry)
    }
  }
  const tree = (relative, filter = () => true) => {
    for (const entry of fs.readdirSync(path.join(SOURCE, relative), { withFileTypes: true })) {
      const rel = relative ? `${relative}/${entry.name}` : entry.name
      if (!filter(rel, entry)) continue
      if (entry.isDirectory()) tree(rel, filter)
      else copy(rel)
    }
  }
  const authorSnapshot = () => {
    const files = {}
    const walk = dir => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name)
        if (entry.isDirectory()) walk(full)
        else files[path.relative(SOURCE, full)] = hash(fs.readFileSync(full))
      }
    }
    walk(path.join(SOURCE, 'data/author-jobs/ep60'))
    return files
  }
  const productionBefore = authorSnapshot()
  fs.mkdirSync(root, { recursive: true })
  tree('tools', rel => !/__pycache__|node_modules/u.test(rel))
  for (const entry of fs.readdirSync(SOURCE, { withFileTypes: true })) {
    if (entry.isFile() && /\.(?:md|json)$/u.test(entry.name)) copy(entry.name)
    if (entry.isDirectory() && ['ep58', 'ep59', 'ep60'].includes(entry.name)) {
      tree(entry.name, (rel, item) => item.isDirectory() || /\.(?:md|json|jsonl|txt|srt|bin)$/u.test(rel))
    }
  }
  tree('data/author-jobs/ep60')
  tree('decisions')
  tree('review', (rel, entry) => entry.isDirectory() || /\.(?:md|json|jsonl)$/u.test(rel))
  // Follow copied JSON receipts to their actual raw/source files. This avoids
  // copying unrelated recordings or another side's credentials.
  const visited = new Set()
  for (;;) {
    const next = Object.keys(copies).filter(rel => rel.endsWith('.json') && !visited.has(rel))
    if (!next.length) break
    for (const rel of next) {
      visited.add(rel)
      try { refs(JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8'))) } catch (error) {
        if (/REPLAY_/u.test(error.message)) throw error
      }
    }
  }
  const read = rel => JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8'))
  const write = (rel, value) => fs.writeFileSync(path.join(root, rel), `${JSON.stringify(value, null, 2)}\n`)
  const baselineRemovals = []
  // Restore the research brief's actual historical 'absent' baseline. This
  // happens only in the copy and is listed in the receipt.
  const brief = read('ep60/cowork/brief.research.json')
  const priorActual = brief.required_inputs.find(input => input.role === 'prior_actual_transcript')?.path
  if (priorActual === 'ep59/ep59.mlx-turbo.txt') {
    const laterTranscript = 'ep59/ep59-逐字稿.md'
    if (fs.existsSync(path.join(root, laterTranscript))) {
      fs.unlinkSync(path.join(root, laterTranscript)); baselineRemovals.push(laterTranscript)
    }
  }
  for (const item of brief.guardrails.forbidden_path_baseline) {
    if (item.state === 'absent' && fs.existsSync(path.join(root, item.path))) {
      fs.unlinkSync(path.join(root, item.path)); baselineRemovals.push(item.path)
    }
  }
  for (const rel of ['ep60/cowork/recording-completed.json', 'ep60/recording-binding.json',
    'ep60/event-review-verdicts.json', 'ep60/event-forward-register.json', 'ep60/cowork/brief.writing.json']) {
    if (fs.existsSync(path.join(root, rel))) { fs.unlinkSync(path.join(root, rel)); baselineRemovals.push(rel) }
  }
  const checker = 'tools/check-friday-events.mjs'
  const fixedChecker = fs.readFileSync(path.join(root, checker))
  const oldChecker = fixedChecker.toString().replace('const pending = date > airDate', 'const pending = false')
  if (oldChecker === fixedChecker.toString()) throw Error('REPLAY_MISSING_PENDING_FIX')
  fs.writeFileSync(path.join(root, checker), oldChecker)
  const { runAuthorJob } = await import(pathToFileURL(path.join(root, 'tools/run-podcast-author-job.mjs')))
  const { inspectCoworkHandoff } = await import(pathToFileURL(path.join(root, 'tools/run-cowork-handoff.mjs')))
  let modelInvocations = 0
  const handoffs = []
  let prepared = false
  const options = {
    podcastDir: root, workspaceRoot: root, now: new Date('2026-10-02T20:40:00+08:00'),
    runner: async () => { modelInvocations++; throw Error('REPLAY_MODEL_FORBIDDEN') },
    publicContext: () => { throw Error('REPLAY_EXTERNAL_READ_FORBIDDEN') },
    reconcile: () => {},
    inspect: args => {
      const observed = inspectCoworkHandoff(args)
      if (prepared) {
        handoffs.at(-1).post_prepare_state = observed.state
        // Stop at the model boundary, after observing the real checker result.
        return { state: 'WRITING_BINDING_BLOCKED', errors: ['REPLAY_STOP_BEFORE_WRITING_MODEL'], next_action: 'isolated prepare witness only' }
      }
      return observed
    },
    handoff: async ({ log }) => {
      const run = spawnSync(process.execPath, [path.join(root, 'tools/run-cowork-handoff.mjs'), '--episode', 'ep60',
        '--phase', 'writing', '--mode', 'prepare', '--podcast-dir', root],
      { cwd: root, encoding: 'utf8', timeout: 60_000, env: { ...process.env, PODCAST_DISABLE_DESKTOP_ALERT: '1' } })
      fs.appendFileSync(log, `${run.stdout ?? ''}${run.stderr ?? ''}`)
      handoffs.push({ code: run.status, stdout: run.stdout, stderr: run.stderr })
      prepared = run.status === 0
      return { code: run.status ?? 1, group_gone: true }
    },
  }
  const baseline = await runAuthorJob(options)
  const unchanged = await runAuthorJob(options)
  // Revert only the pending-date fix, keeping unrelated modern exports intact.
  // This is a declared mutant, not a claim to run the entire historical tree.
  fs.writeFileSync(path.join(root, checker), `${oldChecker}\n// isolated digest change witness\n`)
  const failed = await runAuthorJob(options)
  fs.writeFileSync(path.join(root, checker), fixedChecker)
  // ESM modules are cached per process. Fresh process ensures the repaired
  // checker is actually consumed by inspect and the prepare subprocess.
  const childFile = path.join(root, 'continue.mjs')
  const continuation = `import fs from 'node:fs';\nimport { runAuthorJob } from './tools/run-podcast-author-job.mjs';\nimport { inspectCoworkHandoff } from './tools/run-cowork-handoff.mjs';\nimport { spawnSync } from 'node:child_process';\nlet calls=0, done=false, witness=null;\nconst result=await runAuthorJob({podcastDir:${JSON.stringify(root)},workspaceRoot:${JSON.stringify(root)},now:new Date('2026-10-02T20:50:00+08:00'),reconcile:()=>{},runner:async()=>{calls++;throw Error('REPLAY_MODEL_FORBIDDEN')},publicContext:()=>{throw Error('REPLAY_EXTERNAL_READ_FORBIDDEN')},inspect:args=>{const r=inspectCoworkHandoff(args);if(done){witness.post_prepare_state=r.state;return {state:'WRITING_BINDING_BLOCKED',errors:['REPLAY_STOP_BEFORE_WRITING_MODEL']}}return r},handoff:async({log})=>{const r=spawnSync(process.execPath,['tools/run-cowork-handoff.mjs','--episode','ep60','--phase','writing','--mode','prepare','--podcast-dir',${JSON.stringify(root)}],{cwd:${JSON.stringify(root)},encoding:'utf8',timeout:60000});fs.appendFileSync(log,r.stdout+r.stderr);witness={code:r.status,stdout:r.stdout,stderr:r.stderr};done=r.status===0;return {code:r.status??1,group_gone:true}}});\nfs.writeFileSync('continuation.json',JSON.stringify({status:result.status,reason:result.reason,error:result.error,witness,modelInvocations:calls,state:result},null,2));`
  fs.writeFileSync(childFile, continuation)
  const continued = spawnSync(process.execPath, [childFile], { cwd: root, encoding: 'utf8', timeout: 90_000 })
  if (continued.status !== 0) throw Error(`REPLAY_CONTINUATION_FAILED ${continued.stderr}`)
  const final = read('continuation.json')
  const productionAfter = authorSnapshot()
  const researchCalls = (final.state.model_usage_history ?? []).filter(item => item.phase === 'research').length
  const receipt = { root, physical_copy: true, copied_files: Object.keys(copies).length, copied_bytes: Object.values(copies).reduce((n, x) => n + x.bytes, 0),
    copies, baseline_removals: baselineRemovals, baseline: { status: baseline.status, reason: baseline.reason },
    unchanged: { status: unchanged.status, reason: unchanged.reason }, failed: { status: failed.status, error: failed.error },
    handoffs, continuation: final, research_model_calls_in_historical_receipt: researchCalls,
    new_model_invocations: modelInvocations + final.modelInvocations,
    production_author_before: productionBefore, production_author_after: productionAfter,
    production_author_unchanged: JSON.stringify(productionBefore) === JSON.stringify(productionAfter) }
  write('replay-result.json', receipt)
  if (researchCalls !== 1 || receipt.new_model_invocations !== 0 || !receipt.production_author_unchanged) throw Error('REPLAY_INVARIANT_FAILED')
  return { root, baseline: receipt.baseline, unchanged: receipt.unchanged, failed: receipt.failed,
    handoffs: handoffs.map(x => x.code), continuation: { status: final.status, reason: final.reason, error: final.error, witness: final.witness },
    research_calls: researchCalls, new_model_invocations: receipt.new_model_invocations, production_author_unchanged: true }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 3) throw Error('Usage: node tools/replay-author-prepare.mjs <new-topic-root>')
  console.log(JSON.stringify(await replayAuthorPrepare({ destination: process.argv[2] }), null, 2))
}
