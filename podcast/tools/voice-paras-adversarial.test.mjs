import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import test from 'node:test'

const script = path.join(import.meta.dirname, 'script-vs-delivery.py')
const probe = String.raw`
import importlib.util,json,sys
sys.dont_write_bytecode=True
spec=importlib.util.spec_from_file_location('svd',sys.argv[1]);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
rows=json.load(sys.stdin)
print(json.dumps([dict(label=x['label'],parts=m.paras(x['text']),han=m.han(x['text'])) for x in rows],ensure_ascii=False))
`
function run(rows) {
  const r = spawnSync('python3', ['-c', probe, script], { input: JSON.stringify(rows), encoding: 'utf8', timeout: 5000, maxBuffer: 8 * 1024 * 1024 })
  assert.equal(r.status, 0, r.stderr || String(r.error))
  return JSON.parse(r.stdout)
}
const han = s => (s.match(/[\u4e00-\u9fff]/g) || []).join('')

test('Codex 獨立反證：固定種子 200 組連續合併壓力測試，保字序與上界', () => {
  let state = 20260914
  const next = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0)
  const sizes = [1, 3, 7, 11, 12, 39, 40, 41, 79, 80, 81, 119, 130]
  const rows = Array.from({ length: 200 }, (_, i) => ({
    label: `seeded-${i}`,
    text: Array.from({ length: 60 }, (_, k) => '甲乙丙丁戊己'[k % 6].repeat(sizes[next() % sizes.length]) + 'EPS１２３α99').join('\n'),
  }))
  const result = run(rows)
  let max = 0
  for (let i = 0; i < result.length; i++) {
    const parts = result[i].parts
    assert.equal(parts.join('').replace(/\s/g, ''), rows[i].text.replace(/\s/g, ''), rows[i].label)
    for (const p of parts) {
      max = Math.max(max, han(p).length)
      assert.ok(han(p).length <= 80, rows[i].label)
    }
  }
  console.log('CHAINED_BOUND', JSON.stringify({ cases: rows.length, pieces_per_case: 60, maximum_han: max }))
})

test('Codex 獨立反證：短段緩衝與短尾再合併仍有 80 字上界', () => {
  const text = '甲甲甲\n'.repeat(13) + '乙'.repeat(80) + '\n' + '丙'.repeat(11)
  const [row] = run([{ label: 'buffer-overflow-130', text }])
  console.log('BUFFER_BOUND', JSON.stringify({ lengths: row.parts.map(p => han(p).length), retained: han(row.parts.join('')).length }))
  assert.equal(han(row.parts.join('')), han(text))
  assert.ok(row.parts.every(p => han(p).length <= 80))
})

test('Codex 獨立反證：混合全形數字、希臘字與英文原序保留', () => {
  const text = ('甲乙丙丁ＡＢＣ１２３αβEPS123.45戊己庚辛，').repeat(751) + '尾'
  const [row] = run([{ label: 'unicode-mixed', text }])
  assert.equal(row.parts.join('').replace(/\s/g, ''), text)
  assert.ok(row.parts.every(p => han(p).length <= 80))
})

test('Codex 獨立反證：純長串與逗號長串保留字序，不丟尾字且長度有界', () => {
  const rows = [12, 39, 40, 41, 79, 80, 81, 6011].flatMap(n => {
    const text = Array.from({ length: n }, (_, i) => '甲乙丙丁戊己庚辛'[i % 8]).join('')
    return [{ label: `plain-${n}`, text }, { label: `comma-${n}`, text: [...text].join('，') }]
  })
  for (const row of run(rows)) {
    assert.equal(han(row.parts.join('')), row.han, row.label)
    assert.ok(row.parts.every(p => han(p).length <= 80), row.label)
    if (row.han.length > 6000) assert.ok(row.parts.length > 100, row.label)
  }
})

test('Codex 獨立反證：CRLF短尾、數字英文與中間標記不能吞字或造出標記內容', () => {
  const first = '這是固定的測試內容'.repeat(5)
  const text = `${first}\r\n尾端這七個漢字`
  const marked = `# 不應被念出的標題\r\n[00:03] ${first}\r\n<!-- 不應被念出的標記 -->\r\n營收EPS123.45成長百分之十${first}，最後ABC99結束`
  const rows = run([{ label: 'short-tail', text }, { label: 'marked', text: marked }])
  assert.equal(han(rows[0].parts.join('')), han(text))
  const actual = rows[1].parts.join('').replace(/\s/g, '')
  const expected = `${first}營收EPS123.45成長百分之十${first}，最後ABC99結束`.replace(/\s/g, '')
  assert.equal(actual, expected)
})
