import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { boundCardFormatReceipt, hasBoundSourceFreeze, readActiveBoundMethodSnapshots } from './bound-method-snapshots.mjs'

import {
  VOICE_05_SINCE_EPISODE,
  isArtifactDiscoveryReservedNamespace,
  validateVoice05Handoff,
} from './voice-05-contract.mjs'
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
} from './recording-adaptation-chain.mjs'
import {
  RECORDING_TEXT_CORRECTION_CLAIM_MODE,
  RECORDING_TEXT_CORRECTION_CHAIN_HEAD_ANCHOR_KEYS,
  RECORDING_TEXT_CORRECTION_CHAIN_ROOT_ANCHOR_KEYS,
  RECORDING_TEXT_CORRECTION_CHAIN_SCHEMA,
  RECORDING_TEXT_CORRECTION_REVISION_KEYS,
  RECORDING_TEXT_CORRECTION_ROOT_KEYS,
  recordingTextCorrectionReceiptSha256,
  recordingTextCorrectionReviewEvidenceErrors,
} from './recording-text-correction-chain.mjs'

export const AUDIENCE_BRIEF_SCHEMA = 'audience-brief/v1'
export const AUDIENCE_SIGNOFF_SCHEMA = 'audience-tone-signoff/v2'
export const AUDIENCE_GATE_SINCE_EPISODE = 46
export const CAROUSEL_SCOPE_BINDING_SINCE_EPISODE = 48
export const VOICE_05_CANDIDATE_REL = 'voice05-candidates.json'
export const CAROUSEL_AUDIENCE_FIELDS = Object.freeze([
  'named_subject',
  'current_conflict',
  'stock_or_financial_payoff',
  'next_public_checkpoint',
])
const NON_CAROUSEL_SOURCE_ROOTS = new Set([
  '.editorial-intake-staging',
  'editorial-intake-sources',
])
export const isCarouselArtifactRel = (rel) => {
  const normalized = String(rel).replaceAll('\\', '/').replace(/^\.\//, '')
  const segments = normalized.split('/')
  const [root] = segments
  // Snapshots of original websites may live beside the card HTML. They are
  // evidence, not extra cards; treating them as cards makes QA inspect the
  // source site's arbitrary layout and hides the three actual deliverables.
  return !NON_CAROUSEL_SOURCE_ROOTS.has(root) && !segments.slice(0, -1).includes('sources')
    && /\.(?:html?|png|jpe?g|webp)$/i.test(normalized)
}

export class AudienceArtifactOperationalError extends Error {
  constructor(message) {
    super(message)
    this.name = 'AudienceArtifactOperationalError'
  }
}

const ENTRY_STATES = new Set(['newcomer', 'loyal'])
const OUTPUTS = new Set(['podcast', 'carousel', 'shorts'])
const CONTENT_JOBS = new Set([
  '定位',
  '壓縮衝突',
  '翻譯',
  '交付判讀',
  '保留自主性',
  '公開對帳',
  '留下下一步',
])
const CANONICAL_PATHS = [
  'audience-and-tone.md',
  'voice-profile-奎叔.md',
  'card-format-system.md',
]
const CANONICAL_ROLES = new Map([
  ['audience-and-tone.md', 'audience_and_tone'],
  ['voice-profile-奎叔.md', 'voice_profile'],
  ['card-format-system.md', 'card_format_system'],
])
export const CORE_REVIEW_IDS = [
  'AUD-01',
  'AUD-02',
  'AUD-03',
  'AUD-04',
  'JOB-01',
  'JOB-02',
  'VOICE-01',
  'VOICE-02',
  'VOICE-03',
  'VOICE-04',
  'VOICE-05',
  'CHAN-01',
  'MEAS-01',
  'READ-01',
]
const VISUAL_REVIEW_IDS = ['VIS-01', 'VIS-02']
const PERFORMANCE_REVIEW_IDS = ['PERF-01', 'PERF-02']
const VALUATION_REVIEW_IDS = ['VAL-01', 'VAL-02', 'VAL-03']
const ALL_REVIEW_IDS = new Set([
  ...CORE_REVIEW_IDS,
  ...VISUAL_REVIEW_IDS,
  ...PERFORMANCE_REVIEW_IDS,
  ...VALUATION_REVIEW_IDS,
])
const REVIEW_DIR = 'reviews/audience-tone/'
const FORBIDDEN_REVIEW_PUBLIC_BASENAMES = new Set([
  'shorts.json',
  'draft.md',
  'title-and-description.md',
  'caption.md',
  'recording-binding.json',
  VOICE_05_CANDIDATE_REL,
])
const PERFORMANCE_SIGNAL = /(?:累積)?(?:報酬|績效|勝率)|正報酬|負報酬|站上入選價|追蹤(?:清單)?.{0,12}(?:漲|跌|賺|賠)|(?:\d+|[一二三四五六七八九十]+)\s*(?:家|檔).{0,8}(?:在)?(?:賺|賠)|其餘.{0,6}(?:在)?(?:賺|賠)/i
const VALUATION_SIGNAL = /估值|便宜|偏貴|昂貴|本益比|股價淨值比|股價營收比|P\s*\/\s*[ESB]|合理價|目標價|第\s*\d+\s*百分位|現在.{0,8}(?:買|追)|還能.{0,5}(?:買|追|上車)|漲.{0,10}(?:買|追|上車)|(?:價格|價位|位置).{0,6}合理/i

const BRIEF_REQUIRED_KEYS = [
  'schema_version',
  'episode',
  'audience_version',
  'canonical_refs',
  'primary_entry_state',
  'secondary_entry_state',
  'planned_outputs',
  'content_job_primary',
  'content_job_secondary',
  'named_subject',
  'current_conflict',
  'one_sentence_answer',
  'minimum_context_for_newcomer',
  'evidence',
  'stock_or_financial_payoff',
  'next_public_checkpoint',
  'conditional_topics',
  'audience_evidence',
  'measurement',
]
const BRIEF_KEYS = [...BRIEF_REQUIRED_KEYS, 'carousel_scopes']
const CAROUSEL_SCOPE_BASE_KEYS = ['scope', 'audience_binding']
const CAROUSEL_SCOPE_OVERRIDE_KEYS = [...CAROUSEL_SCOPE_BASE_KEYS, ...CAROUSEL_AUDIENCE_FIELDS]
const CAROUSEL_AUDIENCE_BINDINGS = new Set(['episode', 'override'])
const SIGNOFF_KEYS = [
  'schema_version',
  'episode',
  'brief_sha256',
  'review_subject_sha256',
  'artifacts',
  'reviewers',
  'checks',
  'voice_05',
]
const VOICE_05_RECEIPT_DIR = 'reviews/audience-tone/'
const PLACEHOLDER = /(?:^|\b)(?:TODO|TBD|FIXME|__FILL__)(?:\b|$)|<N>|<[^>]+>/i
const DATE_WITH_WEEKDAY = /^(\d{4}-\d{2}-\d{2})[（(](?:星期|週)([日一二三四五六])[）)]$/
const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六']

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function textIsReady(value) {
  return typeof value === 'string' && value.trim().length >= 2 && !PLACEHOLDER.test(value)
}

function canonicalReviewerIdentity(value) {
  if (typeof value !== 'string') return ''
  return value
    .normalize('NFKC')
    .replace(/\p{Default_Ignorable_Code_Point}/gu, '')
    .replace(/\s+/gu, ' ')
    .trim()
    .toLowerCase()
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

function materialTextIdentity(value) {
  if (typeof value !== 'string') return ''
  return value
    .normalize('NFKC')
    .replace(/\p{Default_Ignorable_Code_Point}/gu, '')
    .toLocaleLowerCase('zh-TW')
    .replace(/[\p{White_Space}\p{P}\p{S}]+/gu, '')
}

function validateCarouselScopes(brief, expectedEpisode, errors) {
  const plannedCarousel = Array.isArray(brief.planned_outputs) && brief.planned_outputs.includes('carousel')
  const hasDeclarations = Object.hasOwn(brief, 'carousel_scopes')
  const declarationsRequired = expectedEpisode >= CAROUSEL_SCOPE_BINDING_SINCE_EPISODE && plannedCarousel

  if (!hasDeclarations) {
    if (declarationsRequired) {
      errors.push(`EP${CAROUSEL_SCOPE_BINDING_SINCE_EPISODE} 起 planned_outputs 含 carousel 時必須填 carousel_scopes，逐系列明文宣告 episode 或 override`)
    }
    return
  }
  if (!Array.isArray(brief.carousel_scopes)) {
    errors.push('carousel_scopes 必須是陣列')
    return
  }
  if (!plannedCarousel && brief.carousel_scopes.length) {
    errors.push('planned_outputs 未含 carousel 時 carousel_scopes 必須是空陣列')
  }
  if (declarationsRequired && !brief.carousel_scopes.length) {
    errors.push('planned_outputs 含 carousel 時 carousel_scopes 不得為空；忘填與刻意沿用不能共用靜默 fallback')
  }

  const seenScopes = new Set()
  brief.carousel_scopes.forEach((declaration, index) => {
    const label = `carousel_scopes[${index}]`
    if (!isObject(declaration)) {
      errors.push(`${label} 必須是 object`)
      return
    }
    const binding = declaration.audience_binding
    const expectedKeys = binding === 'override'
      ? CAROUSEL_SCOPE_OVERRIDE_KEYS
      : CAROUSEL_SCOPE_BASE_KEYS
    exactKeys(declaration, expectedKeys, label, errors)

    if (!CAROUSEL_AUDIENCE_BINDINGS.has(binding)) {
      errors.push(`${label}.audience_binding 只允許 episode／override`)
    }

    const scope = declaration.scope
    if (typeof scope !== 'string' || !scope.trim() || PLACEHOLDER.test(scope)) {
      errors.push(`${label}.scope 未完成或仍是 placeholder`)
    } else {
      if (scope !== scope.trim()) errors.push(`${label}.scope 前後不得有空白`)
      if (scope === '.' || scope === '..' || /[\\/]/u.test(scope)) {
        errors.push(`${label}.scope 必須是 ep<N>/ 直下一層系列目錄名，不得是路徑`)
      }
      if (/\p{Default_Ignorable_Code_Point}/u.test(scope)) {
        errors.push(`${label}.scope 不得含不可見 Unicode 字元`)
      }
      const identity = scope.normalize('NFKC').replace(/\p{Default_Ignorable_Code_Point}/gu, '')
      if (seenScopes.has(identity)) errors.push(`${label}.scope 重複：${scope}`)
      seenScopes.add(identity)
    }

    if (binding !== 'override') return
    for (const field of CAROUSEL_AUDIENCE_FIELDS) {
      if (!textIsReady(declaration[field])) {
        errors.push(`${label}.${field} 未完成或仍是 placeholder`)
        continue
      }
      const overrideIdentity = materialTextIdentity(declaration[field])
      if (!overrideIdentity) {
        errors.push(`${label}.${field} 正規化後沒有實質文字`)
      } else if (overrideIdentity === materialTextIdentity(brief[field])) {
        errors.push(`${label}.${field} 與 episode 層只有空白／標點／符號差異；沒有 override 必要，請改用 audience_binding=episode 或重寫`)
      }
    }
  })
}

export function carouselAudienceForScope(brief, scope) {
  const declaration = Array.isArray(brief?.carousel_scopes)
    ? brief.carousel_scopes.find((candidate) => candidate?.scope === scope)
    : null
  if (!declaration) return null
  const values = Object.fromEntries(CAROUSEL_AUDIENCE_FIELDS.map((field) => [
    field,
    declaration.audience_binding === 'override' ? declaration[field] : brief[field],
  ]))
  return { audience_binding: declaration.audience_binding, ...values }
}

function episodeNumber(value) {
  if (Number.isInteger(value)) return value
  if (typeof value !== 'string') return null
  const match = value.trim().match(/^(?:EP)?(\d+)$/i)
  return match ? Number(match[1]) : null
}

export function sha256File(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}

export function reviewSubjectSha256({ briefSha256, artifacts, requiredIds }) {
  const payload = {
    schema: 'audience-tone-review-subject/v1',
    brief_sha256: briefSha256,
    artifacts: [...artifacts].sort((a, b) => a.rel.localeCompare(b.rel)),
    required_review_ids: [...requiredIds].sort(),
  }
  return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex')
}

function frozenCanonicalInputs(podcastDir, episode) {
  if (episode < 58 || !hasBoundSourceFreeze({ podcastDir, episode: `ep${episode}` })) return null
  const manifest = readActiveBoundMethodSnapshots({ podcastDir, episode: `ep${episode}` })
  return new Map(manifest.inputs.map(input => [input.role, input]))
}

export function readCanonicalAudienceVersion(podcastDir, episode = 0) {
  const frozen = frozenCanonicalInputs(podcastDir, episode)
  const audience = frozen?.get('audience_and_tone')
  if (frozen && (!audience || audience.source_path !== 'audience-and-tone.md')) {
    throw new Error('audience-and-tone.md 當集方法快照缺失')
  }
  const text = fs.readFileSync(path.join(podcastDir, audience?.snapshot_path ?? 'audience-and-tone.md'), 'utf8')
  const match = text.match(/CANONICAL\s*·\s*v([0-9]+(?:\.[0-9]+)*)/i)
  if (!match) throw new Error('audience-and-tone.md 找不到 CANONICAL v<version>')
  return match[1]
}

export function currentCanonicalRefs(podcastDir, episode = 0) {
  const frozen = frozenCanonicalInputs(podcastDir, episode)
  return CANONICAL_PATHS.map((rel) => {
    if (!frozen) return { rel, sha256: sha256File(path.join(podcastDir, rel)) }
    const input = frozen.get(CANONICAL_ROLES.get(rel))
    if (!input || input.source_path !== rel) throw new Error(`${rel} 當集方法快照缺失`)
    return { rel, sha256: input.sha256 }
  })
}

function walkFiles(dir, root = dir) {
  if (dir === root) {
    let rootStat
    try {
      rootStat = fs.lstatSync(root)
    } catch (error) {
      if (error?.code === 'ENOENT') return []
      throw new AudienceArtifactOperationalError(`artifact discovery 無法檢查 episode root（${error?.code ?? 'unknown'}）`)
    }
    if (rootStat.isSymbolicLink()) {
      throw new AudienceArtifactOperationalError('artifact discovery 不得 follow episode root symlink：.')
    }
    if (!rootStat.isDirectory()) {
      throw new AudienceArtifactOperationalError('artifact discovery episode root 不是目錄：.')
    }
  }
  const files = []
  let entries
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch (error) {
    const rel = path.relative(root, dir).split(path.sep).join('/') || '.'
    throw new AudienceArtifactOperationalError(`artifact discovery 無法讀取目錄：${rel}（${error?.code ?? 'unknown'}）`)
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    const rel = path.relative(root, full).split(path.sep).join('/')
    if (isArtifactDiscoveryReservedNamespace(entry.name)) {
      throw new AudienceArtifactOperationalError(`artifact discovery 禁止保留 namespace：${rel}`)
    }
    if (entry.name === 'reviews') continue
    if (entry.name.toLowerCase() === 'shorts.json' && entry.name !== 'shorts.json') {
      throw new AudienceArtifactOperationalError(`shorts artifact basename 必須是 canonical lowercase shorts.json：${rel}`)
    }
    let stat
    try {
      stat = fs.lstatSync(full)
    } catch (error) {
      throw new AudienceArtifactOperationalError(`artifact discovery 無法檢查路徑：${rel}（${error?.code ?? 'unknown'}）`)
    }
    if (stat.isSymbolicLink()) {
      throw new AudienceArtifactOperationalError(`artifact discovery 不得靜默忽略 symlink：${rel}`)
    }
    if (stat.isDirectory()) files.push(...walkFiles(full, root))
    else if (stat.isFile()) {
      if (stat.nlink > 1) {
        throw new AudienceArtifactOperationalError(`artifact discovery 不接受 hardlink：${rel}`)
      }
      files.push(full)
    }
  }
  return files
}

export function discoverEpisodeArtifactRels(episodeDir) {
  return walkFiles(episodeDir)
    .map((file) => path.relative(episodeDir, file).split(path.sep).join('/'))
    .sort()
}

function forbiddenReviewPublicArtifactReason(rel) {
  const base = path.basename(rel).normalize('NFKC').toLowerCase()
  if (FORBIDDEN_REVIEW_PUBLIC_BASENAMES.has(base)) return 'known-public-artifact'
  if (/\.(?:html?|png|jpe?g|webp)$/iu.test(base)) return 'public-output-extension'
  if (
    (/(?:逐字稿|transcript|字幕)/iu.test(base) && /\.(?:md|txt)$/iu.test(base)) ||
    /\.srt$/iu.test(base)
  ) {
    return 'transcript-like-artifact'
  }
  if (!/\.(?:md|json)$/iu.test(base)) return 'unsupported-review-extension'
  return null
}

export function findReviewDirectoryViolations(episodeDir) {
  const violations = []
  const visit = (dir, relDir, insideReviewDirectory) => {
    let entries
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch (error) {
      violations.push({ rel: relDir || '.', reason: `filesystem-error:${error?.code ?? 'unknown'}` })
      return
    }
    entries.sort((a, b) => a.name.localeCompare(b.name))
    for (const entry of entries) {
      const full = path.join(dir, entry.name)
      const rel = relDir ? `${relDir}/${entry.name}` : entry.name
      const entersReviewDirectory = insideReviewDirectory || entry.name.normalize('NFKC').toLowerCase() === 'reviews'
      if (insideReviewDirectory && isArtifactDiscoveryReservedNamespace(entry.name)) {
        violations.push({ rel, reason: 'reserved-namespace' })
        continue
      }
      let stat
      try {
        stat = fs.lstatSync(full)
      } catch (error) {
        violations.push({ rel, reason: `filesystem-error:${error?.code ?? 'unknown'}` })
        continue
      }
      if (stat.isSymbolicLink()) {
        if (entersReviewDirectory) violations.push({ rel, reason: 'symlink' })
        continue
      }
      if (stat.isDirectory()) {
        visit(full, rel, entersReviewDirectory)
        continue
      }
      if (!stat.isFile()) {
        if (entersReviewDirectory) violations.push({ rel, reason: 'unsupported-file-type' })
        continue
      }
      if (entersReviewDirectory && stat.nlink > 1) {
        violations.push({ rel, reason: 'hardlink' })
        continue
      }
      if (entersReviewDirectory && !insideReviewDirectory) {
        violations.push({ rel, reason: 'not-directory' })
        continue
      }
      if (insideReviewDirectory) {
        const reason = forbiddenReviewPublicArtifactReason(rel)
        if (reason) violations.push({ rel, reason })
      }
    }
  }

  let rootStat
  try {
    rootStat = fs.lstatSync(episodeDir)
  } catch (error) {
    return [{ rel: '.', reason: `filesystem-error:${error?.code ?? 'unknown'}` }]
  }
  if (rootStat.isSymbolicLink()) return [{ rel: '.', reason: 'episode-root-symlink' }]
  if (!rootStat.isDirectory()) return [{ rel: '.', reason: 'episode-root-not-directory' }]
  visit(episodeDir, '', false)
  return violations.sort((a, b) => a.rel.localeCompare(b.rel) || a.reason.localeCompare(b.reason))
}

export function detectEpisodeOutputs(episodeDir) {
  const files = discoverEpisodeArtifactRels(episodeDir)
  const outputs = new Set(['podcast'])
  if (files.some(isCarouselArtifactRel)) outputs.add('carousel')
  if (files.some((file) => path.basename(file) === 'shorts.json')) outputs.add('shorts')
  return [...outputs].sort()
}

export function requiredReviewIds(brief, detectedOutputs = [], detectedTopics = {}) {
  const outputs = new Set([...(brief.planned_outputs ?? []), ...detectedOutputs])
  const episode = episodeNumber(brief.episode)
  const required = CORE_REVIEW_IDS.filter((id) => id !== 'VOICE-05' || episode >= VOICE_05_SINCE_EPISODE)
  if (outputs.has('carousel')) required.push(...VISUAL_REVIEW_IDS)
  if (brief.conditional_topics?.performance?.applies === true || detectedTopics.performance) {
    required.push(...PERFORMANCE_REVIEW_IDS)
  }
  if (brief.conditional_topics?.valuation?.applies === true || detectedTopics.valuation) {
    required.push(...VALUATION_REVIEW_IDS)
  }
  return [...new Set(required)]
}

function topicSignalsFromText(text) {
  return {
    performance: PERFORMANCE_SIGNAL.test(text),
    valuation: VALUATION_SIGNAL.test(text),
  }
}

function briefTopicText(brief) {
  return [
    brief.named_subject,
    brief.current_conflict,
    brief.one_sentence_answer,
    brief.minimum_context_for_newcomer,
    brief.stock_or_financial_payoff,
    brief.next_public_checkpoint,
    ...(brief.evidence ?? []).flatMap((item) => [item?.claim]),
    ...(brief.carousel_scopes ?? []).flatMap((scope) =>
      CAROUSEL_AUDIENCE_FIELDS.map((field) => scope?.[field])),
  ].filter((value) => typeof value === 'string').join('\n')
}

function validateStringArray(value, label, errors, { min = 1, max = Infinity } = {}) {
  if (!Array.isArray(value) || value.length < min || value.length > max) {
    errors.push(`${label} 必須是 ${min}-${Number.isFinite(max) ? max : 'N'} 筆陣列`)
    return
  }
  if (value.some((item) => !textIsReady(item))) errors.push(`${label} 不得空白或保留 placeholder`)
}

function validateDateWithWeekday(value, label, errors) {
  if (!textIsReady(value)) {
    errors.push(`${label} 未完成`)
    return
  }
  const match = value.trim().match(DATE_WITH_WEEKDAY)
  if (!match) {
    errors.push(`${label} 格式須為 YYYY-MM-DD（星期X）或 YYYY-MM-DD(週X)`)
    return
  }
  const [year, month, day] = match[1].split('-').map(Number)
  const instant = new Date(Date.UTC(year, month - 1, day, 4))
  if (
    instant.getUTCFullYear() !== year ||
    instant.getUTCMonth() !== month - 1 ||
    instant.getUTCDate() !== day
  ) {
    errors.push(`${label} 不是有效日期：${value}`)
    return
  }
  const actual = WEEKDAYS[instant.getUTCDay()]
  if (actual !== match[2]) errors.push(`${label} 星期不符：${match[1]} 應為星期${actual}`)
}

function validateTopic(topic, name, fields, errors) {
  const expected = ['applies', 'not_applicable_reason', ...fields]
  if (!exactKeys(topic, expected, `conditional_topics.${name}`, errors)) return
  if (typeof topic.applies !== 'boolean') {
    errors.push(`conditional_topics.${name}.applies 必須是 boolean`)
    return
  }
  if (topic.applies) {
    if (topic.not_applicable_reason !== null) {
      errors.push(`conditional_topics.${name} 適用時 not_applicable_reason 必須是 null`)
    }
    for (const field of fields) {
      if (!textIsReady(topic[field])) errors.push(`conditional_topics.${name}.${field} 未完成`)
    }
  } else {
    if (!textIsReady(topic.not_applicable_reason)) {
      errors.push(`conditional_topics.${name} 不適用時必須寫 not_applicable_reason`)
    }
    for (const field of fields) {
      if (topic[field] !== null) errors.push(`conditional_topics.${name}.${field} 不適用時必須是 null`)
    }
  }
}

export function validateAudienceBrief(brief, { expectedEpisode, podcastDir }) {
  const errors = []
  const expectedBriefKeys = isObject(brief) && Object.hasOwn(brief, 'carousel_scopes')
    ? BRIEF_KEYS
    : BRIEF_REQUIRED_KEYS
  if (!exactKeys(brief, expectedBriefKeys, 'audience-brief.json', errors)) return { ok: false, errors }

  if (brief.schema_version !== AUDIENCE_BRIEF_SCHEMA) {
    errors.push(`schema_version 必須是 ${AUDIENCE_BRIEF_SCHEMA}`)
  }
  if (episodeNumber(brief.episode) !== expectedEpisode) errors.push(`episode 必須是 EP${expectedEpisode}`)

  let canonicalVersion = null
  try {
    canonicalVersion = readCanonicalAudienceVersion(podcastDir, expectedEpisode)
  } catch (error) {
    errors.push(error.message)
  }
  if (canonicalVersion && brief.audience_version !== canonicalVersion) {
    errors.push(`audience_version 必須跟 audience-and-tone.md 一致：${canonicalVersion}`)
  }

  if (!Array.isArray(brief.canonical_refs)) {
    errors.push('canonical_refs 必須是陣列')
  } else {
    for (const [index, ref] of brief.canonical_refs.entries()) {
      exactKeys(ref, ['rel', 'sha256'], `canonical_refs[${index}]`, errors)
    }
    let expectedRefs = []
    try {
      expectedRefs = currentCanonicalRefs(podcastDir, expectedEpisode)
    } catch (error) {
      errors.push(`canonical_refs 無法重算：${error.message}`)
    }
    if (expectedRefs.length && JSON.stringify(brief.canonical_refs) !== JSON.stringify(expectedRefs)) {
      errors.push('canonical_refs 與目前 audience／voice／card 三份 canonical 指紋不一致')
    }
  }

  if (!ENTRY_STATES.has(brief.primary_entry_state)) {
    errors.push('primary_entry_state 只允許 newcomer／loyal')
  }
  if (!ENTRY_STATES.has(brief.secondary_entry_state)) {
    errors.push('secondary_entry_state 只允許 newcomer／loyal')
  }
  if (brief.primary_entry_state === brief.secondary_entry_state) {
    errors.push('primary_entry_state 與 secondary_entry_state 必須不同')
  }

  if (!Array.isArray(brief.planned_outputs) || !brief.planned_outputs.length) {
    errors.push('planned_outputs 必須是非空陣列')
  } else {
    const unique = new Set(brief.planned_outputs)
    if (unique.size !== brief.planned_outputs.length) errors.push('planned_outputs 不得重複')
    for (const output of unique) {
      if (!OUTPUTS.has(output)) errors.push(`planned_outputs 不支援：${String(output)}`)
    }
    if (!unique.has('podcast')) errors.push('每集 planned_outputs 必須包含 podcast')
  }
  validateCarouselScopes(brief, expectedEpisode, errors)

  if (!CONTENT_JOBS.has(brief.content_job_primary)) {
    errors.push(`content_job_primary 不在 canonical job 清單：${String(brief.content_job_primary)}`)
  }
  validateStringArray(brief.content_job_secondary, 'content_job_secondary', errors, { min: 1, max: 2 })
  if (Array.isArray(brief.content_job_secondary)) {
    const unique = new Set(brief.content_job_secondary)
    if (unique.size !== brief.content_job_secondary.length) errors.push('content_job_secondary 不得重複')
    for (const job of unique) {
      if (!CONTENT_JOBS.has(job)) errors.push(`content_job_secondary 不在 canonical job 清單：${String(job)}`)
      if (job === brief.content_job_primary) errors.push('content_job_secondary 不得重複 primary job')
    }
  }

  for (const field of [
    'named_subject',
    'current_conflict',
    'one_sentence_answer',
    'minimum_context_for_newcomer',
    'stock_or_financial_payoff',
    'next_public_checkpoint',
  ]) {
    if (!textIsReady(brief[field])) errors.push(`${field} 未完成或仍是 placeholder`)
  }
  if (typeof brief.one_sentence_answer === 'string' && /\r?\n/.test(brief.one_sentence_answer.trim())) {
    errors.push('one_sentence_answer 必須是一句，不得換行')
  }

  if (!Array.isArray(brief.evidence) || brief.evidence.length < 2) {
    errors.push('evidence 至少兩筆')
  } else {
    brief.evidence.forEach((evidence, index) => {
      if (!exactKeys(evidence, ['claim', 'source'], `evidence[${index}]`, errors)) return
      if (!textIsReady(evidence.claim)) errors.push(`evidence[${index}].claim 未完成`)
      if (!textIsReady(evidence.source)) errors.push(`evidence[${index}].source 未完成`)
    })
  }

  if (!exactKeys(brief.conditional_topics, ['performance', 'valuation'], 'conditional_topics', errors)) {
    // exactKeys 已報錯
  } else {
    validateTopic(
      brief.conditional_topics.performance,
      'performance',
      ['denominator', 'basis', 'tracking_vs_holdings_boundary'],
      errors,
    )
    validateTopic(
      brief.conditional_topics.valuation,
      'valuation',
      ['as_of', 'method_by_subject', 'financial_quality_check', 'post_snapshot_evidence'],
      errors,
    )
    if (brief.conditional_topics.valuation?.applies === true) {
      validateDateWithWeekday(brief.conditional_topics.valuation.as_of, 'conditional_topics.valuation.as_of', errors)
    }
    const signals = topicSignalsFromText(briefTopicText(brief))
    if (signals.performance && brief.conditional_topics.performance?.applies !== true) {
      errors.push('brief 已出現績效／追蹤報酬命題，conditional_topics.performance.applies 必須是 true')
    }
    if (signals.valuation && brief.conditional_topics.valuation?.applies !== true) {
      errors.push('brief 已出現估值／便宜貴命題，conditional_topics.valuation.applies 必須是 true')
    }
  }

  if (
    exactKeys(
      brief.audience_evidence,
      ['observed_facts', 'inferences', 'unknowns', 'forbidden_inferences'],
      'audience_evidence',
      errors,
    )
  ) {
    for (const field of ['observed_facts', 'inferences', 'unknowns', 'forbidden_inferences']) {
      validateStringArray(brief.audience_evidence[field], `audience_evidence.${field}`, errors)
    }
  }

  if (exactKeys(brief.measurement, ['hypothesis', 'primary_metric'], 'measurement', errors)) {
    if (!textIsReady(brief.measurement.hypothesis)) errors.push('measurement.hypothesis 未完成')
    if (!textIsReady(brief.measurement.primary_metric)) errors.push('measurement.primary_metric 未完成')
  }

  return { ok: errors.length === 0, errors }
}

function inside(root, target) {
  const rel = path.relative(root, target)
  return rel === '' || (!rel.startsWith(`..${path.sep}`) && rel !== '..' && !path.isAbsolute(rel))
}

function resolveEpisodeFile(episodeDir, rel, errors, label) {
  if (!textIsReady(rel) || path.isAbsolute(rel)) {
    errors.push(`${label} 必須是 episode 目錄內相對路徑`)
    return null
  }
  const target = path.resolve(episodeDir, rel)
  if (!inside(episodeDir, target)) {
    errors.push(`${label} 逃到 episode 目錄外：${rel}`)
    return null
  }
  let rootStat
  try {
    rootStat = fs.lstatSync(episodeDir)
  } catch (error) {
    errors.push(`${label} 無法檢查 episode root：${error?.code ?? 'unknown'}`)
    return null
  }
  if (rootStat.isSymbolicLink()) {
    errors.push(`${label} 不得 follow episode root symlink：${rel}`)
    return null
  }
  if (!fs.existsSync(target)) {
    errors.push(`${label} 找不到：${rel}`)
    return null
  }
  const realRoot = fs.realpathSync(episodeDir)
  const realTarget = fs.realpathSync(target)
  if (!inside(realRoot, realTarget)) {
    errors.push(`${label} 經 symlink 逃到 episode 目錄外：${rel}`)
    return null
  }
  const targetStat = fs.statSync(realTarget)
  if (!targetStat.isFile()) {
    errors.push(`${label} 不是一般檔案：${rel}`)
    return null
  }
  if (targetStat.nlink > 1) {
    errors.push(`${label} 不接受 hardlink：${rel}`)
    return null
  }
  return realTarget
}

function recordingTargetSignature(target) {
  if (!isObject(target)) return `INVALID\u0000${String(target)}`
  return `${target.kind}\u0000${target.rel}\u0000${target.sha256}\u0000${target.bytes}`
}

function recordingTargetSetMatches(left, right) {
  const a = left.map(recordingTargetSignature).sort()
  const b = right.map(recordingTargetSignature).sort()
  return a.length === b.length && a.every((value, index) => value === b[index])
}

function recordingScopeCovers(scope, rel) {
  return rel === scope || rel.startsWith(`${scope}/`)
}

function recordingScopesOverlap(left, right) {
  return recordingScopeCovers(left, right) || recordingScopeCovers(right, left)
}

function resolveRecordingScopeDirectory(episodeDir, scope, errors, label) {
  if (!textIsReady(scope) || path.isAbsolute(scope) || scope === '.' || scope === '..') {
    errors.push(`${label} 必須是 episode 內相對目錄`)
    return null
  }
  const target = path.resolve(episodeDir, scope)
  if (!inside(episodeDir, target) || target === episodeDir) {
    errors.push(`${label} 逃到 episode 目錄外：${scope}`)
    return null
  }
  let cursor = episodeDir
  for (const part of path.relative(episodeDir, target).split(path.sep).filter(Boolean)) {
    cursor = path.join(cursor, part)
    if (!fs.existsSync(cursor)) {
      errors.push(`${label} 找不到：${scope}`)
      return null
    }
    if (fs.lstatSync(cursor).isSymbolicLink()) {
      errors.push(`${label} 不得經過 symlink：${scope}`)
      return null
    }
  }
  if (!fs.statSync(target).isDirectory()) {
    errors.push(`${label} 不是目錄：${scope}`)
    return null
  }
  const canonicalRel = path.relative(episodeDir, target).split(path.sep).join('/')
  if (canonicalRel !== scope) {
    errors.push(`${label} 必須是 canonical relative path：${scope}`)
    return null
  }
  return target
}

function collectRecordingCards(scopeDir, episodeDir, errors, label) {
  const cards = []
  const walk = (dir) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true })
      .sort((a, b) => a.name.localeCompare(b.name))
    for (const entry of entries) {
      const full = path.join(dir, entry.name)
      const rel = path.relative(episodeDir, full).split(path.sep).join('/')
      const stat = fs.lstatSync(full)
      if (stat.isSymbolicLink()) {
        errors.push(`${label} current scope 不得含 symlink：${rel}`)
        continue
      }
      if (stat.isDirectory()) {
        walk(full)
        continue
      }
      if (!RECORDING_CARD_EXT.test(entry.name)) continue
      if (!stat.isFile()) {
        errors.push(`${label} card target 不是一般檔案：${rel}`)
        continue
      }
      if (stat.nlink > 1) {
        errors.push(`${label} card target 不接受 hardlink：${rel}`)
        continue
      }
      cards.push({
        kind: recordingCardKind(entry.name),
        rel,
        sha256: sha256File(full),
        bytes: stat.size,
      })
    }
  }
  walk(scopeDir)
  return cards
}

function validateRecordingReceiptFile({ receipt, episodeDir, label, errors, extensions, extraKeys = [] }) {
  if (!isObject(receipt) || !textIsReady(receipt.rel)
    || !/^[a-f0-9]{64}$/i.test(String(receipt.sha256 ?? ''))
    || !Number.isInteger(receipt.bytes) || receipt.bytes < 0) {
    errors.push(`${label} 必須含 rel/sha256/bytes`)
    return null
  }
  exactKeys(receipt, ['rel', 'sha256', 'bytes', ...extraKeys], label, errors)
  if (extensions && !extensions.some((extension) => receipt.rel.toLowerCase().endsWith(extension))) {
    errors.push(`${label}.rel 副檔名不合法：${receipt.rel}`)
    return null
  }
  const current = resolveEpisodeFile(episodeDir, receipt.rel, errors, label)
  if (current && (sha256File(current) !== receipt.sha256 || fs.statSync(current).size !== receipt.bytes)) {
    errors.push(`${label} 已漂移：${receipt.rel}`)
  }
  return current
}

function validateRecordingTargetList(targets, scope, label, errors) {
  if (!Array.isArray(targets)) return
  const seen = new Set()
  for (const [index, target] of targets.entries()) {
    const targetLabel = `${label}[${index}]`
    if (!isObject(target)) {
      errors.push(`${targetLabel} 必須是 object`)
      continue
    }
    exactKeys(target, ['kind', 'rel', 'sha256', 'bytes'], targetLabel, errors)
    if (!['card_html', 'card_image'].includes(target.kind)
      || !textIsReady(target.rel) || !recordingScopeCovers(scope, target.rel)
      || path.posix.isAbsolute(target.rel) || target.rel.includes('\\')
      || path.posix.normalize(target.rel) !== target.rel
      || !/^[a-f0-9]{64}$/i.test(String(target.sha256 ?? ''))
      || !Number.isInteger(target.bytes) || target.bytes < 0) {
      errors.push(`${targetLabel} 必須是 scope 內 card_html/card_image，並含 rel/sha256/bytes`)
      continue
    }
    if (seen.has(target.rel)) errors.push(`${targetLabel}.rel 重複：${target.rel}`)
    seen.add(target.rel)
  }
}

function parseRecordingTimestamp(value) {
  if (typeof value !== 'string') return null
  const parts = value.replace(',', '.').split(':')
  if ((parts.length !== 2 && parts.length !== 3)
    || !parts.every((part) => /^\d+(?:\.\d+)?$/.test(part))) return null
  const values = parts.map(Number)
  if (values.at(-1) >= 60 || (parts.length === 3 && values[1] >= 60)) return null
  return parts.length === 2
    ? (values[0] * 60) + values[1]
    : (values[0] * 3600) + (values[1] * 60) + values[2]
}

function validateRecordingTranscriptAnchors(transcript, transcriptFile, label, errors) {
  if (!isObject(transcript) || !Array.isArray(transcript.anchors) || !transcript.anchors.length) {
    errors.push(`${label}.anchors 至少一筆`)
    return
  }
  const seen = new Set()
  const parsedAnchors = []
  for (const [index, anchor] of transcript.anchors.entries()) {
    const anchorLabel = `${label}.anchors[${index}]`
    if (!isObject(anchor) || typeof anchor.raw !== 'string'
      || !Number.isFinite(anchor.start_seconds) || !Number.isFinite(anchor.end_seconds)) {
      errors.push(`${anchorLabel} 必須含 raw/start_seconds/end_seconds`)
      continue
    }
    exactKeys(anchor, ['raw', 'start_seconds', 'end_seconds'], anchorLabel, errors)
    const match = anchor.raw.match(/^([^\s-]+)-([^\s-]+)$/)
    const start = match ? parseRecordingTimestamp(match[1]) : null
    const end = match ? parseRecordingTimestamp(match[2]) : null
    if (start === null || end === null || start >= end) {
      errors.push(`${anchorLabel}.raw 必須是有效 start-end 時間範圍`)
      continue
    }
    if (anchor.start_seconds !== start || anchor.end_seconds !== end) {
      errors.push(`${anchorLabel} raw 與秒數不一致`)
    }
    if (seen.has(anchor.raw)) errors.push(`${anchorLabel}.raw 重複：${anchor.raw}`)
    seen.add(anchor.raw)
    parsedAnchors.push({ ...anchor, parsedEnd: end })
  }
  if (!transcriptFile) return
  const content = fs.readFileSync(transcriptFile, 'utf8')
  const cueIntervals = [...content.matchAll(/((?:\d+:)?\d+:\d{2}(?:[,.]\d+)?)\s*-->\s*((?:\d+:)?\d+:\d{2}(?:[,.]\d+)?)/g)]
    .map((match) => ({ start: parseRecordingTimestamp(match[1]), end: parseRecordingTimestamp(match[2]) }))
    .filter((cue) => cue.start !== null && cue.end !== null && cue.start < cue.end)
  const pointContent = content.replace(/^.*-->.*$/gm, '')
  const pointTimestamps = [...pointContent.matchAll(/(?:^|[^\d])((?:\d+:)?\d+:\d{2}(?:[,.]\d+)?)(?!\d)/gm)]
    .map((match) => parseRecordingTimestamp(match[1]))
    .filter((value) => value !== null)
  const timestamps = [
    ...cueIntervals.flatMap((cue) => [cue.start, cue.end]),
    ...pointTimestamps,
  ]
  if (!timestamps.length) {
    errors.push(`${label} current transcript 沒有可核對的時間碼`)
    return
  }
  const maxTimestamp = Math.max(...timestamps)
  for (const anchor of parsedAnchors) {
    if (anchor.parsedEnd > maxTimestamp + 0.001) {
      errors.push(`${label}.anchors 超出 current transcript 時間碼：${anchor.raw}`)
    }
    const overlapsCue = cueIntervals.some((cue) => cue.start < anchor.end_seconds
      && anchor.start_seconds < cue.end)
    const containsPoint = pointTimestamps.some((timestamp) => timestamp >= anchor.start_seconds
      && timestamp <= anchor.end_seconds)
    if (!overlapsCue && !containsPoint) {
      errors.push(`${label}.anchors 沒有碰到 current transcript 的實際 cue／口播時間點：${anchor.raw}`)
    }
  }
}

function validateRecordingAdaptations({ binding, episodeDir, podcastDir, errors }) {
  if (binding.post_record_adaptations === undefined) return new Set()
  if (!Array.isArray(binding.post_record_adaptations)) {
    errors.push('recording-binding.json post_record_adaptations 必須是陣列')
    return new Set()
  }
  let boundCanonical
  try {
    boundCanonical = boundCardFormatReceipt({ podcastDir, episode: path.basename(episodeDir) })
  } catch (error) {
    errors.push(`recording-binding.json canonical method snapshot 無法驗證：${error.message}`)
    return new Set()
  }
  const canonicalRel = boundCanonical?.rel ?? 'card-format-system.md'
  const adaptedScopes = new Set()
  const chains = new Map()
  const invalidScopes = new Set()
  for (const [index, adaptation] of binding.post_record_adaptations.entries()) {
    const label = `recording-binding.post_record_adaptations[${index}]`
    const localErrors = []
    if (!isObject(adaptation)) {
      errors.push(`${label} 必須是 object`)
      continue
    }
    const scope = adaptation.scope
    let scopeDir = null
    if (!textIsReady(scope) || path.isAbsolute(scope) || scope === '.' || scope === '..') {
      localErrors.push(`${label}.scope 必須是 episode 內相對目錄`)
    } else {
      scopeDir = resolveRecordingScopeDirectory(episodeDir, scope, localErrors, `${label}.scope`)
      for (const otherScope of chains.keys()) {
        if (otherScope !== scope && recordingScopesOverlap(otherScope, scope)) {
          localErrors.push(`${label} duplicate/overlapping scope：${scope}`)
          invalidScopes.add(scope)
          invalidScopes.add(otherScope)
        }
      }
    }
    const chain = typeof scope === 'string' ? (chains.get(scope) ?? []) : []
    const previous = chain.at(-1)
    exactKeys(
      adaptation,
      previous ? RECORDING_ADAPTATION_REVISION_KEYS : RECORDING_ADAPTATION_ROOT_KEYS,
      previous ? `${label} same-scope revision receipt` : `${label} root receipt`,
      localErrors,
    )
    const revision = previous ? adaptation.revision : 1
    if (previous) {
      if (!Number.isInteger(adaptation.revision) || adaptation.revision !== previous.revision + 1) {
        localErrors.push(`${label}.revision chain 版本必須是 ${previous.revision + 1}`)
      }
      const expectedLink = recordingAdaptationReceiptSha256(previous.entry)
      if (adaptation.supersedes_receipt_sha256 !== expectedLink) {
        localErrors.push(`${label}.supersedes_receipt_sha256 不一致，revision chain 斷裂`)
      }
    }
    if (adaptation.claim_mode !== RECORDING_ADAPTATION_CLAIM_MODE) {
      localErrors.push(`${label}.claim_mode 必須是 ${RECORDING_ADAPTATION_CLAIM_MODE}`)
    }
    for (const field of ['reason', 'accepted_at']) {
      if (!textIsReady(adaptation[field])) localErrors.push(`${label}.${field} 未完成`)
    }
    if (!Array.isArray(adaptation.old_targets) || !Array.isArray(adaptation.current_targets)) {
      localErrors.push(`${label} 必須含 old_targets/current_targets 陣列`)
    } else if (typeof scope === 'string') {
      validateRecordingTargetList(adaptation.old_targets, scope, `${label}.old_targets`, localErrors)
      validateRecordingTargetList(adaptation.current_targets, scope, `${label}.current_targets`, localErrors)
      const expectedOld = binding.targets
        .filter((target) => isObject(target) && textIsReady(target.rel) && recordingScopeCovers(scope, target.rel))
      if (!expectedOld.length || !recordingTargetSetMatches(adaptation.old_targets, expectedOld)) {
        localErrors.push(`${label}.old_targets 必須精確等於錄音當時該 scope targets`)
      }
      if (!previous && recordingTargetSetMatches(adaptation.old_targets, adaptation.current_targets)) {
        localErrors.push(`${label} old/current targets 沒有 card drift，不需要 adaptation receipt`)
      }
      if (previous
        && recordingTargetSetMatches(previous.entry.current_targets, adaptation.current_targets)
        && isObject(previous.entry.canonical_card_format)
        && isObject(adaptation.canonical_card_format)
        && previous.entry.canonical_card_format.sha256 === adaptation.canonical_card_format.sha256
        && previous.entry.canonical_card_format.bytes === adaptation.canonical_card_format.bytes) {
        localErrors.push(`${label} revision ${adaptation.revision} 沒有 current card 或 canonical 變更`)
      }
      const reviewEvidenceFile = validateRecordingReceiptFile({
        receipt: adaptation.review_evidence,
        episodeDir,
        label: `${label}.review_evidence`,
        errors: localErrors,
        extensions: ['.md', '.json'],
      })
      if (chain.some(({ entry: prior }) => prior.review_evidence?.rel === adaptation.review_evidence?.rel
        || prior.review_evidence?.sha256 === adaptation.review_evidence?.sha256)) {
        localErrors.push(`${label}.review_evidence 必須在整條 chain 使用唯一 path 與 SHA，不得循環重用`)
      }
      const adaptationReviewers = adaptation.reviewers
      if (!Array.isArray(adaptationReviewers)
        || adaptationReviewers.some((reviewer) => !textIsReady(reviewer))
        || new Set((adaptationReviewers ?? []).map(canonicalReviewerIdentity)).size < 2
        || new Set((adaptationReviewers ?? []).map(canonicalReviewerIdentity)).size !== adaptationReviewers.length) {
        localErrors.push(`${label}.reviewers 至少兩名不同 reviewer`)
      } else if (reviewEvidenceFile) {
        const reviewText = fs.readFileSync(reviewEvidenceFile, 'utf8')
        for (const error of recordingReviewEvidenceErrors({
          evidence: reviewText,
          reviewers: adaptationReviewers,
          scope,
          revision,
          currentTargets: adaptation.current_targets,
          canonicalCardFormat: adaptation.canonical_card_format,
          transcript: adaptation.transcript,
          allowLegacyRoot: !previous,
        })) localErrors.push(`${label}.review_evidence ${error}`)
      }
      const transcriptFile = validateRecordingReceiptFile({
        receipt: adaptation.transcript,
        episodeDir,
        label: `${label}.transcript`,
        errors: localErrors,
        extensions: ['.srt', '.txt', '.md', '.json'],
        extraKeys: ['anchors'],
      })
      validateRecordingTranscriptAnchors(adaptation.transcript, transcriptFile, `${label}.transcript`, localErrors)
      const canonical = adaptation.canonical_card_format
      const canonicalLabel = `${label}.canonical_card_format`
      if (!isObject(canonical) || canonical.rel !== canonicalRel
        || !/^[a-f0-9]{64}$/i.test(String(canonical.sha256 ?? ''))
        || !Number.isInteger(canonical.bytes) || canonical.bytes < 0) {
        localErrors.push(`${canonicalLabel} 必須綁定 ${canonicalRel} 的 rel/sha256/bytes`)
      } else {
        exactKeys(canonical, ['rel', 'sha256', 'bytes'], canonicalLabel, localErrors)
      }
    }
    errors.push(...localErrors)
    if (typeof scope === 'string') {
      chain.push({ entry: adaptation, revision, index, label, scopeDir, valid: localErrors.length === 0 })
      chains.set(scope, chain)
    }
  }

  let chainLedgerValid = true
  const chainSchema = binding.post_record_adaptation_chain_schema
  const rootLedger = binding.post_record_adaptation_chain_roots
  const headLedger = binding.post_record_adaptation_chain_heads
  if (binding.post_record_adaptations.length && chainSchema !== RECORDING_ADAPTATION_CHAIN_SCHEMA) {
    errors.push(`recording-binding.post_record_adaptation_chain_schema 必須是 ${RECORDING_ADAPTATION_CHAIN_SCHEMA}`)
    chainLedgerValid = false
  } else if (chainSchema !== undefined && chainSchema !== RECORDING_ADAPTATION_CHAIN_SCHEMA) {
    errors.push(`recording-binding.post_record_adaptation_chain_schema 不支援：${chainSchema}`)
    chainLedgerValid = false
  }
  if (binding.post_record_adaptations.length && !Array.isArray(rootLedger)) {
    errors.push('recording-binding.post_record_adaptation_chain_roots root ledger 缺失；有 adaptation history 時不得降級成 legacy 無錨鏈')
    chainLedgerValid = false
  } else if (Array.isArray(rootLedger)) {
    const ledgerByScope = new Map()
    for (const [index, anchor] of rootLedger.entries()) {
      const label = `recording-binding.post_record_adaptation_chain_roots[${index}]`
      const localErrors = []
      if (!isObject(anchor)) {
        localErrors.push(`${label} 必須是 object`)
      } else {
        exactKeys(anchor, RECORDING_ADAPTATION_CHAIN_ROOT_ANCHOR_KEYS, label, localErrors)
        if (!textIsReady(anchor.scope) || !/^[a-f0-9]{64}$/i.test(String(anchor.root_receipt_sha256 ?? ''))) {
          localErrors.push(`${label} scope/root_receipt_sha256 不合法`)
        } else if (ledgerByScope.has(anchor.scope)) {
          localErrors.push(`${label}.scope 重複：${anchor.scope}`)
        } else {
          ledgerByScope.set(anchor.scope, anchor.root_receipt_sha256)
        }
      }
      if (localErrors.length) chainLedgerValid = false
      errors.push(...localErrors)
    }
    if (ledgerByScope.size !== chains.size) {
      errors.push('recording-binding.post_record_adaptation_chain_roots 必須精確涵蓋所有 adaptation scope；root ledger 不得刪減歷史')
      chainLedgerValid = false
    }
    for (const [scope, chain] of chains) {
      if (ledgerByScope.get(scope) !== recordingAdaptationReceiptSha256(chain[0].entry)) {
        errors.push(`recording-binding adaptation ${scope} chain root anchor 不一致；root receipt 可能遭刪除或竄改`)
        chainLedgerValid = false
      }
    }
  }

  if (binding.post_record_adaptations.length && !Array.isArray(headLedger)) {
    errors.push('recording-binding.post_record_adaptation_chain_heads head ledger 缺失；latest receipt 必須有獨立 anchor')
    chainLedgerValid = false
  } else if (Array.isArray(headLedger)) {
    const headsByScope = new Map()
    for (const [index, anchor] of headLedger.entries()) {
      const label = `recording-binding.post_record_adaptation_chain_heads[${index}]`
      const localErrors = []
      if (!isObject(anchor)) {
        localErrors.push(`${label} 必須是 object`)
      } else {
        exactKeys(anchor, RECORDING_ADAPTATION_CHAIN_HEAD_ANCHOR_KEYS, label, localErrors)
        if (!textIsReady(anchor.scope) || !/^[a-f0-9]{64}$/i.test(String(anchor.head_receipt_sha256 ?? ''))) {
          localErrors.push(`${label} scope/head_receipt_sha256 不合法`)
        } else if (headsByScope.has(anchor.scope)) {
          localErrors.push(`${label}.scope 重複：${anchor.scope}`)
        } else {
          headsByScope.set(anchor.scope, anchor.head_receipt_sha256)
        }
      }
      if (localErrors.length) chainLedgerValid = false
      errors.push(...localErrors)
    }
    if (headsByScope.size !== chains.size) {
      errors.push('recording-binding.post_record_adaptation_chain_heads 必須精確涵蓋所有 adaptation scope；head ledger 不得刪減歷史')
      chainLedgerValid = false
    }
    for (const [scope, chain] of chains) {
      if (headsByScope.get(scope) !== recordingAdaptationReceiptSha256(chain.at(-1).entry)) {
        errors.push(`recording-binding adaptation ${scope} chain head anchor 不一致；latest receipt 可能遭竄改`)
        chainLedgerValid = false
      }
    }
  }

  for (const [scope, chain] of chains) {
    const latest = chain.at(-1)
    const localErrors = []
    if (latest?.scopeDir && Array.isArray(latest.entry.current_targets)) {
      const currentCards = collectRecordingCards(latest.scopeDir, episodeDir, localErrors, latest.label)
      if (!currentCards.length || !recordingTargetSetMatches(latest.entry.current_targets, currentCards)) {
        localErrors.push(`${latest.label}.current_targets 必須精確涵蓋 current scope cards`)
      }
      for (const [targetIndex, target] of latest.entry.current_targets.entries()) {
        const targetLabel = `${latest.label}.current_targets[${targetIndex}]`
        if (!isObject(target) || !['card_html', 'card_image'].includes(target.kind)
          || !textIsReady(target.rel) || !recordingScopeCovers(scope, target.rel)
          || !/^[a-f0-9]{64}$/i.test(String(target.sha256 ?? ''))
          || !Number.isInteger(target.bytes) || target.bytes < 0) continue
        const current = resolveEpisodeFile(episodeDir, target.rel, localErrors, targetLabel)
        if (current && (sha256File(current) !== target.sha256 || fs.statSync(current).size !== target.bytes)) {
          localErrors.push(`${targetLabel} current card 已漂移：${target.rel}`)
        }
      }
    }
    const canonical = latest?.entry.canonical_card_format
    const canonicalLabel = `${latest?.label}.canonical_card_format`
    const canonicalPath = path.join(podcastDir, canonicalRel)
    const canonicalStat = fs.existsSync(canonicalPath) ? fs.lstatSync(canonicalPath) : null
    if (canonicalStat?.isSymbolicLink()) {
      localErrors.push(`${canonicalLabel} current ${canonicalRel} 不得是 symlink`)
    } else if (canonicalStat?.isFile() && canonicalStat.nlink > 1) {
      localErrors.push(`${canonicalLabel} current ${canonicalRel} 不接受 hardlink`)
    } else if (!canonicalStat || !canonicalStat.isFile()) {
      localErrors.push(`${canonicalLabel} 找不到 current ${canonicalRel}`)
    } else if (isObject(canonical)
      && (sha256File(canonicalPath) !== canonical.sha256 || canonicalStat.size !== canonical.bytes)) {
      localErrors.push(`${canonicalLabel} 已漂移：${canonicalRel}`)
    }
    errors.push(...localErrors)
    if (chainLedgerValid && chain.every((entry) => entry.valid) && !localErrors.length && !invalidScopes.has(scope)) {
      adaptedScopes.add(scope)
    }
  }
  return adaptedScopes
}

function validateRecordingTextTargetList(targets, label, errors) {
  if (!Array.isArray(targets) || !targets.length) {
    errors.push(`${label} 必須是非空 array`)
    return
  }
  const seen = new Set()
  for (const [index, target] of targets.entries()) {
    const targetLabel = `${label}[${index}]`
    if (!isObject(target)) {
      errors.push(`${targetLabel} 必須是 object`)
      continue
    }
    exactKeys(target, ['kind', 'rel', 'sha256', 'bytes'], targetLabel, errors)
    if (target.kind !== 'text'
      || !textIsReady(target.rel)
      || path.posix.isAbsolute(target.rel) || target.rel.includes('\\')
      || path.posix.normalize(target.rel) !== target.rel || target.rel === '..'
      || !/^[a-f0-9]{64}$/i.test(String(target.sha256 ?? ''))
      || !Number.isInteger(target.bytes) || target.bytes < 0) {
      errors.push(`${targetLabel} 必須是含合法指紋的 canonical text target`)
      continue
    }
    if (seen.has(target.rel)) errors.push(`${targetLabel}.rel 重複：${target.rel}`)
    seen.add(target.rel)
  }
}

function recordingSameRelSet(left, right) {
  if (!Array.isArray(left) || !Array.isArray(right)) return false
  const a = left.map((target) => target?.rel).sort()
  const b = right.map((target) => target?.rel).sort()
  return a.length === b.length && a.every((rel, index) => rel === b[index])
}

function validateRecordingTextCorrections({ binding, episodeDir, errors }) {
  if (binding.post_record_text_corrections === undefined) return new Set()
  if (!Array.isArray(binding.post_record_text_corrections)) {
    errors.push('recording-binding.json post_record_text_corrections 必須是陣列')
    return new Set()
  }
  const chains = new Map()
  const targetOwners = new Map()
  for (const [index, correction] of binding.post_record_text_corrections.entries()) {
    const label = `recording-binding.post_record_text_corrections[${index}]`
    const localErrors = []
    if (!isObject(correction)) {
      errors.push(`${label} 必須是 object`)
      continue
    }
    const correctionId = correction.correction_id
    if (typeof correctionId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{2,127}$/.test(correctionId)) {
      localErrors.push(`${label}.correction_id 不合法`)
    }
    const chain = typeof correctionId === 'string' ? (chains.get(correctionId) ?? []) : []
    const previous = chain.at(-1)
    exactKeys(
      correction,
      previous ? RECORDING_TEXT_CORRECTION_REVISION_KEYS : RECORDING_TEXT_CORRECTION_ROOT_KEYS,
      previous ? `${label} revision receipt` : `${label} root receipt`,
      localErrors,
    )
    const revision = previous ? correction.revision : 1
    if (previous) {
      if (!Number.isInteger(correction.revision) || correction.revision !== previous.revision + 1) {
        localErrors.push(`${label}.revision chain 版本必須是 ${previous.revision + 1}`)
      }
      if (correction.supersedes_receipt_sha256 !== recordingTextCorrectionReceiptSha256(previous.entry)) {
        localErrors.push(`${label}.supersedes_receipt_sha256 不一致，text correction revision chain 斷裂`)
      }
    }
    if (correction.claim_mode !== RECORDING_TEXT_CORRECTION_CLAIM_MODE) {
      localErrors.push(`${label}.claim_mode 必須是 ${RECORDING_TEXT_CORRECTION_CLAIM_MODE}`)
    }
    for (const field of ['reason', 'accepted_at']) {
      if (!textIsReady(correction[field])) localErrors.push(`${label}.${field} 未完成`)
    }
    validateRecordingTextTargetList(correction.old_targets, `${label}.old_targets`, localErrors)
    validateRecordingTextTargetList(correction.current_targets, `${label}.current_targets`, localErrors)
    if (Array.isArray(correction.old_targets) && Array.isArray(correction.current_targets)) {
      if (!recordingSameRelSet(correction.old_targets, correction.current_targets)) {
        localErrors.push(`${label} old/current target rels 必須完全相同`)
      }
      const rels = new Set(correction.old_targets.map((target) => target?.rel).filter(Boolean))
      const expectedOld = binding.targets.filter((target) => isObject(target)
        && target.kind === 'text' && rels.has(target.rel))
      if (!expectedOld.length || expectedOld.length !== rels.size
        || !recordingTargetSetMatches(correction.old_targets, expectedOld)) {
        localErrors.push(`${label}.old_targets 必須精確等於原錄音 binding baseline`)
      }
      if (!previous && recordingTargetSetMatches(correction.old_targets, correction.current_targets)) {
        localErrors.push(`${label} 沒有真實 text drift，不需要 receipt`)
      }
      if (!previous) {
        for (const rel of rels) {
          const owner = targetOwners.get(rel)
          if (owner) localErrors.push(`${label} target 重疊：${rel} 已屬於 ${owner}`)
          else targetOwners.set(rel, correctionId)
        }
      } else {
        if (!recordingSameRelSet(previous.entry.current_targets, correction.current_targets)) {
          localErrors.push(`${label} revision 不得擴張或縮減 target set`)
        }
        if (recordingTargetSetMatches(previous.entry.current_targets, correction.current_targets)) {
          localErrors.push(`${label} revision ${revision} 沒有 current text 變更`)
        }
      }
    }

    validateRecordingReceiptFile({
      receipt: correction.correction_note,
      episodeDir,
      label: `${label}.correction_note`,
      errors: localErrors,
      extensions: ['.md', '.json'],
    })
    if (!Array.isArray(correction.authority_artifacts) || !correction.authority_artifacts.length) {
      localErrors.push(`${label}.authority_artifacts 至少一筆`)
    } else {
      const authorityRels = new Set()
      for (const [authorityIndex, authority] of correction.authority_artifacts.entries()) {
        const authorityLabel = `${label}.authority_artifacts[${authorityIndex}]`
        validateRecordingReceiptFile({
          receipt: authority,
          episodeDir,
          label: authorityLabel,
          errors: localErrors,
          extensions: ['.md', '.json'],
        })
        if (isObject(authority) && authorityRels.has(authority.rel)) {
          localErrors.push(`${authorityLabel}.rel 重複：${authority.rel}`)
        }
        if (isObject(authority)) authorityRels.add(authority.rel)
      }
    }
    const reviewEvidenceFile = validateRecordingReceiptFile({
      receipt: correction.review_evidence,
      episodeDir,
      label: `${label}.review_evidence`,
      errors: localErrors,
      extensions: ['.md', '.json'],
    })
    if (chain.some(({ entry: prior }) => prior.review_evidence?.rel === correction.review_evidence?.rel
      || prior.review_evidence?.sha256 === correction.review_evidence?.sha256)) {
      localErrors.push(`${label}.review_evidence 必須在整條 chain 使用唯一 path 與 SHA`)
    }
    const transcriptFile = validateRecordingReceiptFile({
      receipt: correction.transcript,
      episodeDir,
      label: `${label}.transcript`,
      errors: localErrors,
      extensions: ['.srt', '.txt', '.md', '.json'],
      extraKeys: ['anchors'],
    })
    validateRecordingTranscriptAnchors(correction.transcript, transcriptFile, `${label}.transcript`, localErrors)
    const correctionReviewers = correction.reviewers
    if (!Array.isArray(correctionReviewers)
      || correctionReviewers.some((reviewer) => !textIsReady(reviewer))
      || new Set((correctionReviewers ?? []).map(canonicalReviewerIdentity)).size < 2
      || new Set((correctionReviewers ?? []).map(canonicalReviewerIdentity)).size !== correctionReviewers.length) {
      localErrors.push(`${label}.reviewers 至少兩名不同 reviewer`)
    } else if (reviewEvidenceFile) {
      for (const error of recordingTextCorrectionReviewEvidenceErrors({
        evidence: fs.readFileSync(reviewEvidenceFile, 'utf8'),
        reviewers: correctionReviewers,
        correctionId,
        revision,
        claimMode: correction.claim_mode,
        reason: correction.reason,
        oldTargets: correction.old_targets,
        currentTargets: correction.current_targets,
        correctionNote: correction.correction_note,
        authorityArtifacts: correction.authority_artifacts,
        transcript: correction.transcript,
      })) localErrors.push(`${label}.review_evidence ${error}`)
    }
    const controlRels = [
      correction.correction_note?.rel,
      ...(correction.authority_artifacts ?? []).map((artifact) => artifact?.rel),
      correction.review_evidence?.rel,
      correction.transcript?.rel,
    ].filter(Boolean)
    if (new Set(controlRels).size !== controlRels.length) {
      localErrors.push(`${label} correction note/authority/review evidence/transcript 必須是不同檔案`)
    }
    errors.push(...localErrors)
    if (typeof correctionId === 'string') {
      chain.push({ entry: correction, revision, index, label, valid: localErrors.length === 0 })
      chains.set(correctionId, chain)
    }
  }

  let chainLedgerValid = true
  const schema = binding.post_record_text_correction_chain_schema
  const roots = binding.post_record_text_correction_chain_roots
  const heads = binding.post_record_text_correction_chain_heads
  if (binding.post_record_text_corrections.length && schema !== RECORDING_TEXT_CORRECTION_CHAIN_SCHEMA) {
    errors.push(`recording-binding.post_record_text_correction_chain_schema 必須是 ${RECORDING_TEXT_CORRECTION_CHAIN_SCHEMA}`)
    chainLedgerValid = false
  } else if (schema !== undefined && schema !== RECORDING_TEXT_CORRECTION_CHAIN_SCHEMA) {
    errors.push(`recording-binding.post_record_text_correction_chain_schema 不支援：${schema}`)
    chainLedgerValid = false
  }
  if (!Array.isArray(roots)) {
    errors.push('recording-binding.post_record_text_correction_chain_roots root ledger 缺失')
    chainLedgerValid = false
  } else {
    const rootsById = new Map()
    for (const [index, anchor] of roots.entries()) {
      const label = `recording-binding.post_record_text_correction_chain_roots[${index}]`
      if (!isObject(anchor)) {
        errors.push(`${label} 必須是 object`)
        chainLedgerValid = false
        continue
      }
      exactKeys(anchor, RECORDING_TEXT_CORRECTION_CHAIN_ROOT_ANCHOR_KEYS, label, errors)
      if (!textIsReady(anchor.correction_id) || !/^[a-f0-9]{64}$/i.test(String(anchor.root_receipt_sha256 ?? ''))
        || rootsById.has(anchor.correction_id)) {
        errors.push(`${label} correction_id/root_receipt_sha256 不合法或重複`)
        chainLedgerValid = false
      } else rootsById.set(anchor.correction_id, anchor.root_receipt_sha256)
    }
    if (rootsById.size !== chains.size) {
      errors.push('recording-binding text correction root ledger 必須精確涵蓋所有 chain')
      chainLedgerValid = false
    }
    for (const [correctionId, chain] of chains) {
      if (rootsById.get(correctionId) !== recordingTextCorrectionReceiptSha256(chain[0].entry)) {
        errors.push(`recording-binding text correction ${correctionId} chain root anchor 不一致`)
        chainLedgerValid = false
      }
    }
  }
  if (!Array.isArray(heads)) {
    errors.push('recording-binding.post_record_text_correction_chain_heads head ledger 缺失')
    chainLedgerValid = false
  } else {
    const headsById = new Map()
    for (const [index, anchor] of heads.entries()) {
      const label = `recording-binding.post_record_text_correction_chain_heads[${index}]`
      if (!isObject(anchor)) {
        errors.push(`${label} 必須是 object`)
        chainLedgerValid = false
        continue
      }
      exactKeys(anchor, RECORDING_TEXT_CORRECTION_CHAIN_HEAD_ANCHOR_KEYS, label, errors)
      if (!textIsReady(anchor.correction_id) || !/^[a-f0-9]{64}$/i.test(String(anchor.head_receipt_sha256 ?? ''))
        || headsById.has(anchor.correction_id)) {
        errors.push(`${label} correction_id/head_receipt_sha256 不合法或重複`)
        chainLedgerValid = false
      } else headsById.set(anchor.correction_id, anchor.head_receipt_sha256)
    }
    if (headsById.size !== chains.size) {
      errors.push('recording-binding text correction head ledger 必須精確涵蓋所有 chain')
      chainLedgerValid = false
    }
    for (const [correctionId, chain] of chains) {
      if (headsById.get(correctionId) !== recordingTextCorrectionReceiptSha256(chain.at(-1).entry)) {
        errors.push(`recording-binding text correction ${correctionId} chain head anchor 不一致`)
        chainLedgerValid = false
      }
    }
  }

  const correctedTextRels = new Set()
  for (const [correctionId, chain] of chains) {
    const latest = chain.at(-1)
    const localErrors = []
    for (const [targetIndex, target] of (latest?.entry.current_targets ?? []).entries()) {
      const targetLabel = `${latest.label}.current_targets[${targetIndex}]`
      if (!isObject(target) || target.kind !== 'text' || !textIsReady(target.rel)) continue
      const current = resolveEpisodeFile(episodeDir, target.rel, localErrors, targetLabel)
      if (current && (sha256File(current) !== target.sha256 || fs.statSync(current).size !== target.bytes)) {
        localErrors.push(`${targetLabel} current text 已漂移：${target.rel}`)
      }
    }
    errors.push(...localErrors)
    if (chainLedgerValid && chain.every((entry) => entry.valid) && !localErrors.length) {
      for (const target of latest.entry.current_targets) correctedTextRels.add(target.rel)
    }
  }
  return correctedTextRels
}

function collectCurrentRecordingTargets(episodeDir, errors) {
  const targets = []
  for (const rel of ['draft.md', 'title-and-description.md', 'rundown.md', 'research.md']) {
    const file = path.join(episodeDir, rel)
    if (!fs.existsSync(file)) continue
    const stat = fs.lstatSync(file)
    if (stat.isSymbolicLink() || !stat.isFile() || stat.nlink > 1) {
      errors.push(`recording-binding current text target 不得是 symlink/hardlink 且必須是一般檔案：${rel}`)
      continue
    }
    targets.push({ kind: 'text', rel, sha256: sha256File(file), bytes: stat.size })
  }
  targets.push(...collectRecordingCards(episodeDir, episodeDir, errors, 'recording-binding'))
  return targets
}

function validateRecordingBinding({ episodeDir, podcastDir, expectedEpisode, errors }) {
  const bindingPath = path.join(episodeDir, 'recording-binding.json')
  if (!fs.existsSync(bindingPath)) return
  let binding
  try {
    binding = JSON.parse(fs.readFileSync(bindingPath, 'utf8'))
  } catch (error) {
    errors.push(`recording-binding.json 不是合法 JSON：${error.message}`)
    return
  }
  if (!isObject(binding)) {
    errors.push('recording-binding.json 必須是 object')
    return
  }
  if (episodeNumber(binding.episode) !== expectedEpisode) {
    errors.push(`recording-binding.json episode 必須是 EP${expectedEpisode}`)
  }

  const audio = binding.audio
  if (
    !isObject(audio) ||
    !textIsReady(audio.rel) ||
    !/^[a-f0-9]{64}$/i.test(String(audio.sha256 ?? '')) ||
    !Number.isInteger(audio.bytes) ||
    audio.bytes < 0
  ) {
    errors.push('recording-binding.json audio 必須含 rel、64 位 sha256 與非負整數 bytes')
  } else {
    const audioCandidate = path.resolve(podcastDir, audio.rel)
    const realPodcastDir = fs.realpathSync(podcastDir)
    const realEpisodeDir = fs.realpathSync(episodeDir)
    if (!inside(podcastDir, audioCandidate) || !fs.existsSync(audioCandidate)) {
      errors.push(`recording-binding 音檔不存在：${audio.rel}`)
    } else {
      const realAudio = fs.realpathSync(audioCandidate)
      if (!inside(realPodcastDir, realAudio) || !inside(realEpisodeDir, realAudio) || !fs.statSync(realAudio).isFile()) {
        errors.push(`recording-binding 音檔逃出本集或不是一般檔案：${audio.rel}`)
      } else {
        if (sha256File(realAudio) !== audio.sha256) errors.push(`recording-binding 音檔被換過：${audio.rel}`)
        if (fs.statSync(realAudio).size !== audio.bytes) {
          errors.push(`recording-binding 音檔 bytes 不一致：${audio.rel}`)
        }
      }
    }
  }

  if (!Array.isArray(binding.targets)) {
    errors.push('recording-binding.json targets 必須是陣列')
    return
  }
  const adaptedScopes = validateRecordingAdaptations({ binding, episodeDir, podcastDir, errors })
  const correctedTextRels = validateRecordingTextCorrections({ binding, episodeDir, errors })
  const targetRels = new Set()
  for (const [index, target] of binding.targets.entries()) {
    const label = `recording-binding.targets[${index}]`
    if (!isObject(target) || !['text', 'card_html', 'card_image'].includes(target.kind)
      || !textIsReady(target.rel) || !/^[a-f0-9]{64}$/i.test(String(target.sha256 ?? ''))
      || !Number.isInteger(target.bytes) || target.bytes < 0) {
      errors.push(`${label} 必須含 kind/rel/64 位 sha256/非負整數 bytes`)
      continue
    }
    exactKeys(target, ['kind', 'rel', 'sha256', 'bytes'], label, errors)
    if (path.posix.isAbsolute(target.rel) || target.rel.includes('\\')
      || path.posix.normalize(target.rel) !== target.rel || target.rel === '..') {
      errors.push(`${label}.rel 必須是 canonical episode relative path：${target.rel}`)
      continue
    }
    if (targetRels.has(target.rel)) errors.push(`${label}.rel 重複：${target.rel}`)
    targetRels.add(target.rel)
    if (adaptedScopes.size && [...adaptedScopes].some((scope) => recordingScopeCovers(scope, target.rel))) {
      continue
    }
    if (target.kind === 'text' && correctedTextRels.has(target.rel)) continue
    const current = resolveEpisodeFile(episodeDir, target.rel, errors, label)
    if (current && (sha256File(current) !== target.sha256 || fs.statSync(current).size !== target.bytes)) {
      errors.push(`${label} 內容已漂移：${target.rel}`)
    }
  }
  for (const required of ['draft.md', 'title-and-description.md']) {
    if (!targetRels.has(required)) errors.push(`recording-binding.targets 缺 ${required}`)
  }
  let excludedPaths = []
  if (binding.out_of_scope !== null && binding.out_of_scope !== undefined) {
    if (!isObject(binding.out_of_scope)
      || !Array.isArray(binding.out_of_scope.paths)
      || binding.out_of_scope.paths.some((rel) => !textIsReady(rel) || path.isAbsolute(rel))) {
      errors.push('recording-binding.out_of_scope.paths 必須是 episode 內相對路徑陣列')
    } else {
      excludedPaths = binding.out_of_scope.paths
    }
  }
  const excluded = (rel) => excludedPaths.some((scope) => recordingScopeCovers(scope, rel))
  for (const target of collectCurrentRecordingTargets(episodeDir, errors)) {
    if (excluded(target.rel) || targetRels.has(target.rel)) continue
    if ([...adaptedScopes].some((scope) => recordingScopeCovers(scope, target.rel))) continue
    if (target.kind === 'text' && correctedTextRels.has(target.rel)) continue
    errors.push(`recording-binding current target 綁定後新增、未列入 adaptation：${target.rel}`)
  }
}

export function expectedHandoffArtifacts(episodeDir) {
  const files = walkFiles(episodeDir)
  const selected = files.filter((file) => {
    const base = path.basename(file)
    if (base === 'draft.md' || base === 'title-and-description.md' || base === 'caption.md') return true
    if (base === 'shorts.json') return true
    if (base === 'recording-binding.json') return true
    if (base === VOICE_05_CANDIDATE_REL) return true
    if (isFinalTranscriptArtifact(base)) return true
    return /\.html?$/iu.test(base)
  })
  return selected
    .map((file) => ({
      rel: path.relative(episodeDir, file).split(path.sep).join('/'),
      sha256: sha256File(file),
    }))
    .sort((a, b) => a.rel.localeCompare(b.rel))
}

export function isFinalTranscriptArtifact(rel) {
  if (typeof rel !== 'string') return false
  const base = path.basename(rel)
  if (base.includes('標註版')) return false
  return /逐字稿.*\.(?:md|txt)$/iu.test(base) || /\.srt$/iu.test(base)
}

export function detectHandoffTopicSignals(artifacts, episodeDir) {
  const text = artifacts
    .filter((artifact) => /\.(?:md|txt|srt|html?|json)$/i.test(artifact.rel))
    .filter((artifact) => !['recording-binding.json', VOICE_05_CANDIDATE_REL].includes(path.basename(artifact.rel)))
    .map((artifact) => fs.readFileSync(path.join(episodeDir, artifact.rel), 'utf8'))
    .join('\n')
  return topicSignalsFromText(text)
}

function validateEvidenceSources(brief, episodeDir, podcastDir, errors) {
  for (const [index, evidence] of brief.evidence.entries()) {
    const source = evidence.source.trim()
    if (/^https:\/\//i.test(source)) continue
    const rel = source.split('#')[0]
    const candidates = [path.resolve(episodeDir, rel), path.resolve(podcastDir, rel)]
    const realPodcastDir = fs.realpathSync(podcastDir)
    const found = candidates.some((candidate) => {
      if (!inside(podcastDir, candidate) || !fs.existsSync(candidate)) return false
      try {
        const realCandidate = fs.realpathSync(candidate)
        return inside(realPodcastDir, realCandidate) && fs.statSync(realCandidate).isFile()
      } catch {
        return false
      }
    })
    if (!found) {
      errors.push(`evidence[${index}].source 找不到：${source}`)
    }
  }
}

function anchorPathAllowed(id, rel) {
  if (id === 'AUD-02' || id === 'MEAS-01') return rel === 'audience-brief.json'
  const base = path.basename(rel)
  if (rel === 'audience-brief.json' || base === 'recording-binding.json') return false
  if (id.startsWith('VIS-')) return /\.html?$/iu.test(rel) || path.basename(rel) === 'caption.md'
  if (id === 'VOICE-05') {
    return ['draft.md', 'title-and-description.md', 'caption.md', 'shorts.json'].includes(base) ||
      /\.html?$/iu.test(rel) ||
      isFinalTranscriptArtifact(rel)
  }
  if (id.startsWith('VOICE-') || id === 'READ-01') {
    return isFinalTranscriptArtifact(rel)
  }
  return rel === 'draft.md' ||
    rel === 'title-and-description.md' ||
    /\.html?$/iu.test(rel) ||
    path.basename(rel) === 'caption.md' ||
    rel === 'shorts.json' ||
    isFinalTranscriptArtifact(rel)
}

function isCanonicalReviewFileRel(rel) {
  return typeof rel === 'string' &&
    !path.posix.isAbsolute(rel) &&
    path.posix.normalize(rel) === rel &&
    rel.startsWith(REVIEW_DIR) &&
    rel.length > REVIEW_DIR.length
}

function validateReviewFileRef(ref, { episodeDir, label, errors }) {
  if (!exactKeys(ref, ['rel', 'sha256'], label, errors)) return null
  if (!isCanonicalReviewFileRel(ref.rel)) {
    errors.push(`${label}.rel 必須是 ${REVIEW_DIR} 內的 canonical path，不得含 . 或 .. 路徑段`)
    return null
  }
  const target = resolveEpisodeFile(episodeDir, ref.rel, errors, label)
  if (!target) return null
  const actual = sha256File(target)
  if (ref.sha256 !== actual) errors.push(`${label}.sha256 與 current ${ref.rel} 不符`)
  return { target, actual }
}

function validateVoice05FileRef(ref, { episodeDir, label, errors, expectedRel = null }) {
  if (!exactKeys(ref, ['rel', 'sha256'], label, errors)) return null
  if (typeof ref.rel !== 'string' || (expectedRel ? ref.rel !== expectedRel : !isCanonicalReviewFileRel(ref.rel))) {
    errors.push(expectedRel
      ? `${label}.rel 必須是 ${expectedRel}`
      : `${label}.rel 必須是 ${VOICE_05_RECEIPT_DIR} 內的 canonical path，不得含 . 或 .. 路徑段`)
    return null
  }
  if (!expectedRel && !ref.rel.endsWith('.json')) {
    errors.push(`${label}.rel 必須是 structured JSON receipt`)
    return null
  }
  const target = resolveEpisodeFile(episodeDir, ref.rel, errors, label)
  if (!target) return null
  const actual = sha256File(target)
  if (ref.sha256 !== actual) errors.push(`${label}.sha256 與 current ${ref.rel} 不符`)
  return { target, actual }
}

function readJsonForValidation(file, label, errors) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (error) {
    errors.push(`${label} 不是合法 JSON：${error.message}`)
    return null
  }
}

function validateVoice05Section(section, {
  expectedEpisode,
  episodeDir,
  reviewSubjectSha,
  signoffReviewers,
  errors,
}) {
  if (expectedEpisode < VOICE_05_SINCE_EPISODE) {
    if (section !== null) errors.push(`EP${expectedEpisode} 早於 VOICE-05 生效集數，voice_05 必須是 null`)
    return { candidateCount: 0 }
  }
  if (!exactKeys(section, ['candidate_manifest', 'reviewer_receipts'], 'voice_05', errors)) {
    return { candidateCount: 0 }
  }

  const manifestRef = validateVoice05FileRef(section.candidate_manifest, {
    episodeDir,
    label: 'voice_05.candidate_manifest',
    errors,
    expectedRel: VOICE_05_CANDIDATE_REL,
  })
  const manifest = manifestRef
    ? readJsonForValidation(manifestRef.target, 'voice_05.candidate_manifest', errors)
    : null

  if (!Array.isArray(section.reviewer_receipts)) {
    errors.push('voice_05.reviewer_receipts 必須是陣列')
    return { candidateCount: manifest?.candidates?.length ?? 0 }
  }
  const receiptRels = section.reviewer_receipts.map((ref) => ref?.rel)
  if (new Set(receiptRels).size !== receiptRels.length) {
    errors.push('voice_05.reviewer_receipts 不得重複使用同一檔案')
  }
  const receipts = []
  for (const [index, ref] of section.reviewer_receipts.entries()) {
    const checked = validateVoice05FileRef(ref, {
      episodeDir,
      label: `voice_05.reviewer_receipts[${index}]`,
      errors,
    })
    if (!checked) continue
    const parsed = readJsonForValidation(checked.target, `voice_05.reviewer_receipts[${index}]`, errors)
    if (parsed) receipts.push(parsed)
  }

  if (manifestRef) {
    const handoff = validateVoice05Handoff({
      episodeDir,
      manifest,
      reviewerReceipts: receipts,
      expectedReviewSubjectSha256: reviewSubjectSha,
      requiredReviewerCount: 2,
    })
    for (const error of handoff.errors) errors.push(`VOICE-05: ${error}`)
  }

  const expectedPeople = Array.isArray(signoffReviewers)
    ? signoffReviewers
      .filter((reviewer) => textIsReady(reviewer?.name) && textIsReady(reviewer?.model))
      .map((reviewer) => ({
        name: canonicalReviewerIdentity(reviewer.name),
        model: canonicalReviewerIdentity(reviewer.model),
      }))
      .sort((a, b) => a.name.localeCompare(b.name) || a.model.localeCompare(b.model))
    : []
  const receiptPeople = receipts
    .filter((receipt) => textIsReady(receipt?.reviewer?.name) && textIsReady(receipt?.reviewer?.model))
    .map((receipt) => ({
      name: canonicalReviewerIdentity(receipt.reviewer.name),
      model: canonicalReviewerIdentity(receipt.reviewer.model),
    }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.model.localeCompare(b.model))
  if (JSON.stringify(receiptPeople) !== JSON.stringify(expectedPeople)) {
    errors.push('voice_05 structured receipts 的 reviewer name/model 必須精確對應 signoff.reviewers')
  }
  return { candidateCount: manifest?.candidates?.length ?? 0 }
}

function reviewSectionBody(text, startHeading, endPattern) {
  const start = text.indexOf(startHeading)
  if (start === -1) return ''
  const after = text.slice(start + startHeading.length)
  const end = after.search(endPattern)
  return (end === -1 ? after : after.slice(0, end)).trim()
}

function validateReviewers(reviewers, episodeDir, errors, reviewSubjectSha) {
  if (!Array.isArray(reviewers)) {
    errors.push('reviewers 必須是陣列')
    return
  }
  const names = new Set()
  const initialPaths = new Set()
  const crossPaths = new Set()
  const parsed = []
  for (const [index, reviewer] of reviewers.entries()) {
    const label = `reviewers[${index}]`
    if (!exactKeys(
      reviewer,
      ['name', 'role', 'model', 'reviewed_at', 'review_subject_sha256', 'initial_review', 'cross_review', 'decision', 'unresolved'],
      label,
      errors,
    )) continue
    for (const field of ['name', 'role', 'model']) {
      if (!textIsReady(reviewer[field])) errors.push(`${label}.${field} 未完成`)
    }
    if (typeof reviewer.reviewed_at !== 'string' || Number.isNaN(Date.parse(reviewer.reviewed_at))) {
      errors.push(`${label}.reviewed_at 必須是可解析時間`)
    }
    if (reviewer.decision !== 'pass') errors.push(`${label}.decision 必須是 pass`)
    if (reviewer.review_subject_sha256 !== reviewSubjectSha) {
      errors.push(`${label}.review_subject_sha256 與 current review subject 不一致`)
    }
    if (!Array.isArray(reviewer.unresolved) || reviewer.unresolved.length !== 0) {
      errors.push(`${label}.unresolved 必須是空陣列；有未解 finding 不得簽 PASS`)
    }
    if (textIsReady(reviewer.name)) {
      const canonicalName = canonicalReviewerIdentity(reviewer.name)
      if (canonicalName) names.add(canonicalName)
      else errors.push(`${label}.name 正規化後不得為空`)
    }

    const initial = validateReviewFileRef(reviewer.initial_review, {
      episodeDir,
      label: `${label}.initial_review`,
      errors,
    })
    if (!isObject(reviewer.cross_review)) {
      errors.push(`${label}.cross_review 必須是 object`)
      continue
    }
    if (!exactKeys(
      reviewer.cross_review,
      ['rel', 'sha256', 'peer_initial_reviews'],
      `${label}.cross_review`,
      errors,
    )) continue
    const cross = validateReviewFileRef(
      { rel: reviewer.cross_review.rel, sha256: reviewer.cross_review.sha256 },
      { episodeDir, label: `${label}.cross_review`, errors },
    )
    if (reviewer.initial_review?.rel) initialPaths.add(reviewer.initial_review.rel)
    if (reviewer.cross_review?.rel) crossPaths.add(reviewer.cross_review.rel)
    parsed.push({ reviewer, label, initial, cross })
  }
  if (names.size < 2) errors.push('reviewers 至少兩名不同 reviewer；不得 solo')
  if (initialPaths.size !== reviewers.length) errors.push('每名 reviewer 必須有不同 initial_review 原文檔')
  if (crossPaths.size !== reviewers.length) errors.push('每名 reviewer 必須有不同 cross_review 原文檔')

  const allInitialRefs = parsed
    .filter((entry) => entry.initial)
    .map((entry) => ({ rel: entry.reviewer.initial_review.rel, sha256: entry.initial.actual }))
  for (const entry of parsed) {
    if (!entry.initial || !entry.cross) continue
    const name = entry.reviewer.name
    const initialText = fs.readFileSync(entry.initial.target, 'utf8')
    const crossText = fs.readFileSync(entry.cross.target, 'utf8')
    if (
      initialText.length < 120 ||
      !initialText.includes(`REVIEWER: ${name}`) ||
      !initialText.includes('## Findings') ||
      !initialText.includes(`REVIEW_SUBJECT_SHA256: ${reviewSubjectSha}`)
    ) {
      errors.push(`${entry.label}.initial_review 必須含 REVIEWER、review subject、## Findings，且至少 120 字元`)
    }
    const expectedPeers = allInitialRefs
      .filter((ref) => ref.rel !== entry.reviewer.initial_review.rel)
      .sort((a, b) => a.rel.localeCompare(b.rel))
    const actualPeers = Array.isArray(entry.reviewer.cross_review.peer_initial_reviews)
      ? entry.reviewer.cross_review.peer_initial_reviews
      : []
    for (const [peerIndex, peer] of actualPeers.entries()) {
      exactKeys(peer, ['rel', 'sha256'], `${entry.label}.cross_review.peer_initial_reviews[${peerIndex}]`, errors)
    }
    if (JSON.stringify(actualPeers) !== JSON.stringify(expectedPeers)) {
      errors.push(`${entry.label}.cross_review.peer_initial_reviews 必須精確涵蓋其他 reviewer 的 initial review hash`)
    }
    for (const token of [
      `REVIEWER: ${name}`,
      `REVIEW_SUBJECT_SHA256: ${reviewSubjectSha}`,
      '## Concede',
      '## Refute',
      `SIGN-OFF: ${name} | PASS | unresolved=none`,
      ...expectedPeers.map((peer) => peer.sha256),
    ]) {
      if (!crossText.includes(token)) errors.push(`${entry.label}.cross_review 缺原文標記：${token}`)
    }
    const concede = reviewSectionBody(crossText, '## Concede', /\n## Refute/)
    const refute = reviewSectionBody(crossText, '## Refute', /\nSIGN-OFF:/)
    if (!textIsReady(concede) || concede.length < 12) errors.push(`${entry.label}.cross_review 的 Concede 沒有實質正文`)
    if (!textIsReady(refute) || refute.length < 12) errors.push(`${entry.label}.cross_review 的 Refute 沒有實質正文`)
  }
}

export function validateAudienceSignoff(signoff, { brief, expectedEpisode, episodeDir, podcastDir }) {
  const errors = []
  const reviewDirectoryViolations = findReviewDirectoryViolations(episodeDir)
  for (const violation of reviewDirectoryViolations) {
    errors.push(`reviews/ 只允許 .md/.json review 證據，且不得藏 public artifact 或 symlink：${violation.rel}（${violation.reason}）`)
  }
  if (reviewDirectoryViolations.some((violation) =>
    violation.rel === '.' && (
      violation.reason === 'episode-root-symlink' ||
      violation.reason === 'episode-root-not-directory' ||
      violation.reason.startsWith('filesystem-error:')
    ))) {
    return { ok: false, errors, requiredIds: [], detectedOutputs: [] }
  }
  if (!exactKeys(signoff, SIGNOFF_KEYS, 'audience-tone-signoff.json', errors)) {
    return { ok: false, errors }
  }
  if (signoff.schema_version !== AUDIENCE_SIGNOFF_SCHEMA) {
    errors.push(`schema_version 必須是 ${AUDIENCE_SIGNOFF_SCHEMA}`)
  }
  if (episodeNumber(signoff.episode) !== expectedEpisode) errors.push(`episode 必須是 EP${expectedEpisode}`)

  const briefPath = path.join(episodeDir, 'audience-brief.json')
  const currentBriefHash = sha256File(briefPath)
  if (signoff.brief_sha256 !== currentBriefHash) {
    errors.push(`brief_sha256 與目前 audience-brief.json 不符；目前應為 ${currentBriefHash}`)
  }

  let expectedArtifacts
  try {
    expectedArtifacts = expectedHandoffArtifacts(episodeDir)
  } catch (error) {
    if (!(error instanceof AudienceArtifactOperationalError)) throw error
    errors.push(`current artifact discovery operational failure：${error.message}`)
    return { ok: false, errors, requiredIds: [], detectedOutputs: [] }
  }
  const requiredNames = new Set(['draft.md', 'title-and-description.md', 'recording-binding.json'])
  if (expectedEpisode >= VOICE_05_SINCE_EPISODE) requiredNames.add(VOICE_05_CANDIDATE_REL)
  for (const rel of requiredNames) {
    if (!expectedArtifacts.some((artifact) => artifact.rel === rel)) errors.push(`handoff 缺必要公開稿：${rel}`)
  }
  if (!expectedArtifacts.some((artifact) => isFinalTranscriptArtifact(artifact.rel))) {
    errors.push('handoff 缺最終逐字稿或 SRT；只綁口播 draft 不足以代表剪輯後內容')
  }
  if (!Array.isArray(signoff.artifacts)) {
    errors.push('artifacts 必須是陣列')
  } else {
    for (const [index, artifact] of signoff.artifacts.entries()) {
      exactKeys(artifact, ['rel', 'sha256'], `artifacts[${index}]`, errors)
    }
    if (JSON.stringify(signoff.artifacts) !== JSON.stringify(expectedArtifacts)) {
      errors.push('artifacts 必須精確涵蓋目前 draft／title／binding／最終逐字稿或 SRT／caption／shorts／HTML，且 SHA-256 全部一致')
    }
  }

  let detectedOutputs
  try {
    detectedOutputs = detectEpisodeOutputs(episodeDir)
  } catch (error) {
    if (!(error instanceof AudienceArtifactOperationalError)) throw error
    errors.push(`current artifact discovery operational failure：${error.message}`)
    return { ok: false, errors, requiredIds: [], detectedOutputs: [] }
  }
  const planned = new Set(brief.planned_outputs ?? [])
  for (const output of detectedOutputs) {
    if (!planned.has(output)) errors.push(`已產出 ${output}，但 audience brief 的 planned_outputs 未宣告`)
  }
  validateEvidenceSources(brief, episodeDir, podcastDir, errors)

  const detectedTopics = detectHandoffTopicSignals(expectedArtifacts, episodeDir)
  if (detectedTopics.performance && brief.conditional_topics.performance?.applies !== true) {
    errors.push('current 成品出現績效／追蹤報酬命題，但 performance.applies=false')
  }
  if (detectedTopics.valuation && brief.conditional_topics.valuation?.applies !== true) {
    errors.push('current 成品出現估值／便宜貴命題，但 valuation.applies=false')
  }

  const requiredIds = requiredReviewIds(brief, detectedOutputs, detectedTopics)
  const currentReviewSubjectSha = reviewSubjectSha256({
    briefSha256: currentBriefHash,
    artifacts: expectedArtifacts,
    requiredIds,
  })
  if (signoff.review_subject_sha256 !== currentReviewSubjectSha) {
    errors.push(`review_subject_sha256 與 current brief／artifacts／gate set 不一致；目前應為 ${currentReviewSubjectSha}`)
  }
  validateReviewers(signoff.reviewers, episodeDir, errors, currentReviewSubjectSha)
  validateRecordingBinding({ episodeDir, podcastDir, expectedEpisode, errors })
  const voice05 = validateVoice05Section(signoff.voice_05, {
    expectedEpisode,
    episodeDir,
    reviewSubjectSha: currentReviewSubjectSha,
    signoffReviewers: signoff.reviewers,
    errors,
  })

  const checks = Array.isArray(signoff.checks) ? signoff.checks : []
  const actualIds = []
  for (const [index, check] of checks.entries()) {
    if (!exactKeys(check, ['id', 'decision', 'finding', 'anchors'], `checks[${index}]`, errors)) continue
    actualIds.push(check.id)
    if (!ALL_REVIEW_IDS.has(check.id)) errors.push(`checks[${index}].id 未知：${String(check.id)}`)
    if (check.decision !== 'pass') errors.push(`checks.${check.id}.decision 必須是 pass；fail/na 不得出貨`)
    if (!textIsReady(check.finding)) errors.push(`checks.${check.id}.finding 未填具體結論`)
    if (!Array.isArray(check.anchors) || (!check.anchors.length && !(check.id === 'VOICE-05' && voice05.candidateCount === 0))) {
      errors.push(`checks.${check.id}.anchors 至少一筆`)
      continue
    }
    if (check.id === 'VOICE-05' && check.anchors.length === 0) continue
    let hasAllowedAnchor = false
    for (const [anchorIndex, anchor] of check.anchors.entries()) {
      if (!exactKeys(anchor, ['rel', 'quote'], `checks.${check.id}.anchors[${anchorIndex}]`, errors)) continue
      const allowedRel = anchor.rel === 'audience-brief.json' || expectedArtifacts.some((artifact) => artifact.rel === anchor.rel)
      if (!allowedRel) {
        errors.push(`checks.${check.id}.anchors[${anchorIndex}].rel 不在已綁 artifact：${anchor.rel}`)
        continue
      }
      const target = resolveEpisodeFile(episodeDir, anchor.rel, errors, `checks.${check.id}.anchor`)
      if (!target) continue
      if (!textIsReady(anchor.quote)) {
        errors.push(`checks.${check.id}.anchors[${anchorIndex}].quote 未完成`)
        continue
      }
      const source = fs.readFileSync(target, 'utf8')
      if (!source.includes(anchor.quote)) {
        errors.push(`checks.${check.id}.anchors[${anchorIndex}] quote 在 ${anchor.rel} 找不到`)
        continue
      }
      if (anchorPathAllowed(check.id, anchor.rel)) hasAllowedAnchor = true
    }
    if (!hasAllowedAnchor) errors.push(`checks.${check.id} 沒有符合該 gate surface 的 anchor`)
  }
  if (new Set(actualIds).size !== actualIds.length) errors.push('checks 不得有重複 ID')
  if (JSON.stringify([...actualIds].sort()) !== JSON.stringify([...requiredIds].sort())) {
    errors.push(`checks 必須精確等於 ${requiredIds.join('/')}；實為 ${actualIds.join('/') || '空'}`)
  }

  return {
    ok: errors.length === 0,
    errors,
    requiredIds,
    detectedOutputs,
    voice05CandidateCount: voice05.candidateCount,
  }
}

export function readBriefFile(episodeDir) {
  const file = path.join(episodeDir, 'audience-brief.json')
  if (!fs.existsSync(file)) throw new Error(`缺 ${path.basename(episodeDir)}/audience-brief.json`)
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}

export function readSignoffFile(episodeDir) {
  const file = path.join(episodeDir, 'audience-tone-signoff.json')
  if (!fs.existsSync(file)) throw new Error(`缺 ${path.basename(episodeDir)}/audience-tone-signoff.json`)
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}
