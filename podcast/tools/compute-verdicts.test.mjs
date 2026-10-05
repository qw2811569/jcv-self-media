import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'

const toolsDir = path.dirname(fileURLToPath(import.meta.url))
const podcastDir = path.resolve(toolsDir, '..')

const fixtureFiles = [
  'tools/compute-verdicts.mjs',
  'tools/init-reveal-adjudication.mjs',
  // 門檻與原子文法的唯一定義；compute-verdicts 匯入它，fixture 少了它整支跑不起來
  'tools/lib/threshold-grammar.mjs',
  'tools/lib/strict-number.mjs',
  'tools/lib/evaluation-plan.mjs',
  'tools/lib/q4-return-band.mjs',
  'tools/lib/research-mainline-strategy.mjs',
  'tools/lib/research-mainline-lineage.mjs',
  'tools/lib/research-mainline-settlement-profile.mjs',
  'tools/lib/research-mainline-price-evidence.mjs',
  'tools/lib/reveal-daily-contract.mjs',
  'tools/lib/market-fetch.mjs',
  'tools/lib/official-vm-transport.mjs',
  'tools/collect-reveal-scan.mjs',
  'ep44/forecast-contracts.json',
  'ep44/published-calls.json',
  'ep44/下週族群風向/EP44-下週族群風向.html',
  'ep46/definition-lock.json',
  'ep46/forecast-contracts.json',
  'ep46/reveal-scan-contract.json',
  'ep46/scoring-population.json',
  // evaluation_order 宣告了 invalidation，那一步要吃窗內逐日收盤。
  // 少了這一份，fixture 會全數落到 data_pending——那正是 runner 現在該有的行為
  // （2026-08-21 前它是靜默跳過），所以 fixture 必須把契約宣告要的資料備齊。
  'ep46/reveal-daily.json',
]

const q4ReturnBandRunnerFixtureFiles = [
  'ep48/forecast-contracts.json',
  'ep48/published-calls.json',
  'ep50/definition-lock.json',
  'ep50/reveal-adjudication.json',
  'ep50/reveal-scan-contract.json',
  'ep50/reveal-daily.json',
  'ep50/scoring-population.json',
]

// 用 Node 的 ESM parser 走全部靜態 import／re-export，不用 regex 猜多行語法；
// 只讀依賴、不 evaluate 模組，不會觸發行情抓取。動態 import 不在此檢查範圍。
function inspectFixtureImports(root) {
  return spawnSync(process.execPath, ['--experimental-vm-modules', '--input-type=module', '-e', `
    import fs from 'node:fs'
    import path from 'node:path'
    import { SourceTextModule } from 'node:vm'
    import { isBuiltin } from 'node:module'
    const [root, entries] = process.argv.slice(1)
    const visited = new Set()
    function visit(file) {
      if (visited.has(file)) return
      visited.add(file)
      const parsed = new SourceTextModule(fs.readFileSync(file, 'utf8'), { identifier: file })
      for (const specifier of parsed.dependencySpecifiers) {
        if (isBuiltin(specifier)) continue
        if (!specifier.startsWith('.')) throw new Error('未處理的依賴：' + specifier)
        const target = path.resolve(path.dirname(file), specifier)
        const relative = path.relative(root, target)
        if (relative.startsWith('..') || path.isAbsolute(relative)) throw new Error('依賴超出 fixture：' + specifier)
        visit(target)
      }
    }
    for (const entry of JSON.parse(entries)) visit(path.join(root, entry))
    console.log(JSON.stringify([...visited].map(file => path.relative(root, file)).sort()))
  `, root, JSON.stringify(fixtureFiles.filter(file => file.endsWith('.mjs')))], {
    encoding: 'utf8', timeout: 10000,
  })
}

test('fixture 靜態依賴閉包完整；漏 transport 或 threshold 必須失敗', (t) => {
  const fixture = makeFixture()
  t.after(() => fs.rmSync(fixture.root, { recursive: true, force: true }))
  const complete = inspectFixtureImports(fixture.podcastDir)
  assert.equal(complete.status, 0, complete.stderr)
  const closure = JSON.parse(complete.stdout)
  assert.deepEqual(closure, fixtureFiles.filter(file => file.endsWith('.mjs')).sort())
  console.log('FIXTURE_IMPORT_CLOSURE ' + JSON.stringify(closure))
  for (const missing of ['tools/lib/official-vm-transport.mjs', 'tools/lib/threshold-grammar.mjs']) {
    const target = path.join(fixture.podcastDir, missing)
    fs.unlinkSync(target)
    const broken = inspectFixtureImports(fixture.podcastDir)
    assert.equal(broken.status, 1, '移除依賴後檢查不得通過')
    assert.ok(broken.stderr.includes(path.basename(missing)), broken.stderr)
    fs.copyFileSync(path.join(podcastDir, missing), target)
    assert.equal(inspectFixtureImports(fixture.podcastDir).status, 0)
    console.log('FIXTURE_MISSING_DEPENDENCY_BLOCKED ' + missing)
  }
})

function makeFixture({ declareVerdictIfFired = true } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'compute-verdicts-'))
  const fixturePodcastDir = path.join(root, 'podcast')
  for (const rel of fixtureFiles) {
    const dest = path.join(fixturePodcastDir, rel)
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    fs.copyFileSync(path.join(podcastDir, rel), dest)
  }
  // EP44-3017／EP44-3081 的 invalidation 在 EP46 窗內確實觸發，而 production 契約
  // **沒有寫 verdict_if_fired**——runner 不替契約發明觸發後判什麼，所以 production 資料會 BLOCK。
  // 那是刻意的 fail-closed（由下面「production 契約缺 verdict_if_fired → BLOCK」那支測試守著）。
  // 其餘測試要量的是別的規則，所以 fixture 預設把這個欄位補齊，讓它們不會被這條先攔下來。
  {
    // authored_by 一律補（授權欄與 verdict_if_fired 是兩條獨立的關；
    // 只想量後者的測試不該被前者先擋下）。verdict_if_fired 才受 flag 控制。
    const rel = 'ep44/forecast-contracts.json'
    const source = readJson(fixturePodcastDir, rel)
    let touched = false
    for (const call of source.contracts ?? []) {
      const inv = call.overrides?.invalidation
      if (!inv) continue
      if (!inv.authored_by) { inv.authored_by = 'owner'; touched = true }
      if (declareVerdictIfFired && !inv.verdict_if_fired) { inv.verdict_if_fired = '失準'; touched = true }
    }
    if (touched) {
      writeJson(fixturePodcastDir, rel, source)
      repinSourceContractFixture(fixturePodcastDir)
    }
  }
  return { root, podcastDir: fixturePodcastDir }
}

function readJson(podcastRoot, rel) {
  return JSON.parse(fs.readFileSync(path.join(podcastRoot, rel), 'utf8'))
}

function writeJson(podcastRoot, rel, value) {
  fs.writeFileSync(path.join(podcastRoot, rel), `${JSON.stringify(value, null, 2)}\n`)
}

function repinPublishedFixture(podcastRoot) {
  const rel = 'ep44/published-calls.json'
  const sha256 = createHash('sha256').update(fs.readFileSync(path.join(podcastRoot, rel))).digest('hex')
  const lock = readJson(podcastRoot, 'ep46/definition-lock.json')
  lock.scoring_population.source_published_snapshot.sha256 = sha256
  writeJson(podcastRoot, 'ep46/definition-lock.json', lock)
  const target = readJson(podcastRoot, 'ep46/forecast-contracts.json')
  target.reveal_population_source.sha256 = sha256
  writeJson(podcastRoot, 'ep46/forecast-contracts.json', target)
}

// 動到 source issuance 契約的測試要一併重釘 sha，否則會先撞 definition-lock authority pin，
// 量到的就不是我們要量的那條規則（那條另有專門測試守著）。
function repinSourceContractFixture(podcastRoot) {
  const rel = 'ep44/forecast-contracts.json'
  const sha256 = createHash('sha256').update(fs.readFileSync(path.join(podcastRoot, rel))).digest('hex')
  const lock = readJson(podcastRoot, 'ep46/definition-lock.json')
  lock.scoring_population.source_contract_snapshot.sha256 = sha256
  writeJson(podcastRoot, 'ep46/definition-lock.json', lock)
  const target = readJson(podcastRoot, 'ep46/forecast-contracts.json')
  target.reveal_profile_source.sha256 = sha256
  writeJson(podcastRoot, 'ep46/forecast-contracts.json', target)
  repinPublishedFixture(podcastRoot)
}

function runCompute(podcastRoot, extraArgs = [], episode = 'ep46') {
  return spawnSync(process.execPath, [path.join(podcastRoot, 'tools/compute-verdicts.mjs'), episode, ...extraArgs], {
    cwd: podcastRoot,
    encoding: 'utf8',
  })
}

function runInitReveal(podcastRoot, episode = 'ep49') {
  return spawnSync(process.execPath, [path.join(podcastRoot, 'tools/init-reveal-adjudication.mjs'), episode], {
    cwd: podcastRoot,
    encoding: 'utf8',
  })
}

function materializeTargetEpisode(podcastRoot, episode, { legacyCombined = false } = {}) {
  const episodeUpper = episode.toUpperCase()
  const targetDir = path.join(podcastRoot, episode)
  fs.mkdirSync(targetDir, { recursive: true })
  for (const filename of ['definition-lock.json', 'reveal-scan-contract.json', 'reveal-daily.json']) {
    fs.copyFileSync(
      path.join(podcastRoot, 'ep46', filename),
      path.join(targetDir, filename),
    )
  }
  const lock = readJson(podcastRoot, `${episode}/definition-lock.json`)
  lock.episode = episodeUpper
  writeJson(podcastRoot, `${episode}/definition-lock.json`, lock)
  const daily = readJson(podcastRoot, `${episode}/reveal-daily.json`)
  daily.episode = episode
  writeJson(podcastRoot, `${episode}/reveal-daily.json`, daily)

  if (legacyCombined) {
    const combined = readJson(podcastRoot, 'ep46/forecast-contracts.json')
    combined.episode = episodeUpper
    if (combined.post_result_adjudication?.target_episode) {
      combined.post_result_adjudication.target_episode = episodeUpper
    }
    writeJson(podcastRoot, `${episode}/forecast-contracts.json`, combined)
  }
}

test('EP46 uses source per-call issuance profiles, then auditable target rulings', (t) => {
  const fixture = makeFixture()
  t.after(() => fs.rmSync(fixture.root, { recursive: true, force: true }))

  const source = readJson(fixture.podcastDir, 'ep44/forecast-contracts.json')
  assert.equal(source.contracts.find((c) => c.call_id === 'EP44-2610').contract_profile, 'quadrants-v2.q1-latent@1')
  assert.equal(source.contracts.find((c) => c.call_id === 'EP44-5434').contract_profile, 'quadrants-v2.q4-divergence-avoid@1')

  const run = runCompute(fixture.podcastDir)
  assert.equal(run.status, 0, run.stderr || run.stdout)
  assert.match(run.stdout, /2610 華航\s+q1\s+平手/)
  assert.match(run.stdout, /5434 崇越\s+q4\s+中/)
  assert.match(run.stdout, /baseline: threshold（outperform）→ 失準/)
  assert.match(run.stdout, /effect disclosure: 失準 → 平手（favorable）/)
  assert.match(run.stdout, /effect disclosure: 平手 → 中（favorable）/)
  assert.match(run.stdout, /strip: 0 大中 \/ 3 中 \/ 2 失準 \/ 3 平手 ＝ 命中率 60\.0%/)
})

test('Q4 return-band profile is wired through the runner and disables large-hit upgrade', (t) => {
  const fixture = makeFixture()
  t.after(() => fs.rmSync(fixture.root, { recursive: true, force: true }))
  for (const rel of q4ReturnBandRunnerFixtureFiles) {
    const dest = path.join(fixture.podcastDir, rel)
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    fs.copyFileSync(path.join(podcastDir, rel), dest)
  }

  const run = runCompute(fixture.podcastDir, ['--write'], 'ep50')
  assert.equal(run.status, 0, run.stderr || run.stdout)
  const output = readJson(fixture.podcastDir, 'ep50/verdicts.computed.json')
  const q4Results = new Map(output.results
    .filter((result) => result.quadrant === 4)
    .map((result) => [result.code, result]))

  assert.deepEqual(output.baseline_strip, { 大中: 1, 中: 2, 失準: 4, 平手: 0 })
  assert.equal(output.baseline_hit_rate_pct, 42.9)
  assert.equal(q4Results.get('2316').verdict, '中')
  assert.equal(q4Results.get('2428').verdict, '平手')
  assert.equal(q4Results.get('2428').metric_values.individual_total_return_adjusted_pct, 5.680473)
  assert.match(q4Results.get('2428').trace.join('\n'), /individual_total_return_adjusted_pct=5\.680473% → 平手/)
  assert.match(q4Results.get('2428').trace.join('\n'), /large_hit_policy=none，不套用超額報酬大中升級/)
})

test('EP38 legacy post-hoc snapshot matches the origin/main authority bytes and strip', () => {
  const snapshotPath = path.join(podcastDir, 'ep38/verdicts.computed.json')
  const bytes = fs.readFileSync(snapshotPath)
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  const payload = JSON.parse(bytes)

  assert.equal(sha256, '89bd62d38f3ff9fe7a23c5f140191bbc2d90c2168dc1caada50acb49592d1270')
  assert.equal(payload._legacy_context.calculation_kind, 'post_hoc_independent_recomputation')
  assert.equal(payload._legacy_context.contract_triplet_available, false)
  assert.equal(payload.computed_at, null)
  assert.deepEqual(payload.strip, { 大中: 4, 中: 1, 失準: 2, 平手: 2 })
  assert.equal(payload.results.length, 9)
  assert.deepEqual(payload.excluded_records.map((item) => item.call_id), ['EP38-2892', 'EP38-2327'])
})

test('EP38 missing contract triplet aborts explicitly instead of pretending a recompute', () => {
  const run = spawnSync(process.execPath, [path.join(toolsDir, 'compute-verdicts.mjs'), 'ep38'], {
    cwd: podcastDir,
    encoding: 'utf8',
  })
  assert.equal(run.status, 1)
  assert.match(run.stderr, /LEGACY_CONTRACT_GAP/)
  assert.match(run.stderr, /definition-lock\.json/)
  assert.match(run.stderr, /forecast-contracts\.json/)
  assert.match(run.stderr, /reveal-scan-contract\.json/)
  assert.doesNotMatch(`${run.stdout}${run.stderr}`, /strip:/)
})

test('EP49+ missing reveal-adjudication blocks even when target forecast-contracts exists', (t) => {
  const fixture = makeFixture()
  t.after(() => fs.rmSync(fixture.root, { recursive: true, force: true }))
  materializeTargetEpisode(fixture.podcastDir, 'ep49', { legacyCombined: true })

  const run = runCompute(fixture.podcastDir, [], 'ep49')
  assert.equal(run.status, 1, run.stdout)
  assert.match(run.stderr, /EP49 缺 ep49\/reveal-adjudication\.json/)
  assert.match(run.stderr, /EP49\+ 禁止 fallback ep49\/forecast-contracts\.json/)
  assert.doesNotMatch(`${run.stdout}${run.stderr}`, /缺 ep49\/forecast-contracts\.json/)
})

test('EP49 valid reveal-adjudication computes without target forecast-contracts', (t) => {
  const fixture = makeFixture()
  t.after(() => fs.rmSync(fixture.root, { recursive: true, force: true }))
  materializeTargetEpisode(fixture.podcastDir, 'ep49')

  const initialized = runInitReveal(fixture.podcastDir)
  assert.equal(initialized.status, 0, initialized.stderr || initialized.stdout)
  assert.match(initialized.stdout, /adjudication=null（未假造 owner 裁定）/)
  const revealPath = path.join(fixture.podcastDir, 'ep49/reveal-adjudication.json')
  const reveal = JSON.parse(fs.readFileSync(revealPath, 'utf8'))
  assert.equal(reveal.schema_version, 'reveal-adjudication-v1')
  assert.equal(reveal.target_episode, 'EP49')
  assert.equal(reveal.source_episode, 'EP44')
  assert.deepEqual(reveal.profile_snapshots, {})
  assert.equal(reveal.post_result_adjudication, null)
  assert.equal(Object.hasOwn(reveal, 'contracts'), false)
  assert.equal(fs.existsSync(path.join(fixture.podcastDir, 'ep49/forecast-contracts.json')), false)

  const run = runCompute(fixture.podcastDir, [], 'ep49')
  assert.equal(run.status, 0, run.stderr || run.stdout)
  assert.match(run.stdout, /=== EP49 機械開獎/)
  assert.match(run.stdout, /strip:/)

  const before = fs.readFileSync(revealPath)
  const refused = runInitReveal(fixture.podcastDir)
  assert.equal(refused.status, 1, refused.stdout)
  assert.match(refused.stderr, /REFUSE_OVERWRITE/)
  assert.deepEqual(fs.readFileSync(revealPath), before)
})

test('EP49 reveal-adjudication rejects agent authority', (t) => {
  const fixture = makeFixture()
  t.after(() => fs.rmSync(fixture.root, { recursive: true, force: true }))
  materializeTargetEpisode(fixture.podcastDir, 'ep49')
  const initialized = runInitReveal(fixture.podcastDir)
  assert.equal(initialized.status, 0, initialized.stderr || initialized.stdout)

  const reveal = readJson(fixture.podcastDir, 'ep49/reveal-adjudication.json')
  reveal.post_result_adjudication = {
    schema_version: 'post-result-owner-rulings-v1',
    source_episode: 'EP44',
    target_episode: 'EP49',
    authority: 'agent',
    timing: 'post_result',
    qualifiers: [],
    rulings: [],
    expected_effects: [],
  }
  writeJson(fixture.podcastDir, 'ep49/reveal-adjudication.json', reveal)

  const run = runCompute(fixture.podcastDir, [], 'ep49')
  assert.equal(run.status, 1, run.stdout)
  assert.match(run.stderr, /post_result_adjudication 必須 authority=owner 且 timing=post_result/)
})

test('EP49 reads owner rulings and target-side profiles only from reveal-adjudication', (t) => {
  const fixture = makeFixture()
  t.after(() => fs.rmSync(fixture.root, { recursive: true, force: true }))
  materializeTargetEpisode(fixture.podcastDir, 'ep49')
  const initialized = runInitReveal(fixture.podcastDir)
  assert.equal(initialized.status, 0, initialized.stderr || initialized.stdout)

  const legacyCombined = readJson(fixture.podcastDir, 'ep46/forecast-contracts.json')
  const reveal = readJson(fixture.podcastDir, 'ep49/reveal-adjudication.json')
  reveal.profile_snapshots = legacyCombined.profile_snapshots
  reveal.post_result_adjudication = legacyCombined.post_result_adjudication
  reveal.post_result_adjudication.target_episode = 'EP49'
  writeJson(fixture.podcastDir, 'ep49/reveal-adjudication.json', reveal)
  assert.equal(fs.existsSync(path.join(fixture.podcastDir, 'ep49/forecast-contracts.json')), false)

  const run = runCompute(fixture.podcastDir, ['--write'], 'ep49')
  assert.equal(run.status, 0, run.stderr || run.stdout)
  assert.match(run.stdout, /2610 華航\s+q1\s+平手/)
  assert.match(run.stdout, /5434 崇越\s+q4\s+中/)
  const output = readJson(fixture.podcastDir, 'ep49/verdicts.computed.json')
  assert.equal(output.reveal_adjudication, 'ep49/reveal-adjudication.json')
  assert.equal(output.reveal_adjudication_mode, 'separate')
  assert.equal(Object.hasOwn(output, 'target_contracts'), false)
  assert.match(output._ruling, /post-result adjudication 只從 ep49\/reveal-adjudication\.json 讀取（separate）/)
})

test('EP49 reveal-adjudication cannot carry current-episode call contracts', (t) => {
  const fixture = makeFixture()
  t.after(() => fs.rmSync(fixture.root, { recursive: true, force: true }))
  materializeTargetEpisode(fixture.podcastDir, 'ep49')
  const initialized = runInitReveal(fixture.podcastDir)
  assert.equal(initialized.status, 0, initialized.stderr || initialized.stdout)

  const reveal = readJson(fixture.podcastDir, 'ep49/reveal-adjudication.json')
  reveal.contracts = [{ call_id: 'EP49-FORBIDDEN' }]
  writeJson(fixture.podcastDir, 'ep49/reveal-adjudication.json', reveal)

  const run = runCompute(fixture.podcastDir, [], 'ep49')
  assert.equal(run.status, 1, run.stdout)
  assert.match(run.stderr, /混入本集新 call 發行欄位：contracts/)
})

test('EP48 keeps explicit legacy combined compatibility', (t) => {
  const fixture = makeFixture()
  t.after(() => fs.rmSync(fixture.root, { recursive: true, force: true }))
  materializeTargetEpisode(fixture.podcastDir, 'ep48', { legacyCombined: true })

  const run = runCompute(fixture.podcastDir, ['--write'], 'ep48')
  assert.equal(run.status, 0, run.stderr || run.stdout)
  const output = readJson(fixture.podcastDir, 'ep48/verdicts.computed.json')
  assert.equal(output.reveal_adjudication, 'ep48/forecast-contracts.json')
  assert.equal(output.reveal_adjudication_mode, 'legacy_combined')
  assert.equal(Object.hasOwn(output, 'target_contracts'), false)
  assert.match(output._ruling, /ep48\/forecast-contracts\.json 讀取（legacy_combined）/)
})

test('quadrant display cannot select a scoring profile', (t) => {
  const fixture = makeFixture()
  t.after(() => fs.rmSync(fixture.root, { recursive: true, force: true }))

  const parent = readJson(fixture.podcastDir, 'ep44/published-calls.json')
  parent.calls.find((c) => c.call_id === 'EP44-9938').quadrant = 1
  writeJson(fixture.podcastDir, 'ep44/published-calls.json', parent)
  repinPublishedFixture(fixture.podcastDir)

  const run = runCompute(fixture.podcastDir)
  assert.equal(run.status, 0, run.stderr || run.stdout)
  assert.match(run.stdout, /9938 百和\s+q1\s+中/)
  assert.match(run.stdout, /EP44-9938 → quadrants-v2\.q3-flow-out@1/)
})

test('--write is byte-for-byte deterministic across repeated runs', (t) => {
  const fixture = makeFixture()
  t.after(() => fs.rmSync(fixture.root, { recursive: true, force: true }))

  const first = runCompute(fixture.podcastDir, ['--write'])
  assert.equal(first.status, 0, first.stderr || first.stdout)
  const outputPath = path.join(fixture.podcastDir, 'ep46/verdicts.computed.json')
  const firstBytes = fs.readFileSync(outputPath)

  const second = runCompute(fixture.podcastDir, ['--write'])
  assert.equal(second.status, 0, second.stderr || second.stdout)
  const secondBytes = fs.readFileSync(outputPath)

  assert.deepEqual(secondBytes, firstBytes)
  const output = JSON.parse(secondBytes)
  assert.equal(output.computed_at, null)
  assert.deepEqual(output.baseline_strip, { 大中: 0, 中: 2, 失準: 3, 平手: 3 })
  assert.equal(output.baseline_hit_rate_pct, 40)
})

test('--write creates missing scoring-population only from frozen card-first authority', (t) => {
  const fixture = makeFixture()
  t.after(() => fs.rmSync(fixture.root, { recursive: true, force: true }))
  const populationPath = path.join(fixture.podcastDir, 'ep46/scoring-population.json')
  fs.rmSync(populationPath)

  const run = runCompute(fixture.podcastDir, ['--write'])
  assert.equal(run.status, 0, run.stderr || run.stdout)
  assert.match(run.stdout, /建立 ep46\/scoring-population\.json/)
  const population = JSON.parse(fs.readFileSync(populationPath, 'utf8'))
  assert.equal(population.items.length, 8)
  assert.deepEqual(population.items.map((item) => item.stock), [
    '2603 長榮', '2610 華航', '3017 奇鋐', '3081 聯亞',
    '9938 百和', '8028 昇陽半導體', '5434 崇越', '4551 智伸科',
  ])
  assert.ok(population.items.every((item) => item.card_evidence === 'ep44/下週族群風向/EP44-下週族群風向.html'))
  assert.deepEqual(population.expected_strip, { 大中: 0, 中: 3, 失準: 2, 平手: 3 })
})

test('--sync-scoring-population preserves evidence fields and deterministically aligns verdict fields', (t) => {
  const fixture = makeFixture()
  t.after(() => fs.rmSync(fixture.root, { recursive: true, force: true }))

  const scoringPath = path.join(fixture.podcastDir, 'ep46/scoring-population.json')
  const before = JSON.parse(fs.readFileSync(scoringPath, 'utf8'))
  const first = runCompute(fixture.podcastDir, ['--sync-scoring-population'])
  assert.equal(first.status, 0, first.stderr || first.stdout)
  const firstBytes = fs.readFileSync(scoringPath)
  const synced = JSON.parse(firstBytes)

  assert.deepEqual(synced.expected_strip, { 大中: 0, 中: 3, 失準: 2, 平手: 3 })
  assert.equal(synced.hit_rate_pct, 60)
  assert.equal(synced.verdict_provenance.post_result_adjudication.timing, 'post_result')
  assert.match(synced.verdict_provenance.post_result_adjudication.favorable_effect_disclosure, /華航 失準→平手、崇越 平手→中/)
  const airline = synced.items.find((item) => item.stock.startsWith('2610 '))
  assert.equal(airline.verdict, '平手')
  assert.equal(airline.contract_profile, 'quadrants-v2.q1-latent@1')
  assert.equal(airline.effective_profile, 'owner-rulings.ep44.q1-decay-mixed-tie@1')
  assert.equal(airline.post_result_ruling, 'EP46-OWNER-2610-MIXED-01')
  assert.equal(airline.effect_on_host, 'favorable')
  assert.equal(airline.card_evidence, before.items.find((item) => item.stock.startsWith('2610 ')).card_evidence)
  const q4 = synced.items.find((item) => item.stock.startsWith('5434 '))
  assert.equal(q4.verdict, '中')
  assert.equal(q4.contract_profile, 'quadrants-v2.q4-divergence-avoid@1')
  assert.equal(q4.effective_profile, 'quadrants-v2.q4-divergence-avoid@2')
  assert.equal(q4.effect_on_host, 'favorable')

  const second = runCompute(fixture.podcastDir, ['--sync-scoring-population'])
  assert.equal(second.status, 0, second.stderr || second.stdout)
  assert.deepEqual(fs.readFileSync(scoringPath), firstBytes)
})

test('decay qualifier without its dedicated owner ruling fails closed', (t) => {
  const fixture = makeFixture()
  t.after(() => fs.rmSync(fixture.root, { recursive: true, force: true }))

  const target = readJson(fixture.podcastDir, 'ep46/forecast-contracts.json')
  target.post_result_adjudication.rulings = target.post_result_adjudication.rulings
    .filter((r) => r.ruling_id !== 'EP46-OWNER-2610-MIXED-01')
  writeJson(fixture.podcastDir, 'ep46/forecast-contracts.json', target)

  const run = runCompute(fixture.podcastDir)
  assert.notEqual(run.status, 0)
  assert.match(run.stderr, /EP44-2610: 衰退 qualifier「buy_flow_decay_below_50pct」必須有且僅有一個專用 post-result owner ruling/)
})

test('decay qualifier without its dedicated profile fails closed', (t) => {
  const fixture = makeFixture()
  t.after(() => fs.rmSync(fixture.root, { recursive: true, force: true }))

  const target = readJson(fixture.podcastDir, 'ep46/forecast-contracts.json')
  delete target.post_result_adjudication.profile_snapshots['owner-rulings.ep44.q1-decay-mixed-tie@1']
  writeJson(fixture.podcastDir, 'ep46/forecast-contracts.json', target)

  const run = runCompute(fixture.podcastDir)
  assert.notEqual(run.status, 0)
  assert.match(run.stderr, /EP46-OWNER-2610-MIXED-01: effective_profile「owner-rulings\.ep44\.q1-decay-mixed-tie@1」沒有 reveal-side snapshot/)
})

test('effect_on_host 與 aggregate favorable disclosure 必須機械重算', (t) => {
  const fixture = makeFixture()
  t.after(() => fs.rmSync(fixture.root, { recursive: true, force: true }))

  const target = readJson(fixture.podcastDir, 'ep46/forecast-contracts.json')
  target.post_result_adjudication._favorable_effect_disclosure = '沒有任何對主持人有利的移動'
  for (const effect of target.post_result_adjudication.expected_effects) effect.effect_on_host = 'unchanged'
  writeJson(fixture.podcastDir, 'ep46/forecast-contracts.json', target)

  const run = runCompute(fixture.podcastDir)
  assert.notEqual(run.status, 0)
  assert.match(run.stderr, /EP44-2610: effect_on_host 必須由 verdict 機械推導；宣告 unchanged，實算 favorable/)
})

test('aggregate favorable disclosure 單獨漂移也 fail-closed', (t) => {
  const fixture = makeFixture()
  t.after(() => fs.rmSync(fixture.root, { recursive: true, force: true }))

  const target = readJson(fixture.podcastDir, 'ep46/forecast-contracts.json')
  target.post_result_adjudication._favorable_effect_disclosure = '沒有任何對主持人有利的移動'
  writeJson(fixture.podcastDir, 'ep46/forecast-contracts.json', target)

  const run = runCompute(fixture.podcastDir)
  assert.notEqual(run.status, 0)
  assert.match(run.stderr, /_favorable_effect_disclosure 與機械重算不一致/)
})

test('decay qualifier 數值與 source 必須 grounding', (t) => {
  const fixture = makeFixture()
  t.after(() => fs.rmSync(fixture.root, { recursive: true, force: true }))

  const target = readJson(fixture.podcastDir, 'ep46/forecast-contracts.json')
  Object.assign(target.post_result_adjudication.qualifiers[0], {
    prior_week_lots: 1,
    issue_week_lots: 999,
    issue_to_prior_ratio: 999,
    source: 'fabricated://not-source',
  })
  writeJson(fixture.podcastDir, 'ep46/forecast-contracts.json', target)

  const run = runCompute(fixture.podcastDir)
  assert.notEqual(run.status, 0)
  assert.match(run.stderr, /qualifier source 必須是 ep44\/published-calls\.json#EP44-2610\.signal/)
})

test('source 與 target mirror 同改仍被 definition-lock authority pin 擋下', (t) => {
  const fixture = makeFixture()
  t.after(() => fs.rmSync(fixture.root, { recursive: true, force: true }))

  const source = readJson(fixture.podcastDir, 'ep44/forecast-contracts.json')
  source.profile_snapshots['quadrants-v2.q4-divergence-avoid@1'].threshold.hit = 'excess <= +2'
  writeJson(fixture.podcastDir, 'ep44/forecast-contracts.json', source)
  const changedBytes = fs.readFileSync(path.join(fixture.podcastDir, 'ep44/forecast-contracts.json'))

  const target = readJson(fixture.podcastDir, 'ep46/forecast-contracts.json')
  target.reveal_profile_source.sha256 = createHash('sha256').update(changedBytes).digest('hex')
  writeJson(fixture.podcastDir, 'ep46/forecast-contracts.json', target)

  const run = runCompute(fixture.podcastDir)
  assert.notEqual(run.status, 0)
  assert.match(run.stderr, /ep44\/forecast-contracts\.json SHA 漂移：lock=/)
})

// ── 2026-08-21：evaluation_order 接電 ＋ typed invalidation ＋ 發布 kill-switch ──
// 這四支測試對應四個「原本靜默、現在要出聲」的行為。每一支都先確認 baseline 是綠的，
// 再變異一處讓它變紅——沒有這層，gate 只是裝飾（memory: feedback_gate_without_teeth_stays_toothless）。

test('evaluation_order 宣告 runner 沒實作的步驟 → BLOCK，不得靜默跳過', (t) => {
  const fixture = makeFixture()
  t.after(() => fs.rmSync(fixture.root, { recursive: true, force: true }))

  const source = readJson(fixture.podcastDir, 'ep44/forecast-contracts.json')
  source.evaluation_order = ['data_pending', 'invalidation', 'chip_confirmation', 'threshold', 'large_hit_upgrade']
  writeJson(fixture.podcastDir, 'ep44/forecast-contracts.json', source)
  repinSourceContractFixture(fixture.podcastDir)

  const run = runCompute(fixture.podcastDir)
  assert.equal(run.status, 1, run.stdout)
  assert.match(run.stderr, /契約多了 chip_confirmation/)
  assert.doesNotMatch(run.stdout, /strip:/)
})

test('invalidation 觸發 → 該檔判失準，不再走 threshold', (t) => {
  const fixture = makeFixture()
  t.after(() => fs.rmSync(fixture.root, { recursive: true, force: true }))

  // 基準：EP44-9938 百和走 threshold 判「中」，且沒有 post-result ruling（不會撞 expected_effects）。
  const before = runCompute(fixture.podcastDir)
  assert.equal(before.status, 0, before.stderr)
  assert.match(before.stdout, /9938 百和\s+q3\s+中/)

  // 變異：給它一顆窗內必觸發的價格原子（q3 是 underperform 尺，失效型＝breakout）。
  const source = readJson(fixture.podcastDir, 'ep44/forecast-contracts.json')
  const call = source.contracts.find((c) => c.call_id === 'EP44-9938')
  call.overrides = {
    ...(call.overrides ?? {}),
    invalidation: {
      connector: 'AND',
      authored_by: 'owner',
      verdict_if_fired: '失準',
      atoms: [{ metric: 'close', reducer: 'any_window', op: '>', value: 0, direction: 'breakout' }],
    },
  }
  writeJson(fixture.podcastDir, 'ep44/forecast-contracts.json', source)
  // 9938 由「中」變「失準」會讓命中率 60.0%→40.0%，而揭露句把命中率寫死在裡面。
  // 這裡順手把揭露句同步——本測試量的是 invalidation，不是揭露句那條（它另有兩支測試守著）。
  const target = readJson(fixture.podcastDir, 'ep46/forecast-contracts.json')
  target.post_result_adjudication._favorable_effect_disclosure =
    target.post_result_adjudication._favorable_effect_disclosure.replace('60.0%', '40.0%')
  writeJson(fixture.podcastDir, 'ep46/forecast-contracts.json', target)
  repinSourceContractFixture(fixture.podcastDir)

  const after = runCompute(fixture.podcastDir)
  assert.equal(after.status, 0, after.stderr)
  assert.match(after.stdout, /invalidation（AND）→ fired/)
  assert.match(after.stdout, /baseline: invalidation 觸發 → 失準（不進 threshold）/)
  assert.match(after.stdout, /9938 百和\s+q3\s+失準/)
  // 未觸發的其他檔不受影響——這條擋住「一改就全盤翻掉」的過度作用
  assert.match(after.stdout, /2610 華航\s+q1\s+平手/)
})

test('invalidation 算不出來 → data_pending，且不產出命中率（不得當成沒觸發）', (t) => {
  const fixture = makeFixture()
  t.after(() => fs.rmSync(fixture.root, { recursive: true, force: true }))

  // 變異：逐日檔在，但把某一檔的觀察日抽掉 → 那一檔判不出來，走 data_pending。
  const dailyPath = path.join(fixture.podcastDir, 'ep46/reveal-daily.json')
  const daily = JSON.parse(fs.readFileSync(dailyPath, 'utf8'))
  daily.series['3017'] = daily.series['3017'].slice(0, 2)   // 只留基準日＋1 個觀察日
  fs.writeFileSync(dailyPath, `${JSON.stringify(daily, null, 2)}\n`)

  const run = runCompute(fixture.podcastDir)
  // 有 post-result 裁定的集數，母體不完整時連揭露句都無從驗起 → fail closed。
  assert.equal(run.status, 1, run.stdout)
  assert.match(run.stdout, /invalidation 判不出來/)
  assert.match(run.stdout, /命中率不計算：\d+ 筆 data_pending/)
  assert.doesNotMatch(run.stdout, /＝ 命中率 \d/)
  assert.match(run.stderr, /母體不完整（\d+ 筆 data_pending）/)
})

test('逐日檔整份不見 → BLOCK（那是 producer 沒跑，不是資料還沒到）', (t) => {
  const fixture = makeFixture()
  t.after(() => fs.rmSync(fixture.root, { recursive: true, force: true }))

  fs.rmSync(path.join(fixture.podcastDir, 'ep46/reveal-daily.json'))

  const run = runCompute(fixture.podcastDir)
  assert.equal(run.status, 1, run.stdout)
  assert.match(run.stderr, /official_trading_days=.*不是正整數/)
  assert.match(run.stderr, /不得用「抓到幾天」代替/)
})

test('official_trading_days 被拿掉 → BLOCK，不得 fallback 成「抓到幾天」', (t) => {
  const fixture = makeFixture()
  t.after(() => fs.rmSync(fixture.root, { recursive: true, force: true }))

  // Codex R3 C-R3-P0-2：舊版 fallback 成 closes.length，於是少抓幾天＝沒少抓，
  // sustained kill-switch 判不成立，verdict 由「失準」翻成「中」、命中率 40.0% → 60.0%、EXIT 0。
  const dailyPath = path.join(fixture.podcastDir, 'ep46/reveal-daily.json')
  const daily = JSON.parse(fs.readFileSync(dailyPath, 'utf8'))
  delete daily.official_trading_days
  fs.writeFileSync(dailyPath, `${JSON.stringify(daily, null, 2)}\n`)

  const run = runCompute(fixture.podcastDir)
  assert.equal(run.status, 1, run.stdout)
  assert.match(run.stderr, /official_trading_days=.*不是正整數/)
  assert.doesNotMatch(run.stdout, /＝ 命中率 \d/)
})

test('threshold 帶修飾語的散文 → BLOCK，不得只截取裸比較', (t) => {
  const fixture = makeFixture()
  t.after(() => fs.rmSync(fixture.root, { recursive: true, force: true }))

  // 這是 ep40/forecast-contracts.json 現役 q2-high-hold@1 的真實寫法。
  // 舊 parser 會咬成 `excess > +2`，把「且 法人 confirmation 成立」整段丟掉。
  const source = readJson(fixture.podcastDir, 'ep44/forecast-contracts.json')
  source.profile_snapshots['quadrants-v2.q1-latent@1'].threshold.hit = 'excess > +2 且 法人 confirmation 成立'
  writeJson(fixture.podcastDir, 'ep44/forecast-contracts.json', source)
  repinSourceContractFixture(fixture.podcastDir)

  const run = runCompute(fixture.podcastDir)
  assert.equal(run.status, 1, run.stdout)
  assert.match(run.stderr, /threshold 認不得，整串吃不完就不猜/)
  assert.match(run.stderr, /認不得/)
  assert.doesNotMatch(run.stdout, /strip:/)
})

test('--verify 也要驗對外印的兩個數字：expected_strip 與 hit_rate_pct', (t) => {
  const fixture = makeFixture()
  t.after(() => fs.rmSync(fixture.root, { recursive: true, force: true }))

  const baseline = runCompute(fixture.podcastDir, ['--verify'])
  assert.equal(baseline.status, 0, baseline.stderr)
  assert.match(baseline.stdout, /PASS --verify/)

  // 只改對外印的那個百分比，逐檔 verdict 一個字都不動。
  // 2026-08-21 之前這樣改，這支與 check-scoring-population 都照樣 PASS、EXIT=0。
  const pop = readJson(fixture.podcastDir, 'ep46/scoring-population.json')
  pop.hit_rate_pct = 99.9
  writeJson(fixture.podcastDir, 'ep46/scoring-population.json', pop)

  const tampered = runCompute(fixture.podcastDir, ['--verify'])
  assert.equal(tampered.status, 1, tampered.stdout)
  assert.match(tampered.stderr, /hit_rate_pct: 現有 99\.9 vs 機械 60/)
})

test('--verify 反向也要掃：現有母體多出來的列不得被忽略', (t) => {
  const fixture = makeFixture()
  t.after(() => fs.rmSync(fixture.root, { recursive: true, force: true }))

  const pop = readJson(fixture.podcastDir, 'ep46/scoring-population.json')
  pop.items = [...pop.items, { ...pop.items[0], stock: '9999 幽靈股', verdict: '中' }]
  pop.expected_strip = { ...pop.expected_strip, 中: pop.expected_strip['中'] + 1 }
  writeJson(fixture.podcastDir, 'ep46/scoring-population.json', pop)

  const run = runCompute(fixture.podcastDir, ['--verify'])
  assert.equal(run.status, 1, run.stdout)
  assert.match(run.stderr, /9999: 現有母體有這一檔，機械算不到（母體多列）/)
})

test('applies_to.call_ids: [] 的 ruling 不得靜默失效（驗證段與消費段必須同一個 predicate）', (t) => {
  const fixture = makeFixture()
  t.after(() => fs.rmSync(fixture.root, { recursive: true, force: true }))

  const target = readJson(fixture.podcastDir, 'ep46/forecast-contracts.json')
  target.post_result_adjudication.rulings.push({
    ruling_id: 'EMPTY-CALL-IDS-REPRO',
    timing: 'post_result',
    applies_to: { call_ids: [], source_contract_profile: 'quadrants-v2.q3-flow-out@1', coverage: 'all_source_calls' },
    effective_profile: 'quadrants-v2.q4-divergence-avoid@2',
    reason: 'fixture：空陣列 ＋ profile 範圍',
  })
  writeJson(fixture.podcastDir, 'ep46/forecast-contracts.json', target)

  // 修正前：ruling 通過驗證段（byIds=false → 走 profile 分支），
  // 但 rulingsFor 用 Array.isArray([]) === true 走 ids 分支、[].includes() 恆 false，
  // 整條 owner 裁定靜默不套用，輸出照樣 60.0%、EXIT=0，沒有一行提到它。
  // 修正後：真的比中 q3 的兩檔，於是缺 expected_effects 稽核列而 fail closed。
  const run = runCompute(fixture.podcastDir)
  assert.equal(run.status, 1, run.stdout)
  assert.match(run.stderr, /有 post-result ruling 卻缺 expected_effects 稽核列/)
})

test('production 契約缺 verdict_if_fired → BLOCK，runner 不替契約發明觸發後判什麼', (t) => {
  const fixture = makeFixture({ declareVerdictIfFired: false })
  t.after(() => fs.rmSync(fixture.root, { recursive: true, force: true }))

  // 這是**現況 production 資料**：EP44-3017／EP44-3081 的 invalidation 在窗內觸發，
  // 但 ep44/forecast-contracts.json 沒有任何一處寫 verdict_if_fired。
  // 舊版硬編預設「失準」；預設值等於 runner 替契約下判決，方向對誰有利都一樣是憑空發明。
  const run = runCompute(fixture.podcastDir)
  assert.equal(run.status, 1, run.stdout)
  assert.match(run.stderr, /invalidation 觸發了，但契約沒寫 verdict_if_fired/)
})

test('invalidation atom 缺 value → 不得當成沒觸發，該檔走 data_pending', (t) => {
  const fixture = makeFixture()
  t.after(() => fs.rmSync(fixture.root, { recursive: true, force: true }))

  const source = readJson(fixture.podcastDir, 'ep44/forecast-contracts.json')
  const call = source.contracts.find((c) => c.call_id === 'EP44-9938')
  call.overrides = {
    ...(call.overrides ?? {}),
    invalidation: {
      connector: 'AND',
      authored_by: 'owner',
      verdict_if_fired: '失準',
      atoms: [{ metric: 'close', reducer: 'any_window', op: '>', direction: 'breakout' }],  // 故意缺 value
    },
  }
  writeJson(fixture.podcastDir, 'ep44/forecast-contracts.json', source)
  repinSourceContractFixture(fixture.podcastDir)

  const run = runCompute(fixture.podcastDir)
  assert.match(run.stdout, /value=.*不是有限數/)
  assert.match(run.stdout, /9938 百和\s+q3\s+data_pending/)
  assert.doesNotMatch(run.stdout, /9938 百和\s+q3\s+中/)
})

test('evaluation_order 少一步（threshold 被刪）也要 BLOCK，不得照跑', (t) => {
  const fixture = makeFixture()
  t.after(() => fs.rmSync(fixture.root, { recursive: true, force: true }))

  const source = readJson(fixture.podcastDir, 'ep44/forecast-contracts.json')
  source.evaluation_order = ['data_pending', 'invalidation', 'large_hit_upgrade']
  writeJson(fixture.podcastDir, 'ep44/forecast-contracts.json', source)
  const target = readJson(fixture.podcastDir, 'ep46/forecast-contracts.json')
  target.evaluation_order = ['data_pending', 'invalidation', 'large_hit_upgrade']
  writeJson(fixture.podcastDir, 'ep46/forecast-contracts.json', target)
  repinSourceContractFixture(fixture.podcastDir)

  const run = runCompute(fixture.podcastDir)
  assert.equal(run.status, 1, run.stdout)
  assert.match(run.stderr, /契約少了 threshold/)
  assert.doesNotMatch(run.stdout, /strip:/)
})

test('evaluation_order 換順序也要 BLOCK', (t) => {
  const fixture = makeFixture()
  t.after(() => fs.rmSync(fixture.root, { recursive: true, force: true }))

  const order = ['data_pending', 'threshold', 'invalidation', 'large_hit_upgrade']
  for (const rel of ['ep44/forecast-contracts.json', 'ep46/forecast-contracts.json']) {
    const doc = readJson(fixture.podcastDir, rel)
    doc.evaluation_order = order
    writeJson(fixture.podcastDir, rel, doc)
  }
  repinSourceContractFixture(fixture.podcastDir)

  const run = runCompute(fixture.podcastDir)
  assert.equal(run.status, 1, run.stdout)
  assert.match(run.stderr, /與 runner 實際執行的計畫不一致/)
})

test('evaluation_order 重複步驟也要 BLOCK', (t) => {
  const fixture = makeFixture()
  t.after(() => fs.rmSync(fixture.root, { recursive: true, force: true }))

  const order = ['data_pending', 'invalidation', 'invalidation', 'threshold', 'large_hit_upgrade']
  for (const rel of ['ep44/forecast-contracts.json', 'ep46/forecast-contracts.json']) {
    const doc = readJson(fixture.podcastDir, rel)
    doc.evaluation_order = order
    writeJson(fixture.podcastDir, rel, doc)
  }
  repinSourceContractFixture(fixture.podcastDir)

  const run = runCompute(fixture.podcastDir)
  assert.equal(run.status, 1, run.stdout)
  assert.match(run.stderr, /有重複步驟：invalidation/)
})

test('target 明文作廢 source 的失效線 → 該檔只走期末超額，且作廢有留痕', (t) => {
  // EP46 那八條線是 agent 依 checklist「必填 invalidation」自動編的，
  // 主持人的判斷基準是跟大盤走勢對比（＝threshold），而那八個數字從未出現在任何公開物。
  // 作廢不動到對外承諾，但必須寫下來——不能靜默不算。
  const fixture = makeFixture()
  t.after(() => fs.rmSync(fixture.root, { recursive: true, force: true }))

  const target = readJson(fixture.podcastDir, 'ep46/forecast-contracts.json')
  target.post_result_adjudication.invalidation_void = {
    void_id: 'EP46-VOID-AGENT-DRAFT-LINES-01',
    source_episode: 'EP44',
    decided_at: '2026-08-21',
    authority: 'owner',
    scope: 'all_source_invalidations',
    reason: '這批失效線由 agent 依舊 checklist 自動產生，非主持人所定；判斷基準回歸期末超額報酬',
  }
  writeJson(fixture.podcastDir, 'ep46/forecast-contracts.json', target)

  const run = runCompute(fixture.podcastDir)
  assert.equal(run.status, 0, run.stderr)
  assert.match(run.stdout, /已由 EP46-VOID-AGENT-DRAFT-LINES-01 作廢/)
  assert.match(run.stdout, /原線指紋 [0-9a-f]{64}/)
  assert.match(run.stdout, /本檔失效線已作廢，判定只走期末超額報酬/)
  assert.doesNotMatch(run.stdout, /invalidation 觸發/)
  // 作廢後三檔 q2 回到 threshold，命中率與現行公開值一致
  assert.match(run.stdout, /strip: 0 大中 \/ 3 中 \/ 2 失準 \/ 3 平手 ＝ 命中率 60\.0%/)
})

test('invalidation_void 缺 authority=owner → BLOCK（作廢不是 runner 能決定的）', (t) => {
  const fixture = makeFixture()
  t.after(() => fs.rmSync(fixture.root, { recursive: true, force: true }))

  const target = readJson(fixture.podcastDir, 'ep46/forecast-contracts.json')
  target.post_result_adjudication.invalidation_void = {
    void_id: 'V1', source_episode: 'EP44', decided_at: '2026-08-21',
    authority: 'agent', scope: 'all_source_invalidations', reason: 'x',
  }
  writeJson(fixture.podcastDir, 'ep46/forecast-contracts.json', target)

  const run = runCompute(fixture.podcastDir)
  assert.equal(run.status, 1, run.stdout)
  assert.match(run.stderr, /authority 必須是 owner/)
})

test('invalidation_void 的範圍必須互斥且指到真的存在的 call', (t) => {
  // Codex R4 §3.3 ＋ Qwen R4 Q-R4-1 各自實測的四個 fail-open：
  // `[]`＝VOID ALL、字串被拆成字元、不存在的 id 零命中不報錯、壞日期／未來日照過。
  const cases = [
    [{ scope: 'listed_call_ids', call_ids: [] }, /必須列出非空的 call_ids/],
    [{ scope: 'listed_call_ids', call_ids: 'EP44-TYPO' }, /必須列出非空的 call_ids/],
    [{ scope: 'listed_call_ids', call_ids: ['EP44-9999'] }, /不存在於 source 契約的 id/],
    [{ scope: 'all_source_invalidations', call_ids: ['EP44-3017'] }, /不得同時列 call_ids/],
    [{ scope: 'all_source_invalidations', decided_at: 'not-a-date' }, /必須是 YYYY-MM-DD/],
    [{ scope: 'all_source_invalidations', decided_at: '2030-01-01' }, /是未來日期/],
    [{ scope: 'bogus_scope' }, /必須是 all_source_invalidations 或 listed_call_ids/],
  ]
  for (const [patch, expected] of cases) {
    const fixture = makeFixture()
    try {
      const target = readJson(fixture.podcastDir, 'ep46/forecast-contracts.json')
      target.post_result_adjudication.invalidation_void = {
        void_id: 'V1', source_episode: 'EP44', decided_at: '2026-08-21',
        authority: 'owner', reason: 'x', ...patch,
      }
      writeJson(fixture.podcastDir, 'ep46/forecast-contracts.json', target)
      const run = runCompute(fixture.podcastDir)
      assert.equal(run.status, 1, `${JSON.stringify(patch)} 應該 BLOCK\n${run.stdout}`)
      assert.match(run.stderr, expected, JSON.stringify(patch))
    } finally {
      fs.rmSync(fixture.root, { recursive: true, force: true })
    }
  }
})

test('Q1 rule trial profile：真 runner 讀回 ±2 邊界、大中與收盤 return_basis', async (t) => {
  const { Q1_TRIAL_PROFILE_ID, Q1_TRIAL_PROFILE } = await import('./lib/q1-rule-trial.mjs')
  for (const [excess, expected] of [[-2.000001,'失準'],[-2,'平手'],[0,'平手'],[2,'平手'],[2.000001,'中'],[10,'大中']]) {
    await t.test(String(excess), () => {
      const f = makeFixture()
      t.after(() => fs.rmSync(f.root,{recursive:true,force:true}))
      const source = readJson(f.podcastDir,'ep44/forecast-contracts.json')
      const call = source.contracts.find(row=>row.call_id==='EP44-2610')
      call.contract_profile = Q1_TRIAL_PROFILE_ID
      delete call.overrides
      source.profile_snapshots[Q1_TRIAL_PROFILE_ID] = Q1_TRIAL_PROFILE
      writeJson(f.podcastDir,'ep44/forecast-contracts.json',source)
      repinSourceContractFixture(f.podcastDir)
      const target = readJson(f.podcastDir,'ep46/forecast-contracts.json')
      target.post_result_adjudication = null
      writeJson(f.podcastDir,'ep46/forecast-contracts.json',target)
      const scan = readJson(f.podcastDir,'ep46/reveal-scan-contract.json')
      scan.meta.benchmark.return_pct = 0
      const trialRow = scan.rows.find(row=>String(row.id)==='2610')
      trialRow.adj_pct = excess
      trialRow.excess_pp_vs_taiex_total_return = excess
      writeJson(f.podcastDir,'ep46/reveal-scan-contract.json',scan)
      const run = runCompute(f.podcastDir,['--write'])
      assert.equal(run.status,0,run.stderr||run.stdout)
      const output = readJson(f.podcastDir,'ep46/verdicts.computed.json')
      const row = output.results.find(row=>row.code==='2610')
      assert.equal(row.verdict,expected)
      assert.equal(row.profile,Q1_TRIAL_PROFILE_ID)
      assert.equal(row.return_basis,'previous_close_to_friday_close_total_return')
    })
  }
})
