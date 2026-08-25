#!/usr/bin/env node

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const EXPECTED_LABEL = 'com.jiucai.podcast.recording-refresh'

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

function valueForKey(source, key) {
  return source.match(new RegExp(`<key>\\s*${key}\\s*</key>\\s*<string>([\\s\\S]*?)</string>`))?.[1]?.trim() ?? null
}

function integerForKey(block, key) {
  const match = block.match(new RegExp(
    `<key>\\s*${key}\\s*</key>\\s*<integer>\\s*(\\d+)\\s*</integer>`,
  ))
  return match ? Number(match[1]) : null
}

export function checkRecordingRefreshPlist(file, { label = 'recording refresh plist' } = {}) {
  if (!fs.existsSync(file)) fail(`${label} 不存在：${file}`)
  const source = fs.readFileSync(file, 'utf8')
  const launchdLabel = valueForKey(source, 'Label')
  if (launchdLabel !== EXPECTED_LABEL) {
    fail(`${label} Label 必須是 ${EXPECTED_LABEL}，收到 ${launchdLabel ?? '空'}`)
  }

  const argumentsBlock = source.match(
    /<key>\s*ProgramArguments\s*<\/key>\s*<array>([\s\S]*?)<\/array>/,
  )?.[1]
  if (!argumentsBlock) fail(`${label} 缺 ProgramArguments array`)
  const args = [...argumentsBlock.matchAll(/<string>([\s\S]*?)<\/string>/g)]
    .map((match) => xmlText(match[1].trim()))
  if (args.length !== 4) fail(`${label} ProgramArguments 必須 exact Node、refresh script、--episode、auto`)
  if (!path.isAbsolute(args[0]) || path.basename(args[0]) !== 'node') {
    fail(`${label} argv[0] 必須是 Node 絕對路徑`)
  }
  if (!path.isAbsolute(args[1]) || path.basename(args[1]) !== 'refresh-recording-market-pack.mjs') {
    fail(`${label} argv[1] 必須是 refresh-recording-market-pack.mjs 絕對路徑`)
  }
  if (args[2] !== '--episode' || args[3] !== 'auto') {
    fail(`${label} argv[2..3] 必須 exact --episode auto`)
  }

  const workingDirectory = valueForKey(source, 'WorkingDirectory')
  if (!workingDirectory || !path.isAbsolute(xmlText(workingDirectory))) {
    fail(`${label} WorkingDirectory 必須是絕對路徑`)
  }

  const scheduleTail = source.split(/<key>\s*StartCalendarInterval\s*<\/key>/)[1]
  if (!scheduleTail) fail(`${label} 缺 StartCalendarInterval`)
  const scheduleArray = scheduleTail.match(/^\s*<array>([\s\S]*?)<\/array>/)?.[1]
  if (!scheduleArray) fail(`${label} StartCalendarInterval 必須是 Wed/Fri array`)
  const schedules = [...scheduleArray.matchAll(/<dict>([\s\S]*?)<\/dict>/g)].map((match) => ({
    weekday: integerForKey(match[1], 'Weekday'),
    hour: integerForKey(match[1], 'Hour'),
    minute: integerForKey(match[1], 'Minute'),
  }))
  const actual = schedules.map(({ weekday, hour, minute }) => `${weekday}@${hour}:${minute}`).sort()
  const expected = ['3@17:15', '5@17:15']
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    fail(`${label} 排程必須 exact Wed/Fri 17:15，收到 ${actual.join('、') || '空'}`)
  }

  if (!/<key>\s*RunAtLoad\s*<\/key>\s*<false\s*\/>/.test(source)) {
    fail(`${label} RunAtLoad 必須是 false，避免安裝/reload 時意外刷新`)
  }

  return {
    file: path.resolve(file),
    label: launchdLabel,
    program_arguments: args,
    working_directory: xmlText(workingDirectory),
    schedules,
  }
}

function parseArgs(argv) {
  const defaults = {
    repo: path.join(import.meta.dirname, 'com.jiucai.podcast.recording-refresh.plist'),
    installed: null,
  }
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index]
    if (flag === '--help' || flag === '-h') return { help: true }
    if (!['--repo', '--installed'].includes(flag)) fail(`未知參數：${flag}`)
    const value = argv[index + 1]
    if (!value || value.startsWith('--')) fail(`${flag} 缺值`)
    defaults[flag.slice(2)] = path.resolve(value)
    index += 1
  }
  return defaults
}

export function main(argv = process.argv.slice(2)) {
  try {
    const options = parseArgs(argv)
    if (options.help) {
      console.log('用法：node tools/check-recording-refresh-scheduler.mjs [--repo plist] [--installed plist]')
      return 0
    }
    checkRecordingRefreshPlist(options.repo, { label: 'repo refresh plist' })
    if (options.installed) {
      checkRecordingRefreshPlist(options.installed, { label: 'installed refresh plist' })
    }
    console.log(`PASS recording refresh scheduler repo${options.installed ? ' + installed' : ''}: Wed/Fri 17:15, absolute Node, RunAtLoad=false`)
    return 0
  } catch (error) {
    console.error(`FAIL recording refresh scheduler: ${error.message}`)
    return 1
  }
}

const thisFile = fileURLToPath(import.meta.url)
if (process.argv[1] && path.resolve(process.argv[1]) === thisFile) process.exitCode = main()
