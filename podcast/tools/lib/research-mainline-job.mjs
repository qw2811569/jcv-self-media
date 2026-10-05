// Independent research-mainline issuance lane (STOCK/CASH, never MISSED/VOID).
// Code only schedules, validates and registers exact bytes. The judgment comes
// from Codex + Claude memos, a shared decision proposal, and a mutual review in
// which both parties sign the same proposal SHA. External calendar/review/
// registry blockers are decided before a model is spawned; proposal validity
// is checked after the synthesis stage, before mutual review.
import fs from 'node:fs'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'

import {
  CANONICAL_RESEARCH_MAINLINE_INDEX,
  RESEARCH_MAINLINE_ISSUANCE_BASENAME,
  RESEARCH_MAINLINE_ISSUANCE_CONTRACT,
  RESEARCH_MAINLINE_ISSUANCE_CONTRACT_V2,
  RESEARCH_MAINLINE_ISSUANCE_CONTRACT_V3,
  RESEARCH_MAINLINE_POLICY_CONTRACT_V2,
  RESEARCH_MAINLINE_POLICY_CONTRACT_V3,
  RESEARCH_MAINLINE_STRATEGY_ID,
  normalizeResearchMainlineEpisode,
  parseResearchMainlineTradingCalendar,
  researchMainlineWeekday,
  resolveResearchMainlineExecutionWindow,
  validateResearchMainlineCandidateUniverse,
  validateResearchMainlineIndex,
  validateResearchMainlineIssuance,
} from './research-mainline-strategy.mjs'
import {
  expectedResearchMainlinePolicyEntry,
  loadResearchMainlinePolicyLineage,
} from './research-mainline-lineage.mjs'
import { checkResearchMainlineStrategyState } from '../check-research-mainline-strategy.mjs'

export const JOB_STATE_CONTRACT = 'research-mainline-job-state-v0'
// Runner-local draft contract. It re-uses the issuance `calls` schema verbatim;
// it only adds which source bytes the two signers agreed on. Not yet in the
// canonical spec (research-mainline-shadow-v1.md) — see implementation report.
export const DECISION_PROPOSAL_CONTRACT = 'research-mainline-decision-proposal-v0'
export const SETTLEMENT_LOCK = 'data/strategy-evaluation/.process-settlement-lock'
export const JOB_ROOT = 'data/mainline-jobs'
export const MAX_ATTEMPTS_PER_STAGE = 2
// EP60 lost its Codex memo to one 20-minute timeout plus one capacity error.
// Only the two parallel memos get a third attempt and 40 minutes: every later
// stage runs in sequence, and 3×40 minutes each cannot fit 16:30–23:00.
export const MEMO_MAX_ATTEMPTS = 3
const STAGE_TIMEOUT_MS = 20 * 60_000
const MEMO_TIMEOUT_MS = 40 * 60_000
export const MAX_DECISION_REVISIONS = 1
const MODEL_SPAWN_START_MINUTE = 16 * 60 + 30
const MODEL_SPAWN_END_MINUTE = 23 * 60 // last hour: assemble only, never buy
const PROPOSAL_ROLES = new Set(['MAINLINE', 'UNIVERSE', 'CATALYST', 'PEER', 'MARKET', 'CHIP'])
const SIGN_LINE = /^MAINLINE_DECISION_SHA256\[(codex|claude)\]:[ \t]*([a-f0-9]{64})[ \t]*$/u
const REVIEW_SOURCE_PATH = /(?:^|[\s`"'(「\/])((?:ep[1-9]\d*|data)\/[^\s`"'()<>「」\[\]{}，。；：、]+?\.(?:md|json|pdf|csv|txt|html))/gu
const EXIT_ZERO = new Set(['ISSUED', 'ALREADY_ISSUED', 'NOT_DUE', 'READY'])

export function stageAttemptLimit(stage) {
  return STAGES[stage]?.output === 'memo' ? MEMO_MAX_ATTEMPTS : MAX_ATTEMPTS_PER_STAGE
}

export function stageTimeoutMs(stage) {
  return STAGES[stage]?.output === 'memo' ? MEMO_TIMEOUT_MS : STAGE_TIMEOUT_MS
}

export const STAGES = Object.freeze({
  codex_memo: { party: 'codex', output: 'memo' },
  claude_memo: { party: 'claude', output: 'memo' },
  claude_proposal: { party: 'claude', output: 'proposal_pair' },
  claude_mutual: { party: 'claude', output: 'mutual' },
  codex_mutual: { party: 'codex', output: 'mutual' },
  claude_proposal_r2: { party: 'claude', output: 'proposal_revision' },
  claude_mutual_r2: { party: 'claude', output: 'mutual' },
  codex_mutual_r2: { party: 'codex', output: 'mutual' },
})

const sha = raw => createHash('sha256').update(raw).digest('hex')
const jsonBytes = value => Buffer.from(`${JSON.stringify(value, null, 2)}\n`)

export function exitCodeFor(result) {
  return EXIT_ZERO.has(result?.status) ? 0 : 1
}

function taipei(now) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(now).filter(part => part.type !== 'literal').map(part => [part.type, part.value]))
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    minute: Number(parts.hour) * 60 + Number(parts.minute),
    iso: `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}+08:00`,
  }
}

function contained(root, rel) {
  if (typeof rel !== 'string' || !rel || path.isAbsolute(rel) || rel.includes('\\') || rel.split('/').includes('..')) {
    throw new Error(`path must be podcast-relative POSIX: ${rel}`)
  }
  const resolved = path.resolve(root, rel)
  let current = root
  for (const part of path.relative(root, resolved).split(path.sep)) {
    current = path.join(current, part)
    if (fs.existsSync(current) && fs.lstatSync(current).isSymbolicLink()) throw new Error(`symlink rejected: ${rel}`)
  }
  return resolved
}

function readIf(root, rel) {
  const file = contained(root, rel)
  return fs.existsSync(file) ? fs.readFileSync(file) : null
}

function atomicWrite(file, raw) {
  const temporary = `${file}.${randomUUID()}.tmp`
  fs.writeFileSync(temporary, raw, { flag: 'wx' })
  fs.renameSync(temporary, file)
}

export function jobPaths(episode, selectionDate) {
  const dir = `${JOB_ROOT}/${episode}`
  return {
    dir,
    lock: `${dir}/.lock`,
    state: `${dir}/state.json`,
    journal: `${dir}/commit-journal.json`,
    codex_memo: `${episode}/research-mainline-codex-${selectionDate}.md`,
    claude_memo: `${episode}/research-mainline-claude-${selectionDate}.md`,
    mutual: `${episode}/research-mainline-mutual-review-${selectionDate}.md`,
    proposal: `${episode}/research-mainline-decision-${selectionDate}.json`,
    mutual_r2: `${episode}/research-mainline-mutual-review-r2-${selectionDate}.md`,
    proposal_r2: `${episode}/research-mainline-decision-r2-${selectionDate}.json`,
    universe: `${episode}/research-mainline-candidate-universe-${selectionDate}.json`,
    calendar: `${episode}/research-mainline-trading-calendar-${selectionDate}.json`,
    issuance: `${episode}/${RESEARCH_MAINLINE_ISSUANCE_BASENAME}`,
  }
}

// ---------------------------------------------------------------- gates
// Pure read. Returns everything a writer needs, or blockers. Never spawns.
export function inspectResearchMainlineJob({ podcastDir, episode: input = null, now = new Date() }) {
  const root = fs.realpathSync(podcastDir)
  const local = taipei(now)
  const blockers = []
  const block = (code, message) => { blockers.push({ code, message }) }
  const base = { episode: null, sequence: null, selection_date: null, blockers, model_calls: 0 }

  let registry
  try { registry = JSON.parse(fs.readFileSync(contained(root, 'episode-registry.json'), 'utf8')) }
  catch (error) { block('REGISTRY_BLOCKED', `episode-registry.json 無法讀取：${error.message}`); return finish(base) }
  let episode
  try { episode = normalizeResearchMainlineEpisode(input ?? registry.active_episode ?? '') }
  catch { block('REGISTRY_BLOCKED', `需要明確 --episode ep<N>（registry active=${registry.active_episode ?? 'none'}）`); return finish(base) }
  base.episode = episode
  const row = registry.episodes?.[episode]
  if (!row || row.slot_type !== 'fri' || typeof row.air_date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/u.test(row.air_date)
    || researchMainlineWeekday(row.air_date) !== 'Fri') {
    block('REGISTRY_BLOCKED', `registry 沒有 ${episode} 的合法週五 slot（slot_type=fri、air_date 為週五）；不推定集號或日期`)
    return finish(base)
  }
  const selectionDate = row.air_date
  base.selection_date = selectionDate
  const paths = jobPaths(episode, selectionDate)
  base.paths = paths

  // index + policy lineage; active policy bytes must match the index pin.
  let indexRaw, index, lineage, effective
  try {
    indexRaw = fs.readFileSync(contained(root, CANONICAL_RESEARCH_MAINLINE_INDEX))
    index = validateResearchMainlineIndex(JSON.parse(indexRaw))
    lineage = loadResearchMainlinePolicyLineage({ podcastDir: root, activeRef: index.active_policy_ref })
    effective = expectedResearchMainlinePolicyEntry(lineage, { episode, selection_date: selectionDate })
  } catch (error) {
    block('POLICY_BLOCKED', `index／policy lineage 未通過驗證：${error.message}`)
    return finish(base)
  }
  base.policy_ref = effective.ref

  const existing = index.entries.filter(entry => entry.episode === episode)
  const issuanceOnDisk = fs.existsSync(contained(root, paths.issuance))
  if (existing.length) {
    const entry = existing[0]
    base.sequence = entry.sequence
    const journalRaw = readIf(root, paths.journal)
    if (journalRaw) {
      let phase
      try { phase = JSON.parse(journalRaw).phase }
      catch (error) {
        block('RECOVERY_REQUIRED', `${paths.journal} 無法解析：${error.message}`)
        return finish(base)
      }
      if (phase !== 'COMMITTED') {
        block('RECOVERY_REQUIRED', `${paths.journal} phase=${phase ?? 'missing'}；帳本雖有本集登記，但前次寫入未完成，不能報已發行`)
        return finish(base)
      }
    }
    try { checkResearchMainlineStrategyState(root, episode) }
    catch (error) {
      block('RECOVERY_REQUIRED', `${episode} 雖在 index 登記，但完整 checker 未過：${error.message}`)
      return finish(base)
    }
    return finish({ ...base, status: entry.issuance_ref ? 'ALREADY_ISSUED' : 'ALREADY_TERMINAL',
      next_action: entry.issuance_ref ? '本集已有登記的 issuance；不重寫。'
        : `本集已登記無 issuance 的終局（settlement ${entry.settlement_ref?.path}）；lane 不轉成 STOCK／CASH。` })
  }
  if (issuanceOnDisk) {
    block('RECOVERY_REQUIRED', `${paths.issuance} 已存在但未登記 index；不寫第二份，先查 ${paths.journal}`)
  }

  // sequence and consecutive Friday, same rule as the MISSED recorder.
  const weekly = index.entries.filter(entry => entry.cohort_kind === 'WEEKLY')
  const sequence = weekly.length + 1
  base.sequence = sequence
  const root0 = lineage.at(-1).policy.effective_from
  const expected = new Date(`${root0.selection_date}T00:00:00Z`)
  expected.setUTCDate(expected.getUTCDate() + 7 * (sequence - 1))
  if (selectionDate !== expected.toISOString().slice(0, 10) || Number(episode.slice(2)) < Number(root0.episode.slice(2))) {
    block('SEQUENCE_BLOCKED', `第 ${sequence} 週應在 ${expected.toISOString().slice(0, 10)}(Fri) 選股，registry ${episode}=${selectionDate}；不跳號、不補前週`)
  }

  // v2/v3 derive their windows from pinned TWSE bytes. A closed Friday blocks
  // v2, while v3 exits on the last open session of that same week.
  const v3 = effective.policy.contract_version === RESEARCH_MAINLINE_POLICY_CONTRACT_V3
  const v2 = v3 || effective.policy.contract_version === RESEARCH_MAINLINE_POLICY_CONTRACT_V2
  let calendar = null
  let window = null
  if (v2) {
    let raw = null
    try { raw = readIf(root, paths.calendar) }
    catch (error) { block('CALENDAR_EVIDENCE_REQUIRED', error.message) }
    if (!raw) {
      if (!blockers.some(item => item.code === 'CALENDAR_EVIDENCE_REQUIRED')) block('CALENDAR_EVIDENCE_REQUIRED', `缺 ${paths.calendar}（TWSE holidaySchedule 原始 bytes）；不叫模型、不推定交易日`)
    } else {
      try {
        calendar = parseResearchMainlineTradingCalendar(raw)
        window = resolveResearchMainlineExecutionWindow({ selectionDate, entryTiming: 'FIRST_TRADING_DAY_OPEN',
          exitRule: effective.policy.calendar_contract.exit_rule, calendar })
      } catch (error) {
        // No applicable trading day, or a v2 Friday closure, requires a human
        // ruling. Unreadable bytes or an uncovered year are evidence gaps.
        if (error.code === 'CALENDAR_RULING_REQUIRED') block('CALENDAR_RULING_REQUIRED', `${error.message}；lane 不代選 VOID_CALENDAR／MISSED／CASH／出場日`)
        else block('CALENDAR_EVIDENCE_REQUIRED', `${paths.calendar} 不能當交易日證據：${error.message}`)
      }
    }
  } else {
    window = resolveResearchMainlineExecutionWindow({ selectionDate, entryTiming: 'MONDAY_OPEN' })
  }
  base.window = window
  base.calendar_sha256 = calendar?.sha256 ?? null

  // four-week review: every closed block before this sequence needs a signed row.
  for (let start = 1; start + 3 <= sequence - 1; start += 4) {
    const end = start + 3
    const group = weekly.filter(entry => entry.sequence >= start && entry.sequence <= end)
    if (group.length !== 4 || group.some(entry => !entry.settlement_ref)) {
      block('FOUR_WEEK_REVIEW_REQUIRED', `第 ${start}–${end} 週尚未全部結算，不能發第 ${sequence} 週`)
      break
    }
    if (!index.reviews.some(review => review.start_sequence === start && review.end_sequence === end)) {
      block('FOUR_WEEK_REVIEW_REQUIRED', `第 ${start}–${end} 週正式回顧未簽；第 ${sequence} 週發行前必須先完成`)
      break
    }
  }
  if (!blockers.length && weekly.length) {
    try { checkResearchMainlineStrategyState(root, weekly.at(-1).episode) }
    catch (error) { block('POLICY_BLOCKED', `既有帳本未通過完整 checker：${error.message}`) }
  }

  base.window_key = sha(JSON.stringify([episode, selectionDate, sequence, effective.ref, base.calendar_sha256]))
  const cutoffPassed = local.date > selectionDate
  if (cutoffPassed) {
    block('DEADLINE_PASSED', `${selectionDate}(Fri) 23:59:59.999 台北截止已過；不發 STOCK／CASH。漏發登記是 record-research-mainline-missed 的事，lane 不代記`)
  }
  const context = { root, local, registry, row, index, indexRaw, lineage, effective, calendar, window, paths, v2, v3 }
  if (blockers.length) return finish(base, context)
  if (local.date < selectionDate) {
    return finish({ ...base, status: 'NOT_DUE', next_action: `前置檢查通過；${selectionDate}(Fri) 16:30 後才可叫模型` }, context)
  }
  return finish({ ...base, status: 'READY',
    spawn_allowed: local.minute >= MODEL_SPAWN_START_MINUTE && local.minute < MODEL_SPAWN_END_MINUTE,
    next_action: '前置檢查通過；writer 模式依 state 補缺的 memo／互審，再組 issuance' }, context)

  function finish(result, ctx = null) {
    const out = { ...result }
    if (!out.status) {
      out.status = blockers[0]?.code ?? 'REGISTRY_BLOCKED'
      out.next_action = blockers.map(item => item.message).join('；')
    }
    Object.defineProperty(out, 'context', { value: ctx, enumerable: false })
    return out
  }
}

// ---------------------------------------------------------------- decision inputs

export function parseDecisionSignatures(text) {
  const by = { codex: [], claude: [] }
  let fence = null
  for (const line of String(text).split(/\r?\n/u)) {
    const marker = line.match(/^\s*(`{3,}|~{3,})/u)?.[1] ?? null
    if (marker) {
      if (!fence) fence = marker[0]
      else if (fence === marker[0]) fence = null
      continue
    }
    if (fence || /^\s*>/u.test(line)) continue
    const sign = line.match(SIGN_LINE)
    if (sign) by[sign[1]].push(sign[2])
  }
  return by
}

function preReviewSourceInventory(root, paths) {
  const out = {}
  const episode = paths.issuance.split('/')[0]
  const visit = rel => {
    const dir = contained(root, rel)
    if (!fs.existsSync(dir)) return
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const child = `${rel}/${entry.name}`
      if (child === JOB_ROOT || child.startsWith(`${JOB_ROOT}/`)) continue
      if (entry.isDirectory()) visit(child)
      else if (entry.isFile() && /\.(?:md|json|pdf|csv|txt|html)$/u.test(entry.name)) {
        try { out[child] = sha(fs.readFileSync(contained(root, child))) }
        catch {
          // A disappearing or unreadable side file is not eligible r2
          // evidence. It must not block an unrelated, fully signed v1 call.
        }
      }
      // Symlinks and special files are not eligible sources.
    }
  }
  visit(episode)
  visit('data')
  return out
}

function reviewSourceShas(root, raw, paths, beforeReview) {
  const out = {}
  // Briefs give absolute paths. Normalize only this verified root prefix; do
  // not allow an arbitrary absolute path to become a consumable source.
  const normalized = raw.toString('utf8').replaceAll(`${root}/`, '')
  for (const [, rel] of normalized.matchAll(REVIEW_SOURCE_PATH)) {
    if (rel.startsWith(`${paths.dir}/`)) continue
    try {
      const bytes = readIf(root, rel)
      // The reviewer may describe an existing source, but cannot create or
      // rewrite it inside the refusal stage and then make it r2-eligible.
      if (bytes && beforeReview?.[rel] === sha(bytes)) out[rel] = sha(bytes)
    } catch { /* A mention is not a valid source if it escapes the root or is a symlink. */ }
  }
  return out
}

function revisionPinsMatch(ctx, first, review, pins) {
  if (!pins || pins.proposal_sha !== first.proposalSha || pins.review_sha !== sha(review)
    || pins.universe_sha !== sha(readIf(ctx.root, ctx.paths.universe))
    || !pins.review_source_shas || typeof pins.review_source_shas !== 'object'
    || Array.isArray(pins.review_source_shas)) return false
  // A review mention is an eligibility pin, not an active dependency. Its
  // refusal-time SHA matters only if r2 actually cites the source. The v1
  // proposal's own refs are independently checked by loadDecisionInputs.
  return true
}

// Returns { ok, status, message, ... } — never throws for a missing input.
export function loadDecisionInputs(ctx, { proposalRel = ctx.paths.proposal } = {}) {
  const { root, paths } = ctx
  const missing = [proposalRel, paths.universe].filter(rel => !readIf(root, rel))
  if (missing.length) {
    return { ok: false, status: 'DECISION_INPUT_REQUIRED',
      message: `缺 ${missing.join('、')}；提案／候選池須由 producer stage 成對產出，不代寫、不推定 CASH` }
  }
  const proposalRaw = readIf(root, proposalRel)
  let proposal
  try { proposal = JSON.parse(proposalRaw) }
  catch (error) { return { ok: false, status: 'DECISION_INPUT_INVALID', message: `提案不是合法 JSON：${error.message}` } }
  const keys = ['contract_version', 'strategy_id', 'episode', 'selection_date', 'evidence_as_of', 'calls', 'source_refs']
  if (!proposal || typeof proposal !== 'object' || Array.isArray(proposal)
    || !isDeepStrictEqual(Object.keys(proposal).sort(), [...keys].sort())
    || proposal.contract_version !== DECISION_PROPOSAL_CONTRACT
    || proposal.strategy_id !== RESEARCH_MAINLINE_STRATEGY_ID
    || proposal.episode !== paths.issuance.split('/')[0]
    || proposal.selection_date !== ctx.row.air_date
    || !Array.isArray(proposal.calls) || !Array.isArray(proposal.source_refs)) {
    return { ok: false, status: 'DECISION_INPUT_INVALID',
      message: `提案必須是 closed ${DECISION_PROPOSAL_CONTRACT}：${keys.join(',')}，episode／selection_date 與本集一致` }
  }
  const refs = []
  for (const [index, ref] of proposal.source_refs.entries()) {
    if (!ref || !isDeepStrictEqual(Object.keys(ref).sort(), ['path', 'role', 'sha256'])
      || !PROPOSAL_ROLES.has(ref.role)) {
      return { ok: false, status: 'DECISION_INPUT_INVALID',
        message: `提案 source_refs[${index}] 只能是 {role,path,sha256} 且 role ∈ ${[...PROPOSAL_ROLES].join('/')}；memo／互審／日曆由 lane 自己釘` }
    }
    let raw
    try { raw = readIf(root, ref.path) }
    catch (error) { return { ok: false, status: 'DECISION_INPUT_INVALID', message: error.message } }
    if (!raw || sha(raw) !== ref.sha256) {
      return { ok: false, status: 'DECISION_INPUT_INVALID',
        message: `提案 source_refs[${index}] ${ref.path} 缺檔或 bytes 與簽的 sha256 不一致` }
    }
    refs.push(ref)
  }
  const universeRefs = refs.filter(ref => ref.role === 'UNIVERSE')
  if (universeRefs.length !== 1 || universeRefs[0].path !== paths.universe) {
    return { ok: false, status: 'DECISION_INPUT_INVALID', message: `提案必須釘 1 筆 UNIVERSE=${paths.universe}` }
  }
  let universe
  try { universe = JSON.parse(readIf(root, paths.universe)) }
  catch (error) {
    return { ok: false, status: 'DECISION_INPUT_INVALID', message: `候選池不是合法 JSON：${error.message}` }
  }
  const loaded = { ok: true, proposal, proposalRaw, proposalSha: sha(proposalRaw), refs, universe }
  // Dry-validate calls + pool with the real validators before any mutual
  // review is bought; placeholder digests stand in for the not-yet-final memos.
  try {
    const trial = buildIssuance(ctx, loaded, { issuedAt: `${ctx.row.air_date}T16:30:00+08:00`, placeholders: true })
    validateResearchMainlineIssuance(trial, { policy: ctx.effective.policy, calendar: ctx.calendar })
    validateResearchMainlineCandidateUniverse(loaded.universe, { issuance: trial })
  } catch (error) {
    return { ok: false, status: 'DECISION_INPUT_INVALID', message: `提案未通過既有 issuance／候選池 validator：${error.message}` }
  }
  return loaded
}

function validateRevisionInputs(ctx, first, revised, reviewSourcePins) {
  if (revised.proposalSha === first.proposalSha) {
    return { ok: false, status: 'DECISION_INPUT_INVALID', message: 'r2 提案與 v1 完全相同，沒有回應拒簽理由' }
  }
  if (revised.proposal.evidence_as_of !== first.proposal.evidence_as_of) {
    return { ok: false, status: 'DECISION_INPUT_INVALID', message: 'r2 不得換 evidence_as_of；若資料窗口變了，停止並具名回報' }
  }
  const priorPaths = new Set(first.refs.map(ref => ref.path))
  const priorHashes = new Map(first.refs.map(ref => [ref.path, ref.sha256]))
  const added = revised.refs.filter(ref => !priorPaths.has(ref.path) && reviewSourcePins[ref.path] !== ref.sha256)
  if (added.length) return { ok: false, status: 'DECISION_INPUT_INVALID',
    message: `r2 新來源不是 v1 已引用來源，也不是互審開始前已存在、拒簽文點名的原版來源：${added.map(ref => ref.path).join('、')}` }
  const repinned = revised.refs.filter(ref => priorHashes.has(ref.path) && priorHashes.get(ref.path) !== ref.sha256)
  if (repinned.length) return { ok: false, status: 'DECISION_INPUT_INVALID',
    message: `r2 不得把 v1 已引用來源重釘到另一版 bytes：${repinned.map(ref => ref.path).join('、')}` }
  return { ok: true }
}

// Read-only r2 self-check used by the revision author before the one-shot
// producer stage ends. The actual writer runs this same validation again.
export function loadRevisionDecisionInputs(ctx) {
  const first = loadDecisionInputs(ctx)
  if (!first.ok) return first
  const state = readState(ctx.root, ctx.paths, null)
  const review = readIf(ctx.root, ctx.paths.mutual)
  if (!review || !state.revision) return { ok: false, status: 'DECISION_INPUT_REQUIRED',
    message: 'r2 須先有 v1 具名拒簽與 runner 保存的來源指紋' }
  if (!revisionPinsMatch(ctx, first, review, state.revision)) return { ok: false, status: 'SOURCE_DRIFT',
    message: 'v1 提案、互審或候選池的 bytes 漂移' }
  const second = loadDecisionInputs(ctx, { proposalRel: ctx.paths.proposal_r2 })
  if (!second.ok) return second
  const scoped = validateRevisionInputs(ctx, first, second, state.revision.review_source_shas)
  return scoped.ok ? second : scoped
}

// Mutual review: each party appended exactly one sign line in its own stage,
// and both lines carry the same proposal SHA.
export function verifyMutualSignatures(ctx, state, proposalSha, { revision = false } = {}) {
  const mutualRel = revision ? ctx.paths.mutual_r2 : ctx.paths.mutual
  const claudeKey = revision ? 'claude_mutual_r2' : 'claude_mutual'
  const codexKey = revision ? 'codex_mutual_r2' : 'codex_mutual'
  const raw = readIf(ctx.root, mutualRel)
  if (!raw) return { ok: false, status: 'DECISION_NOT_SIGNED', message: `缺 ${mutualRel}` }
  const codexStage = state.stages[codexKey]
  let by
  if (Number.isSafeInteger(codexStage?.prefix_bytes) && codexStage.prefix_bytes >= 0
    && codexStage.prefix_bytes <= raw.length) {
    const claudeBytes = raw.subarray(0, codexStage.prefix_bytes)
    const codexBytes = raw.subarray(codexStage.prefix_bytes)
    if (sha(claudeBytes) !== state.stages[claudeKey]?.output_sha
      || sha(claudeBytes) !== codexStage.prefix_sha) {
      return { ok: false, status: 'DECISION_NOT_SIGNED', message: 'Codex append 前的 Claude 互審 bytes 與 stage provenance 不符' }
    }
    const claudeSigns = parseDecisionSignatures(claudeBytes.toString('utf8'))
    const codexSigns = parseDecisionSignatures(codexBytes.toString('utf8'))
    // A later reviewer may quote the earlier sign line verbatim while
    // responding. A quote is not a second stage signature; only each party's
    // own appended segment can sign for that party.
    if (claudeSigns.codex.length) {
      return { ok: false, status: 'DECISION_NOT_SIGNED', message: 'Claude stage 不得代簽 Codex' }
    }
    if (claudeSigns.claude.length === 0 && codexSigns.claude.length) {
      return { ok: false, status: 'DECISION_NOT_SIGNED', message: 'Codex stage 不得替拒簽的 Claude 補簽' }
    }
    by = { claude: claudeSigns.claude, codex: codexSigns.codex }
  } else {
    // Pre-migration interrupted states have no segment boundary. Keep their
    // stricter historical behavior instead of guessing where a signature came from.
    by = parseDecisionSignatures(raw.toString('utf8'))
  }
  if (by.codex.length > 1 || by.claude.length > 1) {
    return { ok: false, status: 'DECISION_NOT_SIGNED',
      message: `互審需 Codex、Claude 各恰好一行 MAINLINE_DECISION_SHA256[party]（codex=${by.codex.length} claude=${by.claude.length}）` }
  }
  const off = ['codex', 'claude'].filter(party => by[party].length && by[party][0] !== proposalSha)
  if (off.length) {
    return { ok: false, status: 'DECISION_SHA_MISMATCH',
      message: `${off.join('、')} 簽的 SHA 不是當前提案 bytes ${proposalSha}（codex=${by.codex[0]} claude=${by.claude[0]}）` }
  }
  for (const stage of [claudeKey, codexKey]) {
    const record = state.stages[stage]
    const party = STAGES[stage].party
    if (record?.done !== true || record.own_sign_count !== by[party].length
      || (by[party].length === 1 && record.signed_sha !== proposalSha)
      || (by[party].length === 0 && record.signed_sha !== null)) {
      return { ok: false, status: 'DECISION_NOT_SIGNED', message: `${stage} 的簽名不是由該 stage 的 append 產生（provenance 不符）` }
    }
  }
  if (sha(raw) !== state.stages[codexKey].output_sha) {
    return { ok: false, status: 'DECISION_NOT_SIGNED', message: '互審檔在最後一個簽名 stage 之後被改過' }
  }
  if (by.codex.length === 0 || by.claude.length === 0) {
    return { ok: false, status: 'DECISION_REFUSED', refused_by: ['codex', 'claude'].filter(party => !by[party].length),
      message: `互審有具名拒簽（codex=${by.codex.length} claude=${by.claude.length}）；不得發行或冒充 CASH` }
  }
  return { ok: true, raw }
}

export function buildIssuance(ctx, inputs, { issuedAt, placeholders = false, mutualRel = ctx.paths.mutual }) {
  const { effective, window, calendar, paths, root, v2, v3 } = ctx
  const episode = paths.issuance.split('/')[0]
  const dummy = { CODEX_MEMO: '0', CLAUDE_MEMO: '1', MUTUAL_REVIEW: '2' }
  const pin = (role, rel) => ({ role, path: rel,
    sha256: placeholders && dummy[role] ? dummy[role].repeat(64) : sha(readIf(root, rel)) })
  const sourceRefs = [
    ...inputs.refs.map(ref => ({ role: ref.role, path: ref.path, sha256: ref.sha256 })),
    pin('CODEX_MEMO', paths.codex_memo),
    pin('CLAUDE_MEMO', paths.claude_memo),
    pin('MUTUAL_REVIEW', mutualRel),
    ...(v2 ? [pin('CALENDAR', paths.calendar)] : []),
  ]
  if (v2 && sourceRefs.at(-1).sha256 !== calendar.sha256) throw new Error('calendar bytes changed after gate')
  return {
    contract_version: v3 ? RESEARCH_MAINLINE_ISSUANCE_CONTRACT_V3
      : v2 ? RESEARCH_MAINLINE_ISSUANCE_CONTRACT_V2 : RESEARCH_MAINLINE_ISSUANCE_CONTRACT,
    strategy_id: RESEARCH_MAINLINE_STRATEGY_ID,
    episode,
    cohort_kind: 'WEEKLY',
    sequence: ctx.sequence,
    status: 'FROZEN',
    selection_date: ctx.row.air_date,
    issued_at: issuedAt,
    evidence_as_of: inputs.proposal.evidence_as_of,
    policy_ref: effective.ref,
    execution: v2
      ? { entry_date: window.entry_date, entry_timing: 'FIRST_TRADING_DAY_OPEN', exit_date: window.exit_date,
        skipped_closed_dates: window.skipped_closed_dates, friday_close_entry_allowed: false }
      : { entry_date: window.entry_date, entry_timing: 'MONDAY_OPEN', friday_close_entry_allowed: false },
    calls: inputs.proposal.calls,
    source_refs: sourceRefs,
  }
}

// ---------------------------------------------------------------- state

function readState(root, paths, windowKey) {
  const raw = readIf(root, paths.state)
  if (!raw) return { contract_version: JOB_STATE_CONTRACT, window_key: windowKey, stages: {}, runs: [] }
  const state = JSON.parse(raw)
  if (state.contract_version !== JOB_STATE_CONTRACT) throw new Error(`${paths.state} 不是 ${JOB_STATE_CONTRACT}`)
  return state
}

function writeState(root, paths, state) {
  state.updated_at = new Date().toISOString()
  atomicWrite(contained(root, paths.state), jsonBytes(state))
}

function protectedSnapshot(root, paths, pinnedSourcePaths = []) {
  const rels = [CANONICAL_RESEARCH_MAINLINE_INDEX, paths.issuance, paths.proposal,
    paths.proposal_r2, paths.universe, paths.calendar, paths.codex_memo,
    paths.claude_memo, paths.mutual, paths.mutual_r2, ...pinnedSourcePaths]
  const snapshot = Object.fromEntries(rels.map(rel => [rel, (raw => raw ? sha(raw) : null)(readIf(root, rel))]))
  const rawRegistry = readIf(root, 'episode-registry.json')
  if (!rawRegistry) snapshot['episode-registry.json'] = null
  else {
    const registry = JSON.parse(rawRegistry)
    const episode = paths.issuance.split('/')[0]
    const row = registry.episodes?.[episode]
    // RSS may publish an earlier episode while this Friday's model is working.
    // Protect the actual selection identity, not unrelated mutable registry rows
    // or this episode's publication status. The full registry is revalidated at
    // the job gate and canonical commit.
    snapshot['episode-registry.json'] = sha(jsonBytes({ active_episode: registry.active_episode,
      episode, row: row ? { air_date: row.air_date, slot_type: row.slot_type,
        previous_published_episode: row.previous_published_episode ?? null,
        exception: row.exception ?? null } : null }))
  }
  return snapshot
}

function stageBrief({ stage, ctx, paths, proposalSha, workspaceRoot, revisionPrior = null }) {
  const { root } = ctx
  const ep = paths.issuance.split('/')[0]
  const date = ctx.row.air_date
  const common = `工作根 ${root}。韭菜之聲研究主線 ${ep}（選股日 ${date}(Fri)，第 ${ctx.sequence} 週）。先讀 ${root}/data/strategy-evaluation/research-mainline-shadow-v1.md 與 ${root}/cowork-workflow.md。只准寫本 stage 指定的輸出；禁止寫 issuance、index、settlement、registry、policy、圖卡、稿件；非 proposal stage 也禁止改提案與候選池。禁止 git commit/push。資料截點是 ${date} 23:00（台北）：在這之前已公開、已驗的來源都可以用，包含 ${date} 當天收盤價、盤後法人買賣超與盤後看板（本人 2026-10-06 裁定）；23:00 之後才公開的資料與下週行情一律不得引用。23:00 是可引用資料的最晚上限，不是提案的凍結時刻：雙簽只認提案 source_refs 釘住的版本；提案產生後才公開或改版的資料，只能用來質疑、拒簽或揭露缺口，不能當成已簽提案的肯定依據，r2 也不得把它補成來源；若結論要靠這些新資料才成立，寫明缺口並停止，不湊簽、不改成 CASH。缺證據就明講缺口，零檔（CASH）是合法結論，但不得為了發行而湊檔或捏造來源。\n`
  if (stage === 'codex_memo' || stage === 'claude_memo') {
    const other = stage === 'codex_memo' ? paths.claude_memo : paths.codex_memo
    return `${common}你是${stage === 'codex_memo' ? ' Codex' : ' Claude'} 獨立研究者。依規格的每週決策 gate 完成本週埋伏股研究 memo（候選池、供應鏈位置、預期差、同期基本面、窗口內催化、同業與現金比較、失效條件），結論是最多兩檔或 CASH。不得讀 ${root}/${other}（獨立性）。原文寫到 ${root}/${stage === 'codex_memo' ? paths.codex_memo : paths.claude_memo}。`
  }
  if (stage === 'claude_proposal') {
    return `${common}你是 Claude 的決策整理者，不是第三份獨立 memo。先讀 ${root}/${paths.codex_memo} 與 ${root}/${paths.claude_memo} 的原文，再讀已驗研究原料。只能寫兩檔：${root}/${paths.universe} 與 ${root}/${paths.proposal}；先寫 candidate universe，再以它的 exact SHA 建 proposal.source_refs 中唯一 UNIVERSE 引用。候選池至少兩檔、至少一檔 deep dive；入選 STOCK 必須存在於 deep_dive_stock_ids，且至少一份 memo 有可追溯的深挖。兩份 memo 意見不同時保留異議，不用交集規則刪掉單方找到的機會；下一輪 mutual review 由兩方逐條裁決。不能將缺證據或分歧擅自改成 CASH。proposal 必須符合 research-mainline-decision-proposal-v0 的 closed keys：contract_version、strategy_id、episode、selection_date、evidence_as_of、calls、source_refs；source_refs 每筆只有 role、path、sha256，STOCK 必須含 MAINLINE／UNIVERSE／CATALYST／PEER／MARKET，CASH 必須含 MAINLINE／UNIVERSE。所有 source_refs 要指向真實存在的 podcast 相對路徑和當前 bytes。照 policy 與既有 validator 的完整 schema 建檔；寫完在 ${root} 跑 node tools/run-research-mainline-job.mjs --check-inputs --episode ${ep}，依錯誤修到 DECISION_INPUT_READY 才結束。這個命令唯讀，不會叫另一個模型或發行。不要改其他檔。`
  }
  if (stage === 'claude_proposal_r2') {
    return `${common}你是 Claude 的唯一一次修訂整理者。先讀 v1 兩份 memo：${root}/${paths.codex_memo}、${root}/${paths.claude_memo}；再讀 ${root}/${paths.proposal}（SHA ${revisionPrior.proposal_sha}）、${root}/${paths.mutual}（SHA ${revisionPrior.review_sha}）及未變的 ${root}/${paths.universe}。只准新增 ${root}/${paths.proposal_r2}，不得改 v1 提案、互審或候選池。逐條回應拒簽理由；不同意時保留反證，不為了簽核改成 CASH。新版與 v1 同 closed contract、同 evidence_as_of；UNIVERSE 必須引用原候選池 exact SHA，STOCK 只能選原池 deep_dive_stock_ids。新增 source_ref.path 只能是 v1 提案已引用，或 v1 互審開始前已存在且未改版、在拒簽文明列的來源；拒簽 stage 自寫的檔也不合格，不得現場造檔硬湊。寫完跑 node tools/run-research-mainline-job.mjs --check-inputs --revision --episode ${ep}，修到 DECISION_INPUT_READY；若原候選池不足，明寫缺口並停止，不捏造股票。（workspace ${workspaceRoot}）`
  }
  const revision = stage.endsWith('_r2')
  const proposalRel = revision ? paths.proposal_r2 : paths.proposal
  const mutualRel = revision ? paths.mutual_r2 : paths.mutual
  const signLine = `MAINLINE_DECISION_SHA256[${STAGES[stage].party}]: ${proposalSha}`
  const role = STAGES[stage].party === 'claude'
    ? `你是 Claude。讀兩份 memo 原文與提案 ${root}/${proposalRel}（bytes sha256=${proposalSha}），逐條引用 Codex 原文 concede 或 refute（附 file:line 與證據）。${revision ? `v1 提案 ${root}/${paths.proposal} 與拒簽紀錄 ${root}/${paths.mutual} 也要逐條回答。只可在 runner 已釘的 header 後 append ${root}/${mutualRel}` : `建立 ${root}/${mutualRel}`}。`
    : `你是 Codex。讀兩份 memo、提案 ${root}/${proposalRel}（bytes sha256=${proposalSha}）與 Claude 已寫的 ${root}/${mutualRel}，逐條引用 Claude 原文 concede 或 refute。${revision ? `同時讀 v1 提案 ${root}/${paths.proposal} 與拒簽紀錄 ${root}/${paths.mutual}，逐條回應上一輪反對` : ''}。只能在 ${root}/${mutualRel} 檔尾 append 你的段落，不得改動既有 bytes。`
  return `${common}${role}\n引用任何舊 MAINLINE_DECISION_SHA256 行時，務必加 > 引用前綴或放入 fenced code block；引用不算你的簽名。只有你同意提案的 calls 與 source_refs 全部內容時，才在你段落最後獨立一行寫：\n${signLine}\n不同意就不寫這行，改寫具體反對理由；不得替對方簽名，不得改提案。（workspace ${workspaceRoot}）`
}

// ---------------------------------------------------------------- runner

export async function runResearchMainlineJob({
  podcastDir, episode, now = () => new Date(), modelRunner, workspaceRoot, write = true,
  checker = checkResearchMainlineStrategyState, owner = `${process.pid}`,
}) {
  if (!episode) throw new Error('writer mode requires explicit --episode ep<N>')
  if (typeof modelRunner !== 'function') throw new Error('modelRunner required')
  const clock = typeof now === 'function' ? now : () => new Date(now)
  const gate = inspectResearchMainlineJob({ podcastDir, episode, now: clock() })
  const ctx = gate.context
  if (!['READY'].includes(gate.status) || !write) return strip(gate)
  if (ctx.registry.active_episode !== episode) {
    return { ...strip(gate), status: 'REGISTRY_BLOCKED',
      next_action: `指定 ${episode} 與 registry active=${ctx.registry.active_episode ?? 'none'} 不同；不寫非當集決策` }
  }
  ctx.sequence = gate.sequence
  const { root, paths } = ctx

  fs.mkdirSync(contained(root, paths.dir), { recursive: true })
  const lockPath = contained(root, paths.lock)
  try { fs.mkdirSync(lockPath) }
  catch (error) {
    if (error.code !== 'EEXIST') throw error
    const holder = readIf(root, `${paths.lock}/owner.json`)?.toString('utf8') ?? 'unknown'
    return { ...strip(gate), status: 'LOCKED', next_action: `另一個 mainline job 持有 ${paths.lock}（owner ${holder}）；不搶鎖、不逾時偷鎖` }
  }
  fs.writeFileSync(path.join(lockPath, 'owner.json'), JSON.stringify({ owner, pid: process.pid, at: clock().toISOString() }))
  try {
    return await runLocked({ gate, ctx, clock, modelRunner, workspaceRoot, checker })
  } finally {
    fs.rmSync(lockPath, { recursive: true, force: true })
  }
}

function strip(result) {
  const { context, ...rest } = result
  return rest
}

async function runLocked({ gate, ctx, clock, modelRunner, workspaceRoot, checker }) {
  const { root, paths } = ctx
  const result = { ...strip(gate), model_calls: 0, stages: {} }
  const journal = readIf(root, paths.journal)
  if (journal) {
    const phase = JSON.parse(journal).phase
    if (phase !== 'ROLLED_BACK') {
      return { ...result, status: 'RECOVERY_REQUIRED', next_action: `${paths.journal} phase=${phase}；前次寫入未乾淨結束，先人工核對 journal 與檔案，不自動重寫` }
    }
    // keep the rollback evidence, free the canonical journal name for this try
    fs.renameSync(contained(root, paths.journal), contained(root, `${paths.dir}/commit-journal-rolled-back-${sha(journal).slice(0, 12)}.json`))
  }
  const state = readState(root, paths, gate.window_key)
  if (state.window_key !== gate.window_key) {
    return { ...result, status: 'SOURCE_DRIFT', next_action: `${paths.state} 綁的是另一組來源（policy／日曆／序號）；不沿用也不重買，交人工裁決` }
  }
  state.runs.push({ at: clock().toISOString(), gate: gate.status })
  writeState(root, paths, state)

  const spawnAllowed = () => {
    const local = taipei(clock())
    return local.date === ctx.row.air_date && local.minute >= MODEL_SPAWN_START_MINUTE && local.minute < MODEL_SPAWN_END_MINUTE
  }
  const outputRels = stage => STAGES[stage].output === 'proposal_pair'
    ? [paths.universe, paths.proposal]
    : STAGES[stage].output === 'proposal_revision' ? [paths.proposal_r2]
      : [STAGES[stage].output === 'mutual'
        ? stage.endsWith('_r2') ? paths.mutual_r2 : paths.mutual : paths[stage]]
  const outputDigest = rels => sha(jsonBytes(rels.map(rel => [rel, sha(readIf(root, rel))])))

  async function runStage(stage, { proposalSha = null, revisionPrior = null } = {}) {
    const record = state.stages[stage] ??= { attempts: [] }
    const rels = outputRels(stage)
    const rel = rels[0]
    const pair = STAGES[stage].output === 'proposal_pair'
    const proposalRevision = STAGES[stage].output === 'proposal_revision'
    if (record.done && record.output_sha) {
      if (pair && (rels.some(item => !readIf(root, item)) || record.output_sha !== outputDigest(rels))) {
        return { status: 'SOURCE_DRIFT', next_action: '提案或候選池在 producer stage 完成後變動；不沿用舊簽名' }
      }
      if (proposalRevision && (!readIf(root, rel) || record.output_sha !== sha(readIf(root, rel)))) {
        return { status: 'SOURCE_DRIFT', next_action: 'r2 提案在 producer stage 完成後變動；不沿用舊簽名' }
      }
      return { reused: true }
    }
    const open = record.attempts.find(attempt => !attempt.finished_at)
    if (open) {
      // A crashed runner may leave its detached model alive and still writing.
      if (processAlive(open.pgid)) return { status: 'MODEL_STILL_RUNNING', stage, pgid: open.pgid }
      open.finished_at = clock().toISOString()
      open.code = 'INTERRUPTED'
      writeState(root, paths, state)
    }
    const prior = readIf(root, rel)
    if (pair) {
      const present = rels.filter(item => readIf(root, item)?.length)
      if (present.length && present.length !== rels.length) {
        return { status: 'DECISION_INPUT_REQUIRED', next_action: `候選池／提案只交了一半（${present.join('、')}）；不覆寫、不猜另一半` }
      }
      if (present.length === rels.length) {
        if (record.attempts.length) return { status: 'MODEL_OUTPUT_UNVERIFIED', stage,
          next_action: 'proposal stage 曾中斷；兩個輸出即使存在也須人工核對，不自動採用' }
        Object.assign(record, { done: true, output_sha: outputDigest(rels), adopted: true })
        writeState(root, paths, state)
        return { reused: true }
      }
    }
    if (proposalRevision && prior) return { status: 'MODEL_OUTPUT_UNVERIFIED', stage,
      next_action: `${rel} 已存在但沒有完成的本 lane producer 紀錄；不接收來路不明的 r2 提案` }
    if (STAGES[stage].output === 'memo' && prior && prior.length) {
      // A memo that pre-dates this job (hand-written, or an earlier run) is
      // reused, never overwritten or re-bought. A memo left by an interrupted
      // attempt may be half-written: stop for a human instead of adopting it.
      if (record.attempts.length) return { status: 'MODEL_OUTPUT_UNVERIFIED', stage, next_action: `${rel} 來自中斷的 attempt，可能不完整；人工確認後再處理` }
      Object.assign(record, { done: true, output_sha: sha(prior), adopted: true })
      writeState(root, paths, state)
      return { reused: true }
    }
    if (STAGES[stage].output === 'mutual' && prior) {
      const signs = parseDecisionSignatures(prior.toString('utf8'))
      if (signs[STAGES[stage].party].length) {
        return { status: 'DECISION_NOT_SIGNED', next_action: `${rel} 已有 ${STAGES[stage].party} 簽名行但不是本 lane stage 產生；不花錢重簽，交人工處理` }
      }
    }
    if (record.attempts.length >= stageAttemptLimit(stage)) return { status: 'MODEL_ATTEMPTS_EXHAUSTED' }
    if (!spawnAllowed()) return { status: 'SPAWN_WINDOW_CLOSED' }
    const attemptNo = record.attempts.length + 1
    const briefDir = path.join(workspaceRoot, '.tmp/podcast-mainline-job', ctx.paths.issuance.split('/')[0])
    fs.mkdirSync(briefDir, { recursive: true })
    const briefPath = path.join(briefDir, `${stage}-${attemptNo}.md`)
    fs.writeFileSync(briefPath, stageBrief({ stage, ctx, paths, proposalSha, workspaceRoot, revisionPrior }))
    // Protect sources actively cited by v1 and, once created, r2. A source
    // merely mentioned in the refusal is only eligible for r2 at its pinned
    // bytes; unrelated editorial work may change it if r2 never cites it.
    // Use one fixed path list for both snapshots within this model stage.
    const sourcePaths = [...new Set([
      ...(readIf(root, paths.proposal)
        ? JSON.parse(readIf(root, paths.proposal)).source_refs.map(ref => ref.path) : []),
      ...(readIf(root, paths.proposal_r2)
        ? JSON.parse(readIf(root, paths.proposal_r2)).source_refs.map(ref => ref.path) : []),
    ])]
    const before = protectedSnapshot(root, paths, sourcePaths)
    const prefix = STAGES[stage].output === 'mutual' ? (prior ?? Buffer.alloc(0)) : null
    const attempt = { started_at: clock().toISOString(), brief: briefPath }
    record.attempts.push(attempt)
    writeState(root, paths, state) // durable before spending money
    result.model_calls += 1
    let run
    try {
      run = await modelRunner({ stage, party: STAGES[stage].party, briefPath, cwd: workspaceRoot,
        logPath: path.join(briefDir, `${stage}-${attemptNo}.log`),
        onSpawn: ({ pgid }) => { attempt.pgid = pgid; writeState(root, paths, state) } })
    } catch (error) {
      run = { code: 'RUNNER_ERROR', error: error.message }
    }
    attempt.finished_at = clock().toISOString()
    attempt.code = run?.code ?? 1
    if (run?.error) attempt.error = String(run.error)
    writeState(root, paths, state)
    const after = protectedSnapshot(root, paths, sourcePaths)
    // The two independent memo processes run concurrently in one folder.
    // Each snapshot may legitimately see the other memo arrive; both exact
    // output hashes are checked again before proposal synthesis.
    const allowed = STAGES[stage].output === 'memo'
      ? [paths.codex_memo, paths.claude_memo] : rels
    const changed = Object.keys(before).filter(key => before[key] !== after[key] && !allowed.includes(key))
    if (changed.length) return { status: 'PROTECTED_SOURCE_CHANGED', changed }
    const out = readIf(root, rel)
    if (attempt.code !== 0 || rels.some(item => !readIf(root, item)?.length)) return { status: 'MODEL_STAGE_FAILED', stage, code: attempt.code }
    if (prefix) {
      if (!out.subarray(0, prefix.length).equals(prefix)) return { status: 'DECISION_NOT_SIGNED', message: `${stage} 改寫了互審既有 bytes（只准 append）` }
      const own = parseDecisionSignatures(out.subarray(prefix.length).toString('utf8'))[STAGES[stage].party]
      const earlier = parseDecisionSignatures(prefix.toString('utf8'))[STAGES[stage].party]
      record.own_sign_count = own.length
      record.signed_sha = own.length === 1 && earlier.length === 0 ? own[0] : null
      record.prefix_bytes = prefix.length
      record.prefix_sha = sha(prefix)
    }
    Object.assign(record, { done: true, output_sha: pair ? outputDigest(rels) : sha(out) })
    writeState(root, paths, state)
    return { ok: true }
  }

  const stop = (status, extra = {}) => {
    state.last_status = status
    state.last_next_action = extra.next_action ?? extra.message ?? null
    state.last_stage = extra.stage ?? null
    writeState(root, paths, state)
    result.stages = summarize(state)
    const { message, ...rest } = extra
    return { ...result, status, ...rest, ...(message ? { next_action: message } : {}) }
  }

  // A pre-existing proposal is validated before spending on memos. Otherwise
  // the two independent memos come first and the proposal is synthesized from
  // their disagreements, rather than pre-selecting their answer.
  const preexisting = [paths.proposal, paths.universe].filter(rel => readIf(root, rel))
  if (preexisting.length) {
    const existing = loadDecisionInputs(ctx)
    if (!existing.ok) return stop(existing.status, { next_action: existing.message })
  }

  // 1. two independent memos, spawned together so neither can read the other.
  const memoRuns = await Promise.all(['codex_memo', 'claude_memo'].map(stage =>
    runStage(stage).then(run => ({ stage, ...run }))))
  const memoFail = memoRuns.find(run => run.status)
  if (memoFail) return stop(memoFail.status, memoFail)

  // 2. One synthesis stage produces both proposal and candidate universe.
  // Existing exact files are adopted, never silently overwritten.
  const memoShas = {
    codex_memo: sha(readIf(root, paths.codex_memo)), claude_memo: sha(readIf(root, paths.claude_memo)),
  }
  for (const stage of ['codex_memo', 'claude_memo']) {
    if (state.stages[stage].output_sha !== memoShas[stage]) return stop('SOURCE_DRIFT', { next_action: `${paths[stage]} 在 memo stage 完成後被改過` })
  }
  const produced = await runStage('claude_proposal')
  if (produced.status) return stop(produced.status, { stage: 'claude_proposal', ...produced })
  let inputs = loadDecisionInputs(ctx)
  if (!inputs.ok) return stop(inputs.status, { next_action: inputs.message })
  if (state.proposal_sha && state.proposal_sha !== inputs.proposalSha) {
    return stop('SOURCE_DRIFT', { next_action: '提案在互審開始後被改；舊簽名作廢，交人工處理，不重買' })
  }
  state.proposal_sha = inputs.proposalSha

  // 3. mutual review, sequential: Claude first, Codex answers Claude's text.
  // Snapshot source bytes before either reviewer can refuse. This inventory
  // establishes eligibility only; it does not freeze unused editorial files
  // all evening. Build it once so retry cannot bless a newly created source.
  if (!state.pre_review_source_shas) {
    try { state.pre_review_source_shas = preReviewSourceInventory(root, paths) }
    catch (error) { return stop('SOURCE_INVENTORY_FAILED', { next_action: `v1 互審前來源盤點失敗：${error.message}` }) }
    writeState(root, paths, state)
  }
  for (const stage of ['claude_mutual', 'codex_mutual']) {
    const run = await runStage(stage, { proposalSha: inputs.proposalSha })
    if (run.status) return stop(run.status, { stage, ...run })
  }
  const signed = verifyMutualSignatures(ctx, state, inputs.proposalSha)
  let mutualRel = paths.mutual
  if (!signed.ok && signed.status !== 'DECISION_REFUSED') {
    return stop(signed.status, { next_action: signed.message })
  }
  if (!signed.ok) {
    // A real refusal is a completed model stage with zero *own* signatures,
    // not an invalid SHA, duplicate, forged signature or rewritten prefix.
    // Preserve v1 verbatim and permit one bounded revision of the proposal.
    const first = inputs
    const firstReview = readIf(root, paths.mutual)
    if (state.revision && !revisionPinsMatch(ctx, first, firstReview, state.revision)) {
      return stop('SOURCE_DRIFT', { next_action: '拒簽後 v1 提案、互審或候選池變動；r2 不可沿用' })
    }
    if (!state.revision) {
      state.revision = { proposal_sha: first.proposalSha, review_sha: sha(firstReview),
        universe_sha: sha(readIf(root, paths.universe)),
        review_source_shas: reviewSourceShas(root, firstReview, paths, state.pre_review_source_shas) }
      writeState(root, paths, state)
    }
    const revision = state.revision
    if (MAX_DECISION_REVISIONS !== 1) throw new Error('unexpected revision policy')
    if (!spawnAllowed() && !state.stages.claude_proposal_r2?.done) {
      return stop('DECISION_DISPUTED', { stage: 'decision_v1', next_action: `v1 已具名拒簽，但 23:00 後不能新叫模型；保留 ${paths.proposal}、${paths.mutual}，不發行或改成 CASH` })
    }
    const revised = await runStage('claude_proposal_r2', { revisionPrior: revision })
    if (revised.status) return stop(revised.status, { stage: 'claude_proposal_r2', ...revised })
    const second = loadRevisionDecisionInputs(ctx)
    if (!second.ok) return stop(second.status, { next_action: second.message })
    if (state.proposal_sha_r2 && state.proposal_sha_r2 !== second.proposalSha) {
      return stop('SOURCE_DRIFT', { next_action: 'r2 提案在互審開始後變動；舊簽名作廢' })
    }
    state.proposal_sha_r2 = second.proposalSha
    writeState(root, paths, state)
    const header = Buffer.from(`REVISES_DECISION_SHA256: ${revision.proposal_sha}\nPRIOR_REVIEW_SHA256: ${revision.review_sha}\n`)
    const existingReview = readIf(root, paths.mutual_r2)
    if (!existingReview) fs.writeFileSync(contained(root, paths.mutual_r2), header, { flag: 'wx' })
    else if (!existingReview.subarray(0, header.length).equals(header)) {
      return stop('SOURCE_DRIFT', { next_action: 'r2 互審沒有正確釘住 v1 提案與拒簽紀錄；不覆寫' })
    }
    for (const stage of ['claude_mutual_r2', 'codex_mutual_r2']) {
      const run = await runStage(stage, { proposalSha: second.proposalSha, revisionPrior: revision })
      if (run.status === 'SPAWN_WINDOW_CLOSED') {
        return stop('DECISION_DISPUTED', { stage, next_action: `r2 互審未能在 23:00 前完成；保留 ${paths.proposal_r2}、${paths.mutual_r2}，不發行或冒充 CASH` })
      }
      if (run.status) return stop(run.status, { stage, ...run })
    }
    const signedAgain = verifyMutualSignatures(ctx, state, second.proposalSha, { revision: true })
    if (!signedAgain.ok) return stop(signedAgain.status === 'DECISION_REFUSED' ? 'DECISION_DISPUTED' : signedAgain.status,
      { stage: 'decision_r2', next_action: `${signedAgain.message}；v1=${paths.mutual}，r2=${paths.mutual_r2}；不發行或冒充 CASH` })
    inputs = second
    mutualRel = paths.mutual_r2
  }

  // 4. assemble + validate in memory with the existing validators.
  const local = taipei(clock())
  if (local.date !== ctx.row.air_date) return stop('DEADLINE_PASSED', { next_action: '組裝時已過選股日台北截止；不發 STOCK／CASH' })
  let issuance, issuanceRaw, updatedIndexRaw
  try {
    issuance = buildIssuance(ctx, inputs, { issuedAt: local.iso, mutualRel })
    validateResearchMainlineIssuance(issuance, { policy: ctx.effective.policy, calendar: ctx.calendar })
    validateResearchMainlineCandidateUniverse(inputs.universe, { issuance })
    issuanceRaw = jsonBytes(issuance)
    const updated = structuredClone(ctx.index)
    updated.entries.push({ episode: issuance.episode, cohort_kind: 'WEEKLY', sequence: issuance.sequence,
      selection_date: issuance.selection_date, issuance_ref: { path: paths.issuance, sha256: sha(issuanceRaw) },
      settlement_ref: null })
    validateResearchMainlineIndex(updated)
    updatedIndexRaw = jsonBytes(updated)
  } catch (error) {
    return stop('ISSUANCE_INVALID', { next_action: `既有 validator 拒絕：${error.message}` })
  }

  // 5. commit under the shared settlement lock; journal survives a crash.
  const commit = commitIssuance({ ctx, issuanceRaw, updatedIndexRaw, checker, clock })
  return stop(commit.status, commit)
}

function processAlive(pgid) {
  if (!Number.isInteger(pgid) || pgid <= 0) return false
  try { process.kill(-pgid, 0); return true }
  catch (error) { return error.code !== 'ESRCH' }
}

function summarize(state) {
  return Object.fromEntries(Object.entries(state.stages).map(([stage, record]) => [stage, {
    done: Boolean(record.done), attempts: record.attempts.length, adopted: Boolean(record.adopted),
  }]))
}

export function commitIssuance({ ctx, issuanceRaw, updatedIndexRaw, checker, clock }) {
  const { root, paths } = ctx
  const lock = contained(root, SETTLEMENT_LOCK)
  try { fs.mkdirSync(lock) }
  catch (error) {
    if (error.code === 'EEXIST') return { status: 'LOCKED', next_action: `${SETTLEMENT_LOCK} 被其他結算／漏發登記持有；不搶鎖` }
    throw error
  }
  const indexPath = contained(root, CANONICAL_RESEARCH_MAINLINE_INDEX)
  const issuancePath = contained(root, paths.issuance)
  const journalPath = contained(root, paths.journal)
  const journal = {
    phase: 'PREPARED', at: clock().toISOString(), issuance_path: paths.issuance,
    index_before_sha256: sha(ctx.indexRaw), issuance_sha256: sha(issuanceRaw), index_after_sha256: sha(updatedIndexRaw),
  }
  let wroteIssuance = false
  let wroteIndex = false
  try {
    if (!fs.readFileSync(indexPath).equals(ctx.indexRaw) || fs.existsSync(issuancePath)) {
      return { status: 'SOURCE_DRIFT', next_action: 'index 或 issuance 在準備期間被改；不寫' }
    }
    if (clock().getTime() > Date.parse(`${ctx.row.air_date}T23:59:59.999+08:00`)) {
      return { status: 'DEADLINE_PASSED', next_action: '組裝後提交前已過台北週五截止；不補發 STOCK／CASH' }
    }
    fs.writeFileSync(journalPath, jsonBytes(journal), { flag: 'wx' })
    fs.writeFileSync(issuancePath, issuanceRaw, { flag: 'wx' })
    wroteIssuance = true
    if (!fs.readFileSync(indexPath).equals(ctx.indexRaw)) throw new Error('stale index after issuance write')
    atomicWrite(indexPath, updatedIndexRaw)
    wroteIndex = true
    journal.phase = 'WRITTEN'
    atomicWrite(journalPath, jsonBytes(journal))
    checker(root, paths.issuance.split('/')[0])
    const readIssuance = fs.readFileSync(issuancePath)
    const readIndex = fs.readFileSync(indexPath)
    if (!readIssuance.equals(issuanceRaw) || !readIndex.equals(updatedIndexRaw)) throw new Error('read-back bytes differ')
    journal.phase = 'COMMITTED'
    atomicWrite(journalPath, jsonBytes(journal))
    return { status: 'ISSUED', issuance_ref: { path: paths.issuance, sha256: sha(issuanceRaw) },
      index_sha256: sha(updatedIndexRaw), next_action: '已凍結；等開獎集 settle-research-mainline 結算' }
  } catch (error) {
    // Undo only bytes we wrote ourselves; anything else stays for a human.
    const notes = []
    if (wroteIndex && fs.readFileSync(indexPath).equals(updatedIndexRaw)) { atomicWrite(indexPath, ctx.indexRaw); notes.push('index restored') }
    if (wroteIssuance && fs.existsSync(issuancePath) && fs.readFileSync(issuancePath).equals(issuanceRaw)) { fs.unlinkSync(issuancePath); notes.push('issuance removed') }
    const clean = fs.readFileSync(indexPath).equals(ctx.indexRaw) && !fs.existsSync(issuancePath)
    if (fs.existsSync(journalPath)) {
      Object.assign(journal, { phase: clean ? 'ROLLED_BACK' : 'RECOVERY_REQUIRED', error: error.message, notes })
      atomicWrite(journalPath, jsonBytes(journal))
    }
    return { status: clean ? 'CHECKER_REJECTED_ROLLED_BACK' : 'RECOVERY_REQUIRED', next_action: `寫入後驗證失敗：${error.message}（${notes.join('、') || 'nothing undone'}）` }
  } finally {
    fs.rmdirSync(lock)
  }
}
