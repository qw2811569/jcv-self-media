#!/usr/bin/env node
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import test, { after } from 'node:test'

const toolsDir = path.dirname(fileURLToPath(import.meta.url))
const linter = path.join(toolsDir, 'lint-deliverable.mjs')
const workDir = mkdtempSync(path.join(tmpdir(), 'lint-deliverable-'))
after(() => rmSync(workDir, { recursive: true, force: true }))

// 每個 fixture 都補剛好一次「非投資建議」，否則免責規則會讓案子因為別的理由變紅，
// 測試就證明不了日期規則本身有沒有動作。
const DISCLAIMER = '<div>非投資建議</div>\n'

function lint(name, body, profile = 'card') {
  const file = path.join(workDir, name)
  writeFileSync(file, body + DISCLAIMER)
  const run = spawnSync('node', [linter, file, '--profile', profile], { encoding: 'utf8' })
  return { status: run.status, out: `${run.stdout}${run.stderr}` }
}

const dateErrors = (out) =>
  out.split('\n').filter((l) => l.includes('[日期]')).map((l) => l.replace(/^.*\[日期\] /, ''))

// 規則 6 的合約：中英兩種星期都合法，都要依日期重算。
// 依據 card-format-system.md §E.1（`(Thu)`／`(Fri)`／`星期四` 三種都列為合法，
// 管的是「程式算出來 vs 手打」不是語系）＋ 2026-07-30 三方定案。
//
// 曾經只收 ASCII，結果是所有歷史中文星期卡永久判紅，而且 main 上測試與實作對不上。
// 這張矩陣兩側都要有 witness：只收中文→英文案變紅；只收英文→中文案變紅。
// 2026-07-28 = 星期二 / Tue；2026-07-16 = 星期四 / Thu（§E.1 台積卡教訓那兩天）。
const CASES = [
  ['中文全形正確', '<div>截至 2026-07-28（星期二）</div>', []],
  ['中文省略「星期」前綴也收（舊卡）', '<div>截至 2026-07-28（二）</div>', []],
  ['英文正確', '<div>截至 2026-07-28(Tue)</div>', []],
  ['英文大小寫不拘', '<div>截至 2026-07-28(TUE)</div>', []],
  ['中文算錯要擋', '<div>截至 2026-07-28（星期三）</div>', ['2026-07-28 標（三）實為（二）']],
  ['英文算錯要擋', '<div>截至 2026-07-28(Wed)</div>', ['2026-07-28 標(Wed)實為(Tue)']],
  ['完全沒帶星期要擋', '<div>截至 2026-07-28</div>',
    ['2026-07-28 缺星期（(Ddd) 或（星期X）都可以）']],
  ['regression guard：歷史中文卡不得被判紅', '<div>2026-07-16（星期四）發的表</div>', []],
  ['同一行兩個日期，錯的那個要被點名',
    '<div>2026-07-16（星期四）發的表，用 2026-07-28（星期三）驗證</div>',
    ['2026-07-28 標（三）實為（二）']],
  // 七天全覆蓋：只測週二／週四的話，把星期表的「日」「一」對調測不出來（實測會綠）。
  ['中文星期表七天都要對',
    '<div>2026-07-26（星期日）2026-07-27（星期一）2026-07-28（星期二）2026-07-29（星期三）' +
    '2026-07-30（星期四）2026-07-31（星期五）2026-08-01（星期六）</div>', []],
  ['英文星期表七天都要對',
    '<div>2026-07-26(Sun) 2026-07-27(Mon) 2026-07-28(Tue) 2026-07-29(Wed) ' +
    '2026-07-30(Thu) 2026-07-31(Fri) 2026-08-01(Sat)</div>', []],
  // 日期本身不存在。Date.UTC 會把 2/31 正規化成 3/3，而 3/3 剛好是星期二——
  // 不做 round-trip 比對的話，一個不存在的日期配一個「對的」星期就靜默通過。
  ['不存在的日期要擋（正規化後星期剛好對）',
    '<div>截至 2026-02-31(Tue)</div>', ['2026-02-31 不是有效日期']],
  ['不存在的日期·中文', '<div>截至 2026-02-31（星期二）</div>', ['2026-02-31 不是有效日期']],
  // 只驗第一個後綴的話，前面掛對的、後面再掛錯的會靜默通過。
  ['雙後綴要擋（中文對＋英文錯）',
    '<div>截至 2026-07-28（星期二）(Wed)</div>',
    ['2026-07-28 掛了 2 個星期後綴（（星期二）(Wed)）']],
  ['雙後綴要擋（英文對＋中文錯）',
    '<div>截至 2026-07-28(Tue)（星期三）</div>',
    ['2026-07-28 掛了 2 個星期後綴（(Tue)（星期三））']],
  // 壞掉的星期後綴要報「格式錯」不是「缺星期」——後者會叫人去加一個他已經寫了的東西。
  ['半殘後綴：（星期）', '<div>截至 2026-07-28（星期）</div>',
    ['2026-07-28 星期後綴格式錯（（星期））']],
  ['半殘後綴：(Tu)', '<div>截至 2026-07-28(Tu)</div>', ['2026-07-28 星期後綴格式錯（(Tu)）']],
  ['全名後綴：(Tuesday)', '<div>截至 2026-07-28(Tuesday)</div>',
    ['2026-07-28 星期後綴格式錯（(Tuesday)）']],
  ['「週」不是合法前綴：（週二）', '<div>截至 2026-07-28（週二）</div>',
    ['2026-07-28 星期後綴格式錯（（週二））']],
  // 合法後綴串用 `*` 只吃連續的合法後綴，後面再掛一個壞的會被整個忽略。
  ['合法後綴後面再掛壞的·英文', '<div>截至 2026-07-28(Tue)(Tu)</div>',
    ['2026-07-28 星期後綴格式錯（(Tu)）']],
  ['合法後綴後面再掛壞的·全名', '<div>截至 2026-07-28(Tue)(Tuesday)</div>',
    ['2026-07-28 星期後綴格式錯（(Tuesday)）']],
  ['合法後綴後面再掛壞的·中文週', '<div>截至 2026-07-28（星期二）（週三）</div>',
    ['2026-07-28 星期後綴格式錯（（週三））']],
  ['合法後綴後面再掛壞的·半殘', '<div>截至 2026-07-28（星期二）（星期）</div>',
    ['2026-07-28 星期後綴格式錯（（星期））']],
  ['「禮拜」也是壞後綴', '<div>截至 2026-07-28（禮拜二）</div>',
    ['2026-07-28 星期後綴格式錯（（禮拜二））']],
  ['合法後綴後面掛「禮拜」', '<div>截至 2026-07-28（星期二）（禮拜三）</div>',
    ['2026-07-28 星期後綴格式錯（（禮拜三））']],
  // negative control：一般註記不是星期後綴，不能被誤判。
  // 用 `[A-Za-z]{3}` 當合法後綴的話，台股文案常見的三字母縮寫全會被吃成星期。
  ['一般註記不算星期後綴·中文', '<div>截至 2026-07-28（星期二）（更新）</div>', []],
  ['一般註記不算星期後綴·英文', '<div>截至 2026-07-28(Tue)(draft)</div>', []],
  ['財經三字母縮寫不算星期·ADR', '<div>截至 2026-07-28(Tue)(ADR)</div>', []],
  ['財經三字母縮寫不算星期·ETF', '<div>截至 2026-07-28(Tue)(ETF)</div>', []],
  ['財經三字母縮寫不算星期·YoY', '<div>截至 2026-07-28(Tue)(YoY)</div>', []],
  ['財經三字母縮寫不算星期·QoQ', '<div>截至 2026-07-28(Tue)(QoQ)</div>', []],
  ['時區縮寫不算星期·UTC', '<div>截至 2026-07-28(Tue)(UTC)</div>', []],
  ['以 sat 開頭但不是星期·Satellite', '<div>截至 2026-07-28(Tue)(Satellite)</div>', []],
  ['以 mon 開頭但不是星期·Monthly', '<div>截至 2026-07-28(Tue)(Monthly)</div>', []],
  ['以「週」開頭但不是星期·週報', '<div>截至 2026-07-28（星期二）（週報）</div>', []],
  ['以「週」開頭但不是星期·週期', '<div>截至 2026-07-28（星期二）（週期）</div>', []],
  ['跨行的第二筆錯誤也要抓到',
    '<div>2026-07-16（星期四）</div>\n<div>2026-07-28（星期三）</div>',
    ['2026-07-28 標（三）實為（二）']],
]

for (const [label, body, expected] of CASES) {
  test(`規則 6 · ${label}`, () => {
    const r = lint(`${label.replace(/[^\w]/g, '_')}.html`, `${body}\n`)
    assert.deepEqual(dateErrors(r.out), expected, r.out)
    if (expected.length === 0) assert.equal(r.status, 0, r.out)
    else assert.notEqual(r.status, 0, r.out)
  })
}

test('HTML 屬性裡的日期不算日期標籤', () => {
  // 屬性裡的檔名日期（data-source="…-2026-07-28-data.json"）不是給人看的標籤，
  // 掃了每張圖卡都會誤報，gate 很快就會被繞過。
  const r = lint(
    'attr-only.html',
    '<div data-source="weekly-scorecard-2026-07-28-data.json">\n<div>截至 2026-07-28（星期二）</div>\n',
  )
  assert.deepEqual(dateErrors(r.out), [], r.out)
  assert.equal(r.status, 0, r.out)
})

// ---------------------------------------------------------------------------
// FAN-STACK（voice §8.6 · 2026-08-17 三方定案 · sinceEp=47）
//
// 它只判「同一 delivery unit 內翻案句連用」，不判「這句有沒有材料托底」——
// 後者是語意判斷，做成幾何 proxy 就會變成塞個數字即可過關的假 gate
// （card-format-system.md:380 的 density gate 同型，同日立同日拆）。
// ---------------------------------------------------------------------------

const fanErrors = (out) => out.split('\n').filter((l) => l.includes('[FAN-STACK]'))

// draft 走 podcast profile，免責只能出現一次，所以 fixture 自帶收尾。
function lintDraft(epNo, body) {
  const dir = path.join(workDir, `ep${epNo}`)
  mkdirSync(dir, { recursive: true })
  const file = path.join(dir, 'draft.md')
  writeFileSync(file, `${body}\n\n這些是觀念分享，非投資建議。\n`)
  const run = spawnSync('node', [linter, file, '--profile', 'podcast'], { encoding: 'utf8' })
  return { status: run.status, out: `${run.stdout}${run.stderr}` }
}

// 兩個 pivot 都以「不是」開頭，match 起點就是字串起點，距離換算才不用扣偏移。
const PIVOT_A = '不是降息，是升息。'
const PIVOT_B = '不是利率本身，是另外一個數字。'
const PIVOT_A_LEN = 9 // normalize 後長度＝兩個 match start 的距離基底
// 填充字自己不含翻案族，也不含標點——normalize 只移除空白與 Markdown syntax。
const filler = (n) => '零'.repeat(Math.max(0, n))

test('FAN-STACK · 同段連用即紅（ep42:157→161 型）', () => {
  const r = lintDraft(47, `${PIVOT_A}${filler(117)}${PIVOT_B}`)
  assert.equal(fanErrors(r.out).length, 1, r.out)
  assert.notEqual(r.status, 0, r.out)
})

test('FAN-STACK · 200 是 inclusive：剛好 200 仍紅', () => {
  const r = lintDraft(47, `${PIVOT_A}${filler(200 - PIVOT_A_LEN)}${PIVOT_B}`)
  assert.equal(fanErrors(r.out).length, 1, r.out)
})

test('FAN-STACK · 相距 201 放行', () => {
  const r = lintDraft(47, `${PIVOT_A}${filler(201 - PIVOT_A_LEN)}${PIVOT_B}`)
  assert.deepEqual(fanErrors(r.out), [], r.out)
})

// EP31:53→55 是壓線真例：兩個 match 之間有 6 組 `**` bold delimiter。
// 若 normalization 保留 marker，距離會被灌大而錯翻 PASS。這支釘住
// 「Markdown syntax 必須在距離計數前移除」。
test('FAN-STACK · Markdown marker 不得灌大距離（EP31 壓線案的形狀）', () => {
  const bare = `${PIVOT_A}${filler(200 - PIVOT_A_LEN)}${PIVOT_B}`
  // 同樣的可見字數，但中間插入 6 組 `**`；保留 marker 會變 212 而錯翻 PASS。
  const marked = `${PIVOT_A}${filler(100 - PIVOT_A_LEN)}**零**零**零**零${filler(89)}${PIVOT_B}`
  assert.equal(fanErrors(lintDraft(47, bare).out).length, 1, '無 marker 版應紅')
  assert.equal(fanErrors(lintDraft(47, marked).out).length, 1, '有 marker 版必須同判——marker 不算距離')
})

test('FAN-STACK · 跨 delivery unit 不配對（EP35 假紅消除）', () => {
  // 標題候選 #2 與正文首句各自成 unit；normalize 距離很近，但不得配對。
  const r = lintDraft(
    47,
    ['## 標題候選', '', `1. ${PIVOT_A}`, '', '## 第一段：大盤週報', '', PIVOT_B].join('\n'),
  )
  assert.deepEqual(fanErrors(r.out), [], r.out)
})

test('FAN-STACK · 兩個標題候選之間也不配對', () => {
  const r = lintDraft(47, ['## 標題候選', '', `1. ${PIVOT_A}`, `2. ${PIVOT_B}`].join('\n'))
  assert.deepEqual(fanErrors(r.out), [], r.out)
})

test('FAN-STACK · `##` 換段不 reset 正文 unit（ep42 隔兩段仍同 unit）', () => {
  const r = lintDraft(47, [PIVOT_A, '', '## 第二段 · 上週開獎', '', PIVOT_B].join('\n'))
  assert.equal(fanErrors(r.out).length, 1, r.out)
})

test('FAN-STACK · sinceEp=47：EP46 不回溯、EP47 才判', () => {
  const body = `${PIVOT_A}${filler(117)}${PIVOT_B}`
  assert.deepEqual(fanErrors(lintDraft(46, body).out), [], 'EP46 應不判')
  assert.equal(fanErrors(lintDraft(47, body).out).length, 1, 'EP47 應判')
})

test('FAN-STACK · 單處翻案句放行（只判連用，不判有沒有材料）', () => {
  const r = lintDraft(47, `${PIVOT_A}${filler(400)}普通句子收尾。`)
  assert.deepEqual(fanErrors(r.out), [], r.out)
})

test('FAN-STACK · 「表面…盤面」形要抓得到（ep41:32 漏抓案）', () => {
  // Qwen R1 的 regex 只接「其實／實際／實則」，這句用「盤面演的是」所以漏。
  // 拔掉 `盤面` 終止詞這支就會轉綠——它是該分支的齒痕。
  const r = lintDraft(47, `表面上大家都在等聯準會，盤面演的是亞洲科技股先跑。${filler(50)}${PIVOT_A}`)
  assert.equal(fanErrors(r.out).length, 1, r.out)
})
