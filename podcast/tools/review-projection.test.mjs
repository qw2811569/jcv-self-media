import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { buildCriteria, buildReviewIndex, projectPage, REVIEW_PARENT_ID } from './lib/review-projection.mjs'

const sha = value => crypto.createHash('sha256').update(value).digest('hex')
const podcast = path.resolve(import.meta.dirname, '..')
const put = (file, value) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value)) }
const at = { now: new Date('2026-09-18T16:30:00.000Z') } // 2026-09-19(Sat) 00:30 Taipei
const registry = episodes => ({ episodes: Object.fromEntries(episodes.map(([ep, date, slot = 'fri']) =>
  [ep, { air_date: date, slot_type: slot, status: 'planned' }])) })

class FakeNotion {
  constructor() {
    this.pages = new Map([[REVIEW_PARENT_ID, { id: REVIEW_PARENT_ID, parent: { page_id: 'parent' }, properties: { title: { type: 'title', title: [{ plain_text: '審稿區' }] } } }]])
    this.blocks = new Map([[REVIEW_PARENT_ID, []]])
    this.calls = []
    this.next = 0
  }
  makeBlock(value) { return { ...value, id: `block-${++this.next}`, paragraph: { rich_text: value.paragraph.rich_text.map(x => ({ plain_text: x.text.content })) } } }
  async call(name, args) {
    this.calls.push(name)
    if (name === 'API_retrieve_a_page') return this.pages.get(args.page_id)
    if (name === 'API_get_block_children') return { results: this.blocks.get(args.block_id) ?? [], has_more: false }
    if (name === 'API_post_page') {
      const id = `page-${++this.next}`, title = args.properties.title.title[0].text.content
      const page = { id, parent: { page_id: args.parent.page_id }, properties: { title: { type: 'title', title: [{ plain_text: title }] } } }
      this.pages.set(id, page)
      this.blocks.get(REVIEW_PARENT_ID).push({ id, type: 'child_page', child_page: { title } })
      this.blocks.set(id, args.children.map(value => this.makeBlock(value)))
      return page
    }
    if (name === 'API_update_a_block') {
      for (const list of this.blocks.values()) { const item = list.find(x => x.id === args.block_id); if (item) { item.paragraph = { rich_text: [{ plain_text: args.paragraph.rich_text[0].text.content }] }; return item } }
    }
    if (name === 'API_patch_block_children') { this.blocks.get(args.block_id).push(...args.children.map(value => this.makeBlock(value))); return {} }
    if (name === 'API_delete_a_block') { for (const list of this.blocks.values()) { const i = list.findIndex(x => x.id === args.block_id); if (i >= 0) { list.splice(i, 1); return {} } } }
    throw Error(`UNEXPECTED_FAKE_CALL ${name}`)
  }
}

test('criteria selects only reviewed excerpts and source SHA; content hash is deterministic', () => {
  const a = buildCriteria(podcast), b = buildCriteria(podcast)
  assert.deepEqual(a, b)
  assert.match(a.lines[0], /^criteria_sha256=[a-f0-9]{64}$/u)
  assert.equal(a.criteria_sha256, sha(JSON.stringify(a.lines.slice(1))))
  const body = a.lines.join('\n')
  assert.match(body, /你一定覺得該買/u)
  assert.doesNotMatch(body, /持倉金額|EP45 本輪|八萬筆回測|個股週漲幅/u)
})

test('index requires a delivered, byte-matched receipt and does not relabel old episodes', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'review-index-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const receipt = { episode: 'ep56', status: 'recording_ready', checked_at: '2026-09-18T15:53:01.954Z', notion: { page_id: 'page-56', status: 'content_readback_verified' } }
  const bytes = JSON.stringify(receipt)
  const state = { episode: 'ep56', air_date: '2026-09-18', status: 'DELIVERED', delivery_receipt_sha256: sha(bytes), notion: {
    status: 'DELIVERED', page_id: 'page-56', parent_id: 'db', projection_sha256: 'a'.repeat(64), readback_sha256: 'b'.repeat(64),
    readback_at: receipt.checked_at, managed_ids: ['block-1'],
  } }
  put(path.join(root, 'data/delivery-jobs/ep56/latest.json'), state)
  put(path.join(root, 'ep56/cowork/delivery-receipt.json'), bytes)
  put(path.join(root, 'data/delivery-jobs/ep57/latest.json'), { episode: 'ep57', status: 'REVIEWING', air_date: '2026-09-23' })
  put(path.join(root, 'episode-registry.json'), registry([['ep56', '2026-09-18'], ['ep57', '2026-09-23', 'wed']]))
  const first = buildReviewIndex(root, 'c'.repeat(64), at)
  assert.equal(first.rows.length, 1)
  assert.equal(first.rows[0].air_date, '2026-09-18(Fri)')
  assert.match(first.lines[1], /^selection_rule \| /u)
  assert.match(first.lines[2], /^expect \| \{"air_date":"2026-09-18\(Fri\)","EP":"EP56"\}$/u)
  assert.match(first.lines[3], /^row \| \{"air_date":"2026-09-18\(Fri\)"/u)
  assert.deepEqual(first.skipped, [{ episode: 'ep57', reason: 'STATE_REVIEWING' }])
  assert.deepEqual(first, buildReviewIndex(root, 'c'.repeat(64), at))
  put(path.join(root, 'ep56/cowork/delivery-receipt.json'), bytes + '\n')
  assert.deepEqual(buildReviewIndex(root, 'c'.repeat(64), at).skipped, [{ episode: 'ep57', reason: 'STATE_REVIEWING' }, { episode: 'ep56', reason: 'RECEIPT_SHA_MISMATCH' }])
  put(path.join(root, 'ep56/cowork/delivery-receipt.json'), bytes)
  state.notion.parent_id = ''
  put(path.join(root, 'data/delivery-jobs/ep56/latest.json'), state)
  assert.equal(buildReviewIndex(root, 'c'.repeat(64), at).skipped.find(x => x.episode === 'ep56').reason, 'C2_PAGE_ID_MISSING')
  state.notion.parent_id = 'db'
  state.recording_version = { projection_sha256: 'a'.repeat(64) }
  put(path.join(root, 'data/delivery-jobs/ep56/latest.json'), state)
  assert.equal(buildReviewIndex(root, 'c'.repeat(64), at).skipped.find(x => x.episode === 'ep56').reason, 'RECORDING_VERSION_ONE_SIDED')
})

test('expect is registry-only: undelivered episode is listed without a row', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'review-expect-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.mkdirSync(path.join(root, 'data/delivery-jobs'), { recursive: true })
  put(path.join(root, 'episode-registry.json'), registry([
    ['ep55', '2026-09-11', 'wed'], ['ep56', '2026-09-18'], ['ep57', '2026-09-20', 'sun'],
  ]))
  const index = buildReviewIndex(root, 'c'.repeat(64), at)
  assert.deepEqual(index.expects, [{ air_date: '2026-09-18(Fri)', EP: 'EP56' }])
  assert.deepEqual(index.rows, [])
  assert.deepEqual(index.lines.slice(2), ['expect | {"air_date":"2026-09-18(Fri)","EP":"EP56"}'])
  assert.equal(index.lines[0], `projection_sha256=${sha(JSON.stringify(index.lines.slice(1)))}`)
})

test('expect and delivered row retain independent EP identities', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'review-mismatch-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  put(path.join(root, 'episode-registry.json'), registry([['ep57', '2026-09-18']]))
  const receipt = { episode: 'ep56', status: 'recording_ready', checked_at: '2026-09-18T15:53:01.954Z', notion: { page_id: 'page-56', status: 'content_readback_verified' } }
  const bytes = JSON.stringify(receipt)
  put(path.join(root, 'ep56/cowork/delivery-receipt.json'), bytes)
  put(path.join(root, 'data/delivery-jobs/ep56/latest.json'), { episode: 'ep56', air_date: '2026-09-18', status: 'DELIVERED',
    delivery_receipt_sha256: sha(bytes), notion: { status: 'DELIVERED', page_id: 'page-56', parent_id: 'db',
      projection_sha256: 'a'.repeat(64), readback_sha256: 'b'.repeat(64), readback_at: receipt.checked_at, managed_ids: ['block-1'] } })
  const index = buildReviewIndex(root, 'c'.repeat(64), at)
  assert.deepEqual(index.expects.map(x => x.EP), ['EP57'])
  assert.deepEqual(index.rows.map(x => x.EP), ['EP56'])
  assert.match(index.lines[2], /^expect \| /u)
  assert.match(index.lines[3], /^row \| /u)
})

test('same-day expect lines remain distinct and newest dates sort first', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'review-duplicate-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.mkdirSync(path.join(root, 'data/delivery-jobs'), { recursive: true })
  put(path.join(root, 'episode-registry.json'), registry([
    ['ep55', '2026-09-12'], ['ep56', '2026-09-18'], ['ep57', '2026-09-18'], ['ep58', '2026-09-20', 'wed'],
  ]))
  const index = buildReviewIndex(root, 'c'.repeat(64), at)
  assert.deepEqual(index.expects.map(x => x.EP), ['EP58', 'EP57', 'EP56', 'EP55'])
  assert.equal(index.expects.filter(x => x.air_date === '2026-09-18(Fri)').length, 2)
  assert.equal(index.lines[0], `projection_sha256=${sha(JSON.stringify(index.lines.slice(1)))}`)
})

test('fake client: dry-run, create, exact readback, no-op, update, and owner-edit stop', async () => {
  const client = new FakeNotion()
  const lines = [`projection_sha256=${sha(JSON.stringify(['row-a']))}`, 'row-a']
  assert.equal((await projectPage({ client, title: '待審清單', lines })).action, 'create')
  assert.equal(client.calls.includes('API_post_page'), false)
  const created = await projectPage({ client, title: '待審清單', lines, write: true })
  assert.equal(created.action, 'create')
  assert.deepEqual(created.readback, lines)
  const callCount = client.calls.length
  assert.equal((await projectPage({ client, title: '待審清單', lines, write: true })).action, 'noop')
  assert.equal(client.calls.slice(callCount).some(x => /API_(post|patch|delete)/u.test(x)), false)
  const next = [`projection_sha256=${sha(JSON.stringify(['row-b', 'row-c']))}`, 'row-b', 'row-c']
  const updated = await projectPage({ client, title: '待審清單', lines: next, write: true })
  assert.deepEqual(updated.readback, next)
  const changed = client.blocks.get(created.page_id)[1]
  changed.paragraph.rich_text[0].plain_text = 'manual edit'
  await assert.rejects(projectPage({ client, title: '待審清單', lines, write: true }), /PROJECTION_OWNER_EDIT_PRESERVED/u)
})

test('fake client: rejects duplicate titles and failed readback', async () => {
  const client = new FakeNotion()
  const lines = [`criteria_sha256=${sha(JSON.stringify(['rule']))}`, 'rule']
  const page = await projectPage({ client, title: '口吻品味準則（投影）', lines, write: true })
  client.blocks.get(REVIEW_PARENT_ID).push({ id: 'duplicate', type: 'child_page', child_page: { title: '口吻品味準則（投影）' } })
  await assert.rejects(projectPage({ client, title: '口吻品味準則（投影）', lines }), /PROJECTION_DUPLICATE_PAGES/u)
  client.blocks.get(REVIEW_PARENT_ID).pop()
  client.blocks.get(page.page_id).pop()
  await assert.rejects(projectPage({ client, title: '口吻品味準則（投影）', lines, write: true }), /PROJECTION_OWNER_EDIT_PRESERVED/u)
})

test('archiveIndexProjection：只寫一次、同內容重寫無害、同名不同內容報錯、頁首不符拒收', async (t) => {
  const { archiveIndexProjection, INDEX_ARCHIVE_REL } = await import('./lib/review-projection.mjs')
  const { createHash } = await import('node:crypto')
  const fsm = await import('node:fs'); const osm = await import('node:os'); const pathm = await import('node:path')
  const root = fsm.mkdtempSync(pathm.join(osm.tmpdir(), 'index-archive-'))
  t.after(() => fsm.rmSync(root, { recursive: true, force: true }))
  const body = ['selection_rule | x', 'expect | {"air_date":"2026-10-02(Fri)","EP":"EP60"}']
  const sha = createHash('sha256').update(JSON.stringify(body)).digest('hex')
  const lines = [`projection_sha256=${sha}`, ...body]
  const first = archiveIndexProjection(root, lines)
  const again = archiveIndexProjection(root, lines)
  assert.deepEqual([first.created, again.created, first.sha256], [true, false, sha])
  const file = pathm.join(root, INDEX_ARCHIVE_REL, `${sha}.json`)
  assert.deepEqual(JSON.parse(fsm.readFileSync(file, 'utf8')), { schema: 'review-index-projection/1', sha256: sha, lines })
  fsm.writeFileSync(file, JSON.stringify({ schema: 'review-index-projection/1', sha256: sha, lines: [...lines, 'row | {}'] }))
  assert.throws(() => archiveIndexProjection(root, lines), /INDEX_ARCHIVE_CONFLICT/)
  assert.throws(() => archiveIndexProjection(root, [`projection_sha256=${'0'.repeat(64)}`, ...body]), /INDEX_PROJECTION_HEADER_MISMATCH/)
})

test('archiveIndexProjection：同名檔的 schema 或 JSON 損壞也須明確報 INDEX_ARCHIVE_CONFLICT', async (t) => {
  const { archiveIndexProjection } = await import('./lib/review-projection.mjs')
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'index-archive-conflict-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const body = ['selection_rule | x']
  const digest = sha(JSON.stringify(body))
  const lines = [`projection_sha256=${digest}`, ...body]
  const { file } = archiveIndexProjection(root, lines)
  const original = JSON.parse(fs.readFileSync(file, 'utf8'))
  const outcomes = []
  for (const existing of [JSON.stringify({ ...original, schema: 'other/1' }), '{broken']) {
    fs.writeFileSync(file, existing)
    try { archiveIndexProjection(root, lines); outcomes.push('accepted') } catch (error) { outcomes.push(error.message) }
  }
  assert.deepEqual(outcomes, ['INDEX_ARCHIVE_CONFLICT', 'INDEX_ARCHIVE_CONFLICT'])
})

// Codex R5 反例：合法的 U+FFFD（EF BF BD）被換成單一無效 byte FF，UTF-8 寬鬆解碼後字串相同，但 bytes 不同。
test('archiveIndexProjection／checkIndexArchive：比原始 bytes——解碼後相同、bytes 不同的同名檔是衝突，嚴格解碼不過就是 encoding', async (t) => {
  const { archiveIndexProjection, checkIndexArchive } = await import('./lib/review-projection.mjs')
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'index-archive-bytes-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const body = ['selection_rule | 前\uFFFD後']
  const digest = sha(JSON.stringify(body))
  const lines = [`projection_sha256=${digest}`, ...body]
  const { file } = archiveIndexProjection(root, lines)
  const good = fs.readFileSync(file)
  assert.equal(checkIndexArchive(good, digest).ok, true)
  const at = good.indexOf(Buffer.from([0xef, 0xbf, 0xbd]))
  assert.ok(at > 0, 'fixture 要真的含 U+FFFD 的 UTF-8 bytes')
  const bad = Buffer.concat([good.subarray(0, at), Buffer.from([0xff]), good.subarray(at + 3)])
  assert.equal(bad.toString('utf8'), good.toString('utf8'), '寬鬆解碼後字串相同：舊的字串比對分不出來')
  fs.writeFileSync(file, bad)
  assert.throws(() => archiveIndexProjection(root, lines), /INDEX_ARCHIVE_CONFLICT/)
  assert.deepEqual(checkIndexArchive(bad, digest), { ok: false, reason: 'encoding' })
  // Codex R6 反例：同一份壞 bytes 先被寬鬆解碼成字串再交進來，不能被洗成合法版本。
  assert.deepEqual(checkIndexArchive(bad.toString('utf8'), digest), { ok: false, reason: 'not_bytes' })
  assert.deepEqual(checkIndexArchive(good.toString('utf8'), digest), { ok: false, reason: 'not_bytes' }, '連好的字串也不收：型別邊界不靠呼叫端慣例')
  assert.deepEqual(checkIndexArchive(Buffer.from(JSON.stringify(JSON.parse(good.toString('utf8')))), digest), { ok: false, reason: 'metadata' }, '重新排版的合法 JSON 仍拒絕')
  assert.deepEqual(checkIndexArchive(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), good]), digest), { ok: false, reason: 'metadata' }, '多一個 BOM：解碼器會吃掉它，字串相同但 bytes 不同')
})

test('publishReviewIndex：--write 先存檔、後寫 Notion；dry-run 不寫本機檔；寫進 Notion 的就是存檔那一版', async t => {
  const { publishReviewIndex } = await import('./publish-review-index-to-notion.mjs')
  const { INDEX_ARCHIVE_REL } = await import('./lib/review-projection.mjs')
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'publish-index-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  for (const name of ['voice-profile-奎叔.md', 'voice-lexicon-奎叔.md', 'audience-and-tone.md']) fs.copyFileSync(path.join(podcast, name), path.join(root, name))
  put(path.join(root, 'episode-registry.json'), registry([['ep56', '2026-09-18']]))
  fs.mkdirSync(path.join(root, 'data/delivery-jobs'), { recursive: true })
  const archiveDir = path.join(root, INDEX_ARCHIVE_REL)
  await publishReviewIndex({ root, client: new FakeNotion(), write: false, now: at.now })
  assert.equal(fs.existsSync(archiveDir), false, 'dry-run 不寫本機檔')
  const client = new FakeNotion()
  const archiveAtFirstCall = []
  const original = client.call.bind(client)
  client.call = async (name, args) => {
    if (!archiveAtFirstCall.length) archiveAtFirstCall.push(fs.existsSync(archiveDir) ? fs.readdirSync(archiveDir) : [])
    return original(name, args)
  }
  const result = await publishReviewIndex({ root, client, write: true, now: at.now })
  assert.deepEqual(archiveAtFirstCall[0], [`${result.archived.sha256}.json`], '第一次呼叫 Notion 時存檔已經在')
  assert.equal(result.archived.created, true)
  assert.deepEqual(result.readback, JSON.parse(fs.readFileSync(result.archived.file, 'utf8')).lines)
})
