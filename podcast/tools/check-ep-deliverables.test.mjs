#!/usr/bin/env node
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import test, { after } from 'node:test'

import { buildManifest, loadEpisodeContract } from './lib/episode-contract.mjs'

const toolsDir = path.dirname(fileURLToPath(import.meta.url))
const checker = path.join(toolsDir, 'check-ep-deliverables.mjs')
const podcastDir = path.dirname(toolsDir)
const scratch = mkdtempSync(path.join(tmpdir(), 'ep-deliverables-test-'))

after(() => rmSync(scratch, { recursive: true, force: true }))

// Valid 1x1 PNG. The checker must reject a text file merely renamed to .png/.jpg.
const SMALL_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
)
const cardPng = (label) =>
  Buffer.concat([SMALL_PNG, Buffer.alloc(12 * 1024), Buffer.from(label, 'utf8')])
const cardJpeg = (label) =>
  Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(12 * 1024), Buffer.from(label, 'utf8')])

function episodeToken(n) {
  return `EP${n}`
}

function write(relativeDir, relativeFile, value) {
  const target = path.join(relativeDir, relativeFile)
  mkdirSync(path.dirname(target), { recursive: true })
  writeFileSync(target, value)
  return target
}

function draftFor(n, slot) {
  const nextDay = slot === 'wed' ? '五' : '三'
  const nextPrefix = slot === 'fri' ? '下' : ''
  // 第二段標題要對得上該集型的 segment_contract——fixture 是「合法的一集」，
  // 不能用通用標題繞過主題契約。
  const secondSegment = slot === 'fri' ? '開獎與下週趨勢' : '追蹤名單與專題'
  // EP55 起固定招呼語是「大家好」（各位好已列拒用詞），EP54 與更早仍用「各位好」。
  const greeting = n >= 55 ? '大家好' : '各位好'
  return `# ${episodeToken(n)} · 第一段 大盤週報

${greeting}，歡迎收聽韭菜之聲，我是奎叔。

## 🎬 短影片 #1｜標題「第一支」｜約 60 秒｜
第一段內容至少二十個字，確保短影音不是只有起訖標記的空氣段落。
## 這裡結束

# ${episodeToken(n)} · 第二段 ${secondSegment}

## 🎬 短影片 #2｜標題「第二支」｜約 60 秒｜
第二段內容至少二十個字，確保短影音不是只有起訖標記的空氣段落。
## 這裡結束（收尾字卡：第二支）

# ${episodeToken(n)} · 第三段 持倉動作

第三段內容。研究分享，非投資建議。

韭菜之聲，祝大家買進就漲停，賣出就跌停。我是奎叔，${nextPrefix}星期${nextDay}見。
`
}

function titleFor(n) {
  return `# ${episodeToken(n)} 標題與上架文案

## 推薦標題

這是一個超過十個字的本集推薦標題

## 節目描述

觀念分享、非投資建議、不報明牌。

用散戶視角，與大戶座談。
`
}

function createEpisode(n, slot) {
  const epDir = path.join(scratch, `ep${n}`)
  mkdirSync(epDir, { recursive: true })

  const artifacts = {
    draft: 'copy/show-script.md',
    title_and_description: 'copy/upload-copy.md',
    research: 'notes/evidence.md',
    rundown: 'notes/run-of-show.md',
  }

  write(epDir, artifacts.draft, draftFor(n, slot))
  write(epDir, artifacts.title_and_description, titleFor(n))
  write(
    epDir,
    artifacts.research,
    `# ${episodeToken(n)} research\n\n${'研究證據與來源內容。'.repeat(20)}\n`
  )
  write(
    epDir,
    artifacts.rundown,
    `# ${episodeToken(n)} rundown\n\n${'段落流程與時間配置。'.repeat(20)}\n`
  )

  if (slot === 'wed') {
    artifacts.weekly_scorecard = 'cards/scorecard.png'
    artifacts.sector_board = 'cards/sector.png'
    write(epDir, artifacts.weekly_scorecard, cardPng(artifacts.weekly_scorecard))
    write(epDir, artifacts.sector_board, cardPng(artifacts.sector_board))
  } else {
    artifacts.biaotai_scan = 'data/scan.json'
    artifacts.frozen_calls = 'data/calls.json'
    artifacts.friday_carousel = {
      cover: 'cards/01.png',
      reveal: 'cards/02.png',
      matrix: 'cards/03.png',
      ranking: 'cards/04.png',
    }
    write(
      epDir,
      artifacts.biaotai_scan,
      `${JSON.stringify({ metadata: { episode: n }, main_ranking: [{ stock_id: '2330' }] }, null, 2)}\n`
    )
    write(
      epDir,
      artifacts.frozen_calls,
      `${JSON.stringify({ episode: episodeToken(n), groups: ['測試族群'], calls: [{ group: '測試族群' }] }, null, 2)}\n`
    )
    Object.values(artifacts.friday_carousel).forEach((file) => write(epDir, file, cardPng(file)))
  }

  const template = JSON.parse(
    readFileSync(path.join(toolsDir, `ep-deliverables.${slot}.template.json`), 'utf8'),
  )
  const manifest = {
    schema_version: 1,
    episode: n,
    slot,
    artifacts,
    segment_contract: structuredClone(template.segment_contract),
  }
  write(epDir, 'deliverables.json', `${JSON.stringify(manifest, null, 2)}\n`)
  return { epDir, manifest }
}

function saveManifest(epDir, manifest) {
  write(epDir, 'deliverables.json', `${JSON.stringify(manifest, null, 2)}\n`)
}

test('EP55 免責只留描述：真交付 checker 接受口播零次、拒絕口播有或描述缺', () => {
  const { epDir, manifest } = createEpisode(55, 'wed')
  const draft = draftFor(55, 'wed').replace('研究分享，非投資建議。', '')
  write(epDir, manifest.artifacts.draft, draft)
  const valid = run(epDir, 'wed')
  // 此 fixture 沒有完整 EP55 市場與圖卡；只對實際 consumer 的兩個文案責任作判定。
  assert.match(valid.all, /✓ draft 口播無免責聲明/u)
  assert.match(valid.all, /✓ title-and-description 結構齊/u)
  assert.doesNotMatch(valid.all, /✗.*免責/u)
  write(epDir, manifest.artifacts.draft, draft + '\n非投資建議。\n')
  const spoken = run(epDir, 'wed')
  assert.equal(spoken.status, 1)
  assert.match(spoken.all, /✗ draft 口播不放免責聲明/u)
  write(epDir, manifest.artifacts.draft, draft)
  write(epDir, manifest.artifacts.title_and_description, titleFor(55).replace('非投資建議', ''))
  const missingDescription = run(epDir, 'wed')
  assert.equal(missingDescription.status, 1)
  assert.match(missingDescription.all, /✗ title 檔免責.*實為 0/u)
})

test('EP55 固定開場詞正負：大家好過，各位好被結構 gate 擋（各位好已是拒用詞）', () => {
  const { epDir, manifest } = createEpisode(55, 'wed')
  const positive = run(epDir, 'wed')
  assert.match(positive.all, /✓ draft 固定開場詞/u)
  assert.doesNotMatch(positive.all, /✗ draft 缺固定開場詞/u)

  const rejected = draftFor(55, 'wed').replace(
    '大家好，歡迎收聽韭菜之聲，我是奎叔。',
    '各位好，歡迎收聽韭菜之聲，我是奎叔。'
  )
  write(epDir, manifest.artifacts.draft, rejected)
  const negative = run(epDir, 'wed')
  assert.equal(negative.status, 1)
  assert.match(negative.all, /✗ draft 缺固定開場詞（須為「大家好，歡迎收聽韭菜之聲，我是奎叔。」）/u)
})

test('EP54 固定開場詞維持各位好，不因 EP55 新規則回改舊稿：各位好過，大家好被擋', () => {
  const { epDir, manifest } = createEpisode(54, 'wed')
  const positive = run(epDir, 'wed')
  assert.match(positive.all, /✓ draft 固定開場詞/u)
  assert.doesNotMatch(positive.all, /✗ draft 缺固定開場詞/u)

  const rejected = draftFor(54, 'wed').replace(
    '各位好，歡迎收聽韭菜之聲，我是奎叔。',
    '大家好，歡迎收聽韭菜之聲，我是奎叔。'
  )
  write(epDir, manifest.artifacts.draft, rejected)
  const negative = run(epDir, 'wed')
  assert.equal(negative.status, 1)
  assert.match(negative.all, /✗ draft 缺固定開場詞（須為「各位好，歡迎收聽韭菜之聲，我是奎叔。」）/u)
})

function createCanonicalEp51Wed() {
  const { epDir } = createEpisode(51, 'wed')
  const contract = loadEpisodeContract({ podcastDir, episodeArg: 'ep51' })
  const manifest = buildManifest(contract)
  manifest.artifacts.weekly_scorecard = '每週對帳單/EP51-每週對帳單-2026-09-01.jpg'
  manifest.artifacts.sector_board = '本週族群榜/EP51-本週族群榜-2026-09-02.jpg'

  write(epDir, manifest.artifacts.draft, draftFor(51, 'wed'))
  write(epDir, manifest.artifacts.title_and_description, titleFor(51))
  write(epDir, manifest.artifacts.research, `# EP51 research\n\n${'研究證據與來源內容。'.repeat(20)}\n`)
  write(epDir, manifest.artifacts.rundown, `# EP51 rundown\n\n${'段落流程與時間配置。'.repeat(20)}\n`)
  write(epDir, manifest.artifacts.market_pack, '{}\n')
  write(epDir, manifest.artifacts.weekly_scorecard, cardJpeg('weekly-scorecard'))
  write(epDir, manifest.artifacts.sector_board, cardJpeg('sector-board'))
  write(epDir, 'weekly-scorecard-2026-09-01-data.json', `${JSON.stringify({
    episode: 'EP51', window: { end: '2026-09-01' },
  })}\n`)
  write(epDir, 'sector-board.json', `${JSON.stringify({
    episode: 51, window: { as_of: '2026-09-02' },
  })}\n`)
  saveManifest(epDir, manifest)
  return { epDir, manifest }
}

function run(epDir, slot, ...extra) {
  const result = spawnSync(process.execPath, [checker, epDir, '--slot', slot, ...extra], {
    encoding: 'utf8',
  })
  return { ...result, all: `${result.stdout}${result.stderr}` }
}

function expectPass(result) {
  assert.equal(result.status, 0, result.all)
  assert.match(result.all, /PASS/)
}

function expectFail(result, pattern) {
  assert.equal(result.status, 1, result.all)
  assert.match(result.all, pattern)
}

test('real EP39 wed remains PASS in legacy mode', () => {
  expectPass(run(path.join(podcastDir, 'ep39'), 'wed'))
})

test('EP40 fri manifest accepts nested arbitrary filenames and needs no weekly scorecard', () => {
  const { epDir } = createEpisode(40, 'fri')
  expectPass(run(epDir, 'fri'))
})

test('public card manifest cannot hide an image under sources evidence directory', () => {
  const { epDir, manifest } = createEpisode(40, 'fri')
  const hidden = 'cards/sources/01.png'
  write(epDir, hidden, cardPng(hidden))
  manifest.artifacts.friday_carousel.cover = hidden
  saveManifest(epDir, manifest)
  expectFail(run(epDir, 'fri'), /公開圖卡不得放在 sources 原始證據目錄/u)
})

test('EP40+ cannot evade the manifest trigger', () => {
  const { epDir } = createEpisode(40, 'fri')
  rmSync(path.join(epDir, 'deliverables.json'))
  expectFail(run(epDir, 'fri'), /deliverables\.json.*EP40|EP40.*deliverables\.json/)
})

test('episode parity prevents --slot downgrade from skipping friday artifacts', () => {
  const { epDir } = createEpisode(40, 'fri')
  expectFail(run(epDir, 'wed'), /EP40.*fri|slot.*fri/)
})

test('changing both CLI and manifest slot still needs an explicit schedule exception', () => {
  const { epDir, manifest } = createEpisode(40, 'fri')
  manifest.slot = 'wed'
  saveManifest(epDir, manifest)
  expectFail(run(epDir, 'wed'), /exception|正常奇偶節奏/)
})

test('a fully documented schedule exception may deviate from odd-even cadence', () => {
  const { epDir, manifest } = createEpisode(42, 'wed')
  manifest.exception = {
    reason: '連假改期',
    original_slot: 'fri',
    replaces: '本週週五時段',
    counts_as_episode: true,
    next_normal_slot: 'wed',
  }
  saveManifest(epDir, manifest)
  expectPass(run(epDir, 'wed'))
})

test('manifest episode and slot must agree with directory and CLI', () => {
  const { epDir, manifest } = createEpisode(40, 'fri')
  manifest.episode = 41
  manifest.slot = 'wed'
  saveManifest(epDir, manifest)
  const result = run(epDir, 'fri')
  expectFail(result, /episode.*40|slot.*fri/)
})

test('friday carousel requires cover, reveal, matrix, and ranking roles', () => {
  const { epDir, manifest } = createEpisode(40, 'fri')
  delete manifest.artifacts.friday_carousel.reveal
  saveManifest(epDir, manifest)
  expectFail(run(epDir, 'fri'), /reveal|開獎/)
})

test('one image cannot impersonate all four friday cards', () => {
  const { epDir, manifest } = createEpisode(40, 'fri')
  const one = manifest.artifacts.friday_carousel.cover
  Object.keys(manifest.artifacts.friday_carousel).forEach((role) => {
    manifest.artifacts.friday_carousel[role] = one
  })
  saveManifest(epDir, manifest)
  expectFail(run(epDir, 'fri'), /重複|distinct|同一/)
})

test('copying identical image bytes under different filenames still fails', () => {
  const { epDir, manifest } = createEpisode(40, 'fri')
  const cover = readFileSync(path.join(epDir, manifest.artifacts.friday_carousel.cover))
  write(epDir, manifest.artifacts.friday_carousel.reveal, cover)
  expectFail(run(epDir, 'fri'), /內容完全相同|複製同卡/)
})

test('json artifacts must parse and identify the same episode', () => {
  const { epDir, manifest } = createEpisode(40, 'fri')
  write(epDir, manifest.artifacts.biaotai_scan, '{not-json')
  expectFail(run(epDir, 'fri'), /biaotai|JSON/)

  write(
    epDir,
    manifest.artifacts.biaotai_scan,
    `${JSON.stringify({ metadata: { episode: 39 }, main_ranking: [{}] })}\n`
  )
  expectFail(run(epDir, 'fri'), /biaotai.*EP40|episode.*40/)
})

test('empty or disguised images do not satisfy a card role', () => {
  const { epDir, manifest } = createEpisode(40, 'fri')
  write(epDir, manifest.artifacts.friday_carousel.cover, 'not an image')
  expectFail(run(epDir, 'fri'), /image|圖片|PNG|JPEG/)
})

test('a tiny but valid PNG is still a placeholder, not a card', () => {
  const { epDir, manifest } = createEpisode(40, 'fri')
  write(epDir, manifest.artifacts.friday_carousel.cover, SMALL_PNG)
  expectFail(run(epDir, 'fri'), /10KB|placeholder/)
})

test('manifest paths cannot escape the episode directory', () => {
  const { epDir, manifest } = createEpisode(40, 'fri')
  const outside = path.join(scratch, 'outside.md')
  writeFileSync(outside, draftFor(40, 'fri'))
  manifest.artifacts.draft = '../outside.md'
  saveManifest(epDir, manifest)
  expectFail(run(epDir, 'fri'), /目錄外|escape|相對路徑/)
})

test('commented tokens, duplicate clip numbers, and out-of-order ends cannot fake draft structure', () => {
  const { epDir, manifest } = createEpisode(40, 'fri')
  const badDraft = `# EP40 · 第一段\n各位好，歡迎收聽韭菜之聲，我是奎叔。\n<!-- 非投資建議 -->\n## 這裡結束\n## 🎬 短影片 #1｜標題「一」｜約 60 秒｜\n內容\n## 🎬 短影片 #1｜標題「二」｜約 60 秒｜\n內容\n## 這裡結束\n# EP40 · 第二段\n內容\n# EP40 · 第三段\n內容\n韭菜之聲，祝大家買進就漲停，賣出就跌停。我是奎叔，下星期三見。\n`
  write(epDir, manifest.artifacts.draft, badDraft)
  const result = run(epDir, 'fri')
  expectFail(result, /免責|短影音|起訖|編號/)
})

test('frontmatter cannot supply the spoken disclaimer', () => {
  const { epDir, manifest } = createEpisode(40, 'fri')
  const original = readFileSync(path.join(epDir, manifest.artifacts.draft), 'utf8')
  const withoutSpokenDisclaimer = original.replace(
    '第三段內容。研究分享，非投資建議。',
    '第三段內容。研究分享。'
  )
  write(epDir, manifest.artifacts.draft, `---\nnote: 非投資建議\n---\n${withoutSpokenDisclaimer}`)
  expectFail(run(epDir, 'fri'), /免責.*0|實為 0/)
})

test('short-video markers with no substantive content fail', () => {
  const { epDir, manifest } = createEpisode(40, 'fri')
  const original = readFileSync(path.join(epDir, manifest.artifacts.draft), 'utf8')
  const emptyClips = original
    .replace('第一段內容至少二十個字，確保短影音不是只有起訖標記的空氣段落。', '')
    .replace('第二段內容至少二十個字，確保短影音不是只有起訖標記的空氣段落。', '')
  write(epDir, manifest.artifacts.draft, emptyClips)
  expectFail(run(epDir, 'fri'), /20 個|過短/)
})

test('the fixed outro must be the final public line and point to the next slot', () => {
  const { epDir, manifest } = createEpisode(40, 'fri')
  const original = readFileSync(path.join(epDir, manifest.artifacts.draft), 'utf8')
  write(
    epDir,
    manifest.artifacts.draft,
    original.replace('下星期三見。', '星期五見。\n\n這行在收尾後面，不該通過。')
  )
  expectFail(run(epDir, 'fri'), /收尾|星期三/)
})

test('EP55+ accepts owner 下禮拜 form but still rejects wrong next weekday', () => {
  for (const [episode, slot, nextDay, wrongDay] of [[55, 'wed', '五', '三'], [56, 'fri', '三', '五']]) {
    const { epDir, manifest } = createEpisode(episode, slot)
    const original = readFileSync(path.join(epDir, manifest.artifacts.draft), 'utf8')
    const revised = original.replace(/(?:下)?星期[三五]見。/u, `下禮拜${nextDay}見。`)
    write(epDir, manifest.artifacts.draft, revised)
    const good = run(epDir, slot)
    assert.match(good.stdout, /固定收尾詞與下集星期正確/u)
    write(epDir, manifest.artifacts.draft, revised.replace(`下禮拜${nextDay}見。`, `下禮拜${wrongDay}見。`))
    expectFail(run(epDir, slot), /固定收尾/u)
  }
  const { epDir, manifest } = createEpisode(54, 'fri')
  const old = readFileSync(path.join(epDir, manifest.artifacts.draft), 'utf8')
  write(epDir, manifest.artifacts.draft, old.replace('下星期三見。', '下禮拜三見。'))
  expectFail(run(epDir, 'fri'), /固定收尾/u)
})

test('the only disclaimer must sit immediately before the fixed outro', () => {
  const { epDir, manifest } = createEpisode(40, 'fri')
  const original = readFileSync(path.join(epDir, manifest.artifacts.draft), 'utf8')
  const moved = original
    .replace(
      '各位好，歡迎收聽韭菜之聲，我是奎叔。',
      '各位好，歡迎收聽韭菜之聲，我是奎叔。\n非投資建議。'
    )
    .replace('第三段內容。研究分享，非投資建議。', '第三段內容。研究分享。')
  write(epDir, manifest.artifacts.draft, moved)
  expectFail(run(epDir, 'fri'), /免責.*收尾|唯一免責/)
})

test('three segments are hard structure, not optional prose', () => {
  const { epDir, manifest } = createEpisode(40, 'fri')
  const original = readFileSync(path.join(epDir, manifest.artifacts.draft), 'utf8')
  write(epDir, manifest.artifacts.draft, original.replace('# EP40 · 第二段 開獎與下週趨勢', '# 中間主題'))
  expectFail(run(epDir, 'fri'), /三段|第二段/)
})

test('TODO research and an empty recommended-title section fail', () => {
  const { epDir, manifest } = createEpisode(40, 'fri')
  write(epDir, manifest.artifacts.research, '# EP40 research\n\nTODO\n')
  write(
    epDir,
    manifest.artifacts.title_and_description,
    '# EP40 標題與上架文案\n\n## 推薦標題\n\n## 節目描述\n\n非投資建議\n\n用散戶視角，與大戶座談。\n'
  )
  expectFail(run(epDir, 'fri'), /不足 100|實際標題/)
})

test('friday disclaimer rule is still exactly once', () => {
  const { epDir, manifest } = createEpisode(40, 'fri')
  const original = readFileSync(path.join(epDir, manifest.artifacts.draft), 'utf8')
  write(
    epDir,
    manifest.artifacts.draft,
    original.replace(
      '第一段內容至少二十個字，確保短影音不是只有起訖標記的空氣段落。',
      '第一段內容至少二十個字，確保短影音不是只有起訖標記的空氣段落。非投資建議。'
    )
  )
  expectFail(run(epDir, 'fri'), /免責.*2|實為 2/)
})

test('semantic trash remains outside this structure gate and PASS says so explicitly', () => {
  const { epDir, manifest } = createEpisode(40, 'fri')
  const original = readFileSync(path.join(epDir, manifest.artifacts.draft), 'utf8')
  write(
    epDir,
    manifest.artifacts.draft,
    original.replace(
      '第一段內容至少二十個字，確保短影音不是只有起訖標記的空氣段落。',
      '本週領軍都不在我們池子裡。比喻只是把舊世界換同義字，語意仍然很爛。'
    )
  )
  const result = run(epDir, 'fri')
  expectPass(result)
  assert.match(result.all, /不涵蓋語意|語意.*handoff-gate/)
})

test('EP41 wed manifest uses role paths and does not require friday-only data', () => {
  const { epDir } = createEpisode(41, 'wed')
  expectPass(run(epDir, 'wed'))
})

test('EP41 wed release gate 接受 canonical「追蹤清單」heading alias', () => {
  const { epDir, manifest } = createEpisode(41, 'wed')
  write(epDir, manifest.artifacts.draft, draftFor(41, 'wed').replace('追蹤名單', '追蹤清單'))
  expectPass(run(epDir, 'wed'))
})

test('legacy segment_contract 漂離 canonical episode type 必須 fail closed', () => {
  const { epDir, manifest } = createEpisode(41, 'wed')
  manifest.segment_contract[1].must_include = ['追蹤名單']
  saveManifest(epDir, manifest)
  expectFail(run(epDir, 'wed'), /segment_contract.*canonical episode type 漂移/su)
})

test('EP50+ deliverables checker 實際消費 current manifest contract', () => {
  const { epDir } = createEpisode(50, 'fri')
  const contract = loadEpisodeContract({ podcastDir, episodeArg: 'ep50' })
  const manifest = buildManifest(contract)

  write(epDir, manifest.artifacts.draft, draftFor(50, 'fri'))
  write(epDir, manifest.artifacts.title_and_description, titleFor(50))
  write(epDir, manifest.artifacts.research, `# EP50 research\n\n${'研究證據與來源內容。'.repeat(20)}\n`)
  write(epDir, manifest.artifacts.rundown, `# EP50 rundown\n\n${'段落流程與時間配置。'.repeat(20)}\n`)
  write(
    epDir,
    manifest.artifacts.biaotai_scan,
    `${JSON.stringify({ metadata: { episode: 50 }, main_ranking: [{ stock_id: '2330' }] }, null, 2)}\n`,
  )
  write(
    epDir,
    manifest.artifacts.frozen_calls,
    `${JSON.stringify({ episode: 'EP50', groups: ['測試族群'], calls: [{ group: '測試族群' }] }, null, 2)}\n`,
  )
  Object.values(manifest.artifacts.friday_carousel).forEach((file) => {
    write(epDir, file, cardPng(file))
  })
  saveManifest(epDir, manifest)
  expectPass(run(epDir, 'fri'))

  manifest.contract_ref.type_sha256 = '0'.repeat(64)
  saveManifest(epDir, manifest)
  expectFail(run(epDir, 'fri'), /contract_ref\.type_sha256.*漂移/)
})

test('EP51 dated card descriptors 綁 canonical window；錯日期與 fallback 名稱都 fail closed', () => {
  const { epDir, manifest } = createCanonicalEp51Wed()
  expectPass(run(epDir, 'wed'))

  manifest.artifacts.weekly_scorecard = '每週對帳單/EP51-每週對帳單-2026-09-02.jpg'
  write(epDir, manifest.artifacts.weekly_scorecard, cardJpeg('wrong-weekly-date'))
  write(epDir, 'weekly-scorecard-2026-09-02-data.json', `${JSON.stringify({
    episode: 'EP51', window: { end: '2026-09-01' },
  })}\n`)
  saveManifest(epDir, manifest)
  expectFail(run(epDir, 'wed'), /檔名日期 2026-09-02.*window\.end.*2026-09-01/su)

  manifest.artifacts.weekly_scorecard = '每週對帳單/EP51-每週對帳單-2026-09-01.jpg'
  manifest.artifacts.sector_board = '本週族群榜/EP51-本週個股強弱榜-2026-09-02.jpg'
  write(epDir, manifest.artifacts.sector_board, cardJpeg('fallback-sector-name'))
  saveManifest(epDir, manifest)
  expectFail(run(epDir, 'wed'), /sector_board.*canonical static descriptor 漂移/su)

  manifest.artifacts.sector_board = 'EP51-本週族群榜-2026-09-02.jpg'
  write(epDir, manifest.artifacts.sector_board, cardJpeg('root-sector-card'))
  saveManifest(epDir, manifest)
  expectFail(run(epDir, 'wed'), /sector_board.*canonical static descriptor 漂移/su)

  manifest.artifacts.sector_board = '本週族群榜/EP51-本週族群榜-2026-09-02.jpg'
  write(epDir, 'sector-board.json', `${JSON.stringify({
    episode: 51, window: { as_of: '2026-09-01' },
  })}\n`)
  saveManifest(epDir, manifest)
  expectFail(run(epDir, 'wed'), /檔名日期 2026-09-02.*window\.as_of.*2026-09-01/su)
})
