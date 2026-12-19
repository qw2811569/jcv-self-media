// CI workflow 形狀的 witness。
//
// 為什麼需要它：這個 repo 即將承接姊妹 repo portfolio-dashboard 搬過來的四支
// 研究 PR，而那四支是 **stacked** 的（`#921`／`#943`／`#944` 的 base 都是 `#920`
// 的 branch，不是 main）。
//
// 2026-08-05 實際發生過的事：本 repo 的 CI 初版寫了
//     on:
//       pull_request:
//         branches: [main]
// 那會讓所有中間層 PR **完全不觸發 CI**。姊妹 repo 的 `#943`／`#944` 就是這樣
// 零 checks，而「no checks」在 UI 上很容易被讀成「還沒跑」而不是「永遠不會跑」——
// 也就是一個看不出來的 gate 缺口。
//
// 這支測試把「不得有 base 過濾」釘住。它擋不住有人連這支測試一起刪掉，
// 但那至少會出現在 diff 裡，而不是靜默失效。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'

const toolsDir = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(toolsDir, '../..')
const workflowPath = path.join(repoRoot, '.github/workflows/ci.yml')

const readWorkflow = () => readFileSync(workflowPath, 'utf8')

/** 抓 `on:` 區塊（到下一個頂層 key 為止） */
const onBlock = (src) => {
  const lines = src.split('\n')
  const start = lines.findIndex((l) => /^on:\s*$/.test(l))
  assert.notEqual(start, -1, 'ci.yml 找不到頂層 `on:`')
  let end = start + 1
  while (end < lines.length && !/^[A-Za-z_]/.test(lines[end])) end += 1
  return lines.slice(start, end).join('\n')
}

test('CI 存在', () => {
  assert.doesNotThrow(readWorkflow, 'ci.yml 不見了——沒有 CI 就沒有 gate')
})

test('pull_request 不得有 branches 過濾——stacked PR 的中間層也要跑', () => {
  const block = onBlock(readWorkflow())

  assert.match(block, /^\s*pull_request:/m, '`on:` 底下沒有 pull_request 觸發')

  // 註解裡會出現 `branches: [main]` 當作反面教材，所以只看非註解行。
  const effective = block
    .split('\n')
    .filter((l) => !/^\s*#/.test(l))
    .join('\n')

  assert.doesNotMatch(
    effective,
    /branches:/,
    'pull_request 帶了 branches 過濾——stacked PR 的中間層會零 CI，' +
      '而「no checks」看起來像「還沒跑」，不像「永遠不會跑」',
  )
})

// 只取該行下方縮排更深的內容，避免讀到別的 job、matrix 欄位或 step。
const childLines = (lines, key) => {
  const start = lines.indexOf(key)
  assert.notEqual(start, -1, `ci.yml 找不到 ${key.trim()}`)
  const indent = key.search(/\S/)
  let end = start + 1
  while (end < lines.length && lines[end].search(/\S/) > indent) end += 1
  return lines.slice(start + 1, end)
}

const readTestJob = () => {
  const lines = readWorkflow()
    .split('\n')
    .map((line) => line.replace(/\s+#.*$/, '').trimEnd())
    .filter((line) => line && !line.startsWith('#'))
  return childLines(childLines(lines, 'jobs:'), '  test:')
}

test('test job 沒有被 if: 關掉', () => {
  const job = readTestJob()
  const steps = job.indexOf('    steps:')
  assert.notEqual(steps, -1, 'test job 找不到 steps:')
  const header = job.slice(0, steps).join('\n')
  assert.doesNotMatch(header, /^    (?:if|'if'|"if")[ \t]*:/m, 'test job 帶了 if:，可能整支被條件關掉')
})

test('test matrix 同時跑 test 和 test-3.9，並要求後者使用 Python 3.9', () => {
  const job = readTestJob()
  const strategy = childLines(job, '    strategy:')
  const matrix = childLines(strategy, '      matrix:')
  const include = childLines(matrix, '        include:')
  for (const name of ['test', 'test-3.9']) {
    assert.ok(include.includes(`          - job: ${name}`), `matrix.include 少了 ${name}`)
  }

  const steps = childLines(job, '    steps:')
  const check = childLines(steps, '      - name: Require Python 3.9 for compatibility tests')
  assert.ok(check.includes("        if: matrix.job == 'test-3.9'"), '版本檢查沒有指定 test-3.9')
  assert.ok(
    check.includes("        run: python3 -c 'import sys; sys.exit(sys.version_info[:2] != (3, 9))'"),
    'Require Python 3.9 沒有在版本不符時失敗',
  )
})

test('npm test 與非零覆蓋 witness 兩步都在', () => {
  const src = readWorkflow()
  assert.match(src, /run: npm test/, 'CI 沒有跑 npm test')
  // `node --test <glob>` 在 glob 沒中檔時 exit 0——沒有這個 witness，
  // 測試檔改名／搬家會讓 CI 綠燈而實際零覆蓋。
  assert.match(src, /測試檔數量不得為零/, '少了 vacuous-pass witness')
})

test('誰先表態 disclosure grounding 有接進 CI 與 Round 6 chain', () => {
  const src = readWorkflow()
  assert.match(src, /run: npm run check:biaotai-round6/, 'CI 沒有跑 check:biaotai-round6')
  const pkg = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8'))
  const chain = String(pkg.scripts['check:biaotai-round6'] ?? '')
  assert.ok(chain.includes('check:biaotai-issued-shares'), 'Round 6 chain 少了 issued-shares gate')
  assert.ok(chain.includes('check:biaotai-disclosure'), 'Round 6 chain 少了 disclosure grounding gate')
})

test('research corpus gate 有接進 CI，且沒被 if: 關掉', () => {
  // 2026-08-05：五支 gate 隨 corpus 從 portfolio-dashboard 搬來。
  // 那邊的教訓是「gate 從 chain 被靜默拔掉，210 條 fixture 仍全綠、沒有東西會講」——
  // 所以接線本身要有 witness，不能只有 gate 本體有測試。
  const src = readWorkflow()
  assert.match(src, /run: npm run verify:research/, 'CI 沒有跑 verify:research')
  assert.match(src, /corpus gate 的掃描集合不得為零/, '少了非零覆蓋 witness')

  // 那個 step 不得帶 if:——帶了就等於「某些 PR 不驗 corpus」，而那不會有人發現
  const lines = src.split('\n')
  const idx = lines.findIndex((l) => l.includes('npm run verify:research'))
  let start = idx
  while (start > 0 && !/^\s*- name:/.test(lines[start])) start -= 1
  const block = lines.slice(start, idx + 1).join('\n')
  assert.doesNotMatch(block, /^\s*if:/m, 'verify:research 帶了 if:')
  assert.doesNotMatch(block, /continue-on-error/, 'verify:research 帶了 continue-on-error')
})

test('package.json 的 verify:research 涵蓋全部 research gate', () => {
  // 只斷言 workflow 有呼叫 verify:research 不夠——把其中一支從那條 chain 拿掉，
  // workflow 仍會綠。所以另外釘住它實際跑什麼。
  const pkg = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8'))
  const chain = String(pkg.scripts['verify:research'] ?? '')
  for (const gate of [
    'check:research-reviews',
    'check:research-artifact-consistency',
    'check:research-module-names',
    'check:research-publication-contract',
    'check:research-publication-seam',
    'check:research-input-freshness',
    'check:research-recompute-parity',
    'check:research-raw-inputs',
    'test:research-python',
  ]) {
    assert.ok(chain.includes(gate), `verify:research 少了 ${gate}`)
  }
})
