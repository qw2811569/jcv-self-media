#!/usr/bin/env node
// 週二 T−1 只讀提醒：到期判準沿用 brief builder；不建立或凍結研究原料。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { assertW04Q4Due, resolveQ4WeekAdoption } from './build-cowork-brief.mjs'
import { findCurriculumWeek, loadCurriculum, stampDate } from './check-industry-map-curriculum.mjs'

const defaultRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function args(argv) {
  const values = new Map()
  for (let i = 0; i < argv.length; i += 2) {
    if (!['--episode', '--today', '--root'].includes(argv[i]) || !argv[i + 1]) throw Error(`未知或缺參數：${argv[i] ?? ''}`)
    values.set(argv[i], argv[i + 1])
  }
  if (!/^ep\d+$/u.test(values.get('--episode') ?? '')) throw Error('--episode 必須是 exact ep<N>')
  const today = values.get('--today')
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(today ?? '') || stampDate(today) === today) throw Error('--today 必須是真實 YYYY-MM-DD')
  return { root: path.resolve(values.get('--root') ?? defaultRoot), episode: values.get('--episode'), today }
}

function read(root, relative) {
  const file = path.resolve(root, relative)
  if (!file.startsWith(`${root}${path.sep}`)) throw Error(`路徑逸出 podcast root：${relative}`)
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}

export function checkIndustryQ4Due({ root, episode, today }) {
  const registry = read(root, 'episode-registry.json')
  if (registry.active_episode !== episode) throw Error(`active episode 漂移：${registry.active_episode} != ${episode}`)
  const entry = registry.episodes?.[episode]
  if (!entry?.air_date || entry.slot_type !== 'wed') return { status: 'NOT_APPLICABLE', episode }
  const curriculum = loadCurriculum({ podcastDir: root })
  const week = findCurriculumWeek(curriculum, entry.air_date)
  if (!week) throw Error(`課表缺 ${stampDate(entry.air_date)} 這一週`)
  if (week.week !== 4) return { status: 'NOT_APPLICABLE', episode, week: week.week }
  const q4 = read(root, 'data/q4-2026-opportunities.json')
  assertW04Q4Due(q4)
  const due = q4.recheck?.due
  if (today < due.slice(0, 10)) return { status: 'NOT_DUE', episode, due }
  if (today >= entry.air_date) throw Error('T−1 到期提醒不得用錄音日取代週二判定')
  const relative = q4.recheck?.result_path
  const result = relative ? read(root, relative) : null
  resolveQ4WeekAdoption({ q4, week, result, asOfMax: today })
  return { status: 'W04_RECHECK_READY', episode, due, as_of: result.as_of }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const result = checkIndustryQ4Due(args(process.argv.slice(2)))
    process.stdout.write(`${result.status} ${JSON.stringify(result)}\n`)
  } catch (error) {
    process.stderr.write(`W04_RECHECK_BLOCKED ${error.message}\n`)
    process.exitCode = 3
  }
}
