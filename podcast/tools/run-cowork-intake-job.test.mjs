import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { LEDGER_REL, readLedger, runIntake, scheduledTargetDate } from './run-cowork-intake-job.mjs'
import { archiveIndexProjection, INDEX_ARCHIVE_REL } from './lib/review-projection.mjs'

const PARENT = 'parent-0000'
const PAGE = '3df41c31-5276-8161-8ab0-ce40e1112593'
const PROJ = 'a'.repeat(64)
const CRIT = 'b'.repeat(64)
const KEY = `EP60｜${PAGE}｜${PROJ.slice(0, 12)}｜${CRIT.slice(0, 12)}`
const SAT_0936 = '2026-10-03T01:36:00.000Z' // 台北週六 09:36
const WED_0936 = '2026-09-30T01:36:00.000Z' // 台北週三 09:36

const para = text => ({ type: 'paragraph', paragraph: { rich_text: [{ plain_text: text }] } })
const code = value => ({ type: 'code', code: { language: 'json', rich_text: [{ plain_text: JSON.stringify(value) }] } })
const childPage = (id, title, created_time = SAT_0936) => ({ id, type: 'child_page', child_page: { title }, created_time })

function review(overrides = {}) {
  return {
    schema: 'cowork-review/1', key: KEY, review_status: 'ok_n', source_freshness: 'fresh', criteria_freshness: 'match',
    episode: 'ep60', air_date: '2026-10-02', page_id: PAGE, page_last_edited_time: '2026-10-02T09:00:00.000Z',
    projection_sha256: PROJ, criteria_sha256_expected: CRIT, criteria_sha256_seen: CRIT,
    readback_at: '2026-10-02T09:00:00.000Z', run_at_taipei: '2026-10-03 09:36',
    index_projection_sha256: INDEX_SHA, index_read_at: '2026-10-03T01:31:00.000Z',
    suggestions: [{ id: 'S1', type: '口吻', quote: '今天這檔真的漲翻了', suggestion: '改成「今天這檔漲很多」', reason: '準則第 2 行', confidence: '中' }],
    observations: [], notes: '', ...overrides,
  }
}

function noEpisode(date = '2026-10-02') {
  return { schema: 'cowork-review/1', key: `no_episode｜${date}`, review_status: 'no_episode', source_freshness: 'n/a',
    criteria_freshness: 'n/a', air_date: date, run_at_taipei: '2026-10-03 09:36', suggestions: [], observations: [],
    index_projection_sha256: INDEX_SHA, index_read_at: '2026-10-03T01:31:00.000Z',
    notes: '目標日沒有 row（EP60 尚未交付）' }
}

function fakeClient({ pages, blocks }) {
  return {
    async call(name, args) {
      assert.equal(name, 'API_get_block_children', `unexpected ${name}`)
      if (args.block_id === PARENT) return { results: pages, has_more: false }
      if (!(args.block_id in blocks)) throw Error(`no blocks for ${args.block_id}`)
      return { results: blocks[args.block_id], has_more: false }
    },
  }
}

// 清單頁與正式投影同格式：頁首＝sha256(JSON.stringify(內文各行))。
const DEFAULT_EXPECTS = [{ air_date: '2026-10-02(Fri)', EP: 'EP60' }]
const DEFAULT_ROWS = [{ air_date: '2026-10-02(Fri)', EP: 'EP60', page_id: PAGE, projection_sha256: PROJ, criteria_sha256: CRIT }]
const indexBody = (expects = DEFAULT_EXPECTS, rows = DEFAULT_ROWS) => ['selection_rule | …',
  ...expects.map(item => `expect | ${JSON.stringify(item)}`), ...rows.map(item => `row | ${JSON.stringify(item)}`)]
const indexSha = (expects, rows) => crypto.createHash('sha256').update(JSON.stringify(indexBody(expects, rows))).digest('hex')
const indexBlocks = (expects, rows) => [para(`projection_sha256=${indexSha(expects, rows)}`), ...indexBody(expects, rows).map(para)]
const INDEX_SHA = indexSha()
// 用正式的存檔函式把某一版清單存起來（發布程式 --write 時會做同一件事）。
const archive = (root, expects, rows) => archiveIndexProjection(root, [`projection_sha256=${indexSha(expects, rows)}`, ...indexBody(expects, rows)])

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cowork-intake-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  return root
}

const okVerifier = async () => ({ ok: true })

test('scheduledTargetDate：只認台北週四／週六建立的頁，目標是前一天', () => {
  assert.equal(scheduledTargetDate(SAT_0936), '2026-10-02')
  assert.equal(scheduledTargetDate('2026-10-01T01:36:00.000Z'), '2026-09-30')
  assert.equal(scheduledTargetDate(WED_0936), null)
  assert.equal(scheduledTargetDate('not a time'), null)
})

test('正常審稿頁：收件、逐則記帳、重跑冪等', async (t) => {
  const root = fixture(t)
  const client = fakeClient({ pages: [childPage('idx', '待審清單'), childPage('r1', KEY)], blocks: { idx: indexBlocks(), r1: [code(review())] } })
  const first = await runIntake({ podcastDir: root, client, now: new Date('2026-10-06T12:00:00Z'), write: true, verifyBaseline: okVerifier, parentId: PARENT })
  assert.equal(first.status, 'OK')
  assert.deepEqual(first.results.map(r => r.outcome), ['ingested'])
  const ledger = fs.readFileSync(path.join(root, LEDGER_REL), 'utf8').trim().split('\n').map(l => JSON.parse(l))
  assert.deepEqual(ledger.map(r => r.kind), ['review', 'suggestion'])
  assert.equal(ledger[1].state, 'new')
  const second = await runIntake({ podcastDir: root, client, now: new Date('2026-10-06T12:00:00Z'), write: true, verifyBaseline: okVerifier, parentId: PARENT })
  assert.equal(second.planned, 0, '已收過的頁不重收')
  assert.equal(fs.readFileSync(path.join(root, LEDGER_REL), 'utf8').trim().split('\n').length, 2)
})

test('fail closed：沒有 baseline verifier、verifier 判不符、或頁不是排程日建立，都不收建議', async (t) => {
  const root = fixture(t)
  const pages = [childPage('idx', '待審清單'), childPage('r1', KEY)]
  const blocks = { idx: indexBlocks(), r1: [code(review())] }
  const noVerifier = await runIntake({ podcastDir: root, client: fakeClient({ pages, blocks }), write: false, parentId: PARENT })
  assert.deepEqual(noVerifier.results.map(r => r.outcome), ['baseline_verifier_unavailable'])
  const mismatch = await runIntake({ podcastDir: root, client: fakeClient({ pages, blocks }), write: false, parentId: PARENT,
    verifyBaseline: async () => ({ ok: false, reason: 'EPISODE_PAGE_BASELINE_MISMATCH' }) })
  assert.equal(mismatch.results[0].outcome, 'baseline_mismatch')
  assert.equal(mismatch.results[0].baseline_reason, 'EPISODE_PAGE_BASELINE_MISMATCH')
  const offSchedule = await runIntake({ podcastDir: root, parentId: PARENT, verifyBaseline: okVerifier, write: false,
    client: fakeClient({ pages: [childPage('idx', '待審清單'), childPage('r1', KEY, WED_0936)], blocks }) })
  assert.equal(offSchedule.results[0].outcome, 'off_schedule')
  assert.equal(offSchedule.status, 'ATTENTION')
})

test('獨立 oracle：key 的集數與清單 expect 不符時拒收；週四建立的 no_episode 頁目標日要是週三', async (t) => {
  const root = fixture(t)
  const wrongEp = await runIntake({ podcastDir: root, parentId: PARENT, verifyBaseline: okVerifier, write: false,
    client: fakeClient({ pages: [childPage('idx', '待審清單'), childPage('r1', KEY)], blocks: { idx: indexBlocks([{ air_date: '2026-10-02(Fri)', EP: 'EP61' }]),
      // 審稿當下讀到的就是這一版清單（版本相同）時，現行 expect 才能當歷史 oracle。
      r1: [code(review({ index_projection_sha256: indexSha([{ air_date: '2026-10-02(Fri)', EP: 'EP61' }]) }))] } }) })
  assert.equal(wrongEp.results[0].outcome, 'expect_mismatch')
  const thuPage = childPage('n1', 'no_episode｜2026-10-02', '2026-10-01T01:36:00.000Z') // 週四建立 → 目標應為 09-30
  const wrongDay = await runIntake({ podcastDir: root, parentId: PARENT, write: false,
    client: fakeClient({ pages: [childPage('idx', '待審清單'), thuPage], blocks: { idx: indexBlocks(), n1: [code(noEpisode('2026-10-02'))] } }) })
  assert.equal(wrongDay.results[0].outcome, 'unparseable')
  assert.match(wrongDay.results[0].detail, /目標日/u)
})

test('no_episode 照收、同 key 第二頁標 duplicate、格式錯標 unparseable', async (t) => {
  const root = fixture(t)
  const pages = [childPage('idx', '待審清單'), childPage('n1', 'no_episode｜2026-10-02'),
    childPage('n2', 'no_episode｜2026-10-02', '2026-10-03T02:00:00.000Z'), childPage('bad', KEY, '2026-10-03T03:00:00.000Z')]
  const none = { ...noEpisode(), index_projection_sha256: indexSha(undefined, []) }
  const blocks = { idx: indexBlocks(undefined, []), n1: [code(none)], n2: [code(none)], bad: [para('不是 json')] }
  const result = await runIntake({ podcastDir: root, client: fakeClient({ pages, blocks }), write: false, parentId: PARENT })
  assert.deepEqual(result.results.map(r => [r.review_page_id, r.outcome]), [['n1', 'ingested'], ['n2', 'duplicate'], ['bad', 'unparseable']])
})

test('漏跑偵測：expect 到期（目標日次日 09:30＋2 小時）仍無審稿頁就列出；未到期不列', async (t) => {
  const root = fixture(t)
  const client = fakeClient({ pages: [childPage('idx', '待審清單')], blocks: { idx: indexBlocks() } })
  const early = await runIntake({ podcastDir: root, client, now: new Date('2026-10-03T03:00:00Z'), parentId: PARENT })
  assert.deepEqual(early.missing, [], '週六 11:00 前不算漏跑')
  const late = await runIntake({ podcastDir: root, client, now: new Date('2026-10-03T03:31:00Z'), parentId: PARENT })
  assert.deepEqual(late.missing, [{ air_date: '2026-10-02(Fri)', EP: 'EP60' }])
  assert.equal(late.status, 'ATTENTION')
})

test('source_stale：依最新交付段落判 not_applicable_stale；缺交付段落時 baseline_unavailable 不收', async (t) => {
  const root = fixture(t)
  const stale = review({ page_last_edited_time: '2026-10-02T10:00:00.000Z', source_freshness: 'source_stale',
    suggestions: [{ id: 'S1', type: '口吻', quote: '原稿裡沒有這句話', suggestion: '改', reason: '準則第 2 行', confidence: '低' }] })
  const pages = [childPage('idx', '待審清單'), childPage('r1', KEY)]
  const blocks = { idx: indexBlocks(), r1: [code(stale)] }
  const missingState = await runIntake({ podcastDir: root, client: fakeClient({ pages, blocks }), write: false, parentId: PARENT, verifyBaseline: okVerifier })
  assert.equal(missingState.results[0].outcome, 'baseline_unavailable')
  const stateFile = path.join(root, 'data/delivery-jobs/ep60/latest.json')
  fs.mkdirSync(path.dirname(stateFile), { recursive: true })
  fs.writeFileSync(stateFile, JSON.stringify({ notion: { paragraphs: ['今天這檔真的漲翻了'] } }))
  const result = await runIntake({ podcastDir: root, client: fakeClient({ pages, blocks }), write: true, parentId: PARENT, verifyBaseline: okVerifier })
  assert.equal(result.results[0].outcome, 'ingested')
  const ledger = fs.readFileSync(path.join(root, LEDGER_REL), 'utf8').trim().split('\n').map(l => JSON.parse(l))
  assert.equal(ledger[1].state, 'not_applicable_stale')
})

test('hostile：清單 row 的 page_id 與 projection_sha256 必須綁定審稿 key', async (t) => {
  const root = fixture(t)
  const expect = [{ air_date: '2026-10-02(Fri)', EP: 'EP60' }]
  const row = { air_date: '2026-10-02(Fri)', EP: 'EP60', page_id: PAGE,
    projection_sha256: PROJ, criteria_sha256: CRIT }
  const outcomes = []
  for (const [label, change] of [
    ['page_id', { page_id: '4df41c31-5276-8161-8ab0-ce40e1112593' }],
    ['projection_sha256', { projection_sha256: 'd'.repeat(64) }],
    ['missing_row', null],
    ['duplicate_row', [row, row]],
  ]) {
    const result = await runIntake({ podcastDir: root, parentId: PARENT, verifyBaseline: okVerifier,
      client: fakeClient({ pages: [childPage('idx', '待審清單'), childPage('r1', KEY)],
        blocks: { idx: indexBlocks(expect, Array.isArray(change) ? change : change ? [{ ...row, ...change }] : []),
          r1: [code(review())] } }) })
    outcomes.push([label, result.results[0].outcome])
  }
  assert.deepEqual(outcomes.map(([, outcome]) => outcome === 'ingested'), [false, false, false, false],
    `row 必須唯一且與 key 相符；實際結果：${JSON.stringify(outcomes)}`)
})

test('hostile：較早的同 key 頁不合法時，較晚頁不可冒充第一頁', async (t) => {
  const root = fixture(t)
  const result = await runIntake({ podcastDir: root, parentId: PARENT, verifyBaseline: okVerifier,
    client: fakeClient({ pages: [childPage('idx', '待審清單'), childPage('early', KEY),
      childPage('late', KEY, '2026-10-03T02:00:00.000Z')],
    blocks: { idx: indexBlocks(), early: [para('不是 json')], late: [code(review())] } }) })
  assert.deepEqual(result.results.map(row => [row.review_page_id, row.outcome]),
    [['early', 'unparseable'], ['late', 'duplicate']])
})

test('hostile：不明子頁或非排程日子頁不可遮蔽到期的 missing', async (t) => {
  const root = fixture(t)
  const observed = []
  for (const page of [childPage('note', 'EP60｜人工備註'),
    childPage('late', KEY, '2026-10-03T16:01:00Z')]) {
    const result = await runIntake({ podcastDir: root, parentId: PARENT,
      now: new Date('2026-10-03T16:31:00Z'),
      client: fakeClient({ pages: [childPage('idx', '待審清單'), page],
        blocks: { idx: indexBlocks() } }) })
    observed.push([result.results[0].outcome, result.missing])
  }
  assert.deepEqual(observed, [
    ['unknown_title', [{ air_date: '2026-10-02(Fri)', EP: 'EP60' }]],
    ['off_schedule', [{ air_date: '2026-10-02(Fri)', EP: 'EP60' }]],
  ])
})

test('no_episode 依審稿當下那一版裁決：同版選得出＝index_contradiction；存檔舊版選不出＝照收；版本來歷不明＝不收', async (t) => {
  const root = fixture(t)
  const page = childPage('n1', 'no_episode｜2026-10-02')
  const run = (index, body) => runIntake({ podcastDir: root, parentId: PARENT,
    client: fakeClient({ pages: [childPage('idx', '待審清單'), page], blocks: { idx: index, n1: [code(body)] } }) })
  const same = await run(indexBlocks(), noEpisode())
  assert.equal(same.results[0].outcome, 'index_contradiction', '雲端讀到的那一版清單明明選得出 EP60')
  archive(root, undefined, [])
  const changed = await run(indexBlocks(), { ...noEpisode(), index_projection_sha256: indexSha(undefined, []) })
  assert.deepEqual([changed.results[0].outcome, changed.results[0].index_changed_since_review], ['ingested', true],
    '存檔證明審稿當下那一版沒有 row；row 是之後才發布的')
  const unknown = await run(indexBlocks(), { ...noEpisode(), index_projection_sha256: 'e'.repeat(64) })
  assert.equal(unknown.results[0].outcome, 'index_version_unknown', '自報版本不在存檔裡，不能當作當時無集的證據')
  const noRow = await run(indexBlocks(undefined, []), { ...noEpisode(), index_projection_sha256: indexSha(undefined, []) })
  assert.deepEqual([noRow.results[0].outcome, noRow.results[0].index_changed_since_review], ['ingested', false])
})

test('hostile：兩個 runner 同時收同頁，帳本只能有一筆 review 與一筆 suggestion', async (t) => {
  const root = fixture(t)
  const base = fakeClient({ pages: [childPage('idx', '待審清單'), childPage('r1', KEY)],
    blocks: { idx: indexBlocks(), r1: [code(review())] } })
  let entered = 0; let release
  const bothEntered = new Promise(resolve => { release = resolve })
  const client = { async call(name, args) {
    if (args.block_id === PARENT) {
      entered += 1
      if (entered === 2) release()
      await bothEntered
    }
    return base.call(name, args)
  } }
  await Promise.all([runIntake({ podcastDir: root, client, parentId: PARENT, write: true, verifyBaseline: okVerifier }),
    runIntake({ podcastDir: root, client, parentId: PARENT, write: true, verifyBaseline: okVerifier })])
  const ledger = fs.readFileSync(path.join(root, LEDGER_REL), 'utf8').trim().split('\n').map(line => JSON.parse(line))
  assert.deepEqual(ledger.map(row => row.kind), ['review', 'suggestion'])
})

test('created_time 台北午夜邊界：週六 23:59 可推週五，週日 00:00 不可推', () => {
  assert.equal(scheduledTargetDate('2026-10-03T15:59:00Z'), '2026-10-02')
  assert.equal(scheduledTargetDate('2026-10-03T16:00:00Z'), null)
})

test('created_time 不能證明排程執行：提前手動建立可被接受，延遲過午夜會失去目標日', async (t) => {
  const root = fixture(t)
  const early = await runIntake({ podcastDir: root, parentId: PARENT, verifyBaseline: okVerifier,
    client: fakeClient({ pages: [childPage('idx', '待審清單'), childPage('r1', KEY, '2026-10-02T23:00:00Z')],
      blocks: { idx: indexBlocks(), r1: [code(review({ index_read_at: '2026-10-02T22:58:00.000Z' }))] } }) })
  assert.equal(early.results[0].outcome, 'ingested', '台北週六 07:00 的 Run now 無從辨識')
  const delayed = await runIntake({ podcastDir: root, parentId: PARENT, verifyBaseline: okVerifier,
    client: fakeClient({ pages: [childPage('idx', '待審清單'), childPage('r1', KEY, '2026-10-03T16:01:00Z')],
      blocks: { idx: indexBlocks(), r1: [code(review())] } }) })
  assert.equal(delayed.results[0].outcome, 'off_schedule', '台北週日 00:01 延遲完成不能從 created_time 還原週六目標')
})

test('清單驗證：頁首不符、混入非段落、雜行、row 多欄、expect 星期錯，整批不收', async (t) => {
  const root = fixture(t)
  const run = idx => runIntake({ podcastDir: root, parentId: PARENT,
    client: fakeClient({ pages: [childPage('idx', '待審清單')], blocks: { idx } }) }).then(() => 'OK', error => error.code)
  const good = indexBlocks()
  const codes = [
    await run([para(`projection_sha256=${'f'.repeat(64)}`), ...good.slice(1)]),
    await run([...good, { type: 'to_do', to_do: { rich_text: [] } }]),
    await run((() => { const body = [...indexBody(), '人工備註'];
      return [para(`projection_sha256=${crypto.createHash('sha256').update(JSON.stringify(body)).digest('hex')}`), ...body.map(para)] })()),
    await run(indexBlocks(undefined, [{ ...DEFAULT_ROWS[0], extra: 1 }])),
    await run(indexBlocks([{ air_date: '2026-10-02(Thu)', EP: 'EP60' }])),
    await run(good),
  ]
  assert.deepEqual(codes, ['INDEX_INCONSISTENT', 'INDEX_FOREIGN_BLOCK', 'INDEX_UNPARSEABLE', 'INDEX_ROW_INVALID', 'INDEX_EXPECT_INVALID', 'OK'])
})

test('row 綁定（清單沒變）：審稿頁宣告的版本就是現行清單時，逐一判 row_mismatch／row_missing／row_ambiguous', async (t) => {
  const root = fixture(t)
  const row = DEFAULT_ROWS[0]
  const outcomes = []
  for (const rows of [[{ ...row, page_id: '4df41c31-5276-8161-8ab0-ce40e1112593' }], [{ ...row, projection_sha256: 'd'.repeat(64) }],
    [{ ...row, criteria_sha256: 'd'.repeat(64) }], [], [row, row]]) {
    const result = await runIntake({ podcastDir: root, parentId: PARENT, verifyBaseline: okVerifier,
      client: fakeClient({ pages: [childPage('idx', '待審清單'), childPage('r1', KEY)],
        blocks: { idx: indexBlocks(undefined, rows), r1: [code(review({ index_projection_sha256: indexSha(undefined, rows) }))] } }) })
    outcomes.push([result.results[0].outcome, result.results[0].index_changed_since_review])
  }
  assert.deepEqual(outcomes, [['row_mismatch', false], ['row_mismatch', false], ['row_mismatch', false], ['row_missing', false], ['row_ambiguous', false]])
})

test('清單已重投影但這一列沒變：審稿當下那一版有存檔才照收並標 index_changed_since_review', async (t) => {
  const root = fixture(t)
  const expects = [{ air_date: '2026-10-07(Wed)', EP: 'EP61' }, ...DEFAULT_EXPECTS]
  const run = () => runIntake({ podcastDir: root, parentId: PARENT, verifyBaseline: okVerifier,
    client: fakeClient({ pages: [childPage('idx', '待審清單'), childPage('r1', KEY)],
      blocks: { idx: indexBlocks(expects), r1: [code(review())] } }) })
  assert.equal((await run()).results[0].outcome, 'index_version_unknown', '審稿當下那一版沒存檔就不收')
  archive(root)
  const archived = await run()
  assert.deepEqual([archived.results[0].outcome, archived.results[0].index_changed_since_review], ['ingested', true])
})

test('帳本參與佔位：較早的同 key 頁已入帳後從 Notion 消失，較晚的頁仍是 duplicate', async (t) => {
  const root = fixture(t)
  const blocks = { idx: indexBlocks(), early: [para('不是 json')], late: [code(review())] }
  await runIntake({ podcastDir: root, parentId: PARENT, write: true, verifyBaseline: okVerifier,
    client: fakeClient({ pages: [childPage('idx', '待審清單'), childPage('early', KEY)], blocks }) })
  const result = await runIntake({ podcastDir: root, parentId: PARENT, write: true, verifyBaseline: okVerifier,
    client: fakeClient({ pages: [childPage('idx', '待審清單'), childPage('late', KEY, '2026-10-03T02:00:00.000Z')], blocks }) })
  assert.deepEqual(result.results.map(row => [row.review_page_id, row.outcome, row.winner_page_id]), [['late', 'duplicate', 'early']])
})

test('可重試結果不入帳：verifier 未上線或丟例外只回報，下次有 verifier 就收', async (t) => {
  const root = fixture(t)
  const client = fakeClient({ pages: [childPage('idx', '待審清單'), childPage('r1', KEY)], blocks: { idx: indexBlocks(), r1: [code(review())] } })
  const none = await runIntake({ podcastDir: root, parentId: PARENT, client, write: true })
  const thrown = await runIntake({ podcastDir: root, parentId: PARENT, client, write: true, verifyBaseline: async () => { throw Error('notion 503') } })
  assert.deepEqual([none.results[0].outcome, thrown.results[0].outcome, thrown.results[0].retry], ['baseline_verifier_unavailable', 'baseline_verifier_error', true])
  assert.equal(fs.existsSync(path.join(root, LEDGER_REL)), false, '兩次都沒寫帳本')
  const later = await runIntake({ podcastDir: root, parentId: PARENT, client, write: true, verifyBaseline: okVerifier })
  assert.equal(later.results[0].outcome, 'ingested')
})

test('帳本批次欄位：每行帶 batch_id／batch_seq／batch_size，review 帶 suggestion_count；readLedger 讀回一致', async (t) => {
  const root = fixture(t)
  await runIntake({ podcastDir: root, parentId: PARENT, write: true, verifyBaseline: okVerifier,
    client: fakeClient({ pages: [childPage('idx', '待審清單'), childPage('r1', KEY), childPage('n1', 'no_episode｜2026-09-30', '2026-10-01T01:36:00.000Z')],
      blocks: { idx: indexBlocks(), r1: [code(review())], n1: [code({ ...noEpisode('2026-09-30'), index_projection_sha256: 'e'.repeat(64) })] } }) })
  const rows = readLedger(path.join(root, LEDGER_REL))
  assert.deepEqual(rows.map(row => [row.kind, row.batch_seq, row.batch_size, row.suggestion_count]),
    [['review', 0, 3, 0], ['review', 1, 3, 1], ['suggestion', 2, 3, undefined]])
  assert.equal(new Set(rows.map(row => row.batch_id)).size, 1)
})

test('帳本破損一律 fail closed：斷尾、批次不完整、同頁重複收件、建議數不符', async (t) => {
  const root = fixture(t)
  const file = path.join(root, LEDGER_REL)
  const client = fakeClient({ pages: [childPage('idx', '待審清單'), childPage('r1', KEY)], blocks: { idx: indexBlocks(), r1: [code(review())] } })
  await runIntake({ podcastDir: root, parentId: PARENT, client, write: true, verifyBaseline: okVerifier })
  const good = fs.readFileSync(file, 'utf8')
  const [reviewLine, suggestionLine] = good.trim().split('\n')
  const variants = [
    good.slice(0, -1),
    reviewLine + '\n',
    good + good,
    JSON.stringify({ ...JSON.parse(reviewLine), suggestion_count: 0 }) + '\n' + suggestionLine + '\n',
  ]
  const codes = []
  for (const text of variants) {
    fs.writeFileSync(file, text)
    codes.push(await runIntake({ podcastDir: root, parentId: PARENT, client, write: true, verifyBaseline: okVerifier }).then(() => 'OK', error => error.code))
  }
  assert.deepEqual(codes, ['LEDGER_TORN_TAIL', 'LEDGER_INCOMPLETE_BATCH', 'LEDGER_CORRUPT', 'LEDGER_CORRUPT'])
})

test('帳本鎖：別人持有時等它放開再做；殘留超過 10 分鐘的鎖 fail closed、不自動拆', async (t) => {
  const root = fixture(t)
  const lock = path.join(root, `${LEDGER_REL}.lock`)
  fs.mkdirSync(lock, { recursive: true })
  const client = fakeClient({ pages: [childPage('idx', '待審清單'), childPage('r1', KEY)], blocks: { idx: indexBlocks(), r1: [code(review())] } })
  const old = new Date(Date.now() - 11 * 60_000)
  fs.utimesSync(lock, old, old)
  const stale = await runIntake({ podcastDir: root, parentId: PARENT, client, write: true, verifyBaseline: okVerifier }).then(() => 'OK', error => error.code)
  assert.equal(stale, 'LEDGER_LOCK_STALE')
  assert.equal(fs.existsSync(lock), true, '殘留鎖不可被自動刪掉')
  fs.utimesSync(lock, new Date(), new Date())
  setTimeout(() => fs.rmSync(lock, { recursive: true, force: true }), 200)
  const waited = await runIntake({ podcastDir: root, parentId: PARENT, client, write: true, verifyBaseline: okVerifier })
  assert.equal(waited.results[0].outcome, 'ingested')
  assert.equal(fs.existsSync(lock), false, '做完放鎖')
})

test('漏跑：候選頁內容壞掉也算有跑（另列待處理），不報 missing', async (t) => {
  const root = fixture(t)
  const result = await runIntake({ podcastDir: root, parentId: PARENT, now: new Date('2026-10-03T16:31:00Z'),
    client: fakeClient({ pages: [childPage('idx', '待審清單'), childPage('r1', KEY)], blocks: { idx: indexBlocks(), r1: [para('不是 json')] } }) })
  assert.deepEqual([result.results[0].outcome, result.missing, result.status], ['unparseable', [], 'ATTENTION'])
})

test('row 綁定（清單已變）：對不上時明確標 row_changed', async (t) => {
  const root = fixture(t)
  archive(root)
  const result = await runIntake({ podcastDir: root, parentId: PARENT, verifyBaseline: okVerifier,
    client: fakeClient({ pages: [childPage('idx', '待審清單'), childPage('r1', KEY)],
      blocks: { idx: indexBlocks(undefined, [{ ...DEFAULT_ROWS[0], projection_sha256: 'd'.repeat(64) }]), r1: [code(review())] } }) })
  assert.deepEqual([result.results[0].outcome, result.results[0].index_changed_since_review], ['row_changed', true])
})

test('同 key 同一毫秒建立：比 page id，小的那頁占位', async (t) => {
  const root = fixture(t)
  const result = await runIntake({ podcastDir: root, parentId: PARENT, verifyBaseline: okVerifier,
    client: fakeClient({ pages: [childPage('idx', '待審清單'), childPage('b-page', KEY), childPage('a-page', KEY)],
      blocks: { idx: indexBlocks(), 'a-page': [code(review())], 'b-page': [code(review())] } }) })
  assert.deepEqual(result.results.map(row => [row.review_page_id, row.outcome]).sort(), [['a-page', 'ingested'], ['b-page', 'duplicate']])
})

test('漏跑：別的目標日的候選頁不能算這天有跑', async (t) => {
  const root = fixture(t)
  // 週四建立的 EP60 頁目標日是 09-30，不能讓 10-02 的 EP60 expect 變成「有跑」。
  const thu = childPage('r0', KEY, '2026-10-01T01:36:00.000Z')
  const result = await runIntake({ podcastDir: root, parentId: PARENT, now: new Date('2026-10-03T16:31:00Z'),
    client: fakeClient({ pages: [childPage('idx', '待審清單'), thu], blocks: { idx: indexBlocks(), r0: [code(review())] } }) })
  assert.deepEqual(result.missing, [{ air_date: '2026-10-02(Fri)', EP: 'EP60' }])
})

test('非排程日建立的同 key 頁即使較早，也不能搶走第一頁的位置', async (t) => {
  const root = fixture(t)
  const friday = childPage('fri', KEY, '2026-10-02T10:00:00.000Z') // 台北週五 18:00
  const result = await runIntake({ podcastDir: root, parentId: PARENT, verifyBaseline: okVerifier,
    client: fakeClient({ pages: [childPage('idx', '待審清單'), friday, childPage('sat', KEY)],
      blocks: { idx: indexBlocks(), sat: [code(review())] } }) })
  assert.deepEqual(result.results.map(row => [row.review_page_id, row.outcome]), [['fri', 'off_schedule'], ['sat', 'ingested']])
})

test('帳本破損：review 宣告一則建議，下一行卻是另一頁的 review', async (t) => {
  const root = fixture(t)
  const file = path.join(root, LEDGER_REL)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const common = { kind: 'review', outcome: 'ingested', batch_id: 'b1', batch_size: 2 }
  fs.writeFileSync(file, `${JSON.stringify({ ...common, review_page_id: 'p1', suggestion_count: 1, batch_seq: 0 })}\n${JSON.stringify({ ...common, review_page_id: 'p2', suggestion_count: 0, batch_seq: 1 })}\n`)
  assert.throws(() => readLedger(file), error => error.code === 'LEDGER_CORRUPT')
})

test('帳本已占位的 key：之後才出現在 Notion、建立時間更早的同 key 頁也只能是 duplicate', async (t) => {
  const root = fixture(t)
  const blocks = { idx: indexBlocks(), early: [code(review())], late: [para('不是 json')] }
  const late = childPage('late', KEY, '2026-10-03T02:00:00.000Z')
  const first = await runIntake({ podcastDir: root, parentId: PARENT, write: true, verifyBaseline: okVerifier,
    client: fakeClient({ pages: [childPage('idx', '待審清單'), late], blocks }) })
  assert.equal(first.results[0].outcome, 'unparseable')
  const second = await runIntake({ podcastDir: root, parentId: PARENT, write: true, verifyBaseline: okVerifier,
    client: fakeClient({ pages: [childPage('idx', '待審清單'), childPage('early', KEY), late], blocks }) })
  assert.deepEqual(second.results.map(row => [row.review_page_id, row.outcome, row.winner_page_id]), [['early', 'duplicate', 'late']])
})

test('第一頁在重試（未入帳）時，帳本裡的 duplicate 不能反過來占位：verifier 上線後第一頁照收', async (t) => {
  const root = fixture(t)
  const pages = [childPage('idx', '待審清單'), childPage('early', KEY), childPage('late', KEY, '2026-10-03T02:00:00.000Z')]
  const blocks = { idx: indexBlocks(), early: [code(review())], late: [code(review())] }
  const first = await runIntake({ podcastDir: root, parentId: PARENT, write: true, client: fakeClient({ pages, blocks }) })
  assert.deepEqual(first.results.map(row => [row.review_page_id, row.outcome]), [['early', 'baseline_verifier_unavailable'], ['late', 'duplicate']])
  const second = await runIntake({ podcastDir: root, parentId: PARENT, write: true, verifyBaseline: okVerifier, client: fakeClient({ pages, blocks }) })
  assert.deepEqual(second.results.map(row => [row.review_page_id, row.outcome]), [['early', 'ingested']])
})

test('hostile：已入帳第一頁改成另一個合法標題後，原 key 仍須永久占位', async (t) => {
  const root = fixture(t)
  const blocks = { idx: indexBlocks(), early: [code(review())], late: [code(review())] }
  const first = await runIntake({ podcastDir: root, parentId: PARENT, write: true, verifyBaseline: okVerifier,
    client: fakeClient({ pages: [childPage('idx', '待審清單'), childPage('early', KEY)], blocks }) })
  assert.equal(first.results[0].outcome, 'ingested')
  const renamed = KEY.replace(PROJ.slice(0, 12), 'd'.repeat(12))
  const second = await runIntake({ podcastDir: root, parentId: PARENT, write: true, verifyBaseline: okVerifier,
    client: fakeClient({ pages: [childPage('idx', '待審清單'), childPage('early', renamed),
      childPage('late', KEY, '2026-10-03T02:00:00.000Z')], blocks }) })
  assert.deepEqual(second.results.map(row => [row.review_page_id, row.outcome, row.winner_page_id]),
    [['late', 'duplicate', 'early']])
  assert.equal(readLedger(path.join(root, LEDGER_REL)).filter(row => row.kind === 'review' && row.outcome === 'ingested').length, 1)
})

test('hostile：index_read_at 晚於審稿頁建立時間，不可宣稱是建頁前讀到的清單版本', async (t) => {
  const root = fixture(t)
  const future = '2026-10-04T00:00:00Z'
  const outcomes = []
  for (const [id, title, body] of [
    ['normal', KEY, review({ index_read_at: future })],
    ['none', 'no_episode｜2026-10-02', { ...noEpisode(), index_read_at: future, index_projection_sha256: 'e'.repeat(64) }],
  ]) {
    const result = await runIntake({ podcastDir: root, parentId: PARENT, verifyBaseline: okVerifier,
      client: fakeClient({ pages: [childPage('idx', '待審清單'), childPage(id, title)],
        blocks: { idx: indexBlocks(), [id]: [code(body)] } }) })
    outcomes.push([id, result.results[0].outcome])
  }
  assert.deepEqual(outcomes, [['normal', 'unparseable'], ['none', 'unparseable']],
    '兩種頁都不可用未來時間證明讀清單先於建頁')
})

test('hostile：清單重投影後同日 expect 改集，但原 row 沒變，原審稿仍可照收', async (t) => {
  const root = fixture(t)
  archive(root) // 審稿當下那一版（expect EP60）有存檔，才是可查證的舊審稿
  const expects = [{ air_date: '2026-10-02(Fri)', EP: 'EP61' }]
  const result = await runIntake({ podcastDir: root, parentId: PARENT, verifyBaseline: okVerifier,
    client: fakeClient({ pages: [childPage('idx', '待審清單'), childPage('r1', KEY)],
      blocks: { idx: indexBlocks(expects, DEFAULT_ROWS), r1: [code(review())] } }) })
  assert.deepEqual([result.results[0].outcome, result.results[0].index_changed_since_review], ['ingested', true])
})

test('index_read_at 容差邊界：Notion created_time 只到分鐘，讀取早於紀錄建頁加 60 秒才收', async (t) => {
  const root = fixture(t)
  const outcomes = []
  for (const readAt of ['2026-10-03T01:36:00.000Z', '2026-10-03T01:36:59.000Z', '2026-10-03T01:37:00.000Z']) {
    const result = await runIntake({ podcastDir: root, parentId: PARENT, verifyBaseline: okVerifier,
      client: fakeClient({ pages: [childPage('idx', '待審清單'), childPage('r1', KEY)],
        blocks: { idx: indexBlocks(), r1: [code(review({ index_read_at: readAt }))] } }) })
    outcomes.push([readAt.slice(11, 19), result.results[0].outcome, result.results[0].error ?? null])
  }
  assert.deepEqual(outcomes, [['01:36:00', 'ingested', null], ['01:36:59', 'ingested', null],
    ['01:37:00', 'unparseable', 'INDEX_READ_AFTER_PAGE_CREATED']])
})

test('帳本損壞訊息：中段損壞也要寫人工復原步驟，不只叫人刪檔尾', async (t) => {
  const root = fixture(t)
  const file = path.join(root, LEDGER_REL)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, '{not json}\n')
  assert.throws(() => readLedger(file), error => error.code === 'LEDGER_CORRUPT' && /備份整份帳本/u.test(error.message) && /中段/u.test(error.message))
})

test('Codex R3 反例：自報版本不在存檔裡，即使現行清單仍有那一列也不收（一般頁與 no_episode 都一樣）', async (t) => {
  const root = fixture(t)
  const expects = [{ air_date: '2026-10-02(Fri)', EP: 'EP61' }]
  const normal = await runIntake({ podcastDir: root, parentId: PARENT, verifyBaseline: okVerifier,
    client: fakeClient({ pages: [childPage('idx', '待審清單'), childPage('r1', KEY)],
      blocks: { idx: indexBlocks(expects, DEFAULT_ROWS), r1: [code(review({ index_projection_sha256: 'e'.repeat(64) }))] } }) })
  assert.deepEqual([normal.results[0].outcome, normal.status], ['index_version_unknown', 'ATTENTION'])
  const none = await runIntake({ podcastDir: root, parentId: PARENT,
    client: fakeClient({ pages: [childPage('idx', '待審清單'), childPage('n1', 'no_episode｜2026-10-02')],
      blocks: { idx: indexBlocks(), n1: [code({ ...noEpisode(), index_projection_sha256: 'f'.repeat(64) })] } }) })
  assert.deepEqual([none.results[0].outcome, none.status], ['index_version_unknown', 'ATTENTION'])
})

test('存檔版本是歷史 oracle：當時 expect 是別集就 expect_mismatch；審稿頁與它引用的那一版對不上就 row_mismatch', async (t) => {
  const root = fixture(t)
  const then = [{ air_date: '2026-10-02(Fri)', EP: 'EP61' }]
  archive(root, then, DEFAULT_ROWS)
  const wrongEp = await runIntake({ podcastDir: root, parentId: PARENT, verifyBaseline: okVerifier,
    client: fakeClient({ pages: [childPage('idx', '待審清單'), childPage('r1', KEY)],
      blocks: { idx: indexBlocks(), r1: [code(review({ index_projection_sha256: indexSha(then, DEFAULT_ROWS) }))] } }) })
  assert.equal(wrongEp.results[0].outcome, 'expect_mismatch', '現行清單說 EP60，但審稿當下那一版說 EP61')
  const oldRows = [{ ...DEFAULT_ROWS[0], projection_sha256: 'd'.repeat(64) }]
  archive(root, undefined, oldRows)
  const inconsistent = await runIntake({ podcastDir: root, parentId: PARENT, verifyBaseline: okVerifier,
    client: fakeClient({ pages: [childPage('idx', '待審清單'), childPage('r2', KEY)],
      blocks: { idx: indexBlocks(), r2: [code(review({ index_projection_sha256: indexSha(undefined, oldRows) }))] } }) })
  assert.equal(inconsistent.results[0].outcome, 'row_mismatch', '審稿頁宣告的 projection 不在它引用的那一版裡')
})

test('存檔壞掉或被竄改：index_archive_invalid，只回報、不入帳', async (t) => {
  const root = fixture(t)
  const then = [{ air_date: '2026-10-02(Fri)', EP: 'EP60' }, { air_date: '2026-10-07(Wed)', EP: 'EP61' }]
  const sha = indexSha(then, DEFAULT_ROWS)
  const file = path.join(root, INDEX_ARCHIVE_REL, `${sha}.json`)
  const run = () => runIntake({ podcastDir: root, parentId: PARENT, verifyBaseline: okVerifier, write: true,
    client: fakeClient({ pages: [childPage('idx', '待審清單'), childPage('r1', KEY)],
      blocks: { idx: indexBlocks(), r1: [code(review({ index_projection_sha256: sha }))] } }) })
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, '{broken')
  const broken = await run()
  archiveIndexProjection(path.join(root, 'tmp-good'), [`projection_sha256=${sha}`, ...indexBody(then, DEFAULT_ROWS)])
  const good = JSON.parse(fs.readFileSync(path.join(root, 'tmp-good', INDEX_ARCHIVE_REL, `${sha}.json`), 'utf8'))
  // 能正常解析、但內容被動過（EP61 改成 EP62）：只有「頁首必須等於內容雜湊」擋得住。
  fs.writeFileSync(file, JSON.stringify({ ...good, lines: good.lines.map(line => line.replace('"EP61"', '"EP62"')) }))
  const tampered = await run()
  assert.deepEqual([broken.results[0].outcome, broken.results[0].retry, tampered.results[0].outcome],
    ['index_archive_invalid', true, 'index_archive_invalid'])
  assert.equal(fs.existsSync(path.join(root, LEDGER_REL)), false, '只回報，不入帳')
})

test('存檔檔名與內容版本不符（X.json 裝的是合法的 Y 版）：index_archive_invalid，不拿 Y 冒充 X', async (t) => {
  const root = fixture(t)
  const y = [{ air_date: '2026-10-02(Fri)', EP: 'EP60' }, { air_date: '2026-10-07(Wed)', EP: 'EP61' }]
  const created = archive(root, y, DEFAULT_ROWS)
  const x = 'a1'.repeat(32)
  fs.copyFileSync(created.file, path.join(root, INDEX_ARCHIVE_REL, `${x}.json`))
  const result = await runIntake({ podcastDir: root, parentId: PARENT, verifyBaseline: okVerifier,
    client: fakeClient({ pages: [childPage('idx', '待審清單'), childPage('r1', KEY)],
      blocks: { idx: indexBlocks(), r1: [code(review({ index_projection_sha256: x }))] } }) })
  assert.deepEqual([result.results[0].outcome, result.results[0].error], ['index_archive_invalid', 'INDEX_ARCHIVE_INVALID'])
})

test('存檔 metadata 被改仍須判 index_archive_invalid，不收審稿', async (t) => {
  const root = fixture(t)
  const then = [{ air_date: '2026-10-02(Fri)', EP: 'EP60' }, { air_date: '2026-10-07(Wed)', EP: 'EP61' }]
  const created = archive(root, then, DEFAULT_ROWS)
  const original = JSON.parse(fs.readFileSync(created.file, 'utf8'))
  const outcomes = []
  for (const changed of [{ ...original, schema: 'other/1' }, { ...original, sha256: 'f'.repeat(64) }]) {
    fs.rmSync(path.join(root, LEDGER_REL), { force: true })
    fs.writeFileSync(created.file, JSON.stringify(changed))
    const result = await runIntake({ podcastDir: root, parentId: PARENT, verifyBaseline: okVerifier, write: true,
      client: fakeClient({ pages: [childPage('idx', '待審清單'), childPage('r1', KEY)],
        blocks: { idx: indexBlocks(), r1: [code(review({ index_projection_sha256: created.sha256 }))] } }) })
    outcomes.push(result.results[0].outcome)
  }
  assert.deepEqual(outcomes, ['index_archive_invalid', 'index_archive_invalid'])
  assert.equal(fs.existsSync(path.join(root, LEDGER_REL)), false, '損壞存檔不得入帳')
})

test('存檔 bytes 被換成解碼後相同的無效 UTF-8、或重新排版：index_archive_invalid，不收審稿', async (t) => {
  const root = fixture(t)
  const then = [{ air_date: '2026-10-02(Fri)', EP: 'EP60' }, { air_date: '2026-10-07(Wed)', EP: 'EP61' }]
  // selection_rule 是自由文字（readIndexLines 不解析它），放一個合法的 U+FFFD：寬鬆解碼後整份仍是標準寫法，只有 bytes 不同。
  const body = ['selection_rule | 規則�', ...indexBody(then, DEFAULT_ROWS).slice(1)]
  const digest = crypto.createHash('sha256').update(JSON.stringify(body)).digest('hex')
  const created = archiveIndexProjection(root, [`projection_sha256=${digest}`, ...body])
  const good = fs.readFileSync(created.file)
  const ledger = path.join(root, LEDGER_REL)
  const run = () => { fs.rmSync(ledger, { force: true }); return runIntake({ podcastDir: root, parentId: PARENT, verifyBaseline: okVerifier, write: true,
    client: fakeClient({ pages: [childPage('idx', '待審清單'), childPage('r1', KEY)],
      blocks: { idx: indexBlocks(), r1: [code(review({ index_projection_sha256: digest }))] } }) }) }
  assert.equal((await run()).results[0].outcome, 'ingested', 'bytes 正確時照收：這份存檔本身是有效的一版')
  const at = good.indexOf(Buffer.from([0xef, 0xbf, 0xbd]))
  assert.ok(at > 0)
  const lossy = Buffer.concat([good.subarray(0, at), Buffer.from([0xff]), good.subarray(at + 3)])
  assert.equal(lossy.toString('utf8'), good.toString('utf8'), '寬鬆解碼後字串相同')
  for (const bytes of [lossy, Buffer.from(JSON.stringify(JSON.parse(good.toString('utf8'))))]) {
    fs.writeFileSync(created.file, bytes)
    const result = await run()
    assert.deepEqual([result.results[0].outcome, fs.existsSync(ledger)], ['index_archive_invalid', false])
  }
  fs.writeFileSync(created.file, good)
  assert.equal((await run()).results[0].outcome, 'ingested', '原 bytes 還原後照收')
})

test('存檔不在：index_version_unknown 只回報、不入帳；存檔補回後下一次 intake 重判並入帳', async (t) => {
  const root = fixture(t)
  const then = [{ air_date: '2026-10-02(Fri)', EP: 'EP60' }, { air_date: '2026-10-07(Wed)', EP: 'EP61' }]
  const run = () => runIntake({ podcastDir: root, parentId: PARENT, verifyBaseline: okVerifier, write: true,
    client: fakeClient({ pages: [childPage('idx', '待審清單'), childPage('r1', KEY)],
      blocks: { idx: indexBlocks(), r1: [code(review({ index_projection_sha256: indexSha(then, DEFAULT_ROWS) }))] } }) })
  const missing = await run()
  assert.deepEqual([missing.results[0].outcome, missing.results[0].retry, missing.written], ['index_version_unknown', true, 0])
  assert.equal(fs.existsSync(path.join(root, LEDGER_REL)), false, '環境問題不入帳，否則存檔補回後也永遠不會重判')
  archive(root, then, DEFAULT_ROWS)
  const restored = await run()
  assert.deepEqual([restored.results[0].outcome, restored.status], ['ingested', 'OK'])
  assert.equal(readLedger(path.join(root, LEDGER_REL)).filter(row => row.kind === 'review').length, 1)
})
