import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

import { currentDraftSha256 } from './lib/script-focus.mjs'
import { firstSegmentVisibleText } from './check-recording-ready.mjs'

const GATE = path.join(import.meta.dirname, 'check-recording-ready.mjs')
const TYPE_SOURCE = path.join(import.meta.dirname, 'episode-types.json')
const AIR_DATE_BREADTH_COPY = '2026年8月28日收盤，上市與櫃買指數都在漲，上漲的普通股只有三成六。產業籃子仍算到8月27日。'

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`)
}

function writeTool(file, source = "console.log('PASS stub')\n") {
  fs.writeFileSync(file, source)
}

function substantiveText(label) {
  return `${label}\n${'事件不是結論，必須追到產業傳導、同層比較、資金替代、反證條件與下一個可驗證時間點。'.repeat(18)}\n`
}

function makeFixture(slotType, episodeOverride = null) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'recording-ready-'))
  const episodeArg = episodeOverride === null
    ? (slotType === 'wed' ? 'ep55' : 'ep56')
    : `ep${episodeOverride}`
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

  if (episode >= 50) {
    const frozenDate = slotType === 'wed' ? '2026-08-25' : '2026-08-27'
    writeJson(path.join(episodeDir, 'editorial-intake.late-start.json'), {
      schema_version: 'editorial-intake/late-start-v2',
      phase: 'late_start',
      gap_labels: [{ id: 'air_date_market_session_intentionally_excluded', statement: '錄音優先 frozen as-of。' }],
      data_cutoff: { price_as_of: `${frozenDate}(${slotType === 'wed' ? 'Tue' : 'Thu'})` },
    })
  }

  fs.writeFileSync(path.join(episodeDir, 'research-codex.md'), substantiveText(`EP${episode} Codex memo fixture`))
  fs.writeFileSync(path.join(episodeDir, 'research-claude.md'), substantiveText(`EP${episode} Claude memo fixture`))
  fs.writeFileSync(path.join(episodeDir, 'editorial-debate.md'), substantiveText(`EP${episode} concede and refute fixture`))
  fs.writeFileSync(path.join(episodeDir, 'editorial-thesis.md'), substantiveText(`EP${episode} editorial thesis fixture`))
  writeJson(path.join(episodeDir, 'audience-brief.json'), { episode: episodeArg })
  fs.writeFileSync(path.join(episodeDir, 'research.md'), `EP${episode} research fixture\n`)
  fs.writeFileSync(path.join(episodeDir, 'rundown.md'), `EP${episode} rundown fixture\n`)
  const headings = slotType === 'wed'
    ? ['第一段 · 大盤週報', '第二段 · 追蹤名單', '第三段 · 持倉']
    : ['第一段 · 大盤週報', '第二段 · 開獎', '第三段 · 持倉']
  const draftFile = path.join(episodeDir, 'draft.md')
  fs.writeFileSync(
    draftFile,
    `# EP${episode} 口播稿\n\n${headings.map((heading, index) => {
      const content = index === 0
        ? `${slotType === 'wed' && episode >= 51 ? '本週族群榜先點代表股，再收斂市場結構。' : ''}這份盤勢截至 ${slotType === 'wed' ? '8月25日' : '8月27日'}，不含今天這個播出日。`
        : index === 1 && episode >= 51
          ? `${slotType === 'wed' ? '每週對帳單先回收固定追蹤池。\n' : ''}<!-- script-focus:topic=episode-focus role=main-thesis -->\n內容焦點要先講出下一個驗證點。`
          : '內容'
      return `## ${heading}\n\n${content}\n`
    }).join('\n')}`,
  )
  if (episode >= 51) {
    writeJson(path.join(episodeDir, 'script-focus-contract.json'), {
      schema_version: 'script-focus/v1',
      episode: episodeArg,
      draft_sha256: currentDraftSha256(episodeDir),
      counted_sets: [],
      counted_set_exemptions: [],
      topics: [
        {
          id: 'episode-focus',
          labels: ['內容焦點'],
          roles: [
            {
              id: 'main-thesis',
              required: true,
              new_information_any_of: ['下一個驗證點'],
            },
          ],
        },
      ],
    })
  }
  fs.writeFileSync(path.join(episodeDir, 'title-and-description.md'), `EP${episode} title fixture\n`)
  writeJson(path.join(episodeDir, 'recording-market-pack.json'), {
    schema_version: 'market-pack/v1',
    episode,
    as_of: airDate,
    fetched_at: `${airDate} 16:00:00`,
    rows: [
      { date: airDate, market: 'twse', breadth: { advancing: 361, universe_count: 1081 } },
      { date: airDate, market: 'tpex', breadth: { advancing: 350, universe_count: 887 } },
    ],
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
    writeJson(path.join(episodeDir, 'event-review-verdicts.json'), { episode: episodeArg })
    writeJson(path.join(episodeDir, 'event-forward-register.json'), { episode: episodeArg })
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

  writeTool(path.join(toolsDir, 'check-friday-events.mjs'), `
import fs from 'node:fs'
import path from 'node:path'
if (fs.existsSync(path.join(process.cwd(), '.friday-events-block'))) {
  console.log('BLOCK prior event roster mismatch')
  process.exit(1)
}
console.log('PASS Friday events stub')
`)

  writeTool(path.join(toolsDir, 'prepare-industry-map-week.mjs'), `
import fs from 'node:fs'
import path from 'node:path'
if (!process.argv.includes('--check')) process.exit(8)
if (fs.existsSync(path.join(process.cwd(), '.industry-map-block'))) {
  console.log('BLOCK series progress or weekly momentum incomplete')
  process.exit(1)
}
console.log('PASS industry map series stub')
`)

  writeTool(path.join(toolsDir, 'check-editorial-intake.mjs'), `
import fs from 'node:fs'
import path from 'node:path'
const episode = process.argv.find((value) => /^ep\\d+$/u.test(value))
const phaseAt = process.argv.indexOf('--phase')
const phase = phaseAt === -1 ? null : process.argv[phaseAt + 1]
const dir = path.join(process.cwd(), episode ?? '')
const names = {
  preclose: 'editorial-intake.preclose.json',
  postclose: 'editorial-intake.postclose-delta.json',
  'late-start': 'editorial-intake.late-start.json',
}
if (!episode || !names[phase]) process.exit(8)
if (fs.existsSync(path.join(dir, 'editorial-intake.preclose.json'))
  && fs.existsSync(path.join(dir, 'editorial-intake.late-start.json'))) {
  console.log('BLOCK intake provenance 互斥')
  process.exit(1)
}
if (!fs.existsSync(path.join(dir, names[phase]))) {
  console.log('BLOCK 缺 ' + names[phase])
  process.exit(1)
}
console.log('PASS intake ' + phase)
`)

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

  return { root, episodeArg, episodeDir }
}

function resealScriptFocus(fixture) {
  const draftFile = path.join(fixture.episodeDir, 'draft.md')
  const contractFile = path.join(fixture.episodeDir, 'script-focus-contract.json')
  if (!fs.existsSync(draftFile) || !fs.existsSync(contractFile)) return
  const contract = JSON.parse(fs.readFileSync(contractFile, 'utf8'))
  contract.draft_sha256 = currentDraftSha256(fixture.episodeDir)
  writeJson(contractFile, contract)
}

function runGate(fixture, { resealFocus = true } = {}) {
  if (resealFocus) resealScriptFocus(fixture)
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
  assert.match(child.stdout, /^READY EP55 slot=wed/m)
})

test('EP59+ 缺當版交付與口吻雙簽不可回退舊編輯路徑', (t) => {
  const fixture = makeFixture('wed', 59)
  cleanup(t, fixture.root)

  const child = runGate(fixture)
  assert.equal(child.status, 1, child.stderr || child.stdout)
  assert.match(child.stdout, /^BLOCKED EP59 slot=wed/m)
  assert.match(child.stdout, /EP59\+ 缺當版 Code 交付與口吻候選雙簽/u)
})

test('EP51 起 script focus contract 已接進唯一錄音出口；EP50 不倒打', (t) => {
  const missingContract = makeFixture('wed')
  cleanup(t, missingContract.root)
  fs.unlinkSync(path.join(missingContract.episodeDir, 'script-focus-contract.json'))
  let child = runGate(missingContract)
  assert.equal(child.status, 1, child.stderr || child.stdout)
  assert.match(child.stdout, /^BLOCKED EP55 slot=wed/m)
  assert.match(child.stdout, /EP51 起錄音前必填/u)

  const repeatedWithoutRole = makeFixture('wed')
  cleanup(t, repeatedWithoutRole.root)
  const draftFile = path.join(repeatedWithoutRole.episodeDir, 'draft.md')
  fs.writeFileSync(
    draftFile,
    `${fs.readFileSync(draftFile, 'utf8')}\n內容焦點又講一次，但這段沒有新角色。\n`,
  )
  child = runGate(repeatedWithoutRole)
  assert.equal(child.status, 1, child.stderr || child.stdout)
  assert.match(child.stdout, /第 2 個口播段沒有角色標記/u)

  const legacy = makeFixture('wed', 50)
  cleanup(t, legacy.root)
  child = runGate(legacy)
  assert.equal(child.status, 0, child.stderr || child.stdout)
  assert.match(child.stdout, /^READY EP50 slot=wed/m)
})

test('EP51+ Wednesday 產業地圖系列 gate 已接進唯一錄音出口；Friday 不誤傷', (t) => {
  const wed = makeFixture('wed')
  cleanup(t, wed.root)
  fs.writeFileSync(path.join(wed.root, '.industry-map-block'), '1\n')
  let child = runGate(wed)
  assert.equal(child.status, 1, child.stderr || child.stdout)
  assert.match(child.stdout, /prepare-industry-map-week\.mjs 未通過/u)
  assert.match(child.stdout, /series progress or weekly momentum incomplete/u)

  const friday = makeFixture('fri')
  cleanup(t, friday.root)
  fs.writeFileSync(path.join(friday.root, '.industry-map-block'), '1\n')
  child = runGate(friday)
  assert.equal(child.status, 0, child.stderr || child.stdout)
  assert.match(child.stdout, /^READY EP56 slot=fri/m)
})

test('EP51+ Wednesday 缺本週族群榜或每週對帳單必須 BLOCKED；EP50 不倒打', (t) => {
  for (const [label, phrase, expected] of [
    ['sector-board', '本週族群榜先點代表股，再收斂市場結構。', /第一段缺週三固定單元「本週族群榜」/u],
    ['scorecard', '每週對帳單先回收固定追蹤池。', /第二段缺週三固定單元「每週對帳單」/u],
  ]) {
    const fixture = makeFixture('wed')
    cleanup(t, fixture.root)
    const file = path.join(fixture.episodeDir, 'draft.md')
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(phrase, ''))
    const child = runGate(fixture)
    assert.equal(child.status, 1, `${label}\n${child.stderr || child.stdout}`)
    assert.match(child.stdout, expected, label)
  }

  const legacy = makeFixture('wed', 50)
  cleanup(t, legacy.root)
  const child = runGate(legacy)
  assert.equal(child.status, 0, child.stderr || child.stdout)
  assert.match(child.stdout, /^READY EP50 slot=wed/m)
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
  assert.match(child.stdout, /^READY EP56 slot=fri/m)
})

test('缺 draft.md 必須 BLOCKED', (t) => {
  const fixture = makeFixture('wed')
  cleanup(t, fixture.root)
  fs.unlinkSync(path.join(fixture.episodeDir, 'draft.md'))

  const child = runGate(fixture)
  assert.equal(child.status, 1, child.stderr || child.stdout)
  assert.match(child.stdout, /^BLOCKED EP55 slot=wed/m)
  assert.match(child.stdout, /缺 draft\.md/)
})

test('frozen late-start 第一段必須可見說 exact as-of 與不含 air date', (t) => {
  const fixture = makeFixture('fri')
  cleanup(t, fixture.root)
  const draft = fs.readFileSync(path.join(fixture.episodeDir, 'draft.md'), 'utf8')
    .replace('這份盤勢截至 8月27日，不含今天這個播出日。', '今天來看大盤。')
  fs.writeFileSync(path.join(fixture.episodeDir, 'draft.md'), draft)
  const child = runGate(fixture)
  assert.equal(child.status, 1, child.stderr || child.stdout)
  assert.match(child.stdout, /frozen market exact as-of 2026-08-27/u)
  assert.match(child.stdout, /市場快照不含 air date 2026-08-28/u)
})

test('frozen late-start as-of 藏在 comment／code fence 都不算可見口播', (t) => {
  const fixture = makeFixture('fri')
  cleanup(t, fixture.root)
  const file = path.join(fixture.episodeDir, 'draft.md')
  const draft = fs.readFileSync(file, 'utf8').replace(
    '這份盤勢截至 8月27日，不含今天這個播出日。',
    '<!-- 截至 8月27日，不含今天 -->\n```text\n截至 2026-08-27，不含 2026-08-28\n```\n今天來看大盤。',
  )
  fs.writeFileSync(file, draft)
  const child = runGate(fixture)
  assert.equal(child.status, 1, child.stderr || child.stdout)
  assert.match(child.stdout, /frozen market exact as-of 2026-08-27/u)
  assert.match(child.stdout, /市場快照不含 air date 2026-08-28/u)
})

test('frozen as-of 日期只在 URL 或與市場無關句，不得假 READY', (t) => {
  const fixture = makeFixture('fri')
  cleanup(t, fixture.root)
  const file = path.join(fixture.episodeDir, 'draft.md')
  const draft = fs.readFileSync(file, 'utf8').replace(
    '這份盤勢截至 8月27日，不含今天這個播出日。',
    '來源放在 [官方網站](https://example.test/2026-08-27)。這份法說整理不含今天。',
  )
  fs.writeFileSync(file, draft)
  const child = runGate(fixture)
  assert.equal(child.status, 1, child.stderr || child.stdout)
  assert.match(child.stdout, /frozen market exact as-of 2026-08-27/u)
  assert.match(child.stdout, /市場快照不含 air date 2026-08-28/u)
})

test('late-start 可用已驗 air-date recording pack 後補第一段當日市場廣度', (t) => {
  const fixture = makeFixture('fri')
  cleanup(t, fixture.root)
  const file = path.join(fixture.episodeDir, 'draft.md')
  const draft = fs.readFileSync(file, 'utf8').replace(
    '這份盤勢截至 8月27日，不含今天這個播出日。',
    AIR_DATE_BREADTH_COPY,
  )
  fs.writeFileSync(file, draft)
  const child = runGate(fixture)
  assert.equal(child.status, 0, child.stderr || child.stdout)
  assert.match(child.stdout, /^READY EP56 slot=fri/m)
})

test('air-date 市場口播缺 pack、pack 日期錯或 checker 紅都必須 BLOCKED', (t) => {
  const mutations = [
    ['missing', (fixture) => fs.unlinkSync(path.join(fixture.episodeDir, 'recording-market-pack.json')), /必須有 recording-market-pack\.json/u],
    ['stale', (fixture) => {
      const file = path.join(fixture.episodeDir, 'recording-market-pack.json')
      const pack = JSON.parse(fs.readFileSync(file, 'utf8'))
      pack.as_of = '2026-08-27'
      pack.extensions.recording_freshness.price_as_of = '2026-08-27'
      writeJson(file, pack)
    }, /recording-market-pack\.json\.as_of 必須是 air date 2026-08-28/u],
    ['wrong-episode', (fixture) => {
      const file = path.join(fixture.episodeDir, 'recording-market-pack.json')
      const pack = JSON.parse(fs.readFileSync(file, 'utf8'))
      pack.episode = 999
      writeJson(file, pack)
    }, /recording-market-pack\.json\.episode 必須是 56/u],
    ['wrong-breadth-with-decoy', (fixture) => {
      const file = path.join(fixture.episodeDir, 'draft.md')
      fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(
        AIR_DATE_BREADTH_COPY,
        `前一次測試是三成六。\n${AIR_DATE_BREADTH_COPY.replace('三成六', '九成九')}`,
      ))
    }, /同一句 air-date 廣度必須對上 711\/1968=36\.1%/u],
    ['checker-red', (fixture) => writeTool(
      path.join(fixture.root, 'tools', 'check-market-pack.mjs'),
      "console.log('FAIL breadth reconciliation')\nprocess.exit(1)\n",
    ), /check-market-pack\.mjs 未通過/u],
  ]
  for (const [label, mutate, expected] of mutations) {
    const fixture = makeFixture('fri')
    cleanup(t, fixture.root)
    const file = path.join(fixture.episodeDir, 'draft.md')
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(
      '這份盤勢截至 8月27日，不含今天這個播出日。',
      AIR_DATE_BREADTH_COPY,
    ))
    mutate(fixture)
    const child = runGate(fixture)
    assert.equal(child.status, 1, label)
    assert.match(child.stdout, expected, label)
  }
})

test('第一段不可同時說 air-date 市場已納入又排除今天', (t) => {
  const fixture = makeFixture('fri')
  cleanup(t, fixture.root)
  const file = path.join(fixture.episodeDir, 'draft.md')
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(
    '這份盤勢截至 8月27日，不含今天這個播出日。',
    `${AIR_DATE_BREADTH_COPY} 但市場資料不含今天。`,
  ))
  const child = runGate(fixture)
  assert.equal(child.status, 1, child.stderr || child.stdout)
  assert.match(child.stdout, /不可同時使用 2026-08-28 廣度又宣稱市場資料排除 2026-08-28/u)
})

test('未採 air-date 廣度時，recording pack 缺失或損壞不得污染 READY', (t) => {
  const mutations = [
    (fixture) => fs.unlinkSync(path.join(fixture.episodeDir, 'recording-market-pack.json')),
    (fixture) => fs.writeFileSync(path.join(fixture.episodeDir, 'recording-market-pack.json'), '{broken\n'),
  ]
  for (const mutate of mutations) {
    const fixture = makeFixture('fri')
    cleanup(t, fixture.root)
    mutate(fixture)
    const child = runGate(fixture)
    assert.equal(child.status, 0, child.stderr || child.stdout)
    assert.match(child.stdout, /^READY EP56 slot=fri/m)
  }
})

test('frozen 廣度明說不含今天時，不得誤觸損壞的 air-date pack', (t) => {
  const fixture = makeFixture('fri')
  cleanup(t, fixture.root)
  fs.writeFileSync(path.join(fixture.episodeDir, 'recording-market-pack.json'), '{broken\n')
  const file = path.join(fixture.episodeDir, 'draft.md')
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(
    '這份盤勢截至 8月27日，不含今天這個播出日。',
    '市場廣度截至 8月27日，不含今天這個播出日。',
  ))
  const child = runGate(fixture)
  assert.equal(child.status, 0, child.stderr || child.stdout)
  assert.match(child.stdout, /^READY EP56 slot=fri/m)
})

test('無關的事件個股日期不得誤觸 air-date breadth pack', (t) => {
  const fixture = makeFixture('fri')
  cleanup(t, fixture.root)
  fs.writeFileSync(path.join(fixture.episodeDir, 'recording-market-pack.json'), '{broken\n')
  const file = path.join(fixture.episodeDir, 'draft.md')
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(
    '這份盤勢截至 8月27日，不含今天這個播出日。',
    '這份盤勢截至 8月27日，不含今天這個播出日。第二段事件個股價格截至 8月28日。',
  ))
  const child = runGate(fixture)
  assert.equal(child.status, 0, child.stderr || child.stdout)
  assert.match(child.stdout, /^READY EP56 slot=fri/m)
})

test('提到今天廣度卻沒明講 breadth-only opt-in 與 frozen 產業窗必須 BLOCKED', (t) => {
  for (const currentBreadth of [
    '今天兩市上漲家數只剩三成六。',
    '今天兩市收紅的股票只剩三成六。',
  ]) {
    const fixture = makeFixture('fri')
    cleanup(t, fixture.root)
    const file = path.join(fixture.episodeDir, 'draft.md')
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(
      '這份盤勢截至 8月27日，不含今天這個播出日。',
      `這份盤勢截至 8月27日，不含今天。${currentBreadth}`,
    ))
    const child = runGate(fixture)
    assert.equal(child.status, 1, `${currentBreadth}\n${child.stderr || child.stdout}`)
    assert.match(child.stdout, /必須可見明說 2026-08-28 收盤的廣度/u)
    assert.match(child.stdout, /產業／族群籃子仍截至 frozen 2026-08-27/u)
  }
})

test('不得把 breadth-only 後補擴張成整段或本集市場資料都到 air date', (t) => {
  for (const broadCopy of [
    '所有市場資料截至 8月28日收盤，兩市上漲家數約三成六。',
    '本集市場資料截至 8月28日收盤，兩市上漲家數約三成六。產業籃子仍算到8月27日。',
    '這段市場快照更新到 8月28日收盤，兩市上漲家數約三成六。產業籃子仍算到8月27日。',
  ]) {
    const fixture = makeFixture('fri')
    cleanup(t, fixture.root)
    const file = path.join(fixture.episodeDir, 'draft.md')
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(
      '這份盤勢截至 8月27日，不含今天這個播出日。',
      broadCopy,
    ))
    const child = runGate(fixture)
    assert.equal(child.status, 1, child.stderr || child.stdout)
    assert.match(child.stdout, /不得把 breadth-only 後補擴張成全部市場資料/u)
  }
})

test('EP50+ 缺 preclose 與 late-start 候選底必須 BLOCKED', (t) => {
  const fixture = makeFixture('wed')
  cleanup(t, fixture.root)
  fs.unlinkSync(path.join(fixture.episodeDir, 'editorial-intake.late-start.json'))

  const child = runGate(fixture)
  assert.equal(child.status, 1, child.stderr || child.stdout)
  assert.match(child.stdout, /缺 editorial intake 候選底/)
})

test('Friday 有 preclose 時必須再驗 postclose delta；late-start 不可與 preclose 並存', (t) => {
  const missingDelta = makeFixture('fri')
  cleanup(t, missingDelta.root)
  fs.unlinkSync(path.join(missingDelta.episodeDir, 'editorial-intake.late-start.json'))
  writeJson(path.join(missingDelta.episodeDir, 'editorial-intake.preclose.json'), { phase: 'preclose' })
  let child = runGate(missingDelta)
  assert.equal(child.status, 1, child.stderr || child.stdout)
  assert.match(child.stdout, /缺 editorial-intake\.postclose-delta\.json/)

  const complete = makeFixture('fri')
  cleanup(t, complete.root)
  fs.unlinkSync(path.join(complete.episodeDir, 'editorial-intake.late-start.json'))
  const completePreclose = path.join(complete.episodeDir, 'editorial-intake.preclose.json')
  writeJson(completePreclose, { phase: 'preclose' })
  const beforeMemos = new Date(Date.now() - 120_000)
  fs.utimesSync(completePreclose, beforeMemos, beforeMemos)
  writeJson(path.join(complete.episodeDir, 'editorial-intake.postclose-delta.json'), { phase: 'postclose' })
  child = runGate(complete)
  assert.equal(child.status, 0, child.stderr || child.stdout)

  const conflicting = makeFixture('fri')
  cleanup(t, conflicting.root)
  writeJson(path.join(conflicting.episodeDir, 'editorial-intake.preclose.json'), { phase: 'preclose' })
  child = runGate(conflicting)
  assert.equal(child.status, 1, child.stderr || child.stdout)
  assert.match(child.stdout, /intake provenance 互斥/)
})

test('缺 title-and-description.md 仍可錄音，標題敘述留到錄後', (t) => {
  const fixture = makeFixture('wed')
  cleanup(t, fixture.root)
  fs.unlinkSync(path.join(fixture.episodeDir, 'title-and-description.md'))

  const child = runGate(fixture)
  assert.equal(child.status, 0, child.stderr || child.stdout)
  assert.match(child.stdout, /^READY EP55 slot=wed/m)
})

test('Friday 缺 biaotai scan／卡片仍不擋錄音', (t) => {
  const fixture = makeFixture('fri')
  cleanup(t, fixture.root)
  assert.equal(fs.existsSync(path.join(fixture.episodeDir, 'biaotai-scan.json')), false)

  const child = runGate(fixture)
  assert.equal(child.status, 0, child.stderr || child.stdout)
  assert.match(child.stdout, /^READY EP56 slot=fri/m)
})

test('Friday prior event roster／forward register gate 紅必須 BLOCKED', (t) => {
  const fixture = makeFixture('fri')
  cleanup(t, fixture.root)
  fs.writeFileSync(path.join(fixture.root, '.friday-events-block'), '1\n')

  const child = runGate(fixture)
  assert.equal(child.status, 1, child.stderr || child.stdout)
  assert.match(child.stdout, /^BLOCKED EP56 slot=fri/m)
  assert.match(child.stdout, /prior event roster mismatch/u)
})

test('缺 editorial-thesis.md 必須 BLOCKED', (t) => {
  const fixture = makeFixture('fri')
  cleanup(t, fixture.root)
  fs.unlinkSync(path.join(fixture.episodeDir, 'editorial-thesis.md'))

  const child = runGate(fixture)
  assert.equal(child.status, 1, child.stderr || child.stdout)
  assert.match(child.stdout, /缺 editorial-thesis\.md/)
})

test('缺任一獨立研究 memo 必須 BLOCKED', (t) => {
  const fixture = makeFixture('wed')
  cleanup(t, fixture.root)
  fs.unlinkSync(path.join(fixture.episodeDir, 'research-claude.md'))

  const child = runGate(fixture)
  assert.equal(child.status, 1, child.stderr || child.stdout)
  assert.match(child.stdout, /缺 research-claude\.md/)
})

test('一行敷衍的研究 memo 必須 BLOCKED', (t) => {
  const fixture = makeFixture('wed')
  cleanup(t, fixture.root)
  fs.writeFileSync(path.join(fixture.episodeDir, 'research-codex.md'), '看多。\n')

  const child = runGate(fixture)
  assert.equal(child.status, 1, child.stderr || child.stdout)
  assert.match(child.stdout, /research-codex\.md 實質內容不足/)
})

test('研究 memo 的 599／600 字邊界與文件一致', (t) => {
  const tooShort = makeFixture('wed')
  cleanup(t, tooShort.root)
  fs.writeFileSync(path.join(tooShort.episodeDir, 'research-codex.md'), '研'.repeat(599))
  let child = runGate(tooShort)
  assert.equal(child.status, 1, child.stderr || child.stdout)
  assert.match(child.stdout, /research-codex\.md 實質內容不足：599 字，至少 600 字/)

  const exact = makeFixture('wed')
  cleanup(t, exact.root)
  const memo = path.join(exact.episodeDir, 'research-codex.md')
  fs.writeFileSync(memo, '研'.repeat(600))
  const beforeMemos = new Date(Date.now() - 120_000)
  fs.utimesSync(path.join(exact.episodeDir, 'editorial-intake.late-start.json'), beforeMemos, beforeMemos)
  const beforeDebate = new Date(Date.now() - 60_000)
  fs.utimesSync(memo, beforeDebate, beforeDebate)
  child = runGate(exact)
  assert.equal(child.status, 0, child.stderr || child.stdout)
  assert.match(child.stdout, /^READY EP55 slot=wed/m)
})

test('把資料倉庫塞進研究 memo 必須 BLOCKED', (t) => {
  const fixture = makeFixture('wed')
  cleanup(t, fixture.root)
  fs.writeFileSync(path.join(fixture.episodeDir, 'research-codex.md'), `${'原始資料'.repeat(500)}\n`)

  const child = runGate(fixture)
  assert.equal(child.status, 1, child.stderr || child.stdout)
  assert.match(child.stdout, /research-codex\.md 過長/)
  assert.match(child.stdout, /最多 1800 字/)
})

test('editorial thesis 不得在 audience brief 與稿件之後才補', (t) => {
  const fixture = makeFixture('wed')
  cleanup(t, fixture.root)
  const future = new Date(Date.now() + 60_000)
  fs.utimesSync(path.join(fixture.episodeDir, 'editorial-thesis.md'), future, future)

  const child = runGate(fixture)
  assert.equal(child.status, 1, child.stderr || child.stdout)
  assert.match(child.stdout, /editorial-thesis\.md 必須在 audience-brief\.json 前選定/)
  assert.match(child.stdout, /editorial-thesis\.md 必須在 research\.md 前選定/)
})

test('任一 memo 在辯論後改動，必須重新辯論', (t) => {
  const fixture = makeFixture('wed')
  cleanup(t, fixture.root)
  const future = new Date(Date.now() + 60_000)
  fs.utimesSync(path.join(fixture.episodeDir, 'research-codex.md'), future, future)

  const child = runGate(fixture)
  assert.equal(child.status, 1, child.stderr || child.stdout)
  assert.match(child.stdout, /research-codex\.md 必須在 editorial-debate\.md 前獨立完成/)
})

test('current intake 候選底比 memo 新時，必須重做兩份獨立研究', (t) => {
  const fixture = makeFixture('fri')
  cleanup(t, fixture.root)
  const future = new Date(Date.now() + 60_000)
  fs.utimesSync(path.join(fixture.episodeDir, 'editorial-intake.late-start.json'), future, future)

  const child = runGate(fixture)
  assert.equal(child.status, 1, child.stderr || child.stdout)
  assert.match(child.stdout, /research-codex\.md 必須在 editorial-intake\.late-start\.json 後重新研究/)
  assert.match(child.stdout, /research-claude\.md 必須在 editorial-intake\.late-start\.json 後重新研究/)
})

test('Friday postclose 若改變候選成員或法說母體，舊 thesis 不得假 READY', (t) => {
  const fixture = makeFixture('fri')
  cleanup(t, fixture.root)
  fs.unlinkSync(path.join(fixture.episodeDir, 'editorial-intake.late-start.json'))
  const old = new Date(Date.now() - 120_000)
  const preclose = path.join(fixture.episodeDir, 'editorial-intake.preclose.json')
  writeJson(preclose, { phase: 'preclose' })
  fs.utimesSync(preclose, old, old)
  const postclose = path.join(fixture.episodeDir, 'editorial-intake.postclose-delta.json')
  writeJson(postclose, {
    phase: 'postclose_delta',
    candidate_delta: { top_entered: ['9999'], top_exited: [], bottom_entered: [], bottom_exited: [] },
    conference_delta: { added_events: [], removed_events: [], presentation_added: [] },
  })
  const future = new Date(Date.now() + 60_000)
  fs.utimesSync(postclose, future, future)

  const child = runGate(fixture)
  assert.equal(child.status, 1, child.stderr || child.stdout)
  assert.match(child.stdout, /postclose delta 改變候選成員／法說母體/)
})

test('辯論在 thesis 後改動，必須重新選 thesis', (t) => {
  const fixture = makeFixture('fri')
  cleanup(t, fixture.root)
  const future = new Date(Date.now() + 60_000)
  fs.utimesSync(path.join(fixture.episodeDir, 'editorial-debate.md'), future, future)

  const child = runGate(fixture)
  assert.equal(child.status, 1, child.stderr || child.stdout)
  assert.match(child.stdout, /editorial-debate\.md 必須在 editorial-thesis\.md 前完成/)
})

test('recording market pack 法人 fallback 誠實分層後不延後錄音', (t) => {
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
  assert.equal(child.status, 0, child.stderr || child.stdout)
  assert.match(child.stdout, /^READY EP56 slot=fri/m)
})

test('recording market pack draft 不是錄音 blocker', (t) => {
  const fixture = makeFixture('wed')
  cleanup(t, fixture.root)
  writeJson(path.join(fixture.episodeDir, 'recording-market-pack.draft.json'), { episode: 100 })

  const child = runGate(fixture)
  assert.equal(child.status, 0, child.stderr || child.stdout)
  assert.match(child.stdout, /^READY EP55 slot=wed/m)
})

test('episode-types 把 release producer 漂入 Wed recording lane 必須 BLOCKED', (t) => {
  const fixture = makeFixture('wed')
  cleanup(t, fixture.root)
  const file = path.join(fixture.root, 'tools', 'episode-types.json')
  const types = JSON.parse(fs.readFileSync(file, 'utf8'))
  types.types.wed.producer_artifacts.find((item) => item.id === 'sectorBoard').lane = 'recording'
  writeJson(file, types)

  const child = runGate(fixture)
  assert.equal(child.status, 1, child.stderr || child.stdout)
  assert.match(child.stdout, /^BLOCKED EP55 slot=wed/m)
  assert.match(child.stdout, /recording producer ids 必須與 checker mapping exact equality/)
  assert.match(child.stdout, /未接 checker：sectorBoard/)
})

test('hostile mutation：Fri type 新增 recording producer，direct gate 必須 fail closed', (t) => {
  const fixture = makeFixture('fri')
  cleanup(t, fixture.root)
  const file = path.join(fixture.root, 'tools', 'episode-types.json')
  const types = JSON.parse(fs.readFileSync(file, 'utf8'))
  types.types.fri.producer_artifacts.push({
    id: 'futureRecordingProducer',
    lane: 'recording',
    canonical_files: ['future-recording.json'],
  })
  writeJson(file, types)
  writeJson(path.join(fixture.episodeDir, 'future-recording.json'), { episode: fixture.episodeArg })

  const child = runGate(fixture)
  assert.equal(child.status, 1, child.stderr || child.stdout)
  assert.match(child.stdout, /^BLOCKED EP56 slot=fri/m)
  assert.match(child.stdout, /recording producer ids 必須與 checker mapping exact equality/)
  assert.match(child.stdout, /未接 checker：futureRecordingProducer/)
})

test('hostile mutation：Fri 既有 producer 漂出 recording lane 也必須 fail closed', (t) => {
  const fixture = makeFixture('fri')
  cleanup(t, fixture.root)
  const file = path.join(fixture.root, 'tools', 'episode-types.json')
  const types = JSON.parse(fs.readFileSync(file, 'utf8'))
  types.types.fri.producer_artifacts.find((item) => item.id === 'revealDaily').lane = 'release'
  writeJson(file, types)

  const child = runGate(fixture)
  assert.equal(child.status, 1, child.stderr || child.stdout)
  assert.match(child.stdout, /^BLOCKED EP56 slot=fri/m)
  assert.match(child.stdout, /recording producer ids 必須與 checker mapping exact equality/)
  assert.match(child.stdout, /checker mapping 無對應 recording producer：revealDaily/)
})

test('recording market pack canonical 不得影響錄音判定', (t) => {
  const fixture = makeFixture('wed')
  cleanup(t, fixture.root)
  const file = path.join(fixture.root, 'tools', 'episode-types.json')
  const types = JSON.parse(fs.readFileSync(file, 'utf8'))
  types.types.wed.producer_artifacts.find((item) => item.id === 'recordingMarketPack').canonical_files = ['market-pack.json']
  writeJson(file, types)
  writeJson(path.join(fixture.episodeDir, 'market-pack.json'), { episode: 100 })

  const child = runGate(fixture)
  assert.equal(child.status, 0, child.stderr || child.stdout)
  assert.match(child.stdout, /^READY EP55 slot=wed/m)
})

test('較早的 recording pack 可留作資料，不延後錄音', (t) => {
  const fixture = makeFixture('fri')
  cleanup(t, fixture.root)
  const file = path.join(fixture.episodeDir, 'recording-market-pack.json')
  const pack = JSON.parse(fs.readFileSync(file, 'utf8'))
  pack.fetched_at = '2026-08-27 16:00:00'
  pack.extensions.recording_freshness.price_as_of = '2026-08-27'
  pack.extensions.recording_freshness.institutional_as_of = '2026-08-27'
  writeJson(file, pack)

  const child = runGate(fixture)
  assert.equal(child.status, 0, child.stderr || child.stdout)
  assert.match(child.stdout, /^READY EP56 slot=fri/m)
})

test('壞掉的必要 JSON 必須 BLOCKED', (t) => {
  const fixture = makeFixture('wed')
  cleanup(t, fixture.root)
  fs.writeFileSync(path.join(fixture.episodeDir, 'audience-brief.json'), '{broken\n')

  const child = runGate(fixture)
  assert.equal(child.status, 1, child.stderr || child.stdout)
  assert.match(child.stdout, /audience-brief\.json JSON 解析失敗/)
})

test('release audience checker 紅不得污染錄音 gate', (t) => {
  const fixture = makeFixture('wed')
  cleanup(t, fixture.root)
  fs.writeFileSync(path.join(fixture.root, '.audience-block'), '1\n')

  const child = runGate(fixture)
  assert.equal(child.status, 0, child.stderr || child.stdout)
  assert.match(child.stdout, /^READY EP55 slot=wed/m)
})

test('draft lint 紅必須 BLOCKED', (t) => {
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
  fs.writeFileSync(
    path.join(fixture.episodeDir, 'draft.md'),
    '# EP56 口播稿\n\n## 第二段 · 開獎\n\n內容\n\n## 第三段 · 持倉\n\n內容\n',
  )

  const child = runGate(fixture)
  assert.equal(child.status, 1, child.stderr || child.stdout)
  assert.match(child.stdout, /draft\.md 第1段缺 canonical heading token：大盤週報/)
})

test('週三第二段接受「追蹤清單」heading alias', (t) => {
  const fixture = makeFixture('wed')
  cleanup(t, fixture.root)
  const draft = path.join(fixture.episodeDir, 'draft.md')
  fs.writeFileSync(draft, fs.readFileSync(draft, 'utf8').replace('追蹤名單', '追蹤清單'))

  const child = runGate(fixture)
  assert.equal(child.status, 0, child.stderr || child.stdout)
  assert.match(child.stdout, /^READY EP55 slot=wed/m)
})

test('週三與週五第一段超過900字仍可錄，沒有MUST-SAY標籤也不擋', (t) => {
  for (const slot of ['wed', 'fri']) {
    const fixture = makeFixture(slot)
    cleanup(t, fixture.root)
    const file = path.join(fixture.episodeDir, 'draft.md')
    const draft = fs.readFileSync(file, 'utf8')
    assert.doesNotMatch(draft, /MUST-SAY/u)
    fs.writeFileSync(file, draft.replace('## 第二段', `${'本週的價格與廣度要一起看。'.repeat(200)}\n\n## 第二段`))
    const child = runGate(fixture)
    assert.equal(child.status, 0, child.stderr || child.stdout)
    assert.match(child.stdout, /^READY /m)
  }
})

test('第一段字數只算可見口播，不把 HTML 註解與 fenced notes 算進去', (t) => {
  const fixture = makeFixture('wed')
  cleanup(t, fixture.root)
  fs.writeFileSync(
    path.join(fixture.episodeDir, 'draft.md'),
    `# EP55 口播稿\n\n## 第一段 · 大盤週報\n這份盤勢截至 8月25日，不含今天這個播出日。本週族群榜交代市場答案與驗證點。\n<!-- ${'內部來源註解'.repeat(200)} -->\n\`\`\`json\n${'內部資料'.repeat(300)}\n\`\`\`\n\n## 第二段 · 追蹤清單\n每週對帳單先回收固定追蹤池。\n<!-- script-focus:topic=episode-focus role=main-thesis -->\n內容焦點要先講出下一個驗證點。\n\n## 第三段 · 持倉\n內容\n`,
  )

  const child = runGate(fixture)
  assert.equal(child.status, 0, child.stderr || child.stdout)
  assert.match(child.stdout, /^READY EP55 slot=wed/m)
})

test('舊集長第一段不回溯新增篇幅限制', (t) => {
  const fixture = makeFixture('wed', 49)
  cleanup(t, fixture.root)
  fs.writeFileSync(
    path.join(fixture.episodeDir, 'draft.md'),
    `# EP49 口播稿\n\n## 第一段 · 大盤週報\n${'市場劇本不是數據流水帳。'.repeat(100)}\n\n## 第二段 · 追蹤清單\n內容\n\n## 第三段 · 持倉\n內容\n`,
  )

  const child = runGate(fixture)
  assert.equal(child.status, 0, child.stderr || child.stdout)
  assert.match(child.stdout, /^READY EP49 slot=wed/m)
})

// 以下四支是 heading 假綠的 regression。舊版 draft.indexOf(token) 讓正文、
// 第一段自己的標題、子標題與註解掉的標題都能當段落切點，市場段落資料檢查會讀錯範圍；取消時間上限後仍守住真實邊界。
test('正文先提到後段 token，不得被當成段落切點', (t) => {
  const fixture = makeFixture('wed')
  cleanup(t, fixture.root)
  fs.writeFileSync(
    path.join(fixture.episodeDir, 'draft.md'),
    '# EP55 口播稿\n\n## 第一段 · 大盤週報\n\n追蹤名單那段等一下講，持倉放到最後。\n'
      + `${'市場劇本不是數據流水帳。'.repeat(100)}\n\n## 第二段 · 追蹤名單\n內容\n\n## 第三段 · 持倉\n內容\n`,
  )

  const child = runGate(fixture)
  assert.equal(child.status, 1, child.stderr || child.stdout)
  const types = JSON.parse(fs.readFileSync(TYPE_SOURCE, 'utf8')).types
  const registry = JSON.parse(fs.readFileSync(path.join(fixture.root, 'episode-registry.json')))
  const speech = firstSegmentVisibleText({ type: types[registry.episodes[fixture.episodeArg].slot_type] }, fixture.episodeDir)
  assert.equal((speech.match(/市場劇本不是數據流水帳。/gu) ?? []).length, 100)
  assert.doesNotMatch(speech, /^## 第二段/m)
})

test('第一個 heading 自己含後段 token，第一段不得被切成 0 字（EP48 形態）', (t) => {
  const fixture = makeFixture('fri')
  cleanup(t, fixture.root)
  fs.writeFileSync(
    path.join(fixture.episodeDir, 'draft.md'),
    '# EP56 口播稿\n\n## 第一段 · 大盤週報＋上週四件事開獎＋下週雷達\n\n'
      + `${'市場劇本不是數據流水帳。'.repeat(100)}\n\n## 第二段 · 開獎\n內容\n\n## 第三段 · 持倉\n內容\n`,
  )

  const child = runGate(fixture)
  assert.equal(child.status, 1, child.stderr || child.stdout)
  const types = JSON.parse(fs.readFileSync(TYPE_SOURCE, 'utf8')).types
  const registry = JSON.parse(fs.readFileSync(path.join(fixture.root, 'episode-registry.json')))
  const speech = firstSegmentVisibleText({ type: types[registry.episodes[fixture.episodeArg].slot_type] }, fixture.episodeDir)
  assert.equal((speech.match(/市場劇本不是數據流水帳。/gu) ?? []).length, 100)
  assert.doesNotMatch(speech, /^## 第二段/m)
})

test('第一段底下的子標題含後段 token，不得結束母段', (t) => {
  const fixture = makeFixture('fri')
  cleanup(t, fixture.root)
  fs.writeFileSync(
    path.join(fixture.episodeDir, 'draft.md'),
    '# EP56 口播稿\n\n## 第一段 · 大盤週報\n\n'
      + `${'市場劇本不是數據流水帳。'.repeat(50)}\n\n### 上禮拜我盯的四件事，開獎\n\n`
      + `${'市場劇本不是數據流水帳。'.repeat(50)}\n\n## 第二段 · 開獎\n內容\n\n## 第三段 · 持倉\n內容\n`,
  )

  const child = runGate(fixture)
  assert.equal(child.status, 1, child.stderr || child.stdout)
  const types = JSON.parse(fs.readFileSync(TYPE_SOURCE, 'utf8')).types
  const registry = JSON.parse(fs.readFileSync(path.join(fixture.root, 'episode-registry.json')))
  const speech = firstSegmentVisibleText({ type: types[registry.episodes[fixture.episodeArg].slot_type] }, fixture.episodeDir)
  assert.equal((speech.match(/市場劇本不是數據流水帳。/gu) ?? []).length, 100)
  assert.doesNotMatch(speech, /^## 第二段/m)
})

test('三段 token 只出現在正文，不算 canonical heading', (t) => {
  const fixture = makeFixture('fri')
  cleanup(t, fixture.root)
  fs.writeFileSync(
    path.join(fixture.episodeDir, 'draft.md'),
    '# EP56 口播稿\n\n這集先講大盤週報，再講開獎，最後講持倉。\n',
  )

  const child = runGate(fixture)
  assert.equal(child.status, 1, child.stderr || child.stdout)
  assert.match(child.stdout, /draft\.md 第1段缺 canonical heading token：大盤週報/)
})

test('註解掉與 fenced 的 heading 不是段落切點', (t) => {
  const fixture = makeFixture('wed')
  cleanup(t, fixture.root)
  fs.writeFileSync(
    path.join(fixture.episodeDir, 'draft.md'),
    '# EP55 口播稿\n\n## 第一段 · 大盤週報\n\n<!-- ## 第二段 · 追蹤名單 -->\n'
      + '```markdown\n## 第二段 · 追蹤清單\n```\n'
      + `${'市場劇本不是數據流水帳。'.repeat(100)}\n\n## 第二段 · 追蹤名單\n內容\n\n## 第三段 · 持倉\n內容\n`,
  )

  const child = runGate(fixture)
  assert.equal(child.status, 1, child.stderr || child.stdout)
  const types = JSON.parse(fs.readFileSync(TYPE_SOURCE, 'utf8')).types
  const registry = JSON.parse(fs.readFileSync(path.join(fixture.root, 'episode-registry.json')))
  const speech = firstSegmentVisibleText({ type: types[registry.episodes[fixture.episodeArg].slot_type] }, fixture.episodeDir)
  assert.equal((speech.match(/市場劇本不是數據流水帳。/gu) ?? []).length, 100)
  assert.doesNotMatch(speech, /^## 第二段/m)
})

test('4-backtick fence 不得被較短 triple backtick 關閉而讓假 heading READY', (t) => {
  const fixture = makeFixture('wed')
  cleanup(t, fixture.root)
  fs.writeFileSync(
    path.join(fixture.episodeDir, 'draft.md'),
    [
      '# EP55 口播稿',
      '',
      '## 第一段 · 大盤週報',
      '',
      '````markdown',
      '```',
      '## 第二段 · 追蹤清單',
      '## 第三段 · 持倉',
      '````',
      '',
      '內容',
      '',
    ].join('\n'),
  )

  const child = runGate(fixture)
  assert.equal(child.status, 1, child.stderr || child.stdout)
  assert.match(child.stdout, /draft\.md 第2段缺 canonical heading token：追蹤名單／追蹤清單/)
})

test('5-backtick fence 不得被較短 4-backtick 關閉而用假 heading 提早切段', (t) => {
  const fixture = makeFixture('wed')
  cleanup(t, fixture.root)
  fs.writeFileSync(
    path.join(fixture.episodeDir, 'draft.md'),
    [
      '# EP55 口播稿',
      '',
      '## 第一段 · 大盤週報',
      '',
      '`````markdown',
      '````',
      '## 第二段 · 追蹤清單',
      '## 第三段 · 持倉',
      '`````',
      `${'市場劇本不是數據流水帳。'.repeat(100)}`,
      '',
      '## 第二段 · 追蹤名單',
      '內容',
      '',
      '## 第三段 · 持倉',
      '內容',
      '',
    ].join('\n'),
  )

  const child = runGate(fixture)
  assert.equal(child.status, 1, child.stderr || child.stdout)
  const types = JSON.parse(fs.readFileSync(TYPE_SOURCE, 'utf8')).types
  const registry = JSON.parse(fs.readFileSync(path.join(fixture.root, 'episode-registry.json')))
  const speech = firstSegmentVisibleText({ type: types[registry.episodes[fixture.episodeArg].slot_type] }, fixture.episodeDir)
  assert.equal((speech.match(/市場劇本不是數據流水帳。/gu) ?? []).length, 100)
  assert.doesNotMatch(speech, /^## 第二段/m)
})

test('tilde fence 不得被較短 tilde fence 關閉而讓假 heading READY', (t) => {
  const fixture = makeFixture('fri')
  cleanup(t, fixture.root)
  fs.writeFileSync(
    path.join(fixture.episodeDir, 'draft.md'),
    [
      '# EP56 口播稿',
      '',
      '## 第一段 · 大盤週報',
      '',
      '~~~~~markdown',
      '~~~~',
      '## 第二段 · 開獎',
      '## 第三段 · 持倉',
      '~~~~~',
      '',
      '內容',
      '',
    ].join('\n'),
  )

  const child = runGate(fixture)
  assert.equal(child.status, 1, child.stderr || child.stdout)
  assert.match(child.stdout, /draft\.md 第2段缺 canonical heading token：開獎/)
})
