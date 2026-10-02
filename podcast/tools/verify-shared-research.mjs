#!/usr/bin/env node
// Read real current research, exercise the actual root storage/selection code in
// an isolated local backend. No API credentials, paid model call or remote write.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { packetHash, readContained, SHARED_RESEARCH_PATH, validatePacket } from './lib/shared-research.mjs'

const root = path.resolve(import.meta.dirname, '..')
const workspace = path.resolve(root, '../../..')
const { createHybridStore } = await import(pathToFileURL(path.join(workspace, 'api/_lib/hybrid-store.js')))
const { publishSharedResearchPacket, loadSharedResearchPacket, selectSharedResearchRecords } =
  await import(pathToFileURL(path.join(workspace, 'api/_lib/shared-research.js')))
const packet = validatePacket(JSON.parse(readContained(root, SHARED_RESEARCH_PATH)))
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'shared-research-replay-'))
try {
  const store = createHybridStore({ keyspaceId: 'shared-research-test', loggerPrefix: 'shared-research-test',
    resolveStoragePolicy: () => ({ primary: 'local', shadowRead: false, shadowWrite: false }),
    localPath: key => path.join(temporary, key), vercelKey: key => key,
    authoritySource: 'local', bucketClass: 'private', promoteOnFallback: false,
  })
  const published = await publishSharedResearchPacket(packet, { store })
  assert.equal(published.publishStatus, 'LOCAL_ONLY')
  assert.equal(published.readback.latestPointsHere, true)
  const loaded = await loadSharedResearchPacket({ store })
  assert.equal(loaded.source_sha, packet.source_sha)
  const selections = ['2317', '8227'].map(code => {
    const result = selectSharedResearchRecords(loaded, { codes: [code], asOf: packet.as_of, maxChars: 6000 })
    assert.equal(result.status, 'ok')
    assert.ok(result.record_ids.some(id => id.startsWith('company:')), `${code} company research unreachable`)
    if (code === '2317') assert.ok(result.record_ids.some(id => id.startsWith('outcome:')), 'historical outcome unreachable')
    return { code, source_sha: result.source_sha, record_ids: result.record_ids, chars: result.text.length }
  })
  const past = selectSharedResearchRecords(loaded, { codes: ['2317'], asOf: '2026-09-11' })
  assert.equal(past.record_ids.length, 0)
  const budgeted = selectSharedResearchRecords(loaded, { codes: ['2317'], asOf: packet.as_of })
  assert.ok(budgeted.text.length <= 1500)
  assert.ok(budgeted.record_ids.includes('company:ai-server:2317'))
  assert.ok(budgeted.record_ids.includes('outcome:EP40-2317'))
  assert.ok(budgeted.excluded.some(item => item.id === 'selection:method'))
  const changed = structuredClone(packet)
  changed.gaps.push('ISOLATED_REPLAY_NEW_VERSION')
  changed.source_sha = packetHash(changed)
  await publishSharedResearchPacket(changed, { store })
  assert.equal((await loadSharedResearchPacket({ store })).source_sha, changed.source_sha)
  assert.equal((await loadSharedResearchPacket({ store, pinnedSha: packet.source_sha })).source_sha, packet.source_sha)
  await assert.rejects(() => loadSharedResearchPacket({ store, pinnedSha: 'a'.repeat(64) }))
  const sourcePacket = readContained(root, '產業地圖/sources/source-packet.generated.md').toString('utf8')
  const bundle = readContained(root, '產業地圖/assets/industry-data.generated.js').toString('utf8')
  assert.ok(sourcePacket.includes(packet.source_sha))
  assert.ok(sourcePacket.includes('selection:method'))
  assert.ok(bundle.includes(packet.source_sha))
  const receipt = { status: 'PASS', as_of: packet.as_of, source_sha: packet.source_sha,
    records: packet.records.length, source_files: packet.sources.length, backend: 'isolated-local-real-hybrid-store',
    live_remote_verified: false, model_called: false, real_packet_selections: selections,
    diagnostic_selection_max_chars: 6000,
    default_budget_selection: { max_chars: 1500, chars: budgeted.text.length,
      record_ids: budgeted.record_ids, excluded: budgeted.excluded },
    publication: { status: published.publishStatus, readback: published.readback },
    pinned_old_version_preserved: true, pinned_missing_blocked: true, historical_future_excluded: true,
    course_source_same_sha: true, briefing_fixture_receipt: 'shared-research-binding-2026-09-13.json',
  }
  console.log(`SHARED_RESEARCH_REPLAY ${JSON.stringify(receipt)}`)
  if (process.argv.includes('--write-receipt')) {
    const file = path.join(root, 'review/shared-research-replay-2026-09-13.json')
    fs.writeFileSync(file, `${JSON.stringify(receipt, null, 2)}\n`, { mode: 0o600 })
  }
} finally {
  // Only the exact mkdtemp-created replay directory is removed.
  fs.rmSync(temporary, { recursive: true, force: true })
}
