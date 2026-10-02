import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { currentCanonicalRefs } from './lib/audience-tone-contract.mjs'
import { freezeBoundMethods } from './lib/bound-method-snapshots.mjs'

const sourceTools = path.dirname(fileURLToPath(import.meta.url))

function makeFixture(t, episode = 46) {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'card-audience-'))
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }))
  const podcastDir = path.join(repo, 'podcast')
  const toolsDir = path.join(podcastDir, 'tools')
  const libDir = path.join(toolsDir, 'lib')
  const epDir = path.join(podcastDir, `ep${episode}`)
  const cardDir = path.join(epDir, 'cards')
  fs.mkdirSync(libDir, { recursive: true })
  fs.mkdirSync(cardDir, { recursive: true })
  fs.copyFileSync(path.join(sourceTools, 'check-card-process.mjs'), path.join(toolsDir, 'check-card-process.mjs'))
  fs.copyFileSync(
    path.join(sourceTools, 'lib', 'audience-tone-contract.mjs'),
    path.join(libDir, 'audience-tone-contract.mjs'),
  )
  for (const moduleName of ['bound-method-snapshots.mjs', 'bound-method-roles.mjs']) {
    fs.copyFileSync(path.join(sourceTools, 'lib', moduleName), path.join(libDir, moduleName))
  }
  fs.copyFileSync(
    path.join(sourceTools, 'lib', 'voice-05-contract.mjs'),
    path.join(libDir, 'voice-05-contract.mjs'),
  )
  fs.copyFileSync(
    path.join(sourceTools, 'lib', 'recording-adaptation-chain.mjs'),
    path.join(libDir, 'recording-adaptation-chain.mjs'),
  )
  fs.copyFileSync(
    path.join(sourceTools, 'lib', 'recording-text-correction-chain.mjs'),
    path.join(libDir, 'recording-text-correction-chain.mjs'),
  )
  fs.copyFileSync(
    path.join(sourceTools, 'lib', 'card-role-projection.mjs'),
    path.join(libDir, 'card-role-projection.mjs'),
  )
  fs.copyFileSync(
    path.join(sourceTools, 'lib', 'friday-release-markers.mjs'),
    path.join(libDir, 'friday-release-markers.mjs'),
  )
  fs.writeFileSync(path.join(podcastDir, 'audience-and-tone.md'), '> **CANONICAL · v1.3 · 2026-08-14**\n')
  fs.writeFileSync(path.join(podcastDir, 'voice-profile-奎叔.md'), '# Voice\n')
  fs.writeFileSync(path.join(podcastDir, 'card-format-system.md'), '# Card\n')
  fs.writeFileSync(path.join(epDir, 'research.md'), '# evidence\n')
  fs.writeFileSync(path.join(cardDir, 'card.html'), '<main>緯創毛利追蹤</main>\n')

  const brief = {
    schema_version: 'audience-brief/v1',
    episode: `EP${episode}`,
    audience_version: '1.3',
    canonical_refs: currentCanonicalRefs(podcastDir),
    primary_entry_state: 'newcomer',
    secondary_entry_state: 'loyal',
    planned_outputs: ['podcast', 'carousel'],
    ...(episode >= 48 ? {
      carousel_scopes: [{ scope: 'cards', audience_binding: 'episode' }],
    } : {}),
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

function fillStructuredReview(review, episode) {
  review.reviewers = ['Claude copy reviewer', 'Codex visual reviewer']
  review.audited = [
    'audience-and-tone.md',
    'voice-profile-奎叔.md',
    'card-format-system.md',
    `ep${episode}/audience-brief.json`,
  ]
  for (const id of Object.keys(review.items)) {
    review.items[id] = { status: 'pass', note: `${id} current artifact finding: none unresolved` }
  }
  review.items['CARD-COVER-02'] = episode >= 50 && review.scope === '每週台股大小事'
    ? {
        status: 'n_a',
        note: '固定系列 h1 依 CARD-WEEKLY-H1-01 驗；本 scope 不另造動態封面命題。',
      }
    : {
        status: 'pass',
        note: [
          '主標：緯創漲過一輪，毛利接得住嗎？',
          '具體錨點：目前股價與下一季毛利率',
          '觀眾問題：漲過以後還值不值得等',
          '淘汰平淡候選：緯創財報解析；只是內容分類，沒有利害或衝突',
        ].join('\n'),
      }
}

function fillLegacyReview(review, episode) {
  fillStructuredReview(review, episode)
  for (const [id, value] of Object.entries(review.items)) {
    review.items[id] = value.note
  }
}

const eventsOverride = {
  scope: '每週台股大小事',
  audience_binding: 'override',
  named_subject: '上週四件已發生事件與對應個股',
  current_conflict: '好消息陸續出現，相關個股卻沒有一起漲。',
  stock_or_financial_payoff: '把事件逐一接回公司營收、獲利與實際價格反應。',
  next_public_checkpoint: '2026-08-28(Fri) 收盤逐檔回看。',
}

function makeTwoScopeReceipt(t, eventsDeclaration = eventsOverride, episode = 48) {
  const fixture = makeFixture(t, episode)
  const { toolsDir, epDir } = fixture
  const eventsDir = path.join(epDir, '每週台股大小事')
  fs.mkdirSync(eventsDir)
  fs.writeFileSync(
    path.join(eventsDir, 'events.html'),
    '<html data-series="weekly-taiwan-watch"><main><h1 class="cover-title">每週台股大小事</h1><p>上週四件已發生事件與對應個股：好消息到齊，相關股卻沒有一起漲。</p></main></html>\n',
  )

  const briefPath = path.join(epDir, 'audience-brief.json')
  const brief = JSON.parse(fs.readFileSync(briefPath, 'utf8'))
  brief.carousel_scopes = [
    { scope: 'cards', audience_binding: 'episode' },
    structuredClone(eventsDeclaration),
  ]
  fs.writeFileSync(briefPath, `${JSON.stringify(brief, null, 2)}\n`)

  if (episode >= 50) {
    fs.writeFileSync(path.join(epDir, 'cards', 'card.png'), 'fixture-png')
    fs.writeFileSync(path.join(eventsDir, 'events-cover.png'), 'fixture-png')
    fs.writeFileSync(path.join(epDir, 'deliverables.json'), `${JSON.stringify({
      artifacts: {
        friday_carousel: { html: 'cards/card.html', cover: 'cards/card.png' },
        weekly_taiwan_watch: {
          html: './每週台股大小事/events.html',
          cards: { cover: '每週台股大小事/events-cover.png' },
        },
      },
    }, null, 2)}\n`)
  }

  for (const scope of ['cards', '每週台股大小事']) {
    const init = run(toolsDir, [`ep${episode}`, '--scope', scope, '--init'])
    assert.equal(init.status, 0, `${init.stdout}${init.stderr}`)
  }
  const receiptPath = path.join(epDir, 'card-process-receipt.json')
  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
  for (const review of receipt.reviews) fillStructuredReview(review, episode)
  fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
  return { ...fixture, briefPath, receiptPath, brief, receipt }
}

test('每週台股大小事豁免只認 exact HTML marker＋h1＋唯一 deliverables role，資料夾名與註解都不能冒用', (t) => {
  const { toolsDir, epDir, receiptPath, receipt } = makeTwoScopeReceipt(t, eventsOverride, 50)
  const weekly = receipt.reviews.find((review) => review.scope === '每週台股大小事')
  const other = receipt.reviews.find((review) => review.scope === 'cards')
  assert.equal(weekly.items['CARD-COVER-02'].status, 'n_a')
  const baseline = run(toolsDir, ['ep50'])
  assert.equal(baseline.status, 0, `${baseline.stdout}${baseline.stderr}`)

  weekly.items['CARD-COVER-02'] = {
    status: 'pass',
    note: [
      '主標：每週台股大小事',
      '具體錨點：固定系列名',
      '觀眾問題：本週事件有哪些',
      '淘汰平淡候選：無；固定系列名不做動態候選',
    ].join('\n'),
  }
  fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
  const fakeDynamicReview = run(toolsDir, ['ep50'])
  assert.equal(fakeDynamicReview.status, 1, `${fakeDynamicReview.stdout}${fakeDynamicReview.stderr}`)
  assert.match(`${fakeDynamicReview.stdout}${fakeDynamicReview.stderr}`, /必須 status=n_a/u)

  weekly.items['CARD-COVER-02'] = {
    status: 'n_a',
    note: '固定系列 h1 依 CARD-WEEKLY-H1-01 驗；本 scope 不另造動態封面命題。',
  }
  other.items['CARD-COVER-02'] = { status: 'n_a', note: '誤用固定系列豁免。' }
  fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
  const leakedExemption = run(toolsDir, ['ep50'])
  assert.equal(leakedExemption.status, 1, `${leakedExemption.stdout}${leakedExemption.stderr}`)
  assert.match(`${leakedExemption.stdout}${leakedExemption.stderr}`, /CARD-COVER-02 不允許 status=n_a/u)

  other.items['CARD-COVER-02'] = {
    status: 'pass',
    note: [
      '主標：緯創漲過一輪，毛利接得住嗎？',
      '具體錨點：目前股價與下一季毛利率',
      '觀眾問題：漲過以後還值不值得等',
      '淘汰平淡候選：緯創財報解析；只是內容分類，沒有利害或衝突',
    ].join('\n'),
  }
  const deliverablesPath = path.join(epDir, 'deliverables.json')
  const baselineDeliverables = JSON.parse(fs.readFileSync(deliverablesPath, 'utf8'))

  const wrongRole = structuredClone(baselineDeliverables)
  wrongRole.artifacts.weekly_event_review = wrongRole.artifacts.weekly_taiwan_watch
  delete wrongRole.artifacts.weekly_taiwan_watch
  fs.writeFileSync(deliverablesPath, `${JSON.stringify(wrongRole, null, 2)}\n`)
  const folderNameCannotGrant = run(toolsDir, ['ep50'])
  assert.equal(folderNameCannotGrant.status, 1, `${folderNameCannotGrant.stdout}${folderNameCannotGrant.stderr}`)
  assert.match(`${folderNameCannotGrant.stdout}${folderNameCannotGrant.stderr}`, /deliverables\.weekly_taiwan_watch 必須只綁 current 一份 weekly source HTML/u)

  const missingRole = structuredClone(baselineDeliverables)
  delete missingRole.artifacts.weekly_taiwan_watch
  fs.writeFileSync(deliverablesPath, `${JSON.stringify(missingRole, null, 2)}\n`)
  const missing = run(toolsDir, ['ep50'])
  assert.equal(missing.status, 1, `${missing.stdout}${missing.stderr}`)
  assert.match(`${missing.stdout}${missing.stderr}`, /實際 0 份：無/u)
  const missingInit = run(toolsDir, ['ep50', '--scope', '每週台股大小事', '--init'])
  assert.equal(missingInit.status, 1, `${missingInit.stdout}${missingInit.stderr}`)
  assert.match(`${missingInit.stdout}${missingInit.stderr}`, /REFUSE:.*實際 0 份：無/u)

  const duplicateRole = structuredClone(baselineDeliverables)
  duplicateRole.artifacts.weekly_event_review = duplicateRole.artifacts.weekly_taiwan_watch
  fs.writeFileSync(deliverablesPath, `${JSON.stringify(duplicateRole, null, 2)}\n`)
  const duplicated = run(toolsDir, ['ep50'])
  assert.equal(duplicated.status, 1, `${duplicated.stdout}${duplicated.stderr}`)
  assert.match(`${duplicated.stdout}${duplicated.stderr}`, /必須恰好對應一個 deliverables role，實際 2 個/u)

  const invalidRolePath = structuredClone(baselineDeliverables)
  invalidRolePath.artifacts.weekly_taiwan_watch.html = {
    primary: './每週台股大小事/events.html',
    escaped: '/tmp/not-an-episode-artifact.html',
  }
  fs.writeFileSync(deliverablesPath, `${JSON.stringify(invalidRolePath, null, 2)}\n`)
  const invalidPath = run(toolsDir, ['ep50'])
  assert.equal(invalidPath.status, 1, `${invalidPath.stdout}${invalidPath.stderr}`)
  assert.match(`${invalidPath.stdout}${invalidPath.stderr}`, /含不合法 artifact path/u)

  const invalidOtherRolePath = structuredClone(baselineDeliverables)
  invalidOtherRolePath.artifacts.weekly_event_review = '/tmp/not-an-episode-artifact.html'
  fs.writeFileSync(deliverablesPath, `${JSON.stringify(invalidOtherRolePath, null, 2)}\n`)
  const invalidOtherPath = run(toolsDir, ['ep50'])
  assert.equal(invalidOtherPath.status, 1, `${invalidOtherPath.stdout}${invalidOtherPath.stderr}`)
  assert.match(
    `${invalidOtherPath.stdout}${invalidOtherPath.stderr}`,
    /deliverables\.weekly_event_review 含不合法 artifact path/u,
  )

  const nonPathOtherRole = structuredClone(baselineDeliverables)
  nonPathOtherRole.artifacts.weekly_event_review = 123
  fs.writeFileSync(deliverablesPath, `${JSON.stringify(nonPathOtherRole, null, 2)}\n`)
  const nonPathValue = run(toolsDir, ['ep50'])
  assert.equal(nonPathValue.status, 1, `${nonPathValue.stdout}${nonPathValue.stderr}`)
  assert.match(
    `${nonPathValue.stdout}${nonPathValue.stderr}`,
    /deliverables\.weekly_event_review 含非路徑 artifact value：123/u,
  )

  fs.writeFileSync(deliverablesPath, `${JSON.stringify(baselineDeliverables, null, 2)}\n`)
  const weeklyHtmlPath = path.join(epDir, '每週台股大小事', 'events.html')
  const weeklyHtml = fs.readFileSync(weeklyHtmlPath, 'utf8')
  fs.writeFileSync(weeklyHtmlPath, weeklyHtml.replace('data-series=', 'x-data-series='))
  const prefixedAttribute = run(toolsDir, ['ep50'])
  assert.equal(prefixedAttribute.status, 1, `${prefixedAttribute.stdout}${prefixedAttribute.stderr}`)
  assert.match(`${prefixedAttribute.stdout}${prefixedAttribute.stderr}`, /CARD-COVER-02 不允許 status=n_a/u)

  fs.writeFileSync(weeklyHtmlPath, weeklyHtml.replace(
    '<html data-series="weekly-taiwan-watch">',
    '<!-- <html data-series="weekly-taiwan-watch"> --><html>',
  ))
  const commentMarker = run(toolsDir, ['ep50'])
  assert.equal(commentMarker.status, 1, `${commentMarker.stdout}${commentMarker.stderr}`)
  assert.match(`${commentMarker.stdout}${commentMarker.stderr}`, /CARD-COVER-02 不允許 status=n_a/u)

  fs.writeFileSync(weeklyHtmlPath, weeklyHtml.replace('>每週台股大小事</h1>', '>動態主標</h1>'))
  const wrongTitle = run(toolsDir, ['ep50'])
  assert.equal(wrongTitle.status, 1, `${wrongTitle.stdout}${wrongTitle.stderr}`)
  assert.match(`${wrongTitle.stdout}${wrongTitle.stderr}`, /cover-title h1 不是逐字「每週台股大小事」/u)
  fs.writeFileSync(weeklyHtmlPath, weeklyHtml)

  const secondDir = path.join(epDir, '另一組')
  fs.mkdirSync(secondDir)
  fs.writeFileSync(
    path.join(secondDir, 'other.html'),
    '<html data-series="weekly-taiwan-watch"><h1 class="cover-title">每週台股大小事</h1></html>\n',
  )
  const twoWeeklyHtml = structuredClone(baselineDeliverables)
  twoWeeklyHtml.artifacts.weekly_taiwan_watch.html = {
    primary: './每週台股大小事/events.html',
    duplicate: '另一組/other.html',
  }
  fs.writeFileSync(deliverablesPath, `${JSON.stringify(twoWeeklyHtml, null, 2)}\n`)
  const roleReused = run(toolsDir, ['ep50', '--scope', '另一組', '--init'])
  assert.equal(roleReused.status, 1, `${roleReused.stdout}${roleReused.stderr}`)
  assert.match(`${roleReused.stdout}${roleReused.stderr}`, /實際 2 份/u)
})

test('EP46 卡收據必綁 audience snapshot、封面停留證據、四份必讀檔與 CARD-AUD-01', (t) => {
  const { podcastDir, toolsDir, epDir } = makeFixture(t)
  const init = run(toolsDir, ['ep46', '--scope', 'cards', '--init'])
  assert.equal(init.status, 0, `${init.stdout}${init.stderr}`)

  const receiptPath = path.join(epDir, 'card-process-receipt.json')
  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
  const review = receipt.reviews[0]
  assert.deepEqual(review.items['CARD-AUD-01'], { status: 'blocked', note: '' })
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

  const originalReviewers = review.reviewers
  review.reviewers = ['Codex', 'Codex\u200b']
  fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
  const zeroWidthSolo = run(toolsDir, ['ep46'])
  assert.equal(zeroWidthSolo.status, 1, `${zeroWidthSolo.stdout}${zeroWidthSolo.stderr}`)
  assert.match(`${zeroWidthSolo.stdout}${zeroWidthSolo.stderr}`, /reviewers 正規化後只有 1 個/)
  review.reviewers = originalReviewers
  fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)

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

test('mutation witness (a)：carousel_scopes 指向不存在系列目錄必紅', (t) => {
  const { toolsDir, briefPath, brief } = makeTwoScopeReceipt(t)
  const nonexistent = structuredClone(brief)
  nonexistent.carousel_scopes[1].scope = '不存在的系列'
  fs.writeFileSync(briefPath, `${JSON.stringify(nonexistent, null, 2)}\n`)
  const nonexistentResult = run(toolsDir, ['ep48'])
  assert.equal(nonexistentResult.status, 1, `${nonexistentResult.stdout}${nonexistentResult.stderr}`)
  assert.match(`${nonexistentResult.stdout}${nonexistentResult.stderr}`, /scope="不存在的系列" 不存在/)
})

test('EP48 current 系列漏明文 binding 必紅，不能把忘填當成 episode fallback', (t) => {
  const { toolsDir, briefPath, brief } = makeTwoScopeReceipt(t)
  const missing = structuredClone(brief)
  missing.carousel_scopes = missing.carousel_scopes.filter((entry) => entry.scope !== '每週台股大小事')
  fs.writeFileSync(briefPath, `${JSON.stringify(missing, null, 2)}\n`)
  const missingResult = run(toolsDir, ['ep48'])
  assert.equal(missingResult.status, 1, `${missingResult.stdout}${missingResult.stderr}`)
  assert.match(`${missingResult.stdout}${missingResult.stderr}`, /scope="每週台股大小事" 未在 carousel_scopes 明文宣告/)
})

test('mutation witness (b)：兩組卡中一組明文 episode 但內容不符，CARD-AUD-01 blocked 必紅', (t) => {
  const episodeDeclaration = { scope: '每週台股大小事', audience_binding: 'episode' }
  const { toolsDir, epDir, receiptPath, receipt } = makeTwoScopeReceipt(t, episodeDeclaration)
  const eventsHtml = fs.readFileSync(path.join(epDir, '每週台股大小事', 'events.html'), 'utf8')
  assert.match(eventsHtml, /上週四件已發生事件與對應個股/)
  assert.doesNotMatch(eventsHtml, /緯創/)

  const eventsReview = receipt.reviews.find((review) => review.scope === '每週台股大小事')
  eventsReview.items['CARD-AUD-01'] = {
    status: 'blocked',
    note: '卡面主角是上週四件事件與對應個股，與 episode 層主角「緯創」不符；需要 per-scope override。',
    blocker_ref: 'audience-brief/v1 carousel_scopes',
  }
  fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
  const blocked = run(toolsDir, ['ep48'])
  assert.equal(blocked.status, 1, `${blocked.stdout}${blocked.stderr}`)
  assert.match(`${blocked.stdout}${blocked.stderr}`, /CARD-AUD-01 status=blocked：卡面主角是上週四件事件/)
})

test('mutation witness (c)：兩組卡逐系列正確 episode／override binding 才綠', (t) => {
  const { toolsDir, receipt } = makeTwoScopeReceipt(t)
  const correct = run(toolsDir, ['ep48'])
  assert.equal(correct.status, 0, `${correct.stdout}${correct.stderr}`)
  assert.match(correct.stdout, /✅ cards/)
  assert.match(correct.stdout, /✅ 每週台股大小事/)
  assert.match(correct.stdout, /PASS: 製程收據有效/)

  const byScope = new Map(receipt.reviews.map((review) => [review.scope, review]))
  assert.equal(byScope.get('cards').audience.audience_binding, 'episode')
  assert.equal(byScope.get('每週台股大小事').audience.audience_binding, 'override')
  assert.equal(byScope.get('每週台股大小事').audience.named_subject, '上週四件已發生事件與對應個股')
})

test('EP48 實際有卡時，漏 planned_outputs=carousel 不得關掉 scope gate', (t) => {
  const { toolsDir, briefPath, brief } = makeTwoScopeReceipt(t)
  const undeclared = structuredClone(brief)
  undeclared.planned_outputs = undeclared.planned_outputs.filter((output) => output !== 'carousel')
  delete undeclared.carousel_scopes
  fs.writeFileSync(briefPath, `${JSON.stringify(undeclared, null, 2)}\n`)

  const result = run(toolsDir, ['ep48'])
  assert.equal(result.status, 1, `${result.stdout}${result.stderr}`)
  assert.match(`${result.stdout}${result.stderr}`, /current 已有卡面 artifact，但 planned_outputs 未宣告 carousel/)
})

test('EP48 PNG/JPG-only carousel 仍須 scope binding 並綁進 receipt', (t) => {
  const { toolsDir, epDir } = makeFixture(t, 48)
  const htmlPath = path.join(epDir, 'cards', 'card.html')
  fs.rmSync(htmlPath)
  fs.writeFileSync(path.join(epDir, 'cards', 'card.PNG'), 'png-fixture')

  const init = run(toolsDir, ['ep48', '--scope', 'cards', '--init'])
  assert.equal(init.status, 0, `${init.stdout}${init.stderr}`)
  const receiptPath = path.join(epDir, 'card-process-receipt.json')
  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
  assert.deepEqual(receipt.reviews[0].cards.map((card) => card.rel), ['cards/card.PNG'])
  fillStructuredReview(receipt.reviews[0], 48)
  fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)

  const pass = run(toolsDir, ['ep48'])
  assert.equal(pass.status, 0, `${pass.stdout}${pass.stderr}`)
  assert.match(pass.stdout, /✅ cards：1 份卡面 source/)
})

test('真實系列目錄可命名為根目錄卡，不與虛擬 root scope 混淆', (t) => {
  const { toolsDir, epDir } = makeFixture(t, 48)
  fs.renameSync(path.join(epDir, 'cards'), path.join(epDir, '根目錄卡'))
  const briefPath = path.join(epDir, 'audience-brief.json')
  const brief = JSON.parse(fs.readFileSync(briefPath, 'utf8'))
  brief.carousel_scopes[0].scope = '根目錄卡'
  fs.writeFileSync(briefPath, `${JSON.stringify(brief, null, 2)}\n`)

  const init = run(toolsDir, ['ep48', '--scope', '根目錄卡', '--init'])
  assert.equal(init.status, 0, `${init.stdout}${init.stderr}`)
  const receiptPath = path.join(epDir, 'card-process-receipt.json')
  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
  fillStructuredReview(receipt.reviews[0], 48)
  fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
  const pass = run(toolsDir, ['ep48'])
  assert.equal(pass.status, 0, `${pass.stdout}${pass.stderr}`)
})

test('系列目錄名 __proto__ 不得污染 scope table 或繞成 N/A', (t) => {
  const { toolsDir, epDir } = makeFixture(t, 48)
  fs.renameSync(path.join(epDir, 'cards'), path.join(epDir, '__proto__'))
  const briefPath = path.join(epDir, 'audience-brief.json')
  const brief = JSON.parse(fs.readFileSync(briefPath, 'utf8'))
  brief.carousel_scopes[0].scope = '__proto__'
  fs.writeFileSync(briefPath, `${JSON.stringify(brief, null, 2)}\n`)

  const missingReceipt = run(toolsDir, ['ep48'])
  assert.equal(missingReceipt.status, 1, `${missingReceipt.stdout}${missingReceipt.stderr}`)
  assert.match(`${missingReceipt.stdout}${missingReceipt.stderr}`, /沒有 card-process-receipt\.json — 1 個系列/)
  assert.doesNotMatch(`${missingReceipt.stdout}${missingReceipt.stderr}`, /沒有卡面 artifact/)

  const init = run(toolsDir, ['ep48', '--scope', '__proto__', '--init'])
  assert.equal(init.status, 0, `${init.stdout}${init.stderr}`)
  const receiptPath = path.join(epDir, 'card-process-receipt.json')
  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
  fillStructuredReview(receipt.reviews[0], 48)
  fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
  const pass = run(toolsDir, ['ep48'])
  assert.equal(pass.status, 0, `${pass.stdout}${pass.stderr}`)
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

test('深兩層以上與大小寫 .HTM 仍會形成 scope，不得用路徑或副檔名繞過', (t) => {
  const { toolsDir, epDir } = makeFixture(t)
  const deepDir = path.join(epDir, 'social', 'ig', 'topic')
  fs.mkdirSync(deepDir, { recursive: true })
  fs.writeFileSync(path.join(deepDir, 'deep.HTM'), '<main>深層圖卡</main>\n')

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

test('structured status mutation witness：blocked 必紅，僅改成 pass 後必綠', (t) => {
  const { toolsDir, epDir } = makeFixture(t)
  const init = run(toolsDir, ['ep46', '--scope', 'cards', '--init'])
  assert.equal(init.status, 0, `${init.stdout}${init.stderr}`)

  const receiptPath = path.join(epDir, 'card-process-receipt.json')
  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
  const review = receipt.reviews[0]
  fillLegacyReview(review, 46)
  review.items['CARD-AUD-01'] = {
    status: 'blocked',
    note: 'scope binding 尚未補齊，本項不代簽',
    blocker_ref: 'AUD-SCOPE-01',
  }
  fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)

  const blocked = run(toolsDir, ['ep46'])
  assert.equal(blocked.status, 1, `${blocked.stdout}${blocked.stderr}`)
  assert.match(
    `${blocked.stdout}${blocked.stderr}`,
    /CARD-AUD-01 status=blocked：scope binding 尚未補齊，本項不代簽/,
  )
  assert.match(`${blocked.stdout}${blocked.stderr}`, /FAIL: 製程收據不完整/)
  assert.doesNotMatch(`${blocked.stdout}${blocked.stderr}`, /PASS: 製程收據有效/)

  review.items['CARD-AUD-01'].status = 'pass'
  fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
  const pass = run(toolsDir, ['ep46'])
  assert.equal(pass.status, 0, `${pass.stdout}${pass.stderr}`)
  assert.match(pass.stdout, /PASS: 製程收據有效/)

  fillStructuredReview(review, 46)
  fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
  const fullyStructured = run(toolsDir, ['ep46'])
  assert.equal(fullyStructured.status, 0, `${fullyStructured.stdout}${fullyStructured.stderr}`)
  assert.doesNotMatch(`${fullyStructured.stdout}${fullyStructured.stderr}`, /legacy 未宣告 status/)
})

test('structured item status 採 closed enum，n_a 必須留下 note', (t) => {
  const { toolsDir, epDir } = makeFixture(t)
  const init = run(toolsDir, ['ep46', '--scope', 'cards', '--init'])
  assert.equal(init.status, 0, `${init.stdout}${init.stderr}`)

  const receiptPath = path.join(epDir, 'card-process-receipt.json')
  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
  const review = receipt.reviews[0]
  fillLegacyReview(review, 46)

  review.items['CARD-AUD-01'] = { note: '沒有 status 不得預設 pass' }
  fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
  const missing = run(toolsDir, ['ep46'])
  assert.equal(missing.status, 1, `${missing.stdout}${missing.stderr}`)
  assert.match(`${missing.stdout}${missing.stderr}`, /CARD-AUD-01 status 缺失或不合法/)

  review.items['CARD-AUD-01'] = { status: 'approved', note: '非 canonical enum' }
  fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
  const unknown = run(toolsDir, ['ep46'])
  assert.equal(unknown.status, 1, `${unknown.stdout}${unknown.stderr}`)
  assert.match(`${unknown.stdout}${unknown.stderr}`, /CARD-AUD-01 status 缺失或不合法：approved/)

  review.items['CARD-AUD-01'] = { status: 'pass', note: '   ' }
  fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
  const emptyPassNote = run(toolsDir, ['ep46'])
  assert.equal(emptyPassNote.status, 1, `${emptyPassNote.stdout}${emptyPassNote.stderr}`)
  assert.match(`${emptyPassNote.stdout}${emptyPassNote.stderr}`, /CARD-AUD-01 status=pass 必須填 note/)

  review.items['CARD-AUD-01'] = { status: 'pass', note: '受眾契約已逐張核對', blocker_ref: {} }
  fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
  const invalidBlockerRef = run(toolsDir, ['ep46'])
  assert.equal(invalidBlockerRef.status, 1, `${invalidBlockerRef.stdout}${invalidBlockerRef.stderr}`)
  assert.match(`${invalidBlockerRef.stdout}${invalidBlockerRef.stderr}`, /blocker_ref 若提供，必須是非空字串/)

  review.items['CARD-AUD-01'] = { status: 'pass', note: '受眾契約已逐張核對', statuss: 'blocked' }
  fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
  const unknownKey = run(toolsDir, ['ep46'])
  assert.equal(unknownKey.status, 1, `${unknownKey.stdout}${unknownKey.stderr}`)
  assert.match(`${unknownKey.stdout}${unknownKey.stderr}`, /CARD-AUD-01 有未知欄位：statuss/)

  review.items['CARD-AUD-01'] = []
  fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
  const invalidType = run(toolsDir, ['ep46'])
  assert.equal(invalidType.status, 1, `${invalidType.stdout}${invalidType.stderr}`)
  assert.match(`${invalidType.stdout}${invalidType.stderr}`, /CARD-AUD-01 格式不合法/)

  review.items['CARD-AUD-01'] = { status: 'pass', note: '受眾契約已逐張核對' }
  review.items['CARD-ILLO-02'] = { status: 'n_a', note: '   ' }
  fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
  const emptyNote = run(toolsDir, ['ep46'])
  assert.equal(emptyNote.status, 1, `${emptyNote.stdout}${emptyNote.stderr}`)
  assert.match(`${emptyNote.stdout}${emptyNote.stderr}`, /CARD-ILLO-02 status=n_a 必須填 note/)

  review.items['CARD-ILLO-02'] = { status: 'n_a', note: 'deterministic HTML/CSS，沒有 AI 生圖' }
  review.items['CARD-AUD-01'] = { status: 'n_a', note: '這組卡不做受眾對齊' }
  fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
  const selfExemption = run(toolsDir, ['ep46'])
  assert.equal(selfExemption.status, 1, `${selfExemption.stdout}${selfExemption.stderr}`)
  assert.match(`${selfExemption.stdout}${selfExemption.stderr}`, /CARD-AUD-01 不允許 status=n_a/)
})

test('legacy 字串 EP47 前警告但可過，EP48 起拒收', (t) => {
  for (const episode of [47, 48]) {
    const { toolsDir, epDir } = makeFixture(t, episode)
    const epArg = `ep${episode}`
    const init = run(toolsDir, [epArg, '--scope', 'cards', '--init'])
    assert.equal(init.status, 0, `${init.stdout}${init.stderr}`)

    const receiptPath = path.join(epDir, 'card-process-receipt.json')
    const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
    const review = receipt.reviews[0]
    fillLegacyReview(review, episode)
    fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)

    const verified = run(toolsDir, [epArg])
    assert.match(
      `${verified.stdout}${verified.stderr}`,
      /WARN_CARD_PROCESS_LEGACY_STATUS legacy 未宣告 status count=7 scope="cards" .* cutoff=EP48/,
    )
    if (episode === 47) {
      assert.equal(verified.status, 0, `${verified.stdout}${verified.stderr}`)
    } else {
      assert.equal(verified.status, 1, `${verified.stdout}${verified.stderr}`)
      assert.match(`${verified.stdout}${verified.stderr}`, /EP48 起拒收 legacy 字串/)
    }
  }
})

test('EP58 圖卡製程收據必審當集方法快照；root 標籤不能冒充', (t) => {
  const { podcastDir, toolsDir, epDir } = makeFixture(t, 58)
  const hash = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
  const cowork = path.join(epDir, 'cowork')
  fs.mkdirSync(cowork)
  const methodSources = [
    ['audience_and_tone', 'audience-and-tone.md'],
    ['voice_profile', 'voice-profile-奎叔.md'],
    ['card_format_system', 'card-format-system.md'],
  ]
  const researchBrief = path.join(cowork, 'brief.research.json')
  fs.writeFileSync(researchBrief, JSON.stringify({
    episode: 'ep58', phase: 'research', required_inputs: methodSources.map(([role, rel]) => ({
      role, path: rel, sha256: hash(path.join(podcastDir, rel)),
      bytes: fs.statSync(path.join(podcastDir, rel)).size, producer_lane: 'none',
    })),
  }))
  const briefSha256 = hash(researchBrief)
  freezeBoundMethods({ podcastDir, episode: 'ep58', briefSha256 })
  fs.writeFileSync(path.join(cowork, 'source-freeze.json'), JSON.stringify({
    schema_version: 'podcast-source-freeze/v1', episode: 'ep58', brief_research_sha256: briefSha256,
  }))
  const manifest = JSON.parse(fs.readFileSync(path.join(cowork, 'method-snapshots/manifest.json'), 'utf8'))

  const init = run(toolsDir, ['ep58', '--scope', 'cards', '--init'])
  assert.equal(init.status, 0, `${init.stdout}${init.stderr}`)
  const receiptPath = path.join(epDir, 'card-process-receipt.json')
  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
  const review = receipt.reviews[0]
  fillStructuredReview(review, 58)
  review.audited = [...manifest.inputs.map((input) => input.snapshot_path), 'ep58/audience-brief.json']
  fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
  const frozenPass = run(toolsDir, ['ep58'])
  assert.equal(frozenPass.status, 0, `${frozenPass.stdout}${frozenPass.stderr}`)

  fs.writeFileSync(path.join(podcastDir, 'voice-profile-奎叔.md'), '# New root voice\n')
  assert.equal(run(toolsDir, ['ep58']).status, 0)
  review.audited = ['audience-and-tone.md', 'voice-profile-奎叔.md', 'card-format-system.md', 'ep58/audience-brief.json']
  fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
  const rootLabels = run(toolsDir, ['ep58'])
  assert.equal(rootLabels.status, 1, `${rootLabels.stdout}${rootLabels.stderr}`)
  assert.match(`${rootLabels.stdout}${rootLabels.stderr}`, /CARD-AUD-01 缺必讀原檔/u)
})

// ── EP60 週五發行升格後的製程收據 transition（--release-rebind）──────────────
// 升格只換 HTML 根節點 marker；收據改綁升格後 HTML 必須對得上 release 收據的
// 草稿→升格那一對、只差 marker，且兩份當版復核原文對這個 scope 收據本身簽 ACCEPT。
const DRAFT_ROOT = 'data-draft="true" data-release-ready="false"'
const RELEASE_ROOT = 'data-draft="false" data-release-ready="true" data-issued-at="2026-10-01"'
const shaText = (text) => crypto.createHash('sha256').update(text).digest('hex')

function makeReleasedFriday(t, { releasedHtml = null, lastStage = 'FROZEN' } = {}) {
  const fixture = makeFixture(t, 60)
  const { podcastDir, toolsDir, epDir } = fixture
  const htmlPath = path.join(epDir, 'cards', 'card.html')
  const draftHtml = `<html ${DRAFT_ROOT} data-drafted-at="2026-09-30"><main>緯創毛利追蹤</main></html>\n`
  fs.writeFileSync(htmlPath, draftHtml)
  fs.writeFileSync(path.join(epDir, 'cards', 'card.png'), 'fixture-png')
  fs.writeFileSync(path.join(epDir, 'deliverables.json'), `${JSON.stringify({
    artifacts: { friday_carousel: { source_html: 'cards/card.html', cover: 'cards/card.png' } },
  }, null, 2)}\n`)
  const init = run(toolsDir, ['ep60', '--scope', 'cards', '--init'])
  assert.equal(init.status, 0, `${init.stdout}${init.stderr}`)
  const receiptPath = path.join(epDir, 'card-process-receipt.json')
  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
  for (const review of receipt.reviews) fillStructuredReview(review, 60)
  fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
  const draftCheck = run(toolsDir, ['ep60'])
  assert.equal(draftCheck.status, 0, `草稿收據本身要先 PASS：${draftCheck.stdout}${draftCheck.stderr}`)
  // 升格：producer 換 marker，release 收據記草稿→升格那一對。
  const promoted = releasedHtml ?? draftHtml.replace(DRAFT_ROOT, RELEASE_ROOT)
  fs.writeFileSync(htmlPath, promoted)
  const key = 'ep60/cards/card.html'
  const jobDir = path.join(podcastDir, 'data', 'card-jobs', 'ep60')
  fs.mkdirSync(jobDir, { recursive: true })
  const lines = [{ stage: 'PREPARING', draft: { [key]: shaText(draftHtml) } }, { stage: 'PROMOTED' }]
  if (lastStage === 'FROZEN') lines.push({ stage: 'FROZEN', outputs: { [key]: shaText(promoted) } })
  fs.writeFileSync(path.join(jobDir, 'friday-release.jsonl'), lines.map((line) => JSON.stringify(line)).join('\n') + '\n')
  return { ...fixture, receiptPath, draftHtml, promoted }
}
const EVIDENCE = ['reviews/claude-release-attest-1.md', 'reviews/codex-release-attest-1.md']
const stage = (toolsDir, evidence = EVIDENCE) => run(toolsDir, ['ep60', '--scope', 'cards', '--release-rebind',
  ...evidence.flatMap((rel) => ['--evidence', rel])])
function writeEvidence(epDir, digest, { claude = 'Claude', codex = 'Codex', verdict = 'ACCEPT' } = {}) {
  fs.mkdirSync(path.join(epDir, 'reviews'), { recursive: true })
  for (const [rel, who] of [[EVIDENCE[0], claude], [EVIDENCE[1], codex]]) {
    fs.writeFileSync(path.join(epDir, rel), `當版復核\nCARD_REVIEW_VERDICT: ${verdict}\nCARD_PROCESS_RELEASE_SHA256: ${digest}\nREVIEWER: ${who}\n`)
  }
}
const stagedDigest = (result) => result.stdout.match(/^CARD_PROCESS_RELEASE_SHA256=([a-f0-9]{64})$/mu)?.[1]

test('EP60 升格後：草稿收據失效；--release-rebind 預寫後仍紅，兩份當版復核簽同一 digest 才 PASS', (t) => {
  const { toolsDir, epDir, receiptPath, promoted } = makeReleasedFriday(t)
  const before = run(toolsDir, ['ep60'])
  assert.equal(before.status, 1)
  assert.match(before.stderr, /1 張卡在收據之後改過/u)
  assert.match(before.stderr, /必須是 --release-rebind 的 release_transition/u)

  const staged = stage(toolsDir)
  assert.equal(staged.status, 0, `${staged.stdout}${staged.stderr}`)
  const digest = stagedDigest(staged)
  assert.match(digest ?? '', /^[a-f0-9]{64}$/u)
  const entry = JSON.parse(fs.readFileSync(receiptPath, 'utf8')).reviews[0]
  assert.deepEqual(entry.cards, [{ rel: 'cards/card.html', sha256: shaText(promoted) }])
  assert.equal(entry.release_transition.to_sha256, shaText(promoted))
  const pending = run(toolsDir, ['ep60'])
  assert.equal(pending.status, 1, '還沒有當版復核就不能 PASS')
  assert.match(pending.stderr, /缺當版復核原文/u)

  writeEvidence(epDir, digest)
  const signed = run(toolsDir, ['ep60'])
  assert.equal(signed.status, 0, `${signed.stdout}${signed.stderr}`)
  assert.match(signed.stdout, /升格後當版復核/u)
  // 續跑：同一份預寫是 no-op，digest 不變。
  const again = stage(toolsDir)
  assert.equal(again.status, 0, `${again.stdout}${again.stderr}`)
  assert.equal(stagedDigest(again), digest)
})

test('EP60 升格後當版復核反例：digest 不符、同一 provider、REJECT、事後拿掉 transition 都紅', (t) => {
  for (const [label, mutate] of [
    ['digest 不符', (epDir) => writeEvidence(epDir, '0'.repeat(64))],
    ['同一 provider', (epDir, digest) => writeEvidence(epDir, digest, { codex: 'Claude' })],
    ['REJECT', (epDir, digest) => writeEvidence(epDir, digest, { verdict: 'REJECT' })],
    ['拿掉 transition 只留升格 sha', (epDir, digest, receiptPath) => {
      writeEvidence(epDir, digest)
      const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
      delete receipt.reviews[0].release_transition
      fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
    }],
    ['事後改 release 收據的升格 sha', (epDir, digest) => {
      writeEvidence(epDir, digest)
      const file = path.join(epDir, '..', 'data', 'card-jobs', 'ep60', 'friday-release.jsonl')
      const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line))
      lines.at(-1).outputs['ep60/cards/card.html'] = 'd'.repeat(64)
      fs.writeFileSync(file, lines.map((line) => JSON.stringify(line)).join('\n') + '\n')
    }],
    ['事後改 items', (epDir, digest, receiptPath) => {
      writeEvidence(epDir, digest)
      const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
      receipt.reviews[0].items['CARD-COPY-04'].note = 'edited after attestation'
      fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
    }],
  ]) {
    const { toolsDir, epDir, receiptPath } = makeReleasedFriday(t)
    const staged = stage(toolsDir)
    assert.equal(staged.status, 0, `${label}: ${staged.stdout}${staged.stderr}`)
    mutate(epDir, stagedDigest(staged), receiptPath)
    const result = run(toolsDir, ['ep60'])
    assert.equal(result.status, 1, `${label} 必須紅：${result.stdout}`)
  }
})

test('EP60 --release-rebind 拒絕：HTML 差異不只 marker、release 未 FROZEN、證據路徑不合法、已預寫不同證據', (t) => {
  {
    const { toolsDir, receiptPath } = makeReleasedFriday(t, {
      releasedHtml: `<html ${RELEASE_ROOT} data-drafted-at="2026-09-30"><main>緯創毛利追蹤（升格時偷改）</main></html>\n` })
    const before = fs.readFileSync(receiptPath)
    const staged = stage(toolsDir)
    assert.equal(staged.status, 1)
    assert.match(staged.stderr, /差異不只 release marker/u)
    assert.deepEqual(fs.readFileSync(receiptPath), before)
  }
  {
    const { toolsDir } = makeReleasedFriday(t, { lastStage: 'PROMOTED' })
    const staged = stage(toolsDir)
    assert.equal(staged.status, 1)
    assert.match(staged.stderr, /最後一筆不是 FROZEN/u)
  }
  {
    const { toolsDir } = makeReleasedFriday(t)
    assert.equal(stage(toolsDir, ['../claude.md', EVIDENCE[1]]).status, 1)
    assert.equal(stage(toolsDir, [EVIDENCE[0]]).status, 1)
    assert.equal(stage(toolsDir).status, 0)
    const other = stage(toolsDir, ['reviews/claude-release-attest-2.md', EVIDENCE[1]])
    assert.equal(other.status, 1)
    assert.match(other.stderr, /已有不同的 release_transition；不覆寫/u)
  }
})

test('EP60 --release-rebind 拒絕：草稿收據沒綁雙方接受的草稿 HTML 或本身不完整，不搬到升格版', (t) => {
  {
    const { toolsDir, receiptPath } = makeReleasedFriday(t)
    const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
    receipt.reviews[0].cards[0].sha256 = 'e'.repeat(64)
    fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
    const staged = stage(toolsDir)
    assert.equal(staged.status, 1)
    assert.match(staged.stderr, /舊收據不搬到升格版/u)
  }
  {
    const { toolsDir, receiptPath } = makeReleasedFriday(t)
    const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
    receipt.reviews[0].items['CARD-COPY-04'] = { status: 'blocked', note: '還沒審' }
    fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
    const staged = stage(toolsDir)
    assert.equal(staged.status, 1)
    assert.match(staged.stderr, /預寫後的收據仍不完整/u)
  }
})
