#!/usr/bin/env node
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import {
  buildCommands,
  findLedgerTail,
  formatFailureCause,
  readArtifactState,
  runSlotShell,
  weeklyScorecardNeedsRender,
  writeBiaotaiFinalizationMarker,
} from './run-slot.mjs'
import { nextSteps } from './lib/slot-steps.mjs'
import { sha256File } from './lib/production-receipt.mjs'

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
  const recording = args.includes('--recording')
  fs.writeFileSync(
    path.join(episodeArg, recording ? 'recording-market-pack.draft.json' : 'market-pack.draft.json'),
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
  const cardDir = path.join(episodeArg, '每週對帳單')
  fs.mkdirSync(cardDir, { recursive: true })
  fs.writeFileSync(path.join(cardDir, 'EP41-每週對帳單-2026-07-29.html'), '<html></html>\n')
  fs.writeFileSync(path.join(cardDir, 'EP41-每週對帳單-2026-07-29.jpg'), 'fake\n')
} else if (tool === 'verify-weekly-scorecard.mjs') {
  if (!fs.existsSync(path.join(episodeArg, 'weekly-scorecard-2026-07-29-data.json'))) process.exit(8)
  for (const name of ['EP41-每週對帳單-2026-07-29.html', 'EP41-每週對帳單-2026-07-29.jpg']) {
    if (!fs.existsSync(path.join(episodeArg, '每週對帳單', name))) process.exit(8)
  }
}
`

const FAKE_FRIDAY_SCAN_SOURCE = String.raw`#!/usr/bin/env python3
import json
import os
import pathlib
import sys

node_binary = pathlib.Path(os.environ.get('PODCAST_NODE_BIN', ''))
if not node_binary.is_absolute() or not node_binary.is_file():
    raise SystemExit(17)

args = sys.argv[1:]
def value(flag):
    return args[args.index(flag) + 1]

episode = value('--episode')
episode_dir = pathlib.Path(episode)
episode_dir.mkdir(parents=True, exist_ok=True)
with pathlib.Path('scan-args.jsonl').open('a', encoding='utf-8') as handle:
    handle.write(json.dumps(args, ensure_ascii=False) + '\n')

receipt_flag = '--selection-preflight'
if receipt_flag not in args:
    if '--no-history-write' not in args or '--no-policy-ledger-write' not in args:
        raise SystemExit(11)
    embedded = {
        'contract_version': 'selected-prefix-preflight-v1',
        'gate': 'PENDING',
        'as_of_date': value('--week-end'),
        'end_date_exclusive': '2026-08-15',
    }
    is_final = False
else:
    if '--no-history-write' in args or '--no-policy-ledger-write' in args:
        raise SystemExit(12)
    receipt = json.loads(pathlib.Path(value(receipt_flag)).read_text(encoding='utf-8'))
    if receipt.get('gate') != 'PASS':
        raise SystemExit(13)
    embedded = receipt
    is_final = True

(episode_dir / 'biaotai-scan.json').write_text(
    json.dumps({
        'metadata': {
            'episode': int(episode.removeprefix('ep')),
            'week_start': value('--week-start') + '(Mon)',
            'selection_week_end': value('--week-end'),
            'price_start': value('--price-start') + '(Fri)',
        },
        'selection_policy': {
            'policy_version': 'a2-provisional-r1-2026-08-15',
            'adoption': {
                'owner_override_episode': 'EP46',
                'owner_override_counts_toward_validation': True,
            },
        },
        'selection_preflight': embedded,
    }, ensure_ascii=False) + '\n',
    encoding='utf-8',
)
if is_final:
    if pathlib.Path('fail-final-after-pass-scan').exists():
        raise SystemExit(14)
    pathlib.Path('history-write.log').write_text('final-only\n', encoding='utf-8')
    pathlib.Path('ledger-write.log').write_text('final-only\n', encoding='utf-8')
`

const FAKE_FRIDAY_PREFLIGHT_SOURCE = String.raw`#!/usr/bin/env node
import fs from 'node:fs'

const args = process.argv.slice(2)
const value = (flag) => args[args.indexOf(flag) + 1]
if (args.includes('--verify-receipt')) {
  const scan = JSON.parse(fs.readFileSync(value('--scan'), 'utf8'))
  const receipt = JSON.parse(fs.readFileSync(value('--verify-receipt'), 'utf8'))
  if (scan.selection_preflight?.gate !== 'PENDING' || receipt.gate !== 'PASS') process.exit(23)
  fs.appendFileSync('spawn.log', 'preflight-new-call.mjs:verify\n')
  process.exit(0)
}
const scan = JSON.parse(fs.readFileSync(value('--scan'), 'utf8'))
if (scan.selection_preflight?.gate !== 'PENDING') process.exit(21)
if (value('--selection-slot-date') !== '2026-08-14') process.exit(22)
fs.appendFileSync('spawn.log', 'preflight-new-call.mjs\n')
fs.writeFileSync('ep46/selection-first-pass.json', JSON.stringify(scan) + '\n')
fs.writeFileSync(value('--output'), JSON.stringify({
  contract_version: 'selected-prefix-preflight-v1',
  gate: 'PASS',
  as_of_date: '2026-08-14',
  end_date_exclusive: '2026-08-15',
}) + '\n')
`

const FAKE_FRIDAY_TOOL_SOURCE = String.raw`#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'

const tool = path.basename(process.argv[1])
const args = process.argv.slice(2)
const episode = args.find((arg) => /^ep\d+$/.test(arg)) ?? 'ep46'
fs.mkdirSync(episode, { recursive: true })
fs.appendFileSync('spawn.log', tool + '\n')
if (tool === 'settle-research-mainline.mjs') {
  console.log('SKIP source=ep44 reveal=ep46 reason=SOURCE_EPISODE_NOT_INDEXED')
} else if (tool === 'collect-reveal-scan.mjs') {
  fs.writeFileSync(path.join(episode, 'reveal-scan-contract.json'), '{}\n')
} else if (tool === 'collect-reveal-daily.mjs') {
  fs.writeFileSync(path.join(episode, 'reveal-daily.json'), '{}\n')
} else if (tool === 'compute-verdicts.mjs') {
  fs.writeFileSync(path.join(episode, 'verdicts.computed.json'), '{}\n')
} else if (tool === 'check-scoring-population.mjs') {
  if (!fs.existsSync(args[0]) || !fs.existsSync(path.join(episode, 'verdicts.computed.json'))) process.exit(31)
} else if (tool === 'check-biaotai-scan-capability.mjs' || tool === 'check-ma20-coverage.mjs') {
  const scan = JSON.parse(fs.readFileSync(path.join(episode, 'biaotai-scan.json'), 'utf8'))
  if (scan.selection_preflight?.gate !== 'PASS') process.exit(32)
}
`

function makeFakePodcast(t, { ledgerEpisode = 40 } = {}) {
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'run-slot-spawn-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  const toolsDir = path.join(podcastDir, 'tools')
  fs.mkdirSync(toolsDir)
  fs.copyFileSync(path.join(import.meta.dirname, 'episode-types.json'), path.join(toolsDir, 'episode-types.json'))
  fs.copyFileSync(
    path.join(import.meta.dirname, '..', 'episode-registry.json'),
    path.join(podcastDir, 'episode-registry.json'),
  )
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
  return { podcastDir }
}

function makeFakeFridayPodcast(t) {
  const fixture = makeFakePodcast(t)
  const toolsDir = path.join(fixture.podcastDir, 'tools')
  fs.writeFileSync(path.join(toolsDir, 'scan_biaotai.py'), FAKE_FRIDAY_SCAN_SOURCE)
  fs.writeFileSync(path.join(toolsDir, 'preflight-new-call.mjs'), FAKE_FRIDAY_PREFLIGHT_SOURCE)
  for (const name of [
    'collect-reveal-scan.mjs',
    'collect-reveal-daily.mjs',
    'check-reveal-daily.mjs',
    'settle-research-mainline.mjs',
    'check-research-mainline-strategy.mjs',
    'compute-verdicts.mjs',
    'check-scoring-population.mjs',
    'check-biaotai-scan-capability.mjs',
    'check-ma20-coverage.mjs',
  ]) {
    fs.writeFileSync(path.join(toolsDir, name), FAKE_FRIDAY_TOOL_SOURCE)
  }
  const episodeDir = path.join(fixture.podcastDir, 'ep46')
  fs.mkdirSync(episodeDir)
  fs.writeFileSync(path.join(episodeDir, 'scoring-population.json'), '{}\n')
  return fixture
}

function installLiveStrategyFreezeFixture(podcastDir) {
  const sourcePodcastDir = path.resolve(import.meta.dirname, '..')
  const policyDir = path.join(podcastDir, 'data')
  const freezeDir = path.join(policyDir, 'strategy-evaluation')
  fs.mkdirSync(freezeDir, { recursive: true })
  for (const relative of [
    'data/biaotai-selection-policy-a2-r1-2026-08-15.json',
    'data/biaotai-selection-policy-a3-sector-first-r1-2026-08-23.json',
    'data/strategy-evaluation/q1-live-strategy-freeze.json',
  ]) {
    const destination = path.join(podcastDir, relative)
    fs.mkdirSync(path.dirname(destination), { recursive: true })
    fs.copyFileSync(path.join(sourcePodcastDir, relative), destination)
  }
}

const quietStream = { write() {} }
const A2_SELECTION_POLICY =
  'data/biaotai-selection-policy-a2-r1-2026-08-15.json'
const A3_SELECTION_POLICY =
  'data/biaotai-selection-policy-a3-sector-first-r1-2026-08-23.json'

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
    recordingMarketPack: 'absent',
    marketPack: 'draft',
    sectorBoard: 'canonical',
    weeklyScorecard: 'draft',
    revealScan: 'absent',
    revealDaily: 'absent',
    verdicts: 'absent',
    biaotaiScan: 'absent',
  })
  assert.equal(
    readArtifactState(podcastDir, 'ep41', { 'verify-weekly-scorecard': 'pass' }).weeklyScorecard,
    'canonical'
  )
})

test('weekly scorecard render 判斷由 manifest descriptor 解 canonical 子目錄，root 舊檔不算', (t) => {
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'weekly-scorecard-render-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  const episodeDir = path.join(podcastDir, 'ep41')
  fs.mkdirSync(episodeDir)
  fs.writeFileSync(path.join(episodeDir, 'weekly-scorecard-2026-07-29-data.json'), '{}\n')
  const contract = {
    type: {
      manifest_artifacts: {
        weekly_scorecard: '每週對帳單/EP{episode}-每週對帳單-{window_end}.jpg',
      },
    },
  }

  fs.writeFileSync(path.join(episodeDir, 'EP41-每週對帳單-2026-07-29.html'), '<html></html>\n')
  fs.writeFileSync(path.join(episodeDir, 'EP41-每週對帳單-2026-07-29.jpg'), 'legacy\n')
  assert.equal(weeklyScorecardNeedsRender(podcastDir, 'ep41', contract), true)

  const cardDir = path.join(episodeDir, '每週對帳單')
  fs.mkdirSync(cardDir)
  fs.writeFileSync(path.join(cardDir, 'EP41-每週對帳單-2026-07-29.html'), '<html></html>\n')
  fs.writeFileSync(path.join(cardDir, 'EP41-每週對帳單-2026-07-29.jpg'), 'current\n')
  assert.equal(weeklyScorecardNeedsRender(podcastDir, 'ep41', contract), false)

  fs.rmSync(path.join(cardDir, 'EP41-每週對帳單-2026-07-29.html'))
  assert.equal(weeklyScorecardNeedsRender(podcastDir, 'ep41', contract), true)
  assert.throws(
    () => weeklyScorecardNeedsRender(podcastDir, 'ep41', {
      type: { manifest_artifacts: { weekly_scorecard: '../escape-{window_end}.jpg' } },
    }),
    /不是安全的 JPG 相對路徑/,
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
  assert.deepEqual(buildCommands('collect-reveal-scan', params), [
    command('collect-reveal-scan.mjs', 'ep41', '--write'),
  ])
  assert.deepEqual(buildCommands('check-reveal-scan', params), [
    command('collect-reveal-scan.mjs', 'ep41', '--check'),
  ])
  assert.deepEqual(buildCommands('check-reveal-daily', params), [
    command('check-reveal-daily.mjs', 'ep41'),
  ])
  assert.deepEqual(buildCommands('compute-verdicts', params), [
    {
      ...command('settle-research-mainline.mjs', 'ep41', '--write'),
      failureGate: 'research-mainline-settlement',
    },
    {
      ...command('check-research-mainline-strategy.mjs', '--reveal', 'ep41'),
      failureGate: 'research-mainline-strategy',
    },
    command('compute-verdicts.mjs', 'ep41', '--write'),
  ])
  assert.deepEqual(buildCommands('scan-biaotai', params), [
    {
      file: 'python3',
      args: [
        'tools/scan_biaotai.py',
        '--episode', 'ep41',
        '--week-start', '2026-07-27',
        '--week-end', '2026-07-29',
        '--price-start', '2026-07-24',
        '--no-history-write',
        '--no-policy-ledger-write',
      ],
      failureGate: 'scan-biaotai-first',
    },
    {
      ...command(
        'preflight-new-call.mjs',
        '--scan', 'ep41/biaotai-scan.json',
        '--output', 'ep41/selection-preflight.json',
        '--selection-slot-date', '2026-07-29',
      ),
      failureGate: 'selected-prefix-preflight',
    },
    {
      file: 'python3',
      args: [
        'tools/scan_biaotai.py',
        '--episode', 'ep41',
        '--week-start', '2026-07-27',
        '--week-end', '2026-07-29',
        '--price-start', '2026-07-24',
        '--selection-preflight', 'ep41/selection-preflight.json',
      ],
      failureGate: 'scan-biaotai-final',
    },
  ])
})

test('scan-biaotai resume 先驗 frozen first-pass receipt，再只跑 final scanner', () => {
  const commands = buildCommands('scan-biaotai', {
    episodeArg: 'ep48',
    week: '2026-08-17',
    baseline: '2026-08-14',
    end: '2026-08-21',
    selectionFirstPassExists: true,
    selectionReceiptExists: true,
  })
  assert.deepEqual(commands, [
    {
      file: process.execPath,
      args: [
        'tools/preflight-new-call.mjs',
        '--scan', 'ep48/selection-first-pass.json',
        '--verify-receipt', 'ep48/selection-preflight.json',
      ],
      failureGate: 'selected-prefix-preflight',
    },
    {
      file: 'python3',
      args: [
        'tools/scan_biaotai.py',
        '--episode', 'ep48',
        '--week-start', '2026-08-17',
        '--week-end', '2026-08-21',
        '--price-start', '2026-08-14',
        '--selection-preflight', 'ep48/selection-preflight.json',
      ],
      failureGate: 'scan-biaotai-final',
    },
  ])
})

test('休市 Friday scanner 只用 research brief 預先鎖定的 intake SHA 回放', (t) => {
  // 自建 ep58 的三份輸入，不讀工作樹裡沒進版本的真資料（hosted CI 上不存在，參數會靜默消失）。
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'holiday-replay-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  const boardRel = 'ep58/editorial-intake-sources/postclose/sector-board.postclose.json'
  const intakeRel = 'ep58/editorial-intake.postclose-delta.json'
  fs.mkdirSync(path.join(podcastDir, path.dirname(boardRel)), { recursive: true })
  fs.mkdirSync(path.join(podcastDir, 'ep58/cowork'), { recursive: true })
  fs.writeFileSync(path.join(podcastDir, boardRel), `${JSON.stringify({ window: { as_of: '2026-09-24' } })}\n`)
  const intakeBytes = Buffer.from(`${JSON.stringify({
    episode: 'ep58', current_source_receipts: [{ id: 'current_sector_board', path: boardRel }],
  })}\n`)
  fs.writeFileSync(path.join(podcastDir, intakeRel), intakeBytes)
  const pinnedSha = createHash('sha256').update(intakeBytes).digest('hex')
  fs.writeFileSync(path.join(podcastDir, 'ep58/cowork/brief.research.json'), `${JSON.stringify({
    episode: 'ep58', phase: 'research', required_inputs: [{
      role: 'editorial_intake_postclose', path: intakeRel, sha256: pinnedSha, bytes: intakeBytes.length, producer_lane: 'none',
    }],
  })}\n`)
  const commands = buildCommands('scan-biaotai', {
    podcastDir, episodeArg: 'ep58', week: '2026-09-21',
    baseline: '2026-09-18', end: '2026-09-25',
  })
  for (const command of commands.filter(candidate => candidate.file === 'python3')) {
    const closureIndex = command.args.indexOf('--verified-closure-last-session')
    assert.notEqual(closureIndex, -1)
    assert.equal(command.args[closureIndex + 1], '2026-09-24')
    const index = command.args.indexOf('--company-profile-replay')
    assert.notEqual(index, -1)
    assert.equal(command.args[index + 1], intakeRel)
    assert.equal(command.args[index + 3], pinnedSha)
  }
  assert.ok(commands.some(candidate => candidate.file === 'python3'), '至少要有一支 scanner 指令，否則上面的迴圈零次也會綠')
  const openFriday = buildCommands('scan-biaotai', {
    episodeArg: 'ep60', week: '2026-09-28', baseline: '2026-09-24', end: '2026-10-02',
  })
  assert.ok(openFriday.filter(candidate => candidate.file === 'python3')
    .every(command => !command.args.includes('--verified-closure-last-session')))
  const closedFriday = buildCommands('scan-biaotai', {
    episodeArg: 'ep61', week: '2026-10-05', baseline: '2026-10-02', end: '2026-10-09',
  })
  assert.ok(closedFriday.filter(candidate => candidate.file === 'python3')
    .every(command => command.args.includes('2026-10-08')))
})

test('休市當日掃描只接受已驗雙市場休市，行情截到最後開市日', () => {
  const result = spawnSync('python3', ['-m', 'unittest', 'tools.test_scan_biaotai_holiday', '-q'], {
    cwd: path.resolve(import.meta.dirname, '..'), encoding: 'utf8',
  })
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`)
})

test('A2/A3 selection policy 以同一 canonical repo-relative path 傳給 first/final scanner', () => {
  for (const selectionPolicy of [A2_SELECTION_POLICY, A3_SELECTION_POLICY]) {
    const commands = buildCommands('scan-biaotai', {
      episodeArg: 'ep48',
      week: '2026-08-17',
      baseline: '2026-08-14',
      end: '2026-08-21',
      biaotaiSelectionPolicy: selectionPolicy,
    })
    const scannerCommands = commands.filter((command) => command.file === 'python3')
    assert.equal(scannerCommands.length, 2)
    for (const command of scannerCommands) {
      const index = command.args.indexOf('--selection-policy')
      assert.notEqual(index, -1)
      assert.equal(command.args[index + 1], selectionPolicy)
    }
  }
})

test('buildCommands 不自行猜 live policy；Friday runner 必須先解析 governance freeze', () => {
  const commands = buildCommands('scan-biaotai', {
    episodeArg: 'ep48',
    week: '2026-08-17',
    baseline: '2026-08-14',
    end: '2026-08-21',
  })
  for (const command of commands.filter((candidate) => candidate.file === 'python3')) {
    assert.equal(command.args.includes('--selection-policy'), false)
  }
})

test('A3 resume final scanner 仍沿用同一 canonical selection policy', () => {
  const commands = buildCommands('scan-biaotai', {
    episodeArg: 'ep48',
    week: '2026-08-17',
    baseline: '2026-08-14',
    end: '2026-08-21',
    selectionFirstPassExists: true,
    selectionReceiptExists: true,
    biaotaiSelectionPolicy: A3_SELECTION_POLICY,
  })
  const scanner = commands.find((command) => command.file === 'python3')
  const index = scanner.args.indexOf('--selection-policy')
  assert.equal(scanner.args[index + 1], A3_SELECTION_POLICY)
})

test('biaotai selection policy 拒絕 absolute、traversal、unknown、非 canonical 與 symlink escape', (t) => {
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'run-slot-selection-policy-'))
  const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'run-slot-selection-policy-outside-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  t.after(() => fs.rmSync(outsideDir, { recursive: true, force: true }))
  const dataDir = path.join(podcastDir, 'data')
  fs.mkdirSync(dataDir)
  const outsidePolicy = path.join(outsideDir, path.basename(A3_SELECTION_POLICY))
  fs.writeFileSync(outsidePolicy, '{}\n')
  fs.symlinkSync(outsidePolicy, path.join(podcastDir, A3_SELECTION_POLICY))
  const params = {
    podcastDir,
    episodeArg: 'ep48',
    week: '2026-08-17',
    baseline: '2026-08-14',
    end: '2026-08-21',
  }

  assert.throws(
    () => buildCommands('scan-biaotai', {
      ...params,
      biaotaiSelectionPolicy: outsidePolicy,
    }),
    /不得是 absolute path/,
  )
  assert.throws(
    () => buildCommands('scan-biaotai', {
      ...params,
      biaotaiSelectionPolicy: `data/../data/${path.basename(A3_SELECTION_POLICY)}`,
    }),
    /不得含 \.\. traversal/,
  )
  assert.throws(
    () => buildCommands('scan-biaotai', {
      ...params,
      biaotaiSelectionPolicy: 'data/not-approved.json',
    }),
    /不在 A2\/A3 allowlist/,
  )
  assert.throws(
    () => buildCommands('scan-biaotai', {
      ...params,
      biaotaiSelectionPolicy: `podcast/data/${path.basename(A3_SELECTION_POLICY)}`,
    }),
    /必須是 canonical repo-relative/,
  )
  assert.throws(
    () => buildCommands('scan-biaotai', {
      ...params,
      biaotaiSelectionPolicy: A3_SELECTION_POLICY,
    }),
    /realpath 逃出 canonical podcast\/data/,
  )
})

test('PENDING/FAIL/壞 JSON scan 都不得跳過三步 preflight；只有 PASS 才進 checker', (t) => {
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'run-slot-biaotai-state-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  const episodeDir = path.join(podcastDir, 'ep46')
  fs.mkdirSync(episodeDir)
  const scanPath = path.join(episodeDir, 'biaotai-scan.json')

  for (const gate of ['PENDING', 'FAIL']) {
    fs.writeFileSync(scanPath, `${JSON.stringify({ selection_preflight: { gate } })}\n`)
    assert.equal(readArtifactState(podcastDir, 'ep46').biaotaiScan, 'absent')
  }
  fs.writeFileSync(scanPath, '{bad json\n')
  assert.equal(readArtifactState(podcastDir, 'ep46').biaotaiScan, 'absent')

  const receipt = {
    contract_version: 'selected-prefix-preflight-v1',
    gate: 'PASS',
    as_of_date: '2026-08-14',
    end_date_exclusive: '2026-08-15',
  }
  fs.writeFileSync(
    scanPath,
    `${JSON.stringify({
      metadata: {
        episode: 46,
        week_start: '2026-08-10(Mon)',
        selection_week_end: '2026-08-14',
        price_start: '2026-08-07(Fri)',
      },
      selection_preflight: receipt,
    })}\n`,
  )
  assert.equal(readArtifactState(podcastDir, 'ep46').biaotaiScan, 'absent', '缺 receipt 不得進 checker')
  fs.writeFileSync(
    path.join(episodeDir, 'selection-preflight.json'),
    `${JSON.stringify(receipt)}\n`,
  )
  assert.equal(
    readArtifactState(podcastDir, 'ep46').biaotaiScan,
    'absent',
    '沒有 final-pass completion marker 仍不得進 checker',
  )
  writeBiaotaiFinalizationMarker({
    podcastDir,
    episodeArg: 'ep46',
    weekStart: '2026-08-10',
    selectionWeekEnd: '2026-08-14',
    priceStart: '2026-08-07',
  })
  assert.equal(readArtifactState(podcastDir, 'ep46').biaotaiScan, 'draft')
  assert.equal(
    readArtifactState(podcastDir, 'ep46', {}, { end: '2026-08-15' }).biaotaiScan,
    'absent',
    '舊週 PASS receipt 不得套到新 --end',
  )
  assert.equal(
    readArtifactState(podcastDir, 'ep46', {}, {
      week: '2026-08-11', end: '2026-08-14', baseline: '2026-08-06',
    }).biaotaiScan,
    'absent',
    '同 end 改 week-start/price-start 也不得沿用',
  )
  assert.equal(
    readArtifactState(podcastDir, 'ep46', { 'check-ma20-coverage': 'pass' }).biaotaiScan,
    'canonical',
  )

  fs.writeFileSync(
    path.join(episodeDir, 'selection-preflight.json'),
    `${JSON.stringify({ ...receipt, as_of_date: '2026-08-13' })}\n`,
  )
  assert.equal(
    readArtifactState(podcastDir, 'ep46', { 'check-ma20-coverage': 'pass' }).biaotaiScan,
    'absent',
    'receipt 與 embedded 不同不得沿用既有 gate pass',
  )
})

test('prospective issuance 漏 union freeze fail-closed；A1 UNKNOWN 仍可讓 A2 live 進 checker', (t) => {
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'run-slot-union-freeze-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  const episodeDir = path.join(podcastDir, 'ep48')
  fs.mkdirSync(episodeDir)
  const proof = 'a'.repeat(64)
  const roster = (ids, gate = 'PASS') => ({
    ranked_stock_ids: ids,
    actual_selected_stock_ids: gate === 'PASS' ? ids.slice(0, 2) : ids.slice(0, 1),
    source_proof_sha256: proof,
  })
  const experiment = {
    contract_version: 'selected-prefix-union-preflight-v1',
    experiment_id: 'q1-a2-live-vs-a1-shadow',
    phase: 'FROZEN',
    required_for_paired_evaluation: true,
    experiment_snapshot_sha256: 'b'.repeat(64),
    issuance_contract_sha256: 'c'.repeat(64),
    gate_a2: 'PASS',
    gate_a1: 'FAIL',
    paired_admissible: false,
    paired_inadmissible_reason: 'a1_prefix_incomplete',
    shared_source_proof_sha256: proof,
    rosters: {
      a2_live: roster(['1001', '1002']),
      a1_shadow: roster(['1002', '1001'], 'FAIL'),
    },
  }
  const receipt = {
    contract_version: 'selected-prefix-preflight-v1',
    gate: 'PASS',
    selection_slot_date: '2026-08-28',
    market_as_of_date: '2026-08-28',
    as_of_date: '2026-08-28',
    end_date_exclusive: '2026-08-29',
  }
  const scan = {
    metadata: {
      episode: 48,
      week_start: '2026-08-24(Mon)',
      selection_week_end: '2026-08-28',
      selection_slot_date: '2026-08-28',
      market_as_of_date: '2026-08-28',
      price_start: '2026-08-21(Fri)',
    },
    selection_policy: {
      policy_version: 'a2-provisional-r1-2026-08-15',
      adoption: { owner_override_episode: 46 },
    },
    episode_contract: { slot_type: 'fri' },
    selection_preflight: receipt,
  }
  const scanPath = path.join(episodeDir, 'biaotai-scan.json')
  const receiptPath = path.join(episodeDir, 'selection-preflight.json')
  fs.writeFileSync(scanPath, `${JSON.stringify(scan)}\n`)
  fs.writeFileSync(receiptPath, `${JSON.stringify(receipt)}\n`)
  fs.writeFileSync(
    path.join(episodeDir, 'selection-first-pass.json'),
    `${JSON.stringify({ fixture: 'immutable-first-pass' })}\n`,
  )
  writeBiaotaiFinalizationMarker({
    podcastDir,
    episodeArg: 'ep48',
    weekStart: '2026-08-24',
    selectionWeekEnd: '2026-08-28',
    priceStart: '2026-08-21',
  })
  assert.equal(
    readArtifactState(podcastDir, 'ep48').biaotaiScan,
    'absent',
    '錯過 issuance union freeze 不得被 completion marker 洗成完成',
  )

  receipt.selection_experiment = experiment
  scan.selection_preflight = receipt
  scan.selection_experiment = experiment
  fs.writeFileSync(scanPath, `${JSON.stringify(scan)}\n`)
  fs.writeFileSync(receiptPath, `${JSON.stringify(receipt)}\n`)
  writeBiaotaiFinalizationMarker({
    podcastDir,
    episodeArg: 'ep48',
    weekStart: '2026-08-24',
    selectionWeekEnd: '2026-08-28',
    priceStart: '2026-08-21',
  })
  assert.equal(
    readArtifactState(podcastDir, 'ep48').biaotaiScan,
    'draft',
    'shadow FAIL 只使 paired invalid，不得擋 live A2 進 checker',
  )
})

test('A3 finalized receipt resumes as draft/canonical and nextSteps never rescans', (t) => {
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'run-slot-a3-finalized-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  const episodeDir = path.join(podcastDir, 'ep50')
  fs.mkdirSync(episodeDir)
  const receipt = {
    contract_version: 'selected-prefix-preflight-v1',
    gate: 'PASS',
    selection_slot_date: '2026-08-28',
    market_as_of_date: '2026-08-28',
    as_of_date: '2026-08-28',
    end_date_exclusive: '2026-08-29',
  }
  const scan = {
    metadata: {
      episode: 50,
      week_start: '2026-08-24(Mon)',
      selection_week_end: '2026-08-28',
      selection_slot_date: '2026-08-28',
      market_as_of_date: '2026-08-28',
      price_start: '2026-08-21(Fri)',
    },
    selection_policy: {
      policy_version: 'a3-sector-first-r1-2026-08-23',
      adoption: { owner_override_episode: 48 },
    },
    episode_contract: { slot_type: 'fri' },
    selection_preflight: receipt,
  }
  fs.writeFileSync(path.join(episodeDir, 'biaotai-scan.json'), `${JSON.stringify(scan)}\n`)
  fs.writeFileSync(path.join(episodeDir, 'selection-preflight.json'), `${JSON.stringify(receipt)}\n`)
  fs.writeFileSync(
    path.join(episodeDir, 'selection-first-pass.json'),
    `${JSON.stringify({ fixture: 'immutable-a3-first-pass' })}\n`,
  )
  writeBiaotaiFinalizationMarker({
    podcastDir,
    episodeArg: 'ep50',
    weekStart: '2026-08-24',
    selectionWeekEnd: '2026-08-28',
    priceStart: '2026-08-21',
  })

  const draftState = readArtifactState(podcastDir, 'ep50')
  assert.equal(draftState.biaotaiScan, 'draft')
  assert.deepEqual(
    nextSteps({ requiredArtifactIds: ['biaotaiScan'], ...draftState }),
    ['check-ma20-coverage'],
    'finalized A3 只能進 checker，不得再排 scan-biaotai',
  )

  const canonicalState = readArtifactState(
    podcastDir,
    'ep50',
    { 'check-ma20-coverage': 'pass' },
  )
  assert.equal(canonicalState.biaotaiScan, 'canonical')
  assert.deepEqual(
    nextSteps({ requiredArtifactIds: ['biaotaiScan'], ...canonicalState }),
    [],
    'canonical A3 不得再排任何 scanner/checker step',
  )

  for (const key of ['selection_slot_date', 'market_as_of_date', 'first_pass_snapshot_path']) {
    delete receipt[key]
  }
  delete scan.episode_contract
  delete scan.selection_policy.policy_version
  scan.selection_preflight = receipt
  const scanPath = path.join(episodeDir, 'biaotai-scan.json')
  const receiptPath = path.join(episodeDir, 'selection-preflight.json')
  const markerPath = path.join(episodeDir, 'selection-finalization.json')
  fs.writeFileSync(scanPath, `${JSON.stringify(scan)}\n`)
  fs.writeFileSync(receiptPath, `${JSON.stringify(receipt)}\n`)
  const marker = JSON.parse(fs.readFileSync(markerPath, 'utf8'))
  for (const key of ['selection_slot_date', 'market_as_of_date', 'first_pass_sha256']) {
    delete marker[key]
  }
  marker.scan_sha256 = sha256File(scanPath)
  marker.receipt_sha256 = sha256File(receiptPath)
  fs.writeFileSync(markerPath, `${JSON.stringify(marker)}\n`)

  assert.throws(
    () => writeBiaotaiFinalizationMarker({
      podcastDir,
      episodeArg: 'ep50',
      weekStart: '2026-08-24',
      selectionWeekEnd: '2026-08-28',
      priceStart: '2026-08-21',
    }),
    /modern receipt 缺 selection_slot_date；不得降級 legacy/,
  )
  assert.equal(
    readArtifactState(podcastDir, 'ep50', { 'check-ma20-coverage': 'pass' }).biaotaiScan,
    'absent',
    '協同刪除 frozen modern signals 並重算 marker hashes 仍不得降級 legacy',
  )
})

test('EP52 A3 receipt 缺 A3-live/A2-shadow cohort 時不得寫 finalization marker', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ep52-cohort-finalization-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const podcastDir = path.join(root, 'podcast')
  const episodeDir = path.join(podcastDir, 'ep52')
  fs.mkdirSync(episodeDir, { recursive: true })
  const receipt = {
    contract_version: 'selected-prefix-preflight-v1',
    gate: 'PASS',
    selection_slot_date: '2026-08-28',
  }
  const scan = {
    metadata: { episode: 52, selection_week_end: '2026-08-28' },
    episode_contract: { slot_type: 'fri' },
    selection_policy: { policy_version: 'a3-sector-first-r1-2026-08-23' },
    selection_preflight: receipt,
  }
  fs.writeFileSync(path.join(episodeDir, 'biaotai-scan.json'), `${JSON.stringify(scan)}\n`)
  fs.writeFileSync(path.join(episodeDir, 'selection-preflight.json'), `${JSON.stringify(receipt)}\n`)
  fs.writeFileSync(path.join(episodeDir, 'selection-first-pass.json'), '{}\n')
  assert.throws(
    () => writeBiaotaiFinalizationMarker({
      podcastDir,
      episodeArg: 'ep52',
      weekStart: '2026-08-24',
      selectionWeekEnd: '2026-08-28',
      priceStart: '2026-08-21',
    }),
    /A3-live\/A2-shadow strategy cohort/,
  )
  assert.equal(fs.existsSync(path.join(episodeDir, 'selection-finalization.json')), false)
})

// 這片測的是薄殼的 public seam，不 mock child_process：同名假工具真的由 OS spawn，
// 但只在 mkdtemp 內寫 fixture artifact，完全不碰 collect 的外部資料源。
test('Slice 4：真 spawn 後逐步回讀 artifact，跑完整條 §5.3 producer DAG', (t) => {
  const { podcastDir } = makeFakePodcast(t)
  const result = runSlotShell({
    podcastDir,
    episodeArg: 'ep41',
    week: '2026-07-27',
    baseline: '2026-07-24',
    end: '2026-07-29',
    stdout: quietStream,
    stderr: quietStream,
  })

  assert.equal(result.episodeArg, 'ep41')
  assert.equal(result.slotType, 'wed')
  assert.equal(
    result.status,
    'REVIEW_REQUIRED',
    JSON.stringify({ failures: result.failures, state: result.state }, null, 2),
  )
  assert.deepEqual(result.state, {
    recordingMarketPack: 'canonical',
    marketPack: 'canonical',
    sectorBoard: 'canonical',
    weeklyScorecard: 'canonical',
    revealScan: 'absent',
    revealDaily: 'absent',
    verdicts: 'absent',
    biaotaiScan: 'absent',
  })
  assert.deepEqual(
    fs.readFileSync(path.join(podcastDir, 'spawn.log'), 'utf8').trim().split('\n'),
    [
      'collect-market-pack.mjs',
      'collect-market-pack.mjs',
      'collect-weekly-scorecard.mjs',
      'check-market-pack.mjs',
      'promote-draft.mjs',
      'check-market-pack.mjs',
      'promote-draft.mjs',
      'gen-weekly-scorecard.mjs',
      'verify-weekly-scorecard.mjs',
      'collect-sector-board.mjs',
      'check-sector-board.mjs',
      'promote-draft.mjs',
    ]
  )
  const receipt = JSON.parse(
    fs.readFileSync(path.join(podcastDir, 'ep41', 'production-run-receipt.json'), 'utf8'),
  )
  assert.equal(receipt.schema_version, 'production-run-receipt/v2', '新 producer 只能寫 v2 receipt')
  assert.equal(receipt.episode, 'ep41')
  assert.equal(receipt.slot_type, 'wed')
  assert.equal(receipt.disposition, 'REVIEW_REQUIRED')
  assert.equal(receipt.runner.path, 'tools/run-slot.mjs')
  assert.match(receipt.runner.sha256, /^[a-f0-9]{64}$/)
  assert.deepEqual(receipt.artifacts.map((artifact) => artifact.id), [
    'recordingMarketPack', 'marketPack', 'sectorBoard', 'weeklyScorecard',
  ])
  assert.equal(receipt.recording_data_status, 'READY')
  assert.equal(receipt.release_data_status, 'READY')
  assert.ok(receipt.artifacts.every((artifact) => artifact.state === 'canonical'))
})

// §5.3 明定 A/B 是獨立支線；market gate 紅只能卡 market→sector，
// 不得讓 scorecard 一起餓死。非零 exit 是薄殼唯一可用的 gate failure 訊號。
test('Slice 5：子行程非零即 fail-closed 該線，獨立 scorecard 仍跑完', (t) => {
  const { podcastDir } = makeFakePodcast(t)
  fs.writeFileSync(
    path.join(podcastDir, 'tools/check-market-pack.mjs'),
    [
      "import process from 'node:process'",
      "import fs from 'node:fs'",
      "const recording = process.argv.includes('--profile') && process.argv.includes('recording')",
      "fs.appendFileSync('spawn.log', 'check-market-pack.mjs\\n')",
      'if (!recording) process.exit(9)',
    ].join('\n')
  )

  const result = runSlotShell({
    podcastDir,
    episodeArg: 'ep41',
    week: '2026-07-27',
    baseline: '2026-07-24',
    end: '2026-07-29',
    stdout: quietStream,
    stderr: quietStream,
  })

  assert.equal(result.status, 'BLOCKED')
  assert.equal(result.gateResults['check-market-pack'], 'fail')
  assert.equal(result.recording_data_status, 'READY')
  assert.equal(result.release_data_status, 'BLOCKED')
  assert.deepEqual(result.state, {
    recordingMarketPack: 'canonical',
    marketPack: 'draft',
    sectorBoard: 'absent',
    weeklyScorecard: 'canonical',
    revealScan: 'absent',
    revealDaily: 'absent',
    verdicts: 'absent',
    biaotaiScan: 'absent',
  })
  assert.deepEqual(
    fs.readFileSync(path.join(podcastDir, 'spawn.log'), 'utf8').trim().split('\n'),
    [
      'collect-market-pack.mjs',
      'collect-market-pack.mjs',
      'collect-weekly-scorecard.mjs',
      'check-market-pack.mjs',
      'promote-draft.mjs',
      'check-market-pack.mjs',
      'gen-weekly-scorecard.mjs',
      'verify-weekly-scorecard.mjs',
    ]
  )
  const receipt = JSON.parse(
    fs.readFileSync(path.join(podcastDir, 'ep41', 'production-run-receipt.json'), 'utf8'),
  )
  assert.equal(receipt.disposition, 'BLOCKED')
  assert.equal(receipt.artifacts.find((artifact) => artifact.id === 'marketPack').state, 'draft')
})

// dry-run 的命令序仍由 runSlot/nextSteps 產生；薄殼只模擬每支 producer
// 成功後的 artifact 狀態，不能另抄一份 DAG。
test('Slice 6：--dry-run 列完整命令但零 spawn、零 artifact 寫入', (t) => {
  const { podcastDir } = makeFakePodcast(t)
  const captured = captureStream()
  const result = runSlotShell({
    podcastDir,
    episodeArg: 'ep41',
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
      'DRY-RUN node tools/collect-market-pack.mjs --episode ep41 --week 2026-07-27 --recording',
      'DRY-RUN node tools/collect-market-pack.mjs --episode ep41 --week 2026-07-27',
      'DRY-RUN node tools/collect-weekly-scorecard.mjs --episode ep41',
      'DRY-RUN node tools/check-market-pack.mjs --pack ep41/recording-market-pack.draft.json --profile recording',
      'DRY-RUN node tools/promote-draft.mjs ep41 recording-market-pack',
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
  const { podcastDir } = makeFakePodcast(t)
  const episodeDir = path.join(podcastDir, 'ep41')
  fs.mkdirSync(episodeDir)
  for (const [name, body] of [
    ['recording-market-pack.json', `${JSON.stringify({
      schema_version: 'market-pack/v1',
      episode: 41,
      extensions: {},
    })}\n`],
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
  ]) {
    fs.writeFileSync(path.join(episodeDir, name), body)
  }
  const scorecardDir = path.join(episodeDir, '每週對帳單')
  fs.mkdirSync(scorecardDir)
  fs.writeFileSync(path.join(scorecardDir, 'EP41-每週對帳單-2026-07-29.html'), '<html></html>\n')
  fs.writeFileSync(path.join(scorecardDir, 'EP41-每週對帳單-2026-07-29.jpg'), 'fake\n')

  const result = runSlotShell({
    podcastDir,
    episodeArg: 'ep41',
    stdout: quietStream,
    stderr: quietStream,
  })

  assert.equal(result.status, 'REVIEW_REQUIRED')
  assert.deepEqual(result.ran, ['verify-weekly-scorecard'])
  assert.equal(
    fs.readFileSync(path.join(podcastDir, 'spawn.log'), 'utf8').trim(),
    'verify-weekly-scorecard.mjs'
  )
})

// public seam 是 CLI，不是只有測試可 import 的函式。這裡另起真正 node process，
// dry-run fixture 保證不會誤碰 production collect。
test('Slice 8：CLI 可直接執行，輸出 ep/slot/status 且 dry-run exit 0', (t) => {
  const { podcastDir } = makeFakePodcast(t)
  const child = spawnSync(
    process.execPath,
    [
      path.join(import.meta.dirname, 'run-slot.mjs'),
      '--episode', 'ep41',
      '--podcast-dir', podcastDir,
      '--week', '2026-07-27',
      '--baseline', '2026-07-24',
      '--end', '2026-07-29',
      '--dry-run',
    ],
    { encoding: 'utf8' }
  )

  assert.equal(child.status, 0, child.stderr)
  assert.match(child.stdout, /DRY-RUN node tools\/collect-market-pack\.mjs/)
  assert.match(child.stdout, /RUN-SLOT ep41 slot=wed lane=all status=DRY_RUN/)
  assert.equal(fs.existsSync(path.join(podcastDir, 'spawn.log')), false)
})

test('週三 CLI --lane recording 可為空且不碰 release producer；未知 lane fail closed', (t) => {
  const { podcastDir } = makeFakePodcast(t)
  const base = [
    path.join(import.meta.dirname, 'run-slot.mjs'),
    '--episode', 'ep41',
    '--podcast-dir', podcastDir,
    '--week', '2026-07-27',
    '--baseline', '2026-07-24',
    '--end', '2026-07-29',
  ]
  let child = spawnSync(process.execPath, [...base, '--lane', 'recording', '--dry-run'], {
    encoding: 'utf8',
  })
  assert.equal(child.status, 0, child.stderr)
  assert.doesNotMatch(child.stdout, /DRY-RUN node tools\//)
  assert.match(child.stdout, /recording_data_status=READY release_data_status=INCOMPLETE/)

  child = spawnSync(process.execPath, [...base, '--lane', 'cards', '--dry-run'], { encoding: 'utf8' })
  assert.equal(child.status, 2)
  assert.match(child.stderr, /--lane 只能是 recording、release 或 all/)
})

test('CLI --biaotai-selection-policy 在 Friday dry-run 的兩輪 scanner 都傳 A3', (t) => {
  const { podcastDir } = makeFakeFridayPodcast(t)
  const policyPath = path.join(podcastDir, A3_SELECTION_POLICY)
  fs.mkdirSync(path.dirname(policyPath), { recursive: true })
  fs.writeFileSync(policyPath, '{}\n')
  const child = spawnSync(
    process.execPath,
    [
      path.join(import.meta.dirname, 'run-slot.mjs'),
      '--episode', 'ep46',
      '--podcast-dir', podcastDir,
      '--week', '2026-08-10',
      '--baseline', '2026-08-07',
      '--end', '2026-08-14',
      '--biaotai-selection-policy', A3_SELECTION_POLICY,
      '--dry-run',
    ],
    { encoding: 'utf8' },
  )

  assert.equal(child.status, 0, child.stderr)
  const scannerLines = child.stdout.split('\n')
    .filter((line) => line.includes('tools/scan_biaotai.py'))
  assert.equal(scannerLines.length, 2)
  for (const line of scannerLines) {
    assert.match(line, new RegExp(`--selection-policy ${A3_SELECTION_POLICY}`))
  }
})

test('EP50+ Friday runner 不帶旗標時仍從 live strategy freeze 顯式傳 A3', (t) => {
  const { podcastDir } = makeFakeFridayPodcast(t)
  installLiveStrategyFreezeFixture(podcastDir)
  const child = spawnSync(
    process.execPath,
    [
      path.join(import.meta.dirname, 'run-slot.mjs'),
      '--episode', 'ep50',
      '--podcast-dir', podcastDir,
      '--lane', 'release',
      '--week', '2026-08-24',
      '--baseline', '2026-08-21',
      '--end', '2026-08-28',
      '--dry-run',
    ],
    { encoding: 'utf8' },
  )

  assert.equal(child.status, 0, child.stderr)
  const scannerLines = child.stdout.split('\n')
    .filter((line) => line.includes('tools/scan_biaotai.py'))
  assert.equal(scannerLines.length, 2)
  for (const line of scannerLines) {
    assert.match(line, new RegExp(`--selection-policy ${A3_SELECTION_POLICY}`))
  }
})

test('mutation：EP50+ frozen live policy bytes 漂移時 runner 在 spawn 前 fail-closed', (t) => {
  const { podcastDir } = makeFakeFridayPodcast(t)
  installLiveStrategyFreezeFixture(podcastDir)
  fs.appendFileSync(path.join(podcastDir, A3_SELECTION_POLICY), '\n')
  const child = spawnSync(
    process.execPath,
    [
      path.join(import.meta.dirname, 'run-slot.mjs'),
      '--episode', 'ep50',
      '--podcast-dir', podcastDir,
      '--lane', 'release',
      '--week', '2026-08-24',
      '--baseline', '2026-08-21',
      '--end', '2026-08-28',
      '--dry-run',
    ],
    { encoding: 'utf8' },
  )

  assert.equal(child.status, 2, `${child.stdout}${child.stderr}`)
  assert.match(child.stderr, /live_policy path\/version\/sha256 與 frozen bytes 不一致/)
  assert.doesNotMatch(child.stdout, /tools\/scan_biaotai\.py/)
})

test('EP50+ 顯式 A2 也不得覆蓋 frozen live A3', (t) => {
  const { podcastDir } = makeFakeFridayPodcast(t)
  installLiveStrategyFreezeFixture(podcastDir)
  const child = spawnSync(
    process.execPath,
    [
      path.join(import.meta.dirname, 'run-slot.mjs'),
      '--episode', 'ep50',
      '--podcast-dir', podcastDir,
      '--lane', 'release',
      '--week', '2026-08-24',
      '--baseline', '2026-08-21',
      '--end', '2026-08-28',
      '--biaotai-selection-policy', A2_SELECTION_POLICY,
      '--dry-run',
    ],
    { encoding: 'utf8' },
  )

  assert.equal(child.status, 2, `${child.stdout}${child.stderr}`)
  assert.match(child.stderr, /必須等於 frozen live_policy/)
  assert.doesNotMatch(child.stdout, /tools\/scan_biaotai\.py/)
})

test('EP50+ freeze 缺失只擋 Friday release，不倒灌 recording lane', (t) => {
  const { podcastDir } = makeFakeFridayPodcast(t)
  const base = [
    path.join(import.meta.dirname, 'run-slot.mjs'),
    '--episode', 'ep50',
    '--podcast-dir', podcastDir,
    '--week', '2026-08-24',
    '--baseline', '2026-08-21',
    '--end', '2026-08-28',
    '--dry-run',
  ]
  const release = spawnSync(process.execPath, [...base, '--lane', 'release'], {
    encoding: 'utf8',
  })
  assert.equal(release.status, 2, `${release.stdout}${release.stderr}`)
  assert.match(release.stderr, /缺 data\/strategy-evaluation\/q1-live-strategy-freeze\.json/)
  assert.doesNotMatch(release.stdout, /tools\/scan_biaotai\.py/)

  const recording = spawnSync(process.execPath, [...base, '--lane', 'recording'], {
    encoding: 'utf8',
  })
  assert.equal(recording.status, 0, recording.stderr)
  assert.doesNotMatch(recording.stdout, /tools\/scan_biaotai\.py/)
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
    recordingMarketPack: 'absent',
    marketPack: 'absent',
    sectorBoard: 'absent',
    weeklyScorecard: 'absent',
    // 週五線（2026-08-01 補進 DAG）
    revealScan: 'absent',
    revealDaily: 'absent',
    verdicts: 'absent',
    biaotaiScan: 'absent',
  })
})

test('type profile 決定 producer artifacts；Friday 明確包含 market pack', () => {
  const friSteps = nextSteps({
    requiredArtifactIds: ['marketPack', 'revealScan', 'revealDaily', 'verdicts', 'biaotaiScan'],
    marketPack: 'absent', sectorBoard: 'absent', weeklyScorecard: 'absent',
    revealScan: 'absent', revealDaily: 'absent', verdicts: 'absent', biaotaiScan: 'absent',
  })
  assert.deepEqual(friSteps.sort(), ['collect-market-pack', 'collect-reveal-scan', 'scan-biaotai'].sort(),
    '週五第一輪要含 market pack 與 reveal-scan；reveal-daily 等 scan canonical')

  const wedSteps = nextSteps({
    requiredArtifactIds: ['marketPack', 'sectorBoard', 'weeklyScorecard'],
    marketPack: 'absent', sectorBoard: 'absent', weeklyScorecard: 'absent',
    revealScan: 'absent', revealDaily: 'absent', verdicts: 'absent', biaotaiScan: 'absent',
  })
  assert.ok(!wedSteps.includes('collect-reveal-daily'), '週三集不開獎')
  assert.ok(!wedSteps.includes('scan-biaotai'), '週三集不掃新榜')
})

test('週三 recording lane 無 producer 也 READY；release 尚未完成不會倒灌', (t) => {
  const { podcastDir } = makeFakePodcast(t)
  const result = runSlotShell({
    podcastDir,
    episodeArg: 'ep41',
    lane: 'recording',
    week: '2026-07-27',
    baseline: '2026-07-24',
    end: '2026-07-29',
    stdout: quietStream,
    stderr: quietStream,
  })

  assert.equal(result.status, 'REVIEW_REQUIRED')
  assert.equal(result.recording_data_status, 'READY')
  assert.equal(result.release_data_status, 'INCOMPLETE')
  assert.deepEqual(result.requiredArtifactIds, [])
  assert.deepEqual(result.ran, [])
  assert.equal(fs.existsSync(path.join(podcastDir, 'spawn.log')), false)
  const receipt = JSON.parse(fs.readFileSync(
    path.join(podcastDir, 'ep41/production-run-receipt.json'),
    'utf8',
  ))
  assert.equal(receipt.requested_lane, 'recording')
  assert.equal(receipt.recording_data_status, 'READY')
  assert.equal(receipt.release_data_status, 'INCOMPLETE')
})

test('all lane 的 biaotai producer 壞掉仍完成 recording lane，lane status 各自誠實', (t) => {
  const { podcastDir } = makeFakeFridayPodcast(t)
  fs.writeFileSync(
    path.join(podcastDir, 'tools/scan_biaotai.py'),
    "#!/usr/bin/env python3\nraise SystemExit(19)\n",
  )
  const result = runSlotShell({
    podcastDir,
    episodeArg: 'ep46',
    week: '2026-08-10',
    baseline: '2026-08-07',
    end: '2026-08-14',
    stdout: quietStream,
    stderr: quietStream,
  })

  assert.equal(result.status, 'BLOCKED')
  assert.equal(result.recording_data_status, 'READY')
  assert.equal(result.release_data_status, 'BLOCKED')
  assert.equal(result.state.recordingMarketPack, 'canonical')
  assert.ok(result.ran.includes('collect-recording-market-pack'))
  assert.ok(result.ran.includes('check-recording-market-pack'))
  assert.equal(result.failures.find((failure) => failure.step === 'scan-biaotai')?.lane, 'release')
})

test('resume registration throw 只紅 release，絕不再用 ran:[] 餓死 recording', (t) => {
  const { podcastDir } = makeFakeFridayPodcast(t)
  const base = {
    podcastDir,
    episodeArg: 'ep46',
    week: '2026-08-10',
    baseline: '2026-08-07',
    end: '2026-08-14',
    stdout: quietStream,
    stderr: quietStream,
  }
  const first = runSlotShell(base)
  assert.equal(first.status, 'REVIEW_REQUIRED', JSON.stringify(first.failures))
  fs.rmSync(path.join(podcastDir, 'ep46/recording-market-pack.json'))
  fs.writeFileSync(path.join(podcastDir, 'spawn.log'), '')

  const resumed = runSlotShell({
    ...base,
    registerIssuances() { throw new Error('fixture registration exploded') },
  })

  assert.equal(resumed.status, 'BLOCKED')
  assert.equal(resumed.recording_data_status, 'READY')
  assert.equal(resumed.release_data_status, 'BLOCKED')
  assert.ok(resumed.ran.includes('collect-recording-market-pack'))
  assert.ok(resumed.ran.includes('check-recording-market-pack'))
  assert.match(
    resumed.failures.find((failure) => failure.gate === 'scan-biaotai-finalization')?.error ?? '',
    /fixture registration exploded/,
  )
})

test('開獎線：scan 到位才收日線，日線到位才准算 verdict', () => {
  const before = nextSteps({
    requiredArtifactIds: ['revealScan', 'revealDaily', 'verdicts', 'biaotaiScan'],
    revealScan: 'absent', revealDaily: 'absent', verdicts: 'absent', biaotaiScan: 'canonical',
  })
  assert.ok(before.includes('collect-reveal-scan'))
  assert.ok(!before.includes('collect-reveal-daily'), 'revealScan 還沒好就不得收 revealDaily')
  assert.ok(!before.includes('compute-verdicts'), 'revealDaily 還沒好就不得算 verdict（②格 stage_a 會缺輸入）')

  const daily = nextSteps({
    requiredArtifactIds: ['revealScan', 'revealDaily', 'verdicts', 'biaotaiScan'],
    revealScan: 'canonical', revealDaily: 'absent', verdicts: 'absent', biaotaiScan: 'canonical',
  })
  assert.ok(daily.includes('collect-reveal-daily'))

  const after = nextSteps({
    requiredArtifactIds: ['revealScan', 'revealDaily', 'verdicts', 'biaotaiScan'],
    revealScan: 'canonical', revealDaily: 'canonical', verdicts: 'absent', biaotaiScan: 'canonical',
  })
  assert.ok(after.includes('compute-verdicts'), '日線 canonical 後才排 compute-verdicts')
})

test('開獎 collector/checker 非零後不得在同一輪無限重排', () => {
  const state = {
    requiredArtifactIds: ['revealScan', 'revealDaily', 'verdicts'],
    revealScan: 'absent', revealDaily: 'absent', verdicts: 'absent',
  }
  assert.deepEqual(nextSteps(state, { 'check-reveal-scan': 'fail' }), [])

  const scanDraft = { ...state, revealScan: 'draft' }
  assert.deepEqual(nextSteps(scanDraft), ['check-reveal-scan'])

  const afterScan = { ...state, revealScan: 'canonical' }
  assert.deepEqual(nextSteps(afterScan, { 'check-reveal-daily': 'fail' }), [])
})

test('Friday --plan 從 registry/type 投影且列出 collect-market-pack', (t) => {
  const { podcastDir } = makeFakePodcast(t)
  const child = spawnSync(
    process.execPath,
    [
      path.join(import.meta.dirname, 'run-slot.mjs'),
      '--episode', 'ep44',
      '--podcast-dir', podcastDir,
      '--week', '2026-08-03',
      '--baseline', '2026-07-31',
      '--end', '2026-08-07',
      '--plan',
    ],
    { encoding: 'utf8' },
  )
  assert.equal(child.status, 0, child.stderr)
  assert.match(child.stdout, /collect-market-pack\.mjs --episode ep44/)
  assert.match(child.stdout, /collect-reveal-scan\.mjs ep44 --write/)
  assert.match(child.stdout, /collect-reveal-scan\.mjs ep44 --check/)
  assert.ok(
    child.stdout.indexOf('collect-reveal-scan.mjs ep44 --check') < child.stdout.indexOf('collect-reveal-daily.mjs'),
    'plan 必須先 collect/check reveal-scan，再 collect reveal-daily',
  )
  assert.doesNotMatch(child.stdout, /collect-sector-board|collect-weekly-scorecard/)
  assert.match(child.stdout, /slot=fri/)
})

test('Friday reveal-scan child 非零只跑一次，該線 fail-closed 而非撞 maxSteps', (t) => {
  const { podcastDir } = makeFakeFridayPodcast(t)
  fs.writeFileSync(
    path.join(podcastDir, 'tools/collect-reveal-scan.mjs'),
    [
      "import fs from 'node:fs'",
      "fs.appendFileSync('spawn.log', 'collect-reveal-scan.mjs\\n')",
      'process.exit(9)',
    ].join('\n'),
  )
  const result = runSlotShell({
    podcastDir,
    episodeArg: 'ep46',
    week: '2026-08-10',
    baseline: '2026-08-07',
    end: '2026-08-14',
    stdout: quietStream,
    stderr: quietStream,
  })
  assert.equal(result.status, 'BLOCKED')
  assert.equal(result.gateResults['check-reveal-scan'], 'fail')
  assert.equal(result.state.revealScan, 'absent')
  assert.equal(result.state.revealDaily, 'absent')
  assert.equal(result.state.verdicts, 'absent')
  const spawned = fs.readFileSync(path.join(podcastDir, 'spawn.log'), 'utf8')
    .trim().split('\n')
  assert.equal(spawned.filter((name) => name === 'collect-reveal-scan.mjs').length, 1)
})

test('Friday compute-verdicts：未 indexed source 的 settlement SKIP 後仍依序 checker 再 compute', (t) => {
  const { podcastDir } = makeFakeFridayPodcast(t)
  const stdout = captureStream()
  const result = runSlotShell({
    podcastDir,
    episodeArg: 'ep46',
    week: '2026-08-10',
    baseline: '2026-08-07',
    end: '2026-08-14',
    stdout: stdout.stream,
    stderr: quietStream,
  })

  assert.equal(result.state.verdicts, 'canonical')
  assert.match(stdout.read(), /SKIP source=ep44 reveal=ep46 reason=SOURCE_EPISODE_NOT_INDEXED/)
  const spawned = fs.readFileSync(path.join(podcastDir, 'spawn.log'), 'utf8')
    .trim().split('\n')
    .filter((name) => [
      'settle-research-mainline.mjs',
      'check-research-mainline-strategy.mjs',
      'compute-verdicts.mjs',
    ].includes(name))
  assert.deepEqual(spawned, [
    'settle-research-mainline.mjs',
    'check-research-mainline-strategy.mjs',
    'compute-verdicts.mjs',
  ])
})

test('Friday compute-verdicts：indexed evidence 缺失時 settlement fail closed，後續 checker/compute 不執行', (t) => {
  const { podcastDir } = makeFakeFridayPodcast(t)
  fs.writeFileSync(
    path.join(podcastDir, 'tools/settle-research-mainline.mjs'),
    [
      "import fs from 'node:fs'",
      "fs.appendFileSync('spawn.log', 'settle-research-mainline.mjs\\n')",
      "console.error('BLOCK: indexed source 缺 price evidence')",
      'process.exit(9)',
    ].join('\n'),
  )
  const result = runSlotShell({
    podcastDir,
    episodeArg: 'ep46',
    week: '2026-08-10',
    baseline: '2026-08-07',
    end: '2026-08-14',
    stdout: quietStream,
    stderr: quietStream,
  })

  assert.equal(result.status, 'BLOCKED')
  assert.equal(result.gateResults['check-scoring-population'], 'fail')
  assert.equal(result.state.verdicts, 'absent')
  assert.equal(
    result.failures.find((failure) => failure.step === 'compute-verdicts')?.gate,
    'research-mainline-settlement',
  )
  const spawned = fs.readFileSync(path.join(podcastDir, 'spawn.log'), 'utf8')
  assert.match(spawned, /settle-research-mainline\.mjs/)
  assert.doesNotMatch(spawned, /check-research-mainline-strategy\.mjs/)
  assert.doesNotMatch(spawned, /compute-verdicts\.mjs/)
})

test('Friday resume 既有 reveal-scan 仍須先過 checker；checker 紅不得跑 daily', (t) => {
  const { podcastDir } = makeFakeFridayPodcast(t)
  fs.writeFileSync(path.join(podcastDir, 'ep46/reveal-scan-contract.json'), '{}\n')
  fs.writeFileSync(
    path.join(podcastDir, 'tools/collect-reveal-scan.mjs'),
    [
      "import fs from 'node:fs'",
      "fs.appendFileSync('spawn.log', `collect-reveal-scan.mjs ${process.argv.slice(2).join(' ')}\\n`)",
      "if (process.argv.includes('--check')) process.exit(9)",
      "fs.writeFileSync('ep46/reveal-scan-contract.json', '{}\\n')",
    ].join('\n'),
  )
  const result = runSlotShell({
    podcastDir,
    episodeArg: 'ep46',
    week: '2026-08-10',
    baseline: '2026-08-07',
    end: '2026-08-14',
    stdout: quietStream,
    stderr: quietStream,
  })
  assert.equal(result.status, 'BLOCKED')
  assert.equal(result.gateResults['check-reveal-scan'], 'fail')
  assert.equal(result.state.revealScan, 'draft')
  assert.equal(result.state.revealDaily, 'absent')
  const spawned = fs.readFileSync(path.join(podcastDir, 'spawn.log'), 'utf8')
  assert.match(spawned, /collect-reveal-scan\.mjs ep46 --check/)
  assert.doesNotMatch(spawned, /collect-reveal-daily\.mjs/)
})

test('negative：--status 有缺件必回 REVIEW_REQUIRED/exit 3，不得紅燈 exit 0', (t) => {
  const { podcastDir } = makeFakePodcast(t)
  const child = spawnSync(
    process.execPath,
    [
      path.join(import.meta.dirname, 'run-slot.mjs'),
      '--episode', 'ep44',
      '--podcast-dir', podcastDir,
      '--status',
    ],
    { encoding: 'utf8' },
  )
  assert.equal(child.status, 3, `${child.stdout}${child.stderr}`)
  assert.match(child.stdout, /REVIEW_REQUIRED/)
  assert.match(child.stdout, /marketPack=absent/)
  assert.equal(fs.existsSync(path.join(podcastDir, 'ep44')), false, '--status 必須零寫入')
})

test('actual producer 缺 manifest 時由 canonical type 生成，且沒有 segment_contract shadow copy', (t) => {
  const { podcastDir } = makeFakePodcast(t)
  const result = runSlotShell({
    podcastDir,
    episodeArg: 'ep41',
    week: '2026-07-27',
    baseline: '2026-07-24',
    end: '2026-07-29',
    stdout: quietStream,
    stderr: quietStream,
  })
  assert.equal(result.status, 'REVIEW_REQUIRED')
  const manifest = JSON.parse(fs.readFileSync(path.join(podcastDir, 'ep41', 'deliverables.json')))
  assert.equal(manifest.slot, 'wed')
  assert.equal(Object.hasOwn(manifest, 'segment_contract'), false)
})

test('EP50+ runner 對既有 stale manifest fail closed，status 也不能略過', (t) => {
  const { podcastDir } = makeFakePodcast(t)
  const initial = runSlotShell({
    podcastDir,
    episodeArg: 'ep50',
    status: true,
    stdout: quietStream,
    stderr: quietStream,
  })
  const manifest = structuredClone(initial.manifestPlan)
  manifest.contract_ref.registry_sha256 = '0'.repeat(64)
  fs.mkdirSync(path.join(podcastDir, 'ep50'), { recursive: true })
  fs.writeFileSync(
    path.join(podcastDir, 'ep50', 'deliverables.json'),
    `${JSON.stringify(manifest, null, 2)}\n`,
  )

  assert.throws(
    () => runSlotShell({
      podcastDir,
      episodeArg: 'ep50',
      status: true,
      stdout: quietStream,
      stderr: quietStream,
    }),
    /contract_ref\.registry_sha256.*漂移/,
  )
})

test('Friday --plan 曝光 type 實際產生的 manifest roles 與 dynamic planned placeholders', (t) => {
  const { podcastDir } = makeFakeFridayPodcast(t)
  const result = runSlotShell({
    podcastDir,
    episodeArg: 'ep46',
    lane: 'recording',
    plan: true,
    week: '2026-08-10',
    baseline: '2026-08-07',
    end: '2026-08-14',
    stdout: quietStream,
    stderr: quietStream,
  })
  assert.equal(result.status, 'PLAN')
  assert.equal(result.manifestPlan.artifacts.market_pack, 'market-pack.json')
  assert.deepEqual(result.manifestPlan.artifacts.weekly_taiwan_watch, {
    status: 'planned',
    scope_id: 'weekly_taiwan_watch',
    since_episode: 46,
  })
  assert.equal(Object.hasOwn(result.manifestPlan.artifacts, 'weekly_event_review'), false)
})

test('repo 只能有 run-slot 這一支 producer；package entry 也指向同一實作', () => {
  assert.equal(fs.existsSync(path.join(import.meta.dirname, 'run-episode.mjs')), false)
  const pkg = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', '..', 'package.json')))
  assert.equal(pkg.scripts['episode:produce'], 'node podcast/tools/run-slot.mjs')
})

test('runner 的 ep<N> argv 可被 Python scan CLI 接受', () => {
  const child = spawnSync(
    'python3',
    [
      path.join(import.meta.dirname, 'scan_biaotai.py'),
      '--episode', 'ep44',
      '--week-start', '2026-08-03',
      '--week-end', '2026-08-07',
      '--price-start', '2026-08-08',
    ],
    { encoding: 'utf8' },
  )
  assert.notEqual(child.status, 0)
  assert.doesNotMatch(child.stderr, /invalid int value|無效的 int/)
  assert.match(`${child.stdout}${child.stderr}`, /price-start < week-start|日期必須滿足/)
})

test('Friday scan 成為 canonical 前先驗 v5 四象限 capability，再驗 MA20', () => {
  const commands = buildCommands('check-ma20-coverage', { episodeArg: 'ep46' })
  assert.deepEqual(
    commands.map((command) => path.basename(command.args[0])),
    ['check-biaotai-scan-capability.mjs', 'check-ma20-coverage.mjs'],
  )
  assert.deepEqual(commands.map((command) => command.args.slice(1)), [['ep46'], ['ep46']])
})

test('EP52 起 Friday release 在 scan canonical 前另驗研究主線埋伏股', () => {
  const commands = buildCommands('check-ma20-coverage', { episodeArg: 'ep52' })
  assert.deepEqual(
    commands.map((command) => path.basename(command.args[0])),
    [
      'check-biaotai-scan-capability.mjs',
      'check-ma20-coverage.mjs',
      'check-research-mainline-strategy.mjs',
    ],
  )
  assert.equal(commands.at(-1).failureGate, 'research-mainline-strategy')
  assert.deepEqual(commands.at(-1).args.slice(1), ['ep52'])
})

test('Friday actual runner 以 first→receipt→second 產生 PASS scan，只有 final pass 寫 history/ledger', (t) => {
  const { podcastDir } = makeFakeFridayPodcast(t)
  const result = runSlotShell({
    podcastDir,
    episodeArg: 'ep46',
    week: '2026-08-10',
    baseline: '2026-08-07',
    end: '2026-08-14',
    stdout: quietStream,
    stderr: quietStream,
  })

  assert.equal(
    result.status,
    'REVIEW_REQUIRED',
    JSON.stringify({ failures: result.failures, state: result.state }, null, 2),
  )
  assert.equal(result.state.biaotaiScan, 'canonical')
  const calls = fs.readFileSync(path.join(podcastDir, 'scan-args.jsonl'), 'utf8')
    .trim().split('\n').map((line) => JSON.parse(line))
  assert.equal(calls.length, 2)
  const frozen = [
    '--episode', 'ep46',
    '--week-start', '2026-08-10',
    '--week-end', '2026-08-14',
    '--price-start', '2026-08-07',
  ]
  assert.deepEqual(calls[0].slice(0, frozen.length), frozen)
  assert.deepEqual(calls[1].slice(0, frozen.length), frozen)
  assert.deepEqual(calls[0].slice(frozen.length), [
    '--no-history-write', '--no-policy-ledger-write',
  ])
  assert.deepEqual(calls[1].slice(frozen.length), [
    '--selection-preflight', 'ep46/selection-preflight.json',
  ])
  assert.equal(
    fs.readFileSync(path.join(podcastDir, 'history-write.log'), 'utf8'),
    'final-only\n',
  )
  assert.equal(
    fs.readFileSync(path.join(podcastDir, 'ledger-write.log'), 'utf8'),
    'final-only\n',
  )
  assert.equal(
    JSON.parse(fs.readFileSync(path.join(podcastDir, 'ep46/biaotai-scan.json')))
      .selection_preflight.gate,
    'PASS',
  )
  assert.equal(
    JSON.parse(fs.readFileSync(path.join(podcastDir, 'ep46/selection-preflight.json'))).gate,
    'PASS',
  )
  const issuanceCache = JSON.parse(fs.readFileSync(
    path.join(podcastDir, 'data/strategy-evaluation/issuance-cache.json'),
    'utf8',
  ))
  assert.equal(issuanceCache.contract_version, 'strategy-canonical-issuance-cache-v1')
  assert.deepEqual(issuanceCache.entries, [], 'fixture EP46 未帶 owner authority，不得被猜成 settlement')
  const productionReceipt = JSON.parse(
    fs.readFileSync(path.join(podcastDir, 'ep46/production-run-receipt.json'), 'utf8'),
  )
  assert.deepEqual(
    productionReceipt.artifacts.find((artifact) => artifact.id === 'biaotaiScan')
      .files.map((file) => path.basename(file.path)),
    ['biaotai-scan.json', 'selection-finalization.json', 'selection-preflight.json'],
  )
  assert.ok(
    productionReceipt.artifacts.find((artifact) => artifact.id === 'biaotaiScan')
      .files.every((file) => /^[a-f0-9]{64}$/.test(file.sha256)),
  )
})

test('Friday resume 有 finalization 但 cache 缺失時，先重驗 checker 再 deterministic re-register', (t) => {
  const { podcastDir } = makeFakeFridayPodcast(t)
  const options = {
    podcastDir,
    episodeArg: 'ep46',
    week: '2026-08-10',
    baseline: '2026-08-07',
    end: '2026-08-14',
    stdout: quietStream,
    stderr: quietStream,
  }
  const first = runSlotShell(options)
  assert.equal(first.status, 'REVIEW_REQUIRED')
  const evaluationRoot = path.join(podcastDir, 'data/strategy-evaluation')
  fs.rmSync(evaluationRoot, { recursive: true, force: true })
  fs.mkdirSync(evaluationRoot, { recursive: true })
  fs.writeFileSync(
    path.join(evaluationRoot, 'strategy-evaluation-report.json'),
    JSON.stringify({ as_of_date: '2026-08-14' }) + '\n',
  )
  fs.writeFileSync(
    path.join(podcastDir, 'tools/check-biaotai-scan-capability.mjs'),
    [
      "import fs from 'node:fs'",
      "if (fs.existsSync('data/strategy-evaluation/issuance-cache.json')) process.exit(71)",
      "fs.appendFileSync('spawn.log', 'check-biaotai-scan-capability.mjs\\n')",
    ].join('\n'),
  )
  const resumed = runSlotShell(options)
  assert.equal(resumed.status, 'REVIEW_REQUIRED')
  assert.deepEqual(resumed.ran, ['check-reveal-scan', 'check-ma20-coverage', 'check-reveal-daily', 'check-scoring-population'])
  assert.equal(fs.existsSync(path.join(evaluationRoot, 'issuance-cache.json')), true)
  assert.equal(fs.existsSync(path.join(evaluationRoot, 'issuance-index.json')), true)
  const scanCalls = fs.readFileSync(path.join(podcastDir, 'scan-args.jsonl'), 'utf8')
    .trim().split('\n')
  assert.equal(scanCalls.length, 2, 'resume 不得重跑 scanner；但 checker 前必補 registration')
})

test('Friday resume 未重帶日期時，registration 採 canonical operational as-of 且不重跑 scanner', (t) => {
  const { podcastDir } = makeFakeFridayPodcast(t)
  const first = runSlotShell({
    podcastDir,
    episodeArg: 'ep46',
    week: '2026-08-10',
    baseline: '2026-08-07',
    end: '2026-08-14',
    stdout: quietStream,
    stderr: quietStream,
  })
  assert.equal(first.status, 'REVIEW_REQUIRED')
  const markerPath = path.join(podcastDir, 'ep46', 'selection-finalization.json')
  const markerBefore = fs.readFileSync(markerPath, 'utf8')
  const evaluationRoot = path.join(podcastDir, 'data/strategy-evaluation')
  fs.rmSync(evaluationRoot, { recursive: true, force: true })
  fs.mkdirSync(evaluationRoot, { recursive: true })
  fs.writeFileSync(
    path.join(evaluationRoot, 'strategy-evaluation-report.json'),
    JSON.stringify({ as_of_date: '2026-08-20' }) + '\n',
  )

  const resumed = runSlotShell({
    podcastDir,
    episodeArg: 'ep46',
    registrationOptions: { todayDate: '2026-08-30' },
    stdout: quietStream,
    stderr: quietStream,
  })

  assert.equal(resumed.status, 'REVIEW_REQUIRED')
  assert.deepEqual(resumed.ran, ['check-reveal-scan', 'check-ma20-coverage', 'check-reveal-daily', 'check-scoring-population'])
  assert.equal(fs.existsSync(path.join(evaluationRoot, 'issuance-cache.json')), true)
  assert.equal(fs.existsSync(path.join(evaluationRoot, 'issuance-index.json')), true)
  assert.equal(
    JSON.parse(fs.readFileSync(path.join(evaluationRoot, 'strategy-evaluation-report.json')))
      .as_of_date,
    '2026-08-20',
    'registration operational as-of 不得倒退到 selection week end',
  )
  assert.equal(fs.readFileSync(markerPath, 'utf8'), markerBefore, 'resume 不得重寫 finalization')
  const scanCalls = fs.readFileSync(path.join(podcastDir, 'scan-args.jsonl'), 'utf8')
    .trim().split('\n')
  assert.equal(scanCalls.length, 2, 'resume 不得重跑 scanner')
})

test('application exception 不得顯示成 spawn-error', () => {
  assert.equal(
    formatFailureCause({ exitCode: null, error: 'canonical issuance registration 缺 asOfDate' }),
    'error canonical issuance registration 缺 asOfDate',
  )
  assert.equal(formatFailureCause({ exitCode: null, error: null }), 'spawn-error')
  assert.equal(formatFailureCause({ exitCode: 2, error: null }), 'exit 2')
})

test('CLI registration application error 會印原始原因，不冒充 spawn failure', (t) => {
  const { podcastDir } = makeFakeFridayPodcast(t)
  const first = runSlotShell({
    podcastDir,
    episodeArg: 'ep46',
    week: '2026-08-10',
    baseline: '2026-08-07',
    end: '2026-08-14',
    stdout: quietStream,
    stderr: quietStream,
  })
  assert.equal(first.status, 'REVIEW_REQUIRED')
  const reportPath = path.join(
    podcastDir,
    'data/strategy-evaluation/strategy-evaluation-report.json',
  )
  fs.writeFileSync(reportPath, JSON.stringify({ as_of_date: '2026-02-30' }) + '\n')

  const child = spawnSync(
    process.execPath,
    [
      path.join(import.meta.dirname, 'run-slot.mjs'),
      '--episode', 'ep46',
      '--podcast-dir', podcastDir,
    ],
    { encoding: 'utf8' },
  )

  assert.equal(child.status, 1)
  assert.match(child.stderr, /canonical report\.as_of_date 不是有效日期/)
  assert.doesNotMatch(child.stderr, /spawn-error/)
})

test('registration 第二寫失敗會恢復 index/cache 並移除本輪新 marker', (t) => {
  const { podcastDir } = makeFakeFridayPodcast(t)
  const result = runSlotShell({
    podcastDir,
    episodeArg: 'ep46',
    week: '2026-08-10',
    baseline: '2026-08-07',
    end: '2026-08-14',
    registrationOptions: { testOnlyFailAfterCommit: 1 },
    stdout: quietStream,
    stderr: quietStream,
  })
  assert.equal(result.status, 'BLOCKED')
  assert.match(
    result.failures.find((failure) => failure.gate === 'scan-biaotai-finalization')?.error ?? '',
    /test-only injected bundle failure/,
  )
  assert.equal(fs.existsSync(path.join(podcastDir, 'ep46/selection-finalization.json')), false)
  assert.equal(fs.existsSync(path.join(podcastDir, 'data/strategy-evaluation/issuance-index.json')), false)
  assert.equal(fs.existsSync(path.join(podcastDir, 'data/strategy-evaluation/issuance-cache.json')), false)
})

test('MA20 檢查失敗時不可先註冊 append-once issuance', (t) => {
  const { podcastDir } = makeFakeFridayPodcast(t)
  fs.writeFileSync(
    path.join(podcastDir, 'tools/check-ma20-coverage.mjs'),
    "process.stderr.write('fixture MA20 gap\\n'); process.exit(61)\n",
  )
  const result = runSlotShell({
    podcastDir, episodeArg: 'ep46', week: '2026-08-10',
    baseline: '2026-08-07', end: '2026-08-14',
    stdout: quietStream, stderr: quietStream,
  })
  assert.equal(result.status, 'BLOCKED')
  assert.equal(result.failures.find(failure => failure.gate === 'check-ma20-coverage')?.exitCode, 61)
  assert.equal(fs.existsSync(path.join(podcastDir, 'data/strategy-evaluation/issuance-index.json')), false)
  assert.equal(fs.existsSync(path.join(podcastDir, 'ep46/selection-finalization.json')), false)
})

test('已登記 A3 cohort 後即使 finalization 損壞，resume 也不得重跑 scanner 覆寫三份原件', (t) => {
  const { podcastDir } = makeFakeFridayPodcast(t)
  const episodeDir = path.join(podcastDir, 'ep46')
  const oldFiles = {
    'biaotai-scan.json': '{"old_scan":true}\n',
    'selection-preflight.json': '{"old_receipt":true}\n',
    'selection-first-pass.json': '{"old_first_pass":true}\n',
  }
  for (const [name, value] of Object.entries(oldFiles)) fs.writeFileSync(path.join(episodeDir, name), value)
  const evaluationRoot = path.join(podcastDir, 'data/strategy-evaluation')
  fs.mkdirSync(evaluationRoot, { recursive: true })
  fs.writeFileSync(path.join(evaluationRoot, 'a3-a2-issuance-cache.json'), JSON.stringify({ entries: [{ episode: 'ep46' }] }))
  const result = runSlotShell({
    podcastDir, episodeArg: 'ep46', week: '2026-08-10', baseline: '2026-08-07', end: '2026-08-14',
    stdout: quietStream, stderr: quietStream,
  })
  assert.equal(result.status, 'BLOCKED')
  assert.match(result.failures.find(f => f.command === 'registered-selection-guard')?.error ?? '', /不得重跑 scanner 覆寫原 scan／receipt／first-pass/u)
  for (const [name, value] of Object.entries(oldFiles)) assert.equal(fs.readFileSync(path.join(episodeDir, name), 'utf8'), value)
  assert.equal(fs.existsSync(path.join(podcastDir, 'scan-args.jsonl')), false)
})

test('cache 遺失但 append-once index 已登記同週時，仍不得重跑 scanner', (t) => {
  const { podcastDir } = makeFakeFridayPodcast(t)
  const episodeDir = path.join(podcastDir, 'ep46')
  const oldScan = '{"old_scan":true}\n'
  fs.writeFileSync(path.join(episodeDir, 'biaotai-scan.json'), oldScan)
  const evaluationRoot = path.join(podcastDir, 'data/strategy-evaluation')
  fs.mkdirSync(evaluationRoot, { recursive: true })
  fs.writeFileSync(path.join(evaluationRoot, 'a3-a2-issuance-index.json'), JSON.stringify({
    entries: [{ selection_week_end: '2026-08-14' }],
  }))
  const result = runSlotShell({
    podcastDir, episodeArg: 'ep46', week: '2026-08-10', baseline: '2026-08-07', end: '2026-08-14',
    stdout: quietStream, stderr: quietStream,
  })
  assert.equal(result.status, 'BLOCKED')
  assert.match(result.failures.find(f => f.command === 'registered-selection-guard')?.error ?? '', /a3-a2-issuance-index\.json/u)
  assert.equal(fs.readFileSync(path.join(episodeDir, 'biaotai-scan.json'), 'utf8'), oldScan)
  assert.equal(fs.existsSync(path.join(podcastDir, 'scan-args.jsonl')), false)
})

test('Friday preflight FAIL 不得跑 second/checker 或寫 history/ledger，且失敗不冒充 MA20', (t) => {
  const { podcastDir } = makeFakeFridayPodcast(t)
  fs.writeFileSync(
    path.join(podcastDir, 'tools/preflight-new-call.mjs'),
    [
      "import fs from 'node:fs'",
      "fs.appendFileSync('spawn.log', 'preflight-new-call.mjs\\n')",
      'process.exit(9)',
    ].join('\n'),
  )
  const result = runSlotShell({
    podcastDir,
    episodeArg: 'ep46',
    week: '2026-08-10',
    baseline: '2026-08-07',
    end: '2026-08-14',
    stdout: quietStream,
    stderr: quietStream,
  })

  assert.equal(result.status, 'BLOCKED')
  assert.equal(result.gateResults['check-ma20-coverage'], 'fail')
  assert.deepEqual(result.failures.map((failure) => failure.gate), [
    'selected-prefix-preflight',
  ])
  assert.equal(result.state.marketPack, 'canonical')
  assert.equal(result.state.revealScan, 'canonical')
  assert.equal(result.state.revealDaily, 'canonical')
  assert.equal(result.state.verdicts, 'canonical')
  assert.equal(result.state.biaotaiScan, 'absent')
  const scanCalls = fs.readFileSync(path.join(podcastDir, 'scan-args.jsonl'), 'utf8')
    .trim().split('\n').map((line) => JSON.parse(line))
  assert.equal(scanCalls.length, 1, 'preflight 紅後不得執行 final scanner')
  assert.equal(fs.existsSync(path.join(podcastDir, 'history-write.log')), false)
  assert.equal(fs.existsSync(path.join(podcastDir, 'ledger-write.log')), false)
  const spawned = fs.readFileSync(path.join(podcastDir, 'spawn.log'), 'utf8')
  assert.doesNotMatch(spawned, /check-biaotai-scan-capability|check-ma20-coverage/)
})

test('final scanner 留下 PASS scan 後 nonzero，resume 驗 frozen first-pass 後只重跑 final', (t) => {
  const { podcastDir } = makeFakeFridayPodcast(t)
  const sentinel = path.join(podcastDir, 'fail-final-after-pass-scan')
  fs.writeFileSync(sentinel, 'fail\n')
  const options = {
    podcastDir,
    episodeArg: 'ep46',
    week: '2026-08-10',
    baseline: '2026-08-07',
    end: '2026-08-14',
    stdout: quietStream,
    stderr: quietStream,
  }
  const failed = runSlotShell(options)
  assert.equal(failed.status, 'BLOCKED')
  assert.deepEqual(failed.failures.map((failure) => failure.gate), ['scan-biaotai-final'])
  assert.equal(
    JSON.parse(fs.readFileSync(path.join(podcastDir, 'ep46/biaotai-scan.json')))
      .selection_preflight.gate,
    'PASS',
    '重現 final child 已留 PASS 殘檔',
  )
  assert.equal(fs.existsSync(path.join(podcastDir, 'ep46/selection-finalization.json')), false)
  assert.equal(readArtifactState(podcastDir, 'ep46', {}, {
    week: '2026-08-10', end: '2026-08-14', baseline: '2026-08-07',
  }).biaotaiScan, 'absent')

  fs.rmSync(sentinel)
  const resumed = runSlotShell(options)
  assert.equal(resumed.status, 'REVIEW_REQUIRED')
  assert.equal(resumed.state.biaotaiScan, 'canonical')
  const scanCalls = fs.readFileSync(path.join(podcastDir, 'scan-args.jsonl'), 'utf8')
    .trim().split('\n').map((line) => JSON.parse(line))
  assert.equal(scanCalls.length, 3, 'resume 不得重造 immutable first-pass，只重跑 final scanner')
  assert.match(fs.readFileSync(path.join(podcastDir, 'spawn.log'), 'utf8'), /preflight-new-call\.mjs:verify/)
  assert.equal(fs.existsSync(path.join(podcastDir, 'ep46/selection-finalization.json')), true)
})

test('EP61/62/63 trial boundary preserves EP62 old-cohort reveal and drops research gate from new selection',()=>{
  for(const episode of ['ep61','ep62','ep63']) {
    const reveal=buildCommands('compute-verdicts',{episodeArg:episode})
    const files=reveal.map(row=>path.basename(row.args[0]??''))
    assert.equal(files.includes('settle-research-shadow-nonblocking.mjs'),episode==='ep63')
    assert.equal(files.includes('check-research-mainline-strategy.mjs'),episode!=='ep63')
    const select=buildCommands('check-ma20-coverage',{episodeArg:episode})
    assert.equal(select.some(row=>row.args[0].endsWith('check-research-mainline-strategy.mjs')),episode==='ep61')
  }
})
