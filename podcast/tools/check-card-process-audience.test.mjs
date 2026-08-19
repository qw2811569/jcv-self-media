import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { currentCanonicalRefs } from './lib/audience-tone-contract.mjs'

const sourceTools = path.dirname(fileURLToPath(import.meta.url))

function makeFixture(t) {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'card-audience-'))
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }))
  const podcastDir = path.join(repo, 'podcast')
  const toolsDir = path.join(podcastDir, 'tools')
  const libDir = path.join(toolsDir, 'lib')
  const epDir = path.join(podcastDir, 'ep46')
  const cardDir = path.join(epDir, 'cards')
  fs.mkdirSync(libDir, { recursive: true })
  fs.mkdirSync(cardDir, { recursive: true })
  fs.copyFileSync(path.join(sourceTools, 'check-card-process.mjs'), path.join(toolsDir, 'check-card-process.mjs'))
  fs.copyFileSync(
    path.join(sourceTools, 'lib', 'audience-tone-contract.mjs'),
    path.join(libDir, 'audience-tone-contract.mjs'),
  )
  fs.copyFileSync(
    path.join(sourceTools, 'lib', 'voice-05-contract.mjs'),
    path.join(libDir, 'voice-05-contract.mjs'),
  )
  fs.writeFileSync(path.join(podcastDir, 'audience-and-tone.md'), '> **CANONICAL · v1.3 · 2026-08-14**\n')
  fs.writeFileSync(path.join(podcastDir, 'voice-profile-奎叔.md'), '# Voice\n')
  fs.writeFileSync(path.join(podcastDir, 'card-format-system.md'), '# Card\n')
  fs.writeFileSync(path.join(epDir, 'research.md'), '# evidence\n')
  fs.writeFileSync(path.join(cardDir, 'card.html'), '<main>緯創毛利追蹤</main>\n')

  const brief = {
    schema_version: 'audience-brief/v1',
    episode: 'EP46',
    audience_version: '1.3',
    canonical_refs: currentCanonicalRefs(podcastDir),
    primary_entry_state: 'newcomer',
    secondary_entry_state: 'loyal',
    planned_outputs: ['podcast', 'carousel'],
    content_job_primary: '交付判讀',
    content_job_secondary: ['定位'],
    named_subject: '緯創',
    current_conflict: '營收成長，毛利有沒有跟上',
    one_sentence_answer: '先看下一季毛利與 EPS 能不能接上。',
    minimum_context_for_newcomer: '這是固定追蹤清單，不是本週臨時挑股。',
    evidence: [
      { claim: '有固定追蹤紀錄', source: 'ep46/research.md#evidence' },
      { claim: '毛利率要跟前一季比較', source: 'ep46/research.md#evidence' },
    ],
    stock_or_financial_payoff: '接回毛利率與 EPS。',
    next_public_checkpoint: '下一季財報公告後重算。',
    conditional_topics: {
      performance: {
        applies: false,
        not_applicable_reason: '本卡不宣稱績效。',
        denominator: null,
        basis: null,
        tracking_vs_holdings_boundary: null,
      },
      valuation: {
        applies: false,
        not_applicable_reason: '本 fixture 不驗估值內容。',
        as_of: null,
        method_by_subject: null,
        financial_quality_check: null,
        post_snapshot_evidence: null,
      },
    },
    audience_evidence: {
      observed_facts: ['使用者要求交代追蹤清單脈絡。'],
      inferences: ['新觀眾需要最低背景。'],
      unknowns: ['新熟客比例未知。'],
      forbidden_inferences: ['不得猜受眾年齡。'],
    },
    measurement: { hypothesis: 'H2 最低背景假說。', primary_metric: '脈絡留言率。' },
  }
  fs.writeFileSync(path.join(epDir, 'audience-brief.json'), `${JSON.stringify(brief, null, 2)}\n`)
  return { podcastDir, toolsDir, epDir }
}

function run(toolsDir, args) {
  return spawnSync(process.execPath, [path.join(toolsDir, 'check-card-process.mjs'), ...args], {
    encoding: 'utf8',
  })
}

test('EP46 卡收據必綁 audience snapshot、封面停留證據、四份必讀檔與 CARD-AUD-01', (t) => {
  const { podcastDir, toolsDir, epDir } = makeFixture(t)
  const init = run(toolsDir, ['ep46', '--scope', 'cards', '--init'])
  assert.equal(init.status, 0, `${init.stdout}${init.stderr}`)

  const receiptPath = path.join(epDir, 'card-process-receipt.json')
  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
  const review = receipt.reviews[0]
  review.reviewers = ['Claude copy reviewer', 'Codex visual reviewer']
  review.audited = ['card-format-system.md']
  for (const id of Object.keys(review.items)) review.items[id] = `${id} current artifact finding: none unresolved`
  review.items['CARD-COVER-02'] = [
    '主標：緯創漲過一輪，毛利接得住嗎？',
    '具體錨點：目前股價與下一季毛利率',
    '觀眾問題：漲過以後還值不值得等',
    '淘汰平淡候選：緯創財報解析；只是內容分類，沒有利害或衝突',
  ].join('\n')
  fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)

  const missing = run(toolsDir, ['ep46'])
  assert.equal(missing.status, 1, `${missing.stdout}${missing.stderr}`)
  assert.match(`${missing.stdout}${missing.stderr}`, /缺必讀原檔.*audience-and-tone\.md/)

  review.audited = [
    'audience-and-tone.md',
    'voice-profile-奎叔.md',
    'card-format-system.md',
    'ep46/audience-brief.json',
  ]
  fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
  const pass = run(toolsDir, ['ep46'])
  assert.equal(pass.status, 0, `${pass.stdout}${pass.stderr}`)
  assert.match(pass.stdout, /PASS: 製程收據有效/)

  const coverFinding = review.items['CARD-COVER-02']
  review.items['CARD-COVER-02'] = coverFinding.replace(/^淘汰平淡候選：.*$/m, '')
  fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
  const blandEvidenceMissing = run(toolsDir, ['ep46'])
  assert.equal(blandEvidenceMissing.status, 1, `${blandEvidenceMissing.stdout}${blandEvidenceMissing.stderr}`)
  assert.match(`${blandEvidenceMissing.stdout}${blandEvidenceMissing.stderr}`, /CARD-COVER-02 缺四行證據：淘汰平淡候選/)
  review.items['CARD-COVER-02'] = coverFinding
  fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)

  const briefPath = path.join(epDir, 'audience-brief.json')
  const brief = JSON.parse(fs.readFileSync(briefPath, 'utf8'))
  brief.named_subject = '緯穎'
  fs.writeFileSync(briefPath, `${JSON.stringify(brief, null, 2)}\n`)
  const drift = run(toolsDir, ['ep46'])
  assert.equal(drift.status, 1, `${drift.stdout}${drift.stderr}`)
  assert.match(`${drift.stdout}${drift.stderr}`, /audience snapshot 與 current brief/)
})

test('EP45 保持 legacy 相容，不要求新增 audience 欄', (t) => {
  const { podcastDir, toolsDir, epDir } = makeFixture(t)
  const ep45 = path.join(podcastDir, 'ep45')
  fs.renameSync(epDir, ep45)
  const briefPath = path.join(ep45, 'audience-brief.json')
  fs.rmSync(briefPath)

  const init = run(toolsDir, ['ep45', '--scope', 'cards', '--init'])
  assert.equal(init.status, 0, `${init.stdout}${init.stderr}`)
  const receiptPath = path.join(ep45, 'card-process-receipt.json')
  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
  const review = receipt.reviews[0]
  review.reviewers = ['Claude', 'Codex']
  review.audited = ['card-format-system.md']
  for (const id of Object.keys(review.items)) review.items[id] = 'none unresolved'
  fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)

  const pass = run(toolsDir, ['ep45'])
  assert.equal(pass.status, 0, `${pass.stdout}${pass.stderr}`)
  assert.ok(!Object.hasOwn(review.items, 'CARD-AUD-01'))
  assert.ok(!Object.hasOwn(review.items, 'CARD-COVER-02'))
})

test('深兩層以上的 HTML 仍會形成 scope，不得用資料夾深度繞過', (t) => {
  const { toolsDir, epDir } = makeFixture(t)
  const deepDir = path.join(epDir, 'social', 'ig', 'topic')
  fs.mkdirSync(deepDir, { recursive: true })
  fs.writeFileSync(path.join(deepDir, 'deep.html'), '<main>深層圖卡</main>\n')

  const init = run(toolsDir, ['ep46', '--scope', 'social/ig/topic', '--init'])
  assert.equal(init.status, 0, `${init.stdout}${init.stderr}`)
  const verify = run(toolsDir, ['ep46'])
  assert.equal(verify.status, 1)
  assert.match(`${verify.stdout}${verify.stderr}`, /❌ social\/ig\/topic/)
})

test('episode root symlink 與非 ep token 都不得觸發 --init 寫入', (t) => {
  const { toolsDir, epDir } = makeFixture(t)
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'card-process-outside-'))
  t.after(() => fs.rmSync(outside, { recursive: true, force: true }))
  fs.rmSync(epDir, { recursive: true, force: true })
  fs.symlinkSync(outside, epDir, 'dir')

  const escaped = run(toolsDir, ['ep46', '--scope', 'cards', '--init'])
  assert.equal(escaped.status, 2, `${escaped.stdout}${escaped.stderr}`)
  assert.match(`${escaped.stdout}${escaped.stderr}`, /經 symlink 解析到 podcast\/ 外/)

  const traversal = run(toolsDir, ['../outside', '--scope', 'cards', '--init'])
  assert.equal(traversal.status, 2, `${traversal.stdout}${traversal.stderr}`)
  assert.match(`${traversal.stdout}${traversal.stderr}`, /用法/)
})
