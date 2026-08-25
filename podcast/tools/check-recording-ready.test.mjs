import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

const GATE = path.join(import.meta.dirname, 'check-recording-ready.mjs')
const TYPE_SOURCE = path.join(import.meta.dirname, 'episode-types.json')

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`)
}

function writeTool(file, source = "console.log('PASS stub')\n") {
  fs.writeFileSync(file, source)
}

function makeFixture(slotType) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'recording-ready-'))
  const episodeArg = slotType === 'wed' ? 'ep100' : 'ep101'
  const episode = Number(episodeArg.slice(2))
  const airDate = slotType === 'wed' ? '2026-08-26' : '2026-08-28'
  const toolsDir = path.join(root, 'tools')
  const episodeDir = path.join(root, episodeArg)
  fs.mkdirSync(toolsDir, { recursive: true })
  fs.mkdirSync(episodeDir, { recursive: true })
  fs.copyFileSync(TYPE_SOURCE, path.join(toolsDir, 'episode-types.json'))
  writeJson(path.join(root, 'episode-registry.json'), {
    schema_version: 1,
    active_episode: episodeArg,
    episodes: {
      [episodeArg]: {
        episode,
        air_date: airDate,
        weekday: slotType,
        slot_type: slotType,
        previous_published_episode: `ep${episode - 1}`,
        status: 'in_production',
        exception: null,
      },
    },
  })

  writeJson(path.join(episodeDir, 'audience-brief.json'), { episode: episodeArg })
  writeJson(path.join(episodeDir, 'insight-spine.json'), { episode: episodeArg })
  fs.writeFileSync(path.join(episodeDir, 'research.md'), `EP${episode} research fixture\n`)
  fs.writeFileSync(path.join(episodeDir, 'rundown.md'), `EP${episode} rundown fixture\n`)
  const headings = slotType === 'wed' ? ['大盤週報', '追蹤名單', '持倉'] : ['大盤週報', '開獎', '持倉']
  fs.writeFileSync(path.join(episodeDir, 'draft.md'), `EP${episode}\n${headings.join('\n內容\n')}\n`)
  fs.writeFileSync(path.join(episodeDir, 'title-and-description.md'), `EP${episode} title fixture\n`)
  writeJson(path.join(episodeDir, 'recording-market-pack.json'), {
    schema_version: 'market-pack/v1',
    episode,
    fetched_at: `${airDate} 16:00:00`,
    extensions: {
      recording_freshness: {
        price_as_of: airDate,
        institutional_as_of: airDate,
        is_fallback: false,
        fallback_reason: null,
      },
    },
  })
  if (slotType === 'fri') {
    writeJson(path.join(episodeDir, 'reveal-scan-contract.json'), { meta: {}, rows: [] })
    writeJson(path.join(episodeDir, 'reveal-daily.json'), { episode: episodeArg })
    writeJson(path.join(episodeDir, 'verdicts.computed.json'), { episode: episodeArg })
  }

  writeTool(path.join(toolsDir, 'check-market-pack.mjs'), `
import path from 'node:path'
const packAt = process.argv.indexOf('--pack')
const profileAt = process.argv.indexOf('--profile')
if (packAt === -1 || path.basename(process.argv[packAt + 1] ?? '') !== 'recording-market-pack.json') process.exit(8)
if (profileAt === -1 || process.argv[profileAt + 1] !== 'recording') process.exit(9)
console.log('PASS recording pack stub')
`)
  for (const name of [
    'collect-reveal-scan.mjs',
    'check-reveal-daily.mjs',
    'compute-verdicts.mjs',
    'check-scoring-population.mjs',
  ]) writeTool(path.join(toolsDir, name))

  writeTool(path.join(toolsDir, 'check-audience-tone.mjs'), `
import fs from 'node:fs'
import path from 'node:path'
if (!process.argv.includes('--phase') || process.argv[process.argv.indexOf('--phase') + 1] !== 'brief') process.exit(8)
const episode = process.argv.find((value) => /^ep\\d+$/u.test(value))
if (!episode) process.exit(9)
if (fs.existsSync(path.join(process.cwd(), '.audience-block'))) {
  console.log('BLOCK audience brief schema')
  process.exit(1)
}
console.log('PASS audience brief')
`)

  writeTool(path.join(toolsDir, 'lint-deliverable.mjs'), `
import fs from 'node:fs'
import path from 'node:path'
const target = path.basename(process.argv[2] ?? '')
if (!['draft.md', 'title-and-description.md'].includes(target)) process.exit(8)
if (fs.existsSync(path.join(process.cwd(), '.lint-block-' + target))) {
  console.log('BLOCK lint ' + target)
  process.exit(1)
}
console.log('PASS lint ' + target)
`)

  writeTool(path.join(toolsDir, 'check-insight-spine.mjs'), `
import fs from 'node:fs'
import path from 'node:path'
const at = process.argv.indexOf('--podcast-dir')
const root = path.resolve(process.argv[at + 1])
if (fs.existsSync(path.join(root, '.insight-revise'))) {
  console.log('REVISE: reviewer requested one more pass')
  process.exit(3)
}
if (fs.existsSync(path.join(root, '.insight-block'))) {
  const code = Number(fs.readFileSync(path.join(root, '.insight-block'), 'utf8').trim())
  console.log('BLOCK: malformed insight')
  process.exit(code)
}
console.log('PASS: insight spine')
`)

  return { root, episodeArg, episodeDir }
}

function runGate(fixture) {
  return spawnSync(process.execPath, [
    GATE,
    fixture.episodeArg,
    '--podcast-dir',
    fixture.root,
  ], {
    encoding: 'utf8',
    cwd: fixture.root,
  })
}

function cleanup(t, root) {
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
}

test('缺圖卡、shorts 與錄後檔案仍可 READY', (t) => {
  const fixture = makeFixture('wed')
  cleanup(t, fixture.root)
  assert.equal(fs.readdirSync(fixture.episodeDir).some((name) => /\.(png|jpg)$/i.test(name)), false)

  const child = runGate(fixture)
  assert.equal(child.status, 0, child.stderr || child.stdout)
  assert.match(child.stdout, /^READY EP100 slot=wed/m)
})

test('壞圖卡、selection、shorts 與 visual signoff 也不得污染錄音 gate', (t) => {
  const fixture = makeFixture('fri')
  cleanup(t, fixture.root)
  for (const rel of [
    'biaotai-scan.json',
    'selection-finalization.json',
    'market-pack.json',
    'shorts.json',
    'visual-signoff.json',
  ]) fs.writeFileSync(path.join(fixture.episodeDir, rel), '{broken\n')

  const child = runGate(fixture)
  assert.equal(child.status, 0, child.stderr || child.stdout)
  assert.match(child.stdout, /^READY EP101 slot=fri/m)
})

test('缺 draft.md 必須 BLOCKED', (t) => {
  const fixture = makeFixture('wed')
  cleanup(t, fixture.root)
  fs.unlinkSync(path.join(fixture.episodeDir, 'draft.md'))

  const child = runGate(fixture)
  assert.equal(child.status, 1, child.stderr || child.stdout)
  assert.match(child.stdout, /^BLOCKED EP100 slot=wed/m)
  assert.match(child.stdout, /缺 draft\.md/)
})

test('Friday 缺 biaotai scan／卡片仍不擋錄音', (t) => {
  const fixture = makeFixture('fri')
  cleanup(t, fixture.root)
  assert.equal(fs.existsSync(path.join(fixture.episodeDir, 'biaotai-scan.json')), false)

  const child = runGate(fixture)
  assert.equal(child.status, 0, child.stderr || child.stdout)
  assert.match(child.stdout, /^READY EP101 slot=fri/m)
})

test('insight reviewer=REVISE 回 REVIEW_REQUIRED／exit 3', (t) => {
  const fixture = makeFixture('fri')
  cleanup(t, fixture.root)
  fs.writeFileSync(path.join(fixture.root, '.insight-revise'), '1\n')

  const child = runGate(fixture)
  assert.equal(child.status, 3, child.stderr || child.stdout)
  assert.match(child.stdout, /^REVIEW_REQUIRED EP101 slot=fri/m)
  assert.match(child.stdout, /reviewer requested one more pass/)
})

for (const code of [1, 2]) {
  test(`insight checker exit ${code} 必須回 BLOCKED`, (t) => {
    const fixture = makeFixture('wed')
    cleanup(t, fixture.root)
    fs.writeFileSync(path.join(fixture.root, '.insight-block'), `${code}\n`)

    const child = runGate(fixture)
    assert.equal(child.status, 1, child.stderr || child.stdout)
    assert.match(child.stdout, /^BLOCKED EP100 slot=wed/m)
    assert.match(child.stdout, /malformed insight/)
  })
}

test('recording market pack 法人 fallback 回 REVIEW_REQUIRED／exit 3', (t) => {
  const fixture = makeFixture('fri')
  cleanup(t, fixture.root)
  const file = path.join(fixture.episodeDir, 'recording-market-pack.json')
  const pack = JSON.parse(fs.readFileSync(file, 'utf8'))
  pack.extensions.recording_freshness = {
    price_as_of: '2026-08-28',
    institutional_as_of: '2026-08-27',
    is_fallback: true,
    fallback_reason: 'TWSE T86 尚未發布',
  }
  writeJson(file, pack)

  const child = runGate(fixture)
  assert.equal(child.status, 3, child.stderr || child.stdout)
  assert.match(child.stdout, /^REVIEW_REQUIRED EP101 slot=fri/m)
  assert.match(child.stdout, /price_as_of=2026-08-28/)
  assert.match(child.stdout, /institutional_as_of=2026-08-27/)
})

test('recording draft 尚未 promote 必須 BLOCKED', (t) => {
  const fixture = makeFixture('wed')
  cleanup(t, fixture.root)
  writeJson(path.join(fixture.episodeDir, 'recording-market-pack.draft.json'), { episode: 100 })

  const child = runGate(fixture)
  assert.equal(child.status, 1, child.stderr || child.stdout)
  assert.match(child.stdout, /recording-market-pack\.draft\.json 仍存在/)
})

test('episode-types 把 recording artifact 漂到 release lane 必須 BLOCKED', (t) => {
  const fixture = makeFixture('wed')
  cleanup(t, fixture.root)
  const file = path.join(fixture.root, 'tools', 'episode-types.json')
  const types = JSON.parse(fs.readFileSync(file, 'utf8'))
  types.types.wed.producer_artifacts.find((item) => item.id === 'recordingMarketPack').lane = 'release'
  types.types.wed.producer_artifacts.find((item) => item.id === 'sectorBoard').lane = 'recording'
  writeJson(file, types)

  const child = runGate(fixture)
  assert.equal(child.status, 1, child.stderr || child.stdout)
  assert.match(child.stdout, /recordingMarketPack\.lane 必須是 recording/)
})

test('episode-types 把 recording canonical 改回舊 market-pack 必須 BLOCKED', (t) => {
  const fixture = makeFixture('wed')
  cleanup(t, fixture.root)
  const file = path.join(fixture.root, 'tools', 'episode-types.json')
  const types = JSON.parse(fs.readFileSync(file, 'utf8'))
  types.types.wed.producer_artifacts.find((item) => item.id === 'recordingMarketPack').canonical_files = ['market-pack.json']
  writeJson(file, types)
  writeJson(path.join(fixture.episodeDir, 'market-pack.json'), { episode: 100 })

  const child = runGate(fixture)
  assert.equal(child.status, 1, child.stderr || child.stdout)
  assert.match(child.stdout, /recordingMarketPack\.canonical_files 必須 exact/)
})

test('同集較早產出的 internally-valid recording pack 不得 READY', (t) => {
  const fixture = makeFixture('fri')
  cleanup(t, fixture.root)
  const file = path.join(fixture.episodeDir, 'recording-market-pack.json')
  const pack = JSON.parse(fs.readFileSync(file, 'utf8'))
  pack.fetched_at = '2026-08-27 16:00:00'
  pack.extensions.recording_freshness.price_as_of = '2026-08-27'
  pack.extensions.recording_freshness.institutional_as_of = '2026-08-27'
  writeJson(file, pack)

  const child = runGate(fixture)
  assert.equal(child.status, 1, child.stderr || child.stdout)
  assert.match(child.stdout, /fetched_at 必須屬於本集錄音日 2026-08-28/)
  assert.match(child.stdout, /禁止沿用同集較早 pack/)
})

test('壞掉的必要 JSON 必須 BLOCKED', (t) => {
  const fixture = makeFixture('wed')
  cleanup(t, fixture.root)
  fs.writeFileSync(path.join(fixture.episodeDir, 'audience-brief.json'), '{broken\n')

  const child = runGate(fixture)
  assert.equal(child.status, 1, child.stderr || child.stdout)
  assert.match(child.stdout, /audience-brief\.json JSON 解析失敗/)
})

test('audience brief phase gate 紅必須 BLOCKED', (t) => {
  const fixture = makeFixture('wed')
  cleanup(t, fixture.root)
  fs.writeFileSync(path.join(fixture.root, '.audience-block'), '1\n')

  const child = runGate(fixture)
  assert.equal(child.status, 1, child.stderr || child.stdout)
  assert.match(child.stdout, /check-audience-tone\.mjs 未通過/)
  assert.match(child.stdout, /audience brief schema/)
})

test('draft 或 title lint 紅必須 BLOCKED', (t) => {
  const fixture = makeFixture('fri')
  cleanup(t, fixture.root)
  fs.writeFileSync(path.join(fixture.root, '.lint-block-draft.md'), '1\n')

  const child = runGate(fixture)
  assert.equal(child.status, 1, child.stderr || child.stdout)
  assert.match(child.stdout, /lint-deliverable\.mjs 未通過/)
  assert.match(child.stdout, /lint draft\.md/)
})

test('draft 三段 heading 缺漏或順序錯必須 BLOCKED', (t) => {
  const fixture = makeFixture('fri')
  cleanup(t, fixture.root)
  fs.writeFileSync(path.join(fixture.episodeDir, 'draft.md'), 'EP101\n開獎\n持倉\n')

  const child = runGate(fixture)
  assert.equal(child.status, 1, child.stderr || child.stdout)
  assert.match(child.stdout, /draft\.md 第1段缺 canonical heading token：大盤週報/)
})
