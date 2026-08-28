#!/usr/bin/env node

import path from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  inspectScriptFocus,
  SCRIPT_FOCUS_SINCE_EPISODE,
} from './lib/script-focus.mjs'

const THIS_FILE = fileURLToPath(import.meta.url)
const DEFAULT_PODCAST_DIR = path.resolve(path.dirname(THIS_FILE), '..')

function usage() {
  return '用法：node tools/check-script-focus.mjs ep<N> [--podcast-dir path]'
}

function parseArgs(argv) {
  const args = [...argv]
  const episodeArgs = args.filter((value) => /^ep\d+$/iu.test(value))
  const podcastDirAt = args.indexOf('--podcast-dir')
  const allowed = new Set(episodeArgs.length === 1 ? [args.indexOf(episodeArgs[0])] : [])
  if (podcastDirAt !== -1) {
    allowed.add(podcastDirAt)
    allowed.add(podcastDirAt + 1)
  }
  const unknown = args.filter((_, index) => !allowed.has(index))
  const podcastDir = podcastDirAt === -1 ? DEFAULT_PODCAST_DIR : args[podcastDirAt + 1]
  if (
    episodeArgs.length !== 1
    || !podcastDir
    || args.filter((value) => value === '--podcast-dir').length > 1
    || unknown.length > 0
  ) throw new Error(usage())
  return {
    episodeArg: episodeArgs[0].toLowerCase(),
    podcastDir: path.resolve(podcastDir),
  }
}

export function main(argv = process.argv.slice(2)) {
  let options
  try {
    options = parseArgs(argv)
  } catch (error) {
    console.error(error.message)
    return 2
  }
  const episode = Number(options.episodeArg.slice(2))
  if (episode < SCRIPT_FOCUS_SINCE_EPISODE) {
    console.log(`PASS ${options.episodeArg.toUpperCase()}：script focus gate 自 EP${SCRIPT_FOCUS_SINCE_EPISODE} 起生效`)
    return 0
  }
  const episodeDir = path.join(options.podcastDir, options.episodeArg)
  const issues = inspectScriptFocus({ episodeDir, episodeArg: options.episodeArg })
  if (issues.length > 0) {
    console.log(`BLOCKED ${options.episodeArg.toUpperCase()} script focus`)
    for (const issue of issues) console.log(`  BLOCK: ${issue}`)
    return 1
  }
  console.log(`PASS ${options.episodeArg.toUpperCase()} script focus`)
  console.log('  數字集合已在第一次口播具名；重複主題每個角色只出現一次，且各自有新資訊。')
  return 0
}

if (process.argv[1] && path.resolve(process.argv[1]) === THIS_FILE) {
  process.exitCode = main()
}
