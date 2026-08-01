#!/usr/bin/env node

import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

import { deriveParams, parseEpisodeArg } from './lib/slot-params.mjs'
import { runSlot } from './lib/slot-runner.mjs'

export function findLedgerTail(markdown) {
  const lines = String(markdown).split(/\r?\n/)
  const sectionStart = lines.findIndex((line) => /^##\s+3\.\s+主題 Ledger/.test(line))
  if (sectionStart === -1) throw new Error('找不到 ep-planning-checklist.md §3 主題 Ledger')

  const nextHeadingOffset = lines
    .slice(sectionStart + 1)
    .findIndex((line) => /^##\s+/.test(line))
  const sectionEnd = nextHeadingOffset === -1
    ? lines.length
    : sectionStart + 1 + nextHeadingOffset
  const episodeRows = lines
    .slice(sectionStart + 1, sectionEnd)
    .filter((line) => /^\|\s*EP\d+\s*\|/.test(line))

  if (!episodeRows.length) throw new Error('ep-planning-checklist.md §3 Ledger 沒有 EP 資料列')
  return episodeRows.at(-1)
}

const ARTIFACT_SCHEMA = {
  'market-pack': 'market-pack/v1',
  'sector-board': 'sector-board/v1',
}

function draftOrCanonical(episodeDir, kind, episode) {
  if (fs.existsSync(path.join(episodeDir, `${kind}.draft.json`))) return 'draft'
  const canonical = path.join(episodeDir, `${kind}.json`)
  if (!fs.existsSync(canonical)) return 'absent'

  try {
    const envelope = JSON.parse(fs.readFileSync(canonical, 'utf8'))
    const isPipelineDryRun = envelope.extensions != null &&
      Object.hasOwn(envelope.extensions, 'pipeline_dryrun')
    if (envelope.schema_version !== ARTIFACT_SCHEMA[kind] ||
        envelope.episode !== episode ||
        isPipelineDryRun) {
      return 'absent'
    }
    return 'canonical'
  } catch {
    return 'absent'
  }
}

export function readArtifactState(podcastDir, episodeArg, gateResults = {}) {
  const episode = parseEpisodeArg(episodeArg)
  const episodeDir = path.join(podcastDir, `ep${episode}`)
  const names = fs.existsSync(episodeDir) ? fs.readdirSync(episodeDir) : []
  const hasWeeklyScorecard = names.some((name) =>
    /^weekly-scorecard-\d{4}-\d{2}-\d{2}-data\.json$/.test(name)
  )

  const has = (f) => names.includes(f)
  return {
    marketPack: draftOrCanonical(episodeDir, 'market-pack', episode),
    sectorBoard: draftOrCanonical(episodeDir, 'sector-board', episode),
    // 週五線（2026-08-01 補）。這三個沒有 draft/canonical 兩段式——
    // 產物本身就是最終型，過不過由各自的 checker 決定。
    revealDaily: has('reveal-daily.json') ? 'canonical' : 'absent',
    verdicts: !has('verdicts.computed.json')
      ? 'absent'
      : gateResults['check-scoring-population'] === 'pass' ? 'canonical' : 'draft',
    biaotaiScan: !has('biaotai-scan.json')
      ? 'absent'
      : gateResults['check-ma20-coverage'] === 'pass' ? 'canonical' : 'draft',
    weeklyScorecard: !hasWeeklyScorecard
      ? 'absent'
      : gateResults['verify-weekly-scorecard'] === 'pass'
        ? 'canonical'
        : 'draft',
  }
}

function requiredParam(params, name, step) {
  const value = params[name]
  if (!value) throw new Error(`${step} 需要 --${name}`)
  return String(value)
}

function nodeCommand(tool, ...args) {
  return { file: process.execPath, args: [`tools/${tool}`, ...args] }
}

export function buildCommands(step, params) {
  const episodeArg = `ep${parseEpisodeArg(params?.episodeArg)}`

  switch (step) {
    case 'collect-market-pack':
      return [
        nodeCommand(
          'collect-market-pack.mjs',
          '--episode', episodeArg,
          '--week', requiredParam(params, 'week', step)
        ),
      ]
    case 'collect-reveal-daily':
      return [nodeCommand('collect-reveal-daily.mjs', episodeArg, '--write')]
    case 'compute-verdicts':
      return [nodeCommand('compute-verdicts.mjs', episodeArg, '--write')]
    case 'check-scoring-population':
      return [nodeCommand('check-scoring-population.mjs', `${episodeArg}/scoring-population.json`)]
    case 'scan-biaotai':
      return [{
        file: 'python3',
        args: ['tools/scan_biaotai.py', '--episode', episodeArg,
          '--week-start', requiredParam(params, 'week', step),
          '--week-end', requiredParam(params, 'end', step),
          '--price-start', requiredParam(params, 'baseline', step)],
      }]
    case 'check-ma20-coverage':
      return [nodeCommand('check-ma20-coverage.mjs', episodeArg)]
    case 'check-market-pack':
      return [
        nodeCommand('check-market-pack.mjs', '--pack', `${episodeArg}/market-pack.draft.json`),
        nodeCommand('promote-draft.mjs', episodeArg, 'market-pack'),
      ]
    case 'collect-sector-board':
      return [
        nodeCommand(
          'collect-sector-board.mjs',
          '--episode', episodeArg,
          '--baseline', requiredParam(params, 'baseline', step),
          '--end', requiredParam(params, 'end', step)
        ),
      ]
    case 'check-sector-board':
      return [
        nodeCommand(
          'check-sector-board.mjs',
          '--scan', `${episodeArg}/sector-board.draft.json`,
          '--market-pack', `${episodeArg}/market-pack.json`
        ),
        nodeCommand('promote-draft.mjs', episodeArg, 'sector-board'),
      ]
    case 'collect-weekly-scorecard':
      return [
        nodeCommand('collect-weekly-scorecard.mjs', '--episode', episodeArg),
      ]
    case 'verify-weekly-scorecard':
      return [
        ...(params.renderWeeklyScorecard === false
          ? []
          : [nodeCommand('gen-weekly-scorecard.mjs', '--episode', episodeArg)]),
        nodeCommand('verify-weekly-scorecard.mjs', '--episode', episodeArg),
      ]
    default:
      throw new Error(`未知 runner step：${step}`)
  }
}

function forward(stream, value) {
  if (value) stream.write(String(value))
}

const GATE_BY_STEP = {
  'collect-market-pack': 'check-market-pack',
  'check-market-pack': 'check-market-pack',
  'collect-sector-board': 'check-sector-board',
  'check-sector-board': 'check-sector-board',
  'collect-weekly-scorecard': 'verify-weekly-scorecard',
  'verify-weekly-scorecard': 'verify-weekly-scorecard',
  'compute-verdicts': 'check-scoring-population',
  'check-scoring-population': 'check-scoring-population',
  'scan-biaotai': 'check-ma20-coverage',
  'check-ma20-coverage': 'check-ma20-coverage',
}

const DRY_RUN_EFFECT = {
  'collect-market-pack': ['marketPack', 'draft'],
  'check-market-pack': ['marketPack', 'canonical'],
  'collect-sector-board': ['sectorBoard', 'draft'],
  'check-sector-board': ['sectorBoard', 'canonical'],
  'collect-weekly-scorecard': ['weeklyScorecard', 'draft'],
  'verify-weekly-scorecard': ['weeklyScorecard', 'canonical'],
  'collect-reveal-daily': ['revealDaily', 'canonical'],
  'compute-verdicts': ['verdicts', 'draft'],
  'check-scoring-population': ['verdicts', 'canonical'],
  'scan-biaotai': ['biaotaiScan', 'draft'],
  'check-ma20-coverage': ['biaotaiScan', 'canonical'],
}

function shellWord(value) {
  const word = String(value)
  return /^[A-Za-z0-9_./:=+-]+$/.test(word)
    ? word
    : `'${word.replaceAll("'", "'\\''")}'`
}

function displayCommand(command) {
  const file = command.file === process.execPath ? 'node' : command.file
  return [file, ...command.args].map(shellWord).join(' ')
}

function weeklyScorecardNeedsRender(podcastDir, episodeArg) {
  const episode = parseEpisodeArg(episodeArg)
  const episodeDir = path.join(podcastDir, `ep${episode}`)
  if (!fs.existsSync(episodeDir)) return true
  const dates = fs.readdirSync(episodeDir)
    .map((name) => name.match(/^weekly-scorecard-(\d{4}-\d{2}-\d{2})-data\.json$/)?.[1])
    .filter(Boolean)
    .sort()
  const end = dates.at(-1)
  if (!end) return true
  return !fs.existsSync(path.join(episodeDir, `EP${episode}-每週對帳單-${end}.html`)) ||
    !fs.existsSync(path.join(episodeDir, `EP${episode}-每週對帳單-${end}.jpg`))
}

export function runSlotShell(options) {
  const podcastDir = path.resolve(options?.podcastDir ?? path.join(import.meta.dirname, '..'))
  const checklistPath = path.resolve(
    options?.checklistPath ?? path.join(podcastDir, 'ep-planning-checklist.md')
  )
  const stdout = options?.stdout ?? process.stdout
  const stderr = options?.stderr ?? process.stderr
  const ledgerTail = findLedgerTail(fs.readFileSync(checklistPath, 'utf8'))
  const { episode, slotType } = deriveParams(ledgerTail)
  const episodeArg = `ep${episode}`
  const gateResults = {}
  const failures = []
  const initialState = {
    slot: slotType,
    ...readArtifactState(podcastDir, episodeArg, gateResults),
  }

  const exec = (step, state) => {
    const commands = buildCommands(step, {
      episodeArg,
      week: options?.week,
      baseline: options?.baseline,
      end: options?.end,
      renderWeeklyScorecard: weeklyScorecardNeedsRender(podcastDir, episodeArg),
    })
    if (options?.dryRun) {
      for (const command of commands) {
        forward(stdout, `DRY-RUN ${displayCommand(command)}\n`)
      }
      if (step === GATE_BY_STEP[step]) gateResults[step] = 'pass'
      const [artifact, status] = DRY_RUN_EFFECT[step]
      return { ...state, [artifact]: status }
    }
    for (const command of commands) {
      const child = spawnSync(command.file, command.args, {
        cwd: podcastDir,
        encoding: 'utf8',
        maxBuffer: 32 * 1024 * 1024,
      })
      forward(stdout, child.stdout)
      forward(stderr, child.stderr)
      if (child.error || child.status !== 0) {
        const gate = GATE_BY_STEP[step]
        gateResults[gate] = 'fail'
        failures.push({
          step,
          gate,
          command: path.basename(command.args[0]),
          exitCode: child.status,
          error: child.error?.message ?? null,
        })
        return {
          ...state,
          ...readArtifactState(podcastDir, episodeArg, gateResults),
        }
      }
    }
    if (step === GATE_BY_STEP[step]) {
      gateResults[step] = 'pass'
    }
    return {
      ...state,
      ...readArtifactState(podcastDir, episodeArg, gateResults),
    }
  }

  const coreResult = runSlot(initialState, { exec, gateResults })
  const allDataReady = ['marketPack', 'sectorBoard', 'weeklyScorecard']
    .every((key) => coreResult.state[key] === 'canonical')

  return {
    episode,
    episodeArg,
    slotType,
    status: options?.dryRun
      ? 'DRY_RUN'
      : failures.length
      ? 'BLOCKED'
      : allDataReady
        ? 'WAITING_FOR_INPUT'
        : coreResult.status,
    ran: coreResult.ran,
    state: coreResult.state,
    gateResults: { ...gateResults },
    failures,
  }
}

const USAGE = [
  '用法：node tools/run-slot.mjs [--dry-run]',
  '      [--week YYYY-MM-DD --baseline YYYY-MM-DD --end YYYY-MM-DD]',
  '      [--podcast-dir <path> --checklist <path>]',
  '',
  '集號與集型固定從 ep-planning-checklist.md §3 Ledger 尾列推導；不可手填。',
].join('\n')

function cliOptions(argv) {
  const options = {}
  const valueFlags = {
    '--week': 'week',
    '--baseline': 'baseline',
    '--end': 'end',
    '--podcast-dir': 'podcastDir',
    '--checklist': 'checklistPath',
  }
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index]
    if (token === '--dry-run') {
      options.dryRun = true
      continue
    }
    if (token === '--help' || token === '-h') {
      options.help = true
      continue
    }
    const key = valueFlags[token]
    if (!key) throw new Error(`未知參數：${token}`)
    const value = argv[index + 1]
    if (!value || value.startsWith('--')) throw new Error(`${token} 缺值`)
    options[key] = value
    index += 1
  }
  return options
}

export function main(argv = process.argv.slice(2)) {
  try {
    const options = cliOptions(argv)
    if (options.help) {
      process.stdout.write(`${USAGE}\n`)
      return 0
    }
    const result = runSlotShell(options)
    process.stdout.write(
      `RUN-SLOT ${result.episodeArg} slot=${result.slotType} status=${result.status}\n`
    )
    if (result.ran.length) process.stdout.write(`RAN ${result.ran.join(' → ')}\n`)
    for (const failure of result.failures) {
      process.stderr.write(
        `BLOCKED ${failure.gate}: ${failure.command} exit ${failure.exitCode ?? 'spawn-error'}\n`
      )
    }
    return result.status === 'BLOCKED' ? 3 : 0
  } catch (error) {
    process.stderr.write(`RUN-SLOT ERROR: ${error.message}\n${USAGE}\n`)
    return 2
  }
}

const thisFile = fileURLToPath(import.meta.url)
if (process.argv[1] && path.resolve(process.argv[1]) === thisFile) {
  process.exitCode = main()
}
