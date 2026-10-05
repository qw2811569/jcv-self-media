#!/usr/bin/env node
// Fetch only the TWSE holidaySchedule raw bytes for the current Friday cohort.
// This is source preparation, not a STOCK/CASH decision or a calendar ruling.
import fs from 'node:fs'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { q1TrialEpisode } from './lib/q1-rule-trial.mjs'
import { inspectResearchMainlineJob } from './lib/research-mainline-job.mjs'
import { parseResearchMainlineTradingCalendar, researchMainlineWeekday, RESEARCH_MAINLINE_V2_CALENDAR_CONTRACT } from './lib/research-mainline-strategy.mjs'
import { notifyLaneResult } from './lib/production-notify.mjs'

const ROOT = path.resolve(import.meta.dirname, '..')
const SOURCE = RESEARCH_MAINLINE_V2_CALENDAR_CONTRACT.source
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
function taipei(now) {
  const values = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Taipei',
    year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(now).filter(part => part.type !== 'literal').map(part => [part.type, part.value]))
  return { date: `${values.year}-${values.month}-${values.day}`, weekday: values.weekday,
    minute: Number(values.hour) * 60 + Number(values.minute) }
}

function nextDate(value) {
  const date = new Date(`${value}T00:00:00Z`)
  if (!Number.isFinite(date.getTime())) throw Error(`invalid date: ${value}`)
  date.setUTCDate(date.getUTCDate() + 1)
  return date.toISOString().slice(0, 10)
}

function safeFile(root, relative) {
  if (typeof relative !== 'string' || path.isAbsolute(relative) || relative.split('/').includes('..')) throw Error('calendar path escaped podcast root')
  let current = root
  for (const part of relative.split('/')) {
    current = path.join(current, part)
    if (fs.existsSync(current) && fs.lstatSync(current).isSymbolicLink()) throw Error(`calendar path is symlink: ${relative}`)
  }
  return current
}

function inspectBytes(bytes, selectionDate) {
  if (!bytes.length || bytes.length > 256_000) throw Error(`TWSE calendar bytes out of bounds: ${bytes.length}`)
  const calendar = parseResearchMainlineTradingCalendar(bytes)
  if (calendar.year !== Number(selectionDate.slice(0, 4))) throw Error(`TWSE calendar year ${calendar.year} != selection year ${selectionDate.slice(0, 4)}`)
  return { sha256: sha(bytes), bytes: bytes.length, year: calendar.year }
}

function registryStillTargets(root, episode, selectionDate) {
  try {
    const registry = JSON.parse(fs.readFileSync(safeFile(root, 'episode-registry.json'), 'utf8'))
    const row = registry.episodes?.[episode]
    return registry.active_episode === episode && row?.slot_type === 'fri' && row.air_date === selectionDate
  } catch { return false }
}

export async function prepareResearchMainlineCalendar({ podcastDir = ROOT, episode = null, now = new Date(), write = false,
  request = globalThis.fetch } = {}) {
  const local = taipei(now)
  // Fetch source bytes after Thursday close if the exact Friday episode exists.
  // Selection, model calls and issuance remain Friday-only in the writer.
  const earlySourceWindow = local.weekday === 'Thu' && local.minute >= 19 * 60
  const fridaySourceWindow = local.weekday === 'Fri' && local.minute >= 16 * 60 + 30
  if (!earlySourceWindow && !fridaySourceWindow) return { status: 'NOT_DUE' }
  const root = fs.realpathSync(podcastDir)
  let registry
  try { registry = JSON.parse(fs.readFileSync(safeFile(root, 'episode-registry.json'), 'utf8')) }
  catch (error) { return { status: 'INPUT_BLOCKED', episode, error: `registry unavailable: ${error.message}` } }
  const target = episode ?? registry.active_episode
  const row = registry.episodes?.[target]
  let friday = false
  try { friday = researchMainlineWeekday(row?.air_date) === 'Fri' } catch {}
  // Trial calendar authority comes from the Friday registry and official raw
  // schedule, never the research index, policy lineage or journal.
  const gate = q1TrialEpisode(target)
    ? (friday && row?.slot_type === 'fri' && /^\d{4}-\d{2}-\d{2}$/u.test(row.air_date ?? '')
      ? { episode: target, context: { v2: true, row, paths: { calendar: `${target}/research-mainline-trading-calendar-${row.air_date}.json` } } }
      : { episode: target, blockers: [{ message: 'trial Friday registry missing or invalid' }] })
    : inspectResearchMainlineJob({ podcastDir: root, episode, now })
  if (['ALREADY_ISSUED', 'ALREADY_TERMINAL'].includes(gate.status)) return { status: 'NOT_APPLICABLE', episode: gate.episode, reason: gate.status }
  const ctx = gate.context
  if (!ctx) return { status: 'INPUT_BLOCKED', episode: gate.episode, errors: gate.blockers }
  if (!ctx.v2) return { status: 'NOT_APPLICABLE', episode: gate.episode, reason: 'v1 does not pin calendar' }
  const relative = ctx.paths.calendar
  const file = safeFile(root, relative)
  const base = { episode: gate.episode, selection_date: ctx.row.air_date, path: relative, source: SOURCE }
  if (!registryStillTargets(root, gate.episode, ctx.row.air_date)) return { ...base, status: 'INPUT_BLOCKED', error: 'registry active episode or Friday date changed' }
  if (fs.existsSync(file)) {
    try { return { ...base, status: 'READY', ...inspectBytes(fs.readFileSync(file), ctx.row.air_date), source_state: 'existing' } }
    catch (error) { return { ...base, status: 'SOURCE_INVALID', error: error.message } }
  }
  if (local.date !== ctx.row.air_date
    && !(earlySourceWindow && nextDate(local.date) === ctx.row.air_date)) {
    return { ...base, status: 'INPUT_BLOCKED', error: 'registry Friday is neither today nor the exact next day; refusing stale episode calendar' }
  }
  if (!write) return { ...base, status: 'MISSING' }
  if (typeof request !== 'function') return { ...base, status: 'SOURCE_UNAVAILABLE', error: 'fetch unavailable' }
  let bytes, proof
  try {
    const response = await request(SOURCE, { redirect: 'error', signal: AbortSignal.timeout(15_000) })
    if (!response.ok) throw Error(`TWSE HTTP ${response.status}`)
    if (!/\bapplication\/json\b/iu.test(response.headers?.get('content-type') ?? '')) throw Error('TWSE content-type is not application/json')
    bytes = Buffer.from(await response.arrayBuffer())
    proof = inspectBytes(bytes, ctx.row.air_date)
  } catch (error) { return { ...base, status: 'SOURCE_UNAVAILABLE', error: error.message } }
  if (!registryStillTargets(root, gate.episode, ctx.row.air_date)) {
    return { ...base, status: 'SOURCE_RACE_BLOCKED', error: 'registry active episode or Friday date changed during fetch' }
  }
  const temp = `${file}.${randomUUID()}.tmp`
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    safeFile(root, relative) // reject a symlink introduced while creating the exact episode directory
    fs.writeFileSync(temp, bytes, { flag: 'wx' })
    fs.linkSync(temp, file) // create-only: a concurrent writer cannot be overwritten
    const actual = fs.readFileSync(file)
    if (!actual.equals(bytes)) throw Error('calendar readback bytes differ')
    return { ...base, status: 'WRITTEN', ...proof, source_state: 'official_fetch' }
  } catch (error) {
    if (error.code === 'EEXIST') {
      try {
        const existing = fs.readFileSync(file)
        if (existing.equals(bytes)) return { ...base, status: 'READY', ...proof, source_state: 'concurrent_identical' }
      } catch {}
    }
    return { ...base, status: 'SOURCE_RACE_BLOCKED', error: error.message }
  } finally {
    try { fs.unlinkSync(temp) } catch (error) { if (error.code !== 'ENOENT') throw error }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2)
    const write = args.includes('--write')
    if (args.some(arg => !['--write', '--check'].includes(arg)) || (write && args.includes('--check'))) throw Error('usage: prepare-research-mainline-calendar.mjs --check | --write')
    const result = await prepareResearchMainlineCalendar({ write })
    console.log(JSON.stringify(result))
    if (!['READY', 'WRITTEN', 'NOT_DUE', 'NOT_APPLICABLE'].includes(result.status)) {
      if (write) {
        const notified = await notifyLaneResult({ podcastDir: ROOT, lane: 'calendar',
          result: { episode: result.episode ?? null, status: result.status,
            error: `TWSE 休市表 ${result.status}：${result.error ?? result.errors?.map(x => x.message).join('；') ?? result.path ?? '原因未提供'}`,
            next_action: 'Code 查當集官方日曆來源與原檔；不能猜交易日，也不能把缺日曆當成主動 CASH。' },
          episodeHint: result.episode ?? null })
        console.log(JSON.stringify({ lane: 'mainline-calendar-notify', ...notified }))
      }
      process.exitCode = 1
    }
  } catch (error) {
    console.error(`MAINLINE_CALENDAR_BLOCKED ${error.message}`)
    if (process.argv.includes('--write')) {
      try {
        const notified = await notifyLaneResult({ podcastDir: ROOT, lane: 'calendar',
          result: { status: 'SOURCE_INVALID', error: `TWSE 休市表處理例外：${error.message}`,
            next_action: 'Code 查日曆原檔、路徑與寫入錯誤；不得推定交易日。' } })
        console.log(JSON.stringify({ lane: 'mainline-calendar-notify', ...notified }))
      } catch (notifyError) { console.error(`MAINLINE_CALENDAR_NOTIFY_FAILED ${notifyError.message}`) }
    }
    process.exitCode = 2
  }
}
