#!/usr/bin/env node
// 正常週三／五接班：在 post-close 的 producer lock 內執行；不改前集發布事實。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadEpisodeContract } from './lib/episode-contract.mjs'
import { rolloverEpisodeRegistry } from './rollover-episode-registry.mjs'

function dateValue(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value ?? '')) throw new Error('today 必須是 YYYY-MM-DD')
  const date = new Date(`${value}T12:00:00Z`)
  if (!Number.isFinite(date.valueOf()) || date.toISOString().slice(0, 10) !== value) throw new Error('無效日期')
  return date
}
function plus(value, days) {
  const date = dateValue(value)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}
export function ensureProductionEpisode({ podcastDir, today, write = false }) {
  const root = path.resolve(podcastDir)
  const day = dateValue(today).getUTCDay()
  if (![2, 3, 4, 5].includes(day)) return { status: 'NOT_PRODUCTION_DAY', today }
  const targetDate = [2, 4].includes(day) ? plus(today, 1) : today
  const registryPath = path.join(root, 'episode-registry.json')
  const registry = JSON.parse(fs.readFileSync(registryPath, 'utf8'))
  const current = loadEpisodeContract({ podcastDir: root, episodeArg: 'auto' })
  if (current.episode < 54) return { status: 'LEGACY_EXPLICIT_ROLLOVER', episode: current.episodeArg }
  if (current.registry.air_date === targetDate) return { status: 'CURRENT', episode: current.episodeArg, air_date: targetDate }
  if (current.registry.air_date > targetDate) throw new Error(`active 在目標日之後；不倒退：${current.episodeArg}`)
  // 舊集與當天先完整製作；例外改期與跳週不可被常規輪替猜掉。
  const nextSlot = current.slotType === 'wed' ? 'fri' : 'wed'
  let expected = plus(current.registry.air_date, 1)
  while (dateValue(expected).getUTCDay() !== (nextSlot === 'wed' ? 3 : 5)) expected = plus(expected, 1)
  if (expected !== targetDate) throw new Error(`非緊接的正常時段：預期 ${expected}，目標 ${targetDate}；需核對停播或漏集`)
  const previous = Object.entries(registry.episodes)
    .filter(([, entry]) => entry.status === 'published')
    .sort((a, b) => b[1].episode - a[1].episode)[0]?.[0]
  if (!previous) throw new Error('尚無已發布集，不推測發布狀態')
  const target = `ep${current.episode + 1}`
  // 未登記的同名目錄可能是人已開始寫作，不能靜默接管。
  if (fs.existsSync(path.join(root, target))) throw new Error(`${target} 已有未登記目錄；需先核對其集數與日期`)
  const result = rolloverEpisodeRegistry({
    podcastDir: root, episodeRegistryPath: registryPath,
    episodeTypesPath: path.join(root, 'tools', 'episode-types.json'),
    target, airDate: targetDate, slot: nextSlot, previousPublished: previous, dryRun: !write,
  })
  return {
    status: write ? (['published', 'cancelled'].includes(current.registry.status) ? 'INITIALIZED' : 'INITIALIZED_PREVIOUS_UNFINISHED') : 'WOULD_INITIALIZE', episode: result.episodeArg,
    air_date: result.registry.air_date, previous_published_episode: previous,
    previous_episode: current.episodeArg, previous_status_preserved: current.registry.status,
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2)
    if (args.some((a, i) => a.startsWith('--') && !['--check', '--write', '--today', '--podcast-dir'].includes(a))) throw new Error('未知參數')
    const value = (flag) => args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined
    if (args.includes('--write') === args.includes('--check')) throw new Error('請選 --check 或 --write')
    console.log(JSON.stringify(ensureProductionEpisode({
      podcastDir: value('--podcast-dir') ?? path.resolve(import.meta.dirname, '..'),
      today: value('--today'), write: args.includes('--write'),
    }), null, 2))
  } catch (error) { console.error(`EPISODE_INITIALIZATION_BLOCKED ${error.message}`); process.exitCode = 2 }
}
