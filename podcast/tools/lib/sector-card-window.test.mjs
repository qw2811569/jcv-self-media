import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import {
  evaluateSectorCardDayTitle,
  sectorCardTitle,
  tradingSessionDates,
} from './sector-card-window.mjs'

const generatorSource = fs.readFileSync(
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../gen-sector-card.mjs'),
  'utf8',
)

const relativeLuminance = (hex) => {
  const channels = hex.match(/[0-9a-f]{2}/gi).map((value) => Number.parseInt(value, 16) / 255)
  const linear = channels.map((value) => (
    value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  ))
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]
}

const contrastRatio = (left, right) => {
  const [lighter, darker] = [relativeLuminance(left), relativeLuminance(right)]
    .sort((a, b) => b - a)
  return (lighter + 0.05) / (darker + 0.05)
}

const windowOf = (baseline_date, session_dates) => ({
  baseline_date,
  session_dates,
  as_of: session_dates.at(-1),
})

test('renderer title uses Chinese day count for two-day and five-day windows', () => {
  assert.equal(
    sectorCardTitle(windowOf('2026-08-03', ['2026-08-04', '2026-08-05'])),
    '這兩天還站著的是誰',
  )
  assert.equal(
    sectorCardTitle(windowOf('2026-07-29', [
      '2026-07-30',
      '2026-07-31',
      '2026-08-03',
      '2026-08-04',
      '2026-08-05',
    ])),
    '這五天還站著的是誰',
  )
})

test('card gate rejects a stale three-day title when data has two sessions', () => {
  const errors = evaluateSectorCardDayTitle(
    '這三天還站著的是誰',
    windowOf('2026-08-03', ['2026-08-04', '2026-08-05']),
  )
  assert.match(errors.join('\n'), /卡面寫「這三天」.*「這兩天」/)
})

test('session dates must be ordered, unique, after baseline, and end at as_of', () => {
  assert.throws(
    () => tradingSessionDates({
      baseline_date: '2026-07-31',
      session_dates: ['2026-08-05', '2026-08-04'],
      as_of: '2026-08-05',
    }),
    /遞增/,
  )
})

test('weak bar fill keeps at least 3:1 contrast against its track', () => {
  const root = generatorSource.match(/:root\{(?<tokens>[^}]*)\}/)?.groups?.tokens
  assert.ok(root, 'generator 缺 :root palette')
  const tokens = Object.fromEntries(
    [...root.matchAll(/(?<name>--[\w-]+):(?<value>#[0-9A-Fa-f]{6})/g)]
      .map(({ groups }) => [groups.name, groups.value]),
  )
  const fillToken = generatorSource
    .match(/\.r\.dn \.bar i\{background:var\((?<token>--[\w-]+)\)\}/)?.groups?.token
  assert.ok(fillToken, 'generator 缺弱勢 bar 填色規則')
  assert.ok(tokens[fillToken], `generator palette 缺 ${fillToken}`)
  assert.ok(tokens['--track'], 'generator palette 缺 --track')

  const ratio = contrastRatio(tokens[fillToken], tokens['--track'])
  assert.ok(
    ratio >= 3,
    `弱勢 bar ${fillToken} ${tokens[fillToken]} 對 --track ${tokens['--track']} 僅 ${ratio.toFixed(2)}:1`,
  )
})
