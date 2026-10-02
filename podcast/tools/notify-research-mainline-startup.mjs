#!/usr/bin/env node
// Deliberately does not import the research-mainline writer: it must still
// report a broken writer import graph on the Friday decision clock.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { notifyLaneResult } from './lib/production-notify.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export function startupNoticeDue({ registry, now = new Date() }) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit',
  weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(now).filter(part => part.type !== 'literal').map(part => [part.type, part.value]))
  const today = `${parts.year}-${parts.month}-${parts.day}`
  const tomorrow = new Date(`${today}T00:00:00Z`)
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1)
  const episode = registry.active_episode
  const row = registry.episodes?.[episode]
  const minute = Number(parts.hour) * 60 + Number(parts.minute)
  return row?.slot_type === 'fri' && ((parts.weekday === 'Fri' && row.air_date === today && minute >= 990)
    || (parts.weekday === 'Thu' && row.air_date === tomorrow.toISOString().slice(0, 10) && minute >= 1140))
}

export async function main({ podcastDir = root, now = new Date(), transport } = {}) {
  const registry = JSON.parse(fs.readFileSync(path.join(podcastDir, 'episode-registry.json'), 'utf8'))
  const episode = registry.active_episode
  if (!startupNoticeDue({ registry, now })) return { lane: 'mainline-startup-notify', action: 'not_due', episode }
  const result = { episode, status: 'WRITER_STARTUP_FAILED',
    error: '選股 writer 的模組載入失敗，尚未進入研究或留下 state；不是正常等待發行。',
    next_action: 'Code 立即查 mainline-preflight.err.log，修復 writer import graph 後補跑同集；不得等午夜登記漏發。' }
  const receipt = await notifyLaneResult({ podcastDir, lane: 'mainline-startup', result, now, transport })
  return { lane: 'mainline-startup-notify', ...receipt }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const result = await main()
    console.log(JSON.stringify(result))
    if (['send_failed', 'notify_error'].includes(result.action)) process.exitCode = 3
  } catch (error) {
    console.error(`MAINLINE_STARTUP_NOTIFY_ERROR ${error.message}`)
    process.exitCode = 3
  }
}
