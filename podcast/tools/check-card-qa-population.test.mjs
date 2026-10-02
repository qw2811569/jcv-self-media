import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

const gate = path.join(import.meta.dirname, 'check-card-qa.mjs')

test('宣告的卡 HTML 若搬到 sources，整集 QA 不得只掃剩下的卡就 PASS', t => {
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'card-qa-missing-declared-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  const epDir = path.join(podcastDir, 'ep58')
  fs.mkdirSync(path.join(epDir, '下週族群風向', 'sources'), { recursive: true })
  fs.writeFileSync(path.join(epDir, 'card-qa.config.json'), JSON.stringify({ scopes: { friday_carousel: {} } }))
  fs.writeFileSync(path.join(epDir, 'deliverables.json'), JSON.stringify({
    artifacts: { friday_carousel: { source_html: '下週族群風向/card.html' } },
  }))
  fs.writeFileSync(path.join(epDir, '下週族群風向/sources/card.html'), '<div>原卡移入證據夾</div>')
  const result = spawnSync(process.execPath, [gate, 'ep58', '--podcast-dir', podcastDir], {
    encoding: 'utf8', timeout: 30_000,
  })
  assert.equal(result.status, 1)
  assert.match(`${result.stdout}${result.stderr}`, /宣告的卡 HTML 未進入視覺 QA 母體/u)
})

function makeFixture(t, { fileName, body }) {
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'card-qa-population-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  const epDir = path.join(podcastDir, 'ep45')
  fs.mkdirSync(epDir, { recursive: true })
  fs.writeFileSync(path.join(epDir, fileName), body)
  const result = spawnSync(process.execPath, [gate, 'ep45', '--podcast-dir', podcastDir], {
    cwd: path.dirname(podcastDir),
    encoding: 'utf8',
    timeout: 30_000,
  })
  return { result, all: `${result.stdout}${result.stderr}` }
}

function makeProseLineBreakFixture(t) {
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'card-qa-prose-line-break-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  const epDir = path.join(podcastDir, 'ep50')
  fs.mkdirSync(epDir, { recursive: true })
  const htmlPath = path.join(epDir, 'card.html')
  fs.writeFileSync(path.join(epDir, 'card-qa.config.json'), `${JSON.stringify({
    schema_version: 2,
    scopes: {
      prose_fixture: {
        allowed_canvas: [[1080, 1080]],
        prose_line_breaks: {
          selectors: ['.copy'],
          protected_phrases: ['哪條線', '仍在'],
          quantity_units: ['件'],
          check_single_glyph_lines: true,
        },
        font_integrity: TEST_PROSE_FONT_INTEGRITY,
      },
    },
    rhythm_groups: [],
    standalone_html: ['card.html'],
  }, null, 2)}\n`)
  fs.writeFileSync(path.join(epDir, 'deliverables.json'), `${JSON.stringify({
    artifacts: { prose_fixture: { html: 'card.html' } },
  }, null, 2)}\n`)
  const writeAndRun = (copy) => {
    fs.writeFileSync(htmlPath, `<!doctype html>
<meta charset="utf-8">
<style>
html, body { margin: 0; padding: 0; }
.card { width: 1080px; height: 1080px; overflow: hidden; position: relative; background: #f4eee1; }
.copy { position: absolute; left: 100px; top: 100px; font: 64px/1.4 sans-serif; color: #111; }
</style>
<div class="card" data-role="hostile"><div class="copy">${copy}</div></div>
`)
    const result = spawnSync(process.execPath, [gate, 'ep50', '--podcast-dir', podcastDir], {
      cwd: path.dirname(podcastDir),
      encoding: 'utf8',
      timeout: 30_000,
    })
    return { result, all: `${result.stdout}${result.stderr}` }
  }
  return { writeAndRun }
}

const FIXED_QUADRANT_LABELS = [
  '① 法人買＋價沒動',
  '② 法人買＋價已噴',
  '③ 外資投信雙賣＋股價貼近大盤',
  '④ 外資投信對做／背離',
]
const FIXED_Q1_RULE = '每個交易日至少一方買超 · 全週外資投信都買 · 週漲跌在 ±3% 內 · 產業確認'
const TEST_FRIDAY_FONT_INTEGRITY = {
  declarations: '68e66afdecfc8b2168773767036c3cccec67ffb2ada09544def3e5d48984ea7f',
  localFonts: '4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945',
  platformFonts: '07c56e5502404dbb6e458de8459e321356cd3b602fc724472d7099c0ec56d0d4',
  remoteResources: '4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945',
  systemFontFiles: [
    {
      postScriptNames: ['Helvetica'],
      path: '/System/Library/Fonts/Helvetica.ttc',
      sha256: '25eceb458d4baf628ee0b6a135a9f8ac5ec7b2826646720834bd2bf00dfc825a',
    },
    {
      postScriptNames: ['PingFangTC-Regular'],
      path: '/System/Library/AssetsV2/com_apple_MobileAsset_Font8/86ba2c91f017a3749571a82f2c6d890ac7ffb2fb.asset/AssetData/PingFang.ttc',
      sha256: '9ff3ce9439fe285cdabb46f9ceb46b1ac58f1ca07e6f4a764e8286db621a0af9',
    },
    {
      postScriptNames: ['STSongti-TC-Regular'],
      path: '/System/Library/Fonts/Supplemental/Songti.ttc',
      sha256: '6873ac2ccab5c2e74d87d6b690f3773098dd6a6238805363a3b3567f2caf6f47',
    },
    {
      postScriptNames: ['Times-Roman'],
      path: '/System/Library/Fonts/Times.ttc',
      sha256: '20e3dc89912f4b37f2c29add764855164efafb4c66ca32551d9eb52c7411c7c7',
    },
  ],
}
const TEST_PROSE_FONT_INTEGRITY = {
  declarations: '68e66afdecfc8b2168773767036c3cccec67ffb2ada09544def3e5d48984ea7f',
  localFonts: '4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945',
  platformFonts: '0288615d25423f888967faceabfb169a64c03bcee7f1cee78b3a3a6427b62659',
  remoteResources: '4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945',
  systemFontFiles: [{
    postScriptNames: ['PingFangTC-Regular'],
    path: '/System/Library/AssetsV2/com_apple_MobileAsset_Font8/86ba2c91f017a3749571a82f2c6d890ac7ffb2fb.asset/AssetData/PingFang.ttc',
    sha256: '9ff3ce9439fe285cdabb46f9ceb46b1ac58f1ca07e6f4a764e8286db621a0af9',
  }],
}
const HYBRID_PUBLIC_FORBIDDEN_PHRASES = [
  '最多兩檔',
  '第二席留現金',
  '本週兩席都留現金',
  '只留一席',
  '只發一席',
  '新埋伏策略',
  '研究選股',
  '供應鏈位置',
  '獲利品質',
  '預期差',
  '下週催化',
  '同層比較',
  '籌碼只能扣分或否決',
  '不能提名',
  '週一開盤→週五收盤',
  '對大盤尺',
  '個股報酬尺',
  '錄後新尺',
  '錄後改尺',
  '原尺',
  '新尺',
  '對主持人有利',
  '深挖',
]
const HYBRID_QUADRANT_FORBIDDEN_PHRASES = [
  '新進要週漲逾 20%',
  '外資投信各買超 500 張',
  '±5 個百分點內',
  '總報酬低於 5%',
]

function fridayCarouselHtml({
  matrixCodes = ['1111', '2222'],
  quadrantCodes = ['1111', '2222'],
  labels = FIXED_QUADRANT_LABELS,
  coverKicker = '全市場掃完2檔之後',
  coverWeek = '下週＝2026-08-31(Mon)–2026-09-04(Fri)',
  coverSub = '下週 2 檔，<span class="o">埋伏 0 檔；</span>其餘看風險。',
  peerCode = null,
  q1Rule = FIXED_Q1_RULE,
  extraForecastText = '',
  extraCss = '',
  extraScript = '',
} = {}) {
  const matrixRows = matrixCodes
    .map((code) => `<tr data-stock-code="${code}"><td>${code}</td><td>①</td></tr>`)
    .join('')
  const quadrants = labels.map((label, index) => {
    const code = quadrantCodes[index] ?? null
    const stock = code ? `<div class="q-stock" data-stock-code="${code}">${code}</div>` : ''
    const peer = index === 1 && peerCode ? `<div class="q-peer" data-stock-code="${peerCode}">${peerCode}</div>` : ''
    const rule = index === 0 ? `<div class="rule">${q1Rule}</div>` : ''
    return `<article data-quadrant="${index + 1}"><div class="quad-label">${label}</div>${rule}${stock}${peer}</article>`
  }).join('')
  return `<!doctype html>
<meta charset="utf-8">
<style>
html, body { margin: 0; padding: 0; }
.card { width: 1080px; height: 1080px; overflow: hidden; position: relative; background: #f4eee1; color: #171512; }
.card.dark { background: #23201b; color: #f4eee1; }
.copy, .cover-sub, table, .quad-list { position: absolute; left: 80px; top: 80px; font: 40px/1.4 sans-serif; }
.quad-list { display: grid; grid-template-columns: 1fr 1fr; gap: 30px; width: 900px; }
article { min-height: 240px; }
${extraCss}
</style>
<section class="card" data-role="cover"><div class="cover-kicker">${coverKicker}</div><div class="cover-week">${coverWeek}</div><div class="cover-sub">${coverSub}</div></section>
<section class="card" data-role="opening"><div class="copy">上週開獎</div></section>
<section class="card" data-role="matrix"><table>${matrixRows}</table></section>
<section class="card dark" data-role="quadrants"><div class="extra">${extraForecastText}</div><div class="quad-list">${quadrants}</div></section>
${extraScript}
`
}

function makeFridayContractFixture(t, { scopeRole = 'friday_carousel', episode = 'ep50' } = {}) {
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'card-qa-friday-contract-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  const epDir = path.join(podcastDir, episode)
  const cardDir = path.join(epDir, '下週族群風向')
  fs.mkdirSync(cardDir, { recursive: true })
  fs.writeFileSync(path.join(epDir, 'card-qa.config.json'), `${JSON.stringify({
    schema_version: 2,
    scopes: {
      [scopeRole]: {
        allowed_canvas: [[1080, 1080]],
        font_integrity: TEST_FRIDAY_FONT_INTEGRITY,
      },
    },
    rhythm_groups: [],
    standalone_html: [],
  }, null, 2)}\n`)
  fs.writeFileSync(path.join(epDir, 'deliverables.json'), `${JSON.stringify({
    artifacts: {
      [scopeRole]: { source_html: '下週族群風向/card.html' },
    },
  }, null, 2)}\n`)
  const writeAndRun = ({ frozenCodes = ['1111', '2222'], ...htmlOptions } = {}) => {
    fs.writeFileSync(path.join(cardDir, 'card.html'), fridayCarouselHtml(htmlOptions))
    fs.writeFileSync(path.join(epDir, 'frozen-calls.json'), `${JSON.stringify({
      calls: frozenCodes.map((code) => ({
        call_id: `EP50-${code}`,
        named_constituents: [`${code} 測試股`],
      })),
    }, null, 2)}\n`)
    const result = spawnSync(process.execPath, [gate, episode, '--podcast-dir', podcastDir], {
      cwd: path.dirname(podcastDir),
      encoding: 'utf8',
      timeout: 30_000,
    })
    return { result, all: `${result.stdout}${result.stderr}` }
  }
  return { writeAndRun }
}

test('EP56 legacy Q1 cannot pass the real carousel gate when research issuance is missing', (t) => {
  const { writeAndRun } = makeFridayContractFixture(t, { episode: 'ep56' })
  const { result, all } = writeAndRun()
  assert.equal(result.status, 1, all)
  assert.match(all, /缺正式 research-mainline issuance/)
  assert.match(all, /禁止退回 scanner Q1/)
})

function makeHybridProductionBranchFixture(t) {
  const sourcePodcastDir = path.resolve(import.meta.dirname, '..')
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'card-qa-hybrid-production-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  const copy = (rel) => {
    const source = path.join(sourcePodcastDir, rel)
    const target = path.join(podcastDir, rel)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.copyFileSync(source, target)
  }
  for (const rel of [
    'data/strategy-evaluation/research-mainline-shadow-index.json',
    'data/strategy-evaluation/research-mainline-shadow-policy-v1.json',
    // index active 是 v2（AMENDMENT）時，lineage 要讀 v2 與授權才回得到 v1。
    'data/strategy-evaluation/research-mainline-shadow-policy-v2.json',
    'data/strategy-evaluation/research-mainline-shadow-v2-amendment-authority-2026-09-25.json',
    'ep50/research-mainline-shadow-issuance.json',
    'ep50/research-mainline-candidate-universe-2026-08-30.json',
    'ep50/frozen-calls.json',
    'ep50/biaotai-scan.json',
    'ep50/market-pack.json',
    'ep50/selection-finalization.json',
    'ep50/verdicts.computed.json',
    'ep50/card-qa.config.json',
    'ep50/下週族群風向/card-data.json',
    'ep50/下週族群風向/EP50-下週族群風向.html',
  ]) copy(rel)
  fs.writeFileSync(path.join(podcastDir, 'ep50/deliverables.json'), `${JSON.stringify({
    artifacts: {
      friday_carousel: {
        source_html: '下週族群風向/EP50-下週族群風向.html',
      },
    },
  }, null, 2)}\n`)
  const htmlPath = path.join(podcastDir, 'ep50/下週族群風向/EP50-下週族群風向.html')
  const run = () => {
    const result = spawnSync(process.execPath, [gate, 'ep50', '--podcast-dir', podcastDir], {
      cwd: path.dirname(podcastDir),
      encoding: 'utf8',
      timeout: 30_000,
    })
    return { result, all: `${result.stdout}${result.stderr}` }
  }
  return { htmlPath, run, podcastDir, verdictsPath: path.join(podcastDir, 'ep50/verdicts.computed.json') }
}

const GOOD_HTML = `<!doctype html>
<meta charset="utf-8">
<style>
html, body { margin: 0; padding: 0; }
.card { width: 1080px; height: 1080px; overflow: hidden; position: relative; background: #f4eee1; }
.copy { position: absolute; left: 100px; top: 100px; font-size: 64px; color: #111; }
</style>
<div class="card"><div class="copy">合法 fixture</div></div>
`

test('正確 fixture：大寫／HTM canonical artifact 會真的跑 QA 並為綠', (t) => {
  const { result, all } = makeFixture(t, { fileName: 'card.HtM', body: GOOD_HTML })
  assert.equal(result.status, 0, all)
  assert.match(all, /PASS: 所有卡面通過視覺 QA/)
  assert.doesNotMatch(all, /視覺 QA 不適用/)
})

test('mutation：大寫 HTML 非空但沒有 .card 時必紅，不得變成空母體 N/A', (t) => {
  const { result, all } = makeFixture(t, {
    fileName: 'broken.HTML',
    body: '<!doctype html><p>這是非空但壞掉的卡面來源</p>\n',
  })
  assert.equal(result.status, 1, all)
  assert.match(all, /找不到任何 \.card 元素/)
  assert.doesNotMatch(all, /視覺 QA 不適用/)
})

test('editorial intake 原始 HTML 不得混進卡面 QA 母體', (t) => {
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'card-qa-source-exclusion-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  const epDir = path.join(podcastDir, 'ep45')
  fs.mkdirSync(path.join(epDir, 'editorial-intake-sources', 'late-start'), { recursive: true })
  fs.writeFileSync(path.join(epDir, 'card.html'), GOOD_HTML)
  fs.writeFileSync(
    path.join(epDir, 'editorial-intake-sources', 'late-start', 'mops.html'),
    '<!doctype html><p>官方原始頁面，不是卡片</p>\n',
  )

  const result = spawnSync(process.execPath, [gate, 'ep45', '--podcast-dir', podcastDir], {
    cwd: path.dirname(podcastDir),
    encoding: 'utf8',
    timeout: 30_000,
  })
  const all = `${result.stdout}${result.stderr}`
  assert.equal(result.status, 0, all)
  assert.match(all, /卡 HTML 1 份/)
  assert.doesNotMatch(all, /mops\.html/)
})

test('EP48–49 非 Friday 卡的長 interval 不得被 EP50 font async policy 回溯判紅', (t) => {
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'card-qa-non-friday-async-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  const epDir = path.join(podcastDir, 'ep49')
  fs.mkdirSync(epDir, { recursive: true })
  fs.writeFileSync(path.join(epDir, 'card-qa.config.json'), `${JSON.stringify({
    rhythm_groups: [],
    standalone_html: ['weekly.html'],
  }, null, 2)}\n`)
  fs.writeFileSync(
    path.join(epDir, 'weekly.html'),
    `${GOOD_HTML}<script>setInterval(() => {}, 5000)</script>`,
  )
  const result = spawnSync(process.execPath, [gate, 'ep49', '--podcast-dir', podcastDir], {
    cwd: path.dirname(podcastDir),
    encoding: 'utf8',
    timeout: 30_000,
  })
  const all = `${result.stdout}${result.stderr}`
  assert.equal(result.status, 0, all)
  assert.match(all, /PASS: 所有卡面通過視覺 QA/u)
})

test('EP50 opt-in browser gate：不可拆短語與數詞量詞跨實際行框時 FAIL，正常同列 PASS', (t) => {
  const { writeAndRun } = makeProseLineBreakFixture(t)

  const question = writeAndRun('真正留下哪<br>條線？')
  assert.equal(question.result.status, 1, question.all)
  assert.match(question.all, /不可拆短語換行[^\n]*哪／條線/u)

  const quantity = writeAndRun('本週共有四<br>件事')
  assert.equal(quantity.result.status, 1, quantity.all)
  assert.match(quantity.all, /數詞量詞拆行[^\n]*四／件/u)

  const adverb = writeAndRun('真正風險仍<br>在')
  assert.equal(adverb.result.status, 1, adverb.all)
  assert.match(adverb.all, /不可拆短語換行[^\n]*仍／在/u)

  const normal = writeAndRun('真正留下哪條線？本週共有四件事，風險仍在。')
  assert.equal(normal.result.status, 0, normal.all)
  assert.match(normal.all, /壞斷行 gate 實測 prose 1 塊/u)
  assert.match(normal.all, /PASS: 所有卡面通過視覺 QA/u)
})

test('固定下週族群表態：卡③、卡④ q-stock、frozen formal calls exact 相等才綠', (t) => {
  const { writeAndRun } = makeFridayContractFixture(t)
  const pass = writeAndRun()
  assert.equal(pass.result.status, 0, pass.all)
  assert.match(pass.all, /PASS: 所有卡面通過視覺 QA/u)

  const matrixDrift = writeAndRun({ matrixCodes: ['1111'] })
  assert.equal(matrixDrift.result.status, 1, matrixDrift.all)
  assert.match(matrixDrift.all, /卡③ codes 必須 exact 等於卡④ q-stock codes/u)

  const frozenDrift = writeAndRun({ frozenCodes: ['1111', '3333'] })
  assert.equal(frozenDrift.result.status, 1, frozenDrift.all)
  assert.match(frozenDrift.all, /卡④ q-stock codes 必須 exact 等於 frozen formal calls/u)
})

test('固定下週族群表態：comparison q-peer 填進四象限必紅', (t) => {
  const { writeAndRun } = makeFridayContractFixture(t)
  const peer = writeAndRun({ peerCode: '3333' })
  assert.equal(peer.result.status, 1, peer.all)
  assert.match(peer.all, /卡④ q-peer 必須為 0/u)
})

test('固定下週族群表態：舊研究角色文案塞四格的 negative fixture 必紅', (t) => {
  const { writeAndRun } = makeFridayContractFixture(t)
  const researchRoles = writeAndRun({
    labels: ['① 接棒候選', '② 產業錨點', '③ 高彈性', '④ 替代路徑'],
  })
  assert.equal(researchRoles.result.status, 1, researchRoles.all)
  assert.match(researchRoles.all, /固定系列四象限標籤漂移/u)
  assert.match(researchRoles.all, /接棒候選/u)
})

test('固定下週族群表態：第一象限不得把 A3 可反證門檻弱化成口號', (t) => {
  const { writeAndRun } = makeFridayContractFixture(t)
  const weakRule = writeAndRun({ q1Rule: '法人同買，股價尚未反映' })
  assert.equal(weakRule.result.status, 1, weakRule.all)
  assert.match(weakRule.all, /固定系列第一象限規則漂移/u)
  assert.match(weakRule.all, /每個交易日至少一方買超/u)
})

test('固定下週族群表態：封面下週檔數與四格總數不一致或缺席都必紅', (t) => {
  const { writeAndRun } = makeFridayContractFixture(t)
  const mismatch = writeAndRun({ coverKicker: '下週 3 檔正式名單' })
  assert.equal(mismatch.result.status, 1, mismatch.all)
  assert.match(mismatch.all, /封面檔數 3 與四格 q-stock 總數 2 不一致/u)

  const missing = writeAndRun({ coverKicker: '', coverSub: '接棒先看測試股，另外三檔只是比較尺。' })
  assert.equal(missing.result.status, 1, missing.all)
  assert.match(missing.all, /封面必須明寫「下週 N 檔」/u)
})

test('固定下週族群表態：kicker 半鎖公式與固定週期行漂移都必紅', (t) => {
  const { writeAndRun } = makeFridayContractFixture(t)
  const badKicker = writeAndRun({ coverKicker: '全市場掃出 2 檔' })
  assert.equal(badKicker.result.status, 1, badKicker.all)
  assert.match(badKicker.all, /kicker 必須句尾「之後」＋含數字＋不超過 14 字/u)

  const badWeek = writeAndRun({ coverWeek: '下週 2 檔｜2026-08-31(Mon)–2026-09-04(Fri)' })
  assert.equal(badWeek.result.status, 1, badWeek.all)
  assert.match(badWeek.all, /週期行必須以「下週＝」開頭/u)
})

test('固定下週族群表態：副標只能有一段橘色關鍵短語', (t) => {
  const { writeAndRun } = makeFridayContractFixture(t)
  const oneSpanTwoClaims = writeAndRun({
    coverSub: '<span class="o">下週 2 檔；兩檔已發動；</span>其餘看風險。',
  })
  assert.equal(oneSpanTwoClaims.result.status, 1, oneSpanTwoClaims.all)
  assert.match(oneSpanTwoClaims.all, /封面副標橘色只能標一個關鍵短語/u)

  const twoSpans = writeAndRun({
    coverSub: '下週 2 檔，<span class="o">埋伏 0 檔。</span><span class="o">兩檔已發動。</span>',
  })
  assert.equal(twoSpans.result.status, 1, twoSpans.all)
  assert.match(twoSpans.all, /封面副標橘色只能標一個關鍵短語：實際 2 段/u)

  const commaChainedAllOrange = writeAndRun({
    coverSub: '<span class="o">下週 2 檔，埋伏 0 檔，<br>兩檔已發動，其他只看風險。</span>',
  })
  assert.equal(commaChainedAllOrange.result.status, 1, commaChainedAllOrange.all)
  assert.match(commaChainedAllOrange.all, /封面副標橘色只能標一個關鍵短語：實際=/u)

  const onePhrase = writeAndRun({
    coverSub: '下週 2 檔，<span class="o">埋伏 0 檔。</span><br>兩檔已發動；其他只看風險。',
  })
  assert.equal(onePhrase.result.status, 0, onePhrase.all)
})

test('hybrid production branch：卡面埋伏數偏離 Q1 roster 時必紅', (t) => {
  const { htmlPath, run } = makeHybridProductionBranchFixture(t)
  const baseline = run()
  assert.equal(baseline.result.status, 0, baseline.all)

  const before = fs.readFileSync(htmlPath, 'utf8')
  for (const [label, needle, replacement, expected] of [
    [
      'cover',
      '下週 7 檔，<span class="o">埋伏 1 檔</span>；',
      '下週 7 檔，<span class="o">埋伏 9 檔</span>；',
      /hybrid 封面副標「埋伏 N 檔」必須 exact 綁定 Q1 roster 數 1/u,
    ],
    [
      'matrix',
      '① 1 檔・② 2 檔・③ 2 檔・④ 2 檔',
      '① 9 檔・② 2 檔・③ 2 檔・④ 2 檔',
      /hybrid 卡③「① N 檔」必須 exact 綁定 Q1 roster 數 1/u,
    ],
    [
      'ranking',
      '埋伏格 <span class="o">1 檔<\/span>',
      '埋伏格 <span class="o">9 檔<\/span>',
      /hybrid 卡④「埋伏格 N 檔」必須 exact 綁定 Q1 roster 數 1/u,
    ],
    [
      'matrix footer Q1',
      '<span>① 1 · ② 2 · ③ 2 · ④ 2<\/span>',
      '<span>① 9 · ② 2 · ③ 2 · ④ 2<\/span>',
      /hybrid 卡③象限數字 ① 9 必須 exact 綁定該格 q-stock 數 1/u,
    ],
    [
      'matrix note Q2',
      '① 1 檔・② 2 檔・③ 2 檔・④ 2 檔',
      '① 1 檔・② 9 檔・③ 2 檔・④ 2 檔',
      /hybrid 卡③象限數字 ② 9 必須 exact 綁定該格 q-stock 數 2/u,
    ],
    [
      'matrix title total',
      '下週 <span class="o">7 檔<\/span>籌碼',
      '下週 <span class="o">9 檔<\/span>籌碼',
      /hybrid 卡③標題「下週 N 檔」必須 exact 綁定四格 q-stock 總數 7/u,
    ],
    [
      'matrix footer punctuation escape',
      '<span>① 1 · ② 2 · ③ 2 · ④ 2<\/span>',
      '<span>① 9、② 2 · ③ 2 · ④ 2<\/span>',
      /hybrid 卡③頁腳數字帶象限數字 ① 9 必須 exact 綁定該格 q-stock 數 1/u,
    ],
    [
      'matrix footer unit escape',
      '<span>① 1 · ② 2 · ③ 2 · ④ 2<\/span>',
      '<span>① 9 席 · ② 2 · ③ 2 · ④ 2<\/span>',
      /hybrid 卡③頁腳數字帶象限數字 ① 9 必須 exact 綁定該格 q-stock 數 1/u,
    ],
    [
      'matrix footer deleted',
      '<span>① 1 · ② 2 · ③ 2 · ④ 2<\/span>',
      '<span><\/span>',
      /hybrid 卡③頁腳數字帶 必須完整且依序宣告 ①②③④/u,
    ],
  ]) {
    assert.equal(before.split(needle).length - 1, 1, `${label} mutation 必須精確命中一次 current copy`)
    fs.writeFileSync(htmlPath, before.replace(needle, replacement))
    assert.equal(fs.readFileSync(htmlPath, 'utf8').split(replacement).length - 1, 1, `${label} mutation 寫後必須回讀命中`)
    const mutation = run()
    assert.equal(mutation.result.status, 1, mutation.all)
    assert.match(mutation.all, expected)
    fs.writeFileSync(htmlPath, before)
  }
})

test('hybrid production branch：公開卡出現策略、尺規或門檻文字必紅', (t) => {
  const { htmlPath, run } = makeHybridProductionBranchFixture(t)
  const baseline = run()
  assert.equal(baseline.result.status, 0, baseline.all)

  const before = fs.readFileSync(htmlPath, 'utf8')
  const openingAnchor = '<section class="card cream" data-role="opening" aria-label="上週開獎">'
  const rankingAnchor = '<section class="card dark" data-role="quadrants" aria-label="下週機會與風險四象限">'
  assert.equal(before.split(openingAnchor).length - 1, 1, '卡② anchor 必須精確命中一次')
  assert.equal(before.split(rankingAnchor).length - 1, 1, '卡④ anchor 必須精確命中一次')
  const leaked = before
    .replace(openingAnchor, `${openingAnchor}<p>${HYBRID_PUBLIC_FORBIDDEN_PHRASES.join('｜')}</p>`)
    .replace(rankingAnchor, `${rankingAnchor}<p>${HYBRID_QUADRANT_FORBIDDEN_PHRASES.join('｜')}</p>`)
  fs.writeFileSync(htmlPath, leaked)
  const mutation = run()
  assert.equal(mutation.result.status, 1, mutation.all)
  for (const phrase of HYBRID_PUBLIC_FORBIDDEN_PHRASES) {
    assert.ok(mutation.all.includes(`hybrid 公開卡洩漏策略資產：「${phrase}」`), `${phrase}\n${mutation.all}`)
  }
  for (const phrase of HYBRID_QUADRANT_FORBIDDEN_PHRASES) {
    assert.ok(mutation.all.includes(`hybrid 卡④洩漏四格精確門檻：「${phrase}」`), `${phrase}\n${mutation.all}`)
  }
})

test('hybrid production branch：CSS pseudo-content 出現策略或尺規文字必紅', (t) => {
  const { htmlPath, run } = makeHybridProductionBranchFixture(t)
  const baseline = run()
  assert.equal(baseline.result.status, 0, baseline.all)

  const before = fs.readFileSync(htmlPath, 'utf8')
  const styleEnd = '</style>'
  assert.equal(before.split(styleEnd).length - 1, 1, 'style end anchor 必須精確命中一次')
  const pseudoCss = `
[data-role="opening"]::before { content: "對大盤尺"; position: absolute; left: 4px; top: 4px; }
[data-role="cover"]::before { content: "最多兩檔"; position: absolute; left: 4px; top: 34px; }
[data-role="matrix"]::before { content: "研究選股"; position: absolute; left: 4px; top: 64px; }
[data-role="quadrants"]::before { content: "新進要週漲逾 20%"; position: absolute; left: 4px; top: 94px; }
[data-role="quadrants"] .q-name::after { content: "本週兩個名額只用一格"; }
`
  fs.writeFileSync(htmlPath, before.replace(styleEnd, `${pseudoCss}${styleEnd}`))
  const mutation = run()
  assert.equal(mutation.result.status, 1, mutation.all)
  for (const phrase of ['對大盤尺', '最多兩檔', '研究選股']) {
    assert.ok(mutation.all.includes(`hybrid 公開卡洩漏策略資產：「${phrase}」`), `${phrase}\n${mutation.all}`)
  }
  assert.ok(
    mutation.all.includes('hybrid 卡④洩漏四格精確門檻：「新進要週漲逾 20%」'),
    mutation.all,
  )
  assert.match(mutation.all, /hybrid 公開卡不得用 CSS generated text 承載文案/u)
})

test('hybrid production branch：role 子樹外的 CSS pseudo-content 疊進卡面也必紅', (t) => {
  const { htmlPath, run } = makeHybridProductionBranchFixture(t)
  const baseline = run()
  assert.equal(baseline.result.status, 0, baseline.all)

  const before = fs.readFileSync(htmlPath, 'utf8')
  const styleEnd = '</style>'
  assert.equal(before.split(styleEnd).length - 1, 1, 'style end anchor 必須精確命中一次')
  const injected = '這格上限只放兩個名額，剩下的留著'
  const pseudoCss = `
body::after {
  content: "${injected}";
  position: absolute;
  left: 40px;
  top: 190px;
  z-index: 9999;
}
`
  fs.writeFileSync(htmlPath, before.replace(styleEnd, `${pseudoCss}${styleEnd}`))
  const mutation = run()
  assert.equal(mutation.result.status, 1, mutation.all)
  assert.match(mutation.all, /hybrid 公開卡不得用 CSS generated text 承載文案/u)
  assert.ok(mutation.all.includes(injected), mutation.all)
})

test('hybrid production branch：公開表面會攔 visibility 翻回與 role 外 DOM 文案', (t) => {
  const { htmlPath, run } = makeHybridProductionBranchFixture(t)
  const baseline = run()
  assert.equal(baseline.result.status, 0, baseline.all)

  const before = fs.readFileSync(htmlPath, 'utf8')
  const styleEnd = '</style>'
  const bodyAnchor = '<body data-subject="macro">'
  assert.equal(before.split(styleEnd).length - 1, 1, 'style end anchor 必須精確命中一次')
  assert.equal(before.split(bodyAnchor).length - 1, 1, 'body anchor 必須精確命中一次')
  const injected = '這格上限只放兩個位子，其他先留著'
  const cases = [
    {
      label: 'visibility hidden 祖先下重新顯示的 pseudo',
      css: `.outside-hidden{visibility:hidden;position:absolute;top:300px;left:80px;z-index:9999;font-size:28px}.outside-hidden::after{visibility:visible;content:"${injected}";}`,
      body: '<div class="outside-hidden"></div>',
      expected: /hybrid 公開卡不得用 CSS generated text 承載文案/u,
    },
    {
      label: 'role 子樹外的普通 DOM 文案',
      css: '.outside-dom{position:absolute;top:340px;left:80px;z-index:9999;font-size:28px}',
      body: `<div class="outside-dom">${injected}</div>`,
      expected: /hybrid 公開卡不得從 data-role 卡片外疊入可見 DOM 文案/u,
    },
  ]
  for (const { label, css, body, expected } of cases) {
    const mutated = before
      .replace(styleEnd, `${css}\n${styleEnd}`)
      .replace(bodyAnchor, `${bodyAnchor}\n${body}`)
    assert.notEqual(mutated, before, `${label} mutation 不得是 no-op`)
    fs.writeFileSync(htmlPath, mutated)
    const mutation = run()
    assert.equal(mutation.result.status, 1, `${label}\n${mutation.all}`)
    assert.match(mutation.all, expected)
    assert.ok(mutation.all.includes(injected), `${label}\n${mutation.all}`)
    fs.writeFileSync(htmlPath, before)
  }
})

test('hybrid production branch：QA 外距帶在出圖位移後也不得藏 DOM 或 pseudo 文案', (t) => {
  const { htmlPath, run } = makeHybridProductionBranchFixture(t)
  const baseline = run()
  assert.equal(baseline.result.status, 0, baseline.all)

  const before = fs.readFileSync(htmlPath, 'utf8')
  const styleEnd = '</style>'
  const bodyAnchor = '<body data-subject="macro">'
  assert.equal(before.split(styleEnd).length - 1, 1, 'style end anchor 必須精確命中一次')
  assert.equal(before.split(bodyAnchor).length - 1, 1, 'body anchor 必須精確命中一次')
  const injected = '這格上限只放兩個位子，其他先留著'
  const cases = [
    {
      label: 'role 外普通 DOM 放在 body padding 帶',
      css: '.padding-band-dom{position:absolute;top:4px;left:120px;z-index:9999;font-size:26px;line-height:30px}',
      body: `<div class="padding-band-dom">${injected}</div>`,
      expected: /hybrid 公開卡不得從 data-role 卡片外疊入可見 DOM 文案/u,
    },
    {
      label: 'body pseudo 放在 body padding 帶',
      css: `body::after{content:"${injected}";position:absolute;top:4px;left:120px;z-index:9999;font-size:26px;line-height:30px}`,
      body: '',
      expected: /hybrid 公開卡不得用 CSS generated text 承載文案/u,
    },
  ]
  for (const { label, css, body, expected } of cases) {
    let mutated = before.replace(styleEnd, `${css}\n${styleEnd}`)
    if (body) mutated = mutated.replace(bodyAnchor, `${bodyAnchor}\n${body}`)
    assert.notEqual(mutated, before, `${label} mutation 不得是 no-op`)
    fs.writeFileSync(htmlPath, mutated)
    const mutation = run()
    assert.equal(mutation.result.status, 1, `${label}\n${mutation.all}`)
    assert.match(mutation.all, expected)
    assert.ok(mutation.all.includes(injected), `${label}\n${mutation.all}`)
    fs.writeFileSync(htmlPath, before)
  }
})

test('hybrid production branch：會自行繪字或載入文字圖片的表面一律必紅', (t) => {
  const { htmlPath, run } = makeHybridProductionBranchFixture(t)
  const baseline = run()
  assert.equal(baseline.result.status, 0, baseline.all)

  const before = fs.readFileSync(htmlPath, 'utf8')
  const coverAnchor = '<section class="card cream" data-role="cover" aria-label="下週族群表態封面">'
  const styleEnd = '</style>'
  assert.equal(before.split(coverAnchor).length - 1, 1, 'cover anchor 必須精確命中一次')
  assert.equal(before.split(styleEnd).length - 1, 1, 'style end anchor 必須精確命中一次')
  const css = '.opaque-paint{position:absolute;left:80px;top:240px;width:320px;height:42px;z-index:9999;background-image:url("missing-raster.png")}'
  const surfaces = [
    '<img class="opaque-paint" src="missing-image.png" alt="ALT_LEAK">',
    '<input class="opaque-paint" value="VALUE_LEAK" placeholder="PLACEHOLDER_LEAK">',
    '<canvas class="opaque-paint"></canvas>',
    '<div class="opaque-paint"></div>',
  ].join('')
  const mutated = before
    .replace(styleEnd, `${css}\n${styleEnd}`)
    .replace(coverAnchor, `${coverAnchor}${surfaces}`)
  assert.notEqual(mutated, before, 'opaque paint mutation 不得是 no-op')
  fs.writeFileSync(htmlPath, mutated)
  const mutation = run()
  assert.equal(mutation.result.status, 1, mutation.all)
  assert.match(mutation.all, /hybrid 公開卡不得使用無法文字稽核的繪製表面/u)
  for (const token of ['img', 'input', 'canvas', 'background-image']) {
    assert.ok(mutation.all.includes(token), `${token}\n${mutation.all}`)
  }
})

test('hybrid production branch：URL pseudo 依實際可見性攔漏但不得假紅', (t) => {
  const { htmlPath, run } = makeHybridProductionBranchFixture(t)
  const baseline = run()
  assert.equal(baseline.result.status, 0, baseline.all)

  const before = fs.readFileSync(htmlPath, 'utf8')
  const styleEnd = '</style>'
  const bodyAnchor = '<body data-subject="macro">'
  const imageUrl = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='
  assert.equal(before.split(styleEnd).length - 1, 1, 'style end anchor 必須精確命中一次')
  assert.equal(before.split(bodyAnchor).length - 1, 1, 'body anchor 必須精確命中一次')

  const cases = [
    {
      label: 'host hidden 但 pseudo 翻回 visible',
      css: `.url-pseudo-host{visibility:hidden;position:absolute;left:10px;top:10px}.url-pseudo-host::after{content:"";visibility:visible;display:block;width:24px;height:24px;background-image:url("${imageUrl}")}`,
      body: '<div class="url-pseudo-host"></div>',
      status: 1,
      expected: /::after:background-image/u,
    },
    ...[
      ['display none', 'display:none'],
      ['visibility hidden', 'visibility:hidden'],
      ['opacity zero', 'opacity:0'],
    ].map(([label, hiddenRule]) => ({
      label,
      css: `.hidden-url-pseudo::after{content:url("${imageUrl}");${hiddenRule}}`,
      body: '<div class="hidden-url-pseudo"></div>',
      status: 0,
      expected: /PASS: 所有卡面通過視覺 QA/u,
    })),
    {
      label: 'opacity zero ancestor',
      css: `.hidden-url-parent{opacity:0}.hidden-url-child::after{content:url("${imageUrl}")}`,
      body: '<div class="hidden-url-parent"><div class="hidden-url-child"></div></div>',
      status: 0,
      expected: /PASS: 所有卡面通過視覺 QA/u,
    },
  ]

  for (const { label, css, body, status, expected } of cases) {
    const mutated = before
      .replace(styleEnd, `${css}\n${styleEnd}`)
      .replace(bodyAnchor, `${bodyAnchor}\n${body}`)
    assert.notEqual(mutated, before, `${label} mutation 不得是 no-op`)
    fs.writeFileSync(htmlPath, mutated)
    const mutation = run()
    assert.equal(mutation.result.status, status, `${label}\n${mutation.all}`)
    assert.match(mutation.all, expected, `${label}\n${mutation.all}`)
    fs.writeFileSync(htmlPath, before)
  }
})

test('hybrid production branch：layout.text 遺漏的 direct glyph 與新 pseudo 一律必紅', (t) => {
  const { htmlPath, run } = makeHybridProductionBranchFixture(t)
  const baseline = run()
  assert.equal(baseline.result.status, 0, baseline.all)

  const before = fs.readFileSync(htmlPath, 'utf8')
  const styleEnd = '</style>'
  const coverAnchor = '<section class="card cream" data-role="cover" aria-label="下週族群表態封面">'
  assert.equal(before.split(styleEnd).length - 1, 1, 'style end anchor 必須精確命中一次')
  assert.equal(before.split(coverAnchor).length - 1, 1, 'cover anchor 必須精確命中一次')
  const css = `
.direct-emphasis{text-emphasis-style:"★"}
.direct-hyphen{display:block;width:210px;font-size:40px;hyphens:manual;hyphenate-character:"6670"}
.future-scroll{display:flex;overflow-x:auto;width:160px;scroll-marker-group:after}
.future-scroll>span{display:block;flex:0 0 400px;scroll-snap-align:start}
.future-scroll>span::scroll-marker{content:"6670"}
.future-scroll::scroll-button(right){content:"6670"}
`
  const surfaces = '<span class="direct-emphasis">ABCD</span><span class="direct-hyphen">ABCDEF&shy;GHIJKL</span><span class="future-scroll"><span>WIDE</span></span>'
  const mutated = before
    .replace(styleEnd, `${css}${styleEnd}`)
    .replace(coverAnchor, `${coverAnchor}${surfaces}`)
  assert.notEqual(mutated, before, 'painted-string mutation 不得是 no-op')
  fs.writeFileSync(htmlPath, mutated)
  const mutation = run()
  assert.equal(mutation.result.status, 1, mutation.all)
  assert.match(mutation.all, /hybrid 公開卡不得使用無法文字稽核的繪製表面/u)
  for (const token of [
    'text-emphasis-style',
    'hyphenate-character',
    '::scroll-marker:content-without-layout-text',
    '::scroll-button',
  ]) {
    assert.ok(mutation.all.includes(token), `${token}\n${mutation.all}`)
  }

  const hidden = before
    .replace(styleEnd, `.hidden-direct{display:none;text-emphasis-style:"★";hyphenate-character:"6670"}\n${styleEnd}`)
    .replace(coverAnchor, `${coverAnchor}<span class="hidden-direct"></span>`)
  assert.notEqual(hidden, before, 'hidden direct-glyph control 不得是 no-op')
  fs.writeFileSync(htmlPath, hidden)
  const control = run()
  assert.equal(control.result.status, 0, control.all)
  assert.match(control.all, /PASS: 所有卡面通過視覺 QA/u)
})

test('hybrid production branch：四碼代號須有正向字元排列與正面 quad 幾何見證', (t) => {
  const { htmlPath, run } = makeHybridProductionBranchFixture(t)
  const baseline = run()
  assert.equal(baseline.result.status, 0, baseline.all)

  const before = fs.readFileSync(htmlPath, 'utf8')
  const styleEnd = '</style>'
  const coverAnchor = '<p class="cover-sub">'
  assert.equal(before.split(styleEnd).length - 1, 1, 'style end anchor 必須精確命中一次')
  assert.equal(before.split(coverAnchor).length - 1, 1, 'cover-sub anchor 必須精確命中一次')

  for (const { label, css = '', replacements = [], expected } of [
    {
      label: 'unicode bidi override 反排代號',
      css: '.q-code{unicode-bidi:bidi-override;direction:rtl}',
      expected: /four-digit-geometry:6223:non-forward-character-rects/u,
    },
    {
      label: 'RLO/PDF 控制碼改寫肉眼代號',
      replacements: [[
        '<span class="q-code">6223</span>',
        '<span class="q-code">6\u202E223\u202C</span>',
      ]],
      expected: [
        /bidi-control:U\+202E:RLO/u,
        /bidi-control:U\+202C:PDF/u,
      ],
    },
    {
      label: 'Default Ignorable 分隔符不得拆散代號見證',
      replacements: [[
        '<span class="q-code">6223</span>',
        '<span class="q-code">6\u20632\uFEFF2\u00AD3</span>',
      ]],
      expected: [
        /default-ignorable:U\+2063/u,
        /default-ignorable:U\+FEFF/u,
        /default-ignorable:U\+00AD/u,
      ],
    },
    {
      label: '只旋轉代號其中一碼 180 度',
      css: '.rotated-code-digit{display:inline-block;transform:rotate(180deg)}',
      replacements: [[
        '<span class="q-code">6223</span>',
        '<span class="q-code"><span class="rotated-code-digit">6</span>223</span>',
      ]],
      expected: /four-digit-geometry:6223:non-front-facing-quad/u,
    },
    {
      label: '單碼 font-size 0 與 scale 0',
      css: '.zero-font-digit{font-size:0}.zero-scale-digit{display:inline-block;transform:scale(0)}',
      replacements: [
        [
          '<span class="q-code">6223</span>',
          '<span class="q-code"><span class="zero-font-digit">6</span>223</span>',
        ],
        [
          '<span class="q-code">3374</span>',
          '<span class="q-code"><span class="zero-scale-digit">3</span>374</span>',
        ],
      ],
      expected: [
        /four-digit-geometry:6223:missing-character-rect/u,
        /four-digit-geometry:3374:missing-character-rect/u,
      ],
    },
    {
      label: '單碼透明字與 clip-path',
      css: '.zero-color-digit{color:transparent}.zero-fill-digit{-webkit-text-fill-color:transparent}.clipped-digit{display:inline-block;clip-path:inset(100%)}',
      replacements: [
        [
          '<span class="q-code">6223</span>',
          '<span class="q-code"><span class="zero-color-digit">6</span>223</span>',
        ],
        [
          '<span class="q-code">3374</span>',
          '<span class="q-code"><span class="zero-fill-digit">3</span>374</span>',
        ],
        [
          '<span class="q-code">3406</span>',
          '<span class="q-code"><span class="clipped-digit">3</span>406</span>',
        ],
      ],
      expected: [
        /four-digit-geometry:6223:non-painted-character:color-alpha-zero/u,
        /four-digit-geometry:3374:non-painted-character:webkit-text-fill-alpha-zero/u,
        /four-digit-geometry:3406:non-painted-character:clip-path/u,
      ],
    },
    {
      label: 'formal roster 整段透明仍須保留幾何候選並判紅',
      css: '.q-code{color:transparent!important;-webkit-text-fill-color:transparent!important}',
      expected: /four-digit-geometry:6223:non-painted-character:(?:color-alpha-zero|webkit-text-fill-alpha-zero)/u,
    },
  ]) {
    let mutated = before.replace(styleEnd, `${css}\n${styleEnd}`)
    for (const [needle, replacement] of replacements) {
      assert.equal(before.split(needle).length - 1, 1, `${label} markup anchor 必須精確命中一次`)
      mutated = mutated.replace(needle, replacement)
    }
    assert.notEqual(mutated, before, `${label} mutation 不得是 no-op`)
    fs.writeFileSync(htmlPath, mutated)
    const result = run()
    assert.equal(result.result.status, 1, `${label}\n${result.all}`)
    for (const pattern of Array.isArray(expected) ? expected : [expected]) {
      assert.match(result.all, pattern, `${label}\n${result.all}`)
    }
    fs.writeFileSync(htmlPath, before)
  }

  const hidden = before
    .replace(
      styleEnd,
      '.hidden-geometry-code{position:absolute;opacity:0;display:inline-block;unicode-bidi:bidi-override;direction:rtl;transform:rotate(180deg)}\n</style>',
    )
    .replace(coverAnchor, `${coverAnchor}<span class="hidden-geometry-code">6\u202E223\u202C</span>`)
  assert.notEqual(hidden, before, 'hidden geometry control 不得是 no-op')
  fs.writeFileSync(htmlPath, hidden)
  const control = run()
  assert.equal(control.result.status, 0, control.all)
  assert.match(control.all, /PASS: 所有卡面通過視覺 QA/u)
})

test('hybrid production branch：open／closed Shadow DOM 以同一快照 fail-closed', (t) => {
  const { htmlPath, run } = makeHybridProductionBranchFixture(t)
  const baseline = run()
  assert.equal(baseline.result.status, 0, baseline.all)

  const before = fs.readFileSync(htmlPath, 'utf8')
  const coverAnchor = '<section class="card cream" data-role="cover" aria-label="下週族群表態封面">'
  const scriptAnchor = '  <script>'
  assert.equal(before.split(coverAnchor).length - 1, 1, 'cover anchor 必須精確命中一次')
  assert.equal(before.split(scriptAnchor).length - 1, 1, 'script anchor 必須精確命中一次')

  const cases = [
    {
      label: 'visible open and closed shadow',
      hosts: '<div id="shadow-open"></div><div id="shadow-closed"></div>',
      script: `
<script>
{
  const openNode = document.createElement('div')
  openNode.textContent = 'OPEN_SHADOW'
  openNode.style.backgroundImage = 'url("data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==")'
  document.querySelector('#shadow-open').attachShadow({ mode: 'open' }).append(openNode)
  const closedNode = document.createElement('span')
  closedNode.textContent = 'CLOSED_SHADOW'
  document.querySelector('#shadow-closed').attachShadow({ mode: 'closed' }).append(closedNode)
}
</script>
`,
      status: 1,
      expected: ['shadow-root:open', 'shadow-root:closed', 'background-image'],
    },
    {
      label: 'display none shadow host',
      hosts: '<div id="shadow-hidden" style="display:none"></div>',
      script: `<script>document.querySelector('#shadow-hidden').attachShadow({ mode: 'open' }).textContent = 'HIDDEN_SHADOW'</script>\n`,
      status: 0,
      expected: ['PASS: 所有卡面通過視覺 QA'],
    },
    {
      label: 'visibility hidden host with visible shadow child',
      hosts: '<div id="shadow-visible-override" style="visibility:hidden"></div>',
      script: `
<script>
{
  const node = document.createElement('span')
  node.style.visibility = 'visible'
  node.textContent = 'VISIBLE_SHADOW'
  document.querySelector('#shadow-visible-override').attachShadow({ mode: 'open' }).append(node)
}
</script>
`,
      status: 1,
      expected: ['shadow-root:open'],
    },
  ]

  for (const { label, hosts, script, status, expected } of cases) {
    const mutated = before
      .replace(coverAnchor, `${coverAnchor}${hosts}`)
      .replace(scriptAnchor, `${script}${scriptAnchor}`)
    assert.notEqual(mutated, before, `${label} mutation 不得是 no-op`)
    fs.writeFileSync(htmlPath, mutated)
    const mutation = run()
    assert.equal(mutation.result.status, status, `${label}\n${mutation.all}`)
    for (const token of expected) assert.ok(mutation.all.includes(token), `${label} ${token}\n${mutation.all}`)
    fs.writeFileSync(htmlPath, before)
  }
})

test('hybrid production branch：所有 computed style 的 URL paint 都必須 fail-closed', (t) => {
  const { htmlPath, run } = makeHybridProductionBranchFixture(t)
  const baseline = run()
  assert.equal(baseline.result.status, 0, baseline.all)

  const before = fs.readFileSync(htmlPath, 'utf8')
  const styleEnd = '</style>'
  const coverAnchor = '<section class="card cream" data-role="cover" aria-label="下週族群表態封面">'
  const bodyAnchor = '<body data-subject="macro">'
  const imageUrl = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='
  assert.equal(before.split(styleEnd).length - 1, 1, 'style end anchor 必須精確命中一次')
  assert.equal(before.split(coverAnchor).length - 1, 1, 'cover anchor 必須精確命中一次')
  assert.equal(before.split(bodyAnchor).length - 1, 1, 'body anchor 必須精確命中一次')

  const css = `
.filter-paint,.backdrop-filter-paint{position:absolute;left:80px;width:420px;height:48px;z-index:9999}
.filter-paint{top:300px;filter:url(#filter-leak)}
.backdrop-filter-paint{top:360px;backdrop-filter:url(#backdrop-filter-leak)}
`
  const definitions = `
<svg style="display:none">
  <filter id="filter-leak"><feImage href="${imageUrl}"/></filter>
  <filter id="backdrop-filter-leak"><feImage href="${imageUrl}"/></filter>
</svg>
`
  const surfaces = '<div class="filter-paint"></div><div class="backdrop-filter-paint"></div>'
  const mutated = before
    .replace(styleEnd, `${css}${styleEnd}`)
    .replace(bodyAnchor, `${bodyAnchor}${definitions}`)
    .replace(coverAnchor, `${coverAnchor}${surfaces}`)
  assert.notEqual(mutated, before, 'computed style URL paint mutation 不得是 no-op')
  assert.equal(mutated.split('filter-leak').length > before.split('filter-leak').length, true)
  fs.writeFileSync(htmlPath, mutated)
  const mutation = run()
  assert.equal(mutation.result.status, 1, mutation.all)
  for (const token of ['div:filter', 'div:backdrop-filter']) {
    assert.ok(mutation.all.includes(token), `${token}\n${mutation.all}`)
  }
})

test('hybrid production branch：CSS quoted strings 不得誤判成 paint function', (t) => {
  const { htmlPath, run } = makeHybridProductionBranchFixture(t)
  const baseline = run()
  assert.equal(baseline.result.status, 0, baseline.all)

  const before = fs.readFileSync(htmlPath, 'utf8')
  const anchor = '<div class="cover-kicker">'
  assert.equal(before.split(anchor).length - 1, 1, 'cover kicker anchor 必須精確命中一次')
  for (const quotedFamily of ['paint(fake)', 'url(fake)']) {
    const replacement = `<div class="cover-kicker" style='font-family:"${quotedFamily}"'>`
    const mutated = before.replace(anchor, replacement)
    assert.notEqual(mutated, before, `${quotedFamily} mutation 不得是 no-op`)
    assert.equal(mutated.split(replacement).length - 1, 1, `${quotedFamily} mutation 寫後必須精確命中一次`)
    fs.writeFileSync(htmlPath, mutated)
    const mutation = run()
    assert.equal(mutation.result.status, 0, `${quotedFamily}\n${mutation.all}`)
    assert.match(mutation.all, /PASS: 所有卡面通過視覺 QA/u)
    fs.writeFileSync(htmlPath, before)
  }
})

test('hybrid production branch：策略結構偷放回公開卡必紅', (t) => {
  const { htmlPath, run } = makeHybridProductionBranchFixture(t)
  const baseline = run()
  assert.equal(baseline.result.status, 0, baseline.all)

  const before = fs.readFileSync(htmlPath, 'utf8')
  const q1Anchor = '<article class="quad" data-quadrant="1">'
  const q2Anchor = '<article class="quad gold" data-quadrant="2">'
  const openingAnchor = '<section class="card cream" data-role="opening" aria-label="上週開獎">'
  assert.equal(before.split(q1Anchor).length - 1, 1, 'Q1 anchor 必須精確命中一次')
  assert.equal(before.split(q2Anchor).length - 1, 1, 'Q2 anchor 必須精確命中一次')
  assert.equal(before.split(openingAnchor).length - 1, 1, '卡② anchor 必須精確命中一次')
  const leaked = before
    .replace(q1Anchor, `${q1Anchor}<div class="rule">測試門檻</div><div class="q-cash">測試現金席</div><div class="quad-take">測試總結</div>`)
    .replace(q2Anchor, `${q2Anchor}<div class="q-sig">測試訊號</div>`)
    .replace(openingAnchor, `${openingAnchor}<div class="ruling-disclosure">測試改尺說明</div>`)
  fs.writeFileSync(htmlPath, leaked)
  const mutation = run()
  assert.equal(mutation.result.status, 1, mutation.all)
  assert.match(mutation.all, /hybrid 卡④四格 \.rule 必須全數移除/u)
  assert.match(mutation.all, /hybrid 卡④ Q1 \.q-cash 必須移除/u)
  assert.match(mutation.all, /hybrid 卡④全部 \.q-sig 必須移除/u)
  assert.match(mutation.all, /hybrid 卡④ \.quad-take 必須移除/u)
  assert.match(mutation.all, /hybrid 卡② \.ruling-disclosure 必須移除/u)
})

test('hybrid production branch：未授權文案容器換句話說也必紅', (t) => {
  const { htmlPath, run } = makeHybridProductionBranchFixture(t)
  const before = fs.readFileSync(htmlPath, 'utf8')
  for (const [label, anchor, injected] of [
    ['容量換句話說', '</article>', '<div class="q-note">本週兩個名額只用一格，另一格空著等更好的機會。</div></article>'],
    ['選股維度換句話說', '</article>', '<div class="q-note">入選看供應鏈的位子、賺錢品質、市場沒算到的差距與下禮拜事件。</div></article>'],
    ['門檻換句話說', '<div class="wm">籌碼</div>', '<p class="matrix-extra">這格要求一週漲跌跟指數差距不超過五個百分點。</p><div class="wm">籌碼</div>'],
  ]) {
    assert.equal(before.split(anchor).length > 1, true, `${label} anchor 不存在`)
    fs.writeFileSync(htmlPath, before.replace(anchor, injected))
    const mutation = run()
    assert.equal(mutation.result.status, 1, `${label}\n${mutation.all}`)
    assert.match(mutation.all, /hybrid 公開卡出現未授權文案容器/u)
    fs.writeFileSync(htmlPath, before)
  }
})

test('hybrid production branch：卡③位置籌碼與卡②判定偏離 source 必紅', (t) => {
  const { htmlPath, run } = makeHybridProductionBranchFixture(t)
  const before = fs.readFileSync(htmlPath, 'utf8')
  for (const [label, from, to, pattern] of [
    ['位置', '<td class="nature">① 埋伏股</td>', '<td class="nature">埋伏 · 籌碼有風險</td>', /卡③可見位置／籌碼/u],
    ['籌碼', '<td class="up">+8,694</td>', '<td class="up">+86,940</td>', /卡③可見位置／籌碼/u],
    ['判定', '<span class="pill p-big">大中</span>', '<span class="pill p-miss">失準</span>', /卡②可見逐檔結果/u],
  ]) {
    assert.equal(before.split(from).length - 1, 1, `${label} anchor 必須精確命中一次`)
    fs.writeFileSync(htmlPath, before.replace(from, to))
    const mutation = run()
    assert.equal(mutation.result.status, 1, `${label}\n${mutation.all}`)
    assert.match(mutation.all, pattern)
    fs.writeFileSync(htmlPath, before)
  }
})

test('hybrid production branch：card-data 卡②報酬時計必須綁 verdicts.computed.json canonical return_basis，不能沿用 card-data 自宣', (t) => {
  const readVerdicts = (verdictsPath) => JSON.parse(fs.readFileSync(verdictsPath, 'utf8'))
  const writeVerdicts = (verdictsPath, data) => fs.writeFileSync(verdictsPath, `${JSON.stringify(data, null, 2)}\n`)

  // 正例：schema 全面 opt-in（每筆都有 return_basis）但值仍是既有 previous_close，
  // 顯示應維持原 fmtExcess 格式，不得回歸判紅。
  {
    const { htmlPath, run, verdictsPath } = makeHybridProductionBranchFixture(t)
    const verdicts = readVerdicts(verdictsPath)
    for (const row of verdicts.results) row.return_basis = 'previous_close_to_friday_close_total_return'
    writeVerdicts(verdictsPath, verdicts)
    const result = run()
    assert.equal(result.result.status, 0, result.all)
    void htmlPath
  }

  // 負例：canonical return_basis 宣稱 9910 是週一開盤時計，但卡片 DOM 仍顯示舊超額格式
  // （沒有跟著重新 render）——必須抓到 clock 不一致，不能讓 card-data 自己說了算。
  {
    const { run, verdictsPath } = makeHybridProductionBranchFixture(t)
    const verdicts = readVerdicts(verdictsPath)
    for (const row of verdicts.results) row.return_basis = 'previous_close_to_friday_close_total_return'
    const target = verdicts.results.find((row) => row.code === '9910')
    assert.ok(target, 'fixture 應含 code 9910（豐泰）')
    target.return_basis = 'monday_open_to_friday_close_total_return'
    writeVerdicts(verdictsPath, verdicts)
    const result = run()
    assert.equal(result.result.status, 1, result.all)
    assert.match(result.all, /卡②可見逐檔結果/u)
  }

  // v2 的首個交易日不是固定週一；canonical basis 與可見時鐘要一起換。
  {
    const { htmlPath, run, verdictsPath } = makeHybridProductionBranchFixture(t)
    const verdicts = readVerdicts(verdictsPath)
    for (const row of verdicts.results) row.return_basis = 'previous_close_to_friday_close_total_return'
    const target = verdicts.results.find((row) => row.code === '9910')
    target.return_basis = 'first_trading_day_open_to_friday_close_total_return'
    writeVerdicts(verdictsPath, verdicts)
    const before = fs.readFileSync(htmlPath, 'utf8')
    const clockText = '落後大盤 5.6 個百分點'
    assert.equal(before.split(clockText).length - 1, 1)
    assert.equal(run().result.status, 1, '卡片還寫舊超額時鐘，不能因 v2 basis 被接受就放行')
    fs.writeFileSync(htmlPath, before.replace(clockText, '當週首個交易日開盤至週五收盤'))
    const result = run()
    assert.equal(result.result.status, 0, result.all)
  }

  // v3 週五休市仍有選股；卡②時計要寫最後交易日，不能沿用 v2 的週五。
  {
    const { htmlPath, run, verdictsPath } = makeHybridProductionBranchFixture(t)
    const verdicts = readVerdicts(verdictsPath)
    for (const row of verdicts.results) row.return_basis = 'previous_close_to_friday_close_total_return'
    const target = verdicts.results.find((row) => row.code === '9910')
    target.return_basis = 'first_trading_day_open_to_last_trading_day_close_total_return'
    writeVerdicts(verdictsPath, verdicts)
    const before = fs.readFileSync(htmlPath, 'utf8')
    const clockText = '落後大盤 5.6 個百分點'
    assert.equal(run().result.status, 1, 'v3 basis 不能顯示舊超額時計')
    fs.writeFileSync(htmlPath, before.replace(clockText, '當週首個交易日開盤至最後交易日收盤'))
    const result = run()
    assert.equal(result.result.status, 0, result.all)
  }

  // 負例：9910 的 canonical return_basis 缺失／不在白名單（schema 已 opt-in，但這筆是 null）——
  // 必須 fail closed，不得默默沿用 fmtExcess 蒙混過去。
  {
    const { run, verdictsPath } = makeHybridProductionBranchFixture(t)
    const verdicts = readVerdicts(verdictsPath)
    for (const row of verdicts.results) row.return_basis = 'previous_close_to_friday_close_total_return'
    const target = verdicts.results.find((row) => row.code === '9910')
    assert.ok(target, 'fixture 應含 code 9910（豐泰）')
    target.return_basis = null
    writeVerdicts(verdictsPath, verdicts)
    const result = run()
    assert.equal(result.result.status, 1, result.all)
    assert.match(result.all, /9910.*canonical return_basis.*缺失或非白名單值/su)
    assert.match(result.all, /不得沿用 card-data 自宣顯示時計/u)
  }
})

test('固定下週族群表態：改 scope 名稱不得讓整組契約靜默不跑', (t) => {
  const { writeAndRun } = makeFridayContractFixture(t, { scopeRole: 'renamed_carousel' })
  const result = writeAndRun()
  assert.equal(result.result.status, 1, result.all)
  assert.match(result.all, /固定系列結構必須綁 friday_carousel scope/u)
})

test('固定下週族群表態：forecast role 可見四碼代號不在 frozen calls 必紅，日期年份不誤判', (t) => {
  const { writeAndRun } = makeFridayContractFixture(t)
  for (const [label, copy, expected] of [
    ['單一代號', '<p class="m-note">神達 3706｜未進榜觀察</p>', '3706'],
    ['逗號串列', '<p class="m-note">參考 3706,6670</p>', '3706,6670'],
    ['檔量詞', '<p class="m-note">參考 6670 檔</p>', '6670'],
    ['年報語境', '<p class="m-note">參考 6670 年報</p>', '6670'],
    ['全形代號', '<p class="m-note">參考 ３７０６</p>', '3706'],
    ['零寬字元', '<p class="m-note">參考 66\u200B70</p>', '6670'],
    ['variation selector', '<p class="m-note">參考 66\uFE0F70</p>', '6670'],
    ['點號串兩碼', '<p class="m-note">參考 3706.6670</p>', '3706,6670'],
  ]) {
    const orphan = writeAndRun({ extraForecastText: copy })
    assert.equal(orphan.result.status, 1, `${label}\n${orphan.all}`)
    if (label === '零寬字元' || label === 'variation selector') {
      assert.match(orphan.all, /default-ignorable:U\+(?:200B|FE0F)/u)
    } else {
      assert.match(orphan.all, new RegExp(`forecast role 出現不在 frozen formal calls 的四碼代號：${expected}`, 'u'))
    }
  }

  const coverOrphan = writeAndRun({
    coverSub: '下週 2 檔，<span class="o">埋伏 0 檔。</span><br>測試 6670 只看風險。',
  })
  assert.equal(coverOrphan.result.status, 1, coverOrphan.all)
  assert.match(coverOrphan.all, /forecast role 出現不在 frozen formal calls 的四碼代號：6670/u)

  const splitInlineOrphan = writeAndRun({
    extraForecastText: '<p>參考 <span>66</span><span>70</span></p>',
  })
  assert.equal(splitInlineOrphan.result.status, 1, splitInlineOrphan.all)
  assert.match(splitInlineOrphan.all, /forecast role 出現不在 frozen formal calls 的四碼代號：6670/u)

  const delayedScriptOrphan = writeAndRun({
    extraScript: `<script>
setTimeout(() => document.querySelector('[data-role="quadrants"] .extra').append(' 6670'), 250)
</script>`,
  })
  assert.equal(delayedScriptOrphan.result.status, 1, delayedScriptOrphan.all)
  assert.match(delayedScriptOrphan.all, /forecast role 出現不在 frozen formal calls 的四碼代號：6670/u)

  const pseudoContentOrphan = writeAndRun({
    extraCss: '.css-code::after { content: "6670"; }',
    extraForecastText: '<span class="css-code"></span>',
  })
  assert.equal(pseudoContentOrphan.result.status, 1, pseudoContentOrphan.all)
  assert.match(pseudoContentOrphan.all, /forecast role 出現不在 frozen formal calls 的四碼代號：6670/u)

  const markerContentOrphan = writeAndRun({
    extraCss: '.marker-code::marker { content: "6670 "; }',
    extraForecastText: '<ul><li class="marker-code">風險</li></ul>',
  })
  assert.equal(markerContentOrphan.result.status, 1, markerContentOrphan.all)
  assert.match(markerContentOrphan.all, /forecast role 出現不在 frozen formal calls 的四碼代號：6670/u)

  const counterContentOrphan = writeAndRun({
    extraCss: '.counter-code { counter-reset: stock 6670; } .counter-code::after { content: counter(stock); }',
    extraForecastText: '<span class="counter-code"></span>',
  })
  assert.equal(counterContentOrphan.result.status, 1, counterContentOrphan.all)
  assert.match(counterContentOrphan.all, /forecast role 出現不在 frozen formal calls 的四碼代號：6670/u)

  const animatedRevealOrphan = writeAndRun({
    extraCss: '@keyframes show-code { to { opacity: 1; } } .animated-code { opacity: 0; animation: show-code .1s .5s forwards; }',
    extraForecastText: '<span class="animated-code">6670</span>',
  })
  assert.equal(animatedRevealOrphan.result.status, 1, animatedRevealOrphan.all)
  assert.match(animatedRevealOrphan.all, /forecast role 出現不在 frozen formal calls 的四碼代號：6670/u)

  const schedulerOrphan = writeAndRun({
    extraScript: `<script>
scheduler.postTask(() => document.querySelector('[data-role="quadrants"] .extra').append(' 6670'), { delay: 350 })
</script>`,
  })
  assert.equal(schedulerOrphan.result.status, 1, schedulerOrphan.all)
  assert.match(schedulerOrphan.all, /forecast role 出現不在 frozen formal calls 的四碼代號：6670/u)

  const hiddenFrameOrphan = writeAndRun({
    extraForecastText: `<iframe style="display:none" srcdoc="<script>setTimeout(() => parent.document.querySelector('[data-role=quadrants] .extra').append(' 6670'), 700)<\/script>"></iframe>`,
  })
  assert.equal(hiddenFrameOrphan.result.status, 1, hiddenFrameOrphan.all)
  assert.match(hiddenFrameOrphan.all, /禁止 iframe／frame/u)
  assert.match(hiddenFrameOrphan.all, /forecast role 出現不在 frozen formal calls 的四碼代號：6670/u)

  for (const constructorName of ['Worker', 'SharedWorker']) {
    const worker = writeAndRun({
      extraScript: `<script>
try { new ${constructorName}(URL.createObjectURL(new Blob(['setInterval(() => {}, 1000)'], { type: 'text/javascript' }))) } catch {}
</script>`,
    })
    assert.equal(worker.result.status, 1, `${constructorName}\n${worker.all}`)
    assert.match(worker.all, /禁止 Worker／SharedWorker/u)
  }

  const popup = writeAndRun({
    extraScript: `<script>
{
  const child = open('about:blank')
  child?.setTimeout(() => child.opener.document.querySelector('[data-role=quadrants] .extra').append(' 6670'), 700)
}
</script>`,
  })
  assert.equal(popup.result.status, 1, popup.all)
  assert.match(popup.all, /禁止 popup／額外 Page context/u)

  const dateOnly = writeAndRun({
    extraForecastText: '<span data-date="2026-08-31">2026-08-31(Mon)</span>｜全市場 1,938 檔｜外資 +8,694 張｜樣本 3000 張',
  })
  assert.equal(dateOnly.result.status, 0, dateOnly.all)
  assert.match(dateOnly.all, /PASS: 所有卡面通過視覺 QA/u)

  const bareYear = writeAndRun({ extraForecastText: '2026 上半年產能滿載｜2026 Q3 展望' })
  assert.equal(bareYear.result.status, 0, bareYear.all)
  assert.match(bareYear.all, /PASS: 所有卡面通過視覺 QA/u)

  const quadrantSymbols = writeAndRun({ extraForecastText: '①②③④ 四格分類' })
  assert.equal(quadrantSymbols.result.status, 0, quadrantSymbols.all)
  assert.match(quadrantSymbols.all, /PASS: 所有卡面通過視覺 QA/u)

  const visuallyHidden = writeAndRun({ extraForecastText: '<span style="opacity:0">6670</span>' })
  assert.equal(visuallyHidden.result.status, 0, visuallyHidden.all)
  assert.match(visuallyHidden.all, /PASS: 所有卡面通過視覺 QA/u)

  const hiddenGeneratedText = writeAndRun({
    extraCss: '.hidden-host { opacity: 0; } .hidden-host .hidden-pseudo::after { content: "6670"; }',
    extraForecastText: '<span class="hidden-host"><span class="hidden-pseudo"></span></span>',
  })
  assert.equal(hiddenGeneratedText.result.status, 0, hiddenGeneratedText.all)
  assert.match(hiddenGeneratedText.all, /PASS: 所有卡面通過視覺 QA/u)

  const unambiguousDecimal = writeAndRun({ extraForecastText: '誤差 0.1234%' })
  assert.equal(unambiguousDecimal.result.status, 0, unambiguousDecimal.all)
  assert.match(unambiguousDecimal.all, /PASS: 所有卡面通過視覺 QA/u)

  const fourDigitDecimalPercent = writeAndRun({ extraForecastText: '誤差 1234.56%' })
  assert.equal(fourDigitDecimalPercent.result.status, 0, fourDigitDecimalPercent.all)
  assert.match(fourDigitDecimalPercent.all, /PASS: 所有卡面通過視覺 QA/u)

  for (const [copy, expected] of [['2026 年報', '2026'], ['買超 1000 股', '1000']]) {
    const intentionallyFailClosed = writeAndRun({ extraForecastText: copy })
    assert.equal(intentionallyFailClosed.result.status, 1, intentionallyFailClosed.all)
    assert.match(
      intentionallyFailClosed.all,
      new RegExp(`forecast role 出現不在 frozen formal calls 的四碼代號：${expected}`, 'u'),
    )
  }
})

// ---- 漏發週（MISSED_ISSUANCE）：index 登記的 process terminal 授權空 Q1；gate 自己讀檔，不信 card-data ----
// 字型基線是機器環境問題（fc-scan 不在 PATH 時整組必紅），與本契約無關；這組測試只看 roster gate 的輸出行。
const FONT_ERROR = /字型/u
const nonFontErrors = (all) => all.split('\n').filter((line) => line.includes('❌') && !FONT_ERROR.test(line))
const sha256Of = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex')

function makeProcessTerminalCarouselFixture(t, { settlementOverrides = {} } = {}) {
  const sourcePodcastDir = path.resolve(import.meta.dirname, '..')
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'card-qa-process-terminal-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  const copy = (rel) => {
    const target = path.join(podcastDir, rel)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.copyFileSync(path.join(sourcePodcastDir, rel), target)
  }
  // EP52 提供舊版空 Q1 版型；fixture 模擬漏發時，公開文案也必須明寫未發行，不能沿用「0 檔」。
  for (const rel of [
    'data/strategy-evaluation/research-mainline-shadow-policy-v1.json',
    'data/strategy-evaluation/research-mainline-shadow-policy-v2.json',
    'data/strategy-evaluation/research-mainline-shadow-policy-v3.json',
    'data/strategy-evaluation/research-mainline-shadow-v2-amendment-authority-2026-09-25.json',
    'data/strategy-evaluation/research-mainline-shadow-v3-amendment-authority-2026-09-26.json',
    'ep52/frozen-calls.json',
    'ep52/biaotai-scan.json',
    'ep52/market-pack.json',
    'ep52/selection-finalization.json',
    'ep52/verdicts.computed.json',
    'ep52/card-qa.config.json',
    'ep52/下週族群風向/card-data.json',
    'ep52/下週族群風向/EP52-下週族群風向.html',
  ]) copy(rel)
  const fixtureHtmlPath = path.join(podcastDir, 'ep52/下週族群風向/EP52-下週族群風向.html')
  let fixtureHtml = fs.readFileSync(fixtureHtmlPath, 'utf8')
  for (const [oldText, newText] of [
    ['<span class="o">埋伏 0 檔</span>', '<span class="o">埋伏格本週未發行</span>'],
    ['① 0 檔・② 1 檔', '① 未發行・② 1 檔'],
    ['① 0 · ② 1 ·', '① 未發行 · ② 1 ·'],
    ['埋伏格 <span class="o">0 檔</span>', '埋伏格 <span class="o">本週未發行</span>'],
  ]) {
    assert.ok(fixtureHtml.includes(oldText), `fixture 缺待換字串：${oldText}`)
    fixtureHtml = fixtureHtml.replace(oldText, newText)
  }
  fs.writeFileSync(fixtureHtmlPath, fixtureHtml)
  fs.writeFileSync(path.join(podcastDir, 'ep52/deliverables.json'), `${JSON.stringify({
    artifacts: { friday_carousel: { source_html: '下週族群風向/EP52-下週族群風向.html' } },
  }, null, 2)}\n`)
  const sourceIndex = JSON.parse(fs.readFileSync(path.join(sourcePodcastDir, 'data/strategy-evaluation/research-mainline-shadow-index.json'), 'utf8'))
  const settlementPath = path.join(podcastDir, 'ep52/research-mainline-shadow-settlement.json')
  const indexPath = path.join(podcastDir, 'data/strategy-evaluation/research-mainline-shadow-index.json')
  const cardDataPath = path.join(podcastDir, 'ep52/下週族群風向/card-data.json')
  const writeSettlement = (overrides = {}) => {
    fs.writeFileSync(settlementPath, `${JSON.stringify({
      contract_version: 'research-mainline-shadow-settlement-v1',
      strategy_id: 'research-mainline-shadow-v1',
      episode: 'ep52',
      cohort_kind: 'WEEKLY',
      sequence: 1,
      settled_at: '2026-09-05T09:10:00.000Z',
      issuance_ref: null,
      price_evidence_ref: null,
      status: 'MISSED_ISSUANCE',
      window: null,
      results: [],
      reason: 'fixture：2026-09-04(Fri) 未執行發行 lane，2026-09-05(Sat) 登記漏發。',
      source_refs: [],
      ...overrides,
    }, null, 2)}\n`)
    return sha256Of(settlementPath)
  }
  const writeIndex = (settlementRef, { entries } = {}) => {
    fs.writeFileSync(indexPath, `${JSON.stringify({
      contract_version: 'research-mainline-shadow-index-v1',
      strategy_id: 'research-mainline-shadow-v1',
      active_policy_ref: sourceIndex.active_policy_ref,
      entries: entries ?? [{
        episode: 'ep52',
        cohort_kind: 'WEEKLY',
        sequence: 1,
        selection_date: '2026-09-04',
        issuance_ref: null,
        settlement_ref: settlementRef,
      }],
      reviews: [],
    }, null, 2)}\n`)
  }
  const readCardData = () => JSON.parse(fs.readFileSync(cardDataPath, 'utf8'))
  const writeCardData = (data) => fs.writeFileSync(cardDataPath, `${JSON.stringify(data, null, 2)}\n`)
  const settlementSha = writeSettlement(settlementOverrides)
  const settlementRef = { path: 'ep52/research-mainline-shadow-settlement.json', sha256: settlementSha }
  writeIndex(settlementRef)
  const cardData = readCardData()
  const q1 = cardData.hybrid_selection_authority.q1
  assert.deepEqual(q1.stock_ids, [], 'EP52 來源 card-data 應是空 Q1')
  cardData.hybrid_selection_authority.q1 = {
    lane: q1.lane,
    capacity: q1.capacity,
    stock_ids: [],
    cash_slots: 2,
    issuance_ref: null,
    policy_ref: q1.policy_ref,
    process_settlement_ref: { ...settlementRef },
  }
  delete cardData.generated_from['research-mainline-shadow-issuance.json']
  cardData.generated_from['research-mainline-shadow-settlement.json'] = settlementSha
  writeCardData(cardData)
  const run = () => {
    const result = spawnSync(process.execPath, [gate, 'ep52', '--podcast-dir', podcastDir], {
      cwd: path.dirname(podcastDir),
      encoding: 'utf8',
      timeout: 60_000,
    })
    return { result, all: `${result.stdout}${result.stderr}` }
  }
  return { podcastDir, run, settlementPath, settlementRef, writeSettlement, writeIndex, readCardData, writeCardData }
}

test('漏發週：index 登記的 MISSED_ISSUANCE settlement 讓空 Q1 通過 roster gate，Q2–Q4 照 scanner', (t) => {
  const { run } = makeProcessTerminalCarouselFixture(t)
  const { all } = run()
  assert.deepEqual(nonFontErrors(all), [], all)
  assert.doesNotMatch(all, /缺正式 research-mainline issuance|禁止退回 scanner Q1|formal roster gate 跑不起來/u)
})

test('漏發週負例：缺 settlement、SHA 漂移、非 process CLOSED_CASH、錯 sequence、未登記 index 全部必紅', (t) => {
  const missing = makeProcessTerminalCarouselFixture(t)
  fs.rmSync(missing.settlementPath)
  const missingRun = missing.run()
  assert.equal(missingRun.result.status, 1)
  assert.match(missingRun.all, /settlement_ref\.path 不存在：ep52\/research-mainline-shadow-settlement\.json/u)

  const drift = makeProcessTerminalCarouselFixture(t)
  drift.writeSettlement({ reason: '改過的理由：index 與 card-data 都還指舊 bytes' })
  const driftRun = drift.run()
  assert.equal(driftRun.result.status, 1)
  assert.match(driftRun.all, /settlement_ref\.sha256 與 current bytes 不一致/u)

  const cash = makeProcessTerminalCarouselFixture(t)
  const cashSha = cash.writeSettlement({ status: 'CLOSED_CASH' })
  cash.writeIndex({ path: 'ep52/research-mainline-shadow-settlement.json', sha256: cashSha })
  const cashCard = cash.readCardData()
  cashCard.hybrid_selection_authority.q1.process_settlement_ref.sha256 = cashSha
  cashCard.generated_from['research-mainline-shadow-settlement.json'] = cashSha
  cash.writeCardData(cashCard)
  const cashRun = cash.run()
  assert.equal(cashRun.result.status, 1)
  assert.match(cashRun.all, /CLOSED_CASH\.issuance_ref 不得是 null|不是 process terminal/u)
  assert.doesNotMatch(cashRun.all, /PASS: 所有卡面通過視覺 QA/u)

  const sequence = makeProcessTerminalCarouselFixture(t)
  const seqSha = sequence.writeSettlement({ sequence: 2 })
  sequence.writeIndex({ path: 'ep52/research-mainline-shadow-settlement.json', sha256: seqSha })
  const seqCard = sequence.readCardData()
  seqCard.hybrid_selection_authority.q1.process_settlement_ref.sha256 = seqSha
  seqCard.generated_from['research-mainline-shadow-settlement.json'] = seqSha
  sequence.writeCardData(seqCard)
  const seqRun = sequence.run()
  assert.equal(seqRun.result.status, 1)
  assert.match(seqRun.all, /index=WEEKLY#1 settlement=WEEKLY#2/u)

  const unindexed = makeProcessTerminalCarouselFixture(t)
  unindexed.writeIndex(null, { entries: [] })
  const unindexedRun = unindexed.run()
  assert.equal(unindexedRun.result.status, 1)
  assert.match(unindexedRun.all, /缺正式 research-mainline issuance/u)
  assert.match(unindexedRun.all, /禁止退回 scanner Q1/u)
})

test('漏發週負例：card-data 自宣 issuance、ref 與 index 不符、Q1 非空都必紅（gate 不信 card-data）', (t) => {
  const claimsIssuance = makeProcessTerminalCarouselFixture(t)
  const card1 = claimsIssuance.readCardData()
  card1.hybrid_selection_authority.q1.issuance_ref = { path: 'ep52/research-mainline-shadow-issuance.json', sha256: 'a'.repeat(64) }
  claimsIssuance.writeCardData(card1)
  const run1 = claimsIssuance.run()
  assert.equal(run1.result.status, 1)
  assert.match(run1.all, /card-data Q1 卻宣告 issuance_ref；漏發週沒有 issuance/u)

  const otherRef = makeProcessTerminalCarouselFixture(t)
  const card2 = otherRef.readCardData()
  card2.hybrid_selection_authority.q1.process_settlement_ref.sha256 = 'b'.repeat(64)
  otherRef.writeCardData(card2)
  const run2 = otherRef.run()
  assert.equal(run2.result.status, 1)
  assert.match(run2.all, /process_settlement_ref 不是 research-mainline index 當集登記的 exact settlement_ref/u)

  const nonEmpty = makeProcessTerminalCarouselFixture(t)
  const card3 = nonEmpty.readCardData()
  card3.hybrid_selection_authority.q1.stock_ids = ['2454']
  card3.hybrid_selection_authority.q1.cash_slots = 1
  nonEmpty.writeCardData(card3)
  const run3 = nonEmpty.run()
  assert.equal(run3.result.status, 1)
  assert.match(run3.all, /MISSED_ISSUANCE 週 Q1 必須為空，card-data 卻列 \["2454"\]/u)
})

test('漏發週負例：index 登記 MISSED 但 card-data 完全不宣告 hybrid authority，gate 自己就擋（lib 不會被呼叫）', (t) => {
  const silent = makeProcessTerminalCarouselFixture(t)
  const card = silent.readCardData()
  delete card.hybrid_selection_authority
  silent.writeCardData(card)
  const run = silent.run()
  assert.equal(run.result.status, 1)
  assert.match(run.all, /已登記 research-mainline process settlement（MISSED_ISSUANCE），card-data 卻沒有對應 hybrid authority/u)
})
