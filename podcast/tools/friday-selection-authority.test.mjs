import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import {
  loadVerifiedProcessTerminal,
  requireFridayResearchAuthority,
  resolveResearchMainlineEntry,
} from './lib/friday-selection-authority.mjs'

const policy = { effective_from: { episode: 'ep52' } }
test('EP56 missing issuance blocks instead of restoring retired Q1', () => {
  assert.throws(() => requireFridayResearchAuthority({ episode: 'ep56', policy }), /禁止退回 scanner Q1/)
})
test('missing policy cannot silently allow current legacy selection', () => {
  assert.throws(() => requireFridayResearchAuthority({ episode: 'ep56' }), /未發行不等於已驗證空手/)
})
test('historical EP50 stays on historical contract', () => {
  assert.doesNotThrow(() => requireFridayResearchAuthority({ episode: 'ep50', policy }))
})
test('cutover EP52 requires issuance as well', () => {
  assert.throws(() => requireFridayResearchAuthority({ episode: 'ep52', policy }), /缺正式/)
})
test('present authority proceeds to existing exact SHA and selection validation', () => {
  assert.doesNotThrow(() => requireFridayResearchAuthority({ episode: 'ep56', policy, activeResearchEntry: { issuance_ref: { path: 'ep56/issuance.json', sha256: 'fixture' } } }))
})
test('null issuance is not a verified zero-selection issuance', () => {
  assert.throws(() => requireFridayResearchAuthority({ episode: 'ep56', policy, activeResearchEntry: { issuance_ref: null } }), /缺正式/)
})

// ---- 無 issuance 的 process terminal：只有 gate 自己從 index 路徑回讀、驗過 bytes 的 settlement 才放行 ----
const sha256 = (raw) => createHash('sha256').update(raw).digest('hex')
function settlementDoc(overrides = {}) {
  return {
    contract_version: 'research-mainline-shadow-settlement-v1',
    strategy_id: 'research-mainline-shadow-v1',
    episode: 'ep56',
    cohort_kind: 'WEEKLY',
    sequence: 3,
    settled_at: '2026-09-19T09:10:00.000Z',
    issuance_ref: null,
    price_evidence_ref: null,
    status: 'MISSED_ISSUANCE',
    window: null,
    results: [],
    reason: '2026-09-18(Fri) 未執行 research-mainline 發行 lane；2026-09-19(Sat) 登記漏發，不補造 issuance。',
    source_refs: [],
    ...overrides,
  }
}
function processFixture(t, { settlement = settlementDoc(), entryOverrides = {}, writeIssuanceFile = false } = {}) {
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'friday-process-terminal-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  fs.mkdirSync(path.join(podcastDir, 'ep56'), { recursive: true })
  const raw = `${JSON.stringify(settlement, null, 2)}\n`
  fs.writeFileSync(path.join(podcastDir, 'ep56/research-mainline-shadow-settlement.json'), raw)
  if (writeIssuanceFile) fs.writeFileSync(path.join(podcastDir, 'ep56/research-mainline-shadow-issuance.json'), '{}\n')
  const entry = {
    episode: 'ep56',
    cohort_kind: 'WEEKLY',
    sequence: 3,
    selection_date: '2026-09-18',
    issuance_ref: null,
    settlement_ref: { path: 'ep56/research-mainline-shadow-settlement.json', sha256: sha256(raw) },
    ...entryOverrides,
  }
  return { podcastDir, entry }
}

test('index 已登記且 bytes 相符的 MISSED_ISSUANCE settlement：回讀成功並放行為 process_settlement 模式', (t) => {
  const { podcastDir, entry } = processFixture(t)
  const verified = loadVerifiedProcessTerminal({ podcastDir, episode: 'ep56', entry })
  assert.deepEqual(verified.ref, entry.settlement_ref)
  assert.equal(verified.settlement.status, 'MISSED_ISSUANCE')
  const result = requireFridayResearchAuthority({ episode: 'ep56', policy, activeResearchEntry: entry, verifiedProcessSettlement: verified })
  assert.equal(result.mode, 'process_settlement')
  assert.equal(result.status, 'MISSED_ISSUANCE')
  assert.deepEqual(result.ref, entry.settlement_ref)
})

test('EP58 假造截止前 MISSED／無 writer VOID 不能解鎖研究主線', (t) => {
  const settlement = settlementDoc({ episode: 'ep58', settled_at: '2026-09-25T12:00:00+08:00' })
  const { podcastDir, entry } = processFixture(t, {
    settlement, entryOverrides: { episode: 'ep58', selection_date: '2026-09-25' },
  })
  fs.mkdirSync(path.join(podcastDir, 'ep58'))
  const target = path.join(podcastDir, 'ep58/research-mainline-shadow-settlement.json')
  fs.copyFileSync(path.join(podcastDir, 'ep56/research-mainline-shadow-settlement.json'), target)
  fs.writeFileSync(path.join(podcastDir, 'episode-registry.json'), `${JSON.stringify({ episodes: {
    ep58: { air_date: '2026-09-25', slot_type: 'fri' },
  } })}\n`)
  entry.settlement_ref.path = 'ep58/research-mainline-shadow-settlement.json'
  assert.throws(() => loadVerifiedProcessTerminal({ podcastDir, episode: 'ep58', entry }), /未到當集截止|倒填/u)
  fs.writeFileSync(path.join(podcastDir, 'episode-registry.json'), `${JSON.stringify({ episodes: {
    ep58: { air_date: '2026-09-24', slot_type: 'fri' },
  } })}\n`)
  assert.throws(() => loadVerifiedProcessTerminal({ podcastDir, episode: 'ep58', entry }), /air_date 與 index selection_date/u)
  fs.writeFileSync(path.join(podcastDir, 'episode-registry.json'), `${JSON.stringify({ episodes: {
    ep58: { air_date: '2026-09-25', slot_type: 'fri' },
  } })}\n`)
  const voidDoc = { ...settlement, status: 'VOID_SOURCE' }
  const voidRaw = `${JSON.stringify(voidDoc, null, 2)}\n`
  fs.writeFileSync(target, voidRaw)
  entry.settlement_ref.sha256 = sha256(voidRaw)
  assert.throws(() => loadVerifiedProcessTerminal({ podcastDir, episode: 'ep58', entry }), /尚無具來源證據的 writer/u)
})
test('有 issuance 仍走 issuance 模式；cutover 前是 legacy', () => {
  const ref = { path: 'ep56/research-mainline-shadow-issuance.json', sha256: 'f'.repeat(64) }
  assert.equal(requireFridayResearchAuthority({ episode: 'ep56', policy, activeResearchEntry: { issuance_ref: ref } }).mode, 'issuance')
  assert.equal(requireFridayResearchAuthority({ episode: 'ep50', policy }).mode, 'legacy')
})
test('index entry 有 settlement 但 gate 沒回讀到 settlement 仍擋（卡面自稱漏發不算）', (t) => {
  const { entry } = processFixture(t)
  assert.throws(() => requireFridayResearchAuthority({ episode: 'ep56', policy, activeResearchEntry: entry }), /缺正式/)
})
test('cutover 前不得靠 process settlement 開 hybrid 分支', (t) => {
  const { podcastDir, entry } = processFixture(t, { settlement: settlementDoc({ episode: 'ep50' }), entryOverrides: { episode: 'ep50', selection_date: '2026-08-28' } })
  fs.mkdirSync(path.join(podcastDir, 'ep50'), { recursive: true })
  fs.copyFileSync(path.join(podcastDir, 'ep56/research-mainline-shadow-settlement.json'), path.join(podcastDir, 'ep50/research-mainline-shadow-settlement.json'))
  entry.settlement_ref = { ...entry.settlement_ref, path: 'ep50/research-mainline-shadow-settlement.json' }
  const verified = loadVerifiedProcessTerminal({ podcastDir, episode: 'ep50', entry })
  assert.equal(requireFridayResearchAuthority({ episode: 'ep50', policy, activeResearchEntry: entry, verifiedProcessSettlement: verified }).mode, 'legacy')
})
test('index 未登記、重複登記、或登記了 issuance 都不得走 process terminal', (t) => {
  assert.equal(resolveResearchMainlineEntry({ episode: 'ep56', index: { entries: [] } }), null)
  assert.throws(() => resolveResearchMainlineEntry({ episode: 'ep56', index: { entries: [{ episode: 'ep56' }, { episode: 'ep56' }] } }), /重複登記 2 筆/)
  assert.throws(() => loadVerifiedProcessTerminal({ podcastDir: os.tmpdir(), episode: 'ep56', entry: null }), /未登記於 research-mainline index/)
  const { podcastDir, entry } = processFixture(t, { entryOverrides: { issuance_ref: { path: 'ep56/research-mainline-shadow-issuance.json', sha256: 'e'.repeat(64) } } })
  assert.throws(() => loadVerifiedProcessTerminal({ podcastDir, episode: 'ep56', entry }), /已登記 issuance，不得走 process terminal/)
})
test('settlement 檔缺、SHA 漂移、偽造 SHA、null settlement_ref 都擋', (t) => {
  const missing = processFixture(t)
  fs.rmSync(path.join(missing.podcastDir, 'ep56/research-mainline-shadow-settlement.json'))
  assert.throws(() => loadVerifiedProcessTerminal({ podcastDir: missing.podcastDir, episode: 'ep56', entry: missing.entry }), /settlement_ref\.path 不存在/)

  const drift = processFixture(t)
  fs.writeFileSync(path.join(drift.podcastDir, 'ep56/research-mainline-shadow-settlement.json'), `${JSON.stringify(settlementDoc({ reason: '改過' }), null, 2)}\n`)
  assert.throws(() => loadVerifiedProcessTerminal({ podcastDir: drift.podcastDir, episode: 'ep56', entry: drift.entry }), /sha256 與 current bytes 不一致/)

  const forged = processFixture(t)
  forged.entry.settlement_ref = { ...forged.entry.settlement_ref, sha256: 'a'.repeat(64) }
  assert.throws(() => loadVerifiedProcessTerminal({ podcastDir: forged.podcastDir, episode: 'ep56', entry: forged.entry }), /sha256 與 current bytes 不一致/)

  const bare = processFixture(t, { entryOverrides: { settlement_ref: null } })
  assert.throws(() => loadVerifiedProcessTerminal({ podcastDir: bare.podcastDir, episode: 'ep56', entry: bare.entry }), /null issuance 沒有 settlement 就是未驗證漏發/)
})
test('CLOSED_CASH／CLOSED_POSITIONS 不是漏發；settlement 帶 issuance_ref 也不是', (t) => {
  for (const status of ['CLOSED_CASH', 'CLOSED_POSITIONS']) {
    const { podcastDir, entry } = processFixture(t, { settlement: settlementDoc({ status }) })
    // lib schema 先擋（這兩種 status 的 issuance_ref 不得為 null），沒有任何路徑讓它變成放行。
    assert.throws(() => loadVerifiedProcessTerminal({ podcastDir, episode: 'ep56', entry }), /issuance_ref 不得是 null|不是 process terminal/)
    assert.throws(() => requireFridayResearchAuthority({
      episode: 'ep56', policy, activeResearchEntry: entry,
      verifiedProcessSettlement: { ref: entry.settlement_ref, settlement: { ...settlementDoc(), status } },
    }), /不是 process terminal；CLOSED_CASH 是有 issuance 的主動決策/)
  }
  assert.throws(() => requireFridayResearchAuthority({
    episode: 'ep56', policy, activeResearchEntry: null,
    verifiedProcessSettlement: { ref: null, settlement: settlementDoc({ issuance_ref: { path: 'x', sha256: 'y' } }) },
  }), /settlement\.issuance_ref 必須是 null/)
})
test('settlement episode／sequence／路徑位置與 index 不一致都擋；磁碟已有 issuance 檔也擋', (t) => {
  const wrongEpisode = processFixture(t, { settlement: settlementDoc({ episode: 'ep54' }) })
  assert.throws(() => loadVerifiedProcessTerminal({ podcastDir: wrongEpisode.podcastDir, episode: 'ep56', entry: wrongEpisode.entry }), /settlement\.episode=ep54 不是 ep56/)

  const wrongSequence = processFixture(t, { settlement: settlementDoc({ sequence: 4 }) })
  assert.throws(() => loadVerifiedProcessTerminal({ podcastDir: wrongSequence.podcastDir, episode: 'ep56', entry: wrongSequence.entry }), /index=WEEKLY#3 settlement=WEEKLY#4/)

  const outside = processFixture(t)
  fs.mkdirSync(path.join(outside.podcastDir, 'ep54'), { recursive: true })
  fs.copyFileSync(path.join(outside.podcastDir, 'ep56/research-mainline-shadow-settlement.json'), path.join(outside.podcastDir, 'ep54/research-mainline-shadow-settlement.json'))
  outside.entry.settlement_ref = { ...outside.entry.settlement_ref, path: 'ep54/research-mainline-shadow-settlement.json' }
  assert.throws(() => loadVerifiedProcessTerminal({ podcastDir: outside.podcastDir, episode: 'ep56', entry: outside.entry }), /settlement_ref\.path 必須位於 ep56\//)

  const issuanceOnDisk = processFixture(t, { writeIssuanceFile: true })
  assert.throws(() => loadVerifiedProcessTerminal({ podcastDir: issuanceOnDisk.podcastDir, episode: 'ep56', entry: issuanceOnDisk.entry }), /已有 research-mainline-shadow-issuance\.json，不得登記成 MISSED_ISSUANCE/)
})
