// 上一個週五實錄（parent_friday_transcript）的缺件原因、schema 形狀與續接指紋（Codex R18）。
// 完整 EP62 brief 的綁定、checker 重建與主筆 context 在 build-cowork-brief.test.mjs。
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import Ajv from 'ajv'
import { parentFridayTranscriptDisposition } from './build-cowork-brief.mjs'
import { authorPrepareDigest } from './lib/author-prepare-digest.mjs'
import { selectTranscript } from './lib/transcript-authority.mjs'

const friday = (episode, airDate, status = 'published') => ({ episode, air_date: airDate, slot_type: 'fri', status })

function fixture(t, episodes) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'parent-friday-transcript-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  fs.writeFileSync(path.join(dir, 'episode-registry.json'), JSON.stringify({ episodes: {
    ...episodes, ep62: friday(62, '2026-10-09', 'in_production'),
  } }))
  fs.mkdirSync(path.join(dir, 'tools'))
  fs.writeFileSync(path.join(dir, 'tools', 'x.mjs'), '// fixture\n')
  return dir
}
const dispositionOf = dir => parentFridayTranscriptDisposition(dir, {
  episode: 62, registry: { air_date: '2026-10-09' }, sources: { episodeRegistry: { path: path.join(dir, 'episode-registry.json') } },
}, () => ({ lane: 'none' }))
const write = (dir, relative, text) => {
  fs.mkdirSync(path.dirname(path.join(dir, relative)), { recursive: true })
  fs.writeFileSync(path.join(dir, relative), text)
}
// EP61 起上週五實錄要先明文選定（D2）；有件的情境都經這一步。
const writeSelected = (dir, relative, text) => {
  write(dir, relative, text)
  selectTranscript({ podcastDir: dir, episode: relative.split('/')[0], path: relative,
    sha256: crypto.createHash('sha256').update(text).digest('hex'), reason: 'fixture', selectedBy: 'test' })
}

test('同一天兩集週五：absent＋列出兩集，不替 registry 挑一集；registry 列順序對調結果不變', (t) => {
  const expected = { role: 'parent_friday_transcript', requirement: 'optional', state: 'absent',
    consumable: false, reason: 'prior_friday_ambiguous', episode: null, candidates: ['ep60', 'ep61'] }
  for (const episodes of [{ ep60: friday(60, '2026-10-02'), ep61: friday(61, '2026-10-02') },
    { ep61: friday(61, '2026-10-02'), ep60: friday(60, '2026-10-02') }]) {
    const dir = fixture(t, episodes)
    write(dir, 'ep60/ep60-逐字稿.md', 'EP60')
    write(dir, 'ep61/ep61-逐字稿.md', 'EP61')
    assert.deepEqual(dispositionOf(dir), expected)
  }
  // 對照組：只有一集時就鎖那一集。
  const single = fixture(t, { ep60: friday(60, '2026-10-02') })
  writeSelected(single, 'ep60/ep60-逐字稿.md', 'EP60')
  assert.deepEqual([dispositionOf(single).state, dispositionOf(single).path], ['present', 'ep60/ep60-逐字稿.md'])
})

test('沒有任何更早的週五：absent no_prior_friday；取消的週五不算', (t) => {
  const dir = fixture(t, { ep60: friday(60, '2026-10-02', 'cancelled'), ep59: { episode: 59, air_date: '2026-09-30', slot_type: 'wed', status: 'published' } })
  write(dir, 'ep59/ep59-逐字稿.md', '週三')
  assert.deepEqual(dispositionOf(dir), { role: 'parent_friday_transcript', requirement: 'optional', state: 'absent',
    consumable: false, reason: 'no_prior_friday', episode: null })
})

test('上一個週五同一層兩份實錄：判紅，不挑一份', (t) => {
  const dir = fixture(t, { ep60: friday(60, '2026-10-02') })
  write(dir, 'ep60/ep60.mlx-turbo.txt', 'A')
  write(dir, 'ep60/ep60.whisper.txt', 'B')
  assert.throws(() => dispositionOf(dir), /parent friday transcript ep60/u)
})

test('schema 實際驗證：四種形狀可過；亂標 consumable、缺 sha256、缺 candidates 擋下', (t) => {
  const schema = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'cowork-brief.schema.json'), 'utf8'))
  const validate = new Ajv({ strict: false }).compile({ definitions: schema.definitions, $ref: '#/definitions/parentFridayTranscriptDisposition' })
  const ok = value => assert.equal(validate(value), true, JSON.stringify(validate.errors))
  const ambiguousDir = fixture(t, { ep60: friday(60, '2026-10-02'), ep61: friday(61, '2026-10-02') })
  const ambiguous = dispositionOf(ambiguousDir)
  ok(ambiguous)
  const { candidates: _drop, ...noCandidates } = ambiguous
  assert.equal(validate(noCandidates), false)
  ok(dispositionOf(fixture(t, {})))
  const dir = fixture(t, { ep60: friday(60, '2026-10-02') })
  const missing = dispositionOf(dir)
  assert.equal(missing.reason, 'transcript_missing')
  ok(missing)
  assert.equal(validate({ ...missing, consumable: true }), false)
  writeSelected(dir, 'ep60/ep60-逐字稿.md', '上週五')
  const present = dispositionOf(dir)
  ok(present)
  const { sha256: _sha, ...noSha } = present
  assert.equal(validate(noSha), false)
  assert.equal(validate({ ...present, consumable: false }), false)
  assert.ok(schema.definitions.fridayInputDispositions.properties.parent_friday_transcript)
})

// 補上、改掉或刪掉上週五的實錄候選會改變 prepare 結果，續接指紋要跟著變；製作備註等非候選檔不能改變指紋，
// 否則每集有限的續接額度會被沒修好的重試耗光，真正的修復反而被擋（Codex R19）。
test('續接指紋：上週五資料夾的實錄候選出現或被改就變；製作備註、symlink 不改指紋', (t) => {
  const dir = fixture(t, { ep60: friday(60, '2026-10-02') })
  fs.mkdirSync(path.join(dir, 'ep60'))
  const digest = () => authorPrepareDigest({ podcastDir: dir, episode: 'ep62' })
  const base = digest()
  write(dir, 'ep60/production-notes.md', 'ASR 標點 QA v1')
  write(dir, 'ep60/notes.txt', '剪輯備註')
  fs.symlinkSync(path.join(dir, 'tools', 'x.mjs'), path.join(dir, 'ep60', 'ep60-逐字稿.md'))
  assert.equal(digest().sha256, base.sha256, '非候選檔與 symlink 不是 prepare 輸入')
  fs.rmSync(path.join(dir, 'ep60', 'ep60-逐字稿.md'))
  write(dir, 'ep60/ep60-逐字稿.md', '上週五')
  const added = digest()
  assert.notEqual(added.sha256, base.sha256)
  assert.ok('ep60/ep60-逐字稿.md' in added.inputs)
  for (const note of ['ep60/production-notes.md', 'ep60/notes.txt']) assert.equal(note in added.inputs, false, note)
  write(dir, 'ep60/production-notes.md', 'ASR 標點 QA v2')
  assert.equal(digest().sha256, added.sha256)
  write(dir, 'ep60/ep60-逐字稿.md', '上週五（校對後）')
  assert.notEqual(digest().sha256, added.sha256)
  write(dir, 'ep60/ep60.mlx-turbo.txt', '第二份候選')
  assert.ok('ep60/ep60.mlx-turbo.txt' in digest().inputs, '多一份同層候選會讓 build 判紅，指紋要看得到')
})

test('續接指紋：builder 不綁上週五實錄的集（週三、EP61 以前的週五）不收那些候選', (t) => {
  const dir = fixture(t, { ep60: friday(60, '2026-10-02'), ep58: friday(58, '2026-09-25'),
    ep59: { episode: 59, air_date: '2026-09-30', slot_type: 'wed', status: 'published' },
    ep61: { episode: 61, air_date: '2026-10-07', slot_type: 'wed', status: 'in_production' } })
  write(dir, 'ep58/ep58-逐字稿.md', 'EP58')
  write(dir, 'ep60/ep60-逐字稿.md', 'EP60')
  for (const [episode, candidate] of [['ep61', 'ep60/ep60-逐字稿.md'], ['ep60', 'ep58/ep58-逐字稿.md']]) {
    const digest = authorPrepareDigest({ podcastDir: dir, episode })
    assert.equal(candidate in digest.inputs, false, `${episode} 不收 ${candidate}`)
  }
  assert.ok('ep60/ep60-逐字稿.md' in authorPrepareDigest({ podcastDir: dir, episode: 'ep62' }).inputs, '對照：EP62 週五要收')
})

// D2：沒凍結時，「尚未明文選定」被擋後補上選定是真正的修復，指紋要變；研究 brief 凍結後寫稿沿用研究那一筆，
// 上週五資料夾的候選或選定再怎麼變都不改 prepare 結果，指紋不能變（否則又是無關改動耗續接額度）。
test('續接指紋（D2）：沒凍結時補上明文選定會改變；研究凍結後上週五資料夾的改動不改變', (t) => {
  const dir = fixture(t, { ep60: friday(60, '2026-10-02') })
  write(dir, 'ep60/ep60-逐字稿.md', '上週五')
  const digest = () => authorPrepareDigest({ podcastDir: dir, episode: 'ep62' })
  const unselected = digest()
  // 沒選定時逐字稿收據只影響錯誤訊息裡的 review_status，仍是擋下，不算修復。
  write(dir, 'ep60/transcript-receipt.json', '{"draft":true}')
  assert.equal(digest().sha256, unselected.sha256)
  fs.rmSync(path.join(dir, 'ep60/transcript-receipt.json'))
  selectTranscript({ podcastDir: dir, episode: 'ep60', path: 'ep60/ep60-逐字稿.md',
    sha256: crypto.createHash('sha256').update('上週五').digest('hex'), reason: 'fixture', selectedBy: 'test' })
  const selected = digest()
  assert.notEqual(selected.sha256, unselected.sha256)
  assert.ok('ep60/transcript-authority.json' in selected.inputs && 'ep60/transcript-selection.g1.json' in selected.inputs)
  // 研究 brief 記下那一筆（有件）後凍結：只有那份實錄的 bytes 還會改變結果（被改會擋、改回才修好）。
  write(dir, 'ep62/cowork/brief.research.json', JSON.stringify({ input_dispositions: { parent_friday_transcript: dispositionOf(dir) } }))
  write(dir, 'ep62/cowork/source-freeze.json', '{}')
  const frozen = digest()
  write(dir, 'ep60/ep60.mlx-turbo.txt', '凍結後才出現的候選')
  write(dir, 'ep60/production-notes.md', '備註')
  assert.equal(digest().sha256, frozen.sha256, '凍結後寫稿不重挑：新候選、備註都不是 prepare 輸入')
  assert.deepEqual(Object.keys(frozen.inputs).filter(key => key.startsWith('ep60/') && key !== 'ep60/event-forward-register.json'),
    ['ep60/ep60-逐字稿.md'])
  write(dir, 'ep60/ep60-逐字稿.md', '上週五（凍結後被改）')
  assert.notEqual(digest().sha256, frozen.sha256, '研究綁定的那份 bytes 被改仍要看得到')
})
