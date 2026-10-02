import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import test from 'node:test'

const tool = path.join(import.meta.dirname, 'voice-lexicon-candidates.py')
const svd = path.join(import.meta.dirname, 'script-vs-delivery.py')
function setup(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'voice-candidate-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  return root
}
function put(root, rel, text) {
  const p = path.join(root, rel)
  fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text)
}
function pair(root, e, d, s) {
  put(root, `ep${e}/draft.md`, d); put(root, `ep${e}/ep${e}-逐字稿.md`, s)
}
function run(root, e, args = []) {
  return spawnSync('python3', [tool, `ep${e}`, '--podcast-dir', root, ...args], { encoding: 'utf8' })
}
function output(root, e) { return JSON.parse(fs.readFileSync(path.join(root, `data/voice-lexicon-candidates/ep${e}.json`))) }
const base = '大家好，這次公司產品有甚麼變化需要我們一起來看。'

test('Claude 反證：短影音標題不污染 cleaned 趨勢；raw 僅供舊 CLI 重現', t => {
  const root = setup(t)
  pair(root, 1, base, base)
  assert.equal(run(root, 1).status, 0)
  const before = output(root, 1).timeline[0].cleaned_metrics
  pair(root, 1, base + '\n## 🎬 短影片標題並非實際口播\n', base + '\n🎬 這個標題不是主持人所說\n')
  assert.equal(run(root, 1).status, 0)
  const row = output(root, 1).timeline[0]
  assert.deepEqual(row.cleaned_metrics, before)
  assert.ok(row.script_han_chars > row.cleaned_metrics.script_han_chars)
})

test('三個不同集數門檻／零次錄音／自發門檻；只寫候選，不改來源', t => {
  const root = setup(t)
  for (const e of [1, 2, 3]) pair(root, e, base + '各位好，各位好。', base + '我相信這個事情。')
  put(root, 'voice-lexicon-奎叔.md', '禁止自動回寫 C 區')
  const before = fs.readFileSync(path.join(root, 'ep3/draft.md'))
  const r = run(root, 3)
  assert.equal(r.status, 0, r.stderr)
  const j = output(root, 3)
  const refused = j.candidates.find(x => x.word === '各位好')
  assert.deepEqual(refused.script_episodes, ['ep1', 'ep2', 'ep3'])
  assert.equal(refused.script_total, 6)
  assert.equal(refused.evidence.length, 3)
  assert.match(refused.evidence[0].script_excerpt, /各位好/)
  assert.equal(j.candidates.find(x => x.word === '我相信').kind, 'own_word_candidate')
  assert.equal(j.auto_promote, false)
  assert.equal(fs.readFileSync(path.join(root, 'voice-lexicon-奎叔.md'), 'utf8'), '禁止自動回寫 C 區')
  assert.deepEqual(fs.readFileSync(path.join(root, 'ep3/draft.md')), before)
})

test('單集重複多次不湊三集；稿曾寫一次不稱純自發；錄曾出現不稱拒唸', t => {
  const root = setup(t)
  for (const e of [1, 2, 3]) pair(root, e, base + '各位好。' + (e === 1 ? '我相信。老實說。' : ''), base + '我相信。' + (e === 2 ? '各位好。' : ''))
  const j = JSON.parse(run(root, 3, ['--check']).stdout)
  assert.ok(!j.candidates.some(x => ['我相信', '各位好', '老實說'].includes(x.word)))
  assert.ok(j.filtered.find(x => x.word === '各位好').filtered_reasons.includes('transcript_count_not_zero'))
  assert.ok(j.filtered.find(x => x.word === '我相信').filtered_reasons.includes('script_count_not_zero'))
  assert.equal(fs.existsSync(path.join(root, 'data')), false)
})

test('本人明定可用、額外詞三集及未來集排除；重跑 idempotent', t => {
  const root = setup(t)
  for (const e of [1, 2, 3]) pair(root, e, base + '老實說。坦白講。歡迎回到。', base)
  pair(root, 4, base, base + '歡迎回到。')
  put(root, 'terms.json', JSON.stringify(['歡迎回到']))
  const args = ['--terms-file', path.join(root, 'terms.json')]
  assert.equal(run(root, 3, args).status, 0)
  const file = path.join(root, 'data/voice-lexicon-candidates/ep3.json')
  const before = fs.readFileSync(file)
  const j = output(root, 3)
  assert.ok(j.candidates.some(x => x.word === '歡迎回到'))
  assert.ok(j.filtered.find(x => x.word === '老實說').filtered_reasons.includes('owner_ruled_usable'))
  assert.equal(j.timeline.length, 3)
  assert.equal(run(root, 3, args).status, 0)
  assert.deepEqual(fs.readFileSync(file), before)
})

test('訪談、廣告、錄後改稿不算語料；UTF8 損壞明確失敗', t => {
  const root = setup(t)
  for (const e of [1, 2, 3, 4, 5]) pair(root, e, base, base)
  put(root, 'ep1/speakers.json', '{}')
  put(root, 'ep2/published-audio-source.json', '{}')
  put(root, 'ep3/recording-binding.json', JSON.stringify({ targets: [{ rel: 'draft.md', sha256: 'wrong' }] }))
  put(root, 'ep5/ep5-逐字稿.md', '來賓: Tesla\n' + base)
  const j = JSON.parse(run(root, 5, ['--check']).stdout)
  assert.deepEqual(j.corpus.eligible_episodes, ['ep4'])
  assert.equal(j.corpus.excluded.length, 4)
  put(root, 'ep4/ep4-逐字稿.md', Buffer.from([0xff]))
  const r = run(root, 4)
  assert.equal(r.status, 2)
  assert.match(r.stderr, /VOICE_CANDIDATES_ERROR/)
  assert.equal(fs.existsSync(path.join(root, 'data')), false)
})

test('缺本集不得冒充；缺稿留 GAP；完全同文零候選；現行算法一致', t => {
  const root = setup(t)
  pair(root, 1, base, base)
  assert.equal(run(root, 2).status, 2)
  put(root, 'ep2/ep2-逐字稿.md', base)
  assert.equal(run(root, 2).status, 0)
  assert.equal(output(root, 2).status, 'GAP')
  const j = output(root, 2).timeline[0]
  assert.equal(j.added_candidates, 0)
  assert.equal(j.skipped_candidates, 0)
  assert.equal(j.fixed_cover_lt_035.added, 0)
  const d = JSON.parse(spawnSync('python3', [svd, '1', '--podcast-dir', root, '--json'], { encoding: 'utf8' }).stdout)
  assert.equal(j.script_han_chars, d.script_han_chars)
  assert.equal(j.added_candidates, d.added_candidates.length)
})

test('錄音 binding 相符留來源證據；片頭註記不能當詞彙', t => {
  const root = setup(t)
  for (const e of [1, 2, 3]) pair(root, e, '# 各位好\n> 各位好\n<!-- 各位好 -->\n' + base, base)
  put(root, 'ep3/recording-binding.json', JSON.stringify({ targets: [{ rel: 'draft.md', sha256: createHash('sha256').update(fs.readFileSync(path.join(root, 'ep3/draft.md'))).digest('hex') }] }))
  const j = JSON.parse(run(root, 3, ['--check']).stdout)
  assert.equal(j.corpus.sources.at(-1).baseline, 'matches_recording_binding_draft')
  assert.equal(j.filtered.find(x => x.word === '各位好').script_total, 0)
})
