import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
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
  const files = execFileSync('git', ['ls-files', '-z', '--', 'tools/*.mjs', 'tools/**/*.mjs'], { cwd: podcastDir, encoding: 'utf8' })
    .split('\0').filter((file) => file && !file.endsWith('.test.mjs') && file !== 'tools/lib/previous-friday.mjs')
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
  const files = execFileSync('git', ['ls-files', '-z', '--', 'tools/*.mjs', 'tools/**/*.mjs'], { cwd: podcastDir, encoding: 'utf8' })
    .split('\0').filter((file) => file && !file.endsWith('.test.mjs') && file !== 'tools/lib/previous-friday.mjs')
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

// Codex R13–R15 H1：封閉保證在 previous-friday-callers.test.mjs 的行為 witness；這支負責「新模組一定被看到」。
// R14、R15 兩輪都用內容錨點找讀取者（字樣、再加欄位名），兩輪都被普通 helper 穿過（傳路徑＋解構、只靠 weekday）。
// 所以不再猜內容：tools 底下每個已版控的程式檔（.mjs／.js／.cjs／.py／.sh，測試除外）都在
// tools/previous-friday-inventory.json 分類，新增沒分類就紅。R16：只列 .mjs 時，新 Python reader 由已登記的 .mjs adapter
// 或 shell 入口呼叫就完全看不到——本 repo 本來就這樣跑 public-release-context.py、scan_biaotai.py、post-close-trigger.sh。
// 範圍外：tools 以外的程式、plist 裡內嵌的指令。
// 三類各有機械條件：callers 要 import 唯一 resolver＋有行為 witness；registry_field_users 檔案真的含 registry 字樣
// 或欄位名；no_registry_fields 檔案裡一個 registry 欄位名或檔名字樣都沒有。
const REGISTRY_TEXT = /episode-registry\.json|registry\??\.episodes|episodeRegistry/u
const REGISTRY_FIELD = /\b(air_date|slot_type|previous_published_episode)\b/u
const PROGRAM = /\.(mjs|js|cjs|py|sh)$/u
const TEST_FILE = /\.test\.(mjs|js|cjs)$|(^|\/)test_[^/]*\.py$|_test\.py$/u
// -z：Git 預設把中文路徑加引號並八進位跳脫，副檔名比對會漏（Codex R17）。
export const programFiles = (podcastDir) => execFileSync('git', ['ls-files', '-z', '--', 'tools'], { cwd: podcastDir, encoding: 'utf8' })
  .split('\0').filter((file) => PROGRAM.test(file) && !TEST_FILE.test(file) && file !== 'tools/lib/previous-friday.mjs')
export function inventoryProblems(podcastDir, inventory, files) {
  const problems = []
  // callers／registry_field_users／no_registry_fields 互斥；own_rule_lookups 記的是函式，同一檔可以同時呼叫 resolver
  // （列 callers）又有自己規則的查找（R18：build-cowork-brief），但有自訂查找就不能再說它只是讀欄位或沒碰 registry。
  const exclusive = [Object.keys(inventory.callers), Object.keys(inventory.registry_field_users), inventory.no_registry_fields].flat()
  if (new Set(exclusive).size !== exclusive.length) problems.push('同一模組出現在兩類')
  const ownRuleFiles = Object.keys(inventory.own_rule_lookups)
  for (const file of ownRuleFiles.filter((item) => item in inventory.registry_field_users || inventory.no_registry_fields.includes(item))) {
    problems.push(`${file} 有自己規則的前集查找，不能同時列 registry_field_users／no_registry_fields`)
  }
  const declared = [...new Set([...exclusive, ...ownRuleFiles])]
  for (const file of files.filter((item) => !declared.includes(item))) {
    problems.push(`新模組沒有分類：${file}——會自己找上一個週五就改用 resolvePriorFriday、列進 callers 並在 previous-friday-callers.test.mjs 補 witness；不會就依內容列 registry_field_users（寫判定依據）或 no_registry_fields`)
  }
  for (const file of declared.filter((item) => !files.includes(item))) problems.push(`清單裡的模組已不存在：${file}`)
  const read = (file) => fs.readFileSync(path.join(podcastDir, file), 'utf8')
  for (const [file, { witness_test: testFile, witness_title: title }] of Object.entries(inventory.callers)) {
    if (!files.includes(file)) continue
    // 唯一 resolver 是 JS；非 JS 的程式要找上一個週五，必須改成呼叫 JS 那一層，不能列成 caller 了事。
    if (!/\.(mjs|js|cjs)$/u.test(file)) problems.push(`${file} 不是 JS：找上一個週五要經 lib/previous-friday.mjs`)
    else if (!/from ['"][./]*(?:lib\/)?previous-friday\.mjs['"]/u.test(read(file))) problems.push(`${file} 沒有用唯一 resolver`)
    if (!fs.readFileSync(path.join(podcastDir, 'tools', testFile), 'utf8').includes(`test('${title}`)) problems.push(`${file} 的行為 witness 不見了：${title}`)
  }
  // 自己規則的前集查找：函式要真的在檔案裡、規則要寫明、行為測試要存在（R17：codebase-memory 盤點找到兩個）。
  for (const [file, lookups] of Object.entries(inventory.own_rule_lookups)) {
    if (!files.includes(file)) continue
    if (!Array.isArray(lookups) || lookups.length === 0) { problems.push(`${file} 的 own_rule_lookups 必須是非空陣列`); continue }
    const text = read(file)
    for (const { function: name, rule, witness_test: testFile, witness_title: title } of lookups) {
      if (typeof rule !== 'string' || !rule.trim()) problems.push(`${file} 缺規則說明`)
      // Python 用 def（R18：script-vs-delivery.py 的 pick_latest_before）；名稱只收識別字，免得 regex 被名稱本身改寫。
      const definition = !/^[A-Za-z_$][\w$]*$/u.test(name ?? '') ? null
        : file.endsWith('.py') ? new RegExp(`^\\s*def ${name}\\(`, 'mu') : new RegExp(`function ${name.replaceAll('$', '\\$')}\\(`, 'u')
      if (!definition?.test(text)) problems.push(`${file} 找不到函式 ${name}`)
      if (!fs.readFileSync(path.join(podcastDir, 'tools', testFile), 'utf8').includes(`test('${title}`)) problems.push(`${file} 的行為測試不見了：${title}`)
    }
  }
  for (const [file, basis] of Object.entries(inventory.registry_field_users)) {
    if (!files.includes(file)) continue
    if (typeof basis !== 'string' || !basis.trim()) problems.push(`${file} 缺判定依據`)
    const text = read(file)
    if (!REGISTRY_TEXT.test(text) && !REGISTRY_FIELD.test(text)) problems.push(`${file} 已不含 registry 字樣或欄位名，改列 no_registry_fields`)
  }
  for (const file of inventory.no_registry_fields) {
    if (!files.includes(file)) continue
    const text = read(file)
    if (REGISTRY_TEXT.test(text) || REGISTRY_FIELD.test(text)) problems.push(`${file} 含 registry 字樣或欄位名，不能列 no_registry_fields`)
  }
  return problems
}

test('R15／R16 H1：tools 下每個程式檔都分類過；找上一個週五的模組都用唯一 resolver 且有行為 witness', () => {
  const podcastDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
  const files = programFiles(podcastDir)
  assert.ok(files.length > 200, `只掃到 ${files.length} 個程式檔，掃描範圍不對`)
  assert.ok(files.some((file) => file.endsWith('.py')) && files.some((file) => file.endsWith('.sh')), 'Python／shell 沒進枚舉')
  const inventory = JSON.parse(fs.readFileSync(path.join(podcastDir, 'tools/previous-friday-inventory.json'), 'utf8'))
  assert.equal(inventory.schema, 'previous-friday-inventory/v1')
  assert.deepEqual(inventoryProblems(podcastDir, inventory, files), [])
})

// Codex R17：中文檔名的新 Python reader 經已分類的 adapter 執行，枚舉卻看不到——Git 預設把非 ASCII 路徑加引號。
// 在暫存 repo 裡重現：原始中文路徑要列得出來、reader 沒分類或硬塞 no_registry_fields 都紅、合法中文非讀取者可分類。
const R16_PYTHON_READER = "import json, sys\nfrom datetime import date\ndef choose(data_file, current):\n    with open(data_file) as f: items=json.load(f)['episodes']\n    rows=[(key,row) for key,row in items.items()\n          if date.fromisoformat(row['air_date']).weekday()==4\n          and row['status']!='cancelled' and row['episode']<current['episode']\n          and row['air_date']<current['airDate']]\n    return sorted(rows,key=lambda item:item[1]['air_date'],reverse=True)[0][0] if rows else None\nif __name__=='__main__': print(json.dumps(choose(sys.argv[1],json.loads(sys.argv[2]))))\n"
test('R17 H1：中文檔名的新程式檔照樣被枚舉、照內容分類', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-quoted-path-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const git = (...args) => execFileSync('git', ['-c', 'core.quotePath=true', ...args], { cwd: root, encoding: 'utf8' })
  git('init', '-q')
  fs.mkdirSync(path.join(root, 'tools', 'lib'), { recursive: true })
  fs.writeFileSync(path.join(root, 'tools', 'lib', '前週五來源.py'), R16_PYTHON_READER)
  fs.writeFileSync(path.join(root, 'tools', '說明工具.mjs'), 'export const note = () => \'只排版說明文字\'\n')
  git('add', '-A')
  assert.match(git('ls-files', '--', 'tools'), /"tools\/lib\/\\\d{3}/u, '前提：Git 真的把中文路徑加了引號')
  const files = programFiles(root)
  assert.deepEqual(files.sort(), ['tools/lib/前週五來源.py', 'tools/說明工具.mjs'])
  const empty = { callers: {}, own_rule_lookups: {}, registry_field_users: {}, no_registry_fields: [] }
  const unclassified = inventoryProblems(root, empty, files)
  assert.equal(unclassified.filter((problem) => problem.startsWith('新模組沒有分類')).length, 2, unclassified.join('\n'))
  const forced = inventoryProblems(root, { ...empty, no_registry_fields: files }, files)
  assert.deepEqual(forced, ['tools/lib/前週五來源.py 含 registry 字樣或欄位名，不能列 no_registry_fields'])
  assert.deepEqual(inventoryProblems(root, { ...empty, registry_field_users: { 'tools/lib/前週五來源.py': 'review' }, no_registry_fields: ['tools/說明工具.mjs'] }, files), [])
})

// Codex R18：同一檔可以同時呼叫 resolver 又有自己規則的查找；Python 查找用 def；自訂查找不能藏在 no_registry_fields。
test('R18 H1：own_rule_lookups 一檔多函式、可與 callers 重疊、Python 用 def；不能同時列 no_registry_fields', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-own-rule-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.mkdirSync(path.join(root, 'tools', 'lib'), { recursive: true })
  const put = (relative, text) => fs.writeFileSync(path.join(root, relative), text)
  put('tools/brief.mjs', "import { resolvePriorFriday } from './lib/previous-friday.mjs'\nexport function latestActual() {}\nexport function parentFriday() { return resolvePriorFriday }\n")
  put('tools/compare.py', 'def pick_latest_before(podcast_dir, before):\n    return None\n')
  put('tools/witness.test.mjs', "test('brief 同日兩集', () => {})\ntest('brief 自訂查找', () => {})\ntest('compare 最近一集', () => {})\n")
  const files = ['tools/brief.mjs', 'tools/compare.py']
  const lookup = (name, title) => ({ function: name, rule: 'fixture rule', witness_test: 'witness.test.mjs', witness_title: title })
  const inventory = {
    callers: { 'tools/brief.mjs': { witness_test: 'witness.test.mjs', witness_title: 'brief 同日兩集' } },
    own_rule_lookups: {
      'tools/brief.mjs': [lookup('latestActual', 'brief 自訂查找')],
      'tools/compare.py': [lookup('pick_latest_before', 'compare 最近一集')],
    },
    registry_field_users: {}, no_registry_fields: [],
  }
  assert.deepEqual(inventoryProblems(root, inventory, files), [])
  const withMissing = { ...inventory, own_rule_lookups: { ...inventory.own_rule_lookups,
    'tools/compare.py': [lookup('pick_latest_before', 'compare 最近一集'), lookup('pick_other', 'compare 最近一集')] } }
  assert.deepEqual(inventoryProblems(root, withMissing, files), ['tools/compare.py 找不到函式 pick_other'])
  // JS 的 function 寫法不能讓 Python 檔過關，反之亦然。
  const jsStyle = { ...inventory, own_rule_lookups: { ...inventory.own_rule_lookups, 'tools/brief.mjs': [lookup('pick_latest_before', 'brief 自訂查找')] } }
  assert.deepEqual(inventoryProblems(root, jsStyle, files), ['tools/brief.mjs 找不到函式 pick_latest_before'])
  const hidden = { ...inventory, no_registry_fields: ['tools/compare.py'] }
  assert.deepEqual(inventoryProblems(root, hidden, files), ['tools/compare.py 有自己規則的前集查找，不能同時列 registry_field_users／no_registry_fields'])
  const empty = { ...inventory, own_rule_lookups: { ...inventory.own_rule_lookups, 'tools/compare.py': [] } }
  assert.deepEqual(inventoryProblems(root, empty, files), ['tools/compare.py 的 own_rule_lookups 必須是非空陣列'])
})
