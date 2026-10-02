#!/usr/bin/env node

import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

import {
  recordingAdaptationReviewSubjectSha256,
  recordingTargetSetSha256,
} from './lib/recording-adaptation-chain.mjs'
import {
  RECORDING_TEXT_CORRECTION_CLAIM_MODE,
  recordingTextCorrectionAuthoritySetSha256,
  recordingTextCorrectionReviewSubjectSha256,
} from './lib/recording-text-correction-chain.mjs'
import { freezeBoundMethods } from './lib/bound-method-snapshots.mjs'

const sourceTool = path.join(import.meta.dirname, 'bind-recording.mjs')
const sourceChainHelper = path.join(import.meta.dirname, 'lib', 'recording-adaptation-chain.mjs')
const sourceTextCorrectionHelper = path.join(import.meta.dirname, 'lib', 'recording-text-correction-chain.mjs')
const sourceMethodSnapshots = path.join(import.meta.dirname, 'lib', 'bound-method-snapshots.mjs')
const sourceMethodRoles = path.join(import.meta.dirname, 'lib', 'bound-method-roles.mjs')

function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`
  }
  return JSON.stringify(value)
}

function receiptSha256(entry) {
  return crypto.createHash('sha256').update(stableJson(entry)).digest('hex')
}

function makeFixture(t) {
  const podcastDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bind-recording-adaptation-'))
  t.after(() => fs.rmSync(podcastDir, { recursive: true, force: true }))
  const toolsDir = path.join(podcastDir, 'tools')
  const libDir = path.join(toolsDir, 'lib')
  const epDir = path.join(podcastDir, 'ep99')
  const cardDir = path.join(epDir, 'event-cards')
  const otherCardDir = path.join(epDir, 'weekly-cards')
  fs.mkdirSync(toolsDir, { recursive: true })
  fs.mkdirSync(libDir, { recursive: true })
  fs.mkdirSync(cardDir, { recursive: true })
  fs.mkdirSync(otherCardDir, { recursive: true })
  fs.copyFileSync(sourceTool, path.join(toolsDir, 'bind-recording.mjs'))
  fs.copyFileSync(sourceChainHelper, path.join(libDir, 'recording-adaptation-chain.mjs'))
  fs.copyFileSync(sourceTextCorrectionHelper, path.join(libDir, 'recording-text-correction-chain.mjs'))
  fs.copyFileSync(sourceMethodSnapshots, path.join(libDir, 'bound-method-snapshots.mjs'))
  fs.copyFileSync(sourceMethodRoles, path.join(libDir, 'bound-method-roles.mjs'))
  fs.writeFileSync(path.join(podcastDir, 'card-format-system.md'), '# canonical card format\n')
  fs.writeFileSync(path.join(epDir, 'draft.md'), '錄音當時的稿\n')
  fs.writeFileSync(path.join(epDir, 'title-and-description.md'), '錄音當時的標題\n')
  fs.writeFileSync(path.join(epDir, 'rundown.md'), '錄音當時的流程\n')
  fs.writeFileSync(path.join(epDir, 'research.md'), '錄音當時的研究\n')
  fs.writeFileSync(path.join(epDir, 'audio.mp3'), 'fixture audio\n')
  fs.writeFileSync(path.join(cardDir, 'cards.html'), '<main>錄音當時版本</main>\n')
  fs.writeFileSync(path.join(cardDir, 'card-01.png'), 'old png bytes\n')
  fs.writeFileSync(path.join(otherCardDir, 'cards.html'), '<main>另一組錄音當時版本</main>\n')
  fs.writeFileSync(path.join(otherCardDir, 'card-01.png'), 'other old png bytes\n')
  fs.writeFileSync(path.join(epDir, 'review.md'), 'pending review fixture\n')
  fs.writeFileSync(path.join(epDir, 'review-v2.md'), 'pending revision review fixture\n')
  fs.writeFileSync(path.join(epDir, 'text-correction-review.md'), 'pending text correction review fixture\n')
  fs.writeFileSync(path.join(epDir, 'recording-corrections.md'), '# 錄音與事實差異\n\n- 錄音保留原話；current text 另列錄後修正。\n')
  fs.writeFileSync(path.join(epDir, 'authority-owner.json'), '{"authority":"owner","timing":"post_result"}\n')
  fs.writeFileSync(path.join(epDir, 'authority-computed.json'), '{"baseline":42.9,"effective":50}\n')
  fs.writeFileSync(path.join(epDir, 'transcript.srt'), '1\n00:00:01,000 --> 00:00:04,000\n節目當時口播\n')

  const tool = path.join(toolsDir, 'bind-recording.mjs')
  const run = (...args) => spawnSync(process.execPath, [tool, 'ep99', ...args], {
    cwd: podcastDir,
    encoding: 'utf8',
    env: { ...process.env, NODE_OPTIONS: '--jitless' },
    timeout: 30_000,
  })
  const all = (result) => `${result.stdout}${result.stderr}`
  const collectScopeTargets = (scope) => {
    const scopeDir = path.join(epDir, scope)
    const targets = []
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const abs = path.join(dir, entry.name)
        if (entry.isDirectory()) { walk(abs); continue }
        if (!/\.(?:png|jpe?g|webp|html?)$/i.test(entry.name)) continue
        targets.push({
          kind: /\.html?$/i.test(entry.name) ? 'card_html' : 'card_image',
          rel: path.relative(epDir, abs).split(path.sep).join('/'),
          sha256: crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex'),
          bytes: fs.statSync(abs).size,
        })
      }
    }
    walk(scopeDir)
    return targets
  }
  const prepareReviewEvidence = ({
    scope = 'event-cards',
    revision = 1,
    rel = revision === 1 ? 'review.md' : 'review-v2.md',
    reviewers = ['Codex', 'Claude'],
    anchors = [{ raw: '00:01-00:04', start_seconds: 1, end_seconds: 4 }],
  } = {}) => {
    const currentTargets = collectScopeTargets(scope)
    const manifestPath = path.join(epDir, 'cowork/method-snapshots/manifest.json')
    const boundCard = fs.existsSync(manifestPath)
      ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')).inputs.find(input => input.role === 'card_format_system') : null
    const canonicalRel = boundCard?.snapshot_path ?? 'card-format-system.md'
    const canonicalPath = path.join(podcastDir, canonicalRel)
    const transcriptPath = path.join(epDir, 'transcript.srt')
    const canonicalCardFormat = {
      rel: canonicalRel,
      sha256: crypto.createHash('sha256').update(fs.readFileSync(canonicalPath)).digest('hex'),
      bytes: fs.statSync(canonicalPath).size,
    }
    const transcript = {
      rel: 'transcript.srt',
      sha256: crypto.createHash('sha256').update(fs.readFileSync(transcriptPath)).digest('hex'),
      bytes: fs.statSync(transcriptPath).size,
      anchors,
    }
    const lines = [
      `ADAPTATION_SCOPE: ${scope}`,
      `ADAPTATION_REVISION: ${revision}`,
      `CURRENT_TARGETS_SHA256: ${recordingTargetSetSha256(currentTargets)}`,
      `CANONICAL_CARD_FORMAT_SHA256: ${canonicalCardFormat.sha256}`,
      `TRANSCRIPT_SHA256: ${transcript.sha256}`,
      `REVIEW_SUBJECT_SHA256: ${recordingAdaptationReviewSubjectSha256({
        scope,
        revision,
        currentTargets,
        canonicalCardFormat,
        transcript,
      })}`,
      'DECISION: PASS',
      ...reviewers.map((reviewer) => `REVIEWER: ${reviewer}`),
      'semantic adaptation reviewed',
    ]
    fs.writeFileSync(path.join(epDir, rel), `${lines.join('\n')}\n`)
  }
  const bind = () => {
    const result = run('--audio', 'audio.mp3')
    assert.equal(result.status, 0, all(result))
    return JSON.parse(fs.readFileSync(path.join(epDir, 'recording-binding.json'), 'utf8'))
  }
  const mutateCards = () => {
    fs.writeFileSync(path.join(cardDir, 'cards.html'), '<main>錄後載體轉譯版本</main>\n')
    fs.writeFileSync(path.join(cardDir, 'card-01.png'), 'adapted png bytes\n')
    prepareReviewEvidence()
  }
  const acceptArgs = [
    '--accept-card-adaptation', 'event-cards',
    '--reason', '錄後依圖卡載體重寫標題與論述，保留節目原始口播歷史',
    '--evidence', 'review.md',
    '--transcript', 'transcript.srt',
    '--transcript-anchor', '00:01-00:04',
    '--reviewer', 'Codex',
    '--reviewer', 'Claude',
  ]
  const reviseArgs = [
    '--revise-card-adaptation', 'event-cards',
    '--reason', '同一圖卡 scope 再依 current 載體與規範更新，保留前一筆 receipt',
    '--evidence', 'review-v2.md',
    '--transcript', 'transcript.srt',
    '--transcript-anchor', '00:01-00:04',
    '--reviewer', 'Codex',
    '--reviewer', 'Claude',
  ]
  const revise = () => {
    prepareReviewEvidence({ revision: 2, rel: 'review-v2.md' })
    return run(...reviseArgs)
  }
  const textCorrectionId = 'EP99-POST-RECORD-TEXT-01'
  const textCorrectionReason = '錄後更正公開口徑與驗收窗，保留原錄音與 baseline。'
  const textTargetRels = ['title-and-description.md', 'rundown.md', 'research.md']
  const receiptFor = (rel) => {
    const abs = path.join(epDir, rel)
    return {
      rel,
      sha256: crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex'),
      bytes: fs.statSync(abs).size,
    }
  }
  const textTargetFor = (rel) => ({ kind: 'text', ...receiptFor(rel) })
  const mutateTextTargets = () => {
    fs.writeFileSync(path.join(epDir, 'title-and-description.md'), '錄後正確標題，公開揭露事後改判。\n')
    fs.writeFileSync(path.join(epDir, 'rundown.md'), '錄後正確流程，同時釘死固定驗收窗。\n')
    fs.writeFileSync(path.join(epDir, 'research.md'), '錄後正確研究，保留 baseline 與 effective。\n')
  }
  const prepareTextCorrectionEvidence = ({ reviewers = ['Codex', 'Claude CLI'] } = {}) => {
    const binding = JSON.parse(fs.readFileSync(path.join(epDir, 'recording-binding.json'), 'utf8'))
    const oldTargets = binding.targets.filter((target) => textTargetRels.includes(target.rel))
    const currentTargets = textTargetRels.map(textTargetFor)
    const correctionNote = receiptFor('recording-corrections.md')
    const authorityArtifacts = ['authority-owner.json', 'authority-computed.json'].map(receiptFor)
    const transcriptBase = receiptFor('transcript.srt')
    const transcript = {
      ...transcriptBase,
      anchors: [{ raw: '00:01-00:04', start_seconds: 1, end_seconds: 4 }],
    }
    const lines = [
      `TEXT_CORRECTION_ID: ${textCorrectionId}`,
      'TEXT_CORRECTION_REVISION: 1',
      `OLD_TARGETS_SHA256: ${recordingTargetSetSha256(oldTargets)}`,
      `CURRENT_TARGETS_SHA256: ${recordingTargetSetSha256(currentTargets)}`,
      `CORRECTION_NOTE_SHA256: ${correctionNote.sha256}`,
      `AUTHORITY_ARTIFACTS_SHA256: ${recordingTextCorrectionAuthoritySetSha256(authorityArtifacts)}`,
      `TRANSCRIPT_SHA256: ${transcript.sha256}`,
      `REVIEW_SUBJECT_SHA256: ${recordingTextCorrectionReviewSubjectSha256({
        correctionId: textCorrectionId,
        revision: 1,
        claimMode: RECORDING_TEXT_CORRECTION_CLAIM_MODE,
        reason: textCorrectionReason,
        oldTargets,
        currentTargets,
        correctionNote,
        authorityArtifacts,
        transcript,
      })}`,
      'DECISION: PASS',
      ...reviewers.map((reviewer) => `REVIEWER: ${reviewer}`),
      'CROSS_REVIEW_SHA256: 1111111111111111111111111111111111111111111111111111111111111111',
      '只裁三份 current text 是否忠實揭露，不代簽整體 audience review。',
    ]
    fs.writeFileSync(path.join(epDir, 'text-correction-review.md'), `${lines.join('\n')}\n`)
  }
  const acceptTextArgs = [
    '--accept-text-correction', textCorrectionId,
    ...textTargetRels.flatMap((rel) => ['--target', rel]),
    '--reason', textCorrectionReason,
    '--correction-note', 'recording-corrections.md',
    '--authority', 'authority-owner.json',
    '--authority', 'authority-computed.json',
    '--evidence', 'text-correction-review.md',
    '--transcript', 'transcript.srt',
    '--transcript-anchor', '00:01-00:04',
    '--reviewer', 'Codex',
    '--reviewer', 'Claude CLI',
  ]
  return {
    podcastDir,
    epDir,
    cardDir,
    otherCardDir,
    run,
    all,
    bind,
    mutateCards,
    acceptArgs,
    reviseArgs,
    revise,
    prepareReviewEvidence,
    mutateTextTargets,
    prepareTextCorrectionEvidence,
    acceptTextArgs,
    textTargetRels,
    textCorrectionId,
    bindingPath: path.join(epDir, 'recording-binding.json'),
  }
}

test('bare card drift 沒有錄後轉譯 receipt 時仍 fail closed', (t) => {
  const fixture = makeFixture(t)
  fixture.bind()
  fixture.mutateCards()

  const result = fixture.run('--verify')
  assert.equal(result.status, 1, fixture.all(result))
  assert.match(fixture.all(result), /event-cards\/cards\.html.*內容改過|錄音後有.*漂走/s)
})

test('text correction CLI 必須具名至少一個漂移文字 target', (t) => {
  const fixture = makeFixture(t)
  fixture.bind()

  const result = fixture.run(
    '--accept-text-correction', 'EP99-POST-RECORD-TEXT-01',
    '--reason', '錄後更正文字口徑，保留原錄音與 baseline。',
  )
  assert.equal(result.status, 2, fixture.all(result))
  assert.match(fixture.all(result), /--accept-text-correction 至少需要一個 --target/)
})

test('合法錄後文字更正 append root receipt，保留原 targets/audio 並明說不是原音', (t) => {
  const fixture = makeFixture(t)
  const before = fixture.bind()
  fixture.mutateTextTargets()
  fixture.prepareTextCorrectionEvidence()

  const accepted = fixture.run(...fixture.acceptTextArgs)
  assert.equal(accepted.status, 0, fixture.all(accepted))
  assert.match(fixture.all(accepted), /TEXT CORRECTION RECORDED/)

  const after = JSON.parse(fs.readFileSync(fixture.bindingPath, 'utf8'))
  assert.deepEqual(after.targets, before.targets)
  assert.deepEqual(after.audio, before.audio)
  assert.equal(after.post_record_text_corrections.length, 1)
  assert.equal(after.post_record_text_corrections[0].correction_id, fixture.textCorrectionId)
  assert.equal(after.post_record_text_corrections[0].claim_mode, RECORDING_TEXT_CORRECTION_CLAIM_MODE)
  assert.deepEqual(
    after.post_record_text_corrections[0].current_targets.map((target) => target.rel).sort(),
    [...fixture.textTargetRels].sort(),
  )

  const verified = fixture.run('--verify')
  assert.equal(verified.status, 0, fixture.all(verified))
  assert.match(fixture.all(verified), /錄後文字更正 receipt 有效/)
  assert.match(fixture.all(verified), /current text 不代表音檔說過/)
  assert.doesNotMatch(fixture.all(verified), /錄音與當下的稿、卡完全綁定/)
})

test('text correction 只放行具名 current text；audio、draft 與控制 artifact 再漂移都 fail closed', async (t) => {
  const acceptedFixture = (t) => {
    const fixture = makeFixture(t)
    fixture.bind()
    fixture.mutateTextTargets()
    fixture.prepareTextCorrectionEvidence()
    const accepted = fixture.run(...fixture.acceptTextArgs)
    assert.equal(accepted.status, 0, fixture.all(accepted))
    return fixture
  }

  await t.test('draft 未列入 receipt', (t) => {
    const fixture = acceptedFixture(t)
    fs.appendFileSync(path.join(fixture.epDir, 'draft.md'), 'unlisted draft drift\n')
    const verified = fixture.run('--verify')
    assert.equal(verified.status, 1, fixture.all(verified))
    assert.match(fixture.all(verified), /draft\.md.*內容改過/s)
  })

  await t.test('audio', (t) => {
    const fixture = acceptedFixture(t)
    fs.appendFileSync(path.join(fixture.epDir, 'audio.mp3'), 'audio drift\n')
    const verified = fixture.run('--verify')
    assert.equal(verified.status, 1, fixture.all(verified))
    assert.match(fixture.all(verified), /音檔被換過/)
  })

  for (const [name, rel, expected] of [
    ['current text', 'title-and-description.md', /current text 又漂移/],
    ['correction note', 'recording-corrections.md', /correction note.*漂移/i],
    ['authority', 'authority-owner.json', /authority artifact.*漂移/i],
    ['review evidence', 'text-correction-review.md', /review evidence.*漂移/i],
    ['transcript', 'transcript.srt', /transcript.*漂移/i],
  ]) {
    await t.test(name, (t) => {
      const fixture = acceptedFixture(t)
      fs.appendFileSync(path.join(fixture.epDir, rel), `${name} drift\n`)
      const verified = fixture.run('--verify')
      assert.equal(verified.status, 1, fixture.all(verified))
      assert.match(fixture.all(verified), expected)
    })
  }
})

test('text correction root/head ledger 與安全路徑不得被竄改或繞過', async (t) => {
  await t.test('head anchor 竄改', (t) => {
    const fixture = makeFixture(t)
    fixture.bind()
    fixture.mutateTextTargets()
    fixture.prepareTextCorrectionEvidence()
    assert.equal(fixture.run(...fixture.acceptTextArgs).status, 0)
    const binding = JSON.parse(fs.readFileSync(fixture.bindingPath, 'utf8'))
    binding.post_record_text_correction_chain_heads[0].head_receipt_sha256 = '0'.repeat(64)
    fs.writeFileSync(fixture.bindingPath, `${JSON.stringify(binding, null, 2)}\n`)
    const verified = fixture.run('--verify')
    assert.equal(verified.status, 1, fixture.all(verified))
    assert.match(fixture.all(verified), /chain head anchor 不一致/)
  })

  await t.test('root ledger 被刪', (t) => {
    const fixture = makeFixture(t)
    fixture.bind()
    fixture.mutateTextTargets()
    fixture.prepareTextCorrectionEvidence()
    assert.equal(fixture.run(...fixture.acceptTextArgs).status, 0)
    const binding = JSON.parse(fs.readFileSync(fixture.bindingPath, 'utf8'))
    binding.post_record_text_correction_chain_roots = []
    fs.writeFileSync(fixture.bindingPath, `${JSON.stringify(binding, null, 2)}\n`)
    const verified = fixture.run('--verify')
    assert.equal(verified.status, 1, fixture.all(verified))
    assert.match(fixture.all(verified), /root ledger.*精確涵蓋|chain root anchor/i)
  })

  await t.test('correction note path escape', (t) => {
    const fixture = makeFixture(t)
    fixture.bind()
    fixture.mutateTextTargets()
    fixture.prepareTextCorrectionEvidence()
    const args = [...fixture.acceptTextArgs]
    args[args.indexOf('--correction-note') + 1] = '../outside.md'
    const accepted = fixture.run(...args)
    assert.equal(accepted.status, 1, fixture.all(accepted))
    assert.match(fixture.all(accepted), /correction note path escape/)
  })

  await t.test('transcript hardlink', (t) => {
    const fixture = makeFixture(t)
    fixture.bind()
    fixture.mutateTextTargets()
    fixture.prepareTextCorrectionEvidence()
    fs.linkSync(path.join(fixture.epDir, 'transcript.srt'), path.join(fixture.epDir, 'transcript-hardlink.srt'))
    const args = [...fixture.acceptTextArgs]
    args[args.indexOf('--transcript') + 1] = 'transcript-hardlink.srt'
    const accepted = fixture.run(...args)
    assert.equal(accepted.status, 1, fixture.all(accepted))
    assert.match(fixture.all(accepted), /transcript 不得是 hardlink/)
  })
})

test('text correction 先封存後，card adaptation 仍可獨立 append 並共存', (t) => {
  const fixture = makeFixture(t)
  fixture.bind()
  fixture.mutateTextTargets()
  fixture.prepareTextCorrectionEvidence()
  assert.equal(fixture.run(...fixture.acceptTextArgs).status, 0)
  fixture.mutateCards()

  const accepted = fixture.run(...fixture.acceptArgs)
  assert.equal(accepted.status, 0, fixture.all(accepted))
  const verified = fixture.run('--verify')
  assert.equal(verified.status, 0, fixture.all(verified))
  assert.match(fixture.all(verified), /錄後文字更正 receipt 有效/)
  assert.match(fixture.all(verified), /錄後圖卡載體轉譯 receipt 有效/)
})

test('text 與多個 card scope 同時首次漂移不死結，且未封存 scope 始終讓 verify 維持紅燈', (t) => {
  const fixture = makeFixture(t)
  const before = fixture.bind()
  fixture.mutateTextTargets()
  fixture.mutateCards()
  fs.writeFileSync(path.join(fixture.otherCardDir, 'cards.html'), '<main>另一組錄後轉譯</main>\n')
  fs.writeFileSync(path.join(fixture.otherCardDir, 'card-01.png'), 'other adapted png bytes\n')
  fixture.prepareTextCorrectionEvidence()

  const acceptedText = fixture.run(...fixture.acceptTextArgs)
  assert.equal(acceptedText.status, 0, fixture.all(acceptedText))
  assert.match(fixture.all(acceptedText), /BLOCKED REMAINDER: 另有 4 個 card targets/)
  let binding = JSON.parse(fs.readFileSync(fixture.bindingPath, 'utf8'))
  assert.deepEqual(binding.targets, before.targets)
  assert.deepEqual(binding.audio, before.audio)
  assert.deepEqual(binding.post_record_adaptations ?? [], [])

  let verified = fixture.run('--verify')
  assert.equal(verified.status, 1, fixture.all(verified))
  assert.match(fixture.all(verified), /event-cards\/cards\.html.*內容改過|錄音後有.*漂走/s)

  const firstCards = fixture.run(...fixture.acceptArgs)
  assert.equal(firstCards.status, 0, fixture.all(firstCards))
  assert.match(fixture.all(firstCards), /BLOCKED REMAINDER/)
  verified = fixture.run('--verify')
  assert.equal(verified.status, 1, fixture.all(verified))
  assert.match(fixture.all(verified), /weekly-cards\/cards\.html.*內容改過|錄音後有.*漂走/s)

  fixture.prepareReviewEvidence({ scope: 'weekly-cards', revision: 1, rel: 'review-weekly.md' })
  const secondArgs = [...fixture.acceptArgs]
  secondArgs[secondArgs.indexOf('--accept-card-adaptation') + 1] = 'weekly-cards'
  secondArgs[secondArgs.indexOf('--evidence') + 1] = 'review-weekly.md'
  const secondCards = fixture.run(...secondArgs)
  assert.equal(secondCards.status, 0, fixture.all(secondCards))

  verified = fixture.run('--verify')
  assert.equal(verified.status, 0, fixture.all(verified))
  assert.match(fixture.all(verified), /錄後文字更正 receipt 有效/)
  assert.match(fixture.all(verified), /2 組錄後圖卡載體轉譯 receipt 有效/)
})

test('text acceptance 雖允許尚未封存的 card drift，仍不得吞掉未具名 draft drift', (t) => {
  const fixture = makeFixture(t)
  fixture.bind()
  fixture.mutateTextTargets()
  fixture.mutateCards()
  fixture.prepareTextCorrectionEvidence()
  fs.appendFileSync(path.join(fixture.epDir, 'draft.md'), '未具名 draft drift\n')

  const accepted = fixture.run(...fixture.acceptTextArgs)
  assert.equal(accepted.status, 1, fixture.all(accepted))
  assert.match(fixture.all(accepted), /draft\.md.*內容改過/s)
  const binding = JSON.parse(fs.readFileSync(fixture.bindingPath, 'utf8'))
  assert.deepEqual(binding.post_record_text_corrections ?? [], [])
})

test('合法錄後圖卡轉譯 append receipt、保留原 targets，verify 明說不是逐字一致', (t) => {
  const fixture = makeFixture(t)
  const before = fixture.bind()
  fixture.mutateCards()

  const accepted = fixture.run(...fixture.acceptArgs)
  assert.equal(accepted.status, 0, fixture.all(accepted))
  assert.match(fixture.all(accepted), /ADAPTATION RECORDED/)

  const after = JSON.parse(fs.readFileSync(fixture.bindingPath, 'utf8'))
  assert.deepEqual(after.targets, before.targets)
  assert.equal(after.post_record_adaptations.length, 1)
  assert.equal(after.post_record_adaptations[0].scope, 'event-cards')
  assert.equal(after.post_record_adaptations[0].claim_mode, 'semantic_adaptation_not_verbatim')
  assert.deepEqual(after.post_record_adaptations[0].reviewers, ['Codex', 'Claude'])
  assert.equal(after.post_record_adaptations[0].old_targets.length, 2)
  assert.equal(after.post_record_adaptations[0].current_targets.length, 2)

  const verified = fixture.run('--verify')
  assert.equal(verified.status, 0, fixture.all(verified))
  assert.match(fixture.all(verified), /錄後圖卡載體轉譯/)
  assert.match(fixture.all(verified), /不代表音檔與卡逐字一致/)
  assert.doesNotMatch(fixture.all(verified), /稿、卡完全綁定|稿與卡全部與錄音當下一致/)
})

test('EP58+ 圖卡轉譯綁當集方法快照；root 格式更新不使舊集重做，快照損壞仍判紅', t => {
  const fixture = makeFixture(t)
  fixture.bind()
  const methodPath = path.join(fixture.podcastDir, 'card-format-system.md')
  const bytes = fs.readFileSync(methodPath)
  const methodSha = crypto.createHash('sha256').update(bytes).digest('hex')
  fs.mkdirSync(path.join(fixture.epDir, 'cowork'), { recursive: true })
  const briefPath = path.join(fixture.epDir, 'cowork/brief.research.json')
  fs.writeFileSync(briefPath, JSON.stringify({ episode: 'ep99', phase: 'research', required_inputs: [{
    role: 'card_format_system', path: 'card-format-system.md', sha256: methodSha,
    bytes: bytes.length, producer_lane: 'none',
  }] }))
  const briefSha = crypto.createHash('sha256').update(fs.readFileSync(briefPath)).digest('hex')
  freezeBoundMethods({ podcastDir: fixture.podcastDir, episode: 'ep99', briefSha256: briefSha })
  fs.writeFileSync(path.join(fixture.epDir, 'cowork/source-freeze.json'), JSON.stringify({
    schema_version: 'podcast-source-freeze/v1', episode: 'ep99', brief_research_sha256: briefSha,
  }))
  fs.writeFileSync(methodPath, '# next episode rules\n')
  fixture.mutateCards()
  const accepted = fixture.run(...fixture.acceptArgs)
  assert.equal(accepted.status, 0, fixture.all(accepted))
  const binding = JSON.parse(fs.readFileSync(fixture.bindingPath, 'utf8'))
  const snapshotPath = `ep99/cowork/method-snapshots/${methodSha}.bin`
  assert.equal(binding.post_record_adaptations[0].canonical_card_format.rel, snapshotPath)
  assert.equal(fixture.run('--verify').status, 0)
  fs.writeFileSync(path.join(fixture.podcastDir, snapshotPath), 'tampered\n')
  const blocked = fixture.run('--verify')
  assert.notEqual(blocked.status, 0)
  assert.match(fixture.all(blocked), /METHOD_SNAPSHOT_CORRUPT/u)
})

test('same-scope revision append 新 receipt 並 hash-link 前一筆，原 targets 與舊 receipt 不改', (t) => {
  const fixture = makeFixture(t)
  const baseline = fixture.bind()
  fixture.mutateCards()
  assert.equal(fixture.run(...fixture.acceptArgs).status, 0)
  const afterRoot = JSON.parse(fs.readFileSync(fixture.bindingPath, 'utf8'))
  const rootReceipt = structuredClone(afterRoot.post_record_adaptations[0])

  fs.writeFileSync(path.join(fixture.cardDir, 'cards.html'), '<main>第二次錄後載體轉譯版本</main>\n')
  fs.writeFileSync(path.join(fixture.cardDir, 'card-01.png'), 'second adapted png bytes\n')
  const revised = fixture.revise()
  assert.equal(revised.status, 0, fixture.all(revised))
  assert.match(fixture.all(revised), /ADAPTATION REVISION RECORDED.*revision 2/s)

  const after = JSON.parse(fs.readFileSync(fixture.bindingPath, 'utf8'))
  assert.deepEqual(after.targets, baseline.targets)
  assert.equal(after.post_record_adaptations.length, 2)
  assert.deepEqual(after.post_record_adaptations[0], rootReceipt)
  assert.equal(after.post_record_adaptations[1].scope, 'event-cards')
  assert.equal(after.post_record_adaptations[1].revision, 2)
  assert.equal(after.post_record_adaptations[1].supersedes_receipt_sha256, receiptSha256(rootReceipt))

  const verified = fixture.run('--verify')
  assert.equal(verified.status, 0, fixture.all(verified))
  assert.match(fixture.all(verified), /event-cards.*revision 2/s)
})

test('same-scope revision 可只刷新 canonical policy receipt，不必假造 card drift', (t) => {
  const fixture = makeFixture(t)
  fixture.bind()
  fixture.mutateCards()
  assert.equal(fixture.run(...fixture.acceptArgs).status, 0)
  fs.appendFileSync(path.join(fixture.podcastDir, 'card-format-system.md'), 'policy revision\n')

  const revised = fixture.revise()
  assert.equal(revised.status, 0, fixture.all(revised))
  const binding = JSON.parse(fs.readFileSync(fixture.bindingPath, 'utf8'))
  assert.equal(binding.post_record_adaptations[1].revision, 2)
  assert.deepEqual(
    binding.post_record_adaptations[1].current_targets,
    binding.post_record_adaptations[0].current_targets,
  )
  assert.notDeepEqual(
    binding.post_record_adaptations[1].canonical_card_format,
    binding.post_record_adaptations[0].canonical_card_format,
  )
  assert.equal(fixture.run('--verify').status, 0)
})

test('revision chain 對 duplicate 無 revision、斷鏈、舊 entry 竄改、latest 漂移 fail closed', async (t) => {
  const makeRevision = (fixture) => {
    fixture.bind()
    fixture.mutateCards()
    assert.equal(fixture.run(...fixture.acceptArgs).status, 0)
    fs.writeFileSync(path.join(fixture.cardDir, 'cards.html'), '<main>第二次轉譯</main>\n')
    assert.equal(fixture.revise().status, 0)
  }

  await t.test('duplicate 無 revision', (t) => {
    const fixture = makeFixture(t)
    fixture.bind()
    fixture.mutateCards()
    assert.equal(fixture.run(...fixture.acceptArgs).status, 0)
    const binding = JSON.parse(fs.readFileSync(fixture.bindingPath, 'utf8'))
    binding.post_record_adaptations.push(structuredClone(binding.post_record_adaptations[0]))
    fs.writeFileSync(fixture.bindingPath, `${JSON.stringify(binding, null, 2)}\n`)
    const verified = fixture.run('--verify')
    assert.equal(verified.status, 1, fixture.all(verified))
    assert.match(fixture.all(verified), /duplicate scope.*revision|same-scope.*revision|revision chain/i)
  })

  await t.test('斷鏈', (t) => {
    const fixture = makeFixture(t)
    makeRevision(fixture)
    const binding = JSON.parse(fs.readFileSync(fixture.bindingPath, 'utf8'))
    binding.post_record_adaptations[1].supersedes_receipt_sha256 = '0'.repeat(64)
    fs.writeFileSync(fixture.bindingPath, `${JSON.stringify(binding, null, 2)}\n`)
    const verified = fixture.run('--verify')
    assert.equal(verified.status, 1, fixture.all(verified))
    assert.match(fixture.all(verified), /supersedes_receipt_sha256.*不一致|revision chain.*斷裂/i)
  })

  await t.test('舊 entry 竄改', (t) => {
    const fixture = makeFixture(t)
    makeRevision(fixture)
    const binding = JSON.parse(fs.readFileSync(fixture.bindingPath, 'utf8'))
    binding.post_record_adaptations[0].reason += ' tampered'
    fs.writeFileSync(fixture.bindingPath, `${JSON.stringify(binding, null, 2)}\n`)
    const verified = fixture.run('--verify')
    assert.equal(verified.status, 1, fixture.all(verified))
    assert.match(fixture.all(verified), /supersedes_receipt_sha256.*不一致|revision chain.*斷裂/i)
  })

  await t.test('latest entry 竄改，chain head anchor 必須擋住', (t) => {
    const fixture = makeFixture(t)
    makeRevision(fixture)
    const binding = JSON.parse(fs.readFileSync(fixture.bindingPath, 'utf8'))
    binding.post_record_adaptations[1].reason += ' tampered latest receipt'
    fs.writeFileSync(fixture.bindingPath, `${JSON.stringify(binding, null, 2)}\n`)
    const verified = fixture.run('--verify')
    assert.equal(verified.status, 1, fixture.all(verified))
    assert.match(fixture.all(verified), /chain head|head.*anchor|head ledger/i)
  })

  await t.test('歷史 entry 的 review evidence 漂移', (t) => {
    const fixture = makeFixture(t)
    makeRevision(fixture)
    fs.appendFileSync(path.join(fixture.epDir, 'review.md'), 'historical evidence tampered\n')
    const verified = fixture.run('--verify')
    assert.equal(verified.status, 1, fixture.all(verified))
    assert.match(fixture.all(verified), /review evidence.*漂移/i)
  })

  await t.test('latest current card 漂移', (t) => {
    const fixture = makeFixture(t)
    makeRevision(fixture)
    fs.appendFileSync(path.join(fixture.cardDir, 'cards.html'), '<!-- latest drift -->\n')
    const verified = fixture.run('--verify')
    assert.equal(verified.status, 1, fixture.all(verified))
    assert.match(fixture.all(verified), /current card.*漂移|轉譯後又漂移/i)
  })

  await t.test('latest canonical 漂移', (t) => {
    const fixture = makeFixture(t)
    makeRevision(fixture)
    fs.appendFileSync(path.join(fixture.podcastDir, 'card-format-system.md'), 'latest policy drift\n')
    const verified = fixture.run('--verify')
    assert.equal(verified.status, 1, fixture.all(verified))
    assert.match(fixture.all(verified), /canonical card format.*漂移/i)
  })

  await t.test('刪除 r1 並把 r2 偽裝 root 仍由 root ledger 擋住', (t) => {
    const fixture = makeFixture(t)
    makeRevision(fixture)
    const binding = JSON.parse(fs.readFileSync(fixture.bindingPath, 'utf8'))
    const fakeRoot = structuredClone(binding.post_record_adaptations[1])
    delete fakeRoot.revision
    delete fakeRoot.supersedes_receipt_sha256
    fixture.prepareReviewEvidence({ revision: 1, rel: 'review-fake-root.md' })
    const fakeReviewPath = path.join(fixture.epDir, 'review-fake-root.md')
    fakeRoot.review_evidence = {
      rel: 'review-fake-root.md',
      sha256: crypto.createHash('sha256').update(fs.readFileSync(fakeReviewPath)).digest('hex'),
      bytes: fs.statSync(fakeReviewPath).size,
    }
    binding.post_record_adaptations = [fakeRoot]
    fs.writeFileSync(fixture.bindingPath, `${JSON.stringify(binding, null, 2)}\n`)
    const verified = fixture.run('--verify')
    assert.equal(verified.status, 1, fixture.all(verified))
    assert.match(fixture.all(verified), /chain root|root.*anchor|root ledger/i)
  })

  await t.test('r1 尚無 successor 時竄改，revision CLI 不得把竄改後 root 合法化', (t) => {
    const fixture = makeFixture(t)
    fixture.bind()
    fixture.mutateCards()
    assert.equal(fixture.run(...fixture.acceptArgs).status, 0)
    const binding = JSON.parse(fs.readFileSync(fixture.bindingPath, 'utf8'))
    binding.post_record_adaptations[0].reason += ' tampered before revision'
    fs.writeFileSync(fixture.bindingPath, `${JSON.stringify(binding, null, 2)}\n`)
    fs.writeFileSync(path.join(fixture.cardDir, 'cards.html'), '<main>第二次轉譯</main>\n')
    fixture.prepareReviewEvidence({ revision: 2, rel: 'review-v2.md' })
    const revised = fixture.run(...fixture.reviseArgs)
    assert.equal(revised.status, 1, fixture.all(revised))
    assert.match(fixture.all(revised), /chain root|root.*anchor|root ledger/i)
  })

  await t.test('刪 root ledger 再竄改 r1，不得被 revision CLI 默認成 legacy migration', (t) => {
    const fixture = makeFixture(t)
    fixture.bind()
    fixture.mutateCards()
    assert.equal(fixture.run(...fixture.acceptArgs).status, 0)
    const binding = JSON.parse(fs.readFileSync(fixture.bindingPath, 'utf8'))
    delete binding.post_record_adaptation_chain_roots
    binding.post_record_adaptations[0].reason += ' tampered after deleting root ledger'
    fs.writeFileSync(fixture.bindingPath, `${JSON.stringify(binding, null, 2)}\n`)
    fs.writeFileSync(path.join(fixture.cardDir, 'cards.html'), '<main>第二次轉譯</main>\n')
    fixture.prepareReviewEvidence({ revision: 2, rel: 'review-v2.md' })
    const revised = fixture.run(...fixture.reviseArgs)
    assert.equal(revised.status, 1, fixture.all(revised))
    assert.match(fixture.all(revised), /legacy migration|root ledger|chain schema/i)
  })

  await t.test('真正 legacy root 只能用顯式 migration flag 建 root/head anchors', (t) => {
    const fixture = makeFixture(t)
    fixture.bind()
    fixture.mutateCards()
    assert.equal(fixture.run(...fixture.acceptArgs).status, 0)
    const binding = JSON.parse(fs.readFileSync(fixture.bindingPath, 'utf8'))
    delete binding.post_record_adaptation_chain_schema
    delete binding.post_record_adaptation_chain_roots
    delete binding.post_record_adaptation_chain_heads
    fs.writeFileSync(fixture.bindingPath, `${JSON.stringify(binding, null, 2)}\n`)
    fs.writeFileSync(path.join(fixture.cardDir, 'cards.html'), '<main>legacy 後第二次轉譯</main>\n')
    fixture.prepareReviewEvidence({ revision: 2, rel: 'review-v2.md' })

    const withoutMigration = fixture.run(...fixture.reviseArgs)
    assert.equal(withoutMigration.status, 1, fixture.all(withoutMigration))
    assert.match(fixture.all(withoutMigration), /legacy migration|migrate-legacy-adaptation-ledger/i)

    const migrated = fixture.run(...fixture.reviseArgs, '--migrate-legacy-adaptation-ledger')
    assert.equal(migrated.status, 0, fixture.all(migrated))
    const after = JSON.parse(fs.readFileSync(fixture.bindingPath, 'utf8'))
    assert.equal(after.post_record_adaptation_chain_schema, 'recording-card-adaptation-chain/v1')
    assert.equal(after.post_record_adaptation_chain_roots.length, 1)
    assert.equal(after.post_record_adaptation_chain_heads.length, 1)
    assert.equal(fixture.run('--verify').status, 0)
  })

  await t.test('r3 不得循環重用 r1 evidence path 或複製相同內容到新 path', async (t) => {
    for (const copyToNewPath of [false, true]) {
      await t.test(copyToNewPath ? '相同 SHA 新 path' : '舊 path', (t) => {
        const fixture = makeFixture(t)
        makeRevision(fixture)
        fs.writeFileSync(path.join(fixture.cardDir, 'cards.html'), '<main>第三次轉譯</main>\n')
        const args = [...fixture.reviseArgs]
        if (copyToNewPath) {
          fs.copyFileSync(path.join(fixture.epDir, 'review.md'), path.join(fixture.epDir, 'review-v3-copy.md'))
          args[args.indexOf('--evidence') + 1] = 'review-v3-copy.md'
        } else {
          args[args.indexOf('--evidence') + 1] = 'review.md'
        }
        const revised = fixture.run(...args)
        assert.equal(revised.status, 1, fixture.all(revised))
        assert.match(fixture.all(revised), /整條 chain.*唯一 path.*SHA|不得循環重用/i)
      })
    }
  })
})

test('兩個 scope 的 canonical policy refresh 可逐筆 append revision，過渡期 verify 保持紅', (t) => {
  const fixture = makeFixture(t)
  fixture.bind()
  fixture.mutateCards()
  fs.writeFileSync(path.join(fixture.otherCardDir, 'cards.html'), '<main>另一組錄後轉譯</main>\n')
  fs.writeFileSync(path.join(fixture.otherCardDir, 'card-01.png'), 'other adapted png bytes\n')
  assert.equal(fixture.run(...fixture.acceptArgs).status, 0)
  fixture.prepareReviewEvidence({ scope: 'weekly-cards', revision: 1, rel: 'review-weekly.md' })
  const acceptSecond = [...fixture.acceptArgs]
  acceptSecond[acceptSecond.indexOf('--accept-card-adaptation') + 1] = 'weekly-cards'
  acceptSecond[acceptSecond.indexOf('--evidence') + 1] = 'review-weekly.md'
  assert.equal(fixture.run(...acceptSecond).status, 0)

  // 模擬目前 EP48：兩筆舊版 root receipts 已存在，但尚未有 chain schema/root/head ledgers。
  const legacyBinding = JSON.parse(fs.readFileSync(fixture.bindingPath, 'utf8'))
  delete legacyBinding.post_record_adaptation_chain_schema
  delete legacyBinding.post_record_adaptation_chain_roots
  delete legacyBinding.post_record_adaptation_chain_heads
  fs.writeFileSync(fixture.bindingPath, `${JSON.stringify(legacyBinding, null, 2)}\n`)

  fs.appendFileSync(path.join(fixture.podcastDir, 'card-format-system.md'), 'shared policy refresh\n')
  fixture.prepareReviewEvidence({ revision: 2, rel: 'review-v2.md' })
  const firstRevision = fixture.run(...fixture.reviseArgs, '--migrate-legacy-adaptation-ledger')
  assert.equal(firstRevision.status, 0, fixture.all(firstRevision))
  assert.match(fixture.all(firstRevision), /BLOCKED REMAINDER/)
  const afterMigration = JSON.parse(fs.readFileSync(fixture.bindingPath, 'utf8'))
  assert.equal(afterMigration.post_record_adaptation_chain_roots.length, 2)
  assert.equal(afterMigration.post_record_adaptation_chain_heads.length, 2)
  assert.equal(fixture.run('--verify').status, 1)

  const secondRevisionArgs = [...fixture.reviseArgs]
  secondRevisionArgs[secondRevisionArgs.indexOf('--revise-card-adaptation') + 1] = 'weekly-cards'
  fixture.prepareReviewEvidence({ scope: 'weekly-cards', revision: 2, rel: 'review-weekly-v2.md' })
  secondRevisionArgs[secondRevisionArgs.indexOf('--evidence') + 1] = 'review-weekly-v2.md'
  const secondRevision = fixture.run(...secondRevisionArgs)
  assert.equal(secondRevision.status, 0, fixture.all(secondRevision))
  const binding = JSON.parse(fs.readFileSync(fixture.bindingPath, 'utf8'))
  assert.deepEqual(
    binding.post_record_adaptations.map((entry) => [entry.scope, entry.revision ?? 1]),
    [['event-cards', 1], ['weekly-cards', 1], ['event-cards', 2], ['weekly-cards', 2]],
  )
  assert.equal(fixture.run('--verify').status, 0)
})

test('多個 card scope 可逐一 append；未收據 scope 在過渡期間仍讓 verify 紅', (t) => {
  const fixture = makeFixture(t)
  const before = fixture.bind()
  fixture.mutateCards()
  fs.writeFileSync(path.join(fixture.otherCardDir, 'cards.html'), '<main>另一組錄後轉譯</main>\n')
  fs.writeFileSync(path.join(fixture.otherCardDir, 'card-01.png'), 'other adapted png bytes\n')

  const first = fixture.run(...fixture.acceptArgs)
  assert.equal(first.status, 0, fixture.all(first))
  assert.match(fixture.all(first), /BLOCKED REMAINDER/)
  let verified = fixture.run('--verify')
  assert.equal(verified.status, 1, fixture.all(verified))
  assert.match(fixture.all(verified), /weekly-cards/)

  const secondArgs = [...fixture.acceptArgs]
  fixture.prepareReviewEvidence({ scope: 'weekly-cards', revision: 1, rel: 'review-weekly.md' })
  secondArgs[secondArgs.indexOf('--accept-card-adaptation') + 1] = 'weekly-cards'
  secondArgs[secondArgs.indexOf('--evidence') + 1] = 'review-weekly.md'
  const second = fixture.run(...secondArgs)
  assert.equal(second.status, 0, fixture.all(second))
  const after = JSON.parse(fs.readFileSync(fixture.bindingPath, 'utf8'))
  assert.deepEqual(after.targets, before.targets)
  assert.deepEqual(after.post_record_adaptations.map((entry) => entry.scope), ['event-cards', 'weekly-cards'])

  verified = fixture.run('--verify')
  assert.equal(verified.status, 0, fixture.all(verified))
  assert.match(fixture.all(verified), /2 組錄後圖卡載體轉譯 receipt 有效/)
})

test('adaptation 只放行精確卡片範圍，四份文字與 audio 漂移仍紅', async (t) => {
  for (const rel of ['draft.md', 'title-and-description.md', 'rundown.md', 'research.md']) {
    await t.test(`${rel} 漂移`, (t) => {
      const fixture = makeFixture(t)
      fixture.bind()
      fixture.mutateCards()
      assert.equal(fixture.run(...fixture.acceptArgs).status, 0)
      fs.appendFileSync(path.join(fixture.epDir, rel), '錄後偷改文字\n')

      const verified = fixture.run('--verify')
      assert.equal(verified.status, 1, fixture.all(verified))
      assert.match(fixture.all(verified), new RegExp(`${rel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}.*內容改過`, 's'))
    })
  }

  await t.test('audio 漂移', (t) => {
    const fixture = makeFixture(t)
    fixture.bind()
    fixture.mutateCards()
    assert.equal(fixture.run(...fixture.acceptArgs).status, 0)
    fs.appendFileSync(path.join(fixture.epDir, 'audio.mp3'), 'replaced audio\n')
    const verified = fixture.run('--verify')
    assert.equal(verified.status, 1, fixture.all(verified))
    assert.match(fixture.all(verified), /音檔被換過/)
  })
})

test('review evidence、transcript、current card、canonical 任一再漂移都紅', async (t) => {
  await t.test('review evidence 漂移', (t) => {
    const fixture = makeFixture(t)
    fixture.bind()
    fixture.mutateCards()
    assert.equal(fixture.run(...fixture.acceptArgs).status, 0)
    fs.appendFileSync(path.join(fixture.epDir, 'review.md'), 'tampered\n')
    const verified = fixture.run('--verify')
    assert.equal(verified.status, 1, fixture.all(verified))
    assert.match(fixture.all(verified), /review evidence.*漂移|review\.md.*漂移/i)
  })

  await t.test('current card 再漂移', (t) => {
    const fixture = makeFixture(t)
    fixture.bind()
    fixture.mutateCards()
    assert.equal(fixture.run(...fixture.acceptArgs).status, 0)
    fs.appendFileSync(path.join(fixture.cardDir, 'cards.html'), '<!-- drift -->\n')
    const verified = fixture.run('--verify')
    assert.equal(verified.status, 1, fixture.all(verified))
    assert.match(fixture.all(verified), /current card.*漂移|轉譯後又漂移/i)
  })

  await t.test('transcript 漂移', (t) => {
    const fixture = makeFixture(t)
    fixture.bind()
    fixture.mutateCards()
    assert.equal(fixture.run(...fixture.acceptArgs).status, 0)
    fs.appendFileSync(path.join(fixture.epDir, 'transcript.srt'), 'tampered transcript\n')
    const verified = fixture.run('--verify')
    assert.equal(verified.status, 1, fixture.all(verified))
    assert.match(fixture.all(verified), /transcript.*漂移/i)
  })

  await t.test('canonical card format 漂移', (t) => {
    const fixture = makeFixture(t)
    fixture.bind()
    fixture.mutateCards()
    assert.equal(fixture.run(...fixture.acceptArgs).status, 0)
    fs.appendFileSync(path.join(fixture.podcastDir, 'card-format-system.md'), 'canonical drift\n')
    const verified = fixture.run('--verify')
    assert.equal(verified.status, 1, fixture.all(verified))
    assert.match(fixture.all(verified), /canonical card format.*漂移|card-format-system\.md.*漂移/i)
  })
})

test('adaptation path escape、symlink、duplicate scope 全部 fail closed', async (t) => {
  await t.test('evidence path escape', (t) => {
    const fixture = makeFixture(t)
    fixture.bind()
    fixture.mutateCards()
    const args = [...fixture.acceptArgs]
    args[args.indexOf('--evidence') + 1] = '../card-format-system.md'
    const result = fixture.run(...args)
    assert.notEqual(result.status, 0, fixture.all(result))
    assert.match(fixture.all(result), /path escape|episode 範圍外/i)
  })

  await t.test('scope path escape', (t) => {
    const fixture = makeFixture(t)
    fixture.bind()
    fixture.mutateCards()
    const args = [...fixture.acceptArgs]
    args[args.indexOf('--accept-card-adaptation') + 1] = '../event-cards'
    const result = fixture.run(...args)
    assert.notEqual(result.status, 0, fixture.all(result))
    assert.match(fixture.all(result), /scope path escape|episode 範圍外/i)
  })

  await t.test('evidence symlink', (t) => {
    const fixture = makeFixture(t)
    fixture.bind()
    fixture.mutateCards()
    fs.symlinkSync(path.join(fixture.epDir, 'review.md'), path.join(fixture.epDir, 'review-link.md'))
    const args = [...fixture.acceptArgs]
    args[args.indexOf('--evidence') + 1] = 'review-link.md'
    const result = fixture.run(...args)
    assert.notEqual(result.status, 0, fixture.all(result))
    assert.match(fixture.all(result), /symlink/i)
  })

  await t.test('scope symlink', (t) => {
    const fixture = makeFixture(t)
    fixture.bind()
    fixture.mutateCards()
    fs.symlinkSync(path.join(fixture.epDir, 'event-cards'), path.join(fixture.epDir, 'event-cards-link'))
    const args = [...fixture.acceptArgs]
    args[args.indexOf('--accept-card-adaptation') + 1] = 'event-cards-link'
    const result = fixture.run(...args)
    assert.notEqual(result.status, 0, fixture.all(result))
    assert.match(fixture.all(result), /symlink/i)
  })

  await t.test('card target symlink', (t) => {
    const fixture = makeFixture(t)
    fixture.bind()
    const html = fs.readFileSync(path.join(fixture.cardDir, 'cards.html'))
    fs.writeFileSync(path.join(fixture.epDir, 'outside-card.html'), html)
    fs.unlinkSync(path.join(fixture.cardDir, 'cards.html'))
    fs.symlinkSync(path.join(fixture.epDir, 'outside-card.html'), path.join(fixture.cardDir, 'cards.html'))
    const result = fixture.run('--verify')
    assert.notEqual(result.status, 0, fixture.all(result))
    assert.match(fixture.all(result), /card target.*symlink/i)
  })

  await t.test('duplicate scope', (t) => {
    const fixture = makeFixture(t)
    fixture.bind()
    fixture.mutateCards()
    assert.equal(fixture.run(...fixture.acceptArgs).status, 0)
    const result = fixture.run(...fixture.acceptArgs)
    assert.notEqual(result.status, 0, fixture.all(result))
    assert.match(fixture.all(result), /duplicate scope|已存在.*scope/i)
  })
})

test('adaptation 需要兩名不同 reviewer，且不得用 --by 冒填主持人', (t) => {
  const fixture = makeFixture(t)
  fixture.bind()
  fixture.mutateCards()
  const oneReviewer = fixture.acceptArgs.slice(0, -2)
  let result = fixture.run(...oneReviewer)
  assert.notEqual(result.status, 0, fixture.all(result))
  assert.match(fixture.all(result), /至少.*兩名.*reviewer/i)

  result = fixture.run(...fixture.acceptArgs, '--by', '主持人')
  assert.notEqual(result.status, 0, fixture.all(result))
  assert.match(fixture.all(result), /不得.*--by|--by.*主持人/i)
})

test('review evidence subject markers 必須綁 current targets、canonical、transcript 與 revision', (t) => {
  const fixture = makeFixture(t)
  fixture.bind()
  fixture.mutateCards()
  fs.appendFileSync(path.join(fixture.cardDir, 'cards.html'), '<!-- changed after review -->\n')
  const result = fixture.run(...fixture.acceptArgs)
  assert.equal(result.status, 1, fixture.all(result))
  assert.match(fixture.all(result), /CURRENT_TARGETS_SHA256/)
})

test('review subject 也綁 transcript anchors，不能把仍相交的範圍事後換掉', (t) => {
  const fixture = makeFixture(t)
  fixture.bind()
  fixture.mutateCards()
  assert.equal(fixture.run(...fixture.acceptArgs).status, 0)

  const binding = JSON.parse(fs.readFileSync(fixture.bindingPath, 'utf8'))
  binding.post_record_adaptations[0].transcript.anchors[0] = {
    raw: '00:02-00:04',
    start_seconds: 2,
    end_seconds: 4,
  }
  fs.writeFileSync(fixture.bindingPath, `${JSON.stringify(binding, null, 2)}\n`)

  const verified = fixture.run('--verify')
  assert.equal(verified.status, 1, fixture.all(verified))
  assert.match(fixture.all(verified), /REVIEW_SUBJECT_SHA256/)
})

test('recording card universe 收 .htm，adaptation scope 外新增卡仍 fail closed', async (t) => {
  await t.test('.htm 在原始 binding 與 verify 都受約束', (t) => {
    const fixture = makeFixture(t)
    const htmPath = path.join(fixture.cardDir, 'legacy-card.htm')
    fs.writeFileSync(htmPath, '<main>bound htm</main>\n')
    const binding = fixture.bind()
    assert.equal(binding.targets.some((target) => target.rel === 'event-cards/legacy-card.htm'), true)
    fs.appendFileSync(htmPath, '<!-- drift -->\n')
    const verified = fixture.run('--verify')
    assert.equal(verified.status, 1, fixture.all(verified))
    assert.match(fixture.all(verified), /legacy-card\.htm.*內容改過/s)
  })

  await t.test('adaptation scope 外新增卡', (t) => {
    const fixture = makeFixture(t)
    fixture.bind()
    fixture.mutateCards()
    assert.equal(fixture.run(...fixture.acceptArgs).status, 0)
    fs.writeFileSync(path.join(fixture.epDir, 'late-unadapted.webp'), 'late card bytes\n')
    const verified = fixture.run('--verify')
    assert.equal(verified.status, 1, fixture.all(verified))
    assert.match(fixture.all(verified), /late-unadapted\.webp.*綁定後新增/s)
  })
})

test('reviewer evidence 不接受名字前綴碰撞，transcript anchor 必須碰到實際 cue', async (t) => {
  await t.test('Codex 不得借 Codex Pro 的一次出現冒充第二人', (t) => {
    const fixture = makeFixture(t)
    fixture.bind()
    fixture.mutateCards()
    fs.writeFileSync(path.join(fixture.epDir, 'review.md'), '# Codex Pro review\nPASS\n')
    const args = [...fixture.acceptArgs]
    args[args.lastIndexOf('Claude')] = 'Codex Pro'
    const result = fixture.run(...args)
    assert.equal(result.status, 1, fixture.all(result))
    assert.match(fixture.all(result), /REVIEWER markers.*精確等於|exact reviewer|前綴碰撞/)
  })

  await t.test('同一個 Codex Pro 出現兩次仍不能冒充 Codex', (t) => {
    const fixture = makeFixture(t)
    fixture.bind()
    fixture.mutateCards()
    fs.writeFileSync(path.join(fixture.epDir, 'review.md'), '# Codex Pro review\n## Codex Pro recheck\nPASS\n')
    const args = [...fixture.acceptArgs]
    args[args.lastIndexOf('Claude')] = 'Codex Pro'
    const result = fixture.run(...args)
    assert.equal(result.status, 1, fixture.all(result))
    assert.match(fixture.all(result), /REVIEWER markers.*精確等於|exact reviewer/i)
  })

  await t.test('NFKC alias 不得算兩名 reviewer', (t) => {
    const fixture = makeFixture(t)
    fixture.bind()
    fixture.mutateCards()
    const args = [...fixture.acceptArgs]
    args[args.lastIndexOf('Claude')] = 'Ｃｏｄｅｘ'
    const result = fixture.run(...args)
    assert.equal(result.status, 1, fixture.all(result))
    assert.match(fixture.all(result), /至少需要兩名不同 reviewer/)
  })

  await t.test('anchor 落在兩個 cue 中間的不存在區間', (t) => {
    const fixture = makeFixture(t)
    fixture.bind()
    fixture.mutateCards()
    fs.writeFileSync(
      path.join(fixture.epDir, 'transcript.srt'),
      '1\n00:00:01,000 --> 00:00:02,000\n開頭\n\n2\n00:30:00,000 --> 00:30:01,000\n結尾\n',
    )
    const args = [...fixture.acceptArgs]
    args[args.indexOf('--transcript-anchor') + 1] = '10:00-20:00'
    const result = fixture.run(...args)
    assert.equal(result.status, 1, fixture.all(result))
    assert.match(fixture.all(result), /transcript anchor.*沒有.*時間碼|沒有.*cue/i)
  })

  await t.test('anchor 完全位於長 SRT cue 內應合法', (t) => {
    const fixture = makeFixture(t)
    fixture.bind()
    fixture.mutateCards()
    fs.writeFileSync(
      path.join(fixture.epDir, 'transcript.srt'),
      '1\n00:00:01,000 --> 00:00:20,000\n完整長 cue\n',
    )
    const args = [...fixture.acceptArgs]
    args[args.indexOf('--transcript-anchor') + 1] = '00:05-00:10'
    fixture.prepareReviewEvidence({
      anchors: [{ raw: '00:05-00:10', start_seconds: 5, end_seconds: 10 }],
    })
    const result = fixture.run(...args)
    assert.equal(result.status, 0, fixture.all(result))
  })

  await t.test('只碰 cue end 的零長度交界不算有口播', (t) => {
    const fixture = makeFixture(t)
    fixture.bind()
    fixture.mutateCards()
    fs.writeFileSync(
      path.join(fixture.epDir, 'transcript.srt'),
      '1\n00:00:01,000 --> 00:00:02,000\n開頭\n\n2\n00:30:00,000 --> 00:30:01,000\n結尾\n',
    )
    const args = [...fixture.acceptArgs]
    args[args.indexOf('--transcript-anchor') + 1] = '00:02-20:00'
    const result = fixture.run(...args)
    assert.equal(result.status, 1, fixture.all(result))
    assert.match(fixture.all(result), /沒有.*cue|沒有.*口播/i)
  })
})

test('四份文字 symlink、stored anchor extra key、duplicate reviewer 都 fail closed', async (t) => {
  await t.test('draft symlink 逃出 episode，即使內容相同也紅', (t) => {
    const fixture = makeFixture(t)
    fixture.bind()
    const draftPath = path.join(fixture.epDir, 'draft.md')
    const outside = path.join(fixture.podcastDir, 'outside-draft.md')
    fs.copyFileSync(draftPath, outside)
    fs.unlinkSync(draftPath)
    fs.symlinkSync(outside, draftPath)
    const verified = fixture.run('--verify')
    assert.equal(verified.status, 1, fixture.all(verified))
    assert.match(fixture.all(verified), /text target.*symlink|draft\.md.*symlink/i)
  })

  await t.test('stored anchor 任意 extra key', (t) => {
    const fixture = makeFixture(t)
    fixture.bind()
    fixture.mutateCards()
    assert.equal(fixture.run(...fixture.acceptArgs).status, 0)
    const binding = JSON.parse(fs.readFileSync(fixture.bindingPath, 'utf8'))
    binding.post_record_adaptations[0].transcript.anchors[0].waive = true
    fs.writeFileSync(fixture.bindingPath, `${JSON.stringify(binding, null, 2)}\n`)
    const verified = fixture.run('--verify')
    assert.equal(verified.status, 1, fixture.all(verified))
    assert.match(fixture.all(verified), /anchor.*欄位必須精確|waive/i)
  })

  await t.test('stored reviewers 不得重複 identity', (t) => {
    const fixture = makeFixture(t)
    fixture.bind()
    fixture.mutateCards()
    assert.equal(fixture.run(...fixture.acceptArgs).status, 0)
    const binding = JSON.parse(fs.readFileSync(fixture.bindingPath, 'utf8'))
    binding.post_record_adaptations[0].reviewers.push('Codex')
    fs.writeFileSync(fixture.bindingPath, `${JSON.stringify(binding, null, 2)}\n`)
    const verified = fixture.run('--verify')
    assert.equal(verified.status, 1, fixture.all(verified))
    assert.match(fixture.all(verified), /reviewer 不得重複|不同 reviewer/i)
  })
})
