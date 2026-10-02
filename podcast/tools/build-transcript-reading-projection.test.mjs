import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { buildReadingProjection, loadApprovedMarkers } from './build-transcript-reading-projection.mjs'

const toolsDir = path.dirname(fileURLToPath(import.meta.url))
const runner = path.join(toolsDir, 'build-transcript-reading-projection.mjs')
const source = '# EP60 逐字稿（正式上架音檔）\n\n> 製作工具、SHA、修正表\n\n[00:00] 大家好\n[00:02] 20乘48，我說980\n[00:04] 瑞翼［辨識不清］\n'
const publishedAudioSource = { episode: 'ep60', kind: 'official_published_audio_not_recording_master' }
const heading = '# 逐字稿（正式上架音檔，非錄音母帶 · 含 0 支短影音標記 · ASR 初稿未聽校）'
const expected = `${heading}\n\n[00:00] 大家好\n[00:02] 20乘48，我說980\n[00:04] 瑞翼［辨識不清］\n`
const project = (extra = {}) => buildReadingProjection({ episode: 'ep60', source, publishedAudioSource, ...extra })
const sha256 = (value) => createHash('sha256').update(value).digest('hex')

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'transcript-reading-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const ep = path.join(root, 'ep60')
  fs.mkdirSync(ep)
  fs.writeFileSync(path.join(ep, 'ep60-逐字稿.md'), source)
  fs.writeFileSync(path.join(ep, 'published-audio-source.json'), JSON.stringify(publishedAudioSource))
  return { root, ep, output: path.join(ep, 'ep60-逐字稿.notion.md') }
}
function cli(root, args = [], script = runner) {
  return spawnSync(process.execPath, [script, 'ep60', '--root', root, ...args], { encoding: 'utf8' })
}

test('閱讀版保留每句原話、時間與最小疑點；製作說明不上投影', () => {
  assert.equal(project(), expected)
  assert.equal(project().includes('960'), false)
})
test('無 sidecar 不宣稱正式上架或母帶，也不捏造日期', () => {
  const output = project({ publishedAudioSource: null })
  assert.match(output, /來源音檔身分未確認/u)
  assert.doesNotMatch(output, /真集錄音|\d{4}-\d{2}-\d{2}/u)
})
test('sidecar 集數和 kind 都必須相符', () => {
  for (const sidecar of [{ ...publishedAudioSource, episode: 'ep59' }, { ...publishedAudioSource, kind: 'recording_master' }]) {
    assert.throws(() => project({ publishedAudioSource: sidecar }), /身分不符/u)
  }
})
test('只剔除剪輯刪除線及行尾內部錨點，不刪原話', () => {
  assert.equal(project({ source: source.replace('大家好', '~~大家~~好  ⟵ 主角／答案') }), expected)
  assert.throws(() => project({ source: source.replace('大家好', '~~大家好') }), /未閉合/u)
})
test('code fence、審核 footer 和其時間碼範例不混進實錄', () => {
  const fenced = source.replace('[00:00]', '```text\n[00:00] 這是測試不是實錄\n```\n[00:00]')
  assert.equal(project({ source: `${fenced}\n## 辨識疑點與核對紀錄\n[00:09] 審核範例\n` }), expected)
})
test('正文裡提到 SHA 或製作並不等於內部紀錄', () => {
  assert.match(project({ source: source.replace('大家好', '我說製作流程和SHA') }), /\[00:00\] 我說製作流程和SHA/u)
})
test('同一秒多句合法；倒退、壞格式、空正文與錯集數會擋', () => {
  assert.match(project({ source: source.replace('[00:02]', '[00:00]') }), /980/u)
  assert.throws(() => project({ source: source.replace('[00:04]', '[00:01]') }), /倒退/u)
  assert.throws(() => project({ source: source.replace('[00:04]', '[00:99]') }), /不支援/u)
  assert.throws(() => project({ source: '# EP60 逐字稿\n> 工具\n' }), /沒有時間碼/u)
  assert.throws(() => project({ episode: 'ep59' }), /集數不符/u)
})
test('CRLF 正規化成 LF；太長的單句會在輸出前擋下', () => {
  assert.equal(project({ source: source.replaceAll('\n', '\r\n') }), expected)
  assert.throws(() => project({ source: source.replace('大家好', '字'.repeat(2000)) }), /上限/u)
})
const markers = [
  { id: 1, title: '標題一', fromIndex: 0, toIndex: 0, from_seconds: 0, to_seconds: 2 },
  { id: 2, title: '標題二', fromIndex: 1, toIndex: 2, from_seconds: 2, to_seconds: 5 },
]
test('定案只投影標題與正式音檔起訖；每支有相鄰的成對結束標記', () => {
  const output = project({ markers })
  assert.match(output, /含 2 支短影音標記/u)
  assert.match(output, /## 🎬 短影片 #1｜標題「標題一」｜正式音檔 00:00\.00–00:02\.00\n\[00:00\] 大家好\n## 這裡結束/u)
  assert.equal((output.match(/^## 這裡結束$/gmu) || []).length, 2)
  assert.doesNotMatch(output, /字卡|答案|主角|SHA|刪除線/u)
})
test('不接受手貼標記、重疊、候選編號或無正式 MP3 時間', () => {
  assert.throws(() => project({ source: `${source}## 🎬 短影片 #1｜候選\n` }), /手標/u)
  for (const change of [{ id: 3 }, { fromIndex: 0 }, { toIndex: 9 }, { from_seconds: NaN }, { from_seconds: -1 }, { to_seconds: 2 }, { title: '標題\nSHA' }]) {
    assert.throws(() => project({ markers: [markers[0], { ...markers[1], ...change }] }), /無效/u)
  }
})
test('CLI 可重跑，候選表不會變定案；--check 與一字 output mutation', (t) => {
  const f = fixture(t)
  const candidates = path.join(f.ep, 'shorts-candidates.json')
  fs.writeFileSync(candidates, JSON.stringify({ clips: [{ n: 1, title: '未定案' }] }))
  const candidateHash = sha256(fs.readFileSync(candidates))
  assert.equal(cli(f.root).status, 0)
  assert.equal(fs.readFileSync(f.output, 'utf8'), expected)
  assert.equal(cli(f.root).status, 0)
  assert.equal(cli(f.root, ['--check']).status, 0)
  fs.writeFileSync(f.output, expected.replace('大家好', '大家壞'))
  const failed = cli(f.root, ['--check'])
  assert.equal(failed.status, 1)
  assert.match(failed.stderr, /不一致/u)
  assert.match(fs.readFileSync(f.output, 'utf8'), /大家壞/u)
  fs.writeFileSync(f.output, expected)
  assert.equal(cli(f.root, ['--check']).status, 0)
  assert.equal(sha256(fs.readFileSync(candidates)), candidateHash)
})
test('input mutation 會使 --check 變紅，不回寫舊輸出', (t) => {
  const f = fixture(t)
  assert.equal(cli(f.root).status, 0)
  fs.writeFileSync(path.join(f.ep, 'ep60-逐字稿.md'), source.replace('980', '960'))
  assert.equal(cli(f.root, ['--check']).status, 1)
  assert.equal(fs.readFileSync(f.output, 'utf8'), expected)
})
test('兩個乾淨 root、不同 cwd 生成 byte-equivalent 產物', (t) => {
  const a = fixture(t), b = fixture(t)
  assert.equal(cli(a.root).status, 0)
  assert.equal(cli(b.root).status, 0)
  assert.equal(sha256(fs.readFileSync(a.output)), sha256(fs.readFileSync(b.output)))
  assert.equal(fs.readFileSync(a.output, 'utf8'), expected)
})
test('CLI 只讀既有 sidecar；壞 JSON 失敗後輸出不變', (t) => {
  const f = fixture(t)
  assert.equal(cli(f.root).status, 0)
  fs.writeFileSync(path.join(f.ep, 'published-audio-source.json'), '{bad')
  assert.equal(cli(f.root).status, 1)
  assert.equal(fs.readFileSync(f.output, 'utf8'), expected)
})
function shortsFixture(t) {
  const f = fixture(t)
  fs.mkdirSync(path.join(f.root, 'tools'))
  // adapter fixture；不宣稱真實 check-shorts 的素材已通過。
  fs.writeFileSync(path.join(f.root, 'tools/render-shorts.mjs'), 'process.exit(0)\n')
  fs.writeFileSync(path.join(f.ep, 'shorts.json'), JSON.stringify({ clips: [
    { n: 1, title: '已選段', from_cue: 1, to_cue: 3 },
  ] }))
  fs.writeFileSync(path.join(f.ep, 'shorts-render-receipt.json'), JSON.stringify({ episode: 'ep60', clips: [
    { id: 1, from_cue: 1, to_cue: 3, audio_window: { from_seconds: 0, to_seconds: 5 } },
  ] }))
  fs.writeFileSync(path.join(f.ep, 'transcript-timing.json'), JSON.stringify({ cues: [
    { i: 1, at: '00:00', text: '大家好' },
    { i: 2, at: '00:02', text: '20乘48，我說980' },
    { i: 3, at: '00:04', text: '瑞翼［辨識不清］' },
  ] }))
  return f
}
test('短影音 adapter 綁 source/timing 與正式音檔窗，不採標註版字卡', (t) => {
  const f = shortsFixture(t)
  const selected = loadApprovedMarkers(f.root, 'ep60', source)
  assert.equal(selected[0].title, '已選段')
  assert.equal(selected[0].toIndex, 2)
  assert.throws(() => loadApprovedMarkers(f.root, 'ep60', source.replace('980', '960')), /不一致/u)
})
test('mutate renderer current gate 為 FAIL，CLI 不產出閱讀版', (t) => {
  const f = shortsFixture(t)
  fs.writeFileSync(path.join(f.root, 'tools/render-shorts.mjs'), 'if (process.argv.at(-1) !== "--check") process.exit(2); console.error("STALE_RECEIPT"); process.exit(1)\n')
  const result = cli(f.root)
  assert.equal(result.status, 1)
  assert.match(result.stderr, /STALE_RECEIPT/u)
  assert.equal(fs.existsSync(f.output), false)
})
test('missing formal audio window mutation 擋下 receipt', (t) => {
  const f = shortsFixture(t)
  const receipt = path.join(f.ep, 'shorts-render-receipt.json')
  const d = JSON.parse(fs.readFileSync(receipt))
  delete d.clips[0].audio_window
  fs.writeFileSync(receipt, JSON.stringify(d))
  assert.throws(() => loadApprovedMarkers(f.root, 'ep60', source), /正式音檔時間/u)
})

test('真 sync consumer 接受新來源 heading、legacy heading，仍拒絕未知 heading', (t) => {
  const f = fixture(t)
  const preloader = path.join(f.root, 'fetch-fixture.mjs')
  // 無 live 網路、無寫 API；合成憑證只供 consumer 的 config parser。
  fs.writeFileSync(preloader, `globalThis.fetch = async (url, options) => {
    if (options.method !== 'GET') throw Error('MUTATION_FORBIDDEN');
    return new Response(JSON.stringify(String(url).includes('/children') ? {results: [], has_more: false} :
      {id:'00000000-0000-0000-0000-000000000060', properties:{Name:{type:'title',title:[{plain_text:'EP.60｜fixture'}]}}}), {status:200});
  }\n`)
  const runConsumer = (text, outName = 'out') => {
    fs.writeFileSync(f.output, text)
    return spawnSync(process.execPath, ['--import', preloader, path.join(toolsDir, 'sync-transcript-to-notion.mjs'),
      '--page-id', '00000000-0000-0000-0000-000000000060', '--transcript', f.output,
      '--out-dir', path.join(f.root, outName), '--expect-title-prefix', 'EP.60｜'], {
      encoding: 'utf8', env: { ...process.env, NOTION_TOKEN: 'TEST_ONLY_FAKE_TOKEN', OPENAPI_MCP_HEADERS: '' },
    })
  }
  for (const h of [heading, '# 逐字稿（真集錄音 · 2026-10-02 轉錄 · 含 0 支短影音標記 · ASR 機器初稿）']) {
    const result = runConsumer(expected.replace(heading, h))
    assert.equal(result.status, 1)
    assert.match(result.stdout, /expected_transcript_blocks=2/u)
    assert.match(result.stderr, /找到 0 個「節目描述」/u)
    assert.doesNotMatch(result.stderr, /heading_1 格式不符/u)
  }
  const invalid = runConsumer(expected.replace(heading, '# 逐字稿（已人工驗收、錄音母帶）'))
  assert.equal(invalid.status, 1)
  assert.match(invalid.stderr, /heading_1 格式不符/u)
})

test('format compatibility mutation：移除新 heading 支援，真 consumer 測試變紅', (t) => {
  const f = fixture(t)
  const copied = path.join(f.root, 'tools')
  fs.mkdirSync(path.join(copied, 'lib'), { recursive: true })
  fs.copyFileSync(path.join(toolsDir, 'sync-transcript-to-notion.mjs'), path.join(copied, 'sync-transcript-to-notion.mjs'))
  fs.writeFileSync(path.join(copied, 'lib/transcript-reading-heading.mjs'), 'export function isCanonicalTranscriptHeading(h) { return /^逐字稿（真集錄音/u.test(h) }\n')
  fs.writeFileSync(f.output, expected)
  const result = spawnSync(process.execPath, [path.join(copied, 'sync-transcript-to-notion.mjs'),
    '--page-id', 'fixture', '--transcript', f.output, '--out-dir', path.join(f.root, 'out')], { encoding: 'utf8' })
  assert.equal(result.status, 1)
  assert.match(result.stderr, /heading_1 格式不符/u)
})

test('真 sync dry-run consumer 與 reference page 都能讀新 heading 及來源十句', (t) => {
  const f = fixture(t)
  const narration = Array.from({ length: 10 }, (_, i) => `[00:${String(i).padStart(2, '0')}] 原話${i}`).join('\n')
  const canonical = `${heading}\n\n${narration}\n`
  fs.writeFileSync(f.output, canonical)
  const sourceFile = path.join(f.root, 'source.txt')
  fs.writeFileSync(sourceFile, `${narration}\n`)
  const block = (type, text, id) => ({ object: 'block', id, type, has_children: false,
    [type]: type === 'divider' ? {} : { rich_text: [{ type: 'text', text: { content: text, link: null }, plain_text: text }] } })
  const blocks = [block('heading_2', '節目描述', 'description'), block('paragraph', '保留描述', 'description-text'),
    block('divider', '', 'divider'), block('heading_1', heading.slice(2), 'transcript-heading'),
    block('paragraph', narration, 'narration')]
  const preloader = path.join(f.root, 'fetch-live-fixture.mjs')
  fs.writeFileSync(preloader, `globalThis.fetch = async (url, options) => {
    if (options.method !== 'GET') throw Error('MUTATION_FORBIDDEN');
    const data = String(url).includes('/children') ? {results:${JSON.stringify(blocks)},has_more:false} :
      {id:'00000000-0000-0000-0000-000000000060',properties:{Name:{type:'title',title:[{plain_text:'EP.60｜fixture'}]}}};
    return new Response(JSON.stringify(data), {status:200});
  }\n`)
  const run = () => spawnSync(process.execPath, ['--import', preloader, path.join(toolsDir, 'sync-transcript-to-notion.mjs'),
    '--page-id', '00000000-0000-0000-0000-000000000060', '--reference-page-id', 'reference-fixture',
    '--transcript', f.output, '--source-transcript', sourceFile, '--out-dir', path.join(f.root, 'sync-out'),
    '--expect-title-prefix', 'EP.60｜'], { encoding: 'utf8',
    env: { ...process.env, NOTION_TOKEN: 'TEST_ONLY_FAKE_TOKEN', OPENAPI_MCP_HEADERS: '' } })
  const result = run()
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /reference_transcript_first_block_type=heading_1/u)
  assert.match(result.stdout, /timecode_all_source_lines_match=true/u)
  assert.match(result.stdout, /CHECK_ONLY: live Notion 未修改/u)
  const summary = JSON.parse(fs.readFileSync(path.join(f.root, 'sync-out/notion-redo-check-summary.json')))
  assert.equal(summary.mutation_performed, false)
  // 一字 mutation 在真正來源比對前擋住；此 fixture 不存真實憑證。
  fs.writeFileSync(f.output, canonical.replace('原話5', '改寫5'))
  const changed = run()
  assert.equal(changed.status, 1)
  assert.match(changed.stderr, /canonical 不只新增/u)
})

test('code mutation：保留剪輯刪除線時，原始閱讀版測試實際變紅', (t) => {
  const f = fixture(t)
  const copied = path.join(f.root, 'tools')
  fs.mkdirSync(path.join(copied, 'lib'), { recursive: true })
  for (const name of ['transcript-reading-heading.mjs', 'shorts-audio-timeline.mjs']) {
    fs.copyFileSync(path.join(toolsDir, 'lib', name), path.join(copied, 'lib', name))
  }
  const original = fs.readFileSync(runner, 'utf8')
  const mutated = original.replace("text.replace(/~~/gu, '')", 'text')
  assert.notEqual(mutated, original)
  fs.writeFileSync(path.join(copied, path.basename(runner)), mutated)
  fs.copyFileSync(fileURLToPath(import.meta.url), path.join(copied, 'build-transcript-reading-projection.test.mjs'))
  const env = { ...process.env }
  delete env.NODE_TEST_CONTEXT
  const result = spawnSync(process.execPath, ['--test', '--test-name-pattern', '只剔除剪輯刪除線',
    path.join(copied, 'build-transcript-reading-projection.test.mjs')], { encoding: 'utf8', env })
  assert.equal(result.status, 1)
  assert.match(result.stdout, /fail 1/u)
  assert.match(result.stdout, /~~大家~~/u)
})
