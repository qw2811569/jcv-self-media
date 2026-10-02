#!/usr/bin/env node
// 全部是合成資料：EP998／EP1000、「合成甲」與 99xx 代號都不是任何一集的實際發行。日期只取自已釘住的
// 2026 官方 TWSE 休市表原檔（10/9(Fri) 國慶日補假、10/26(Mon) 光復節補假），星期由程式計算。
// 每支測試都在系統 tmp 另建一棵 podcast 根（episode-types 原檔＋合成 registry），CLI 以子程序實跑，
// 從程序外讀檔判定：PNG 寬高讀 IHDR、成品與 canonical 用 SHA 前後比對，不信 CLI 自己的收據。
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { chromium } from 'playwright'

import { DRAFT_MARKER, releaseMarker } from './lib/friday-release-markers.mjs'
import { HYBRID_QUADRANT_SELECTION_CONTRACT } from './lib/hybrid-quadrant-selection.mjs'
import { renderFridayCarouselHtml } from './lib/friday-carousel-presentation.mjs'
import { DRAFT_PROJECTION_SCHEMA } from './prepare-friday-release.mjs'
import { RENDER_OPTIONS_SCHEMA, RENDER_RECEIPT, promoteDraftFiles, renderFridayCarouselDraft } from './render-friday-carousel-draft.mjs'

const TOOLS = import.meta.dirname
const PODCAST = path.join(TOOLS, '..')
const CLI = path.join(TOOLS, 'render-friday-carousel-draft.mjs')
const CALENDAR_BYTES = fs.readFileSync(path.join(PODCAST, 'ep58/下週族群風向/twse-holiday-schedule.json'))
const EPISODE_TYPES = fs.readFileSync(path.join(TOOLS, 'episode-types.json'))
const sha = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex')
const jsonBytes = (value) => `${JSON.stringify(value, null, 2)}\n`
const CARD_DIR = '下週族群風向'
const PAGES = ['01-封面', '02-上週開獎', '03-籌碼矩陣', '04-排行']

const row = (code, name, quadrant, status, foreign, trust, ret, market = '上市') =>
  ({ code, name, quadrant, status, market, industry: '合成產業', foreign_lots: foreign, trust_lots: trust, adjusted_return_pct: ret })
const item = (stock, slot, verdict, ret, excess, basis) => ({ stock, slot, verdict, published_return_pct: ret, excess_pp: excess, return_basis: basis })
const OPEN = 'first_trading_day_open_to_last_trading_day_close_total_return'
const CLOSE = 'previous_close_to_friday_close_total_return'

// 週五休市：2026-10-02(Fri) 選股，下週 10/9(Fri) 國慶日補假，出場是 10/8(Thu) 收盤；上週 9/28(Mon) 教師節，籌碼窗從 9/29 起。
const EP998 = {
  episode: 998, air: '2026-10-02', asOf: '2026-10-02', chipStart: '2026-09-29', priceStart: '2026-09-24',
  sessions: ['2026-10-05', '2026-10-06', '2026-10-07', '2026-10-08'], closed: { '2026-10-09': '國慶日' },
  reveal: { evaluation: { start: '2026-09-29', end: '2026-10-02' }, price: { start: '2026-09-24', end: '2026-10-02' } },
  sourceEpisode: 'EP996', q1State: 'MISSED_ISSUANCE', share: 41.6,
  ranking: [row('9921', '合成乙', 2, '新訊號', 12345.6, 880.2, 21.04, '上櫃'), row('9931', '合成丙', 3, '流出要避', -4321, -120.5, -0.04),
    row('9941', '合成丁-KY', 4, '看戲別當佈局', 1500, -1499.5, 0)],
  items: [item('9811 合成子', '值得埋伏', '大中', 23.41, null, OPEN), item('9821 合成丑', '已發動 · 追高別上', '中', -6.7686, -8.5644, CLOSE),
    item('9831 合成寅', '雙賣，流出要避', '失準', 4.05, 0.95, CLOSE), item('9841 合成卯', '看戲別當佈局', '平手', 0.04, -0.04, CLOSE)],
  correction: null,
}
// 週一休市＋八檔滿版：2026-10-23(Fri) 選股，10/26(Mon) 光復節補假；Q1 正式發行兩檔，開獎混合開盤制與收盤制。
const EP1000 = {
  episode: 1000, air: '2026-10-23', asOf: '2026-10-23', chipStart: '2026-10-19', priceStart: '2026-10-16',
  sessions: ['2026-10-27', '2026-10-28', '2026-10-29', '2026-10-30'], closed: { '2026-10-26': '臺灣光復暨金門古寧頭大捷紀念日' },
  reveal: { evaluation: { start: '2026-10-19', end: '2026-10-23' }, price: { start: '2026-10-16', end: '2026-10-23' } },
  sourceEpisode: 'EP998', q1State: 'ISSUED', share: 67.4,
  ranking: [row('9911', '合成甲', 1, '埋伏', -210.4, 35, 1.26), row('9912', '合成乙-KY', 1, '埋伏', 88, -12, -1.05),
    row('9921', '合成丙', 2, '續訊號衰退', 23456.7, 1880.2, 28.44, '上櫃'), row('9922', '合成丁', 2, '新訊號', 8765, 432, 21.9),
    row('9931', '合成戊', 3, '流出要避', -14321, -2120.5, -0.4), row('9932', '合成己', 3, '流出要避', -3210, -99, 0.8),
    row('9941', '合成庚-KY', 4, '看戲別當佈局', 5500, -5400, -12.3), row('9942', '合成辛', 4, '看戲別當佈局', -6100, 6000, 9.95)],
  items: [item('9811 合成子', '值得埋伏', '大中', 24.1, null, OPEN), item('9812 合成丑', '值得埋伏', '失準', -3.3, null, OPEN),
    item('9821 合成寅-KY', '已發動 · 追高別上', '中', 12.2, 3.5, CLOSE), item('9822 合成卯', '已發動 · 追高別上', '平手', 1.1, -0.4, CLOSE),
    item('9831 合成辰', '雙賣，流出要避', '中', -9.9, -11.2, CLOSE), item('9832 合成巳', '雙賣，流出要避', '失準', 6.6, 5.1, CLOSE),
    item('9841 合成午', '看戲別當佈局', '大中', 31.4, 22.8, CLOSE), item('9842 合成未', '看戲別當佈局', '中', 2.2, 0.3, CLOSE)],
  correction: '更正：合成前集的一句誤植。',
}

// ── 合成 podcast 根 ──
function projectionFor(card, episodeArg) {
  const EP = card.episode
  const window = { start: card.dates.prediction_start, end: card.dates.prediction_end }
  const scanRel = `${episodeArg}/biaotai-scan.json`
  const calls = card.ranking.map((r) => ({ call_id: `${EP}-${r.code}`, code: r.code, quadrant: r.quadrant, window }))
  return {
    schema_version: DRAFT_PROJECTION_SCHEMA, episode: EP, drafted_at: card.dates.drafted_at,
    draft_roster: { episode: EP, drafted_at: card.dates.drafted_at, canonical_frozen_calls: null,
      q1_research_issuance: card.q1_research_issuance, hybrid_selection_authority: card.hybrid_selection_authority,
      roster_source: { path: scanRel, sha256: card.generated_from['biaotai-scan.json'] }, calls },
    draft_contracts: { schema_version: 'forecast-contracts-v2', episode: EP, drafted_at: card.dates.drafted_at, note: 'DRAFT：合成測試。', window,
      contracts: calls.map((call) => ({ call_id: call.call_id })) },
  }
}
function buildRoot(specs = [EP998]) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'friday-render-test-'))
  fs.mkdirSync(path.join(root, 'tools'))
  fs.writeFileSync(path.join(root, 'tools/episode-types.json'), EPISODE_TYPES)
  const fri = (episode, air) => ({ episode, air_date: air, weekday: 'fri', slot_type: 'fri', previous_published_episode: 'ep996', status: 'in_production', exception: null })
  fs.writeFileSync(path.join(root, 'episode-registry.json'), jsonBytes({ schema_version: 1, active_episode: `ep${specs[0].episode}`, episodes: {
    ep59: fri(59, '2026-09-25'),
    ep997: { episode: 997, air_date: '2026-09-30', weekday: 'wed', slot_type: 'wed', previous_published_episode: 'ep996', status: 'in_production', exception: null },
    ...Object.fromEntries(specs.map((spec) => [`ep${spec.episode}`, fri(spec.episode, spec.air)])) } }))
  for (const spec of specs) writeEpisode(root, spec)
  const review = path.join(root, '..', `${path.basename(root)}-review`)
  return { root, review, cleanup: () => { fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(review, { recursive: true, force: true }) } }
}
function writeEpisode(root, spec) {
  const episodeArg = `ep${spec.episode}`
  const epDir = path.join(root, episodeArg)
  fs.mkdirSync(path.join(epDir, CARD_DIR), { recursive: true })
  const calendarKey = `research-mainline-trading-calendar-${spec.air}.json`
  const lock = { episode: `EP${spec.episode}`, scoring_population: { source_episode: spec.sourceEpisode },
    evaluation_window: spec.reveal.evaluation, price_window: { start_expected: spec.reveal.price.start, end: spec.reveal.price.end } }
  const files = { [calendarKey]: CALENDAR_BYTES, 'definition-lock.json': jsonBytes(lock), 'biaotai-scan.json': jsonBytes({ synthetic: `${episodeArg} scan` }) }
  for (const [name, bytes] of Object.entries(files)) fs.writeFileSync(path.join(epDir, name), bytes)
  const q1 = spec.ranking.filter((r) => r.quadrant === 1).length
  const card = {
    schema_version: 1, episode: `EP${spec.episode}`, friday_carousel_variant: 'core4', draft: true, canonical_frozen_calls_sha256: null,
    generated_from: Object.fromEntries(Object.entries(files).map(([name, bytes]) => [name, sha(bytes)])),
    q1_research_issuance: { state: spec.q1State },
    hybrid_selection_authority: { contract_version: HYBRID_QUADRANT_SELECTION_CONTRACT, copy_bindings: {
      cover_kicker: { metric: 'both_markets_advancing_share_pct', value: spec.share },
      cover_non_q1_count: { metric: 'hybrid_roster_non_q1_count', value: spec.ranking.length - q1 },
      cover_q1_count: { metric: 'hybrid_roster_q1_count', value: q1 } } },
    dates: { drafted_at: `${spec.air}T11:00:00.000Z`, price_start: spec.priceStart, actual_start: spec.chipStart, as_of: spec.asOf,
      selection_slot_date: spec.air, prediction_start: spec.sessions[0], prediction_end: spec.sessions.at(-1), prediction_sessions: spec.sessions,
      prediction_calendar_note: `合成：${Object.keys(spec.closed).join('、')} 休市，${spec.sessions.length} 個交易日` },
    score: { source_episode: spec.sourceEpisode, items: spec.items },
    ranking: spec.ranking, q4_disclosure: { card_copy: '④ 歷史 7 筆：3 中、1 平手、3 失準。' },
  }
  const options = { schema_version: RENDER_OPTIONS_SCHEMA, episode: card.episode, revealWindows: spec.reveal, closedDayNames: spec.closed, revealCorrection: spec.correction }
  writeCardInputs(root, episodeArg, { card, options })
}
const cardPath = (root, episodeArg, name) => path.join(root, episodeArg, CARD_DIR, name)
function writeCardInputs(root, episodeArg, { card, options, projection = projectionFor(card, episodeArg) }) {
  fs.writeFileSync(cardPath(root, episodeArg, 'card-data.json'), jsonBytes(card))
  fs.writeFileSync(cardPath(root, episodeArg, 'draft-roster-projection.json'), jsonBytes(projection))
  if (options !== undefined) fs.writeFileSync(cardPath(root, episodeArg, 'render-options.json'), jsonBytes(options))
}
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'))
const inputsOf = (root, episodeArg) => ({ card: readJson(cardPath(root, episodeArg, 'card-data.json')), options: readJson(cardPath(root, episodeArg, 'render-options.json')) })

function run(root, review, episodeArg) {
  const result = spawnSync(process.execPath, [CLI, '--episode', episodeArg, '--root', root, '--review-dir', path.join(review, episodeArg)],
    { encoding: 'utf8', timeout: 180_000 })
  return { code: result.status, stdout: result.stdout, stderr: result.stderr }
}
// 整棵樹的「路徑 → SHA」：不只比內容，也比路徑集合，多出來的暫存檔一樣會被抓到。
function tree(dir) {
  const out = {}
  const walk = (current) => {
    if (!fs.existsSync(current)) return
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const file = path.join(current, entry.name)
      if (entry.isDirectory()) walk(file)
      else out[path.relative(dir, file)] = sha(fs.readFileSync(file))
    }
  }
  walk(dir)
  return out
}
// PNG 寬高直接讀 IHDR（signature 後 width@16、height@20），不經過 CLI 的量測程式。
function pngSize(file) {
  const bytes = fs.readFileSync(file)
  assert.equal(bytes.subarray(1, 4).toString('latin1'), 'PNG', `${file} 不是 PNG`)
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), bytes: bytes.length }
}
const outputNames = (episode) => [`EP${episode}-下週族群風向.html`, ...PAGES.map((page) => `EP${episode}-下週族群風向-${page}.png`)]

function assertRendered({ root, review, spec, stdout }) {
  const episodeArg = `ep${spec.episode}`
  const summary = JSON.parse(stdout)
  assert.equal(summary.status, 'DRAFT_VISUAL_QA_PASS')
  const [htmlName, ...pngNames] = outputNames(spec.episode)
  const cardDir = path.join(root, episodeArg, CARD_DIR)
  // 卡資料夾只多出 contract 宣告的 HTML／四張 PNG 與收據，沒有暫存殘檔。
  assert.deepEqual(fs.readdirSync(cardDir).sort(),
    [htmlName, ...pngNames, 'card-data.json', 'draft-roster-projection.json', RENDER_RECEIPT, 'render-options.json'].sort())
  const receipt = readJson(path.join(cardDir, RENDER_RECEIPT))
  const thumbnailDir = path.resolve(root, receipt.review_thumbnails_240.dir)
  assert.ok(thumbnailDir.startsWith(path.join(review, episodeArg, 'rendered-')), '縮圖應為每輪獨立 review 目錄')
  for (const name of pngNames) {
    const size = pngSize(path.join(cardDir, name))
    assert.deepEqual([size.width, size.height], [1080, 1080], name)
    assert.ok(size.bytes > 20_000, `${name} 只有 ${size.bytes} bytes，不像卡面`)
    const thumbName = name.replace(/\.png$/u, '-240.png')
    const thumbFile = path.join(thumbnailDir, thumbName)
    const thumb = pngSize(thumbFile)
    assert.deepEqual([thumb.width, thumb.height], [240, 240], `${name} 縮圖`)
    assert.equal(sha(fs.readFileSync(thumbFile)), receipt.review_thumbnails_240.files[thumbName], `${name} 縮圖 SHA`)
  }
  assert.equal(new Set(pngNames.map((name) => sha(fs.readFileSync(path.join(cardDir, name))))).size, 4, '四張 PNG 各不相同')
  // HTML 就是共用模組對這份 card-data＋options 的輸出，CLI 沒有另外加字或改字。
  const { card, options } = inputsOf(root, episodeArg)
  const html = fs.readFileSync(path.join(cardDir, htmlName), 'utf8')
  assert.equal(html, renderFridayCarouselHtml(card, options))
  assert.equal(html.split(DRAFT_MARKER).length, 2)
  assert.equal(receipt.draft_visual_qa.status, 'PASS')
  assert.deepEqual(Object.fromEntries(Object.entries(receipt.unproven).map(([key, value]) => [key, value.status])),
    { card_facts: 'NOT_PROVEN', independent_review: 'NOT_PROVEN', release: 'NOT_PROVEN', publication: 'NOT_PROVEN' })
  for (const [rel, digest] of Object.entries(receipt.outputs)) assert.equal(sha(fs.readFileSync(path.join(root, rel))), digest, `收據 ${rel}`)
  assert.deepEqual(Object.keys(receipt.outputs).sort(), [htmlName, ...pngNames].map((name) => `${episodeArg}/${CARD_DIR}/${name}`).sort())
  for (const name of ['frozen-calls.json', 'forecast-contracts.json', 'published-calls.json']) assert.ok(!fs.existsSync(path.join(root, episodeArg, name)), `${name} 不該被寫`)
  assert.ok(!fs.existsSync(path.join(root, 'data')), 'CLI 不寫 data/（release 收據、card-jobs）')
  return { receipt, html }
}

test('EP998 週五休市：CLI 實跑產出四張 1080 PNG、HTML、240 縮圖與收據，輸入與 canonical 不動', () => {
  const { root, review, cleanup } = buildRoot([EP998])
  try {
    const inputs = tree(path.join(root, 'ep998'))
    const result = run(root, review, 'ep998')
    assert.equal(result.code, 0, result.stderr)
    const { receipt, html } = assertRendered({ root, review, spec: EP998, stdout: result.stdout })
    assert.match(html, /下週＝<span class="range">2026-10-05\(Mon\)–2026-10-08\(Thu\)<\/span>/u)
    assert.match(html, /2026-10-09\(Fri\) 國慶日休市/u)
    const after = tree(path.join(root, 'ep998'))
    for (const [rel, digest] of Object.entries(inputs)) assert.equal(after[rel], digest, `輸入 ${rel} 被改寫`)
    assert.equal(receipt.episode, 'EP998')
    assert.deepEqual(Object.keys(receipt.inputs).sort(), ['ep998/definition-lock.json', 'ep998/research-mainline-trading-calendar-2026-10-02.json',
      'ep998/下週族群風向/card-data.json', 'ep998/下週族群風向/draft-roster-projection.json', 'ep998/下週族群風向/render-options.json'].sort())
    assert.ok(!fs.readdirSync(path.join(review, 'ep998')).some((name) => name.startsWith('failed-attempt-')))
  } finally { cleanup() }
})

test('EP1000 週一休市、八檔、混合時計：重跑同一份 card-data 得到相同 HTML，既有 review 不被清掉', () => {
  const { root, review, cleanup } = buildRoot([EP1000])
  try {
    const first = run(root, review, 'ep1000')
    assert.equal(first.code, 0, first.stderr)
    const { html, receipt: firstReceipt } = assertRendered({ root, review, spec: EP1000, stdout: first.stdout })
    assert.match(html, /class="card density-8" data-role="matrix"/u)
    assert.match(html, /2026-10-26\(Mon\) 臺灣光復暨金門古寧頭大捷紀念日休市/u)
    assert.match(html, /合成子、合成丑：2026-10-19\(Mon\) 開盤 → 2026-10-23\(Fri\) 收盤/u)
    assert.match(html, /其餘 6 檔：2026-10-16\(Fri\) 收盤 → 2026-10-23\(Fri\) 收盤/u)
    fs.mkdirSync(path.join(review, 'ep1000', 'failed-attempt'), { recursive: true })
    fs.writeFileSync(path.join(review, 'ep1000', 'failed-attempt', 'failure.json'), '{}\n')
    const second = run(root, review, 'ep1000')
    assert.equal(second.code, 0, second.stderr)
    const secondRendered = assertRendered({ root, review, spec: EP1000, stdout: second.stdout })
    assert.equal(secondRendered.html, html)
    assert.notEqual(secondRendered.receipt.review_thumbnails_240.dir, firstReceipt.review_thumbnails_240.dir,
      '重跑不覆蓋舊收據指向的縮圖')
    for (const [file, digest] of Object.entries(firstReceipt.review_thumbnails_240.files)) {
      assert.equal(sha(fs.readFileSync(path.resolve(root, firstReceipt.review_thumbnails_240.dir, file))), digest,
        '舊縮圖仍可依舊收據讀回')
    }
    assert.ok(fs.existsSync(path.join(review, 'ep1000', 'failed-attempt', 'failure.json')), '成功重跑不得刪除先前的 review 紀錄')
  } finally { cleanup() }
})

test('QA 未過：既有草稿成品 byte 不動、canonical 不出現，失敗現場留在 review dir', () => {
  const { root, review, cleanup } = buildRoot([EP998])
  try {
    assert.equal(run(root, review, 'ep998').code, 0)
    const { card, options } = inputsOf(root, 'ep998')
    // 主筆在更正句裡寫了沒配星期的日期：模板照畫（它不審文案），通用 1080 QA 的日期星期規則應擋下。
    options.revealCorrection = '更正：2026-09-30 那句寫錯了。'
    writeCardInputs(root, 'ep998', { card, options })
    const before = tree(path.join(root, 'ep998'))
    const result = run(root, review, 'ep998')
    assert.equal(result.code, 1, result.stdout)
    assert.match(result.stderr, /FRIDAY_DRAFT_RENDER_BLOCKED 草稿視覺 QA 未過，既有卡面未動/u)
    assert.deepEqual(tree(path.join(root, 'ep998')), before, '失敗不得動卡資料夾任何檔（含收據）')
    const failures = fs.readdirSync(path.join(review, 'ep998')).filter((name) => name.startsWith('failed-attempt-'))
    assert.equal(failures.length, 1)
    const kept = path.join(review, 'ep998', failures[0])
    assert.ok(fs.existsSync(path.join(kept, 'EP998-下週族群風向.html')), '留下失敗的 HTML 供檢查')
    const failure = readJson(path.join(kept, 'failure.json'))
    assert.ok(failure.qa.generic_errors.some((error) => error.includes('日期沒配星期：2026-09-30')), JSON.stringify(failure.qa.generic_errors))
    assert.equal(renderFridayCarouselHtml(card, options), fs.readFileSync(path.join(kept, 'EP998-下週族群風向.html'), 'utf8'))
  } finally { cleanup() }
})

test('多檔寫入第二張失敗：已換檔還原，未寫檔保持舊值，暫存清乾淨', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'friday-promote-test-'))
  try {
    const files = ['a.html', 'b.png', 'render-qa.json'].map((name) => path.join(dir, name))
    fs.writeFileSync(files[0], 'old-a')
    fs.writeFileSync(files[1], 'old-b')
    let count = 0
    assert.throws(() => promoteDraftFiles(files.map((target, i) => ({ target, bytes: Buffer.from(`new-${i}`) })), {
      rename: (from, to) => { if (++count === 2) throw new Error('injected rename failure'); fs.renameSync(from, to) },
    }), /injected rename failure/u)
    assert.equal(fs.readFileSync(files[0], 'utf8'), 'old-a')
    assert.equal(fs.readFileSync(files[1], 'utf8'), 'old-b')
    assert.ok(!fs.existsSync(files[2]))
    assert.deepEqual(fs.readdirSync(dir).sort(), ['a.html', 'b.png'])
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('重跑中途失敗：舊 PASS 收據先撤下，捕捉到錯誤後與舊卡一起還原', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'friday-promote-receipt-test-'))
  try {
    const files = ['a.html', 'b.png', RENDER_RECEIPT].map((name) => path.join(dir, name))
    files.forEach((file, i) => fs.writeFileSync(file, `old-${i}`))
    let count = 0
    assert.throws(() => promoteDraftFiles(files.map((target, i) => ({ target, bytes: Buffer.from(`new-${i}`) })), {
      rename: (from, to) => {
        if (++count === 2) throw new Error('injected rename failure')
        assert.ok(!fs.existsSync(files[2]), '更新任何圖檔前，舊 PASS 收據必須先撤下')
        fs.renameSync(from, to)
      },
    }), /injected rename failure/u)
    files.forEach((file, i) => assert.equal(fs.readFileSync(file, 'utf8'), `old-${i}`))
    assert.deepEqual(fs.readdirSync(dir).sort(), ['a.html', 'b.png', RENDER_RECEIPT].sort())
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('回滾自身失敗：混版卡面不得恢復舊 PASS，備份留待人工救援', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'friday-promote-rollback-test-'))
  try {
    const files = ['a.html', 'b.png', 'c.png', RENDER_RECEIPT].map(name => path.join(dir, name))
    files.forEach((file, i) => fs.writeFileSync(file, `old-${i}`))
    let forward = 0
    assert.throws(() => promoteDraftFiles(files.map((target, i) => ({ target, bytes: Buffer.from(`new-${i}`) })), {
      rename: (from, to) => {
        if (from.endsWith('.tmp') && ++forward === 3) throw new Error('forward rename failed')
        if (from.endsWith('.bak') && to === files[1]) throw new Error('rollback rename failed')
        fs.renameSync(from, to)
      },
    }), /還原不完整/u)
    assert.equal(fs.existsSync(files[3]), false, '混版卡面不能帶舊 PASS 收據')
    assert.equal(fs.readFileSync(files[1], 'utf8'), 'new-1', '故障注入確實留下混版現場')
    assert.ok(fs.readdirSync(dir).some(name => name.startsWith('b.png.') && name.endsWith('.bak')), '保留可救援備份')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

// 瀏覽器層故障注入：真的 Chrome，只在 CLI 拿到的第一個 page 上動手腳，證明 PNG／截圖框／字型／DOM 檢查各自會擋，
// 而且擋下時既有成品一樣不動。這些失敗模式用正常 card-data 造不出來，只能從瀏覽器端製造。
async function launchAny() {
  const errors = []
  for (const option of [{}, { channel: 'chrome' }]) {
    try { return await chromium.launch(option) } catch (error) { errors.push(error.message.split('\n')[0]) }
  }
  throw new Error(`找不到瀏覽器：${errors.join('；')}`)
}
const faultyLaunch = (fault, context) => async () => {
  const browser = await launchAny()
  let first = true
  return { version: () => browser.version(), close: () => browser.close(),
    newPage: async (options) => {
      const page = await browser.newPage(options)
      if (first) { first = false; await fault(page, context) }
      return page
    } }
}
const afterGoto = (page, action) => {
  const goto = page.goto.bind(page)
  page.goto = async (...args) => { const response = await goto(...args); await action(page); return response }
}
const FAULTS = [
  ['低色數但非單一主色', (page) => {
    page.screenshot = async (options) => {
      const base64 = await page.evaluate(() => {
        const canvas = document.createElement('canvas')
        canvas.width = 1080
        canvas.height = 1080
        const context = canvas.getContext('2d')
        context.fillStyle = '#111111'
        context.fillRect(0, 0, 540, 1080)
        context.fillStyle = '#eeeeee'
        context.fillRect(540, 0, 540, 1080)
        return canvas.toDataURL('image/png').split(',')[1]
      })
      const bytes = Buffer.from(base64, 'base64')
      fs.writeFileSync(options.path, bytes)
      return bytes
    }
  }, [/01-封面\.png 只有 2 色/u]],
  ['截圖是空白底色', (page) => {
    const screenshot = page.screenshot.bind(page)
    page.screenshot = async (options) => {
      await page.evaluate(() => document.querySelectorAll('.card').forEach((card) => { card.style.visibility = 'hidden' }))
      try { return await screenshot(options) } finally { await page.evaluate(() => document.querySelectorAll('.card').forEach((card) => { card.style.visibility = '' })) }
    }
  }, [/01-封面\.png 主色占 100\.0%/u, /四張 PNG 有重複 bytes/u]],
  ['卡片沒貼齊截圖框', (page) => afterGoto(page, (p) => p.addStyleTag({ content: '.card[data-role="matrix"]{margin-left:6px}' })),
    [/03-籌碼矩陣\.png 截圖框 .* 不是 matrix 的 \(0,0\) 1080×1080/u]],
  ['字型 CSS 抓不到', (page) => page.route(/fonts\.(?:googleapis|gstatic)\.com/u, (route) => route.abort()),
    [/字型未載入：Noto Serif TC/u, /字型未載入：Noto Sans TC/u]],
  ['卡③少畫一列', (page) => afterGoto(page, (p) => p.evaluate(() => document.querySelector('[data-role="matrix"] tr[data-stock-code]').remove())),
    [/卡③ 畫出 9931、9941，card-data 名單 9921、9931、9941/u]],
  // 渲染途中上游又改了 card-data／冒出 canonical：這批圖不代表任何一版資料，不得覆寫。
  ['渲染期間 card-data 被改寫', (page, { root }) => fs.appendFileSync(cardPath(root, 'ep998', 'card-data.json'), ' '),
    [/渲染期間輸入換版：ep998\/下週族群風向\/card-data\.json/u], ['下週族群風向/card-data.json']],
  ['渲染期間 canonical 出現', (page, { root }) => fs.writeFileSync(path.join(root, 'ep998/frozen-calls.json'), '{}\n'),
    [/ep998\/frozen-calls\.json 已存在/u], ['frozen-calls.json']],
]
for (const [label, fault, expected, touched = []] of FAULTS) {
  test(`瀏覽器故障注入擋下且不動既有成品：${label}`, async () => {
    const { root, review, cleanup } = buildRoot([EP998])
    try {
      assert.equal(run(root, review, 'ep998').code, 0)
      const before = tree(path.join(root, 'ep998'))
      let message = ''
      await assert.rejects(renderFridayCarouselDraft({ root, episodeArg: 'ep998', reviewDir: path.join(review, 'ep998'), launch: faultyLaunch(fault, { root }) }),
        (error) => { message = error.message; return /草稿視覺 QA 未過，既有卡面未動/u.test(error.message) })
      for (const pattern of expected) assert.match(message, pattern)
      const after = tree(path.join(root, 'ep998'))
      for (const rel of touched) { assert.notEqual(after[rel], before[rel], `注入沒有生效：${rel}`); delete after[rel]; delete before[rel] }
      assert.deepEqual(after, before)
      const failures = fs.readdirSync(path.join(review, 'ep998')).filter((name) => name.startsWith('failed-attempt-'))
      assert.equal(failures.length, 1)
      assert.ok(fs.existsSync(path.join(review, 'ep998', failures[0], 'failure.json')))
    } finally { cleanup() }
  })
}

test('渲染中途集資料夾只有輸入：暫存放系統 tmp，中斷也不會留下第二份卡面給 check-card-qa 掃到', async () => {
  const { root, review, cleanup } = buildRoot([EP998])
  try {
    const before = tree(path.join(root, 'ep998'))
    let during = null
    const receipt = await renderFridayCarouselDraft({ root, episodeArg: 'ep998', reviewDir: path.join(review, 'ep998'),
      launch: faultyLaunch(() => { during = tree(path.join(root, 'ep998')) }) })
    assert.equal(receipt.receipt.status, 'DRAFT_VISUAL_QA_PASS')
    assert.deepEqual(during, before)
  } finally { cleanup() }
})

// 預檢失敗都在開瀏覽器之前：集資料夾（含既有成品與 canonical）byte 不動、review dir 不建立。
const REFUSALS = [
  ['canonical 已存在', (root) => fs.writeFileSync(path.join(root, 'ep998/frozen-calls.json'), '{}\n'), /frozen-calls\.json 已存在/u],
  ['release 收據已存在', (root) => { fs.mkdirSync(path.join(root, 'data/card-jobs/ep998'), { recursive: true }); fs.writeFileSync(path.join(root, 'data/card-jobs/ep998/friday-release.jsonl'), '{}\n') }, /friday-release\.jsonl 已存在/u],
  ['HTML 已升格', (root) => fs.writeFileSync(cardPath(root, 'ep998', 'EP998-下週族群風向.html'), `<html ${releaseMarker('2026-10-02')}></html>\n`), /沒有恰好一個草稿 marker/u],
  ['options 夾帶名單', (root) => { const { options } = inputsOf(root, 'ep998'); options.ranking = ['9921']; fs.writeFileSync(cardPath(root, 'ep998', 'render-options.json'), jsonBytes(options)) }, /不收的欄位 ranking/u],
  ['options 漏 revealCorrection', (root) => { const { options } = inputsOf(root, 'ep998'); delete options.revealCorrection; fs.writeFileSync(cardPath(root, 'ep998', 'render-options.json'), jsonBytes(options)) }, /缺 revealCorrection/u],
  ['缺 render-options', (root) => fs.rmSync(cardPath(root, 'ep998', 'render-options.json')), /缺 render-options\.json/u],
  ['開獎窗與 definition-lock 不同', (root) => { const { options } = inputsOf(root, 'ep998'); options.revealWindows.evaluation.start = '2026-09-28'; fs.writeFileSync(cardPath(root, 'ep998', 'render-options.json'), jsonBytes(options)) }, /與 definition-lock 的觀察窗／計價窗/u],
  ['休市名稱不是官方名稱', (root) => { const { options } = inputsOf(root, 'ep998'); options.closedDayNames['2026-10-09'] = '雙十連假'; fs.writeFileSync(cardPath(root, 'ep998', 'render-options.json'), jsonBytes(options)) }, /不是官方日曆的名稱（國慶日）/u],
  ['漏標休市日', (root) => { const { options } = inputsOf(root, 'ep998'); options.closedDayNames = {}; fs.writeFileSync(cardPath(root, 'ep998', 'render-options.json'), jsonBytes(options)) }, /必須恰好是預測週不開市的 2026-10-09/u],
  ['休市日被列為交易日', (root) => {
    const { card, options } = inputsOf(root, 'ep998')
    card.dates.prediction_sessions = [...card.dates.prediction_sessions, '2026-10-09']
    card.dates.prediction_end = '2026-10-09'
    options.closedDayNames = {}
    writeCardInputs(root, 'ep998', { card, options })
  }, /2026-10-09 在 prediction_sessions，但官方日曆 .* 標為休市/u],
  ['少列一個交易日', (root) => {
    const { card, options } = inputsOf(root, 'ep998')
    card.dates.prediction_sessions = card.dates.prediction_sessions.filter((day) => day !== '2026-10-07')
    options.closedDayNames = { '2026-10-07': '國慶日', '2026-10-09': '國慶日' }
    writeCardInputs(root, 'ep998', { card, options })
  }, /2026-10-07 不在 prediction_sessions，但官方日曆 .* 沒有標休市/u],
  ['card-data 綁了 canonical', (root) => { const { card } = inputsOf(root, 'ep998'); card.generated_from['frozen-calls.json'] = '0'.repeat(64); writeCardInputs(root, 'ep998', { card }) }, /不得綁 frozen-calls\.json/u],
  ['來源路徑跳出集資料夾', (root) => { const { card } = inputsOf(root, 'ep998'); card.generated_from['../README.md'] = '0'.repeat(64); writeCardInputs(root, 'ep998', { card }) }, /generated_from 路徑不合法/u],
  ['來源出卡後換版', (root) => fs.appendFileSync(path.join(root, 'ep998/definition-lock.json'), ' '), /definition-lock\.json 與 card-data 綁的 SHA 不同/u],
  ['projection 不是同一次出卡', (root) => {
    const { card } = inputsOf(root, 'ep998')
    const projection = projectionFor(card, 'ep998')
    projection.drafted_at = '2026-10-02T12:00:00.000Z'
    writeCardInputs(root, 'ep998', { card, projection })
  }, /不是同一次出卡/u],
  ['projection 名單不同', (root) => {
    const { card } = inputsOf(root, 'ep998')
    const projection = projectionFor(card, 'ep998')
    projection.draft_roster.calls.reverse()
    writeCardInputs(root, 'ep998', { card, projection })
  }, /名單／順序與 card-data\.ranking 不同|quadrant 在 roster／card-data 不同/u],
  ['card-data 集號不符', (root) => { const { card } = inputsOf(root, 'ep998'); card.episode = 'EP999'; writeCardInputs(root, 'ep998', { card, projection: projectionFor({ ...card, episode: 'EP998' }, 'ep998') }) }, /card-data episode=EP999/u],
  ['card-data 已升格', (root) => { const { card } = inputsOf(root, 'ep998'); card.draft = false; writeCardInputs(root, 'ep998', { card }) }, /不是未升格草稿/u],
  ['card-data 沒綁當集日曆', (root) => { const { card } = inputsOf(root, 'ep998'); delete card.generated_from['research-mainline-trading-calendar-2026-10-02.json']; writeCardInputs(root, 'ep998', { card }) }, /缺當集官方日曆/u],
]
for (const [label, mutate, expected] of REFUSALS) {
  test(`預檢具名失敗且不動任何檔：${label}`, () => {
    const { root, review, cleanup } = buildRoot([EP998])
    try {
      // 先放一份「既有成品」：失敗後它必須原封不動。
      const cardDir = path.join(root, 'ep998', CARD_DIR)
      for (const name of outputNames(998)) fs.writeFileSync(path.join(cardDir, name), name.endsWith('.html') ? `<html ${DRAFT_MARKER}>舊草稿</html>\n` : `舊 ${name}`)
      mutate(root)
      const before = { ep: tree(path.join(root, 'ep998')), data: tree(path.join(root, 'data')) }
      const result = run(root, review, 'ep998')
      assert.equal(result.code, 1, `${label}: ${result.stdout}${result.stderr}`)
      assert.match(result.stderr, expected)
      assert.deepEqual({ ep: tree(path.join(root, 'ep998')), data: tree(path.join(root, 'data')) }, before)
      assert.ok(!fs.existsSync(review), 'review dir 不該被建立')
    } finally { cleanup() }
  })
}

test('集號層級拒絕：registry 沒有、不是週五、早於 EP60、review dir 放進集資料夾、參數不全', () => {
  const { root, review, cleanup } = buildRoot([EP998])
  try {
    const cases = [
      ['ep1001', /episode registry 裡 ep1001 不存在/u, 1],
      ['ep997', /不是週五集/u, 1],
      ['ep59', /早於 EP60/u, 1],
    ]
    for (const [episodeArg, expected, code] of cases) {
      const result = run(root, review, episodeArg)
      assert.equal(result.code, code, `${episodeArg}: ${result.stderr}`)
      assert.match(result.stderr, expected)
    }
    const inside = spawnSync(process.execPath, [CLI, '--episode', 'ep998', '--root', root, '--review-dir', path.join(root, 'ep998', 'review')], { encoding: 'utf8' })
    assert.equal(inside.status, 1)
    assert.match(inside.stderr, /review dir 不可放在集資料夾內/u)
    const usage = spawnSync(process.execPath, [CLI, '--root', root], { encoding: 'utf8' })
    assert.equal(usage.status, 2)
    assert.match(usage.stderr, /缺 --episode ep<N>/u)
    assert.ok(!fs.existsSync(path.join(root, 'ep998', 'review')))
  } finally { cleanup() }
})
