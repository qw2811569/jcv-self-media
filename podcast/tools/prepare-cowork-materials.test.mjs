import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { prepareCoworkMaterials, resolveMaterialCandidates, resolveMaterialDocuments } from './prepare-cowork-materials.mjs'
import { seasonWeeks, writeSeason, roadmapMarkdown } from './testlib/industry-season-fixture.mjs'

// 週三 fixture：課綱消費端跑的是完整課表檢查，所以這裡要備齊 25 週課表、roadmap、overview、
// valuation 與 chain 原件。先進封裝同層是 2330／3711／AMKR——AMKR 不是髒資料，是真的海外角色。
function wedFixture(t, { week = 1, chainless = false } = {}) {
  const { root, write } = fixture(t, 'wed')
  const airDate = week === 1 ? '2026-09-09' : '2026-09-16'
  write('episode-registry.json', { episodes: { ep53: { air_date: airDate, slot_type: 'wed' } } })
  write('產業地圖/data/overview.json', { chain_files: ['advanced-packaging.json'] })
  const chainRef = write('產業地圖/data/chains/advanced-packaging.json', {
    id: 'advanced-packaging',
    title: '先進封裝',
    sources: [
      { id: 'amkor-q2-2026', organization: 'Amkor', title: 'Q2 2026 Earnings Call', url: 'https://amkor.com/ir/q2-2026', tier: 'primary' },
      { id: 'tsmc-3dfabric', organization: 'TSMC', title: '3DFabric', url: 'https://tsmc.com/3dfabric', tier: 'primary' },
    ],
    competition: {
      members: [
        { order: 1, name: '台積電', ticker: '2330', source_ids: ['tsmc-3dfabric'] },
        { order: 2, name: '日月光投控', ticker: '3711', source_ids: [] },
        { order: 3, name: 'Amkor', ticker: 'AMKR', source_ids: ['amkor-q2-2026'] },
      ],
    },
  })
  writeSeason(root, {
    companies: [
      { ticker: '2330', name: '台積電', chains: ['advanced-packaging'], status: 'ready', pending_reason: null, metrics: {} },
      { ticker: '3711', name: '日月光投控', chains: ['advanced-packaging'], status: 'ready', pending_reason: null, metrics: {} },
      { ticker: 'AMKR', name: 'Amkor', chains: ['advanced-packaging'], status: 'overseas', pending_reason: '海外掛牌，無台股口徑。', metrics: {} },
      { ticker: '3081', name: '聯亞', chains: ['optical-interconnect'], status: 'ready', pending_reason: null, metrics: {} },
    ],
    weeks: seasonWeeks({
      1: {
        chain_id: 'advanced-packaging',
        topic_id: 'advanced-packaging',
        topic_label: '先進封裝（1/3）',
        purpose: 'first_pass',
        valuation_focus: '3711',
        valuation_scope: ['advanced-packaging'],
        valuation_gap: 'Amkor AMKR 是海外掛牌，沒有台股口徑。',
      },
      2: {
        topic_id: 'optical-interconnect',
        topic_label: '光通訊／矽光子（支線）',
        purpose: 'practicum',
        valuation_focus: '3081',
        valuation_scope: ['optical-interconnect'],
        valuation_gap: '',
      },
    }),
  })
  write('data/industry-map-series-state.json', {
    episodes: [{
      episode: 'ep53',
      air_date: airDate,
      chain_id: chainless ? null : 'advanced-packaging',
      chain_ref: chainless ? null : { role: 'chain', ...chainRef },
    }],
  })
  write('ep53/editorial-intake.preclose.json', { tracking_universe: [{ stock_id: '3037' }] })
  write('holdings-disclosure-ledger.json', {
    states: ['持倉', '已下車'],
    events: [{ code: '8046', state: '持倉', effective_date: '2026-09-01', episode: 'EP51', source: 'owner' }],
  })
  return { root, write, airDate }
}

function fixture(t, slot = 'fri') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cowork-materials-test-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const write = (relative, value) => {
    const full = path.join(root, relative)
    fs.mkdirSync(path.dirname(full), { recursive: true })
    const bytes = JSON.stringify(value)
    fs.writeFileSync(full, bytes)
    return { path: relative, sha256: crypto.createHash('sha256').update(bytes).digest('hex') }
  }
  write('episode-registry.json', { episodes: { ep52: { air_date: '2026-09-04', slot_type: slot } } })
  return { root, write }
}

test('接棒候補進入時仍供原主線資料，不把舊同業只留在散文', (t) => {
  const { root, write } = wedFixture(t, { week: 2, chainless: true })
  const file = path.join(root, 'data/industry-map-curriculum.json')
  const season = JSON.parse(fs.readFileSync(file, 'utf8'))
  season.weeks[1].purpose = 'cross_chain'
  season.weeks[1].revisit_of = 'W01'
  write('data/industry-map-curriculum.json', season)
  fs.writeFileSync(path.join(root, 'industry-map-roadmap.md'), roadmapMarkdown(season.weeks))
  const result = resolveMaterialCandidates({ podcastRoot: root, episodeArg: 'ep53' })
  // 2330／3711 未列在W02範圍，也不在追蹤或持倉中，只能來自W01延續。
  assert.ok(result.stockIds.includes('2330'))
  assert.ok(result.stockIds.includes('3711'))
  assert.ok(result.stockIds.includes('3081'))
  assert.ok(result.externalPeers.some((item) => item.ticker === 'AMKR'))
})

test('載板深化週自動加入三家ABF原料，封測僅作前次備查', (t) => {
  const { root, write } = wedFixture(t, { week: 2, chainless: true })
  const season = JSON.parse(fs.readFileSync(path.join(root, 'data/industry-map-curriculum.json')))
  Object.assign(season.weeks[1], { purpose: 'cross_chain', revisit_of: 'W01', valuation_scope: ['abf-substrate'], valuation_focus: '8046' })
  write('data/industry-map-curriculum.json', season)
  fs.writeFileSync(path.join(root, 'industry-map-roadmap.md'), roadmapMarkdown(season.weeks))
  const valuation = JSON.parse(fs.readFileSync(path.join(root, '產業地圖/data/valuation.json')))
  for (const [ticker, name] of [['3037','欣興'], ['8046','南電'], ['3189','景碩']]) {
    valuation.companies.push({ ticker, name, chains: ['abf-substrate'], status: 'ready',
      metrics: { PE: { status: 'ready' }, PB: { status: 'ready' }, PS: { status: 'ready' } } })
  }
  write('產業地圖/data/valuation.json', valuation)
  const result = resolveMaterialCandidates({ podcastRoot: root, episodeArg: 'ep53' })
  for (const ticker of ['3037', '8046', '3189', '3711']) assert.ok(result.stockIds.includes(ticker), ticker)
  assert.equal(result.stockIds.filter(ticker => ticker === '8046').length, 1)
})

test('EP53 單一 prepare 會交同批來源给 news producer，EP52 保留舊流程', async (t) => {
  const { root, write } = wedFixture(t)
  write('ep53/research-mainline-candidate-universe-2026-09-09.json', {
    episode: 'ep53', selection_date: '2026-09-09', candidates: [{ stock_id: '6223', disposition: 'SCREENED_OUT' }],
  })
  let newsOptions
  const result = await prepareCoworkMaterials({
    podcastRoot: root, episodeArg: 'ep53', fetchedAt: '2026-09-09T08:00:00Z',
    collect: async () => ({ manifestPath: 'fixture' }),
    collectNews: async (options) => { newsOptions = options; return { manifestPath: 'news-fixture' } },
  })
  assert.equal(result.newsResult.manifestPath, 'news-fixture')
  assert.equal(newsOptions.fetchedAt, '2026-09-09T08:00:00Z')
  assert.equal(newsOptions.asOfDate, '2026-09-09')
  assert.deepEqual(newsOptions.stockIds, ['2330', '3037', '3711', '6223', '8046'])
  assert.deepEqual(newsOptions.selectionContext.source_refs, result.selection.sourceRefs)
})

// Codex 反證 1：既有候選池存在時，當週機械課綱的同層仍要進研究原料。
// 舊版的 universe 分支直接 return，Wednesday peers 整批消失，而且不會有任何訊息。
test('既有候選池不會吃掉當週課綱同層：universe＋課綱＋ledger＋tracking 取聯集', (t) => {
  const { root, write } = wedFixture(t)
  write('ep53/research-mainline-candidate-universe-2026-09-09.json', {
    episode: 'ep53', selection_date: '2026-09-09', candidates: [{ stock_id: '6223', disposition: 'SCREENED_OUT' }],
  })
  const plan = resolveMaterialCandidates({ podcastRoot: root, episodeArg: 'ep53' })
  assert.deepEqual(plan.stockIds, ['2330', '3037', '3711', '6223', '8046'])
  assert.deepEqual(plan.membership['6223'], ['current_universe:SCREENED_OUT'])
  assert.deepEqual(plan.membership['3711'], ['industry_peer', 'valuation_scope'])
  assert.deepEqual(plan.membership['8046'], ['ledger_holding'])
  assert.deepEqual(plan.membership['3037'], ['tracking_universe'])
  // 正式候選池原件沒有被改寫：它只是被讀進來當研究原料。
  const universe = JSON.parse(fs.readFileSync(path.join(root, 'ep53/research-mainline-candidate-universe-2026-09-09.json'), 'utf8'))
  assert.deepEqual(universe.candidates, [{ stock_id: '6223', disposition: 'SCREENED_OUT' }])
})

// Codex 反證 2：AMKR 是先進封裝真正的同層角色。舊版把它丟給四碼 validator，整條 prepare 直接 throw。
test('海外同業不被台股四碼 parser 拒絕，也不混進台股 collector：保留官方研究參照與缺口', (t) => {
  const { root } = wedFixture(t)
  const plan = resolveMaterialCandidates({ podcastRoot: root, episodeArg: 'ep53' })
  assert.deepEqual(plan.stockIds, ['2330', '3037', '3711', '8046'])
  for (const id of plan.stockIds) assert.match(id, /^\d{4}$/u)
  assert.equal(plan.stockIds.includes('AMKR'), false)

  const amkor = plan.externalPeers.find((peer) => peer.ticker === 'AMKR')
  assert.ok(amkor, `AMKR 不得靜默消失：${JSON.stringify(plan.externalPeers)}`)
  assert.equal(amkor.name, 'Amkor')
  assert.deepEqual(amkor.membership, ['industry_peer', 'valuation_scope'])
  assert.deepEqual(amkor.research_refs.map((ref) => ref.url), ['https://amkor.com/ir/q2-2026'])
  assert.ok(amkor.gaps.some((gap) => /不從 TaiwanStock API 取/u.test(gap)))
  assert.ok(amkor.gaps.some((gap) => /海外掛牌，無台股口徑。/u.test(gap)))
  assert.match(plan.coverage, /本週同層含海外角色 AMKR/u)
})

// Codex 反證 3：支線週沒有 reviewed chain 檔。舊版的「缺唯一 chain_ref」直接擋死整條供料。
test('chain_ref 是 null 的支線週照樣供料：研究名單改由本週估值範圍決定', (t) => {
  const { root } = wedFixture(t, { week: 2, chainless: true })
  const plan = resolveMaterialCandidates({ podcastRoot: root, episodeArg: 'ep53' })
  assert.deepEqual(plan.stockIds, ['3037', '3081', '8046'])
  assert.deepEqual(plan.membership['3081'], ['valuation_scope'])
  // 沒有 chain 檔就是沒有：不得借別條鏈的同層頂替。
  assert.equal(plan.stockIds.includes('2330'), false)
  assert.equal(plan.stockIds.includes('3711'), false)
  assert.deepEqual(plan.externalPeers, [])
  assert.equal(plan.sourceRefs.some((ref) => /chains\//u.test(ref.path)), false)
})

test('支線週的 state 還留著 chain_ref 就 fail closed，不得借別條鏈的教材身分', (t) => {
  const { root, write, airDate } = wedFixture(t, { week: 2 })
  assert.equal(airDate, '2026-09-16')
  write('data/industry-map-series-state.json', {
    episodes: [{
      episode: 'ep53',
      air_date: airDate,
      chain_id: null,
      chain_ref: { role: 'chain', path: '產業地圖/data/chains/advanced-packaging.json', sha256: 'x'.repeat(64) },
    }],
  })
  assert.throws(
    () => resolveMaterialCandidates({ podcastRoot: root, episodeArg: 'ep53' }),
    /沒有 reviewed chain 檔，本集 chain_ref 必須是 null/u,
  )
})

test('完整候選含排除案例，沒有硬編 EP52 股票', async (t) => {
  const { root, write } = fixture(t)
  const ids = ['3026', '2327', '2492', '2472', '6223', '2360', '2368', '6510', '6683', '6515', '6217']
  write('ep52/research-mainline-candidate-universe-2026-09-04.json', {
    episode: 'ep52', selection_date: '2026-09-04',
    candidates: ids.map((stock_id) => ({ stock_id, disposition: 'SCREENED_OUT' })),
  })
  let invoked
  const result = await prepareCoworkMaterials({ podcastRoot: root, episodeArg: 'ep52', collect: async (options) => {
    invoked = options
    return { manifest: { candidates: ids }, manifestPath: 'fixture' }
  } })
  assert.deepEqual(invoked.stockIds, ids.sort())
  assert.equal(invoked.write, true)
  assert.equal(invoked.asOfDate, '2026-09-04')
  assert.equal(result.selection.sourceRefs.length, 2)
  assert.deepEqual(invoked.selectionContext.membership['6217'], ['current_universe:SCREENED_OUT'])
})

test('週三同層＋ledger持倉＋追蹤，1120風控價和2026年份不解析成股票', (t) => {
  const { root, write } = wedFixture(t)
  write('ep53/editorial-intake.preclose.json', { tracking_universe: [{ stock_id: '8046' }] })
  write('holdings-disclosure-ledger.json', {
    states: ['持倉', '已下車'], events: [
      { code: '8046', state: '持倉', effective_date: '2026-09-01', episode: 'EP51', source: 'owner', note: '風控價1120，2026年' },
      { code: '8086', state: '持倉', effective_date: '2026-09-01', episode: 'EP51', source: 'owner' },
      { code: '9999', state: '已下車', effective_date: '2026-09-01', episode: 'EP51', source: 'owner' },
    ],
  })
  const plan = resolveMaterialCandidates({ podcastRoot: root, episodeArg: 'ep53' })
  assert.deepEqual(plan.stockIds, ['2330', '3711', '8046', '8086'])
  assert.deepEqual(plan.membership['8046'], ['ledger_holding', 'tracking_universe'])
})

test('Friday 未發研究池能先產原料，不把既有強弱樣本當成新的四象限預測', (t) => {
  const { root, write } = fixture(t)
  write('ep52/editorial-intake.late-start.json', {
    market_candidates: { top: [{ stock_id: '1234' }], bottom: [{ stock_id: '5678' }] },
    tracking_universe: [{ stock_id: '1234' }, { stock_id: '8046' }],
  })
  const plan = resolveMaterialCandidates({ podcastRoot: root, episodeArg: 'ep52' })
  assert.deepEqual(plan.stockIds, ['1234', '5678', '8046'])
  assert.match(plan.coverage, /不是四象限預測/u)
})

test('present-invalid universe 不得降級 fallback', (t) => {
  const { root, write } = fixture(t)
  write('ep52/research-mainline-candidate-universe-2026-09-04.json', { episode: 'ep50', candidates: [] })
  assert.throws(() => resolveMaterialCandidates({ podcastRoot: root, episodeArg: 'ep52' }), /身分或候選/u)
})

test('來源改變會留下不同 SHA 供 cache 指紋使用', (t) => {
  const { root, write } = fixture(t)
  const relative = 'ep52/research-mainline-candidate-universe-2026-09-04.json'
  const universe = { episode: 'ep52', selection_date: '2026-09-04', candidates: [{ stock_id: '3026', reason: 'A' }] }
  write(relative, universe)
  const before = resolveMaterialCandidates({ podcastRoot: root, episodeArg: 'ep52' })
  universe.candidates[0].reason = 'B'
  write(relative, universe)
  const after = resolveMaterialCandidates({ podcastRoot: root, episodeArg: 'ep52' })
  assert.deepEqual(before.stockIds, after.stockIds)
  assert.notEqual(before.sourceRefs[1].sha256, after.sourceRefs[1].sha256)
})

test('研究 brief 被主筆消費後，prepare fail-closed 不得晚到覆寫', async (t) => {
  const { root, write } = fixture(t)
  write('ep52/editorial-intake.late-start.json', {
    candidate_union: [{ stock_id: '3026' }], tracking_universe: [],
  })
  write('ep52/cowork/source-freeze.json', {
    schema_version: 'podcast-source-freeze/v1', episode: 'ep52', created_at: '2026-09-18T10:00:00Z',
  })
  await assert.rejects(
    () => prepareCoworkMaterials({ podcastRoot: root, episodeArg: 'ep52', collect: async () => ({ manifestPath: 'must-not-run' }) }),
    /SOURCE_FREEZE_BLOCKED/u,
  )
})

test('單一 prepare 真會呼叫文件 producer：只用 MOPS 公告檔名，不猜 URL', async (t) => {
  const { root, write } = fixture(t)
  const raw = write('ep52/editorial-intake-sources/preclose/mops.json', { events: [
    { stock_id: '3026', name: '禾伸堂', presentation_files_zh: ['302620260527M001.pdf'] },
    { stock_id: '3026', name: '禾伸堂', presentation_files_zh: ['302620260904M001.pdf'] },
    { stock_id: '9999', name: '不在研究集合', presentation_files_zh: ['999920260904M001.pdf'] },
  ] })
  write('ep52/editorial-intake.preclose.json', {
    source_receipts: [{ id: 'mops_conferences_1', ...raw }],
    candidate_union: [{ stock_id: '3026' }], tracking_universe: [],
  })
  const selection = resolveMaterialCandidates({ podcastRoot: root, episodeArg: 'ep52' })
  const sources = resolveMaterialDocuments({ podcastRoot: root, selection })
  assert.equal(sources.length, 2)
  assert.equal(sources[1].mops_filename, '302620260904M001.pdf')
  let called = false
  await prepareCoworkMaterials({
    podcastRoot: root, episodeArg: 'ep52', collect: async () => ({ manifestPath: 'fixture' }),
    collectDocuments: async (options) => { called = true; assert.deepEqual(options.sources, sources); return { manifestPath: 'documents' } },
  })
  assert.equal(called, true)
})

test('prepare → 真文件collector：保留原PDF bytes與SHA，預設零文字擷取／OCR衍生檔', async t => {
  const { root, write } = fixture(t)
  const raw = write('ep52/editorial-intake-sources/preclose/mops.json', { events: [
    { stock_id: '3026', name: '禾伸堂', presentation_files_zh: ['302620260904M001.pdf'] },
  ] })
  write('ep52/editorial-intake.preclose.json', {
    source_receipts: [{ id: 'mops_conferences_1', ...raw }], candidate_union: [{ stock_id: '3026' }], tracking_universe: [],
  })
  const { collectResearchDocuments } = await import('./collect-research-documents.mjs')
  const pdf = Buffer.from('%PDF-1.4\n% transport fixture, not investment evidence\n%%EOF')
  const result = await prepareCoworkMaterials({
    podcastRoot: root, episodeArg: 'ep52', collect: async () => ({ manifestPath: 'fixture' }),
    collectDocuments: options => {
      assert.equal(options.extract, undefined)
      return collectResearchDocuments({ ...options, fetchImpl: async () => new Response(pdf, { status: 200, headers: { 'content-type': 'application/pdf' } }) })
    },
  })
  const manifest = result.documentResult.manifest
  assert.deepEqual(manifest.gaps, [])
  assert.equal(manifest.documents.length, 1)
  const document = manifest.documents[0]
  assert.equal(document.extraction_status, 'NOT_RUN_COWORK_READS_ORIGINAL')
  assert.equal(document.extracted_path, null)
  assert.deepEqual(fs.readFileSync(path.join(root, document.pdf_path)), pdf)
  assert.ok(fs.readdirSync(path.join(root, 'data/raw')).every(name => name.endsWith('.pdf')))
})

test('研究補件擴充同業，保留正式候選池且補件SHA入快取', (t) => {
  const { root, write } = fixture(t)
  write('ep52/research-mainline-candidate-universe-2026-09-04.json', {
    episode: 'ep52', selection_date: '2026-09-04', candidates: [{ stock_id: '6223' }],
  })
  write('ep52/editorial-intake-sources/research/material-coverage.json', {
    episode: 'ep52', additional_companies: [{ stock_id: '8046', group: 'ABF' }],
  })
  const selection = resolveMaterialCandidates({ podcastRoot: root, episodeArg: 'ep52' })
  assert.deepEqual(selection.stockIds, ['6223', '8046'])
  assert.deepEqual(selection.membership['8046'], ['research_peer:ABF'])
  assert.ok(selection.sourceRefs.some((ref) => ref.path.endsWith('material-coverage.json')))
})

test('MOPS 官方 PPT/PPTX 原檔名保留且重複公告去重，不改成 PDF', (t) => {
  const { root, write } = fixture(t)
  const files = ['528420260903M001.pptx', '473920260909M001.pptx', '301420260901M001.ppt', '658420260819M002.pptx']
  const events = files.map((filename) => ({ stock_id: filename.slice(0, 4), name: 'fixture', presentation_files_zh: [filename] }))
  const raw = write('ep52/editorial-intake-sources/preclose/mops.json', { events: [...events, events[0]] })
  write('ep52/editorial-intake.preclose.json', {
    source_receipts: [{ id: 'mops_conferences_1', ...raw }],
    candidate_union: events.map(({ stock_id }) => ({ stock_id })), tracking_universe: [],
  })
  const selection = resolveMaterialCandidates({ podcastRoot: root, episodeArg: 'ep52' })
  const sources = resolveMaterialDocuments({ podcastRoot: root, selection })
  assert.deepEqual(sources.map((source) => source.mops_filename), [...files].sort())
  assert.ok(sources.every((source) => source.url === 'https://mopsov.twse.com.tw/server-java/FileDownLoad'))
  assert.ok(sources.every((source) => source.mops_filename.startsWith(source.stock_id) && source.roster_ref.sha256 === raw.sha256))
})

test('MOPS 新格式仍拒絕跨公司、路徑穿越與非允許副檔名', (t) => {
  const { root, write } = fixture(t)
  for (const filename of ['473920260909M001.pptx', '../528420260903M001.pptx', '528420260903M001.exe']) {
    const raw = write('ep52/editorial-intake-sources/preclose/mops.json', {
      events: [{ stock_id: '5284', name: 'fixture', presentation_files_zh: [filename] }],
    })
    write('ep52/editorial-intake.preclose.json', {
      source_receipts: [{ id: 'mops_conferences_1', ...raw }], candidate_union: [{ stock_id: '5284' }], tracking_universe: [],
    })
    const selection = resolveMaterialCandidates({ podcastRoot: root, episodeArg: 'ep52' })
    assert.throws(() => resolveMaterialDocuments({ podcastRoot: root, selection }), /MOPS 文件名與公司不符/u)
  }
})
