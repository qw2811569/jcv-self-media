#!/usr/bin/env node

import { pathToFileURL } from 'node:url'
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { basename, dirname, isAbsolute, resolve } from 'node:path'
import {
  EvaluationContractError,
  atomicWriteJson,
  buildReport,
  verifyLedgerAgainstAuthority,
} from './lib/strategy-evaluation.mjs'

const USAGE = `NONPUBLIC TEST HELPER

Direct reporting is disabled. Production must use:
  node podcast/tools/strategy-evaluation-loop.mjs --as-of <YYYY-MM-DD>

The fixed entrypoint writes and checks the mandatory canonical report; callers
cannot choose index, ledger, output, receipt, outcome, or source paths.`

function parseArgs(argv) {
  if (argv.includes('--help') || argv.includes('-h')) return { help: true }
  const allowed = new Set(['--issuance-index', '--ledger', '--as-of', '--output'])
  const values = {}
  for (let index = 0; index < argv.length; index += 2) {
    const key = argv[index]
    const value = argv[index + 1]
    if (!allowed.has(key) || !value || value.startsWith('--')) throw new EvaluationContractError(`未知或缺值 option：${key ?? '(missing)'}`)
    if (Object.hasOwn(values, key)) throw new EvaluationContractError(`重複 option：${key}`)
    values[key] = value
  }
  for (const key of allowed) if (!values[key]) throw new EvaluationContractError(`缺少 ${key}`)
  return {
    indexPath: values['--issuance-index'], ledgerPath: values['--ledger'],
    asOfDate: values['--as-of'], outputPath: values['--output'],
  }
}

function canonicalTarget(value, label) {
  const absolute = resolve(value)
  if (existsSync(absolute)) return realpathSync(absolute)
  const suffix = [basename(absolute)]
  let parent = dirname(absolute)
  while (!existsSync(parent)) {
    const next = dirname(parent)
    if (next === parent) throw new EvaluationContractError(`${label} 找不到已存在 parent`)
    suffix.unshift(basename(parent))
    parent = next
  }
  const parentReal = realpathSync(parent)
  if (!statSync(parentReal).isDirectory()) throw new EvaluationContractError(`${label} parent 不是 directory`)
  return resolve(parentReal, ...suffix)
}

export function internalTestMain(argv = []) {
  try {
    const args = parseArgs(argv)
    if (args.help) {
      process.stdout.write(`${USAGE}\n`)
      return 0
    }
    const verified = verifyLedgerAgainstAuthority(args)
    if (verified.authority.index.entries.length === 0) {
      throw new EvaluationContractError('空 issuance index 只能做內部一致性測試，不得產生正式 report')
    }
    const refPath = (value) => isAbsolute(value) ? resolve(value) : resolve(dirname(args.indexPath), value)
    const protectedPaths = new Set([
      canonicalTarget(args.indexPath, 'issuance index'),
      canonicalTarget(args.ledgerPath, 'ledger'),
      ...verified.authority.index.entries.flatMap((entry) => [
        canonicalTarget(refPath(entry.receipt.path), 'receipt'),
        ...(entry.outcome ? [canonicalTarget(refPath(entry.outcome.path), 'outcome')] : []),
      ]),
    ])
    const visited = new Set()
    const protectNestedRefs = (artifactPath) => {
      const absolute = canonicalTarget(artifactPath, 'protected artifact')
      if (visited.has(absolute) || !existsSync(absolute)) return
      visited.add(absolute)
      protectedPaths.add(absolute)
      if (basename(absolute) === 'selection-preflight.json') {
        for (const sibling of [
          'biaotai-scan.json',
          'selection-first-pass.json',
          'selection-finalization.json',
        ]) {
          const siblingPath = resolve(dirname(absolute), sibling)
          if (existsSync(siblingPath)) protectedPaths.add(canonicalTarget(siblingPath, sibling))
        }
      }
      let value
      try { value = JSON.parse(readFileSync(absolute, 'utf8')) } catch { return }
      const walk = (node) => {
        if (Array.isArray(node)) return node.forEach(walk)
        if (!node || typeof node !== 'object') return
        if (typeof node.path === 'string' && /^[0-9a-f]{64}$/.test(node.sha256 ?? '')) {
          const nested = isAbsolute(node.path) ? resolve(node.path) : resolve(dirname(absolute), node.path)
          protectNestedRefs(nested)
        }
        Object.values(node).forEach(walk)
      }
      walk(value)
    }
    for (const path of [...protectedPaths]) protectNestedRefs(path)
    if (protectedPaths.has(canonicalTarget(args.outputPath, 'report output'))) {
      throw new EvaluationContractError('--output 不得覆寫 issuance index、ledger 或任何遞迴 authority/source ref')
    }
    const report = buildReport({
      rows: verified.ledger.rows,
      asOfDate: args.asOfDate,
      indexPath: args.indexPath,
      indexSha256: verified.authority.indexSha256,
      ledgerPath: args.ledgerPath,
      ledgerRaw: verified.ledger.raw,
    })
    atomicWriteJson(args.outputPath, report)
    process.stdout.write(`WROTE ${args.outputPath} n_total_settled=${report.n_total_settled} n_informative=${report.n_informative}\n`)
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
  process.stderr.write('BLOCKED: lower-level report CLI 是 nonpublic test helper；請用 fixed canonical strategy-evaluation-loop.mjs\n')
  return 1
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exitCode = directMain()
