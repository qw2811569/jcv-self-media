#!/usr/bin/env node
// Read-only pin audit; --notify only writes the existing local notification receipts.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { createHash } from 'node:crypto'
import { resolveBiaotaiSelectionPolicy } from './run-slot.mjs'
import { q1TrialEpisode, verifyQ1TrialScan } from './lib/q1-rule-trial.mjs'
import { confirmedDualMarketClosure } from './lib/market-closure.mjs'
import { researchMainlineWeekday } from './lib/research-mainline-strategy.mjs'
import { notifyLaneResult } from './lib/production-notify.mjs'
const ROOT = path.resolve(import.meta.dirname, '..')
const dateLabel = iso => `${iso}(${researchMainlineWeekday(iso)})`
export function inspectQ1TrialPin({ podcastDir = ROOT, episode = 'ep62' } = {}) {
  try {
    if (!/^ep\d+$/u.test(episode) || !q1TrialEpisode(episode)) throw Error('requires trial ep<N>')
    const root = fs.realpathSync(podcastDir)
    const registry = JSON.parse(fs.readFileSync(path.join(root, 'episode-registry.json')))
    const row = registry.episodes?.[episode]
    if (registry.active_episode !== episode || row?.slot_type !== 'fri' || researchMainlineWeekday(row.air_date) !== 'Fri') throw Error('active Friday registry missing or invalid')
    const slot = row.air_date
    const selection = confirmedDualMarketClosure(slot)?.last_complete_session ?? slot
    const dir = path.join(root, episode)
    for (const rel of ['biaotai-scan.json', 'q1-revenue/snapshot-ref.json']) {
      const file = path.join(dir, rel)
      if (fs.realpathSync(file) !== file) throw Error(`pin audit refuses symlink: ${rel}`)
    }
    const scan = JSON.parse(fs.readFileSync(path.join(dir, 'biaotai-scan.json')))
    const live = resolveBiaotaiSelectionPolicy({ podcastDir: root, episode: Number(episode.slice(2)), slotType: 'fri', lane: 'release' })
    const policyRaw = fs.readFileSync(path.join(root, live))
    const policy = JSON.parse(policyRaw)
    const digest = createHash('sha256').update(policyRaw).digest('hex')
    if (scan.metadata.selection_policy_sha256 !== digest || scan.metadata.selection_policy_version !== policy.policy_version
      || scan.selection_preflight?.source_hashes?.selection_policy !== digest || scan.selection_policy_hash !== digest
      || !isDeepStrictEqual(scan.selection_policy, policy)) throw Error('scan selection policy differs from frozen Friday live policy')
    const pointer = JSON.parse(fs.readFileSync(path.join(dir, 'q1-revenue/snapshot-ref.json')))
    const lane = verifyQ1TrialScan({ podcastDir: root, scan })
    if (!isDeepStrictEqual(pointer, lane.snapshot_ref) || lane.episode !== Number(episode.slice(2))
      || lane.selection_date !== selection || scan.metadata.selection_slot_date !== slot) throw Error('pin pointer/episode/selection identity mismatch')
    return { status: 'READY', episode, selection_date: dateLabel(selection), selection_slot: dateLabel(slot),
      snapshot_ref: pointer, coverage: lane.revenue_coverage, selection_policy: { path: live, version: policy.policy_version, sha256: digest },
      ready_scope: '週四 scan 母體的合法營收 pin 與 frozen live policy；不保證週五 company-profile-replay 母體相同或正式 release 已通過。' }
  } catch (error) {
    return { status: 'RELEASE_BLOCKED', error_code: 'Q1_REVENUE_PIN_REQUIRED', episode,
      error: `合法營收 pin 缺件或驗證失敗：${error.message}`,
      next_action: '最後交易日 23:00 前完成正式 scanner first pass；週五只可重放 pin，過截止不得補抓，整組不發。' }
  }
}
export async function checkQ1TrialPin({ podcastDir = ROOT, episode = 'ep62', watch = false, notify = false,
  now = () => new Date(), wait = ms => new Promise(resolve => setTimeout(resolve, ms)),
  inspect = inspectQ1TrialPin, notifier = notifyLaneResult } = {}) {
  if (watch) {
    const registry = JSON.parse(fs.readFileSync(path.join(podcastDir, 'episode-registry.json')))
    const row = registry.episodes?.[episode]
    if (!/^ep\d+$/u.test(episode) || !q1TrialEpisode(episode) || row?.slot_type !== 'fri'
      || researchMainlineWeekday(row.air_date) !== 'Fri') throw Error('watch requires trial Friday registry')
    const selection = confirmedDualMarketClosure(row.air_date)?.last_complete_session ?? row.air_date
    const begin = new Date(`${selection}T15:00:00+08:00`)
    const alertAt = new Date(`${selection}T22:30:00+08:00`)
    const cutoff = new Date(`${selection}T23:00:00+08:00`)
    if (now() < begin || now() >= cutoff) throw Error('watch must start on selection day 15:00–23:00 Asia/Taipei')
    // Inspect at 22:30 even if a valid pin existed when the watcher started.
    while (now() < alertAt) await wait(Math.min(60_000, alertAt - now()))
  }
  const result = inspect({ podcastDir, episode })
  if (notify && result.status !== 'READY') result.notification = await notifier({ podcastDir, lane: 'cards', result,
    now: now(), secondaries: [] }) // local macOS only; do not read secondary credentials
  return result
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2)
    const episode = args.shift()
    if (!episode || args.some(arg => !['--watch', '--notify'].includes(arg))) throw Error('usage: check-q1-trial-pin.mjs ep<N> [--watch] [--notify]')
    // Node can reset inherited SIGHUP disposition even under nohup.
    if (args.includes('--watch')) process.on('SIGHUP', () => {})
    const result = await checkQ1TrialPin({ episode, watch: args.includes('--watch'), notify: args.includes('--notify') })
    console.log(JSON.stringify(result))
    if (result.status !== 'READY') process.exitCode = 2
  } catch (error) { console.error(`Q1_PIN_CHECK_BLOCKED ${error.message}`); process.exitCode = 2 }
}
