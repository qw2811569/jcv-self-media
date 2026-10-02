import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))

export const podcastDir = path.resolve(here, '../..')

export function parseValueArgs(argv, allowed) {
  const allowedSet = new Set(allowed)
  const parsed = new Map()

  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index]
    if (!flag.startsWith('--') || !allowedSet.has(flag)) {
      throw new Error(`不支援的參數：${flag}`)
    }
    if (parsed.has(flag)) throw new Error(`參數不可重複：${flag}`)
    const value = argv[index + 1]
    if (!value || value.startsWith('--')) throw new Error(`${flag} 缺值`)
    parsed.set(flag, value)
    index += 1
  }

  return Object.fromEntries([...parsed].map(([key, value]) => [key.slice(2), value]))
}

export function episodeContext(rawEpisode, { mustExist = true } = {}) {
  const match = String(rawEpisode ?? '').trim().match(/^(?:ep)?([1-9]\d*)$/i)
  if (!match) throw new Error(`--episode 必須是 ep<正整數>，實為 ${JSON.stringify(rawEpisode)}`)

  const number = Number(match[1])
  const dirName = `ep${number}`
  const label = `EP${number}`
  const dir = path.join(podcastDir, dirName)
  if (mustExist && !fs.existsSync(dir)) throw new Error(`找不到集目錄：${dir}`)

  return { number, dirName, label, dir }
}

export function assertIsoDate(value, label) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value ?? ''))) {
    throw new Error(`${label} 必須是 YYYY-MM-DD，實為 ${JSON.stringify(value)}`)
  }
  const [year, month, day] = value.split('-').map(Number)
  const parsed = new Date(Date.UTC(year, month - 1, day, 12))
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    throw new Error(`${label} 不是有效日期：${value}`)
  }
  return value
}

export function addCalendarDays(value, days) {
  assertIsoDate(value, '日期')
  const [year, month, day] = value.split('-').map(Number)
  const parsed = new Date(Date.UTC(year, month - 1, day, 12))
  parsed.setUTCDate(parsed.getUTCDate() + days)
  return [
    parsed.getUTCFullYear(),
    String(parsed.getUTCMonth() + 1).padStart(2, '0'),
    String(parsed.getUTCDate()).padStart(2, '0'),
  ].join('-')
}

export function dateLabel(value) {
  assertIsoDate(value, '日期')
  const weekday = new Intl.DateTimeFormat('zh-TW', {
    timeZone: 'Asia/Taipei',
    weekday: 'long',
  }).format(new Date(`${value}T12:00:00+08:00`))
  return `${value}（${weekday}）`
}

// 卡面通用 QA 的唯一日期格式。資料 JSON 仍保留 dateLabel() 的中文標籤，
// renderer 一律把已驗過的 ISO date 轉成 YYYY-MM-DD(Ddd)，避免每張卡各自手打星期。
export function cardDateLabel(value) {
  assertIsoDate(value, '日期')
  const weekday = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Taipei',
    weekday: 'short',
  }).format(new Date(`${value}T12:00:00+08:00`))
  return `${value}(${weekday})`
}

export function scorecardDataFiles(episodeDir) {
  if (!fs.existsSync(episodeDir)) return []
  return fs.readdirSync(episodeDir)
    .map((name) => {
      const match = name.match(/^weekly-scorecard-(\d{4}-\d{2}-\d{2})-data\.json$/)
      return match ? { name, end: match[1], path: path.join(episodeDir, name) } : null
    })
    .filter(Boolean)
    .sort((left, right) => left.end.localeCompare(right.end))
}

export function loadScorecardData(context, requestedEnd = null) {
  const candidates = scorecardDataFiles(context.dir)
    .filter((candidate) => requestedEnd == null || candidate.end === requestedEnd)
  if (!candidates.length) {
    const suffix = requestedEnd ? `（截止 ${requestedEnd}）` : ''
    throw new Error(`${context.dirName} 找不到 weekly-scorecard-*-data.json${suffix}`)
  }

  const candidate = candidates.at(-1)
  const data = JSON.parse(fs.readFileSync(candidate.path, 'utf8'))
  if (data.episode !== context.label) {
    throw new Error(`${candidate.name} episode=${JSON.stringify(data.episode)}，與 --episode ${context.label} 不一致`)
  }
  if (data.window?.end !== candidate.end) {
    throw new Error(`${candidate.name} 檔名截止日 ${candidate.end}，與 JSON window.end=${JSON.stringify(data.window?.end)} 不一致`)
  }
  assertIsoDate(data.window?.week_start, `${candidate.name} window.week_start`)
  assertIsoDate(data.window?.end, `${candidate.name} window.end`)
  if (data.window.week_start >= data.window.end) {
    throw new Error(`${candidate.name} 視窗順序錯誤：${data.window.week_start} >= ${data.window.end}`)
  }

  return { ...candidate, data }
}

export function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex')
}

export function outputDirectory(rawOutDir, context) {
  return rawOutDir ? path.resolve(process.cwd(), rawOutDir) : context.dir
}

export function weeklyScorecardOutputDirectory(rawOutDir, context) {
  return rawOutDir
    ? outputDirectory(rawOutDir, context)
    : path.join(context.dir, '每週對帳單')
}

export function playwrightLaunchOptions(browserType) {
  const configured = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
  if (configured) {
    if (!fs.existsSync(configured)) {
      throw new Error(`PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH 不存在：${configured}`)
    }
    return { executablePath: configured }
  }

  const bundled = browserType.executablePath()
  if (bundled && fs.existsSync(bundled)) return {}

  const systemCandidates = [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  ]
  const executablePath = systemCandidates.find((candidate) => fs.existsSync(candidate))
  if (!executablePath) {
    throw new Error(
      `Playwright bundled browser 不存在（${bundled}），也找不到系統 Chrome/Chromium/Brave/Edge`
    )
  }
  return { executablePath }
}
