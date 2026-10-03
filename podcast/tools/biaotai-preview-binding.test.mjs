// 早版誰先表態必須是「有 SHA 約束的寫稿輸入」：Codex R3 證明只改 prompt 時，
// 早版 md 從「瑞昱」改成「矽創」prepare digest 不變（preview_is_bound=false）。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import Ajv from 'ajv'
import { biaotaiPreviewDisposition } from './build-cowork-brief.mjs'
import { authorPrepareDigest } from './lib/author-prepare-digest.mjs'
import { newPreviewGeneration, publishPreviewGeneration, readCompletePreview } from './lib/biaotai-preview-complete.mjs'

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'biaotai-preview-binding-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  fs.writeFileSync(path.join(dir, 'episode-registry.json'), JSON.stringify({ episodes: {
    ep61: { episode: 61, air_date: '2026-10-09', slot_type: 'fri' },
  } }))
  fs.mkdirSync(path.join(dir, 'tools'))
  fs.writeFileSync(path.join(dir, 'tools', 'x.mjs'), '// fixture\n')
  return dir
}
// 模擬一次補產：寫進自己的 generation；complete 時由包裝程式發布（換上完成標記）。
const writePreview = (dir, md, { complete = true } = {}) => {
  const generation = newPreviewGeneration(dir, 'ep61')
  fs.writeFileSync(path.join(generation.dir, 'biaotai-scan.json'), '{"main_ranking":[]}\n')
  fs.writeFileSync(path.join(generation.dir, 'biaotai-scan.md'), md)
  if (complete) assert.equal(publishPreviewGeneration(dir, 'ep61', generation.id), true)
  return generation
}
const GENERATION = 'ep61/biaotai-preview/generations/g\\d{13}-\\d+-[0-9a-f]{8}'

test('沒有早版：記 absent、不可消費', (t) => {
  const dir = fixture(t)
  const d = biaotaiPreviewDisposition(dir, 'ep61')
  assert.equal(d.state, 'absent')
  assert.equal(d.consumable, false)
})

test('有早版：鎖 json 與 md 的 path、sha256、bytes', (t) => {
  const dir = fixture(t)
  writePreview(dir, '| 瑞昱 2379 | 新訊號 |\n')
  const d = biaotaiPreviewDisposition(dir, 'ep61')
  assert.equal(d.state, 'present')
  assert.equal(d.consumable, true)
  assert.match(d.path, new RegExp(`^${GENERATION}/biaotai-scan\\.json$`, 'u'))
  assert.match(d.md_path, new RegExp(`^${GENERATION}/biaotai-scan\\.md$`, 'u'))
  assert.equal(path.dirname(d.path), path.dirname(d.md_path), '兩檔出自同一個 generation')
  assert.match(d.sha256, /^[0-9a-f]{64}$/u)
  assert.match(d.md_sha256, /^[0-9a-f]{64}$/u)
})

test('改早版內容：disposition 的 md_sha256 與 prepare digest 都要跟著變', (t) => {
  const dir = fixture(t)
  writePreview(dir, '| 瑞昱 2379 | 新訊號 |\n')
  const before = biaotaiPreviewDisposition(dir, 'ep61')
  const digestBefore = authorPrepareDigest({ podcastDir: dir, episode: 'ep61' }).sha256
  writePreview(dir, '| 矽創 8016 | 新訊號 |\n')
  const after = biaotaiPreviewDisposition(dir, 'ep61')
  const digestAfter = authorPrepareDigest({ podcastDir: dir, episode: 'ep61' }).sha256
  assert.notEqual(after.md_sha256, before.md_sha256)
  assert.notEqual(digestAfter, digestBefore, '早版被改，續接指紋必須改變')
})

test('schema 實際驗證：absent／present 兩種形狀可過，缺 md_sha256 或亂標 consumable 擋下', (t) => {
  const dir = fixture(t)
  const schema = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'cowork-brief.schema.json'), 'utf8'))
  const ajv = new Ajv({ strict: false })
  const validate = ajv.compile({ definitions: schema.definitions, $ref: '#/definitions/biaotaiPreviewDisposition' })
  const absent = biaotaiPreviewDisposition(dir, 'ep61')
  assert.equal(validate(absent), true, JSON.stringify(validate.errors))
  writePreview(dir, '| 瑞昱 |\n')
  const present = biaotaiPreviewDisposition(dir, 'ep61')
  assert.equal(validate(present), true, JSON.stringify(validate.errors))
  const { md_sha256: _drop, ...missingMd } = present
  assert.equal(validate(missingMd), false)
  assert.equal(validate({ ...absent, consumable: true }), false)
  assert.ok(schema.definitions.fridayInputDispositions.properties.biaotai_preview)
})

// Codex R10／R11 H2：兩檔都在不等於補產完成。
test('沒發布的 generation 不算早版；發布後檔被改：absent／incomplete，不可消費', (t) => {
  const dir = fixture(t)
  writePreview(dir, '| 瑞昱 2379 | 新訊號 |\n', { complete: false })
  const unmarked = biaotaiPreviewDisposition(dir, 'ep61')
  assert.deepEqual([unmarked.state, unmarked.consumable, unmarked.reason], ['absent', false, 'not_present_at_prepare'])
  writePreview(dir, '| 瑞昱 2379 | 新訊號 |\n')
  const present = biaotaiPreviewDisposition(dir, 'ep61')
  assert.equal(present.state, 'present')
  fs.writeFileSync(path.join(dir, present.md_path), '| 矽創 8016 | 標記後被改 |\n')
  const tampered = biaotaiPreviewDisposition(dir, 'ep61')
  assert.deepEqual([tampered.state, tampered.consumable, tampered.reason], ['absent', false, 'incomplete_preview_generation'])
})

// Codex R11 第六讀取點：兩檔 bytes 都沒變、只是補上完成標記（合法修復），續接指紋也要變，否則重試被擋。
test('只補上完成標記：prepare digest 跟著變', (t) => {
  const dir = fixture(t)
  const generation = writePreview(dir, '| 瑞昱 2379 | 新訊號 |\n', { complete: false })
  const before = authorPrepareDigest({ podcastDir: dir, episode: 'ep61' }).sha256
  assert.equal(publishPreviewGeneration(dir, 'ep61', generation.id), true)
  assert.ok(readCompletePreview(dir, 'ep61'))
  assert.notEqual(authorPrepareDigest({ podcastDir: dir, episode: 'ep61' }).sha256, before)
})
