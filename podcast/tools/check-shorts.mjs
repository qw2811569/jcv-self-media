#!/usr/bin/env node
// 短影音挑段 gate。驗 `ep<N>/shorts.json` 對得上 `ep<N>/transcript-timing.json`。
//
// 為什麼要這支：short-video-tagging.md 的一般規則是「原窗 − 刪除線 ≥ 60 秒」，
// EP41 沒算預算標完剩 45 秒。這種「輸出由輸入完全決定又會再跑」的檢查
// 不該靠人每次重算（CLAUDE.md 鐵律 15）。
// 使用者明確指定的超短版必須另標 ultrashort:true，不能默默放寬所有片。
//
// 為什麼標記不寫進逐字稿：逐字稿由 build-transcript.mjs 生成，手標會在重跑時被蓋掉。
// 所以段落規格住 shorts.json，要給 Notion 的標註版由 render-shorts.mjs 產生。
//
// 用法：node tools/check-shorts.mjs ep42

import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  analyzeCueCuts,
  buildAudioTimeline,
  deriveClipAudioWindow,
  formatAudioTime,
  keptDurationBetween,
  mapSourceTime,
  validateTimingCues,
  wholeCutDurationBetween,
} from './lib/shorts-audio-timeline.mjs'

const podcastDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const toolsDir = path.dirname(fileURLToPath(import.meta.url))
const ep = process.argv[2]
if (!ep || !/^ep\d+$/.test(ep)) { console.error('用法：node tools/check-shorts.mjs ep42'); process.exit(2) }

const read = (rel) => {
  const p = path.join(podcastDir, ep, rel)
  if (!fs.existsSync(p)) { console.error(`❌ 缺 ${ep}/${rel}`); process.exit(1) }
  return JSON.parse(fs.readFileSync(p, 'utf8'))
}

const skippedPath = path.join(podcastDir, ep, 'shorts-skipped.json')
if (fs.existsSync(skippedPath)) {
  console.error(`❌ ${ep} 同時存在 shorts.json 與 shorts-skipped.json：「已挑片段」與「本集不出」是互斥決定`)
  process.exit(1)
}

const timing = read('transcript-timing.json')
const shorts = read('shorts.json')
const policyPath = path.join(toolsDir, 'shorts-policy.json')
if (!fs.existsSync(policyPath)) { console.error('❌ 缺 tools/shorts-policy.json'); process.exit(1) }
const policy = JSON.parse(fs.readFileSync(policyPath, 'utf8'))
const epNumber = Number(ep.slice(2))
const selectionBindingRequired = epNumber >= policy.strict_contract.from_episode

const errors = []
const warns = []
const push = (m) => errors.push(m)
const timingCues = Array.isArray(timing.cues) ? timing.cues : []
const timingValidation = validateTimingCues(timing.cues)
timingValidation.errors.forEach(push)
const byIdx = new Map(timingCues.map((cue) => [cue.i, cue]))
const sha256File = async (file) => {
  const hash = createHash('sha256')
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk)
  return hash.digest('hex')
}
const timingSha = createHash('sha256')
  .update(fs.readFileSync(path.join(podcastDir, ep, 'transcript-timing.json')))
  .digest('hex')
if (selectionBindingRequired || Object.hasOwn(shorts, 'episode')) {
  if (shorts.episode !== ep) push(`shorts.json episode 必須是 ${ep}（現在是 ${shorts.episode ?? '缺欄'}）`)
}
if ((selectionBindingRequired || Object.hasOwn(shorts, 'transcript_timing_sha256')) && shorts.transcript_timing_sha256 !== timingSha) {
  push('shorts.json transcript_timing_sha256 與 current transcript-timing.json 不符——逐字稿重轉後必須重新定案')
}

// mechanics 的唯一 typed source。episode-types.json 只管型別 applicability，
// 不把 clip 細節塞進整集 contract，避免無關 receipt 被連帶作廢。
const MIN_SEC = policy.duration_seconds.standard.min
const ULTRASHORT_MIN_SEC = policy.duration_seconds.ultrashort.min
const MAX_SEC = policy.duration_seconds.standard.max
const MIN_CLIPS = policy.clip_count.min
const MAX_CLIPS = policy.clip_count.max
const SUBJECT_SEC = policy.anchors.subject_max_offset_seconds
const ANSWER_SEC = policy.anchors.answer_max_offset_seconds
const CLOSING_TAIL_SEC = policy.anchors.closing_max_tail_seconds
const TITLE_MAX = policy.title.max_chars
const TITLE_BANNED = policy.title.banned_substrings
const TYPES = policy.types
const EVIDENCE_KINDS = new Set(policy.evidence.allowed_kinds)
const audioPolicy = policy.audio_timeline_binding
const audioTimelineRequired = epNumber >= audioPolicy.from_episode
const expectedContract = audioTimelineRequired ? audioPolicy.version : policy.strict_contract.version
const strictV2 = [policy.strict_contract.version, audioPolicy.version].includes(shorts.contract_version) || epNumber >= policy.strict_contract.from_episode

if (strictV2 && shorts.contract_version !== expectedContract) {
  push(`shorts.json contract_version 必須是 ${expectedContract}（${audioTimelineRequired ? `EP${audioPolicy.from_episode} 起綁正式音檔時間軸` : `EP${policy.strict_contract.from_episode} 起禁用舊版假綠`}）`)
}

const epDir = path.join(podcastDir, ep)
const realEpDir = fs.realpathSync(epDir)
const insideEpisode = (abs) => {
  const relative = path.relative(realEpDir, abs)
  return relative !== '' && !relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative)
}
const verifyBoundFile = async (meta, label) => {
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) {
    push(`audio-edit-receipt.json ${label} 必須是 object`)
    return null
  }
  if (typeof meta.rel !== 'string' || !meta.rel) {
    push(`audio-edit-receipt.json ${label}.rel 缺失`)
    return null
  }
  if (!/^[a-f0-9]{64}$/u.test(meta.sha256 ?? '')) push(`audio-edit-receipt.json ${label}.sha256 格式錯誤`)
  if (!Number.isInteger(meta.bytes) || meta.bytes < 0) push(`audio-edit-receipt.json ${label}.bytes 必須是非負整數`)
  const abs = path.resolve(podcastDir, meta.rel)
  if (!insideEpisode(abs)) {
    push(`audio-edit-receipt.json ${label}.rel 必須留在 ${ep}/：${meta.rel}`)
    return null
  }
  if (!fs.existsSync(abs)) {
    push(`audio-edit-receipt.json ${label} 檔案不存在：${meta.rel}`)
    return null
  }
  const linkStat = fs.lstatSync(abs)
  const realAbs = fs.realpathSync(abs)
  if (linkStat.isSymbolicLink() || !insideEpisode(realAbs) || !fs.statSync(realAbs).isFile()) {
    push(`audio-edit-receipt.json ${label} 必須是 ${ep}/ 內的一般檔案：${meta.rel}`)
    return null
  }
  const stat = fs.statSync(realAbs)
  if (stat.size !== meta.bytes) push(`audio-edit-receipt.json ${label}.bytes 與 current 檔案不符`)
  if (await sha256File(realAbs) !== meta.sha256) push(`audio-edit-receipt.json ${label}.sha256 與 current 檔案不符`)
  return realAbs
}

let audioEditReceipt = null
let audioEditReceiptRaw = null
let audioTimeline = null
let audioMapOptions = {}
if (audioTimelineRequired) {
  const editPath = path.join(epDir, 'audio-edit-receipt.json')
  const expectedEditRel = `${ep}/audio-edit-receipt.json`
  if (!shorts.audio_edit_receipt || typeof shorts.audio_edit_receipt !== 'object' || Array.isArray(shorts.audio_edit_receipt)) {
    push('shorts.json audio_edit_receipt 必須是 {rel,sha256}')
  } else {
    if (shorts.audio_edit_receipt.rel !== expectedEditRel) push(`shorts.json audio_edit_receipt.rel 必須是 ${expectedEditRel}`)
    if (!/^[a-f0-9]{64}$/u.test(shorts.audio_edit_receipt.sha256 ?? '')) push('shorts.json audio_edit_receipt.sha256 格式錯誤')
  }
  if (!fs.existsSync(editPath)) {
    push(`缺 ${ep}/audio-edit-receipt.json（EP${audioPolicy.from_episode} 起 shorts 必須由母帶 keep map 映射正式音檔）`)
  } else {
    audioEditReceiptRaw = fs.readFileSync(editPath)
    const currentEditSha = createHash('sha256').update(audioEditReceiptRaw).digest('hex')
    if (shorts.audio_edit_receipt?.sha256 !== currentEditSha) {
      push('shorts.json audio_edit_receipt.sha256 與 current audio-edit-receipt.json 不符')
    }
    try {
      audioEditReceipt = JSON.parse(audioEditReceiptRaw.toString('utf8'))
    } catch (error) {
      push(`audio-edit-receipt.json 不是合法 JSON：${error.message}`)
    }
  }
  if (audioEditReceipt) {
    if (String(audioEditReceipt.episode ?? '').toLowerCase() !== ep) push(`audio-edit-receipt.json episode 必須是 ${ep}`)
    if (audioEditReceipt.source_timeline?.rel !== `${ep}/transcript-timing.json`) {
      push(`audio-edit-receipt.json source_timeline.rel 必須是 ${ep}/transcript-timing.json`)
    }
    if (typeof timing.source_srt !== 'string' || audioEditReceipt.source_srt?.rel !== timing.source_srt) {
      push('audio-edit-receipt.json source_srt.rel 必須等於 current transcript-timing.json source_srt')
    }
    if (typeof audioEditReceipt.filter_chain !== 'string' || !audioEditReceipt.filter_chain.trim()) push('audio-edit-receipt.json filter_chain 缺失')
    if (!audioEditReceipt.encoder || typeof audioEditReceipt.encoder !== 'object' || Array.isArray(audioEditReceipt.encoder)) push('audio-edit-receipt.json encoder 必須是 object')
    if (!Number.isFinite(audioEditReceipt.output?.container_start_seconds) || audioEditReceipt.output.container_start_seconds < 0) {
      push('audio-edit-receipt.json output.container_start_seconds 必須是非負數')
    }
    const [timelinePath, srtPath, sourcePath, outputPath, filterScriptPath] = await Promise.all([
      verifyBoundFile(audioEditReceipt.source_timeline, 'source_timeline'),
      verifyBoundFile(audioEditReceipt.source_srt, 'source_srt'),
      verifyBoundFile(audioEditReceipt.source, 'source'),
      verifyBoundFile(audioEditReceipt.output, 'output'),
      verifyBoundFile(audioEditReceipt.filter_script, 'filter_script'),
    ])
    const built = buildAudioTimeline(audioEditReceipt, {
      expectedSchema: audioPolicy.edit_receipt_schema,
      toleranceSeconds: audioPolicy.duration_tolerance_seconds,
      filterScript: filterScriptPath ? fs.readFileSync(filterScriptPath, 'utf8') : null,
    })
    built.errors.forEach(push)
    if (!built.errors.length) {
      audioTimeline = built
      audioMapOptions = {
        terminalCueIndex: timingValidation.terminalCueIndex,
        terminalSourceSeconds: built.sourceDurationSeconds,
        terminalToleranceSeconds: audioPolicy.duration_tolerance_seconds,
      }
    }
    if (timelinePath && audioEditReceipt.source_timeline.sha256 !== timingSha) {
      push('audio-edit-receipt.json source_timeline 未綁 current transcript-timing.json')
    }
    if (sourcePath && Number.isFinite(audioEditReceipt.source.duration_seconds) && audioTimeline?.segments.length) {
      const lastSourceEnd = audioTimeline.segments.at(-1).sourceTo
      if (lastSourceEnd > audioEditReceipt.source.duration_seconds + audioPolicy.duration_tolerance_seconds) {
        push('audio-edit-receipt.json keep map 超出 source 音檔時長')
      }
    }
    if (!srtPath) { /* verifyBoundFile 已留下具體錯誤 */ }
    if (outputPath) {
      const bindingPath = path.join(epDir, 'recording-binding.json')
      if (!fs.existsSync(bindingPath)) {
        push(`缺 ${ep}/recording-binding.json，無法證明 edit receipt output 是正式錄音`)
      } else {
        try {
          const binding = JSON.parse(fs.readFileSync(bindingPath, 'utf8'))
          if (binding.audio?.rel !== audioEditReceipt.output.rel || binding.audio?.sha256 !== audioEditReceipt.output.sha256) {
            push('audio-edit-receipt.json output 與 current recording-binding.json audio 不一致')
          }
          if (Number.isInteger(binding.audio?.bytes) && binding.audio.bytes !== audioEditReceipt.output.bytes) {
            push('audio-edit-receipt.json output.bytes 與 recording-binding.json audio 不一致')
          }
          if (Number.isFinite(binding.audio?.duration_seconds) && Math.round(audioEditReceipt.output.duration_seconds) !== binding.audio.duration_seconds) {
            push('audio-edit-receipt.json output.duration_seconds 與 recording-binding.json audio 時長不一致')
          }
        } catch (error) {
          push(`recording-binding.json 不是合法 JSON：${error.message}`)
        }
      }
    }
  }
}

const terminalEndOptionsFor = (cue) => Number.isInteger(audioMapOptions.terminalCueIndex)
  && cue?.i === audioMapOptions.terminalCueIndex
  ? { ...audioMapOptions, allowTerminalEnd: true }
  : {}

const clips = shorts.clips || []
if (clips.length < MIN_CLIPS || clips.length > MAX_CLIPS) {
  push(`支數 ${clips.length}，規範要求 ${MIN_CLIPS}-${MAX_CLIPS} 支（寧缺勿濫）`)
}

const expectedNumbers = clips.map((_, index) => index + 1)
const actualNumbers = clips.map((clip) => clip.n)
if (JSON.stringify(actualNumbers) !== JSON.stringify(expectedNumbers)) {
  push(`clips 必須依時間排列，n 連續為 ${expectedNumbers.join(',')}（現在是 ${actualNumbers.map((n) => n ?? '缺欄').join(',')}）`)
}
for (let index = 1; index < clips.length; index += 1) {
  if (Number.isFinite(clips[index - 1].from_cue) && Number.isFinite(clips[index].from_cue) && clips[index - 1].from_cue >= clips[index].from_cue) {
    push(`#${clips[index].n ?? index + 1} 沒有依 from_cue 時間排序`)
  }
}

// 含錯誤數字的句子不得入片
const correctionsPath = path.join(podcastDir, ep, 'recording-corrections.md')
const badNumberCues = new Set()
if (fs.existsSync(correctionsPath)) {
  const corr = fs.readFileSync(correctionsPath, 'utf8')
  // §0 表格裡被標 ⚠ 的列，抓第一格引號內的原話去比對逐字稿。
  // 格式是 `| ⚠ 「他實際講的話」 | 正確值 | 說明 |`——⚠ 跟引號在同一格，
  // 且引號內可能有 markdown 粗體與空白，比對前一律正規化掉。
  const norm = (s) => s.replace(/[*\s,，]/g, '')
  for (const line of corr.split('\n')) {
    if (!line.startsWith('|') || !line.includes('⚠')) continue
    const m = line.match(/[「『]([^」』]+)[」』]/)
    if (!m) continue
    const spoken = norm(m[1])
    if (spoken.length < 4) continue      // 太短會誤傷
    for (const c of timingCues) {
      if (norm(c.text).includes(spoken)) badNumberCues.add(c.i)
    }
  }
}

const clipAudioWindows = []

clips.forEach((clip, n) => {
  const tag = `#${clip.n ?? n + 1}`
  const { from_cue: from, to_cue: to } = clip
  if (typeof from !== 'number' || typeof to !== 'number') { push(`${tag} 缺 from_cue/to_cue`); return }
  if (!byIdx.has(from) || !byIdx.has(to)) { push(`${tag} cue 索引超出範圍（${from}-${to}）`); return }
  if (to < from) { push(`${tag} to_cue < from_cue`); return }

  const window = timingCues.filter((c) => c.i >= from && c.i <= to)
  const rawSec = Number((byIdx.get(to).end - byIdx.get(from).start).toFixed(2))

  // 刪除預算：整句刪＝扣整句 dur；部分刪＝按字數比例折算
  const cuts = clip.cuts || []
  const cutsForCue = (cue) => cuts.filter((cut) => cut.cue === cue)
  const isWholeCut = (cue) => cutsForCue(cue).some((cut) => cut.whole)
  const retainedText = (cue) => {
    const source = byIdx.get(cue)?.text ?? ''
    if (isWholeCut(cue)) return ''
    return cutsForCue(cue).reduce((text, cut) => cut.text ? text.replace(cut.text, '') : text, source)
  }
  const captionOverrides = clip.caption_overrides ?? []
  if (!Array.isArray(captionOverrides)) {
    push(`${tag} caption_overrides 必須是 array`)
  } else {
    const seenCaptionCues = new Set()
    for (const [index, override] of captionOverrides.entries()) {
      const label = `${tag} caption_overrides[${index}]`
      if (!override || typeof override !== 'object' || Array.isArray(override)) {
        push(`${label} 必須是 {cue,source_text,display_text,reason_ref}`)
        continue
      }
      const cue = byIdx.get(override.cue)
      if (!Number.isInteger(override.cue) || !cue) push(`${label} cue 不存在`)
      else if (override.cue < from || override.cue > to) push(`${label} cue ${override.cue} 不在片段窗 ${from}-${to} 內`)
      else if (cutsForCue(override.cue).length) push(`${label} cue ${override.cue} 同時有 cuts，不允許字幕覆寫與刪字疊用`)
      else if (override.source_text !== cue.text) push(`${label} source_text 與 current cue ${override.cue} 不一致`)
      if (seenCaptionCues.has(override.cue)) push(`${label} cue ${override.cue} 重複覆寫`)
      seenCaptionCues.add(override.cue)
      if (typeof override.display_text !== 'string' || !override.display_text.trim()) push(`${label} display_text 缺失`)
      else if (override.display_text === override.source_text) push(`${label} display_text 沒有實際修正`)
      if (typeof override.reason_ref !== 'string' || !override.reason_ref.trim()) push(`${label} reason_ref 缺失`)
    }
  }
  let cutSec = 0
  const validCutGroups = new Map()
  for (const cut of cuts) {
    const c = byIdx.get(cut?.cue)
    if (!c) { push(`${tag} 刪除清單指到不存在的 cue ${cut?.cue ?? '缺欄'}`); continue }
    if (c.i < from || c.i > to) { push(`${tag} 刪除清單的 cue ${cut.cue} 不在窗內`); continue }
    if (!validCutGroups.has(c.i)) validCutGroups.set(c.i, [])
    validCutGroups.get(c.i).push(cut)
  }
  for (const [cueIndex, cueCuts] of validCutGroups) {
    const cue = byIdx.get(cueIndex)
    const analysis = analyzeCueCuts(cueCuts, cue.text)
    analysis.errors.forEach((error) => push(`${tag} cue ${cueIndex}：${error}`))
    if (!analysis.errors.length) cutSec += cue.dur * analysis.deletedFraction
  }
  cutSec = Number(cutSec.toFixed(2))
  let effectiveRawSec = rawSec
  let effectiveCutSec = cutSec
  let effectiveFinalSec = Number((rawSec - cutSec).toFixed(2))
  let audioWindow = null
  if (audioTimelineRequired && audioTimeline) {
    const derived = deriveClipAudioWindow(
      clip,
      byIdx,
      audioTimeline.segments,
      audioMapOptions,
    )
    derived.errors.forEach(push)
    audioWindow = derived.audioWindow
    clipAudioWindows[n] = audioWindow
    if (audioWindow) {
      effectiveRawSec = audioWindow.raw_seconds
      effectiveCutSec = audioWindow.cut_seconds
      effectiveFinalSec = audioWindow.final_seconds
    }
  }

  // ① 成品長度。超短版是明示例外，兩個長度帶不重疊。
  const hasUltrashortKey = Object.prototype.hasOwnProperty.call(clip, 'ultrashort')
  if (hasUltrashortKey && clip.ultrashort !== true) {
    push(`${tag} ultrashort 必須是 boolean true；不用超短版請移除欄位`)
  }
  if (clip.ultrashort === true) {
    if (effectiveFinalSec < ULTRASHORT_MIN_SEC) {
      push(`${tag} 超短版成品 ${effectiveFinalSec}s < ${ULTRASHORT_MIN_SEC}s（原窗 ${effectiveRawSec}s − 刪 ${effectiveCutSec}s）`)
    } else if (effectiveFinalSec >= MIN_SEC) {
      push(`${tag} ultrashort 旗標與秒數不符：成品 ${effectiveFinalSec}s ≥ ${MIN_SEC}s，請移除旗標`)
    }
  } else if (effectiveFinalSec < MIN_SEC) {
    push(`${tag} 成品 ${effectiveFinalSec}s < ${MIN_SEC}s（原窗 ${effectiveRawSec}s − 刪 ${effectiveCutSec}s）。刪太多、窗太短，或缺 ultrashort:true`)
  } else if (effectiveFinalSec > MAX_SEC) {
    push(`${tag} 成品 ${effectiveFinalSec}s > ${MAX_SEC}s（原窗 ${effectiveRawSec}s − 刪 ${effectiveCutSec}s）。要再挑掉贅字或縮窗`)
  }

  // ② 宣稱秒數要對得上實算
  if (typeof clip.final_seconds !== 'number') {
    push(`${tag} 缺 final_seconds`)
  } else if (Math.abs(clip.final_seconds - effectiveFinalSec) > audioPolicy.declared_duration_tolerance_seconds) {
    push(`${tag} 宣稱 ${clip.final_seconds}s 但${audioTimelineRequired ? '正式音檔' : '實算'} ${effectiveFinalSec}s（差 ${Math.abs(clip.final_seconds - effectiveFinalSec).toFixed(1)}s）`)
  }

  // ③ 標題
  const title = clip.title || ''
  if (!title) push(`${tag} 缺標題`)
  if (title.length > TITLE_MAX) push(`${tag} 標題 ${title.length} 字，上限 ${TITLE_MAX}`)
  for (const banned of TITLE_BANNED) {
    if (title.includes(banned)) push(`${tag} 標題命中禁用樣式「${banned}」：「${title}」`)
  }

  // ④ v2 的三個語意 anchor：主角與答案都要在前 8 秒，收尾要靠近片尾。
  // 機器只驗 exact cue 與位置；「真的回答標題」仍由 Claude＋Codex 語意複核。
  if (strictV2) {
    const anchors = [
      ['subject_cue', SUBJECT_SEC, '主角'],
      ['answer_cue', ANSWER_SEC, '答案'],
    ]
    for (const [field, maxOffset, label] of anchors) {
      const cue = clip[field]
      if (typeof cue !== 'number') { push(`${tag} 缺 ${field}`); continue }
      const anchor = byIdx.get(cue)
      if (!anchor) push(`${tag} ${field} ${cue} 不存在`)
      else if (cue < from || cue > to) push(`${tag} ${field} ${cue} 不在片段窗 ${from}-${to} 內`)
      else {
        let offset = anchor.start - byIdx.get(from).start
        if (audioTimelineRequired && audioTimeline && audioWindow) {
          const mappedStart = mapSourceTime(anchor.start, audioTimeline.segments)
          const mappedEnd = mapSourceTime(anchor.end, audioTimeline.segments, terminalEndOptionsFor(anchor))
          if (mappedStart === null || mappedEnd === null || keptDurationBetween(anchor.start, anchor.end, audioTimeline.segments) <= 0) {
            push(`${tag} ${field} ${cue} 不在正式音檔 keep map`)
          } else {
            offset = mappedStart - audioWindow.from_seconds
          }
        }
        offset -= wholeCutDurationBetween(
          clip, byIdx, byIdx.get(from).start, anchor.start,
          audioTimelineRequired && audioTimeline && audioWindow ? audioTimeline.segments : null,
        )
        if (offset > maxOffset) push(`${tag} ${label}在第 ${offset.toFixed(1)}s，超過前 ${maxOffset}s`)
        if (isWholeCut(cue)) push(`${tag} ${label} cue ${cue} 被整句刪掉了`)
      }
    }

    const closingCue = clip.closing_cue
    if (typeof closingCue !== 'number') push(`${tag} 缺 closing_cue`)
    else {
      const closing = byIdx.get(closingCue)
      if (!closing) push(`${tag} closing_cue ${closingCue} 不存在`)
      else if (closingCue < from || closingCue > to) push(`${tag} closing_cue ${closingCue} 不在片段窗 ${from}-${to} 內`)
      else {
        let tail = byIdx.get(to).end - closing.end
        if (audioTimelineRequired && audioTimeline && audioWindow) {
          const mappedStart = mapSourceTime(closing.start, audioTimeline.segments)
          const mappedEnd = mapSourceTime(closing.end, audioTimeline.segments, terminalEndOptionsFor(closing))
          if (mappedStart === null || mappedEnd === null || keptDurationBetween(closing.start, closing.end, audioTimeline.segments) <= 0) {
            push(`${tag} closing_cue ${closingCue} 不在正式音檔 keep map`)
          } else {
            tail = audioWindow.to_seconds - mappedEnd
          }
        }
        tail -= wholeCutDurationBetween(
          clip, byIdx, closing.end, byIdx.get(to).end,
          audioTimelineRequired && audioTimeline && audioWindow ? audioTimeline.segments : null,
        )
        if (tail > CLOSING_TAIL_SEC) push(`${tag} 收尾後還拖了 ${tail.toFixed(1)}s，超過 ${CLOSING_TAIL_SEC}s`)
        if (isWholeCut(closingCue)) push(`${tag} 收尾 cue ${closingCue} 被整句刪掉了`)
      }
    }
  } else if (typeof clip.hook_cue === 'number') {
    const hook = byIdx.get(clip.hook_cue)
    if (!hook || clip.hook_cue < from || clip.hook_cue > to || isWholeCut(clip.hook_cue)) {
      push(`${tag} legacy hook_cue 無效`)
    }
  }

  // ⑤ 兩層證據必須綁 current、未刪除的原句，且種類不同。
  if (!Array.isArray(clip.evidence) || clip.evidence.length < policy.evidence.min_items) {
    push(`${tag} evidence 少於 ${policy.evidence.min_items} 層（只報一個數字加一句結論＝摘要，不是短影音）`)
  } else if (strictV2) {
    const kinds = new Set()
    clip.evidence.forEach((evidence, index) => {
      const label = `${tag} evidence[${index}]`
      if (!evidence || typeof evidence !== 'object' || Array.isArray(evidence)) {
        push(`${label} 必須是 {kind,cue,quote}`)
        return
      }
      if (!EVIDENCE_KINDS.has(evidence.kind)) push(`${label} kind「${evidence.kind ?? '缺欄'}」不在 policy allowlist`)
      else kinds.add(evidence.kind)
      if (!Number.isInteger(evidence.cue) || !byIdx.has(evidence.cue)) push(`${label} cue 不存在`)
      else if (evidence.cue < from || evidence.cue > to) push(`${label} cue ${evidence.cue} 不在片段窗 ${from}-${to} 內`)
      else if (typeof evidence.quote !== 'string' || evidence.quote.length < 2) push(`${label} quote 太短或缺欄`)
      else if (!retainedText(evidence.cue).includes(evidence.quote)) push(`${label} quote 不在 current 未刪原句：cue ${evidence.cue}「${evidence.quote}」`)
      else if (audioTimelineRequired && audioTimeline) {
        const cue = byIdx.get(evidence.cue)
        if (mapSourceTime(cue.start, audioTimeline.segments) === null || mapSourceTime(cue.end, audioTimeline.segments, terminalEndOptionsFor(cue)) === null || keptDurationBetween(cue.start, cue.end, audioTimeline.segments) <= 0) {
          push(`${label} cue ${evidence.cue} 不在正式音檔 keep map`)
        }
      }
    })
    if (kinds.size < policy.evidence.min_distinct_kinds) {
      push(`${tag} evidence 至少要有 ${policy.evidence.min_distinct_kinds} 種不同 kind（現在 ${kinds.size} 種）`)
    }
  }

  // ⑥ 型別
  if (!TYPES.includes(clip.type)) push(`${tag} type「${clip.type}」不在允許型別：${TYPES.join('／')}`)

  // ⑦ 錯誤數字不得入片（被整句刪掉的不算）
  const deletedWhole = new Set(cuts.filter((c) => c.whole).map((c) => c.cue))
  const badInside = window.filter((c) => badNumberCues.has(c.i) && !deletedWhole.has(c.i))
  if (badInside.length) {
    push(`${tag} 窗內含 recording-corrections 標 ⚠ 的錯誤數字，且沒刪掉：cue ${badInside.map((c) => c.i).join(', ')}`)
  }

  const timeLabel = audioWindow
    ? `正式音檔 ${formatAudioTime(audioWindow.from_seconds)}–${formatAudioTime(audioWindow.to_seconds)}`
    : `逐字稿 cue ${from}–${to}`
  console.log(`${tag} ${timeLabel}｜${title}`)
  console.log(`   原窗 ${effectiveRawSec}s − 刪 ${effectiveCutSec}s = 成品 ${effectiveFinalSec}s｜型：${clip.type}｜刪 ${cuts.length} 處`)
})

if (audioTimelineRequired && audioTimeline) {
  for (let index = 1; index < clipAudioWindows.length; index += 1) {
    const previous = clipAudioWindows[index - 1]
    const current = clipAudioWindows[index]
    if (previous && current && current.from_seconds <= previous.from_seconds) {
      push(`#${index + 1} 正式音檔時間沒有遞增`)
    }
  }
}

// 段落重疊檢查
for (let a = 0; a < clips.length; a++) {
  for (let b = a + 1; b < clips.length; b++) {
    const A = clips[a]; const B = clips[b]
    if (A.from_cue <= B.to_cue && B.from_cue <= A.to_cue) {
      push(`#${A.n ?? a + 1} 與 #${B.n ?? b + 1} 窗重疊，同一段素材不能剪兩支`)
    }
  }
}

console.log('')
if (warns.length) warns.forEach((w) => console.log(`⚠ ${w}`))
if (errors.length) {
  console.error(`❌ ${errors.length} 項不合規：`)
  errors.forEach((e) => console.error(`   ${e}`))
  process.exit(1)
}
console.log(`PASS: ${clips.length} 支全部合規（${audioTimelineRequired ? 'v3 正式音檔 keep-map 時間軸' : strictV2 ? 'v2 主角／前 8 秒答案／收尾／exact evidence' : 'legacy'}；一般 60-90s／明示超短版 20-59.99s）`)
