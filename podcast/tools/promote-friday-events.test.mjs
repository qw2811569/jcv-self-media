import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

import { checkFridayEvents } from './check-friday-events.mjs'
import {
  FRIDAY_EVENT_FILES,
  FridayEventPromotionError,
  promoteFridayEvents,
} from './promote-friday-events.mjs'

const [REVIEW_FILE, FORWARD_FILE] = FRIDAY_EVENT_FILES
const EVENT_ID = 'next-week-test-event'

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`)
}

function sha(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}

function sources(asOf) {
  return [
    { kind: 'official', title: '官方結果', url: 'https://official.example/result', as_of: asOf },
    { kind: 'news', title: '第二源交叉核對', url: 'https://news.example/report', as_of: asOf },
  ]
}

// ep50 = 上一個 published Friday（canonical forward register 是本集 review 的 source）；
// ep52 = 本集 in_production Friday。跟 check-friday-events.test.mjs 的 next-Friday fixture 同構。
function makeFixture(t, { stageEvents = true } = {}) {
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'promote-friday-events-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  fs.mkdirSync(path.join(podcastDir, 'tools'))
  fs.copyFileSync(path.join(import.meta.dirname, 'episode-types.json'), path.join(podcastDir, 'tools', 'episode-types.json'))
  writeJson(path.join(podcastDir, 'episode-registry.json'), {
    schema_version: 1,
    active_episode: 'ep52',
    episodes: {
      ep50: { episode: 50, air_date: '2026-08-28', weekday: 'fri', slot_type: 'fri', previous_published_episode: 'ep49', status: 'published', exception: null },
      ep51: { episode: 51, air_date: '2026-09-02', weekday: 'wed', slot_type: 'wed', previous_published_episode: 'ep50', status: 'published', exception: null },
      ep52: { episode: 52, air_date: '2026-09-04', weekday: 'fri', slot_type: 'fri', previous_published_episode: 'ep51', status: 'in_production', exception: null },
    },
  })
  const sourceFile = path.join(podcastDir, 'ep50', FORWARD_FILE)
  const priorStance = '這件事若超過市場預期，資金才會往下一層受惠者移動。'
  writeJson(sourceFile, {
    schema_version: 'friday-event-forward/v1',
    episode: 'ep50',
    air_date: '2026-08-28',
    status: 'recording_ready',
    events: [{
      event_id: EVENT_ID,
      stance: priorStance,
      linked_call_id: 'call-next-week-test',
      date: '2026-08-31',
      source: sources('2026-08-28'),
      checkpoint: '2026-08-31',
      broadcast: true,
    }],
  })
  const episodeDir = path.join(podcastDir, 'ep52')
  const stagedDir = path.join(episodeDir, 'cowork', 'staged')
  fs.mkdirSync(stagedDir, { recursive: true })
  fs.writeFileSync(path.join(stagedDir, 'research-pack.md'), '# 研究包\n')
  const review = {
    schema_version: 'friday-event-review/v3',
    episode: 'ep52',
    air_date: '2026-09-04',
    status: 'recording_ready',
    source_register: { path: `ep50/${FORWARD_FILE}`, sha256: sha(sourceFile) },
    events: [{
      event_id: EVENT_ID,
      source_event_id: EVENT_ID,
      outcome: '兌現',
      stance: '維持',
      linked_call_id: 'call-next-week-test',
      date: '2026-08-31',
      prior_view: priorStance,
      observed_result: '事件公布後，官方結果已經超過原先設定的市場門檻。',
      taiwan_market_implication: '台股資金因此往下一層受惠者移動，主角排序已改變。',
      updated_view: '這題先不改答案，下一個驗證點是受惠公司的營收表現能否續增。',
      source: sources('2026-09-04'),
      checkpoint: '2026-09-04',
      broadcast: true,
    }],
  }
  const forward = {
    schema_version: 'friday-event-forward/v1',
    episode: 'ep52',
    air_date: '2026-09-04',
    status: 'recording_ready',
    events: [{
      event_id: 'tsmc-august-sales-test',
      stance: '八月營收若低於七月，先降低先進製程向設備擴散的預期。',
      linked_call_id: null,
      date: '2026-09-10',
      source: sources('2026-09-04'),
      checkpoint: '2026-09-10',
      broadcast: true,
    }],
  }
  if (stageEvents) {
    writeJson(path.join(stagedDir, REVIEW_FILE), review)
    writeJson(path.join(stagedDir, FORWARD_FILE), forward)
  }
  return { podcastDir, episodeDir, stagedDir, sourceFile, review, forward }
}

function canonicalPath(fx, name) {
  return path.join(fx.episodeDir, name)
}

function stagedPath(fx, name) {
  return path.join(fx.stagedDir, name)
}

function episodeEntries(fx) {
  return fs.readdirSync(fx.episodeDir).sort()
}

function assertNothingPromoted(fx) {
  for (const name of FRIDAY_EVENT_FILES) assert.equal(fs.existsSync(canonicalPath(fx, name)), false, `${name} 不該被寫出`)
  assert.deepEqual(episodeEntries(fx).filter((name) => name.includes('.promote-')), [], '不得殘留 temp 檔')
}

function expectBlocked(fx, pattern, options = {}) {
  assert.throws(
    () => promoteFridayEvents({ podcastDir: fx.podcastDir, episodeArg: 'ep52', write: true, ...options }),
    (error) => error instanceof FridayEventPromotionError && pattern.test(error.message),
  )
}

test('missing：staged 與 canonical 都缺，BLOCK 且不憑空生成', (t) => {
  const fx = makeFixture(t, { stageEvents: false })
  expectBlocked(fx, /缺 ep52\/cowork\/staged\/event-review-verdicts\.json、event-forward-register\.json.*不憑空生成/su)
  assertNothingPromoted(fx)
})

test('missing：staged 只交一半也 BLOCK', (t) => {
  const fx = makeFixture(t)
  fs.rmSync(stagedPath(fx, FORWARD_FILE))
  expectBlocked(fx, /staged 只有一半（event-review-verdicts\.json）/u)
  assertNothingPromoted(fx)
})

test('wrong source：source_register SHA drift 或 path 換檔都 BLOCK，且不寫 canonical', (t) => {
  const fx = makeFixture(t)
  const drifted = { ...fx.review, source_register: { ...fx.review.source_register, sha256: 'a'.repeat(64) } }
  writeJson(stagedPath(fx, REVIEW_FILE), drifted)
  expectBlocked(fx, /staged 內容不過驗.*source_register\.sha256 drift/su)
  assertNothingPromoted(fx)

  // 換成任意 repo 內 path（bytes 相同）也不算綁定上一個 Friday
  const copy = path.join(fx.podcastDir, 'ep51', FORWARD_FILE)
  fs.mkdirSync(path.dirname(copy), { recursive: true })
  fs.copyFileSync(fx.sourceFile, copy)
  writeJson(stagedPath(fx, REVIEW_FILE), { ...fx.review, source_register: { path: `ep51/${FORWARD_FILE}`, sha256: sha(copy) } })
  expectBlocked(fx, /source_register\.path 必須綁定上一個 Friday canonical register：ep50\/event-forward-register\.json/u)
  assertNothingPromoted(fx)
})

test('wrong source：上一個 Friday register 事後被改（stale source）就 BLOCK', (t) => {
  const fx = makeFixture(t)
  const prior = JSON.parse(fs.readFileSync(fx.sourceFile, 'utf8'))
  prior.events[0].stance = '立場被事後改寫成另一句至少十個字的話。'
  writeJson(fx.sourceFile, prior)
  expectBlocked(fx, /source_register\.sha256 drift/u)
  assertNothingPromoted(fx)
})

test('wrong content：schema／identity／日期／雙證錯誤全部沿用 check-friday-events 規則', (t) => {
  const fx = makeFixture(t)
  const cases = [
    [{ ...fx.review, episode: 'ep54' }, /event-review-verdicts\.json\.episode 必須是 ep52/u],
    [{ ...fx.review, status: 'authoring' }, /status 必須是 recording_ready/u],
    [{ ...fx.review, events: [{ ...fx.review.events[0], prior_view: '被改寫的事前立場，跟 source stance 不同。' }] }, /prior_view 必須 exact carry source event\.stance/u],
    [{ ...fx.review, events: [{ ...fx.review.events[0], date: '2026-09-01' }] }, /date 必須沿用 source event date 2026-08-31/u],
    [{ ...fx.review, events: [{ ...fx.review.events[0], source: sources('2026-09-04').slice(0, 1) }] }, /至少要有官方／第二源兩筆/u],
    [{ ...fx.review, events: [] }, /prior event roster 不相等/u],
  ]
  for (const [staged, pattern] of cases) {
    writeJson(stagedPath(fx, REVIEW_FILE), staged)
    expectBlocked(fx, pattern)
    assertNothingPromoted(fx)
  }
  writeJson(stagedPath(fx, REVIEW_FILE), fx.review)
  writeJson(stagedPath(fx, FORWARD_FILE), { ...fx.forward, events: [{ ...fx.forward.events[0], date: '2026-09-04' }] })
  expectBlocked(fx, /forward\.events\[0\]\.date 必須晚於 2026-09-04/u)
  assertNothingPromoted(fx)
})

test('valid：整對升格、bytes exact 等於 staged、staged 不動，最終 checker 加 draft 後 PASS', (t) => {
  const fx = makeFixture(t)
  const stagedBytes = Object.fromEntries(FRIDAY_EVENT_FILES.map((name) => [name, fs.readFileSync(stagedPath(fx, name))]))
  const result = promoteFridayEvents({ podcastDir: fx.podcastDir, episodeArg: 'ep52', write: true })
  assert.equal(result.status, 'PASS')
  assert.equal(result.state, 'promoted')
  assert.deepEqual(result.written, FRIDAY_EVENT_FILES.map((name) => `ep52/${name}`))
  for (const name of FRIDAY_EVENT_FILES) {
    assert.deepEqual(fs.readFileSync(canonicalPath(fx, name)), stagedBytes[name])
    assert.deepEqual(fs.readFileSync(stagedPath(fx, name)), stagedBytes[name])
    assert.equal(fs.lstatSync(canonicalPath(fx, name)).isFile(), true)
    assert.equal(result.sha256[name], sha(stagedPath(fx, name)))
  }
  assert.deepEqual(episodeEntries(fx).filter((name) => name.includes('.promote-')), [])

  // 升格只驗內容；口播對齊仍是 recording-ready 那一關的事，缺 draft.md 照樣 BLOCK
  const withoutDraft = checkFridayEvents({ episodeArg: 'ep52', podcastDir: fx.podcastDir })
  assert.equal(withoutDraft.status, 'BLOCKED')
  assert.match(withoutDraft.issues.join('\n'), /缺 draft\.md/u)
  const event = fx.review.events[0]
  const copy = ['prior_view', 'observed_result', 'taiwan_market_implication', 'updated_view'].map((field) => event[field]).join('\n')
  fs.writeFileSync(
    path.join(fx.episodeDir, 'draft.md'),
    `# 第一段｜大盤週報\n市場劇本。\n# 第二段｜開獎\n<!-- event-review:${EVENT_ID} -->\n${copy}\n<!-- event-forward:tsmc-august-sales-test -->\n下週事件的事前立場、驗證點與反證條件。\n# 第三段｜持倉\n持倉。\n`,
  )
  const withDraft = checkFridayEvents({ episodeArg: 'ep52', podcastDir: fx.podcastDir })
  assert.equal(withDraft.status, 'PASS', withDraft.issues.join('\n'))
})

test('研究完整但本週不選播的事件仍可升格，口播不必塞進開獎段', (t) => {
  const fx = makeFixture(t)
  fx.review.events[0].broadcast = false
  writeJson(stagedPath(fx, REVIEW_FILE), fx.review)
  const promotion = promoteFridayEvents({ podcastDir: fx.podcastDir, episodeArg: 'ep52', write: true })
  assert.equal(promotion.status, 'PASS')
  fs.writeFileSync(path.join(fx.episodeDir, 'draft.md'),
    '# 第一段｜大盤週報\n市場劇本。\n# 第二段｜開獎\n本週沒有改變主線的新結果。\n<!-- event-forward:tsmc-august-sales-test -->\n下週事件的事前立場、驗證點與反證條件。\n# 第三段｜持倉\n持倉。\n')
  const check = checkFridayEvents({ episodeArg: 'ep52', podcastDir: fx.podcastDir })
  assert.equal(check.status, 'PASS', check.issues.join('\n'))
})

test('沒 --write 只驗不寫', (t) => {
  const fx = makeFixture(t)
  const result = promoteFridayEvents({ podcastDir: fx.podcastDir, episodeArg: 'ep52', write: false })
  assert.equal(result.state, 'would_promote')
  assertNothingPromoted(fx)
})

test('idempotent：同版重跑不再 link、不改 canonical', (t) => {
  const fx = makeFixture(t)
  promoteFridayEvents({ podcastDir: fx.podcastDir, episodeArg: 'ep52', write: true })
  const before = Object.fromEntries(FRIDAY_EVENT_FILES.map((name) => [name, {
    bytes: fs.readFileSync(canonicalPath(fx, name)),
    stat: fs.statSync(canonicalPath(fx, name)),
  }]))
  let linkCalls = 0
  for (let index = 0; index < 2; index += 1) {
    const result = promoteFridayEvents({
      podcastDir: fx.podcastDir, episodeArg: 'ep52', write: true, link: () => { linkCalls += 1; throw new Error('不該再寫') },
    })
    assert.equal(result.state, 'idempotent')
  }
  assert.equal(linkCalls, 0)
  for (const name of FRIDAY_EVENT_FILES) {
    assert.deepEqual(fs.readFileSync(canonicalPath(fx, name)), before[name].bytes)
    assert.equal(fs.statSync(canonicalPath(fx, name)).ino, before[name].stat.ino)
    assert.equal(fs.statSync(canonicalPath(fx, name)).mtimeMs, before[name].stat.mtimeMs)
  }
})

test('conflict：canonical 已存在且與 staged 不同，BLOCK 且 canonical bytes 不動', (t) => {
  const fx = makeFixture(t)
  promoteFridayEvents({ podcastDir: fx.podcastDir, episodeArg: 'ep52', write: true })
  const canonicalBytes = fs.readFileSync(canonicalPath(fx, FORWARD_FILE))
  writeJson(stagedPath(fx, FORWARD_FILE), { ...fx.forward, events: [] })
  expectBlocked(fx, /canonical 與 staged 內容不同（event-forward-register\.json），不覆寫既有 canonical/u)
  assert.deepEqual(fs.readFileSync(canonicalPath(fx, FORWARD_FILE)), canonicalBytes)
  assert.deepEqual(episodeEntries(fx).filter((name) => name.includes('.promote-')), [])
})

test('conflict：canonical 只有一半時不補另一半也不覆寫', (t) => {
  const fx = makeFixture(t)
  fs.copyFileSync(stagedPath(fx, REVIEW_FILE), canonicalPath(fx, REVIEW_FILE))
  expectBlocked(fx, /canonical pair 不完整（只有 event-review-verdicts\.json）/u)
  assert.equal(fs.existsSync(canonicalPath(fx, FORWARD_FILE)), false)
})

test('canonical_kept：root 手寫的合法 canonical 沒 staged 也直接沿用（EP54 現況）', (t) => {
  const fx = makeFixture(t, { stageEvents: false })
  writeJson(canonicalPath(fx, REVIEW_FILE), fx.review)
  writeJson(canonicalPath(fx, FORWARD_FILE), fx.forward)
  const bytes = Object.fromEntries(FRIDAY_EVENT_FILES.map((name) => [name, fs.readFileSync(canonicalPath(fx, name))]))
  const result = promoteFridayEvents({
    podcastDir: fx.podcastDir, episodeArg: 'ep52', write: true, link: () => { throw new Error('不該寫') },
  })
  assert.equal(result.state, 'canonical_kept')
  for (const name of FRIDAY_EVENT_FILES) assert.deepEqual(fs.readFileSync(canonicalPath(fx, name)), bytes[name])
})

test('canonical 存在但不過驗：不覆寫、不放行給 builder 綁', (t) => {
  const fx = makeFixture(t, { stageEvents: false })
  writeJson(canonicalPath(fx, REVIEW_FILE), { ...fx.review, status: 'authoring' })
  writeJson(canonicalPath(fx, FORWARD_FILE), fx.forward)
  expectBlocked(fx, /canonical 內容不過驗.*status 必須是 recording_ready/su)
  assert.equal(JSON.parse(fs.readFileSync(canonicalPath(fx, REVIEW_FILE), 'utf8')).status, 'authoring')
})

test('已發布或已錄音綁定的集數不升格', (t) => {
  const fx = makeFixture(t)
  const registryFile = path.join(fx.podcastDir, 'episode-registry.json')
  const registry = JSON.parse(fs.readFileSync(registryFile, 'utf8'))
  registry.episodes.ep52.status = 'published'
  writeJson(registryFile, registry)
  expectBlocked(fx, /status=published，已錄／已發布集不升格/u)
  assertNothingPromoted(fx)

  registry.episodes.ep52.status = 'in_production'
  writeJson(registryFile, registry)
  writeJson(path.join(fx.episodeDir, 'recording-binding.json'), { bound: true })
  expectBlocked(fx, /已有 recording-binding\.json/u)
  assertNothingPromoted(fx)
})

test('unsafe path：staged 是 symlink、非 Friday 集都 BLOCK', (t) => {
  const fx = makeFixture(t)
  const outside = path.join(fx.podcastDir, '..', `outside-${path.basename(fx.podcastDir)}.json`)
  fs.copyFileSync(stagedPath(fx, REVIEW_FILE), outside)
  t.after(() => fs.rmSync(outside, { force: true }))
  fs.rmSync(stagedPath(fx, REVIEW_FILE))
  fs.symlinkSync(outside, stagedPath(fx, REVIEW_FILE))
  expectBlocked(fx, /staged 不接受 symlink：ep52\/cowork\/staged\/event-review-verdicts\.json/u)
  assertNothingPromoted(fx)

  assert.throws(
    () => promoteFridayEvents({ podcastDir: fx.podcastDir, episodeArg: 'ep51', write: true }),
    /ep51 不是 Friday 集型/u,
  )
})

test('rollback：第二個 link 失敗時第一個 canonical 被拆掉、temp 不殘留', (t) => {
  const fx = makeFixture(t)
  let calls = 0
  expectBlocked(fx, /canonical 寫入失敗，已回滾 1 個檔：disk full/u, {
    link: (from, to) => {
      calls += 1
      if (calls === 2) throw new Error('disk full')
      fs.linkSync(from, to)
    },
  })
  assert.equal(calls, 2)
  assertNothingPromoted(fx)
})

test('CLI：真 spawn 帶 --write 升格並印 PASS；缺 staged 印 BLOCKED exit 1；壞參數 exit 2', (t) => {
  const fx = makeFixture(t)
  const tool = path.join(import.meta.dirname, 'promote-friday-events.mjs')
  const run = (...args) => spawnSync(process.execPath, [tool, ...args], { encoding: 'utf8' })
  const ok = run('--episode', 'ep52', '--write', '--podcast-dir', fx.podcastDir)
  assert.equal(ok.status, 0, ok.stderr)
  assert.match(ok.stdout, /^FRIDAY_EVENTS_PROMOTE_PASS ep52 state=promoted files=ep52\/event-review-verdicts\.json,ep52\/event-forward-register\.json$/mu)
  const again = run('--episode', 'ep52', '--write', '--podcast-dir', fx.podcastDir)
  assert.match(again.stdout, /state=idempotent/u)

  const empty = makeFixture(t, { stageEvents: false })
  const blocked = run('--episode', 'ep52', '--write', '--podcast-dir', empty.podcastDir)
  assert.equal(blocked.status, 1)
  assert.match(blocked.stderr, /^FRIDAY_EVENTS_PROMOTE_BLOCKED 缺 ep52\/cowork\/staged/mu)
  assertNothingPromoted(empty)

  const usage = run('--episode', 'ep52', '--bogus', '--podcast-dir', fx.podcastDir)
  assert.equal(usage.status, 2)
  assert.match(usage.stderr, /未知參數：--bogus/u)
})
