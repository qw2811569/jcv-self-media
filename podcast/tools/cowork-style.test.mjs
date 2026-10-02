import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { analyzeCoworkStyle, checkWritingStyle } from './lib/cowork-style.mjs'
import { publicStyleText } from './lib/public-style-rules.mjs'

test('破折號與報告式宣告列出檔名行號，不把負號或英文連字符當破折號', () => {
  const result = analyzeCoworkStyle('CoWoS-L，2026-09-16，-3%。\n這週——轉弱。\n那我就要問了', { label: '稿.md' })
  assert.equal(result.ok, false)
  assert.deepEqual(result.findings.map(item => [item.rule, item.line, item.file]), [
    ['em-dash', 2, '稿.md'], ['stage-announcement', 3, '稿.md'],
  ])
  assert.equal(result.metrics.em_dash_groups, 1)
  assert.equal(result.findings[0].severity, 'error')
  assert.equal(analyzeCoworkStyle('這週——轉弱。').ok, false)
})

test('公開口播粗體硬擋，標題敘述只提示；密度不杜撰自然度門檻', () => {
  const result = analyzeCoworkStyle('**此外**，__然而__，此外。\n值得注意的是，值得注意的是。')
  assert.equal(result.ok, false)
  assert.equal(result.metrics.bold_spans, 2)
  assert.equal(result.metrics.bold_characters, 4)
  assert.equal(result.metrics.phrase_occurrences, 5)
  assert.ok(result.metrics.phrases_per_1000_chars > 0)
  assert.equal(result.findings.filter(item => item.rule === 'bold-span').length, 2)
  assert.equal(analyzeCoworkStyle('**此外**', { profile: 'metadata' }).ok, true)
  assert.equal(analyzeCoworkStyle('**跨行\n粗體**').ok, false)
  assert.equal(analyzeCoworkStyle('__跨行\n粗體__').ok, false)
  for (const source of ['<strong>重點</strong>', '<B class="emphasis">重點</B>']) {
    assert.equal(analyzeCoworkStyle(source).ok, false)
    assert.equal(analyzeCoworkStyle(source, { profile: 'metadata' }).ok, true)
  }
  assert.equal(analyzeCoworkStyle('**台積電 *成長* 放慢**').ok, false)
  assert.equal(analyzeCoworkStyle('__台積電 _成長_ 放慢__').ok, false)
  assert.equal(analyzeCoworkStyle('<!-- **內部粗體** -->正文').ok, true)
})

test('保留使用者喜歡的判斷、條件句與自然的第一人稱', () => {
  const source = '如果看到上市多數股票走強，我會增加部位。\n不過對投資來說，重點不在誰比較先進。\n缺口會讓價格有談的空間，但談成不等於賺到。\n知道這件事，看新聞的方式會不一樣。'
  assert.equal(analyzeCoworkStyle(source).ok, true)
  assert.equal(analyzeCoworkStyle(source).findings.length, 0)
  assert.equal(analyzeCoworkStyle('').metrics.phrases_per_1000_chars, 0)
})

test('內部備查與 HTML 註解不冒充公開文字，同一行公開文字仍需檢查', () => {
  const source = '公開內容。\n<!-- lint-ignore-start -->\n（內部）逐條數字備查——不口播\n<!-- lint-ignore-end -->\n<!-- 此外——內部 -->公開——轉弱。'
  const result = analyzeCoworkStyle(source)
  assert.equal(result.metrics.em_dash_groups, 1)
  assert.equal(result.metrics.phrase_occurrences, 0)
  assert.equal(result.findings[0].line, 5)
  assert.equal(analyzeCoworkStyle('<!-- 未封閉註解').ok, false)
  assert.equal(analyzeCoworkStyle('<!-- lint-ignore-start -->\n待查').ok, false)
})

test('框架開場依明文攔截；一般句中用法只提示，保留內容判斷', () => {
  for (const phrase of ['醜話講在前面', '先講清楚', '講在前面', '一句話版本', '說實話']) {
    const result = analyzeCoworkStyle(`**${phrase}**，這週轉弱。`)
    assert.ok(result.findings.some(item => item.rule === 'framework-opener' && item.severity === 'error'), phrase)
  }
  assert.equal(analyzeCoworkStyle('市場跌了。坦白講，主角變了。').ok, true)
  assert.equal(analyzeCoworkStyle('我的看法：老實說，主角變了。').ok, true)
  assert.equal(analyzeCoworkStyle('「坦白講，訂單增加了。」這是公司說的。').ok, true)
  assert.equal(analyzeCoworkStyle('他把交貨條件先講清楚，客戶才會下單。').ok, true)
})

test('基礎詞法與 EP55 口播載體規則分開；描述可保留免責', () => {
  for (const phrase of ['各位好', '我手上']) {
    const result = analyzeCoworkStyle(`${phrase}，這週觀察訂單。`)
    assert.equal(result.ok, false)
    assert.equal(result.findings[0].rule, 'owner-rejected-phrase')
  }
  assert.equal(analyzeCoworkStyle('大家好，以上都是觀念分享、非投資建議，我不報明牌。').ok, true)
  assert.equal(analyzeCoworkStyle('用散戶視角，與大戶座談，一起發揮韭菜之力。').ok, true)
  const script = '大家好，今天聊訂單。'
  const title = '觀念分享，非投資建議。'
  assert.deepEqual(checkWritingStyle({ episodeNumber: 55, script, title }).errors, [])
  assert.ok(checkWritingStyle({ episodeNumber: 55, script: script + title, title }).errors.some(e => e.includes('spoken-disclaimer')))
  assert.deepEqual(checkWritingStyle({ episodeNumber: 54, script: script + title, title }).errors, [])
})

test('§13B 明文自保旁白會擋，會改變判斷的資訊狀態不會被誤殺', () => {
  for (const source of [
    '公開資料沒有答案，我今天先不判斷。',
    '這家公司我查不到，所以先不講。',
    '我只能按查得到的內容說，後面再看看。',
    '不是叫你買，我只是整理給你聽。',
    '怕被誤解，我先說這不是預測。',
  ]) {
    const result = analyzeCoworkStyle(source)
    assert.equal(result.ok, false, source)
    assert.ok(result.findings.some(item => item.rule === 'self-protective-narration' && item.severity === 'error'), source)
  }
  const necessary = '公司尚未公布第三季毛利率；我不因股價上漲就升級，十月營收是下一個查核點。'
  assert.equal(analyzeCoworkStyle(necessary).ok, true)
  assert.equal(analyzeCoworkStyle(necessary).findings.length, 0)
})

test('口吻密度印每萬中文字真數值，零次與高密度均只供review', () => {
  const result = analyzeCoworkStyle('我覺得其實基本上說真的老實說有趣開心嚇到漂亮齁真的。')
  assert.equal(result.metrics.voice_occurrences, 12) // 「說真的」也包含一次「真的」，沿用 Python 算法。
  assert.equal(result.metrics.voice_density_severity, 'review')
  assert.equal(result.metrics.voice_per_10000_han_chars, Number((120000 / result.metrics.han_characters).toFixed(1)))
  assert.equal(result.ok, true)
  assert.equal(analyzeCoworkStyle('訂單增加').metrics.voice_per_10000_han_chars, 0)
})

test('JS 口吻計數與 Python 原算法交叉核對，公開範圍先排除內部備查', () => {
  const program = 'import importlib.util,json,sys; s=importlib.util.spec_from_file_location("voice_verify",sys.argv[1]); m=importlib.util.module_from_spec(s); s.loader.exec_module(m); print(json.dumps(m.metrics(sys.argv[2])))'
  for (const source of ['我覺得其實基本上說真的老實說有趣開心嚇到漂亮齁真的。', '訂單123 ABC。', '', '<!-- 我覺得 -->正文\n<!-- lint-ignore-start -->其實<!-- lint-ignore-end -->']) {
    const visible = publicStyleText(source).text
    const child = spawnSync('python3', ['-c', program, path.join(import.meta.dirname, 'voice-edit-verify.py'), visible], {
      encoding: 'utf8', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' },
    })
    assert.equal(child.status, 0, child.stderr)
    const python = JSON.parse(child.stdout)
    const js = analyzeCoworkStyle(source).metrics
    assert.equal(js.voice_occurrences, python.voice)
    assert.equal(js.han_characters, python.chars)
    assert.equal(js.voice_per_10000_han_chars, Number((python.voice / python.k).toFixed(1)))
  }
})

test('EP55 起正式寫稿檢查涵蓋稿與標題，不追溯凍結 EP54、不要求 MUST-SAY', () => {
  const bad = { script: '稿——內容', title: '標題——內容' }
  assert.deepEqual(checkWritingStyle({ episodeNumber: 54, ...bad }), { audits: [], errors: [] })
  const current = checkWritingStyle({ episodeNumber: 55, ...bad })
  assert.equal(current.errors.length, 2)
  assert.equal(current.audits.length, 2)
  assert.deepEqual(checkWritingStyle({ episodeNumber: 56, script: '如果訂單改善，我會繼續觀察。' }).errors, [])
})

test('與既有 linter 共用雙破折號規則；單個 dash 不擅自升格、固定名單不用九家寫死', () => {
  assert.equal(analyzeCoworkStyle('報導標題—原文').ok, true)
  assert.equal(analyzeCoworkStyle('報導標題—原文').metrics.em_dash_groups, 1)
  assert.equal(analyzeCoworkStyle('CoWoS-L -- 參數').ok, true)
  for (const count of ['九', '十二', '16']) {
    const result = analyzeCoworkStyle(`這${count}家是我固定追蹤的名單。`)
    assert.ok(result.findings.some(item => item.rule === 'tracking-list-announcement'))
    assert.equal(result.ok, true)
  }
})

test('唯讀 CLI 實際輸出密度與錯誤 exit code，不改輸入檔', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cowork-style-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const file = path.join(root, '稿.md')
  const original = '**重點**——內容\n'
  fs.writeFileSync(file, original)
  const child = spawnSync(process.execPath, [path.join(import.meta.dirname, 'check-cowork-style.mjs'), file], { encoding: 'utf8' })
  assert.equal(child.status, 1)
  const output = JSON.parse(child.stdout)
  assert.equal(output.audits[0].metrics.bold_spans, 1)
  assert.equal(output.audits[0].findings[0].line, 1)
  assert.equal(fs.readFileSync(file, 'utf8'), original)
})

test('真 CLI 區分口播與描述免責，EP54 舊稿不追套', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cowork-disclaimer-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const script = path.join(root, 'ep55-draft.md')
  const title = path.join(root, 'title.md')
  fs.writeFileSync(script, '大家好，今天聊訂單。')
  fs.writeFileSync(title, '觀念分享，非投資建議。')
  const run = (...files) => spawnSync(process.execPath, [path.join(import.meta.dirname, 'check-cowork-style.mjs'), ...files], { encoding: 'utf8' })
  assert.equal(run(script, title).status, 0)
  fs.writeFileSync(script, '觀念分享，非投資建議。')
  assert.equal(run(script, title).status, 1)
  const old = path.join(root, 'ep54-draft.md')
  fs.writeFileSync(old, '觀念分享，非投資建議。')
  assert.equal(run(old, title).status, 0)
})
