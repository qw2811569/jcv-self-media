import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

const toolsDir = path.dirname(fileURLToPath(import.meta.url))

const fixtureSrt = `1
00:00:00,000 --> 00:00:10,000
問題是這段內容為什麼值得停下來看

2
00:00:10,000 --> 00:00:20,000
營收成長 10% 不是結論

3
00:00:20,000 --> 00:00:30,000
第二層證據是金額來到 20 億元

4
00:00:30,000 --> 00:00:40,000
先把兩個數字放在一起看

5
00:00:40,000 --> 00:00:50,000
中間不能跳過推理的橋樑

6
00:00:50,000 --> 00:01:00,000
這才是觀眾真正能帶走的判斷

7
00:01:00,000 --> 00:01:10,000
最後把結論收敘成一句話
`

function makeCase() {
  const root = mkdtempSync(path.join(tmpdir(), 'build-transcript-'))
  const tools = path.join(root, 'tools')
  const lib = path.join(tools, 'lib')
  const ep = path.join(root, 'ep99')
  mkdirSync(lib, { recursive: true })
  mkdirSync(ep)
  for (const name of ['build-transcript.mjs', 'suggest-shorts.mjs', 'voice-lexicon-candidates.py', 'voice-lexicon-attribution.py', 'script-vs-delivery.py']) {
    copyFileSync(path.join(toolsDir, name), path.join(tools, name))
  }
  copyFileSync(path.join(toolsDir, 'lib', 'shorts-candidates.mjs'), path.join(lib, 'shorts-candidates.mjs'))
  copyFileSync(path.join(toolsDir, 'lib', 'post-transcript-voice.mjs'), path.join(lib, 'post-transcript-voice.mjs'))
  writeFileSync(path.join(tools, 'asr-fixes.json'), JSON.stringify({ global: [], ep99: [] }))
  writeFileSync(path.join(ep, 'fixture.srt'), fixtureSrt)
  return { root, tools, ep }
}

function runBuild(tools, extraArgs = []) {
  return spawnSync(
    process.execPath,
    [path.join(tools, 'build-transcript.mjs'), 'ep99', '--srt', 'ep99/fixture.srt', ...extraArgs],
    { encoding: 'utf8' },
  )
}

test('逐字稿寫出後自動產生候選，且候選綁 current transcript-timing sha', () => {
  const { root, tools, ep } = makeCase()
  try {
    const result = runBuild(tools)
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`)

    const timingPath = path.join(ep, 'transcript-timing.json')
    const candidatesPath = path.join(ep, 'shorts-candidates.json')
    assert.ok(existsSync(timingPath), '沒產生 transcript-timing.json')
    assert.ok(existsSync(candidatesPath), '逐字稿建好後沒有自動產生 shorts-candidates.json')

    const candidates = JSON.parse(readFileSync(candidatesPath, 'utf8'))
    const timingSha = createHash('sha256').update(readFileSync(timingPath)).digest('hex')
    assert.equal(candidates.transcript_timing_sha256, timingSha)
    assert.ok(candidates.candidates.length >= 1, JSON.stringify(candidates))
    assert.match(result.stdout, /已自動產生短影音候選/)
    const voice = JSON.parse(readFileSync(path.join(root, 'data/voice-lexicon-candidates/ep99.json'), 'utf8'))
    assert.equal(voice.status, 'GAP', '缺稿不可當歸屬完成')
    assert.equal(voice.auto_promote, false)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('--check 維持只驗不寫，不偷生候選檔', () => {
  const { root, tools, ep } = makeCase()
  try {
    const result = runBuild(tools, ['--check'])
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`)
    for (const name of ['ep99-逐字稿.md', 'transcript-timing.json', 'collapsed-cues.json', 'shorts-candidates.json', 'transcript-receipt.json']) {
      assert.equal(existsSync(path.join(ep, name)), false, `--check 不得寫 ${name}`)
    }
    assert.equal(existsSync(path.join(root, 'data/voice-lexicon-candidates/ep99.json')), false)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('SRT 含亂碼字元 U+FFFD：沒有集別修正就整次失敗、不寫逐字稿；指名處理後才放行', () => {
  const { root, tools, ep } = makeCase()
  try {
    writeFileSync(path.join(ep, 'fixture.srt'), fixtureSrt.replace('營收成長 10% 不是結論', '營收成長 10%\uFFFD不是結論'))
    for (const args of [['--check'], []]) {
      const blocked = runBuild(tools, args)
      assert.equal(blocked.status, 1, `${args.join(' ') || '正式寫出'} 應擋下\n${blocked.stdout}\n${blocked.stderr}`)
      assert.match(blocked.stderr, /U\+FFFD/)
      assert.match(blocked.stderr, /\[00:10\] 營收成長 10%\uFFFD不是結論/)
      assert.equal(existsSync(path.join(ep, 'ep99-逐字稿.md')), false, '擋下時不得寫逐字稿')
    }
    writeFileSync(path.join(tools, 'asr-fixes.json'), JSON.stringify({ global: [], ep99: [['\uFFFD', '，']] }))
    const fixed = runBuild(tools)
    assert.equal(fixed.status, 0, `${fixed.stdout}\n${fixed.stderr}`)
    const md = readFileSync(path.join(ep, 'ep99-逐字稿.md'), 'utf8')
    assert.match(md, /營收成長 10%，不是結論/)
    assert.equal(md.includes('\uFFFD'), false)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('有聲空窗補段綁原 SRT SHA，原檔不改且時間碼插入正確', () => {
  const { root, tools, ep } = makeCase()
  try {
    const srtPath = path.join(ep, 'fixture.srt')
    const raw = readFileSync(srtPath, 'utf8').replace('00:00:10,000 --> 00:00:20,000', '00:00:12,000 --> 00:00:20,000')
    writeFileSync(srtPath, raw)
    writeFileSync(path.join(ep, 'transcript-gap-recovery.json'), JSON.stringify({
      schema: 'podcast-transcript-gap-recovery/v1',
      source_srt: 'ep99/fixture.srt',
      source_sha256: createHash('sha256').update(raw).digest('hex'),
      inserts: [{ start: 10, end: 12, text: '補回原本漏掉的語句', evidence: '獨立局部重轉' }],
    }))
    const result = runBuild(tools)
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`)
    assert.match(result.stdout, /補回有聲空窗 1 句/)
    const timing = JSON.parse(readFileSync(path.join(ep, 'transcript-timing.json'), 'utf8'))
    assert.equal(timing.recovered_gap_cues, 1)
    assert.equal(timing.cues[1].text, '補回原本漏掉的語句')
    assert.equal(timing.cues[1].start, 10)
    assert.equal(readFileSync(srtPath, 'utf8'), raw)
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('空窗補段來源漂移或壓到原 cue 都判紅', () => {
  const { root, tools, ep } = makeCase()
  try {
    const srtPath = path.join(ep, 'fixture.srt')
    const raw = readFileSync(srtPath, 'utf8').replace('00:00:10,000 --> 00:00:20,000', '00:00:12,000 --> 00:00:20,000')
    writeFileSync(srtPath, raw)
    const manifestPath = path.join(ep, 'transcript-gap-recovery.json')
    const manifest = {
      schema: 'podcast-transcript-gap-recovery/v1',
      source_srt: 'ep99/fixture.srt',
      source_sha256: 'wrong-sha',
      inserts: [{ start: 10, end: 12, text: '補段', evidence: '局部重轉' }],
    }
    writeFileSync(manifestPath, JSON.stringify(manifest))
    assert.match(runBuild(tools, ['--check']).stderr, /source SRT 身分、SHA 或結構不符/)
    manifest.source_sha256 = createHash('sha256').update(raw).digest('hex')
    manifest.inserts[0].start = 9
    writeFileSync(manifestPath, JSON.stringify(manifest))
    assert.match(runBuild(tools, ['--check']).stderr, /不在原 SRT 空窗內/)
    manifest.inserts[0].start = 10
    manifest.source_audio = 'ep99/fixture.mp3'
    manifest.source_audio_sha256 = 'wrong-sha'
    writeFileSync(path.join(ep, 'fixture.mp3'), 'fixture-audio')
    writeFileSync(manifestPath, JSON.stringify(manifest))
    assert.match(runBuild(tools, ['--check']).stderr, /原音檔路徑或 SHA 不符/)
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('句內漏字由來源 cue 錨定補回，時間只延伸到下一 cue 前', () => {
  const { root, tools, ep } = makeCase()
  try {
    const srtPath = path.join(ep, 'fixture.srt')
    const raw = readFileSync(srtPath, 'utf8')
      .replace('00:00:10,000 --> 00:00:20,000', '00:00:12,000 --> 00:00:20,000')
      .replace('00:00:40,000 --> 00:00:50,000', '00:00:42,000 --> 00:00:50,000')
    writeFileSync(srtPath, raw)
    const replacement = {
      start: 30, end: 40,
      text: '先把兩個數字放在一起看',
      replacement_end: 42,
      replacement_text: '先把兩個數字和漏掉的話放在一起看',
      evidence: '局部重轉與另一模型一致',
    }
    const manifestPath = path.join(ep, 'transcript-gap-recovery.json')
    const manifest = {
      schema: 'podcast-transcript-gap-recovery/v1',
      source_srt: 'ep99/fixture.srt',
      source_sha256: createHash('sha256').update(raw).digest('hex'),
      inserts: [{ start: 10, end: 12, text: '另補空窗', evidence: '局部重轉' }],
      replace_cues: [replacement],
    }
    writeFileSync(manifestPath, JSON.stringify(manifest))
    const built = runBuild(tools)
    assert.equal(built.status, 0)
    assert.match(built.stdout, /補回句內漏字 1 句/)
    const timing = JSON.parse(readFileSync(path.join(ep, 'transcript-timing.json'), 'utf8'))
    assert.equal(timing.recovered_cue_replacements, 1)
    assert.ok(timing.cues.some((cue) => cue.text === replacement.replacement_text && cue.end === 42))
    assert.equal(readFileSync(srtPath, 'utf8'), raw)

    manifest.replace_cues[0].replacement_end = 42.01
    writeFileSync(manifestPath, JSON.stringify(manifest))
    assert.match(runBuild(tools, ['--check']).stderr, /壓到下一個 cue 或補段/)
    manifest.replace_cues[0].replacement_end = 42
    manifest.replace_cues[0].text = '不是原 SRT 的文字'
    writeFileSync(manifestPath, JSON.stringify(manifest))
    assert.match(runBuild(tools, ['--check']).stderr, /沒對上唯一原 SRT cue/)
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('只有句內補字、沒有空窗插段也可以；兩種都空仍判空收據', () => {
  const { root, tools, ep } = makeCase()
  try {
    const raw = readFileSync(path.join(ep, 'fixture.srt'), 'utf8')
    const manifestPath = path.join(ep, 'transcript-gap-recovery.json')
    const manifest = {
      schema: 'podcast-transcript-gap-recovery/v1',
      source_srt: 'ep99/fixture.srt',
      source_sha256: createHash('sha256').update(raw).digest('hex'),
      inserts: [],
      replace_cues: [{
        start: 30, end: 40,
        text: '先把兩個數字放在一起看',
        replacement_text: '先把兩個數字放在一起看，段尾漏掉的話',
        evidence: '兩個模型局部重轉一致',
      }],
    }
    writeFileSync(manifestPath, JSON.stringify(manifest))
    const built = runBuild(tools)
    assert.equal(built.status, 0, `${built.stdout}\n${built.stderr}`)
    assert.match(built.stdout, /補回句內漏字 1 句/)
    assert.match(readFileSync(path.join(ep, 'ep99-逐字稿.md'), 'utf8'), /先把兩個數字放在一起看，段尾漏掉的話/)
    assert.equal(JSON.parse(readFileSync(path.join(ep, 'transcript-timing.json'), 'utf8')).recovery_manifest, 'ep99/transcript-gap-recovery.json')

    // 擋下的情況都不得動到已寫出的逐字稿
    const mdPath = path.join(ep, 'ep99-逐字稿.md')
    const before = readFileSync(mdPath, 'utf8')
    const blocked = (m, pattern) => {
      writeFileSync(manifestPath, JSON.stringify(m))
      for (const args of [['--check'], []]) {
        const r = runBuild(tools, args)
        assert.equal(r.status, 1, `${args.join(' ') || '正式寫出'} 應擋下\n${r.stdout}\n${r.stderr}`)
        assert.match(r.stderr, pattern)
      }
      assert.equal(readFileSync(mdPath, 'utf8'), before, '擋下時不得改寫既有逐字稿')
    }
    const sameText = { ...manifest.replace_cues[0], replacement_text: manifest.replace_cues[0].text }
    blocked({ ...manifest, replace_cues: [sameText] }, /沒有改變正文或時間/)
    blocked({ ...manifest, replace_cues: [{ ...sameText, replacement_text: `  ${sameText.text}  ` }] }, /沒有改變正文或時間/)
    blocked({ ...manifest, replace_cues: [] }, /source SRT 身分、SHA 或結構不符/)
    for (const inserts of [undefined, null, 'x']) {
      blocked({ ...manifest, inserts }, /source SRT 身分、SHA 或結構不符/)
    }
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('真 build-transcript 寫出後直接完成詞庫候選與累積時序，不必第二條人工指令', () => {
  const { root, tools, ep } = makeCase()
  try {
    writeFileSync(path.join(ep, 'draft.md'), '各位好，問題是這段內容為什麼值得停下來看。')
    const r = runBuild(tools)
    assert.equal(r.status, 0, r.stderr)
    const j = JSON.parse(readFileSync(path.join(root, 'data/voice-lexicon-candidates/ep99.json'), 'utf8'))
    assert.equal(j.status, 'CANDIDATES_READY')
    assert.equal(j.timeline[0].episode, 'ep99')
    assert.equal(j.corpus.sources[0].transcript.sha256, createHash('sha256').update(readFileSync(path.join(ep, 'ep99-逐字稿.md'))).digest('hex'))
    assert.equal(existsSync(path.join(root, 'voice-lexicon-奎叔.md')), false)
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('歸屬工具故障不毀逐字稿，舊 READY 改 GAP，避免新實錄誤吃舊候選', () => {
  const { root, tools, ep } = makeCase()
  try {
    writeFileSync(path.join(ep, 'draft.md'), '大家好，問題是這段內容為什麼值得停下來看。')
    assert.equal(runBuild(tools).status, 0)
    const candidate = path.join(root, 'data/voice-lexicon-candidates/ep99.json')
    assert.equal(JSON.parse(readFileSync(candidate)).status, 'CANDIDATES_READY')
    rmSync(path.join(tools, 'voice-lexicon-candidates.py'))
    const r = runBuild(tools)
    assert.equal(r.status, 0, '完成逐字稿仍應保留')
    assert.match(r.stderr, /VOICE_CANDIDATES_GAP/)
    assert.equal(JSON.parse(readFileSync(candidate)).status, 'GAP')
    assert.ok(existsSync(path.join(ep, 'ep99-逐字稿.md')))
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('上架音檔前置廣告清楚標示，固定收尾校正及雙模型疑點標註，錯集來源不接受', () => {
  const { root, tools, ep } = makeCase()
  try {
    writeFileSync(path.join(ep, 'fixture.srt'), `${fixtureSrt}\n8\n00:01:10,000 --> 00:01:20,000\n我們是蔡之森\n\n9\n00:01:20,000 --> 00:01:25,000\n買進就掌停，賣出就別停\n\n10\n00:01:25,000 --> 00:01:30,000\n我是虧書，禮拜五見\n\n11\n00:01:30,000 --> 00:01:35,000\n大家好，歡迎主聽韭菜之聲，我是奎叔\n\n12\n00:01:35,000 --> 00:01:40,000\n綁花綁手\n`)
    writeFileSync(path.join(tools, 'asr-fixes.json'), JSON.stringify({ global: [], ep99: [
      ['歡迎主聽韭菜之聲', '歡迎收聽韭菜之聲'],
      ['我們是蔡之森', '韭菜之聲'], ['買進就掌停', '買進就漲停'], ['賣出就別停', '賣出就跌停'],
      ['我是虧書', '我是奎叔'], ['禮拜五見', '星期五見'],
      ['綁花綁手', '［辨識不清：雙模型結果不一致］'],
    ] }))
    const source = {
      episode: 'ep99',
      kind: 'official_published_audio_not_recording_master',
      transcript_policy: '片頭含廣告，ASR 未聽校。',
      pre_roll_ad: { start_seconds: 0, end_seconds: 20, label: '上架前置廣告，非主持人節目內容' },
    }
    const file = path.join(ep, 'published-audio-source.json')
    writeFileSync(file, JSON.stringify(source))
    assert.equal(runBuild(tools).status, 0)
    const md = readFileSync(path.join(ep, 'ep99-逐字稿.md'), 'utf8')
    assert.match(md, /正式上架音檔，非錄音母帶/)
    assert.match(md, /片頭含廣告，ASR 未聽校/)
    assert.match(md, /\[00:00\] \[上架前置廣告，非主持人節目內容\]/)
    assert.match(md, /\[00:10\] \[上架前置廣告，非主持人節目內容\]/)
    assert.match(md, /\[00:20\] 第二層證據/)
    assert.match(md, /\[01:10\] 韭菜之聲/)
    assert.match(md, /\[01:20\] 買進就漲停，賣出就跌停/)
    assert.match(md, /\[01:25\] 我是奎叔，星期五見/)
    assert.match(md, /\[01:30\] 大家好，歡迎收聽韭菜之聲，我是奎叔/)
    assert.match(md, /\[01:35\] ［辨識不清：雙模型結果不一致］/)
    assert.doesNotMatch(md, /我們是蔡之森|掌停|別停|虧書|禮拜五見|歡迎主聽|綁花綁手/)
    writeFileSync(file, JSON.stringify({ ...source, episode: 'ep98' }))
    assert.notEqual(runBuild(tools).status, 0)
  } finally { rmSync(root, { recursive: true, force: true }) }
})

// D-v2 第 4 項（D2）首次權威 metadata：收據的每個 SHA 都由測試自己從輸入／實檔算，不讀收據自己的說法。
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')
const receiptOf = (ep) => JSON.parse(readFileSync(path.join(ep, 'transcript-receipt.json'), 'utf8'))

test('逐字稿收據：review_status 寫死 asr_draft，來源與四個產出的 path／SHA／bytes 都對得上實檔', () => {
  const { root, tools, ep } = makeCase()
  try {
    const result = runBuild(tools)
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`)
    const receipt = receiptOf(ep)
    assert.equal(receipt.schema_version, 'podcast-transcript-receipt/v1')
    assert.equal(receipt.episode, 'ep99')
    assert.equal(receipt.review_status, 'asr_draft')
    assert.deepEqual(receipt.source_srt, { path: 'ep99/fixture.srt', sha256: sha(Buffer.from(fixtureSrt)), bytes: Buffer.byteLength(fixtureSrt) })
    const fixes = JSON.stringify({ global: [], ep99: [] })
    assert.deepEqual(receipt.asr_fixes, { path: 'tools/asr-fixes.json', sha256: sha(Buffer.from(fixes)), bytes: Buffer.byteLength(fixes) })
    assert.equal(receipt.source_audio, null, '沒給 --audio、也沒有上架音檔來源時不得假裝綁了音檔')
    assert.deepEqual(receipt.producer.map((row) => row.path), ['tools/build-transcript.mjs', 'tools/lib/shorts-candidates.mjs'])
    assert.equal(receipt.producer[0].sha256, sha(readFileSync(path.join(tools, 'build-transcript.mjs'))))
    const expected = [
      ['transcript_markdown', 'ep99/ep99-逐字稿.md'], ['transcript_timing', 'ep99/transcript-timing.json'],
      ['collapsed_cues', 'ep99/collapsed-cues.json'], ['shorts_candidates', 'ep99/shorts-candidates.json'],
    ]
    assert.deepEqual(receipt.outputs.map((row) => [row.role, row.path]), expected)
    for (const row of receipt.outputs) {
      const bytes = readFileSync(path.join(root, row.path))
      assert.equal(row.sha256, sha(bytes), row.path)
      assert.equal(row.bytes, bytes.length, row.path)
    }
    assert.deepEqual(receipt.episode_inputs, [])
    assert.match(result.stdout, /review_status=asr_draft；未綁原音檔/)
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('逐字稿收據：同樣輸入重跑 bytes 完全相同；改一條修正表就換 SHA', () => {
  const { root, tools, ep } = makeCase()
  try {
    assert.equal(runBuild(tools).status, 0)
    const first = readFileSync(path.join(ep, 'transcript-receipt.json'))
    assert.equal(runBuild(tools).status, 0)
    assert.deepEqual(readFileSync(path.join(ep, 'transcript-receipt.json')), first)
    writeFileSync(path.join(tools, 'asr-fixes.json'), JSON.stringify({ global: [['橋樑', '橋梁']], ep99: [] }))
    assert.equal(runBuild(tools).status, 0)
    const after = receiptOf(ep)
    assert.notEqual(after.asr_fixes.sha256, JSON.parse(first).asr_fixes.sha256)
    const md = after.outputs.find((row) => row.role === 'transcript_markdown')
    assert.equal(md.sha256, sha(readFileSync(path.join(root, md.path))))
    assert.notEqual(md.sha256, JSON.parse(first).outputs[0].sha256, '修正表改了正文，收據要跟著換')
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('逐字稿收據：--audio 綁原音檔 SHA；音檔在別集或不存在就拒絕', () => {
  const { root, tools, ep } = makeCase()
  try {
    const audio = Buffer.from('fake mp3 bytes for ep99\n')
    writeFileSync(path.join(ep, 'ep99.mp3'), audio)
    assert.equal(runBuild(tools, ['--audio', 'ep99/ep99.mp3']).status, 0)
    assert.deepEqual(receiptOf(ep).source_audio, { binding: 'cli_audio', path: 'ep99/ep99.mp3', sha256: sha(audio), bytes: audio.length })
    mkdirSync(path.join(root, 'ep98'))
    writeFileSync(path.join(root, 'ep98', 'ep98.mp3'), audio)
    const before = readFileSync(path.join(ep, 'transcript-receipt.json'))
    for (const bad of ['ep98/ep98.mp3', 'ep99/missing.mp3']) {
      const result = runBuild(tools, ['--audio', bad])
      assert.equal(result.status, 2, `${bad}\n${result.stderr}`)
      assert.match(result.stderr, /--audio 必須是 ep99\/ 底下存在的檔/)
    }
    assert.deepEqual(readFileSync(path.join(ep, 'transcript-receipt.json')), before, '拒絕時不得改寫舊收據')
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('逐字稿收據：上架音檔來源有 path／SHA 就綁上；實檔 SHA 不符時整次失敗、不寫收據', () => {
  const { root, tools, ep } = makeCase()
  try {
    const audio = Buffer.from('published mp3\n')
    writeFileSync(path.join(ep, 'pub.mp3'), audio)
    const source = {
      episode: 'ep99', kind: 'official_published_audio_not_recording_master', transcript_policy: 'ASR 未聽校。',
      path: 'ep99/pub.mp3', bytes: audio.length, sha256: sha(audio),
    }
    writeFileSync(path.join(ep, 'published-audio-source.json'), JSON.stringify(source))
    assert.equal(runBuild(tools).status, 0)
    const receipt = receiptOf(ep)
    assert.deepEqual(receipt.source_audio, {
      binding: 'published_audio_source', path: 'ep99/pub.mp3', sha256: sha(audio), bytes: audio.length, verified_against_file: true,
    })
    assert.deepEqual(receipt.episode_inputs.map((row) => row.role), ['published_audio_source'])
    rmSync(path.join(ep, 'transcript-receipt.json'))
    const mdBefore = readFileSync(path.join(ep, 'ep99-逐字稿.md'))
    writeFileSync(path.join(ep, 'pub.mp3'), 'swapped\n')
    writeFileSync(path.join(ep, 'fixture.srt'), `${fixtureSrt}\n8\n00:01:10,000 --> 00:01:20,000\n新的一句\n`)
    for (const extra of [['--check'], []]) {
      const result = runBuild(tools, extra)
      assert.notEqual(result.status, 0, extra.join(' '))
      assert.match(result.stderr, /音檔 SHA 與實檔不符/)
    }
    assert.equal(existsSync(path.join(ep, 'transcript-receipt.json')), false)
    assert.deepEqual(readFileSync(path.join(ep, 'ep99-逐字稿.md')), mdBefore, '驗不過時正文不得先被新 SRT 覆寫')
  } finally { rmSync(root, { recursive: true, force: true }) }
})


test('N6：--audio 不能繞過上架音檔的 SHA 檢查；指向不同音檔時 --check 與正式寫出都拒絕', () => {
  const { root, tools, ep } = makeCase()
  try {
    const published = Buffer.from('published mp3\n')
    const master = Buffer.from('recording master\n')
    writeFileSync(path.join(ep, 'pub.mp3'), published)
    writeFileSync(path.join(ep, 'master.mp3'), master)
    writeFileSync(path.join(ep, 'published-audio-source.json'), JSON.stringify({
      episode: 'ep99', kind: 'official_published_audio_not_recording_master', transcript_policy: 'ASR 未聽校。',
      path: 'ep99/pub.mp3', bytes: published.length, sha256: sha(published),
    }))
    for (const extra of [['--check'], []]) {
      const conflict = runBuild(tools, [...extra, '--audio', 'ep99/master.mp3'])
      assert.notEqual(conflict.status, 0, `${extra.join(' ')} 指向另一份音檔必須拒絕`)
      assert.match(conflict.stderr, /與 ep99\/published-audio-source\.json 記的音檔（ep99\/pub\.mp3）不一致/)
    }
    assert.equal(existsSync(path.join(ep, 'ep99-逐字稿.md')), false, '拒絕時不得寫出任何產出')
    writeFileSync(path.join(ep, 'pub.mp3'), 'drifted\n')
    for (const extra of [['--check'], []]) {
      const drift = runBuild(tools, [...extra, '--audio', 'ep99/pub.mp3'])
      assert.notEqual(drift.status, 0, `${extra.join(' ')} --audio 指同一路徑也要先驗 SHA`)
      assert.match(drift.stderr, /音檔 SHA 與實檔不符/)
    }
    writeFileSync(path.join(ep, 'pub.mp3'), published)
    assert.equal(runBuild(tools, ['--audio', 'ep99/pub.mp3']).status, 0)
    assert.deepEqual(receiptOf(ep).source_audio, {
      binding: 'published_audio_source', path: 'ep99/pub.mp3', sha256: sha(published), bytes: published.length, verified_against_file: true,
    })
  } finally { rmSync(root, { recursive: true, force: true }) }
})
