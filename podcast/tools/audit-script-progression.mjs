#!/usr/bin/env node

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  Voice05OperationalError,
  scanVoice05Candidates,
  writeVoice05CandidateManifest,
} from './lib/voice-05-contract.mjs'

const args = process.argv.slice(2)
const episodeArg = args.shift()
let podcastDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
let write = false
let valid = Boolean(episodeArg && /^ep\d+$/iu.test(episodeArg))

for (let index = 0; index < args.length; index += 1) {
  if (args[index] === '--podcast-dir' && args[index + 1]) podcastDir = path.resolve(args[++index])
  else if (args[index] === '--write') write = true
  else valid = false
}

if (!valid) {
  console.error('用法：node tools/audit-script-progression.mjs ep47 [--podcast-dir <path>] [--write]')
  process.exit(2)
}

try {
  if (!fs.existsSync(podcastDir) || !fs.statSync(podcastDir).isDirectory()) {
    throw new Voice05OperationalError(`podcast 目錄不存在：${podcastDir}`)
  }
  const episodeDir = path.join(podcastDir, episodeArg.toLowerCase())
  const manifest = scanVoice05Candidates({ episodeDir })
  if (write) {
    const target = writeVoice05CandidateManifest({ episodeDir, manifest })
    console.log(`WRITE: ${path.relative(podcastDir, target)} · candidates=${manifest.candidates.length}`)
  } else {
    process.stdout.write(`${JSON.stringify(manifest, null, 2)}\n`)
  }
  // Candidate presence is informational here. Only the handoff consumer has blocking teeth.
  process.exit(0)
} catch (error) {
  console.error(`VOICE-05 SCAN ERROR: ${error.message}`)
  process.exit(2)
}
