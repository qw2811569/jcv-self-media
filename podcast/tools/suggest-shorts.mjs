#!/usr/bin/env node
// 從 transcript-timing 掃出短影音候選窗，人只要挑，不用從零讀幾百個 cue。
//
// 這支不決定要用哪幾支；挑選、標題、證據與順序仍是編輯判斷。
// build-transcript.mjs 會自動產生同一份候選；本 CLI 用來重跑或查看。
//
// 用法：
//   node tools/suggest-shorts.mjs ep47
//   node tools/suggest-shorts.mjs ep47 --write
//   node tools/suggest-shorts.mjs ep47 --top 12

import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { buildShortCandidates } from './lib/shorts-candidates.mjs'

const usage = '用法：node tools/suggest-shorts.mjs ep47 [--write] [--top 10]'
const podcastDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const argv = process.argv.slice(2)
const ep = argv.shift()
let wantWrite = false
let topN = 10
let valid = Boolean(ep && /^ep\d+$/u.test(ep))
for (let index = 0; index < argv.length; index += 1) {
  const flag = argv[index]
  if (flag === '--write') {
    wantWrite = true
  } else if (flag === '--top' && argv[index + 1] !== undefined) {
    topN = Number(argv[++index])
  } else {
    valid = false
  }
}
if (!valid) {
  console.error(usage)
  process.exit(2)
}

const epDir = path.join(podcastDir, ep)
const timingPath = path.join(epDir, 'transcript-timing.json')
if (!fs.existsSync(timingPath)) {
  console.error(`❌ 缺 ${ep}/transcript-timing.json — 先跑 build-transcript.mjs`)
  process.exit(1)
}
const correctionPath = path.join(epDir, 'recording-corrections.md')
const timingRaw = fs.readFileSync(timingPath)
const correctionRaw = fs.existsSync(correctionPath) ? fs.readFileSync(correctionPath) : null

let output
try {
  output = buildShortCandidates({
    episode: ep,
    timing: JSON.parse(timingRaw.toString('utf8')),
    transcriptTimingSha256: createHash('sha256').update(timingRaw).digest('hex'),
    recordingCorrections: correctionRaw?.toString('utf8') ?? '',
    recordingCorrectionsSha256: correctionRaw
      ? createHash('sha256').update(correctionRaw).digest('hex')
      : null,
    topN,
  })
} catch (error) {
  console.error(`❌ ${error.message}`)
  process.exit(1)
}

const timing = JSON.parse(timingRaw.toString('utf8'))
const byIndex = new Map(timing.cues.map((cue) => [cue.i, cue]))
console.log(`\n=== ${ep.toUpperCase()} 短影音候選（共 ${output.qualified_window_count} 個合格窗，去重疊後取前 ${output.candidates.length}）===`)
console.log(`cue ${output.transcript_cue_count} 句｜排除含錯誤數字的 cue ${output.excluded_bad_number_cues.length} 句\n`)
for (const candidate of output.candidates) {
  const from = byIndex.get(candidate.from_cue)?.at ?? '?'
  const to = byIndex.get(candidate.to_cue)?.at ?? '?'
  console.log(`#${candidate.rank}  ${from}–${to}  cue ${candidate.from_cue}-${candidate.to_cue}  ${candidate.raw}s`)
  console.log(`    證據 ${candidate.evidence} 句（${candidate.evidence_per_min}/分）｜字速 ${candidate.chars_per_sec}/秒｜分數 ${candidate.score}`)
  console.log(`    鉤子 cue ${candidate.hook_cue}：${candidate.hook_text}`)
  console.log(`    ${candidate.preview}…\n`)
}
console.log('只能說「候選已掃出」；這不等於已定案、本機標註版已產生、Notion 已同步或影音已完成。')

if (wantWrite) {
  const outputPath = path.join(epDir, 'shorts-candidates.json')
  fs.writeFileSync(outputPath, `${JSON.stringify(output, null, 2)}\n`)
  console.log(`\n已寫入 ${ep}/shorts-candidates.json`)
}
