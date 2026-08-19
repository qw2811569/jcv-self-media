#!/usr/bin/env node

import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import {
  EvaluationContractError,
  buildReport,
  validateReport,
  verifyLedgerAgainstAuthority,
} from './lib/strategy-evaluation.mjs'

const USAGE = `NONPUBLIC TEST HELPER

Direct checking is disabled. Production must use:
  node podcast/tools/strategy-evaluation-loop.mjs --as-of <YYYY-MM-DD>

The fixed entrypoint performs mandatory canonical discovery and report checking;
callers cannot substitute an empty or legacy issuance authority.`

function parseArgs(argv) {
  if (argv.includes('--help') || argv.includes('-h')) return { help: true }
  const allowed = new Set(['--issuance-index', '--ledger', '--as-of', '--report'])
  const values = {}
  for (let index = 0; index < argv.length; index += 2) {
    const key = argv[index]
    const value = argv[index + 1]
    if (!allowed.has(key) || !value || value.startsWith('--')) throw new EvaluationContractError(`未知或缺值 option：${key ?? '(missing)'}`)
    if (Object.hasOwn(values, key)) throw new EvaluationContractError(`重複 option：${key}`)
    values[key] = value
  }
  for (const key of ['--issuance-index', '--ledger', '--as-of', '--report']) if (!values[key]) throw new EvaluationContractError(`缺少 ${key}`)
  return {
    indexPath: values['--issuance-index'], ledgerPath: values['--ledger'],
    asOfDate: values['--as-of'], reportPath: values['--report'],
  }
}

export function internalTestMain(argv = []) {
  try {
    const args = parseArgs(argv)
    if (args.help) {
      process.stdout.write(`${USAGE}\n`)
      return 0
    }
    const verified = verifyLedgerAgainstAuthority(args)
    const expected = buildReport({
      rows: verified.ledger.rows,
      asOfDate: args.asOfDate,
      indexPath: args.indexPath,
      indexSha256: verified.authority.indexSha256,
      ledgerPath: args.ledgerPath,
      ledgerRaw: verified.ledger.raw,
    })
    let report
    try {
      report = JSON.parse(readFileSync(args.reportPath, 'utf8'))
    } catch (error) {
      throw new EvaluationContractError(`report 無法讀取/解析：${error.message}`)
    }
    validateReport(report, expected)
    process.stdout.write(`PASS n_total_settled=${verified.ledger.rows.length}\n`)
    return 0
  } catch (error) {
    if (error instanceof EvaluationContractError) {
      process.stderr.write(`FAIL: ${error.message}\n`)
      return 1
    }
    throw error
  }
}

function directMain(argv = process.argv.slice(2)) {
  if (argv.includes('--help') || argv.includes('-h')) {
    process.stdout.write(`${USAGE}\n`)
    return 0
  }
  process.stderr.write('BLOCKED: lower-level check CLI 是 nonpublic test helper；請用 fixed canonical strategy-evaluation-loop.mjs\n')
  return 1
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exitCode = directMain()
