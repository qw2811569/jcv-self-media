#!/usr/bin/env node

import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

import { assertIsolatedReplayRoot, requireExplicitReplayMode } from './check-replay-isolation.mjs'
import { checkCoworkBrief } from './check-cowork-brief.mjs'
import { checkCoworkStaged } from './check-cowork-staged.mjs'
import {
  CoworkReceiptError,
  reconcileCoworkHandoffReceipt,
  reportAutomaticReconcile,
} from './lib/cowork-handoff-receipt.mjs'

const DEFAULT_PODCAST_DIR = path.resolve(import.meta.dirname, '..')
const PHASES = new Set(['research', 'writing'])
const MODES = new Set(['prepare', 'check'])
// EP54 起 Friday 正式跑 selection validation sequence；EP52 是 pilot，由 root 明示手動跑一次，
// 不在這裡自動觸發，也不另外開 timer — 這支 prepare 是唯一 writer。
const SELECTION_VALIDATION_FIRST_EPISODE = 54
// EP54 起 Friday writing prepare 由 Code 把主筆 staged 事件裁決升格成 canonical 事件檔；
// EP52 pilot 的兩份 canonical 是 root 手寫，不追溯。
const FRIDAY_EVENT_PROMOTION_FIRST_EPISODE = 54

export class CoworkHandoffError extends Error {
  constructor(message, exitCode = 1) {
    super(message)
    this.name = 'CoworkHandoffError'
    this.exitCode = exitCode
  }
}

function fail(message, exitCode = 1) {
  throw new CoworkHandoffError(message, exitCode)
}

function readRegistry(podcastDir) {
  const file = path.join(podcastDir, 'episode-registry.json')
  let stats
  try {
    stats = fs.lstatSync(file)
  } catch (error) {
    fail(`episode-registry.json 缺檔：${error.message}`)
  }
  if (stats.isSymbolicLink() || !stats.isFile()) {
    fail('episode-registry.json 必須是 regular file 且不得為 symlink')
  }
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (error) {
    fail(`episode-registry.json 解析失敗：${error.message}`)
  }
}

// Consumer-only: never executes prepare, writes files, dispatches models or claims publication.
export function inspectCoworkHandoff({
  podcastDir = DEFAULT_PODCAST_DIR, episodeArg = 'auto', now = new Date(), replay = false,
  briefChecker = checkCoworkBrief, stagedChecker = checkCoworkStaged,
}) {
  const root = path.resolve(podcastDir)
  requireExplicitReplayMode(root, replay)
  const registry = readRegistry(root)
  const episode = episodeArg === 'auto' ? registry.active_episode : episodeArg
  if (!/^ep[1-9][0-9]*$/u.test(episode ?? '')) fail('episode 必須是 auto 或 ep<N>', 2)
  const entry = registry.episodes?.[episode]
  if (!entry) fail(`episode-registry 缺 entry=${episode}`)
  if (!Number.isFinite(now.getTime())) fail('status now 無效', 2)
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
  const weekday = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Taipei', weekday: 'short' }).format(now).toLowerCase()
  const result = (state, nextAction, errors = []) => ({
    episode, air_date: entry.air_date, checked_at: now.toISOString(), state,
    next_action: nextAction, errors, read_only: true,
    scope: 'Cowork staged preparation and self-review evidence; not recording-ready, mutual review or Notion delivery',
  })
  if (replay) assertIsolatedReplayRoot({ podcastDir: root, episodeArg: episode })
  else if (episode !== registry.active_episode || !['planned', 'in_production'].includes(entry.status) ||
    entry.air_date !== today || !['wed', 'fri'].includes(entry.slot_type) || entry.slot_type !== weekday) {
    return result('SKIPPED', '非本日 active 待製作集，保留既有稿件，不寫入')
  }
  // The host can finish recording before uploading audio. Preserve that state
  // without fabricating an audio binding or changing the publication registry.
  const completed = path.join(root, episode, 'cowork/recording-completed.json')
  let completedObserved = false
  try {
    const stat = fs.lstatSync(completed)
    completedObserved = true
    const relative = path.relative(fs.realpathSync(root), fs.realpathSync(completed))
    if (!stat.isFile() || stat.isSymbolicLink() || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
      throw Error('recording-completed 路徑不安全')
    }
    const receipt = JSON.parse(fs.readFileSync(completed, 'utf8'))
    if (receipt.schema_version !== 'host-recording-completed/v1' || receipt.episode !== episode ||
      receipt.air_date !== entry.air_date || receipt.source !== 'direct-user-message' ||
      typeof receipt.owner_words !== 'string' || !receipt.owner_words.trim() ||
      !Number.isFinite(Date.parse(receipt.observed_at)) || Date.parse(receipt.observed_at) > now.getTime()) {
      throw Error('recording-completed 身分／日期／本人確認不完整')
    }
    return result('RECORDED_PROTECTED', '本人已確認錄完，停止錄前改稿與自動採用；音檔綁定與逐字稿走錄後流程，不補造錄前通過')
  } catch (error) {
    if (completedObserved || error.code !== 'ENOENT') return result('RECORDING_STATE_BLOCKED', '錄完聲明無法確認，保留稿件並交 Code 檢查', [error.message])
  }
  const binding = path.join(root, episode, 'recording-binding.json')
  let bindingObserved = false
  try {
    const stat = fs.lstatSync(binding)
    bindingObserved = true
    if (!stat.isFile() || stat.isSymbolicLink()) {
      return result('RECORDING_STATE_BLOCKED', '錄音綁定路徑異常，保留稿件並交 Code 檢查')
    }
    const relative = path.relative(fs.realpathSync(root), fs.realpathSync(binding))
    if (relative.startsWith(`..${path.sep}`) || relative === '..' || path.isAbsolute(relative)) {
      return result('RECORDING_STATE_BLOCKED', '錄音綁定路徑異常，保留稿件並交 Code 檢查')
    }
    JSON.parse(fs.readFileSync(binding, 'utf8'))
    return result('RECORDED_PROTECTED', '已有錄音綁定，保留已錄版本；錄後加工另走原流程，不重新寫稿')
  } catch (error) {
    if (bindingObserved || error.code !== 'ENOENT') return result('RECORDING_STATE_BLOCKED', '錄音綁定無法確認，保留稿件並交 Code 檢查', [error.message])
  }
  const base = path.join(root, episode, 'cowork')
  // A writer guard alone does not protect every reader (notably cards). A
  // durable marker stops independent consumers after interrupted adoption too.
  try {
    fs.lstatSync(path.join(base, 'inbox-transaction.json'))
    return result('INBOX_TRANSACTION_BLOCKED', '免 VM 收件採用尚未完成；由 Code 核對交易紀錄，保留稿件與鎖，不搶占')
  } catch (error) {
    if (error.code !== 'ENOENT') return result('INBOX_TRANSACTION_BLOCKED', '無法確認免 VM 採用狀態，停止消費', [error.message])
  }
  const has = relative => {
    const file = path.join(base, relative)
    let observed = false
    try {
      const stat = fs.lstatSync(file)
      observed = true
      if (!stat.isFile() || stat.isSymbolicLink()) fail(`consumer path 不是 root 內 regular file：${relative}`)
      const real = path.relative(fs.realpathSync(root), fs.realpathSync(file))
      if (real === '..' || real.startsWith(`..${path.sep}`) || path.isAbsolute(real)) fail(`consumer path 不是 root 內 regular file：${relative}`)
      return true
    } catch (error) { if (!observed && error.code === 'ENOENT') return false; throw error }
  }
  if (!has('brief.research.json')) return result('INPUT_BLOCKED', '等待原料程式交 research brief；Cowork 不執行 research prepare')
  const options = { podcastDir: root, episodeArg: episode }
  const researchBrief = briefChecker({ ...options, phase: 'research' })
  if (!researchBrief.ok) return result('INPUT_BLOCKED', '回報來源驗證錯誤；保留原料，交程式修復', researchBrief.errors)
  if (!has('staged/research-pack.md')) return result('RESEARCH_REQUIRED', '本機主筆尚未交 research-pack；一般補讀與取捨由 author runner 自主完成，不等待逐次人工指令')
  const research = stagedChecker({ ...options, phase: 'research' })
  if (!research.ok) return result('RESEARCH_REPAIR_REQUIRED', '本機主筆修正研究包後再查 status', research.errors)
  if (!has('brief.writing.json')) return result('WRITING_PREPARE_REQUIRED', `node tools/run-cowork-handoff.mjs --episode ${episode} --phase writing --mode prepare${replay ? ' --replay' : ''}`)
  const writingBrief = briefChecker({ ...options, phase: 'writing' })
  if (!writingBrief.ok) return result('WRITING_BINDING_BLOCKED', '先查 writing brief 的具體來源差異；僅研究修訂造成者可重跑 writing prepare，禁止重抓 raw', writingBrief.errors)
  if (!has('staged/broadcast-script.md') || !has('staged/title-and-description.md')) return result('WRITING_REQUIRED', '本機主筆寫完整稿與標題敘述，再通讀全稿並在 review.md 留當版自審')
  const writing = stagedChecker({ ...options, phase: 'writing' })
  if (!writing.ok) return result('WRITING_REVIEW_REQUIRED', '本機主筆修正稿件或自審證據；修改後重新通讀全稿，不等待逐項人工提示', writing.errors)
  return Number(episode.slice(2)) >= 54
    ? result('SELF_REVIEWED_DRAFT', '本版自審稿交付；同版重跑不改稿。Code 互審、Notion 與正式錄前驗收各自核對，不冒充完成')
    : result('LEGACY_STAGED', '舊版僅結構驗證；不追改已錄稿，也不宣稱已具新版全稿自審')
}

export function buildCoworkHandoffPlan({
  registry,
  episodeArg,
  phase,
  mode,
  dailyAnalysis = null,
  resumeRecording = false,
  replay = false,
}) {
  if (!PHASES.has(phase)) fail('phase 必須是 research 或 writing', 2)
  if (!MODES.has(mode)) fail('mode 必須是 prepare 或 check', 2)
  if (typeof resumeRecording !== 'boolean') fail('resumeRecording 必須是 boolean', 2)
  if (typeof replay !== 'boolean' || (replay && resumeRecording)) fail('replay 與 resume-recording 不得混用', 2)
  if (resumeRecording && mode !== 'prepare') fail('--resume-recording 只用於 prepare；check 會重驗 brief 的原始接續證據', 2)
  const episode = episodeArg === 'auto' ? registry?.active_episode : episodeArg
  if (!/^ep[1-9][0-9]*$/u.test(String(episode ?? ''))) fail('episode 必須是 auto 或 ep<N>', 2)
  const entry = registry?.episodes?.[episode]
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
    fail(`episode-registry 缺 entry=${episode}`)
  }

  if (mode === 'check') {
    return {
      episode,
      steps: [{
        tool: 'check-cowork-staged.mjs',
        args: ['--episode', episode, '--phase', phase, '--check'],
      }],
    }
  }

  const steps = []
  if (phase === 'research') {
    if (entry.slot_type === 'wed') {
      // 接續既有資料只重驗 snapshot；日常 prepare 才同步來源。
      if (!resumeRecording) steps.push({ tool: 'sync-tracking-universe.mjs', args: ['--write'] })
      steps.push({ tool: 'sync-tracking-universe.mjs', args: ['--check'] })
    }
    steps.push(replay ? {
      tool: 'check-replay-isolation.mjs', args: ['--episode', episode, '--check'],
    } : resumeRecording ? {
      tool: 'check-production-receipt.mjs',
      args: [episode, '--lane', 'recording'],
    } : {
      tool: 'check-post-close-witness.mjs',
      args: ['--episode', episode, '--check'],
    })
  } else {
    steps.push({
      tool: 'check-cowork-staged.mjs',
      args: ['--episode', episode, '--phase', 'research', '--check'],
    })
    if (Number(episode.slice(2)) >= 55) {
      steps.push({ tool: 'script-vs-delivery.py', args: ['--latest-before', episode], advisory: true })
    }
    if (entry.slot_type === 'fri' && Number(episode.slice(2)) >= FRIDAY_EVENT_PROMOTION_FIRST_EPISODE) {
      // 研究 staged 驗過之後、builder 綁 event_review_verdicts／event_forward_register 之前：
      // builder 對缺檔是 BLOCK，所以 producer 必須排在它前面。已有合法 canonical 時 promote 是 no-op。
      steps.push({ tool: 'promote-friday-events.mjs', args: ['--episode', episode, '--write'] })
    }
  }
  if (
    phase === 'research' &&
    entry.slot_type === 'fri' &&
    Number(episode.slice(2)) >= SELECTION_VALIDATION_FIRST_EPISODE
  ) {
    // 一定要排在 build-cowork-brief.mjs 之前：builder 會把 report 與它的 source 綁成 receipt，
    // report 不存在就 BLOCK。順序反了會變成「先 BLOCK 再產出」。
    steps.push({ tool: 'selection-validation.mjs', args: ['--episode', episode, '--write'] })
  }
  const builderArgs = ['--episode', episode, '--phase', phase]
  if (phase === 'research') {
    if (entry.slot_type === 'wed' && Number(episode.slice(2)) >= 53 && !resumeRecording && !replay) {
      // 收盤證據通過後才讀課表與既有進度；材料 producer 依本週 entry 決定研究範圍。
      steps.push({ tool: 'prepare-industry-map-week.mjs', args: ['--episode', episode, '--prepare', '--write'] })
    }
    steps.push({ tool: 'prepare-cowork-materials.mjs', args: ['--episode', episode, '--write', ...(replay ? ['--replay'] : [])] })
    if (Number(episode.slice(2)) >= 55 && !replay) {
      steps.push({ tool: 'prepare-shared-research.mjs', args: ['--episode', episode, '--write', '--publish'] })
    }
  }
  if (resumeRecording) builderArgs.push('--resume-recording')
  if (replay) builderArgs.push('--replay')
  if (typeof dailyAnalysis === 'string' && dailyAnalysis.trim()) {
    builderArgs.push('--daily-analysis', dailyAnalysis)
  }
  builderArgs.push('--write')
  steps.push({ tool: 'build-cowork-brief.mjs', args: builderArgs })
  return { episode, steps }
}

export function executeCoworkHandoffPlan({
  podcastDir,
  plan,
  runner = spawnSync,
}) {
  const root = path.resolve(podcastDir)
  const mutating = plan.steps.some(step => step.args.includes('--write') || /^(prepare-|promote-)/u.test(step.tool))
  const protectRecording = () => {
    if (!mutating) return
    // Any existing recording evidence, including malformed files or dangling
    // symlinks, stops producers. Read-only checks remain available for diagnosis.
    for (const relative of ['recording-binding.json', 'cowork/recording-completed.json']) {
      let present
      try { present = fs.lstatSync(path.join(root, plan.episode, relative)) }
      catch (error) { if (error.code !== 'ENOENT') fail(`無法確認錄後保護：${error.message}`) }
      if (present) fail(`RECORDED_PROTECTED ${plan.episode}/${relative} 已存在，停止錄前原料／brief 寫入`)
    }
  }
  const preparesIndustryWeek = plan.steps.some(step => step.tool === 'prepare-industry-map-week.mjs')
  const protectConsumedResearch = () => {
    if (!preparesIndustryWeek) return
    for (const relative of ['brief.research.json', 'staged/research-pack.md']) {
      const target = path.join(root, plan.episode, 'cowork', relative)
      let present
      try { present = fs.lstatSync(target) } catch (error) {
        if (error.code !== 'ENOENT') fail(`無法確認已交接研究來源：${error.message}`)
      }
      if (present) fail(`已交接研究來源 ${plan.episode}/cowork/${relative}；保留原資料，請用 --mode check 驗證交付`)
    }
  }
  protectRecording()
  protectConsumedResearch()
  for (const step of plan.steps) {
    protectRecording()
    protectConsumedResearch()
    const toolPath = path.join(root, 'tools', step.tool)
    const transcriptReview = step.tool === 'script-vs-delivery.py' && step.advisory === true
    const child = runner(transcriptReview ? 'python3' : process.execPath, [toolPath, ...step.args, '--podcast-dir', root], {
      cwd: root,
      encoding: 'utf8',
      ...(transcriptReview ? { timeout: 30000, env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } } : {}),
    })
    if (child.stdout) process.stdout.write(child.stdout)
    if (child.stderr) process.stderr.write(child.stderr)
    if (transcriptReview) {
      const passed = !child.error && child.status === 0
      console.log(`COWORK_TRANSCRIPT_REVIEW_${passed ? 'READY' : 'GAP'} ${plan.episode} exit=${child.status ?? 'error'} summary_target=${plan.episode}/cowork/review.md`)
      if (child.error) console.error(`回看工具未完成：${child.error.message}；記缺件，寫稿繼續。`)
      continue // 缺逐字稿不是研究／錄音 blocker；人工摘要由主筆寫進既有 review。
    }
    if (child.error) fail(`${step.tool} 無法執行：${child.error.message}`)
    if (child.status !== 0) {
      fail(`${step.tool} 失敗（exit ${String(child.status)}）`, child.status ?? 1)
    }
  }
  return plan
}

function parseCli(argv) {
  const options = {
    podcastDir: DEFAULT_PODCAST_DIR,
    episodeArg: 'auto',
    phase: null,
    mode: null,
    dailyAnalysis: null,
    resumeRecording: false,
    replay: false,
    dryRun: false,
  }
  const seen = new Set()
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index]
    if (seen.has(token)) fail(`${token} 重複`, 2)
    seen.add(token)
    if (token === '--resume-recording') {
      options.resumeRecording = true
      continue
    }
    if (token === '--replay') {
      options.replay = true
      continue
    }
    if (token === '--dry-run') {
      options.dryRun = true
      continue
    }
    if (!['--episode', '--phase', '--mode', '--daily-analysis', '--podcast-dir'].includes(token)) {
      fail(`未知參數：${token}`, 2)
    }
    const value = argv[index + 1]
    if (!value || value.startsWith('--')) fail(`${token} 缺值`, 2)
    index += 1
    if (token === '--episode') options.episodeArg = value
    if (token === '--phase') options.phase = value
    if (token === '--mode') options.mode = value
    if (token === '--daily-analysis') options.dailyAnalysis = value
    if (token === '--podcast-dir') options.podcastDir = path.resolve(value)
  }
  if (options.dryRun && options.mode !== 'reconcile') fail('--dry-run 只用於 --mode reconcile', 2)
  return options
}

// reconcile 只認收據自己那一集：--episode auto 會跟著 rollover 漂到下一集，
// 拿它去對帳一份寫著舊集的收據就是張冠李戴，所以 lib 那層還會再比一次 episode。
function runReconcile(options) {
  if (options.resumeRecording || options.dailyAnalysis) {
    fail('reconcile 不接受 resume-recording 或 daily-analysis', 2)
  }
  if (options.phase !== null && options.phase !== 'writing') {
    fail('reconcile 只接受 --phase writing，或不給 --phase', 2)
  }
  const episode = options.episodeArg === 'auto'
    ? readRegistry(options.podcastDir).active_episode
    : options.episodeArg
  if (options.replay) assertIsolatedReplayRoot({ podcastDir: options.podcastDir, episodeArg: episode })
  const result = reconcileCoworkHandoffReceipt({
    podcastDir: options.podcastDir,
    episode,
    trigger: 'explicit',
    dryRun: options.dryRun,
  })
  console.log(JSON.stringify(result.observation, null, 2))
  const label = result.dryRun ? 'COWORK_HANDOFF_RECONCILE_DRY_RUN' : 'COWORK_HANDOFF_RECONCILED'
  console.log(
    `${label} ${episode} revalidation_required=${result.observation.revalidation_required} ` +
    `drift=${result.observation.drift.length} state=${result.observation.state} ` +
    `prior_sha256=${result.priorSha256}`,
  )
}

function main() {
  try {
    const options = parseCli(process.argv.slice(2))
    requireExplicitReplayMode(options.podcastDir, options.replay)
    if (options.mode === 'status') {
      if (options.phase !== 'writing' || options.resumeRecording || options.dailyAnalysis) fail('status 只用 --phase writing，不接受 resume-recording 或 daily-analysis', 2)
      console.log(JSON.stringify(inspectCoworkHandoff(options), null, 2))
      return
    }
    if (options.mode === 'reconcile') {
      runReconcile(options)
      return
    }
    const registry = readRegistry(options.podcastDir)
    const plan = buildCoworkHandoffPlan({ registry, ...options })
    // 正式 root 行為不變；隔離 root 必須明示 replay 並驗回執。
    // 最終 runner 訊息帶 REPLAY；子程序保留自己的 step 結果，不能作正式交付證明。
    if (options.replay) assertIsolatedReplayRoot({ podcastDir: options.podcastDir, episodeArg: plan.episode })
    executeCoworkHandoffPlan({ podcastDir: options.podcastDir, plan })
    const label = options.replay ? 'COWORK_HANDOFF_REPLAY' : 'COWORK_HANDOFF'
    console.log(
      `${label}_${options.mode.toUpperCase()}_PASS ` +
      `${plan.episode} phase=${options.phase} steps=${plan.steps.length}`,
    )
    // prepare 已經成功並且報出去了；對帳只是補記一筆觀察，成敗都不得改變這一輪的結果。
    // writing prepare 這個點看到的還不是成稿（稿在本機主筆寫完之後才落地），所以它只是
    // 起點快照；真正蓋到成稿的是 cowork-session-guard release 之後那一次。
    if (options.mode === 'prepare' && options.phase === 'writing') {
      reportAutomaticReconcile({
        podcastDir: options.podcastDir, episode: plan.episode, trigger: 'writing-prepare',
      })
    }
  } catch (error) {
    console.error(`COWORK_HANDOFF_BLOCKED ${error.message}`)
    const known = error instanceof CoworkHandoffError || error instanceof CoworkReceiptError
    process.exit(known ? error.exitCode : 2)
  }
}

const isMain = process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))
if (isMain) main()
