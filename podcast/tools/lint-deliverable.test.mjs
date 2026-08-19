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
// ENTITY-FIRST 未辨識信源例外（card profile）
//
// detector 只找窄候選；hard fail 的對象是「research 有沒有對應證據」，不是讓 regex
// 判斷新聞主體應不應具名。ep28-46 prototype 命中 EP38／EP46 兩處，語料內
// TP=2、FP=0；但裸 `region+role` 會誤殺「麥格理是美系券商」這類具名描述，
// 所以 hard gate 只留「未具名／匿名」與 EP46 exact regression guard；某家／另一家
// 通用詞與寬抓「一家／這家公司」都可能是觀念泛稱，不進 hard gate。
// ---------------------------------------------------------------------------

const entityErrors = (out) => out.split('\n').filter((l) => l.includes('[ENTITY-FIRST]'))
let entityFixtureNo = 0

function lintEntity(html, research = null, epNo = 46, cardTag = 'section', ancestor = '') {
  entityFixtureNo += 1
  const episodeDir = path.join(workDir, `entity-${entityFixtureNo}`, ancestor, `ep${epNo}`)
  const cardDir = path.join(episodeDir, '目標價')
  mkdirSync(cardDir, { recursive: true })
  const file = path.join(cardDir, 'card.html')
  const document = cardTag === null
    ? `${html}\n${DISCLAIMER}`
    : `<${cardTag} class="card">${html}\n${DISCLAIMER}</${cardTag}>\n`
  writeFileSync(file, document)
  if (research !== null) writeFileSync(path.join(episodeDir, 'research.md'), `${research}\n`)
  const run = spawnSync('node', [linter, file, '--profile', 'card'], { encoding: 'utf8' })
  return { status: run.status, stdout: run.stdout, stderr: run.stderr, out: `${run.stdout}${run.stderr}` }
}

test('ENTITY-FIRST · 卡面未具名主體但 research 缺檔要擋', () => {
  const r = lintEntity('<div>另一家亞系外資把目標價降到 2,700 元。</div>')
  assert.equal(entityErrors(r.out).length, 1, r.out)
  assert.notEqual(r.status, 0, r.out)
})

test('ENTITY-FIRST · research 只有來源敘述、沒有明文例外仍要擋', () => {
  const r = lintEntity(
    '<div>另一家亞系外資把目標價降到 2,700 元。</div>',
    '另一家亞系外資的來源報導未列出機構名稱。',
  )
  assert.equal(entityErrors(r.out).length, 1, r.out)
})

test('ENTITY-FIRST · 對應例外四個錨點齊全才放行', () => {
  const r = lintEntity(
    '<div>另一家亞系外資把目標價降到 2,700 元。</div>',
    'ENTITY-FIRST 例外說明：此處「另一家亞系外資」沿用來源報導原文；該報導未列出機構名稱，屬未辨識信源例外。',
  )
  assert.deepEqual(entityErrors(r.out), [], r.out)
  assert.equal(r.status, 0, r.out)
})

test('ENTITY-FIRST · canonical 的法律匿名例外也要放行', () => {
  const r = lintEntity(
    '<div>匿名的金融機構發布券商報告並調降目標價。</div>',
    'ENTITY-FIRST 例外說明：此處「匿名的金融機構」依法不得公開名稱，屬法律匿名例外。',
  )
  assert.deepEqual(entityErrors(r.out), [], r.out)
  assert.equal(r.status, 0, r.out)
})

test('ENTITY-FIRST · 只貼「法律匿名例外」標籤、沒寫法律原因仍要擋', () => {
  const r = lintEntity(
    '<div>匿名的金融機構發布券商報告並調降目標價。</div>',
    'ENTITY-FIRST 例外說明：此處「匿名的金融機構」屬法律匿名例外。',
  )
  assert.equal(entityErrors(r.out).length, 1, r.out)
  assert.notEqual(r.status, 0, r.out)
})

test('ENTITY-FIRST · 裸區域機構詞退回 report-only，不得 hard fail', () => {
  const r = lintEntity('<div>亞系券商目標價上看 1,500 元。</div>')
  assert.deepEqual(entityErrors(r.out), [], r.out)
  assert.equal(r.status, 0, r.out)
})

test('ENTITY-FIRST · 已具名機構的區域描述不得誤判匿名', () => {
  const r = lintEntity('<div>麥格理是美系券商，這次調升目標價。</div>')
  assert.deepEqual(entityErrors(r.out), [], r.out)
  assert.equal(r.status, 0, r.out)
})

test('ENTITY-FIRST · div.card 也要抓，不能只保護 section.card', () => {
  const r = lintEntity('<div>另一家亞系外資調降目標價。</div>', null, 46, 'div')
  assert.equal(entityErrors(r.out).length, 1, r.out)
  assert.notEqual(r.status, 0, r.out)
})

test('ENTITY-FIRST · 例外必須對到卡面原句，不能拿另一個主體代簽', () => {
  const r = lintEntity(
    '<div>另一家亞系外資把目標價降到 2,700 元。</div>',
    'ENTITY-FIRST 例外說明：此處「另一家美系外資」沿用來源報導原文；該報導未列出機構名稱，屬未辨識信源例外。',
  )
  assert.equal(entityErrors(r.out).length, 1, r.out)
})

test('ENTITY-FIRST · 一般「一家」語句與具名券商不得誤報', () => {
  for (const html of [
    '<div>一家公司的股票，就是一張憑證。</div>',
    '<div>一家毛利率連十六季創高。</div>',
    '<div>換一家賣給你看，答案也不會比較準。</div>',
    '<div>麥格理把目標價升到 4,200 元。</div>',
    '<div>外資連五買，合計買超 300 億元。</div>',
    '<div>亞系券商來台參加論壇。</div>',
    '<div>某家券商的目標價，只是他的估算。</div>',
    '<div>另一家券商也有不同的目標價。</div>',
  ]) {
    const r = lintEntity(html)
    assert.deepEqual(entityErrors(r.out), [], `${html}\n${r.out}`)
    assert.equal(r.status, 0, `${html}\n${r.out}`)
  }
})

test('ENTITY-FIRST · 主體與報告詞分在兩張卡時不得跨卡誤接', () => {
  const r = lintEntity(
    '<section class="card"><div>亞系券商來台參加論壇。</div></section>' +
      '<section class="card"><div>麥格理調升目標價。</div></section>',
    null,
    46,
    null,
  )
  assert.deepEqual(entityErrors(r.out), [], r.out)
  assert.equal(r.status, 0, r.out)
})

test('ENTITY-FIRST · sinceEp=46：EP45 舊 prose 契約不回溯', () => {
  const r = lintEntity('<div>另一家亞系外資調升目標價。</div>', null, 45)
  assert.deepEqual(entityErrors(r.out), [], r.out)
  assert.equal(r.status, 0, r.out)
})

test('ENTITY-FIRST · EP46 exact guard 不升格成後續集通用語意規則', () => {
  const r = lintEntity('<div>另一家亞系外資的目標價，也只是他的估算。</div>', null, 47)
  assert.deepEqual(entityErrors(r.out), [], r.out)
  assert.equal(r.status, 0, r.out)
})

test('ENTITY-FIRST · 生效集數必取最近 episode root，不得被祖先路徑污染', () => {
  const r = lintEntity(
    '<div>另一家亞系外資調降目標價。</div>',
    null,
    46,
    'section',
    'ep45-container',
  )
  assert.equal(entityErrors(r.out).length, 1, r.out)
  assert.match(entityErrors(r.out)[0], /ep45-container\/ep46\/research\.md/, r.out)
  assert.notEqual(r.status, 0, r.out)
})

test('ENTITY-FIRST · 深層卡路徑仍須找到最近 episode root，不得因深度 fail-open', () => {
  const r = lintEntity(
    '<div>另一家亞系外資調降目標價。</div>',
    null,
    46,
    'section',
    'a/b/c/d/e/f',
  )
  assert.equal(entityErrors(r.out).length, 1, r.out)
  assert.match(entityErrors(r.out)[0], /ep46\/research\.md/, r.out)
  assert.notEqual(r.status, 0, r.out)
})

test('ENTITY-FIRST · 未具名主體跨 inline tag 仍是連續卡面文字，缺例外要擋', () => {
  const r = lintEntity('<div><span>另一家</span><strong>亞系</strong>外資調降目標價。</div>')
  assert.equal(entityErrors(r.out).length, 1, r.out)
  assert.notEqual(r.status, 0, r.out)
})

test('ENTITY-FIRST · hidden subtree 的匿名主體不在卡面，不得 false block', () => {
  const r = lintEntity(
    '<div hidden>匿名的金融機構調降目標價。</div><div>可見內容只談估值方法。</div>',
    null,
    47,
  )
  assert.deepEqual(entityErrors(r.out), [], r.out)
  assert.equal(r.status, 0, r.out)
})

// ---------------------------------------------------------------------------
// ENTITY-FIRST-WARN 寬候選詞形（Codex 第二輪退修 · 2026-08-18）
//
// report-only scanner 不是孤兒 CLI：lint-deliverable --profile card 直接 import
// scan-entity-first.mjs 的 scanHtml，寬候選詞形（一家…公司／這家公司／某家／
// 另一家…外資）命中印 file:line WARN，exit 不變；窄契約（11b）照樣 BLOCK。
// 寬詞形語料校準 FP 60%，不得 hard fail——拔掉 exit-neutral（把 WARN 推進
// findings）或拔掉接線（WARN 不印）這三支都會轉色。
// ---------------------------------------------------------------------------

const entityWarns = (out) => out.split('\n').filter((l) => l.includes('[ENTITY-FIRST-WARN]'))

test('ENTITY-FIRST-WARN · 一般寬候選只印 file:line WARN，exit 0', () => {
  const r = lintEntity('<div>某家券商的目標價，只是他的估算。</div>')
  const warns = entityWarns(r.out)
  assert.equal(warns.length, 1, r.out)
  assert.match(warns[0], /card\.html:\d+:\d+: \[ENTITY-FIRST-WARN\] 寬候選詞形「某家」（某家）/, r.out)
  assert.match(r.stdout, /\[ENTITY-FIRST-WARN\]/, r.out)
  assert.equal(r.stderr, '', r.out)
  assert.deepEqual(entityErrors(r.out), [], r.out)
  assert.equal(r.status, 0, r.out)
})

test('ENTITY-FIRST-WARN · brief 明列的一家…公司詞形已接進標準 card lint', () => {
  const r = lintEntity('<div>一家美國晶片公司發布新品。</div>')
  const warns = entityWarns(r.out)
  assert.equal(warns.length, 1, r.out)
  assert.match(warns[0], /\[ENTITY-FIRST-WARN\] 寬候選詞形「一家美國晶片公司」（一家…公司）/, r.out)
  assert.match(r.stdout, /\[ENTITY-FIRST-WARN\]/, r.out)
  assert.equal(r.stderr, '', r.out)
  assert.deepEqual(entityErrors(r.out), [], r.out)
  assert.equal(r.status, 0, r.out)
})

test('ENTITY-FIRST-WARN · 與窄違規並存：窄的照擋 exit，WARN 附印但不計入 FAIL', () => {
  const r = lintEntity('<div>另一家亞系外資把目標價降到 2,700 元。</div>')
  assert.equal(entityErrors(r.out).length, 1, r.out)   // 窄契約 BLOCK
  assert.equal(entityWarns(r.out).length, 1, r.out)    // 寬候選 WARN（另一家…外資）
  assert.match(entityWarns(r.out)[0], /寬候選詞形「另一家亞系外資」（另一家…外資）/, r.out)
  assert.match(r.stdout, /\[ENTITY-FIRST-WARN\]/, r.out)
  assert.doesNotMatch(r.stderr, /\[ENTITY-FIRST-WARN\]/, r.out)
  assert.match(r.stderr, /\[ENTITY-FIRST\]/, r.out)
  assert.match(r.stderr, /FAIL：1 項/, r.out)          // WARN 不進 FAIL 計數
  assert.notEqual(r.status, 0, r.out)
})

test('ENTITY-FIRST-WARN · research 有例外時窄契約放行，但 WARN 照印（lexical candidate ≠ 已配對）', () => {
  const r = lintEntity(
    '<div>另一家亞系外資把目標價降到 2,700 元。</div>',
    'ENTITY-FIRST 例外說明：此處「另一家亞系外資」沿用來源報導原文；該報導未列出機構名稱，屬未辨識信源例外。',
  )
  assert.deepEqual(entityErrors(r.out), [], r.out)
  assert.equal(entityWarns(r.out).length, 1, r.out)
  assert.match(r.stdout, /\[ENTITY-FIRST-WARN\]/, r.out)
  assert.equal(r.stderr, '', r.out)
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

// ---------------------------------------------------------------------------
// NO-DIRECTIVE (a) 勸導族（voice §9 · 2026-08-17 三方八輪定案 · sinceEp=47）
//
// R8 裁決：只有 (a) exact phrase 留 hard gate、永不豁免；(b)(c) 退役走 VOICE-05。
// 四處事故句（ep38:99、ep42:49/:401/:740）全在逐字稿不在 draft——所以本規則
// 掃四個面：draft／title（錄前）＋逐字稿／SRT（錄後，utterance 重建）。
// 逐字稿／SRT 是忠實紀錄：風格規則與免責次數對它們不適用（拔掉 skip 會紅）。
// ---------------------------------------------------------------------------

const directiveErrors = (out) => out.split('\n').filter((l) => l.includes('[NO-DIRECTIVE]'))

function lintTranscript(epNo, name, body) {
  const dir = path.join(workDir, `ep${epNo}`)
  mkdirSync(dir, { recursive: true })
  const file = path.join(dir, name)
  writeFileSync(file, body)
  const run = spawnSync('node', [linter, file, '--profile', 'podcast'], { encoding: 'utf8' })
  return { status: run.status, out: `${run.stdout}${run.stderr}` }
}

// (a) 族 11 詞：R7 定案的封閉清單，少一詞＝mutation 殺手（M2/M3/M4 同型）。
const DIRECTIVE_A_PHRASES = [
  '不建議大家', '不建議你們', '希望大家不要', '希望大家少', '希望大家別',
  '勸大家不要', '勸大家別', '建議大家不要', '建議大家別', '建議你們不要', '建議你們別',
]

for (const phrase of DIRECTIVE_A_PHRASES) {
  test(`NO-DIRECTIVE · (a) 族逐詞紅 · ${phrase}`, () => {
    const r = lintDraft(47, `我覺得${phrase}進場。`)
    assert.equal(directiveErrors(r.out).length, 1, r.out)
    assert.notEqual(r.status, 0, r.out)
  })
}

test('NO-DIRECTIVE · (a) 永不豁免：「我說／我的結論是」錨點也紅（R-7／F18 齒痕）', () => {
  // 拔掉「永不豁免」（給 (a) 套任何 retro／引述邏輯）這三支會轉綠。
  for (const body of [
    '我說建議大家不要買。',           // Codex R6 fixture R-7 原句
    '所以我的結論是建議大家不要追。', // F18
    '我上週說過，希望大家不要太多動作。',
  ]) {
    const r = lintDraft(47, body)
    assert.equal(directiveErrors(r.out).length, 1, `${body}\n${r.out}`)
  }
})

test('NO-DIRECTIVE · sinceEp=47：EP46 不回溯、EP47 才判', () => {
  assert.deepEqual(directiveErrors(lintDraft(46, '建議大家不要追。').out), [], 'EP46 應不判')
  assert.equal(directiveErrors(lintDraft(47, '建議大家不要追。').out).length, 1, 'EP47 應判')
})

test('NO-DIRECTIVE · draft lint-ignore 區塊排除', () => {
  const r = lintDraft(47, '<!-- lint-ignore-start -->\n建議大家不要買。\n<!-- lint-ignore-end -->')
  assert.deepEqual(directiveErrors(r.out), [], r.out)
})

test('NO-DIRECTIVE · 卡面也命中（profile=card）', () => {
  const r = lint('directive-card.html', '<div>補充一句：不建議大家追高。</div>\n')
  assert.equal(directiveErrors(r.out).length, 1, r.out)
})

test('NO-DIRECTIVE · 逐字稿 cue 命中帶行號與時間戳（ep38:99 形狀）', () => {
  const body = '# EP47 逐字稿\n\n[18:29] 奎叔：第二個，籌碼已經進去、但價格已經開始噴了，建議大家不要再追。\n'
  const r = lintTranscript(47, 'ep47-逐字稿.md', body)
  const errs = directiveErrors(r.out)
  assert.equal(errs.length, 1, r.out)
  assert.match(errs[0], /ep47-逐字稿\.md:3: \[NO-DIRECTIVE\] @18:29 「建議大家不要」/, r.out)
})

test('NO-DIRECTIVE · 片語切在相鄰 cue 仍要抓到（utterance 重建 · ep42:49 真例形狀）', () => {
  // ep42:49 的口語是「…但是我一個限制就是希望大家不要選超過五十檔股票」；
  // 逐行掃只看到「希望大家」與「不要選…」各一行＝綠。拔掉 stream 串接這支轉綠。
  const body = [
    '[02:38] 當然費用不會很貴',
    '[02:40] 但是我一個限制就是',
    '[02:40] 希望大家',
    '[02:41] 不要選超過五十檔股票',
  ].join('\n') + '\n'
  const r = lintTranscript(47, 'ep47-逐字稿.md', body)
  const errs = directiveErrors(r.out)
  assert.equal(errs.length, 1, r.out)
  assert.match(errs[0], /:3: \[NO-DIRECTIVE\] @02:40/, r.out) // 報片語起始 cue
})

test('NO-DIRECTIVE · SRT 跨 cue stream 重建（R7 S-6 fixture 同形）', () => {
  const srt = [
    '45', '00:02:38,000 --> 00:02:40,000', '希望大家', '',
    '46', '00:02:41,000 --> 00:02:43,000', '不要選超過五十檔股票', '',
  ].join('\n')
  const r = lintTranscript(47, 'EP47.srt', srt)
  assert.equal(directiveErrors(r.out).length, 1, r.out)
})

test('NO-DIRECTIVE · SRT 單 cue 也命中', () => {
  const srt = ['12', '00:13:38,000 --> 00:13:42,000', '所以我覺得這一個也不建議大家進場', ''].join('\n')
  const r = lintTranscript(47, 'EP47.srt', srt)
  assert.equal(directiveErrors(r.out).length, 1, r.out)
})

test('NO-DIRECTIVE · 裸文字行逐字稿格式（同音檔 .txt duplicate）', () => {
  const body = '大家好,歡迎收聽韭菜之聲。\n所以我覺得這一個也不建議大家就是OK\n進場這樣\n'
  const r = lintTranscript(47, 'ep47.逐字稿.txt', body)
  assert.equal(directiveErrors(r.out).length, 1, r.out)
})

test('NO-DIRECTIVE · 換講者不得誤接（來賓界線 · ep31 有來賓格式）', () => {
  // 拔掉「換講者插句點」這支會把兩句接成「建議大家不要恐慌」而轉紅。
  const body = [
    '[08:57] Tesla: 我的想法是，建議大家',
    '[09:10] 奎叔: 不要恐慌，這只是換投手。',
  ].join('\n') + '\n'
  const r = lintTranscript(47, 'ep47-逐字稿.md', body)
  assert.deepEqual(directiveErrors(r.out), [], r.out)
})

test('NO-DIRECTIVE · 〔編者註解〕不是語音，剔除後仍按語音流命中（ep38/39 格式）', () => {
  // 拔〔…〕剔除這支轉綠——註解把「希望大家」與「不要」隔開。
  const body = '[10:00] 奎叔：希望大家〔編註：此處停頓〕不要追高。\n'
  const r = lintTranscript(47, 'ep47-逐字稿.md', body)
  assert.equal(directiveErrors(r.out).length, 1, r.out)
})

test('NO-DIRECTIVE · 逐字稿 lint-ignore 區塊排除（R7 S-2 契約）', () => {
  const body = '<!-- lint-ignore-start -->\n[10:00] 建議大家不要買。\n<!-- lint-ignore-end -->\n[10:05] 後面正常。\n'
  const r = lintTranscript(47, 'ep47-逐字稿.md', body)
  assert.deepEqual(directiveErrors(r.out), [], r.out)
})

test('NO-DIRECTIVE · 逐字稿是忠實紀錄：風格規則與免責次數不適用', () => {
  // 破折號、框架開場詞在逐字稿裡是既成事實；缺「非投資建議」也不是逐字稿的責任。
  // 拔掉逐行迴圈與免責的 transcript skip，這支會紅（＝誤紅齒痕）。
  const body = '[00:01] 開場——先講一個故事。\n[00:05] 坦白講，今天盤面很亂。\n'
  const r = lintTranscript(47, 'ep47-逐字稿.md', body)
  assert.equal(r.status, 0, r.out)
})

test('NO-DIRECTIVE · 歷史集逐字稿不回溯（ep42 事故句是紀錄不是待修項）', () => {
  const body = '[02:41] 希望大家不要選超過50只股票\n'
  const r = lintTranscript(42, 'ep42-逐字稿.md', body)
  assert.deepEqual(directiveErrors(r.out), [], r.out)
  assert.equal(r.status, 0, r.out)
})

// ---------------------------------------------------------------------------
// §13.5B 句首「說白了／說穿了」（human-writing #7 繁體化 · sinceEp=47）
//
// 只抓句首（行首或 。！？ 之後）：ep32/draft.md:45/:57 的句中「說穿了」是
// 材料後的口語轉譯（Codex R2 反例），不得紅。「先說結論」規則 10 已涵蓋。
// 校準（ep31-46 全語料）：寬形狀僅 ep32:45/:57 兩處、逐條判定皆為該反例型；
// 句首形狀零命中——本規則是族譜圍欄（防範未來），不是清存量。
// ---------------------------------------------------------------------------

const frameErrors = (out) => out.split('\n').filter((l) => l.includes('[§13.5B框架開場]'))

test('§13.5B · 句首「說白了／說穿了」紅（行首與句號後都算句首）', () => {
  for (const body of [
    '說白了，這就是換投手。',
    '先講數字。說穿了，就是籌碼在換手。',
    '**說白了**，就是這麼一回事。',
  ]) {
    const r = lintDraft(47, body)
    assert.equal(frameErrors(r.out).length, 1, `${body}\n${r.out}`)
  }
})

test('§13.5B · 句中口語轉譯不紅（ep32:45/:57 反例形狀）', () => {
  // 把句首限制拔掉（改純 token 匹配）這兩支轉紅——Codex R2 反對的就是那個形狀。
  for (const body of [
    '到這邊先打個錨：這禮拜的盤說穿了，就是外資趁外面點的這把火，有計畫地把貨換手出去。',
    '基金每到季底有個習慣，會把自己手上重倉的股票拉一下，說穿了就是讓帳面好看。',
  ]) {
    const r = lintDraft(47, body)
    assert.deepEqual(frameErrors(r.out), [], `${body}\n${r.out}`)
  }
})

test('§13.5B · sinceEp=47：EP46 不回溯、EP47 才判', () => {
  assert.deepEqual(frameErrors(lintDraft(46, '說白了，這就是換投手。').out), [], 'EP46 應不判')
  assert.equal(frameErrors(lintDraft(47, '說白了，這就是換投手。').out).length, 1, 'EP47 應判')
})

// ---------------------------------------------------------------------------
// 免責的家在上架文案，不在口播稿。
// 用戶 2026-08-18：「免責 是因為我會放在上架 podcast 的敘述裡。」
// 十集實測他念 0-1 次；強制口播念只會讓 gate 每次紅，訓練操作者忽略它。
// ---------------------------------------------------------------------------

const discErrors = (out) => out.split('\n').filter((l) => l.includes('[免責]'))

function lintNamed(epNo, name, body) {
  const dir = path.join(workDir, `disc-ep${epNo}`)
  mkdirSync(dir, { recursive: true })
  const file = path.join(dir, name)
  writeFileSync(file, body)
  const run = spawnSync('node', [linter, file, '--profile', 'podcast'], { encoding: 'utf8' })
  return { status: run.status, out: `${run.stdout}${run.stderr}` }
}

test('免責 · 口播稿沒有免責是正常的，不判', () => {
  const r = lintNamed(47, 'draft.md', '各位好，歡迎收聽韭菜之聲，我是奎叔。\n\n這禮拜金融保險最強。\n')
  assert.deepEqual(discErrors(r.out), [], r.out)
})

test('免責 · 口播稿講兩次以上要判（防衛堆疊）', () => {
  const r = lintNamed(47, 'draft.md', '非投資建議。\n\n中間講一段。\n\n這也是非投資建議。\n')
  assert.equal(discErrors(r.out).length, 1, r.out)
})

test('免責 · 上架文案缺免責要判', () => {
  const r = lintNamed(47, 'title-and-description.md', '# EP47 標題與上架文案\n\n節目描述在這裡。\n')
  assert.equal(discErrors(r.out).length, 1, r.out)
})

test('免責 · 上架文案有免責就過', () => {
  const r = lintNamed(47, 'title-and-description.md', '# EP47 標題與上架文案\n\n節目描述。觀念分享，非投資建議。\n')
  assert.deepEqual(discErrors(r.out), [], r.out)
})

// ---------------------------------------------------------------------------
// 過程宣告（voice §13.5H）。用戶 2026-08-18 點名「開獎的精神就一條，這就很 ai 啊」。
// 校準：ep31-46 稿面 7 處／5 集，逐字稿 0 處——他從來沒念過這類句子。
// ---------------------------------------------------------------------------

const metaErrors = (out) => out.split('\n').filter((l) => l.includes('[過程宣告]'))

test('過程宣告 · 六種真例逐一要抓', () => {
  const cases = [
    '開獎的精神就一條：命中要講，失準更要講。',
    '籌碼我先把口徑講清楚，三大法人今天盤後才公布。',
    '我先把核心結論用四個數字擺出來。',
    '我先把這三天發生的事講清楚，再進十檔。',
    '但我先把話講清楚，免得大家傳錯。',
    '口徑先講。上市股扣加權大盤這週跌 5.92%。',
  ]
  for (const c of cases) {
    assert.ok(metaErrors(lintDraft(47, c).out).length >= 1, `應判：${c}`)
  }
})

test('過程宣告 · 講內容本身不判', () => {
  const ok = [
    '這禮拜四條 call，六命中四失準，有夠難看。',
    '上市股扣加權大盤這週跌 5.92%，上櫃跌 10.95%。',
    '我先看了一下籌碼，外資連五買。',
  ]
  for (const c of ok) {
    assert.deepEqual(metaErrors(lintDraft(47, c).out), [], `不該判：${c}`)
  }
})

test('過程宣告 · sinceEp=47：EP46 不回溯', () => {
  const body = '開獎的精神就一條：命中要講，失準更要講。'
  assert.deepEqual(metaErrors(lintDraft(46, body).out), [], 'EP46 應不判')
  assert.equal(metaErrors(lintDraft(47, body).out).length, 1, 'EP47 應判')
})

// ---------------------------------------------------------------------------
// 「尺」的 IP 例外從永久放行收成只給舊集。
// 用戶 2026-08-18：「尺這個詞就是 ai 會創的詞」「估值三把尺保留，往後不要再用就好，
// 已發布的就不用管了」。已出貨 61 處不追改。
// ---------------------------------------------------------------------------

const rulerErrors = (out) => out.split('\n').filter((l) => l.includes('[尺量詞]'))

test('尺 · 舊集的「估值三把尺」照放行', () => {
  assert.deepEqual(rulerErrors(lintDraft(45, '這集我們用估值三把尺來看。').out), [], 'EP45 是已出貨的 IP')
})

test('尺 · EP47 起連「估值三把尺」也擋', () => {
  assert.equal(rulerErrors(lintDraft(47, '這集我們用估值三把尺來看。').out).length, 1, 'EP47 應判')
})

test('尺 · 一般量詞用法在新舊集都擋', () => {
  for (const ep of [45, 47]) {
    assert.equal(rulerErrors(lintDraft(ep, '這有四把尺可以量。').out).length, 1, `EP${ep} 應判`)
  }
})

// 觀念題封面分級：大標可以只講題目，但股名不能從封面上消失。
// 用戶 2026-08-19 指定 EP46 目標價封面大標為「目標價有沒有參考價值」——
// 這組卡的主角是「目標價怎麼讀」，國巨與台積電是舉例。
// concept 沒有開成無條件豁免：macro 逃生口的教訓是 fail-open 的 gate 一定會被錯過，
// 所以 concept 仍然驗，只是把範圍從大標放寬到整張封面。
test('觀念題大標免放股名，但封面上找不到股名仍要紅', () => {
  const coverCard = (title, kicker, subject) => `
    <section class="card"${subject} data-role="cover">
      <div class="cover-kicker">${kicker}</div>
      <h1 class="cover-title">${title}</h1>
    </section>`;

  const withData = (name, html) => {
    const dir = path.join(workDir, name)
    mkdirSync(dir, { recursive: true })
    writeFileSync(path.join(dir, 'card-data.json'),
      JSON.stringify({ stocks: [{ name: '國巨' }, { name: '台積電' }] }))
    const file = path.join(dir, 'c.html')
    writeFileSync(file, html + DISCLAIMER)
    const run = spawnSync('node', [linter, file, '--profile', 'card'], { encoding: 'utf8' })
    return `${run.stdout}${run.stderr}`
  }

  const CONCEPT = ' data-subject="concept"'
  const TITLE = '目標價有沒有參考價值'

  // 大標沒股名，kicker 有 → 放行
  assert.ok(
    !withData('concept-ok', coverCard(TITLE, '新聞寫「外資調降國巨目標價」', CONCEPT)).includes('[封面'),
    '觀念題大標不放股名應該可以，只要封面上找得到',
  )

  // 整張封面都沒股名 → 紅
  assert.match(
    withData('concept-bad', coverCard(TITLE, '外資報告怎麼讀', CONCEPT)),
    /\[封面·觀念題\]/,
    '股名整個從封面消失，觀念題也不能過',
  )

  // 沒宣告 concept 的照舊嚴格：大標沒股名就紅
  assert.match(
    withData('strict', coverCard(TITLE, '新聞寫「外資調降國巨目標價」', '')),
    /\[封面\]/,
    '未宣告 concept 仍須大標點名個股',
  )
})
