import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

const source = path.join(path.dirname(fileURLToPath(import.meta.url)), 'check-shorts.mjs')
const policySource = path.join(path.dirname(fileURLToPath(import.meta.url)), 'shorts-policy.json')
const canonicalSource = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'short-video-tagging.md')
const timelineHelperSource = path.join(path.dirname(fileURLToPath(import.meta.url)), 'lib', 'shorts-audio-timeline.mjs')

function runCase(seconds, ultrashort = undefined, {
  episode = 'ep99',
  firstOverrides = {},
  withSkippedDecision = false,
  shortsMetaOverrides = {},
  clipCount = 3,
  audioReceiptMode = 'valid',
  timingCuesTransform = (cues) => cues,
  followingCues = [3, 4, 2],
  keepSegmentsOverride,
} = {}) {
  const root = mkdtempSync(path.join(tmpdir(), 'check-shorts-'))
  try {
    const tools = path.join(root, 'tools')
    const lib = path.join(tools, 'lib')
    const ep = path.join(root, episode)
    mkdirSync(tools)
    mkdirSync(lib)
    mkdirSync(ep)
    copyFileSync(source, path.join(tools, 'check-shorts.mjs'))
    copyFileSync(policySource, path.join(tools, 'shorts-policy.json'))
    copyFileSync(timelineHelperSource, path.join(lib, 'shorts-audio-timeline.mjs'))
    const durations = [seconds, 60, 60, 60]
    const timingCues = timingCuesTransform(durations.map((dur, i) => ({
      i: i + 1,
      at: `0${i}:00`,
      start: i * 100,
      end: i * 100 + dur,
      dur,
      text: `測試句${i + 1}`,
    })))
    const timingRaw = JSON.stringify({
      episode,
      source_srt: `${episode}/${episode}.srt`,
      cues: timingCues,
    })
    writeFileSync(path.join(ep, 'transcript-timing.json'), timingRaw)
    const srtRaw = '1\n00:00:00,000 --> 00:01:00,000\n測試句1\n'
    const sourceAudio = Buffer.from('fixture source audio')
    const outputAudio = Buffer.from('fixture formal audio')
    writeFileSync(path.join(ep, `${episode}.srt`), srtRaw)
    writeFileSync(path.join(ep, `${episode}.wav`), sourceAudio)
    writeFileSync(path.join(ep, `${episode}.mp3`), outputAudio)
    const sourceSha = createHash('sha256').update(sourceAudio).digest('hex')
    const outputSha = createHash('sha256').update(outputAudio).digest('hex')
    const keepSegments = keepSegmentsOverride ?? (audioReceiptMode === 'unmapped'
      ? [[0, 50], [100, 400]]
      : audioReceiptMode === 'crossing-cue'
        ? [[0, 30], [40, 400]]
        : [[0, 400]])
    const filterSegments = audioReceiptMode === 'tampered-map' ? [[0, 400]] : keepSegments
    const keptDuration = keepSegments.reduce((sum, [from, to]) => sum + to - from, 0)
    const filterScriptRaw = `${filterSegments
      .map(([from, to], index) => `[0:a]atrim=${from}:${to},asetpts=PTS-STARTPTS[a${index}]`)
      .join(';')};${filterSegments.map((_, index) => `[a${index}]`).join('')}concat=n=${filterSegments.length}:v=0:a=1[cat];[cat]loudnorm[out]\n`
    const filterScriptRel = `${episode}/${episode}-audio-edit-filter.txt`
    if (audioReceiptMode !== 'missing-filter') writeFileSync(path.join(ep, `${episode}-audio-edit-filter.txt`), filterScriptRaw)
    if (audioReceiptMode === 'tampered-map') keepSegments[0] = [0.1, 400.1]
    const editReceiptRaw = `${JSON.stringify({
      schema_version: 'audio-edit-receipt/v2',
      episode,
      source_timeline: {
        rel: `${episode}/transcript-timing.json`,
        sha256: createHash('sha256').update(timingRaw).digest('hex'),
        bytes: Buffer.byteLength(timingRaw),
      },
      source_srt: {
        rel: `${episode}/${episode}.srt`,
        sha256: createHash('sha256').update(srtRaw).digest('hex'),
        bytes: Buffer.byteLength(srtRaw),
      },
      source: { rel: `${episode}/${episode}.wav`, sha256: sourceSha, bytes: sourceAudio.length, duration_seconds: 500 },
      output: { rel: `${episode}/${episode}.mp3`, sha256: outputSha, bytes: outputAudio.length, duration_seconds: keptDuration, container_start_seconds: 0 },
      filter_script: {
        rel: filterScriptRel,
        sha256: createHash('sha256').update(filterScriptRaw).digest('hex'),
        bytes: Buffer.byteLength(filterScriptRaw),
      },
      keep_segments: keepSegments,
      kept_duration_seconds: keptDuration,
      filter_chain: audioReceiptMode === 'filter-chain-substring' ? '0' : 'loudnorm',
      encoder: { codec: 'fixture' },
    }, null, 2)}\n`
    if (audioReceiptMode !== 'missing') writeFileSync(path.join(ep, 'audio-edit-receipt.json'), editReceiptRaw)
    writeFileSync(path.join(ep, 'recording-binding.json'), `${JSON.stringify({
      episode: episode.toUpperCase(),
      audio: audioReceiptMode === 'swapped'
        ? { rel: `${episode}/${episode}.wav`, sha256: sourceSha, bytes: sourceAudio.length, duration_seconds: keptDuration }
        : { rel: `${episode}/${episode}.mp3`, sha256: outputSha, bytes: outputAudio.length, duration_seconds: Math.round(keptDuration) },
    })}\n`)
    const first = {
      n: 1,
      title: '測試一',
      type: '認錯',
      from_cue: 1,
      to_cue: 1,
      subject_cue: 1,
      answer_cue: 1,
      closing_cue: 1,
      cuts: [],
      evidence: [
        { kind: 'price', cue: 1, quote: '測試句1' },
        { kind: 'mechanism', cue: 1, quote: '試句1' },
      ],
      final_seconds: seconds,
      ...firstOverrides,
    }
    if (ultrashort !== undefined) first.ultrashort = ultrashort
    writeFileSync(path.join(ep, 'shorts.json'), JSON.stringify({
      episode,
      contract_version: Number(episode.slice(2)) >= 48 ? 'shorts-selection/v3' : 'shorts-selection/v2',
      transcript_timing_sha256: createHash('sha256').update(timingRaw).digest('hex'),
      ...(Number(episode.slice(2)) >= 48 ? {
        audio_edit_receipt: {
          rel: `${episode}/audio-edit-receipt.json`,
          sha256: createHash('sha256').update(editReceiptRaw).digest('hex'),
        },
      } : {}),
      ...shortsMetaOverrides,
      clips: [first, ...followingCues.slice(0, clipCount - 1).map((cue, index) => ({
        n: index + 2,
        title: `測試${index + 2}`,
        type: '認錯',
        from_cue: cue,
        to_cue: cue,
        subject_cue: cue,
        answer_cue: cue,
        closing_cue: cue,
        cuts: [],
        evidence: [
          { kind: 'price', cue, quote: `測試句${cue}` },
          { kind: 'mechanism', cue, quote: `試句${cue}` },
        ],
        final_seconds: 60,
      }))],
    }))
    if (withSkippedDecision) {
      writeFileSync(path.join(ep, 'shorts-skipped.json'), JSON.stringify({
        episode,
        decided_by: '測試者',
        decided_at: '2026-08-23',
        reason: '這是一個有效但與 shorts.json 矛盾的決定',
      }))
    }
    if (audioReceiptMode === 'stale-output') writeFileSync(path.join(ep, `${episode}.mp3`), 'swapped after receipt')
    if (audioReceiptMode === 'stale-filter') writeFileSync(path.join(ep, `${episode}-audio-edit-filter.txt`), `${filterScriptRaw}# stale\n`)
    return spawnSync(process.execPath, [path.join(tools, 'check-shorts.mjs'), episode], { encoding: 'utf8' })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

test('普通片 59 秒仍擋', () => assert.notEqual(runCase(59).status, 0))

function runAnchorCuts({ episode = 'ep99', cuts = [{ cue: 2, whole: true }, { cue: 5, whole: true }], finalSeconds = 64, keepSegmentsOverride } = {}) {
  return runCase(finalSeconds, undefined, {
    episode,
    clipCount: 2,
    followingCues: [10],
    keepSegmentsOverride,
    timingCuesTransform: () => [
      [1, 0, 2], [2, 4, 12], [3, 12, 64], [4, 64, 70],
      [5, 70, 78], [6, 78, 80], [10, 200, 260],
    ].map(([i, start, end]) => ({ i, start, end, dur: end - start, text: `測試句${i}` })),
    firstOverrides: {
      from_cue: 1, to_cue: 6, subject_cue: 3, answer_cue: 3, closing_cue: 4,
      cuts, final_seconds: finalSeconds,
    },
  })
}

test('v2/v3 semantic anchors and closing tail use the whole-cut clip timeline', () => {
  for (const episode of ['ep47', 'ep99']) {
    const result = runAnchorCuts({ episode })
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`)
  }
})

test('source keep-map gaps and shorts whole cuts are composed without double subtraction', () => {
  const result = runAnchorCuts({ keepSegmentsOverride: [[0, 2], [4, 400]], finalSeconds: 62 })
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`)
})

test('retained material still triggers the unchanged eight-second anchor and tail limits', () => {
  const result = runAnchorCuts({ cuts: [], finalSeconds: 80 })
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /主角在第 12\.0s，超過前 8s/)
  assert.match(result.stderr, /答案在第 12\.0s，超過前 8s/)
  assert.match(result.stderr, /收尾後還拖了 10\.0s，超過 8s/)
})

test('partial cuts cannot use estimated text duration to pass semantic timing gates', () => {
  const result = runAnchorCuts({ cuts: [{ cue: 2, text: '測試' }, { cue: 5, text: '測試' }], finalSeconds: 72 })
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /答案在第 12\.0s/)
  assert.match(result.stderr, /收尾後還拖了 10\.0s/)
})
test('普通片 27 與 31 秒仍擋', () => {
  assert.notEqual(runCase(27).status, 0)
  assert.notEqual(runCase(31).status, 0)
})
test('明示超短版 27 與 31 秒放行', () => {
  assert.equal(runCase(27, true).status, 0)
  assert.equal(runCase(31, true).status, 0)
})
test('明示超短版 19.99 秒仍擋', () => assert.notEqual(runCase(19.99, true).status, 0))
test('60 秒以上不得濫用超短版旗標', () => assert.notEqual(runCase(66, true).status, 0))
test('ultrashort 只接受 boolean true', () => assert.notEqual(runCase(27, 'true').status, 0))

test('2 支合格素材可過，不再為了舊 3 支下限補爛片', () => {
  const result = runCase(60, undefined, { clipCount: 2 })
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`)
})

test('判準反差是 shorts-policy 的合法型別', () => {
  const result = runCase(60, undefined, {
    clipCount: 2,
    firstOverrides: { type: '判準反差' },
  })
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`)
})

test('short-video canonical 的型別計數與 typed policy 一致', () => {
  const policy = JSON.parse(readFileSync(policySource, 'utf8'))
  const canonical = readFileSync(canonicalSource, 'utf8')
  assert.equal(policy.types.length, 7)
  assert.match(canonical, /\| 型別 \| 必須是七型之一 \|/)
  assert.match(canonical, /優先七型：\*\*比喻／認錯／白話教學／預言兌現／族群反差／判準反差／操作紀律\*\*/)
})

test('1 支不能用空 clips 邏輯混過，應改走具名 skip', () => {
  const result = runCase(60, undefined, { clipCount: 1 })
  assert.notEqual(result.status, 0, `${result.stdout}\n${result.stderr}`)
  assert.match(result.stderr, /規範要求 2-4 支/)
})

test('subject_cue 在片段起點之前不得假綠', () => {
  const result = runCase(60, undefined, {
    firstOverrides: { from_cue: 2, to_cue: 2, subject_cue: 1, answer_cue: 2, closing_cue: 2, evidence: [
      { kind: 'price', cue: 2, quote: '測試句2' },
      { kind: 'mechanism', cue: 2, quote: '試句2' },
    ], final_seconds: 60 },
  })
  assert.notEqual(result.status, 0, `${result.stdout}\n${result.stderr}`)
  assert.match(result.stderr, /subject_cue 1 不在片段窗 2-2 內/)
})

test('answer_cue 晚於 8 秒必須判紅，不能把任意 hook 當答案', () => {
  const result = runCase(60, undefined, {
    firstOverrides: { from_cue: 1, to_cue: 2, subject_cue: 1, answer_cue: 2, closing_cue: 2, evidence: [
      { kind: 'price', cue: 1, quote: '測試句1' },
      { kind: 'mechanism', cue: 2, quote: '測試句2' },
    ], final_seconds: 160 },
  })
  assert.notEqual(result.status, 0, `${result.stdout}\n${result.stderr}`)
  assert.match(result.stderr, /答案在第 100\.0s，超過前 8s/)
})

test('free-string evidence 不得假裝已綁 current cue', () => {
  const result = runCase(60, undefined, { firstOverrides: { evidence: ['一', '二'] } })
  assert.notEqual(result.status, 0, `${result.stdout}\n${result.stderr}`)
  assert.match(result.stderr, /必須是 \{kind,cue,quote\}/)
})

test('evidence quote 被剪掉後必須判紅', () => {
  const result = runCase(70, undefined, { firstOverrides: {
    cuts: [{ cue: 1, text: '測試' }],
    evidence: [
      { kind: 'price', cue: 1, quote: '測試' },
      { kind: 'mechanism', cue: 1, quote: '句1' },
    ],
  } })
  assert.notEqual(result.status, 0, `${result.stdout}\n${result.stderr}`)
  assert.match(result.stderr, /quote 不在 current 未刪原句/)
})

test('duplicate partial cut 不得把超長片重複扣秒成假合格', () => {
  const result = runCase(180, undefined, { firstOverrides: {
    cuts: [{ cue: 1, text: '測' }, { cue: 1, text: '測' }],
    evidence: [
      { kind: 'price', cue: 1, quote: '試句1' },
      { kind: 'mechanism', cue: 1, quote: '句1' },
    ],
    final_seconds: 90,
  } })
  assert.notEqual(result.status, 0, `${result.stdout}\n${result.stderr}`)
  assert.match(result.stderr, /partial cut「測」重複/u)
})

test('字幕覆寫必須 exact 綁 current cue，不能在逐字稿重轉後漂移', () => {
  const valid = runCase(60, undefined, { firstOverrides: {
    caption_overrides: [{ cue: 1, source_text: '測試句1', display_text: '測試句一', reason_ref: 'recording-corrections.md §1' }],
  } })
  assert.equal(valid.status, 0, `${valid.stdout}\n${valid.stderr}`)
  const drifted = runCase(60, undefined, { firstOverrides: {
    caption_overrides: [{ cue: 1, source_text: '舊逐字稿', display_text: '測試句一', reason_ref: 'recording-corrections.md §1' }],
  } })
  assert.notEqual(drifted.status, 0, `${drifted.stdout}\n${drifted.stderr}`)
  assert.match(drifted.stderr, /source_text 與 current cue 1 不一致/)
})

test('編號或時間順序漂移必須判紅', () => {
  const result = runCase(60, undefined, { firstOverrides: { n: 2 } })
  assert.notEqual(result.status, 0, `${result.stdout}\n${result.stderr}`)
  assert.match(result.stderr, /n 連續為 1,2,3/)
})

test('shorts.json 與 shorts-skipped.json 同時存在必須判紅', () => {
  const result = runCase(60, undefined, { withSkippedDecision: true })
  assert.notEqual(result.status, 0, `${result.stdout}\n${result.stderr}`)
  assert.match(result.stderr, /同時存在 shorts\.json 與 shorts-skipped\.json/)
})

test('shorts.json 必須綁定當前 transcript-timing，重轉後舊選段不得假綠', () => {
  const result = runCase(60, undefined, {
    shortsMetaOverrides: { transcript_timing_sha256: '0'.repeat(64) },
  })
  assert.notEqual(result.status, 0, `${result.stdout}\n${result.stderr}`)
  assert.match(result.stderr, /transcript_timing_sha256 與 current transcript-timing\.json 不符/)
})

test('shorts.json 必須綁定當集 episode', () => {
  const result = runCase(60, undefined, { shortsMetaOverrides: { episode: 'ep98' } })
  assert.notEqual(result.status, 0, `${result.stdout}\n${result.stderr}`)
  assert.match(result.stderr, /episode 必須是 ep99/)
})

test('EP42／44／45 legacy 可缺 episode、contract_version 與 transcript hash', () => {
  for (const episode of ['ep42', 'ep44', 'ep45']) {
    const result = runCase(60, undefined, {
      episode,
      shortsMetaOverrides: {
        episode: undefined,
        contract_version: undefined,
        transcript_timing_sha256: undefined,
      },
    })
    assert.equal(result.status, 0, `${episode}\n${result.stdout}\n${result.stderr}`)
    assert.match(result.stdout, /（legacy；/)
  }
})

test('legacy 即使可缺新綁定，既有 mechanics 錯誤仍必須判紅', () => {
  const result = runCase(60, undefined, {
    episode: 'ep45',
    shortsMetaOverrides: {
      episode: undefined,
      contract_version: undefined,
      transcript_timing_sha256: undefined,
    },
    firstOverrides: { type: '不存在的型別' },
  })
  assert.notEqual(result.status, 0, `${result.stdout}\n${result.stderr}`)
  assert.match(result.stderr, /type「不存在的型別」不在允許型別/)
})

test('legacy 若已有 episode 或 transcript hash，錯值仍不得假綠', () => {
  const wrongEpisode = runCase(60, undefined, {
    episode: 'ep45',
    shortsMetaOverrides: {
      contract_version: undefined,
      transcript_timing_sha256: undefined,
      episode: 'ep44',
    },
  })
  assert.notEqual(wrongEpisode.status, 0, `${wrongEpisode.stdout}\n${wrongEpisode.stderr}`)
  assert.match(wrongEpisode.stderr, /episode 必須是 ep45/)

  const wrongTiming = runCase(60, undefined, {
    episode: 'ep45',
    shortsMetaOverrides: {
      contract_version: undefined,
      transcript_timing_sha256: '0'.repeat(64),
    },
  })
  assert.notEqual(wrongTiming.status, 0, `${wrongTiming.stdout}\n${wrongTiming.stderr}`)
  assert.match(wrongTiming.stderr, /transcript_timing_sha256 與 current transcript-timing\.json 不符/)
})

test('EP47 起缺 episode 或 transcript hash 必須 fail closed', () => {
  const missingEpisode = runCase(60, undefined, {
    episode: 'ep47',
    shortsMetaOverrides: { episode: undefined },
  })
  assert.notEqual(missingEpisode.status, 0, `${missingEpisode.stdout}\n${missingEpisode.stderr}`)
  assert.match(missingEpisode.stderr, /episode 必須是 ep47（現在是 缺欄）/)

  const missingTiming = runCase(60, undefined, {
    episode: 'ep47',
    shortsMetaOverrides: { transcript_timing_sha256: undefined },
  })
  assert.notEqual(missingTiming.status, 0, `${missingTiming.stdout}\n${missingTiming.stderr}`)
  assert.match(missingTiming.stderr, /transcript_timing_sha256 與 current transcript-timing\.json 不符/)
})

test('EP47 維持 v2，不因 EP48 正式音檔 gate 假紅', () => {
  const result = runCase(60, undefined, { episode: 'ep47', audioReceiptMode: 'missing' })
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`)
  assert.match(result.stdout, /v2 主角／前 8 秒答案/)
})

test('EP48 起缺 audio-edit-receipt 必須 fail closed', () => {
  const result = runCase(60, undefined, { audioReceiptMode: 'missing' })
  assert.notEqual(result.status, 0, `${result.stdout}\n${result.stderr}`)
  assert.match(result.stderr, /缺 ep99\/audio-edit-receipt\.json/)
})

test('shorts 綁定 stale audio-edit-receipt SHA 必須判紅', () => {
  const result = runCase(60, undefined, {
    shortsMetaOverrides: {
      audio_edit_receipt: { rel: 'ep99/audio-edit-receipt.json', sha256: '0'.repeat(64) },
    },
  })
  assert.notEqual(result.status, 0, `${result.stdout}\n${result.stderr}`)
  assert.match(result.stderr, /audio_edit_receipt\.sha256 與 current audio-edit-receipt\.json 不符/)
})

test('EP48 起 filter script 必須是 current episode-local bound artifact', () => {
  const result = runCase(60, undefined, { audioReceiptMode: 'missing-filter' })
  assert.notEqual(result.status, 0, `${result.stdout}\n${result.stderr}`)
  assert.match(result.stderr, /filter_script.*檔案不存在/)
})

test('filter script 漂移必須判紅', () => {
  const result = runCase(60, undefined, { audioReceiptMode: 'stale-filter' })
  assert.notEqual(result.status, 0, `${result.stdout}\n${result.stderr}`)
  assert.match(result.stderr, /filter_script\.(?:bytes|sha256) 與 current 檔案不符/)
})

test('receipt.filter_chain 只在 script 內出現仍不得冒充 exact actual chain', () => {
  const result = runCase(60, undefined, { audioReceiptMode: 'filter-chain-substring' })
  assert.notEqual(result.status, 0, `${result.stdout}\n${result.stderr}`)
  assert.match(result.stderr, /filter_chain 必須 exact 等於 filter_script 的 normalized actual chain/u)
})

test('keep map 即使總長不變，逐段不等於實際 atrim 也必須判紅', () => {
  const result = runCase(60, undefined, { audioReceiptMode: 'tampered-map' })
  assert.notEqual(result.status, 0, `${result.stdout}\n${result.stderr}`)
  assert.match(result.stderr, /KEEP_MAP_FILTER_MISMATCH/)
})

test('edit receipt 綁定後正式 MP3 被換掉必須判紅', () => {
  const result = runCase(60, undefined, { audioReceiptMode: 'stale-output' })
  assert.notEqual(result.status, 0, `${result.stdout}\n${result.stderr}`)
  assert.match(result.stderr, /output\.(?:bytes|sha256) 與 current 檔案不符/)
})

test('edit receipt output 與 recording-binding audio 對調必須判紅', () => {
  const result = runCase(60, undefined, { audioReceiptMode: 'swapped' })
  assert.notEqual(result.status, 0, `${result.stdout}\n${result.stderr}`)
  assert.match(result.stderr, /output 與 current recording-binding\.json audio 不一致/)
})

test('clip cue 落在 keep map 剪掉的區間必須判紅', () => {
  const result = runCase(60, undefined, { audioReceiptMode: 'unmapped' })
  assert.notEqual(result.status, 0, `${result.stdout}\n${result.stderr}`)
  assert.match(result.stderr, /to_cue 1 終點 60s 不在 keep map/)
})

test('edit gap 切進 cue 文字中間必須以 CUE_CROSSES_EDIT 判紅', () => {
  const result = runCase(60, undefined, { audioReceiptMode: 'crossing-cue' })
  assert.notEqual(result.status, 0, `${result.stdout}\n${result.stderr}`)
  assert.match(result.stderr, /CUE_CROSSES_EDIT：cue 1/)
})

test('transcript timing cue i 重複必須 fail closed', () => {
  const result = runCase(60, undefined, {
    timingCuesTransform: (cues) => cues.map((cue, index) => index === 1 ? { ...cue, i: 1 } : cue),
  })
  assert.notEqual(result.status, 0, `${result.stdout}\n${result.stderr}`)
  assert.match(result.stderr, /i 1 重複；cue i 必須唯一/u)
})

test('transcript timing 來源時間倒序或重疊必須 fail closed', () => {
  const result = runCase(60, undefined, {
    timingCuesTransform: (cues) => cues.map((cue, index) => index === 1 ? { ...cue, start: 59.99 } : cue),
  })
  assert.notEqual(result.status, 0, `${result.stdout}\n${result.stderr}`)
  assert.match(result.stderr, /來源時間未單調遞增或與前一 cue 重疊/u)
})

test('checker 顯示正式 MP3 時間，不再拿逐字稿 cue 時間當交付碼', () => {
  const result = runCase(60)
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`)
  assert.match(result.stdout, /#1 正式音檔 00:00\.00–01:00\.00/)
  assert.doesNotMatch(result.stdout, /#1 逐字稿 cue/)
})
