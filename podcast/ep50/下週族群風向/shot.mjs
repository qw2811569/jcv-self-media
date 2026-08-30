import crypto from 'node:crypto'
import fs from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { GENERIC_QA_FN, evaluateGeneric } from '../../tools/lib/card-qa-base.mjs'
import { loadEpisodeContract } from '../../tools/lib/episode-contract.mjs'
import { displayStockName } from '../../tools/lib/stock-display-name.mjs'
import { canonicalSha256 } from '../../tools/preflight-new-call.mjs'
import {
  validateResearchMainlineIssuance,
  validateResearchMainlinePolicy,
} from '../../tools/lib/research-mainline-strategy.mjs'
import {
  HYBRID_QUADRANT_SELECTION_CONTRACT,
  loadPinnedResearchMainlineCandidateUniverse,
  validateHybridQuadrantSelection,
} from '../../tools/lib/hybrid-quadrant-selection.mjs'
import {
  RESEARCH_MAINLINE_SELECTION_RULE_COPY,
  RESEARCH_MAINLINE_SETTLEMENT_DIRECTION,
  RESEARCH_MAINLINE_SETTLEMENT_THRESHOLD,
  researchMainlineQ1RuleCopy,
  researchMainlineSettlementRuleCopy,
} from '../../tools/lib/research-mainline-settlement-profile.mjs'

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url))
// 預設只會寫回正式 EP50。這個 override 僅供隔離 fixture 驗證用，
// 讓 renderer 可以實際跑完又不會碰到正式 artifacts。
const EP_DIR = process.env.EP50_RENDER_EP_DIR ? resolve(process.env.EP50_RENDER_EP_DIR) : dirname(SCRIPT_DIR)
const DIR = join(EP_DIR, '下週族群風向')
const PODCAST_DIR = dirname(EP_DIR)
const PUBLIC_SERIES_LABEL = '下週族群表態'
const HTML = join(DIR, 'EP50-下週族群風向.html')
const CARD_DATA = join(DIR, 'card-data.json')
const SCAN_PATH = join(EP_DIR, 'biaotai-scan.json')
const VERDICTS_PATH = join(EP_DIR, 'verdicts.computed.json')
const SCORING_PATH = join(EP_DIR, 'scoring-population.json')
const FROZEN_PATH = join(EP_DIR, 'frozen-calls.json')
const CONTRACTS_PATH = join(EP_DIR, 'forecast-contracts.json')
const DEFINITION_LOCK_PATH = join(EP_DIR, 'definition-lock.json')
const REVEAL_ADJUDICATION_PATH = join(EP_DIR, 'reveal-adjudication.json')
const SELECTION_FIRST_PASS_PATH = join(EP_DIR, 'selection-first-pass.json')
const SELECTION_PREFLIGHT_PATH = join(EP_DIR, 'selection-preflight.json')
const SELECTION_FINALIZATION_PATH = join(EP_DIR, 'selection-finalization.json')
const EP48_CONTRACTS_PATH = join(PODCAST_DIR, 'ep48', 'forecast-contracts.json')
const EP48_PUBLISHED_PATH = join(PODCAST_DIR, 'ep48', 'published-calls.json')
const RESEARCH_MAINLINE_ISSUANCE_PATH = join(EP_DIR, 'research-mainline-shadow-issuance.json')
const RESEARCH_MAINLINE_POLICY_PATH = join(PODCAST_DIR, 'data', 'strategy-evaluation', 'research-mainline-shadow-policy-v1.json')

const names = [
  'EP50-下週族群風向-01-封面.png',
  'EP50-下週族群風向-02-上週開獎.png',
  'EP50-下週族群風向-03-籌碼矩陣.png',
  'EP50-下週族群風向-04-排行.png',
]

// 所有可見產物先寫同 volume staging；QA 全數通過後才逐檔 rename。
// 任一 validation／browser／screenshot 失敗時，exit hook 只清 staging，
// canonical JSON、HTML 與 PNG 都保持原樣。
const promotionProbeMode = process.argv.includes('--probe-atomic-promotion')
const episodeContractProbeMode = process.argv.includes('--probe-resigned-episode-contract')
if (promotionProbeMode || episodeContractProbeMode) fs.mkdirSync(DIR, { recursive: true })
let stageDir = fs.mkdtempSync(join(DIR, '.shot-stage-'))
let preserveStageOnExit = false
const stagedPath = (canonicalPath) => join(stageDir, basename(canonicalPath))
const cleanupStage = () => {
  if (!stageDir) return
  if (preserveStageOnExit) return
  fs.rmSync(stageDir, { recursive: true, force: true })
  stageDir = null
}
process.on('exit', cleanupStage)
process.on('SIGINT', () => {
  cleanupStage()
  process.exit(130)
})

const ensure = (condition, message) => {
  if (!condition) throw new Error(message)
}
const readJson = (path) => {
  ensure(fs.existsSync(path), `缺少必要 source：${path}`)
  return JSON.parse(fs.readFileSync(path, 'utf8'))
}
const writeJson = (path, value) => fs.writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`)
const sha256 = (path) => crypto.createHash('sha256').update(fs.readFileSync(path)).digest('hex')
const sameJson = (left, right) => JSON.stringify(left) === JSON.stringify(right)
const escapeHtml = (value) => String(value)
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
const fmtInt = (value) => Math.round(Number(value)).toLocaleString('en-US')
const fmtNumber = (value, digits) => Number(value).toFixed(digits)
const fmtSigned = (value, digits = 1) => `${Number(value) >= 0 ? '+' : '−'}${Math.abs(Number(value)).toFixed(digits)}`
const fmtLots = (value) => `${Number(value) >= 0 ? '+' : '−'}${fmtInt(Math.abs(Number(value)))}`
const dateOnly = (value) => String(value).slice(0, 10)
const addDays = (date, days) => {
  const value = new Date(`${date}T00:00:00Z`)
  value.setUTCDate(value.getUTCDate() + days)
  return value.toISOString().slice(0, 10)
}
const nextMonday = (date) => {
  let cursor = addDays(date, 1)
  while (new Date(`${cursor}T00:00:00Z`).getUTCDay() !== 1) cursor = addDays(cursor, 1)
  return cursor
}
const parseStock = (value) => {
  const match = String(value).match(/^(\d{4})\s+(.+)$/)
  ensure(match, `無法解析個股：${value}`)
  return { code: match[1], name: match[2] }
}

const buildCurrentEpisodeContract = () => {
  const current = loadEpisodeContract({ podcastDir: PODCAST_DIR, episodeArg: 'ep50' })
  const payload = {
    contract_version: 'episode-slot-contract-v1',
    episode: current.episodeArg,
    slot_type: current.slotType,
    registry_entry: current.registry,
    type_snapshot: current.type,
    source_hashes: {
      episode_registry: current.sources.episodeRegistry.sha256,
      episode_types: current.sources.episodeTypes.sha256,
    },
  }
  return { ...payload, snapshot_sha256: canonicalSha256(payload) }
}

const assertEpisodeContractAuthority = ({ frozenContract, firstPassContract, receiptContractHash }) => {
  const expectedKeys = [
    'contract_version',
    'episode',
    'slot_type',
    'registry_entry',
    'type_snapshot',
    'source_hashes',
    'snapshot_sha256',
  ].sort()
  ensure(sameJson(Object.keys(frozenContract ?? {}).sort(), expectedKeys), 'frozen episode_contract 不是 closed schema')
  ensure(sameJson(Object.keys(frozenContract.source_hashes ?? {}).sort(), ['episode_registry', 'episode_types']), 'frozen episode_contract source_hashes 不是 closed schema')
  ensure(/^[0-9a-f]{64}$/.test(frozenContract.source_hashes.episode_registry ?? ''), 'frozen episode_registry source hash 不合法')
  ensure(/^[0-9a-f]{64}$/.test(frozenContract.source_hashes.episode_types ?? ''), 'frozen episode_types source hash 不合法')
  ensure(/^[0-9a-f]{64}$/.test(frozenContract.snapshot_sha256 ?? ''), 'frozen episode_contract snapshot hash 不合法')
  const { snapshot_sha256: frozenSnapshot, ...frozenPayload } = frozenContract
  ensure(frozenSnapshot === canonicalSha256(frozenPayload), 'frozen episode_contract snapshot 未綁自身 canonical payload')
  ensure(sameJson(firstPassContract, frozenContract), 'first-pass／final scan episode_contract 不是 exact frozen bytes')
  ensure(receiptContractHash === frozenSnapshot, 'selection receipt 未綁 frozen episode_contract snapshot')

  const currentContract = buildCurrentEpisodeContract()
  ensure(currentContract.episode === 'ep50' && currentContract.slot_type === 'fri', 'current canonical contract 不是 EP50 Friday slot')
  const { status: frozenStatus, ...frozenStableRegistry } = frozenContract.registry_entry ?? {}
  const { status: currentStatus, ...currentStableRegistry } = currentContract.registry_entry
  const frozenStableIdentity = {
    contract_version: frozenContract.contract_version,
    episode: frozenContract.episode,
    slot_type: frozenContract.slot_type,
    registry_entry: frozenStableRegistry,
  }
  const currentStableIdentity = {
    contract_version: currentContract.contract_version,
    episode: currentContract.episode,
    slot_type: currentContract.slot_type,
    registry_entry: currentStableRegistry,
  }
  ensure(canonicalSha256(frozenStableIdentity) === canonicalSha256(currentStableIdentity), 'frozen episode_contract stable identity 與 current registry 漂移')
  const unchanged = frozenStatus === currentStatus
  const publishedForward = frozenStatus === 'in_production' && currentStatus === 'published'
  ensure(unchanged || publishedForward, 'registry.status lifecycle 只允許不變或 in_production -> published')
  if (unchanged) {
    // 當前 lifecycle 未前進時，registry/type/source hashes 必須 exact current；
    // 不能只重簽 first-pass、scan、receipt 三份假 contract 自我授權。
    ensure(canonicalSha256(frozenContract) === canonicalSha256(currentContract), 'EP50 frozen episode_contract 不是 exact current canonical contract')
  }
  // published forward 時不拿今天的 type schema 回頭撤銷已發行卡；frozen type
  // 由 self-hash + first-pass exact bytes + receipt hash + finalization first-pass hash 保護。
  return { currentContract, lifecycle: unchanged ? 'unchanged_exact_current' : 'in_production_to_published' }
}

const runResignedEpisodeContractProbe = () => {
  const actualScan = readJson(SCAN_PATH)
  const actualFirstPass = readJson(SELECTION_FIRST_PASS_PATH)
  const actualReceipt = readJson(SELECTION_PREFLIGHT_PATH)
  const actualAuthority = assertEpisodeContractAuthority({
    frozenContract: actualScan.episode_contract,
    firstPassContract: actualFirstPass.episode_contract,
    receiptContractHash: actualReceipt.source_hashes?.episode_contract,
  })
  ensure(actualAuthority.lifecycle === 'unchanged_exact_current', `當前 EP50 contract 未 exact current：${actualAuthority.lifecycle}`)
  const current = buildCurrentEpisodeContract()
  const fakePayload = structuredClone(current)
  delete fakePayload.snapshot_sha256
  fakePayload.registry_entry.air_date = '2026-08-29'
  fakePayload.registry_entry.weekday = 'sat'
  const resignedFake = { ...fakePayload, snapshot_sha256: canonicalSha256(fakePayload) }
  let rejected = null
  try {
    assertEpisodeContractAuthority({
      frozenContract: resignedFake,
      firstPassContract: structuredClone(resignedFake),
      receiptContractHash: resignedFake.snapshot_sha256,
    })
  } catch (error) {
    rejected = error
  }
  ensure(rejected && /stable identity|exact current/.test(rejected.message), `共同重簽假 contract 未被 current authority 擋下：${rejected?.message ?? 'no error'}`)
  const probeStageRoot = stageDir
  cleanupStage()
  ensure(!fs.existsSync(probeStageRoot), `episode contract probe staging 未清：${probeStageRoot}`)
  console.log(`EPISODE CONTRACT PROBES PASS · current EP50 exact canonical · jointly re-signed fake rejected · ${rejected.message}`)
}

// 單檔 rename 是 atomic，但八檔逐一 rename 不是 transaction。這裡先把所有
// canonical 搬進同 volume backup，再安裝全部 staged artifacts；任一 install
// 失敗就把已裝的新檔搬回 staging，最後逐檔還原 originals，避免新舊混搭。
const promoteArtifactGroup = (pairs, { failAfterInstalls = null } = {}) => {
  const records = pairs.map(([staged, canonical], index) => ({
    staged,
    canonical,
    backup: join(stageDir, `.promotion-backup-${index}-${basename(canonical)}`),
    hadOriginal: fs.existsSync(canonical),
  }))
  ensure(records.length > 0, 'atomic promotion 缺 artifacts')
  ensure(new Set(records.map((record) => record.staged)).size === records.length, 'atomic promotion staged path 重複')
  ensure(new Set(records.map((record) => record.canonical)).size === records.length, 'atomic promotion canonical path 重複')
  for (const record of records) ensure(fs.existsSync(record.staged), `atomic promotion 缺 staged artifact：${record.staged}`)
  if (failAfterInstalls !== null) {
    ensure(Number.isInteger(failAfterInstalls) && failAfterInstalls >= 1 && failAfterInstalls <= records.length, 'failure injection install index 超出範圍')
  }

  const backedUp = []
  const installed = []
  try {
    for (const record of records) {
      if (!record.hadOriginal) continue
      fs.renameSync(record.canonical, record.backup)
      backedUp.push(record)
    }
    for (const record of records) {
      fs.renameSync(record.staged, record.canonical)
      installed.push(record)
      if (installed.length === failAfterInstalls) {
        const injected = new Error(`atomic promotion injected failure after install ${installed.length}`)
        injected.code = 'EP50_ATOMIC_PROMOTION_INJECTED'
        throw injected
      }
    }
  } catch (promotionError) {
    const rollbackErrors = []
    for (const record of installed.toReversed()) {
      try {
        if (fs.existsSync(record.canonical)) fs.renameSync(record.canonical, record.staged)
      } catch (error) {
        rollbackErrors.push(`移回 staged ${record.canonical}: ${error.message}`)
      }
    }
    for (const record of backedUp.toReversed()) {
      try {
        if (fs.existsSync(record.backup)) fs.renameSync(record.backup, record.canonical)
      } catch (error) {
        rollbackErrors.push(`還原 original ${record.canonical}: ${error.message}`)
      }
    }
    if (rollbackErrors.length) {
      // rollback 不完整時絕不能讓 exit hook 刪掉仍握有 originals 的 backup。
      preserveStageOnExit = true
      throw new AggregateError(
        [promotionError, ...rollbackErrors.map((message) => new Error(message))],
        `atomic promotion rollback 不完整；保留救援資料：${stageDir}`,
      )
    }
    for (const record of records) ensure(!fs.existsSync(record.backup), `rollback 後 backup 未清：${record.backup}`)
    throw promotionError
  }

  // 到這裡代表八檔已全數安裝；backup 清理失敗不會形成新舊混搭，
  // 但保留 stage 供人工清理，避免 exit hook 誤刪 originals。
  try {
    for (const record of backedUp) fs.rmSync(record.backup)
  } catch (error) {
    preserveStageOnExit = true
    throw new Error(`atomic promotion 已全數安裝，但 backup 清理失敗；保留救援資料：${stageDir}；${error.message}`)
  }
}

const runAtomicPromotionProbe = () => {
  const artifactNames = [
    'forecast-contracts.json',
    'frozen-calls.json',
    'card-data.json',
    'EP50-下週族群風向.html',
    ...names,
  ]
  const targetDir = join(stageDir, 'probe-targets')
  const stagedDir = join(stageDir, 'probe-staged')
  fs.mkdirSync(targetDir)
  fs.mkdirSync(stagedDir)
  const pairs = artifactNames.map((name, index) => {
    const canonical = join(targetDir, name)
    const staged = join(stagedDir, name)
    fs.writeFileSync(canonical, `original-${index}-${name}\n`)
    fs.writeFileSync(staged, `replacement-${index}-${name}\n`)
    return [staged, canonical]
  })
  const originalHashes = Object.fromEntries(pairs.map(([, canonical]) => [canonical, sha256(canonical)]))
  let injected = null
  try {
    promoteArtifactGroup(pairs, { failAfterInstalls: 4 })
  } catch (error) {
    injected = error
  }
  ensure(injected?.code === 'EP50_ATOMIC_PROMOTION_INJECTED', `failure injection 未在第 4 個 install 觸發：${injected?.message ?? 'no error'}`)
  for (const [, canonical] of pairs) ensure(sha256(canonical) === originalHashes[canonical], `rollback byte hash 不同：${canonical}`)
  ensure(!fs.readdirSync(stageDir).some((name) => name.startsWith('.promotion-backup-')), 'rollback 後仍有 backup')
  const probeStageRoot = stageDir
  cleanupStage()
  ensure(!fs.existsSync(probeStageRoot), `probe staging 未清：${probeStageRoot}`)
  console.log(`ATOMIC PROMOTION PROBE PASS · ${artifactNames.length} targets · injected after install 4 · originals restored by byte hash · staging/backup clean`)
}

if (promotionProbeMode) {
  runAtomicPromotionProbe()
  process.exit(0)
}
if (episodeContractProbeMode) {
  runResignedEpisodeContractProbe()
  process.exit(0)
}

const scan = readJson(SCAN_PATH)
const verdicts = readJson(VERDICTS_PATH)
const scoring = readJson(SCORING_PATH)
const definitionLock = readJson(DEFINITION_LOCK_PATH)
const revealAdjudication = readJson(REVEAL_ADJUDICATION_PATH)
const selectionFirstPass = readJson(SELECTION_FIRST_PASS_PATH)
const selectionPreflight = readJson(SELECTION_PREFLIGHT_PATH)
const selectionFinalization = readJson(SELECTION_FINALIZATION_PATH)
const profileSourceContracts = readJson(EP48_CONTRACTS_PATH)
const researchMainlinePolicy = validateResearchMainlinePolicy(readJson(RESEARCH_MAINLINE_POLICY_PATH))
const researchMainlineIssuance = validateResearchMainlineIssuance(readJson(RESEARCH_MAINLINE_ISSUANCE_PATH), {
  policy: researchMainlinePolicy,
})
const researchMainlineUniverse = loadPinnedResearchMainlineCandidateUniverse({
  podcastDir: PODCAST_DIR,
  issuance: researchMainlineIssuance,
})
// Card② 是 EP48 開獎，不是四象限的「第二格」。四份 authority 必須與
// 本次已完成的 verdict pipeline 完全一致，renderer 不自行重算數字。
ensure(sha256(VERDICTS_PATH) === '1fb7c9dcf56a21f0c56c5b0071607456da2e1442f1175e82fce1406a8ffaad82', 'Card② verdicts authority 漂移；禁止繼續出圖')
ensure(sha256(SCORING_PATH) === 'fbc884be92765ec42c74d6d52be4e2285eb7a95c86b922e54137db29017b3ec5', 'Card② scoring authority 漂移；禁止繼續出圖')
ensure(sha256(DEFINITION_LOCK_PATH) === '9e221d547b8bb7abe0f09bd4be1d08edb08d6966cca16437c676beff7083d3c8', 'Card② definition lock 漂移；禁止繼續出圖')
ensure(sha256(REVEAL_ADJUDICATION_PATH) === '0157bad940a1b82b3ed33b24047f1b14bf2292722d5ffbfc99b5d3be1cae0e7c', 'Card② reveal adjudication authority 漂移；禁止繼續出圖')
const episode = Number(scan.metadata?.episode)
ensure(episode === 50, `biaotai-scan episode 應為 50，實際 ${scan.metadata?.episode}`)
ensure(verdicts.episode === 'ep50', `verdicts episode 應為 ep50，實際 ${verdicts.episode}`)
ensure(scoring.episode === 'EP50', `scoring episode 應為 EP50，實際 ${scoring.episode}`)
ensure(scan.validation?.official_date_gate === 'PASS', 'biaotai-scan official_date_gate 非 PASS')
ensure(scan.validation?.dual_market_price === 'PASS', 'biaotai-scan dual_market_price 非 PASS')
ensure(scan.validation?.dual_market_institutional === 'PASS', 'biaotai-scan dual_market_institutional 非 PASS')

const scannerQ1 = scan.main_ranking ?? []
const q2 = scan.expressed_ranking ?? []
const q3 = scan.flow_out_ranking ?? []
const q4 = scan.divergence_ranking ?? []
for (const [quadrant, rows] of Object.entries({ q1: scannerQ1, q2, q3, q4 })) {
  ensure(Array.isArray(rows) && rows.length <= 2, `${quadrant} finalized ranking 必須是 0–2 席`)
}
ensure(researchMainlineIssuance.episode === 'ep50', 'research-mainline issuance episode 不是 ep50')
ensure(researchMainlineIssuance.policy_ref.path === 'data/strategy-evaluation/research-mainline-shadow-policy-v1.json', 'research-mainline policy path 漂移')
ensure(researchMainlineIssuance.policy_ref.sha256 === sha256(RESEARCH_MAINLINE_POLICY_PATH), 'research-mainline issuance 沒有 pin current policy bytes')
ensure(researchMainlineIssuance.policy_ref.version === researchMainlinePolicy.policy_version, 'research-mainline policy version 漂移')

// Selection preflight 已由唯一 runner 以本輪 selection_week_end 的固定 as-of
// 產生。出圖只驗 scan 內嵌 receipt、外部 receipt、finalization 三者 exact equality，
// 不得再呼叫 legacy positional preflight 重新抓 current 資料，否則同一張卡會隨日期漂移。
ensure(selectionPreflight.contract_version === 'selected-prefix-preflight-v1', 'selection preflight contract_version 不符')
ensure(selectionPreflight.gate === 'PASS' && (selectionPreflight.failed_quadrants ?? []).length === 0, 'selection preflight 不是全格 PASS')
ensure(sameJson(scan.selection_preflight, selectionPreflight), 'biaotai-scan 內嵌 selection_preflight 與外部 receipt 不同')
ensure(selectionFinalization.contract_version === 'selected-prefix-finalization-v1', 'selection finalization contract_version 不符')
ensure(selectionFinalization.episode === 'ep50', 'selection finalization episode 不符')
ensure(selectionFinalization.scan_sha256 === sha256(SCAN_PATH), 'selection finalization 沒綁 current biaotai-scan')
ensure(selectionFinalization.receipt_sha256 === sha256(SELECTION_PREFLIGHT_PATH), 'selection finalization 沒綁 current selection-preflight')
ensure(selectionFinalization.first_pass_sha256 === sha256(SELECTION_FIRST_PASS_PATH), 'selection finalization 沒綁 immutable selection-first-pass')
ensure(selectionFinalization.selection_week_end === dateOnly(scan.metadata.selection_week_end), 'selection finalization selection_week_end 漂移')
ensure(selectionFinalization.week_start === dateOnly(scan.metadata.week_start), 'selection finalization week_start 漂移')
ensure(selectionFinalization.price_start === dateOnly(scan.metadata.price_start), 'selection finalization price_start 漂移')
const selectionSlotDate = dateOnly(scan.metadata.selection_slot_date)
const marketAsOfDate = dateOnly(scan.metadata.market_as_of_date)
ensure(/^\d{4}-\d{2}-\d{2}$/.test(selectionSlotDate), 'scanner selection_slot_date 缺完整日期')
ensure(/^\d{4}-\d{2}-\d{2}$/.test(marketAsOfDate), 'scanner market_as_of_date 缺完整日期')
ensure(selectionSlotDate === dateOnly(scan.metadata.selection_week_end), 'scanner selection_slot_date 不是 selection_week_end')
ensure(selectionFirstPass.metadata?.episode === 50 && scan.metadata?.episode === 50, 'first-pass／scanner episode 不是 EP50')
ensure(dateOnly(selectionFirstPass.metadata?.selection_slot_date) === selectionSlotDate, 'first-pass selection_slot_date 與 scanner 不同')
ensure(dateOnly(selectionPreflight.selection_slot_date) === selectionSlotDate, 'preflight selection_slot_date 與 scanner 不同')
ensure(dateOnly(selectionFinalization.selection_slot_date) === selectionSlotDate, 'finalization selection_slot_date 與 scanner 不同')
ensure(dateOnly(selectionFirstPass.metadata?.market_as_of_date) === marketAsOfDate, 'first-pass market_as_of_date 與 scanner 不同')
ensure(dateOnly(selectionPreflight.market_as_of_date) === marketAsOfDate, 'preflight market_as_of_date 與 scanner 不同')
ensure(dateOnly(selectionFinalization.market_as_of_date) === marketAsOfDate, 'finalization market_as_of_date 與 scanner 不同')
const episodeContractAuthority = assertEpisodeContractAuthority({
  frozenContract: scan.episode_contract,
  firstPassContract: selectionFirstPass.episode_contract,
  receiptContractHash: selectionPreflight.source_hashes?.episode_contract,
})
ensure(selectionPreflight.scan_sha256 === sha256(SELECTION_FIRST_PASS_PATH), 'preflight scan_sha256 沒綁 immutable selection-first-pass')
ensure(selectionPreflight.source_hashes?.first_pass_scan === sha256(SELECTION_FIRST_PASS_PATH), 'preflight first_pass_scan hash 漂移')
ensure(selectionPreflight.first_pass_snapshot_path === 'selection-first-pass.json', 'preflight first_pass_snapshot_path 漂移')
ensure(selectionPreflight.as_of_date === marketAsOfDate, 'preflight as_of_date 不是 canonical market_as_of_date')
ensure(selectionPreflight.end_date_exclusive === addDays(marketAsOfDate, 1), 'preflight end_date_exclusive 不是 market_as_of_date + 1')
ensure(selectionPreflight.as_of_date === selectionFinalization.selection_week_end, 'selection preflight as-of 不是 selection_week_end')
ensure(selectionPreflight.source_hashes?.selection_policy === scan.selection_policy_hash, 'selection preflight 沒綁 current selection policy')
ensure(selectionPreflight.source_hashes?.selection_snapshot === scan.selection_snapshot_sha256, 'selection preflight 沒綁 current selection snapshot')
ensure(scan.selection_policy && typeof scan.selection_policy === 'object', 'biaotai-scan 缺 selection_policy snapshot')
ensure(scan.selection_policy.policy_version === 'a3-sector-first-r1-2026-08-23', 'EP50 formal roster 必須是事前凍結的 A3')
ensure(scan.selection_policy_hash === '06d1f33bd761c854af6c5febac93d8a9b881f6bf9744ddbd05e2a39528f38e83', 'EP50 A3 policy hash 漂移')
ensure(scan.selection_snapshot_sha256 === 'e590f1b1866c7e4c91fc124351ce13b0cdeb26efd628860da6bb9bc4f9176e92', 'EP50 A3 selection snapshot 漂移')

const q3Semantics = scan.quadrant_semantics?.q3
ensure(q3Semantics && sameJson(q3Semantics, scan.selection_policy?.q3_semantics), 'Q3 source definition 與 selection policy 不同')
// Frozen source 仍保存 legacy label；本輪對話稽核確認它是 agent 提案，
// 不是主持人逐字裁定。公開卡改用直接對應 ±5 個百分點規則的白話顯示名，
// 不動已 hash-bound 的 selection inputs。
ensure(q3Semantics.public_label === '③ 外資投信雙賣＋股價還撐著', 'Q3 frozen source label 漂移')
ensure(q3Semantics.machine_key === 'foreign_trust_dual_sell_price_not_materially_lagging_market', 'Q3 machine key 漂移')
ensure(Number(q3Semantics.max_abs_excess_pct_points) === 5, 'Q3 frozen 相對市場界線不是 ±5 個百分點')
const Q3_PUBLIC_CARD_LABEL = '③ 外資投信雙賣＋股價貼近大盤'

const rankedByQuadrant = { q1: scannerQ1, q2, q3, q4 }
for (const [quadrant, rows] of Object.entries(rankedByQuadrant)) {
  const receipt = selectionPreflight.quadrants?.[quadrant]
  const rankedCodes = rows.map((item) => item.stock_id)
  ensure(receipt?.capacity === 2 && receipt?.gate === 'PASS', `${quadrant} selection receipt 非 capacity=2 PASS`)
  ensure(sameJson(receipt.selected_stock_ids, rankedCodes), `${quadrant} scan ranking 與 receipt selected_stock_ids 不同`)
  ensure(!(receipt.resolved_prefix ?? []).some((item) => item.status === 'UNKNOWN'), `${quadrant} resolved prefix 含 UNKNOWN`)
  ensure(sameJson(
    (receipt.resolved_prefix ?? []).filter((item) => item.status === 'PASS').map((item) => item.stock_id),
    rankedCodes,
  ), `${quadrant} resolved prefix 的 PASS 順序與 finalized ranking 不同`)
  for (const item of receipt.resolved_prefix ?? []) {
    ensure(selectionPreflight.evaluations?.[item.stock_id]?.status === item.status, `${quadrant} ${item.stock_id} prefix/evaluation status 不同`)
  }
}

const evidenceByCode = new Map((scan.evidence ?? []).map((item) => [item.stock_id, item]))
const q1 = researchMainlineIssuance.calls
  .filter((call) => call.kind === 'STOCK')
  .map((call) => {
    const evidence = evidenceByCode.get(String(call.stock_id))
    ensure(evidence, `research-mainline ${call.stock_id} 不在 biaotai-scan.evidence，無法公開風險`)
    ensure(call.name === evidence.name, `research-mainline ${call.stock_id} 股名與 scanner evidence 不同`)
    ensure(Math.abs(Number(call.prior_week_return_pct) - Number(evidence.price.adjusted_return_pct)) < 0.0001, `research-mainline ${call.stock_id} 前週報酬與 scanner evidence 漂移`)
    return {
      stock_id: String(call.stock_id),
      name: call.name,
      market: evidence.market,
      industry: evidence.industry,
      status: '埋伏',
      foreign_lots: Number(evidence.metrics.foreign_lots),
      trust_lots: Number(evidence.metrics.trust_lots),
      adjusted_return_pct: Number(evidence.price.adjusted_return_pct),
      researchCall: call,
    }
  })
ensure(q1.length <= 2, 'research-mainline Q1 不得超過兩席')

const rawRanking = [
  ...q1.map((item) => ({ ...item, quadrant: 1, sourceArray: 'research-mainline-shadow-issuance.calls' })),
  ...q2.map((item) => ({ ...item, quadrant: 2, sourceArray: 'expressed_ranking' })),
  ...q3.map((item) => ({ ...item, quadrant: 3, sourceArray: 'flow_out_ranking' })),
  ...q4.map((item) => ({ ...item, quadrant: 4, sourceArray: 'divergence_ranking' })),
]
const rawCodes = rawRanking.map((item) => item.stock_id)
ensure(new Set(rawCodes).size === rawCodes.length, '四格 scanner ranking 出現重複代號')
const ranking = rawRanking
const rankingCodes = ranking.map((item) => item.stock_id)
ensure(new Set(rankingCodes).size === rankingCodes.length, 'ranking 出現重複代號')

for (const stock of q3) {
  const evidence = evidenceByCode.get(stock.stock_id)
  ensure(evidence, `Q3 ${stock.stock_id} 缺 source evidence`)
  ensure(Number(evidence.metrics?.foreign_lots) < 0 && Number(evidence.metrics?.trust_lots) < 0, `Q3 ${stock.stock_id} 不是外資投信週雙賣`)
  ensure(Number(evidence.metrics?.recent2_foreign_lots) < 0 && Number(evidence.metrics?.recent2_trust_lots) < 0, `Q3 ${stock.stock_id} 近 2 日不是外資投信雙賣`)
  ensure(Math.abs(Number(evidence.metrics?.excess_pct_points)) <= Number(q3Semantics.max_abs_excess_pct_points), `Q3 ${stock.stock_id} 股價已明顯落後市場，不符合「還撐著」`)
}
const q2BaselineCodes = new Set(scan.q2_entry_baseline?.public_q2_stock_ids ?? [])
const hydrate = (item) => {
  const evidence = evidenceByCode.get(item.stock_id)
  ensure(evidence, `${item.stock_id} 不在 biaotai-scan.evidence`)
  ensure(item.name === evidence.name, `${item.stock_id} ranking 與 evidence 名稱不同`)
  if (item.quadrant === 2) ensure(item.status === evidence.status?.label, `${item.stock_id} status pill 未直接取 scanner status`)
  ensure(Math.abs(Number(item.foreign_lots) - Number(evidence.metrics.foreign_lots)) < 0.0001, `${item.stock_id} 外資值 drift`)
  ensure(Math.abs(Number(item.trust_lots) - Number(evidence.metrics.trust_lots)) < 0.0001, `${item.stock_id} 投信值 drift`)
  ensure(Math.abs(Number(item.adjusted_return_pct) - Number(evidence.price.adjusted_return_pct)) < 0.0001, `${item.stock_id} 報酬值 drift`)
  const q2Gate = item.quadrant === 2 ? evidence.gates?.quadrant_1_2 : null
  if (item.quadrant === 2) {
    const expectedClass = q2BaselineCodes.has(item.stock_id) ? 'continuation' : 'new'
    ensure(q2Gate?.entry_class === expectedClass, `${item.stock_id} Q2 entry_class 與正式公開 baseline 不一致`)
    ensure(q2Gate?.q2_entry_gate_pass === true && q2Gate?.authoritative_price_stage_gate_pass === true, `${item.stock_id} Q2 authoritative entry gate 非 PASS`)
    if (expectedClass === 'new') ensure(Number(evidence.metrics.raw_return_pct) > 20, `${item.stock_id} 新進 Q2 週原始報酬未嚴格超過 20%`)
    if (expectedClass === 'continuation') ensure(Number(evidence.metrics.foreign_lots) >= 500 && Number(evidence.metrics.trust_lots) >= 500, `${item.stock_id} 續訊號 Q2 未通過外資／投信各 500 張`)
  }
  return { ...item, evidence, q2Gate }
}
const selected = ranking.map(hydrate)
const q1RetrospectiveCodes = scannerQ1.map((item) => item.stock_id)
const q2RetrospectiveCodes = selectionPreflight.quadrants.q2.resolved_prefix.filter((item) => item.status === 'PASS').map((item) => item.stock_id)
const q1Selected = selected.filter((item) => item.quadrant === 1)
const q2Selected = selected.filter((item) => item.quadrant === 2)
const q3Selected = selected.filter((item) => item.quadrant === 3)
const q4Selected = selected.filter((item) => item.quadrant === 4)
// Card③ 與 Card④ 必須是同一批 finalized calls。A2 shadow 只留在
// scanner 內部 evidence，不得進入公開 card-data 或版面。
const retrospectiveMatrixDisplayCodes = [...q1Selected, ...q2Selected].map((item) => item.stock_id)
const matrixSelected = selected.map((item) => ({ ...item, isQ1Shadow: false }))
const matrixDisplayCodes = matrixSelected.map((item) => item.stock_id)
ensure(JSON.stringify(matrixDisplayCodes) === JSON.stringify(rankingCodes), 'Card③ 與 Card④ 正式名單不同')
const quadrantCounts = [q1Selected.length, q2Selected.length, q3Selected.length, q4Selected.length]
const quadrantCountCopy = quadrantCounts.join('／')
const emptyQuadrants = quadrantCounts.flatMap((count, index) => count === 0 ? [index + 1] : [])
const excludedByPreflight = Object.entries(selectionPreflight.quadrants)
  .flatMap(([quadrant, receipt]) => (receipt.resolved_prefix ?? []).map((item, index) => ({
    quadrant,
    scannerRank: index + 1,
    ...item,
  })))
  .filter((item) => item.status !== 'PASS')
  .map((item) => {
    ensure(item.status === 'HARD_BLOCK', `${item.quadrant} ${item.stock_id} 非 PASS 結果不是 HARD_BLOCK`)
    const evaluation = selectionPreflight.evaluations?.[item.stock_id]
    ensure(evaluation?.status === item.status, `${item.quadrant} ${item.stock_id} excluded receipt／evaluation status 不同`)
    const evidence = evidenceByCode.get(item.stock_id)
    ensure(evidence, `${item.quadrant} excluded ${item.stock_id} 不在 scanner evidence`)
    return {
      call_id: `EP${episode}-${item.stock_id}`,
      code: item.stock_id,
      name: evidence.name,
      source_array: `selection_preflight.quadrants.${item.quadrant}.resolved_prefix`,
      scanner_rank: item.scannerRank,
      status: item.status,
      reason_code: evaluation.reason_code,
      observed: evaluation.metrics,
      owner_ruling: null,
      disposition: 'excluded_before_finalization',
      scored: false,
      replacement: null,
    }
  })

const asOf = dateOnly(scan.metadata.week_end)
const actualStart = dateOnly(scan.metadata.week_start)
const priceStart = dateOnly(scan.metadata.price_start)
const issuedAt = asOf
const predictionStart = nextMonday(asOf)
const predictionEnd = addDays(predictionStart, 4)
const nextRevealEpisode = episode + 2
const marketTwse = scan.market_summary?.['上市']
const marketTpex = scan.market_summary?.['上櫃']
ensure(marketTwse && marketTpex, 'biaotai-scan 缺上市／上櫃 market_summary')
const exits = scan.exits ?? []
const exitNames = exits.map((item) => displayStockName(item.name))
ensure(exitNames.length === exits.length && exitNames.every(Boolean), '退場名單缺公開股名')
const displayRuleVersion = String(scan.metadata.rule_version).replace(/-\d{4}-\d{2}-\d{2}$/, '')

const researchProfileId = 'research-mainline-shadow-v1.ambush@1'
const researchPolicyRef = {
  path: researchMainlineIssuance.policy_ref.path,
  version: researchMainlineIssuance.policy_ref.version,
  sha256: researchMainlineIssuance.policy_ref.sha256,
}
const researchIssuanceRef = {
  path: 'ep50/research-mainline-shadow-issuance.json',
  sha256: sha256(RESEARCH_MAINLINE_ISSUANCE_PATH),
}
const hybridSelectionAuthority = {
  contract_version: HYBRID_QUADRANT_SELECTION_CONTRACT,
  copy_bindings: {
    cover_kicker: {
      metric: 'candidate_universe_deep_dive_count',
      value: researchMainlineUniverse.deep_dive_count,
    },
    cover_non_q1_count: {
      metric: 'hybrid_roster_non_q1_count',
      value: q2.length + q3.length + q4.length,
    },
    cover_q1_count: {
      metric: 'hybrid_roster_q1_count',
      value: q1.length,
    },
  },
  q1: {
    lane: 'research_mainline',
    capacity: 2,
    stock_ids: q1.map((stock) => stock.stock_id),
    cash_slots: 2 - q1.length,
    issuance_ref: researchIssuanceRef,
    policy_ref: researchPolicyRef,
  },
  q2_q4: {
    lane: 'formal_scanner',
    stock_ids_by_quadrant: {
      q2: q2.map((stock) => stock.stock_id),
      q3: q3.map((stock) => stock.stock_id),
      q4: q4.map((stock) => stock.stock_id),
    },
    finalization_ref: {
      path: 'ep50/selection-finalization.json',
      sha256: sha256(SELECTION_FINALIZATION_PATH),
    },
  },
}

const prospectiveQ4ProfileId = 'quadrants-v2.q4-divergence-avoid@3'
const ownerAdjudication = revealAdjudication.post_result_adjudication
ensure(ownerAdjudication?.authority === 'owner' && ownerAdjudication?.timing === 'post_result', 'EP48→EP50 owner adjudication 缺失或授權不符')
ensure(ownerAdjudication.source_episode === 'EP48' && ownerAdjudication.target_episode === 'EP50', 'EP48→EP50 owner adjudication 集數指向漂移')
const prospectiveQ4Profile = ownerAdjudication.profile_snapshots?.[prospectiveQ4ProfileId]
ensure(prospectiveQ4Profile, `owner adjudication 缺 ${prospectiveQ4ProfileId}`)

const profileByQuadrant = {
  1: researchProfileId,
  2: 'quadrants-v2.q2-no-chase@2',
  3: 'quadrants-v2.q3-flow-out@1',
  4: prospectiveQ4ProfileId,
}
const stanceByQuadrant = {
  1: '下週有催化＋股價未反映',
  2: '已發動 · 追高別上',
  3: '流出要避',
  4: '看戲別當佈局',
}
const statusCodeForStock = (stock) => {
  if (stock.quadrant === 1 && stock.researchCall) return 'research_mainline_ambush'
  if (stock.status.includes('衰退')) return 'continuation_decay'
  if (stock.status.includes('流出要避')) return 'flow_out_avoid'
  if (stock.status.includes('看戲別當佈局')) return 'divergence_watch_only'
  if (stock.status.includes('新訊號')) return 'new_signal'
  if (stock.status.includes('續訊號')) return 'continuation'
  throw new Error(`${stock.stock_id} scanner status 無法 typed 化：${stock.status}`)
}
const requiredProfiles = Object.values(profileByQuadrant)
const profileSnapshots = Object.fromEntries(requiredProfiles.map((profile) => {
  const snapshot = profile === researchProfileId
    ? {
        direction: RESEARCH_MAINLINE_SETTLEMENT_DIRECTION,
        tie_policy: 'research_mainline_policy',
        large_hit_policy: 'none',
        threshold: { ...RESEARCH_MAINLINE_SETTLEMENT_THRESHOLD },
        policy_ref: researchPolicyRef,
        issuance_ref: researchIssuanceRef,
      }
    : profile === prospectiveQ4ProfileId
      ? prospectiveQ4Profile
      : profileSourceContracts.profile_snapshots?.[profile]
  ensure(snapshot, `找不到人工定案 profile snapshot：${profile}`)
  if (profile === 'quadrants-v2.q3-flow-out@1') {
    ensure(snapshot.direction === 'underperform', 'Q3 @1 必須是 underperform contract')
    ensure(snapshot.threshold?.metric === 'excess_return_vs_taiex_total_return_pp', 'Q3 @1 metric 漂移')
    ensure(snapshot.threshold?.hit === 'excess < -2' && snapshot.threshold?.partial === '-2 <= excess <= +2' && snapshot.threshold?.miss === 'excess > +2', 'Q3 @1 threshold 漂移')
    return [profile, snapshot]
  }
  return [profile, snapshot]
}))
const q4Prospective = profileSnapshots[prospectiveQ4ProfileId]
ensure(q4Prospective.direction === 'risk_reward_no_position_return_band', 'EP50 新發行 Q4 必須使用 @3 絕對報酬入場尺')
ensure(q4Prospective.threshold?.metric === 'individual_total_return_adjusted_pct', 'Q4 @3 必須使用未四捨五入的還原總報酬')
ensure(q4Prospective.threshold?.hit_lt === 5 && q4Prospective.threshold?.tie_gte === 5 && q4Prospective.threshold?.tie_lte === 10 && q4Prospective.threshold?.miss_gt === 10, 'Q4 @3 的 5%／10% 邊界漂移')
ensure(q4Prospective.large_hit_policy === 'none', 'Q4 @3 不得被超額報酬大中升級覆寫')
const revealProfileSource = definitionLock.scoring_population?.source_contract_snapshot
const revealPopulationSource = definitionLock.scoring_population?.source_published_snapshot
ensure(revealProfileSource?.path === 'ep48/forecast-contracts.json' && revealProfileSource.sha256 === sha256(EP48_CONTRACTS_PATH), 'definition-lock source contract mirror 漂移')
ensure(revealPopulationSource?.path === 'ep48/published-calls.json' && revealPopulationSource.sha256 === sha256(EP48_PUBLISHED_PATH), 'definition-lock source population mirror 漂移')
ensure(revealAdjudication.target_episode === 'EP50' && revealAdjudication.source_episode === 'EP48', 'reveal-adjudication 集數指向漂移')
ensure(sameJson(revealAdjudication.reveal_profile_source, revealProfileSource), 'reveal-adjudication contract source 與 definition-lock 不同')
ensure(sameJson(revealAdjudication.reveal_population_source, revealPopulationSource), 'reveal-adjudication population source 與 definition-lock 不同')
ensure(ownerAdjudication.rulings?.some((ruling) => ruling.effective_profile === prospectiveQ4ProfileId), 'EP48→EP50 owner adjudication 沒有套用 Q4 @3')

const contracts = selected.map((stock) => ({
  call_id: `EP${episode}-${stock.stock_id}`,
  contract_profile: profileByQuadrant[stock.quadrant],
  stance: stanceByQuadrant[stock.quadrant],
  selection_snapshot: stock.quadrant === 1
    ? {
        nomination_source: 'research_mainline',
        price_lane: stock.researchCall.price_lane,
        prior_week_return_pct: stock.researchCall.prior_week_return_pct,
        chips_role: stock.researchCall.chip_risk.role,
        chips_nomination_authority: stock.researchCall.chip_risk.nomination_authority,
      }
    : stock.quadrant === 2
      ? {
        entry_class: stock.q2Gate.entry_class,
        rule_id: stock.q2Gate.q2_entry_gate.rule_id,
        passed: stock.q2Gate.q2_entry_gate_pass,
        raw_return_pct: stock.evidence.metrics.raw_return_pct,
      }
    : stock.quadrant === 3
      ? {
          machine_key: q3Semantics.machine_key,
          public_label: q3Semantics.public_label,
          source_definition: q3Semantics.source_definition,
          max_abs_excess_pct_points: q3Semantics.max_abs_excess_pct_points,
          excess_pct_points_at_issue: stock.evidence.metrics.excess_pct_points,
        }
        : null,
}))

const forecastContracts = {
  schema_version: 'forecast-contracts-v2',
  episode: `EP${episode}`,
  issued_at: issuedAt,
  parent_population: 'published-calls.json',
  _note: `contracts[]／profile_snapshots 是 EP50 卡④新發行 ${selected.length} 檔；① exact bind research-mainline issuance，②③④ exact bind formal scanner。reveal_* 只 pin 住 EP48→EP50 開獎母體。`,
  note: `EP50 新發行 ${selected.length} 檔採 ${quadrantCountCopy} 公開母體。①旺矽使用研究主線尺：週一開盤至週五收盤，<5% 失準、5%–10% 平手、>10%且<20% 中、≥20% 大中。②③④保留 scanner 原尺。`,
  reveal_profile_source: revealProfileSource,
  reveal_population_source: revealPopulationSource,
  window: { start: predictionStart, end: predictionEnd },
  benchmark: 'profile_specific: research Q1 absolute return band; Q2-Q4 use declared profile metric',
  evaluation_order: ['data_pending', 'invalidation', 'threshold', 'large_hit_upgrade'],
  large_hit_rule: 'hit 且 |excess| >= 10pp → 公開 verdict 由「中」升「大中」',
  profile_snapshots: profileSnapshots,
  selection_policy: {
    lane: 'hybrid_research_q1_scanner_q234',
    hybrid_selection_authority: hybridSelectionAuthority,
    policy_snapshot: scan.selection_policy,
    selection_snapshot_sha256: scan.selection_snapshot_sha256,
    selected_prefix_preflight: {
      path: 'ep50/selection-preflight.json',
      sha256: sha256(SELECTION_PREFLIGHT_PATH),
      gate: selectionPreflight.gate,
      as_of_date: selectionPreflight.as_of_date,
    },
    finalization: {
      path: 'ep50/selection-finalization.json',
      sha256: sha256(SELECTION_FINALIZATION_PATH),
    },
    q2_entry_policy: scan.q2_entry_policy,
    q2_entry_baseline: scan.q2_entry_baseline,
    q2_entry_review_eligible: scan.metadata.q2_entry_review_eligible,
  },
  post_result_adjudication: null,
  contracts,
  reveal_episode: `EP${nextRevealEpisode}`,
  _call_id_convention: 'call_id 一律 EP<N>-<四碼代號>；人口由 published-calls.json 管。',
}
const stagedContractsPath = stagedPath(CONTRACTS_PATH)
writeJson(stagedContractsPath, forecastContracts)

const benchmark = 'TAIEX 發行量加權股價報酬指數（TWSE MI_INDEX type=IND）'
const frozenCalls = {
  episode: `EP${episode}`,
  issued: issuedAt,
  status: `FROZEN — 尚未對外發布。Hybrid roster 為① 1／② 2／③ 2／④ 2，公開母體共 ${selected.length} 檔。`,
  note: `卡④唯一計分母體：①②③④依序 ${quadrantCountCopy} 檔，共 ${selected.length} 檔。① exact bind research-mainline issuance，第二席留現金；②③④ exact bind formal scanner。卡③與卡④顯示同一批 ${matrixSelected.length} 檔，卡③只攤開籌碼風險。`,
  hybrid_selection_authority: hybridSelectionAuthority,
  roster_source: {
    path: 'ep50/biaotai-scan.json',
    sha256: sha256(SCAN_PATH),
    mapping: {
      main_ranking: 'legacy_q1_not_public',
      expressed_ranking: 'q2',
      flow_out_ranking: 'q3',
      divergence_ranking: 'q4',
    },
    q2_entry_policy: scan.q2_entry_policy,
    q2_entry_baseline: scan.q2_entry_baseline,
    q2_entry_review_eligible: scan.metadata.q2_entry_review_eligible,
    selection_policy: scan.selection_policy,
    quadrant_semantics: scan.quadrant_semantics,
  },
  preflight_evidence: {
    contract_version: selectionPreflight.contract_version,
    embedded_external_exact_match: true,
    external_path: 'ep50/selection-preflight.json',
    external_sha256: sha256(SELECTION_PREFLIGHT_PATH),
    first_pass_path: 'ep50/selection-first-pass.json',
    first_pass_sha256: sha256(SELECTION_FIRST_PASS_PATH),
    episode_contract_snapshot_sha256: scan.episode_contract.snapshot_sha256,
    episode_contract_lifecycle: episodeContractAuthority.lifecycle,
    finalization_path: 'ep50/selection-finalization.json',
    finalization_sha256: sha256(SELECTION_FINALIZATION_PATH),
    evaluated_on: selectionPreflight.as_of_date,
    end_date_exclusive: selectionPreflight.end_date_exclusive,
    included_result: `PASS — scanner ②③④ selected prefix 全部決議；①改由 research-mainline issuance exact 供給，卡④共 ${selected.length} 檔`,
    exclusion_result: excludedByPreflight.length
      ? `${excludedByPreflight.length} 檔 HARD_BLOCK；不得進入 finalized ranking，容量由後續 PASS 依序補足`
      : '無；未通過者不得進入 finalized ranking，空格不補位',
  },
  excluded_by_preflight: excludedByPreflight,
  price_anchor_date: asOf,
  reveal_episode: `EP${nextRevealEpisode}`,
  groups: selected.map((stock) => stock.name),
  calls: selected.map((stock) => {
    const profile = profileByQuadrant[stock.quadrant]
    const direction = stock.quadrant === 1
      ? `① 研究主線埋伏：前週 ${fmtSigned(stock.adjusted_return_pct, 2)}%；週一開盤至週五收盤 <5% 失準、5%–10% 平手、>10%且<20% 中、≥20% 大中。`
      : stock.quadrant === 2
        ? `② 法人買＋價已動：週報酬 ${fmtSigned(stock.adjusted_return_pct, 2)}%，觀察窗若跑贏加權報酬指數，勸退語判失準。`
        : stock.quadrant === 3
          ? `${q3Semantics.public_label}：週報酬 ${fmtSigned(stock.adjusted_return_pct, 2)}%，流出要避；期末超額低於 −2 個百分點算中。`
          : `④ 外資投信對做／背離：週報酬 ${fmtSigned(stock.adjusted_return_pct, 2)}%，「看戲別當佈局」採 @3 入場誘因尺；還原總報酬低於 5% 算中、5% 至 10% 算平手、超過 10% 算失準。`
    return {
      call_id: `EP${episode}-${stock.stock_id}`,
      group: stock.name,
      unit: 'stock',
      named_constituents: [`${stock.stock_id} ${stock.name}`],
      direction,
      window: { start: predictionStart, end: predictionEnd },
      contract_profile: profile,
      source_status: stock.status,
      source_status_code: statusCodeForStock(stock),
      issuance_qualifiers: statusCodeForStock(stock) === 'continuation_decay' ? ['buy_flow_decay_below_50pct'] : [],
      threshold: {
        profile_ref: `forecast-contracts.json profile_snapshots[${profile}]`,
      },
      benchmark: stock.quadrant === 1
        ? '不扣大盤；research-mainline settlement 以週一開盤至週五收盤個股絕對總報酬開獎'
        : benchmark,
      signals: [
        ...(stock.quadrant === 1 ? [{
          family: 'research_mainline',
          stance: stock.researchCall.expectation_gap,
          source: 'research-mainline-shadow-issuance.json calls',
        }, {
          family: 'next_week_catalyst',
          stance: stock.researchCall.next_week_catalyst,
          source: '同上',
        }] : []),
        { family: '外資', stance: `${stock.foreign_lots} 張（五日加總）`, source: `biaotai-scan.json evidence` },
        { family: '投信', stance: `${stock.trust_lots} 張（五日加總）`, source: '同上' },
        { family: '價格', stance: `${stock.evidence.price.start_close} → ${stock.evidence.price.end_close}；週高 ${stock.evidence.price.week_high}；MA20 ${stock.evidence.price.ma20}`, source: 'biaotai-scan.json evidence.price' },
        { family: 'preflight', stance: 'selected-prefix receipt PASS', source: 'selection-preflight.json ＋ selection-finalization.json' },
        ...(stock.quadrant === 2 ? [{
          family: 'q2_entry_gate',
          stance: `${stock.q2Gate.entry_class} · ${stock.q2Gate.q2_entry_gate.rule_id} · PASS`,
          source: 'biaotai-scan.json evidence.gates.quadrant_1_2',
        }] : []),
        ...(stock.quadrant === 3 ? [{
          family: 'q3_source_definition',
          stance: q3Semantics.source_definition,
          source: 'biaotai-scan.json quadrant_semantics.q3',
        }] : []),
      ],
      invalidation_policy: stock.quadrant === 1
        ? '事件 checkpoint 只追蹤 thesis 路徑；正式開獎只讀 research-mainline settlement 的週一開盤至週五收盤報酬帶。'
        : stock.quadrant === 4
        ? '未另列 call-level invalidation；只按 contract_profile 的個股還原總報酬 threshold 判定。'
        : '未另列 call-level invalidation；只按 contract_profile 的期末超額報酬 threshold 判定。',
      spoken_evidence: 'ep50/下週族群風向/EP50-下週族群風向.html#quadrant-ranking',
    }
  }),
}
const stagedFrozenPath = stagedPath(FROZEN_PATH)
writeJson(stagedFrozenPath, frozenCalls)

const expectedOpeningRoster = [
  { code: '9910', name: '豐泰', verdict: '失準' },
  { code: '1815', name: '富喬', verdict: '失準' },
  { code: '2615', name: '萬海', verdict: '大中' },
  { code: '3702', name: '大聯大', verdict: '中' },
  { code: '2481', name: '強茂', verdict: '失準' },
  { code: '2316', name: '楠梓電', verdict: '中' },
  { code: '2428', name: '興勤', verdict: '平手' },
]
ensure(sameJson(
  (verdicts.results ?? []).map(({ code, name, verdict }) => ({ code: String(code), name, verdict })),
  expectedOpeningRoster,
), 'Card② EP48 七檔／順序／判定漂移')
ensure((scoring.items ?? []).length === expectedOpeningRoster.length, '卡② scoring 母體應為 7 檔')
const scoreCounts = (verdicts.results ?? []).reduce((out, item) => {
  out[item.verdict] = (out[item.verdict] ?? 0) + 1
  return out
}, { 大中: 0, 中: 0, 失準: 0, 平手: 0 })
const baselineScoreCounts = (verdicts.results ?? []).reduce((out, item) => {
  const baseline = item.baseline_verdict ?? item.verdict
  out[baseline] = (out[baseline] ?? 0) + 1
  return out
}, { 大中: 0, 中: 0, 失準: 0, 平手: 0 })
for (const verdict of ['大中', '中', '失準', '平手']) {
  ensure(scoreCounts[verdict] === verdicts.strip?.[verdict], `${verdict} 計數與 verdicts.strip 不同`)
  ensure(scoreCounts[verdict] === scoring.expected_strip?.[verdict], `${verdict} 計數與 scoring.expected_strip 不同`)
  ensure(baselineScoreCounts[verdict] === verdicts.baseline_strip?.[verdict], `${verdict} 原尺計數與 verdicts.baseline_strip 不同`)
}
ensure(sameJson(scoreCounts, { 大中: 1, 中: 2, 失準: 3, 平手: 1 }), 'Card② 計分條不是 1／2／3／1')
ensure(sameJson(baselineScoreCounts, { 大中: 1, 中: 2, 失準: 4, 平手: 0 }), 'Card② 原尺計分條不是 1／2／4／0')
const hitCount = scoreCounts.大中 + scoreCounts.中
const decidedCount = hitCount + scoreCounts.失準
const denominator = scoreCounts.大中 + scoreCounts.中 + scoreCounts.失準
ensure(decidedCount === denominator, '已決檔數與命中率分母不同')
const hitRate = hitCount / denominator * 100
ensure(Math.round(hitRate * 10) / 10 === verdicts.hit_rate_pct, '命中率無法由 strip 反算')
ensure(verdicts.hit_rate_pct === scoring.hit_rate_pct, 'verdicts 與 scoring 命中率不同')
const baselineHitCount = baselineScoreCounts.大中 + baselineScoreCounts.中
const baselineDenominator = baselineHitCount + baselineScoreCounts.失準
const baselineHitRate = baselineHitCount / baselineDenominator * 100
ensure(Math.round(baselineHitRate * 10) / 10 === verdicts.baseline_hit_rate_pct, '原尺命中率無法由 baseline_strip 反算')

const scoringByCode = new Map(scoring.items.map((item) => [parseStock(item.stock).code, item]))
const ownerEffects = ownerAdjudication.expected_effects ?? []
const ownerEffectsByCall = new Map(ownerEffects.map((effect) => [effect.call_id, effect]))
ensure(ownerEffectsByCall.size === ownerEffects.length, 'owner adjudication expected_effects call_id 重複')
const ownerRulings = ownerAdjudication.rulings ?? []
const ownerRulingsById = new Map(ownerRulings.map((ruling) => [ruling.ruling_id, ruling]))
ensure(ownerRulingsById.size === ownerRulings.length, 'owner adjudication ruling_id 重複')
const hostVerdictRank = new Map([['失準', 0], ['平手', 1], ['中', 2], ['大中', 3]])
const deriveHostEffect = (baseline, effective) => {
  ensure(hostVerdictRank.has(baseline) && hostVerdictRank.has(effective), `無法推導 effect_on_host：${baseline}→${effective}`)
  const delta = hostVerdictRank.get(effective) - hostVerdictRank.get(baseline)
  return delta > 0 ? 'favorable' : delta < 0 ? 'unfavorable' : 'unchanged'
}
const openingItems = verdicts.results.map((result) => {
  const item = scoringByCode.get(String(result.code))
  ensure(item, `scoring 找不到 ${result.code}`)
  ensure(item.verdict === result.verdict, `${result.code} verdict drift`)
  ensure(Math.abs(Number(item.excess_pp) - Number(result.excess_pp)) < 0.0001, `${result.code} excess drift`)
  ensure(item.contract_profile === result.issuance_profile, `${result.code} issuance profile drift`)
  ensure(item.effective_profile === result.profile, `${result.code} effective profile drift`)
  ensure(item.baseline_verdict === result.baseline_verdict, `${result.code} baseline verdict drift`)
  ensure(item.post_result_ruling === result.post_result_ruling, `${result.code} post-result ruling drift`)
  ensure(sameJson(item.metric_values, result.metric_values), `${result.code} metric values drift`)

  const expectedEffect = ownerEffectsByCall.get(result.call_id) ?? null
  let derivedEffect = null
  if (result.post_result_ruling) {
    const ruling = ownerRulingsById.get(result.post_result_ruling)
    ensure(ruling, `${result.code} owner adjudication 找不到 ruling ${result.post_result_ruling}`)
    ensure(expectedEffect, `${result.code} 錄後改判缺 expected_effects`)
    ensure(ruling.effective_profile === result.profile, `${result.code} ruling effective profile drift`)
    ensure(expectedEffect.baseline_profile === result.issuance_profile, `${result.code} expected baseline profile drift`)
    ensure(expectedEffect.effective_profile === result.profile, `${result.code} expected effective profile drift`)
    ensure(expectedEffect.baseline_verdict === result.baseline_verdict, `${result.code} expected baseline verdict drift`)
    ensure(expectedEffect.effective_verdict === result.verdict, `${result.code} expected effective verdict drift`)
    derivedEffect = deriveHostEffect(result.baseline_verdict, result.verdict)
    ensure(expectedEffect.effect_on_host === derivedEffect, `${result.code} owner effect_on_host 無法由 verdict 推導`)
    ensure(item.effect_on_host === derivedEffect, `${result.code} scoring effect_on_host drift`)
  } else {
    ensure(!expectedEffect, `${result.code} 有 expected_effects 卻沒有錄後 ruling`)
    ensure(item.effect_on_host == null, `${result.code} 沒有錄後 ruling 卻帶 effect_on_host`)
  }
  return {
    ...item,
    verdict: result.verdict,
    excess_pp: result.excess_pp,
    effect_on_host: derivedEffect,
  }
})
const adjustedOpeningItems = openingItems.filter((item) => {
  const raw = Number(item.raw_return_pct)
  const published = Number(item.published_return_pct)
  ensure(Number.isFinite(raw), `${item.stock} scoring-population 缺 raw_return_pct`)
  ensure(Number.isFinite(published), `${item.stock} scoring-population 缺 published_return_pct`)
  return Math.abs(raw - published) > 0.05
})

const verdictClass = {
  大中: { key: 'big', pill: 'p-big' },
  中: { key: 'hit', pill: 'p-hit' },
  失準: { key: 'miss', pill: 'p-miss' },
  平手: { key: 'tbd', pill: 'p-keep' },
}
const openingRows = openingItems.map((item) => {
  const stock = parseStock(item.stock)
  const verdict = verdictClass[item.verdict]
  const publishedReturn = Number(item.published_return_pct)
  ensure(Number.isFinite(publishedReturn), `${stock.code} scoring-population 缺 published_return_pct`)
  const returnWord = publishedReturn >= 0
    ? `漲 ${fmtNumber(Math.abs(publishedReturn), 1)}%`
    : `跌 ${fmtNumber(Math.abs(publishedReturn), 1)}%`
  const excessWord = item.excess_pp >= 0
    ? `領先大盤 ${fmtNumber(Math.abs(item.excess_pp), 1)} 個百分點`
    : `落後大盤 ${fmtNumber(Math.abs(item.excess_pp), 1)} 個百分點`
  const isReturnBandRuling = item.effective_profile === prospectiveQ4ProfileId
  const exactAdjustedReturn = Number(item.metric_values?.individual_total_return_adjusted_pct)
  if (isReturnBandRuling) ensure(Number.isFinite(exactAdjustedReturn), `${stock.code} Q4 錄後新尺缺未四捨五入還原總報酬`)
  const decisiveMetricWord = isReturnBandRuling
    ? exactAdjustedReturn < q4Prospective.threshold.hit_lt
      ? '個股報酬尺｜錄後新尺：低於 5%，算中'
      : exactAdjustedReturn <= q4Prospective.threshold.tie_lte
        ? '個股報酬尺｜錄後新尺：5%–10%，算平手'
        : '個股報酬尺｜錄後新尺：超過 10%，算失準'
    : `對大盤尺｜${excessWord}`
  const rawReturn = Number(item.raw_return_pct)
  const adjusted = Math.abs(rawReturn - publishedReturn) > 0.05
  const rawReturnWord = rawReturn >= 0
    ? `漲 ${fmtNumber(Math.abs(rawReturn), 1)}%`
    : `跌 ${fmtNumber(Math.abs(rawReturn), 1)}%`
  const adjustmentNote = adjusted
    ? `<span class="mini adjustment">含除息還原（盤面原始${rawReturnWord}）</span>`
    : ''
  return `<tr data-call-count="1" data-verdict="${verdict.key}"><td>${escapeHtml(displayStockName(stock.name))} ${stock.code}<span class="mini">${escapeHtml(item.slot)}</span></td><td class="actual ${publishedReturn >= 0 ? 'up' : 'down'}">${returnWord}<span class="mini">${decisiveMetricWord}</span>${adjustmentNote}</td><td class="verdict"><span class="pill ${verdict.pill}">${item.verdict}</span></td></tr>`
}).join('\n')

const statusText = (stock) => escapeHtml(stock.status)
const circledQuadrant = ['①', '②', '③', '④']
const q1ShadowReview = (stock) => {
  if (!stock.isQ1Shadow) return null
  const daily = stock.sector_confirmation?.daily_accumulation
  const expectedDays = daily?.expected_trading_days ?? []
  const failingDays = daily?.failing_trading_days ?? []
  ensure(expectedDays.length > 0 && failingDays.length <= expectedDays.length, `${stock.stock_id} Q1 shadow 缺 daily accumulation receipt`)
  const failureReasons = stock.sector_confirmation?.failure_reasons ?? []
  const sectorFailureReasons = failureReasons.filter((reason) => !String(reason).startsWith('daily_accumulation_'))
  return {
    supportDays: expectedDays.length - failingDays.length,
    totalDays: expectedDays.length,
    sectorPass: sectorFailureReasons.length === 0,
    selected: q1RetrospectiveCodes.includes(stock.stock_id),
  }
}
const matrixStatusText = (stock) => {
  const review = q1ShadowReview(stock)
  if (!review) return statusText(stock)
  return `${review.supportDays}/${review.totalDays} 天 · 產業${review.sectorPass ? '過' : '未過'}`
}
const matrixQuadrantText = (stock) => ({
  1: '埋伏 · 籌碼有風險',
  2: '已發動',
  3: '雙賣風險',
  4: '法人分歧',
})[stock.quadrant]
const matrixRows = matrixSelected.map((stock) => `<tr data-stock-code="${stock.stock_id}" data-scored="false" data-q1-shadow="false"><td>${escapeHtml(displayStockName(stock.name))} ${stock.stock_id}<span class="sub">${escapeHtml(stock.industry)}・${escapeHtml(stock.market)}</span></td><td class="${stock.foreign_lots >= 0 ? 'up' : 'down'}">${fmtLots(stock.foreign_lots)}</td><td class="${stock.trust_lots >= 0 ? 'up' : 'down'}">${fmtLots(stock.trust_lots)}</td><td class="${stock.adjusted_return_pct >= 0 ? 'up' : 'down'}">${fmtSigned(stock.adjusted_return_pct, 1)}%</td><td class="nature">${escapeHtml(matrixQuadrantText(stock))}</td></tr>`).join('\n')

const stockSummary = (stock) => stock.quadrant === 1
  ? `<div class="q-stock" data-stock-code="${stock.stock_id}" data-source-status="${statusText(stock)}"><div class="q-head"><span><span class="q-name">${escapeHtml(displayStockName(stock.name))}</span> <span class="q-code">${stock.stock_id}</span><span class="q-tag">${statusText(stock)}</span></span><span class="q-price ${stock.adjusted_return_pct >= 0 ? 'up' : 'down'}">${fmtSigned(stock.adjusted_return_pct, 1)}%</span></div><div class="q-sig">半年營益年增約六成 · 9/1 公司窗口<br><b>風險：投信週賣 ${fmtInt(Math.abs(stock.trust_lots))} 張、近兩日賣 ${fmtInt(Math.abs(stock.evidence.metrics.recent2_trust_lots))} 張；外資近兩日買 ${fmtInt(stock.evidence.metrics.recent2_foreign_lots)} 張</b></div></div>`
  : `<div class="q-stock" data-stock-code="${stock.stock_id}" data-source-status="${statusText(stock)}"><div class="q-head"><span><span class="q-name">${escapeHtml(displayStockName(stock.name))}</span> <span class="q-code">${stock.stock_id}</span><span class="q-tag">${statusText(stock)}</span></span><span class="q-price ${stock.adjusted_return_pct >= 0 ? 'up' : 'down'}">${fmtSigned(stock.adjusted_return_pct, 1)}%</span></div><div class="q-sig">外資 <b>${fmtLots(stock.foreign_lots)} 張</b>、投信 <b>${fmtLots(stock.trust_lots)} 張</b></div></div>`
const q1Stocks = q1Selected.map(stockSummary).join('\n')
const q1Cash = hybridSelectionAuthority.q1.cash_slots > 0
  ? `<div class="q-cash">${hybridSelectionAuthority.q1.cash_slots === 1 ? '第二席留現金' : '本週兩席都留現金'}</div>`
  : ''
const q1RuleCopy = researchMainlineQ1RuleCopy()
const q1RuleHtml = `${escapeHtml(RESEARCH_MAINLINE_SELECTION_RULE_COPY)}<br>${escapeHtml(researchMainlineSettlementRuleCopy())}`
const q2Stocks = q2Selected.map(stockSummary).join('\n')
const q3Stocks = q3Selected.map(stockSummary).join('\n')
const q4Stocks = q4Selected.map(stockSummary).join('\n')
const effectiveQ4Disclosure = structuredClone(scan.q4_disclosure)
effectiveQ4Disclosure.record_source = {
  ...effectiveQ4Disclosure.record_source,
  as_of: dateOnly(scan.metadata.selection_week_end),
  before_episode: `EP${episode}`,
}
const currentQ4Verdicts = new Map((verdicts.results ?? [])
  .filter((result) => result.quadrant === 4)
  .map((result) => [result.call_id, result]))
for (const pair of effectiveQ4Disclosure?.opened_pairs ?? []) {
  for (const call of pair.calls ?? []) {
    const current = currentQ4Verdicts.get(call.call_id)
    if (!current) continue
    call.verdict = current.verdict
    call.excess_pp = current.excess_pp
  }
}
const openedQ4Calls = (effectiveQ4Disclosure?.opened_pairs ?? []).flatMap((pair) => pair.calls ?? [])
const q4HitCount = openedQ4Calls.filter((call) => call.verdict === '中' || call.verdict === '大中').length
const q4TieCount = openedQ4Calls.filter((call) => call.verdict === '平手').length
const q4MissCount = openedQ4Calls.filter((call) => call.verdict === '失準').length
ensure(q4HitCount + q4TieCount + q4MissCount === openedQ4Calls.length, 'Q4 歷史揭露含未知 verdict')
effectiveQ4Disclosure.historical_record = {
  ...effectiveQ4Disclosure.historical_record,
  opened_count: openedQ4Calls.length,
  pending_count: effectiveQ4Disclosure.historical_record.published_count - openedQ4Calls.length,
  tie_count: q4TieCount,
  effective_denominator: q4HitCount + q4MissCount,
  hit_count: q4HitCount,
  miss_count: q4MissCount,
}
effectiveQ4Disclosure.card_copy = `④ 歷史發布 ${effectiveQ4Disclosure.historical_record.published_count} 筆，其中 ${effectiveQ4Disclosure.historical_record.pending_count} 筆尚未開獎；已開獎 ${effectiveQ4Disclosure.historical_record.opened_count} 筆為 ${q4HitCount} 中、${q4TieCount} 平手、${q4MissCount} 失準。`
const q4DisclosureCopy = String(effectiveQ4Disclosure.card_copy ?? '')
const rulingChanges = openingItems.filter((item) => item.baseline_verdict !== item.verdict)
ensure(rulingChanges.length === 1, `卡②應有且只有 1 筆錄後改判，實際 ${rulingChanges.length}`)
const rulingChange = rulingChanges[0]
ensure(rulingChange.effect_on_host === 'favorable', `${rulingChange.stock} 錄後改判未標 favorable`)
const sourceQ4Profile = profileSourceContracts.profile_snapshots?.[rulingChange.contract_profile]
ensure(sourceQ4Profile?.direction === 'risk_reward_no_position', `${rulingChange.stock} 原尺不是 Q4 risk_reward_no_position`)
const sourceMissMatch = String(sourceQ4Profile.threshold?.miss ?? '').match(/^excess > \+?(\d+(?:\.\d+)?)$/)
ensure(sourceMissMatch, `${rulingChange.stock} 原尺 miss threshold 無法公開轉譯`)
const sourceMissPp = Number(sourceMissMatch[1])
const rulingStock = parseStock(rulingChange.stock)
const rulingDisclosureClaims = [
  '對主持人有利',
  `原尺：贏大盤逾 ${fmtNumber(sourceMissPp, 0)} 個百分點＝失準`,
  `新尺：個股總報酬 ${fmtNumber(q4Prospective.threshold.tie_gte, 0)}%–${fmtNumber(q4Prospective.threshold.tie_lte, 0)}%＝平手`,
  `${rulingStock.name}${rulingChange.baseline_verdict}→${rulingChange.verdict}`,
  `命中率 ${fmtNumber(verdicts.baseline_hit_rate_pct, 1)}%→${fmtNumber(verdicts.hit_rate_pct, 1)}%`,
]
const rulingDisclosureLead = `錄後改尺（${rulingDisclosureClaims[0]}）｜${rulingDisclosureClaims[1]}；${rulingDisclosureClaims[2]}。${rulingDisclosureClaims[3]}，`
const rulingDisclosureRate = `${rulingDisclosureClaims[4]}。`
const postResultRulingDisclosureCopy = `${rulingDisclosureLead}${rulingDisclosureRate}`
const postResultRulingDisclosureHtml = `${escapeHtml(rulingDisclosureLead)}<span class="nowrap">${escapeHtml(rulingDisclosureRate)}</span>`
if (q4Selected.length > 0) ensure(q4DisclosureCopy.length > 0, 'Q4 有公開席次但 scan.q4_disclosure.card_copy 缺失')
const q4Disclosure = q4Selected.length > 0
  ? `<div class="q-disclosure">${escapeHtml(q4DisclosureCopy)} <b>含本集錄後改尺。</b></div>`
  : ''

const cardData = {
  schema_version: 1,
  episode: `EP${episode}`,
  friday_carousel_variant: 'core4',
  generated_from: {
    'verdicts.computed.json': sha256(VERDICTS_PATH),
    'scoring-population.json': sha256(SCORING_PATH),
    'biaotai-scan.json': sha256(SCAN_PATH),
    'selection-first-pass.json': sha256(SELECTION_FIRST_PASS_PATH),
    'selection-preflight.json': sha256(SELECTION_PREFLIGHT_PATH),
    'selection-finalization.json': sha256(SELECTION_FINALIZATION_PATH),
    'research-mainline-shadow-issuance.json': sha256(RESEARCH_MAINLINE_ISSUANCE_PATH),
    'research-mainline-shadow-policy-v1.json': sha256(RESEARCH_MAINLINE_POLICY_PATH),
    'frozen-calls.json': sha256(stagedFrozenPath),
    'forecast-contracts.json': sha256(stagedContractsPath),
  },
  hybrid_selection_authority: hybridSelectionAuthority,
  dates: {
    issued_at: issuedAt,
    price_start: priceStart,
    actual_start: actualStart,
    as_of: asOf,
    prediction_start: predictionStart,
    prediction_end: predictionEnd,
  },
  score: {
    counts: scoreCounts,
    baseline_counts: baselineScoreCounts,
    population_count: openingItems.length,
    hit_count: hitCount,
    tie_count: scoreCounts.平手,
    scored_denominator: denominator,
    hit_rate_pct: verdicts.hit_rate_pct,
    baseline_hit_rate_pct: verdicts.baseline_hit_rate_pct,
    items: openingItems,
  },
  exit_population: {
    label: '上週雙買訊號池',
    source: 'biaotai-scan.json.exits',
    count: exits.length,
    may_overlap_opening_population: true,
  },
  market: {
    listed_count: marketTwse.evidence_count,
    otc_count: marketTpex.evidence_count,
    exits_count: exits.length,
  },
  ranking: selected.map((stock) => ({
    code: stock.stock_id,
    name: stock.name,
    quadrant: stock.quadrant,
    source_array: stock.sourceArray,
    status: stock.status,
    market: stock.market,
    industry: stock.industry,
    foreign_lots: stock.foreign_lots,
    trust_lots: stock.trust_lots,
    adjusted_return_pct: stock.adjusted_return_pct,
    q2_entry_class: stock.quadrant === 2 ? stock.q2Gate.entry_class : null,
    q2_entry_rule_id: stock.quadrant === 2 ? stock.q2Gate.q2_entry_gate.rule_id : null,
    q2_entry_gate_pass: stock.quadrant === 2 ? stock.q2Gate.q2_entry_gate_pass : null,
  })),
  matrix: matrixSelected.map((stock) => {
    return {
      code: stock.stock_id,
      name: stock.name,
      source_array: stock.sourceArray,
      status: matrixQuadrantText(stock),
      source_status: stock.status,
      quadrant: stock.quadrant,
      q1_shadow: false,
      q1_shadow_review: null,
      // Card③ 與 Card④ 是同一批正式名單；③只攤證據，仍不重複計分。
      scored: false,
      included_in_card4_ranking: true,
      q2_entry_class: stock.quadrant === 2 ? stock.q2Gate.entry_class : null,
    }
  }),
  exits: exits.map((stock) => ({
    code: stock.stock_id,
    name: stock.name,
    reasons: stock.exit_reasons.map((reason) => reason.label),
  })),
  retrospective_source_prefix: {
    source: 'selection-preflight.json finalized Q1 + Q2',
    q1: q1RetrospectiveCodes,
    q1_shadow: [],
    q2: q2RetrospectiveCodes,
    display_order: retrospectiveMatrixDisplayCodes,
    scored: false,
  },
  excluded_by_preflight: frozenCalls.excluded_by_preflight,
  q4_disclosure: effectiveQ4Disclosure,
  post_result_ruling_disclosure: postResultRulingDisclosureCopy,
  empty_quadrants: emptyQuadrants,
}
const stagedCardDataPath = stagedPath(CARD_DATA)
writeJson(stagedCardDataPath, cardData)
validateHybridQuadrantSelection({
  podcastDir: PODCAST_DIR,
  episodeDir: EP_DIR,
  cardData,
  scan,
  finalization: selectionFinalization,
})

const marketEvidenceCount = marketTwse.evidence_count + marketTpex.evidence_count
const quadrantTakeCopy = '旺矽只發一席：獲利轉強、股價先跌、下週有公司窗口；但估值高、投信持續賣，第二席留現金。'
const nonQ1Count = hybridSelectionAuthority.copy_bindings.cover_non_q1_count.value
const q1CoverCount = hybridSelectionAuthority.copy_bindings.cover_q1_count.value
const coverKickerCopy = `深挖 ${researchMainlineUniverse.deep_dive_count} 檔之後`
const coverSubCopy = `下週 ${selected.length} 檔，埋伏 ${q1CoverCount} 檔。旺矽只留一席；其餘 ${nonQ1Count} 檔看發動與風險。`

const html = `<!doctype html>
<html lang="zh-Hant" data-carousel-variant="core4" data-issued-at="${issuedAt}" data-expected-hit-rate="${fmtNumber(verdicts.hit_rate_pct, 1)}%" data-source-verdicts="${cardData.generated_from['verdicts.computed.json']}" data-source-scoring="${cardData.generated_from['scoring-population.json']}" data-source-scan="${cardData.generated_from['biaotai-scan.json']}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>韭菜之聲 EP.${episode} · ${PUBLIC_SERIES_LABEL}</title>
  <style>
@import url('https://fonts.googleapis.com/css2?family=Noto+Serif+TC:wght@700;900&family=Noto+Sans+TC:wght@500;700;900&display=swap');
@font-face{font-family:'Gloock';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/Gloock-Regular.ttf');}
@font-face{font-family:'PlexMono';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/IBMPlexMono-Regular.ttf');}
@font-face{font-family:'PlexMonoB';src:url('file:///Users/chenkuichen/.claude/skills/canvas-design/canvas-fonts/IBMPlexMono-Bold.ttf');}
:root{--cream:#F4EEE1;--ink:#23201B;--orange:#F0501C;--micro:#A99A86;--gloss:#6F665B;--line:#D8CDBA;--gold:#C9A24B;--grey:#8C8478;--brown:#8C4A3B;}
*{margin:0;padding:0;box-sizing:border-box}
html,body{min-width:1080px;background:var(--line)}
body{font-family:"Noto Sans TC",sans-serif;padding:40px;display:flex;flex-wrap:wrap;gap:40px}
.card{width:1080px;height:1080px;overflow:hidden;position:relative}.cream{background:var(--cream);color:var(--ink)}.dark{background:var(--ink);color:var(--cream)}
.layer{height:100%;padding:64px 76px;position:relative;display:flex;flex-direction:column}
.top{height:30px;flex:none;display:flex;justify-content:space-between;align-items:baseline;gap:18px;position:relative;z-index:4;font-size:20px;font-weight:700;color:var(--gloss);letter-spacing:1.5px;white-space:nowrap}.top .brand{font-weight:900;color:var(--ink)}.top .pg{font-family:'PlexMonoB',monospace;font-size:20px;color:var(--orange);letter-spacing:.5px}.dark .top{color:#B9AE9C}.dark .top .brand{color:var(--cream)}
.wm{position:absolute;z-index:0;right:-4px;bottom:36px;font-family:"Noto Serif TC","Songti TC",serif;font-size:205px;font-weight:900;letter-spacing:16px;color:rgba(35,32,27,.045);pointer-events:none;white-space:nowrap}.dark .wm{color:rgba(244,238,225,.05)}
.foot{height:50px;flex:none;margin-top:auto;padding-top:15px;border-top:1px solid rgba(169,154,134,.55);display:flex;justify-content:space-between;align-items:flex-start;gap:14px;position:relative;z-index:4;font-family:'PlexMono',monospace;font-size:18px;color:var(--micro);letter-spacing:.3px;white-space:nowrap}.dark .foot{border-top-color:rgba(216,205,186,.25);color:#8C8273}.up{color:var(--orange)}.down{color:var(--grey)}
.cover-body{position:relative;z-index:2;flex:1}.cover-kicker{margin-top:108px;font-size:34px;font-weight:900;letter-spacing:5px;color:var(--orange)}.cover-title{margin-top:22px;font-family:"Noto Serif TC","Songti TC",serif;font-size:140px;font-weight:900;line-height:1.1;letter-spacing:4px;color:var(--ink)}.cover-week{margin-top:27px;font-size:31px;font-weight:900;letter-spacing:2px;color:var(--gloss)}.cover-week .range{color:var(--orange)}.cover-sub{margin-top:37px;font-family:"Noto Serif TC","Songti TC",serif;font-size:43px;font-weight:700;line-height:1.52;letter-spacing:3px;color:#3A352D}.cover-sub .o{color:var(--orange)}
.inner-title{position:relative;z-index:2;margin-top:18px;font-family:"Noto Serif TC","Songti TC",serif;font-size:48px;font-weight:900;line-height:1.22;letter-spacing:8px;color:var(--ink)}.inner-title .o{color:var(--orange)}.inner-note{position:relative;z-index:2;margin-top:10px;font-size:20px;font-weight:500;line-height:1.45;color:var(--gloss)}.inner-note b{font-weight:900;color:var(--ink)}
.score{position:relative;z-index:2;display:flex;gap:24px;align-items:baseline;margin-top:12px}.score-item{display:flex;gap:7px;align-items:baseline;white-space:nowrap;flex:none}.score-item .n{font-family:'Gloock',serif;font-size:48px;line-height:1;color:var(--ink)}.score-item .n.big{color:var(--orange)}.score-item .n.miss{color:var(--grey)}.score-item .t{font-size:20px;font-weight:900;color:var(--gloss)}.score .strip-note{font-size:20px;font-weight:700;line-height:1.4;color:var(--gloss);margin-left:2px;max-width:270px}.score .strip-note b{font-family:'Gloock',serif;font-size:27px;color:var(--orange);font-weight:400}
.open-table{position:relative;z-index:2;width:100%;border-collapse:collapse;margin-top:9px;table-layout:fixed}.open-table col:nth-child(1){width:38%}.open-table col:nth-child(2){width:48%}.open-table col:nth-child(3){width:14%}.open-table th{padding:0 5px 9px;border-bottom:2px solid var(--line);font-size:20px;font-weight:700;color:var(--gloss);text-align:left}.open-table th:last-child{text-align:right}.open-table td{padding:5px;border-bottom:1px solid var(--line);vertical-align:middle;font-size:23px;font-weight:700;line-height:1.2;color:var(--ink)}.open-table td.actual{font-weight:900}.open-table td.verdict{text-align:right}.mini{display:block;margin-top:1px;font-size:20px;font-weight:500;color:var(--gloss)}.mini.adjustment{font-size:15px;font-weight:700;color:var(--orange)}.pill{display:inline-block;min-width:76px;padding:5px 10px;border-radius:18px;text-align:center;font-size:22px;font-weight:900;letter-spacing:.5px}.p-big{background:var(--orange);color:var(--cream)}.p-hit{border:2px solid var(--orange);color:var(--orange)}.p-miss{background:var(--grey);color:var(--cream)}.p-keep{border:2px solid var(--line);color:var(--gloss)}
.ruling-disclosure{position:relative;z-index:2;margin-top:13px;padding:8px 13px;border-left:4px solid var(--orange);font-size:16px;font-weight:700;line-height:1.42;color:var(--gloss)}.ruling-disclosure b{color:var(--orange);font-weight:900}.ruling-disclosure .nowrap{white-space:nowrap}
.market-score{position:relative;z-index:2;display:grid;grid-template-columns:1fr 1fr 1fr;gap:14px;margin-top:17px}.market-stat{padding:14px 16px;border-top:3px solid var(--orange);background:rgba(216,205,186,.23)}.market-stat .k{font-family:'PlexMonoB',monospace;font-size:18px;color:var(--gloss);letter-spacing:.7px}.market-stat .v{margin-top:4px;font-family:'Gloock',serif;font-size:31px;color:var(--ink);line-height:1}.market-stat .s{margin-top:4px;font-size:19px;font-weight:700;color:var(--gloss)}
.matrix{position:relative;z-index:2;width:100%;border-collapse:collapse;margin-top:16px;table-layout:fixed}.matrix col:nth-child(1){width:28%}.matrix col:nth-child(2){width:17%}.matrix col:nth-child(3){width:17%}.matrix col:nth-child(4){width:16%}.matrix col:nth-child(5){width:22%}.matrix th{padding:0 4px 10px;border-bottom:2px solid var(--line);font-size:20px;font-weight:700;color:var(--gloss);text-align:right}.matrix th:first-child{text-align:left}.matrix td{padding:10px 4px;border-bottom:1px solid var(--line);font-size:23px;font-weight:900;text-align:right;vertical-align:middle;color:var(--ink)}.matrix td:first-child{text-align:left}.matrix .sub{display:block;margin-top:2px;font-size:18px;font-weight:500;color:var(--gloss)}.matrix .nature{font-size:18px;line-height:1.28}
.exit-list{position:relative;z-index:2;margin-top:17px;padding:13px 17px;border-left:4px solid var(--orange);font-size:20px;font-weight:700;line-height:1.42;color:var(--gloss)}.exit-list b{font-weight:900;color:var(--ink)}
.dark .inner-title{color:var(--cream);font-size:46px;letter-spacing:7px}.dark .inner-note{color:#B0A794}.register-note{position:relative;z-index:2;margin-top:7px;font-family:'PlexMono',monospace;font-size:20px;line-height:1.35;color:#8C8273}
.quad-list{position:relative;z-index:2;margin-top:13px;display:grid;grid-template-columns:1fr 1fr;grid-template-rows:300px 300px;gap:16px 28px}.quad{height:300px;padding-left:18px;border-left:4px solid var(--orange)}.quad.gold{border-left-color:var(--gold)}.quad.grey{border-left-color:#B7AE9F}.quad.brown{border-left-color:var(--brown)}.quad-label{display:flex;align-items:center;gap:9px;font-family:'PlexMonoB',monospace;font-size:15px;color:#B9AE9C;letter-spacing:.55px}.dot{width:13px;height:13px;border-radius:3px;background:var(--orange)}.gold .dot{background:var(--gold)}.grey .dot{background:#B7AE9F}.brown .dot{background:var(--brown)}.quad h3{margin-top:8px;font-family:"Noto Serif TC","Songti TC",serif;font-size:27px;font-weight:900;line-height:1.25;letter-spacing:3px;color:var(--cream)}.quad .rule{margin-top:5px;font-family:'PlexMono',monospace;font-size:13px;color:#8C8273;letter-spacing:.3px}
	.q-stock{padding:7px 0 6px;border-bottom:1px solid rgba(216,205,186,.2)}.q-stock:last-of-type{border-bottom:0}.q-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px}.q-name{font-family:"Noto Serif TC","Songti TC",serif;font-size:21px;font-weight:900;letter-spacing:1.2px;color:var(--cream);white-space:nowrap}.q-code{font-family:'PlexMono',monospace;font-size:13px;color:#8C8273}.q-price{font-family:'Gloock',serif;font-size:27px;white-space:nowrap}.q-sig{margin-top:3px;font-size:16px;font-weight:500;line-height:1.28;color:#CDC4B2}.q-sig b{font-weight:900;color:var(--cream)}.q-tag{display:inline-block;margin-left:6px;padding:2px 7px;border:1.5px solid var(--gold);border-radius:12px;font-size:12px;font-weight:900;color:var(--gold);vertical-align:2px;white-space:nowrap}.q-disclosure{margin-top:6px;font-size:15px;font-weight:700;line-height:1.32;color:#B9AE9C}.q-cash{margin-top:7px;padding-top:7px;border-top:1px solid rgba(216,205,186,.2);font-size:15px;font-weight:900;color:#B9AE9C;letter-spacing:1px}
.quad-take{position:relative;z-index:2;margin-top:10px;padding:8px 17px;border-left:4px solid var(--orange);font-family:"Noto Serif TC","Songti TC",serif;font-size:24px;font-weight:700;line-height:1.38;letter-spacing:1.7px;color:#CDC4B2}.quad-take strong{font-weight:900;color:var(--cream)}.quad-take .o{color:var(--orange)}
  </style>
</head>
<body data-subject="macro">
  <section class="card cream" data-role="cover" aria-label="${PUBLIC_SERIES_LABEL}封面">
    <div class="layer">
      <div class="top"><span class="brand">韭菜之聲 EP.${episode} · ${PUBLIC_SERIES_LABEL}</span><span class="pg">截至 <span data-date="${asOf}"></span> · 1/4</span></div>
      <div class="cover-body">
        <div class="cover-kicker">${coverKickerCopy}</div>
        <h1 class="cover-title">下週<br>誰先表態？</h1>
        <div class="cover-week">下週＝<span class="range" data-period-start="${predictionStart}" data-period-end="${predictionEnd}"></span></div>
        <p class="cover-sub">下週 ${selected.length} 檔，埋伏 ${q1CoverCount} 檔。<br><span class="o">旺矽只留一席</span>；其餘 ${nonQ1Count} 檔看發動與風險。</p>
      </div>
      <div class="wm">表態</div>
      <div class="foot"><span>觀念分享 · 非投資建議</span><span>看籌碼方向，不是買進排序</span></div>
    </div>
  </section>

  <section class="card cream" data-role="opening" aria-label="上週開獎">
    <div class="layer">
      <div class="top"><span class="brand">韭菜之聲 EP.${episode} · ${PUBLIC_SERIES_LABEL}</span><span class="pg">截至 <span data-date="${asOf}"></span> · 2/4</span></div>
      <h2 class="inner-title">${escapeHtml(scoring.call_episode)} 四象限卡 · ${openingItems.length}檔<span class="o">開獎</span></h2>
      <div class="score" aria-label="開獎計分">
        <div class="score-item"><span class="n big" data-score="big">${scoreCounts.大中}</span><span class="t">大中</span></div>
        <div class="score-item"><span class="n" data-score="hit">${scoreCounts.中}</span><span class="t">中</span></div>
        <div class="score-item"><span class="n miss" data-score="miss">${scoreCounts.失準}</span><span class="t">失準</span></div>
        <div class="score-item"><span class="n" data-score="tbd">${scoreCounts.平手}</span><span class="t">平手</span></div>
        <div class="strip-note"><b>${hitCount} 中／${openingItems.length} 檔</b><br>扣 ${scoreCounts.平手} 平手後 ${hitCount}／${denominator}</div>
      </div>
      <table class="open-table" aria-label="${escapeHtml(scoring.call_episode)} 卡④點名 ${openingItems.length} 檔逐檔驗證">
        <colgroup><col><col><col></colgroup>
        <thead><tr><th>上週 call</th><th>本週實際</th><th>判定</th></tr></thead>
        <tbody>${openingRows}</tbody>
      </table>
      <div class="ruling-disclosure">${postResultRulingDisclosureHtml}</div>
      <div class="wm">開獎</div>
      <div class="foot"><span>本週實際窗 <span data-date="${actualStart}"></span>→<span data-date="${asOf}"></span></span><span>公司行動採還原總報酬</span></div>
    </div>
  </section>

  <section class="card cream" data-role="matrix" aria-label="籌碼矩陣" data-retrospective="true">
    <div class="layer">
      <div class="top"><span class="brand">韭菜之聲 EP.${episode} · ${PUBLIC_SERIES_LABEL}</span><span class="pg">截至 <span data-date="${asOf}"></span> · 3/4</span></div>
      <h2 class="inner-title">下週 <span class="o">${selected.length} 檔</span>籌碼</h2>
      <p class="inner-note">①新埋伏策略 ${q1CoverCount} 檔・② ${q2Selected.length} 檔・③ ${q3Selected.length} 檔・④ ${q4Selected.length} 檔｜觀察週 <span data-period-start="${predictionStart}" data-period-end="${predictionEnd}"></span></p>
      <table class="matrix" aria-label="下週 ${selected.length} 檔四象限籌碼總覽">
        <colgroup><col><col><col><col><col></colgroup>
        <thead><tr><th>代表股</th><th>外資</th><th>投信</th><th>週報酬</th><th>四象限</th></tr></thead>
        <tbody>${matrixRows}</tbody>
      </table>
      <div class="wm">籌碼</div>
      <div class="foot"><span>①以研究選股，籌碼只揭露風險 · ②③④實掃 ${fmtInt(marketEvidenceCount)} 檔</span><span>① ${q1CoverCount} · ② ${q2Selected.length} · ③ ${q3Selected.length} · ④ ${q4Selected.length}</span></div>
    </div>
  </section>

  <section class="card dark" data-role="quadrants" aria-label="下週機會與風險四象限">
    <div class="layer">
      <div class="top"><span class="brand">韭菜之聲 EP.${episode} · ${PUBLIC_SERIES_LABEL}</span><span class="pg">截至 <span data-date="${asOf}"></span> · 4/4</span></div>
      <h2 class="inner-title">埋伏格 <span class="o">${q1CoverCount} 檔</span></h2>
      <p class="inner-note">①先找預期差與下週催化；籌碼只能扣分或否決，不能提名。</p>
      <p class="register-note">觀察週 <span data-date="${predictionStart}"></span>–<span data-date="${predictionEnd}"></span>｜EP${nextRevealEpisode} 逐檔開獎。</p>
      <div class="quad-list" id="quadrant-ranking">
        <article class="quad" data-quadrant="1">
          <div class="quad-label"><span class="dot"></span>① 下週有催化＋股價未反映</div><h3>值得埋伏 · 最多兩檔</h3><div class="rule">${q1RuleHtml}</div>
${q1Stocks}
${q1Cash}
        </article>
        <article class="quad gold" data-quadrant="2">
          <div class="quad-label"><span class="dot"></span>② 法人買＋價已噴</div><h3>已發動 · 追高別上</h3><div class="rule">新進要週漲逾 20% · 續留要外資投信各買超 500 張</div>
${q2Stocks}
        </article>
        <article class="quad grey" data-quadrant="3">
          <div class="quad-label"><span class="dot"></span>${escapeHtml(Q3_PUBLIC_CARD_LABEL)}</div><h3>雙賣，流出要避</h3><div class="rule">相對所屬市場指數差在 ±5 個百分點內</div>
${q3Stocks}
        </article>
        <article class="quad brown" data-quadrant="4">
          <div class="quad-label"><span class="dot"></span>④ 外資投信對做／背離</div><h3>看戲別當佈局</h3><div class="rule">總報酬低於 5%＝中 · 5%–10%＝平手 · 超過 10%＝失準</div>
${q4Stocks}
${q4Disclosure}
        </article>
      </div>
      <div class="quad-take"><strong>${quadrantTakeCopy}</strong></div>
      <div class="wm">表態</div>
      <div class="foot"><span>①新埋伏策略 · ②③④籌碼分類 · 四格呈現</span><span>觀念分享 · 非投資建議</span></div>
    </div>
  </section>

  <script>
    const weekday = (dateStr) => new Date(dateStr + 'T00:00:00Z').toLocaleDateString('en', { weekday: 'short', timeZone: 'UTC' })
    const stamp = (dateStr) => dateStr + '(' + weekday(dateStr) + ')'
    document.querySelectorAll('[data-date]').forEach((node) => { node.textContent = stamp(node.dataset.date) })
    document.querySelectorAll('[data-period-start][data-period-end]').forEach((node) => { node.textContent = stamp(node.dataset.periodStart) + '–' + stamp(node.dataset.periodEnd) })
  </script>
</body>
</html>
`
const stagedHtmlPath = stagedPath(HTML)
fs.writeFileSync(stagedHtmlPath, html)

const launchBrowser = async () => {
  const attempts = [{}, { channel: 'chromium' }, { channel: 'chrome' }]
  const errors = []
  for (const options of attempts) {
    try { return await chromium.launch(options) } catch (error) { errors.push(String(error.message).split('\n')[0]) }
  }
  throw new Error(`找不到可用的 Chromium：${errors.join(' | ')}`)
}

let browser
try {
browser = await launchBrowser()
const page = await browser.newPage({ viewport: { width: 1200, height: 1200 }, deviceScaleFactor: 2 })
await page.goto(`file://${stagedHtmlPath}`, { waitUntil: 'networkidle' })
await page.evaluate(async () => {
  await Promise.all([
    document.fonts.load('900 140px "Noto Serif TC"'),
    document.fonts.load('900 48px "Noto Serif TC"'),
    document.fonts.load('700 43px "Noto Serif TC"'),
    document.fonts.load('900 34px "Noto Sans TC"'),
    document.fonts.load('500 23px "Noto Sans TC"'),
    document.fonts.load('48px "Gloock"'),
    document.fonts.load('700 20px "PlexMonoB"'),
    document.fonts.load('18px "PlexMono"'),
  ])
  await document.fonts.ready
})
await page.waitForTimeout(500)

const genericQa = await page.evaluate(GENERIC_QA_FN)
const genericErrors = evaluateGeneric(genericQa, { expectSize: 1080, checkBalance: false })
const customQa = await page.evaluate(() => {
  const cards = [...document.querySelectorAll('.card')]
  const openingRows = [...document.querySelectorAll('[data-role="opening"] [data-call-count]')]
  const openingCounts = openingRows.reduce((out, row) => {
    const count = Number(row.dataset.callCount)
    out.total += count
    out[row.dataset.verdict] = (out[row.dataset.verdict] ?? 0) + count
    return out
  }, { total: 0, big: 0, hit: 0, miss: 0, tbd: 0 })
  const bodyText = document.body.innerText
  const openingText = document.querySelector('[data-role="opening"]')?.innerText ?? ''
  const matrix = document.querySelector('[data-role="matrix"]')
  const quadrants = document.querySelector('[data-role="quadrants"]')
  const matrixCodes = [...matrix.querySelectorAll('[data-stock-code]')].map((node) => node.dataset.stockCode)
  const matrixScored = [...matrix.querySelectorAll('[data-stock-code]')].map((node) => node.dataset.scored)
  const rankingCodes = [...quadrants.querySelectorAll('.q-stock[data-stock-code]')].map((node) => node.dataset.stockCode)
  const statuses = [...quadrants.querySelectorAll('.q-stock[data-stock-code]')].map((node) => ({ code: node.dataset.stockCode, source: node.dataset.sourceStatus, visible: node.querySelector('.q-tag')?.innerText }))
  const quadCounts = Object.fromEntries([...quadrants.querySelectorAll('[data-quadrant]')].map((quad) => [quad.dataset.quadrant, quad.querySelectorAll('.q-stock').length]))
  const quadrantTextById = Object.fromEntries([...quadrants.querySelectorAll('[data-quadrant]')].map((quad) => [quad.dataset.quadrant, quad.innerText]))
  const matrixText = matrix.innerText
  const processLeakPatterns = [/候選池/, /shadow/i, /不記分/, /不是預測題/, /來源名單不同/, /退場/]
  return {
    roles: cards.map((card) => card.dataset.role),
    backgrounds: cards.map((card) => getComputedStyle(card).backgroundColor),
    pageNumbers: cards.map((card) => card.querySelector('.pg')?.innerText.match(/(\d+\/\d+)$/)?.[1] ?? ''),
    openingCounts,
    renderedScores: Object.fromEntries([...document.querySelectorAll('[data-score]')].map((node) => [node.dataset.score, Number(node.textContent)])),
    groupedRows: openingRows.filter((row) => row.dataset.callCount !== '1').length,
    matrixCodes,
    matrixScored,
    rankingCodes,
    statuses,
    quadCounts,
    quadrantTextById,
    emptySignals: [...quadrants.querySelectorAll('.q-empty')].length + (quadrants.innerText.match(/NO SIGNAL/g) ?? []).length,
    matrixProcessLeaks: processLeakPatterns.filter((pattern) => pattern.test(matrixText)).map((pattern) => pattern.source),
    forbiddenMetaphor: (bodyText.match(/(?<!平)手/g) ?? []).length,
    lowercasePp: (document.documentElement.outerHTML.match(/pp/g) ?? []).length,
    coverTitle: document.querySelector('.cover-title')?.innerText.replace(/\s+/g, ''),
    kicker: document.querySelector('.cover-kicker')?.innerText.trim(),
    coverSub: document.querySelector('.cover-sub')?.innerText.replace(/\s+/g, ''),
    openingText,
    matrixText,
    quadrantsText: quadrants.innerText,
    footerOpening: document.querySelector('[data-role="opening"] .foot')?.innerText ?? '',
    rulingDisclosure: document.querySelector('[data-role="opening"] .ruling-disclosure')?.innerText ?? '',
    q3Label: quadrants.querySelector('[data-quadrant="3"] .quad-label')?.innerText.trim() ?? '',
    q1Rule: quadrants.querySelector('[data-quadrant="1"] .rule')?.innerText.trim() ?? '',
    legacyQ3: bodyText.includes('法人賣＋價跌'),
    forbiddenQ1Claims: ['資金偏多', '小買'].filter((phrase) => bodyText.includes(phrase)),
  }
})

const customErrors = []
const expectedOpeningCounts = { total: openingItems.length, big: scoreCounts.大中, hit: scoreCounts.中, miss: scoreCounts.失準, tbd: scoreCounts.平手 }
const expectedScores = { big: scoreCounts.大中, hit: scoreCounts.中, miss: scoreCounts.失準, tbd: scoreCounts.平手 }
const expectedMatrixCodes = matrixSelected.map((stock) => stock.stock_id)
const expectedCodes = selected.map((stock) => stock.stock_id)
const expectedStatuses = selected.map((stock) => ({ code: stock.stock_id, source: stock.status, visible: stock.status }))
const expectedQuadrantCounts = Object.fromEntries(quadrantCounts.map((count, index) => [index + 1, count]))
if (JSON.stringify(customQa.roles) !== JSON.stringify(['cover', 'opening', 'matrix', 'quadrants'])) customErrors.push(`roles=${customQa.roles.join('>')}`)
if (JSON.stringify(customQa.pageNumbers) !== JSON.stringify(['1/4', '2/4', '3/4', '4/4'])) customErrors.push(`pages=${customQa.pageNumbers.join('>')}`)
if (customQa.backgrounds.slice(0, 3).some((color) => color !== 'rgb(244, 238, 225)') || customQa.backgrounds[3] !== 'rgb(35, 32, 27)') customErrors.push(`color rhythm=${customQa.backgrounds.join('>')}`)
if (JSON.stringify(customQa.openingCounts) !== JSON.stringify(expectedOpeningCounts)) customErrors.push(`opening=${JSON.stringify(customQa.openingCounts)}`)
if (JSON.stringify(customQa.renderedScores) !== JSON.stringify(expectedScores)) customErrors.push(`strip=${JSON.stringify(customQa.renderedScores)}`)
if (customQa.groupedRows) customErrors.push(`卡②合併列 ${customQa.groupedRows}`)
if (JSON.stringify(customQa.matrixCodes) !== JSON.stringify(expectedMatrixCodes)) customErrors.push(`matrix codes=${customQa.matrixCodes.join(',')}`)
if (!customQa.matrixScored.every((value) => value === 'false')) customErrors.push(`matrix scored=${customQa.matrixScored.join(',')}`)
if (JSON.stringify(customQa.rankingCodes) !== JSON.stringify(expectedCodes)) customErrors.push(`ranking codes=${customQa.rankingCodes.join(',')}`)
if (JSON.stringify(customQa.statuses) !== JSON.stringify(expectedStatuses)) customErrors.push(`status pill 非 scanner 原文=${JSON.stringify(customQa.statuses)}`)
if (JSON.stringify(customQa.quadCounts) !== JSON.stringify(expectedQuadrantCounts)) customErrors.push(`quadrants=${JSON.stringify(customQa.quadCounts)}`)
if (customQa.emptySignals) customErrors.push(`四格仍有 ${customQa.emptySignals} 個空訊號／NO SIGNAL 元素`)
for (const quadrant of emptyQuadrants) {
  if (/(?:NO SIGNAL|空榜|暫無|無訊號|0\s*檔)/.test(customQa.quadrantTextById[String(quadrant)] ?? '')) customErrors.push(`Q${quadrant} 空格 quadrant 內出現 placeholder`)
}
if (customQa.matrixProcessLeaks.length) customErrors.push(`卡③出現內部過程語 ${customQa.matrixProcessLeaks.join('、')}`)
if (customQa.forbiddenMetaphor) customErrors.push(`卡面出現 ${customQa.forbiddenMetaphor} 個非「平手」的手字`)
if (customQa.lowercasePp) customErrors.push(`HTML 出現 ${customQa.lowercasePp} 個 pp`)
if (customQa.coverTitle !== '下週誰先表態？') customErrors.push(`cover title=${customQa.coverTitle}`)
if (customQa.kicker !== coverKickerCopy) customErrors.push(`kicker=${customQa.kicker}`)
if (customQa.coverSub !== coverSubCopy.replace(/\s+/g, '')) customErrors.push(`cover sub=${customQa.coverSub}`)
if (customQa.q3Label !== Q3_PUBLIC_CARD_LABEL) customErrors.push(`Q3 label=${customQa.q3Label}`)
if (customQa.q1Rule.replace(/\s+/gu, ' ') !== q1RuleCopy) customErrors.push(`Q1 rule=${customQa.q1Rule}`)
if (customQa.forbiddenQ1Claims.length) customErrors.push(`Q1 出現未定義文案：${customQa.forbiddenQ1Claims.join('、')}`)
if (customQa.legacyQ3) customErrors.push('卡面仍有舊 Q3「法人賣＋價跌」')
for (const phrase of [
  `EP48 四象限卡 · ${openingItems.length}檔開獎`,
  `${hitCount} 中／${openingItems.length} 檔`,
  `扣 ${scoreCounts.平手} 平手後 ${hitCount}／${denominator}`,
]) if (!customQa.openingText.includes(phrase)) customErrors.push(`卡②缺 ${phrase}`)
for (const phrase of ['發的表', '母體＝', '計算期間', '兩格找機會', '兩格擋風險', '其餘照各格']) {
  if (customQa.openingText.includes(phrase)) customErrors.push(`卡②禁用 ${phrase}`)
}
for (const phrase of ['本週實際窗', '公司行動採還原總報酬']) if (!customQa.footerOpening.includes(phrase)) customErrors.push(`開獎 footer 缺 ${phrase}`)
for (const phrase of rulingDisclosureClaims) if (!customQa.rulingDisclosure.includes(phrase)) customErrors.push(`卡②事後改尺揭露缺 ${phrase}`)
if (customQa.footerOpening.includes('平手不進分母')) customErrors.push('開獎 footer 重複分母規則')
if (customQa.footerOpening.includes('baseline 留痕')) customErrors.push('開獎 footer 仍有 baseline 留痕')
for (const phrase of [
  `下週 ${selected.length} 檔籌碼`,
  `①新埋伏策略 ${q1CoverCount} 檔・② ${q2Selected.length} 檔・③ ${q3Selected.length} 檔・④ ${q4Selected.length} 檔`,
  `① ${q1CoverCount} · ② ${q2Selected.length} · ③ ${q3Selected.length} · ④ ${q4Selected.length}`,
]) if (!customQa.matrixText.includes(phrase)) customErrors.push(`卡③缺 ${phrase}`)
for (const phrase of ['本週法人雙買', '上週雙買訊號池', '來源名單不同', '退場']) {
  if (customQa.matrixText.includes(phrase)) customErrors.push(`卡③禁用 ${phrase}`)
}
for (const phrase of ['官方簡稱帶', '事前門檻已鎖', '不把排行當買進順序', '沿原尺', 'EXCESS', 'FLOW OUT', 'PRICE STILL FLAT']) if (customQa.quadrantsText.includes(phrase)) customErrors.push(`卡④禁用 ${phrase}`)

console.log(`SOURCE verdicts.computed.json sha256=${cardData.generated_from['verdicts.computed.json']} · ${openingItems.length} 檔 · 命中率 ${fmtNumber(verdicts.hit_rate_pct, 1)}%`)
console.log(`SOURCE scoring-population.json sha256=${cardData.generated_from['scoring-population.json']} · metadata ${openingItems.length} 檔`)
console.log(`SOURCE hybrid Q1 research-mainline=${q1.length} · scanner finalized ①=${scannerQ1.length}／②=${q2.length}／③=${q3.length}／④=${q4.length}／退場=${exits.length}`)
console.log(`SOURCE selection-preflight.json sha256=${cardData.generated_from['selection-preflight.json']} · retrospective prefix ①=${q1RetrospectiveCodes.length}／②=${q2RetrospectiveCodes.length}`)
console.log(`SOURCE frozen-calls.json sha256=${cardData.generated_from['frozen-calls.json']} · register=${frozenCalls.calls.length}`)
console.log(`SOURCE forecast-contracts.json sha256=${cardData.generated_from['forecast-contracts.json']} · contracts=${forecastContracts.contracts.length}`)
console.log(`QA canvas: ${genericQa.sizes.map((size) => `${size.width}x${size.height}`).join(', ')}`)
console.log(`QA sequence: ${customErrors.some((error) => error.startsWith('roles=') || error.startsWith('pages=') || error.startsWith('color rhythm=')) ? 'FAIL' : 'PASS (封面 → 上週開獎 → 籌碼矩陣 → 觀察排行；淺→淺→淺→深)'}`)
console.log(`QA generic: ${genericErrors.length ? genericErrors.join(' | ') : 'PASS (尺寸／溢出／裁字／安全區／星期／字型)'}`)
console.log(`QA opening: ${customQa.openingCounts.total} 檔 = ${scoreCounts.大中}大中／${scoreCounts.中}中／${scoreCounts.失準}失準／${scoreCounts.平手}平手`)
console.log(`QA roster: matrix=${customQa.matrixCodes.join(',')} · ranking=${customQa.rankingCodes.join(',')}`)
console.log(`QA quadrants: ①=${customQa.quadCounts['1']} · ②=${customQa.quadCounts['2']} · ③=${customQa.quadCounts['3']} · ④=${customQa.quadCounts['4']} · 空訊號=${customQa.emptySignals}`)
console.log(`QA no-pp/no-手: ${customQa.lowercasePp || customQa.forbiddenMetaphor ? 'FAIL' : 'PASS'}`)

if (genericErrors.length || customErrors.length) {
  for (const error of [...genericErrors, ...customErrors]) console.error(`❌ ${error}`)
  throw new Error('EP50 下週族群風向 card QA failed')
}

for (let index = 0; index < names.length; index += 1) {
  await page.evaluate((activeIndex) => {
    document.body.style.padding = '0'
    document.body.style.display = 'block'
    document.body.style.minWidth = '1080px'
    document.querySelectorAll('.card').forEach((card, cardIndex) => { card.style.display = cardIndex === activeIndex ? 'block' : 'none' })
    window.scrollTo(0, 0)
  }, index)
    await page.screenshot({ path: join(stageDir, names[index]), clip: { x: 0, y: 0, width: 1080, height: 1080 } })
}
} finally {
  await browser?.close()
}

// QA 全 PASS 才會到這裡。整組以同 volume backup/install/rollback transaction
// 替換 canonical，任何 install 中斷都恢復成執行前的完整 bytes。
const promotionPairs = [
  [stagedContractsPath, CONTRACTS_PATH],
  [stagedFrozenPath, FROZEN_PATH],
  [stagedCardDataPath, CARD_DATA],
  [stagedHtmlPath, HTML],
  ...names.map((name) => [join(stageDir, name), join(DIR, name)]),
]
const injectedInstallFailure = process.env.EP50_RENDER_FAIL_AFTER_INSTALLS === undefined
  ? null
  : Number(process.env.EP50_RENDER_FAIL_AFTER_INSTALLS)
promoteArtifactGroup(promotionPairs, { failAfterInstalls: injectedInstallFailure })
cleanupStage()
console.log(`SHOT ${names.length} PNG files · atomic group promote PASS`)
