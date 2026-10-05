#!/usr/bin/env node
import { Q1_TRIAL_CONTRACT, trialSourceFiles } from './lib/q1-rule-trial.mjs'

import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { loadEpisodeContract } from './lib/episode-contract.mjs'
import { readContained, validatePacket } from './lib/shared-research.mjs'
import { findCurriculumWeek, loadCurriculum, resolveCurriculumValuationScopes, stampDate } from './check-industry-map-curriculum.mjs'
import {
  POST_CLOSE_WITNESS_PATH,
  validateCurrentPostCloseWitness,
} from './check-post-close-witness.mjs'
import { checkEditorialIntake } from './check-editorial-intake.mjs'
import { resolveMaterialCandidates } from './prepare-cowork-materials.mjs'
import { DEFAULT_SOURCES as NEWS_SOURCES, parseRssItems } from './collect-research-news.mjs'
import { verifyProductionReceipt } from './check-production-receipt.mjs'
import { assertIsolatedReplayRoot, REPLAY_RECEIPT_FILE, requireExplicitReplayMode } from './check-replay-isolation.mjs'
import {
  readBoundTrackingUniverseSnapshot,
  readCurrentTrackingUniverseSnapshot,
  TRACKING_SNAPSHOT_PATH,
} from './sync-tracking-universe.mjs'
import {
  METHOD_CANONICAL_INPUTS, VOICE_CALIBRATION_INPUTS, BOUND_METHOD_ROLES, boundMethodRolesFor,
  PRIOR_TRANSCRIPT_BINDING_FIRST_EPISODE,
} from './lib/bound-method-roles.mjs'
import { hasBoundSourceFreeze, readActiveBoundMethodSnapshots } from './lib/bound-method-snapshots.mjs'
import { formatTranscriptCandidates, listTranscriptCandidates, readTranscriptAuthority } from './lib/transcript-authority.mjs'
import { PREVIEW_COMPLETE_FILE, readCompletePreview } from './lib/biaotai-preview-complete.mjs'
import { resolvePriorFriday } from './lib/previous-friday.mjs'
import { episodeFileNames, PARENT_FRIDAY_TRANSCRIPT_FIRST_EPISODE, transcriptCandidateTiers } from './lib/transcript-tiers.mjs'

export { METHOD_CANONICAL_INPUTS, VOICE_CALIBRATION_INPUTS, BOUND_METHOD_ROLES }

export const COWORK_BRIEF_SCHEMA_VERSION = 'cowork-brief/v1'
export const COWORK_PHASES = Object.freeze(['research', 'writing'])
// 週三 tracking universe 的兩種讀法，界線在「誰在跑」而不是「檔在不在」：
// canonical＝producer（Mac 上的 research prepare／--write），先驗 ../../podcast/ 的 canonical 再綁 snapshot；
// bound＝consumer（歷史上由 Cowork VM 上的 research check、writing prepare／check 使用），只掛 podcast
// 一個資料夾，驗 folder-local snapshot 自洽，不讀掛載外、不重建、不改寫。自 2026-09-18 起主流程由
// 本機 Claude Code author runner 消費；這個 brief/schema 名稱保留相容性，不代表 Cowork 是主筆。
export const TRACKING_UNIVERSE_AUTHORITIES = Object.freeze(['canonical', 'bound'])

const DEFAULT_PODCAST_DIR = path.resolve(import.meta.dirname, '..')
const DAILY_ROOT = 'data/cowork-daily'
const INDUSTRY_STATE_PATH = 'data/industry-map-series-state.json'
const INDUSTRY_CURRICULUM_PATH = 'data/industry-map-curriculum.json'
const INDUSTRY_ROADMAP_PATH = 'industry-map-roadmap.md'
// 已錄 EP55 綁舊 roadmap 原件；新研究只向前加入，不重綁既有 brief。
const COURSE_TRANSFER_UPDATE_PATH = 'course-transfer-current.md'
const COURSE_TRANSFER_UPDATE_FIRST_EPISODE = 57

function hasCourseTransferUpdate(contract) {
  return contract.slotType === 'wed' && Number(contract.episode) >= COURSE_TRANSFER_UPDATE_FIRST_EPISODE
}
const INDUSTRY_VALUATION_PATH = '產業地圖/data/valuation.json'
const Q4_WISTRON_MODEL_PATH = 'data/challenger-models/wistron-forward-model-20260917.json'
const Q4_WISTRON_MODEL_SHA256 = '5256b241f55094c6a441b8b5220d9178834d75559d10269d06534e3b7e22aa17'
const INDUSTRY_RELAY_ROOT = '產業地圖/research/sector-relay-top3'
const INDUSTRY_RELAY_METHOD_HEADING = '週三產業接棒研究：當季機會決定選題'
const INDUSTRY_RELAY_SOURCES = Object.freeze([
  ['industry_relay_findings', 'README.md'],
  ['industry_relay_report', 'results/six-chain-report.md'],
  ['industry_relay_context', 'results/fundamental-context.md'],
  ['industry_relay_quality', 'data-quality-findings.md'],
])
// 三把尺是固定清單：原件少一把要當缺口報出來，不能因為 key 不存在就悄悄少檢查一格。
const VALUATION_RULERS = Object.freeze(['PE', 'PB', 'PS'])
const CODE_FIRST_EPISODE = 53

export function isCodeFirst(contract) {
  return Boolean(contract.coworkReplay) || Number(contract.episode) >= CODE_FIRST_EPISODE
}

const CANONICAL_FORBIDDEN_BASENAMES = Object.freeze([
  'research-codex.md',
  'research-claude.md',
  'editorial-debate.md',
  'editorial-thesis.md',
  'research.md',
  'rundown.md',
  'draft.md',
  'title-and-description.md',
])

export class CoworkBriefError extends Error {
  constructor(message) {
    super(message)
    this.name = 'CoworkBriefError'
    this.code = 'COWORK_BRIEF_BLOCKED'
  }
}

function fail(message) {
  throw new CoworkBriefError(message)
}

// EP54 起 Friday brief 必須綁 selection validation report；EP52 是 pilot（root 手動跑一次），
// 有 report 就綁、沒有也放行。EP52 之前一律不追溯 — 那些集的 scanner 規則版本不同（EP40 v2、
// EP44 v4-round6、EP46 v5.1、EP48+ v5.2），report 對它們沒有同質母體可言。
const SELECTION_VALIDATION_FIRST_EPISODE = 54
const SELECTION_VALIDATION_REPORT_BASENAME = 'selection-validation-report.json'

function loadSelectionValidationVerifier() {
  let module
  try {
    // Node 24 的 require(esm)：buildCoworkBrief 是同步 API（check-cowork-brief 依賴這點重算
    // expected），不能為了載入驗證器改成 async。
    module = createRequire(import.meta.url)('./selection-validation.mjs')
  } catch (error) {
    fail(`selection-validation.mjs 無法載入：${error.message}`)
  }
  if (typeof module.verifySelectionValidationReport !== 'function') {
    fail('selection-validation.mjs 未匯出 verifySelectionValidationReport')
  }
  return module.verifySelectionValidationReport
}

function assertSourceRefs(value) {
  if (!Array.isArray(value) || value.length === 0) {
    fail('selection validation sourceRefs 必須是非空陣列；空陣列等於沒有綁任何來源')
  }
  for (const ref of value) {
    if (!ref || typeof ref !== 'object' || Array.isArray(ref)) fail('selection validation sourceRef 必須是 object')
    if (typeof ref.path !== 'string' || !ref.path.trim()) fail('selection validation sourceRef 缺 path')
    if (ref.path.split('/').some((part) => !part || part === '.' || part === '..')) {
      fail(`selection validation sourceRef path 不得含空段或相對段：${ref.path}`)
    }
    if (typeof ref.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(ref.sha256)) {
      fail(`selection validation sourceRef sha256 必須是小寫 64 位：${ref.path}`)
    }
  }
  return value
}

function resolveSelectionValidation(podcastDir, contract, verifier) {
  if (contract.slotType !== 'fri') return null
  const episodeArg = contract.episodeArg
  const reportPath = `${episodeArg}/${SELECTION_VALIDATION_REPORT_BASENAME}`
  const mandatory = Number(contract.episode) >= SELECTION_VALIDATION_FIRST_EPISODE
  const present = fs.existsSync(path.resolve(path.resolve(podcastDir), reportPath))
  if (!mandatory && !present) return null
  if (!present) {
    fail(
      `EP${SELECTION_VALIDATION_FIRST_EPISODE} 起 Friday brief 必須綁 selection validation report：` +
      `缺 ${reportPath}；由 cowork research prepare 的 selection-validation.mjs --write 產出，不得手造`,
    )
  }
  const verify = verifier ?? loadSelectionValidationVerifier()
  if (typeof verify !== 'function') fail('verifySelectionValidationReport 必須是 function')
  let result
  try {
    result = verify({ podcastDir: path.resolve(podcastDir), episodeArg })
  } catch (error) {
    fail(`selection validation 重播驗證失敗：${error.message}`)
  }
  if (!result || typeof result !== 'object' || Array.isArray(result)) {
    fail('verifySelectionValidationReport 必須回傳 { report, sourceRefs }')
  }
  const report = result.report
  if (!report || typeof report !== 'object' || Array.isArray(report)) {
    fail('selection validation report 必須是 object')
  }
  // 綁錯集數的 report 會靜靜通過所有 SHA 檢查（檔案本身沒壞），只有身分欄位擋得住。
  if (report.episode !== episodeArg) {
    fail(`selection validation report.episode 必須是 ${episodeArg}，收到「${String(report.episode ?? '')}」`)
  }
  return { reportPath, sourceRefs: assertSourceRefs(result.sourceRefs) }
}

function selectionValidationReceipts(selectionValidation, existingReceipts, makeReceipt, inputDispositions) {
  const extra = [makeReceipt('selection_validation_report', selectionValidation.reportPath)]
  const byPath = new Map([...existingReceipts, ...extra].map((receipt) => [receipt.path, receipt]))
  const closedPaths = new Set(Object.values(inputDispositions).filter(x => x.consumable === false).map(x => x.path))
  let index = 0
  for (const ref of selectionValidation.sourceRefs) {
    const existing = byPath.get(ref.path)
    // 已被別的 role 綁住的 source 只跳過「再開一張 receipt」，不跳過 SHA 比對：
    // 去重如果連比對一起跳掉，drift 就會從最常見的那條路（policy 同時是 builder input）溜走。
    if (existing) {
      if (existing.sha256 !== ref.sha256) {
        fail(`selection validation source 與 current repo SHA 不一致：${ref.path}`)
      }
      continue
    }
    const receipt = makeReceipt(`selection_validation_source_${index + 1}`, ref.path)
    if (receipt.sha256 !== ref.sha256) {
      fail(`selection validation source 與 current repo SHA 不一致：${ref.path}`)
    }
    // 程式驗證所有 source SHA；Cowork 只讀報告內的 frozen 特徵。
    // 不能為了綁研究證據，把本集仍屬 release-only 的 full scan 升成可讀來源。
    if (closedPaths.has(ref.path)) continue
    index += 1
    byPath.set(ref.path, receipt)
    extra.push(receipt)
  }
  return extra
}

function assertEpisodeArg(value) {
  if (!/^ep\d+$/.test(String(value ?? ''))) {
    fail(`--episode 必須是 ep<N>，收到「${String(value ?? '')}」`)
  }
}

function assertPhase(value) {
  if (!COWORK_PHASES.includes(value)) {
    fail(`--phase 只能是 ${COWORK_PHASES.join('|')}，收到「${String(value ?? '')}」`)
  }
}

function isWithin(root, candidate) {
  const relative = path.relative(root, candidate)
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative))
}

function posixRelative(root, candidate) {
  return path.relative(root, candidate).split(path.sep).join('/')
}

function resolveRegularInput(podcastDir, requestedPath, label, missingHint = '') {
  if (typeof requestedPath !== 'string' || !requestedPath.trim()) {
    fail(`${label} path 必須是非空字串`)
  }

  const root = path.resolve(podcastDir)
  let rootReal
  try {
    rootReal = fs.realpathSync(root)
  } catch (error) {
    fail(`podcast root 無法解析：${error.message}`)
  }

  const lexical = path.isAbsolute(requestedPath)
    ? path.resolve(requestedPath)
    : path.resolve(root, requestedPath)
  if (!isWithin(root, lexical)) fail(`${label} 越出 podcast root：${requestedPath}`)

  let cursor = root
  for (const part of path.relative(root, lexical).split(path.sep)) {
    cursor = path.join(cursor, part)
    try {
      if (fs.lstatSync(cursor).isSymbolicLink()) fail(`${label} 不接受 symlink：${requestedPath}`)
    } catch (error) {
      if (error instanceof CoworkBriefError) throw error
      fail(`${label} 缺檔或無法讀取：${requestedPath}（${error.message}）${missingHint}`)
    }
  }

  let stats
  try {
    stats = fs.lstatSync(lexical)
  } catch (error) {
    fail(`${label} 缺檔或無法讀取：${requestedPath}（${error.message}）${missingHint}`)
  }
  if (stats.isSymbolicLink()) fail(`${label} 不接受 symlink：${requestedPath}`)
  if (!stats.isFile()) fail(`${label} 必須是 regular file：${requestedPath}`)

  let real
  try {
    real = fs.realpathSync(lexical)
  } catch (error) {
    fail(`${label} realpath 失敗：${requestedPath}（${error.message}）`)
  }
  if (!isWithin(rootReal, real)) fail(`${label} realpath 越出 podcast root：${requestedPath}`)

  return {
    absolute: real,
    relative: posixRelative(rootReal, real),
    rootReal,
  }
}

// 誰欠這個檔：由 episode-types.json 的 producer_artifacts 推導，不在這裡另列一份清單。
// 為什麼要記：post-close witness 的 RECORDING_DATA_READY_RELEASE_BLOCKED 是 run-level
// 結果，不是 artifact 存在性——EP51（2026-09-02）release_lane_exit_code=1，四個 release
// 產物卻全部存在。兩件事共用一個判斷就會互相冒充；lane 只描述 provenance，
// 是否可被 Cowork 消費另由 required input／closed disposition 決定。
const PRODUCER_LANES = Object.freeze(['recording', 'release'])
const PRODUCER_NONE = Object.freeze({ lane: 'none', artifactId: null })

function producerFilePattern(artifactId, entry) {
  if (typeof entry !== 'string' || !entry.trim()) {
    fail(`producer artifact ${artifactId} 的 canonical_files 必須是非空字串`)
  }
  // 帶目錄的 canonical file（圖卡、對帳單等）不可能等於 ep<N>/<basename> 這一層的
  // required input，歸屬索引不收；其餘形狀認不得就 fail closed，不預設 none。
  if (entry.includes('/')) return null
  if (entry.includes('{') || entry.includes('}')) {
    fail(`producer artifact ${artifactId} 的 canonical_files 形狀無法歸屬：${entry}`)
  }
  const source = entry
    .split('*')
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&'))
    .join('[^/]*')
  return new RegExp(`^${source}$`, 'u')
}

function buildProducerIndex(contract) {
  const artifacts = contract.type?.producer_artifacts
  if (!Array.isArray(artifacts) || artifacts.length === 0) {
    fail(`episode-types ${String(contract.slotType)}.producer_artifacts 必須是非空陣列`)
  }
  const index = []
  for (const artifact of artifacts) {
    const artifactId = String(artifact?.id ?? '')
    if (!artifactId) fail('producer artifact 缺 id')
    if (!PRODUCER_LANES.includes(artifact?.lane)) {
      fail(`producer artifact ${artifactId} 的 lane 只能是 ${PRODUCER_LANES.join('|')}，收到「${String(artifact?.lane ?? '')}」`)
    }
    if (!Array.isArray(artifact.canonical_files) || artifact.canonical_files.length === 0) {
      fail(`producer artifact ${artifactId} 的 canonical_files 必須是非空陣列`)
    }
    for (const entry of artifact.canonical_files) {
      const pattern = producerFilePattern(artifactId, entry)
      if (pattern) index.push({ artifactId, lane: artifact.lane, pattern })
    }
  }
  return index
}

function classifyProducer(index, episodeArg, requestedPath) {
  const prefix = `${episodeArg}/`
  if (typeof requestedPath !== 'string' || !requestedPath.startsWith(prefix)) return PRODUCER_NONE
  const basename = requestedPath.slice(prefix.length)
  if (!basename || basename.includes('/')) return PRODUCER_NONE
  const matches = index.filter((item) => item.pattern.test(basename))
  if (matches.length === 0) return PRODUCER_NONE
  const lanes = new Set(matches.map((item) => item.lane))
  if (lanes.size !== 1) {
    fail(
      `${requestedPath} 被多個 producer artifact 宣告成不同 lane：` +
      matches.map((item) => `${item.artifactId}=${item.lane}`).join('、'),
    )
  }
  return { lane: matches[0].lane, artifactId: matches[0].artifactId }
}

function producerMissingHint(producer, witnessSummary) {
  if (producer.lane === 'none') return ''
  if (witnessSummary === null) {
    return `；recording resume 的 ${producer.lane} lane input（artifact=${producer.artifactId}）缺失；` +
      '原 run receipt 不能取代 current artifact，禁止手造檔案或跳過 SHA gate。'
  }
  return (
    `；由本集 post-close producer 的 ${producer.lane} lane 產出（artifact=${producer.artifactId}）。` +
    `current post-close witness status=${witnessSummary.status} ` +
    `recording_lane_exit_code=${witnessSummary.recording_lane_exit_code} ` +
    `release_lane_exit_code=${witnessSummary.release_lane_exit_code}。` +
    'witness status 只描述那一次 run 的結果，不代表該 lane 的產物一定缺或一定在；' +
    '先確認這條 lane 是否真的沒產出、修好後重跑同一個 producer 入口，' +
    '不得手造檔案或跳過 SHA gate。'
  )
}

function receiptFor(podcastDir, role, requestedPath, producer, witnessSummary) {
  if (!producer || !['recording', 'release', 'none'].includes(producer.lane)) {
    fail(`${role} 缺 producer lane 歸屬`)
  }
  const resolved = resolveRegularInput(
    podcastDir, requestedPath, role, producerMissingHint(producer, witnessSummary),
  )
  let bytes
  try {
    bytes = fs.readFileSync(resolved.absolute)
  } catch (error) {
    fail(`${role} 無法讀取：${resolved.relative}（${error.message}）`)
  }
  if (bytes.length === 0) fail(`${role} 不得為空檔：${resolved.relative}`)
  return {
    role,
    path: resolved.relative,
    sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
    bytes: bytes.length,
    producer_lane: producer.lane,
  }
}

function forbiddenPathState(podcastDir, requestedPath) {
  const root = path.resolve(podcastDir)
  const lexical = path.resolve(root, requestedPath)
  if (!isWithin(root, lexical)) fail(`forbidden path 越出 podcast root：${requestedPath}`)
  if (!fs.existsSync(lexical)) return { path: requestedPath, state: 'absent' }

  const stats = fs.lstatSync(lexical)
  if (stats.isSymbolicLink() || !stats.isFile()) {
    fail(`forbidden path 必須是 regular file 或 absent：${requestedPath}`)
  }
  const rootReal = fs.realpathSync(root)
  const targetReal = fs.realpathSync(lexical)
  if (!isWithin(rootReal, targetReal)) fail(`forbidden path realpath 越出 podcast root：${requestedPath}`)
  const bytes = fs.readFileSync(targetReal)
  return {
    path: requestedPath,
    state: 'present',
    sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
    bytes: bytes.length,
  }
}

export function captureForbiddenPathBaseline(podcastDir, forbiddenPaths) {
  if (!Array.isArray(forbiddenPaths) || forbiddenPaths.length === 0) {
    fail('forbidden_paths 必須是非空陣列')
  }
  return forbiddenPaths.map((requestedPath) => forbiddenPathState(podcastDir, requestedPath))
}

function readJsonInput(podcastDir, requestedPath, label, missingHint = '') {
  const resolved = resolveRegularInput(podcastDir, requestedPath, label, missingHint)
  let value
  try {
    value = JSON.parse(fs.readFileSync(resolved.absolute, 'utf8'))
  } catch (error) {
    fail(`${label} JSON 解析失敗：${resolved.relative}（${error.message}）`)
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    fail(`${label} 根節點必須是 object：${resolved.relative}`)
  }
  return { value, resolved }
}

function exactlyOne(values, label) {
  if (values.length !== 1) {
    fail(`${label} 必須恰有一個，實際 ${values.length} 個${values.length ? `：${values.join('、')}` : ''}`)
  }
  return values[0]
}

function resolveWeeklyScorecard(podcastDir, episodeArg) {
  const directory = path.join(path.resolve(podcastDir), episodeArg)
  let names
  try {
    names = fs.readdirSync(directory)
  } catch (error) {
    fail(`weekly_scorecard 無法掃描 ${episodeArg}：${error.message}`)
  }
  const matches = names
    .filter((name) => /^weekly-scorecard-\d{4}-\d{2}-\d{2}-data\.json$/.test(name))
    .sort()
  return `${episodeArg}/${exactlyOne(matches, 'weekly_scorecard canonical data')}`
}

export const W04_Q4_RECHECK_DUE = '2026-09-29(Tue)'

export function assertW04Q4Due(q4) {
  if (q4.recheck?.due !== W04_Q4_RECHECK_DUE) {
    fail(`industry_q4_opportunities W04 recheck.due 與採用判準不同步：expected ${W04_Q4_RECHECK_DUE}, got ${q4.recheck?.due ?? 'missing'}`)
  }
}

// 錄音日 brief 與週二到期提醒共用同一份 W04 判準。T−1 沒有 post-close witness，
// 因此只驗這項研究裁決，不在提醒路徑呼叫整支 brief builder。
export function resolveQ4WeekAdoption({ q4, week, result = null, asOfMax = week.air_date }) {
  const planned = q4.weeks?.find((item) => item.week === week.week)
  const sector = q4.sectors?.find((item) => item.id === planned?.sector)
  if (!planned || !sector || week.topic_id !== sector.id || week.subtitle !== planned.angle) {
    fail(`industry_q4_opportunities W${String(week.week).padStart(2, '0')} 與課表不同步`)
  }
  if (week.week > 4 && planned.status !== 'provisional') {
    fail(`industry_q4_opportunities W${String(week.week).padStart(2, '0')} 尚未當週複審，不得冒充已採用`)
  }
  if (week.week !== 4) return { planned, sector, currentRulers: null }
  assertW04Q4Due(q4)
  if (q4.status !== 'adopted' || !q4.recheck?.result_path) {
    fail(`industry_q4_opportunities W04 尚待 ${W04_Q4_RECHECK_DUE} 收盤重算與複審，不能凍結本集 brief`)
  }
  const reviewed = result?.cross_model_review
  if (!/^2026-\d{2}-\d{2}\([A-Za-z]{3}\)$/u.test(result?.as_of ?? '')
    || result.as_of.slice(0, 10) < W04_Q4_RECHECK_DUE.slice(0, 10) || result.as_of.slice(0, 10) > asOfMax
    || result.decision !== 'adopted' || !Array.isArray(result.ranking) || result.ranking[0] !== sector.id
    || !result.researcher || reviewed?.status !== 'PASS' || !reviewed.reviewer || reviewed.reviewer === result.researcher) {
    fail('industry_q4_recheck 結果缺錄音前日期、主線順位或獨立反方複審；W04 不得凍結')
  }
  const currentRulers = result.valuation_three_rulers ?? null
  if (!currentRulers?.odm || !currentRulers?.ccl || !currentRulers?.optical || !currentRulers?.abf) {
    fail('industry_q4_recheck W04 缺四候選當期三把尺與停用格')
  }
  return { planned, sector, currentRulers }
}

export function resolveIndustryInputs(podcastDir, episodeArg, airDate, makeReceipt) {
  const { value: state } = readJsonInput(podcastDir, INDUSTRY_STATE_PATH, 'industry_series_state')
  if (!Array.isArray(state.episodes)) fail('industry_series_state.episodes 必須是陣列')
  const entries = state.episodes.filter((entry) => entry?.episode === episodeArg)
  const entry = exactlyOne(entries, `industry_series_state ${episodeArg} entry`)
  if (entry.air_date !== airDate) {
    fail(`industry_series_state ${episodeArg}.air_date 漂移：registry=${airDate} state=${String(entry.air_date)}`)
  }

  // 25 週課表是本季排課的唯一權威；brief 綁它，Cowork 才看得到「這一週在整季的哪一格」。
  let season
  try {
    season = loadCurriculum({ podcastDir })
  } catch (error) {
    fail(`industry_map_curriculum 無法讀取：${error.message}`)
  }
  const week = findCurriculumWeek(season, airDate)
  if (!week) {
    fail(`industry_map_curriculum 沒有 ${stampDate(airDate)} 這一週；先補課表，不得憑 state 猜本週課題`)
  }
  if (entry.chain_id !== week.chain_id) {
    fail(`industry_series_state ${episodeArg}.chain_id=${String(entry.chain_id)} 與課表 W${String(week.week).padStart(2, '0')} 的 ${String(week.chain_id)} 不符`)
  }
  if (entry.purpose !== week.purpose) {
    fail(`industry_series_state ${episodeArg}.purpose=${String(entry.purpose)} 與課表 W${String(week.week).padStart(2, '0')} 的 ${week.purpose} 不符`)
  }

  let chainReceipt = null
  if (week.chain_id === null) {
    // 支線／跨鏈／復盤／學員動手課沒有 reviewed chain 檔；缺就是缺，不借別條鏈的教材頂替。
    if (entry.chain_ref !== null) {
      fail(`industry_series_state ${episodeArg}.chain_ref 必須是 null：課表 W${String(week.week).padStart(2, '0')} 沒有 reviewed chain 檔`)
    }
  } else {
    if (!entry.chain_ref || typeof entry.chain_ref.path !== 'string' || !entry.chain_ref.path) {
      fail(`industry_series_state ${episodeArg}.chain_ref.path 缺失`)
    }
    if (!/^[a-f0-9]{64}$/.test(String(entry.chain_ref.sha256 ?? ''))) {
      fail(`industry_series_state ${episodeArg}.chain_ref.sha256 不合法`)
    }
    chainReceipt = makeReceipt('industry_chain', entry.chain_ref.path)
    if (chainReceipt.sha256 !== entry.chain_ref.sha256) {
      fail(
        `industry_chain SHA 漂移：state=${entry.chain_ref.sha256} current=${chainReceipt.sha256} path=${chainReceipt.path}`,
      )
    }
  }

  const valuationReceipt = makeReceipt('industry_valuation', INDUSTRY_VALUATION_PATH)
  const { value: valuation } = readJsonInput(podcastDir, INDUSTRY_VALUATION_PATH, 'industry_valuation')
  const valuationScopes = resolveCurriculumValuationScopes(season, week)
  const scopeCompanies = new Map()
  for (const company of valuation.companies ?? []) {
    if (!(company.chains ?? []).some((label) => week.valuation_scope.includes(label))) continue
    scopeCompanies.set(company.ticker, company)
  }
  for (const label of week.valuation_scope) {
    if (!(valuation.companies ?? []).some((company) => (company.chains ?? []).includes(label))) {
      fail(`industry_map_curriculum W${String(week.week).padStart(2, '0')}.valuation_scope 含 ${INDUSTRY_VALUATION_PATH} 沒有的標籤：${label}`)
    }
  }
  const notReady = [...scopeCompanies.values()].filter((company) => company.status !== 'ready')
  const metricGaps = []
  const readableMetrics = []
  // company.status=ready 只代表「這家有部分材料」，不代表 PE／PB／PS 三把尺都能畫位置。
  // 真資料裡 2317／6274 的 PS 是 share-count-disagreement、3363 的 PE 是 non-positive-reference-earnings，
  // 但三家的 company.status 都是 ready；只看公司層會給 Cowork 相反的指示。
  for (const company of scopeCompanies.values()) {
    if (company.status !== 'ready') continue
    const readable = []
    for (const ruler of VALUATION_RULERS) {
      const metric = company.metrics?.[ruler]
      if (metric && metric.status === 'ready') {
        readable.push(ruler)
        continue
      }
      const reason = metric?.pending_reason ?? metric?.status ?? '原件沒有這把尺的紀錄'
      metricGaps.push(`${company.ticker} ${company.name} ${ruler}：${metric?.status ?? 'missing'}（${reason}）`)
    }
    readableMetrics.push(`${company.ticker} ${company.name}：${readable.length ? readable.join('／') : '三把尺都不可讀'}`)
  }

  // Q4 機會補充是課表同一格的證據與比較，不另決定播出主題；綁 receipt 讓主筆讀到相同版本。
  const q4Path = 'data/q4-2026-opportunities.json'
  let q4Receipt = null
  let q4RecheckReceipt = null
  let challengerModelReceipt = null
  let q4Plan = null
  let q4CurrentRulers = null
  if (week.week >= 4 && week.week <= 17) {
    if (!fs.existsSync(path.join(podcastDir, q4Path))) {
      fail(`industry_q4_opportunities 缺檔：${q4Path}；本季主張不能從課表標題倒猜`)
    }
    {
      const { value: q4 } = readJsonInput(podcastDir, q4Path, 'industry_q4_opportunities')
      // 缺採用狀態時先報原本的到期錯誤，不拿結果檔 ENOENT 掩蓋它。
      if (week.week === 4) assertW04Q4Due(q4)
      if (week.week === 4 && (q4.status !== 'adopted' || !q4.recheck?.result_path)) {
        resolveQ4WeekAdoption({ q4, week })
      }
      const result = week.week === 4
        ? readJsonInput(podcastDir, q4.recheck.result_path, 'industry_q4_recheck').value : null
      const { planned, sector, currentRulers } = resolveQ4WeekAdoption({ q4, week, result })
      q4CurrentRulers = currentRulers
      q4Receipt = makeReceipt('industry_q4_opportunities', q4Path)
      if (q4.recheck?.result_path) q4RecheckReceipt = makeReceipt('industry_q4_recheck', q4.recheck.result_path)
      if ([4, 6, 10, 12, 15].includes(week.week)) {
        const { value: model } = readJsonInput(podcastDir, Q4_WISTRON_MODEL_PATH, 'industry_q4_wistron_model')
        if (model.price_date !== '2026-09-15(Tue)' || !model.results?.base) fail('industry_q4_wistron_model 內容不是原凍結模型')
        challengerModelReceipt = makeReceipt('industry_q4_wistron_model', Q4_WISTRON_MODEL_PATH)
        if (challengerModelReceipt.sha256 !== Q4_WISTRON_MODEL_SHA256) fail('industry_q4_wistron_model 與原凍結模型 SHA 不符')
      }
      const ep57 = state.episodes.find((item) => item.episode === 'ep57')
      const ep57ActualVerified = Boolean(ep57?.transcript_ref?.path && ep57?.view_update?.decision !== 'pending')
      q4Plan = { quarter: q4.quarter, as_of: q4.as_of, status: q4.status, recheck: q4.recheck, sector, planned, ep57ActualVerified, currentRulers: q4CurrentRulers }
    }
  }

  return {
    week,
    revisitTopicId: /^W\d{2}$/u.test(week.revisit_of ?? '') ? season.weeks.find(item => item.week === Number(week.revisit_of.slice(1)))?.topic_id : null,
    q4Receipt,
    q4RecheckReceipt,
    challengerModelReceipt,
    q4Plan,
    stateReceipt: makeReceipt('industry_series_state', INDUSTRY_STATE_PATH),
    chainReceipt,
    curriculumReceipt: makeReceipt('industry_map_curriculum', INDUSTRY_CURRICULUM_PATH),
    roadmapReceipt: makeReceipt('industry_map_roadmap', INDUSTRY_ROADMAP_PATH),
    valuationReceipt,
    valuationSummary: {
      focus: week.valuation_focus,
      scope: week.valuation_scope,
      history_scope: valuationScopes.filter((scope) => !week.valuation_scope.includes(scope)),
      history_companies: (valuation.companies ?? []).filter((company) =>
        !scopeCompanies.has(company.ticker) && (company.chains ?? []).some((scope) => valuationScopes.includes(scope)),
      ).map((company) => `${company.ticker} ${company.name}：${company.status === 'ready'
        ? VALUATION_RULERS.map((ruler) => `${ruler}=${company.metrics?.[ruler]?.status ?? 'missing'}`).join('、')
        : `${company.status}（${company.pending_reason ?? '無可讀估值'}）`}`),
      ready: [...scopeCompanies.values()].filter((company) => company.status === 'ready').map((company) => company.ticker),
      readable_metrics: readableMetrics,
      unavailable: notReady.map((company) => `${company.ticker} ${company.name}（${company.status}${company.pending_reason ? `：${company.pending_reason}` : ''}）`),
      metric_gaps: metricGaps,
      gap: week.valuation_gap,
    },
  }
}

function firstUniqueTier(tiers, label) {
  for (const values of tiers) {
    if (values.length === 0) continue
    return exactlyOne(values.sort(), label)
  }
  return null
}

// 已凍結（EP61 起 research 消費時存了快照）就沿用那一份，完全不重挑；未凍結才依檔名分層解析。
// 重挑會讓 writing 階段在旁邊多出 ASR 檔或已校對稿出現後悄悄換來源（EP60 實例：research 綁 ep59.mlx-turbo.txt）。
export function selectPriorTranscriptPath({ root, contract, frozenMethods, resolve = resolvePriorActualTranscript }) {
  const frozen = frozenMethods?.get('prior_actual_transcript')
  if (frozen) return frozen.source_path
  return resolve(root, contract)
}

export function resolvePriorActualTranscript(podcastDir, contract) {
  const priorEpisode = contract.registry.previous_published_episode
  const registryPath = contract.sources.episodeRegistry.path
  let registry
  try {
    registry = JSON.parse(fs.readFileSync(registryPath, 'utf8'))
  } catch (error) {
    fail(`episode-registry.json 無法讀取 prior actual transcript：${error.message}`)
  }
  const priorEntry = registry.episodes?.[priorEpisode]
  if (!priorEntry) fail(`previous_published_episode=${priorEpisode} 不在 registry`)
  if (priorEntry.status !== 'published') {
    fail(`previous_published_episode=${priorEpisode} status=${String(priorEntry.status)}，不是 published`)
  }

  // previous_published_episode 是建立本集當下的快照，前集後來補上架不會改舊鏈。
  // 實錄回看要找播出日前「最近已有 actual」的已發布集，不能由快照鏈跳過新上架集。
  const airDate = contract.registry.air_date
  let candidates = Object.entries(registry.episodes ?? {})
    .filter(([episode, entry]) => /^ep\d+$/u.test(episode)
      && entry?.status === 'published'
      && /^\d{4}-\d{2}-\d{2}$/u.test(entry.air_date ?? '')
      && /^\d{4}-\d{2}-\d{2}$/u.test(airDate ?? '')
      && entry.air_date < airDate)
    .sort((a, b) => b[1].air_date.localeCompare(a[1].air_date)
      || Number(b[0].slice(2)) - Number(a[0].slice(2)))
    .map(([episode]) => episode)
  if (candidates.length === 0) {
    // 舊 fixture 沒有 air_date 時仍沿快照鏈；循環或非 published 必須判紅。
    const visited = new Set()
    candidates = []
    let cursor = priorEpisode
    while (cursor) {
      if (visited.has(cursor)) fail(`previous_published_episode 形成循環：${cursor}`)
      visited.add(cursor)
      const entry = registry.episodes?.[cursor]
      if (!entry) fail(`previous_published_episode=${cursor} 不在 registry`)
      if (entry.status !== 'published') fail(`previous_published_episode=${cursor} status=${String(entry.status)}，不是 published`)
      candidates.push(cursor)
      cursor = entry.previous_published_episode
    }
  }

  const byAuthority = Number(contract.episode) >= PRIOR_TRANSCRIPT_BINDING_FIRST_EPISODE
  for (const episode of candidates) {
    const selected = episodeActualTranscript(podcastDir, episode, { byAuthority })
    if (selected) return selected
  }
  fail(`prior actual transcript 找不到已發布且有 actual 逐字稿的前集（已查 ${candidates.join(' → ')}）`)
}

// 某一集自己的 actual 逐字稿（ep<N>/<檔名>），沒有就回 null。前集回看與上一個週五實錄共用。
// EP61 起不再依檔名分層猜（舊註解稱 md「已校對」，實檔寫的是 ASR 初稿）：先驗明文權威，
// 沒有權威時同 bytes 的別名視為一份；內容不同的多份就擋下要求明確選擇（D-v2 第 4 項 metadata 第二步）。
function episodeActualTranscript(podcastDir, episode, { byAuthority, label = 'prior actual transcript' }) {
  if (byAuthority) {
    let authority
    let groups
    try {
      authority = readTranscriptAuthority(podcastDir, episode)
      groups = authority ? null : listTranscriptCandidates(podcastDir, episode)
    } catch (error) {
      fail(`${label} ${episode} 權威鏈驗不過，不退回檔名解析：${error.message}`)
    }
    if (authority) return authority.path
    if (groups.length === 0) return null
    // 只有一份候選也不是已選定：首次消費必須先有明文選擇收據與指標（Codex R9 N5；R8 契約原文）。
    fail(`${label} ${episode} 尚未明文選定（候選 ${groups.length} 份，同 bytes 已合併），不依檔名猜：`
      + formatTranscriptCandidates(groups)
      + `。先列候選：node tools/select-prior-transcript.mjs ${episode} --list；`
      + `非產出方檢視後選定：node tools/select-prior-transcript.mjs ${episode} --path <path> --sha256 <sha256> --reason <理由> --by <實際選擇者>`)
  }
  let names
  try {
    names = episodeFileNames(podcastDir, episode)
  } catch (error) {
    fail(`${label} 無法掃描 ${episode}：${error.message}`)
  }
  const selected = firstUniqueTier(
    // EP60 以前沿用舊分層：md 排在多份 ASR .txt sidecar 前面（舊判斷，不代表 md 已人工聽校）。
    transcriptCandidateTiers(names, episode),
    `${label} ${episode}`,
  )
  return selected ? `${episode}/${selected}` : null
}

function callsById(rows, label) {
  if (!Array.isArray(rows)) fail(`${label} 必須是陣列`)
  const calls = new Map()
  for (const row of rows) {
    if (typeof row?.call_id !== 'string' || !row.call_id.trim()) fail(`${label} 缺 call_id`)
    if (calls.has(row.call_id)) fail(`${label} call_id 重複：${row.call_id}`)
    calls.set(row.call_id, row)
  }
  return calls
}

function resolveFridayCallSources(podcastDir, episodeArg, missingHint, makeReceipt) {
  const verdictPath = `${episodeArg}/verdicts.computed.json`
  const { value: verdicts } = readJsonInput(podcastDir, verdictPath, 'verdicts', missingHint)
  const parent = verdicts.parent_population
  if (typeof parent !== 'string' || !/^ep\d+\/published-calls\.json$/.test(parent)) {
    fail(`verdicts.parent_population 必須是 ep<N>/published-calls.json，收到「${String(parent ?? '')}」`)
  }
  const contractsPath = parent.replace(/published-calls\.json$/, 'forecast-contracts.json')
  if (verdicts.source_contracts !== contractsPath) {
    fail(`verdicts.source_contracts 必須 exact 等於 ${contractsPath}`)
  }
  const { value: contracts } = readJsonInput(podcastDir, contractsPath, 'source_forecast_contracts')
  if (contracts.parent_population !== 'published-calls.json') {
    fail(`${contractsPath}.parent_population 必須是 published-calls.json`)
  }
  const frozen = parent.replace(/published-calls\.json$/, 'frozen-calls.json')
  const { value: published } = readJsonInput(podcastDir, parent, 'parent_published_calls')
  const { value: frozenCalls } = readJsonInput(podcastDir, frozen, 'source_frozen_calls')
  const allParent = callsById(published.calls, 'parent_published_calls.calls')
  // 和 compute-verdicts 相同：只取公開 scored 母體，再由逐檔契約找原尺。
  // 不掃 unused profiles，也不把 post-result effective profile 當 issuance authority。
  const scored = new Map([...allParent].filter(([, call]) => call.scored !== false))
  const sourceCalls = callsById(contracts.contracts, 'source_forecast_contracts.contracts')
  const frozenById = callsById(frozenCalls.calls, 'source_frozen_calls.calls')
  const results = callsById(verdicts.results, 'verdicts.results')
  for (const [label, rows] of [['source_forecast_contracts', sourceCalls], ['verdicts', results]]) {
    if (rows.size !== scored.size || [...rows.keys()].some((id) => !scored.has(id))) {
      fail(`${label} call_id 與 published scored 母體不一致`)
    }
  }
  const snapshots = contracts.profile_snapshots
  if (!snapshots || typeof snapshots !== 'object' || Array.isArray(snapshots)) {
    fail(`${contractsPath}.profile_snapshots 必須是 object`)
  }
  let issuanceRef = null
  for (const id of scored.keys()) {
    const profileId = sourceCalls.get(id).contract_profile
    if (typeof profileId !== 'string' || !Object.hasOwn(snapshots, profileId) ||
        !snapshots[profileId] || typeof snapshots[profileId] !== 'object' || Array.isArray(snapshots[profileId])) {
      fail(`${id} source contract_profile 找不到 profile snapshot`)
    }
    if (!frozenById.has(id)) fail(`source_frozen_calls call_id 與 published scored 母體不一致：${id}`)
    if (frozenById.get(id).contract_profile !== profileId) fail(`${id} frozen contract_profile 與 source contract 不一致`)
    const result = results.get(id)
    if ((result.verdict !== 'data_pending' || Object.hasOwn(result, 'issuance_profile')) &&
        result.issuance_profile !== profileId) {
      fail(`${id} verdicts.issuance_profile 與 source contract 不一致`)
    }
    const profile = snapshots[profileId]
    if (!Object.hasOwn(profile, 'issuance_ref') && profile.direction !== 'research_mainline_settlement') continue
    const ref = profile.issuance_ref
    if (!ref || typeof ref !== 'object' || Array.isArray(ref) || typeof ref.path !== 'string' ||
        !ref.path.startsWith(`${parent.split('/')[0]}/`) || ref.path.split('/').some((part) => !part || part === '.' || part === '..')) {
      fail(`${id} issuance_ref.path 必須指向來源集內的原件`)
    }
    if (typeof ref.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(ref.sha256)) {
      fail(`${id} issuance_ref.sha256 必須是小寫 64 位 sha256`)
    }
    if (issuanceRef && (issuanceRef.path !== ref.path || issuanceRef.sha256 !== ref.sha256)) {
      fail('used profile 的 issuance_ref 不一致；不得靜默選一份')
    }
    issuanceRef = ref
  }
  const receipts = [makeReceipt('source_forecast_contracts', contractsPath)]
  if (issuanceRef) {
    const receipt = makeReceipt('source_research_mainline_issuance', issuanceRef.path)
    if (receipt.sha256 !== issuanceRef.sha256) fail(`source_research_mainline_issuance SHA 漂移：${issuanceRef.path}`)
    receipts.push(receipt)
  }
  return { parent, frozen, receipts }
}

function resolveEditorialIntake(podcastDir, contract) {
  const candidates = [
    { phase: 'preclose', path: `${contract.episodeArg}/editorial-intake.preclose.json` },
    { phase: 'late-start', path: `${contract.episodeArg}/editorial-intake.late-start.json` },
  ]
  const present = candidates.filter((candidate) => {
    try {
      fs.lstatSync(path.join(path.resolve(podcastDir), candidate.path))
      return true
    } catch (error) {
      if (error.code === 'ENOENT') return false
      fail(`editorial_intake 無法檢查 ${candidate.path}：${error.message}`)
    }
  })
  if (present.length !== 1) {
    fail(
      'editorial_intake 候選底必須恰有一個 preclose 或 late-start，' +
      `實際 ${present.length} 個${present.length ? `：${present.map((item) => item.path).join('、')}` : ''}`,
    )
  }
  const selected = present[0]
  if (selected.phase === 'late-start') {
    const deltaPath = path.join(podcastDir, contract.episodeArg, 'editorial-intake.postclose-delta.json')
    try {
      fs.lstatSync(deltaPath)
      fail('late-start 與 postclose delta 不得並存')
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
  }
  const checked = checkEditorialIntake({
    podcastDir,
    episodeArg: contract.episodeArg,
    phase: selected.phase,
  })
  if (checked.status !== 'PASS') {
    fail(`editorial_intake ${selected.phase} validation BLOCK：${checked.errors.join('；')}`)
  }
  const { value: base } = readJsonInput(podcastDir, selected.path, 'editorial_intake')
  const sourcePairs = []
  const basePrefix = `${contract.episodeArg}/editorial-intake-sources/${selected.phase}/`
  for (const source of base.source_receipts) {
    if (!/^[a-z][a-z0-9_]*$/u.test(source.id) || !source.path.startsWith(basePrefix)) {
      fail('intake source 必須是具名的本集 immutable 來源檔案')
    }
    const resolved = resolveRegularInput(podcastDir, source.path, `intake source ${source.id}`)
    if (resolved.relative !== source.path || !resolved.relative.startsWith(basePrefix)) {
      fail('intake source 必須使用本集 canonical path，不接受路徑別名')
    }
    if (crypto.createHash('sha256').update(fs.readFileSync(resolved.absolute)).digest('hex') !== source.sha256) {
      fail(`intake source SHA 漂移：${source.path}`)
    }
    sourcePairs.push([`intake_${source.id}`, source.path])
  }
  const postclosePairs = []
  if (selected.phase === 'preclose' && (contract.slotType === 'fri' || isCodeFirst(contract))) {
    const deltaPath = `${contract.episodeArg}/editorial-intake.postclose-delta.json`
    const { value: delta } = readJsonInput(podcastDir, deltaPath, 'editorial_intake_postclose')
    const postclose = checkEditorialIntake({ podcastDir, episodeArg: contract.episodeArg, phase: 'postclose' })
    if (postclose.status !== 'PASS') {
      fail(`editorial_intake postclose validation BLOCK：${postclose.errors.join('；')}`)
    }
    postclosePairs.push(['editorial_intake_postclose', deltaPath])
    const prefix = `${contract.episodeArg}/editorial-intake-sources/postclose/`
    for (const source of delta.current_source_receipts) {
      if (!/^[a-z][a-z0-9_]*$/u.test(source.id) || !source.path.startsWith(prefix)) {
        fail('postclose source 必須是具名的本集 immutable editorial-intake-sources/postclose 檔案')
      }
      const resolved = resolveRegularInput(podcastDir, source.path, `postclose source ${source.id}`)
      if (resolved.relative !== source.path || !resolved.relative.startsWith(prefix)) {
        fail('postclose source 必須使用本集 immutable 目錄內的 canonical path，不接受路徑別名')
      }
      if (crypto.createHash('sha256').update(fs.readFileSync(resolved.absolute)).digest('hex') !== source.sha256) {
        fail(`postclose source SHA 漂移：${source.path}`)
      }
      postclosePairs.push([`postclose_${source.id}`, source.path])
    }
  }
  return { path: selected.path, sourcePairs, postclosePairs }
}

// 只擴充已宣告的本期研究來源；不遍歷 release scan，也不把歷史結算列為錄音前置。
function currentResearchReceipts(root, contract, receipts, makeReceipt) {
  const contractPath = `${contract.episodeArg}/forecast-contracts.json`
  if (!receipts.some((receipt) => receipt.path === contractPath)) return []
  const { value: forecast } = readJsonInput(root, contractPath, 'current_forecast_contracts')
  if (forecast.selection_policy?.hybrid_selection_authority?.contract_version === Q1_TRIAL_CONTRACT) {
    const { value: scan } = readJsonInput(root, `${contract.episodeArg}/biaotai-scan.json`, 'current_trial_scan')
    return trialSourceFiles(root, scan).map((file, i) => makeReceipt(`current_q1_trial_${i}`, file))
  }
  const ref = forecast.selection_policy?.hybrid_selection_authority?.q1?.issuance_ref
  if (ref === undefined) return []
  const expectedPath = `${contract.episodeArg}/research-mainline-shadow-issuance.json`
  if (ref?.path !== expectedPath || !/^[a-f0-9]{64}$/u.test(ref?.sha256 ?? '')) {
    fail('current research issuance_ref 必須指向本集 canonical 原件與 SHA')
  }
  const receipt = makeReceipt('current_research_mainline_issuance', ref.path)
  if (receipt.sha256 !== ref.sha256) fail('current research issuance SHA 漂移')
  const { value: issuance } = readJsonInput(root, ref.path, receipt.role)
  if (issuance.episode !== contract.episodeArg || issuance.selection_date !== contract.registry.air_date) {
    fail('current research issuance episode／selection_date 與本集不一致')
  }
  timestampMs(issuance.issued_at, 'current research issuance.issued_at')
  if (!Array.isArray(issuance.source_refs) || issuance.source_refs.length === 0) {
    fail('current research issuance 必須有 source_refs')
  }
  const patterns = {
    MAINLINE: 'research-mainline-thesis',
    UNIVERSE: 'research-mainline-candidate-universe',
    CODEX_MEMO: 'research-mainline-codex',
    CLAUDE_MEMO: 'research-mainline-claude',
    MUTUAL_REVIEW: 'research-mainline-mutual-review',
  }
  const extra = [receipt]
  const seen = new Set()
  for (const source of issuance.source_refs) {
    const basename = patterns[source?.role]
    const extension = source?.role === 'UNIVERSE' ? 'json' : 'md'
    const expected = `${contract.episodeArg}/${basename}-${contract.registry.air_date}.${extension}`
    if (!basename || source.path !== expected || seen.has(source.role)) {
      fail('current research source 必須是本集、同日期、唯一 role 的研究原件；不開放 release 檔案')
    }
    seen.add(source.role)
    const input = makeReceipt(`current_research_${source.role.toLowerCase()}`, source.path)
    if (input.sha256 !== source.sha256) fail(`current research source SHA 漂移：${source.path}`)
    extra.push(input)
  }
  return extra
}

function candidateFinancialReceipts(root, contract, receipts, makeReceipt, documents = false) {
  const marketHistory = documents === 'market'
  const role = marketHistory ? 'research_market_history' : documents ? 'research_documents' : 'candidate_financials'
  const relative = `${contract.episodeArg}/editorial-intake-sources/research/${marketHistory ? 'market-history' : documents ? 'research-documents' : 'candidate-financials'}.json`
  if (!fs.existsSync(path.join(root, relative))) return []
  const { value: material } = readJsonInput(root, relative, role)
  if (material.episode !== contract.episodeArg || material.as_of_date !== contract.registry.air_date ||
      !Array.isArray(material[documents && !marketHistory ? 'documents' : 'candidates']) || material[documents && !marketHistory ? 'documents' : 'candidates'].length === 0 ||
      !Array.isArray(material.source_receipts) || material.source_receipts.length === 0) {
    fail('candidate_financials 必須是本集當期、非空候選與原始來源')
  }
  const retrievedMs = timestampMs(material.retrieved_at, `${role}.retrieved_at`)
  if (retrievedMs > Date.now()) fail(`${role}.retrieved_at 不得在未來`)
  const taipeiDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(retrievedMs))
  if (material.retro_collected !== (taipeiDay > material.as_of_date)) fail(`${role}.retro_collected 與實際取得日不符`)
  if (!documents) {
    const selection = resolveMaterialCandidates({ podcastRoot: root, episodeArg: contract.episodeArg })
    const ids = material.candidates.map((candidate) => candidate?.stock_id).sort()
    if (JSON.stringify(ids) !== JSON.stringify(selection.stockIds)) {
      fail('candidate_financials 候選與本期研究集合不一致；缺資料須逐檔標記，不得丟掉候選')
    }
    const canonicalRefs = (refs) => Array.isArray(refs)
      ? refs.map(({ path: refPath, sha256, bytes }) => ({ path: refPath, sha256, bytes })).sort((a, b) => a.path.localeCompare(b.path))
      : null
    if (JSON.stringify(canonicalRefs(material.selection_context?.source_refs)) !== JSON.stringify(canonicalRefs(selection.sourceRefs))) {
      fail('candidate_financials selection_context 與本期來源截點不一致；請由 prepare 重新產製')
    }
  }
  const extra = [makeReceipt(role, relative)]
  if (marketHistory) {
    for (const ref of material.selection_source_refs ?? []) {
      if (!['data/sector-taxonomy.json', `${contract.episodeArg}/reveal-daily.json`, 'holdings-disclosure-ledger.json'].includes(ref.path)) fail('market history selection ref 越出固定範圍')
      const input = makeReceipt(`research_market_context_${extra.length}`, ref.path)
      if (input.sha256 !== ref.sha256 || input.bytes !== ref.bytes) fail('market history selection ref 漂移')
      if (!receipts.some((receipt) => receipt.path === input.path)) extra.push(input)
    }
  }
  const seen = new Map([...receipts, ...extra].map((receipt) => [receipt.path, receipt]))
  for (const source of material.source_receipts) {
    // Raw receipt 只能開原料所在目錄；不遞迴任意 Markdown 或 producer path。
    if (typeof source.path !== 'string' || source.path.split('/').some((part) => !part || part === '.' || part === '..') ||
        !(source.path.startsWith(`${contract.episodeArg}/editorial-intake-sources/research/`) ||
          /^data\/raw\/[a-f0-9]{64}\.(json|html|pdf|txt)$/u.test(source.path))) {
      fail('candidate_financials source 必須是 canonical 研究原料路徑')
    }
    if (source.fetched_at !== undefined && (timestampMs(source.fetched_at, `${role} source.fetched_at`) > Date.now())) {
      fail(`${role} source.fetched_at 不得在未來`)
    }
    const input = seen.get(source.path) ?? makeReceipt(`${role.slice(0, -1)}_source_${extra.length}`, source.path)
    if (input.sha256 !== source.sha256 || input.bytes !== source.bytes) {
      fail(`candidate_financials source SHA／bytes 漂移：${source.path}`)
    }
    if (!seen.has(source.path)) extra.push(input)
    seen.set(source.path, input)
  }
  return extra
}

function researchNewsReceipts(root, contract, receipts, makeReceipt) {
  if (!isCodeFirst(contract)) return []
  const relative = `${contract.episodeArg}/editorial-intake-sources/research/research-news.json`
  const { value: news } = readJsonInput(root, relative, 'research_news')
  if (news.version !== 'research-news/v1' || news.episode !== contract.episodeArg ||
      news.as_of_date !== contract.registry.air_date || !Array.isArray(news.articles) ||
      !Array.isArray(news.coverage) || !news.coverage.length || !Array.isArray(news.gaps) ||
      !Array.isArray(news.source_receipts)) fail('research_news 必須是本集當期、含 coverage/gaps 的原料 manifest')
  const retrieved = timestampMs(news.retrieved_at, 'research_news.retrieved_at')
  if (retrieved > Date.now()) fail('research_news.retrieved_at 不得在未來')
  const retrievedDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(retrieved))
  if (news.retro_collected !== (retrievedDay > news.as_of_date)) fail('research_news.retro_collected 與取得日不符')
  if (!news.source_receipts.length && !news.gaps.length) fail('research_news 沒有原件時必須明列抓取失敗')
  const extra = [makeReceipt('research_news', relative)]
  const seen = new Map(receipts.map((ref) => [ref.path, ref]))
  const rawItems = new Map()
  for (const source of news.source_receipts) {
    if (!NEWS_SOURCES.some((entry) => entry.url === source.source_url)) fail('research_news source URL 不在固定來源')
    if (timestampMs(source.fetched_at, 'research_news source.fetched_at') !== retrieved) fail('research_news raw 取得時刻與 manifest 不符')
    if (!/^data\/raw\/[a-f0-9]{64}\.txt$/u.test(source.path ?? '')) fail('research_news raw 路徑必須是 content-addressed 原件')
    const input = seen.get(source.path) ?? makeReceipt(`research_news_source_${extra.length}`, source.path)
    if (input.sha256 !== source.sha256 || input.bytes !== source.bytes) fail('research_news raw SHA／bytes 漂移')
    if (!seen.has(input.path)) extra.push(input)
    seen.set(input.path, input)
    rawItems.set(input.path, parseRssItems(fs.readFileSync(path.join(root, input.path), 'utf8')))
  }
  for (const source of news.selection_context?.source_refs ?? []) {
    if (!receipts.some((ref) => ref.path === source.path) && ![
      `${contract.episodeArg}/editorial-intake-sources/research/material-coverage.json`,
      `${contract.episodeArg}/research-mainline-candidate-universe-${contract.registry.air_date}.json`,
    ].includes(source.path)) fail('research_news context 越出本集已綁研究範圍')
    const input = receipts.find((ref) => ref.path === source.path)
      ?? makeReceipt(`research_news_context_${extra.length}`, source.path)
    if (input.sha256 !== source.sha256 || input.bytes !== source.bytes) fail('research_news selection context 漂移')
    if (!seen.has(input.path)) extra.push(input)
    seen.set(input.path, input)
  }
  for (const article of news.articles) {
    const ref = news.source_receipts.find((source) => source.path === article.raw_ref?.path)
    if (!ref || ref.sha256 !== article.raw_ref.sha256 || ref.bytes !== article.raw_ref.bytes) fail('research_news article 缺對應 raw receipt')
    let link
    try { link = new URL(article.link) } catch { fail('research_news article link 不合法') }
    if (!['https:', 'http:'].includes(link.protocol) || link.username || link.password) fail('research_news article link 不合法')
    const item = rawItems.get(ref.path).find((row) => row.title === article.title && row.link === article.link &&
      row.pubDate === article.publication_date_raw && row.description === article.description)
    if (!item || Date.parse(item.pubDate) !== Date.parse(article.publication_date_iso) ||
        article.source !== (item.source || NEWS_SOURCES.find((entry) => entry.url === ref.source_url).publisher)) {
      fail('research_news article 與 RSS 原件不一致')
    }
    const published = timestampMs(article.publication_date_iso, 'research_news article date')
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(published))
    if (published > retrieved || day > news.as_of_date || Date.parse(news.as_of_date) - Date.parse(day) > 14 * 86400000 || article.full_text_available !== false ||
        article.use_policy !== 'whitelisted_source_media_claim_unverified') fail('research_news 新聞日期或證據層級不合法')
  }
  return extra
}

function timestampMs(value, label) {
  const match = typeof value === 'string' && value.match(
    /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/u,
  )
  if (!match) fail(`${label} 必須是帶時區的 ISO timestamp`)
  const date = new Date(`${match[1]}T00:00:00Z`)
  const ms = Date.parse(value)
  if (!Number.isFinite(ms) || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== match[1] ||
      Number(match[2]) > 23 || Number(match[3]) > 59 || Number(match[4]) > 59) {
    fail(`${label} 不是有效時間`)
  }
  return ms
}

function recordingResumeEvidence(podcastDir, contract, validatedAt) {
  const relative = `${contract.episodeArg}/production-run-receipt.json`
  resolveRegularInput(podcastDir, relative, 'production_run_receipt')
  resolveRegularInput(podcastDir, 'tools/run-slot.mjs', 'production runner')
  const { receipt } = verifyProductionReceipt({ podcastDir, episodeArg: contract.episodeArg, lane: 'recording' })
  const currentNow = Date.now()
  const timestamp = validatedAt === undefined ? new Date(currentNow).toISOString() : validatedAt
  const checkedAt = timestampMs(timestamp, 'recording_resume.validated_at')
  const startedAt = timestampMs(receipt.started_at, 'recording_resume.original_started_at')
  const completedAt = timestampMs(receipt.completed_at, 'recording_resume.original_completed_at')
  if (startedAt > completedAt || checkedAt < completedAt || checkedAt > currentNow) {
    fail('recording_resume.validated_at 必須介於 original_completed_at 與真正現在之間')
  }
  return {
    original_started_at: receipt.started_at,
    original_completed_at: receipt.completed_at,
    recording_data_status: receipt.recording_data_status,
    release_data_status: receipt.release_data_status,
    validated_at: timestamp,
  }
}

function dailyAnalysisDisposition(podcastDir, requestedPath, airDate, producerOf) {
  const expectedPath = `${DAILY_ROOT}/${airDate}.md`
  if (requestedPath !== undefined && requestedPath !== null && requestedPath !== expectedPath) {
    fail(`--daily-analysis 不得改寫 registry air_date 推導路徑：expected=${expectedPath} actual=${requestedPath}`)
  }
  const producer = producerOf(expectedPath)
  if (producer.lane !== 'none') {
    fail(`daily_analysis 必須歸屬 none lane，實際 ${producer.lane}`)
  }
  const lexical = path.resolve(podcastDir, expectedPath)
  try {
    fs.lstatSync(lexical)
  } catch (error) {
    if (error.code !== 'ENOENT') fail(`daily_analysis 無法檢查：${expectedPath}（${error.message}）`)
    return {
      role: 'daily_analysis',
      path: expectedPath,
      requirement: 'optional',
      state: 'absent',
      producer_lane: producer.lane,
      consumable: false,
      reason: 'not_present_at_prepare',
    }
  }
  const resolved = resolveRegularInput(podcastDir, expectedPath, 'daily_analysis')
  const bytes = fs.readFileSync(resolved.absolute)
  if (bytes.length === 0) fail(`daily_analysis 不得為空檔：${resolved.relative}`)
  const text = bytes.toString('utf8')
  const firstLine = text.split(/\r?\n/u, 1)[0].trim()
  const narration = /^(?:I'll|I will|Let me|First,? I|我(?:先|會|將)|首先(?:我|先))/iu
  if (narration.test(firstLine)) {
    fail(`daily_analysis 首行不得是 agent 操作自述：${firstLine}`)
  }
  const metadata = /^<!--\s*as_of:\s*(\d{4}-\d{2}-\d{2})\s*-->$/u.exec(firstLine)
  if (!metadata) {
    fail(`daily_analysis 首行必須是 <!-- as_of: ${airDate} --> metadata`)
  }
  if (metadata[1] !== airDate) {
    fail(`daily_analysis as_of 漂移：registry=${airDate} metadata=${metadata[1]}`)
  }
  return {
    role: 'daily_analysis',
    path: resolved.relative,
    requirement: 'optional',
    state: 'present',
    producer_lane: producer.lane,
    consumable: true,
    sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
    bytes: bytes.length,
  }
}

function assertActiveEpisode(contract) {
  const registryPath = contract.sources.episodeRegistry.path
  let registry
  try {
    registry = JSON.parse(fs.readFileSync(registryPath, 'utf8'))
  } catch (error) {
    fail(`episode-registry.json 無法讀取 active episode：${error.message}`)
  }
  if (registry.active_episode !== contract.episodeArg) {
    fail(`只允許 active_episode：requested=${contract.episodeArg} active=${String(registry.active_episode)}`)
  }
  if (!['planned', 'in_production'].includes(contract.registry.status)) {
    fail(`active episode status 必須是 planned 或 in_production：${contract.episodeArg} status=${String(contract.registry.status)}`)
  }
}

function resolveTrackingUniverseSnapshot(podcastDir, trackingUniverseAuthority) {
  try {
    if (trackingUniverseAuthority === 'canonical') readCurrentTrackingUniverseSnapshot(podcastDir)
    else readBoundTrackingUniverseSnapshot(podcastDir)
  } catch (error) {
    fail(error.message)
  }
  return TRACKING_SNAPSHOT_PATH
}

// EP55 起補綁的方法規範原件。這批不是新規範，是把「已經被現行 canonical 引用、卻沒有收據」
// 的檔補成鎖定來源：cowork-workflow.md 說「詳細門檻依 production-guideline.md 的族群榜LOCK」、
// episode-workflow.md 說「細部指令與 gates 見 EPISODE-PLAYBOOK.md」，兩處都是有引用無 SHA —
// 被引的檔改掉，brief 不會紅，Cowork 讀到的是哪一版沒人知道。
// 綁定＝釘 path/SHA/bytes，不等於要 Cowork 接管圖卡／短影音／最終 handoff：那三份是下游協作
// 參照，主責仍在 Code；讀序與責任邊界寫在 guardrails.source_policy，與「必綁」分開。
// EP54 以前不追綁：EP54 已錄原件與已凍結 brief 不因新 required input 重寫。
const METHOD_CANONICAL_FIRST_EPISODE = 55
export function bindsMethodCanonical(contract) {
  return Number(contract.episode) >= METHOD_CANONICAL_FIRST_EPISODE
}

// 「必綁」與「先讀哪一份」是兩件事，所以分開寫：required_inputs 一律七份釘死 SHA；
// 這裡只決定讀序與責任邊界，讓兩階段讀到的是同一套語意但不同的優先序。
// 讀序的依據是 INDEX.md 的〈AI 讀檔優先序〉：企劃 gate → 工序 → 口播規範 → 圖卡 → 短影音。
const METHOD_CANONICAL_READ_ORDER = Object.freeze({
  research:
    '方法規範讀序（research）：先 ep_planning_checklist 的開工 gate（上一集與上個同型集、集型鎖定、主題 Ledger 防重講），'
    + '再 episode_playbook 的工序與交付相依，最後 production_guideline 取族群榜 LOCK 與數據口徑的判準；'
    + '研究階段只取判準，不在研究包裡寫成口播句。',
  writing:
    '方法規範讀序（writing）：先 production_guideline 與 voice_profile 的口播格式、族群榜口播輸出 LOCK 與去 AI 規則，'
    + '再回 ep_planning_checklist 確認集型鎖定沒被寫歪，episode_playbook 只用來對交付相依；'
    + '規範是寫法約束，不是本集素材，不得把規範原文當成內容寫進稿裡。',
})

// EPISODE-PLAYBOOK.md 有自述的失效段：〈EP53 起的工序覆蓋規則〉把「Code 先各寫完整 memo／主寫者輪替／
// 11:00 選題、12:30 完稿／錄後才做標題」標成 EP50–52 legacy，但那些段落仍留在 §4 的表裡。
// 綁一份 70KB 的檔而不點名失效段，等於把 legacy 分工重新餵回來 — 這條就是為了擋這件事。
const METHOD_CANONICAL_LEGACY_GUARD =
  '六份方法規範裡的舊分工不得覆蓋現行分工：EPISODE-PLAYBOOK.md §4「研究與生產分工」的主寫者輪替、'
  + '時刻表與「錄後才做標題」是 EP50–52 legacy，該檔開頭的〈EP53 起的工序覆蓋規則〉已宣告不適用新集；'
  + '現行分工只認 episode-workflow.md、editorial-method.md 與 cowork-workflow.md。讀到衝突就照現行做，'
  + '把衝突段落與檔名寫進 review.md 回報 Code，不自行改課表、不換主寫、不重排錄音時刻。'

// 綁進來不等於接管。這條分清「為什麼給你看」與「誰負責交」，避免六份全綁被讀成主責移轉。
const METHOD_CANONICAL_DOWNSTREAM_SCOPE =
  'card_format_system、short_video_tagging、handoff_gate 是下游協作參照，不移轉主責：圖卡、短影音段落、'
  + '逐字稿與最終發布 handoff 仍由 Code 負責；給你看是為了讓口播段落切得出短影音、口徑與圖卡一致。'
  + 'handoff_gate 只管錄後 HANDOFF READY 與發布成品，該檔自述「錄前口播稿以 check-recording-ready.mjs 的 '
  + 'DRAFT READY 交錄音，不必先等圖卡、標題、逐字稿或本表全綠」；release 紅燈不得倒灌成錄音 blocker。'

function methodCanonicalPolicies(contract, phase) {
  if (!bindsMethodCanonical(contract)) return []
  return [
    METHOD_CANONICAL_READ_ORDER[phase],
    METHOD_CANONICAL_LEGACY_GUARD,
    METHOD_CANONICAL_DOWNSTREAM_SCOPE,
  ]
}

// EP55 起補綁的口吻校準原件。這兩份 2026-09-12 才升格到 podcast 根層，現行 canonical 一份都沒指到：
// cowork-workflow.md、editorial-method.md 與已綁的 voice-profile-奎叔.md 三份都查不到「詞庫／回看上一集／
// 拒唸」任一關鍵詞，而正式排程是 persist_session:false —— 每次全新 session、零對話記憶。不綁進 brief，
// 2026-09-11 那批口吻裁決與 v2 詞庫對新 session 就是不可達，EP55 會用與 EP54 完全相同的資訊寫稿。
// 機制沿用方法規範那批（path／SHA／bytes 釘死，缺檔或漂移判紅），但刻意分成獨立清單而不併進
// METHOD_CANONICAL_INPUTS：讀序不同（口吻規範與回看步驟要先於動筆，方法規範是判準）、位階也不同
// （方法規範的位階問題是「舊 legacy 不得覆蓋現行」，這兩份的位階問題是「不得逕自覆寫 voice_profile」）。
// 併進去會讓 METHOD_CANONICAL_READ_ORDER／LEGACY_GUARD／DOWNSTREAM_SCOPE 三段文案同時失真。
// EP54 不追綁：已錄原件與已凍結 brief 不因新 required input 重寫。
const VOICE_CALIBRATION_FIRST_EPISODE = 55
export function bindsVoiceCalibration(contract) {
  return Number(contract.episode) >= VOICE_CALIBRATION_FIRST_EPISODE
}

// research phase 原本用 role 名的 /audience|voice/ 子字串擋口吻原料。voice_lexicon 會命中那條 regex，
// 所以允許清單必須跟著綁定一起長，否則 builder 端直接 fail、checker 端報 leak，兩邊都紅。
// builder 與 check-cowork-brief.mjs 都呼叫這個 export；research 允許角色只在此維護。
// checker 的 writing 必填角色是不同契約，不是 research 允許清單的副本。
export function researchVoiceRoleLeaks(roles, contract) {
  const allowed = new Set([
    ...(isCodeFirst(contract) ? ['voice_profile', 'audience_and_tone'] : []),
    ...(bindsVoiceCalibration(contract) ? VOICE_CALIBRATION_INPUTS.map(([role]) => role) : []),
  ])
  return roles.filter((role) => /audience|voice/u.test(role) && !allowed.has(role))
}

// 讀序：兩份都排在「動筆之前」，但研究階段與寫稿階段要做的事不同，所以分開寫。
// 研究階段綁定的用途是釘住 SHA 與先知道拒唸詞，不是在研究包裡練口播句；
// 寫稿階段才真的執行 pre-write-transcript-review.md 的回看程序；第 1 項（開場是生活還是直接進盤）
// 只入 review 記錄用途，不用來預測或決定本集開場——開場一律固定招呼語＋直接進主命題。
const VOICE_CALIBRATION_READ_ORDER = Object.freeze({
  research:
    '口吻校準讀序（research）：依 cowork_workflow 的每階段讀序，本檔與 editorial_method 之後才讀這兩份。'
    + '先讀 voice_lexicon 的 A 區四象限專名（週三稿不得借用）與 C 區裡本人已裁定的拒唸詞，避免研究包先把'
    + '本人否決過的講法寫成既定用語；並讀 G 區的本人裁示及效力邊界。再讀 pre_write_transcript_review，知道寫稿階段會拿上一集實錄回頭比對什麼，'
    + '研究包就把可能被跳過的段落與數字先標出來。研究階段只取判準與禁用詞，不在研究包裡寫成口播句；'
    + '本集新詞候選只寫進 cowork/review.md，不回寫詞庫檔本身（v2 候選區是 E 區，D 區是歸屬備查；'
    + '回看規範裡「更新詞庫／D 區」是舊操作，不直接執行）。',
  writing:
    '口吻校準讀序（writing）：依 cowork_workflow 的每階段讀序，本檔之後、讀 staged research pack 之前先做這兩份。'
    + 'pre_write_transcript_review 的回看程序是寫稿的第一個實作動作——用最近一集「已經有逐字稿」的那一集'
    + '（不是機械地集號減一），把四項輸出（開場是生活還是直接進盤／他跳過的段落／他自己加的段落／數字對不上的）'
    + '摘三到五行寫進本集 cowork/review.md；第一項只入記錄，不用來預測或決定本集開場——開場一律固定招呼語'
    + '「大家好，歡迎收聽韭菜之聲，我是奎叔。」再直接進主命題，生活開場留本人臨場決定。接著讀 voice_lexicon：B 區是他的詞；'
    + '再讀 G 區逐條裁示與效力邊界，不能只查 B／C 詞彙。C 區只有本人已明確裁定的那幾個（各位好、我手上、先講清楚、醜話講在前面、一句話版本）不得寫進稿，'
    + '「老實說／坦白講」依本人裁示可自然使用。2026-09-12 本人已裁示：口播不放免責聲明，'
    + '免責保留於 Podcast 節目描述；不在口播收尾加「觀念分享、非投資建議、不報明牌」的免責套句。'
    + '用散戶視角、與大戶座談、韭菜之力等標語不因這項免責裁示一併增刪，沿 cowork_workflow 現行分工。'
    + '兩份都先於動筆，規範本身不是本集素材，不得把規範原文寫進稿裡。落差報告跑不出來只記缺件，'
    + '不阻擋寫稿、不升級成錄音 blocker。',
})

// 排程 session 沒有「原對話」這個載體。cowork-workflow.md 現行文字仍寫「本人在原對話選定的口吻」，
// 那句指向不存在的東西 —— 這條就是把口吻的唯一權威改成落檔路徑，擋掉「依原對話口吻」這種不可查證的宣稱。
const VOICE_CALIBRATION_NO_PRIOR_CONVERSATION =
  '口吻結論只認落檔，不認記憶：本次 session 沒有任何先前對話，詞庫以 voice_lexicon 為準、寫稿前的比對程序以 '
  + 'pre_write_transcript_review 為準，完整裁決與證據見 review/ep53-full-replay-20260910/review.md §13.13、§13.18。'
  + '不得宣稱「依原對話選定的口吻」或引用任何未落檔的口吻共識；找不到落檔依據就照這兩份做，並把缺口寫進 review.md。'

// voice_lexicon 與 voice_profile 都描述同一個人的口吻，但主責不同：voice-profile-奎叔.md 屬 Code，
// 詞庫與回看規範依 R036／R041 屬 Cowork；消費當集已綁原件時只回報，下一輪綁定前才由維護者更新。不寫清楚就會變成
// Cowork 拿詞庫去覆寫 profile，或反過來拿舊 profile 把新裁決洗掉。
const VOICE_CALIBRATION_AUTHORITY =
  'voice_lexicon 與 pre_write_transcript_review 是被鎖 SHA 的口吻來源，位階與 voice_profile／audience_and_tone 並列，'
  + '不覆寫也不被覆寫：voice-profile-奎叔.md 的維護權屬 Code，Cowork 不得直接改它；'
  + 'voice-lexicon-奎叔.md 與 pre-write-transcript-review.md 的維護權屬 Cowork，Code 只提反證與修訂工單。'
  + '衝突時本人已落檔的裁決大於統計：稿錄落差只是人工核對的候選，不能直接當「拒唸」，也不能拿新統計自動覆蓋'
  + '本人裁示（「先講清楚」稿錄皆有 1 集卻是本人親自否決的，就是這個方向的反例）。仲裁程序依 cowork_workflow，'
  + '本 brief 不自行裁決；把衝突段落、檔名與本集採用哪一邊寫進 review.md 回報 Code；'
  + 'Cowork 在下一輪綁定前維護詞庫與回看規範，Code 在下一輪綁定前維護 voice-profile-奎叔.md；'
  + '雙方都不中途改已綁 SHA。本集新詞候選只留在 cowork/review.md，綁定、測試與 gate 接線仍由 Code 維護。'

const VOICE_CALIBRATION_PRIORITY =
  `EP55 起另綁 ${VOICE_CALIBRATION_INPUTS.map(([, file]) => file).join('、')} 共 ${VOICE_CALIBRATION_INPUTS.length} 份口吻校準原件；`
  + '它們是口吻與回看程序的 current 落檔權威，不是舊對話的摘要：本次 session 無對話記憶，口吻一律以這兩份為準。'

function voiceCalibrationPolicies(contract, phase) {
  if (!bindsVoiceCalibration(contract)) return []
  return [
    VOICE_CALIBRATION_READ_ORDER[phase],
    VOICE_CALIBRATION_NO_PRIOR_CONVERSATION,
    VOICE_CALIBRATION_AUTHORITY,
  ]
}

function canonicalInputPaths(contract) {
  return [
    ['episode_registry', contract.sources.episodeRegistry.path],
    ['episode_types', contract.sources.episodeTypes.path],
    ['episode_workflow', 'episode-workflow.md'],
    ['editorial_method', 'editorial-method.md'],
    ...(isCodeFirst(contract) ? [
      ['voice_profile', 'voice-profile-奎叔.md'],
      ['audience_and_tone', 'audience-and-tone.md'],
      ...(contract.slotType === 'wed' ? [['error_ledger', 'review/error-ledger.jsonl']] : []),
    ] : []),
    ...(bindsMethodCanonical(contract) ? METHOD_CANONICAL_INPUTS.map(([role, file]) => [role, file]) : []),
    ...(bindsVoiceCalibration(contract) ? VOICE_CALIBRATION_INPUTS.map(([role, file]) => [role, file]) : []),
    ...(Number(contract.episode) >= 55 ? [['owner_rulings', 'decisions/owner-rulings.jsonl']] : []),
    ...(Number(contract.episode) >= 55 && !contract.coworkReplay
      ? [['shared_research', `${contract.episodeArg}/cowork/shared-research.json`]] : []),
  ]
}

// 週五錄前「誰先表態」早版（podcast-biaotai-preview 產出）：有完成標記就鎖標記指的那一組 path／sha256／bytes
// 給主筆消費；沒有就照實記 absent、不可讀。標記檔在但指不到完整的一組＝incomplete（Codex R10／R11 H2）。
// 晚間 release 的正式 biaotai_scan 仍是 deferred，兩者不混用。
export function biaotaiPreviewDisposition(podcastDir, episodeArg) {
  const markerRel = `${episodeArg}/biaotai-preview/${PREVIEW_COMPLETE_FILE}`
  const preview = readCompletePreview(podcastDir, episodeArg)
  if (!preview) {
    return { role: 'biaotai_preview', path: markerRel, requirement: 'optional', state: 'absent', producer_lane: 'preview',
      consumable: false, reason: fs.existsSync(path.resolve(podcastDir, markerRel)) ? 'incomplete_preview_generation' : 'not_present_at_prepare' }
  }
  const jsonRel = preview.jsonRel
  const json = resolveRegularInput(podcastDir, jsonRel, 'biaotai_preview')
  const md = resolveRegularInput(podcastDir, preview.mdRel, 'biaotai_preview_md')
  const jsonBytes = fs.readFileSync(json.absolute)
  const mdBytes = fs.readFileSync(md.absolute)
  if (!jsonBytes.length || !mdBytes.length) fail(`biaotai_preview 不得為空檔：${jsonRel}`)
  const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex')
  return { role: 'biaotai_preview', path: json.relative, requirement: 'optional', state: 'present',
    producer_lane: 'preview', consumable: true, sha256: sha(jsonBytes), bytes: jsonBytes.length,
    md_path: md.relative, md_sha256: sha(mdBytes), md_bytes: mdBytes.length }
}

// 週五第二段開獎對照的「上一個週五實錄」（Codex R18）。prior_actual_transcript 是播出日前最近一集
// 已發布的實錄，週五集時多半是週三，只能拿來對照講稿與口條，不能當上週五。這裡由唯一 resolver
// 找上一個週五，再取那一集自己的實錄；同一天兩集、沒發布、沒有實錄都照實記 absent，不拿別集頂替。
export function parentFridayTranscriptDisposition(podcastDir, contract, producerOf) {
  let registry
  try {
    registry = JSON.parse(fs.readFileSync(contract.sources.episodeRegistry.path, 'utf8'))
  } catch (error) {
    fail(`episode-registry.json 無法讀取 parent friday transcript：${error.message}`)
  }
  const { prior, ambiguous } = resolvePriorFriday(registry.episodes,
    { airDate: contract.registry.air_date, episode: Number(contract.episode) })
  const absent = (reason, extra = {}) => ({ role: 'parent_friday_transcript', requirement: 'optional', state: 'absent',
    consumable: false, reason, ...extra })
  if (ambiguous) return absent('prior_friday_ambiguous', { episode: null, candidates: ambiguous })
  if (!prior) return absent('no_prior_friday', { episode: null })
  if (prior.entry.status !== 'published') return absent('prior_friday_not_published', { episode: prior.episodeArg })
  const selected = episodeActualTranscript(podcastDir, prior.episodeArg,
    { byAuthority: Number(contract.episode) >= PRIOR_TRANSCRIPT_BINDING_FIRST_EPISODE, label: 'parent friday transcript' })
  if (!selected) return absent('transcript_missing', { episode: prior.episodeArg })
  const file = resolveRegularInput(podcastDir, selected, 'parent_friday_transcript')
  const bytes = fs.readFileSync(file.absolute)
  if (!bytes.length) fail(`parent_friday_transcript 不得為空檔：${selected}`)
  return { role: 'parent_friday_transcript', episode: prior.episodeArg, path: file.relative, requirement: 'optional',
    state: 'present', producer_lane: producerOf(file.relative).lane, consumable: true,
    sha256: crypto.createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length }
}

// 研究 brief 已凍結（source-freeze＋方法快照）就沿用它記的那一筆，不重挑：和 prior_actual_transcript 的凍結同理，
// 研究後才選定或換掉上週五實錄，不能讓寫稿悄悄換來源。有件就重驗 bytes；研究 brief 沒記這一筆＝舊版 brief，擋下。
export function frozenParentFridayDisposition(podcastDir, episodeArg, methods) {
  const brief = resolveRegularInput(podcastDir, `${episodeArg}/cowork/brief.research.json`, 'frozen_research_brief')
  const bytes = fs.readFileSync(brief.absolute)
  const sha = value => crypto.createHash('sha256').update(value).digest('hex')
  if (sha(bytes) !== methods.brief_sha256) fail(`凍結的研究 brief 已被改：${brief.relative}`)
  const frozen = JSON.parse(bytes.toString('utf8')).input_dispositions?.parent_friday_transcript
  if (!frozen) fail(`凍結的研究 brief 沒有 parent_friday_transcript，不在寫稿階段補挑：${brief.relative}`)
  if (frozen.state === 'present') {
    const file = resolveRegularInput(podcastDir, frozen.path, 'parent_friday_transcript')
    const current = fs.readFileSync(file.absolute)
    if (sha(current) !== frozen.sha256 || current.length !== frozen.bytes) {
      fail(`parent_friday_transcript 在研究凍結後被改：${frozen.path}`)
    }
  }
  return frozen
}

function buildInputDispositions(contract, producerOf, dailyDisposition, previewDisposition = null,
  parentFridayDisposition = null) {
  if (contract.slotType !== 'fri') return { daily_analysis: dailyDisposition }
  const episodeArg = contract.episodeArg
  const disposition = ({ role, filename, requirement, state, reason = undefined }) => {
    const requestedPath = `${episodeArg}/${filename}`
    const producer = producerOf(requestedPath)
    if (producer.lane !== 'release') {
      fail(`${role} disposition 必須歸屬 release lane，實際 ${producer.lane}`)
    }
    return {
      role,
      path: requestedPath,
      requirement,
      state,
      producer_lane: producer.lane,
      consumable: false,
      ...(reason ? { reason } : {}),
    }
  }
  return {
    daily_analysis: dailyDisposition,
    recording_market_pack: disposition({
      role: 'recording_market_pack',
      filename: 'recording-market-pack.json',
      requirement: 'conditional',
      state: 'unbound',
      reason: 'immutable_snapshot_not_bound',
    }),
    market_pack: disposition({
      role: 'market_pack',
      filename: 'market-pack.json',
      requirement: 'deferred_release',
      state: 'deferred',
    }),
    biaotai_scan: disposition({
      role: 'biaotai_scan',
      filename: 'biaotai-scan.json',
      requirement: 'deferred_release',
      state: 'deferred',
    }),
    ...(previewDisposition ? { biaotai_preview: previewDisposition } : {}),
    ...(parentFridayDisposition ? { parent_friday_transcript: parentFridayDisposition } : {}),
  }
}

function slotInputPaths(podcastDir, contract, { makeReceipt, missingHintFor, trackingUniverseAuthority, phase }) {
  const episodeArg = contract.episodeArg
  if (contract.slotType === 'wed') {
    const industry = resolveIndustryInputs(podcastDir, episodeArg, contract.registry.air_date, makeReceipt)
    return {
      pathPairs: [
        ['market_pack', `${episodeArg}/market-pack.json`],
        ['sector_board', `${episodeArg}/sector-board.json`],
        ['weekly_scorecard', resolveWeeklyScorecard(podcastDir, episodeArg)],
        ['tracking_universe_snapshot', resolveTrackingUniverseSnapshot(podcastDir, trackingUniverseAuthority)],
        ...(hasCourseTransferUpdate(contract) ? [['course_transfer_update', COURSE_TRANSFER_UPDATE_PATH]] : []),
      ],
      prebuiltReceipts: [
        industry.stateReceipt,
        ...(industry.chainReceipt ? [industry.chainReceipt] : []),
        industry.curriculumReceipt,
        industry.roadmapReceipt,
        ...(industry.q4Receipt ? [industry.q4Receipt] : []),
        ...(industry.q4RecheckReceipt ? [industry.q4RecheckReceipt] : []),
        ...(industry.challengerModelReceipt ? [industry.challengerModelReceipt] : []),
        industry.valuationReceipt,
        ...industryRelayReceipts(podcastDir, contract, makeReceipt),
      ],
      industry,
    }
  }
  if (contract.slotType === 'fri') {
    const callSources = resolveFridayCallSources(
      podcastDir, episodeArg, missingHintFor(`${episodeArg}/verdicts.computed.json`), makeReceipt,
    )
    return {
      pathPairs: [
        ['reveal_scan', `${episodeArg}/reveal-scan-contract.json`],
        ['reveal_daily', `${episodeArg}/reveal-daily.json`],
        ['verdicts', `${episodeArg}/verdicts.computed.json`],
        ['source_frozen_calls', callSources.frozen],
        ['parent_published_calls', callSources.parent],
        ['error_ledger', 'review/error-ledger.jsonl'],
        // Current event rulings are research outputs, not the raw material
        // needed to begin that research. Writing/recording still binds them.
        ...(phase === 'writing' ? [
          ['event_review_verdicts', `${episodeArg}/event-review-verdicts.json`],
          ['event_forward_register', `${episodeArg}/event-forward-register.json`],
        ] : []),
      ],
      prebuiltReceipts: callSources.receipts,
    }
  }
  fail(`registry slot_type 不支援：${String(contract.slotType)}`)
}

// 延續已驗研究，不把研究日期當行情日期；replay 不額外綁這批報告，仍沿用現行編輯規範。
function hasIndustryRelayContext(contract) {
  return contract.slotType === 'wed' && Number(contract.episode) >= 53 && !contract.coworkReplay
}

function industryRelayReceipts(podcastDir, contract, makeReceipt) {
  if (!hasIndustryRelayContext(contract)) return []
  const methodFile = resolveRegularInput(podcastDir, 'editorial-method.md', 'industry relay editorial method')
  const method = fs.readFileSync(methodFile.absolute, 'utf8')
  const section = method.split(`### ${INDUSTRY_RELAY_METHOD_HEADING}\n`)
  if (section.length !== 2 || !section[1].split(/^#{1,3}\s/m)[0].trim()) {
    fail(`industry relay 編輯規範缺少唯一非空章節：${INDUSTRY_RELAY_METHOD_HEADING}`)
  }
  const verificationPath = `${INDUSTRY_RELAY_ROOT}/results/verification-receipt.json`
  const verificationReceipt = makeReceipt('industry_relay_verification', verificationPath)
  const { value: verification } = readJsonInput(podcastDir, verificationPath, 'industry_relay_verification')
  if (verification.status !== 'PASS' || verification.valid !== true ||
      verification.primary_horizon_sessions !== 60 || verification.diagnostic_horizon_sessions !== 20) {
    fail('industry relay 研究驗收未通過或評分窗改變；不得沿用舊結論')
  }
  const checkedDate = String(verification.checked_on ?? '').match(/^(\d{4}-\d{2}-\d{2})\((?:Sun|Mon|Tue|Wed|Thu|Fri|Sat)\)$/)?.[1]
  if (!checkedDate || stampDate(checkedDate) !== verification.checked_on ||
      checkedDate > contract.registry.air_date) {
    fail('industry relay 驗收日期無效或晚於播出日；不得把後來研究倒填歷史節目')
  }
  const receipts = INDUSTRY_RELAY_SOURCES.map(([role, relative]) => {
    const receipt = makeReceipt(role, `${INDUSTRY_RELAY_ROOT}/${relative}`)
    const verified = verification.artifacts?.[relative]
    if (verified?.sha256 !== receipt.sha256 || verified?.bytes !== receipt.bytes) {
      fail(`industry relay 原件與驗收收據不一致：${relative}；先重驗研究，不重寫已交出的 brief`)
    }
    return receipt
  })
  return [...receipts, verificationReceipt]
}

function writingInputPaths(contract) {
  const episodeArg = contract.episodeArg
  return [
    ['staged_research_pack', `${episodeArg}/cowork/staged/research-pack.md`],
    ...(isCodeFirst(contract) ? [] : [
    ['audience_and_tone', 'audience-and-tone.md'],
    ['voice_profile', 'voice-profile-奎叔.md'],
    ['audience_brief', `${episodeArg}/audience-brief.json`],
    ]),
  ]
}

// Cowork 讀到這一段時，report 已經是 required_inputs 裡綁死 SHA 的來源之一。
// 這段講的是「怎麼讀它」：原 profile 是哪一把尺、樣本有多少、哪些被保留哪些被排除、
// 以及最容易犯的那個錯 — 把回溯重播的保留勝率當成預測勝率。
const SELECTION_VALIDATION_SECTION =
  'selection validation report：逐 call 的原 issuance profile 與計分尺、涵蓋的週次與各層樣本數、' +
  '保留與排除（abstain／research-needed）各自的判準與筆數、以及至少一個反例（被排除卻命中、' +
  '或保留卻失準的個股）；報告內的重播一律是 retrospective，不得寫成預測勝率或當成濾網有效的證據'

// 2026-09-18(Fri)／2026-09-23(Wed) 起主筆是本機 Claude Code，Cowork 只讀回報。checker 會用本檔重算
// 已凍結 brief 並逐欄比對，所以 EP57 以前照舊寫「Cowork 不自行改課表」，EP58 起才換成現行主筆；
// 不知道集數時用現行主筆，舊主詞只給明確的舊集。
const LOCAL_AUTHOR_SEASON_WORDING_FIRST_EPISODE = 58
function seasonScheduleWriter(episode) {
  const number = Number.parseInt(episode, 10)
  return Number.isFinite(number) && number < LOCAL_AUTHOR_SEASON_WORDING_FIRST_EPISODE ? 'Cowork ' : '本機 Claude Code 主筆'
}

// 月份課表本身是依產業機會研究排的，所以選題命令走課表；每週要交代的是「這一格排在這個月的依據」，
// 依據不足就回報課表待修，不倒找理由。research 走 required_sections，writing 走 guardrails.source_policy，
// 兩個 consumer 讀到的是同一套語意。
const industrySeasonPrioritySection = (episode) =>
  '本週研究優先序（依月份課表執行，不由本週漲幅即興換題）：先回收原主線在這一週的新證據，明說維持／升級／降級／撤回；'
  + '再講明課表把這一段排在這個月的依據——催化、現在價格與期待的關係，以及相對其他候補、同層競爭與現金的理由，'
  + '具名到公司或同層位置，並附上帶完整西元年與星期的當期驗證窗。'
  + '教學容易銜接或該月有財報都只是排課方便，單獨不足以證成布局時間；依據不足就直接寫「這一格課表待修、缺哪一項證據」，'
  + '不得替既定課題倒找理由，也不得把月份本身當成證據。'
  + `課表與本週題目由 Code 排定：要改本週題目一律回報 Code，由 Code 更新未播課綱與供料後才重寫，${seasonScheduleWriter(episode)}不自行改課表、不換題，原料不足也不得繞過課表。`
  + '連續追蹤必須具名回收：延續哪次判斷、這週新增什麼、原理由是否仍成立；候補事件先作比較，不因下個月到了就另開主線。'

const INDUSTRY_POSITION_CONDITION_SECTION =
  '被選中的位置要交代價格與進退：現在這個價格對它的期待是什麼（只用固定價格的條件式獲利敏感度，'
  + '不得用本專案未完成的具名未來共識 EPS）、什麼證據出現算開始兌現、什麼出現會降級或撤回，以及各自可驗的窗口。'
  + '研究中的假設位置與本人已執行的成交分開寫，未持有者不得稱續抱；月份不強制換股。'
  + '沒有每月固定新增兩三檔、分散兩三族群或月底換股的配置規則；研究名單不代表持倉。60交易日是研究成效觀察窗，不是最低持股期限，失效處理不等講完。'

const industrySeasonPriorityPolicy = (episode) =>
  '產業地圖服務當季波段：月份課表是依產業機會研究排定的執行順序，本週照課表講這一段，並講明它排在這個月的催化、價格與相對理由。'
  + '口播要給當期證據、同層相對比較、現在價格已經要求什麼，以及會改變判斷的進退條件與可驗窗口；'
  + '課表要服務機會，月份本身不是證據——依據不足先指出課表哪一格待修、缺什麼證據，不替既定課題倒找理由，也不追三日漲幅即興換題。'
  + `課表與本週題目由 Code 排定：要改題一律回報 Code，由 Code 更新未播課綱與供料後才重寫，${seasonScheduleWriter(episode)}不自行改課表、不換題，原料不足也不得繞過課表。`
  + '延續追蹤、研究機會與本人實際成交分清楚，未持有者不得稱續抱。'
  + '每週具名回收延續的判斷與新證據；候補只有經 Code 比較採用後才升為主題，不按月份自動輪替。研究名單不代表持倉，沒有每月固定買兩三股的配置；60交易日是觀察窗，不是最低持股期限。'
  + '資料缺口與停用估值格逐家逐尺記在研究包／內部附錄；公開正文只講有證據的判斷與條件，不逐家宣告查不到，也不念內部禁說清單。'

// 課表那一格仍由 air_date 機械綁定，它同時是本週執行對象與教材／估值資源；
// 這裡只把它翻成「要交代什麼」——為什麼排在這個月、缺什麼就說課表待修——不預先給市場結論。
export function industryWeekSections(industry, episode) {
  if (!industry?.week) return []
  const { week } = industry
  const label = `W${String(week.week).padStart(2, '0')}`
  const valuation = industry.valuationSummary ?? {}
  const priorLink = week.revisit_of
    ? industry.revisitTopicId && industry.revisitTopicId !== week.topic_id
      ? ` · 上次講到 ${week.revisit_of}（${industry.revisitTopicId}）；本週換主線，先回收原承諾，再交代新舊比較`
      : ` · 上次講到 ${week.revisit_of}，本次要明說加深了什麼`
    : ' · 本鏈首講，仍須回收前集原觀察'
  const position = `本週課表安排（air_date 綁定，本週執行對象）：${label}／25 · ${week.topic_label}：${week.subtitle} · 用途 ${week.purpose}`
    + priorLink
    + `。這一格是課表排定的本週題目，同時提供科普素材與可讀估值格：要講明它為什麼排在這個月、現在關注它的催化與相對理由；`
    + `依據不足就寫課表待修與缺什麼，不得在口播念成課程進度，也不得只用「本月排這段」代替理由。`
  const priority = industrySeasonPrioritySection(episode)
  const conditions = INDUSTRY_POSITION_CONDITION_SECTION
  const coverage = '已錄進度只認 published actual transcript 與口播 anchor：staged 稿、rundown 與 draft 都不算講過。'
    + '未來週維持教學計畫，不得填入尚未發生的行情。'
  const comparing = ['cross_chain', 'review'].includes(week.purpose)
  const deskLabel = comparing ? '估值三把尺（本週預排比較素材，不代表主角已採用）' : '估值三把尺（本週固定段）'
  const rulers = valuation.ready?.length
    ? `${deskLabel}：預設打開 ${String(valuation.focus ?? '—')}，範圍 ${valuation.scope.join('、')}；`
      + `逐家逐尺可讀狀態：${(valuation.readable_metrics ?? []).join('；')}。`
    : comparing && !valuation.scope?.length
      ? `${deskLabel}：本週延續既有判斷，不另預排新候補；以Code當週具名研究主張選用下列備查資料。`
      : `${deskLabel}：本週範圍${valuation.scope?.length ? ` ${valuation.scope.join('、')} ` : ''}沒有任何可讀公司，不開估值比較台。`
  // 停用格分兩層：整家停用，以及公司 ready 但某一把尺停用。少講第二層就會叫人拿不存在的倍數說話。
  const companyGap = valuation.unavailable?.length
    ? `整家停用：${valuation.unavailable.join('；')}。`
    : ''
  const metricGap = valuation.metric_gaps?.length
    ? `公司有資料但單尺停用（不得拿這把尺說話，也不得因此當整家沒資料）：${valuation.metric_gaps.join('；')}。`
    : ''
  const gaps = !valuation.scope?.length
    ? '本週未預排新比較格；歷來備查狀態另列，不能把空範圍說成全部可讀。'
    : companyGap || metricGap
    ? `研究包／內部附錄須逐家逐尺記錄停用格（資料狀態，不是估值訊號；不要求口播）：${companyGap}${metricGap}`
    : '本週範圍內每一家的 PE／PB／PS 都可讀，沒有停用格。'
  const discipline = '三條不可跨過的線：歷史中位不是合理價；歷史低段不是內在低估、高段也不是立即賣出；'
    + '本專案未完成具名未來共識 EPS，因此不得寫「利多已反映幾成」，只能用固定價格的條件式獲利敏感度。'
  const continuity = '接棒比較的估值與財務供料沿 revisit_of 保留原追蹤範圍，再加本週候補；聯集是備查原料，不是全部口播、全數持倉或必須輪買的清單。先講當時已採用的具名判斷及其新證據，只有影響選擇的候補值得展開。'
    + (valuation.history_scope?.length ? `歷來比較備查（不是本週固定範圍，供料仍用本輪同期資料）：${valuation.history_scope.join('、')}；${valuation.history_companies.join('；')}。` : '')
  const q4PositionLabel = week.week === 4 && industry.q4Plan?.status === 'adopted'
    ? 'W04 已複審研究題目'
    : '本週暫定研究題目（W05–W17 不沿用 W04 採用狀態）'
  const q4Position = industry.q4Plan
    ? `${q4PositionLabel}（${industry.q4Plan.as_of} 排程截點）：${industry.q4Plan.sector.name}，${industry.q4Plan.sector.story} 本週催化：${industry.q4Plan.planned.trigger}；具名挑戰：${industry.q4Plan.planned.comparison}；最強反證：${industry.q4Plan.sector.lose.replace(/。$/u, '')}。這是研究題目，是否有新買價以本集行情重算。`
    : null
  const ep57Boundary = week.week === 4 && !industry.q4Plan?.ep57ActualVerified
    ? 'EP57 實錄尚未核對：不得把 staged 稿的營收、價格與口播句當成已播承諾。先取得實錄並更新 series-state，否則 W04 只回收問題，不引用具體數字。'
    : null
  const wistronModelBoundary = industry.challengerModelReceipt
    ? '緯創 3231 的專屬前瞻模型快照已綁為 required input；原價格是 2026-09-15(Tue) 182.5 元。須換本集現價、營收及增資後股數重算，不得以廣達或緯穎的歷史倍數替代。'
    : null
  const w04CurrentRulers = week.week === 4 && industry.q4Plan?.currentRulers
    ? `W04 當期三把尺以已複審 recheck 為準，不拿舊 valuation.json 代替：${[['odm', '緯創3231'], ['ccl', '聯茂6213'], ['optical', '光聖6442'], ['abf', '欣興3037']].map(([id, name]) => {
      const row = industry.q4Plan.currentRulers[id]
      return `${name} PE=${row.pe ?? '停用'}、PB=${row.pb ?? '停用'}、PS=${row.ps ?? `停用（${row.ps_status ?? '未核'}）`}`
    }).join('；')}。PE 為 9/30、PB 為 9/29；PS 依 recheck 所列分母與各自截點。`
    : null
  return [position, ...(q4Position ? [q4Position] : []), ...(ep57Boundary ? [ep57Boundary] : []), ...(wistronModelBoundary ? [wistronModelBoundary] : []), ...(w04CurrentRulers ? [w04CurrentRulers] : []), priority, conditions, coverage, continuity, `${rulers}${gaps}`, discipline, `研究包／內部附錄的本週資料缺口（課表原文，不要求口播）：${week.valuation_gap || '無'}`]
}

const WED_SECTOR_VERDICT = '週三固定族群定調：至少兩個不同維度的當期數據支持（例如相對強度＋成員上漲廣度，或成交金額占比＋法人流向），研究包附來源、數據與窗口；同一股漲幅重述不算兩維。證據不足或矛盾未收斂，正文明講「這週沒有主軸」，保留個股強弱代表與續航條件；不得跳過定調。此LOCK不適用週五。'

function slotResearchSections(slotType, selectionValidationBound = false, industry = null, episode) {
  if (slotType === 'wed') {
    return [
      '資料截點、來源台帳與互相矛盾的證據',
      '第一段大盤走勢如何改變第二段主張的優先順序',
      '本週族群榜與每週對帳單的關鍵變化',
      WED_SECTOR_VERDICT,
      '產業地圖進度、當週 chain、供應鏈傳導與現階段波段理由',
      ...industryWeekSections(industry, episode),
      '龍頭、第二名或第三名的競爭力、替代關係與排序',
      '漲價、缺貨、轉機、財報驗證與歷史數據的支持或反證',
      '持倉事實、進出場條件與研究主題的界線',
    ]
  }
  return [
    '資料截點、來源台帳與互相矛盾的證據',
    '第一段大盤走勢如何改變本集主張的優先順序',
    '上次公開主張逐條開獎、原始尺度、結果與錯誤分類',
    '下週事件、產業鏈傳導、候選同業比較與資金替代',
    'frozen calls、verdicts、error ledger 之間的一致性與待回收債務',
    ...(selectionValidationBound ? [SELECTION_VALIDATION_SECTION] : []),
    '最強反證、驗證窗口、checkpoint 與 invalidation',
    '持倉事實、進出場條件與研究主題的界線',
  ]
}

function writingSections(contract) {
  return contract.type.segment_roles.map((segment) => (
    `第 ${segment.n} 段 ${segment.role_id}：${segment.note}`
  ))
}

const INDUSTRY_RELAY_SECTION = '產業接棒研究採用與本週觀點修正'
const INDUSTRY_RELAY_POLICY = `產業接棒研究採用：依 editorial-method.md〈${INDUSTRY_RELAY_METHOD_HEADING}〉，讀取 industry_relay_* 已綁原件；`
  + '回收原主線與本週證據差分，再區分教學主題、研究候補與本人已揭露持倉。'
  + '60交易日期末前三、20日診斷與週五個股原窗口分開；探索比較不能當全市場或語意策略成功率，也不能當語意策略無效的證明。'
  + '交代原判斷維持／升降級／撤回的理由及下一驗證點，未持有者不得稱續抱；月份和教材不觸發交易。'
  + '歷史研究截點與本週市場截點分開，停用估值不轉低估；口播講本週判斷的影響，完整分母與限制留研究包，不硬念測試數。'

const COURSE_TRANSFER_POLICY =
  '課程與節目共用研究：讀 industry_map_roadmap 的〈9月20日課程轉入節目的講解素材〉，此正文已隨 roadmap 的 SHA/bytes 綁定。'
  + '沿用 AI用途→實體設備→台灣分工→公司獲利、漲價／缺貨／轉機／財報、同層比較與反證；接續 EP53 載板承諾，不用課程五股觀察名單取代本週主題。'
  + '2026-09-15(Tue) 課程切片與本集市場分開；1,975檔／60個市場×官方產業分組是廣搜覆蓋，不是逐家深查或全市場最強認證。散熱、ASIC、CCL是三條教學主線，五張比較題不是兩三個月40–50%合格名單。'
  + '金融、資訊服務、健康、光通訊與記憶體等挑戰者同標準比較；以本集原料檢查原主線、其他產業候補及現金；比較價格、催化、獲利與共同風險，不能保證不被其他產業超越。'
  + '估值依序由每股基礎×有依據倍數正算價格、比較現價、核兩三個月催化，不由40%倒推EPS；PE/PB/PS的股數、歸母與期間須同口徑，未驗EPS及倍數不得補造；正文只選當集必要的短段，延伸資料留課後頁。課後連結須經發布讀回確認才放節目描述，不把規劃網址當已上線。'

// 舊政策逐字保留供既有 brief 重驗；前向政策只指定研究權威和比較責任，不指定勝出者。
const COURSE_TRANSFER_UPDATE_POLICY_LEGACY =
  '課程與節目共用研究：course_transfer_update 是本輪課程研究的單一前向入口，依 required_inputs 的 path／SHA／bytes 讀取。'
  + '它覆蓋 industry_map_roadmap 舊課程轉入章節的產業排序、入選理由及候選狀態；舊章節只保留歷史脈絡，舊三線不可當成本輪固定答案。'
  + '依新版正文的具名比較、來源、採用與失效條件交接，不用好教或配時代替投資優先度；若正文仍標待整合，回報資料缺口，不從舊章節補造已完成結論。'
  + '保留當集已交接的ABF載板承諾與週三課表責任，不以課程新排序自行換題；需要調整由Code更新未播課綱及供料。'
  + '課程研究截點與本集市場截點分開；當集必須用新原料覆核催化、相對機會、價格、獲利、籌碼及共同下行，再決定沿用或修正。'
  + '漲價／缺貨／轉機／財報逐項交代支持與反證；估值由同期間盈利、稀釋股數和有依據倍數正算，不由40%倒推EPS。'
  + '已錄內容與本人實際成交保留；來源更新不代表持倉變動。課後網址須經發布讀回確認才可列為已上線。'


const COURSE_TRANSFER_UPDATE_POLICY_CURRENT = COURSE_TRANSFER_UPDATE_POLICY_LEGACY.replace(
  '保留當集已交接的ABF載板承諾與週三課表責任，不以課程新排序自行換題；需要調整由Code更新未播課綱及供料。',
  '已錄ABF載板承諾只在開頭照實回收；未播週三主體按當季暫定課表與錄前重算結果決定，主筆不從舊排序自行換題。',
)

function makeBriefPayload(
  contract,
  phase,
  requiredInputs,
  inputDispositions,
  forbiddenPathBaseline,
  witnessSummary,
  recordingResume,
  selectionValidationBound = false,
  industry = null,
) {
  const episodeArg = contract.episodeArg
  const codeFirst = isCodeFirst(contract)
  const stagedPath = phase === 'research'
    ? `${episodeArg}/cowork/staged/research-pack.md`
    : `${episodeArg}/cowork/staged/broadcast-script.md`
  const requiredSections = phase === 'research'
    ? [...slotResearchSections(contract.slotType, selectionValidationBound, industry, contract.episode),
      ...(hasIndustryRelayContext(contract) ? [INDUSTRY_RELAY_SECTION] : []), ...(codeFirst ? [
      '外部觀點、來源立場與反證',
      '上次教訓、本次採用與下次驗證',
    ] : [])]
    : writingSections(contract)
  const goal = codeFirst && phase === 'writing'
    ? '依同批研究原料與採用主張，交付三段廣播腳本、節目標題與敘述；例行受眾與口吻由既有 canonical 自行承接，重大主張分歧或未確認交易才交主持人。'
    : phase === 'research'
    ? '建立可供廣播腳本使用的研究包；形成可反駁觀點、同業排序、歷史驗證與下一個 checkpoint，不寫成公開口播。'
    : '依 staged research pack 與 current repo 的三段 canonical，寫出可直接交給主持人審稿的廣播腳本。'

  return {
    schema_version: COWORK_BRIEF_SCHEMA_VERSION,
    episode: episodeArg,
    episode_number: contract.episode,
    phase,
    slot_type: contract.slotType,
    air_date: contract.registry.air_date,
    // 普通模式綁原 witness；明示 resume 則綁 production receipt 與此次驗證時間，
    // 保留歷史 run 日期及 release 狀態，不把舊 BLOCKED witness 改寫成 READY。
    post_close_witness: witnessSummary,
    ...(contract.coworkReplay ? { replay: contract.coworkReplay } : {}),
    ...(recordingResume ? { recording_resume: recordingResume } : {}),
    canonical_contract: {
      priority: '本 repo 的 episode-registry.json、tools/episode-types.json、episode-workflow.md 與 editorial-method.md 是本次工作的 current canonical；與外部 skill、舊提示或範例衝突時，以本 repo 為準。'
        + (bindsMethodCanonical(contract)
          ? `EP55 起另綁 ${METHOD_CANONICAL_INPUTS.map(([, file]) => file).join('、')} 共 ${METHOD_CANONICAL_INPUTS.length} 份規範原件；`
            + '它們是被鎖 SHA 的規範來源，位階在上列 current canonical 之下：同一件事兩邊講法不同時以上列為準，'
            + '衝突寫進 review.md 回報 Code，不得依較舊的段落改分工、改課表或改錄音時刻。'
          : '')
        + (bindsVoiceCalibration(contract) ? VOICE_CALIBRATION_PRIORITY : ''),
      segment_count: 3,
      segments: contract.type.segment_roles.map((segment) => ({
        n: segment.n,
        role_id: segment.role_id,
        note: segment.note,
      })),
    },
    task: {
      // brief/v1 的 owner 曾固定為 claude-cowork；EP53 起實際主筆已改成本機
      // Claude Code。保留舊值供歷史 replay／舊集重驗，新集不得再把 Cowork 誤標成 writer。
      owner: codeFirst ? 'claude-code' : 'claude-cowork',
      goal,
      required_sections: requiredSections,
      responsibility_boundary: Number(contract.episodeArg.slice(2)) >= 54
        ? '程式定時供原料；課表、月份機會理由與本週三主題由 Codex＋Claude Code 先排定並隨供料交付，本機 Claude Code 在這個已定範圍內自主研究、整稿、全稿自審、修訂與標題敘述；Code 平行反證、IG 圖卡與 Notion 稿件交付。Cowork 排程只讀回報，不取 guard、不寫 staged／review／inbox。一般寫作不等 root 逐次指令；新證據會動到本週主題或投資主張時回報 Code，不自行排課或換題。完整自審稿、實質互審、Notion 同步及正式可錄各自驗證。真音檔到位後才轉逐字稿與短影音。'
        : codeFirst
        ? '程式定時產製原料與可重算結果；本機 Claude Code 主筆研究、廣播腳本、節目標題與敘述；Codex 做跨模型實質反證，並與 Claude Code 共同處理同批原料的 IG 圖卡；Cowork 排程只讀回報，不寫主流程。收到真實音檔後才做逐字稿、Notion、短影音段落標題與貼文。'
        : 'Claude Cowork 只負責研究包與廣播腳本；逐字稿、IG 圖卡、短影音段落標題與貼文由 Codex 接手。',
    },
    guardrails: {
      obsolete_template_policy: '禁止套用過時 jiucai-podcast skill 的「拔韭甚歡／凡夫視角／狀態回報／下飯結尾」四段模板；本集固定服從 current repo 的三段 canonical。',
      staged_output_only: true,
      canonical_write_policy: 'forbidden',
      forbidden_paths: CANONICAL_FORBIDDEN_BASENAMES.map((name) => `${episodeArg}/${name}`),
      forbidden_path_baseline: forbiddenPathBaseline,
      source_policy: [
        ...(Number(contract.episode) >= 55 && !contract.coworkReplay ? [
          'shared_research 是本集凍結的跨產品研究記憶：先依 record 的原研究日、available_on、status 與窗口判讀，再用本集原料核對。公司研究不是推薦排名，週頻驗證不當60日勝率；採用或反駁時在既有 review 記 record ID、版本 source_sha、理由與下次檢查。gaps 是未取得的研究，不補造事實；不得改用最新版本覆蓋本集快照。',
        ] : []),
        '第一段依本週盤勢原因、關鍵矛盾與下週情境估時，沒有三分鐘或900字硬上限，不按每日拆講。核心判斷自然寫進正文，不要求MUST-SAY或OPTIONAL標籤；無標籤不能作為退稿理由。',
        ...(contract.slotType === 'wed' ? [WED_SECTOR_VERDICT] : []),
        ...(contract.slotType === 'fri' && phase === 'research' ? [
          '週五研究完成時，除research-pack.md，另交cowork/staged/event-review-verdicts.json及event-forward-register.json；沿用tools/check-friday-events.mjs的既有schema。上一週五event-forward-register.json是原條件；綁哪一集只認check-friday-events解出的結果（EP58起為registry中最近、非cancelled的Friday，未證明published即BLOCK，不改綁更早集），並實算SHA，prior_view逐字承接。Code的writing prepare自動驗證並升格兩檔，Cowork不寫canonical；不可只把待轉錄參數留在review。JSON的recording_ready是事件schema值，不是整稿可錄宣告，正式錄音仍驗口播與互審。',
          '開獎先比對事件要求的資料月份與candidate_financials實際period；七月資料不能回答八月營收。已過公布日而原料缺當期值，先自主定點補讀官方公告及第二來源，留在研究包並填事件source；未查證只能待確認，不得寫成未兌現。一般補讀公開來源不需要寫canonical或重新啟動行情producer。',
        ] : []),
        '口吻沿用本人與既有校準，不再重寫舊集測口吻。Code先確認完整原料並與本人核對當次主題，再由本機 Claude Code 寫正式錄音稿；Codex 做跨模型反證與交付整合，圖卡及真音檔後的逐字稿、短影音段落由 Code 負責。Cowork 只讀回報，不是主筆。',
        // writing phase 不吃 required_sections 的課表段，選題優先序只能從這裡進到主筆。
        ...(industry?.week ? [industrySeasonPriorityPolicy(contract.episode)] : []),
        ...(hasIndustryRelayContext(contract) ? [INDUSTRY_RELAY_POLICY] : []),
        ...(contract.slotType === 'wed' && Number(contract.episode) >= 55
          ? [hasCourseTransferUpdate(contract) ? Number(contract.episode) >= 59 ? COURSE_TRANSFER_UPDATE_POLICY_CURRENT : COURSE_TRANSFER_UPDATE_POLICY_LEGACY : COURSE_TRANSFER_POLICY] : []),
        ...(codeFirst ? [
          '觀點同時承接 voice_profile／audience_and_tone 的人設、research_news 的可追溯媒體線索、error_ledger／selection_validation_report 的已驗教訓；排名與媒體說法都不直接等於結論。',
          'research_news 的 coverage／gaps 與 articles 分開讀：來源抓完不代表研究完整；RSS 標題或摘要不當完整觀點。補查原文須留下 URL、發布與取得時間、原句和採用理由，進同集 review，不能用取得時間冒充歷史公告。',
          'cowork/review.md 是可讀寫的協作對話紀錄，不是自動核實的市場證據；其中新增事實須附可追溯原件，與 required inputs 分清。',
          '新聞原料是來源提供的標題與摘要；只看到摘要時不能宣稱讀過全文或作者完整論證。針對主張補查的原連結、發布／取得时间與引文寫在研究包來源台帳，事實、媒體看法、自己的推論分開。',
          '每週檢討保留原 call、期限、分母與績效；將新教訓和適用範圍列入本次研究，不倒改舊規則。正式策略變更沿既有四週檢討、新 policy 向後生效。',
        ] : []),
        'required_inputs 每一筆都是鎖定來源；寫作前逐筆核對 path、sha256 與 bytes。',
        'input_dispositions 中 consumable=true 的 optional input 也是鎖定來源；使用前逐筆核對 path、sha256 與 bytes。',
        'input_dispositions 中 consumable=false 的 path 不得讀取或引用；它只記錄不屬於本階段的邊界。',
        '所有市場日期寫完整西元年與星期；不同來源矛盾時保留矛盾並標出重驗點，不得替可疑數據編故事。',
        Number(contract.episodeArg.slice(2)) >= 54
          ? '來源身份、日期或完整性驗證失敗才停止並交程式修復；一般論點證據不足，本機 Claude Code 主動定點補讀、刪去不成立主張，或在本週已定主題內換一個有證據的切角，不等 root 逐次指令；換的是切角不是題目，改題與改課表仍回報 Code。缺件、課表待修與來源錯誤只寫進 review.md／研究包內部附錄，公開稿直接講判斷，不念流程自保旁白。'
          : '缺資料時停止並回報缺口，不把「查不到」或流程自保敘事寫進公開口播。',
        ...(Number(contract.episodeArg.slice(2)) >= 54 ? [
          '本機 Claude Code 負責最後整稿的敘事取捨與章節重排，範圍限於 Code 已排定的本週主題與課表格：一般敘述順序、素材取捨、定點查證自主決定，不自行選題、不改課表、不換本週題目。重要反證改變開場或角色時重構受影響章節，再從頭讀完整稿；反證若動到本週主題或投資主張本身，寫進 review.md 回報 Code，由 Code 決定是否改課表，本集稿不先斬後奏。review.md 的 cowork-self-review 區塊必須綁最後 research/script/title 三檔 SHA；writing check 只驗當版自審證據，不認證敘事好壞或 Notion 交付。Cowork 只讀回報，不參與主流程寫入。',
          `編輯回饋另可讀 ${contract.registry.previous_published_episode}/cowork/review.md 的最近自審與 next_check；它與同集 review 一樣是可變協作紀錄，不列凍結 raw inputs，不作行情、交易或已驗投資主張。讀取後在本集自審記來源 path/SHA/原句/讀取時間、case_id、採用 change/evidence；缺檔或未有新版自審則沿 error_ledger，不自行補造。前集晚加 Notion 回執不能擋本集原料。普通編輯改善可向後試用，實錄到位再驗，策略仍按原四週檢討。`,
        ] : []),
        ...methodCanonicalPolicies(contract, phase),
        ...voiceCalibrationPolicies(contract, phase),
        ...(Number(contract.episode) >= 58 ? [
          `本集方法／裁決來源在主筆首次消費 research brief 前已存入 ${episodeArg}/cowork/method-snapshots/manifest.json；`
          + '先核對 manifest 的 brief SHA，再按 role 使用 snapshot_path 的原件。required_inputs 的根層 source path '
          + '是來源身份，不代表可改讀當下已更新的根層版本；root 方法檔的新修改只給下一集，不能倒灌本集。'
          + '市場、持倉與本集研究原料仍按 required_inputs 原路徑逐筆驗證，不能用方法快照取代。',
        ] : []),
        ...(Number(contract.episode) >= 55 ? [
          '完整裁決讀序：兩階段均先讀已綁 owner_rulings（decisions/owner-rulings.jsonl），再對照詞庫 G 區與方法規範。'
          + '只有 owner_words_verbatim: true 且沒有 source_type 的 owner_words 可引用為本人原話；false 且沒有 source_type 是本人所選選項，不得冒充逐字原話。'
          + '有 source_type 的推定、更正或協作提案不得引用為本人裁決，即使 verbatim 被標 true 也一樣。'
          + '依後續 supersedes 追查更正關係，保留被更正原文與來源標記，不以舊 status: current 忽略後續更正，也不把編輯更正冒充新的本人原話。'
          + '引用層級與更正層級分開：owner_words 保留原筆原文，作為當時說法的歷史引用，不因後續更正改寫；歷史原話可引用，不表示舊執行內容仍有效。operationalized 沿 supersedes 的反向更正關係追到鏈尾，以最後一筆為當前執行版本索引；帶 source_type 的更正筆不得引用為本人說過的話，但可以是 operationalized 的當前更正版本。例：R035 的 owner_words 仍是本人原話，其執行版本索引為 R040（R035 → R038 → R040）。更正可能只涵蓋部分內容，未被更正的目標與條件仍沿用原筆及中間更正；R040 未重述 R035 的目標，也未完整重述 R038 的清洗後基準，須回查前筆，不只讀鏈尾。不把更正擴大成撤銷本人目標或新增授權。分支、循環、缺失引用或更正範圍不明時記入 review 交 Code 核對，不自行選鏈尾。'
          + '已落檔的本人裁決在其適用範圍內優先於舊方法轉述；不得放寬資料誠實、來源驗證或未授權寫入。衝突與採用的裁決 ID 寫進本集 cowork/review.md，規範修訂交各自維護者。'
          + '本檔 append-only，雙方按來源責任記錄；當集消費時不改已綁 SHA，更新後須在下一輪重新綁定。',
        ] : []),
        '研究結論要分清產業長線、當週動能與可執行波段時間點；教學順序不能假裝成買點。',
        'recording receipt 與 current SHA 只驗出處及一致性；editorial intake 另做 current 語意檢查，並未重新抓行情、重算 verdict 或認證研究結論。',
        'intake_* 與 postclose_* 是實際市場／事件原料。candidate_financials 與其 source receipts 提供財務原件；按 period_basis、unit、retrieved_at 與 retro_collected 比較，累計半年不可當單季，後補資料不可冒充事前已知。',
        'current_research_* 是本期決策與原始論證，source_research_mainline_issuance 是上一期原預測。分別標記 preclose captured_at、候選池截點及正式 issued_at；過時的 PENDING 不能蓋過較晚原件，也不能把收盤後決策倒填為盤前。',
      ],
    },
    required_inputs: requiredInputs,
    input_dispositions: inputDispositions,
    output_contract: {
      staged_path: stagedPath,
      ...(codeFirst && phase === 'writing' ? { title_and_description_path: `${episodeArg}/cowork/staged/title-and-description.md` } : {}),
      format: 'markdown',
      direct_canonical_write: false,
      required_sections: requiredSections,
      handoff: phase === 'research'
        ? '研究包完成後，再以 writing phase brief 交給本機 Claude Code 主筆寫廣播腳本；Cowork 排程只讀回報，不取得 guard、不寫 staged／review／inbox。'
        : '廣播腳本留在 staged path；Codex 做跨模型反證與交付整合，再負責逐字稿、IG 圖卡、短影音段落標題與貼文；Cowork 排程只讀回報。',
    },
  }
}

export function resolveCoworkBriefPath(podcastDir, episodeArg, phase) {
  assertEpisodeArg(episodeArg)
  assertPhase(phase)
  return path.join(path.resolve(podcastDir), episodeArg, 'cowork', `brief.${phase}.json`)
}

export function buildCoworkBrief({
  podcastDir = DEFAULT_PODCAST_DIR,
  episodeArg,
  phase,
  dailyAnalysis,
  resumeRecording = false,
  replay = false,
  validatedAt = undefined,
  // 預設走 tools/selection-validation.mjs 的匯出；測試注入自己的實作，用來驗本檔的接線
  // （必要性、去重、SHA drift、report 身分），不代表驗過 root 的核心計算。
  verifySelectionValidation = null,
  // 預設 bound：checker（consumer）重算 expected 時不得碰掛載外；只有 CLI 的 research --write 明示 canonical。
  trackingUniverseAuthority = 'bound',
  boundMethodSnapshots = null,
}) {
  assertEpisodeArg(episodeArg)
  assertPhase(phase)
  if (!TRACKING_UNIVERSE_AUTHORITIES.includes(trackingUniverseAuthority)) {
    fail(`trackingUniverseAuthority 必須是 ${TRACKING_UNIVERSE_AUTHORITIES.join('|')}：${String(trackingUniverseAuthority)}`)
  }
  const root = path.resolve(podcastDir)
  requireExplicitReplayMode(root, replay)
  const contract = loadEpisodeContract({ podcastDir: root, episodeArg })
  if (typeof replay !== 'boolean' || (replay && resumeRecording)) fail('replay 必須為 boolean，且不得與 resume-recording 混用')
  if (replay) contract.coworkReplay = assertIsolatedReplayRoot({ podcastDir: root, episodeArg }).receipt
  else assertActiveEpisode(contract)
  if (typeof resumeRecording !== 'boolean') fail('resumeRecording 必須是 boolean')
  if (!resumeRecording && validatedAt !== undefined) fail('validatedAt 只能用於 recording resume current rebuild')
  let witnessSummary = null
  let recordingResume = null
  if (replay) {
    // Real refetch is pinned by its isolated receipt, never an air-date witness.
  } else if (resumeRecording) {
    recordingResume = recordingResumeEvidence(root, contract, validatedAt)
  } else {
    try {
      const { witness } = validateCurrentPostCloseWitness({ podcastDir: root, episodeArg })
      witnessSummary = {
        status: witness.status,
        recording_lane_exit_code: witness.recording_lane_exit_code,
        release_lane_exit_code: witness.release_lane_exit_code,
      }
    } catch (error) {
      fail(error.message)
    }
  }
  const producerIndex = buildProducerIndex(contract)
  const producerOf = (requestedPath) => classifyProducer(producerIndex, episodeArg, requestedPath)
  const missingHintFor = (requestedPath) => producerMissingHint(producerOf(requestedPath), witnessSummary)
  const methods = boundMethodSnapshots ?? (Number(contract.episode) >= 58 && phase === 'writing' && !replay
    ? readActiveBoundMethodSnapshots({ podcastDir: root, episode: episodeArg }) : null)
  const frozenMethods = new Map((methods?.inputs ?? []).map(input => [input.role, input]))
  const makeReceipt = (role, requestedPath) => {
    const frozen = frozenMethods.get(role)
    if (!frozen) return receiptFor(root, role, requestedPath, producerOf(requestedPath), witnessSummary)
    if (frozen.source_path !== requestedPath || !boundMethodRolesFor(episodeArg).includes(role)) {
      fail(`bound method path 漂移 role=${role}`)
    }
    const snapshot = receiptFor(root, role, frozen.snapshot_path, producerOf(frozen.snapshot_path), witnessSummary)
    if (snapshot.sha256 !== frozen.sha256 || snapshot.bytes !== frozen.bytes) {
      fail(`bound method snapshot 漂移 role=${role}`)
    }
    return { ...snapshot, path: requestedPath }
  }

  if (Number(contract.episode) >= 55 && !contract.coworkReplay) {
    validatePacket(JSON.parse(readContained(root, `${episodeArg}/cowork/shared-research.json`)), {
      asOf: contract.registry.air_date,
    })
  }

  const dailyDisposition = dailyAnalysisDisposition(
    root,
    dailyAnalysis,
    contract.registry.air_date,
    producerOf,
  )
  const fixedFriday = contract.slotType === 'fri' && Number(contract.episode) >= 61
  const inputDispositions = buildInputDispositions(contract, producerOf, dailyDisposition,
    fixedFriday ? biaotaiPreviewDisposition(root, contract.episodeArg) : null,
    contract.slotType === 'fri' && Number(contract.episode) >= PARENT_FRIDAY_TRANSCRIPT_FIRST_EPISODE
      ? (methods ? frozenParentFridayDisposition(root, episodeArg, methods)
        : parentFridayTranscriptDisposition(root, contract, producerOf))
      : null)
  const slotInputs = slotInputPaths(root, contract, { makeReceipt, missingHintFor, trackingUniverseAuthority, phase })
  // 開獎母體（verdicts.parent_population）與開獎實錄必須是同一個上一個週五，不能各自解出不同集。
  // resolver 判不出唯一的上一個週五（同一天兩集、沒有更早的週五）時，開獎母體的身分也無從核對，一樣擋下。
  const parentFriday = inputDispositions.parent_friday_transcript
  const parentCalls = slotInputs.pathPairs.find(([role]) => role === 'parent_published_calls')?.[1]
  if (parentFriday && parentCalls) {
    if (!parentFriday.episode) {
      fail(`上一個週五無法唯一判定（${parentFriday.reason}），parent_published_calls=${parentCalls} 的身分無法核對`)
    }
    if (!parentCalls.startsWith(`${parentFriday.episode}/`)) {
      fail(`上一個週五身分不一致：parent_published_calls=${parentCalls}，resolver=${parentFriday.episode}`)
    }
  }
  const priorTranscript = selectPriorTranscriptPath({ root, contract, frozenMethods })
  // Writing resume 也重驗同一份 current intake，時間戳只是前次 prepare 的紀錄。
  const intake = phase === 'research' || resumeRecording || contract.slotType === 'fri' || isCodeFirst(contract)
    ? resolveEditorialIntake(root, contract)
    : null

  const pathPairs = [
    ...canonicalInputPaths(contract),
    replay
      ? ['isolated_replay_receipt', REPLAY_RECEIPT_FILE]
      : resumeRecording
      ? ['production_run_receipt', `${episodeArg}/production-run-receipt.json`]
      : ['post_close_witness', POST_CLOSE_WITNESS_PATH],
    ...slotInputs.pathPairs,
    ...(intake
      ? [['editorial_intake', intake.path]]
      : []),
    ...(intake?.postclosePairs ?? []),
    ...(intake?.sourcePairs ?? []),
    ['holdings_source', `${episodeArg}/holdings-source.md`],
    ['prior_actual_transcript', priorTranscript],
    ...(phase === 'writing' ? writingInputPaths(contract) : []),
  ]
  const receipts = [
    ...pathPairs.map(([role, requestedPath]) => makeReceipt(role, requestedPath)),
    ...slotInputs.prebuiltReceipts,
  ]
  const selectionValidation = resolveSelectionValidation(root, contract, verifySelectionValidation)
  if (selectionValidation) {
    receipts.push(...selectionValidationReceipts(selectionValidation, receipts, makeReceipt, inputDispositions))
  }
  for (const input of currentResearchReceipts(root, contract, receipts, makeReceipt)) {
    const existing = receipts.find((receipt) => receipt.path === input.path)
    if (existing && existing.sha256 !== input.sha256) fail(`current research 去重時 SHA 漂移：${input.path}`)
    if (!existing) receipts.push(input)
  }
  receipts.push(...candidateFinancialReceipts(root, contract, receipts, makeReceipt))
  receipts.push(...candidateFinancialReceipts(root, contract, receipts, makeReceipt, true))
  receipts.push(...candidateFinancialReceipts(root, contract, receipts, makeReceipt, 'market'))
  receipts.push(...researchNewsReceipts(root, contract, receipts, makeReceipt))

  const roles = receipts.map((receipt) => receipt.role)
  if (new Set(roles).size !== roles.length) fail('required_inputs role 不得重複')
  const paths = receipts.map((receipt) => receipt.path)
  if (new Set(paths).size !== paths.length) fail('required_inputs path 不得重複')
  const closedPaths = new Set(Object.values(inputDispositions).filter(x => x.consumable === false).map(x => x.path))
  if (paths.some(p => closedPaths.has(p))) fail('required_inputs 不得同時列為 consumable:false')
  if (phase === 'research') {
    const leakedVoiceRoles = researchVoiceRoleLeaks(roles, contract)
    if (leakedVoiceRoles.length) {
      fail(`research phase 禁止納入 audience／voice input：${leakedVoiceRoles.join('、')}`)
    }
  }

  receipts.sort((a, b) => a.role.localeCompare(b.role, 'en'))
  const forbiddenPaths = CANONICAL_FORBIDDEN_BASENAMES.map((name) => `${episodeArg}/${name}`)
  const forbiddenPathBaseline = captureForbiddenPathBaseline(root, forbiddenPaths)
  return makeBriefPayload(
    contract,
    phase,
    receipts,
    inputDispositions,
    forbiddenPathBaseline,
    witnessSummary,
    recordingResume,
    selectionValidation !== null,
    slotInputs.industry ?? null,
  )
}

function writeAtomicJson(podcastDir, target, value) {
  const root = path.resolve(podcastDir)
  const parent = path.dirname(target)
  if (!isWithin(root, path.resolve(target))) fail(`brief output 越出 podcast root：${target}`)
  const episodeDirectory = path.dirname(parent)
  const episodeStats = fs.lstatSync(episodeDirectory)
  if (episodeStats.isSymbolicLink() || !episodeStats.isDirectory()) {
    fail(`brief episode parent 必須是實體目錄：${episodeDirectory}`)
  }
  fs.mkdirSync(parent, { recursive: true })

  const parentStats = fs.lstatSync(parent)
  if (parentStats.isSymbolicLink() || !parentStats.isDirectory()) {
    fail(`brief output parent 必須是實體目錄：${parent}`)
  }
  const rootReal = fs.realpathSync(root)
  const parentReal = fs.realpathSync(parent)
  if (!isWithin(rootReal, parentReal)) fail(`brief output parent 越出 podcast root：${parent}`)
  if (fs.existsSync(target)) {
    const stats = fs.lstatSync(target)
    if (stats.isSymbolicLink() || !stats.isFile()) fail(`brief output 不得是 symlink／非檔案：${target}`)
  }

  const source = `${JSON.stringify(value, null, 2)}\n`
  if (fs.existsSync(target) && fs.readFileSync(target, 'utf8') === source) return false

  const temporary = path.join(parent, `.brief-${process.pid}-${Date.now()}.tmp`)
  let descriptor
  try {
    descriptor = fs.openSync(temporary, 'wx', 0o600)
    fs.writeFileSync(descriptor, source, 'utf8')
    fs.fsyncSync(descriptor)
    fs.closeSync(descriptor)
    descriptor = undefined
    fs.renameSync(temporary, target)
    if (fs.readFileSync(target, 'utf8') !== source) fail(`brief atomic write readback 不一致：${target}`)
  } catch (error) {
    if (descriptor !== undefined) {
      try { fs.closeSync(descriptor) } catch {}
    }
    try { fs.unlinkSync(temporary) } catch {}
    if (error instanceof CoworkBriefError) throw error
    fail(`brief atomic write 失敗：${error.message}`)
  }
  return true
}

export function writeCoworkBrief({ podcastDir = DEFAULT_PODCAST_DIR, brief }) {
  const target = resolveCoworkBriefPath(podcastDir, brief.episode, brief.phase)
  // Once an author has consumed an EP58+ research brief, its exact bytes are
  // part of the episode's source freeze. A later producer run may verify the
  // same payload, but must not silently rebind it to newer root methods.
  if (brief.phase === 'research' && Number(brief.episode.slice(2)) >= 58
    && hasBoundSourceFreeze({ podcastDir, episode: brief.episode })) {
    readActiveBoundMethodSnapshots({ podcastDir, episode: brief.episode })
    const proposed = `${JSON.stringify(brief, null, 2)}\n`
    if (fs.readFileSync(target, 'utf8') !== proposed) {
      fail(`已消費 research brief 不得重綁：${brief.episode}；保留當集方法快照，變更交下一集或明確重開研究`)
    }
    return { target, changed: false }
  }
  return { target, changed: writeAtomicJson(podcastDir, target, brief) }
}

function parseCli(argv) {
  const options = {
    podcastDir: DEFAULT_PODCAST_DIR,
    episodeArg: null,
    phase: null,
    dailyAnalysis: null,
    resumeRecording: false,
    replay: false,
    mode: null,
  }
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index]
    if (token === '--replay') { if (options.replay) fail('--replay 重複'); options.replay = true; continue }
    if (token === '--resume-recording') {
      if (options.resumeRecording) fail('--resume-recording 重複')
      options.resumeRecording = true
      continue
    }
    if (token === '--write' || token === '--check') {
      if (options.mode) fail('--write 與 --check 只能擇一')
      options.mode = token.slice(2)
      continue
    }
    if (['--episode', '--phase', '--daily-analysis', '--podcast-dir'].includes(token)) {
      const value = argv[index + 1]
      if (!value || value.startsWith('--')) fail(`${token} 缺值`)
      index += 1
      if (token === '--episode') options.episodeArg = value
      if (token === '--phase') options.phase = value
      if (token === '--daily-analysis') options.dailyAnalysis = value
      if (token === '--podcast-dir') options.podcastDir = path.resolve(value)
      continue
    }
    fail(`未知參數：${token}`)
  }
  if (!options.episodeArg) fail('缺 --episode ep<N>')
  if (!options.phase) fail('缺 --phase research|writing')
  if (!options.mode) fail('必須指定 --write 或 --check')
  if (options.resumeRecording && options.mode !== 'write') fail('--resume-recording 只能搭配 --write；check 由 brief schema 識別模式')
  return options
}

function main() {
  try {
    const options = parseCli(process.argv.slice(2))
    if (options.mode === 'check') {
      const checkerArgs = [
        path.join(import.meta.dirname, 'check-cowork-brief.mjs'),
        '--episode', options.episodeArg,
        '--phase', options.phase,
        '--check',
        '--podcast-dir', options.podcastDir,
      ]
      if (options.dailyAnalysis) checkerArgs.push('--daily-analysis', options.dailyAnalysis)
      const child = spawnSync(process.execPath, checkerArgs, { encoding: 'utf8' })
      if (child.stdout) process.stdout.write(child.stdout)
      if (child.stderr) process.stderr.write(child.stderr)
      if (child.error) throw new CoworkBriefError(`checker 啟動失敗：${child.error.message}`)
      if (child.signal) throw new CoworkBriefError(`checker 被 signal ${child.signal} 中止`)
      if (child.status !== 0) process.exit(child.status ?? 1)
      return
    }

    // Do not even rebuild a consumed research brief: canonical producer reads
    // can have side effects before writeCoworkBrief would reject a rebind.
    if (options.phase === 'research' && Number(options.episodeArg.slice(2)) >= 58
      && hasBoundSourceFreeze({ podcastDir: options.podcastDir, episode: options.episodeArg })) {
      readActiveBoundMethodSnapshots({ podcastDir: options.podcastDir, episode: options.episodeArg })
      fail(`已消費 research brief 不得重跑 producer：${options.episodeArg}；請改用 --check`)
    }
    // research --write 是唯一的 producer 入口（Mac，canonical 在）；writing --write 由本機 author runner 跑，
    // 只綁 folder-local snapshot。兩種 authority 產出的 brief bytes 相同——receipt 綁的是 snapshot 檔本身。
    const brief = buildCoworkBrief({
      ...options,
      trackingUniverseAuthority: options.phase === 'research' ? 'canonical' : 'bound',
    })
    const result = writeCoworkBrief({ podcastDir: options.podcastDir, brief })
    const relative = posixRelative(fs.realpathSync(options.podcastDir), fs.realpathSync(result.target))
    console.log(
      `${result.changed ? 'COWORK_BRIEF_WRITTEN' : 'COWORK_BRIEF_CURRENT'} ` +
      `${brief.episode} phase=${brief.phase} inputs=${brief.required_inputs.length} path=${relative}`,
    )
  } catch (error) {
    console.error(`COWORK_BRIEF_BLOCKED ${error.message}`)
    process.exit(error instanceof CoworkBriefError ? 1 : 2)
  }
}

const isMain = process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))
if (isMain) main()
