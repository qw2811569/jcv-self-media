import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import test from 'node:test'

const script = path.join(import.meta.dirname, 'script-vs-delivery.py')
// 固定保留 Cowork 修正前的局部算法作負控制，不依賴待刪整份 .bak。
const probe = String.raw`
import importlib.util,json,re,sys
sys.dont_write_bytecode=True
spec=importlib.util.spec_from_file_location('svd',sys.argv[1])
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
def legacy(t,minlen=12):
    out=[]
    for ln in m.strip(t).split('\n'):
        s=ln.strip()
        if not s or s.startswith(('#','>','|','---','!')): continue
        for seg in re.split(r'(?<=[。！？])',s):
            seg=seg.strip()
            if len(m.han(seg))>=minlen: out.append(seg)
    return out
t=sys.stdin.read(); old=legacy(t); new=m.paras(t)
ascii_run=re.compile(r'[0-9A-Za-z]+')
print(json.dumps(dict(legacy_segments=len(old),current_segments=len(new),
    input_han=len(m.han(t)),retained_han=sum(len(m.han(x)) for x in new),
    ascii_runs_input=len(ascii_run.findall(t)),
    ascii_runs_output=len(ascii_run.findall(' '.join(new)))),ensure_ascii=False))
`
function run(text) {
  const r = spawnSync('python3', ['-c', probe, script], { input: text, encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  return JSON.parse(r.stdout)
}
const clause = '今天市場正在變化'; // 8 字，一行一短語時小於 minlen。
test('D 三種 ASR 排版：正常標點／只有逗號的多行／每行不足十二字', () => {
  const fixtures = {
    a_normal: Array(150).fill(clause.repeat(5) + '。').join('\n'),
    b_comma_only: Array(150).fill(Array(5).fill(clause).join('，')).join('\n'),
    c_short_lines: Array(750).fill(clause).join('\n'),
  }
  for (const [layout, text] of Object.entries(fixtures)) {
    const result = run(text)
    console.log(`ASR_LAYOUT ${layout} ${JSON.stringify(result)}`)
    assert.ok(result.current_segments > 100)
    assert.equal(result.retained_han, result.input_han)
    if (layout === 'c_short_lines') assert.ok(result.legacy_segments < 20)
  }
})

test('D 修正：零句號也零換行、只有逗號的長串要切成可比段落且不丟字', () => {
  const result = run(Array(750).fill(clause).join('，'))
  console.log(`ASR_LAYOUT b_flat_comma_only ${JSON.stringify(result)}`)
  assert.ok(result.current_segments > 100)
  assert.equal(result.retained_han, result.input_han)
})

test('D 修正：連逗號都沒有的純長串也要有硬上界，不整篇變 1 段', () => {
  const result = run(clause.repeat(600))
  console.log(`ASR_LAYOUT e_no_punct_at_all ${JSON.stringify(result)}`)
  assert.ok(result.current_segments > 100)
  assert.equal(result.retained_han, result.input_han)
})

test('D 修正：短尾不能被吞——逗號長串長度非 chunk 整數倍時尾段仍要保留', () => {
  const result = run(Array(751).fill(clause).join('，'))
  console.log(`ASR_LAYOUT f_short_tail ${JSON.stringify(result)}`)
  assert.equal(result.retained_han, result.input_han)
})

test('D 修正：CRLF 換行不能讓長段落規則失效', () => {
  const text = Array(150).fill(clause.repeat(5) + '。').join('\r\n')
  const result = run(text)
  console.log(`ASR_LAYOUT g_crlf ${JSON.stringify(result)}`)
  assert.ok(result.current_segments > 100)
  assert.equal(result.retained_han, result.input_han)
})

test('D 修正：數字/英文夾在漢字之間，逗號長串不能把 ABC123 切斷', () => {
  const mixedClause = '今天ABC123市場正在變化'
  const result = run(Array(750).fill(mixedClause).join('，'))
  console.log(`ASR_LAYOUT h_digits_with_commas ${JSON.stringify(result)}`)
  assert.ok(result.current_segments > 100)
  assert.equal(result.retained_han, result.input_han)
  assert.equal(result.ascii_runs_output, result.ascii_runs_input)
})

test('D 修正：數字/英文夾在漢字之間，連逗號都沒有時硬上界也不能切斷 ABC123', () => {
  const mixedClause = '今天ABC123市場正在變化'
  const result = run(mixedClause.repeat(600))
  console.log(`ASR_LAYOUT i_digits_no_punct ${JSON.stringify(result)}`)
  assert.ok(result.current_segments > 100)
  assert.equal(result.retained_han, result.input_han)
  assert.equal(result.ascii_runs_output, result.ascii_runs_input)
})

test('D 修正（Round7）：短 buf 累積到快滿又接大 piece，收尾短尾不能把段推過 chunk*2', () => {
  const text = '甲甲甲\n'.repeat(13) + '乙'.repeat(80) + '\n' + '丙'.repeat(11)
  const probe2 = String.raw`
import importlib.util,json,re,sys
sys.dont_write_bytecode=True
spec=importlib.util.spec_from_file_location('svd',sys.argv[1])
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
t=sys.stdin.read(); new=m.paras(t)
print(json.dumps(dict(parts_han=[len(m.han(x)) for x in new],
    input_han=len(m.han(t)),retained_han=sum(len(m.han(x)) for x in new)),ensure_ascii=False))
`
  const r = spawnSync('python3', ['-c', probe2, script], { input: text, encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  const result = JSON.parse(r.stdout)
  console.log(`ASR_LAYOUT j_buffer_bound ${JSON.stringify(result)}`)
  assert.equal(result.retained_han, result.input_han)
  assert.ok(result.parts_han.every(n => n <= 80), JSON.stringify(result.parts_han))
})
