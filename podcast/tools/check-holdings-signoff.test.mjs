import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

const gate = path.join(import.meta.dirname, 'check-holdings-signoff.mjs')
const sha = (value) => createHash('sha256').update(value).digest('hex')
const sectionSha = (body) => createHash('sha256').update(body.trim()).digest('hex')
const EVIDENCE = [
  { stock_id: '3017', name: '奇鋐' },
  { stock_id: '3673', name: 'TPK-KY' },
  { stock_id: '4908', name: '前鼎' },
  { stock_id: '8422', name: '可寧衛*' },
]

const BODY = [
  '<!-- holdings:claim EP99-H01 -->',
  '奇鋐的權證已出場。',
  '<!-- holdings:claim EP99-H02 -->',
  'TPK 我不持有。',
  '<!-- holdings:claim EP99-H03 -->',
  '前鼎現股還在。',
].join('\n')

const CLAIMS = [
  {
    claim_id: 'EP99-H01', issuer_code: '3017', issuer_name: '奇鋐', instrument_code: null,
    kind: 'warrant', state: 'exited', source_refs: ['host-confirmed fixture H01'], surface_quote: '奇鋐的權證已出場。',
  },
  {
    claim_id: 'EP99-H02', issuer_code: '3673', issuer_name: 'TPK-KY', instrument_code: null,
    kind: 'research_candidate', state: 'not_held', source_refs: ['host-confirmed fixture H02'], surface_quote: 'TPK 我不持有。',
  },
  {
    claim_id: 'EP99-H03', issuer_code: '4908', issuer_name: '前鼎', instrument_code: null,
    kind: 'equity', state: 'holding', source_refs: ['host-confirmed fixture H03'], surface_quote: '前鼎現股還在。',
  },
]

const approvedReviews = (claims = CLAIMS) => claims.map((claim) => ({
  claim_id: claim.claim_id,
  status: 'approved',
  note: 'fixture reviewer checked this claim',
}))

const TRANSCRIPT = [
  '奇鋐的權證已出場。',
  'TPK 播出時改成還要由本人確認。',
  '前鼎現股還在。',
].join('\n')

const reconciledReviews = (relations = {}) => [
  {
    claim_id: 'EP99-H01', relation: relations['EP99-H01'] ?? 'same',
    transcript_quote: '奇鋐的權證已出場。', audio_anchor: '00:10-00:15',
    resolution: '逐字稿與原音一致，不需更正。',
  },
  {
    claim_id: 'EP99-H02', relation: relations['EP99-H02'] ?? 'changed',
    transcript_quote: 'TPK 播出時改成還要由本人確認。', audio_anchor: '00:16-00:22',
    resolution: '以播出內容為公開紀錄，owner 已確認不沿用 draft state。',
  },
  {
    claim_id: 'EP99-H03', relation: relations['EP99-H03'] ?? 'same',
    transcript_quote: '前鼎現股還在。', audio_anchor: '00:23-00:28',
    resolution: '逐字稿與原音一致，不需更正。',
  },
]

function makeFixture(t, {
  body = BODY,
  claims = CLAIMS,
  reviews = approvedReviews(claims),
  openFindings = [],
  evidence = EVIDENCE,
  noDisclosures = claims.length ? null : { reviewed_by: 'fixture owner', reason: '本集明確沒有任何持倉揭露' },
  writeContract = true,
  mutateContract = null,
  postRecord = null,
} = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'holdings-population-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const dir = path.join(root, 'ep99-fixture')
  fs.mkdirSync(dir)
  fs.writeFileSync(path.join(dir, 'draft.md'), `# EP99\n\n<!-- holdings:start -->\n${body}\n<!-- holdings:end -->\n`)
  fs.writeFileSync(path.join(dir, 'biaotai-scan.json'), `${JSON.stringify({ evidence }, null, 2)}\n`)

  let contract = {
    schema_version: 'holdings-disclosure/v1',
    episode: 'EP99',
    scope: 'episode_disclosures',
    declared_by: 'fixture owner',
    declared_at: '2026-08-22 17:00:00',
    claims,
    no_disclosures: noDisclosures,
  }
  if (mutateContract) contract = mutateContract(structuredClone(contract))
  let contractRaw = null
  if (writeContract) {
    contractRaw = Buffer.from(`${JSON.stringify(contract, null, 2)}\n`)
    fs.writeFileSync(path.join(dir, 'holdings-disclosure-contract.json'), contractRaw)
  }
  if (reviews !== undefined) {
    const receipt = {
      schema_version: 'holdings-signoff/v2',
      reviewed_at: '2026-08-22 18:00:00',
      reviewed_by: 'fixture reviewer',
      contract_sha256: contractRaw ? sha(contractRaw) : '0'.repeat(64),
      section_sha256: sectionSha(body),
      reviews,
      open_findings: openFindings,
    }
    fs.writeFileSync(path.join(dir, 'holdings-signoff.json'), `${JSON.stringify(receipt, null, 2)}\n`)
  }
  if (postRecord) {
    const audio = Buffer.from('fixture audio bytes\n')
    const transcript = Buffer.from(`${TRANSCRIPT}\n`)
    const audioRel = 'episode.wav'
    const transcriptRel = 'ep99-逐字稿.md'
    fs.writeFileSync(path.join(dir, audioRel), audio)
    fs.writeFileSync(path.join(dir, transcriptRel), transcript)
    fs.writeFileSync(path.join(dir, 'recording-binding.json'), `${JSON.stringify({
      episode: 'EP99',
      audio: { rel: audioRel, sha256: sha(audio), bytes: audio.length },
      targets: [],
    }, null, 2)}\n`)
    if (postRecord.writeReconciliation !== false) {
      const reconciliation = {
        schema_version: 'holdings-reconciliation/v1',
        episode: 'EP99',
        reviewed_at: '2026-08-22 19:00:00',
        reviewed_by: 'fixture broadcast reviewer',
        owner_confirmed_by: 'fixture owner',
        contract_sha256: contractRaw ? sha(contractRaw) : '0'.repeat(64),
        draft_section_sha256: sectionSha(body),
        transcript_rel: transcriptRel,
        transcript_sha256: sha(transcript),
        recording_audio_sha256: sha(audio),
        reviews: postRecord.reconciliationReviews ?? reconciledReviews(),
        open_findings: postRecord.openFindings ?? [],
      }
      fs.writeFileSync(path.join(dir, 'holdings-reconciliation.json'), `${JSON.stringify(reconciliation, null, 2)}\n`)
    }
  }
  const result = spawnSync(process.execPath, [gate, '--dir', dir], { encoding: 'utf8' })
  return { result, all: `${result.stdout}${result.stderr}` }
}

test('正確 fixture：independent contract、surface anchors、reviews 三方 exact 時為綠', (t) => {
  const { result, all } = makeFixture(t)
  assert.equal(result.status, 0, all)
  assert.match(all, /expected contract 3 claims｜surface 3 anchors｜entity lint 3 subjects/)
  assert.match(all, /PASS: independent contract/)
})

test('mutation：非空 contract/surface 配 receipt reviews 空集合必紅', (t) => {
  const { result, all } = makeFixture(t, { reviews: [] })
  assert.equal(result.status, 1, all)
  assert.match(all, /contract claim IDs 與 receipt review IDs 不相等/)
})

test('mutation：receipt 漏一個 independent claim 必紅', (t) => {
  const { result, all } = makeFixture(t, { reviews: approvedReviews().slice(0, 2) })
  assert.equal(result.status, 1, all)
  assert.match(all, /receipt review IDs 不相等/)
})

test('mutation：receipt 自承 blocked 或 open finding 時必紅', (t) => {
  const blocked = approvedReviews()
  blocked[0] = { ...blocked[0], status: 'blocked', note: '本人尚未確認' }
  const { result, all } = makeFixture(t, {
    reviews: blocked,
    openFindings: ['長廣是否已買回仍未確認'],
  })
  assert.equal(result.status, 1, all)
  assert.match(all, /只有 approved 可放行/)
  assert.match(all, /自承仍有 open_findings/)
})

test('mutation：contract kind/state 不是 closed enum 時必紅', (t) => {
  const { result, all } = makeFixture(t, {
    mutateContract: (contract) => {
      contract.claims[0].kind = 'banana'
      contract.claims[1].state = 'done'
      return contract
    },
  })
  assert.equal(result.status, 1, all)
  assert.match(all, /不在 closed enum/)
})

test('mutation：缺 independent contract 時 names-only prose 與舊 receipt 都不得過', (t) => {
  const { result, all } = makeFixture(t, { writeContract: false })
  assert.equal(result.status, 1, all)
  assert.match(all, /缺 holdings-disclosure-contract\.json/)
})

test('空 claims 只有具名 no_disclosures 且 surface 真空時可綠；null 自宣告必紅', (t) => {
  const body = '本集沒有任何持倉揭露。'
  const good = makeFixture(t, { body, claims: [], reviews: [] })
  assert.equal(good.result.status, 0, good.all)

  const bad = makeFixture(t, { body, claims: [], reviews: [], noDisclosures: null })
  assert.equal(bad.result.status, 1, bad.all)
  assert.match(bad.all, /contract\.no_disclosures 必須是 object/)
})

test('重名 universe 未以代號消歧時 fail closed；明列代號後可綠', (t) => {
  const evidence = [
    { stock_id: '1716', name: '永信' },
    { stock_id: '3705', name: '永信' },
  ]
  const claim = {
    claim_id: 'EP99-H01', issuer_code: '3705', issuer_name: '永信', instrument_code: null,
    kind: 'equity', state: 'holding', source_refs: ['host-confirmed fixture'], surface_quote: '永信目前仍持有。',
  }
  const ambiguous = makeFixture(t, {
    body: '<!-- holdings:claim EP99-H01 -->\n永信目前仍持有。',
    claims: [claim],
    reviews: approvedReviews([claim]),
    evidence,
  })
  assert.equal(ambiguous.result.status, 1, ambiguous.all)
  assert.match(ambiguous.all, /對應多個代號/)

  const resolvedClaim = { ...claim, surface_quote: '永信 3705 目前仍持有。' }
  const resolved = makeFixture(t, {
    body: '<!-- holdings:claim EP99-H01 -->\n永信 3705 目前仍持有。',
    claims: [resolvedClaim],
    reviews: approvedReviews([resolvedClaim]),
    evidence,
  })
  assert.equal(resolved.result.status, 0, resolved.all)
})

test('錄後 mutation：已有 recording binding 與 transcript、缺 reconciliation 時必紅', (t) => {
  const { result, all } = makeFixture(t, { postRecord: { writeReconciliation: false } })
  assert.equal(result.status, 1, all)
  assert.match(all, /缺 holdings-reconciliation\.json/)
})

test('錄後 mutation：任一 claim 標 unclear 或漏列時必紅', (t) => {
  const unclearReviews = reconciledReviews({ 'EP99-H02': 'unclear' })
  const unclear = makeFixture(t, { postRecord: { reconciliationReviews: unclearReviews } })
  assert.equal(unclear.result.status, 1, unclear.all)
  assert.match(unclear.all, /relation=unclear/)

  const missing = makeFixture(t, { postRecord: { reconciliationReviews: reconciledReviews().slice(0, 2) } })
  assert.equal(missing.result.status, 1, missing.all)
  assert.match(missing.all, /contract claim IDs 與 reconciliation review IDs 不相等/)
})

test('錄後正確 fixture：changed 有 current quote、audio anchor、owner resolution 時可綠', (t) => {
  const { result, all } = makeFixture(t, { postRecord: {} })
  assert.equal(result.status, 0, all)
  assert.match(all, /錄後 reconciliation（若適用）已解決/)
})
