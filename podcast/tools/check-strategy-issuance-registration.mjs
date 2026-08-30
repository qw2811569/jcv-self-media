#!/usr/bin/env node

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

import {
  EvaluationContractError,
} from './lib/strategy-evaluation.mjs'
import {
  canonicalEvaluationPaths,
  checkCanonicalIssuanceRegistrationState,
  resolveCanonicalOperationalAsOf,
} from './lib/strategy-evaluation-loop.mjs'

const USAGE = `Usage:
  node podcast/tools/check-strategy-issuance-registration.mjs

Read-only fixed-root gate for the tracked canonical issuance cache, projected
index, append-only legacy ledger, and the separate EP52+ A3-live/A2-shadow
prospective cohort index. The as-of date is the latest tracked report/index/
cohort anchor; callers cannot supply alternate state paths.`

function weekdayLabel(date) {
  const parsed = new Date(`${date}T00:00:00Z`)
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    throw new EvaluationContractError(`canonical report.as_of_date 不是有效 YYYY-MM-DD：${date ?? '(missing)'}`)
  }
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][parsed.getUTCDay()]
  return `${date}(${weekday})`
}

export function main(argv = process.argv.slice(2), { podcastDir = resolve(import.meta.dirname, '..') } = {}) {
  if (argv.includes('--help') || argv.includes('-h')) {
    process.stdout.write(`${USAGE}\n`)
    return 0
  }
  if (argv.length) {
    process.stderr.write(`FAIL: 此 gate 不接受路徑或 as-of override：${argv.join(' ')}\n`)
    return 1
  }
  try {
    const paths = canonicalEvaluationPaths(podcastDir)
    let report
    try {
      report = JSON.parse(readFileSync(paths.report, 'utf8'))
    } catch (error) {
      throw new EvaluationContractError(`canonical strategy evaluation report 無法讀取/解析：${error.message}`)
    }
    const operationalAsOf = resolveCanonicalOperationalAsOf(paths)
    const asOfDate = report.as_of_date > operationalAsOf
      ? report.as_of_date
      : operationalAsOf
    const checked = checkCanonicalIssuanceRegistrationState(podcastDir, asOfDate)
    process.stdout.write(
      `PASS strategy issuance registration as_of=${weekdayLabel(asOfDate)} `
      + `legacy_registered=${checked.cache.entries.length} settled=${checked.rows.length} `
      + `a3_a2_cohorts=${checked.cohorts.entries.length}\n`,
    )
    return 0
  } catch (error) {
    if (error instanceof EvaluationContractError) {
      process.stderr.write(`FAIL: ${error.message}\n`)
      return 1
    }
    throw error
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exitCode = main()
