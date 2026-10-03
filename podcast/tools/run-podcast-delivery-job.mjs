#!/usr/bin/env node
// Code's recording delivery consumer. It never rewrites Cowork's manuscript.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { loadEpisodeContract } from './lib/episode-contract.mjs'
import { inspectCoworkHandoff } from './run-cowork-handoff.mjs'
import { acquireGuard, releaseGuard } from './cowork-session-guard.mjs'
import { runChild, processGroupAlive } from './run-podcast-card-job.mjs'
import { openNotionClient } from './lib/notion-stdio-client.mjs'
import { recordingProjection, syncRecordingNotion } from './lib/notion-recording-delivery.mjs'
import { reportAutomaticReconcile } from './lib/cowork-handoff-receipt.mjs'
import { podcastAuthorRole, AUTHOR_TRANSACTION_RELATIVE } from './lib/podcast-author-policy.mjs'
import { withProductionLock } from './lib/production-lock.mjs'
import { runAndNotify, episodeHintFromRegistry, notifyLaneResult } from './lib/production-notify.mjs'
import { inspectWednesdayFixedUnits } from './lib/wednesday-sector-board.mjs'
import { lineDiff, renderHunks, factTokens, headings } from './lib/revision-diff.mjs'
import { parseModelUsage, readModelLogSlice } from './lib/model-usage.mjs'
import { hasBoundSourceFreeze, readActiveBoundMethodSnapshots } from './lib/bound-method-snapshots.mjs'
import { voiceDefenseCandidates } from './lib/voice-defense-candidates.mjs'

const ROOT = path.resolve(import.meta.dirname, '..')
const CLAUDE_MODEL_ENV = { CLAUDE_MODEL: 'claude-opus-5-5', CLAUDE_CODE_EFFORT_LEVEL: 'medium' }
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex')
const digest = value => sha(JSON.stringify(value))
const json = file => JSON.parse(fs.readFileSync(file, 'utf8'))
const SUPPORT = ['research-claude.md', 'research-codex.md', 'editorial-debate.md', 'editorial-thesis.md', 'audience-brief.json', 'rundown.md', 'script-focus-contract.json']
const COPIES = { 'research.md': 'research-pack.md', 'draft.md': 'broadcast-script.md', 'title-and-description.md': 'title-and-description.md' }
const REVIEW_BUDGET_ACTION = '本集兩輪付費互審額度已用完，交 Code 檢查；Cowork 不需反覆重交或等待自動第三輪，不自行重置額度。'
// A reviewer process/output failure is not an editorial rejection of the
// manuscript. Retry the same frozen input within the existing two-round cap;
// only an actual signed REJECT may send the author back to revise.
const REVIEW_EXECUTION_FAILURES = new Set([
  'DELIVERY_CLAUDE_REVIEW_FAILED', 'DELIVERY_CLAUDE_MEMO_MISSING',
  'DELIVERY_CODEX_REVIEW_FAILED', 'DELIVERY_CODEX_REVIEW_INVALID',
  'DELIVERY_FINAL_REVIEW_FAILED', 'DELIVERY_FINAL_REVIEW_INVALID',
])
// 每個模型呼叫都有明確上限；不能讓一個失聯的 CLI 把整個錄音日卡數小時。
// 可由排程環境覆寫，但必須是正整數毫秒，否則回到安全預設值。
const MODEL_TIMEOUT_MS = Number.isInteger(Number(process.env.PODCAST_MODEL_TIMEOUT_MS)) && Number(process.env.PODCAST_MODEL_TIMEOUT_MS) > 0
  ? Number(process.env.PODCAST_MODEL_TIMEOUT_MS)
  : 8 * 60_000
// 未授權實驗，預設關閉（2026-09-30 P0 封存）：Claude 初讀 ACCEPT 就把當輪快照稿送 Notion 錄音頁並通知，
// Codex 跨模型反證、最後互讀與同版完整 check-recording-ready 都排在後面。本人尚未裁示單審／雙審可錄門檻；
// 而且這條分支只跑週三固定單元檢查，跳過完整錄前 machine gate（持倉、日期、來源等），
// 不論門檻怎麼定都不能照現況上線。只有直接 import runDeliveryJob 並傳
// unauthorizedSingleReviewRecordableExperiment: true（嚴格布林）才會走；CLI、launchd、production tick
// 都不傳，也不讀環境變數。
const UNAUTHORIZED_RECORDABLE_EXPERIMENT_MIN_EPISODE = 60
const RECORDING_STOP_MARKERS = ['cowork/recording-completed.json', 'recording-binding.json']
function forkSignal(pageReceipt, projection, stage, now = new Date()) {
  return { stage, page_url: pageReceipt.page_url ?? null, page_projection: String(pageReceipt.projection_sha256 ?? '').slice(0, 12),
    current_projection: projection.sha256.slice(0, 12), page_readback_at: pageReceipt.readback_at ?? null, detected_at: now.toISOString() }
}
const forkNextAction = fork => `Notion 錄音頁（${fork.page_url ?? '網址缺'}）是較早交付的版本 ${fork.page_projection}，當版是 ${fork.current_projection}：交付時序落後，責任在 Code。Code 處理新版交付並回報差異；頁面保留，不自動覆寫。`
export function reviewModelUsage(text, label) {
  return parseModelUsage(text, label === 'codex-review' ? 'codex'
    : ['claude-review', 'claude-final-review'].includes(label) ? 'claude' : '')
}
function safeFile(root, relative) {
  if (typeof relative !== 'string' || path.isAbsolute(relative) || relative.split(/[\\/]/u).includes('..')) throw Error('DELIVERY_UNSAFE_PATH')
  let target = root
  for (const part of relative.split(path.sep)) {
    target = path.join(target, part)
    if (fs.existsSync(target) && fs.lstatSync(target).isSymbolicLink()) throw Error('DELIVERY_SYMLINK')
  }
  return target
}
function fingerprint(root, relative) {
  const file = safeFile(root, relative)
  if (!fs.existsSync(file)) return null
  if (!fs.lstatSync(file).isFile()) throw Error('DELIVERY_EXPECTED_FILE')
  return sha(fs.readFileSync(file))
}
function atomic(file, value) {
  const temp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(temp, typeof value === 'string' ? value : JSON.stringify(value, null, 2) + '\n', { mode: 0o600 })
  fs.renameSync(temp, file)
}
function boundMethods(root, ep) {
  if (Number(ep.slice(2)) < 58 || !hasBoundSourceFreeze({ podcastDir: root, episode: ep })) return null
  const manifest = readActiveBoundMethodSnapshots({ podcastDir: root, episode: ep })
  return new Map(manifest.inputs.map(input => [input.role, input]))
}
function consumedSource(input, methods) {
  const bound = methods?.get(input.role)
  if (!bound) return input.path
  if (input.path !== bound.source_path || input.sha256 !== bound.sha256 || input.bytes !== bound.bytes) {
    throw Error(`DELIVERY_METHOD_BRIEF_DRIFT ${input.role}`)
  }
  return bound.snapshot_path
}
function reviewPromptWithBoundMethods(root, ep, prompt) {
  const methods = boundMethods(root, ep)
  if (!methods) return prompt
  if (!['cowork_workflow', 'editorial_method', 'voice_profile', 'voice_lexicon'].every(role => methods.has(role))) {
    throw Error('DELIVERY_METHOD_PROMPT_MISSING_CORE_ROLES')
  }
  const manifest = `${ep}/cowork/method-snapshots/manifest.json`
  const replacement = `先讀${manifest}，按 role 讀 cowork_workflow、editorial_method、voice_profile、voice_lexicon 的 snapshot_path；口吻刪句時讀 voice_profile 的 §13B／§13C 與 voice_lexicon 的 G1 #1，`
  let result = prompt.replace('先讀cowork-workflow.md、editorial-method.md、', replacement)
    .replace('前輪Claude已完整讀過cowork-workflow.md、editorial-method.md',
      `前輪Claude已完整讀過${manifest} 指向的 cowork_workflow、editorial_method、voice_profile、voice_lexicon 快照`)
    .replaceAll('role→path原件', 'role→snapshot_path 原件；brief 的 root path 只記來源身分')
    .replace('遇到來源爭議仍須開原brief及原件', '遇到來源爭議仍須開原brief及 role 對應的快照／市場原件')
  if (result === prompt || result.includes('先讀cowork-workflow.md、editorial-method.md')) {
    throw Error('DELIVERY_METHOD_PROMPT_NOT_REWRITTEN')
  }
  return result
}
export function deliveryInputs(root, ep) {
  const methods = boundMethods(root, ep)
  const files = new Set(['episode-registry.json', `${ep}/recording-binding.json`, `${ep}/cowork/recording-completed.json`])
  if (methods) {
    files.add(`${ep}/cowork/source-freeze.json`)
    files.add(`${ep}/cowork/method-snapshots/manifest.json`)
  }
  for (const phase of ['research', 'writing']) {
    const p = `${ep}/cowork/brief.${phase}.json`
    files.add(p)
    const brief = json(safeFile(root, p))
    for (const item of [...brief.required_inputs, ...(brief.optional_inputs ?? []).filter(x => x.consumable === true)]) {
      files.add(consumedSource(item, methods))
    }
  }
  for (const p of Object.values(COPIES)) files.add(`${ep}/cowork/staged/${p}`)
  // self-review belongs to the input version too; changes invalidate acceptance.
  files.add(`${ep}/cowork/review.md`)
  const result = Object.fromEntries([...files].sort().map(p => [p, fingerprint(root, p)]))
  const review = fs.readFileSync(safeFile(root, `${ep}/cowork/review.md`), 'utf8')
  const blocks = [...review.matchAll(/^```cowork-self-review[^\S\r\n]*\r?\n([\s\S]*?)^```[^\S\r\n]*$/gmu)].map(m => m[1])
  result.$cowork_self_review = digest(blocks)
  return result
}
// The two verified briefs repeat a long machine-only SHA/bytes inventory.
// Keep every other field (including future optional_inputs and producer_lane)
// visible to reviewers, with role→path lookup available when they need a raw
// source. The originals remain the authority and are still hashed by inputs.
export function reviewerContext(root, ep, inputs) {
  const methods = boundMethods(root, ep)
  const sourceIndex = new Map()
  const briefs = ['research', 'writing'].map(phase => {
    const relative = `${ep}/cowork/brief.${phase}.json`
    const file = safeFile(root, relative)
    const actual = fingerprint(root, relative)
    if (!actual || inputs[relative] !== actual) throw Error(`DELIVERY_REVIEW_BRIEF_DRIFT ${relative}`)
    const { required_inputs: requiredInputs, ...contract } = json(file)
    if (!Array.isArray(requiredInputs)) throw Error(`DELIVERY_REVIEW_BRIEF_INPUTS_INVALID ${relative}`)
    for (const { sha256, bytes, ...semantic } of requiredInputs) {
      if (typeof semantic.role !== 'string' || typeof semantic.path !== 'string') throw Error(`DELIVERY_REVIEW_SOURCE_INDEX_INVALID ${relative}`)
      const actualPath = consumedSource({ ...semantic, sha256, bytes }, methods)
      if (actualPath !== semantic.path) {
        semantic.source_path = semantic.path
        semantic.path = actualPath
      }
      const key = JSON.stringify(semantic)
      if (!sourceIndex.has(key)) sourceIndex.set(key, { ...semantic, phases: [] })
      sourceIndex.get(key).phases.push(phase)
    }
    return { phase, path: relative, sha256: actual, required_inputs_count: requiredInputs.length,
      required_inputs_sha256: digest(requiredInputs), contract }
  })
  return { schema_version: 'podcast-review-context/v1', episode: ep, briefs, source_index: [...sourceIndex.values()] }
}
function scriptSnapshotPath(snapshot) {
  return Object.keys(snapshot ?? {}).find(file => file.endsWith('/snapshot/broadcast-script.md'))
}
function signed(file, subject, ep, scriptFile, candidateReceipt) {
  try {
    const review = json(file)
    const accepted = review.verdict === 'ACCEPT' && review.subject_sha256 === subject && Array.isArray(review.issues) && review.issues.length === 0 && typeof review.reason === 'string' && review.reason.trim().length >= 30
    if (!accepted || Number(ep.slice(2)) < 59) return accepted
    if (!scriptFile || !candidateReceipt?.file || !candidateReceipt?.sha256) return false
    const script = fs.readFileSync(scriptFile, 'utf8')
    const candidateBytes = fs.readFileSync(candidateReceipt.file)
    if (sha(candidateBytes) !== candidateReceipt.sha256) return false
    const ledger = JSON.parse(candidateBytes.toString('utf8'))
    const ids = voiceDefenseCandidates(script).map(candidate => candidate.id)
    if (ledger.schema_version !== 'voice-defense-candidates/v1' || ledger.script_sha256 !== sha(script) ||
      JSON.stringify(ledger.candidates) !== JSON.stringify(voiceDefenseCandidates(script))) return false
    const audit = review.voice_defense_audit
    const dispositions = audit?.dispositions
    return audit?.script_sha256 === sha(script) && audit.candidates_sha256 === candidateReceipt.sha256 &&
      dispositions && typeof dispositions === 'object' && !Array.isArray(dispositions) &&
      JSON.stringify(Object.keys(dispositions).sort()) === JSON.stringify(ids.sort()) &&
      Object.values(dispositions).every(value => value === 'KEEP')
  } catch { return false }
}
function ownerQuestion(review) {
  const question = review?.owner_question
  return typeof question === 'string' && question.trim().length <= 300 ? question.trim() || null : null
}
// These conflicts need no editorial judgment. Detect them before the first
// paid review, then re-check at adoption so an edit during review still fails.
function manuscriptCopy(root, ep, name, staged) {
  const source = `${ep}/cowork/staged/${staged}`
  const before = fingerprint(root, `${ep}/${name}`)
  const after = fingerprint(root, source)
  if (!after) throw Error(`DELIVERY_STAGED_MISSING ${staged}`)
  if (before && before !== after) throw Error(`DELIVERY_CANONICAL_CONFLICT ${name}`)
  return { source, before, after }
}
function preflightManuscriptCopies(root, ep) {
  for (const [name, staged] of Object.entries(COPIES)) manuscriptCopy(root, ep, name, staged)
}
// Review bytes are persisted independently of model exit codes. Only the actual
// final proposal is accepted, not a producer's earlier version or a copied signature.
export function deliveryProposal(root, ep, proposalDir) {
  const result = {}
  for (const name of SUPPORT) {
    const existing = fingerprint(root, `${ep}/${name}`)
    const candidate = `${proposalDir}/${name}`
    const selected = existing ? `${ep}/${name}` : candidate
    const after = fingerprint(root, selected)
    if (!after) throw Error(`DELIVERY_SUPPORT_MISSING ${name}`)
    result[name] = { source: selected, before: existing, after }
  }
  for (const [name, staged] of Object.entries(COPIES)) {
    result[name] = manuscriptCopy(root, ep, name, staged)
  }
  return result
}
export function deliverySubject(root, ep, attempt) {
  const inputs = deliveryInputs(root, ep)
  delete inputs[`${ep}/cowork/review.md`]
  return digest({ inputs, proposal: deliveryProposal(root, ep, `data/delivery-jobs/${ep}/proposal-${attempt}`) })
}
export function adoptDelivery(root, ep, proposal) {
  // Check the complete set before writing any part; preserve all unknown edits.
  for (const [name, item] of Object.entries(proposal)) {
    const current = fingerprint(root, `${ep}/${name}`)
    if (![item.before, item.after].includes(current) || fingerprint(root, item.source) !== item.after) throw Error(`DELIVERY_ADOPTION_DRIFT ${name}`)
  }
  for (const [name, item] of Object.entries(proposal)) {
    if (fingerprint(root, `${ep}/${name}`) === item.after) continue
    atomic(safeFile(root, `${ep}/${name}`), fs.readFileSync(safeFile(root, item.source), 'utf8'))
  }
}
// 修訂差異重審（2026-09-23）：每輪開審前把 staged 三份原件快照進 round-<k>/，
// 被退回時連同完整審查原文與 issues 一起封存。下一輪只有在「稿件與標題以外的輸入全部沒變、
// 研究包沒變、段落標題沒變、基準快照與封存原文 hash 都對得上」時才走 diff 模式；
// 否則走全稿。快照或封存紀錄被改動＝fail closed，不退回全稿、不叫任何模型。
// diff 只決定審查者先看哪裡：兩方仍依當版 subject 重新簽，所有機械 gate 照跑，額度不重置。
const REVISABLE = ['staged/broadcast-script.md', 'staged/title-and-description.md']
const roundRecordSha = entry => { const { record_sha256, ...rest } = entry; return digest(rest) }
export function sourceDigest(ep, inputs) {
  const rest = { ...inputs }
  for (const name of REVISABLE) delete rest[`${ep}/cowork/${name}`]
  delete rest.$cowork_self_review
  delete rest[`${ep}/cowork/review.md`]
  return digest(rest)
}
export function planReviewScope(root, ep, rounds, inputs, roundDir) {
  const baseline = [...(rounds ?? [])].reverse().find(r => Array.isArray(r.issues) && r.issues.length)
  if (!baseline) return { mode: 'full', reason: '沒有被退回且封存完整的前一輪，無可驗基準' }
  if (baseline.record_sha256 !== roundRecordSha(baseline)) throw Error(`DELIVERY_REVIEW_BASELINE_TAMPERED round-${baseline.round} 紀錄`)
  if (baseline.reviewer_context && fingerprint(root, baseline.reviewer_context.path) !== baseline.reviewer_context.sha256) throw Error(`DELIVERY_REVIEW_BASELINE_TAMPERED ${baseline.reviewer_context.path}`)
  for (const [relative, hash] of Object.entries({ ...baseline.snapshot, ...baseline.archived_reviews, ...baseline.preexisting_reviews })) {
    if (fingerprint(root, relative) !== hash) throw Error(`DELIVERY_REVIEW_BASELINE_TAMPERED ${relative}`)
  }
  const base = { baseline_round: baseline.round, baseline_issues: baseline.issues }
  // Codex has not seen a manuscript rejected by the first Claude reader.
  // A diff-only review would weaken the first cross-model check.
  const screenReason = '前輪只有 Claude 初讀退稿，Codex 尚未做過全稿反證'
  const sourceChanged = baseline.source_sha256 !== sourceDigest(ep, inputs)
  if (baseline.screen_reject && sourceChanged) return { mode: 'full', ...base, reason: screenReason }
  if (sourceChanged) return { mode: 'full', ...base, reason: '稿件與標題以外的輸入（研究包、brief、原料、registry、錄音綁定等）有變更' }
  const read = relative => fs.readFileSync(safeFile(root, relative), 'utf8')
  const oldScript = read(`${baseline.dir}/snapshot/broadcast-script.md`), newScript = read(`${ep}/cowork/staged/broadcast-script.md`)
  if (JSON.stringify(headings(oldScript)) !== JSON.stringify(headings(newScript))) return { mode: 'full', ...base, reason: baseline.screen_reject ? screenReason : '段落標題（結構）有變更' }
  const sections = [], facts = new Set()
  for (const [label, name] of [['口播稿', 'broadcast-script.md'], ['標題與描述', 'title-and-description.md']]) {
    const ops = lineDiff(read(`${baseline.dir}/snapshot/${name}`), read(`${ep}/cowork/staged/${name}`))
    const hunks = renderHunks(ops)
    for (const token of factTokens(ops)) facts.add(token)
    sections.push(`## ${label}（staged/${name}）\n\n${hunks ? '```diff\n' + hunks.replaceAll('```', '`\u200b``') + '\n```' : '無改動'}`)
  }
  const factList = [...facts]
  const text = [`# ${ep} 修訂差異（基準＝第 ${baseline.round} 輪被退回版本）`,
    `基準快照：${baseline.dir}/snapshot/；前輪完整審查原文：${baseline.dir}/reviews/。當版全文：${ep}/cowork/staged/ 三份。`,
    '## 前輪未結 issues（原文）', ...baseline.issues.map((issue, k) => `${k + 1}. ${issue}`),
    '## 事實敏感字串（改動行內的數字／代號／百分比；每一個都要交代出處）', factList.length ? factList.map(t => `- ${t}`).join('\n') : '- （改動行沒有數字；仍須逐行判斷改動是否改變事實、因果或結論）',
    ...sections].join('\n\n') + '\n'
  const diffRelative = `${roundDir}/revision-diff.md`
  atomic(safeFile(root, diffRelative), text)
  const diff = { diff: diffRelative, diff_sha256: fingerprint(root, diffRelative), facts: factList }
  // 差異重審（2026-09-30）：Claude 已讀過被退回的全稿，錄音路徑上的關鍵事實重讀只看差異；
  // Codex 還沒讀過，仍全稿。兩方簽名一樣綁當版 subject。
  if (baseline.screen_reject) return { mode: 'full', claude_mode: 'diff', ...base, reason: screenReason, ...diff }
  return { mode: 'diff', ...base, reason: '只有口播稿／標題與描述改動，其他輸入與段落結構同基準', ...diff }
}
function verifiedFacts(decision, facts) {
  const rows = Array.isArray(decision?.changed_facts_verified) ? decision.changed_facts_verified : []
  const ok = new Set(rows.filter(r => typeof r?.token === 'string' && typeof r?.evidence === 'string' && r.evidence.trim().length >= 4).map(r => r.token))
  return facts.filter(token => !ok.has(token))
}
// Read-only consumer used by recording-ready. This proves current-version Code
// acceptance AFTER the local Claude Code authoring lane; it never claims these reviews preceded writing.
export function inspectDeliveryEvidence(root, ep) {
  const file = safeFile(root, `data/delivery-jobs/${ep}/latest.json`)
  if (!fs.existsSync(file) || Number(ep.slice(2)) < 55) return null
  try {
    const state = json(file)
    if (state.schema_version !== 'podcast-delivery/v1' || state.episode !== ep || !state.accepted) throw Error('缺當版採用收據')
    const inputs = deliveryInputs(root, ep); delete inputs[`${ep}/cowork/review.md`]
    const accepted = state.accepted
    if (state.accepted_sha256 !== digest(accepted)) throw Error('採用收據內容改動，包含模型執行紀錄')
    if (digest(inputs) !== state.input_sha256 || digest({ inputs, proposal: accepted.proposal }) !== accepted.subject) throw Error('來源或提案與雙簽版本不同')
    const scriptPath = scriptSnapshotPath(accepted.snapshot)
    const needsVoiceLedger = Number(ep.slice(2)) >= 59
    const candidateReceipt = accepted.voice_candidates && { file: safeFile(root, accepted.voice_candidates.path), sha256: accepted.voice_candidates.sha256 }
    if (accepted.review_mode !== 'post-writing-mutual-review' || accepted.reviews?.length !== 2 ||
      (needsVoiceLedger && (!scriptPath || !candidateReceipt)) ||
      !accepted.reviews.every(p => signed(safeFile(root,p), accepted.subject, ep, scriptPath && safeFile(root, scriptPath), candidateReceipt))) throw Error('缺同版雙方接受原文')
    const entry = loadEpisodeContract({ podcastDir: root, episodeArg: ep }).registry
    if (podcastAuthorRole(entry) === 'claude-code' &&
      (accepted.review_roles?.author !== 'claude-code' || accepted.review_roles?.claude !== 'same-model-second-read' || accepted.review_roles?.codex !== 'cross-model-independent-review')) {
      throw Error('週五主筆／第二讀／跨模型反證角色紀錄不符')
    }
    const steps = accepted.model_steps
    if (steps?.length !== 3 || JSON.stringify(steps.map(s => s.label)) !== JSON.stringify(['claude-review','codex-review','claude-final-review'])) throw Error('缺三階段實際執行紀錄')
    let previous = -Infinity
    for (const step of steps) {
      const start = Date.parse(step.started_at), end = Date.parse(step.finished_at)
      if (step.code !== 0 || !Number.isFinite(start) || !Number.isFinite(end) || start < previous || end < start) throw Error('互審執行時序或退出碼不符')
      previous = end
    }
    const expected = [...SUPPORT, ...Object.keys(COPIES)].sort()
    if (JSON.stringify(Object.keys(accepted.proposal).sort()) !== JSON.stringify(expected)) throw Error('採用檔案集合漂移')
    for (const [name,item] of Object.entries(accepted.proposal)) {
      if (fingerprint(root, `${ep}/${name}`) !== item.after || fingerprint(root,item.source) !== item.after) throw Error(`成品或採用原件改動：${name}`)
    }
    if (accepted.review_scope?.diff && fingerprint(root, accepted.review_scope.diff) !== accepted.review_scope.diff_sha256) throw Error('修訂差異審查依據被改動')
    if (Number(ep.slice(2)) >= 58 && !accepted.reviewer_context) throw Error('缺互審讀入契約')
    if (accepted.reviewer_context && fingerprint(root, accepted.reviewer_context.path) !== accepted.reviewer_context.sha256) throw Error('互審讀入契約被改動')
    if (Number(ep.slice(2)) >= 58 && !accepted.snapshot) throw Error('缺當輪互審快照')
    if (accepted.snapshot && (Object.keys(accepted.snapshot).length !== Object.keys(COPIES).length ||
      Object.entries(accepted.snapshot).some(([file, hash]) => fingerprint(root, file) !== hash))) throw Error('當輪互審快照被改動')
    if (accepted.proposal['research-claude.md'].before === null && fingerprint(root,accepted.claude_memo) !== accepted.proposal['research-claude.md'].after) throw Error('Claude原文被代寫')
    // true = research-claude.md 是寫稿後 Claude 審查原文的 exact 採用，不是寫稿前研究 memo。
    return { ok: true, mode: accepted.review_mode, subject_sha256: accepted.subject, review_memo_adopted: accepted.proposal['research-claude.md'].before === null }
  } catch (error) { return { ok: false, issues: [`Code錄前互審證據：${error.message}`] } }
}
export async function runDeliveryJob({ podcastDir = ROOT, workspaceRoot = path.resolve(ROOT, '../../..'), now = new Date(), check = false, repair = false,
  runner = runChild, groupAlive = processGroupAlive, inspect = inspectCoworkHandoff, acquire = acquireGuard, release = releaseGuard, notionClient = openNotionClient, reconcile = reportAutomaticReconcile,
  notifyRecordable = null, unauthorizedSingleReviewRecordableExperiment = false } = {}) {
  const root = path.resolve(podcastDir)
  // 只供未授權實驗分支：可錄稿一上 Notion 就通知，不等同一輪的 Codex／最後互讀跑完才由外層 runAndNotify 回報。
  const recordableNotice = notifyRecordable ?? (result => notifyLaneResult({ podcastDir: root, lane: 'delivery', result }))
  const contract = loadEpisodeContract({ podcastDir: root, episodeArg: 'auto' })
  const ep = contract.episodeArg
  const unauthorizedSingleReviewRecordable = unauthorizedSingleReviewRecordableExperiment === true &&
    contract.episode >= UNAUTHORIZED_RECORDABLE_EXPERIMENT_MIN_EPISODE
  const localAuthor = podcastAuthorRole(contract.registry) === 'claude-code'
  const authorName = localAuthor ? '本機 Claude Code' : 'Cowork'
  const reviewRoles = localAuthor
    ? { author: 'claude-code', claude: 'same-model-second-read', codex: 'cross-model-independent-review' }
    : { author: 'cowork', claude: 'second-session-review', codex: 'cross-model-independent-review' }
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei', dateStyle: 'short' }).format(now)
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Taipei', hour: '2-digit', hourCycle: 'h23' }).format(now))
  const base = { episode: ep, air_date: contract.registry.air_date, author: authorName, scope: 'recording-script-and-notion; not cards or publishing' }
  // 週五事件檔適用與否由 registry slot_type 決定，寫進 state 當結構化證據；
  // reviewer 不再每輪自己猜（EP57 週三被要求 event-forward-register.json 而退件）。
  const fridayEvents = contract.slotType === 'fri'
  const eventFiles = fridayEvents
    ? { slot_type: contract.slotType, applicable: true, files: [`${ep}/event-review-verdicts.json`, `${ep}/event-forward-register.json`], checker: 'tools/check-recording-ready.mjs → check-friday-events' }
    : { slot_type: contract.slotType, applicable: false, files: [], reason: '週五事件檔只適用 slot_type=fri；本集 N/A 由程式判定' }
  const stateFile = safeFile(root, `data/delivery-jobs/${ep}/latest.json`)
  if (check) {
    // 唯讀覆蓋：本人錄完後 latest.json 的 REVIEWING 只是歷史，不能讓監控以為錄前互審還在跑。
    // 不改寫 latest.json；歷史狀態原樣放 history_status。
    const history = fs.existsSync(stateFile) ? json(stateFile) : null
    const markers = RECORDING_STOP_MARKERS.map(name => `${ep}/${name}`).filter(relative => {
      try { fs.lstatSync(path.join(root, relative)); return true } catch (error) { if (error.code === 'ENOENT') return false; throw error }
    })
    if (markers.length) {
      let observed = null
      try { observed = inspect({ podcastDir: root, episodeArg: ep, now }) } catch { observed = null }
      const verified = ['RECORDED_PROTECTED', 'RECORDING_STATE_BLOCKED'].includes(observed?.state)
      return { ...base, status: verified ? observed.state : 'RECORDED_PROTECTED', read_only: true,
        history_status: history?.status ?? 'NOT_STARTED', stop_markers: markers,
        marker_check: verified ? 'run-cowork-handoff 當日唯讀驗證' : '只確認停止檔存在；非播出當日不重驗內容',
        next_action: verified ? observed.next_action : '本人錄完的停止訊號存在：錄前互審與採用不再進行；歷史 latest.json 原樣保留。',
        ...(history?.recordable ? { recordable: history.recordable } : {}) }
    }
    return { ...base, status: history?.status ?? 'NOT_STARTED', read_only: true, ...(history?.recordable ? { recordable: history.recordable } : {}) }
  }
  if (contract.episode < 55 || contract.registry.air_date !== today || !['planned', 'in_production'].includes(contract.registry.status) || hour < 15 || hour >= 23) return { ...base, status: 'NOT_DUE' }
  // The parent may have died after recording the child's PGID. An OS lock or
  // writer guard alone cannot prove that its detached reviewer has stopped.
  const previousChild = fs.existsSync(stateFile) ? json(stateFile).active_child : null
  if (previousChild && groupAlive(previousChild.pgid)) return { ...base, status: 'REVIEW_PROCESS_WAITING', active_child: previousChild,
    next_action: '前輪 reviewer 子程序仍存活；不啟動第二個模型。待整個 process group 消失後由下一個 tick 接續。' }
  const authorTransactionPending = () => {
    try { fs.lstatSync(path.join(root, ep, AUTHOR_TRANSACTION_RELATIVE)); return true }
    catch (error) { if (error.code === 'ENOENT') return false; throw error }
  }
  if (authorTransactionPending()) return { ...base, status: 'AUTHOR_TRANSACTION_BLOCKED' }
  const observed = inspect({ podcastDir: root, episodeArg: ep, now })
  if (observed.state !== 'SELF_REVIEWED_DRAFT') return { ...base, status: observed.state, errors: observed.errors, next_action: observed.next_action }
  let guard
  try { guard = acquire({ podcastDirArg: root, episodeArg: ep }) }
  catch (error) { if (error.message.includes('BUSY')) return { ...base, status: 'WAITING_COWORK' }; throw error }
  let state
  const jobDir = path.dirname(stateFile)
  const reviewFile = safeFile(root, `${ep}/cowork/review.md`)
  const persist = () => atomic(stateFile, state)
  // 只有未授權實驗分支會先交可錄稿；production 預設不得在任何訊息宣稱「錄音不受互審影響」。
  const recordableLead = () => unauthorizedSingleReviewRecordable && state?.recordable?.status === 'DELIVERED'
    ? `可錄稿已交 Notion（${state.recordable.url}，${state.recordable.projection_sha256.slice(0, 12)}），錄音不受互審影響；`
    : ''
  const note = message => {
    if (!guard) {
      try { guard = acquire({ podcastDirArg: root, episodeArg: ep }) }
      catch (error) {
        if (!error.message.includes('BUSY')) throw error
        state.pending_feedback = message; persist(); return false
      }
    }
    // Feedback is prose, never a second machine-readable self-review. Keep
    // complete model issues in state JSON; quote every line at the text boundary,
    // including old pending_feedback replayed after a BUSY writer guard.
    // The editorial validator also scans unanchored fences: quoting alone is
    // insufficient. Render backticks as entities; raw JSON keeps exact feedback.
    message = message.replaceAll('`', '&#96;').split(/\r\n|[\r\n\u2028\u2029]/u).map(line => `> ${line}`).join('\n')
    const source = fs.existsSync(reviewFile) ? fs.readFileSync(reviewFile, 'utf8') : ''
    if (source.includes(message)) return true
    atomic(reviewFile, `${source}\n\n## Code delivery ${now.toISOString()}\n\n${message}\n`)
    return true
  }
  try {
    // The active episode can change while the other writer is releasing its guard.
    if (authorTransactionPending()) return { ...base, status: 'AUTHOR_TRANSACTION_BLOCKED' }
    if (inspect({ podcastDir: root, episodeArg: ep, now }).state !== 'SELF_REVIEWED_DRAFT') return { ...base, status: 'INPUT_CHANGED' }
    fs.mkdirSync(jobDir, { recursive: true })
    const inputs = deliveryInputs(root, ep)
    // Our append-only delivery notes must not re-charge reviews. Match everything
    // else plus staged checker above; Cowork self-review changes are checked there.
    delete inputs[`${ep}/cowork/review.md`]
    const inputSha = digest(inputs)
    const prior = fs.existsSync(stateFile) ? json(stateFile) : null
    if (prior?.active_child && groupAlive(prior.active_child.pgid)) return { ...base, status: 'REVIEW_PROCESS_WAITING', active_child: prior.active_child,
      next_action: '前輪 reviewer 子程序仍存活；不啟動第二個模型。待整個 process group 消失後由下一個 tick 接續。' }
    const inputRevisionChanged = prior?.input_sha256 !== inputSha
    const codeRepair = repair
      && !prior?.accepted
      && ['REPAIR_REQUIRED', 'WRITING_REVIEW_REQUIRED'].includes(prior?.status)
      && Number(prior?.attempts) >= 2
    state = prior?.input_sha256 === inputSha && !codeRepair
      ? prior
      : {
          ...base,
          schema_version: 'podcast-delivery/v1',
          input_sha256: inputSha,
          attempts: codeRepair ? 0 : (prior?.attempts ?? 0),
          screen_rejects: prior?.screen_rejects ?? 0,
          // Keep actual paid-call cost across revisions and Code repair cycles;
          // steps are reset per run and cannot explain a long recording day.
          model_usage_history: prior?.model_usage_history ?? [],
          // 各輪快照與封存原文跨版本保留（含 Code repair），是下一輪 diff 審查的基準。
          rounds: prior?.rounds ?? [],
          status: 'REVIEW_PENDING',
          ...(codeRepair
            ? {
                awaiting_revision: false,
                repair_of: {
                  input_sha256: prior.input_sha256,
                  attempts: prior.attempts,
                  status: prior.status,
                  authorized_at: now.toISOString(),
                  authorized_by: 'Code',
                },
              }
            : {}),
        }
    if (prior && (prior.model_usage_history_incomplete || !Array.isArray(prior.model_usage_history))) {
      state.model_usage_history_incomplete = true
    }
    // A parent can die after onSpawn persisted active_child but before exec()
    // appended its usage. Once the group is gone, retain that paid call as an
    // unknown receipt instead of silently clearing the only evidence of it.
    if (prior?.active_child && ['claude-review', 'codex-review', 'claude-final-review'].includes(prior.active_child.label)) {
      const child = prior.active_child
      const last = state.model_usage_history.at(-1)
      const alreadyRecorded = prior.status === 'REVIEW_PROCESS_WAITING' &&
        last?.attempt === prior.attempts && last?.label === child.label
      if (!alreadyRecorded) state.model_usage_history.push({
        attempt: prior.attempts ?? null, label: child.label ?? 'unknown-review',
        usage_status: 'missing_parent_died', duration_ms: null, usage: null,
      })
    }
    if (state.active_child) delete state.active_child
    if (state.status === 'REVIEW_PROCESS_WAITING') delete state.next_action
    const knownReceipt = fingerprint(root, `${ep}/cowork/delivery-receipt.json`)
    if (knownReceipt !== null && ![state.delivery_receipt_sha256, state.pending_receipt_sha256].includes(knownReceipt)) throw Error('DELIVERY_RECEIPT_OWNER_EDIT_PRESERVED')
    if (state.pending_feedback) { if (note(state.pending_feedback)) delete state.pending_feedback; persist() }
    // An editorial REJECT needs a new input version, not another paid opinion
    // about identical bytes. Normal scheduled runs keep the two-round cap.
    // A Code-authorized repair is the explicit exception for a revised version
    // after the cap: it resets one fresh verification cycle and records the
    // old input/status, so a stale rejection cannot deadlock a corrected draft.
    if (state.awaiting_revision && !state.accepted) return state
    state.steps = []
    state.event_files = eventFiles
    const unchanged = () => {
      if (authorTransactionPending()) return false
      const current = deliveryInputs(root, ep); delete current[`${ep}/cowork/review.md`]
      return digest(current) === inputSha
    }
    const exec = async (label, file, args, cwd = root, env = process.env) => {
      const started = new Date().toISOString()
      const logFile = path.join(jobDir, `attempt-${state.attempts}.log`)
      const logOffset = fs.existsSync(logFile) ? fs.statSync(logFile).size : 0
      const r = await runner(file, args, { cwd, env, log: logFile, timeoutMs: MODEL_TIMEOUT_MS,
        onSpawn: child => { state.active_child = { ...child, label }; persist() } })
      const modelStep = ['claude-review', 'codex-review', 'claude-final-review'].includes(label)
      const logSlice = modelStep ? readModelLogSlice(logFile, logOffset) : null
      const usage = logSlice ? reviewModelUsage(logSlice.text, label) : null
      const usageStatus = !modelStep ? null : r.code === 127 && r.error ? 'not_started'
        : usage ? 'recorded' : r.code === 124 ? 'missing_killed' : 'missing_receipt'
      const finished = new Date().toISOString()
      const step = { label, code: r.code, started_at: started, finished_at: finished,
        duration_ms: Date.parse(finished) - Date.parse(started), ...(usage ? { usage } : {}),
        ...(modelStep ? { usage_status: usageStatus, log_offset_start: logOffset,
          log_offset_end: logSlice.end, log_truncated: logSlice.truncated } : {}),
        ...(r.pgid ? { pgid: r.pgid, group_gone: r.group_gone } : {}) }
      state.steps.push(step)
      if (modelStep) {
        state.model_usage_history ??= []
        state.model_usage_history.push({ attempt: state.attempts, ...step })
      }
      if (r.group_gone === false) {
        state.active_child = { pid: r.pid, pgid: r.pgid, label }
        persist()
        throw Error('DELIVERY_CHILD_PROCESS_ALIVE')
      }
      delete state.active_child
      persist()
      return r.code === 0
    }
    if (!state.accepted) {
      if (state.attempts >= 2) {
        state.status = 'REPAIR_REQUIRED'; state.next_action = `${recordableLead()}${REVIEW_BUDGET_ACTION}`; persist()
        note(REVIEW_BUDGET_ACTION)
        return state
      }
      // Owner-edited canonical text would fail adoption after two paid calls.
      // Use the very same copy check now, without altering the episode budget.
      preflightManuscriptCopies(root, ep)
      // 先驗基準再扣額度：快照被改動就在這裡 fail closed，不叫模型、不耗用額度。
      state.rounds ??= []
      const roundNo = state.rounds.length + 1
      const roundDir = `data/delivery-jobs/${ep}/round-${roundNo}`
      fs.mkdirSync(safeFile(root, `${roundDir}/snapshot`), { recursive: true })
      const scope = planReviewScope(root, ep, state.rounds, inputs, roundDir)
      const snapshot = {}
      for (const name of Object.values(COPIES)) {
        const target = `${roundDir}/snapshot/${name}`
        fs.copyFileSync(safeFile(root, `${ep}/cowork/staged/${name}`), safeFile(root, target))
        snapshot[target] = fingerprint(root, target)
      }
      const voiceScriptPath = `${roundDir}/snapshot/broadcast-script.md`
      const voiceScriptSha = snapshot[voiceScriptPath]
      const voiceCandidatePath = `${roundDir}/voice-candidates.json`
      const voiceCandidateReceipt = Number(ep.slice(2)) >= 59 ? (() => {
        const ledger = { schema_version: 'voice-defense-candidates/v1', script_sha256: voiceScriptSha,
          candidates: voiceDefenseCandidates(fs.readFileSync(safeFile(root, voiceScriptPath), 'utf8')) }
        atomic(safeFile(root, voiceCandidatePath), JSON.stringify(ledger))
        return { path: voiceCandidatePath, sha256: fingerprint(root, voiceCandidatePath) }
      })() : null
      const voiceCandidateFile = voiceCandidateReceipt && { file: safeFile(root, voiceCandidateReceipt.path), sha256: voiceCandidateReceipt.sha256 }
      const snapshotUnchanged = () => Object.entries(snapshot).every(([file, hash]) => fingerprint(root, file) === hash)
      const contextRelative = `${roundDir}/review-context.json`
      atomic(safeFile(root, contextRelative), JSON.stringify(reviewerContext(root, ep, inputs)))
      const reviewContext = { path: contextRelative, sha256: fingerprint(root, contextRelative) }
      const contextUnchanged = () => fingerprint(root, reviewContext.path) === reviewContext.sha256
      state.attempts++
      const roundStartedMs = Date.now() - 1000
      const round = { round: roundNo, attempt: state.attempts, dir: roundDir, input_sha256: inputSha, source_sha256: sourceDigest(ep, inputs), snapshot, ...(voiceCandidateReceipt ? { voice_candidates: voiceCandidateReceipt } : {}), reviewer_context: reviewContext, scope, started_at: now.toISOString() }
      state.rounds.push(round)
      // 被退回時封存本輪完整原文（之後 attempt 編號可能因 repair 重用而被覆寫）與 issues。
      const closeRound = (verdict, issues) => {
        round.verdict = verdict; round.issues = issues; round.archived_reviews = {}
        fs.mkdirSync(safeFile(root, `${roundDir}/reviews`), { recursive: true })
        for (const file of [claudeMemo, claudeInitial, codexReview, claudeReview]) {
          // 只封存本輪產生的原文；repair 後 attempt 編號重用時，舊輪同名檔不得冒充本輪。
          if (!fs.existsSync(file) || fs.statSync(file).mtimeMs < roundStartedMs) continue
          const target = `${roundDir}/reviews/${path.basename(file)}`
          fs.copyFileSync(file, safeFile(root, target)); round.archived_reviews[target] = fingerprint(root, target)
        }
        round.record_sha256 = roundRecordSha(round)
      }
      const diffNote = scope.diff
        ? `本輪是修訂差異重審（基準＝第${scope.baseline_round}輪被退回版本）。先讀${root}/${scope.diff}：含每處改動前後原文與上下文、前輪未結issues原文、程式抽出的事實敏感字串。聚焦受影響段落，逐條判斷前輪issues是否真的解決；不重新廣搜、不重做研究。改動短不等於安全：凡改到數字、代號、日期、公司或人名、持倉、因果或結論的句子，都要回當輪snapshot/research-pack.md找出處並讀整段上下文；若改動牽動論點、結構或其他段落，自行擴大到全稿，必要時就做全稿判斷。審查對象是當輪snapshot三份，簽名綁當版subject。`
        : ''
      const scopeNote = scope.mode === 'diff'
        ? diffNote
        : `本輪全稿審查（${scope.reason}）。${scope.baseline_round ? `前輪完整原文與issues在${root}/data/delivery-jobs/${ep}/round-${scope.baseline_round}/reviews/，要確認是否已解決。` : ''}`
      // Claude 已讀過被退回的全稿，錄音路徑上的重讀只看差異；Codex 仍照 scope.mode。
      const claudeScopeNote = scope.claude_mode === 'diff' ? diffNote : scopeNote
      state.status = 'REVIEWING'; persist()
      // Models write only their job directory. Release the shared writer guard
      // during read-only reviews, so Cowork's 18:30 revision cannot be locked out.
      release({ podcastDirArg: root, episodeArg: ep, token: guard.token }); guard = null
      const n = state.attempts
      const proposalDir = `data/delivery-jobs/${ep}/proposal-${n}`
      fs.mkdirSync(safeFile(root, proposalDir), { recursive: true })
      const claudeMemo = path.join(jobDir, `claude-review-${n}.md`)
      const claudeInitial = path.join(jobDir, `claude-initial-${n}.json`)
      const codexReview = path.join(jobDir, `codex-review-${n}.json`)
      const claudeReview = path.join(jobDir, `claude-final-${n}.json`)
      const depthReview = '第二段必查產業傳導、具名同層公司比較、現價隱含期待，以及反證或留現金選項。決定結論的數字與因果先回staged/research-pack.md對來源；來源不清或矛盾才開brief的role→path原件，不必普查全部原始PDF。'
        + (contract.slotType === 'fri' ? ' 週五另做一次編輯讀：比較基準是 brief 的 parent_published_calls 與 input_dispositions.parent_friday_transcript 所在的上一個週五；prior_actual_transcript 是播出日前最近一集已發布實錄（週五集時通常是週三），只對照口條，不是上週五，registry.previous_published_episode 的週三也不是；上週五實錄缺件時主筆須照實說，不得拿別集內容冒充上週說法；逐段指出相對該基準新增的判斷。香港／法說只有新數字、指引或時程足以改判才展開；內容沒變就合併或刪短。價格有漲跌不等於升級／降級，須相對 parent_published_calls 真正改變狀態或具名優先序；仍是觀察、追蹤、等待、先不動作均非升級。若全段只剩此類狀態，要求主筆明講相對排序與不買的理由。即使末段已有「現金第一」，前面若還逐檔重播上週的查核表也要 REJECT；現金結論只需講本週改判的新證據、最有競爭力的一檔為何仍不買，其餘沒變者合併或移到卡。大盤外資總額與殖利率可管總曝險，不得單憑它們把不同產業一起降級；遇到載板等產業自己的法人買盤反證，必須逐線判斷。這是內容 REJECT 條件，不得因數字與格式 gate 綠燈就簽收。' : '')
      const fridayOutlookReview = contract.slotType === 'fri'
        ? `週五第二段若只開上週的獎、只逐檔觀察，或拿「晚間才定案」當藉口不講錄前下週產業相對優先序，必須 REJECT。${contract.episode >= 60 ? '逐字讀 <!-- friday-outlook --> 後的口播；錨點與 40 字結構 gate 通過不等於觀點合格。若內容只重述上週、指向圖卡，或只剩觀察且沒有可反駁的改判點，必須 REJECT。' : ''}核對是否用已凍結的最新完整交易日證據，具名比較相對優先與相對後看的族群或現金，並說下週改判點；證據分不出先後而明說沒有族群勝出、現金優先，不算缺漏，但須交代最接近的族群缺什麼。不要求預填晚間四象限個股名單；卡片籌碼結果若不同，應照實並陳。`
        : ''
      const authorAsideReview = `依 brief 已綁 voice_profile §13B／§13C 檢查作者自保旁白：刪掉後若事實、數字、結論、查核點都不變，只是在說自己怎麼查、為何不敢講或怕被誤解，就應刪。資訊狀態真會改判，才保留已知狀態、影響與查核點；不能誤殺 SOURCE-STATUS、具體認錯、反證或失效條件。不要為回應反證另加防誤解旁白。style PASS 不代表語意審查通過。${voiceCandidateReceipt ? `先逐句讀 ${voiceCandidateReceipt.path}（SHA ${voiceCandidateReceipt.sha256}）的全部候選；候選只是 review，不是禁詞。diff 模式也必讀全份候選，不受「不重新廣搜」限制。任何候選應 CUT／改寫，或候選外發現自保句，均 REJECT 並列 id／原句；不能拿固定招呼語當檢查證據。Codex 與最後 Claude 若 ACCEPT，JSON 必填 voice_defense_audit:{script_sha256:'${voiceScriptSha}',candidates_sha256:'${voiceCandidateReceipt.sha256}',dispositions:{每個候選 id:'KEEP'}}；id 不齊、候選帳漂移或有 CUT 都不得簽收。` : ''}`
      const shared = `本集${ep}錄前稿已由${authorName}主筆並自審。工作根${root}。先讀cowork-workflow.md、editorial-method.md、${reviewContext.path}與${roundDir}/snapshot/內三份當輪快照（research-pack.md、broadcast-script.md、title-and-description.md）；審查只能以快照為稿件版本，勿改讀可能在互審期間變動的staged檔。這份互審讀入保留兩份brief的全部語意欄位、role→path索引，只省略已由程式驗過的每檔sha/bytes。研究原brief=${ep}/cowork/brief.research.json、寫稿原brief=${ep}/cowork/brief.writing.json；遇到來源爭議仍須開原brief及原件，不以精簡讀入代替查證。凍結現有原料、canonical、Cowork整個目錄、圖卡、registry、tools、排程；不得改寫口播、標題或本人交易，不抓新行情、不OCR、不Notion、不發布。不代另一模型簽名。只在${jobDir}寫本輪成果。執行器每次模型呼叫最多${Math.ceil(MODEL_TIMEOUT_MS / 60_000)}分鐘，先交出可驗結論，缺證據就退回${authorName}，勿用免責或格式PASS代替實質判斷。${fridayOutlookReview}${fridayEvents ? '' : `本集slot_type=${contract.slotType}，週五事件檔（event-review-verdicts／event-forward-register）已由程式判定N/A（見${path.relative(root, stateFile)}的event_files），不得要求、不得以缺檔退件、不得拿他集事件檔代替。`}${localAuthor ? '本集跨模型獨立反證由 Codex 負責；Claude 新 session 是同模型第二讀，不得宣稱模型獨立。' : ''}`
      const reviewShared = `${shared}${authorAsideReview}`
      const a = path.join(jobDir, `claude-${n}.md`)
      atomic(a, `${reviewPromptWithBoundMethods(root, ep, reviewShared)}\n你是Claude Code${localAuthor ? '同模型第二讀者' : '第二 session 反證者'}，核對數據、產業傳導、固定單元、口吻、本人持倉。讀原文全篇不要只看摘要。${claudeScopeNote}原文反證寫${claudeMemo}；至少600實質字、盡量1800字內。同一次呼叫另寫${claudeInitial}，JSON形狀為 {"round":${roundNo},"input_sha256":"${inputSha}","review_context_sha256":"${reviewContext.sha256}","verdict":"ACCEPT或REJECT","issues":[]}；有任何必須改稿或問本人才能錄的未解問題就填REJECT及具體issues，沒有才填ACCEPT和空issues。${unauthorizedSingleReviewRecordable
        ? '這份 JSON 是錄音關鍵事實讀：ACCEPT＝你核過這一版的數字與出處、本人持倉揭露與交易原句、固定單元、會誤導聽眾的結論，可以錄；程式會立刻把當輪快照稿送上 Notion 錄音頁，Codex 跨模型反證之後接著跑、不擋錄音。所以任何必須改稿或問本人才能錄的問題都要 REJECT，不能留給 Codex。'
        : '這只是早退訊號，不是可錄簽名；'}REJECT後程式不再花Codex額度審同一版，修訂版仍須完整跨模型互審。若缺上游research-claude.md，這份第二讀紀錄會由程式exact採用，但不得聲稱寫稿前已經完成。`)
      fs.appendFileSync(a, `\n${depthReview}找出最強的同層公司反例，不只核算術。\n`)
      fs.appendFileSync(a, '若 REJECT 真正缺本人才能回答的交易事實或主觀取捨，JSON 須另填 owner_question 為一個短問句，當輪立即交本人裁定；尤其公開投資判斷的兩種解讀互斥時，不得只把分歧埋在長篇 issues。已綁本集裁示不要重問，研究查證或主筆修稿能解決的事不要填。\n')
      const checkpoint = state.review_checkpoint
      const reuseMemo = checkpoint?.input_sha256 === inputSha && checkpoint.step?.label === 'claude-review' &&
        checkpoint.step.code === 0 && checkpoint.reviewer_context?.sha256 === reviewContext.sha256 &&
        fingerprint(root, checkpoint.reviewer_context.path) === checkpoint.reviewer_context.sha256 &&
        fingerprint(root, checkpoint.memo.path) === checkpoint.memo.sha256 &&
        (!checkpoint.initial || fingerprint(root, checkpoint.initial.path) === checkpoint.initial.sha256)
      // --repair may reuse attempt number 1. Exact old model outputs must never
      // satisfy this round's existence checks. Preserve them under this round
      // before any new model is called, then require newly written outputs.
      const staleDir = safeFile(root, `${roundDir}/preexisting`)
      for (const file of reuseMemo ? [codexReview, claudeReview] : [claudeMemo, claudeInitial, codexReview, claudeReview]) {
        if (!fs.existsSync(file)) continue
        fs.mkdirSync(staleDir, { recursive: true })
        const target = path.join(staleDir, path.basename(file))
        fs.renameSync(file, target)
        round.preexisting_reviews ??= {}
        round.preexisting_reviews[path.relative(root, target)] = fingerprint(root, path.relative(root, target))
      }
      if (reuseMemo) {
        fs.copyFileSync(safeFile(root, checkpoint.memo.path), claudeMemo)
        if (checkpoint.initial) fs.copyFileSync(safeFile(root, checkpoint.initial.path), claudeInitial)
        state.steps.push({ ...checkpoint.step, reused_from: checkpoint.memo.path })
        persist()
      } else if (!await exec('claude-review', '/bin/bash', [path.join(workspaceRoot, 'scripts/launch-claude.sh'), '--local', a], workspaceRoot, { ...process.env, ...CLAUDE_MODEL_ENV, CLAUDE_LOCAL_OUTPUT_FORMAT: 'json' })) {
        throw Error('DELIVERY_CLAUDE_REVIEW_FAILED')
      }
      // 付費 Codex 前先做程式能確定的檢查：memo 真的交出、輸入沒在第二讀期間改版。
      if (!fs.existsSync(claudeMemo) || !fs.readFileSync(claudeMemo, 'utf8').trim()) throw Error('DELIVERY_CLAUDE_MEMO_MISSING')
      if (!unchanged() || !snapshotUnchanged()) throw Error('DELIVERY_INPUT_CHANGED_DURING_REVIEW')
      if (!contextUnchanged()) throw Error('DELIVERY_REVIEW_CONTEXT_CHANGED')
      // A clear first-reader rejection should go back to the author now. It is
      // not a completed mutual review, and only a corrected version can enter
      // the existing Codex + Claude final-review acceptance path. Older reviews
      // without this optional machine receipt keep their original path.
      const initialRelative = path.relative(root, claudeInitial)
      let initialDecision = null
      if (fingerprint(root, initialRelative) !== null) {
        let candidate
        try { candidate = json(claudeInitial) } catch { candidate = null }
        const valid = candidate?.round === roundNo && candidate.input_sha256 === inputSha &&
          candidate.review_context_sha256 === reviewContext.sha256 && ['ACCEPT', 'REJECT'].includes(candidate.verdict) &&
          Array.isArray(candidate.issues) && candidate.issues.every(issue => typeof issue === 'string' && issue.trim()) &&
          (candidate.verdict === 'REJECT' ? candidate.issues.length > 0 : candidate.issues.length === 0)
        if (valid) initialDecision = candidate
        else round.initial_screen = 'INVALID_IGNORED'
        // The screen is only an optimization. Missing/invalid output falls
        // through to Codex, never becomes a new recording blocker.
      }
      state.review_checkpoint = {
        input_sha256: inputSha, memo: { path: path.relative(root, claudeMemo), sha256: fingerprint(root, path.relative(root, claudeMemo)) },
        ...(initialDecision ? { initial: { path: initialRelative, sha256: fingerprint(root, initialRelative) } } : {}),
        reviewer_context: reviewContext, step: structuredClone(state.steps.at(-1)),
      }
      persist()
      // Only the first review round may stop here. The final round must reach
      // Codex, even if Claude rejects, so the repair handoff has a cross-model
      // reading of the latest draft before the two-round budget is exhausted.
      if (initialDecision?.verdict === 'REJECT' && state.attempts === 1 && state.screen_rejects < 1) {
        round.screen_reject = true
        state.screen_rejects++
        state.review_issues = initialDecision.issues
        state.owner_question = ownerQuestion(initialDecision)
        closeRound('REJECT', initialDecision.issues)
        state.awaiting_revision = true
        throw Error(`DELIVERY_CLAUDE_INITIAL_REJECTED ${initialDecision.issues.join('；')}`)
      }
      // 未授權實驗（預設關閉，見 UNAUTHORIZED_RECORDABLE_EXPERIMENT_MIN_EPISODE）：Claude 初讀 ACCEPT 的當輪快照稿
      // 先上 Notion 錄音頁並通知；這裡沒跑完整 check-recording-ready。失敗只記在 state.recordable，互審 lane 照常往 Codex 走。
      if (unauthorizedSingleReviewRecordable && initialDecision?.verdict === 'ACCEPT') {
        const scriptText = fs.readFileSync(safeFile(root, voiceScriptPath), 'utf8')
        const titleText = fs.readFileSync(safeFile(root, `${roundDir}/snapshot/title-and-description.md`), 'utf8')
        const version = { round: roundNo, script_sha256: sha(scriptText), title_sha256: sha(titleText) }
        const notice = async result => { try { await recordableNotice({ episode: ep, author: authorName, ...result }) } catch { /* 通知失敗不改 lane 結果 */ } }
        let projection = null
        try { projection = recordingProjection(scriptText, titleText) }
        catch (error) { state.recordable = { status: 'PROJECTION_INVALID', ...version, error: error.message }; persist() }
        const fixed = projection ? inspectWednesdayFixedUnits({ script: scriptText, contract, podcastDir: root }) : null
        if (fixed?.issues.length) {
          state.recordable = { status: 'FIXED_UNIT_BLOCKED', ...version, projection_sha256: projection.sha256, issues: fixed.issues }; persist()
        } else if (projection && state.recordable?.status === 'DELIVERED' && state.recordable.projection_sha256 === projection.sha256) {
          // 同一版已交過（同輸入的前一輪）：不重寫、不重發通知。
        } else if (projection) {
          const receiptRelative = `${ep}/cowork/staged-notion-sync.json`
          const receiptPath = safeFile(root, receiptRelative)
          const existing = fs.existsSync(receiptPath) ? json(receiptPath) : null
          const delivered = (synced, reused) => {
            state.recordable = { status: 'DELIVERED', ...version, projection_sha256: projection.sha256, url: synced.page_url, page_id: synced.page_id,
              readback_sha256: synced.readback_sha256 ?? null, readback_at: synced.readback_at, layout_version: synced.layout_version ?? projection.layout_version,
              receipt: receiptRelative, basis: 'claude-key-fact-read-accept', reused, delivered_at: new Date().toISOString() }
            persist()
          }
          if (existing && (existing.episode !== ep || existing.projection_sha256 !== projection.sha256)) {
            const oldLines = new Set(existing.paragraphs ?? [])
            const changed = projection.paragraphs.filter(line => line !== null && !oldLines.has(line))
            state.notion_fork = { ...forkSignal(existing, projection, 'recordable'), changed_lines: changed.length, first_changed: changed[0]?.slice(0, 60) ?? null }
            state.recordable = { status: 'PAGE_FORKED', ...version, projection_sha256: projection.sha256, fork: state.notion_fork }
            persist()
            await notice({ status: 'RECORDABLE_PAGE_FORKED', notion_fork: state.notion_fork, next_action: forkNextAction(state.notion_fork) })
          } else if (existing?.status === 'DELIVERED' && existing.page_id && existing.readback_at) {
            // 同版頁已由前一輪或人工 staged 交過：不重讀、不重寫；正式採用時仍逐 block 重讀。
            delivered(existing, true)
          } else {
            let client = null
            try {
              client = await notionClient()
              delivered(await syncRecordingNotion({ client, episode: ep, projection, prior: existing, save: async value => atomic(receiptPath, value) }), false)
            } catch (error) {
              state.recordable = { status: 'NOTION_FAILED', ...version, projection_sha256: projection.sha256, error: error.message }; persist()
            } finally { client?.close() }
            if (state.recordable?.status === 'DELIVERED') await notice({ status: 'RECORDABLE_DELIVERED', recordable: state.recordable })
          }
        }
      }
      // research-claude 必須 exact 採用 Claude 原文：由程式逐 byte 複製進 proposal，
      // 不交給 Codex 手抄（EP57 Codex 先跑 --subject 撞 SUPPORT_MISSING 就退件）。
      if (fingerprint(root, `${ep}/research-claude.md`) === null) {
        const target = safeFile(root, `${proposalDir}/research-claude.md`), temp = `${target}.${process.pid}.tmp`
        fs.copyFileSync(claudeMemo, temp); fs.renameSync(temp, target)
      }
      const b = path.join(jobDir, `codex-${n}.md`)
      atomic(b, `${reviewPromptWithBoundMethods(root, ep, reviewShared)}\n你是Codex跨模型獨立反證與整合驗收者。${scopeNote}${scope.mode === 'diff' && scope.facts.length ? `ACCEPT的JSON另加changed_facts_verified:[{token,evidence}]，逐一涵蓋diff列出的每個事實敏感字串（${scope.facts.join('、')}），evidence寫研究包出處或為何不需出處；缺任一個，程式視同未驗、不進下一步。` : ''}先讀當輪 ${roundDir}/snapshot/ 的 broadcast-script.md、title-and-description.md、research-pack.md${fridayEvents ? `、${ep}/event-review-verdicts.json、${ep}/event-forward-register.json` : ''} 與 ${claudeMemo}；workflow、兩份 brief 只讀到能確認 gate 與來源邊界的段落，不要把整個研究包重抄進 transcript。優先核對 Claude memo 提到的問題、事件檔與公開稿是否同版、交易事實、數字與失效條件；不要重抓行情。若內容需修訂，不改稿，在${codexReview}寫verdict=REJECT和具體issues；由${authorName}整合。若內容接受，缺少的${SUPPORT.filter(name => name !== 'research-claude.md').join('、')}只可放${root}/${proposalDir}/，存在的canonical保留不重寫。research-claude若缺，程式已把Claude原文exact複製到proposal，你不得改寫或刪除，你只寫research-codex；debate保留双方原文與採用理由，thesis對當期主張作確認，audience沿既有schema，rundown依實際稿估時間，無三分鐘硬上限。不得touch/偽造mtime。這不是重做研究brief，不動A/C。跑node tools/run-podcast-delivery-job.mjs --subject ${ep} ${n}，取得實際proposal subject後，${codexReview}寫JSON {verdict:'ACCEPT',subject_sha256:'實算值',issues:[],reason:'具體理由至少30字'}；有未解問題就REJECT不可簽。`)
      fs.appendFileSync(b, `\n${depthReview}跨模型反證須獨立於Claude memo提出自己的最強反例；不能只複核memo與格式。\n`)
      fs.appendFileSync(b, '若 REJECT 真正缺本人才能回答的交易事實或主觀取捨，JSON 須另填 owner_question 為一個短問句，當輪立即交本人裁定；尤其公開投資判斷的兩種解讀互斥時，不得只把分歧埋在長篇 issues。已綁本集裁示不要重問，研究查證或主筆修稿能解決的事不要填。\n')
      if (!await exec('codex-review', '/bin/bash', [path.join(workspaceRoot, 'scripts/launch-codex.sh'), '--local', b], workspaceRoot)) throw Error('DELIVERY_CODEX_REVIEW_FAILED')
      // The writer guard is released during model review. If the author revised
      // staged inputs while Codex was reading, its verdict belongs to the old
      // snapshot, even when it says REJECT. Do not turn that stale verdict into
      // an editorial correction request for the new draft.
      if (!unchanged() || !snapshotUnchanged()) throw Error('DELIVERY_INPUT_CHANGED_DURING_REVIEW')
      if (!contextUnchanged()) throw Error('DELIVERY_REVIEW_CONTEXT_CHANGED')
      // A reviewer may correctly reject without creating an adoption proposal.
      // Report that decision before looking for support files that must not exist.
      let decision
      try { decision = json(codexReview) } catch { throw Error('DELIVERY_CODEX_REVIEW_INVALID') }
      if (decision?.verdict === 'REJECT') {
        if (!Array.isArray(decision.issues) || !decision.issues.length ||
          decision.issues.some(issue => typeof issue !== 'string' || !issue.trim())) throw Error('DELIVERY_CODEX_REVIEW_INVALID')
        state.review_issues = decision.issues
        state.owner_question = ownerQuestion(decision)
        closeRound('REJECT', decision.issues)
        state.awaiting_revision = true
        throw Error(`DELIVERY_CODEX_REJECTED ${decision.issues.join('；')}`)
      }
      if (decision?.verdict !== 'ACCEPT') throw Error('DELIVERY_CODEX_REVIEW_INVALID')
      const proposal = deliveryProposal(root, ep, proposalDir)
      if (proposal['research-claude.md'].before === null && proposal['research-claude.md'].after !== sha(fs.readFileSync(claudeMemo))) throw Error('DELIVERY_CLAUDE_MEMO_NOT_EXACT')
      const subject = digest({ inputs, proposal })
      if (!signed(codexReview, subject, ep, safeFile(root, voiceScriptPath), voiceCandidateFile)) throw Error('DELIVERY_CODEX_REVIEW_INVALID')
      if (scope.mode === 'diff') {
        const missing = verifiedFacts(decision, scope.facts)
        if (missing.length) throw Error(`DELIVERY_DIFF_FACTS_UNVERIFIED ${missing.join('、')}`)
      }
      const c = path.join(jobDir, `confirm-${n}.md`)
      // This is a reconciliation read, not a third independent first read.
      // The first Claude has read the full method files and Codex has checked
      // relevant clauses. The final session reconciles their evidence, opening
      // only additional clauses needed to resolve a concrete dispute.
      const finalShared = `本集${ep}最後互讀。工作根${root}。先讀${claudeMemo}與${codexReview}兩方原文、${reviewContext.path}，再讀${roundDir}/snapshot/三份當輪快照（research-pack.md、broadcast-script.md、title-and-description.md）及${root}/${proposalDir}缺件補齊；審查只能以快照為稿件版本，勿改讀可能在互審期間變動的staged檔。研究原brief=${ep}/cowork/brief.research.json、寫稿原brief=${ep}/cowork/brief.writing.json；來源有爭議才定點開原brief及role→path原件。前輪Claude已完整讀過cowork-workflow.md、editorial-method.md，Codex已定點核對；本輪只在具體規範分歧時定點讀相應章節，不重抄全文，未讀過的條文不可假稱已核對。凍結原料、canonical、Cowork整個目錄、圖卡、registry、tools、排程；不得改稿、持倉、Notion或發布。只在${jobDir}寫本輪判定。執行器每次模型呼叫最多${Math.ceil(MODEL_TIMEOUT_MS / 60_000)}分鐘，先交可驗結論，缺證據就REJECT，不以格式PASS代替實質判斷。${fridayOutlookReview}${fridayEvents ? '' : `本集slot_type=${contract.slotType}，週五事件檔N/A（見${path.relative(root, stateFile)}的event_files），不得以缺檔退件。`}`
      atomic(c, `${reviewPromptWithBoundMethods(root, ep, `${finalShared}${authorAsideReview}`)}\n${scopeNote}核對Codex是否解決${claudeMemo}的反證，含你本人memo是否exact採用；逐一核對 Codex 自己新增的反例，不只看支持檔。不得更改支持檔或稿件。只在${claudeReview}寫JSON：{verdict:'ACCEPT'或'REJECT',subject_sha256:'${subject}',issues:[],reason:'至少30字的實質判斷'}。有分歧則REJECT，不簽不存在的審查。`)
      fs.appendFileSync(c, `\n${depthReview}最後確認Codex對產業與公司層反證已有實質回答，不能只以support檔齊全簽收。\n`)
      fs.appendFileSync(c, '若 REJECT 真正缺本人才能回答的交易事實或主觀取捨，JSON 須另填 owner_question 為一個短問句，當輪立即交本人裁定；尤其公開投資判斷的兩種解讀互斥時，不得只把分歧埋在長篇 issues。已綁本集裁示不要重問，研究查證或主筆修稿能解決的事不要填。\n')
      if (!await exec('claude-final-review', '/bin/bash', [path.join(workspaceRoot, 'scripts/launch-claude.sh'), '--local', c], workspaceRoot, { ...process.env, ...CLAUDE_MODEL_ENV, CLAUDE_LOCAL_OUTPUT_FORMAT: 'json' })) throw Error('DELIVERY_FINAL_REVIEW_FAILED')
      if (!contextUnchanged()) throw Error('DELIVERY_REVIEW_CONTEXT_CHANGED')
      let finalDecision
      try { finalDecision = json(claudeReview) } catch { throw Error('DELIVERY_FINAL_REVIEW_INVALID') }
      if (finalDecision?.verdict === 'REJECT') {
        if (!Array.isArray(finalDecision.issues) || !finalDecision.issues.length ||
          finalDecision.issues.some(issue => typeof issue !== 'string' || !issue.trim())) throw Error('DELIVERY_FINAL_REVIEW_INVALID')
        state.review_issues = finalDecision.issues
        state.owner_question = ownerQuestion(finalDecision)
        closeRound('REJECT', finalDecision.issues)
        state.awaiting_revision = true
        throw Error(`DELIVERY_CLAUDE_REJECTED ${finalDecision.issues.join('；')}`)
      }
      if (!unchanged() || !snapshotUnchanged() || digest({ inputs, proposal: deliveryProposal(root, ep, proposalDir) }) !== subject) throw Error('DELIVERY_REVIEW_OR_SOURCE_DRIFT')
      if (!signed(claudeReview, subject, ep, safeFile(root, voiceScriptPath), voiceCandidateFile)) throw Error('DELIVERY_FINAL_REVIEW_INVALID')
      // Don't mutate any required input when filling the canonical recording set.
      for (const [name, item] of Object.entries(proposal)) if (`${ep}/${name}` in inputs && inputs[`${ep}/${name}`] !== item.after) throw Error(`DELIVERY_BOUND_CANONICAL ${name}`)
      state.accepted = { subject, proposal, reviews: [path.relative(root, codexReview), path.relative(root, claudeReview)], reviewer_context: reviewContext, snapshot,
        ...(voiceCandidateReceipt ? { voice_candidates: voiceCandidateReceipt } : {}),
        review_mode: 'post-writing-mutual-review', review_scope: scope, review_roles: reviewRoles, claude_memo: path.relative(root,claudeMemo), model_steps: structuredClone(state.steps) }
      state.accepted_sha256 = digest(state.accepted)
      closeRound('ACCEPT', [])
      state.status = 'ADOPTING'; persist()
    }
    if (!guard) {
      try { guard = acquire({ podcastDirArg: root, episodeArg: ep }) }
      catch (error) {
        if (!error.message.includes('BUSY')) throw error
        state.status = 'WAITING_COWORK'; persist(); return state
      }
    }
    if (inspect({ podcastDir: root, episodeArg: ep, now }).state !== 'SELF_REVIEWED_DRAFT') throw Error('DELIVERY_SELF_REVIEW_CHANGED')
    const acceptedScriptPath = scriptSnapshotPath(state.accepted.snapshot)
    const needsVoiceLedger = Number(ep.slice(2)) >= 59
    const acceptedCandidateFile = state.accepted.voice_candidates && { file: safeFile(root, state.accepted.voice_candidates.path), sha256: state.accepted.voice_candidates.sha256 }
    if (!unchanged() || state.accepted_sha256 !== digest(state.accepted) || digest({ inputs, proposal: state.accepted.proposal }) !== state.accepted.subject || (needsVoiceLedger && (!acceptedScriptPath || !acceptedCandidateFile)) || !state.accepted.reviews.every(p => signed(safeFile(root, p), state.accepted.subject, ep, acceptedScriptPath && safeFile(root, acceptedScriptPath), acceptedCandidateFile)) || (state.accepted.reviewer_context && fingerprint(root, state.accepted.reviewer_context.path) !== state.accepted.reviewer_context.sha256) || Object.entries(state.accepted.snapshot ?? {}).some(([file, hash]) => fingerprint(root, file) !== hash)) throw Error('DELIVERY_ACCEPTANCE_DRIFT')
    adoptDelivery(root, ep, state.accepted.proposal)
    state.status = 'CHECKING_RECORDING'; persist()
    if (!await exec('recording-ready', process.execPath, [path.join(root, 'tools/check-recording-ready.mjs'), ep, '--podcast-dir', root])) {
      state.status = 'RECORDING_REPAIR_REQUIRED'; persist()
      note(`錄前驗收未過；稿件未宣稱可錄。請Code讀 ${path.relative(root, jobDir)}/attempt-${state.attempts}.log 補實際缺件；不可偽造mtime、研究或放寬gate。`)
      return state
    }
    if (!unchanged()) throw Error('DELIVERY_INPUT_CHANGED_AFTER_GATE')
    adoptDelivery(root, ep, state.accepted.proposal) // read/check-only for an unchanged adopted set
    const script = fs.readFileSync(path.join(root, ep, 'draft.md'), 'utf8')
    const title = fs.readFileSync(path.join(root, ep, 'title-and-description.md'), 'utf8')
    const projection = recordingProjection(script, title)
    // An urgent staged sync may have created and read back the same page before
    // formal acceptance. Reuse its durable intent; syncRecordingNotion still
    // re-reads every live block and rejects owner edits or source drift.
    const stagedNotionPath = safeFile(root, `${ep}/cowork/staged-notion-sync.json`)
    if (!state.notion && fs.existsSync(stagedNotionPath)) {
      const priorNotion = json(stagedNotionPath)
      if (priorNotion.episode !== ep || priorNotion.projection_sha256 !== projection.sha256 ||
          priorNotion.status !== 'DELIVERED' || !priorNotion.page_id || !priorNotion.readback_at) {
        // F2：本人手上的頁停在較早版本時要有明確訊號；落後的是我們的交付時序，不是主持人。
        if (priorNotion.projection_sha256 && priorNotion.projection_sha256 !== projection.sha256) {
          state.notion_fork = forkSignal(priorNotion, projection, 'formal-adoption')
          state.next_action = forkNextAction(state.notion_fork)
          persist()
        }
        throw Error('NOTION_STAGED_RECEIPT_MISMATCH')
      }
      state.notion = priorNotion
      state.notion_recovered_from = {
        path: path.relative(root, stagedNotionPath), sha256: fingerprint(root, path.relative(root, stagedNotionPath)),
      }
      persist()
    }
    state.status = 'NOTION_PENDING'; persist()
    const client = await notionClient()
    try {
      state.notion = await syncRecordingNotion({ client, episode: ep, projection, prior: state.notion, save: async value => { state.notion = value; persist() } })
    } finally { client.close() }
    if (!unchanged()) throw Error('DELIVERY_SOURCE_CHANGED_DURING_NOTION')
    adoptDelivery(root, ep, state.accepted.proposal)
    // This is the single recording link for this exact accepted manuscript.
    // A staged page may exist earlier, but it never receives this final witness.
    state.recording_version = {
      url: state.notion.page_url, page_id: state.notion.page_id,
      script_sha256: sha(script), title_sha256: sha(title),
      projection_sha256: projection.sha256,
      readback_sha256: state.notion.readback_sha256,
      readback_at: state.notion.readback_at,
      layout_version: state.notion.layout_version ?? 1,
    }
    persist()
    const receiptRelative = `${ep}/cowork/delivery-receipt.json`
    const previousReceipt = fingerprint(root, receiptRelative)
    if (previousReceipt !== null && ![state.delivery_receipt_sha256, state.pending_receipt_sha256].includes(previousReceipt)) throw Error('DELIVERY_RECEIPT_OWNER_EDIT_PRESERVED')
    const receipt = { episode: ep, checked_at: state.notion.readback_at, status: 'recording_ready', integrator: 'Codex',
      independent_review: localAuthor ? state.accepted.reviews.filter(p => p.includes('codex-review-')) : state.accepted.reviews,
      second_read: localAuthor ? state.accepted.reviews.filter(p => p.includes('claude-final-')) : [],
      review_roles: reviewRoles, script_sha256: sha(script), title_sha256: sha(title),
      research_sha256: fingerprint(root, `${ep}/cowork/staged/research-pack.md`),
      checks: { writing_check: 'PASS', recording_ready: 'READY', consumer_status: 'SELF_REVIEWED_DRAFT', notion_full_script_equal: true, notion_blocks: state.notion.managed_ids.length },
      notion: { page_id: state.notion.page_id, url: state.notion.page_url, status: 'content_readback_verified' },
      recording_version: state.recording_version,
      delivery_job: path.relative(root,stateFile), limits: ['圖卡與發布另驗；此回執不宣稱自然排程已驗或Notion狀態欄已改。'] }
    const receiptText = JSON.stringify(receipt,null,2) + '\n'
    // Persist planned bytes first so an interrupted atomic receipt write can resume.
    state.pending_receipt_sha256 = sha(receiptText); persist()
    atomic(safeFile(root,receiptRelative), receiptText)
    state.delivery_receipt_sha256 = state.pending_receipt_sha256; delete state.pending_receipt_sha256
    // A prior repair error is historical context in the attempt log, not the
    // result of this successful run. Leaving it on a DELIVERED receipt makes
    // dashboards report a false failure after recovery.
    delete state.error
    delete state.next_action
    delete state.notion_fork
    state.status = 'DELIVERED'; state.completed_at = new Date().toISOString(); persist()
    note(`唯一錄音版（${projection.sha256.slice(0, 12)}）：${state.notion.page_url}\npage_id: ${state.notion.page_id}\ndraft source: ${ep}/cowork/staged/broadcast-script.md SHA256 ${sha(script)}\ntitle source: ${ep}/cowork/staged/title-and-description.md SHA256 ${sha(title)}\nreadback_at: ${state.notion.readback_at}\n受管理block IDs與內容識別：${path.relative(root, stateFile)} recording_version；共${state.notion.managed_ids.length} blocks。錄前驗收通過，圖卡與公開發布另驗。`)
    return state
  } catch (error) {
    if (!state) throw error
    if (error.message === 'DELIVERY_CHILD_PROCESS_ALIVE') {
      state.status = 'REVIEW_PROCESS_WAITING'
      state.error = error.message
      state.next_action = '前輪 reviewer 子程序仍存活；不啟動第二個模型。待整個 process group 消失後由下一個 tick 接續。'
      persist()
      return state
    }
    const reviewerFailure = !state.accepted && !state.awaiting_revision &&
      (REVIEW_EXECUTION_FAILURES.has(error.message) || error.message === 'DELIVERY_INPUT_CHANGED_DURING_REVIEW' || error.message.startsWith('DELIVERY_SUPPORT_MISSING '))
    state.status = state.accepted ? 'DELIVERY_REPAIR_REQUIRED'
      : reviewerFailure ? (state.attempts >= 2 ? 'REPAIR_REQUIRED' : 'REVIEW_RETRY_REQUIRED')
        : 'WRITING_REVIEW_REQUIRED'
    state.error = error.message
    if (!state.accepted && state.attempts >= 2) {
      const topIssue = state.review_issues?.find(issue => typeof issue === 'string' && issue.trim())
      state.next_action = `${recordableLead()}${topIssue ? `錄前最先處理：${topIssue}。` : ''}${REVIEW_BUDGET_ACTION}`
    }
    else if (reviewerFailure) state.next_action = `${recordableLead()}互審程序未交有效裁決，稿件暫不退修；下一次排程以同版來源重試互審，不叫主筆改稿。`
    else if (!state.accepted && recordableLead()) state.next_action = `${recordableLead()}${authorName}依互審 issues 修正後重簽當版自審；新版以差異重審，程式下一個 tick 自動接手。`
    // 已採用版本沒有待答問題；舊輪的問句不能蓋掉交付層的具體訊號（例如 F2 分叉）。
    if (state.owner_question && !state.accepted) state.next_action = `請本人回答：${state.owner_question}。${state.attempts >= 2 ? REVIEW_BUDGET_ACTION : `由${authorName}依答案整合後重簽當版自審。`}`
    persist()
    note(reviewerFailure
      ? `互審執行失敗：${error.message}。看 ${path.relative(root, jobDir)} 當輪 log；這不是稿件反證，不要求${authorName}改稿。${state.next_action ?? ''}`
      : `Code交付待修：${error.message}。${state.owner_question && !state.accepted ? `請本人回答：${state.owner_question}。` : ''}${state.notion_fork ? state.next_action : ''}看 ${path.relative(root, jobDir)} 當輪原文反證與log。稿件需改時由${authorName}整合、重簽當版自審；同版不重抓原料。${state.attempts >= 2 && !state.notion_fork ? state.next_action : ''}`)
    return state
  } finally {
    if (guard) {
      release({ podcastDirArg: root, episodeArg: ep, token: guard.token })
      reconcile({ podcastDir: root, episode: ep, trigger: 'guard-release' })
    }
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv[2] === '--subject' && /^ep\d+$/u.test(process.argv[3] ?? '') && /^[12]$/u.test(process.argv[4] ?? '') && process.argv.length === 5) {
      console.log(deliverySubject(ROOT, process.argv[3], process.argv[4]))
    } else {
      if (process.argv.slice(2).some(a => !['--check', '--repair'].includes(a))) throw Error('只接受 --check 或 --repair')
      const options = { check: process.argv.includes('--check'), repair: process.argv.includes('--repair') }
      // 會叫模型的執行（含人工 --repair）與排程 tick 共用同一把 OS lock；--check 唯讀不拿。
      // 人工執行也走排程同一個通知入口（去重共用 state）；--check 唯讀，不送通知也不寫通知 state。
      const locked = options.check ? { busy: false, value: await runDeliveryJob(options) } : await withProductionLock(ROOT, () => runAndNotify({
        podcastDir: ROOT, lane: 'delivery', run: () => runDeliveryJob(options), episodeHint: episodeHintFromRegistry(ROOT),
        log: n => { if (n.action !== 'ignored') console.error(JSON.stringify({ lane: 'delivery-notify', ...n })) } }))
      if (locked.busy) {
        console.log(JSON.stringify({ status: 'PRODUCTION_LOCK_BUSY', lock: locked.lock, holder_pid: locked.holder, next_action: '排程或另一個 delivery 正在跑；本次未叫任何模型。確認持有程序結束後再跑，不按年齡搶鎖。' }, null, 2))
        process.exitCode = 75
      } else {
        const result = locked.value
        console.log(JSON.stringify(result, null, 2))
        if (/REPAIR_REQUIRED|REVIEW_REQUIRED|PROCESS_WAITING|DRIFT|BLOCKED/u.test(result.status)) process.exitCode = 1
      }
    }
  } catch (error) { console.error(`DELIVERY_BLOCKED ${error.message}`); process.exitCode = 2 }
}
