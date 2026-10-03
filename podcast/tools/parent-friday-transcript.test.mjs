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

// 補上或刪掉上週五的實錄會改變 prepare 結果；續接指紋要跟著變，不然合法修復被當成「輸入沒變」擋下。
test('續接指紋：上週五資料夾補一份實錄就改變；無關的 symlink 不讓指紋丟錯', (t) => {
  const dir = fixture(t, { ep60: friday(60, '2026-10-02') })
  fs.mkdirSync(path.join(dir, 'ep60'))
  fs.symlinkSync(path.join(dir, 'tools', 'x.mjs'), path.join(dir, 'ep60', 'link.md'))
  const before = authorPrepareDigest({ podcastDir: dir, episode: 'ep62' }).sha256
  write(dir, 'ep60/ep60-逐字稿.md', '上週五')
  const after = authorPrepareDigest({ podcastDir: dir, episode: 'ep62' }).sha256
  assert.notEqual(after, before)
  fs.writeFileSync(path.join(dir, 'ep60', 'ep60-逐字稿.md'), '上週五（校對後）')
  assert.notEqual(authorPrepareDigest({ podcastDir: dir, episode: 'ep62' }).sha256, after)
})
