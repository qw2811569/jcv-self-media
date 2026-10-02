#!/usr/bin/env node
// 17:15 錄音資料刷新：不經 run-slot 的 canonical skip，強制重抓當日 T86。
//
// 安全界線：
//   1. collector 只寫 episode 目錄內的同檔案系統 staging；
//   2. checker 通過後仍要確認 recording_freshness 已非 fallback；
//   3. 只有完整當日 pack 才以 rename 原子取代 canonical；任何失敗保留舊檔。

// 用法：node tools/refresh-recording-market-pack.mjs [--episode auto|ep<N>]
//       [--today YYYY-MM-DD] [--podcast-dir <path>]

// --today 是可驗測試介面；launchd 不傳，production 一律取 Asia/Taipei 今天。

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

import { loadEpisodeContract } from './lib/episode-contract.mjs'

const DEFAULT_PODCAST_DIR = path.resolve(import.meta.dirname, '..')
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

class RefreshError extends Error {
  constructor(message, { phase = 'refresh', exitCode = 1 } = {}) {
    super(message)
    this.name = 'RefreshError'
    this.phase = phase
    this.exitCode = exitCode
  }
}

function sha256File(file) {
  if (!fs.existsSync(file)) return null
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}

function parseJson(file, label) {
  let source
  try {
    source = fs.readFileSync(file, 'utf8')
  } catch (error) {
    throw new RefreshError(`${label} 無法讀取：${error.message}`, { phase: 'artifact' })
  }
  try {
    return JSON.parse(source)
  } catch (error) {
    throw new RefreshError(`${label} JSON 解析失敗：${error.message}`, { phase: 'artifact' })
  }
}

function isoAddDays(iso, amount) {
  const date = new Date(`${iso}T00:00:00Z`)
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== iso) {
    throw new RefreshError(`today 不是有效 YYYY-MM-DD：${iso}`, { phase: 'date-window', exitCode: 2 })
  }
  date.setUTCDate(date.getUTCDate() + amount)
  return date.toISOString().slice(0, 10)
}

function weekday(iso) {
  const names = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
  const date = new Date(`${iso}T12:00:00+08:00`)
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== iso) {
    throw new RefreshError(`today 不是有效 YYYY-MM-DD：${iso}`, { phase: 'date-window', exitCode: 2 })
  }
  return names[date.getUTCDay()]
}

export function mondayOf(iso) {
  const day = new Date(`${iso}T00:00:00Z`)
  if (Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== iso) {
    throw new RefreshError(`today 不是有效 YYYY-MM-DD：${iso}`, { phase: 'date-window', exitCode: 2 })
  }
  const offset = (day.getUTCDay() + 6) % 7
  return isoAddDays(iso, -offset)
}

export function taipeiToday(now = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Taipei',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)
}

function atomicWriteJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const temporary = `${file}.tmp-${process.pid}-${crypto.randomBytes(4).toString('hex')}`
  fs.writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`)
  fs.renameSync(temporary, file)
}

function commandResult(step, file, args, cwd) {
  const child = spawnSync(file, args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  })
  return {
    step,
    status: child.status,
    stdout: child.stdout ?? '',
    stderr: child.stderr ?? '',
    error: child.error ?? null,
  }
}

function assertCommandPassed(result, phase) {
  if (!result || result.error || result.status !== 0) {
    const cause = result?.error?.message
      ?? String(result?.stderr || result?.stdout || `exit ${result?.status ?? 'null'}`).trim().split('\n').slice(-4).join(' | ')
    throw new RefreshError(`${phase} 失敗：${cause || `exit ${result?.status ?? 'null'}`}`, { phase })
  }
}

function validateFreshPack(pack, { episode, today }) {
  if (pack?.schema_version !== 'market-pack/v1') {
    throw new RefreshError(`refresh draft schema_version 不是 market-pack/v1`, { phase: 'freshness' })
  }
  if (pack.episode !== episode) {
    throw new RefreshError(`refresh draft episode=${pack.episode}，預期 ${episode}`, { phase: 'freshness' })
  }
  const freshness = pack.extensions?.recording_freshness
  if (!freshness || typeof freshness !== 'object' || Array.isArray(freshness)) {
    throw new RefreshError('refresh draft 缺 extensions.recording_freshness', { phase: 'freshness' })
  }
  if (freshness.is_fallback === true) {
    throw new RefreshError(
      `17:15 T86 仍未齊；保留既有 canonical（price_as_of=${freshness.price_as_of ?? '未知'}、institutional_as_of=${freshness.institutional_as_of ?? '未知'}）`,
      { phase: 't86-not-ready', exitCode: 3 },
    )
  }
  if (freshness.is_fallback !== false) {
    throw new RefreshError('recording_freshness.is_fallback 必須是 false 才能 refresh canonical', { phase: 'freshness' })
  }
  if (
    pack.as_of !== today
    || freshness.price_as_of !== today
    || freshness.institutional_as_of !== today
  ) {
    throw new RefreshError(
      `refresh 只接受完整當日資料：today=${today}、as_of=${pack.as_of}、price_as_of=${freshness.price_as_of}、institutional_as_of=${freshness.institutional_as_of}`,
      { phase: 'freshness' },
    )
  }
}

function writeWitness({ podcastDir, runId, startedAt, status, phase, exitCode, message, episodeArg, today, canonicalPath, beforeSha, afterSha }) {
  const root = path.join(podcastDir, '.tmp', 'recording-refresh')
  const witness = {
    schema_version: 'recording-market-pack-refresh-witness/v1',
    run_id: runId,
    started_at: startedAt,
    updated_at: new Date().toISOString(),
    status,
    phase,
    exit_code: exitCode,
    episode: episodeArg,
    target_date: today,
    canonical_path: path.relative(podcastDir, canonicalPath),
    canonical_sha256_before: beforeSha,
    canonical_sha256_after: afterSha,
    canonical_preserved: exitCode === 0 ? null : beforeSha === afterSha,
    message,
  }
  atomicWriteJson(path.join(root, 'runs', `${runId}.json`), witness)
  atomicWriteJson(path.join(root, 'latest.json'), witness)
  return witness
}

/**
 * 強制刷新錄音 pack。execute 是唯一副作用 seam，測試可替換而不碰網路。
 */
export function runRecordingMarketPackRefresh({
  podcastDir = DEFAULT_PODCAST_DIR,
  episodeArg = 'auto',
  today = taipeiToday(),
  nodePath = process.execPath,
  execute = ({ step, file, args, cwd }) => commandResult(step, file, args, cwd),
  loadContract = loadEpisodeContract,
  startedAt = new Date().toISOString(),
} = {}) {
  if (!ISO_DATE.test(today)) {
    throw new RefreshError(`today 必須是 YYYY-MM-DD：${today}`, { phase: 'date-window', exitCode: 2 })
  }
  const absolutePodcastDir = path.resolve(podcastDir)
  const contract = loadContract({ podcastDir: absolutePodcastDir, episodeArg })
  const actualWeekday = weekday(today)
  if (!['wed', 'fri'].includes(actualWeekday)) {
    throw new RefreshError(`refresh 只允許 Wed/Fri，${today} 是 ${actualWeekday}`, { phase: 'calendar', exitCode: 2 })
  }
  if (contract.slotType !== actualWeekday || contract.registry?.air_date !== today) {
    throw new RefreshError(
      `active episode 與刷新日不一致：${contract.episodeArg} slot=${contract.slotType} air_date=${contract.registry?.air_date}，today=${today}(${actualWeekday})`,
      { phase: 'episode-contract', exitCode: 2 },
    )
  }

  const episodeDir = path.join(absolutePodcastDir, contract.episodeArg)
  fs.mkdirSync(episodeDir, { recursive: true })
  const canonicalPath = path.join(episodeDir, 'recording-market-pack.json')
  const beforeSha = sha256File(canonicalPath)
  const runId = `${startedAt.replaceAll(/[^0-9A-Za-z]/g, '')}-${process.pid}-${crypto.randomBytes(3).toString('hex')}`
  // EP53+ 的 pack 由 raw-first producer 單獨持有。舊 17:15 排程不能在
  // Cowork 16:30 讀取 brief 後換掉來源；連尚未交接時也不啟動第二個 writer。
  if (contract.episode >= 53) {
    const witness = writeWitness({
      podcastDir: absolutePodcastDir, runId, startedAt,
      status: 'SKIPPED_RAW_FIRST_OWNER', phase: 'producer-ownership', exitCode: 0,
      message: `${contract.episodeArg} 由 post-close-trigger raw-first 收料及重試；舊 refresh 未抓料、未改 canonical`,
      episodeArg: contract.episodeArg, today, canonicalPath,
      beforeSha, afterSha: beforeSha,
    })
    return { exitCode: 0, witness }
  }
  const stageDir = fs.mkdtempSync(path.join(episodeDir, '.recording-refresh-'))
  const draftPath = path.join(stageDir, 'recording-market-pack.draft.json')
  const collector = path.join(absolutePodcastDir, 'tools', 'collect-market-pack.mjs')
  const checker = path.join(absolutePodcastDir, 'tools', 'check-market-pack.mjs')
  let witness

  try {
    const collectArgs = [
      collector,
      '--episode', contract.episodeArg,
      '--week', mondayOf(today),
      '--recording',
      '--out', stageDir,
    ]
    const collect = execute({
      step: 'collect-recording-market-pack-refresh',
      file: nodePath,
      args: collectArgs,
      cwd: absolutePodcastDir,
    })
    assertCommandPassed(collect, 'collect')
    if (!fs.existsSync(draftPath)) {
      throw new RefreshError('collector exit 0 但 staging draft 不存在', { phase: 'collect' })
    }

    const checkArgs = [checker, '--pack', draftPath, '--profile', 'recording']
    const check = execute({
      step: 'check-recording-market-pack-refresh',
      file: nodePath,
      args: checkArgs,
      cwd: absolutePodcastDir,
    })
    assertCommandPassed(check, 'check')

    const pack = parseJson(draftPath, 'refresh draft')
    validateFreshPack(pack, { episode: contract.episode, today })

    // stageDir 位於 episodeDir；rename 因此同檔案系統且原子取代舊 canonical。
    fs.renameSync(draftPath, canonicalPath)
    const afterSha = sha256File(canonicalPath)
    witness = writeWitness({
      podcastDir: absolutePodcastDir,
      runId,
      startedAt,
      status: 'REFRESHED',
      phase: 'complete',
      exitCode: 0,
      message: `${contract.episodeArg} recording-market-pack 已刷新為 ${today} 完整價格＋法人資料`,
      episodeArg: contract.episodeArg,
      today,
      canonicalPath,
      beforeSha,
      afterSha,
    })
    return { exitCode: 0, witness, collectArgs, checkArgs }
  } catch (error) {
    const failure = error instanceof RefreshError
      ? error
      : new RefreshError(error.message ?? String(error), { phase: 'refresh' })
    const afterSha = sha256File(canonicalPath)
    const preserved = beforeSha === afterSha
    const exitCode = preserved ? failure.exitCode : 1
    const message = preserved
      ? failure.message
      : `${failure.message}；CRITICAL：失敗路徑 canonical hash 改變`
    witness = writeWitness({
      podcastDir: absolutePodcastDir,
      runId,
      startedAt,
      status: exitCode === 3 ? 'T86_NOT_READY' : 'BLOCKED',
      phase: failure.phase,
      exitCode,
      message,
      episodeArg: contract.episodeArg,
      today,
      canonicalPath,
      beforeSha,
      afterSha,
    })
    return { exitCode, witness, error: failure }
  } finally {
    fs.rmSync(stageDir, { recursive: true, force: true })
  }
}

function cliOptions(argv) {
  const options = { episodeArg: 'auto' }
  const values = {
    '--episode': 'episodeArg',
    '--today': 'today',
    '--podcast-dir': 'podcastDir',
  }
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index]
    if (token === '--help' || token === '-h') return { help: true }
    const key = values[token]
    if (!key) throw new RefreshError(`未知參數：${token}`, { phase: 'cli', exitCode: 2 })
    const value = argv[index + 1]
    if (!value || value.startsWith('--')) throw new RefreshError(`${token} 缺值`, { phase: 'cli', exitCode: 2 })
    options[key] = value
    index += 1
  }
  return options
}

export function main(argv = process.argv.slice(2)) {
  try {
    const options = cliOptions(argv)
    if (options.help) {
      console.log('用法：node tools/refresh-recording-market-pack.mjs [--episode auto|ep<N>] [--today YYYY-MM-DD] [--podcast-dir <path>]')
      return 0
    }
    const result = runRecordingMarketPackRefresh(options)
    const stream = result.exitCode === 0 ? process.stdout : process.stderr
    stream.write(`${result.witness.status} ${result.witness.episode} ${result.witness.target_date}: ${result.witness.message}\n`)
    return result.exitCode
  } catch (error) {
    const exitCode = error instanceof RefreshError ? error.exitCode : 1
    process.stderr.write(`BLOCKED recording refresh: ${error.message}\n`)
    return exitCode
  }
}

const thisFile = fileURLToPath(import.meta.url)
if (process.argv[1] && path.resolve(process.argv[1]) === thisFile) {
  process.exitCode = main()
}
