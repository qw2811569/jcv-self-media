#!/usr/bin/env node

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { loadEpisodeContract } from './lib/episode-contract.mjs'

const WEEKDAY = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']

function fail(message) {
  throw new Error(message)
}

function weekdayForDate(isoDate, label = '日期') {
  const match = String(isoDate ?? '').match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!match) fail(`${label} 必須是 YYYY-MM-DD：${String(isoDate ?? '')}`)
  const [, year, month, day] = match
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day), 12))
  if (
    date.getUTCFullYear() !== Number(year)
    || date.getUTCMonth() !== Number(month) - 1
    || date.getUTCDate() !== Number(day)
  ) {
    fail(`${label} 不是有效日期：${isoDate}`)
  }
  return WEEKDAY[date.getUTCDay()]
}

function parseArgs(argv) {
  const parsed = {
    today: null,
    podcastDir: path.resolve(import.meta.dirname, '..'),
    episodeRegistryPath: null,
    episodeTypesPath: null,
  }
  const valueFlags = new Map([
    ['--today', 'today'],
    ['--podcast-dir', 'podcastDir'],
    ['--registry', 'episodeRegistryPath'],
    ['--episode-types', 'episodeTypesPath'],
  ])
  const seen = new Set()
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index]
    const key = valueFlags.get(flag)
    if (!key) fail(`未知參數：${flag}`)
    if (seen.has(flag)) fail(`參數不得重複：${flag}`)
    const value = argv[index + 1]
    if (!value || value.startsWith('--')) fail(`${flag} 缺值`)
    parsed[key] = value
    seen.add(flag)
    index += 1
  }
  if (!parsed.today) fail('缺必要參數 --today YYYY-MM-DD')
  parsed.podcastDir = path.resolve(parsed.podcastDir)
  if (parsed.episodeRegistryPath) parsed.episodeRegistryPath = path.resolve(parsed.episodeRegistryPath)
  if (parsed.episodeTypesPath) parsed.episodeTypesPath = path.resolve(parsed.episodeTypesPath)
  return parsed
}

export function checkActiveEpisodeDate({
  podcastDir,
  today,
  episodeRegistryPath = null,
  episodeTypesPath = null,
}) {
  const todayWeekday = weekdayForDate(today, '--today')
  const contract = loadEpisodeContract({
    podcastDir,
    episodeArg: 'auto',
    ...(episodeRegistryPath ? { episodeRegistryPath } : {}),
    ...(episodeTypesPath ? { episodeTypesPath } : {}),
  })
  const { registry } = contract

  if (registry.air_date !== today) {
    fail(
      `ACTIVE_EPISODE_DATE_MISMATCH: active=${contract.episodeArg} `
      + `air_date=${registry.air_date}，TODAY=${today}；拒絕重跑舊集`,
    )
  }
  if (registry.weekday !== todayWeekday) {
    fail(
      `ACTIVE_EPISODE_WEEKDAY_MISMATCH: active=${contract.episodeArg} `
      + `registry.weekday=${registry.weekday}，TODAY weekday=${todayWeekday}`,
    )
  }
  if (contract.type.expected_weekday !== todayWeekday && registry.exception === null) {
    fail(
      `ACTIVE_EPISODE_SLOT_MISMATCH: active=${contract.episodeArg} slot=${contract.slotType} `
      + `預期 ${contract.type.expected_weekday}，TODAY=${today}(${todayWeekday})，且沒有 exception`,
    )
  }

  return {
    episode: contract.episodeArg,
    air_date: registry.air_date,
    weekday: registry.weekday,
    slot_type: contract.slotType,
    exception: registry.exception,
  }
}

function main() {
  try {
    const args = parseArgs(process.argv.slice(2))
    const result = checkActiveEpisodeDate(args)
    process.stdout.write(
      `ACTIVE_EPISODE_DATE_OK ${result.episode} ${result.air_date}(${result.weekday}) slot=${result.slot_type}\n`,
    )
  } catch (error) {
    process.stderr.write(`BLOCK: ${error.message}\n`)
    process.exitCode = 2
  }
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  main()
}
