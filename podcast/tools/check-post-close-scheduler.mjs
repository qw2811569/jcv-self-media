#!/usr/bin/env node

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

function fail(message) {
  throw new Error(message)
}

function xmlText(value) {
  return value
    .replaceAll('&amp;', '&')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
}

function integerForKey(block, key) {
  const match = block.match(new RegExp(
    `<key>\\s*${key}\\s*</key>\\s*<integer>\\s*(\\d+)\\s*</integer>`,
  ))
  return match ? Number(match[1]) : null
}

export function checkSchedulerPlist(file, { label = 'scheduler plist' } = {}) {
  if (!fs.existsSync(file)) fail(`${label} 不存在：${file}`)
  const source = fs.readFileSync(file, 'utf8')
  const argumentsBlock = source.match(
    /<key>\s*ProgramArguments\s*<\/key>\s*<array>([\s\S]*?)<\/array>/,
  )?.[1]
  if (!argumentsBlock) fail(`${label} 缺 ProgramArguments array`)
  const args = [...argumentsBlock.matchAll(/<string>([\s\S]*?)<\/string>/g)]
    .map((match) => xmlText(match[1].trim()))
  if (args.length < 3) fail(`${label} ProgramArguments 至少要有 bash、trigger、Node`)
  if (args[0] !== '/bin/bash') fail(`${label} argv[0] 必須是 /bin/bash`)
  if (!path.isAbsolute(args[1]) || path.basename(args[1]) !== 'post-close-trigger.sh') {
    fail(`${label} argv[1] 必須是 post-close-trigger.sh 絕對路徑`)
  }
  if (!path.isAbsolute(args[2]) || path.basename(args[2]) !== 'node') {
    fail(`${label} argv[2] 必須是 Node 絕對路徑`)
  }

  const scheduleTail = source.split(/<key>\s*StartCalendarInterval\s*<\/key>/)[1]
  if (!scheduleTail) fail(`${label} 缺 StartCalendarInterval`)
  const scheduleArray = scheduleTail.match(/^\s*<array>([\s\S]*?)<\/array>/)?.[1]
  if (!scheduleArray) {
    fail(`${label} StartCalendarInterval 必須是 Wed/Fri array`)
  }
  const schedules = [...scheduleArray.matchAll(/<dict>([\s\S]*?)<\/dict>/g)].map((match) => ({
    weekday: integerForKey(match[1], 'Weekday'),
    hour: integerForKey(match[1], 'Hour'),
    minute: integerForKey(match[1], 'Minute'),
  }))
  const actualKeys = schedules.map(({ weekday, hour, minute }) => `${weekday}@${hour}:${minute}`).sort()
  // launchd.plist(5): Weekday 0/7=Sunday，因此 3=Wednesday、5=Friday。
  const expectedKeys = ['2@18:30', '2@20:30', '3@15:1', '3@16:0', '3@17:0', '3@17:30', '3@18:0', '4@18:30', '5@15:30', '5@16:0', '5@17:0', '5@17:30', '5@18:0']
  // 逐格檢查缺件先跑：即使 actual 湊出跟 expected 一樣長度（例如漏一格又多一個雜格），
  // 也會先點名哪一格不見，不是只有一句「陣列不相等」。
  const missingKeys = expectedKeys.filter((key) => !actualKeys.includes(key))
  if (missingKeys.length > 0) {
    fail(`${label} 缺少必要排程格 ${missingKeys.join('、')}；收到 ${actualKeys.join('、') || '空'}`)
  }
  if (JSON.stringify(actualKeys) !== JSON.stringify(expectedKeys)) {
    fail(`${label} 排程必須 exact Tue 18:30＋20:30 retry、Wed 15:01＋16:00＋17:00＋17:30＋18:00 retry、Thu 18:30、Fri 15:30＋16:00＋17:00＋17:30＋18:00 retry，收到 ${actualKeys.join('、') || '空'}`)
  }
  for (const key of ['StandardOutPath', 'StandardErrorPath']) {
    const logPath = xmlText(source.match(new RegExp(`<key>\\s*${key}\\s*</key>\\s*<string>([^<]+)</string>`))?.[1]?.trim() ?? '')
    if (!path.isAbsolute(logPath) || !logPath.includes('/Library/Logs/jiucai-podcast/')
      || logPath.split('/').some(part => ['.tmp', 'tmp', '..'].includes(part))) {
      fail(`${label} ${key} 必須使用持久 Library/Logs/jiucai-podcast 目錄，不能依賴暫存`)
    }
  }
  return { file: path.resolve(file), program_arguments: args, schedules }
}

function parseArgs(argv) {
  const defaultRepo = path.join(import.meta.dirname, 'com.jiucai.podcast.postclose.plist')
  const options = { repo: defaultRepo, installed: null }
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index]
    if (flag === '--help' || flag === '-h') return { help: true }
    if (!['--repo', '--installed'].includes(flag)) fail(`未知參數：${flag}`)
    const value = argv[index + 1]
    if (!value || value.startsWith('--')) fail(`${flag} 缺值`)
    options[flag.slice(2)] = path.resolve(value)
    index += 1
  }
  return options
}

export function main(argv = process.argv.slice(2)) {
  try {
    const options = parseArgs(argv)
    if (options.help) {
      console.log('用法：node tools/check-post-close-scheduler.mjs [--repo plist] [--installed plist]')
      return 0
    }
    checkSchedulerPlist(options.repo, { label: 'repo plist' })
    if (options.installed) checkSchedulerPlist(options.installed, { label: 'installed plist' })
    console.log(`PASS post-close scheduler repo${options.installed ? ' + installed' : ''}: Tue 18:30 + 20:30 retry, Wed 15:01 + 16:00 + 17:00 + 17:30 + 18:00 retry, Thu 18:30, Fri 15:30 + 16:00 + 17:00 + 17:30 + 18:00 retry, absolute Node argv`)
    return 0
  } catch (error) {
    console.error(`FAIL post-close scheduler: ${error.message}`)
    return 1
  }
}

const thisFile = fileURLToPath(import.meta.url)
if (process.argv[1] && path.resolve(process.argv[1]) === thisFile) process.exitCode = main()
