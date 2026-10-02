import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

import { seasonWeeks, writeSeason } from './testlib/industry-season-fixture.mjs'
import { checkSelfReviewOutput, checkWritingOutput } from './check-cowork-staged.mjs'
import {
  COWORK_SELF_REVIEW_FIRST_EPISODE,
  COWORK_SELF_REVIEW_SCHEMA_VERSION,
  validateCoworkSelfReview,
} from './lib/cowork-editorial-review.mjs'

const BUILDER = path.join(import.meta.dirname, 'build-cowork-brief.mjs')
const STAGED_CHECKER = path.join(import.meta.dirname, 'check-cowork-staged.mjs')
const TRACKING_SYNC = path.join(import.meta.dirname, 'sync-tracking-universe.mjs')
const EPISODE_TYPES = path.join(import.meta.dirname, 'episode-types.json')

function writeText(file, value = 'fixture') {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, `${value}\n`)
}

function writeJson(file, value) {
  writeText(file, JSON.stringify(value, null, 2))
}

function sha256File(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}

function sourceReceipt(root, relative, value) {
  const file = path.join(root, ...relative.split('/'))
  if (typeof value === 'string') writeText(file, value)
  else writeJson(file, value)
  return { path: relative, sha256: sha256File(file) }
}

function writeEditorialIntake(root) {
  const sourceRoot = 'ep51/editorial-intake-sources/preclose'
  const sources = {
    market: sourceReceipt(root, `${sourceRoot}/market-pack.provisional.json`, { as_of: '2026-09-08' }),
    sector: sourceReceipt(root, `${sourceRoot}/sector-board.preclose.json`, { rows: 1900 }),
    sii: sourceReceipt(root, `${sourceRoot}/mops-conferences-sii-202609.json`, { market: 'sii' }),
    otc: sourceReceipt(root, `${sourceRoot}/mops-conferences-otc-202609.json`, { market: 'otc' }),
    tracking: sourceReceipt(root, `${sourceRoot}/tracking-universe.snapshot.md`, '| 3037 | 欣興 |'),
  }
  writeJson(path.join(root, 'ep51/editorial-intake.preclose.json'), {
    schema_version: 'editorial-intake/preclose-v1',
    episode: 'EP51',
    phase: 'preclose',
    air_date: '2026-09-09(Wed)',
    slot_type: 'wed',
    captured_at: '2026-09-09T09:10:00+08:00',
    market_close_deadline: '2026-09-09T13:30:00+08:00',
    data_cutoff: {
      market_as_of: '2026-09-08(Tue)',
      completed_sessions: ['2026-09-07(Mon)', '2026-09-08(Tue)'],
      close_dependent_fields: ['2026-09-09 closing prices'],
    },
    source_receipts: [
      { id: 'provisional_market_pack', role: 'market_context', ...sources.market },
      { id: 'preclose_sector_board', role: 'full_market_candidate_scan', ...sources.sector },
      { id: 'mops_conferences_1', role: 'investor_conference_roster_and_decks', market: 'sii', ...sources.sii },
      { id: 'mops_conferences_2', role: 'investor_conference_roster_and_decks', market: 'otc', ...sources.otc },
      { id: 'tracking_universe', role: 'standing_watchlist', ...sources.tracking },
    ],
    prior_context: [],
    market_candidates: { top: [], bottom: [], eligible_count: 1900 },
    investor_conferences: [],
    tracking_universe: [{ stock_id: '3037', name: '欣興' }],
    candidate_union: [{ stock_id: '3037', name: '欣興', origins: ['tracking_universe'], snapshot: {} }],
    coverage: {
      twse_ordinary_count: 1100,
      tpex_ordinary_count: 800,
      eligible_market_candidates: 1900,
      ranked_top_count: 0,
      ranked_bottom_count: 0,
      investor_conference_count: 0,
      tracking_stock_count: 1,
      candidate_union_count: 1,
      mops_markets: [],
    },
  })
}

function writePostCloseWitness(root) {
  writeJson(path.join(root, '.tmp/post-close/latest.json'), {
    schema_version: 'post-close-operational-witness/v1',
    run_id: '20260902T070103Z-fixture',
    started_at: '2026-09-09T07:01:03Z',
    updated_at: '2026-09-09T07:03:08Z',
    status: 'RECORDING_DATA_READY_RELEASE_BLOCKED',
    phase: 'release-best-effort',
    exit_code: 0,
    episode: 'auto',
    node_path: '/fixture/node',
    node_version: 'v24.13.1',
    recording_lane_exit_code: 3,
    release_lane_exit_code: 1,
    strategy_evaluation_exit_code: 0,
    message: '錄音資料已就緒；release producer 未完成',
    log_path: '/fixture/post-close.log',
  })
}

function makeFixture(t) {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'cowork-staged-'))
  const root = path.join(temporary, 'docs', 'self-media', 'podcast')
  fs.mkdirSync(path.join(root, 'tools'), { recursive: true })
  t.after(() => fs.rmSync(temporary, { recursive: true, force: true }))
  fs.copyFileSync(EPISODE_TYPES, path.join(root, 'tools', 'episode-types.json'))
  writePostCloseWitness(root)
  writeJson(path.join(root, 'episode-registry.json'), {
    schema_version: 1,
    active_episode: 'ep51',
    episodes: {
      ep50: {
        episode: 50,
        air_date: '2026-09-04',
        weekday: 'fri',
        slot_type: 'fri',
        previous_published_episode: 'ep49',
        status: 'published',
        exception: null,
      },
      ep51: {
        episode: 51,
        air_date: '2026-09-09',
        weekday: 'wed',
        slot_type: 'wed',
        previous_published_episode: 'ep50',
        status: 'in_production',
        exception: null,
      },
    },
  })
  writeText(path.join(root, 'episode-workflow.md'), 'current three segment workflow')
  writeText(path.join(root, 'editorial-method.md'), 'current editorial method')
  writeEditorialIntake(root)
  writeText(path.join(root, 'audience-and-tone.md'), 'audience contract')
  writeText(path.join(root, 'voice-profile-奎叔.md'), 'voice contract')
  writeText(path.join(root, 'ep50/EP50.txt'), 'actual transcript')
  writeJson(path.join(root, 'ep51/market-pack.json'), { episode: 51 })
  writeJson(path.join(root, 'ep51/sector-board.json'), { episode: 51 })
  writeJson(path.join(root, 'ep51/weekly-scorecard-2026-09-08-data.json'), { episode: 51 })
  writeText(path.join(root, 'ep51/holdings-source.md'), 'actual holdings')
  writeJson(path.join(root, 'ep51/audience-brief.json'), { episode: 51 })
  writeText(
    path.join(root, 'data/cowork-daily/2026-09-09.md'),
    '<!-- as_of: 2026-09-09 -->\n\n# 台股盤後分析 2026-09-09（三）\n\ndaily',
  )
  const chain = path.join(root, '產業地圖/data/chains/ai-server.json')
  writeJson(chain, { id: 'ai-server' })
  // 25 週完整課表：staged gate 會先跑 current brief，brief 的消費端跑完整檢查。
  writeJson(path.join(root, '產業地圖/data/overview.json'), { chain_files: ['ai-server.json'] })
  writeSeason(root, {
    companies: [
      { ticker: '2317', name: '鴻海', chains: ['ai-server'], status: 'ready', metrics: { PE: { status: 'ready' }, PB: { status: 'ready' }, PS: { status: 'ready' } } },
      { ticker: '6669', name: '緯穎', chains: ['ai-server'], status: 'corporate-action-basis-unverified', metrics: {} },
    ],
    weeks: seasonWeeks({
      1: {
        episode: 'ep51',
        chain_id: 'ai-server',
        topic_id: 'ai-server',
        topic_label: 'AI 伺服器（1/1）',
        subtitle: '一櫃裡的 board、system、rack',
        purpose: 'first_pass',
        valuation_focus: '2317',
        valuation_scope: ['ai-server'],
        valuation_gap: '緯穎 6669 三尺全停。',
      },
    }),
  })
  writeJson(path.join(root, 'data/industry-map-series-state.json'), {
    schema_version: 'industry-map-series/v1',
    episodes: [{
      episode: 'ep51',
      air_date: '2026-09-09',
      chain_id: 'ai-server',
      purpose: 'first_pass',
      stage: 'prepared',
      chain_ref: {
        role: 'chain',
        path: '產業地圖/data/chains/ai-server.json',
        sha256: sha256File(chain),
      },
    }],
  })
  writeText(
    path.join(temporary, 'docs', 'podcast', 'tracking-universe.md'),
    [
      '---',
      'universe_version: 2026-07-27.002',
      'last_updated: 2026-09-09T15:00:00+08:00',
      `content_hash: ${'a'.repeat(64)}`,
      '---',
      '',
      '# 追蹤清單',
      '',
      '| 代碼 | 名稱 |',
      '| --- | --- |',
      '| 8046 | 南電 |',
    ].join('\n'),
  )
  const synced = spawnSync(process.execPath, [
    TRACKING_SYNC,
    '--write',
    '--podcast-dir', root,
  ], { encoding: 'utf8' })
  assert.equal(synced.status, 0, `${synced.stdout}${synced.stderr}`)
  return {
    root,
    daily: 'data/cowork-daily/2026-09-09.md',
    briefPath: path.join(root, 'ep51/cowork/brief.research.json'),
  }
}

function build(fixture, phase) {
  return spawnSync(process.execPath, [
    BUILDER,
    '--episode', 'ep51',
    '--phase', phase,
    '--daily-analysis', fixture.daily,
    '--write',
    '--podcast-dir', fixture.root,
  ], { encoding: 'utf8' })
}

function check(fixture, phase) {
  return spawnSync(process.execPath, [
    STAGED_CHECKER,
    '--episode', 'ep51',
    '--phase', phase,
    '--check',
    '--podcast-dir', fixture.root,
  ], { encoding: 'utf8' })
}

function researchMarkdown(brief) {
  return [
    '# EP51 Cowork 研究包',
    '',
    ...brief.output_contract.required_sections.flatMap((section) => [
      `## ${section}`,
      '',
      `${section} 的研究內容。`,
      '',
    ]),
  ].join('\n')
}

test('W4：brief-only 可通過，但 staged gate 對缺檔 fail closed；完整 research headings 才 PASS', (t) => {
  const fixture = makeFixture(t)
  const built = build(fixture, 'research')
  assert.equal(built.status, 0, `${built.stdout}${built.stderr}`)

  let child = check(fixture, 'research')
  assert.equal(child.status, 1)
  assert.match(child.stderr, /COWORK_STAGED_BLOCKED staged output 缺檔/u)

  const brief = JSON.parse(fs.readFileSync(fixture.briefPath, 'utf8'))
  writeText(path.join(fixture.root, brief.output_contract.staged_path), researchMarkdown(brief))
  child = check(fixture, 'research')
  assert.equal(child.status, 0, `${child.stdout}${child.stderr}`)
  assert.match(child.stdout, /COWORK_STAGED_PASS ep51 phase=research/u)

  const missing = researchMarkdown(brief).replace(`## ${brief.output_contract.required_sections[0]}`, '## 被偷換的標題')
  writeText(path.join(fixture.root, brief.output_contract.staged_path), missing)
  child = check(fixture, 'research')
  assert.equal(child.status, 1)
  assert.match(child.stderr, /research required section 缺 heading=/u)
})

test('W3：staged gate 在讀交付前先跑 current brief 與 canonical baseline', (t) => {
  const fixture = makeFixture(t)
  assert.equal(build(fixture, 'research').status, 0)
  const brief = JSON.parse(fs.readFileSync(fixture.briefPath, 'utf8'))
  writeText(path.join(fixture.root, brief.output_contract.staged_path), researchMarkdown(brief))
  writeText(path.join(fixture.root, 'ep51/draft.md'), 'Cowork 越權寫 canonical')

  const child = check(fixture, 'research')
  assert.equal(child.status, 1)
  assert.match(child.stderr, /forbidden path baseline 漂移.*ep51\/draft\.md/u)
  assert.doesNotMatch(child.stdout, /COWORK_STAGED_PASS/u)
})

test('writing staged 固定 current 三段 headings，且舊四段任一字串都 BLOCK', (t) => {
  const fixture = makeFixture(t)
  assert.equal(build(fixture, 'research').status, 0)
  const researchBrief = JSON.parse(fs.readFileSync(fixture.briefPath, 'utf8'))
  writeText(path.join(fixture.root, researchBrief.output_contract.staged_path), researchMarkdown(researchBrief))
  assert.equal(check(fixture, 'research').status, 0)
  assert.equal(build(fixture, 'writing').status, 0)

  const writingPath = path.join(fixture.root, 'ep51/cowork/staged/broadcast-script.md')
  writeText(writingPath, [
    '# EP51 廣播稿',
    '## 第一段｜大盤週報',
    '市場。',
    '## 第二段｜追蹤清單',
    '產業。',
    '## 第三段｜持倉',
    '持倉。',
  ].join('\n'))
  let child = check(fixture, 'writing')
  assert.equal(child.status, 0, `${child.stdout}${child.stderr}`)

  writeText(writingPath, [
    '# EP51 廣播稿',
    '## 第一段｜拔韭甚歡',
    '內容。',
    '## 第二段｜凡夫視角',
    '內容。',
    '## 第三段｜狀態回報',
    '內容。',
    '## 下飯結尾',
    '內容。',
  ].join('\n'))
  child = check(fixture, 'writing')
  assert.equal(child.status, 1)
  for (const term of ['拔韭甚歡', '凡夫視角', '狀態回報', '下飯結尾']) {
    assert.match(child.stderr, new RegExp(`obsolete template 字串.*${term}`, 'u'))
  }
  assert.match(child.stderr, /writing 第 1 段缺 current heading/u)
})

test('EP60 Friday staged writing 直接執行共用下週展望錨點檢查', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'friday-outlook-staged-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.mkdirSync(path.join(root, 'tools'), { recursive: true })
  fs.copyFileSync(EPISODE_TYPES, path.join(root, 'tools', 'episode-types.json'))
  writeJson(path.join(root, 'episode-registry.json'), {
    schema_version: 1,
    active_episode: 'ep60',
    episodes: {
      ep59: { episode: 59, air_date: '2026-09-30', weekday: 'wed', slot_type: 'wed', previous_published_episode: 'ep58', status: 'published', exception: null },
      ep60: { episode: 60, air_date: '2026-10-02', weekday: 'fri', slot_type: 'fri', previous_published_episode: 'ep59', status: 'in_production', exception: null },
    },
  })
  const prose = '下個禮拜，沒有一條線贏，新錢先放著。最接近的是電源的嘉晶，它缺的是九月營收；十月九號以前營收有到五億，我再把它排回來。'
  const draft = block => `# EP60 口播稿\n## 第一段｜大盤週報\n市場劇本。\n## 第二段｜開獎\n上週《下週族群風向》結算。\n${block}\n## 第三段｜持倉\n持倉。\n`
  assert.deepEqual(checkWritingOutput(root, { episode: 'ep60' }, draft(`<!-- friday-outlook -->\n${prose}`)), [])
  assert.match(checkWritingOutput(root, { episode: 'ep60' }, draft('下週族群排序見圖卡。')).join('\n'), /下週展望須有 exact 一個獨立成行/u)
  assert.match(checkWritingOutput(root, { episode: 'ep60' }, draft('<!-- friday-outlook -->\n見圖卡。')).join('\n'), /至少 40 字/u)
})

// --- cowork-self-review：EP54 起的整稿自審 gate ---
// 依 docs/self-media/podcast/review/cowork-autonomy-2026-09-09.md 協定：只增當版自審的
// 結構／SHA／anchor 驗證，不判斷內容好不好。EP53 及以前不追溯套用，見上面既有測試
// （皆用 ep51 fixture，episode_number 51 < COWORK_SELF_REVIEW_FIRST_EPISODE，PASS 不變）。

function sha256Text(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex')
}

function baseSelfReviewSources() {
  return {
    research: '# EP54 研究包\n\nABF 三家分歧的完整推論與同業排序。\n',
    script: [
      '# EP54 廣播稿',
      '## 第一段｜大盤週報',
      'ABF 三家為何不同步？答案是南電獲利改善、欣興動能領先、景碩偏弱。',
      '## 第二段｜追蹤清單',
      '內容。',
      '## 第三段｜持倉',
      '內容。',
    ].join('\n'),
    title: '## 推薦標題\nEP.54｜ABF 為何分道\n## 節目描述\n說明。\n',
  }
}

function buildSelfReviewJson(sources, overrides = {}) {
  return {
    schema_version: COWORK_SELF_REVIEW_SCHEMA_VERSION,
    episode: 'ep54',
    reviewed_at: '2026-09-10T08:00:00Z',
    sources: {
      research: { sha256: sha256Text(sources.research) },
      script: { sha256: sha256Text(sources.script) },
      title: { sha256: sha256Text(sources.title) },
    },
    answers: {
      promise: { answer: 'ABF 三家分歧原因', anchor: 'ABF 三家為何不同步？答案是南電獲利改善、欣興動能領先、景碩偏弱。' },
      sequence: { answer: '開場問題到結尾直接回扣，中間單元各自標記', anchor: '## 第二段｜追蹤清單' },
      listener: { answer: '第一次聽也能懂三家角色與比較基準', anchor: '南電獲利改善、欣興動能領先、景碩偏弱' },
      delivery: { answer: '固定單元與時間已交代，可直接錄', anchor: '## 第三段｜持倉' },
    },
    lessons: {
      applied: [{
        case_id: 'ep53-structure-collapse',
        change: '結構性反證後強制重讀全稿，不只補轉場句',
        evidence: '本集開場問題與結尾答案已同段落核對',
      }],
      next_check: '下集驗證：開場承諾是否在結尾前被新主題架空',
    },
    blocking_findings: [],
    ...overrides,
  }
}

function withSelfReview(reviewJson, { tag = 'cowork-self-review', extra = '' } = {}) {
  return `# EP54 Cowork 協作紀錄\n\n${extra}\`\`\`${tag}\n${JSON.stringify(reviewJson, null, 2)}\n\`\`\`\n`
}

test('validateCoworkSelfReview：合法自審 PASS，逐項缺陷各自 BLOCK（純函式，不碰 FS）', () => {
  const now = new Date('2026-09-10T09:00:00Z')
  const sources = baseSelfReviewSources()
  const validReview = buildSelfReviewJson(sources)

  const valid = validateCoworkSelfReview({
    reviewText: withSelfReview(validReview),
    episode: 'ep54',
    sources,
    now,
  })
  assert.equal(valid.ok, true, valid.errors.join('\n'))
  assert.deepEqual(valid.errors, [])

  const noFence = validateCoworkSelfReview({ reviewText: '# 只有標題，沒有自審', episode: 'ep54', sources, now })
  assert.equal(noFence.ok, false)
  assert.match(noFence.errors.join('\n'), /缺唯一.*fenced block/u)

  const wrongTag = validateCoworkSelfReview({
    reviewText: withSelfReview(validReview, { tag: 'json' }),
    episode: 'ep54',
    sources,
    now,
  })
  assert.equal(wrongTag.ok, false, 'exact tag 不符不能算數')
  assert.match(wrongTag.errors.join('\n'), /缺唯一.*fenced block/u)

  const duplicated = validateCoworkSelfReview({
    reviewText: withSelfReview(validReview, { extra: `\`\`\`cowork-self-review\n${JSON.stringify(validReview)}\n\`\`\`\n\n` }),
    episode: 'ep54',
    sources,
    now,
  })
  assert.equal(duplicated.ok, false)
  assert.match(duplicated.errors.join('\n'), /出現 2 個.*須唯一/u)

  const malformedJson = validateCoworkSelfReview({
    reviewText: '```cowork-self-review\n{ not valid json\n```\n',
    episode: 'ep54',
    sources,
    now,
  })
  assert.equal(malformedJson.ok, false)
  assert.match(malformedJson.errors.join('\n'), /JSON 解析失敗/u)

  const wrongSchema = validateCoworkSelfReview({
    reviewText: withSelfReview(buildSelfReviewJson(sources, { schema_version: 'cowork-self-review/0' })),
    episode: 'ep54',
    sources,
    now,
  })
  assert.equal(wrongSchema.ok, false)
  assert.match(wrongSchema.errors.join('\n'), /schema_version 需為/u)

  const wrongEpisode = validateCoworkSelfReview({
    reviewText: withSelfReview(buildSelfReviewJson(sources, { episode: 'ep53' })),
    episode: 'ep54',
    sources,
    now,
  })
  assert.equal(wrongEpisode.ok, false)
  assert.match(wrongEpisode.errors.join('\n'), /episode 不符/u)

  const malformedDate = validateCoworkSelfReview({
    reviewText: withSelfReview(buildSelfReviewJson(sources, { reviewed_at: '2026-09-10' })),
    episode: 'ep54',
    sources,
    now,
  })
  assert.equal(malformedDate.ok, false)
  assert.match(malformedDate.errors.join('\n'), /reviewed_at 需為 ISO UTC/u)

  for (const badTime of ['2026-02-30T08:00:00Z', '2026-09-09T24:00:00Z']) {
    const normalizedDate = validateCoworkSelfReview({
      reviewText: withSelfReview(buildSelfReviewJson(sources, { reviewed_at: badTime })),
      episode: 'ep54', sources, now,
    })
    assert.equal(normalizedDate.ok, false, 'Date.parse 正規化不存在的日期不能算合法')
  }
  assert.equal(validateCoworkSelfReview({ reviewText: withSelfReview(validReview), episode: 'ep54', sources, now: new Date('invalid') }).ok, false)

  const futureDate = validateCoworkSelfReview({
    reviewText: withSelfReview(buildSelfReviewJson(sources, { reviewed_at: '2099-01-01T00:00:00Z' })),
    episode: 'ep54',
    sources,
    now,
  })
  assert.equal(futureDate.ok, false)
  assert.match(futureDate.errors.join('\n'), /reviewed_at 晚於 now/u)

  const staleSha = validateCoworkSelfReview({
    reviewText: withSelfReview(validReview),
    episode: 'ep54',
    sources: { ...sources, script: `${sources.script}\n多一句沒有回寫進自審的內容。` },
    now,
  })
  assert.equal(staleSha.ok, false)
  assert.match(staleSha.errors.join('\n'), /sources\.script\.sha256 過時或不符/u)

  const missingAnchor = validateCoworkSelfReview({
    reviewText: withSelfReview(buildSelfReviewJson(sources, {
      answers: { ...buildSelfReviewJson(sources).answers, promise: { answer: '答案', anchor: '稿子裡完全沒有這句話' } },
    })),
    episode: 'ep54',
    sources,
    now,
  })
  assert.equal(missingAnchor.ok, false)
  assert.match(missingAnchor.errors.join('\n'), /answers\.promise\.anchor 在稿中找不到/u)

  const emptyAnswer = validateCoworkSelfReview({
    reviewText: withSelfReview(buildSelfReviewJson(sources, {
      answers: { ...buildSelfReviewJson(sources).answers, listener: { answer: '  ', anchor: '## 第三段｜持倉' } },
    })),
    episode: 'ep54',
    sources,
    now,
  })
  assert.equal(emptyAnswer.ok, false)
  assert.match(emptyAnswer.errors.join('\n'), /answers\.listener\.answer 缺非空短答案/u)

  const incompleteLesson = validateCoworkSelfReview({
    reviewText: withSelfReview(buildSelfReviewJson(sources, {
      lessons: { applied: [{ case_id: 'x' }], next_check: '下次驗法' },
    })),
    episode: 'ep54',
    sources,
    now,
  })
  assert.equal(incompleteLesson.ok, false)
  assert.match(incompleteLesson.errors.join('\n'), /lessons\.applied\[0\]\.change 缺值/u)
  assert.match(incompleteLesson.errors.join('\n'), /lessons\.applied\[0\]\.evidence 缺值/u)

  const emptyAppliedOk = validateCoworkSelfReview({
    reviewText: withSelfReview(buildSelfReviewJson(sources, { lessons: { applied: [], next_check: '本集無新教訓，下次沿用既有 case' } })),
    episode: 'ep54',
    sources,
    now,
  })
  assert.equal(emptyAppliedOk.ok, true, '空 applied 合法，只要 next_check 有講理由')

  const missingNextCheck = validateCoworkSelfReview({
    reviewText: withSelfReview(buildSelfReviewJson(sources, { lessons: { applied: [], next_check: '' } })),
    episode: 'ep54',
    sources,
    now,
  })
  assert.equal(missingNextCheck.ok, false)
  assert.match(missingNextCheck.errors.join('\n'), /lessons\.next_check 缺非空值/u)

  const blockingFinding = validateCoworkSelfReview({
    reviewText: withSelfReview(buildSelfReviewJson(sources, { blocking_findings: ['南電持倉事實待本人確認'] })),
    episode: 'ep54',
    sources,
    now,
  })
  assert.equal(blockingFinding.ok, false)
  assert.match(blockingFinding.errors.join('\n'), /blocking_findings 非空.*重大未解 finding/u)
})

test('checkSelfReviewOutput：對真檔案跑（readStagedOutput 的 symlink／越界防護），驗 PASS 與缺件/SHA漂移 BLOCK', (t) => {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'cowork-self-review-'))
  t.after(() => fs.rmSync(temporary, { recursive: true, force: true }))
  const root = temporary
  const brief = { episode: 'ep54' }
  const sources = baseSelfReviewSources()

  const missing = checkSelfReviewOutput(root, brief, sources.script, sources.title)
  assert(missing.some((message) => message.includes('讀不到同集研究包')), missing.join('\n'))
  assert(missing.some((message) => message.includes('讀不到 review.md')), missing.join('\n'))

  // checkSelfReviewOutput 內部用 now=new Date()（真時鐘），fixture 的 reviewed_at 不能沿用
  // 純函式測試那組寫死的 2026-09-10——要相對「現在」往回推，才不會被判成未來時間。
  const reviewedAt = new Date(Date.now() - 60_000).toISOString()
  fs.mkdirSync(path.join(root, 'ep54/cowork/staged'), { recursive: true })
  fs.writeFileSync(path.join(root, 'ep54/cowork/staged/research-pack.md'), sources.research)
  fs.writeFileSync(
    path.join(root, 'ep54/cowork/review.md'),
    withSelfReview(buildSelfReviewJson(sources, { reviewed_at: reviewedAt })),
  )

  const passing = checkSelfReviewOutput(root, brief, sources.script, sources.title)
  assert.deepEqual(passing, [])

  const noTitle = checkSelfReviewOutput(root, brief, sources.script, null)
  assert(noTitle.some((message) => message.includes('缺 title-and-description staged 內容')), noTitle.join('\n'))

  const shaDrift = checkSelfReviewOutput(root, brief, `${sources.script}\n窄修沒有回寫自審`, sources.title)
  assert(shaDrift.some((message) => message.includes('cowork-self-review sources.script.sha256 過時或不符')), shaDrift.join('\n'))
})

test('checkCoworkStaged：writing 且 episode_number >= 54 才要求自審；ep51 legacy fixture 不受影響、check_scope 標對範圍', (t) => {
  assert.equal(COWORK_SELF_REVIEW_FIRST_EPISODE, 54)
  const fixture = makeFixture(t)
  assert.equal(build(fixture, 'research').status, 0)
  const researchBrief = JSON.parse(fs.readFileSync(fixture.briefPath, 'utf8'))
  writeText(path.join(fixture.root, researchBrief.output_contract.staged_path), researchMarkdown(researchBrief))
  assert.equal(check(fixture, 'research').status, 0)
  assert.equal(build(fixture, 'writing').status, 0)
  writeText(path.join(fixture.root, 'ep51/cowork/staged/broadcast-script.md'), [
    '# EP51 廣播稿',
    '## 第一段｜大盤週報',
    '市場。',
    '## 第二段｜追蹤清單',
    '產業。',
    '## 第三段｜持倉',
    '持倉。',
  ].join('\n'))
  // episode_number 51 < 54：沒有寫 review.md、沒有 cowork-self-review block，legacy 仍要 PASS。
  const child = check(fixture, 'writing')
  assert.equal(child.status, 0, `${child.stdout}${child.stderr}`)
  assert.equal(fs.existsSync(path.join(fixture.root, 'ep51/cowork/review.md')), false)
})
