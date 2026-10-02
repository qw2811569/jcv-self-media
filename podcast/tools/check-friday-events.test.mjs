import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { checkFridayEvents, inspectFridayEventDocuments, inspectFridayOutlookBlock } from './check-friday-events.mjs'
import { loadEpisodeContract } from './lib/episode-contract.mjs'

const PRIOR_IDS = [
  'nvidia-fy27q2-preview',
  'us-july-pce-q2-gdp-preview',
  'jackson-hole-2026-preview',
  'tw-ex-dividend-adjustment-preview',
]

const VIEWPOINT_FIELDS = [
  'prior_view', 'observed_result', 'taiwan_market_implication', 'updated_view',
]

const LEGACY_EVENT_DATES = Object.freeze({
  'nvidia-fy27q2-preview': { local_date: '2026-08-27', local_date_end: null },
  'us-july-pce-q2-gdp-preview': { local_date: '2026-08-26', local_date_end: null },
  'jackson-hole-2026-preview': { local_date: '2026-08-27', local_date_end: '2026-08-29' },
  'tw-ex-dividend-adjustment-preview': { local_date: '2026-08-27', local_date_end: '2026-08-28' },
})

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`)
}

function sha(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}

function sources() {
  return [
    { kind: 'official', title: '官方結果', url: 'https://official.example/result', as_of: '2026-08-28' },
    { kind: 'news', title: '第二源交叉核對', url: 'https://news.example/report', as_of: '2026-08-28' },
  ]
}

function reviewEvent(eventId) {
  const stance = eventId === 'jackson-hole-2026-preview' ? '待公布' : '維持'
  return {
    event_id: eventId,
    source_event_id: eventId,
    outcome: eventId === 'jackson-hole-2026-preview' ? '延後' : '兌現',
    stance,
    linked_call_id: null,
    date: LEGACY_EVENT_DATES[eventId].local_date,
    prior_view: `${eventId} 原條件是營收年增超過兩成才維持原排序。`,
    observed_result: `${eventId} 官方公布營收年增三成，已跨過原門檻。`,
    taiwan_market_implication: `${eventId} 台股測試供應商單週上漲八趴，資金排序往前一位。`,
    updated_view: stance === '待公布'
      ? `${eventId} 這題還沒開完，下一關等正式結果公布再判斷。`
      : `${eventId} 這題先不改答案，下一關看供應商下個月營收是否續增。`,
    source: sources(),
    checkpoint: eventId === 'jackson-hole-2026-preview' ? '2026-08-29' : '2026-08-28',
    broadcast: true,
  }
}

function viewpointCopy(event) {
  return VIEWPOINT_FIELDS.map((field) => event[field]).join('\n')
}

function makeFixture(t) {
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'friday-events-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  fs.mkdirSync(path.join(podcastDir, 'tools'))
  fs.copyFileSync(path.join(import.meta.dirname, 'episode-types.json'), path.join(podcastDir, 'tools', 'episode-types.json'))
  writeJson(path.join(podcastDir, 'episode-registry.json'), {
    schema_version: 1,
    active_episode: 'ep50',
    episodes: {
      ep48: { episode: 48, air_date: '2026-08-21', weekday: 'fri', slot_type: 'fri', previous_published_episode: 'ep47', status: 'published', exception: null },
      ep49: { episode: 49, air_date: '2026-08-26', weekday: 'wed', slot_type: 'wed', previous_published_episode: 'ep48', status: 'published', exception: null },
      ep50: { episode: 50, air_date: '2026-08-28', weekday: 'fri', slot_type: 'fri', previous_published_episode: 'ep49', status: 'in_production', exception: null },
    },
  })
  const priorFile = path.join(podcastDir, 'ep48', '每週台股大小事', 'calendar.json')
  writeJson(priorFile, {
    schema_version: 'weekly-taiwan-watch-calendar/v2',
    episode: 'EP48',
    window: { start: '2026-08-19', end: '2026-08-29' },
    events: PRIOR_IDS.map((eventId) => ({ event_id: eventId, ...LEGACY_EVENT_DATES[eventId] })),
  })
  const episodeDir = path.join(podcastDir, 'ep50')
  const review = {
    schema_version: 'friday-event-review/v3',
    episode: 'ep50',
    air_date: '2026-08-28',
    status: 'recording_ready',
    legacy_stance_basis: 'reconstructed_from_published_episode',
    source_register: {
      path: 'ep48/每週台股大小事/calendar.json',
      sha256: sha(priorFile),
    },
    events: PRIOR_IDS.map(reviewEvent),
  }
  const forward = {
    schema_version: 'friday-event-forward/v1',
    episode: 'ep50',
    air_date: '2026-08-28',
    status: 'recording_ready',
    events: [{
      event_id: 'next-week-test-event',
      stance: '這件事若超過市場預期，資金才會往下一層受惠者移動。',
      linked_call_id: 'call-next-week-test',
      date: '2026-08-31',
      source: sources(),
      checkpoint: '2026-08-31',
      broadcast: true,
    }],
  }
  writeJson(path.join(episodeDir, 'event-review-verdicts.json'), review)
  writeJson(path.join(episodeDir, 'event-forward-register.json'), forward)
  const reviewCopy = review.events
    .map((event) => `<!-- event-review:${event.event_id} -->\n${viewpointCopy(event)}`)
    .join('\n')
  fs.writeFileSync(path.join(episodeDir, 'draft.md'), `# 第一段｜大盤週報\n市場劇本。\n# 第二段｜開獎\n${reviewCopy}\n<!-- event-forward:next-week-test-event -->\n下週事件的事前立場、驗證點與反證條件。\n# 第三段｜持倉\n持倉。\n`)
  return { podcastDir, episodeDir, priorFile, review, forward }
}

function rewritePrior(fx, mutate) {
  const prior = JSON.parse(fs.readFileSync(fx.priorFile, 'utf8'))
  mutate(prior)
  writeJson(fx.priorFile, prior)
  fx.review.source_register.sha256 = sha(fx.priorFile)
  writeJson(path.join(fx.episodeDir, 'event-review-verdicts.json'), fx.review)
}

function rewriteDraft(fx, mutate) {
  const draftFile = path.join(fx.episodeDir, 'draft.md')
  fs.writeFileSync(draftFile, mutate(fs.readFileSync(draftFile, 'utf8')))
}

function makeNextFridayFixture(t) {
  const fx = makeFixture(t)
  const registryFile = path.join(fx.podcastDir, 'episode-registry.json')
  const registry = JSON.parse(fs.readFileSync(registryFile, 'utf8'))
  registry.active_episode = 'ep52'
  registry.episodes.ep50.status = 'published'
  registry.episodes.ep51 = {
    episode: 51,
    air_date: '2026-09-02',
    weekday: 'wed',
    slot_type: 'wed',
    previous_published_episode: 'ep50',
    status: 'published',
    exception: null,
  }
  registry.episodes.ep52 = {
    episode: 52,
    air_date: '2026-09-04',
    weekday: 'fri',
    slot_type: 'fri',
    previous_published_episode: 'ep51',
    status: 'in_production',
    exception: null,
  }
  writeJson(registryFile, registry)
  const sourceFile = path.join(fx.episodeDir, 'event-forward-register.json')
  const episodeDir = path.join(fx.podcastDir, 'ep52')
  const eventId = fx.forward.events[0].event_id
  const currentSources = [
    { kind: 'official', title: '官方結果', url: 'https://official.example/result', as_of: '2026-09-04' },
    { kind: 'news', title: '第二源交叉核對', url: 'https://news.example/report', as_of: '2026-09-04' },
  ]
  writeJson(path.join(episodeDir, 'event-review-verdicts.json'), {
    schema_version: 'friday-event-review/v3',
    episode: 'ep52',
    air_date: '2026-09-04',
    status: 'recording_ready',
    source_register: { path: 'ep50/event-forward-register.json', sha256: sha(sourceFile) },
    events: [{
      event_id: eventId,
      source_event_id: eventId,
      outcome: '兌現',
      stance: '維持',
      linked_call_id: 'call-next-week-test',
      date: '2026-08-31',
      prior_view: fx.forward.events[0].stance,
      observed_result: '事件公布後，官方結果已經超過原先設定的市場門檻。',
      taiwan_market_implication: '台股資金因此往下一層受惠者移動，主角排序已改變。',
      updated_view: '這題先不改答案，下一個驗證點是受惠公司的營收表現能否續增。',
      source: currentSources,
      checkpoint: '2026-09-04',
      broadcast: true,
    }],
  })
  writeJson(path.join(episodeDir, 'event-forward-register.json'), {
    schema_version: 'friday-event-forward/v1',
    episode: 'ep52',
    air_date: '2026-09-04',
    status: 'recording_ready',
    events: [],
  })
  const reviewEventCopy = JSON.parse(
    fs.readFileSync(path.join(episodeDir, 'event-review-verdicts.json'), 'utf8'),
  ).events[0]
  fs.writeFileSync(path.join(episodeDir, 'draft.md'), `# 第一段｜大盤週報\n市場劇本。\n# 第二段｜開獎\n<!-- event-review:${eventId} -->\n${viewpointCopy(reviewEventCopy)}\n# 第三段｜持倉\n持倉。\n`)
  return { ...fx, episodeDir, sourceFile }
}

// 上週預告的事件排在本集之後（EP58 預告十月十日九月營收、EP60 十月二日錄音）：
// 只能登記延後／待公布，不能因為「review.date 沿用事件日」與「<= air_date」互斥而必定 BLOCK。
function makePendingNextFridayFixture(t, { outcome = '延後', stance = '待公布' } = {}) {
  const fx = makeNextFridayFixture(t)
  const forward = JSON.parse(fs.readFileSync(fx.sourceFile, 'utf8'))
  forward.events[0].date = '2026-09-10'
  forward.events[0].checkpoint = '2026-09-11'
  writeJson(fx.sourceFile, forward)
  const reviewFile = path.join(fx.episodeDir, 'event-review-verdicts.json')
  const review = JSON.parse(fs.readFileSync(reviewFile, 'utf8'))
  review.source_register.sha256 = sha(fx.sourceFile)
  Object.assign(review.events[0], {
    date: '2026-09-10',
    outcome,
    stance,
    checkpoint: '2026-09-11',
    observed_result: '官方營收要到九月十號才公布，錄音當下還沒有結果可以對。',
    updated_view: '這題還沒開完，九月十號營收出來再對原本設定的門檻。',
  })
  writeJson(reviewFile, review)
  const eventId = review.events[0].event_id
  fs.writeFileSync(path.join(fx.episodeDir, 'draft.md'), `# 第一段｜大盤週報\n市場劇本。\n# 第二段｜開獎\n<!-- event-review:${eventId} -->\n${viewpointCopy(review.events[0])}\n# 第三段｜持倉\n持倉。\n`)
  return fx
}

test('上週預告、事件日在本集之後：登記延後／待公布即可，不得必定 BLOCK', (t) => {
  const fx = makePendingNextFridayFixture(t)
  const result = checkFridayEvents({ episodeArg: 'ep52', podcastDir: fx.podcastDir })
  assert.equal(result.status, 'PASS', result.issues.join('\n'))
})

test('事件日還沒到卻宣稱已兌現，必須 BLOCK', (t) => {
  const fx = makePendingNextFridayFixture(t, { outcome: '兌現', stance: '維持' })
  const result = checkFridayEvents({ episodeArg: 'ep52', podcastDir: fx.podcastDir })
  assert.equal(result.status, 'BLOCKED')
  assert.match(result.issues.join('\n'), /還沒有結果；outcome 只能是「延後」/u)
})

test('事件日已過的 review 仍不得把 date 寫到 air_date 之後', (t) => {
  const fx = makeNextFridayFixture(t)
  const reviewFile = path.join(fx.episodeDir, 'event-review-verdicts.json')
  const review = JSON.parse(fs.readFileSync(reviewFile, 'utf8'))
  review.events[0].date = '2026-09-10'
  writeJson(reviewFile, review)
  const result = checkFridayEvents({ episodeArg: 'ep52', podcastDir: fx.podcastDir })
  assert.equal(result.status, 'BLOCKED')
  assert.match(result.issues.join('\n'), /date 必須是 <= 2026-09-04/u)
})

test('valid：EP50 exact 結算 EP48 四事件並凍結 0–3 件 forward', (t) => {
  const fx = makeFixture(t)
  const result = checkFridayEvents({ episodeArg: 'ep50', podcastDir: fx.podcastDir })
  assert.equal(result.status, 'PASS', result.issues.join('\n'))
})

test('EP60+ 下週展望錨點只驗第二段實際口播，不逼主持人用關鍵字', (t) => {
  const fx = makeFixture(t)
  const base = loadEpisodeContract({ podcastDir: fx.podcastDir, episodeArg: 'ep50' })
  const contract = { ...base, episode: 60, episodeArg: 'ep60' }
  const cash = '下個禮拜，沒有一條線贏，新錢先放著。最接近的是電源的嘉晶，它缺的是九月營收；十月九號以前營收有到五億，我再把它排回來。'
  const sectors = '接下來一週，新的錢我最先放載板，其次電源，散熱放最後。載板九月營收十月十號前守不住一百七十億，我就把它往後排。'
  const draft = body => `# 第一段｜大盤週報\n市場劇本。\n# 第二段｜開獎＋下週族群展望\n上週《下週族群風向》六檔結算，四對一錯；嘉澤那一格我撤回。\n${body}\n# 第三段｜持倉\n本週沒有新交易。\n`
  for (const prose of [cash, sectors]) {
    assert.deepEqual(inspectFridayOutlookBlock(draft(`<!-- friday-outlook -->\n${prose}`), contract), [], prose)
  }
  const bad = [
    ['missing', draft('下週族群排序見圖卡。')],
    ['heading-only', draft('')],
    ['first-segment', `# 第一段｜大盤週報\n<!-- friday-outlook -->\n${cash}\n# 第二段｜開獎\n上週結算。\n# 第三段｜持倉\n持倉。`],
    ['third-segment', draft('').replace('# 第三段｜持倉', `# 第三段｜持倉\n<!-- friday-outlook -->\n${cash}`)],
    ['code-fence', draft(`\`\`\`md\n<!-- friday-outlook -->\n\`\`\`\n${cash}`)],
    ['nested-comment', draft(`<!-- hidden\n<!-- friday-outlook -->\n-->\n${cash}`)],
    ['inline-marker', draft(`開獎結束。<!-- friday-outlook -->\n${cash}`)],
    ['duplicate', draft(`<!-- friday-outlook -->\n${cash}\n<!-- friday-outlook -->\n${sectors}`)],
    ['stub', draft('<!-- friday-outlook -->\n下週族群排序見圖卡。')],
    ['borrow-next-event', draft(`<!-- friday-outlook -->\n見圖卡。\n<!-- event-forward:next-week-test-event -->\n${cash}`)],
  ]
  for (const [label, source] of bad) {
    assert.notDeepEqual(inspectFridayOutlookBlock(source, contract), [], label)
  }
  assert.deepEqual(inspectFridayOutlookBlock(draft(''), { ...contract, episode: 59 }), [])
  assert.deepEqual(inspectFridayOutlookBlock(draft(''), { ...contract, slotType: 'wed' }), [])
})

test('共用驗證：draft=null 只驗內容給升格用；最終 checker 缺 draft.md 仍 BLOCK，不放寬', (t) => {
  const fx = makeFixture(t)
  const contract = loadEpisodeContract({ podcastDir: fx.podcastDir, episodeArg: 'ep50' })
  const contentOnly = inspectFridayEventDocuments({
    review: fx.review, forward: fx.forward, contract, podcastDir: fx.podcastDir, draft: null,
  })
  assert.deepEqual(contentOnly, [])
  // 內容錯誤在 draft=null 一樣抓得到（同一套規則）
  const broken = { ...fx.review, events: fx.review.events.map((event, index) => (index ? event : { ...event, outcome: '大概吧' })) }
  assert.match(
    inspectFridayEventDocuments({ review: broken, forward: fx.forward, contract, podcastDir: fx.podcastDir, draft: null }).join('\n'),
    /review\.events\[0\]\.outcome 不合法/u,
  )
  // 帶 draft 就必驗 marker：空 draft 全部 marker 缺
  const withEmptyDraft = inspectFridayEventDocuments({
    review: fx.review, forward: fx.forward, contract, podcastDir: fx.podcastDir, draft: '',
  })
  assert.ok(withEmptyDraft.some((issue) => /event-review:nvidia-fy27q2-preview -->，不得藏在/u.test(issue)))
  assert.throws(() => inspectFridayEventDocuments({ review: fx.review, forward: fx.forward, contract, podcastDir: fx.podcastDir, draft: undefined }), /draft 必須是 string 或 null/u)
  // 最終 checker 沒有 draft-optional 入口
  fs.rmSync(path.join(fx.episodeDir, 'draft.md'))
  const result = checkFridayEvents({ episodeArg: 'ep50', podcastDir: fx.podcastDir })
  assert.equal(result.status, 'BLOCKED')
  assert.match(result.issues.join('\n'), /缺 draft\.md，無法驗 event broadcast marker/u)
  assert.ok(result.issues.some((issue) => /event-review:nvidia-fy27q2-preview -->/u.test(issue)))
})

test('刪掉圖卡漏掉的第四事件必須 BLOCK', (t) => {
  const fx = makeFixture(t)
  fx.review.events = fx.review.events.slice(0, 3)
  writeJson(path.join(fx.episodeDir, 'event-review-verdicts.json'), fx.review)
  const result = checkFridayEvents({ episodeArg: 'ep50', podcastDir: fx.podcastDir })
  assert.equal(result.status, 'BLOCKED')
  assert.match(result.issues.join('\n'), /prior event roster 不相等/u)
  assert.match(result.issues.join('\n'), /tw-ex-dividend-adjustment-preview/u)
})

test('把 prior event 另取 review slug 必須 BLOCK', (t) => {
  const fx = makeFixture(t)
  fx.review.events[0].event_id = 'nvidia-review-result'
  writeJson(path.join(fx.episodeDir, 'event-review-verdicts.json'), fx.review)
  const result = checkFridayEvents({ episodeArg: 'ep50', podcastDir: fx.podcastDir })
  assert.match(result.issues.join('\n'), /不得另取 slug/u)
})

test('延後或待公布卻沒有 future checkpoint 必須 BLOCK', (t) => {
  const fx = makeFixture(t)
  fx.review.events[2].checkpoint = '2026-08-28'
  writeJson(path.join(fx.episodeDir, 'event-review-verdicts.json'), fx.review)
  const result = checkFridayEvents({ episodeArg: 'ep50', podcastDir: fx.podcastDir })
  assert.match(result.issues.join('\n'), /checkpoint 必須晚於/u)
})

test('draft 缺任一 review broadcast marker 必須 BLOCK', (t) => {
  const fx = makeFixture(t)
  const draftFile = path.join(fx.episodeDir, 'draft.md')
  fs.writeFileSync(draftFile, fs.readFileSync(draftFile, 'utf8').replace('<!-- event-review:tw-ex-dividend-adjustment-preview -->', ''))
  const result = checkFridayEvents({ episodeArg: 'ep50', podcastDir: fx.podcastDir })
  assert.match(result.issues.join('\n'), /event-review:tw-ex-dividend-adjustment-preview/u)
})

test('完整對帳不等於逐件口播：broadcast=false 不需 marker，但四欄及來源仍必填', (t) => {
  const fx = makeFixture(t)
  const event = fx.review.events[2]
  event.broadcast = false
  writeJson(path.join(fx.episodeDir, 'event-review-verdicts.json'), fx.review)
  rewriteDraft(fx, (draft) => draft.replace(`<!-- event-review:${event.event_id} -->\n${viewpointCopy(event)}`, ''))
  assert.equal(checkFridayEvents({ episodeArg: 'ep50', podcastDir: fx.podcastDir }).status, 'PASS')
  event.observed_result = '還沒公布'
  writeJson(path.join(fx.episodeDir, 'event-review-verdicts.json'), fx.review)
  assert.match(checkFridayEvents({ episodeArg: 'ep50', podcastDir: fx.podcastDir }).issues.join('\n'), /observed_result 必須是至少 12 字/u)
})

test('broadcast=false 不可留下矛盾的口播 marker；broadcast 欄不可用字串代替', (t) => {
  const fx = makeFixture(t)
  fx.review.events[2].broadcast = false
  writeJson(path.join(fx.episodeDir, 'event-review-verdicts.json'), fx.review)
  assert.match(checkFridayEvents({ episodeArg: 'ep50', podcastDir: fx.podcastDir }).issues.join('\n'), /broadcast=false 卻有口播 marker/u)
  fx.review.events[2].broadcast = 'false'
  writeJson(path.join(fx.episodeDir, 'event-review-verdicts.json'), fx.review)
  assert.match(checkFridayEvents({ episodeArg: 'ep50', podcastDir: fx.podcastDir }).issues.join('\n'), /broadcast 必須是 boolean/u)
})

test('選播事件口播實際結果與當前判斷即可，不強迫照念四欄研究表', (t) => {
  const fx = makeFixture(t)
  const event = fx.review.events[0]
  rewriteDraft(fx, (draft) => draft.replace(viewpointCopy(event), `${event.observed_result}\n${event.updated_view}`))
  assert.equal(checkFridayEvents({ episodeArg: 'ep50', podcastDir: fx.podcastDir }).status, 'PASS')
})

test('forward register 超過三件必須 BLOCK', (t) => {
  const fx = makeFixture(t)
  fx.forward.events = [0, 1, 2, 3].map((index) => ({
    ...fx.forward.events[0],
    event_id: `next-week-test-event-${index}`,
  }))
  writeJson(path.join(fx.episodeDir, 'event-forward-register.json'), fx.forward)
  const result = checkFridayEvents({ episodeArg: 'ep50', podcastDir: fx.podcastDir })
  assert.match(result.issues.join('\n'), /最多 3 件/u)
})

test('source register hash drift 必須 BLOCK', (t) => {
  const fx = makeFixture(t)
  fs.appendFileSync(fx.priorFile, '\n')
  const result = checkFridayEvents({ episodeArg: 'ep50', podcastDir: fx.podcastDir })
  assert.match(result.issues.join('\n'), /source_register\.sha256 drift/u)
})

test('source_register 不能換成任意 repo 內 path，即使 bytes 與 SHA 相同', (t) => {
  const fx = makeFixture(t)
  const decoy = path.join(fx.podcastDir, 'decoy', 'calendar.json')
  fs.mkdirSync(path.dirname(decoy), { recursive: true })
  fs.copyFileSync(fx.priorFile, decoy)
  fx.review.source_register = { path: 'decoy/calendar.json', sha256: sha(decoy) }
  writeJson(path.join(fx.episodeDir, 'event-review-verdicts.json'), fx.review)
  const result = checkFridayEvents({ episodeArg: 'ep50', podcastDir: fx.podcastDir })
  assert.match(result.issues.join('\n'), /上一個 Friday canonical register：ep48\/每週台股大小事\/calendar\.json/u)
})

test('EP48 legacy source schema／episode／air_date-window／非空 roster 全部綁死', (t) => {
  const mutations = [
    ['schema', (prior) => { prior.schema_version = 'weekly-taiwan-watch-calendar/v999' }, /schema_version/u],
    ['episode', (prior) => { prior.episode = 'EP47' }, /source episode 必須是 EP48/u],
    ['air-date-window', (prior) => { prior.window = { start: '2026-08-22', end: '2026-08-29' } }, /air_date／window/u],
    ['empty-events', (prior) => { prior.events = [] }, /register\.events 必須非空/u],
    ['missing-event-id', (prior) => { prior.events[0] = {} }, /每筆 event_id 都必須是非空 kebab-case/u],
  ]
  for (const [label, mutate, expected] of mutations) {
    const fx = makeFixture(t)
    rewritePrior(fx, mutate)
    const result = checkFridayEvents({ episodeArg: 'ep50', podcastDir: fx.podcastDir })
    assert.equal(result.status, 'BLOCKED', label)
    assert.match(result.issues.join('\n'), expected, label)
  }
})

test('marker 在 code fence、外層 HTML comment 或第三段都不能冒充第二段口播', (t) => {
  const eventId = PRIOR_IDS[0]
  const marker = `<!-- event-review:${eventId} -->`
  const spoken = viewpointCopy(reviewEvent(eventId))
  const mutations = [
    ['duplicate-marker', (draft) => draft.replace(marker, `${marker}\n${marker}`), /exact 一個/u],
    ['code-fence', (draft) => draft.replace(marker, `\`\`\`md\n${marker}\n\`\`\``), /code fence/u],
    ['shorter-fence-cannot-close', (draft) => draft.replace(marker, `\`\`\`\`md\n\`\`\`\n${marker}\n\`\`\`\``), /code fence/u],
    ['html-comment', (draft) => draft.replace(marker, `<!-- hidden\n${marker}\n-->`), /HTML comment/u],
    ['third-segment', (draft) => draft.replace(`${marker}\n${spoken}`, '')
      .replace('# 第三段｜持倉', `# 第三段｜持倉\n${marker}\n${spoken}`), /必須位於 draft\.md 第二段/u],
  ]
  for (const [label, mutate, expected] of mutations) {
    const fx = makeFixture(t)
    rewriteDraft(fx, mutate)
    const result = checkFridayEvents({ episodeArg: 'ep50', podcastDir: fx.podcastDir })
    assert.equal(result.status, 'BLOCKED', label)
    assert.match(result.issues.join('\n'), expected, label)
  }
})

test('marker 後只有子標題、URL 或 code 不算實質口播', (t) => {
  const fx = makeFixture(t)
  const eventId = PRIOR_IDS[0]
  rewriteDraft(fx, (draft) => draft.replace(
    viewpointCopy(fx.review.events[0]),
    '### 這只是子標題\nhttps://example.net/result\n`not-spoken-code`',
  ))
  const result = checkFridayEvents({ episodeArg: 'ep50', podcastDir: fx.podcastDir })
  assert.match(result.issues.join('\n'), /缺第二段可見的實質口播/u)
})

test('四個觀點欄缺漏、過短或重複句都必須 BLOCK', (t) => {
  const mutations = [
    ['missing', (event) => { delete event.prior_view }, /prior_view/u],
    ['short', (event) => { event.observed_result = '有公布' }, /observed_result 必須是至少 12 字/u],
    ['duplicate', (event) => {
      event.observed_result = event.prior_view
      event.taiwan_market_implication = event.prior_view
      event.updated_view = `這題先不改答案，${event.prior_view}`
    }, /四個觀點欄不得拿同一句重複充數/u],
  ]
  for (const [label, mutate, expected] of mutations) {
    const fx = makeFixture(t)
    mutate(fx.review.events[0])
    writeJson(path.join(fx.episodeDir, 'event-review-verdicts.json'), fx.review)
    const result = checkFridayEvents({ episodeArg: 'ep50', podcastDir: fx.podcastDir })
    assert.equal(result.status, 'BLOCKED', label)
    assert.match(result.issues.join('\n'), expected, label)
  }
})

test('觀點只填 JSON、移到別件或換成空泛總結都不能冒充口播', (t) => {
  const mutations = [
    ['json-only', (fx) => rewriteDraft(fx, (draft) => draft.replace(
      fx.review.events[0].observed_result,
      '',
    ))],
    ['wrong-event', (fx) => rewriteDraft(fx, (draft) => draft
      .replace(fx.review.events[0].updated_view, '')
      .replace(fx.review.events[1].observed_result, `${fx.review.events[1].observed_result}\n${fx.review.events[0].updated_view}`))],
    ['filler', (fx) => rewriteDraft(fx, (draft) => draft.replace(
      viewpointCopy(fx.review.events[0]),
      '這件事的結果、影響與目前立場都已經交代清楚。',
    ))],
  ]
  for (const [label, mutate] of mutations) {
    const fx = makeFixture(t)
    mutate(fx)
    const result = checkFridayEvents({ episodeArg: 'ep50', podcastDir: fx.podcastDir })
    assert.equal(result.status, 'BLOCKED', label)
    assert.match(result.issues.join('\n'), /口播缺 (?:observed_result|updated_view) 的 exact 內容/u, label)
  }
})

test('選播事件口播必須先實際結果再當前判斷', (t) => {
  const fx = makeFixture(t)
  const event = fx.review.events[0]
  rewriteDraft(fx, (draft) => draft.replace(
    viewpointCopy(event),
    [event.updated_view, event.observed_result].join('\n'),
  ))
  const result = checkFridayEvents({ episodeArg: 'ep50', podcastDir: fx.podcastDir })
  assert.equal(result.status, 'BLOCKED')
  assert.match(result.issues.join('\n'), /口播順序錯誤/u)
})

test('JSON 與口播同步改成四句不同製程空話仍必須 BLOCK', (t) => {
  const fx = makeFixture(t)
  const event = fx.review.events[0]
  const original = viewpointCopy(event)
  event.prior_view = '上週公開的是一個可以事後驗收的具體條件。'
  event.observed_result = '本週已用兩個獨立來源確認實際結果。'
  event.taiwan_market_implication = '對台股的影響落在估值與資金排序。'
  event.updated_view = '這題先不改答案，下一個驗證點已經鎖定，之後再確認。'
  writeJson(path.join(fx.episodeDir, 'event-review-verdicts.json'), fx.review)
  rewriteDraft(fx, (draft) => draft.replace(original, viewpointCopy(event)))
  const result = checkFridayEvents({ episodeArg: 'ep50', podcastDir: fx.podcastDir })
  assert.equal(result.status, 'BLOCKED')
  assert.match(result.issues.join('\n'), /製程式空話/u)
})

test('required copy 藏在 fence／comment／raw hidden HTML／inline image 都必須 BLOCK', (t) => {
  const wrappers = [
    ['fence', (copy) => `\`\`\`text\n${copy}\n\`\`\``],
    ['comment', (copy) => `<!-- ${copy} -->`],
    ['raw-hidden', (copy) => `<span hidden>${copy}</span>`],
    ['inline-image', (copy) => `導讀 ![${copy}](poster.png)`],
  ]
  for (const [label, wrap] of wrappers) {
    const fx = makeFixture(t)
    const copy = fx.review.events[0].observed_result
    rewriteDraft(fx, (draft) => draft.replace(copy, wrap(copy)))
    const result = checkFridayEvents({ episodeArg: 'ep50', podcastDir: fx.podcastDir })
    assert.equal(result.status, 'BLOCKED', label)
    assert.match(result.issues.join('\n'), /口播缺 observed_result/u, label)
  }
})

test('updated_view 不得把 JSON stance 寫成公開審核標籤', (t) => {
  const fx = makeFixture(t)
  const event = fx.review.events[0]
  const original = event.updated_view
  event.updated_view = '維持：下一個驗證點是供應商下個月營收是否續增。'
  writeJson(path.join(fx.episodeDir, 'event-review-verdicts.json'), fx.review)
  rewriteDraft(fx, (draft) => draft.replace(original, event.updated_view))
  const result = checkFridayEvents({ episodeArg: 'ep50', podcastDir: fx.podcastDir })
  assert.equal(result.status, 'BLOCKED')
  assert.match(result.issues.join('\n'), /不得用「維持：／修正：／撤回：／待公布：」審核標籤開頭/u)
})

test('review date／source as_of 必須是真實日期且不晚於 air_date', (t) => {
  const mutations = [
    ['invalid-review-date', (fx) => { fx.review.events[0].date = '2026-02-30' }, /真實完整日期/u],
    ['future-review-date', (fx) => { fx.review.events[0].date = '2026-08-29' }, /<= 2026-08-28/u],
    ['invalid-as-of', (fx) => { fx.review.events[0].source[0].as_of = '2026-02-30' }, /as_of/u],
    ['future-as-of', (fx) => { fx.review.events[0].source[0].as_of = '2026-08-29' }, /as_of/u],
  ]
  for (const [label, mutate, expected] of mutations) {
    const fx = makeFixture(t)
    mutate(fx)
    writeJson(path.join(fx.episodeDir, 'event-review-verdicts.json'), fx.review)
    const result = checkFridayEvents({ episodeArg: 'ep50', podcastDir: fx.podcastDir })
    assert.equal(result.status, 'BLOCKED', label)
    assert.match(result.issues.join('\n'), expected, label)
  }
})

test('EP48 legacy review 必須標重建立場、沿用 source date／null linkage，結果證據不得早於事件有效日', (t) => {
  const mutations = [
    ['missing-legacy-stance-basis', (fx) => { delete fx.review.legacy_stance_basis }, /legacy_stance_basis=reconstructed_from_published_episode/u],
    ['date-drift', (fx) => { fx.review.events[0].date = '2026-08-28' }, /date 必須沿用 source event date 2026-08-27/u],
    ['legacy-linked-call', (fx) => { fx.review.events[0].linked_call_id = 'retroactive-call' }, /linked_call_id 必須沿用 source event 的 null/u],
    ['stale-before-start', (fx) => {
      fx.review.events[0].source.forEach((source) => { source.as_of = '2026-08-26' })
    }, /evidence floor 2026-08-27/u],
    ['stale-before-end', (fx) => {
      fx.review.events[3].source.forEach((source) => { source.as_of = '2026-08-27' })
    }, /evidence floor 2026-08-28/u],
  ]
  for (const [label, mutate, expected] of mutations) {
    const fx = makeFixture(t)
    mutate(fx)
    writeJson(path.join(fx.episodeDir, 'event-review-verdicts.json'), fx.review)
    const result = checkFridayEvents({ episodeArg: 'ep50', podcastDir: fx.podcastDir })
    assert.equal(result.status, 'BLOCKED', label)
    assert.match(result.issues.join('\n'), expected, label)
  }
})

test('forward 必須口播，date／checkpoint 必須是真實 calendar date', (t) => {
  const mutations = [
    ['broadcast-false', (fx) => { fx.forward.events[0].broadcast = false }, /broadcast 必須是 true/u],
    ['invalid-event-date', (fx) => { fx.forward.events[0].date = '2026-09-31' }, /date 必須晚於/u],
    ['invalid-checkpoint', (fx) => { fx.forward.events[0].checkpoint = '2026-09-31' }, /checkpoint 不得早於/u],
  ]
  for (const [label, mutate, expected] of mutations) {
    const fx = makeFixture(t)
    mutate(fx)
    writeJson(path.join(fx.episodeDir, 'event-forward-register.json'), fx.forward)
    const result = checkFridayEvents({ episodeArg: 'ep50', podcastDir: fx.podcastDir })
    assert.equal(result.status, 'BLOCKED', label)
    assert.match(result.issues.join('\n'), expected, label)
  }
})

test('雙證必須 official＋secondary/news 且 registrable domain 不同', (t) => {
  const fx = makeFixture(t)
  fx.review.events[0].source = [
    { kind: 'official', title: '官方結果', url: 'https://ir.example.com/result', as_of: '2026-08-28' },
    { kind: 'news', title: '新聞交叉核對', url: 'https://news.example.com/report', as_of: '2026-08-28' },
  ]
  writeJson(path.join(fx.episodeDir, 'event-review-verdicts.json'), fx.review)
  const result = checkFridayEvents({ episodeArg: 'ep50', podcastDir: fx.podcastDir })
  assert.match(result.issues.join('\n'), /同 registrable domain（example\.com）/u)
})

test('雙證 URL 必須是含 host 的 http(s)，kind 不能兩筆都 official', (t) => {
  const fx = makeFixture(t)
  fx.review.events[0].source = [
    { kind: 'official', title: '官方結果', url: 'file:///tmp/result', as_of: '2026-08-28' },
    { kind: 'official', title: '另一官方', url: 'https://other.example/result', as_of: '2026-08-28' },
  ]
  writeJson(path.join(fx.episodeDir, 'event-review-verdicts.json'), fx.review)
  const result = checkFridayEvents({ episodeArg: 'ep50', podcastDir: fx.podcastDir })
  assert.match(result.issues.join('\n'), /含 host 的 http\(s\) URL/u)
  assert.match(result.issues.join('\n'), /official 與 secondary\/news/u)
})

test('authoring status 永遠 BLOCK；review 與 forward 都必須 recording_ready', (t) => {
  const fx = makeFixture(t)
  fx.review.status = 'authoring'
  fx.forward.status = 'authoring'
  writeJson(path.join(fx.episodeDir, 'event-review-verdicts.json'), fx.review)
  writeJson(path.join(fx.episodeDir, 'event-forward-register.json'), fx.forward)
  const result = checkFridayEvents({ episodeArg: 'ep50', podcastDir: fx.podcastDir })
  assert.equal(result.status, 'BLOCKED')
  assert.match(result.issues.join('\n'), /event-review-verdicts\.json\.status 必須是 recording_ready/u)
  assert.match(result.issues.join('\n'), /event-forward-register\.json\.status 必須是 recording_ready/u)
})

test('EP52 綁定上一個已發布 Friday EP50 的 canonical forward register', (t) => {
  const fx = makeNextFridayFixture(t)
  const result = checkFridayEvents({ episodeArg: 'ep52', podcastDir: fx.podcastDir })
  assert.equal(result.status, 'PASS', result.issues.join('\n'))

  const source = JSON.parse(fs.readFileSync(fx.sourceFile, 'utf8'))
  source.air_date = '2026-08-27'
  writeJson(fx.sourceFile, source)
  const reviewFile = path.join(fx.episodeDir, 'event-review-verdicts.json')
  const review = JSON.parse(fs.readFileSync(reviewFile, 'utf8'))
  review.source_register.sha256 = sha(fx.sourceFile)
  writeJson(reviewFile, review)
  const mutated = checkFridayEvents({ episodeArg: 'ep52', podcastDir: fx.podcastDir })
  assert.equal(mutated.status, 'BLOCKED')
  assert.match(mutated.issues.join('\n'), /previous Friday source air_date 必須是 2026-08-28/u)
})

// 2026-09-24 實況重現：EP54／EP56 已上架但 registry 停在 in_production，後續集的
// previous_published_episode 快照都停在 EP53／EP55，沿鏈回溯只會找到 EP52。
const SERIES = [
  ['ep53', 53, '2026-09-09', 'wed', 'ep52'],
  ['ep54', 54, '2026-09-11', 'fri', 'ep53'],
  ['ep55', 55, '2026-09-16', 'wed', 'ep53'],
  ['ep56', 56, '2026-09-18', 'fri', 'ep53'],
  ['ep57', 57, '2026-09-23', 'wed', 'ep55'],
  ['ep58', 58, '2026-09-25', 'fri', 'ep55'],
]

function seriesFixture(t, { current, statuses = {} }) {
  const fx = makeNextFridayFixture(t)
  const registryFile = path.join(fx.podcastDir, 'episode-registry.json')
  const registry = JSON.parse(fs.readFileSync(registryFile, 'utf8'))
  registry.episodes.ep52.status = 'published'
  registry.active_episode = current
  for (const [key, episode, airDate, slot, previous] of SERIES) {
    registry.episodes[key] = {
      episode, air_date: airDate, weekday: slot, slot_type: slot, previous_published_episode: previous,
      status: key === current ? 'in_production' : (statuses[key] ?? 'published'), exception: null,
    }
    if (slot === 'fri' && key !== current) {
      writeJson(path.join(fx.podcastDir, key, 'event-forward-register.json'), {
        schema_version: 'friday-event-forward/v1', episode: key, air_date: airDate, status: 'recording_ready', events: [],
      })
    }
    if (key === current) break
  }
  writeJson(registryFile, registry)
  const [, , airDate] = SERIES.find(([key]) => key === current)
  const episodeDir = path.join(fx.podcastDir, current)
  writeJson(path.join(episodeDir, 'event-forward-register.json'), {
    schema_version: 'friday-event-forward/v1', episode: current, air_date: airDate, status: 'recording_ready', events: [],
  })
  fs.writeFileSync(path.join(episodeDir, 'draft.md'), '# 第一段｜大盤週報\n市場劇本。\n# 第二段｜開獎\n上週沒有凍結待驗事件。\n# 第三段｜持倉\n持倉。\n')
  return (sourceEpisode) => {
    const sourcePath = `${sourceEpisode}/event-forward-register.json`
    writeJson(path.join(episodeDir, 'event-review-verdicts.json'), {
      schema_version: 'friday-event-review/v3', episode: current, air_date: airDate, status: 'recording_ready',
      source_register: { path: sourcePath, sha256: sha(path.join(fx.podcastDir, sourcePath)) },
      events: [],
    })
    return checkFridayEvents({ episodeArg: current, podcastDir: fx.podcastDir })
  }
}

test('EP58 起：後來才上架的 Friday 不在建立時 chain 裡，仍須綁最近的 EP56，不得沿鏈退回 EP52', (t) => {
  const bind = seriesFixture(t, { current: 'ep58' })
  const result = bind('ep56')
  assert.equal(result.status, 'PASS', result.issues.join('\n'))
  const stale = bind('ep52')
  assert.equal(stale.status, 'BLOCKED')
  assert.match(stale.issues.join('\n'), /source_register\.path 必須綁定上一個 Friday canonical register：ep56\/event-forward-register\.json/u)
})

test('EP58 起：最近的 Friday 還沒對帳成 published（RSS 沒同步）時點名 BLOCK，不退回更早已發布的 Friday', (t) => {
  for (const source of ['ep54', 'ep52', 'ep56']) {
    const bind = seriesFixture(t, { current: 'ep58', statuses: { ep56: 'in_production' } })
    const result = bind(source)
    assert.equal(result.status, 'BLOCKED', source)
    assert.match(result.issues.join('\n'), /上一個 Friday ep56（2026-09-18）status=in_production，尚未證明已上架/u, source)
  }
})

test('EP58 起：cancelled 的 Friday 沒播過，跳過它找再上一個', (t) => {
  const bind = seriesFixture(t, { current: 'ep58', statuses: { ep56: 'cancelled' } })
  const result = bind('ep54')
  assert.equal(result.status, 'PASS', result.issues.join('\n'))
})

test('EP57 以前不追溯：已錄 EP56 維持製作當時的 chain（EP53→EP52），即使 EP54 事後對帳為 published', (t) => {
  const bind = seriesFixture(t, { current: 'ep56' })
  const result = bind('ep52')
  assert.equal(result.status, 'PASS', result.issues.join('\n'))
  const nearest = bind('ep54')
  assert.equal(nearest.status, 'BLOCKED')
  assert.match(nearest.issues.join('\n'), /必須綁定上一個 Friday canonical register：ep52\/event-forward-register\.json/u)
})

test('nonlegacy review 必須 exact carry source stance／date／linked call，證據不得停在事件前', (t) => {
  const mutations = [
    ['prior-view-drift', (review) => { review.events[0].prior_view = '事後換成另一套看法，沒有沿用上週公開立場。' }, /prior_view 必須 exact carry source event\.stance/u],
    ['date-drift', (review) => { review.events[0].date = '2026-09-01' }, /date 必須沿用 source event date 2026-08-31/u],
    ['linked-call-drift', (review) => { review.events[0].linked_call_id = null }, /linked_call_id 必須沿用 source event 的 call-next-week-test/u],
    ['stale-evidence', (review) => {
      review.events[0].source.forEach((source) => { source.as_of = '2026-08-30' })
    }, /evidence floor 2026-08-31/u],
  ]
  for (const [label, mutate, expected] of mutations) {
    const fx = makeNextFridayFixture(t)
    const reviewFile = path.join(fx.episodeDir, 'event-review-verdicts.json')
    const review = JSON.parse(fs.readFileSync(reviewFile, 'utf8'))
    mutate(review)
    writeJson(reviewFile, review)
    const result = checkFridayEvents({ episodeArg: 'ep52', podcastDir: fx.podcastDir })
    assert.equal(result.status, 'BLOCKED', label)
    assert.match(result.issues.join('\n'), expected, label)
  }
})

test('上一個 Friday 合法凍結 0 件 forward 時，下一個 Friday 必須允許 0 件 review', (t) => {
  const fx = makeNextFridayFixture(t)
  const source = JSON.parse(fs.readFileSync(fx.sourceFile, 'utf8'))
  source.events = []
  writeJson(fx.sourceFile, source)
  const reviewFile = path.join(fx.episodeDir, 'event-review-verdicts.json')
  const review = JSON.parse(fs.readFileSync(reviewFile, 'utf8'))
  review.source_register.sha256 = sha(fx.sourceFile)
  review.events = []
  writeJson(reviewFile, review)
  fs.writeFileSync(
    path.join(fx.episodeDir, 'draft.md'),
    '# 第一段｜大盤週報\n市場劇本。\n# 第二段｜開獎\n上週沒有凍結待驗事件。\n# 第三段｜持倉\n持倉。\n',
  )
  const result = checkFridayEvents({ episodeArg: 'ep52', podcastDir: fx.podcastDir })
  assert.equal(result.status, 'PASS', result.issues.join('\n'))
})
