import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import {
  FORMAL_SCANNER_INPUT_HASH_KEY,
  findBiaotaiSelectionCardDataFiles,
  validateFormalScannerProvenance,
} from './biaotai-formal-provenance.mjs'

const hashFile = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
const writeJson = (file, value) => fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`)
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'))
const HASH = 'a'.repeat(64)

function makeFixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'biaotai-formal-provenance-'))
  const podcastDir = path.join(root, 'podcast')
  const toolsDir = path.join(podcastDir, 'tools')
  const episodeDir = path.join(podcastDir, 'ep50')
  const cardsDir = path.join(episodeDir, 'cards')
  fs.mkdirSync(toolsDir, { recursive: true })
  fs.mkdirSync(cardsDir, { recursive: true })
  const scannerPath = path.join(toolsDir, 'scan_biaotai.py')
  const ledgerPath = path.join(toolsDir, 'biaotai-policy-ledger.jsonl')
  const scanPath = path.join(episodeDir, 'biaotai-scan.json')
  const receiptPath = path.join(episodeDir, 'selection-preflight.json')
  const finalizationPath = path.join(episodeDir, 'selection-finalization.json')
  const cardDataPath = path.join(cardsDir, 'card-data.json')
  fs.writeFileSync(scannerPath, '# frozen scanner source\n')

  const roster = { q1: [], q2: ['2222'], q3: [], q4: ['4444'] }
  const quadrants = Object.fromEntries(Object.entries(roster).map(([quadrant, selected]) => [
    quadrant,
    {
      capacity: 2,
      gate: 'PASS',
      resolved_prefix: selected.map((stockId) => ({ stock_id: stockId, status: 'PASS' })),
      selected_stock_ids: selected,
    },
  ]))
  const receipt = {
    contract_version: 'selected-prefix-preflight-v1',
    gate: 'PASS',
    selection_slot_date: '2026-08-28',
    market_as_of_date: '2026-08-28',
    quadrants,
  }
  writeJson(receiptPath, receipt)
  const policy = { policy_version: 'formal-policy-v1', public_capacity: { q1: 2, q2: 2, q3: 2, q4: 2 } }
  const scan = {
    metadata: {
      episode: 50,
      selection_week_end: '2026-08-28',
      selection_policy_version: policy.policy_version,
      selection_policy_sha256: HASH,
    },
    selection_policy: policy,
    selection_policy_hash: HASH,
    selection_snapshot_sha256: 'b'.repeat(64),
    selection_preflight: receipt,
    divergence_ranking: [{ stock_id: '4444' }],
  }
  writeJson(scanPath, scan)
  writeJson(finalizationPath, {
    contract_version: 'selected-prefix-finalization-v1',
    episode: 'ep50',
    selection_week_end: '2026-08-28',
    scan_sha256: hashFile(scanPath),
    receipt_sha256: hashFile(receiptPath),
  })
  writeJson(cardDataPath, {
    episode: 'EP50',
    generated_from: {
      'biaotai-scan.json': hashFile(scanPath),
      'selection-preflight.json': hashFile(receiptPath),
      'selection-finalization.json': hashFile(finalizationPath),
    },
    ranking: [
      { code: '2222', name: '二號', quadrant: 2 },
      { code: '4444', name: '四號', quadrant: 4 },
    ],
    empty_quadrants: [1, 3],
  })
  const ledger = {
    episode: 50,
    selection_week_end: '2026-08-28',
    valid_for_review: true,
    selection_policy_version: policy.policy_version,
    selection_policy_sha256: HASH,
    selection_policy: policy,
    input_hashes: { [FORMAL_SCANNER_INPUT_HASH_KEY]: hashFile(scannerPath) },
    selection_finalization_identity: {
      contract_version: 'selected-prefix-finalization-identity-v1',
      selection_snapshot_sha256: scan.selection_snapshot_sha256,
      preflight_contract_version: receipt.contract_version,
      preflight_gate: receipt.gate,
      selected_stock_ids: roster,
    },
  }
  fs.writeFileSync(ledgerPath, `${JSON.stringify(ledger)}\n`)
  return {
    root,
    podcastDir,
    episodeDir,
    scannerPath,
    ledgerPath,
    scanPath,
    receiptPath,
    finalizationPath,
    cardDataPath,
  }
}

function withFixture(run) {
  const fixture = makeFixture()
  try {
    return run(fixture)
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true })
  }
}

test('formal lane exact bind ledger、policy、finalization 與逐格 card ranking', () => withFixture((fx) => {
  assert.deepEqual(findBiaotaiSelectionCardDataFiles(fx.episodeDir), [fx.cardDataPath])
  const result = validateFormalScannerProvenance(fx)
  assert.equal(result.applicable, true)
  assert.equal(result.lane, 'formal_scanner')
  assert.deepEqual(result.finalized_roster, { q1: [], q2: ['2222'], q3: [], q4: ['4444'] })
}))

test('mutation: ranking 偷塞 outsider stock 必須 BLOCK', () => withFixture((fx) => {
  const card = readJson(fx.cardDataPath)
  card.ranking[0].code = '9999'
  writeJson(fx.cardDataPath, card)
  assert.throws(() => validateFormalScannerProvenance(fx), /ranking 不是 finalized roster exact projection/)
}))

test('mutation: finalized 空榜被 renderer 補股必須 BLOCK', () => withFixture((fx) => {
  const card = readJson(fx.cardDataPath)
  card.ranking.unshift({ code: '1111', name: '偷補', quadrant: 1 })
  card.empty_quadrants = [3]
  writeJson(fx.cardDataPath, card)
  assert.throws(() => validateFormalScannerProvenance(fx), /ranking 不是 finalized roster exact projection/)
}))

test('mutation: ledger policy version/hash mismatch 必須 BLOCK', () => withFixture((fx) => {
  const ledger = JSON.parse(fs.readFileSync(fx.ledgerPath, 'utf8'))
  ledger.selection_policy_version = 'same-policy-name-but-mutated'
  fs.writeFileSync(fx.ledgerPath, `${JSON.stringify(ledger)}\n`)
  assert.throws(() => validateFormalScannerProvenance(fx), /exact bind scan\.selection_policy/)
}))

test('mutation: scan/finalization 存在但同 episode 無 ledger 必須 BLOCK', () => withFixture((fx) => {
  fs.writeFileSync(fx.ledgerPath, '')
  assert.throws(() => validateFormalScannerProvenance(fx), /EP50 沒有 policy ledger row/)
}))

test('mutation: policy/version 不變但 scanner code drift 必須 BLOCK', () => withFixture((fx) => {
  fs.appendFileSync(fx.scannerPath, '# behavior changed\n')
  assert.throws(() => validateFormalScannerProvenance(fx), /未綁 current scan_biaotai\.py source SHA/)
}))

test('thesis_led_editorial lane 明確跳過 formal provenance，不冒充 model PASS', () => withFixture((fx) => {
  const card = readJson(fx.cardDataPath)
  card.public_issuance_projection = []
  writeJson(fx.cardDataPath, card)
  fs.rmSync(fx.ledgerPath)
  fs.rmSync(fx.scanPath)
  const result = validateFormalScannerProvenance(fx)
  assert.deepEqual(result, {
    applicable: false,
    lane: 'thesis_led_editorial',
    reason: 'public_issuance_projection_present',
  })
}))

test('consumer CLI 對 thesis_led_editorial 不套 formal Q4 歷史揭露', () => withFixture((fx) => {
  const card = readJson(fx.cardDataPath)
  card.public_issuance_projection = [{ kind: 'comparison', id: '4444' }]
  writeJson(fx.cardDataPath, card)
  const cli = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'check-biaotai-card-disclosure.mjs')
  const output = execFileSync(process.execPath, [cli, 'ep50', '--podcast-dir', fx.podcastDir], { encoding: 'utf8' })
  assert.match(output, /PASS（不適用）: ep50 走 thesis_led_editorial/)
  assert.match(output, /不套 formal scanner 的 Q4 歷史揭露/)
}))

test('scan producer 會把自己的 source SHA 寫進 input_hashes', () => {
  const source = fs.readFileSync(path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'scan_biaotai.py'), 'utf8')
  assert.match(
    source,
    /"producer:scan_biaotai\.py": sha256_file\(Path\(__file__\)\.resolve\(\)\)/,
  )
})

test('check-biaotai-card-disclosure 會實際執行 formal provenance gate', () => withFixture((fx) => {
  const scan = readJson(fx.scanPath)
  scan.divergence_ranking = []
  writeJson(fx.scanPath, scan)
  const finalization = readJson(fx.finalizationPath)
  finalization.scan_sha256 = hashFile(fx.scanPath)
  writeJson(fx.finalizationPath, finalization)
  const card = readJson(fx.cardDataPath)
  card.generated_from['biaotai-scan.json'] = hashFile(fx.scanPath)
  card.generated_from['selection-finalization.json'] = hashFile(fx.finalizationPath)
  writeJson(fx.cardDataPath, card)

  const cli = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'check-biaotai-card-disclosure.mjs')
  const pass = execFileSync(process.execPath, [cli, 'ep50', '--podcast-dir', fx.podcastDir], { encoding: 'utf8' })
  assert.match(pass, /provenance lane=formal_scanner/)

  fs.appendFileSync(fx.scannerPath, '# drift after preregistration\n')
  assert.throws(
    () => execFileSync(process.execPath, [cli, 'ep50', '--podcast-dir', fx.podcastDir], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    }),
    (error) => {
      assert.match(`${error.stdout ?? ''}${error.stderr ?? ''}`, /未綁 current scan_biaotai\.py source SHA/)
      return true
    },
  )
}))
