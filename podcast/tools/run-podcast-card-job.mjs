#!/usr/bin/env node
// 圖卡獨立 consumer：研究交出後啟動 Code 雙模型，不佔用 Cowork 寫稿入口。
import fs from 'node:fs'
import { AUTHOR_TRANSACTION_RELATIVE } from './lib/podcast-author-policy.mjs'
import path from 'node:path'
import crypto from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { spawn, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { buildManifest, loadEpisodeContract, staticManifestDescriptorMatches } from './lib/episode-contract.mjs'
import { hasBoundSourceFreeze, readActiveBoundMethodSnapshots } from './lib/bound-method-snapshots.mjs'
import { DEFAULT_MIN_FREE_BYTES, diskSpaceSnapshot } from './lib/podcast-disk-space.mjs'
import { parseModelUsage, readModelLogSlice } from './lib/model-usage.mjs'

const DEFAULT_ROOT = path.resolve(import.meta.dirname, '..')
const CLAUDE_MODEL_ENV = { CLAUDE_MODEL: 'claude-opus-5-5', CLAUDE_CODE_EFFORT_LEVEL: 'medium' }
const ROLES = ['weekly_scorecard', 'sector_board', 'friday_carousel', 'weekly_event_review', 'weekly_taiwan_watch']
const NON_CARD_ROLES = ['draft', 'title_and_description', 'research', 'rundown', 'market_pack', 'biaotai_scan', 'frozen_calls']
const CARD_GATES = ['check-card-source-alignment', 'check-card-process', 'check-visual-signoff', 'check-card-qa']
const MODEL_STEPS = new Set(['claude-card-production', 'codex-card-review', 'claude-final-review'])
const AUTOMATIC_ROUNDS = 2
// Mechanical upstream inputs a role cannot be drawn without. The Friday scanner
// refuses to run before 20:00 on the air date, while this job starts at 15:00;
// EP58 spent both automatic rounds before the scan could exist.
const ROLE_INPUTS = { friday_carousel: ['biaotai-scan.json', 'selection-finalization.json'] }
const ROLE_LABELS = { friday_carousel: '下週族群表態', weekly_taiwan_watch: '每週台股大小事',
  weekly_event_review: '大小事後來呢', weekly_scorecard: '每週對帳單', sector_board: '本週族群榜' }
const isImage = p => /\.(?:png|jpe?g)$/i.test(p)
const digest = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex')
const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'))
const atomic = (file, value) => {
  const temporary = `${file}.${process.pid}.tmp`
  fs.writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`)
  fs.renameSync(temporary, file)
}
// The release lane can briefly publish finalization before its registration
// completes (and may roll it back). Never spend a model round on that window.
export function releaseProducerBusy(root, runner = spawnSync) {
  if (process.platform !== 'darwin') return false
  const lock = path.join(root, '.tmp/post-close/producer.lock')
  try {
    const stat = fs.lstatSync(lock)
    if (!stat.isFile() || stat.isSymbolicLink()) return true
  } catch (error) { return error.code !== 'ENOENT' }
  const probe = runner('/usr/bin/lockf', ['-s', '-n', '-k', '-t', '0', lock, '/usr/bin/true'], { encoding: 'utf8' })
  return Boolean(probe.error) || probe.status !== 0
}
export function cardModelUsage(text, label) {
  return parseModelUsage(text, label === 'codex-card-review' ? 'codex'
    : ['claude-card-production', 'claude-final-review'].includes(label) ? 'claude' : '')
}
function pidAlive(pid) {
  try { process.kill(pid, 0); return true } catch (error) { return error.code === 'EPERM' }
}
/**
 * Recover only a lock whose recorded owner is demonstrably gone.  An alive
 * owner (or malformed owner metadata) stays fail-closed; age is never used as
 * a lease and cannot steal a running worker.
 */
export function reconcileOrphanedCardRun({ podcastDir = DEFAULT_ROOT, episode, now = new Date(), isAlive = pidAlive } = {}) {
  if (!/^ep\d+$/.test(episode ?? '')) throw new Error('reconcile 需要明確 episode，例如 ep56')
  const jobDir = path.join(path.resolve(podcastDir), 'data/card-jobs', episode)
  const workerLock = path.join(jobDir, '.worker-lock')
  if (!fs.existsSync(workerLock)) return { episode, status: 'NOOP', reason: 'lock_absent' }
  const ownerPath = path.join(workerLock, 'owner.json')
  let owner
  try { owner = read(ownerPath) } catch (error) { throw new Error(`LOCK_INVALID：${ownerPath} ${error.message}`) }
  if (!Number.isInteger(owner.pid) || owner.pid <= 0 || typeof owner.started_at !== 'string') {
    throw new Error(`LOCK_INVALID：${ownerPath} 缺少 pid/started_at`)
  }
  if (isAlive(owner.pid)) return { episode, status: 'WORKER_BUSY', owner }
  fs.rmSync(workerLock, { recursive: true, force: false })
  const statePath = path.join(jobDir, 'latest.json')
  let state = null
  if (fs.existsSync(statePath)) {
    state = read(statePath)
    if (state.status === 'RUNNING') {
      state = {
        ...state,
        status: 'REVIEW_REQUIRED',
        recovered_at: now.toISOString(),
        recovered_from: 'RUNNING',
        error: `card worker pid ${owner.pid} 已結束，未留下 terminal receipt；不得把殘留 RUNNING 當完成`
      }
      atomic(statePath, state)
    }
  }
  return { episode, status: 'RECOVERED', owner, state_status: state?.status ?? null }
}
function strings(value) {
  return typeof value === 'string' ? [value] : value && typeof value === 'object' ? Object.values(value).flatMap(strings) : []
}
function regular(root, relative) {
  if (typeof relative !== 'string' || path.isAbsolute(relative) || relative.split(/[\\/]/).includes('..')) return false
  const file = path.join(root, relative)
  try {
    let target = root
    for (const part of relative.split(path.sep)) {
      target = path.join(target, part)
      if (fs.lstatSync(target).isSymbolicLink()) return false
    }
    const stat = fs.lstatSync(file)
    return stat.isFile() && stat.size > 0
  } catch { return false }
}
// File presence alone is not a finalized Friday selection. The card worker
// must not buy a model round against a marker left behind by a rolled-back or
// subsequently corrected scan (EP58 did exactly that).
export function fridayFinalizationInputError(root, episode) {
  const dir = path.join(root, episode)
  const names = ['biaotai-scan.json', 'selection-preflight.json', 'selection-first-pass.json', 'selection-finalization.json']
  const missing = names.filter(name => !regular(dir, name))
  // Missing files are handled as scope-local waiting input below, so the
  // first round can still produce the other independent Friday card sets.
  if (missing.length) return null
  try {
    const marker = read(path.join(dir, 'selection-finalization.json'))
    if (marker.episode !== episode) return 'finalization episode 與本集不同'
    for (const [name, key] of [
      ['biaotai-scan.json', 'scan_sha256'],
      ['selection-preflight.json', 'receipt_sha256'],
      ['selection-first-pass.json', 'first_pass_sha256'],
    ]) {
      if (marker[key] !== sha(path.join(dir, name))) return `finalization ${key} 與 ${name} 實際 bytes 不同`
    }
    const scan = read(path.join(dir, 'biaotai-scan.json'))
    const receipt = read(path.join(dir, 'selection-preflight.json'))
    if (scan.selection_preflight?.gate !== 'PASS' || receipt.gate !== 'PASS'
      || !isDeepStrictEqual(scan.selection_preflight, receipt)) {
      return 'scan 與 receipt 的 PASS 內容不同'
    }
  } catch (error) { return `finalization 無法解析：${error.message}` }
  return null
}
// Bind actual bytes, not just declarations in a brief. Deliberately do not scan
// staged/: writing/title/self-review are a parallel lane, not card dependencies.
export function cardSourceSnapshot(root, ep) {
  const brief = read(path.join(root, ep, 'cowork/brief.research.json'))
  const declared = [...(brief.required_inputs ?? []), ...(brief.optional_inputs ?? []).filter(x => x.consumable === true)]
  const frozenMethods = Number(ep.slice(2)) >= 58 && hasBoundSourceFreeze({ podcastDir: root, episode: ep })
    ? readActiveBoundMethodSnapshots({ podcastDir: root, episode: ep }).inputs : null
  const frozenRoles = new Set((frozenMethods ?? []).map(input => input.role))
  const files = new Set(declared.filter(input => !frozenRoles.has(input.role)).map(input => input.path))
  for (const method of frozenMethods ?? []) files.add(method.snapshot_path)
  for (const name of ['cowork/brief.research.json', 'cowork/staged/research-pack.md', 'editorial-thesis.md',
    'market-pack.json', 'recording-market-pack.json', 'sector-board.json', 'editorial-intake.preclose.json',
    'editorial-intake.late-start.json', 'editorial-intake.postclose-delta.json',
    'research-mainline-shadow-issuance.json', 'research-mainline-shadow-settlement.json', 'biaotai-scan.json', 'selection-finalization.json',
    'selection-source-correction.json', 'superseded/selection-finalization-g1.json',
    'superseded/selection-preflight-g1.json', 'superseded/selection-first-pass-g1.json.gz',
    'frozen-calls.json', 'definition-lock.json', 'scoring-population.json',
    'verdicts.computed.json', 'reveal-adjudication.json']) files.add(`${ep}/${name}`)
  // A review of unchanged pixels is stale if the authoritative roster or scoring
  // inputs changed. Bind the originals, not the renderer's own card-data copy.
  for (const p of [...(frozenMethods ? [] : ['card-format-system.md']),
    'data/strategy-evaluation/research-mainline-shadow-policy-v1.json',
    'data/strategy-evaluation/research-mainline-shadow-index.json']) files.add(p)
  const definition = regular(root, `${ep}/definition-lock.json`)
    ? read(path.join(root, ep, 'definition-lock.json')) : null
  for (const key of ['source_contract_snapshot', 'source_published_snapshot']) {
    const p = definition?.scoring_population?.[key]?.path
    if (typeof p === 'string') files.add(p)
  }
  // The reveal card may rest on an owner confirmation kept with the source
  // episode (EP58 card② uses ep56/publication-confirmations); bind both.
  const sourceEp = definition?.scoring_population?.source_published_snapshot?.path?.split('/')[0]
  for (const owner of new Set([ep, ...(/^ep\d+$/.test(sourceEp ?? '') ? [sourceEp] : [])])) {
    const confirmations = path.join(root, owner, 'publication-confirmations')
    if (fs.existsSync(confirmations) && fs.lstatSync(confirmations).isDirectory() && !fs.lstatSync(confirmations).isSymbolicLink()) {
      for (const name of fs.readdirSync(confirmations)) {
        if (name.endsWith('.json')) files.add(`${owner}/publication-confirmations/${name}`)
      }
    }
  }
  return Object.fromEntries([...files].sort().map(p => [p, regular(root, p) ? sha(path.join(root, p)) : null]))
}
export function inspectCardSets(root, contract) {
  const epDir = path.join(root, contract.episodeArg)
  const manifest = regular(epDir, 'deliverables.json') ? read(path.join(epDir, 'deliverables.json')) : null
  const roles = contract.type.required_artifact_roles.filter(role => !NON_CARD_ROLES.includes(role))
  if (!roles.length || roles.some(role => !ROLES.includes(role))) throw new Error('UNKNOWN_OR_EMPTY_CARD_ROLES：先更新圖卡 consumer，不可縮小交付母體')
  const canonical = buildManifest(contract).artifacts
  const declared = new Map(roles.map(role => {
    // A role with fixed paths in the episode contract counts only a manifest
    // entry the contract itself accepts (Wednesday {window_end} included);
    // editing deliverables.json cannot redefine which images make it present.
    const fixed = Object.hasOwn(contract.type.manifest_artifacts, role) ? canonical[role] : null
    const value = manifest?.artifacts?.[role]
    const conforms = fixed === null || staticManifestDescriptorMatches(value, fixed)
    const concrete = fixed !== null && !strings(fixed).some(p => p.includes('{'))
    const descriptor = conforms ? value : concrete ? fixed : undefined
    return [role, { conforms, paths: strings(descriptor).filter(p => /\.(?:png|jpe?g|html?)$/i.test(p)) }]
  }))
  const owners = new Map()
  for (const [role, { paths }] of declared) for (const p of new Set(paths)) owners.set(p, [...(owners.get(p) ?? []), role])
  return roles.map(role => {
    const { conforms, paths } = declared.get(role)
    const requiredCount = ['weekly_scorecard', 'sector_board'].includes(role) ? 1 : 4
    const missing = paths.filter(p => !regular(epDir, p))
    if (!paths.length) missing.push(`deliverables.json#artifacts.${role}（未宣告任何卡面檔）`)
    if (!conforms) missing.push(`deliverables.json#artifacts.${role}（與 episode contract 固定路徑不符）`)
    for (const p of paths) if (owners.get(p).length > 1) missing.push(`${p}（同一檔被 ${owners.get(p).join('、')} 重複宣告）`)
    const images = paths.filter(p => isImage(p) && regular(epDir, p)).length
    const requiredInputs = role === 'friday_carousel' && Number(contract.episodeArg.slice(2)) >= 58
      ? ['biaotai-scan.json', 'selection-preflight.json', 'selection-first-pass.json', 'selection-finalization.json']
      : ROLE_INPUTS[role] ?? []
    const inputMissing = requiredInputs.filter(p => !regular(epDir, p))
    if (role === 'friday_carousel' && Number(contract.episodeArg.slice(2)) >= 58
      && !regular(epDir, 'research-mainline-shadow-issuance.json')
      && !regular(epDir, 'research-mainline-shadow-settlement.json')) {
      inputMissing.push('research-mainline-shadow-issuance.json／research-mainline-shadow-settlement.json（二擇一正式核對）')
    }
    const modernSourceReady = role !== 'friday_carousel' || Number(contract.episodeArg.slice(2)) < 58 || inputMissing.length === 0
    return { role, label: ROLE_LABELS[role], status: images >= requiredCount && missing.length === 0 && modernSourceReady ? 'PRESENT_UNVERIFIED' : 'MISSING',
      images, required_images: requiredCount, missing, ...(inputMissing.length ? { input_missing: inputMissing } : {}) }
  })
}
function snapshot(root, episode) {
  const files = ['recording-binding.json', 'market-pack.json', 'recording-market-pack.json', 'sector-board.json',
    'frozen-calls.json', 'published-calls.json', 'research-mainline-shadow-issuance.json', 'research-mainline-shadow-settlement.json',
    'editorial-intake.preclose.json', 'editorial-intake.postclose-delta.json',
    'cowork/brief.research.json', 'cowork/staged/research-pack.md']
  // These are forbidden writes by card models. Recording adoption may legitimately
  // update draft/title in parallel; its version is not a card research dependency.
  return Object.fromEntries(files.map(p => [p, regular(path.join(root, episode), p) ? sha(path.join(root, episode, p)) : null]))
}
function cardHashes(root, episode, roles) {
  const epDir = path.join(root, episode)
  if (!regular(epDir, 'deliverables.json')) return {}
  const manifest = read(path.join(epDir, 'deliverables.json'))
  const files = roles.flatMap(role => strings(manifest.artifacts?.[role])).filter(p => /\.(?:png|jpe?g|html?)$/i.test(p))
  return Object.fromEntries([...new Set(files)].sort().filter(p => regular(epDir, p)).map(p => [p, sha(path.join(epDir, p))]))
}
export function cardSubject(root, ep, roles = ROLES) { return digest(cardHashes(root, ep, roles)) }
function sourceBoundReview(ep) { return Number(ep.slice(2)) >= 58 }
function signedReview(file, subject, sourceDigest = null, requireSource = false) {
  if (!fs.existsSync(file)) return false
  const text = fs.readFileSync(file, 'utf8')
  const verdicts = [...text.matchAll(/^CARD_REVIEW_VERDICT:\s*(\S+)\s*$/gmu)]
  const subjects = [...text.matchAll(/^CARD_SUBJECT_SHA256:\s*([a-f0-9]{64})\s*$/gmu)]
  const sources = [...text.matchAll(/^CARD_SOURCE_SHA256:\s*([a-f0-9]{64})\s*$/gmu)]
  return verdicts.length === 1 && verdicts[0][1] === 'ACCEPT' && subjects.length === 1 && subjects[0][1] === subject
    && (!requireSource || (sources.length === 1 && sources[0][1] === sourceDigest))
}
// A shell wrapper can exit while its Claude/Codex descendant still writes.
// Never hand off the same job until the *whole* detached process group is gone.
export function processGroupAlive(pgid) {
  if (!Number.isInteger(pgid) || pgid <= 0) return true // malformed durable state fails closed
  try { process.kill(-pgid, 0); return true }
  catch (error) { return error.code !== 'ESRCH' }
}
async function waitGroupGone(pgid, graceMs) {
  const deadline = Date.now() + graceMs
  while (processGroupAlive(pgid)) {
    if (Date.now() >= deadline) return false
    await new Promise(resolve => setTimeout(resolve, 250))
  }
  return true
}
export function runChild(file, args, { cwd, log, env = process.env, timeoutMs = 20 * 60_000,
  groupGraceMs = 15_000, onSpawn = () => {} } = {}) {
  return new Promise(resolve => {
    const fd = fs.openSync(log, 'a', 0o600)
    let child
    try { child = spawn(file, args, { cwd, env, detached: true, stdio: ['ignore', fd, fd] }) }
    finally { fs.closeSync(fd) }
    const pgid = child.pid ?? null
    let spawnError = null
    try { if (pgid) onSpawn({ pid: pgid, pgid }) }
    catch (error) {
      spawnError = error
      try { process.kill(-pgid, 'SIGKILL') } catch {}
    }
    let expired = false
    let settled = false
    const timer = spawnError ? null : setTimeout(() => {
      expired = true
      if (!pgid) return
      try { process.kill(-pgid, 'SIGTERM') } catch {}
      setTimeout(() => { try { process.kill(-pgid, 'SIGKILL') } catch {} }, 3000).unref()
    }, timeoutMs)
    const settle = async (code, error = null) => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      if (expired && pgid) try { process.kill(-pgid, 'SIGKILL') } catch {}
      const gone = pgid === null ? true : await waitGroupGone(pgid, groupGraceMs)
      resolve({ code: spawnError ? 127 : expired ? 124 : code ?? 1,
        ...(error || spawnError ? { error: String(error ?? spawnError.message) } : {}), pid: pgid, pgid, group_gone: gone })
    }
    child.once('error', error => { void settle(127, error.message) })
    child.once('close', code => { void settle(code) })
  })
}
function checkStateStatus(jobDir) {
  const statePath = path.join(jobDir, 'latest.json')
  if (!fs.existsSync(statePath)) return null
  try {
    const state = read(statePath)
    if (!state || typeof state.status !== 'string') return null
    if (state.active_child) return {
      status: processGroupAlive(state.active_child.pgid) ? 'PROCESS_WAITING' : 'REVIEW_REQUIRED', state,
    }
    // --check is read-only, but must not hide a prior reviewer rejection behind
    // a green-looking inventory.  RUNNING is only trusted while its owner PID
    // is still alive; a dead owner is reported as a review-required interruption
    // without mutating the receipt.
    if (state.status === 'RUNNING') {
      const ownerPath = path.join(jobDir, '.worker-lock', 'owner.json')
      try {
        const owner = read(ownerPath)
        if (Number.isInteger(owner.pid) && pidAlive(owner.pid)) return { status: 'RUNNING', state }
      } catch {}
      return { status: 'REVIEW_REQUIRED', state, stale_running: true }
    }
    if (['REVIEW_REQUIRED', 'REPAIR_REQUIRED', 'INPUT_BLOCKED', 'WAITING_CARD_INPUT', 'PROTECTED_SOURCE_CHANGED',
      'SOURCE_DRIFT_REVIEW_REQUIRED', 'INPUT_CHANGED_REVIEW_REQUIRED', 'OUTPUT_CHANGED_REVIEW_REQUIRED',
      'LAUNCHER_UNAVAILABLE'].includes(state.status)) return { status: state.status, state }
    return null
  } catch { return { status: 'REVIEW_REQUIRED', state: null, state_invalid: true } }
}
export async function runCardJob({ podcastDir = DEFAULT_ROOT, workspaceRoot = path.resolve(DEFAULT_ROOT, '../../..'), now = new Date(), check = false,
  runner = runChild, groupAlive = processGroupAlive, diskSpace = null, producerBusy = releaseProducerBusy } = {}) {
  const root = path.resolve(podcastDir)
  const diskSpaceCheck = diskSpace ?? (() => diskSpaceSnapshot(
    [root, '/private/tmp'], Number(process.env.PODCAST_CARD_MIN_FREE_BYTES ?? DEFAULT_MIN_FREE_BYTES),
  ))
  const current = loadEpisodeContract({ podcastDir: root, episodeArg: 'auto' })
  const date = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei', dateStyle: 'short' }).format(now)
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Taipei', hour: '2-digit', hourCycle: 'h23' }).format(now))
  const inventory = inspectCardSets(root, current)
  const base = { episode: current.episodeArg, air_date: current.registry.air_date, sets: inventory, scope: 'card-production-only; does not imply recording, Notion or publishing' }
  if (check) {
    const state = checkStateStatus(path.join(root, 'data/card-jobs', current.episodeArg))
    const waitingAuthority = current.slotType === 'fri' && current.episode >= 58
      ? inventory.find(s => s.role === 'friday_carousel' && s.input_missing?.length) : null
    if (waitingAuthority && !['RUNNING', 'PROCESS_WAITING'].includes(state?.status)) {
      return { ...base, status: 'WAITING_CARD_INPUT',
        ...(state ? { prior_status: state.status } : {}),
        waiting_inputs: [{ role: waitingAuthority.role, label: waitingAuthority.label, missing: waitingAuthority.input_missing.map(p => `${current.episodeArg}/${p}`) }],
        next_action: `下週族群表態來源尚未正式核對：${waitingAuthority.input_missing.join('、')}。四張圖片若已存在也只是草稿；先補來源，原有互審退件／額度紀錄保留。`,
      }
    }
    if (state) return { ...base, status: state.status,
      ...(state.state?.next_action ? { next_action: state.state.next_action } : {}),
      ...(state.state?.input_errors ? { input_errors: state.state.input_errors } : {}),
      ...(state.stale_running ? { stale_running: true } : {}), ...(state.state_invalid ? { state_invalid: true } : {}) }
    return { ...base, status: inventory.every(s => s.status === 'PRESENT_UNVERIFIED') ? 'PRESENT_UNVERIFIED' : 'INCOMPLETE' }
  }
  if (current.episode < 55 || current.registry.air_date !== date || !['planned', 'in_production'].includes(current.registry.status) || hour < 15 || hour >= 23) return { ...base, status: 'NOT_DUE' }
  const ep = current.episodeArg
  try {
    fs.lstatSync(path.join(root, ep, AUTHOR_TRANSACTION_RELATIVE))
    return { ...base, status: 'AUTHOR_TRANSACTION_BLOCKED' }
  } catch (error) {
    if (error.code !== 'ENOENT') return { ...base, status: 'AUTHOR_TRANSACTION_BLOCKED', error: error.message }
  }
  try {
    fs.lstatSync(path.join(root, ep, 'cowork/inbox-transaction.json'))
    return { ...base, status: 'INBOX_TRANSACTION_BLOCKED' }
  } catch (error) {
    if (error.code !== 'ENOENT') return { ...base, status: 'INBOX_TRANSACTION_BLOCKED', error: error.message }
  }
  const briefPath = path.join(root, ep, 'cowork/brief.research.json')
  if (!regular(path.join(root, ep), 'cowork/brief.research.json')) return { ...base, status: 'WAITING_RAW_DATA' }
  // 週五預判卡需研究者已選定的主張；等 research，不等完整口播稿。
  if (current.slotType === 'fri' && !regular(path.join(root, ep), 'cowork/staged/research-pack.md')) return { ...base, status: 'WAITING_RESEARCH' }
  // 有既存雙模型出卡 receipt 也仍透過下面的獨立 checker 驗，不能因檔名在就重寫。
  const jobDir = path.join(root, 'data/card-jobs', ep)
  fs.mkdirSync(jobDir, { recursive: true })
  const previousPath = path.join(jobDir, 'latest.json')
  if (fs.existsSync(previousPath)) {
    const previous = read(previousPath)
    if (previous.active_child && groupAlive(previous.active_child.pgid)) {
      return { ...base, status: 'PROCESS_WAITING', active_child: previous.active_child,
        next_action: '前輪圖卡子程序仍存活，不啟動第二個模型；待整個 process group 消失後由下一個 tick 接續。' }
    }
  }
  const workerLock = path.join(jobDir, '.worker-lock')
  // A killed process can leave the directory lock and RUNNING receipt behind.
  // Recover only after proving its recorded PID is gone; never use mtime.
  const recovery = reconcileOrphanedCardRun({ podcastDir: root, episode: ep, now })
  if (recovery.status === 'WORKER_BUSY') return { ...base, status: 'WORKER_BUSY', owner: recovery.owner }
  try {
    fs.mkdirSync(workerLock)
  } catch (error) {
    if (error.code === 'EEXIST') return { ...base, status: 'WORKER_BUSY' }
    throw error
  }
  fs.writeFileSync(path.join(workerLock, 'owner.json'), JSON.stringify({ pid: process.pid, started_at: now.toISOString() }) + '\n', { mode: 0o600 })
  try {
  const statePath = path.join(jobDir, 'latest.json')
  const prior = fs.existsSync(statePath) ? read(statePath) : null
  if (prior?.active_child && groupAlive(prior.active_child.pgid)) {
    return { ...base, status: 'PROCESS_WAITING', active_child: prior.active_child,
      next_action: '前輪圖卡子程序仍存活，不啟動第二個模型；待整個 process group 消失後由下一個 tick 接續。' }
  }
  const inputSha = sha(briefPath)
  let sourceHashes
  try { sourceHashes = cardSourceSnapshot(root, ep) } catch (error) {
    const message = `卡片來源快照無法驗證：${error.message}`
    if (prior?.status === 'INPUT_BLOCKED' && prior.input_sha256 === inputSha
      && prior.input_errors?.length === 1 && prior.input_errors[0] === message) {
      return { ...prior, ...base, unchanged_blocker: true, rechecked_at: now.toISOString() }
    }
    const blocked = { ...base, input_sha256: inputSha, attempts: prior?.attempts ?? 0,
      status: 'INPUT_BLOCKED', input_errors: [message], input_error_count: 1,
      next_action: 'Code 修復或核對當集方法快照；不重綁已消費 brief，不啟動圖卡模型。' }
    atomic(statePath, blocked)
    return blocked
  }
  const sourceDigest = digest(sourceHashes)
  const sourcesSame = prior?.source_sha256 && digest(prior.source_sha256) === digest(sourceHashes)
  // A blocked brief may stay unchanged across many ten-minute ticks. Recheck
  // the actual current brief (including builder/code changes), but do not
  // spawn another checker or append the same failure to a new attempt log.
  // A changed brief, source, or error set takes the normal path below.
  if (prior?.status === 'INPUT_BLOCKED' && !prior.active_child && prior.input_sha256 === inputSha && sourcesSame
    && Array.isArray(prior.input_errors) && prior.input_errors.length > 0) {
    try {
      const { checkCoworkBrief } = await import('./check-cowork-brief.mjs')
      const current = checkCoworkBrief({ podcastDir: root, episodeArg: ep, phase: 'research' })
      if (!current.ok && digest(current.errors) === digest(prior.input_errors)) {
        return { ...prior, ...base, unchanged_blocker: true, rechecked_at: now.toISOString() }
      }
    } catch {
      // A checker exception is new evidence; let the normal path record it.
    }
  }
  const attempt = (prior?.attempts ?? 0) + 1
  const result = { ...base, input_sha256: inputSha, source_sha256: sourceHashes, attempts: prior?.attempts ?? 0, started_at: now.toISOString(), status: 'CHECKING_INPUT', steps: [], model_usage_history: prior?.model_usage_history ?? [],
    ...(prior && (prior.model_usage_history_incomplete || !Array.isArray(prior.model_usage_history)) ? { model_usage_history_incomplete: true } : {}) }
  if (prior?.active_child && MODEL_STEPS.has(prior.active_child.label)) {
    const child = prior.active_child
    const last = result.model_usage_history.at(-1)
    const alreadyRecorded = prior.status === 'PROCESS_WAITING' &&
      last?.attempt === prior.attempts && last?.label === child.label
    if (!alreadyRecorded) result.model_usage_history.push({
      attempt: prior.attempts ?? null, label: child.label ?? 'unknown-card',
      usage_status: 'missing_parent_died', duration_ms: null, usage: null,
    })
  }
  const persist = () => atomic(statePath, result)
  persist()
  const exec = async (label, file, args, cwd = root, env = process.env) => {
    const log = path.join(jobDir, `attempt-${attempt}.log`)
    const offset = fs.existsSync(log) ? fs.statSync(log).size : 0
    const started = Date.now()
    const response = await runner(file, args, { cwd, log, env,
      onSpawn: child => { result.active_child = { ...child, label }; persist() } })
    const durationMs = Date.now() - started
    const logSlice = MODEL_STEPS.has(label) ? readModelLogSlice(log, offset) : null
    const usage = logSlice ? cardModelUsage(logSlice.text, label) : null
    const usageStatus = !MODEL_STEPS.has(label) ? null : response.code === 127 && response.error
      ? 'not_started' : usage ? 'recorded' : response.code === 124 ? 'missing_killed' : 'missing_receipt'
    const step = { label, code: response.code, error: response.error ?? null, duration_ms: durationMs,
      ...(response.pgid ? { pgid: response.pgid, group_gone: response.group_gone } : {}) }
    result.steps.push(step)
    if (MODEL_STEPS.has(label)) result.model_usage_history.push({
      attempt, label, duration_ms: durationMs, usage, usage_status: usageStatus,
      log_offset_start: offset, log_offset_end: logSlice.end, log_truncated: logSlice.truncated,
    })
    if (response.group_gone === false) {
      result.active_child = { pid: response.pid, pgid: response.pgid, label }
      result.status = 'PROCESS_WAITING'
      result.next_action = '前輪圖卡子程序仍存活，不啟動第二個模型；待整個 process group 消失後由下一個 tick 接續。'
      persist()
      throw Error('CARD_CHILD_PROCESS_ALIVE')
    }
    delete result.active_child
    persist()
    return response.code === 0
  }
  if (!await exec('research-input-check', process.execPath, [path.join(root, 'tools/check-cowork-brief.mjs'), '--episode', ep, '--phase', 'research', '--check'])) {
    // The child log has the detailed failure, but latest.json and desktop
    // notifications are the actual operator surfaces. Re-run read-only only
    // on failure; never rebind a consumed brief or buy a model attempt.
    let detail
    try {
      const { checkCoworkBrief } = await import('./check-cowork-brief.mjs')
      detail = checkCoworkBrief({ podcastDir: root, episodeArg: ep, phase: 'research' })
    }
    catch (error) { detail = { errors: [`brief 診斷失敗：${error.message}`] } }
    result.input_errors = detail.errors ?? []
    result.input_error_count = result.input_errors.length
    const roles = [...new Set(result.input_errors.flatMap(error => [...error.matchAll(/role=([^\s]+)/gu)].map(match => match[1])))]
    result.next_action = roles.length
      ? `Code 核對 research brief 來源漂移：${roles.join('、')}；不要重抓行情或改已凍結 brief，先查當版來源與消費順序。`
      : `Code 查看 research-input-check 當輪 log 與 input_errors；不要重抓行情或改已凍結 brief。`
    result.status = 'INPUT_BLOCKED'; persist(); return result
  }
  if (current.slotType === 'fri' && !await exec('research-output-check', process.execPath, [path.join(root, 'tools/check-cowork-staged.mjs'), '--episode', ep, '--phase', 'research', '--check'])) {
    result.status = 'INPUT_BLOCKED'; persist(); return result
  }
  if (current.slotType === 'fri' && Number(ep.slice(2)) >= 58) {
    const finalizationError = fridayFinalizationInputError(root, ep)
    if (finalizationError) {
      result.status = 'WAITING_CARD_INPUT'
      result.model_calls = 0
      result.waiting_inputs = [{ role: 'friday_carousel', label: '下週族群表態', missing: [finalizationError] }]
      result.next_action = `下週族群表態未取得 exact finalization：${finalizationError}。不啟動圖卡模型；Code 核對來源與既有 append-once 登記，不得重簽舊紀錄。`
      persist()
      return result
    }
  }
  const verifyGates = async () => {
    let good = true
    for (const gate of CARD_GATES) if (!await exec(gate, process.execPath, [path.join(root, `tools/${gate}.mjs`), ep])) good = false
    return good
  }
  // After the automatic budget is exhausted, a scoped human repair can be
  // accepted without buying another model round. Both reviewers must sign the
  // exact current pixels and (from EP58) the exact current research snapshot.
  if ((prior?.attempts ?? 0) >= 2 && inventory.every(s => s.status === 'PRESENT_UNVERIFIED')) {
    const subject = cardSubject(root, ep, inventory.map(s => s.role))
    const candidates = [prior?.review_paths ?? [], [
      path.relative(root, path.join(jobDir, 'manual-claude-review.md')),
      path.relative(root, path.join(jobDir, 'manual-codex-review.md')),
    ]]
    const reviews = candidates.find(paths => paths.length === 2
      && paths.every(p => regular(root, p) && signedReview(path.join(root, p), subject, sourceDigest, sourceBoundReview(ep)))
      && (sourceBoundReview(ep) || sourcesSame))
    if (reviews) {
      const good = await verifyGates()
        && digest(cardSourceSnapshot(root, ep)) === sourceDigest
        && cardSubject(root, ep, inventory.map(s => s.role)) === subject
      if (good) {
        result.status = 'CARDS_VERIFIED'
        result.output_sha256 = cardHashes(root, ep, inventory.map(s => s.role))
        result.review_paths = reviews
        result.finished_at = new Date().toISOString()
        persist()
        return { ...result, status: 'ALREADY_VERIFIED' }
      }
    }
  }
  if (prior?.status === 'CARDS_VERIFIED' && prior.input_sha256 === inputSha && sourcesSame) {
    const hashes = cardHashes(root, ep, inventory.map(s => s.role))
    const subject = digest(hashes)
    const reviews = prior.review_paths ?? []
    const same = Object.keys(hashes).length > 0 && digest(hashes) === digest(prior.output_sha256)
      && inventory.every(s => s.status === 'PRESENT_UNVERIFIED')
      && reviews.length === 2 && reviews.every(p => regular(root, p) && signedReview(path.join(root, p), subject, sourceDigest, sourceBoundReview(ep)))
    result.status = same && await verifyGates() ? 'CARDS_VERIFIED' : 'OUTPUT_CHANGED_REVIEW_REQUIRED'
    if (digest(cardSourceSnapshot(root, ep)) !== digest(sourceHashes)) result.status = 'INPUT_CHANGED_REVIEW_REQUIRED'
    if (digest(cardHashes(root, ep, inventory.map(s => s.role))) !== subject) result.status = 'OUTPUT_CHANGED_REVIEW_REQUIRED'
    if (result.status === 'CARDS_VERIFIED') Object.assign(result, { output_sha256: hashes, review_paths: reviews })
    persist()
    return { ...result, status: result.status === 'CARDS_VERIFIED' ? 'ALREADY_VERIFIED' : result.status }
  }
  // An episode gets at most two automatic paid rounds, even if its research or
  // output changes afterward. Otherwise every changed image reopens the budget.
  // Code can inspect the new version and repair it explicitly; the scheduler
  // must not silently buy a third review.
  const waiting = inventory.filter(s => s.status !== 'PRESENT_UNVERIFIED' && s.input_missing?.length)
  const actionable = inventory.filter(s => s.status !== 'PRESENT_UNVERIFIED' && !s.input_missing?.length)
  if ((prior?.attempts ?? 0) >= AUTOMATIC_ROUNDS && waiting.length) {
    result.status = 'WAITING_CARD_INPUT'
    result.model_calls = 0
    result.waiting_inputs = waiting.map(s => ({ role: s.role, label: s.label, missing: s.input_missing.map(p => `${ep}/${p}`) }))
    result.next_action = '圖卡模型額度已用完，但先決來源仍缺；來源正式核對後交 Code 定點修卡並重簽兩方當版審核，不自動購買第三輪。'
    persist(); return result
  }
  if ((prior?.attempts ?? 0) >= AUTOMATIC_ROUNDS) {
    result.status = 'REPAIR_REQUIRED'
    result.reason = 'automatic_review_budget_exhausted'
    result.next_action = '同集兩輪自動圖卡互審額度已用完；Code 定點修卡後，兩位審核者分別在 data/card-jobs/本集/manual-claude-review.md、manual-codex-review.md 簽當版 CARD_SUBJECT_SHA256；EP58 起還須簽 CARD_SOURCE_SHA256。下一個 tick 只跑 gate 驗收，不自動購買第三輪。'
    persist(); return result
  }
  // The last automatic round is reserved for a set that can actually be
  // completed. Waiting spends no attempt; the next tick after the upstream
  // file appears runs it. This never resets or adds rounds.
  // The first paid round may build independent sets in parallel, but never
  // spend it merely asking for a carousel whose scanner has not issued yet.
  if (waiting.length && (attempt >= AUTOMATIC_ROUNDS || actionable.length === 0)) {
    result.status = 'WAITING_CARD_INPUT'
    result.model_calls = 0
    result.waiting_inputs = waiting.map(s => ({ role: s.role, label: s.label, missing: s.input_missing.map(p => `${ep}/${p}`) }))
    result.next_action = `${attempt >= AUTOMATIC_ROUNDS ? '最後一輪' : '第一輪'}自動圖卡保留給有來源的工作：${waiting.map(s => `${s.label} 缺 ${s.input_missing.join('、')}`).join('；')}。`
      + `掃描器在播出日 20:00 前拒跑；20:30 本機 release 排程自動補跑。若排程失敗，Code 才手動跑 /bin/bash tools/podcast-release-trigger.sh（同一把 producer lock）；產出後下一個 tick 自動接續，不重置額度。`
    persist(); return result
  }
  if (current.slotType === 'fri' && producerBusy(root)) {
    result.status = 'WAITING_CARD_INPUT'
    result.model_calls = 0
    result.next_action = 'producer lock 仍由盤後或 release 原料交易持有，暫停付費圖卡模型；待交易結束再讀正式掃描與定案，下一個 tick 接續。'
    persist(); return result
  }
  // Inventory and source SHA were read before two subprocess checks. A failed
  // release may have rolled back finalization and unlocked in that interval.
  // Re-read exact source bytes after the lock probe, before buying the round.
  let freshSources
  try { freshSources = cardSourceSnapshot(root, ep) }
  catch (error) {
    result.status = 'WAITING_CARD_INPUT'
    result.model_calls = 0
    result.next_action = `圖卡原料正在變動（${error.message}）；不買模型，下個 tick 重驗。`
    persist(); return result
  }
  if (digest(freshSources) !== sourceDigest) {
    result.status = 'WAITING_CARD_INPUT'
    result.model_calls = 0
    result.next_action = '上游原料在來源檢查與圖卡啟動之間改版或回滾；不買模型，下個 tick 重新盤點當版。'
    persist(); return result
  }
  // Card production can call up to three model processes.  Fail before the
  // first paid call when the same Mac cannot safely create their temp files.
  // Do not consume an attempt or pretend the existing cards were reviewed.
  const disk = diskSpaceCheck()
  if (!disk?.ok) {
    result.status = 'WAITING_DISK_SPACE'
    result.model_calls = 0
    result.disk_space = disk ?? { ok: false }
    result.next_action = `磁碟可用空間低於門檻 ${disk?.min_free_bytes ?? 'unknown'} bytes；不叫模型，清理後由下一個 tick 重試。`
    persist()
    return result
  }
  result.attempts = attempt; result.status = 'RUNNING'; persist()
  const before = snapshot(root, ep)
  const requirements = waiting.length && attempt === 1
    ? `本集 ${ep} (${current.registry.air_date}) 第一輪只做有資料的缺件：${actionable.map(s => s.role).join('、')}。${waiting.map(s => `${s.role} 缺 ${s.input_missing.join('、')}`).join('；')}，這輪不得繪製、推定名單或拿前集代替。整集最終仍須交齊 ${inventory.map(s => s.role).join('、')}，缺料那組留到上游定案後的下一輪。`
    : `本集 ${ep} (${current.registry.air_date}) 的全部 ${inventory.length} 組圖卡：${inventory.map(s => s.role).join('、')}。`
  const methodRead = Number(ep.slice(2)) >= 58 && hasBoundSourceFreeze({ podcastDir: root, episode: ep })
    ? `先讀 ${root}/${ep}/cowork/method-snapshots/manifest.json，並按 role 的 snapshot_path 讀 cowork_workflow、episode_playbook、production_guideline、audience_and_tone、voice_profile、card_format_system；card-process receipt 的 audited 須填實際讀過的這三份受眾／口吻／卡面 snapshot_path 與本集 audience-brief.json，不得拿 root 路徑冒充；不要改讀 root 當下的新版本。`
    : `先讀 ${root}/cowork-workflow.md、EPISODE-PLAYBOOK.md 的本集集型圖卡規範、production-guideline.md。`
  const cardFormatReference = Number(ep.slice(2)) >= 58 && hasBoundSourceFreeze({ podcastDir: root, episode: ep })
    ? '當集 manifest 裡 card_format_system 的 snapshot_path' : 'card-format-system.md'
  let shared = `${methodRead}並看近期核准圖卡。\n${requirements}\n原料入口 ${briefPath}。Code 負責圖卡，本機 Claude Code 主筆寫稿，彼此獨立。禁止改任何廣播稿、標題敘述、主筆工作目錄、研究 brief、行情 canonical、registry、tools、排程、錄音；禁止 OCR、Notion、發布、git commit。只改本集圖卡及必要的卡面 manifest/scoped review。若共用 audience brief 修改會牽動寫稿，留下具體衝突，不代改。資料只取當期已驗證原料；絕不沿用前集數值或捏造新聞抓取時間、URL、核准、另一模型評語。缺觀點證據可明講缺口，不能亂選股或假造命中。用既有 renderer。每個 scope 都要實際圖片、貼文與來源對照。第一組完成後繼續其他組；三組全部列入 manifest，再做全體收據。20 分鐘內完成本輪並在 ${jobDir} 留下具體待辦；不要複製大音檔或整個repo。\n`
    + `週五卡先完整讀 ${cardFormatReference} §4.1：Q1 只能投影正式 research-mainline issuance；缺發行紀錄不等於 CASH，禁止回退 scanner.main_ranking 或強迫每格兩檔。Q2–Q4 保留已核定 scanner 原名單及順序。渲染不得寫 frozen-calls.json、published-calls.json 或研究 issuance；公開卡不放內部策略門檻。卡②必須核對前週公開卡的母體，不能拿方法介紹冒充開獎；缺公開存證不能宣稱未發布。週曆與交易日分開，休市日不當成交／收盤日。事件公布時間若晚於卡面要做決策的截止時間，不得寫成該決策的原因；大盤外資總額只代表總體風險，不替單一產業的買盤和獲利下結論。封面先找出當期兩項已驗事實的矛盾，避免只列事件目錄或看漲說漲。\n`
    + `圖卡不讀未定稿口吻；主張以 research-pack 及 editorial-thesis 為準。已完成 scope 只修受影響部分。審核原文末附唯一一行 CARD_REVIEW_VERDICT: ACCEPT 或 REJECT，並附工具實算：node tools/run-podcast-card-job.mjs --subject ${ep}（cwd=${root}），輸出 CARD_SUBJECT_SHA256${sourceBoundReview(ep) ? ' 與 CARD_SOURCE_SHA256，兩行都須照實簽入' : ''}；只有全部問題解決、自己實際看過最終圖才簽 ACCEPT。\n`
  if (waiting.length && attempt === 1) shared = shared.replace('第一組完成後繼續其他組；三組全部列入 manifest，再做全體收據。', '只完成本輪有來源的 scope；缺上游組不繪製、不登記為已完成，整集收據維持未完成。')
  const producerBrief = path.join(jobDir, `producer-${attempt}.md`)
  fs.writeFileSync(producerBrief, `${shared}\n你是 Claude Code 主責產製者。反駁只做一組/只跑gate算完成的想法。查看已完成部分避免重做，${waiting.length && attempt === 1 ? '完成本輪有來源的 scope；缺上游組等待下一輪' : '完成所有 scope'}。${attempt > 1 ? `先互讀 ${jobDir}/codex-review-${attempt - 1}.md，逐項同意或提出具體反證並解決分歧。` : ''}你只能記自己的審核，Codex 下一階段會獨立反證。最終原文寫 ${jobDir}/claude-review-${attempt}.md。`)
  const produced = await exec('claude-card-production', '/bin/bash', [path.join(workspaceRoot, 'scripts/launch-claude.sh'), '--local', producerBrief], workspaceRoot, { ...process.env, ...CLAUDE_MODEL_ENV, CLAUDE_LOCAL_OUTPUT_FORMAT: 'json' })
  const reviewerBrief = path.join(jobDir, `reviewer-${attempt}.md`)
  fs.writeFileSync(reviewerBrief, `${shared}\n你是 Codex 獨立卡面驗收者，先讀 ${jobDir}/claude-review-${attempt}.md，逐組用眼睛看實際 PNG/JPG，對照數字、日期、來源與敘事。請實質反駁並只修圖卡需要修的地方，紀錄你的原文 ${jobDir}/codex-review-${attempt}.md；不得幫 Claude 簽名。Claude 產製程序成功=${produced}；失敗也先核對已交付再補缺件。跑既有來源綁定/visual/card-process/QA，審核不得只補收據。若有實質分歧，記到該檔供下一輪 Claude 互讀回應。`)
  await exec('codex-card-review', '/bin/bash', [path.join(workspaceRoot, 'scripts/launch-codex.sh'), '--local', reviewerBrief], workspaceRoot)
  const subject = cardSubject(root, ep, inventory.map(s => s.role))
  let claudeReview = path.join(jobDir, `claude-review-${attempt}.md`)
  const codexReview = path.join(jobDir, `codex-review-${attempt}.md`)
  if (signedReview(codexReview, subject, sourceDigest, sourceBoundReview(ep)) && !signedReview(claudeReview, subject, sourceDigest, sourceBoundReview(ep))) {
    claudeReview = path.join(jobDir, `claude-final-review-${attempt}.md`)
    const confirm = path.join(jobDir, `confirm-${attempt}.md`)
    fs.writeFileSync(confirm, `${shared}\n唯讀複核Codex最後版本及 ${codexReview}，不再改圖。逐項同意或反駁；只有同意且實看最後成品才附 CARD_SUBJECT_SHA256: ${subject}${sourceBoundReview(ep) ? ` 與 CARD_SOURCE_SHA256: ${sourceDigest}` : ''}。未解分歧不簽。原文寫 ${claudeReview}。`)
    await exec('claude-final-review', '/bin/bash', [path.join(workspaceRoot, 'scripts/launch-claude.sh'), '--local', confirm], workspaceRoot, { ...process.env, ...CLAUDE_MODEL_ENV, CLAUDE_LOCAL_OUTPUT_FORMAT: 'json' })
  }
  // spawn 本身失敗可證明模型沒啟動；wrapper 的一般 exit 127 不足以推定零成本。
  const modelSteps = result.steps.filter(s => ['claude-card-production', 'codex-card-review'].includes(s.label))
  if (modelSteps.length === 2 && modelSteps.every(s => s.code === 127 && s.error)) {
    result.attempts = prior?.attempts ?? 0
    result.status = 'LAUNCHER_UNAVAILABLE'; persist(); return result
  }
  const after = snapshot(root, ep)
  const changed = Object.entries(before).filter(([relative, hash]) => after[relative] !== hash).map(([relative]) => relative)
  if (changed.length || digest(cardSourceSnapshot(root, ep)) !== digest(sourceHashes)) {
    result.status = 'PROTECTED_SOURCE_CHANGED'
    result.changed = changed; persist(); return result
  }
  result.sets = inspectCardSets(root, current)
  let good = result.sets.every(s => s.status === 'PRESENT_UNVERIFIED')
    && signedReview(claudeReview, subject, sourceDigest, sourceBoundReview(ep)) && signedReview(codexReview, subject, sourceDigest, sourceBoundReview(ep))
    && subject === cardSubject(root, ep, inventory.map(s => s.role))
  if (!await verifyGates()) good = false
  if (digest(cardSourceSnapshot(root, ep)) !== digest(sourceHashes)) good = false
  if (subject !== cardSubject(root, ep, inventory.map(s => s.role))) good = false
  result.status = good ? 'CARDS_VERIFIED' : 'REVIEW_REQUIRED'
  result.output_sha256 = cardHashes(root, ep, inventory.map(s => s.role))
  result.review_paths = [claudeReview, codexReview].map(p => path.relative(root, p))
  result.finished_at = new Date().toISOString()
  persist()
  return result
  } catch (error) {
    if (error.message === 'CARD_CHILD_PROCESS_ALIVE') return read(path.join(jobDir, 'latest.json'))
    throw error
  } finally {
    try { fs.rmSync(workerLock, { recursive: true, force: false }) } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv[2] === '--reconcile' && /^ep\d+$/.test(process.argv[3] ?? '') && process.argv.length === 4) {
      console.log(JSON.stringify(reconcileOrphanedCardRun({ episode: process.argv[3] }), null, 2))
      process.exit(0)
    }
    if (process.argv[2] === '--subject' && /^ep\d+$/.test(process.argv[3] ?? '') && process.argv.length === 4) {
      console.log(`CARD_SUBJECT_SHA256: ${cardSubject(DEFAULT_ROOT, process.argv[3])}`)
      if (sourceBoundReview(process.argv[3])) console.log(`CARD_SOURCE_SHA256: ${digest(cardSourceSnapshot(DEFAULT_ROOT, process.argv[3]))}`)
      process.exit(0)
    }
    if (process.argv.slice(2).some(a => a !== '--check')) throw new Error('只接受 --check；正式執行由排程與 OS lock 保護')
    const result = await runCardJob({ check: process.argv.includes('--check') })
    console.log(JSON.stringify(result, null, 2))
    if (['LAUNCHER_UNAVAILABLE', 'INPUT_BLOCKED', 'WAITING_CARD_INPUT', 'WAITING_DISK_SPACE', 'PROCESS_WAITING', 'REPAIR_REQUIRED', 'REVIEW_REQUIRED', 'PROTECTED_SOURCE_CHANGED', 'SOURCE_DRIFT_REVIEW_REQUIRED', 'INPUT_CHANGED_REVIEW_REQUIRED', 'OUTPUT_CHANGED_REVIEW_REQUIRED'].includes(result.status)) process.exitCode = 1
  } catch (error) { console.error(`CARD_JOB_BLOCKED ${error.message}`); process.exitCode = 2 }
}
