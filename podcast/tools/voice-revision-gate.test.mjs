import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { checkVoiceRevision, checkSelfReviewOutput } from './check-cowork-staged.mjs'

const sha = value => crypto.createHash('sha256').update(value).digest('hex')
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'voice-revision-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const original = '# 第一段\n老實說，營收100億元，毛利二十。\n<!-- event-review:one -->\n'
  const revised = original.replace('老實說，', '坦白講，')
  const baseline = 'ep55/cowork/voice-original.md'
  const current = 'ep55/cowork/staged/broadcast-script.md'
  fs.mkdirSync(path.join(root, 'ep55/cowork/staged'), { recursive: true })
  fs.writeFileSync(path.join(root, baseline), original)
  fs.writeFileSync(path.join(root, current), revised)
  return { root, original, revised, current, baseline, brief: { episode: 'ep55' }, review: { voice_revision: { baseline_path: baseline, baseline_sha256: sha(original) } } }
}

test('真 Python 通過純口吻；四種改動各非零，不能靠自審宣稱 PASS', t => {
  const f = fixture(t)
  assert.deepEqual(checkVoiceRevision(f.root, f.brief, f.review, f.revised), [])
  for (const [from, to] of [['100', '101'], ['二十', '三十'], ['第一段', '第一節'], ['event-review:one', 'event-review:two']]) {
    const revised = f.revised.replace(from, to)
    fs.writeFileSync(path.join(f.root, f.current), revised)
    const errors = checkVoiceRevision(f.root, f.brief, f.review, revised)
    assert.match(errors.join('\n'), /四項檢查未通過/u)
    assert.match(errors.join('\n'), /FAIL/u)
  }
})

test('原稿 SHA 比原始 bytes，非法 UTF-8 在 Python 之前就擋下', t => {
  const f = fixture(t)
  const bytes = Buffer.concat([Buffer.from(f.original), Buffer.from([255])])
  fs.writeFileSync(path.join(f.root, f.baseline), bytes)
  let called = false
  const runner = () => { called = true; return { status: 0 } }
  f.review.voice_revision.baseline_sha256 = sha(bytes.toString('utf8'))
  assert.match(checkVoiceRevision(f.root, f.brief, f.review, f.revised, runner).join(''), /SHA/u)
  f.review.voice_revision.baseline_sha256 = sha(bytes)
  assert.ok(checkVoiceRevision(f.root, f.brief, f.review, f.revised, runner).length)
  assert.equal(called, false)
})

test('初稿無 voice-only 宣稱與 EP54 舊集均不追套', t => {
  const f = fixture(t)
  assert.deepEqual(checkVoiceRevision(f.root, f.brief, {}, f.revised), [])
  assert.deepEqual(checkVoiceRevision(f.root, { episode: 'ep54' }, { voice_revision: null }, f.revised), [])
  assert.ok(checkVoiceRevision(f.root, f.brief, { voice_revision: null }, f.revised).length)
})

test('來源漂移、缺件、越界、symlink與自比均擋下', t => {
  const f = fixture(t)
  const call = baseline_path => checkVoiceRevision(f.root, f.brief, { voice_revision: { baseline_path, baseline_sha256: sha(f.original) } }, f.revised)
  for (const p of ['ep54/cowork/original.md', '/tmp/original.md', 'ep55/cowork/../../../original.md', f.current, 'ep55/cowork/missing.md']) assert.ok(call(p).length, p)
  fs.symlinkSync(path.join(f.root, f.baseline), path.join(f.root, 'ep55/cowork/link.md'))
  assert.ok(call('ep55/cowork/link.md').length)
  fs.writeFileSync(path.join(f.root, f.baseline), f.original + '變動')
  assert.match(call(f.baseline).join(''), /SHA/u)
})

test('Python失敗與驗證途中稿變動不放行', t => {
  const f = fixture(t)
  assert.ok(checkVoiceRevision(f.root, f.brief, f.review, f.revised, () => ({ status: null, error: new Error('timeout') })).length)
  assert.ok(checkVoiceRevision(f.root, f.brief, f.review, f.revised, () => {
    fs.writeFileSync(path.join(f.root, f.current), 'changed')
    return { status: 0 }
  }).length)
})

test('parent symlink 自比／跨集與 hardlink 自比均拒絕', t => {
  const f = fixture(t)
  fs.symlinkSync('staged', path.join(f.root, 'ep55/cowork/alias'))
  const check = (p, text) => checkVoiceRevision(f.root, f.brief, { voice_revision: { baseline_path: p, baseline_sha256: sha(text) } }, f.revised)
  assert.ok(check('ep55/cowork/alias/broadcast-script.md', f.revised).length)
  fs.mkdirSync(path.join(f.root, 'ep54/cowork'), { recursive: true })
  fs.writeFileSync(path.join(f.root, 'ep54/cowork/old.md'), f.original)
  fs.symlinkSync('../../ep54/cowork', path.join(f.root, 'ep55/cowork/cross'))
  assert.match(check('ep55/cowork/cross/old.md', f.original).join(''), /realpath/u)
  fs.linkSync(path.join(f.root, f.current), path.join(f.root, 'ep55/cowork/hardlink.md'))
  assert.ok(check('ep55/cowork/hardlink.md', f.revised).length)
})

test('實際 self-review consumer 接到 Python，當版來源與四問有效仍擋數字改寫', t => {
  const f = fixture(t)
  const revised = f.revised.replace('100', '101')
  const research = '# 研究\n來源內容'; const title = '# 標題\n內容'
  fs.writeFileSync(path.join(f.root, f.current), revised)
  fs.writeFileSync(path.join(f.root, 'ep55/cowork/staged/research-pack.md'), research)
  const review = {
    schema_version: 'cowork-self-review/1', episode: 'ep55', reviewed_at: new Date().toISOString(),
    sources: Object.fromEntries(Object.entries({ research, script: revised, title }).map(([k, text]) => [k, { sha256: sha(text) }])),
    answers: Object.fromEntries(['promise', 'sequence', 'listener', 'delivery'].map(k => [k, { answer: '讀過並核對', anchor: '營收101億元' }])),
    lessons: { applied: [], next_check: '核對實錄' }, blocking_findings: [], ...f.review,
  }
  fs.writeFileSync(path.join(f.root, 'ep55/cowork/review.md'), '```cowork-self-review\n' + JSON.stringify(review) + '\n```')
  assert.match(checkSelfReviewOutput(f.root, f.brief, revised, title).join('\n'), /voice-only revision.*四項檢查未通過/u)
})
