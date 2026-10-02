#!/usr/bin/env node
// check-card-process.mjs — §Z 矩陣裡「只能靠人」那幾條的收據制 gate（2026-08-04）
//
// 為什麼是收據不是 checklist：
//   這個 repo 已經有 §F 圖卡自檢 checklist，照樣漏。Qwen 2026-08-02 的診斷是
//   「checklist 在產出**之後**跑，作者已經做完所有決策，打勾只是回憶確認」。
//   2026-08-02 一輪內違反 9 條白紙黑字的規範，8 條靠用戶的眼睛抓到，
//   同一輪裡**有 gate 的規則一條都沒被違反**。
//
// 所以這支不問「你有沒有做」，問「做了什麼」——每一項要填**具體內容**，
// 而且收據綁卡 HTML 的 sha256，HTML 一改就失效，跟 check-visual-signoff 同型。
//
// 反橡皮圖章：
//   - audited 必須列出**真的存在的路徑**，且至少一條；只寫「有查」不算
//   - reviewers 至少兩個不同名字（鐵律 7：設計／文案定案不得 solo）
//   - structured item 的 status 只接受 pass／blocked／n_a；blocked 一律讓整份收據 FAIL
//   - 每一項的 note 要嘛寫發現、要嘛明寫 none；空 note 一律 FAIL
//   - EP47 以前 legacy 字串只相容讀取並明印警告；EP48 起拒收
//
// 用法：
//   node tools/check-card-process.mjs ep42                      # 驗
//   node tools/check-card-process.mjs ep42 --scope 循環融資 --init  # 產空白收據範本
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

import {
  AUDIENCE_GATE_SINCE_EPISODE,
  CAROUSEL_SCOPE_BINDING_SINCE_EPISODE,
  carouselAudienceForScope,
  discoverEpisodeArtifactRels,
  isCarouselArtifactRel,
  readBriefFile,
  validateAudienceBrief,
} from './lib/audience-tone-contract.mjs'
import {
  artifactPaths,
  cardRoleProjectionFromArtifacts,
  normalizeArtifactRel,
} from './lib/card-role-projection.mjs'
import { hasBoundSourceFreeze, readActiveBoundMethodSnapshots } from './lib/bound-method-snapshots.mjs'
import { DRAFT_MARKER, FIRST_GENERIC_RELEASE_EPISODE, RELEASE_RECEIPT, releaseMarker } from './lib/friday-release-markers.mjs'

const podcastDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const epArg = process.argv[2]
if (!epArg || !/^ep\d+$/i.test(epArg)) { console.error('用法：node tools/check-card-process.mjs ep42 [--scope <系列> --init]'); process.exit(2) }
const epDir = path.join(podcastDir, epArg)
if (!fs.existsSync(epDir)) { console.error(`找不到 ${epArg}/`); process.exit(2) }
const inside = (root, target) => {
  const rel = path.relative(root, target)
  return rel === '' || (!rel.startsWith(`..${path.sep}`) && rel !== '..' && !path.isAbsolute(rel))
}
const realPodcastDir = fs.realpathSync(podcastDir)
const realEpDir = fs.realpathSync(epDir)
if (!inside(realPodcastDir, realEpDir) || !fs.statSync(realEpDir).isDirectory()) {
  console.error(`REFUSE: ${epArg} 經 symlink 解析到 podcast/ 外或不是目錄`)
  process.exit(2)
}
const episode = Number(String(epArg).replace(/\D/g, '')) || 0
const audienceGateApplies = episode >= AUDIENCE_GATE_SINCE_EPISODE
const arg = (n) => { const i = process.argv.indexOf(n); return i !== -1 ? process.argv[i + 1] : null }
const scope = arg('--scope')
const receiptPath = path.join(epDir, 'card-process-receipt.json')
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')

// 卡面 artifact 所在資料夾＝一個 receipt scope；遞迴掃描，避免
// social/ig/topic 這種深層卡或 PNG-only carousel 繞過收據。
// 有 HTML/HTM 時以 source HTML 綁 receipt；PNG/JPG-only 時直接綁圖片。
// 單張根目錄卡（每週對帳單）也必須進 gate。
const ROOT_SCOPE_LABEL = '根目錄卡'
const CARD_HTML = /\.html?$/i
const scopes = Object.create(null)
const scopeSeriesByName = new Map()
let cardArtifacts
try {
  cardArtifacts = discoverEpisodeArtifactRels(epDir).filter(isCarouselArtifactRel)
} catch (error) {
  console.error(`REFUSE: card artifact discovery 失敗：${error.message}`)
  process.exit(2)
}
const artifactsByDirectory = new Map()
for (const rel of cardArtifacts.sort()) {
  const dirname = path.posix.dirname(rel)
  if (!artifactsByDirectory.has(dirname)) artifactsByDirectory.set(dirname, [])
  artifactsByDirectory.get(dirname).push(rel)
}
for (const [dirname, artifacts] of artifactsByDirectory) {
  const scopeName = dirname === '.' ? ROOT_SCOPE_LABEL : dirname
  const seriesScope = dirname === '.' ? null : dirname.split('/')[0]
  if (scopeSeriesByName.has(scopeName) && scopeSeriesByName.get(scopeName) !== seriesScope) {
    console.error(`REFUSE: root receipt label ${JSON.stringify(ROOT_SCOPE_LABEL)} 與同名系列目錄衝突`)
    process.exit(2)
  }
  scopeSeriesByName.set(scopeName, seriesScope)
  const sourceHtml = artifacts.filter((rel) => CARD_HTML.test(rel))
  scopes[scopeName] = sourceHtml.length ? sourceHtml : artifacts
}
if (!Object.keys(scopes).length) { console.log(`${epArg} 沒有卡面 artifact — 製程收據不適用`); process.exit(0) }

const ROLE_BASED_COVER_EXCEPTION_SINCE_EPISODE = 50
const FIXED_SERIES_COVER_ROLE = 'weekly_taiwan_watch'
let deliverableRoleCache = null

function roleForScope(scopeName) {
  // 固定主標規則適用所有集數；EP50 cutover 只代表 card-process receipt 從這集
  // 才有 role-aware n_a。舊集 receipt 已封存，不追改其 status 表示法。
  if (episode < ROLE_BASED_COVER_EXCEPTION_SINCE_EPISODE) return { role: null, errors: [] }

  const sourceHtmlRels = (scopes[scopeName] ?? []).filter((rel) => CARD_HTML.test(rel))
  const weeklyWatchHtmlRels = []
  for (const rel of sourceHtmlRels) {
    let html
    try {
      html = fs.readFileSync(path.join(epDir, rel), 'utf8')
    } catch (error) {
      return { role: null, errors: [`${rel} 無法讀取 weekly series marker：${error.message}`] }
    }
    const document = html.replace(/<!--[\s\S]*?-->/gu, '')
    const htmlTag = document.match(/<html\b([^>]*)>/iu)?.[1] ?? ''
    const isWeeklyWatch = /(?:^|\s)data-series\s*=\s*(["'])weekly-taiwan-watch\1(?:\s|$)/iu.test(htmlTag)
    if (!isWeeklyWatch) continue
    const coverTitle = document.match(/<h1\b[^>]*\bclass\s*=\s*(["'])[^"']*\bcover-title\b[^"']*\1[^>]*>([^<]*)<\/h1>/iu)?.[2]?.trim()
    if (coverTitle !== '每週台股大小事') {
      return { role: null, errors: [`${rel} 宣告 weekly-taiwan-watch，但 cover-title h1 不是逐字「每週台股大小事」`] }
    }
    weeklyWatchHtmlRels.push(rel)
  }
  if (!weeklyWatchHtmlRels.length) return { role: null, errors: [] }
  if (sourceHtmlRels.length !== 1 || weeklyWatchHtmlRels.length !== 1) {
    return {
      role: null,
      errors: [`scope=${JSON.stringify(scopeName)} 宣告 weekly-taiwan-watch 時必須恰有一份 source HTML，實際 ${sourceHtmlRels.length}`],
    }
  }

  if (!deliverableRoleCache) {
    try {
      const manifest = JSON.parse(fs.readFileSync(path.join(epDir, 'deliverables.json'), 'utf8'))
      deliverableRoleCache = { artifacts: manifest.artifacts ?? {}, error: null }
    } catch (error) {
      deliverableRoleCache = { artifacts: {}, error: `deliverables.json 無法建立 card scope→role mapping：${error.message}` }
    }
  }
  if (deliverableRoleCache.error) return { role: null, errors: [deliverableRoleCache.error] }

  const rawRolePaths = artifactPaths(deliverableRoleCache.artifacts[FIXED_SERIES_COVER_ROLE])
  const invalidRolePaths = rawRolePaths.filter((rel) => !normalizeArtifactRel(rel))
  if (invalidRolePaths.length) {
    return {
      role: null,
      errors: [`deliverables.${FIXED_SERIES_COVER_ROLE} 含不合法 artifact path：${invalidRolePaths.map((rel) => JSON.stringify(rel)).join('、')}`],
    }
  }
  const roleHtmlRels = rawRolePaths
    .map(normalizeArtifactRel)
    .filter((rel) => CARD_HTML.test(rel))
  const normalizedWeeklyHtml = normalizeArtifactRel(weeklyWatchHtmlRels[0])
  if (roleHtmlRels.length !== 1 || roleHtmlRels[0] !== normalizedWeeklyHtml) {
    return {
      role: null,
      errors: [`deliverables.${FIXED_SERIES_COVER_ROLE} 必須只綁 current 一份 weekly source HTML；實際 ${roleHtmlRels.length} 份：${roleHtmlRels.join('、') || '無'}`],
    }
  }

  const projection = cardRoleProjectionFromArtifacts(weeklyWatchHtmlRels, deliverableRoleCache.artifacts)
  if (projection.errors.length) return { role: null, errors: projection.errors }
  const role = projection.mapping[weeklyWatchHtmlRels[0]]
  if (role !== FIXED_SERIES_COVER_ROLE) {
    return {
      role: null,
      errors: [`${weeklyWatchHtmlRels[0]} 宣告 weekly-taiwan-watch，但 deliverables role=${role ?? '缺失'}，必須是 ${FIXED_SERIES_COVER_ROLE}`],
    }
  }
  return { role, errors: [] }
}

const ITEMS = {
  'CARD-COPY-04': '工整對仗／自我指涉句：逐張讀過，發現什麼（沒有就寫 none）',
  'CARD-COPY-05': '禁解釋製作過程：有沒有「那兩檔在另一份卡」這類話（沒有就寫 none）',
  'CARD-ILLO-02': '插畫重生紀律：AI 生圖跑了幾輪、留哪張；全 deterministic SVG 就寫 n/a',
  'CARD-PROC-01': '派工／動手前 audit 了哪些既有成品（列真實路徑，至少一條）',
  'CARD-PROC-02': '這組卡的設計與文案定案，誰參與（至少兩個名字）',
}
if (audienceGateApplies) {
  ITEMS['CARD-COVER-02'] = '封面停留命題：用四行「主標：」「具體錨點：」「觀眾問題：」「淘汰平淡候選：」記錄 current 封面與退稿證據'
  ITEMS['CARD-AUD-01'] = '受眾契約：entry state、主角、衝突、股票／財務 payoff、next checkpoint 如何落到這組 current 卡（逐張寫 finding）'
}

const COVER_FINDING_FIELDS = ['主標', '具體錨點', '觀眾問題', '淘汰平淡候選']
const ITEM_STATUSES = new Set(['pass', 'blocked', 'n_a'])
const N_A_ALLOWED_ITEMS = new Set(['CARD-ILLO-02'])
const ITEM_KEYS = new Set(['status', 'note', 'blocker_ref'])
const LEGACY_ITEMS_ALLOWED_THROUGH_EPISODE = 47

function itemAllowsNA(id, role) {
  return N_A_ALLOWED_ITEMS.has(id)
    || (id === 'CARD-COVER-02' && role === FIXED_SERIES_COVER_ROLE)
}

function validateReceiptItem(id, value, role) {
  if (typeof value === 'string') {
    const note = value.trim()
    const errors = []
    if (!note) errors.push(`${id} 沒填`)
    if (episode > LEGACY_ITEMS_ALLOWED_THROUGH_EPISODE) {
      errors.push(`${id} EP48 起拒收 legacy 字串，請改用 { status, note }`)
    }
    return { status: null, note, legacy: true, errors }
  }

  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {
      status: null,
      note: '',
      legacy: false,
      errors: [`${id} 格式不合法：只接受 legacy 字串或 { status, note, blocker_ref? }`],
    }
  }

  const status = value.status
  const unknownKeys = Object.keys(value).filter((key) => !ITEM_KEYS.has(key))
  const shapeErrors = unknownKeys.length
    ? [`${id} 有未知欄位：${unknownKeys.join('、')}`]
    : []
  if (!ITEM_STATUSES.has(status)) {
    const shown = status === undefined ? '缺失' : String(status)
    return {
      status: null,
      note: typeof value.note === 'string' ? value.note.trim() : '',
      legacy: false,
      errors: [...shapeErrors, `${id} status 缺失或不合法：${shown}`],
    }
  }

  const note = typeof value.note === 'string' ? value.note.trim() : ''
  const errors = [...shapeErrors]
  if (!note) errors.push(`${id} status=${status} 必須填 note`)
  if (status === 'n_a' && !itemAllowsNA(id, role)) {
    errors.push(`${id} 不允許 status=n_a；此項每個 scope 都必須實審`)
  }
  if (id === 'CARD-COVER-02' && role === FIXED_SERIES_COVER_ROLE && status !== 'n_a') {
    errors.push(`${id} role=${FIXED_SERIES_COVER_ROLE} 必須 status=n_a；固定系列 h1 依 CARD-WEEKLY-H1-01 驗，不得假填動態封面命題`)
  }
  if (Object.hasOwn(value, 'blocker_ref') &&
      (typeof value.blocker_ref !== 'string' || !value.blocker_ref.trim())) {
    errors.push(`${id} blocker_ref 若提供，必須是非空字串`)
  }
  if (status === 'blocked') {
    const blockerRef = typeof value.blocker_ref === 'string' && value.blocker_ref.trim()
      ? `（blocker_ref=${value.blocker_ref.trim()}）`
      : ''
    errors.push(`${id} status=blocked：${note || '(note 空白)'}${blockerRef}`)
  }
  return { status, note, legacy: false, errors }
}

function missingCoverFindingFields(value) {
  const text = String(value ?? '')
  return COVER_FINDING_FIELDS.filter((field) => {
    const match = text.match(new RegExp(`(?:^|\\n)${field}：\\s*(\\S.*)$`, 'm'))
    return !match || !match[1].trim()
  })
}

function requiredAudienceAudits() {
  if (!audienceGateApplies) return []
  const sources = [
    ['audience_and_tone', 'audience-and-tone.md'],
    ['voice_profile', 'voice-profile-奎叔.md'],
    ['card_format_system', 'card-format-system.md'],
  ]
  if (episode < 58 || !hasBoundSourceFreeze({ podcastDir, episode: epArg })) {
    return [...sources.map(([, rel]) => rel), `${epArg}/audience-brief.json`]
  }
  const manifest = readActiveBoundMethodSnapshots({ podcastDir, episode: epArg })
  const byRole = new Map(manifest.inputs.map((input) => [input.role, input]))
  const snapshots = sources.map(([role, sourcePath]) => {
    const input = byRole.get(role)
    if (!input || input.source_path !== sourcePath) throw Error(`CARD-AUD-01 當集方法快照缺失 role=${role}`)
    return input.snapshot_path
  })
  return [...snapshots, `${epArg}/audience-brief.json`]
}

let audienceBriefCache = null

function carouselSeriesScope(scopeName) {
  return scopeSeriesByName.get(scopeName) ?? null
}

function carouselScopeDirectoryErrors(brief) {
  if (episode < CAROUSEL_SCOPE_BINDING_SINCE_EPISODE) return []

  const errors = []
  const plannedCarousel = brief.planned_outputs.includes('carousel')
  const seriesScopes = [...scopeSeriesByName.values()]
  const actualScopes = [...new Set(seriesScopes.filter(Boolean))]
  const actualSet = new Set(actualScopes)
  const declarations = brief.carousel_scopes ?? []
  const declaredSet = new Set(declarations.map((entry) => entry.scope))

  if (Object.keys(scopes).length && !plannedCarousel) {
    errors.push('current 已有卡面 artifact，但 planned_outputs 未宣告 carousel；不得藉此關掉 per-scope binding')
  }
  if (seriesScopes.some((seriesScope) => seriesScope === null)) {
    errors.push('EP48 起 carousel 卡面 artifact 必須放在 ep<N>/ 直下系列目錄，不能用 episode root 的虛擬 scope')
  }

  for (const declaration of declarations) {
    const target = path.join(epDir, declaration.scope)
    let stat = null
    try {
      stat = fs.lstatSync(target)
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error
    }
    if (!stat || !stat.isDirectory() || stat.isSymbolicLink()) {
      errors.push(`carousel_scopes scope=${JSON.stringify(declaration.scope)} 不存在、不是一般系列目錄或是 symlink`)
    } else if (!actualSet.has(declaration.scope)) {
      errors.push(`carousel_scopes scope=${JSON.stringify(declaration.scope)} 目前沒有該系列的 card HTML／HTM／PNG／JPG／JPEG artifact`)
    }
  }
  for (const actualScope of actualScopes) {
    if (!declaredSet.has(actualScope)) {
      errors.push(`current carousel scope=${JSON.stringify(actualScope)} 未在 carousel_scopes 明文宣告 episode 或 override`)
    }
  }
  return errors
}

function currentAudienceBrief() {
  if (!audienceGateApplies) return null
  if (audienceBriefCache) return audienceBriefCache
  let brief
  try {
    brief = readBriefFile(epDir)
  } catch (error) {
    throw new Error(error.message)
  }
  const validated = validateAudienceBrief(brief, { expectedEpisode: episode, podcastDir })
  if (!validated.ok) throw new Error(`audience brief 未過：${validated.errors.join('；')}`)
  const scopeErrors = carouselScopeDirectoryErrors(brief)
  if (scopeErrors.length) throw new Error(scopeErrors.join('；'))
  audienceBriefCache = brief
  return brief
}

function currentAudienceSnapshot(scopeName) {
  if (!audienceGateApplies) return null
  const brief = currentAudienceBrief()
  const seriesScope = carouselSeriesScope(scopeName)
  const scopedAudience = carouselAudienceForScope(brief, seriesScope)
  const scopeBindingApplies = episode >= CAROUSEL_SCOPE_BINDING_SINCE_EPISODE && seriesScope !== null
  if (scopeBindingApplies && !scopedAudience) {
    throw new Error(`current carousel series scope=${JSON.stringify(seriesScope)} 缺 carousel_scopes binding`)
  }
  const audience = scopedAudience ?? {
    audience_binding: 'episode',
    named_subject: brief.named_subject,
    current_conflict: brief.current_conflict,
    stock_or_financial_payoff: brief.stock_or_financial_payoff,
    next_public_checkpoint: brief.next_public_checkpoint,
  }
  const scopeFields = episode >= CAROUSEL_SCOPE_BINDING_SINCE_EPISODE
    ? { scope: seriesScope ?? scopeName, audience_binding: audience.audience_binding }
    : {}
  return {
    brief_sha256: sha(path.join(epDir, 'audience-brief.json')),
    audience_version: brief.audience_version,
    primary_entry_state: brief.primary_entry_state,
    ...scopeFields,
    named_subject: audience.named_subject,
    current_conflict: audience.current_conflict,
    stock_or_financial_payoff: audience.stock_or_financial_payoff,
    next_public_checkpoint: audience.next_public_checkpoint,
    canonical_refs: brief.canonical_refs,
  }
}

// ── 週五發行升格（EP60+）後的製程收據 transition ──────────────────────────
// prepare-friday-release 升格只把 HTML 根節點的草稿 marker 換成 release marker，
// 卡面內容不變；但 HTML sha 變了，草稿時簽的收據必然失效。這裡不放寬 drift 檢查，
// 也不讓舊 sha 直接搬過去：收據改綁升格後的 HTML，並記下 transition——
//   from/to 必須是 release 收據（PREPARING.draft → FROZEN.outputs）記的那一對，
//   當版 HTML 換回草稿 marker 後必須 exact 等於 from（只差 marker 的機械證明），
//   兩份當版復核原文（Codex、Claude 各一）必須對這個 scope 收據本身的 digest 簽 ACCEPT。
// 復核原文還沒簽之前，這個 scope 一律 FAIL。
const RELEASE_TRANSITION_SCHEMA = 'friday-release-rebind/v1'
const RELEASE_TRANSITION_KEYS = ['from_sha256', 'release_receipt', 'review_evidence', 'schema', 'to_sha256']
const releaseReceiptRel = `data/card-jobs/${epArg}/${RELEASE_RECEIPT}`
const canonicalJsonValue = (value) => {
  if (Array.isArray(value)) return value.map(canonicalJsonValue)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonicalJsonValue(value[key])]))
  }
  return value
}
const releaseTransitionDigest = (rev) => crypto.createHash('sha256').update(JSON.stringify(canonicalJsonValue(rev))).digest('hex')
const RELEASE_MARKER_PATTERN = new RegExp(releaseMarker('\\d{4}-\\d{2}-\\d{2}'), 'gu')

function releaseStarted() {
  try { return fs.statSync(path.join(podcastDir, releaseReceiptRel)).size > 0 } catch { return false }
}
function fridayReleaseScope() {
  let manifest
  try { manifest = JSON.parse(fs.readFileSync(path.join(epDir, 'deliverables.json'), 'utf8')) }
  catch (error) { throw new Error(`deliverables.json 無法讀出 friday_carousel：${error.message}`) }
  const htmlRel = normalizeArtifactRel(manifest.artifacts?.friday_carousel?.source_html ?? '')
  if (!htmlRel || !CARD_HTML.test(htmlRel) || !htmlRel.includes('/')) throw new Error('deliverables.friday_carousel.source_html 不是系列子夾內的 HTML')
  return { scope: path.posix.dirname(htmlRel), htmlRel }
}
function releaseChain(htmlRel) {
  const file = path.join(podcastDir, releaseReceiptRel)
  let lines
  try { lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)) }
  catch (error) { throw new Error(`${releaseReceiptRel} 無法讀取：${error.message}`) }
  const key = `${epArg}/${htmlRel}`
  const frozen = lines.at(-1)
  const preparing = lines.find((line) => line.stage === 'PREPARING')
  if (frozen?.stage !== 'FROZEN') throw new Error(`${releaseReceiptRel} 最後一筆不是 FROZEN；升格未完成不改收據`)
  if (!/^[a-f0-9]{64}$/u.test(preparing?.draft?.[key] ?? '')) throw new Error(`${releaseReceiptRel} 的 PREPARING 沒有 ${key} 的草稿 sha`)
  if (!/^[a-f0-9]{64}$/u.test(frozen.outputs?.[key] ?? '')) throw new Error(`${releaseReceiptRel} 的 FROZEN 沒有 ${key} 的升格 sha`)
  return { from: preparing.draft[key], to: frozen.outputs[key] }
}
// 當版 HTML 恰好一個 release marker、沒有草稿 marker；換回草稿 marker 後的 sha。
function draftShaOfReleasedHtml(htmlRel) {
  const html = fs.readFileSync(path.join(epDir, htmlRel), 'utf8')
  const found = html.match(RELEASE_MARKER_PATTERN) ?? []
  if (found.length !== 1 || html.includes(DRAFT_MARKER)) return null
  return crypto.createHash('sha256').update(html.replace(found[0], DRAFT_MARKER)).digest('hex')
}
const EVIDENCE_REL = /^reviews\/[A-Za-z0-9._-]+\.md$/u
const reviewerFamily = (text) => {
  const lines = [...text.matchAll(/^REVIEWER:\s*(.+?)\s*$/gmu)]
  if (lines.length !== 1) return null
  const name = lines[0][1].normalize('NFKC').toLowerCase()
  const hits = [['codex', /(?:^|[^a-z0-9])codex(?:$|[^a-z0-9])/u], ['claude', /(?:^|[^a-z0-9])claude(?:$|[^a-z0-9])/u]]
    .filter(([, pattern]) => pattern.test(name))
  return hits.length === 1 ? hits[0][0] : null
}
function releaseTransitionErrors(name, rev, { evidence = true } = {}) {
  const errors = []
  const t = rev.release_transition
  const label = `release_transition（${name}）`
  if (episode < FIRST_GENERIC_RELEASE_EPISODE) return [`${label} 只適用 EP${FIRST_GENERIC_RELEASE_EPISODE} 起的週五發行`]
  if (!t || typeof t !== 'object' || Array.isArray(t) ||
      JSON.stringify(Object.keys(t).sort()) !== JSON.stringify(RELEASE_TRANSITION_KEYS)) return [`${label} 欄位不是 closed schema`]
  if (t.schema !== RELEASE_TRANSITION_SCHEMA) errors.push(`${label} schema 必須是 ${RELEASE_TRANSITION_SCHEMA}`)
  if (t.release_receipt !== releaseReceiptRel) errors.push(`${label} release_receipt 必須是 ${releaseReceiptRel}`)
  let friday
  try { friday = fridayReleaseScope() } catch (error) { return [...errors, `${label} ${error.message}`] }
  if (name !== friday.scope) return [...errors, `${label} 只能出現在 friday_carousel 的 scope ${friday.scope}`]
  if ((rev.cards ?? []).length !== 1 || rev.cards[0].rel !== friday.htmlRel || rev.cards[0].sha256 !== t.to_sha256) {
    errors.push(`${label} cards 必須恰好綁升格後的 ${friday.htmlRel}（to_sha256）`)
  }
  try {
    const chain = releaseChain(friday.htmlRel)
    if (t.from_sha256 !== chain.from || t.to_sha256 !== chain.to) errors.push(`${label} from／to 不是 ${releaseReceiptRel} 記的草稿→升格那一對`)
  } catch (error) { errors.push(`${label} ${error.message}`) }
  if (draftShaOfReleasedHtml(friday.htmlRel) !== t.from_sha256) errors.push(`${label} 當版 HTML 換回草稿 marker 後不等於 from_sha256（差異不只 release marker）`)
  const rels = Array.isArray(t.review_evidence) ? t.review_evidence : []
  if (rels.length !== 2 || new Set(rels).size !== 2 || rels.some((rel) => typeof rel !== 'string' || !EVIDENCE_REL.test(rel))) {
    errors.push(`${label} review_evidence 必須是兩個不同的 reviews/<file>.md`)
    return errors
  }
  if (!evidence) return errors
  const digest = releaseTransitionDigest(rev)
  const families = []
  for (const rel of rels) {
    const abs = path.join(epDir, ...rel.split('/'))
    let text
    try {
      const stat = fs.lstatSync(abs)
      if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('不是一般檔案')
      text = fs.readFileSync(abs, 'utf8')
    } catch (error) { errors.push(`${label} 缺當版復核原文 ${rel}（${error.message}）`); continue }
    const verdicts = [...text.matchAll(/^CARD_REVIEW_VERDICT:\s*(\S+)\s*$/gmu)]
    const digests = [...text.matchAll(/^CARD_PROCESS_RELEASE_SHA256:\s*([a-f0-9]{64})\s*$/gmu)]
    if (verdicts.length !== 1 || verdicts[0][1] !== 'ACCEPT') errors.push(`${label} ${rel} 沒有唯一一行 CARD_REVIEW_VERDICT: ACCEPT`)
    if (digests.length !== 1 || digests[0][1] !== digest) errors.push(`${label} ${rel} 的 CARD_PROCESS_RELEASE_SHA256 沒有 exact bind 這份 scope 收據`)
    const family = reviewerFamily(text)
    if (!family) errors.push(`${label} ${rel} 的 REVIEWER 必須唯一對應 Codex 或 Claude`)
    families.push(family)
  }
  if (families.length === 2 && JSON.stringify([...families].sort()) !== JSON.stringify(['claude', 'codex'])) {
    errors.push(`${label} 兩份當版復核須 Codex、Claude 各一份`)
  }
  return errors
}
function stageReleaseRebind(scopeName, evidenceRels) {
  const friday = fridayReleaseScope()
  if (scopeName !== friday.scope) throw new Error(`--release-rebind 只能用在 friday_carousel 的 scope ${friday.scope}`)
  if (evidenceRels.length !== 2) throw new Error('--release-rebind 須恰好兩個 --evidence reviews/<file>.md')
  const prior = byScope.get(scopeName)
  if (!prior) throw new Error(`${scopeName} 沒有草稿時的製程收據；升格不代補收據`)
  const chain = releaseChain(friday.htmlRel)
  const current = sha(path.join(epDir, friday.htmlRel))
  if (current !== chain.to) throw new Error(`當版 ${friday.htmlRel} 不是 FROZEN 收據記的升格 bytes`)
  const staged = {
    ...Object.fromEntries(Object.entries(prior).filter(([key]) => key !== 'release_transition')),
    cards: [{ rel: friday.htmlRel, sha256: chain.to }],
    release_transition: { schema: RELEASE_TRANSITION_SCHEMA, release_receipt: releaseReceiptRel,
      from_sha256: chain.from, to_sha256: chain.to, review_evidence: evidenceRels },
  }
  if (prior.release_transition) {
    // 續跑：只接受完全同一份預寫，不改寫已給出去的 digest。
    if (JSON.stringify(canonicalJsonValue(prior)) !== JSON.stringify(canonicalJsonValue(staged))) {
      throw new Error(`${scopeName} 已有不同的 release_transition；不覆寫`)
    }
    return prior
  }
  const priorCards = prior.cards ?? []
  if (priorCards.length !== 1 || priorCards[0].rel !== friday.htmlRel || priorCards[0].sha256 !== chain.from) {
    throw new Error(`${scopeName} 的製程收據不是綁雙方接受的草稿 HTML（${chain.from.slice(0, 12)}…）；舊收據不搬到升格版`)
  }
  return staged
}

if (process.argv.includes('--init')) {
  if (!scope || !scopes[scope]) { console.error(`--init 需要 --scope，可選：${Object.keys(scopes).join('、')}`); process.exit(2) }
  const scopeRole = roleForScope(scope)
  if (scopeRole.errors.length) {
    for (const error of scopeRole.errors) console.error(`REFUSE: ${error}`)
    process.exit(1)
  }
  let audience = null
  try {
    audience = currentAudienceSnapshot(scope)
  } catch (error) {
    console.error(`REFUSE: ${error.message}`)
    process.exit(1)
  }
  const prior = fs.existsSync(receiptPath) ? JSON.parse(fs.readFileSync(receiptPath, 'utf8')) : { episode: epArg.toUpperCase(), reviews: [] }
  prior.reviews = (prior.reviews ?? []).filter((r) => r.scope !== scope)
  prior._purpose = '§Z 矩陣「只能靠人」那幾條的收據。綁卡面 source 的 SHA-256，綁定檔一改就失效。'
  prior.reviews.push({
    scope,
    reviewed_at: new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei', dateStyle: 'short', timeStyle: 'medium' }).format(new Date()),
    reviewers: [],
    audited: [],
    items: Object.fromEntries(Object.keys(ITEMS).map((k) => [k,
      k === 'CARD-COVER-02' && scopeRole.role === FIXED_SERIES_COVER_ROLE
        ? { status: 'n_a', note: '固定系列 h1 依 CARD-WEEKLY-H1-01 驗；本 scope 不另造動態封面命題。' }
        : { status: 'blocked', note: '' },
    ])),
    cards: scopes[scope].map((rel) => ({ rel, sha256: sha(path.join(epDir, rel)) })),
    ...(audience ? { audience } : {}),
  })
  prior.reviews.sort((a, b) => a.scope.localeCompare(b.scope))
  fs.writeFileSync(receiptPath, `${JSON.stringify(prior, null, 2)}\n`)
  console.log(`INIT: ${scope} 空白收據已寫入 ${path.relative(podcastDir, receiptPath)}`)
  for (const [k, q] of Object.entries(ITEMS)) console.log(`  ${k}  ${q}`)
  process.exit(0)
}

console.log(`=== 卡面製程收據（${epArg.toUpperCase()}）===\n`)
if (!fs.existsSync(receiptPath)) {
  console.error(`❌ 沒有 card-process-receipt.json — ${Object.keys(scopes).length} 個系列都沒有製程紀錄`)
  console.error(`   產範本：node tools/check-card-process.mjs ${epArg} --scope <系列> --init`)
  process.exit(1)
}
const r = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
const byScope = new Map((r.reviews ?? []).map((x) => [x.scope, x]))
let fail = 0

// 一個 scope 收據的全部判定；`evidence=false` 只給 --release-rebind 預寫時用：
// 那時兩份當版復核原文還沒寫，其餘每一項（含 drift）照樣要過。
function scopeErrors(name, cards, rev, { evidence = true } = {}) {
  const scopeRole = roleForScope(name)

  const drift = cards.filter((rel) => {
    const rec = (rev.cards ?? []).find((c) => c.rel === rel)
    return !rec || rec.sha256 !== sha(path.join(epDir, rel))
  })
  const itemResults = Object.fromEntries(
    Object.keys(ITEMS).map((id) => [id, validateReceiptItem(id, rev.items?.[id], scopeRole.role)]),
  )
  const legacyItems = Object.entries(itemResults)
    .filter(([, result]) => result.legacy)
    .map(([id]) => id)
  const audited = (rev.audited ?? []).filter((p) => fs.existsSync(path.join(podcastDir, p)) || fs.existsSync(p))
  const auditedRel = new Set(audited.map((p) => {
    const abs = path.isAbsolute(p) ? path.resolve(p) : path.resolve(podcastDir, p)
    return path.relative(podcastDir, abs).split(path.sep).join('/')
  }))
  const reviewers = (rev.reviewers ?? []).map((x) => String(x).trim()).filter(Boolean)
  const reviewerIdentities = new Set(reviewers.map((value) => value
    .normalize('NFKC')
    .replace(/\p{Default_Ignorable_Code_Point}/gu, '')
    .replace(/\s+/gu, ' ')
    .trim()
    .toLowerCase(),
  ).filter(Boolean))

  const bad = []
  bad.push(...scopeRole.errors)
  if (drift.length) bad.push(`${drift.length} 張卡在收據之後改過：${drift.join('、')}`)
  for (const result of Object.values(itemResults)) bad.push(...result.errors)
  if (legacyItems.length) {
    console.log(
      `WARN_CARD_PROCESS_LEGACY_STATUS legacy 未宣告 status count=${legacyItems.length}` +
      ` scope=${JSON.stringify(name)} items=${legacyItems.join(',')} cutoff=EP48`,
    )
  }
  if (!audited.length) bad.push('audited 沒有任何存在的路徑（只寫「有查」不算，要列真的查過的檔）')
  if (audienceGateApplies) {
    const cover = itemResults['CARD-COVER-02']
    if (cover.legacy || cover.status === 'pass') {
      const missingCoverFields = missingCoverFindingFields(cover.note)
      if (missingCoverFields.length) {
        bad.push(`CARD-COVER-02 缺四行證據：${missingCoverFields.join('、')}`)
      }
    }
    try {
      const missingAudits = requiredAudienceAudits().filter((rel) => !auditedRel.has(rel))
      if (missingAudits.length) bad.push(`CARD-AUD-01 缺必讀原檔：${missingAudits.join('、')}`)
    } catch (error) {
      bad.push(`CARD-AUD-01 ${error.message}`)
    }
    try {
      const current = currentAudienceSnapshot(name)
      if (JSON.stringify(rev.audience) !== JSON.stringify(current)) {
        bad.push('CARD-AUD-01 audience snapshot 與 current brief／canonical 指紋不一致')
      }
    } catch (error) {
      bad.push(`CARD-AUD-01 ${error.message}`)
    }
  }
  if (reviewerIdentities.size < 2) bad.push(`reviewers 正規化後只有 ${reviewerIdentities.size} 個，設計／文案定案不得 solo（鐵律 7）`)
  if (Object.hasOwn(rev, 'release_transition')) bad.push(...releaseTransitionErrors(name, rev, { evidence }))
  else if (episode >= FIRST_GENERIC_RELEASE_EPISODE && releaseStarted()) {
    // 升格一開始，Friday scope 只收 release_transition：任何其他形式綁到升格後 HTML 的收據，
    // 都分不出是當版復核還是把 sha 手搬過去。
    let friday = null
    try { friday = fridayReleaseScope() } catch (error) { bad.push(`release 已開始但 ${error.message}`) }
    if (friday && name === friday.scope) bad.push(`${releaseReceiptRel} 已存在（週五發行已開始升格）：${name} 的製程收據必須是 --release-rebind 的 release_transition，不收其他形式`)
  }
  return { bad, reviewers, audited }
}

if (process.argv.includes('--release-rebind')) {
  const evidenceRels = process.argv.flatMap((value, index, values) => (value === '--evidence' ? [values[index + 1]] : []))
  let staged
  try {
    staged = stageReleaseRebind(scope, evidenceRels)
  } catch (error) {
    console.error(`REFUSE: ${error.message}`)
    process.exit(1)
  }
  const { bad } = scopeErrors(scope, scopes[scope], staged, { evidence: false })
  if (bad.length) {
    console.error(`REFUSE: ${scope} 預寫後的收據仍不完整，不寫入`)
    for (const b of bad) console.error(`   ${b}`)
    process.exit(1)
  }
  r.reviews = r.reviews.map((rev) => (rev.scope === scope ? staged : rev))
  fs.writeFileSync(receiptPath, `${JSON.stringify(r, null, 2)}\n`)
  console.log(`STAGED: ${scope} 綁升格後 HTML；待兩份當版復核原文簽下列值才 PASS`)
  console.log(`CARD_PROCESS_RELEASE_SHA256=${releaseTransitionDigest(staged)}`)
  process.exit(0)
}

for (const [name, cards] of Object.entries(scopes)) {
  const rev = byScope.get(name)
  if (!rev) { console.error(`❌ ${name}：沒有製程收據`); fail += 1; continue }
  const { bad, reviewers, audited } = scopeErrors(name, cards, rev)
  if (bad.length) { console.error(`❌ ${name}`); for (const b of bad) console.error(`   ${b}`); fail += 1 }
  else console.log(`✅ ${name}：${cards.length} 份卡面 source · ${reviewers.join('／')} · audited ${audited.length} 筆 · ${rev.reviewed_at}${rev.release_transition ? ' · 升格後當版復核' : ''}`)
}

if (fail) { console.error('\nFAIL: 製程收據不完整'); process.exit(1) }
console.log('\nPASS: 製程收據有效')
