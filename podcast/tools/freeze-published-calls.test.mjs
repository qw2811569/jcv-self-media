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
const workspaceNodeModules = path.resolve(podcastDir, '..', 'node_modules')

function linkWorkspaceNodeModules(root) {
  fs.symlinkSync(workspaceNodeModules, path.join(root, 'node_modules'), 'dir')
}

// 凍結是不可逆的：published_at 一回填就啟動 append-only 鎖。
// 2026-08-21 之前來源是 `readdirSync(cardDir).find(f => f.endsWith('.html'))`，
// 也就是讓檔名排序決定要凍哪一張卡——目錄裡多一份舊版存檔就會凍到錯的來源，
// 連 card_html_sha256 一起錯，而且錯得不可逆。
function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'freeze-calls-'))
  linkWorkspaceNodeModules(root)
  fs.mkdirSync(path.join(root, 'tools'), { recursive: true })
  fs.mkdirSync(path.join(root, 'tools/lib'), { recursive: true })
  for (const f of ['freeze-published-calls.mjs']) {
    fs.copyFileSync(path.join(toolsDir, f), path.join(root, 'tools', f))
  }
  fs.copyFileSync(
    path.join(toolsDir, 'lib/biaotai-public-issuance.mjs'),
    path.join(root, 'tools/lib/biaotai-public-issuance.mjs'),
  )
  fs.copyFileSync(
    path.join(toolsDir, 'lib/forecast-role-stock-codes.mjs'),
    path.join(root, 'tools/lib/forecast-role-stock-codes.mjs'),
  )
  fs.copyFileSync(
    path.join(toolsDir, 'lib/forecast-role-rendered-text.mjs'),
    path.join(root, 'tools/lib/forecast-role-rendered-text.mjs'),
  )
  fs.copyFileSync(
    path.join(toolsDir, 'lib/hybrid-quadrant-selection.mjs'),
    path.join(root, 'tools/lib/hybrid-quadrant-selection.mjs'),
  )
  fs.copyFileSync(
    path.join(toolsDir, 'lib/research-mainline-strategy.mjs'),
    path.join(root, 'tools/lib/research-mainline-strategy.mjs'),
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
  linkWorkspaceNodeModules(root)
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
  fs.copyFileSync(
    path.join(toolsDir, 'lib/forecast-role-stock-codes.mjs'),
    path.join(tools, 'lib/forecast-role-stock-codes.mjs'),
  )
  fs.copyFileSync(
    path.join(toolsDir, 'lib/forecast-role-rendered-text.mjs'),
    path.join(tools, 'lib/forecast-role-rendered-text.mjs'),
  )
  fs.copyFileSync(
    path.join(toolsDir, 'lib/hybrid-quadrant-selection.mjs'),
    path.join(tools, 'lib/hybrid-quadrant-selection.mjs'),
  )
  fs.copyFileSync(
    path.join(toolsDir, 'lib/research-mainline-strategy.mjs'),
    path.join(tools, 'lib/research-mainline-strategy.mjs'),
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
<section data-role="cover"><p class="cover-sub">下週候選</p></section>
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

test('forecast role 的未宣告可見四碼代號必須在凍結前 BLOCK', async (t) => {
  await t.test('quadrants m-note 偷塞未宣告股票', (st) => {
    const fixture = publicFixture(st)
    const html = fs.readFileSync(fixture.htmlPath, 'utf8').replace(
      '</article>\n<article class="quad" data-quadrant="2">',
      '<p class="m-note">神達 3706｜未進榜觀察</p></article>\n<article class="quad" data-quadrant="2">',
    )
    fs.writeFileSync(fixture.htmlPath, html)
    const result = runEpisode(fixture.root, 'ep99', ['--policy', 'thesis-led-public-issuance-v1'])
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /forecast role.*3706/u)
  })

  await t.test('finalization 明列的 comparison 仍可出現在 forecast role', (st) => {
    const fixture = publicFixture(st)
    const result = runEpisode(fixture.root, 'ep99', ['--policy', 'thesis-led-public-issuance-v1'])
    assert.equal(result.status, 0, result.stderr || result.stdout)
  })

  await t.test('日期、千分位與帶單位數字不得誤判成股票代號', (st) => {
    const fixture = publicFixture(st)
    const html = fs.readFileSync(fixture.htmlPath, 'utf8').replace(
      '<section data-role="quadrants">',
      '<section data-role="quadrants"><p><span data-date>2026-08-31(Fri)</span>｜全市場 1,938 檔｜外資 +8,694 張｜樣本 3000 張</p>',
    )
    fs.writeFileSync(fixture.htmlPath, html)
    const result = runEpisode(fixture.root, 'ep99', ['--policy', 'thesis-led-public-issuance-v1'])
    assert.equal(result.status, 0, result.stderr || result.stdout)
  })

  await t.test('封面偷塞未宣告股票也必須 BLOCK', (st) => {
    const fixture = publicFixture(st)
    const html = fs.readFileSync(fixture.htmlPath, 'utf8').replace(
      '<p class="cover-sub">下週候選</p>',
      '<p class="cover-sub"><span class="o">下週候選，</span><br>6670 只看風險</p>',
    )
    fs.writeFileSync(fixture.htmlPath, html)
    const result = runEpisode(fixture.root, 'ep99', ['--policy', 'thesis-led-public-issuance-v1'])
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /forecast role.*6670/u)
  })

  await t.test('相鄰 inline 標籤拆開代號也必須 BLOCK', (st) => {
    const fixture = publicFixture(st)
    const html = fs.readFileSync(fixture.htmlPath, 'utf8').replace(
      '<section data-role="quadrants">',
      '<section data-role="quadrants"><p>參考 <span>66</span><span>70</span></p>',
    )
    fs.writeFileSync(fixture.htmlPath, html)
    const result = runEpisode(fixture.root, 'ep99', ['--policy', 'thesis-led-public-issuance-v1'])
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /forecast role.*6670/u)
  })

  await t.test('延遲 inline script 動態加入封面代號也必須 BLOCK', (st) => {
    const fixture = publicFixture(st)
    const html = fs.readFileSync(fixture.htmlPath, 'utf8').replace(
      '</body>',
      `<script>
setTimeout(() => document.querySelector('[data-role="cover"] .cover-sub').append(document.createTextNode(' 6670')), 250)
</script></body>`,
    )
    fs.writeFileSync(fixture.htmlPath, html)
    const result = runEpisode(fixture.root, 'ep99', ['--policy', 'thesis-led-public-issuance-v1'])
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /forecast role.*6670/u)
  })

  await t.test('超過 settle deadline 的 pending timer 必須 fail-closed', (st) => {
    const fixture = publicFixture(st)
    const html = fs.readFileSync(fixture.htmlPath, 'utf8').replace(
      '</body>',
      `<script>
setTimeout(() => document.querySelector('[data-role="cover"] .cover-sub').append(' 6670'), 5000)
</script></body>`,
    )
    fs.writeFileSync(fixture.htmlPath, html)
    const result = runEpisode(fixture.root, 'ep99', ['--policy', 'thesis-led-public-issuance-v1'])
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /freeze 前無法讀取 forecast role.*async state 未在 2000ms 內收斂/u)
  })

  await t.test('CSS pseudo-content 的可見代號也必須 BLOCK', (st) => {
    const fixture = publicFixture(st)
    const html = fs.readFileSync(fixture.htmlPath, 'utf8')
      .replace('<body>', '<body><style>.css-code::after { content: "6670"; }</style>')
      .replace('下週候選</p>', '下週候選<span class="css-code"></span></p>')
    fs.writeFileSync(fixture.htmlPath, html)
    const result = runEpisode(fixture.root, 'ep99', ['--policy', 'thesis-led-public-issuance-v1'])
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /forecast role.*6670/u)
  })

  for (const [label, css, markup] of [
    ['CSS marker', '.marker-code::marker { content: "6670 "; }', '<ul><li class="marker-code">風險</li></ul>'],
    ['CSS counter', '.counter-code { counter-reset: stock 6670; } .counter-code::after { content: counter(stock); }', '<span class="counter-code"></span>'],
  ]) {
    await t.test(`${label} 產生的可見代號也必須 BLOCK`, (st) => {
      const fixture = publicFixture(st)
      const html = fs.readFileSync(fixture.htmlPath, 'utf8')
        .replace('<body>', `<body><style>${css}</style>`)
        .replace('下週候選</p>', `下週候選${markup}</p>`)
      fs.writeFileSync(fixture.htmlPath, html)
      const result = runEpisode(fixture.root, 'ep99', ['--policy', 'thesis-led-public-issuance-v1'])
      assert.notEqual(result.status, 0)
      assert.match(result.stderr, /forecast role.*6670/u)
    })
  }

  await t.test('CSS 延遲動畫顯示代號時必須等完成再 BLOCK', (st) => {
    const fixture = publicFixture(st)
    const html = fs.readFileSync(fixture.htmlPath, 'utf8')
      .replace(
        '<body>',
        '<body><style>@keyframes show-code { to { opacity: 1; } } .animated-code { opacity: 0; animation: show-code .1s .5s forwards; }</style>',
      )
      .replace('下週候選</p>', '下週候選<span class="animated-code">6670</span></p>')
    fs.writeFileSync(fixture.htmlPath, html)
    const result = runEpisode(fixture.root, 'ep99', ['--policy', 'thesis-led-public-issuance-v1'])
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /forecast role.*6670/u)
  })

  await t.test('scheduler.postTask 延遲加入代號也必須 BLOCK', (st) => {
    const fixture = publicFixture(st)
    const html = fs.readFileSync(fixture.htmlPath, 'utf8').replace(
      '</body>',
      `<script>
scheduler.postTask(() => document.querySelector('[data-role="cover"] .cover-sub').append(' 6670'), { delay: 350 })
</script></body>`,
    )
    fs.writeFileSync(fixture.htmlPath, html)
    const result = runEpisode(fixture.root, 'ep99', ['--policy', 'thesis-led-public-issuance-v1'])
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /forecast role.*6670/u)
  })

  for (const [label, copy, expected] of [
    ['逗號串列', '參考 3706,6670', '3706,6670'],
    ['檔量詞', '參考 6670 檔', '6670'],
    ['年報語境', '參考 6670 年報', '6670'],
    ['全形代號', '參考 ３７０６', '3706'],
    ['零寬字元', '參考 66\u200B70', '6670'],
    ['variation selector', '參考 66\uFE0F70', '6670'],
    ['點號串兩碼', '參考 3706.6670', '3706,6670'],
  ]) {
    await t.test(`${label} 也不得逃過 freeze`, (st) => {
      const fixture = publicFixture(st)
      const html = fs.readFileSync(fixture.htmlPath, 'utf8').replace(
        '</article>\n<article class="quad" data-quadrant="2">',
        `<p class="m-note">${copy}</p></article>\n<article class="quad" data-quadrant="2">`,
      )
      fs.writeFileSync(fixture.htmlPath, html)
      const result = runEpisode(fixture.root, 'ep99', ['--policy', 'thesis-led-public-issuance-v1'])
      assert.notEqual(result.status, 0)
      assert.match(result.stderr, new RegExp(`forecast role.*${expected}`, 'u'))
    })
  }

  await t.test('裸年份語境不得假紅', (st) => {
    const fixture = publicFixture(st)
    const html = fs.readFileSync(fixture.htmlPath, 'utf8').replace(
      '<section data-role="quadrants">',
      '<section data-role="quadrants"><p>2026 上半年產能滿載｜2026 Q3 展望</p>',
    )
    fs.writeFileSync(fixture.htmlPath, html)
    const result = runEpisode(fixture.root, 'ep99', ['--policy', 'thesis-led-public-issuance-v1'])
    assert.equal(result.status, 0, result.stderr || result.stdout)
  })

  await t.test('連續四象限圈號不得被 NFKC 造出股票代號', (st) => {
    const fixture = publicFixture(st)
    const html = fs.readFileSync(fixture.htmlPath, 'utf8').replace(
      '<section data-role="quadrants">',
      '<section data-role="quadrants"><p>①②③④ 四格分類</p>',
    )
    fs.writeFileSync(fixture.htmlPath, html)
    const result = runEpisode(fixture.root, 'ep99', ['--policy', 'thesis-led-public-issuance-v1'])
    assert.equal(result.status, 0, result.stderr || result.stdout)
    assert.match(result.stdout, /FROZEN/u)
  })

  await t.test('opacity 0 的不可見代號不得假紅', (st) => {
    const fixture = publicFixture(st)
    const html = fs.readFileSync(fixture.htmlPath, 'utf8').replace(
      '<p class="cover-sub">下週候選</p>',
      '<p class="cover-sub">下週候選<span style="opacity:0">6670</span></p>',
    )
    fs.writeFileSync(fixture.htmlPath, html)
    const result = runEpisode(fixture.root, 'ep99', ['--policy', 'thesis-led-public-issuance-v1'])
    assert.equal(result.status, 0, result.stderr || result.stdout)
    assert.match(result.stdout, /FROZEN/u)
  })

  await t.test('隱藏祖先底下的 pseudo-content 不得假紅', (st) => {
    const fixture = publicFixture(st)
    const html = fs.readFileSync(fixture.htmlPath, 'utf8')
      .replace('<body>', '<body><style>.hidden-host { opacity: 0; } .hidden-pseudo::after { content: "6670"; }</style>')
      .replace('下週候選</p>', '下週候選<span class="hidden-host"><span class="hidden-pseudo"></span></span></p>')
    fs.writeFileSync(fixture.htmlPath, html)
    const result = runEpisode(fixture.root, 'ep99', ['--policy', 'thesis-led-public-issuance-v1'])
    assert.equal(result.status, 0, result.stderr || result.stdout)
    assert.match(result.stdout, /FROZEN/u)
  })

  await t.test('cross-clear timer ID 必須同步清掉 tracker state', (st) => {
    const fixture = publicFixture(st)
    const html = fs.readFileSync(fixture.htmlPath, 'utf8').replace(
      '</body>',
      `<script>
const intervalId = setInterval(() => {}, 5000)
clearTimeout(intervalId)
const timeoutId = setTimeout(() => {}, 5000)
clearInterval(timeoutId)
</script></body>`,
    )
    fs.writeFileSync(fixture.htmlPath, html)
    const result = runEpisode(fixture.root, 'ep99', ['--policy', 'thesis-led-public-issuance-v1'])
    assert.equal(result.status, 0, result.stderr || result.stdout)
    assert.match(result.stdout, /FROZEN/u)
  })

  await t.test('短整數部位的小數不得假紅', (st) => {
    const fixture = publicFixture(st)
    const html = fs.readFileSync(fixture.htmlPath, 'utf8').replace(
      '<section data-role="quadrants">',
      '<section data-role="quadrants"><p>誤差 0.1234%</p>',
    )
    fs.writeFileSync(fixture.htmlPath, html)
    const result = runEpisode(fixture.root, 'ep99', ['--policy', 'thesis-led-public-issuance-v1'])
    assert.equal(result.status, 0, result.stderr || result.stdout)
    assert.match(result.stdout, /FROZEN/u)
  })

  await t.test('四位整數部位但帶百分號的小數不得假紅', (st) => {
    const fixture = publicFixture(st)
    const html = fs.readFileSync(fixture.htmlPath, 'utf8').replace(
      '<section data-role="quadrants">',
      '<section data-role="quadrants"><p>誤差 1234.56%</p>',
    )
    fs.writeFileSync(fixture.htmlPath, html)
    const result = runEpisode(fixture.root, 'ep99', ['--policy', 'thesis-led-public-issuance-v1'])
    assert.equal(result.status, 0, result.stderr || result.stdout)
    assert.match(result.stdout, /FROZEN/u)
  })

  for (const [label, copy, expected] of [
    ['年份加年報', '2026 年報', '2026'],
    ['整數加股', '買超 1000 股', '1000'],
  ]) {
    await t.test(`${label} 維持刻意 fail-closed`, (st) => {
      const fixture = publicFixture(st)
      const html = fs.readFileSync(fixture.htmlPath, 'utf8').replace(
        '<section data-role="quadrants">',
        `<section data-role="quadrants"><p>${copy}</p>`,
      )
      fs.writeFileSync(fixture.htmlPath, html)
      const result = runEpisode(fixture.root, 'ep99', ['--policy', 'thesis-led-public-issuance-v1'])
      assert.notEqual(result.status, 0)
      assert.match(result.stderr, new RegExp(`forecast role.*${expected}`, 'u'))
    })
  }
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
