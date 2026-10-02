import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { priorFridayCandidates, resolvePriorFriday } from './previous-friday.mjs'

const row = (episode, air_date, extra = {}) => ({ episode, air_date, slot_type: 'fri', status: 'published', ...extra })
const current = { airDate: '2026-10-09', episode: 62 }

test('勝出者是最晚的前一個週五；週三、取消、未來、集號不早於本集的都不算', () => {
  const episodes = {
    ep56: row(56, '2026-09-18'), ep58: row(58, '2026-09-25'), ep59: row(59, '2026-09-30', { slot_type: 'wed' }),
    ep60: row(60, '2026-10-02', { status: 'cancelled' }), ep63: row(63, '2026-10-03'), ep64: row(64, '2026-10-16'),
  }
  const { prior, ambiguous } = resolvePriorFriday(episodes, current)
  assert.equal(prior.episodeArg, 'ep58')
  assert.equal(ambiguous, null)
})

test('R11 H1：同一天兩集是 ambiguous；registry 列順序反過來結論不變', () => {
  const forward = { ep58: row(58, '2026-10-02'), ep60: row(60, '2026-10-02'), ep56: row(56, '2026-09-25') }
  const reversed = Object.fromEntries(Object.entries(forward).reverse())
  for (const episodes of [forward, reversed]) {
    const { prior, ambiguous } = resolvePriorFriday(episodes, current)
    assert.equal(prior, null)
    assert.deepEqual(ambiguous, ['ep58', 'ep60'])
  }
  assert.deepEqual(priorFridayCandidates(forward, current).map((c) => c.episodeArg),
    priorFridayCandidates(reversed, current).map((c) => c.episodeArg))
})

test('較早的日子同一天兩集不影響勝出者（只有最晚那天要唯一）', () => {
  const episodes = { ep54: row(54, '2026-09-18'), ep55: row(55, '2026-09-18'), ep58: row(58, '2026-10-02') }
  assert.equal(resolvePriorFriday(episodes, current).prior.episodeArg, 'ep58')
})

test('本集資料不完整就丟錯，不默默放寬過濾', () => {
  assert.throws(() => resolvePriorFriday({}, { airDate: '2026-10-09' }), /PRIOR_FRIDAY_CURRENT_INVALID/u)
  assert.throws(() => resolvePriorFriday({}, { airDate: '10/9', episode: 62 }), /PRIOR_FRIDAY_CURRENT_INVALID/u)
})

// 新增第八份「自己用 slot_type=fri＋air_date 比較找上一個週五」會讓這支紅：唯一 resolver 不能只是建議。
// 掃描窗是 slot_type 那行起 6 行（遇到下一個 slot_type 判斷就截止），跨行寫法（舊 check-friday-events）也看得到。例外逐條登記「那一行的原文＋理由」，
// 那行一改這支就紅，要重新判斷，不是永久放行。
const NOT_A_PRIOR_FRIDAY_LOOKUP = new Map([
  ['tools/lib/research-mainline-preflight.mjs', ["  const pastFridayDeadline = row.slot_type === 'fri' && row.air_date < local.date",
    '判斷「這一列週五的截止日過了沒」，不是在找上一個週五']],
])
test('tools/ 裡沒有別處自己用 slot_type=fri＋air_date 比較找上一個週五', () => {
  const podcastDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
  const files = execFileSync('git', ['ls-files', '--', 'tools/*.mjs', 'tools/**/*.mjs'], { cwd: podcastDir, encoding: 'utf8' })
    .split('\n').filter((file) => file && !file.endsWith('.test.mjs') && file !== 'tools/lib/previous-friday.mjs')
  assert.ok(files.length > 50, `只掃到 ${files.length} 個檔，掃描範圍不對`)
  const hits = []
  for (const file of files) {
    const lines = fs.readFileSync(path.join(podcastDir, file), 'utf8').split('\n')
    lines.forEach((line, index) => {
      if (!/slot_type === ['"]fri['"]/u.test(line)) return
      // 窗口到下一個 slot_type 判斷為止，不把隔壁那行自己的比較算到這一行頭上。
      const next = lines.slice(index + 1, index + 6).findIndex((other) => /slot_type ===/u.test(other))
      const window = lines.slice(index, next === -1 ? index + 6 : index + 1 + next)
      if (window.some((other) => /air_date </u.test(other))) {
        const exempt = NOT_A_PRIOR_FRIDAY_LOOKUP.get(file)
        if (!exempt || exempt[0] !== line) hits.push(`${file}:${index + 1}: ${line.trim()}`)
      }
    })
  }
  assert.deepEqual(hits, [])
  for (const [file, [line]] of NOT_A_PRIOR_FRIDAY_LOOKUP) {
    assert.ok(fs.readFileSync(path.join(podcastDir, file), 'utf8').split('\n').includes(line), `例外那行已改，重新判斷：${file}`)
  }
})
