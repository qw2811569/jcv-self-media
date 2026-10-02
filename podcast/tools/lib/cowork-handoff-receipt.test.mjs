import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import test from 'node:test'

import {
  AUTOMATIC_RECONCILE_FIRST_EPISODE,
  CoworkReceiptError,
  HISTORY_DIRNAME,
  HISTORY_INDEX_BASENAME,
  HISTORY_OBJECTS_DIRNAME,
  RECEIPT_LOCK_DIRNAME,
  observeDeliveryReconciliation,
  receiptPathFor,
  reconcileCoworkHandoffReceipt,
  reportAutomaticReconcile,
  tryAutomaticReconcile,
} from './cowork-handoff-receipt.mjs'

const HANDOFF_TOOL = path.join(import.meta.dirname, '..', 'run-cowork-handoff.mjs')
const GUARD_TOOL = path.join(import.meta.dirname, '..', 'cowork-session-guard.mjs')
const PRODUCER_WRITER = path.join(import.meta.dirname, 'write-cowork-handoff-receipt.py')
const TRIGGER_SH = path.join(import.meta.dirname, '..', 'post-close-trigger.sh')

// producer 的 python writer。它跟 reconcile 是同一個檔案的兩個真實 writer，
// 所以併發相關的測試一律真的把它 spawn 起來，不用 stub 假裝。
const runProducer = (fixture, { runId, prepareRc = 0, checkRc = 0, episode = null } = {}) => spawnSync(
  '/usr/bin/python3',
  [PRODUCER_WRITER, fixture.receiptPath, episode ?? fixture.episode, String(prepareRc), String(checkRc), runId],
  { encoding: 'utf8' },
)
const historyObjectsDir = (fixture) => path.join(fixture.postClose, HISTORY_DIRNAME, HISTORY_OBJECTS_DIRNAME)
const historyObjectBytes = (fixture, digest) => fs.readFileSync(path.join(historyObjectsDir(fixture), `${digest}.json`))
const digestOf = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex')

const sha256 = (text) => crypto.createHash('sha256').update(text, 'utf8').digest('hex')

const SCRIPT = [
  '# 第一段 上週大小事開獎',
  '開場問的是這禮拜指數只跌不到 1%。',
  '',
  '# 第二段 下週族群風向',
  '面試週有一個特性，同一天走出面試間的人結果不會一樣。',
  '',
  '# 第三段 每週台股大小事',
  '所以我會這樣看它，它賣的是讓算力不要縮水。',
  '',
].join('\n')
const RESEARCH = '# 研究包\n本週候選與四條失效條件。\n'
const TITLE = '# 推薦標題\nEP.55｜測試標題\n\n# 節目描述\n測試描述。\n'

function selfReviewMarkdown({ episode, script, research, title, reviewedAt = '2026-09-11T12:00:00Z' }) {
  const review = {
    schema_version: 'cowork-self-review/1',
    episode,
    reviewed_at: reviewedAt,
    sources: {
      research: { sha256: sha256(research) },
      script: { sha256: sha256(script) },
      title: { sha256: sha256(title) },
    },
    answers: {
      promise: { answer: '開場問題在正文回答。', anchor: '開場問的是這禮拜指數只跌不到 1%。' },
      sequence: { answer: '第二段回訪同一個對照並增加用途。', anchor: '面試週有一個特性' },
      listener: { answer: '名詞先翻白話再接判斷。', anchor: '它賣的是讓算力不要縮水。' },
      delivery: { answer: '三段固定單元齊備。', anchor: '# 第三段 每週台股大小事' },
    },
    lessons: { applied: [], next_check: '下一集開獎時回頭結算本集的候選。' },
    blocking_findings: [],
  }
  return ['# 協作紀錄', '', '```cowork-self-review', JSON.stringify(review, null, 2), '```', ''].join('\n')
}

const PASSING_CHECKER = () => ({ ok: true, errors: [], check_scope: 'writing-self-review-evidence' })

function makeFixture(t, {
  episode = 'ep55',
  script = SCRIPT,
  research = RESEARCH,
  title = TITLE,
  reviewScript = null,
  receiptEpisode = episode,
  receipt = undefined,
  deliveryScriptSha = null,
  withRootTwins = true,
} = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cowork-receipt-')))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))

  const staged = path.join(root, episode, 'cowork', 'staged')
  fs.mkdirSync(staged, { recursive: true })
  fs.writeFileSync(path.join(staged, 'broadcast-script.md'), script)
  fs.writeFileSync(path.join(staged, 'research-pack.md'), research)
  fs.writeFileSync(path.join(staged, 'title-and-description.md'), title)
  if (withRootTwins) {
    fs.writeFileSync(path.join(root, episode, 'draft.md'), script)
    fs.writeFileSync(path.join(root, episode, 'title-and-description.md'), title)
  }
  fs.writeFileSync(
    path.join(root, episode, 'cowork', 'review.md'),
    selfReviewMarkdown({ episode, script: reviewScript ?? script, research, title }),
  )
  fs.writeFileSync(path.join(root, episode, 'cowork', 'delivery-receipt.json'), `${JSON.stringify({
    episode,
    checked_at: '2026-09-11T12:11:42.374Z',
    status: 'recording_ready',
    script_sha256: deliveryScriptSha ?? sha256(script),
    research_sha256: sha256(research),
    title_sha256: sha256(title),
    checks: { notion_full_script_equal: true, notion_blocks: 136 },
    notion: { page_id: 'page-id', url: 'https://www.notion.so/page-id', status: '待錄音' },
  }, null, 2)}\n`)

  fs.writeFileSync(path.join(root, 'episode-registry.json'), `${JSON.stringify({
    active_episode: episode,
    episodes: { [episode]: { status: 'in_production', slot_type: 'wed', air_date: '2026-09-09' } },
  }, null, 2)}\n`)

  const postClose = path.join(root, '.tmp', 'post-close')
  fs.mkdirSync(postClose, { recursive: true })
  const producerReceipt = receipt === undefined ? {
    schema_version: 'post-close-cowork-handoff/v1',
    episode: receiptEpisode,
    run_id: '20260911T092923Z-74332',
    checked_at: '2026-09-11T10:15:27Z',
    status: 'RESEARCH_INPUT_READY',
    prepare_exit_code: 1,
    check_exit_code: 0,
    brief_path: `${receiptEpisode}/cowork/brief.research.json`,
    cowork_execution_verified: false,
  } : receipt
  if (producerReceipt !== null) {
    fs.writeFileSync(path.join(postClose, 'cowork-handoff-latest.json'), `${JSON.stringify(producerReceipt, null, 2)}\n`)
  }
  const witness = `${JSON.stringify({ schema_version: 'post-close-witness/v1', run_id: 'raw-run' }, null, 2)}\n`
  fs.writeFileSync(path.join(postClose, 'latest.json'), witness)

  return { root, episode, postClose, witness, receiptPath: path.join(postClose, 'cowork-handoff-latest.json') }
}

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'))

test('當版來源一致時對帳不報漂移，producer 欄位與 raw witness 一字不動', (t) => {
  const fixture = makeFixture(t)
  const before = fs.readFileSync(fixture.receiptPath)
  const result = reconcileCoworkHandoffReceipt({
    podcastDir: fixture.root, episode: fixture.episode, now: new Date('2026-09-12T00:00:00Z'),
    stagedChecker: PASSING_CHECKER,
  })

  assert.equal(result.written, true)
  assert.deepEqual(result.observation.drift, [])
  assert.equal(result.observation.revalidation_required, false)
  assert.equal(result.observation.recording_ready, null, '本層沒有依據，所以是 null 不是 false')
  assert.equal(result.observation.recording_readiness_assessed, false)
  assert.equal(result.observation.state, 'OBSERVED_NO_LOCAL_DRIFT')
  assert.equal(result.observation.notion.remote_verified, false)
  assert.equal(result.observation.root_twins.script.equals_staged, true)

  const written = readJson(fixture.receiptPath)
  assert.equal(written.run_id, '20260911T092923Z-74332')
  assert.equal(written.status, 'RESEARCH_INPUT_READY')
  assert.equal(written.prepare_exit_code, 1)
  assert.equal(written.check_exit_code, 0)
  assert.equal(written.checked_at, '2026-09-11T10:15:27Z')
  // 頂層兩個欄位就看得到現況，不必讀到 delivery_reconciliation 裡面去。
  assert.equal(written.current_delivery_state, 'OBSERVED_NO_LOCAL_DRIFT')
  assert.equal(written.current_observed_at, '2026-09-12T00:00:00.000Z')

  // history 只留指標；原始 bytes 在 content-addressed object 裡，而且是**逐 byte 原文**。
  assert.equal(written.history.length, 1)
  assert.equal(written.history[0].sha256, digestOf(before))
  assert.equal(written.history[0].bytes, before.length)
  assert.equal(written.history[0].archived_by, 'reconcile:explicit')
  assert.equal('receipt' in written.history[0], false, '收據裡不內嵌舊收據，只留指標')
  assert.equal(written.history[0].path, `.tmp/post-close/${HISTORY_DIRNAME}/${HISTORY_OBJECTS_DIRNAME}/${digestOf(before)}.json`)
  assert.deepEqual(fs.readFileSync(path.join(fixture.root, written.history[0].path)), before)
  assert.equal(digestOf(historyObjectBytes(fixture, digestOf(before))), digestOf(before))

  const index = fs.readFileSync(path.join(fixture.postClose, HISTORY_DIRNAME, HISTORY_INDEX_BASENAME), 'utf8').trim().split('\n')
  assert.equal(index.length, 1)
  assert.equal(JSON.parse(index[0]).run_id, '20260911T092923Z-74332')

  assert.equal(fs.readFileSync(path.join(fixture.postClose, 'latest.json'), 'utf8'), fixture.witness)
  assert.deepEqual(
    fs.readdirSync(fixture.postClose).sort(),
    [HISTORY_DIRNAME, 'cowork-handoff-latest.json', 'latest.json'].sort(),
    '不留 tmp 殘骸、不建 lock 殘骸',
  )
})

test('稿子在交付回執之後被改過：自審、delivery receipt 與 Notion 本地宣稱全部標成過期', (t) => {
  const mutated = `${SCRIPT}\n新增一段，回執與自審都還沒看過。\n`
  const fixture = makeFixture(t, { script: mutated, reviewScript: SCRIPT, deliveryScriptSha: sha256(SCRIPT) })

  const observation = observeDeliveryReconciliation({
    podcastDir: fixture.root, episode: fixture.episode, now: new Date('2026-09-12T00:00:00Z'),
    stagedChecker: PASSING_CHECKER,
  })

  assert.equal(observation.sources.script.sha256, sha256(mutated))
  assert.equal(observation.delivery_receipt.matches_current_sources.script, false)
  assert.equal(observation.delivery_receipt.matches_current_sources.title, true)
  assert.equal(observation.delivery_receipt.fresh, false)
  assert.equal(observation.delivery_receipt.claimed_status, 'recording_ready')
  assert.equal(observation.self_review.ok, false)
  assert.ok(observation.self_review.errors.some((message) => /sources\.script\.sha256/u.test(message)))
  assert.equal(observation.notion.local_claim_fresh, false)
  assert.equal(observation.notion.local_claim.full_script_equal, true, '照實轉述本地宣稱，不改寫它')
  assert.equal(observation.notion.remote_verified, false)
  assert.ok(observation.drift.includes('delivery_receipt_script_sha_stale'))
  assert.ok(observation.drift.includes('self_review_not_bound_to_current_sources'))
  assert.equal(observation.revalidation_required, true)
})

test('writing check 失敗不得被寫成通過；checker 拋錯也記成沒驗成', (t) => {
  const fixture = makeFixture(t)
  const failing = () => ({ ok: false, errors: ['selection validation: report differs from current source replay'], check_scope: null })
  const failed = observeDeliveryReconciliation({
    podcastDir: fixture.root, episode: fixture.episode, stagedChecker: failing,
  })
  assert.equal(failed.writing_check.ok, false)
  assert.deepEqual(failed.writing_check.errors, ['selection validation: report differs from current source replay'])
  assert.ok(failed.drift.includes('writing_check_failed'))
  assert.equal(failed.revalidation_required, true)
  assert.doesNotMatch(failed.next_action, /重新產生|自動重建|regenerate/iu, 'next_action 不得暗示本層會自動重生產出物')

  const throwing = () => { throw new Error('checker 自己炸了') }
  const crashed = observeDeliveryReconciliation({
    podcastDir: fixture.root, episode: fixture.episode, stagedChecker: throwing,
  })
  assert.equal(crashed.writing_check.ran, false)
  assert.equal(crashed.writing_check.ok, null)
  assert.ok(crashed.drift.includes('writing_check_did_not_run'))
})

test('沒有 producer 收據就拒絕，並且不代生一份假收據', (t) => {
  const fixture = makeFixture(t, { receipt: null })
  assert.throws(
    () => reconcileCoworkHandoffReceipt({
      podcastDir: fixture.root, episode: fixture.episode, stagedChecker: PASSING_CHECKER,
    }),
    (error) => error instanceof CoworkReceiptError && /交接收據不存在/u.test(error.message),
  )
  assert.equal(fs.existsSync(fixture.receiptPath), false)
  assert.deepEqual(fs.readdirSync(fixture.postClose), ['latest.json'])
})

test('收據寫的是別集、或內容壞掉，一律拒絕覆寫', (t) => {
  const mismatched = makeFixture(t, { episode: 'ep55', receiptEpisode: 'ep54' })
  const before = fs.readFileSync(mismatched.receiptPath, 'utf8')
  assert.throws(
    () => reconcileCoworkHandoffReceipt({
      podcastDir: mismatched.root, episode: 'ep55', stagedChecker: PASSING_CHECKER,
    }),
    /不符/u,
  )
  assert.equal(fs.readFileSync(mismatched.receiptPath, 'utf8'), before)

  const broken = makeFixture(t)
  fs.writeFileSync(broken.receiptPath, '{ 這不是 JSON')
  assert.throws(
    () => reconcileCoworkHandoffReceipt({
      podcastDir: broken.root, episode: broken.episode, stagedChecker: PASSING_CHECKER,
    }),
    /解析失敗/u,
  )
  assert.equal(fs.readFileSync(broken.receiptPath, 'utf8'), '{ 這不是 JSON')
})

test('收據或來源是 symlink 一律拒絕，不跟著連結走出 root', (t) => {
  const fixture = makeFixture(t)
  const outside = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cowork-outside-')))
  t.after(() => fs.rmSync(outside, { recursive: true, force: true }))
  const decoy = path.join(outside, 'decoy.json')
  fs.writeFileSync(decoy, '{"episode":"ep55"}\n')

  const scriptPath = path.join(fixture.root, fixture.episode, 'cowork', 'staged', 'broadcast-script.md')
  fs.rmSync(scriptPath)
  fs.symlinkSync(decoy, scriptPath)
  assert.throws(
    () => observeDeliveryReconciliation({
      podcastDir: fixture.root, episode: fixture.episode, stagedChecker: PASSING_CHECKER,
    }),
    /symlink/u,
  )

  const other = makeFixture(t)
  fs.rmSync(other.receiptPath)
  fs.symlinkSync(decoy, other.receiptPath)
  assert.throws(
    () => reconcileCoworkHandoffReceipt({
      podcastDir: other.root, episode: other.episode, stagedChecker: PASSING_CHECKER,
    }),
    /symlink/u,
  )
  assert.equal(fs.readFileSync(decoy, 'utf8'), '{"episode":"ep55"}\n', '連結指向的檔案也沒被寫到')

  const asDirectory = makeFixture(t)
  fs.rmSync(asDirectory.receiptPath)
  fs.mkdirSync(asDirectory.receiptPath)
  assert.throws(
    () => reconcileCoworkHandoffReceipt({
      podcastDir: asDirectory.root, episode: asDirectory.episode, stagedChecker: PASSING_CHECKER,
    }),
    /必須是 regular file/u,
  )
})

test('路徑中間那一層是 symlink 也要擋——只驗最後一個檔會整個 staged 目錄被換掉', (t) => {
  const fixture = makeFixture(t)
  const outside = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cowork-outside-dir-')))
  t.after(() => fs.rmSync(outside, { recursive: true, force: true }))
  // 外面這份 staged 三件齊全且都是 regular file：只驗 leaf 的實作會照單全收，
  // 拿別棵樹的稿算出 SHA 再寫進收據。
  for (const [name, text] of [['broadcast-script.md', '別棵樹的稿'], ['research-pack.md', '別棵樹的研究'], ['title-and-description.md', '別棵樹的標題']]) {
    fs.writeFileSync(path.join(outside, name), text)
  }
  const staged = path.join(fixture.root, fixture.episode, 'cowork', 'staged')
  fs.rmSync(staged, { recursive: true })
  fs.symlinkSync(outside, staged)

  assert.throws(
    () => observeDeliveryReconciliation({
      podcastDir: fixture.root, episode: fixture.episode, stagedChecker: PASSING_CHECKER,
    }),
    (error) => error instanceof CoworkReceiptError && /symlink/u.test(error.message),
  )
})

test('隔離 replay root 的收據不進自動對帳', (t) => {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cowork-replay-')))
  t.after(() => fs.rmSync(base, { recursive: true, force: true }))
  const replayRoot = path.join(base, '.tmp', 'friday-replay-abc123', 'docs', 'self-media', 'podcast')
  fs.mkdirSync(replayRoot, { recursive: true })

  let called = false
  const result = tryAutomaticReconcile({
    podcastDir: replayRoot,
    episode: 'ep55',
    trigger: 'writing-prepare',
    reconcile: () => { called = true; return null },
  })
  assert.equal(result.status, 'skipped')
  assert.match(result.reason, /replay root/u)
  assert.equal(called, false, 'replay root 連 reconcile 都不該被叫到')
})

test('重複對帳把每一份被取代的 bytes 都留在 history，raw witness 全程不動', (t) => {
  const fixture = makeFixture(t)
  const original = fs.readFileSync(fixture.receiptPath)
  const first = reconcileCoworkHandoffReceipt({
    podcastDir: fixture.root, episode: fixture.episode, now: new Date('2026-09-12T00:00:00Z'),
    stagedChecker: PASSING_CHECKER,
  })
  const afterFirst = fs.readFileSync(fixture.receiptPath)
  const second = reconcileCoworkHandoffReceipt({
    podcastDir: fixture.root, episode: fixture.episode, now: new Date('2026-09-12T01:00:00Z'),
    stagedChecker: PASSING_CHECKER,
  })

  assert.equal(first.priorSha256, crypto.createHash('sha256').update(original).digest('hex'))
  assert.equal(second.priorSha256, crypto.createHash('sha256').update(afterFirst).digest('hex'))
  const written = readJson(fixture.receiptPath)
  assert.equal(written.history.length, 2)
  assert.equal(written.history[0].sha256, first.priorSha256)
  assert.equal(written.history[1].sha256, second.priorSha256)
  // 兩份原文都要能逐 byte 還原——包含第一輪對帳寫出去、第二輪又被取代掉的那一份。
  assert.deepEqual(historyObjectBytes(fixture, first.priorSha256), original)
  assert.deepEqual(historyObjectBytes(fixture, second.priorSha256), afterFirst)
  assert.equal(
    JSON.parse(historyObjectBytes(fixture, second.priorSha256).toString('utf8')).delivery_reconciliation.observed_at,
    '2026-09-12T00:00:00.000Z',
  )
  assert.equal(fs.readFileSync(path.join(fixture.postClose, 'latest.json'), 'utf8'), fixture.witness)
})

test('history object 被外力改過內容就整個放棄，不覆寫也不把假 bytes 當原文', (t) => {
  const fixture = makeFixture(t)
  const original = fs.readFileSync(fixture.receiptPath)
  const digest = digestOf(original)
  fs.mkdirSync(historyObjectsDir(fixture), { recursive: true })
  fs.writeFileSync(path.join(historyObjectsDir(fixture), `${digest}.json`), '{"tampered":true}\n')

  assert.throws(
    () => reconcileCoworkHandoffReceipt({
      podcastDir: fixture.root, episode: fixture.episode, stagedChecker: PASSING_CHECKER,
    }),
    /history object 內容與檔名 hash 不符/u,
  )
  assert.deepEqual(fs.readFileSync(fixture.receiptPath), original, '收據原檔一 byte 未動')
  assert.equal(fs.existsSync(path.join(fixture.postClose, RECEIPT_LOCK_DIRNAME)), false, 'lock 已釋放')
})

test('history 目錄被換成指向 root 外的 symlink 就拒絕，不把 bytes 寫出去', (t) => {
  const fixture = makeFixture(t)
  const outside = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cowork-history-outside-')))
  t.after(() => fs.rmSync(outside, { recursive: true, force: true }))
  fs.symlinkSync(outside, path.join(fixture.postClose, HISTORY_DIRNAME))
  const original = fs.readFileSync(fixture.receiptPath)

  assert.throws(
    () => reconcileCoworkHandoffReceipt({
      podcastDir: fixture.root, episode: fixture.episode, stagedChecker: PASSING_CHECKER,
    }),
    /history 目錄 路徑含 symlink/u,
  )
  assert.deepEqual(fs.readFileSync(fixture.receiptPath), original)
  assert.deepEqual(fs.readdirSync(outside), [], '一個 byte 都沒寫到 root 外面')
})

test('lock 被別人持有時只拒絕，不搶不刪、也不看 mtime', (t) => {
  const fixture = makeFixture(t)
  const lockDir = path.join(fixture.postClose, RECEIPT_LOCK_DIRNAME)
  fs.mkdirSync(lockDir)
  const stale = new Date('2000-01-01T00:00:00Z')
  fs.utimesSync(lockDir, stale, stale)
  const before = fs.readFileSync(fixture.receiptPath, 'utf8')

  assert.throws(
    () => reconcileCoworkHandoffReceipt({
      podcastDir: fixture.root, episode: fixture.episode, stagedChecker: PASSING_CHECKER,
    }),
    /另一個收據 writer 正在進行/u,
  )
  assert.equal(fs.readFileSync(fixture.receiptPath, 'utf8'), before)
  assert.equal(fs.existsSync(lockDir), true, 'lock 原樣保留，不因為看起來很舊就接管')
  assert.equal(Math.floor(fs.statSync(lockDir).mtimeMs / 1000), Math.floor(stale.getTime() / 1000))
})

test('對帳期間收據被別人改寫就整個放棄，不拿舊觀察蓋掉新收據', (t) => {
  const fixture = makeFixture(t)
  const intruder = `${JSON.stringify({
    schema_version: 'post-close-cowork-handoff/v1', episode: fixture.episode,
    run_id: 'NEWER-RUN', status: 'BLOCKED', prepare_exit_code: 2, check_exit_code: -1,
  }, null, 2)}\n`
  const racingChecker = () => {
    fs.writeFileSync(fixture.receiptPath, intruder)
    return { ok: true, errors: [] }
  }
  assert.throws(
    () => reconcileCoworkHandoffReceipt({
      podcastDir: fixture.root, episode: fixture.episode, stagedChecker: racingChecker,
    }),
    /已被別人改寫/u,
  )
  assert.equal(fs.readFileSync(fixture.receiptPath, 'utf8'), intruder)
  // 在鎖內發現 sha 變了就放棄：連 history 目錄都不該被建出來（還沒進到存檔那一步）。
  assert.deepEqual(fs.readdirSync(fixture.postClose).sort(), ['cowork-handoff-latest.json', 'latest.json'])
})

test('自動 hook 的集數閘門與吞例外行為：早於起始集只跳過，失敗只回報', (t) => {
  const fixture = makeFixture(t, { episode: 'ep54', receiptEpisode: 'ep54' })
  const before = fs.readFileSync(fixture.receiptPath, 'utf8')
  const skipped = tryAutomaticReconcile({
    podcastDir: fixture.root, episode: 'ep54', trigger: 'guard-release',
  })
  assert.equal(skipped.status, 'skipped')
  assert.match(skipped.reason, new RegExp(`ep${AUTOMATIC_RECONCILE_FIRST_EPISODE} 起才自動對帳`, 'u'))
  assert.equal(fs.readFileSync(fixture.receiptPath, 'utf8'), before, '舊集收據不被自動改寫')

  const missing = makeFixture(t, { receipt: null })
  assert.equal(tryAutomaticReconcile({
    podcastDir: missing.root, episode: missing.episode, trigger: 'writing-prepare',
  }).status, 'skipped')

  const lines = []
  const failed = reportAutomaticReconcile({
    podcastDir: fixture.root, episode: 'ep55', trigger: 'guard-release',
    log: { log: (line) => lines.push(line) },
    attempt: () => { throw new Error('對帳器不該拋，但就算拋也要被吞掉') },
  })
  assert.equal(failed.status, 'failed')
  assert.equal(lines.length, 1)
  assert.match(lines[0], /^COWORK_HANDOFF_RECONCILE_FAILED ep55 trigger=guard-release/u)
})

test('真 CLI：guard release 成功之後才對帳，對帳失敗也不影響 release 結果與封存', (t) => {
  const fixture = makeFixture(t, { receipt: null })
  const guard = (args) => spawnSync(process.execPath, [GUARD_TOOL, ...args, '--podcast-dir', fixture.root], { encoding: 'utf8' })

  const acquired = guard(['--acquire', '--episode', fixture.episode])
  assert.equal(acquired.status, 0, acquired.stderr)
  const token = /token=([0-9a-f-]+)/u.exec(acquired.stdout)[1]

  const released = guard(['--release', '--episode', fixture.episode, '--token', token])
  assert.equal(released.status, 0, released.stderr)
  const lines = released.stdout.trim().split('\n')
  assert.match(lines[0], /^COWORK_SESSION_GUARD_RELEASED/u, 'release 的成功訊息必須排在對帳之前')
  assert.match(lines[1], /^COWORK_HANDOFF_RECONCILE_SKIPPED/u)
  assert.equal(fs.existsSync(path.join(fixture.root, fixture.episode, 'cowork', '.session-lock')), false, 'lock 已封存，沒被對帳留住')
  assert.equal(
    fs.existsSync(path.join(fixture.root, fixture.episode, 'cowork', '.session-lock-released', token, 'owner')),
    true,
  )
})

test('真 CLI：guard release 成功後自動把當下觀察寫進既有收據', (t) => {
  const fixture = makeFixture(t)
  const guard = (args) => spawnSync(process.execPath, [GUARD_TOOL, ...args, '--podcast-dir', fixture.root], { encoding: 'utf8' })

  const acquired = guard(['--acquire', '--episode', fixture.episode])
  assert.equal(acquired.status, 0, acquired.stderr)
  const token = /token=([0-9a-f-]+)/u.exec(acquired.stdout)[1]
  const released = guard(['--release', '--episode', fixture.episode, '--token', token])

  assert.equal(released.status, 0, released.stderr)
  assert.match(released.stdout, /COWORK_HANDOFF_RECONCILED ep55 trigger=guard-release revalidation_required=true/u)
  const written = readJson(fixture.receiptPath)
  assert.equal(written.delivery_reconciliation.trigger, 'guard-release')
  assert.equal(written.delivery_reconciliation.recording_ready, null)
  assert.equal(written.delivery_reconciliation.recording_readiness_assessed, false)
  assert.equal(written.current_delivery_state, 'DRIFT_REVALIDATION_REQUIRED')
  assert.equal(written.current_observed_at, written.delivery_reconciliation.observed_at)
  // 這個 fixture 沒有 cowork brief，真 checker 必然過不了；重點是它照實記成沒過，
  // 而不是因為稿子在、收據在就寫成 PASS。
  assert.equal(written.delivery_reconciliation.writing_check.ok !== true, true)
  assert.equal(written.status, 'RESEARCH_INPUT_READY')
  assert.equal(written.prepare_exit_code, 1)
  assert.equal(fs.readFileSync(path.join(fixture.postClose, 'latest.json'), 'utf8'), fixture.witness)
})

test('真 CLI：writing prepare 成功之後接上同一支對帳；prepare 失敗時完全不對帳', (t) => {
  const fixture = makeFixture(t)
  const tools = path.join(fixture.root, 'tools')
  fs.mkdirSync(tools)
  for (const stub of ['check-cowork-staged.mjs', 'build-cowork-brief.mjs']) {
    fs.writeFileSync(path.join(tools, stub), `console.log(${JSON.stringify(`STUB ${stub}`)})\n`)
  }
  const run = (args) => spawnSync(process.execPath, [HANDOFF_TOOL, ...args, '--podcast-dir', fixture.root], { encoding: 'utf8' })

  const ok = run(['--episode', fixture.episode, '--phase', 'writing', '--mode', 'prepare'])
  assert.equal(ok.status, 0, ok.stderr)
  assert.match(ok.stdout, /COWORK_HANDOFF_PREPARE_PASS/u)
  assert.match(ok.stdout, /COWORK_HANDOFF_RECONCILED ep55 trigger=writing-prepare/u)
  assert.equal(readJson(fixture.receiptPath).delivery_reconciliation.trigger, 'writing-prepare')

  const beforeFailure = fs.readFileSync(fixture.receiptPath, 'utf8')
  fs.writeFileSync(path.join(tools, 'build-cowork-brief.mjs'), 'process.exit(3)\n')
  const failed = run(['--episode', fixture.episode, '--phase', 'writing', '--mode', 'prepare'])
  assert.equal(failed.status, 3)
  assert.doesNotMatch(failed.stdout, /RECONCIL/u, 'prepare 失敗就不該留下任何對帳痕跡')
  assert.equal(fs.readFileSync(fixture.receiptPath, 'utf8'), beforeFailure)
})

test('真 CLI：status 與 check 仍然零寫入，reconcile 的 dry-run 也零寫入', (t) => {
  const fixture = makeFixture(t)
  const before = fs.readFileSync(fixture.receiptPath, 'utf8')
  const run = (args) => spawnSync(process.execPath, [HANDOFF_TOOL, ...args, '--podcast-dir', fixture.root], { encoding: 'utf8' })

  const status = run(['--episode', fixture.episode, '--phase', 'writing', '--mode', 'status'])
  assert.equal(status.status, 0, status.stderr)
  assert.equal(JSON.parse(status.stdout).read_only, true)
  assert.equal(fs.readFileSync(fixture.receiptPath, 'utf8'), before)

  const tools = path.join(fixture.root, 'tools')
  fs.mkdirSync(tools)
  fs.writeFileSync(path.join(tools, 'check-cowork-staged.mjs'), 'console.log("STUB check")\n')
  const check = run(['--episode', fixture.episode, '--phase', 'writing', '--mode', 'check'])
  assert.equal(check.status, 0, check.stderr)
  assert.equal(fs.readFileSync(fixture.receiptPath, 'utf8'), before, 'check 不得被 reconcile hook 搭便車')

  const dry = run(['--episode', fixture.episode, '--mode', 'reconcile', '--dry-run'])
  assert.equal(dry.status, 0, dry.stderr)
  assert.match(dry.stdout, /COWORK_HANDOFF_RECONCILE_DRY_RUN ep55/u)
  assert.equal(fs.readFileSync(fixture.receiptPath, 'utf8'), before)
  assert.deepEqual(fs.readdirSync(fixture.postClose).sort(), ['cowork-handoff-latest.json', 'latest.json'])
})

test('真 CLI：明示 reconcile 不受 rollover 影響，但 episode 對不上就擋下', (t) => {
  const fixture = makeFixture(t, { episode: 'ep55', receiptEpisode: 'ep55' })
  // 排程已經 rollover 到下一集，收據還停在 ep55——明示指定 ep55 仍要能補對帳。
  fs.writeFileSync(path.join(fixture.root, 'episode-registry.json'), `${JSON.stringify({
    active_episode: 'ep56',
    episodes: {
      ep55: { status: 'published', slot_type: 'wed', air_date: '2026-09-09' },
      ep56: { status: 'in_production', slot_type: 'fri', air_date: '2026-09-18' },
    },
  }, null, 2)}\n`)
  const run = (args) => spawnSync(process.execPath, [HANDOFF_TOOL, ...args, '--podcast-dir', fixture.root], { encoding: 'utf8' })

  const wrong = run(['--episode', 'ep56', '--mode', 'reconcile'])
  assert.notEqual(wrong.status, 0)
  assert.match(wrong.stderr, /COWORK_HANDOFF_BLOCKED.*不符/su)

  const right = run(['--episode', 'ep55', '--mode', 'reconcile'])
  assert.equal(right.status, 0, right.stderr)
  assert.match(right.stdout, /COWORK_HANDOFF_RECONCILED ep55 revalidation_required=/u)
  assert.equal(readJson(fixture.receiptPath).delivery_reconciliation.trigger, 'explicit')
})

test('receiptPathFor 指的就是 producer 那一份，且與 raw witness 不是同一個檔', () => {
  const root = '/tmp/some-podcast-root'
  assert.equal(receiptPathFor(root), path.join(root, '.tmp', 'post-close', 'cowork-handoff-latest.json'))
  assert.notEqual(receiptPathFor(root), path.join(root, '.tmp', 'post-close', 'latest.json'))
})


// ---------------------------------------------------------------------------
// 兩個真實 writer：producer 的 python writer 與本檔的 reconcile。
// 下面這幾條一律真的把兩支程序跑起來，從**被測程序外面**看結果，不用注入假裝交錯。
// ---------------------------------------------------------------------------

test('兩個 writer 的鎖名與 history 佈局逐字相同，且 trigger 真的呼叫那支 writer', () => {
  const python = fs.readFileSync(PRODUCER_WRITER, 'utf8')
  for (const [name, value] of [
    ['RECEIPT_LOCK_DIRNAME', RECEIPT_LOCK_DIRNAME],
    ['HISTORY_DIRNAME', HISTORY_DIRNAME],
    ['HISTORY_OBJECTS_DIRNAME', HISTORY_OBJECTS_DIRNAME],
    ['HISTORY_INDEX_BASENAME', HISTORY_INDEX_BASENAME],
  ]) {
    assert.ok(python.includes(`${name} = "${value}"`), `python writer 的 ${name} 與 mjs 那側不同`)
  }
  // 常數相等只是必要條件；真正的證據是下面那兩條真併發測試。這條擋的是「改了一邊忘了另一邊」。
  assert.match(fs.readFileSync(TRIGGER_SH, 'utf8'), /tools\/lib\/write-cowork-handoff-receipt\.py/u)
})

test('producer writer 在鎖被持有時有界重試；等不到就 BUSY 且一個 byte 都不寫，不看 mtime 不接管', (t) => {
  const fixture = makeFixture(t)
  const lockDir = path.join(fixture.postClose, RECEIPT_LOCK_DIRNAME)
  fs.mkdirSync(lockDir)
  const stale = new Date('2000-01-01T00:00:00Z')
  fs.utimesSync(lockDir, stale, stale)
  const before = fs.readFileSync(fixture.receiptPath)

  const busy = runProducer(fixture, { runId: 'BUSY-RUN' })
  assert.equal(busy.status, 75, busy.stderr)
  assert.match(busy.stderr, /COWORK_HANDOFF_RECEIPT_BUSY/u)
  assert.deepEqual(fs.readFileSync(fixture.receiptPath), before, '收據一 byte 未動')
  assert.equal(fs.existsSync(lockDir), true, 'lock 原樣保留，不因為 mtime 很舊就接管')
  assert.equal(Math.floor(fs.statSync(lockDir).mtimeMs / 1000), Math.floor(stale.getTime() / 1000))
  assert.equal(fs.existsSync(path.join(fixture.postClose, HISTORY_DIRNAME)), false, '沒拿到鎖就不該建 history')
})

test('producer writer 的重試是真的在等：鎖中途釋放就接手成功，不是立刻失敗', async (t) => {
  const fixture = makeFixture(t)
  const lockDir = path.join(fixture.postClose, RECEIPT_LOCK_DIRNAME)
  fs.mkdirSync(lockDir)
  const startedAt = Date.now()
  const timer = setTimeout(() => fs.rmdirSync(lockDir), 400)
  t.after(() => clearTimeout(timer))

  const done = await new Promise((resolve) => {
    const child = spawn('/usr/bin/python3', [
      PRODUCER_WRITER, fixture.receiptPath, fixture.episode, '0', '0', 'WAITED-RUN',
    ], { stdio: ['ignore', 'pipe', 'pipe'] })
    let stderr = ''
    child.stderr.on('data', (chunk) => { stderr += chunk })
    child.on('close', (code) => resolve({ code, stderr }))
  })

  assert.equal(done.code, 0, done.stderr)
  assert.ok(Date.now() - startedAt >= 350, '它真的等了鎖，不是碰巧沒撞到')
  assert.equal(readJson(fixture.receiptPath).run_id, 'WAITED-RUN')
  assert.equal(fs.existsSync(lockDir), false)
})

test('producer 下一輪不會沖掉歷史：舊那份的原始 bytes 仍逐 byte 取得回來', (t) => {
  const fixture = makeFixture(t)
  const original = fs.readFileSync(fixture.receiptPath)

  const reconciled = reconcileCoworkHandoffReceipt({
    podcastDir: fixture.root, episode: fixture.episode, now: new Date('2026-09-12T00:00:00Z'),
    stagedChecker: PASSING_CHECKER,
  })
  const afterReconcile = fs.readFileSync(fixture.receiptPath)
  assert.equal(afterReconcile.toString('utf8').includes('delivery_reconciliation'), true)

  // producer 下一輪：整份重寫，舊 inline 內容一定不見。歷史能不能活下來是本條的唯一問題。
  const producer = runProducer(fixture, { runId: '20260914T092900Z-1' })
  assert.equal(producer.status, 0, producer.stderr)
  const now = readJson(fixture.receiptPath)
  assert.equal(now.run_id, '20260914T092900Z-1')
  assert.equal('delivery_reconciliation' in now, false, 'producer 寫的是全新一輪，不冒充已對帳')
  assert.equal(now.current_delivery_state, 'NOT_RECONCILED')
  assert.equal(now.current_observed_at, null)
  assert.equal(now.status_scope, 'research-input-handoff-only')

  // 兩份被取代過的原文都還在，而且是原始 bytes 不是重新序列化的版本。
  assert.deepEqual(historyObjectBytes(fixture, digestOf(original)), original)
  assert.deepEqual(historyObjectBytes(fixture, digestOf(afterReconcile)), afterReconcile)
  assert.equal(reconciled.archived.sha256, digestOf(original))
  assert.deepEqual(now.history.map((entry) => entry.sha256), [digestOf(original), digestOf(afterReconcile)])
  assert.deepEqual(
    now.history.map((entry) => entry.archived_by),
    ['reconcile:explicit', 'producer:20260914T092900Z-1'],
  )
  const index = fs.readFileSync(path.join(fixture.postClose, HISTORY_DIRNAME, HISTORY_INDEX_BASENAME), 'utf8')
    .trim().split('\n').map((line) => JSON.parse(line))
  assert.deepEqual(index.map((entry) => entry.sha256), [digestOf(original), digestOf(afterReconcile)])
})

test('真跨 writer：producer 在 reconcile 的觀察期間整輪寫完，reconcile 一定放棄而不是把新 run 蓋掉', (t) => {
  const fixture = makeFixture(t)
  const seeded = runProducer(fixture, { runId: 'R0' })
  assert.equal(seeded.status, 0, seeded.stderr)
  const v0 = fs.readFileSync(fixture.receiptPath)

  // 這裡用 checker hook 只是**決定時機**，寫檔的是真的另一個程序：producer 的 python
  // writer 完整跑一輪（自己拿鎖、存檔、原子替換、放鎖）。也就是說這條測的是
  // 「我讀完 SHA 之後、rename 之前，producer 換掉了整個檔」這個真實交錯，不是假裝的。
  let producerResult = null
  const producerRacesHere = () => {
    producerResult = runProducer(fixture, { runId: 'R1' })
    return { ok: true, errors: [], check_scope: 'writing-self-review-evidence' }
  }

  assert.throws(
    () => reconcileCoworkHandoffReceipt({
      podcastDir: fixture.root, episode: fixture.episode, stagedChecker: producerRacesHere,
    }),
    /已被別人改寫/u,
  )
  assert.equal(producerResult.status, 0, producerResult.stderr)

  const final = readJson(fixture.receiptPath)
  assert.equal(final.run_id, 'R1', '新 run 原封不動，沒有被舊觀察蓋回 R0')
  assert.equal('delivery_reconciliation' in final, false, 'reconcile 什麼都沒寫')
  assert.equal(final.current_delivery_state, 'NOT_RECONCILED')
  // producer 自己把 v0 的原始 bytes 存起來了，所以放棄的那一輪也沒有弄丟任何版本。
  assert.deepEqual(historyObjectBytes(fixture, digestOf(v0)), v0)
  assert.equal(fs.existsSync(path.join(fixture.postClose, RECEIPT_LOCK_DIRNAME)), false, '兩邊都把鎖放掉了')
  assert.deepEqual(
    fs.readdirSync(fixture.postClose).sort(),
    [HISTORY_DIRNAME, 'cowork-handoff-latest.json', 'latest.json'].sort(),
  )
})

test('真併發：producer 與 reconcile 同時開跑，新 run 永遠不會被舊觀察蓋回去', async (t) => {
  const outcomes = []
  // 兩支程序的啟動成本差很多（python 比 node 快），所以固定同時開跑只會量到同一種順序。
  // 用一段延遲掃描讓 producer 的寫入落在 reconcile 生命週期的不同位置。
  const delays = [0, 40, 80, 120, 160, 220]
  for (const [round, delayMs] of delays.entries()) {
    const fixture = makeFixture(t)
    const seeded = runProducer(fixture, { runId: `R0-${round}` })
    assert.equal(seeded.status, 0, seeded.stderr)
    const v0 = fs.readFileSync(fixture.receiptPath)

    const spawnBoth = [
      new Promise((resolve) => {
        setTimeout(() => {
          const child = spawn('/usr/bin/python3', [
            PRODUCER_WRITER, fixture.receiptPath, fixture.episode, '0', '0', `R1-${round}`,
          ], { stdio: ['ignore', 'pipe', 'pipe'] })
          let stderr = ''
          child.stderr.on('data', (chunk) => { stderr += chunk })
          child.on('close', (code) => resolve({ who: 'producer', code, stderr }))
        }, delayMs)
      }),
      new Promise((resolve) => {
        const child = spawn(process.execPath, [
          HANDOFF_TOOL, '--mode', 'reconcile', '--episode', fixture.episode, '--podcast-dir', fixture.root,
        ], { stdio: ['ignore', 'pipe', 'pipe'] })
        let stderr = ''
        child.stderr.on('data', (chunk) => { stderr += chunk })
        child.on('close', (code) => resolve({ who: 'reconcile', code, stderr }))
      }),
    ]
    const [producer, reconcile] = await Promise.all(spawnBoth)

    assert.equal(producer.code, 0, `producer 應該等得到鎖：${producer.stderr}`)
    const final = readJson(fixture.receiptPath)
    // 這是「不掉更新」的斷言：不管誰先誰後，最後那份的 producer 欄位一定是新那一輪，
    // 絕不會被 reconcile 拿著舊觀察改回 R0。
    assert.equal(final.run_id, `R1-${round}`, `round ${round} 掉了新 run：${JSON.stringify(final.run_id)}`)
    // reconcile 沒成功的話只准是這兩個理由，不准是靜默寫錯。
    if (reconcile.code !== 0) {
      assert.match(reconcile.stderr, /另一個收據 writer 正在進行|已被別人改寫/u, reconcile.stderr)
    }
    // 每一個曾經存在過的版本都取得回原文。
    assert.deepEqual(historyObjectBytes(fixture, digestOf(v0)), v0)
    // 沒有 tmp 殘骸、沒有鎖殘骸。
    assert.deepEqual(
      fs.readdirSync(fixture.postClose).sort(),
      [HISTORY_DIRNAME, 'cowork-handoff-latest.json', 'latest.json'].sort(),
      `round ${round} 留下殘骸`,
    )
    outcomes.push(reconcile.code === 0 ? 'reconciled' : 'aborted')
  }
  assert.equal(outcomes.length, delays.length)
  // 不斷言一定要出現哪種順序（那會變成計時器賭博）。真正被釘住的順序在上一條測試裡，
  // 這條負責的是「不管排到哪一種，最後那份都不掉更新、不留殘骸」。
  t.diagnostic(`cross-writer outcomes: ${delays.map((ms, index) => `${ms}ms=${outcomes[index]}`).join(' ')}`)
})
