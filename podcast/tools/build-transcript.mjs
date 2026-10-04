#!/usr/bin/env node
// SRT → 帶時間碼逐字稿 ＋ 每句秒數表。
//
// 為什麼是工具不是手動：短影音挑段的硬規則是「原窗 − 刪除線秒數 ≥ 60 秒」
// （short-video-tagging.md），沒有每句秒數就只能用眼睛猜，EP41 就是這樣標出
// 45 秒的成品。輸出完全由 SRT ＋ asr-fixes.json 決定，會再跑，所以進 runner。
//
// 用法：
//   node tools/build-transcript.mjs ep42 --srt ep42/42最終版.srt --model large-v3
//   node tools/build-transcript.mjs ep42 --srt ... --model large-v3 --check   # 只驗不寫
//   node tools/build-transcript.mjs ep42 --srt ... --audio ep42/42.mp3       # 收據綁原音檔
//
// 產出：
//   ep<N>/ep<N>-逐字稿.md        給人看／貼 Notion（每行 [MM:SS]）
//   ep<N>/transcript-timing.json 給工具算預算（cue 級 start/end/dur/text）
//   ep<N>/transcript-receipt.json 來源與產出 bytes 收據；review_status 永遠是 asr_draft

import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { buildShortCandidates } from './lib/shorts-candidates.mjs'
import { runPostTranscriptVoice } from './lib/post-transcript-voice.mjs'

const podcastDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const argv = process.argv.slice(2)
const ep = argv.find((a) => /^ep[1-9]\d*$/.test(a))
const arg = (flag) => { const i = argv.indexOf(flag); return i >= 0 ? argv[i + 1] : null }
const checkOnly = argv.includes('--check')

if (!ep) {
  console.error('用法：node tools/build-transcript.mjs ep42 --srt <srt 路徑> [--check]')
  process.exit(2)
}
const srtRel = arg('--srt')
if (!srtRel) { console.error('缺 --srt <路徑>'); process.exit(2) }
const asrModel = arg('--model') || 'large-v3'
const srtPath = path.resolve(podcastDir, srtRel)
if (!fs.existsSync(srtPath)) { console.error(`找不到 SRT：${srtPath}`); process.exit(2) }
const audioRel = arg('--audio')
const audioPath = audioRel ? path.resolve(podcastDir, audioRel) : null
if (audioPath && (!audioPath.startsWith(path.join(podcastDir, ep) + path.sep) || !fs.existsSync(audioPath))) {
  console.error(`--audio 必須是 ${ep}/ 底下存在的檔：${audioRel}`); process.exit(2)
}

// ── SRT 解析 ────────────────────────────────────────────────
const toSec = (stamp) => {
  const m = stamp.trim().match(/^(\d{2}):(\d{2}):(\d{2})[,.](\d{3})$/)
  if (!m) throw new Error(`時間碼壞掉：${stamp}`)
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 1000
}

const parseSrt = (raw) => {
  const cues = []
  for (const block of raw.replace(/\r/g, '').trim().split(/\n{2,}/)) {
    const lines = block.split('\n').filter((l) => l.trim() !== '')
    if (lines.length < 2) continue
    const timeIdx = lines.findIndex((l) => l.includes('-->'))
    if (timeIdx < 0) continue
    const [from, to] = lines[timeIdx].split('-->')
    const text = lines.slice(timeIdx + 1).join(' ').trim()
    if (!text) continue
    cues.push({ start: toSec(from), end: toSec(to), text })
  }
  return cues
}

// ── ASR 修正 ────────────────────────────────────────────────
const fixesPath = path.join(podcastDir, 'tools/asr-fixes.json')
const fixTable = JSON.parse(fs.readFileSync(fixesPath, 'utf8'))
// 分兩階段：global 先全部套完，再套集別。
// 不能合併排序——集別修正常常是「global 換完之後才長成那樣」的字串
// （例：global 把 遠東瀛→遠東銀，集別才要把第 40 集那句改回 遠東新），
// 合成一鍋按長度排會讓後者永遠不命中。
const stage = (key) => (fixTable[key] || [])
  .filter(([from, to]) => from !== to)
  .sort((a, b) => b[0].length - a[0].length)   // 同階段內長字串優先，避免短的切斷長的
const STAGES = [['global', stage('global')], [ep, stage(ep)]]
const fixes = STAGES.flatMap(([, list]) => list)

// 連鎖撞車偵測：A 的產物若含 B 的來源字串，B 會再吃一次，結果不是任何人要的。
// （EP42 實例：租群表態→族群表態，再被 族群表→族群風向 吃成「族群風向態」。）
const collisions = []
for (const [, list] of STAGES) {
  for (const [fromA, toA] of list) {
    for (const [fromB, toB] of fixes) {
      if (fromA === fromB) continue
      if (toA.includes(fromB)) collisions.push(`「${fromA}」→「${toA}」 會再被 「${fromB}」→「${toB}」 吃到`)
    }
  }
}

const applied = new Map()
const applyFixes = (s) => {
  let out = s
  for (const [, list] of STAGES) {
    for (const [from, to] of list) {
      if (!out.includes(from)) continue
      const n = out.split(from).length - 1
      applied.set(from, (applied.get(from) || 0) + n)
      out = out.split(from).join(to)
    }
  }
  return out
}

// ── 講者（訪談集才有）─────────────────────────────────────
// 為什麼進 runner 而不是手改成稿：這支檔案每次重跑都從 SRT 重生，手加的「奎叔：」
// 下次會被洗掉。訪談集剪短影音要知道誰在講（EP43 用戶要求），所以講者歸屬得是輸入，
// 不是產物。ep<N>/speakers.json 缺席時行為與以前完全相同。
// 切點用 cue 索引不用時間碼：同一個 mm:ss 秒內可以有兩句不同人講的話
// （EP43 [15:57] 就是「對」跟「喔 那現在還會彈嗎」擠在同一秒），用秒當界切不開。
// `at` 欄位是人可讀的備註，跟 cue 對不上就 fail——防的是有人手改 at 卻忘了改 from_cue。
const speakersPath = path.join(podcastDir, ep, 'speakers.json')
let speakerConf = null
if (fs.existsSync(speakersPath)) {
  speakerConf = JSON.parse(fs.readFileSync(speakersPath, 'utf8'))
}
const validateSpeakers = (cueList) => {
  if (!speakerConf) return
  const names = speakerConf.speakers || {}
  const segs = speakerConf.segments || []
  if (!segs.length) { console.error(`❌ ${ep}/speakers.json 沒有 segments`); process.exit(1) }
  if (segs[0].from_cue !== 0) { console.error(`❌ speakers.json 第一段的 from_cue 必須是 0（現在是 ${segs[0].from_cue}）`); process.exit(1) }
  let prev = -1
  for (const s of segs) {
    if (!names[s.speaker]) { console.error(`❌ speakers.json 用了沒定義的講者：${s.speaker}`); process.exit(1) }
    if (!Number.isInteger(s.from_cue) || s.from_cue <= prev) {
      console.error(`❌ speakers.json 的 from_cue 必須是嚴格遞增的整數，卡在 ${s.from_cue}`); process.exit(1)
    }
    if (s.from_cue >= cueList.length) {
      console.error(`❌ speakers.json 的 from_cue ${s.from_cue} 超出 cue 數（${cueList.length}）——SRT 換過了就要重判講者`); process.exit(1)
    }
    const actual = mmss(cueList[s.from_cue].start)
    if (s.at && s.at !== actual) {
      console.error(`❌ speakers.json cue ${s.from_cue} 的 at 寫 ${s.at}，實際是 ${actual}`); process.exit(1)
    }
    prev = s.from_cue
  }
}
const speakerAtIndex = (i) => {
  if (!speakerConf) return null
  let cur = speakerConf.segments[0]
  for (const s of speakerConf.segments) { if (s.from_cue <= i) cur = s; else break }
  return { key: cur.speaker, name: speakerConf.speakers[cur.speaker] }
}

// ── 主流程 ──────────────────────────────────────────────────
const raw = fs.readFileSync(srtPath, 'utf8')
let sourceCues = parseSrt(raw)
// Whisper can omit real speech between cues or within a too-short cue. A
// source-anchored per-episode receipt restores independently retranscribed
// speech; the raw SRT stays intact.
const recoveryPath = path.join(podcastDir, ep, 'transcript-gap-recovery.json')
let recoveredCues = []
let recoveredReplacements = 0
if (fs.existsSync(recoveryPath)) {
  const recovery = JSON.parse(fs.readFileSync(recoveryPath, 'utf8'))
  const sourceRel = path.relative(podcastDir, srtPath).split(path.sep).join('/')
  const sourceSha = createHash('sha256').update(raw).digest('hex')
  if (recovery.schema !== 'podcast-transcript-gap-recovery/v1' ||
      recovery.source_srt !== sourceRel || recovery.source_sha256 !== sourceSha ||
      !Array.isArray(recovery.inserts) ||
      // 只補句尾漏字（EP59 的 30 秒長 cue 段尾）時沒有空窗可插；兩種都空才算空收據。
      (recovery.inserts.length === 0 && !(Array.isArray(recovery.replace_cues) && recovery.replace_cues.length))) {
    throw new Error(`${ep}/transcript-gap-recovery.json source SRT 身分、SHA 或結構不符`)
  }
  if (recovery.source_audio || recovery.source_audio_sha256) {
    const audioPath = path.resolve(podcastDir, recovery.source_audio || '')
    const epRoot = path.join(podcastDir, ep) + path.sep
    if (!audioPath.startsWith(epRoot) || !fs.existsSync(audioPath) ||
        createHash('sha256').update(fs.readFileSync(audioPath)).digest('hex') !== recovery.source_audio_sha256) {
      throw new Error(`${ep}/transcript-gap-recovery.json 原音檔路徑或 SHA 不符`)
    }
  }
  recoveredCues = recovery.inserts.map((entry, i) => {
    if (!Number.isFinite(entry.start) || !Number.isFinite(entry.end) ||
        entry.start < 0 || entry.end <= entry.start ||
        typeof entry.text !== 'string' || !entry.text.trim() ||
        typeof entry.evidence !== 'string' || !entry.evidence.trim()) {
      throw new Error(`transcript-gap-recovery insert ${i + 1} 缺時間、正文或證據`)
    }
    return { start: entry.start, end: entry.end, text: entry.text.trim() }
  })
  for (const insert of recoveredCues) {
    if (!sourceCues.some((_, i) => i + 1 < sourceCues.length &&
        sourceCues[i].end <= insert.start && insert.end <= sourceCues[i + 1].start)) {
      throw new Error(`transcript-gap-recovery ${insert.start}-${insert.end} 不在原 SRT 空窗內`)
    }
  }
  const ordered = [...recoveredCues].sort((a, b) => a.start - b.start)
  if (ordered.some((cue, i) => i > 0 && ordered[i - 1].end > cue.start)) {
    throw new Error('transcript-gap-recovery 補段彼此重疊')
  }
  const replacements = recovery.replace_cues ?? []
  if (!Array.isArray(replacements)) throw new Error('transcript-gap-recovery replace_cues 必須是陣列')
  const replaced = new Set()
  for (const [i, entry] of replacements.entries()) {
    if (!Number.isFinite(entry.start) || !Number.isFinite(entry.end) ||
        typeof entry.text !== 'string' || !entry.text.trim() ||
        typeof entry.replacement_text !== 'string' || !entry.replacement_text.trim() ||
        typeof entry.evidence !== 'string' || !entry.evidence.trim()) {
      throw new Error(`transcript-gap-recovery replace_cues ${i + 1} 缺原 cue、替換正文或證據`)
    }
    const matches = sourceCues.map((cue, index) => ({ cue, index })).filter(({ cue }) =>
      Math.abs(cue.start - entry.start) < 0.001 && Math.abs(cue.end - entry.end) < 0.001 && cue.text === entry.text)
    if (matches.length !== 1 || replaced.has(matches[0].index)) {
      throw new Error(`transcript-gap-recovery replace_cues ${i + 1} 沒對上唯一原 SRT cue`)
    }
    const index = matches[0].index
    const nextStart = sourceCues[index + 1]?.start ?? Infinity
    const replacementEnd = entry.replacement_end ?? entry.end
    if (!Number.isFinite(replacementEnd) || replacementEnd < entry.end || replacementEnd > nextStart ||
        recoveredCues.some((cue) => cue.start < replacementEnd && entry.start < cue.end)) {
      throw new Error(`transcript-gap-recovery replace_cues ${i + 1} 壓到下一個 cue 或補段`)
    }
    // 允許只有 replace_cues 之後，一筆跟原 cue 一模一樣的替換就能讓收據「非空」並印「補回 1 句」。
    if (entry.replacement_text.trim() === sourceCues[index].text.trim() && replacementEnd === sourceCues[index].end) {
      throw new Error(`transcript-gap-recovery replace_cues ${i + 1} 沒有改變正文或時間，不能當補字收據`)
    }
    sourceCues[index] ={ ...sourceCues[index], end: replacementEnd, text: entry.replacement_text.trim() }
    replaced.add(index)
  }
  recoveredReplacements = replaced.size
  sourceCues = [...sourceCues, ...recoveredCues].sort((a, b) => a.start - b.start)
}
let cues = sourceCues.map((c) => ({ ...c, text: applyFixes(c.text) }))
// mlx 解碼偶爾吐出不完整的 UTF-8，落地成 U+FFFD（EP59 78 處，多在該斷句的地方）。
// 以前照樣寫進逐字稿、一路同步到 Notion。套完修正表還留著就停，由集別修正指名處理。
const garbled = cues.filter((c) => c.text.includes('\uFFFD'))

// large-v3 偶爾把同一句連吐 N 次。連續完全相同才收斂。
//
// 但「連續完全相同＝ASR bug」是假設不是事實——講者真的會重複自己。EP43 [11:34]
// 「自相不在這裡」就是奎叔真的講了兩次（small 與 large-v3 兩個模型的隔離重轉錄都聽到
// 兩次），被這條規則靜默刪掉。所以：收斂處全部寫進 collapsed-cues.json 供回頭稽核，
// 並讓 ep<N>/keep-repeats.json 可以指名保留。
// large-v3 的另一種故障：把前面十幾秒的整段話重新吐一次，塞進一個 0.14–0.50 秒的 cue。
// 那不是重複（前後文字不完全相同，exact-dedupe 抓不到），是幻覺——0.50 秒講不完 61 個字。
// 刪掉哪些由 ep<N>/drop-cues.json 指名，每筆都要寫依據；指名而沒命中就 fail-closed。
const dropPath = path.join(podcastDir, ep, 'drop-cues.json')
const dropList = fs.existsSync(dropPath) ? JSON.parse(fs.readFileSync(dropPath, 'utf8')).drop || [] : []
const dropHit = new Set()

const keepPath = path.join(podcastDir, ep, 'keep-repeats.json')
const keepList = fs.existsSync(keepPath) ? JSON.parse(fs.readFileSync(keepPath, 'utf8')).keep || [] : []
const keepHit = new Set()
const mmssRaw = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`
const dropped = []
cues = cues.filter((c) => {
  const at = mmssRaw(c.start)
  const hit = dropList.find((d) => d.at === at && d.text === c.text)
  if (!hit) return true
  dropHit.add(`${at}|${c.text}`)
  dropped.push({ at, dur: Number((c.end - c.start).toFixed(2)), text: c.text, why: hit.why })
  return false
})
const dropMissed = dropList.filter((d) => !dropHit.has(`${d.at}|${d.text}`))
if (dropMissed.length) {
  console.error(`❌ ${ep}/drop-cues.json 有 ${dropMissed.length} 筆沒對上任何 cue：`)
  dropMissed.forEach((d) => console.error(`   [${d.at}] ${d.text}`))
  console.error('   SRT 換過或字串沒跟著 asr-fixes 更新——留著等於以為刪掉了其實沒有。')
  process.exit(1)
}

const collapsedLog = []
cues = cues.filter((c, i) => {
  if (i === 0 || cues[i - 1].text !== c.text) return true
  const at = mmssRaw(c.start)
  const kept = keepList.find((k) => k.at === at && k.text === c.text)
  if (kept) { keepHit.add(`${at}|${c.text}`); return true }
  collapsedLog.push({ at, start: Number(c.start.toFixed(2)), text: c.text })
  return false
})
const collapsed = collapsedLog.length
const keepMissed = keepList.filter((k) => !keepHit.has(`${k.at}|${k.text}`))
if (keepMissed.length) {
  console.error(`❌ ${ep}/keep-repeats.json 有 ${keepMissed.length} 筆沒對上任何被收斂的句子：`)
  keepMissed.forEach((k) => console.error(`   [${k.at}] ${k.text}`))
  console.error('   SRT 換過或時間碼寫錯——留著等於以為保住了其實沒有。')
  process.exit(1)
}

const total = cues.length ? cues[cues.length - 1].end : 0
const mmss = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`

// 收斂重複句之後才驗：from_cue 指的是最終稿的 cue 序號，不是 SRT 原始序號。
validateSpeakers(cues)

const timing = {
  episode: ep,
  source_srt: path.relative(podcastDir, srtPath),
  asr_model: asrModel,
  total_seconds: Math.round(total),
  cue_count: cues.length,
  recovered_gap_cues: recoveredCues.length,
  ...(recoveredReplacements ? { recovered_cue_replacements: recoveredReplacements } : {}),
  ...(recoveredCues.length || recoveredReplacements ? { recovery_manifest: `${ep}/transcript-gap-recovery.json` } : {}),
  collapsed_duplicate_cues: collapsed,
  _note: '刪除線預算＝窗內 cue 的 dur 加總；short-video-tagging.md 要求「原窗 − 刪除 ≥ 60 秒」。',
  cues: cues.map((c, i) => ({
    i,
    at: mmss(c.start),
    start: Number(c.start.toFixed(2)),
    end: Number(c.end.toFixed(2)),
    dur: Number((c.end - c.start).toFixed(2)),
    // 每個 cue 都帶講者（md 只在切換時印，但剪短影音是逐 cue 挑的，工具端不能靠往上找）
    ...(speakerConf ? { speaker: speakerAtIndex(i).name } : {}),
    text: c.text,
  })),
}

const publishedSourcePath = path.join(podcastDir, ep, 'published-audio-source.json')
let publishedSource = null
if (fs.existsSync(publishedSourcePath)) {
  publishedSource = JSON.parse(fs.readFileSync(publishedSourcePath, 'utf8'))
  if (publishedSource.episode !== ep || publishedSource.kind !== 'official_published_audio_not_recording_master' ||
      typeof publishedSource.transcript_policy !== 'string' || !publishedSource.transcript_policy.trim()) {
    throw new Error('published-audio-source 身分或逐字稿使用界線不合法')
  }
  const ad = publishedSource.pre_roll_ad
  if (ad && (!Number.isFinite(ad.start_seconds) || !Number.isFinite(ad.end_seconds) ||
      ad.start_seconds < 0 || ad.end_seconds <= ad.start_seconds ||
      typeof ad.label !== 'string' || !ad.label.trim())) {
    throw new Error('published-audio-source pre_roll_ad 時間或標示不合法')
  }
}

// 音檔綁定在寫任何產出之前驗：SHA 不符時連 --check 都要紅，正文也不能先被覆寫。
const relOf = (abs) => path.relative(podcastDir, abs).split(path.sep).join('/')
const fileId = (abs) => {
  const bytes = fs.readFileSync(abs)
  return { path: relOf(abs), sha256: createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length }
}
// 上架音檔來源檔有記 path／SHA 就一律獨立驗；`--audio` 不能拿來繞過它（Codex R9 N6）。兩者指不同檔時拒絕：
// 標題、廣告標記與使用界線都跟著 published-audio-source 走，收據卻綁另一份音檔，就是自相矛盾的產物。
let publishedBinding = null
if (publishedSource?.path && publishedSource?.sha256) {
  const declared = path.resolve(podcastDir, publishedSource.path)
  const present = declared.startsWith(path.join(podcastDir, ep) + path.sep) && fs.existsSync(declared)
  if (present && fileId(declared).sha256 !== publishedSource.sha256) {
    throw new Error(`${ep}/published-audio-source.json 的音檔 SHA 與實檔不符`)
  }
  publishedBinding = {
    binding: 'published_audio_source', path: publishedSource.path, sha256: publishedSource.sha256,
    bytes: publishedSource.bytes ?? null, verified_against_file: present,
  }
}
let sourceAudio = publishedBinding
if (audioPath) {
  const cli = fileId(audioPath)
  if (publishedBinding && (cli.path !== publishedBinding.path || cli.sha256 !== publishedBinding.sha256)) {
    throw new Error(`--audio ${cli.path} 與 ${ep}/published-audio-source.json 記的音檔（${publishedBinding.path}）不一致，拒絕產出`)
  }
  sourceAudio = publishedBinding ? { ...publishedBinding, verified_against_file: true } : { binding: 'cli_audio', ...cli }
}

// md 只在講者切換時印前綴：每行都印會把 476 行洗成雜訊，切換點才是讀者要的資訊。
let lastSpeaker = null
const lines = cues.map((c, i) => {
  const at = `[${mmss(c.start)}]`
  const ad = publishedSource?.pre_roll_ad
  const label = ad && c.start >= ad.start_seconds && c.start < ad.end_seconds
    ? `[${ad.label}] `
    : ''
  if (!speakerConf) return `${at} ${label}${c.text}`
  const s = speakerAtIndex(i)
  if (s.key === lastSpeaker) return `${at} ${label}${c.text}`
  lastSpeaker = s.key
  return `${at} ${label}**${s.name}**：${c.text}`
})

const md = [
  `# ${ep.toUpperCase()} 逐字稿（${publishedSource ? '正式上架音檔，非錄音母帶' : '真集錄音'} · ${asrModel} · 字幕末句 ${mmss(total)}）`,
  '',
  `> 由 \`tools/build-transcript.mjs\` 從 \`${timing.source_srt}\` 產生，**不要手改**——改了下次重跑會被蓋掉。`,
  '> 這是帶時間碼的 **ASR 初稿，尚未全篇人工聽校**；已核過的短影音字幕修正另由 `shorts.json` 綁定。',
  ...(publishedSource ? [`> 來源及限制見 \`${ep}/published-audio-source.json\`：${publishedSource.transcript_policy}`] : []),
  '> 專有名詞修正表在 `tools/asr-fixes.json`；**口誤與數字一律保留原樣**，差異列在 `recording-corrections.md`。',
  `> 連續完全相同的句子已收斂 ${collapsed} 句、重疊幻覺 cue 已刪 ${dropped.length} 句` +
    `（逐句證據見 \`collapsed-cues.json\`；講者真的重複的寫進 \`${ep}/keep-repeats.json\` 保留）。`,
  ...(speakerConf
    ? [`> 講者標記來自 \`${ep}/speakers.json\`（訪談集），只在**換人講**時印；每句的講者在 \`transcript-timing.json\`。`]
    : []),
  '',
  ...lines,
  '',
].join('\n')

const mdPath = path.join(podcastDir, ep, `${ep}-逐字稿.md`)
const timingPath = path.join(podcastDir, ep, 'transcript-timing.json')
const collapsedPath = path.join(podcastDir, ep, 'collapsed-cues.json')
const timingSerialized = `${JSON.stringify(timing, null, 2)}\n`
const correctionPath = path.join(podcastDir, ep, 'recording-corrections.md')
const correctionRaw = fs.existsSync(correctionPath) ? fs.readFileSync(correctionPath) : null
const candidates = buildShortCandidates({
  episode: ep,
  timing,
  transcriptTimingSha256: createHash('sha256').update(timingSerialized).digest('hex'),
  recordingCorrections: correctionRaw?.toString('utf8') ?? '',
  recordingCorrectionsSha256: correctionRaw
    ? createHash('sha256').update(correctionRaw).digest('hex')
    : null,
})

console.log(`=== ${ep.toUpperCase()} 逐字稿 ===`)
console.log(`字幕末句 ${mmss(total)}（${Math.round(total)} 秒）· ${cues.length} 句 · 收斂重複 ${collapsed} 句`)
if (recoveredCues.length) console.log(`補回有聲空窗 ${recoveredCues.length} 句（證據：${ep}/transcript-gap-recovery.json）`)
if (recoveredReplacements) console.log(`補回句內漏字 ${recoveredReplacements} 句（證據：${ep}/transcript-gap-recovery.json）`)
if (speakerConf) {
  const tally = new Map()
  cues.forEach((_, i) => { const n = speakerAtIndex(i).name; tally.set(n, (tally.get(n) || 0) + 1) })
  const switches = lines.filter((l) => l.includes('**：')).length
  console.log(`講者：${[...tally].map(([n, k]) => `${n} ${k} 句`).join(' · ')} · 換人 ${switches} 次`)
}
const unused = fixes.filter(([from]) => !applied.has(from))
console.log(`ASR 修正命中 ${applied.size}/${fixes.length} 條`)
if (unused.length) console.log(`  ⚠ 沒命中（本集用不到，或該從表裡拿掉）：${unused.map(([f]) => f).join('、')}`)
if (collisions.length) {
  console.error(`\n❌ 修正表有 ${collisions.length} 組連鎖撞車：`)
  collisions.forEach((c) => console.error(`   ${c}`))
  console.error('   拆開或刪掉其中一條——否則產出的是兩次替換的疊加，不是任何人寫的規則。')
  process.exit(1)
}
if (garbled.length) {
  console.error(`\n❌ 套完修正表還有 ${garbled.length} 句含亂碼字元 U+FFFD：`)
  garbled.slice(0, 10).forEach((c) => console.error(`   [${mmssRaw(c.start)}] ${c.text}`))
  console.error(`   在 asr-fixes.json 的 ${ep} 段指名處理：落在斷句處換「，」，蓋住字的換〔此處辨識不清〕。`)
  process.exit(1)
}

if (checkOnly) {
  console.log(`\n--check：只驗不寫；短影音候選 ${candidates.candidates.length} 個`)
  process.exit(0)
}
fs.writeFileSync(mdPath, md)
fs.writeFileSync(timingPath, timingSerialized)
fs.writeFileSync(collapsedPath, `${JSON.stringify({
  episode: ep,
  _why: '被當成 ASR 重複吐句刪掉的行。刪錯了就把該筆抄進 keep-repeats.json。',
  collapsed: collapsedLog,
  kept_by_keep_repeats: keepList,
  dropped_by_drop_cues: dropped,
}, null, 2)}\n`)
console.log(`\n寫出 ${path.relative(podcastDir, mdPath)}`)
console.log(`寫出 ${path.relative(podcastDir, timingPath)}`)
console.log(`寫出 ${path.relative(podcastDir, collapsedPath)}`)

// 逐字稿已經是候選的完整輸入，不能再靠人記得另跑工具。
// 只寫機械候選；shorts.json 的取捨、標題與證據仍是編輯決定。
fs.writeFileSync(path.join(podcastDir, ep, 'shorts-candidates.json'), `${JSON.stringify(candidates, null, 2)}\n`)
console.log(`已自動產生短影音候選 ${ep}/shorts-candidates.json（不等於已定案或已進 Notion）`)

// D-v2 第 4 項（D2）首次權威 metadata：誰要把這份逐字稿當「前集實錄」，先看這張收據。
// 它只證明「這些 bytes 是這支程式從這些來源產的」，review_status 寫死 asr_draft——
// 是否已人工聽校、能不能當 approved authority，要另一張綁 exact bytes 的 review receipt，
// 這裡沒有任何參數能把它改成已校對。不記產生時間：同樣輸入重跑要得到同樣 bytes。
const episodeInputs = [
  ['speakers', speakersPath], ['drop_cues', dropPath], ['keep_repeats', keepPath],
  ['gap_recovery', recoveryPath], ['published_audio_source', publishedSourcePath],
  ['recording_corrections', correctionPath],
].filter(([, abs]) => fs.existsSync(abs)).map(([role, abs]) => ({ role, ...fileId(abs) }))
const receipt = {
  schema_version: 'podcast-transcript-receipt/v1',
  episode: ep,
  review_status: 'asr_draft',
  asr_model: asrModel,
  source_srt: fileId(srtPath),
  source_audio: sourceAudio,
  asr_fixes: fileId(fixesPath),
  producer: [
    fileId(fileURLToPath(import.meta.url)),
    fileId(path.join(podcastDir, 'tools/lib/shorts-candidates.mjs')),
  ],
  episode_inputs: episodeInputs,
  outputs: [
    { role: 'transcript_markdown', ...fileId(mdPath) },
    { role: 'transcript_timing', ...fileId(timingPath) },
    { role: 'collapsed_cues', ...fileId(collapsedPath) },
    { role: 'shorts_candidates', ...fileId(path.join(podcastDir, ep, 'shorts-candidates.json')) },
  ],
}
const receiptPath = path.join(podcastDir, ep, 'transcript-receipt.json')
const receiptTemp = `${receiptPath}.${process.pid}.tmp`
fs.writeFileSync(receiptTemp, `${JSON.stringify(receipt, null, 2)}\n`)
fs.renameSync(receiptTemp, receiptPath)
console.log(`寫出 ${relOf(receiptPath)}（review_status=asr_draft${sourceAudio ? '' : '；未綁原音檔'}）`)
runPostTranscriptVoice({ podcastDir, episode: ep })
