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
  coverKicker = '下週 2 檔正式名單',
  coverSub = '①1、②1、③0、④0。',
  peerCode = null,
  q1Rule = FIXED_Q1_RULE,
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
</style>
<section class="card" data-role="cover"><div class="cover-kicker">${coverKicker}</div><div class="cover-sub">${coverSub}</div></section>
<section class="card" data-role="opening"><div class="copy">上週開獎</div></section>
<section class="card" data-role="matrix"><table>${matrixRows}</table></section>
<section class="card dark" data-role="quadrants"><div class="quad-list">${quadrants}</div></section>
`
}

function makeFridayContractFixture(t) {
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'card-qa-friday-contract-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  const epDir = path.join(podcastDir, 'ep50')
  const cardDir = path.join(epDir, '下週族群風向')
  fs.mkdirSync(cardDir, { recursive: true })
  fs.writeFileSync(path.join(epDir, 'card-qa.config.json'), `${JSON.stringify({
    schema_version: 2,
    scopes: { friday_carousel: { allowed_canvas: [[1080, 1080]] } },
    rhythm_groups: [],
    standalone_html: [],
  }, null, 2)}\n`)
  fs.writeFileSync(path.join(epDir, 'deliverables.json'), `${JSON.stringify({
    artifacts: {
      friday_carousel: { source_html: '下週族群風向/card.html' },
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
