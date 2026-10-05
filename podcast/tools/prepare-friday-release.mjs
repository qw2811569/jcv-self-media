#!/usr/bin/env node
import { q1TrialEpisode, validateQ1TrialProfiles } from './lib/q1-rule-trial.mjs'
// Generic Friday release producer (EP60+). The card model renders a *draft*
// projection only; this deterministic step is the single writer of
// frozen-calls.json, forecast-contracts.json and (through
// freeze-published-calls.mjs) published-calls.json. It runs only after both
// reviewers accepted the exact draft bytes (so a rejected first round leaves
// nothing canonical and the second round can redraw), and before both sign
// read-only attestations of the promoted result. It never publishes and never
// sets published_at. EP58 keeps its one-time prepare-ep58-friday-release.mjs.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { buildManifest, loadEpisodeContract } from './lib/episode-contract.mjs'
import { checkResearchMainlineStrategyState } from './check-research-mainline-strategy.mjs'
import { validateHybridQuadrantSelection } from './lib/hybrid-quadrant-selection.mjs'
import { resolveResearchMainlineEntry } from './lib/friday-selection-authority.mjs'
import { scopedCardRegistrySha } from './lib/card-registry-source.mjs'
import { expectedResearchMainlinePolicyEntry, loadResearchMainlinePolicyLineage } from './lib/research-mainline-lineage.mjs'
import { isResearchMainlineTradingDay, parseResearchMainlineTradingCalendar,
  resolveResearchMainlineExecutionWindow } from './lib/research-mainline-strategy.mjs'
import { DRAFT_MARKER, FIRST_GENERIC_RELEASE_EPISODE, RELEASE_RECEIPT, releaseMarker } from './lib/friday-release-markers.mjs'

export { FIRST_GENERIC_RELEASE_EPISODE, RELEASE_RECEIPT }

export const DRAFT_PROJECTION_SCHEMA = 'friday-draft-roster-projection-v1'
export const DRAFT_ACCEPTANCE_SCHEMA = 'friday-draft-acceptance-v1'
const FROZEN_STATUS = 'FROZEN — 尚未對外發布'
const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const shaBytes = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex')
const shaFile = (file) => shaBytes(fs.readFileSync(file))
const jsonBytes = (value) => `${JSON.stringify(value, null, 2)}\n`
class ReleaseBlocked extends Error {}
const insist = (condition, message) => { if (!condition) throw new ReleaseBlocked(message) }
function regularFile(file) {
  try { const stat = fs.lstatSync(file); return stat.isFile() && !stat.isSymbolicLink() && stat.size > 0 }
  catch { return false }
}
function readJson(file, label) {
  insist(regularFile(file), `缺 ${label}`)
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) }
  catch (error) { throw new ReleaseBlocked(`${label} 無法解析：${error.message}`) }
}
function nextDate(value) {
  const date = new Date(`${value}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + 1)
  return date.toISOString().slice(0, 10)
}

// The renderer's card-data/contracts are one assertion, not independent date
// evidence. Recompute the week from the formal policy and official TWSE bytes.
export function validateForecastWindow({ selectionDate, policy, calendarBytes, card, contracts, calls, html }) {
  const calendar = parseResearchMainlineTradingCalendar(calendarBytes)
  const expected = resolveResearchMainlineExecutionWindow({ selectionDate,
    entryTiming: policy.cadence.execution_timing, exitRule: policy.calendar_contract.exit_rule, calendar })
  const start = expected.entry_date
  const end = expected.exit_date
  const dates = []
  for (let date = start; date <= end; date = nextDate(date)) {
    if (isResearchMainlineTradingDay(calendar, date)) dates.push(date)
  }
  insist(card.dates?.prediction_start === start && card.dates?.prediction_end === end,
    `card-data 預測窗不是官方日曆重算的 ${start}–${end}`)
  insist(isDeepStrictEqual(card.dates?.prediction_sessions, dates),
    `card-data prediction_sessions 不是官方日曆重算的 ${dates.join('、')}`)
  const calendarKey = `research-mainline-trading-calendar-${selectionDate}.json`
  insist(card.generated_from?.[calendarKey] === shaBytes(calendarBytes),
    `card-data.generated_from 缺當集官方日曆 ${calendarKey} 的 exact SHA`)
  insist(contracts.window?.start === start && contracts.window?.end === end,
    `draft contracts window 不是官方日曆重算的 ${start}–${end}`)
  for (const row of calls) {
    insist(row.window?.start === start && row.window?.end === end,
      `${row.call_id} window 不是官方日曆重算的 ${start}–${end}`)
  }
  for (const closed of expected.skipped_closed_dates) {
    insist(card.dates?.prediction_calendar_note?.includes(closed),
      `card-data prediction_calendar_note 未交代 ${closed} 休市`)
  }
  const coverWeek = (html.match(/class="cover-week"[^>]*>\s*下週＝\s*<span class="range">([^<]+)<\/span>/u)?.[1] ?? '').trim()
  const isoWindow = coverWeek.match(/^(\d{4}-\d{2}-\d{2})(?:\s*\([^()]*\))?\s*[–—-]\s*(\d{4}-\d{2}-\d{2})(?:\s*\([^()]*\))?$/u)
  const compactWindow = coverWeek.match(/^(\d{1,2})\/(\d{1,2})\s*[–—-]\s*(\d{1,2})\/(\d{1,2})$/u)
  const matchesIso = isoWindow?.[1] === start && isoWindow?.[2] === end
  const matchesCompact = compactWindow && Number(compactWindow[1]) === Number(start.slice(5, 7))
    && Number(compactWindow[2]) === Number(start.slice(8, 10))
    && Number(compactWindow[3]) === Number(end.slice(5, 7))
    && Number(compactWindow[4]) === Number(end.slice(8, 10))
  insist(matchesIso || matchesCompact,
    `卡面「下週＝」不是官方日曆重算的 ${start}–${end}`)
  return { start, end, sessions: dates, skipped_closed_dates: expected.skipped_closed_dates }
}
const taipeiDate = (date) => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(date)

// Everything an EP60+ Friday release is derived from. Paths are
// podcast-relative so receipts are comparable across checkouts.
function releasePaths(root, episodeArg) {
  const contract = loadEpisodeContract({ podcastDir: root, episodeArg })
  insist(contract.slotType === 'fri', `${episodeArg} 不是週五集`)
  insist(contract.episode >= FIRST_GENERIC_RELEASE_EPISODE,
    `${episodeArg} 早於 EP${FIRST_GENERIC_RELEASE_EPISODE}；EP58 走 prepare-ep58-friday-release.mjs，不回頭改舊集`)
  const htmlRel = buildManifest(contract).artifacts.friday_carousel?.source_html
  insist(typeof htmlRel === 'string' && htmlRel.endsWith('.html'), 'episode contract 缺 friday_carousel.source_html')
  const epDir = path.join(root, episodeArg)
  const cardDir = path.dirname(path.join(epDir, htmlRel))
  return {
    contract, epDir, htmlRel,
    html: path.join(epDir, htmlRel),
    card: path.join(cardDir, 'card-data.json'),
    projection: path.join(cardDir, 'draft-roster-projection.json'),
    scan: path.join(epDir, 'biaotai-scan.json'),
    finalization: path.join(epDir, 'selection-finalization.json'),
    frozen: path.join(epDir, 'frozen-calls.json'),
    forecast: path.join(epDir, 'forecast-contracts.json'),
    published: path.join(epDir, 'published-calls.json'),
    issuance: path.join(epDir, 'selection-validation-issuance.json'),
    receipt: path.join(root, 'data/card-jobs', episodeArg, RELEASE_RECEIPT),
  }
}

// The projection must be the exact output of this episode's render: same
// episode, same draft render run as card-data/HTML, same scanner bytes, and a
// roster that is the hybrid authority's exact projection. Anything else is a
// guess and blocks.
export function validateDraftProjection({ root, episodeArg, paths, projection, card, html }) {
  const EP = episodeArg.toUpperCase()
  insist(projection.schema_version === DRAFT_PROJECTION_SCHEMA
    || projection.schema_version === `${episodeArg}-draft-roster-projection-v1`,
  `draft projection schema=${projection.schema_version ?? '(none)'}；須為 ${DRAFT_PROJECTION_SCHEMA}（沿用前集 renderer 的前集 schema 不收）`)
  insist(projection.episode === EP, `draft projection episode=${projection.episode}，不是 ${EP}`)
  const roster = projection.draft_roster
  const contracts = projection.draft_contracts
  insist(roster && typeof roster === 'object' && contracts && typeof contracts === 'object', 'draft projection 缺 draft_roster／draft_contracts')
  insist(roster.episode === EP && contracts.episode === EP, 'draft roster／contracts episode 不符')
  insist(roster.canonical_frozen_calls === null, 'draft roster 宣稱已有 canonical frozen calls')
  insist(contracts.schema_version === 'forecast-contracts-v2', `draft contracts schema=${contracts.schema_version}`)
  insist(typeof contracts.note === 'string' && contracts.note.startsWith('DRAFT'), 'draft contracts note 必須以 DRAFT 開頭標明草稿')
  insist(card.episode === EP && card.draft === true && card.canonical_frozen_calls_sha256 === null, 'card-data 不是本集未升格草稿')
  insist(html.split(DRAFT_MARKER).length === 2, 'HTML 根節點草稿標記不是剛好一次（已升格或結構漂移）')
  // One render run wrote all three files.
  const drafted = projection.drafted_at
  insist(typeof drafted === 'string' && !Number.isNaN(Date.parse(drafted)), 'draft projection 缺 drafted_at')
  insist(roster.drafted_at === drafted && contracts.drafted_at === drafted && card.dates?.drafted_at === drafted,
    'projection／roster／contracts／card-data 的 drafted_at 不是同一次出卡')
  insist(html.includes(`data-drafted-at="${drafted.slice(0, 10)}"`), 'HTML data-drafted-at 與 projection 不是同一次出卡')
  // Exact scanner / finalization identity.
  const scanBytes = fs.readFileSync(paths.scan)
  insist(roster.roster_source?.path === `${episodeArg}/biaotai-scan.json`
    && roster.roster_source?.sha256 === shaBytes(scanBytes), 'draft roster 綁的 scanner bytes 不是本集當版')
  const scan = JSON.parse(scanBytes)
  const finalization = readJson(paths.finalization, 'selection-finalization.json')
  insist(finalization.episode === episodeArg && finalization.scan_sha256 === shaBytes(scanBytes), 'finalization 未綁本集當版 scan')
  const trial = q1TrialEpisode(episodeArg)
  if (!trial) {
    const state = checkResearchMainlineStrategyState(root, episodeArg)
    insist(state?.ok !== false, 'research mainline state 未通過')
  }
  const hybrid = validateHybridQuadrantSelection({ podcastDir: root, episodeDir: paths.epDir, cardData: card, scan, finalization })
  // Q1 authority must match the indexed formal record, not a loose file.
  const index = trial ? null : readJson(path.join(root, 'data/strategy-evaluation/research-mainline-shadow-index.json'), 'research-mainline index')
  const entry = trial ? null : resolveResearchMainlineEntry({ episode: episodeArg, index })
  const calls = roster.calls
  insist(Array.isArray(calls), 'draft roster 缺 calls')
  if (!trial && paths.contract.episode >= FIRST_GENERIC_RELEASE_EPISODE) {
    const selectionDate = paths.contract.registry.air_date
    insist(entry?.selection_date === selectionDate, 'research-mainline index 選股日與本集 air_date 不同')
    const lineage = loadResearchMainlinePolicyLineage({ podcastDir: root, activeRef: index.active_policy_ref })
    const effective = expectedResearchMainlinePolicyEntry(lineage, { episode: episodeArg, selection_date: selectionDate })
    insist(isDeepStrictEqual(card.hybrid_selection_authority?.q1?.policy_ref, effective.ref),
      '卡片 Q1 policy 不是本集生效版本')
    const calendarRel = `${episodeArg}/research-mainline-trading-calendar-${selectionDate}.json`
    const calendarFile = path.join(root, calendarRel)
    insist(regularFile(calendarFile), `缺當集官方日曆 ${calendarRel}`)
    const calendarBytes = fs.readFileSync(calendarFile)
    const forecastWindow = validateForecastWindow({ selectionDate, policy: effective.policy, calendarBytes, card,
      contracts, calls, html })
    if (entry.issuance_ref) {
      const issuance = readJson(path.join(root, entry.issuance_ref.path), 'research-mainline issuance')
      insist(shaFile(path.join(root, entry.issuance_ref.path)) === entry.issuance_ref.sha256,
        'research-mainline issuance 與 index SHA 不同')
      const refs = issuance.source_refs?.filter(ref => ref.role === 'CALENDAR') ?? []
      insist(refs.length === 1 && refs[0].path === calendarRel && refs[0].sha256 === shaBytes(calendarBytes),
        '正式 issuance 綁定的官方日曆與圖卡預測窗來源不同')
      insist(issuance.execution?.entry_date === forecastWindow.start
        && issuance.execution?.exit_date === forecastWindow.end,
      '正式 issuance 的進出場日期與圖卡預測窗不同')
    }
  }
  if (trial) {
    insist(hybrid.q1_authority === 'rule_trial', 'EP62+ Q1 必須由 trial scanner 授權')
    validateQ1TrialProfiles(contracts, hybrid.q1_stock_ids)
    const selectionDate = paths.contract.registry.air_date
    const calendarRel = `${episodeArg}/research-mainline-trading-calendar-${selectionDate}.json`
    insist(regularFile(path.join(root, calendarRel)), `缺當集官方日曆 ${calendarRel}`)
    validateForecastWindow({ selectionDate,
      policy: { cadence: { execution_timing: 'FIRST_TRADING_DAY_OPEN' },
        calendar_contract: { exit_rule: 'LAST_TWSE_TRADING_DAY_OF_WEEK_CLOSE' } },
      calendarBytes: fs.readFileSync(path.join(root, calendarRel)), card, contracts, calls, html })
  } else {
    const q1 = roster.q1_research_issuance ?? {}
    insist(q1.release_blocker === null, 'Q1 有 release blocker')
    insist(q1.state !== 'UNISSUED', 'Q1 尚未發行也未正式結算；等正式 issuance 或截止後 MISSED 結算')
    insist(q1.state === card.q1_research_issuance?.state, 'Q1 projection／card-data 狀態不同')
    insist(hybrid.q1_authority === (entry?.issuance_ref ? 'issuance' : 'process_settlement'), 'Q1 授權模式與 index 登記不符')
  }
  insist(isDeepStrictEqual(roster.hybrid_selection_authority, card.hybrid_selection_authority), 'hybrid authority projection／card-data 不同')
  // Roster = authority's exact ranking, in order, with quadrant and ids derived from it.
  const quadrantOf = new Map(Object.entries(hybrid.roster)
    .flatMap(([quadrant, codes]) => codes.map((code) => [String(code), Number(quadrant.slice(1))])))
  insist(isDeepStrictEqual(calls.map((row) => String(row.code)), hybrid.ranking_codes.map(String)), 'draft roster 名單／順序不是 hybrid authority exact ranking')
  insist(isDeepStrictEqual(card.ranking.map((row) => String(row.code)), hybrid.ranking_codes.map(String)), 'card-data ranking 不是 hybrid authority exact ranking')
  for (const row of calls) {
    insist(row.call_id === `${EP}-${row.code}`, `${row.code} call_id=${row.call_id}，須為 ${EP}-${row.code}`)
    insist(row.quadrant === quadrantOf.get(String(row.code)), `${row.call_id} quadrant 與 hybrid authority 不同`)
  }
  insist(Array.isArray(contracts.contracts)
    && isDeepStrictEqual(contracts.contracts.map((row) => row.call_id), calls.map((row) => row.call_id)), 'draft contracts 與 roster 不是同一母體同一順序')
  for (const [i, row] of contracts.contracts.entries()) {
    insist(row.contract_profile === calls[i].contract_profile, `${row.call_id} contract_profile 在 roster／contracts 不同`)
    insist(Object.hasOwn(contracts.profile_snapshots ?? {}, row.contract_profile), `${row.call_id} profile ${row.contract_profile} 無 snapshot`)
  }
  const window = { start: card.dates?.prediction_start, end: card.dates?.prediction_end }
  insist(/^\d{4}-\d{2}-\d{2}$/.test(window.start ?? '') && /^\d{4}-\d{2}-\d{2}$/.test(window.end ?? ''), 'card-data 缺預測窗')
  insist(contracts.window?.start === window.start && contracts.window?.end === window.end, 'draft contracts window 與 card-data 預測窗不同')
  for (const row of calls) {
    insist(row.window?.start === window.start && row.window?.end === window.end, `${row.call_id} window 與 card-data 預測窗不同`)
  }
  return { roster, contracts, window, hybrid }
}

function releaseFiles(roster, contracts, nowIso) {
  const frozen = structuredClone(roster)
  frozen.status = FROZEN_STATUS
  frozen.issued = nowIso
  delete frozen.drafted_at
  delete frozen.canonical_frozen_calls
  delete frozen.canonical_frozen_calls_note
  const forecast = structuredClone(contracts)
  forecast.issued_at = nowIso
  delete forecast.drafted_at
  forecast.note = forecast.note.replace(/^DRAFT[:：][^。]*。/u, '')
  insist(!forecast.note.startsWith('DRAFT'), 'forecast contract note 仍是 DRAFT')
  return { frozen, forecast }
}

// Promotion may change exactly the release marker and these card-data leaves.
// Anything else in a "promoted" file means the reviewers never saw it.
const PROMOTED_CARD_LEAVES = ['canonical_frozen_calls_sha256', 'dates.issued_at', 'draft',
  'generated_from.forecast-contracts.json', 'generated_from.frozen-calls.json']
function leafDiff(a, b, prefix = '') {
  const plain = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
  if (!plain(a) || !plain(b)) return isDeepStrictEqual(a, b) ? [] : [prefix]
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()
    .flatMap((key) => leafDiff(a[key], b[key], prefix ? `${prefix}.${key}` : key))
}
export function htmlPromotionIssues(draftHtml, releaseHtml, issueDate) {
  const issues = []
  // Only the root marker may carry these attributes; a selector or script
  // reading them would let promotion change pixels the reviewers signed.
  for (const [attr, count] of [['data-draft', 1], ['data-release-ready', 1], ['data-issued-at', 0]]) {
    // data-drafted-at is a different attribute; match the exact name only.
    if ((draftHtml.match(new RegExp(`${attr}(?![\\w-])`, 'gu')) ?? []).length !== count) issues.push(`草稿 HTML 的 ${attr} 出現次數不是 ${count}`)
  }
  if (releaseHtml.split(releaseMarker(issueDate)).join(DRAFT_MARKER) !== draftHtml) issues.push('升格 HTML 與草稿的差異不只 release marker')
  return issues
}
export function cardPromotionIssues(draftCard, releaseCard) {
  const leaves = leafDiff(draftCard, releaseCard)
  return isDeepStrictEqual(leaves, PROMOTED_CARD_LEAVES) ? []
    : [`升格 card-data 差異欄位=${leaves.join(',')}；只允許 ${PROMOTED_CARD_LEAVES.join(',')}`]
}

function readReceipts(file) {
  if (!regularFile(file)) return []
  return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line))
}
function appendReceipt(file, entry) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.appendFileSync(file, `${JSON.stringify(entry)}\n`)
}
function hashes(paths) {
  const rel = (file) => path.relative(path.dirname(paths.epDir), file)
  return Object.fromEntries(['projection', 'card', 'html', 'scan', 'finalization', 'frozen', 'forecast', 'published']
    .map((key) => [rel(paths[key]), regularFile(paths[key]) ? shaFile(paths[key]) : null]))
}
// tmp + rename so a crash never leaves a truncated file. `create` uses link()
// so an existing target is never replaced.
function atomicWrite(file, bytes, { create = false } = {}) {
  const temporary = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`
  fs.writeFileSync(temporary, bytes, { flag: 'wx' })
  try {
    if (create) fs.linkSync(temporary, file)
    else fs.renameSync(temporary, file)
  } finally { fs.rmSync(temporary, { force: true }) }
}

const digestOf = (value) => shaBytes(JSON.stringify(value))
const SHA = /^[a-f0-9]{64}$/u
function singleLine(text, key) {
  const found = [...text.matchAll(new RegExp(`^${key}:\\s*(\\S+)\\s*$`, 'gmu'))]
  return found.length === 1 ? found[0][1] : null
}
function currentSha(root, relative) {
  const file = path.join(root, relative)
  return regularFile(file) ? shaFile(file) : null
}

// Both reviewers accepted these exact draft bytes before anything canonical
// exists. The runner writes the acceptance after checking the signatures;
// the producer re-verifies every claim it can recompute and never trusts the
// runner's summary alone. `promotable` lists files that may already carry
// this producer's planned bytes during a resumed promotion.
export function verifyDraftAcceptance({ root, episodeArg, paths, acceptance, promotable = new Set() }) {
  const rel = (file) => path.relative(root, file)
  const cardDirRel = path.relative(root, path.dirname(paths.card))
  insist(acceptance?.schema_version === DRAFT_ACCEPTANCE_SCHEMA, `draft acceptance schema 須為 ${DRAFT_ACCEPTANCE_SCHEMA}`)
  insist(acceptance.episode === episodeArg, 'draft acceptance 集號不符')
  insist(SHA.test(acceptance.subject ?? '') && digestOf(acceptance.output_sha256) === acceptance.subject, 'draft acceptance subject 不是其 output 清單的 digest')
  insist(SHA.test(acceptance.source_digest ?? '') && digestOf(acceptance.source_sha256) === acceptance.source_digest, 'draft acceptance source digest 不是其來源清單的 digest')
  const projectionMap = acceptance.draft_projection ?? {}
  insist(isDeepStrictEqual(Object.keys(projectionMap).sort(), [rel(paths.card), rel(paths.projection)].sort()), 'draft acceptance 的 projection 綁定不是 card-data＋draft-roster-projection')
  insist(SHA.test(acceptance.draft_projection_digest ?? '') && digestOf(projectionMap) === acceptance.draft_projection_digest, 'draft projection digest 與綁定清單不符')
  insist(currentSha(root, rel(paths.projection)) === projectionMap[rel(paths.projection)], 'draft-roster-projection.json 與雙方簽的草稿 bytes 不同')
  if (!promotable.has('card')) insist(currentSha(root, rel(paths.card)) === projectionMap[rel(paths.card)], 'card-data.json 與雙方簽的草稿 bytes 不同')
  // Exact pixels and HTML the reviewers looked at.
  const outputs = acceptance.output_sha256 ?? {}
  const carousel = buildManifest(paths.contract).artifacts.friday_carousel
  for (const file of Object.values(carousel)) insist(SHA.test(outputs[file] ?? ''), `draft acceptance 沒有綁 ${file}`)
  for (const [file, value] of Object.entries(outputs)) {
    if (file === paths.htmlRel && promotable.has('html')) continue
    insist(currentSha(paths.epDir, file) === value, `${file} 與雙方簽的草稿 bytes 不同`)
  }
  // Source identity. The producer's own outputs must be absent in what was
  // signed (nothing canonical before acceptance); every other plain file must
  // still be the signed bytes. The scoped research index projection is
  // runner-internal and is re-checked by the runner right before this step.
  const owned = new Set([rel(paths.frozen), rel(paths.forecast), rel(paths.published), rel(paths.receipt)])
  const sources = acceptance.source_sha256 ?? {}
  for (const key of owned) insist(Object.hasOwn(sources, key) && sources[key] === null, `雙方簽草稿時 ${key} 應不存在`)
  for (const [key, value] of Object.entries(sources)) {
    if (owned.has(key) || key === 'data/strategy-evaluation/research-mainline-shadow-index.json') continue
    if (key === `${cardDirRel}/card-data.json`) continue // bound through draft_projection above
    const actual = key === 'episode-registry.json' && regularFile(path.join(root, key)) && paths.contract.episode >= 59
      ? scopedCardRegistrySha(path.join(root, key), episodeArg) : currentSha(root, key)
    insist(actual === value, `來源 ${key} 在雙方簽草稿後換版；退回重畫，不升格`)
  }
  // Two independent reviewers, each signing the same draft identity.
  const reviews = acceptance.reviews
  insist(Array.isArray(reviews) && reviews.length === 2, 'draft acceptance 須恰好兩份審核原文')
  const names = reviews.map((file) => path.basename(file ?? ''))
  insist(reviews.every((file) => path.dirname(file) === `data/card-jobs/${episodeArg}`), '審核原文不在本集 card-jobs')
  // manual-*-attested files are runner-launched independent confirmations;
  // the user-provided manual-*-review files alone are never producer authority.
  insist(names.filter((name) => /^(?:codex-review-\d+|manual-codex-attested-[a-f0-9]{16})\.md$/u.test(name)).length === 1
    && names.filter((name) => /^(?:claude-(?:final-)?review-\d+|manual-claude-attested-[a-f0-9]{16})\.md$/u.test(name)).length === 1, '草稿簽須一份 Codex、一份 Claude')
  if (names.some(name => name.startsWith('manual-'))) {
    const manualIds = names.map(name => /^manual-(?:codex|claude)-attested-([a-f0-9]{16})\.md$/u.exec(name)?.[1])
    insist(manualIds.every(Boolean) && new Set(manualIds).size === 1,
      '人工補救須兩份當版模型確認，不可混用自動草稿簽')
  }
  const reviewSha = {}
  for (const file of reviews) {
    insist(regularFile(path.join(root, file)), `缺審核原文 ${file}`)
    const text = fs.readFileSync(path.join(root, file), 'utf8')
    insist(singleLine(text, 'CARD_REVIEW_VERDICT') === 'ACCEPT'
      && singleLine(text, 'CARD_SUBJECT_SHA256') === acceptance.subject
      && singleLine(text, 'CARD_SOURCE_SHA256') === acceptance.source_digest
      && singleLine(text, 'CARD_DRAFT_PROJECTION_SHA256') === acceptance.draft_projection_digest,
    `${file} 沒有對同一份草稿（subject／source／draft projection）簽 ACCEPT`)
    if (names.some(name => name.startsWith('manual-'))) {
      const provider = path.basename(file).includes('claude') ? 'Claude' : 'Codex'
      insist(singleLine(text, 'REVIEWER') === provider
        && /^[a-f0-9]{32}$/u.test(singleLine(text, 'CARD_REVIEW_RUN_NONCE') ?? ''),
      `${file} 缺獨立覆核身份或本輪 nonce`)
    }
    reviewSha[file] = shaFile(path.join(root, file))
  }
  return { reviewSha }
}

export function defaultFreezeRunner({ root, episodeArg, htmlRel }) {
  const run = spawnSync(process.execPath, [path.join(root, 'tools/freeze-published-calls.mjs'), episodeArg,
    '--policy', 'quadrants-v2', '--card', htmlRel], { cwd: root, encoding: 'utf8', env: process.env })
  return { code: run.status ?? 1, stdout: run.stdout ?? '', stderr: run.stderr ?? (run.error ? String(run.error.message) : '') }
}
// Validates an existing issuance, or freezes a missing one on the real clock
// (FROZEN before the window opens, MISSED_ISSUANCE after). Never backdates.
export function defaultIssuanceFreezer({ root, episodeArg, now }) {
  const { freezeSelectionValidation } = createRequire(import.meta.url)('./selection-validation.mjs')
  return freezeSelectionValidation({ podcastDir: root, episodeArg, now })
}

// The planned bytes of every file promotion writes, derived from the accepted
// draft plus one issue timestamp. Recomputable after a crash from the same
// inputs, so a resumed run writes byte-identical files or blocks. A file that
// is already promoted (null draft input) is not regenerated.
function buildPlan({ root, paths, projection, draftHtml, draftCard, issuedAt }) {
  const produced = releaseFiles(projection.draft_roster, projection.draft_contracts, issuedAt)
  const frozenBytes = jsonBytes(produced.frozen)
  const forecastBytes = jsonBytes(produced.forecast)
  const issueDate = taipeiDate(new Date(issuedAt))
  const plan = [
    { key: 'frozen', file: paths.frozen, draft: null, bytes: frozenBytes },
    { key: 'forecast', file: paths.forecast, draft: null, bytes: forecastBytes },
  ]
  if (draftHtml !== null) {
    const releaseHtml = draftHtml.replace(DRAFT_MARKER, releaseMarker(issueDate))
    const issues = htmlPromotionIssues(draftHtml, releaseHtml, issueDate)
    insist(!issues.length, issues.join('；'))
    plan.push({ key: 'html', file: paths.html, draft: shaBytes(draftHtml), bytes: Buffer.from(releaseHtml) })
  }
  if (draftCard !== null) {
    insist(jsonBytes(draftCard) === fs.readFileSync(paths.card, 'utf8'), 'card-data.json 不是 canonical JSON 格式；無法證明升格只改預期欄位')
    const releaseCard = { ...draftCard, draft: false, canonical_frozen_calls_sha256: shaBytes(frozenBytes),
      generated_from: { ...draftCard.generated_from, 'frozen-calls.json': shaBytes(frozenBytes), 'forecast-contracts.json': shaBytes(forecastBytes) },
      dates: { ...draftCard.dates, issued_at: issueDate } }
    const issues = cardPromotionIssues(draftCard, releaseCard)
    insist(!issues.length, issues.join('；'))
    plan.push({ key: 'card', file: paths.card, draft: shaBytes(jsonBytes(draftCard)), bytes: jsonBytes(releaseCard) })
  }
  return plan.map((item) => ({ ...item, rel: path.relative(root, item.file), planned: shaBytes(item.bytes) }))
}
// Each file is either already the planned bytes (resume), or exactly the
// accepted draft state (absent for canonical files) and gets written. Any
// third state is unexplained data and is never overwritten.
function applyPlan(plan, onWrite) {
  for (const item of plan) {
    const current = regularFile(item.file) ? shaFile(item.file) : null
    if (current === item.planned) continue
    insist(current === item.draft, `${item.rel} 既不是雙方簽的草稿也不是本 producer 預寫的 planned bytes；不覆寫來路不明資料`)
    atomicWrite(item.file, item.bytes, { create: item.draft === null })
    onWrite(item.key)
  }
}
const plannedOutputs = (plan) => Object.fromEntries(plan.map((item) => [item.rel, item.planned]))

/**
 * mode 'check': read-only; reports READY / PREPARED / BLOCKED.
 * mode 'promote': single writer. Requires the draft acceptance (both reviewers
 * signed the exact draft), writes a PREPARING receipt with the planned SHA of
 * every output, then writes them atomically, then freezes published-calls and
 * the selection-validation issuance. A crash at any point resumes from the
 * receipt; any file that is neither the accepted draft nor the planned bytes
 * blocks. `onWrite` (called after each file write) and `validateDraft` (the
 * authority/roster validation, which needs a full episode tree) are test seams.
 */
export function prepareFridayRelease({ podcastDir = DEFAULT_ROOT, episodeArg, mode = 'check', now = new Date(),
  clock = () => new Date(), acceptedPath = null, freezeRunner = defaultFreezeRunner,
  issuanceFreezer = defaultIssuanceFreezer, onWrite = () => {}, validateDraft = validateDraftProjection } = {}) {
  const root = path.resolve(podcastDir)
  if (!/^ep\d+$/.test(episodeArg ?? '')) throw new Error('需要明確 ep<N>')
  if (!['check', 'promote'].includes(mode)) throw new Error(`未知 mode ${mode}`)
  let paths
  try {
    paths = releasePaths(root, episodeArg)
    const receipts = readReceipts(paths.receipt)
    const prior = receipts.at(-1) ?? null
    const preparing = [...receipts].reverse().find((entry) => entry.stage === 'PREPARING') ?? null
    insist(regularFile(paths.html), `缺 ${paths.htmlRel}`)
    const published = regularFile(paths.published) ? readJson(paths.published, 'published-calls.json') : null
    insist(!published?.published_at, 'published-calls 已標 published_at；公開後只能 append 更正，不走本 producer')
    const loadAcceptance = (relative) => {
      insist(typeof relative === 'string' && !path.isAbsolute(relative) && !relative.split(/[\\/]/u).includes('..')
        && path.dirname(relative) === `data/card-jobs/${episodeArg}`, 'draft acceptance 須是本集 card-jobs 內的相對路徑')
      return { relative, value: readJson(path.join(root, relative), relative), sha: shaFile(path.join(root, relative)) }
    }
    let promoted = null
    if (!prior) {
      // Fresh: nothing this producer owns may pre-exist.
      const card = readJson(paths.card, 'card-data.json')
      const html = fs.readFileSync(paths.html, 'utf8')
      for (const key of ['frozen', 'forecast', 'published', 'issuance']) {
        insist(!fs.existsSync(paths[key]), `${path.basename(paths[key])} 已存在但沒有本 producer 的收據；不覆寫、不沿用`)
      }
      const projection = readJson(paths.projection, 'draft-roster-projection.json')
      const checked = validateDraft({ root, episodeArg, paths, projection, card, html })
      const windowOpen = Date.parse(`${checked.window.start}T09:00:00+08:00`)
      insist(now.getTime() < windowOpen, `預測窗 ${checked.window.start} 已開盤；開盤後發行不是事前預測，需人工裁定，不自動凍結`)
      const accepted = acceptedPath ? loadAcceptance(acceptedPath) : null
      const verified = accepted ? verifyDraftAcceptance({ root, episodeArg, paths, acceptance: accepted.value }) : null
      const issuedAt = now.toISOString()
      const plan = buildPlan({ root, paths, projection, draftHtml: html, draftCard: card, issuedAt })
      const report = { status: 'READY', q1: checked.roster.q1_rule_trial?.state ?? checked.roster.q1_research_issuance?.state,
        calls: checked.roster.calls.map((row) => row.call_id), window: checked.window, inputs: hashes(paths),
        ...(accepted ? { draft_acceptance: accepted.relative } : {}) }
      if (mode === 'check') return { episode: episodeArg, ...report }
      insist(accepted, '升格需要 --accepted：兩位審核者對當版草稿的簽核收據；沒有就不寫任何 canonical')
      appendReceipt(paths.receipt, { stage: 'PREPARING', at: issuedAt, issued_at: issuedAt, episode: episodeArg,
        acceptance: { path: accepted.relative, sha256: accepted.sha, subject: accepted.value.subject,
          source_digest: accepted.value.source_digest, draft_projection_digest: accepted.value.draft_projection_digest },
        reviews: verified.reviewSha, draft: Object.fromEntries(plan.filter((item) => item.draft).map((item) => [item.rel, item.draft])),
        inputs: report.inputs, calls: report.calls, q1: report.q1, window: report.window, outputs: plannedOutputs(plan) })
      applyPlan(plan, onWrite)
      promoted = { inputs: report.inputs, calls: report.calls, q1: report.q1, window: report.window, outputs: plannedOutputs(plan) }
      appendReceipt(paths.receipt, { stage: 'PROMOTED', at: clock().toISOString(), episode: episodeArg, ...promoted })
    } else if (prior.stage === 'PREPARING') {
      // Crashed between the write-ahead receipt and PROMOTED. Rebuild the same
      // plan from the same accepted draft and issue time, then finish it.
      insist(clock().getTime() < Date.parse(`${prior.window?.start}T09:00:00+08:00`),
        `升格中斷且預測窗 ${prior.window?.start} 已開盤；不在開盤後補寫事前名單，需人工裁定`)
      const accepted = loadAcceptance(prior.acceptance?.path)
      insist(accepted.sha === prior.acceptance.sha256, 'draft acceptance 在升格中途被改寫')
      if (acceptedPath) insist(acceptedPath === accepted.relative, '續跑的 --accepted 與 PREPARING 收據不同')
      const draftSha = prior.draft ?? {}
      const state = (file) => {
        const current = regularFile(file) ? shaFile(file) : null
        if (current === prior.outputs?.[path.relative(root, file)]) return 'planned'
        insist(current === draftSha[path.relative(root, file)], `${path.relative(root, file)} 既不是草稿也不是 planned bytes；不覆寫來路不明資料`)
        return 'draft'
      }
      const htmlState = state(paths.html)
      const cardState = state(paths.card)
      const promotable = new Set([...(htmlState === 'planned' ? ['html'] : []), ...(cardState === 'planned' ? ['card'] : [])])
      const verified = verifyDraftAcceptance({ root, episodeArg, paths, acceptance: accepted.value, promotable })
      insist(isDeepStrictEqual(verified.reviewSha, prior.reviews), '審核原文在升格中途被改寫')
      const projection = readJson(paths.projection, 'draft-roster-projection.json')
      // A promoted file cannot be turned back into its draft; regenerate its
      // planned bytes from the accepted draft only while it is still a draft.
      const draftHtml = htmlState === 'draft' ? fs.readFileSync(paths.html, 'utf8') : null
      const draftCard = cardState === 'draft' ? readJson(paths.card, 'card-data.json') : null
      const plan = buildPlan({ root, paths, projection, draftHtml, draftCard, issuedAt: prior.issued_at })
      for (const item of plan) {
        insist(prior.outputs?.[item.rel] === item.planned, `${item.rel} 重算的 planned bytes 與 PREPARING 收據不同；不續寫`)
      }
      if (mode === 'check') return { episode: episodeArg, status: 'PROMOTION_INTERRUPTED', calls: prior.calls,
        next_action: '升格中斷；--promote 會只補寫與 planned bytes 相同的檔。' }
      applyPlan(plan, onWrite)
      promoted = { inputs: prior.inputs, calls: prior.calls, q1: prior.q1, window: prior.window, outputs: prior.outputs }
      appendReceipt(paths.receipt, { stage: 'PROMOTED', at: clock().toISOString(), episode: episodeArg, resumed: true, ...promoted })
    } else {
      insist(['PROMOTED', 'FREEZE_FAILED', 'FROZEN'].includes(prior.stage), `release 收據最後一筆 ${prior.stage} 不是本 producer 可續跑的狀態`)
      // The promoted card/HTML and canonical roster must be exactly the bytes
      // this producer recorded. A re-render or hand edit blocks.
      insist(preparing, '有升格收據卻沒有 PREPARING 預寫紀錄；不接手來路不明的發行')
      for (const key of ['frozen', 'forecast', 'card', 'html']) {
        const relative = path.relative(root, paths[key])
        insist(regularFile(paths[key]) && prior.outputs?.[relative] === shaFile(paths[key]) && preparing.outputs?.[relative] === prior.outputs[relative],
          `${relative} 與升格收據不同（升格後被改寫或重渲染）；fail closed，不沿用上一版`)
      }
      promoted = prior
    }
    if (mode === 'check') {
      return { episode: episodeArg, status: prior?.stage === 'FROZEN' ? 'PREPARED' : 'PROMOTED_AWAITING_FREEZE', calls: promoted.calls }
    }
    const frozen = readJson(paths.frozen, 'frozen-calls.json')
    let freeze = null
    if (!regularFile(paths.published)) {
      freeze = freezeRunner({ root, episodeArg, htmlRel: paths.htmlRel })
      // freeze-published-calls writes the snapshot before the issuance; when
      // only the issuance failed, the snapshot exists and the issuance step
      // below retries it on the real clock.
      if (freeze.code !== 0 && !regularFile(paths.published)) {
        appendReceipt(paths.receipt, { stage: 'FREEZE_FAILED', at: clock().toISOString(), episode: episodeArg,
          inputs: promoted.inputs, calls: promoted.calls, q1: promoted.q1, window: promoted.window,
          outputs: Object.fromEntries(['frozen', 'forecast', 'card', 'html'].map((key) => [path.relative(root, paths[key]), promoted.outputs[path.relative(root, paths[key])]])),
          freeze: { code: freeze.code, stderr: freeze.stderr.slice(-2000) } })
        throw new ReleaseBlocked(`freeze-published-calls 失敗 (exit ${freeze.code})：${freeze.stderr.trim().split('\n').slice(-3).join(' / ')}`)
      }
    }
    const current = readJson(paths.published, 'published-calls.json')
    insist(current.published_at === null, 'published-calls 不是未公開狀態')
    insist(current.card_html_sha256 === shaFile(paths.html), 'published-calls 釘的 HTML 不是當版升格 HTML')
    insist(isDeepStrictEqual((current.calls ?? []).map((row) => row.call_id), frozen.calls.map((row) => row.call_id)),
      'published-calls 母體與 frozen-calls 不是同一名單同一順序')
    if (prior?.stage === 'FROZEN') {
      insist(prior.outputs?.[path.relative(root, paths.published)] === shaFile(paths.published), 'published-calls 與 FROZEN 收據不同；不沿用')
    }
    // The snapshot alone is not a finished freeze: the issuance must exist and
    // match, or be frozen now on the real clock (FROZEN/MISSED, never backdated).
    let issuance
    try { issuance = issuanceFreezer({ root, episodeArg, now: clock() }) }
    catch (error) { throw new ReleaseBlocked(`selection-validation issuance 無法補凍或核對：${error.message}`) }
    insist(typeof issuance?.status === 'string' && ['FROZEN', 'MISSED_ISSUANCE'].includes(issuance.status),
      `selection-validation issuance 狀態 ${issuance?.status ?? '(none)'} 不是 FROZEN／MISSED_ISSUANCE`)
    insist(regularFile(paths.issuance), 'selection-validation-issuance.json 不存在；不寫 FROZEN')
    const outputs = Object.fromEntries(['frozen', 'forecast', 'card', 'html', 'published', 'issuance']
      .map((key) => [path.relative(root, paths[key]), shaFile(paths[key])]))
    if (prior?.stage === 'FROZEN') {
      insist(isDeepStrictEqual(prior.outputs, outputs), 'canonical 與 FROZEN 收據不同；fail closed，不自動撤回')
    } else {
      appendReceipt(paths.receipt, { stage: 'FROZEN', at: clock().toISOString(), episode: episodeArg,
        inputs: promoted.inputs, calls: promoted.calls, q1: promoted.q1, window: promoted.window, outputs,
        issuance_status: issuance.status,
        ...(freeze ? { freeze_code: freeze.code, freeze_stdout: freeze.stdout.trim().split('\n').slice(0, 6) } : {}) })
    }
    return { episode: episodeArg, status: 'PREPARED', calls: frozen.calls.map((row) => row.call_id), outputs,
      issuance_status: issuance.status,
      next_action: '兩位審核者以唯讀 attestation 簽升格後的卡圖與來源；本步不公開、不填 published_at。' }
  } catch (error) {
    if (error instanceof ReleaseBlocked) return { episode: episodeArg, status: 'BLOCKED', error: error.message }
    throw error
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [episodeArg, flag = '--check', ...rest] = process.argv.slice(2)
  try {
    const acceptedPath = rest[0] === '--accepted' && rest.length === 2 ? rest[1] : null
    if (!/^ep\d+$/.test(episodeArg ?? '') || !['--check', '--promote'].includes(flag) || (rest.length && !acceptedPath)) {
      throw new Error('用法：node tools/prepare-friday-release.mjs ep<N> [--check|--promote] [--accepted data/card-jobs/ep<N>/draft-acceptance-<n>.json]')
    }
    const result = prepareFridayRelease({ episodeArg, mode: flag.slice(2), acceptedPath })
    console.log(JSON.stringify(result, null, 2))
    if (result.status === 'BLOCKED') process.exitCode = 1
  } catch (error) { console.error(`FRIDAY_RELEASE_ERROR ${error.message}`); process.exitCode = 2 }
}
