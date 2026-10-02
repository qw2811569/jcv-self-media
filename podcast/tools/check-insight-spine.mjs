#!/usr/bin/env node

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const INSIGHT_SPINE_SCHEMA = 'insight-spine/v2'
export const INSIGHT_SPINE_BASENAME = 'insight-spine.json'

const REVIEW_DECISIONS = new Set(['PASS', 'REVISE'])
const FALSIFIER_DIRECTIONS = new Set(['maintain', 'revise', 'reject'])
const EVIDENCE_TYPES = new Set(['OBSERVED', 'INFERRED'])
const BRIEF_REF_TERMINALS = Object.freeze({
  conflict: 'current_conflict',
  thesis: 'one_sentence_answer',
  payoff: 'stock_or_financial_payoff',
  checkpoint: 'next_public_checkpoint',
})
const VAGUE_SIGNALS = new Set([
  '持續觀察',
  '後續觀察',
  '密切觀察',
  '再觀察',
  '持續追蹤',
  '後續追蹤',
  '待觀察',
  '再看看',
])
const PLACEHOLDER = /(?:__FILL__|<N>|YYYY-MM-DD|\b(?:TBD|TODO)\b|待補|未填)/iu

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function normalizedText(value) {
  return String(value ?? '').normalize('NFKC').replace(/\s+/gu, ' ').trim()
}

function normalizedIdentity(value) {
  return normalizedText(value).toLocaleLowerCase('en-US')
}

function filledText(value, label, errors) {
  if (typeof value !== 'string' || !normalizedText(value)) {
    errors.push(`${label} 必須是非空字串`)
    return false
  }
  if (PLACEHOLDER.test(value)) {
    errors.push(`${label} 仍是 placeholder，必須填寫`)
    return false
  }
  return true
}

function exactKeys(value, expected, label, errors) {
  if (!isObject(value)) {
    errors.push(`${label} 必須是 object`)
    return false
  }
  const actual = Object.keys(value).sort()
  const wanted = [...expected].sort()
  if (JSON.stringify(actual) !== JSON.stringify(wanted)) {
    errors.push(`${label} 欄位必須精確等於 ${wanted.join('/')}；實為 ${actual.join('/') || '空'}`)
    return false
  }
  return true
}

function sha256File(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}

function isInside(root, target) {
  const rel = path.relative(root, target)
  return rel === '' || (!path.isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${path.sep}`))
}

function resolveRepoFile(rel, label, context) {
  const { podcastDir, realPodcastDir, errors } = context
  if (!filledText(rel, label, errors)) return null
  if (path.isAbsolute(rel) || rel.includes('\\') || path.posix.normalize(rel) !== rel) {
    errors.push(`${label} 必須是 canonical podcast repo-relative POSIX path：${rel}`)
    return null
  }
  const target = path.resolve(podcastDir, rel)
  if (!isInside(podcastDir, target) || !fs.existsSync(target)) {
    errors.push(`${label} 不存在或跳出 podcast repo：${rel}`)
    return null
  }
  let realTarget
  try {
    realTarget = fs.realpathSync(target)
  } catch (error) {
    errors.push(`${label} 無法解析：${rel}（${error.message}）`)
    return null
  }
  if (!isInside(realPodcastDir, realTarget)) {
    errors.push(`${label} 經 symlink 跳出 podcast repo：${rel}`)
    return null
  }
  const stat = fs.statSync(realTarget)
  if (!stat.isFile()) {
    errors.push(`${label} 不是一般檔案：${rel}`)
    return null
  }
  return realTarget
}

function validateAnchor(anchor, label, context) {
  if (!exactKeys(anchor, ['path', 'quote'], label, context.errors)) return
  if (currentEpisodePostRecordSource(anchor.path, context.episodeRel)) {
    context.errors.push(`${label}.path 是本集錄後產物，不得倒推觀點：${anchor.path}`)
    return
  }
  const target = resolveRepoFile(anchor.path, `${label}.path`, context)
  if (!filledText(anchor.quote, `${label}.quote`, context.errors) || !target) return
  let source
  try {
    source = fs.readFileSync(target, 'utf8')
  } catch (error) {
    context.errors.push(`${label}.path 不是可讀文字檔：${anchor.path}（${error.message}）`)
    return
  }
  if (!normalizedText(source).includes(normalizedText(anchor.quote))) {
    context.errors.push(`${label}.quote 未命中 ${anchor.path}：${JSON.stringify(anchor.quote)}`)
  }
}

function validateAnchors(anchors, label, context) {
  if (!Array.isArray(anchors) || anchors.length === 0) {
    context.errors.push(`${label} 至少要有 1 個 repo-relative anchor`)
    return
  }
  anchors.forEach((anchor, index) => validateAnchor(anchor, `${label}[${index}]`, context))
}

function decodeJsonPointerToken(value) {
  return value.replaceAll('~1', '/').replaceAll('~0', '~')
}

function resolveJsonPointer(root, pointer) {
  if (typeof pointer !== 'string' || !pointer.startsWith('#/')) {
    return { ok: false, error: '必須是 #/ 開頭的 JSON Pointer' }
  }
  let value = root
  for (const token of pointer.slice(2).split('/').map(decodeJsonPointerToken)) {
    if (Array.isArray(value)) {
      if (!/^\d+$/u.test(token) || Number(token) >= value.length) {
        return { ok: false, error: `array index 不存在：${token}` }
      }
      value = value[Number(token)]
      continue
    }
    if (!isObject(value) || !Object.hasOwn(value, token)) {
      return { ok: false, error: `欄位不存在：${token}` }
    }
    value = value[token]
  }
  return { ok: true, value }
}

function pointerTerminal(pointer) {
  return typeof pointer === 'string'
    ? decodeJsonPointerToken(pointer.split('/').at(-1) ?? '')
    : ''
}

function validateBriefRefs(refs, label, brief, errors) {
  if (!exactKeys(refs, Object.keys(BRIEF_REF_TERMINALS), label, errors)) return
  for (const [key, terminal] of Object.entries(BRIEF_REF_TERMINALS)) {
    const pointer = refs[key]
    if (pointerTerminal(pointer) !== terminal) {
      errors.push(`${label}.${key} 必須指向 audience-brief.json 的 ${terminal}，收到 ${String(pointer)}`)
      continue
    }
    const resolved = resolveJsonPointer(brief, pointer)
    if (!resolved.ok) {
      errors.push(`${label}.${key} 無法解析 ${pointer}：${resolved.error}`)
      continue
    }
    filledText(resolved.value, `${label}.${key}→${pointer}`, errors)
  }
}

function validateEvidenceNode(node, label, context) {
  if (!exactKeys(node, ['type', 'claim', 'anchors'], label, context.errors)) return null
  if (!EVIDENCE_TYPES.has(node.type)) {
    context.errors.push(`${label}.type 必須是 OBSERVED 或 INFERRED`)
  }
  filledText(node.claim, `${label}.claim`, context.errors)
  validateAnchors(node.anchors, `${label}.anchors`, context)
  return node.type
}

function validateClaimWithAnchors(value, label, context) {
  if (!exactKeys(value, ['claim', 'anchors'], label, context.errors)) return
  filledText(value.claim, `${label}.claim`, context.errors)
  validateAnchors(value.anchors, `${label}.anchors`, context)
}

function validateFalsifier(value, label, briefRefs, brief, errors) {
  if (!exactKeys(value, ['checkpoint_ref', 'condition', 'threshold', 'direction'], label, errors)) return
  if (value.checkpoint_ref !== briefRefs?.checkpoint) {
    errors.push(`${label}.checkpoint_ref 必須 exact 等於 brief_refs.checkpoint，避免 4 對 N 的 checkpoint 雙 truth`)
  }
  const checkpoint = resolveJsonPointer(brief, value.checkpoint_ref)
  if (!checkpoint.ok) errors.push(`${label}.checkpoint_ref 無法解析：${checkpoint.error}`)
  else filledText(checkpoint.value, `${label}.checkpoint_ref 指向值`, errors)
  for (const field of ['condition', 'threshold']) {
    if (filledText(value[field], `${label}.${field}`, errors)) {
      const cleaned = normalizedText(value[field]).replace(/[。.!！?？]+$/gu, '')
      if (VAGUE_SIGNALS.has(cleaned)) {
        errors.push(`${label}.${field} 不得只寫空泛的「${cleaned}」`)
      }
    }
  }
  if (!FALSIFIER_DIRECTIONS.has(value.direction)) {
    errors.push(`${label}.direction 必須是 maintain、revise 或 reject`)
  }
}

function validateInsight(insight, index, context) {
  const label = `featured_insights[${index}]`
  const keys = [
    'id',
    'brief_refs',
    'causal_chain',
    'market_expression',
    'best_alternative',
    'falsifier',
    'must_say',
    'context_only',
  ]
  if (!exactKeys(insight, keys, label, context.errors)) return
  filledText(insight.id, `${label}.id`, context.errors)
  validateBriefRefs(insight.brief_refs, `${label}.brief_refs`, context.brief, context.errors)

  const seenTypes = new Set()
  if (!Array.isArray(insight.causal_chain) || insight.causal_chain.length < 2 || insight.causal_chain.length > 6) {
    context.errors.push(`${label}.causal_chain 必須有 2–6 節`)
  } else {
    insight.causal_chain.forEach((node, nodeIndex) => {
      const type = validateEvidenceNode(node, `${label}.causal_chain[${nodeIndex}]`, context)
      if (type) seenTypes.add(type)
    })
  }
  for (const type of EVIDENCE_TYPES) {
    if (!seenTypes.has(type)) context.errors.push(`${label}.causal_chain 缺 ${type}`)
  }

  validateClaimWithAnchors(insight.market_expression, `${label}.market_expression`, context)
  validateClaimWithAnchors(insight.best_alternative, `${label}.best_alternative`, context)
  validateFalsifier(
    insight.falsifier,
    `${label}.falsifier`,
    insight.brief_refs,
    context.brief,
    context.errors,
  )

  if (!Array.isArray(insight.must_say) || insight.must_say.length < 1 || insight.must_say.length > 2) {
    context.errors.push(`${label}.must_say 必須有 1–2 句`)
  } else {
    insight.must_say.forEach((sentence, sentenceIndex) => {
      const sentenceLabel = `${label}.must_say[${sentenceIndex}]`
      if (!filledText(sentence, sentenceLabel, context.errors)) return
      const found = context.scriptTexts.some(({ text }) =>
        normalizedText(text).includes(normalizedText(sentence)))
      if (!found) {
        context.errors.push(
          `${sentenceLabel} 未出現在 ${context.episodeRel}/draft.md 或 ` +
          `${context.episodeRel}/rundown.md：${JSON.stringify(sentence)}`,
        )
      }
    })
  }

  if (!Array.isArray(insight.context_only)) {
    context.errors.push(`${label}.context_only 必須是 array`)
  } else {
    insight.context_only.forEach((item, itemIndex) =>
      filledText(item, `${label}.context_only[${itemIndex}]`, context.errors))
  }
}

function currentEpisodePostRecordSource(rel, episodeRel) {
  if (typeof rel !== 'string' || !rel.startsWith(`${episodeRel}/`)) return false
  const base = path.posix.basename(rel).normalize('NFKC').toLowerCase()
  return /逐字稿|transcript|\.srt$|recording-corrections|recording-binding|\.(?:wav|mp3|m4a)$/iu.test(base)
}

function validateAuthoredFrom(receipts, context) {
  if (!Array.isArray(receipts) || receipts.length < 2) {
    context.errors.push('authored_from 至少要綁 audience-brief.json 與 research.md 兩份 current input')
    return
  }
  const seen = new Set()
  for (const [index, receipt] of receipts.entries()) {
    const label = `authored_from[${index}]`
    if (!exactKeys(receipt, ['path', 'sha256'], label, context.errors)) continue
    const target = resolveRepoFile(receipt.path, `${label}.path`, context)
    if (!/^[a-f0-9]{64}$/iu.test(String(receipt.sha256 ?? ''))) {
      context.errors.push(`${label}.sha256 必須是 64 位 sha256`)
    } else if (target && sha256File(target) !== receipt.sha256) {
      context.errors.push(`${label}.sha256 與 current ${receipt.path} 不一致`)
    }
    if (seen.has(receipt.path)) context.errors.push(`${label}.path 重複：${receipt.path}`)
    seen.add(receipt.path)
    if (currentEpisodePostRecordSource(receipt.path, context.episodeRel)) {
      context.errors.push(`${label}.path 是本集錄後產物，不得倒推觀點：${receipt.path}`)
    }
  }
  for (const required of [
    `${context.episodeRel}/audience-brief.json`,
    `${context.episodeRel}/research.md`,
  ]) {
    if (!seen.has(required)) context.errors.push(`authored_from 缺必要 input：${required}`)
  }
}

function validateOrdering(artifactPath, scriptFiles, errors, episodeRel) {
  if (!artifactPath || !fs.existsSync(artifactPath)) return
  const insightMtime = fs.statSync(artifactPath).mtimeMs
  for (const { rel, file } of scriptFiles) {
    if (insightMtime > fs.statSync(file).mtimeMs) {
      errors.push(
        `${episodeRel}/insight-spine.json 晚於 ${episodeRel}/${rel}；` +
        '觀點必須先鎖，再寫 rundown/draft（更新稿後再驗）',
      )
    }
  }
}

export function validateInsightSpine({
  artifact,
  podcastDir,
  episodeArg,
  artifactPath = null,
}) {
  const errors = []
  const episodeRel = String(episodeArg ?? '').toLowerCase()
  const expectedEpisode = `EP${episodeRel.replace(/\D/gu, '')}`
  const root = path.resolve(podcastDir)
  let realPodcastDir
  try {
    realPodcastDir = fs.realpathSync(root)
  } catch (error) {
    return { errors: [`podcast root 無法解析：${root}（${error.message}）`], decision: null, insightCount: 0 }
  }
  if (!isObject(artifact)) {
    return { errors: ['insight-spine.json 根節點必須是 object'], decision: null, insightCount: 0 }
  }

  const topKeys = [
    'schema_version',
    'episode',
    'author',
    'authored_at',
    'authored_from',
    'review',
    'featured_insights',
  ]
  exactKeys(artifact, topKeys, 'insight-spine.json', errors)
  if (artifact.schema_version !== INSIGHT_SPINE_SCHEMA) {
    errors.push(`schema_version 必須是 ${INSIGHT_SPINE_SCHEMA}`)
  }
  if (artifact.episode !== expectedEpisode) errors.push(`episode 必須是 ${expectedEpisode}`)
  filledText(artifact.author, 'author', errors)
  if (
    typeof artifact.authored_at !== 'string'
    || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/u.test(artifact.authored_at)
    || Number.isNaN(Date.parse(artifact.authored_at))
  ) {
    errors.push('authored_at 必須是含時區的 ISO datetime')
  }

  let decision = null
  let reviewer = null
  if (exactKeys(artifact.review, ['reviewer', 'strongest_objection', 'decision'], 'review', errors)) {
    reviewer = artifact.review.reviewer
    filledText(reviewer, 'review.reviewer', errors)
    filledText(artifact.review.strongest_objection, 'review.strongest_objection', errors)
    if (!REVIEW_DECISIONS.has(artifact.review.decision)) {
      errors.push('review.decision 必須是 PASS 或 REVISE')
    } else {
      decision = artifact.review.decision
    }
  }
  if (normalizedIdentity(artifact.author)
      && normalizedIdentity(artifact.author) === normalizedIdentity(reviewer)) {
    errors.push('author 與 review.reviewer 不得相同，必須由另一位 reviewer 反駁')
  }

  const episodeDir = path.join(root, episodeRel)
  const briefPath = path.join(episodeDir, 'audience-brief.json')
  let brief = null
  try {
    brief = JSON.parse(fs.readFileSync(briefPath, 'utf8'))
  } catch (error) {
    errors.push(`${episodeRel}/audience-brief.json 無法讀取：${error.message}`)
  }
  if (!isObject(brief)) errors.push(`${episodeRel}/audience-brief.json 根節點必須是 object`)

  const context = {
    errors,
    podcastDir: root,
    realPodcastDir,
    episodeRel,
    brief: brief ?? {},
    scriptTexts: [],
  }
  validateAuthoredFrom(artifact.authored_from, context)

  const scriptFiles = []
  for (const rel of ['rundown.md', 'draft.md']) {
    const file = path.join(episodeDir, rel)
    if (!fs.existsSync(file)) {
      errors.push(`${episodeRel}/${rel} 不存在，無法驗 ordering/must_say`)
      continue
    }
    try {
      const text = fs.readFileSync(file, 'utf8')
      context.scriptTexts.push({ rel, text })
      scriptFiles.push({ rel, file })
    } catch (error) {
      errors.push(`${episodeRel}/${rel} 無法讀取：${error.message}`)
    }
  }
  validateOrdering(artifactPath, scriptFiles, errors, episodeRel)

  if (!Array.isArray(artifact.featured_insights)
      || artifact.featured_insights.length < 1
      || artifact.featured_insights.length > 3) {
    errors.push('featured_insights 必須有 1–3 條')
  } else {
    artifact.featured_insights.forEach((insight, index) =>
      validateInsight(insight, index, context))
    const ids = artifact.featured_insights
      .map((insight) => normalizedText(insight?.id))
      .filter(Boolean)
    if (new Set(ids).size !== ids.length) errors.push('featured_insights[].id 不得重複')
  }

  return {
    errors,
    decision,
    insightCount: Array.isArray(artifact.featured_insights)
      ? artifact.featured_insights.length
      : 0,
  }
}

function usage() {
  console.error('用法：node tools/check-insight-spine.mjs ep<N> [--init] [--transcript ep<N>/<逐字稿>] [--podcast-dir <path>]')
}

function normalizedSpeech(value) {
  return String(value ?? '').normalize('NFKC').replace(/[^\p{Letter}\p{Number}]+/gu, '')
}

function validateTranscriptSurvival(artifact, transcriptRel, { podcastDir, episodeRel }) {
  const errors = []
  if (typeof transcriptRel !== 'string' || !transcriptRel.startsWith(`${episodeRel}/`)) {
    return [`--transcript 必須是本集 repo-relative path（${episodeRel}/...），收到 ${String(transcriptRel)}`]
  }
  const base = path.posix.basename(transcriptRel).normalize('NFKC').toLowerCase()
  if (!(/逐字稿|transcript|\.srt$|\.txt$/iu.test(base))) {
    return [`--transcript 必須指向逐字稿／transcript／SRT／TXT，收到 ${transcriptRel}`]
  }
  const context = {
    podcastDir,
    realPodcastDir: fs.realpathSync(podcastDir),
    errors,
  }
  const transcriptPath = resolveRepoFile(transcriptRel, '--transcript', context)
  if (!transcriptPath) return errors
  let transcript
  try {
    transcript = fs.readFileSync(transcriptPath, 'utf8')
  } catch (error) {
    return [`--transcript 無法讀取：${error.message}`]
  }
  const haystack = normalizedSpeech(transcript)
  for (const [insightIndex, insight] of (artifact.featured_insights ?? []).entries()) {
    for (const [sentenceIndex, sentence] of (insight.must_say ?? []).entries()) {
      const needle = normalizedSpeech(sentence)
      if (!needle || !haystack.includes(needle)) {
        errors.push(
          `featured_insights[${insightIndex}].must_say[${sentenceIndex}] 未活進 ${transcriptRel}：${JSON.stringify(sentence)}`,
        )
      }
    }
  }
  return errors
}

export function main(argv = process.argv.slice(2)) {
  const args = [...argv]
  const episodeArg = args.shift()
  let podcastDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  let init = false
  let transcript = null
  let valid = Boolean(episodeArg && /^ep\d+$/iu.test(episodeArg))
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === '--podcast-dir' && args[index + 1]) {
      podcastDir = path.resolve(args[++index])
    } else if (args[index] === '--init') {
      init = true
    } else if (args[index] === '--transcript' && args[index + 1]) {
      transcript = args[++index]
    } else {
      valid = false
    }
  }
  if (!valid) {
    usage()
    return 2
  }
  if (init && transcript !== null) {
    console.error('--init 與 --transcript 不得同時使用')
    return 2
  }
  if (!fs.existsSync(podcastDir) || !fs.statSync(podcastDir).isDirectory()) {
    console.error(`REFUSE: podcast root 不存在或不是目錄：${podcastDir}`)
    return 2
  }

  const episodeRel = episodeArg.toLowerCase()
  const artifactPath = path.join(podcastDir, episodeRel, INSIGHT_SPINE_BASENAME)
  if (init) {
    if (fs.existsSync(artifactPath)) {
      console.error(`REFUSE: ${episodeRel}/${INSIGHT_SPINE_BASENAME} 已存在；--init 不覆寫`)
      return 1
    }
    const episodeDir = path.join(podcastDir, episodeRel)
    const inputs = ['audience-brief.json', 'research.md']
    for (const input of inputs) {
      const inputPath = path.join(episodeDir, input)
      if (!fs.existsSync(inputPath) || !fs.statSync(inputPath).isFile()) {
        console.error(`REFUSE: --init 前必須先完成 ${episodeRel}/${input}`)
        return 1
      }
    }
    const templatePath = path.join(podcastDir, 'tools', 'insight-spine.template.json')
    let template
    try {
      template = JSON.parse(
        fs.readFileSync(templatePath, 'utf8').replaceAll('<N>', episodeRel.slice(2)),
      )
    } catch (error) {
      console.error(`REFUSE: insight spine template 無法讀取：${error.message}`)
      return 1
    }
    template.authored_at = new Date().toISOString()
    template.authored_from = inputs.map((input) => ({
      path: `${episodeRel}/${input}`,
      sha256: sha256File(path.join(episodeDir, input)),
    }))
    fs.writeFileSync(artifactPath, `${JSON.stringify(template, null, 2)}\n`, { flag: 'wx' })
    console.log(`INIT: ${episodeRel}/${INSIGHT_SPINE_BASENAME}（pointer-only，不複製 audience brief 自由文字）`)
    console.log('NEXT: 先填 causal chain／market expression／反方／falsifier，再寫 rundown 與 draft。')
    return 0
  }
  if (!fs.existsSync(artifactPath)) {
    console.error(`BLOCK: 找不到 ${episodeRel}/${INSIGHT_SPINE_BASENAME}`)
    console.error('  範本：tools/insight-spine.template.json')
    return 1
  }

  let artifact
  try {
    artifact = JSON.parse(fs.readFileSync(artifactPath, 'utf8'))
  } catch (error) {
    console.error(`BLOCK: ${episodeRel}/${INSIGHT_SPINE_BASENAME} 不是合法 JSON：${error.message}`)
    return 1
  }
  const result = validateInsightSpine({
    artifact,
    podcastDir,
    episodeArg: episodeRel,
    artifactPath,
  })
  if (result.errors.length > 0) {
    console.error(`BLOCK: ${episodeArg.toUpperCase()} insight spine 未過（${result.errors.length} 項）`)
    for (const error of result.errors) console.error(`  - ${error}`)
    return 1
  }
  if (transcript !== null) {
    const survivalErrors = validateTranscriptSurvival(artifact, transcript, {
      podcastDir,
      episodeRel,
    })
    if (survivalErrors.length > 0) {
      console.error(`BLOCK: ${episodeArg.toUpperCase()} insight must-say 未通過錄後 survival（${survivalErrors.length} 項）`)
      for (const error of survivalErrors) console.error(`  - ${error}`)
      return 1
    }
  }
  if (result.decision === 'REVISE') {
    console.log(
      `REVISE: ${episodeArg.toUpperCase()} insight spine 結構、brief pointers、ordering 與 anchors 通過；` +
      `reviewer 決定 REVISE（${result.insightCount} 條）`,
    )
    return 3
  }
  console.log(
    `PASS: ${episodeArg.toUpperCase()} insight spine 通過（${result.insightCount} 條；` +
    `brief pointers 無雙 truth；ordering/must-say PASS${transcript ? '；transcript survival PASS' : ''}）`,
  )
  return 0
}

const isCli = process.argv[1]
  && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))
if (isCli) process.exitCode = main()
