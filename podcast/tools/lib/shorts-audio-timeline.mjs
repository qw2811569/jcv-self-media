const round2 = (value) => Number(value.toFixed(2))
const POINT_EPSILON = 1e-6
const FILTER_NUMBER = '[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)'
const CANONICAL_TIME_PRESERVING_FILTERS = [
  /^anull$/u,
  new RegExp(`^highpass=f=${FILTER_NUMBER}$`, 'u'),
  new RegExp(`^equalizer=f=${FILTER_NUMBER}:t=q:w=${FILTER_NUMBER}:g=${FILTER_NUMBER}$`, 'u'),
  new RegExp(`^acompressor=ratio=${FILTER_NUMBER}$`, 'u'),
  new RegExp(`^acompressor=threshold=${FILTER_NUMBER}dB:ratio=${FILTER_NUMBER}:attack=${FILTER_NUMBER}:release=${FILTER_NUMBER}:makeup=${FILTER_NUMBER}$`, 'u'),
  /^loudnorm$/u,
  new RegExp(`^loudnorm=I=${FILTER_NUMBER}$`, 'u'),
  new RegExp(`^loudnorm=I=${FILTER_NUMBER}:TP=${FILTER_NUMBER}:LRA=${FILTER_NUMBER}$`, 'u'),
]

function validateTimePreservingChain(chain, label, errors) {
  const tokens = String(chain ?? '').split(',').map((part) => part.trim())
  if (!String(chain ?? '').trim() || tokens.some((token) => !token)) {
    errors.push(`audio-edit-receipt.json filter_script ${label} filter chain 不得為空或含空 filter`)
  }
  for (const token of tokens.filter(Boolean)) {
    if (!CANONICAL_TIME_PRESERVING_FILTERS.some((pattern) => pattern.test(token))) {
      errors.push(`audio-edit-receipt.json filter_script ${label} 含未允許、參數不符合 canonical grammar 或會改變時間的 filter：${token}`)
    }
  }
  return tokens.filter(Boolean).join(',')
}

export function parseAtrimFilterScript(filterScript) {
  const errors = []
  if (typeof filterScript !== 'string' || !filterScript.trim()) {
    return {
      errors: ['audio-edit-receipt.json filter_script 內容不得為空'],
      segments: [],
      normalizedActualFilterChain: '',
      normalizedPostConcatChain: '',
    }
  }

  const statements = filterScript
    .split(';')
    .map((statement) => statement.trim())
    .filter(Boolean)
  const concatIndexes = statements
    .map((statement, index) => statement.includes('concat=') ? index : -1)
    .filter((index) => index !== -1)
  if (concatIndexes.length !== 1) {
    errors.push(`audio-edit-receipt.json filter_script 必須恰有一個 concat statement（現在 ${concatIndexes.length} 個）`)
    return {
      errors,
      segments: [],
      normalizedActualFilterChain: '',
      normalizedPostConcatChain: '',
    }
  }

  const concatIndex = concatIndexes[0]
  const branchStatements = statements.slice(0, concatIndex)
  const tailStatements = statements.slice(concatIndex + 1)
  if (!branchStatements.length) {
    errors.push('audio-edit-receipt.json filter_script concat 前至少要有一個 atrim branch')
  }
  const branchPattern = new RegExp(
    `^\\[0:a\\]\\s*atrim=(?:start(?:_time)?=)?(${FILTER_NUMBER})\\s*:\\s*(?:end(?:_time)?=)?(${FILTER_NUMBER})\\s*,\\s*asetpts=PTS-STARTPTS((?:\\s*,\\s*[^\\[;]+)*)\\s*\\[a(\\d+)\\]$`,
    'u',
  )
  const segments = []
  const branchChains = []
  for (const [index, statement] of branchStatements.entries()) {
    const match = statement.match(branchPattern)
    if (!match) {
      errors.push(`audio-edit-receipt.json filter_script branch ${index} 必須是 [0:a]atrim=<from>:<to>,asetpts=PTS-STARTPTS...[a${index}]`)
      continue
    }
    if (Number(match[4]) !== index) {
      errors.push(`audio-edit-receipt.json filter_script branch ${index} 輸出 label 必須是 [a${index}]（現在 [a${match[4]}]）`)
    }
    branchChains.push(match[3]
      ? validateTimePreservingChain(match[3].replace(/^\s*,\s*/u, ''), `branch ${index}`, errors)
      : '')
    segments.push([Number(match[1]), Number(match[2])])
  }

  const concatPattern = /^((?:\[a\d+\])+?)\s*concat=n=(\d+):v=0:a=1\s*\[([a-z][a-z0-9_]*)\]$/u
  const concatMatch = statements[concatIndex].match(concatPattern)
  let concatOutput = null
  if (!concatMatch) {
    errors.push('audio-edit-receipt.json filter_script concat statement 不符合 [a0]...[aN]concat=n=<count>:v=0:a=1[out]')
  } else {
    const expectedInputs = branchStatements.map((_, index) => `[a${index}]`).join('')
    if (concatMatch[1] !== expectedInputs) {
      errors.push(`audio-edit-receipt.json filter_script concat input 必須依序是 ${expectedInputs}（現在 ${concatMatch[1]}）`)
    }
    if (Number(concatMatch[2]) !== branchStatements.length) {
      errors.push(`audio-edit-receipt.json filter_script concat n=${concatMatch[2]}，但 atrim branch 有 ${branchStatements.length} 段`)
    }
    concatOutput = concatMatch[3]
  }

  let normalizedPostConcatChain = ''
  if (tailStatements.length > 1) {
    errors.push(`audio-edit-receipt.json filter_script concat 後最多一條 canonical filter chain（現在 ${tailStatements.length} 條）`)
  } else if (tailStatements.length === 1 && concatOutput) {
    const tailPattern = new RegExp(`^\\[${concatOutput}\\]([^\\[;]+)\\[([a-z][a-z0-9_]*)\\]$`, 'u')
    const tailMatch = tailStatements[0].match(tailPattern)
    if (!tailMatch) {
      errors.push(`audio-edit-receipt.json filter_script concat 後必須從 [${concatOutput}] 接一條 canonical filter chain`)
    } else {
      normalizedPostConcatChain = validateTimePreservingChain(tailMatch[1], 'concat 後', errors)
    }
  }

  const uniqueBranchChains = [...new Set(branchChains)]
  if (uniqueBranchChains.length > 1) {
    errors.push('audio-edit-receipt.json filter_script 各 atrim branch 的額外 filter chain 必須一致，才能由 receipt.filter_chain 唯一描述')
  }
  const normalizedBranchChain = uniqueBranchChains.length === 1 ? uniqueBranchChains[0] : ''
  return {
    errors,
    segments,
    normalizedActualFilterChain: [normalizedBranchChain, normalizedPostConcatChain].filter(Boolean).join(','),
    normalizedPostConcatChain,
  }
}

export function analyzeCueCuts(cuts, cueText) {
  const errors = []
  if (!Array.isArray(cuts)) return { errors: ['cuts 必須是 array'], deletedFraction: 0 }
  if (typeof cueText !== 'string') return { errors: ['cue text 必須是 string'], deletedFraction: 0 }

  const wholeCuts = cuts.filter((cut) => cut?.whole === true)
  if (wholeCuts.length) {
    if (cuts.length !== 1) errors.push('whole cut 不得與同 cue 其他 cut 並存或重複')
    return { errors, deletedFraction: errors.length ? 0 : 1 }
  }

  const ranges = []
  const seenText = new Set()
  for (const [index, cut] of cuts.entries()) {
    if (!cut || typeof cut !== 'object' || Array.isArray(cut)) {
      errors.push(`cut[${index}] 必須是 object`)
      continue
    }
    if (Object.prototype.hasOwnProperty.call(cut, 'whole')) {
      errors.push(`cut[${index}].whole 只接受 boolean true；partial cut 請移除 whole`)
    }
    if (typeof cut.text !== 'string' || !cut.text) {
      errors.push(`cut[${index}] partial cut 缺 text`)
      continue
    }
    if (seenText.has(cut.text)) {
      errors.push(`partial cut「${cut.text}」重複`)
      continue
    }
    seenText.add(cut.text)
    const start = cueText.indexOf(cut.text)
    if (start === -1) {
      errors.push(`partial cut 找不到字串「${cut.text}」`)
      continue
    }
    const end = start + cut.text.length
    const overlap = ranges.find((range) => start < range.end && range.start < end)
    if (overlap) {
      errors.push(`partial cut「${cut.text}」與「${overlap.text}」文字區間重疊`)
      continue
    }
    ranges.push({ start, end, text: cut.text })
  }
  const deletedChars = ranges.reduce((sum, range) => sum + range.end - range.start, 0)
  return {
    errors,
    deletedFraction: errors.length || cueText.length === 0 ? 0 : deletedChars / cueText.length,
  }
}

export function validateTimingCues(cues) {
  const errors = []
  if (!Array.isArray(cues) || !cues.length) {
    return { errors: ['transcript-timing.json cues 必須是非空 array'], terminalCueIndex: null }
  }

  const seenIndexes = new Set()
  let previousCue = null
  for (const [position, cue] of cues.entries()) {
    const label = `transcript-timing.json cues[${position}]`
    if (!cue || typeof cue !== 'object' || Array.isArray(cue)) {
      errors.push(`${label} 必須是 object`)
      continue
    }
    if (!Number.isInteger(cue.i)) {
      errors.push(`${label}.i 必須是 integer`)
    } else if (seenIndexes.has(cue.i)) {
      errors.push(`${label}.i ${cue.i} 重複；cue i 必須唯一`)
    } else {
      seenIndexes.add(cue.i)
    }
    if (!Number.isFinite(cue.start) || !Number.isFinite(cue.end)) {
      errors.push(`${label}.start/end 必須是有限數字`)
    } else if (cue.start < 0 || cue.end <= cue.start) {
      errors.push(`${label} 必須滿足 0 <= start < end`)
    }
    if (typeof cue.text !== 'string' || !cue.text.trim()) errors.push(`${label}.text 必須是非空 string`)

    if (previousCue) {
      if (Number.isInteger(cue.i) && Number.isInteger(previousCue.i) && cue.i <= previousCue.i) {
        errors.push(`${label}.i 必須依陣列嚴格遞增（前一個是 ${previousCue.i}，現在是 ${cue.i}）`)
      }
      if (
        Number.isFinite(cue.start)
        && Number.isFinite(previousCue.end)
        && cue.start < previousCue.end - POINT_EPSILON
      ) {
        errors.push(`${label} 來源時間未單調遞增或與前一 cue 重疊（${cue.start}s < ${previousCue.end}s）`)
      }
    }
    previousCue = cue
  }

  const terminalCue = cues.at(-1)
  return {
    errors,
    terminalCueIndex: Number.isInteger(terminalCue?.i) ? terminalCue.i : null,
  }
}

export function buildAudioTimeline(editReceipt, {
  expectedSchema,
  toleranceSeconds,
  filterScript,
} = {}) {
  const errors = []
  const fail = (message) => errors.push(message)
  if (!editReceipt || typeof editReceipt !== 'object' || Array.isArray(editReceipt)) {
    return { errors: ['audio-edit-receipt.json 必須是 object'], segments: [], keptDurationSeconds: 0 }
  }
  if (expectedSchema && editReceipt.schema_version !== expectedSchema) {
    fail(`audio-edit-receipt.json schema_version 必須是 ${expectedSchema}`)
  }

  const tolerance = Number.isFinite(toleranceSeconds) ? toleranceSeconds : 0.02
  const sourceDuration = editReceipt.source?.duration_seconds
  const outputDuration = editReceipt.output?.duration_seconds
  if (!Number.isFinite(sourceDuration) || sourceDuration <= 0) {
    fail('audio-edit-receipt.json source.duration_seconds 必須是正數')
  }
  if (!Number.isFinite(outputDuration) || outputDuration <= 0) {
    fail('audio-edit-receipt.json output.duration_seconds 必須是正數')
  }
  if (!Array.isArray(editReceipt.keep_segments) || !editReceipt.keep_segments.length) {
    fail('audio-edit-receipt.json keep_segments 必須是非空 pair array')
    return { errors, segments: [], keptDurationSeconds: 0 }
  }

  const parsedFilter = parseAtrimFilterScript(filterScript)
  parsedFilter.errors.forEach(fail)
  if (typeof editReceipt.filter_chain !== 'string' || !editReceipt.filter_chain) {
    fail('audio-edit-receipt.json filter_chain 必須是非空 string')
  } else if (editReceipt.filter_chain !== parsedFilter.normalizedActualFilterChain) {
    fail(`audio-edit-receipt.json filter_chain 必須 exact 等於 filter_script 的 normalized actual chain（宣告「${editReceipt.filter_chain}」，實際「${parsedFilter.normalizedActualFilterChain}」）`)
  }
  if (!parsedFilter.errors.length) {
    if (parsedFilter.segments.length !== editReceipt.keep_segments.length) {
      fail(`audio-edit-receipt.json KEEP_MAP_FILTER_MISMATCH：keep_segments 有 ${editReceipt.keep_segments.length} 段，filter_script atrim 有 ${parsedFilter.segments.length} 段`)
    } else {
      for (const [index, pair] of editReceipt.keep_segments.entries()) {
        const authority = parsedFilter.segments[index]
        if (!Array.isArray(pair) || pair.length !== 2 || pair[0] !== authority[0] || pair[1] !== authority[1]) {
          fail(`audio-edit-receipt.json KEEP_MAP_FILTER_MISMATCH：keep_segments[${index}] 必須 exact 等於 filter_script atrim [${authority.join(',')}]`)
        }
      }
    }
  }

  const segments = []
  let outputCursor = 0
  let previousSourceTo = null
  for (const [index, pair] of editReceipt.keep_segments.entries()) {
    const label = `keep_segments[${index}]`
    if (!Array.isArray(pair) || pair.length !== 2 || !pair.every(Number.isFinite)) {
      fail(`${label} 必須是 [source_from_seconds, source_to_seconds]`)
      continue
    }
    const [sourceFrom, sourceTo] = pair
    if (sourceFrom < 0) fail(`${label} source_from_seconds 不得小於 0`)
    if (sourceTo <= sourceFrom) fail(`${label} 必須有正長度`)
    if (previousSourceTo !== null && sourceFrom < previousSourceTo - POINT_EPSILON) {
      fail(`${label} 未依來源時間排序或與前段重疊`)
    }
    if (Number.isFinite(sourceDuration) && sourceTo > sourceDuration + tolerance) {
      fail(`${label} 終點 ${sourceTo}s 超出 source.duration_seconds ${sourceDuration}s`)
    }
    const duration = Math.max(0, sourceTo - sourceFrom)
    segments.push({
      sourceFrom,
      sourceTo,
      outputFrom: outputCursor,
      outputTo: outputCursor + duration,
    })
    outputCursor += duration
    previousSourceTo = sourceTo
  }

  const declaredKept = editReceipt.kept_duration_seconds
  if (!Number.isFinite(declaredKept) || declaredKept <= 0) {
    fail('audio-edit-receipt.json kept_duration_seconds 必須是正數')
  } else if (Math.abs(declaredKept - outputCursor) > tolerance) {
    fail(`keep_segments 合計 ${outputCursor.toFixed(3)}s 與 kept_duration_seconds ${declaredKept}s 不符`)
  }
  if (Number.isFinite(outputDuration) && Math.abs(outputDuration - outputCursor) > tolerance) {
    fail(`keep_segments 合計 ${outputCursor.toFixed(3)}s 與 output.duration_seconds ${outputDuration}s 不符`)
  }

  return {
    errors,
    segments,
    keptDurationSeconds: outputCursor,
    sourceDurationSeconds: Number.isFinite(sourceDuration) ? sourceDuration : null,
  }
}

function terminalToleranceFor(segment, {
  terminalSourceSeconds,
  terminalToleranceSeconds = 0,
  allowTerminalEnd = false,
} = {}) {
  if (allowTerminalEnd !== true) return 0
  if (!Number.isFinite(terminalSourceSeconds) || !Number.isFinite(terminalToleranceSeconds) || terminalToleranceSeconds < 0) return 0
  return Math.abs(segment.sourceTo - terminalSourceSeconds) <= POINT_EPSILON
    ? terminalToleranceSeconds
    : 0
}

export function mapSourceTime(sourceSeconds, segments, terminalOptions = {}) {
  if (!Number.isFinite(sourceSeconds)) return null
  for (const segment of segments) {
    if (sourceSeconds < segment.sourceFrom - POINT_EPSILON) break
    const endTolerance = terminalToleranceFor(segment, terminalOptions)
    if (sourceSeconds <= segment.sourceTo + Math.max(POINT_EPSILON, endTolerance) && sourceSeconds >= segment.sourceFrom - POINT_EPSILON) {
      const clamped = Math.min(segment.sourceTo, Math.max(segment.sourceFrom, sourceSeconds))
      return segment.outputFrom + (clamped - segment.sourceFrom)
    }
  }
  return null
}

export function findContainingSegment(sourceFrom, sourceTo, segments, terminalOptions = {}) {
  if (!Number.isFinite(sourceFrom) || !Number.isFinite(sourceTo) || sourceTo < sourceFrom) return null
  return segments.find((segment) => {
    const endTolerance = terminalToleranceFor(segment, terminalOptions)
    return sourceFrom >= segment.sourceFrom - POINT_EPSILON
      && sourceTo <= segment.sourceTo + Math.max(POINT_EPSILON, endTolerance)
  }) ?? null
}

export function keptDurationBetween(sourceFrom, sourceTo, segments) {
  if (!Number.isFinite(sourceFrom) || !Number.isFinite(sourceTo) || sourceTo <= sourceFrom) return 0
  let duration = 0
  for (const segment of segments) {
    if (segment.sourceTo <= sourceFrom) continue
    if (segment.sourceFrom >= sourceTo) break
    duration += Math.max(0, Math.min(sourceTo, segment.sourceTo) - Math.max(sourceFrom, segment.sourceFrom))
  }
  return duration
}

// Only whole cues have exact cut boundaries. Partial text cuts have no word
// timestamps, so their estimated duration cannot move semantic anchors.
export function wholeCutDurationBetween(clip, byIdx, sourceFrom, sourceTo, segments = null) {
  const cutsByCue = new Map()
  for (const cut of clip.cuts || []) {
    if (!cutsByCue.has(cut?.cue)) cutsByCue.set(cut?.cue, [])
    cutsByCue.get(cut?.cue).push(cut)
  }
  let duration = 0
  for (const [cueIndex, cuts] of cutsByCue) {
    const cue = byIdx.get(cueIndex)
    if (!cue || cueIndex < clip.from_cue || cueIndex > clip.to_cue) continue
    if (cuts.length !== 1 || cuts[0].whole !== true) continue
    const from = Math.max(sourceFrom, cue.start)
    const to = Math.min(sourceTo, cue.end)
    duration += segments
      ? keptDurationBetween(from, to, segments)
      : Math.max(0, to - from)
  }
  return duration
}

export function deriveClipAudioWindow(clip, byIdx, segments, {
  terminalCueIndex,
  terminalSourceSeconds,
  terminalToleranceSeconds = 0,
} = {}) {
  const errors = []
  const tag = `#${clip.n ?? '?'}`
  const fromCue = byIdx.get(clip.from_cue)
  const toCue = byIdx.get(clip.to_cue)
  if (!fromCue || !toCue) return { errors: [`${tag} 無法由不存在的 from/to cue 推導正式音檔時間`], audioWindow: null }

  const terminalEndOptionsFor = (cue) => cue?.i === terminalCueIndex
    ? { terminalSourceSeconds, terminalToleranceSeconds, allowTerminalEnd: true }
    : {}
  const fromSeconds = mapSourceTime(fromCue.start, segments)
  const toSeconds = mapSourceTime(toCue.end, segments, terminalEndOptionsFor(toCue))
  if (fromSeconds === null) errors.push(`${tag} from_cue ${clip.from_cue} 起點 ${fromCue.start}s 不在 keep map，無法映射正式音檔`)
  if (toSeconds === null) errors.push(`${tag} to_cue ${clip.to_cue} 終點 ${toCue.end}s 不在 keep map，無法映射正式音檔`)
  if (errors.length) return { errors, audioWindow: null }
  if (toSeconds <= fromSeconds) {
    return { errors: [`${tag} 映射後正式音檔終點不晚於起點`], audioWindow: null }
  }

  for (const cue of byIdx.values()) {
    if (cue.i < clip.from_cue || cue.i > clip.to_cue) continue
    const containingSegment = findContainingSegment(cue.start, cue.end, segments, terminalEndOptionsFor(cue))
    if (!containingSegment) {
      errors.push(`${tag} CUE_CROSSES_EDIT：cue ${cue.i} 的 ${cue.start}-${cue.end}s 沒有完整落在單一 keep segment`)
    }
  }
  if (errors.length) return { errors, audioWindow: null }

  let cutSeconds = 0
  const cutsByCue = new Map()
  for (const cut of clip.cuts || []) {
    if (!cutsByCue.has(cut?.cue)) cutsByCue.set(cut?.cue, [])
    cutsByCue.get(cut?.cue).push(cut)
  }
  for (const [cueIndex, cueCuts] of cutsByCue) {
    const cue = byIdx.get(cueIndex)
    if (!cue) {
      errors.push(`${tag} cut cue ${cueIndex ?? '缺欄'} 不存在`)
      continue
    }
    const mappedStart = mapSourceTime(cue.start, segments)
    const mappedEnd = mapSourceTime(cue.end, segments, terminalEndOptionsFor(cue))
    if (mappedStart === null || mappedEnd === null) {
      errors.push(`${tag} cut cue ${cueIndex} 的 ${cue.start}-${cue.end}s 不可完整映射到正式音檔`)
      continue
    }
    const retainedCueSeconds = keptDurationBetween(cue.start, cue.end, segments)
    if (retainedCueSeconds <= 0) {
      errors.push(`${tag} cut cue ${cueIndex} 已被正式音檔 keep map 全部移除`)
      continue
    }
    const analysis = analyzeCueCuts(cueCuts, cue.text)
    analysis.errors.forEach((error) => errors.push(`${tag} cut cue ${cueIndex}：${error}`))
    if (!analysis.errors.length) cutSeconds += retainedCueSeconds * analysis.deletedFraction
  }
  if (errors.length) return { errors, audioWindow: null }

  const rawSeconds = toSeconds - fromSeconds
  const finalSeconds = rawSeconds - cutSeconds
  return {
    errors,
    audioWindow: {
      from_seconds: round2(fromSeconds),
      to_seconds: round2(toSeconds),
      raw_seconds: round2(rawSeconds),
      cut_seconds: round2(cutSeconds),
      final_seconds: round2(finalSeconds),
      start_quote: fromCue.text,
      end_quote: toCue.text,
    },
  }
}

export function formatAudioTime(seconds) {
  const centiseconds = Math.max(0, Math.round(seconds * 100))
  const minutes = Math.floor(centiseconds / 6000)
  const secs = Math.floor((centiseconds % 6000) / 100)
  const fraction = centiseconds % 100
  return `${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(fraction).padStart(2, '0')}`
}
