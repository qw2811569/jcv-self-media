#!/usr/bin/env node
// 圖卡獨立 consumer：研究交出後啟動 Code 雙模型，不佔用 Cowork 寫稿入口。
import { q1TrialEpisode, trialSourceFiles, Q1_TRIAL_POLICY_PATH } from './lib/q1-rule-trial.mjs'
import fs from 'node:fs'
import { AUTHOR_TRANSACTION_RELATIVE } from './lib/podcast-author-policy.mjs'
import path from 'node:path'
import crypto from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { buildManifest, loadEpisodeContract, staticManifestDescriptorMatches } from './lib/episode-contract.mjs'
import { hasBoundSourceFreeze, readActiveBoundMethodSnapshots } from './lib/bound-method-snapshots.mjs'
import { DEFAULT_MIN_FREE_BYTES, diskSpaceSnapshot } from './lib/podcast-disk-space.mjs'
import { parseModelUsage, readModelLogSlice } from './lib/model-usage.mjs'
import { loadVerifiedProcessTerminal, resolveResearchMainlineEntry } from './lib/friday-selection-authority.mjs'
import { expectedResearchMainlinePolicyEntry, loadResearchMainlinePolicyLineage } from './lib/research-mainline-lineage.mjs'
import { boundMethodRolesFor } from './lib/bound-method-roles.mjs'
import { validateAudienceBrief } from './lib/audience-tone-contract.mjs'
import { AUDIENCE_BRIEF_PROMOTION_SCHEMA } from './promote-audience-brief.mjs'
import { DRAFT_ACCEPTANCE_SCHEMA, DRAFT_PROJECTION_SCHEMA, FIRST_GENERIC_RELEASE_EPISODE, RELEASE_RECEIPT } from './prepare-friday-release.mjs'
import { scopedCardRegistrySha, legacyPublishedCardRegistrySha, compatibleFridayBriefRegistrySha } from './lib/card-registry-source.mjs'
import { inspectResearchMainlinePreflight, verifiedMainlineForEpisode } from './lib/research-mainline-preflight.mjs'
import { processGroupAlive, runChild } from './lib/run-child.mjs'

export { processGroupAlive, runChild } from './lib/run-child.mjs'

const DEFAULT_ROOT = path.resolve(import.meta.dirname, '..')
const CLAUDE_MODEL_ENV = { CLAUDE_MODEL: 'claude-opus-5-5', CLAUDE_CODE_EFFORT_LEVEL: 'medium' }
const ROLES = ['weekly_scorecard', 'sector_board', 'friday_carousel', 'weekly_event_review', 'weekly_taiwan_watch']
const NON_CARD_ROLES = ['draft', 'title_and_description', 'research', 'rundown', 'market_pack', 'biaotai_scan', 'frozen_calls']
// Independent release invariant: a changed episode contract cannot silently
// shrink the card inventory and make a missing set look complete.
const CARD_ROLES_BY_SLOT = {
  wed: ['weekly_scorecard', 'sector_board'],
  fri: ['friday_carousel', 'weekly_taiwan_watch', 'weekly_event_review'],
}
const FIXED_CARD_ROLES_BY_SLOT = { wed: ['weekly_scorecard', 'sector_board'], fri: ['friday_carousel'] }
const CARD_GATES = ['check-card-source-alignment', 'check-card-process', 'check-visual-signoff', 'check-card-qa']
export const cardGatesFor = (slotType, episode) => slotType === 'fri' && episode >= 60
  ? [...CARD_GATES, 'check-forecast-contracts'] : [...CARD_GATES]
const ATTESTATION_STEPS = ['claude-release-attestation', 'codex-release-attestation']
const MAX_ATTESTATION_AUTO_LAUNCHES = 2
const MAX_MANUAL_DRAFT_CONFIRM_TOTAL_LAUNCHES = 4
const MODEL_STEPS = new Set(['claude-card-production', 'codex-card-review', 'claude-final-review',
  'claude-manual-draft-confirm', 'codex-manual-draft-confirm', ...ATTESTATION_STEPS])
const AUTOMATIC_ROUNDS = 2
// Mechanical upstream inputs a role cannot be drawn without. The Friday scanner
// refuses to run before 20:00 on the air date, while this job starts at 15:00;
// EP58 spent both automatic rounds before the scan could exist.
const ROLE_INPUTS = { friday_carousel: ['biaotai-scan.json', 'selection-finalization.json'] }
const ROLE_LABELS = { friday_carousel: '下週族群表態', weekly_taiwan_watch: '每週台股大小事',
  weekly_event_review: '大小事後來呢', weekly_scorecard: '每週對帳單', sector_board: '本週族群榜' }
const isImage = p => /\.(?:png|jpe?g)$/i.test(p)
const digest = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex')
const firstRepair = prior => ({ status: prior?.status ?? null, started_at: prior?.started_at ?? null,
  source_sha256_digest: prior?.source_sha256 ? digest(prior.source_sha256) : null, source_sha256: prior?.source_sha256 ?? null })
const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'))
// Later reviews, future policies and later cohorts do not change this card's
// issued roster. Bind all entries through this episode and its effective
// policy; changes to those historical inputs must still revoke the review.
function effectiveCardPolicyRef(root, index, episode) {
  const target = index.entries?.find(entry => entry.episode === episode)
  if (!target || !/^data\/strategy-evaluation\/research-mainline-shadow-policy-v\d+\.json$/u.test(index.active_policy_ref?.path ?? '')) return null
  let pinned = null
  try {
    const receipt = read(path.join(root, 'data/card-jobs', episode, 'latest.json'))
    pinned = receipt.effective_policy_ref ?? null
    if (!pinned && (receipt.status === 'CARDS_VERIFIED' || receipt.prior_status === 'CARDS_VERIFIED'
      || receipt.last_verified_source_digest || receipt.previously_verified)) {
      throw new Error(`已驗收 ${episode} 的 effective_policy_ref 遺失；不可改用現行政策重算舊卡`)
    }
  } catch (error) { if (error.code !== 'ENOENT') throw error }
  const lineage = loadResearchMainlinePolicyLineage({ podcastDir: root, activeRef: pinned ?? index.active_policy_ref })
  return expectedResearchMainlinePolicyEntry(lineage, {
    episode, selection_date: target.selection_date,
  }).ref
}
function cardMainlineIndexProjection(file, root, episode) {
  const bytes = fs.readFileSync(file)
  const index = JSON.parse(bytes)
  let scoped = index
  const target = index.entries?.find(entry => entry.episode === episode)
  // A policy taking effect after this card, or a later cohort, cannot change
  // this card's issued roster.  Keep the effective historical policy and all
  // entries through this episode bound; do not weaken the current-episode check.
  if (target && /^data\/strategy-evaluation\/research-mainline-shadow-policy-v\d+\.json$/u.test(index.active_policy_ref?.path ?? '')) {
    const effective = effectiveCardPolicyRef(root, index, episode)
    const episodeNo = Number(episode.slice(2))
    scoped = { ...index, active_policy_ref: effective,
      entries: index.entries.filter(entry => Number(entry.episode?.slice(2)) <= episodeNo)
        .map(entry => episodeNo >= 60 && entry.episode === episode && entry.issuance_ref
          ? { ...entry, settlement_ref: null } : entry) }
  }
  // A Wednesday card uses the already-recorded cohorts, not the policy for a
  // later Friday.  Pin its index view to entries available through this episode;
  // a subsequent Friday issuance or policy bump must not revoke Wednesday's
  // signed pixels or manufacture an old-card debt.
  if (!target && Number(episode.slice(2)) >= 59
    && read(path.join(root, 'episode-registry.json')).episodes?.[episode]?.slot_type === 'wed'
    && Array.isArray(index.entries)) {
    const episodeNo = Number(episode.slice(2))
    scoped = { ...index, active_policy_ref: null,
      entries: index.entries.filter(entry => Number(entry.episode?.slice(2)) <= episodeNo) }
  }
  if (scoped === index && (!Array.isArray(index.reviews) || index.reviews.length === 0)) return bytes
  return Buffer.from(`${JSON.stringify({ ...scoped, reviews: [] }, null, 2)}\n`)
}
function cardMainlineIndexSha(file, root, episode) {
  return crypto.createHash('sha256').update(cardMainlineIndexProjection(file, root, episode)).digest('hex')
}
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
  return parseModelUsage(text, ['codex-card-review', 'codex-release-attestation', 'codex-manual-draft-confirm'].includes(label) ? 'codex'
    : ['claude-card-production', 'claude-final-review', 'claude-release-attestation', 'claude-manual-draft-confirm'].includes(label) ? 'claude' : '')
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
// Public cards need the episode's audience contract. The selected argument
// is already in the bound research pack; canonical thesis is adopted later by
// delivery and is forbidden during research-brief consumption.
// This is only a preflight, not a substitute for the full card-process gate.
// Do not retroactively tighten already-signed EP58 card receipts.
function editorialCardInputIssues(root, ep) {
  if (Number(ep.slice(2)) < 59) return []
  const audience = `${ep}/audience-brief.json`
  const promotion = `${ep}/cowork/audience-brief-promotion.json`
  const correction = `${ep}/cowork/audience-brief-correction.json`
  const issues = []
  if (!regular(root, audience)) issues.push(audience)
  else {
    try {
      const brief = read(path.join(root, audience))
      const checked = validateAudienceBrief(brief, { expectedEpisode: Number(ep.slice(2)), podcastDir: root })
      if (!checked.ok || !brief.planned_outputs?.includes('carousel')) issues.push(audience)
    } catch { issues.push(audience) }
  }
  if (!regular(root, promotion)) issues.push(promotion)
  if (!issues.length) {
    try {
      const canonicalBytes = fs.readFileSync(path.join(root, audience))
      const receipt = read(path.join(root, promotion))
      const canonicalSha = sha(path.join(root, audience))
      const valid = receipt.schema_version === AUDIENCE_BRIEF_PROMOTION_SCHEMA
        && receipt.episode === ep
        && receipt.staged?.path === `${ep}/cowork/staged/audience-brief.json`
        && receipt.staged.sha256 === canonicalSha && receipt.staged.bytes === canonicalBytes.length
        && receipt.canonical?.path === audience && receipt.canonical.sha256 === canonicalSha
        && receipt.canonical.bytes === canonicalBytes.length
        && receipt.producer?.lane === 'run-podcast-author-job'
        && ['research', 'writing'].includes(receipt.producer?.phase)
        && Number.isInteger(receipt.producer?.attempt)
        && receipt.gates?.recording_markers === 'absent'
        && receipt.gates?.research_brief_check?.before === 'PASS'
        && receipt.gates?.research_brief_check?.after === 'PASS'
        && !Number.isNaN(Date.parse(receipt.promoted_at))
      // A promoted brief is immutable evidence. If a material fact was wrong,
      // preserve its original receipt and accept only an explicit, source-bound
      // correction; never silently rewrite the promotion as if the model had
      // produced the corrected bytes.
      let corrected = false
      if (!valid && regular(root, correction)) {
        const fix = read(path.join(root, correction))
        const source = fix.source?.path
        const sourceFile = typeof source === 'string' ? path.resolve(root, source) : null
        const sourceInside = sourceFile && sourceFile.startsWith(`${root}${path.sep}`)
        let sourceValid = false
        if (sourceInside && regular(root, source) && sha(sourceFile) === fix.source.sha256) {
          const model = read(sourceFile)
          const sourceValues = ['bear', 'base', 'bull'].map(name => model.assumptions?.[name]?.september_revenue_bn)
          sourceValid = model.units?.money === 'TWD billion'
            && isDeepStrictEqual(sourceValues, fix.source.september_revenue_billion)
            && isDeepStrictEqual(sourceValues.map(value => value * 10), fix.source.september_revenue_yi)
        }
        corrected = fix.schema_version === 'audience-brief-correction/v1'
          && fix.episode === ep && fix.reason_code === 'SOURCE_UNIT_CONVERSION_ERROR'
          && fix.original_promotion_sha256 === sha(path.join(root, promotion))
          && fix.original_canonical_sha256 === receipt.canonical?.sha256
          && receipt.staged?.sha256 === fix.original_canonical_sha256
          && fix.corrected_canonical_sha256 === canonicalSha
          && fix.corrected_bytes === canonicalBytes.length
          && sha(path.join(root, ep, 'cowork/staged/audience-brief.json')) === canonicalSha
          && sourceValid && !Number.isNaN(Date.parse(fix.corrected_at))
          && fix.corrected_by === 'codex'
      }
      if (!valid && !corrected) issues.push(`${promotion}（與升格當版 canonical bytes 不符，且無有效更正收據）`)
      else if (regular(root, `${ep}/cowork/recording-completed.json`)) {
        const recording = read(path.join(root, ep, 'cowork/recording-completed.json'))
        const applicableAt = corrected ? read(path.join(root, correction)).corrected_at : receipt.promoted_at
        if (recording.observed_at && Date.parse(applicableAt) > Date.parse(recording.observed_at)) {
          issues.push(`${promotion}（錄音完成後才升格）`)
        }
      }
    } catch { issues.push(`${promotion}（無法複核）`) }
  }
  return issues
}
function recordedBeforeCardInput(root, ep) {
  return ['recording-binding.json', 'cowork/recording-completed.json']
    .some(name => regular(root, `${ep}/${name}`))
}
function missingResearchCardInput(root, ep) {
  if (Number(ep.slice(2)) >= 59 && recordedBeforeCardInput(root, ep)) {
    return { status: 'REPAIR_REQUIRED', reason: 'recorded_without_current_research_pack', model_calls: 0,
      waiting_inputs: [{ role: 'episode_research', label: '當集研究判讀', missing: [`${ep}/cowork/staged/research-pack.md`] }],
      next_action: '本集已錄音但缺當集研究判讀；不得用前集或卡片模型補成錄前研究。先核對已錄內容與來源，再另行裁定卡片補件。' }
  }
  return { status: 'WAITING_RESEARCH', model_calls: 0 }
}
function editorialCardInputStatus(root, ep, issues) {
  if (recordedBeforeCardInput(root, ep)) {
    return { status: 'REPAIR_REQUIRED', reason: 'recorded_without_prewrite_audience_brief', model_calls: 0,
      waiting_inputs: [{ role: 'episode_editorial', label: '當集受眾簡報', missing: issues }],
      next_action: '本集已錄音，缺錄前主筆升格的受眾簡報；不得事後補寫冒充錄前企劃，也不叫圖卡模型。須另行核定錄後卡片投影與來源標示。' }
  }
  return { status: 'WAITING_CARD_INPUT', model_calls: 0,
    waiting_inputs: [{ role: 'episode_editorial', label: '當集受眾簡報', missing: issues }],
    next_action: '主筆先交當集受眾簡報；卡片不花模型輪次，也不拿前集或空白範本頂替。稿件／錄音另線續作。' }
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
  const indexPath = path.join(root, 'data/strategy-evaluation/research-mainline-shadow-index.json')
  let issuedCurrentCohort = false
  if (!q1TrialEpisode(ep) && Number(ep.slice(2)) >= 60 && regular(root, 'data/strategy-evaluation/research-mainline-shadow-index.json')) {
    const entry = resolveResearchMainlineEntry({ episode: ep, index: read(indexPath) })
    const issuance = `${ep}/research-mainline-shadow-issuance.json`
    issuedCurrentCohort = entry?.issuance_ref?.path === issuance && regular(root, issuance)
      && sha(path.join(root, issuance)) === entry.issuance_ref.sha256
  }
  const declared = [...(brief.required_inputs ?? []), ...(brief.optional_inputs ?? []).filter(x => x.consumable === true)]
  const frozenMethods = Number(ep.slice(2)) >= 58 && hasBoundSourceFreeze({ podcastDir: root, episode: ep })
    ? readActiveBoundMethodSnapshots({ podcastDir: root, episode: ep }).inputs : null
  const frozenRoles = new Set((frozenMethods ?? []).map(input => input.role))
  const files = new Set(declared.filter(input => !frozenRoles.has(input.role)).map(input => input.path))
  if (q1TrialEpisode(ep)) {
    for (const file of [...files]) {
      if (file === 'data/strategy-evaluation/research-mainline-shadow-index.json'
        || /^data\/strategy-evaluation\/research-mainline-shadow-policy-v\d+\.json$/u.test(file)
        || file.startsWith(`${ep}/research-mainline-shadow-`)) files.delete(file)
    }
    files.add(Q1_TRIAL_POLICY_PATH)
    if (regular(root, `${ep}/biaotai-scan.json`)) {
      for (const file of trialSourceFiles(root, read(path.join(root, ep, 'biaotai-scan.json')))) files.add(file)
    }
  }
  for (const method of frozenMethods ?? []) files.add(method.snapshot_path)
  for (const name of ['cowork/brief.research.json', 'cowork/staged/research-pack.md',
    'market-pack.json', 'recording-market-pack.json', 'sector-board.json', 'editorial-intake.preclose.json',
    'editorial-intake.late-start.json', 'editorial-intake.postclose-delta.json',
    'research-mainline-shadow-issuance.json', 'research-mainline-shadow-settlement.json', 'biaotai-scan.json', 'selection-finalization.json',
    'selection-source-correction.json', 'superseded/selection-finalization-g1.json',
    'superseded/selection-preflight-g1.json', 'superseded/selection-first-pass-g1.json.gz',
    'frozen-calls.json', 'definition-lock.json', 'scoring-population.json',
    'verdicts.computed.json', 'reveal-adjudication.json']) {
    // The same cohort's future outcome is not an input to its already-issued
    // prediction card. A procedural MISSED card has no issuance and continues
    // to bind the exact settlement bytes.
    if (q1TrialEpisode(ep) && name.startsWith('research-mainline-shadow-')) continue
    if (name === 'research-mainline-shadow-settlement.json' && issuedCurrentCohort) continue
    files.add(`${ep}/${name}`)
  }
  // Older signed source maps already included thesis, including a null value.
  // New cards do not bind a file delivery may legally adopt after card review.
  if (Number(ep.slice(2)) <= 58) files.add(`${ep}/editorial-thesis.md`)
  // EP58's already-signed card source contract cannot be retroactively
  // expanded. New cohorts must invalidate a card review when the editorial
  // audience brief changes.
  if (Number(ep.slice(2)) >= 59) {
    files.add(`${ep}/audience-brief.json`)
    files.add(`${ep}/cowork/audience-brief-promotion.json`)
    if (regular(root, `${ep}/cowork/audience-brief-correction.json`)) {
      files.add(`${ep}/cowork/audience-brief-correction.json`)
    }
  }
  // New cohorts bind the inputs read by the forecast and QA gates. Existing
  // signed episodes retain their original source contract, not a retroactive
  // re-review caused solely by tightening the future gate.
  if (Number(ep.slice(2)) >= 60 && read(path.join(root, 'episode-registry.json')).episodes?.[ep]?.slot_type === 'fri') {
    const selectionDate = read(path.join(root, 'episode-registry.json')).episodes[ep].air_date
    files.add(`${ep}/research-mainline-trading-calendar-${selectionDate}.json`)
    for (const name of ['selection-preflight.json', 'selection-first-pass.json',
      'forecast-contracts.json', 'published-calls.json']) files.add(`${ep}/${name}`)
    const cardHtml = buildManifest(loadEpisodeContract({ podcastDir: root, episodeArg: ep }))
      .artifacts.friday_carousel?.source_html
    if (typeof cardHtml !== 'string' || !cardHtml.endsWith('.html')) {
      throw Error(`${ep} friday_carousel 缺固定 source_html`)
    }
    const cardDir = path.posix.dirname(cardHtml)
    files.add(`${ep}/${cardDir}/card-data.json`)
    files.add(`${ep}/${cardDir}/draft-roster-projection.json`)
    files.add(`data/card-jobs/${ep}/${RELEASE_RECEIPT}`)
  }
  // A review of unchanged pixels is stale if the authoritative roster or scoring
  // inputs changed. Bind the originals, not the renderer's own card-data copy.
  for (const p of [...(frozenMethods ? [] : ['card-format-system.md']),
    ...(q1TrialEpisode(ep) ? [Q1_TRIAL_POLICY_PATH] : ['data/strategy-evaluation/research-mainline-shadow-policy-v1.json',
    'data/strategy-evaluation/research-mainline-shadow-index.json'])]) files.add(p)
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
  return Object.fromEntries([...files].sort().map(p => [p, regular(root, p)
    ? p === 'data/strategy-evaluation/research-mainline-shadow-index.json'
      ? cardMainlineIndexSha(path.join(root, p), root, ep)
      : p === 'episode-registry.json' && Number(ep.slice(2)) >= 59
        ? scopedCardRegistrySha(path.join(root, p), ep)
      : sha(path.join(root, p))
    : null]))
}
// EP58's source receipt predates the episode-scoped registry projection. A
// later published status (or subsequent episode registration) cannot change
// its already-reviewed stock roster. Reconstruct the *exact* prior registry
// SHA and accept only that transition; any other source byte drift stays red.
function reviewedCardSourceSnapshot(root, ep, prior) {
  const current = cardSourceSnapshot(root, ep)
  const signed = prior?.source_sha256
  if (Number(ep.slice(2)) !== 58 || !signed || !signed['episode-registry.json']
    || current['episode-registry.json'] === signed['episode-registry.json']) return current
  const compatible = legacyPublishedCardRegistrySha(path.join(root, 'episode-registry.json'), ep,
    signed['episode-registry.json'])
  if (!compatible) return current
  return { ...current, 'episode-registry.json': compatible }
}
// The ordinary research checker reconstructs a *current* brief. After Friday
// release, an already-consumed brief can legitimately differ from that current
// projection. Verify its frozen receipts directly instead: method originals
// are represented by exact episode snapshots; every other research input must
// still match the bound bytes. The selection-validation report is the sole
// post-release mutable projection and is checked as a current, same-episode
// report before the reviewers sign the full card source digest.
async function verifyBoundCardResearchInputs(root, ep, verifyReport = null) {
  const manifest = readActiveBoundMethodSnapshots({ podcastDir: root, episode: ep })
  const methodRoles = new Set(manifest.inputs.map(input => input.role))
  const brief = read(path.join(root, ep, 'cowork/brief.research.json'))
  if (brief.episode !== ep || brief.phase !== 'research' || !Array.isArray(brief.required_inputs)) {
    throw Error('已綁 research brief 結構不符')
  }
  const roles = new Set()
  const mutable = []
  let verified = 0
  for (const input of brief.required_inputs) {
    if (!input || typeof input.role !== 'string' || roles.has(input.role)) throw Error('已綁 research brief role 缺失或重複')
    roles.add(input.role)
    if (methodRoles.has(input.role)) continue
    if (boundMethodRolesFor(ep).includes(input.role)) throw Error(`方法快照缺 role=${input.role}`)
    if (!regular(root, input.path)) throw Error(`已綁來源缺件或非安全檔 role=${input.role} path=${input.path}`)
    const file = path.join(root, input.path)
    const bytes = fs.readFileSync(file)
    const actual = crypto.createHash('sha256').update(bytes).digest('hex')
    if (bytes.length === input.bytes && actual === input.sha256) { verified++; continue }
    if (input.role === 'episode_registry' && input.path === 'episode-registry.json'
      && (legacyPublishedCardRegistrySha(file, ep, input.sha256)
        || compatibleFridayBriefRegistrySha(file, ep, input.sha256, input.bytes))) { verified++; continue }
    if (input.role !== 'selection_validation_report' || input.path !== `${ep}/selection-validation-report.json`) {
      throw Error(`已綁來源漂移 role=${input.role} path=${input.path}`)
    }
    let report
    try { report = JSON.parse(bytes.toString('utf8')) } catch { throw Error('後續結算報告無法解析') }
    if (report.schema_version !== 'selection-validation-report/v1' || report.episode !== ep) {
      throw Error('後續結算報告集號或 schema 不符')
    }
    let verify = verifyReport
    if (!verify) {
      try { verify = (await import('./selection-validation.mjs')).verifySelectionValidationReport }
      catch (error) { throw Error(`結算驗證工具不可用：${error.message}`) }
    }
    try { verify({ podcastDir: root, episodeArg: ep }) }
    catch (error) { throw Error(`後續結算報告與現有原料重算不符：${error.message}`) }
    mutable.push({ role: input.role, path: input.path, bound_sha256: input.sha256, current_sha256: actual,
      current_source_replay: 'PASS' })
  }
  return { verified_non_method_inputs: verified, verified_method_inputs: methodRoles.size, postrelease_mutable_inputs: mutable }
}
export function inspectCardSets(root, contract) {
  const epDir = path.join(root, contract.episodeArg)
  const manifest = regular(epDir, 'deliverables.json') ? read(path.join(epDir, 'deliverables.json')) : null
  const roles = contract.type.required_artifact_roles.filter(role => !NON_CARD_ROLES.includes(role))
  if (!roles.length || roles.some(role => !ROLES.includes(role))) throw new Error('UNKNOWN_OR_EMPTY_CARD_ROLES：先更新圖卡 consumer，不可縮小交付母體')
  if (Number(contract.episodeArg.slice(2)) >= 55) {
    const baseline = CARD_ROLES_BY_SLOT[contract.slotType]
    if (!baseline || !isDeepStrictEqual([...roles].sort(), [...baseline].sort())) {
      throw new Error(`CARD_ROLE_CONTRACT_DRIFT：${contract.slotType} 預期 ${baseline?.join('、') ?? '未知時段'}，實際 ${roles.join('、')}；交付角色與獨立底線不符（多或少）`)
    }
    for (const role of FIXED_CARD_ROLES_BY_SLOT[contract.slotType]) {
      if (!Object.hasOwn(contract.type.manifest_artifacts, role)
        || Object.hasOwn(contract.type.dynamic_manifest_artifacts, role)) {
        throw new Error(`CARD_ROLE_CONTRACT_DRIFT：${role} 必須維持固定路徑，不能改由 deliverables.json 自行指定`)
      }
    }
  }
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
    const uniquePaths = [...new Set(paths)]
    const requiredCount = ['weekly_scorecard', 'sector_board'].includes(role) ? 1 : 4
    const missing = uniquePaths.filter(p => !regular(epDir, p))
    if (!paths.length) missing.push(`deliverables.json#artifacts.${role}（未宣告任何卡面檔）`)
    if (!conforms) missing.push(`deliverables.json#artifacts.${role}（與 episode contract 固定路徑不符）`)
    if (uniquePaths.length !== paths.length) missing.push(`deliverables.json#artifacts.${role}（同組卡面重複宣告）`)
    for (const p of uniquePaths) if (owners.get(p).length > 1) missing.push(`${p}（同一檔被 ${owners.get(p).join('、')} 重複宣告）`)
    const images = uniquePaths.filter(p => isImage(p) && regular(epDir, p)).length
    const requiredInputs = role === 'friday_carousel' && Number(contract.episodeArg.slice(2)) >= 58
      ? ['biaotai-scan.json', 'selection-preflight.json', 'selection-first-pass.json', 'selection-finalization.json']
      : ROLE_INPUTS[role] ?? []
    const inputMissing = requiredInputs.filter(p => !regular(epDir, p))
    if (role === 'friday_carousel' && !q1TrialEpisode(contract.episodeArg) && Number(contract.episodeArg.slice(2)) >= 58
      && !regular(epDir, 'research-mainline-shadow-issuance.json')
      && !regular(epDir, 'research-mainline-shadow-settlement.json')) {
      inputMissing.push('research-mainline-shadow-issuance.json／research-mainline-shadow-settlement.json（二擇一正式核對）')
    }
    const modernSourceReady = role !== 'friday_carousel' || Number(contract.episodeArg.slice(2)) < 58 || inputMissing.length === 0
    return { role, label: ROLE_LABELS[role], status: images >= requiredCount && missing.length === 0 && modernSourceReady ? 'PRESENT_UNVERIFIED' : 'MISSING',
      status_scope: 'inventory_only; episode-level verification is the outer status',
      images, required_images: requiredCount, missing, ...(inputMissing.length ? { input_missing: inputMissing } : {}) }
  })
}
function snapshot(root, episode) {
  const files = ['recording-binding.json', 'market-pack.json', 'recording-market-pack.json', 'sector-board.json',
    'frozen-calls.json', 'published-calls.json',
    ...(!q1TrialEpisode(episode) ? ['research-mainline-shadow-issuance.json', 'research-mainline-shadow-settlement.json'] : []),
    'editorial-intake.preclose.json', 'editorial-intake.postclose-delta.json',
    'cowork/brief.research.json', 'cowork/staged/research-pack.md',
    ...(Number(episode.slice(2)) >= 59 ? ['editorial-thesis.md', 'audience-brief.json'] : []),
    ...(Number(episode.slice(2)) >= FIRST_GENERIC_RELEASE_EPISODE ? ['forecast-contracts.json'] : [])]
  // These are forbidden writes by card models. Recording adoption may legitimately
  // update draft/title in parallel; its version is not a card research dependency.
  return Object.fromEntries(files.map(p => [p, regular(path.join(root, episode), p) ? sha(path.join(root, episode, p)) : null]))
}
function cardHashes(root, episode, roles) {
  const epDir = path.join(root, episode)
  if (!regular(epDir, 'deliverables.json')) return {}
  const manifest = read(path.join(epDir, 'deliverables.json'))
  const files = roles.flatMap(role => strings(manifest.artifacts?.[role])).filter(p => /\.(?:png|jpe?g|html?)$/i.test(p))
  if (Number(episode.slice(2)) >= 59) {
    // QA configuration may be finalized while rendering. Bind it to the
    // reviewers' output subject, not the pre-render immutable source snapshot.
    files.push('card-qa.config.json')
    for (const role of roles) {
      const cardData = manifest.artifacts?.[role]?.card_data
      if (typeof cardData === 'string' && cardData.endsWith('.json')) files.push(cardData)
    }
  }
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
// EP60+ Friday cards are reviewed twice: first as a draft (before anything
// canonical exists, so a rejected round can be redrawn), then as read-only
// attestations of the promoted bytes. Friday subjects do not bind card-data
// or the draft projection, so the draft signature carries one more line.
const releaseLaneFor = contract => contract.slotType === 'fri' && contract.episode >= FIRST_GENERIC_RELEASE_EPISODE
function fridayCardDir(root, ep) {
  const html = buildManifest(loadEpisodeContract({ podcastDir: root, episodeArg: ep })).artifacts.friday_carousel?.source_html
  if (typeof html !== 'string' || !html.endsWith('.html')) throw Error(`${ep} friday_carousel 缺固定 source_html`)
  return `${ep}/${path.posix.dirname(html)}`
}
export function draftProjectionBinding(root, ep) {
  const dir = fridayCardDir(root, ep)
  return Object.fromEntries([`${dir}/card-data.json`, `${dir}/draft-roster-projection.json`].sort()
    .map(p => [p, regular(root, p) ? sha(path.join(root, p)) : null]))
}
export function draftProjectionDigest(root, ep) { return digest(draftProjectionBinding(root, ep)) }
function signedDraft(file, subject, sourceDigest, projectionDigest) {
  if (!signedReview(file, subject, sourceDigest, true)) return false
  const lines = [...fs.readFileSync(file, 'utf8').matchAll(/^CARD_DRAFT_PROJECTION_SHA256:\s*([a-f0-9]{64})\s*$/gmu)]
  return lines.length === 1 && lines[0][1] === projectionDigest
}
// Post-promotion re-attestation: each attestation also signs the re-bound
// process receipt scope and the named source scope transition subject.
const singleLine = (text, key) => {
  const found = [...text.matchAll(new RegExp(`^${key}:\\s*(\\S+)\\s*$`, 'gmu'))]
  return found.length === 1 ? found[0][1] : null
}
const canonicalValue = value => Array.isArray(value) ? value.map(canonicalValue)
  : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonicalValue(value[key])])) : value
function releaseProcessDigest(root, ep, scope) {
  const entry = read(path.join(root, ep, 'card-process-receipt.json')).reviews?.find(review => review.scope === scope)
  if (!entry?.release_transition) throw Error(`${scope} 製程收據沒有 release_transition`)
  return crypto.createHash('sha256').update(JSON.stringify(canonicalValue(entry))).digest('hex')
}
function releaseAttested(file, label, { subject, sourceDigest, processDigest, scopeSubject, nonce }) {
  if (!signedReview(file, subject, sourceDigest, true)) return false
  const text = fs.readFileSync(file, 'utf8')
  const reviewer = singleLine(text, 'REVIEWER')?.toLowerCase()
  const scoped = singleLine(text, 'REVIEW_SUBJECT_SHA256')
  return singleLine(text, 'CARD_PROCESS_RELEASE_SHA256') === processDigest && singleLine(text, 'SCOPE_EXTENSION_REVIEW') === 'v1'
    && singleLine(text, 'DECISION') === 'PASS' && reviewer === (label.startsWith('claude') ? 'claude' : 'codex')
    && singleLine(text, 'CARD_REVIEW_RUN_NONCE') === nonce
    && /^[a-f0-9]{64}$/u.test(scoped ?? '') && (scopeSubject === null || scoped === scopeSubject)
}
// The named source transition already recorded these two attestations.
function releaseSourceTransitioned(root, ep, evidenceRels) {
  const file = path.join(root, ep, 'card-render-receipt.json')
  if (!regular(root, path.relative(root, file))) return false
  const last = read(file).audit_history?.at(-1)
  return last?.action === 'scope_extension'
    && isDeepStrictEqual((last.review_evidence ?? []).map(item => item.rel).sort(), [...evidenceRels].sort())
}
function releaseStage(root, ep) {
  const file = path.join(root, 'data/card-jobs', ep, RELEASE_RECEIPT)
  if (!regular(root, path.relative(root, file))) return null
  const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean)
  return lines.length ? JSON.parse(lines.at(-1)).stage ?? null : null
}
// Every EP60+ Friday verified exit must itself prove the release finished:
// canonical FROZEN by the producer and the named source transition recorded
// on exactly these two read-only attestations. Manual draft signatures, or a
// receipt written before promotion, never stand in for them; the external
// gates are a second line, not the only one.
export function releaseCompleted(root, ep, reviewPaths) {
  const rels = (reviewPaths ?? []).map(p => path.posix.relative(ep, p))
  return releaseStage(root, ep) === 'FROZEN' && rels.length === 2
    && rels.some(rel => /^reviews\/claude-release-attest-\d+\.md$/u.test(rel))
    && rels.some(rel => /^reviews\/codex-release-attest-\d+\.md$/u.test(rel))
    && releaseSourceTransitioned(root, ep, rels)
}
function releaseProvenanceSame(root, ep, state) {
  const proof = state?.release_attestation_provenance
  if (!proof || !Array.isArray(state?.review_paths) || state.review_paths.length !== 2) return false
  return ATTESTATION_STEPS.every(label => {
    const item = proof[label]
    if (!Number.isInteger(item?.round) || item.round < 0 || item.round > AUTOMATIC_ROUNDS) return false
    const relative = `${ep}/reviews/${label.startsWith('claude') ? 'claude' : 'codex'}-release-attest-${item?.round}.md`
    return item?.launcher_code === 0 && /^[a-f0-9]{32}$/u.test(item.nonce ?? '')
      && state.review_paths.includes(relative) && regular(root, relative)
      && sha(path.join(root, relative)) === item.review_sha256
      && singleLine(fs.readFileSync(path.join(root, relative), 'utf8'), 'CARD_REVIEW_RUN_NONCE') === item.nonce
  })
}
// The fast --check deliberately does not rerun every gate. Bind the exact
// receipts those gates approved so an edited review or process receipt cannot
// keep an ALREADY_VERIFIED label merely because the PNG and source stayed put.
function releaseEvidenceHashes(root, ep, reviewPaths = []) {
  const paths = [...new Set([
    `${ep}/card-render-receipt.json`, `${ep}/card-process-receipt.json`,
    `${ep}/visual-signoff.json`, ...reviewPaths,
  ])].sort()
  return Object.fromEntries(paths.map(relative => [relative,
    regular(root, relative) ? sha(path.join(root, relative)) : null]))
}
function releaseEvidenceSame(root, ep, prior) {
  return prior?.verified_evidence_sha256
    && isDeepStrictEqual(prior.verified_evidence_sha256,
      releaseEvidenceHashes(root, ep, prior.review_paths))
}
function draftIsCurrent(root, ep) {
  try { return read(path.join(root, fridayCardDir(root, ep), 'card-data.json')).draft === true } catch { return false }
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
    if (['REVIEW_REQUIRED', 'REPAIR_REQUIRED', 'INPUT_BLOCKED', 'WAITING_CARD_INPUT', 'PROTECTED_SOURCE_CHANGED', 'RELEASE_BLOCKED',
      'RELEASE_FROZEN_AWAITING_ATTESTATION', 'FINAL_DISPUTED',
      'SOURCE_DRIFT_REVIEW_REQUIRED', 'INPUT_CHANGED_REVIEW_REQUIRED', 'OUTPUT_CHANGED_REVIEW_REQUIRED',
      'LAUNCHER_UNAVAILABLE'].includes(state.status)) return { status: state.status, state }
    return null
  } catch { return { status: 'REVIEW_REQUIRED', state: null, state_invalid: true } }
}
async function runCardJobInternal({ podcastDir = DEFAULT_ROOT, workspaceRoot = path.resolve(DEFAULT_ROOT, '../../..'), now = new Date(), check = false,
  episodeArg = 'auto', verifyReviewedOnly = false,
  runner = runChild, groupAlive = processGroupAlive, diskSpace = null, producerBusy = releaseProducerBusy,
  verifySelectionReport = null, inspectMainline = inspectResearchMainlinePreflight } = {}) {
  const root = path.resolve(podcastDir)
  if (verifyReviewedOnly && (check || !/^ep\d+$/.test(episodeArg))) throw new Error('verify-reviewed 需要明確 ep<N>，不可與 --check 併用')
  const diskSpaceCheck = diskSpace ?? (() => diskSpaceSnapshot(
    [root, '/private/tmp'], Number(process.env.PODCAST_CARD_MIN_FREE_BYTES ?? DEFAULT_MIN_FREE_BYTES),
  ))
  const current = loadEpisodeContract({ podcastDir: root, episodeArg })
  const date = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei', dateStyle: 'short' }).format(now)
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Taipei', hour: '2-digit', hourCycle: 'h23' }).format(now))
  const dayAfter = new Date(`${current.registry.air_date}T12:00:00Z`)
  dayAfter.setUTCDate(dayAfter.getUTCDate() + 1)
  // A procedural MISSED settlement cannot exist until the Friday deadline has
  // passed. Reserve the unspent card round until 02:00 on D+1, but only for a
  // real terminal file; it still must pass the indexed authority gate below.
  const lateTerminalWindow = !q1TrialEpisode(current.episodeArg) && current.slotType === 'fri' && current.episode >= 58
    && date === dayAfter.toISOString().slice(0, 10) && hour < 2
    && regular(root, `${current.episodeArg}/research-mainline-shadow-settlement.json`)
    && !regular(root, `${current.episodeArg}/research-mainline-shadow-issuance.json`)
  // A legally issued STOCK/CASH decision can arrive after the ordinary 23:00
  // card cutoff. The release lane also accepts that verified issuance through
  // D+1 02:00; keep the last unspent card round available for the same window.
  const lateIssuedCandidate = !q1TrialEpisode(current.episodeArg) && current.slotType === 'fri' && current.episode >= FIRST_GENERIC_RELEASE_EPISODE
    && ((date === current.registry.air_date && hour >= 23)
      || (date === dayAfter.toISOString().slice(0, 10) && hour < 2))
    && regular(root, `${current.episodeArg}/research-mainline-shadow-issuance.json`)
  let lateIssuedMainline = null
  if (lateIssuedCandidate) {
    try { lateIssuedMainline = inspectMainline({ podcastDir: root, now }) }
    catch (error) { lateIssuedMainline = { status: 'INPUT_BLOCKED', error: error.message } }
  }
  const lateIssuedWindow = lateIssuedCandidate && lateIssuedMainline?.status === 'ISSUED_VERIFIED'
    && verifiedMainlineForEpisode(lateIssuedMainline, current.episodeArg)
  // A release already accepted and started before the deadline is not a new
  // card-production round. Permit only that same receipt to finish after 23:00;
  // the producer still enforces its own pre-open rule for an unfinished issue.
  // Missing or malformed durable evidence falls back to the ordinary deadline.
  let inFlightReleaseResume = false
  if (current.slotType === 'fri' && current.episode >= FIRST_GENERIC_RELEASE_EPISODE) {
    try {
      const prior = read(path.join(root, 'data/card-jobs', current.episodeArg, 'latest.json'))
      inFlightReleaseResume = Boolean(prior?.draft_acceptance
        && ['PREPARING', 'PROMOTED', 'FROZEN'].includes(releaseStage(root, current.episodeArg)))
    } catch {}
  }
  const inventory = inspectCardSets(root, current)
  const expectedRoles = current.type.required_artifact_roles.filter(role => !NON_CARD_ROLES.includes(role))
  const base = { episode: current.episodeArg, air_date: current.registry.air_date, slot_type: current.slotType,
    exception: current.registry.exception, expected_roles: expectedRoles,
    sets: inventory, scope: 'card-production-only; does not imply recording, Notion or publishing' }
  if (check) {
    const state = checkStateStatus(path.join(root, 'data/card-jobs', current.episodeArg))
    if (state?.state?.last_verified_source_digest) {
      try {
        if (digest(reviewedCardSourceSnapshot(root, current.episodeArg, state.state)) !== state.state.last_verified_source_digest) {
          return { ...base, status: 'INPUT_CHANGED_REVIEW_REQUIRED', prior_status: state.status,
            next_action: '已驗收圖卡的來源換版；先查差異，不得靠重簽或前次 gate 失敗洗掉來源基準。' }
        }
      } catch (error) { return { ...base, status: 'INPUT_BLOCKED', input_errors: [error.message] } }
    }
    if (!state) {
      let prior = null
      try { prior = read(path.join(root, 'data/card-jobs', current.episodeArg, 'latest.json')) } catch {}
      if (prior?.last_verified_source_digest && prior.status !== 'CARDS_VERIFIED') {
        try {
          const changed = digest(reviewedCardSourceSnapshot(root, current.episodeArg, prior)) !== prior.last_verified_source_digest
          return { ...base, status: changed ? 'INPUT_CHANGED_REVIEW_REQUIRED' : 'REVIEW_REQUIRED',
            prior_status: prior.status, previously_verified: true,
            next_action: changed
              ? '已驗收圖卡的來源換版；先查差異，不得把中斷重驗視為從未驗收。'
              : '圖卡曾驗收，但後續重驗中斷；核對當版圖、雙方簽名及四個 gate，不重買模型。' }
        } catch (error) { return { ...base, status: 'INPUT_BLOCKED', input_errors: [error.message] } }
      }
      if (prior?.status === 'CARDS_VERIFIED') {
      try {
          const currentSources = reviewedCardSourceSnapshot(root, current.episodeArg, prior)
          const sourceDigest = digest(currentSources)
          const outputs = cardHashes(root, current.episodeArg, inventory.map(s => s.role))
          const subject = digest(outputs)
          const unchanged = prior.input_sha256 === sha(path.join(root, current.episodeArg, 'cowork/brief.research.json'))
            && digest(prior.source_sha256) === sourceDigest && digest(prior.output_sha256) === subject
            && inventory.every(s => s.status === 'PRESENT_UNVERIFIED')
            && (current.slotType !== 'fri' || current.episode < FIRST_GENERIC_RELEASE_EPISODE
              || (releaseEvidenceSame(root, current.episodeArg, prior)
                && releaseCompleted(root, current.episodeArg, prior.review_paths)
                && releaseProvenanceSame(root, current.episodeArg, prior)))
            && prior.review_paths?.length === 2 && prior.review_paths.every(p => regular(root, p)
              && signedReview(path.join(root, p), subject, sourceDigest, sourceBoundReview(current.episodeArg)))
          if (unchanged) return { ...base, status: 'ALREADY_VERIFIED', verified_at: prior.finished_at,
            ...(prior.process_settlement ? { process_settlement: prior.process_settlement } : {}) }
          const lastVerified = prior.last_verified_source_digest ?? digest(prior.source_sha256)
          return { ...base, status: lastVerified !== sourceDigest ? 'INPUT_CHANGED_REVIEW_REQUIRED' : 'OUTPUT_CHANGED_REVIEW_REQUIRED',
            next_action: '已驗收回執與當版圖卡或來源不符；先查差異，不得當新卡直接放行。' }
      } catch (error) { return { ...base, status: 'REVIEW_REQUIRED', input_errors: [`已驗收回執無法複核：${error.message}`] } }
      }
    }
    if (current.registry.status === 'published' && current.episode >= 58 && !state) {
      return { ...base, status: 'REPAIR_REQUIRED', reason: 'published_episode_cards_unverified',
        next_action: '已發布集缺當版三組圖卡驗收；rollover 後仍列為欠件，不回報 NOT_DUE，也不自動買模型輪次。' }
    }
    if (Number(current.episodeArg.slice(2)) >= 59
      && !regular(root, `${current.episodeArg}/cowork/staged/research-pack.md`)
      && recordedBeforeCardInput(root, current.episodeArg)) {
      return { ...base, ...missingResearchCardInput(root, current.episodeArg),
        ...(state ? { prior_status: state.status } : {}) }
    }
    const editorialIssues = regular(root, `${current.episodeArg}/cowork/staged/research-pack.md`)
      ? editorialCardInputIssues(root, current.episodeArg) : []
    if (editorialIssues.length && !['RUNNING', 'PROCESS_WAITING'].includes(state?.status)) {
      return { ...base, ...editorialCardInputStatus(root, current.episodeArg, editorialIssues),
        ...(state ? { prior_status: state.status } : {}) }
    }
    const waitingAuthority = current.slotType === 'fri' && current.episode >= 58
      ? inventory.find(s => s.role === 'friday_carousel' && s.input_missing?.length) : null
    if (waitingAuthority && !['RUNNING', 'PROCESS_WAITING'].includes(state?.status)) {
      return { ...base, status: 'WAITING_CARD_INPUT',
        ...(state ? { prior_status: state.status } : {}),
        waiting_inputs: [{ role: waitingAuthority.role, label: waitingAuthority.label, missing: waitingAuthority.input_missing.map(p => `${current.episodeArg}/${p}`) }],
        next_action: `下週族群表態來源尚未正式核對：${waitingAuthority.input_missing.join('、')}。四張圖片若已存在也只是草稿；先補來源，原有互審退件／額度紀錄保留。`,
      }
    }
    // A post-deadline, indexed MISSED_ISSUANCE can unblock the blank Q1 card,
    // but it cannot turn old pixels or a stale WAITING receipt into approval.
    // Verify the registered exact bytes; a loose settlement file is not authority.
    if (state?.status === 'WAITING_CARD_INPUT' && !waitingAuthority
      && current.slotType === 'fri' && current.episode >= 58 && !q1TrialEpisode(current.episodeArg)) {
      try {
        const index = read(path.join(root, 'data/strategy-evaluation/research-mainline-shadow-index.json'))
        const entry = resolveResearchMainlineEntry({ episode: current.episodeArg, index })
        if (entry?.issuance_ref) return { ...base, status: 'REVIEW_REQUIRED', prior_status: state.status,
          next_action: '正式 index 已登記 issuance；圖卡草稿仍須核對該筆 exact ref、雙方當版審核與四個 gate。' }
        const verified = loadVerifiedProcessTerminal({ podcastDir: root, episode: current.episodeArg, entry })
        const finalizationError = fridayFinalizationInputError(root, current.episodeArg)
        if (finalizationError) throw Error(finalizationError)
        const complete = inventory.every(set => set.status === 'PRESENT_UNVERIFIED')
        return { ...base, status: complete ? 'REVIEW_REQUIRED' : 'REPAIR_REQUIRED',
          prior_status: state.status, process_settlement: verified.settlement.status,
          next_action: complete
            ? '漏發已登記，不是事前 CASH。圖卡草稿仍須依當版來源與像素完成雙方互審及所有 gate；不得宣稱已可發布。'
            : '漏發已登記，不是事前 CASH。補齊各組卡面，再依當版來源與像素完成雙方互審及所有 gate。' }
      } catch (error) {
        return { ...base, status: 'INPUT_BLOCKED', prior_status: state.status,
          input_errors: [`研究主線漏發授權無法核對：${error.message}`],
          next_action: 'Code 查正式 index、settlement、finalization 的 exact bytes；不得把單一檔案存在視為 Q1 授權。' }
      }
    }
    if (state) return { ...base, status: state.status,
      ...(state.state?.next_action ? { next_action: state.state.next_action } : {}),
      ...(state.state?.input_errors ? { input_errors: state.state.input_errors } : {}),
      ...(state.stale_running ? { stale_running: true } : {}), ...(state.state_invalid ? { state_invalid: true } : {}) }
    return { ...base, status: inventory.every(s => s.status === 'PRESENT_UNVERIFIED') ? 'PRESENT_UNVERIFIED' : 'INCOMPLETE' }
  }
  if (current.episode < 55 || !['planned', 'in_production', 'published'].includes(current.registry.status)
    || (verifyReviewedOnly && (current.registry.air_date > date
      || (current.registry.air_date === date && hour < 23)))) return { ...base, status: 'NOT_DUE' }
  if (!verifyReviewedOnly && (current.registry.air_date > date
    || (current.registry.air_date === date && hour < 15))) return { ...base, status: 'NOT_DUE' }
  if (!verifyReviewedOnly && !lateTerminalWindow && !lateIssuedWindow && !inFlightReleaseResume && (current.registry.air_date < date
    || (current.registry.air_date === date && hour >= 23))) {
    const jobDir = path.join(root, 'data/card-jobs', current.episodeArg)
    let prior = null
    try { prior = read(path.join(jobDir, 'latest.json')) } catch {}
    let stillVerified = false
    let verifiedSourceChanged = false
    try {
      const hashes = cardHashes(root, current.episodeArg, inventory.map(s => s.role))
      const sourceDigest = digest(reviewedCardSourceSnapshot(root, current.episodeArg, prior))
      const lastVerified = prior?.last_verified_source_digest
        ?? (prior?.status === 'CARDS_VERIFIED' && prior.source_sha256 ? digest(prior.source_sha256) : null)
      verifiedSourceChanged = Boolean(lastVerified && lastVerified !== sourceDigest)
      stillVerified = prior?.status === 'CARDS_VERIFIED'
        && inventory.every(s => s.status === 'PRESENT_UNVERIFIED')
        && (current.slotType !== 'fri' || current.episode < FIRST_GENERIC_RELEASE_EPISODE
          || (releaseEvidenceSame(root, current.episodeArg, prior)
            && releaseCompleted(root, current.episodeArg, prior.review_paths)
            && releaseProvenanceSame(root, current.episodeArg, prior)))
        && prior.input_sha256 === sha(path.join(root, current.episodeArg, 'cowork/brief.research.json'))
        && digest(prior.source_sha256) === sourceDigest
        && digest(prior.output_sha256) === digest(hashes)
        && Array.isArray(prior.review_paths) && prior.review_paths.length === 2
        && prior.review_paths.every(p => regular(root, p)
          && signedReview(path.join(root, p), digest(hashes), sourceDigest, sourceBoundReview(current.episodeArg)))
    } catch {}
    if (stillVerified) return { ...base, status: 'ALREADY_VERIFIED', verified_at: prior.finished_at,
      ...(prior.process_settlement ? { process_settlement: prior.process_settlement } : {}) }
    if (verifiedSourceChanged) return { ...base, status: 'INPUT_CHANGED_REVIEW_REQUIRED',
      prior_status: prior?.status ?? null,
      next_action: '已驗收圖卡的來源換版；先核對來源差異與雙方原審查結論，不得只重簽舊圖或宣稱從未驗收。' }
    if (prior?.last_verified_source_digest) return { ...base, status: 'REVIEW_REQUIRED',
      prior_status: prior.status, previously_verified: true,
      next_action: '圖卡曾驗收，但當版重驗未通過或中斷；核對圖、雙方簽名與四個 gate，不得宣稱從未驗收或自動重買模型。' }
    return { ...base, status: 'REPAIR_REQUIRED', reason: 'card_deadline_passed_unverified',
      prior_status: prior?.status ?? null,
      ...(lateIssuedCandidate && !lateIssuedWindow ? { input_errors: [
        `同集 issuance 已存在但未通過完整研究主線預檢：${lateIssuedMainline?.error ?? lateIssuedMainline?.status ?? 'UNAVAILABLE'}`] } : {}),
      next_action: `${lateIssuedCandidate && !lateIssuedWindow ? '先核對 canonical index 與 issuance exact bytes；檔案存在不是已發行。' : ''}本集播出日 ${current.registry.air_date} 圖卡窗口已過，但 ${inventory.map(s => `${s.label} ${s.images}/${s.required_images}`).join('、')} 尚無當版雙簽＋四 gate 的完成回執；不得靜默當 NOT_DUE。補齊後由 Code 執行 --verify-reviewed ${current.episodeArg}，不重買模型。` }
  }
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
  if (verifyReviewedOnly && Number(ep.slice(2)) < 58) {
    return { ...base, status: 'INPUT_BLOCKED', input_errors: ['逾時唯驗收只支援 EP58 起有 source-freeze 的集數'] }
  }
  if (verifyReviewedOnly && !hasBoundSourceFreeze({ podcastDir: root, episode: ep })) {
    return { ...base, status: 'INPUT_BLOCKED', input_errors: ['已消費 research brief 缺 source-freeze；不可在播出日後重建或跳過版本證據'] }
  }
  let boundResearchVerification = null
  if (verifyReviewedOnly) {
    try {
      boundResearchVerification = await verifyBoundCardResearchInputs(root, ep, verifySelectionReport)
    } catch (error) {
      return { ...base, status: 'INPUT_BLOCKED', input_errors: [error.message],
        next_action: '已消費 research brief 的原料與當版不符；不得靠重簽卡圖來源解鎖。' }
    }
  }
  // Both weekly card sets need the current research verdict; Tuesday's
  // scorecard may render independently, but this episode card worker must not
  // start its Wednesday sector board from a pre-research placeholder.
  if (!regular(path.join(root, ep), 'cowork/staged/research-pack.md')) return { ...base, ...missingResearchCardInput(root, ep) }
  const editorialIssues = editorialCardInputIssues(root, ep)
  if (editorialIssues.length) return { ...base, ...editorialCardInputStatus(root, ep, editorialIssues) }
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
  const statePath = path.join(jobDir, 'latest.json')
  let verifiedBeforeAttempt = null
  let inFlight = null
  try {
  const prior = fs.existsSync(statePath) ? read(statePath) : null
  if (prior?.last_verified_source_digest || prior?.status === 'CARDS_VERIFIED') verifiedBeforeAttempt = prior
  if (prior?.status === 'FINAL_DISPUTED') {
    return { ...prior, ...base, status: 'FINAL_DISPUTED',
      next_action: prior.next_action ?? '升格後有具名覆核退件；來源暫時故障不得洗掉爭議，須人工跨模型處理。' }
  }
  if (current.slotType === 'fri' && current.episode >= FIRST_GENERIC_RELEASE_EPISODE
    && releaseStage(root, ep) && !prior?.draft_acceptance) {
    return { ...base, status: 'RELEASE_BLOCKED',
      next_action: '發行 canonical 已開始寫入，但當集接受收據遺失；不重畫、不覆寫，先恢復原回執或人工查明。' }
  }
  if (verifyReviewedOnly && current.slotType === 'fri' && producerBusy(root)) {
    return { ...base, status: 'WAITING_CARD_INPUT',
      next_action: 'release producer 仍持鎖；待原料交易結束，再驗既有卡圖，不呼叫模型。' }
  }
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
      ...(prior?.effective_policy_ref ? { effective_policy_ref: prior.effective_policy_ref } : {}),
      ...(prior?.draft_acceptance ? { draft_acceptance: prior.draft_acceptance } : {}),
      ...(prior?.draft_review_paths ? { draft_review_paths: prior.draft_review_paths } : {}),
      ...(prior?.release_attestation_provenance ? { release_attestation_provenance: prior.release_attestation_provenance } : {}),
      ...(prior?.release_attestation_launches ? { release_attestation_launches: prior.release_attestation_launches } : {}),
      ...(prior?.manual_draft_confirm_provenance ? { manual_draft_confirm_provenance: prior.manual_draft_confirm_provenance } : {}),
      ...(prior?.manual_draft_confirm_launches ? { manual_draft_confirm_launches: prior.manual_draft_confirm_launches } : {}),
      ...(prior?.manual_draft_confirm_binding ? { manual_draft_confirm_binding: prior.manual_draft_confirm_binding } : {}),
      ...(prior?.reason === 'manual_draft_confirmation_rejected' ? { reason: prior.reason } : {}),
      ...(Number.isInteger(prior?.manual_draft_confirm_total_launches)
        ? { manual_draft_confirm_total_launches: prior.manual_draft_confirm_total_launches } : {}),
      ...(prior?.model_usage_history ? { model_usage_history: prior.model_usage_history } : {}),
      ...(prior?.model_usage_history_incomplete ? { model_usage_history_incomplete: true } : {}),
      ...(prior?.review_paths ? { review_paths: prior.review_paths } : {}),
      ...(prior?.source_sha256 ? { source_sha256: prior.source_sha256 } : {}),
      ...(prior?.pre_release_source_sha256 ? { pre_release_source_sha256: prior.pre_release_source_sha256 } : {}),
      ...(prior?.process_settlement ? { process_settlement: prior.process_settlement } : {}),
      ...(prior?.verified_evidence_sha256 ? { verified_evidence_sha256: prior.verified_evidence_sha256 } : {}),
      ...(prior?.last_verified_source_digest || prior?.status === 'CARDS_VERIFIED'
        ? { last_verified_source_digest: prior.last_verified_source_digest ?? digest(prior.source_sha256) } : {}),
      ...(prior?.repaired_from || verifyReviewedOnly ? { repaired_from: prior?.repaired_from ?? firstRepair(prior) } : {}),
      status: 'INPUT_BLOCKED', input_errors: [message], input_error_count: 1,
      next_action: 'Code 修復或核對當集方法快照；不重綁已消費 brief，不啟動圖卡模型。' }
    atomic(statePath, blocked)
    return blocked
  }
  let sourceDigest = digest(sourceHashes)
  const sourcesSame = prior?.source_sha256 && digest(prior.source_sha256) === digest(sourceHashes)
  const verifiedDigest = prior?.last_verified_source_digest
    ?? (prior?.status === 'CARDS_VERIFIED' && prior.source_sha256 ? digest(prior.source_sha256) : null)
  if (verifiedDigest && verifiedDigest !== sourceDigest
    && (verifyReviewedOnly || prior?.status !== 'CARDS_VERIFIED')) {
    return { ...base, status: 'INPUT_CHANGED_REVIEW_REQUIRED',
      next_action: '圖卡已驗收後來源又變動；重簽不等於可重綁。先跨模型核對差異，不得直接把舊集改認新來源。' }
  }
  // A blocked brief may stay unchanged across many ten-minute ticks. Recheck
  // the actual current brief (including builder/code changes), but do not
  // spawn another checker or append the same failure to a new attempt log.
  // A changed brief, source, or error set takes the normal path below.
  if (!verifyReviewedOnly && prior?.status === 'INPUT_BLOCKED' && !prior.active_child && prior.input_sha256 === inputSha && sourcesSame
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
  let attempt = (prior?.attempts ?? 0) + 1
  const result = { ...base, input_sha256: inputSha, source_sha256: sourceHashes, attempts: prior?.attempts ?? 0, started_at: now.toISOString(), status: 'CHECKING_INPUT', steps: [], model_usage_history: prior?.model_usage_history ?? [],
    ...(prior?.release_attestation_provenance ? { release_attestation_provenance: prior.release_attestation_provenance } : {}),
    ...(prior?.release_attestation_launches ? { release_attestation_launches: prior.release_attestation_launches } : {}),
    ...(prior?.manual_draft_confirm_provenance ? { manual_draft_confirm_provenance: prior.manual_draft_confirm_provenance } : {}),
    ...(prior?.manual_draft_confirm_launches ? { manual_draft_confirm_launches: prior.manual_draft_confirm_launches } : {}),
    ...(prior?.manual_draft_confirm_binding ? { manual_draft_confirm_binding: prior.manual_draft_confirm_binding } : {}),
    ...(Number.isInteger(prior?.manual_draft_confirm_total_launches)
      ? { manual_draft_confirm_total_launches: prior.manual_draft_confirm_total_launches } : {}),
    ...(!q1TrialEpisode(ep) && current.slotType === 'fri' && current.episode >= 58
      && regular(root, 'data/strategy-evaluation/research-mainline-shadow-index.json')
      ? { effective_policy_ref: effectiveCardPolicyRef(root,
        read(path.join(root, 'data/strategy-evaluation/research-mainline-shadow-index.json')), ep) }
      : {}),
    ...(verifiedDigest ? { last_verified_source_digest: verifiedDigest } : {}),
    ...(verifiedBeforeAttempt ? { output_sha256: verifiedBeforeAttempt.output_sha256,
      review_paths: verifiedBeforeAttempt.review_paths, previously_verified_at: verifiedBeforeAttempt.finished_at } : {}),
    ...(verifyReviewedOnly ? { verification_mode: 'reviewed_postdeadline', model_calls: 0,
      bound_research_verification: boundResearchVerification,
      repaired_from: prior?.repaired_from ?? firstRepair(prior) } : {}),
    ...(prior && (prior.model_usage_history_incomplete || !Array.isArray(prior.model_usage_history)) ? { model_usage_history_incomplete: true } : {}) }
  inFlight = result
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
  const verifyGates = async () => {
    let good = true
    for (const gate of cardGatesFor(current.slotType, current.episode)) {
      if (!await exec(gate, process.execPath, [path.join(root, `tools/${gate}.mjs`), ep])) good = false
    }
    return good
  }
  const releaseLane = releaseLaneFor(current)
  // EP60+ Friday, after both reviewers accepted the exact draft: the producer
  // promotes (idempotently resuming its own receipt), then Claude and Codex
  // each sign a read-only attestation of the promoted subject and source.
  // Neither step renders or spends a card round; a launcher that cannot start
  // leaves the frozen release waiting for attestation on the next tick.
  const finishRelease = async round => {
    const acceptance = result.draft_acceptance
    const released = await exec('friday-release-prepare', process.execPath,
      [path.join(root, 'tools/prepare-friday-release.mjs'), ep, '--promote', '--accepted', acceptance])
    if (!released) {
      result.status = 'RELEASE_BLOCKED'
      result.next_action = `週五發行 producer 未通過（見 ${path.relative(root, path.join(jobDir, `attempt-${attempt}.log`))} 與 data/card-jobs/${ep}/${RELEASE_RECEIPT}）。${releaseStage(root, ep) ? 'canonical 已開始升格：下一個 tick 只續跑 producer，不重畫、不自動撤回；差異須人工裁定。' : 'canonical 未寫入：修正草稿投影或來源後，下一輪重畫並重簽草稿。'}Code 可跑 node tools/prepare-friday-release.mjs ${ep} --check 確認。`
      persist(); return result
    }
    result.pre_release_source_sha256 ??= result.source_sha256
    const releasedSources = cardSourceSnapshot(root, ep)
    const releasedDigest = digest(releasedSources)
    result.source_sha256 = releasedSources
    const baseline = snapshot(root, ep)
    const subject = cardSubject(root, ep, inventory.map(s => s.role))
    // Promotion changes the Friday HTML (marker), card-data and adds
    // published-calls; the draft receipts bound the draft bytes. The card
    // process receipt is re-bound to the promoted HTML and waits for both
    // attestations; the source receipt moves only through the named
    // --scope-extend --refresh-scope transition bound to the same two files.
    const scope = path.posix.relative(ep, fridayCardDir(root, ep))
    const evidence = { 'claude-release-attestation': `reviews/claude-release-attest-${round}.md`,
      'codex-release-attestation': `reviews/codex-release-attest-${round}.md` }
    const files = Object.fromEntries(Object.entries(evidence).map(([label, rel]) => [label, path.join(root, ep, rel)]))
    result.review_paths = Object.values(files).map(p => path.relative(root, p))
    persist()
    fs.mkdirSync(path.join(root, ep, 'reviews'), { recursive: true })
    const receiptsBlocked = next => {
      result.status = 'REVIEW_REQUIRED'
      result.next_action = `發行已凍結，但升格後的卡面收據 transition 未通過（${next}；見 ${path.relative(root, path.join(jobDir, `attempt-${attempt}.log`))}）。canonical 不覆寫、不自動撤回；修正後下一個 tick 只重跑確定性步驟。`
      persist(); return result
    }
    if (!await exec('friday-release-process-rebind', process.execPath, [path.join(root, 'tools/check-card-process.mjs'), ep,
      '--scope', scope, '--release-rebind', '--evidence', evidence['claude-release-attestation'], '--evidence', evidence['codex-release-attestation']])) {
      return receiptsBlocked('製程收據無法改綁升格後 HTML')
    }
    let processDigest
    try { processDigest = releaseProcessDigest(root, ep, scope) }
    catch (error) { return receiptsBlocked(`製程收據改綁後讀不到 release_transition：${error.message}`) }
    const alignArgs = [path.join(root, 'tools/check-card-source-alignment.mjs'), ep, '--record', '--scope-extend',
      '--refresh-scope', scope, '--reason', `${ep} 週五發行升格：HTML release marker、card-data 升格欄位與未發布 published-calls 快照；兩方當版復核`]
    let scopeSubject = null
    const proof = result.release_attestation_provenance ??= {}
    const attested = label => {
      const item = proof[label]
      return item?.round === round && item.launcher_code === 0 && /^[a-f0-9]{32}$/u.test(item.nonce ?? '')
        && regular(root, path.relative(root, files[label])) && sha(files[label]) === item.review_sha256
        && releaseAttested(files[label], label, { subject, sourceDigest: releasedDigest, processDigest, scopeSubject, nonce: item.nonce })
    }
    if (ATTESTATION_STEPS.some(label => proof[label] && !attested(label))) {
      return receiptsBlocked('已由 launcher 簽過的當版覆核原文或來源換版；不自動覆寫簽名，須人工查明')
    }
    const transitioned = releaseSourceTransitioned(root, ep, Object.values(evidence))
    if (transitioned && !ATTESTATION_STEPS.every(attested)) {
      return receiptsBlocked('來源 transition 已存在，但缺該兩次 launcher 的當版成功回執；預放簽名檔不得冒充模型覆核')
    }
    if (!transitioned && !ATTESTATION_STEPS.every(attested)) {
      const log = path.join(jobDir, `attempt-${attempt}.log`)
      const offset = fs.existsSync(log) ? fs.statSync(log).size : 0
      await exec('friday-release-scope-subject', process.execPath, [...alignArgs, '--subject-preview'])
      const text = fs.existsSync(log) ? fs.readFileSync(log).subarray(offset).toString('utf8') : ''
      const found = [...text.matchAll(/^SCOPE_EXTENSION_SUBJECT_SHA256=([a-f0-9]{64})$/gmu)]
      if (result.steps.at(-1)?.code !== 3 || found.length !== 1 || !/^PREVIEW_ONLY/mu.test(text)) {
        return receiptsBlocked('來源綁定的 scope transition 預覽不成立')
      }
      scopeSubject = found[0][1]
    }
    const tried = []
    const issuedNonces = {}
    const exhausted = []
    const launchCounts = result.release_attestation_launches ??= { ...prior?.release_attestation_launches }
    for (const label of ATTESTATION_STEPS) {
      if (attested(label)) continue
      if ((launchCounts[label] ?? 0) >= MAX_ATTESTATION_AUTO_LAUNCHES) {
        exhausted.push(label)
        continue
      }
      const brief = path.join(jobDir, `${label}-${round}.md`)
      const reviewer = label.startsWith('claude') ? 'Claude' : 'Codex'
      const nonce = crypto.randomBytes(16).toString('hex')
      issuedNonces[label] = nonce
      const beforeSha = regular(root, path.relative(root, files[label])) ? sha(files[label]) : null
      fs.writeFileSync(brief, `本集 ${ep} (${current.registry.air_date}) 週五發行，cwd=${root}。\n你是 ${reviewer} 的唯讀發行 attestation（當版復核）。兩位審核者已接受 ${acceptance} 所記的草稿；確定性 producer 依 data/card-jobs/${ep}/${RELEASE_RECEIPT} 升格並寫出 ${ep}/frozen-calls.json、forecast-contracts.json、published-calls.json。逐項核對：PNG 與草稿簽的 bytes 相同、HTML 只差 release marker、card-data 只差 draft／canonical_frozen_calls_sha256／generated_from 兩個 canonical sha／dates.issued_at、三份 canonical 的名單與順序等於草稿投影，並用眼睛看最終 PNG。\n升格使草稿時的卡面收據失效，runner 已預寫：${ep}/card-process-receipt.json 的 scope ${scope} 改綁升格後 HTML 並帶 release_transition（items／reviewers 沿用草稿審核）；核對 from／to 與 release 收據一致、那些 items 對當版卡面仍成立，visual-signoff 的四張 PNG sha 未變。來源綁定將以 node tools/check-card-source-alignment.mjs ${alignArgs.slice(1).map(a => (/\s/u.test(a) ? JSON.stringify(a) : a)).join(' ')} --subject-preview 算出的 subject 記錄（可自行重跑核對）。\n不得修改任何檔案（只寫你自己的原文）；有任何不符寫 REJECT 並列出差異，不要修。只有全部相符，原文 ${files[label]} 才各附唯一一行：CARD_REVIEW_VERDICT: ACCEPT、CARD_SUBJECT_SHA256: ${subject}（node tools/run-podcast-card-job.mjs --subject ${ep}）、CARD_SOURCE_SHA256: ${releasedDigest}、CARD_PROCESS_RELEASE_SHA256: ${processDigest}、SCOPE_EXTENSION_REVIEW: v1、REVIEWER: ${reviewer}、REVIEW_SUBJECT_SHA256: ${scopeSubject}、CARD_REVIEW_RUN_NONCE: ${nonce}、DECISION: PASS。`)
      tried.push(label)
      const launched = await exec(label, '/bin/bash', [path.join(workspaceRoot, `scripts/${label.startsWith('claude') ? 'launch-claude.sh' : 'launch-codex.sh'}`), '--local', brief],
        workspaceRoot, label.startsWith('claude') ? { ...process.env, ...CLAUDE_MODEL_ENV, CLAUDE_LOCAL_OUTPUT_FORMAT: 'json' } : process.env)
      launchCounts[label] = (launchCounts[label] ?? 0) + 1
      persist()
      if (launched && regular(root, path.relative(root, files[label])) && sha(files[label]) !== beforeSha
        && releaseAttested(files[label], label, { subject, sourceDigest: releasedDigest, processDigest, scopeSubject, nonce })) {
        proof[label] = { round, launcher_code: 0, nonce, review_sha256: sha(files[label]) }
        persist()
      }
    }
    const changed = Object.entries(baseline).filter(([relative, hash]) => snapshot(root, ep)[relative] !== hash).map(([relative]) => relative)
    if (changed.length || digest(cardSourceSnapshot(root, ep)) !== releasedDigest) {
      result.status = 'PROTECTED_SOURCE_CHANGED'
      result.changed = changed
      result.next_action = '唯讀 attestation 期間 canonical 或來源被改；fail closed，不自動撤回，須跨模型人工裁定。'
      persist(); return result
    }
    const unsigned = ATTESTATION_STEPS.filter(label => !attested(label))
    const signedThisRun = label => regular(root, path.relative(root, files[label]))
      && singleLine(fs.readFileSync(files[label], 'utf8'), 'CARD_REVIEW_RUN_NONCE') === issuedNonces[label]
    const launcherSucceeded = label => result.steps.some(step => step.label === label && step.code === 0)
    if (unsigned.some(label => tried.includes(label) && launcherSucceeded(label) && signedThisRun(label))) {
      result.status = 'FINAL_DISPUTED'
      result.disputed_by = unsigned.filter(label => tried.includes(label) && launcherSucceeded(label) && signedThisRun(label))
      result.next_action = `升格後覆核 ${result.disputed_by.join('、')} 以本輪 nonce 明確退件或簽名不完整；canonical 不覆寫、不自動撤回，交跨模型人工處理。`
      persist(); return result
    }
    if (exhausted.length) {
      result.status = 'RELEASE_ATTESTATION_ATTENTION_REQUIRED'
      result.awaiting_attestation = unsigned
      result.automatic_retry_exhausted = exhausted
      result.next_action = `${exhausted.join('、')} 已達 ${MAX_ATTESTATION_AUTO_LAUNCHES} 次自動啟動上限；canonical 保留，不再重花模型費用，交 Code 查 launcher 與審核原文。`
      persist(); return result
    }
    if (unsigned.length && unsigned.every(label => tried.includes(label)
      && (!launcherSucceeded(label) || !signedThisRun(label)))) {
      result.status = 'RELEASE_FROZEN_AWAITING_ATTESTATION'
      result.awaiting_attestation = unsigned
      result.next_action = `發行已凍結，${unsigned.join('、')} 的 launcher 未交本輪有效原文；下一個 tick 只補 attestation，不重畫、不扣圖卡輪次；每方最多 ${MAX_ATTESTATION_AUTO_LAUNCHES} 次。`
      persist(); return result
    }
    if (unsigned.length) {
      result.status = 'FINAL_DISPUTED'
      result.disputed_by = unsigned
      result.next_action = `升格後的發行未獲 ${unsigned.join('、')} 唯讀簽核；canonical 不覆寫、不自動撤回。撤回屬破壞性裁決，須跨模型複審後人工處理。`
      persist(); return result
    }
    if (!transitioned) {
      const subjects = new Set(Object.values(files).map(file => singleLine(fs.readFileSync(file, 'utf8'), 'REVIEW_SUBJECT_SHA256')))
      if (subjects.size !== 1) return receiptsBlocked('兩份當版復核簽的 scope subject 不同')
      if (!await exec('friday-release-source-transition', process.execPath, [...alignArgs,
        '--review-evidence', evidence['codex-release-attestation'], '--review-evidence', evidence['claude-release-attestation']])) {
        return receiptsBlocked('來源綁定的具名 scope transition 未記錄')
      }
    }
    result.sets = inspectCardSets(root, current)
    let good = result.sets.every(s => s.status === 'PRESENT_UNVERIFIED')
    if (!await verifyGates()) good = false
    if (digest(cardSourceSnapshot(root, ep)) !== releasedDigest) good = false
    if (subject !== cardSubject(root, ep, inventory.map(s => s.role))) good = false
    if (!releaseCompleted(root, ep, result.review_paths) || !releaseProvenanceSame(root, ep, result)) good = false
    result.status = good ? 'CARDS_VERIFIED' : 'REVIEW_REQUIRED'
    if (good) {
      result.last_verified_source_digest = releasedDigest
      result.verified_evidence_sha256 = releaseEvidenceHashes(root, ep, result.review_paths)
    }
    delete result.awaiting_attestation
    result.output_sha256 = cardHashes(root, ep, inventory.map(s => s.role))
    result.finished_at = new Date().toISOString()
    persist()
    return result
  }
  // A promotion that already started never goes back to rendering: resume the
  // producer and/or the attestations only, on the round that drew the draft.
  // --verify-reviewed resumes the same receipt; it never re-reads manual
  // signatures once canonical writing began.
  if (releaseLane && !verifiedDigest && prior?.draft_acceptance && releaseStage(root, ep)) {
    attempt = prior.attempts
    result.draft_acceptance = prior.draft_acceptance
    for (const key of ['pre_release_source_sha256', 'process_settlement']) if (prior[key]) result[key] = prior[key]
    if (prior.status === 'FINAL_DISPUTED') {
      Object.assign(result, { status: 'FINAL_DISPUTED', disputed_by: prior.disputed_by, next_action: prior.next_action })
      persist(); return result
    }
    return finishRelease(attempt)
  }
  // After recording, release may legitimately add forecast-contracts and
  // settlement that were not in the frozen research brief. Rebuilding that
  // brief against today's mutable canonical answers a different question and
  // incorrectly rejects the already-bound edition. The explicit reviewed-only
  // path has checked each bound immutable receipt and the method snapshots
  // directly; both reviewers also sign the exact current card snapshot.
  if (!verifyReviewedOnly && !await exec('research-input-check', process.execPath, [path.join(root, 'tools/check-cowork-brief.mjs'), '--episode', ep, '--phase', 'research', '--check'])) {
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
  if (!verifyReviewedOnly && current.slotType === 'fri' && !await exec('research-output-check', process.execPath, [path.join(root, 'tools/check-cowork-staged.mjs'), '--episode', ep, '--phase', 'research', '--check'])) {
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
    // A loose MISSED_ISSUANCE file is not authority. The post-deadline path
    // must prove the indexed exact bytes before accepting the blank Q1 card.
    if (!q1TrialEpisode(ep) && (verifyReviewedOnly || regular(path.join(root, ep), 'research-mainline-shadow-settlement.json'))) {
      try {
        const index = read(path.join(root, 'data/strategy-evaluation/research-mainline-shadow-index.json'))
        const entry = resolveResearchMainlineEntry({ episode: ep, index })
        // A later outcome settlement may coexist with a valid prior issuance.
        // It is not the procedural MISSED authority for this card's Q1.
        if (entry?.issuance_ref) {
          const issuance = `${ep}/research-mainline-shadow-issuance.json`
          if (entry.issuance_ref.path !== issuance || !regular(root, issuance)
            || sha(path.join(root, issuance)) !== entry.issuance_ref.sha256) {
            throw Error('index 已登記 issuance，但當集發行檔缺失或 exact SHA 不符')
          }
        } else {
          result.process_settlement = loadVerifiedProcessTerminal({ podcastDir: root, episode: ep, entry }).settlement.status
        }
      } catch (error) {
        result.status = 'INPUT_BLOCKED'
        result.input_errors = [`研究主線漏發授權無法核對：${error.message}`]
        result.next_action = '先核對正式 index 與 settlement exact bytes；不得把未登記的漏發檔當 Q1 授權。'
        persist(); return result
      }
    }
  }
  // After the automatic budget is exhausted, a scoped human repair can be
  // accepted without buying another model round. Both reviewers must sign the
  // exact current pixels and (from EP58) the exact current research snapshot.
  if (((prior?.attempts ?? 0) >= AUTOMATIC_ROUNDS || verifyReviewedOnly)
    && inventory.every(s => s.status === 'PRESENT_UNVERIFIED')) {
    const subject = cardSubject(root, ep, inventory.map(s => s.role))
    const candidates = [prior?.review_paths ?? [], [
      path.relative(root, path.join(jobDir, 'manual-claude-review.md')),
      path.relative(root, path.join(jobDir, 'manual-codex-review.md')),
    ]]
    // A post-deadline repair may add missing inputs, but changing an existing
    // card-only input requires path-by-path acknowledgement by both reviewers.
    // Keep the first pre-repair source map across retries; a failed gate must
    // not make the changed bytes look like the new baseline.
    const baselineMap = prior?.repaired_from ? prior.repaired_from.source_sha256
      : verifiedDigest ? null : prior?.source_sha256
    const before = baselineMap ?? {}
    const proven = verifyReviewedOnly && !verifiedDigest ? new Set([
      ...(boundResearchVerification?.postrelease_mutable_inputs ?? []).map(x => x.path),
      ...read(briefPath).required_inputs.map(x => x.path),
      ...readActiveBoundMethodSnapshots({ podcastDir: root, episode: ep }).inputs.map(x => x.snapshot_path),
      ...(result.process_settlement ? [`${ep}/research-mainline-shadow-settlement.json`] : []),
    ]) : null
    const changes = proven ? [...new Set([...Object.keys(before), ...Object.keys(sourceHashes)])].sort()
      .filter(p => (before[p] ?? null) !== (sourceHashes[p] ?? null) && !proven.has(p)) : []
    if (proven) result.post_deadline_baseline = baselineMap ? 'pre_repair_receipt' : 'MISSING_ACK_ALL'
    result.post_deadline_source_changes = changes.map(p => ({ path: p, before: before[p] ?? null, after: sourceHashes[p] ?? null }))
    const acknowledged = file => changes.every(p => fs.readFileSync(file, 'utf8').split(/\r?\n/u)
      .includes(`CARD_SOURCE_CHANGE_ACK: ${p} ${sourceHashes[p] ?? 'DELETED'}`))
    // EP60+ Friday, nothing canonical yet: two manual signatures can accept
    // only the exact *draft* (subject／source／draft projection). The runner
    // then writes the acceptance and enters the same producer + read-only
    // attestation path as an automatic round. No third drawing round, and an
    // automatic REJECT file is never read here.
    const [manualClaude, manualCodex] = candidates[1]
    if (releaseLane && !verifiedDigest && !releaseStage(root, ep)
      && [manualClaude, manualCodex].every(p => regular(root, p))) {
      const projectionDigest = draftProjectionDigest(root, ep)
      const owned = ['frozen-calls.json', 'forecast-contracts.json', 'published-calls.json'].map(name => `${ep}/${name}`)
        .concat(`data/card-jobs/${ep}/${RELEASE_RECEIPT}`)
      const issues = [
        ...(draftIsCurrent(root, ep) ? [] : ['card-data.json 不是 draft=true 的草稿']),
        ...owned.filter(p => sourceHashes[p] !== null).map(p => `${p} 在人工接受草稿前已存在`),
        ...[manualClaude, manualCodex].filter(p => !signedDraft(path.join(root, p), subject, sourceDigest, projectionDigest))
          .map(p => `${p} 未對當版草稿（CARD_SUBJECT／CARD_SOURCE／CARD_DRAFT_PROJECTION）簽 ACCEPT`),
        ...[manualClaude, manualCodex].filter(p => !acknowledged(path.join(root, p))).map(p => `${p} 缺 CARD_SOURCE_CHANGE_ACK`),
      ]
      if (!issues.length && current.slotType === 'fri' && producerBusy(root)) {
        result.status = 'WAITING_CARD_INPUT'
        result.model_calls = 0
        result.next_action = 'producer lock 仍由盤後或 release 原料交易持有；人工草稿簽收暫不升格，待交易結束由下一個 tick 重驗當版。'
        persist(); return result
      }
      let fresh = null
      try { fresh = digest(cardSourceSnapshot(root, ep)) } catch {}
      if (!issues.length && (fresh !== sourceDigest || cardSubject(root, ep, inventory.map(s => s.role)) !== subject
        || draftProjectionDigest(root, ep) !== projectionDigest)) issues.push('人工簽收後來源、卡面或草稿投影又變動')
      if (issues.length) {
        result.status = 'REPAIR_REQUIRED'
        result.reason = 'manual_draft_acceptance_invalid'
        result.manual_draft_issues = issues
        result.next_action = `人工草稿簽收未成立，不升格、canonical 不寫：${issues.join('；')}。兩位審核者須對同一版草稿各自重簽；不買第三輪繪圖。`
        persist(); return result
      }
      // Human-provided manual review files are a repair request, not proof of
      // independent authorship. Before the irreversible producer promotion,
      // launch both models to confirm this exact draft with fresh nonces.
      const manualBinding = digest([subject, sourceDigest, projectionDigest])
      const confirmFiles = Object.fromEntries(['claude', 'codex'].map(who =>
        [who, path.relative(root, path.join(jobDir, `manual-${who}-attested-${manualBinding.slice(0, 16)}.md`))]))
      if (result.manual_draft_confirm_binding !== manualBinding) {
        result.manual_draft_confirm_binding = manualBinding
        result.manual_draft_confirm_provenance = {}
        result.manual_draft_confirm_launches = {}
        persist()
      }
      if (prior?.reason === 'manual_draft_confirmation_rejected'
        && prior.manual_draft_confirm_binding === manualBinding) {
        result.status = 'REPAIR_REQUIRED'
        result.reason = 'manual_draft_confirmation_rejected'
        result.next_action = '本版草稿遭具名模型退件；不重問同一版、不升格。修草稿後雙方重新簽當版。'
        persist(); return result
      }
      const confirmed = result.manual_draft_confirm_provenance ??= {}
      const launchCounts = result.manual_draft_confirm_launches ??= {}
      const confirmationValid = who => {
        const item = confirmed[who]
        const file = confirmFiles[who]
        if (!item || item.launcher_code !== 0 || !regular(root, file)
          || sha(path.join(root, file)) !== item.review_sha256) return false
        const content = fs.readFileSync(path.join(root, file), 'utf8')
        return singleLine(content, 'REVIEWER') === (who === 'claude' ? 'Claude' : 'Codex')
          && singleLine(content, 'CARD_REVIEW_RUN_NONCE') === item.nonce
          && signedDraft(path.join(root, file), subject, sourceDigest, projectionDigest)
      }
      if (['claude', 'codex'].some(who => confirmed[who] && !confirmationValid(who))) {
        result.status = 'REPAIR_REQUIRED'
        result.reason = 'manual_draft_confirmation_changed'
        result.next_action = '人工草稿的模型確認原文已換版；不覆寫、不升格，先核對差異。'
        persist(); return result
      }
      for (const who of ['claude', 'codex']) {
        if (confirmationValid(who)) continue
        const label = `${who}-manual-draft-confirm`
        if ((launchCounts[who] ?? 0) >= MAX_ATTESTATION_AUTO_LAUNCHES) {
          result.status = 'MANUAL_DRAFT_ATTENTION_REQUIRED'
          result.reason = 'manual_draft_confirmation_launch_cap'
          result.next_action = `${who} 草稿覆核啟動已達 ${MAX_ATTESTATION_AUTO_LAUNCHES} 次；canonical 未寫，不再重花模型費用，交 Code 查明。`
          persist(); return result
        }
        if ((result.manual_draft_confirm_total_launches ?? 0) >= MAX_MANUAL_DRAFT_CONFIRM_TOTAL_LAUNCHES) {
          result.status = 'MANUAL_DRAFT_ATTENTION_REQUIRED'
          result.reason = 'manual_draft_confirmation_episode_cap'
          result.next_action = `本集人工草稿確認已達 ${MAX_MANUAL_DRAFT_CONFIRM_TOTAL_LAUNCHES} 次總啟動上限；不再重花模型費用，交 Code 查明。`
          persist(); return result
        }
        const nonce = crypto.randomBytes(16).toString('hex')
        const target = path.join(root, confirmFiles[who])
        const beforeSha = regular(root, confirmFiles[who]) ? sha(target) : null
        const brief = path.join(jobDir, `${label}-${prior?.attempts ?? 0}.md`)
        fs.writeFileSync(brief, `本集 ${ep} (${current.registry.air_date})，cwd=${root}。你是 ${who === 'claude' ? 'Claude' : 'Codex'}，只讀覆核已修好的週五草稿，這是 canonical 升格前的獨立確認，不繪圖、不修改任何來源。核對 ${manualClaude} 與 ${manualCodex} 的主張、四張 PNG、HTML、card-data 與 projection；${q1TrialEpisode(ep) ? '對照當集 scanner.q1_rule_trial 與政策／營收快照，不拿研究主線當出卡條件。' : '對照當集正式研究主線，不拿前集代替。'}若不同意請在 ${target} 寫 REJECT 與理由。只有自己確實查完、接受當版才在 ${target} 寫唯一各行：CARD_REVIEW_VERDICT: ACCEPT\nCARD_SUBJECT_SHA256: ${subject}\nCARD_SOURCE_SHA256: ${sourceDigest}\nCARD_DRAFT_PROJECTION_SHA256: ${projectionDigest}\nREVIEWER: ${who === 'claude' ? 'Claude' : 'Codex'}\nCARD_REVIEW_RUN_NONCE: ${nonce}\n不得代另一位簽，也不得修改其他檔案。`)
        const launched = await exec(label, '/bin/bash', [path.join(workspaceRoot, `scripts/${who === 'claude' ? 'launch-claude.sh' : 'launch-codex.sh'}`), '--local', brief],
          workspaceRoot, who === 'claude' ? { ...process.env, ...CLAUDE_MODEL_ENV, CLAUDE_LOCAL_OUTPUT_FORMAT: 'json' } : process.env)
        launchCounts[who] = (launchCounts[who] ?? 0) + 1
        result.manual_draft_confirm_total_launches = (result.manual_draft_confirm_total_launches ?? 0) + 1
        persist()
        const content = regular(root, confirmFiles[who]) ? fs.readFileSync(target, 'utf8') : ''
        if (launched && content && sha(target) !== beforeSha
          && singleLine(content, 'REVIEWER') === (who === 'claude' ? 'Claude' : 'Codex')
          && singleLine(content, 'CARD_REVIEW_RUN_NONCE') === nonce
          && singleLine(content, 'CARD_REVIEW_VERDICT') === 'REJECT') {
          result.status = 'REPAIR_REQUIRED'
          result.reason = 'manual_draft_confirmation_rejected'
          result.next_action = `${who} 具名退回當版草稿；canonical 未寫。同一版不重買模型，修正後重新核對。`
          persist(); return result
        }
        if (!launched || !content || sha(target) === beforeSha
          || singleLine(content, 'REVIEWER') !== (who === 'claude' ? 'Claude' : 'Codex')
          || singleLine(content, 'CARD_REVIEW_RUN_NONCE') !== nonce
          || !signedDraft(target, subject, sourceDigest, projectionDigest)) {
          result.status = 'REPAIR_REQUIRED'
          result.reason = 'manual_draft_confirmation_missing'
          result.next_action = `${who} 未交本輪獨立草稿確認；canonical 未寫，下個 tick 只補此確認，最多 ${MAX_ATTESTATION_AUTO_LAUNCHES} 次。`
          persist(); return result
        }
        if (digest(cardSourceSnapshot(root, ep)) !== sourceDigest
          || cardSubject(root, ep, inventory.map(s => s.role)) !== subject
          || draftProjectionDigest(root, ep) !== projectionDigest) {
          result.status = 'PROTECTED_SOURCE_CHANGED'
          result.next_action = `${who} 草稿覆核期間來源或卡面換版；不升格，兩方須重新核對當版。`
          persist(); return result
        }
        confirmed[who] = { launcher_code: 0, nonce, review_sha256: sha(target) }
        persist()
      }
      if (!['claude', 'codex'].every(confirmationValid)) {
        result.status = 'REPAIR_REQUIRED'
        result.reason = 'manual_draft_confirmation_missing'
        persist(); return result
      }
      const value = { schema_version: DRAFT_ACCEPTANCE_SCHEMA, episode: ep, attempt: prior?.attempts ?? 0,
        origin: 'manual_after_automatic_rounds', subject, output_sha256: cardHashes(root, ep, inventory.map(s => s.role)),
        source_digest: sourceDigest, source_sha256: sourceHashes,
        draft_projection: draftProjectionBinding(root, ep), draft_projection_digest: projectionDigest,
        reviews: [confirmFiles.claude, confirmFiles.codex] }
      const bytes = `${JSON.stringify(value, null, 2)}\n`
      // Content-addressed and write-once: a retry after a producer block
      // reuses the same receipt; a different receipt under this name is foreign.
      const acceptance = path.join(jobDir, `draft-acceptance-manual-${digest([subject, sourceDigest, projectionDigest]).slice(0, 16)}.json`)
      try { fs.writeFileSync(acceptance, bytes, { flag: 'wx' }) }
      catch (error) {
        if (error.code !== 'EEXIST' || fs.readFileSync(acceptance, 'utf8') !== bytes) {
          result.status = 'REPAIR_REQUIRED'
          result.reason = 'manual_draft_acceptance_invalid'
          result.next_action = `${path.relative(root, acceptance)} 已存在但內容與當版人工簽收不同（${error.code ?? error.message}）；不覆寫、不升格，須人工裁定。`
          persist(); return result
        }
      }
      attempt = prior?.attempts ?? 0
      result.draft_acceptance = path.relative(root, acceptance)
      result.draft_review_paths = [confirmFiles.claude, confirmFiles.codex]
      persist()
      return finishRelease(attempt)
    }
    const reviews = candidates.find(paths => paths.length === 2
      && paths.every(p => regular(root, p) && acknowledged(path.join(root, p)))
      && paths.every(p => regular(root, p) && signedReview(path.join(root, p), subject, sourceDigest, sourceBoundReview(ep)))
      && (sourceBoundReview(ep) || sourcesSame)
      && (!releaseLane || (releaseCompleted(root, ep, paths) && releaseProvenanceSame(root, ep, prior))))
    if (reviews) {
      const good = await verifyGates()
        && digest(cardSourceSnapshot(root, ep)) === sourceDigest
        && cardSubject(root, ep, inventory.map(s => s.role)) === subject
      if (verifyReviewedOnly) {
        try { result.bound_research_verification = await verifyBoundCardResearchInputs(root, ep, verifySelectionReport) }
        catch (error) {
          result.status = 'INPUT_BLOCKED'
          result.input_errors = [error.message]
          persist(); return result
        }
      }
      if (good) {
        result.status = 'CARDS_VERIFIED'
        result.last_verified_source_digest = sourceDigest
        result.output_sha256 = cardHashes(root, ep, inventory.map(s => s.role))
        result.review_paths = reviews
        if (releaseLane) result.verified_evidence_sha256 = releaseEvidenceHashes(root, ep, reviews)
        result.finished_at = new Date().toISOString()
        persist()
        return { ...result, status: 'ALREADY_VERIFIED' }
      }
    }
  }
  if (verifiedDigest && prior.input_sha256 === inputSha && sourcesSame) {
    const hashes = cardHashes(root, ep, inventory.map(s => s.role))
    const subject = digest(hashes)
    const reviews = prior.review_paths ?? []
    const same = Object.keys(hashes).length > 0 && digest(hashes) === digest(prior.output_sha256)
      && inventory.every(s => s.status === 'PRESENT_UNVERIFIED')
      && reviews.length === 2 && reviews.every(p => regular(root, p) && signedReview(path.join(root, p), subject, sourceDigest, sourceBoundReview(ep)))
      && (!releaseLane || (releaseCompleted(root, ep, reviews) && releaseProvenanceSame(root, ep, prior)))
    result.status = same && await verifyGates() ? 'CARDS_VERIFIED' : 'OUTPUT_CHANGED_REVIEW_REQUIRED'
    if (digest(cardSourceSnapshot(root, ep)) !== digest(sourceHashes)) result.status = 'INPUT_CHANGED_REVIEW_REQUIRED'
    if (digest(cardHashes(root, ep, inventory.map(s => s.role))) !== subject) result.status = 'OUTPUT_CHANGED_REVIEW_REQUIRED'
    if (result.status === 'CARDS_VERIFIED') Object.assign(result, {
      output_sha256: hashes, review_paths: reviews, last_verified_source_digest: sourceDigest,
      ...(releaseLane ? { verified_evidence_sha256: releaseEvidenceHashes(root, ep, reviews) } : {}),
    })
    persist()
    return { ...result, status: result.status === 'CARDS_VERIFIED' ? 'ALREADY_VERIFIED' : result.status }
  }
  if (verifiedDigest && prior?.status !== 'CARDS_VERIFIED' && !verifyReviewedOnly) {
    result.status = 'REVIEW_REQUIRED'
    result.next_action = '圖卡曾驗收，但輸入版本或重驗狀態未能直接復原；先核對來源與雙方當版簽名，不自動重買模型。'
    persist()
    return result
  }
  // Explicit after-air-date reconciliation may only consume already-rendered,
  // independently signed exact bytes. Never fall through to the model path.
  if (verifyReviewedOnly) {
    result.status = 'REPAIR_REQUIRED'
    result.reason = 'reviewed_card_receipt_not_verified'
    result.next_action = result.post_deadline_source_changes?.length
      ? `補驗前已存在的卡片來源換版：${result.post_deadline_source_changes.map(x => `${x.path} → ${x.after ?? 'DELETED'}`).join('、')}。兩位審核者須各自逐檔寫 CARD_SOURCE_CHANGE_ACK，並重簽當版卡圖／總來源 SHA；此入口不呼叫模型。`
      : '圖卡缺件、當版雙方簽名或 gate 未通過；先定點修復再重簽。此入口不會呼叫模型、也不代表已發布。'
    persist(); return result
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
    result.next_action = releaseLane && !releaseStage(root, ep)
      ? `同集兩輪自動圖卡互審額度已用完，canonical 未寫入。Code 定點修草稿（card-data 維持 draft=true）後，兩位審核者分別在 data/card-jobs/${ep}/manual-claude-review.md、manual-codex-review.md 對同一版草稿簽 CARD_SUBJECT_SHA256、CARD_SOURCE_SHA256、CARD_DRAFT_PROJECTION_SHA256（node tools/run-podcast-card-job.mjs --subject ${ep}）。下一個 tick 由 runner 寫接受收據、跑同一個 producer 升格與兩份唯讀當版復核，再跑 gate；不自動購買第三輪繪圖。`
      : '同集兩輪自動圖卡互審額度已用完；Code 定點修卡後，兩位審核者分別在 data/card-jobs/本集/manual-claude-review.md、manual-codex-review.md 簽當版 CARD_SUBJECT_SHA256；EP58 起還須簽 CARD_SOURCE_SHA256。下一個 tick 只跑 gate 驗收，不自動購買第三輪。'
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
      + `掃描器在播出日 20:00 前拒跑；本機 release 排程每五分鐘重試，20:00 後接住正式發行。若排程失敗，Code 才手動跑 /bin/bash tools/podcast-release-trigger.sh（同一把 producer lock）；產出後下一個 tick 自動接續，不重置額度。`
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
  let before = snapshot(root, ep)
  const requirements = waiting.length && attempt === 1
    ? `本集 ${ep} (${current.registry.air_date}) 第一輪只做有資料的缺件：${actionable.map(s => s.role).join('、')}。${waiting.map(s => `${s.role} 缺 ${s.input_missing.join('、')}`).join('；')}，這輪不得繪製、推定名單或拿前集代替。整集最終仍須交齊 ${inventory.map(s => s.role).join('、')}，缺料那組留到上游定案後的下一輪。`
    : `本集 ${ep} (${current.registry.air_date}) 的全部 ${inventory.length} 組圖卡：${inventory.map(s => s.role).join('、')}。`
  const releaseRound = releaseLane && !waiting.some(s => s.role === 'friday_carousel')
  const methodRead = Number(ep.slice(2)) >= 58 && hasBoundSourceFreeze({ podcastDir: root, episode: ep })
    ? `先讀 ${root}/${ep}/cowork/method-snapshots/manifest.json，並按 role 的 snapshot_path 讀 cowork_workflow、episode_playbook、production_guideline、audience_and_tone、voice_profile、card_format_system；card-process receipt 的 audited 須填實際讀過的這三份受眾／口吻／卡面 snapshot_path 與本集 audience-brief.json，不得拿 root 路徑冒充；不要改讀 root 當下的新版本。`
    : `先讀 ${root}/cowork-workflow.md、EPISODE-PLAYBOOK.md 的本集集型圖卡規範、production-guideline.md。`
  const cardFormatReference = Number(ep.slice(2)) >= 58 && hasBoundSourceFreeze({ podcastDir: root, episode: ep })
    ? '當集 manifest 裡 card_format_system 的 snapshot_path' : 'card-format-system.md'
  let shared = `${methodRead}並看近期核准圖卡。\n${requirements}\n原料入口 ${briefPath}。Code 負責圖卡，本機 Claude Code 主筆寫稿，彼此獨立。禁止改任何廣播稿、標題敘述、主筆工作目錄、研究 brief、行情 canonical、registry、tools、排程、錄音；禁止 OCR、Notion、發布、git commit。只改本集圖卡及必要的卡面 manifest/scoped review。若共用 audience brief 修改會牽動寫稿，留下具體衝突，不代改。資料只取當期已驗證原料；絕不沿用前集數值或捏造新聞抓取時間、URL、核准、另一模型評語。缺觀點證據可明講缺口，不能亂選股或假造命中。用既有 renderer。每個 scope 都要實際圖片、貼文與來源對照。第一組完成後繼續其他組；本集 ${inventory.length} 組全部列入 manifest，再做全體收據。20 分鐘內完成本輪並在 ${jobDir} 留下具體待辦；不要複製大音檔或整個repo。\n`
    + (current.slotType === 'fri' ? `週五卡先完整讀 ${cardFormatReference} §4.1：Q1 只能投影正式 research-mainline issuance；缺發行紀錄不等於 CASH，禁止回退 scanner.main_ranking 或強迫每格兩檔。Q2–Q4 保留已核定 scanner 原名單及順序。渲染不得寫 frozen-calls.json、published-calls.json 或研究 issuance；公開卡不放內部策略門檻。${current.episode >= 60 ? 'EP58/下週族群風向/shot.mjs 是已發舊集的歷史 renderer，硬編 EP58 與 policy v1/v2，直接複製執行會拒絕 v3；只可參考版型，不得沿用集號、日期、政策白名單或 Monday-open 分組。新 renderer 須讀本集 issuance.policy_ref 與官方 TWSE 休市表：v3 進場為次週首個交易日開盤，出場為同週最後交易日收盤，週五休市就用週內最後開市日。card-data.generated_from 要綁 research-mainline-trading-calendar-<播出日>.json 的 SHA，prediction_sessions、prediction_calendar_note 與封面「下週＝」都按該原檔計算；正式 producer 會獨立重算，不接受同版文件互相抄日期。' : ''}${releaseRound ? `也不得寫 forecast-contracts.json。renderer 必須在卡資料夾輸出 draft-roster-projection.json（schema_version=${DRAFT_PROJECTION_SCHEMA}，episode、draft_roster、draft_contracts 與 card-data／HTML 同一次出卡 drafted_at，roster_source 綁本集 biaotai-scan exact bytes），card-data.draft=true、HTML 根節點保留 data-draft="true" data-release-ready="false"；三份 canonical 由 runner 的 prepare-friday-release 在雙方接受草稿之後才確定性升格；草稿階段可以重畫，模型不代寫 canonical、不手改升格後的檔。` : ''}卡②必須核對前週公開卡的母體，不能拿方法介紹冒充開獎；缺公開存證不能宣稱未發布。卡②時計只認 verdicts.computed.json 的 return_basis：v2 是「當週首個交易日開盤至週五收盤」，v3 是「當週首個交易日開盤至最後交易日收盤」；週五休市不停止選股，應依已驗官方日曆用週內最後開市日收盤，不得直接沿用 EP58 renderer 的「週一開盤」分組。週曆與交易日分開，休市日不當成交／收盤日。事件公布時間若晚於卡面要做決策的截止時間，不得寫成該決策的原因；大盤外資總額只代表總體風險，不替單一產業的買盤和獲利下結論。封面先找出當期兩項已驗事實的矛盾，避免只列事件目錄或看漲說漲。\n` : '')
    + (current.slotType === 'fri' && current.episode >= 60 ? '封面週期行依 §4.1 使用 M/D – M/D，也可用完整 ISO 日期；兩端都必須對應官方日曆重算的本集預測窗，不可把休市日當收盤日。\n' : '')
    + `圖卡不讀未定稿口吻；當集主張以已綁 research-pack 為準；canonical thesis 若存在，只核對是否一致，不拿它當等卡前置件。已完成 scope 只修受影響部分。審核原文末附唯一一行 CARD_REVIEW_VERDICT: ACCEPT 或 REJECT，並附工具實算：node tools/run-podcast-card-job.mjs --subject ${ep}（cwd=${root}），輸出 CARD_SUBJECT_SHA256${sourceBoundReview(ep) ? ' 與 CARD_SOURCE_SHA256，兩行都須照實簽入' : ''}${releaseLane ? '；週五草稿另輸出 CARD_DRAFT_PROJECTION_SHA256，草稿簽也要照實簽入這一行' : ''}；只有全部問題解決、自己實際看過最終圖才簽 ACCEPT。\n`
  // The common sentence above predates v3. Reusing EP58's hard-coded Friday
  // renderer would contradict the same brief's policy/calendar requirements.
  if (current.slotType === 'fri' && current.episode >= 60) {
    shared = shared.replace('用既有 renderer。',
      '週五「下週族群表態」先依本集正式 policy_ref、官方交易日曆與研究發行紀錄產出當集 card-data.json、draft-roster-projection.json；另建 render-options.json（schema_version=friday-carousel-render-options-v1、episode、revealWindows、closedDayNames、revealCorrection；開獎窗照 definition-lock，休市名稱照官方日曆，無更正填 null）。從 podcast 根執行 node tools/render-friday-carousel-draft.mjs --episode ' + ep + ' 產四頁 HTML／PNG／240 縮圖及 render-qa 收據，失敗就修當集輸入，不複製 EP58/下週族群風向/shot.mjs，也不重寫每集渲染程式。此 CLI 只證視覺草稿，不能代替 check-card-qa、雙方實看、正式升格與發布回執；不得拿 DRAFT_VISUAL_QA_PASS 冒充整組圖卡完成。')
  }
  if (q1TrialEpisode(ep)) {
    shared = shared.replace('Q1 只能投影正式 research-mainline issuance；缺發行紀錄不等於 CASH，禁止回退 scanner.main_ranking 或強迫每格兩檔。',
      'Q1 exact 投影 scanner.q1_rule_trial.ranking，標試行，0 檔顯示本週無符合；研究主線為內部影子，不擋出卡。不得用舊 scanner.main_ranking 補位。')
      .replace('依本集正式 policy_ref、官方交易日曆與研究發行紀錄產出', '依本集 scanner 與官方日曆產出')
      .replace('新 renderer 須讀本集 issuance.policy_ref', '新 renderer 須讀本集 scanner.q1_rule_trial.policy_ref')
      .replace('v3 進場為次週首個交易日開盤，出場為同週最後交易日收盤', 'trial 公開計分基期為選股週最後交易日收盤，期末為觀察週最後交易日收盤')
    shared += `\nEP62+ 試行：從當集 scanner.q1_rule_trial 重算 Q1；寫好當集草稿的開獎與日期後，執行 node tools/prepare-q1-rule-trial-draft.mjs --episode ${ep}，再執行通用 renderer。Q1 不採研究主線 issuance 或 settlement；公開計分仍採選股週末收盤到觀察週末收盤。卡面須標試行與進場價差異，不宣稱勝率。\n`
  }
  if (waiting.length && attempt === 1) shared = shared.replace(`第一組完成後繼續其他組；本集 ${inventory.length} 組全部列入 manifest，再做全體收據。`, '只完成本輪有來源的 scope；缺上游組不繪製、不登記為已完成，整集收據維持未完成。')
  const producerBrief = path.join(jobDir, `producer-${attempt}.md`)
  fs.writeFileSync(producerBrief, `${shared}\n你是 Claude Code 主責產製者。反駁只做一組/只跑gate算完成的想法。查看已完成部分避免重做，${waiting.length && attempt === 1 ? '完成本輪有來源的 scope；缺上游組等待下一輪' : '完成所有 scope'}。${attempt > 1 ? `先互讀 ${jobDir}/codex-review-${attempt - 1}.md，逐項同意或提出具體反證並解決分歧。` : ''}你只能記自己的審核，Codex 下一階段會獨立反證。最終原文寫 ${jobDir}/claude-review-${attempt}.md。`)
  const produced = await exec('claude-card-production', '/bin/bash', [path.join(workspaceRoot, 'scripts/launch-claude.sh'), '--local', producerBrief], workspaceRoot, { ...process.env, ...CLAUDE_MODEL_ENV, CLAUDE_LOCAL_OUTPUT_FORMAT: 'json' })
  if (produced && releaseRound && q1TrialEpisode(ep)) {
    if (!await exec('q1-trial-draft-projection', process.execPath,
      [path.join(root, 'tools/prepare-q1-rule-trial-draft.mjs'), '--episode', ep, '--root', root], root)
      || !await exec('q1-trial-draft-render', process.execPath,
        [path.join(root, 'tools/render-friday-carousel-draft.mjs'), '--episode', ep, '--root', root], root)) {
      result.status = 'RELEASE_BLOCKED'
      result.error_code = 'Q1_TRIAL_DRAFT_BLOCKED'
      result.next_action = '查 scanner snapshot、當集 draft 與 renderer 錯誤；未通過不得升格。'
      persist(); return result
    }
  }
  // EP60+: the model renders a draft only. Both reviewers must accept the
  // exact draft before the deterministic producer writes anything canonical.
  // The draft card-data and projection are renderer outputs that the source
  // snapshot binds; drawing (or the reviewer redrawing) the draft may change
  // them and nothing else. Re-baseline on them only.
  const renderOwned = releaseRound ? new Set(Object.keys(draftProjectionBinding(root, ep))) : new Set()
  const rebaselineDraft = () => {
    const now = cardSourceSnapshot(root, ep)
    const drift = [...new Set([...Object.keys(now), ...Object.keys(sourceHashes)])].sort()
      .filter(p => (now[p] ?? null) !== (sourceHashes[p] ?? null) && !renderOwned.has(p))
    if (drift.length) return drift
    sourceHashes = now
    sourceDigest = digest(now)
    result.source_sha256 = now
    return []
  }
  if (releaseRound) {
    const touched = Object.entries(snapshot(root, ep)).filter(([relative, hash]) => before[relative] !== hash).map(([relative]) => relative)
    const drift = touched.length ? [] : rebaselineDraft()
    if (touched.length || drift.length) {
      result.status = 'PROTECTED_SOURCE_CHANGED'
      result.changed = touched.length ? touched : drift; persist(); return result
    }
    persist()
  }
  const reviewerBrief = path.join(jobDir, `reviewer-${attempt}.md`)
  // The reviewer needs an independent, current-version audit, not the
  // producer's full work order. EP58 spent more time re-reviewing than drawing.
  let reviewerContext = Number(ep.slice(2)) >= 60
    ? `${methodRead}\n本集 ${ep} (${current.registry.air_date}) 驗收範圍：${inventory.map(s => s.role).join('、')}；本輪缺上游者只記缺件，不補畫。原料入口 ${briefPath}。先看本輪實際圖片、card-data 與 ${cardFormatReference}${current.slotType === 'fri' ? ' §4.1' : ''}；有 source-map 的系列讀當版 source-map，週五族群風向沒有該檔時依 card-data.generated_from 及正式 issuance／settlement 逐項追到已驗來源與 SHA，不得要求它補一份不存在的 source-map。只查卡面實際主張及其關鍵反證，不重讀與卡面無關的整包原始檔，也不執行產製任務。四項分開下判斷：①每個數字／公司／日期與來源是否一致；②承諾的組數、正式發行名單及前週公開母體是否齊全；③交易日、政策版本與開獎期間是否正確；④逐張 1080／240 的可讀性、觀點與口吻。任何應有來源缺失、具體反證或卡面未看見即 REJECT，附檔名與定點修法；不得以省時為由略過既有 gate、改 SHA 或冒充實看。${current.slotType === 'fri' ? 'Q1 只認正式 research-mainline issuance；Q2–Q4 核對 final scanner。v3 以次週首個交易日開盤到同週最後交易日收盤，休市日不可當成交日；EP60+ 再用官方日曆與 resolveResearchMainlineExecutionWindow 獨立重算卡面的「下週＝」、card-data 與 contracts，不能只看它們互相一致。' : ''}禁止改廣播稿、標題敘述、研究 brief、canonical、registry、tools、排程、Notion 或已發圖卡。`
    : shared
  if (q1TrialEpisode(ep)) reviewerContext = reviewerContext
    .replace('及正式 issuance／settlement', '及當集 scanner、政策與原始營收快照')
    .replace('Q1 只認正式 research-mainline issuance；Q2–Q4 核對 final scanner。v3 以次週首個交易日開盤到同週最後交易日收盤，休市日不可當成交日；EP60+ 再用官方日曆與 resolveResearchMainlineExecutionWindow 獨立重算卡面的「下週＝」、card-data 與 contracts，不能只看它們互相一致。',
      'Q1 exact 核對 scanner.q1_rule_trial.ranking、政策與原始營收快照，標試行且不足不補；研究主線為內部影子，不作發卡條件。Q2–Q4 核對 final scanner。公開尺以選股週最後交易日收盤至觀察週最後交易日收盤，超額 ±2pp；用官方日曆獨立重算「下週＝」與契約窗口，休市日不可當成交日。卡面需揭露實際進場價可能不同，0 檔須寫本週無符合。')
  fs.writeFileSync(reviewerBrief, `${reviewerContext}\n你是 Codex 獨立卡面驗收者，先逐組用眼睛看實際 PNG/JPG 並核對數字、日期、來源與敘事，在 ${jobDir}/codex-review-${attempt}.md 先寫自己的暫定結論與具名反證；然後才讀 ${jobDir}/claude-review-${attempt}.md，逐項比對、修正或反駁並留痕，不得直接照抄 Claude 的結論。${releaseRound ? 'EP60+ 週五草稿這輪只審不改圖片、HTML、card-data 或 projection；有實質缺口就 REJECT 並寫明定點修法，下輪由產製者修，避免在另一位審核者看過後偷換草稿。' : '請實質反駁並只修圖卡需要修的地方。'}紀錄你的原文 ${jobDir}/codex-review-${attempt}.md；不得幫 Claude 簽名。Claude 產製程序成功=${produced}；失敗也先核對已交付再補缺件。跑既有來源綁定/visual/card-process/QA，審核不得只補收據。${releaseRound ? `EP60+ 週五草稿的三份本集收據不可沿用前集：只在雙方實際看過同一版、決定接受後，對缺收據或本輪改過的 scope 跑 node tools/check-card-process.mjs ${ep} --scope <scope> --init（此指令會重置該 scope 的人審欄位，不得對已驗未改的 scope 重跑），依 Claude 原文與你實際覆核填入真實 audited／reviewers／items；逐張實看 1080 與 240 後，對相應 scope 跑 node tools/check-visual-signoff.mjs ${ep} --sign Codex --scope <scope>；再跑 node tools/check-card-source-alignment.mjs ${ep} --record。任一收據或 gate 紅就記缺口，不得用舊集收據複製、手搬 SHA 或假簽。` : ''}若有實質分歧，記到該檔供下一輪 Claude 互讀回應。`)
  await exec('codex-card-review', '/bin/bash', [path.join(workspaceRoot, 'scripts/launch-codex.sh'), '--local', reviewerBrief], workspaceRoot)
  if (releaseRound) {
    const drift = rebaselineDraft()
    if (drift.length) {
      result.status = 'PROTECTED_SOURCE_CHANGED'
      result.changed = drift; persist(); return result
    }
  }
  const subject = cardSubject(root, ep, inventory.map(s => s.role))
  const projectionDigest = releaseRound ? draftProjectionDigest(root, ep) : null
  const accepted = file => releaseRound ? signedDraft(file, subject, sourceDigest, projectionDigest)
    : signedReview(file, subject, sourceDigest, sourceBoundReview(ep))
  let claudeReview = path.join(jobDir, `claude-review-${attempt}.md`)
  const codexReview = path.join(jobDir, `codex-review-${attempt}.md`)
  if (accepted(codexReview) && !accepted(claudeReview)) {
    claudeReview = path.join(jobDir, `claude-final-review-${attempt}.md`)
    const confirm = path.join(jobDir, `confirm-${attempt}.md`)
    fs.writeFileSync(confirm, `${shared}\n唯讀複核Codex最後版本及 ${codexReview}，不再改圖。逐項同意或反駁；只有同意且實看最後成品才附 CARD_SUBJECT_SHA256: ${subject}${sourceBoundReview(ep) ? ` 與 CARD_SOURCE_SHA256: ${sourceDigest}` : ''}${releaseRound ? ` 與 CARD_DRAFT_PROJECTION_SHA256: ${projectionDigest}` : ''}。未解分歧不簽。原文寫 ${claudeReview}。`)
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
  if (releaseRound) {
    result.draft_review_paths = [claudeReview, codexReview].map(p => path.relative(root, p))
    const draftAccepted = result.sets.every(s => s.status === 'PRESENT_UNVERIFIED')
      && accepted(claudeReview) && accepted(codexReview)
      && subject === cardSubject(root, ep, inventory.map(s => s.role)) && projectionDigest === draftProjectionDigest(root, ep)
    if (!draftAccepted) {
      result.status = 'REVIEW_REQUIRED'
      result.review_paths = result.draft_review_paths
      result.next_action = '草稿未獲兩位審核者對同一版本（subject／source／draft projection）接受；canonical 未寫入，下一輪可重畫後重簽草稿。'
      result.finished_at = new Date().toISOString()
      persist(); return result
    }
    const acceptance = path.join(jobDir, `draft-acceptance-${attempt}.json`)
    fs.writeFileSync(acceptance, `${JSON.stringify({ schema_version: DRAFT_ACCEPTANCE_SCHEMA, episode: ep, attempt,
      subject, output_sha256: cardHashes(root, ep, inventory.map(s => s.role)),
      source_digest: sourceDigest, source_sha256: sourceHashes,
      draft_projection: draftProjectionBinding(root, ep), draft_projection_digest: projectionDigest,
      reviews: result.draft_review_paths }, null, 2)}\n`, { flag: 'wx' })
    result.draft_acceptance = path.relative(root, acceptance)
    persist()
    return finishRelease(attempt)
  }
  let good = result.sets.every(s => s.status === 'PRESENT_UNVERIFIED')
    && signedReview(claudeReview, subject, sourceDigest, sourceBoundReview(ep)) && signedReview(codexReview, subject, sourceDigest, sourceBoundReview(ep))
    && subject === cardSubject(root, ep, inventory.map(s => s.role))
  if (!await verifyGates()) good = false
  if (digest(cardSourceSnapshot(root, ep)) !== digest(sourceHashes)) good = false
  if (subject !== cardSubject(root, ep, inventory.map(s => s.role))) good = false
  result.status = good ? 'CARDS_VERIFIED' : 'REVIEW_REQUIRED'
  if (good) result.last_verified_source_digest = sourceDigest
  result.output_sha256 = cardHashes(root, ep, inventory.map(s => s.role))
  result.review_paths = [claudeReview, codexReview].map(p => path.relative(root, p))
  result.finished_at = new Date().toISOString()
  persist()
  return result
  } catch (error) {
    if (error.message === 'CARD_CHILD_PROCESS_ALIVE') return read(path.join(jobDir, 'latest.json'))
    if (verifiedBeforeAttempt) {
      const failed = { ...base, status: 'REVIEW_REQUIRED', previously_verified: true,
        prior_status: verifiedBeforeAttempt.status,
        attempts: inFlight?.attempts ?? verifiedBeforeAttempt.attempts ?? 0,
        input_sha256: verifiedBeforeAttempt.input_sha256,
        source_sha256: verifiedBeforeAttempt.source_sha256,
        ...(inFlight?.source_sha256 ? { attempted_source_sha256: inFlight.source_sha256 } : {}),
        steps: inFlight?.steps ?? verifiedBeforeAttempt.steps ?? [],
        model_usage_history: inFlight?.model_usage_history ?? verifiedBeforeAttempt.model_usage_history ?? [],
        ...(inFlight?.active_child ? { active_child: inFlight.active_child } : {}),
        ...(inFlight?.model_usage_history_incomplete || verifiedBeforeAttempt.model_usage_history_incomplete
          ? { model_usage_history_incomplete: true } : {}),
        last_verified_source_digest: verifiedBeforeAttempt.last_verified_source_digest
          ?? digest(verifiedBeforeAttempt.source_sha256),
        effective_policy_ref: inFlight?.effective_policy_ref ?? verifiedBeforeAttempt.effective_policy_ref,
        output_sha256: verifiedBeforeAttempt.output_sha256,
        review_paths: verifiedBeforeAttempt.review_paths,
        previously_verified_at: verifiedBeforeAttempt.finished_at,
        input_errors: [`已驗收圖卡重驗中斷：${error.message}`],
        next_action: '核對當版來源、圖卡、雙方簽名及四個 gate；不得把中斷當成從未驗收，也不自動重買模型。' }
      try { atomic(statePath, failed) }
      catch (persistError) {
        throw Error(`已驗收圖卡重驗中斷，且回執無法保存：${error.message}；${persistError.message}`)
      }
      return failed
    }
    throw error
  } finally {
    try { fs.rmSync(workerLock, { recursive: true, force: false }) } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
  }
}
export async function runCardJob(options = {}) {
  try { return await runCardJobInternal(options) }
  catch (error) {
    if (!String(error.message).startsWith('q1 rule trial:')) throw error
    const root = path.resolve(options.podcastDir ?? DEFAULT_ROOT)
    const current = loadEpisodeContract({ podcastDir: root, episodeArg: options.episodeArg ?? 'auto' })
    const statePath = path.join(root, 'data/card-jobs', current.episodeArg, 'latest.json')
    let prior = {}
    try { prior = read(statePath) } catch {}
    const result = { ...prior, episode: current.episodeArg, slot_type: current.slotType,
      status: 'INPUT_BLOCKED', input_errors: [error.message],
      next_action: '核對當集 trial snapshot、raw bytes、政策及覆蓋證據；不得把缺件當本週無符合。' }
    if (!options.check) { fs.mkdirSync(path.dirname(statePath), { recursive: true }); atomic(statePath, result) }
    return result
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
      if (releaseLaneFor(loadEpisodeContract({ podcastDir: DEFAULT_ROOT, episodeArg: process.argv[3] })) && draftIsCurrent(DEFAULT_ROOT, process.argv[3])) {
        console.log(`CARD_DRAFT_PROJECTION_SHA256: ${draftProjectionDigest(DEFAULT_ROOT, process.argv[3])}`)
      }
      process.exit(0)
    }
    if (process.argv[2] === '--print-scoped-index' && /^ep\d+$/.test(process.argv[3] ?? '') && process.argv.length === 4) {
      process.stdout.write(cardMainlineIndexProjection(
        path.join(DEFAULT_ROOT, 'data/strategy-evaluation/research-mainline-shadow-index.json'), DEFAULT_ROOT,
        process.argv[3]))
      process.exit(0)
    }
    if (process.argv[2] === '--verify-reviewed' && /^ep\d+$/.test(process.argv[3] ?? '') && process.argv.length === 4) {
      const result = await runCardJob({ episodeArg: process.argv[3], verifyReviewedOnly: true })
      console.log(JSON.stringify(result, null, 2))
      if (!['ALREADY_VERIFIED', 'CARDS_VERIFIED'].includes(result.status)) process.exitCode = 1
    } else {
      if (process.argv.slice(2).some(a => a !== '--check')) throw new Error('只接受 --check 或 --verify-reviewed ep<N>；正式執行由排程與 OS lock 保護')
      const result = await runCardJob({ check: process.argv.includes('--check') })
      console.log(JSON.stringify(result, null, 2))
      if (['LAUNCHER_UNAVAILABLE', 'RELEASE_BLOCKED', 'RELEASE_FROZEN_AWAITING_ATTESTATION', 'FINAL_DISPUTED', 'INPUT_BLOCKED', 'WAITING_CARD_INPUT', 'WAITING_DISK_SPACE', 'PROCESS_WAITING', 'REPAIR_REQUIRED', 'REVIEW_REQUIRED', 'PROTECTED_SOURCE_CHANGED', 'SOURCE_DRIFT_REVIEW_REQUIRED', 'INPUT_CHANGED_REVIEW_REQUIRED', 'OUTPUT_CHANGED_REVIEW_REQUIRED'].includes(result.status)) process.exitCode = 1
    }
  } catch (error) { console.error(`CARD_JOB_BLOCKED ${error.message}`); process.exitCode = 2 }
}
