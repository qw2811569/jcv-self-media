import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { DRAFT_ACCEPTANCE_SCHEMA, prepareFridayRelease, validateForecastWindow } from './prepare-friday-release.mjs'

// The roster/authority validation needs a full episode tree and is exercised
// against the real EP60 fixture elsewhere; here it is stubbed so that the
// acceptance binding, write-ahead plan, atomic writes, crash resume and the
// issuance recovery are pinned against real files.
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex')
const digest = value => sha(JSON.stringify(value))
const json = value => `${JSON.stringify(value, null, 2)}\n`
const DIR = '下週族群風向'
const MARKER = 'data-draft="true" data-release-ready="false"'
const PNGS = ['01-封面', '02-上週開獎', '03-籌碼矩陣', '04-排行'].map(name => `${DIR}/EP60-下週族群風向-${name}.png`)
const HTML = `${DIR}/EP60-下週族群風向.html`
const NOW = new Date('2026-09-25T13:00:00Z')
class Crash extends Error {}

test('EP60 週五休市：封面、card-data、contracts 均須與官方交易日曆獨立重算一致', () => {
  const selectionDate = '2026-10-02'
  const calendarBytes = fs.readFileSync(path.join(import.meta.dirname, '../ep58/下週族群風向/twse-holiday-schedule.json'))
  const policy = JSON.parse(fs.readFileSync(path.join(import.meta.dirname,
    '../data/strategy-evaluation/research-mainline-shadow-policy-v3.json')))
  const calendarKey = `research-mainline-trading-calendar-${selectionDate}.json`
  const card = { dates: { prediction_start: '2026-10-05', prediction_end: '2026-10-08',
    prediction_sessions: ['2026-10-05', '2026-10-06', '2026-10-07', '2026-10-08'],
    prediction_calendar_note: '2026-10-09 休市，觀察窗四個交易日' },
  generated_from: { [calendarKey]: sha(calendarBytes) } }
  const contracts = { window: { start: '2026-10-05', end: '2026-10-08' } }
  const calls = [{ call_id: 'EP60-2330', window: { ...contracts.window } }]
  const html = '<div class="cover-week">下週＝<span class="range">2026-10-05(Mon)–2026-10-08(Thu)</span></div>'
  const input = { selectionDate, policy, calendarBytes, card, contracts, calls, html }
  assert.deepEqual(validateForecastWindow(input), { start: '2026-10-05', end: '2026-10-08',
    sessions: card.dates.prediction_sessions, skipped_closed_dates: ['2026-10-09'] })
  assert.deepEqual(validateForecastWindow({ ...input, html: '<div class="cover-week">下週＝<span class="range">10/5 – 10/8</span></div>' }),
    { start: '2026-10-05', end: '2026-10-08', sessions: card.dates.prediction_sessions, skipped_closed_dates: ['2026-10-09'] },
    '§4.1 LOCK 指定 M/D 週期行必須可驗收')
  assert.doesNotThrow(() => validateForecastWindow({ ...input,
    html: '<div class="cover-week">下週＝<span class="range">10/05 – 10/08</span></div>' }),
    '補零的正確月日仍應通過，避免僅格式差異消耗卡片重試')
  assert.throws(() => validateForecastWindow({ ...input, html: '<div class="cover-week">下週＝<span class="range">10/5 – 10/9</span></div>' }),
    /卡面「下週＝」不是官方日曆/u)
  assert.throws(() => validateForecastWindow({ ...input,
    html: '<div class="cover-week">下週＝<span class="range">2026-10-05–2026-10-08–2026-10-09</span></div>' }),
    /卡面「下週＝」不是官方日曆/u,
    '多印錯誤第三日期不可因包含正確起訖日就通過')
  assert.throws(() => validateForecastWindow({ ...input, card: { ...card,
    dates: { ...card.dates, prediction_end: '2026-10-09' } } }), /不是官方日曆重算/u)
  assert.throws(() => validateForecastWindow({ ...input, card: { ...card,
    generated_from: { [calendarKey]: 'f'.repeat(64) } } }), /exact SHA/u)
  assert.throws(() => validateForecastWindow({ ...input, html: html.replace('2026-10-08', '2026-10-09') }),
    /卡面「下週＝」不是官方日曆/u)
})

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'friday-release-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.mkdirSync(path.join(root, 'tools'))
  fs.copyFileSync(path.join(import.meta.dirname, 'episode-types.json'), path.join(root, 'tools/episode-types.json'))
  fs.writeFileSync(path.join(root, 'episode-registry.json'), JSON.stringify({ schema_version: 1, active_episode: 'ep60', episodes: {
    ep60: { episode: 60, air_date: '2026-09-25', weekday: 'fri', slot_type: 'fri', status: 'in_production', previous_published_episode: 'ep59', exception: null },
  } }))
  const ep = path.join(root, 'ep60')
  const job = path.join(root, 'data/card-jobs/ep60')
  fs.mkdirSync(path.join(ep, DIR), { recursive: true })
  fs.mkdirSync(job, { recursive: true })
  const drafted = '2026-09-25T12:30:00.000Z'
  const roster = { episode: 'EP60', drafted_at: drafted, canonical_frozen_calls: null, calls: [{ call_id: 'EP60-2330', code: '2330' }],
    q1_research_issuance: { state: 'FROZEN', release_blocker: null } }
  const contracts = { episode: 'EP60', schema_version: 'forecast-contracts-v2', drafted_at: drafted,
    note: 'DRAFT：尚未升格。契約內容。', contracts: [{ call_id: 'EP60-2330' }] }
  const write = (rel, bytes) => fs.writeFileSync(path.join(ep, rel), bytes)
  write(HTML, `<html ${MARKER} data-drafted-at="2026-09-25"><body>cards</body></html>\n`)
  for (const png of PNGS) write(png, `png ${png}`)
  write(`${DIR}/card-data.json`, json({ episode: 'EP60', draft: true, canonical_frozen_calls_sha256: null,
    generated_from: { 'biaotai-scan.json': 'abc' }, dates: { drafted_at: drafted, prediction_start: '2026-09-29', prediction_end: '2026-10-02' } }))
  write(`${DIR}/draft-roster-projection.json`, json({ schema_version: 'friday-draft-roster-projection-v1', episode: 'EP60', drafted_at: drafted,
    draft_roster: roster, draft_contracts: contracts }))
  write('biaotai-scan.json', '{"scan":1}\n')
  const validateDraft = () => ({ roster, contracts, window: { start: '2026-09-29', end: '2026-10-02' } })
  const cur = rel => fs.existsSync(path.join(root, rel)) ? sha(fs.readFileSync(path.join(root, rel))) : null
  const acceptance = ({ reviewLine = null, mutate = a => a } = {}) => {
    const output = Object.fromEntries([HTML, ...PNGS].sort().map(rel => [rel, cur(`ep60/${rel}`)]))
    const sources = { 'ep60/biaotai-scan.json': cur('ep60/biaotai-scan.json'), 'ep60/frozen-calls.json': null,
      'ep60/forecast-contracts.json': null, 'ep60/published-calls.json': null, 'data/card-jobs/ep60/friday-release.jsonl': null,
      [`ep60/${DIR}/card-data.json`]: cur(`ep60/${DIR}/card-data.json`) }
    const projection = Object.fromEntries([`ep60/${DIR}/card-data.json`, `ep60/${DIR}/draft-roster-projection.json`].sort().map(rel => [rel, cur(rel)]))
    const value = mutate({ schema_version: DRAFT_ACCEPTANCE_SCHEMA, episode: 'ep60', attempt: 1,
      subject: digest(output), output_sha256: output, source_digest: digest(sources), source_sha256: sources,
      draft_projection: projection, draft_projection_digest: digest(projection),
      reviews: ['data/card-jobs/ep60/claude-review-1.md', 'data/card-jobs/ep60/codex-review-1.md'] })
    for (const file of value.reviews) {
      const provider = file.includes('manual-claude-attested') ? 'Claude'
        : file.includes('manual-codex-attested') ? 'Codex' : null
      fs.writeFileSync(path.join(root, file), reviewLine ?? `signed\nCARD_REVIEW_VERDICT: ACCEPT\nCARD_SUBJECT_SHA256: ${value.subject}\nCARD_SOURCE_SHA256: ${value.source_digest}\nCARD_DRAFT_PROJECTION_SHA256: ${value.draft_projection_digest}\n`
        + (provider ? `REVIEWER: ${provider}\nCARD_REVIEW_RUN_NONCE: ${'f'.repeat(32)}\n` : ''))
    }
    fs.writeFileSync(path.join(job, 'draft-acceptance-1.json'), json(value))
    return 'data/card-jobs/ep60/draft-acceptance-1.json'
  }
  const freezeCalls = []
  const freezeRunner = ({ crashAfterSnapshot = false, failIssuance = false } = {}) => () => {
    freezeCalls.push('freeze')
    const frozen = JSON.parse(fs.readFileSync(path.join(ep, 'frozen-calls.json')))
    fs.writeFileSync(path.join(ep, 'published-calls.json'), json({ published_at: null,
      card_html_sha256: sha(fs.readFileSync(path.join(ep, HTML))), calls: frozen.calls.map(row => ({ call_id: row.call_id })) }))
    if (crashAfterSnapshot) throw new Crash('killed between snapshot and issuance')
    if (failIssuance) return { code: 1, stdout: '', stderr: 'BLOCK: selection validation freeze 失敗' }
    fs.writeFileSync(path.join(ep, 'selection-validation-issuance.json'), json({ status: 'FROZEN', by: 'freeze' }))
    return { code: 0, stdout: 'FROZEN: ep60/published-calls.json', stderr: '' }
  }
  const issuanceCalls = []
  // Mirrors selection-validation: an existing issuance is only validated; a
  // missing one is frozen on the clock it is given (never backdated).
  const issuanceFreezer = ({ now }) => {
    issuanceCalls.push(now.toISOString())
    const file = path.join(ep, 'selection-validation-issuance.json')
    if (fs.existsSync(file)) return { status: JSON.parse(fs.readFileSync(file)).status, existing: true }
    const status = now.getTime() < Date.parse('2026-09-29T09:00:00+08:00') ? 'FROZEN' : 'MISSED_ISSUANCE'
    fs.writeFileSync(file, json({ status, frozen_at: now.toISOString() }))
    return { status, existing: false }
  }
  const run = (options = {}) => prepareFridayRelease({ podcastDir: root, episodeArg: 'ep60', mode: 'promote', now: NOW,
    clock: () => NOW, validateDraft, freezeRunner: freezeRunner(), issuanceFreezer, ...options })
  const receipts = () => fs.existsSync(path.join(job, 'friday-release.jsonl'))
    ? fs.readFileSync(path.join(job, 'friday-release.jsonl'), 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)) : []
  const canonicalAbsent = () => ['frozen-calls.json', 'forecast-contracts.json', 'published-calls.json']
    .every(name => !fs.existsSync(path.join(ep, name)))
  const tmpLeft = () => [ep, path.join(ep, DIR)].flatMap(dir => fs.readdirSync(dir)).filter(name => name.endsWith('.tmp'))
  return { root, ep, job, acceptance, run, freezeRunner, freezeCalls, issuanceCalls, issuanceFreezer, receipts, canonicalAbsent, tmpLeft, cur, validateDraft }
}

test('雙方接受草稿後才升格：write-ahead → 原子寫 → freeze → issuance → FROZEN；重跑冪等', t => {
  const f = fixture(t)
  const accepted = f.acceptance()
  const result = f.run({ acceptedPath: accepted })
  assert.equal(result.status, 'PREPARED', result.error)
  assert.deepEqual(f.receipts().map(r => r.stage), ['PREPARING', 'PROMOTED', 'FROZEN'])
  const [preparing, , frozen] = f.receipts()
  for (const [rel, planned] of Object.entries(preparing.outputs)) assert.equal(f.cur(rel), planned, `${rel} 不是預寫的 planned bytes`)
  assert.equal(frozen.outputs['ep60/selection-validation-issuance.json'], f.cur('ep60/selection-validation-issuance.json'))
  const html = fs.readFileSync(path.join(f.ep, HTML), 'utf8')
  assert.match(html, /data-draft="false" data-release-ready="true" data-issued-at="2026-09-25"/u)
  assert.equal(JSON.parse(fs.readFileSync(path.join(f.ep, DIR, 'card-data.json'))).draft, false)
  assert.deepEqual(f.tmpLeft(), [])
  const again = f.run({ acceptedPath: accepted })
  assert.equal(again.status, 'PREPARED', again.error)
  assert.equal(f.receipts().length, 3, '冪等重跑不得多寫收據')
  assert.equal(f.freezeCalls.length, 1, 'published 已存在就不重跑 freeze')
})

test('兩輪額度用完後的 runner 模型草稿雙確認走同一條升格', t => {
  const f = fixture(t)
  const accepted = f.acceptance({ mutate: a => ({ ...a, reviews: [`data/card-jobs/ep60/manual-claude-attested-${'f'.repeat(16)}.md`, `data/card-jobs/ep60/manual-codex-attested-${'f'.repeat(16)}.md`] }) })
  const result = f.run({ acceptedPath: accepted })
  assert.equal(result.status, 'PREPARED', result.error)
  assert.deepEqual(f.receipts().map(r => r.stage), ['PREPARING', 'PROMOTED', 'FROZEN'])
})

test('沒有雙方草稿簽收據就不升格，canonical 與收據都不寫', t => {
  const f = fixture(t)
  const result = f.run()
  assert.equal(result.status, 'BLOCKED')
  assert.match(result.error, /--accepted/u)
  assert.ok(f.canonicalAbsent())
  assert.deepEqual(f.receipts(), [])
  assert.equal(prepareFridayRelease({ podcastDir: f.root, episodeArg: 'ep60', mode: 'check', now: NOW, validateDraft: f.validateDraft }).status, 'READY')
})

test('草稿簽綁 exact bytes：簽後漂移或惡意收據一律擋在寫入前', async t => {
  const cases = [
    ['簽後改 PNG', f => fs.appendFileSync(path.join(f.ep, PNGS[2]), 'x'), /EP60-下週族群風向-03-籌碼矩陣\.png 與雙方簽的草稿 bytes 不同/u],
    ['簽後改 HTML', f => fs.appendFileSync(path.join(f.ep, HTML), '<!-- -->'), /EP60-下週族群風向\.html 與雙方簽的草稿 bytes 不同/u],
    ['簽後只改 card-data（HTML 不動）', f => {
      const file = path.join(f.ep, DIR, 'card-data.json')
      fs.writeFileSync(file, json({ ...JSON.parse(fs.readFileSync(file)), note: 'edited' }))
    }, /card-data\.json 與雙方簽的草稿 bytes 不同/u],
    ['簽後改 draft projection', f => fs.appendFileSync(path.join(f.ep, DIR, 'draft-roster-projection.json'), ' '), /draft-roster-projection\.json 與雙方簽的草稿 bytes 不同/u],
    ['簽後換版上游 scan', f => fs.writeFileSync(path.join(f.ep, 'biaotai-scan.json'), '{"scan":2}\n'), /來源 ep60\/biaotai-scan\.json 在雙方簽草稿後換版/u],
  ]
  for (const [name, drift, error] of cases) {
    await t.test(name, t2 => {
      const f = fixture(t2)
      const accepted = f.acceptance()
      drift(f)
      const result = f.run({ acceptedPath: accepted })
      assert.equal(result.status, 'BLOCKED', name)
      assert.match(result.error, error)
      assert.ok(f.canonicalAbsent(), `${name}：canonical 不得寫`)
      assert.deepEqual(f.receipts(), [], `${name}：不得寫收據`)
    })
  }
  const forged = [
    ['subject 不是 output 清單的 digest', { mutate: a => ({ ...a, subject: 'f'.repeat(64) }) }, /subject 不是其 output 清單的 digest/u],
    ['宣稱簽草稿時 frozen 已存在', { mutate: a => {
      const sources = { ...a.source_sha256, 'ep60/frozen-calls.json': 'a'.repeat(64) }
      return { ...a, source_sha256: sources, source_digest: digest(sources) }
    } }, /ep60\/frozen-calls\.json 應不存在/u],
    ['草稿簽漏 draft projection 行', { reviewLine: 'x\nCARD_REVIEW_VERDICT: ACCEPT\n' }, /沒有對同一份草稿/u],
    ['兩份都是 Claude', { mutate: a => ({ ...a, reviews: ['data/card-jobs/ep60/claude-review-1.md', 'data/card-jobs/ep60/claude-final-review-1.md'] }) }, /一份 Codex、一份 Claude/u],
    ['人工簽兩份都是 Claude', { mutate: a => ({ ...a, reviews: ['data/card-jobs/ep60/manual-claude-review.md', 'data/card-jobs/ep60/claude-review-1.md'] }) }, /一份 Codex、一份 Claude/u],
    ['人工簽檔名不是 manual-<provider>-review.md', { mutate: a => ({ ...a, reviews: ['data/card-jobs/ep60/manual-claude-review.md', 'data/card-jobs/ep60/manual-codex-review-2.md'] }) }, /一份 Codex、一份 Claude/u],
  ]
  for (const [name, options, error] of forged) {
    await t.test(name, t2 => {
      const f = fixture(t2)
      const accepted = f.acceptance(options)
      const result = f.run({ acceptedPath: accepted })
      assert.equal(result.status, 'BLOCKED', name)
      assert.match(result.error, error)
      assert.ok(f.canonicalAbsent())
      assert.deepEqual(f.receipts(), [])
    })
  }
  await t.test('HTML 有 CSS 讀 data-draft：升格會改像素', t2 => {
    const f = fixture(t2)
    fs.writeFileSync(path.join(f.ep, HTML), `<html ${MARKER} data-drafted-at="2026-09-25"><style>[data-draft="true"] body{opacity:.5}</style></html>\n`)
    const result = f.run({ acceptedPath: f.acceptance() })
    assert.equal(result.status, 'BLOCKED')
    assert.match(result.error, /data-draft 出現次數不是 1/u)
    assert.ok(f.canonicalAbsent())
  })
  for (const name of ['frozen-calls.json', 'selection-validation-issuance.json']) {
    await t.test(`${name} 已存在但沒有本 producer 收據：不覆寫`, t2 => {
      const f = fixture(t2)
      const accepted = f.acceptance()
      fs.writeFileSync(path.join(f.ep, name), '{"hand":"made"}\n')
      const result = f.run({ acceptedPath: accepted })
      assert.equal(result.status, 'BLOCKED')
      assert.match(result.error, /沒有本 producer 的收據/u)
      assert.equal(fs.readFileSync(path.join(f.ep, name), 'utf8'), '{"hand":"made"}\n')
      assert.deepEqual(f.receipts(), [])
    })
  }
})

test('三個崩潰窗口都能續跑到 FROZEN，且續寫 bytes 等於預寫的 planned', async t => {
  const reference = fixture(t)
  reference.run({ acceptedPath: reference.acceptance() })
  const planned = reference.receipts()[0].outputs
  for (const key of ['frozen', 'html', 'card']) {
    await t.test(`寫完 ${key} 後被殺`, t2 => {
      const f = fixture(t2)
      const accepted = f.acceptance()
      assert.throws(() => f.run({ acceptedPath: accepted, onWrite: written => { if (written === key) throw new Crash(key) } }), Crash)
      assert.deepEqual(f.receipts().map(r => r.stage), ['PREPARING'])
      assert.deepEqual(f.tmpLeft(), [])
      const resumed = f.run({ acceptedPath: accepted })
      assert.equal(resumed.status, 'PREPARED', resumed.error)
      assert.deepEqual(f.receipts().map(r => r.stage), ['PREPARING', 'PROMOTED', 'FROZEN'])
      assert.equal(f.receipts()[1].resumed, true)
      for (const [rel, value] of Object.entries(planned)) assert.equal(f.cur(rel), value, `${rel} 續寫後不等於 planned`)
    })
  }
  await t.test('published 已寫、issuance 未寫就被殺：依真實時鐘補凍，不靜默 PREPARED', t2 => {
    const f = fixture(t2)
    const accepted = f.acceptance()
    assert.throws(() => f.run({ acceptedPath: accepted, freezeRunner: f.freezeRunner({ crashAfterSnapshot: true }) }), Crash)
    assert.ok(fs.existsSync(path.join(f.ep, 'published-calls.json')))
    assert.equal(fs.existsSync(path.join(f.ep, 'selection-validation-issuance.json')), false)
    assert.deepEqual(f.receipts().map(r => r.stage), ['PREPARING', 'PROMOTED'])
    const late = new Date('2026-09-29T02:00:00Z') // 10:00 台北，已開盤
    const resumed = f.run({ acceptedPath: accepted, clock: () => late })
    assert.equal(resumed.status, 'PREPARED', resumed.error)
    assert.equal(resumed.issuance_status, 'MISSED_ISSUANCE', '開盤後補凍必須誠實記 MISSED，不回填')
    assert.equal(f.issuanceCalls.at(-1), late.toISOString())
    assert.equal(f.freezeCalls.length, 1, 'snapshot 已在就不重寫公開檔')
    assert.equal(f.receipts().at(-1).stage, 'FROZEN')
  })
  await t.test('freeze 只在 issuance 失敗：snapshot 保留，同輪補凍；補凍也失敗就不寫 FROZEN', t2 => {
    const f = fixture(t2)
    const accepted = f.acceptance()
    const result = f.run({ acceptedPath: accepted, freezeRunner: f.freezeRunner({ failIssuance: true }),
      issuanceFreezer: () => { throw new Error('frozen decision/policy drift') } })
    assert.equal(result.status, 'BLOCKED')
    assert.match(result.error, /issuance 無法補凍或核對/u)
    assert.notEqual(f.receipts().at(-1).stage, 'FROZEN')
    const check = prepareFridayRelease({ podcastDir: f.root, episodeArg: 'ep60', mode: 'check', now: NOW })
    assert.equal(check.status, 'PROMOTED_AWAITING_FREEZE')
  })
})

test('續跑時的漂移／惡意狀態 fail closed，不覆寫', async t => {
  const crashAfterHtml = t2 => {
    const f = fixture(t2)
    const accepted = f.acceptance()
    assert.throws(() => f.run({ acceptedPath: accepted, onWrite: key => { if (key === 'html') throw new Crash() } }), Crash)
    return { f, accepted }
  }
  await t.test('中斷後 card-data 被改成第三種內容', t2 => {
    const { f, accepted } = crashAfterHtml(t2)
    const file = path.join(f.ep, DIR, 'card-data.json')
    fs.writeFileSync(file, json({ ...JSON.parse(fs.readFileSync(file)), draft: false, note: 'hand' }))
    const bytes = fs.readFileSync(file, 'utf8')
    const result = f.run({ acceptedPath: accepted })
    assert.equal(result.status, 'BLOCKED')
    assert.match(result.error, /既不是草稿也不是 planned bytes/u)
    assert.equal(fs.readFileSync(file, 'utf8'), bytes)
  })
  await t.test('中斷後 PREPARING 收據的 planned SHA 被竄改', t2 => {
    const { f, accepted } = crashAfterHtml(t2)
    const file = path.join(f.job, 'friday-release.jsonl')
    const [entry] = f.receipts()
    entry.outputs[`ep60/${DIR}/card-data.json`] = 'b'.repeat(64)
    fs.writeFileSync(file, `${JSON.stringify(entry)}\n`)
    const result = f.run({ acceptedPath: accepted })
    assert.equal(result.status, 'BLOCKED')
    assert.match(result.error, /planned bytes 與 PREPARING 收據不同/u)
    assert.equal(JSON.parse(fs.readFileSync(path.join(f.ep, DIR, 'card-data.json'))).draft, true, '草稿不得被改寫')
  })
  await t.test('中斷後審核原文被改寫', t2 => {
    const { f, accepted } = crashAfterHtml(t2)
    fs.appendFileSync(path.join(f.root, 'data/card-jobs/ep60/codex-review-1.md'), 'later note\n')
    const result = f.run({ acceptedPath: accepted })
    assert.equal(result.status, 'BLOCKED')
    assert.match(result.error, /審核原文在升格中途被改寫/u)
  })
  await t.test('升格中斷後已開盤：不補寫事前名單', t2 => {
    const { f, accepted } = crashAfterHtml(t2)
    const result = f.run({ acceptedPath: accepted, clock: () => new Date('2026-09-29T01:00:01Z') })
    assert.equal(result.status, 'BLOCKED')
    assert.match(result.error, /已開盤/u)
    assert.equal(fs.existsSync(path.join(f.ep, 'forecast-contracts.json')), true)
    assert.equal(JSON.parse(fs.readFileSync(path.join(f.ep, DIR, 'card-data.json'))).draft, true)
  })
  await t.test('FROZEN 後 canonical 被改：fail closed，不自動撤回', t2 => {
    const f = fixture(t2)
    const accepted = f.acceptance()
    assert.equal(f.run({ acceptedPath: accepted }).status, 'PREPARED')
    fs.appendFileSync(path.join(f.ep, 'forecast-contracts.json'), ' ')
    const result = f.run({ acceptedPath: accepted })
    assert.equal(result.status, 'BLOCKED')
    assert.match(result.error, /forecast-contracts\.json 與升格收據不同/u)
    assert.equal(f.receipts().length, 3)
  })
  await t.test('FROZEN 後 issuance 被換：fail closed', t2 => {
    const f = fixture(t2)
    const accepted = f.acceptance()
    assert.equal(f.run({ acceptedPath: accepted }).status, 'PREPARED')
    fs.writeFileSync(path.join(f.ep, 'selection-validation-issuance.json'), json({ status: 'FROZEN', by: 'someone else' }))
    const result = f.run({ acceptedPath: accepted })
    assert.equal(result.status, 'BLOCKED')
    assert.match(result.error, /與 FROZEN 收據不同/u)
  })
})
