// scan-entity-first.test.mjs — report-only 候選掃描器的單測（命中不 blocking，本測試只驗 lexical 掃描）
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { PATTERNS, scanText, scanHtml, findAnchors, episodeRootFor, epResearchPath } from './scan-entity-first.mjs'

test('pattern 涵蓋 brief 四類候選詞形', () => {
  assert.deepEqual(PATTERNS.map((p) => p.id), ['一家…公司', '這家公司', '某家', '另一家…外資'])
})

test('scanText：四類詞形與邊界長度都命中，行號正確', () => {
  const text = [
    '第一行：摩根士丹利調降國巨目標價',
    '第二行：一家某公司宣布調降',
    '第三行：一家兩字公司宣布調降',
    '第四行：一家一二三四五六七八公司跟進',
    '第五行：這家公司維持增持',
    '第六行：某家外資券商喊多',
    '第七行：另一家外資反向調降',
    '第八行：另一家一二三四五六外資觀望',
    '第九行：另一家亞系外資把本益比砍到 22 倍',
  ].join('\n')
  const hits = scanText(text)
  assert.deepEqual(
    hits.map((h) => [h.line, h.pattern, h.match]),
    [
      [2, '一家…公司', '一家某公司'],
      [3, '一家…公司', '一家兩字公司'],
      [4, '一家…公司', '一家一二三四五六七八公司'],
      [5, '這家公司', '這家公司'],
      [6, '某家', '某家'],
      [7, '另一家…外資', '另一家外資'],
      [8, '另一家…外資', '另一家一二三四五六外資'],
      [9, '另一家…外資', '另一家亞系外資'],
    ],
  )
})

test('scanText：中間字數超出範圍、具名主體與一般泛稱不命中', () => {
  const negatives = [
    '一家公司',
    '一家一二三四五六七八九公司',
    '另一家一二三四五六七外資',
    '摩根士丹利把目標價從 1,515 元降到 1,465 元。兩家外資同一天改目標價。',
  ]
  for (const t of negatives) assert.deepEqual(scanText(t), [], t)
})

test('重疊命中只留較早 pattern（一家…公司包住的某家不另報）', () => {
  const hits = scanText('一家號稱某家的公司')
  assert.equal(hits.length, 1)
  assert.equal(hits[0].pattern, '一家…公司')
  assert.equal(hits[0].match, '一家號稱某家的公司')
})

test('scanHtml：只掃 HTML text nodes，隱藏 subtree／非正文／tag 屬性不誤報，行列號保留原始位置', () => {
  const html = [
    '<style>.某家{color:red}</style>',
    '<script>var s = "這家公司、一家未具名公司、另一家外資"</script>',
    '<!-- 註解：某家、另一家亞系外資、一家未具名公司 -->',
    '<div title="另一家外資" data-note="某家">visible text</div>',
    '<head><title>這家公司</title></head>',
    '<template>另一家外資</template>',
    '<noscript>某家</noscript>',
    '<div hidden>某家外資</div>',
    '<div aria-hidden="true">另一家外資</div>',
    '<div style="display:none">一家美國晶片公司</div>',
    '<div style="visibility: hidden">這家公司</div>',
    '<p>另一家亞系外資</p>',
    '<p>這家公司與某家券商</p>',
  ].join('\n')
  const hits = scanHtml(html)
  assert.deepEqual(
    hits.map((h) => [h.line, h.col, h.pattern, h.match]),
    [
      [12, 4, '另一家…外資', '另一家亞系外資'],
      [13, 4, '這家公司', '這家公司'],
      [13, 9, '某家', '某家'],
    ],
  )
})

test('scanHtml：inline tag 保持 rendered 文字連續，block tag 才切斷', () => {
  const inline = scanHtml('<p>另一家<span>亞系</span>外資</p>\n<p>這家<strong>公司</strong></p>')
  assert.deepEqual(
    inline.map((h) => [h.line, h.col, h.pattern, h.match]),
    [
      [1, 4, '另一家…外資', '另一家亞系外資'],
      [2, 4, '這家公司', '這家公司'],
    ],
  )
  assert.deepEqual(scanHtml('<div>另一家</div><div>亞系外資</div>'), [])
})

test('findAnchors 認得 anchor、無 anchor 回空', () => {
  assert.deepEqual(findAnchors('**Anchor：ENTITY-FIRST-EXCEPTION-EBC-2026-08-18**\n理由：x'), [
    'ENTITY-FIRST-EXCEPTION-EBC-2026-08-18',
  ])
  assert.deepEqual(findAnchors('沒有 anchor 的研究包'), [])
})

test('epResearchPath 指向該集 research.md', () => {
  assert.equal(epResearchPath('/repo/podcast/ep46/目標價/EP46-目標價-2026-08-18.html'), join('/repo', 'podcast', 'ep46', 'research.md'))
  assert.equal(epResearchPath('/repo/other/cards.html'), null)
})

test('episode root 取最近一層，不受祖先 epNN 路徑污染', () => {
  const file = '/repo/ep45/archive/podcast/ep46/目標價/card.html'
  assert.equal(episodeRootFor(file), join('/repo', 'ep45', 'archive', 'podcast', 'ep46'))
  assert.equal(epResearchPath(file), join('/repo', 'ep45', 'archive', 'podcast', 'ep46', 'research.md'))
})

test('CLI：輸入路徑不存在時必須 nonzero，不能把 IO 錯誤當 report-only 放行', () => {
  const cli = fileURLToPath(new URL('./scan-entity-first.mjs', import.meta.url))
  const run = spawnSync(process.execPath, [cli, '/definitely-missing/entity-first.html'], { encoding: 'utf8' })
  assert.notEqual(run.status, 0, `${run.stdout}\n${run.stderr}`)
  assert.match(run.stderr, /ENOENT|no such file/i)
})

test('CLI：research 路徑存在但讀取失敗時必須 nonzero，不能吞成無 anchor', () => {
  const cli = fileURLToPath(new URL('./scan-entity-first.mjs', import.meta.url))
  const root = mkdtempSync(join(tmpdir(), 'entity-first-io-'))
  try {
    const cardDir = join(root, 'ep46', '目標價')
    mkdirSync(cardDir, { recursive: true })
    const html = join(cardDir, 'card.html')
    writeFileSync(html, '<section class="card">另一家亞系外資調降目標價</section>\n')
    mkdirSync(join(root, 'ep46', 'research.md'))
    const run = spawnSync(process.execPath, [cli, html], { encoding: 'utf8' })
    assert.notEqual(run.status, 0, `${run.stdout}\n${run.stderr}`)
    assert.match(run.stderr, /EISDIR|directory|illegal operation/i)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
