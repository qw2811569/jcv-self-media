#!/usr/bin/env node

import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { validatePublicIssuance } from './lib/biaotai-public-issuance.mjs'

const USAGE = `用法：
  node tools/check-biaotai-public-issuance.mjs ep50 [--podcast-dir <dir>] [--card-data <episode-relative-path>]
  node tools/check-biaotai-public-issuance.mjs ep50 [--podcast-dir <dir>] --issuance-only

預設會驗證：
  epXX/public-issuance.json
  epXX/public-issuance-finalization.json
  epXX/下週族群風向/card-data.json

--issuance-only 只供 renderer 產檔前驗 issuance -> finalization；release gate 不應使用。`

function parseArgs(argv) {
  const out = { episode: null, podcastDir: path.resolve(import.meta.dirname, '..'), cardData: '下週族群風向/card-data.json', issuanceOnly: false }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--help' || arg === '-h') return { help: true }
    if (arg === '--podcast-dir') {
      out.podcastDir = path.resolve(argv[++i] ?? '')
      continue
    }
    if (arg === '--card-data') {
      out.cardData = argv[++i] ?? ''
      continue
    }
    if (arg === '--issuance-only') {
      out.issuanceOnly = true
      continue
    }
    if (arg.startsWith('-')) throw new Error(`不支援的參數：${arg}`)
    if (out.episode) throw new Error(`只能指定一個 episode：${out.episode}、${arg}`)
    out.episode = arg
  }
  if (!/^ep\d+$/i.test(out.episode ?? '')) throw new Error('episode 必須是 ep<number>')
  if (!out.issuanceOnly && !out.cardData) throw new Error('--card-data 不得為空')
  return out
}

function readJson(file, label) {
  if (!fs.existsSync(file)) throw new Error(`找不到 ${label}：${file}`)
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (error) {
    throw new Error(`${label} 不是合法 JSON：${error.message}`)
  }
}

export function main(argv = process.argv.slice(2)) {
  let args
  try {
    args = parseArgs(argv)
  } catch (error) {
    process.stderr.write(`BLOCK: ${error.message}\n${USAGE}\n`)
    return 2
  }
  if (args.help) {
    process.stdout.write(`${USAGE}\n`)
    return 0
  }
  const episodeKey = args.episode.toLowerCase()
  const episodeDir = path.join(args.podcastDir, episodeKey)
  try {
    const issuance = readJson(path.join(episodeDir, 'public-issuance.json'), 'public-issuance.json')
    const finalization = readJson(path.join(episodeDir, 'public-issuance-finalization.json'), 'public-issuance-finalization.json')
    const cardData = args.issuanceOnly
      ? undefined
      : readJson(path.join(episodeDir, args.cardData), 'card-data projection')
    const result = validatePublicIssuance({ episodeDir, issuance, finalization, cardData })
    if (!result.ok) {
      process.stderr.write(`BLOCK: ${result.errors.length} 項 public issuance 問題\n`)
      for (const error of result.errors) process.stderr.write(`  - ${error}\n`)
      return 1
    }
    const summary = result.summary
    process.stdout.write(
      `PASS: ${summary.episode} public issuance 已 exact bind `
      + `（ambush=${summary.ambush_count}、comparison=${summary.comparison_count}、`
      + `peer TDCC=${summary.policy_peer_count}、projection=${summary.projection_count}）\n`,
    )
    process.stdout.write(`  evaluation ${summary.evaluation_start} -> ${summary.evaluation_end}\n`)
    process.stdout.write(`  issuance_sha256=${summary.issuance_sha256}\n`)
    return 0
  } catch (error) {
    process.stderr.write(`BLOCK: ${error.message}\n`)
    return 2
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exitCode = main()
