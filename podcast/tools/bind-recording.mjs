#!/usr/bin/env node
// bind-recording.mjs — 把錄音綁到它實際錄的那一版稿與卡（P0-9）
//
// 為什麼要這支（Codex R25 latent P0-6 · 三方簽字）：
//   最終 manifest 沒有 audio hash、錄音當下的 draft hash、時長或主持人 sign-off。
//   **錄了 vN-1 後又改 vN → 卡／Notion 是 vN、聲音還是 vN-1 → 聽眾聽到不同代號、日期或立場。**
//   目前唯一防線是主持人最後人工聽過，那是紀律不是機制。
//
// 綁定的意思：錄音當下，把「這段聲音」＋「當時的稿」＋「當時的卡」三者的指紋一起蓋章。
// 之後任何一邊被改動，`--verify` 就會指出是哪一邊漂了。
//
// 用法：
//   node tools/bind-recording.mjs ep40 --audio ep40/EP40.mp3 [--by 奎叔]
//   node tools/bind-recording.mjs ep40 --verify
//   node tools/bind-recording.mjs ep42 --exclude 財報開獎 --exclude 循環融資 --reason "錄音沒講到這兩組"
//   node tools/bind-recording.mjs ep48 --accept-card-adaptation 上週大小事 \
//     --reason "錄後依圖卡載體重寫" --evidence reviews/card-review.md \
//     --transcript ep48.srt --transcript-anchor 24:13-24:45 \
//     --reviewer Codex --reviewer Claude
//   node tools/bind-recording.mjs ep48 --revise-card-adaptation 上週大小事 \
//     --reason "同 scope 依新版卡片規範再轉譯" --evidence reviews/card-review-r2.md \
//     --transcript ep48.srt --transcript-anchor 24:13-24:45 \
//     --reviewer Codex --reviewer Claude \
//     [--migrate-legacy-adaptation-ledger]
//
// ⚠ --exclude 是 2026-08-02 補的。原本假設「ep<N>/ 底下所有卡都是這支錄音講過的」，
// 但 EP42 有三組卡，其中兩組是錄完之後才額外做的 IG 素材——錄音裡一個字都沒提到力成、台達電。
// 舊模型下只有兩條路：重綁（＝謊稱錄音背書了這些卡）或退回改動（＝不能做額外素材）。
// 兩條都錯。額外素材要能明文標成 out-of-scope，並記下理由，讓 verify 不再假裝它被背書過。
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFileSync } from 'node:child_process'

import {
  RECORDING_ADAPTATION_CLAIM_MODE,
  RECORDING_ADAPTATION_CHAIN_HEAD_ANCHOR_KEYS,
  RECORDING_ADAPTATION_CHAIN_ROOT_ANCHOR_KEYS,
  RECORDING_ADAPTATION_CHAIN_SCHEMA,
  RECORDING_ADAPTATION_REVISION_KEYS,
  RECORDING_ADAPTATION_ROOT_KEYS,
  RECORDING_CARD_EXT,
  recordingAdaptationReceiptSha256,
  recordingCardKind,
  recordingReviewEvidenceErrors,
  recordingReviewerIdentity,
} from './lib/recording-adaptation-chain.mjs'
import {
  RECORDING_TEXT_CORRECTION_CLAIM_MODE,
  RECORDING_TEXT_CORRECTION_CHAIN_HEAD_ANCHOR_KEYS,
  RECORDING_TEXT_CORRECTION_CHAIN_ROOT_ANCHOR_KEYS,
  RECORDING_TEXT_CORRECTION_CHAIN_SCHEMA,
  RECORDING_TEXT_CORRECTION_REVISION_KEYS,
  RECORDING_TEXT_CORRECTION_ROOT_KEYS,
  recordingTextCorrectionReceiptSha256,
  recordingTextCorrectionReviewEvidenceErrors,
} from './lib/recording-text-correction-chain.mjs'
import { boundCardFormatReceipt } from './lib/bound-method-snapshots.mjs'

const podcastDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const epArg = process.argv[2]
if (!epArg) {
  console.error('用法：node tools/bind-recording.mjs ep40 --audio <mp3> [--by <人>]｜--verify｜--accept-card-adaptation <scope> ...｜--revise-card-adaptation <scope> ...｜--accept-text-correction <id> ...｜--revise-text-correction <id> ...')
  process.exit(2)
}
const epDir = path.join(podcastDir, epArg)
const bindPath = path.join(epDir, 'recording-binding.json')
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')
const arg = (name) => { const i = process.argv.indexOf(name); return i !== -1 ? process.argv[i + 1] : null }
const args = (name) => process.argv.reduce((out, value, index) => (
  value === name && process.argv[index + 1] ? [...out, process.argv[index + 1]] : out
), [])
const fail = (message, code = 1) => {
  console.error(message)
  process.exit(code)
}
const posixRel = (from, to) => path.relative(from, to).split(path.sep).join('/')
const isWithin = (root, candidate) => {
  const rel = path.relative(root, candidate)
  return rel === '' || (!rel.startsWith(`..${path.sep}`) && rel !== '..' && !path.isAbsolute(rel))
}

if (!isWithin(podcastDir, epDir) || epDir === podcastDir) {
  fail(`❌ episode path escape：${epArg} 不在 podcast episode 範圍內`, 2)
}

const assertNoSymlinkComponents = (root, candidate, label) => {
  if (!isWithin(root, candidate)) throw new Error(`${label} path escape：不在允許範圍內`)
  const parts = path.relative(root, candidate).split(path.sep).filter(Boolean)
  let cursor = root
  if (fs.existsSync(cursor) && fs.lstatSync(cursor).isSymbolicLink()) throw new Error(`${label} 不得經過 symlink`)
  for (const part of parts) {
    cursor = path.join(cursor, part)
    if (!fs.existsSync(cursor)) throw new Error(`${label} 不存在：${posixRel(root, cursor)}`)
    if (fs.lstatSync(cursor).isSymbolicLink()) throw new Error(`${label} 不得是或經過 symlink：${posixRel(root, cursor)}`)
  }
}

const assertNoSymlinksInTree = (root, label) => {
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, entry.name)
      if (entry.isSymbolicLink()) throw new Error(`${label} 內不得含 symlink：${posixRel(root, abs)}`)
      if (entry.isDirectory()) walk(abs)
    }
  }
  walk(root)
}

const resolveEpisodeArtifact = (raw, label, { extensions = null } = {}) => {
  if (typeof raw !== 'string' || !raw.trim()) throw new Error(`${label} 不得為空`)
  if (path.isAbsolute(raw)) throw new Error(`${label} path escape：只接受 episode 內相對路徑`)
  const fromPodcast = path.resolve(podcastDir, raw)
  const fromEpisode = path.resolve(epDir, raw)
  const abs = isWithin(epDir, fromPodcast) ? fromPodcast : fromEpisode
  if (!isWithin(epDir, abs)) throw new Error(`${label} path escape：${raw} 在 episode 範圍外`)
  assertNoSymlinkComponents(epDir, abs, label)
  const stat = fs.statSync(abs)
  if (!stat.isFile()) throw new Error(`${label} 必須是 regular file：${raw}`)
  if (stat.nlink > 1) throw new Error(`${label} 不得是 hardlink：${raw}`)
  if (extensions && !extensions.some((ext) => abs.toLowerCase().endsWith(ext))) {
    throw new Error(`${label} 副檔名不合法：${raw}`)
  }
  return { abs, rel: posixRel(epDir, abs), sha256: sha(abs), bytes: stat.size }
}

const resolvePodcastArtifact = (raw, label) => {
  if (typeof raw !== 'string' || !raw.trim() || path.isAbsolute(raw)) {
    throw new Error(`${label} path escape：只接受 podcast 內相對路徑`)
  }
  const abs = path.resolve(podcastDir, raw)
  if (!isWithin(podcastDir, abs)) throw new Error(`${label} path escape：${raw} 在 podcast 範圍外`)
  assertNoSymlinkComponents(podcastDir, abs, label)
  const stat = fs.statSync(abs)
  if (!stat.isFile()) throw new Error(`${label} 必須是 regular file：${raw}`)
  if (stat.nlink > 1) throw new Error(`${label} 不得是 hardlink：${raw}`)
  return { abs, rel: posixRel(podcastDir, abs), sha256: sha(abs), bytes: stat.size }
}

const resolveScope = (raw) => {
  if (typeof raw !== 'string' || !raw.trim() || raw === '.') throw new Error('adaptation scope 不得為空或整個 episode')
  if (path.isAbsolute(raw)) throw new Error('adaptation scope path escape：只接受 episode 內相對目錄')
  const fromPodcast = path.resolve(podcastDir, raw)
  const fromEpisode = path.resolve(epDir, raw)
  const abs = isWithin(epDir, fromPodcast) ? fromPodcast : fromEpisode
  if (!isWithin(epDir, abs) || abs === epDir) throw new Error(`adaptation scope path escape：${raw} 在 episode 範圍外`)
  assertNoSymlinkComponents(epDir, abs, 'adaptation scope')
  if (!fs.statSync(abs).isDirectory()) throw new Error(`adaptation scope 必須是目錄：${raw}`)
  assertNoSymlinksInTree(abs, 'adaptation scope')
  return { abs, rel: posixRel(epDir, abs) }
}

const resolveCanonical = () => {
  const bound = boundCardFormatReceipt({ podcastDir, episode: epArg })
  const abs = path.join(podcastDir, bound?.rel ?? 'card-format-system.md')
  assertNoSymlinkComponents(podcastDir, abs, 'canonical card format')
  const stat = fs.statSync(abs)
  if (!stat.isFile()) throw new Error('canonical card format 必須是 regular file')
  if (stat.nlink > 1) throw new Error('canonical card format 不得是 hardlink')
  return bound ?? { rel: 'card-format-system.md', sha256: sha(abs), bytes: stat.size }
}

const scopeCovers = (scope, rel) => rel === scope || rel.startsWith(`${scope}/`)
const scopesOverlap = (a, b) => scopeCovers(a, b) || scopeCovers(b, a)
const targetShape = (target) => ({
  kind: target.kind,
  rel: target.rel,
  sha256: target.sha256,
  bytes: target.bytes,
})
const targetSignature = (target) => `${target.kind}\0${target.rel}\0${target.sha256}\0${target.bytes}`
const sameTargetSet = (a, b) => {
  const left = [...a].map(targetSignature).sort()
  const right = [...b].map(targetSignature).sort()
  return left.length === right.length && left.every((value, index) => value === right[index])
}

const parseTimestamp = (raw) => {
  const normalized = raw.replace(',', '.')
  const parts = normalized.split(':')
  if (parts.length !== 2 && parts.length !== 3) throw new Error(`transcript anchor 時間格式錯誤：${raw}`)
  if (!parts.every((part) => /^\d+(?:\.\d+)?$/.test(part))) throw new Error(`transcript anchor 時間格式錯誤：${raw}`)
  const values = parts.map(Number)
  const seconds = values.at(-1)
  if (!Number.isFinite(seconds) || seconds >= 60) throw new Error(`transcript anchor 秒數超界：${raw}`)
  if (parts.length === 3 && values[1] >= 60) throw new Error(`transcript anchor 分鐘超界：${raw}`)
  return parts.length === 2
    ? (values[0] * 60) + values[1]
    : (values[0] * 3600) + (values[1] * 60) + values[2]
}

const parseAnchor = (raw) => {
  const match = typeof raw === 'string' ? raw.match(/^([^\s-]+)-([^\s-]+)$/) : null
  if (!match) throw new Error(`transcript anchor 必須是 start-end：${raw ?? '空'}`)
  const startSeconds = parseTimestamp(match[1])
  const endSeconds = parseTimestamp(match[2])
  if (startSeconds >= endSeconds) throw new Error(`transcript anchor 起點必須早於終點：${raw}`)
  return { raw, start_seconds: startSeconds, end_seconds: endSeconds }
}

const validateTranscriptAnchors = (transcriptAbs, anchors) => {
  const content = fs.readFileSync(transcriptAbs, 'utf8')
  const cueIntervals = [...content.matchAll(/((?:\d+:)?\d+:\d{2}(?:[,.]\d+)?)\s*-->\s*((?:\d+:)?\d+:\d{2}(?:[,.]\d+)?)/g)]
    .map((match) => ({ start: parseTimestamp(match[1]), end: parseTimestamp(match[2]) }))
  const pointContent = content.replace(/^.*-->.*$/gm, '')
  const pointTimestamps = [...pointContent.matchAll(/(?:^|[^\d])((?:\d+:)?\d+:\d{2}(?:[,.]\d+)?)(?!\d)/gm)]
    .map((match) => parseTimestamp(match[1]))
  const timestamps = [
    ...cueIntervals.flatMap((cue) => [cue.start, cue.end]),
    ...pointTimestamps,
  ]
  if (!timestamps.length) throw new Error('transcript 沒有可核對的時間碼，不能使用 start-end anchor')
  const maxTimestamp = Math.max(...timestamps)
  for (const anchor of anchors) {
    if (anchor.end_seconds > maxTimestamp + 0.001) {
      throw new Error(`transcript anchor 超出 current transcript 時間碼：${anchor.raw} > ${maxTimestamp}s`)
    }
    const overlapsCue = cueIntervals.some((cue) => cue.start < anchor.end_seconds
      && anchor.start_seconds < cue.end)
    const containsPoint = pointTimestamps.some((timestamp) => timestamp >= anchor.start_seconds
      && timestamp <= anchor.end_seconds)
    if (!overlapsCue && !containsPoint) {
      throw new Error(`transcript anchor 沒有碰到 current transcript 的實際 cue／口播時間點：${anchor.raw}`)
    }
  }
}

try {
  assertNoSymlinkComponents(podcastDir, epDir, 'episode')
} catch (error) {
  fail(`❌ ${error.message}`, 2)
}

// 綁定對象：稿 + 上架文案 + 所有卡（HTML 與圖）。少綁任何一項，那一項就能無聲漂走。
//
// 卡的擺法兩種都有：EP40 放子目錄（下週族群風向/*.png）、EP39 放頂層（EP39-本週族群榜-*.jpg）。
// 只掃子目錄或只認 .png 會靜默漏掉整批卡——那正是這支要堵的洞，不能自己犯。
const CARD_EXT = RECORDING_CARD_EXT
const kindOf = recordingCardKind
const collectTargets = () => {
  const out = []
  for (const rel of ['draft.md', 'title-and-description.md', 'rundown.md', 'research.md']) {
    const p = path.join(epDir, rel)
    if (!fs.existsSync(p)) continue
    const stat = fs.lstatSync(p)
    if (stat.isSymbolicLink()) throw new Error(`text target 不得是 symlink：${rel}`)
    if (!stat.isFile() || stat.nlink > 1) throw new Error(`text target 必須是非 hardlink 的 regular file：${rel}`)
    out.push({ kind: 'text', rel, sha256: sha(p), bytes: stat.size })
  }
  const walk = (dir, prefix) => {
    for (const d of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const abs = path.join(dir, d.name)
      const rel = prefix ? `${prefix}/${d.name}` : d.name
      if (d.isSymbolicLink()) {
        if (CARD_EXT.test(d.name)) throw new Error(`card target 不得是 symlink：${rel}`)
        continue
      }
      if (d.isDirectory()) { walk(abs, rel); continue }
      if (!CARD_EXT.test(d.name)) continue
      const stat = fs.lstatSync(abs)
      if (!stat.isFile() || stat.nlink > 1) throw new Error(`card target 必須是非 hardlink 的 regular file：${rel}`)
      out.push({ kind: kindOf(d.name), rel, sha256: sha(abs), bytes: stat.size })
    }
  }
  walk(epDir, '')
  return out
}

// 時長：有 ffprobe 就用，沒有就誠實留 null。不要用檔案大小猜——bitrate 會變。
// ffprobe 常裝在 homebrew 但不在 sandbox PATH 裡（EP42 前每一集都因此留 null，
// 害「稿長 vs 實錄」沒有基準線）。所以自己找，不靠呼叫端的 PATH。
const FFPROBE_CANDIDATES = ['ffprobe', '/opt/homebrew/bin/ffprobe', '/usr/local/bin/ffprobe']
const probeDuration = (audioPath) => {
  for (const bin of FFPROBE_CANDIDATES) {
    try {
      const out = execFileSync(bin, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', audioPath], { encoding: 'utf8' })
      const secs = Number(out.trim())
      if (Number.isFinite(secs)) return Math.round(secs)
    } catch { /* 換下一個候選 */ }
  }
  return null
}

const readBinding = () => {
  let binding
  try {
    binding = JSON.parse(fs.readFileSync(bindPath, 'utf8'))
  } catch (error) {
    throw new Error(`recording-binding.json 不是合法 JSON：${error.message}`)
  }
  if (!Array.isArray(binding.targets)) throw new Error('recording-binding.targets 必須是 array')
  const rels = new Set()
  for (const target of binding.targets) {
    if (!target || !['text', 'card_html', 'card_image'].includes(target.kind)) {
      throw new Error('recording-binding.targets 含未知 kind')
    }
    if (typeof target.rel !== 'string' || !target.rel || rels.has(target.rel)) {
      throw new Error(`recording-binding.targets 路徑缺失或重複：${target?.rel ?? '空'}`)
    }
    if (path.posix.isAbsolute(target.rel) || target.rel.includes('\\')
      || path.posix.normalize(target.rel) !== target.rel || target.rel === '..') {
      throw new Error(`recording-binding.targets 路徑不是 canonical episode relative path：${target.rel}`)
    }
    if (!/^[a-f0-9]{64}$/.test(target.sha256) || !Number.isInteger(target.bytes) || target.bytes < 0) {
      throw new Error(`recording-binding.targets 指紋格式錯誤：${target.rel}`)
    }
    rels.add(target.rel)
  }
  if (binding.post_record_adaptations !== undefined && !Array.isArray(binding.post_record_adaptations)) {
    throw new Error('recording-binding.post_record_adaptations 必須是 array')
  }
  if (binding.post_record_text_corrections !== undefined && !Array.isArray(binding.post_record_text_corrections)) {
    throw new Error('recording-binding.post_record_text_corrections 必須是 array')
  }
  return binding
}

const validateReceiptArtifact = (receipt, label, options = {}) => {
  if (!receipt || typeof receipt.rel !== 'string' || !/^[a-f0-9]{64}$/.test(receipt.sha256)) {
    throw new Error(`${label} receipt 缺 rel／sha256`)
  }
  assertExactKeys(receipt, ['rel', 'sha256', 'bytes', ...(options.extraKeys ?? [])], `${label} receipt`)
  const current = resolveEpisodeArtifact(receipt.rel, label, options)
  if (current.sha256 !== receipt.sha256 || current.bytes !== receipt.bytes) {
    throw new Error(`${label} 漂移：${receipt.rel}`)
  }
  return current
}

const assertExactKeys = (value, expected, label) => {
  const actual = Object.keys(value).sort()
  const wanted = [...expected].sort()
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) {
    throw new Error(`${label} 欄位必須精確等於 ${wanted.join('/')}`)
  }
}

const validateStoredTargetList = (targets, scope, label) => {
  if (!Array.isArray(targets) || !targets.length) throw new Error(`${label} 必須是非空 array`)
  const seen = new Set()
  for (const target of targets) {
    if (!target || typeof target !== 'object') throw new Error(`${label} 含非 object target`)
    assertExactKeys(target, ['kind', 'rel', 'sha256', 'bytes'], label)
    if (!['card_html', 'card_image'].includes(target.kind)
      || typeof target.rel !== 'string' || !scopeCovers(scope, target.rel)
      || path.posix.isAbsolute(target.rel) || target.rel.includes('\\')
      || path.posix.normalize(target.rel) !== target.rel
      || !/^[a-f0-9]{64}$/.test(target.sha256)
      || !Number.isInteger(target.bytes) || target.bytes < 0) {
      throw new Error(`${label} 只允許 scope 內含合法指紋的 card_html/card_image`)
    }
    if (seen.has(target.rel)) throw new Error(`${label} target rel 重複：${target.rel}`)
    seen.add(target.rel)
  }
}

const validateStoredCanonical = (receipt, scope) => {
  if (!receipt || typeof receipt !== 'object') throw new Error(`adaptation ${scope} 缺 canonical card format receipt`)
  assertExactKeys(receipt, ['rel', 'sha256', 'bytes'], `adaptation ${scope} canonical_card_format`)
  if (receipt.rel !== resolveCanonical().rel
    || !/^[a-f0-9]{64}$/.test(receipt.sha256)
    || !Number.isInteger(receipt.bytes) || receipt.bytes < 0) {
    throw new Error(`adaptation ${scope} canonical card format path／指紋不合法`)
  }
}

const validateStoredTextTargetList = (targets, label) => {
  if (!Array.isArray(targets) || !targets.length) throw new Error(`${label} 必須是非空 array`)
  const seen = new Set()
  for (const target of targets) {
    if (!target || typeof target !== 'object' || Array.isArray(target)) throw new Error(`${label} 含非 object target`)
    assertExactKeys(target, ['kind', 'rel', 'sha256', 'bytes'], label)
    if (target.kind !== 'text'
      || typeof target.rel !== 'string' || !target.rel
      || path.posix.isAbsolute(target.rel) || target.rel.includes('\\')
      || path.posix.normalize(target.rel) !== target.rel || target.rel === '..'
      || !/^[a-f0-9]{64}$/.test(target.sha256)
      || !Number.isInteger(target.bytes) || target.bytes < 0) {
      throw new Error(`${label} 只允許含合法指紋的 text target`)
    }
    if (seen.has(target.rel)) throw new Error(`${label} target rel 重複：${target.rel}`)
    seen.add(target.rel)
  }
}

const validateStoredAuthorityArtifacts = (artifacts, correctionId) => {
  if (!Array.isArray(artifacts) || !artifacts.length) {
    throw new Error(`text correction ${correctionId} authority_artifacts 至少一筆`)
  }
  const seen = new Set()
  for (const [index, artifact] of artifacts.entries()) {
    const label = `text correction ${correctionId} authority artifact[${index}]`
    const current = validateReceiptArtifact(artifact, label, { extensions: ['.md', '.json'] })
    if (seen.has(current.rel)) throw new Error(`${label} rel 重複：${current.rel}`)
    seen.add(current.rel)
  }
}

const sameRelSet = (left, right) => {
  const a = [...left].map((target) => target.rel).sort()
  const b = [...right].map((target) => target.rel).sort()
  return a.length === b.length && a.every((rel, index) => rel === b[index])
}

const validateTextCorrections = (binding, currentTargets, { allowLatestDrift = false } = {}) => {
  const corrections = binding.post_record_text_corrections ?? []
  if (!Array.isArray(corrections)) throw new Error('recording-binding.post_record_text_corrections 必須是 array')
  const chains = new Map()
  const targetOwners = new Map()
  for (const [index, correction] of corrections.entries()) {
    const label = `post_record_text_corrections[${index}]`
    if (!correction || typeof correction !== 'object' || Array.isArray(correction)) {
      throw new Error(`${label} 必須是 object`)
    }
    const correctionId = correction.correction_id
    if (typeof correctionId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{2,127}$/.test(correctionId)) {
      throw new Error(`${label}.correction_id 不合法`)
    }
    const chain = chains.get(correctionId) ?? []
    const previous = chain.at(-1)
    assertExactKeys(
      correction,
      previous ? RECORDING_TEXT_CORRECTION_REVISION_KEYS : RECORDING_TEXT_CORRECTION_ROOT_KEYS,
      previous ? `${label} revision receipt` : `${label} root receipt`,
    )
    const revision = previous ? correction.revision : 1
    if (previous) {
      if (!Number.isInteger(correction.revision) || correction.revision !== previous.revision + 1) {
        throw new Error(`${label}.revision chain 版本必須是 ${previous.revision + 1}`)
      }
      if (correction.supersedes_receipt_sha256 !== recordingTextCorrectionReceiptSha256(previous.entry)) {
        throw new Error(`${label}.supersedes_receipt_sha256 不一致，text correction revision chain 斷裂`)
      }
    }
    if (correction.claim_mode !== RECORDING_TEXT_CORRECTION_CLAIM_MODE) {
      throw new Error(`text correction ${correctionId} claim_mode 必須是 ${RECORDING_TEXT_CORRECTION_CLAIM_MODE}`)
    }
    if (typeof correction.accepted_at !== 'string' || !correction.accepted_at.trim()) {
      throw new Error(`text correction ${correctionId} 缺 accepted_at`)
    }
    if (typeof correction.reason !== 'string' || !correction.reason.trim()) {
      throw new Error(`text correction ${correctionId} 缺 reason`)
    }
    if (!Array.isArray(correction.reviewers)
      || correction.reviewers.some((value) => typeof value !== 'string' || !value.trim())) {
      throw new Error(`text correction ${correctionId} reviewers 不得為空`)
    }
    const reviewerIdentities = correction.reviewers.map(recordingReviewerIdentity)
    if (new Set(reviewerIdentities).size < 2
      || new Set(reviewerIdentities).size !== reviewerIdentities.length) {
      throw new Error(`text correction ${correctionId} 至少需要兩名不同 reviewer`)
    }

    validateStoredTextTargetList(correction.old_targets, `text correction ${correctionId} old_targets`)
    validateStoredTextTargetList(correction.current_targets, `text correction ${correctionId} current_targets`)
    if (!sameRelSet(correction.old_targets, correction.current_targets)) {
      throw new Error(`text correction ${correctionId} old/current target rels 必須完全相同`)
    }
    const rels = new Set(correction.old_targets.map((target) => target.rel))
    const baseline = binding.targets
      .filter((target) => target.kind === 'text' && rels.has(target.rel))
      .map(targetShape)
    if (baseline.length !== rels.size || !sameTargetSet(correction.old_targets, baseline)) {
      throw new Error(`text correction ${correctionId} old_targets 必須精確等於原錄音 binding baseline`)
    }
    if (!previous) {
      if (sameTargetSet(correction.old_targets, correction.current_targets)) {
        throw new Error(`text correction ${correctionId} 沒有真實 text drift，不需要 receipt`)
      }
      for (const rel of rels) {
        const owner = targetOwners.get(rel)
        if (owner) throw new Error(`text correction target 重疊：${rel} 已屬於 ${owner}`)
        targetOwners.set(rel, correctionId)
      }
    } else {
      if (!sameRelSet(previous.entry.current_targets, correction.current_targets)) {
        throw new Error(`text correction ${correctionId} revision 不得擴張或縮減 target set`)
      }
      if (sameTargetSet(previous.entry.current_targets, correction.current_targets)) {
        throw new Error(`text correction ${correctionId} revision ${revision} 沒有 current text 變更`)
      }
    }

    validateReceiptArtifact(correction.correction_note, `text correction ${correctionId} correction note`, { extensions: ['.md', '.json'] })
    validateStoredAuthorityArtifacts(correction.authority_artifacts, correctionId)
    const evidence = validateReceiptArtifact(correction.review_evidence, `text correction ${correctionId} review evidence`, { extensions: ['.md', '.json'] })
    if (chain.some(({ entry: prior }) => prior.review_evidence.rel === correction.review_evidence.rel
      || prior.review_evidence.sha256 === correction.review_evidence.sha256)) {
      throw new Error(`text correction ${correctionId} revision evidence 必須使用唯一 path 與 SHA`)
    }
    const transcript = validateReceiptArtifact(correction.transcript, `text correction ${correctionId} transcript`, {
      extensions: ['.srt', '.txt', '.md', '.json'],
      extraKeys: ['anchors'],
    })
    if (!Array.isArray(correction.transcript.anchors) || !correction.transcript.anchors.length) {
      throw new Error(`text correction ${correctionId} transcript anchors 不得為空`)
    }
    const anchorRaws = new Set()
    for (const stored of correction.transcript.anchors) {
      if (!stored || typeof stored !== 'object' || Array.isArray(stored)) {
        throw new Error(`text correction ${correctionId} transcript anchor 必須是 object`)
      }
      assertExactKeys(stored, ['raw', 'start_seconds', 'end_seconds'], `text correction ${correctionId} transcript anchor`)
      const parsed = parseAnchor(stored.raw)
      if (stored.start_seconds !== parsed.start_seconds || stored.end_seconds !== parsed.end_seconds) {
        throw new Error(`text correction ${correctionId} transcript anchor seconds 不一致：${parsed.raw}`)
      }
      if (anchorRaws.has(parsed.raw)) throw new Error(`text correction ${correctionId} transcript anchor 重複：${parsed.raw}`)
      anchorRaws.add(parsed.raw)
    }
    validateTranscriptAnchors(transcript.abs, correction.transcript.anchors)
    const reviewErrors = recordingTextCorrectionReviewEvidenceErrors({
      evidence: fs.readFileSync(evidence.abs, 'utf8'),
      reviewers: correction.reviewers,
      correctionId,
      revision,
      claimMode: correction.claim_mode,
      reason: correction.reason,
      oldTargets: correction.old_targets,
      currentTargets: correction.current_targets,
      correctionNote: correction.correction_note,
      authorityArtifacts: correction.authority_artifacts,
      transcript: correction.transcript,
    })
    if (reviewErrors.length) throw new Error(reviewErrors.join('；'))
    chain.push({ entry: correction, revision, index })
    chains.set(correctionId, chain)
  }

  const schema = binding.post_record_text_correction_chain_schema
  const rootLedger = binding.post_record_text_correction_chain_roots
  const headLedger = binding.post_record_text_correction_chain_heads
  if (corrections.length || schema !== undefined || rootLedger !== undefined || headLedger !== undefined) {
    if (schema !== RECORDING_TEXT_CORRECTION_CHAIN_SCHEMA) {
      throw new Error(`post_record_text_correction_chain_schema 必須是 ${RECORDING_TEXT_CORRECTION_CHAIN_SCHEMA}`)
    }
    if (!Array.isArray(rootLedger) || !Array.isArray(headLedger)) {
      throw new Error('text correction chain schema 存在時，root/head ledgers 必須同時存在')
    }
    const rootsById = new Map()
    for (const [index, anchor] of rootLedger.entries()) {
      const label = `post_record_text_correction_chain_roots[${index}]`
      if (!anchor || typeof anchor !== 'object' || Array.isArray(anchor)) throw new Error(`${label} 必須是 object`)
      assertExactKeys(anchor, RECORDING_TEXT_CORRECTION_CHAIN_ROOT_ANCHOR_KEYS, label)
      if (typeof anchor.correction_id !== 'string' || !/^[a-f0-9]{64}$/.test(anchor.root_receipt_sha256)) {
        throw new Error(`${label} correction_id/root_receipt_sha256 不合法`)
      }
      if (rootsById.has(anchor.correction_id)) throw new Error(`${label}.correction_id 重複：${anchor.correction_id}`)
      rootsById.set(anchor.correction_id, anchor.root_receipt_sha256)
    }
    if (rootsById.size !== chains.size) throw new Error('text correction root ledger 必須精確涵蓋所有 correction chain')
    for (const [correctionId, chain] of chains) {
      if (rootsById.get(correctionId) !== recordingTextCorrectionReceiptSha256(chain[0].entry)) {
        throw new Error(`text correction ${correctionId} chain root anchor 不一致`)
      }
    }
    const headsById = new Map()
    for (const [index, anchor] of headLedger.entries()) {
      const label = `post_record_text_correction_chain_heads[${index}]`
      if (!anchor || typeof anchor !== 'object' || Array.isArray(anchor)) throw new Error(`${label} 必須是 object`)
      assertExactKeys(anchor, RECORDING_TEXT_CORRECTION_CHAIN_HEAD_ANCHOR_KEYS, label)
      if (typeof anchor.correction_id !== 'string' || !/^[a-f0-9]{64}$/.test(anchor.head_receipt_sha256)) {
        throw new Error(`${label} correction_id/head_receipt_sha256 不合法`)
      }
      if (headsById.has(anchor.correction_id)) throw new Error(`${label}.correction_id 重複：${anchor.correction_id}`)
      headsById.set(anchor.correction_id, anchor.head_receipt_sha256)
    }
    if (headsById.size !== chains.size) throw new Error('text correction head ledger 必須精確涵蓋所有 correction chain')
    for (const [correctionId, chain] of chains) {
      if (headsById.get(correctionId) !== recordingTextCorrectionReceiptSha256(chain.at(-1).entry)) {
        throw new Error(`text correction ${correctionId} chain head anchor 不一致`)
      }
    }
  }

  const currentByRel = new Map(currentTargets.map((target) => [target.rel, target]))
  const latest = []
  const correctedTextRels = new Set()
  const latestDrift = []
  for (const [correctionId, chain] of chains) {
    const entry = chain.at(-1).entry
    latest.push(entry)
    const expectedCurrent = entry.current_targets.map((target) => currentByRel.get(target.rel)).filter(Boolean)
    if (expectedCurrent.length !== entry.current_targets.length || !sameTargetSet(entry.current_targets, expectedCurrent)) {
      latestDrift.push({ correctionId, message: `text correction ${correctionId} current text 又漂移` })
    }
    for (const target of entry.current_targets) correctedTextRels.add(target.rel)
  }
  if (!allowLatestDrift && latestDrift.length) throw new Error(latestDrift[0].message)
  return { entries: corrections, chains, latest, correctedTextRels, latestDrift }
}

const validateAdaptations = (
  binding,
  currentTargets,
  { allowLatestDrift = false, allowLegacyChainMigration = false } = {},
) => {
  const adaptations = binding.post_record_adaptations ?? []
  const chains = new Map()
  for (const [index, adaptation] of adaptations.entries()) {
    const label = `post_record_adaptations[${index}]`
    if (!adaptation || typeof adaptation !== 'object' || Array.isArray(adaptation)) {
      throw new Error(`${label} 含非 object receipt`)
    }
    const scope = resolveScope(adaptation.scope)
    if (scope.rel !== adaptation.scope) throw new Error(`adaptation scope 必須是 canonical relative path：${adaptation.scope}`)
    for (const otherScope of chains.keys()) {
      if (otherScope !== scope.rel && scopesOverlap(otherScope, scope.rel)) {
        throw new Error(`duplicate scope／重疊 scope：${scope.rel}`)
      }
    }
    const chain = chains.get(scope.rel) ?? []
    const previous = chain.at(-1)
    if (!previous) {
      assertExactKeys(adaptation, RECORDING_ADAPTATION_ROOT_KEYS, `${label} root receipt`)
    } else {
      assertExactKeys(adaptation, RECORDING_ADAPTATION_REVISION_KEYS, `${label} same-scope revision receipt`)
      if (!Number.isInteger(adaptation.revision) || adaptation.revision !== previous.revision + 1) {
        throw new Error(`${label} revision chain 版本必須是 ${previous.revision + 1}`)
      }
      const expectedLink = recordingAdaptationReceiptSha256(previous.entry)
      if (adaptation.supersedes_receipt_sha256 !== expectedLink) {
        throw new Error(`${label} supersedes_receipt_sha256 不一致，revision chain 斷裂`)
      }
    }
    if (adaptation.claim_mode !== RECORDING_ADAPTATION_CLAIM_MODE) {
      throw new Error(`adaptation ${scope.rel} claim_mode 不合法`)
    }
    if (typeof adaptation.accepted_at !== 'string' || !adaptation.accepted_at.trim()) {
      throw new Error(`adaptation ${scope.rel} 缺 accepted_at`)
    }
    if (typeof adaptation.reason !== 'string' || !adaptation.reason.trim()) {
      throw new Error(`adaptation ${scope.rel} 缺 reason`)
    }
    if (!Array.isArray(adaptation.reviewers)
      || adaptation.reviewers.some((value) => typeof value !== 'string' || !value.trim())) {
      throw new Error(`adaptation ${scope.rel} reviewer 不得為空`)
    }
    const storedReviewerIdentities = adaptation.reviewers.map(recordingReviewerIdentity)
    if (new Set(storedReviewerIdentities).size < 2) {
      throw new Error(`adaptation ${scope.rel} 至少需要兩名不同 reviewer`)
    }
    if (new Set(storedReviewerIdentities).size !== storedReviewerIdentities.length) {
      throw new Error(`adaptation ${scope.rel} reviewer 不得重複 identity`)
    }

    validateStoredTargetList(adaptation.old_targets, scope.rel, `adaptation ${scope.rel} old_targets`)
    validateStoredTargetList(adaptation.current_targets, scope.rel, `adaptation ${scope.rel} current_targets`)
    const oldExpected = binding.targets.filter((target) => scopeCovers(scope.rel, target.rel)).map(targetShape)
    if (!oldExpected.length || !sameTargetSet(adaptation.old_targets, oldExpected)) {
      throw new Error(`adaptation ${scope.rel} old target hashes 與錄音當時 targets 不一致`)
    }
    if (!previous && sameTargetSet(adaptation.old_targets, adaptation.current_targets)) {
      throw new Error(`adaptation ${scope.rel} root old/current targets 沒有 card drift`)
    }
    validateStoredCanonical(adaptation.canonical_card_format, scope.rel)
    if (previous
      && sameTargetSet(previous.entry.current_targets, adaptation.current_targets)
      && previous.entry.canonical_card_format.sha256 === adaptation.canonical_card_format.sha256
      && previous.entry.canonical_card_format.bytes === adaptation.canonical_card_format.bytes) {
      throw new Error(`adaptation ${scope.rel} revision ${adaptation.revision} 沒有 current card 或 canonical 變更`)
    }

    const evidence = validateReceiptArtifact(adaptation.review_evidence, 'review evidence', { extensions: ['.md', '.json'] })
    if (chain.some(({ entry: prior }) => prior.review_evidence.rel === adaptation.review_evidence.rel
      || prior.review_evidence.sha256 === adaptation.review_evidence.sha256)) {
      throw new Error(`adaptation ${scope.rel} revision evidence 必須在整條 chain 使用唯一 path 與 SHA，不得循環重用`)
    }
    const evidenceText = fs.readFileSync(evidence.abs, 'utf8')
    const transcript = validateReceiptArtifact(adaptation.transcript, 'transcript', {
      extensions: ['.srt', '.txt', '.md', '.json'],
      extraKeys: ['anchors'],
    })
    if (!Array.isArray(adaptation.transcript.anchors) || adaptation.transcript.anchors.length === 0) {
      throw new Error(`adaptation ${scope.rel} transcript anchors 不得為空`)
    }
    const anchorRaws = new Set()
    for (const stored of adaptation.transcript.anchors) {
      if (!stored || typeof stored !== 'object' || Array.isArray(stored)) {
        throw new Error(`adaptation ${scope.rel} transcript anchor 必須是 object`)
      }
      assertExactKeys(stored, ['raw', 'start_seconds', 'end_seconds'], `adaptation ${scope.rel} transcript anchor`)
      const parsed = parseAnchor(stored?.raw)
      if (anchorRaws.has(parsed.raw)) throw new Error(`adaptation ${scope.rel} transcript anchor 重複：${parsed.raw}`)
      if (stored.start_seconds !== parsed.start_seconds || stored.end_seconds !== parsed.end_seconds) {
        throw new Error(`adaptation ${scope.rel} transcript anchor seconds 不一致：${parsed.raw}`)
      }
      anchorRaws.add(parsed.raw)
    }
    validateTranscriptAnchors(transcript.abs, adaptation.transcript.anchors)
    const reviewErrors = recordingReviewEvidenceErrors({
      evidence: evidenceText,
      reviewers: adaptation.reviewers,
      scope: scope.rel,
      revision: previous ? adaptation.revision : 1,
      currentTargets: adaptation.current_targets,
      canonicalCardFormat: adaptation.canonical_card_format,
      transcript: adaptation.transcript,
      allowLegacyRoot: !previous,
    })
    if (reviewErrors.length) throw new Error(reviewErrors.join('；'))

    chain.push({ entry: adaptation, revision: previous ? adaptation.revision : 1, index })
    chains.set(scope.rel, chain)
  }

  const chainSchema = binding.post_record_adaptation_chain_schema
  const rootLedger = binding.post_record_adaptation_chain_roots
  const headLedger = binding.post_record_adaptation_chain_heads
  const hasAnyChainControl = chainSchema !== undefined || rootLedger !== undefined || headLedger !== undefined
  let needsChainMigration = false
  if (adaptations.length && !hasAnyChainControl) {
    if (allowLegacyChainMigration && [...chains.values()].every((chain) => chain.length === 1)) {
      needsChainMigration = true
    } else {
      throw new Error('legacy adaptation chain 缺 schema/root/head ledgers；只可在明確人工確認後用 --migrate-legacy-adaptation-ledger 一次性遷移')
    }
  } else if (hasAnyChainControl) {
    if (chainSchema !== RECORDING_ADAPTATION_CHAIN_SCHEMA) {
      throw new Error(`post_record_adaptation_chain_schema 必須是 ${RECORDING_ADAPTATION_CHAIN_SCHEMA}`)
    }
    if (!Array.isArray(rootLedger) || !Array.isArray(headLedger)) {
      throw new Error('adaptation chain schema 存在時，root ledger 與 head ledger 必須同時存在；不得把缺件默認成 legacy migration')
    }
    const ledgerByScope = new Map()
    for (const [index, anchor] of rootLedger.entries()) {
      if (!anchor || typeof anchor !== 'object' || Array.isArray(anchor)) {
        throw new Error(`post_record_adaptation_chain_roots[${index}] 必須是 object`)
      }
      assertExactKeys(anchor, RECORDING_ADAPTATION_CHAIN_ROOT_ANCHOR_KEYS, `post_record_adaptation_chain_roots[${index}]`)
      if (typeof anchor.scope !== 'string' || !/^[a-f0-9]{64}$/.test(anchor.root_receipt_sha256)) {
        throw new Error(`post_record_adaptation_chain_roots[${index}] scope/root_receipt_sha256 不合法`)
      }
      if (ledgerByScope.has(anchor.scope)) throw new Error(`post_record_adaptation_chain_roots scope 重複：${anchor.scope}`)
      ledgerByScope.set(anchor.scope, anchor.root_receipt_sha256)
    }
    if (ledgerByScope.size !== chains.size) {
      throw new Error('post_record_adaptation_chain_roots 必須精確涵蓋所有 adaptation scope；root ledger 不得刪減歷史')
    }
    for (const [scope, chain] of chains) {
      const expectedRootHash = recordingAdaptationReceiptSha256(chain[0].entry)
      if (ledgerByScope.get(scope) !== expectedRootHash) {
        throw new Error(`adaptation ${scope} chain root anchor 不一致；root receipt 可能遭刪除或竄改`)
      }
    }

    const headsByScope = new Map()
    for (const [index, anchor] of headLedger.entries()) {
      if (!anchor || typeof anchor !== 'object' || Array.isArray(anchor)) {
        throw new Error(`post_record_adaptation_chain_heads[${index}] 必須是 object`)
      }
      assertExactKeys(anchor, RECORDING_ADAPTATION_CHAIN_HEAD_ANCHOR_KEYS, `post_record_adaptation_chain_heads[${index}]`)
      if (typeof anchor.scope !== 'string' || !/^[a-f0-9]{64}$/.test(anchor.head_receipt_sha256)) {
        throw new Error(`post_record_adaptation_chain_heads[${index}] scope/head_receipt_sha256 不合法`)
      }
      if (headsByScope.has(anchor.scope)) throw new Error(`post_record_adaptation_chain_heads scope 重複：${anchor.scope}`)
      headsByScope.set(anchor.scope, anchor.head_receipt_sha256)
    }
    if (headsByScope.size !== chains.size) {
      throw new Error('post_record_adaptation_chain_heads 必須精確涵蓋所有 adaptation scope；head ledger 不得刪減歷史')
    }
    for (const [scope, chain] of chains) {
      const expectedHeadHash = recordingAdaptationReceiptSha256(chain.at(-1).entry)
      if (headsByScope.get(scope) !== expectedHeadHash) {
        throw new Error(`adaptation ${scope} chain head anchor 不一致；latest receipt 可能遭竄改`)
      }
    }
  }

  const canonical = resolveCanonical()
  const latestDrift = []
  const latest = []
  for (const [scope, chain] of chains) {
    const current = chain.at(-1)
    latest.push(current.entry)
    const currentExpected = currentTargets.filter((target) => scopeCovers(scope, target.rel)).map(targetShape)
    if (!currentExpected.length || !sameTargetSet(current.entry.current_targets, currentExpected)) {
      latestDrift.push({ scope, kind: 'current_cards', message: `adaptation ${scope} current card 轉譯後又漂移` })
    }
    if (current.entry.canonical_card_format.sha256 !== canonical.sha256
      || current.entry.canonical_card_format.bytes !== canonical.bytes) {
      latestDrift.push({ scope, kind: 'canonical', message: `adaptation ${scope} canonical card format 漂移：${canonical.rel}` })
    }
  }
  if (!allowLatestDrift && latestDrift.length) throw new Error(latestDrift[0].message)
  return {
    entries: adaptations,
    latest,
    chains,
    latestDrift,
    needsChainMigration,
  }
}

const validateCurrentTargets = (
  binding,
  currentTargets,
  adaptations,
  {
    pendingScope = null,
    allowUnadaptedCardDrift = false,
    correctedTextRels = new Set(),
    pendingTextRels = new Set(),
  } = {},
) => {
  const adaptedScopes = adaptations.map((adaptation) => adaptation.scope)
  const allowedScope = (rel) => adaptedScopes.some((scope) => scopeCovers(scope, rel))
    || (pendingScope ? scopeCovers(pendingScope, rel) : false)
  const allowedText = (target) => target.kind === 'text'
    && (correctedTextRels.has(target.rel) || pendingTextRels.has(target.rel))
  const allowedTarget = (target) => allowedScope(target.rel) || allowedText(target)
  const currentByRel = new Map(currentTargets.map((target) => [target.rel, target]))
  const baselineRels = new Set(binding.targets.map((target) => target.rel))
  const drifted = []
  for (const target of binding.targets) {
    if (allowedTarget(target)) continue
    const current = currentByRel.get(target.rel)
    if (!current) drifted.push({ kind: target.kind, rel: target.rel, why: '檔案已刪除' })
    else if (targetSignature(current) !== targetSignature(target)) {
      drifted.push({ kind: target.kind, rel: target.rel, why: '內容改過' })
    }
  }
  const added = currentTargets.filter((target) => !baselineRels.has(target.rel) && !allowedTarget(target))
  if (added.length) {
    for (const target of added) drifted.push({ kind: target.kind, rel: target.rel, why: '綁定後新增、未列入 adaptation' })
  }
  const blocking = allowUnadaptedCardDrift
    ? drifted.filter((item) => !['card_html', 'card_image'].includes(item.kind))
    : drifted
  if (blocking.length) {
    throw new Error(`錄音後有 ${blocking.length} 項漂走了：\n   ${blocking.map((item) => `${item.rel} — ${item.why}`).join('\n   ')}`)
  }
  return drifted
}

const coveredTargets = (binding) => {
  const skip = binding.out_of_scope?.paths ?? []
  const covered = (rel) => !skip.some((excluded) => rel === excluded || rel.startsWith(`${excluded}/`))
  return { skip, targets: collectTargets().filter((target) => covered(target.rel)) }
}

const validateAudio = (binding) => {
  if (!binding.audio || typeof binding.audio.rel !== 'string' || !/^[a-f0-9]{64}$/.test(binding.audio.sha256)) {
    throw new Error('recording-binding.audio 缺 rel／sha256')
  }
  const current = resolvePodcastArtifact(binding.audio.rel, 'audio')
  if (current.sha256 !== binding.audio.sha256 || current.bytes !== binding.audio.bytes) {
    throw new Error(`音檔被換過：${binding.audio.rel}`)
  }
  return current
}

const writeBindingAtomically = (binding, expectedSourceSha256) => {
  const tmpPath = `${bindPath}.tmp-${process.pid}`
  const lockPath = `${bindPath}.adaptation.lock`
  let lockFd = null
  try {
    try {
      lockFd = fs.openSync(lockPath, 'wx')
    } catch (error) {
      if (error.code === 'EEXIST') throw new Error('另一個 adaptation writer 正在處理 recording-binding.json；拒絕覆寫')
      throw error
    }
    if (sha(bindPath) !== expectedSourceSha256) {
      throw new Error('recording-binding.json 在 adaptation 驗證期間被其他 writer 改過；請重跑，避免遺失既有 receipt')
    }
    fs.writeFileSync(tmpPath, `${JSON.stringify(binding, null, 2)}\n`, { flag: 'wx' })
    fs.renameSync(tmpPath, bindPath)
  } finally {
    if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath)
    if (lockFd !== null) fs.closeSync(lockFd)
    if (lockFd !== null && fs.existsSync(lockPath)) fs.unlinkSync(lockPath)
  }
}

const acceptAdaptationRequested = process.argv.includes('--accept-card-adaptation')
const reviseAdaptationRequested = process.argv.includes('--revise-card-adaptation')
const acceptTextCorrectionRequested = process.argv.includes('--accept-text-correction')
const reviseTextCorrectionRequested = process.argv.includes('--revise-text-correction')
const migrateLegacyAdaptationLedgerRequested = process.argv.includes('--migrate-legacy-adaptation-ledger')
if (acceptAdaptationRequested && reviseAdaptationRequested) {
  fail('❌ --accept-card-adaptation 與 --revise-card-adaptation 不得同時使用', 2)
}
if (migrateLegacyAdaptationLedgerRequested && !reviseAdaptationRequested) {
  fail('❌ --migrate-legacy-adaptation-ledger 只允許與 --revise-card-adaptation 一起使用', 2)
}
if (acceptTextCorrectionRequested && reviseTextCorrectionRequested) {
  fail('❌ --accept-text-correction 與 --revise-text-correction 不得同時使用', 2)
}
if (acceptTextCorrectionRequested || reviseTextCorrectionRequested) {
  const modeFlag = reviseTextCorrectionRequested ? '--revise-text-correction' : '--accept-text-correction'
  const correctionId = arg(modeFlag)
  const requestedTargets = args('--target').map((value) => value.trim()).filter(Boolean)
  if (!requestedTargets.length) fail(`❌ ${modeFlag} 至少需要一個 --target <text-rel>`, 2)
  if (!correctionId || correctionId.startsWith('--')
    || !/^[A-Za-z0-9][A-Za-z0-9._-]{2,127}$/.test(correctionId)) {
    fail(`❌ ${modeFlag} 缺合法 <correction-id>`, 2)
  }
  if (requestedTargets.some((value) => value.startsWith('--'))) fail('❌ --target 缺值', 2)
  if (new Set(requestedTargets).size !== requestedTargets.length) fail('❌ --target 不得重複', 2)
  if (process.argv.includes('--verify')) fail(`❌ ${modeFlag} 不得與 --verify 同時使用`, 2)
  if (acceptAdaptationRequested || reviseAdaptationRequested || process.argv.includes('--migrate-legacy-adaptation-ledger')) {
    fail(`❌ ${modeFlag} 不得與 card adaptation 同時使用`, 2)
  }
  if (process.argv.includes('--audio') || process.argv.includes('--exclude')) {
    fail(`❌ ${modeFlag} 是既有 binding 的 append-only receipt，不得同時重綁 --audio 或改 --exclude`, 2)
  }
  if (process.argv.includes('--by')) {
    fail('❌ 錄後文字更正 reviewer 不得用 --by 冒填主持人 sign-off', 2)
  }
  if (!fs.existsSync(bindPath)) fail(`❌ ${epArg} 缺 recording-binding.json；不能在沒有錄音歷史的情況追認 text correction`, 1)

  try {
    const sourceBindingSha256 = sha(bindPath)
    const binding = readBinding()
    validateAudio(binding)
    const { targets: currentTargets } = coveredTargets(binding)
    const cardValidation = validateAdaptations(binding, currentTargets)
    const textValidation = validateTextCorrections(binding, currentTargets, {
      allowLatestDrift: reviseTextCorrectionRequested,
    })
    const existingChain = textValidation.chains.get(correctionId)
    if (acceptTextCorrectionRequested && existingChain?.length) {
      throw new Error(`text correction ${correctionId} 已存在；同 id 更新必須用 --revise-text-correction`)
    }
    if (reviseTextCorrectionRequested && !existingChain?.length) {
      throw new Error(`text correction ${correctionId} 沒有 root；第一次必須用 --accept-text-correction`)
    }
    const targetRels = new Set(requestedTargets)
    const baselineByRel = new Map(binding.targets.map((target) => [target.rel, target]))
    const currentByRel = new Map(currentTargets.map((target) => [target.rel, target]))
    for (const rel of requestedTargets) {
      if (path.posix.isAbsolute(rel) || rel.includes('\\') || path.posix.normalize(rel) !== rel || rel === '..') {
        throw new Error(`--target 必須是 canonical episode relative path：${rel}`)
      }
      const baseline = baselineByRel.get(rel)
      const current = currentByRel.get(rel)
      if (!baseline || baseline.kind !== 'text') throw new Error(`--target 必須是原 binding 已有 text target：${rel}`)
      if (!current || current.kind !== 'text') throw new Error(`--target current text 不存在或不安全：${rel}`)
    }
    if (acceptTextCorrectionRequested) {
      for (const correction of textValidation.latest) {
        for (const target of correction.current_targets) {
          if (targetRels.has(target.rel)) {
            throw new Error(`text correction target 重疊：${target.rel} 已屬於 ${correction.correction_id}`)
          }
        }
      }
    } else {
      const previousRels = new Set(existingChain.at(-1).entry.current_targets.map((target) => target.rel))
      if (previousRels.size !== targetRels.size || [...previousRels].some((rel) => !targetRels.has(rel))) {
        throw new Error(`text correction ${correctionId} revision 的 --target 必須精確等於既有 target set`)
      }
    }

    const remainingTargetDrift = validateCurrentTargets(binding, currentTargets, cardValidation.latest, {
      allowUnadaptedCardDrift: true,
      correctedTextRels: textValidation.correctedTextRels,
      pendingTextRels: acceptTextCorrectionRequested ? targetRels : new Set(),
    })
    const oldTargets = requestedTargets.map((rel) => targetShape(baselineByRel.get(rel)))
    const currentTextTargets = requestedTargets.map((rel) => targetShape(currentByRel.get(rel)))
    if (acceptTextCorrectionRequested) {
      for (let index = 0; index < oldTargets.length; index += 1) {
        if (targetSignature(oldTargets[index]) === targetSignature(currentTextTargets[index])) {
          throw new Error(`text correction 不得擴大豁免到沒有漂移的 target：${oldTargets[index].rel}`)
        }
      }
    }
    const previous = existingChain?.at(-1) ?? null
    if (reviseTextCorrectionRequested && sameTargetSet(previous.entry.current_targets, currentTextTargets)) {
      throw new Error(`text correction ${correctionId} current targets 沒有變更，不需要 revision`)
    }
    const reason = arg('--reason')?.trim()
    if (!reason || reason.startsWith('--')) throw new Error(`${modeFlag} 必須給非空 --reason`)
    const reviewerList = args('--reviewer').map((value) => value.trim()).filter(Boolean)
    if (reviewerList.some((value) => value.startsWith('--'))) throw new Error('--reviewer 缺值')
    const reviewerKeys = reviewerList.map(recordingReviewerIdentity)
    if (new Set(reviewerKeys).size < 2) throw new Error(`${modeFlag} 至少需要兩名不同 reviewer`)
    if (new Set(reviewerKeys).size !== reviewerKeys.length) throw new Error('--reviewer 不得重複 identity')

    const correctionNote = resolveEpisodeArtifact(arg('--correction-note'), 'correction note', { extensions: ['.md', '.json'] })
    const authorityArgs = args('--authority')
    if (!authorityArgs.length) throw new Error(`${modeFlag} 至少需要一個 --authority <episode-artifact>`)
    if (authorityArgs.some((value) => value.startsWith('--'))) throw new Error('--authority 缺值')
    const authorityArtifacts = authorityArgs.map((value, index) => {
      const artifact = resolveEpisodeArtifact(value, `authority artifact ${index + 1}`, { extensions: ['.md', '.json'] })
      return { rel: artifact.rel, sha256: artifact.sha256, bytes: artifact.bytes }
    })
    if (new Set(authorityArtifacts.map((artifact) => artifact.rel)).size !== authorityArtifacts.length) {
      throw new Error('--authority 不得重複')
    }
    const evidence = resolveEpisodeArtifact(arg('--evidence'), 'text correction review evidence', { extensions: ['.md', '.json'] })
    const transcript = resolveEpisodeArtifact(arg('--transcript'), 'text correction transcript', { extensions: ['.srt', '.txt', '.md', '.json'] })
    const controlRels = [
      correctionNote.rel,
      ...authorityArtifacts.map((artifact) => artifact.rel),
      evidence.rel,
      transcript.rel,
    ]
    if (new Set(controlRels).size !== controlRels.length) {
      throw new Error('correction note／authority／review evidence／transcript 必須是不同檔案')
    }
    const anchorArgs = args('--transcript-anchor')
    if (!anchorArgs.length) throw new Error(`${modeFlag} 至少需要一個 --transcript-anchor <start-end>`)
    const anchors = anchorArgs.map(parseAnchor)
    if (new Set(anchors.map((anchor) => anchor.raw)).size !== anchors.length) throw new Error('--transcript-anchor 不得重複')
    validateTranscriptAnchors(transcript.abs, anchors)
    const revision = reviseTextCorrectionRequested ? previous.revision + 1 : 1
    const correctionNoteReceipt = {
      rel: correctionNote.rel,
      sha256: correctionNote.sha256,
      bytes: correctionNote.bytes,
    }
    const transcriptReceipt = {
      rel: transcript.rel,
      sha256: transcript.sha256,
      bytes: transcript.bytes,
      anchors,
    }
    if (reviseTextCorrectionRequested
      && existingChain.some(({ entry: prior }) => prior.review_evidence.rel === evidence.rel
        || prior.review_evidence.sha256 === evidence.sha256)) {
      throw new Error(`${modeFlag} 必須使用新 review evidence path 與 SHA`)
    }
    const reviewErrors = recordingTextCorrectionReviewEvidenceErrors({
      evidence: fs.readFileSync(evidence.abs, 'utf8'),
      reviewers: reviewerList,
      correctionId,
      revision,
      claimMode: RECORDING_TEXT_CORRECTION_CLAIM_MODE,
      reason,
      oldTargets,
      currentTargets: currentTextTargets,
      correctionNote: correctionNoteReceipt,
      authorityArtifacts,
      transcript: transcriptReceipt,
    })
    if (reviewErrors.length) throw new Error(reviewErrors.join('；'))

    const originalTargets = JSON.stringify(binding.targets)
    const originalAudio = JSON.stringify(binding.audio)
    const entry = {
      correction_id: correctionId,
      accepted_at: new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei', dateStyle: 'short', timeStyle: 'medium' }).format(new Date()),
      claim_mode: RECORDING_TEXT_CORRECTION_CLAIM_MODE,
      reason,
      old_targets: oldTargets,
      current_targets: currentTextTargets,
      correction_note: correctionNoteReceipt,
      authority_artifacts: authorityArtifacts,
      transcript: transcriptReceipt,
      review_evidence: {
        rel: evidence.rel,
        sha256: evidence.sha256,
        bytes: evidence.bytes,
      },
      reviewers: reviewerList,
    }
    if (reviseTextCorrectionRequested) {
      entry.revision = revision
      entry.supersedes_receipt_sha256 = recordingTextCorrectionReceiptSha256(previous.entry)
    }
    binding.post_record_text_corrections = [...textValidation.entries, entry]
    const rootLedger = [...(binding.post_record_text_correction_chain_roots ?? [])]
    const headLedger = [...(binding.post_record_text_correction_chain_heads ?? [])]
    if (acceptTextCorrectionRequested) {
      rootLedger.push({
        correction_id: correctionId,
        root_receipt_sha256: recordingTextCorrectionReceiptSha256(entry),
      })
      headLedger.push({
        correction_id: correctionId,
        head_receipt_sha256: recordingTextCorrectionReceiptSha256(entry),
      })
    } else {
      const headIndex = headLedger.findIndex((anchor) => anchor.correction_id === correctionId)
      if (headIndex === -1) throw new Error(`internal error：text correction head ledger 缺 ${correctionId}`)
      headLedger[headIndex] = {
        correction_id: correctionId,
        head_receipt_sha256: recordingTextCorrectionReceiptSha256(entry),
      }
    }
    binding.post_record_text_correction_chain_schema = RECORDING_TEXT_CORRECTION_CHAIN_SCHEMA
    binding.post_record_text_correction_chain_roots = rootLedger
    binding.post_record_text_correction_chain_heads = headLedger
    if (JSON.stringify(binding.targets) !== originalTargets) throw new Error('internal error：text correction 不得改寫原 targets')
    if (JSON.stringify(binding.audio) !== originalAudio) throw new Error('internal error：text correction 不得改寫 audio receipt')
    validateTextCorrections(binding, currentTargets)
    writeBindingAtomically(binding, sourceBindingSha256)
    console.log(`${reviseTextCorrectionRequested ? 'TEXT CORRECTION REVISION RECORDED' : 'TEXT CORRECTION RECORDED'}: ${epArg.toUpperCase()} ${correctionId}${reviseTextCorrectionRequested ? ` revision ${revision}` : ''}`)
    console.log(`  current text targets ${currentTextTargets.length}`)
    console.log(`  reviewers ${reviewerList.join('、')}`)
    console.log(`  claim_mode=${RECORDING_TEXT_CORRECTION_CLAIM_MODE}（只證 current text 更正已留痕，不宣稱原音說過）`)
    const remainingCardDrift = remainingTargetDrift.filter((item) => ['card_html', 'card_image'].includes(item.kind))
    if (remainingCardDrift.length) {
      console.log(`  BLOCKED REMAINDER: 另有 ${remainingCardDrift.length} 個 card targets 尚未封存；--verify 仍會紅，需逐 scope 留證。`)
    }
    process.exit(0)
  } catch (error) {
    fail(`❌ 錄後文字更正拒絕：${error.message}`, 1)
  }
}
if (acceptAdaptationRequested || reviseAdaptationRequested) {
  const modeFlag = reviseAdaptationRequested ? '--revise-card-adaptation' : '--accept-card-adaptation'
  const modeLabel = reviseAdaptationRequested ? 'same-scope adaptation revision' : 'adaptation'
  const scopeRaw = arg(modeFlag)
  if (!scopeRaw || scopeRaw.startsWith('--')) fail(`❌ ${modeFlag} 缺 <scope>`, 2)
  if (process.argv.includes('--verify')) fail(`❌ ${modeFlag} 不得與 --verify 同時使用`, 2)
  if (process.argv.includes('--audio') || process.argv.includes('--exclude')) {
    fail(`❌ ${modeLabel} 是既有 binding 的 append-only receipt，不得同時重綁 --audio 或改 --exclude`, 2)
  }
  if (process.argv.includes('--by')) {
    fail('❌ 錄後圖卡轉譯 reviewer 不得用 --by 冒填主持人 sign-off；--by 只屬於實際聽過音檔的原始綁定', 2)
  }
  if (!fs.existsSync(bindPath)) fail(`❌ ${epArg} 缺 recording-binding.json；不能在沒有錄音歷史的情況追認 adaptation`, 1)

  try {
    const sourceBindingSha256 = sha(bindPath)
    const binding = readBinding()
    validateAudio(binding)
    const { targets: currentTargets } = coveredTargets(binding)
    const validation = validateAdaptations(binding, currentTargets, {
      allowLatestDrift: reviseAdaptationRequested,
      allowLegacyChainMigration: migrateLegacyAdaptationLedgerRequested,
    })
    const textValidation = validateTextCorrections(binding, currentTargets)
    if (migrateLegacyAdaptationLedgerRequested && !validation.needsChainMigration) {
      throw new Error('--migrate-legacy-adaptation-ledger 只適用於完全沒有 chain schema/root/head ledgers 的 legacy root；current binding 不需要或不符合遷移條件')
    }
    const adaptations = validation.entries
    const scope = resolveScope(scopeRaw)
    const existingChain = validation.chains.get(scope.rel)
    if (acceptAdaptationRequested) {
      if ([...validation.chains.keys()].some((existingScope) => scopesOverlap(existingScope, scope.rel))) {
        throw new Error(`duplicate scope／已存在重疊 adaptation scope：${scope.rel}；same-scope 更新必須使用 --revise-card-adaptation`)
      }
    } else if (!existingChain?.length) {
      throw new Error(`scope ${scope.rel} 沒有既有 adaptation root；第一次只能使用 --accept-card-adaptation`)
    }
    const remainingCardDrift = validateCurrentTargets(binding, currentTargets, validation.latest, {
      pendingScope: acceptAdaptationRequested ? scope.rel : null,
      allowUnadaptedCardDrift: true,
      correctedTextRels: textValidation.correctedTextRels,
    })

    const oldTargets = binding.targets.filter((target) => scopeCovers(scope.rel, target.rel)).map(targetShape)
    const currentScopedTargets = currentTargets.filter((target) => scopeCovers(scope.rel, target.rel)).map(targetShape)
    if (!oldTargets.length || !currentScopedTargets.length) throw new Error(`scope ${scope.rel} 必須同時有錄音當時與 current cards`)
    if ([...oldTargets, ...currentScopedTargets].some((target) => !['card_html', 'card_image'].includes(target.kind))) {
      throw new Error(`scope ${scope.rel} 只允許 card_html/card_image，不得包含稿件`)
    }
    if (acceptAdaptationRequested && sameTargetSet(oldTargets, currentScopedTargets)) {
      throw new Error(`scope ${scope.rel} 沒有 card drift，不需要 adaptation receipt`)
    }

    const reason = arg('--reason')?.trim()
    if (!reason || reason.startsWith('--')) throw new Error(`${modeFlag} 必須給非空 --reason`)
    const reviewerList = args('--reviewer').map((value) => value.trim()).filter(Boolean)
    if (reviewerList.some((value) => value.startsWith('--'))) throw new Error('--reviewer 缺值')
    const reviewerKeys = reviewerList.map(recordingReviewerIdentity)
    if (new Set(reviewerKeys).size < 2) throw new Error(`${modeFlag} 至少需要兩名不同 reviewer`)
    if (new Set(reviewerKeys).size !== reviewerKeys.length) throw new Error('--reviewer 不得重複（不分大小寫）')
    const evidence = resolveEpisodeArtifact(arg('--evidence'), 'review evidence', { extensions: ['.md', '.json'] })
    const transcript = resolveEpisodeArtifact(arg('--transcript'), 'transcript', { extensions: ['.srt', '.txt', '.md', '.json'] })
    const anchorArgs = args('--transcript-anchor')
    if (!anchorArgs.length) throw new Error(`${modeFlag} 至少需要一個 --transcript-anchor <start-end>`)
    const anchors = anchorArgs.map(parseAnchor)
    if (new Set(anchors.map((anchor) => anchor.raw)).size !== anchors.length) throw new Error('--transcript-anchor 不得重複')
    validateTranscriptAnchors(transcript.abs, anchors)
    const evidenceText = fs.readFileSync(evidence.abs, 'utf8')
    const canonical = resolveCanonical()
    const previous = existingChain?.at(-1) ?? null
    const revision = reviseAdaptationRequested ? previous.revision + 1 : 1
    const transcriptReceipt = {
      rel: transcript.rel,
      sha256: transcript.sha256,
      bytes: transcript.bytes,
      anchors,
    }
    if (reviseAdaptationRequested
      && existingChain.some(({ entry: prior }) => prior.review_evidence.rel === evidence.rel
        || prior.review_evidence.sha256 === evidence.sha256)) {
      throw new Error(`${modeFlag} 必須在整條 chain 使用新的 review evidence path 與內容 SHA，不得循環重用 ${evidence.rel}`)
    }
    const reviewErrors = recordingReviewEvidenceErrors({
      evidence: evidenceText,
      reviewers: reviewerList,
      scope: scope.rel,
      revision,
      currentTargets: currentScopedTargets,
      canonicalCardFormat: canonical,
      transcript: transcriptReceipt,
    })
    if (reviewErrors.length) throw new Error(reviewErrors.join('；'))
    if (reviseAdaptationRequested) {
      if (sameTargetSet(previous.entry.current_targets, currentScopedTargets)
        && previous.entry.canonical_card_format.sha256 === canonical.sha256
        && previous.entry.canonical_card_format.bytes === canonical.bytes) {
        throw new Error(`scope ${scope.rel} current cards 與 canonical 都沒有變更，不需要 revision receipt`)
      }
    }
    const originalTargets = JSON.stringify(binding.targets)
    const entry = {
      scope: scope.rel,
      accepted_at: new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei', dateStyle: 'short', timeStyle: 'medium' }).format(new Date()),
      claim_mode: RECORDING_ADAPTATION_CLAIM_MODE,
      reason,
      old_targets: oldTargets,
      current_targets: currentScopedTargets,
      review_evidence: {
        rel: evidence.rel,
        sha256: evidence.sha256,
        bytes: evidence.bytes,
      },
      transcript: transcriptReceipt,
      canonical_card_format: canonical,
      reviewers: reviewerList,
    }
    if (reviseAdaptationRequested) {
      entry.revision = revision
      entry.supersedes_receipt_sha256 = recordingAdaptationReceiptSha256(previous.entry)
    }
    binding.post_record_adaptations = [...adaptations, entry]
    const rootLedger = validation.needsChainMigration
      ? [...validation.chains.entries()].map(([existingScope, chain]) => ({
          scope: existingScope,
          root_receipt_sha256: recordingAdaptationReceiptSha256(chain[0].entry),
        }))
      : [...(binding.post_record_adaptation_chain_roots ?? [])]
    const headLedger = validation.needsChainMigration
      ? [...validation.chains.entries()].map(([existingScope, chain]) => ({
          scope: existingScope,
          head_receipt_sha256: recordingAdaptationReceiptSha256(chain.at(-1).entry),
        }))
      : [...(binding.post_record_adaptation_chain_heads ?? [])]
    if (acceptAdaptationRequested) {
      rootLedger.push({
        scope: scope.rel,
        root_receipt_sha256: recordingAdaptationReceiptSha256(entry),
      })
      headLedger.push({
        scope: scope.rel,
        head_receipt_sha256: recordingAdaptationReceiptSha256(entry),
      })
    } else {
      const headIndex = headLedger.findIndex((anchor) => anchor.scope === scope.rel)
      if (headIndex === -1) throw new Error(`internal error：head ledger 缺 ${scope.rel}`)
      headLedger[headIndex] = {
        scope: scope.rel,
        head_receipt_sha256: recordingAdaptationReceiptSha256(entry),
      }
    }
    binding.post_record_adaptation_chain_schema = RECORDING_ADAPTATION_CHAIN_SCHEMA
    binding.post_record_adaptation_chain_roots = rootLedger
    binding.post_record_adaptation_chain_heads = headLedger
    if (JSON.stringify(binding.targets) !== originalTargets) throw new Error('internal error：adaptation 不得改寫原 targets')
    writeBindingAtomically(binding, sourceBindingSha256)
    console.log(`${reviseAdaptationRequested ? 'ADAPTATION REVISION RECORDED' : 'ADAPTATION RECORDED'}: ${epArg.toUpperCase()} ${scope.rel}${reviseAdaptationRequested ? ` revision ${entry.revision}` : ''}`)
    console.log(`  old/current card targets ${oldTargets.length}/${currentScopedTargets.length}`)
    console.log(`  reviewers ${reviewerList.join('、')}`)
    if (validation.needsChainMigration) {
      console.log(`  legacy root/head ledgers migrated: ${rootLedger.length} 個既有 scope genesis/latest anchors 已一次封存`)
    }
    console.log('  claim_mode=semantic_adaptation_not_verbatim（只證錄後載體轉譯，不宣稱音檔與卡逐字一致）')
    const remainingLatestDrift = validation.latestDrift.filter((drift) => drift.scope !== scope.rel)
    const remainderCount = remainingCardDrift.length + remainingLatestDrift.length
    if (remainderCount) {
      console.log(`  BLOCKED REMAINDER: 另有 ${remainderCount} 個 card／latest adaptation targets 尚未封存；--verify 仍會紅，需逐 scope 留證。`)
    }
    process.exit(0)
  } catch (error) {
    fail(`❌ 錄後圖卡載體轉譯拒絕：${error.message}`, 1)
  }
}

if (process.argv.includes('--verify')) {
  if (!fs.existsSync(bindPath)) {
    console.error(`BLOCK: ${epArg} 沒有 recording-binding.json — 錄音沒有綁到任何一版稿與卡。`)
    console.error('  這代表「聲音講的」與「卡上寫的」之間沒有任何機械關聯。錄完先跑：')
    console.error(`  node tools/bind-recording.mjs ${epArg} --audio <mp3>`)
    process.exit(1)
  }
  try {
    const binding = readBinding()
    console.log(`=== ${epArg.toUpperCase()} 錄音綁定驗證（綁定於 ${binding.bound_at}）===\n`)
    validateAudio(binding)
    console.log(`✅ 音檔一致 ${binding.audio.rel}（${binding.audio.duration_seconds ? `${Math.floor(binding.audio.duration_seconds / 60)} 分 ${binding.audio.duration_seconds % 60} 秒` : '時長未知'}）`)
    const { skip, targets: currentTargets } = coveredTargets(binding)
    if (skip.length) console.log(`（不在錄音範圍：${skip.join('、')} — ${binding.out_of_scope.reason}）\n`)
    const validation = validateAdaptations(binding, currentTargets)
    const adaptations = validation.entries
    const textValidation = validateTextCorrections(binding, currentTargets)
    const textCorrections = textValidation.entries
    validateCurrentTargets(binding, currentTargets, validation.latest, {
      correctedTextRels: textValidation.correctedTextRels,
    })

    if (adaptations.length) {
      const adaptedTargetCount = validation.latest.reduce((sum, adaptation) => sum + adaptation.current_targets.length, 0)
      console.log(`✅ 錄音當時的稿件、非轉譯 targets 與音檔仍 exact；${validation.latest.length} 組錄後圖卡載體轉譯 receipt 有效（共 ${adaptations.length} 筆 append-only chain receipts；${adaptedTargetCount} 個 current card targets）`)
      for (const adaptation of validation.latest) {
        const revision = validation.chains.get(adaptation.scope).at(-1).revision
        console.log(`   ${adaptation.scope} — revision ${revision} — ${adaptation.claim_mode} — reviewers: ${adaptation.reviewers.join('、')}`)
      }
    } else if (!textCorrections.length) {
      console.log(`✅ ${binding.targets.length} 項稿與卡全部與錄音當下一致`)
    }
    if (textCorrections.length) {
      const correctedTargetCount = textValidation.latest.reduce((sum, correction) => sum + correction.current_targets.length, 0)
      console.log(`✅ 原錄音、錄音當時 baseline targets 仍 exact；${textValidation.latest.length} 組錄後文字更正 receipt 有效（共 ${textCorrections.length} 筆 append-only chain receipts；${correctedTargetCount} 個 current text targets）`)
      for (const correction of textValidation.latest) {
        const revision = textValidation.chains.get(correction.correction_id).at(-1).revision
        console.log(`   ${correction.correction_id} — revision ${revision} — ${correction.claim_mode} — reviewers: ${correction.reviewers.join('、')}`)
      }
      console.log('   current text 不代表音檔說過；原音與當時 baseline 保留。')
    }
    if (!binding.signed_off_by) {
      console.warn('\n⚠ 沒有主持人 sign-off — 機械指紋只能證明檔沒被動過，證明不了「聽起來對」。')
    }
    if (adaptations.length || textCorrections.length) {
      console.log('\nPASS: 音檔與錄音當時 baseline 仍 exact；有效錄後 receipt 只放行精確具名的 current 載體。')
      if (adaptations.length) console.log('      card claim_mode=semantic_adaptation_not_verbatim；不代表音檔與卡逐字一致。')
      if (textCorrections.length) console.log(`      text claim_mode=${RECORDING_TEXT_CORRECTION_CLAIM_MODE}；current text 不代表音檔說過。`)
    } else {
      console.log('\nPASS: 錄音與當下的稿、卡完全綁定')
    }
    process.exit(0)
  } catch (error) {
    console.error(`\n❌ ${error.message}`)
    console.error('   未列入有效 receipt 的卡／文字漂移，以及任何音檔漂移，都不能放行。')
    console.error('\nFAIL: 錄音綁定或錄後 receipt 失效')
    process.exit(1)
  }
}

const audioRel = arg('--audio')
if (!audioRel) { console.error('缺 --audio <mp3 路徑>'); process.exit(2) }
const audioAbs = path.resolve(podcastDir, audioRel.startsWith(epArg) ? audioRel : path.join(epArg, audioRel))
if (!fs.existsSync(audioAbs)) { console.error(`找不到音檔 ${audioAbs}`); process.exit(2) }

const excludes = process.argv.reduce((acc, a, i) => (a === '--exclude' && process.argv[i + 1] ? [...acc, process.argv[i + 1]] : acc), [])
const excludeReason = (() => { const i = process.argv.indexOf('--reason'); return i !== -1 ? process.argv[i + 1] : null })()
const inScope = (rel) => !excludes.some((x) => rel === x || rel.startsWith(`${x}/`))
if (excludes.length && !excludeReason) { console.error('❌ --exclude 必須同時給 --reason，說明為什麼這組沒被錄音涵蓋'); process.exit(2) }
const targets = collectTargets().filter((t) => inScope(t.rel))
const duration = probeDuration(audioAbs)
const binding = {
  _purpose: '錄音 × 稿 × 卡 的三方指紋綁定。錄完立刻跑，之後任一邊改動 --verify 會指出是哪一邊漂了。',
  episode: epArg.toUpperCase(),
  bound_at: new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei', dateStyle: 'short', timeStyle: 'medium' }).format(new Date()),
  audio: {
    rel: path.relative(podcastDir, audioAbs),
    sha256: sha(audioAbs),
    bytes: fs.statSync(audioAbs).size,
    duration_seconds: duration,
    duration_source: duration === null ? '（ffprobe 不可用，時長未知——不用檔案大小猜，bitrate 會變）' : 'ffprobe',
  },
  targets,
  out_of_scope: excludes.length ? { paths: excludes, reason: excludeReason } : null,
  post_record_adaptations: [],
  post_record_adaptation_chain_schema: RECORDING_ADAPTATION_CHAIN_SCHEMA,
  post_record_adaptation_chain_roots: [],
  post_record_adaptation_chain_heads: [],
  post_record_text_corrections: [],
  post_record_text_correction_chain_schema: RECORDING_TEXT_CORRECTION_CHAIN_SCHEMA,
  post_record_text_correction_chain_roots: [],
  post_record_text_correction_chain_heads: [],
  signed_off_by: arg('--by'),
  signed_off_note: arg('--by') ? '主持人已聽過成品' : null,
}
fs.writeFileSync(bindPath, `${JSON.stringify(binding, null, 2)}\n`)
console.log(`BOUND: ${epArg.toUpperCase()} 錄音已綁定 ${targets.length} 項稿與卡`)
console.log(`  音檔 ${binding.audio.rel}（${duration ? `${Math.floor(duration / 60)} 分 ${duration % 60} 秒` : '時長未知'}）`)
console.log(`  指紋 ${binding.audio.sha256.slice(0, 16)}…`)
if (!binding.signed_off_by) console.log('  ⚠ 未帶 --by：機械綁定完成，但沒有人聽過的紀錄')
