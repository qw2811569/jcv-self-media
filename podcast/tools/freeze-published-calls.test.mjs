import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const toolsDir = path.dirname(fileURLToPath(import.meta.url))
const podcastDir = path.resolve(toolsDir, '..')

// 凍結是不可逆的：published_at 一回填就啟動 append-only 鎖。
// 2026-08-21 之前來源是 `readdirSync(cardDir).find(f => f.endsWith('.html'))`，
// 也就是讓檔名排序決定要凍哪一張卡——目錄裡多一份舊版存檔就會凍到錯的來源，
// 連 card_html_sha256 一起錯，而且錯得不可逆。
function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'freeze-calls-'))
  fs.mkdirSync(path.join(root, 'tools'), { recursive: true })
  fs.mkdirSync(path.join(root, 'tools/lib'), { recursive: true })
  for (const f of ['freeze-published-calls.mjs']) {
    fs.copyFileSync(path.join(toolsDir, f), path.join(root, 'tools', f))
  }
  fs.copyFileSync(
    path.join(toolsDir, 'lib/biaotai-public-issuance.mjs'),
    path.join(root, 'tools/lib/biaotai-public-issuance.mjs'),
  )
  fs.cpSync(path.join(podcastDir, 'ep46'), path.join(root, 'ep46'), { recursive: true })
  return root
}

const run = (root, args = []) =>
  spawnSync(process.execPath, [path.join(root, 'tools/freeze-published-calls.mjs'), 'ep46', ...args], { encoding: 'utf8' })

const runEpisode = (root, episode, args = []) =>
  spawnSync(process.execPath, [path.join(root, 'tools/freeze-published-calls.mjs'), episode, ...args], { encoding: 'utf8' })

function writeJson(file, value) {
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`)
}

function sha256(file) {
  return createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}

function publicFixture(t, { zeroCall = false } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'freeze-public-issuance-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const tools = path.join(root, 'tools')
  const episodeDir = path.join(root, 'ep99')
  const cardDir = path.join(episodeDir, '下週族群風向')
  fs.mkdirSync(path.join(tools, 'lib'), { recursive: true })
  fs.mkdirSync(cardDir, { recursive: true })
  fs.copyFileSync(path.join(toolsDir, 'freeze-published-calls.mjs'), path.join(tools, 'freeze-published-calls.mjs'))
  fs.copyFileSync(
    path.join(toolsDir, 'lib/biaotai-public-issuance.mjs'),
    path.join(tools, 'lib/biaotai-public-issuance.mjs'),
  )

  fs.writeFileSync(path.join(episodeDir, 'editorial-thesis.md'), '# ABF thesis\n')
  writeJson(path.join(episodeDir, 'biaotai-scan.json'), { episode: 'EP99', evidence: [] })
  const peerSet = zeroCall ? ['8046'] : ['3037', '8046']
  writeJson(path.join(episodeDir, 'tdcc-large-holder-evidence.json'), {
    episode: 'EP99',
    stocks: peerSet.map((stockId) => ({
      stock_id: stockId,
      observations: [
        { date: '2026-08-21', computed_large_holder_pct: 50 },
        { date: '2026-08-28', computed_large_holder_pct: 51 },
      ],
    })),
  })

  const ambush = zeroCall ? [] : [{
    call_id: 'EP99-3037',
    stock_id: '3037',
    name: '欣興',
    scored: true,
    is_recommendation: true,
    selection_lane: 'thesis_led_editorial',
    model_eligibility: {
      formal_model_eligible: false,
      contributes_to_formal_model_alpha: false,
      exclusion_reason: '編輯研究主張，不列入 formal scanner alpha。',
    },
    public_role: '接棒候選',
    public_status: '正式預判',
    card_signal: '外資承接',
    display_quadrant: 1,
    evidence: {
      weekly_return_pct: 2.3,
      week_high_return_pct: 13.4,
      tdcc_start_pct: 50,
      tdcc_end_pct: 51,
      card_signal_number_fields: [],
    },
    why_now: 'ABF 需求從 GPU 向 ASIC 擴散。',
    why_this: '收盤漲幅低於同業，但籌碼仍承接。',
    catalyst: { date: '2026-09-03', event: 'Broadcom 法說' },
    invalidation: '2026-09-04 收盤未跑贏 TAIEX。',
    counter_evidence: ['週中曾漲逾一成，不是完全沒發動。'],
  }]
  const comparisons = [{
    stock_id: '8046',
    name: '南電',
    scored: false,
    is_recommendation: false,
    public_role: '產業錨點',
    public_status: '比較尺',
    card_signal: '驗需求、不追價',
    display_quadrant: 2,
    evidence: {
      weekly_return_pct: 9.2,
      week_high_return_pct: 12.8,
      tdcc_start_pct: 50,
      tdcc_end_pct: 51,
      card_signal_number_fields: [],
    },
  }]
  const projection = [
    ...ambush.map((row) => ({ kind: 'ambush', id: row.call_id })),
    ...comparisons.map((row) => ({ kind: 'comparison', id: row.stock_id })),
  ]
  const source = (rel) => ({ path: rel, sha256: sha256(path.join(episodeDir, rel)) })
  const issuance = {
    episode: 'EP99',
    status: 'finalized',
    issued_at: '2026-08-29',
    evidence_as_of: '2026-08-28',
    window: {
      evidence_start: '2026-08-21',
      evidence_end: '2026-08-28',
      entry_date: '2026-08-28',
      evaluation_start: '2026-08-31',
      evaluation_end: '2026-09-04',
      timezone: 'Asia/Taipei',
    },
    policy: {
      id: 'thesis-led-public-issuance',
      version: 'v1-2026-08-29',
      frozen_at: '2026-08-29',
      peer_set: peerSet,
      lane: 'thesis_led_editorial',
      formal_scanner_role: 'evidence_only',
      formal_scanner_alpha_included: false,
    },
    source_hashes: {
      research: source('editorial-thesis.md'),
      scan: source('biaotai-scan.json'),
      tdcc: source('tdcc-large-holder-evidence.json'),
    },
    thesis: { id: 'ep99-abf', sector: 'ABF 載板', claim: '下週驗證 ABF 是否續強。' },
    roles: { ambush_candidates: ambush, comparisons },
    card_projection: projection,
  }
  const finalization = {
    episode: 'EP99',
    issuance_sha256: null,
    source_hashes: issuance.source_hashes,
    exact_call_ids: ambush.map((row) => row.call_id),
    exact_comparison_stock_ids: comparisons.map((row) => row.stock_id),
    exact_projection_order: projection,
  }

  function seal() {
    writeJson(path.join(episodeDir, 'public-issuance.json'), issuance)
    finalization.issuance_sha256 = sha256(path.join(episodeDir, 'public-issuance.json'))
    finalization.source_hashes = structuredClone(issuance.source_hashes)
    finalization.exact_call_ids = issuance.roles.ambush_candidates.map((row) => row.call_id)
    finalization.exact_comparison_stock_ids = issuance.roles.comparisons.map((row) => row.stock_id)
    finalization.exact_projection_order = structuredClone(issuance.card_projection)
    writeJson(path.join(episodeDir, 'public-issuance-finalization.json'), finalization)
    writeJson(path.join(cardDir, 'card-data.json'), {
      episode: 'EP99',
      public_issuance_sha256: finalization.issuance_sha256,
      public_issuance_projection: issuance.card_projection,
    })
  }

  const formalHtml = zeroCall ? '' : '<div class="q-stock" data-stock-code="3037" data-source-status="未觸發"><div class="q-head"><span><span class="q-name">欣興</span> <span class="q-code">3037</span><span class="q-tag">正式預判</span></span><span class="q-price up">+2.3%</span></div><div class="q-sig">外資承接</div></div>'
  const matrixFormal = zeroCall ? '' : '<tr data-stock-code="3037"><td>欣興 3037</td><td>接棒候選</td></tr>'
  const htmlPath = path.join(cardDir, 'EP99-下週族群風向.html')
  fs.writeFileSync(htmlPath, `<!doctype html><html data-issued-at="2026-08-29"><body>
<section data-role="matrix"><table>${matrixFormal}<tr data-stock-code="8046"><td>南電 8046</td><td>產業錨點</td></tr></table></section>
<section data-role="quadrants"><p>觀察週 <span data-date="2026-08-31"></span>–<span data-date="2026-09-04"></span></p>
<article class="quad" data-quadrant="1"><h3>接棒候選</h3>${formalHtml}</article>
<article class="quad" data-quadrant="2"><h3>產業錨點</h3><div class="q-peer" data-stock-code="8046"><div class="q-head"><span><span class="q-name">南電</span> <span class="q-code">8046</span></span></div></div></article>
</section></body></html>`)
  writeJson(path.join(episodeDir, 'frozen-calls.json'), {
    episode: 'EP99',
    calls: ambush.map((row) => ({
      call_id: row.call_id,
      issuance_qualifiers: ['thesis_led_editorial_call', 'excluded_from_formal_model_alpha'],
    })),
  })
  seal()
  return { root, episodeDir, cardDir, htmlPath, issuance, finalization, seal }
}

test('卡目錄只有一份 html → 照常凍結', () => {
  const root = fixture()
  try {
    const result = run(root, ['--force'])
    assert.equal(result.status, 0, result.stderr || result.stdout)
    assert.match(result.stdout, /FROZEN/)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('formal card 不得因同集殘留 public-issuance 研究檔而被切到 editorial lane', () => {
  const root = fixture()
  try {
    writeJson(path.join(root, 'ep46/public-issuance.json'), { research_only: true })
    writeJson(path.join(root, 'ep46/public-issuance-finalization.json'), { research_only: true })
    const result = run(root, ['--force'])
    assert.equal(result.status, 0, result.stderr || result.stdout)
    const published = JSON.parse(fs.readFileSync(path.join(root, 'ep46/published-calls.json'), 'utf8'))
    assert.equal(published.forecast_role_policy, 'quadrants-v2')
    assert.equal(Object.hasOwn(published, 'public_issuance'), false)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('同一個卡目錄有兩份候選 → BLOCK，不得靠檔名排序決定凍誰', () => {
  const root = fixture()
  try {
    const cardDir = path.join(root, 'ep46/下週族群風向')
    const original = fs.readdirSync(cardDir).find((f) => f.endsWith('.html'))
    fs.copyFileSync(path.join(cardDir, original), path.join(cardDir, '000-archive-舊版-下週族群風向.html'))

    const result = run(root, ['--force'])
    assert.equal(result.status, 2, result.stdout)
    assert.match(result.stderr, /份族群風向卡，凍結來源不唯一/)
    assert.match(result.stderr, /000-archive-舊版-下週族群風向\.html/)

    // 明寫要凍哪一份就放行——擋的是「不知道凍到誰」，不是「目錄裡不准有第二份」
    const explicit = run(root, ['--force', '--card', `下週族群風向/${original}`])
    assert.equal(explicit.status, 0, explicit.stderr || explicit.stdout)
    assert.match(explicit.stdout, /FROZEN/)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

// Codex Round 2 打穿的是**跨目錄**版本：第一版先 `.find()` 挑一個目錄、再數該目錄內的 html，
// 所以兩個候選目錄各放一份有效卡時，檔案系統列舉順序就決定了凍哪一張，EXIT 0 FROZEN、零 ambiguity 訊號。
test('兩個候選目錄各一份卡 → 也要 BLOCK（唯一性必須是整集全域的）', () => {
  const root = fixture()
  try {
    const cardDir = path.join(root, 'ep46/下週族群風向')
    const original = fs.readdirSync(cardDir).find((f) => f.endsWith('.html'))
    const otherDir = path.join(root, 'ep46/表態備份')
    fs.mkdirSync(otherDir, { recursive: true })
    fs.copyFileSync(path.join(cardDir, original), path.join(otherDir, '舊版-下週族群風向.html'))

    const result = run(root, ['--force'])
    assert.equal(result.status, 2, result.stdout)
    assert.match(result.stderr, /份族群風向卡，凍結來源不唯一/)
    assert.match(result.stderr, /表態備份\/舊版-下週族群風向\.html/)

    // --card 吃 episode-relative path，跨目錄同名也分得開
    const explicit = run(root, ['--force', '--card', `下週族群風向/${original}`])
    assert.equal(explicit.status, 0, explicit.stderr || explicit.stdout)
    assert.match(explicit.stdout, /FROZEN/)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('thesis-led policy 必須明寫，snapshot 保留 issuance 權威鏈與 frozen qualifiers', (t) => {
  const fixture = publicFixture(t)

  const implicitOldPolicy = runEpisode(fixture.root, 'ep99')
  assert.notEqual(implicitOldPolicy.status, 0)
  assert.match(implicitOldPolicy.stderr, /must|必須明寫 --policy thesis-led-public-issuance-v1/i)

  const impersonatedOldPolicy = runEpisode(fixture.root, 'ep99', ['--policy', 'quadrants-v2'])
  assert.notEqual(impersonatedOldPolicy.status, 0)
  assert.match(impersonatedOldPolicy.stderr, /必須明寫 --policy thesis-led-public-issuance-v1/)

  const accepted = runEpisode(fixture.root, 'ep99', ['--policy', 'thesis-led-public-issuance-v1'])
  assert.equal(accepted.status, 0, accepted.stderr || accepted.stdout)
  const published = JSON.parse(fs.readFileSync(path.join(fixture.episodeDir, 'published-calls.json'), 'utf8'))
  assert.equal(published.forecast_role_policy, 'thesis-led-public-issuance-v1')
  assert.equal(published.public_issuance.issuance_sha256, fixture.finalization.issuance_sha256)
  assert.equal(published.public_issuance.policy.lane, 'thesis_led_editorial')
  assert.deepEqual(published.public_issuance.exact_projection, fixture.finalization.exact_projection_order)
  assert.deepEqual(published.calls.map((row) => row.call_id), ['EP99-3037'])
  assert.deepEqual(published.calls[0].issuance_qualifiers, [
    'thesis_led_editorial_call',
    'excluded_from_formal_model_alpha',
  ])
  assert.equal(published.calls.some((row) => row.code === '8046'), false)
  assert.ok(published.disclosure.length > 0)
  assert.ok(published.disclosure.every((row) => row.layer === 'comparison_context'))
  assert.match(published.scoring_basis, /比較尺.*不算推薦.*不進命中率/)
})

test('thesis-led policy id/version 不得靠 CLI 名稱冒充', async (t) => {
  for (const [name, mutate] of [
    ['wrong id', (issuance) => { issuance.policy.id = 'formal-scanner-renamed-as-public-issuance' }],
    ['future version', (issuance) => { issuance.policy.version = 'v2' }],
  ]) {
    await t.test(name, (st) => {
      const fixture = publicFixture(st)
      mutate(fixture.issuance)
      fixture.seal()
      const result = runEpisode(fixture.root, 'ep99', ['--policy', 'thesis-led-public-issuance-v1'])
      assert.notEqual(result.status, 0)
      assert.match(result.stderr, /不得冒用名稱/)
    })
  }
})

test('HTML q-stock 對 finalized calls 的增刪與 comparison 偷進 calls 全部 BLOCK', async (t) => {
  await t.test('delete formal call', (st) => {
    const fixture = publicFixture(st)
    const html = fs.readFileSync(fixture.htmlPath, 'utf8')
      .replace(/<div class="q-stock"[\s\S]*?<\/div>\s*<\/div>/, '')
    fs.writeFileSync(fixture.htmlPath, html)
    const result = runEpisode(fixture.root, 'ep99', ['--policy', 'thesis-led-public-issuance-v1'])
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /HTML q-stock 必須 exact 等於 finalization\.exact_call_ids/)
  })

  await t.test('add undeclared formal call', (st) => {
    const fixture = publicFixture(st)
    const html = fs.readFileSync(fixture.htmlPath, 'utf8').replace(
      '</article>\n</section>',
      '<div class="q-stock" data-stock-code="9999"><div><span class="q-name">加入股</span><span class="q-code">9999</span></div><div class="q-sig">未授權</div></div></article>\n</section>',
    )
    fs.writeFileSync(fixture.htmlPath, html)
    const result = runEpisode(fixture.root, 'ep99', ['--policy', 'thesis-led-public-issuance-v1'])
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /HTML q-stock 必須 exact 等於 finalization\.exact_call_ids/)
  })

  await t.test('comparison q-peer masquerades as q-stock', (st) => {
    const fixture = publicFixture(st)
    const html = fs.readFileSync(fixture.htmlPath, 'utf8')
      .replace('class="q-peer" data-stock-code="8046"', 'class="q-stock" data-stock-code="8046"')
    fs.writeFileSync(fixture.htmlPath, html)
    const result = runEpisode(fixture.root, 'ep99', ['--policy', 'thesis-led-public-issuance-v1'])
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /HTML q-stock 必須 exact 等於 finalization\.exact_call_ids/)
  })
})

test('thesis-led finalized 0-call 合法，舊 policy 的空母體仍 BLOCK', (t) => {
  const fixture = publicFixture(t, { zeroCall: true })
  const accepted = runEpisode(fixture.root, 'ep99', ['--policy', 'thesis-led-public-issuance-v1'])
  assert.equal(accepted.status, 0, accepted.stderr || accepted.stdout)
  const published = JSON.parse(fs.readFileSync(path.join(fixture.episodeDir, 'published-calls.json'), 'utf8'))
  assert.deepEqual(published.public_issuance.exact_call_ids, [])
  assert.deepEqual(published.calls, [])
  assert.match(accepted.stdout, /0 檔（finalized no-call）/)

  fs.rmSync(path.join(fixture.episodeDir, 'public-issuance.json'))
  fs.rmSync(path.join(fixture.episodeDir, 'public-issuance-finalization.json'))
  const legacyEmpty = runEpisode(fixture.root, 'ep99', ['--force'])
  assert.notEqual(legacyEmpty.status, 0)
  assert.match(legacyEmpty.stderr, /thesis-led card／policy 需要 public-issuance\.json 與 finalization/)
})
