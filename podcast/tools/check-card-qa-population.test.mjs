import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

const gate = path.join(import.meta.dirname, 'check-card-qa.mjs')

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
    prose_line_breaks: {
      selectors: ['.copy'],
      protected_phrases: ['哪條線', '仍在'],
      quantity_units: ['件'],
      check_single_glyph_lines: true,
    },
    rhythm_groups: [],
    standalone_html: ['card.html'],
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

function makeFridayContractFixture(t, { scopeRole = 'friday_carousel' } = {}) {
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'card-qa-friday-contract-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  const epDir = path.join(podcastDir, 'ep50')
  const cardDir = path.join(epDir, '下週族群風向')
  fs.mkdirSync(cardDir, { recursive: true })
  fs.writeFileSync(path.join(epDir, 'card-qa.config.json'), `${JSON.stringify({
    schema_version: 2,
    scopes: { [scopeRole]: { allowed_canvas: [[1080, 1080]] } },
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
    const result = spawnSync(process.execPath, [gate, 'ep50', '--podcast-dir', podcastDir], {
      cwd: path.dirname(podcastDir),
      encoding: 'utf8',
      timeout: 30_000,
    })
    return { result, all: `${result.stdout}${result.stderr}` }
  }
  return { writeAndRun }
}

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
    'ep50/research-mainline-shadow-issuance.json',
    'ep50/research-mainline-candidate-universe-2026-08-30.json',
    'ep50/frozen-calls.json',
    'ep50/biaotai-scan.json',
    'ep50/selection-finalization.json',
    'ep50/下週族群風向/card-data.json',
    'ep50/下週族群風向/EP50-下週族群風向.html',
  ]) copy(rel)
  fs.writeFileSync(path.join(podcastDir, 'ep50/card-qa.config.json'), `${JSON.stringify({
    schema_version: 2,
    scopes: { friday_carousel: { allowed_canvas: [[1080, 1080]] } },
    rhythm_groups: [],
    standalone_html: [],
  }, null, 2)}\n`)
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
  return { htmlPath, run }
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

test('EP48+ 非 Friday 卡的長 interval 不得被 forecast tracker 回溯判紅', (t) => {
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'card-qa-non-friday-async-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  const epDir = path.join(podcastDir, 'ep50')
  fs.mkdirSync(epDir, { recursive: true })
  fs.writeFileSync(path.join(epDir, 'card-qa.config.json'), `${JSON.stringify({
    rhythm_groups: [],
    standalone_html: ['weekly.html'],
  }, null, 2)}\n`)
  fs.writeFileSync(
    path.join(epDir, 'weekly.html'),
    `${GOOD_HTML}<script>setInterval(() => {}, 5000)</script>`,
  )
  const result = spawnSync(process.execPath, [gate, 'ep50', '--podcast-dir', podcastDir], {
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
      '下週 7 檔，埋伏 1 檔。',
      '下週 7 檔，埋伏 9 檔。',
      /hybrid 封面副標「埋伏 N 檔」必須 exact 綁定 Q1 roster 數 1/u,
    ],
    [
      'matrix',
      '①新埋伏策略 1 檔・② 2 檔・③ 2 檔・④ 2 檔',
      '①新埋伏策略 9 檔・② 2 檔・③ 2 檔・④ 2 檔',
      /hybrid 卡③「①新埋伏策略 N 檔」必須 exact 綁定 Q1 roster 數 1/u,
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
      '①新埋伏策略 1 檔・② 2 檔・③ 2 檔・④ 2 檔',
      '①新埋伏策略 1 檔・② 9 檔・③ 2 檔・④ 2 檔',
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
    assert.match(orphan.all, new RegExp(`forecast role 出現不在 frozen formal calls 的四碼代號：${expected}`, 'u'))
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
