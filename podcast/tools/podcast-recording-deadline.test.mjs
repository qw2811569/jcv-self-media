import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { buildBrief, checkDraft, checkInputs, materialList, runDeadline } from './podcast-recording-deadline.mjs'
import { classifyLaneResult } from './lib/production-notify.mjs'
import { newPreviewGeneration, publishPreviewGeneration } from './lib/biaotai-preview-complete.mjs'

// 模擬一次補產：寫進自己的 generation；publish 時由包裝程式換上完成標記。
const writePreviewGeneration = (dir, episodeArg, json, md, { publish = true } = {}) => {
  const generation = newPreviewGeneration(dir, episodeArg)
  fs.writeFileSync(path.join(generation.dir, 'biaotai-scan.json'), json)
  if (md !== null) fs.writeFileSync(path.join(generation.dir, 'biaotai-scan.md'), md)
  if (publish) assert.equal(publishPreviewGeneration(dir, episodeArg, generation.id), true)
  return generation
}

const fridayEvening = new Date('2026-10-02T09:30:00Z') // 台北 10/02（五）17:30

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'recording-deadline-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  fs.writeFileSync(path.join(dir, 'episode-registry.json'), JSON.stringify({ episodes: {
    ep58: { episode: 58, air_date: '2026-09-25', slot_type: 'fri' },
    ep59: { episode: 59, air_date: '2026-09-30', slot_type: 'wed' },
    ep60: { episode: 60, air_date: '2026-10-02', slot_type: 'fri' },
  } }))
  fs.mkdirSync(path.join(dir, 'ep58'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'ep58', 'published-calls.json'), '{}')
  return dir
}

// 守門替身：記錄 acquire／release，模擬共用 writer guard。
function guardStub() {
  const log = { acquired: 0, released: 0, held: false }
  return {
    log,
    acquire: () => {
      if (log.held) throw new Error('BUSY：writer guard 已被持有')
      log.held = true; log.acquired += 1
      return { token: 'stub-token' }
    },
    release: () => { log.held = false; log.released += 1 },
  }
}

const good = '# 稿\n' + '口播'.repeat(2000)
const deps = (dir, overrides) => {
  const guard = guardStub()
  return { guard, deps: { recordingReady: () => false, biaotai: () => null, checkDraft: () => ({ ok: true, issues: [] }),
    checkInputs: () => ({ status: 'INPUTS_READY', ok: true, issues: [] }),
    acquire: guard.acquire, release: guard.release, ...overrides } }
}
const writeDraft = (dir, text) => {
  fs.mkdirSync(path.join(dir, 'ep60', 'fallback'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'ep60', 'fallback', 'fallback-draft.md'), text)
}

test('非錄音日 NOT_DUE；正常 lane 已可錄就不叫模型、不拿鎖', async (t) => {
  const dir = fixture(t)
  assert.equal((await runDeadline({ podcastDir: dir, now: new Date('2026-10-01T09:30:00Z') })).status, 'NOT_DUE')
  const { guard, deps: d } = deps(dir, { recordingReady: () => true, runModel: async () => { throw new Error('不該叫') } })
  assert.equal((await runDeadline({ podcastDir: dir, now: fridayEvening, deps: d })).status, 'NORMAL_LANE_READY')
  assert.equal(guard.log.acquired, 0)
})

test('寫好並驗收：第一次 WRITTEN 留收據；第二次自然進入只認收據相符的稿', async (t) => {
  const dir = fixture(t)
  let brief = null
  const { guard, deps: d } = deps(dir, { runModel: async (file) => { brief = fs.readFileSync(file, 'utf8'); writeDraft(dir, good); return { code: 0, group_gone: true } } })
  const first = await runDeadline({ podcastDir: dir, now: fridayEvening, deps: d })
  assert.equal(first.status, 'FALLBACK_DRAFT_WRITTEN')
  assert.equal(guard.log.released, 1, '用完要放回共用 guard')
  assert.match(brief, /四類逐類交代/u)
  assert.ok(brief.includes(`工作目錄：${dir}`), 'brief 指向注入的 podcastDir')
  const second = await runDeadline({ podcastDir: dir, now: fridayEvening, deps: { ...d, runModel: async () => { throw new Error('不該重叫') } } })
  assert.equal(second.status, 'FALLBACK_ALREADY_WRITTEN')
  // 稿件被改過：收據 SHA 不符，不能再算寫好
  fs.appendFileSync(path.join(dir, 'ep60', 'fallback', 'fallback-draft.md'), '偷改')
  const third = await runDeadline({ podcastDir: dir, now: fridayEvening, deps: { ...d, runModel: async () => { writeDraft(dir, good); return { code: 0, group_gone: true } } } })
  assert.equal(third.status, 'FALLBACK_DRAFT_WRITTEN')
  assert.ok(fs.existsSync(path.join(dir, 'ep60', 'fallback', 'fallback-draft.rejected-1.md')), '沒對上收據的舊稿要移開，不覆蓋證據')
})

test('失敗稿第二次不放行：短稿、逾時、檢查沒過都重寫；兩次都失敗就 EXHAUSTED', async (t) => {
  const dir = fixture(t)
  const { deps: d } = deps(dir)
  const short = await runDeadline({ podcastDir: dir, now: fridayEvening, deps: { ...d, runModel: async () => { writeDraft(dir, '短'); return { code: 0, group_gone: true } } } })
  assert.equal(short.status, 'FALLBACK_FAILED')
  assert.match(short.reason, /bytes/u)
  // 不刪稿，讓 runner 自然第二次進來：短稿沒有通過收據，必須重寫，不能回 ALREADY_WRITTEN
  const timeout = await runDeadline({ podcastDir: dir, now: fridayEvening, deps: { ...d, runModel: async () => { writeDraft(dir, good); return { code: 124, group_gone: true } } } })
  assert.equal(timeout.status, 'FALLBACK_FAILED')
  assert.match(timeout.reason, /model exit 124/u)
  const exhausted = await runDeadline({ podcastDir: dir, now: fridayEvening, deps: { ...d, runModel: async () => { throw new Error('不該叫第三次') } } })
  assert.equal(exhausted.status, 'FALLBACK_ATTEMPTS_EXHAUSTED')
})

test('檢查沒過 → CHECK_FAILED，第二次自然進入會重寫而不是放行', async (t) => {
  const dir = fixture(t)
  const { deps: d } = deps(dir)
  const gaps = await runDeadline({ podcastDir: dir, now: fridayEvening, deps: { ...d,
    runModel: async () => { writeDraft(dir, good); return { code: 0, group_gone: true } },
    checkDraft: () => ({ ok: false, issues: ['第二段缺週五固定單元「誰先表態」'] }) } })
  assert.equal(gaps.status, 'FALLBACK_CHECK_FAILED')
  let called = false
  const again = await runDeadline({ podcastDir: dir, now: fridayEvening, deps: { ...d,
    runModel: async () => { called = true; writeDraft(dir, good); return { code: 0, group_gone: true } } } })
  assert.equal(called, true)
  assert.equal(again.status, 'FALLBACK_DRAFT_WRITTEN')
})

test('模型程序還活著：保留共用 guard，不放鎖', async (t) => {
  const dir = fixture(t)
  const { guard, deps: d } = deps(dir, { runModel: async () => { writeDraft(dir, good); return { code: 124, group_gone: false } } })
  const alive = await runDeadline({ podcastDir: dir, now: fridayEvening, deps: d })
  assert.equal(alive.status, 'FALLBACK_GROUP_ALIVE')
  assert.equal(guard.log.released, 0)
  assert.equal(guard.log.held, true)
})

test('正常主筆持有同一把 writer guard：GUARD_BUSY，不叫模型', async (t) => {
  const dir = fixture(t)
  const { guard, deps: d } = deps(dir, { runModel: async () => { throw new Error('不該叫') } })
  guard.acquire() // 正常主筆先拿到
  const result = await runDeadline({ podcastDir: dir, now: fridayEvening, deps: d })
  assert.equal(result.status, 'GUARD_BUSY')
})

test('原料清單只認存在的檔；週三備援也要跑正文檢查', (t) => {
  const dir = fixture(t)
  const list = materialList(dir, { episodeArg: 'ep60', slotType: 'fri', airDate: '2026-10-02' })
  assert.equal(list.find((m) => m.rel === 'ep58/published-calls.json').exists, true)
  assert.equal(list.find((m) => m.rel === 'ep60/holdings-source.md').exists, false)
  assert.match(buildBrief(dir, { episodeArg: 'ep59', slotType: 'wed', airDate: '2026-09-30' }, []), /check-fixed-units\.mjs ep59/u)
})

test('週三亂稿：12,000 bytes 但零段落，正文檢查 CLI 必須 BLOCK；正式族群榜缺件時是輸入問題不是稿子問題', (t) => {
  // 自建 ep59 的 registry 與最小正式族群榜：不讀工作樹裡沒進版本的 ep59/sector-board.json，
  // 否則 hosted CI 上 CLI 會正確回 INPUT_UNAVAILABLE，這條就變成在測環境（Codex R8 F2 修好後才露出）。
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wed-garbage-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.cpSync(import.meta.dirname, path.join(root, 'tools'), { recursive: true,
    filter: (src) => !/\.test\.mjs$|__pycache__|\/fixtures?\//u.test(src) })
  fs.writeFileSync(path.join(root, 'episode-registry.json'), JSON.stringify({ schema_version: 1, active_episode: 'ep59', episodes: {
    ep59: { episode: 59, air_date: '2026-09-30', weekday: 'wed', slot_type: 'wed', previous_published_episode: 'ep58', status: 'in_production', exception: null },
  } }))
  const board = path.join(root, 'ep59/sector-board.json')
  fs.mkdirSync(path.dirname(board), { recursive: true })
  fs.writeFileSync(board, JSON.stringify({
    rows: [{ security: { stock_id: '2330', name: '台積電' } }, { security: { stock_id: '2303', name: '聯電' } }],
    board: { strong_row_ids: ['2330'], weak_row_ids: ['2303'] },
  }))
  const file = path.join(root, 'garbage.md')
  fs.writeFileSync(file, '亂'.repeat(4000))
  const check = () => spawnSync(process.execPath, [path.join(root, 'tools/check-fixed-units.mjs'), 'ep59', '--script', file, '--apply-anyway'], { encoding: 'utf8' })
  const run = check()
  assert.equal(run.status, 1, run.stdout + run.stderr)
  assert.match(run.stdout, /BLOCK/u)
  assert.doesNotMatch(run.stdout, /INPUT_UNAVAILABLE/u)
  fs.rmSync(board)
  const missing = check()
  assert.equal(missing.status, 3, missing.stdout + missing.stderr)
  assert.match(missing.stdout, /INPUT_UNAVAILABLE ep59 wed/u)
})

test('通知分類：寫好歸本人；失敗、程序未結束、次數用完歸 Code；缺段兩邊都要看', () => {
  assert.equal(classifyLaneResult('deadline', { status: 'FALLBACK_DRAFT_WRITTEN', draft: 'ep60/fallback/fallback-draft.md' }).owner, '本人（可錄備援稿）')
  for (const status of ['FALLBACK_FAILED', 'FALLBACK_GROUP_ALIVE', 'FALLBACK_ATTEMPTS_EXHAUSTED']) {
    assert.equal(classifyLaneResult('deadline', { status, model_exit: 1 }).owner, 'Code（備援稿失敗）', status)
  }
  assert.equal(classifyLaneResult('deadline', { status: 'FALLBACK_CHECK_FAILED', draft: 'x', check_issues: ['缺'] }).owner, '本人＋Code（備援稿有缺段）')
  assert.equal(classifyLaneResult('deadline', { status: 'GUARD_BUSY' }), null)
})

// Codex R4 F1：成功之後原料更正（本人補持倉），舊收據不能沿用。
test('成功後原料更正：第二次自然進入要重寫，不回 ALREADY_WRITTEN', async (t) => {
  const dir = fixture(t)
  const { deps: d } = deps(dir)
  let runs = 0
  const model = async () => { runs += 1; writeDraft(dir, good); return { code: 0, group_gone: true } }
  assert.equal((await runDeadline({ podcastDir: dir, now: fridayEvening, deps: { ...d, runModel: model } })).status, 'FALLBACK_DRAFT_WRITTEN')
  fs.mkdirSync(path.join(dir, 'ep60'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'ep60', 'holdings-source.md'), '# 持倉更正\n本人 10/02 補充：九月三十日之後另有一筆賣出。\n')
  const again = await runDeadline({ podcastDir: dir, now: fridayEvening, deps: { ...d, runModel: model } })
  assert.equal(again.status, 'FALLBACK_DRAFT_WRITTEN')
  assert.equal(runs, 2, '原料改了要重新寫、重新驗')
})

// Codex R5 F1：檢查程式實際讀的榜單 JSON（正式／早版）換了，成功收據也要失效。早版換榜＝發布新的 generation。
test('成功後只換榜單 JSON：第二次自然進入要重寫重驗', async (t) => {
  const swaps = {
    正式榜: (dir, name) => fs.writeFileSync(path.join(dir, 'ep60', 'biaotai-scan.json'), `{"main_ranking":[{"stock_id":"2379","name":"${name}"}]}\n`),
    早版: (dir, name) => writePreviewGeneration(dir, 'ep60', `{"main_ranking":[{"stock_id":"2379","name":"${name}"}]}\n`, '| 早版 |\n'),
  }
  for (const [label, swap] of Object.entries(swaps)) {
    const dir = fixture(t)
    const { deps: d } = deps(dir)
    fs.mkdirSync(path.join(dir, 'ep60'), { recursive: true })
    swap(dir, '瑞昱')
    let runs = 0
    const model = async () => { runs += 1; writeDraft(dir, good); return { code: 0, group_gone: true } }
    assert.equal((await runDeadline({ podcastDir: dir, now: fridayEvening, deps: { ...d, runModel: model } })).status, 'FALLBACK_DRAFT_WRITTEN')
    swap(dir, '矽創')
    await runDeadline({ podcastDir: dir, now: fridayEvening, deps: { ...d, runModel: model } })
    assert.equal(runs, 2, label)
  }
})

// Codex R6 新 F1：成功收據不能代替正文 gate。規則檔（episode-types 等）改版讓同一份稿不合格時，
// 收據與原料指紋都沒變，捷徑也要當場重驗、擋下重寫。真 CLI 的端到端見證見 R7 r7-claude-f1-witness.mjs。
test('成功後規則改版、同一份稿現在不合格：捷徑當場重驗，不回 ALREADY_WRITTEN', async (t) => {
  const dir = fixture(t)
  let verdict = { ok: true, issues: [] }
  let checks = 0
  const { deps: d } = deps(dir, { checkDraft: () => { checks += 1; return verdict } })
  let runs = 0
  const model = async () => { runs += 1; writeDraft(dir, good); return { code: 0, group_gone: true } }
  const tick = () => runDeadline({ podcastDir: dir, now: fridayEvening, deps: { ...d, runModel: model } })
  assert.equal((await tick()).status, 'FALLBACK_DRAFT_WRITTEN')
  assert.equal((await tick()).status, 'FALLBACK_ALREADY_WRITTEN')
  assert.equal(checks, 2, '捷徑也要跑一次正文 gate')
  assert.equal(runs, 1)
  verdict = { ok: false, issues: ['第一段：缺必備段落'] }
  const again = await tick()
  assert.equal(again.status, 'FALLBACK_CHECK_FAILED')
  assert.deepEqual(again.stale_receipt_issues, ['第一段：缺必備段落'])
  assert.equal(runs, 2, '舊稿現在不合格就重寫')
})

// Codex R7 新 F1：檢查程式自己壞掉（崩潰、語法錯、逾時）不是稿不合格。舊版把它當 CHECK_FAILED，
// 重叫模型、燒光次數，修好檢查器後同一份合格稿也救不回來（EXHAUSTED）。這裡用真的 check-fixed-units
// 子程序，在它 import 的 helper 注入故障；模型是 callback。
const realFriday = (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'deadline-checker-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.cpSync(import.meta.dirname, path.join(root, 'tools'), { recursive: true,
    filter: (src) => !/\.test\.mjs$|__pycache__|\/fixtures?\//u.test(src) })
  const put = (rel, doc) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true })
    fs.writeFileSync(path.join(root, rel), JSON.stringify(doc))
  }
  put('episode-registry.json', { schema_version: 1, active_episode: 'ep62', episodes: {
    ep60: { episode: 60, air_date: '2026-10-02', weekday: 'fri', slot_type: 'fri', previous_published_episode: 'ep58', status: 'published', exception: null },
    ep62: { episode: 62, air_date: '2026-10-09', weekday: 'fri', slot_type: 'fri', previous_published_episode: 'ep60', status: 'in_production', exception: null },
  } })
  put('ep60/published-calls.json', { calls: [] })
  put('ep60/event-forward-register.json', { events: [] })
  put('ep62/biaotai-scan.json', { episode_contract: { episode: 'ep62' }, market_calendar: { selection_slot_date: '2026-10-09' },
    main_ranking: [{ stock_id: '2379', name: '瑞昱' }], expressed_ranking: [], flow_out_ranking: [], divergence_ranking: [] })
  fs.mkdirSync(path.join(root, 'ep62/cowork'), { recursive: true })
  const helper = path.join(root, 'tools/lib/episode-contract.mjs')
  const original = fs.readFileSync(helper, 'utf8')
  const faults = { crash: '\nthrow new Error("CHECKER_DOWN");\n', syntax: '\nexport const BROKEN = ;\n',
    timeout: '\nawait new Promise((resolve) => setTimeout(resolve, 8000));\n' }
  return { root, break: (mode) => fs.writeFileSync(helper, original + faults[mode]), repair: () => fs.writeFileSync(helper, original) }
}
const fridayScript = `## 第一段｜大盤週報
下週法說沒有。下週營收沒有。下週除息沒有。下週美國沒有大事。
## 第二段｜開獎
誰先表態。瑞昱。
## 第三段｜持倉
${'本人確認這週沒有新的交易，維持原來的持倉條件。'.repeat(110)}
`
const ep62Evening = new Date('2026-10-09T17:30:00+08:00')
const realTick = (root, onModel) => runDeadline({ podcastDir: root, now: ep62Evening, deps: {
  recordingReady: () => false, biaotai: () => null,
  checkDraft: (dir, target, draft) => checkDraft(dir, target, draft, { timeoutMs: 3000 }),
  checkInputs: (dir, target) => checkInputs(dir, target, { timeoutMs: 3000 }),
  runModel: async () => { onModel(); return { code: 0, group_gone: true } } } })
const fallbackFile = (root, name) => path.join(root, 'ep62/fallback', name)

for (const mode of ['crash', 'syntax', 'timeout']) {
  test(`檢查器${mode}：已寫好的稿不重寫、不扣次數，修好後照常認`, async (t) => {
    const fx = realFriday(t)
    let runs = 0
    const model = () => { runs += 1; fs.writeFileSync(fallbackFile(fx.root, 'fallback-draft.md'), fridayScript) }
    assert.equal((await realTick(fx.root, model)).status, 'FALLBACK_DRAFT_WRITTEN')
    fx.break(mode)
    const broken = await realTick(fx.root, model)
    assert.equal(broken.status, 'FALLBACK_CHECKER_ERROR', JSON.stringify(broken))
    assert.equal(runs, 1, '檢查器壞掉不能叫模型')
    const receipt = JSON.parse(fs.readFileSync(fallbackFile(fx.root, 'receipt.json'), 'utf8'))
    assert.equal(receipt.status, 'FALLBACK_DRAFT_WRITTEN')
    assert.equal(receipt.attempts, 1)
    assert.equal(fs.existsSync(fallbackFile(fx.root, 'fallback-draft.rejected-1.md')), false, '合格稿不能被搬走')
    fx.repair()
    assert.equal((await realTick(fx.root, model)).status, 'FALLBACK_ALREADY_WRITTEN')
    assert.equal(runs, 1)
  })

  test(`檢查器${mode}：剛寫完就碰上，稿留成待驗；修好後只重驗、不重寫`, async (t) => {
    const fx = realFriday(t)
    let runs = 0
    const model = () => { runs += 1; fs.writeFileSync(fallbackFile(fx.root, 'fallback-draft.md'), fridayScript) }
    fx.break(mode)
    const first = await realTick(fx.root, model)
    assert.equal(first.status, 'FALLBACK_CHECKER_ERROR', JSON.stringify(first))
    assert.equal(first.pending_verify, true)
    assert.equal(JSON.parse(fs.readFileSync(fallbackFile(fx.root, 'receipt.json'), 'utf8')).status, 'FALLBACK_PENDING_VERIFY')
    assert.equal((await realTick(fx.root, model)).status, 'FALLBACK_CHECKER_ERROR')
    assert.equal(runs, 1, '還壞著也只重驗')
    fx.repair()
    const verified = await realTick(fx.root, model)
    assert.equal(verified.status, 'FALLBACK_DRAFT_WRITTEN')
    assert.equal(verified.verified_after_checker_error, true)
    const receipt = JSON.parse(fs.readFileSync(fallbackFile(fx.root, 'receipt.json'), 'utf8'))
    assert.equal(receipt.status, 'FALLBACK_DRAFT_WRITTEN')
    assert.equal(receipt.attempts, 1, '模型只呼叫過一次')
    assert.equal((await realTick(fx.root, model)).status, 'FALLBACK_ALREADY_WRITTEN')
    assert.equal(runs, 1)
  })
}

test('對照：真 CLI 判內容不合格時仍是 CHECK_FAILED、照常重寫（不能一律當檢查器故障）', async (t) => {
  const fx = realFriday(t)
  let runs = 0
  const bad = fridayScript.replace('誰先表態。瑞昱。', '下週再說。')
  const model = () => { runs += 1; fs.writeFileSync(fallbackFile(fx.root, 'fallback-draft.md'), bad) }
  const first = await realTick(fx.root, model)
  assert.equal(first.status, 'FALLBACK_CHECK_FAILED', JSON.stringify(first))
  assert.ok(first.check_issues.some((issue) => issue.includes('誰先表態')), first.check_issues.join('\n'))
  assert.equal((await realTick(fx.root, model)).status, 'FALLBACK_CHECK_FAILED')
  assert.equal(runs, 2, '內容不合格要重寫')
})

// Codex R8 F1：結果檔要綁本次目標的集數、集型、播出日。寫稿期間 registry 被改（例：播出日移到下週），
// CLI 會照新契約正常跑完並給結果——那個結果不是本次目標的驗收，不能算數；稿留待驗、不扣次數。
test('檢查契約漂移：寫稿期間 registry 播出日被改，結果不算數，稿留待驗', async (t) => {
  const fx = realFriday(t)
  let runs = 0
  const registryFile = path.join(fx.root, 'episode-registry.json')
  const model = () => {
    runs += 1
    fs.writeFileSync(fallbackFile(fx.root, 'fallback-draft.md'), fridayScript)
    const registry = JSON.parse(fs.readFileSync(registryFile, 'utf8'))
    registry.episodes.ep62 = { ...registry.episodes.ep62, air_date: '2026-10-16' }
    fs.writeFileSync(registryFile, JSON.stringify(registry))
  }
  const result = await realTick(fx.root, model)
  assert.equal(result.status, 'FALLBACK_CHECKER_ERROR', JSON.stringify(result))
  assert.equal(result.pending_verify, true)
  assert.ok(result.check_issues.some((issue) => issue.includes('檢查契約與本次目標不符')), result.check_issues.join('\n'))
  assert.equal(runs, 1)
})

// Codex R8 F2：驗收母體壞掉是輸入問題。舊版當稿不合格重寫、燒光次數，修好輸入也救不回來。
test('前集開獎名單壞掉：不叫模型、不扣次數、不動稿；修好後回已寫好', async (t) => {
  const fx = realFriday(t)
  let runs = 0
  const model = () => { runs += 1; fs.writeFileSync(fallbackFile(fx.root, 'fallback-draft.md'), fridayScript) }
  assert.equal((await realTick(fx.root, model)).status, 'FALLBACK_DRAFT_WRITTEN')
  const register = path.join(fx.root, 'ep60/event-forward-register.json')
  const original = fs.readFileSync(register, 'utf8')
  fs.writeFileSync(register, '{broken')
  const broken = await realTick(fx.root, model)
  assert.equal(broken.status, 'FALLBACK_INPUT_UNAVAILABLE', JSON.stringify(broken))
  assert.ok(broken.check_issues.some((issue) => issue.includes('event-forward-register.json')), broken.check_issues.join('\n'))
  assert.equal(runs, 1, '輸入壞掉不能叫模型')
  const receipt = JSON.parse(fs.readFileSync(fallbackFile(fx.root, 'receipt.json'), 'utf8'))
  assert.equal(receipt.status, 'FALLBACK_DRAFT_WRITTEN')
  assert.equal(receipt.attempts, 1)
  assert.equal(fs.existsSync(fallbackFile(fx.root, 'fallback-draft.rejected-1.md')), false)
  fs.writeFileSync(register, original)
  assert.equal((await realTick(fx.root, model)).status, 'FALLBACK_ALREADY_WRITTEN')
  assert.equal(runs, 1)
})

test('一開始就沒有誰先表態榜：先判輸入，完全不叫模型、不留收據', async (t) => {
  const fx = realFriday(t)
  fs.rmSync(path.join(fx.root, 'ep62/biaotai-scan.json'))
  let runs = 0
  const result = await realTick(fx.root, () => { runs += 1 })
  assert.equal(result.status, 'FALLBACK_INPUT_UNAVAILABLE', JSON.stringify(result))
  assert.equal(runs, 0)
  assert.equal(fs.existsSync(fallbackFile(fx.root, 'receipt.json')), false)
})

// 已寫好後輸入檔一改，指紋變了、捷徑不成立，改由寫稿前的輸入預檢擋下。捷徑裡的 INPUT_UNAVAILABLE 分支
// 另由下面「檢查器與原料同時壞」那條測試覆蓋（Codex R9 N4）。
test('已寫好後前集預告檔壞掉：寫稿前輸入預檢擋下，不重寫、收據不動', async (t) => {
  const fx = realFriday(t)
  const companion = path.join(fx.root, 'ep60/每週台股大小事/editorial.json')
  fs.mkdirSync(path.dirname(companion), { recursive: true })
  fs.writeFileSync(companion, JSON.stringify({ slots: [] }))
  let runs = 0
  const model = () => { runs += 1; fs.writeFileSync(fallbackFile(fx.root, 'fallback-draft.md'), fridayScript) }
  assert.equal((await realTick(fx.root, model)).status, 'FALLBACK_DRAFT_WRITTEN')
  fs.writeFileSync(companion, '{"slots": "broken"}')
  const again = await realTick(fx.root, model)
  assert.equal(again.status, 'FALLBACK_INPUT_UNAVAILABLE', JSON.stringify(again))
  assert.equal(runs, 1)
  assert.equal(JSON.parse(fs.readFileSync(fallbackFile(fx.root, 'receipt.json'), 'utf8')).status, 'FALLBACK_DRAFT_WRITTEN')
})

test('寫稿途中輸入被弄壞：稿存待驗、狀態是輸入不可用；修好後只重驗', async (t) => {
  const fx = realFriday(t)
  const register = path.join(fx.root, 'ep60/event-forward-register.json')
  const original = fs.readFileSync(register, 'utf8')
  let runs = 0
  const model = () => {
    runs += 1
    fs.writeFileSync(fallbackFile(fx.root, 'fallback-draft.md'), fridayScript)
    fs.writeFileSync(register, '{broken')
  }
  const first = await realTick(fx.root, model)
  assert.equal(first.status, 'FALLBACK_INPUT_UNAVAILABLE', JSON.stringify(first))
  assert.equal(first.pending_verify, true)
  assert.equal(JSON.parse(fs.readFileSync(fallbackFile(fx.root, 'receipt.json'), 'utf8')).status, 'FALLBACK_PENDING_VERIFY')
  fs.writeFileSync(register, original)
  const verified = await realTick(fx.root, model)
  assert.equal(verified.status, 'FALLBACK_DRAFT_WRITTEN', JSON.stringify(verified))
  assert.equal(runs, 1)
})


// ── Codex R9 N1–N4 ───────────────────────────────────────────────
test('N1：集數／集型／播出日都不變、只改集型的段落規則，同一份稿不得在新規則下放行', async (t) => {
  const fx = realFriday(t)
  const typesFile = path.join(fx.root, 'tools/episode-types.json')
  const original = fs.readFileSync(typesFile, 'utf8')
  const script = fridayScript.replace('大盤週報', '甲').replace('開獎', '乙').replace('持倉', '丙')
  let runs = 0
  const model = () => {
    runs += 1
    fs.writeFileSync(fallbackFile(fx.root, 'fallback-draft.md'), script)
    const types = JSON.parse(original)
    types.types.fri.segment_roles.forEach((role, i) => { role.heading_lint_any_of = [['甲', '乙', '丙'][i] ?? '丁'] })
    fs.writeFileSync(typesFile, `${JSON.stringify(types, null, 2)}\n`)
  }
  const first = await realTick(fx.root, model)
  assert.notEqual(first.status, 'FALLBACK_DRAFT_WRITTEN', JSON.stringify(first))
  assert.equal(first.status, 'FALLBACK_CHECKER_ERROR', JSON.stringify(first))
  assert.ok(first.check_issues.some((issue) => issue.includes('檢查契約與本次目標不符')), first.check_issues.join('\n'))
  assert.equal(JSON.parse(fs.readFileSync(fallbackFile(fx.root, 'receipt.json'), 'utf8')).status, 'FALLBACK_PENDING_VERIFY')
  // 規則改回原版：同一份稿照原契約重驗，不合格就是不合格。
  fs.writeFileSync(typesFile, original)
  const settled = await realTick(fx.root, () => { runs += 1 })
  assert.notEqual(settled.status, 'FALLBACK_DRAFT_WRITTEN', JSON.stringify(settled))
  assert.equal(JSON.parse(fs.readFileSync(fallbackFile(fx.root, 'receipt.json'), 'utf8')).status !== 'FALLBACK_DRAFT_WRITTEN', true)
})

test('N2：沒有任何誰先表態榜，但備援補產得出來：同一個 tick 補產後寫好稿', async (t) => {
  const fx = realFriday(t)
  const scan = fs.readFileSync(path.join(fx.root, 'ep62/biaotai-scan.json'))
  fs.rmSync(path.join(fx.root, 'ep62/biaotai-scan.json'))
  let produced = 0
  let runs = 0
  const result = await runDeadline({ podcastDir: fx.root, now: ep62Evening, deps: {
    recordingReady: () => false,
    biaotai: (dir, target) => {
      produced += 1
      writePreviewGeneration(dir, target.episodeArg, scan, '| 瑞昱 |\n')
      return { status: 'PREVIEW_WRITTEN' }
    },
    checkDraft: (dir, target, draft) => checkDraft(dir, target, draft, { timeoutMs: 3000 }),
    checkInputs: (dir, target) => checkInputs(dir, target, { timeoutMs: 3000 }),
    runModel: async () => { runs += 1; fs.writeFileSync(fallbackFile(fx.root, 'fallback-draft.md'), fridayScript); return { code: 0, group_gone: true } },
  } })
  assert.equal(produced, 1)
  assert.equal(result.status, 'FALLBACK_DRAFT_WRITTEN', JSON.stringify(result))
  assert.equal(runs, 1)
})

test('N2：沒有誰先表態榜、補產也失敗：不叫模型、不扣次數、不動舊稿', async (t) => {
  const fx = realFriday(t)
  fs.rmSync(path.join(fx.root, 'ep62/biaotai-scan.json'))
  fs.mkdirSync(path.dirname(fallbackFile(fx.root, 'fallback-draft.md')), { recursive: true })
  fs.writeFileSync(fallbackFile(fx.root, 'fallback-draft.md'), 'older draft\n')
  let produced = 0
  let runs = 0
  const result = await runDeadline({ podcastDir: fx.root, now: ep62Evening, deps: {
    recordingReady: () => false,
    biaotai: () => { produced += 1; return { status: 'FAILED' } },
    checkDraft: (dir, target, draft) => checkDraft(dir, target, draft, { timeoutMs: 3000 }),
    checkInputs: (dir, target) => checkInputs(dir, target, { timeoutMs: 3000 }),
    runModel: async () => { runs += 1; return { code: 0, group_gone: true } },
  } })
  assert.equal(produced, 1)
  assert.equal(result.status, 'FALLBACK_INPUT_UNAVAILABLE', JSON.stringify(result))
  assert.equal(result.biaotai_preview_rc, 'FAILED')
  assert.equal(runs, 0)
  assert.equal(fs.existsSync(fallbackFile(fx.root, 'receipt.json')), false)
  assert.equal(fs.readFileSync(fallbackFile(fx.root, 'fallback-draft.md'), 'utf8'), 'older draft\n')
})

const realWednesday = (t, board) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'deadline-wed-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.cpSync(import.meta.dirname, path.join(root, 'tools'), { recursive: true,
    filter: (src) => !/\.test\.mjs$|__pycache__|\/fixtures?\//u.test(src) })
  fs.writeFileSync(path.join(root, 'episode-registry.json'), JSON.stringify({ schema_version: 1, active_episode: 'ep63', episodes: {
    ep62: { episode: 62, air_date: '2026-10-09', weekday: 'fri', slot_type: 'fri', previous_published_episode: 'ep61', status: 'published', exception: null },
    ep63: { episode: 63, air_date: '2026-10-14', weekday: 'wed', slot_type: 'wed', previous_published_episode: 'ep62', status: 'in_production', exception: null },
  } }))
  fs.mkdirSync(path.join(root, 'ep63/cowork'), { recursive: true })
  fs.writeFileSync(path.join(root, 'ep63/sector-board.json'), board)
  return root
}

test('N3：族群榜是合法 JSON 但格式壞掉（null、rows 不是陣列、代表 id 指不到列）：當輸入不可用，不叫模型、不扣次數', async (t) => {
  const cases = {
    'null 根節點': 'null',
    'rows 不是陣列': JSON.stringify({ rows: {}, board: { strong_row_ids: ['2330'], weak_row_ids: ['2303'] } }),
    '代表 id 指不到列': JSON.stringify({ rows: [{ security: { stock_id: '2330', name: '台積電' } }], board: { strong_row_ids: ['2330'], weak_row_ids: ['9999'] } }),
  }
  for (const [label, board] of Object.entries(cases)) {
    const root = realWednesday(t, board)
    let runs = 0
    const result = await runDeadline({ podcastDir: root, now: new Date('2026-10-14T17:30:00+08:00'), deps: {
      recordingReady: () => false, biaotai: () => null,
      checkDraft: (dir, target, draft) => checkDraft(dir, target, draft, { timeoutMs: 3000 }),
      checkInputs: (dir, target) => checkInputs(dir, target, { timeoutMs: 3000 }),
      runModel: async () => { runs += 1; return { code: 0, group_gone: true } },
    } })
    assert.equal(result.status, 'FALLBACK_INPUT_UNAVAILABLE', `${label}: ${JSON.stringify(result)}`)
    assert.ok(result.check_issues.some((issue) => issue.includes('ep63/sector-board.json')), `${label}: ${result.check_issues.join('\n')}`)
    assert.equal(runs, 0, label)
    assert.equal(fs.existsSync(path.join(root, 'ep63/fallback/receipt.json')), false, label)
  }
})

test('N4：寫稿時檢查器與原料同時壞，之後只修好檢查器：捷徑回輸入不可用，待驗收據一個 byte 都不動', async (t) => {
  const fx = realFriday(t)
  const register = path.join(fx.root, 'ep60/event-forward-register.json')
  fs.writeFileSync(register, '{broken')
  fx.break('crash')
  let runs = 0
  const model = () => { runs += 1; fs.writeFileSync(fallbackFile(fx.root, 'fallback-draft.md'), fridayScript) }
  const first = await realTick(fx.root, model)
  assert.equal(first.status, 'FALLBACK_CHECKER_ERROR', JSON.stringify(first))
  const receiptFile = fallbackFile(fx.root, 'receipt.json')
  const pending = fs.readFileSync(receiptFile)
  assert.equal(JSON.parse(pending).status, 'FALLBACK_PENDING_VERIFY')
  fx.repair()
  const second = await realTick(fx.root, model)
  assert.equal(second.status, 'FALLBACK_INPUT_UNAVAILABLE', JSON.stringify(second))
  assert.ok(second.check_issues.some((issue) => issue.includes('event-forward-register.json')), second.check_issues.join('\n'))
  assert.deepEqual(fs.readFileSync(receiptFile), pending, '待驗收據不得被改成不合格')
  assert.equal(runs, 1)
})


// ── Codex R10 H1、H2 ─────────────────────────────────────────────
const withRegistry = (root, mutate) => {
  const file = path.join(root, 'episode-registry.json')
  const registry = JSON.parse(fs.readFileSync(file, 'utf8'))
  mutate(registry)
  fs.writeFileSync(file, JSON.stringify(registry))
}

test('H1：本集三欄與集型都不變，但「上一個週五」的候選列被改（勝出者換掉或插入新候選）：不得放行', async (t) => {
  const cases = {
    勝出者改到未來: (registry) => { registry.episodes.ep60.air_date = '2026-10-16' },
    插入更早的候選: (registry) => {
      registry.episodes.ep58 = { episode: 58, air_date: '2026-09-25', weekday: 'fri', slot_type: 'fri', previous_published_episode: 'ep56', status: 'published', exception: null }
    },
  }
  for (const [label, mutate] of Object.entries(cases)) {
    const fx = realFriday(t)
    let runs = 0
    const model = () => { runs += 1; fs.writeFileSync(fallbackFile(fx.root, 'fallback-draft.md'), fridayScript); withRegistry(fx.root, mutate) }
    const result = await realTick(fx.root, model)
    assert.equal(result.status, 'FALLBACK_CHECKER_ERROR', `${label}: ${JSON.stringify(result)}`)
    assert.ok(result.check_issues.some((issue) => issue.includes('檢查契約與本次目標不符')), label)
    assert.equal(runs, 1, label)
  }
})

test('H1：只是重排 registry 的集數順序（內容相同）：驗收身分不變，照常寫好', async (t) => {
  const fx = realFriday(t)
  // 至少兩個前集候選，重排才真的改變順序；只有一個候選時這條測試對排序沒有鑑別力。
  withRegistry(fx.root, (registry) => {
    registry.episodes.ep58 = { episode: 58, air_date: '2026-09-25', weekday: 'fri', slot_type: 'fri', previous_published_episode: 'ep56', status: 'published', exception: null }
  })
  const model = () => {
    fs.writeFileSync(fallbackFile(fx.root, 'fallback-draft.md'), fridayScript)
    withRegistry(fx.root, (registry) => { registry.episodes = Object.fromEntries(Object.entries(registry.episodes).reverse()) })
  }
  assert.equal((await realTick(fx.root, model)).status, 'FALLBACK_DRAFT_WRITTEN')
})

// Codex R11 H1：兩個前集週五同一天播出。舊版只按日期排序、吃 registry 列順序，反轉列順序就換開獎母體，
// 候選身分（排序後）卻不變，寫稿照樣成功。現在唯一 resolver 對同日最晚候選回 ambiguous：兩種列順序都擋在輸入，
// 不叫模型、不寫收據。
test('R11 H1：上一個週五同一天兩集，不論 registry 列順序都是輸入問題，不替它挑一集', async (t) => {
  for (const order of ['ep58 在前', 'ep60 在前']) {
    const fx = realFriday(t)
    withRegistry(fx.root, (registry) => {
      const ep58 = { episode: 58, air_date: '2026-10-02', weekday: 'fri', slot_type: 'fri', previous_published_episode: 'ep56', status: 'published', exception: null }
      registry.episodes = order === 'ep58 在前'
        ? { ep58, ...registry.episodes }
        : { ...registry.episodes, ep58 }
    })
    fs.mkdirSync(path.join(fx.root, 'ep58'), { recursive: true })
    fs.writeFileSync(path.join(fx.root, 'ep58/published-calls.json'), JSON.stringify({ calls: [] }))
    fs.writeFileSync(path.join(fx.root, 'ep58/event-forward-register.json'), JSON.stringify({ events: [] }))
    let runs = 0
    const result = await realTick(fx.root, () => { runs += 1 })
    assert.equal(result.status, 'FALLBACK_INPUT_UNAVAILABLE', `${order}: ${JSON.stringify(result)}`)
    assert.ok(result.check_issues.some((issue) => issue.includes('同一天播出')), `${order}: ${result.check_issues.join('\n')}`)
    assert.equal(runs, 0, order)
    assert.equal(fs.existsSync(fallbackFile(fx.root, 'receipt.json')), false, order)
  }
})

test('H2：補產回失敗但已寫出半套 JSON：當作沒有早版，不叫模型、不扣次數、不動舊稿', async (t) => {
  const fx = realFriday(t)
  const scan = fs.readFileSync(path.join(fx.root, 'ep62/biaotai-scan.json'))
  fs.rmSync(path.join(fx.root, 'ep62/biaotai-scan.json'))
  fs.mkdirSync(path.dirname(fallbackFile(fx.root, 'fallback-draft.md')), { recursive: true })
  fs.writeFileSync(fallbackFile(fx.root, 'fallback-draft.md'), 'older draft\n')
  let runs = 0
  const result = await runDeadline({ podcastDir: fx.root, now: ep62Evening, deps: {
    recordingReady: () => false,
    biaotai: (dir, target) => {
      writePreviewGeneration(dir, target.episodeArg, scan, null, { publish: false })
      return { status: 'PREVIEW_NOT_READY', reason: 'EIO markdown' }
    },
    checkDraft: (dir, target, draft) => checkDraft(dir, target, draft, { timeoutMs: 3000 }),
    checkInputs: (dir, target) => checkInputs(dir, target, { timeoutMs: 3000 }),
    runModel: async () => { runs += 1; return { code: 0, group_gone: true } },
  } })
  assert.equal(result.status, 'FALLBACK_INPUT_UNAVAILABLE', JSON.stringify(result))
  assert.equal(runs, 0)
  assert.equal(fs.existsSync(fallbackFile(fx.root, 'receipt.json')), false)
  assert.equal(fs.readFileSync(fallbackFile(fx.root, 'fallback-draft.md'), 'utf8'), 'older draft\n')
})
