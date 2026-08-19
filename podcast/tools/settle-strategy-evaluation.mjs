#!/usr/bin/env node

import { pathToFileURL } from 'node:url'
import {
  EvaluationContractError,
  appendEvaluationRow,
  loadAuthority,
  readLedger,
  rebuildRowsFromAuthority,
  stableJson,
} from './lib/strategy-evaluation.mjs'

const USAGE = `NONPUBLIC TEST HELPER

Direct settlement is disabled. Production must use:
  node podcast/tools/strategy-evaluation-loop.mjs --as-of <YYYY-MM-DD>

The fixed entrypoint independently discovers canonical finalizations and does
not accept caller-selected index, ledger, receipt, outcome, or envelope paths.`

function parseArgs(argv) {
  if (argv.includes('--help') || argv.includes('-h')) return { help: true }
  const args = {}
  const allowed = new Set(['--issuance-index', '--selection-week-end', '--as-of', '--ledger'])
  for (let index = 0; index < argv.length; index += 2) {
    const key = argv[index]
    const value = argv[index + 1]
    if (!allowed.has(key) || !value || value.startsWith('--')) throw new EvaluationContractError(`未知或缺值 option：${key ?? '(missing)'}`)
    if (Object.hasOwn(args, key)) throw new EvaluationContractError(`重複 option：${key}`)
    args[key] = value
  }
  for (const key of allowed) if (!args[key]) throw new EvaluationContractError(`缺少 ${key}`)
  return {
    indexPath: args['--issuance-index'],
    selectionWeekEnd: args['--selection-week-end'],
    asOfDate: args['--as-of'],
    ledgerPath: args['--ledger'],
  }
}

export function settleOne(args) {
  const authority = loadAuthority(args.indexPath)
  const expectedRows = rebuildRowsFromAuthority(args.indexPath, authority, args.asOfDate)
  const ledger = readLedger(args.ledgerPath)
  if (ledger.rows.length >= expectedRows.length) throw new EvaluationContractError('目前沒有尚未 settle 的 due week')
  for (let index = 0; index < ledger.rows.length; index += 1) {
    if (stableJson(ledger.rows[index]) !== stableJson(expectedRows[index])) {
      throw new EvaluationContractError(`既有 ledger row ${index + 1} 與 authority 不一致`)
    }
  }
  const next = expectedRows[ledger.rows.length]
  if (next.selection_week_end !== args.selectionWeekEnd) {
    throw new EvaluationContractError(`只能 append ranked-prefix 的下一個 due week：${next.selection_week_end}`)
  }
  appendEvaluationRow(args.ledgerPath, next, ledger.raw)
  return next
}

export function internalTestMain(argv = []) {
  try {
    const args = parseArgs(argv)
    if (args.help) {
      process.stdout.write(`${USAGE}\n`)
      return 0
    }
    const row = settleOne(args)
    process.stdout.write(`APPENDED ${row.settlement_key} ${row.disposition} ${row.row_sha256}\n`)
    return 0
  } catch (error) {
    if (error instanceof EvaluationContractError) {
      process.stderr.write(`BLOCKED: ${error.message}\n`)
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
  process.stderr.write('BLOCKED: lower-level settle CLI 是 nonpublic test helper；請用 fixed canonical strategy-evaluation-loop.mjs\n')
  return 1
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exitCode = directMain()
