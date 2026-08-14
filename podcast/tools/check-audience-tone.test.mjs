import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import {
  AUDIENCE_BRIEF_SCHEMA,
  AUDIENCE_SIGNOFF_SCHEMA,
  currentCanonicalRefs,
  expectedHandoffArtifacts,
  requiredReviewIds,
  reviewSubjectSha256,
  sha256File,
  validateAudienceBrief,
  validateAudienceSignoff,
} from './lib/audience-tone-contract.mjs'

const toolsDir = path.dirname(fileURLToPath(import.meta.url))
const cli = path.join(toolsDir, 'check-audience-tone.mjs')

function fixture(t) {
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'audience-tone-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  const episodeDir = path.join(podcastDir, 'ep46')
  fs.mkdirSync(episodeDir, { recursive: true })
  fs.mkdirSync(path.join(podcastDir, 'tools'), { recursive: true })
  for (const template of ['audience-brief.template.json', 'audience-tone-signoff.template.json']) {
    fs.copyFileSync(path.join(toolsDir, template), path.join(podcastDir, 'tools', template))
  }
  fs.writeFileSync(path.join(podcastDir, 'audience-and-tone.md'), '# Audience\n> **CANONICAL · v1.2 · 2026-08-14**\n')
  fs.writeFileSync(path.join(podcastDir, 'voice-profile-奎叔.md'), '# Voice\n')
  fs.writeFileSync(path.join(podcastDir, 'card-format-system.md'), '# Card\n')
  fs.writeFileSync(path.join(episodeDir, 'research.md'), '# fact\n緯創資料來源\n')
  fs.writeFileSync(path.join(episodeDir, 'draft.md'), '緯創這一季毛利有沒有跟上？本集直接看財報。\n')
  fs.writeFileSync(path.join(episodeDir, 'title-and-description.md'), '緯創這一季留下多少獲利？\n')
  fs.writeFileSync(path.join(episodeDir, 'ep46-逐字稿.md'), '緯創這一季毛利有沒有跟上？本集直接看財報。\n')
  const audioPath = path.join(episodeDir, 'EP46-final.mp3')
  fs.writeFileSync(audioPath, 'fixture audio bytes\n')
  const targets = ['draft.md', 'title-and-description.md'].map((rel) => ({
    kind: 'text',
    rel,
    sha256: sha256File(path.join(episodeDir, rel)),
    bytes: fs.statSync(path.join(episodeDir, rel)).size,
  }))
  fs.writeFileSync(path.join(episodeDir, 'recording-binding.json'), `${JSON.stringify({
    episode: 'EP46',
    audio: {
      rel: 'ep46/EP46-final.mp3',
      sha256: sha256File(audioPath),
      bytes: fs.statSync(audioPath).size,
    },
    targets,
  }, null, 2)}\n`)
  return { podcastDir, episodeDir }
}

function validBrief(podcastDir) {
  return {
    schema_version: AUDIENCE_BRIEF_SCHEMA,
    episode: 'EP46',
    audience_version: '1.2',
    canonical_refs: currentCanonicalRefs(podcastDir),
    primary_entry_state: 'newcomer',
    secondary_entry_state: 'loyal',
    planned_outputs: ['podcast'],
    content_job_primary: '交付判讀',
    content_job_secondary: ['定位', '留下下一步'],
    named_subject: '緯創',
    current_conflict: '營收成長，毛利有沒有跟上',
    one_sentence_answer: '先看下一季毛利與 EPS 能不能接上。',
    minimum_context_for_newcomer: '緯創是固定追蹤清單的一員，不是本週臨時挑的股票。',
    evidence: [
      { claim: '固定追蹤清單有留下入選紀錄', source: 'ep46/research.md#fact' },
      { claim: '毛利率要跟公司前一季比較', source: 'ep46/research.md#fact' },
    ],
    stock_or_financial_payoff: '把營收成長接回下一季毛利率與 EPS。',
    next_public_checkpoint: '下次財報公告後重看毛利率與 EPS。',
    conditional_topics: {
      performance: {
        applies: false,
        not_applicable_reason: '本集不宣稱追蹤清單績效。',
        denominator: null,
        basis: null,
        tracking_vs_holdings_boundary: null,
      },
      valuation: {
        applies: false,
        not_applicable_reason: '本測試只驗一般內容 brief。',
        as_of: null,
        method_by_subject: null,
        financial_quality_check: null,
        post_snapshot_evidence: null,
      },
    },
    audience_evidence: {
      observed_facts: ['使用者要求先交代固定追蹤清單脈絡。'],
      inferences: ['新觀眾需要一句最低背景。'],
      unknowns: ['新觀眾與熟客的實際比例未知。'],
      forbidden_inferences: ['不得自行假設受眾年齡或投資經驗。'],
    },
    measurement: {
      hypothesis: 'H2：先補最低背景可降低理解成本。',
      primary_metric: '每千 reach 的名單脈絡相關留言數。',
    },
  }
}

function anchorFor(id) {
  if (id === 'AUD-02' || id === 'MEAS-01') return { rel: 'audience-brief.json', quote: '緯創' }
  if (id.startsWith('VOICE-') || id === 'READ-01') {
    return { rel: 'ep46-逐字稿.md', quote: '緯創這一季毛利有沒有跟上？本集直接看財報。' }
  }
  return { rel: 'draft.md', quote: '緯創這一季毛利有沒有跟上？本集直接看財報。' }
}

function validSignoff(brief, episodeDir) {
  const briefSha256 = sha256File(path.join(episodeDir, 'audience-brief.json'))
  const artifacts = expectedHandoffArtifacts(episodeDir)
  const reviewIds = requiredReviewIds(brief)
  const reviewSubject = reviewSubjectSha256({ briefSha256, artifacts, requiredIds: reviewIds })
  const reviewDir = path.join(episodeDir, 'reviews', 'audience-tone')
  fs.mkdirSync(reviewDir, { recursive: true })
  const people = [
    { name: 'Claude', role: 'copy reviewer', model: 'Claude Opus' },
    { name: 'Codex', role: 'audience reviewer', model: 'Codex' },
  ]
  const initials = people.map((person) => {
    const rel = `reviews/audience-tone/${person.name.toLowerCase()}-initial.md`
    const text = `REVIEWER: ${person.name}\nREVIEW_SUBJECT_SHA256: ${reviewSubject}\n\n## Findings\n\n` +
      `${person.name} 已逐份讀 current draft、title、逐字稿與 audience brief。主角是緯創，衝突是營收成長後毛利能否跟上；新觀眾背景、財務 payoff 與下一個公開檢查點都有落到成品。這是獨立初審原文，不含另一位 reviewer 的意見。\n`
    fs.writeFileSync(path.join(episodeDir, rel), text)
    return { rel, sha256: sha256File(path.join(episodeDir, rel)) }
  })
  const reviewers = people.map((person, index) => {
    const peer = initials.filter((_, peerIndex) => peerIndex !== index)
    const crossRel = `reviews/audience-tone/${person.name.toLowerCase()}-cross.md`
    const crossText = [
      `REVIEWER: ${person.name}`,
      `REVIEW_SUBJECT_SHA256: ${reviewSubject}`,
      '',
      '## Concede',
      '',
      `我接受對方 initial review 中與 current artifact 相符的 finding。peer_sha256=${peer[0].sha256}`,
      '',
      '## Refute',
      '',
      '沒有需要保留的反駁；逐項重讀後 unresolved=none。',
      '',
      `SIGN-OFF: ${person.name} | PASS | unresolved=none`,
      '',
    ].join('\n')
    fs.writeFileSync(path.join(episodeDir, crossRel), crossText)
    return {
      ...person,
      reviewed_at: `2026-08-14T20:0${index}:00+08:00`,
      review_subject_sha256: reviewSubject,
      initial_review: initials[index],
      cross_review: {
        rel: crossRel,
        sha256: sha256File(path.join(episodeDir, crossRel)),
        peer_initial_reviews: peer,
      },
      decision: 'pass',
      unresolved: [],
    }
  })
  return {
    schema_version: AUDIENCE_SIGNOFF_SCHEMA,
    episode: 'EP46',
    brief_sha256: briefSha256,
    review_subject_sha256: reviewSubject,
    artifacts,
    reviewers,
    checks: reviewIds.map((id) => ({
      id,
      decision: 'pass',
      finding: `${id} 已逐項對照 current artifact，沒有未解 finding。`,
      anchors: [anchorFor(id)],
    })),
  }
}

test('brief 正常通過；placeholder、unknown key 與 canonical drift 都會紅', (t) => {
  const { podcastDir } = fixture(t)
  const brief = validBrief(podcastDir)
  assert.equal(validateAudienceBrief(brief, { expectedEpisode: 46, podcastDir }).ok, true)

  const placeholder = structuredClone(brief)
  placeholder.named_subject = '__FILL__'
  assert.match(
    validateAudienceBrief(placeholder, { expectedEpisode: 46, podcastDir }).errors.join('\n'),
    /named_subject/,
  )

  const unknown = structuredClone(brief)
  unknown.magic_growth_formula = true
  assert.match(
    validateAudienceBrief(unknown, { expectedEpisode: 46, podcastDir }).errors.join('\n'),
    /欄位必須精確等於/,
  )

  fs.appendFileSync(path.join(podcastDir, 'voice-profile-奎叔.md'), 'changed\n')
  assert.match(
    validateAudienceBrief(brief, { expectedEpisode: 46, podcastDir }).errors.join('\n'),
    /canonical_refs.*指紋不一致/,
  )
})

test('績效／估值只在 applies=true 時強制口徑，完整日期星期也會重算', (t) => {
  const { podcastDir } = fixture(t)
  const brief = validBrief(podcastDir)
  brief.conditional_topics.performance = {
    applies: true,
    not_applicable_reason: null,
    denominator: '固定追蹤 9 家，完整揭露 6 正 3 負。',
    basis: '各檔入選後首個交易日開盤至截止日的含息總報酬。',
    tracking_vs_holdings_boundary: '追蹤清單不是持股績效。',
  }
  brief.conditional_topics.valuation = {
    applies: true,
    not_applicable_reason: null,
    as_of: '2026-08-13（星期四）',
    method_by_subject: '緯創沿用 P/S，和自身近三年位置比較。',
    financial_quality_check: '同看毛利率、營益率與 EPS。',
    post_snapshot_evidence: '基準日後公告另列新證據，不倒灌舊價格。',
  }
  assert.equal(validateAudienceBrief(brief, { expectedEpisode: 46, podcastDir }).ok, true)

  brief.conditional_topics.valuation.as_of = '2026-08-13（星期五）'
  assert.match(
    validateAudienceBrief(brief, { expectedEpisode: 46, podcastDir }).errors.join('\n'),
    /應為星期四/,
  )
})

test('brief 或 current 成品寫到績效／估值時，不得用 applies=false 關掉對應 gate', (t) => {
  const { podcastDir, episodeDir } = fixture(t)
  for (const wording of [
    '都在漲了，那還能買嗎？',
    '漲這麼多還能上車嗎？',
    '現在的位置合理嗎？',
  ]) {
    const brief = validBrief(podcastDir)
    brief.current_conflict = wording
    assert.match(
      validateAudienceBrief(brief, { expectedEpisode: 46, podcastDir }).errors.join('\n'),
      /valuation\.applies 必須是 true/,
      wording,
    )
  }

  for (const wording of ['固定追蹤清單目前 6 家正報酬、3 家負報酬', '三家在賠，其餘在賺']) {
    const performanceBrief = validBrief(podcastDir)
    performanceBrief.current_conflict = wording
    assert.match(
      validateAudienceBrief(performanceBrief, { expectedEpisode: 46, podcastDir }).errors.join('\n'),
      /performance\.applies 必須是 true/,
      wording,
    )
  }

  const cleanBrief = validBrief(podcastDir)
  fs.writeFileSync(path.join(episodeDir, 'audience-brief.json'), `${JSON.stringify(cleanBrief, null, 2)}\n`)
  fs.writeFileSync(path.join(episodeDir, 'draft.md'), '緯創現在便宜嗎？本集直接算估值。\n')
  const signoff = validSignoff(cleanBrief, episodeDir)
  const result = validateAudienceSignoff(signoff, {
    brief: cleanBrief,
    expectedEpisode: 46,
    episodeDir,
    podcastDir,
  })
  assert.match(result.errors.join('\n'), /current 成品出現估值.*valuation\.applies=false/)

  fs.writeFileSync(path.join(episodeDir, 'draft.md'), '固定追蹤清單目前 6 家正報酬、3 家負報酬。\n')
  const performanceSignoff = validSignoff(cleanBrief, episodeDir)
  const performanceResult = validateAudienceSignoff(performanceSignoff, {
    brief: cleanBrief,
    expectedEpisode: 46,
    episodeDir,
    podcastDir,
  })
  assert.match(performanceResult.errors.join('\n'), /current 成品出現績效.*performance\.applies=false/)
})

test('handoff 綁 brief 與公開稿、兩名 reviewer、逐項可找到的 anchor；任何 drift 會紅', (t) => {
  const { podcastDir, episodeDir } = fixture(t)
  const brief = validBrief(podcastDir)
  fs.writeFileSync(path.join(episodeDir, 'audience-brief.json'), `${JSON.stringify(brief, null, 2)}\n`)
  const signoff = validSignoff(brief, episodeDir)

  const pass = validateAudienceSignoff(signoff, { brief, expectedEpisode: 46, episodeDir, podcastDir })
  assert.equal(pass.ok, true, pass.errors.join('\n'))

  const solo = structuredClone(signoff)
  solo.reviewers.pop()
  assert.match(
    validateAudienceSignoff(solo, { brief, expectedEpisode: 46, episodeDir, podcastDir }).errors.join('\n'),
    /不得 solo/,
  )

  const forgedCrossRead = structuredClone(signoff)
  forgedCrossRead.reviewers[0].cross_review.peer_initial_reviews = []
  assert.match(
    validateAudienceSignoff(forgedCrossRead, { brief, expectedEpisode: 46, episodeDir, podcastDir }).errors.join('\n'),
    /peer_initial_reviews 必須精確涵蓋/,
  )

  const emptySections = structuredClone(signoff)
  const crossRel = emptySections.reviewers[0].cross_review.rel
  const crossPath = path.join(episodeDir, crossRel)
  const originalCross = fs.readFileSync(crossPath, 'utf8')
  fs.writeFileSync(crossPath, originalCross.replace(/## Concede[\s\S]*?## Refute[\s\S]*?SIGN-OFF:/, '## Concede\n\n## Refute\n\nSIGN-OFF:'))
  emptySections.reviewers[0].cross_review.sha256 = sha256File(crossPath)
  assert.match(
    validateAudienceSignoff(emptySections, { brief, expectedEpisode: 46, episodeDir, podcastDir }).errors.join('\n'),
    /Concede 沒有實質正文.*Refute 沒有實質正文/s,
  )
  fs.writeFileSync(crossPath, originalCross)

  const draftOnlyVoice = structuredClone(signoff)
  for (const check of draftOnlyVoice.checks.filter((item) => item.id.startsWith('VOICE-') || item.id === 'READ-01')) {
    check.anchors = [{ rel: 'draft.md', quote: '緯創這一季毛利有沒有跟上？本集直接看財報。' }]
  }
  assert.match(
    validateAudienceSignoff(draftOnlyVoice, { brief, expectedEpisode: 46, episodeDir, podcastDir }).errors.join('\n'),
    /沒有符合該 gate surface 的 anchor/,
  )

  fs.appendFileSync(path.join(episodeDir, 'draft.md'), '內容已改\n')
  assert.match(
    validateAudienceSignoff(signoff, { brief, expectedEpisode: 46, episodeDir, podcastDir }).errors.join('\n'),
    /artifacts 必須精確涵蓋/,
  )

  const forgedReuse = structuredClone(signoff)
  forgedReuse.artifacts = expectedHandoffArtifacts(episodeDir)
  forgedReuse.review_subject_sha256 = reviewSubjectSha256({
    briefSha256: forgedReuse.brief_sha256,
    artifacts: forgedReuse.artifacts,
    requiredIds: requiredReviewIds(brief),
  })
  for (const reviewer of forgedReuse.reviewers) reviewer.review_subject_sha256 = forgedReuse.review_subject_sha256
  assert.match(
    validateAudienceSignoff(forgedReuse, { brief, expectedEpisode: 46, episodeDir, podcastDir }).errors.join('\n'),
    /initial_review 必須含 REVIEWER、review subject/,
  )
})

test('recording binding 必須指向本集存在且 SHA 未漂移的音檔', (t) => {
  const { podcastDir, episodeDir } = fixture(t)
  const brief = validBrief(podcastDir)
  fs.writeFileSync(path.join(episodeDir, 'audience-brief.json'), `${JSON.stringify(brief, null, 2)}\n`)
  const signoff = validSignoff(brief, episodeDir)
  const audioPath = path.join(episodeDir, 'EP46-final.mp3')
  const bindingPath = path.join(episodeDir, 'recording-binding.json')
  const originalBinding = JSON.parse(fs.readFileSync(bindingPath, 'utf8'))

  const missingBytes = structuredClone(originalBinding)
  delete missingBytes.audio.bytes
  fs.writeFileSync(bindingPath, `${JSON.stringify(missingBytes, null, 2)}\n`)
  assert.match(
    validateAudienceSignoff(signoff, { brief, expectedEpisode: 46, episodeDir, podcastDir }).errors.join('\n'),
    /audio 必須含 rel、64 位 sha256 與非負整數 bytes/,
  )

  const wrongBytes = structuredClone(originalBinding)
  wrongBytes.audio.bytes += 1
  fs.writeFileSync(bindingPath, `${JSON.stringify(wrongBytes, null, 2)}\n`)
  assert.match(
    validateAudienceSignoff(signoff, { brief, expectedEpisode: 46, episodeDir, podcastDir }).errors.join('\n'),
    /recording-binding 音檔 bytes 不一致/,
  )

  fs.writeFileSync(bindingPath, `${JSON.stringify(originalBinding, null, 2)}\n`)

  fs.rmSync(audioPath)
  assert.match(
    validateAudienceSignoff(signoff, { brief, expectedEpisode: 46, episodeDir, podcastDir }).errors.join('\n'),
    /recording-binding 音檔不存在/,
  )

  fs.writeFileSync(audioPath, 'different audio bytes\n')
  assert.match(
    validateAudienceSignoff(signoff, { brief, expectedEpisode: 46, episodeDir, podcastDir }).errors.join('\n'),
    /recording-binding 音檔被換過/,
  )
})

test('新增 carousel 後 brief 必宣告，signoff 必補 VIS gates 與 current HTML hash', (t) => {
  const { podcastDir, episodeDir } = fixture(t)
  const brief = validBrief(podcastDir)
  fs.writeFileSync(path.join(episodeDir, 'audience-brief.json'), `${JSON.stringify(brief, null, 2)}\n`)
  const signoff = validSignoff(brief, episodeDir)
  fs.writeFileSync(path.join(episodeDir, 'card.html'), '<main>緯創估值圖卡</main>\n')

  const result = validateAudienceSignoff(signoff, { brief, expectedEpisode: 46, episodeDir, podcastDir })
  const all = result.errors.join('\n')
  assert.match(all, /planned_outputs 未宣告/)
  assert.match(all, /VIS-01/)
  assert.match(all, /artifacts 必須精確涵蓋/)
})

test('evidence symlink 不得逃出 podcast 目錄', (t) => {
  const { podcastDir, episodeDir } = fixture(t)
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'audience-evidence-outside-'))
  t.after(() => fs.rmSync(outside, { recursive: true, force: true }))
  fs.writeFileSync(path.join(outside, 'external.md'), '# external\n')
  fs.symlinkSync(path.join(outside, 'external.md'), path.join(episodeDir, 'escaped.md'))

  const brief = validBrief(podcastDir)
  brief.evidence[0].source = 'escaped.md#fact'
  fs.writeFileSync(path.join(episodeDir, 'audience-brief.json'), `${JSON.stringify(brief, null, 2)}\n`)
  const signoff = validSignoff(brief, episodeDir)
  const result = validateAudienceSignoff(signoff, { brief, expectedEpisode: 46, episodeDir, podcastDir })
  assert.match(result.errors.join('\n'), /evidence\[0\]\.source 找不到/)
})

test('episode root symlink 不得逃出 podcast 目錄', (t) => {
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'audience-root-'))
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'audience-root-outside-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  t.after(() => fs.rmSync(outside, { recursive: true, force: true }))
  fs.symlinkSync(outside, path.join(podcastDir, 'ep46'), 'dir')

  const escaped = spawnSync(process.execPath, [cli, 'ep46', '--phase', 'brief', '--podcast-dir', podcastDir], {
    encoding: 'utf8',
  })
  assert.equal(escaped.status, 2, `${escaped.stdout}${escaped.stderr}`)
  assert.match(`${escaped.stdout}${escaped.stderr}`, /經 symlink 解析到 podcast\/ 外/)
})

test('CLI 對 EP45 明印 legacy N/A；--init-brief 不覆寫既有檔', (t) => {
  const { podcastDir } = fixture(t)
  const legacy = spawnSync(process.execPath, [cli, 'ep45', '--phase', 'handoff', '--podcast-dir', podcastDir], {
    encoding: 'utf8',
  })
  assert.equal(legacy.status, 0, `${legacy.stdout}${legacy.stderr}`)
  assert.match(legacy.stdout, /legacy N\/A/)

  const first = spawnSync(process.execPath, [cli, 'ep47', '--init-brief', '--podcast-dir', podcastDir], {
    encoding: 'utf8',
  })
  assert.equal(first.status, 0, `${first.stdout}${first.stderr}`)
  const second = spawnSync(process.execPath, [cli, 'ep47', '--init-brief', '--podcast-dir', podcastDir], {
    encoding: 'utf8',
  })
  assert.equal(second.status, 1)
  assert.match(second.stderr, /不覆寫/)
})
