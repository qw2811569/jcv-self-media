#!/usr/bin/env node

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { loadEpisodeContract } from './lib/episode-contract.mjs'

const WEEKDAY = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']

function fail(message) {
  throw new Error(message)
}

function readJson(file, label) {
  let source
  try {
    source = fs.readFileSync(file, 'utf8')
  } catch (error) {
    fail(`${label} 無法讀取：${error.message}`)
  }
  try {
    return { source, value: JSON.parse(source) }
  } catch (error) {
    fail(`${label} JSON 解析失敗：${error.message}`)
  }
}

function episodeNumber(value, label) {
  const match = String(value ?? '').match(/^ep([1-9]\d*)$/)
  if (!match) fail(`${label} 必須是 ep<N>：${String(value ?? '')}`)
  return Number(match[1])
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
    target: null,
    airDate: null,
    slot: null,
    previousPublished: null,
    exceptionFile: null,
    podcastDir: path.resolve(import.meta.dirname, '..'),
    episodeRegistryPath: null,
    episodeTypesPath: null,
    dryRun: false,
  }
  const valueFlags = new Map([
    ['--target', 'target'],
    ['--air-date', 'airDate'],
    ['--slot', 'slot'],
    ['--previous-published', 'previousPublished'],
    ['--exception-file', 'exceptionFile'],
    ['--podcast-dir', 'podcastDir'],
    ['--registry', 'episodeRegistryPath'],
    ['--episode-types', 'episodeTypesPath'],
  ])
  const seen = new Set()
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index]
    if (flag === '--dry-run') {
      if (seen.has(flag)) fail(`參數不得重複：${flag}`)
      parsed.dryRun = true
      seen.add(flag)
      continue
    }
    const key = valueFlags.get(flag)
    if (!key) fail(`未知參數：${flag}`)
    if (seen.has(flag)) fail(`參數不得重複：${flag}`)
    const value = argv[index + 1]
    if (!value || value.startsWith('--')) fail(`${flag} 缺值`)
    parsed[key] = value
    seen.add(flag)
    index += 1
  }
  for (const [flag, key] of [
    ['--target', 'target'],
    ['--air-date', 'airDate'],
    ['--slot', 'slot'],
    ['--previous-published', 'previousPublished'],
  ]) {
    if (!parsed[key]) fail(`缺必要參數 ${flag}`)
  }
  parsed.podcastDir = path.resolve(parsed.podcastDir)
  parsed.episodeRegistryPath = parsed.episodeRegistryPath
    ? path.resolve(parsed.episodeRegistryPath)
    : path.join(parsed.podcastDir, 'episode-registry.json')
  parsed.episodeTypesPath = parsed.episodeTypesPath
    ? path.resolve(parsed.episodeTypesPath)
    : path.join(parsed.podcastDir, 'tools', 'episode-types.json')
  if (parsed.exceptionFile) parsed.exceptionFile = path.resolve(parsed.exceptionFile)
  return parsed
}

function fsyncDirectory(directory) {
  const fd = fs.openSync(directory, 'r')
  try {
    fs.fsyncSync(fd)
  } finally {
    fs.closeSync(fd)
  }
}

function writeDurableExclusive(file, source, mode) {
  const fd = fs.openSync(file, 'wx', mode)
  try {
    fs.writeFileSync(fd, source, 'utf8')
    fs.fsyncSync(fd)
  } finally {
    fs.closeSync(fd)
  }
}

function loadException(exceptionFile) {
  if (!exceptionFile) return null
  const { value } = readJson(exceptionFile, '--exception-file')
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    fail('--exception-file 根節點必須是 episode exception object')
  }
  return value
}

export function rolloverEpisodeRegistry({
  podcastDir,
  episodeRegistryPath,
  episodeTypesPath,
  target,
  airDate,
  slot,
  previousPublished,
  exceptionFile = null,
  dryRun = false,
}) {
  const currentContract = loadEpisodeContract({
    podcastDir,
    episodeArg: 'auto',
    episodeRegistryPath,
    episodeTypesPath,
  })
  const registryRead = readJson(episodeRegistryPath, 'episode-registry.json')
  const registry = registryRead.value
  const targetNumber = episodeNumber(target, '--target')
  const activeNumber = episodeNumber(registry.active_episode, 'active_episode')
  const previousNumber = episodeNumber(previousPublished, '--previous-published')
  const knownNumbers = Object.keys(registry.episodes).map((key) => episodeNumber(key, `registry key ${key}`))
  const maxKnown = Math.max(...knownNumbers)
  const exception = loadException(exceptionFile)
  const weekday = weekdayForDate(airDate, '--air-date')

  if (Object.hasOwn(registry.episodes, target)) {
    fail(`拒絕覆寫：episode-registry 已存在 ${target}`)
  }
  if (activeNumber !== maxKnown) {
    fail(`active_episode=${registry.active_episode} 不是 registry 最大集 ep${maxKnown}，拒絕猜 rollover 起點`)
  }
  if (targetNumber !== activeNumber + 1) {
    fail(`拒絕跳號／倒退：active=${registry.active_episode}，target 必須是 ep${activeNumber + 1}`)
  }
  if (!Object.hasOwn(registry.episodes, previousPublished)) {
    fail(`--previous-published=${previousPublished} 不在 episode-registry`)
  }
  if (previousNumber >= targetNumber) {
    fail('--previous-published 必須早於 target episode')
  }
  if (registry.episodes[previousPublished].status === 'cancelled') {
    fail(`--previous-published=${previousPublished} 狀態是 cancelled，不可能是已發布集`)
  }
  const publishedNumbers = Object.entries(registry.episodes)
    .filter(([, entry]) => entry.status === 'published')
    .map(([key]) => episodeNumber(key, key))
  const latestPublished = publishedNumbers.length ? Math.max(...publishedNumbers) : null
  if (latestPublished !== null && previousNumber < latestPublished) {
    fail(`--previous-published=${previousPublished} 早於 registry 最新 published ep${latestPublished}`)
  }
  if (registry.episodes[previousPublished].status !== 'published' && exception === null) {
    fail(
      `--previous-published=${previousPublished} status=${registry.episodes[previousPublished].status}；`
      + 'registry 尚未證明已發布，必須先修正狀態或明示 --exception-file',
    )
  }
  if (airDate <= currentContract.registry.air_date) {
    fail(`--air-date=${airDate} 必須晚於 active air_date=${currentContract.registry.air_date}`)
  }
  if (Object.values(registry.episodes).some((entry) => entry.air_date === airDate)) {
    fail(`--air-date=${airDate} 已被既有 episode 使用`)
  }
  if (!['wed', 'fri'].includes(slot)) fail('--slot 只能是 wed 或 fri')
  const expectedNextSlot = currentContract.slotType === 'wed' ? 'fri' : 'wed'
  if (slot !== expectedNextSlot && exception === null) {
    fail(`正常輪替下一集 slot 應為 ${expectedNextSlot}；${slot} 必須明示 --exception-file`)
  }

  const nextRegistry = structuredClone(registry)
  nextRegistry.active_episode = target
  nextRegistry.episodes[target] = {
    episode: targetNumber,
    air_date: airDate,
    weekday,
    slot_type: slot,
    previous_published_episode: previousPublished,
    status: 'in_production',
    exception,
  }
  const nextSource = `${JSON.stringify(nextRegistry, null, 2)}\n`
  const registryDirectory = path.dirname(episodeRegistryPath)
  const mode = fs.statSync(episodeRegistryPath).mode & 0o777
  const temporary = path.join(
    registryDirectory,
    `.${path.basename(episodeRegistryPath)}.rollover-${process.pid}-${Date.now()}`,
  )
  let renamed = false

  try {
    writeDurableExclusive(temporary, nextSource, mode)
    const staged = loadEpisodeContract({
      podcastDir,
      episodeArg: target,
      episodeRegistryPath: temporary,
      episodeTypesPath,
    })
    if (staged.episodeArg !== target || staged.registry.air_date !== airDate || staged.slotType !== slot) {
      fail('staged loadEpisodeContract readback 與要求不一致')
    }

    if (dryRun) {
      fs.unlinkSync(temporary)
      return { ...staged, dryRun: true }
    }
    if (fs.readFileSync(episodeRegistryPath, 'utf8') !== registryRead.source) {
      fail('episode-registry 在 rollover 期間被其他程序修改；拒絕覆蓋並請重跑')
    }
    fs.renameSync(temporary, episodeRegistryPath)
    renamed = true
    fsyncDirectory(registryDirectory)

    const readback = loadEpisodeContract({
      podcastDir,
      episodeArg: 'auto',
      episodeRegistryPath,
      episodeTypesPath,
    })
    if (readback.episodeArg !== target || readback.registry.air_date !== airDate || readback.slotType !== slot) {
      fail('更新後 loadEpisodeContract readback 與要求不一致')
    }
    return { ...readback, dryRun: false }
  } catch (error) {
    if (fs.existsSync(temporary)) fs.unlinkSync(temporary)
    if (renamed) {
      const rollback = path.join(
        registryDirectory,
        `.${path.basename(episodeRegistryPath)}.rollback-${process.pid}-${Date.now()}`,
      )
      writeDurableExclusive(rollback, registryRead.source, mode)
      fs.renameSync(rollback, episodeRegistryPath)
      fsyncDirectory(registryDirectory)
    }
    throw error
  }
}

function main() {
  try {
    const args = parseArgs(process.argv.slice(2))
    const result = rolloverEpisodeRegistry(args)
    process.stdout.write(`${JSON.stringify({
      status: result.dryRun ? 'DRY_RUN_OK' : 'ROLLOVER_OK',
      active_episode: result.episodeArg,
      air_date: result.registry.air_date,
      weekday: result.registry.weekday,
      slot_type: result.slotType,
      previous_published_episode: result.registry.previous_published_episode,
      registry_sha256: result.sources.episodeRegistry.sha256,
    }, null, 2)}\n`)
  } catch (error) {
    process.stderr.write(`BLOCK: ${error.message}\n`)
    process.exitCode = 2
  }
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  main()
}
