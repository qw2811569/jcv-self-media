import assert from 'node:assert/strict'
import test from 'node:test'

import {
  classifySuggestions, codePointLength, extractReviewJson, normalizeForMatch,
  quoteFoundInParagraphs, ReviewPageError, validateReview,
} from './cowork-review-contract.mjs'

const SHA = 'a'.repeat(64)
const PAGE = '2f241c31-5276-80b9-aacb-dec0a438b0a8'

function suggestion(index, overrides = {}) {
  return {
    id: `S${index}`, type: '口吻', quote: '今天這檔真的漲翻了', suggestion: '改成「今天這檔漲很多」',
    reason: '準則 §2 口語但不浮誇', confidence: '中', ...overrides,
  }
}

function review(overrides = {}) {
  const base = {
    schema: 'cowork-review/1', key: `EP60｜${PAGE}｜${SHA.slice(0, 12)}｜${'b'.repeat(12)}`,
    review_status: 'ok_n', source_freshness: 'fresh', criteria_freshness: 'match',
    episode: 'ep60', air_date: '2026-10-02', page_id: PAGE, page_last_edited_time: '2026-10-02T09:00:00.000Z',
    projection_sha256: SHA, criteria_sha256_expected: 'b'.repeat(64), criteria_sha256_seen: 'b'.repeat(64),
    readback_at: '2026-10-02T09:00:00.000Z', run_at_taipei: '2026-10-03 09:31', suggestions: [suggestion(1)],
    index_projection_sha256: 'c'.repeat(64), index_read_at: '2026-10-03T01:31:00.000Z',
    observations: [], notes: '',
  }
  return { ...base, ...overrides }
}

const codeBlock = (text, language = 'json') => ({ type: 'code', code: { language, rich_text: [{ plain_text: text }] } })

function expectUnparseable(fn, pattern) {
  assert.throws(fn, (error) => error instanceof ReviewPageError && error.code === 'REVIEW_PAGE_UNPARSEABLE' && pattern.test(error.message))
}

test('normalizeForMatch：NFC、各種空白壓成一個半形空白、去頭尾；不折大小寫與全半形標點', () => {
  assert.equal(normalizeForMatch('\u3000 漲\t翻\n\r了 '), '漲 翻 了')
  assert.equal(normalizeForMatch('e\u0301'), '\u00e9')
  assert.equal(normalizeForMatch('ＡＢ，'), 'ＡＢ，')
  assert.equal(normalizeForMatch('Ab'), 'Ab')
})

test('codePointLength 以 code point 計數', () => {
  assert.equal(codePointLength('漲翻了😀'), 4)
  assert.equal('漲翻了😀'.length, 5)
})

test('quoteFoundInParagraphs：空白只壓縮不刪除——原稿有全形空白而引句沒有，判找不到（R13 C4 口徑）', () => {
  assert.equal(quoteFoundInParagraphs('今天這檔真的漲翻了', ['今天這檔真的\u3000漲翻了']), false)
  assert.equal(quoteFoundInParagraphs('今天這檔真的 漲翻了', ['今天這檔真的\u3000漲翻了']), true)
})

test('quoteFoundInParagraphs：單段連續子字串才算；不跨段；多段命中算找到；空片段不算', () => {
  const paragraphs = ['今天這檔真的\n漲翻了', '另一段也講今天這檔真的 漲翻了', '跨段前半', '後半']
  assert.equal(quoteFoundInParagraphs('今天這檔真的 漲翻了', paragraphs), true)
  assert.equal(quoteFoundInParagraphs('前半跨段後半', paragraphs), false)
  assert.equal(quoteFoundInParagraphs('跨段前半後半', paragraphs), false, '不得先串接段落')
  assert.equal(quoteFoundInParagraphs('   ', paragraphs), false)
})

test('extractReviewJson：第一個區塊必須是 json code block 且可解析', () => {
  expectUnparseable(() => extractReviewJson([]), /不是 code block/u)
  expectUnparseable(() => extractReviewJson([{ type: 'paragraph' }, codeBlock('{}')]), /不是 code block/u)
  expectUnparseable(() => extractReviewJson([codeBlock('{}', 'javascript')]), /不是 json/u)
  expectUnparseable(() => extractReviewJson([codeBlock('{not json')]), /json 解析失敗/u)
  const split = { type: 'code', code: { language: 'JSON', rich_text: [{ plain_text: '{"a":' }, { text: { content: '1}' } }] } }
  assert.deepEqual(extractReviewJson([split]), { a: 1 })
})

test('hostile：json code block 是陣列時，解析後仍須拒收整頁', () => {
  const parsed = extractReviewJson([codeBlock(JSON.stringify([review()]))])
  expectUnparseable(() => validateReview(parsed), /JSON 不是物件/u)
})

test('validateReview：合法的 ok_n、ok_0、no_episode 都通過', () => {
  assert.equal(validateReview(review()).review_status, 'ok_n')
  assert.equal(validateReview(review({ review_status: 'ok_0', suggestions: [] })).review_status, 'ok_0')
  const noEpisode = { schema: 'cowork-review/1', key: 'no_episode｜2026-10-02', review_status: 'no_episode',
    source_freshness: 'n/a', criteria_freshness: 'n/a', index_projection_sha256: 'c'.repeat(64), index_read_at: '2026-10-03T01:31:00.000Z', air_date: '2026-10-02', run_at_taipei: '2026-10-03 09:31',
    suggestions: [], observations: [], notes: '目標日沒有 expect 行' }
  assert.equal(validateReview(noEpisode, { title: 'no_episode｜2026-10-02' }).review_status, 'no_episode')
})

test('validateReview：跨欄位不變量違反一律 REVIEW_PAGE_UNPARSEABLE', () => {
  const cases = [
    [review({ schema: 'cowork-review/2' }), /schema/u],
    [review({ review_status: 'ok' }), /review_status 不合法/u],
    [review({ review_status: 'no_episode', source_freshness: 'fresh', criteria_freshness: 'n/a', suggestions: [] }), /n\/a/u],
    [review({ review_status: 'no_episode', source_freshness: 'n/a', criteria_freshness: 'n/a' }), /零建議/u],
    [review({ review_status: 'ok_0' }), /ok_0 必須零建議/u],
    [review({ suggestions: [] }), /1–12 則/u],
    [review({ suggestions: Array.from({ length: 13 }, (_, i) => suggestion(i + 1)) }), /1–12 則/u],
    [review({ source_freshness: 'n/a' }), /source_freshness 不合法/u],
    [review({ criteria_freshness: 'n/a' }), /criteria_freshness 不合法/u],
    [review({ suggestions: [suggestion(1), suggestion(3)] }), /S2/u],
    [review({ suggestions: [suggestion(1, { type: '數字' })] }), /type 不合法/u],
    [review({ suggestions: [suggestion(1, { confidence: '很高' })] }), /confidence 不合法/u],
    [review({ suggestions: [suggestion(1, { quote: ' 漲\u3000了 ' })] }), /少於 4 字/u],
    [review({ suggestions: [suggestion(1, { quote: '漲'.repeat(61) })] }), /超過 60 字/u],
    [review({ suggestions: [suggestion(1, { quote: '漲翻😀' })] }), /少於 4 字/u],
    [review({ suggestions: [suggestion(1, { reason: '' })] }), /reason 必須是非空字串/u],
    [review({ projection_sha256: 'x'.repeat(64) }), /64 位 hex/u],
    [review({ key: `EP61｜${PAGE}｜${SHA.slice(0, 12)}｜b` }), /key 與/u],
  ]
  for (const [value, pattern] of cases) expectUnparseable(() => validateReview(value), pattern)
  expectUnparseable(() => validateReview(review(), { title: '別的標題' }), /標題與 key 不一致/u)
})

test('hostile：重複的 suggestion id 與小寫 ep key 都拒收', () => {
  expectUnparseable(() => validateReview(review({ suggestions: [suggestion(1), suggestion(1)] })), /S2/u)
  const lowercaseKey = `ep60｜${PAGE}｜${SHA.slice(0, 12)}｜${'b'.repeat(12)}`
  expectUnparseable(() => validateReview(review({ key: lowercaseKey }), { title: lowercaseKey }), /key 與/u)
})

test('hostile：引句 4–60 字以 Unicode code point 計，邊界可接受', () => {
  assert.equal(validateReview(review({ suggestions: [suggestion(1, { quote: '😀'.repeat(4) })] })).review_status, 'ok_n')
  assert.equal(validateReview(review({ suggestions: [suggestion(1, { quote: '😀'.repeat(60) })] })).review_status, 'ok_n')
  expectUnparseable(() => validateReview(review({ suggestions: [suggestion(1, { quote: '😀'.repeat(61) })] })), /超過 60 字/u)
})

test('hostile：no_episode 缺第 8 步必要欄位時拒收', () => {
  const missingAirDate = { schema: 'cowork-review/1', key: 'no_episode｜2026-10-02', review_status: 'no_episode',
    source_freshness: 'n/a', criteria_freshness: 'n/a', index_projection_sha256: 'c'.repeat(64), index_read_at: '2026-10-03T01:31:00.000Z', suggestions: [] }
  expectUnparseable(() => validateReview(missingAirDate, { title: missingAirDate.key }), /air_date/u)
})

test('hostile：key 的準則 hash 前綴必須等於 criteria_sha256_expected', () => {
  const wrongCriteriaKey = `EP60｜${PAGE}｜${SHA.slice(0, 12)}｜${'c'.repeat(12)}`
  expectUnparseable(() => validateReview(review({ key: wrongCriteriaKey }), { title: wrongCriteriaKey }), /key/u)
})

test('hostile：freshness 必須符合頁面最後編輯時間與 readback_at', () => {
  const editedAfterReadback = review({ page_last_edited_time: '2026-10-02T10:00:00.000Z', source_freshness: 'fresh' })
  expectUnparseable(() => validateReview(editedAfterReadback), /source_freshness/u)
})

test('classifySuggestions：優先序 not_applicable_stale ＞ provisional ＞ new，旗標照實標', () => {
  const paragraphs = ['開場先講：今天這檔真的漲翻了，大家冷靜']
  const items = [suggestion(1), suggestion(2, { quote: '原稿裡沒有這句話' })]
  assert.deepEqual(classifySuggestions(review({ suggestions: items }), { paragraphs }),
    [{ id: 'S1', state: 'new', flags: [] }, { id: 'S2', state: 'new', flags: [] }])
  assert.deepEqual(classifySuggestions(review({ suggestions: items, source_freshness: 'source_stale' }), { paragraphs }),
    [{ id: 'S1', state: 'new', flags: ['source_stale'] }, { id: 'S2', state: 'not_applicable_stale', flags: ['source_stale'] }])
  assert.deepEqual(classifySuggestions(review({ suggestions: items, criteria_freshness: 'criteria_stale' }), { paragraphs }),
    [{ id: 'S1', state: 'provisional', flags: ['criteria_stale'] }, { id: 'S2', state: 'provisional', flags: ['criteria_stale'] }])
  assert.deepEqual(
    classifySuggestions(review({ suggestions: items, source_freshness: 'source_stale', criteria_freshness: 'criteria_stale' }), { paragraphs }),
    [{ id: 'S1', state: 'provisional', flags: ['source_stale', 'criteria_stale'] }, { id: 'S2', state: 'not_applicable_stale', flags: ['source_stale'] }])
})

test('classifySuggestions：source_stale 卻拿不到最新段落 → BASELINE_UNAVAILABLE；no_episode → 空', () => {
  assert.throws(() => classifySuggestions(review({ source_freshness: 'source_stale' })),
    (error) => error instanceof ReviewPageError && error.code === 'BASELINE_UNAVAILABLE')
  assert.deepEqual(classifySuggestions({ review_status: 'no_episode', suggestions: [] }), [])
})

test('hostile：source_stale 的引句跨兩段時不得視為找到', () => {
  const item = suggestion(1, { quote: '跨段前半後半' })
  assert.deepEqual(classifySuggestions(review({ source_freshness: 'source_stale', suggestions: [item] }),
    { paragraphs: ['跨段前半', '後半'] }),
  [{ id: 'S1', state: 'not_applicable_stale', flags: ['source_stale'] }])
})

test('hostile：source_stale 的最新段落是空陣列時拒絕當作有效 baseline', () => {
  assert.throws(() => classifySuggestions(review({ source_freshness: 'source_stale' }), { paragraphs: [] }),
    (error) => error instanceof ReviewPageError && error.code === 'BASELINE_UNAVAILABLE')
})

test('v2.3 契約補強：no_episode 最小 schema、key 四段、freshness 推導、notes／observations 都有反例', () => {
  const noEpisode = { schema: 'cowork-review/1', key: 'no_episode｜2026-10-02', review_status: 'no_episode',
    source_freshness: 'n/a', criteria_freshness: 'n/a', index_projection_sha256: 'c'.repeat(64), index_read_at: '2026-10-03T01:31:00.000Z', air_date: '2026-10-02', run_at_taipei: '2026-10-03 09:31',
    suggestions: [], observations: [], notes: '' }
  expectUnparseable(() => validateReview({ ...noEpisode, episode: 'ep60' }), /episode 必須缺席或 null/u)
  expectUnparseable(() => validateReview({ ...noEpisode, key: 'no_episode｜2026-10-03' }), /key 必須等於/u)
  expectUnparseable(() => validateReview({ ...noEpisode, observations: 'x' }), /observations 必須是陣列/u)
  expectUnparseable(() => validateReview(review({ criteria_sha256_seen: 'c'.repeat(64) })), /criteria_freshness 應為 criteria_stale/u)
  expectUnparseable(() => validateReview(review({ criteria_sha256_seen: null, criteria_freshness: 'criteria_stale', notes: '' })), /notes 必須寫明原因/u)
  assert.equal(validateReview(review({ criteria_sha256_seen: null, criteria_freshness: 'criteria_stale', notes: '準則頁讀不到' })).criteria_freshness, 'criteria_stale')
  expectUnparseable(() => validateReview(review({ page_id: 'not-a-uuid' })), /page_id/u)
  expectUnparseable(() => validateReview(review({ episode: 'EP60' })), /小寫 ep/u)
  expectUnparseable(() => validateReview(review({ page_last_edited_time: 'yesterday' })), /page_last_edited_time/u)
  const stale = review({ page_last_edited_time: '2026-10-02T10:00:00.000Z', source_freshness: 'source_stale' })
  assert.equal(validateReview(stale).source_freshness, 'source_stale')
})

test('hostile：no_episode 的 notes 必須指出無法選列的原因', () => {
  const noEpisode = { schema: 'cowork-review/1', key: 'no_episode｜2026-10-02', review_status: 'no_episode',
    source_freshness: 'n/a', criteria_freshness: 'n/a', index_projection_sha256: 'c'.repeat(64), index_read_at: '2026-10-03T01:31:00.000Z', air_date: '2026-10-02', run_at_taipei: '2026-10-03 09:31',
    suggestions: [], observations: [], notes: '' }
  expectUnparseable(() => validateReview(noEpisode), /notes/u)
})

test('hostile：日曆不存在的 air_date 不得通過 YYYY-MM-DD 檢查', () => {
  const noEpisode = { schema: 'cowork-review/1', key: 'no_episode｜2026-02-30', review_status: 'no_episode',
    source_freshness: 'n/a', criteria_freshness: 'n/a', index_projection_sha256: 'c'.repeat(64), index_read_at: '2026-10-03T01:31:00.000Z', air_date: '2026-02-30', run_at_taipei: '2026-03-01 09:31',
    suggestions: [], observations: [], notes: '目標日沒有 expect 行' }
  expectUnparseable(() => validateReview(noEpisode), /air_date/u)
})

test('hostile：run_at_taipei 不能以任意字串冒充執行時間', () => {
  expectUnparseable(() => validateReview(review({ run_at_taipei: 'tomorrow' })), /run_at_taipei/u)
})

test('hostile：Notion 時間欄位必須是完整時間，不能只給日期', () => {
  expectUnparseable(() => validateReview(review({ page_last_edited_time: '2026-10-02', readback_at: '2026-10-02' })), /page_last_edited_time|readback_at/u)
})

test('hostile：一般頁的 air_date 必須能對上本次目標日', () => {
  expectUnparseable(() => validateReview(review({ air_date: '2026-10-03' }), { title: review().key, targetAirDate: '2026-10-02' }), /air_date/u)
})

test('targetAirDate：一般頁與 no_episode 都要等於目標日；給對就通過', () => {
  assert.equal(validateReview(review(), { title: review().key, targetAirDate: '2026-10-02' }).review_status, 'ok_n')
  const noEpisode = { schema: 'cowork-review/1', key: 'no_episode｜2026-10-02', review_status: 'no_episode',
    source_freshness: 'n/a', criteria_freshness: 'n/a', index_projection_sha256: 'c'.repeat(64), index_read_at: '2026-10-03T01:31:00.000Z', air_date: '2026-10-02', run_at_taipei: '2026-10-03 09:31',
    suggestions: [], observations: [], notes: '目標日沒有 expect 行' }
  expectUnparseable(() => validateReview(noEpisode, { targetAirDate: '2026-10-03' }), /目標日/u)
  assert.equal(validateReview(review({ run_at_taipei: '2026-10-03 09:31:07' })).review_status, 'ok_n')
  expectUnparseable(() => validateReview(review({ run_at_taipei: '2026-10-03 24:01' })), /run_at_taipei/u)
})

test('hostile：air_date 與台北執行時間要按閏年及實際日曆日判定', () => {
  assert.equal(validateReview(review({ air_date: '2024-02-29', run_at_taipei: '2024-02-29 23:59:59' }),
    { targetAirDate: '2024-02-29' }).air_date, '2024-02-29')
  for (const airDate of ['2026-02-29', '2026-04-31', '2026-13-01']) {
    expectUnparseable(() => validateReview(review({ air_date: airDate }), { targetAirDate: airDate }), /air_date/u)
  }
  for (const stamp of ['2026-02-29 09:31', '2026-04-31 09:31', '2026-10-03 24:00',
    '2026-10-03 09:60', '2026-10-03 09:31:60']) {
    expectUnparseable(() => validateReview(review({ run_at_taipei: stamp })), /run_at_taipei/u)
  }
})

test('hostile：完整 ISO 時間需有時區、合法日期與合法時分秒', () => {
  assert.equal(validateReview(review({ page_last_edited_time: '2026-10-02T17:00:00+08:00' })).source_freshness, 'fresh')
  for (const instant of ['2026-10-02T09:00:00', '2026-02-30T09:00:00Z', '2026-10-02T24:00:00Z',
    '2026-10-02T09:60:00Z', '2026-10-02T09:00:60Z', '2026-10-02T09:00:00+24:00']) {
    expectUnparseable(() => validateReview(review({ page_last_edited_time: instant })), /page_last_edited_time/u)
  }
})

test('hostile：允許奈秒精度的 ISO 時間時，freshness 不得把同毫秒的先後判成相等', () => {
  const laterEdit = review({
    page_last_edited_time: '2026-10-02T09:00:00.000000002Z',
    readback_at: '2026-10-02T09:00:00.000000001Z',
    source_freshness: 'fresh',
  })
  expectUnparseable(() => validateReview(laterEdit), /source_freshness/u)
})

test('hostile：小數秒比較保留方向、跨毫秒進位與時區等值', () => {
  const cases = [
    ['2026-10-02T09:00:00.000000002Z', '2026-10-02T09:00:00.000000001Z', 'source_stale'],
    ['2026-10-02T09:00:00.000000001Z', '2026-10-02T09:00:00.000000002Z', 'fresh'],
    ['2026-10-02T09:00:00.001000000Z', '2026-10-02T09:00:00.000999999Z', 'source_stale'],
    ['2026-10-02T09:00:00.01Z', '2026-10-02T09:00:00.009999999Z', 'source_stale'],
    ['2026-10-02T17:00:00.000000001+08:00', '2026-10-02T09:00:00.000000001Z', 'fresh'],
  ]
  for (const [edited, readback, expected] of cases) {
    const input = review({ page_last_edited_time: edited, readback_at: readback, source_freshness: expected })
    assert.equal(validateReview(input).source_freshness, expected, `${edited} / ${readback}`)
    expectUnparseable(() => validateReview({ ...input, source_freshness: expected === 'fresh' ? 'source_stale' : 'fresh' }), /source_freshness/u)
  }
})

test('index 版本：兩種頁都必須帶審稿當下的 index_projection_sha256 與完整 index_read_at', () => {
  const noIndex = review(); delete noIndex.index_projection_sha256
  expectUnparseable(() => validateReview(noIndex), /index_projection_sha256/u)
  expectUnparseable(() => validateReview(review({ index_read_at: '2026-10-03' })), /index_read_at/u)
  const ne = { schema: 'cowork-review/1', key: 'no_episode｜2026-10-02', review_status: 'no_episode', source_freshness: 'n/a',
    criteria_freshness: 'n/a', air_date: '2026-10-02', run_at_taipei: '2026-10-03 09:31', suggestions: [], observations: [],
    notes: '目標日沒有 row', index_read_at: '2026-10-03T01:31:00.000Z' }
  expectUnparseable(() => validateReview(ne), /index_projection_sha256/u)
})
