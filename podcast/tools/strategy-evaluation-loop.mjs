#!/usr/bin/env node

import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import {
  EvaluationRetryPendingError,
  runAutomaticEvaluationLoop,
} from './lib/strategy-evaluation-loop.mjs'
import { EvaluationContractError, stableJson } from './lib/strategy-evaluation.mjs'

const PODCAST_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const USAGE = `Usage:
  node podcast/tools/strategy-evaluation-loop.mjs --as-of <YYYY-MM-DD> [--dry-run]

This is the only production entrypoint. Paths are fixed under podcast/data/
strategy-evaluation. It discovers frozen issuances, collects official market
bytes, settles every due week, writes the report, then runs the mandatory check.
It does not accept hand-written envelopes or operator-selected artifact paths.`

function parseArgs(argv) {
  if (argv.includes('--help') || argv.includes('-h')) return { help: true }
  let asOfDate = null
  let dryRun = false
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index]
    if (token === '--dry-run') {
      if (dryRun) throw new EvaluationContractError('重複 option：--dry-run')
      dryRun = true
      continue
    }
    if (token === '--as-of') {
      const value = argv[index + 1]
      if (!value || value.startsWith('--') || asOfDate !== null) throw new EvaluationContractError('--as-of 缺值或重複')
      asOfDate = value
      index += 1
      continue
    }
    throw new EvaluationContractError(`未知 option：${token}`)
  }
  if (!asOfDate) throw new EvaluationContractError('缺少 --as-of')
  return { asOfDate, dryRun }
}

export async function main(argv = process.argv.slice(2), options = {}) {
  try {
    const args = parseArgs(argv)
    if (args.help) {
      process.stdout.write(`${USAGE}\n`)
      return 0
    }
    const result = await runAutomaticEvaluationLoop({
      podcastDir: options.podcastDir ?? PODCAST_DIR,
      asOfDate: args.asOfDate,
      dryRun: args.dryRun,
      ...(options.fetcher ? { fetcher: options.fetcher } : {}),
      ...(options.todayDate ? { todayDate: options.todayDate } : {}),
    })
    process.stdout.write(`${result.status} ${stableJson(result)}\n`)
    return 0
  } catch (error) {
    if (error instanceof EvaluationRetryPendingError) {
      process.stderr.write(`REVIEW_REQUIRED: ${error.message}\n`)
      return 3
    }
    if (error instanceof EvaluationContractError) {
      process.stderr.write(`BLOCKED: ${error.message}\n`)
      return 1
    }
    throw error
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exitCode = await main()
