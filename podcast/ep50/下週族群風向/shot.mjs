import crypto from 'node:crypto'
import fs from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { GENERIC_QA_FN, evaluateGeneric } from '../../tools/lib/card-qa-base.mjs'
import { validatePublicIssuance } from '../../tools/lib/biaotai-public-issuance.mjs'
import { loadEpisodeContract } from '../../tools/lib/episode-contract.mjs'
import { displayStockName } from '../../tools/lib/stock-display-name.mjs'
import { canonicalSha256 } from '../../tools/preflight-new-call.mjs'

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
const PUBLIC_ISSUANCE_PATH = join(EP_DIR, 'public-issuance.json')
const PUBLIC_ISSUANCE_FINALIZATION_PATH = join(EP_DIR, 'public-issuance-finalization.json')
const EP48_CONTRACTS_PATH = join(PODCAST_DIR, 'ep48', 'forecast-contracts.json')
const EP48_PUBLISHED_PATH = join(PODCAST_DIR, 'ep48', 'published-calls.json')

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
const publicIssuance = readJson(PUBLIC_ISSUANCE_PATH)
const publicIssuanceFinalization = readJson(PUBLIC_ISSUANCE_FINALIZATION_PATH)
const profileSourceContracts = readJson(EP48_CONTRACTS_PATH)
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
const scannerQ2 = scan.expressed_ranking ?? []
const scannerQ3 = scan.flow_out_ranking ?? []
const scannerQ4 = scan.divergence_ranking ?? []
for (const [quadrant, rows] of Object.entries({ q1: scannerQ1, q2: scannerQ2, q3: scannerQ3, q4: scannerQ4 })) {
  ensure(Array.isArray(rows) && rows.length <= 2, `${quadrant} formal finalized ranking 必須是 0–2 席`)
}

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
ensure(scan.selection_policy.policy_version === 'a2-provisional-r1-2026-08-15', 'EP50 人工覆寫只能以 current provisional_live A2 重跑結果為底')
ensure(scan.selection_policy.status === 'provisional_live', 'EP50 不得拿 prospective shadow policy 當正式 Q1 母體')

const q3Semantics = scan.quadrant_semantics?.q3
ensure(q3Semantics && sameJson(q3Semantics, scan.selection_policy?.q3_semantics), 'Q3 source definition 與 selection policy 不同')
// Frozen source 仍保存 legacy label；本輪對話稽核確認它是 agent 提案，
// 不是主持人逐字裁定。公開卡改用直接對應 ±5 個百分點規則的白話顯示名，
// 不動已 hash-bound 的 selection inputs。
ensure(q3Semantics.public_label === '③ 外資投信雙賣＋股價還撐著', 'Q3 frozen source label 漂移')
ensure(q3Semantics.machine_key === 'foreign_trust_dual_sell_price_not_materially_lagging_market', 'Q3 machine key 漂移')
ensure(Number(q3Semantics.max_abs_excess_pct_points) === 5, 'Q3 frozen 相對市場界線不是 ±5 個百分點')
const rankedByQuadrant = { q1: scannerQ1, q2: scannerQ2, q3: scannerQ3, q4: scannerQ4 }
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
const issuanceValidation = validatePublicIssuance({
  episodeDir: EP_DIR,
  issuance: publicIssuance,
  finalization: publicIssuanceFinalization,
})
ensure(issuanceValidation.ok, `public issuance 未通過：${issuanceValidation.errors.join('；')}`)

const ambushDefinitions = publicIssuance.roles?.ambush_candidates ?? []
const comparisonDefinitions = publicIssuance.roles?.comparisons ?? []
ensure(ambushDefinitions.length >= 0 && ambushDefinitions.length <= 2, '公開埋伏候選必須是 0–2 檔')
ensure(comparisonDefinitions.every((item) => item.scored === false && item.is_recommendation === false), '比較標的一律不得計分或冒充推薦')
const hydratePublic = (definition, kind) => {
  const stockId = String(definition.stock_id)
  const evidence = evidenceByCode.get(stockId)
  ensure(evidence, `public issuance ${stockId} 不在 biaotai-scan.evidence`)
  ensure(definition.name === evidence.name, `public issuance ${stockId} 股名與 scan 不同`)
  const startClose = Number(evidence.price?.start_close)
  const weekHigh = Number(evidence.price?.week_high)
  ensure(Number.isFinite(startClose) && startClose > 0 && Number.isFinite(weekHigh), `${stockId} 缺週中高點證據`)
  const computedWeekHighReturn = (weekHigh / startClose - 1) * 100
  ensure(Math.abs(computedWeekHighReturn - Number(definition.evidence?.week_high_return_pct)) < 0.0001, `${stockId} 週中高點報酬與 issuance 不同`)
  ensure(Math.abs(Number(evidence.price.adjusted_return_pct) - Number(definition.evidence?.weekly_return_pct)) < 0.0001, `${stockId} 週收盤報酬與 issuance 不同`)
  return {
    ...definition,
    kind,
    stock_id: stockId,
    quadrant: Number(definition.display_quadrant),
    public_role: definition.public_role,
    status: definition.public_status,
    source_status: evidence.status?.label,
    sourceArray: `public-issuance.json roles.${kind === 'ambush' ? 'ambush_candidates' : 'comparisons'}`,
    market: evidence.market,
    industry: evidence.industry,
    foreign_lots: Number(evidence.metrics.foreign_lots),
    trust_lots: Number(evidence.metrics.trust_lots),
    adjusted_return_pct: Number(evidence.price.adjusted_return_pct),
    issuance_evidence: definition.evidence,
    scan_evidence: evidence,
  }
}
const publicCalls = ambushDefinitions.map((item) => hydratePublic(item, 'ambush'))
const comparisons = comparisonDefinitions.map((item) => hydratePublic(item, 'comparison'))
const publicByProjectionId = new Map([
  ...publicCalls.map((item) => [item.call_id, item]),
  ...comparisons.map((item) => [item.stock_id, item]),
])
const displayRoster = publicIssuance.card_projection.map((entry) => {
  const item = publicByProjectionId.get(entry.id)
  ensure(item && item.kind === entry.kind, `public issuance projection 找不到 ${entry.kind}:${entry.id}`)
  return item
})
const displayCodes = displayRoster.map((item) => item.stock_id)
ensure(new Set(displayCodes).size === displayCodes.length, 'public issuance projection 股票重複')
const selected = publicCalls
const rankingCodes = displayCodes
const q1Selected = displayRoster.filter((item) => item.quadrant === 1)
const q2Selected = displayRoster.filter((item) => item.quadrant === 2)
const q3Selected = displayRoster.filter((item) => item.quadrant === 3)
const q4Selected = displayRoster.filter((item) => item.quadrant === 4)
const matrixSelected = displayRoster
const matrixDisplayCodes = matrixSelected.map((item) => item.stock_id)
ensure(sameJson(matrixDisplayCodes, rankingCodes), 'Card③ 與 Card④ 公開研究角色不同序')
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
const issuedAt = dateOnly(publicIssuance.issued_at)
const predictionStart = dateOnly(publicIssuance.window.evaluation_start)
const predictionEnd = dateOnly(publicIssuance.window.evaluation_end)
ensure(dateOnly(publicIssuance.evidence_as_of) === asOf, 'public issuance evidence_as_of 不是 current market close')
ensure(predictionStart === nextMonday(asOf) && predictionEnd === addDays(predictionStart, 4), 'public issuance 評估窗不是下一完整交易週')
const nextRevealEpisode = episode + 2
const marketTwse = scan.market_summary?.['上市']
const marketTpex = scan.market_summary?.['上櫃']
ensure(marketTwse && marketTpex, 'biaotai-scan 缺上市／上櫃 market_summary')
const exits = scan.exits ?? []
const exitNames = exits.map((item) => displayStockName(item.name))
ensure(exitNames.length === exits.length && exitNames.every(Boolean), '退場名單缺公開股名')
const displayRuleVersion = String(scan.metadata.rule_version).replace(/-\d{4}-\d{2}-\d{2}$/, '')

const prospectiveQ4ProfileId = 'quadrants-v2.q4-divergence-avoid@3'
const ownerAdjudication = revealAdjudication.post_result_adjudication
ensure(ownerAdjudication?.authority === 'owner' && ownerAdjudication?.timing === 'post_result', 'EP48→EP50 owner adjudication 缺失或授權不符')
ensure(ownerAdjudication.source_episode === 'EP48' && ownerAdjudication.target_episode === 'EP50', 'EP48→EP50 owner adjudication 集數指向漂移')
const prospectiveQ4Profile = ownerAdjudication.profile_snapshots?.[prospectiveQ4ProfileId]
ensure(prospectiveQ4Profile, `owner adjudication 缺 ${prospectiveQ4ProfileId}`)

const publicCallProfileId = 'thesis-led.stock-outperform@1'
const publicCallProfile = {
  direction: 'outperform',
  note: '研究主導的事前個股預判：驗證接棒候選能否在固定觀察窗跑贏加權報酬指數；不宣稱由 formal scanner 選出。',
  threshold: {
    metric: 'excess_return_vs_taiex_total_return_pp',
    hit: 'excess > +2',
    partial: '-2 <= excess <= +2',
    miss: 'excess < -2',
  },
}
const profileSnapshots = { [publicCallProfileId]: publicCallProfile }
const q4Prospective = prospectiveQ4Profile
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
  call_id: stock.call_id,
  contract_profile: publicCallProfileId,
  stance: `${stock.name}是 ABF 接棒候選；${predictionStart} 至 ${predictionEnd} 應跑贏加權報酬指數。`,
  selection_snapshot: {
    issuance_id: publicIssuance.thesis?.id,
    public_role: stock.public_role,
    formal_model_eligible: stock.model_eligibility?.formal_model_eligible,
    excluded_from_formal_model_alpha: true,
    weekly_return_pct: stock.adjusted_return_pct,
    week_high_return_pct: stock.issuance_evidence.week_high_return_pct,
  },
}))

const forecastContracts = {
  schema_version: 'forecast-contracts-v2',
  episode: `EP${episode}`,
  issued_at: issuedAt,
  parent_population: 'published-calls.json',
  _note: `contracts[] 只包含 thesis-led public issuance 的正式個股 call；同業錨點、彈性比較與替代路徑都是 comparison，不進公開計分母體。formal scanner 仍獨立凍結供回測，不冒充這筆編輯預測。`,
  note: `EP50 公開個股預測只有欣興 1 檔：若 ABF 從南電、景碩擴散，欣興在 ${predictionStart} 至 ${predictionEnd} 應跑贏加權報酬指數。南電、景碩與聯亞只作比較尺，不算推薦。`,
  reveal_profile_source: revealProfileSource,
  reveal_population_source: revealPopulationSource,
  window: { start: predictionStart, end: predictionEnd },
  benchmark: 'individual_total_return_minus_TAIEX_total_return_index_pp',
  evaluation_order: ['data_pending', 'invalidation', 'threshold', 'large_hit_upgrade'],
  large_hit_rule: 'hit 且 |excess| >= 10pp → 公開 verdict 由「中」升「大中」',
  profile_snapshots: profileSnapshots,
  selection_policy: {
    lane: 'thesis_led_editorial',
    public_issuance: { path: 'ep50/public-issuance.json', sha256: sha256(PUBLIC_ISSUANCE_PATH) },
    public_issuance_finalization: { path: 'ep50/public-issuance-finalization.json', sha256: sha256(PUBLIC_ISSUANCE_FINALIZATION_PATH) },
    formal_model_snapshot: {
      policy_snapshot: scan.selection_policy,
      scan_sha256: sha256(SCAN_PATH),
      finalization_sha256: sha256(SELECTION_FINALIZATION_PATH),
      contributes_to_public_model_alpha: false,
    },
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
  status: `FROZEN — 尚未對外發布。thesis-led public issuance 正式個股 call 共 ${selected.length} 檔；formal scanner 與比較標的都不灌進計分母體。`,
  note: `公開預測＝欣興 1 檔；卡③與卡④另顯示南電、景碩、聯亞三個比較角色，但不算推薦。名單與順序由 public-issuance-finalization exact binding，renderer 不得再篩選。`,
  roster_source: {
    path: 'ep50/public-issuance.json',
    sha256: sha256(PUBLIC_ISSUANCE_PATH),
    finalization_path: 'ep50/public-issuance-finalization.json',
    finalization_sha256: sha256(PUBLIC_ISSUANCE_FINALIZATION_PATH),
    exact_projection_order: publicIssuanceFinalization.exact_projection_order,
    formal_model_source: { path: 'ep50/biaotai-scan.json', sha256: sha256(SCAN_PATH), contributes_to_public_model_alpha: false },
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
    included_result: `PASS — formal scanner 四格獨立凍結；public issuance 另由 thesis gate 定稿 ${selected.length} 筆正式 call`,
    exclusion_result: excludedByPreflight.length
      ? `${excludedByPreflight.length} 檔 HARD_BLOCK；不得進入 finalized ranking，容量由後續 PASS 依序補足`
      : '無；未通過者不得進入 finalized ranking，空格不補位',
  },
  excluded_by_preflight: excludedByPreflight,
  public_comparisons: comparisons.map((stock) => ({ stock_id: stock.stock_id, name: stock.name, public_role: stock.public_role, scored: false, is_recommendation: false })),
  price_anchor_date: asOf,
  reveal_episode: `EP${nextRevealEpisode}`,
  groups: selected.map((stock) => stock.name),
  calls: selected.map((stock) => {
    return {
      call_id: stock.call_id,
      group: stock.name,
      unit: 'stock',
      named_constituents: [`${stock.stock_id} ${stock.name}`],
      direction: `ABF 接棒候選：${stock.name}在觀察窗應跑贏加權報酬指數。`,
      window: { start: predictionStart, end: predictionEnd },
      contract_profile: publicCallProfileId,
      source_status: stock.source_status,
      source_status_code: 'not_triggered',
      issuance_qualifiers: ['thesis_led_editorial_call', 'excluded_from_formal_model_alpha'],
      threshold: {
        profile_ref: `forecast-contracts.json profile_snapshots[${publicCallProfileId}]`,
      },
      benchmark,
      signals: [
        { family: '外資', stance: `${stock.foreign_lots} 張（五日加總）`, source: 'biaotai-scan.json evidence.metrics' },
        { family: '投信', stance: `${stock.trust_lots} 張（五日加總）`, source: '同上' },
        { family: '價格', stance: `${stock.scan_evidence.price.start_close} → ${stock.scan_evidence.price.end_close}；週高 ${stock.scan_evidence.price.week_high}；MA20 ${stock.scan_evidence.price.ma20}`, source: 'biaotai-scan.json evidence.price' },
        { family: 'TDCC大戶', stance: `${stock.issuance_evidence.tdcc_start_pct}% → ${stock.issuance_evidence.tdcc_end_pct}%`, source: 'tdcc-large-holder-evidence.json；同層四檔同尺' },
        { family: '產業主張', stance: publicIssuance.thesis.claim, source: 'editorial-thesis.md＋research.md' },
      ],
      invalidation_policy: stock.invalidation.join('；'),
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
      ? '錄後新尺：低於 5%，算中'
      : exactAdjustedReturn <= q4Prospective.threshold.tie_lte
        ? '錄後新尺：5%–10%，算平手'
        : '錄後新尺：超過 10%，算失準'
    : excessWord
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

const statusText = (stock) => escapeHtml(stock.public_status)
const sourceStatusText = (stock) => escapeHtml(stock.source_status)
const matrixQuadrantText = (stock) => stock.public_role
const matrixRows = matrixSelected.map((stock) => `<tr data-stock-code="${stock.stock_id}" data-scored="false" data-q1-shadow="false"><td>${escapeHtml(displayStockName(stock.name))} ${stock.stock_id}<span class="sub">${escapeHtml(stock.industry)}・${escapeHtml(stock.market)}</span></td><td class="${stock.foreign_lots >= 0 ? 'up' : 'down'}">${fmtLots(stock.foreign_lots)}</td><td class="${stock.trust_lots >= 0 ? 'up' : 'down'}">${fmtLots(stock.trust_lots)}</td><td class="${stock.adjusted_return_pct >= 0 ? 'up' : 'down'}">${fmtSigned(stock.adjusted_return_pct, 1)}%</td><td class="nature">${escapeHtml(matrixQuadrantText(stock))}</td></tr>`).join('\n')

const stockSummary = (stock) => {
  const stockClass = stock.kind === 'ambush' ? 'q-stock' : 'q-peer'
  return `<div class="${stockClass}" data-stock-code="${stock.stock_id}" data-source-status="${sourceStatusText(stock)}" data-scored="${stock.kind === 'ambush'}"><div class="q-head"><span><span class="q-name">${escapeHtml(displayStockName(stock.name))}</span> <span class="q-code">${stock.stock_id}</span><span class="q-tag">${statusText(stock)}</span></span><span class="q-price ${stock.adjusted_return_pct >= 0 ? 'up' : 'down'}">${fmtSigned(stock.adjusted_return_pct, 1)}%</span></div><div class="q-sig">${escapeHtml(stock.card_signal)}</div></div>`
}
const q1Stocks = q1Selected.map(stockSummary).join('\n')
const q2Stocks = q2Selected.map(stockSummary).join('\n')
const q3Stocks = q3Selected.map(stockSummary).join('\n')
const q4Stocks = q4Selected.map(stockSummary).join('\n')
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
const q4Disclosure = ''
const tdccEvidencePath = join(EP_DIR, publicIssuance.source_hashes.tdcc.path)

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
    'public-issuance.json': sha256(PUBLIC_ISSUANCE_PATH),
    'public-issuance-finalization.json': sha256(PUBLIC_ISSUANCE_FINALIZATION_PATH),
    'tdcc-large-holder-evidence.json': sha256(tdccEvidencePath),
    'frozen-calls.json': sha256(stagedFrozenPath),
    'forecast-contracts.json': sha256(stagedContractsPath),
  },
  public_issuance_sha256: sha256(PUBLIC_ISSUANCE_PATH),
  public_issuance_projection: structuredClone(publicIssuance.card_projection),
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
  ranking: displayRoster.map((stock) => ({
    code: stock.stock_id,
    name: stock.name,
    quadrant: stock.quadrant,
    source_array: stock.sourceArray,
    status: stock.public_status,
    public_role: stock.public_role,
    scored: stock.kind === 'ambush',
    is_recommendation: stock.kind === 'ambush',
    market: stock.market,
    industry: stock.industry,
    foreign_lots: stock.foreign_lots,
    trust_lots: stock.trust_lots,
    adjusted_return_pct: stock.adjusted_return_pct,
  })),
  matrix: matrixSelected.map((stock) => {
    return {
      code: stock.stock_id,
      name: stock.name,
      source_array: stock.sourceArray,
      status: matrixQuadrantText(stock),
      source_status: stock.source_status,
      quadrant: stock.quadrant,
      scored: false,
      included_in_card4_ranking: true,
      is_recommendation: false,
    }
  }),
  exits: exits.map((stock) => ({
    code: stock.stock_id,
    name: stock.name,
    reasons: stock.exit_reasons.map((reason) => reason.label),
  })),
  formal_model_snapshot: {
    source: 'biaotai-scan.json + selection-finalization.json',
    stock_ids_by_quadrant: Object.fromEntries(Object.entries(rankedByQuadrant).map(([quadrant, rows]) => [quadrant, rows.map((row) => row.stock_id)])),
    contributes_to_public_model_alpha: false,
  },
  excluded_by_preflight: frozenCalls.excluded_by_preflight,
  post_result_ruling_disclosure: postResultRulingDisclosureCopy,
  empty_quadrants: emptyQuadrants,
}
const cardProjectionValidation = validatePublicIssuance({
  episodeDir: EP_DIR,
  issuance: publicIssuance,
  finalization: publicIssuanceFinalization,
  cardData,
})
ensure(cardProjectionValidation.ok, `renderer projection 未通過：${cardProjectionValidation.errors.join('；')}`)
const stagedCardDataPath = stagedPath(CARD_DATA)
writeJson(stagedCardDataPath, cardData)

const quadrantTakeCopy = '2026-09-03(Thu) 先驗 Broadcom；2026-09-04(Fri) ABF 沒同時贏組裝與大盤，就撤回。'
const coverKickerCopy = 'ABF 3檔重排之後'
const coverSubCopy = '接棒先看欣興。南電驗需求，景碩看彈性，聯亞留作替代路徑。'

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
.matrix-take{position:relative;z-index:2;margin-top:42px;padding:22px 25px;border-left:5px solid var(--orange);background:rgba(216,205,186,.23);font-family:"Noto Serif TC","Songti TC",serif;font-size:25px;font-weight:700;line-height:1.52;letter-spacing:1.2px;color:#3A352D}.matrix-take b{color:var(--orange);font-weight:900}
.exit-list{position:relative;z-index:2;margin-top:17px;padding:13px 17px;border-left:4px solid var(--orange);font-size:20px;font-weight:700;line-height:1.42;color:var(--gloss)}.exit-list b{font-weight:900;color:var(--ink)}
.dark .inner-title{color:var(--cream);font-size:46px;letter-spacing:7px}.dark .inner-note{color:#B0A794}.register-note{position:relative;z-index:2;margin-top:7px;font-family:'PlexMono',monospace;font-size:20px;line-height:1.35;color:#8C8273}
.quad-list{position:relative;z-index:2;margin-top:13px;display:grid;grid-template-columns:1fr 1fr;grid-template-rows:300px 300px;gap:16px 28px}.quad{height:300px;padding-left:18px;border-left:4px solid var(--orange)}.quad.gold{border-left-color:var(--gold)}.quad.grey{border-left-color:#B7AE9F}.quad.brown{border-left-color:var(--brown)}.quad-label{display:flex;align-items:center;gap:9px;font-family:'PlexMonoB',monospace;font-size:15px;color:#B9AE9C;letter-spacing:.55px}.dot{width:13px;height:13px;border-radius:3px;background:var(--orange)}.gold .dot{background:var(--gold)}.grey .dot{background:#B7AE9F}.brown .dot{background:var(--brown)}.quad h3{margin-top:8px;font-family:"Noto Serif TC","Songti TC",serif;font-size:27px;font-weight:900;line-height:1.25;letter-spacing:3px;color:var(--cream)}.quad .rule{margin-top:5px;font-family:'PlexMono',monospace;font-size:13px;color:#8C8273;letter-spacing:.3px}
		.q-stock,.q-peer{padding:7px 0 6px;border-bottom:1px solid rgba(216,205,186,.2)}.q-stock:last-of-type,.q-peer:last-of-type{border-bottom:0}.q-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px}.q-name{font-family:"Noto Serif TC","Songti TC",serif;font-size:21px;font-weight:900;letter-spacing:1.2px;color:var(--cream);white-space:nowrap}.q-code{font-family:'PlexMono',monospace;font-size:13px;color:#8C8273}.q-price{font-family:'Gloock',serif;font-size:27px;white-space:nowrap}.q-sig{margin-top:3px;font-size:16px;font-weight:500;line-height:1.28;color:#CDC4B2}.q-sig b{font-weight:900;color:var(--cream)}.q-tag{display:inline-block;margin-left:6px;padding:2px 7px;border:1.5px solid var(--gold);border-radius:12px;font-size:12px;font-weight:900;color:var(--gold);vertical-align:2px;white-space:nowrap}.q-disclosure{margin-top:6px;font-size:15px;font-weight:700;line-height:1.32;color:#B9AE9C}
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
        <p class="cover-sub"><span class="o">接棒先看欣興。</span><br>南電驗需求，景碩看彈性，<br>聯亞留作替代路徑。</p>
      </div>
      <div class="wm">表態</div>
      <div class="foot"><span>觀念分享 · 非投資建議</span><span>看研究角色，不是買進排序</span></div>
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
      <h2 class="inner-title"><span class="o">ABF</span> 不是三檔一起買</h2>
      <p class="inner-note">欣興等接棒；南電驗需求；景碩看彈性｜聯亞是替代路徑</p>
      <table class="matrix" aria-label="ABF 主線與替代路徑四檔研究角色">
        <colgroup><col><col><col><col><col></colgroup>
        <thead><tr><th>代表股</th><th>外資</th><th>投信</th><th>週報酬</th><th>訊號角色</th></tr></thead>
        <tbody>${matrixRows}</tbody>
      </table>
      <div class="matrix-take"><b>正式預判只有欣興。</b>南電驗需求、景碩驗彈性、聯亞驗替代路徑；另外三檔不是推薦。</div>
      <div class="wm">籌碼</div>
      <div class="foot"><span>同一視窗 <span data-date="${publicIssuance.window.evidence_start}"></span>→<span data-date="${publicIssuance.window.evidence_end}"></span></span><span>同窗比較 · 不按漲幅排序</span></div>
    </div>
  </section>

  <section class="card dark" data-role="quadrants" aria-label="ABF 主線四種研究角色">
    <div class="layer">
      <div class="top"><span class="brand">韭菜之聲 EP.${episode} · ${PUBLIC_SERIES_LABEL}</span><span class="pg">截至 <span data-date="${asOf}"></span> · 4/4</span></div>
      <h2 class="inner-title">接棒只留一檔：<span class="o">欣興</span></h2>
      <p class="inner-note">觀察週 <span data-date="${predictionStart}"></span>–<span data-date="${predictionEnd}"></span>。先驗需求，再驗台股傳導。</p>
      <p class="register-note"><span data-date="${predictionEnd}"></span>（EP${nextRevealEpisode}）逐檔開獎。</p>
      <div class="quad-list" id="quadrant-ranking">
        <article class="quad" data-quadrant="1">
          <div class="quad-label"><span class="dot"></span>① 接棒候選</div><h3>欣興 · 收盤未延伸，外資承接</h3><div class="rule">收盤 +2.3% · 週中曾 +13.4% · 大戶比未下降</div>
${q1Stocks}
        </article>
        <article class="quad gold" data-quadrant="2">
          <div class="quad-label"><span class="dot"></span>② 產業錨點</div><h3>南電 · 確定性</h3><div class="rule">1.6T 交換器載板已量產 · 已漲不追</div>
${q2Stocks}
        </article>
        <article class="quad grey" data-quadrant="3">
          <div class="quad-label"><span class="dot"></span>③ 高彈性</div><h3>景碩 · 擴產放大兩面</h3><div class="rule">需求兌現彈性大 · 折舊與執行風險也大</div>
${q3Stocks}
        </article>
        <article class="quad brown" data-quadrant="4">
          <div class="quad-label"><span class="dot"></span>④ 替代路徑</div><h3>聯亞 · 光通訊上游</h3><div class="rule">若光通訊先接棒，ABF 排序就要重做</div>
${q4Stocks}
${q4Disclosure}
        </article>
      </div>
      <div class="quad-take"><strong>${quadrantTakeCopy}</strong></div>
      <div class="wm">表態</div>
      <div class="foot"><span>行情與籌碼截至 <span data-date="${asOf}"></span></span><span>正式預測 1 檔 · 比較尺 3 檔</span></div>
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
  const displayCodes = [...quadrants.querySelectorAll('.q-stock[data-stock-code],.q-peer[data-stock-code]')].map((node) => node.dataset.stockCode)
  const peerScored = [...quadrants.querySelectorAll('.q-peer[data-stock-code]')].map((node) => node.dataset.scored)
  const statuses = [...quadrants.querySelectorAll('.q-stock[data-stock-code]')].map((node) => ({ code: node.dataset.stockCode, source: node.dataset.sourceStatus, visible: node.querySelector('.q-tag')?.innerText }))
  const quadCounts = Object.fromEntries([...quadrants.querySelectorAll('[data-quadrant]')].map((quad) => [quad.dataset.quadrant, quad.querySelectorAll('.q-stock,.q-peer').length]))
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
    displayCodes,
    peerScored,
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
const expectedDisplayCodes = displayRoster.map((stock) => stock.stock_id)
const expectedStatuses = selected.map((stock) => ({ code: stock.stock_id, source: stock.source_status, visible: stock.public_status }))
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
if (JSON.stringify(customQa.displayCodes) !== JSON.stringify(expectedDisplayCodes)) customErrors.push(`display codes=${customQa.displayCodes.join(',')}`)
if (!customQa.peerScored.every((value) => value === 'false')) customErrors.push(`peer scored=${customQa.peerScored.join(',')}`)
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
if (customQa.q3Label !== '③ 高彈性') customErrors.push(`Q3 label=${customQa.q3Label}`)
if (customQa.q1Rule !== '收盤 +2.3% · 週中曾 +13.4% · 大戶比未下降') customErrors.push(`Q1 rule=${customQa.q1Rule}`)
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
  'ABF 不是三檔一起買',
  '欣興等接棒；南電驗需求；景碩看彈性',
  '正式預判只有欣興',
  '另外三檔不是推薦',
]) if (!customQa.matrixText.includes(phrase)) customErrors.push(`卡③缺 ${phrase}`)
for (const phrase of ['本週法人雙買', '上週雙買訊號池', '來源名單不同', '退場']) {
  if (customQa.matrixText.includes(phrase)) customErrors.push(`卡③禁用 ${phrase}`)
}
for (const phrase of ['官方簡稱帶', '事前門檻已鎖', '不把排行當買進順序', '沿原尺', 'EXCESS', 'FLOW OUT', 'PRICE STILL FLAT']) if (customQa.quadrantsText.includes(phrase)) customErrors.push(`卡④禁用 ${phrase}`)

console.log(`SOURCE verdicts.computed.json sha256=${cardData.generated_from['verdicts.computed.json']} · ${openingItems.length} 檔 · 命中率 ${fmtNumber(verdicts.hit_rate_pct, 1)}%`)
console.log(`SOURCE scoring-population.json sha256=${cardData.generated_from['scoring-population.json']} · metadata ${openingItems.length} 檔`)
console.log(`SOURCE biaotai-scan.json sha256=${cardData.generated_from['biaotai-scan.json']} · formal scanner ①=${scannerQ1.length}／②=${scannerQ2.length}／③=${scannerQ3.length}／④=${scannerQ4.length}；不計入本次 public alpha`)
console.log(`SOURCE public-issuance.json sha256=${cardData.generated_from['public-issuance.json']} · 正式預測=${selected.length}／比較尺=${comparisons.length}`)
console.log(`SOURCE frozen-calls.json sha256=${cardData.generated_from['frozen-calls.json']} · register=${frozenCalls.calls.length}`)
console.log(`SOURCE forecast-contracts.json sha256=${cardData.generated_from['forecast-contracts.json']} · contracts=${forecastContracts.contracts.length}`)
console.log(`QA canvas: ${genericQa.sizes.map((size) => `${size.width}x${size.height}`).join(', ')}`)
console.log(`QA sequence: ${customErrors.some((error) => error.startsWith('roles=') || error.startsWith('pages=') || error.startsWith('color rhythm=')) ? 'FAIL' : 'PASS (封面 → 上週開獎 → 籌碼矩陣 → 觀察排行；淺→淺→淺→深)'}`)
console.log(`QA generic: ${genericErrors.length ? genericErrors.join(' | ') : 'PASS (尺寸／溢出／裁字／安全區／星期／字型)'}`)
console.log(`QA opening: ${customQa.openingCounts.total} 檔 = ${scoreCounts.大中}大中／${scoreCounts.中}中／${scoreCounts.失準}失準／${scoreCounts.平手}平手`)
console.log(`QA roster: matrix=${customQa.matrixCodes.join(',')} · display=${customQa.displayCodes.join(',')} · scored=${customQa.rankingCodes.join(',')}`)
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
