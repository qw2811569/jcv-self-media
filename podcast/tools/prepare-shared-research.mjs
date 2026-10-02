#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { compileSharedResearch, readContained, SHARED_RESEARCH_PATH, todayTaipei, validatePacket, writePacket } from './lib/shared-research.mjs'

export function prepareSharedResearch({ podcastDir, episode, asOf, write = false, publish = false,
  publishAuthorized = false, runner = spawnSync }) {
  const root = path.resolve(podcastDir)
  if (episode && (!/^ep[1-9]\d*$/u.test(episode) || Number(episode.slice(2)) < 55)) {
    throw new Error('SHARED_RESEARCH_LEGACY_EPISODE_PROTECTED')
  }
  const snapshot = episode ? `${episode}/cowork/shared-research.json` : SHARED_RESEARCH_PATH
  const reused = episode && fs.existsSync(path.join(root, snapshot))
  if (!reused && episode && ['brief.research.json', 'brief.writing.json', 'staged/research-pack.md']
    .some(name => fs.existsSync(path.join(root, episode, 'cowork', name)))) {
    throw new Error('SHARED_RESEARCH_CONSUMED_EPISODE_PROTECTED')
  }
  const packet = reused ? validatePacket(JSON.parse(readContained(root, snapshot)), { asOf })
    : compileSharedResearch({ podcastDir: root, asOf })
  if (reused && packet.as_of !== asOf) throw new Error('SHARED_RESEARCH_EPISODE_SNAPSHOT_DATE_MISMATCH')
  if (write) {
    writePacket(path.join(root, 'data/shared-research/versions', `${packet.source_sha}.json`), packet, { immutable: true })
    if (episode && !reused) writePacket(path.join(root, snapshot), packet, { immutable: true })
    // An old episode retry may repair its missing immutable version, but must
    // not roll the cross-product latest pointer back to an older date.
    const latest = path.join(root, SHARED_RESEARCH_PATH)
    const existing = fs.existsSync(latest) ? validatePacket(JSON.parse(readContained(root, SHARED_RESEARCH_PATH))) : null
    if (!existing || packet.as_of > existing.as_of || (!reused && packet.as_of === existing.as_of)) writePacket(latest, packet)
  }
  let course = { status: 'NOT_REQUESTED' }
  if (write) {
    const builder = path.join(root, '產業地圖/build-data.mjs')
    const latest = validatePacket(JSON.parse(readContained(root, SHARED_RESEARCH_PATH)))
    if (!fs.existsSync(builder)) course = { status: 'BUILDER_MISSING' }
    else if (latest.source_sha !== packet.source_sha) course = { status: 'NEWER_VERSION_PRESERVED' }
    else {
      const result = runner(process.execPath, [builder], { cwd: root, encoding: 'utf8', timeout: 30000 })
      course = { status: result.status === 0 && !result.error ? 'BUILT_LOCAL' : 'BUILD_PENDING',
        exit_code: result.status ?? null, error_code: result.error?.code ?? null }
      if (result.stdout) process.stdout.write(result.stdout)
    }
  }
  let publication = { status: 'NOT_REQUESTED' }
  if (publish && write) {
    // Producer only; Cowork check/writing never imports or invokes workspace code.
    const workspace = path.resolve(root, '../../..')
    const publisher = path.join(workspace, 'scripts/publish-shared-research.mjs')
    const latest = validatePacket(JSON.parse(readContained(root, SHARED_RESEARCH_PATH)))
    // Retrying a frozen episode repairs its local immutable snapshot only when
    // a newer shared edition exists. Publishing it would revert remote latest.
    if (reused && latest.source_sha !== packet.source_sha) publication = { status: 'NEWER_VERSION_PRESERVED', vm_consumer_verified: false }
    else if (!fs.existsSync(publisher)) publication = { status: 'PUBLISHER_MISSING' }
    else if (!publishAuthorized) publication = { status: 'AWAITING_UPLOAD_AUTHORIZATION', vm_consumer_verified: false }
    else {
      const result = runner(process.execPath, [publisher, '--packet', path.join(root, snapshot), '--vm'], {
        cwd: workspace, encoding: 'utf8', timeout: 60000,
      })
      // Remote storage failure cannot suppress the local recording packet.
      const receipts = String(result.stdout || '').split(/\r?\n/u).flatMap(line => {
        try { return [JSON.parse(line)] } catch { return [] }
      })
      const storage = receipts.findLast(item => item.source_sha === packet.source_sha && item.publishStatus)
      const readback = storage?.remote?.readback || storage?.readback
      const confirmed = result.status === 0 && !result.error && storage?.mode === 'vm'
        && storage.ok === true && storage.publishStatus === 'PUBLISHED_REMOTE'
        && readback?.latestPointsHere === true
      publication = { status: confirmed ? storage.publishStatus : 'PUBLISH_PENDING',
        exit_code: result.status ?? null, error_code: result.error?.code ?? null,
        storage_readback: readback || null,
        vm_consumer_verified: false }
      if (result.stdout) process.stdout.write(result.stdout)
    }
    const receipt = path.join(root, 'data/shared-research/publish-receipt.json')
    fs.mkdirSync(path.dirname(receipt), { recursive: true })
    const temporary = `${receipt}.${process.pid}.tmp`
    fs.writeFileSync(temporary, `${JSON.stringify({
      source_sha: packet.source_sha, snapshot, observed_at: new Date().toISOString(), ...publication,
    }, null, 2)}\n`, { mode: 0o600 })
    fs.renameSync(temporary, receipt)
  }
  return { status: reused ? 'FROZEN_REUSED' : write ? 'PREPARED' : 'CHECKED', packet, snapshot, course, publication }
}

function main() {
  const args = process.argv.slice(2)
  const value = flag => args.includes(flag) ? args[args.indexOf(flag) + 1] : null
  const podcastDir = path.resolve(value('--podcast-dir') || path.join(import.meta.dirname, '..'))
  const episode = value('--episode')
  let asOf = value('--as-of')
  if (episode) {
    const registry = JSON.parse(readContained(podcastDir, 'episode-registry.json'))
    const scheduledDate = registry.episodes?.[episode]?.air_date
    if (asOf && asOf !== scheduledDate) throw new Error('SHARED_RESEARCH_EPISODE_DATE_MISMATCH')
    asOf = scheduledDate
    const frozen = fs.existsSync(path.join(podcastDir, episode, 'cowork/shared-research.json'))
    if (!asOf || asOf > todayTaipei() || (asOf !== todayTaipei() && !frozen)) throw new Error('SHARED_RESEARCH_EPISODE_DATE_MISMATCH')
  }
  const approvalFile = 'data/shared-research/publication-authorization.json'
  let publishAuthorized = false
  if (fs.existsSync(path.join(podcastDir, approvalFile))) {
    const approval = JSON.parse(readContained(podcastDir, approvalFile))
    publishAuthorized = approval.enabled === true && approval.target === 'chenkuichen@34.80.207.76'
      && approval.scope === 'shared-research-projection-only'
  }
  const result = prepareSharedResearch({ podcastDir, episode, asOf, write: args.includes('--write'),
    publish: args.includes('--publish'), publishAuthorized })
  console.log(JSON.stringify({ status: result.status, source_sha: result.packet.source_sha, as_of: result.packet.as_of,
    records: result.packet.records.length, snapshot: result.snapshot, course: result.course, publication: result.publication }))
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try { main() } catch (error) { console.error(error.message); process.exitCode = 1 }
}
