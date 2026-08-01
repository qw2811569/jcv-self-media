#!/usr/bin/env node
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import {
  buildCommands,
  findLedgerTail,
  readArtifactState,
  runSlotShell,
} from './run-slot.mjs'
import { nextSteps } from './lib/slot-steps.mjs'

const FAKE_TOOL_SOURCE = String.raw`#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'

const tool = path.basename(process.argv[1])
const args = process.argv.slice(2)
const arg = (name) => {
  const index = args.indexOf(name)
  return index === -1 ? null : args[index + 1]
}
const episodeArg = arg('--episode') ?? args[0]
fs.appendFileSync('spawn.log', tool + '\n')
if (episodeArg?.startsWith('ep')) fs.mkdirSync(episodeArg, { recursive: true })

if (tool === 'collect-market-pack.mjs') {
  fs.writeFileSync(
    path.join(episodeArg, 'market-pack.draft.json'),
    JSON.stringify({
      schema_version: 'market-pack/v1',
      episode: Number(episodeArg.slice(2)),
      extensions: {},
    }) + '\n'
  )
} else if (tool === 'check-market-pack.mjs') {
  if (!fs.existsSync(arg('--pack'))) process.exit(8)
} else if (tool === 'collect-sector-board.mjs') {
  fs.writeFileSync(
    path.join(episodeArg, 'sector-board.draft.json'),
    JSON.stringify({
      schema_version: 'sector-board/v1',
      episode: Number(episodeArg.slice(2)),
      extensions: {},
    }) + '\n'
  )
} else if (tool === 'check-sector-board.mjs') {
  if (!fs.existsSync(arg('--scan')) || !fs.existsSync(arg('--market-pack'))) process.exit(8)
} else if (tool === 'promote-draft.mjs') {
  const [episode, kind] = args
  fs.renameSync(
    path.join(episode, kind + '.draft.json'),
    path.join(episode, kind + '.json')
  )
} else if (tool === 'collect-weekly-scorecard.mjs') {
  fs.writeFileSync(
    path.join(episodeArg, 'weekly-scorecard-2026-07-29-data.json'),
    '{}\n'
  )
} else if (tool === 'gen-weekly-scorecard.mjs') {
  fs.writeFileSync(path.join(episodeArg, 'EP41-每週對帳單-2026-07-29.html'), '<html></html>\n')
  fs.writeFileSync(path.join(episodeArg, 'EP41-每週對帳單-2026-07-29.jpg'), 'fake\n')
} else if (tool === 'verify-weekly-scorecard.mjs') {
  for (const name of [
    'weekly-scorecard-2026-07-29-data.json',
    'EP41-每週對帳單-2026-07-29.html',
    'EP41-每週對帳單-2026-07-29.jpg',
  ]) {
    if (!fs.existsSync(path.join(episodeArg, name))) process.exit(8)
  }
}
`

function makeFakePodcast(t, { ledgerEpisode = 40 } = {}) {
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'run-slot-spawn-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  const toolsDir = path.join(podcastDir, 'tools')
  fs.mkdirSync(toolsDir)
  for (const name of [
    'collect-market-pack.mjs',
    'check-market-pack.mjs',
    'promote-draft.mjs',
    'collect-sector-board.mjs',
    'check-sector-board.mjs',
    'collect-weekly-scorecard.mjs',
    'gen-weekly-scorecard.mjs',
    'verify-weekly-scorecard.mjs',
  ]) {
    fs.writeFileSync(path.join(toolsDir, name), FAKE_TOOL_SOURCE)
  }
  const checklistPath = path.join(podcastDir, 'ep-planning-checklist.md')
  fs.writeFileSync(
    checklistPath,
    [
      '# checklist',
      '## 3. 主題 Ledger（每集錄完 append 一行，防重講）',
      '| EP | 日期 | 主題 |',
      '|---|---|---|',
      `| EP${ledgerEpisode} | 7/24(五) | fixture |`,
      '## 4. next',
    ].join('\n')
  )
  return { checklistPath, podcastDir }
}

const quietStream = { write() {} }

function captureStream() {
  let value = ''
  return {
    stream: { write(chunk) { value += String(chunk) } },
    read() { return value },
  }
}

// 期望值來自 EPISODE-PLAYBOOK P1：唯一 authority 是
// ep-planning-checklist.md「§3 主題 Ledger」的尾列，不是全文最後一個 EP 表格列。
test('Slice 1：只取 §3 Ledger 尾列，忽略後續章節的 EP 表格', () => {
  const checklist = [
    '# checklist',
    '## 3. 主題 Ledger（每集錄完 append 一行，防重講）',
    '| EP | 日期 | 主題 |',
    '|---|---|---|',
    '| EP39 | 7/22(三) | 補漲 |',
    '| EP40 | 7/24(五) | frozen calls |',
    '## 4. 其他表格',
    '| EP99 | 不是 Ledger | 不得採用 |',
  ].join('\n')

  assert.equal(findLedgerTail(checklist), '| EP40 | 7/24(五) | frozen calls |')
})

// §5.3 的 canonical 邊界是 checker/promote；薄殼只辨識檔案生命週期，
// 不複刻 checker schema。若舊 canonical 與新 draft 並存，新 draft 必須優先，
// 否則未驗的新資料會被舊檔遮住。
test('Slice 2：artifact 回讀以 draft 優先；scorecard 驗過前仍是 draft', (t) => {
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'run-slot-artifacts-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  const episodeDir = path.join(podcastDir, 'ep41')
  fs.mkdirSync(episodeDir)
  for (const name of [
    'market-pack.json',
    'market-pack.draft.json',
    'sector-board.json',
    'weekly-scorecard-2026-07-28-data.json',
  ]) {
    fs.writeFileSync(path.join(episodeDir, name), '{}\n')
  }
  fs.writeFileSync(
    path.join(episodeDir, 'sector-board.json'),
    JSON.stringify({
      schema_version: 'sector-board/v1',
      episode: 41,
      extensions: {},
    })
  )

  assert.deepEqual(readArtifactState(podcastDir, 'ep41'), {
    marketPack: 'draft',
    sectorBoard: 'canonical',
    weeklyScorecard: 'draft',
    revealDaily: 'absent',
    verdicts: 'absent',
    biaotaiScan: 'absent',
  })
  assert.equal(
    readArtifactState(podcastDir, 'ep41', { 'verify-weekly-scorecard': 'pass' }).weeklyScorecard,
    'canonical'
  )
})

// 期望值逐字來自 EPISODE-PLAYBOOK §5.3 的三條序列：
// market/sector = collect→check→promote；scorecard = collect→gen→verify。
// 集號依 2026-07-29 規範一律 ep<N>，不得退回裸數字。
test('Slice 3：每個 logical step 建出 playbook 指令，集號一律 ep<N>', () => {
  const params = {
    episodeArg: 'ep41',
    week: '2026-07-27',
    baseline: '2026-07-24',
    end: '2026-07-29',
  }
  const node = process.execPath
  const command = (tool, ...args) => ({ file: node, args: [`tools/${tool}`, ...args] })

  assert.deepEqual(buildCommands('collect-market-pack', params), [
    command('collect-market-pack.mjs', '--episode', 'ep41', '--week', '2026-07-27'),
  ])
  assert.deepEqual(buildCommands('check-market-pack', params), [
    command('check-market-pack.mjs', '--pack', 'ep41/market-pack.draft.json'),
    command('promote-draft.mjs', 'ep41', 'market-pack'),
  ])
  assert.deepEqual(buildCommands('collect-sector-board', params), [
    command(
      'collect-sector-board.mjs',
      '--episode', 'ep41',
      '--baseline', '2026-07-24',
      '--end', '2026-07-29'
    ),
  ])
  assert.deepEqual(buildCommands('check-sector-board', params), [
    command(
      'check-sector-board.mjs',
      '--scan', 'ep41/sector-board.draft.json',
      '--market-pack', 'ep41/market-pack.json'
    ),
    command('promote-draft.mjs', 'ep41', 'sector-board'),
  ])
  assert.deepEqual(buildCommands('collect-weekly-scorecard', params), [
    command('collect-weekly-scorecard.mjs', '--episode', 'ep41'),
  ])
  assert.deepEqual(buildCommands('verify-weekly-scorecard', params), [
    command('gen-weekly-scorecard.mjs', '--episode', 'ep41'),
    command('verify-weekly-scorecard.mjs', '--episode', 'ep41'),
  ])
})

// 這片測的是薄殼的 public seam，不 mock child_process：同名假工具真的由 OS spawn，
// 但只在 mkdtemp 內寫 fixture artifact，完全不碰 collect 的外部資料源。
test('Slice 4：真 spawn 後逐步回讀 artifact，跑完整條 §5.3 producer DAG', (t) => {
  const { checklistPath, podcastDir } = makeFakePodcast(t)
  const result = runSlotShell({
    podcastDir,
    checklistPath,
    week: '2026-07-27',
    baseline: '2026-07-24',
    end: '2026-07-29',
    stdout: quietStream,
    stderr: quietStream,
  })

  assert.equal(result.episodeArg, 'ep41')
  assert.equal(result.slotType, 'wed')
  assert.equal(result.status, 'WAITING_FOR_INPUT')
  assert.deepEqual(result.state, {
    slot: 'wed',
    marketPack: 'canonical',
    sectorBoard: 'canonical',
    weeklyScorecard: 'canonical',
    revealDaily: 'absent',
    verdicts: 'absent',
    biaotaiScan: 'absent',
  })
  assert.deepEqual(
    fs.readFileSync(path.join(podcastDir, 'spawn.log'), 'utf8').trim().split('\n'),
    [
      'collect-market-pack.mjs',
      'collect-weekly-scorecard.mjs',
      'check-market-pack.mjs',
      'promote-draft.mjs',
      'gen-weekly-scorecard.mjs',
      'verify-weekly-scorecard.mjs',
      'collect-sector-board.mjs',
      'check-sector-board.mjs',
      'promote-draft.mjs',
    ]
  )
})

// §5.3 明定 A/B 是獨立支線；market gate 紅只能卡 market→sector，
// 不得讓 scorecard 一起餓死。非零 exit 是薄殼唯一可用的 gate failure 訊號。
test('Slice 5：子行程非零即 fail-closed 該線，獨立 scorecard 仍跑完', (t) => {
  const { checklistPath, podcastDir } = makeFakePodcast(t)
  fs.writeFileSync(
    path.join(podcastDir, 'tools/check-market-pack.mjs'),
    [
      "import fs from 'node:fs'",
      "fs.appendFileSync('spawn.log', 'check-market-pack.mjs\\n')",
      'process.exit(9)',
    ].join('\n')
  )

  const result = runSlotShell({
    podcastDir,
    checklistPath,
    week: '2026-07-27',
    baseline: '2026-07-24',
    end: '2026-07-29',
    stdout: quietStream,
    stderr: quietStream,
  })

  assert.equal(result.status, 'BLOCKED')
  assert.equal(result.gateResults['check-market-pack'], 'fail')
  assert.deepEqual(result.state, {
    slot: 'wed',
    marketPack: 'draft',
    sectorBoard: 'absent',
    weeklyScorecard: 'canonical',
    revealDaily: 'absent',
    verdicts: 'absent',
    biaotaiScan: 'absent',
  })
  assert.deepEqual(
    fs.readFileSync(path.join(podcastDir, 'spawn.log'), 'utf8').trim().split('\n'),
    [
      'collect-market-pack.mjs',
      'collect-weekly-scorecard.mjs',
      'check-market-pack.mjs',
      'gen-weekly-scorecard.mjs',
      'verify-weekly-scorecard.mjs',
    ]
  )
})

// dry-run 的命令序仍由 runSlot/nextSteps 產生；薄殼只模擬每支 producer
// 成功後的 artifact 狀態，不能另抄一份 DAG。
test('Slice 6：--dry-run 列完整命令但零 spawn、零 artifact 寫入', (t) => {
  const { checklistPath, podcastDir } = makeFakePodcast(t)
  const captured = captureStream()
  const result = runSlotShell({
    podcastDir,
    checklistPath,
    week: '2026-07-27',
    baseline: '2026-07-24',
    end: '2026-07-29',
    dryRun: true,
    stdout: captured.stream,
    stderr: quietStream,
  })

  assert.equal(result.status, 'DRY_RUN')
  assert.equal(fs.existsSync(path.join(podcastDir, 'spawn.log')), false)
  assert.equal(fs.existsSync(path.join(podcastDir, 'ep41')), false)
  assert.deepEqual(
    captured.read().trim().split('\n'),
    [
      'DRY-RUN node tools/collect-market-pack.mjs --episode ep41 --week 2026-07-27',
      'DRY-RUN node tools/collect-weekly-scorecard.mjs --episode ep41',
      'DRY-RUN node tools/check-market-pack.mjs --pack ep41/market-pack.draft.json',
      'DRY-RUN node tools/promote-draft.mjs ep41 market-pack',
      'DRY-RUN node tools/gen-weekly-scorecard.mjs --episode ep41',
      'DRY-RUN node tools/verify-weekly-scorecard.mjs --episode ep41',
      'DRY-RUN node tools/collect-sector-board.mjs --episode ep41 --baseline 2026-07-24 --end 2026-07-29',
      'DRY-RUN node tools/check-sector-board.mjs --scan ep41/sector-board.draft.json --market-pack ep41/market-pack.json',
      'DRY-RUN node tools/promote-draft.mjs ep41 sector-board',
    ]
  )
})

// EXHAUSTED 是 core 的「目前沒機械步驟」；薄殼在三份資料都 canonical 後
// 將它翻成 WAITING_FOR_INPUT。resume 時已有卡檔就只重跑 read-only verify，
// 不重 render，避免讓既有視覺簽核失效。
test('Slice 7：resume 只補 verify，終態由薄殼翻成 WAITING_FOR_INPUT', (t) => {
  const { checklistPath, podcastDir } = makeFakePodcast(t)
  const episodeDir = path.join(podcastDir, 'ep41')
  fs.mkdirSync(episodeDir)
  for (const [name, body] of [
    ['market-pack.json', `${JSON.stringify({
      schema_version: 'market-pack/v1',
      episode: 41,
      extensions: {},
    })}\n`],
    ['sector-board.json', `${JSON.stringify({
      schema_version: 'sector-board/v1',
      episode: 41,
      extensions: {},
    })}\n`],
    ['weekly-scorecard-2026-07-29-data.json', '{}\n'],
    ['EP41-每週對帳單-2026-07-29.html', '<html></html>\n'],
    ['EP41-每週對帳單-2026-07-29.jpg', 'fake\n'],
  ]) {
    fs.writeFileSync(path.join(episodeDir, name), body)
  }

  const result = runSlotShell({
    podcastDir,
    checklistPath,
    stdout: quietStream,
    stderr: quietStream,
  })

  assert.equal(result.status, 'WAITING_FOR_INPUT')
  assert.deepEqual(result.ran, ['verify-weekly-scorecard'])
  assert.equal(
    fs.readFileSync(path.join(podcastDir, 'spawn.log'), 'utf8').trim(),
    'verify-weekly-scorecard.mjs'
  )
})

// public seam 是 CLI，不是只有測試可 import 的函式。這裡另起真正 node process，
// dry-run fixture 保證不會誤碰 production collect。
test('Slice 8：CLI 可直接執行，輸出 ep/slot/status 且 dry-run exit 0', (t) => {
  const { checklistPath, podcastDir } = makeFakePodcast(t)
  const child = spawnSync(
    process.execPath,
    [
      path.join(import.meta.dirname, 'run-slot.mjs'),
      '--podcast-dir', podcastDir,
      '--checklist', checklistPath,
      '--week', '2026-07-27',
      '--baseline', '2026-07-24',
      '--end', '2026-07-29',
      '--dry-run',
    ],
    { encoding: 'utf8' }
  )

  assert.equal(child.status, 0, child.stderr)
  assert.match(child.stdout, /DRY-RUN node tools\/collect-market-pack\.mjs/)
  assert.match(child.stdout, /RUN-SLOT ep41 slot=wed status=DRY_RUN/)
  assert.equal(fs.existsSync(path.join(podcastDir, 'spawn.log')), false)
})

// EPISODE-PLAYBOOK §8.7 是 existence-only 的反例：ep41 的兩份試跑 canonical
// 都通過舊 checker，但 extensions.pipeline_dryrun 明令必須重 collect。
// 薄殼只讀 lifecycle envelope，不重做 rows 等深層 schema。
test('Slice 9：pipeline_dryrun／identity 漂移不得被存在性誤判 canonical', (t) => {
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'run-slot-envelope-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  const episodeDir = path.join(podcastDir, 'ep41')
  fs.mkdirSync(episodeDir)
  fs.writeFileSync(
    path.join(episodeDir, 'market-pack.json'),
    JSON.stringify({
      schema_version: 'market-pack/v1',
      episode: 41,
      extensions: { pipeline_dryrun: { why: 'fixture' } },
    })
  )
  fs.writeFileSync(
    path.join(episodeDir, 'sector-board.json'),
    JSON.stringify({
      schema_version: 'sector-board/v1',
      episode: 42,
      extensions: {},
    })
  )

  assert.deepEqual(readArtifactState(podcastDir, 'ep41'), {
    marketPack: 'absent',
    sectorBoard: 'absent',
    weeklyScorecard: 'absent',
    // 週五線（2026-08-01 補進 DAG）
    revealDaily: 'absent',
    verdicts: 'absent',
    biaotaiScan: 'absent',
  })
})

test('週五集只排週五線，不會把週三的 collector 叫起來（反之亦然）', () => {
  const friSteps = nextSteps({
    slot: 'fri', marketPack: 'absent', sectorBoard: 'absent', weeklyScorecard: 'absent',
    revealDaily: 'absent', verdicts: 'absent', biaotaiScan: 'absent',
  })
  assert.deepEqual(friSteps.sort(), ['collect-reveal-daily', 'scan-biaotai'].sort(),
    '週五第一輪只有兩條無相依線；verdicts 要等 revealDaily canonical')
  assert.ok(!friSteps.includes('collect-market-pack'), '§8.4：週五不產 market-pack')

  const wedSteps = nextSteps({
    slot: 'wed', marketPack: 'absent', sectorBoard: 'absent', weeklyScorecard: 'absent',
    revealDaily: 'absent', verdicts: 'absent', biaotaiScan: 'absent',
  })
  assert.ok(!wedSteps.includes('collect-reveal-daily'), '週三集不開獎')
  assert.ok(!wedSteps.includes('scan-biaotai'), '週三集不掃新榜')
})

test('開獎線：日線到位才准算 verdict', () => {
  const before = nextSteps({ slot: 'fri', revealDaily: 'absent', verdicts: 'absent', biaotaiScan: 'canonical' })
  assert.ok(!before.includes('compute-verdicts'), 'revealDaily 還沒好就不得算 verdict（②格 stage_a 會缺輸入）')

  const after = nextSteps({ slot: 'fri', revealDaily: 'canonical', verdicts: 'absent', biaotaiScan: 'canonical' })
  assert.ok(after.includes('compute-verdicts'), '日線 canonical 後才排 compute-verdicts')
})
