#!/usr/bin/env node

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { podcastDir as defaultPodcastDir } from './lib/market-fetch.mjs'
import { validateRevealDailyContract } from './lib/reveal-daily-contract.mjs'

export function checkStoredRevealDaily({ episodeArg, podcastDir = defaultPodcastDir }) {
  const read = (name) => {
    const file = path.join(podcastDir, episodeArg, name)
    if (!fs.existsSync(file)) throw new Error(`缺 ${episodeArg}/${name}`)
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  }
  const lock = read('definition-lock.json')
  const scan = read('reveal-scan-contract.json')
  const daily = read('reveal-daily.json')
  validateRevealDailyContract({ lock, scan, daily, episodeArg, podcastDir })
  return daily
}

export function main(argv = process.argv.slice(2)) {
  const episodeArg = argv.find((value) => /^ep\d+$/.test(value))
  if (!episodeArg || argv.length !== 1) {
    console.error('用法：node tools/check-reveal-daily.mjs ep48')
    return 2
  }
  try {
    const daily = checkStoredRevealDaily({ episodeArg })
    console.log(`REVEAL-DAILY CHECK PASS ${episodeArg.toUpperCase()} codes=${Object.keys(daily.series).length}`)
    return 0
  } catch (error) {
    console.error(`BLOCK: ${error.message}`)
    return 1
  }
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  process.exitCode = main()
}
