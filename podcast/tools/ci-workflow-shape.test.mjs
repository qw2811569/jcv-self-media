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

/** 取 `run:` 那行所屬 step 的完整區塊（從 `- name:` 到下一個 step 前） */
const stepBlock = (src, runLine) => {
  const lines = src.split('\n')
  const idx = lines.findIndex((l) => l.includes(runLine))
  assert.notEqual(idx, -1, `ci.yml 找不到 ${runLine}`)
  let start = idx
  while (start > 0 && !/^\s*- name:/.test(lines[start])) start -= 1
  let end = idx + 1
  while (end < lines.length && !/^\s*- name:/.test(lines[end]) && !/^\s*#/.test(lines[end])) end += 1
  return lines.slice(start, end).join('\n')
}

// 唯一允許的 if:。它不會讓 gate 少跑，反而讓 gate 在前一步紅燈時**照樣執行**；
// 其他任何條件（`false`、`github.event_name == …`、`!cancelled() && …`）都可能讓某些 run 不驗。
const ALWAYS_RUN_IF = /^\s*if: \$\{\{ !cancelled\(\) \}\}\s*$/
const ALWAYS_RUN_IF_MULTILINE = /^\s*if: \$\{\{ !cancelled\(\) \}\}\s*$/m

const assertNotDowngraded = (block, label) => {
  const ifLines = block.split('\n').filter((l) => /^\s*if:/.test(l))
  assert.ok(
    ifLines.every((l) => ALWAYS_RUN_IF.test(l)),
    `${label} 帶了 \`if: \${{ !cancelled() }}\` 以外的 if:`,
  )
  assert.doesNotMatch(block, /continue-on-error/, `${label} 帶了 continue-on-error`)
}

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

test('test job 沒有被 if: 關掉', () => {
  const src = readWorkflow()
  const jobs = src.slice(src.indexOf('\njobs:'))
  const testJob = jobs.slice(jobs.indexOf('  test:'))
  const header = testJob.split('\n').slice(0, 6).join('\n')
  assert.doesNotMatch(header, /^\s*if:/m, 'test job 帶了 if:，可能整支被條件關掉')
})

test('npm test 與非零覆蓋 witness 兩步都在', () => {
  const src = readWorkflow()
  assert.match(src, /run: npm test/, 'CI 沒有跑 npm test')
  // `node --test <glob>` 在 glob 沒中檔時 exit 0——沒有這個 witness，
  // 測試檔改名／搬家會讓 CI 綠燈而實際零覆蓋。
  assert.match(src, /測試檔數量不得為零/, '少了 vacuous-pass witness')
})

test('research corpus gate 有接進 CI，且沒被 if: 關掉', () => {
  // 2026-08-05：五支 gate 隨 corpus 從 portfolio-dashboard 搬來。
  // 那邊的教訓是「gate 從 chain 被靜默拔掉，210 條 fixture 仍全綠、沒有東西會講」——
  // 所以接線本身要有 witness，不能只有 gate 本體有測試。
  const src = readWorkflow()
  assert.match(src, /run: npm run verify:research/, 'CI 沒有跑 verify:research')
  assert.match(src, /corpus gate 的掃描集合不得為零/, '少了非零覆蓋 witness')

  // 那個 step 不得帶會讓它少跑的 if:——帶了就等於「某些 PR 不驗 corpus」，而那不會有人發現
  assertNotDowngraded(stepBlock(src, 'npm run verify:research'), 'verify:research')
})

test('strategy issuance live-state gate 有接進 CI，且沒被條件降級', () => {
  const src = readWorkflow()
  assert.match(
    src,
    /run: npm run check:strategy-issuance-registration/,
    'CI 沒有讀 tracked canonical issuance state',
  )
  assertNotDowngraded(
    stepBlock(src, 'npm run check:strategy-issuance-registration'),
    'strategy issuance gate',
  )

  const pkg = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8'))
  assert.equal(
    pkg.scripts['check:strategy-issuance-registration'],
    'node podcast/tools/check-strategy-issuance-registration.mjs',
  )
})

test('research-mainline tracked-state gate 有接進 CI、先於 npm test，且沒被條件降級', () => {
  const src = readWorkflow()
  assert.match(
    src,
    /run: npm run check:research-mainline-strategy/,
    'CI 沒有讀 research-mainline tracked canonical state',
  )
  const researchMainlineIndex = src.indexOf('run: npm run check:research-mainline-strategy')
  const npmTestIndex = src.indexOf('run: npm test')
  assert.ok(
    researchMainlineIndex < npmTestIndex,
    'research-mainline gate 必須排在 npm test 前，否則既有紅燈會讓新 gate 根本沒有執行',
  )
  const lines = src.split('\n')
  const idx = lines.findIndex((line) => line.includes('npm run check:research-mainline-strategy'))
  let start = idx
  while (start > 0 && !/^\s*- name:/.test(lines[start])) start -= 1
  const block = lines.slice(start, idx + 1).join('\n')
  assert.doesNotMatch(block, /^\s*if:/m, 'research-mainline gate 帶了 if:')
  assert.doesNotMatch(block, /continue-on-error/, 'research-mainline gate 帶了 continue-on-error')

  const pkg = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8'))
  assert.equal(
    pkg.scripts['check:research-mainline-strategy'],
    'node podcast/tools/check-research-mainline-strategy.mjs --all',
  )
})

test('第一個 gate 之後的每一步都帶 `if: ${{ !cancelled() }}`——前一步紅燈不得讓後面整組跳過', () => {
  // 2026-10-02：research-mainline 等 EP60 結算而紅，後面六步全被 skipped，
  // npm test 一條都沒在 hosted CI 跑過；補上 !cancelled() 後才看到 121 條既存紅燈。
  // 拿掉任何一步的 !cancelled()，那一步就會回到「前面紅它就消失」的狀態。
  const src = readWorkflow()
  // 只看 test job：其他 job（如另起的獨立檢查）有自己的依賴關係，不套這條。
  const jobs = src.slice(src.indexOf('\njobs:'))
  const testStart = jobs.indexOf('\n  test:')
  assert.notEqual(testStart, -1, '找不到 test job')
  const rest = jobs.slice(testStart + 1)
  const nextJob = rest.slice(1).search(/\n {2}[A-Za-z_][\w-]*:\s*\n/)
  const testJob = nextJob === -1 ? rest : rest.slice(0, nextJob + 1)
  const steps = testJob.slice(testJob.indexOf('\n    steps:')).split(/\n(?= *- name:)/).slice(1)
  const first = steps.findIndex((s) => s.includes('run: npm run check:research-mainline-strategy'))
  assert.notEqual(first, -1, '找不到第一個 gate step')
  const later = steps.slice(first + 1)
  assert.ok(later.length >= 6, `第一個 gate 之後只找到 ${later.length} 步，step 切分可能壞了`)
  for (const step of later) {
    const name = step.match(/- name:\s*(.+)/)?.[1] ?? '?'
    assert.match(step, ALWAYS_RUN_IF_MULTILINE, `${name} 沒帶 if: \${{ !cancelled() }}`)
  }
})

test('package.json 的 verify:research 涵蓋五支 gate', () => {
  // 只斷言 workflow 有呼叫 verify:research 不夠——把其中一支從那條 chain 拿掉，
  // workflow 仍會綠。所以另外釘住它實際跑什麼。
  const pkg = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8'))
  const chain = String(pkg.scripts['verify:research'] ?? '')
  for (const gate of [
    'check:research-reviews',
    'check:research-artifact-consistency',
    'check:research-module-names',
    'check:research-publication-contract',
    'test:research-python',
  ]) {
    assert.ok(chain.includes(gate), `verify:research 少了 ${gate}`)
  }
})
