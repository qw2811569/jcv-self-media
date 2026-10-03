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

// 以下兩支 regex 是**增量警報，不是封閉保證**：換行、註解、解構別名都穿得過（Codex R12／R13）。封閉保證在
// previous-friday-callers.test.mjs 的行為 witness，新呼叫點的發現靠本檔最後的 registry 讀取者清單。
// 新增第八份「自己用 slot_type=fri＋air_date 比較找上一個週五」會讓這支紅。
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

// Codex R12 H1：上一支只認 `slot_type === 'fri'`＋`air_date <`，`slot_type !== 'wed'`＋`current.airDate > entry.air_date`
// 這種另寫的查找就穿過去。這支換錨點：registry 列的 `X.air_date` 被拿來比大小或排序（本集自己的
// `registry.air_date` 不算）。同樣只是警報：換行／註解／解構別名都看不到（Codex R13 實測穿過）。現有的合法用途
// 逐行登記原文與理由，那行一改就紅，要重新判斷。
const ROW_DATE_ORDERING_DECLARED = new Map([
  ['tools/build-cowork-brief.mjs', new Map([
    ['      && entry.air_date < airDate)', '前集實錄回看：不分集型找最近已上架集，同日以集號定先後，不吃列順序'],
    ['    .sort((a, b) => b[1].air_date.localeCompare(a[1].air_date)', '同上一行的排序（下一行接集號 tie-break）'],
  ])],
  ['tools/check-industry-q4-due.mjs', new Map([
    ["  if (today >= entry.air_date) throw Error('T−1 到期提醒不得用錄音日取代週二判定')", '本集錄音日與今天比，不是找前集'],
  ])],
  ['tools/check-replay-isolation.mjs', new Map([
    ["  if (builtDay <= r.air_date) fail('REPLAY_NOT_HISTORICAL')", 'replay 建置日與該集播出日比'],
  ])],
  ['tools/lib/podcast-author-policy.mjs', new Map([
    ['  return cutoff && /^\\d{4}-\\d{2}-\\d{2}$/u.test(entry?.air_date ?? \'\') && entry.air_date >= cutoff', '單集與主筆切換日比'],
  ])],
  ['tools/lib/research-mainline-preflight.mjs', new Map([
    ["  const pastFridayDeadline = row.slot_type === 'fri' && row.air_date < local.date", '這一列週五的截止日過了沒'],
  ])],
  ['tools/lib/review-projection.mjs', new Map([
    ['      && typeof entry.air_date === \'string\' && entry.air_date >= from && entry.air_date <= through)', '日期區間內的集數清單'],
    ['    .sort((a, b) => b.air_date.localeCompare(a.air_date) || Number(EP.exec(b.EP.toLowerCase())[1]) - Number(EP.exec(a.EP.toLowerCase())[1]))', '同上清單排序，同日以集號定先後'],
  ])],
  ['tools/prepare-industry-map-week.mjs', new Map([
    ['  if (TAIPEI_DATE.format(published) < entry.air_date) throw new Error(`${label} 上架日早於 air_date ${entry.air_date}`)', '上架日與該集播出日比'],
  ])],
])
const ROW_DATE_ORDERING = [
  /\.air_date\s*(<=?|>=?)(?![=>])/u,
  /(?<![=<>-])(<=?|>=?)\s*[\w.?[\]'"]*\.air_date\b/u,
  /\.air_date\)?\.localeCompare\(|localeCompare\([^)]*\.air_date/u,
]
export const rowDateOrderingHits = (file, text) => text.split('\n').flatMap((line, index) => {
  const masked = line.replace(/registry\??\.air_date/gu, 'REGISTRY_SELF_DATE')
  if (!ROW_DATE_ORDERING.some((pattern) => pattern.test(masked))) return []
  if (ROW_DATE_ORDERING_DECLARED.get(file)?.has(line)) return []
  return [`${file}:${index + 1}: ${line.trim()}`]
})

test('R12 H1：registry 列的 air_date 只在 previous-friday.mjs 比大小／排序；其他用途逐行登記', () => {
  const podcastDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
  const files = execFileSync('git', ['ls-files', '--', 'tools/*.mjs', 'tools/**/*.mjs'], { cwd: podcastDir, encoding: 'utf8' })
    .split('\n').filter((file) => file && !file.endsWith('.test.mjs') && file !== 'tools/lib/previous-friday.mjs')
  assert.ok(files.length > 50, `只掃到 ${files.length} 個檔，掃描範圍不對`)
  const hits = files.flatMap((file) => rowDateOrderingHits(file, fs.readFileSync(path.join(podcastDir, file), 'utf8')))
  assert.deepEqual(hits, [])
  for (const [file, lines] of ROW_DATE_ORDERING_DECLARED) {
    const text = fs.readFileSync(path.join(podcastDir, file), 'utf8').split('\n')
    for (const line of lines.keys()) assert.ok(text.includes(line), `登記的那行已改，重新判斷：${file}：${line.trim()}`)
  }
})

test('R12 H1 gate 的牙齒：Codex 另寫的查找、舊版七處各自的寫法都會被抓到', () => {
  const codexR12 = [
    "Object.entries(rows).filter(([, entry]) => entry.slot_type !== 'wed')",
    '  .filter(([, entry]) => current.airDate > entry.air_date)',
    '  .sort((a, b) => b[1].air_date.localeCompare(a[1].air_date)).at(0)?.[0]',
  ].join('\n')
  assert.equal(rowDateOrderingHits('tools/lib/author-prepare-digest.mjs', codexR12).length, 2)
  const old = [
    "    .filter(([, entry]) => entry?.slot_type === 'fri' && entry.air_date < airDate)",
    '    .sort((a, b) => a[1].air_date.localeCompare(b[1].air_date)).at(-1)?.[0] ?? null',
    '      && entry.air_date < contract.registry.air_date)',
    "    .filter((item) => item.slot_type === 'fri' && item.air_date < current.air_date)",
    '    .sort((a, b) => b.air_date.localeCompare(a.air_date))[0]',
  ]
  for (const line of old) assert.equal(rowDateOrderingHits('tools/x.mjs', line).length, 1, line)
  // 本集自己的播出日不算：check-friday-events 拿事件日跟 contract.registry.air_date 比是合法的。
  assert.deepEqual(rowDateOrderingHits('tools/x.mjs', '    if (event.date > contract.registry.air_date) {'), [])
})

// Codex R13 H1：語法 gate 連兩輪被普通寫法穿過，改成「行為 witness＋讀取者清單」。會找上一個週五的呼叫點逐一登記
// 它的行為 witness（previous-friday-callers.test.mjs 或 deadline 測試裡的標題），而且必須真的 import 唯一 resolver；
// 其餘讀 registry 的檔 2026-10-03 依 slot_type／air_date 排序比較的全掃（R12／R13 Claude 附 grep 原文）判定不找前集；
// R14 換成欄位錨點後多出的 11 個檔，air_date 只用在單一集或本集日期的比較，同樣不找前集。
// 新檔開始讀 registry 就紅：判斷它會不會找上一個週五——會，就改用 resolvePriorFriday 並補 witness；不會，就登記在
// OTHER_REGISTRY_READERS。這份清單只會在「新增讀取者」時提醒，既有檔內新增的查找仍靠上面的警報與 review。
const PRIOR_FRIDAY_CALLERS = new Map([
  ['tools/lib/friday-fixed-units.mjs', ['previous-friday-callers.test.mjs', 'friday-fixed-units：同日兩集沒有前集']],
  ['tools/check-friday-events.mjs', ['previous-friday-callers.test.mjs', 'check-friday-events：同日兩集回 source=null']],
  ['tools/podcast-recording-preflight.mjs', ['previous-friday-callers.test.mjs', 'recording-preflight：同日兩集要 Code 處理']],
  ['tools/lib/weekly-taiwan-watch-gate.mjs', ['previous-friday-callers.test.mjs', 'weekly gate（公開入口）：同日兩集只報 ambiguity']],
  ['tools/lib/author-prepare-digest.mjs', ['previous-friday-callers.test.mjs', 'author-prepare-digest：同日兩集不把任一集']],
  ['tools/lib/acceptance-identity.mjs', ['previous-friday-callers.test.mjs', 'acceptance-identity：列順序不改身分']],
  ['tools/podcast-recording-deadline.mjs', ['podcast-recording-deadline.test.mjs', 'R11 H1：上一個週五同一天兩集']],
])
const OTHER_REGISTRY_READERS = new Set([
  'tools/build-cowork-brief.mjs',
  'tools/check-active-episode-date.mjs',
  'tools/check-biaotai-scan-capability.mjs',
  'tools/check-cowork-brief.mjs',
  'tools/check-editorial-intake.mjs',
  'tools/check-fixed-units.mjs',
  'tools/check-industry-map-curriculum.mjs',
  'tools/check-industry-q4-due.mjs',
  'tools/check-post-close-witness.mjs',
  'tools/check-production-receipt.mjs',
  'tools/check-replay-isolation.mjs',
  'tools/check-research-mainline-strategy.mjs',
  'tools/collect-editorial-intake.mjs',
  'tools/cowork-session-guard.mjs',
  'tools/delivery-drill-fixture.mjs',
  'tools/ensure-production-episode.mjs',
  'tools/ep-deliverables.check-all.mjs',
  'tools/lib/card-registry-source.mjs',
  'tools/lib/editorial-intake.mjs',
  'tools/lib/episode-contract.mjs',
  'tools/lib/friday-selection-authority.mjs',
  'tools/lib/podcast-author-policy.mjs',
  'tools/lib/production-notify.mjs',
  'tools/lib/production-receipt.mjs',
  'tools/lib/q1-sector-confirmation.mjs',
  'tools/lib/research-mainline-job.mjs',
  'tools/lib/research-mainline-preflight.mjs',
  'tools/lib/review-projection.mjs',
  'tools/lib/strategy-evaluation-loop.mjs',
  'tools/notify-research-mainline-startup.mjs',
  'tools/podcast-biaotai-preview.mjs',
  'tools/preflight-new-call.mjs',
  'tools/prepare-cowork-materials.mjs',
  'tools/prepare-friday-release.mjs',
  'tools/prepare-research-mainline-calendar.mjs',
  'tools/prepare-reveal-inputs.mjs',
  'tools/prepare-shared-research.mjs',
  'tools/promote-audience-brief.mjs',
  'tools/record-research-mainline-missed.mjs',
  'tools/render-friday-carousel-draft.mjs',
  'tools/rollover-episode-registry.mjs',
  'tools/run-cowork-handoff.mjs',
  'tools/run-podcast-author-job.mjs',
  'tools/run-podcast-card-job.mjs',
  'tools/run-podcast-delivery-job.mjs',
  'tools/run-podcast-inbox-job.mjs',
  'tools/run-podcast-production-tick.mjs',
  'tools/run-podcast-release-job.mjs',
  'tools/run-slot.mjs',
  'tools/run-weekly-scorecard.mjs',
  'tools/vendor/cowork-brief-validator.mjs',
])
// 讀取者的錨點（Codex R14）：只認檔名、`registry.episodes`、`episodeRegistry` 三種字樣時，「呼叫端傳路徑、解構 episodes」
// 的 helper 一個字樣都沒有。registry 列一定要讀 `air_date` 與 `slot_type` 才找得到上一個週五，所以同一檔裡兩個欄位名
// 都出現（點號、中括號、解構都算）也算讀取者。動態拼出欄位名（'air' + '_date'）看不到，那是刻意規避，靠 review。
const REGISTRY_READ_TEXT = /episode-registry\.json|registry\??\.episodes|episodeRegistry/u
const readsRegistry = (text) => REGISTRY_READ_TEXT.test(text) || (/\bair_date\b/u.test(text) && /\bslot_type\b/u.test(text))

test('R13 H1：讀 registry 的檔都登記過；找上一個週五的呼叫點都有行為 witness 且用唯一 resolver', () => {
  const podcastDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
  const files = execFileSync('git', ['ls-files', '--', 'tools/*.mjs', 'tools/**/*.mjs'], { cwd: podcastDir, encoding: 'utf8' })
    .split('\n').filter((file) => file && !file.endsWith('.test.mjs') && file !== 'tools/lib/previous-friday.mjs')
  const readers = files.filter((file) => readsRegistry(fs.readFileSync(path.join(podcastDir, file), 'utf8')))
  assert.deepEqual(readers.filter((file) => !PRIOR_FRIDAY_CALLERS.has(file) && !OTHER_REGISTRY_READERS.has(file)), [],
    '新的 registry 讀取者：會找上一個週五就改用 resolvePriorFriday 並在 previous-friday-callers.test.mjs 補 witness，不會就登記 OTHER_REGISTRY_READERS')
  const declared = [...PRIOR_FRIDAY_CALLERS.keys(), ...OTHER_REGISTRY_READERS]
  assert.deepEqual(declared.filter((file) => !readers.includes(file)), [], '登記的檔已不再讀 registry，清單要跟著改')
  for (const [file, [testFile, title]] of PRIOR_FRIDAY_CALLERS) {
    assert.match(fs.readFileSync(path.join(podcastDir, file), 'utf8'), /from ['"][./]*(?:lib\/)?previous-friday\.mjs['"]/u, `${file} 沒有用唯一 resolver`)
    assert.ok(fs.readFileSync(path.join(podcastDir, 'tools', testFile), 'utf8').includes(`test('${title}`), `${file} 的行為 witness 不見了：${title}`)
  }
})
