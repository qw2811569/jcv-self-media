import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'

export const FORMAL_SCANNER_INPUT_HASH_KEY = 'producer:scan_biaotai.py'
const QUADRANTS = ['q1', 'q2', 'q3', 'q4']
const STOCK_ID = /^[1-9][0-9]{3}$/
const SHA256 = /^[0-9a-f]{64}$/

const readJson = (file, label) => {
  if (!fs.existsSync(file)) throw new Error(`${label} 不存在：${file}`)
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (error) {
    throw new Error(`${label} 不是合法 JSON：${error.message}`)
  }
}

const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')

const normalizeEpisode = (value, label) => {
  const match = String(value ?? '').match(/^ep([1-9]\d*)$/i)
    ?? String(value ?? '').match(/^([1-9]\d*)$/)
  if (!match) throw new Error(`${label} 不是 EP<正整數>：${String(value ?? '') || '(空值)'}`)
  return `EP${Number(match[1])}`
}

const episodeNumber = (episode) => Number(normalizeEpisode(episode, 'episode').slice(2))

const exactRoster = (value, label) => {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      !isDeepStrictEqual(Object.keys(value).sort(), [...QUADRANTS].sort())) {
    throw new Error(`${label} 必須 exact q1-q4`)
  }
  const roster = {}
  const seen = new Set()
  for (const quadrant of QUADRANTS) {
    if (!Array.isArray(value[quadrant])) throw new Error(`${label}.${quadrant} 必須是 array`)
    roster[quadrant] = value[quadrant].map((stockId) => String(stockId))
    if (new Set(roster[quadrant]).size !== roster[quadrant].length ||
        roster[quadrant].some((stockId) => !STOCK_ID.test(stockId))) {
      throw new Error(`${label}.${quadrant} 含重複或非四碼普通股代號`)
    }
    for (const stockId of roster[quadrant]) {
      if (seen.has(stockId)) throw new Error(`${label} 同一代號跨格重複：${stockId}`)
      seen.add(stockId)
    }
  }
  return roster
}

const receiptRoster = (receipt, label) => exactRoster(
  Object.fromEntries(QUADRANTS.map((quadrant) => [
    quadrant,
    receipt?.quadrants?.[quadrant]?.selected_stock_ids,
  ])),
  label,
)

const cardRoster = (cardData) => {
  if (!Array.isArray(cardData?.ranking)) throw new Error('formal card-data.ranking 必須是 array')
  const roster = Object.fromEntries(QUADRANTS.map((quadrant) => [quadrant, []]))
  const seen = new Set()
  for (const [index, row] of cardData.ranking.entries()) {
    const stockId = String(row?.code ?? '')
    const quadrantNumber = Number(row?.quadrant)
    if (!STOCK_ID.test(stockId) || !Number.isInteger(quadrantNumber) ||
        quadrantNumber < 1 || quadrantNumber > 4) {
      throw new Error(`formal card-data.ranking[${index}] 缺合法 code／quadrant`)
    }
    if (seen.has(stockId)) throw new Error(`formal card-data.ranking 代號重複：${stockId}`)
    seen.add(stockId)
    roster[`q${quadrantNumber}`].push(stockId)
  }
  return roster
}

const cardEmptyQuadrants = (cardData) => {
  if (!Array.isArray(cardData?.empty_quadrants)) {
    throw new Error('formal card-data.empty_quadrants 必須是 array')
  }
  const values = cardData.empty_quadrants.map(Number)
  if (values.some((value) => !Number.isInteger(value) || value < 1 || value > 4) ||
      new Set(values).size !== values.length) {
    throw new Error('formal card-data.empty_quadrants 含重複或非 1-4 格號')
  }
  return values.sort((a, b) => a - b)
}

const loadLedger = (file) => {
  if (!fs.existsSync(file)) throw new Error(`formal scanner 找不到 policy ledger：${file}`)
  const rows = []
  for (const [index, line] of fs.readFileSync(file, 'utf8').split(/\r?\n/).entries()) {
    if (!line.trim()) continue
    try {
      const row = JSON.parse(line)
      if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error('不是 object')
      rows.push(row)
    } catch (error) {
      throw new Error(`policy ledger 第 ${index + 1} 行不合法：${error.message}`)
    }
  }
  return rows
}

export function findBiaotaiSelectionCardDataFiles(episodeDir) {
  if (!fs.existsSync(episodeDir)) return []
  const matches = []
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name)
      if (entry.isSymbolicLink()) continue
      if (entry.isDirectory()) walk(file)
      else if (entry.name === 'card-data.json') {
        const payload = readJson(file, 'card-data.json')
        if (Object.hasOwn(payload ?? {}, 'ranking') ||
            Object.hasOwn(payload ?? {}, 'empty_quadrants') ||
            Object.hasOwn(payload ?? {}, 'public_issuance_projection')) {
          matches.push(file)
        }
      }
    }
  }
  walk(episodeDir)
  return matches.sort()
}

/**
 * Formal scanner lane 的 provenance closure。
 *
 * editorial lane 由 public issuance gate 管；只要 finalized card projection 或
 * public-issuance.json 存在，本 gate 明確回報 skipped，不能把 editorial call
 * 冒充 formal model PASS。formal lane 則把 current scanner bytes、policy、ledger、
 * finalized receipt 與卡面逐格 exact bind。
 */
export function validateFormalScannerProvenance({
  episodeDir,
  cardDataPath,
  ledgerPath = path.join(path.dirname(episodeDir), 'tools', 'biaotai-policy-ledger.jsonl'),
  scannerPath = path.join(path.dirname(episodeDir), 'tools', 'scan_biaotai.py'),
} = {}) {
  if (!episodeDir) throw new Error('episodeDir 必填')
  const expectedEpisode = normalizeEpisode(path.basename(episodeDir), 'episodeDir')
  const issuancePath = path.join(episodeDir, 'public-issuance.json')
  const cardData = cardDataPath ? readJson(cardDataPath, 'selection card-data') : null
  const hasProjection = Object.hasOwn(cardData ?? {}, 'public_issuance_projection')
  if (hasProjection || fs.existsSync(issuancePath)) {
    return {
      applicable: false,
      lane: 'thesis_led_editorial',
      reason: hasProjection ? 'public_issuance_projection_present' : 'public-issuance.json_present',
    }
  }
  if (!cardDataPath) return { applicable: false, lane: 'absent', reason: 'selection_card_data_not_found' }

  if (normalizeEpisode(cardData.episode, 'card-data.episode') !== expectedEpisode) {
    throw new Error(`card-data.episode 與目錄不符：${cardData.episode} != ${expectedEpisode}`)
  }
  const scanPath = path.join(episodeDir, 'biaotai-scan.json')
  const receiptPath = path.join(episodeDir, 'selection-preflight.json')
  const finalizationPath = path.join(episodeDir, 'selection-finalization.json')
  const scan = readJson(scanPath, 'biaotai-scan.json')
  const receipt = readJson(receiptPath, 'selection-preflight.json')
  const finalization = readJson(finalizationPath, 'selection-finalization.json')
  const scanSha = sha256(scanPath)
  const receiptSha = sha256(receiptPath)
  const finalizationSha = sha256(finalizationPath)

  if (normalizeEpisode(scan?.metadata?.episode, 'scan.metadata.episode') !== expectedEpisode) {
    throw new Error('scan.metadata.episode 與 formal card episode 不一致')
  }
  if (normalizeEpisode(finalization?.episode, 'selection-finalization.episode') !== expectedEpisode) {
    throw new Error('selection-finalization.episode 與 formal card episode 不一致')
  }
  if (finalization.contract_version !== 'selected-prefix-finalization-v1' ||
      finalization.scan_sha256 !== scanSha || finalization.receipt_sha256 !== receiptSha) {
    throw new Error('selection-finalization 沒有 exact bind current scan／finalized receipt')
  }
  if (finalization.selection_week_end !== scan?.metadata?.selection_week_end) {
    throw new Error('selection-finalization.selection_week_end 與 scan 不一致')
  }
  if (receipt.contract_version !== 'selected-prefix-preflight-v1' || receipt.gate !== 'PASS' ||
      scan?.selection_preflight?.contract_version !== 'selected-prefix-preflight-v1' ||
      scan?.selection_preflight?.gate !== 'PASS') {
    throw new Error('scan／finalized receipt 必須都是 selected-prefix-preflight-v1 PASS')
  }

  const finalizedRoster = receiptRoster(receipt, 'finalized receipt roster')
  const embeddedRoster = receiptRoster(scan.selection_preflight, 'scan embedded roster')
  if (!isDeepStrictEqual(embeddedRoster, finalizedRoster)) {
    throw new Error('scan embedded roster 與 finalized receipt roster 不一致')
  }

  const scanPolicyVersion = String(scan?.metadata?.selection_policy_version ?? '')
  const scanPolicyHash = String(scan?.metadata?.selection_policy_sha256 ?? '')
  if (!scanPolicyVersion || !SHA256.test(scanPolicyHash) ||
      scan.selection_policy_hash !== scanPolicyHash ||
      scan?.selection_policy?.policy_version !== scanPolicyVersion) {
    throw new Error('scan selection_policy version/hash/payload 沒有自洽')
  }

  const allEpisodeRows = loadLedger(ledgerPath).filter((row) =>
    Number(row?.episode) === episodeNumber(expectedEpisode),
  )
  if (!allEpisodeRows.length) throw new Error(`${expectedEpisode} 沒有 policy ledger row`)
  const ledger = allEpisodeRows.at(-1)
  if (ledger.valid_for_review !== true) {
    throw new Error(`${expectedEpisode} 最新 policy ledger row 不是 valid_for_review`)
  }
  if (ledger.selection_week_end !== scan?.metadata?.selection_week_end) {
    throw new Error('policy ledger selection_week_end 與 scan 不一致')
  }
  if (ledger.selection_policy_version !== scanPolicyVersion ||
      ledger.selection_policy_sha256 !== scanPolicyHash ||
      ledger?.selection_policy?.policy_version !== scanPolicyVersion ||
      !isDeepStrictEqual(ledger.selection_policy, scan.selection_policy)) {
    throw new Error('policy ledger 沒有 exact bind scan.selection_policy version/hash/payload')
  }

  if (!fs.existsSync(scannerPath)) throw new Error(`current scanner source 不存在：${scannerPath}`)
  const scannerSha = sha256(scannerPath)
  if (ledger?.input_hashes?.[FORMAL_SCANNER_INPUT_HASH_KEY] !== scannerSha) {
    throw new Error(
      `policy ledger 未綁 current scan_biaotai.py source SHA；` +
      `${FORMAL_SCANNER_INPUT_HASH_KEY} expected=${scannerSha} actual=${ledger?.input_hashes?.[FORMAL_SCANNER_INPUT_HASH_KEY] ?? '(缺)'}`,
    )
  }

  const ledgerRoster = exactRoster(
    ledger?.selection_finalization_identity?.selected_stock_ids,
    'policy ledger finalized roster',
  )
  if (ledger?.selection_finalization_identity?.selection_snapshot_sha256 !==
      scan.selection_snapshot_sha256 ||
      ledger?.selection_finalization_identity?.preflight_contract_version !== receipt.contract_version ||
      ledger?.selection_finalization_identity?.preflight_gate !== receipt.gate ||
      !isDeepStrictEqual(ledgerRoster, finalizedRoster)) {
    throw new Error('policy ledger selection_finalization_identity 與 scan／finalized roster 不一致')
  }

  const generatedFrom = cardData.generated_from ?? {}
  for (const [name, expected] of [
    ['biaotai-scan.json', scanSha],
    ['selection-preflight.json', receiptSha],
    ['selection-finalization.json', finalizationSha],
  ]) {
    if (generatedFrom[name] !== expected) {
      throw new Error(`formal card-data.generated_from 沒有 pin current ${name}`)
    }
  }
  const projectedRoster = cardRoster(cardData)
  if (!isDeepStrictEqual(projectedRoster, finalizedRoster)) {
    throw new Error(
      `formal card-data ranking 不是 finalized roster exact projection：` +
      `card=${JSON.stringify(projectedRoster)} finalized=${JSON.stringify(finalizedRoster)}`,
    )
  }
  const expectedEmpty = QUADRANTS
    .filter((quadrant) => finalizedRoster[quadrant].length === 0)
    .map((quadrant) => Number(quadrant.slice(1)))
  if (!isDeepStrictEqual(cardEmptyQuadrants(cardData), expectedEmpty)) {
    throw new Error(
      `formal card-data empty_quadrants 不等於 finalized empty lanes：` +
      `card=${JSON.stringify(cardData.empty_quadrants)} finalized=${JSON.stringify(expectedEmpty)}`,
    )
  }

  return {
    applicable: true,
    lane: 'formal_scanner',
    episode: expectedEpisode,
    selection_policy_version: scanPolicyVersion,
    selection_policy_sha256: scanPolicyHash,
    scanner_sha256: scannerSha,
    finalized_roster: finalizedRoster,
  }
}
