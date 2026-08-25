#!/usr/bin/env node

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

function walk(root) {
  const files = []
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    const target = path.join(root, entry.name)
    if (entry.isDirectory()) files.push(...walk(target))
    else if (entry.isFile() && entry.name.endsWith('.mjs') && !entry.name.endsWith('.test.mjs')) {
      files.push(target)
    }
  }
  return files
}

export function scanBareNodeCallsites(root) {
  const runtime = ['no', 'de'].join('')
  const childCall = new RegExp(
    `\\b(?:spawn|spawnSync|execFile|execFileSync|fork)\\s*\\(\\s*(['"])${runtime}\\1`,
    'g',
  )
  const shellCall = new RegExp(
    `\\b(?:exec|execSync)\\s*\\(\\s*(['"])${runtime}(?:\\s|\\1)`,
    'g',
  )
  const findings = []
  for (const file of walk(root)) {
    const source = fs.readFileSync(file, 'utf8')
    for (const pattern of [childCall, shellCall]) {
      pattern.lastIndex = 0
      for (const match of source.matchAll(pattern)) {
        const line = source.slice(0, match.index).split('\n').length
        findings.push({ file, line })
      }
    }
  }
  return findings.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line)
}

export function main(argv = process.argv.slice(2)) {
  const root = path.resolve(argv[0] ?? import.meta.dirname)
  const findings = scanBareNodeCallsites(root)
  if (findings.length) {
    for (const finding of findings) {
      console.error(`BARE_NODE ${path.relative(root, finding.file)}:${finding.line}`)
    }
    console.error('FAIL production child processes 必須使用 process.execPath')
    return 1
  }
  console.log(`PASS production Node child callsites use process.execPath (${root})`)
  return 0
}

const thisFile = fileURLToPath(import.meta.url)
if (process.argv[1] && path.resolve(process.argv[1]) === thisFile) process.exitCode = main()
