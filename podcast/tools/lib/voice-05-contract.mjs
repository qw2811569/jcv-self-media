import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

export const VOICE_05_CANDIDATE_SCHEMA = 'voice05-candidates/v1'
export const VOICE_05_REVIEW_SCHEMA = 'voice05-review/v1'
export const VOICE_05_SCANNER_VERSION = 'voice05-scanner/v1'
export const VOICE_05_SINCE_EPISODE = 47
export const ARTIFACT_DISCOVERY_RESERVED_NAMESPACES = Object.freeze(['.git', 'node_modules'])

const ARTIFACT_DISCOVERY_RESERVED_NAMESPACE_SET = new Set(ARTIFACT_DISCOVERY_RESERVED_NAMESPACES)

export function isArtifactDiscoveryReservedNamespace(name) {
  return typeof name === 'string' && ARTIFACT_DISCOVERY_RESERVED_NAMESPACE_SET.has(name)
}

const REVIEW_FUNCTIONS = new Set([
  'new_fact',
  'new_judgment',
  'example',
  'consequence',
  'listener_orientation',
  'recap',
  'callback',
  'transition',
  'filler',
])
const STRUCTURAL_FUNCTION_ROLES = new Map([
  ['listener_orientation', ['orientation_target']],
  ['recap', ['recap_source']],
  ['callback', ['callback_target']],
  ['transition', ['transition_from', 'transition_to']],
])
const CONTRAST_DISPOSITIONS = new Set([
  'supported_contrast_thesis',
  'unsupported_contrast_thesis',
])
const DIRECTIVE_DISPOSITIONS = new Set([
  'current_audience_directive',
  'quoted_label_or_recap',
  'asr_garble',
  'editorial_rule',
  'first_person_self_strategy',
  'third_party_quotation',
])
const REWRITE_DISPOSITIONS = new Set([
  'unsupported_contrast_thesis',
  'current_audience_directive',
  'asr_garble',
])
const PLACEHOLDER = /(?:TODO|TBD|FIXME|__FILL__|<[^>]+>)/iu
const HASH = /^[a-f0-9]{64}$/iu
const FIRST_PERSON_STRATEGY_MARKER = /(?:我自己|我個人|我的(?:做法|策略|位置|條件)|我(?:不會|不做|目前不|只會|會|選擇)|本人(?:會|的))/u
const B_ACT = '進場|出場|加碼|減碼|追|買|賣|凹|搶|抄底|攤平|接刀|上車|下車|換股|抱'
const C_ACT = '進場|出場|加碼|減碼|買|賣|凹|搶|抄底|攤平|接刀|上車|下車|換股'

const CANDIDATE_RULES = [
  {
    id: 'CONTRAST-THESIS',
    domain: 'contrast',
    family: 'contrast_thesis',
    pattern: () => /(?:表面|看似|你以為)[^。！？\n]{1,40}(?:其實|實際(?:上)?|實則|盤面)/gu,
  },
  {
    id: 'CONTRAST-MARKET',
    domain: 'contrast',
    family: 'contrast_thesis',
    pattern: () => /盤面[^。！？\n]{0,20}(?:其實|真正在演|演的是|在演的)/gu,
  },
  {
    id: 'NO-DIRECTIVE-B',
    domain: 'directive',
    family: 'no_directive_b',
    pattern: () => new RegExp(`(?:大家|你們|你|您)(?:不要|別)(?:去|急著|亂|硬|再|太){0,2}(?:${B_ACT})`, 'gu'),
  },
  {
    id: 'NO-DIRECTIVE-C-NOT',
    domain: 'directive',
    family: 'no_directive_c',
    pattern: () => new RegExp(`(?<!要)不要(?:去|急著|亂|硬|再|太){0,2}(?:${C_ACT})`, 'gu'),
  },
  {
    id: 'NO-DIRECTIVE-C-BIE',
    domain: 'directive',
    family: 'no_directive_c',
    pattern: () => new RegExp(`(?<!\\p{Script=Han})別(?:去|急著|亂|硬|再|太){0,2}(?:${C_ACT})`, 'gu'),
  },
]

export class Voice05OperationalError extends Error {
  constructor(message) {
    super(message)
    this.name = 'Voice05OperationalError'
  }
}

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function textReady(value, min = 2) {
  return typeof value === 'string' && value.trim().length >= min && !PLACEHOLDER.test(value)
}

function compareText(a, b) {
  return a < b ? -1 : a > b ? 1 : 0
}

function modelFamily(value) {
  if (typeof value !== 'string') return null
  const model = value.normalize('NFKC').trim().toLowerCase()
  if (!model) return null
  const knownFamilies = [
    {
      family: 'anthropic/claude',
      token: /(?:^|[^a-z0-9])(?:anthropic|claude)(?=$|[^a-z0-9])/u,
      anchored: /^(?:(?:anthropic)[ /:._-]+)?claude(?=$|[ /:._-])/u,
    },
    {
      family: 'alibaba/qwen',
      token: /(?:^|[^a-z0-9])(?:alibaba|qwen\d*|qwq\d*)(?=$|[^a-z0-9])/u,
      anchored: /^(?:(?:alibaba)[ /:._-]+)?(?:qwen\d*|qwq\d*)(?=$|[ /:._-])/u,
    },
    {
      family: 'openai/gpt',
      token: /(?:^|[^a-z0-9])(?:openai|chatgpt|codex|gpt|o[134])(?=$|[^a-z0-9])/u,
      anchored: /^(?:(?:openai)[ /:._-]+)?(?:chatgpt|codex|gpt(?:-[a-z0-9][\w.-]*)?|o[134](?:-[\w.-]+)?)(?=$|[ /:._-])/u,
    },
    {
      family: 'google/gemini',
      token: /(?:^|[^a-z0-9])(?:google|gemini)(?=$|[^a-z0-9])/u,
      anchored: /^(?:(?:google)[ /:._-]+)?gemini(?=$|[ /:._-])/u,
    },
    {
      family: 'zhipu/glm',
      token: /(?:^|[^a-z0-9])(?:zhipu|glm)(?=$|[^a-z0-9])/u,
      anchored: /^(?:(?:zhipu)[ /:._-]+)?glm(?=$|[ /:._-])/u,
    },
    {
      family: 'deepseek',
      token: /(?:^|[^a-z0-9])deepseek(?=$|[^a-z0-9])/u,
      anchored: /^deepseek(?=$|[ /:._-])/u,
    },
  ]
  const detected = knownFamilies.filter(({ token }) => token.test(model))
  if (detected.length !== 1 || !detected[0].anchored.test(model)) return null
  return detected[0].family
}

function normalizeReasonForCopyCheck(value, reviewerNames) {
  const comparable = (text) => typeof text === 'string'
    ? text.normalize('NFKC')
      .replace(/\p{Default_Ignorable_Code_Point}/gu, '')
      .toLowerCase()
      .replace(/[\p{P}\p{Z}\s]/gu, '')
    : ''
  let normalized = comparable(value)
  const names = [...new Set(reviewerNames.map((reviewerName) =>
    comparable(reviewerName)).filter(Boolean))]
    .sort((a, b) => b.length - a.length || compareText(a, b))
  for (const name of names) {
    if (name) normalized = normalized.split(name).join('')
  }
  return normalized
}

function normalizeReviewerIdentity(value) {
  return typeof value === 'string'
    ? value.normalize('NFKC').replace(/\p{Default_Ignorable_Code_Point}/gu, '').replace(/\s+/gu, ' ').trim().toLowerCase()
    : ''
}

function sortValue(value) {
  if (Array.isArray(value)) return value.map(sortValue)
  if (!isObject(value)) return value
  return Object.fromEntries(
    Object.keys(value).sort(compareText).map((key) => [key, sortValue(value[key])]),
  )
}

export function canonicalJson(value) {
  return JSON.stringify(sortValue(value))
}

export function sha256Text(value) {
  return crypto.createHash('sha256').update(value).digest('hex')
}

export function sha256File(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}

function normalizeIdentityText(value) {
  return value.normalize('NFC')
    .replace(/\p{Default_Ignorable_Code_Point}/gu, '')
    .replace(/\r\n?/gu, '\n')
    .replace(/\s+/gu, ' ')
    .trim()
}

function visibleTextSeparator(left, right) {
  return /\p{Script=Han}$/u.test(left) && /^\p{Script=Han}/u.test(right) ? '' : ' '
}

function joinVisibleTextFragments(values) {
  let stream = ''
  for (const value of values) {
    const text = normalizeIdentityText(value)
    if (!text) continue
    if (stream) stream += visibleTextSeparator(stream, text)
    stream += text
  }
  return stream
}

function pathInside(root, target) {
  const rel = path.relative(root, target)
  return rel === '' || (!rel.startsWith(`..${path.sep}`) && rel !== '..' && !path.isAbsolute(rel))
}

function resolveEpisodeFile(episodeDir, rel) {
  if (typeof rel !== 'string' || !rel || path.isAbsolute(rel)) {
    throw new Voice05OperationalError(`artifact path 必須是本集相對路徑：${String(rel)}`)
  }
  const episodeRoot = path.resolve(episodeDir)
  let rootStat
  try {
    rootStat = fs.lstatSync(episodeRoot)
  } catch {
    throw new Voice05OperationalError(`episode 目錄不存在：${episodeDir}`)
  }
  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
    throw new Voice05OperationalError(`episode root 不得是 symlink 且必須是目錄：${episodeDir}`)
  }
  const target = path.resolve(episodeRoot, rel)
  if (!pathInside(episodeRoot, target) || !fs.existsSync(target)) {
    throw new Voice05OperationalError(`artifact 不存在或逃出本集：${rel}`)
  }
  const pathSegments = path.relative(episodeRoot, target).split(path.sep)
  let cursor = episodeRoot
  for (const segment of pathSegments) {
    if (isArtifactDiscoveryReservedNamespace(segment)) {
      throw new Voice05OperationalError(`artifact path 禁止保留 namespace：${rel}`)
    }
    cursor = path.join(cursor, segment)
    const stat = fs.lstatSync(cursor)
    if (stat.isSymbolicLink()) {
      throw new Voice05OperationalError(`artifact path 不得含 symlink：${rel}`)
    }
  }
  const realRoot = fs.realpathSync(episodeRoot)
  const realTarget = fs.realpathSync(target)
  const targetStat = fs.statSync(realTarget)
  if (!pathInside(realRoot, realTarget) || !targetStat.isFile()) {
    throw new Voice05OperationalError(`artifact 經 symlink 逃出本集或不是檔案：${rel}`)
  }
  if (targetStat.nlink > 1) {
    throw new Voice05OperationalError(`artifact 不得是 hardlink：${rel}`)
  }
  return realTarget
}

function artifactKind(rel) {
  const base = path.basename(rel)
  // `*.raw.*` 是 ASR／校字 provenance，不是聽眾會看到的 final surface。
  // 若把 raw SRT 當成第二份公開字幕，handoff 會把「保留原始證據」誤判成 final SRT 不唯一。
  if (/\.raw\./iu.test(base)) return null
  if (base === 'draft.md') return 'draft'
  if (base === 'title-and-description.md') return 'title'
  if (base === 'caption.md') return 'caption'
  if (base.toLowerCase() === 'shorts.json') {
    if (base !== 'shorts.json') {
      throw new Voice05OperationalError(`shorts artifact basename 必須是 canonical lowercase shorts.json：${rel}`)
    }
    return 'shorts'
  }
  if (/逐字稿.*\.(?:md|txt)$/iu.test(base)) return 'transcript'
  if (/\.srt$/iu.test(base)) return 'srt'
  if (/\.html?$/iu.test(base)) return 'html'
  return null
}

function walkFiles(dir, root = dir) {
  const out = []
  let entries
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch (error) {
    const rel = path.relative(root, dir).split(path.sep).join('/') || '.'
    throw new Voice05OperationalError(`artifact discovery 無法讀取目錄：${rel}（${error?.code ?? 'unknown'}）`)
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    const rel = path.relative(root, full).split(path.sep).join('/')
    if (isArtifactDiscoveryReservedNamespace(entry.name)) {
      throw new Voice05OperationalError(`artifact discovery 禁止保留 namespace：${rel}`)
    }
    if (entry.name === 'reviews') continue
    if (entry.name.toLowerCase() === 'shorts.json' && entry.name !== 'shorts.json') {
      throw new Voice05OperationalError(`shorts artifact basename 必須是 canonical lowercase shorts.json：${rel}`)
    }
    let stat
    try {
      stat = fs.lstatSync(full)
    } catch (error) {
      throw new Voice05OperationalError(`artifact discovery 無法檢查路徑：${rel}（${error?.code ?? 'unknown'}）`)
    }
    if (stat.isSymbolicLink()) {
      throw new Voice05OperationalError(`artifact discovery 不得靜默忽略 symlink：${rel}`)
    }
    if (stat.isDirectory()) out.push(...walkFiles(full, root))
    else if (stat.isFile()) {
      if (stat.nlink > 1) {
        throw new Voice05OperationalError(`artifact discovery 不得接受 hardlink：${rel}`)
      }
      out.push(full)
    }
  }
  return out
}

export function discoverVoice05Artifacts(episodeDir, artifactRels = null) {
  let episodeStat
  try {
    episodeStat = fs.lstatSync(episodeDir)
  } catch {
    throw new Voice05OperationalError(`episode 目錄不存在：${episodeDir}`)
  }
  if (episodeStat.isSymbolicLink() || !episodeStat.isDirectory()) {
    throw new Voice05OperationalError(`episode root 不得是 symlink 且必須是目錄：${episodeDir}`)
  }
  let rels
  if (artifactRels === null) {
    rels = walkFiles(episodeDir)
      .map((file) => path.relative(episodeDir, file).split(path.sep).join('/'))
      .filter((rel) => artifactKind(rel))
  } else if (Array.isArray(artifactRels)) {
    rels = [...artifactRels]
  } else {
    throw new Voice05OperationalError('artifactRels 必須是陣列或 null')
  }
  rels.sort(compareText)
  if (new Set(rels).size !== rels.length) throw new Voice05OperationalError('artifactRels 不得重複')
  const artifacts = rels.map((rel) => {
    const kind = artifactKind(rel)
    if (!kind) throw new Voice05OperationalError(`不支援的 VOICE-05 artifact：${rel}`)
    return { rel, kind, file: resolveEpisodeFile(episodeDir, rel) }
  })
  if (!artifacts.length) throw new Voice05OperationalError('找不到可掃描的公開文字 artifact')
  const transcripts = artifacts.filter((item) => item.kind === 'transcript')
  const srts = artifacts.filter((item) => item.kind === 'srt')
  if (transcripts.length > 1) {
    const rank = (item) => {
      const base = path.basename(item.rel)
      if (/^ep\d+-逐字稿\.md$/iu.test(base)) return 0
      if (/\.md$/iu.test(base)) return 1
      return 2
    }
    const ordered = [...transcripts].sort((a, b) => rank(a) - rank(b) || compareText(a.rel, b.rel))
    if (rank(ordered[0]) === rank(ordered[1]) && rank(ordered[0]) !== 0) {
      throw new Voice05OperationalError(`canonical final transcript 不唯一：${transcripts.map((item) => item.rel).join('、')}`)
    }
    for (const item of transcripts) {
      if (item !== ordered[0]) item.kind = 'transcript_derived'
    }
  }
  if (srts.length > 1) {
    throw new Voice05OperationalError(`SRT 不唯一：${srts.map((item) => item.rel).join('、')}`)
  }
  return artifacts
}

function decodeHtmlEntities(text) {
  const named = new Map([
    ['amp', '&'],
    ['lt', '<'],
    ['gt', '>'],
    ['quot', '"'],
    ['apos', "'"],
    ['nbsp', ' '],
    ['shy', '\u00ad'],
    ['zerowidthspace', '\u200b'],
    ['zwnj', '\u200c'],
    ['zwj', '\u200d'],
    ['lrm', '\u200e'],
    ['rlm', '\u200f'],
    ['applyfunction', '\u2061'],
    ['af', '\u2061'],
    ['invisibletimes', '\u2062'],
    ['it', '\u2062'],
    ['invisiblecomma', '\u2063'],
    ['ic', '\u2063'],
    ['nobreak', '\u2060'],
    ['negativemediumspace', '\u200b'],
    ['negativethickspace', '\u200b'],
    ['negativethinspace', '\u200b'],
    ['negativeverythinspace', '\u200b'],
  ])
  return text
    .replace(/&#(x[0-9a-f]+|\d+);?/giu, (whole, token) => {
      const normalized = token.toLowerCase()
      const codePoint = normalized.startsWith('x')
        ? Number.parseInt(normalized.slice(1), 16)
        : Number.parseInt(normalized, 10)
      return String.fromCodePoint(codePoint)
    })
    .replace(/&([a-z]+);/giu, (whole, token) => named.get(token.toLowerCase()) ?? whole)
}

function stripMarkdownInline(text) {
  const visible = text
    .replace(/!\[([^\]]*)\]\([^)]*\)/gu, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/gu, '$1')
    .replace(/`{1,3}([^`]*)`{1,3}/gu, '$1')
    .replace(/^\s*(?:>|[-*+]\s+|\d+[.)]\s+)/gu, '')
    .replace(/[*_~]/gu, '')
    .replace(/<[^>]+>/gu, '')
  return decodeHtmlEntities(visible)
    .replace(/\s+/gu, ' ')
    .trim()
}

function paragraphUnits(lines) {
  const units = []
  let buffer = []
  let startLine = null
  const push = () => {
    const text = joinVisibleTextFragments(buffer.map((item) => item.text))
    if (text) {
      units.push({
        unit_id: `p${units.length + 1}`,
        order: units.length,
        text,
        line_start: startLine,
        line_end: buffer.length ? buffer[buffer.length - 1].line : startLine,
        cue_start: null,
        cue_end: null,
        start_ms: null,
        end_ms: null,
      })
    }
    buffer = []
    startLine = null
  }
  for (const item of lines) {
    if (!item.text) {
      push()
      continue
    }
    if (startLine === null) startLine = item.line
    buffer.push(item)
  }
  push()
  return units
}

function extractMarkdownUnits(raw, { audible }) {
  const source = raw.replace(/\r\n?/gu, '\n')
  const lines = source.split('\n')
  const kept = []
  let inFence = false
  let inComment = false
  let inFrontMatter = lines[0]?.trim() === '---'
  for (let index = 0; index < lines.length; index += 1) {
    let line = lines[index]
    const trimmed = line.trim()
    if (inFrontMatter) {
      if (index > 0 && trimmed === '---') inFrontMatter = false
      kept.push({ line: index + 1, text: '' })
      continue
    }
    if (/^\s*```/u.test(line)) {
      inFence = !inFence
      kept.push({ line: index + 1, text: '' })
      continue
    }
    if (inFence) {
      kept.push({ line: index + 1, text: '' })
      continue
    }
    if (inComment) {
      const close = line.indexOf('-->')
      if (close === -1) {
        kept.push({ line: index + 1, text: '' })
        continue
      }
      inComment = false
      line = line.slice(close + 3)
    }
    while (line.includes('<!--')) {
      const open = line.indexOf('<!--')
      const close = line.indexOf('-->', open + 4)
      if (close === -1) {
        line = line.slice(0, open)
        inComment = true
        break
      }
      line = `${line.slice(0, open)}${line.slice(close + 3)}`
    }
    const heading = line.match(/^\s*#{1,6}\s+(.*)$/u)
    if (heading) line = audible ? '' : heading[1]
    kept.push({ line: index + 1, text: stripMarkdownInline(line) })
  }
  return paragraphUnits(kept)
}

function extractPlainTextUnits(raw) {
  return paragraphUnits(
    raw.replace(/\r\n?/gu, '\n').split('\n').map((line, index) => ({
      line: index + 1,
      text: normalizeIdentityText(line),
    })),
  )
}

function extractPlainTextReviewUnits(raw) {
  const units = []
  for (const [index, line] of raw.replace(/\r\n?/gu, '\n').split('\n').entries()) {
    const text = normalizeIdentityText(line)
    if (!text) continue
    units.push({
      unit_id: `p${units.length + 1}`,
      order: units.length,
      text,
      line_start: index + 1,
      line_end: index + 1,
      cue_start: null,
      cue_end: null,
      start_ms: null,
      end_ms: null,
    })
  }
  return units
}

function extractHtmlUnits(raw) {
  const removeKeepingNewlines = (value) => value.replace(/[^\n]/gu, '')
  const visibleSource = raw.replace(/\r\n?/gu, '\n')
    .replace(/<!--[\s\S]*?-->/gu, removeKeepingNewlines)
    .replace(/<(script|style|template|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/giu, removeKeepingNewlines)
  const kept = []
  for (const [index, sourceLine] of visibleSource.split('\n').entries()) {
    const withBlockBoundaries = sourceLine.replace(
      /<\/?(?:p|div|section|article|header|footer|main|aside|h[1-6]|li|ul|ol|table|tr|td|th|br|hr)\b[^>]*>/giu,
      '\n\n',
    )
    for (const segment of withBlockBoundaries.split('\n')) {
      kept.push({
        line: index + 1,
        text: normalizeIdentityText(decodeHtmlEntities(segment.replace(/<[^>]+>/gu, ''))),
      })
    }
  }
  return paragraphUnits(kept)
}

function mergeReviewUnitsForScan(units) {
  if (!units.length) return []
  return [{
    unit_id: 'p1',
    order: 0,
    text: joinVisibleTextFragments(units.map((unit) => unit.text)),
    line_start: units[0].line_start,
    line_end: units.at(-1).line_end,
    cue_start: null,
    cue_end: null,
    start_ms: null,
    end_ms: null,
  }]
}

function extractShortsUnits(raw, rel) {
  let document
  try {
    document = JSON.parse(raw)
  } catch (error) {
    throw new Voice05OperationalError(`${rel} 不是合法 JSON：${error.message}`)
  }
  if (!isObject(document) || !Array.isArray(document.clips)) {
    throw new Voice05OperationalError(`${rel} 必須是含 clips 陣列的 object`)
  }
  const units = []
  const push = (unitId, value) => {
    if (typeof value !== 'string') return
    const text = normalizeIdentityText(value)
    if (!text) return
    units.push({
      unit_id: unitId,
      order: units.length,
      text,
      line_start: null,
      line_end: null,
      cue_start: null,
      cue_end: null,
      start_ms: null,
      end_ms: null,
    })
  }
  const pushNestedPublicStrings = (unitId, value) => {
    if (typeof value === 'string') {
      push(unitId, value)
      return
    }
    if (Array.isArray(value)) {
      for (const [index, item] of value.entries()) {
        pushNestedPublicStrings(`${unitId}.${index + 1}`, item)
      }
      return
    }
    if (!isObject(value)) return
    for (const key of Object.keys(value).sort(compareText)) {
      if (key.startsWith('_') || key === 'cuts') continue
      pushNestedPublicStrings(`${unitId}.${key}`, value[key])
    }
  }
  for (const key of Object.keys(document).sort(compareText)) {
    if (['episode', '_source', 'clips'].includes(key) || key.startsWith('_')) continue
    pushNestedPublicStrings(`document.${key}`, document[key])
  }
  const knownClipFields = new Set([
    'n',
    'title',
    'type',
    'from_cue',
    'to_cue',
    'hook_cue',
    'cuts',
    'evidence',
    'final_seconds',
    'opening_card',
    'outro_card',
    'card',
  ])
  for (const [clipIndex, clip] of document.clips.entries()) {
    if (!isObject(clip)) {
      throw new Voice05OperationalError(`${rel}.clips[${clipIndex}] 必須是 object`)
    }
    const prefix = `clip${clipIndex + 1}`
    for (const field of ['title', 'type', 'opening_card', 'outro_card', 'card']) {
      push(`${prefix}.${field}`, clip[field])
    }
    for (const field of ['n', 'from_cue', 'to_cue', 'hook_cue', 'final_seconds']) {
      if (typeof clip[field] === 'string') push(`${prefix}.${field}`, clip[field])
    }
    if (clip.evidence !== undefined && !Array.isArray(clip.evidence)) {
      throw new Voice05OperationalError(`${rel}.clips[${clipIndex}].evidence 必須是陣列`)
    }
    for (const [evidenceIndex, evidence] of (clip.evidence ?? []).entries()) {
      pushNestedPublicStrings(`${prefix}.evidence${evidenceIndex + 1}`, evidence)
    }
    for (const key of Object.keys(clip).sort(compareText)) {
      if (knownClipFields.has(key) || key.startsWith('_')) continue
      pushNestedPublicStrings(`${prefix}.${key}`, clip[key])
    }
  }
  return units
}

function parseSrtTime(value) {
  const match = value.match(/^(\d{2}):(\d{2}):(\d{2})[,.](\d{3})$/u)
  if (!match) return null
  return (((Number(match[1]) * 60 + Number(match[2])) * 60 + Number(match[3])) * 1000) + Number(match[4])
}

function extractSrtUnits(raw, rel) {
  const source = raw.replace(/^\uFEFF/u, '').replace(/\r\n?/gu, '\n').trim()
  if (!source) return []
  const cues = []
  for (const [blockIndex, block] of source.split(/\n{2,}/u).entries()) {
    const lines = block.split('\n')
    let cursor = /^\d+$/u.test(lines[0]?.trim() ?? '') ? 1 : 0
    const time = lines[cursor]?.match(/^(\d{2}:\d{2}:\d{2}[,.]\d{3})\s*-->\s*(\d{2}:\d{2}:\d{2}[,.]\d{3})/u)
    if (!time) throw new Voice05OperationalError(`${rel} 第 ${blockIndex + 1} cue 缺合法 timestamp`)
    const startMs = parseSrtTime(time[1])
    const endMs = parseSrtTime(time[2])
    if (startMs === null || endMs === null || endMs < startMs) {
      throw new Voice05OperationalError(`${rel} 第 ${blockIndex + 1} cue timestamp 無效`)
    }
    cursor += 1
    const text = joinVisibleTextFragments(lines.slice(cursor).map((line) =>
      decodeHtmlEntities(line.replace(/<[^>]+>/gu, ''))))
    if (text) cues.push({ number: blockIndex + 1, startMs, endMs, text })
  }
  if (!cues.length) throw new Voice05OperationalError(`${rel} 沒有可解析 cue`)

  let stream = ''
  const spans = []
  for (const cue of cues) {
    if (stream) stream += visibleTextSeparator(stream, cue.text)
    const start = stream.length
    stream += cue.text
    spans.push({ ...cue, start, end: stream.length })
  }
  const sentenceRanges = []
  let start = 0
  for (const match of stream.matchAll(/[。！？!?]+/gu)) {
    sentenceRanges.push([start, match.index + match[0].length])
    start = match.index + match[0].length
  }
  if (start < stream.length) sentenceRanges.push([start, stream.length])
  return sentenceRanges.flatMap(([rawStart, rawEnd], index) => {
    const rawText = stream.slice(rawStart, rawEnd)
    const leftTrim = rawText.length - rawText.trimStart().length
    const text = normalizeIdentityText(rawText)
    if (!text) return []
    const startAt = rawStart + leftTrim
    const endAt = rawEnd
    const touched = spans.filter((span) => span.end > startAt && span.start < endAt)
    return [{
      unit_id: `u${index + 1}`,
      order: index,
      text,
      line_start: null,
      line_end: null,
      cue_start: touched[0]?.number ?? null,
      cue_end: touched.at(-1)?.number ?? null,
      start_ms: touched[0]?.startMs ?? null,
      end_ms: touched.at(-1)?.endMs ?? null,
    }]
  })
}

function extractArtifactUnits(artifact) {
  const raw = fs.readFileSync(artifact.file, 'utf8')
  if (artifact.kind === 'html') return mergeReviewUnitsForScan(extractHtmlUnits(raw))
  if (artifact.kind === 'shorts') return extractShortsUnits(raw, artifact.rel)
  if (artifact.kind === 'srt') return extractSrtUnits(raw, artifact.rel)
  if (artifact.kind.startsWith('transcript') && /\.txt$/iu.test(artifact.rel)) return extractPlainTextUnits(raw)
  return extractMarkdownUnits(raw, { audible: artifact.kind === 'draft' || artifact.kind.startsWith('transcript') })
}

function contextQuote(text, start, end) {
  const leftBoundary = Math.max(
    text.lastIndexOf('。', start - 1),
    text.lastIndexOf('！', start - 1),
    text.lastIndexOf('？', start - 1),
    text.lastIndexOf('!', start - 1),
    text.lastIndexOf('?', start - 1),
  )
  const nextPunctuation = [...text.slice(end).matchAll(/[。！？!?]/gu)][0]
  const sentenceEnd = nextPunctuation ? end + nextPunctuation.index + nextPunctuation[0].length : text.length
  const from = Math.max(leftBoundary + 1, start - 80)
  const to = Math.min(sentenceEnd, end + 120)
  return normalizeIdentityText(text.slice(from, to))
}

function scanUnit(unit) {
  const matches = []
  for (const rule of CANDIDATE_RULES) {
    for (const match of unit.text.matchAll(rule.pattern())) {
      matches.push({
        start: match.index,
        end: match.index + match[0].length,
        hit: match[0],
        rule,
      })
    }
  }
  matches.sort((a, b) => a.start - b.start || b.end - a.end || compareText(a.rule.id, b.rule.id))
  const groups = []
  for (const match of matches) {
    const previous = groups.at(-1)
    if (previous && previous.domain === match.rule.domain && match.start < previous.end) {
      previous.start = Math.min(previous.start, match.start)
      previous.end = Math.max(previous.end, match.end)
      previous.matches.push(match)
    } else {
      groups.push({
        domain: match.rule.domain,
        start: match.start,
        end: match.end,
        matches: [match],
      })
    }
  }
  return groups.map((group) => {
    const families = new Set(group.matches.map((match) => match.rule.family))
    const family = families.has('no_directive_b')
      ? 'no_directive_b'
      : families.has('no_directive_c')
        ? 'no_directive_c'
        : 'contrast_thesis'
    return {
      family,
      pattern_ids: [...new Set(group.matches.map((match) => match.rule.id))].sort(compareText),
      match_text: normalizeIdentityText(unit.text.slice(group.start, group.end)),
      quote: contextQuote(unit.text, group.start, group.end),
      at: group.start,
    }
  })
}

function sourceAnchor(artifact, unit, candidate, occurrence) {
  return {
    rel: artifact.rel,
    kind: artifact.kind,
    unit_id: unit.unit_id,
    quote: candidate.quote,
    occurrence,
    line_start: unit.line_start,
    line_end: unit.line_end,
    cue_start: unit.cue_start,
    cue_end: unit.cue_end,
    start_ms: unit.start_ms,
    end_ms: unit.end_ms,
  }
}

function sourceReviewLocations(surface, source) {
  if (surface.reviewUnits === surface.units) {
    return [{
      rel: source.artifact.rel,
      unit_id: source.unit.unit_id,
      order: source.unit.order,
    }]
  }
  const reviewUnits = surface.reviewUnits.filter((unit) =>
    Number.isInteger(source.unit.line_start) &&
    Number.isInteger(source.unit.line_end) &&
    unit.line_start >= source.unit.line_start &&
    unit.line_end <= source.unit.line_end)
  let stream = ''
  const spans = []
  for (const unit of reviewUnits) {
    if (stream) stream += visibleTextSeparator(stream, unit.text)
    const start = stream.length
    stream += unit.text
    spans.push({ unit, start, end: stream.length })
  }
  if (stream !== source.unit.text) {
    throw new Voice05OperationalError(`candidate review provenance 無法對齊：${source.artifact.rel}#${source.unit.unit_id}`)
  }
  const start = source.at
  const end = start + source.match_text.length
  const locations = spans
    .filter((span) => span.end > start && span.start < end)
    .map(({ unit }) => ({
      rel: source.artifact.rel,
      unit_id: unit.unit_id,
      order: unit.order,
    }))
  if (!locations.length) {
    throw new Voice05OperationalError(`candidate review provenance 為空：${source.artifact.rel}#${source.unit.unit_id}`)
  }
  return locations
}

function candidateId({ family, logicalSurface, matchText, occurrence }) {
  const payload = [
    VOICE_05_SCANNER_VERSION,
    family,
    logicalSurface,
    normalizeIdentityText(matchText),
    String(occurrence),
  ].join('\0')
  return `VOICE05-${sha256Text(payload).slice(0, 24)}`
}

function buildScan({ episodeDir, artifactRels = null }) {
  const artifacts = discoverVoice05Artifacts(episodeDir, artifactRels)
  const surfaces = []
  const rawCandidates = []
  for (const artifact of artifacts) {
    const units = extractArtifactUnits(artifact)
    const reviewUnits = artifact.kind.startsWith('transcript') && /\.txt$/iu.test(artifact.rel)
      ? extractPlainTextReviewUnits(fs.readFileSync(artifact.file, 'utf8'))
      : artifact.kind === 'html'
        ? extractHtmlUnits(fs.readFileSync(artifact.file, 'utf8'))
        : units
    const artifactCandidates = []
    const occurrenceCounts = new Map()
    for (const unit of units) {
      for (const candidate of scanUnit(unit)) {
        const key = `${candidate.family}\0${normalizeIdentityText(candidate.match_text)}`
        const occurrence = (occurrenceCounts.get(key) ?? 0) + 1
        occurrenceCounts.set(key, occurrence)
        artifactCandidates.push({
          ...candidate,
          occurrence,
          artifact,
          unit,
        })
      }
    }
    surfaces.push({ artifact, units, reviewUnits })
    rawCandidates.push(...artifactCandidates)
  }

  // Final transcript and SRT are two representations of the same audio. Pair only exact
  // normalized utterances at the same within-representation occurrence; divergent ASR stays visible.
  const finalGroups = new Map()
  const retained = []
  for (const candidate of rawCandidates) {
    if (!['transcript', 'transcript_derived', 'srt'].includes(candidate.artifact.kind)) {
      retained.push({ ...candidate, logicalSurface: candidate.artifact.rel })
      continue
    }
    const key = [
      candidate.family,
      normalizeIdentityText(candidate.match_text),
      normalizeIdentityText(candidate.quote),
      String(candidate.occurrence),
    ].join('\0')
    const group = finalGroups.get(key) ?? []
    group.push(candidate)
    finalGroups.set(key, group)
  }
  for (const [key, group] of finalGroups) {
    retained.push({
      ...group.find((item) => item.artifact.kind === 'transcript') ??
        group.find((item) => item.artifact.kind === 'transcript_derived') ??
        group[0],
      logicalSurface: `final-audio:${sha256Text(key).slice(0, 16)}`,
      mergedSources: group,
    })
  }

  retained.sort((a, b) =>
    compareText(a.logicalSurface, b.logicalSurface) ||
    a.unit.order - b.unit.order ||
    a.at - b.at ||
    compareText(a.family, b.family),
  )
  const identityCounts = new Map()
  const candidateLocationsById = new Map()
  const candidates = retained.map((candidate) => {
    const identityKey = [
      candidate.logicalSurface,
      candidate.family,
      normalizeIdentityText(candidate.match_text),
    ].join('\0')
    const identityOccurrence = (identityCounts.get(identityKey) ?? 0) + 1
    identityCounts.set(identityKey, identityOccurrence)
    const sources = candidate.mergedSources ?? [candidate]
    const anchors = sources.map((source) =>
      sourceAnchor(source.artifact, source.unit, source, source.occurrence),
    ).sort((a, b) => compareText(a.rel, b.rel) || compareText(a.unit_id, b.unit_id))
    const candidate_id = candidateId({
        family: candidate.family,
        logicalSurface: candidate.logicalSurface,
        matchText: candidate.match_text,
        occurrence: identityOccurrence,
      })
    const locations = sources.flatMap((source) => {
      const surface = surfaces.find((entry) => entry.artifact.rel === source.artifact.rel)
      if (!surface) {
        throw new Voice05OperationalError(`candidate source 找不到 current surface：${source.artifact.rel}`)
      }
      return sourceReviewLocations(surface, source)
    })
    candidateLocationsById.set(candidate_id, [...new Map(
      locations.map((location) => [`${location.rel}\0${location.unit_id}`, location]),
    ).values()])
    return {
      candidate_id,
      family: candidate.family,
      pattern_ids: [...new Set(sources.flatMap((source) => source.pattern_ids))].sort(compareText),
      match_text: candidate.match_text,
      quote: candidate.quote,
      source_anchors: anchors,
    }
  })
  if (new Set(candidates.map((candidate) => candidate.candidate_id)).size !== candidates.length) {
    throw new Voice05OperationalError('candidate_id 發生碰撞')
  }

  const artifactManifest = surfaces.map(({ artifact, units }) => ({
    rel: artifact.rel,
    kind: artifact.kind,
    sha256: sha256File(artifact.file),
    bytes: fs.statSync(artifact.file).size,
    visible_sha256: sha256Text(canonicalJson(units.map((unit) => unit.text))),
  }))
  const artifactManifestSha256 = sha256Text(canonicalJson(artifactManifest))
  const candidateSetSha256 = sha256Text(canonicalJson(candidates))
  const episodeName = path.basename(path.resolve(episodeDir))
  const episodeMatch = episodeName.match(/^ep(\d+)$/iu)
  const manifest = {
    schema_version: VOICE_05_CANDIDATE_SCHEMA,
    scanner_version: VOICE_05_SCANNER_VERSION,
    episode: episodeMatch ? `EP${Number(episodeMatch[1])}` : episodeName,
    artifact_manifest_sha256: artifactManifestSha256,
    candidate_set_sha256: candidateSetSha256,
    artifacts: artifactManifest,
    candidates,
  }
  return { manifest, surfaces, candidateLocationsById }
}

export function scanVoice05Candidates(options) {
  return buildScan(options).manifest
}

export function writeVoice05CandidateManifest({
  episodeDir,
  manifest = null,
  targetRel = 'voice05-candidates.json',
  artifactRels = null,
}) {
  const current = manifest ?? scanVoice05Candidates({ episodeDir, artifactRels })
  const episodeRoot = path.resolve(episodeDir)
  const target = path.resolve(episodeRoot, targetRel)
  if (!pathInside(episodeRoot, target) || target === episodeRoot) {
    throw new Voice05OperationalError(`candidate manifest 寫入路徑逃出本集：${targetRel}`)
  }
  let episodeStat
  try {
    episodeStat = fs.lstatSync(episodeRoot)
  } catch {
    throw new Voice05OperationalError(`episode 目錄不存在：${episodeDir}`)
  }
  if (episodeStat.isSymbolicLink() || !episodeStat.isDirectory()) {
    throw new Voice05OperationalError(`episode root 不得是 symlink 且必須是目錄：${episodeDir}`)
  }
  const realEpisodeRoot = fs.realpathSync(episodeRoot)
  const targetParent = path.dirname(target)
  if (!fs.existsSync(targetParent) || !fs.statSync(targetParent).isDirectory()) {
    throw new Voice05OperationalError(`candidate manifest parent 不存在：${targetRel}`)
  }
  let parentCursor = episodeRoot
  for (const segment of path.relative(episodeRoot, targetParent).split(path.sep).filter(Boolean)) {
    parentCursor = path.join(parentCursor, segment)
    if (fs.lstatSync(parentCursor).isSymbolicLink()) {
      throw new Voice05OperationalError(`candidate manifest parent 不得含 symlink：${targetRel}`)
    }
  }
  const realTargetParent = fs.realpathSync(targetParent)
  const safeTarget = path.join(realTargetParent, path.basename(target))
  if (!pathInside(realEpisodeRoot, safeTarget) || safeTarget === realEpisodeRoot) {
    throw new Voice05OperationalError(`candidate manifest parent 經 symlink 逃出本集：${targetRel}`)
  }
  let existing = null
  try {
    existing = fs.lstatSync(safeTarget)
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  if (existing?.isSymbolicLink()) {
    throw new Voice05OperationalError(`candidate manifest target 不得是 symlink：${targetRel}`)
  }
  if (existing && !existing.isFile()) {
    throw new Voice05OperationalError(`candidate manifest target 必須是一般檔案：${targetRel}`)
  }
  if (existing && existing.nlink > 1) {
    throw new Voice05OperationalError(`candidate manifest target 不得是 hardlink：${targetRel}`)
  }

  const tempDir = fs.mkdtempSync(path.join(realTargetParent, '.voice05-write-'))
  const tempFile = path.join(tempDir, 'manifest.json')
  try {
    fs.writeFileSync(tempFile, `${JSON.stringify(current, null, 2)}\n`, { flag: 'wx', mode: 0o600 })
    fs.renameSync(tempFile, safeTarget)
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true })
  }
  return target
}

export function voice05ReviewSubjectSha256(manifest) {
  return sha256Text(canonicalJson({
    schema: 'voice05-review-subject/v1',
    episode: manifest.episode,
    artifact_manifest_sha256: manifest.artifact_manifest_sha256,
    candidate_set_sha256: manifest.candidate_set_sha256,
  }))
}

function exactKeys(value, expected, label, errors) {
  if (!isObject(value)) {
    errors.push(`${label} 必須是 object`)
    return false
  }
  const actual = Object.keys(value).sort(compareText)
  const wanted = [...expected].sort(compareText)
  if (canonicalJson(actual) !== canonicalJson(wanted)) {
    errors.push(`${label} 欄位必須精確等於 ${wanted.join('/')}`)
    return false
  }
  return true
}

function reviewPayload(review) {
  return {
    schema_version: review.schema_version,
    reviewer: review.reviewer,
    review_subject_sha256: review.review_subject_sha256,
    candidate_set_sha256: review.candidate_set_sha256,
    judgments: review.judgments,
  }
}

export function voice05ReviewPayloadSha256(review) {
  return sha256Text(canonicalJson(reviewPayload(review)))
}

function textLocationGroups(units, quote) {
  const normalizedQuote = normalizeIdentityText(quote)
  if (!normalizedQuote) return []
  let stream = ''
  const spans = []
  for (const unit of units) {
    if (stream) stream += visibleTextSeparator(stream, unit.text)
    const start = stream.length
    stream += unit.text
    spans.push({ unit, start, end: stream.length })
  }
  const groups = []
  let from = 0
  while (from <= stream.length) {
    const at = stream.indexOf(normalizedQuote, from)
    if (at === -1) break
    const end = at + normalizedQuote.length
    groups.push(spans
      .filter((span) => span.end > at && span.start < end)
      .map(({ unit }) => ({
        rel: null,
        unit_id: unit.unit_id,
        order: unit.order,
        at,
      })))
    from = at + Math.max(1, normalizedQuote.length)
  }
  return groups.filter((group) => group.length)
}

function quoteLocations(surfaces, rel, quote) {
  const surface = surfaces.find((entry) => entry.artifact.rel === rel)
  if (!surface) return []
  return textLocationGroups(surface.reviewUnits ?? surface.units, quote)
    .filter((group) => group.length === 1)
    .map(([location]) => ({ ...location, rel }))
}

function validateAnchor(anchor, { label, surfaces, errors }) {
  if (!exactKeys(anchor, ['role', 'rel', 'quote', 'occurrence'], label, errors)) return null
  if (typeof anchor.role !== 'string' || !anchor.role.trim() || !textReady(anchor.rel) || !textReady(anchor.quote)) {
    errors.push(`${label} role/rel/quote 未完成`)
    return null
  }
  if (!Number.isInteger(anchor.occurrence) || anchor.occurrence < 1) {
    errors.push(`${label}.occurrence 必須是正整數`)
    return null
  }
  const locations = quoteLocations(surfaces, anchor.rel, anchor.quote)
  const selected = locations[anchor.occurrence - 1]
  if (!selected) errors.push(`${label}.quote 在 current ${anchor.rel} 的 occurrence ${anchor.occurrence} 找不到`)
  return selected ?? null
}

function validateJudgment(judgment, candidate, context) {
  const { label, surfaces, candidateLocations, errors } = context
  if (!exactKeys(
    judgment,
    ['candidate_id', 'quote', 'disposition', 'decision', 'function', 'reason', 'contrast', 'structural_anchors'],
    label,
    errors,
  )) return
  if (judgment.candidate_id !== candidate.candidate_id) errors.push(`${label}.candidate_id 不符`)
  if (judgment.quote !== candidate.quote) errors.push(`${label}.quote 與 current candidate 不符`)
  if (!textReady(judgment.reason, 12)) errors.push(`${label}.reason 至少 12 字且不得含 placeholder`)
  if (!['retain', 'rewrite'].includes(judgment.decision)) errors.push(`${label}.decision 只允許 retain/rewrite`)
  if (judgment.function !== null && !REVIEW_FUNCTIONS.has(judgment.function)) {
    errors.push(`${label}.function 未知：${String(judgment.function)}`)
  }

  const allowedDispositions = candidate.family === 'contrast_thesis'
    ? CONTRAST_DISPOSITIONS
    : DIRECTIVE_DISPOSITIONS
  if (!allowedDispositions.has(judgment.disposition)) {
    errors.push(`${label}.disposition 不適用 ${candidate.family}：${String(judgment.disposition)}`)
  }
  const expectedDecision = REWRITE_DISPOSITIONS.has(judgment.disposition) ? 'rewrite' : 'retain'
  if (allowedDispositions.has(judgment.disposition) && judgment.decision !== expectedDecision) {
    errors.push(`${label}.${judgment.disposition} 必須 decision=${expectedDecision}`)
  }
  if (judgment.decision === 'retain' && judgment.function === 'filler') {
    errors.push(`${label} retain 不得把 function 填 filler`)
  }
  if (judgment.decision === 'rewrite') {
    errors.push(`${label} 仍需 rewrite；current artifact 不得 handoff`)
  }

  const candidateUnits = new Set(
    candidateLocations.map((location) => `${location.rel}\0${location.unit_id}`),
  )

  if (judgment.disposition === 'supported_contrast_thesis') {
    if (judgment.function !== 'new_judgment') {
      errors.push(`${label}.supported_contrast_thesis 必須 function=new_judgment`)
    }
    if (!exactKeys(judgment.contrast, ['x_anchor', 'y_anchor', 'relation'], `${label}.contrast`, errors)) {
      // exactKeys 已報錯
    } else {
      if (judgment.contrast.x_anchor?.role !== 'contrast_x') {
        errors.push(`${label}.contrast.x_anchor.role 必須是 contrast_x`)
      }
      if (judgment.contrast.y_anchor?.role !== 'contrast_y') {
        errors.push(`${label}.contrast.y_anchor.role 必須是 contrast_y`)
      }
      const xLocation = validateAnchor(judgment.contrast.x_anchor, {
        label: `${label}.contrast.x_anchor`,
        surfaces,
        errors,
      })
      const yLocation = validateAnchor(judgment.contrast.y_anchor, {
        label: `${label}.contrast.y_anchor`,
        surfaces,
        errors,
      })
      if (xLocation && yLocation &&
        xLocation.rel === yLocation.rel &&
        xLocation.unit_id === yLocation.unit_id &&
        xLocation.at === yLocation.at) {
        errors.push(`${label}.contrast X/Y 必須解析到不同 current location`)
      }
      if (![xLocation, yLocation].some((location) =>
        location && candidateUnits.has(`${location.rel}\0${location.unit_id}`))) {
        errors.push(`${label}.contrast X/Y 至少一側必須落在 candidate current unit`)
      }
      if (!textReady(judgment.contrast.relation, 12)) errors.push(`${label}.contrast.relation 未具體說明 X/Y 關係`)
    }
  } else if (judgment.contrast !== null) {
    errors.push(`${label}.contrast 只有 supported_contrast_thesis 可填，其餘必須 null`)
  }

  if (!Array.isArray(judgment.structural_anchors)) {
    errors.push(`${label}.structural_anchors 必須是陣列`)
    return
  }
  const located = []
  for (const [index, anchor] of judgment.structural_anchors.entries()) {
    located.push({
      anchor,
      location: validateAnchor(anchor, {
        label: `${label}.structural_anchors[${index}]`,
        surfaces,
        errors,
      }),
    })
  }
  const requiredRoles = STRUCTURAL_FUNCTION_ROLES.get(judgment.function) ?? []
  for (const role of requiredRoles) {
    if (!located.some((entry) => entry.anchor?.role === role && entry.location)) {
      errors.push(`${label}.${judgment.function} 缺 ${role} current anchor`)
    }
  }
  if (judgment.disposition === 'quoted_label_or_recap' && !STRUCTURAL_FUNCTION_ROLES.has(judgment.function)) {
    errors.push(`${label}.quoted_label_or_recap 必須選可錨定的結構 function`)
  }
  if (judgment.disposition === 'third_party_quotation' && !located.some((entry) => entry.anchor?.role === 'quote_source')) {
    errors.push(`${label}.third_party_quotation 缺 quote_source anchor`)
  }
  if (judgment.disposition === 'editorial_rule' && !located.some((entry) => entry.anchor?.role === 'editorial_context')) {
    errors.push(`${label}.editorial_rule 缺 editorial_context current anchor`)
  }
  if (judgment.disposition === 'first_person_self_strategy') {
    const selfStrategyEvidence = located.filter((entry) =>
      entry.anchor?.role === 'self_strategy_context' && entry.location,
    )
    if (!selfStrategyEvidence.length) {
      errors.push(`${label}.first_person_self_strategy 缺 self_strategy_context current anchor`)
    } else if (!selfStrategyEvidence.some((entry) => FIRST_PERSON_STRATEGY_MARKER.test(entry.anchor.quote))) {
      errors.push(`${label}.self_strategy_context 缺可檢查的第一人稱策略 marker`)
    }
  }
  if (judgment.disposition === 'asr_garble') {
    const srtEvidence = candidate.source_anchors.some((anchor) =>
      anchor.kind === 'srt' &&
      Number.isInteger(anchor.cue_start) &&
      Number.isInteger(anchor.cue_end) &&
      Number.isInteger(anchor.start_ms) &&
      Number.isInteger(anchor.end_ms),
    )
    if (!srtEvidence) errors.push(`${label}.asr_garble 必須有 current SRT cue/timestamp binding`)
  }

  for (const role of requiredRoles) {
    const entries = located.filter((entry) => entry.anchor?.role === role && entry.location)
    if (entries.some((entry) => candidateUnits.has(`${entry.location.rel}\0${entry.location.unit_id}`))) {
      errors.push(`${label}.${role} 必須是 candidate 以外的跨行／跨 unit anchor`)
    }
  }
  for (const role of ['editorial_context', 'quote_source', 'self_strategy_context']) {
    const entries = located.filter((entry) => entry.anchor?.role === role && entry.location)
    if (entries.some((entry) => candidateUnits.has(`${entry.location.rel}\0${entry.location.unit_id}`))) {
      errors.push(`${label}.${role} 必須是 candidate 以外的跨行／跨 unit anchor`)
    }
  }
  if (judgment.function === 'transition') {
    const from = located.find((entry) => entry.anchor?.role === 'transition_from')?.location
    const to = located.find((entry) => entry.anchor?.role === 'transition_to')?.location
    const hasLocalPair = from && to && candidateLocations.some((candidateLocation) =>
      from.rel === candidateLocation.rel &&
      to.rel === candidateLocation.rel &&
      candidateLocation.order - from.order >= 1 &&
      candidateLocation.order - from.order <= 2 &&
      to.order - candidateLocation.order >= 1 &&
      to.order - candidateLocation.order <= 2)
    if (!hasLocalPair) {
      errors.push(`${label}.transition anchors 必須在 candidate 同 surface 前後各距 1–2 units`)
    }
  }
}

export function validateVoice05Handoff({
  episodeDir,
  manifest,
  reviewerReceipts,
  expectedReviewSubjectSha256 = null,
  requiredReviewerCount = 2,
}) {
  const errors = []
  if (!Number.isInteger(requiredReviewerCount) || requiredReviewerCount < 2) {
    return { ok: false, errors: ['requiredReviewerCount 必須是至少 2 的整數'] }
  }
  if (!isObject(manifest) || !Array.isArray(manifest.artifacts)) {
    return { ok: false, errors: ['candidate manifest 格式錯誤'] }
  }
  let current
  let surfaces = []
  let candidateLocationsById = new Map()
  try {
    // Never let the submitted manifest define its own universe. A forged manifest could omit a
    // newly added card/report and make both the scanner and validator agree on the same blind spot.
    const scan = buildScan({ episodeDir })
    current = scan.manifest
    surfaces = scan.surfaces
    candidateLocationsById = scan.candidateLocationsById
  } catch (error) {
    return { ok: false, errors: [`current scan 失敗：${error.message}`] }
  }
  if (canonicalJson(manifest) !== canonicalJson(current)) {
    errors.push('candidate manifest 與 current artifacts／scanner 結果不一致')
  }
  const subject = expectedReviewSubjectSha256 ?? voice05ReviewSubjectSha256(current)
  if (!Array.isArray(reviewerReceipts) || reviewerReceipts.length < requiredReviewerCount) {
    errors.push(`reviewer receipts 至少 ${requiredReviewerCount} 份`)
    return { ok: false, errors, currentManifest: current }
  }

  const parsed = []
  for (const [index, review] of reviewerReceipts.entries()) {
    const label = `reviewerReceipts[${index}]`
    if (!exactKeys(
      review,
      ['schema_version', 'reviewer', 'review_subject_sha256', 'candidate_set_sha256', 'peer_initial_reviews', 'judgments'],
      label,
      errors,
    )) continue
    if (review.schema_version !== VOICE_05_REVIEW_SCHEMA) errors.push(`${label}.schema_version 錯誤`)
    if (!exactKeys(review.reviewer, ['name', 'model'], `${label}.reviewer`, errors)) continue
    if (!textReady(review.reviewer.name) || !textReady(review.reviewer.model)) {
      errors.push(`${label}.reviewer name/model 未完成`)
    }
    if (review.review_subject_sha256 !== subject || !HASH.test(String(review.review_subject_sha256))) {
      errors.push(`${label}.review_subject_sha256 與 current 不一致`)
    }
    if (review.candidate_set_sha256 !== current.candidate_set_sha256) {
      errors.push(`${label}.candidate_set_sha256 與 current 不一致`)
    }
    if (!Array.isArray(review.judgments)) {
      errors.push(`${label}.judgments 必須是陣列`)
      continue
    }
    const ids = review.judgments.map((judgment) => judgment?.candidate_id)
    const expectedIds = current.candidates.map((candidate) => candidate.candidate_id)
    if (new Set(ids).size !== ids.length) errors.push(`${label}.judgments candidate_id 不得重複`)
    if (canonicalJson([...ids].sort(compareText)) !== canonicalJson([...expectedIds].sort(compareText))) {
      errors.push(`${label}.judgments 必須各自精確覆蓋 current candidate set`)
    }
    for (const [judgmentIndex, judgment] of review.judgments.entries()) {
      const candidate = current.candidates.find((item) => item.candidate_id === judgment?.candidate_id)
      if (!candidate) continue
      validateJudgment(judgment, candidate, {
        label: `${label}.judgments[${judgmentIndex}]`,
        surfaces,
        candidateLocations: candidateLocationsById.get(candidate.candidate_id) ?? [],
        errors,
      })
    }
    const reasonOwners = new Map()
    for (const judgment of review.judgments) {
      const normalizedReason = normalizeReasonForCopyCheck(
        judgment?.reason,
        [review.reviewer.name],
      )
      if (reasonOwners.has(normalizedReason) &&
        reasonOwners.get(normalizedReason) !== judgment?.candidate_id) {
        errors.push(`${label}.judgments 不得跨 candidate 重用去 reviewer 名後相同的 reason（anti-copy canary）`)
        break
      }
      reasonOwners.set(normalizedReason, judgment?.candidate_id)
    }
    parsed.push({ review, label, payloadSha256: voice05ReviewPayloadSha256(review) })
  }

  const names = parsed.map((entry) => normalizeReviewerIdentity(entry.review.reviewer.name))
  const modelFamilies = parsed.map((entry) => {
    const family = modelFamily(entry.review.reviewer.model)
    if (!family) {
      errors.push(`${entry.label}.reviewer.model 必須 anchored 且只能解析到一個 known provider family`)
    }
    return family
  })
  if (new Set(names).size !== names.length) errors.push('reviewers 必須是不同人，不得 solo 重複簽名')
  const resolvedModelFamilies = modelFamilies.filter(Boolean)
  if (new Set(resolvedModelFamilies).size !== resolvedModelFamilies.length) {
    errors.push('reviewers 必須是不同 model family（known provider 會正規化）')
  }

  const allReviewerNames = parsed.map((entry) => entry.review.reviewer.name)
  for (const candidate of current.candidates) {
    const normalizedReasons = parsed.flatMap((entry) => {
      const judgment = entry.review.judgments.find((item) => item.candidate_id === candidate.candidate_id)
      return judgment
        ? [normalizeReasonForCopyCheck(judgment.reason, allReviewerNames)]
        : []
    })
    if (normalizedReasons.length >= 2 && new Set(normalizedReasons).size !== normalizedReasons.length) {
      errors.push(`${candidate.candidate_id} reviewers 不得提交去所有 reviewer 名後完全相同的 reason（anti-copy canary）`)
    }
  }

  for (const entry of parsed) {
    if (!Array.isArray(entry.review.peer_initial_reviews)) {
      errors.push(`${entry.label}.peer_initial_reviews 必須是陣列`)
      continue
    }
    const expectedPeers = parsed
      .filter((peer) => peer !== entry)
      .map((peer) => ({ name: peer.review.reviewer.name, sha256: peer.payloadSha256 }))
      .sort((a, b) => compareText(a.name, b.name))
    for (const [peerIndex, peer] of entry.review.peer_initial_reviews.entries()) {
      exactKeys(peer, ['name', 'sha256'], `${entry.label}.peer_initial_reviews[${peerIndex}]`, errors)
    }
    const actualPeers = [...entry.review.peer_initial_reviews].sort((a, b) => compareText(a.name, b.name))
    if (canonicalJson(actualPeers) !== canonicalJson(expectedPeers)) {
      errors.push(`${entry.label}.peer_initial_reviews 必須精確引用其他 reviewer frozen payload SHA`)
    }
  }

  if (parsed.length >= 2) {
    for (const candidate of current.candidates) {
      const verdicts = parsed.map((entry) => {
        const judgment = entry.review.judgments.find((item) => item.candidate_id === candidate.candidate_id)
        return judgment ? [judgment.disposition, judgment.decision, judgment.function] : null
      })
      if (verdicts.some((verdict) => verdict === null) ||
        new Set(verdicts.map((verdict) => canonicalJson(verdict))).size !== 1) {
        errors.push(`${candidate.candidate_id} reviewer verdict 不一致，視為 unresolved`)
      }
    }
  }

  return { ok: errors.length === 0, errors, currentManifest: current }
}
