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
  AudienceArtifactOperationalError,
  currentCanonicalRefs,
  detectEpisodeOutputs,
  expectedHandoffArtifacts,
  findReviewDirectoryViolations,
  readCanonicalAudienceVersion,
  requiredReviewIds,
  reviewSubjectSha256,
  sha256File,
  validateAudienceBrief,
  validateAudienceSignoff,
} from './lib/audience-tone-contract.mjs'
import { freezeBoundMethods } from './lib/bound-method-snapshots.mjs'
import {
  VOICE_05_REVIEW_SCHEMA,
  Voice05OperationalError,
  scanVoice05Candidates,
  voice05ReviewPayloadSha256,
} from './lib/voice-05-contract.mjs'
import {
  RECORDING_ADAPTATION_CHAIN_SCHEMA,
  recordingAdaptationReviewSubjectSha256,
  recordingAdaptationReceiptSha256,
  recordingTargetSetSha256,
} from './lib/recording-adaptation-chain.mjs'
import {
  RECORDING_TEXT_CORRECTION_CHAIN_SCHEMA,
  RECORDING_TEXT_CORRECTION_CLAIM_MODE,
  recordingTextCorrectionAuthoritySetSha256,
  recordingTextCorrectionReceiptSha256,
  recordingTextCorrectionReviewSubjectSha256,
} from './lib/recording-text-correction-chain.mjs'

const toolsDir = path.dirname(fileURLToPath(import.meta.url))
const cli = path.join(toolsDir, 'check-audience-tone.mjs')

function fixture(t, episode = 46) {
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'audience-tone-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  const epName = `ep${episode}`
  const episodeName = `EP${episode}`
  const episodeDir = path.join(podcastDir, epName)
  fs.mkdirSync(episodeDir, { recursive: true })
  fs.mkdirSync(path.join(podcastDir, 'tools'), { recursive: true })
  for (const template of ['audience-brief.template.json', 'audience-tone-signoff.template.json']) {
    fs.copyFileSync(path.join(toolsDir, template), path.join(podcastDir, 'tools', template))
  }
  fs.writeFileSync(path.join(podcastDir, 'audience-and-tone.md'), '# Audience\n> **CANONICAL · v1.2 · 2026-08-14**\n')
  fs.writeFileSync(path.join(podcastDir, 'voice-profile-奎叔.md'), '# Voice\n')
  fs.writeFileSync(path.join(podcastDir, 'card-format-system.md'), '# Card\n')
  fs.writeFileSync(path.join(episodeDir, 'research.md'), '# fact\n緯創資料來源\n')
  fs.writeFileSync(path.join(episodeDir, 'rundown.md'), '# rundown\n錄音流程\n')
  fs.writeFileSync(path.join(episodeDir, 'draft.md'), '緯創這一季毛利有沒有跟上？本集直接看財報。\n')
  fs.writeFileSync(path.join(episodeDir, 'title-and-description.md'), '緯創這一季留下多少獲利？\n')
  fs.writeFileSync(path.join(episodeDir, `${epName}-逐字稿.md`), '緯創這一季毛利有沒有跟上？本集直接看財報。\n')
  const audioPath = path.join(episodeDir, `${episodeName}-final.mp3`)
  fs.writeFileSync(audioPath, 'fixture audio bytes\n')
  const targets = ['draft.md', 'title-and-description.md', 'rundown.md', 'research.md'].map((rel) => ({
    kind: 'text',
    rel,
    sha256: sha256File(path.join(episodeDir, rel)),
    bytes: fs.statSync(path.join(episodeDir, rel)).size,
  }))
  fs.writeFileSync(path.join(episodeDir, 'recording-binding.json'), `${JSON.stringify({
    episode: episodeName,
    audio: {
      rel: `${epName}/${episodeName}-final.mp3`,
      sha256: sha256File(audioPath),
      bytes: fs.statSync(audioPath).size,
    },
    targets,
  }, null, 2)}\n`)
  return { podcastDir, episodeDir }
}

function validBrief(podcastDir, episode = 46) {
  return {
    schema_version: AUDIENCE_BRIEF_SCHEMA,
    episode: `EP${episode}`,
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
      { claim: '固定追蹤清單有留下入選紀錄', source: `ep${episode}/research.md#fact` },
      { claim: '毛利率要跟公司前一季比較', source: `ep${episode}/research.md#fact` },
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

test('EP58+ audience brief 只認當集方法快照；根規範更新不回溯判紅，快照損壞判紅', t => {
  const { podcastDir, episodeDir } = fixture(t, 58)
  const brief = validBrief(podcastDir, 58)
  assert.equal(validateAudienceBrief(brief, { expectedEpisode: 58, podcastDir }).ok, true)
  fs.mkdirSync(path.join(episodeDir, 'cowork'), { recursive: true })
  const inputs = [
    ['audience_and_tone', 'audience-and-tone.md'],
    ['voice_profile', 'voice-profile-奎叔.md'],
    ['card_format_system', 'card-format-system.md'],
  ].map(([role, sourcePath]) => ({
    role, path: sourcePath, sha256: sha256File(path.join(podcastDir, sourcePath)),
    bytes: fs.statSync(path.join(podcastDir, sourcePath)).size, producer_lane: 'none',
  }))
  const briefPath = path.join(episodeDir, 'cowork/brief.research.json')
  fs.writeFileSync(briefPath, JSON.stringify({ episode: 'ep58', phase: 'research', required_inputs: inputs }))
  const briefSha = sha256File(briefPath)
  freezeBoundMethods({ podcastDir, episode: 'ep58', briefSha256: briefSha })
  fs.writeFileSync(path.join(episodeDir, 'cowork/source-freeze.json'), JSON.stringify({
    schema_version: 'podcast-source-freeze/v1', episode: 'ep58', brief_research_sha256: briefSha,
  }))
  fs.writeFileSync(path.join(podcastDir, 'audience-and-tone.md'), '# Audience\n> **CANONICAL · v9.9 · next episode**\n')
  fs.writeFileSync(path.join(podcastDir, 'voice-profile-奎叔.md'), '# Next voice\n')
  fs.writeFileSync(path.join(podcastDir, 'card-format-system.md'), '# Next card\n')
  assert.equal(readCanonicalAudienceVersion(podcastDir, 58), '1.2')
  assert.deepEqual(currentCanonicalRefs(podcastDir, 58), brief.canonical_refs)
  assert.equal(validateAudienceBrief(brief, { expectedEpisode: 58, podcastDir }).ok, true)
  fs.writeFileSync(path.join(episodeDir, 'audience-brief.json'), `${JSON.stringify(brief, null, 2)}\n`)
  fs.rmSync(path.join(episodeDir, 'recording-binding.json'))
  fs.rmSync(path.join(episodeDir, 'ep58-逐字稿.md'))
  const accepted = spawnSync(process.execPath, [cli, 'ep58', '--phase', 'brief', '--podcast-dir', podcastDir], { encoding: 'utf8' })
  assert.equal(accepted.status, 0, `${accepted.stdout}${accepted.stderr}`)
  const manifest = JSON.parse(fs.readFileSync(path.join(episodeDir, 'cowork/method-snapshots/manifest.json')))
  const frozenAudience = manifest.inputs.find(input => input.role === 'audience_and_tone')
  fs.writeFileSync(path.join(podcastDir, frozenAudience.snapshot_path), '# corrupted\n')
  const blocked = validateAudienceBrief(brief, { expectedEpisode: 58, podcastDir })
  assert.equal(blocked.ok, false)
  assert.match(blocked.errors.join('\n'), /METHOD_SNAPSHOT_CORRUPT/u)
  const rejected = spawnSync(process.execPath, [cli, 'ep58', '--phase', 'brief', '--podcast-dir', podcastDir], { encoding: 'utf8' })
  assert.equal(rejected.status, 1, `${rejected.stdout}${rejected.stderr}`)
  assert.match(`${rejected.stdout}${rejected.stderr}`, /METHOD_SNAPSHOT_CORRUPT/u)
})

function validCarouselOverride(scope = '每週台股大小事') {
  return {
    scope,
    audience_binding: 'override',
    named_subject: '上週四件已發生事件與對應個股',
    current_conflict: '好消息陸續出現，相關個股卻沒有一起漲。',
    stock_or_financial_payoff: '把事件逐一接回公司營收、獲利與實際價格反應。',
    next_public_checkpoint: '2026-08-28(Fri) 收盤逐檔回看。',
  }
}

function anchorFor(id, episode = 46) {
  if (id === 'AUD-02' || id === 'MEAS-01') return { rel: 'audience-brief.json', quote: '緯創' }
  if (id.startsWith('VOICE-') || id === 'READ-01') {
    return { rel: `ep${episode}-逐字稿.md`, quote: '緯創這一季毛利有沒有跟上？本集直接看財報。' }
  }
  return { rel: 'draft.md', quote: '緯創這一季毛利有沒有跟上？本集直接看財報。' }
}

function validSignoff(brief, episodeDir) {
  const episode = Number(String(brief.episode).replace(/\D/gu, ''))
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
    episode: `EP${episode}`,
    brief_sha256: briefSha256,
    review_subject_sha256: reviewSubject,
    artifacts,
    reviewers,
    checks: reviewIds.map((id) => ({
      id,
      decision: 'pass',
      finding: `${id} 已逐項對照 current artifact，沒有未解 finding。`,
      anchors: id === 'VOICE-05' ? [] : [anchorFor(id, episode)],
    })),
    voice_05: null,
  }
}

function replaceBoundArtifact(episodeDir, rel, text) {
  const targetPath = path.join(episodeDir, rel)
  fs.writeFileSync(targetPath, text)
  const bindingPath = path.join(episodeDir, 'recording-binding.json')
  const binding = JSON.parse(fs.readFileSync(bindingPath, 'utf8'))
  const target = binding.targets.find((item) => item.rel === rel)
  assert.ok(target, `recording-binding 缺 ${rel}`)
  target.sha256 = sha256File(targetPath)
  target.bytes = fs.statSync(targetPath).size
  fs.writeFileSync(bindingPath, `${JSON.stringify(binding, null, 2)}\n`)
}

function adaptedBindingFixture(t) {
  const { podcastDir, episodeDir } = fixture(t, 46)
  const scope = 'event-cards'
  const scopeDir = path.join(episodeDir, scope)
  fs.mkdirSync(scopeDir)
  const htmlRel = `${scope}/cards.html`
  const pngRel = `${scope}/card-01.png`
  const unadaptedRel = 'unadapted-card.png'
  fs.writeFileSync(path.join(episodeDir, htmlRel), '<main>錄音當時圖卡</main>\n')
  fs.writeFileSync(path.join(episodeDir, pngRel), 'old png bytes\n')
  fs.writeFileSync(path.join(episodeDir, unadaptedRel), 'unadapted png bytes\n')

  const bindingPath = path.join(episodeDir, 'recording-binding.json')
  const binding = JSON.parse(fs.readFileSync(bindingPath, 'utf8'))
  const makeTarget = (rel, kind) => ({
    kind,
    rel,
    sha256: sha256File(path.join(episodeDir, rel)),
    bytes: fs.statSync(path.join(episodeDir, rel)).size,
  })
  binding.targets.push(
    makeTarget(htmlRel, 'card_html'),
    makeTarget(pngRel, 'card_image'),
    makeTarget(unadaptedRel, 'card_image'),
  )
  const oldTargets = binding.targets
    .filter((target) => target.rel.startsWith(`${scope}/`))
    .map((target) => structuredClone(target))

  fs.writeFileSync(path.join(episodeDir, htmlRel), '<main>錄後圖卡載體轉譯</main>\n')
  fs.writeFileSync(
    path.join(episodeDir, 'ep46-逐字稿.md'),
    '[00:01] 緯創這一季毛利有沒有跟上？本集直接看財報。\n[00:04] 這是錄音原始口播。\n',
  )
  fs.writeFileSync(
    path.join(episodeDir, 'adaptation-review.md'),
    '# 錄後圖卡載體轉譯 review\nREVIEWER: Claude\nREVIEWER: Codex\nDECISION: PASS\n已核對 current cards、逐字稿與 canonical。\n',
  )
  const reviewPath = path.join(episodeDir, 'adaptation-review.md')
  const transcriptPath = path.join(episodeDir, 'ep46-逐字稿.md')
  const canonicalPath = path.join(podcastDir, 'card-format-system.md')
  const rootAdaptation = {
    scope,
    accepted_at: '2026-08-24 12:00:00',
    claim_mode: 'semantic_adaptation_not_verbatim',
    reason: '錄後依圖卡載體重寫，保留錄音當時稿件與卡片歷史。',
    old_targets: oldTargets,
    current_targets: [
      makeTarget(htmlRel, 'card_html'),
      makeTarget(pngRel, 'card_image'),
    ],
    review_evidence: {
      rel: 'adaptation-review.md',
      sha256: sha256File(reviewPath),
      bytes: fs.statSync(reviewPath).size,
    },
    transcript: {
      rel: 'ep46-逐字稿.md',
      sha256: sha256File(transcriptPath),
      bytes: fs.statSync(transcriptPath).size,
      anchors: [{ raw: '00:01-00:04', start_seconds: 1, end_seconds: 4 }],
    },
    canonical_card_format: {
      rel: 'card-format-system.md',
      sha256: sha256File(canonicalPath),
      bytes: fs.statSync(canonicalPath).size,
    },
    reviewers: ['Claude', 'Codex'],
  }
  binding.post_record_adaptations = [rootAdaptation]
  binding.post_record_adaptation_chain_schema = RECORDING_ADAPTATION_CHAIN_SCHEMA
  binding.post_record_adaptation_chain_roots = [{
    scope,
    root_receipt_sha256: recordingAdaptationReceiptSha256(rootAdaptation),
  }]
  binding.post_record_adaptation_chain_heads = [{
    scope,
    head_receipt_sha256: recordingAdaptationReceiptSha256(rootAdaptation),
  }]
  fs.writeFileSync(bindingPath, `${JSON.stringify(binding, null, 2)}\n`)

  const brief = validBrief(podcastDir, 46)
  brief.planned_outputs.push('carousel')
  fs.writeFileSync(path.join(episodeDir, 'audience-brief.json'), `${JSON.stringify(brief, null, 2)}\n`)
  const signoff = validSignoff(brief, episodeDir)
  for (const check of signoff.checks) {
    if (check.id.startsWith('VIS-')) {
      check.anchors = [{ rel: htmlRel, quote: '錄後圖卡載體轉譯' }]
    }
  }
  const signoffPath = path.join(episodeDir, 'audience-tone-signoff.json')
  fs.writeFileSync(signoffPath, `${JSON.stringify(signoff, null, 2)}\n`)
  const run = () => spawnSync(
    process.execPath,
    [cli, 'ep46', '--phase', 'handoff', '--podcast-dir', podcastDir],
    { encoding: 'utf8' },
  )
  return {
    podcastDir,
    episodeDir,
    bindingPath,
    signoffPath,
    scope,
    htmlRel,
    pngRel,
    unadaptedRel,
    reviewPath,
    transcriptPath,
    canonicalPath,
    run,
  }
}

function appendAdaptationRevision(adapted) {
  const reviewV2Path = path.join(adapted.episodeDir, 'adaptation-review-v2.md')
  fs.writeFileSync(
    path.join(adapted.episodeDir, adapted.htmlRel),
    '<main>第二次錄後圖卡載體轉譯</main>\n',
  )
  const binding = JSON.parse(fs.readFileSync(adapted.bindingPath, 'utf8'))
  const previous = binding.post_record_adaptations.at(-1)
  const makeTarget = (rel, kind) => ({
    kind,
    rel,
    sha256: sha256File(path.join(adapted.episodeDir, rel)),
    bytes: fs.statSync(path.join(adapted.episodeDir, rel)).size,
  })
  const currentTargets = [
    makeTarget(adapted.htmlRel, 'card_html'),
    makeTarget(adapted.pngRel, 'card_image'),
  ]
  const reviewSubjectSha256 = recordingAdaptationReviewSubjectSha256({
    scope: adapted.scope,
    revision: 2,
    currentTargets,
    canonicalCardFormat: previous.canonical_card_format,
    transcript: previous.transcript,
  })
  fs.writeFileSync(reviewV2Path, [
    `ADAPTATION_SCOPE: ${adapted.scope}`,
    'ADAPTATION_REVISION: 2',
    `CURRENT_TARGETS_SHA256: ${recordingTargetSetSha256(currentTargets)}`,
    `CANONICAL_CARD_FORMAT_SHA256: ${previous.canonical_card_format.sha256}`,
    `TRANSCRIPT_SHA256: ${previous.transcript.sha256}`,
    `REVIEW_SUBJECT_SHA256: ${reviewSubjectSha256}`,
    'DECISION: PASS',
    'REVIEWER: Claude',
    'REVIEWER: Codex',
    '兩名 reviewer 已核對 current cards、逐字稿與 canonical。',
    '',
  ].join('\n'))
  const revision = {
    scope: adapted.scope,
    accepted_at: '2026-08-24 13:00:00',
    claim_mode: 'semantic_adaptation_not_verbatim',
    reason: '同一 scope 再依 current 圖卡載體更新，保留前一筆 receipt。',
    old_targets: structuredClone(previous.old_targets),
    current_targets: currentTargets,
    review_evidence: {
      rel: path.basename(reviewV2Path),
      sha256: sha256File(reviewV2Path),
      bytes: fs.statSync(reviewV2Path).size,
    },
    transcript: structuredClone(previous.transcript),
    canonical_card_format: structuredClone(previous.canonical_card_format),
    reviewers: ['Claude', 'Codex'],
    revision: 2,
    supersedes_receipt_sha256: recordingAdaptationReceiptSha256(previous),
  }
  binding.post_record_adaptations.push(revision)
  binding.post_record_adaptation_chain_heads = [{
    scope: adapted.scope,
    head_receipt_sha256: recordingAdaptationReceiptSha256(revision),
  }]
  fs.writeFileSync(adapted.bindingPath, `${JSON.stringify(binding, null, 2)}\n`)

  const brief = JSON.parse(fs.readFileSync(path.join(adapted.episodeDir, 'audience-brief.json'), 'utf8'))
  const signoff = validSignoff(brief, adapted.episodeDir)
  for (const check of signoff.checks) {
    if (check.id.startsWith('VIS-')) {
      check.anchors = [{ rel: adapted.htmlRel, quote: '第二次錄後圖卡載體轉譯' }]
    }
  }
  fs.writeFileSync(adapted.signoffPath, `${JSON.stringify(signoff, null, 2)}\n`)
  return { reviewV2Path }
}

function textCorrectedBindingFixture(t) {
  const { podcastDir, episodeDir } = fixture(t, 46)
  const bindingPath = path.join(episodeDir, 'recording-binding.json')
  const transcriptPath = path.join(episodeDir, 'ep46-逐字稿.md')
  fs.writeFileSync(
    transcriptPath,
    '[00:01] 緯創這一季毛利有沒有跟上？本集直接看財報。錄音當時說四檔失準。\n[00:04] 錄後依 owner ruling 更正公開文字。\n',
  )
  fs.writeFileSync(path.join(episodeDir, 'title-and-description.md'), '錄後公開揭露：對主持人有利的事後改判。\n')
  fs.writeFileSync(path.join(episodeDir, 'rundown.md'), '錄後流程更正與固定驗收窗。\n')
  fs.writeFileSync(path.join(episodeDir, 'research.md'), '錄後研究保留 baseline 與 effective。\n')
  fs.writeFileSync(path.join(episodeDir, 'recording-corrections.md'), '# 錄後文字更正\n\n原音保留；Q4 改尺與固定驗收窗只寫入 current text。\n')
  fs.writeFileSync(path.join(episodeDir, 'reveal-adjudication.json'), '{"authority":"owner","timing":"post_result"}\n')
  fs.writeFileSync(path.join(episodeDir, 'verdicts.computed.json'), '{"baseline_hit_rate_pct":42.9,"hit_rate_pct":50}\n')
  const binding = JSON.parse(fs.readFileSync(bindingPath, 'utf8'))
  const targetRels = ['title-and-description.md', 'rundown.md', 'research.md']
  const receiptFor = (rel) => ({
    rel,
    sha256: sha256File(path.join(episodeDir, rel)),
    bytes: fs.statSync(path.join(episodeDir, rel)).size,
  })
  const oldTargets = binding.targets.filter((target) => targetRels.includes(target.rel))
  const currentTargets = targetRels.map((rel) => ({ kind: 'text', ...receiptFor(rel) }))
  const correctionNote = receiptFor('recording-corrections.md')
  const authorityArtifacts = ['reveal-adjudication.json', 'verdicts.computed.json'].map(receiptFor)
  const transcript = {
    ...receiptFor('ep46-逐字稿.md'),
    anchors: [{ raw: '00:01-00:04', start_seconds: 1, end_seconds: 4 }],
  }
  const correctionId = 'EP46-POST-RECORD-TEXT-01'
  const reason = '錄後更正 Q4 公開口徑與固定驗收窗，保留原音與 baseline。'
  const reviewDir = path.join(episodeDir, 'reviews')
  fs.mkdirSync(reviewDir, { recursive: true })
  const reviewPath = path.join(reviewDir, 'recording-text-correction.md')
  fs.writeFileSync(reviewPath, [
    `TEXT_CORRECTION_ID: ${correctionId}`,
    'TEXT_CORRECTION_REVISION: 1',
    `OLD_TARGETS_SHA256: ${recordingTargetSetSha256(oldTargets)}`,
    `CURRENT_TARGETS_SHA256: ${recordingTargetSetSha256(currentTargets)}`,
    `CORRECTION_NOTE_SHA256: ${correctionNote.sha256}`,
    `AUTHORITY_ARTIFACTS_SHA256: ${recordingTextCorrectionAuthoritySetSha256(authorityArtifacts)}`,
    `TRANSCRIPT_SHA256: ${transcript.sha256}`,
    `REVIEW_SUBJECT_SHA256: ${recordingTextCorrectionReviewSubjectSha256({
      correctionId,
      revision: 1,
      claimMode: RECORDING_TEXT_CORRECTION_CLAIM_MODE,
      reason,
      oldTargets,
      currentTargets,
      correctionNote,
      authorityArtifacts,
      transcript,
    })}`,
    'DECISION: PASS',
    'REVIEWER: Codex',
    'REVIEWER: Claude CLI',
    '只裁三份 current text，不代簽整體 audience review。',
    '',
  ].join('\n'))
  const root = {
    correction_id: correctionId,
    accepted_at: '2026-08-31 18:00:00',
    claim_mode: RECORDING_TEXT_CORRECTION_CLAIM_MODE,
    reason,
    old_targets: oldTargets,
    current_targets: currentTargets,
    correction_note: correctionNote,
    authority_artifacts: authorityArtifacts,
    transcript,
    review_evidence: {
      rel: 'reviews/recording-text-correction.md',
      sha256: sha256File(reviewPath),
      bytes: fs.statSync(reviewPath).size,
    },
    reviewers: ['Codex', 'Claude CLI'],
  }
  binding.post_record_text_corrections = [root]
  binding.post_record_text_correction_chain_schema = RECORDING_TEXT_CORRECTION_CHAIN_SCHEMA
  binding.post_record_text_correction_chain_roots = [{
    correction_id: correctionId,
    root_receipt_sha256: recordingTextCorrectionReceiptSha256(root),
  }]
  binding.post_record_text_correction_chain_heads = [{
    correction_id: correctionId,
    head_receipt_sha256: recordingTextCorrectionReceiptSha256(root),
  }]
  fs.writeFileSync(bindingPath, `${JSON.stringify(binding, null, 2)}\n`)

  const brief = validBrief(podcastDir, 46)
  fs.writeFileSync(path.join(episodeDir, 'audience-brief.json'), `${JSON.stringify(brief, null, 2)}\n`)
  const signoff = validSignoff(brief, episodeDir)
  const signoffPath = path.join(episodeDir, 'audience-tone-signoff.json')
  fs.writeFileSync(signoffPath, `${JSON.stringify(signoff, null, 2)}\n`)
  const run = () => spawnSync(
    process.execPath,
    [cli, 'ep46', '--phase', 'handoff', '--podcast-dir', podcastDir],
    { encoding: 'utf8' },
  )
  return {
    podcastDir,
    episodeDir,
    bindingPath,
    reviewPath,
    transcriptPath,
    signoffPath,
    correctionId,
    run,
  }
}

function initVoice05Fixture(t, { draftText = null } = {}) {
  const { podcastDir, episodeDir } = fixture(t, 47)
  if (draftText !== null) replaceBoundArtifact(episodeDir, 'draft.md', draftText)
  const brief = validBrief(podcastDir, 47)
  fs.writeFileSync(path.join(episodeDir, 'audience-brief.json'), `${JSON.stringify(brief, null, 2)}\n`)
  const result = spawnSync(process.execPath, [cli, 'ep47', '--init-signoff', '--podcast-dir', podcastDir], {
    encoding: 'utf8',
  })
  assert.equal(result.status, 0, `${result.stdout}${result.stderr}`)
  const manifestPath = path.join(episodeDir, 'voice05-candidates.json')
  const signoffPath = path.join(episodeDir, 'audience-tone-signoff.json')
  return {
    podcastDir,
    episodeDir,
    brief,
    result,
    manifestPath,
    manifest: JSON.parse(fs.readFileSync(manifestPath, 'utf8')),
    signoffPath,
    initializedSignoff: JSON.parse(fs.readFileSync(signoffPath, 'utf8')),
  }
}

function writeVoice05Receipts({ episodeDir, manifest, reviewSubject, reviewers, judgments = [] }) {
  const receipts = reviewers.map((reviewer) => ({
    schema_version: VOICE_05_REVIEW_SCHEMA,
    reviewer: { name: reviewer.name, model: reviewer.model },
    review_subject_sha256: reviewSubject,
    candidate_set_sha256: manifest.candidate_set_sha256,
    peer_initial_reviews: [],
    judgments: structuredClone(judgments),
  }))
  const payloadHashes = receipts.map((receipt) => voice05ReviewPayloadSha256(receipt))
  for (const [index, receipt] of receipts.entries()) {
    receipt.peer_initial_reviews = receipts.flatMap((peer, peerIndex) => peerIndex === index ? [] : [{
      name: peer.reviewer.name,
      sha256: payloadHashes[peerIndex],
    }])
  }
  return receipts.map((receipt) => {
    const rel = `reviews/audience-tone/${receipt.reviewer.name.toLowerCase()}-voice05.json`
    const file = path.join(episodeDir, rel)
    fs.writeFileSync(file, `${JSON.stringify(receipt, null, 2)}\n`)
    return { rel, sha256: sha256File(file) }
  })
}

function clearPostRecordMarkers(episodeDir, episode = 47) {
  for (const rel of [
    'recording-binding.json',
    'audience-tone-signoff.json',
    'voice05-candidates.json',
    'ep' + episode + '-逐字稿.md',
    'ep' + episode + '-逐字稿.txt',
    'ep' + episode + '-逐字稿-標註版.md',
    'ep' + episode + '.srt',
  ]) {
    fs.rmSync(path.join(episodeDir, rel), { force: true })
  }
  fs.rmSync(path.join(episodeDir, 'reviews'), { recursive: true, force: true })
  fs.rmSync(path.join(episodeDir, 'archive'), { recursive: true, force: true })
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

test('EP48 carousel_scopes 是 closed discriminated union；每系列須明文 inherit 或真正 override', (t) => {
  const { podcastDir } = fixture(t, 48)
  const brief = validBrief(podcastDir, 48)
  brief.planned_outputs.push('carousel')
  brief.carousel_scopes = [
    { scope: '下週族群風向', audience_binding: 'episode' },
    validCarouselOverride(),
  ]
  assert.equal(validateAudienceBrief(brief, { expectedEpisode: 48, podcastDir }).ok, true)

  const missing = structuredClone(brief)
  delete missing.carousel_scopes
  assert.match(
    validateAudienceBrief(missing, { expectedEpisode: 48, podcastDir }).errors.join('\n'),
    /planned_outputs 含 carousel 時必須填 carousel_scopes/,
  )

  const inheritWithEscapeHatch = structuredClone(brief)
  inheritWithEscapeHatch.carousel_scopes[0].named_subject = '偷偷多塞欄位'
  assert.match(
    validateAudienceBrief(inheritWithEscapeHatch, { expectedEpisode: 48, podcastDir }).errors.join('\n'),
    /carousel_scopes\[0\] 欄位必須精確等於 audience_binding\/scope/,
  )

  const overrideWithUnknownKey = structuredClone(brief)
  overrideWithUnknownKey.carousel_scopes[1]._waive = true
  assert.match(
    validateAudienceBrief(overrideWithUnknownKey, { expectedEpisode: 48, podcastDir }).errors.join('\n'),
    /carousel_scopes\[1\] 欄位必須精確等於/,
  )

  for (const field of [
    'named_subject',
    'current_conflict',
    'stock_or_financial_payoff',
    'next_public_checkpoint',
  ]) {
    const copied = structuredClone(brief)
    copied.carousel_scopes[1][field] = `  ${brief[field]}！！ `
    assert.match(
      validateAudienceBrief(copied, { expectedEpisode: 48, podcastDir }).errors.join('\n'),
      new RegExp(`carousel_scopes\\[1\\]\\.${field}.*沒有 override 必要`),
      field,
    )
  }

  const punctuationOnly = structuredClone(brief)
  punctuationOnly.carousel_scopes[1].named_subject = '！！'
  assert.match(
    validateAudienceBrief(punctuationOnly, { expectedEpisode: 48, podcastDir }).errors.join('\n'),
    /named_subject 正規化後沒有實質文字/,
  )

  const duplicate = structuredClone(brief)
  duplicate.carousel_scopes[1].scope = '下週族群風向'
  assert.match(
    validateAudienceBrief(duplicate, { expectedEpisode: 48, podcastDir }).errors.join('\n'),
    /scope 重複/,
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

test('reviewer identity 以 NFKC、移除 Unicode default-ignorable、壓縮空白後判定，不得冒充兩人', (t) => {
  const { podcastDir, episodeDir } = fixture(t)
  const brief = validBrief(podcastDir)
  fs.writeFileSync(path.join(episodeDir, 'audience-brief.json'), `${JSON.stringify(brief, null, 2)}\n`)
  const signoff = validSignoff(brief, episodeDir)
  const disguised = signoff.reviewers[1]
  const oldName = disguised.name
  const disguisedName = 'C\uFE0Flaude'
  const oldInitialSha = disguised.initial_review.sha256
  disguised.name = disguisedName

  const initialPath = path.join(episodeDir, disguised.initial_review.rel)
  fs.writeFileSync(
    initialPath,
    fs.readFileSync(initialPath, 'utf8').replace(`REVIEWER: ${oldName}`, `REVIEWER: ${disguisedName}`),
  )
  disguised.initial_review.sha256 = sha256File(initialPath)

  for (const reviewer of signoff.reviewers) {
    const crossPath = path.join(episodeDir, reviewer.cross_review.rel)
    let crossText = fs.readFileSync(crossPath, 'utf8')
      .replaceAll(oldInitialSha, disguised.initial_review.sha256)
    if (reviewer === disguised) {
      crossText = crossText
        .replace(`REVIEWER: ${oldName}`, `REVIEWER: ${disguisedName}`)
        .replace(`SIGN-OFF: ${oldName}`, `SIGN-OFF: ${disguisedName}`)
    }
    fs.writeFileSync(crossPath, crossText)
    reviewer.cross_review.sha256 = sha256File(crossPath)
  }

  const result = validateAudienceSignoff(signoff, {
    brief,
    expectedEpisode: 46,
    episodeDir,
    podcastDir,
  })
  assert.equal(result.ok, false)
  assert.match(result.errors.join('\n'), /reviewers 至少兩名不同 reviewer；不得 solo/)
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

test('handoff 接受具 exact markers 的 current text correction，不回寫錄音 baseline', (t) => {
  const corrected = textCorrectedBindingFixture(t)
  const result = corrected.run()
  const all = `${result.stdout}${result.stderr}`

  assert.equal(result.status, 0, all)
  assert.match(all, /PASS: EP46 audience\/tone receipt integrity/)
  assert.doesNotMatch(all, /recording-binding\.targets\[\d+\] 內容已漂移/)
})

test('handoff 對 text correction 的未列漂移、控制證據與 append-only anchors fail closed', async (t) => {
  const cases = [
    {
      name: 'current text 漂移',
      mutate: ({ episodeDir }) => fs.appendFileSync(path.join(episodeDir, 'title-and-description.md'), '再改一次\n'),
      pattern: /current text 已漂移/,
    },
    {
      name: 'audio 漂移',
      mutate: ({ episodeDir }) => fs.appendFileSync(path.join(episodeDir, 'EP46-final.mp3'), 'changed\n'),
      pattern: /recording-binding 音檔(?:被換過| bytes 不一致)/,
    },
    {
      name: 'correction note 漂移',
      mutate: ({ episodeDir }) => fs.appendFileSync(path.join(episodeDir, 'recording-corrections.md'), 'changed\n'),
      pattern: /correction_note 已漂移/,
    },
    {
      name: 'authority 漂移',
      mutate: ({ episodeDir }) => fs.appendFileSync(path.join(episodeDir, 'reveal-adjudication.json'), 'changed\n'),
      pattern: /authority_artifacts\[0\] 已漂移/,
    },
    {
      name: 'review evidence 漂移',
      mutate: ({ reviewPath }) => fs.appendFileSync(reviewPath, 'changed\n'),
      pattern: /review_evidence 已漂移/,
    },
    {
      name: 'transcript 漂移',
      mutate: ({ transcriptPath }) => fs.appendFileSync(transcriptPath, 'changed\n'),
      pattern: /transcript 已漂移/,
    },
    {
      name: 'head anchor 竄改',
      mutate: ({ bindingPath }) => {
        const binding = JSON.parse(fs.readFileSync(bindingPath, 'utf8'))
        binding.post_record_text_correction_chain_heads[0].head_receipt_sha256 = '0'.repeat(64)
        fs.writeFileSync(bindingPath, `${JSON.stringify(binding, null, 2)}\n`)
      },
      pattern: /chain head anchor 不一致/,
    },
    {
      name: 'root ledger 被刪',
      mutate: ({ bindingPath }) => {
        const binding = JSON.parse(fs.readFileSync(bindingPath, 'utf8'))
        binding.post_record_text_correction_chain_roots = []
        fs.writeFileSync(bindingPath, `${JSON.stringify(binding, null, 2)}\n`)
      },
      pattern: /root ledger 必須精確涵蓋所有 chain/,
    },
  ]
  for (const fixtureCase of cases) {
    await t.test(fixtureCase.name, (t) => {
      const corrected = textCorrectedBindingFixture(t)
      fixtureCase.mutate(corrected)
      const result = corrected.run()
      const all = `${result.stdout}${result.stderr}`
      assert.notEqual(result.status, 0, all)
      assert.match(all, fixtureCase.pattern)
    })
  }
})

test('handoff 的 text correction artifact 不接受 path escape、hardlink 或 symlink', async (t) => {
  await t.test('correction note path escape', (t) => {
    const corrected = textCorrectedBindingFixture(t)
    const binding = JSON.parse(fs.readFileSync(corrected.bindingPath, 'utf8'))
    binding.post_record_text_corrections[0].correction_note.rel = '../outside.md'
    fs.writeFileSync(path.join(corrected.podcastDir, 'outside.md'), 'outside\n')
    fs.writeFileSync(corrected.bindingPath, `${JSON.stringify(binding, null, 2)}\n`)
    const result = corrected.run()
    const all = `${result.stdout}${result.stderr}`
    assert.notEqual(result.status, 0, all)
    assert.match(all, /correction_note 逃到 episode 目錄外/)
  })

  await t.test('transcript hardlink', (t) => {
    const corrected = textCorrectedBindingFixture(t)
    const copyPath = path.join(corrected.episodeDir, 'transcript-copy.bin')
    fs.copyFileSync(corrected.transcriptPath, copyPath)
    fs.unlinkSync(corrected.transcriptPath)
    fs.linkSync(copyPath, corrected.transcriptPath)
    const result = corrected.run()
    const all = `${result.stdout}${result.stderr}`
    assert.notEqual(result.status, 0, all)
    assert.match(all, /(?:transcript|artifact discovery) 不接受 hardlink/)
  })

  await t.test('correction note symlink', (t) => {
    const corrected = textCorrectedBindingFixture(t)
    const notePath = path.join(corrected.episodeDir, 'recording-corrections.md')
    const copyPath = path.join(corrected.episodeDir, 'correction-note-copy.bin')
    fs.copyFileSync(notePath, copyPath)
    fs.unlinkSync(notePath)
    fs.symlinkSync(path.basename(copyPath), notePath)
    const result = corrected.run()
    const all = `${result.stdout}${result.stderr}`
    assert.notEqual(result.status, 0, all)
    assert.match(all, /(?:correction_note 不得經過|artifact discovery 不得靜默忽略) symlink/)
  })
})

test('handoff 接受 bind-recording 已封存的 current card adaptation，不再拿 baseline card 誤判 drift', (t) => {
  const adapted = adaptedBindingFixture(t)
  const result = adapted.run()
  const all = `${result.stdout}${result.stderr}`

  assert.equal(result.status, 0, all)
  assert.match(all, /PASS: EP46 audience\/tone receipt integrity/)
  assert.doesNotMatch(all, /recording-binding\.targets\[\d+\] 內容已漂移/)
})

test('handoff 接受 same-scope append revision chain，只拿 latest 驗 current cards/canonical', (t) => {
  const adapted = adaptedBindingFixture(t)
  const before = JSON.parse(fs.readFileSync(adapted.bindingPath, 'utf8'))
  const rootReceipt = structuredClone(before.post_record_adaptations[0])
  appendAdaptationRevision(adapted)

  const after = JSON.parse(fs.readFileSync(adapted.bindingPath, 'utf8'))
  assert.deepEqual(after.post_record_adaptations[0], rootReceipt)
  assert.equal(after.post_record_adaptations[1].revision, 2)
  assert.equal(
    after.post_record_adaptations[1].supersedes_receipt_sha256,
    recordingAdaptationReceiptSha256(rootReceipt),
  )
  const result = adapted.run()
  const all = `${result.stdout}${result.stderr}`
  assert.equal(result.status, 0, all)
  assert.doesNotMatch(all, /post_record_adaptations\[0\]\.current_targets.*漂移/)
})

test('handoff revision chain 對斷鏈、舊 receipt 竄改、latest card/canonical 漂移 fail closed', async (t) => {
  await t.test('斷鏈', (t) => {
    const adapted = adaptedBindingFixture(t)
    appendAdaptationRevision(adapted)
    const binding = JSON.parse(fs.readFileSync(adapted.bindingPath, 'utf8'))
    binding.post_record_adaptations[1].supersedes_receipt_sha256 = '0'.repeat(64)
    fs.writeFileSync(adapted.bindingPath, `${JSON.stringify(binding, null, 2)}\n`)
    const result = adapted.run()
    assert.equal(result.status, 1, `${result.stdout}${result.stderr}`)
    assert.match(`${result.stdout}${result.stderr}`, /supersedes_receipt_sha256.*不一致|revision chain.*斷裂/)
  })

  await t.test('舊 receipt 竄改', (t) => {
    const adapted = adaptedBindingFixture(t)
    appendAdaptationRevision(adapted)
    const binding = JSON.parse(fs.readFileSync(adapted.bindingPath, 'utf8'))
    binding.post_record_adaptations[0].reason += ' tampered'
    fs.writeFileSync(adapted.bindingPath, `${JSON.stringify(binding, null, 2)}\n`)
    const result = adapted.run()
    assert.equal(result.status, 1, `${result.stdout}${result.stderr}`)
    assert.match(`${result.stdout}${result.stderr}`, /supersedes_receipt_sha256.*不一致|revision chain.*斷裂/)
  })

  await t.test('latest receipt 竄改由 chain head anchor 擋住', (t) => {
    const adapted = adaptedBindingFixture(t)
    appendAdaptationRevision(adapted)
    const binding = JSON.parse(fs.readFileSync(adapted.bindingPath, 'utf8'))
    binding.post_record_adaptations[1].reason += ' tampered latest receipt'
    fs.writeFileSync(adapted.bindingPath, `${JSON.stringify(binding, null, 2)}\n`)
    const result = adapted.run()
    assert.equal(result.status, 1, `${result.stdout}${result.stderr}`)
    assert.match(`${result.stdout}${result.stderr}`, /chain head|head.*anchor|head ledger/)
  })

  await t.test('chain schema 存在時刪 root ledger，不得降級成 legacy', (t) => {
    const adapted = adaptedBindingFixture(t)
    const binding = JSON.parse(fs.readFileSync(adapted.bindingPath, 'utf8'))
    delete binding.post_record_adaptation_chain_roots
    binding.post_record_adaptations[0].reason += ' tampered after root ledger deletion'
    fs.writeFileSync(adapted.bindingPath, `${JSON.stringify(binding, null, 2)}\n`)
    const result = adapted.run()
    assert.equal(result.status, 1, `${result.stdout}${result.stderr}`)
    assert.match(`${result.stdout}${result.stderr}`, /root ledger|chain schema/)
  })

  await t.test('latest current card 漂移', (t) => {
    const adapted = adaptedBindingFixture(t)
    appendAdaptationRevision(adapted)
    fs.appendFileSync(path.join(adapted.episodeDir, adapted.htmlRel), '<!-- latest drift -->\n')
    const result = adapted.run()
    assert.equal(result.status, 1, `${result.stdout}${result.stderr}`)
    assert.match(`${result.stdout}${result.stderr}`, /post_record_adaptations\[1\]\.current_targets.*漂移|精確涵蓋 current scope cards/s)
  })

  await t.test('latest canonical 漂移', (t) => {
    const adapted = adaptedBindingFixture(t)
    appendAdaptationRevision(adapted)
    fs.appendFileSync(adapted.canonicalPath, 'latest policy drift\n')
    const briefPath = path.join(adapted.episodeDir, 'audience-brief.json')
    const brief = JSON.parse(fs.readFileSync(briefPath, 'utf8'))
    brief.canonical_refs = currentCanonicalRefs(adapted.podcastDir)
    fs.writeFileSync(briefPath, `${JSON.stringify(brief, null, 2)}\n`)
    const signoff = validSignoff(brief, adapted.episodeDir)
    for (const check of signoff.checks) {
      if (check.id.startsWith('VIS-')) {
        check.anchors = [{ rel: adapted.htmlRel, quote: '第二次錄後圖卡載體轉譯' }]
      }
    }
    fs.writeFileSync(adapted.signoffPath, `${JSON.stringify(signoff, null, 2)}\n`)
    const result = adapted.run()
    assert.equal(result.status, 1, `${result.stdout}${result.stderr}`)
    assert.match(`${result.stdout}${result.stderr}`, /post_record_adaptations\[1\]\.canonical_card_format.*漂移/)
  })

  await t.test('刪 r1 並把 r2 偽裝 root，root ledger 仍 fail closed', (t) => {
    const adapted = adaptedBindingFixture(t)
    appendAdaptationRevision(adapted)
    const binding = JSON.parse(fs.readFileSync(adapted.bindingPath, 'utf8'))
    const fakeRoot = structuredClone(binding.post_record_adaptations[1])
    delete fakeRoot.revision
    delete fakeRoot.supersedes_receipt_sha256
    const fakeReviewPath = path.join(adapted.episodeDir, 'adaptation-review-fake-root.md')
    const currentTargetsHash = recordingTargetSetSha256(fakeRoot.current_targets)
    const reviewSubjectSha256 = recordingAdaptationReviewSubjectSha256({
      scope: adapted.scope,
      revision: 1,
      currentTargets: fakeRoot.current_targets,
      canonicalCardFormat: fakeRoot.canonical_card_format,
      transcript: fakeRoot.transcript,
    })
    fs.writeFileSync(fakeReviewPath, [
      `ADAPTATION_SCOPE: ${adapted.scope}`,
      'ADAPTATION_REVISION: 1',
      `CURRENT_TARGETS_SHA256: ${currentTargetsHash}`,
      `CANONICAL_CARD_FORMAT_SHA256: ${fakeRoot.canonical_card_format.sha256}`,
      `TRANSCRIPT_SHA256: ${fakeRoot.transcript.sha256}`,
      `REVIEW_SUBJECT_SHA256: ${reviewSubjectSha256}`,
      'DECISION: PASS',
      'REVIEWER: Claude',
      'REVIEWER: Codex',
      '',
    ].join('\n'))
    fakeRoot.review_evidence = {
      rel: path.basename(fakeReviewPath),
      sha256: sha256File(fakeReviewPath),
      bytes: fs.statSync(fakeReviewPath).size,
    }
    binding.post_record_adaptations = [fakeRoot]
    fs.writeFileSync(adapted.bindingPath, `${JSON.stringify(binding, null, 2)}\n`)
    const result = adapted.run()
    assert.equal(result.status, 1, `${result.stdout}${result.stderr}`)
    assert.match(`${result.stdout}${result.stderr}`, /chain root anchor 不一致|root ledger/)
  })
})

test('handoff 的 recording adaptation review evidence 再漂移必須 fail closed', (t) => {
  const adapted = adaptedBindingFixture(t)
  fs.appendFileSync(adapted.reviewPath, 'tampered after receipt\n')

  const result = adapted.run()
  const all = `${result.stdout}${result.stderr}`
  assert.equal(result.status, 1, all)
  assert.match(all, /post_record_adaptations\[0\]\.review_evidence.*漂移/)
})

test('handoff 的 recording adaptation transcript 再漂移必須 fail closed', (t) => {
  const adapted = adaptedBindingFixture(t)
  fs.appendFileSync(adapted.transcriptPath, 'tampered transcript\n')

  const result = adapted.run()
  const all = `${result.stdout}${result.stderr}`
  assert.equal(result.status, 1, all)
  assert.match(all, /post_record_adaptations\[0\]\.transcript.*漂移/)
})

test('handoff 的 recording adaptation canonical card format 再漂移必須 fail closed', (t) => {
  const adapted = adaptedBindingFixture(t)
  const binding = JSON.parse(fs.readFileSync(adapted.bindingPath, 'utf8'))
  binding.post_record_adaptations[0].canonical_card_format.sha256 = '0'.repeat(64)
  fs.writeFileSync(adapted.bindingPath, `${JSON.stringify(binding, null, 2)}\n`)

  const result = adapted.run()
  const all = `${result.stdout}${result.stderr}`
  assert.equal(result.status, 1, all)
  assert.match(all, /post_record_adaptations\[0\]\.canonical_card_format.*漂移/)
})

test('handoff 的 recording adaptation current card 再漂移必須 fail closed', (t) => {
  const adapted = adaptedBindingFixture(t)
  fs.appendFileSync(path.join(adapted.episodeDir, adapted.htmlRel), '<!-- current drift -->\n')

  const result = adapted.run()
  const all = `${result.stdout}${result.stderr}`
  assert.equal(result.status, 1, all)
  assert.match(all, /post_record_adaptations\[0\]\.current_targets\[0\] current card 已漂移/)
})

test('handoff 的 recording adaptation scope 新增未列入 current_targets 的 card 必須紅', (t) => {
  const adapted = adaptedBindingFixture(t)
  fs.writeFileSync(path.join(adapted.episodeDir, adapted.scope, 'unbound-card.png'), 'unbound card\n')

  const result = adapted.run()
  const all = `${result.stdout}${result.stderr}`
  assert.equal(result.status, 1, all)
  assert.match(all, /post_record_adaptations\[0\]\.current_targets 必須精確涵蓋 current scope cards/)
})

test('recording adaptation 不得放行未適配 card 或 draft 漂移', async (t) => {
  await t.test('未適配 card', (t) => {
    const adapted = adaptedBindingFixture(t)
    fs.appendFileSync(path.join(adapted.episodeDir, adapted.unadaptedRel), 'unadapted drift\n')
    const result = adapted.run()
    const all = `${result.stdout}${result.stderr}`
    assert.equal(result.status, 1, all)
    assert.match(all, /recording-binding\.targets\[6\] 內容已漂移：unadapted-card\.png/)
  })

  await t.test('draft', (t) => {
    const adapted = adaptedBindingFixture(t)
    fs.appendFileSync(path.join(adapted.episodeDir, 'draft.md'), 'draft drift\n')
    const result = adapted.run()
    const all = `${result.stdout}${result.stderr}`
    assert.equal(result.status, 1, all)
    assert.match(all, /recording-binding\.targets\[0\] 內容已漂移：draft\.md/)
  })

  await t.test('adaptation scope 外新增、未綁定的 card', (t) => {
    const adapted = adaptedBindingFixture(t)
    fs.writeFileSync(path.join(adapted.episodeDir, 'late-unadapted.webp'), 'late unadapted card\n')
    const result = adapted.run()
    const all = `${result.stdout}${result.stderr}`
    assert.equal(result.status, 1, all)
    assert.match(all, /綁定後新增.*late-unadapted\.webp|current target.*未綁定/s)
  })

  await t.test('從 binding.targets 偷刪 research 也會被 current target 全集抓到', (t) => {
    const adapted = adaptedBindingFixture(t)
    const binding = JSON.parse(fs.readFileSync(adapted.bindingPath, 'utf8'))
    binding.targets = binding.targets.filter((target) => target.rel !== 'research.md')
    fs.writeFileSync(adapted.bindingPath, `${JSON.stringify(binding, null, 2)}\n`)
    const result = adapted.run()
    const all = `${result.stdout}${result.stderr}`
    assert.equal(result.status, 1, all)
    assert.match(all, /綁定後新增.*research\.md/s)
  })
})

test('recording adaptation transcript anchor 的 raw 與秒數必須一致且落在 current transcript', (t) => {
  const adapted = adaptedBindingFixture(t)
  const binding = JSON.parse(fs.readFileSync(adapted.bindingPath, 'utf8'))
  binding.post_record_adaptations[0].transcript.anchors[0].start_seconds = 2
  fs.writeFileSync(adapted.bindingPath, `${JSON.stringify(binding, null, 2)}\n`)

  const result = adapted.run()
  const all = `${result.stdout}${result.stderr}`
  assert.equal(result.status, 1, all)
  assert.match(all, /transcript\.anchors\[0\].*raw.*秒數不一致/)
})

test('recording adaptation 必須有兩名不同 reviewer，且 review evidence 要能對上名字', async (t) => {
  await t.test('只有一名 reviewer', (t) => {
    const adapted = adaptedBindingFixture(t)
    const binding = JSON.parse(fs.readFileSync(adapted.bindingPath, 'utf8'))
    binding.post_record_adaptations[0].reviewers = ['Codex']
    fs.writeFileSync(adapted.bindingPath, `${JSON.stringify(binding, null, 2)}\n`)
    const result = adapted.run()
    assert.equal(result.status, 1, `${result.stdout}${result.stderr}`)
    assert.match(`${result.stdout}${result.stderr}`, /reviewers 至少兩名不同 reviewer/)
  })

  await t.test('evidence 沒有 reviewer 名字', (t) => {
    const adapted = adaptedBindingFixture(t)
    fs.writeFileSync(adapted.reviewPath, '# review\n只有未具名結論。\n')
    const binding = JSON.parse(fs.readFileSync(adapted.bindingPath, 'utf8'))
    binding.post_record_adaptations[0].review_evidence.sha256 = sha256File(adapted.reviewPath)
    binding.post_record_adaptations[0].review_evidence.bytes = fs.statSync(adapted.reviewPath).size
    fs.writeFileSync(adapted.bindingPath, `${JSON.stringify(binding, null, 2)}\n`)
    const result = adapted.run()
    assert.equal(result.status, 1, `${result.stdout}${result.stderr}`)
    assert.match(`${result.stdout}${result.stderr}`, /review_evidence.*未包含 exact reviewer identity/)
  })

  await t.test('reviewer 名字前綴不得共用同一次 evidence mention', (t) => {
    const adapted = adaptedBindingFixture(t)
    fs.writeFileSync(adapted.reviewPath, '# Codex Pro review\nPASS\n')
    const binding = JSON.parse(fs.readFileSync(adapted.bindingPath, 'utf8'))
    binding.post_record_adaptations[0].reviewers = ['Codex', 'Codex Pro']
    binding.post_record_adaptations[0].review_evidence.sha256 = sha256File(adapted.reviewPath)
    binding.post_record_adaptations[0].review_evidence.bytes = fs.statSync(adapted.reviewPath).size
    fs.writeFileSync(adapted.bindingPath, `${JSON.stringify(binding, null, 2)}\n`)
    const result = adapted.run()
    assert.equal(result.status, 1, `${result.stdout}${result.stderr}`)
    assert.match(`${result.stdout}${result.stderr}`, /review_evidence.*未包含 exact reviewer identity：Codex|REVIEWER markers.*精確等於/)
  })

  await t.test('同一個 Codex Pro 出現兩次仍不能冒充 Codex', (t) => {
    const adapted = adaptedBindingFixture(t)
    fs.writeFileSync(adapted.reviewPath, '# Codex Pro review\n## Codex Pro recheck\n')
    const binding = JSON.parse(fs.readFileSync(adapted.bindingPath, 'utf8'))
    const root = binding.post_record_adaptations[0]
    root.reviewers = ['Codex', 'Codex Pro']
    root.review_evidence.sha256 = sha256File(adapted.reviewPath)
    root.review_evidence.bytes = fs.statSync(adapted.reviewPath).size
    binding.post_record_adaptation_chain_roots[0].root_receipt_sha256 = recordingAdaptationReceiptSha256(root)
    fs.writeFileSync(adapted.bindingPath, `${JSON.stringify(binding, null, 2)}\n`)
    const result = adapted.run()
    assert.equal(result.status, 1, `${result.stdout}${result.stderr}`)
    assert.match(`${result.stdout}${result.stderr}`, /未包含 exact reviewer identity：Codex/)
  })

  await t.test('NFKC alias 不得算兩名 adaptation reviewer', (t) => {
    const adapted = adaptedBindingFixture(t)
    const binding = JSON.parse(fs.readFileSync(adapted.bindingPath, 'utf8'))
    const root = binding.post_record_adaptations[0]
    root.reviewers = ['Codex', 'Ｃｏｄｅｘ']
    binding.post_record_adaptation_chain_roots[0].root_receipt_sha256 = recordingAdaptationReceiptSha256(root)
    fs.writeFileSync(adapted.bindingPath, `${JSON.stringify(binding, null, 2)}\n`)
    const result = adapted.run()
    assert.equal(result.status, 1, `${result.stdout}${result.stderr}`)
    assert.match(`${result.stdout}${result.stderr}`, /reviewers 至少兩名不同 reviewer/)
  })
})

test('recording adaptation transcript anchor 必須與 current transcript 的實際 cue 相交', (t) => {
  const adapted = adaptedBindingFixture(t)
  fs.writeFileSync(
    adapted.transcriptPath,
    '[00:01] 開頭 cue\n[30:00] 結尾 cue\n',
  )
  const binding = JSON.parse(fs.readFileSync(adapted.bindingPath, 'utf8'))
  binding.post_record_adaptations[0].transcript.sha256 = sha256File(adapted.transcriptPath)
  binding.post_record_adaptations[0].transcript.bytes = fs.statSync(adapted.transcriptPath).size
  binding.post_record_adaptations[0].transcript.anchors = [{
    raw: '10:00-20:00',
    start_seconds: 600,
    end_seconds: 1200,
  }]
  fs.writeFileSync(adapted.bindingPath, `${JSON.stringify(binding, null, 2)}\n`)

  const result = adapted.run()
  const all = `${result.stdout}${result.stderr}`
  assert.equal(result.status, 1, all)
  assert.match(all, /transcript\.anchors.*沒有.*時間碼|沒有.*cue/i)
})

test('recording adaptation anchor 完全位於長 SRT cue 內仍是合法 overlap', (t) => {
  const adapted = adaptedBindingFixture(t)
  fs.writeFileSync(
    adapted.transcriptPath,
    '1\n00:00:01,000 --> 00:00:20,000\n緯創這一季毛利有沒有跟上？本集直接看財報。\n',
  )
  const binding = JSON.parse(fs.readFileSync(adapted.bindingPath, 'utf8'))
  const root = binding.post_record_adaptations[0]
  root.transcript.sha256 = sha256File(adapted.transcriptPath)
  root.transcript.bytes = fs.statSync(adapted.transcriptPath).size
  root.transcript.anchors = [{ raw: '00:05-00:10', start_seconds: 5, end_seconds: 10 }]
  binding.post_record_adaptation_chain_roots[0].root_receipt_sha256 = recordingAdaptationReceiptSha256(root)
  binding.post_record_adaptation_chain_heads[0].head_receipt_sha256 = recordingAdaptationReceiptSha256(root)
  fs.writeFileSync(adapted.bindingPath, `${JSON.stringify(binding, null, 2)}\n`)
  const brief = JSON.parse(fs.readFileSync(path.join(adapted.episodeDir, 'audience-brief.json'), 'utf8'))
  const signoff = validSignoff(brief, adapted.episodeDir)
  for (const check of signoff.checks) {
    if (check.id.startsWith('VIS-')) {
      check.anchors = [{ rel: adapted.htmlRel, quote: '錄後圖卡載體轉譯' }]
    }
  }
  fs.writeFileSync(adapted.signoffPath, `${JSON.stringify(signoff, null, 2)}\n`)

  const result = adapted.run()
  assert.equal(result.status, 0, `${result.stdout}${result.stderr}`)
})

test('recording adaptation duplicate scope 必須 fail closed，不能用兩筆互相掩護', (t) => {
  const adapted = adaptedBindingFixture(t)
  const binding = JSON.parse(fs.readFileSync(adapted.bindingPath, 'utf8'))
  binding.post_record_adaptations.push(structuredClone(binding.post_record_adaptations[0]))
  fs.writeFileSync(adapted.bindingPath, `${JSON.stringify(binding, null, 2)}\n`)

  const result = adapted.run()
  const all = `${result.stdout}${result.stderr}`
  assert.equal(result.status, 1, all)
  assert.match(all, /same-scope revision receipt|revision chain/)
})

test('recording adaptation old_targets 必須精確保存 baseline，不能改寫錄音歷史', (t) => {
  const adapted = adaptedBindingFixture(t)
  const binding = JSON.parse(fs.readFileSync(adapted.bindingPath, 'utf8'))
  binding.post_record_adaptations[0].old_targets[0].sha256 = '0'.repeat(64)
  fs.writeFileSync(adapted.bindingPath, `${JSON.stringify(binding, null, 2)}\n`)

  const result = adapted.run()
  const all = `${result.stdout}${result.stderr}`
  assert.equal(result.status, 1, all)
  assert.match(all, /old_targets 必須精確等於錄音當時該 scope targets/)
})

test('recording adaptation receipt 缺 reason 或 accepted_at 不得成為有效 scope', async (t) => {
  for (const field of ['reason', 'accepted_at']) {
    await t.test(field, (t) => {
      const adapted = adaptedBindingFixture(t)
      const binding = JSON.parse(fs.readFileSync(adapted.bindingPath, 'utf8'))
      delete binding.post_record_adaptations[0][field]
      fs.writeFileSync(adapted.bindingPath, `${JSON.stringify(binding, null, 2)}\n`)
      const result = adapted.run()
      assert.equal(result.status, 1, `${result.stdout}${result.stderr}`)
      assert.match(`${result.stdout}${result.stderr}`, new RegExp(`post_record_adaptations\\[0\\]\\.${field} 未完成`))
    })
  }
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
  fs.symlinkSync(path.join(outside, 'external.md'), path.join(podcastDir, 'escaped.md'))

  const brief = validBrief(podcastDir)
  brief.evidence[0].source = 'escaped.md#fact'
  fs.writeFileSync(path.join(episodeDir, 'audience-brief.json'), `${JSON.stringify(brief, null, 2)}\n`)
  const signoff = validSignoff(brief, episodeDir)
  const result = validateAudienceSignoff(signoff, { brief, expectedEpisode: 46, episodeDir, podcastDir })
  assert.match(result.errors.join('\n'), /evidence\[0\]\.source 找不到/)
})

test('episode root symlink 即使 target 留在 podcast 內也不得 follow', (t) => {
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'audience-root-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  const target = path.join(podcastDir, 'real-ep46')
  fs.mkdirSync(target)
  fs.symlinkSync(target, path.join(podcastDir, 'ep46'), 'dir')

  const escaped = spawnSync(process.execPath, [cli, 'ep46', '--phase', 'brief', '--podcast-dir', podcastDir], {
    encoding: 'utf8',
  })
  assert.equal(escaped.status, 2, `${escaped.stdout}${escaped.stderr}`)
  assert.match(`${escaped.stdout}${escaped.stderr}`, /episode root 不得是 symlink；不會 follow/)
  assert.throws(
    () => expectedHandoffArtifacts(path.join(podcastDir, 'ep46')),
    (error) => error instanceof AudienceArtifactOperationalError && /episode root symlink/.test(error.message),
  )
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

test('EP50 --init-brief 下一步指向 recording-ready，不再引導 brief phase', (t) => {
  const { podcastDir, episodeDir } = fixture(t, 50)
  clearPostRecordMarkers(episodeDir, 50)
  const child = spawnSync(process.execPath, [cli, 'ep50', '--init-brief', '--podcast-dir', podcastDir], {
    encoding: 'utf8',
  })
  assert.equal(child.status, 0, `${child.stdout}${child.stderr}`)
  assert.match(child.stdout, /check-recording-ready\.mjs ep50/)
  assert.doesNotMatch(child.stdout, /--phase brief/)
})

test('EP47 brief 只允許明示且 current episode dir 尚無 post-record marker', (t) => {
  const { podcastDir, episodeDir } = fixture(t, 47)
  const brief = validBrief(podcastDir, 47)
  fs.writeFileSync(
    path.join(episodeDir, 'audience-brief.json'),
    JSON.stringify(brief, null, 2) + '\n',
  )
  clearPostRecordMarkers(episodeDir)

  const clean = spawnSync(process.execPath, [cli, 'ep47', '--phase', 'brief', '--podcast-dir', podcastDir], {
    encoding: 'utf8',
  })
  assert.equal(clean.status, 0, clean.stdout + clean.stderr)
  assert.match(clean.stdout, /audience brief preflight/)
  assert.match(clean.stdout.split('\n')[0], /VOICE-05=REPORT candidates=0 surfaces=2/)

  fs.writeFileSync(path.join(episodeDir, 'draft.md'), '不要進場。\n')
  const withCandidate = spawnSync(process.execPath, [cli, 'ep47', '--phase', 'brief', '--podcast-dir', podcastDir], {
    encoding: 'utf8',
  })
  assert.equal(withCandidate.status, 0, withCandidate.stdout + withCandidate.stderr)
  assert.match(withCandidate.stdout.split('\n')[0], /VOICE-05=REPORT candidates=1 surfaces=2/)

  const markerCases = [
    ['recording-binding.json', (dir) => fs.writeFileSync(path.join(dir, 'recording-binding.json'), '{}\n')],
    ['audience-tone-signoff.json', (dir) => fs.writeFileSync(path.join(dir, 'audience-tone-signoff.json'), '{}\n')],
    ['voice05-candidates.json', (dir) => fs.writeFileSync(path.join(dir, 'voice05-candidates.json'), '{}\n')],
    ['ep47-逐字稿.md', (dir) => fs.writeFileSync(path.join(dir, 'ep47-逐字稿.md'), 'final transcript\n')],
    ['ep47-逐字稿-標註版.md', (dir) => fs.writeFileSync(path.join(dir, 'ep47-逐字稿-標註版.md'), 'annotated transcript\n')],
    ['reviews/', (dir) => fs.mkdirSync(path.join(dir, 'reviews'), { recursive: true })],
    ['archive/recording-binding.json', (dir) => {
      fs.mkdirSync(path.join(dir, 'archive'), { recursive: true })
      fs.writeFileSync(path.join(dir, 'archive', 'recording-binding.json'), '{}\n')
    }],
    ['archive/audience-tone-signoff.json', (dir) => {
      fs.mkdirSync(path.join(dir, 'archive'), { recursive: true })
      fs.writeFileSync(path.join(dir, 'archive', 'audience-tone-signoff.json'), '{}\n')
    }],
    ['archive/voice05-candidates.json', (dir) => {
      fs.mkdirSync(path.join(dir, 'archive'), { recursive: true })
      fs.writeFileSync(path.join(dir, 'archive', 'voice05-candidates.json'), '{}\n')
    }],
    ['archive/ep47-transcript.md', (dir) => {
      fs.mkdirSync(path.join(dir, 'archive'), { recursive: true })
      fs.writeFileSync(path.join(dir, 'archive', 'ep47-transcript.md'), 'final transcript\n')
    }],
    ['archive/reviews/', (dir) => fs.mkdirSync(path.join(dir, 'archive', 'reviews'), { recursive: true })],
    ['archive/reviews', (dir) => {
      fs.mkdirSync(path.join(dir, 'archive'), { recursive: true })
      fs.writeFileSync(path.join(dir, 'archive', 'reviews'), 'post-record marker\n')
    }],
  ]
  for (const [marker, createMarker] of markerCases) {
    clearPostRecordMarkers(episodeDir)
    createMarker(episodeDir)
    const blocked = spawnSync(process.execPath, [cli, 'ep47', '--phase', 'brief', '--podcast-dir', podcastDir], {
      encoding: 'utf8',
    })
    assert.equal(blocked.status, 1, marker + '\n' + blocked.stdout + blocked.stderr)
    assert.match(blocked.stderr, /--phase brief 只允許乾淨的錄音前階段/)
    assert.ok(blocked.stderr.includes(marker), blocked.stderr)
  }
})

test('EP47 brief 無可掃稿面明印 DEFERRED；surface 解析失敗才 exit 2', (t) => {
  const { podcastDir, episodeDir } = fixture(t, 47)
  const brief = validBrief(podcastDir, 47)
  fs.writeFileSync(path.join(episodeDir, 'audience-brief.json'), `${JSON.stringify(brief, null, 2)}\n`)
  clearPostRecordMarkers(episodeDir)
  fs.rmSync(path.join(episodeDir, 'draft.md'))
  fs.rmSync(path.join(episodeDir, 'title-and-description.md'))

  const deferred = spawnSync(process.execPath, [cli, 'ep47', '--phase', 'brief', '--podcast-dir', podcastDir], {
    encoding: 'utf8',
  })
  assert.equal(deferred.status, 0, deferred.stdout + deferred.stderr)
  assert.match(deferred.stdout.split('\n')[0], /VOICE-05=DEFERRED\(no-scannable-artifact\)/)
  assert.doesNotMatch(deferred.stdout, /candidates=0/)
  assert.equal(fs.existsSync(path.join(episodeDir, 'voice05-candidates.json')), false)

  const unreadableDraft = path.join(episodeDir, 'draft.md')
  fs.writeFileSync(unreadableDraft, '不要進場。\n')
  fs.chmodSync(unreadableDraft, 0o000)
  const broken = spawnSync(process.execPath, [cli, 'ep47', '--phase', 'brief', '--podcast-dir', podcastDir], {
    encoding: 'utf8',
  })
  fs.chmodSync(unreadableDraft, 0o600)
  assert.equal(broken.status, 2, broken.stdout + broken.stderr)
  assert.match(broken.stderr, /VOICE-05 BRIEF SCAN ERROR:/)
})

test('reviews 不進 public universe，但藏 review HTML 時 direct handoff fail-closed', (t) => {
  const { podcastDir, episodeDir } = fixture(t, 46)
  const brief = validBrief(podcastDir, 46)
  fs.writeFileSync(path.join(episodeDir, 'audience-brief.json'), `${JSON.stringify(brief, null, 2)}\n`)
  const signoff = validSignoff(brief, episodeDir)
  const reviewDir = path.join(episodeDir, 'reviews', 'audience-tone')
  fs.writeFileSync(path.join(reviewDir, 'initial.html'), '<main>review only</main>\n')

  assert.equal(expectedHandoffArtifacts(episodeDir).some((artifact) => artifact.rel.startsWith('reviews/')), false)
  assert.deepEqual(detectEpisodeOutputs(episodeDir), ['podcast'])
  const result = validateAudienceSignoff(signoff, {
    brief,
    expectedEpisode: 46,
    episodeDir,
    podcastDir,
  })
  assert.equal(result.ok, false)
  assert.match(result.errors.join('\n'), /reviews\/audience-tone\/initial\.html（public-output-extension）/)
})

test('reviews guard 遞迴拒絕 public artifact 與 file\/dir symlink，仍允許 canonical review md\/json', (t) => {
  const { podcastDir, episodeDir } = fixture(t, 47)
  const reviewDir = path.join(episodeDir, 'reviews', 'audience-tone')
  const nestedDir = path.join(episodeDir, 'cards', 'reviews', 'nested')
  fs.mkdirSync(reviewDir, { recursive: true })
  fs.mkdirSync(nestedDir, { recursive: true })
  fs.writeFileSync(path.join(reviewDir, 'claude-initial.md'), '# review\n')
  fs.writeFileSync(path.join(reviewDir, 'claude-cross.md'), '# cross review\n')
  fs.writeFileSync(path.join(reviewDir, 'qwen-voice05.json'), '{}\n')
  fs.writeFileSync(path.join(reviewDir, 'transcript-audit.json'), '{}\n')
  fs.mkdirSync(path.join(reviewDir, 'empty'), { recursive: true })
  assert.deepEqual(findReviewDirectoryViolations(episodeDir), [])

  for (const rel of [
    'card.HTML',
    'card.htm',
    'cover.png',
    'cover.jpg',
    'cover.jpeg',
    'review.webp',
    'Shorts.JSON',
    'draft.md',
    'title-and-description.md',
    'caption.md',
    'recording-binding.json',
    'voice05-candidates.json',
    'episode-transcript.txt',
    'ep47-逐字稿.md',
    'ep47-字幕.txt',
    'episode.srt',
  ]) {
    fs.writeFileSync(path.join(nestedDir, rel), 'hidden output\n')
  }
  for (const rel of ['review.csv', 'review.pdf', 'review.mp3']) {
    fs.writeFileSync(path.join(nestedDir, rel), 'unsupported review file\n')
  }
  const outsideFile = path.join(podcastDir, 'outside-review.md')
  const outsideDir = path.join(podcastDir, 'outside-review-dir')
  fs.writeFileSync(outsideFile, '# outside\n')
  fs.mkdirSync(outsideDir)
  fs.symlinkSync(outsideFile, path.join(reviewDir, 'linked-review.md'))
  fs.symlinkSync(outsideDir, path.join(episodeDir, 'cards', 'reviews', 'linked-review-dir'), 'dir')

  const violations = findReviewDirectoryViolations(episodeDir)
  const byRel = new Map(violations.map((violation) => [violation.rel, violation.reason]))
  for (const rel of [
    'card.HTML',
    'card.htm',
    'cover.png',
    'cover.jpg',
    'cover.jpeg',
    'review.webp',
    'Shorts.JSON',
    'draft.md',
    'title-and-description.md',
    'caption.md',
    'recording-binding.json',
    'voice05-candidates.json',
    'episode-transcript.txt',
    'ep47-逐字稿.md',
    'ep47-字幕.txt',
    'episode.srt',
  ]) {
    assert.ok(byRel.has(`cards/reviews/nested/${rel}`), rel)
  }
  for (const rel of ['review.csv', 'review.pdf', 'review.mp3']) {
    assert.equal(byRel.get(`cards/reviews/nested/${rel}`), 'unsupported-review-extension', rel)
  }
  assert.equal(byRel.get('reviews/audience-tone/linked-review.md'), 'symlink')
  assert.equal(byRel.get('cards/reviews/linked-review-dir'), 'symlink')
})

test('reviews 內的 .git/node_modules 不論 file、dir、symlink 都 fail-closed', (t) => {
  const cases = [
    ['reviews/audience-tone/.git', 'file'],
    ['reviews/audience-tone/node_modules', 'dir'],
    ['cards/reviews/nested/.git', 'symlink'],
  ]
  for (const [rel, kind] of cases) {
    const { podcastDir, episodeDir } = fixture(t, 47)
    const target = path.join(episodeDir, rel)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    if (kind === 'file') fs.writeFileSync(target, '{}\n')
    if (kind === 'dir') fs.mkdirSync(target)
    if (kind === 'symlink') {
      const outside = path.join(podcastDir, 'outside-reserved-target')
      fs.writeFileSync(outside, '{}\n')
      fs.symlinkSync(outside, target)
    }
    assert.ok(
      findReviewDirectoryViolations(episodeDir)
        .some((violation) => violation.rel === rel && violation.reason === 'reserved-namespace'),
      `${kind}: ${rel}`,
    )
  }
})

test('reviews guard 拒絕 root 與 nested reviews directory symlink', (t) => {
  const rootFixture = fixture(t, 47)
  const rootTarget = path.join(rootFixture.podcastDir, 'root-review-target')
  fs.mkdirSync(rootTarget)
  fs.mkdirSync(path.join(rootFixture.episodeDir, 'reviews'), { recursive: true })
  fs.rmSync(path.join(rootFixture.episodeDir, 'reviews'), { recursive: true })
  fs.symlinkSync(rootTarget, path.join(rootFixture.episodeDir, 'reviews'), 'dir')
  assert.deepEqual(findReviewDirectoryViolations(rootFixture.episodeDir), [
    { rel: 'reviews', reason: 'symlink' },
  ])

  const nestedFixture = fixture(t, 47)
  const nestedTarget = path.join(nestedFixture.podcastDir, 'nested-review-target')
  fs.mkdirSync(nestedTarget)
  fs.mkdirSync(path.join(nestedFixture.episodeDir, 'cards'), { recursive: true })
  fs.symlinkSync(nestedTarget, path.join(nestedFixture.episodeDir, 'cards', 'reviews'), 'dir')
  assert.deepEqual(findReviewDirectoryViolations(nestedFixture.episodeDir), [
    { rel: 'cards/reviews', reason: 'symlink' },
  ])
})

test('audience public discovery 與 VOICE 同收 .htm/大小寫 HTML，並拒絕 symlink', (t) => {
  const ordinary = fixture(t, 46)
  fs.mkdirSync(path.join(ordinary.episodeDir, 'cards'), { recursive: true })
  fs.writeFileSync(path.join(ordinary.episodeDir, 'cards', 'card.HTM'), '<main>current card</main>\n')
  assert.deepEqual(detectEpisodeOutputs(ordinary.episodeDir), ['carousel', 'podcast'])
  assert.equal(
    expectedHandoffArtifacts(ordinary.episodeDir).some((artifact) => artifact.rel === 'cards/card.HTM'),
    true,
  )
  assert.equal(
    scanVoice05Candidates({ episodeDir: ordinary.episodeDir }).artifacts
      .some((artifact) => artifact.rel === 'cards/card.HTM'),
    true,
  )

  const webpOnly = fixture(t, 46)
  fs.writeFileSync(path.join(webpOnly.episodeDir, 'card.webp'), 'webp bytes\n')
  assert.deepEqual(detectEpisodeOutputs(webpOnly.episodeDir), ['carousel', 'podcast'])

  const nonCanonicalShorts = fixture(t, 46)
  fs.writeFileSync(path.join(nonCanonicalShorts.episodeDir, 'SHORTS.JSON'), '{"clips":[]}\n')
  for (const discover of [expectedHandoffArtifacts, detectEpisodeOutputs]) {
    assert.throws(
      () => discover(nonCanonicalShorts.episodeDir),
      (error) => error instanceof AudienceArtifactOperationalError &&
        /canonical lowercase shorts\.json/.test(error.message),
    )
  }
  assert.throws(
    () => scanVoice05Candidates({ episodeDir: nonCanonicalShorts.episodeDir }),
    (error) => error instanceof Voice05OperationalError &&
      /canonical lowercase shorts\.json/.test(error.message),
  )

  const cases = [
    {
      rel: 'card.html',
      setup({ podcastDir, episodeDir }) {
        const target = path.join(podcastDir, 'outside-card.html')
        fs.writeFileSync(target, '<main>outside card</main>\n')
        fs.symlinkSync(target, path.join(episodeDir, 'card.html'))
      },
    },
    {
      rel: 'cards/card.html',
      setup({ podcastDir, episodeDir }) {
        const target = path.join(podcastDir, 'outside-nested-card.html')
        fs.writeFileSync(target, '<main>outside card</main>\n')
        fs.mkdirSync(path.join(episodeDir, 'cards'), { recursive: true })
        fs.symlinkSync(target, path.join(episodeDir, 'cards', 'card.html'))
      },
    },
    {
      rel: 'cards',
      setup({ podcastDir, episodeDir }) {
        const target = path.join(podcastDir, 'outside-cards')
        fs.mkdirSync(target)
        fs.writeFileSync(path.join(target, 'card.html'), '<main>outside card</main>\n')
        fs.symlinkSync(target, path.join(episodeDir, 'cards'), 'dir')
      },
    },
  ]
  for (const item of cases) {
    const current = fixture(t, 46)
    const brief = validBrief(current.podcastDir, 46)
    fs.writeFileSync(
      path.join(current.episodeDir, 'audience-brief.json'),
      `${JSON.stringify(brief, null, 2)}\n`,
    )
    const signoff = validSignoff(brief, current.episodeDir)
    item.setup(current)
    for (const discover of [expectedHandoffArtifacts, detectEpisodeOutputs]) {
      assert.throws(
        () => discover(current.episodeDir),
        (error) => error instanceof AudienceArtifactOperationalError &&
          error.message.includes('symlink') && error.message.includes(item.rel),
        `${discover.name}: ${item.rel}`,
      )
    }
    const result = validateAudienceSignoff(signoff, {
      brief,
      expectedEpisode: 46,
      episodeDir: current.episodeDir,
      podcastDir: current.podcastDir,
    })
    assert.equal(result.ok, false)
    assert.match(result.errors.join('\n'), new RegExp(`operational failure.*symlink.*${item.rel.replace('/', '\\/')}`))
  }
})

test('Audience public/review walker 與 review ref resolver 都拒絕 hardlink', (t) => {
  const publicFixture = fixture(t, 46)
  const outsideCard = path.join(publicFixture.podcastDir, 'outside-card.HTM')
  fs.writeFileSync(outsideCard, '<main>hardlinked card</main>\n')
  fs.mkdirSync(path.join(publicFixture.episodeDir, 'cards'), { recursive: true })
  fs.linkSync(outsideCard, path.join(publicFixture.episodeDir, 'cards', 'card.HTM'))
  for (const discover of [expectedHandoffArtifacts, detectEpisodeOutputs]) {
    assert.throws(
      () => discover(publicFixture.episodeDir),
      (error) => error instanceof AudienceArtifactOperationalError &&
        /hardlink：cards\/card\.HTM/.test(error.message),
      discover.name,
    )
  }

  const reviewFixture = fixture(t, 46)
  const brief = validBrief(reviewFixture.podcastDir, 46)
  fs.writeFileSync(
    path.join(reviewFixture.episodeDir, 'audience-brief.json'),
    `${JSON.stringify(brief, null, 2)}\n`,
  )
  const signoff = validSignoff(brief, reviewFixture.episodeDir)
  const initialRel = signoff.reviewers[0].initial_review.rel
  fs.linkSync(
    path.join(reviewFixture.episodeDir, initialRel),
    path.join(reviewFixture.podcastDir, 'outside-review-receipt.md'),
  )
  assert.ok(findReviewDirectoryViolations(reviewFixture.episodeDir)
    .some((violation) => violation.rel === initialRel && violation.reason === 'hardlink'))

  const result = validateAudienceSignoff(signoff, {
    brief,
    expectedEpisode: 46,
    episodeDir: reviewFixture.episodeDir,
    podcastDir: reviewFixture.podcastDir,
  })
  assert.equal(result.ok, false)
  assert.match(result.errors.join('\n'), /reviews\/audience-tone\/claude-initial\.md（hardlink）/)
  assert.match(result.errors.join('\n'), /reviewers\[0\]\.initial_review 不接受 hardlink/)
})

test('--init-signoff 遇 public artifact symlink 友善 REFUSE，不寫 manifest/signoff', (t) => {
  const { podcastDir, episodeDir } = fixture(t, 47)
  const brief = validBrief(podcastDir, 47)
  fs.writeFileSync(path.join(episodeDir, 'audience-brief.json'), `${JSON.stringify(brief, null, 2)}\n`)
  const target = path.join(podcastDir, 'outside-card.html')
  fs.writeFileSync(target, '<main>outside card</main>\n')
  fs.symlinkSync(target, path.join(episodeDir, 'card.html'))

  const result = spawnSync(process.execPath, [cli, 'ep47', '--init-signoff', '--podcast-dir', podcastDir], {
    encoding: 'utf8',
  })
  assert.equal(result.status, 1, result.stdout + result.stderr)
  assert.match(result.stderr, /REFUSE: audience current artifact discovery 失敗.*symlink：card\.html/)
  assert.equal(fs.existsSync(path.join(episodeDir, 'voice05-candidates.json')), false)
  assert.equal(fs.existsSync(path.join(episodeDir, 'audience-tone-signoff.json')), false)
})

test('Audience/VOICE 共同拒絕任意層級 reserved namespace，direct validator 回 errors', (t) => {
  const cases = [
    {
      rel: '.git',
      setup({ episodeDir }) {
        fs.mkdirSync(path.join(episodeDir, '.git'))
      },
    },
    {
      rel: 'cards/node_modules',
      setup({ episodeDir }) {
        fs.mkdirSync(path.join(episodeDir, 'cards', 'node_modules'), { recursive: true })
      },
    },
    {
      rel: 'node_modules',
      setup({ episodeDir }) {
        fs.writeFileSync(path.join(episodeDir, 'node_modules'), 'reserved regular file\n')
      },
    },
    {
      rel: 'cards/.git',
      setup({ episodeDir }) {
        fs.mkdirSync(path.join(episodeDir, 'cards'), { recursive: true })
        fs.writeFileSync(path.join(episodeDir, 'cards', '.git'), 'reserved regular file\n')
      },
    },
    {
      rel: '.git',
      setup({ podcastDir, episodeDir }) {
        const target = path.join(podcastDir, 'outside-git')
        fs.mkdirSync(target)
        fs.symlinkSync(target, path.join(episodeDir, '.git'), 'dir')
      },
    },
    {
      rel: 'cards/node_modules',
      setup({ podcastDir, episodeDir }) {
        const target = path.join(podcastDir, 'outside-node-modules')
        fs.mkdirSync(target)
        fs.mkdirSync(path.join(episodeDir, 'cards'), { recursive: true })
        fs.symlinkSync(target, path.join(episodeDir, 'cards', 'node_modules'), 'dir')
      },
    },
  ]
  for (const item of cases) {
    const current = fixture(t, 46)
    const brief = validBrief(current.podcastDir, 46)
    fs.writeFileSync(
      path.join(current.episodeDir, 'audience-brief.json'),
      `${JSON.stringify(brief, null, 2)}\n`,
    )
    const signoff = validSignoff(brief, current.episodeDir)
    item.setup(current)
    assert.throws(
      () => scanVoice05Candidates({ episodeDir: current.episodeDir }),
      (error) => error instanceof Voice05OperationalError && error.message.includes(item.rel),
      `VOICE: ${item.rel}`,
    )
    for (const discover of [expectedHandoffArtifacts, detectEpisodeOutputs]) {
      assert.throws(
        () => discover(current.episodeDir),
        (error) => error instanceof AudienceArtifactOperationalError && error.message.includes(item.rel),
        `${discover.name}: ${item.rel}`,
      )
    }
    const result = validateAudienceSignoff(signoff, {
      brief,
      expectedEpisode: 46,
      episodeDir: current.episodeDir,
      podcastDir: current.podcastDir,
    })
    assert.equal(result.ok, false)
    assert.match(result.errors.join('\n'), /保留 namespace/)
  }
})

test('唯一 final transcript 與 candidate 藏在 .git/node_modules 時都 init fail-closed 且不寫檔', (t) => {
  for (const namespace of ['.git', 'node_modules']) {
    const { podcastDir, episodeDir } = fixture(t, 47)
    const brief = validBrief(podcastDir, 47)
    fs.writeFileSync(path.join(episodeDir, 'audience-brief.json'), `${JSON.stringify(brief, null, 2)}\n`)
    const signoff = validSignoff(brief, episodeDir)
    fs.rmSync(path.join(episodeDir, 'ep47-逐字稿.md'))
    fs.mkdirSync(path.join(episodeDir, namespace))
    fs.writeFileSync(path.join(episodeDir, namespace, 'ep47-逐字稿.md'), '不要進場。\n')

    assert.throws(
      () => scanVoice05Candidates({ episodeDir }),
      (error) => error instanceof Voice05OperationalError && error.message.includes(namespace),
      `VOICE: ${namespace}`,
    )
    assert.throws(
      () => expectedHandoffArtifacts(episodeDir),
      (error) => error instanceof AudienceArtifactOperationalError && error.message.includes(namespace),
      `Audience: ${namespace}`,
    )
    const direct = validateAudienceSignoff(signoff, {
      brief,
      expectedEpisode: 47,
      episodeDir,
      podcastDir,
    })
    assert.equal(direct.ok, false, namespace)
    assert.ok(direct.errors.join('\n').includes(`保留 namespace：${namespace}`), namespace)

    const result = spawnSync(process.execPath, [cli, 'ep47', '--init-signoff', '--podcast-dir', podcastDir], {
      encoding: 'utf8',
    })
    assert.equal(result.status, 1, namespace + '\n' + result.stdout + result.stderr)
    assert.ok(
      result.stderr.includes('REFUSE: audience current artifact discovery 失敗') &&
        result.stderr.includes(`保留 namespace：${namespace}`),
      namespace + '\n' + result.stderr,
    )
    assert.equal(fs.existsSync(path.join(episodeDir, 'voice05-candidates.json')), false, namespace)
    assert.equal(fs.existsSync(path.join(episodeDir, 'audience-tone-signoff.json')), false, namespace)
  }
})

test('--init-signoff 在寫 manifest/signoff 前拒絕 reviews/ 內的 nested public artifact', (t) => {
  const { podcastDir, episodeDir } = fixture(t, 47)
  const brief = validBrief(podcastDir, 47)
  fs.writeFileSync(path.join(episodeDir, 'audience-brief.json'), `${JSON.stringify(brief, null, 2)}\n`)
  const hiddenDir = path.join(episodeDir, 'cards', 'reviews', 'nested')
  fs.mkdirSync(hiddenDir, { recursive: true })
  fs.writeFileSync(path.join(hiddenDir, 'shorts.json'), '{}\n')

  const result = spawnSync(process.execPath, [cli, 'ep47', '--init-signoff', '--podcast-dir', podcastDir], {
    encoding: 'utf8',
  })
  assert.equal(result.status, 1, result.stdout + result.stderr)
  assert.match(result.stderr, /cards\/reviews\/nested\/shorts\.json（known-public-artifact）/)
  assert.equal(fs.existsSync(path.join(episodeDir, 'voice05-candidates.json')), false)
  assert.equal(fs.existsSync(path.join(episodeDir, 'audience-tone-signoff.json')), false)
})

test('刪掉 recording binding 仍不能靠 signoff／final transcript／candidate manifest 降回 brief', (t) => {
  for (const [name, markerRel] of [
    ['signoff', 'audience-tone-signoff.json'],
    ['transcript', 'ep47-逐字稿.md'],
    ['candidate', 'voice05-candidates.json'],
  ]) {
    const { podcastDir, episodeDir } = fixture(t, 47)
    const brief = validBrief(podcastDir, 47)
    fs.writeFileSync(
      path.join(episodeDir, 'audience-brief.json'),
      JSON.stringify(brief, null, 2) + '\n',
    )
    clearPostRecordMarkers(episodeDir)
    fs.writeFileSync(path.join(episodeDir, markerRel), '{}\n')
    assert.equal(fs.existsSync(path.join(episodeDir, 'recording-binding.json')), false)

    const result = spawnSync(process.execPath, [cli, 'ep47', '--phase', 'brief', '--podcast-dir', podcastDir], {
      encoding: 'utf8',
    })
    assert.equal(result.status, 1, name + '\n' + result.stdout + result.stderr)
    assert.match(result.stderr, /不得靠刪除單一 binding 降級/)
    assert.ok(result.stderr.includes(markerRel), result.stderr)
  }
})

test('標註版逐字稿不能冒充 final transcript：init 與 handoff validator 都判紅', (t) => {
  const initFixture = fixture(t, 47)
  const initBrief = validBrief(initFixture.podcastDir, 47)
  fs.writeFileSync(
    path.join(initFixture.episodeDir, 'audience-brief.json'),
    JSON.stringify(initBrief, null, 2) + '\n',
  )
  fs.renameSync(
    path.join(initFixture.episodeDir, 'ep47-逐字稿.md'),
    path.join(initFixture.episodeDir, 'ep47-逐字稿-標註版.md'),
  )
  const init = spawnSync(process.execPath, [cli, 'ep47', '--init-signoff', '--podcast-dir', initFixture.podcastDir], {
    encoding: 'utf8',
  })
  assert.equal(init.status, 1, init.stdout + init.stderr)
  assert.match(init.stderr, /缺最終逐字稿或 SRT/)

  const validationFixture = fixture(t, 46)
  const validationBrief = validBrief(validationFixture.podcastDir, 46)
  fs.writeFileSync(
    path.join(validationFixture.episodeDir, 'audience-brief.json'),
    JSON.stringify(validationBrief, null, 2) + '\n',
  )
  fs.renameSync(
    path.join(validationFixture.episodeDir, 'ep46-逐字稿.md'),
    path.join(validationFixture.episodeDir, 'ep46-逐字稿-標註版.md'),
  )
  const signoff = validSignoff(validationBrief, validationFixture.episodeDir)
  const validated = validateAudienceSignoff(signoff, {
    brief: validationBrief,
    expectedEpisode: 46,
    episodeDir: validationFixture.episodeDir,
    podcastDir: validationFixture.podcastDir,
  })
  assert.match(validated.errors.join('\n'), /handoff 缺最終逐字稿或 SRT/)
  assert.ok(!expectedHandoffArtifacts(validationFixture.episodeDir)
    .some((artifact) => artifact.rel.includes('標註版')))
})

test('EP47 --init-signoff 把 VOICE-05 manifest 綁進 artifacts 與 review subject；缺雙 receipt 判紅', (t) => {
  const {
    podcastDir,
    brief,
    manifestPath,
    manifest,
    initializedSignoff,
  } = initVoice05Fixture(t)

  const requiredIds = requiredReviewIds(brief)
  assert.ok(requiredIds.includes('VOICE-05'), requiredIds.join(','))
  assert.equal(manifest.episode, 'EP47')
  assert.deepEqual(manifest.candidates, [])
  assert.equal(initializedSignoff.voice_05.candidate_manifest.rel, 'voice05-candidates.json')
  assert.equal(initializedSignoff.voice_05.candidate_manifest.sha256, sha256File(manifestPath))
  assert.deepEqual(initializedSignoff.voice_05.reviewer_receipts, [])
  assert.ok(initializedSignoff.artifacts.some((artifact) => artifact.rel === 'voice05-candidates.json'))
  assert.ok(initializedSignoff.checks.some((check) => check.id === 'VOICE-05'))

  const checkIds = initializedSignoff.checks.map((check) => check.id)
  assert.equal(initializedSignoff.review_subject_sha256, reviewSubjectSha256({
    briefSha256: initializedSignoff.brief_sha256,
    artifacts: initializedSignoff.artifacts,
    requiredIds: checkIds,
  }))
  assert.notEqual(initializedSignoff.review_subject_sha256, reviewSubjectSha256({
    briefSha256: initializedSignoff.brief_sha256,
    artifacts: initializedSignoff.artifacts.filter((artifact) => artifact.rel !== 'voice05-candidates.json'),
    requiredIds: checkIds,
  }))

  const handoff = spawnSync(process.execPath, [cli, 'ep47', '--phase', 'handoff', '--podcast-dir', podcastDir], {
    encoding: 'utf8',
  })
  assert.equal(handoff.status, 1, `${handoff.stdout}${handoff.stderr}`)
  assert.match(handoff.stderr, /VOICE-05: reviewer receipts 至少 2 份/)
})

test('EP47 零 candidate 仍須兩份 structured receipt，雙 reviewer 完整時 handoff PASS', (t) => {
  const {
    podcastDir,
    episodeDir,
    brief,
    manifest,
    signoffPath,
    initializedSignoff,
  } = initVoice05Fixture(t)
  assert.equal(manifest.candidates.length, 0)

  const signoff = validSignoff(brief, episodeDir)
  assert.equal(signoff.review_subject_sha256, initializedSignoff.review_subject_sha256)
  signoff.voice_05 = {
    candidate_manifest: initializedSignoff.voice_05.candidate_manifest,
    reviewer_receipts: writeVoice05Receipts({
      episodeDir,
      manifest,
      reviewSubject: signoff.review_subject_sha256,
      reviewers: signoff.reviewers,
    }),
  }
  fs.writeFileSync(signoffPath, `${JSON.stringify(signoff, null, 2)}\n`)

  const handoff = spawnSync(process.execPath, [cli, 'ep47', '--phase', 'handoff', '--podcast-dir', podcastDir], {
    encoding: 'utf8',
  })
  assert.equal(handoff.status, 0, `${handoff.stdout}${handoff.stderr}`)
  assert.match(handoff.stdout, /PASS: EP47 audience\/tone receipt integrity/)
  assert.match(handoff.stdout, /voice05_candidates=0/)
})

test('VOICE-05 Audience anchor allowlist 接受 nested shorts.json 公開文字', (t) => {
  const { podcastDir, episodeDir } = fixture(t, 47)
  fs.mkdirSync(path.join(episodeDir, 'social'), { recursive: true })
  fs.writeFileSync(path.join(episodeDir, 'social', 'shorts.json'), `${JSON.stringify({
    episode: 'EP47',
    clips: [{
      n: 1,
      title: '緯創財報拆解',
      type: '財報整理',
      evidence: ['本季毛利率與 EPS'],
      outro_card: '只看下一季公開數字',
    }],
  }, null, 2)}\n`)
  const brief = validBrief(podcastDir, 47)
  brief.planned_outputs.push('shorts')
  fs.writeFileSync(path.join(episodeDir, 'audience-brief.json'), `${JSON.stringify(brief, null, 2)}\n`)

  const initialized = spawnSync(process.execPath, [cli, 'ep47', '--init-signoff', '--podcast-dir', podcastDir], {
    encoding: 'utf8',
  })
  assert.equal(initialized.status, 0, initialized.stdout + initialized.stderr)
  const initializedSignoff = JSON.parse(
    fs.readFileSync(path.join(episodeDir, 'audience-tone-signoff.json'), 'utf8'),
  )
  const manifest = JSON.parse(fs.readFileSync(path.join(episodeDir, 'voice05-candidates.json'), 'utf8'))
  assert.equal(manifest.candidates.length, 0)

  const signoff = validSignoff(brief, episodeDir)
  assert.equal(signoff.review_subject_sha256, initializedSignoff.review_subject_sha256)
  signoff.checks.find((check) => check.id === 'VOICE-05').anchors = [{
    rel: 'social/shorts.json',
    quote: '緯創財報拆解',
  }]
  signoff.voice_05 = {
    candidate_manifest: initializedSignoff.voice_05.candidate_manifest,
    reviewer_receipts: writeVoice05Receipts({
      episodeDir,
      manifest,
      reviewSubject: signoff.review_subject_sha256,
      reviewers: signoff.reviewers,
    }),
  }

  const result = validateAudienceSignoff(signoff, {
    brief,
    expectedEpisode: 47,
    episodeDir,
    podcastDir,
  })
  assert.equal(result.ok, true, result.errors.join('\n'))
})

test('VOICE-05 manifest 是合法但 falsy 的 JSON 也必須驗 schema，不能跳過 validator', (t) => {
  const {
    podcastDir,
    episodeDir,
    brief,
    manifest,
    manifestPath,
    initializedSignoff,
  } = initVoice05Fixture(t)
  const signoff = validSignoff(brief, episodeDir)
  signoff.voice_05 = {
    candidate_manifest: initializedSignoff.voice_05.candidate_manifest,
    reviewer_receipts: writeVoice05Receipts({
      episodeDir,
      manifest,
      reviewSubject: signoff.review_subject_sha256,
      reviewers: signoff.reviewers,
    }),
  }
  fs.writeFileSync(manifestPath, 'null\n')
  signoff.voice_05.candidate_manifest.sha256 = sha256File(manifestPath)

  const result = validateAudienceSignoff(signoff, {
    brief,
    expectedEpisode: 47,
    episodeDir,
    podcastDir,
  })
  assert.equal(result.ok, false)
  assert.match(result.errors.join('\n'), /VOICE-05: candidate manifest 格式錯誤/)
})

test('VOICE-05 receipt ref 不得用 reviews prefix 加 .. 逃出 control-plane namespace', (t) => {
  const {
    podcastDir,
    episodeDir,
    brief,
    manifest,
    initializedSignoff,
  } = initVoice05Fixture(t)
  const signoff = validSignoff(brief, episodeDir)
  const refs = writeVoice05Receipts({
    episodeDir,
    manifest,
    reviewSubject: signoff.review_subject_sha256,
    reviewers: signoff.reviewers,
  })
  const original = path.join(episodeDir, refs[0].rel)
  const escapedRel = 'escaped-voice05-receipt.json'
  fs.copyFileSync(original, path.join(episodeDir, escapedRel))
  refs[0] = {
    rel: `reviews/audience-tone/../../${escapedRel}`,
    sha256: sha256File(path.join(episodeDir, escapedRel)),
  }
  signoff.voice_05 = {
    candidate_manifest: initializedSignoff.voice_05.candidate_manifest,
    reviewer_receipts: refs,
  }

  const result = validateAudienceSignoff(signoff, {
    brief,
    expectedEpisode: 47,
    episodeDir,
    podcastDir,
  })
  assert.equal(result.ok, false)
  assert.match(result.errors.join('\n'), /canonical path.*不得含 \. 或 \.\./)
})

test('EP47 每名 reviewer 都要覆蓋 current candidate set，stale receipt 也不能混過', (t) => {
  const {
    podcastDir,
    episodeDir,
    brief,
    manifest,
    initializedSignoff,
  } = initVoice05Fixture(t, { draftText: '你不要買這一檔，先看財報。\n' })
  assert.ok(manifest.candidates.length > 0, 'fixture 必須命中至少一個 VOICE-05 candidate')

  const signoff = validSignoff(brief, episodeDir)
  const voiceCheck = signoff.checks.find((check) => check.id === 'VOICE-05')
  voiceCheck.anchors = [{
    rel: manifest.candidates[0].source_anchors[0].rel,
    quote: manifest.candidates[0].quote,
  }]
  signoff.voice_05 = {
    candidate_manifest: initializedSignoff.voice_05.candidate_manifest,
    reviewer_receipts: writeVoice05Receipts({
      episodeDir,
      manifest,
      reviewSubject: signoff.review_subject_sha256,
      reviewers: signoff.reviewers,
      judgments: [],
    }),
  }

  const missingCoverage = validateAudienceSignoff(signoff, {
    brief,
    expectedEpisode: 47,
    episodeDir,
    podcastDir,
  })
  assert.equal(
    missingCoverage.errors.filter((error) => /judgments 必須各自精確覆蓋 current candidate set/.test(error)).length,
    2,
    missingCoverage.errors.join('\n'),
  )

  const stale = structuredClone(signoff)
  const staleRef = stale.voice_05.reviewer_receipts[0]
  const stalePath = path.join(episodeDir, staleRef.rel)
  const staleReceipt = JSON.parse(fs.readFileSync(stalePath, 'utf8'))
  staleReceipt.candidate_set_sha256 = '0'.repeat(64)
  fs.writeFileSync(stalePath, `${JSON.stringify(staleReceipt, null, 2)}\n`)
  staleRef.sha256 = sha256File(stalePath)
  const staleResult = validateAudienceSignoff(stale, {
    brief,
    expectedEpisode: 47,
    episodeDir,
    podcastDir,
  })
  assert.match(staleResult.errors.join('\n'), /candidate_set_sha256 與 current 不一致/)
})
