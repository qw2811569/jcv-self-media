import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

import {
  ARTIFACT_DISCOVERY_RESERVED_NAMESPACES,
  VOICE_05_CANDIDATE_SCHEMA,
  VOICE_05_REVIEW_SCHEMA,
  Voice05OperationalError,
  isArtifactDiscoveryReservedNamespace,
  scanVoice05Candidates,
  validateVoice05Handoff,
  voice05ReviewPayloadSha256,
  voice05ReviewSubjectSha256,
  writeVoice05CandidateManifest,
} from './voice-05-contract.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const cli = path.resolve(here, '..', 'audit-script-progression.mjs')

function fixture(t, episode = 'ep47') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'voice05-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const podcastDir = path.join(root, 'podcast')
  const episodeDir = path.join(podcastDir, episode)
  fs.mkdirSync(episodeDir, { recursive: true })
  return { root, podcastDir, episodeDir }
}

function write(episodeDir, rel, text) {
  const target = path.join(episodeDir, rel)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.writeFileSync(target, text)
  return target
}

function reviewAnchor(role, rel, quote, occurrence = 1) {
  return { role, rel, quote, occurrence }
}

function reviewerLens(reviewer) {
  return reviewer === 'Claude'
    ? '逐句核對段落功能與前後承接後'
    : '逐項核對受眾指向與語境邊界後'
}

function judgmentFor(candidate, reviewer) {
  if (candidate.family === 'contrast_thesis') {
    return {
      candidate_id: candidate.candidate_id,
      quote: candidate.quote,
      disposition: 'supported_contrast_thesis',
      decision: 'retain',
      function: 'new_judgment',
      reason: `${reviewerLens(reviewer)}，確認兩側各有可觀察材料，關係沒有超過稿內證據。`,
      contrast: {
        x_anchor: reviewAnchor('contrast_x', 'draft.md', '表面上指數很穩'),
        y_anchor: reviewAnchor('contrast_y', 'draft.md', '盤面其實已經換線'),
        relation: '指數表面平穩，與內部資金已換線形成可觀察反差。',
      },
      structural_anchors: [],
    }
  }
  return {
    candidate_id: candidate.candidate_id,
    quote: candidate.quote,
    disposition: 'quoted_label_or_recap',
    decision: 'retain',
    function: 'recap',
    reason: `${reviewerLens(reviewer)}，確認這是回顧上週既有標籤，不是對 current audience 下指令。`,
    contrast: null,
    structural_anchors: [
      reviewAnchor('recap_source', 'draft.md', '上週我們把華碩放進第四層，先觀察籌碼。'),
    ],
  }
}

function linkPeers(reviews) {
  for (const review of reviews) {
    review.peer_initial_reviews = reviews
      .filter((peer) => peer !== review)
      .map((peer) => ({
        name: peer.reviewer.name,
        sha256: voice05ReviewPayloadSha256(peer),
      }))
  }
  return reviews
}

function validReviews(manifest) {
  const subject = voice05ReviewSubjectSha256(manifest)
  const reviewers = [
    { name: 'Claude', model: 'claude-opus' },
    { name: 'Qwen', model: 'qwen3' },
  ]
  return linkPeers(reviewers.map((reviewer) => ({
    schema_version: VOICE_05_REVIEW_SCHEMA,
    reviewer,
    review_subject_sha256: subject,
    candidate_set_sha256: manifest.candidate_set_sha256,
    peer_initial_reviews: [],
    judgments: manifest.candidates.map((candidate) => judgmentFor(candidate, reviewer.name)),
  })))
}

test('scanner 收窄 contrast、收 b/c、排除 broad/內部文字，且候選永遠不是 exit failure', (t) => {
  const { podcastDir, episodeDir } = fixture(t)
  write(episodeDir, 'draft.md', [
    '# 舞台提示',
    '',
    '表面上大家看指數，盤面其實在換線。',
    '',
    '不是研究基本面，而是看籌碼。',
    '',
    '你別買。',
    '',
    '完整逐檔 gate、日別買量、價量都在同目錄。',
    '',
    '```text',
    '不要買。',
    '```',
    '<!-- lint-ignore-start -->',
    '不要進場。',
    '<!-- lint-ignore-end -->',
    '',
  ].join('\n'))
  write(episodeDir, 'cards/report.html', [
    '<html><head><style>.x::after{content:"不要買"}</style></head>',
    '<body><script>const x = "不要進場"</script><p>不要進場。</p></body></html>',
  ].join('\n'))
  write(episodeDir, 'final.srt', [
    '1',
    '00:00:01,000 --> 00:00:02,000',
    '你以為今天只是整理，',
    '',
    '2',
    '00:00:02,000 --> 00:00:03,500',
    '其實資金已經換線。',
    '',
  ].join('\n'))
  write(episodeDir, 'EP99.raw.srt', [
    '1',
    '00:00:01,000 --> 00:00:02,000',
    '原始辨識稿不是公開字幕。',
    '',
  ].join('\n'))
  write(episodeDir, 'EP99.raw.逐字稿.txt', '原始辨識稿不是公開逐字稿。\n')

  const first = scanVoice05Candidates({ episodeDir })
  const second = scanVoice05Candidates({ episodeDir })
  assert.equal(first.schema_version, VOICE_05_CANDIDATE_SCHEMA)
  assert.deepEqual(second, first)
  assert.equal(first.candidates.length, 5)
  assert.deepEqual(
    first.candidates.map((candidate) => candidate.family).sort(),
    ['contrast_thesis', 'contrast_thesis', 'no_directive_b', 'no_directive_c', 'no_directive_c'],
  )
  assert.equal(first.candidates.filter((candidate) => candidate.quote.includes('表面上')).length, 1)
  assert.equal(first.candidates.some((candidate) => candidate.quote.includes('不是研究基本面')), false)
  assert.equal(first.candidates.some((candidate) => candidate.quote.includes('日別買量')), false)
  assert.equal(first.candidates.some((candidate) => candidate.quote.includes('const x')), false)
  assert.equal(first.candidates.filter((candidate) => candidate.quote === '不要進場。').length, 2)
  assert.equal(new Set(first.candidates.map((candidate) => candidate.candidate_id)).size, 5)
  const htmlAnchor = first.candidates.flatMap((candidate) => candidate.source_anchors)
    .find((anchor) => anchor.kind === 'html')
  assert.equal(htmlAnchor.line_start, 2)
  assert.equal(htmlAnchor.line_end, 2)
  const srtCandidate = first.candidates.find((candidate) => candidate.source_anchors.some((anchor) => anchor.kind === 'srt'))
  assert.equal(srtCandidate.source_anchors[0].cue_start, 1)
  assert.equal(srtCandidate.source_anchors[0].cue_end, 2)

  fs.appendFileSync(path.join(episodeDir, 'draft.md'), '\n這是與候選無關的補充段落。\n')
  const afterUnrelatedEdit = scanVoice05Candidates({ episodeDir })
  assert.notEqual(afterUnrelatedEdit.artifact_manifest_sha256, first.artifact_manifest_sha256)
  assert.deepEqual(
    afterUnrelatedEdit.candidates.map((candidate) => candidate.candidate_id).sort(),
    first.candidates.map((candidate) => candidate.candidate_id).sort(),
  )

  const run = spawnSync(process.execPath, [cli, 'ep47', '--podcast-dir', podcastDir], { encoding: 'utf8' })
  assert.equal(run.status, 0, run.stderr)
  assert.equal(JSON.parse(run.stdout).candidates.length, 5)
  const missing = spawnSync(process.execPath, [cli, 'ep99', '--podcast-dir', podcastDir], { encoding: 'utf8' })
  assert.equal(missing.status, 2)
  assert.match(missing.stderr, /VOICE-05 SCAN ERROR/)
})

test('automatic discovery 拒絕 root/nested artifact 與 public-dir symlink，一般檔案仍可掃描', (t) => {
  const ordinary = fixture(t, 'ep58')
  write(ordinary.episodeDir, 'draft.md', '今天只談財報。\n')
  write(ordinary.episodeDir, 'cards/card.html', '<main>不要進場。</main>\n')
  const ordinaryManifest = scanVoice05Candidates({ episodeDir: ordinary.episodeDir })
  assert.equal(ordinaryManifest.artifacts.some((artifact) => artifact.rel === 'cards/card.html'), true)

  const cases = [
    {
      episode: 'ep59',
      rel: 'card.html',
      setup({ root, episodeDir }) {
        const target = write(root, 'outside-card.html', '<main>不要進場。</main>\n')
        fs.symlinkSync(target, path.join(episodeDir, 'card.html'))
      },
    },
    {
      episode: 'ep60',
      rel: 'cards/card.html',
      setup({ root, episodeDir }) {
        const target = write(root, 'outside-nested-card.html', '<main>不要進場。</main>\n')
        fs.mkdirSync(path.join(episodeDir, 'cards'), { recursive: true })
        fs.symlinkSync(target, path.join(episodeDir, 'cards', 'card.html'))
      },
    },
    {
      episode: 'ep61',
      rel: 'cards',
      setup({ root, episodeDir }) {
        const target = path.join(root, 'outside-cards')
        write(target, 'card.html', '<main>不要進場。</main>\n')
        fs.symlinkSync(target, path.join(episodeDir, 'cards'), 'dir')
      },
    },
  ]
  for (const item of cases) {
    const current = fixture(t, item.episode)
    write(current.episodeDir, 'draft.md', '今天只談財報。\n')
    item.setup(current)
    assert.throws(
      () => scanVoice05Candidates({ episodeDir: current.episodeDir }),
      (error) => error instanceof Voice05OperationalError &&
        error.message.includes('symlink') && error.message.includes(item.rel),
      item.rel,
    )
  }

  const hardlink = fixture(t, 'ep69')
  write(hardlink.episodeDir, 'draft.md', '今天只談財報。\n')
  const outsideHardlink = write(hardlink.root, 'outside-hardlink.html', '<main>不要進場。</main>\n')
  fs.mkdirSync(path.join(hardlink.episodeDir, 'cards'), { recursive: true })
  fs.linkSync(outsideHardlink, path.join(hardlink.episodeDir, 'cards', 'card.html'))
  assert.throws(
    () => scanVoice05Candidates({ episodeDir: hardlink.episodeDir }),
    (error) => error instanceof Voice05OperationalError && /hardlink/.test(error.message),
  )
})

test('episode root symlink 對 scanner 與 --write 都 fail-closed', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'voice05-root-link-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const podcastDir = path.join(root, 'podcast')
  const outsideEpisode = path.join(root, 'outside-ep70')
  fs.mkdirSync(podcastDir, { recursive: true })
  write(outsideEpisode, 'draft.md', '不要進場。\n')
  const episodeDir = path.join(podcastDir, 'ep70')
  fs.symlinkSync(outsideEpisode, episodeDir, 'dir')

  assert.throws(
    () => scanVoice05Candidates({ episodeDir }),
    (error) => error instanceof Voice05OperationalError && /episode root.*symlink/.test(error.message),
  )
  const run = spawnSync(process.execPath, [cli, 'ep70', '--podcast-dir', podcastDir, '--write'], {
    encoding: 'utf8',
  })
  assert.equal(run.status, 2)
  assert.match(run.stderr, /VOICE-05 SCAN ERROR:.*episode root.*symlink/)
  assert.equal(fs.existsSync(path.join(outsideEpisode, 'voice05-candidates.json')), false)
})

test('nested draft/title/caption 與 Audience artifact universe 對齊，不能藏掉 VOICE-05 candidate', (t) => {
  const { episodeDir } = fixture(t, 'ep75')
  write(episodeDir, 'draft.md', '今天只談財報。\n')
  write(episodeDir, 'nested/draft.md', '不要進場。\n')
  write(episodeDir, 'nested/title-and-description.md', '你別買。\n')
  write(episodeDir, 'ig/topic/caption.md', '表面上指數很穩，盤面其實已經換線。\n')

  const manifest = scanVoice05Candidates({ episodeDir })
  assert.deepEqual(
    manifest.artifacts.map(({ rel, kind }) => ({ rel, kind })),
    [
      { rel: 'draft.md', kind: 'draft' },
      { rel: 'ig/topic/caption.md', kind: 'caption' },
      { rel: 'nested/draft.md', kind: 'draft' },
      { rel: 'nested/title-and-description.md', kind: 'title' },
    ],
  )
  assert.deepEqual(
    manifest.candidates.map((candidate) => candidate.family).sort(),
    ['contrast_thesis', 'no_directive_b', 'no_directive_c'],
  )
  assert.deepEqual(
    manifest.candidates.map((candidate) => candidate.source_anchors[0].rel).sort(),
    ['ig/topic/caption.md', 'nested/draft.md', 'nested/title-and-description.md'],
  )
})

test('shorts 公開文字、rendered entity 與 Unicode default-ignorable 不得形成 zero-candidate blind spot', (t) => {
  const shortsFixture = fixture(t, 'ep76')
  write(shortsFixture.episodeDir, 'draft.md', '今天只談財報。\n')
  write(shortsFixture.episodeDir, 'shorts.json', `${JSON.stringify({
    episode: 'ep76',
    clips: [{
      n: '不要出場',
      title: '不\u200B要買',
      type: '族群反差',
      evidence: ['你以為只是整理，其\u200B實資金已換線。'],
      outro_card: '只談風險條件',
      description: '不\uFE0F要賣',
    }],
  }, null, 2)}\n`)
  const shortsManifest = scanVoice05Candidates({ episodeDir: shortsFixture.episodeDir })
  assert.equal(shortsManifest.artifacts.some((artifact) => artifact.kind === 'shorts'), true)
  assert.deepEqual(
    shortsManifest.candidates.map((candidate) => candidate.family).sort(),
    ['contrast_thesis', 'no_directive_c', 'no_directive_c', 'no_directive_c'],
  )

  const markdownFixture = fixture(t, 'ep81')
  write(markdownFixture.episodeDir, 'draft.md', '今天只談財報。\n')
  write(markdownFixture.episodeDir, 'social/caption.md', '不&#x8981;買。\n')
  const markdownManifest = scanVoice05Candidates({ episodeDir: markdownFixture.episodeDir })
  assert.equal(markdownManifest.candidates.length, 1)
  assert.equal(markdownManifest.candidates[0].match_text, '不要買')

  const htmlFixture = fixture(t, 'ep77')
  write(htmlFixture.episodeDir, 'draft.md', '今天只談財報。\n')
  write(
    htmlFixture.episodeDir,
    'cards/card.HTM',
    '<main><p><span>不</span><strong>要買</strong>，不<!-- marker -->要賣，不&zwnj;要進場，不&#8203要加碼，不&#X8981買，不<!--\nmarker\n-->要出場。</p></main>\n',
  )
  const htmlManifest = scanVoice05Candidates({ episodeDir: htmlFixture.episodeDir })
  assert.equal(htmlManifest.artifacts.some((artifact) => artifact.rel === 'cards/card.HTM'), true)
  assert.deepEqual(
    htmlManifest.candidates.map((candidate) => candidate.match_text).sort(),
    ['不要出場', '不要加碼', '不要買', '不要買', '不要賣', '不要進場'],
  )

  const blockFixture = fixture(t, 'ep80')
  write(blockFixture.episodeDir, 'draft.md', '今天只談財報。\n')
  write(
    blockFixture.episodeDir,
    'cards/card.html',
    '<main><div>你以為今天只是整理</div><div>其實資金已換線。</div></main>\n',
  )
  const blockManifest = scanVoice05Candidates({ episodeDir: blockFixture.episodeDir })
  assert.equal(blockManifest.candidates.length, 1)
  assert.equal(blockManifest.candidates[0].family, 'contrast_thesis')
  const blockReviews = validReviews(blockManifest)
  for (const review of blockReviews) {
    review.judgments[0].reason = `${reviewerLens(review.reviewer.name)}，確認卡面相鄰兩區塊形成一組可定位的反差。`
    review.judgments[0].contrast = {
      x_anchor: reviewAnchor('contrast_x', 'cards/card.html', '你以為今天只是整理'),
      y_anchor: reviewAnchor('contrast_y', 'cards/card.html', '其實資金已換線。'),
      relation: '卡面第一區塊的原先預期，與第二區塊的資金結果形成反差。',
    }
  }
  linkPeers(blockReviews)
  const blockResult = validateVoice05Handoff({
    episodeDir: blockFixture.episodeDir,
    manifest: blockManifest,
    reviewerReceipts: blockReviews,
  })
  assert.equal(blockResult.ok, true, blockResult.errors.join('\n'))

  const srtFixture = fixture(t, 'ep78')
  write(srtFixture.episodeDir, 'draft.md', '今天只談財報。\n')
  write(srtFixture.episodeDir, 'final.srt', [
    '1',
    '00:00:01,000 --> 00:00:02,000',
    '<i>不</i><strong>要買</strong>。',
    '',
  ].join('\n'))
  const srtManifest = scanVoice05Candidates({ episodeDir: srtFixture.episodeDir })
  assert.equal(srtManifest.candidates.length, 1)
  assert.equal(srtManifest.candidates[0].match_text, '不要買')

  const nonCanonicalShorts = fixture(t, 'ep82')
  write(nonCanonicalShorts.episodeDir, 'draft.md', '今天只談財報。\n')
  write(nonCanonicalShorts.episodeDir, 'SHORTS.JSON', '{"clips":[]}\n')
  assert.throws(
    () => scanVoice05Candidates({ episodeDir: nonCanonicalShorts.episodeDir }),
    (error) => error instanceof Voice05OperationalError && /canonical lowercase shorts\.json/.test(error.message),
  )
})

test('中文 directive 跨 TXT physical line／SRT cue 或帶受眾 modifier 都不能漏掃', (t) => {
  const txtFixture = fixture(t, 'ep83')
  write(txtFixture.episodeDir, 'draft.md', '今天只談財報。\n')
  write(txtFixture.episodeDir, 'EP83.逐字稿.txt', '不\n要買。\n')
  const txtManifest = scanVoice05Candidates({ episodeDir: txtFixture.episodeDir })
  assert.equal(txtManifest.candidates.length, 1)
  assert.equal(txtManifest.candidates[0].match_text, '不要買')
  assert.equal(txtManifest.candidates[0].source_anchors[0].line_start, 1)
  assert.equal(txtManifest.candidates[0].source_anchors[0].line_end, 2)

  const srtFixture = fixture(t, 'ep84')
  write(srtFixture.episodeDir, 'draft.md', '今天只談財報。\n')
  write(srtFixture.episodeDir, 'final.srt', [
    '1',
    '00:00:01,000 --> 00:00:02,000',
    '不',
    '要買。',
    '',
    '2',
    '00:00:02,000 --> 00:00:03,000',
    '不',
    '',
    '3',
    '00:00:03,000 --> 00:00:04,000',
    '要賣。',
    '',
  ].join('\n'))
  const srtManifest = scanVoice05Candidates({ episodeDir: srtFixture.episodeDir })
  assert.deepEqual(srtManifest.candidates.map((candidate) => candidate.match_text).sort(), ['不要買', '不要賣'])
  const crossCue = srtManifest.candidates.find((candidate) => candidate.match_text === '不要賣')
  assert.equal(crossCue.source_anchors[0].cue_start, 2)
  assert.equal(crossCue.source_anchors[0].cue_end, 3)

  const modifierFixture = fixture(t, 'ep85')
  write(modifierFixture.episodeDir, 'draft.md', '你別急著買。\n\n大家別再進場。\n')
  const modifierManifest = scanVoice05Candidates({ episodeDir: modifierFixture.episodeDir })
  assert.deepEqual(
    modifierManifest.candidates.map((candidate) => [candidate.family, candidate.match_text]),
    [
      ['no_directive_b', '你別急著買'],
      ['no_directive_b', '大家別再進場'],
    ],
  )
})

test('reserved namespace 單一不變式：root/nested 的 file/dir/symlink 都是 operational failure', (t) => {
  assert.deepEqual(ARTIFACT_DISCOVERY_RESERVED_NAMESPACES, ['.git', 'node_modules'])
  assert.equal(Object.isFrozen(ARTIFACT_DISCOVERY_RESERVED_NAMESPACES), true)
  assert.equal(isArtifactDiscoveryReservedNamespace('.git'), true)
  assert.equal(isArtifactDiscoveryReservedNamespace('node_modules'), true)
  assert.equal(isArtifactDiscoveryReservedNamespace('reviews'), false)
  assert.throws(() => ARTIFACT_DISCOVERY_RESERVED_NAMESPACES.push('reviews'), TypeError)

  const ordinary = fixture(t, 'ep62')
  write(ordinary.episodeDir, 'draft.md', '今天只談財報。\n')
  write(ordinary.episodeDir, 'reviews/audience-tone/claude-initial.md', '# review\n')
  write(ordinary.episodeDir, 'reviews/audience-tone/qwen-voice05.json', '{}\n')
  assert.deepEqual(scanVoice05Candidates({ episodeDir: ordinary.episodeDir }).candidates, [])

  const cases = [
    {
      episode: 'ep63',
      rel: '.git',
      setup({ episodeDir }) {
        write(episodeDir, '.git/ep63-逐字稿.md', '不要進場。\n')
      },
    },
    {
      episode: 'ep64',
      rel: 'cards/node_modules',
      setup({ episodeDir }) {
        write(episodeDir, 'cards/node_modules/ep64-逐字稿.md', '不要進場。\n')
      },
    },
    {
      episode: 'ep65',
      rel: 'node_modules',
      setup({ episodeDir }) {
        write(episodeDir, 'node_modules', '不要進場。\n')
      },
    },
    {
      episode: 'ep66',
      rel: 'cards/.git',
      setup({ episodeDir }) {
        write(episodeDir, 'cards/.git', '不要進場。\n')
      },
    },
    {
      episode: 'ep67',
      rel: '.git',
      setup({ root, episodeDir }) {
        const target = path.join(root, 'outside-git')
        fs.mkdirSync(target)
        fs.symlinkSync(target, path.join(episodeDir, '.git'), 'dir')
      },
    },
    {
      episode: 'ep68',
      rel: 'cards/node_modules',
      setup({ root, episodeDir }) {
        const target = path.join(root, 'outside-node-modules')
        fs.mkdirSync(target)
        fs.mkdirSync(path.join(episodeDir, 'cards'), { recursive: true })
        fs.symlinkSync(target, path.join(episodeDir, 'cards', 'node_modules'), 'dir')
      },
    },
  ]
  for (const item of cases) {
    const current = fixture(t, item.episode)
    write(current.episodeDir, 'draft.md', '今天只談財報。\n')
    item.setup(current)
    assert.throws(
      () => scanVoice05Candidates({ episodeDir: current.episodeDir }),
      (error) => error instanceof Voice05OperationalError &&
        error.message.includes('保留 namespace') && error.message.includes(item.rel),
      item.rel,
    )
  }
})

test('deterministic writer、zero candidate 與 malformed SRT 的 operational boundary', (t) => {
  const { root, episodeDir } = fixture(t, 'ep48')
  write(episodeDir, 'draft.md', '今天只談財報，沒有任何候選。\n')
  const manifest = scanVoice05Candidates({ episodeDir })
  assert.deepEqual(manifest.candidates, [])
  const target = writeVoice05CandidateManifest({ episodeDir, manifest })
  assert.deepEqual(JSON.parse(fs.readFileSync(target, 'utf8')), manifest)

  const outside = path.join(root, 'outside.txt')
  fs.writeFileSync(outside, 'outside must stay unchanged\n')
  fs.unlinkSync(target)
  fs.symlinkSync(outside, target)
  assert.throws(
    () => writeVoice05CandidateManifest({ episodeDir, manifest }),
    (error) => error instanceof Voice05OperationalError && /symlink/.test(error.message),
  )
  assert.equal(fs.readFileSync(outside, 'utf8'), 'outside must stay unchanged\n')

  fs.unlinkSync(target)
  fs.linkSync(outside, target)
  assert.throws(
    () => writeVoice05CandidateManifest({ episodeDir, manifest }),
    (error) => error instanceof Voice05OperationalError && /hardlink/.test(error.message),
  )
  assert.equal(fs.readFileSync(outside, 'utf8'), 'outside must stay unchanged\n')
  fs.unlinkSync(target)

  write(episodeDir, 'bad.srt', '這不是合法 SRT\n')
  assert.throws(
    () => scanVoice05Candidates({ episodeDir }),
    (error) => error instanceof Voice05OperationalError && /timestamp/.test(error.message),
  )
})

test('canonical transcript、derived txt 與 SRT 同 utterance 去重，但保留每份 current provenance', (t) => {
  const { episodeDir } = fixture(t, 'ep52')
  write(episodeDir, 'draft.md', '今天只談財報。\n')
  write(episodeDir, 'ep52-逐字稿.md', '不要進場。\n')
  write(episodeDir, 'EP52.逐字稿.txt', '不要進場。\n')
  write(episodeDir, 'EP52.srt', [
    '1',
    '00:00:01,000 --> 00:00:02,000',
    '不要進場。',
    '',
  ].join('\n'))
  const manifest = scanVoice05Candidates({ episodeDir })
  assert.equal(manifest.candidates.length, 1)
  assert.deepEqual(
    manifest.candidates[0].source_anchors.map((anchor) => anchor.kind).sort(),
    ['srt', 'transcript', 'transcript_derived'],
  )
  assert.equal(manifest.artifacts.some((artifact) => artifact.kind === 'transcript_derived'), true)
})

test('同一 final sentence 的不同 directive hit 不得被 dedupe 成一個 candidate', (t) => {
  const { episodeDir } = fixture(t, 'ep53')
  write(episodeDir, 'draft.md', '上週我們把華碩放進第四層，先觀察籌碼。\n')
  write(episodeDir, 'ep53-逐字稿.md', '不要買，也不要賣。\n')
  write(episodeDir, 'EP53.srt', [
    '1',
    '00:00:01,000 --> 00:00:02,000',
    '不要買，也不要賣。',
    '',
  ].join('\n'))
  const manifest = scanVoice05Candidates({ episodeDir })
  assert.equal(manifest.candidates.length, 2)
  assert.deepEqual(manifest.candidates.map((candidate) => candidate.match_text).sort(), ['不要買', '不要賣'])
  assert.ok(manifest.candidates.every((candidate) => candidate.source_anchors.length === 2))
  assert.equal(new Set(manifest.candidates.map((candidate) => candidate.candidate_id)).size, 2)

  const reviews = validReviews(manifest)
  for (const review of reviews) {
    for (const judgment of review.judgments) judgment.reason += ` candidate=${judgment.candidate_id}`
  }
  linkPeers(reviews)
  const result = validateVoice05Handoff({ episodeDir, manifest, reviewerReceipts: reviews })
  assert.equal(result.ok, true, result.errors.join('\n'))
  assert.ok(reviews.every((review) => review.judgments.length === 2))
})

test('annotation-only final transcript 仍在 deterministic universe，不得用空 receipt 繞過', (t) => {
  const { episodeDir } = fixture(t, 'ep54')
  write(episodeDir, 'draft.md', '今天只談財報。\n')
  write(episodeDir, 'ep54-逐字稿-標註版.md', '不要進場。\n')
  const manifest = scanVoice05Candidates({ episodeDir })
  assert.equal(manifest.candidates.length, 1)
  assert.equal(manifest.candidates[0].quote, '不要進場。')
  assert.equal(
    manifest.candidates[0].source_anchors.some((anchor) => anchor.rel === 'ep54-逐字稿-標註版.md'),
    true,
  )
})

test('transition 依 anchor rel 配對 candidate 任一 current source，不固定第一個 source anchor', (t) => {
  const { episodeDir } = fixture(t, 'ep56')
  write(episodeDir, 'draft.md', '今天只談財報。\n')
  write(episodeDir, 'ep56-逐字稿.md', [
    '前段先交代市場背景。',
    '',
    '不要進場。',
    '',
    '後段補上風險條件。',
    '',
  ].join('\n'))
  write(episodeDir, 'EP56.srt', [
    '1',
    '00:00:01,000 --> 00:00:02,000',
    '不要進場。',
    '',
  ].join('\n'))
  const manifest = scanVoice05Candidates({ episodeDir })
  assert.equal(manifest.candidates.length, 1)
  assert.deepEqual(
    manifest.candidates[0].source_anchors.map((anchor) => anchor.kind).sort(),
    ['srt', 'transcript'],
  )
  assert.equal(manifest.candidates[0].source_anchors[0].kind, 'srt')

  const reviews = validReviews(manifest)
  for (const review of reviews) {
    const judgment = review.judgments[0]
    judgment.disposition = 'quoted_label_or_recap'
    judgment.decision = 'retain'
    judgment.function = 'transition'
    judgment.reason = `${reviewerLens(review.reviewer.name)}，確認候選連接逐字稿內相鄰的背景與風險條件。`
    judgment.contrast = null
    judgment.structural_anchors = [
      reviewAnchor('transition_from', 'ep56-逐字稿.md', '前段先交代市場背景。'),
      reviewAnchor('transition_to', 'ep56-逐字稿.md', '後段補上風險條件。'),
    ]
  }
  linkPeers(reviews)
  const result = validateVoice05Handoff({ episodeDir, manifest, reviewerReceipts: reviews })
  assert.equal(result.ok, true, result.errors.join('\n'))
})

test('純文字逐字稿以 physical line 分 unit，typed transition 可引用候選前後行', (t) => {
  const { episodeDir } = fixture(t, 'ep57')
  write(episodeDir, 'draft.md', '今天只談財報。\n')
  write(episodeDir, 'EP57.逐字稿.txt', [
    '前一行先交代市場背景。',
    '不要進場。',
    '後一行補上風險條件。',
    '',
  ].join('\n'))
  const manifest = scanVoice05Candidates({ episodeDir })
  assert.equal(manifest.candidates.length, 1)
  assert.deepEqual(manifest.candidates[0].source_anchors[0], {
    rel: 'EP57.逐字稿.txt',
    kind: 'transcript',
    unit_id: 'p1',
    quote: '不要進場。',
    occurrence: 1,
    line_start: 1,
    line_end: 3,
    cue_start: null,
    cue_end: null,
    start_ms: null,
    end_ms: null,
  })

  const reviews = validReviews(manifest)
  for (const review of reviews) {
    const judgment = review.judgments[0]
    judgment.disposition = 'quoted_label_or_recap'
    judgment.decision = 'retain'
    judgment.function = 'transition'
    judgment.reason = `${reviewerLens(review.reviewer.name)}，確認候選連接純文字逐字稿的相鄰背景與風險條件。`
    judgment.contrast = null
    judgment.structural_anchors = [
      reviewAnchor('transition_from', 'EP57.逐字稿.txt', '前一行先交代市場背景。'),
      reviewAnchor('transition_to', 'EP57.逐字稿.txt', '後一行補上風險條件。'),
    ]
  }
  linkPeers(reviews)
  const valid = validateVoice05Handoff({ episodeDir, manifest, reviewerReceipts: reviews })
  assert.equal(valid.ok, true, valid.errors.join('\n'))

  const selfAnchored = structuredClone(reviews)
  for (const review of selfAnchored) {
    review.judgments[0].structural_anchors = [
      reviewAnchor('transition_from', 'EP57.逐字稿.txt', '不要進場。'),
      reviewAnchor('transition_to', 'EP57.逐字稿.txt', '後一行補上風險條件。'),
    ]
  }
  linkPeers(selfAnchored)
  const invalid = validateVoice05Handoff({
    episodeDir,
    manifest,
    reviewerReceipts: selfAnchored,
  })
  assert.equal(invalid.ok, false)
  assert.match(invalid.errors.join('\n'), /transition_from 必須是 candidate 以外的跨行／跨 unit anchor/)

  const spanningCandidate = structuredClone(reviews)
  for (const review of spanningCandidate) {
    review.judgments[0].structural_anchors = [
      reviewAnchor(
        'transition_from',
        'EP57.逐字稿.txt',
        '前一行先交代市場背景。 不要進場。',
      ),
      reviewAnchor('transition_to', 'EP57.逐字稿.txt', '後一行補上風險條件。'),
    ]
  }
  linkPeers(spanningCandidate)
  const spanningResult = validateVoice05Handoff({
    episodeDir,
    manifest,
    reviewerReceipts: spanningCandidate,
  })
  assert.equal(spanningResult.ok, false)
  assert.match(spanningResult.errors.join('\n'), /structural_anchors\[0\]\.quote.*occurrence 1 找不到/)
})

test('純文字逐字稿跨 physical line 的反差仍要命中，不能為 typed anchors 犧牲 scanner recall', (t) => {
  const { episodeDir } = fixture(t, 'ep58')
  write(episodeDir, 'draft.md', '今天只談財報。\n')
  write(episodeDir, 'EP58.逐字稿.txt', [
    '你以為今天只是整理，',
    '其實資金已經換線。',
    '',
  ].join('\n'))
  const manifest = scanVoice05Candidates({ episodeDir })
  assert.equal(manifest.candidates.length, 1)
  assert.equal(manifest.candidates[0].family, 'contrast_thesis')
  assert.equal(manifest.candidates[0].match_text, '你以為今天只是整理， 其實')
  assert.equal(manifest.candidates[0].source_anchors[0].line_start, 1)
  assert.equal(manifest.candidates[0].source_anchors[0].line_end, 2)
})

test('TXT candidate location 綁 scan-time paragraph，不得被跨空段的 phantom occurrence 劫持', (t) => {
  const { episodeDir } = fixture(t, 'ep79')
  write(episodeDir, 'draft.md', '今天只談財報。\n')
  write(episodeDir, 'EP79.逐字稿.txt', [
    '你以為甲',
    '',
    '其實乙。',
    '',
    '你以為甲',
    '其實丙。',
    '',
  ].join('\n'))
  const manifest = scanVoice05Candidates({ episodeDir })
  assert.equal(manifest.candidates.length, 1)
  assert.equal(manifest.candidates[0].match_text, '你以為甲其實')
  assert.equal(manifest.candidates[0].source_anchors[0].line_start, 5)
  assert.equal(manifest.candidates[0].source_anchors[0].line_end, 6)

  const actualReviews = validReviews(manifest)
  for (const review of actualReviews) {
    const judgment = review.judgments[0]
    judgment.reason = `${reviewerLens(review.reviewer.name)}，確認實際候選位於最後一段的連續兩行。`
    judgment.contrast = {
      x_anchor: reviewAnchor('contrast_x', 'EP79.逐字稿.txt', '你以為甲', 2),
      y_anchor: reviewAnchor('contrast_y', 'EP79.逐字稿.txt', '其實丙。'),
      relation: '最後一段的甲預期與丙結果形成可定位的反差關係。',
    }
  }
  linkPeers(actualReviews)
  const valid = validateVoice05Handoff({ episodeDir, manifest, reviewerReceipts: actualReviews })
  assert.equal(valid.ok, true, valid.errors.join('\n'))

  const phantomReviews = structuredClone(actualReviews)
  for (const review of phantomReviews) {
    review.judgments[0].contrast = {
      x_anchor: reviewAnchor('contrast_x', 'EP79.逐字稿.txt', '你以為甲', 1),
      y_anchor: reviewAnchor('contrast_y', 'EP79.逐字稿.txt', '其實乙。'),
      relation: '前面兩個不連續段落被錯拿來冒充最後一段候選的反差。',
    }
  }
  linkPeers(phantomReviews)
  const invalid = validateVoice05Handoff({ episodeDir, manifest, reviewerReceipts: phantomReviews })
  assert.equal(invalid.ok, false)
  assert.match(invalid.errors.join('\n'), /X\/Y 至少一側必須落在 candidate current unit/)
})

test('handoff 要求 current manifest、每位 reviewer exact coverage、peer SHA、agreement 與結構 anchor', (t) => {
  const { episodeDir } = fixture(t)
  write(episodeDir, 'draft.md', [
    '上週我們把華碩放進第四層，先觀察籌碼。',
    '',
    '表面上指數很穩，盤面其實已經換線。',
    '',
    '這一段是在覆述上週標籤：「別搶跑」。',
    '',
  ].join('\n'))
  const manifest = scanVoice05Candidates({ episodeDir })
  assert.equal(manifest.candidates.length, 2)
  const reviews = validReviews(manifest)
  const valid = validateVoice05Handoff({ episodeDir, manifest, reviewerReceipts: reviews })
  assert.equal(valid.ok, true, valid.errors.join('\n'))

  const identicalContrast = structuredClone(reviews)
  for (const review of identicalContrast) {
    const contrast = review.judgments.find((judgment) => judgment.disposition === 'supported_contrast_thesis')
    contrast.contrast.y_anchor = {
      ...structuredClone(contrast.contrast.x_anchor),
      role: 'contrast_y',
    }
  }
  linkPeers(identicalContrast)
  const identicalContrastResult = validateVoice05Handoff({
    episodeDir,
    manifest,
    reviewerReceipts: identicalContrast,
  })
  assert.equal(identicalContrastResult.ok, false)
  assert.match(identicalContrastResult.errors.join('\n'), /X\/Y 必須解析到不同 current location/)

  const swappedContrastRoles = structuredClone(reviews)
  for (const review of swappedContrastRoles) {
    const contrast = review.judgments.find((judgment) => judgment.disposition === 'supported_contrast_thesis')
    contrast.contrast.x_anchor.role = 'contrast_y'
    contrast.contrast.y_anchor.role = 'contrast_x'
  }
  linkPeers(swappedContrastRoles)
  const swappedRoleResult = validateVoice05Handoff({
    episodeDir,
    manifest,
    reviewerReceipts: swappedContrastRoles,
  })
  assert.equal(swappedRoleResult.ok, false)
  assert.match(swappedRoleResult.errors.join('\n'), /x_anchor\.role 必須是 contrast_x/)
  assert.match(swappedRoleResult.errors.join('\n'), /y_anchor\.role 必須是 contrast_y/)

  const remoteContrast = structuredClone(reviews)
  for (const review of remoteContrast) {
    const contrast = review.judgments.find((judgment) => judgment.disposition === 'supported_contrast_thesis')
    contrast.contrast.x_anchor = reviewAnchor(
      'contrast_x',
      'draft.md',
      '上週我們把華碩放進第四層',
    )
    contrast.contrast.y_anchor = reviewAnchor(
      'contrast_y',
      'draft.md',
      '先觀察籌碼',
    )
  }
  linkPeers(remoteContrast)
  const remoteContrastResult = validateVoice05Handoff({
    episodeDir,
    manifest,
    reviewerReceipts: remoteContrast,
  })
  assert.equal(remoteContrastResult.ok, false)
  assert.match(remoteContrastResult.errors.join('\n'), /X\/Y 至少一側必須落在 candidate current unit/)

  const missingCoverage = structuredClone(reviews)
  missingCoverage[1].judgments.pop()
  linkPeers(missingCoverage)
  const missingResult = validateVoice05Handoff({ episodeDir, manifest, reviewerReceipts: missingCoverage })
  assert.equal(missingResult.ok, false)
  assert.match(missingResult.errors.join('\n'), /各自精確覆蓋/)

  const noAnchor = structuredClone(reviews)
  for (const review of noAnchor) {
    const recap = review.judgments.find((judgment) => judgment.function === 'recap')
    recap.structural_anchors = []
  }
  linkPeers(noAnchor)
  const anchorResult = validateVoice05Handoff({ episodeDir, manifest, reviewerReceipts: noAnchor })
  assert.equal(anchorResult.ok, false)
  assert.match(anchorResult.errors.join('\n'), /recap_source/)

  const editorialEscape = structuredClone(reviews)
  for (const review of editorialEscape) {
    const recap = review.judgments.find((judgment) => judgment.function === 'recap')
    recap.disposition = 'editorial_rule'
    recap.function = null
    recap.structural_anchors = []
  }
  linkPeers(editorialEscape)
  const editorialResult = validateVoice05Handoff({ episodeDir, manifest, reviewerReceipts: editorialEscape })
  assert.equal(editorialResult.ok, false)
  assert.match(editorialResult.errors.join('\n'), /editorial_context/)

  const selfAnchoredEditorial = structuredClone(reviews)
  for (const review of selfAnchoredEditorial) {
    const recap = review.judgments.find((judgment) => judgment.function === 'recap')
    recap.disposition = 'editorial_rule'
    recap.function = null
    recap.structural_anchors = [
      reviewAnchor('editorial_context', 'draft.md', recap.quote),
    ]
  }
  linkPeers(selfAnchoredEditorial)
  const selfAnchoredResult = validateVoice05Handoff({
    episodeDir,
    manifest,
    reviewerReceipts: selfAnchoredEditorial,
  })
  assert.equal(selfAnchoredResult.ok, false)
  assert.match(selfAnchoredResult.errors.join('\n'), /editorial_context.*candidate.*跨行／跨 unit/)

  const disagreement = structuredClone(reviews)
  const directive = disagreement[1].judgments.find((judgment) => judgment.function === 'recap')
  directive.disposition = 'editorial_rule'
  directive.function = null
  directive.structural_anchors = []
  linkPeers(disagreement)
  const disagreementResult = validateVoice05Handoff({ episodeDir, manifest, reviewerReceipts: disagreement })
  assert.equal(disagreementResult.ok, false)
  assert.match(disagreementResult.errors.join('\n'), /verdict 不一致/)

  const badPeer = structuredClone(reviews)
  badPeer[0].peer_initial_reviews[0].sha256 = '0'.repeat(64)
  const peerResult = validateVoice05Handoff({ episodeDir, manifest, reviewerReceipts: badPeer })
  assert.equal(peerResult.ok, false)
  assert.match(peerResult.errors.join('\n'), /frozen payload SHA/)

  fs.appendFileSync(path.join(episodeDir, 'draft.md'), '\n無關但會改 current SHA 的補充。\n')
  const stale = validateVoice05Handoff({ episodeDir, manifest, reviewerReceipts: reviews })
  assert.equal(stale.ok, false)
  assert.match(stale.errors.join('\n'), /candidate manifest 與 current/)
})

test('handoff full discovery 不信 submitted manifest 自己宣告的 universe', (t) => {
  const { episodeDir } = fixture(t, 'ep51')
  write(episodeDir, 'draft.md', '今天只談財報，沒有候選。\n')
  write(episodeDir, 'cards/new-public-card.html', '<main><p>不要進場。</p></main>\n')

  // 模擬攻擊者只用 draft 產 manifest，整份新 public HTML 從 manifest 消失。
  const forgedManifest = scanVoice05Candidates({ episodeDir, artifactRels: ['draft.md'] })
  assert.deepEqual(forgedManifest.candidates, [])
  const forgedReviews = validReviews(forgedManifest)
  const result = validateVoice05Handoff({
    episodeDir,
    manifest: forgedManifest,
    reviewerReceipts: forgedReviews,
  })
  assert.equal(result.ok, false)
  assert.match(result.errors.join('\n'), /candidate manifest 與 current/)
  assert.match(result.errors.join('\n'), /各自精確覆蓋/)
})

test('rewrite candidate 阻擋 handoff；zero candidate 仍可由兩份空 structured receipt 完整簽核', (t) => {
  const directiveFixture = fixture(t, 'ep49')
  write(directiveFixture.episodeDir, 'draft.md', '你別買。\n')
  const directiveManifest = scanVoice05Candidates({ episodeDir: directiveFixture.episodeDir })
  const directiveReviews = validReviews(directiveManifest)
  for (const review of directiveReviews) {
    const judgment = review.judgments[0]
    judgment.disposition = 'current_audience_directive'
    judgment.decision = 'rewrite'
    judgment.function = null
    judgment.reason = `${review.reviewer.name} 判定這是對 current audience 下交易指令，必須重寫。`
    judgment.structural_anchors = []
  }
  linkPeers(directiveReviews)
  const blocked = validateVoice05Handoff({
    episodeDir: directiveFixture.episodeDir,
    manifest: directiveManifest,
    reviewerReceipts: directiveReviews,
  })
  assert.equal(blocked.ok, false)
  assert.match(blocked.errors.join('\n'), /仍需 rewrite/)
  assert.doesNotMatch(blocked.errors.join('\n'), /asr_garble 必須有/)

  const fakeGarble = structuredClone(directiveReviews)
  for (const review of fakeGarble) review.judgments[0].disposition = 'asr_garble'
  linkPeers(fakeGarble)
  const fakeGarbleResult = validateVoice05Handoff({
    episodeDir: directiveFixture.episodeDir,
    manifest: directiveManifest,
    reviewerReceipts: fakeGarble,
  })
  assert.equal(fakeGarbleResult.ok, false)
  assert.match(fakeGarbleResult.errors.join('\n'), /current SRT cue\/timestamp binding/)

  const emptyFixture = fixture(t, 'ep50')
  write(emptyFixture.episodeDir, 'draft.md', '今天只交付一份財報解讀。\n')
  const emptyManifest = scanVoice05Candidates({ episodeDir: emptyFixture.episodeDir })
  const emptyReviews = validReviews(emptyManifest)
  assert.deepEqual(emptyReviews.map((review) => review.judgments), [[], []])
  const emptyResult = validateVoice05Handoff({
    episodeDir: emptyFixture.episodeDir,
    manifest: emptyManifest,
    reviewerReceipts: emptyReviews,
  })
  assert.equal(emptyResult.ok, true, emptyResult.errors.join('\n'))

  const weakenedReviewerCount = validateVoice05Handoff({
    episodeDir: emptyFixture.episodeDir,
    manifest: emptyManifest,
    reviewerReceipts: [],
    requiredReviewerCount: 0,
  })
  assert.equal(weakenedReviewerCount.ok, false)
  assert.match(weakenedReviewerCount.errors.join('\n'), /requiredReviewerCount 必須是至少 2/)
})

test('first_person_self_strategy 要有外部 typed anchor 與第一人稱策略 marker', (t) => {
  const { episodeDir } = fixture(t, 'ep55')
  write(episodeDir, 'draft.md', [
    '我目前不做短線，會等財報。',
    '',
    '他的做法是等財報。',
    '',
    '我的做法是不要進場。',
    '',
  ].join('\n'))
  const manifest = scanVoice05Candidates({ episodeDir })
  assert.equal(manifest.candidates.length, 1)
  const reviews = validReviews(manifest)
  for (const review of reviews) {
    const judgment = review.judgments[0]
    judgment.disposition = 'first_person_self_strategy'
    judgment.decision = 'retain'
    judgment.function = null
    judgment.reason = `${reviewerLens(review.reviewer.name)}，確認這句延續前段第一人稱策略，只描述講者自己的條件。`
    judgment.contrast = null
    judgment.structural_anchors = [
      reviewAnchor('self_strategy_context', 'draft.md', '我目前不做短線，會等財報。'),
    ]
  }
  linkPeers(reviews)
  const valid = validateVoice05Handoff({ episodeDir, manifest, reviewerReceipts: reviews })
  assert.equal(valid.ok, true, valid.errors.join('\n'))

  const missingEvidence = structuredClone(reviews)
  for (const review of missingEvidence) review.judgments[0].structural_anchors = []
  linkPeers(missingEvidence)
  const missingResult = validateVoice05Handoff({
    episodeDir,
    manifest,
    reviewerReceipts: missingEvidence,
  })
  assert.equal(missingResult.ok, false)
  assert.match(missingResult.errors.join('\n'), /缺 self_strategy_context current anchor/)

  const thirdPersonEvidence = structuredClone(reviews)
  for (const review of thirdPersonEvidence) {
    review.judgments[0].structural_anchors = [
      reviewAnchor('self_strategy_context', 'draft.md', '他的做法是等財報。'),
    ]
  }
  linkPeers(thirdPersonEvidence)
  const thirdPersonResult = validateVoice05Handoff({
    episodeDir,
    manifest,
    reviewerReceipts: thirdPersonEvidence,
  })
  assert.equal(thirdPersonResult.ok, false)
  assert.match(thirdPersonResult.errors.join('\n'), /缺可檢查的第一人稱策略 marker/)

  const selfAnchored = structuredClone(reviews)
  for (const review of selfAnchored) {
    review.judgments[0].structural_anchors = [
      reviewAnchor('self_strategy_context', 'draft.md', '我的做法是不要進場。'),
    ]
  }
  linkPeers(selfAnchored)
  const selfAnchoredResult = validateVoice05Handoff({
    episodeDir,
    manifest,
    reviewerReceipts: selfAnchored,
  })
  assert.equal(selfAnchoredResult.ok, false)
  assert.match(selfAnchoredResult.errors.join('\n'), /self_strategy_context.*candidate.*跨行／跨 unit/)
})

test('duplicate reviewer、漂移 quote、transition 假錨點與同句 occurrence 都有 mutation killer', (t) => {
  const { episodeDir } = fixture(t, 'ep53')
  write(episodeDir, 'draft.md', [
    '前段先交代市場背景。',
    '',
    '不要進場。',
    '',
    '中段補上判斷條件。',
    '',
    '不要進場。',
    '',
    '後段收束成風險情境。',
    '',
  ].join('\n'))
  const manifest = scanVoice05Candidates({ episodeDir })
  assert.equal(manifest.candidates.length, 2)
  assert.equal(new Set(manifest.candidates.map((candidate) => candidate.candidate_id)).size, 2)

  const transitionReviews = validReviews(manifest)
  for (const review of transitionReviews) {
    for (const [index, judgment] of review.judgments.entries()) {
      judgment.disposition = 'quoted_label_or_recap'
      judgment.decision = 'retain'
      judgment.function = 'transition'
      judgment.reason = `${reviewerLens(review.reviewer.name)}，第 ${index + 1} 個候選承接相鄰背景並導向下一段。`
      judgment.contrast = null
      judgment.structural_anchors = index === 0
        ? [
            reviewAnchor('transition_from', 'draft.md', '前段先交代市場背景。'),
            reviewAnchor('transition_to', 'draft.md', '中段補上判斷條件。'),
          ]
        : [
            reviewAnchor('transition_from', 'draft.md', '中段補上判斷條件。'),
            reviewAnchor('transition_to', 'draft.md', '後段收束成風險情境。'),
          ]
    }
  }
  linkPeers(transitionReviews)
  const valid = validateVoice05Handoff({
    episodeDir,
    manifest,
    reviewerReceipts: transitionReviews,
  })
  assert.equal(valid.ok, true, valid.errors.join('\n'))

  const farPair = structuredClone(transitionReviews)
  for (const review of farPair) {
    for (const judgment of review.judgments) {
      judgment.structural_anchors = [
        reviewAnchor('transition_from', 'draft.md', '前段先交代市場背景。'),
        reviewAnchor('transition_to', 'draft.md', '後段收束成風險情境。'),
      ]
    }
  }
  linkPeers(farPair)
  const farPairResult = validateVoice05Handoff({
    episodeDir,
    manifest,
    reviewerReceipts: farPair,
  })
  assert.equal(farPairResult.ok, false)
  assert.match(farPairResult.errors.join('\n'), /同 surface 前後各距 1–2 units/)

  const duplicatedReviewer = structuredClone(transitionReviews)
  duplicatedReviewer[1].reviewer = structuredClone(duplicatedReviewer[0].reviewer)
  linkPeers(duplicatedReviewer)
  const duplicateResult = validateVoice05Handoff({
    episodeDir,
    manifest,
    reviewerReceipts: duplicatedReviewer,
  })
  assert.equal(duplicateResult.ok, false)
  assert.match(duplicateResult.errors.join('\n'), /不同人/)
  assert.match(duplicateResult.errors.join('\n'), /不同 model family/)

  const invisibleDuplicateReviewer = structuredClone(transitionReviews)
  invisibleDuplicateReviewer[1].reviewer.name = 'Claude\uFE0F'
  linkPeers(invisibleDuplicateReviewer)
  const invisibleDuplicateResult = validateVoice05Handoff({
    episodeDir,
    manifest,
    reviewerReceipts: invisibleDuplicateReviewer,
  })
  assert.equal(invisibleDuplicateResult.ok, false)
  assert.match(invisibleDuplicateResult.errors.join('\n'), /不同人/)

  const sameKnownFamily = structuredClone(transitionReviews)
  sameKnownFamily[0].reviewer.model = 'claude-opus'
  sameKnownFamily[1].reviewer.model = 'claude-sonnet'
  linkPeers(sameKnownFamily)
  const sameKnownFamilyResult = validateVoice05Handoff({
    episodeDir,
    manifest,
    reviewerReceipts: sameKnownFamily,
  })
  assert.equal(sameKnownFamilyResult.ok, false)
  assert.doesNotMatch(sameKnownFamilyResult.errors.join('\n'), /不同人/)
  assert.match(sameKnownFamilyResult.errors.join('\n'), /不同 model family/)

  for (const [label, models] of [
    ['unknown aliases', ['sol', 'luna']],
    ['spoofed prefix', ['fake-claude', 'qwen3']],
    ['ambiguous providers', ['qwen-claude', 'claude-opus']],
    ['null model', [null, 'qwen3']],
  ]) {
    const invalidModels = structuredClone(transitionReviews)
    invalidModels[0].reviewer.model = models[0]
    invalidModels[1].reviewer.model = models[1]
    linkPeers(invalidModels)
    const invalidModelResult = validateVoice05Handoff({
      episodeDir,
      manifest,
      reviewerReceipts: invalidModels,
    })
    assert.equal(invalidModelResult.ok, false, label)
    assert.match(
      invalidModelResult.errors.join('\n'),
      /anchored 且只能解析到一個 known provider family/,
      label,
    )
  }

  const duplicateReason = structuredClone(transitionReviews)
  duplicateReason[0].judgments[0].reason = '逐句核對後，這是完全相同的共用理由，沒有額外差異。'
  duplicateReason[0].judgments[1].reason = '逐句 核對後：這是完全相同的共用理由，沒有額外差異！'
  linkPeers(duplicateReason)
  const duplicateReasonResult = validateVoice05Handoff({
    episodeDir,
    manifest,
    reviewerReceipts: duplicateReason,
  })
  assert.equal(duplicateReasonResult.ok, false)
  assert.match(duplicateReasonResult.errors.join('\n'), /不得跨 candidate 重用.*reason/)

  const invisibleDuplicateReason = structuredClone(transitionReviews)
  invisibleDuplicateReason[0].judgments[0].reason = '逐句核對後，這是完全相同的共用理由，沒有額外差異。'
  invisibleDuplicateReason[0].judgments[1].reason = '逐句核對後，這是完\uFE0F全相同的共用理由，沒有額外差異。'
  linkPeers(invisibleDuplicateReason)
  const invisibleDuplicateReasonResult = validateVoice05Handoff({
    episodeDir,
    manifest,
    reviewerReceipts: invisibleDuplicateReason,
  })
  assert.equal(invisibleDuplicateReasonResult.ok, false)
  assert.match(invisibleDuplicateReasonResult.errors.join('\n'), /不得跨 candidate 重用.*reason/)

  const crossReviewerCopy = structuredClone(transitionReviews)
  crossReviewerCopy[0].judgments[0].reason = 'Claude 核對後，這個候選有相同的複製理由。'
  crossReviewerCopy[1].judgments[0].reason = 'Qwen 核對後：這個候選有相同的複製理由！'
  linkPeers(crossReviewerCopy)
  const crossReviewerCopyResult = validateVoice05Handoff({
    episodeDir,
    manifest,
    reviewerReceipts: crossReviewerCopy,
  })
  assert.equal(crossReviewerCopyResult.ok, false)
  assert.match(crossReviewerCopyResult.errors.join('\n'), /reviewers 不得提交.*完全相同.*reason/)

  const invisibleCrossReviewerCopy = structuredClone(transitionReviews)
  invisibleCrossReviewerCopy[0].judgments[0].reason = 'Claude 核對後，這個候選有相同的複製理由。'
  invisibleCrossReviewerCopy[1].judgments[0].reason = 'Qwen 核對後，這個候選有相同的複\uFE0F製理由。'
  linkPeers(invisibleCrossReviewerCopy)
  const invisibleCrossReviewerCopyResult = validateVoice05Handoff({
    episodeDir,
    manifest,
    reviewerReceipts: invisibleCrossReviewerCopy,
  })
  assert.equal(invisibleCrossReviewerCopyResult.ok, false)
  assert.match(invisibleCrossReviewerCopyResult.errors.join('\n'), /reviewers 不得提交.*完全相同.*reason/)

  const overlappingReviewerNames = structuredClone(transitionReviews)
  overlappingReviewerNames[0].reviewer = { name: 'Claude', model: 'claude-opus' }
  overlappingReviewerNames[1].reviewer = { name: 'Claude Two', model: 'qwen3' }
  overlappingReviewerNames[0].judgments[0].reason = 'Claude 核對後，這個候選是同一份完整理由。'
  overlappingReviewerNames[1].judgments[0].reason = 'Claude--  Two 核對後，這個候選是同一份完整理由。'
  linkPeers(overlappingReviewerNames)
  const overlappingReviewerNamesResult = validateVoice05Handoff({
    episodeDir,
    manifest,
    reviewerReceipts: overlappingReviewerNames,
  })
  assert.equal(overlappingReviewerNamesResult.ok, false)
  assert.match(overlappingReviewerNamesResult.errors.join('\n'), /reviewers 不得提交.*完全相同.*reason/)

  const driftedQuote = structuredClone(transitionReviews)
  driftedQuote[0].judgments[0].quote = 'current artifact 找不到的句子。'
  linkPeers(driftedQuote)
  const quoteResult = validateVoice05Handoff({
    episodeDir,
    manifest,
    reviewerReceipts: driftedQuote,
  })
  assert.equal(quoteResult.ok, false)
  assert.match(quoteResult.errors.join('\n'), /quote 與 current candidate 不符/)

  const missingSide = structuredClone(transitionReviews)
  for (const review of missingSide) {
    review.judgments[0].structural_anchors = [
      reviewAnchor('transition_from', 'draft.md', '前段先交代市場背景。'),
    ]
  }
  linkPeers(missingSide)
  const missingSideResult = validateVoice05Handoff({
    episodeDir,
    manifest,
    reviewerReceipts: missingSide,
  })
  assert.equal(missingSideResult.ok, false)
  assert.match(missingSideResult.errors.join('\n'), /transition_to/)

  const sameSide = structuredClone(transitionReviews)
  for (const review of sameSide) {
    review.judgments[0].structural_anchors = [
      reviewAnchor('transition_from', 'draft.md', '前段先交代市場背景。'),
      reviewAnchor('transition_to', 'draft.md', '前段先交代市場背景。'),
    ]
  }
  linkPeers(sameSide)
  const sameSideResult = validateVoice05Handoff({
    episodeDir,
    manifest,
    reviewerReceipts: sameSide,
  })
  assert.equal(sameSideResult.ok, false)
  assert.match(sameSideResult.errors.join('\n'), /同 surface 前後各距 1–2 units/)
})
