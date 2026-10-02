import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

import {
  AUDIENCE_BRIEF_PROMOTION_RECEIPT,
  DYNAMIC_SERIES_DIRS,
  SECTOR_BOARD_FORBIDDEN_CHECKPOINT,
  expectedCarouselScopes,
  promoteAudienceBrief,
} from './promote-audience-brief.mjs'
import { acquireGuard } from './cowork-session-guard.mjs'
import { runAuthorJob } from './run-podcast-author-job.mjs'
import { buildCoworkHandoffPlan, executeCoworkHandoffPlan } from './run-cowork-handoff.mjs'
import { buildCoworkBrief, writeCoworkBrief } from './build-cowork-brief.mjs'
import { cardSourceSnapshot, runCardJob } from './run-podcast-card-job.mjs'
import {
  CANONICAL_METHOD_DOCS,
  audienceBriefFromValues,
  audienceValuesFromPrompt,
  briefBytes,
} from './testlib/audience-brief-fixture.mjs'

const TOOLS = import.meta.dirname
const PROMOTER = path.join(TOOLS, 'promote-audience-brief.mjs')
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex')
const ok = () => ({ ok: true, errors: [] })
// 期望系列目錄名寫死成字面值，不 import 被測的推導：推導壞掉時這裡才會紅。
const WED_SCOPES = ['每週對帳單', '本週族群榜']
const FRI_SCOPES = ['下週族群風向', '每週台股大小事', '上週大小事開獎']

function unitRoot(t, { slot = 'wed', ep = 'ep59', status = 'in_production', guard = true, marker = true } = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'audience-promote-')))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const write = (relative, value) => {
    fs.mkdirSync(path.dirname(path.join(root, relative)), { recursive: true })
    fs.writeFileSync(path.join(root, relative), typeof value === 'string' || Buffer.isBuffer(value) ? value : `${JSON.stringify(value, null, 2)}\n`)
  }
  const number = Number(ep.slice(2))
  const airDate = slot === 'wed' ? '2026-09-30' : '2026-10-02'
  write('tools/episode-types.json', fs.readFileSync(path.join(TOOLS, 'episode-types.json'), 'utf8'))
  write('episode-registry.json', {
    schema_version: 1, active_episode: ep,
    episodes: {
      ep57: { episode: 57, air_date: '2026-09-23', weekday: 'wed', slot_type: 'wed', status: 'published', previous_published_episode: 'ep56', exception: null },
      [ep]: { episode: number, air_date: airDate, weekday: slot, slot_type: slot, status, previous_published_episode: 'ep57', exception: null },
    },
  })
  for (const [relative, text] of Object.entries(CANONICAL_METHOD_DOCS)) write(relative, text)
  write(`${ep}/cowork/staged/research-pack.md`, '# 研究包\n\n## 主張\n\n內容\n\n## 反證\n\n內容\n')
  if (marker) write(`${ep}/cowork/author-transaction.json`, { schema_version: 'podcast-author/v1', episode: ep, window: '16:30', attempt: 1 })
  const token = guard ? acquireGuard({ podcastDirArg: root, episodeArg: ep, actor: 'claude-code' }).token : null
  // 獨立 oracle：沒有 source freeze 時 canonical_refs 就是 root 三份檔的 SHA，逐份自己算。
  const values = {
    episode_label: `EP${number}`, audience_version: '3.1',
    canonical_refs: Object.keys(CANONICAL_METHOD_DOCS).map(rel => ({ rel, sha256: sha(fs.readFileSync(path.join(root, rel))) })),
    carousel_scopes: slot === 'wed' ? WED_SCOPES : FRI_SCOPES,
  }
  const staged = `${ep}/cowork/staged/audience-brief.json`
  const stage = (brief = audienceBriefFromValues(values, { episode: ep })) => {
    const bytes = briefBytes(brief)
    write(staged, bytes)
    return { phase: 'research', attempt: 1, window: '16:30', model_call: 1, sha256: sha(bytes), log: `data/author-jobs/${ep}/attempt-1-1630-research.log` }
  }
  const has = relative => fs.existsSync(path.join(root, relative))
  const read = relative => fs.readFileSync(path.join(root, relative))
  const promote = (extra = {}) => promoteAudienceBrief({
    podcastDir: root, episodeArg: ep, guardToken: token, trigger: 'writing-prepare', briefChecker: ok, ...extra,
  })
  return { root, ep, write, values, stage, staged, canonical: `${ep}/audience-brief.json`, receipt: `${ep}/${AUDIENCE_BRIEF_PROMOTION_RECEIPT}`, has, read, promote, token }
}

test('週三正例：主筆 staged 原位元組升格，收據記 episode／兩端 SHA／時間／實際 producer，research check 前後各跑一次', t => {
  const f = unitRoot(t)
  const producer = f.stage()
  const calls = []
  const result = f.promote({ producers: [producer], briefChecker: args => { calls.push(args.phase); return ok() }, now: () => new Date('2026-09-30T08:40:00Z') })
  assert.equal(result.status, 'PROMOTED', JSON.stringify(result))
  assert.deepEqual(calls, ['research', 'research'])
  assert.ok(f.read(f.canonical).equals(f.read(f.staged)), 'canonical 必須與 staged exact bytes 相同')
  assert.equal(fs.lstatSync(path.join(f.root, f.canonical)).nlink, 1, '不能 hardlink：audience discovery 拒收')
  const receipt = JSON.parse(f.read(f.receipt))
  assert.equal(receipt.schema_version, 'audience-brief-promotion/v1')
  assert.equal(receipt.episode, 'ep59')
  assert.equal(receipt.staged.sha256, producer.sha256)
  assert.equal(receipt.canonical.sha256, sha(f.read(f.canonical)))
  assert.equal(receipt.canonical.sha256, receipt.staged.sha256)
  assert.equal(receipt.promoted_at, '2026-09-30T08:40:00.000Z')
  assert.deepEqual(
    [receipt.producer.lane, receipt.producer.phase, receipt.producer.attempt, receipt.producer.window, receipt.producer.model_call, receipt.producer.log],
    ['run-podcast-author-job', 'research', 1, '16:30', 1, producer.log],
  )
  assert.equal(receipt.writer_guard.owner_token_sha256, sha(Buffer.from(f.token)))
  assert.deepEqual(receipt.gates.carousel_scopes, WED_SCOPES)
  assert.equal(f.has('ep59/editorial-thesis.md'), false)
  assert.equal(f.promote({ producers: [producer] }).status, 'ALREADY_PROMOTED', '重跑是 no-op')
})

test('週五正例：三組系列目錄＝下週族群風向＋兩個固定動態系列，照樣升格', t => {
  const f = unitRoot(t, { slot: 'fri' })
  assert.deepEqual(expectedCarouselScopes(f.root, 'fri', 59), FRI_SCOPES)
  const result = f.promote({ producers: [f.stage()] })
  assert.equal(result.status, 'PROMOTED', JSON.stringify(result))
  assert.deepEqual(JSON.parse(f.read(f.canonical)).carousel_scopes.map(scope => scope.scope), FRI_SCOPES)
})

test('缺 staged：MISSING，不寫 canonical 也不寫收據', t => {
  const f = unitRoot(t)
  const result = f.promote({ producers: [] })
  assert.equal(result.status, 'MISSING')
  assert.equal(f.has(f.canonical), false)
  assert.equal(f.has(f.receipt), false)
})

test('錄後一律拒絕：recording-binding／recording-completed，含壞檔與 dangling symlink', t => {
  for (const [label, arrange] of [
    ['binding', f => f.write(`${f.ep}/recording-binding.json`, { audio: 'x' })],
    ['completed', f => f.write(`${f.ep}/cowork/recording-completed.json`, { schema_version: 'host-recording-completed/v1' })],
    ['broken-completed', f => f.write(`${f.ep}/cowork/recording-completed.json`, '{not json')],
    ['dangling-binding', f => fs.symlinkSync(path.join(f.root, 'missing-target'), path.join(f.root, f.ep, 'recording-binding.json'))],
  ]) {
    const f = unitRoot(t)
    const producer = f.stage()
    arrange(f)
    const result = f.promote({ producers: [producer] })
    assert.equal(result.status, 'REFUSED', label)
    assert.match(result.reason, /錄後不產生錄前 brief|symlink/u, label)
    assert.equal(f.has(f.canonical), false, label)
    assert.equal(f.has(f.receipt), false, label)
  }
})

test('已發布集不升格', t => {
  const f = unitRoot(t, { status: 'in_production' })
  const producer = f.stage()
  const registry = JSON.parse(f.read('episode-registry.json'))
  registry.episodes.ep59.status = 'published'
  f.write('episode-registry.json', registry)
  const result = f.promote({ producers: [producer] })
  assert.equal(result.status, 'REFUSED')
  assert.match(result.reason, /已錄／已發布集不升格/u)
  assert.equal(f.has(f.canonical), false)
})

test('canonical 已存在：不同 bytes 保留不覆寫；相同 bytes 缺收據不補發；有收據才算已升格', t => {
  const f = unitRoot(t)
  const producer = f.stage()
  const other = Buffer.from('{"owner":"kept"}\n')
  f.write(f.canonical, other)
  const kept = f.promote({ producers: [producer] })
  assert.equal(kept.status, 'CANONICAL_KEPT')
  assert.ok(f.read(f.canonical).equals(other), '既有 canonical bytes 不得被改')
  assert.equal(f.has(f.receipt), false)

  f.write(f.canonical, f.read(f.staged))
  const orphan = f.promote({ producers: [producer] })
  assert.equal(orphan.status, 'REFUSED')
  assert.match(orphan.reason, /缺升格收據/u)
  assert.equal(f.has(f.receipt), false, '不得替來源不明的 canonical 補發收據')
})

test('錄前互審已開始：data/delivery-jobs/<ep> 存在就不搶寫', t => {
  const f = unitRoot(t)
  const producer = f.stage()
  f.write('data/delivery-jobs/ep59/latest.json', { schema_version: 'podcast-delivery/v1', episode: 'ep59', status: 'REVIEWING', attempts: 1 })
  const before = f.read('data/delivery-jobs/ep59/latest.json')
  const result = f.promote({ producers: [producer] })
  assert.equal(result.status, 'REFUSED')
  assert.match(result.reason, /錄前互審已開始/u)
  assert.equal(f.has(f.canonical), false)
  assert.ok(f.read('data/delivery-jobs/ep59/latest.json').equals(before), 'delivery state 不得被動到')
})

test('只在 author 交易內：缺 marker、別人的 marker、guard token 不符或沒 guard 都拒絕', t => {
  const noMarker = unitRoot(t, { marker: false })
  assert.match(noMarker.promote({ producers: [noMarker.stage()] }).reason, /缺 author 交易 marker/u)
  const foreign = unitRoot(t)
  foreign.write(`${foreign.ep}/cowork/author-transaction.json`, { schema_version: 'someone-else/v1', episode: 'ep59' })
  assert.match(foreign.promote({ producers: [foreign.stage()] }).reason, /不是本集 author job 寫的/u)
  const wrongToken = unitRoot(t)
  assert.match(wrongToken.promote({ producers: [wrongToken.stage()], guardToken: crypto.randomUUID() }).reason, /writer guard 不是由呼叫者持有/u)
  const noGuard = unitRoot(t, { guard: false })
  assert.match(noGuard.promote({ producers: [noGuard.stage()], guardToken: crypto.randomUUID() }).reason, /writer guard 不是由呼叫者持有/u)
  for (const f of [noMarker, foreign, wrongToken, noGuard]) assert.equal(f.has(f.canonical), false)
})

test('來源不明不升格：staged SHA 不是任何一次 author 呼叫的產出，或產出後被改過', t => {
  const f = unitRoot(t)
  f.stage()
  const unknown = f.promote({ producers: [] })
  assert.equal(unknown.status, 'REFUSED')
  assert.match(unknown.reason, /不是任何一次 author 模型呼叫的產出/u)
  const producer = f.stage()
  const edited = { ...JSON.parse(f.read(f.staged)), one_sentence_answer: '被 Code 手改過的一句話。' }
  f.write(f.staged, briefBytes(edited))
  assert.equal(f.promote({ producers: [producer] }).status, 'REFUSED')
  assert.equal(f.has(f.canonical), false)
})

test('內容不過驗：template 殘值、episode 字面、系列缺多、本週族群榜綁定／日期／禁字、evidence 找不到都擋在出卡前', t => {
  const cases = [
    ['template', () => JSON.parse(fs.readFileSync(path.join(TOOLS, 'audience-brief.template.json'), 'utf8')), /未完成或仍是 placeholder|canonical_refs/u],
    ['episode-case', brief => ({ ...brief, episode: 'ep59' }), /逐字是 EP59/u],
    ['no-carousel', brief => ({ ...brief, planned_outputs: ['podcast'], carousel_scopes: [] }), /planned_outputs 必須含 carousel/u],
    ['scope-missing', brief => ({ ...brief, carousel_scopes: brief.carousel_scopes.filter(scope => scope.scope !== '每週對帳單') }), /缺 每週對帳單/u],
    ['scope-extra', brief => ({ ...brief, carousel_scopes: [...brief.carousel_scopes, { scope: '自創系列', audience_binding: 'episode' }] }), /多 自創系列/u],
    ['sector-episode-binding', brief => ({ ...brief, carousel_scopes: brief.carousel_scopes.map(scope => scope.scope === '本週族群榜' ? { scope: '本週族群榜', audience_binding: 'episode' } : scope) }), /本週族群榜 必須用 override/u],
    ['sector-weekday', brief => ({ ...brief, carousel_scopes: brief.carousel_scopes.map(scope => scope.scope === '本週族群榜' ? { ...scope, next_public_checkpoint: '2026-10-07(Thu) 月營收' } : scope) }), /日期星期不一致/u],
    ['sector-top40', brief => ({ ...brief, carousel_scopes: brief.carousel_scopes.map(scope => scope.scope === '本週族群榜' ? { ...scope, next_public_checkpoint: '2026-10-07(Wed) 看 Top40 名單' } : scope) }), /不得寫 Top40/u],
    ['evidence-missing', brief => ({ ...brief, evidence: [brief.evidence[0], { claim: '不存在的來源', source: 'ep59/research.md#x' }] }), /evidence\[1\]\.source 找不到/u],
  ]
  for (const [label, mutate, pattern] of cases) {
    const f = unitRoot(t)
    const base = audienceBriefFromValues(f.values, { episode: f.ep })
    const producer = f.stage(mutate(base))
    const result = f.promote({ producers: [producer] })
    assert.equal(result.status, 'INVALID', `${label}: ${JSON.stringify(result)}`)
    assert.match(result.errors.join('\n'), pattern, label)
    assert.equal(f.has(f.canonical), false, label)
  }
})

test('research check 前紅不碰；升格後轉紅就撤回自己建的 canonical，不留收據', t => {
  const redBefore = unitRoot(t)
  const result = redBefore.promote({ producers: [redBefore.stage()], briefChecker: () => ({ ok: false, errors: ['baseline red'] }) })
  assert.equal(result.status, 'REFUSED')
  assert.match(result.reason, /升格前 research brief check 已不過/u)
  assert.equal(redBefore.has(redBefore.canonical), false)

  const redAfter = unitRoot(t)
  let calls = 0
  const rolled = redAfter.promote({
    producers: [redAfter.stage()],
    briefChecker: () => (++calls === 1 ? ok() : { ok: false, errors: ['forbidden path baseline 漂移'] }),
  })
  assert.equal(rolled.status, 'REFUSED')
  assert.match(rolled.reason, /已撤回 canonical/u)
  assert.equal(redAfter.has(redAfter.canonical), false)
  assert.equal(redAfter.has(redAfter.receipt), false)
})

test('EP58 以前不追溯：NOT_APPLICABLE、零寫入', t => {
  const f = unitRoot(t, { ep: 'ep58', slot: 'fri' })
  const producer = f.stage()
  const result = f.promote({ producers: [producer] })
  assert.equal(result.status, 'NOT_APPLICABLE')
  assert.equal(f.has(f.canonical), false)
  assert.equal(f.has(f.receipt), false)
})

test('CLI 只驗 staged 不寫檔：拒收 --write，失敗時印程式算值給主筆照抄', t => {
  const f = unitRoot(t)
  const listing = () => fs.readdirSync(path.join(f.root, f.ep), { recursive: true }).sort()
  const run = (...args) => spawnSync(process.execPath, [PROMOTER, '--episode', f.ep, '--podcast-dir', f.root, ...args], { encoding: 'utf8' })
  const missing = run()
  assert.equal(missing.status, 1)
  assert.match(missing.stderr, /state=missing/u)
  f.stage({ ...audienceBriefFromValues(f.values, { episode: f.ep }), audience_version: '0.0' })
  const invalid = run()
  assert.equal(invalid.status, 1)
  assert.match(invalid.stderr, /EXPECTED \{.*"audience_version":"3\.1"/u)
  f.stage()
  const before = listing()
  const pass = run()
  assert.equal(pass.status, 0, pass.stderr)
  assert.match(pass.stdout, /^AUDIENCE_BRIEF_STAGED_PASS ep59 sha256=[0-9a-f]{64}/u)
  assert.deepEqual(listing(), before)
  assert.equal(f.has(f.canonical), false)
  const write = run('--write')
  assert.equal(write.status, 2)
  assert.match(write.stderr, /未知參數：--write/u)
})

test('週五動態系列目錄名與 weekly-taiwan-watch 的 SERIES_PROFILES 同源（不在 production import，避免載入時讀資料檔）', async () => {
  const { SERIES_PROFILES } = await import('./lib/weekly-taiwan-watch.mjs')
  assert.deepEqual(DYNAMIC_SERIES_DIRS, Object.fromEntries(Object.entries(SERIES_PROFILES).map(([role, profile]) => [role, profile.seriesDirName])))
  const types = JSON.parse(fs.readFileSync(path.join(TOOLS, 'episode-types.json'), 'utf8'))
  assert.deepEqual(Object.keys(types.types.fri.dynamic_manifest_artifacts).sort(), Object.keys(DYNAMIC_SERIES_DIRS).sort())
})

test('本週族群榜禁字與 gen-sector-card 同一條 regex（字面值逐字比對）', () => {
  const source = fs.readFileSync(path.join(TOOLS, 'gen-sector-card.mjs'), 'utf8')
  const literal = /const FORBIDDEN_PUBLIC_SCOPE = (\/.+\/[a-z]*)\n/u.exec(source)?.[1]
  assert.ok(literal, 'gen-sector-card.mjs 找不到 FORBIDDEN_PUBLIC_SCOPE')
  assert.equal(String(SECTOR_BOARD_FORBIDDEN_CHECKPOINT), literal)
})

// ── 真 consumer：EP59 週三，真 research brief／真 inspectCoworkHandoff／真 writing prepare ──────
// fixture helper 直接借 build-cowork-brief.test.mjs 的現行版本：改寫 import 路徑、把 test() 換成 no-op，
// 不另抄一份會漂的影子 fixture。helper 改名或壞掉時這裡直接紅。
async function briefFixtureHelpers(t) {
  const source = fs.readFileSync(path.join(TOOLS, 'build-cowork-brief.test.mjs'), 'utf8')
  const importLine = "import test from 'node:test'"
  assert.equal(source.split(importLine).length, 2, 'build-cowork-brief.test.mjs 的 node:test import 形狀變了')
  const toolsUrl = pathToFileURL(TOOLS).href
  const text = `${source
    .replace(importLine, 'const test = Object.assign(() => {}, { skip() {}, only() {}, todo() {} })')
    .replaceAll("from './", `from '${toolsUrl}/`)
    .replaceAll('import.meta.dirname', JSON.stringify(TOOLS))}\nexport { makeCodeFirstWedFixture }\n`
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'brief-fixture-helpers-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'helpers.mjs')
  fs.writeFileSync(file, text)
  const helpers = await import(pathToFileURL(file).href)
  assert.equal(typeof helpers.makeCodeFirstWedFixture, 'function')
  return helpers
}

async function realWednesday(t, { authorWritesBrief }) {
  const helpers = await briefFixtureHelpers(t)
  const fixture = helpers.makeCodeFirstWedFixture(t, 59)
  const root = fixture.root
  const ep = 'ep59'
  fs.copyFileSync(path.join(TOOLS, '../course-transfer-current.md'), path.join(root, 'course-transfer-current.md'))
  fs.writeFileSync(path.join(root, 'audience-and-tone.md'), CANONICAL_METHOD_DOCS['audience-and-tone.md'])
  writeCoworkBrief({ podcastDir: root, brief: buildCoworkBrief({ podcastDir: root, episodeArg: ep, phase: 'research' }) })
  const researchCli = () => spawnSync(process.execPath, [path.join(TOOLS, 'check-cowork-brief.mjs'),
    '--episode', ep, '--phase', 'research', '--check', '--podcast-dir', root], { encoding: 'utf8' })
  const baseline = researchCli()
  assert.equal(baseline.status, 0, `基準線必須先綠：${baseline.stderr}`)
  const researchBriefBytes = fs.readFileSync(path.join(root, ep, 'cowork/brief.research.json'))

  const prompts = []
  const toolRuns = []
  const model = async (file, args, options) => {
    assert.equal(file, '/bin/bash')
    const prompt = fs.readFileSync(args.at(-1), 'utf8')
    prompts.push(prompt)
    options.onSpawn?.({ pid: 4242, pgid: 4242 })
    const staged = relative => path.join(root, ep, 'cowork/staged', relative)
    if (prompt.includes('本輪只交研究階段')) {
      const research = JSON.parse(fs.readFileSync(path.join(root, ep, 'cowork/brief.research.json'), 'utf8'))
      fs.writeFileSync(staged('research-pack.md'), ['# EP59 研究包', '',
        ...research.output_contract.required_sections.flatMap(section => [`## ${section}`, '', `${section} 的研究內容。`, '']),
        '## 主張', '', '交期。', '', '## 反證', '', '毛利。', ''].join('\n'))
      if (authorWritesBrief) {
        const values = audienceValuesFromPrompt(prompt, { root, episode: ep })
        assert.ok(values, 'research prompt 必須帶程式算值')
        fs.writeFileSync(staged('audience-brief.json'), briefBytes(audienceBriefFromValues(values, { episode: ep })))
      }
    } else {
      fs.writeFileSync(staged('broadcast-script.md'), '# 第一段 大盤週報\n')
      fs.writeFileSync(staged('title-and-description.md'), '# 標題\n')
    }
    return { code: 0, pid: 4242, pgid: 4242, group_gone: true }
  }
  // 真 plan＋真 executor＋真 child tools，只把 fixture root 的 tools/ 路徑換成正式 tools/（fixture 沒放程式碼）。
  const handoff = async ({ podcastDir, episode, phase }) => {
    const registry = JSON.parse(fs.readFileSync(path.join(podcastDir, 'episode-registry.json'), 'utf8'))
    const plan = buildCoworkHandoffPlan({ registry, episodeArg: episode, phase, mode: 'prepare' })
    const fixtureTools = path.join(podcastDir, 'tools') + path.sep
    const runner = (file, args, options) => {
      const mapped = args.map((arg, index) => (index === 0 && arg.startsWith(fixtureTools) ? path.join(TOOLS, arg.slice(fixtureTools.length)) : arg))
      const child = spawnSync(file, mapped, options)
      toolRuns.push({ tool: path.basename(mapped[0]), status: child.status, stderr: String(child.stderr ?? '') })
      return { ...child, stdout: '', stderr: '' }
    }
    try {
      executeCoworkHandoffPlan({ podcastDir, plan, runner })
      return { code: 0, group_gone: true }
    } catch (error) {
      return { code: error.exitCode ?? 1, error: error.message, group_gone: true }
    }
  }
  const result = await runAuthorJob({
    podcastDir: root, workspaceRoot: root, now: new Date('2026-09-09T16:30:00+08:00'),
    runner: model, handoff, reconcile: () => {}, cardsProtected: false,
    authorRole: () => 'claude-code',
    publicContext: () => ({ episode: ep, podcast: { status: 'read', recent_items: [] }, instagram: { status: 'profile_read', known_posts: [] } }),
    diskSpace: () => ({ ok: true, min_free_bytes: 1, checks: [] }),
  })
  return { root, ep, result, prompts, toolRuns, researchCli, researchBriefBytes }
}

test('真 consumer：EP59 週三研究呼叫交 brief → 真 writing prepare → 升格；升格後真 check-cowork-brief research CLI 仍綠', async t => {
  const run = await realWednesday(t, { authorWritesBrief: true })
  const { root, ep, result } = run
  assert.equal(run.prompts.length, 2, '只有原本的研究＋寫稿兩次模型呼叫')
  assert.ok(run.toolRuns.some(step => step.tool === 'build-cowork-brief.mjs' && step.status === 0), JSON.stringify(run.toolRuns))
  assert.ok(run.toolRuns.some(step => step.tool === 'check-cowork-staged.mjs' && step.status === 0), JSON.stringify(run.toolRuns))
  const promotions = result.steps.filter(step => step.label === 'audience-brief-promotion')
  assert.deepEqual(promotions.map(step => [step.trigger, step.status]), [['writing-prepare', 'PROMOTED'], ['writing-model', 'ALREADY_PROMOTED']], JSON.stringify(promotions))
  const staged = fs.readFileSync(path.join(root, ep, 'cowork/staged/audience-brief.json'))
  const canonical = fs.readFileSync(path.join(root, ep, 'audience-brief.json'))
  assert.ok(canonical.equals(staged))
  const receipt = JSON.parse(fs.readFileSync(path.join(root, ep, AUDIENCE_BRIEF_PROMOTION_RECEIPT), 'utf8'))
  assert.equal(receipt.canonical.sha256, sha(canonical))
  assert.deepEqual([receipt.producer.phase, receipt.producer.attempt, receipt.producer.model_call], ['research', 1, 1])
  assert.equal(result.audience_brief.producers.length, 1)
  assert.equal(result.audience_brief.last_result.status, 'ALREADY_PROMOTED')
  assert.equal(result.audience_brief.producers[0].sha256, sha(staged))
  // 方法快照裡的 canonical ref 與 prompt 給的是同一組：真 validator 已在升格時驗過。
  assert.match(run.prompts[0], /carousel_scopes 恰好宣告 「每週對帳單」、「本週族群榜」 各一筆/u)
  assert.equal(fs.existsSync(path.join(root, ep, 'editorial-thesis.md')), false)
  assert.ok(fs.readFileSync(path.join(root, ep, 'cowork/brief.research.json')).equals(run.researchBriefBytes), '已凍結 research brief bytes 不變')
  const freeze = JSON.parse(fs.readFileSync(path.join(root, ep, 'cowork/source-freeze.json'), 'utf8'))
  assert.equal(freeze.brief_research_sha256, sha(run.researchBriefBytes))
  const after = run.researchCli()
  assert.equal(after.status, 0, after.stderr)
  assert.match(after.stdout, /COWORK_BRIEF_PASS ep59 phase=research/u)
  const cardSources = cardSourceSnapshot(root, ep)
  assert.equal(cardSources[`${ep}/audience-brief.json`], sha(canonical))
  assert.equal(cardSources[`${ep}/cowork/audience-brief-promotion.json`], sha(fs.readFileSync(path.join(root, ep, AUDIENCE_BRIEF_PROMOTION_RECEIPT))))
  const cardCheck = await runCardJob({ podcastDir: root, workspaceRoot: root,
    episodeArg: ep, now: new Date('2026-09-30T08:45:00Z'), check: true })
  assert.notEqual(cardCheck.waiting_inputs?.[0]?.role, 'episode_editorial',
    `真正主筆升格後，圖卡不得仍等受眾簡報：${JSON.stringify(cardCheck)}`)
  // 對照組：同一個 fixture 上 thesis 一出現真 checker 就紅，證明上面的綠不是零鑑別力。
  fs.writeFileSync(path.join(root, ep, 'editorial-thesis.md'), 'thesis\n')
  const control = run.researchCli()
  assert.equal(control.status, 1)
  assert.match(control.stderr, /forbidden path baseline 漂移 path=ep59\/editorial-thesis\.md/u)
})

test('真 consumer：主筆沒交 brief，研究／writing prepare／寫稿照走，狀態與有交時相同，只是沒有 canonical', async t => {
  const without = await realWednesday(t, { authorWritesBrief: false })
  const withBrief = await realWednesday(t, { authorWritesBrief: true })
  assert.equal(without.prompts.length, 2)
  assert.equal(without.result.status, withBrief.result.status, `${without.result.status} vs ${withBrief.result.status}`)
  assert.equal(without.result.observed_state, withBrief.result.observed_state)
  assert.deepEqual(without.result.steps.filter(step => step.label === 'audience-brief-promotion').map(step => step.status), ['MISSING', 'MISSING'])
  assert.ok(without.toolRuns.some(step => step.tool === 'build-cowork-brief.mjs' && step.status === 0))
  assert.equal(fs.existsSync(path.join(without.root, without.ep, 'audience-brief.json')), false)
  assert.equal(without.researchCli().status, 0)
  assert.match(without.prompts[1], /受眾 brief 尚未升格（上次升格結果 MISSING/u)
})
