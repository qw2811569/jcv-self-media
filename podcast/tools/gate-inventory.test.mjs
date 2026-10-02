#!/usr/bin/env node
// Gate inventory：check-all 呼叫的每一支 child tool 都必須真的在版控裡，而且載得起來。
//
// 為什麼需要這支：`ep-deliverables.check-all.mjs` 一度進了版控、接了 17 關，
// 但它 execFileSync 呼叫的 19 支 child tool 有 11 支只活在某台機器的工作樹裡。
// 乾淨 checkout 跑 ep39/wed 實測 6 關紅，其中 3 關是工具或模組根本不在
//（`工具不存在：check-roster-coverage.mjs` ×1、spawn 時模組找不到 ×2）。
// fail-closed 不是假綠，但那幾支 gate 等於不存在。
// 鐵律 15 的反面：工具存在不等於工具會跑。
//
// `ep-deliverables.check-all.test.mjs` 刻意**不**驗這件事（它 stub 掉所有 child，
// 專驗 required-artifact wiring）。兩種責任分開，這支負責 inventory。
import assert from 'node:assert/strict'
import { createRequire, isBuiltin } from 'node:module'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

const toolsDir = path.dirname(fileURLToPath(import.meta.url))
const podcastDir = path.resolve(toolsDir, '..')
const repoRoot = path.resolve(podcastDir, '..')

// check-all 會 spawn 的 child tool。**寫死，不從 check-all 掃出來**——
// 從待測物自動生成的清單，待測物自己少呼叫一支時不會有人發現。
// 下面第二個測試再拿它跟實際掃描結果做 exact equality，兩邊對不上就是有人動了接線。
const EXPECTED_CHILD_GATES = [
  'backup-raw.mjs',
  'bind-recording.mjs',
  'check-audience-tone.mjs',
  'check-biaotai-card-disclosure.mjs',
  'check-biaotai-scan-capability.mjs',
  'check-card-process.mjs',
  'check-card-qa.mjs',
  'check-card-source-alignment.mjs',
  'check-definition-lock.mjs',
  'check-ep-deliverables.mjs',
  'check-ep-return-basis.mjs',
  'check-forecast-contracts.mjs',
  'check-holdings-signoff.mjs',
  'check-humanizer.mjs',
  'check-ma20-coverage.mjs',
  'check-market-pack.mjs',
  'check-predicate-parity.mjs',
  'check-research-mainline-strategy.mjs',
  'check-roster-coverage.mjs',
  'check-scoring-population.mjs',
  'check-sector-board.mjs',
  'check-shorts.mjs',
  'check-tracking-universe.mjs',
  'check-visual-signoff.mjs',
  'check-weekly-taiwan-watch.mjs',
  'compute-verdicts.mjs',
  'lint-deliverable.mjs',
  'render-shorts.mjs',
  'verify-published-calls.mjs',
]

// producer（不是 gate，但 gate 依賴它們的產物；缺了整條線起不來）。
// 分開列是因為它們不被 check-all spawn，卻是 run-slot DAG 的節點——
// 混進上面那組會讓「check-all 會 spawn 它」這句註解變成謊。
const EXPECTED_DAG_PRODUCERS = [
  'collect-market-pack.mjs',
  'collect-reveal-daily.mjs',   // ②格 stage_a 紅天數的唯一輸入
  'collect-sector-board.mjs',
  'collect-weekly-scorecard.mjs',
  'gen-weekly-scorecard.mjs',
  'promote-draft.mjs',
]

// 人工執行的 report-only 診斷工具。它不是 aggregate child，不得混進上面的
// spawn exact-equality；但缺檔會讓 playbook 宣告的錄前可見性無法使用。
const EXPECTED_OPERATOR_TOOLS = [
  'audit-script-progression.mjs',
]

// EP49+ 錄音快速路徑不全由 aggregate spawn，但它們是 playbook／launchd／
// recording-ready 明示的 production surface。漏進 commit 時，工作樹會綠、
// clean clone 卻在錄音日才發現工具不存在，所以另外做 shipped inventory。
const EXPECTED_RECORDING_WORKFLOW_FILES = [
  'tools/check-active-episode-date.mjs',
  'tools/check-editorial-intake.mjs',
  'tools/check-friday-events.mjs',
  // prepare-industry-map-week 與 build-cowork-brief 都 top-level import 它；缺了本週排課直接 throw。
  'tools/check-industry-map-curriculum.mjs',
  'tools/check-insight-spine.mjs',
  'tools/check-node-runtime-callsites.mjs',
  'tools/check-post-close-scheduler.mjs',
  'tools/check-recording-ready.mjs',
  'tools/check-recording-refresh-scheduler.mjs',
  'tools/com.jiucai.podcast.recording-refresh.plist',
  'tools/collect-editorial-intake.mjs',
  'tools/init-reveal-adjudication.mjs',
  'tools/insight-spine.template.json',
  'tools/lib/recording-market-pack.mjs',
  'tools/prepare-industry-map-week.mjs',
  'tools/refresh-recording-market-pack.mjs',
  'tools/rollover-episode-registry.mjs',
]

// 三種依賴，缺了的後果完全不同——混成一組會讓訊息騙人。全部都要進版控，
// 但只有第一組是「缺了 import 當場 throw」。
const DEPENDENCY_TIERS = [
  ['module-load 必需（缺了 import 就 throw）', [
    'data/forecast-roster.json',   // check-roster-coverage.mjs:20 top-level readFileSync，無護衛
    'data/stock-names.json',       // 同上，:21
    'data/ordinary-share-rule.json', // lib/ordinary-share.mjs 在 import 時讀
    'tools/lib/audience-tone-contract.mjs',
    'tools/lib/bound-method-roles.mjs',
    'tools/lib/bound-method-snapshots.mjs',
    'tools/lib/voice-05-contract.mjs',
    // check-research-mainline-strategy／record-missed／settle／hybrid 都 top-level import 它（v2 policy lineage 與交易日曆）。
    'tools/lib/research-mainline-lineage.mjs',
    'tools/lib/card-qa-base.mjs',
    'tools/lib/market-fetch.mjs',
    // 對帳單管線的兩支共用模組：collect/verify 都是 top-level import，缺檔當場 throw。
    // 它們原本不在這張清單裡，等於「新增共用模組忘了進版控」這件事沒有任何一關看得到。
    'tools/lib/weekly-scorecard-dividend.mjs',
    'tools/lib/official-capital-events.mjs',
    'tools/lib/ordinary-share.mjs',
    'tools/lib/q1-sector-confirmation.mjs',
    'tools/lib/shorts-audio-timeline.mjs',
    'tools/lib/shorts-candidates.mjs',
  ]],
  ['runtime 必需（載得起來，但那一關跑不完）', [
    'tools/market-pack.schema.json',  // check-market-pack 驗契約要用
    'tools/audience-brief.template.json',
    'tools/audience-tone-signoff.template.json',
    'tools/shorts-policy.json',           // check-shorts 與 render-shorts 的 typed mechanics source
    'data/biaotai-selection-policy-a3-sector-first-r1-2026-08-23.json',
    'data/strategy-evaluation/research-mainline-shadow-policy-v1.json',
    // index active 換成 v2 後，checker 沿 lineage 讀 v2 與它的 amendment 授權；缺任一檔整條 research-mainline 驗證停擺。
    'data/strategy-evaluation/research-mainline-shadow-policy-v2.json',
    'data/strategy-evaluation/research-mainline-shadow-v2-amendment-authority-2026-09-25.json',
    'data/strategy-evaluation/research-mainline-shadow-index.json',
    'data/sector-taxonomy.json',      // collect-sector-board.mjs:155
    'tools/calibrate-flow-tolerance.mjs', // check-market-pack.mjs:442 叫操作者去跑它
  ]],
  ['缺了會降級而不是失敗（仍要進版控，否則降級是隱形的）', [
    'data/flow-tolerance-calibration.json', // check-market-pack.mjs:128-137 有 existsSync 護衛，缺了 gross-leg 只出 note
    'data/tpex-corporate-actions.json',
  ]],
]

// git 版控查詢。
//
// 沒有 .git 時退回只驗「檔案存在」。**這是比較弱的宣稱，不要當成等價。**
// 純 `git archive <tree>` 產出的 artifact 確實只含 committed tree，那種 CI 不算假綠；
// 但 `git archive --add-virtual-file=` 或解壓後 overlay 都能造出「artifact 裡有、
// commit tree 裡沒有」的檔。所以 no-git fallback 只證明「這份 artifact 裡存在」，
// 不證明 git provenance。要真的守住 provenance，CI 應該用 clone 而不是 archive。
function trackedCheck() {
  try {
    execFileSync('git', ['rev-parse', '--is-inside-work-tree'], {
      cwd: repoRoot, stdio: ['ignore', 'pipe', 'pipe'],
    })
  } catch {
    return null // 不在 work tree（多半是 git archive 解出來的），退回只驗存在
  }
  return (rel) => {
    try {
      execFileSync('git', ['ls-files', '--error-unmatch', rel], {
        cwd: repoRoot, stdio: ['ignore', 'pipe', 'pipe'],
      })
      return true
    } catch {
      return false
    }
  }
}

const isTracked = trackedCheck()

// resolve 完還要確認檔案真的在。`import.meta.resolve('./not-there.mjs')` 不會 throw，
// 它照樣回一個 file: URL——只看 throw 的話，相對路徑打錯完全抓不到。
function unresolvableSpecs(fromAbs, specs) {
  const bad = []
  for (const spec of specs) {
    if (isBuiltin(spec)) continue
    let url
    try {
      url = import.meta.resolve(spec, `file://${fromAbs}`)
    } catch {
      bad.push(`解不到 import 目標 ${spec}`)
      continue
    }
    if (url.startsWith('file:') && !existsSync(fileURLToPath(url))) {
      bad.push(`import 目標檔不存在 ${spec}`)
    }
  }
  return bad
}

function assertShipped(rel, why) {
  const abs = path.join(podcastDir, rel)
  assert.ok(existsSync(abs), `${rel} 不存在——${why}`)
  if (isTracked) {
    assert.ok(
      isTracked(path.join('podcast', rel)),
      `${rel} 存在但**沒進版控**——${why}。` +
        '工作樹跑得動不算數，別人 clone 下來就沒有。',
    )
  }
}

test('check-all 呼叫的 29 支 child tool 全部進版控', () => {
  for (const gate of EXPECTED_CHILD_GATES) {
    assertShipped(`tools/${gate}`, 'check-all 會 spawn 它，缺了那一關就永遠是「工具不存在」')
  }
  for (const producer of EXPECTED_DAG_PRODUCERS) {
    assertShipped(`tools/${producer}`, 'run-slot DAG 會 spawn 它，缺了那條線起不來')
  }
})

test('report-only operator tool 全部進版控', () => {
  for (const tool of EXPECTED_OPERATOR_TOOLS) {
    assertShipped(`tools/${tool}`, 'playbook 提供人工診斷入口，缺了就沒有錄前 candidate report')
  }
})

test('EP49+ recording workflow production files 全部進版控', () => {
  for (const rel of EXPECTED_RECORDING_WORKFLOW_FILES) {
    assertShipped(rel, '錄音快速路徑或 scheduler 直接引用，漏檔會讓 clean clone 到錄音日才壞')
  }
})

test('寫死的清單與 check-all 實際呼叫的一致（雙向）', () => {
  const source = readFileSync(path.join(toolsDir, 'ep-deliverables.check-all.mjs'), 'utf8')
  const actual = new Set()
  const directlySpawned = new Set(
    [...source.matchAll(/\brun\('([a-z0-9_.-]+\.mjs)'/g)].map((match) => match[1]),
  )
  for (const producer of EXPECTED_DAG_PRODUCERS) {
    assert.ok(!directlySpawned.has(producer), `aggregate 不得偷跑 producer：${producer}`)
  }
  for (const match of source.matchAll(/'([a-z0-9_.-]+\.mjs)'/g)) {
    const script = match[1]
    if (script === 'ep-deliverables.check-all.mjs') continue
    if (EXPECTED_DAG_PRODUCERS.includes(script)) continue
    actual.add(script)
  }
  assert.deepEqual(
    [...actual].sort(),
    [...EXPECTED_CHILD_GATES].sort(),
    '接線變了：check-all 新增／移除了 child tool，但這張清單沒跟著改。' +
      '新增 gate 時要一起更新這裡，那正是要的 review signal。',
  )
})

for (const [tier, files] of DEPENDENCY_TIERS) {
  test(`資料與共用模組進版控 · ${tier}`, () => {
    for (const rel of files) assertShipped(rel, tier)
  })
}

test('29 支 child tool 語法正確，且每一個 import 目標都解析得到', () => {
  // **絕對不能 import 它們。** 這些是 CLI，top-level 就會動作——第一版用
  // `await import()` 去試「載不載得起來」，結果 import `backup-raw.mjs` 時
  // 因為沒有 `--check` 進了真備份模式，跑了 rclone、把 78 個檔 38 MB 傳上雲端、
  // 還寫了 receipt。測試不該有副作用，尤其不該有對外副作用。
  //
  // 改成純靜態：`node --check` 驗語法（不執行），再逐一 resolve 每個 import 目標。
  // 這樣抓得到「語法錯、相對路徑錯、套件沒裝／沒宣告」，而且零副作用。
  // 抓不到的是 top-level 讀檔失敗——那本來就該由各工具自己的 runtime 訊息負責，
  // 不該假裝這支測試驗得到。
  const failures = []
  for (const gate of EXPECTED_CHILD_GATES) {
    const abs = path.join(toolsDir, gate)
    try {
      execFileSync(process.execPath, ['--check', abs], { stdio: ['ignore', 'pipe', 'pipe'] })
    } catch (e) {
      failures.push(`${gate}: 語法錯 — ${`${e.stdout ?? ''}${e.stderr ?? ''}`.split('\n')[0].slice(0, 100)}`)
      continue
    }
    const src = readFileSync(abs, 'utf8')
    const specs = new Set()
    // 兩種 import 形式分開抓，而且一定要有 `from` 或直接接引號。
    // 寫成 `import\s[^'"]*['"]` 的話 `[^'"]*` 會跨行，把後面註解裡的引號當成 import 目標
    //（實測誤抓到 `RGBA`、`=`、`data/ordinary-share-rule.json`）。
    for (const m of src.matchAll(/^[ \t]*import\s+[^'"]*?\sfrom\s+['"]([^'"]+)['"]/gm)) specs.add(m[1])
    for (const m of src.matchAll(/^[ \t]*import\s+['"]([^'"]+)['"]/gm)) specs.add(m[1])
    for (const m of src.matchAll(/\brequire_?\(\s*['"]([^'"]+)['"]\s*\)/g)) specs.add(m[1])
    failures.push(...unresolvableSpecs(abs, specs).map((s) => `${gate}: ${s}`))
  }
  assert.deepEqual(failures, [], `以下 child tool 有問題：\n      ${failures.join('\n      ')}`)
})

test('negative fixture：相對 import 指向不存在的檔，必須被抓到', () => {
  // 這一案存在的理由：`import.meta.resolve('./not-there.mjs')` **不會 throw**，
  // 它照樣回一個 file: URL（裸套件才會 throw ERR_MODULE_NOT_FOUND）。
  // 只靠 resolve 不 throw 來判「解得到」，等於完全漏掉相對路徑打錯的情形——
  // 那是本測試自己的假綠。所以 resolve 完還要 existsSync。
  const fixture = path.join(toolsDir, '.gate-inventory-fixture.mjs')
  writeFileSync(fixture, "import x from './definitely-not-present.mjs'\n")
  try {
    const found = unresolvableSpecs(fixture, new Set(['./definitely-not-present.mjs']))
    assert.equal(found.length, 1, '相對 import 指向不存在的檔沒被抓到')
    assert.match(found[0], /definitely-not-present\.mjs/)
    // 反面：真的存在的相對 import 不能被誤報
    assert.deepEqual(unresolvableSpecs(fixture, new Set(['./ep-deliverables.check-all.mjs'])), [])
  } finally {
    rmSync(fixture, { force: true })
  }
})

test('工具用到的外部套件都在 package.json 宣告過', () => {
  const pkg = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8'))
  const declared = new Set(Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }))
  const require_ = createRequire(import.meta.url)
  const undeclared = new Set()

  for (const gate of EXPECTED_CHILD_GATES) {
    const src = readFileSync(path.join(toolsDir, gate), 'utf8')
    // (?<![\w$-])：`'--files-from', '-'` 這種 CLI 參數字串不是 import（backup-raw.mjs 誤判成套件 `, `）。
    for (const m of src.matchAll(/(?<![\w$-])(?:from|import|require_?)\s*\(?\s*'([^'.][^']*)'/g)) {
      const spec = m[1]
      // 舊式寫法 `import fs from 'fs'` 沒有 node: 前綴，要靠 isBuiltin 認出來，
      // 否則會把內建模組誤報成沒宣告的套件。
      if (spec.startsWith('.') || isBuiltin(spec)) continue
      const pkgName = spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0]
      if (!declared.has(pkgName)) undeclared.add(`${gate} → ${pkgName}`)
    }
  }

  assert.deepEqual(
    [...undeclared],
    [],
    '這些套件被用到但沒宣告，等於在賭上層目錄剛好有：\n      ' + [...undeclared].join('\n      '),
  )
  // 反面：宣告了但沒人用也是壞味道，不過那不該擋 merge，只在這裡留一個可見的事實
  for (const name of declared) require_.resolve(name)
})
