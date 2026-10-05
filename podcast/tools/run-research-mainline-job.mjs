#!/usr/bin/env node
// Independent research-mainline issuance lane. Not part of the author or card
// jobs; the existing mainline preflight launchd trigger calls --scheduled. Usage:
//   node tools/run-research-mainline-job.mjs --check [--episode ep<N>] [--now <ISO>]
//   node tools/run-research-mainline-job.mjs --check-inputs [--revision] --episode ep<N>
//   node tools/run-research-mainline-job.mjs --dry-run [--episode ep<N>] [--now <ISO>]
//   node tools/run-research-mainline-job.mjs --scheduled             (writer)
//   node tools/run-research-mainline-job.mjs --episode ep<N>        (writer)
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { runChild } from './lib/run-child.mjs'
import { exitCodeFor, inspectResearchMainlineJob, loadDecisionInputs, loadRevisionDecisionInputs, runResearchMainlineJob, stageTimeoutMs } from './lib/research-mainline-job.mjs'

const PODCAST_DIR = path.resolve(import.meta.dirname, '..')
const WORKSPACE_ROOT = path.resolve(PODCAST_DIR, '../../..')
const CLAUDE_MODEL_ENV = { CLAUDE_MODEL: 'claude-opus-5-5', CLAUDE_CODE_EFFORT_LEVEL: 'medium', CLAUDE_LOCAL_OUTPUT_FORMAT: 'json' }
const LAUNCHERS = { claude: 'scripts/launch-claude.sh', codex: 'scripts/launch-codex.sh' }

// Real models only through the repo launchers (brief file under .tmp/, redaction
// header auto-injected); never `codex exec` directly.
export function launcherModelRunner({ workspaceRoot = WORKSPACE_ROOT } = {}) {
  return ({ stage, party, briefPath, logPath, onSpawn }) => runChild('/bin/bash',
    [path.join(workspaceRoot, LAUNCHERS[party]), '--local', briefPath],
    { cwd: workspaceRoot, log: logPath, onSpawn, timeoutMs: stageTimeoutMs(stage),
      env: party === 'claude' ? { ...process.env, ...CLAUDE_MODEL_ENV } : process.env })
}

export function parseArgs(argv) {
  const out = { mode: 'write', episode: null, scheduled: false, now: null, revision: false }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--check' || arg === '--dry-run') out.mode = 'check'
    else if (arg === '--check-inputs') out.mode = 'inputs'
    else if (arg === '--episode') out.episode = argv[++i] ?? null
    else if (arg === '--scheduled') out.scheduled = true
    else if (arg === '--revision') out.revision = true
    else if (arg === '--now') out.now = argv[++i] ?? null
    else throw new Error(`unknown argument: ${arg}`)
  }
  if (out.scheduled && (out.episode || out.mode !== 'write')) throw new Error('--scheduled 只能單獨用於 writer mode')
  if (out.mode === 'write' && !out.episode && !out.scheduled) throw new Error('writer mode requires --episode ep<N> or --scheduled')
  if (out.mode === 'inputs' && !out.episode) throw new Error('--check-inputs requires --episode ep<N>')
  if (out.revision && out.mode !== 'inputs') throw new Error('--revision requires --check-inputs')
  if (out.mode === 'write' && out.now) throw new Error('--now is only accepted with read-only checks')
  if (out.now && !Number.isFinite(Date.parse(out.now))) throw new Error(`--now is not an ISO timestamp: ${out.now}`)
  return out
}

export async function main(argv = process.argv.slice(2), { podcastDir = PODCAST_DIR, workspaceRoot = WORKSPACE_ROOT,
  modelRunner = launcherModelRunner({ workspaceRoot }), now = null } = {}) {
  const args = parseArgs(argv)
  if (args.mode === 'check') {
    const { context, ...result } = inspectResearchMainlineJob({ podcastDir, episode: args.episode,
      now: args.now ? new Date(args.now) : now ?? new Date() })
    return { result: { mode: 'check', ...result }, code: exitCodeFor(result) }
  }
  if (args.mode === 'inputs') {
    const checked = inspectResearchMainlineJob({ podcastDir, episode: args.episode,
      now: args.now ? new Date(args.now) : now ?? new Date() })
    if (checked.status !== 'READY') {
      const { context, ...result } = checked
      return { result: { mode: 'inputs', ...result }, code: exitCodeFor(result) }
    }
    checked.context.sequence = checked.sequence
    const inputs = args.revision ? loadRevisionDecisionInputs(checked.context) : loadDecisionInputs(checked.context)
    return { result: { mode: 'inputs', episode: args.episode,
      status: inputs.ok ? 'DECISION_INPUT_READY' : inputs.status,
      ...(inputs.ok ? { proposal_sha256: inputs.proposalSha } : { next_action: inputs.message }) },
    code: inputs.ok ? 0 : 1 }
  }
  let episode = args.episode
  if (args.scheduled) {
    const instant = now ?? new Date()
    const preflight = inspectResearchMainlineJob({ podcastDir, now: instant })
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit',
      weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(instant).filter(part => part.type !== 'literal').map(part => [part.type, part.value]))
    const localDate = `${parts.year}-${parts.month}-${parts.day}`
    if (parts.weekday !== 'Fri' || Number(parts.hour) * 60 + Number(parts.minute) < 16 * 60 + 30) {
      return { result: { mode: 'write', episode: preflight.episode, status: 'NOT_DUE',
        next_action: '排程尚未到台北週五 16:30；不叫模型' }, code: 0 }
    }
    if (preflight.selection_date !== localDate) {
      return { result: { mode: 'write', ...preflight, status: 'REGISTRY_BLOCKED',
        next_action: `排程日 ${localDate} 與 registry active 集選股日 ${preflight.selection_date ?? 'missing'} 不同；不叫模型` }, code: 1 }
    }
    if (preflight.status !== 'READY') return { result: { mode: 'write', ...preflight }, code: exitCodeFor(preflight) }
    episode = preflight.episode
  }
  const result = await runResearchMainlineJob({ podcastDir, episode, modelRunner, workspaceRoot,
    ...(now ? { now } : {}) })
  return { result: { mode: 'write', ...result }, code: exitCodeFor(result) }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { result, code } = await main()
    console.log(JSON.stringify(result, null, 2))
    process.exitCode = code
  } catch (error) {
    console.error(`MAINLINE_JOB_ERROR ${error.message}`)
    process.exitCode = 2
  }
}
