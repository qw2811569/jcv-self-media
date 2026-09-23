#!/usr/bin/env node
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test, { after } from 'node:test'

import { podcastDir } from './lib/episode-artifacts.mjs'

const generator = path.join(import.meta.dirname, 'gen-sector-card.mjs')
const scanPath = path.join(podcastDir, 'ep49/sector-board.json')
const productionDataPath = path.join(podcastDir, 'ep49/本週族群榜/card-data.json')
const productionVerdictPath = path.join(podcastDir, 'ep49/本週族群榜/card-verdict.json')
const scratch = fs.mkdtempSync(path.join(path.dirname(productionDataPath), '.editorial-test-'))
const fallbackEpisode = 900000 + (process.pid % 90000)
const fallbackEpisodeLabel = `EP${fallbackEpisode}`
const fallbackEpisodeDir = path.join(podcastDir, `ep${fallbackEpisode}`)
const scratchVerdict = path.join(scratch, 'card-verdict.json')
fs.copyFileSync(productionVerdictPath, scratchVerdict)
fs.mkdirSync(fallbackEpisodeDir)
const fallbackScan = JSON.parse(fs.readFileSync(path.join(podcastDir, 'ep51/sector-board.json'), 'utf8'))
fallbackScan.episode = fallbackEpisode
fs.writeFileSync(path.join(fallbackEpisodeDir, 'sector-board.json'), `${JSON.stringify(fallbackScan)}\n`)
const fallbackBrief = JSON.parse(fs.readFileSync(path.join(podcastDir, 'ep51/audience-brief.json'), 'utf8'))
fallbackBrief.episode = fallbackEpisodeLabel
after(() => {
  fs.rmSync(scratch, { recursive: true, force: true })
  fs.rmSync(fallbackEpisodeDir, { recursive: true, force: true })
})

const productionData = JSON.parse(fs.readFileSync(productionDataPath, 'utf8'))
const structurallyValidData = structuredClone(productionData)
structurallyValidData.card_verdict_path = path.relative(podcastDir, scratchVerdict)

function runValidation(data, extraArgs = []) {
  const editorialPath = path.join(scratch, `card-data-${Math.random().toString(36).slice(2)}.json`)
  fs.writeFileSync(editorialPath, `${JSON.stringify(data, null, 2)}\n`)
  const result = spawnSync(process.execPath, [
    generator,
    '--episode', 'ep49',
    '--scan', scanPath,
    '--editorial', editorialPath,
    '--validate-only', 'true',
    ...extraArgs,
  ], { cwd: podcastDir, encoding: 'utf8' })
  return { status: result.status, output: `${result.stdout}${result.stderr}` }
}

function runFallbackValidation(nextCheckpoint) {
  fs.writeFileSync(path.join(fallbackEpisodeDir, 'sector-board.json'), `${JSON.stringify(fallbackScan)}\n`)
  const brief = structuredClone(fallbackBrief)
  const scope = brief.carousel_scopes.find((item) => item.scope === '本週族群榜')
  scope.next_public_checkpoint = nextCheckpoint
  fs.writeFileSync(path.join(fallbackEpisodeDir, 'audience-brief.json'), `${JSON.stringify(brief, null, 2)}\n`)
  const result = spawnSync(process.execPath, [
    generator,
    '--episode', `ep${fallbackEpisode}`,
    '--validate-only', 'true',
  ], { cwd: podcastDir, encoding: 'utf8' })
  return { status: result.status, output: `${result.stdout}${result.stderr}` }
}

function runPresentationValidation(mutator = () => {}) {
  const scan = structuredClone(fallbackScan)
  mutator(scan.board.presentation)
  fs.writeFileSync(path.join(fallbackEpisodeDir, 'sector-board.json'), `${JSON.stringify(scan)}\n`)
  const brief = structuredClone(fallbackBrief)
  fs.writeFileSync(path.join(fallbackEpisodeDir, 'audience-brief.json'), `${JSON.stringify(brief, null, 2)}\n`)
  const result = spawnSync(process.execPath, [
    generator,
    '--episode', `ep${fallbackEpisode}`,
    '--validate-only', 'true',
  ], { cwd: podcastDir, encoding: 'utf8' })
  return { status: result.status, output: `${result.stdout}${result.stderr}` }
}

test('default output 固定進本週族群榜子目錄；顯式 --out-dir 仍原樣尊重', () => {
  const defaultResult = runValidation(structurallyValidData)
  assert.equal(defaultResult.status, 0, defaultResult.output)
  const defaultPayload = JSON.parse(defaultResult.output)
  assert.equal(defaultPayload.output_dir, path.join(podcastDir, 'ep49', '本週族群榜'))
  assert.deepEqual(defaultPayload.would_write.map((file) => path.basename(file)), [
    'EP49-本週族群榜-2026-08-26.html',
    'EP49-本週族群榜-2026-08-26.jpg',
  ])

  const explicitDir = path.join(scratch, 'explicit-output')
  const explicitResult = runValidation(structurallyValidData, ['--out-dir', explicitDir])
  assert.equal(explicitResult.status, 0, explicitResult.output)
  assert.equal(JSON.parse(explicitResult.output).output_dir, explicitDir)
})

test('sector card root 與 runtime gate 都鎖 data-role=sector_board', () => {
  const source = fs.readFileSync(generator, 'utf8')
  assert.match(source, /id="card" data-role="sector_board"/u)
  assert.match(source, /getAttribute\('data-role'\) !== 'sector_board'/u)
})

test('fallback 卡從 audience brief 帶入完整日期的公開下一關', () => {
  const checkpoint = '2026-09-03(Thu) 收盤再看：前段能否續強，欣興是否脫離壓力列。'
  const result = runFallbackValidation(checkpoint)
  assert.equal(result.status, 0, result.output)
  const payload = JSON.parse(result.output)
  assert.equal(payload.audience_checkpoint, checkpoint)
  assert.match(payload.audience_brief_sha256, /^[a-f0-9]{64}$/u)
})

test('fallback 公開下一關缺完整日期或日期星期寫錯都 fail closed', () => {
  for (const checkpoint of [
    '下一個交易日再看前段能否續強。',
    '2026-09-03(Fri) 收盤再看前段能否續強。',
  ]) {
    const result = runFallbackValidation(checkpoint)
    assert.notEqual(result.status, 0)
    assert.match(result.output, /至少要有一個 YYYY-MM-DD\(Ddd\) 完整日期|日期星期不一致/u)
  }
})

test('EP51 presentation 用逐檔產品 tag，且強弱 bar 共用單一絕對報酬尺度', () => {
  const result = runPresentationValidation()
  assert.equal(result.status, 0, result.output)
  const payload = JSON.parse(result.output)
  assert.equal(payload.bar_scale_max, 31.44)
  assert.deepEqual(payload.canonical_rows.map((row) => [row.id, row.businessTag, row.barWidth]), [
    ['3141', '顯示驅動IC', '100.0'],
    ['6510', '測試介面', '89.6'],
    ['6933', 'AI／HPC伺服器', '86.9'],
    ['3324', '散熱模組', '82.3'],
    ['7711', '伺服器平台', '80.3'],
    ['2455', '光通訊磊晶', '79.1'],
    ['6538', '精密網版', '77.1'],
    ['3037', 'ABF載板', '39.2'],
    ['7751', '封裝散熱設備', '41.8'],
    ['6446', '血液腫瘤新藥', '49.4'],
  ])
  assert.equal(payload.boundary, '十檔產品分屬不同子鏈；價格同向不等於同一主線。')
})

test('presentation 主標必須是結論，產品 tag 缺檔或沒有證據都 fail closed', () => {
  for (const [mutator, expected] of [
    [(presentation) => { presentation.headline = '這三天還站著的是誰？' }, /headline 必須是主結論/u],
    [(presentation) => { presentation.product_tags.pop() }, /product_tags ID／順序/u],
    [(presentation) => { presentation.product_tags[0].evidence.url = 'http://example.com' }, /evidence\.url 必須是 https/u],
    [(presentation) => { presentation.product_tags[0].evidence.url = 'https://example.com' }, /url 不在公司官網/u],
    [(presentation) => { presentation.product_tags[0].evidence.supports_public_label = '半導體' }, /supports_public_label 必須等於公開 tag/u],
  ]) {
    const result = runPresentationValidation(mutator)
    assert.notEqual(result.status, 0)
    assert.match(result.output, expected)
  }
})

test('合法 EP49 editorial 保留 canonical 前七後三並通過五檔 exact rank／return 與 weak set gate', () => {
  const result = runValidation(structurallyValidData)
  assert.equal(result.status, 0, result.output)
  assert.match(result.output, /"status": "PASS"/u)
  assert.match(result.output, /"businessTag": "生技／佣金／家品"/u)
})

test('actual 族群榜不需要 cover 欄位，單張資料仍可驗證', () => {
  const data = structuredClone(structurallyValidData)
  assert.equal(Object.hasOwn(data, 'cover'), false)
  const generatorSource = fs.readFileSync(generator, 'utf8')
  assert.doesNotMatch(generatorSource, /renderCoverCard|coverHtmlPath|coverImagePath/u)
  assert.match(generatorSource, /wrote: \[htmlPath, imagePath\]/u)
  const result = runValidation(data)
  assert.equal(result.status, 0, result.output)
  assert.match(result.output, /"status": "PASS"/u)
})

test('排行頁必須保留後續驗證點', () => {
  const data = structuredClone(structurallyValidData)
  data.next_checkpoint = ''
  const result = runValidation(data)
  assert.notEqual(result.status, 0)
  assert.match(result.output, /editorial\.next_checkpoint 不得為空/u)
})

test('business_tags 少一檔或改順序都 fail closed', () => {
  const data = structuredClone(structurallyValidData)
  data.business_tags.reverse()
  const result = runValidation(data)
  assert.notEqual(result.status, 0)
  assert.match(result.output, /business_tags ID／順序必須等於 canonical 前七後三/u)
})

test('光鼎標籤缺 IGBT／SiC 就 fail closed', () => {
  const data = structuredClone(structurallyValidData)
  data.business_tags.find((item) => item.stock_id === '6226').business_tag = 'LED／功率半導體'
  const result = runValidation(data)
  assert.notEqual(result.status, 0)
  assert.match(result.output, /business_tag 6226 缺 truth_guard 必顯詞「IGBT」/u)
})

test('鼎元標籤把開發中寫成量產就 fail closed', () => {
  const data = structuredClone(structurallyValidData)
  data.business_tags.find((item) => item.stock_id === '2426').business_tag = '100G PD；200G開發量產'
  const result = runValidation(data)
  assert.notEqual(result.status, 0)
  assert.match(result.output, /business_tag 2426 命中 truth_guard 禁詞「量產」/u)
})

test('五檔同向訊號的 canonical rank 漂移就 fail closed', () => {
  const data = structuredClone(structurallyValidData)
  data.strong_signal.members[4].rank = 40
  const result = runValidation(data)
  assert.notEqual(result.status, 0)
  assert.match(result.output, /strong_signal 3081 rank 與 canonical 不一致/u)
})

test('五檔同向訊號的 canonical return 漂移就 fail closed', () => {
  const data = structuredClone(structurallyValidData)
  data.strong_signal.members[4].return_pct = 11.48
  const result = runValidation(data)
  assert.notEqual(result.status, 0)
  assert.match(result.output, /strong_signal 3081 return 與 canonical 不一致/u)
})

test('壓力訊號必須逐檔等於 canonical weak set', () => {
  const data = structuredClone(structurallyValidData)
  data.pressure_signal.stock_ids = ['6715', '6108', '3665']
  const result = runValidation(data)
  assert.notEqual(result.status, 0)
  assert.match(result.output, /pressure_signal 必須等於 canonical weak set/u)
})

test('判讀邊界可按當集證據直述，不強迫未公開的不存在判定', () => {
  const data = structuredClone(structurallyValidData)
  data.boundary = '兩檔同漲，其他強股分布在不同產業'
  const result = runValidation(data)
  assert.equal(result.status, 0, result.output)
  assert.equal(JSON.parse(result.output).boundary, data.boundary)
})

test('判讀邊界空白或誇大覆蓋仍 fail closed', () => {
  for (const boundary of ['', '  ', null, '只有兩檔同漲', 'Top40 都有共同訂單']) {
    const data = structuredClone(structurallyValidData)
    data.boundary = boundary
    const result = runValidation(data)
    assert.notEqual(result.status, 0)
    assert.match(result.output, /editorial\.boundary (?:不得為空|不得寫 Top40／Top50／只有)/u)
  }
})

test('公開文案出現 Top40／Top50／只有就 fail closed', () => {
  for (const headline of [
    '目前確認 Top40 五檔光收發同向',
    '目前確認 Top50 五檔光收發同向',
    '目前確認只有五檔光收發同向',
  ]) {
    const data = structuredClone(structurallyValidData)
    data.headline = headline
    const result = runValidation(data)
    assert.notEqual(result.status, 0)
    assert.match(result.output, /不得寫 Top40／Top50／只有/u)
  }
})

test('來源檔 hash 漂移就 fail closed', () => {
  const data = structuredClone(structurallyValidData)
  data.sources.product_research.sha256 = '0'.repeat(64)
  const result = runValidation(data)
  assert.notEqual(result.status, 0)
  assert.match(result.output, /product_research hash mismatch/u)
})

test('每個公開 business tag 都要有同檙籤的第一方來源', () => {
  const data = structuredClone(structurallyValidData)
  data.official_sources = data.official_sources.filter((source) => source.source_id !== 'company-3665')
  const result = runValidation(data)
  assert.notEqual(result.status, 0)
  assert.match(result.output, /business_tags\.3665 缺可核對的第一方來源/u)
})

test('強訊號公開角色標籤也要有第一方來源', () => {
  const data = structuredClone(structurallyValidData)
  const source = data.official_sources.find((item) => item.source_id === 'company-3081')
  source.supports_public_labels = ['III-V 元件']
  const result = runValidation(data)
  assert.notEqual(result.status, 0)
  assert.match(result.output, /strong_signal\.role_groups\[0\] 缺可核對的第一方來源/u)
})

test('公司官網來源不得指到第三方 domain', () => {
  const data = structuredClone(structurallyValidData)
  const source = data.official_sources.find((item) => item.source_id === 'company-6715')
  source.urls[0] = 'https://example.com/communication/'
  const result = runValidation(data)
  assert.notEqual(result.status, 0)
  assert.match(result.output, /URL 不在公司官網 lintestech\.com/u)
})

test('產品階段 truth guard 必須同時留已知與未知邊界', () => {
  const data = structuredClone(structurallyValidData)
  delete data.business_tags.find((item) => item.stock_id === '2426').truth_guard.stage_boundary
  const result = runValidation(data)
  assert.notEqual(result.status, 0)
  assert.match(result.output, /business_tag 2426 truth_guard\.stage_boundary/u)
})

test('光鼎公開 tag 不得退回過時的「布局」口徑', () => {
  const data = structuredClone(structurallyValidData)
  data.business_tags.find((item) => item.stock_id === '6226').business_tag = 'LED；功率半導體布局'
  const result = runValidation(data)
  assert.notEqual(result.status, 0)
  assert.match(result.output, /business_tag 6226 缺 truth_guard 必顯詞/u)
})
