import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const toolsDir = path.dirname(fileURLToPath(import.meta.url))
const DECAY_QUALIFIER = 'buy_flow_decay_below_50pct'

function makeFixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'forecast-qualifier-'))
  const podcastDir = path.join(root, 'podcast')
  fs.mkdirSync(path.join(podcastDir, 'tools'), { recursive: true })
  fs.mkdirSync(path.join(podcastDir, 'ep99/下週族群風向'), { recursive: true })
  for (const script of ['freeze-published-calls.mjs', 'check-forecast-contracts.mjs']) {
    fs.copyFileSync(path.join(toolsDir, script), path.join(podcastDir, 'tools', script))
  }
  return { root, podcastDir }
}

function run(podcastDir, script, args) {
  return spawnSync(process.execPath, [path.join(podcastDir, 'tools', script), ...args], {
    cwd: podcastDir,
    encoding: 'utf8',
  })
}

test('freeze preserves decay status and checker blocks a pure q1 profile', (t) => {
  const fixture = makeFixture()
  t.after(() => fs.rmSync(fixture.root, { recursive: true, force: true }))

  const html = `<!doctype html>
<html data-issued-at="2026-08-14"><body>
<section data-role="quadrants">
  <p>觀察週 <span data-date="2026-08-17"></span>–<span data-date="2026-08-21"></span></p>
  <article class="quad" data-quadrant="1">
    <h3>偷偷埋伏 · 最值錢</h3>
    <div class="q-stock" data-stock-code="2610" data-source-status="續訊號・衰退"><div class="q-head"><span><span class="q-name">華航</span> <span class="q-code">2610</span><span class="q-tag">衰退</span></span><span class="q-price up">+0.4%</span></div><div class="q-sig">外資 +35,915 張、投信 +6,151 張</div></div>
  </article>
</section>
</body></html>`
  fs.writeFileSync(path.join(fixture.podcastDir, 'ep99/下週族群風向/EP99-下週族群風向.html'), html)

  const frozen = run(fixture.podcastDir, 'freeze-published-calls.mjs', ['ep99'])
  assert.equal(frozen.status, 0, frozen.stderr || frozen.stdout)
  const publishedPath = path.join(fixture.podcastDir, 'ep99/published-calls.json')
  const published = JSON.parse(fs.readFileSync(publishedPath, 'utf8'))
  assert.equal(published.calls[0].source_status, '續訊號・衰退')
  assert.deepEqual(published.calls[0].issuance_qualifiers, [DECAY_QUALIFIER])

  const pureQ1 = {
    schema_version: 'forecast-contracts-v2',
    episode: 'EP99',
    issued_at: '2026-08-14',
    parent_population: 'published-calls.json',
    window: { start: '2026-08-17', end: '2026-08-21' },
    benchmark: 'individual_total_return_minus_TAIEX_total_return_index_pp',
    evaluation_order: ['data_pending', 'threshold', 'large_hit_upgrade'],
    profile_snapshots: {
      'quadrants-v2.q1-latent@1': {
        direction: 'outperform',
        threshold: { hit: 'excess > +2', partial: '-2 <= excess <= +2', miss: 'excess < -2' },
      },
    },
    contracts: [
      { call_id: 'EP99-2610', contract_profile: 'quadrants-v2.q1-latent@1' },
    ],
  }
  const contractPath = path.join(fixture.podcastDir, 'ep99/forecast-contracts.json')
  fs.writeFileSync(contractPath, `${JSON.stringify(pureQ1, null, 2)}\n`)

  const blocked = run(fixture.podcastDir, 'check-forecast-contracts.mjs', ['ep99'])
  assert.notEqual(blocked.status, 0)
  assert.match(blocked.stderr, /EP99-2610: 衰退 call 的逐檔 contract 缺 typed issuance qualifier/)
  assert.match(blocked.stderr, /EP99-2610: 衰退 call 不得沿用純 quadrants-v2\.q1-latent@1/)

  const dedicatedProfile = 'quadrants-v2.q1-latent-decay@1'
  pureQ1.profile_snapshots[dedicatedProfile] = {
    direction: 'outperform',
    issuance_qualifiers: [DECAY_QUALIFIER],
    threshold: { hit: 'excess > +2', partial: '-2 <= excess <= +2', miss: 'excess < -2' },
  }
  pureQ1.contracts[0] = {
    call_id: 'EP99-2610',
    contract_profile: dedicatedProfile,
    issuance_qualifiers: [DECAY_QUALIFIER],
  }
  fs.writeFileSync(contractPath, `${JSON.stringify(pureQ1, null, 2)}\n`)

  const accepted = run(fixture.podcastDir, 'check-forecast-contracts.mjs', ['ep99'])
  assert.equal(accepted.status, 0, accepted.stderr || accepted.stdout)
})

test('scan 已是 decay 但卡面漏掉 status 時 freeze fail-closed', (t) => {
  const fixture = makeFixture()
  t.after(() => fs.rmSync(fixture.root, { recursive: true, force: true }))

  const html = `<!doctype html>
<html data-issued-at="2026-08-14"><body>
<section data-role="quadrants">
  <p>觀察週 <span data-date="2026-08-17"></span>–<span data-date="2026-08-21"></span></p>
  <article class="quad" data-quadrant="1">
    <h3>偷偷埋伏 · 最值錢</h3>
    <div class="q-stock" data-stock-code="2610"><div class="q-head"><span><span class="q-name">華航</span> <span class="q-code">2610</span></span><span class="q-price up">+0.4%</span></div><div class="q-sig">外資 +35,915 張、投信 +6,151 張</div></div>
  </article>
</section>
</body></html>`
  fs.writeFileSync(path.join(fixture.podcastDir, 'ep99/下週族群風向/EP99-下週族群風向.html'), html)
  fs.writeFileSync(path.join(fixture.podcastDir, 'ep99/biaotai-scan.json'), `${JSON.stringify({
    evidence: [{ stock_id: '2610', status: { label: '續訊號・衰退' }, metrics: {} }],
  })}\n`)

  const frozen = run(fixture.podcastDir, 'freeze-published-calls.mjs', ['ep99'])
  assert.notEqual(frozen.status, 0)
  assert.match(frozen.stderr, /scan status=「續訊號・衰退」，但卡面沒有可對齊的 typed status/)
})

test('checker 仍用 scan decay 做第二防線，不信同時漏欄的 snapshots', (t) => {
  const fixture = makeFixture()
  t.after(() => fs.rmSync(fixture.root, { recursive: true, force: true }))

  const published = {
    episode: 'EP99',
    window: { start: '2026-08-17', end: '2026-08-21' },
    calls: [{ call_id: 'EP99-2610', code: '2610', name: '華航', scored: true }],
  }
  fs.writeFileSync(path.join(fixture.podcastDir, 'ep99/published-calls.json'), `${JSON.stringify(published)}\n`)
  fs.writeFileSync(path.join(fixture.podcastDir, 'ep99/biaotai-scan.json'), `${JSON.stringify({
    evidence: [{ stock_id: '2610', status: { label: '續訊號・衰退' } }],
  })}\n`)
  const contract = {
    schema_version: 'forecast-contracts-v2',
    episode: 'EP99',
    window: published.window,
    benchmark: 'x',
    evaluation_order: ['data_pending', 'threshold'],
    profile_snapshots: {
      'quadrants-v2.q1-latent@1': {
        direction: 'outperform',
        threshold: { hit: 'excess > +2', partial: '-2 <= excess <= +2', miss: 'excess < -2' },
      },
    },
    contracts: [{ call_id: 'EP99-2610', contract_profile: 'quadrants-v2.q1-latent@1' }],
  }
  fs.writeFileSync(path.join(fixture.podcastDir, 'ep99/forecast-contracts.json'), `${JSON.stringify(contract)}\n`)

  const checked = run(fixture.podcastDir, 'check-forecast-contracts.mjs', ['ep99'])
  assert.notEqual(checked.status, 0)
  assert.match(checked.stderr, /scan status=「續訊號・衰退」，但 issuance snapshot 沒有 typed continuation_decay/)
  assert.match(checked.stderr, /衰退 call 的逐檔 contract 缺 typed issuance qualifier/)
})
