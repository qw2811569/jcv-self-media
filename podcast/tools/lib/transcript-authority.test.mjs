import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { listTranscriptCandidates, readTranscriptAuthority, selectTranscript } from './transcript-authority.mjs'
import { freezeBoundMethods, readBoundMethodSnapshots } from './bound-method-snapshots.mjs'
import { resolvePriorActualTranscript, selectPriorTranscriptPath } from '../build-cowork-brief.mjs'

// 每個 expected SHA 都由測試從自己寫進去的 bytes 算，不讀被測程式的輸出。
const sha = (text) => crypto.createHash('sha256').update(Buffer.from(text)).digest('hex')
const MLX = '[00:01] 大家好，歡迎收聽韭菜之聲。（mlx-turbo）\n'
const MD = '# EP60 逐字稿\n> ASR 初稿，尚未全篇人工聽校\n[00:01] 大家好\n'

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'transcript-authority-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.mkdirSync(path.join(root, 'ep60'), { recursive: true })
  const write = (rel, text) => fs.writeFileSync(path.join(root, rel), text)
  const registryPath = path.join(root, 'episode-registry.json')
  write('episode-registry.json', JSON.stringify({ episodes: {
    ep60: { status: 'published', air_date: '2026-10-02', previous_published_episode: null },
  } }))
  const contract = (episode) => ({
    episode, registry: { air_date: '2026-10-07', previous_published_episode: 'ep60' },
    sources: { episodeRegistry: { path: registryPath } },
  })
  return { root, write, contract }
}

const receiptFor = (rows) => JSON.stringify({
  schema_version: 'podcast-transcript-receipt/v1', episode: 'ep60', review_status: 'asr_draft',
  outputs: rows.map(([role, rel, text]) => ({ role, path: rel, sha256: sha(text), bytes: Buffer.byteLength(text) })),
})

test('沒有權威：同 bytes 的別名算一份，但唯一一份也不是已選定，EP61 照樣擋下（Codex R9 N5）', (t) => {
  const f = fixture(t)
  f.write('ep60/ep60.mlx-turbo.txt', MLX)
  f.write('ep60/EP60.txt', MLX)
  const groups = listTranscriptCandidates(f.root, 'ep60')
  assert.deepEqual(groups, [{ sha256: sha(MLX), bytes: Buffer.byteLength(MLX), paths: ['ep60/EP60.txt', 'ep60/ep60.mlx-turbo.txt'], review_status: 'unknown', provenance: null }])
  assert.throws(() => resolvePriorActualTranscript(f.root, f.contract('61')), (error) => {
    assert.match(error.message, /尚未明文選定（候選 1 份，同 bytes 已合併）/u)
    assert.ok(error.message.includes(`ep60/EP60.txt＝ep60/ep60.mlx-turbo.txt sha256=${sha(MLX)} bytes=${Buffer.byteLength(MLX)} review_status=unknown provenance=無`), error.message)
    assert.ok(error.message.includes('select-prior-transcript.mjs ep60 --list'), error.message)
    return true
  })
  // EP60 以前不回溯收緊：照舊分層直接用。
  assert.equal(resolvePriorActualTranscript(f.root, f.contract('60')), 'ep60/EP60.txt')
})

test('沒有權威：內容不同的兩份就擋下，列出 SHA 與 review_status，不依檔名猜', (t) => {
  const f = fixture(t)
  f.write('ep60/ep60.mlx-turbo.txt', MLX)
  f.write('ep60/ep60-逐字稿.md', MD)
  f.write('ep60/transcript-receipt.json', receiptFor([['transcript_markdown', 'ep60/ep60-逐字稿.md', MD]]))
  assert.throws(() => resolvePriorActualTranscript(f.root, f.contract('61')), (error) => {
    assert.match(error.message, /尚未明文選定（候選 2 份/u)
    assert.ok(error.message.includes(`ep60/ep60-逐字稿.md sha256=${sha(MD)} bytes=${Buffer.byteLength(MD)} review_status=asr_draft provenance=ep60/transcript-receipt.json`), error.message)
    assert.ok(error.message.includes(`ep60/ep60.mlx-turbo.txt sha256=${sha(MLX)} bytes=${Buffer.byteLength(MLX)} review_status=unknown provenance=無`), error.message)
    assert.match(error.message, /select-prior-transcript\.mjs ep60/u)
    return true
  })
  // EP60 以前的消費者不回溯收緊：照舊分層，md 排在 .txt sidecar 前。
  assert.equal(resolvePriorActualTranscript(f.root, f.contract('60')), 'ep60/ep60-逐字稿.md')
})

test('選定後：EP61 讀權威那份；review_status 照收據記 asr_draft，不因檔名變成已校對', (t) => {
  const f = fixture(t)
  f.write('ep60/ep60.mlx-turbo.txt', MLX)
  f.write('ep60/ep60-逐字稿.md', MD)
  f.write('ep60/transcript-receipt.json', receiptFor([['transcript_markdown', 'ep60/ep60-逐字稿.md', MD]]))
  const chosen = selectTranscript({ podcastDir: f.root, episode: 'ep60', path: 'ep60/ep60-逐字稿.md', sha256: sha(MD), reason: '有時間碼與修正表', selectedBy: 'Claude' })
  assert.deepEqual([chosen.generation, chosen.path, chosen.review_status], [1, 'ep60/ep60-逐字稿.md', 'asr_draft'])
  const selection = JSON.parse(fs.readFileSync(path.join(f.root, 'ep60/transcript-selection.g1.json'), 'utf8'))
  assert.deepEqual(selection.selected, { path: 'ep60/ep60-逐字稿.md', sha256: sha(MD), bytes: Buffer.byteLength(MD) })
  assert.equal(selection.candidates_at_selection.length, 2)
  assert.equal(resolvePriorActualTranscript(f.root, f.contract('61')), 'ep60/ep60-逐字稿.md')
  // 旁邊後來多一份 ASR 也不影響：權威先於候選。
  f.write('ep60/EP60.txt', 'later ASR\n')
  assert.equal(resolvePriorActualTranscript(f.root, f.contract('61')), 'ep60/ep60-逐字稿.md')
})

test('權威鏈任一環被動過就擋下，不退回檔名解析', (t) => {
  const cases = {
    選中的檔被改: (f) => f.write('ep60/ep60.mlx-turbo.txt', `${MLX}多一行\n`),
    選擇收據被改: (f) => fs.appendFileSync(path.join(f.root, 'ep60/transcript-selection.g1.json'), ' '),
    指標被刪但收據還在: (f) => fs.rmSync(path.join(f.root, 'ep60/transcript-authority.json')),
    指標換成_symlink: (f) => {
      const pointer = path.join(f.root, 'ep60/transcript-authority.json')
      fs.renameSync(pointer, path.join(f.root, 'ep60/elsewhere.json'))
      fs.symlinkSync(path.join(f.root, 'ep60/elsewhere.json'), pointer)
    },
  }
  for (const [label, damage] of Object.entries(cases)) {
    const f = fixture(t)
    f.write('ep60/ep60.mlx-turbo.txt', MLX)
    selectTranscript({ podcastDir: f.root, episode: 'ep60', path: 'ep60/ep60.mlx-turbo.txt', sha256: sha(MLX), reason: 'only one', selectedBy: 'Claude' })
    damage(f)
    assert.throws(() => resolvePriorActualTranscript(f.root, f.contract('61')), /權威鏈驗不過，不退回檔名解析/u, label)
  }
})

test('選擇時的拒絕：SHA 不符、非候選檔、已有權威（rebind 未實作）、缺理由；拒絕時什麼都不寫', (t) => {
  const f = fixture(t)
  f.write('ep60/ep60.mlx-turbo.txt', MLX)
  f.write('ep60/ep60-audio-edit-filter.txt', 'filter, not transcript\n')
  const base = { podcastDir: f.root, episode: 'ep60', reason: 'x', selectedBy: 'Claude' }
  assert.throws(() => selectTranscript({ ...base, path: 'ep60/ep60.mlx-turbo.txt', sha256: sha('other') }), /SHA_MISMATCH/u)
  assert.throws(() => selectTranscript({ ...base, path: 'ep60/ep60-audio-edit-filter.txt', sha256: sha('filter, not transcript\n') }), /NOT_A_CANDIDATE/u)
  assert.throws(() => selectTranscript({ ...base, reason: ' ', path: 'ep60/ep60.mlx-turbo.txt', sha256: sha(MLX) }), /REASON_REQUIRED/u)
  assert.deepEqual(fs.readdirSync(path.join(f.root, 'ep60')).sort(), ['ep60-audio-edit-filter.txt', 'ep60.mlx-turbo.txt'])
  selectTranscript({ ...base, path: 'ep60/ep60.mlx-turbo.txt', sha256: sha(MLX) })
  const before = fs.readFileSync(path.join(f.root, 'ep60/transcript-authority.json'))
  assert.throws(() => selectTranscript({ ...base, path: 'ep60/ep60.mlx-turbo.txt', sha256: sha(MLX) }), /TRANSCRIPT_AUTHORITY_EXISTS/u)
  assert.deepEqual(fs.readFileSync(path.join(f.root, 'ep60/transcript-authority.json')), before)
})

test('human_reviewed 只能靠綁同一 SHA 的審閱證據；證據綁別份或之後被改都不算', (t) => {
  const f = fixture(t)
  f.write('ep60/ep60.mlx-turbo.txt', MLX)
  f.write('ep60/review-wrong.md', `聽校完成\nTRANSCRIPT_SHA256=${sha(MD)}\n`)
  const base = { podcastDir: f.root, episode: 'ep60', path: 'ep60/ep60.mlx-turbo.txt', sha256: sha(MLX), reason: '聽校過', selectedBy: '奎叔' }
  assert.throws(() => selectTranscript({ ...base, reviewEvidence: 'ep60/review-wrong.md' }), /REVIEW_EVIDENCE_UNBOUND/u)
  assert.equal(fs.existsSync(path.join(f.root, 'ep60/transcript-selection.g1.json')), false)
  f.write('ep60/review.md', `聽校完成\nTRANSCRIPT_SHA256=${sha(MLX)}\n`)
  assert.equal(selectTranscript({ ...base, reviewEvidence: 'ep60/review.md' }).review_status, 'human_reviewed')
  fs.appendFileSync(path.join(f.root, 'ep60/review.md'), '後來補一句\n')
  assert.throws(() => readTranscriptAuthority(f.root, 'ep60'), /REVIEW_EVIDENCE_DRIFT/u)
})

test('CLI：--list 印候選；選定後印 generation 與 review_status', (t) => {
  const f = fixture(t)
  const here = path.dirname(new URL(import.meta.url).pathname)
  fs.mkdirSync(path.join(f.root, 'tools/lib'), { recursive: true })
  fs.copyFileSync(path.join(here, '../select-prior-transcript.mjs'), path.join(f.root, 'tools/select-prior-transcript.mjs'))
  fs.copyFileSync(path.join(here, 'transcript-authority.mjs'), path.join(f.root, 'tools/lib/transcript-authority.mjs'))
  fs.copyFileSync(path.join(here, 'transcript-tiers.mjs'), path.join(f.root, 'tools/lib/transcript-tiers.mjs'))
  f.write('ep60/ep60.mlx-turbo.txt', MLX)
  const run = (...args) => spawnSync(process.execPath, [path.join(f.root, 'tools/select-prior-transcript.mjs'), 'ep60', ...args], { encoding: 'utf8' })
  const listed = run('--list')
  assert.equal(listed.status, 0, listed.stderr)
  assert.equal(JSON.parse(listed.stdout).candidates[0].sha256, sha(MLX))
  assert.equal(run('--path', 'ep60/ep60.mlx-turbo.txt', '--sha256', sha(MLX), '--reason', 'x').status, 2)
  const chosen = run('--path', 'ep60/ep60.mlx-turbo.txt', '--sha256', sha(MLX), '--reason', '唯一一份', '--by', 'Claude')
  assert.equal(chosen.status, 0, chosen.stderr)
  assert.match(chosen.stdout, /generation 1，review_status=unknown/u)
  const again = run('--path', 'ep60/ep60.mlx-turbo.txt', '--sha256', sha(MLX), '--reason', '再選', '--by', 'Claude')
  assert.equal(again.status, 1)
  assert.match(again.stderr, /rebind，第三步尚未實作/u)
})


test('N5 營運流程：兩份不同 bytes 先擋下→非產出方選定並讀回→research 凍結→之後原檔被改、旁邊多 ASR，writing 讀的仍是凍結那份', (t) => {
  const f = fixture(t)
  f.write('ep60/ep60-逐字稿.md', MD)
  f.write('ep60/ep60.mlx-turbo.txt', MLX)
  f.write('ep60/transcript-receipt.json', receiptFor([['transcript_markdown', 'ep60/ep60-逐字稿.md', MD]]))
  assert.throws(() => resolvePriorActualTranscript(f.root, f.contract('61')), /尚未明文選定（候選 2 份/u)
  // 產出方只列候選；由非產出方（這裡是 Codex）看過 exact bytes 後選定，--by 填實際選擇者。
  selectTranscript({ podcastDir: f.root, episode: 'ep60', path: 'ep60/ep60-逐字稿.md', sha256: sha(MD), reason: '有修正表與時間碼，ASR 初稿', selectedBy: 'Codex' })
  const readback = readTranscriptAuthority(f.root, 'ep60')
  assert.deepEqual([readback.generation, readback.path, readback.sha256, readback.bytes, readback.review_status],
    [1, 'ep60/ep60-逐字稿.md', sha(MD), Buffer.byteLength(MD), 'asr_draft'])
  const chosen = resolvePriorActualTranscript(f.root, f.contract('61'))
  assert.equal(chosen, 'ep60/ep60-逐字稿.md')
  fs.mkdirSync(path.join(f.root, 'ep61/cowork'), { recursive: true })
  f.write('editorial-method.md', 'method\n')
  const brief = { episode: 'ep61', phase: 'research', required_inputs: [
    { role: 'editorial_method', path: 'editorial-method.md', sha256: sha('method\n'), bytes: 7, producer_lane: 'none' },
    { role: 'prior_actual_transcript', path: chosen, sha256: sha(MD), bytes: Buffer.byteLength(MD), producer_lane: 'none' },
  ] }
  f.write('ep61/cowork/brief.research.json', `${JSON.stringify(brief)}\n`)
  const briefSha256 = crypto.createHash('sha256').update(fs.readFileSync(path.join(f.root, 'ep61/cowork/brief.research.json'))).digest('hex')
  assert.equal(freezeBoundMethods({ podcastDir: f.root, episode: 'ep61', briefSha256 }).input_count, 2)
  f.write('ep60/EP60.txt', 'later ASR\n')
  const manifest = readBoundMethodSnapshots({ podcastDir: f.root, episode: 'ep61', briefSha256 })
  const frozenMethods = new Map(manifest.inputs.map((input) => [input.role, input]))
  const frozen = frozenMethods.get('prior_actual_transcript')
  assert.equal(selectPriorTranscriptPath({ root: f.root, contract: {}, frozenMethods, resolve: () => { throw Error('已凍結不得重挑') } }), chosen)
  assert.equal(fs.readFileSync(path.join(f.root, frozen.snapshot_path), 'utf8'), MD)
})

test('N7：選擇收據寫出後、指標 link 前故障：同一操作重試會補完；不同選擇不得接管', (t) => {
  const f = fixture(t)
  f.write('ep60/ep60.mlx-turbo.txt', MLX)
  f.write('ep60/ep60-逐字稿.md', MD)
  const same = { podcastDir: f.root, episode: 'ep60', path: 'ep60/ep60.mlx-turbo.txt', sha256: sha(MLX), reason: '整集最完整', selectedBy: 'Claude' }
  const link = t.mock.method(fs, 'linkSync', () => { const error = Error('EIO'); error.code = 'EIO'; throw error })
  assert.throws(() => selectTranscript(same), /EIO/u)
  link.mock.restore()
  assert.ok(fs.existsSync(path.join(f.root, 'ep60/transcript-selection.g1.json')))
  assert.equal(fs.existsSync(path.join(f.root, 'ep60/transcript-authority.json')), false)
  assert.deepEqual(fs.readdirSync(path.join(f.root, 'ep60')).filter((name) => name.endsWith('.tmp')), [], '暫存指標不得殘留')
  assert.throws(() => resolvePriorActualTranscript(f.root, f.contract('61')), /POINTER_MISSING/u)
  const selectionBytes = fs.readFileSync(path.join(f.root, 'ep60/transcript-selection.g1.json'))
  for (const other of [
    { ...same, path: 'ep60/ep60-逐字稿.md', sha256: sha(MD) },
    { ...same, reason: '換個理由' },
    { ...same, selectedBy: 'Codex' },
  ]) {
    assert.throws(() => selectTranscript(other), /INCOMPLETE_OTHER_SELECTION/u)
  }
  assert.deepEqual(fs.readFileSync(path.join(f.root, 'ep60/transcript-selection.g1.json')), selectionBytes)
  const done = selectTranscript(same)
  assert.deepEqual([done.generation, done.path], [1, 'ep60/ep60.mlx-turbo.txt'])
  assert.deepEqual(fs.readFileSync(path.join(f.root, 'ep60/transcript-selection.g1.json')), selectionBytes, '補完不得重寫選擇收據')
  assert.equal(resolvePriorActualTranscript(f.root, f.contract('61')), 'ep60/ep60.mlx-turbo.txt')
  assert.throws(() => selectTranscript(same), /TRANSCRIPT_AUTHORITY_EXISTS/u)
})


test('H4：中斷後來源或審閱證據漂移，同一操作重試被拒，而且指標不得被建立', (t) => {
  for (const drift of ['source', 'evidence']) {
    const f = fixture(t)
    f.write('ep60/ep60.mlx-turbo.txt', MLX)
    f.write('ep60/review.md', `聽校\nTRANSCRIPT_SHA256=${sha(MLX)}\n`)
    const op = { podcastDir: f.root, episode: 'ep60', path: 'ep60/ep60.mlx-turbo.txt', sha256: sha(MLX),
      reason: 'x', selectedBy: '奎叔', reviewEvidence: 'ep60/review.md' }
    const link = t.mock.method(fs, 'linkSync', () => { const error = Error('EIO'); error.code = 'EIO'; throw error })
    assert.throws(() => selectTranscript(op), /EIO/u)
    link.mock.restore()
    if (drift === 'source') f.write('ep60/ep60.mlx-turbo.txt', 'new ASR bytes\n')
    else fs.appendFileSync(path.join(f.root, 'ep60/review.md'), '補一句\n')
    assert.throws(() => selectTranscript(op), drift === 'source' ? /SELECTED_DRIFT/u : /REVIEW_EVIDENCE_DRIFT/u, drift)
    assert.equal(fs.existsSync(path.join(f.root, 'ep60/transcript-authority.json')), false, `${drift}：驗不過時不得建立指標`)
  }
})

test('R11 H4：中斷後選擇收據的候選清單缺失、錯型別或與選定檔不對應，同一操作重試被拒且不建指標', (t) => {
  const cases = {
    缺候選清單: (s) => { delete s.candidates_at_selection },
    候選清單是字串: (s) => { s.candidates_at_selection = 'not an array' },
    候選清單是空陣列: (s) => { s.candidates_at_selection = [] },
    候選列缺paths: (s) => { delete s.candidates_at_selection[0].paths },
    候選列bytes是字串: (s) => { s.candidates_at_selection[0].bytes = String(s.candidates_at_selection[0].bytes) },
    候選列paths有別集: (s) => { s.candidates_at_selection[0].paths.push('ep59/ep59.txt') },
    候選列狀態是已校對: (s) => { s.candidates_at_selection[0].review_status = 'human_reviewed' },
    選定檔不在任何一列: (s) => { s.candidates_at_selection = s.candidates_at_selection.filter((row) => !row.paths.includes(s.selected.path)) },
    選定檔那列SHA不同: (s) => { s.candidates_at_selection.find((row) => row.paths.includes(s.selected.path)).sha256 = 'f'.repeat(64) },
    同SHA重複兩列: (s) => { s.candidates_at_selection.push(structuredClone(s.candidates_at_selection[0])) },
    多一個頂層欄位: (s) => { s.note = 'x' },
    非asr_draft卻帶provenance: (s) => { s.provenance = { transcript_receipt: { path: 'ep60/transcript-receipt.json', sha256: 'a'.repeat(64) } } },
    // Codex R12 H4：只動沒被選的那一列也要擋。
    未選列path跳出本集: (s) => { other(s).paths = ['ep60/../ep61/EP61.txt'] },
    未選列path含反斜線: (s) => { other(s).paths = ['ep60/..\\ep61\\EP61.txt'] },
    未選列sha256是陣列: (s) => { other(s).sha256 = [other(s).sha256] },
    // 用沒被選的路徑：選定路徑重複會先被「恰落一列」擋下，測不到跨列唯一這條。
    兩列宣稱同一個非選定路徑: (s) => { for (const row of s.candidates_at_selection) row.paths.push('ep60/shared.txt') },
    選定sha256是陣列: (s) => { s.selected.sha256 = [s.selected.sha256] },
    // Codex R13 H4：一層檔名但根本不能當檔名的字串。
    未選列path含NUL: (s) => { other(s).paths = ['ep60/ep60-history\u0000.txt'] },
    未選列path含換行: (s) => { other(s).paths = ['ep60/ep60\nhistory.txt'] },
    未選列檔名超過255bytes: (s) => { other(s).paths = [`ep60/${'逐'.repeat(86)}.txt`] },
  }
  const other = (s) => s.candidates_at_selection.find((row) => !row.paths.includes(s.selected.path))
  for (const [name, mutate] of Object.entries(cases)) {
    const f = fixture(t)
    f.write('ep60/ep60.mlx-turbo.txt', MLX)
    f.write('ep60/ep60-逐字稿.md', MD)
    const op = { podcastDir: f.root, episode: 'ep60', path: 'ep60/ep60.mlx-turbo.txt', sha256: sha(MLX), reason: 'x', selectedBy: '奎叔' }
    const link = t.mock.method(fs, 'linkSync', () => { const error = Error('EIO'); error.code = 'EIO'; throw error })
    assert.throws(() => selectTranscript(op), /EIO/u)
    link.mock.restore()
    const file = path.join(f.root, 'ep60/transcript-selection.g1.json')
    const selection = JSON.parse(fs.readFileSync(file, 'utf8'))
    assert.equal(selection.candidates_at_selection.length, 2, `${name}：基準要有兩列，才測得到「選錯列」`)
    mutate(selection)
    const bytes = `${JSON.stringify(selection, null, 2)}\n`
    fs.writeFileSync(file, bytes)
    assert.throws(() => selectTranscript(op), /SELECTION_INVALID/u, name)
    assert.equal(fs.existsSync(path.join(f.root, 'ep60/transcript-authority.json')), false, `${name}：驗不過時不得建立指標`)
    assert.equal(fs.readFileSync(file, 'utf8'), bytes, `${name}：不得改寫選擇收據`)
  }
})

test('R11 H4 對照：asr_draft 選定檔的合法中斷收據照樣補完（provenance 指向收據）', (t) => {
  const f = fixture(t)
  f.write('ep60/ep60-逐字稿.md', MD)
  f.write('ep60/ep60.mlx-turbo.txt', MLX)
  f.write('ep60/transcript-receipt.json', receiptFor([['transcript', 'ep60/ep60-逐字稿.md', MD]]))
  const op = { podcastDir: f.root, episode: 'ep60', path: 'ep60/ep60-逐字稿.md', sha256: sha(MD), reason: 'x', selectedBy: '奎叔' }
  const link = t.mock.method(fs, 'linkSync', () => { const error = Error('EIO'); error.code = 'EIO'; throw error })
  assert.throws(() => selectTranscript(op), /EIO/u)
  link.mock.restore()
  const done = selectTranscript(op)
  assert.deepEqual([done.path, done.review_status], ['ep60/ep60-逐字稿.md', 'asr_draft'])
})
